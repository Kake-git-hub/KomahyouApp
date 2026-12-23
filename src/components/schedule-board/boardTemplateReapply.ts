// コマ表のテンプレ再反映の計算。テンプレの保存(差分反映)の本体(computeTemplateDiffApplyForBoard / runTemplateDiffApplyV2)・
// 盤面を開いたときの初期の週(createInitialBoardSnapshot)・授業の並びの復元(restoreTemplateDeskOrderForDiff)・
// 保留の机の解消(computePendingDeskResolution)を置く。
// 再マージの本体 remergeBoardWeeksWithManagedData / mergeManagedWeek は、丸ごと振替・退塾も使うので boardManagedWeek.ts にある。
// boardFoundation.ts と boardManagedWeek.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import { getStudentDisplayName, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import { getJstTodayDateKey } from '../../utils/jstDate'
import { isRegularLessonParticipantActiveOnDate, type RegularLessonRow } from '../basic-data/regularLessonModel'
import type { RegularLessonTemplate } from '../regular-template/regularLessonTemplate'
import { normalizeGroupClassEntryMap } from './groupClass'
import { buildMakeupStockKey, collectMakeupOriginDatesByKey, isClosedDate, normalizeMakeupOriginMapKeys, parseOriginSlotNumberFromLabel } from './makeupStock'
import { defaultWeekIndex, getWeekStart, shiftDate } from './mockData'
import type { DeskCell, DeskLesson, SlotCell, StudentEntry, SubjectLabel } from './types'
import { joinResultNotes } from './boardResultMessages'
import { alignTeacherIdentityWithRemerge, buildFullySuppressedManagedDesk, resolveTemplateLessonSubjectVariants, isSameTemplateStudent, studentHasManualMark, collectEditedFromRegularOccurrenceKeys, describeWholeDayTransferStockReason, formatTemplateDiffMonthDay, type TemplateDiffStudentNote, computePendingDeskCollapse, computeTemplateDiffApply, detachTemplateLessonWithoutTemplateStudents, isTemplateManagedLesson, resolveAdoptExistingCountAdjustments, resolveAdoptExistingWithdrawSeats, resolveDiscardedLowerSameDayMoveCountAdjustments, studentSubjectKey, buildTeacherAliasResolver, type TeacherAliasResolver, type TemplateDiffTemplateCell } from './templateDiffApply'
import { appendTemplateTransferMakeupOrigin, buildWholeDayTransferHandledKey, collectOrphanedMakeups, collectOrphanedMakeupSuppressionKeys, collectReplacedTransferSeats, extendTemplateDiffSlotFilterWithCells, planSlotChangeTransferFollow, planWholeDayTransferPlacements, removeOrphanedMakeups, removeMovedSourceRecordsForWithdrawnMakeups } from './templateTransferFollow'
import { resolveTemplateSchoolYear, type TemplateDiffSlotFilter } from './templateDefinitionDiff'
import {
  clearTemplatePendingLowerSeatForAdopt,
  collectLiveStudentsElsewhereInCell,
  computePendingTeacherChoice,
  describeTemplatePendingCollapseFailure,
  findTemplatePendingDeskEntry,
  hasTemplatePendingLowerContent,
  isTemplatePendingTeacherOnly,
  removeTemplatePendingLowerMemo,
  removeTemplatePendingLowerStudents,
  settleTemplatePendingDesk,
  settleTemplatePendingDesksAfterCommit,
  splitTemplatePendingLowerSeat,
  TEMPLATE_PENDING_MESSAGES,
  withTemplatePendingTeacherChoice,
} from './templatePendingResolution'
import { restoreTemplateDeskOrderWithMoves, type TemplateDeskTeacherLeftMove } from './templateDeskOrderRestore'
import { stampPlacementOrigins } from './placementOrigin'
import { resolveSameDayMoveSourceSlot } from './templateConflictRules'
import { buildTemplateTeacherRestPredicate } from './teacherRest'
import { buildTemplatePendingDesksPayload, collectTemplatePendingDeskIdsInCell, normalizeTemplatePendingDeskMap, parseTemplatePendingDeskKey, type TemplatePendingDesk, type TemplatePendingDeskMap, type TemplatePendingLower, isTemplateFollowDisplacedOrigin } from './templatePendingDesks'
import { buildWholeDayPairTargetRecordLookup, settleWholeDayPairBlockedRecords } from './wholeDayTransferPair'
import type { ClassroomSettings } from '../../App'
import type { ManualLectureStockOrigin, PersistedBoardState, ScheduleCountAdjustmentEntry } from '../../types/appState'
import { buildCombinedRegularLessonsFromHistory } from '../../utils/scheduleHtml'
import {
  type MakeupOriginMap,
  type LectureStockCountMap,
  normalizeWeeksDeskCount,
  cloneOriginMap,
  cloneManualLectureStockOrigins,
  normalizeFallbackMakeupStudentKeys,
  appendMakeupOrigin,
  type HolidayStockLedgers,
  reconcileHolidayDeskStockReturns,
  appendSuppressedRegularLessonOccurrences,
  cloneScheduleCountAdjustments,
  resolveDeletedStudentCountAccounting,
  resolveOriginalRegularDate,
  resolveSuppressedRegularLessonOccurrenceKeys,
  prepareStudentForMove,
  formatStockOriginLabel,
  resolveStockComparableStudentKey,
  findDuplicateStudentInCellByKey,
  buildMovedSourceStatusEntry,
  buildStudentEntryFromStatus,
  buildManagedOccurrenceKey,
  collectTemplateTeacherSuppressedDates,
  buildCellDateSlotKey,
} from './boardFoundation'
import {
  remergeBoardWeeksWithManagedData,
  buildWholeDayPairTargetBlockResolver,
  buildTemplateDiffTemplateCells,
  settleTemplateDiffWeekWithRemerge,
  createBoardWeek,
} from './boardManagedWeek'

// spec-template-behavior Q16: 通常授業テンプレ履歴(世代交代の世代)は最新3件まで保管する。
export const REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT = 3

export function filterTemplateOverwriteHolidayDates(holidayDates: string[], effectiveStartDate: string) {
  return holidayDates.filter((dateKey) => dateKey < effectiveStartDate)
}

function buildInitialSetupLectureStockKey(studentKey: string, subject: string, sessionId?: string) {
  return sessionId ? `${studentKey}__${subject}__${sessionId}` : `${studentKey}__${subject}`
}

function buildInitialSetupMakeupOriginKey(stockId: string, index: number) {
  return `__initial_setup__${stockId}_${index + 1}`
}

function buildInitialSetupMakeupAdjustmentsFromSettings(classroomSettings: ClassroomSettings) {
  return (classroomSettings.initialSetupMakeupStocks ?? []).reduce<MakeupOriginMap>((accumulator, row) => {
    const count = Math.max(0, Math.trunc(Number(row.count) || 0))
    if (!row.studentId || !row.subject || count <= 0) return accumulator
    const key = buildMakeupStockKey(row.studentId, row.subject)
    const dateKey = row.originDateKey?.trim() || buildInitialSetupMakeupOriginKey(row.id, 0)
    accumulator[key] = Array.from({ length: count }, (_, index) => ({
      dateKey: row.originDateKey?.trim() ? dateKey : buildInitialSetupMakeupOriginKey(row.id, index),
      slotNumber: row.originSlotNumber ?? undefined,
      reasonLabel: '初期設定',
    }))
    return accumulator
  }, {})
}

function buildInitialSetupLectureStockCountsFromSettings(classroomSettings: ClassroomSettings) {
  return (classroomSettings.initialSetupLectureStocks ?? []).reduce<LectureStockCountMap>((accumulator, row) => {
    const count = Math.max(0, Math.trunc(Number(row.count) || 0))
    if (!row.studentId || !row.subject || !row.sessionId || count <= 0) return accumulator
    accumulator[buildInitialSetupLectureStockKey(row.studentId, row.subject, row.sessionId)] = count
    return accumulator
  }, {})
}

function buildInitialSetupLectureStockOriginsFromSettings(classroomSettings: ClassroomSettings, students: StudentRow[]) {
  const studentNameById = new Map(students.map((student) => [student.id, getStudentDisplayName(student)]))
  return (classroomSettings.initialSetupLectureStocks ?? []).reduce<Record<string, ManualLectureStockOrigin[]>>((accumulator, row) => {
    const count = Math.max(0, Math.trunc(Number(row.count) || 0))
    if (!row.studentId || !row.subject || !row.sessionId || count <= 0) return accumulator
    const key = buildInitialSetupLectureStockKey(row.studentId, row.subject, row.sessionId)
    accumulator[key] = Array.from({ length: count }, () => ({
      displayName: studentNameById.get(row.studentId) ?? row.studentId,
      sessionId: row.sessionId,
    }))
    return accumulator
  }, {})
}

function buildInitialSetupFallbackLectureStudentsFromSettings(classroomSettings: ClassroomSettings, students: StudentRow[]) {
  const studentNameById = new Map(students.map((student) => [student.id, getStudentDisplayName(student)]))
  return (classroomSettings.initialSetupLectureStocks ?? []).reduce<Record<string, { displayName: string; subject?: string }>>((accumulator, row) => {
    const count = Math.max(0, Math.trunc(Number(row.count) || 0))
    if (!row.studentId || !row.subject || !row.sessionId || count <= 0) return accumulator
    const key = buildInitialSetupLectureStockKey(row.studentId, row.subject, row.sessionId)
    accumulator[key] = {
      displayName: studentNameById.get(row.studentId) ?? row.studentId,
      subject: row.subject,
    }
    return accumulator
  }, {})
}

function createInitialBoardWeeks(
  classroomSettings: ClassroomSettings,
  teachers: TeacherRow[],
  students: StudentRow[],
  regularLessons: RegularLessonRow[],
) {
  const currentWeekStart = getWeekStart(new Date())
  const previousWeekStart = shiftDate(currentWeekStart, -7)
  const nextWeekStart = shiftDate(currentWeekStart, 7)
  return normalizeWeeksDeskCount([
    createBoardWeek(previousWeekStart, { classroomSettings, teachers, students, regularLessons }),
    createBoardWeek(currentWeekStart, { classroomSettings, teachers, students, regularLessons }),
    createBoardWeek(nextWeekStart, { classroomSettings, teachers, students, regularLessons }),
  ], classroomSettings.deskCount)
}

/**
 * 再反映の effect が setWeeks に渡す関数更新(2026-11-09・自動処理の操作痕跡・INV-02 / INV-03)。
 * effect の本体で今の盤面(baseWeeks)から作った再反映の結果(remergedWeeks)を痕跡の比較に使い、関数更新に来た盤面が baseWeeks のままなら
 * その結果をそのまま返す(再反映を 2 回計算しない)。待ちの更新があって盤面が違えば、今までどおりその盤面から作り直す
 * (関数更新で最新の weeks に当てる 3746fda3 の意味を変えない)。★ここで記録しない(StrictMode は関数更新を 2 回呼ぶ)。
 */
export function buildRemergeWeeksUpdater(baseWeeks: SlotCell[][], remergedWeeks: SlotCell[][], remerge: (weeks: SlotCell[][]) => SlotCell[][]): (currentWeeks: SlotCell[][]) => SlotCell[][] {
  return (currentWeeks) => (currentWeeks === baseWeeks ? remergedWeeks : remerge(currentWeeks))
}

/** 再反映の痕跡を残すかの判定用: 前回記録した入力と同じ(参照が全部同じ)なら同じ再反映(StrictMode の effect の二重実行)。 */
export function isSameRemergeTraceInputs(previous: readonly unknown[] | null, next: readonly unknown[]): boolean {
  if (!previous || previous.length !== next.length) return false
  return previous.every((value, index) => Object.is(value, next[index]))
}

/** Q40: テンプレの生徒（必ず管理生徒）の在庫台帳の鍵。保存が origin を積む鍵（Q40-2-4）。根拠 (b) の鍵は collectOrphanedMakeups が同じ形（管理生徒 ID__科目）で引く。 */
export function resolveTemplateTransferStockKey(student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'manualAdded'>) {
  return buildMakeupStockKey(student.managedStudentId ?? student.name, student.subject)
}

/** 名簿の「登録名」と「表示名」の両方から管理生徒を引く対応表（盤面の managedStudentByAnyName と Q40 の鍵解決が同じ表を使う＝判定を 2 か所に分けない）。 */
export function buildManagedStudentByAnyNameMap(students: StudentRow[]) {
  const entries = students.flatMap((student) => {
    const displayName = getStudentDisplayName(student)
    return [[student.name, student], [displayName, student]] as Array<[string, StudentRow]>
  })
  return new Map(entries)
}

