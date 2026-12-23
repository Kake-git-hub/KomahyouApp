import { describe, expect, it, vi } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { ClassroomSettings } from '../../types/appState'
import type { DeskCell, SlotCell, StudentEntry } from './types'
import {
  buildManagedScheduleCellsForRange,
  buildScheduleCellsForRange,
  computeStudentMove,
  computeTeacherMove,
  computeTemplateDiffApplyForBoard,
  ensureWeeksCoverDateRange,
  overlayBoardWeeksOnScheduleCells,
  remergeBoardWeeksWithManagedData,
} from './ScheduleBoardScreen'
import { buildTemplatePendingDeskKey } from './templatePendingDesks'
import { restDeskTeacher } from './teacherRest'
import { packSortCellDesks, seatSortCells } from './deskSort'
import { openTeacherScheduleHtml } from '../../utils/scheduleHtml'
import { buildTeacherAssignments, collectTeacherAssignmentEntries } from '../../utils/scheduleViewData'
import * as wholeDay from './wholeDayTransferPair.fixture'

/**
 * INV-01 操作マトリクステスト（台帳: docs/spec-invariants.md）
 *
 * 保証 INV-01【強制】: 講師日程表では、生徒の各コマは「盤面で実際に置かれた机の講師」1名のみに
 *   表示される。旧担当（基本データ上の通常授業講師=テンプレ講師）や別の机の講師のページに
 *   同じ生徒が二重表示されてはならず、また置いた机の講師のページから漏れてもいけない。
 *
 * 違反履歴: v1.5.388（同コマ内で別講師の机へ生徒移動 → 旧講師にも二重表示） /
 *   v1.5.436（講師D&D入れ替え=swap → 旧講師・新講師の両ページに二重表示）。
 *
 * マトリクス:
 *   操作     = 配置(新規) / 移動(同コマ別講師机) / 入替(講師swap) / 削除(講師) / 生徒swap
 *   確認点   = 直後(盤面の実配置) / テンプレ再マージ後 / 保存→再読込相当(serialize往復)
 *
 * 各セル = 小さな fixture + 1操作 + 帰属一意の両方向アサート
 *   (「新講師のページに1回だけ出る」 かつ 「旧講師のページに出ない」)。
 *
 * 既存の担保（重複を避けるため薄い確認 or 省略にとどめる）:
 *   - 移動×直後/再マージ/serialize: ScheduleBoardScreen.test.ts:1207
 *   - 移動×serialize(payload regularTeacherIds): scheduleHtml.test.ts:2365
 *   - swap×直後(id補完): ScheduleBoardScreen.test.ts:4635 / 4663
 *   - swap×serialize端到端(buildTeacherAssignments): scheduleHtml.test.ts:2543
 *   本ファイルは【空セル】(配置(新規)全点 / 移動×serialize両方向 / swap×再マージ往復 /
 *   削除×dup観点 / 生徒swap全点)を厚く埋める。
 */

const classroomSettings: ClassroomSettings = {
  closedWeekdays: [0],
  holidayDates: [],
  forceOpenDates: [],
  deskCount: 14,
}

// 2026-07-24 は金曜(dayOfWeek=5)。テンプレ通常授業は Fri/5限に置く。
const FRI = '2026-07-24'
const CELL_ID = `${FRI}_5`
const RANGE = { startDate: '2026-07-20', endDate: '2026-07-26', periodValue: '' }

function createTeacher(overrides: Partial<TeacherRow> = {}): TeacherRow {
  return {
    id: 'teacher-1',
    name: '田中 太郎',
    displayName: '田中',
    email: 'teacher@example.com',
    entryDate: '2025-04-01',
    withdrawDate: '未定',
    subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '数', maxGrade: '高3' }],
    ...overrides,
  }
}

function createStudent(overrides: Partial<StudentRow> = {}): StudentRow {
  return {
    id: 'student-1',
    name: '山田 花子',
    displayName: '山田',
    email: 'student@example.com',
    entryDate: '2025-04-01',
    withdrawDate: '未定',
    birthDate: '2012-05-01',
    ...overrides,
  }
}

function createRegularLesson(overrides: Partial<RegularLessonRow> = {}): RegularLessonRow {
  return {
    id: 'regular-1',
    schoolYear: 2026,
    teacherId: 'teacher-1',
    student1Id: 'student-1',
    subject1: '英',
    startDate: '2026-04-01',
    endDate: '未定',
    student2Id: '',
    subject2: '',
    student2StartDate: '',
    student2EndDate: '',
    nextStudent1Id: '',
    nextSubject1: '',
    nextStudent2Id: '',
    nextSubject2: '',
    dayOfWeek: 5,
    slotNumber: 5,
    ...overrides,
  }
}

function mkStudentEntry(overrides: Partial<StudentEntry> = {}): StudentEntry {
  return {
    id: 'entry-1',
    name: '丁田',
    managedStudentId: 'student-teida',
    grade: '中2',
    subject: '英',
    lessonType: 'regular',
    teacherType: 'normal',
    ...overrides,
  }
}

// 共通の登場人物: 講師X=甲野(丁田の通常授業担当) / 講師Y=乙川(青木の通常授業担当)。
const teacherX = createTeacher({ id: 't_kouno', name: '甲野 太郎', displayName: '甲野', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }] })
const teacherY = createTeacher({ id: 't_otsukawa', name: '乙川 仁', displayName: '乙川', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] })
const studentS1 = createStudent({ id: 'student-teida', name: '丁田 一郎', displayName: '丁田' })
const studentS2 = createStudent({ id: 'student-aoki', name: '青木 二郎', displayName: '青木' })
const allTeachers = [teacherX, teacherY]
const allStudents = [studentS1, studentS2]
// 丁田=甲野の英(Fri5) / 青木=乙川の数(Fri5)。
const regularLessons: RegularLessonRow[] = [
  createRegularLesson({ id: 'r-kouno-teida', teacherId: 't_kouno', student1Id: 'student-teida', subject1: '英' }),
  createRegularLesson({ id: 'r-otsukawa-aoki', teacherId: 't_otsukawa', student1Id: 'student-aoki', subject1: '数' }),
]

type SerializeOpts = { teachers?: TeacherRow[]; students?: StudentRow[]; regularLessons?: RegularLessonRow[] }

// ---- serialize往復ハーネス（生成HTML の schedule-data payload を取り出す） -------------------
// scheduleHtml.ts の createBasePayload → serializeCells → resolveRegularTeacherIds(非export) を
// 経由し、講師日程表 payload の desks（teacherId / regularTeacherIds / lesson.students）を得る。
function serializeTeacherPayloadCells(cells: SlotCell[], opts: SerializeOpts = {}): Array<{
  dateKey: string
  slotNumber: number
  desks: Array<{ teacher: string; teacherId?: string; regularTeacherIds?: string[]; lesson?: { students: Array<{ id?: string; name: string }> }; statuses?: unknown[] }>
}> {
  const write = vi.fn()
  const popup = { closed: false, document: { open() {}, write, close() {} }, focus() {}, postMessage() {} } as unknown as Window
  vi.stubGlobal('window', { open: () => popup, setTimeout: (cb: () => void) => { cb(); return 0 } })
  openTeacherScheduleHtml({
    cells,
    teachers: opts.teachers ?? allTeachers,
    students: opts.students ?? allStudents,
    regularLessons: opts.regularLessons ?? regularLessons,
    defaultStartDate: RANGE.startDate,
    defaultEndDate: RANGE.endDate,
    defaultPersonId: 't_kouno',
    titleLabel: 'INV-01',
    classroomSettings: { closedWeekdays: [0], holidayDates: [], forceOpenDates: [] },
    targetWindow: popup,
  } as Parameters<typeof openTeacherScheduleHtml>[0])
  const html = write.mock.calls[0]?.[0] as string
  vi.unstubAllGlobals()
  const match = html.match(/<script id="schedule-data" type="application\/json">([\s\S]*?)<\/script>/)
  expect(match).toBeTruthy()
  return JSON.parse(match![1]).cells
}

// serialize payload → 指定講師の日程に載る生徒名（lesson + status 由来）を集める。
function serializedTeacherStudentNames(cells: SlotCell[], teacher: { id: string; name: string; fullName: string }, opts: SerializeOpts = {}): string[] {
  const payloadCells = serializeTeacherPayloadCells(cells, opts)
  const assignmentMap = buildTeacherAssignments(payloadCells as Parameters<typeof buildTeacherAssignments>[0])
  return collectTeacherAssignmentEntries(assignmentMap, teacher as Parameters<typeof collectTeacherAssignmentEntries>[1])
    .flatMap((entry) => [
      ...(entry.students || []).map((s) => s.name),
      ...(entry.statuses || []).map((s) => s.name),
    ])
}

const asTeacherKey = (t: TeacherRow) => ({ id: t.id, name: t.displayName ?? t.name, fullName: t.name })

// 盤面(SlotCell[])から、指定生徒名を studentSlots に持つ机の講師名を集める（直後の実配置検査用）。
function boardTeachersHoldingStudent(cells: SlotCell[], studentName: string): string[] {
  const teachers: string[] = []
  for (const cell of cells) {
    for (const desk of cell.desks) {
      const slots = desk.lesson?.studentSlots ?? []
      if (slots.some((s) => s?.name === studentName)) teachers.push(desk.teacher)
    }
  }
  return teachers
}

type RemergeOpts = { students?: StudentRow[]; regularLessons?: RegularLessonRow[]; suppressedRegularLessonOccurrences?: string[] }

// テンプレ再マージ(mergeManagedWeek)を通した講師日程セルを得る。
// 移動/入替で生じた suppressedRegularLessonOccurrences を渡すと、テンプレ側の当該通常授業行が
// 再付与されない（= 移動元講師の机に生徒が復活しない）。実挙動どおり必ずスレッドする。
function remergeScheduleCells(boardWeeks: SlotCell[][], opts: RemergeOpts = {}): SlotCell[] {
  return buildScheduleCellsForRange({
    range: RANGE,
    fallbackStartDate: RANGE.startDate,
    fallbackEndDate: RANGE.endDate,
    classroomSettings,
    teachers: allTeachers,
    students: opts.students ?? allStudents,
    regularLessons: opts.regularLessons ?? regularLessons,
    boardWeeks,
    suppressedRegularLessonOccurrences: opts.suppressedRegularLessonOccurrences ?? [],
  })
}

// ============================================================================
// 操作1: 配置(新規) — 振替(makeup)を、元授業の担当(甲野)とは別の講師(乙川)の机へ新規配置。
//   「新規配置」は同スロットの通常授業を重複配置できない(findDuplicateStudentInCell)ため、
//   通常授業を別講師机へ置くのは操作2(移動)に相当する。ここでは realistic な新規配置=振替の配置を扱う。
//   INV-01: 振替を置いた机の講師(乙川)のページにのみ出て、元授業の担当(甲野)には出ない。
// ============================================================================
describe('INV-01 マトリクス: 配置(新規select) — 振替を別講師の机に置く', () => {
  // 丁田の通常授業は火曜(甲野)。金曜5限へその振替を、乙川(id保持)の机に新規配置した盤面。
  const placeLessons: RegularLessonRow[] = [
    createRegularLesson({ id: 'r-kouno-teida-tue', teacherId: 't_kouno', student1Id: 'student-teida', subject1: '英', dayOfWeek: 2, slotNumber: 4 }),
  ]
  const buildPlacedBoard = (teacherIdOnDesk: string | undefined): SlotCell[][] => ([[
    {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        // 乙川の机に丁田の振替を新規配置。手動選択(setManualTeacherAssignment)相当で id を保持。
        { id: `${CELL_ID}_desk_1`, teacher: '乙川', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: teacherIdOnDesk, lesson: { id: 'placed-teida', studentSlots: [mkStudentEntry({ id: 'teida-1', lessonType: 'makeup', makeupSourceDate: '2026-07-21', makeupSourceLabel: '2026/7/21(火) 4限' }), null] } },
      ],
    } as unknown as SlotCell,
  ]])

  it('直後: 丁田(振替)は乙川の机にのみ在り、他机には無い', () => {
    const board = buildPlacedBoard('t_otsukawa')
    const holders = boardTeachersHoldingStudent(board[0], '丁田')
    expect(holders).toEqual(['乙川'])
  })

  it('テンプレ再マージ後: 丁田(振替)は乙川の机にのみ残り、テンプレの甲野行で復活しない', () => {
    const board = buildPlacedBoard('t_otsukawa')
    const merged = remergeScheduleCells(board, { students: [studentS1], regularLessons: placeLessons })
    const fri5 = merged.filter((c) => c.dateKey === FRI && c.slotNumber === 5)
    const holders = fri5.flatMap((c) => boardTeachersHoldingStudent([c], '丁田'))
    expect(holders).toEqual(['乙川'])
  })

  it('保存→再読込相当(serialize往復): 丁田(振替)は乙川のページにだけ出て甲野(元授業担当)には出ない', () => {
    const board = buildPlacedBoard('t_otsukawa')
    const merged = remergeScheduleCells(board, { students: [studentS1], regularLessons: placeLessons })
    const namesX = serializedTeacherStudentNames(merged, asTeacherKey(teacherX), { students: [studentS1], regularLessons: placeLessons })
    const namesY = serializedTeacherStudentNames(merged, asTeacherKey(teacherY), { students: [studentS1], regularLessons: placeLessons })
    expect(namesY).toContain('丁田')
    expect(namesX).not.toContain('丁田')
  })
})

