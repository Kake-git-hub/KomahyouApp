// 同席不可（docs/spec-template-conflict-v2.md §11）の テンプレ保存の反映（差分反映）と振替の追従（Task 5）。
// - 印 noCompanion はテンプレ由来（反映のたびに新テンプレのとおり）。「この日だけ同席可」noCompanionReleased は手入力（反映で残す・印が消えたら一緒に消える）。
// - 閉じた席（隣の生徒の印が効いている空席）は、差分反映が手入力を「回す」先・保留の下段を 1 行へ戻す先・振替の追従の置き先にしない。
// - すでに隣に居る手入力は消さない・動かさない（D4）。
// INV-02（手入力を消さない・動かさない）・INV-03（差分反映の結果＝再マージの不動点・2 回当てても同じ）・INV-13（保留の下段は週データに出ない）。
import { describe, expect, it } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { ClassroomSettings } from '../../types/appState'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from './types'
import { buildManagedScheduleCellsForRange, buildMovedSourceStatusEntry, computeTemplateDiffApplyForBoard, prepareStudentForMove, remergeBoardWeeksWithManagedData } from './ScheduleBoardScreen'
import { findNoCompanionViolationSeats, isSeatClosedByNoCompanion } from './noCompanion'
import { buildTemplatePendingDeskKey, type TemplatePendingDeskMap } from './templatePendingDesks'
import { computePendingDeskCollapse } from './templateDiffApply'
import { planWholeDayTransferPlacements } from './templateTransferFollow'
import { diffTemplateDefinitions } from './templateDefinitionDiff'
import { buildRegularLessonsFromTemplate, resolveTemplateDiffBaseline, type RegularLessonTemplate } from '../regular-template/regularLessonTemplate'
import { combineDataSignature, stringifySignaturePart, type DataSignatureSlices } from '../../utils/dataSignatureDigest'

const WEEK_START = '2026-10-05'
const WEEK_END = '2026-10-11'
const DATE = '2026-10-07'
const SLOT = 5
const CELL_ID = `${DATE}_${SLOT}`
const TODAY_KEY = '2026-09-29'
const CREATED_AT = '2026-09-29T10:00:00.000Z'

const studentRow = (id: string, name: string): StudentRow => ({ id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' })
const teacherRow = (id: string, name: string): TeacherRow => ({ id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] })
const students = [studentRow('s001', '生徒A'), studentRow('s002', '生徒B'), studentRow('s003', '生徒C')]
const teachers = [teacherRow('t001', '講師A'), teacherRow('t002', '講師B')]
const row = (id: string, teacherId: string, student1Id: string, extra: Partial<RegularLessonRow> = {}): RegularLessonRow => ({
  id, schoolYear: 2026, teacherId, student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id: '', subject2: '',
  student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: SLOT,
  ...extra,
})
const MARKED = [row('r0', 't001', 's001', { noCompanion: true }), row('r1', 't002', '')]
const UNMARKED = [row('r0', 't001', 's001'), row('r1', 't002', '')]
const settings = (extra: Partial<ClassroomSettings> = {}) => ({ closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 2, templateFreezeBeforeDate: DATE, ...extra }) as ClassroomSettings

function buildWeek(rows: RegularLessonRow[]) {
  return buildManagedScheduleCellsForRange({ range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings(), teachers, students, regularLessons: rows, boardWeeks: [] })
}
const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL_ID)!
const desk0Of = (weeks: SlotCell[][]) => cellOf(weeks).desks[0]
/** 机 0 を差し替えた週。 */
const withDesk0 = (week: SlotCell[], update: (desk: DeskCell) => DeskCell) => week.map((cell) => (cell.id !== CELL_ID ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === 0 ? update(desk) : desk)) }))
const withDesk0Slots = (week: SlotCell[], slots: (current: [StudentEntry | null, StudentEntry | null]) => [StudentEntry | null, StudentEntry | null]) => withDesk0(week, (desk) => ({ ...desk, lesson: { ...(desk.lesson ?? { id: `${desk.id}_hand` }), studentSlots: slots(desk.lesson?.studentSlots ?? [null, null]) } }))
const makeup = (): StudentEntry => ({ id: 'mk_s002', name: '生徒B', managedStudentId: 's002', grade: '中2', subject: '英', lessonType: 'makeup', teacherType: 'normal', makeupSourceDate: '2026-10-06', makeupSourceLabel: '10/6(月) 2限' })
const manualC = (): StudentEntry => ({ id: 'manual_s003', name: '生徒C', managedStudentId: 's003', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', manualAdded: true })
const ids = (slots: ReadonlyArray<StudentEntry | null> | undefined) => (slots ?? [null, null]).map((student) => student?.managedStudentId ?? null)

function save(weeks: SlotCell[][], rows: RegularLessonRow[], pendingDesks: TemplatePendingDeskMap = {}, classroomSettings = settings()) {
  return computeTemplateDiffApplyForBoard({
    scheduleCountAdjustments: [], weeks, classroomSettings, teachers, students, regularLessons: rows, effectiveStartDate: DATE,
    suppressedRegularLessonOccurrences: [], templatePendingDesks: pendingDesks, createdAt: CREATED_AT, manualMakeupAdjustments: {},
  })
}
function remerge(weeks: SlotCell[][], rows: RegularLessonRow[], pendingDesks: TemplatePendingDeskMap, classroomSettings = settings()) {
  return remergeBoardWeeksWithManagedData(weeks, { classroomSettings, teachers, students, regularLessons: rows, suppressedRegularLessonOccurrences: [], todayKey: TODAY_KEY, templateOriginRules: { pendingDesks } })
}
/** 保存 → 保存直後の再マージ 2 回が保存の結果と同じ（不動点）、もう一度保存しても同じ（INV-03）。 */
function saveAndCheckFixedPoint(weeks: SlotCell[][], rows: RegularLessonRow[], pendingDesks: TemplatePendingDeskMap = {}, classroomSettings = settings()) {
  const saved = save(weeks, rows, pendingDesks, classroomSettings)
  const once = remerge(saved.nextWeeks, rows, saved.nextPendingDesks, classroomSettings)
  expect(cellOf(once)).toEqual(cellOf(saved.nextWeeks))
  expect(cellOf(remerge(once, rows, saved.nextPendingDesks, classroomSettings))).toEqual(cellOf(saved.nextWeeks))
  const again = save(saved.nextWeeks, rows, saved.nextPendingDesks, classroomSettings)
  expect(cellOf(again.nextWeeks)).toEqual(cellOf(saved.nextWeeks))
  expect(again.nextPendingDesks).toEqual(saved.nextPendingDesks)
  const desk0 = desk0Of(saved.nextWeeks)
  return { saved, desk0, lower: saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, desk0.id)]?.lower }
}