/** Q40: 在庫の正本（collectMakeupOriginDatesByKey）へ渡す生徒の鍵解決。盤面の resolveBoardStudentStockId と同じ順（管理生徒 ID → 名簿の登録名・表示名 → name:）。 */
function buildTemplateTransferStockIdResolver(students: StudentRow[]) {
  const byAnyName = buildManagedStudentByAnyNameMap(students)
  return (student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'manualAdded'>) => {
    const managedId = student.managedStudentId ?? byAnyName.get(student.name)?.id
    if (managedId) return managedId
    return student.manualAdded ? `manual:name:${student.name}` : `name:${student.name}`
  }
}

/** Q40: 在庫の正本に渡す「今日」。保存は createdAt（ISO）を持つので同じ時刻で引く（試し実行の '' は現在時刻）。 */
function resolveTemplateDiffToday(createdAt: string) {
  const parsed = createdAt ? new Date(createdAt) : new Date()
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

// テンプレ差分反映の入口（保存本体と保存前の確認文の件数＝試し実行の両方がこれを呼ぶ・Q32-1）。
// classroomSettings には**保存後の**教室設定（新テンプレ・反映日・休日は消さない）を渡す。
export function computeTemplateDiffApplyForBoard(input: {
  weeks: SlotCell[][]
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  effectiveStartDate: string
  suppressedRegularLessonOccurrences: string[]
  templatePendingDesks: TemplatePendingDeskMap
  createdAt: string
  /** Q39: テンプレで変えたコマだけ突き合わせる絞り込み（無ければ全コマ）。本体と保存直後の再マージの重ね合わせの両方に効く。 */
  slotFilter?: TemplateDiffSlotFilter | null
  /** Q40: 在庫台帳（在庫由来の振替を根拠ありと見る・Q40-2 が積んだ origin の取り下げ）。読むだけ（保存が台帳を書く）。省略不可（省略できると根拠 (b) と取り下げが黙って無効になる・監査 L-C）。 */
  manualMakeupAdjustments: MakeupOriginMap
  /** Q40: 抑止した origin（在庫の正本と同じ入力で有効な origin を引くため）。省略時は無し。 */
  suppressedMakeupOrigins?: MakeupOriginMap
  /** Q40-3（2026-10-21）: 希望回数の補正。精算済み判定が「その日の −1 の純減」を説明に数える。読むだけ。省略不可。 */
  scheduleCountAdjustments: readonly ScheduleCountAdjustmentEntry[]
  /**
   * 決定記録 46（2026-10-26・Q40-9）: 保存前のテンプレの行。テンプレで時限を変えた生徒の、丸ごと振替で移送済みの振替を新しい時限へ動かすために使う。
   * 盤面の保存は必ず渡す（配線テスト templateSlotChangeFollow.wiring で固定）。省略すると時限の追従だけが起きない（＝v1.5.642 までと同じ）。
   */
  previousRegularLessons?: readonly RegularLessonRow[] | null
  /**
   * 2026-11-10（緑が丘の報告・INV-02）: 保存**前**の教室設定のテンプレ履歴（regularLessonTemplateHistory）とテンプレ適用前の通常授業（preTemplateRegularLessons）。
   * previousRegularLessons と合わせて「その日付に効いていた保存前のテンプレの行」を作る（resolveTemplateDiffPreviousRows・§9-22 案 A の並びの戻しの基準と
   * 時限の追従の比較相手）。保存済みのテンプレが反映日より後に効く未来版だと、保存前の行だけではその日に効いていない版と比べてしまう。
   * 盤面の保存は必ず渡す（配線テスト templateDiffPreviousRows.wiring で固定）。省略すると保存前の行を全日付に当てる（＝v1.5.714 までと同じ）。
   */
  previousRegularLessonTemplateHistory?: readonly RegularLessonTemplate[] | null
  previousPreTemplateRegularLessons?: readonly RegularLessonRow[] | null
}) {
  // Q40-3（2026-10-21 H-A）: 精算済み判定の材料。在庫の正本は保存前の盤面・台帳で 1 回だけ引く（この保存で置く振替はまだ無い）。
  const wholeDayTransferSettlement = {
    originDatesByKey: collectMakeupOriginDatesByKey({
      students: input.students, regularLessons: input.regularLessons, classroomSettings: input.classroomSettings, weeks: input.weeks,
      manualAdjustments: input.manualMakeupAdjustments, suppressedOrigins: input.suppressedMakeupOrigins ?? {}, resolveStudentKey: buildTemplateTransferStockIdResolver(input.students),
      today: resolveTemplateDiffToday(input.createdAt), includeAbsentMakeupOrigins: true, templatePendingDesks: input.templatePendingDesks,
      wholeDayPairKeys: input.suppressedRegularLessonOccurrences,
    }),
    scheduleCountAdjustments: input.scheduleCountAdjustments,
  }
  // 第 2 版（docs/spec-template-conflict-v2.md §6 Q39）: 「変えたコマだけ」の絞り込みは使わない（毎回、反映日以降の全コマを当て直す）。
  // 確認の画面の範囲の選択（applyScope）は残るが、結果は同じになる（2-9: 手入力のある席は反映前後で変わらない）。
  // 2026-11-10（緑が丘の報告・INV-02）: 保存前のテンプレの行を「その日付に効いていた版」で引けるようにする（並びの戻しの基準・時限の追従の比較相手が共有）。
  const previousTemplateRows = resolveTemplateDiffPreviousRows(input)
  const params = { ...input, wholeDayTransferSettlement, slotFilter: null as TemplateDiffSlotFilter | null, previousTemplateRows }
  // 旧 Q36（同日移動の写しの反復）は廃止（§6）。同じ日の中で手で動かしたテンプレの授業は出自＝テンプレ（§1-1 #2）なので、
  // 差分反映がテンプレの位置へ置き直す（runTemplateDiffApplyV2 が移動の抑止キーを外して管理セルを作る）。
  const run = runTemplateDiffApplyV2(params)
  // Q40（Issue #75 段 2・オーナー確定 2026-10-14）: テンプレの生徒の増減を丸ごと振替・休日の振替に追従させる。
  //   1. 根拠を失った振替（外した生徒）を机から外し、振替元の移動元記録も消す（在庫台帳は触らない）。
  //   2. 丸ごと振替した日（振替元）に足した生徒を、振替先の同じ時限・同じ机番号の空いた席へ振替として置く。置けなければ未消化
  //      （振替元が休日なら自動発生・休日でなければ台帳へ 1 件＝INV-06 の唯一の例外）。どちらも Q35-8 の −1 から外す。
  //   触ったセルは保存直後の再マージの重ね合わせにも渡す（空いた席にテンプレの授業が戻るなら保存の時点で戻す＝不動点）。
  //   根拠 (b) は在庫の正本 collectMakeupOriginDatesByKey を**取り下げ後の台帳・保存後の盤面（上段＋保留の下段）・同じ抑止**で呼んで引く（判定を在庫と分けない・監査 H-A/M-A）。
  const orphaned = collectOrphanedMakeups({
    weeks: run.diff.nextWeeks, templateCells: run.templateCells, regularLessons: params.regularLessons, manualMakeupAdjustments: params.manualMakeupAdjustments,
    resolveLedgerOriginDates: (ledgerAfterRemovals) => collectMakeupOriginDatesByKey({
      students: params.students, regularLessons: params.regularLessons, classroomSettings: params.classroomSettings, weeks: run.diff.nextWeeks,
      manualAdjustments: ledgerAfterRemovals, suppressedOrigins: params.suppressedMakeupOrigins ?? {}, resolveStudentKey: buildTemplateTransferStockIdResolver(params.students),
      today: resolveTemplateDiffToday(params.createdAt), includeAbsentMakeupOrigins: true, templatePendingDesks: run.diff.nextPendingDesks,
      wholeDayPairKeys: params.suppressedRegularLessonOccurrences,
    }),
    effectiveStartDate: params.effectiveStartDate, slotFilter: params.slotFilter,
    // 決定記録 48（regression-reviewer M-2）: 下段の振替（Q40-2 の満席で置いたもの）も根拠を失えば外す。
    pendingDesks: run.diff.nextPendingDesks,
  })
  const removal = removeOrphanedMakeups(run.diff.nextWeeks, orphaned.removals, run.diff.nextPendingDesks)
  // 2026-10-27（tp-51 の兄弟監査）: 外した振替の振替元の日の生徒×科目の抑止キーも取り除く（残すと、同じ生徒×科目をその曜日へ戻す保存〔科目の往復・外す→戻す〕で
  // 授業が置かれず・未消化にもならず消える）。外すキーは新テンプレがその日に持たない生徒×科目のものなので、この保存の盤面には効かない。
  const releasedOrphanSuppressed = new Set(collectOrphanedMakeupSuppressionKeys(orphaned.removals, run.suppressed))
  // 決定記録 48（2026-10-25・(b)-1）: 満席の生徒は未消化へ逃がさず、同じ机番号の机の下段（保留・緑）へ振替として置く（follow.nextPendingDesks を保存の保留マップにする）。
  // tp-51（2026-10-27 オーナー報告「同じコマ内で科目を変えると、丸ごと振替した日のコマでその生徒がいなくなる」）: 科目変更は「外す＋足す」。外した旧科目の振替の机・席と
  // 元の日の旧科目の記録の机・席を、足す新科目の置き場の第一候補にする（テンプレの机番号は盤面の机の並びとずれうる＝別の講師の机へ入っていた）。外す前の盤面から引く。
  const replacedSeats = collectReplacedTransferSeats(run.diff.nextWeeks, orphaned.removals)
  // 2026-11-01（Q40-2 の満席は「上段＝テンプレの振替／下段＝手入力」になったので）: Q40-1 が上段の振替を外して上段の席が空いた保留の机は、
  // 盤面の確定と同じ Q28（settleTemplatePendingDesksAfterCommit・触ったコマだけ）で 1 行へ戻す（戻さないと下段の手入力の生徒が空席の下に残り続ける）。
  const settledAfterRemoval = settleTemplatePendingDesksAfterCommit({ previousWeeks: run.diff.nextWeeks, previousTemplatePendingDesks: run.diff.nextPendingDesks, weeks: removal.weeks, templatePendingDesks: removal.nextPendingDesks })
  for (const key of settledAfterRemoval.collapsedKeys) { const parsed = parseTemplatePendingDeskKey(key); if (parsed) removal.touchedCellIds.add(parsed.cellId) }
  const follow = planWholeDayTransferPlacements({ weeks: settledAfterRemoval.nextWeeks, skipped: run.diff.wholeDayTransferSkipped, pendingDesks: settledAfterRemoval.nextTemplatePendingDesks, classroomSettings: params.classroomSettings, effectiveStartDate: params.effectiveStartDate, settled: new Set(run.diff.wholeDayTransferSettled), prepareStudentForMove, buildMovedSourceStatusEntry, createdAt: params.createdAt, replacedSeats })
  // 決定記録 46（2026-10-26・Q40-9）: 時限を変えた生徒の、丸ごと振替で移送済みの振替（＝新しい時限の分を精算済みにしている授業）を新しい時限へ動かす。
  // 振替元の移動元記録も新しい時限の机へ移す。満席なら同じ机番号の下段（保留・緑）。在庫中立。
  const slotFollow = planSlotChangeTransferFollow({
    weeks: follow.weeks, pendingDesks: follow.nextPendingDesks, previousRegularLessons: previousTemplateRows?.rows ?? null, regularLessons: params.regularLessons,
    // 2026-11-10（兄弟監査・INV-02）: 振替元の日ごとに、その日付に効いていた保存前のテンプレの行と比べる（履歴を合成した行は同じ年度・同じ ID が日付違いで並ぶ）。
    resolvePreviousRegularLessonsOnDate: previousTemplateRows ? (dateKey) => selectTemplateDiffPreviousRowsOnDate(previousTemplateRows, dateKey) : undefined,
    settled: run.diff.wholeDayTransferSettled, templateCells: run.templateCells, effectiveStartDate: params.effectiveStartDate, createdAt: params.createdAt,
    formatOriginLabel: formatStockOriginLabel, buildMovedSourceStatusEntry, studentFromStatus: buildStudentEntryFromStatus,
    // M-1（regression-reviewer 2026-10-26）: 丸ごと振替の両日（日単位の足場講師の抑止）だけを 1 対 1 の写像として扱う（1 コマの別日 D&D を動かさない＝INV-02）。
    wholeDayTransferDates: collectTemplateTeacherSuppressedDates(params.suppressedRegularLessonOccurrences),
    resolveSchoolYear: resolveTemplateSchoolYear,
  })
  const slotFollowedKeys = new Set(slotFollow.moves.map((move) => `${studentSubjectKey(move.student)}__${move.sourceDateKey}__${move.newSlotNumber}`))
  // 2026-10-25（Q40-2 休日設定した振替元）: 休日の日の「置かなかった生徒」は Q35-8 の −1 を積まない（従来どおり休日の自動発生〔テンプレ行×休日〕に任せる。
  // 置けたときは置いた振替がその自動発生を消化する＝在庫中立）。置いた／未消化にした生徒は従来どおり −1 から外す。
  const wholeDayTransferCountAdjustments = run.diff.wholeDayTransferCountAdjustments.filter((target) => !follow.handledKeys.has(buildWholeDayTransferHandledKey(target.student, target.dateKey)) && !isClosedDate(target.dateKey, params.classroomSettings))
  // 2026-10-21: 確認の画面に出す「生徒ごとの理由」（名前つき）。件数だけでは「誰がなぜ置かれないか」が追えない（テスト教室 tp-48/tp-56）。
  const noteName = (student: StudentEntry) => student.name
  const slotNumberByCellId = new Map(params.weeks.flat().map((cell) => [cell.id, cell.slotNumber] as const))
  const studentNotes: TemplateDiffStudentNote[] = [
    // §2-2（生徒の一意・手入力が勝つ）: 同じコマに手入力の同じ生徒が居るため置かなかったテンプレの生徒（名前つき）。
    ...run.diff.manualFirstSkipped.map((item): TemplateDiffStudentNote => ({ kind: 'manual-first', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.dateKey, slotNumber: item.slotNumber })),
    // §9-14: 下段だけの手入力の生徒をテンプレの席へ上げた行。
    ...run.diff.lowerPromotionNotes,
    ...follow.placed.map((item): TemplateDiffStudentNote => ({ kind: 'transfer-placed', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber, detail: `${formatTemplateDiffMonthDay(item.targetDateKey)}${item.fallbackDesk ? '・同じ机が使えないので別の机' : ''}${item.teacherless ? '・講師のいない机なので講師を付けてください' : ''}` })),
    ...follow.pendingPlaced.map((item): TemplateDiffStudentNote => ({ kind: 'transfer-pending', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber, detail: `${formatTemplateDiffMonthDay(item.targetDateKey)}${item.fallbackDesk ? '・同じ机の下段が埋まっているので次の机' : ''}`, ...(item.shape === 'displaced' && item.displacedStudent ? { displacedName: noteName(item.displacedStudent) } : {}) })),
    ...follow.stocked.map((item): TemplateDiffStudentNote => ({ kind: 'transfer-stocked', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber, detail: describeWholeDayTransferStockReason(item.reason) })),
    // 時限の追従で動かした生徒は「精算済み」ではなく「新しい時限へ移す」の行で出す（決定記録 46）。
    ...follow.settled.filter((item) => !slotFollowedKeys.has(`${studentSubjectKey(item.student)}__${item.sourceDateKey}__${item.sourceSlotNumber}`)).map((item): TemplateDiffStudentNote => ({ kind: 'transfer-settled', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber })),
    ...slotFollow.moves.map((move): TemplateDiffStudentNote => ({ kind: move.placement === 'pending' ? 'slot-follow-pending' : 'slot-followed', studentName: noteName(move.student), subject: move.student.subject, dateKey: move.sourceDateKey, slotNumber: move.newSlotNumber, detail: `${move.oldSlotNumber}限 → ${move.newSlotNumber}限・振替先 ${formatTemplateDiffMonthDay(move.targetDateKey)}${move.placement === 'upper' && move.fallbackDesk ? '・同じ机が使えないので別の机' : ''}${move.teacherless ? '・講師のいない机なので講師を付けてください' : ''}`, ...(move.displacedStudent ? { displacedName: noteName(move.displacedStudent) } : {}) })),
    ...wholeDayTransferCountAdjustments.map((item): TemplateDiffStudentNote => ({ kind: 'transfer-count-adjusted', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.dateKey, slotNumber: null })),
    ...orphaned.removals.map((item): TemplateDiffStudentNote => ({ kind: 'orphan-removed', studentName: noteName(item.student), subject: item.student.subject, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber, detail: `振替先 ${formatTemplateDiffMonthDay(item.targetDateKey)}` })),
    // Q41（2026-10-21）: 手置き講師の扱い（重ねて保留／テンプレの講師に替わる）。
    ...run.diff.teacherNotes.map((item): TemplateDiffStudentNote => ({ kind: item.kind, studentName: item.teacherName, subject: '', dateKey: item.dateKey, slotNumber: item.slotNumber, detail: item.templateTeacher, ...(item.keptStudentNames && item.keptStudentNames.length > 0 ? { keptStudentNames: [...item.keptStudentNames] } : {}), ...(item.templateTeacherOnly ? { templateTeacherOnly: true } : {}), ...(item.deskTeacherName ? { deskTeacherName: item.deskTeacherName } : {}) })),
    // 2026-11-10（「手入力は講師について行く」・spec §2-1）: 講師が新しいテンプレのそのコマにいない机の手入力の生徒（名前つき）。テンプレが使わない机へ移した（teacher-left-moved）か、
    // 空いた机が無く残った机（別の講師の机になりうる）へ入った（teacher-left-no-desk・必ず出す・regression-reviewer M-2）。末尾に並べる（L-2）。
    ...run.teacherLeftMoves.flatMap((move) => move.manualStudents.map((student): TemplateDiffStudentNote => ({
      kind: move.kind === 'no-desk' ? 'teacher-left-no-desk' : 'teacher-left-moved', studentName: noteName(student), subject: student.subject, dateKey: move.dateKey, slotNumber: move.slotNumber, detail: String(move.toDeskIndex + 1),
      formerTeacherName: move.formerTeacherName, ...(move.movedTeacherName ? { movedTeacherName: move.movedTeacherName } : {}), ...(move.deskTeacherName ? { deskTeacherName: move.deskTeacherName } : {}),
    }))),
  ]
  // 追従で触ったセルは再マージの重ね合わせにだけ足す（Q36 の次の反復の絞り込みは入口のまま＝反復ごとに範囲が広がらない・regression-reviewer M-1）。
  const settleSlotFilter = extendTemplateDiffSlotFilterWithCells(params.slotFilter, new Set([...removal.touchedCellIds, ...follow.touchedCellIds, ...slotFollow.touchedCellIds]))
  const settledSuppressed = [...run.suppressed.filter((key) => !releasedOrphanSuppressed.has(key)), ...run.diff.addedSuppressedRegularLessonOccurrences]
  // 保存結果を再マージの不動点にする（regression-reviewer L-7 兄弟 2・INV-02 / INV-03）。差分反映はテンプレを机の位置どおりに置くが、
  // 再マージ（mergeManagedWeek）は講師だけの管理机を「同じコマに同じ講師名が居れば足さない → 先頭の空き机へ置き直す」ので、講師名が重なる
  // 講師だけの机（講師のいない行＝「講師未割当」が 2 本・同じ講師が 2 机）が空くと、保存直後の再マージで講師の机がずれていた。
  // その置き直しを差分反映に書き写さず（机をまたぐ計算なので写すと必ずずれる）、保存と同じ抑止（保存前－Q36 で外した分＋Q21-11 で足した分）で
  // 再マージの重ね合わせ（overlayPreparedManagedCells）そのものを反映日以降のセルへ 1 回当てる。反映日より前のセル・週は参照ごとそのまま（INV-10）。
  // 第 2 版: 再マージは §2-2・§2-3・§2-4 を盤面の今の状態（上段＋保留の下段）から毎回当てる（templateOriginRules）。保存結果の保留マップを渡す。
  const wholeDayPairTargetRecords = buildWholeDayPairTargetRecordLookup(slotFollow.weeks, settledSuppressed, slotFollow.nextPendingDesks)
  const nextWeeks = settleWholeDayPairBlockedRecords(
    slotFollow.weeks.map((week) => settleTemplateDiffWeekWithRemerge(week, { ...params, slotFilter: settleSlotFilter, suppressedRegularLessonOccurrences: settledSuppressed, templateOriginRules: { pendingDesks: slotFollow.nextPendingDesks }, wholeDayPairTargetRecords })),
    settledSuppressed, buildWholeDayPairTargetBlockResolver(slotFollow.nextPendingDesks),
  )
  // §4-2 規則 1・§2-2: 置かなかったテンプレの授業の予定数は**積まずに盤面の状態から導く**（templateConflictRules の collectManualFirstBlockedLessons・
  // 回数表の予定数は盤面ベース〔実績＋未振替の休み〕なので置かれていない授業は元から数えない）。保存で −1 を積むと、読み込みでの遮断に −1 が付かず、
  // 手入力を消してテンプレの授業が戻っても −1 が残る（INV-05 の穴）。
  void slotNumberByCellId
  {
    return {
      ...run.diff,
      summary: {
        ...run.diff.summary,
        // Q36（2026-11-05 に 10/3 版へ戻す）: テンプレの位置へ戻した写しの数と、例外（H-1 記録あり／H-2 戻すと消える）で残した写しの数。
        // 第 2 版: 同じ日の中で手で動かしたテンプレの授業をテンプレの位置へ置き直した数（§1-1 #2）。例外で残す写しは無い（旧 Q36 H-1/H-2 は廃止）。
        sameDayMoveCopiesKept: 0,
        // Q40-2 で振替先へ置いた／未消化にした生徒は「置かず振替を優先」の数と −1 から外す。
        // 時限の追従で動かした生徒も「置かず振替を優先」から外す（同じ生徒を 2 行で出さない・regression-reviewer 2026-10-26 L-2）。
        // 引くのは Q35 の「置かなかった生徒」に入っていた分（精算済み）だけ（往復の 2 回目は入っていないので引くと負になる・再監査 L-A）。
        wholeDayTransferSkippedStudents: run.diff.summary.wholeDayTransferSkippedStudents - follow.handledCount - follow.settled.filter((item) => slotFollowedKeys.has(`${studentSubjectKey(item.student)}__${item.sourceDateKey}__${item.sourceSlotNumber}`)).length,
        wholeDayTransferCountAdjusted: wholeDayTransferCountAdjustments.length,
        orphanedMakeupsRemoved: orphaned.removals.length,
        wholeDayTransferPlacedStudents: follow.placed.length,
        wholeDayTransferStockedStudents: follow.stocked.length,
        wholeDayTransferPendingStudents: follow.pendingPlaced.length,
        slotFollowMovedMakeups: slotFollow.moves.filter((move) => move.placement === 'upper').length,
        slotFollowPendingMakeups: slotFollow.moves.filter((move) => move.placement === 'pending').length,
        // 下段へ置いた分は保留の机の数にも足し、下段の振替を外して空になった保留は引く（確認の画面・保存後の 1 行の「保留 n机」に含める・決定記録 48 §3）。
        pending: run.diff.summary.pending + Object.keys(slotFollow.nextPendingDesks).filter((key) => !(key in run.diff.nextPendingDesks)).length - Object.keys(run.diff.nextPendingDesks).filter((key) => !(key in slotFollow.nextPendingDesks)).length,
      },
      nextWeeks,
      /** 決定記録 48 / 46: Q40-2 の満席・時限の追従の満席で下段へ置いた分を合流させた保留マップ（保存がこれを state にする）。 */
      nextPendingDesks: slotFollow.nextPendingDesks,
      /** 決定記録 46（Q40-9）: 時限の追従で新しい時限へ動かした振替。 */
      slotFollowMoves: slotFollow.moves,
      /** 旧 Q35-8 の −1（丸ごと振替の日・段 4 まで今のまま）。§2-2 で置かなかった授業の −1 は積まない（盤面の状態から導く）。 */
      wholeDayTransferCountAdjustments,
      /** Q36 で外した写しの、その日のその生徒×科目の抑止キー＋Q40-1 で外した振替の振替元の日の生徒×科目の抑止キー（2026-10-27）。保存が抑止から取り除く。 */
      removedSuppressedRegularLessonOccurrences: [...run.removedSuppressed, ...releasedOrphanSuppressed],
      /** Q39-9: 入口がその日を全コマにした日（昇順）。確認文に出す。 */
      scopedFullDates: [] as string[],
      /** Q40-1: 外した振替（確認・テスト用）。 */
      orphanedMakeups: orphaned.removals,
      /** Q40-2 M-2: 保存が台帳から取り下げる、以前の保存が積んだ未消化 origin（その生徒×科目がその曜日のテンプレから外れた分）。 */
      manualMakeupOriginRemovals: orphaned.ledgerRemovals,
      /** Q40-2: 置いた生徒・未消化にした生徒・満席で下段（保留）へ置いた生徒（決定記録 48）。 */
      wholeDayTransferPlaced: follow.placed,
      wholeDayTransferStocked: follow.stocked,
      wholeDayTransferPending: follow.pendingPlaced,
      /** Q40-2: 保存が台帳（manualMakeupAdjustments）へ積む origin（振替元が休日でない未消化だけ＝INV-06 の唯一の例外）。 */
      manualMakeupOriginAdditions: follow.stocked.filter((item) => item.ledger).map((item) => ({ student: item.student, dateKey: item.sourceDateKey, slotNumber: item.sourceSlotNumber })),
      /** 2026-10-21: 確認の画面に出す生徒ごとの理由（名前つき）。 */
      studentNotes,
    }
  }
}

// 第 2 版の差分反映の本体（docs/spec-template-conflict-v2.md §2）。旧 Q36 の反復（写しを外す → 抑止キーを外す → 作り直す）は廃止。
// §1-1 #2: 同じ日の中で手で動かしたテンプレの授業（出自＝テンプレ）は新テンプレの位置へ戻る。移動が積んだその日のその生徒×科目の抑止キー
// （多段に動かすと 1 回ごとに元の時限のキーが積まれる）を先に外してから管理セルを作り、差分反映が写しを捨ててテンプレの位置へ置き直す
// （1 回で決まる・反復しない）。「編集」で振替・増コマにした授業が積んだキーは写しの履歴ではないので外さない（INV-02・2026-10-27）。
// 休み・出席の記録が積んだキーを外しても、記録が勝つ（§2-4）のでテンプレはその生徒を置かない。
function runTemplateDiffApplyV2(params: {
  weeks: SlotCell[][]
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  effectiveStartDate: string
  suppressedRegularLessonOccurrences: string[]
  templatePendingDesks: TemplatePendingDeskMap
  createdAt: string
  wholeDayTransferSettlement: { originDatesByKey: Record<string, string[]>; scheduleCountAdjustments: readonly ScheduleCountAdjustmentEntry[] }
  /** 保存前のテンプレの行（盤面の元になったテンプレ）。§9-22 案 A の並びの戻しの基準。省略時は戻さない。 */
  previousRegularLessons?: readonly RegularLessonRow[] | null
  /** 保存前のテンプレの行を日付ごとに引く形（resolveTemplateDiffPreviousRows）。省略時は previousRegularLessons を全日付に当てる。 */
  previousTemplateRows?: TemplateDiffPreviousRows | null
}) {
  const removedSuppressed = collectSameDayMovedTemplateOccurrenceKeys(params)
  const suppressed = removedSuppressed.size > 0 ? params.suppressedRegularLessonOccurrences.filter((key) => !removedSuppressed.has(key)) : params.suppressedRegularLessonOccurrences
  const templateCells = buildTemplateDiffTemplateCells({ ...params, suppressedRegularLessonOccurrences: suppressed })
  const teacherAliases = buildTeacherAliasResolver(params.teachers)
  // §9-22 案 A（オーナー決定 2026-11-06・確認リスト v2-1）: コマ表の並び替えはテンプレ由来の机も動かす（その週だけ）。差分反映は机番号でテンプレと
  // 突き合わせるので、突き合わせる前に並び替えた週の机を「テンプレの並び」へ戻す（中身は変えない・反映日より前と並び替えていないコマは参照ごとそのまま＝INV-10）。
  // 基準は保存前の行で作ったテンプレの机（保存前と同じ行なら作り直さず templateCells の raw を使う＝試し実行の時間を増やさない）。
  // 2026-11-10（緑が丘の報告・INV-02）: 保存前の行は「その日付に効いていた保存前のテンプレ」（保存前の履歴から合成・日付で絞る）。保存済みのテンプレが
  //   反映日より後に効く未来版のとき、保存前の行（未来版）だけで作ると、その日の基準は生徒の居ない講師だけの机になり、講師の机が「動いた」扱いになって
  //   残りの机が「手入力だけの机」として押し出され、手入力の生徒が講師の机から離れていた。
  const previousTemplateRows = params.previousTemplateRows ?? (params.previousRegularLessons ? { rows: params.previousRegularLessons, byDate: false } : null)
  const anchorCells = !previousTemplateRows
    ? null
    : previousTemplateRows.byDate
      ? buildTemplateDiffAnchorCellsByDate({ ...params, suppressedRegularLessonOccurrences: suppressed }, previousTemplateRows, templateCells)
      : JSON.stringify(previousTemplateRows.rows) === JSON.stringify(params.regularLessons)
        ? templateCells
        : buildTemplateDiffTemplateCells({ ...params, regularLessons: [...previousTemplateRows.rows], suppressedRegularLessonOccurrences: suppressed })
  // 2026-11-10（オーナー決定「手入力は講師について行く」・緑が丘の報告・INV-02）: 戻す先は新しいテンプレ（templateCells の applied）の講師の位置。
  //   講師が新しいテンプレのそのコマにいない机の手入力は、テンプレが使わない机へ移す（teacherLeftMoves＝確認画面の行の材料・試し実行と保存本体で同じ）。
  const teacherLeftMoves: TemplateDeskTeacherLeftMove[] = []
  const weeks = restoreTemplateDeskOrderForDiff({ weeks: params.weeks, templateCells, effectiveStartDate: params.effectiveStartDate, templatePendingDesks: params.templatePendingDesks, teacherAliases, onTeacherLeftMove: (move) => teacherLeftMoves.push(move), anchorCells })
  const diff = computeTemplateDiffApply({
    weeks,
    templateCells,
    effectiveStartDate: params.effectiveStartDate,
    suppressedRegularLessonOccurrences: suppressed,
    pendingDesks: params.templatePendingDesks,
    createdAt: params.createdAt,
    teacherAliases,
    slotFilter: null,
    wholeDayTransferSettlement: params.wholeDayTransferSettlement,
    // §2-4 講師の休み（休みが勝つ）: 休みの講師はそのコマのどの机にも置かない。再マージ（overlayPreparedManagedCells）と同じ述語。
    isTeacherOnRest: buildTemplateTeacherRestPredicate(weeks, teacherAliases) ?? undefined,
  })
  return { diff, suppressed, removedSuppressed, templateCells, teacherLeftMoves }
}

/**
 * 2026-11-10（緑が丘の報告・INV-02）: テンプレ差分反映が比べる「保存前のテンプレの行」。rows は保存前の行（履歴が無い教室）か、保存前の履歴・
 * テンプレ適用前の通常授業・保存前の行を盤面の日程表と同じ権威関数 buildCombinedRegularLessonsFromHistory で合成した行（日付範囲つき）。
 * byDate＝合成した行なので、使う側は日付ごとに selectTemplateDiffPreviousRowsOnDate で絞る（同じ年度・同じ ID の行が版ごとに日付違いで並び、
 * 講師だけの行は管理セルの生成〔buildManagedRegularLessonsRange〕が開始日・終了日を見ずに置くので、絞らずに渡すと別の版の講師が机に混ざる）。
 */
export type TemplateDiffPreviousRows = { rows: readonly RegularLessonRow[]; byDate: boolean }

export function resolveTemplateDiffPreviousRows(params: {
  previousRegularLessons?: readonly RegularLessonRow[] | null
  previousRegularLessonTemplateHistory?: readonly RegularLessonTemplate[] | null
  previousPreTemplateRegularLessons?: readonly RegularLessonRow[] | null
  teachers: TeacherRow[]
  students: StudentRow[]
}): TemplateDiffPreviousRows | null {
  if (!params.previousRegularLessons) return null
  const history = params.previousRegularLessonTemplateHistory ?? []
  // 履歴が無い教室は保存前の行がそのまま盤面の元（合成しない＝従来どおり・basic-data の行の講師だけの机も今までどおり基準に入る）。
  if (history.length === 0) return { rows: params.previousRegularLessons, byDate: false }
  return {
    rows: buildCombinedRegularLessonsFromHistory({
      regularLessons: [...params.previousRegularLessons],
      regularLessonTemplateHistory: [...history],
      preTemplateRegularLessons: params.previousPreTemplateRegularLessons ? [...params.previousPreTemplateRegularLessons] : undefined,
      teachers: params.teachers,
      students: params.students,
    }),
    byDate: true,
  }
}

/** その日付に効いていた保存前のテンプレの行（合成した行は行の期間〔isRegularLessonParticipantActiveOnDate〕で絞る・合成していなければそのまま）。 */
export function selectTemplateDiffPreviousRowsOnDate(previous: TemplateDiffPreviousRows, dateKey: string): readonly RegularLessonRow[] {
  return previous.byDate ? previous.rows.filter((row) => isRegularLessonParticipantActiveOnDate(row, dateKey)) : previous.rows
}

/**
 * §9-22 案 A の基準（anchorCells）を日付ごとの保存前のテンプレの行で作る（2026-11-10）。週の中の日付を「効いていた行の組」でまとめ、組ごとに
 * 同じ準備関数 buildTemplateDiffTemplateCells でその週を作ってその日付の分だけ取る（版の切り替わりが週の途中でも日付ごとに正しい版）。
 * 組の行が反映するテンプレの行と同じなら作り直さず templateCells を使う（従来の近道と同じ・試し実行の時間を増やさない）。
 */
function buildTemplateDiffAnchorCellsByDate(params: Parameters<typeof buildTemplateDiffTemplateCells>[0], previous: TemplateDiffPreviousRows, templateCells: readonly TemplateDiffTemplateCell[]): TemplateDiffTemplateCell[] {
  const nextRowsJson = JSON.stringify(params.regularLessons)
  const result: TemplateDiffTemplateCell[] = []
  for (const week of params.weeks) {
    const groups = new Map<string, { rows: RegularLessonRow[]; dateKeys: Set<string> }>()
    for (const dateKey of new Set(week.map((cell) => cell.dateKey))) {
      if (!dateKey || dateKey < params.effectiveStartDate) continue
      const rows = [...selectTemplateDiffPreviousRowsOnDate(previous, dateKey)]
      const json = JSON.stringify(rows)
      const group = groups.get(json)
      if (group) group.dateKeys.add(dateKey)
      else groups.set(json, { rows, dateKeys: new Set([dateKey]) })
    }
    for (const [json, group] of groups) {
      const source = json === nextRowsJson ? templateCells : buildTemplateDiffTemplateCells({ ...params, weeks: [week], regularLessons: group.rows })
      for (const entry of source) if (group.dateKeys.has(entry.raw.dateKey)) result.push(entry)
    }
  }
  return result
}

/**
 * §9-22 案 A: 差分反映の直前に、反映日以降のコマの机をテンプレの並びへ戻す（restoreTemplateDeskOrder）。基準（anchorCells）は盤面の元になったテンプレ
 * （保存前の行・抑止前の raw）。手入力だけの机を寄せる「テンプレが使わない番号」は反映するテンプレ（templateCells の applied）で決める。
 * 休日のコマ・丸ごと振替の日（足場講師を外す日）・基準の無いコマは戻さない。変えないコマ・週は参照ごとそのまま返す（INV-10）。
 * 2026-11-10（オーナー決定「手入力は講師について行く」・INV-02）: 講師の机は新しいテンプレ（applied）のその講師の机番号へ移す（基準は机の講師を決めるのに使う）。
 */
export function restoreTemplateDeskOrderForDiff(params: {
  weeks: SlotCell[][]
  templateCells: readonly TemplateDiffTemplateCell[]
  anchorCells: readonly TemplateDiffTemplateCell[] | null
  effectiveStartDate: string
  templatePendingDesks: TemplatePendingDeskMap
  teacherAliases?: TeacherAliasResolver
  /** 講師が新しいテンプレのそのコマにいない机の手入力の行き先（テンプレが使わない机へ移した／空いた机が無く残った机へ入った）を受け取る（確認画面の行の材料）。 */
  onTeacherLeftMove?: (move: TemplateDeskTeacherLeftMove) => void
}): SlotCell[][] {
  if (!params.anchorCells || params.anchorCells.length === 0) return params.weeks
  const anchorByDateSlot = new Map(params.anchorCells.map((entry) => [buildCellDateSlotKey(entry.raw), entry]))
  const templateByDateSlot = new Map(params.templateCells.map((entry) => [buildCellDateSlotKey(entry.applied), entry]))
  let changedAny = false
  const weeks = params.weeks.map((week) => {
    const lastDateKey = week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '')
    if (lastDateKey < params.effectiveStartDate) return week
    let changed = false
    const nextWeek = week.map((cell) => {
      if (cell.dateKey < params.effectiveStartDate) return cell
      const key = buildCellDateSlotKey(cell)
      const templateCell = templateByDateSlot.get(key)
      const anchor = anchorByDateSlot.get(key)
      if (!templateCell || !anchor || !templateCell.applied.isOpenDay || templateCell.scaffoldTeachersStripped || anchor.scaffoldTeachersStripped) return cell
      // 2026-11-10: usedDesks（反映するテンプレ）が戻す先の講師の位置と、手入力を寄せる「テンプレが使わない番号」の両方を決める。
      const { cell: restored, teacherLeftMoves } = restoreTemplateDeskOrderWithMoves(cell, anchor.raw.desks, {
        usedDesks: templateCell.applied.desks,
        lockedDeskIds: collectTemplatePendingDeskIdsInCell(params.templatePendingDesks, cell.id),
        aliases: params.teacherAliases,
      })
      if (restored !== cell) changed = true
      for (const move of teacherLeftMoves) params.onTeacherLeftMove?.(move)
      return restored
    })
    if (!changed) return week
    changedAny = true
    return nextWeek
  })
  return changedAny ? weeks : params.weeks
}

