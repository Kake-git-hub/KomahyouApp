// 同席不可（docs/spec-template-conflict-v2.md §11）の テンプレ → 盤面の展開と再マージ（Task 4）。
// 印 noCompanion はテンプレ由来（§1-1 #18: 反映のたびに新テンプレのとおりに付け直す）。
// 「この日だけ同席可」noCompanionReleased は手入力（§1-1 #19: 反映で残す・印がテンプレから消えたら一緒に消える）。
// INV-02（手入力を消さない・動かさない）・INV-03（2 回当てても同じ）・INV-10（反映日より前の週は変えない）。
import { describe, expect, it } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { ClassroomSettings } from '../../types/appState'
import type { SlotCell, StudentEntry } from './types'
import { buildManagedScheduleCellsForRange, remergeBoardWeeksWithManagedData } from './ScheduleBoardScreen'
import { findNoCompanionViolationSeats, isSeatClosedByNoCompanion } from './noCompanion'

const WEEK_START = '2026-10-05'
const WEEK_END = '2026-10-11'
const DATE = '2026-10-07'
const SLOT = 5
const CELL_ID = `${DATE}_${SLOT}`
const TODAY_KEY = '2026-10-01'

const studentRow = (id: string, name: string): StudentRow => ({ id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' })
const teacherRow = (id: string, name: string): TeacherRow => ({ id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] })
const students = [studentRow('s001', '生徒A'), studentRow('s002', '生徒B'), studentRow('s003', '生徒C')]
const teachers = [teacherRow('t001', '講師A'), teacherRow('t002', '講師B')]
const row = (id: string, teacherId: string, student1Id: string, extra: Partial<RegularLessonRow> = {}): RegularLessonRow => ({
  id, schoolYear: 2026, teacherId, student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id: '', subject2: '',
  student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: SLOT,
  ...extra,
})
const MARKED = [row('r0', 't001', 's001', { noCompanion: true })]
const UNMARKED = [row('r0', 't001', 's001')]
const settings = (extra: Partial<ClassroomSettings> = {}) => ({ closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 2, ...extra }) as ClassroomSettings

function buildWeek(rows: RegularLessonRow[], boardWeeks: SlotCell[][] = []) {
  return buildManagedScheduleCellsForRange({ range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings(), teachers, students, regularLessons: rows, boardWeeks })
}
const cellOf = (week: SlotCell[], id = CELL_ID) => week.find((cell) => cell.id === id)!
const remerge = (weeks: SlotCell[][], rows: RegularLessonRow[], templateOriginRules: boolean, extraSettings: Partial<ClassroomSettings> = {}) => remergeBoardWeeksWithManagedData(weeks, {
  classroomSettings: settings(extraSettings), teachers, students, regularLessons: rows, suppressedRegularLessonOccurrences: [], todayKey: TODAY_KEY,
  templateOriginRules: templateOriginRules ? { pendingDesks: {} } : null,
})
/** 机 0 の生徒の席だけ差し替えた週（ほかのセルはそのまま）。 */
const withDesk0Slots = (week: SlotCell[], slots: (current: [StudentEntry | null, StudentEntry | null]) => [StudentEntry | null, StudentEntry | null]) => week.map((cell) => (cell.id !== CELL_ID ? cell : {
  ...cell,
  desks: cell.desks.map((desk, index) => (index !== 0 || !desk.lesson ? desk : { ...desk, lesson: { ...desk.lesson, studentSlots: slots(desk.lesson.studentSlots) } })),
}))
const makeup = (): StudentEntry => ({
  id: 'mk_s002', name: '生徒B', managedStudentId: 's002', grade: '中2', subject: '英', lessonType: 'makeup', teacherType: 'normal',
  makeupSourceDate: '2026-10-06', makeupSourceLabel: '10/6(月) 2限',
})

describe('同席不可: テンプレ → 盤面の展開（buildManagedRegularLessonsRange）', () => {
  it('印のある行から作った週では、その生徒に noCompanion: true が付き、隣の席は閉じる。印の無い行の生徒には項目が無い', () => {
    const marked = cellOf(buildWeek(MARKED)).desks[0]
    expect(marked.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
    expect(marked.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(marked.lesson?.studentSlots[0]).not.toHaveProperty('noCompanionReleased')
    expect(isSeatClosedByNoCompanion(marked, 1)).toBe(true)

    const unmarked = cellOf(buildWeek(UNMARKED)).desks[0]
    expect(unmarked.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    expect(isSeatClosedByNoCompanion(unmarked, 1)).toBe(false)
  })

  it('生徒が 2 人の行に印があっても付けない（印は生徒が 1 人だけの行でだけ意味を持つ）', () => {
    const pair = cellOf(buildWeek([row('r0', 't001', 's001', { student2Id: 's002', subject2: '英', noCompanion: true })])).desks[0]
    expect(pair.lesson?.studentSlots.map((student) => student?.managedStudentId)).toEqual(['s001', 's002'])
    expect(pair.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    expect(pair.lesson?.studentSlots[1]).not.toHaveProperty('noCompanion')
  })
})

describe('同席不可: 2 人行（期間つき・生徒 2 が退塾した日を含む）には印を付けない（wave C-3）', () => {
  // 判定は行全体（年度単位）: 生徒 2 の居ない日があっても 2 人行の印は効かない。
  // テンプレ → 行の経路では 2 人机の印は落ちる（normalizeRegularLessonTemplate・buildRegularLessonsFromTemplate の soleStudent）ので、
  // 印つきの 2 人行はふつう作られない。作られても盤面には印を運ばない（固定用）。
  const pairRow = (extra: Partial<RegularLessonRow>) => row('r0', 't001', 's001', { student2Id: 's002', subject2: '英', noCompanion: true, ...extra })
  it('生徒 2 に期間（student2StartDate / student2EndDate）がある 2 人行 → 生徒 1 に印は付かない', () => {
    for (const extra of [{ student2StartDate: '2026-10-01', student2EndDate: '2026-10-31' }, { student2StartDate: '2026-11-01', student2EndDate: '2027-03-31' }]) {
      const deskSlots = cellOf(buildWeek([pairRow(extra)]))?.desks[0].lesson?.studentSlots ?? []
      for (const entry of deskSlots) expect(entry ?? {}).not.toHaveProperty('noCompanion')
    }
  })
  it('生徒 2 が退塾してこの日は生徒 1 だけでも、2 人行の印は付かない（行全体で判定）', () => {
    const withdrawn = [studentRow('s001', '生徒A'), { ...studentRow('s002', '生徒B'), withdrawDate: '2026-09-30' }, studentRow('s003', '生徒C')]
    const week = buildManagedScheduleCellsForRange({ range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings(), teachers, students: withdrawn, regularLessons: [pairRow({})], boardWeeks: [] })
    const desk = cellOf(week).desks[0]
    expect(desk.lesson?.studentSlots.map((entry) => entry?.managedStudentId ?? null)).toEqual(['s001', null])
    expect(desk.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    expect(isSeatClosedByNoCompanion(desk, 1)).toBe(false)
  })
})

describe('同席不可: 再マージ（mergeManagedWeek）は印をテンプレのとおりに付け直す', () => {
  for (const templateOriginRules of [false, true]) {
    const label = templateOriginRules ? '第 2 版' : '従来'
    it(`${label}: テンプレで印を外すと、盤面の生徒の noCompanion と noCompanionReleased が両方消える`, () => {
      const board = withDesk0Slots(buildWeek(MARKED), ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])
      const student = cellOf(remerge([board], UNMARKED, templateOriginRules)[0]).desks[0].lesson?.studentSlots[0]
      expect(student?.managedStudentId).toBe('s001')
      expect(student).not.toHaveProperty('noCompanion')
      expect(student).not.toHaveProperty('noCompanionReleased')
    })

    it(`${label}: テンプレで印を付けると、盤面の生徒に noCompanion が付く`, () => {
      const student = cellOf(remerge([buildWeek(UNMARKED)], MARKED, templateOriginRules)[0]).desks[0].lesson?.studentSlots[0]
      expect(student?.managedStudentId).toBe('s001')
      expect(student?.noCompanion).toBe(true)
    })

    it(`${label}: 「この日だけ同席可」は再マージを 2 回当てても残る（INV-03・Review Focus 2）`, () => {
      const board = withDesk0Slots(buildWeek(MARKED), ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])
      const once = remerge([board], MARKED, templateOriginRules)
      const student = cellOf(once[0]).desks[0].lesson?.studentSlots[0]
      expect(student?.noCompanion).toBe(true)
      expect(student?.noCompanionReleased).toBe(true)
      expect(isSeatClosedByNoCompanion(cellOf(once[0]).desks[0], 1)).toBe(false)
      expect(remerge(once, MARKED, templateOriginRules)).toEqual(once)
    })

    it(`${label}: 印のある生徒の隣に手入力の振替が居る机 → 振替はその席に残る（消えない・動かない・D4）`, () => {
      const board = withDesk0Slots(buildWeek(MARKED), ([s0]) => [s0, makeup()])
      const once = remerge([board], MARKED, templateOriginRules)
      const desk = cellOf(once[0]).desks[0]
      expect(desk.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(desk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(desk.lesson?.studentSlots[1]).toEqual(makeup())
      expect(findNoCompanionViolationSeats(desk)).toEqual([0])
      expect(remerge(once, MARKED, templateOriginRules)).toEqual(once)
    })

    it(`${label}: テンプレの生徒が盤面と違う席に居ても（テンプレの初期値をそのまま使う経路）、「この日だけ同席可」は盤面から引き継ぎ、印を外せば両方消える`, () => {
      // 盤面: 生徒 1 = 手入力の振替、生徒 2 = 印のある生徒（この日だけ同席可）。テンプレは印のある生徒を生徒 1 に持つ。
      // mergeManagedDeskLesson は振替を空いている生徒 2 へ回し、印のある生徒はテンプレの初期値（盤面の項目を引き継がない）を使う経路。
      const board = withDesk0Slots(buildWeek(MARKED), ([s0]) => [makeup(), { ...s0!, noCompanionReleased: true }])
      const kept = cellOf(remerge([board], MARKED, templateOriginRules)[0]).desks[0]
      expect(kept.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(kept.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(kept.lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
      expect(kept.lesson?.studentSlots[1]).toEqual(makeup())
      expect(findNoCompanionViolationSeats(kept)).toEqual([])

      const cleared = cellOf(remerge([board], UNMARKED, templateOriginRules)[0]).desks[0]
      expect(cleared.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(cleared.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
      expect(cleared.lesson?.studentSlots[0]).not.toHaveProperty('noCompanionReleased')
      expect(cleared.lesson?.studentSlots[1]).toEqual(makeup())
    })

    it(`${label}: テンプレの初期値のまま使う席へ「この日だけ同席可」を引き継ぐのは、同じ生徒で同じ科目の盤面の生徒だけ（wave C-2）`, () => {
      // 盤面の生徒 2 は同じ生徒だが科目が違う（別の授業）。その「この日だけ同席可」はテンプレの授業（数）へ持ち込まない。
      const board = withDesk0Slots(buildWeek(MARKED), ([s0]) => [makeup(), { ...s0!, subject: '英', noCompanionReleased: true }])
      const desk = cellOf(remerge([board], MARKED, templateOriginRules)[0]).desks[0]
      expect(desk.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(desk.lesson?.studentSlots[0]?.subject).toBe('数')
      expect(desk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(desk.lesson?.studentSlots[0]).not.toHaveProperty('noCompanionReleased')
    })

    it(`${label}: 手入力が「空いている席へ回される」経路で空いている席が閉じた席しか無いときも、上書きへ進まず空いている席へ入れる（手入力を失わない・D4）`, () => {
      // 盤面: 生徒 1 = 振替、生徒 2 = 印のある生徒（解除なし）。テンプレは印のある生徒を生徒 1 に置くので、振替の元の席は埋まっている。
      // 空いている席（生徒 2）は同席不可で閉じているが、振替を消す（＝元の席の管理生徒を上書き）より、2 人同席で残すのが D4。
      // 結果は「同席不可の机に同席の生徒がいます」（Task 7 の警告）の対象になる。
      const board = withDesk0Slots(buildWeek(MARKED), ([s0]) => [makeup(), s0])
      const desk = cellOf(remerge([board], MARKED, templateOriginRules)[0]).desks[0]
      expect(desk.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(desk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(desk.lesson?.studentSlots[1]).toEqual(makeup())
      expect(findNoCompanionViolationSeats(desk)).toEqual([0])
    })

    it(`${label}: 授業 ID がずれたとき（テンプレの行 ID が変わった）も、同じ生徒の机を代わりに見つけて印を付け直す（wave C-4 b）`, () => {
      const shifted = buildWeek(UNMARKED).map((cell) => (cell.id !== CELL_ID ? cell : {
        ...cell,
        desks: cell.desks.map((desk, index) => (index !== 0 || !desk.lesson ? desk : { ...desk, lesson: { ...desk.lesson, id: `managed_old_${desk.lesson.id}` } })),
      }))
      const managedIds = cellOf(buildWeek(MARKED)).desks.map((desk) => desk.lesson?.id)
      expect(managedIds).not.toContain(cellOf(shifted).desks[0].lesson?.id)
      const once = remerge([shifted], MARKED, templateOriginRules)
      const desk = cellOf(once[0]).desks.find((entry) => entry.lesson?.studentSlots.some((student) => student?.managedStudentId === 's001'))
      expect(desk?.lesson?.studentSlots.filter(Boolean)).toHaveLength(1)
      const marked = desk?.lesson?.studentSlots.find((student) => student?.managedStudentId === 's001')
      expect(marked?.noCompanion).toBe(true)
      expect(remerge(once, MARKED, templateOriginRules)).toEqual(once)
    })

    it(`${label}: テンプレがそのコマに何も持たない（沈黙）とき、盤面に残った生徒の印はそのまま（既知の限界を固定・wave C-4 c）`, () => {
      // テンプレから行ごと消えると、このコマの管理授業は 0 件＝沈黙。盤面の授業はそのまま保たれ、印も付け直されない（外れない）。
      // 差分反映（テンプレ保存）は今日以降の盤面からその生徒を消す（D-1 のテスト）。ここは読み込み時の再マージだけの挙動。
      const board = withDesk0Slots(buildWeek(MARKED), ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])
      const otherSlotRow = [row('r9', 't002', 's002', { slotNumber: SLOT + 1 })]
      const once = remerge([board], otherSlotRow, templateOriginRules)
      const desk = cellOf(once[0]).desks[0]
      expect(desk.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
      expect(desk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
      expect(desk.lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
      expect(remerge(once, otherSlotRow, templateOriginRules)).toEqual(once)
    })

    it(`${label}: テンプレ反映日より前の週には印を付けない（INV-10）`, () => {
      const board = buildWeek(UNMARKED)
      const remerged = remerge([board], MARKED, templateOriginRules, { templateFreezeBeforeDate: '2026-10-12' })
      expect(remerged).toEqual([board])
      expect(cellOf(remerged[0]).desks[0].lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    })
  }

  it('印の無いテンプレ・盤面の再マージは、生徒の項目に noCompanion / noCompanionReleased を足さない（今と同じ）', () => {
    const board = buildWeek(UNMARKED)
    for (const templateOriginRules of [false, true]) {
      const remerged = remerge([board], UNMARKED, templateOriginRules)
      for (const desk of remerged.flat().flatMap((cell) => cell.desks)) {
        for (const student of desk.lesson?.studentSlots ?? []) {
          if (!student) continue
          expect(student).not.toHaveProperty('noCompanion')
          expect(student).not.toHaveProperty('noCompanionReleased')
        }
      }
    }
  })
})

describe('同席不可: 日程表の予定（overlayManualRegularAdditionsOnPlannedCells）', () => {
  it('盤面の手動追加をほかの席へ回すときは、盤面の再マージ（mergeManagedDeskLesson・D4）と同じ机・同じ席へ回す（閉じた席でも後回しにしない・講師の帰属をそろえる）', () => {
    // テンプレ: 机 0 = 印のある生徒A（隣は閉じる）、机 1 = 生徒B（隣は空き）。盤面: 机 0 = [手動追加の生徒C, 生徒A]（生徒A を下へ動かした後に生徒C を足した形）。
    // 予定の机 0 の生徒 1 は生徒A で埋まっている。盤面の再マージは生徒C を同じ机の空いている席（閉じた席）へ入れて 2 人同席で残す（D4・警告で見える）。
    // 日程表の予定も同じ机 0 の生徒 2 へ回す（机 1 へ回すと講師が講師B になり、盤面＝講師A と食い違う）。
    const rows = [row('r0', 't001', 's001', { noCompanion: true }), row('r1', 't002', 's002')]
    const base = buildWeek(rows)
    const manual: StudentEntry = { id: 'manual_s003', name: '生徒C', managedStudentId: 's003', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', manualAdded: true }
    const board = base.map((cell) => (cell.id !== CELL_ID ? cell : {
      ...cell,
      desks: cell.desks.map((desk, index) => (index !== 0 || !desk.lesson ? desk : { ...desk, lesson: { ...desk.lesson, studentSlots: [manual, desk.lesson.studentSlots[0]] as [StudentEntry | null, StudentEntry | null] } })),
    }))
    const planned = cellOf(buildWeek(rows, [board]))
    expect(planned.desks[0].lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['s001', 's003'])
    expect(planned.desks[1].lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['s002', null])

    for (const templateOriginRules of [false, true]) {
      const remerged = cellOf(remerge([board], rows, templateOriginRules)[0])
      expect(remerged.desks[0].lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['s001', 's003'])
      expect(remerged.desks[0].teacher).toBe(planned.desks[0].teacher)
    }
  })
})