// ============================================================================
// 操作2: 移動(同コマ別講師机) — 甲野の机の丁田を、同コマの乙川(空き)机へ移動。
//   sameDayMoveSourceDate ガード + 机の講師名/id で乙川のページにのみ出る。
// ============================================================================
describe('INV-01 マトリクス: 移動(同コマ別講師机) — 生徒を別講師の空き机へ', () => {
  // テンプレから盤面週を生成し、丁田を同コマ内の乙川(空き)机へ移す。
  const buildMovedBoard = () => {
    // 丁田=甲野(Fri5 英)。乙川は生徒を持たない teacher-only 行(移動先の空き机)。
    const localRegularLessons: RegularLessonRow[] = [
      createRegularLesson({ id: 'r-kouno-teida', teacherId: 't_kouno', student1Id: 'student-teida', subject1: '英' }),
      createRegularLesson({ id: 'r-otsukawa-only', teacherId: 't_otsukawa', student1Id: '', subject1: '' }),
    ]
    const boardWeek = buildManagedScheduleCellsForRange({
      range: RANGE,
      fallbackStartDate: RANGE.startDate,
      fallbackEndDate: RANGE.endDate,
      classroomSettings,
      teachers: allTeachers,
      students: [studentS1],
      regularLessons: localRegularLessons,
      boardWeeks: [],
      suppressedRegularLessonOccurrences: [],
    })
    const targetCell = boardWeek.find((c) => c.dateKey === FRI && c.slotNumber === 5)!
    const oldDeskIndex = targetCell.desks.findIndex((d) => d.lesson?.studentSlots.some((s) => s?.managedStudentId === 'student-teida'))
    const newDeskIndex = targetCell.desks.findIndex((d) => !d.lesson && d.teacher === '乙川')
    const movingEntry = targetCell.desks[oldDeskIndex]!.lesson!.studentSlots.find((s) => s?.managedStudentId === 'student-teida')!
    const move = computeStudentMove({
      weeks: [boardWeek],
      weekIndex: 0,
      cells: boardWeek,
      movingStudentId: movingEntry.id,
      cellId: targetCell.id,
      deskIndex: newDeskIndex,
      studentIndex: 0,
      suppressedRegularLessonOccurrences: [],
      managedStudentByAnyName: new Map([[studentS1.name, studentS1], ['丁田', studentS1]]),
      resolveBoardStudentDisplayName: (n: string) => n,
    })
    expect(move.status).toBe('moved')
    if (move.status !== 'moved') throw new Error('move failed')
    return { nextWeeks: move.nextWeeks, localRegularLessons, suppressed: move.nextSuppressedRegularLessonOccurrences }
  }

  it('直後: 丁田は乙川の机にのみ在り、甲野の机には残らない', () => {
    const { nextWeeks } = buildMovedBoard()
    const holders = boardTeachersHoldingStudent(nextWeeks[0], '丁田')
    expect(holders).toEqual(['乙川'])
  })

  it('テンプレ再マージ後: 丁田は乙川の机にのみ残る(甲野行で復活しない)', () => {
    const { nextWeeks, localRegularLessons, suppressed } = buildMovedBoard()
    const merged = remergeScheduleCells(nextWeeks, { students: [studentS1], regularLessons: localRegularLessons, suppressedRegularLessonOccurrences: suppressed })
    const holders = boardTeachersHoldingStudent(merged, '丁田')
    expect(holders).toEqual(['乙川'])
  })

  it('保存→再読込相当(serialize往復): 丁田は乙川のページにだけ出て甲野に二重表示されない', () => {
    const { nextWeeks, localRegularLessons, suppressed } = buildMovedBoard()
    const merged = remergeScheduleCells(nextWeeks, { students: [studentS1], regularLessons: localRegularLessons, suppressedRegularLessonOccurrences: suppressed })
    const namesX = serializedTeacherStudentNames(merged, asTeacherKey(teacherX), { students: [studentS1], regularLessons: localRegularLessons })
    const namesY = serializedTeacherStudentNames(merged, asTeacherKey(teacherY), { students: [studentS1], regularLessons: localRegularLessons })
    expect(namesY).toContain('丁田')
    expect(namesX).not.toContain('丁田')
  })
})