/** 反映日以降の、同じ日の中で手で動かしたテンプレの授業（上段・保留の下段）の、その日のその生徒×科目の抑止キー（外すもの）。 */
export function collectSameDayMovedTemplateOccurrenceKeys(params: { weeks: SlotCell[][]; templatePendingDesks: TemplatePendingDeskMap; suppressedRegularLessonOccurrences: readonly string[]; effectiveStartDate: string }): Set<string> {
  const keys = new Set<string>()
  if (params.suppressedRegularLessonOccurrences.length === 0) return keys
  const editedKeys = collectEditedFromRegularOccurrenceKeys(params.weeks, params.templatePendingDesks)
  const consider = (student: StudentEntry | null | undefined, dateKey: string) => {
    if (!student || dateKey < params.effectiveStartDate) return
    // 外すのは写しの**元の時限**（権威関数 resolveSameDayMoveSourceSlot）のキーだけ。同じ日の別の時限のキーは単発削除の記録かもしれないので外さない
    // （見分けられない旧データは削除の記録を守る側に倒す・元の時限が読めなければ何も外さない＝その写しは手入力として残る）。
    // 記録（休み・出席など）になった写しは数えない＝記録の元の時限のキーは残す（記録が勝つ・§2-4）。
    const sourceSlot = resolveSameDayMoveSourceSlot(student, dateKey)
    if (!sourceSlot) return
    // 昇格互換（2026-11-07・INV-12 / INV-02）: フラグ OFF で科目だけ編集した写しの移動はテンプレの科目のキーも積んでいる（resolveSuppressedRegularLessonOccurrenceKeys）。
    //   今の科目だけ外すとテンプレの授業がその日どこにも戻らないので、授業 ID のテンプレの科目のキーも外す（ON で作った写しは 1 本のまま）。
    for (const subject of resolveTemplateLessonSubjectVariants(student, dateKey)) {
      const key = buildManagedOccurrenceKey({ ...student, subject: subject as SubjectLabel }, dateKey, sourceSlot)
      if (params.suppressedRegularLessonOccurrences.includes(key) && !editedKeys.has(key)) keys.add(key)
    }
  }
  const dateKeyByCellId = new Map<string, string>()
  for (const week of params.weeks) for (const cell of week) {
    dateKeyByCellId.set(cell.id, cell.dateKey)
    for (const desk of cell.desks) for (const student of desk.lesson?.studentSlots ?? []) consider(student, cell.dateKey)
  }
  for (const [key, entry] of Object.entries(params.templatePendingDesks)) {
    const parsed = parseTemplatePendingDeskKey(key)
    const dateKey = parsed ? dateKeyByCellId.get(parsed.cellId) : undefined
    if (!dateKey) continue
    for (const student of entry.lower.lesson?.studentSlots ?? []) consider(student, dateKey)
  }
  return keys
}

