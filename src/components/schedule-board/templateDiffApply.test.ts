// テンプレ保存の差分反映＋保留（Issue #72・docs/spec-template-behavior.md §H Q21〜Q33・第 1 段 (A)）の回帰防止テスト。
//
// 固定すること（受け入れ条件の番号は spec §実装タスク 第 1 段）:
//   - 印（Q22）の判定・中身の同一（Q23）・机の講師（Q21-9）・合流（Q28）・「既存を採用」の回数（Q26-1）の純関数
//   - 差分反映の本体（computeTemplateDiffApplyForBoard）：置換／残す／採用／保留／削除記録の消去／即時合流／Q21-11／Q29
//   - 結果が盤面の再マージ（remergeBoardWeeksWithManagedData）の不動点であること（条件 21・INV-02/INV-03）
//   - 反映日より前は参照ごと不変（条件 1・INV-10）
//   - 保存前後で未消化振替が一致（条件 9・9-2・INV-06 拡張）

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { ClassroomSettings, ScheduleCountAdjustmentEntry } from '../../types/appState'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from './types'
import {
  buildManagedOccurrenceKey,
  buildAppliedManagedPostFreezeCells,
  buildManagedScheduleCellsForRange,
  buildTemplateDiffTemplateCells,
  buildTemplateTeacherSuppressionKey,
  computeTemplateDiffApplyForBoard,
  isDeletedTeacherTombstone,
  prepareStudentForMove,
  remergeBoardWeeksWithManagedData,
} from './ScheduleBoardScreen'
import {
  buildFullySuppressedManagedDesk,
  buildTemplateDiffConfirmMessage,
  buildTemplateDiffConfirmDetail,
  buildTemplateDiffConfirmHeadline,
  buildTemplateDiffSavedHeadline,
  buildTemplateDiffStudentNoteLines,
  describeWholeDayTransferStockReason,
  type TemplateDiffStudentNote,
  buildTemplateDiffSavedMessage,
  buildTemplateOccurrenceKey,
  computePendingDeskCollapse,
  computeTemplateDiffApply,
  isAbsenceRecordStatus,
  isSeatReservingStatus,
  isTemplateDeskStudentContentEqual,
  isTemplateDiffTeacherTombstone,
  isTemplateManagedLesson,
  resolveAdoptExistingCountAdjustments,
  resolveDeskManualInputMark,
  resolveTemplateDeskTeacher,
  shouldSeatSurviveRemerge,
  stripTemplateScaffoldTeacherDesk,
  buildTeacherAliasResolver,
  canClearDeletedTeacherTombstone,
  doesDeletedTeacherTombstoneBlock,
  createEmptyTemplateDiffApplySummary,
  findQrTeacherDesksSupersededByTemplate,
} from './templateDiffApply'
import { buildTemplatePendingDeskKey, type TemplatePendingDeskMap } from './templatePendingDesks'
import { buildMakeupStockEntries, type ManualMakeupOrigin } from './makeupStock'
import { collectManualFirstBlockedLessons } from './templateConflictRules'
import { auditTemplateLessonAccounting } from './templateLessonAccountingOracle'
import { DESK_TEACHER_PLACEHOLDER_LABELS, formatDeskTeacherLabel } from '../../utils/deskTeacherLabel'
import { resolveStudentOrigin } from './placementOrigin'
import { packSortCellDesks, seatSortCells } from './deskSort'
import * as wd from './wholeDayTransferPair.fixture'
import { buildWholeDayTransferPairKey } from './wholeDayTransferPair'

// ─────────────────────────────────────────────────────────────────────────────
// フィクスチャ（水曜 5 限・机 3 つ。反映日は水曜 2026-10-07。同じ週の月・火は反映日より前）
// ─────────────────────────────────────────────────────────────────────────────

const WEEK_START = '2026-10-05'
const WEEK_END = '2026-10-11'
const EFFECTIVE = '2026-10-07'
const DATE = '2026-10-07'
const SLOT = 5
const CELL_ID = `${DATE}_${SLOT}`
const TODAY_KEY = '2026-09-29'

function studentRow(id: string, name: string): StudentRow {
  return { id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' }
}

function teacherRow(id: string, name: string): TeacherRow {
  return { id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] }
}

const students = [
  studentRow('sA', '青木'),
  studentRow('sB', '馬場'),
  studentRow('sC', '千葉'),
  studentRow('sD', '土屋'),
  studentRow('sM', '三浦'),
]
const teachers = [teacherRow('t1', '田中'), teacherRow('t2', '鈴木'), teacherRow('t3', '佐藤')]

function row(id: string, teacherId: string, student1Id = '', subject1 = '', student2Id = '', subject2 = '', dayOfWeek = 3, slotNumber = SLOT): RegularLessonRow {
  return {
    id,
    schoolYear: 2026,
    teacherId,
    student1Id,
    subject1,
    startDate: '',
    endDate: '',
    student2Id,
    subject2,
    student2StartDate: '',
    student2EndDate: '',
    nextStudent1Id: '',
    nextSubject1: '',
    nextStudent2Id: '',
    nextSubject2: '',
    dayOfWeek,
    slotNumber,
  }
}

function settings(overrides: Partial<ClassroomSettings> = {}): ClassroomSettings {
  return { closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 3, ...overrides } as ClassroomSettings
}

function buildWeek(rows: RegularLessonRow[], classroomSettings = settings()): SlotCell[] {
  return buildManagedScheduleCellsForRange({
    range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' },
    fallbackStartDate: WEEK_START,
    fallbackEndDate: WEEK_END,
    classroomSettings,
    teachers,
    students,
    regularLessons: rows,
    boardWeeks: [],
  })
}

function cellOf(weeks: SlotCell[][], cellId = CELL_ID) {
  const cell = weeks.flat().find((entry) => entry.id === cellId)
  if (!cell) throw new Error(`cell ${cellId} not found`)
  return cell
}

function deskOf(weeks: SlotCell[][], index: number, cellId = CELL_ID) {
  return cellOf(weeks, cellId).desks[index]
}

function mutateDesk(week: SlotCell[], index: number, update: (desk: DeskCell) => DeskCell, cellId = CELL_ID) {
  return week.map((cell) => (cell.id !== cellId ? cell : { ...cell, desks: cell.desks.map((desk, deskIndex) => (deskIndex === index ? update(desk) : desk)) }))
}

function entry(studentId: string, overrides: Partial<StudentEntry> = {}): StudentEntry {
  const source = students.find((student) => student.id === studentId)!
  return {
    id: `${studentId}_board_${overrides.lessonType ?? 'regular'}`,
    name: source.name,
    managedStudentId: studentId,
    grade: '中2',
    subject: '数',
    lessonType: 'regular',
    teacherType: 'normal',
    ...overrides,
  }
}

function status(studentId: string, statusKind: StudentStatusEntry['status'], overrides: Partial<StudentStatusEntry> = {}): StudentStatusEntry {
  const source = students.find((student) => student.id === studentId)!
  return {
    id: `status_${studentId}_${statusKind}`,
    studentId: `${studentId}_entry`,
    sourceManagedLesson: true,
    name: source.name,
    managedStudentId: studentId,
    grade: '中2',
    subject: '数',
    lessonType: 'regular',
    teacherType: 'normal',
    teacherName: '田中',
    dateKey: DATE,
    slotNumber: SLOT,
    recordedAt: '2026-10-01T00:00:00.000Z',
    status: statusKind,
    sourceLessonId: 'lesson-x',
    ...overrides,
  }
}

function newSettings(extra: Partial<ClassroomSettings> = {}) {
  return settings({ templateFreezeBeforeDate: EFFECTIVE, ...extra })
}

function applyDiff(params: {
  week: SlotCell[]
  newRows: RegularLessonRow[]
  suppressed?: string[]
  pending?: TemplatePendingDeskMap
  classroomSettings?: ClassroomSettings
  /** Q40-3（2026-10-21）: 希望回数の補正（精算済み判定が −1 の純減を説明に数える）。 */
  scheduleCountAdjustments?: ScheduleCountAdjustmentEntry[]
  /** 保存前のテンプレの行（盤面の保存は必ず渡す・§9-22 案 A の並びの戻しの基準）。 */
  previousRows?: RegularLessonRow[]
}) {
  const result = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: params.scheduleCountAdjustments ?? [],
    weeks: [params.week],
    classroomSettings: params.classroomSettings ?? newSettings(),
    teachers,
    students,
    regularLessons: params.newRows,
    effectiveStartDate: EFFECTIVE,
    suppressedRegularLessonOccurrences: params.suppressed ?? [],
    templatePendingDesks: params.pending ?? {},
    createdAt: '2026-09-29T10:00:00.000Z', manualMakeupAdjustments: {},
    ...(params.previousRows ? { previousRegularLessons: params.previousRows } : {}),
  })
  return result
}

// 再マージ。保留マップを渡すと機能フラグ templateDiffApply の教室と同じ（第 2 版の規則〔§2-2〜§2-4〕つき）、渡さなければフラグ OFF の教室と同じ（従来）。
function remerge(weeks: SlotCell[][], newRows: RegularLessonRow[], suppressed: string[], classroomSettings = newSettings(), pendingDesks?: TemplatePendingDeskMap) {
  return remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings,
    teachers,
    students,
    regularLessons: newRows,
    suppressedRegularLessonOccurrences: suppressed,
    todayKey: TODAY_KEY,
    templateOriginRules: pendingDesks ? { pendingDesks } : null,
  })
}

function byCellId(weeks: SlotCell[][]) {
  return Object.fromEntries(weeks.flat().map((cell) => [cell.id, cell]))
}

function liveNames(desk: DeskCell) {
  return (desk.lesson?.studentSlots ?? []).filter(Boolean).map((student) => student!.managedStudentId)
}

function countLiveInCell(weeks: SlotCell[][], studentId: string, cellId = CELL_ID) {
  return cellOf(weeks, cellId).desks.reduce((sum, desk) => sum + liveNames(desk).filter((id) => id === studentId).length, 0)
}

// 旧テンプレ: 机0=田中(A), 机1=鈴木(B), 机2=佐藤(講師だけ)
const OLD_ROWS = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数'), row('r2', 't3')]