// ============================================================================
// 操作3: 入替(講師swap) — computeTeacherMove で 2机の講師だけを入れ替える。
//   テンプレ由来で id 未保持の机でも、着地講師名から id を補完し帰属を一意に保つ。
//   直後は既存(4635)で担保済み → ここは【再マージ往復】を厚く埋める。
// ============================================================================
describe('INV-01 マトリクス: 入替(講師swap) — 講師ブロックのみ入替', () => {
  // 盤面: Fri5 に甲野(丁田)と乙川(青木)がテンプレ配置。どちらも id 未保持(stale)を再現。
  const buildSwappedBoard = () => {
    const boardWeeks = [[{
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '甲野', manualTeacher: false, teacherAssignmentTeacherId: undefined, lesson: { id: 'l-teida', studentSlots: [mkStudentEntry({ id: 'teida-1' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '乙川', manualTeacher: false, teacherAssignmentTeacherId: undefined, lesson: { id: 'l-aoki', studentSlots: [mkStudentEntry({ id: 'aoki-1', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    }]] as unknown as SlotCell[][]
    const move = computeTeacherMove({ weeks: boardWeeks, weekIndex: 0, cellId: CELL_ID, sourceDeskIndex: 0, targetDeskIndex: 1, teachers: allTeachers })
    expect(move.status).toBe('moved')
    if (move.status !== 'moved') throw new Error('swap failed')
    return move.nextWeeks
  }

  it('直後(薄い確認): 丁田は乙川机に、青木は甲野机に移り、各生徒は1机のみ', () => {
    const next = buildSwappedBoard()
    expect(boardTeachersHoldingStudent(next[0], '丁田')).toEqual(['乙川'])
    expect(boardTeachersHoldingStudent(next[0], '青木')).toEqual(['甲野'])
  })

  it('テンプレ再マージ(overlay)後: 入替後の帰属が保たれ、テンプレの元担当へ戻らない', () => {
    const next = buildSwappedBoard()
    // テンプレ側(元の担当: 甲野=丁田 / 乙川=青木)を managed セルとして overlay する。
    const managedCell = {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '甲野', teacherAssignmentTeacherId: 't_kouno', lesson: { id: 'managed_r-kouno_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'teida-m' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '乙川', teacherAssignmentTeacherId: 't_otsukawa', lesson: { id: 'managed_r-otsukawa_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'aoki-m', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    } as unknown as SlotCell
    const merged = overlayBoardWeeksOnScheduleCells([managedCell], next)
    // 入替の結果(丁田=乙川机 / 青木=甲野机)が維持され、元担当へ戻っていない。
    expect(boardTeachersHoldingStudent(merged, '丁田')).toEqual(['乙川'])
    expect(boardTeachersHoldingStudent(merged, '青木')).toEqual(['甲野'])
  })

  it('テンプレ再マージ(overlay)→serialize往復: 生徒は新担当のページにだけ出る', () => {
    const next = buildSwappedBoard()
    const managedCell = {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '甲野', teacherAssignmentTeacherId: 't_kouno', lesson: { id: 'managed_r-kouno_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'teida-m' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '乙川', teacherAssignmentTeacherId: 't_otsukawa', lesson: { id: 'managed_r-otsukawa_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'aoki-m', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    } as unknown as SlotCell
    const merged = overlayBoardWeeksOnScheduleCells([managedCell], next)
    const namesX = serializedTeacherStudentNames(merged, asTeacherKey(teacherX))
    const namesY = serializedTeacherStudentNames(merged, asTeacherKey(teacherY))
    // 丁田は新担当(乙川)にだけ / 青木は新担当(甲野)にだけ。旧担当への二重表示なし(両方向)。
    expect(namesY).toContain('丁田')
    expect(namesX).not.toContain('丁田')
    expect(namesX).toContain('青木')
    expect(namesY).not.toContain('青木')
  })
})

// ============================================================================
// 操作3b: 席まるごと入替(講師seat swap・2026-07-21) — computeTeacherMove swapMode:'seat'。
//   講師と生徒のペアを保ったまま席(desk.id)だけを交換する。講師だけ入替(操作3)と違い、
//   生徒は講師に付いて動くので「丁田=甲野 / 青木=乙川」の帰属が保たれる(ペア不変)。
//   INV-01観点: ペアが動いても各生徒は1机の講師にのみ表示され、旧位置に二重表示しない。
// ============================================================================
describe('INV-01 マトリクス: 席まるごと入替(seat swap) — 講師と生徒のペアを保ったまま席を交換', () => {
  const buildSeatSwappedBoard = () => {
    const boardWeeks = [[{
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '甲野', manualTeacher: false, teacherAssignmentTeacherId: undefined, lesson: { id: 'l-teida', studentSlots: [mkStudentEntry({ id: 'teida-1' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '乙川', manualTeacher: false, teacherAssignmentTeacherId: undefined, lesson: { id: 'l-aoki', studentSlots: [mkStudentEntry({ id: 'aoki-1', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    }]] as unknown as SlotCell[][]
    const move = computeTeacherMove({ weeks: boardWeeks, weekIndex: 0, cellId: CELL_ID, sourceDeskIndex: 0, targetDeskIndex: 1, teachers: allTeachers, swapMode: 'seat' })
    expect(move.status).toBe('moved')
    if (move.status !== 'moved') throw new Error('seat swap failed')
    return move.nextWeeks
  }

  it('直後: 丁田は甲野机(席2へ移動)に、青木は乙川机(席1へ移動)に付いて動き、ペアが保たれる', () => {
    const next = buildSeatSwappedBoard()
    // 講師だけ入替(操作3)なら丁田=乙川になるが、席まるごと入替では丁田=甲野のまま(ペア不変)。
    expect(boardTeachersHoldingStudent(next[0], '丁田')).toEqual(['甲野'])
    expect(boardTeachersHoldingStudent(next[0], '青木')).toEqual(['乙川'])
  })

  it('テンプレ再マージ(overlay)後: ペア(丁田=甲野 / 青木=乙川)が保たれ二重表示しない', () => {
    const next = buildSeatSwappedBoard()
    const managedCell = {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '甲野', teacherAssignmentTeacherId: 't_kouno', lesson: { id: 'managed_r-kouno_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'teida-m' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '乙川', teacherAssignmentTeacherId: 't_otsukawa', lesson: { id: 'managed_r-otsukawa_2026-07-24', note: '管理データ反映', studentSlots: [mkStudentEntry({ id: 'aoki-m', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    } as unknown as SlotCell
    const merged = overlayBoardWeeksOnScheduleCells([managedCell], next)
    expect(boardTeachersHoldingStudent(merged, '丁田')).toEqual(['甲野'])
    expect(boardTeachersHoldingStudent(merged, '青木')).toEqual(['乙川'])
  })

  it('serialize往復: 丁田は甲野のページに、青木は乙川のページにだけ出る(両方向・漏れも二重もなし)', () => {
    const next = buildSeatSwappedBoard()
    const namesX = serializedTeacherStudentNames(next[0], asTeacherKey(teacherX))
    const namesY = serializedTeacherStudentNames(next[0], asTeacherKey(teacherY))
    // 甲野(X)=丁田のみ / 乙川(Y)=青木のみ。
    expect(namesX).toContain('丁田')
    expect(namesX).not.toContain('青木')
    expect(namesY).toContain('青木')
    expect(namesY).not.toContain('丁田')
  })
})

// ============================================================================
// 操作4: 削除(講師) — handleDeleteTeacher 相当（teacher='' / source='deleted' /
//   teacherAssignmentTeacherId=削除した講師名）。講師のいなくなった机の生徒は、
//   テンプレ担当(regularTeacherIds)へ漏れて別ページに出てはいけない（dup観点）。
// ============================================================================
describe('INV-01 マトリクス: 削除(講師) — 講師を消した机の生徒がテンプレ担当へ漏れない', () => {
  // Fri5: 乙川机に丁田(丁田のテンプレ担当は甲野)、甲野机に青木を配置した盤面。
  const buildBoard = (): SlotCell[][] => ([[
    {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        { id: `${CELL_ID}_desk_1`, teacher: '乙川', manualTeacher: true, teacherAssignmentTeacherId: 't_otsukawa', lesson: { id: 'l-teida', studentSlots: [mkStudentEntry({ id: 'teida-1' }), null] } },
        { id: `${CELL_ID}_desk_2`, teacher: '甲野', manualTeacher: true, teacherAssignmentTeacherId: 't_kouno', lesson: { id: 'l-aoki', studentSlots: [mkStudentEntry({ id: 'aoki-1', name: '青木', managedStudentId: 'student-aoki', subject: '数' }), null] } },
      ],
    } as unknown as SlotCell,
  ]])

  // handleDeleteTeacher 相当の削除を desk1(乙川)へ適用する。
  const deleteTeacherOnDesk1 = (board: SlotCell[][]): SlotCell[][] => {
    const desk = board[0][0].desks[0]
    const deletedName = desk.teacher
    desk.teacher = ''
    desk.manualTeacher = true
    desk.teacherAssignmentSource = 'deleted'
    desk.teacherAssignmentSessionId = undefined
    desk.teacherAssignmentTeacherId = deletedName || undefined
    return board
  }

  it('直後: 講師を消した机は teacher が空になり、隣の青木は甲野机のまま', () => {
    const board = deleteTeacherOnDesk1(buildBoard())
    expect(board[0][0].desks[0].teacher).toBe('')
    // 青木は無関係の甲野机に残る。
    expect(boardTeachersHoldingStudent(board[0], '青木')).toEqual(['甲野'])
  })

  it('保存→再読込相当(serialize往復): 丁田は甲野(テンプレ担当)にも乙川にも出ない / 青木は甲野にのみ', () => {
    const board = deleteTeacherOnDesk1(buildBoard())
    const namesX = serializedTeacherStudentNames(board[0], asTeacherKey(teacherX))
    const namesY = serializedTeacherStudentNames(board[0], asTeacherKey(teacherY))
    // 講師を消した机の丁田は、テンプレ担当(甲野)へ regularTeacherIds 経由で漏れない。
    expect(namesX).not.toContain('丁田')
    // 乙川のページにも出ない(講師を外した=講師なしの授業)。
    expect(namesY).not.toContain('丁田')
    // 青木は自分の机の担当(甲野)にだけ出る(削除の巻き添えで消えたり重複したりしない)。
    expect(namesX).toContain('青木')
    expect(namesY).not.toContain('青木')
  })
})

// ============================================================================
// 操作5: 生徒swap — computeStudentMove で生徒同士を入れ替え(相手は移動元へ)。
//   両生徒とも同日移動(sameDayMoveSourceDate)扱いになり、各々の着地机の講師にのみ帰属する。
// ============================================================================
describe('INV-01 マトリクス: 生徒swap — 生徒2人を入れ替え', () => {
  // Fri5: 甲野机に丁田(甲野担当) / 乙川机に青木(乙川担当)。丁田を乙川机へ動かして入替。
  const buildSwappedBoard = () => {
    const boardWeek = buildManagedScheduleCellsForRange({
      range: RANGE,
      fallbackStartDate: RANGE.startDate,
      fallbackEndDate: RANGE.endDate,
      classroomSettings,
      teachers: allTeachers,
      students: allStudents,
      regularLessons,
      boardWeeks: [],
      suppressedRegularLessonOccurrences: [],
    })
    const cell = boardWeek.find((c) => c.dateKey === FRI && c.slotNumber === 5)!
    const teidaDeskIndex = cell.desks.findIndex((d) => d.lesson?.studentSlots.some((s) => s?.managedStudentId === 'student-teida'))
    const aokiDeskIndex = cell.desks.findIndex((d) => d.lesson?.studentSlots.some((s) => s?.managedStudentId === 'student-aoki'))
    expect(teidaDeskIndex).toBeGreaterThanOrEqual(0)
    expect(aokiDeskIndex).toBeGreaterThanOrEqual(0)
    const movingEntry = cell.desks[teidaDeskIndex]!.lesson!.studentSlots.find((s) => s?.managedStudentId === 'student-teida')!
    const move = computeStudentMove({
      weeks: [boardWeek],
      weekIndex: 0,
      cells: boardWeek,
      movingStudentId: movingEntry.id,
      cellId: cell.id,
      deskIndex: aokiDeskIndex,
      studentIndex: 0,
      suppressedRegularLessonOccurrences: [],
      managedStudentByAnyName: new Map([
        [studentS1.name, studentS1], ['丁田', studentS1],
        [studentS2.name, studentS2], ['青木', studentS2],
      ]),
      resolveBoardStudentDisplayName: (n: string) => n,
    })
    expect(move.status).toBe('moved')
    if (move.status !== 'moved') throw new Error('student swap failed')
    return { nextWeeks: move.nextWeeks, suppressed: move.nextSuppressedRegularLessonOccurrences }
  }

  it('直後: 丁田は乙川机に、青木は甲野机に入れ替わり、各生徒は1机のみ', () => {
    const { nextWeeks } = buildSwappedBoard()
    expect(boardTeachersHoldingStudent(nextWeeks[0], '丁田')).toEqual(['乙川'])
    expect(boardTeachersHoldingStudent(nextWeeks[0], '青木')).toEqual(['甲野'])
  })

  it('テンプレ再マージ後: 入替後の帰属が保たれ、テンプレの元担当へ戻らない', () => {
    const { nextWeeks, suppressed } = buildSwappedBoard()
    const merged = remergeScheduleCells(nextWeeks, { suppressedRegularLessonOccurrences: suppressed })
    expect(boardTeachersHoldingStudent(merged, '丁田')).toEqual(['乙川'])
    expect(boardTeachersHoldingStudent(merged, '青木')).toEqual(['甲野'])
  })

  it('保存→再読込相当(serialize往復): 丁田=乙川 / 青木=甲野 にだけ出て、旧担当へ二重表示されない', () => {
    const { nextWeeks, suppressed } = buildSwappedBoard()
    const merged = remergeScheduleCells(nextWeeks, { suppressedRegularLessonOccurrences: suppressed })
    const namesX = serializedTeacherStudentNames(merged, asTeacherKey(teacherX))
    const namesY = serializedTeacherStudentNames(merged, asTeacherKey(teacherY))
    expect(namesY).toContain('丁田')
    expect(namesX).not.toContain('丁田')
    expect(namesX).toContain('青木')
    expect(namesY).not.toContain('青木')
  })
})

// ============================================================================
// 操作6: 出欠記録のみの机 — 授業レコード(lesson)は無いが statusSlots に出欠が入った机。
//   実障害(2026-08-07 緑が丘校 8/6 4限): 講師Aの机が日程表の再マージで「空き机」と
//   みなされ、テンプレ足場講師(丁田)に teacher を上書きされた。statusSlots は机に残るため、
//   丙山のページは空白／丁田のページに他人の生徒が出る、という INV-01 の3例目の経路。
//   本番実測: 日大前12件・緑が丘3件（修正後 0 件）。
//
//   再現条件: 「講師が空でテンプレ足場でもない机」が1つも無い(=第1候補の find が空振り)コマで、
//   第2候補 find(!lesson && !manualTeacher) が出欠記録だけの机を掴む。
// ============================================================================
describe('INV-01 マトリクス: 出欠記録のみの机 — テンプレ足場講師に奪われない', () => {
  // 机2つだけの教室。desk0=乙川(テンプレ足場=非manual・出欠記録あり) / desk1=田中(manual)で埋める。
  const twoDeskSettings: ClassroomSettings = { closedWeekdays: [0], holidayDates: [], forceOpenDates: [], deskCount: 2 }
  // テンプレは Fri5 に「生徒のいない甲野の机」(足場講師)だけを生む。
  const scaffoldOnlyLessons: RegularLessonRow[] = [
    createRegularLesson({ id: 'r-kouno-scaffold', teacherId: 't_kouno', student1Id: '', subject1: '' }),
  ]

  const buildBoard = (): SlotCell[][] => ([[
    {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        // 乙川の机で青木の出席を記録済み。授業レコード(lesson)は持たない(実障害と同じ形)。
        {
          id: `${CELL_ID}_desk_1`,
          teacher: '乙川',
          manualTeacher: false,
          teacherAssignmentTeacherId: 't_otsukawa',
          statusSlots: [
            { id: 'st-aoki', name: '青木', managedStudentId: 'student-aoki', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', status: 'attended', teacherName: '乙川' },
            null,
          ],
        },
        // 第1候補(講師が空・非manual)の机を残さないための埋め机。
        { id: `${CELL_ID}_desk_2`, teacher: '田中', manualTeacher: true, teacherAssignmentTeacherId: 'teacher-1' },
      ],
    } as unknown as SlotCell,
  ]])

  const merge = (boardWeeks: SlotCell[][]) => buildScheduleCellsForRange({
    range: RANGE,
    fallbackStartDate: RANGE.startDate,
    fallbackEndDate: RANGE.endDate,
    classroomSettings: twoDeskSettings,
    teachers: allTeachers,
    students: allStudents,
    regularLessons: scaffoldOnlyLessons,
    boardWeeks,
    suppressedRegularLessonOccurrences: [],
  })

  it('テンプレ再マージ後: 出欠を記録した机の講師(乙川)が足場講師(甲野)に差し替わらない', () => {
    const merged = merge(buildBoard())
    const cell = merged.find((c) => c.dateKey === FRI && c.slotNumber === 5)
    const statusDesk = cell?.desks.find((desk) => (desk.statusSlots ?? []).some((s) => s?.name === '青木'))
    expect(statusDesk).toBeDefined()
    // 修正前はここが '甲野'(テンプレ足場講師)に上書きされていた。
    expect(statusDesk?.teacher).toBe('乙川')
    // 注: 非manual机の teacherAssignmentTeacherId は再マージで落ちる（INV-02 のテンプレ追従仕様・
    // 本修正の対象外）。帰属は payload の teacher.name(=displayName) 照合で成立する。
  })

  it('テンプレ再マージ後: 盤面に無い足場講師が別の机へ湧かない', () => {
    const merged = merge(buildBoard())
    const cell = merged.find((c) => c.dateKey === FRI && c.slotNumber === 5)
    // 出欠記録のある机は「埋まっている」ので、その index のテンプレ足場講師は消費済み扱いになる。
    expect(cell?.desks.filter((desk) => desk.teacher === '甲野')).toHaveLength(0)
  })

  it('保存→再読込相当(serialize往復): 青木は乙川のページにのみ出て、甲野のページには出ない', () => {
    const merged = merge(buildBoard())
    const namesX = serializedTeacherStudentNames(merged, asTeacherKey(teacherX), { regularLessons: scaffoldOnlyLessons })
    const namesY = serializedTeacherStudentNames(merged, asTeacherKey(teacherY), { regularLessons: scaffoldOnlyLessons })
    expect(namesY).toEqual(['青木'])
    expect(namesX).not.toContain('青木')
  })
})

// ============================================================================
// 操作7: boardOnly（日程表を盤面そのままで描く・boardOnlyScheduleCells＝全教室で有効）
//   オーナー確定 2026-08-07:「必ず盤面と日程表がそろうようにして」。開発用教室で先行(v1.5.472)後、
//   同日オーナー確定で全教室へ昇格。「テンプレにだけ残る通常授業」は**盤面が正**で裁定済み。
//   日程表は従来テンプレを読み直して盤面を重ね直しており、その作り直しが唯一のズレ発生源だった
//   （操作6 の実障害／テンプレにだけ残る通常授業が日程表に湧く 等）。boardOnly=true では
//   テンプレを読まず盤面をそのまま返すので、ズレる余地が構造的に無くなる。
//   ※ 日程表へ渡す盤面は呼び出し側の ensureWeeksCoverDateRange が未生成週をテンプレから
//     生成済みのため、再マージを外しても未来週が空白にならない（この前提を崩さないこと）。
// ============================================================================
describe('INV-01 マトリクス: boardOnly — 日程表が盤面と完全一致する', () => {
  // 空き机を1つ残す(3机)。テンプレの授業が着地できる状態にして、従来挙動との差を見えるようにする。
  const twoDeskSettings: ClassroomSettings = { closedWeekdays: [0], holidayDates: [], forceOpenDates: [], deskCount: 3 }
  // テンプレは Fri5 に「甲野の足場講師」と「乙川＋青木の通常授業」を生む（盤面には無い姿）。
  const templateLessons: RegularLessonRow[] = [
    createRegularLesson({ id: 'r-kouno-scaffold', teacherId: 't_kouno', student1Id: '', subject1: '' }),
    createRegularLesson({ id: 'r-otsukawa-aoki-fri', teacherId: 't_otsukawa', student1Id: 'student-aoki', subject1: '数' }),
  ]

  // 盤面: 乙川の机で丁田の出席を記録済み（授業レコードは持たない）。青木も甲野も盤面には居ない。
  const buildBoard = (): SlotCell[][] => ([[
    {
      id: CELL_ID,
      dateKey: FRI,
      dayLabel: '金',
      dateLabel: '7/24',
      slotLabel: '5限',
      slotNumber: 5,
      timeLabel: '19:40-21:10',
      isOpenDay: true,
      desks: [
        {
          id: `${CELL_ID}_desk_1`,
          teacher: '乙川',
          manualTeacher: false,
          teacherAssignmentTeacherId: 't_otsukawa',
          statusSlots: [
            { id: 'st-teida', name: '丁田', managedStudentId: 'student-teida', grade: '中2', subject: '英', lessonType: 'regular', teacherType: 'normal', status: 'attended', teacherName: '乙川' },
            null,
          ],
        },
        { id: `${CELL_ID}_desk_2`, teacher: '田中', manualTeacher: true, teacherAssignmentTeacherId: 'teacher-1' },
        { id: `${CELL_ID}_desk_3`, teacher: '', manualTeacher: false },
      ],
    } as unknown as SlotCell,
  ]])

  const merge = (boardWeeks: SlotCell[][], boardOnly: boolean) => buildScheduleCellsForRange({
    range: RANGE,
    fallbackStartDate: RANGE.startDate,
    fallbackEndDate: RANGE.endDate,
    classroomSettings: twoDeskSettings,
    teachers: allTeachers,
    students: allStudents,
    regularLessons: templateLessons,
    boardWeeks,
    suppressedRegularLessonOccurrences: [],
    boardOnly,
  })

  // 日程表に「出る」机だけを、講師＋人の組で取り出す（buildTeacherAssignments と同じ可視条件）。
  const visibleSignatures = (cells: SlotCell[]) => cells
    .filter((cell) => cell.dateKey === FRI && cell.slotNumber === 5)
    .flatMap((cell) => cell.desks)
    .filter((desk) => desk.teacher.trim() && (desk.lesson || (desk.statusSlots ?? []).some(Boolean)))
    .map((desk) => [
      desk.teacher,
      ...(desk.lesson?.studentSlots ?? []).filter(Boolean).map((s) => s!.name),
      ...(desk.statusSlots ?? []).filter(Boolean).map((s) => s!.name),
    ].join('/'))
    .sort()

  it('boardOnly=false(旧経路・ロールバック用に保持): テンプレにしか無い青木の通常授業が日程表にだけ湧く', () => {
    // 旧挙動の記録。これが「盤面に無いのに日程表に出る」の正体で、全教室昇格の理由。
    // この経路は本番からは呼ばれない(フラグ all-classrooms)が、戻せるよう挙動を固定しておく。
    const merged = merge(buildBoard(), false)
    expect(visibleSignatures(merged)).toContain('乙川/青木')
  })

  it('boardOnly=true: 日程表に出る机が盤面と完全に一致する（湧かない・消えない）', () => {
    const board = buildBoard()
    const merged = merge(board, true)
    expect(visibleSignatures(merged)).toEqual(visibleSignatures(board[0]))
    expect(visibleSignatures(merged)).toEqual(['乙川/丁田'])
  })

  it('boardOnly=true: 出欠を記録した机の講師はテンプレ足場講師に置き換わらない', () => {
    const merged = merge(buildBoard(), true)
    const statusDesk = merged
      .filter((cell) => cell.dateKey === FRI && cell.slotNumber === 5)
      .flatMap((cell) => cell.desks)
      .find((desk) => (desk.statusSlots ?? []).some((s) => s?.name === '丁田'))
    expect(statusDesk?.teacher).toBe('乙川')
    expect(statusDesk?.teacherAssignmentTeacherId).toBe('t_otsukawa')
  })

  it('boardOnly=true: 盤面を書き換えない（返り値はクローン）', () => {
    const board = buildBoard()
    const merged = merge(board, true)
    merged[0].desks[0].teacher = '書き換え'
    expect(board[0][0].desks[0].teacher).toBe('乙川')
  })
})

// ============================================================================
// 操作7-b: boardOnly の前提（この前提が崩れると未来週の日程表が空白になる）
//   日程表へ渡す盤面は呼び出し側の ensureWeeksCoverDateRange が未生成週をテンプレから生成する。
//   だからテンプレ再マージを外しても範囲内の日付が欠けない。ここを固定しておく。
// ============================================================================
describe('INV-01 マトリクス: boardOnly の前提 — 範囲内の日付が欠けない', () => {
  it('盤面がまだ前の週しか持たなくても、範囲の週がテンプレから生成され日程表に載る', () => {
    // 盤面は前週(7/13〜7/19)だけ。日程表の範囲(7/20〜7/26)は未生成 = 日程表を開くと初めて作られる。
    const priorWeek = buildManagedScheduleCellsForRange({
      range: { startDate: '2026-07-13', endDate: '2026-07-19', periodValue: '' },
      fallbackStartDate: '2026-07-13',
      fallbackEndDate: '2026-07-19',
      classroomSettings,
      teachers: allTeachers,
      students: allStudents,
      regularLessons,
      boardWeeks: [],
      suppressedRegularLessonOccurrences: [],
    })
    const boardWeeks = ensureWeeksCoverDateRange({
      weeks: [priorWeek],
      startDate: RANGE.startDate,
      endDate: RANGE.endDate,
      classroomSettings,
      teachers: allTeachers,
      students: allStudents,
      regularLessons,
    }).weeks

    const cells = buildScheduleCellsForRange({
      range: RANGE,
      fallbackStartDate: RANGE.startDate,
      fallbackEndDate: RANGE.endDate,
      classroomSettings,
      teachers: allTeachers,
      students: allStudents,
      regularLessons,
      boardWeeks,
      suppressedRegularLessonOccurrences: [],
      boardOnly: true,
    })

    // 開校日(月〜土。closedWeekdays=[0] なので日曜 7/26 は盤面にコマを持たない＝旧経路も同じ)。
    const datesInRange = new Set(cells.filter((cell) => cell.dateKey >= RANGE.startDate && cell.dateKey <= RANGE.endDate).map((cell) => cell.dateKey))
    for (const dateKey of ['2026-07-20', '2026-07-21', '2026-07-22', '2026-07-23', FRI, '2026-07-25']) {
      expect(datesInRange.has(dateKey)).toBe(true)
    }
    // 範囲内の金5限に、テンプレ由来の通常授業（丁田=甲野 / 青木=乙川）が生成時点で載っている。
    const fridayCells = cells.filter((cell) => cell.dateKey === FRI)
    expect(boardTeachersHoldingStudent(fridayCells, '丁田')).toEqual(['甲野'])
    expect(boardTeachersHoldingStudent(fridayCells, '青木')).toEqual(['乙川'])
  })
})

// ============================================================================
// 操作8: テンプレ差分反映の講師の揃え（Issue #72・spec-template-behavior Q21-9・受け入れ条件 6(a)〜(f)・regression-reviewer R-4）
//   テンプレ保存で机の講師がテンプレに揃う／QR 講師が残る／削除記録は復活しない／テンプレ机に講師がいなければ手置き講師は残り足場講師は外れる。
//   どの場合も、保存 → 盤面の再マージ（保存直後の effect）→ 日程表（boardOnly＝盤面の写し）→ serialize 往復で、
//   生徒は「盤面の机に実際に居る講師」1 名のページにだけ出て、旧担当（旧テンプレの講師）・新テンプレの講師（机に居ない場合）には出ない。
//   保留（2 行）の机の下段は日程表に出ない（INV-13）ので、講師のページにも出ない。
// ============================================================================
describe('INV-01 マトリクス: テンプレ差分反映の講師の揃え（Q21-9）— 生徒は実際の机の講師 1 名にだけ出る', () => {
  const studentS3 = createStudent({ id: 'student-tsuchii', name: '戊井 三郎', displayName: '戊井' })
  const teacherZ = createTeacher({ id: 't_heiyama', name: '丙山 次郎', displayName: '丙山', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '数', maxGrade: '高3' }] })
  const teachers = [teacherX, teacherY, teacherZ]
  const students = [studentS1, studentS2, studentS3]
  const diffSettings = { ...classroomSettings, deskCount: 3, templateFreezeBeforeDate: FRI }
  const row = (id: string, teacherId: string, studentId = '', subject = '英') => createRegularLesson({ id, teacherId, student1Id: studentId, subject1: studentId ? subject : '' })
  // 旧テンプレ: 机0=甲野(丁田・英)・机1=乙川(青木・数)
  const oldRows = [row('r0', 't_kouno', 'student-teida'), row('r1', 't_otsukawa', 'student-aoki', '数')]
  const makeupTsuchii = () => mkStudentEntry({ id: 'tsuchii-makeup', name: '戊井', managedStudentId: 'student-tsuchii', lessonType: 'makeup', makeupSourceDate: '2026-07-17', makeupSourceLabel: '2026/7/17(金) 5限' })

  function board(update: (desks: DeskCell[]) => DeskCell[]) {
    const week = buildManagedScheduleCellsForRange({
      range: RANGE, fallbackStartDate: RANGE.startDate, fallbackEndDate: RANGE.endDate,
      classroomSettings: { ...classroomSettings, deskCount: 3 }, teachers, students, regularLessons: oldRows, boardWeeks: [], suppressedRegularLessonOccurrences: [],
    })
    return week.map((cell) => (cell.id !== CELL_ID ? cell : { ...cell, desks: update(cell.desks) }))
  }

  const liveIdsOf = (desk: DeskCell) => (desk.lesson?.studentSlots ?? []).filter(Boolean).map((student) => student!.managedStudentId)
  // 保存 → 盤面の再マージ 2 回 → 日程表（boardOnly）。newRows は保存した新テンプレ（日程表の regularLessons にも渡す＝旧担当フォールバックの検査）。
  // previousRows を渡すと本番の保存と同じく保存の直前の並べ直し（templateDeskOrderRestore）を通る（2026-11-10・regression-reviewer M-1）。渡さない行は差分反映単体。
  function saveToSchedule(week: SlotCell[], newRows: RegularLessonRow[], previousRows?: RegularLessonRow[]) {
    const saved = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
      weeks: [week], classroomSettings: diffSettings, teachers, students, regularLessons: newRows,
      effectiveStartDate: FRI, suppressedRegularLessonOccurrences: [], templatePendingDesks: {}, createdAt: '2026-07-20T00:00:00.000Z', manualMakeupAdjustments: {},
      ...(previousRows ? { previousRegularLessons: previousRows } : {}),
    })
    // 機能フラグ templateDiffApply の教室の再マージ（第 2 版の規則〔§2-2〜§2-4〕を保存結果の保留マップ込みで当てる）。
    const remerge = (weeks: SlotCell[][]) => remergeBoardWeeksWithManagedData(weeks, {
      classroomSettings: diffSettings, teachers, students, regularLessons: newRows, suppressedRegularLessonOccurrences: saved.addedSuppressedRegularLessonOccurrences, todayKey: '2026-07-20',
      templateOriginRules: { pendingDesks: saved.nextPendingDesks },
    })
    const boardWeeks = remerge(remerge(saved.nextWeeks))
    const scheduleCells = buildScheduleCellsForRange({
      range: RANGE, fallbackStartDate: RANGE.startDate, fallbackEndDate: RANGE.endDate, classroomSettings: diffSettings, teachers, students,
      regularLessons: newRows, boardWeeks, suppressedRegularLessonOccurrences: saved.addedSuppressedRegularLessonOccurrences, boardOnly: true,
    })
    const fri5 = scheduleCells.filter((cell) => cell.id === CELL_ID)
    const pagesOf = (name: string) => teachers.filter((teacher) => serializedTeacherStudentNames(scheduleCells, asTeacherKey(teacher), { teachers, students, regularLessons: newRows }).includes(name)).map((teacher) => teacher.displayName)
    return { saved, fri5, pagesOf, boardDesk: (index: number) => boardWeeks.flat().find((cell) => cell.id === CELL_ID)!.desks[index] }
  }

  it('(a) テンプレ机に講師 T・既存が手置き M（印ありで中身が同じ）→ 机の講師は T（手置きの印は外れる）。丁田は T のページにだけ出て M・旧担当には出ない', () => {
    // 机0: 手置き丙山＋丁田（メモ＝印）。新テンプレ: 机0=乙川(丁田)・机1=甲野(青木)
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't_heiyama', memoSlots: ['連絡', null] } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_kouno', 'student-aoki', '数')]
    const { boardDesk, fri5, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '乙川', manualTeacher: false })
    expect(boardTeachersHoldingStudent(fri5, '丁田')).toEqual(['乙川'])
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('青木')).toEqual(['甲野'])
  })

  it('(a) 2 行の机でも講師は T。上段（テンプレの丁田）は T のページにだけ出て、下段（手置きの戊井の振替）はどの講師のページにも出ない', () => {
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_kouno', 'student-aoki', '数')]
    const { saved, boardDesk, pagesOf } = saveToSchedule(week, newRows)
    expect(saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, boardDesk(0).id)]).toBeDefined()
    expect(boardDesk(0).teacher).toBe('乙川')
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('戊井')).toEqual([])
  })

  it('(b) テンプレ机に講師なし・既存が手置き M（印ありで残す机）→ M が残り、戊井の振替は M のページにだけ出る', () => {
    // 机2（旧テンプレでは空）に手置き丙山＋戊井の振替。新テンプレは 2 机だけ（机2 は空）。
    const week = board((desks) => desks.map((desk, index) => (index === 2 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't_heiyama', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const { boardDesk, pagesOf } = saveToSchedule(week, oldRows)
    expect(boardDesk(2)).toMatchObject({ teacher: '丙山', manualTeacher: true })
    expect(pagesOf('戊井')).toEqual(['丙山'])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })

  it('(c) テンプレ机に講師なし・既存がテンプレ足場の講師（非 manual・印ありで残す机）→ 講師は外れ、戊井の振替は旧担当（足場講師）のページに出ない', () => {
    // 机1: 旧テンプレの乙川（足場）＋戊井の振替に差し替え。新テンプレは 1 机だけ（机1 は空）。
    const week = board((desks) => desks.map((desk, index) => (index === 1 ? { ...desk, lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_kouno', 'student-teida')]
    const { boardDesk, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(1).teacher).toBe('')
    expect(pagesOf('戊井')).toEqual([])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })

  // 第 2 版（spec-template-conflict-v2 §9-13・旧 Q21-9 例外 1 は廃止）: QR 提出で自動で入った講師は手置き講師と同じ手入力。テンプレが同じ机に別の講師を
  // 置くと講師欄だけ 2 行（上＝テンプレ／下＝QR の講師）。上段のテンプレの生徒は上段の講師（テンプレ）のページにだけ出て、下段の講師・下段の生徒は出ない（INV-13）。
  it('(d) QR 自動割振り講師の机にテンプレが別の講師 → 講師欄は 2 行（上＝乙川／下＝QR の丙山）。丁田は乙川のページにだけ出て、丙山・戊井（下段）は出ない', () => {
    // 机0: QR 丙山（講習 ss1）＋戊井の振替。新テンプレ: 机0=乙川(丁田)
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't_heiyama', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_kouno', 'student-aoki', '数')]
    const { boardDesk, pagesOf, saved } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '乙川', manualTeacher: false })
    expect(saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, boardDesk(0).id)]?.lower.teacher).toMatchObject({ teacher: '丙山', teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1' })
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('戊井')).toEqual([])
  })

  // 例外 1 の絞り込み（オーナー指示 2026-10-15・確認リスト v1.5.596 その他「日程表より登録された講師が、テンプレで組まれている同じ講師がいても組まれてしまい、
  // 一コマに同じ講師が 2 人いる。日程表からの講師追加はテンプレが入っていたら消えて良い」）: QR 講師と同じ講師をテンプレが同じコマの別の机に生徒つきで置くなら、
  // QR 机の講師はテンプレのその机の講師に替わる（findQrTeacherDesksSupersededByTemplate・差分反映と再マージで同じ）。
  // 第 2 版（§2-3・§9-1・§9-13・§9-15・受け入れ条件 2-12）: QR の講師も手入力。手置き（QR）の丙山の机 0 にテンプレが別の講師 乙川を置き、さらに別の机 1 にテンプレの
  // 丙山が来る形は、机 0 の講師は丙山のまま（乙川を置かず講師欄は 1 行）・机 1 にも丙山を置かない（青木は置く・講師欄は空）。理由の行は 2 つ。丙山は講師日程表に 1 回だけ。
  // 2026-11-10 オーナー決定・§9-1 改定（regression-reviewer M-1）: この行は保存前の行を渡さない＝並べ直しを通らない差分反映単体の保険（合流できないとき＝§9-15 で丙山のまま）。
  // 机 0 は授業の手がかりの無い QR の机なので、本番の保存では丙山の机は机 1 へ合流する（下の「(d-2) の対」）。assert は変えていない。
  it('【差分反映単体の保険（並べ直しを通らない・合流できないとき＝手置きが勝つ）】(d-2)・§9-15: QR の丙山の机 0 × テンプレが机 0 に乙川・机 1 に丙山 → 机 0 は丙山のまま（乙川は置かない・1 行）、机 1 に丙山は置かない。丙山は日程表に 1 回だけ', () => {
    // 机0: QR 丙山（講習 ss1）＋戊井の振替。新テンプレ: 机0=乙川(丁田)・机1=丙山(青木・数)
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't_heiyama', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_heiyama', 'student-aoki', '数')]
    const { boardDesk, fri5, pagesOf, saved } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '丙山', teacherAssignmentSource: 'schedule-registration' })
    expect(saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, boardDesk(0).id)]?.lower.teacher).toBeUndefined()
    expect(boardDesk(1).teacher).toBe('')
    expect(liveIdsOf(boardDesk(1))).toEqual(['student-aoki'])
    expect(saved.summary.qrTeacherRemoved).toBe(0)
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-kept').map((note) => [note.studentName, note.detail])).toEqual([['乙川', '丙山']])
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere').map((note) => [note.studentName, note.detail])).toEqual([['丙山', '1']])
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '乙川')).toHaveLength(0)
    // 机 0 の席 1: テンプレの丁田（上）と手入力の戊井（下）で 2 行。上の丁田は丙山のページに 1 回、青木は講師なしの机なのでどの講師にも出ない。
    expect(pagesOf('丁田')).toEqual(['丙山'])
    expect(pagesOf('青木')).toEqual([])
    expect(pagesOf('戊井')).toEqual([])
  })

  // (d-2) の対（本番経路・保存前の行あり＝並べ直しを通る・2026-11-10 オーナー決定・§9-1 改定）: QR の丙山の机 0（授業の手がかり無し）は、テンプレの丙山の机 1 へ合流する。
  // 机 0 はテンプレの乙川＋丁田、机 1 は QR の丙山（1 行）＋青木（戊井は同じ席がぶつかるので下の行）。各生徒は実際の机の講師 1 名のページにだけ出て、丙山は 1 机。
  it('(d-2) の対（本番経路）: QR の丙山の机 0 × テンプレが机 0 に乙川・机 1 に丙山 → 丙山の机は机 1 へ合流。丁田は乙川・青木は丙山のページにだけ出て、講師なしの机は無い', () => {
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1', teacherAssignmentTeacherId: 't_heiyama', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_heiyama', 'student-aoki', '数')]
    const { boardDesk, fri5, pagesOf, saved } = saveToSchedule(week, newRows, oldRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '乙川', manualTeacher: false })
    expect(liveIdsOf(boardDesk(0))).toEqual(['student-teida'])
    expect(boardDesk(1)).toMatchObject({ teacher: '丙山', teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'ss1' })
    expect(liveIdsOf(boardDesk(1))).toEqual(['student-aoki'])
    expect(saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, boardDesk(1).id)]?.lower.teacher).toBeUndefined()
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-kept' || note.kind === 'teacher-elsewhere')).toEqual([])
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => !desk.teacher && liveIdsOf(desk).length > 0)).toEqual([])
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('青木')).toEqual(['丙山'])
    expect(pagesOf('戊井')).toEqual([])
  })

  // 2026-11-11 オーナー決定（Issue #84・日大前の 29 机の型）: 別の講師（乙川）のテンプレの授業に手で丙山を入れた机 1。新テンプレは乙川を外し、丙山に青木を持たせる。
  // 乙川がいない・丙山がいる → 丙山の机は丙山の新しいテンプレの机へ合流する（改定前は乙川がいない机として丙山だけ下の空き机へ移り、青木が講師なしの机に残っていた）。
  it.each([
    ['同じ机番号（机 1）', [row('r0', 't_kouno', 'student-teida'), row('r1', 't_heiyama', 'student-aoki', '数')], 1, 0],
    ['別の机（机 0）', [row('r0', 't_heiyama', 'student-aoki', '数'), row('r1', 't_kouno', 'student-teida')], 0, 1],
  ] as const)('Issue #84（本番経路）: 乙川の授業に手で入れた丙山の机 1 × 新テンプレは乙川を外し丙山＋青木を %s → 丙山は 1 机・青木は丙山のページにだけ出て、講師なしの机は無い', (_label, rows, heiyamaIndex, kounoIndex) => {
    const week = board((desks) => desks.map((desk, index) => (index === 1 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', teacherAssignmentTeacherId: 't_heiyama' } : desk)))
    const { boardDesk, fri5, pagesOf, saved } = saveToSchedule(week, [...rows], oldRows)
    expect(saved.nextPendingDesks).toEqual({})
    expect(boardDesk(heiyamaIndex).teacher).toBe('丙山')
    expect(liveIdsOf(boardDesk(heiyamaIndex))).toEqual(['student-aoki'])
    expect(boardDesk(kounoIndex).teacher).toBe('甲野')
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-left-moved')).toEqual([])
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => !desk.teacher && liveIdsOf(desk).length > 0)).toEqual([])
    expect(pagesOf('青木')).toEqual(['丙山'])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })

  // 追加 1（2026-11-11 主セッションの裁定・§9-15 の例外）: 乙川の授業に手で入れた丙山の机 1。新テンプレは乙川を残して新しい生徒 戊井 を持たせ、丙山に青木を持たせる（机 2）。
  // 新テンプレの丙山の机に机 1 のテンプレの生徒 青木 が居る → 丙山の机へ合流。乙川は机 1 に戊井と置かれ、青木は丙山・戊井は乙川のページにだけ出る。
  it('追加 1（本番経路）: 乙川の授業に手で入れた丙山の机 1 × 新テンプレは乙川＋戊井（机 1）・丙山＋青木（机 2）→ 丙山は机 2 へ合流。青木は丙山・戊井は乙川のページにだけ出て、講師なしの机は無い', () => {
    const week = board((desks) => desks.map((desk, index) => (index === 1 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual-replaced', teacherAssignmentTeacherId: 't_heiyama' } : desk)))
    const rows = [row('r0', 't_kouno', 'student-teida'), row('r1', 't_otsukawa', 'student-tsuchii', '数'), row('r2', 't_heiyama', 'student-aoki', '数')]
    const { boardDesk, fri5, pagesOf, saved } = saveToSchedule(week, rows, oldRows)
    expect(saved.nextPendingDesks).toEqual({})
    expect([boardDesk(1).teacher, liveIdsOf(boardDesk(1))]).toEqual(['乙川', ['student-tsuchii']])
    expect([boardDesk(2).teacher, liveIdsOf(boardDesk(2))]).toEqual(['丙山', ['student-aoki']])
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => !desk.teacher && liveIdsOf(desk).length > 0)).toEqual([])
    expect(pagesOf('青木')).toEqual(['丙山'])
    expect(pagesOf('戊井')).toEqual(['乙川'])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })

  // 例外 2 の改定（オーナー決定 2026-10-14「削除記録は削除した講師だけに有効に。別講師はそこに割り振ることがある」）:
  //   同じ講師（削除した本人）がテンプレに居る → 従来どおり戻らない／別の講師 → その机に置かれ、生徒はその講師のページに出る。
  it('(e) 講師の削除記録（甲野を削除）の机にテンプレが**同じ講師**甲野と生徒 → 講師欄は空のまま（再マージ 2 回でも戻らない）。丁田はどの講師のページにも出ない', () => {
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '甲野', lesson: undefined, memoSlots: ['欠勤', null] } : desk)))
    const newRows = [row('r0', 't_kouno', 'student-teida'), row('r1', 't_otsukawa', 'student-aoki', '数')]
    const { boardDesk, fri5, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
    expect(boardTeachersHoldingStudent(fri5, '丁田')).toEqual([''])
    expect(pagesOf('丁田')).toEqual([])
    expect(pagesOf('青木')).toEqual(['乙川'])
  })

  it("(e') 講師の削除記録（甲野を削除）の机にテンプレが**別の講師**乙川と生徒（甲野はこのコマのテンプレに居ない）→ 乙川がその机に置かれ（削除記録は外れる・非 manual）、丁田は乙川のページにだけ出る", () => {
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '甲野', lesson: undefined, memoSlots: ['欠勤', null] } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_heiyama', 'student-aoki', '数')]
    const { saved, boardDesk, fri5, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '乙川', manualTeacher: false, teacherAssignmentSource: undefined })
    expect(saved.summary.deletedTeacherDeskReassigned).toBe(1)
    expect(boardTeachersHoldingStudent(fri5, '丁田')).toEqual(['乙川'])
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('青木')).toEqual(['丙山'])
  })

  it("(e'') 甲野を削除した机にテンプレが別の講師乙川と生徒を置くが、甲野がテンプレの**別の机**に居る → 記録は残り（講師欄は空のまま・H-1）、机0 に甲野は戻らない。丁田はどの講師のページにも出ない", () => {
    const week = board((desks) => desks.map((desk, index) => (index === 0 ? { ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '甲野', lesson: undefined, memoSlots: ['欠勤', null] } : desk)))
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_kouno', 'student-aoki', '数')]
    const { saved, boardDesk, fri5, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
    expect(saved.summary.deletedTeacherDeskReassigned).toBe(0)
    // 甲野は机0 には戻らない（削除記録）。机1 は生徒つきのテンプレ机なので従来どおり甲野が青木と一緒に置かれる（講師だけの再付与を止める記憶とは別）。
    expect(boardTeachersHoldingStudent(fri5, '丁田')).toEqual([''])
    expect(pagesOf('丁田')).toEqual([])
    expect(pagesOf('青木')).toEqual(['甲野'])
  })

  it('(f) 削除記録だけの机: テンプレ机に**同じ講師**だけ → 削除記録のまま講師なし／**別の講師**だけ → その机に置く／テンプレ机が空 → 削除記録が外れて空机', () => {
    const tombstone = (deleted: string) => (desk: DeskCell): DeskCell => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: deleted, lesson: undefined })
    // 机1（旧: 乙川＋青木）で丙山を削除した記録に（青木は抑止されない前提を避けるため青木をテンプレから外す）。新テンプレ: 机1=丙山(講師だけ)＝同じ講師
    const sameTeacher = saveToSchedule(board((desks) => desks.map((desk, index) => (index === 1 ? tombstone('丙山')(desk) : desk))), [row('r0', 't_kouno', 'student-teida'), row('r1', 't_heiyama')])
    expect(sameTeacher.boardDesk(1)).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
    expect(sameTeacher.fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(0)
    expect(sameTeacher.pagesOf('丁田')).toEqual(['甲野'])
    // 机1 で乙川を削除した記録に。新テンプレ: 机1=丙山(講師だけ)＝別の講師 → 丙山がその机に置かれる（再マージ 2 回でも同じ机）
    const otherTeacher = saveToSchedule(board((desks) => desks.map((desk, index) => (index === 1 ? tombstone('乙川')(desk) : desk))), [row('r0', 't_kouno', 'student-teida'), row('r1', 't_heiyama')])
    expect(otherTeacher.boardDesk(1)).toMatchObject({ teacher: '丙山', manualTeacher: false, teacherAssignmentSource: undefined })
    expect(otherTeacher.fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(otherTeacher.saved.summary.deletedTeacherDeskReassigned).toBe(1)
    expect(otherTeacher.pagesOf('丁田')).toEqual(['甲野'])
    // 新テンプレに机1 が無い（空）→ 削除記録が外れる
    const empty = saveToSchedule(board((desks) => desks.map((desk, index) => (index === 1 ? tombstone('乙川')(desk) : desk))), [row('r0', 't_kouno', 'student-teida')])
    expect(empty.boardDesk(1).teacherAssignmentSource).toBeUndefined()
    expect(empty.boardDesk(1).teacher).toBe('')
    expect(empty.pagesOf('丁田')).toEqual(['甲野'])
  })

  // 第 2 版（spec-template-conflict-v2 §2-3・§9-1。決定記録 66 の「講師の 2 行」は取り消し）: 手置き講師 丙山 の机 2（戊井の振替）があるコマで、テンプレが同じコマの
  // 机 1 に丙山を生徒つき（青木）で置く → **手入力が勝つ**。机 1 には丙山を置かない（青木は置く・講師欄は空）、机 2 は丙山＋戊井の 1 行のまま。確認の画面に理由。
  it('(g) 手置き講師 丙山 の机 2 × テンプレが机 1 に丙山＋青木 → 丙山はこのコマで机 2 だけ（手入力が勝つ）。戊井は丙山のページに出て、青木はどの講師のページにも出ない（講師なしの机）', () => {
    const week = board((desks) => desks.map((desk, index) => (index === 2 ? { ...desk, teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't_heiyama', lesson: { id: 'hand', studentSlots: [makeupTsuchii(), null] } } : desk)))
    const newRows = [row('r0', 't_kouno', 'student-teida'), row('r1', 't_heiyama', 'student-aoki', '数')]
    const { saved, boardDesk, fri5, pagesOf } = saveToSchedule(week, newRows)
    expect(boardDesk(1).teacher).toBe('')
    expect(liveIdsOf(boardDesk(1))).toEqual(['student-aoki'])
    expect(boardDesk(2)).toMatchObject({ teacher: '丙山', manualTeacher: true })
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '丙山')).toHaveLength(1)
    expect(saved.nextPendingDesks).toEqual({})
    expect(saved.studentNotes.some((note) => note.kind === 'teacher-elsewhere' && note.studentName === '丙山' && note.detail === '3')).toBe(true)
    expect(pagesOf('戊井')).toEqual(['丙山'])
    expect(pagesOf('青木')).toEqual([])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })

  // 第 2 版 段 3（spec-template-conflict-v2 §2-4・§9-7・§9-8）: 講師の休み。休みの講師はそのコマのどの机にも置かれず（テンプレの反映・再マージ 2 回）、
  // 休みの机の生徒はどの講師のページにも出ない（講師なしの机）。別の講師を手で置いたらその講師のページにだけ出る。削除記録とは別の記録。
  const restDesk0 = (extra: Partial<DeskCell> = {}) => board((desks) => desks.map((desk, index) => (index === 0 ? { ...restDeskTeacher(desk)!, ...extra } : desk)))
  it('(h) 甲野を休みにした机 0 × 同じテンプレの反映 → 机 0 は講師なし（休みの記録は残る）。丁田はどの講師のページにも出ず、甲野はこのコマのどの机にも居ない', () => {
    const { boardDesk, fri5, pagesOf } = saveToSchedule(restDesk0(), oldRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '', teacherRest: { teacher: '甲野' } })
    expect(boardDesk(0).teacherAssignmentSource).toBeUndefined()
    expect(liveIdsOf(boardDesk(0))).toEqual(['student-teida'])
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '甲野')).toHaveLength(0)
    expect(pagesOf('丁田')).toEqual([])
    expect(pagesOf('青木')).toEqual(['乙川'])
  })

  it("(h') 甲野の休み × テンプレが甲野を別の机（机 1・青木）へ動かす → 甲野はどの机にも置かれない（休みが勝つ）。青木はどの講師のページにも出ず、丁田は乙川のページにだけ出る", () => {
    const newRows = [row('r0', 't_otsukawa', 'student-teida'), row('r1', 't_kouno', 'student-aoki', '数')]
    const { saved, boardDesk, fri5, pagesOf } = saveToSchedule(restDesk0(), newRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '乙川', teacherRest: { teacher: '甲野' } })
    expect(boardDesk(1).teacher).toBe('')
    expect(liveIdsOf(boardDesk(1))).toEqual(['student-aoki'])
    expect(saved.nextPendingDesks).toEqual({})
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '甲野')).toHaveLength(0)
    expect(pagesOf('丁田')).toEqual(['乙川'])
    expect(pagesOf('青木')).toEqual([])
  })

  it("(h'') 甲野の休みの机 0 に丙山を手で置く → 丙山（手入力）で 1 行のまま、休みの記録は残る。丁田は丙山のページにだけ出て、甲野・乙川には出ない", () => {
    const { saved, boardDesk, fri5, pagesOf } = saveToSchedule(restDesk0({ teacher: '丙山', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't_heiyama' }), oldRows)
    expect(boardDesk(0)).toMatchObject({ teacher: '丙山', manualTeacher: true, teacherRest: { teacher: '甲野' } })
    expect(saved.nextPendingDesks).toEqual({})
    expect(fri5.flatMap((cell) => cell.desks).filter((desk) => desk.teacher === '甲野')).toHaveLength(0)
    expect(pagesOf('丁田')).toEqual(['丙山'])
  })
})