// export はテストの配線確認用（保留マップ templatePendingDesks の読込往復・spec-template-behavior Q24-3）。
export function createInitialBoardSnapshot(params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  initialBoardState?: PersistedBoardState | null
  /**
   * 第 2 版（docs/spec-template-conflict-v2.md・機能フラグ templateDiffApply の教室だけ true）: 再マージに §2-2〜§2-4 の規則を当て（保留マップ込み）、
   * 読み込み後の盤面と保留の下段の印の無い生徒に §7 の推定で出自の印を付ける（1 回だけ・2 回目は何も変えない）。false・省略は従来どおり。
   */
  applyTemplateOriginRules?: boolean
}) {
  const initialPendingDesks = normalizeTemplatePendingDeskMap(params.initialBoardState?.templatePendingDesks)
  const fallbackWeeks = createInitialBoardWeeks(
    params.classroomSettings,
    params.teachers,
    params.students,
    params.regularLessons,
  )
  const remergedWeeks = params.initialBoardState?.weeks?.length
    ? remergeBoardWeeksWithManagedData(params.initialBoardState.weeks, {
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
      suppressedRegularLessonOccurrences: params.initialBoardState?.suppressedRegularLessonOccurrences ?? [],
      todayKey: getJstTodayDateKey(),
      templateOriginRules: params.applyTemplateOriginRules ? { pendingDesks: initialPendingDesks } : null,
    })
    : fallbackWeeks
  const stamped = params.applyTemplateOriginRules ? stampPlacementOrigins(remergedWeeks, initialPendingDesks) : { weeks: remergedWeeks, pendingDesks: initialPendingDesks }
  const weeks = stamped.weeks
  const maxWeekIndex = Math.max(0, weeks.length - 1)
  const weekIndex = Math.min(Math.max(params.initialBoardState?.weekIndex ?? defaultWeekIndex, 0), maxWeekIndex)

  const validCellIds = new Set(weeks.flat().map((cell) => cell.id))
  const defaultCellId = weeks[weekIndex]?.[0]?.id ?? weeks[0]?.[0]?.id ?? ''

  return {
    weeks,
    weekIndex,
    selectedCellId:
      params.initialBoardState?.selectedCellId && validCellIds.has(params.initialBoardState.selectedCellId)
        ? params.initialBoardState.selectedCellId
        : defaultCellId,
    selectedDeskIndex: Math.min(
      Math.max(params.initialBoardState?.selectedDeskIndex ?? 0, 0),
      Math.max(0, params.classroomSettings.deskCount - 1),
    ),
    suppressedRegularLessonOccurrences: [...(params.initialBoardState?.suppressedRegularLessonOccurrences ?? [])],
    scheduleCountAdjustments: cloneScheduleCountAdjustments(params.initialBoardState?.scheduleCountAdjustments ?? []),
    manualMakeupAdjustments: cloneOriginMap(normalizeMakeupOriginMapKeys(params.initialBoardState?.manualMakeupAdjustments ?? buildInitialSetupMakeupAdjustmentsFromSettings(params.classroomSettings), params.students)),
    suppressedMakeupOrigins: cloneOriginMap(normalizeMakeupOriginMapKeys(params.initialBoardState?.suppressedMakeupOrigins ?? {}, params.students)),
    fallbackMakeupStudents: normalizeFallbackMakeupStudentKeys(params.initialBoardState?.fallbackMakeupStudents ?? {}, params.students),
    manualLectureStockCounts: { ...(params.initialBoardState?.manualLectureStockCounts ?? buildInitialSetupLectureStockCountsFromSettings(params.classroomSettings)) },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.initialBoardState?.manualLectureStockOrigins ?? buildInitialSetupLectureStockOriginsFromSettings(params.classroomSettings, params.students)),
    fallbackLectureStockStudents: { ...(params.initialBoardState?.fallbackLectureStockStudents ?? buildInitialSetupFallbackLectureStudentsFromSettings(params.classroomSettings, params.students)) },
    isLectureStockOpen: params.initialBoardState?.isLectureStockOpen ?? false,
    isMakeupStockOpen: params.initialBoardState?.isMakeupStockOpen ?? false,
    studentScheduleRange: params.initialBoardState?.studentScheduleRange ?? null,
    teacherScheduleRange: params.initialBoardState?.teacherScheduleRange ?? null,
    // spec-group-lesson §A/§G: 集団授業の割当/出欠を復元（防御的に正規化、未設定=空）。
    groupClassEntries: normalizeGroupClassEntryMap(params.initialBoardState?.groupClassEntries),
    // spec-template-behavior Q24-3: テンプレ差分反映の保留マップを復元（空なら項目ごと載せない＝保留の無い教室は従来と同一）。
    ...buildTemplatePendingDesksPayload(stamped.pendingDesks ?? initialPendingDesks),
  }
}