describe('同席不可: テンプレ保存（計画 buildTemplateDiffSavePlan と同じ部品）で印だけを付けた・外した保存が盤面へ届く（Review Focus 4）', () => {
  const template = (noCompanion: boolean): RegularLessonTemplate => ({
    version: 1,
    effectiveStartDate: DATE,
    savedAt: CREATED_AT,
    cells: [{ dayOfWeek: 3, slotNumber: SLOT, desks: [
      { deskIndex: 1, teacherId: 't001', students: [{ studentId: 's001', subject: '数', note: '', ...(noCompanion ? { noCompanion: true as const } : {}) }, null] },
      { deskIndex: 2, teacherId: 't002', students: [null, null] },
    ] }],
  })
  /** buildTemplateDiffSavePlan（ScheduleBoardScreen）と同じ順: テンプレ → 授業行・保存前のテンプレとの定義の差 → 保存後の教室設定で差分反映。 */
  function planAndSave(weeks: SlotCell[][], previous: RegularLessonTemplate, next: RegularLessonTemplate, pendingDesks: TemplatePendingDeskMap = {}) {
    const rows = buildRegularLessonsFromTemplate({ template: next, teachers, students })
    const baseline = resolveTemplateDiffBaseline({ template: previous, deskCount: 2, teachers, students, todayKey: TODAY_KEY })
    const definitionDiff = diffTemplateDefinitions(baseline, next)
    const nextSettings = settings({ regularLessonTemplate: next, templateFreezeBeforeDate: next.effectiveStartDate })
    const saved = save(weeks, rows, pendingDesks, nextSettings)
    return { rows, definitionDiff, nextSettings, saved }
  }

  it('印だけを付けた保存 → 「変更あり」になり、今日以降の週のその生徒に印が付いて隣の席が閉じる。印だけを外した保存 → 印も「この日だけ同席可」も消える', () => {
    const unmarked = template(false)
    const marked = template(true)
    const board = [buildManagedScheduleCellsForRange({ range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings({ regularLessonTemplate: unmarked }), teachers, students, regularLessons: buildRegularLessonsFromTemplate({ template: unmarked, teachers, students }), boardWeeks: [] })]
    expect(desk0Of(board).lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')

    const on = planAndSave(board, unmarked, marked)
    expect(on.definitionDiff.changedSlotKeys.length).toBeGreaterThan(0)
    const markedDesk = desk0Of(on.saved.nextWeeks)
    expect(markedDesk.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
    expect(markedDesk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(markedDesk, 1)).toBe(true)
    // 保存直後の再マージ（保存後の教室設定・授業行）でも同じ（不動点）
    expect(cellOf(remerge(on.saved.nextWeeks, on.rows, on.saved.nextPendingDesks, on.nextSettings))).toEqual(cellOf(on.saved.nextWeeks))

    // 「この日だけ同席可」にしてから印を外す
    const released = [withDesk0Slots(on.saved.nextWeeks[0], ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])]
    const off = planAndSave(released, marked, unmarked, on.saved.nextPendingDesks)
    expect(off.definitionDiff.changedSlotKeys.length).toBeGreaterThan(0)
    const clearedStudent = desk0Of(off.saved.nextWeeks).lesson?.studentSlots[0]
    expect(clearedStudent?.managedStudentId).toBe('s001')
    expect(clearedStudent).not.toHaveProperty('noCompanion')
    expect(clearedStudent).not.toHaveProperty('noCompanionReleased')
    expect(cellOf(remerge(off.saved.nextWeeks, off.rows, off.saved.nextPendingDesks, off.nextSettings))).toEqual(cellOf(off.saved.nextWeeks))
  })
})

describe('同席不可: 差分反映（computeTemplateDiffApply）の席の規則', () => {
  it('手入力の振替が印のある生徒の席に居る → 2 行（上＝テンプレ・下＝手入力）。隣の閉じた席へは回さない', () => {
    const board = [withDesk0Slots(buildWeek(UNMARKED), () => [makeup(), null])]
    const { desk0, lower } = saveAndCheckFixedPoint(board, MARKED)
    expect(ids(desk0.lesson?.studentSlots)).toEqual(['s001', null])
    expect(desk0.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(ids(lower?.lesson?.studentSlots)).toEqual(['s002', null])
  })

  it('★Review Focus 1: 同じ席に手入力が 2 件（上段の振替・保留の下段の手動追加）→ 2 件目は閉じた隣の席の上段へ回さず、下段の隣の席へ', () => {
    const base = buildWeek(UNMARKED)
    const board = [withDesk0Slots(base, () => [makeup(), null])]
    const deskId = desk0Of(board).id
    const pending: TemplatePendingDeskMap = { [buildTemplatePendingDeskKey(CELL_ID, deskId)]: { lower: { lesson: { id: 'pending_lower', studentSlots: [manualC(), null] } }, effectiveStartDate: '2026-09-30', createdAt: CREATED_AT } }
    const { desk0, lower } = saveAndCheckFixedPoint(board, MARKED, pending)
    expect(ids(desk0.lesson?.studentSlots)).toEqual(['s001', null])
    expect(isSeatClosedByNoCompanion(desk0, 1)).toBe(true)
    expect(findNoCompanionViolationSeats(desk0)).toEqual([])
    expect(ids(lower?.lesson?.studentSlots)).toEqual(['s002', 's003'])
  })

  it('守り: 印の無いテンプレでは今までどおり 2 件目は空いた隣の席の上段へ入る', () => {
    const board = [withDesk0Slots(buildWeek(UNMARKED), () => [makeup(), null])]
    const deskId = desk0Of(board).id
    const pending: TemplatePendingDeskMap = { [buildTemplatePendingDeskKey(CELL_ID, deskId)]: { lower: { lesson: { id: 'pending_lower', studentSlots: [manualC(), null] } }, effectiveStartDate: '2026-09-30', createdAt: CREATED_AT } }
    const { desk0, lower } = saveAndCheckFixedPoint(board, UNMARKED, pending)
    expect(ids(desk0.lesson?.studentSlots)).toEqual(['s001', 's003'])
    expect(ids(lower?.lesson?.studentSlots)).toEqual(['s002', null])
  })

  it('手入力の振替が隣の席に居る → そのまま残る（消えない・動かない・D4）。警告の対象', () => {
    const board = [withDesk0Slots(buildWeek(UNMARKED), ([s0]) => [s0, makeup()])]
    const { desk0, lower } = saveAndCheckFixedPoint(board, MARKED)
    expect(ids(desk0.lesson?.studentSlots)).toEqual(['s001', 's002'])
    expect(desk0.lesson?.studentSlots[1]).toEqual(makeup())
    expect(lower).toBeUndefined()
    expect(findNoCompanionViolationSeats(desk0)).toEqual([0])
  })

  it('★Review Focus 2: 「この日だけ同席可」は保存の反映でも残る（2 回保存しても・再マージしても）。印を外す保存で一緒に消える', () => {
    const board = [withDesk0Slots(buildWeek(MARKED), ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])]
    const { desk0 } = saveAndCheckFixedPoint(board, MARKED)
    expect(desk0.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(desk0.lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
    expect(isSeatClosedByNoCompanion(desk0, 1)).toBe(false)

    const cleared = saveAndCheckFixedPoint(board, UNMARKED).desk0.lesson?.studentSlots[0]
    expect(cleared?.managedStudentId).toBe('s001')
    expect(cleared).not.toHaveProperty('noCompanion')
    expect(cleared).not.toHaveProperty('noCompanionReleased')
  })

  it('「この日だけ同席可」の机では、2 件目の手入力は開いた隣の席の上段へ入る（閉じていない）。盤面で別の席に居た s001 の「この日だけ同席可」も引き継ぐ', () => {
    const markedWeek = buildWeek(MARKED)
    const templateA = desk0Of([markedWeek]).lesson!.studentSlots[0]!
    // 盤面: 生徒 1 = 振替、生徒 2 = 「この日だけ同席可」の s001。テンプレは s001 を生徒 1 に置く。
    const board = [withDesk0Slots(markedWeek, () => [makeup(), { ...templateA, noCompanionReleased: true }])]
    const deskId = desk0Of(board).id
    const pending: TemplatePendingDeskMap = { [buildTemplatePendingDeskKey(CELL_ID, deskId)]: { lower: { lesson: { id: 'pending_lower', studentSlots: [manualC(), null] } }, effectiveStartDate: '2026-09-30', createdAt: CREATED_AT } }
    const { desk0, lower } = saveAndCheckFixedPoint(board, MARKED, pending)
    expect(desk0.lesson?.studentSlots[0]?.managedStudentId).toBe('s001')
    expect(desk0.lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
    expect(ids(desk0.lesson?.studentSlots)).toEqual(['s001', 's003'])
    expect(ids(lower?.lesson?.studentSlots)).toEqual(['s002', null])
  })

  it('印の無いテンプレ・盤面の差分反映は、生徒の項目に noCompanion / noCompanionReleased を足さない（今と同じ）', () => {
    const board = [withDesk0Slots(buildWeek(UNMARKED), ([s0]) => [s0, makeup()])]
    const saved = save(board, UNMARKED)
    for (const desk of saved.nextWeeks.flat().flatMap((cell) => cell.desks)) {
      for (const student of desk.lesson?.studentSlots ?? []) {
        if (!student) continue
        expect(student).not.toHaveProperty('noCompanion')
        expect(student).not.toHaveProperty('noCompanionReleased')
      }
    }
  })
})

describe('同席不可: 保留の下段を 1 行へ戻す（computePendingDeskCollapse → mergeLowerStudentsIntoFreeSeats / occupancyOf）', () => {
  const marked = (extra: Partial<StudentEntry> = {}): StudentEntry => ({ id: 'mg_s001', name: '生徒A', managedStudentId: 's001', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', noCompanion: true, ...extra })
  const deskWith = (upper: StudentEntry): DeskCell => ({ id: 'd0', teacher: '講師A', lesson: { id: 'board_l0', studentSlots: [upper, null] } })

  it('下段の生徒の元の席が閉じた席なら 1 行へ戻さない（空きと数えない）。「この日だけ同席可」なら戻す', () => {
    const lower = { lesson: { id: 'pending_lower', studentSlots: [null, makeup()] as [StudentEntry | null, StudentEntry | null] } }
    expect(computePendingDeskCollapse(deskWith(marked()), { lower }, { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
    const released = computePendingDeskCollapse(deskWith(marked({ noCompanionReleased: true })), { lower }, { dateKey: DATE })
    expect(released.ok).toBe(true)
    if (released.ok) expect(ids(released.nextDesk.lesson?.studentSlots)).toEqual(['s001', 's002'])
    // 守り: 印の無い机は今までどおり戻す
    const plain = computePendingDeskCollapse(deskWith({ ...marked(), noCompanion: undefined }), { lower }, { dateKey: DATE })
    expect(plain.ok).toBe(true)
  })

  it('下段のメモも閉じた席へは戻さない（D11）', () => {
    const lower = { memoSlots: [null, 'メモ'] as [string | null, string | null] }
    expect(computePendingDeskCollapse(deskWith(marked()), { lower }, { dateKey: DATE })).toEqual({ ok: false, reason: 'memo-overflow' })
    const plain = computePendingDeskCollapse(deskWith({ ...marked(), noCompanion: undefined }), { lower }, { dateKey: DATE })
    expect(plain.ok && plain.nextDesk.memoSlots).toEqual([null, 'メモ'])
  })
})

describe('同席不可: 振替の追従（planWholeDayTransferPlacements）は閉じた席を行き先に選ばない', () => {
  const WED = DATE
  const THU = '2026-10-08'
  const student = (id: string, name: string, extra: Partial<StudentEntry> = {}): StudentEntry => ({ id, name, managedStudentId: id.replace(/_.*$/u, ''), grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', ...extra })
  const desk = (id: string, teacher: string, slots?: [StudentEntry | null, StudentEntry | null]): DeskCell => ({ id, teacher, ...(slots ? { lesson: { id: `lesson_${id}`, studentSlots: slots } } : {}) })
  const cell = (dateKey: string, desks: DeskCell[]): SlotCell => ({ id: `${dateKey}_${SLOT}`, dateKey, dayLabel: '', dateLabel: dateKey, slotLabel: `${SLOT}限`, slotNumber: SLOT, timeLabel: '', isOpenDay: true, desks })
  const movedB: StudentStatusEntry = { id: 'st_b', studentId: 'sB_t', sourceManagedLesson: true, name: '生徒B', managedStudentId: 'sB', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', teacherName: '講師A', dateKey: WED, slotNumber: SLOT, recordedAt: 'x', status: 'moved', sourceLessonId: 'src', moveDestinationDateKey: THU, moveDestinationSlotNumber: SLOT }
  const board = (thuDesk0: DeskCell) => [[
    cell(WED, [{ ...desk('w5d1', ''), statusSlots: [movedB, null] }, desk('w5d2', '')]),
    cell(THU, [thuDesk0, desk('t5d2', '講師B')]),
  ]]
  const skippedC = { student: student('sC_t', '生徒C'), dateKey: WED, slotNumber: SLOT, deskIndex: 0, seatIndex: 1 }
  const run = (weeks: SlotCell[][]) => planWholeDayTransferPlacements({ weeks, skipped: [skippedC], pendingDesks: {}, classroomSettings: settings(), effectiveStartDate: WED, settled: new Set(), prepareStudentForMove, buildMovedSourceStatusEntry })
  const makeupB = (extra: Partial<StudentEntry> = {}) => student('sB_mk', '生徒B', { lessonType: 'makeup', makeupSourceDate: WED, makeupSourceLabel: '2026/10/7(水) 5限', ...extra })

  it('同じ机番号の机の空いた席が同席不可で閉じていれば、同じコマの別の机へ置く', () => {
    const plan = run(board(desk('t5d1', '講師A', [makeupB({ noCompanion: true }), null])))
    expect(plan.placed).toEqual([expect.objectContaining({ deskId: 't5d2', fallbackDesk: true })])
    const thu = plan.weeks[0].find((entry) => entry.id === `${THU}_${SLOT}`)!
    expect(ids(thu.desks[0].lesson?.studentSlots)).toEqual(['sB', null])
  })

  it('守り: 印が無い・「この日だけ同席可」なら今までどおり同じ机の空いた席', () => {
    for (const extra of [{}, { noCompanion: true as const, noCompanionReleased: true as const }]) {
      const plan = run(board(desk('t5d1', '講師A', [makeupB(extra), null])))
      expect(plan.placed).toEqual([expect.objectContaining({ deskId: 't5d1', seatIndex: 1, fallbackDesk: false })])
    }
  })
})

describe('同席不可: 未保存の判定（dataSignatureDigest）', () => {
  const slices = (regularLessons: RegularLessonRow[]): DataSignatureSlices => ({ regularLessons, students: [], teachers: [], specialSessions: [], autoAssignRules: [], pairConstraints: [], classroomSettings: {}, managers: [], groupLessons: [] })

  it('盤面の印の有無・「この日だけ同席可」の有無、授業行の印の有無で署名が変わる', () => {
    const base = buildWeek(UNMARKED)
    const marked = withDesk0Slots(base, ([s0, s1]) => [{ ...s0!, noCompanion: true }, s1])
    const released = withDesk0Slots(marked, ([s0, s1]) => [{ ...s0!, noCompanionReleased: true }, s1])
    const parts = [base, marked, released].map((week) => stringifySignaturePart({ weeks: [week] }))
    expect(new Set(parts).size).toBe(3)
    expect(combineDataSignature(parts[0], slices(MARKED))).not.toBe(combineDataSignature(parts[0], slices(UNMARKED)))
  })
})