// ============================================================================
// INV-01 × 並び替えた週の再マージ（§9-22 案 A・オーナー決定 2026-11-06・確認リスト v2-1）
//
// コマ表の並び替えはテンプレ由来の机も動かす（その週だけ）。並び替えた週では管理机 i と盤面机 i が対応しない。再マージ（フラグ ON の第 2 版の規則
// applyTemplateOriginRulesToManagedCell）が「自分の机の手置き講師」を机番号で引くと、手置き講師 X の机がテンプレの W の番号に来たとき §9-15 で
// 無関係な W を消し、mergeManagedWeek（授業 ID で突き合わせ・非 manual の講師は管理机の講師）で W が盤面から消えていた。
// 修正: 自分の机は授業 ID の対応（授業の無いテンプレの机は同じテンプレ講師の机）で引き、見つからないときだけ机番号。
// 行: { 上に詰めて / 同席番 } × { W の机に授業あり / W は講師だけ（足場） } × { フラグ ON 2 回 / フラグ OFF 2 回 }。修正前: フラグ ON の行が落ちる。
// ============================================================================
describe('INV-01 × 並び替えた週の再マージ: 同じ講師が 2 机に出ず、テンプレの講師も消えない（§9-22 案 A）', () => {
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sM', '三浦'], ['sD', '土屋']].map(([id, name]) => createStudent({ id, name, displayName: name }))
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木'], ['t3', '佐藤']].map(([id, name]) => createTeacher({ id, name, displayName: name, subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }))
  const row = (id: string, teacherId: string, studentId = ''): RegularLessonRow => createRegularLesson({ id, teacherId, student1Id: studentId, subject1: studentId ? '数' : '', dayOfWeek: 3, slotNumber: 5 })
  const settings: ClassroomSettings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 3 }
  const range = { startDate: '2026-10-05', endDate: '2026-10-11', periodValue: '' }
  const ROW_SETS = [
    // W（田中）の机に授業あり: 机0=田中(青木)・机1=鈴木(馬場)・机2=佐藤(講師だけ)
    ['W の机に授業あり', [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')]],
    // W（田中）は講師だけ（足場）: 机0=田中(講師だけ)・机1=鈴木(馬場)・机2=佐藤(講師だけ)
    ['W は講師だけ（足場）', [row('r0', 't1'), row('r1', 't2', 'sB'), row('r2', 't3')]],
  ] as const
  const SORTS = [
    ['上に詰めて', (cell: SlotCell) => packSortCellDesks(cell, { skipStatusSlotPack: true })],
    ['同席番', (cell: SlotCell) => seatSortCells([cell], { skipStatusSlotPack: true })[0].desks],
  ] as const
  const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!
  const manualDesk = (desk: DeskCell): DeskCell => ({
    ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3',
    lesson: { id: 'hand', studentSlots: [mkStudentEntry({ id: 'm', name: '三浦', managedStudentId: 'sM', lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), mkStudentEntry({ id: 'd', name: '土屋', managedStudentId: 'sD', lessonType: 'special' })] },
  })

  describe.each(ROW_SETS)('%s', (_label, rows) => {
    // 手置き講師 X（佐藤）が手入力 2 人と机 2 に居る（テンプレの X は机 2 の講師だけ）。並び替えで X の机が机 0（テンプレの W の番号）へ動く。
    const boardWeek = () => buildManagedScheduleCellsForRange({
      range, fallbackStartDate: range.startDate, fallbackEndDate: range.endDate, classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: [...rows], boardWeeks: [],
    }).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === 2 ? manualDesk(desk) : desk)) }))
    const remerge = (weeks: SlotCell[][], flagOn: boolean) => remergeBoardWeeksWithManagedData(weeks, {
      classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: [...rows], suppressedRegularLessonOccurrences: [], todayKey: '2026-10-05',
      templateOriginRules: flagOn ? { pendingDesks: {} } : null,
    })
    describe.each(SORTS)('%s', (_sortLabel, sortDesks) => {
      it.each([['フラグ ON', true], ['フラグ OFF', false]] as const)('%s: 再マージ 2 回で並び替えた形のまま（W も鈴木も 1 机ずつ・X は手入力のまま 1 机）', (_flag, flagOn) => {
        const sorted = boardWeek().map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: sortDesks(cell) }))
        expect(cellOf([sorted]).desks[0].teacher).toBe('佐藤')
        const once = remerge([sorted], flagOn)
        const twice = remerge(once, flagOn)
        for (const weeks of [once, twice]) {
          const teachersInCell = cellOf(weeks).desks.map((desk) => desk.teacher)
          expect(teachersInCell.filter((name) => name === '田中')).toHaveLength(1)
          expect(teachersInCell.filter((name) => name === '鈴木')).toHaveLength(1)
          expect(teachersInCell.filter((name) => name === '佐藤')).toHaveLength(1)
          const xDesk = cellOf(weeks).desks.find((desk) => desk.teacher === '佐藤')!
          expect(xDesk.manualTeacher).toBe(true)
          expect(xDesk.lesson?.id).toBe('hand')
          expect(cellOf(weeks).desks.map((desk) => desk.teacher)).toEqual(cellOf([sorted]).desks.map((desk) => desk.teacher))
        }
        expect(cellOf(twice)).toEqual(cellOf(once))
      })
    })
  })
})