export function createPackedInitialBoardState(params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
}): PersistedBoardState {
  const snapshot = createInitialBoardSnapshot({
    ...params,
    initialBoardState: null,
  })

  // packSortCellDesks はユーザーが「詰めて並び替え」ボタンを押したときだけ適用する。
  // 初期盤面生成時に自動ソートするとテンプレの desk 順序を崩すため除外する。
  return snapshot
}

// ============================================================================
// テンプレ差分反映の保留（2 行）の解決操作（Issue #72・第 1 段 (B)・docs/spec-template-behavior.md §H Q26〜Q28）
//
// ★台帳の会計は既存の権威関数へ委譲し、ここで新しい在庫規則を書かない:
//   - 下段の生徒を捨てる（テンプレを採用・下段の削除）… 全コマ削除と同じ reconcileHolidayDeskStockReturns
//     （includeRegularLessons:false）＝在庫由来の振替・講習だけ未消化へ戻す／手動追加は戻さない（Q26-1・条件 11・12）。
//     **希望回数は動かさない**（上段にテンプレの通常授業がある・Q26-1）。
//   - 上段を取り下げる（既存を採用）… 抑止キー（通常授業の削除と同じ resolveSuppressedRegularLessonOccurrenceKey）を積み、
//     振替在庫は生まない（全コマ削除と同じ時限つきの振替抑制＝collectClearedDayMakeupSuppressions の流儀）。
//     希望回数は resolveAdoptExistingCountAdjustments が選んだ生徒だけ単発削除と同じ −1（resolveDeletedStudentCountAccounting）。
//   - 1 行へ戻すのは computePendingDeskCollapse（Q28）だけ。Issue #57 の materializeDisplacedStatusEntryIntoLedgers は使わない。
// ★入力（weeks・保留マップ・台帳）は変えない。結果を commitWeeks へ 1 回で渡す＝1 操作 1 適用（INV-03・Q26-6）。
// ============================================================================

export type TemplatePendingResolutionLedgers = HolidayStockLedgers & {
  suppressedMakeupOrigins: MakeupOriginMap
  suppressedRegularLessonOccurrences: string[]
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
}

type TemplatePendingResolutionContext = {
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /** reconcileHolidayDeskStockReturns と同じく includeAbsentMakeupOrigins:false の版を渡す。 */
  ledgerOriginDatesByKey: Record<string, string[]>
  /** 講師の呼び名の対応表（「下段(手入力)の講師を採用する」で休んだ講師本人なら休みを解除する・§9-19・監査 要確認-6）。省略時は名前の一致だけ。 */
  teacherAliases?: TeacherAliasResolver
}

/** adopt-template-teacher / adopt-existing-teacher＝講師欄の「テンプレの講師を採用／手入力の講師を採用」（tp-64・2026-10-27）。 */
export type TemplatePendingResolutionMode = 'adopt-template' | 'adopt-existing' | 'delete-lower-student' | 'delete-lower-memo' | 'adopt-template-teacher' | 'adopt-existing-teacher'

export type TemplatePendingResolutionResult =
  | {
    status: 'applied'
    nextWeeks: SlotCell[][]
    nextTemplatePendingDesks: TemplatePendingDeskMap
    ledgers: TemplatePendingResolutionLedgers
    /** 保留が解けて 1 行に戻ったか。 */
    collapsed: boolean
    /** 在庫へ戻した件数（下段の振替・在庫由来の講習）。 */
    returnedCount: number
    /** 希望回数を −1 した生徒×科目の数（既存を採用）。 */
    countAdjustedCount: number
    message: string
  }
  | { status: 'blocked'; message: string }

export function locateTemplatePendingBoardDesk(weeks: SlotCell[][], cellId: string, deskId: string) {
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex += 1) {
    const cellIndex = weeks[weekIndex].findIndex((cell) => cell.id === cellId)
    if (cellIndex < 0) continue
    const cell = weeks[weekIndex][cellIndex]
    const deskIndex = cell.desks.findIndex((desk) => desk.id === deskId)
    if (deskIndex < 0) return null
    return { weekIndex, cellIndex, deskIndex, cell, desk: cell.desks[deskIndex] }
  }
  return null
}