// ─────────────────────────────────────────────────────────────────────────────
// Q22：印
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveDeskManualInputMark（Q22・条件 7）', () => {
  const base: DeskCell = { id: 'd', teacher: '田中', lesson: { id: 'managed_r0_x', note: '管理データ反映', studentSlots: [entry('sA'), null] } }
  const ctx = { dateKey: DATE, slotNumber: SLOT, suppressedRegularLessonOccurrences: [] as string[] }

  it('テンプレどおりの通常授業だけの机は印なし', () => {
    expect(resolveDeskManualInputMark(base, ctx)).toEqual({ marked: false, reasons: [] })
  })

  it.each([
    ['makeup'], ['special'], ['trial'], ['extra'],
  ] as const)('種別 %s の生徒は印あり', (lessonType) => {
    const desk: DeskCell = { ...base, lesson: { id: 'l', studentSlots: [entry('sM', { lessonType }), null] } }
    expect(resolveDeskManualInputMark(desk, ctx).reasons.map((reason) => reason.kind)).toContain('lesson-type')
  })

  it.each([
    ['manualAdded', { manualAdded: true }, 'manual-added'],
    ['sameDayMoveSourceDate', { sameDayMoveSourceDate: DATE }, 'same-day-move'],
    ['makeupSourceDate', { makeupSourceDate: '2026-09-30' }, 'makeup-source'],
  ] as const)('%s を持つ生徒は印あり', (_label, overrides, kind) => {
    const desk: DeskCell = { ...base, lesson: { id: 'l', studentSlots: [entry('sA', overrides), null] } }
    const mark = resolveDeskManualInputMark(desk, ctx)
    expect(mark.marked).toBe(true)
    expect(mark.reasons.map((reason) => reason.kind)).toContain(kind)
  })

  it.each(['absent', 'absent-no-makeup', 'attended', 'moved', 'holiday'] as const)('出欠記録 %s は印あり', (statusKind) => {
    const desk: DeskCell = { ...base, statusSlots: [status('sC', statusKind), null] }
    expect(resolveDeskManualInputMark(desk, ctx).reasons).toEqual([{ kind: 'status-record', studentName: '千葉', status: statusKind }])
  })

  it('空でないメモは印あり・空白だけのメモは印なし', () => {
    expect(resolveDeskManualInputMark({ ...base, memoSlots: ['連絡', null] }, ctx).marked).toBe(true)
    expect(resolveDeskManualInputMark({ ...base, memoSlots: ['  ', null] }, ctx).marked).toBe(false)
  })

  it('その日の通常授業の削除記録は、テンプレ机（抑止前）の生徒×科目に一致するものだけ帰属する', () => {
    const key = buildTemplateOccurrenceKey(entry('sA'), DATE, SLOT)
    const templateDesk = { lesson: { id: 'managed_r0_x', studentSlots: [entry('sA'), null] as [StudentEntry | null, StudentEntry | null] } }
    const empty: DeskCell = { id: 'd', teacher: '田中' }
    expect(resolveDeskManualInputMark(empty, { ...ctx, suppressedRegularLessonOccurrences: [key], templateDeskBeforeSuppression: templateDesk }).reasons)
      .toEqual([{ kind: 'deleted-regular-occurrence', occurrenceKey: key }])
    // 別の机のテンプレ生徒の抑止は帰属しない
    const otherTemplateDesk = { lesson: { id: 'managed_r1_x', studentSlots: [entry('sB'), null] as [StudentEntry | null, StudentEntry | null] } }
    expect(resolveDeskManualInputMark(empty, { ...ctx, suppressedRegularLessonOccurrences: [key], templateDeskBeforeSuppression: otherTemplateDesk }).marked).toBe(false)
  })

  it('講師の削除記録（講習 ID つきを含む）は印あり', () => {
    expect(resolveDeskManualInputMark({ id: 'd', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted' }, ctx).reasons).toEqual([{ kind: 'deleted-teacher' }])
    expect(resolveDeskManualInputMark({ id: 'd', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentSessionId: 'session-1' }, ctx).marked).toBe(true)
  })

  it.each([
    ['manualTeacher', { manualTeacher: true, teacherAssignmentSource: 'manual' as const }],
    ['manual-replaced', { manualTeacher: true, teacherAssignmentSource: 'manual-replaced' as const }],
    ['schedule-registration', { manualTeacher: true, teacherAssignmentSource: 'schedule-registration' as const, teacherAssignmentSessionId: 'session-1' }],
  ])('講師の配置（%s）だけを持つ机は印なし', (_label, overrides) => {
    expect(resolveDeskManualInputMark({ id: 'd', teacher: '田中', ...overrides }, ctx).marked).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q23：中身が同じ
// ─────────────────────────────────────────────────────────────────────────────

describe('isTemplateDeskStudentContentEqual（Q23-1）', () => {
  const desk = (slots: [StudentEntry | null, StudentEntry | null]) => ({ lesson: { id: 'l', studentSlots: slots } })

  it('席順（左右）は問わない', () => {
    expect(isTemplateDeskStudentContentEqual(desk([entry('sA'), entry('sB')]), desk([entry('sB'), entry('sA')]))).toBe(true)
  })

  it('種別が違えば違う（振替の A とテンプレの通常 A は同じにしない）', () => {
    expect(isTemplateDeskStudentContentEqual(desk([entry('sA'), null]), desk([entry('sA', { lessonType: 'makeup' }), null]))).toBe(false)
  })

  it('科目が違えば違う・人数が違えば違う', () => {
    expect(isTemplateDeskStudentContentEqual(desk([entry('sA'), null]), desk([entry('sA', { subject: '英' }), null]))).toBe(false)
    expect(isTemplateDeskStudentContentEqual(desk([entry('sA'), null]), desk([entry('sA'), entry('sB')]))).toBe(false)
  })

  it('managedStudentId が片方に無ければ名前で比べる・印や授業時間は比べない', () => {
    const noId = entry('sA', { managedStudentId: undefined, manualAdded: true, noteSuffix: '90分' })
    expect(isTemplateDeskStudentContentEqual(desk([entry('sA'), null]), desk([noId, null]))).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q21-9：机の講師
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveTemplateDeskTeacher（Q21-9・条件 6）', () => {
  const template = { teacher: '鈴木', teacherAssignmentTeacherId: 't2' }

  it('(a) テンプレ机に講師 T・既存が手置き M → T になり手置きの印が外れる', () => {
    const result = resolveTemplateDeskTeacher(template, { teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't1' })
    expect(result.reason).toBe('template')
    expect(result.teacherFields).toEqual({ teacher: '鈴木', manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId: 't2' })
  })

  it('(b) テンプレ机に講師なし・既存が手置き M → M が残る', () => {
    const existing = { teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'manual' as const, teacherAssignmentTeacherId: 't1' }
    expect(resolveTemplateDeskTeacher({ teacher: '' }, existing)).toEqual({ teacherFields: { ...existing, teacherAssignmentSessionId: undefined }, reason: 'kept-user' })
  })

  it('(c) テンプレ机に講師なし・既存がテンプレ足場の講師（非 manual）→ 外れる', () => {
    expect(resolveTemplateDeskTeacher({ teacher: '' }, { teacher: '田中', teacherAssignmentTeacherId: 't1' })).toEqual({
      teacherFields: { teacher: '', manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId: undefined },
      reason: 'cleared',
    })
  })

  it('(d) QR 自動割振り（schedule-registration＋講習期間 ID）→ テンプレ机に講師がいても講師・由来・講習期間 ID が残る', () => {
    const qr = { teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'schedule-registration' as const, teacherAssignmentSessionId: 'session-1', teacherAssignmentTeacherId: 't3' }
    expect(resolveTemplateDeskTeacher(template, qr)).toEqual({ teacherFields: qr, reason: 'kept-qr' })
  })

  it('(e) 講師の削除記録（講習 ID つき）→ テンプレ机に別の講師がいても講師欄は空のまま・記録も残る（QR 登録机の削除は誰でも塞ぐ）', () => {
    const tombstone = { teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted' as const, teacherAssignmentSessionId: 'session-1', teacherAssignmentTeacherId: 't1' }
    expect(resolveTemplateDeskTeacher(template, tombstone)).toEqual({ teacherFields: tombstone, reason: 'kept-deleted' })
  })

  // オーナー決定 2026-10-14「削除した講師だけに有効にして。別講師はそこに割り振ることがある」。
  describe("(e') 例外 2 の改定: 削除記録が塞ぐのは削除した講師と同じ講師だけ（doesDeletedTeacherTombstoneBlock）", () => {
    const deletedByName = { teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted' as const, teacherAssignmentTeacherId: '田中' }
    const deletedById = { ...deletedByName, teacherAssignmentTeacherId: 't1' }
    const aliases = buildTeacherAliasResolver([{ id: 't1', name: '田中 太郎', displayName: '田中' }, { id: 't2', name: '鈴木 次郎', displayName: '鈴木' }])

    it('別の講師（テンプレ=鈴木・削除=田中）→ 鈴木を置く（reason=template-over-deleted・非 manual のテンプレ足場）', () => {
      expect(doesDeletedTeacherTombstoneBlock(deletedByName, template)).toBe(false)
      expect(resolveTemplateDeskTeacher(template, deletedByName)).toEqual({
        teacherFields: { teacher: '鈴木', manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId: 't2' },
        reason: 'template-over-deleted',
      })
    })

    it('同じ講師（表示名で一致／講師 ID で一致／呼び名の対応表で一致）→ 塞ぐ（kept-deleted）', () => {
      const tanaka = { teacher: '田中', teacherAssignmentTeacherId: 't1' }
      expect(doesDeletedTeacherTombstoneBlock(deletedByName, tanaka)).toBe(true)
      expect(doesDeletedTeacherTombstoneBlock(deletedById, tanaka)).toBe(true)
      // テンプレ机に ID が無く削除記録が ID のときは、対応表が無いと別人に見える。対応表があれば同じ講師。
      expect(doesDeletedTeacherTombstoneBlock(deletedById, { teacher: '田中' })).toBe(false)
      expect(doesDeletedTeacherTombstoneBlock(deletedById, { teacher: '田中' }, aliases)).toBe(true)
      expect(doesDeletedTeacherTombstoneBlock(deletedById, { teacher: '鈴木' }, aliases)).toBe(false)
      expect(resolveTemplateDeskTeacher({ teacher: '田中' }, deletedById, aliases)).toEqual({ teacherFields: { ...deletedById, teacherAssignmentSessionId: undefined }, reason: 'kept-deleted' })
    })

    it('記録を消してよいのは、消した講師がそのコマのテンプレのどこにも居ないときだけ（canClearDeletedTeacherTombstone・H-1）', () => {
      const suzuki = { teacher: '鈴木', teacherAssignmentTeacherId: 't2' }
      const sato = { teacher: '佐藤', teacherAssignmentTeacherId: 't3' }
      expect(canClearDeletedTeacherTombstone(deletedByName, [suzuki, sato])).toBe(true)
      expect(canClearDeletedTeacherTombstone(deletedByName, [suzuki, { teacher: '田中' }])).toBe(false)
      expect(canClearDeletedTeacherTombstone(deletedById, [suzuki, { teacher: '田中' }], aliases)).toBe(false)
      expect(canClearDeletedTeacherTombstone(deletedById, [suzuki, { teacher: '田中' }])).toBe(true) // 対応表が無いと別人に見える（入口は必ず渡す）
      expect(canClearDeletedTeacherTombstone({ ...deletedByName, teacherAssignmentSessionId: 'session-1' }, [suzuki])).toBe(false)
      expect(canClearDeletedTeacherTombstone({ ...deletedByName, teacherAssignmentTeacherId: undefined }, [suzuki])).toBe(false)
      expect(canClearDeletedTeacherTombstone({ teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'manual' }, [suzuki])).toBe(false)
      // resolveTemplateDeskTeacher: この机は別人（鈴木）でも、田中がテンプレの別の机に居れば kept-deleted
      expect(resolveTemplateDeskTeacher(template, deletedByName, undefined, [template, { teacher: '田中' }]).reason).toBe('kept-deleted')
      expect(resolveTemplateDeskTeacher(template, deletedByName, undefined, [template, sato]).reason).toBe('template-over-deleted')
    })

    it('安全側: テンプレ机に講師なし／誰を消したか分からない（ID なし）／講習 ID つき → 塞ぐ', () => {
      expect(doesDeletedTeacherTombstoneBlock(deletedByName, { teacher: '' })).toBe(true)
      expect(doesDeletedTeacherTombstoneBlock({ ...deletedByName, teacherAssignmentTeacherId: undefined }, template)).toBe(true)
      expect(doesDeletedTeacherTombstoneBlock({ ...deletedByName, teacherAssignmentSessionId: 'session-1' }, template)).toBe(true)
      // 削除記録でない机は塞がない
      expect(doesDeletedTeacherTombstoneBlock({ teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'manual' }, template)).toBe(false)
    })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q28：合流
// ─────────────────────────────────────────────────────────────────────────────

describe('computePendingDeskCollapse（Q28）', () => {
  const upper: DeskCell = { id: 'd', teacher: '田中', lesson: { id: 'managed_r0_x', note: '管理データ反映', studentSlots: [entry('sA'), null] } }

  it('下段の表示専用の記録は捨て、メモと会計記録は空いた席へ引き継ぐ', () => {
    const result = computePendingDeskCollapse(upper, { lower: { statusSlots: [status('sC', 'moved'), null], memoSlots: ['連絡', null] } })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nextDesk.statusSlots).toBeUndefined()
    expect(result.nextDesk.memoSlots).toEqual([null, '連絡'])
  })

  it('出欠枠を超えるなら合流しない（Issue #57 の台帳確定は使わない＝机も在庫も変えない）', () => {
    const full: DeskCell = { ...upper, lesson: { id: 'managed_r0_x', studentSlots: [entry('sA'), entry('sB')] } }
    expect(computePendingDeskCollapse(full, { lower: { statusSlots: [status('sC', 'attended'), null] } })).toEqual({ ok: false, reason: 'status-overflow' })
    expect(computePendingDeskCollapse(full, { lower: { memoSlots: ['連絡', null] } })).toEqual({ ok: false, reason: 'memo-overflow' })
    // Q37: 休み・振無休の記録は席を確保しない。空いた席が無ければ元の席（生徒の下）に残して合流する（記録の枠も埋まっていれば合流しない）。
    const absentBack = computePendingDeskCollapse(full, { lower: { statusSlots: [status('sC', 'absent'), null] } })
    expect(absentBack.ok).toBe(true)
    if (absentBack.ok) expect(absentBack.nextDesk.statusSlots?.map((item) => item?.status ?? null)).toEqual(['absent', null])
    const recordsFull: DeskCell = { ...full, statusSlots: [status('sA', 'attended'), status('sB', 'attended')] }
    expect(computePendingDeskCollapse(recordsFull, { lower: { statusSlots: [status('sC', 'absent-no-makeup'), null] } })).toEqual({ ok: false, reason: 'status-overflow' })
  })

  it('両方の行に生きている生徒がいれば合流しない', () => {
    expect(computePendingDeskCollapse(upper, { lower: { lesson: { id: 'l', studentSlots: [entry('sM', { lessonType: 'makeup' }), null] } } })).toEqual({ ok: false, reason: 'both-rows-live' })
  })

  it('上段が空なら下段の生徒が机になり、旧テンプレ由来の管理授業は机固有の id に付け替わる', () => {
    const emptyUpper: DeskCell = { id: 'd', teacher: '田中' }
    const result = computePendingDeskCollapse(emptyUpper, { lower: { lesson: { id: 'managed_old_x', note: '管理データ反映', studentSlots: [entry('sA', { sameDayMoveSourceDate: DATE }), null] } } })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nextDesk.lesson?.id).toBe('d_template_kept')
    expect(isTemplateManagedLesson(result.nextDesk.lesson)).toBe(false)
  })

  it('席ごと（2026-09-30）: 両方の行に生きている生徒がいても、下段の生徒の元の席が空いていれば上段の授業に足して 1 行へ', () => {
    const result = computePendingDeskCollapse(upper, { lower: { lesson: { id: 'l', studentSlots: [null, entry('sM', { lessonType: 'makeup' })] } } }, { dateKey: DATE })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nextDesk.lesson?.id).toBe('managed_r0_x')
    expect(result.nextDesk.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sA', 'sM'])
  })

  it('席ごと: 元の席が埋まっている・上段と同じ生徒・元の席に出欠記録・管理授業で再マージに落ちる通常授業なら戻さない（もう一方の席へはずらさない）', () => {
    const lowerAt = (student: StudentEntry, seat: 0 | 1) => ({ lower: { lesson: { id: 'l', studentSlots: (seat === 0 ? [student, null] : [null, student]) as [StudentEntry | null, StudentEntry | null] } } })
    expect(computePendingDeskCollapse(upper, lowerAt(entry('sM', { lessonType: 'makeup' }), 0), { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
    expect(computePendingDeskCollapse(upper, lowerAt(entry('sA', { lessonType: 'makeup' }), 1), { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
    expect(computePendingDeskCollapse({ ...upper, statusSlots: [null, status('sC', 'attended')] }, lowerAt(entry('sM', { lessonType: 'makeup' }), 1), { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
    expect(computePendingDeskCollapse(upper, lowerAt(entry('sM', { makeupSourceDate: '2026-09-30' }), 1), { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
    expect(computePendingDeskCollapse(upper, lowerAt(entry('sM', { lessonType: 'makeup' }), 1), { dateKey: DATE, liveStudentsElsewhere: [entry('sM')] })).toEqual({ ok: false, reason: 'both-rows-live' })
  })

  // オーナー指示 2026-10-03「休みと振無休みは空白と同じような扱い（ただし実績データは保持）」（Q37）。
  it('Q37: 元の席に休み・振無休の記録だけが残っていれば空席と同じ＝下段の生徒はその席へ戻り、記録は同じ席に残る（出席の記録なら戻らない）', () => {
    for (const kind of ['absent', 'absent-no-makeup'] as const) {
      const result = computePendingDeskCollapse({ ...upper, statusSlots: [null, status('sC', kind)] }, { lower: { lesson: { id: 'l', studentSlots: [null, entry('sM', { lessonType: 'makeup' })] } } }, { dateKey: DATE })
      expect(result.ok, kind).toBe(true)
      if (!result.ok) continue
      expect(result.nextDesk.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sA', 'sM'])
      expect(result.nextDesk.statusSlots?.map((item) => (item ? [item.managedStudentId, item.status] : null))).toEqual([null, ['sC', kind]])
    }
    expect(computePendingDeskCollapse({ ...upper, statusSlots: [null, status('sC', 'attended')] }, { lower: { lesson: { id: 'l', studentSlots: [null, entry('sM', { lessonType: 'makeup' })] } } }, { dateKey: DATE })).toEqual({ ok: false, reason: 'both-rows-live' })
  })

  it('下段を戻すと同じコマの別の机と生徒が重なるなら止める（INV-12）', () => {
    const result = computePendingDeskCollapse({ id: 'd', teacher: '' }, { lower: { lesson: { id: 'l', studentSlots: [entry('sA', { lessonType: 'makeup' }), null] } } }, { liveStudentsElsewhere: [entry('sA')] })
    expect(result).toEqual({ ok: false, reason: 'duplicate-student' })
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q26-1：「既存を採用」の回数
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveAdoptExistingCountAdjustments（Q26-1・条件 13）', () => {
  const cell = (desks: DeskCell[], dateKey = DATE, slotNumber = SLOT): SlotCell => ({ id: `${dateKey}_${slotNumber}`, dateKey, dayLabel: '水', dateLabel: '', slotLabel: '', slotNumber, timeLabel: '', isOpenDay: true, desks })

  it('同じ日の実配置に同じ生徒×科目が残っていなければ −1 の対象', () => {
    const result = resolveAdoptExistingCountAdjustments({ withdrawnTemplateStudents: [entry('sA')], dateKey: DATE, placementsAfterAdoption: [cell([{ id: 'd', teacher: '', lesson: { id: 'l', studentSlots: [entry('sM', { lessonType: 'makeup' }), null] } }])] })
    expect(result.map((item) => item.student.managedStudentId)).toEqual(['sA'])
  })

  it('戻した下段の同日移動・同じ日の別時限の授業が残っていれば補正しない（種別・時限は問わない）', () => {
    const sameDayMove = cell([{ id: 'd', teacher: '', lesson: { id: 'l', studentSlots: [entry('sA', { sameDayMoveSourceDate: DATE }), null] } }])
    expect(resolveAdoptExistingCountAdjustments({ withdrawnTemplateStudents: [entry('sA')], dateKey: DATE, placementsAfterAdoption: [sameDayMove] })).toEqual([])
    const otherSlot = cell([{ id: 'd', teacher: '', lesson: { id: 'l', studentSlots: [entry('sA', { lessonType: 'makeup' }), null] } }], DATE, 3)
    expect(resolveAdoptExistingCountAdjustments({ withdrawnTemplateStudents: [entry('sA')], dateKey: DATE, placementsAfterAdoption: [otherSlot] })).toEqual([])
  })

  it('別の日の授業・出欠記録・別の科目は「残っている」に数えない', () => {
    const otherDate = cell([{ id: 'd', teacher: '', lesson: { id: 'l', studentSlots: [entry('sA'), null] } }], '2026-10-08')
    const onlyRecord = cell([{ id: 'd', teacher: '', statusSlots: [status('sA', 'absent'), null] }])
    const otherSubject = cell([{ id: 'd', teacher: '', lesson: { id: 'l', studentSlots: [entry('sA', { subject: '英' }), null] } }])
    expect(resolveAdoptExistingCountAdjustments({ withdrawnTemplateStudents: [entry('sA')], dateKey: DATE, placementsAfterAdoption: [otherDate, onlyRecord, otherSubject] })).toHaveLength(1)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 鍵・管理授業判定の parity（ScheduleBoardScreen と同じ形）
// ─────────────────────────────────────────────────────────────────────────────

describe('parity: 抑止キー・管理授業の判定', () => {
  it('buildTemplateOccurrenceKey は buildManagedOccurrenceKey と同じ鍵を作る', () => {
    for (const student of [entry('sA'), entry('sB', { managedStudentId: undefined }), entry('sC', { subject: '英' })]) {
      expect(buildTemplateOccurrenceKey(student, DATE, SLOT)).toBe(buildManagedOccurrenceKey(student, DATE, SLOT))
    }
  })

  it('N-4: 講師の削除記録の 2 判定は、正規の tombstone の授業の無い机で一致し、目的の違う形でだけ分かれる', () => {
    // 正規の tombstone（applyDeletedTeacherTombstone / handleDeleteTeacher が作る形。講習 ID つきを含む）
    const canonical: DeskCell = { id: 'd', teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '田中' }
    const canonicalWithSession: DeskCell = { ...canonical, teacherAssignmentSessionId: 'session-1' }
    for (const desk of [canonical, canonicalWithSession]) {
      expect(isDeletedTeacherTombstone(desk)).toBe(true)
      expect(isTemplateDiffTeacherTombstone(desk)).toBe(true)
    }
    // 生徒が居る机: 空き机ではない（前者 false）が、講師欄の削除記録ではある（後者 true＝講師を戻さない・印）
    const withStudent: DeskCell = { ...canonical, lesson: { id: 'l', studentSlots: [entry('sA'), null] } }
    expect(isDeletedTeacherTombstone(withStudent)).toBe(false)
    expect(isTemplateDiffTeacherTombstone(withStudent)).toBe(true)
    // 削除記録でない机はどちらも false
    for (const desk of [{ id: 'd', teacher: '' }, { id: 'd', teacher: '田中', manualTeacher: true, teacherAssignmentSource: 'manual' as const }] as DeskCell[]) {
      expect(isDeletedTeacherTombstone(desk)).toBe(false)
      expect(isTemplateDiffTeacherTombstone(desk)).toBe(false)
    }
  })

  it('isTemplateManagedLesson は id 接頭辞 managed_ と note=管理データ反映 のどちらでも真', () => {
    expect(isTemplateManagedLesson({ id: 'managed_r0_x', studentSlots: [null, null] })).toBe(true)
    expect(isTemplateManagedLesson({ id: 'x', note: '管理データ反映', studentSlots: [null, null] })).toBe(true)
    expect(isTemplateManagedLesson({ id: 'x_desk_1_manual', studentSlots: [null, null] })).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 差分反映の本体
// ─────────────────────────────────────────────────────────────────────────────

describe('computeTemplateDiffApplyForBoard（Q21・条件 1〜8・21）', () => {
  it('条件 1・INV-10：反映日より前のセル・週は参照ごと不変', () => {
    const week = buildWeek(OLD_ROWS)
    const previousWeek = week.map((cell) => ({ ...cell, dateKey: cell.dateKey.replace('2026-10', '2026-09'), id: `prev_${cell.id}` }))
    const result = computeTemplateDiffApplyForBoard({ scheduleCountAdjustments: [],
      weeks: [previousWeek, week],
      classroomSettings: newSettings(),
      teachers,
      students,
      regularLessons: [row('r0', 't2', 'sC', '数')],
      effectiveStartDate: EFFECTIVE,
      suppressedRegularLessonOccurrences: [],
      templatePendingDesks: {},
      createdAt: 'x', manualMakeupAdjustments: {},
    })
    expect(result.nextWeeks[0]).toBe(previousWeek)
    const before = week.filter((cell) => cell.dateKey < EFFECTIVE)
    expect(before.length).toBeGreaterThan(0)
    for (const cell of before) expect(result.nextWeeks[1].find((next) => next.id === cell.id)).toBe(cell)
  })

  it('条件 2：印のない机は生徒・講師がテンプレどおりに置き換わる（テンプレ机に生徒がいなければ空席）', () => {
    const week = buildWeek(OLD_ROWS)
    // 新テンプレ: 机0=鈴木(C), 机1=田中(講師だけ)
    const newRows = [row('r0', 't2', 'sC', '数'), row('r1', 't1')]
    const result = applyDiff({ week, newRows })
    expect(deskOf(result.nextWeeks, 0).teacher).toBe('鈴木')
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sC'])
    expect(deskOf(result.nextWeeks, 1).teacher).toBe('田中')
    expect(deskOf(result.nextWeeks, 1).lesson).toBeUndefined()
    expect(deskOf(result.nextWeeks, 2).teacher).toBe('')
    expect(result.summary.replaced).toBeGreaterThanOrEqual(3)
    expect(result.nextPendingDesks).toEqual({})
  })

  it('条件 3・6(帰結)：印あり＋テンプレ机に生徒なし＝既存の生徒・記録・メモを残し、講師はテンプレの講師（旧テンプレ由来の通常生徒だけ外す）', () => {
    let week = buildWeek(OLD_ROWS)
    // 机0: 旧テンプレの A ＋ 手置きの振替 M ＋ メモ（印）
    week = mutateDesk(week, 0, (desk) => ({
      ...desk,
      memoSlots: [null, null],
      lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] },
    }))
    // 新テンプレ: 机0=佐藤(講師だけ)
    const newRows = [row('r0', 't3'), row('r1', 't2', 'sB', '数')]
    const result = applyDiff({ week, newRows })
    const desk0 = deskOf(result.nextWeeks, 0)
    expect(desk0.teacher).toBe('佐藤')
    expect(desk0.manualTeacher).toBe(false)
    expect(liveNames(desk0)).toEqual(['sM'])
    expect(isTemplateManagedLesson(desk0.lesson)).toBe(false)
    expect(result.summary.kept).toBe(1)
    // A はテンプレに無いので、どの机にも生きていない（二重に数えない）
    expect(countLiveInCell(result.nextWeeks, 'sA')).toBe(0)
  })

  // 削除（第 2 版）: Q23（中身の比較・自動採用）は廃止。出自の印で決める（§1-1）。

  // 削除（第 2 版）: Q41（講師ごと保留）・記録を下段へ入れる形は廃止（§2-1・§2-3・§4-2 規則 3）。下の「第 2 版の規則表」で固定。

  it('条件 6(e)(f)：削除記録の机は**同じ講師**なら戻らない。削除記録だけ＋テンプレ空＝消す／テンプレに同じ講師だけ＝講師なしのまま 1 行', () => {
    let week = buildWeek(OLD_ROWS)
    // 机1 で鈴木(t2)を削除、机2 で佐藤(t3)を削除（削除記録は講師 ID・表示名のどちらでも同じ講師と分かる）
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: 't2', lesson: undefined }))
    week = mutateDesk(week, 2, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '佐藤', lesson: undefined }))
    // 新テンプレ: 机0=田中(A), 机1=鈴木(講師だけ・削除した本人), 机2=空
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't2')]
    const result = applyDiff({ week, newRows })
    const desk1 = deskOf(result.nextWeeks, 1)
    expect(desk1.teacher).toBe('')
    expect(desk1.teacherAssignmentSource).toBe('deleted')
    const desk2 = deskOf(result.nextWeeks, 2)
    expect(desk2.teacherAssignmentSource).toBeUndefined()
    expect(desk2.manualTeacher).toBe(false)
    expect(result.summary.tombstoneCleared).toBe(1)
    expect(result.summary.deletedTeacherDeskReassigned).toBe(0)
    // 再マージを 2 回通しても鈴木は戻らない
    const once = remerge(result.nextWeeks, newRows, [])
    const twice = remerge(once, newRows, [])
    expect(deskOf(twice, 1).teacher).toBe('')
    expect(cellOf(twice).desks.some((desk) => desk.teacher === '鈴木')).toBe(false)
  })

  it("条件 6(e')：削除記録の机にテンプレが**別の講師**を置く → その講師を置く（削除記録は上書き・非 manual）。再マージを 2 回通しても同じ机に居る（オーナー決定 2026-10-14）", () => {
    let week = buildWeek(OLD_ROWS)
    // 机1 で鈴木(t2)を削除。新テンプレは机1 に佐藤(t3)を講師だけで置く
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '鈴木', lesson: undefined }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't3')]
    const result = applyDiff({ week, newRows })
    const desk1 = deskOf(result.nextWeeks, 1)
    expect(desk1).toMatchObject({ teacher: '佐藤', manualTeacher: false, teacherAssignmentSource: undefined })
    expect(result.summary.deletedTeacherDeskReassigned).toBe(1)
    expect(buildTemplateDiffSavedMessage(EFFECTIVE, result.summary)).toContain('講師を削除した机に別の講師をテンプレから置いた机: 1机')
    const once = remerge(result.nextWeeks, newRows, [])
    const twice = remerge(once, newRows, [])
    expect(deskOf(twice, 1).teacher).toBe('佐藤')
    expect(cellOf(twice).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    expect(cellOf(twice).desks.some((desk) => desk.teacherAssignmentSource === 'deleted')).toBe(false)
    // 保存 → 再マージの不動点（セル丸ごと）
    expect(JSON.stringify(cellOf(twice))).toBe(JSON.stringify(cellOf(once)))
  })

  it("条件 6(e') H-1：削除した講師がテンプレの**別の机**に居るなら削除記録を残し（kept-deleted）、別の講師は入口の再マージが空き机へ置く。再マージ 2 回でも削除した講師は戻らない", () => {
    let week = buildWeek(OLD_ROWS)
    // 机1 で鈴木(t2)を削除。新テンプレ: 机1=佐藤(講師だけ)・机2=鈴木(講師だけ)＝鈴木は別の机に居る
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '鈴木', lesson: undefined }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't3'), row('r2', 't2')]
    const result = applyDiff({ week, newRows })
    const desks = cellOf(result.nextWeeks).desks
    expect(deskOf(result.nextWeeks, 1)).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '鈴木' })
    expect(desks.some((desk) => desk.teacher === '鈴木')).toBe(false)
    expect(desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    expect(result.summary.deletedTeacherDeskReassigned).toBe(0)
    const once = remerge(result.nextWeeks, newRows, [])
    const twice = remerge(once, newRows, [])
    expect(cellOf(twice).desks.some((desk) => desk.teacher === '鈴木')).toBe(false)
    expect(cellOf(twice).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    expect(JSON.stringify(cellOf(twice))).toBe(JSON.stringify(cellOf(result.nextWeeks)))
  })

  it("条件 6(e')：削除記録の机にテンプレが別の講師と生徒を置く → 講師も生徒も載る（講師なしの 1 行にしない）", () => {
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '鈴木', lesson: undefined }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't3', 'sC', '数')]
    const result = applyDiff({ week, newRows })
    const desk1 = deskOf(result.nextWeeks, 1)
    expect(desk1.teacher).toBe('佐藤')
    expect(liveNames(desk1)).toEqual(['sC'])
    expect(result.summary.deletedTeacherDeskFilled).toBe(0)
    expect(result.summary.deletedTeacherDeskReassigned).toBe(1)
  })

  it('条件 6(e)：削除記録の机にテンプレの生徒 → 講師なしの 1 行にテンプレの生徒が載り、件数に出る', () => {
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', lesson: undefined }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sC', '数')]
    const result = applyDiff({ week, newRows })
    const desk1 = deskOf(result.nextWeeks, 1)
    expect(desk1.teacher).toBe('')
    expect(liveNames(desk1)).toEqual(['sC'])
    expect(result.summary.deletedTeacherDeskFilled).toBe(1)
    expect(result.nextPendingDesks).toEqual({})
  })

  // 削除（第 2 版）: QR の講師も手入力（§9-13）。講師欄 2 行は inv02 手置き講師マトリクスで固定。

  // Q21-9 例外 1 の絞り込み（オーナー指示 2026-10-15・確認リスト v1.5.596 その他「日程表より登録された講師が、テンプレで組まれている同じ講師がいても
  // 組まれてしまい、一コマに同じ講師が 2 人いる場合がある。日程表からの講師追加はテンプレが入っていたら消えて良い」・INV-01 の兄弟）。
  describe('QR 講師とテンプレの同じ講師が同じコマ（findQrTeacherDesksSupersededByTemplate・2026-10-15）', () => {
    const special = (id: string): DeskCell['lesson'] => ({ id, studentSlots: [entry('sM', { lessonType: 'special', specialSessionId: 'session-1', specialStockSource: 'session' }), null] })
    const regular = (id: string, studentId = 'sC'): DeskCell['lesson'] => ({ id, studentSlots: [entry(studentId), null] })
    const qr = (teacher = '佐藤', lesson?: DeskCell['lesson']) => ({ teacher, manualTeacher: true, teacherAssignmentSource: 'schedule-registration' as const, teacherAssignmentSessionId: 'session-1', teacherAssignmentTeacherId: 't3', lesson })
    const tpl = (teacher: string, lesson?: DeskCell['lesson'], teacherAssignmentTeacherId?: string) => ({ teacher, manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId, lesson })
    const none = tpl('')

    it('判定: 別の机に非 manual の同じ講師が居て、テンプレもその机に同じ講師（生徒あり）を置く → QR 机の index', () => {
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤', regular('m0'), 't3'), qr('佐藤', special('q'))], [tpl('佐藤', regular('m0'), 't3'), none])).toEqual([1])
      expect(findQrTeacherDesksSupersededByTemplate([qr('佐藤'), tpl('佐藤', regular('m1'), 't3'), none], [none, tpl('佐藤', regular('m1'), 't3'), none])).toEqual([0])
    })

    it('判定: テンプレ側が講師だけの机（足場）で QR 机に生徒が居る → 外さない（従来どおり足場を置かない側で解決・INV-02 L-7 兄弟 2）。QR 机にも生徒が居なければ外す', () => {
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤', undefined, 't3'), qr('佐藤', special('q'))], [tpl('佐藤', undefined, 't3'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤', undefined, 't3'), qr('佐藤')], [tpl('佐藤', undefined, 't3'), none])).toEqual([1])
    })

    it('判定: 同じ講師でも手置き（manual）の机・QR 同士・同じ机（QR 机＝テンプレ机）・テンプレに居ない偶然同名 → 外さない', () => {
      expect(findQrTeacherDesksSupersededByTemplate([{ ...tpl('佐藤', regular('h'), 't3'), manualTeacher: true, teacherAssignmentSource: 'manual' as const }, qr('佐藤')], [tpl('佐藤', regular('m0'), 't3'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([qr('佐藤', regular('a')), qr('佐藤')], [tpl('佐藤', regular('m0'), 't3'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([qr('佐藤', special('q')), none], [tpl('佐藤', regular('m0'), 't3'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤', regular('m0')), qr('佐藤')], [tpl('鈴木', regular('m0'), 't2'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤', regular('m0'), 't3'), none], [tpl('佐藤', regular('m0'), 't3'), none])).toEqual([])
    })

    it('判定: 呼び名の対応表で講師 ID と表示名をまたいで同じ講師と見る（対応表が無ければ表示名か ID の一致だけ）', () => {
      const aliases = buildTeacherAliasResolver([{ id: 't3', name: '佐藤 一郎', displayName: '佐藤' }])
      const qrNoId = { ...qr('佐藤'), teacherAssignmentTeacherId: undefined }
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤 一郎', regular('m0'), 't3'), qrNoId], [tpl('佐藤 一郎', regular('m0'), 't3'), none], aliases)).toEqual([1])
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤 一郎', regular('m0'), 't3'), qrNoId], [tpl('佐藤 一郎', regular('m0'), 't3'), none])).toEqual([])
      expect(findQrTeacherDesksSupersededByTemplate([tpl('佐藤 一郎', regular('m0'), 't3'), qr('佐藤')], [tpl('佐藤 一郎', regular('m0'), 't3'), none])).toEqual([1])
    })

    // 削除（第 2 版）: QR の講師はテンプレに寄せて外さない（§9-13・§2-3）。inv01・inv02 マトリクスで固定。

    // 削除（第 2 版）: QR の講師は手入力（§9-13）。inv02 手置き講師マトリクスで固定。

    it('再マージ: 既に同じコマで二重になっている QR 講師は開き直し（再マージ 1 回）だけで外れ、空いた机にテンプレの足場講師が入る。足場だけの形は従来どおり QR が残る', () => {
      // テンプレ: 机0=田中(A)・机1=佐藤(C)・机2=鈴木（講師だけ）。盤面の机2 が QR 佐藤（講師だけ）＝二重。
      const rows = [row('r0', 't1', 'sA', '数'), row('r1', 't3', 'sC', '数'), row('r2', 't2')]
      let week = buildWeek(rows)
      week = mutateDesk(week, 2, (desk) => ({ ...desk, ...qr('佐藤') }))
      const once = remerge([week], rows, [])
      expect(cellOf(once).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
      expect(deskOf(once, 1)).toMatchObject({ teacher: '佐藤', manualTeacher: false })
      expect(deskOf(once, 2)).toMatchObject({ teacher: '鈴木', manualTeacher: false, scheduleRegistrationSupersededByTemplate: { sessionId: 'session-1', teacherId: 't3' } })
      expect(deskOf(once, 2).teacherAssignmentSource).toBeUndefined()
      expect(cellOf(remerge(once, rows, []))).toEqual(cellOf(once))

      // テンプレ側が足場（机1=佐藤 講師だけ）で QR 机に講習生徒が居る → QR が残り、足場は置かれない（同じ講師 1 机）
      const scaffoldRows = [row('r0', 't1', 'sA', '数'), row('r1', 't3'), row('r2', 't2')]
      let week2 = buildWeek(scaffoldRows)
      week2 = mutateDesk(week2, 2, (desk) => ({ ...desk, ...qr('佐藤', special(`${desk.id}_special`)) }))
      const kept = remerge([week2], scaffoldRows, [])
      expect(deskOf(kept, 2)).toMatchObject({ teacher: '佐藤', teacherAssignmentSource: 'schedule-registration', teacherAssignmentSessionId: 'session-1' })
      expect(cellOf(kept).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    })

    // regression-reviewer M-1（2026-10-15）: 「外した後に誰を置くか」も 1 か所（resolveSupersededQrDeskTeacherFields）。QR 机にテンプレ由来でない生徒
    // （講習）が居る形で、読み込み時の再マージと差分反映が同じ結果（同じ机番号のテンプレの講師）になり、生徒が講師なしにならない。
    it('再マージ: QR 机に講習生徒が居ても、外した後はテンプレの同じ机番号の講師が入る（差分反映と同じ結果・講師なしにならない）', () => {
      const rows = [row('r0', 't1', 'sA', '数'), row('r1', 't3', 'sC', '数'), row('r2', 't2')]
      let week = buildWeek(rows)
      week = mutateDesk(week, 2, (desk) => ({ ...desk, ...qr('佐藤', special(`${desk.id}_special`)) }))
      const once = remerge([week], rows, [])
      expect(deskOf(once, 2)).toMatchObject({ teacher: '鈴木', manualTeacher: false, scheduleRegistrationSupersededByTemplate: { sessionId: 'session-1', teacherId: 't3' } })
      expect(liveNames(deskOf(once, 2))).toEqual(['sM'])
      expect(cellOf(once).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
      // 差分反映（旧テンプレ OLD_ROWS → rows）でも同じ机の講師は鈴木
      let old = buildWeek(OLD_ROWS)
      old = mutateDesk(old, 2, (desk) => ({ ...desk, ...qr('佐藤', special(`${desk.id}_special`)) }))
      // 第 2 版（フラグ ON の差分反映・§9-13・§9-15）: QR の佐藤は手入力で、テンプレの別の机（机 1）にも佐藤が居る → 机 2 は佐藤のまま（テンプレの鈴木は置かない）、
      // 机 1 にも佐藤は置かない。上の「再マージ」はフラグ OFF の教室の動き（従来どおり）。
      const applied = applyDiff({ week: old, newRows: rows })
      expect(deskOf(applied.nextWeeks, 2)).toMatchObject({ teacher: '佐藤', teacherAssignmentSource: 'schedule-registration' })
      expect(deskOf(applied.nextWeeks, 1).teacher).toBe('')
      expect(liveNames(deskOf(applied.nextWeeks, 2))).toEqual(['sM'])
    })

    // regression-reviewer L-1（2026-10-15）: 2 回目の判定で机が空いたら足場講師の置き直しをもう一度回す＝再マージ 1 回で不動点。
    it('再マージ: テンプレの授業がまだ盤面に無く 2 回目の判定で QR 机が空く形でも、同じ再マージの中で足場講師が入り 1 回で不動点になる', () => {
      // テンプレ: 机0=鈴木（講師だけ）・机1=佐藤(C)・机2=田中（講師だけ）。盤面: 机0=QR 佐藤（講師だけ）・机1=空・机2=空。
      const rows = [row('r0', 't2'), row('r1', 't3', 'sC', '数'), row('r2', 't1')]
      const week = buildWeek(OLD_ROWS).map((cell) => (cell.id !== CELL_ID ? cell : {
        ...cell,
        desks: cell.desks.map((desk, index) => (index === 0
          ? { ...desk, ...qr('佐藤'), lesson: undefined }
          : { ...desk, teacher: '', manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentTeacherId: undefined, lesson: undefined })),
      }))
      const once = remerge([week], rows, [])
      // 机の並びはテンプレの机番号と一致しない（足場は「先頭の空き机」へ・L-4）が、3 人とも 1 机ずつ居て QR 机は同じ机番号のテンプレの講師（鈴木）になる
      expect(cellOf(once).desks.map((desk) => desk.teacher)).toEqual(['鈴木', '田中', '佐藤'])
      expect(cellOf(once).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
      expect(deskOf(once, 0).scheduleRegistrationSupersededByTemplate).toEqual({ sessionId: 'session-1', teacherId: 't3' })
      expect(cellOf(remerge(once, rows, []))).toEqual(cellOf(once))
    })
  })

  it('条件 7：欠席で抑止された通常生徒は上段に湧かない', () => {
    let week = buildWeek(OLD_ROWS)
    const suppressed = [buildManagedOccurrenceKey(entry('sA'), DATE, SLOT)]
    week = mutateDesk(week, 0, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sA', 'absent'), null] }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')]
    const result = applyDiff({ week, newRows, suppressed })
    expect(countLiveInCell(result.nextWeeks, 'sA')).toBe(0)
    expect(deskOf(result.nextWeeks, 0).statusSlots?.[0]?.status).toBe('absent')
    expect(result.nextPendingDesks).toEqual({})
  })

  // 削除（第 2 版）: 旧 Q21-11 の形。§2-2 は inv12 マトリクス（第 2 版）で固定。

  // 削除（第 2 版）: 決定記録 57（A-10）は §2-2（手入力が勝つ）で廃止。inv12 マトリクス（第 2 版）で固定。

  // 削除（第 2 版）: §2-2 は保留の下段の手入力も数える（inv12 マトリクス第 2 版の下段の行で固定）。

  it('条件 8：反映日以降の休日は残り、休日のコマでは印なし机が空席・印あり机の記録は残る', () => {
    const holidaySettings = newSettings({ holidayDates: [DATE] })
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 1, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sB', 'absent'), null] }))
    const newRows = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')]
    const result = applyDiff({ week, newRows, classroomSettings: holidaySettings })
    const cell = cellOf(result.nextWeeks)
    expect(cell.isOpenDay).toBe(false)
    expect(liveNames(cell.desks[0])).toEqual([])
    expect(cell.desks[1].statusSlots?.[0]?.status).toBe('absent')
  })

  // 削除（第 2 版）: 不動点は下の「第 2 版の規則表」の各行（saveStable）と inv06 シーケンス監査で固定（再マージはフラグ ON の規則つき）。

  it('条件 21：残す机の旧テンプレ由来の管理授業（同じ行 id が新テンプレの別の机にある）も再マージで吸われない', () => {
    let week = buildWeek(OLD_ROWS)
    // 机1（旧テンプレ r1=B）に B の手動追加（印）を残し、新テンプレは r1 を別の生徒 D にして机0へ詰める
    // （Q36・2026-10-03 で同日移動の写しはテンプレに無ければ外れるようになったので、印は手動追加で固定する）
    week = mutateDesk(week, 1, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [entry('sB', { manualAdded: true }), null] } }))
    const newRows = [row('r1', 't1', 'sD', '数'), row('r9', 't2')]
    const result = applyDiff({ week, newRows })
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sD'])
    expect(liveNames(deskOf(result.nextWeeks, 1))).toEqual(['sB'])
    const once = remerge(result.nextWeeks, newRows, [])
    expect(byCellId(once)).toEqual(byCellId(result.nextWeeks))
  })

  // 削除（第 2 版）: Q29 の自動採用（中身の比較）は廃止。再保存は下段も手入力として同じ規則で当て直す（第 2 版の規則表・inv02 マトリクス）。

  it('Q29：保留中の再保存で反映日より前の保留は触らない（Q1）', () => {
    const week = buildWeek(OLD_ROWS)
    const earlyCell = week.find((cell) => cell.dateKey < EFFECTIVE)!
    const key = buildTemplatePendingDeskKey(earlyCell.id, earlyCell.desks[0].id)
    const pending: TemplatePendingDeskMap = { [key]: { lower: { memoSlots: ['古い保留', null] }, effectiveStartDate: '2026-10-01', createdAt: 'old' } }
    const result = applyDiff({ week, newRows: OLD_ROWS, pending })
    expect(result.nextPendingDesks[key]).toBe(pending[key])
  })

  it('条件 25：確認文は 4 件数を出し、「すべてのデータが消去され」を出さない', () => {
    const message = buildTemplateDiffConfirmMessage(EFFECTIVE, { ...createEmptyTemplateDiffApplySummary(), replaced: 3, kept: 2, adopted: 1, pending: 4 })
    expect(message).toContain('3机を置き換え、4机が保留（緑）になります')
    expect(message).toContain('そのまま残す2机・印を外して採用1机')
    expect(message).not.toContain('すべてのデータが消去され')
  })

  it('2026-10-24 オーナー指示「1 行くらいに大事なことだけ」: 確認・保存後は 1 行（反映開始日・置き換え・保留）、内訳は詳細へ', () => {
    const summary = { ...createEmptyTemplateDiffApplySummary(), replaced: 3, kept: 2, adopted: 1, pending: 4, seatMerged: 1 }
    const notes: TemplateDiffStudentNote[] = [{ kind: 'duplicate-skipped', studentName: '青木', subject: '数', dateKey: '2026-10-07', slotNumber: 5 }]
    const context = { scopeNote: { scope: 'changed-slots' as const, slotLabels: ['月 5限'], extraSlotLabels: [] }, todayKey: '2026-10-01', studentNotes: notes }
    const [, month, day] = EFFECTIVE.split('-').map(Number)
    const headline = buildTemplateDiffConfirmHeadline(EFFECTIVE, summary, context)
    expect(headline).toBe(`${month}/${day} 以降に反映します（置き換え 3机・保留 4机）。`)
    expect(headline).not.toContain('\n')
    // 反映開始日が今日より前なら警告だけ足す（1 行のまま）
    const past = buildTemplateDiffConfirmHeadline(EFFECTIVE, summary, { todayKey: '2099-01-01' })
    expect(past).toContain('⚠ 今日より前の週も含みます。')
    expect(past).not.toContain('\n')
    // 詳細＝従来の確認文から「実行しますか？」を除いたもの（範囲・内訳・理由は残る）
    const detail = buildTemplateDiffConfirmDetail(EFFECTIVE, summary, context)
    expect(`${detail}\n\n実行しますか？`).toBe(buildTemplateDiffConfirmMessage(EFFECTIVE, summary, context))
    expect(detail).toContain('テンプレで変えたコマ（月 5限）だけを突き合わせます。')
    expect(detail).toContain('テンプレの空いた席に既存の生徒を残して 1 行にする1机。')
    expect(detail).toContain('・10/7 5限 青木（数）:')
    expect(detail).not.toContain('実行しますか？')
    // 保存後のナビバーも 1 行
    const saved = buildTemplateDiffSavedHeadline(EFFECTIVE, summary)
    expect(saved).toBe(`テンプレを保存しました（${month}/${day} 以降・置き換え 3机・保留 4机）。`)
  })

  it('決定記録 46（2026-10-26・Q40-9）: 時限の追従の件数と理由の行（満席は保留〔下段〕）。0 件なら出さない', () => {
    const summary = { ...createEmptyTemplateDiffApplySummary(), slotFollowMovedMakeups: 1, slotFollowPendingMakeups: 1 }
    const detail = buildTemplateDiffConfirmDetail(EFFECTIVE, summary, { studentNotes: [
      { kind: 'slot-followed', studentName: '青木', subject: '数', dateKey: '2026-10-07', slotNumber: 3, detail: '5限 → 3限・振替先 10/8' },
      { kind: 'slot-follow-pending', studentName: '馬場', subject: '英', dateKey: '2026-10-07', slotNumber: 3, detail: '5限 → 3限・振替先 10/8' },
    ] })
    expect(detail).toContain('時限を変えた生徒の丸ごと振替の振替2件を新しい時限へ移します（満席の1件は同じ机を保留〔緑の 2 行〕にして置く）。')
    expect(detail).toContain('青木（数）: テンプレで時限を変えたので、丸ごと振替の振替を新しい時限へ移します（5限 → 3限・振替先 10/8）。')
    expect(detail).toContain('馬場（英）: テンプレで時限を変えたので丸ごと振替の振替を新しい時限へ移しますが、満席のため同じ机の保留（下段・緑）へ置きます（席の 2 人ともテンプレ由来の生徒のため、手入力として下段へ回せません。下段がテンプレ由来の振替です）（5限 → 3限・振替先 10/8）。')
    expect(buildTemplateDiffSavedMessage(EFFECTIVE, summary)).toContain('時限を変えた生徒の丸ごと振替の振替を新しい時限へ移した: 2件（満席で保留〔緑の 2 行〕にした: 1件）。')
    expect(buildTemplateDiffConfirmDetail(EFFECTIVE, createEmptyTemplateDiffApplySummary())).not.toContain('時限を変えた')
  })

  it('2026-10-21: 確認文に「生徒ごとの理由」を名前つきで出す（件数の行はそのまま・12 行を超えると「ほか n 件」・無ければ見出しも出ない）', () => {
    const summary = { ...createEmptyTemplateDiffApplySummary(), duplicateDemotedStudents: 1, wholeDayTransferPlacedStudents: 1, wholeDayTransferStockedStudents: 1 }
    const notes: TemplateDiffStudentNote[] = [
      { kind: 'duplicate-demoted', studentName: '青木', subject: '数', dateKey: '2026-10-07', slotNumber: 5, detail: '7' },
      { kind: 'transfer-placed', studentName: '千葉', subject: '数', dateKey: '2026-10-07', slotNumber: 5, detail: '10/8' },
      { kind: 'transfer-stocked', studentName: '土屋', subject: '英', dateKey: '2026-10-07', slotNumber: 3, detail: describeWholeDayTransferStockReason('no-seat') },
      { kind: 'transfer-settled', studentName: '江藤', subject: '国', dateKey: '2026-10-07', slotNumber: 3 },
      { kind: 'transfer-count-adjusted', studentName: '藤井', subject: '理', dateKey: '2026-10-08', slotNumber: null },
      { kind: 'orphan-removed', studentName: '後藤', subject: '社', dateKey: '2026-10-07', slotNumber: 5, detail: '振替先 10/8' },
    ]
    const message = buildTemplateDiffConfirmMessage(EFFECTIVE, summary, { studentNotes: notes })
    expect(message).toContain('丸ごと振替した日に足した生徒1名を振替先へ置きます（空きが無い1名は未消化振替へ）')
    expect(message).toContain('テンプレの生徒・講師の扱いの理由:')
    expect(message).toContain('・10/7 5限 青木（数）: 同じコマの机 7 にテンプレの通常授業を置くため、手で置いた授業（振替・講習など）はその机の下の行（保留・緑）に残します。どちらかを片づけてください。')
    expect(message).toContain('手で置いた授業を下の行（保留・緑）に残す生徒: 1名')
    expect(message).toContain('・10/7 5限 千葉（数）: 丸ごと振替した日なので、振替先（10/8）の同じ机へ振替として置きます。')
    expect(message).toContain('・10/7 3限 土屋（英）: 丸ごと振替した日ですが振替先に置けない（振替先のコマが満席）ため、未消化振替にします。')
    expect(message).toContain('・10/7 3限 江藤（国）: 丸ごと振替した日で、この授業の分は前の保存か別の時限からの移送で処理済みのため置きません（精算済み）。')
    expect(message).toContain('・10/8 藤井（理）: 丸ごと振替した日なので置かず、希望回数を −1 します。')
    expect(message).toContain('・10/7 5限 後藤（社）: 振替元の授業がテンプレから無くなったため、この振替を消します（振替先 10/8）。')
    // 件数の行は従来どおり、理由の行は「実行しますか？」より前
    expect(message.indexOf('テンプレの生徒・講師の扱いの理由:')).toBeLessThan(message.indexOf('実行しますか？'))
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, summary, { studentNotes: [] })).not.toContain('理由:')
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, summary)).not.toContain('理由:')
    const many = Array.from({ length: 15 }, (_, index): TemplateDiffStudentNote => ({ kind: 'duplicate-skipped', studentName: `生徒${index}`, subject: '数', dateKey: '2026-10-07', slotNumber: 5 }))
    const lines = buildTemplateDiffStudentNoteLines(many)
    expect(lines).toHaveLength(14)
    expect(lines[13]).toBe('・ほか 3 件')
    expect(buildTemplateDiffStudentNoteLines(undefined)).toEqual([])
  })

  // 削除（第 2 版）: Q41-11 の文言（講師の置き換え）は出ない（§2-3: 講師欄 2 行か置かないかだけ）。

  it('条件 25：確認文の試し実行と保存本体は同じ入力で同じ件数になる（同じ関数）', () => {
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 0, (desk) => ({ ...desk, memoSlots: ['連絡', null] }))
    const newRows = [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数')]
    expect(applyDiff({ week, newRows }).summary).toEqual(applyDiff({ week, newRows }).summary)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 席ごとの突き合わせ（オーナー指示 2026-09-30・確認リスト v1.5.572 その他欄）
// 「生徒 1 と生徒 2 の重複は別々で処理して。そうすればテンプレ空白なら既存があれば自動で 1 行になるはず。
//   また片方が通常同士なのに 2 行になることもない。」
// ─────────────────────────────────────────────────────────────────────────────

describe('席ごとの突き合わせ（2026-09-30）', () => {
  const MAKEUP_M = () => entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })
  // 机0: 旧テンプレの A（生徒 1・印なし）＋手で置いた振替 M（生徒 2）
  const weekWithMakeupInSeat2 = () => mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], MAKEUP_M()] } }))

  it('講師だけ交代（生徒 1 は同じ A・生徒 2 は空）→ 2 行にせず [A, M] の 1 行。確認文・保存後のメッセージに件数が出る', () => {
    const newRows = [row('r0', 't2', 'sA', '数'), row('r1', 't1', 'sB', '数')]
    const result = applyDiff({ week: weekWithMakeupInSeat2(), newRows })
    const desk0 = deskOf(result.nextWeeks, 0)
    expect(desk0.teacher).toBe('鈴木')
    expect(desk0.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sA', 'sM'])
    expect(isTemplateManagedLesson(desk0.lesson)).toBe(true)
    expect(result.nextPendingDesks).toEqual({})
    expect(result.summary).toMatchObject({ pending: 0, seatMerged: 1 })
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, result.summary)).toContain('テンプレの空いた席に既存の生徒を残して 1 行にする1机')
    expect(buildTemplateDiffSavedMessage(EFFECTIVE, result.summary)).toContain('テンプレの空いた席に既存の生徒を残して 1 行にした机: 1机')
    const once = remerge(result.nextWeeks, newRows, result.addedSuppressedRegularLessonOccurrences)
    expect(byCellId(once)).toEqual(byCellId(result.nextWeeks))
  })

  it('生徒 1 が別の生徒 C に替わる（生徒 2 は空）→ 生徒 1 は印が無いので C に置き換わり、生徒 2 の M は残る [C, M]', () => {
    const newRows = [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数')]
    const result = applyDiff({ week: weekWithMakeupInSeat2(), newRows })
    expect(deskOf(result.nextWeeks, 0).lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sC', 'sM'])
    expect(result.nextPendingDesks).toEqual({})
    expect(countLiveInCell(result.nextWeeks, 'sA')).toBe(0)
  })

  it('テンプレが生徒 1・生徒 2 を両方埋める → ぶつかった生徒 2 の M だけが下段（生徒 1 の A は下段に入れない）', () => {
    const newRows = [row('r0', 't2', 'sA', '数', 'sC', '数'), row('r1', 't1', 'sB', '数')]
    const result = applyDiff({ week: weekWithMakeupInSeat2(), newRows })
    const desk0 = deskOf(result.nextWeeks, 0)
    expect(liveNames(desk0)).toEqual(['sA', 'sC'])
    const pending = result.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, desk0.id)]
    expect(pending.lower.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual([null, 'sM'])
    expect(result.summary.pending).toBe(1)
  })

  it('生徒 1 の席で振替がテンプレとぶつかったら、テンプレの生徒 2 の席が空いていてもずらさずに保留（席を勝手に動かさない）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: `${desk.id}_makeup`, studentSlots: [MAKEUP_M(), null] } }))
    const result = applyDiff({ week, newRows: [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数')] })
    const desk0 = deskOf(result.nextWeeks, 0)
    expect(liveNames(desk0)).toEqual(['sC'])
    expect(result.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, desk0.id)].lower.lesson?.studentSlots[0]?.managedStudentId).toBe('sM')
  })

  // 削除（第 2 版）: 記録は動かさない（§4-2 規則 3）ので席の確保・下段への退避はしない。

  // 削除（第 2 版）: 記録は動かさない（§4-2 規則 3）。

  it('L-2 parity: shouldSeatSurviveRemerge は「管理授業の空いた席に置いて再マージしたら残るか」と一致する', () => {
    const cases: Array<[string, StudentEntry]> = [
      ['振替', entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })],
      ['講習', entry('sM', { lessonType: 'special', specialSessionId: 'ss1' })],
      ['体験', entry('sM', { lessonType: 'trial' })],
      ['増コマ', entry('sM', { lessonType: 'extra' })],
      ['手動追加の通常', entry('sM', { manualAdded: true })],
      ['同日移動の通常', entry('sM', { sameDayMoveSourceDate: DATE })],
      ['元の日付へ戻した通常', entry('sM', { makeupSourceDate: DATE })],
      ['別日移動の通常', entry('sM', { makeupSourceDate: '2026-09-30' })],
      ['印のない通常', entry('sM')],
    ]
    for (const [label, student] of cases) {
      const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], student] } }))
      const once = remerge([week], OLD_ROWS, [], settings())
      const survived = liveNames(deskOf(once, 0)).includes('sM')
      expect(survived, label).toBe(shouldSeatSurviveRemerge(student, DATE))
    }
    // 日付が無いときは、印のない・手動追加でない通常授業はすべて落ちる側（保守的）
    expect(shouldSeatSurviveRemerge(entry('sM', { sameDayMoveSourceDate: DATE }))).toBe(false)
  })

  it('Q29 再保存: 生徒 2 だけ保留の机で、新しいテンプレの生徒 2 が空になれば自動で 1 行 [A, M] に戻る', () => {
    const first = applyDiff({ week: weekWithMakeupInSeat2(), newRows: [row('r0', 't2', 'sA', '数', 'sC', '数'), row('r1', 't1', 'sB', '数')] })
    expect(first.summary.pending).toBe(1)
    const secondRows = [row('r0', 't2', 'sA', '数'), row('r1', 't1', 'sB', '数')]
    const second = applyDiff({ week: first.nextWeeks[0], newRows: secondRows, pending: first.nextPendingDesks })
    expect(second.nextPendingDesks).toEqual({})
    expect(deskOf(second.nextWeeks, 0).lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sA', 'sM'])
    expect(second.summary).toMatchObject({ pending: 0, seatMerged: 1 })
    const once = remerge(second.nextWeeks, secondRows, [])
    expect(byCellId(once)).toEqual(byCellId(second.nextWeeks))
  })

  it('Q29 再保存: テンプレ机が空になれば、上段に残していた既存の生徒と下段の生徒がどちらも机に残る（上段の既存を落とさない）', () => {
    // 机0: 振替 M（生徒 1）＋手動追加 D（生徒 2）。テンプレ C（生徒 1）→ M だけ下段、D は 1 行側に残る。
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: `${desk.id}_hand`, studentSlots: [MAKEUP_M(), entry('sD', { manualAdded: true })] } }))
    const first = applyDiff({ week, newRows: [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数')] })
    const desk0 = deskOf(first.nextWeeks, 0)
    expect(desk0.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sC', 'sD'])
    expect(first.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, desk0.id)].lower.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', null])
    const second = applyDiff({ week: first.nextWeeks[0], newRows: [row('r0', 't2'), row('r1', 't1', 'sB', '数')], pending: first.nextPendingDesks })
    expect(second.nextPendingDesks).toEqual({})
    expect(deskOf(second.nextWeeks, 0).lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', 'sD'])
    expect(second.summary.kept).toBe(1)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// INV-06 拡張：保存前後で未消化振替が一致（条件 9・9-2）
// ─────────────────────────────────────────────────────────────────────────────

describe('INV-06 拡張：テンプレ差分反映の保存前後で未消化振替の残数が一致する（条件 9・9-2）', () => {
  const TODAY = new Date('2026-10-01T00:00:00')
  const manualAdjustments: Record<string, ManualMakeupOrigin[]> = {
    'sM__数': [{ dateKey: '2026-09-30' }],
    'sD__数': [{ dateKey: '2026-09-23' }],
  }

  function balances(weeks: SlotCell[][], rows: RegularLessonRow[], templatePendingDesks?: TemplatePendingDeskMap) {
    const entries = buildMakeupStockEntries({
      students,
      teachers,
      regularLessons: rows,
      classroomSettings: newSettings(),
      weeks,
      manualAdjustments,
      resolveStudentKey: (student) => student.managedStudentId ?? student.name,
      today: TODAY,
      templatePendingDesks,
    })
    return Object.fromEntries(entries.map((item) => [item.key, item.balance]))
  }

  it('振替が下段に入り、振替コマの欠席記録が席不足で下段へあふれても、残数は保存前と同じ', () => {
    let week = buildWeek(OLD_ROWS)
    // 机0: 振替 M（配置済み＝消化）→ 新テンプレ C と食い違い保留（下段に M）
    week = mutateDesk(week, 0, (desk) => ({ ...desk, lesson: { id: `${desk.id}_makeup`, studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] } }))
    // 机1: 振替 D を休み（absent・振替元から在庫を算出）→ 新テンプレは 2 人（B・C）で席不足 → 記録は下段へ
    week = mutateDesk(week, 1, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sD', 'absent', { lessonType: 'makeup', makeupSourceDate: '2026-09-16', makeupSourceLabel: '9/16(水) 5限' }), null] }))
    const newRows = [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数', 'sA', '数')]
    const before = balances([week], newRows)
    const result = applyDiff({ week, newRows })
    const desk1Key = buildTemplatePendingDeskKey(CELL_ID, deskOf(result.nextWeeks, 1).id)
    // Q37（2026-10-03）: 休みの記録は席を確保せず、席が足りなければ元の席（上段の生徒の下）に残る（下段へ退避しない・机 1 は保留にならない）
    expect(liveNames(deskOf(result.nextWeeks, 1))).toEqual(['sB', 'sA'])
    expect(deskOf(result.nextWeeks, 1).statusSlots?.map((item) => item?.status ?? null)).toEqual(['absent', null])
    expect(result.nextPendingDesks[desk1Key]).toBeUndefined()
    const after = balances(result.nextWeeks, newRows, result.nextPendingDesks)
    expect(after).toEqual(before)
    // 回帰防止: 下段を走査しないと、振替 M の消化が消えて残数が増える（欠席由来の D の在庫は机の記録から数えるので変わらない）
    const withoutLowerScan = balances(result.nextWeeks, newRows)
    expect(withoutLowerScan).not.toEqual(before)
    expect(withoutLowerScan['sD__数']).toBe(before['sD__数'])
  })

  // 削除（第 2 版）: 記録は動かさない（§4-2 規則 3）。

  it('机に残した欠席記録・同日移動の生徒がある机でも、残数は保存前と同じ', () => {
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 0, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sD', 'absent', { lessonType: 'makeup', makeupSourceDate: '2026-09-16', makeupSourceLabel: '9/16(水) 5限' }), null] }))
    week = mutateDesk(week, 2, (desk) => ({ ...desk, lesson: { id: 'daymove', studentSlots: [entry('sA', { sameDayMoveSourceDate: DATE }), null] } }))
    const newRows = [row('r0', 't2', 'sC', '数'), row('r1', 't1', 'sB', '数'), row('r2', 't3')]
    const before = balances([week], newRows)
    const result = applyDiff({ week, newRows, suppressed: [buildManagedOccurrenceKey(entry('sA'), DATE, SLOT)] })
    expect(deskOf(result.nextWeeks, 0).statusSlots?.filter(Boolean)).toHaveLength(1)
    expect(balances(result.nextWeeks, newRows, result.nextPendingDesks)).toEqual(before)
  })

  // §9-22 案 A の守り（INV-06）: 並び替えは机の位置を動かすだけ。並び替え → テンプレを変えずに保存 の前後で未消化振替・講習の残数は変わらない。
  it('§9-22 案 A: 並び替え → テンプレを変えず保存しても残数は同じ（並び替えなしで保存した場合とも同じ）', () => {
    const build = () => mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({
      ...desk,
      lesson: { id: 'hand', studentSlots: [entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), entry('sD', { lessonType: 'special' })] },
    }))
    const sortedWeek = build().map((cell) => (cell.id === CELL_ID ? { ...cell, desks: packSortCellDesks(cell, { skipStatusSlotPack: true }) } : cell))
    expect(cellOf([sortedWeek]).desks[0].teacher).toBe('佐藤')
    const before = balances([build()], OLD_ROWS)
    const sortedSaved = applyDiff({ week: sortedWeek, newRows: OLD_ROWS, previousRows: OLD_ROWS })
    const plainSaved = applyDiff({ week: build(), newRows: OLD_ROWS, previousRows: OLD_ROWS })
    expect(balances(sortedSaved.nextWeeks, OLD_ROWS, sortedSaved.nextPendingDesks)).toEqual(before)
    expect(balances(plainSaved.nextWeeks, OLD_ROWS, plainSaved.nextPendingDesks)).toEqual(before)
    // 並び替えただけ（保存前）でも残数は同じ
    expect(balances([sortedWeek], OLD_ROWS)).toEqual(before)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 権威関数の一本化（regression-reviewer R-5）: 差分反映の突き合わせ相手（applied）と再マージの管理セル準備は同じ関数を通る
// ─────────────────────────────────────────────────────────────────────────────

describe('buildTemplateDiffTemplateCells と再マージの管理セル準備が同じ当て方をする（Q21-5・R-5）', () => {
  it('通常授業の抑止・盤面の振替コマ由来の抑止・丸ごと振替の日の足場講師 strip を当てた姿が、空の盤面を再マージした結果と一致する', () => {
    const THURSDAY = '2026-10-08'
    const FRIDAY_CELL = `2026-10-09_${SLOT}`
    let week = buildWeek(OLD_ROWS)
    // 金曜の机に B の振替（振替元＝水曜 5 限）→ 水曜 5 限の B は盤面の振替コマ由来で抑止される
    week = mutateDesk(week, 2, (desk) => ({ ...desk, lesson: { id: 'fri_makeup', studentSlots: [entry('sB', { lessonType: 'makeup', makeupSourceDate: DATE, makeupSourceLabel: '10/7(水) 5限' }), null] } }), FRIDAY_CELL)
    const suppressed = [buildManagedOccurrenceKey(entry('sA'), DATE, SLOT), buildTemplateTeacherSuppressionKey(THURSDAY)]
    const rows = [...OLD_ROWS, row('r4', 't1', 'sC', '数', '', '', 4, SLOT), row('r5', 't2', '', '', '', '', 4, SLOT)]
    const templateCells = buildTemplateDiffTemplateCells({
      weeks: [week],
      classroomSettings: newSettings(),
      teachers,
      students,
      regularLessons: rows,
      effectiveStartDate: EFFECTIVE,
      suppressedRegularLessonOccurrences: suppressed,
    })
    // 盤面を「テンプレの管理セルだけ」（利用者の中身なし・金曜の振替だけ）にして再マージすると、管理セルの準備がそのまま出る。
    const remerged = remerge([week], rows, suppressed)
    const project = (cell: SlotCell) => cell.desks.map((desk) => ({ teacher: desk.teacher, students: liveNames(desk) }))
    const checked = templateCells.filter((item) => item.applied.id !== FRIDAY_CELL)
    expect(checked.length).toBeGreaterThan(0)
    for (const item of checked) {
      expect(project(item.applied)).toEqual(project(cellOf(remerged, item.applied.id)))
    }
    // 抑止が実際に効いている（A・B は水曜 5 限の applied に居ない／木曜の講師だけの机は足場講師が外れる）
    const wednesday = templateCells.find((item) => item.applied.id === CELL_ID)!
    expect(wednesday.raw.desks.flatMap(liveNames)).toEqual(['sA', 'sB'])
    expect(wednesday.applied.desks.flatMap(liveNames)).toEqual([])
    const thursday = templateCells.find((item) => item.applied.id === `${THURSDAY}_${SLOT}`)!
    expect(thursday.applied.desks.map((desk) => desk.teacher)).toEqual(['田中', '', ''])
    expect(thursday.raw.desks.map((desk) => desk.teacher)).toEqual(['田中', '鈴木', ''])
    // 共通関数の出力そのもの（再マージもこれを通す）と一致する
    const shared = buildAppliedManagedPostFreezeCells(week, { classroomSettings: newSettings(), teachers, students, regularLessons: rows, suppressedRegularLessonOccurrences: suppressed, freezeDate: EFFECTIVE })
    expect(templateCells.map((item) => item.applied)).toEqual(shared.managedCells.map((item) => item.applied))
    expect(templateCells.map((item) => item.raw)).toEqual(shared.managedCells.map((item) => item.raw))
  })

  it('配線: 差分反映と再マージは共通関数を呼び、抑止・strip を手で写さない', () => {
    const board = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
    const slice = (start: string, length: number) => {
      const index = board.indexOf(start)
      expect(index).toBeGreaterThanOrEqual(0)
      return board.slice(index, index + length)
    }
    const templateCellsFn = slice('export function buildTemplateDiffTemplateCells(', 1400)
    expect(templateCellsFn).toContain('buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate: params.effectiveStartDate })')
    for (const copied of ['suppressManagedStudentsInCell(', 'stripTemplateScaffoldTeachers(', 'buildSuppressedManagedOccurrenceKeys(', 'createBoardWeek(']) {
      expect(templateCellsFn).not.toContain(copied)
    }
    const remergeFn = slice('export function remergeBoardWeekWithManagedData(', 1800)
    expect(remergeFn).toContain('buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate })')
    expect(remergeFn).not.toContain('createBoardWeek(')
  })

  // regression-reviewer L-7（2026-09-30）: Q21-11 で生徒を全員外した机と、再マージで全員抑止された管理授業の机は同じ関数で作る
  // （手で写すと講師の割り当て情報の外し方がずれ、保存結果が再マージの不動点でなくなる）。
  it('配線: 全員抑止の机の形は再マージ（suppressManagedStudentsInCell）と Q21-11（filterTemplateDeskStudents）で同じ関数を呼ぶ（L-7）', () => {
    const read = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
    const sliceOf = (source: string, start: string, length: number) => {
      const index = source.indexOf(start)
      expect(index).toBeGreaterThanOrEqual(0)
      return source.slice(index, index + length)
    }
    const suppressFn = sliceOf(read('./ScheduleBoardScreen.tsx'), 'function suppressManagedStudentsInCell(', 1000)
    expect(suppressFn).toContain('return buildFullySuppressedManagedDesk(desk)')
    expect(suppressFn).not.toContain('teacherAssignmentTeacherId: undefined')
    const filterFn = sliceOf(read('./templateDiffApply.ts'), 'function filterTemplateDeskStudents(', 1400)
    expect(filterFn).toContain('buildFullySuppressedManagedDesk(desk)')
    expect(filterFn).not.toContain('teacherAssignmentTeacherId: undefined')
    // 兄弟 1: 丸ごと振替の日の足場講師 strip も机 1 つ分の形を共有し、Q21-11 は再マージと同じ順（抑止 → strip）で当てる。
    expect(filterFn).toContain('stripTemplateScaffoldTeacherDesk(suppressed)')
    const stripFn = sliceOf(read('./ScheduleBoardScreen.tsx'), 'function stripTemplateScaffoldTeachers(', 400)
    expect(stripFn).toContain('cell.desks.map(stripTemplateScaffoldTeacherDesk)')
    expect(stripFn).not.toContain("teacher: ''")
  })

  // L-7 兄弟 2（2026-09-30）: 講師だけの机の置き直し（同名は足さない → 先頭の空き机）は机をまたぐ再マージの計算なので差分反映に写さず、
  // 保存結果の反映日以降へ再マージの重ね合わせそのものを保存と同じ抑止で 1 回当てる。
  // 削除（第 2 版）: 入口の配線は templatePendingDesks.wiring.test.ts（第 2 版の本体 runTemplateDiffApplyV2）で固定。

  // 入口の再マージ当て（上の配線）が無くても、差分反映の本体（純関数）だけで丸ごと振替の日の机が再マージと同じ形になること（二重の守り）。
  // Q35（2026-10-02）: 丸ごと振替の日はテンプレの生徒を置かないので、B は Q21-11（重複）ではなく Q35 で外れる。机の形（抑止 → strip）は同じ。
  it('純関数: 丸ごと振替の日に生徒を全員外した机は、差分反映の本体だけで足場講師も外れる（抑止 → strip の順・L-7 兄弟 1・Q35）', () => {
    const suppressed = [buildTemplateTeacherSuppressionKey(DATE)]
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], entry('sB', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' })] } }))
    const templateCells = buildTemplateDiffTemplateCells({
      weeks: [week], classroomSettings: newSettings(), teachers, students, regularLessons: OLD_ROWS, effectiveStartDate: EFFECTIVE, suppressedRegularLessonOccurrences: suppressed,
    })
    expect(templateCells.find((entry) => entry.applied.id === CELL_ID)?.scaffoldTeachersStripped).toBe(true)
    const result = computeTemplateDiffApply({ wholeDayTransferSettlement: { originDatesByKey: {}, scheduleCountAdjustments: [] }, weeks: [week], templateCells, effectiveStartDate: EFFECTIVE, suppressedRegularLessonOccurrences: suppressed, pendingDesks: {}, createdAt: '2026-09-29T10:00:00.000Z' })
    expect(result.summary.skippedDuplicateStudents).toBe(0)
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(2)
    expect(deskOf(result.nextWeeks, 1)).toMatchObject({ teacher: '', manualTeacher: false })
    expect(deskOf(result.nextWeeks, 1).lesson).toBeUndefined()
    expect(deskOf(result.nextWeeks, 1).teacherAssignmentTeacherId).toBeUndefined()
  })

  it('足場講師 strip の机の形: 授業のある机はそのまま、授業のない机は講師名と割り当て情報を外し、記録・メモは残す（L-7 兄弟 1）', () => {
    const lessonDesk: DeskCell = { id: 'd0', teacher: '田中', teacherAssignmentTeacherId: 't1', lesson: { id: 'managed_r0', studentSlots: [entry('sA'), null] } }
    expect(stripTemplateScaffoldTeacherDesk(lessonDesk)).toBe(lessonDesk)
    const teacherOnly: DeskCell = { id: 'd1', teacher: '鈴木', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't2', memoSlots: ['連絡あり', null] }
    expect(stripTemplateScaffoldTeacherDesk(teacherOnly)).toEqual({ id: 'd1', teacher: '', manualTeacher: false, memoSlots: ['連絡あり', null] })
  })

  it('全員抑止の机の形: 講師名と机の記録は残し、授業と講師の割り当て情報（手置きの印・由来・講習期間 ID・講師 ID）を外す（L-7）', () => {
    const desk: DeskCell = {
      id: 'd1',
      teacher: '鈴木',
      manualTeacher: true,
      teacherAssignmentSource: 'manual',
      teacherAssignmentSessionId: 'session-1',
      teacherAssignmentTeacherId: 't2',
      memoSlots: ['連絡あり', null],
      lesson: { id: 'managed_r1', studentSlots: [entry('sB'), null] },
    }
    expect(buildFullySuppressedManagedDesk(desk)).toEqual({ id: 'd1', teacher: '鈴木', manualTeacher: false, memoSlots: ['連絡あり', null] })
    expect(desk.teacherAssignmentTeacherId).toBe('t2')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q35：丸ごと振替した日はテンプレの生徒を置かず振替を優先（オーナー指示 2026-10-02・確認リスト v1.5.573 tp-22 要改善
// 「生徒を変えたときも丸ごと振替した日は重複とせず、振替を優先として。テンプレの生徒を変えなかったときとテンプレの生徒を変えたときが
//   丸ごと振替先では同じ扱いがいい」）
// ─────────────────────────────────────────────────────────────────────────────

describe('Q35: 丸ごと振替した日（日単位抑止のある日）はテンプレの生徒を置かない', () => {
  const SOURCE_DATE = '2026-10-05'
  // 丸ごと振替（computeWholeDayTransfer）の後の振替先の姿: 旧テンプレの A・B は row-scan の抑止キーで消え、日単位抑止があり、
  // 移送された机ブロック（講師は manual 固定・生徒は振替）が机 0 に居る。机 0 の生徒 2 には別の机のテンプレの生徒 B の振替を手で置く（tp-21/22 の形）。
  const wholeDaySuppressed = [
    buildManagedOccurrenceKey(entry('sA'), DATE, SLOT),
    buildManagedOccurrenceKey(entry('sB'), DATE, SLOT),
    buildTemplateTeacherSuppressionKey(DATE),
  ]
  function transferredWeek() {
    let week = buildWeek(OLD_ROWS)
    week = mutateDesk(week, 0, (desk) => ({
      id: desk.id,
      teacher: '田中',
      manualTeacher: true,
      teacherAssignmentSource: 'manual',
      lesson: { id: `${desk.id}_moved`, studentSlots: [entry('sA', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE }), entry('sB', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE })] },
    }))
    week = mutateDesk(week, 1, (desk) => ({ id: desk.id, teacher: '' }))
    week = mutateDesk(week, 2, (desk) => ({ id: desk.id, teacher: '' }))
    return week
  }
  // 新テンプレ: 机 0 の生徒を A → D（新しい生徒＝抑止キーが無い）に替える。講師は変えない。
  const CHANGED_ROWS = [row('r0', 't1', 'sD', '数'), row('r1', 't2', 'sB', '数'), row('r2', 't3')]

  it('テンプレの生徒を変えても（D）、丸ごと振替した日には D を置かず、振替の机は 1 行のまま（保留にならない）。D の抑止キーを積み、保存 → 再マージの不動点', () => {
    const week = transferredWeek()
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    expect(result.summary.pending).toBe(0)
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(1)
    expect(result.summary.skippedDuplicateStudents).toBe(0)
    expect(Object.keys(result.nextPendingDesks)).toEqual([])
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sA', 'sB'])
    expect(deskOf(result.nextWeeks, 0).lesson?.studentSlots.map((student) => student?.lessonType)).toEqual(['makeup', 'makeup'])
    expect(deskOf(result.nextWeeks, 0).teacher).toBe('田中')
    expect(countLiveInCell(result.nextWeeks, 'sD')).toBe(0)
    // 生徒のいない机に講師が出ない（丸ごと振替の日の足場講師 strip・tp-22）
    expect(deskOf(result.nextWeeks, 1).teacher).toBe('')
    expect(deskOf(result.nextWeeks, 2).teacher).toBe('')
    expect(result.addedSuppressedRegularLessonOccurrences).toEqual([buildManagedOccurrenceKey(entry('sD'), DATE, SLOT)])
    const suppressedAfter = [...wholeDaySuppressed, ...result.addedSuppressedRegularLessonOccurrences]
    const once = remerge(result.nextWeeks, CHANGED_ROWS, suppressedAfter)
    expect(cellOf(once)).toEqual(cellOf(result.nextWeeks))
    expect(countLiveInCell(once, 'sD')).toBe(0)
    // Q35-8（オーナー決定 2026-10-02「希望回数も補正して」）: 置かなかった D は同じ日に授業が残らないので −1 の対象
    expect(result.wholeDayTransferCountAdjustments.map((item) => [item.student.managedStudentId, item.dateKey])).toEqual([['sD', DATE]])
    expect(result.summary.wholeDayTransferCountAdjusted).toBe(1)
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, result.summary)).toContain('丸ごと振替した日はテンプレの生徒を置かず振替を優先1名（希望回数 −1: 1名）')
    expect(buildTemplateDiffSavedMessage(EFFECTIVE, result.summary)).toContain('丸ごと振替した日のためテンプレの生徒を置かず振替を優先した生徒: 1名（希望回数 −1: 1名）')
  })

  // regression-reviewer M-1（2026-10-02・INV-05）: 丸ごと振替の振替先で処分済み（−1 済み・抑止キー A__数__D'__5）の A の時限だけを 5 → 4 限に変えると、
  // 新しいキー A__数__D'__4 は抑止されていないので Q35 が A を外す。ここで −1 すると合計 −2 になる。
  // 2026-10-21（H-A 再改定）: 「別の時限にキーがある」ではなく、その日の授業がもう説明されている（処分の −1 が scheduleCountAdjustments に積まれている）から −1 しない。
  // 旧データで −1 の記録だけ無い形は、同じ時限のキー（条件 (1)）が無い限り −1 される（1 回だけ・次の保存からはキーで精算済み）。
  it('Q35-8: 時限だけ変えたテンプレ（処分の −1 が記録済み）では希望回数を −1 しない（二重計上の防止）', () => {
    // 振替先の姿: A は Phase A の処分で −1 済み（抑止キー A__数__D'__5）で、その日に A は生きていない（移送されたのは B の振替だけ）。
    let week = transferredWeek()
    week = mutateDesk(week, 0, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [entry('sB', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE }), null] } }))
    // 4 限のコマも空にしておく（丸ごと振替は全コマを移す）
    const slot4Cell = `${DATE}_4`
    const week4 = week.map((cell) => (cell.id !== slot4Cell ? cell : { ...cell, desks: cell.desks.map((desk) => ({ id: desk.id, teacher: '' })) }))
    const rowsSlot4 = [row('r0', 't1', 'sA', '数', '', '', 3, 4), row('r1', 't2', 'sB', '数'), row('r2', 't3')]
    const disposed: ScheduleCountAdjustmentEntry[] = [{ studentKey: 'sA', subject: '数', countKind: 'regular', dateKey: DATE, delta: -1 }]
    const result = applyDiff({ week: week4, newRows: rowsSlot4, suppressed: wholeDaySuppressed, scheduleCountAdjustments: disposed })
    expect(countLiveInCell(result.nextWeeks, 'sA')).toBe(0)
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(1)
    expect(result.wholeDayTransferSettled.map((item) => item.student.managedStudentId)).toEqual(['sA'])
    // −1 の記録が無ければ説明が足りないので −1 する（旧データの 1 回だけの補正）。次の保存からは同じ時限のキーで精算済み。
    const withoutRecord = applyDiff({ week: week4, newRows: rowsSlot4, suppressed: wholeDaySuppressed })
    expect(withoutRecord.wholeDayTransferCountAdjustments.map((item) => item.student.managedStudentId)).toEqual(['sA'])
    const resaved = applyDiff({ week: week4, newRows: rowsSlot4, suppressed: [...wholeDaySuppressed, ...withoutRecord.addedSuppressedRegularLessonOccurrences] })
    expect(resaved.summary.wholeDayTransferSkippedStudents).toBe(0)
    expect(result.addedSuppressedRegularLessonOccurrences).toEqual([buildManagedOccurrenceKey(entry('sA'), DATE, 4)])
    expect(result.wholeDayTransferCountAdjustments).toEqual([])
    expect(result.summary.wholeDayTransferCountAdjusted).toBe(0)
  })

  it('Q35-8: 置かなかった生徒が同じ日の別の机に同じ科目で生きている（振替など）なら希望回数は補正しない（「既存を採用」と同じ判定）', () => {
    let week = transferredWeek()
    week = mutateDesk(week, 1, (desk) => ({ id: desk.id, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', lesson: { id: `${desk.id}_hand`, studentSlots: [entry('sD', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE }), null] } }))
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(1)
    expect(result.wholeDayTransferCountAdjustments).toEqual([])
    expect(result.summary.wholeDayTransferCountAdjusted).toBe(0)
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, result.summary)).toContain('（希望回数 −1: 0名）')
  })

  it('テンプレの生徒を変えなかったとき（A・B は抑止で元から居ない）と、変えたとき（D）で、丸ごと振替した日の机の形は同じ', () => {
    const week = transferredWeek()
    const unchanged = applyDiff({ week, newRows: OLD_ROWS, suppressed: wholeDaySuppressed })
    const changed = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    expect(unchanged.summary.wholeDayTransferSkippedStudents).toBe(0)
    expect(unchanged.summary.pending).toBe(0)
    expect(cellOf(changed.nextWeeks)).toEqual(cellOf(unchanged.nextWeeks))
    expect(changed.nextPendingDesks).toEqual(unchanged.nextPendingDesks)
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, unchanged.summary)).not.toContain('丸ごと振替した日')
  })

  it('講師だけを替えた保存（tp-22 の操作）: 丸ごと振替した日の振替の机は 1 行のまま・置かなかった生徒は 0 名・生徒のいない机に講師が出ない', () => {
    const week = transferredWeek()
    const teacherChanged = [row('r0', 't2', 'sA', '数'), row('r1', 't3', 'sB', '数'), row('r2', 't1')]
    const result = applyDiff({ week, newRows: teacherChanged, suppressed: wholeDaySuppressed })
    expect(result.summary.pending).toBe(0)
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(0)
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sA', 'sB'])
    expect(deskOf(result.nextWeeks, 0).teacher).toBe('田中')
    expect(deskOf(result.nextWeeks, 1).teacher).toBe('')
    expect(deskOf(result.nextWeeks, 2).teacher).toBe('')
    const once = remerge(result.nextWeeks, teacherChanged, [...wholeDaySuppressed, ...result.addedSuppressedRegularLessonOccurrences])
    expect(cellOf(once)).toEqual(cellOf(result.nextWeeks))
  })

  it('丸ごと振替していない日（日単位抑止なし）は従来どおり: 変えた生徒 D はテンプレの席に置かれ、ぶつかった振替は保留の下段へ（Q35 は丸ごと振替の日だけ）', () => {
    const week = transferredWeek()
    const normalDaySuppressed = [buildManagedOccurrenceKey(entry('sA'), DATE, SLOT), buildManagedOccurrenceKey(entry('sB'), DATE, SLOT)]
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: normalDaySuppressed })
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(0)
    expect(result.summary.pending).toBe(1)
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sD', 'sB'])
    const pendingKey = buildTemplatePendingDeskKey(CELL_ID, deskOf(result.nextWeeks, 0).id)
    expect(result.nextPendingDesks[pendingKey]?.lower.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sA', null])
  })

  // regression-reviewer 中-1（2026-10-02）: v1.5.573〜575 の差分反映は、丸ごと振替の日にテンプレの生徒を変えると移送された手置きの講師を
  // テンプレの講師（manual でない）に置き換えていた。その机を Q35 で再保存しても講師は残る（再マージも名前を残す＝不動点・INV-01 / INV-02）。
  it('振替の机の講師が manual でない（v1.5.575 までの保存で置き換わった）ままでも、Q35 の保存で講師は残る（保存 → 再マージの不動点）', () => {
    let week = transferredWeek()
    week = mutateDesk(week, 0, (desk) => ({ ...desk, manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentTeacherId: 't1' }))
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    expect(result.summary.pending).toBe(0)
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sA', 'sB'])
    expect(deskOf(result.nextWeeks, 0).teacher).toBe('田中')
    const once = remerge(result.nextWeeks, CHANGED_ROWS, [...wholeDaySuppressed, ...result.addedSuppressedRegularLessonOccurrences])
    expect(cellOf(once)).toEqual(cellOf(result.nextWeeks))
    expect(deskOf(once, 0).teacher).toBe('田中')
  })

  it('v1.5.575 までに作られた保留の机（上段 D・B振／下段 A振・講師はテンプレの講師）を丸ごと振替の日に再保存すると、1 行 [A振, B振] に戻り講師が残る。D は 0 か所・再マージで不変', () => {
    let week = transferredWeek()
    week = mutateDesk(week, 0, (desk) => ({
      ...desk,
      manualTeacher: false,
      teacherAssignmentSource: undefined,
      teacherAssignmentTeacherId: 't1',
      lesson: { id: 'managed_r0_x', note: '管理データ反映', studentSlots: [entry('sD'), entry('sB', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE })] },
    }))
    const pendingKey = buildTemplatePendingDeskKey(CELL_ID, deskOf([week], 0).id)
    const pending: TemplatePendingDeskMap = {
      [pendingKey]: {
        lower: { lesson: { id: `${deskOf([week], 0).id}_moved`, studentSlots: [entry('sA', { lessonType: 'makeup', makeupSourceDate: SOURCE_DATE }), null] } },
        effectiveStartDate: EFFECTIVE,
        createdAt: '2026-10-01T10:00:00.000Z',
      },
    }
    const suppressed = [...wholeDaySuppressed, buildManagedOccurrenceKey(entry('sD'), DATE, SLOT)]
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed, pending })
    expect(result.summary.pending).toBe(0)
    expect(Object.keys(result.nextPendingDesks)).toEqual([])
    expect(liveNames(deskOf(result.nextWeeks, 0))).toEqual(['sA', 'sB'])
    expect(deskOf(result.nextWeeks, 0).teacher).toBe('田中')
    expect(countLiveInCell(result.nextWeeks, 'sD')).toBe(0)
    const once = remerge(result.nextWeeks, CHANGED_ROWS, [...suppressed, ...result.addedSuppressedRegularLessonOccurrences])
    expect(cellOf(once)).toEqual(cellOf(result.nextWeeks))
    expect(countLiveInCell(once, 'sD')).toBe(0)
  })

  it('同じテンプレで 2 回保存しても丸ごと振替の日の机は変わらず、抑止キーも増えない（INV-03）', () => {
    const week = transferredWeek()
    const first = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    const suppressedAfter = [...wholeDaySuppressed, ...first.addedSuppressedRegularLessonOccurrences]
    const second = applyDiff({ week: first.nextWeeks[0], newRows: CHANGED_ROWS, suppressed: suppressedAfter, pending: first.nextPendingDesks })
    expect(cellOf(second.nextWeeks)).toEqual(cellOf(first.nextWeeks))
    expect(second.addedSuppressedRegularLessonOccurrences).toEqual([])
    expect(second.summary.wholeDayTransferSkippedStudents).toBe(0)
  })

  // regression-reviewer 中-2 → オーナー決定 2026-10-02「希望回数も補正して（盤面の回数と同じ思想）」＝上の Q35-8 のテスト 2 件で固定（INV-05）。
  // 中-3 → オーナー決定「振替元の日にも置かないで OK」。振替元の日を後で休日にしたときの自動 origin（抑止キーを見ない）は会計として妥当（Q35-5）。
  it.todo('INV-06: 丸ごと振替 → 振替元の日を後で休日にしたとき、Q35 で置かなかった生徒に自動 origin（振替在庫）が 1 件だけ生まれることを固定する')

  it('丸ごと振替した日の置き換え（印なし・空の机）にも D を置かない（振替元の日＝空のまま残す）', () => {
    const week = mutateDesk(mutateDesk(mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ id: desk.id, teacher: '' })), 1, (desk) => ({ id: desk.id, teacher: '' })), 2, (desk) => ({ id: desk.id, teacher: '' }))
    const result = applyDiff({ week, newRows: CHANGED_ROWS, suppressed: wholeDaySuppressed })
    expect(result.summary.wholeDayTransferSkippedStudents).toBe(1)
    expect(result.summary.replaced).toBe(0)
    expect(cellOf(result.nextWeeks).desks.every((desk) => !desk.lesson && desk.teacher === '')).toBe(true)
    const once = remerge(result.nextWeeks, CHANGED_ROWS, [...wholeDaySuppressed, ...result.addedSuppressedRegularLessonOccurrences])
    expect(cellOf(once)).toEqual(cellOf(result.nextWeeks))
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Q36：同日移動の通常授業（旧テンプレの授業を日の中で動かした写し）とテンプレ（オーナー指示 2026-10-03）
// 「テンプレですでに入っていた生徒を一つ早い時限に移動して、反映したら移動元のコマにも移動先のコマにも両方表示された」（重大バグ）
// 「まだ通常同士なのに保留扱いになっています」
// 開発用教室の実データ（2026-10-03）: 4 限の机に `moved_…`（同日移動・元の時限も 4 限）の通常授業が残ったまま、テンプレで 3 限へ移すと
// 4 限（写し）と 3 限（テンプレ）の両方に出た。旧方式（上書き）では反映日以降が全消去されるので写しは残らなかった。
// ─────────────────────────────────────────────────────────────────────────────

// 削除（第 2 版・docs/spec-template-conflict-v2.md §6）: Q36（写しの検出と反復）は廃止。同じ日の中で動かしたテンプレの授業は出自＝テンプレで置き直す（§1-1 #2）＝下の「第 2 版の規則表」と inv12・inv02 マトリクスで固定。

// ─────────────────────────────────────────────────────────────────────────────
// Q37：休み・振無休の記録は席の空白と同じ扱い（実績データは保持）（オーナー指示 2026-10-03）
// 「生徒 1 欄は通常の操作のときに生徒Aを休み→そこに生徒Bの振替を入力していた形跡なので、上の生徒Aの休みデータは保持したまま
//   下の生徒Bの手入力データを自動採用したい。休みと振無休みは空白と同じような扱い（ただし実績データは保持）」
// ─────────────────────────────────────────────────────────────────────────────

describe('Q37: 休み・振無休の記録だけの席は空席と同じ（記録は残す）', () => {
  const TODAY = new Date('2026-10-01T00:00:00')
  const manualAdjustments: Record<string, ManualMakeupOrigin[]> = { 'sM__数': [{ dateKey: '2026-09-30' }] }
  const balances = (weeks: SlotCell[][], rows: RegularLessonRow[], templatePendingDesks?: TemplatePendingDeskMap) => Object.fromEntries(buildMakeupStockEntries({
    students, teachers, regularLessons: rows, classroomSettings: newSettings(), weeks, manualAdjustments,
    resolveStudentKey: (student) => student.managedStudentId ?? student.name, today: TODAY, templatePendingDesks,
  }).map((item) => [item.key, item.balance]))

  it.each(['absent', 'absent-no-makeup'] as const)('実データの形（%s）: 生徒 1 を休みにした席へ振替 M を置いていた机にテンプレで生徒 2 を入れる → M は生徒 1 の席に 1 行で残り、休みの記録は同じ席に残る（保留にしない・在庫も同じ）', (kind) => {
    // 机 0: 生徒 1 の席 = A の休み記録 ＋ 手で置いた振替 M、生徒 2 の席 = 空。A の通常授業は休みで抑止済み。
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: `${desk.id}_makeup`, studentSlots: [MAKEUP_M(), null] }, statusSlots: [status('sA', kind), null] }))
    // 新テンプレ: 机 0 は A（生徒 1・抑止で置かれない）と B（生徒 2）。
    const newRows = [row('r0', 't1', 'sA', '数', 'sB', '数'), row('r1', 't2'), row('r2', 't3')]
    const suppressed = [buildManagedOccurrenceKey(entry('sA'), DATE, SLOT)]
    const before = balances([week], newRows)
    const result = applyDiff({ week, newRows, suppressed })
    const desk0 = deskOf(result.nextWeeks, 0)
    expect(desk0.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', 'sB'])
    expect(desk0.lesson?.studentSlots[0]?.lessonType).toBe('makeup')
    expect(desk0.statusSlots?.map((item) => (item ? [item.managedStudentId, item.status] : null))).toEqual([['sA', kind], null])
    expect(result.nextPendingDesks).toEqual({})
    expect(result.summary).toMatchObject({ pending: 0, seatMerged: 1 })
    expect(balances(result.nextWeeks, newRows, result.nextPendingDesks)).toEqual(before)
    const once = remerge(result.nextWeeks, newRows, [...suppressed, ...result.addedSuppressedRegularLessonOccurrences])
    expect(byCellId(once)).toEqual(byCellId(result.nextWeeks))
  })

  // 削除（第 2 版）: 記録は動かさない（§4-2 規則 3）。

  it('区分の純関数: 休み・振無休は空白扱い（席を確保しない）、出席は席を確保する、表示専用は会計でない', () => {
    expect(isAbsenceRecordStatus('absent')).toBe(true)
    expect(isAbsenceRecordStatus('absent-no-makeup')).toBe(true)
    expect(isAbsenceRecordStatus('attended')).toBe(false)
    expect(isAbsenceRecordStatus('moved')).toBe(false)
    expect(isSeatReservingStatus('attended')).toBe(true)
    expect(isSeatReservingStatus('absent')).toBe(false)
    expect(isSeatReservingStatus('absent-no-makeup')).toBe(false)
    expect(isSeatReservingStatus('moved')).toBe(false)
    expect(isSeatReservingStatus('holiday')).toBe(false)
  })

  function MAKEUP_M() {
    return entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30', makeupSourceLabel: '9/30(水) 5限' })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Q36 の INV 監査（regression-reviewer 2026-10-03・commit df3db9a）で見つかった回帰の固定
// ─────────────────────────────────────────────────────────────────────────────

// 削除（第 2 版・docs/spec-template-conflict-v2.md §6）: Q36 の H-1/H-2 は廃止。在庫から元の日付に置いた振替は出自＝手入力で守る（下の「第 2 版の規則表」§2-4 × INV-06 の行）。

// ─────────────────────────────────────────────────────────────────────────────
// Q38：手動追加の通常授業は、同じコマの別の机にテンプレが同じ生徒×科目を置くならテンプレを自動採用（オーナー指示 2026-10-13）
// ─────────────────────────────────────────────────────────────────────────────
//
// 開発用教室の実例（2026-10-13・10/15(木) 4 限）: 机 3 に手で足した通常授業（国）が、新テンプレで机 3 の席 1 に別の生徒・机 13 に同じ生徒（国）が置かれると、
// 席がぶつかった机 3 側が下段（緑）に残り、机 13 の上段と合わせて同じコマに 2 か所に出ていた（Q21-11 は 1 行の机しか見ない）。
// オーナー回答: 「手動追加の中身がテンプレと同じ場合はテンプレを自動採用。中身が違う場合は重複表示のまま」「対象は通常授業だけ」「科目が違えば緑のまま」。

// 削除（第 2 版・docs/spec-template-conflict-v2.md §6）: Q38（自動採用）は廃止（決定 3 と逆）。手動追加の通常授業は手入力が勝つ（§2-2）。

// ─────────────────────────────────────────────────────────────────────────────
// Q39：テンプレで変えたコマだけ突き合わせる（オーナー案 2026-10-14・Issue #75）
// ─────────────────────────────────────────────────────────────────────────────

// 削除（第 2 版・docs/spec-template-conflict-v2.md §6）: Q39（変えたコマだけ）は廃止。毎回全コマを当て直す（2-9 は下の「第 2 版の規則表」で固定）。

// ============================================================================
// 第 2 版の規則表（docs/spec-template-conflict-v2.md §2・§4・受け入れ条件 2-1〜2-10・2026-11-05 オーナー確定）
//   当てる順: 休み（§2-4）→ 生徒の一意（§2-2）→ 講師の一意（§2-3）→ 席（§2-1）。出自の印（placementOrigin.ts）と盤面の状態だけで決める。
//   どの行も「保存 → 再マージ（フラグ ON の規則つき）→ 同じテンプレの再保存」で形が変わらない（2-7）を一緒に見る。
// ============================================================================
describe('第 2 版の規則表（§2-1 席・§2-2 生徒の一意・§2-3 講師の一意・§2-4 休み・§4-2 会計）', () => {
  const remergeOn = (weeks: SlotCell[][], rows: RegularLessonRow[], suppressed: string[], pendingDesks: TemplatePendingDeskMap) => remergeBoardWeeksWithManagedData(weeks, {
    classroomSettings: newSettings(), teachers, students, regularLessons: rows, suppressedRegularLessonOccurrences: suppressed, todayKey: TODAY_KEY, templateOriginRules: { pendingDesks },
  })
  function saveStable(week: SlotCell[], newRows: RegularLessonRow[], options: { suppressed?: string[]; pending?: TemplatePendingDeskMap; previousRows?: RegularLessonRow[] } = {}) {
    const saved = applyDiff({ week, newRows, suppressed: options.suppressed, pending: options.pending, previousRows: options.previousRows })
    const removed = new Set(saved.removedSuppressedRegularLessonOccurrences)
    const suppressed = [...(options.suppressed ?? []).filter((key) => !removed.has(key)), ...saved.addedSuppressedRegularLessonOccurrences]
    // 2-7: 保存の結果は再マージの不動点・同じテンプレの再保存でも変わらない
    const remerged = remergeOn(saved.nextWeeks, newRows, suppressed, saved.nextPendingDesks)
    expect(cellOf(remerged)).toEqual(cellOf(saved.nextWeeks))
    const again = applyDiff({ week: saved.nextWeeks[0], newRows, suppressed, pending: saved.nextPendingDesks, previousRows: options.previousRows ? newRows : undefined })
    expect(cellOf(again.nextWeeks)).toEqual(cellOf(saved.nextWeeks))
    expect(again.nextPendingDesks).toEqual(saved.nextPendingDesks)
    return saved
  }
  const lowerOf = (saved: ReturnType<typeof applyDiff>, index: number) => saved.nextPendingDesks[buildTemplatePendingDeskKey(CELL_ID, deskOf(saved.nextWeeks, index).id)]?.lower
  const seats = (desk: DeskCell) => (desk.lesson?.studentSlots ?? [null, null]).map((student) => (student ? `${student.managedStudentId}:${student.lessonType}` : null))
  const MAKEUP_M = entry('sM', { lessonType: 'makeup', makeupSourceDate: '2026-09-30', makeupSourceLabel: '2026/9/30(水) 5限' })

  // ── §2-1 席の表
  it('§2-1 行 1・2（2-2）: テンプレ由来の席は新テンプレで置き直され、新テンプレに無ければ空く。2 行にならない', () => {
    const saved = saveStable(buildWeek(OLD_ROWS), [row('r0', 't1', 'sC', '数'), row('r1', 't2')])
    expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sC:regular', null])
    expect(deskOf(saved.nextWeeks, 1).lesson).toBeUndefined()
    expect(saved.nextPendingDesks).toEqual({})
  })

  it('§2-1 行 3（2-1）: 手入力の生徒がいる席にテンプレが生徒を置く → その席は 2 行（上＝テンプレ／下＝手入力）。もう一方の席は 1 行のまま', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [MAKEUP_M, null] } }))
    const saved = saveStable(week, [row('r0', 't1', 'sC', '数'), row('r1', 't2', 'sB', '数')])
    expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sC:regular', null])
    expect(lowerOf(saved, 0)?.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', null])
    expect(saved.summary.pending).toBe(1)
  })

  it('§2-1 行 4: 手入力の生徒・メモの席にテンプレが置かない → 手入力のまま 1 行（テンプレの生徒は空いた席だけ）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], MAKEUP_M] }, memoSlots: [null, null] }))
    const saved = saveStable(week, [row('r0', 't1', 'sC', '数'), row('r1', 't2', 'sB', '数')])
    expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sC:regular', 'sM:makeup'])
    expect(saved.nextPendingDesks).toEqual({})
  })

  it('§2-1 メモ: メモの席にテンプレが生徒を置く → 2 行（下＝メモ）。メモの席にテンプレが置かなければ 1 行', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 1, (desk) => ({ ...desk, memoSlots: ['持ち物', '連絡'] }))
    const saved = saveStable(week, [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')])
    expect(seats(deskOf(saved.nextWeeks, 1))).toEqual(['sB:regular', null])
    expect(deskOf(saved.nextWeeks, 1).memoSlots).toEqual([null, '連絡'])
    expect(lowerOf(saved, 1)?.memoSlots).toEqual(['持ち物', null])
  })

  it('§2-1 行 5（§9-10）: 別の生徒の休みの記録だけの席 → テンプレの生徒を置き、記録はそのまま残る（2 行にしない）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sD', 'absent'), null] }))
    const saved = saveStable(week, [row('r0', 't1', 'sC', '数'), row('r1', 't2', 'sB', '数')])
    expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sC:regular', null])
    expect(deskOf(saved.nextWeeks, 0).statusSlots?.map((item) => item?.managedStudentId ?? null)).toEqual(['sD', null])
    expect(saved.nextPendingDesks).toEqual({})
  })

  it('§2-1 末尾（決定 6・2-5 の後半）: テンプレ机が講師だけ（生徒なし）なら、手入力の生徒は 1 行のまま残る（講師はテンプレの講師）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [MAKEUP_M, null] } }))
    const saved = saveStable(week, [row('r0', 't3'), row('r1', 't2', 'sB', '数')])
    expect(deskOf(saved.nextWeeks, 0).teacher).toBe('佐藤')
    expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sM:makeup', null])
    expect(saved.nextPendingDesks).toEqual({})
  })

  it('2-9: 手入力のある席は反映の前後で変わらない（テンプレを変えていないコマも毎回当て直すが、手入力は動かさない）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [MAKEUP_M, null] }, memoSlots: [null, 'メモ'] }))
    const saved = saveStable(week, OLD_ROWS)
    expect(seats(deskOf(saved.nextWeeks, 2))).toEqual(['sM:makeup', null])
    expect(deskOf(saved.nextWeeks, 2).memoSlots).toEqual([null, 'メモ'])
    expect(deskOf(saved.nextWeeks, 2).lesson?.studentSlots[0]).toEqual(MAKEUP_M)
  })

  it('2-10（§9-11）: テンプレ授業の科目を手で変えた授業（印＝手入力）は残る。テンプレがその席に別の生徒を置けば 2 行・同じ生徒なら手入力が勝つ（§2-2）', () => {
    const edited = (desk: DeskCell): DeskCell => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [{ ...desk.lesson!.studentSlots[0]!, subject: '英', origin: 'manual' }, null] } })
    const replaced = saveStable(mutateDesk(buildWeek(OLD_ROWS), 0, edited), [row('r0', 't1', 'sC', '数'), row('r1', 't2', 'sB', '数')])
    expect(seats(deskOf(replaced.nextWeeks, 0))).toEqual(['sC:regular', null])
    expect(lowerOf(replaced, 0)?.lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 'sA', subject: '英', origin: 'manual' })
    const same = saveStable(mutateDesk(buildWeek(OLD_ROWS), 0, edited), OLD_ROWS)
    expect(deskOf(same.nextWeeks, 0).lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 'sA', subject: '英', origin: 'manual' })
    expect(countLiveInCell(same.nextWeeks, 'sA')).toBe(1)
    expect(same.manualFirstSkipped.map((item) => item.student.subject)).toEqual(['数'])
  })

  // ── §2-2 生徒の一意（詳細は inv12 マトリクス）
  it('§2-2（2-3）: 同じコマに手入力の A（振替）が居れば、テンプレの A はどの机にも置かず（予定数に数えない＝盤面の状態から導く・−1 は積まない）・確認の画面に名前', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [entry('sA', { lessonType: 'makeup', makeupSourceDate: '2026-09-30' }), null] } }))
    const saved = saveStable(week, OLD_ROWS)
    expect(liveNames(deskOf(saved.nextWeeks, 0))).toEqual([])
    expect(countLiveInCell(saved.nextWeeks, 'sA')).toBe(1)
    expect(saved.wholeDayTransferCountAdjustments).toEqual([])
    expect(collectManualFirstBlockedLessons({ weeks: saved.nextWeeks, pendingDesks: saved.nextPendingDesks, expected: [{ studentId: 'sA', subject: '数', dateKey: DATE, slotNumber: SLOT }] })).toHaveLength(1)
    // INV-06 の保存則の監査は、積んだ −1 が無くても状態から導いた遮断で説明できる（無言の消失にならない）
    expect(auditTemplateLessonAccounting({ weeks: saved.nextWeeks, regularLessons: OLD_ROWS, students, classroomSettings: newSettings(), scheduleCountAdjustments: [], manualMakeupAdjustments: {}, templatePendingDesks: saved.nextPendingDesks, fromDate: DATE, toDate: DATE })).toEqual([])
    expect(buildTemplateDiffConfirmMessage(EFFECTIVE, saved.summary, { studentNotes: saved.studentNotes })).toContain('手入力の同じ生徒が先にあるため、テンプレのこの授業は置きません')
  })

  // ── §2-4 休み
  it('§2-4（2-4）: 同じ生徒の休み・振無休・出席・移) の記録があるコマに、テンプレはその生徒を置かない（記録が勝つ・抑止キーが無くても）', () => {
    for (const statusKind of ['absent', 'absent-no-makeup', 'attended', 'moved'] as const) {
      const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, statusSlots: [status('sA', statusKind), null] }))
      const saved = saveStable(week, OLD_ROWS)
      expect(countLiveInCell(saved.nextWeeks, 'sA'), statusKind).toBe(0)
      // 記録は手入力の生徒ではないので −1 しない（実績は記録に残る・§4-2 規則 3）
      expect(saved.wholeDayTransferCountAdjustments, statusKind).toEqual([])
    }
  })

  it('§2-4 × INV-06（旧 Q36 H-1 の形）: 在庫から元の日付に置いた振替（regular＋makeupSourceDate がその日）は出自＝手入力。写しとして外れず、休みのキーも外れない', () => {
    const returned = entry('sA', { makeupSourceDate: DATE, makeupSourceLabel: '2026/10/7(水) 5限' })
    let week = buildWeek([row('r0', 't1', 'sA', '数', '', '', 3, 5), row('r1', 't2', 'sB', '数')])
    week = mutateDesk(week, 0, (desk) => ({ ...desk, lesson: undefined, statusSlots: [status('sA', 'absent'), null] }))
    week = mutateDesk(week, 1, (desk) => ({ ...desk, teacher: '鈴木', lesson: { id: 'returned', studentSlots: [returned, null] } }), `${DATE}_3`)
    const absenceKey = buildManagedOccurrenceKey(returned, DATE, 5)
    const saved = applyDiff({ week, newRows: [row('r0', 't1', 'sA', '数', '', '', 3, 4), row('r1', 't2', 'sB', '数')], suppressed: [absenceKey] })
    expect(saved.removedSuppressedRegularLessonOccurrences).toEqual([])
    expect(liveNames(deskOf(saved.nextWeeks, 1, `${DATE}_3`))).toEqual(['sA'])
    expect(saved.summary.sameDayMoveCopiesReverted).toBe(0)
  })

  // §9-16（オーナー決定 2026-11-05）: 休みの記録が勝つのはそのコマだけ。同じ日の別の時限にテンプレがその生徒を置くのは止めない。
  it('§9-16: 同じ日の別の時限（4 限）にある A の休みの記録は、5 限のテンプレの A を止めない（記録はそのコマだけ）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, statusSlots: [status('sA', 'absent'), null] }), `${DATE}_4`)
    const saved = saveStable(week, OLD_ROWS)
    expect(liveNames(deskOf(saved.nextWeeks, 0))).toEqual(['sA'])
    expect(deskOf(saved.nextWeeks, 2, `${DATE}_4`).statusSlots?.[0]?.status).toBe('absent')
  })

  // §9-17（オーナー決定 2026-11-05）: 別の日へ動かして元の日へ戻した授業は手入力のまま（テンプレの授業には戻らない・青字・反映で残る）。
  it('§9-17: テンプレの A を別の日へ動かして元の日へ戻すと手入力のまま。テンプレ保存でもその席に残り、テンプレの A は置かない（§2-2）', () => {
    const template = { ...deskOf([buildWeek(OLD_ROWS)], 0).lesson!.studentSlots[0]!, origin: 'template' as const }
    const away = prepareStudentForMove(template, DATE, SLOT, '2026-10-08')
    const back = prepareStudentForMove(away, '2026-10-08', SLOT, DATE)
    expect(resolveStudentOrigin(back)).toBe('manual')
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: undefined }))
    const placed = mutateDesk(week, 2, (desk) => ({ ...desk, lesson: { id: 'back', studentSlots: [back, null] } }))
    const saved = saveStable(placed, OLD_ROWS)
    expect(liveNames(deskOf(saved.nextWeeks, 2))).toEqual(['sA'])
    expect(liveNames(deskOf(saved.nextWeeks, 0))).toEqual([])
    expect(countLiveInCell(saved.nextWeeks, 'sA')).toBe(1)
  })

  // ── §2-3 講師の一意（詳細は inv01・inv02 手置き講師マトリクス）
  it('§2-3 表: 空・テンプレ由来 → テンプレの講師／手置き Y × X → 講師欄 2 行／手置き Y × なし → Y／削除記録 X × X → 置かない', () => {
    const manualY = { teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual' as const, teacherAssignmentTeacherId: 't3' }
    // 佐藤がテンプレの別の机（机 2）にも居ると §9-15（机 0 は佐藤のまま）になるので、ここでは佐藤の居ないテンプレで見る。
    const ROWS_NO_SATO = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')]
    const overlap = saveStable(mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, ...manualY })), ROWS_NO_SATO)
    expect(deskOf(overlap.nextWeeks, 0).teacher).toBe('田中')
    expect(lowerOf(overlap, 0)?.teacher).toMatchObject({ teacher: '佐藤', manualTeacher: true })
    expect(liveNames(deskOf(overlap.nextWeeks, 0))).toEqual(['sA'])
    const keep = saveStable(mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, teacher: '高木', manualTeacher: true, teacherAssignmentSource: 'manual' })), [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')])
    expect([deskOf(keep.nextWeeks, 2).teacher, deskOf(keep.nextWeeks, 2).manualTeacher]).toEqual(['高木', true])
    const tomb = saveStable(mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, teacher: '', manualTeacher: true, teacherAssignmentSource: 'deleted', teacherAssignmentTeacherId: '田中' })), OLD_ROWS)
    expect(deskOf(tomb.nextWeeks, 0)).toMatchObject({ teacher: '', teacherAssignmentSource: 'deleted' })
    expect(liveNames(deskOf(tomb.nextWeeks, 0))).toEqual(['sA'])
  })

  // 2026-11-10 オーナー決定・§9-1 改定（regression-reviewer M-1）: 保存前の行を渡さない＝並べ直しを通らない差分反映単体の保険（合流できないとき＝手置きが勝つ）。
  // 本番の保存では手置きの佐藤の机（授業の手がかり無し）はテンプレの佐藤の机へ合流する（inv02-manual-teacher-pending.matrix の「本番経路」・inv02-manual-edit-persistence.matrix の「合流」）。
  it('【差分反映単体の保険（並べ直しを通らない・合流できないとき＝手置きが勝つ）】§2-3（2-6・§9-1）: 手置き講師 佐藤の机 2 があるコマでテンプレが机 0 に佐藤＋A → 机 0 に佐藤を置かない（A は置く・講師欄は空）。同じ講師は 2 机に出ない', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3' }))
    const saved = saveStable(week, [row('r0', 't3', 'sA', '数'), row('r1', 't2', 'sB', '数')])
    expect(deskOf(saved.nextWeeks, 0).teacher).toBe('')
    expect(liveNames(deskOf(saved.nextWeeks, 0))).toEqual(['sA'])
    expect(cellOf(saved.nextWeeks).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    expect(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere').map((note) => note.detail)).toEqual(['3'])
    // 講師欄が本当に空の机は今の文のまま（2026-11-11 オーナー決定「文を事実に合わせる」の対照）。
    expect(buildTemplateDiffStudentNoteLines(saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere'))[1])
      .toBe('・10/7 5限 講師 佐藤: 同じコマの机 3 に手で置いた同じ講師が先にあるため、テンプレのこの机には置きません（テンプレの生徒は置き、講師欄は空のままです）。')
  })

  // 2026-11-11 オーナー決定「文を事実に合わせる」: テンプレの佐藤の机（机 1）に別の講師 高木を手で置き、佐藤を同じコマの別の机（机 3）に手で置いた形。
  // 机 1 の講師欄は高木のまま（動きは今のまま）なので、確認画面の文は「講師欄は空のままです」ではなく「手で置いた講師 高木 のままです」。
  it('【差分反映単体の保険】§2-3: テンプレの佐藤の机に手で置いた講師 高木が居て、佐藤は別の机に手で置いた → 机は高木のまま・確認画面の文は「講師欄は手で置いた講師 高木 のままです」（種類と件数は変えない）', () => {
    const week = mutateDesk(
      mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, teacher: '高木', manualTeacher: true, teacherAssignmentSource: 'manual' })),
      2, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3' }),
    )
    const saved = saveStable(week, [row('r0', 't3', 'sA', '数'), row('r1', 't2', 'sB', '数')])
    expect([deskOf(saved.nextWeeks, 0).teacher, deskOf(saved.nextWeeks, 0).manualTeacher]).toEqual(['高木', true])
    expect(liveNames(deskOf(saved.nextWeeks, 0))).toEqual(['sA'])
    expect(cellOf(saved.nextWeeks).desks.filter((desk) => desk.teacher === '佐藤')).toHaveLength(1)
    const elsewhere = saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')
    expect(elsewhere.map((note) => [note.studentName, note.detail])).toEqual([['佐藤', '3']])
    expect(buildTemplateDiffStudentNoteLines(elsewhere)[1])
      .toBe('・10/7 5限 講師 佐藤: 同じコマの机 3 に手で置いた同じ講師が先にあるため、テンプレのこの机には置きません（テンプレの生徒は置き、講師欄は手で置いた講師 高木 のままです）。')
  })

  // 同じ決定の兄弟（2026-11-11）: 保存前の行を渡す本番の保存（並べ直しを通る）・§9-25 のあとの形（鈴木の机に代わりの高木を手で置き、鈴木を空の机 4 に手で置いた）。
  it('§9-25 のあとの形（本番の保存・並べ直しを通る）: 鈴木の机 2 は高木のまま・鈴木は空いていた机 3・確認画面の文は「講師欄は手で置いた講師 高木 のままです」', () => {
    const ROWS_TWO = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')]
    const week = mutateDesk(
      mutateDesk(buildWeek(ROWS_TWO), 1, (desk) => ({ ...desk, teacher: '高木', manualTeacher: true, teacherAssignmentSource: 'manual' })),
      2, (desk) => ({ ...desk, teacher: '鈴木', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't2' }),
    )
    const saved = saveStable(week, ROWS_TWO, { previousRows: ROWS_TWO })
    expect(cellOf(saved.nextWeeks).desks.map((desk) => desk.teacher)).toEqual(['田中', '高木', '鈴木'])
    expect(liveNames(deskOf(saved.nextWeeks, 1))).toEqual(['sB'])
    expect(saved.nextPendingDesks).toEqual({})
    const elsewhere = saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')
    expect(elsewhere.map((note) => [note.studentName, note.detail])).toEqual([['鈴木', '3']])
    expect(buildTemplateDiffStudentNoteLines(elsewhere)[1]).toContain('（テンプレの生徒は置き、講師欄は手で置いた講師 高木 のままです）。')
  })

  // 同じ決定の兄弟（2026-11-11）: 講師欄 2 行の机（下の行＝手で置いた高木）。テンプレの鈴木は別の机に手で置いた鈴木が先にあるので置かず、高木が 1 行で講師欄に残る。
  it('講師欄 2 行の机（下の行に手で置いた高木）: テンプレの鈴木を置かず高木が 1 行で残る → 文は「講師欄は手で置いた講師 高木 のままです」', () => {
    const ROWS_TWO = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数')]
    const base = mutateDesk(buildWeek(ROWS_TWO), 2, (desk) => ({ ...desk, teacher: '鈴木', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't2' }))
    const pending: TemplatePendingDeskMap = {
      [buildTemplatePendingDeskKey(CELL_ID, deskOf([base], 1).id)]: { lower: { teacher: { teacher: '高木', manualTeacher: true, teacherAssignmentSource: 'manual' } }, effectiveStartDate: EFFECTIVE, createdAt: '2026-09-28T10:00:00.000Z' },
    }
    const saved = applyDiff({ week: base, newRows: ROWS_TWO, pending })
    expect([deskOf(saved.nextWeeks, 1).teacher, deskOf(saved.nextWeeks, 1).manualTeacher]).toEqual(['高木', true])
    expect(lowerOf(saved, 1)?.teacher).toBeUndefined()
    const elsewhere = saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')
    expect(elsewhere.map((note) => [note.studentName, note.detail])).toEqual([['鈴木', '3']])
    expect(buildTemplateDiffStudentNoteLines(elsewhere)[1]).toContain('講師欄は手で置いた講師 高木 のままです')
  })

  // 同じ決定の兄弟（2026-11-11）: 机の講師が埋め草「講師未割当」（講師ではない）なら講師欄は空＝今の文のまま。
  it('机の講師が埋め草（手置きの印つき）の机: テンプレの佐藤を置かず講師欄は空 → 文は今のまま「講師欄は空のままです」', () => {
    const week = mutateDesk(
      mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, teacher: DESK_TEACHER_PLACEHOLDER_LABELS[0], manualTeacher: true, teacherAssignmentSource: 'manual' })),
      2, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', teacherAssignmentTeacherId: 't3' }),
    )
    const saved = applyDiff({ week, newRows: [row('r0', 't3', 'sA', '数'), row('r1', 't2', 'sB', '数')] })
    expect(formatDeskTeacherLabel(deskOf(saved.nextWeeks, 0).teacher)).toBe('')
    const elsewhere = saved.studentNotes.filter((note) => note.kind === 'teacher-elsewhere')
    expect(elsewhere.map((note) => [note.studentName, note.detail])).toEqual([['佐藤', '3']])
    expect(buildTemplateDiffStudentNoteLines(elsewhere)[1]).toContain('講師欄は空のままです')
  })

  // ── §4-2 会計の 3 規則（解決操作は今のメニューのまま・templatePendingResolution.test.ts／inv06 マトリクスで在庫まで固定）
  it('§4-2 規則 3: 記録（出席・休み・振無休・移)）は保存でも動かさない（下段へ入れない・捨てない）', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 0, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [MAKEUP_M, null] }, statusSlots: [null, status('sD', 'attended')] }))
    const saved = saveStable(week, [row('r0', 't1', 'sC', '数', 'sB', '数'), row('r1', 't2')])
    expect(deskOf(saved.nextWeeks, 0).statusSlots?.map((item) => item?.status ?? null)).toEqual([null, 'attended'])
    expect(lowerOf(saved, 0)?.statusSlots).toBeUndefined()
  })

  // ── §9-22 案 A（オーナー決定 2026-11-06・確認リスト v2-1）: コマ表の並び替えはテンプレ由来の机も動かす（その週だけ）。次のテンプレ保存の直前に
  //    並び替えた週を「テンプレの並び」へ戻してから机番号で突き合わせる（restoreTemplateDeskOrder）。テンプレを変えずに保存しても 2 行・講師の入れ替わり・
  //    手入力の分散が起きない（INV-02）。
  describe('§9-22 案 A: 並び替えた週はテンプレ保存の直前にテンプレの並びへ戻る', () => {
    const SPECIAL_D = entry('sD', { lessonType: 'special' })
    // 机 3（佐藤・テンプレは講師だけ）に手入力の振替 sM と講習 sD
    const withManualOnSato = () => mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [MAKEUP_M, SPECIAL_D] } }))
    const packWeek = (week: SlotCell[]) => week.map((cell) => (cell.id === CELL_ID ? { ...cell, desks: packSortCellDesks(cell, { skipStatusSlotPack: true }) } : cell))
    const teachersOf = (weeks: SlotCell[][]) => cellOf(weeks).desks.map((desk) => desk.teacher)

    it('(a) 詰めて並び替え → テンプレを変えず保存: 田中・鈴木はテンプレの机番号へ戻り、佐藤の机に sM・sD が揃ったまま（2 行にならない・講師は佐藤）', () => {
      const sorted = packWeek(withManualOnSato())
      // 並び替えで佐藤の机（手入力 2 人）が机 1 へ動いた（＝テンプレの机番号と盤面の机がずれた週）
      expect(cellOf([sorted]).desks[0].teacher).toBe('佐藤')
      const saved = saveStable(sorted, OLD_ROWS, { previousRows: OLD_ROWS })
      expect(saved.nextPendingDesks).toEqual({})
      expect(saved.manualFirstSkipped).toEqual([])
      expect(teachersOf(saved.nextWeeks)).toEqual(['田中', '鈴木', '佐藤'])
      expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sA:regular', null])
      expect(seats(deskOf(saved.nextWeeks, 1))).toEqual(['sB:regular', null])
      expect(seats(deskOf(saved.nextWeeks, 2))).toEqual(['sM:makeup', 'sD:special'])
      // 並び替えずに保存したときと同じ形
      const unsorted = saveStable(withManualOnSato(), OLD_ROWS, { previousRows: OLD_ROWS })
      expect(cellOf(saved.nextWeeks).desks.map(seats)).toEqual(cellOf(unsorted.nextWeeks).desks.map(seats))
    })

    it('(b) テンプレが全部の机を使う（空いた番号が無い）: 手入力だけの机は残りの番号に入り、§2-1 で 2 行（並び替えずに保存したときと同じ）', () => {
      const rows = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数'), row('r2', 't3', 'sC', '数')]
      // 机 3 は手で置いた講師 佐藤と手入力 2 人（テンプレの sC はこの週の盤面に居ない）
      const build = () => mutateDesk(buildWeek(rows), 2, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', lesson: { id: 'hand', studentSlots: [MAKEUP_M, SPECIAL_D] } }))
      const sorted = packWeek(build())
      expect(cellOf([sorted]).desks[0].lesson?.id).toBe('hand')
      const saved = saveStable(sorted, rows, { previousRows: rows })
      const unsorted = saveStable(build(), rows, { previousRows: rows })
      expect(cellOf(saved.nextWeeks).desks.map(seats)).toEqual(cellOf(unsorted.nextWeeks).desks.map(seats))
      expect(seats(deskOf(saved.nextWeeks, 2))).toEqual(['sC:regular', 'sD:special'])
      expect(lowerOf(saved, 2)?.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', null])
      expect(Object.keys(saved.nextPendingDesks)).toHaveLength(1)
    })

    it('(c) テンプレの生徒＋手入力の振替が同じ机（混在）を並び替え → 保存でその机はテンプレの番号へ戻り、振替は同じ机に残って 2 行にならない', () => {
      const build = () => mutateDesk(buildWeek(OLD_ROWS), 1, (desk) => ({ ...desk, lesson: { ...desk.lesson!, studentSlots: [desk.lesson!.studentSlots[0], MAKEUP_M] } }))
      const sorted = packWeek(build())
      expect(cellOf([sorted]).desks[0].teacher).toBe('鈴木')
      const saved = saveStable(sorted, OLD_ROWS, { previousRows: OLD_ROWS })
      expect(saved.nextPendingDesks).toEqual({})
      expect(teachersOf(saved.nextWeeks)).toEqual(['田中', '鈴木', '佐藤'])
      expect(seats(deskOf(saved.nextWeeks, 1))).toEqual(['sB:regular', 'sM:makeup'])
      expect(seats(deskOf(saved.nextWeeks, 0))).toEqual(['sA:regular', null])
    })

    it('(d) 並び替えていない週は、戻しを通しても保存の結果が今までと同じ（基準の行を渡しても渡さなくても同じ）', () => {
      const withPrevious = saveStable(withManualOnSato(), OLD_ROWS, { previousRows: OLD_ROWS })
      const withoutPrevious = saveStable(withManualOnSato(), OLD_ROWS)
      expect(cellOf(withPrevious.nextWeeks)).toEqual(cellOf(withoutPrevious.nextWeeks))
      expect(withPrevious.nextPendingDesks).toEqual(withoutPrevious.nextPendingDesks)
    })

    it('(e) 同席番で並び替え（seatSortCells）でも (a) と同じく戻る', () => {
      const base0 = withManualOnSato()
      // 同じ日の別のコマに佐藤を机 1 で置き、同席番の並び替えで 5 限の佐藤の机も机 1 へ寄せる
      const otherCellId = `${DATE}_4`
      const week = mutateDesk(base0, 0, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual' }), otherCellId)
      const sortedWeek = seatSortCells(week, { skipStatusSlotPack: true })
      expect(cellOf([sortedWeek]).desks[0].teacher).toBe('佐藤')
      const saved = saveStable(sortedWeek, OLD_ROWS, { previousRows: OLD_ROWS })
      expect(saved.nextPendingDesks).toEqual({})
      expect(saved.manualFirstSkipped).toEqual([])
      expect(teachersOf(saved.nextWeeks)).toEqual(['田中', '鈴木', '佐藤'])
      expect(seats(deskOf(saved.nextWeeks, 2))).toEqual(['sM:makeup', 'sD:special'])
    })

    it('(f) INV-02・旧 Q31: 保留（2 行）の机を固定して並び替え → テンプレを変えず保存しても、保留の机の ID・位置・上段・下段・保留の数が変わらない', () => {
      const rows = [row('r0', 't1', 'sA', '数'), row('r1', 't2', 'sB', '数'), row('r2', 't3', 'sC', '数')]
      const build = () => mutateDesk(buildWeek(rows), 2, (desk) => ({ ...desk, teacher: '佐藤', manualTeacher: true, teacherAssignmentSource: 'manual', lesson: { id: 'hand', studentSlots: [MAKEUP_M, SPECIAL_D] } }))
      // 1 回目の保存で机 3 が保留（上段 sC・下段 sM）になる
      const first = saveStable(build(), rows, { previousRows: rows })
      const pendingKey = Object.keys(first.nextPendingDesks)[0]
      expect(Object.keys(first.nextPendingDesks)).toHaveLength(1)
      const pendingDesk = deskOf(first.nextWeeks, 2)
      expect(pendingKey).toBe(buildTemplatePendingDeskKey(CELL_ID, pendingDesk.id))
      // 動く机（机 1 を空にして末尾へ送られる形）を用意して、保留の机だけ固定して並び替える
      const emptied = mutateDesk(first.nextWeeks[0], 0, (desk) => ({ ...desk, lesson: undefined, teacher: '' }))
      const sortedWeek = emptied.map((cell) => (cell.id === CELL_ID ? { ...cell, desks: packSortCellDesks(cell, { skipStatusSlotPack: true, lockedDeskIds: new Set([pendingDesk.id]) }) } : cell))
      expect(cellOf([sortedWeek]).desks[2].id).toBe(pendingDesk.id)
      const saved = saveStable(sortedWeek, rows, { previousRows: rows, pending: first.nextPendingDesks })
      expect(Object.keys(saved.nextPendingDesks)).toEqual([pendingKey])
      expect(deskOf(saved.nextWeeks, 2).id).toBe(pendingDesk.id)
      expect(seats(deskOf(saved.nextWeeks, 2))).toEqual(seats(pendingDesk))
      expect(saved.nextPendingDesks[pendingKey].lower).toEqual(first.nextPendingDesks[pendingKey].lower)
      expect(lowerOf(saved, 2)?.lesson?.studentSlots.map((student) => student?.managedStudentId ?? null)).toEqual(['sM', null])
    })

    it('(g) INV-10: 反映日より前のセルを並び替えておいても、保存でそのセルは参照ごと・中身とも変わらない（反映日以降のセルは戻る）', () => {
      const BEFORE_ID = '2026-10-06_5'
      const build = () => {
        let week = withManualOnSato()
        week = mutateDesk(week, 2, (desk) => ({ ...desk, lesson: { id: 'hand-before', studentSlots: [MAKEUP_M, SPECIAL_D] } }), BEFORE_ID)
        return week
      }
      const sorted = build().map((cell) => (cell.id === CELL_ID || cell.id === BEFORE_ID ? { ...cell, desks: packSortCellDesks(cell, { skipStatusSlotPack: true }) } : cell))
      const beforeCell = sorted.find((cell) => cell.id === BEFORE_ID)!
      const beforeSnapshot = JSON.parse(JSON.stringify(beforeCell))
      expect(beforeCell.desks[0].lesson?.id).toBe('hand-before')
      const saved = applyDiff({ week: sorted, newRows: OLD_ROWS, previousRows: OLD_ROWS })
      const after = saved.nextWeeks[0].find((cell) => cell.id === BEFORE_ID)!
      expect(after).toBe(beforeCell)
      expect(after).toEqual(beforeSnapshot)
      expect(teachersOf(saved.nextWeeks)).toEqual(['田中', '鈴木', '佐藤'])
    })
  })

  it('抑止キーは新しく積まない（§6）: 丸ごと振替の日以外の保存は addedSuppressedRegularLessonOccurrences が空', () => {
    const week = mutateDesk(buildWeek(OLD_ROWS), 2, (desk) => ({ ...desk, lesson: { id: 'hand', studentSlots: [entry('sA', { manualAdded: true }), null] } }))
    const saved = saveStable(week, OLD_ROWS)
    expect(saved.addedSuppressedRegularLessonOccurrences).toEqual([])
  })
})