// 2026-11-10（オーナー決定「手入力は講師について行く」・緑が丘の報告・INV-02・spec-template-conflict-v2 §2-1）: テンプレで講師の机番号を変えて保存すると、
// 保存の直前に机を新しいテンプレの講師の位置へ移してから突き合わせる。ついて行ったあとも 1 コマに同じ講師は上段に 1 机（INV-01）で、手入力の生徒は
// ついて行った講師の机にだけ居る（取り残された机で別の講師の担当にならない）。講師名を固定しただけの机（regression-reviewer M-3）も同じ講師の机へ行くので、
// テンプレのその講師の机が「同じ講師が先にある」で講師なしになることもない。保存結果は再マージ 2 回の不動点。
describe('INV-01 × テンプレで講師の机番号を変えて保存: ついて行ったあとも 1 コマに同じ講師は上段に 1 机', () => {
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sM', '三浦']].map(([id, name]) => createStudent({ id, name, displayName: name }))
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木'], ['t3', '佐藤']].map(([id, name]) => createTeacher({ id, name, displayName: name, subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }))
  const row = (id: string, teacherId: string, studentId = ''): RegularLessonRow => createRegularLesson({ id, teacherId, student1Id: studentId, subject1: studentId ? '数' : '', dayOfWeek: 3, slotNumber: 5 })
  const settings: ClassroomSettings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 4, templateFreezeBeforeDate: DATE }
  const range = { startDate: '2026-10-05', endDate: '2026-10-11', periodValue: '' }
  // 保存前: 机0=田中(青木)・机1=鈴木(馬場)・机2=佐藤(講師だけ)。保存後: 机0=佐藤(講師だけ)・机1=鈴木(馬場)・机2=田中(青木)
  const OLD = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')]
  const NEW = [row('n0', 't3'), row('n1', 't2', 'sB'), row('n2', 't1', 'sA')]
  const hand = () => ({ id: 'hand', studentSlots: [mkStudentEntry({ id: 'm', name: '三浦', managedStudentId: 'sM', subject: '数', lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] as [StudentEntry | null, StudentEntry | null] })
  const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!

  it.each([
    ['足場講師の机（佐藤）に手入力', (desk: DeskCell): DeskCell => ({ ...desk, lesson: hand() })],
    ['講師名を固定しただけの机（佐藤・手置きの印だけ）に手入力', (desk: DeskCell): DeskCell => ({ ...desk, manualTeacher: true, lesson: hand() })],
  ] as const)('%s → 佐藤の新しい机（机0）へ。田中・鈴木・佐藤は上段に 1 机ずつ、三浦は佐藤の机にだけ（再マージ 2 回でも同じ）', (_label, mark) => {
    const week = buildManagedScheduleCellsForRange({
      range, fallbackStartDate: range.startDate, fallbackEndDate: range.endDate, classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: OLD, boardWeeks: [],
    }).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === 2 ? mark(desk) : desk)) }))
    const saved = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
      weeks: [week], classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: NEW,
      effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: {}, createdAt: '2026-10-01T00:00:00.000Z', manualMakeupAdjustments: {},
      previousRegularLessons: OLD,
    })
    const remerge = (weeks: SlotCell[][]) => remergeBoardWeeksWithManagedData(weeks, {
      classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: NEW, suppressedRegularLessonOccurrences: saved.addedSuppressedRegularLessonOccurrences, todayKey: '2026-10-01',
      templateOriginRules: { pendingDesks: saved.nextPendingDesks },
    })
    const once = remerge(saved.nextWeeks)
    const twice = remerge(once)
    expect(saved.nextPendingDesks).toEqual({})
    for (const weeks of [saved.nextWeeks, once, twice]) {
      const desks = cellOf(weeks).desks
      for (const name of ['田中', '鈴木', '佐藤']) expect(desks.filter((desk) => desk.teacher === name), name).toHaveLength(1)
      const holding = desks.filter((desk) => (desk.lesson?.studentSlots ?? []).some((student) => student?.managedStudentId === 'sM'))
      expect(holding.map((desk) => desk.teacher)).toEqual(['佐藤'])
      expect(desks.findIndex((desk) => desk.teacher === '佐藤')).toBe(0)
      // テンプレの生徒の居る机に講師欄が空の机が残らない
      expect(desks.filter((desk) => !desk.teacher && (desk.lesson?.studentSlots ?? []).some(Boolean))).toEqual([])
    }
    expect(cellOf(twice)).toEqual(cellOf(once))
  })
})