export function replaceTemplatePendingBoardDesk(weeks: SlotCell[][], location: { weekIndex: number; cellIndex: number; deskIndex: number }, nextDesk: DeskCell) {
  return weeks.map((week, weekIndex) => (weekIndex !== location.weekIndex ? week : week.map((cell, cellIndex) => (
    cellIndex !== location.cellIndex ? cell : { ...cell, desks: cell.desks.map((desk, deskIndex) => (deskIndex === location.deskIndex ? nextDesk : desk)) }
  ))))
}

export function liveTemplatePendingStudents(lesson: DeskLesson | undefined): StudentEntry[] {
  const slots: ReadonlyArray<StudentEntry | null> = lesson?.studentSlots ?? []
  return slots.filter((student): student is StudentEntry => Boolean(student))
}

function templatePendingStudentNames(students: StudentEntry[], resolveDisplayName: (name: string) => string) {
  return students.map((student) => resolveDisplayName(student.name)).join('・')
}

// 下段の生徒を捨てるときの在庫会計（上の ★ 参照）。希望回数・通常授業の抑止は触らない。
export function disposeTemplatePendingLowerStudents(params: {
  students: StudentEntry[]
  cellDateKey: string
  cellSlotNumber: number
  ledgers: TemplatePendingResolutionLedgers
} & TemplatePendingResolutionContext): { ledgers: TemplatePendingResolutionLedgers; returnedCount: number } {
  if (params.students.length === 0) return { ledgers: params.ledgers, returnedCount: 0 }
  const pseudoDesk: DeskCell = {
    id: 'template-pending-lower',
    teacher: '',
    lesson: { id: 'template-pending-lower', studentSlots: [params.students[0] ?? null, params.students[1] ?? null] },
  }
  const reconciled = reconcileHolidayDeskStockReturns({
    desk: pseudoDesk,
    cellDateKey: params.cellDateKey,
    cellSlotNumber: params.cellSlotNumber,
    ledgers: params.ledgers,
    managedStudentByAnyName: params.managedStudentByAnyName,
    resolveDisplayName: params.resolveDisplayName,
    resolveStockId: params.resolveStockId,
    ledgerOriginDatesByKey: params.ledgerOriginDatesByKey,
    includeRegularLessons: false,
  })
  // 手動追加の振替・講習は在庫を消化していないので何も積まない（戻さない＝増えない）。ここで振替元の抑制を積むと、
  // 消化していない origin まで消えて未消化が 1 減る（templatePendingResolution.test.ts で固定）。
  return {
    ledgers: { ...params.ledgers, ...reconciled.ledgers },
    returnedCount: reconciled.returnedEntryIds.length,
  }
}

// planTemplatePendingAdoptExisting の surfacedSeats＝下段の生徒を机へ戻した席（生徒 1＝0・生徒 2＝1）。合流は下段の生徒を元の席へ戻す（computePendingDeskCollapse・席をずらさない）ので、
//    下段で生きている席のうち、合流後の机のその席に生徒が居るもの。合流できなければ空。呼び出し側の重複検査が授業 ID でなく**席**で除外するのに使う
//    （同じ授業 ID の同じ生徒が別の机・同じ机の上段に居ても素通りさせない・INV-12 2026-11-07・computeStudentMove の席での除外と同じ考え方）。
function resolveSurfacedLowerSeats(lower: TemplatePendingLower, collapse: ReturnType<typeof computePendingDeskCollapse>): number[] {
  if (!collapse.ok) return []
  const surfaced = collapse.nextDesk.lesson?.studentSlots ?? []
  return (lower.lesson?.studentSlots ?? []).flatMap((student, seat) => (student && surfaced[seat] ? [seat] : []))
}

/**
 * 「既存を採用」で取り下げる上段の生徒と、取り下げた後の合流結果（席ごと・2026-09-30・spec-template-behavior Q34-8）。純関数。
 * 解決本体（computePendingDeskResolution）と確認文（取り下げる生徒の名前）が同じ関数を使う（Q32-1：表示と結果を食い違わせない・regression-reviewer M-2）。
 *  1. 下段の生徒の元の席のテンプレ生徒と、下段と同じ生徒のテンプレ生徒だけ取り下げる（resolveAdoptExistingWithdrawSeats）。
 *  2. 合流できなければ（席・出欠記録・メモの枠が足りない等。同じ生徒の二重生存〔duplicate-student〕は除く）、旧来どおり上段のテンプレ生徒を全部取り下げて
 *     やり直す（regression-reviewer H-1：v1.5.572 で通っていた「メモ・記録のある机」を止めない）。
 *  3. 取り下げた後の上段にテンプレ生徒（印なし）が残らなければ、管理授業を机固有の授業へ付け替えてから合流する（M-1／L-3。管理授業に同居できない
 *     下段の生徒〔別日移動の通常授業〕も戻せ、後で同じ行 id の管理授業が戻っても上書きで落ちない）。
 *  4. **席ごと（オーナー指示 2026-10-03・Q26-10）**: seatIndex を渡すと、その席の下段（seatLower）だけを対象にする＝取り下げるのはその席の
 *     テンプレ生徒（と下段の生徒と同じ生徒）だけ、机へ戻すのもその席の下段だけ。もう一方の席の下段（restLower）は保留のまま残る
 *     （確認リスト v1.5.577 その他欄「生徒 1 の手入力データを採用したのに生徒 2 の既存データが生徒 2 のテンプレを上書きしている」の修正）。
 *  5. **講師には触れない（オーナー確定 2026-10-27・確認リスト tp-64「講師と生徒をリンクさせないでそれぞれ採用」）**: 下段の手置き講師（Q41）は
 *     机へ戻さない（机の講師は上段＝テンプレ側のまま）。講師は保留に残り、講師欄の「テンプレの講師を採用／手入力の講師を採用」で決める
 *     （computePendingTeacherChoice）。以前は採用で講師も戻そうとし、手置き講師が同じコマの別の机に居ると確認の後に何も起きなかった。
 *  6. surfacedSeats（下段の生徒を戻した席・resolveSurfacedLowerSeats）を返す。呼び出し側の重複検査が授業 ID でなく席で除外するのに使う（INV-12 2026-11-07）。
 */
export function planTemplatePendingAdoptExisting(params: { cell: SlotCell; desk: DeskCell; entry: TemplatePendingDesk; seatIndex?: number }) {
  const { cell, desk } = params
  const split = params.seatIndex === undefined ? null : splitTemplatePendingLowerSeat(params.entry.lower, params.seatIndex)
  const entry: TemplatePendingDesk = split ? { ...params.entry, lower: split.seatLower } : params.entry
  const restLower: TemplatePendingLower | null = split && hasTemplatePendingLowerContent(split.restLower) ? split.restLower : null
  const liveStudentsElsewhere = collectLiveStudentsElsewhereInCell(cell, desk.id)
  const withdrawUpper = (seats: number[]) => {
    const withdrawnStudents = seats.map((seat) => desk.lesson?.studentSlots[seat] ?? null).filter((student): student is StudentEntry => Boolean(student))
    const remaining = (desk.lesson?.studentSlots ?? [null, null]).map((student, seat) => (seats.includes(seat) ? null : student)) as [StudentEntry | null, StudentEntry | null]
    const nextUpper: DeskCell = { ...desk }
    if (desk.lesson && (remaining[0] || remaining[1])) nextUpper.lesson = detachTemplateLessonWithoutTemplateStudents({ ...desk.lesson, studentSlots: remaining }, desk.id)
    else delete nextUpper.lesson
    // 5.（tp-64）: 'adopt' は両方の行に生徒が居ても合流を試す指定。講師は computePendingDeskCollapse が変えない（机の講師のまま）。
    const collapse = computePendingDeskCollapse(nextUpper, entry, { liveStudentsElsewhere, dateKey: cell.dateKey, lowerTeacher: 'adopt' })
    return { withdrawnStudents, collapse, seatLower: entry.lower, restLower, surfacedSeats: resolveSurfacedLowerSeats(entry.lower, collapse) }
  }
  // 2026-11-01: Q40-2 の満席の押し出し（上段＝テンプレの振替）では、下段の席の上段の振替をテンプレ側として取り下げる。
  const withdrawOptions = { templateMakeupAtLowerSeat: isTemplateFollowDisplacedOrigin(params.entry.origin) }
  const first = withdrawUpper(resolveAdoptExistingWithdrawSeats(desk, entry.lower, withdrawOptions))
  if (first.collapse.ok || first.collapse.reason === 'duplicate-student') return first
  // 席ごと（Q26-10・regression-reviewer M-2）: もう一方の席に下段が残るときは、上段のテンプレ生徒を全部取り下げるフォールバックを使わない
  // （使うと押していない席のテンプレ生徒が取り下げられ、その席の下段が机へ戻る＝「生徒 1 の操作で生徒 2 が動く」）。戻せなければ止める。
  if (restLower) return first
  const allSeats = resolveAdoptExistingWithdrawSeats(desk, entry.lower, { ...withdrawOptions, all: true })
  const firstSeats = resolveAdoptExistingWithdrawSeats(desk, entry.lower, withdrawOptions)
  if (allSeats.length === firstSeats.length) return first
  return withdrawUpper(allSeats)
}

/**
 * 保留の机の解決（Q26-1「テンプレを採用」「既存を採用」・Q26-3 下段の削除・Q28 の合流）。純関数。
 *  - adopt-template … 下段の生きている生徒を捨てて 1 行へ。合流できなければ（出欠枠超過）実行しない。
 *  - adopt-existing … 上段を取り下げて下段を机へ戻す。同じコマに同じ生徒が 2 か所で生きるなら実行しない（Q26-4・INV-12）。
 *    合流できなければ実行しない。
 *  - delete-lower-student / delete-lower-memo … 下段の 1 件を消す。下段に生きている生徒がいなくなれば 1 行へ戻す
 *    （戻せなければ 2 行のまま・消す操作自体は成立）。
 *  - adopt-template-teacher / adopt-existing-teacher … 講師欄の「テンプレの講師を採用／手入力の講師を採用」（tp-64・computePendingTeacherChoice へ委譲・台帳は触らない）。
 * ★講師と生徒を別々に採用（オーナー確定 2026-10-27・確認リスト tp-64）: 生徒の席の操作は講師に触れない。下段の手置き講師が居る机は、
 *   生徒の側が片づいても講師だけの保留（緑）で残る（withTemplatePendingTeacherChoice）。
 */
/**
 * 決定記録 57（オーナー決定 2026-11-01・A-10）: 保留の机 D（由来 same-slot-template-duplicate＝保存が D の手入力の授業を下段へ移した形）の下段の生徒 S が、
 * 同じコマの**別の机 T にテンプレの通常授業**として生きているとき、「手入力データを採用」で T の S を机から外す（外した S は旧 Q21-11 と同じく
 * 抑止キーだけを積む＝呼び出し側）。外すのは**テンプレ管理の机（isTemplateManagedLesson）の、手入力の印の無い通常授業（regular・studentHasManualMark
 * が偽＝手動追加・別日／同日移動の写しは外さない）で、下段の S と同じ生徒かつ同じ科目**のものだけ（regression-reviewer 2026-11-01 P-2: 別の日から
 * 動かした通常授業〔makeupSourceDate つき regular〕や別の科目の同じ生徒まで外していた）。それ以外の形は従来どおり Q26-4／INV-12 の検査で止まる。
 * 由来の限定（same-slot-template-duplicate 以外の保留では呼ばない）は呼び出し側で行う。T の生徒が全員外れれば再マージの全員抑止の形にする。純関数。
 */
export function removeTemplateDuplicatesElsewhereInCell(cell: SlotCell, deskId: string, lowerStudents: readonly StudentEntry[]): { cell: SlotCell; removed: Array<{ deskIndex: number; student: StudentEntry }> } {
  const removed: Array<{ deskIndex: number; student: StudentEntry }> = []
  if (lowerStudents.length === 0) return { cell, removed }
  const desks = cell.desks.map((desk, deskIndex) => {
    if (desk.id === deskId || !desk.lesson || !isTemplateManagedLesson(desk.lesson)) return desk
    let changed = false
    const slots = desk.lesson.studentSlots.map((student) => {
      if (!student || student.lessonType !== 'regular' || studentHasManualMark(student)) return student
      if (!lowerStudents.some((lower) => isSameTemplateStudent(lower, student) && lower.subject === student.subject)) return student
      removed.push({ deskIndex, student })
      changed = true
      return null
    }) as [StudentEntry | null, StudentEntry | null]
    if (!changed) return desk
    if (!slots[0] && !slots[1]) return buildFullySuppressedManagedDesk(desk)
    return { ...desk, lesson: { ...desk.lesson, studentSlots: slots } }
  })
  return removed.length === 0 ? { cell, removed } : { cell: { ...cell, desks }, removed }
}