describe('§9-22 案 A × 段 4: 付け替えた日（WHOLE_DAY_PAIR__）の D\' を並び替えて保存しても、並び替えなしと同じ机の並び・在庫不変', () => {
  it('D\' の机を反転して並び替え → テンプレを変えず保存 = 並び替えなしで保存した結果と同じ席・講師・残数', () => {
    const board = wd.remerge(wd.buildBoard(), wd.ROWS, [])
    const paired = wd.pairOf(board)
    if (paired.status !== 'transferred') throw new Error(paired.message)
    const suppressed = paired.nextSuppressedRegularLessonOccurrences
    expect(suppressed).toEqual([buildWholeDayTransferPairKey(wd.D, wd.D2)])
    const sortedWeeks = paired.nextWeeks.map((week) => week.map((cell) => (
      cell.dateKey === wd.D2 && cell.slotNumber === wd.SLOT ? { ...cell, desks: [...cell.desks].reverse().map((desk, index) => ({ ...desk, id: `${cell.id}_desk_${index + 1}` })) } : cell
    )))
    expect(wd.cellAt(sortedWeeks, wd.D2).desks.map((desk) => desk.teacher)).not.toEqual(wd.cellAt(paired.nextWeeks, wd.D2).desks.map((desk) => desk.teacher))
    const plain = wd.save(paired.nextWeeks, wd.ROWS, suppressed)
    const viaSort = wd.save(sortedWeeks, wd.ROWS, suppressed)
    const shape = (weeks: SlotCell[][]) => wd.cellAt(weeks, wd.D2).desks.map((desk) => ({ teacher: desk.teacher, seats: (desk.lesson?.studentSlots ?? []).map((student) => student?.managedStudentId ?? null) }))
    expect(shape(viaSort.nextWeeks)).toEqual(shape(plain.nextWeeks))
    expect(wd.seatIds(viaSort.nextWeeks, wd.D2)).toEqual(wd.seatIds(plain.nextWeeks, wd.D2))
    expect(wd.recordIds(viaSort.nextWeeks, wd.D)).toEqual(wd.recordIds(plain.nextWeeks, wd.D))
    expect(wd.balances(viaSort.nextWeeks, wd.ROWS)).toEqual(wd.balances(plain.nextWeeks, wd.ROWS))
    expect(wd.balances(plain.nextWeeks, wd.ROWS)).toEqual(wd.balances(paired.nextWeeks, wd.ROWS))
    expect(viaSort.addedSuppressedRegularLessonOccurrences).toEqual([])
  })
})