// 2026-11-10（オーナー決定・§9-1 の改定・緑が丘の報告「テンプレで入れた先生が消えちゃう」・spec §2-3）: 手で置いた講師 X の机 A があり、テンプレが同じコマの別の机 B に X を置くとき、
// 同じ講師として A を手入力ごと B へ合流させる（旧「手入力が勝つ＝B に X を置かない」は B のテンプレの生徒が講師なしになるため取り消し）。合流したあとも 1 コマに X は上段に 1 机で、
// 生徒の居る机に講師欄が空の机が残らない。今の番号に同じ講師のテンプレの机がある手置き講師の机は動かない。保存結果は再マージ 2 回の不動点。
describe('INV-01 × 手で置いた講師 X とテンプレの別の机の X の合流（§9-1 の改定）: X は上段に 1 机・講師なしの机が残らない', () => {
  const DATE = '2026-10-07'
  const CELL = `${DATE}_5`
  const studentRows: StudentRow[] = [['sA', '青木'], ['sB', '馬場'], ['sM', '三浦']].map(([id, name]) => createStudent({ id, name, displayName: name }))
  const teacherRows: TeacherRow[] = [['t1', '田中'], ['t2', '鈴木'], ['t3', '佐藤'], ['t4', '高橋']].map(([id, name]) => createTeacher({ id, name, displayName: name, subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }))
  const row = (id: string, teacherId: string, studentId = ''): RegularLessonRow => createRegularLesson({ id, teacherId, student1Id: studentId, subject1: studentId ? '数' : '', dayOfWeek: 3, slotNumber: 5 })
  const settings: ClassroomSettings = { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 4, templateFreezeBeforeDate: DATE }
  const range = { startDate: '2026-10-05', endDate: '2026-10-11', periodValue: '' }
  // 保存前: 机0=田中(青木)・机1=鈴木(馬場)・机2=佐藤(講師だけ)・机3=空
  const OLD = [row('r0', 't1', 'sA'), row('r1', 't2', 'sB'), row('r2', 't3')]
  const hand = () => ({ id: 'hand', studentSlots: [mkStudentEntry({ id: 'm', name: '三浦', managedStudentId: 'sM', subject: '数', lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] as [StudentEntry | null, StudentEntry | null] })
  const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL)!

  it.each([
    // 形 1・2: 机3 に手置きの高橋＋手入力。新テンプレは佐藤を外して机2 に高橋（講師だけ）→ 高橋は机2 に合流
    ['手置きの高橋（机3）× テンプレの高橋（机2）→ 合流', 3, (desk: DeskCell): DeskCell => ({ ...desk, teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4', lesson: hand() }), [row('n0', 't1', 'sA'), row('n1', 't2', 'sB'), row('n2', 't4')], '高橋', 2, ['田中', '鈴木']],
    // 形 3: 机2 の手置きの佐藤。新テンプレも佐藤は机2（田中と鈴木は入れ替え）→ 佐藤の机は動かない
    ['手置きの佐藤（机2）× テンプレの佐藤も机2（ほかの机は入れ替え）→ 動かない', 2, (desk: DeskCell): DeskCell => ({ ...desk, manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3', lesson: hand() }), [row('n0', 't2', 'sB'), row('n1', 't1', 'sA'), row('n2', 't3')], '佐藤', 2, ['田中', '鈴木']],
  ] as const)('%s。X は上段に 1 机・三浦は X の机だけ・講師なしの机が残らない（再マージ 2 回でも同じ）', (_label, deskIndex, mark, nextRows, teacherX, expectedIndex, others) => {
    const week = buildManagedScheduleCellsForRange({
      range, fallbackStartDate: range.startDate, fallbackEndDate: range.endDate, classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: OLD, boardWeeks: [],
    }).map((cell) => (cell.id !== CELL ? cell : { ...cell, desks: cell.desks.map((desk, index) => (index === deskIndex ? mark(desk) : desk)) }))
    const rows = [...nextRows]
    const saved = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
      weeks: [week], classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows,
      effectiveStartDate: DATE, suppressedRegularLessonOccurrences: [], templatePendingDesks: {}, createdAt: '2026-10-01T00:00:00.000Z', manualMakeupAdjustments: {},
      previousRegularLessons: OLD,
    })
    const remerge = (weeks: SlotCell[][]) => remergeBoardWeeksWithManagedData(weeks, {
      classroomSettings: settings, teachers: teacherRows, students: studentRows, regularLessons: rows, suppressedRegularLessonOccurrences: saved.addedSuppressedRegularLessonOccurrences, todayKey: '2026-10-01',
      templateOriginRules: { pendingDesks: saved.nextPendingDesks },
    })
    const once = remerge(saved.nextWeeks)
    const twice = remerge(once)
    expect(saved.nextPendingDesks).toEqual({})
    for (const weeks of [saved.nextWeeks, once, twice]) {
      const desks = cellOf(weeks).desks
      expect(desks.filter((desk) => desk.teacher === teacherX), teacherX).toHaveLength(1)
      for (const name of others) expect(desks.filter((desk) => desk.teacher === name), name).toHaveLength(1)
      expect(desks.findIndex((desk) => desk.teacher === teacherX)).toBe(expectedIndex)
      expect(desks.filter((desk) => (desk.lesson?.studentSlots ?? []).some((student) => student?.managedStudentId === 'sM')).map((desk) => desk.teacher)).toEqual([teacherX])
      expect(desks.filter((desk) => !desk.teacher && (desk.lesson?.studentSlots ?? []).some(Boolean))).toEqual([])
    }
    expect(cellOf(twice)).toEqual(cellOf(once))
  })
})

// Issue #87（2026-11-12 オーナー決定「作る前に止める」・spec-template-conflict-v2 §3・§9-28）: 丸ごと振替（第 2 版の付け替え）の作成と解除は、
// 結果の盤面でそのコマの同じ講師が新しく 2 机になるなら作らない／解除しない。結果が 1 机に収まる形（D' 自身のテンプレの X が処分で外れる・
// D のテンプレの X が手置きの X に譲る）は止めない。経路テストは wholeDayTransferPairTeacherUnique.test.ts。
describe('INV-01 × 丸ごと振替の付け替え（Issue #87）: 同じ講師が 1 コマに 2 机にならない', () => {
  const cs = wholeDay.settings({ deskCount: 3 })
  const SLOT4 = 4
  const base = (rows = wholeDay.ROWS) => structuredClone(wholeDay.remerge(wholeDay.buildBoard(rows, cs), rows, [], cs))
  const putManual = (weeks: SlotCell[][], dateKey: string, deskIndex: number, teacher = '高橋', teacherId = 't4') => {
    const desk = wholeDay.cellAt(weeks, dateKey, SLOT4).desks[deskIndex]
    Object.assign(desk, { teacher, manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: teacherId })
    desk.lesson = { id: `hand-${dateKey}-${deskIndex}`, studentSlots: [{ id: `trial-${dateKey}`, name: '体験生', grade: '中1', subject: '数', lessonType: 'trial', teacherType: 'normal', manualAdded: true, origin: 'manual' }, null] }
  }
  const count = (weeks: SlotCell[][], dateKey: string, teacher: string) => wholeDay.cellAt(weeks, dateKey, SLOT4).desks.filter((desk) => desk.teacher === teacher).length

  it('作成: D の手置き X（机 2）と D\' の別の机の手置き X（机 3）→ 止まる（盤面は変わらない）', () => {
    const weeks = base()
    putManual(weeks, wholeDay.D, 1)
    putManual(weeks, wholeDay.D2, 2)
    const board = wholeDay.remerge(weeks, wholeDay.ROWS, [], cs)
    const before = wholeDay.snapshot(board)
    const result = wholeDay.pairOf(board, { classroomSettings: cs })
    expect(result.status).toBe('blocked')
    expect(wholeDay.snapshot(board)).toBe(before)
    expect(count(board, wholeDay.D2, '高橋')).toBe(1)
  })

  it.each([
    ['D\' 自身のテンプレの X（別の机）は処分で外れる', 'target-template'],
    ['D のテンプレの X は D\' の手置きの X（別の机）に譲る', 'source-template'],
  ] as const)('作成して止めない形: %s → X は 1 机（作成・再マージ 2 回とも）', (_label, shape) => {
    const rows = shape === 'target-template' ? [...wholeDay.ROWS, wholeDay.row('r9', 't4', '', '', { slotNumber: SLOT4, startDate: wholeDay.D2 })] : wholeDay.ROWS
    const teacher = shape === 'target-template' ? '高橋' : '佐藤'
    const weeks = base(rows)
    if (shape === 'target-template') putManual(weeks, wholeDay.D, 2)
    else putManual(weeks, wholeDay.D2, 1, '佐藤', 't3')
    const paired = wholeDay.pairedOrThrow(wholeDay.pairOf(wholeDay.remerge(weeks, rows, [], cs), { classroomSettings: cs, rows }))
    const once = wholeDay.remerge(paired.nextWeeks, rows, paired.nextSuppressedRegularLessonOccurrences, cs, paired.nextTemplatePendingDesks)
    const twice = wholeDay.remerge(once, rows, paired.nextSuppressedRegularLessonOccurrences, cs, paired.nextTemplatePendingDesks)
    for (const result of [paired.nextWeeks, once, twice]) expect(count(result, wholeDay.D2, teacher)).toBe(1)
  })

  it('解除: 作成で D\' へ移した手置き X を戻す D の同じ時限の別の机に、あとから X を手で置いた → 止まる', () => {
    const weeks = base()
    putManual(weeks, wholeDay.D, 1)
    const paired = wholeDay.pairedOrThrow(wholeDay.pairOf(wholeDay.remerge(weeks, wholeDay.ROWS, [], cs), { classroomSettings: cs }))
    const later = structuredClone(paired.nextWeeks)
    Object.assign(wholeDay.cellAt(later, wholeDay.D, SLOT4).desks[2], { teacher: '高橋', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't4' })
    const result = wholeDay.releaseOf(later, paired.nextSuppressedRegularLessonOccurrences, { classroomSettings: cs, pendingDesks: paired.nextTemplatePendingDesks })
    expect(result.status).toBe('blocked')
  })
})

// Issue #88（2026-11-12・画面の自動巡回のでたらめ操作が見つけた・オーナー「今すぐ直す」）: テンプレ保存で、移動の記録（移)）と手入力の生徒が居る机の
// 講師の ID（teacherAssignmentTeacherId）が消え、講師日程表の書き出しが基本データ行の担当講師（regularTeacherIds）と机の講師名の両方へ手入力の生徒を載せていた。
// 形: 机のテンプレの生徒（丁田）を別の日へ移した（移)の記録）→ 同じ机に手で入れた戊井（テンプレでは同じコマの乙川の担当）→ テンプレを保存。
// 真因: テンプレの生徒が居ないので机の授業は机固有の授業（_template_kept）に付け替わり、差分反映の alignTeacherIdentityWithRemerge と再マージの
// 「管理授業でない机」の枝が、非 manual の講師（テンプレの講師）から ID を外していた（どちらか片方だけ直すと再マージで戻る＝INV-03）。
describe('INV-01 × テンプレ保存（Issue #88）: 移動の記録と手入力の生徒の机でも講師の ID が残り、手入力の生徒は机の講師 1 人にだけ出る', () => {
  const THU = '2026-07-23'
  const studentS3 = createStudent({ id: 'student-tsuchii', name: '戊井 三郎', displayName: '戊井' })
  const teacherZ = createTeacher({ id: 't_heiyama', name: '丙山 次郎', displayName: '丙山', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '数', maxGrade: '高3' }] })
  const teachers = [teacherX, teacherY, teacherZ]
  const students = [studentS1, studentS2, studentS3]
  const diffSettings = { ...classroomSettings, deskCount: 3, templateFreezeBeforeDate: FRI }
  // テンプレ: 机0=甲野(丁田・英)・机1=乙川(青木・数／戊井・英)。
  const rows: RegularLessonRow[] = [
    createRegularLesson({ id: 'r0', teacherId: 't_kouno', student1Id: 'student-teida', subject1: '英' }),
    createRegularLesson({ id: 'r1', teacherId: 't_otsukawa', student1Id: 'student-aoki', subject1: '数', student2Id: 'student-tsuchii', subject2: '英' }),
  ]
  const managedByName = new Map<string, StudentRow>(students.flatMap((student) => [[student.name, student], [student.displayName ?? student.name, student]] as Array<[string, StudentRow]>))
  const fri5 = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL_ID)!

  // 盤面: テンプレどおりに作り、戊井を甲野の机（机0）の空いた席へ手で入れ（乙川の机からは外す＝同じコマに同じ生徒は 1 人）、
  // withMove なら丁田を木曜の空き机へ移す（移)の記録が机0 に残る）。
  function buildBoard(withMove: boolean) {
    const week = buildManagedScheduleCellsForRange({
      range: RANGE, fallbackStartDate: RANGE.startDate, fallbackEndDate: RANGE.endDate,
      classroomSettings: { ...classroomSettings, deskCount: 3 }, teachers, students, regularLessons: rows, boardWeeks: [], suppressedRegularLessonOccurrences: [],
    })
    const cell = week.find((entry) => entry.id === CELL_ID)!
    const kounoDesk = cell.desks.find((desk) => desk.teacher === '甲野')!
    const otsukawaDesk = cell.desks.find((desk) => desk.teacher === '乙川')!
    expect(kounoDesk.teacherAssignmentTeacherId).toBe('t_kouno')
    otsukawaDesk.lesson!.studentSlots = otsukawaDesk.lesson!.studentSlots.map((student) => (student?.managedStudentId === 'student-tsuchii' ? null : student)) as [StudentEntry | null, StudentEntry | null]
    kounoDesk.lesson!.studentSlots[1] = mkStudentEntry({ id: 'tsuchii-hand', name: '戊井', managedStudentId: 'student-tsuchii', subject: '英', manualAdded: true })
    if (!withMove) return { weeks: [week], suppressed: [] as string[] }
    const teida = kounoDesk.lesson!.studentSlots.find((student) => student?.managedStudentId === 'student-teida')!
    const move = computeStudentMove({
      weeks: [week], weekIndex: 0, cells: week, movingStudentId: teida.id, cellId: `${THU}_5`, deskIndex: 0, studentIndex: 0,
      suppressedRegularLessonOccurrences: [], managedStudentByAnyName: managedByName, resolveBoardStudentDisplayName: (name: string) => name,
      templateOriginRules: true, sourceSeat: { cellId: CELL_ID, deskIndex: cell.desks.indexOf(kounoDesk), studentIndex: 0 },
    })
    if (move.status !== 'moved') throw new Error(`move failed: ${move.status}`)
    const moved = fri5(move.nextWeeks).desks.find((desk) => desk.teacher === '甲野')!
    expect((moved.statusSlots ?? []).some((entry) => entry?.status === 'moved' && entry.managedStudentId === 'student-teida')).toBe(true)
    return { weeks: move.nextWeeks, suppressed: move.nextSuppressedRegularLessonOccurrences }
  }

  // テンプレ保存（本番と同じく保存前の行を渡す＝並べ直しを通る）→ 再マージ 2 回 → 日程表（boardOnly）→ 講師日程表の書き出し。
  function save(weeks: SlotCell[][], suppressed: string[], newRows: RegularLessonRow[], pendingDesks = {}) {
    const saved = computeTemplateDiffApplyForBoard({
      scheduleCountAdjustments: [], weeks, classroomSettings: diffSettings, teachers, students, regularLessons: newRows,
      effectiveStartDate: FRI, suppressedRegularLessonOccurrences: suppressed, templatePendingDesks: pendingDesks, createdAt: '2026-07-20T00:00:00.000Z', manualMakeupAdjustments: {},
      previousRegularLessons: rows,
    })
    const nextSuppressed = [...suppressed, ...saved.addedSuppressedRegularLessonOccurrences]
    const remerge = (input: SlotCell[][]) => remergeBoardWeeksWithManagedData(input, {
      classroomSettings: diffSettings, teachers, students, regularLessons: newRows, suppressedRegularLessonOccurrences: nextSuppressed, todayKey: '2026-07-20',
      templateOriginRules: { pendingDesks: saved.nextPendingDesks },
    })
    const once = remerge(saved.nextWeeks)
    const boardWeeks = remerge(once)
    const scheduleCells = buildScheduleCellsForRange({
      range: RANGE, fallbackStartDate: RANGE.startDate, fallbackEndDate: RANGE.endDate, classroomSettings: diffSettings, teachers, students,
      regularLessons: newRows, boardWeeks, suppressedRegularLessonOccurrences: nextSuppressed, boardOnly: true,
    })
    const pagesOf = (name: string) => teachers.filter((teacher) => serializedTeacherStudentNames(scheduleCells, asTeacherKey(teacher), { teachers, students, regularLessons: newRows }).includes(name)).map((teacher) => teacher.displayName)
    const tsuchiiDesk = (input: SlotCell[][]) => fri5(input).desks.find((desk) => (desk.lesson?.studentSlots ?? []).some((student) => student?.managedStudentId === 'student-tsuchii'))!
    return { saved, once, boardWeeks, nextSuppressed, pagesOf, tsuchiiDesk }
  }

  // 机を 1 つ変える保存: 丙山の講師だけの机を足す（戊井の机には関係しない）。
  const rowsWithHeiyama = [...rows, createRegularLesson({ id: 'r2', teacherId: 't_heiyama', student1Id: '', subject1: '' })]

  it.each([
    ['何も変えないテンプレ保存', rows],
    ['机を 1 つ変えるテンプレ保存', rowsWithHeiyama],
  ] as const)('移動の記録あり × %s → 戊井の机は甲野のまま講師の ID が残り、戊井は甲野のページにだけ出る（再マージ 2 回とも）', (_label, newRows) => {
    const { weeks, suppressed } = buildBoard(true)
    const { saved, once, boardWeeks, pagesOf, tsuchiiDesk } = save(weeks, suppressed, newRows)
    for (const result of [saved.nextWeeks, once, boardWeeks]) {
      expect(tsuchiiDesk(result)).toMatchObject({ teacher: '甲野', teacherAssignmentTeacherId: 't_kouno' })
    }
    expect(pagesOf('戊井')).toEqual(['甲野'])
    expect(pagesOf('青木')).toEqual(['乙川'])
  })

  it('移動の記録あり × 同じテンプレをもう一度保存（INV-03）→ 盤面は 1 回目の保存と同じ', () => {
    const { weeks, suppressed } = buildBoard(true)
    const first = save(weeks, suppressed, rows)
    const second = save(first.boardWeeks, first.nextSuppressed, rows, first.saved.nextPendingDesks)
    expect(fri5(second.saved.nextWeeks)).toEqual(fri5(first.boardWeeks))
    expect(second.pagesOf('戊井')).toEqual(['甲野'])
  })

  it('対照: 移動の記録が無い机（丁田がテンプレどおり居る）→ 今までどおり甲野の ID つき・戊井は甲野のページにだけ出る', () => {
    const { weeks, suppressed } = buildBoard(false)
    const { boardWeeks, pagesOf, tsuchiiDesk } = save(weeks, suppressed, rows)
    expect(tsuchiiDesk(boardWeeks)).toMatchObject({ teacher: '甲野', teacherAssignmentTeacherId: 't_kouno', manualTeacher: false })
    expect(pagesOf('戊井')).toEqual(['甲野'])
    expect(pagesOf('丁田')).toEqual(['甲野'])
  })
})