/**
 * 確認リスト tp-75（オーナー指示 2026-11-05）: 由来 same-slot-template-duplicate の保留で「下段(手入力)を採用する」を押したときの確認文。
 * 実際に外れるのは、同じコマの別の机 T のテンプレの通常授業（removeTemplateDuplicatesElsewhereInCell と同じ判定）。以前は同じ机の上段の
 * 生徒（押していない席のテンプレ生徒）の名前を「取り下げます」と出していた。同じ机の上の行の生徒名は出さない。純関数。
 */
export function buildTemplatePendingDuplicateAdoptConfirm(cell: SlotCell, deskId: string, seatLowerStudents: readonly StudentEntry[], resolveDisplayName: (name: string) => string): string {
  const { removed } = removeTemplateDuplicatesElsewhereInCell(cell, deskId, seatLowerStudents)
  if (removed.length === 0) return '下段(手入力)を採用します。外すテンプレの授業はありません。よろしいですか？'
  const list = removed.map((item) => `机 ${item.deskIndex + 1} のテンプレの通常授業の ${resolveDisplayName(item.student.name)}`).join('・')
  return `下段(手入力)を採用します。${list} を外します（予定数は 1 減ります）。よろしいですか？`
}

export function computePendingDeskResolution(params: {
  mode: TemplatePendingResolutionMode
  weeks: SlotCell[][]
  cellId: string
  deskId: string
  /** 下段の席（delete-lower-student / delete-lower-memo）。 */
  lowerIndex?: number
  templatePendingDesks: TemplatePendingDeskMap
  ledgers: TemplatePendingResolutionLedgers
} & TemplatePendingResolutionContext): TemplatePendingResolutionResult {
  const found = findTemplatePendingDeskEntry(params.templatePendingDesks, params.cellId, params.deskId)
  const location = locateTemplatePendingBoardDesk(params.weeks, params.cellId, params.deskId)
  if (!found || !location) return { status: 'blocked', message: '保留の机が見つかりませんでした。表示を更新してから操作してください。' }
  const { key, entry } = found
  const { cell, desk } = location
  const withoutKey = () => {
    const next = { ...params.templatePendingDesks }
    delete next[key]
    return next
  }
  const liveStudentsElsewhere = collectLiveStudentsElsewhereInCell(cell, desk.id)
  // 生徒の側を片づけた後に残す保留（講師の選択が残れば講師だけで残す・tp-64）。
  const withoutSeats = () => {
    const next = { ...params.templatePendingDesks }
    const remaining = withTemplatePendingTeacherChoice(entry, null)
    if (remaining) next[key] = remaining
    else delete next[key]
    return next
  }
  const teacherChoiceNote = (map: TemplatePendingDeskMap) => (map[key] && isTemplatePendingTeacherOnly(map[key].lower) ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : '')

  if (params.mode === 'adopt-template-teacher' || params.mode === 'adopt-existing-teacher') {
    const choice = computePendingTeacherChoice({ weeks: params.weeks, templatePendingDesks: params.templatePendingDesks, cellId: params.cellId, deskId: params.deskId, choice: params.mode === 'adopt-existing-teacher' ? 'manual' : 'template', teacherAliases: params.teacherAliases })
    if (choice.status === 'blocked') return choice
    return { status: 'applied', nextWeeks: choice.nextWeeks, nextTemplatePendingDesks: choice.nextTemplatePendingDesks, ledgers: params.ledgers, collapsed: choice.collapsed, returnedCount: 0, countAdjustedCount: 0, message: choice.message }
  }

  if (params.mode === 'adopt-template') {
    // 席ごと（オーナー指示 2026-10-03・Q26-10）: lowerIndex を渡されたら押した席の下段（生徒・メモ・表示専用の記録）だけを捨てる。
    // もう一方の席の下段は保留のまま残す（「生徒 1 の操作なのに生徒 2 の名前が出る／生徒 2 のデータが動く」の修正）。
    // lowerIndex 無し＝机ごと（旧来・テストと一括操作の予備）。
    const seatOnly = params.lowerIndex !== undefined
    const cleared = seatOnly ? clearTemplatePendingLowerSeatForAdopt(entry, params.lowerIndex!) : removeTemplatePendingLowerStudents(entry, [0, 1])
    const { nextEntry, removed } = cleared
    const disposal = disposeTemplatePendingLowerStudents({ ...params, students: removed, cellDateKey: cell.dateKey, cellSlotNumber: cell.slotNumber })
    const names = templatePendingStudentNames(removed, params.resolveDisplayName)
    // 上の帯は 1 行（オーナー指示 2026-10-25）: 外した生徒と件数だけを括弧にまとめる。
    const describe = (collapsedLabel: string, countAdjustment: { count: number }) => `上段(テンプレ)を採用しました${joinResultNotes([names ? `${names} を外す` : '', disposal.returnedCount > 0 ? `未消化へ ${disposal.returnedCount}件` : '', countAdjustment.count > 0 ? `希望回数 −${countAdjustment.count}` : ''])}。${collapsedLabel}`
    if (liveTemplatePendingStudents(nextEntry.lower.lesson).length > 0) {
      // もう一方の席の下段に生きている生徒が残る → 2 行のまま（押した席だけ片づいた）。残りの席は Q28 で戻れるなら戻す。
      const updatedMap = { ...params.templatePendingDesks, [key]: nextEntry }
      const settled = settleTemplatePendingDesk({ weeks: params.weeks, templatePendingDesks: updatedMap, key })
      const nextWeeks = settled.status === 'collapsed' ? settled.nextWeeks : params.weeks
      const countAdjustment = applyDiscardedLowerSameDayMoveCountAdjustments(disposal.ledgers.scheduleCountAdjustments, removed, cell.dateKey, nextWeeks)
      return {
        status: 'applied',
        nextWeeks,
        nextTemplatePendingDesks: settled.status === 'collapsed' ? settled.nextTemplatePendingDesks : updatedMap,
        ledgers: { ...disposal.ledgers, scheduleCountAdjustments: countAdjustment.scheduleCountAdjustments },
        collapsed: settled.status === 'collapsed',
        returnedCount: disposal.returnedCount,
        countAdjustedCount: countAdjustment.count,
        message: describe(settled.status === 'collapsed' ? teacherChoiceNote(settled.nextTemplatePendingDesks) : 'もう一方の席は保留のまま。', countAdjustment),
      }
    }
    const collapse = computePendingDeskCollapse(desk, nextEntry, { liveStudentsElsewhere })
    if (!collapse.ok) return { status: 'blocked', message: `テンプレを採用できません。${describeTemplatePendingCollapseFailure(collapse.reason)}` }
    const nextWeeks = replaceTemplatePendingBoardDesk(params.weeks, location, alignTeacherIdentityWithRemerge(collapse.nextDesk))
    // 同日移動の通常授業を捨てたときだけ Q26-1 と同じ判定で希望回数 −1（N-2。それ以外の種別は希望回数を動かさない）。
    const countAdjustment = applyDiscardedLowerSameDayMoveCountAdjustments(disposal.ledgers.scheduleCountAdjustments, removed, cell.dateKey, nextWeeks)
    // tp-64: 下段の手置き講師は外さない（講師欄の選択で決める）。
    const nextTemplatePendingDesks = withoutSeats()
    return {
      status: 'applied',
      nextWeeks,
      nextTemplatePendingDesks,
      ledgers: { ...disposal.ledgers, scheduleCountAdjustments: countAdjustment.scheduleCountAdjustments },
      collapsed: true,
      returnedCount: disposal.returnedCount,
      countAdjustedCount: countAdjustment.count,
      message: describe(teacherChoiceNote(nextTemplatePendingDesks), countAdjustment),
    }
  }

  if (params.mode === 'adopt-existing') {
    // 席ごと（オーナー指示 2026-09-30）: 取り下げるのは、下段の生徒の席にいるテンプレの生徒と下段と同じ生徒のテンプレの生徒だけ。
    // 空いた席に残した既存の生徒・下段と関係のない席のテンプレの生徒はそのまま（resolveAdoptExistingWithdrawSeats）。
    // 席ごとに戻せない（旧形式の保留で、下段の通常授業がテンプレの授業に同居できない等）ときは、旧来どおり上段のテンプレの生徒を全部取り下げる。
    // ★2026-10-03（Q26-10）: lowerIndex を渡されたら押した席の下段だけを机へ戻し、もう一方の席の下段は保留のまま残す。
    // 決定記録 57（オーナー決定 2026-11-01・A-10）: 押した席の下段の生徒 S が同じコマの別の机 T にテンプレの通常授業として生きている（旧 Q21-11 で
    // T に置かなかった形＝保存が D の下段へ移した形）なら、T の S を外してから机へ戻す。外した S には抑止キーを積み、
    // **希望回数は単発削除と同じく −1**（オーナー決定 2026-11-02・決定記録 62「2つとも予定数を 1 減らして単発削除と揃えて」。
    // 旧 Q21-11 と同じく −1 しなかった 2026-11-01 の形は、回数表で通常授業が 1 回足りないように見えた）。
    // 由来が same-slot-template-duplicate の保留だけ（他の由来の保留は従来どおり Q26-4 で止める・regression-reviewer 2026-11-01 P-2）。
    const seatScopedLower = params.lowerIndex === undefined ? entry.lower : splitTemplatePendingLowerSeat(entry.lower, params.lowerIndex).seatLower
    const duplicateRemoval = entry.origin?.kind === 'same-slot-template-duplicate'
      ? removeTemplateDuplicatesElsewhereInCell(cell, desk.id, liveTemplatePendingStudents(seatScopedLower.lesson))
      : { cell, removed: [] as Array<{ deskIndex: number; student: StudentEntry }> }
    const cellForAdopt = duplicateRemoval.cell
    const weeksForAdopt = duplicateRemoval.removed.length > 0 ? params.weeks.map((week) => week.map((current) => (current.id === cell.id ? cellForAdopt : current))) : params.weeks
    const attempt = planTemplatePendingAdoptExisting({ cell: cellForAdopt, desk, entry, seatIndex: params.lowerIndex })
    const lowerStudents = liveTemplatePendingStudents(attempt.seatLower.lesson)
    const collapse = attempt.collapse
    if (!collapse.ok) return { status: 'blocked', message: `既存を採用できません。${describeTemplatePendingCollapseFailure(collapse.reason)}` }
    const withdrawn = attempt.withdrawnStudents
    // 講師（tp-64・2026-10-27 オーナー確定）: 生徒の採用は机の講師に触れない（collapse.nextDesk の講師＝机の講師のまま）。
    // 手置き講師を机へ戻す・その一意性検査（INV-01 の兄弟・旧 Q41-6）は、講師欄の「手入力の講師を採用」（computePendingTeacherChoice）へ移した。
    // Q26-4・INV-12: 下段を机へ戻した結果、同じコマに同じ生徒が 2 か所で生きるなら止める（既存の findDuplicateStudentInCellByKey と同じ検査）。
    const surfacedCell: SlotCell = { ...cellForAdopt, desks: cellForAdopt.desks.map((current) => (current.id === desk.id ? collapse.nextDesk : current)) }
    const resolveComparableKey = (student: StudentEntry) => resolveStockComparableStudentKey(student, params.managedStudentByAnyName, params.resolveDisplayName)
    // INV-12（2026-11-07）: 除外は授業 ID でなく、下段の生徒を戻した**席**だけ（planTemplatePendingAdoptExisting の surfacedSeats）。以前は [student.id] で除外していたので、
    //   同じ授業 ID の同じ生徒（呼び名だけ違い管理 ID の無い旧い写しなど＝合流の判定 isSameTemplateStudent では別人に見える）が別の机・同じ机の上段に居ても素通りした。
    const surfacedDeskIndex = surfacedCell.desks.findIndex((current) => current.id === desk.id)
    const surfacedSeatExclusion = attempt.surfacedSeats.map((studentIndex) => ({ deskIndex: surfacedDeskIndex, studentIndex }))
    for (const student of lowerStudents) {
      const duplicate = findDuplicateStudentInCellByKey(surfacedCell, resolveComparableKey(student), resolveComparableKey, [], surfacedSeatExclusion)
      if (duplicate) {
        return { status: 'blocked', message: `既存を採用できません。同じコマに ${params.resolveDisplayName(student.name)} が 2 か所で生きることになります。先に上段側を片づけてください。` }
      }
    }
    // 戻した下段は管理授業でない机の中身になるので、再マージと同じ形（非 manual 講師の講師 id を外す）に揃える＝再マージの不動点（Q31）。
    const surfacedWeeks = replaceTemplatePendingBoardDesk(weeksForAdopt, location, alignTeacherIdentityWithRemerge(collapse.nextDesk))

    // ★2026-11-01（オーナー決定「上段＝テンプレ／下段＝手入力」・Q40-2 の満席で席の手入力の生徒を下段へ残す形）: 上段には丸ごと振替の追従が置いた
    //   **振替**（lessonType makeup・手動追加でない）が居ることがある。取り下げた振替は黙って消さず（INV-06 在庫の保存則）、振替元の日の origin を
    //   台帳へ積んで未消化振替へ戻し、振替元の日の移動元記録（休)→ 先）も消す（Q40-2 の「置けない」と同じ結果＝stocked と同形）。
    //   由来が押し出し（transfer-follow-displaced＝Q40-2 の満席・slot-follow-displaced＝時限変更の追従の満席・決定記録 59）なら印つき origin（後のテンプレ保存でその生徒を外したとき同じ保存が取り下げる・M-2）。
    //   通常授業の取り下げ（抑止キー・希望回数 −1）は従来どおり通常授業だけに当てる。
    const withdrawnMakeups = withdrawn.filter((student) => student.lessonType === 'makeup' && student.makeupSourceDate && !student.manualAdded)
    const withdrawnRegulars = withdrawn.filter((student) => !withdrawnMakeups.includes(student))
    let manualMakeupAdjustments = params.ledgers.manualMakeupAdjustments
    for (const student of withdrawnMakeups) {
      const stockKey = buildMakeupStockKey(params.resolveStockId(student), student.subject)
      const originSlot = parseOriginSlotNumberFromLabel(student.makeupSourceLabel) ?? cell.slotNumber
      manualMakeupAdjustments = isTemplateFollowDisplacedOrigin(entry.origin)
        ? appendTemplateTransferMakeupOrigin(manualMakeupAdjustments, stockKey, student.makeupSourceDate!, originSlot)
        : appendMakeupOrigin(manualMakeupAdjustments, stockKey, student.makeupSourceDate!, originSlot)
    }
    const nextWeeks = withdrawnMakeups.length > 0 ? removeMovedSourceRecordsForWithdrawnMakeups(surfacedWeeks, withdrawnMakeups, cell.dateKey).weeks : surfacedWeeks

    let suppressedRegularLessonOccurrences = params.ledgers.suppressedRegularLessonOccurrences
    let suppressedMakeupOrigins = params.ledgers.suppressedMakeupOrigins
    // 決定記録 57: 別の机 T から外したテンプレの通常授業は抑止キー（再マージで湧かせない）。決定記録 62（2026-11-02）で単発削除と揃え、
    // 希望回数 −1 は下の countTargets で積む（上段から取り下げた通常授業と同じ扱い）。
    // 保留（2 行）の机は第 2 版（機能フラグ templateDiffApply の教室）だけにある＝権威関数はフラグ ON の決め方（2026-11-07 から OFF と同じ・科目を編集した授業はテンプレの科目のキーも）。
    for (const item of duplicateRemoval.removed) {
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(suppressedRegularLessonOccurrences, resolveSuppressedRegularLessonOccurrenceKeys(item.student, cell.dateKey, cell.slotNumber, { templateOriginRules: true }))
    }
    for (const student of withdrawnRegulars) {
      // 取り下げた上段のテンプレ生徒を再マージで湧かせない（Q26-1・条件 13）。
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(suppressedRegularLessonOccurrences, resolveSuppressedRegularLessonOccurrenceKeys(student, cell.dateKey, cell.slotNumber, { templateOriginRules: true }))
      // 振替在庫は生まない（欠席ではない）: 後からの休日設定の自動計算がテンプレを根拠に積み直さないよう、
      // 全コマ削除（collectClearedDayMakeupSuppressions）と同じ時限つきの抑制を積む（時限なしだと同日の欠席 origin を巻き込む）。
      if (student.lessonType === 'regular') {
        suppressedMakeupOrigins = appendMakeupOrigin(
          suppressedMakeupOrigins,
          buildMakeupStockKey(params.resolveStockId(student), student.subject),
          resolveOriginalRegularDate(student, cell.dateKey),
          parseOriginSlotNumberFromLabel(student.sameDayMoveSourceLabel) ?? cell.slotNumber,
        )
      }
    }
    // 希望回数（Q26-1・条件 13）: 同じ日の実配置（今戻した下段を含む・他の机の保留中の下段は含まない＝週データだけ）に
    // 同じ生徒×科目が生きていなければ単発削除と同じ −1。
    // 決定記録 62（オーナー決定 2026-11-02「2つとも予定数を 1 減らして単発削除と揃えて」）: 休日解除 (b)-2 の押し出し（'holiday-release-displaced'）で
    //   上段の「戻した通常授業」を取り下げたときも、ほかの取り下げと同じく −1（2026-11-01 は旧形の鏡写しで −1 しなかった＝回数表で 1 回足りないように見えた）。
    //   抑止キー・振替在庫を生まない抑制は上のとおり積む（取り下げた授業を再マージで湧かせない）。
    const countTargets = [
      ...resolveAdoptExistingCountAdjustments({
        withdrawnTemplateStudents: withdrawnRegulars,
        dateKey: cell.dateKey,
        placementsAfterAdoption: nextWeeks.flat(),
      }),
      // 決定記録 62: A-10 で別の机 T から外した通常授業。戻した下段の振替・講習は同じ生徒×科目でも通常授業の代わりではないので「生きている」に数えない。
      ...resolveAdoptExistingCountAdjustments({
        withdrawnTemplateStudents: duplicateRemoval.removed.map((item) => item.student),
        dateKey: cell.dateKey,
        placementsAfterAdoption: nextWeeks.flat(),
        isLiving: (student) => student.lessonType === 'regular',
      }),
    ]
    let scheduleCountAdjustments = params.ledgers.scheduleCountAdjustments
    for (const target of countTargets) {
      scheduleCountAdjustments = resolveDeletedStudentCountAccounting(scheduleCountAdjustments, target.student, target.dateKey).nextAdjustments
    }
    const withdrawnNames = templatePendingStudentNames(withdrawn, params.resolveDisplayName)
    // 席ごと（Q26-10）: もう一方の席の下段が残れば、その席は保留のまま（キーを残す）。残りの席が Q28 で戻れるならここで戻す。
    // tp-64: 下段の手置き講師は残す（もう一方の席の下段に付けたまま、または講師だけの保留）。
    const remainingEntry = withTemplatePendingTeacherChoice(entry, attempt.restLower)
    const restPending = remainingEntry ? { ...params.templatePendingDesks, [key]: remainingEntry } : null
    const settledRest = restPending ? settleTemplatePendingDesk({ weeks: nextWeeks, templatePendingDesks: restPending, key }) : null
    const nextTemplatePendingDesks = settledRest?.status === 'collapsed' ? settledRest.nextTemplatePendingDesks : (restPending ?? withoutKey())
    const stillPending = Boolean(nextTemplatePendingDesks[key] && hasTemplatePendingLowerContent(nextTemplatePendingDesks[key].lower))
    return {
      status: 'applied',
      nextWeeks: settledRest?.status === 'collapsed' ? settledRest.nextWeeks : nextWeeks,
      nextTemplatePendingDesks,
      ledgers: { ...params.ledgers, manualMakeupAdjustments, suppressedRegularLessonOccurrences, suppressedMakeupOrigins, scheduleCountAdjustments },
      collapsed: !stillPending,
      returnedCount: withdrawnMakeups.length,
      countAdjustedCount: countTargets.length,
      message: `下段(手入力)を採用しました${joinResultNotes([withdrawnNames ? `${withdrawnNames} を取り下げ` : '', duplicateRemoval.removed.length > 0 ? `${duplicateRemoval.removed.map((item) => `机 ${item.deskIndex + 1} のテンプレの ${params.resolveDisplayName(item.student.name)}`).join('・')} を外す` : '', withdrawnMakeups.length > 0 ? `未消化振替へ ${withdrawnMakeups.length}件` : '', countTargets.length > 0 ? `希望回数 −${countTargets.length}` : ''])}。${stillPending ? 'もう一方の席は保留のまま。' : teacherChoiceNote(nextTemplatePendingDesks)}`,
    }
  }

  // 下段の削除（生徒・メモ）
  const lowerIndex = params.lowerIndex ?? -1
  let nextEntry: TemplatePendingDesk
  let removedStudents: StudentEntry[] = []
  if (params.mode === 'delete-lower-student') {
    const removal = removeTemplatePendingLowerStudents(entry, [lowerIndex])
    if (removal.removed.length === 0) return { status: 'blocked', message: '下段の生徒が見つかりませんでした。' }
    nextEntry = removal.nextEntry
    removedStudents = removal.removed
  } else {
    const removal = removeTemplatePendingLowerMemo(entry, lowerIndex)
    if (!removal) return { status: 'blocked', message: '下段のメモが見つかりませんでした。' }
    nextEntry = removal
  }
  const disposal = disposeTemplatePendingLowerStudents({ ...params, students: removedStudents, cellDateKey: cell.dateKey, cellSlotNumber: cell.slotNumber })
  const updatedMap = { ...params.templatePendingDesks, [key]: nextEntry }
  const settled = settleTemplatePendingDesk({ weeks: params.weeks, templatePendingDesks: updatedMap, key })
  const nextWeeks = settled.status === 'collapsed' ? settled.nextWeeks : params.weeks
  // 同日移動の通常授業を下段から削除したときだけ Q26-1 と同じ判定で希望回数 −1（N-2）。
  const countAdjustment = applyDiscardedLowerSameDayMoveCountAdjustments(disposal.ledgers.scheduleCountAdjustments, removedStudents, cell.dateKey, nextWeeks)
  const ledgers = { ...disposal.ledgers, scheduleCountAdjustments: countAdjustment.scheduleCountAdjustments }
  const removedLabel = params.mode === 'delete-lower-student'
    ? `下段の ${templatePendingStudentNames(removedStudents, params.resolveDisplayName)} を削除しました${joinResultNotes([disposal.returnedCount > 0 ? '未消化へ戻す' : '', countAdjustment.count > 0 ? `希望回数 −${countAdjustment.count}` : ''])}。`
    : '下段のメモを削除しました。'
  if (settled.status === 'collapsed') {
    return {
      status: 'applied',
      nextWeeks,
      nextTemplatePendingDesks: settled.nextTemplatePendingDesks,
      ledgers,
      collapsed: true,
      returnedCount: disposal.returnedCount,
      countAdjustedCount: countAdjustment.count,
      message: settled.teacherPending ? `${removedLabel}${TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains}` : `${removedLabel}1 行に戻しました。`,
    }
  }
  // tp-64: 下段が講師だけになった（生徒の側は片づいた・講師の選択だけが残る）。
  if (isTemplatePendingTeacherOnly(nextEntry.lower)) {
    return {
      status: 'applied',
      nextWeeks,
      nextTemplatePendingDesks: updatedMap,
      ledgers,
      collapsed: true,
      returnedCount: disposal.returnedCount,
      countAdjustedCount: countAdjustment.count,
      message: `${removedLabel}${TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains}`,
    }
  }
  return {
    status: 'applied',
    nextWeeks,
    nextTemplatePendingDesks: updatedMap,
    ledgers,
    collapsed: false,
    returnedCount: disposal.returnedCount,
    countAdjustedCount: countAdjustment.count,
    message: settled.status === 'kept' ? `${removedLabel}${describeTemplatePendingCollapseFailure(settled.reason)}` : removedLabel,
  }
}

// N-2: 下段から捨てた同日移動の通常授業に Q26-1 と同じ希望回数の規則を当てる（判定は resolveDiscardedLowerSameDayMoveCountAdjustments・
// −1 の積み方は単発削除と同じ resolveDeletedStudentCountAccounting）。placementsAfter は操作後の週データ（保留中の下段は含まない）。
function applyDiscardedLowerSameDayMoveCountAdjustments(
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[],
  discarded: StudentEntry[],
  dateKey: string,
  placementsAfter: SlotCell[][],
) {
  const targets = resolveDiscardedLowerSameDayMoveCountAdjustments({ discardedLowerStudents: discarded, dateKey, placementsAfterDiscard: placementsAfter.flat() })
  let next = scheduleCountAdjustments
  for (const target of targets) next = resolveDeletedStudentCountAccounting(next, target.student, target.dateKey).nextAdjustments
  return { scheduleCountAdjustments: next, count: targets.length }
}
