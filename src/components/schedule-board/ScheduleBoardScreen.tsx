import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { compareStudentsByCurrentGradeThenName, formatStudentSelectionLabel, getReferenceDateKey, getStudentDisplayName, getTeacherDisplayName, isActiveOnDate, isExternalStudentRow, isStudentWithdrawnOnDate, resolveCurrentStudentGradeLabel, resolveScheduledStatus, resolveTeacherRosterStatus, type GradeCeiling, type StudentRow, type StudentWithdrawRemovedLesson, type TeacherRow } from '../basic-data/basicDataModel'
import { getJstTodayDateKey } from '../../utils/jstDate'
import type { AutoAssignRuleKey, AutoAssignRuleRow, AutoAssignTarget } from '../auto-assign-rules/autoAssignRuleModel'
import { isHiddenAutoAssignRule, resolveForbiddenPeriods, resolvePeriodPriorityOrder, resolveRuleCategory } from '../auto-assign-rules/autoAssignRuleModel'
import { isRegularLessonParticipantActiveOnDate, normalizeRegularLessonNote, resolveOperationalSchoolYear, type RegularLessonRow } from '../basic-data/regularLessonModel'
import { buildRegularLessonsFromTemplate, setTemplateEditorDeskTeacher, canSetTemplateEditorNoCompanion, clearTemplateEditorNoCompanion, resolveTemplateEditorMoveNoCompanionBlock, setTemplateEditorNoCompanion, buildRegularLessonTemplateWorkbook, buildTemplateBoardCells, convertTemplateCellsToTemplate, copyBoardCellsForTemplate, filterTemplateParticipantsForReferenceDate, listTemplateStartDatesFromWorkbook, normalizeRegularLessonTemplate, parseRegularLessonTemplateWorkbook, resolveTemplateDiffBaseline, type RegularLessonTemplate } from '../regular-template/regularLessonTemplate'
import { deriveStudentDeletionStockSummary, type StudentDeletionStockSummary } from '../basic-data/deleteGuard'
import type { ReopenSlotTarget, SpecialSessionRow } from '../special-data/specialSessionModel'
import { resolveEffectiveUnavailableSlots, resolveGroupClassParticipation, resolveLectureSubjectDuration, selectStudentFacingSpecialSessions } from '../special-data/specialSessionModel'
import { GroupAttendanceModal } from './GroupAttendanceModal'
import { useStableCallback } from '../../utils/useStableCallback'
import { startLongPressDragSession, type LongPressDragSession } from './longPressDrag'
import { bumpMemCounter } from '../../utils/memoryDiagnostics'
// 操作ログ(在庫が減る・記録が消える操作の監査記録)。詳細は src/utils/operationLog.ts。
import { recordOperationEvent } from '../../utils/operationLog'
import { recordAutoBoardChange, recordOperationTrace, summarizeBoardCommitForTrace, summarizeWeeksDiff } from '../../utils/operationTrace'
import { BoardGrid } from './BoardGrid'
import { BoardToolbar } from './BoardToolbar'
import { CursorFollowPreview } from './CursorFollowPreview'
import {
  buildLectureStockEntries,
  buildLectureStockKey,
  buildLecturePendingItemsByEntryKey,
  parseLectureStockKey,
  sumLectureStockRequestedCount,
  excludeWithdrawnStudentStockEntries,
  type LectureStockPendingItem,
} from './lectureStock'
import { cloneGroupClassEntryMap, groupClassBandTimeLabels, groupClassEntryKey, groupClassSubjects, normalizeGroupClassEntryMap, type GroupClassBand, type GroupClassEntry, type GroupClassEntryMap, type GroupClassSubject } from './groupClass'
import { buildOutstandingAbsenceEntries, buildMakeupStockEntries, buildMakeupStockKey, buildOriginToken, collectMakeupOriginDatesByKey, isClosedDate, isStockNeutralEditedMakeup, normalizeMakeupOriginMapKeys, normalizeManagedMakeupStockKey, parseOriginSlotNumberFromLabel, resolveDeletedLessonSuppressionOrigin, resolveMakeupStatusOriginToMaterialize, resolveRemainingOriginToken, resolveStoreMakeupOriginDate, toOutstandingMakeupOriginEntries, type MakeupStockEntry, type ManualMakeupOrigin } from './makeupStock'
import { resolveSelectedLecturePlacementItem, type LecturePlacementSelectionKey } from './lectureStockPlacement'
import { resolveClosedDayStudentPlacementBlock, resolveStudentMoveClosedDayBlock } from './closedDayPlacementGuard'
import { findStudentMoveSource, type StudentMoveSourceSeat } from './studentMoveSource'
import { defaultWeekIndex, getWeekStart, LESSON_TYPES_WITH_MINUTES, lessonTypeLabels, resolveLessonMinutesNoteSuffix, shiftDate, teacherTypeLabels } from './mockData'
import { packSortCellDesks, seatSortCells, type BoardSortMode } from './deskSort'
export { packSortCellDesks } from './deskSort'
import { boardSlotTimes } from './slotTimes'
import type { DeskCell, DeskLesson, EditedFromRegular, GradeLabel, HolidayStockReturnStamp, LessonType, SlotCell, StudentEntry, StudentStatusEntry, StudentStatusKind, SubjectLabel, TeacherType } from './types'
import { buildUniqueNameOwnerMap, isBoardStudentOwnedBy, PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE, PARENT_ABSENCE_TARGET_PENDING_LOWER_MESSAGE, resolveParentAbsenceTarget, shouldProcessParentAbsenceRequest, type ParentAbsenceRequest, type ParentAbsenceRequestResult, type ParentAbsenceTarget } from './parentAbsenceTarget'
import { buildStudentWithdrawSweepMessage, collectStudentWithdrawSweepTargets } from './studentWithdrawSweep'
import { buildAutoAssignResultMessage, buildHolidayReleaseResultMessage, buildWholeDayTransferResultMessage, joinResultNotes } from './boardResultMessages'
import { alignTeacherIdentityWithRemerge, buildFullySuppressedManagedDesk, resolveMovedTemplateLessonSubjectFromId, resolveTemplateLessonSubjectFromId, resolveTemplateLessonSubjectVariants, isSameTemplateStudent, studentHasManualMark, collectEditedFromRegularOccurrenceKeys, buildTemplateDiffConfirmDetail, buildTemplateDiffConfirmHeadline, buildTemplateDiffSavedHeadline, describeWholeDayTransferStockReason, formatTemplateDiffMonthDay, type TemplateDiffStudentNote, buildTemplateDiffSavedMessage, computePendingDeskCollapse, computeTemplateDiffApply, detachTemplateLessonWithoutTemplateStudents, isTemplateManagedLesson, resolveAdoptExistingCountAdjustments, resolveAdoptExistingWithdrawSeats, resolveDiscardedLowerSameDayMoveCountAdjustments, shouldSeatSurviveRemerge, stripTemplateScaffoldTeacherDesk, studentSubjectKey, TEMPLATE_DIFF_PREVIEW_BUSY_MESSAGE, buildTeacherAliasResolver, buildScheduleRegistrationSupersession, canClearDeletedTeacherTombstone, resolveSupersededQrDeskTeacherFields, doesDeletedTeacherTombstoneBlock, findQrTeacherDesksSupersededByTemplate, isTemplateDiffTeacherTombstone, isTemplateTeacherDeclinedAtDesk, isTeacherElsewhereInCell, resolveTemplateReportMode, type TeacherAliasResolver, type TemplateDiffApplySummary, type TemplateDiffTemplateCell } from './templateDiffApply'
import { appendTemplateTransferMakeupOrigin, buildWholeDayTransferHandledKey, collectOrphanedMakeups, collectOrphanedMakeupSuppressionKeys, collectReplacedTransferSeats, extendTemplateDiffSlotFilterWithCells, planSlotChangeTransferFollow, planFullDeskDisplacement, planWholeDayTransferPlacements, removeOrphanedMakeups, removeTemplateTransferMakeupOrigin, removeMovedSourceRecordsForWithdrawnMakeups } from './templateTransferFollow'
import { buildTemplateDefinitionDiffLines, clampTemplateEffectiveStartDateToToday, describeTemplateDiffScope, diffRegularLessonRowsBySlot, diffTemplateDefinitions, isCellInTemplateDiffScope, resolveDefaultTemplateDiffApplyScope, resolveDefaultTemplateEffectiveStartDate, resolveTemplateDiffSlotFilter, resolveTemplateSchoolYear, type TemplateDefinitionDiff, type TemplateDiffApplyScope, type TemplateDiffScopeNote, type TemplateDiffSlotFilter } from './templateDefinitionDiff'
import {
  clearTemplatePendingLowerSeatForAdopt,
  collectLiveStudentsElsewhereInCell,
  countTemplatePendingDesksOnBoard,
  buildTemplatePendingTeacherChoiceConfirm,
  computePendingTeacherChoice,
  describeTemplatePendingCollapseFailure,
  findTemplatePendingDeskEntry,
  hasTemplatePendingLowerContent,
  hasTemplatePendingLowerSeatContent,
  isTemplatePendingTeacherOnly,
  isTemplatePendingSeatLinked,
  removeTemplatePendingLowerMemo,
  removeTemplatePendingLowerStudents,
  resolveTemplatePendingDateBlockReason,
  resolveTemplatePendingBandSeat,
  resolveTemplatePendingLandingBlock,
  settleTemplatePendingDesk,
  settleTemplatePendingDesksAfterCommit,
  splitTemplatePendingLowerSeat,
  TEMPLATE_PENDING_MESSAGES,
  withTemplatePendingTeacherChoice,
} from './templatePendingResolution'
import { restoreTemplateDeskOrderWithMoves, type TemplateDeskTeacherLeftMove } from './templateDeskOrderRestore'
import { hasDeskSeatContent } from './teacherDragSource'
import { resolveOpenedPendingRowHighlight, type TemplatePendingPressedRow } from './templatePendingRowHighlight'
import { isManualOriginDeskTeacher, isManualOriginStudent, resolveMovedStudentOrigin, resolveStudentOrigin, stampPlacementOrigins } from './placementOrigin'
import { formatDeskTeacherLabel, hasRealDeskTeacher, isPinnedPlaceholderTeacherDesk } from '../../utils/deskTeacherLabel'
import { applyTemplateOriginRulesToManagedCell, collectSameDayMoveSourcesByDate, collectTemplateBlockersInCell, resolveSameDayMoveSourceSlot, resolveStudentOriginOnDate, resolveTemplateStudentBlock } from './templateConflictRules'
import { buildTemplateTeacherRestPredicate, computeToggleDeskTeacherRest, hasDeskTeacherRest, isTeacherRestedInCell, releaseTeacherRestInCellIfSameTeacherPlaced } from './teacherRest'
import { resolveManualTeacherAssignmentSource, setManualTeacherAssignment } from './deskTeacherAssignment'
import { applyChecklistPrepOps, checklistPrepNeedsTemplate, isChecklistPrepSequenceItemId, pickChecklistPrepProfileStudent, resolveChecklistPrepStep, shouldProcessChecklistPrepRequest, CHECKLIST_PREP_DESK_SHORTAGE_MESSAGE, CHECKLIST_PREP_JUMP_FAILED_MESSAGE, CHECKLIST_PREP_MAX_JUMPS, type ChecklistPrepRequest, type ChecklistPrepRequestProgress, type ChecklistPrepRequestResult } from './checklistPrep'
import type { ChecklistPrepFacts } from '../../utils/verificationChecklist'
import { buildChecklistPrepSequenceFailedMessage, buildChecklistPrepSequenceMessage, isChecklistPrepSequenceComplete, planChecklistPrepSequenceStep, recordChecklistPrepSequenceTemplateSaved, resolveChecklistPrepSequenceStartBlock, summarizeChecklistPrepSequenceProgress, type ChecklistPrepBoardOperations, type ChecklistPrepSequenceState } from './checklistPrepSequence'
import { buildChecklistPrepCleanupMessage, buildChecklistPrepDoneMessage, buildChecklistPrepTemplateFailedMessage, completeChecklistPrepFacts, isChecklistPrepStudent, planChecklistPrepCleanup, prepareChecklistPrepTemplateSave, resolveChecklistPrepCleanupBlock, resolveChecklistPrepCleanupEffectiveStartDate, resolveChecklistPrepTemplatePhaseBlock, resolveChecklistPrepTemplatePhaseTiming, CHECKLIST_PREP_CLEANUP_NOTHING_MESSAGE, type ChecklistPrepTemplatePhase, type ChecklistPrepTemplateSaveResult } from './checklistPrepTemplate'
import { isDevelopmentClassroom } from '../../utils/developmentClassroom'
import { buildTemplatePendingDeskKey, buildTemplatePendingDesksPayload, cloneTemplatePendingDeskMap, collectTemplatePendingDeskIdsInCell, hasTemplatePendingDesks, normalizeTemplatePendingDeskMap, parseTemplatePendingDeskKey, placeIntoPendingLower, pruneTemplatePendingDesksOnOrAfter, resolveTemplateDiffApplyActive, type TemplatePendingDesk, type TemplatePendingDeskMap, type TemplatePendingLower, collectTemplatePendingLowerTeacherNames, isTemplateFollowDisplacedOrigin } from './templatePendingDesks'
import { buildTemplatePendingList, type TemplatePendingListRow } from './templatePendingList'
import { appendWholeDayTransferPair, applyWholeDayTransferPairToManagedCell, buildWholeDayPairTargetRecordLookup, type WholeDayPairTargetRecordLookup, isWholeDayPairSourceOwnEntry, settleWholeDayPairBlockedRecords, stripWholeDayPairOwnEntries, type WholeDayPairTargetBlockResolver, cellsHaveNonDerivedStatusEntries, deriveWholeDayPairSourceRecords, findWholeDayTransferPairForDate, isWholeDayPairExpandedStudent, parseWholeDayTransferPairs, removeWholeDayTransferPair, resolveWholeDayTransferPairWeekdayBlock, stripWholeDayPairDerivedRecords, type WholeDayTransferPair } from './wholeDayTransferPair'
import { extractWholeDayTransferDisplacedMemos, extractWholeDayTransferDisplacedStudents, placeWholeDayTransferDisplacedMemos, placeWholeDayTransferDisplacedStudents, summarizeWholeDayTransferDisplaced, type WholeDayTransferDisplacedMemo, type WholeDayTransferDisplacedMemoOutcome, type WholeDayTransferDisplacedStudent } from './wholeDayTransferDisplaced'
import type { ClassroomSettings, StudentScheduleRequest, TeacherAutoAssignItem, TeacherAutoAssignRequest } from '../../App'
import type { ManualLectureStockOrigin, PersistedBoardState, ScheduleCountAdjustmentEntry } from '../../types/appState'
import type { PairConstraintRow } from '../../types/pairConstraint'
import { resolvePairConstraintCategory } from '../../types/pairConstraint'
import { exportBoardPdf, exportBoardPdfSelection, exportTemplateOverwriteReport, resolveTemplateOverwriteReportLabels } from '../../utils/pdf'
import { waitForNextPaint } from '../../utils/waitForNextPaint'
import { buildTemplateDuplicateStudentsMessage, findTemplateDuplicateStudents } from './templateEditorGuards'
import { buildBoardPrintGrid, buildBoardPrintTitle, type BoardPrintSelection } from '../../utils/boardPrintSelection'
import { BoardPrintSelectionModal } from './BoardPrintSelectionModal'
import { BusyOverlay } from '../common/BusyOverlay'
import { generateQrSvg } from '../../utils/qrcode'
import { buildCombinedRegularLessonsFromHistory, formatWeeklyScheduleTitle, openAllScheduleHtml, openStudentScheduleHtml, openTeacherScheduleHtml, syncStudentScheduleHtml, syncTeacherScheduleHtml, type SerializedOutstandingMakeupOrigin } from '../../utils/scheduleHtml'
import { findScheduleViewMoveSource, findScheduleViewTargetCell, resolveScheduleViewTargetSeat, type ScheduleViewMoveSeat, type ScheduleViewMoveSource } from '../schedule-view/scheduleViewMove'
import { allStudentSubjectOptions, getSelectableStudentSubjectsForGrade, resolveDisplayedSubjectForGrade, resolveEnrollmentYearFromBirthDateParts, resolveGradeLabelFromBirthDate } from '../../utils/studentGradeSubject'
import { isFeatureEnabledForClassroom } from '../../utils/featureRollout'
import { applyTemplateNoCompanionMark, isSeatClosedByNoCompanion, NO_COMPANION_SEAT_BLOCKED_MESSAGE, wouldPlacementBreakNoCompanion } from './noCompanion'
import { isDateAssignableForLectureItem, isLectureOutsideAllowedPeriods, resolveCrossSessionAssignableSessions } from './lectureCrossSessionAssign'
import { resolveStudentLecturePeriod, type LecturePeriod } from '../special-data/lectureGradePeriods'
import { SearchableSelect } from '../common/SearchableSelect'
import { buildScheduleLessonHistoryResultMessage, formatLessonHistoryErrorMessage, isLessonHistoryClassroomMismatch, LESSON_HISTORY_CLASSROOM_MISMATCH_ERROR, parseScheduleLessonHistoryRequestMessage, type ScheduleLessonHistoryResultMessage } from '../../utils/lessonHistoryMessage'
import { fetchStudentLessonHistoryViaFunction } from '../../integrations/firebase/adminFunctions'

const boardDayLabels = ['月', '火', '水', '木', '金', '土', '日'] as const
const calendarDayLabels = ['日', '月', '火', '水', '木', '金', '土'] as const
// コマ時間の定義は slotTimes.ts が正本(配布用共有画面と共通)。ここで再定義しない。

// テンプレモードで BoardGrid に渡す安定した空配列（毎レンダリングの新規 [] を避け memo を効かせる）
const EMPTY_SPECIAL_PERIODS: Array<{ id: string; label: string; startDate: string; endDate: string }> = []

type MakeupOriginMap = Record<string, ManualMakeupOrigin[]>
type LectureStockCountMap = Record<string, number>

// 手動テスト No.131(2026-08-29): ストック由来講習の「削除」は2本の帳簿を動かす
// (undo対象の在庫台帳 manualLectureStockCounts と、undo**対象外**の提出データ subjectSlots)。
// undo が盤面と在庫台帳だけを戻すと、undo のたびに講習の希望数が1ずつ静かに欠損していた。
// 提出データ(specialSessions)は QR 提出などの並行更新があるため履歴スナップショットで丸ごと復元できない
// (INV-07: 提出の確定不変を壊す)。代わりに「その操作が subjectSlots に行った差分(delta)」を履歴エントリへ
// 記録し、undo は逆適用・redo は順適用する(差分適用なら並行更新と可換で、丸ごと上書きより安全)。
export type SpecialSessionSubjectDelta = {
  sessionId: string
  studentId: string
  subject: string
  delta: number
}

export type HistoryEntry = {
  weeks: SlotCell[][]
  weekIndex: number
  selectedCellId: string
  selectedDeskIndex: number
  holidayDates: string[]
  forceOpenDates: string[]
  suppressedRegularLessonOccurrences: string[]
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  fallbackMakeupStudents: Record<string, { studentName: string; displayName: string; subject: string }>
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string }>
  // この履歴対の操作が提出データ subjectSlots に行った差分。undo が逆適用・redo が順適用し、
  // undo⇄redo でエントリ間を引き継ぐ(上の SpecialSessionSubjectDelta のコメント参照)。
  specialSessionSubjectDelta?: SpecialSessionSubjectDelta
  // テンプレ差分反映の保留マップ（spec-template-behavior Q24-3・Q26-6）。戻す/やり直しで盤面と一緒に戻す。
  // 省略された履歴エントリ（テストの固定値など）は「保留なし」として扱う。
  templatePendingDesks?: TemplatePendingDeskMap
}

type StockPanelsRestoreState = {
  lecture: boolean
  makeup: boolean
}

type StudentMenuState = {
  cellId: string
  deskIndex: number
  studentIndex: number
  x: number
  y: number
  mode: 'root' | 'edit' | 'memo' | 'empty' | 'add' | 'trial'
}

type TeacherMenuState = {
  cellId: string
  deskIndex: number
  x: number
  y: number
  selectedTeacherName: string
}

// spec-group-lesson §A/§B: 集団授業セルのクリックメニュー。
// subject-pick=空セルの科目選択、subject-actions=科目入りセルの「出席者一覧/削除」、teacher=講師選択。
type GroupClassMenuState = {
  kind: 'subject-pick' | 'subject-actions' | 'teacher'
  dateKey: string
  band: GroupClassBand
  x: number
  y: number
}

type TemplateSaveConfirmState = {
  mode: 'overwrite'
  template: RegularLessonTemplate
  // 機能フラグ templateDiffApply が ON の教室だけ: 差分反映を試し実行した件数（spec-template-behavior Q32-1）。
  // 保存本体と同じ関数（computeTemplateDiffApplyForBoard）・同じ入力で数える＝確認文と保存結果が食い違わない。
  diffSummary?: TemplateDiffApplySummary
  /** 2026-10-21: 確認の画面に出す生徒ごとの理由（試し実行の結果・名前つき）。 */
  studentNotes?: TemplateDiffStudentNote[]
  // Q39（オーナー案 2026-10-14・Issue #75）: 前回保存したテンプレとの差（変更点一覧）と、突き合わせる範囲（変えたコマだけ／すべて）。
  // 絞り込み（slotFilter）そのものは持たず、試し実行も保存本体も同じ計画関数（buildTemplateDiffSavePlan）が applyScope から作り直す
  // （Q32-1 と同じ流儀＝確認文と保存結果が食い違わない）。todayKey は過去日の警告用（Q39-5）。
  definitionDiff?: TemplateDefinitionDiff
  applyScope?: TemplateDiffApplyScope
  scopeNote?: TemplateDiffScopeNote
  /** 「変えたコマだけ」で突き合わせるコマ数（テンプレで変えたコマ ∪ 盤面の行との差）。ラジオの表示用。 */
  scopedSlotCount?: number
  todayKey?: string
}

type PopoverPositionParams = {
  anchorX: number
  anchorY: number
  viewportWidth: number
  viewportHeight: number
  popoverWidth: number
  popoverHeight: number
  offsetX?: number
  offsetY?: number
  minLeft?: number
  minTop?: number
  rightMargin?: number
  bottomMargin?: number
}

type StudentMenuPositionParams = {
  menu: Pick<StudentMenuState, 'x' | 'y' | 'mode'> | null
  viewportWidth: number
  viewportHeight: number
  popoverWidth: number
  popoverHeight: number
}

type EditStudentDraft = {
  subject: SubjectLabel
  lessonType: LessonType
  teacherType: TeacherType
  noteSuffix: string
}

type AddExistingStudentDraft = {
  studentId: string
  subject: SubjectLabel
  lessonType: LessonType
  noteSuffix: string
  specialSessionId: string
}

type TrialStudentDraft = {
  name: string
  grade: GradeLabel
  subject: SubjectLabel
}

type FallbackMakeupStudent = {
  studentName: string
  displayName: string
  subject: string
}

type GroupedMakeupStockEntry = {
  key: string
  stockStudentKey: string
  studentId: string | null
  displayName: string
  balance: number
  nextPlacementEntry: MakeupStockEntry | null
  title?: string
}

type GroupedLectureStockEntry = {
  key: string
  studentKey: string
  studentId: string | null
  displayName: string
  sessionId?: string
  sessionLabel?: string
  requestedCount: number
  nextPlacementEntry: { subject: SubjectLabel; sessionId?: string } | null
  title?: string
}

type TemplateEditDraft = {
  studentId: string
  subject: SubjectLabel
  note: string
}

type TemplateAddDraft = {
  studentId: string
  subject: SubjectLabel
  note: string
}

type TemplateHistoryEntry = {
  cells: SlotCell[]
}

type AutoAssignScorePart = {
  label: string
  value: number
  detail: string
  applicable?: boolean
  satisfied?: boolean
}

export type MakeupAutoAssignPendingItem = {
  subject: SubjectLabel
  makeupSourceDate?: string
  makeupSourceLabel?: string
  makeupSourceReasonLabel?: string
}

// 講習・振替の自動割振候補は matchedItem の型だけが異なる。規則評価の共有(下記
// findBestAutoAssignCandidate)で同一構造を扱うため、共通のジェネリックを正本にする。
type AutoAssignCandidate<TItem> = {
  weekIndex: number
  cell: SlotCell
  deskIndex: number
  studentIndex: number
  desk: DeskCell
  teacher: TeacherRow
  matchedItem: TItem
  scoreVector: number[]
  scoreParts: AutoAssignScorePart[]
}

type LectureAutoAssignCandidate = AutoAssignCandidate<LectureStockPendingItem>
type MakeupAutoAssignCandidate = AutoAssignCandidate<MakeupAutoAssignPendingItem>

type AutoAssignCandidateSearchResult<TItem> = {
  bestCandidate: AutoAssignCandidate<TItem> | null
  topCandidates: AutoAssignCandidate<TItem>[]
  evaluatedCandidateCount: number
}

type LectureAutoAssignCandidateSearchResult = AutoAssignCandidateSearchResult<LectureStockPendingItem>

// 振替ストック(科目別 raw)を「振るい順(古い origin から・balance 個)」で自動割振の pending items に展開する。
// 各 item は固定の振替元(makeupSourceDate/Label/ReasonLabel)を持ち、配置で1つ消費するたびに次の origin を使う。
// 回帰防止: balance を超えて生成しない(= 盤面再計算ベースの残数を超えて置かない保証)。
export function buildMakeupAutoAssignPendingItems(
  rawEntries: Array<Pick<MakeupStockEntry,
    'subject' | 'balance' | 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'>>,
): MakeupAutoAssignPendingItem[] {
  const items: MakeupAutoAssignPendingItem[] = []
  for (const raw of rawEntries) {
    const count = Math.max(0, raw.balance)
    for (let index = 0; index < count; index += 1) {
      items.push({
        subject: raw.subject as SubjectLabel,
        makeupSourceDate: raw.remainingOriginDates[index] ?? raw.nextOriginDate ?? undefined,
        makeupSourceLabel: raw.remainingOriginLabels[index] ?? raw.nextOriginLabel ?? undefined,
        makeupSourceReasonLabel: raw.remainingOriginReasonLabels[index] ?? raw.nextOriginReasonLabel ?? undefined,
      })
    }
  }
  return items
}

type AutoAssignDebugReport = {
  title: string
  // ルール対応率の各行（例: "科目対応講師: 100% (3/3)"）
  complianceLines: string[]
  // 割り振れなかったコマ数（0 のときは「割り当て不可」メッセージを出さない）
  unassignedCount: number
}

type LectureConstraintGroupKey = 'two-students' | 'lesson-limit' | 'lesson-pattern' | 'day-spacing' | 'time-preference' | 'subject-diversity'
type StockActionModalState =
  | { type: 'lecture'; entryKey: string }
  | { type: 'makeup'; entryKey: string }

type MakeupStockOriginItem = {
  rawEntryKey: string
  originIndex: number
  date: string
  /** 同じ日付が2件並ぶ（同日同科目2コマ）ときに行を区別するための時限。不明なら null。 */
  slotNumber: number | null
  label: string
  reasonLabel: string
  subject: string
}
type InteractionSurface = 'board' | 'student' | 'teacher'

const editableSubjects: SubjectLabel[] = allStudentSubjectOptions
const editableLessonTypes: LessonType[] = ['extra', 'regular', 'makeup', 'special']
const editableTeacherTypes: TeacherType[] = ['normal', 'substitute', 'outside']
const interactionLockStorageKey = 'schedule-shared:interaction-lock'
const interactionLockStaleMs = 5000
const forcedAutoAssignRuleKeys = new Set<AutoAssignRuleKey>(['forbidFirstPeriod', 'regularTeachersOnly', 'subjectCapableTeachersOnly'])
const lectureConstraintGroupDefinitions: Array<{ key: LectureConstraintGroupKey; orderKey: AutoAssignRuleKey; ruleKeys: AutoAssignRuleKey[] }> = [
  { key: 'two-students', orderKey: 'preferTwoStudentsPerTeacher', ruleKeys: ['preferTwoStudentsPerTeacher'] },
  { key: 'lesson-limit', orderKey: 'maxOneLesson', ruleKeys: ['maxOneLesson', 'maxTwoLessons', 'maxThreeLessons'] },
  { key: 'lesson-pattern', orderKey: 'allowTwoConsecutiveLessons', ruleKeys: ['allowTwoConsecutiveLessons', 'requireBreakBetweenLessons', 'connectRegularLessons'] },
  { key: 'day-spacing', orderKey: 'preferDateConcentration', ruleKeys: ['preferDateConcentration', 'preferNextDayOrLater'] },
  { key: 'time-preference', orderKey: 'preferLateAfternoon', ruleKeys: ['preferLateAfternoon'] },
  { key: 'subject-diversity', orderKey: 'diversifySubjects', ruleKeys: ['diversifySubjects'] },
]
const gradeCeilingOrder: Record<GradeCeiling, number> = { 小: 1, 中: 2, 高1: 3, 高2: 4, 高3: 5 }

function resolveGradeCeiling(grade: GradeLabel): GradeCeiling {
  if (grade.startsWith('小')) return '小'
  if (grade.startsWith('中')) return '中'
  return grade as GradeCeiling
}

export function canTeacherHandleStudentSubject(teacher: TeacherRow, subject: SubjectLabel, grade: GradeLabel) {
  const studentGradeCeiling = resolveGradeCeiling(grade)
  return teacher.subjectCapabilities.some((capability) => (
    (
      capability.subject === subject
      || ((capability.subject === '数' || capability.subject === '算') && (subject === '数' || subject === '算'))
      || (subject === '算国' && (capability.subject === '国' || capability.subject === '数' || capability.subject === '算'))
      || (subject === '理社' && (capability.subject === '理' || capability.subject === '社'))
      || ((subject === '生' || subject === '物' || subject === '化') && capability.subject === '理')
    )
    && gradeCeilingOrder[capability.maxGrade] >= gradeCeilingOrder[studentGradeCeiling]
  ))
}

function matchesAutoAssignTarget(target: AutoAssignTarget, studentId: string, studentGrade: GradeLabel) {
  if (target.type === 'all') return true
  if (target.type === 'grade') return target.grade === studentGrade
  return target.studentIds.includes(studentId)
}

// 非表示ルール（登校日集約/分散）は対象設定が残っていても適用しない（画面から外せないため）。
export function isAutoAssignRuleApplicable(rule: AutoAssignRuleRow | undefined, studentId: string, studentGrade: GradeLabel) {
  if (!rule || isHiddenAutoAssignRule(rule.key) || rule.targets.length === 0) return false
  if (rule.excludeTargets.some((target) => matchesAutoAssignTarget(target, studentId, studentGrade))) return false
  return rule.targets.some((target) => matchesAutoAssignTarget(target, studentId, studentGrade))
}

// 性能最適化(挙動不変): isApplicable は isAutoAssignRuleApplicable と同値のメモ化版を注入するための引数。
// 既定値は従来の直接呼び出しで、判定結果は注入有無で変わらない。
export function isSubjectCapabilityConstraintApplicable(autoAssignRuleByKey: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  return isApplicable(autoAssignRuleByKey.get('subjectCapableTeachersOnly'), studentId, studentGrade)
}

// 講習(special)が講習期間外のコマに置かれているか(絶対制約「講習期間内割振」の違反判定)。
export function isLectureOutsideSessionPeriod(dateKey: string, session: { startDate: string; endDate: string } | null | undefined): boolean {
  if (!session) return false
  return dateKey < session.startDate || dateKey > session.endDate
}

// 生徒の出席不可コマに授業が置かれているか(絶対制約「出席可能コマのみ」の違反判定)。slotKey = `${dateKey}_${slotNumber}`。
export function isStudentUnavailableAtSlot(unavailableSlots: Set<string> | null | undefined, slotKey: string): boolean {
  return Boolean(unavailableSlots?.has(slotKey))
}

// 講習コマの講師選択セレクターに付ける出席可否記号(オーナー要望 2026-07-09・全教室)。
// そのコマの日が講習期間内(いずれかの specialSession の [startDate,endDate] に含まれる)で、
// かつその講師が出席不可コマを提出済み(countSubmitted=true)のときのみ記号を返す:
//   - 出席可能(その slot が unavailableSlots に無い) → '○'
//   - 出席不可(その slot が unavailableSlots に有る) → '×'
// 未提出(teacherInputs 無し / countSubmitted=false)や講習期間外は '' (記号なし)。
// 講習期間は重複不可(spec A3)なので該当セッションは高々1つ。slotKey = `${dateKey}_${slotNumber}`。
export function resolveTeacherLectureSlotMark(params: {
  specialSessions: SpecialSessionRow[]
  teacherId: string
  dateKey: string
  slotNumber: number
}): '○' | '×' | '' {
  const { specialSessions, teacherId, dateKey, slotNumber } = params
  const session = specialSessions.find((entry) => !isLectureOutsideSessionPeriod(dateKey, entry))
  if (!session) return ''
  const input = session.teacherInputs[teacherId]
  if (!input || !input.countSubmitted) return ''
  const slotKey = `${dateKey}_${slotNumber}`
  // 実効不可で判定する: 「出席可能に変更」(reopenedSlots・黄色)済みのコマは ○(可能)扱い(2026-07-18)。
  return resolveEffectiveUnavailableSlots(input).includes(slotKey) ? '×' : '○'
}

// ==== 「後から出席可能に変更」(黄色コマ・2026-07-18 塚田先生要望) ====
// 生徒の配置/移動/入替/手動追加/日程表D&Dが「実効不可コマ」に着地するとき、確認ダイアログで承認を取り、
// 承認されたコマを reopenedSlots(出席可能に変更)へラチェット追記するための純関数群。
// 判定は必ず実効不可(unavailableSlots − reopenedSlots)の集合で行う(変換済みコマは再確認しない)。

export type ReopenPlacementCheck = {
  managedStudentId: string | null | undefined
  displayName: string
  dateKey: string
  slotNumber: number
}

export type ReopenTargetWithLabel = ReopenSlotTarget & { displayName: string; dateKey: string; slotNumber: number }

// 着地コマの一覧から「黄色化(=確認)が必要」なものを抽出する。studentUnavailableSlotsById は実効不可の集合。
export function collectReopenTargetsForPlacements(params: {
  placements: ReopenPlacementCheck[]
  studentUnavailableSlotsById: Map<string, Set<string>>
}): ReopenTargetWithLabel[] {
  const results: ReopenTargetWithLabel[] = []
  const seen = new Set<string>()
  for (const placement of params.placements) {
    if (!placement.managedStudentId) continue
    const slotKey = `${placement.dateKey}_${placement.slotNumber}`
    if (!params.studentUnavailableSlotsById.get(placement.managedStudentId)?.has(slotKey)) continue
    const dedupeKey = `${placement.managedStudentId}|${slotKey}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    results.push({
      personType: 'student',
      personId: placement.managedStudentId,
      slotKey,
      displayName: placement.displayName,
      dateKey: placement.dateKey,
      slotNumber: placement.slotNumber,
    })
  }
  return results
}

export function buildReopenConfirmMessage(targets: Array<Pick<ReopenTargetWithLabel, 'displayName' | 'dateKey' | 'slotNumber'>>): string {
  const formatSlotLabel = (dateKey: string, slotNumber: number) => {
    const [, month, day] = dateKey.split('-')
    return `${Number(month)}/${Number(day)} ${slotNumber}限`
  }
  const labels = targets.map((target) => `${target.displayName}: ${formatSlotLabel(target.dateKey, target.slotNumber)}`)
  // 2 行（オーナー指示 2026-10-25）。戻せない注意だけは残す。
  return `出席不可で提出されたコマへの配置です（${labels.join('、')}）。\nこのコマを「出席可能(黄色)」に変えて配置しますか？（不可には戻せません）`
}

// 移動/入れ替えの着地コマを列挙する(移動生徒→移動先、入れ替え相手→移動元)。
// computeStudentMove の分岐・順序は変更しない(回帰防止)。着地が「今いるコマと同じ」場合は対象外
// (既存配置の置き直しで確認を出さない=リリース時の既存配置は自動変換しない・オーナー確定 2026-07-18)。
export function collectStudentMoveLandingPlacements(params: {
  weeks: SlotCell[][]
  cells: SlotCell[]
  movingStudentId: string
  cellId: string
  deskIndex: number
  studentIndex: number
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
  /** 移動元として選んだ席（同じ id の授業が 2 つあっても選んだ方の着地で確認する・findStudentMoveSource）。 */
  sourceSeat?: StudentMoveSourceSeat | null
}): ReopenPlacementCheck[] {
  const { weeks, cells, movingStudentId, cellId, deskIndex, studentIndex, managedStudentByAnyName, resolveBoardStudentDisplayName } = params
  const targetCell = cells.find((cell) => cell.id === cellId)
  if (!targetCell) return []

  const resolveManagedId = (entry: StudentEntry): string | null => {
    if (entry.managedStudentId) return entry.managedStudentId
    const byName = managedStudentByAnyName.get(entry.name) ?? managedStudentByAnyName.get(resolveBoardStudentDisplayName(entry.name))
    return byName?.id ?? null
  }

  // 移動元は computeStudentMove と同じ権威関数で決める（選んだ席・無ければ id で最初の授業）。
  const movingSource = findStudentMoveSource(weeks.flat(), movingStudentId, params.sourceSeat)
  const movingEntry: StudentEntry | null = movingSource?.student ?? null
  const sourceCell: SlotCell | null = movingSource?.cell ?? null

  const placements: ReopenPlacementCheck[] = []
  const isSameSlot = (left: SlotCell | null, right: SlotCell) => Boolean(left && left.dateKey === right.dateKey && left.slotNumber === right.slotNumber)
  if (movingEntry && !isSameSlot(sourceCell, targetCell)) {
    placements.push({
      managedStudentId: resolveManagedId(movingEntry),
      displayName: resolveBoardStudentDisplayName(movingEntry.name),
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
    })
  }
  const swapPartner = targetCell.desks[deskIndex]?.lesson?.studentSlots[studentIndex] ?? null
  if (swapPartner && swapPartner.id !== movingStudentId && sourceCell && !isSameSlot(sourceCell, targetCell)) {
    placements.push({
      managedStudentId: resolveManagedId(swapPartner),
      displayName: resolveBoardStudentDisplayName(swapPartner.name),
      dateKey: sourceCell.dateKey,
      slotNumber: sourceCell.slotNumber,
    })
  }
  return placements
}

export type LessonPatternRuleKey = 'allowTwoConsecutiveLessons' | 'requireBreakBetweenLessons' | 'connectRegularLessons'
export type LessonPatternOccurrence = { occurrenceKey: string; slotNumber: number; lessonType: LessonType }

// 授業パターン系ルール(2コマ連続 / 一コマ空け / 通常連結)の違反占有コマを算出する純粋関数。
// executeMoveStudent 同様、巨大な警告 useMemo のインライン判定を挙動不変で切り出してテスト可能にする。
// 戻り値 = 警告対象 occurrenceKey の配列(空=違反なし)。同日2コマ未満は常に空(回帰: 一コマだけなら一コマ空け違反を出さない)。
export function resolveLessonPatternWarnings(sameDayOccurrences: LessonPatternOccurrence[], ruleKey: LessonPatternRuleKey): string[] {
  if (sameDayOccurrences.length < 2) return []

  const occurrencesWithAdjacentLesson = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && Math.abs(entry.slotNumber - other.slotNumber) === 1))
  const occurrencesWithOneSlotBreak = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && Math.abs(entry.slotNumber - other.slotNumber) === 2))
  const occurrencesAdjacentToRegularLesson = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && other.lessonType === 'regular' && Math.abs(entry.slotNumber - other.slotNumber) === 1))

  if (ruleKey === 'allowTwoConsecutiveLessons' && occurrencesWithAdjacentLesson.length === 0) {
    return sameDayOccurrences.map((entry) => entry.occurrenceKey)
  }
  if (ruleKey === 'requireBreakBetweenLessons') {
    if (occurrencesWithAdjacentLesson.length > 0) {
      return occurrencesWithAdjacentLesson.map((entry) => entry.occurrenceKey)
    }
    if (occurrencesWithOneSlotBreak.length === 0) {
      return sameDayOccurrences.map((entry) => entry.occurrenceKey)
    }
  }
  if (ruleKey === 'connectRegularLessons' && occurrencesAdjacentToRegularLesson.length === 0) {
    return sameDayOccurrences.map((entry) => entry.occurrenceKey)
  }
  return []
}

// 科目分散ルール(diversifySubjects): 同日の隣接コマ(±1時限)に同じ科目の授業(通常・講習・振替を問わず)があるか。
// 自動割振スコアで「隣接同一科目」の候補を不利にするための純粋判定。
export function hasAdjacentSameSubjectLesson(
  existingLessons: Array<{ slotNumber: number; subject: SubjectLabel }>,
  slotNumber: number,
  subject: SubjectLabel,
): boolean {
  return existingLessons.some((lesson) => Math.abs(lesson.slotNumber - slotNumber) === 1 && lesson.subject === subject)
}

export type SubjectDiversityOccurrence = { occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }

// 科目分散ルールの違反占有コマを算出する純粋関数(盤面警告用)。
// 隣接(±1時限)に同一科目の授業(通常含む)があるコマのうち、割振り対象(通常授業以外)だけを警告する。
// 通常授業はコマ表テンプレ由来の固定配置のため違反扱いしない(指定時限禁止・通常講師のみと同じ扱い)。
export function resolveSubjectDiversityWarnings(sameDayOccurrences: SubjectDiversityOccurrence[]): string[] {
  if (sameDayOccurrences.length < 2) return []
  return sameDayOccurrences
    .filter((entry) => entry.lessonType !== 'regular')
    .filter((entry) => sameDayOccurrences.some((other) => (
      other.occurrenceKey !== entry.occurrenceKey
      && other.subject === entry.subject
      && Math.abs(other.slotNumber - entry.slotNumber) === 1
    )))
    .map((entry) => entry.occurrenceKey)
}

function compareScoreVectors(left: number[], right: number[]) {
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

export function buildForcedConstraintScoreParts(params: {
  firstPeriodRuleApplied: boolean
  firstPeriodPreferred: boolean
  subjectCapableRuleApplied: boolean
  subjectCapablePreferred: boolean
  regularTeacherRuleApplied: boolean
  regularTeacherPreferred: boolean
}) {
  const forcedScores = [
    params.firstPeriodPreferred ? 1 : 0,
    params.subjectCapablePreferred ? 1 : 0,
    params.regularTeacherPreferred ? 1 : 0,
  ]
  return [
    {
      label: '絶対事項合計',
      value: forcedScores.reduce((total, score) => total + score, 0),
      detail: '指定時限回避・科目対応・通常担当講師の合計',
    },
    {
      // ⑧: デバッグレポート集計ラベル(autoAssignDebugLabelOrder)と一致させる（旧「1限回避」）。
      label: '指定時限回避',
      value: forcedScores[0] ?? 0,
      detail: !params.firstPeriodRuleApplied ? '対象ルールなし' : params.firstPeriodPreferred ? '満たす' : '指定時限のため優先度低め',
      applicable: params.firstPeriodRuleApplied,
      satisfied: params.firstPeriodRuleApplied ? params.firstPeriodPreferred : false,
    },
    {
      label: '科目対応講師',
      value: forcedScores[1] ?? 0,
      detail: !params.subjectCapableRuleApplied ? '対象ルールなし' : params.subjectCapablePreferred ? '満たす' : '科目対応外のため優先度低め',
      applicable: params.subjectCapableRuleApplied,
      satisfied: params.subjectCapableRuleApplied ? params.subjectCapablePreferred : false,
    },
    {
      label: '通常担当講師',
      value: forcedScores[2] ?? 0,
      detail: !params.regularTeacherRuleApplied ? '対象ルールなし' : params.regularTeacherPreferred ? '満たす' : '通常担当外',
      applicable: params.regularTeacherRuleApplied,
      satisfied: params.regularTeacherRuleApplied ? params.regularTeacherPreferred : false,
    },
  ]
}

function compareAutoAssignCandidateOrder<T extends { scoreVector: number[]; cell: SlotCell; deskIndex: number; studentIndex: number }>(left: T, right: T) {
  const scoreCompare = compareScoreVectors(left.scoreVector, right.scoreVector)
  if (scoreCompare !== 0) return scoreCompare

  const dateCompare = left.cell.dateKey.localeCompare(right.cell.dateKey)
  if (dateCompare !== 0) return dateCompare
  if (left.cell.slotNumber !== right.cell.slotNumber) return left.cell.slotNumber - right.cell.slotNumber
  if (left.deskIndex !== right.deskIndex) return left.deskIndex - right.deskIndex
  return left.studentIndex - right.studentIndex
}

function createInteractionLockToken(surface: InteractionSurface) {
  return `${surface}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function parseInteractionLockOwner(rawValue: string | null): InteractionSurface | null {
  if (!rawValue) return null

  try {
    const parsed = JSON.parse(rawValue) as { owner?: unknown; updatedAt?: unknown }
    if (parsed.owner !== 'board' && parsed.owner !== 'student' && parsed.owner !== 'teacher') return null
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Number(parsed.updatedAt)
    if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > interactionLockStaleMs) return null
    return parsed.owner
  } catch {
    return null
  }
}

function readInteractionLockPayload() {
  if (typeof window === 'undefined') return null

  try {
    const rawValue = window.localStorage.getItem(interactionLockStorageKey)
    if (!rawValue) return null
    const parsed = JSON.parse(rawValue) as { owner?: unknown; token?: unknown; updatedAt?: unknown }
    if (parsed.owner !== 'board' && parsed.owner !== 'student' && parsed.owner !== 'teacher') return null
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Number(parsed.updatedAt)
    if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > interactionLockStaleMs) return null
    return {
      owner: parsed.owner,
      token: typeof parsed.token === 'string' ? parsed.token : '',
      updatedAt,
    }
  } catch {
    return null
  }
}

function writeInteractionLockPayload(payload: { owner: InteractionSurface; token: string; updatedAt: number } | null) {
  if (typeof window === 'undefined') return

  try {
    if (!payload) {
      window.localStorage.removeItem(interactionLockStorageKey)
      return
    }
    window.localStorage.setItem(interactionLockStorageKey, JSON.stringify(payload))
  } catch {
    // Ignore storage failures and keep the UI usable.
  }
}

function getInteractionSurfaceLabel(surface: InteractionSurface) {
  if (surface === 'student') return '生徒日程表'
  if (surface === 'teacher') return '講師日程表'
  return 'コマ表'
}

function resolveLectureConstraintGroupOrder(rules: AutoAssignRuleRow[]) {
  return lectureConstraintGroupDefinitions
    .map((group) => {
      const orderIndex = rules.findIndex((rule) => rule.key === group.orderKey)
      // 新ルール追加(例: 科目分散)より前に保存された rules 配列にキーが無い場合は最下位に置く(-1 だと最上位に化けるため)。
      return { ...group, orderIndex: orderIndex < 0 ? Number.MAX_SAFE_INTEGER : orderIndex }
    })
    .sort((left, right) => left.orderIndex - right.orderIndex)
}

function resolveSchoolGradeLabel(birthDate: string, today = new Date()): GradeLabel {
  const [yearText, monthText] = birthDate.split('-')
  const birthYear = Number(yearText)
  const birthMonth = Number(monthText)

  const schoolYear = resolveOperationalSchoolYear(today)
  const enrollmentYear = resolveEnrollmentYearFromBirthDateParts(birthYear, birthMonth)
  const gradeNumber = schoolYear - enrollmentYear + 1

  if (gradeNumber <= 1) return '小1'
  if (gradeNumber === 2) return '小2'
  if (gradeNumber === 3) return '小3'
  if (gradeNumber === 4) return '小4'
  if (gradeNumber === 5) return '小5'
  if (gradeNumber === 6) return '小6'
  if (gradeNumber === 7) return '中1'
  if (gradeNumber === 8) return '中2'
  if (gradeNumber === 9) return '中3'
  if (gradeNumber === 10) return '高1'
  if (gradeNumber === 11) return '高2'
  return '高3'
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

// 性能最適化(挙動不変): resolveSchoolGradeLabel は (birthDate, dateKey) の純関数のため結果をメモ化する。
// 警告再計算・自動割振で生徒×日付ごとに繰り返し呼ばれるホットパス用。
const schoolGradeLabelCacheByBirthDateAndDateKey = new Map<string, GradeLabel>()
function resolveSchoolGradeLabelForDateKey(birthDate: string, dateKey: string): GradeLabel {
  const cacheKey = `${birthDate}|${dateKey}`
  const cached = schoolGradeLabelCacheByBirthDateAndDateKey.get(cacheKey)
  if (cached) return cached
  const result = resolveSchoolGradeLabel(birthDate, parseDateKey(dateKey))
  schoolGradeLabelCacheByBirthDateAndDateKey.set(cacheKey, result)
  return result
}

function formatWeekScheduleTitle(cells: Array<{ dateKey: string }>) {
  const first = cells[0]?.dateKey ?? ''
  const last = cells[cells.length - 1]?.dateKey ?? ''
  return formatWeeklyScheduleTitle(first, last)
}

// Undo/Redo 履歴の保持上限。1 エントリは全週(週bounding後)のディープクローンを含むため、
// 上限を設けないと「出席/欠席/振替を埋めていく」操作のたびに履歴がメモリへ線形蓄積し動作が重くなる。
// 10 手分あれば実運用の「戻す」には十分。超過分は古い側から破棄する。
export const MAX_HISTORY_DEPTH = 10

// spec-template-behavior Q16: 通常授業テンプレ履歴(世代交代の世代)は最新3件まで保管する。
export const REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT = 3

// 手動テスト No.131: 提出データ subjectSlots へ差分(delta×sign)を適用する純関数。
// undo は sign=-1(逆適用)・redo は sign=+1(順適用)。適用先(講習/生徒入力)が既に無ければ何もしない
// (登録解除後の undo で幽霊行を作らない)。0 未満にはクランプし、0 になった科目はキーごと消す
// (decrementSpecialSessionSubjectCount と同じ正規化)。
// No.131 の記録条件(INV 監査 2026-08-29 指摘(A))。減算実体 decrementSpecialSessionSubjectCount は
// current <= 0 で no-op なのに delta を無条件に -1 で積むと、「提出データに当該科目が無い(または0)状態の
// session 由来コマ」を削除→undo したとき逆適用(+1)だけが効いて希望数が 0→1 に**誤増**する
// (到達例: 登録解除→別科目構成で再提出した後、旧科目の盤面コマを削除→undo)。
// 実際に減る(current > 0)ときだけ delta を記録する=減算実体と同じ判定。
export function resolveDeleteSubjectDelta(
  specialSessions: SpecialSessionRow[],
  student: { specialSessionId?: string; managedStudentId?: string; subject: string },
): SpecialSessionSubjectDelta | undefined {
  if (!student.specialSessionId || !student.managedStudentId) return undefined
  const current = specialSessions.find((session) => session.id === student.specialSessionId)
    ?.studentInputs[student.managedStudentId]?.subjectSlots[student.subject] ?? 0
  if (current <= 0) return undefined
  return { sessionId: student.specialSessionId, studentId: student.managedStudentId, subject: student.subject, delta: -1 }
}

export function applySubjectSlotsDeltaToSessions(
  sessions: SpecialSessionRow[],
  deltaEntry: SpecialSessionSubjectDelta,
  sign: 1 | -1,
): SpecialSessionRow[] {
  const applied = deltaEntry.delta * sign
  if (applied === 0) return sessions
  return sessions.map((session) => {
    if (session.id !== deltaEntry.sessionId) return session
    const input = session.studentInputs[deltaEntry.studentId]
    if (!input) return session
    const current = input.subjectSlots[deltaEntry.subject] ?? 0
    const nextCount = Math.max(0, current + applied)
    if (nextCount === current) return session
    const nextSubjectSlots = { ...input.subjectSlots }
    if (nextCount <= 0) delete nextSubjectSlots[deltaEntry.subject]
    else nextSubjectSlots[deltaEntry.subject] = nextCount
    const nowIso = new Date().toISOString()
    return {
      ...session,
      studentInputs: { ...session.studentInputs, [deltaEntry.studentId]: { ...input, subjectSlots: nextSubjectSlots, updatedAt: nowIso } },
      updatedAt: nowIso,
    }
  })
}

// 手動テスト No.146(2026-08-29): 盤面セルの表示名解決が名前逆引きだけだったため、基本データで
// **登録名**を変更すると既存配置のセルが旧名のまま残った(表示名フィールドのみの変更は従来から即反映)。
// 在庫キーは v1.5.451 で managedStudentId 最優先へ是正済みで、**表示だけ**が取り残されていた。
// セルが managedStudentId を持つならそれを最優先で名簿から解決し、無ければ従来の名前逆引きへ落とす
// (体験生・メモなど名簿外の名前はそのまま)。
export function resolveStudentEntryDisplayNameFromRoster(
  entry: { name: string; managedStudentId?: string },
  managedStudentById: Map<string, StudentRow>,
  managedStudentNameMap: Map<string, string>,
): string {
  const rosterStudent = entry.managedStudentId ? managedStudentById.get(entry.managedStudentId) : undefined
  if (rosterStudent) return getStudentDisplayName(rosterStudent)
  return managedStudentNameMap.get(entry.name) ?? entry.name
}

export function appendHistoryEntry(stack: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  if (stack.length >= MAX_HISTORY_DEPTH) {
    return [...stack.slice(stack.length - MAX_HISTORY_DEPTH + 1), entry]
  }
  return [...stack, entry]
}

export type HistoryApplyContext = {
  classroomSettings: ClassroomSettings
  groupClassEntries: GroupClassEntryMap
  isLectureStockOpen: boolean
  isMakeupStockOpen: boolean
  studentScheduleRange: ScheduleRangePreference | null
  teacherScheduleRange: ScheduleRangePreference | null
}

export type HistoryApplyResult = {
  nextClassroomSettings: ClassroomSettings
  classroomSettingsChanged: boolean
  publishPayload: PersistedBoardState
}

// U-0a / INV-02(手動編集の永続化・回帰防止): undo/redo で戻した盤面を「commitWeeks と同じ形」で
// 外へ publish するための純関数。
// 以前の handleUndo/handleRedo は committedBoardChangeVersionRef を上げず onBoardStateChange も呼ばず、
// 後追いの publish effect が userInitiated:false で発火していた。その結果 App 側 handleBoardStateChange が
// markStateLoadedClean() を実行して「戻した直後の盤面＝保存済み」と誤認し、保存ボタンが効かず
// リロードで undo 前の状態が復活していた(2026-09-12 修正)。
// 戻し操作はユーザー起因の編集なので、必ずこの payload を userInitiated:true で publish すること
// (版数 bump とセット。どちらかを外すと同じ回帰が再発する)。
export function applyHistoryEntry(entry: HistoryEntry, context: HistoryApplyContext): HistoryApplyResult {
  const classroomSettingsChanged = !areStringArraysEqual(entry.holidayDates, context.classroomSettings.holidayDates)
    || !areStringArraysEqual(entry.forceOpenDates, context.classroomSettings.forceOpenDates)
  const nextClassroomSettings: ClassroomSettings = classroomSettingsChanged
    ? {
      ...context.classroomSettings,
      holidayDates: [...entry.holidayDates],
      forceOpenDates: [...entry.forceOpenDates],
    }
    : context.classroomSettings
  return {
    nextClassroomSettings,
    classroomSettingsChanged,
    publishPayload: {
      weeks: cloneWeeksForPublish(applyClassroomAvailability(entry.weeks, nextClassroomSettings)),
      weekIndex: entry.weekIndex,
      selectedCellId: entry.selectedCellId,
      selectedDeskIndex: entry.selectedDeskIndex,
      suppressedRegularLessonOccurrences: [...entry.suppressedRegularLessonOccurrences],
      scheduleCountAdjustments: cloneScheduleCountAdjustments(entry.scheduleCountAdjustments),
      manualMakeupAdjustments: cloneOriginMap(entry.manualMakeupAdjustments),
      suppressedMakeupOrigins: cloneOriginMap(entry.suppressedMakeupOrigins),
      fallbackMakeupStudents: { ...entry.fallbackMakeupStudents },
      manualLectureStockCounts: { ...entry.manualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(entry.manualLectureStockOrigins),
      fallbackLectureStockStudents: { ...entry.fallbackLectureStockStudents },
      groupClassEntries: cloneGroupClassEntryMap(context.groupClassEntries),
      // spec-template-behavior Q24-3: 保留マップも戻した時点のものを publish する（空なら項目ごと載せない）。
      ...buildTemplatePendingDesksPayload(entry.templatePendingDesks),
      isLectureStockOpen: context.isLectureStockOpen,
      isMakeupStockOpen: context.isMakeupStockOpen,
      studentScheduleRange: context.studentScheduleRange,
      teacherScheduleRange: context.teacherScheduleRange,
    },
  }
}

export function cloneWeek(week: SlotCell[]): SlotCell[] {
  return week.map((cell) => ({
    ...cell,
    desks: cell.desks.map((desk) => ({
      ...desk,
      memoSlots: desk.memoSlots ? [...desk.memoSlots] as [string | null, string | null] : undefined,
      statusSlots: desk.statusSlots ? desk.statusSlots.map((entry) => (entry ? { ...entry } : null)) as [StudentStatusEntry | null, StudentStatusEntry | null] : undefined,
      lesson: desk.lesson
        ? {
            ...desk.lesson,
            studentSlots: desk.lesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
          }
        : undefined,
    })),
  }))
}

export function cloneWeeks(weeks: SlotCell[][]): SlotCell[][] {
  return weeks.map((week) => cloneWeek(week))
}

// 出席/欠席など「現在表示している週のセルだけ」を編集するハンドラ用。
// 全週ディープクローン(cloneWeeks)は巨大教室で1編集ごとに過去週まで複製してメモリを圧迫するため、
// 編集対象の週だけ複製し、他週は参照を維持(構造共有)する。未変更週の参照が保たれることで
// normalizedWeeks(applyClassroomAvailability) の週単位メモ化もヒットし、再生成も回避できる。
// activeWeekIndex が範囲外のときは安全側で従来どおり全週クローンする。
export function cloneWeeksForActiveWeek(weeks: SlotCell[][], activeWeekIndex: number): SlotCell[][] {
  if (activeWeekIndex < 0 || activeWeekIndex >= weeks.length) return cloneWeeks(weeks)
  const next = weeks.slice()
  next[activeWeekIndex] = cloneWeek(weeks[activeWeekIndex])
  return next
}

// onBoardStateChange(publish)用の週クローン。published weeks は App 側で読み取り専用に扱われる
// (署名生成 / スナップショット保存 / 日程表popup参照 などいずれも非破壊。コード監査済み)、かつ
// 盤面側も normalizedWeeks を描画専用に扱い破壊しない。applyClassroomAvailability の出力週は
// メモ化により未変更週で参照が安定するため、その参照をキーに deep clone をキャッシュして
// 未変更(過去)週は前回のクローンを再利用する。これで1編集あたりの publish クローンを
// 「変更された週」だけに限定でき、巨大教室での全週ディープクローン(メモリスパイク)を解消する。
// WeakMap なので未参照になった週のクローンは自然に解放される。
const publishWeekCloneCache = new WeakMap<SlotCell[], SlotCell[]>()
export function cloneWeeksForPublish(weeks: SlotCell[][]): SlotCell[][] {
  return weeks.map((week) => {
    const cached = publishWeekCloneCache.get(week)
    if (cached) return cached
    const clone = cloneWeek(week)
    publishWeekCloneCache.set(week, clone)
    return clone
  })
}

type ScheduleBoardScreenProps = {
  classroomSettings: ClassroomSettings
  classroomName?: string
  classroomStorageKey?: string
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  specialSessions: SpecialSessionRow[]
  autoAssignRules: AutoAssignRuleRow[]
  pairConstraints: PairConstraintRow[]
  teacherAutoAssignRequest?: TeacherAutoAssignRequest | null
  // Issue #46 同型: 一過性の講師配置/解除リクエストを処理し終えたら App 側の state を消費済み(null)にさせる。
  onTeacherAutoAssignRequestProcessed?: (requestId: number) => void
  studentScheduleRequest?: StudentScheduleRequest | null
  // Issue #46: 一過性 unassign を処理し終えたら App 側の state を消費済み(null)にさせる。
  onStudentScheduleRequestProcessed?: (requestId: number) => void
  // 保護者からの休み連絡の四択(休み/振無休/振替先を今決める)を盤面へ反映する一過性コマンド(spec-parent-portal §0-5)。
  // Issue #46 同型: 処理し終えたら必ず結果を返し、App 側が state を消費(null)する。
  parentAbsenceRequest?: ParentAbsenceRequest | null
  onParentAbsenceRequestProcessed?: (result: ParentAbsenceRequestResult) => void
  // 確認リストの「準備する」(2026-11-06 案 C 第 1 段・spec-developer-report §E-2-4)。開発用教室・テスト教室だけ(App が検証用教室のときだけ送る・
  // ここでも開いている教室で断る)。Issue #46 同型: 処理し終えたら成功でも失敗でも結果を返し、App 側が state を消費(null)する。
  checklistPrepRequest?: ChecklistPrepRequest | null
  onChecklistPrepRequestProcessed?: (result: ChecklistPrepRequestResult) => void
  /** テンプレ保存の段を伴う準備・後片づけで、盤面を当てたことを App へ知らせる(保険タイマーを延ばす・取りやめの文を切り替える・§E-2-4-2)。 */
  onChecklistPrepRequestProgress?: (progress: ChecklistPrepRequestProgress) => void
  /**
   * 退塾スイープ(オーナー確定 2026-09-20 夜)の実行可否ガード。
   * App の `loadedEditingClassroomIdRef === actingClassroomId`(= いま画面にある名簿・盤面が、開いている教室から
   * 読み込まれたものである)を渡す。**教室切替直後の窓**(actingClassroomId だけ先に新教室へ変わる)で
   * 前の教室の名簿 × 新しい教室の盤面で掃除しないための保険(INV-08。sNNN は教室ごと独立採番＝別人に当たる)。
   */
  isEditingStateLoadedForActingClassroom?: boolean
  // 「振替先を今決める」で入った振替配置モードが終わった(配置した/キャンセルした)ことを App へ知らせる。
  onParentAbsencePlacementSettled?: () => void
  initialBoardState?: PersistedBoardState | null
  onBoardStateChange?: (state: PersistedBoardState, meta?: { userInitiated: boolean }) => void
  onReplaceRegularLessons?: Dispatch<SetStateAction<RegularLessonRow[]>>
  onUpdateSpecialSessions: Dispatch<SetStateAction<SpecialSessionRow[]>>
  // 「後から出席可能に変更」(黄色コマ・2026-07-18)の適用点(App.tsx の applyReopenedSlotConversions)。
  // 確認ダイアログ承認済みの変換対象を渡すと、specialSessions への追記と QR ドキュメント反映を行う。
  onApplyReopenedSlots?: (targets: ReopenSlotTarget[]) => void
  onUpdateClassroomSettings: (settings: ClassroomSettings) => void
  onOpenBasicData: () => void
  onOpenSpecialData: () => void
  onOpenAutoAssignRules: () => void
  onOpenBackupRestore: () => void
  onPreTemplateSaveBackup?: () => Promise<void>
  undoSnapshotLabel?: string | null
  onRestoreUndoSnapshot?: () => void
  onDismissUndoSnapshot?: () => void
  onLogout: () => void
  onCopyDistributionUrl?: () => Promise<string>
  /** 「開発者へ報告」(2026-09-04): モーダルは App 側が持つ。ツールバーの講師日程共有の右に出す。 */
  onReportToDeveloper?: () => void
  reportAnswerUnreadCount?: number
  // 「保護者連絡」ボタン(休み連絡の履歴)。未指定なら出さない。
  onOpenParentContactHistory?: () => void
  parentContactUnconfirmedCount?: number
  onSaveBoard?: () => void
  isBoardDirty?: boolean
  isBoardSaving?: boolean
  isBoardSaveDisabled?: boolean
  hasPendingSave?: boolean
  syncStatusMessage?: string
  syncProgressPercent?: number | null
  syncElapsedSeconds?: number | null
  // 削除ガード用: 未消化の講習/振替が残る生徒ID→残数を親(App)へ通知する（BasicDataScreen の誤削除警告に使う）。
  onDeletionStockSummaryChange?: (summary: StudentDeletionStockSummary) => void
  // 退塾取消(2026-11-05): 退塾スイープが消した席・出欠記録を親(App)へ知らせる。App が名簿行の withdrawSweepRemovedLessons へ追記し、
  // 「退塾取消」の確認画面の「戻らない授業」に出す。掃除で実際に何かを消したとき(commitWeeks の後)だけ呼ぶ。
  onStudentWithdrawSweepApplied?: (results: Array<{ studentId: string; removedLessons: StudentWithdrawRemovedLesson[] }>) => void
}

export type ScheduleRangePreference = {
  startDate: string
  endDate: string
  periodValue: string
  personId?: string
}

type SchedulePopupRuntimeWindow = Window & typeof globalThis & {
  __lessonScheduleStudentWindow?: Window | null
  __lessonScheduleTeacherWindow?: Window | null
  __lessonScheduleBoardWeeks?: SlotCell[][]
}

function getSchedulePopupRuntimeWindow() {
  return window as SchedulePopupRuntimeWindow
}

function hasOpenSchedulePopup(viewType: 'student' | 'teacher') {
  return resolveOpenSchedulePopupWindow(viewType) !== null
}

/**
 * いま開いている日程表タブ(App 全体で共有するハンドル)。閉じていれば null。
 * ★盤面の再マウント(教室ロード・画面遷移で boardMountKey が変わる)のとき、日程表タブのハンドル(studentScheduleWindowRef 等)を
 *   **これで初期化する**(確認リスト qs-1・2026-11-03)。〜v1.5.679 は null で始めていたため、開いている日程表タブを
 *   800ms の監視が「閉じた」と判定して共有ハンドルまで消し、以後は提出や盤面の変更が日程表へ自動で届かず
 *   「開き直すまで提出状況が更新されない」になっていた。
 */
export function resolveOpenSchedulePopupWindow(viewType: 'student' | 'teacher'): Window | null {
  if (typeof window === 'undefined') return null
  const runtimeWindow = getSchedulePopupRuntimeWindow()
  const targetWindow = viewType === 'student' ? runtimeWindow.__lessonScheduleStudentWindow : runtimeWindow.__lessonScheduleTeacherWindow
  return targetWindow && !targetWindow.closed ? targetWindow : null
}

/**
 * 開いている日程表タブ(生徒・講師)を閉じて共有ハンドルを空にする。閉じた数を返す。
 * コマ表のタブを閉じる・再読み込みする(pagehide)ときに App が呼ぶ(2026-11-03 オーナー確定「コマ表アプリのタブを閉じたとき、
 * 関連するタブも自動ですべて閉じて」・ブラウザは閉じると再読み込みを区別できないので再読み込みでも閉じる)。
 * 「質問・要望」「確認リスト」の別タブは watchDetachedWindow が同じ pagehide で閉じる。
 */
export function closeOpenSchedulePopupWindows(runtimeWindow: { __lessonScheduleStudentWindow?: Window | null; __lessonScheduleTeacherWindow?: Window | null } = getSchedulePopupRuntimeWindow()): number {
  let closedCount = 0
  for (const key of ['__lessonScheduleStudentWindow', '__lessonScheduleTeacherWindow'] as const) {
    const target = runtimeWindow[key]
    if (target && !target.closed) {
      try {
        target.close()
        closedCount += 1
      } catch {
        // 閉じられないタブは残す(次に開いたコマ表からは使わない)。
      }
    }
    runtimeWindow[key] = null
  }
  return closedCount
}

function requestSchedulePopupInteractionYield() {
  if (typeof window === 'undefined') return
  const runtimeWindow = getSchedulePopupRuntimeWindow()
  for (const targetWindow of [runtimeWindow.__lessonScheduleStudentWindow, runtimeWindow.__lessonScheduleTeacherWindow]) {
    if (!targetWindow || targetWindow.closed) continue
    targetWindow.postMessage({ type: 'schedule-force-release-interaction' }, '*')
  }
}

function buildScheduleLocalStoragePrefix(viewType: 'student' | 'teacher', classroomStorageKey?: string) {
  const scope = encodeURIComponent(classroomStorageKey || 'default')
  return `schedule-shared:${scope}:${viewType}:range:`
}

function buildLegacyScheduleLocalStoragePrefix(viewType: 'student' | 'teacher') {
  return `schedule-shared:${viewType}:range:`
}

export function readStoredScheduleRange(viewType: 'student' | 'teacher', fallbackStartDate: string, fallbackEndDate: string, classroomStorageKey?: string): ScheduleRangePreference {
  try {
    const prefix = buildScheduleLocalStoragePrefix(viewType, classroomStorageKey)
    const legacyPrefix = buildLegacyScheduleLocalStoragePrefix(viewType)
    return {
      startDate: window.localStorage.getItem(`${prefix}start`) || window.localStorage.getItem(`${legacyPrefix}start`) || fallbackStartDate,
      endDate: window.localStorage.getItem(`${prefix}end`) || window.localStorage.getItem(`${legacyPrefix}end`) || fallbackEndDate,
      periodValue: window.localStorage.getItem(`${prefix}period`) || window.localStorage.getItem(`${legacyPrefix}period`) || '',
      personId: window.localStorage.getItem(`${prefix}person`) || window.localStorage.getItem(`${legacyPrefix}person`) || '',
    }
  } catch {
    return { startDate: fallbackStartDate, endDate: fallbackEndDate, periodValue: '' }
  }
}

function writeStoredScheduleRange(viewType: 'student' | 'teacher', range: ScheduleRangePreference, classroomStorageKey?: string) {
  try {
    const prefix = buildScheduleLocalStoragePrefix(viewType, classroomStorageKey)
    window.localStorage.setItem(`${prefix}start`, range.startDate)
    window.localStorage.setItem(`${prefix}end`, range.endDate)
    window.localStorage.setItem(`${prefix}period`, range.periodValue)
    window.localStorage.setItem(`${prefix}person`, range.personId ?? '')
  } catch {
    // Ignore storage failures so the popup remains usable.
  }
}

function createPlaceholderTeacherName() {
  return ''
}

function toDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateLabel(dateKey: string) {
  const [, month, day] = dateKey.split('-')
  return `${Number(month)}/${Number(day)}`
}

function startOfMonth(dateKey: string) {
  const [year, month] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, 1)
}

function iterateMonthsInRange(startDateKey: string, endDateKey: string) {
  const months: Array<{ year: number; monthIndex: number }> = []
  const cursor = startOfMonth(startDateKey)
  const limit = startOfMonth(endDateKey)

  while (cursor <= limit) {
    months.push({ year: cursor.getFullYear(), monthIndex: cursor.getMonth() })
    cursor.setMonth(cursor.getMonth() + 1)
  }

  return months
}

function getScheduledDatesInMonth(year: number, monthIndex: number, dayOfWeek: number) {
  const cursor = new Date(year, monthIndex, 1)
  const dates: string[] = []

  while (cursor.getMonth() === monthIndex) {
    if (cursor.getDay() === dayOfWeek) {
      dates.push(toDateKey(cursor))
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  return dates
}

function createEmptyBoardCells(startDateKey: string, endDateKey: string, deskCount: number): SlotCell[] {
  const startDate = parseDateKey(startDateKey)
  const endDate = parseDateKey(endDateKey)
  if (startDate > endDate) return []

  const cells: SlotCell[] = []

  for (let cursor = new Date(startDate); cursor <= endDate; cursor = shiftDate(cursor, 1)) {
    const date = new Date(cursor)
    const dateKey = toDateKey(date)
    const dateLabel = formatDateLabel(dateKey)
    const dayLabel = calendarDayLabels[date.getDay()]

    const dayCells = Array.from({ length: boardSlotTimes.length }, (_, slotIndex) => {
      const slotNumber = slotIndex + 1
      const cellId = `${dateKey}_${slotNumber}`

      const desks: DeskCell[] = Array.from({ length: deskCount }, (_, deskIndex) => ({
        id: `${cellId}_desk_${deskIndex + 1}`,
        teacher: createPlaceholderTeacherName(),
      }))

      return {
        id: cellId,
        dateKey,
        dayLabel,
        dateLabel,
        slotLabel: `${slotNumber}限`,
        slotNumber,
        timeLabel: boardSlotTimes[slotIndex],
        isOpenDay: true,
        desks,
      }
    })

    cells.push(...dayCells)
  }

  return cells
}

function normalizeWeeksDeskCount(weeks: SlotCell[][], deskCount: number): SlotCell[][] {
  return weeks.map((week) => week.map((cell) => {
    const nextDesks = Array.from({ length: deskCount }, (_, deskIndex) => {
      const existingDesk = cell.desks[deskIndex]
      if (existingDesk) return existingDesk
      return {
        id: `${cell.id}_desk_${deskIndex + 1}`,
        teacher: createPlaceholderTeacherName(),
      }
    })

    return {
      ...cell,
      desks: nextDesks,
    }
  }))
}

function computeWeekAvailability(week: SlotCell[], classroomSettings: ClassroomSettings): SlotCell[] {
  const deskCount = classroomSettings.deskCount
  return week.map((cell) => {
    const nextDesks = cell.desks.length === deskCount
      ? cell.desks
      : Array.from({ length: deskCount }, (_, deskIndex) => cell.desks[deskIndex] ?? {
          id: `${cell.id}_desk_${deskIndex + 1}`,
          teacher: createPlaceholderTeacherName(),
        })
    return {
      ...cell,
      desks: nextDesks,
      isOpenDay: classroomSettings.forceOpenDates.includes(cell.dateKey)
        || (!classroomSettings.closedWeekdays.includes(parseDateKey(cell.dateKey).getDay()) && !classroomSettings.holidayDates.includes(cell.dateKey)),
    }
  })
}

// applyClassroomAvailability は normalizedWeeks(useMemo) や commitWeeks/publish で頻繁に呼ばれ、
// 毎回 全週・全セルを再生成していた。巨大教室では1編集ごとにこの全週再生成がメモリ確保の山を作る。
// 入力週オブジェクトの参照＋可用性に関わる設定(token)をキーに WeakMap でメモ化し、未変更週は
// 前回結果をそのまま返す。出力は描画・publish元として読み取り専用に使われる(publish時は別途
// cloneWeeks で複製される)ため、キャッシュ共有しても安全。WeakMap なので未参照週は自然に解放。
const weekAvailabilityCache = new WeakMap<SlotCell[], { token: string; result: SlotCell[] }>()

export function applyClassroomAvailability(weeks: SlotCell[][], classroomSettings: ClassroomSettings) {
  const token = [
    classroomSettings.deskCount,
    classroomSettings.closedWeekdays.join(','),
    classroomSettings.forceOpenDates.join(','),
    classroomSettings.holidayDates.join(','),
  ].join('|')
  return weeks.map((week) => {
    const cached = weekAvailabilityCache.get(week)
    if (cached && cached.token === token) return cached.result
    const result = computeWeekAvailability(week, classroomSettings)
    weekAvailabilityCache.set(week, { token, result })
    return result
  })
}

// 「通常講師のみ」ルール用: 与えた通常授業(年度で絞り込み済を想定)から、その生徒の担当講師IDを曜日問わず集める。
// spec-auto-assign-rules ⑧「通常講師のみ＝その生徒の通常授業担当講師だけに制限」。曜日で絞らないため、
// 講習が通常授業と別曜日でも その生徒の通常授業担当講師なら対象になる(旧:曜日限定で別曜日だと空集合→無効化していた回帰の修正)。
export function collectStudentRegularTeacherIds(lessons: RegularLessonRow[], studentId: string, dateKey: string): Set<string> {
  const teacherIds = new Set<string>()
  for (const lesson of lessons) {
    if (lesson.student1Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
    if (lesson.student2Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
  }
  return teacherIds
}

// 「通常講師のみ」ルール用(回帰修正 2026-06-22): その生徒の通常授業担当講師を「実際の盤面」から特定する。
// 自動割振が探索する盤面(persisted/テンプレ反映済)は、基本データの通常授業を編集した後でも盤面に保持された
// 構成＝ユーザーが見ている『テンプレでの組み合わせ』を反映する。ライブ regularLessons 配列だけで判定すると
// 盤面と食い違い、別曜日の講習がその生徒の通常講師に割り振られない(スコア加点されない)不具合があった。
// 盤面の通常授業スロット(lessonType==='regular')でその生徒が座っているデスクの担当講師IDを集める。
// 生徒の同定・講師IDの解決は呼び出し側の関数を注入し、自動割振の他処理と同一の判定にする。
export function collectStudentRegularTeacherIdsFromWeeks(
  weeks: SlotCell[][],
  studentKey: string,
  resolveStudentKey: (student: StudentEntry) => string,
  resolveDeskTeacherId: (desk: DeskCell, dateKey: string) => string | null,
): Set<string> {
  const teacherIds = new Set<string>()
  for (const week of weeks) {
    for (const cell of week) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        const studentSlots = desk.lesson?.studentSlots ?? []
        let matched = false
        for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
          const student = studentSlots[studentIndex]
          if (!student || student.lessonType !== 'regular') continue
          if (resolveStudentKey(student) !== studentKey) continue
          matched = true
          break
        }
        if (!matched) continue
        const teacherId = resolveDeskTeacherId(desk, cell.dateKey)
        if (teacherId) teacherIds.add(teacherId)
      }
    }
  }
  return teacherIds
}

function areStringArraysEqual(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function cloneOriginMap(originMap: MakeupOriginMap): MakeupOriginMap {
  return Object.fromEntries(Object.entries(originMap).map(([key, values]) => [key, values.map((value) => ({ ...value }))]))
}

function cloneManualLectureStockOrigins(originMap: Record<string, ManualLectureStockOrigin[]>) {
  return Object.fromEntries(Object.entries(originMap).map(([key, values]) => [key, values.map((value) => ({ ...value }))]))
}

function normalizeFallbackMakeupStudentKeys(
  fallbackStudents: Record<string, FallbackMakeupStudent>,
  students: StudentRow[],
) {
  return Object.entries(fallbackStudents).reduce<Record<string, FallbackMakeupStudent>>((accumulator, [key, value]) => {
    accumulator[normalizeManagedMakeupStockKey(key, students)] = value
    return accumulator
  }, {})
}

function appendManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, origin: ManualLectureStockOrigin) {
  const currentOrigins = originMap[key] ?? []
  return {
    ...originMap,
    [key]: [...currentOrigins, origin],
  }
}

function removeManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, options?: {
  sessionId?: string
  originDateKey?: string
  originSlotNumber?: number
}) {
  return consumeManualLectureStockOrigin(originMap, key, options)
}

function consumeManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, options?: {
  sessionId?: string
  originDateKey?: string
  originSlotNumber?: number
}) {
  const currentOrigins = originMap[key] ?? []
  if (currentOrigins.length === 0) return originMap

  const targetIndex = options?.originDateKey
    ? currentOrigins.findIndex((origin) => origin.originDateKey === options.originDateKey
      && origin.originSlotNumber === options.originSlotNumber
      && (!options.sessionId || origin.sessionId === options.sessionId))
    : options?.sessionId
      ? currentOrigins.findIndex((origin) => origin.sessionId === options.sessionId)
      : 0
  const resolvedIndex = targetIndex >= 0 ? targetIndex : 0
  const nextOrigins = currentOrigins.filter((_, index) => index !== resolvedIndex)

  if (nextOrigins.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return {
    ...originMap,
    [key]: nextOrigins,
  }
}

function appendMakeupOrigin(originMap: MakeupOriginMap, key: string, originDate: string, slotNumber?: number | null) {
  const nextDates = originMap[key] ?? []
  // 時限を持たせるのは「削除(抑制)」など時限が特定できる操作だけ。時限なしは同じ日付の全 origin を指す
  // ワイルドカードとして扱われる（makeupStock.ts の resolveEffectiveMakeupOriginDates）。
  const nextOrigin = slotNumber ? { dateKey: originDate, slotNumber } : { dateKey: originDate }
  return {
    ...originMap,
    [key]: [...nextDates, nextOrigin].sort((left, right) => left.dateKey.localeCompare(right.dateKey)),
  }
}

// 1件だけ外す。**外すのは「積んだときと同じ形の origin」**（2026-09-20・INV-06 レビュー指摘）。
// ★同じ日付に「時限つき」と「時限なし」の origin が併存しうる（同じ日に2コマある生徒・削除抑制は時限つき・
//   休日設定の配置ぶんは時限なし）。素朴に「同じ日付の先頭」を外すと、残すべき別コマの origin を誤って外して
//   件数は合うのに**照合先が入れ替わる**（時限なしはその日の全 origin を指すワイルドカードなので、以後の
//   消化判定がずれて残数が狂う）。積んだときの形＝`appendMakeupOrigin` に渡した slotNumber を鏡にして外す:
//   時限つきで積んだら「同じ時限 → 時限なし → 同日の先頭」、時限なしで積んだら「時限なし → 同日の先頭」。
// ★export は検証のため(欠席解除 handleClearStudentStatus など、巨大コンポーネント内の呼び出しは
//   描画テストできないので、この関数自体の挙動を回帰テストで固定する)。
export function removeMakeupOrigin(originMap: MakeupOriginMap, key: string, originDate: string, originSlotNumber?: number | null) {
  const currentDates = originMap[key] ?? []
  const indexOf = (predicate: (entry: ManualMakeupOrigin) => boolean) => currentDates.findIndex(predicate)
  let targetIndex = originSlotNumber != null
    ? indexOf((entry) => entry.dateKey === originDate && entry.slotNumber === originSlotNumber)
    : -1
  if (targetIndex < 0) targetIndex = indexOf((entry) => entry.dateKey === originDate && entry.slotNumber == null)
  if (targetIndex < 0) targetIndex = indexOf((entry) => entry.dateKey === originDate)
  if (targetIndex < 0) return originMap

  const nextDates = currentDates.filter((_, index) => index !== targetIndex)
  if (nextDates.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return {
    ...originMap,
    [key]: nextDates,
  }
}

// INV-06（2026-07-31・順序方式）: 「休み」「未消化振替へ戻す(格納)」は、その元コマ日の**抑制を解除**する。
// 削除（×／コマ削除）は抑制を積む。＝**後にやった操作が勝つ**。これで
//   削除 → コマを足し直す → 休み ⇒ 未消化振替に入る（足し直して休んだ＝振替が必要という意思表示）
//   休み → ×で消す        ⇒ 消えたまま（意図的な削除を尊重する）
// の両方が、操作の順番だけで説明できる。日付単位で全件外す（同じ日の抑制が複数積まれていても解除する）。
export function clearMakeupOrigins(originMap: MakeupOriginMap, key: string, originDate: string, slotNumber?: number | null) {
  // 時限まで分かるときは「同じ日付 かつ（時限なし＝旧データ or 同じ時限）」だけを外す。
  // 同じ日の別コマ（例: 数4限を削除済み・数5限を休み）まで巻き込んで解除しない。
  const matches = (entry: ManualMakeupOrigin) => (
    entry.dateKey === originDate && (!slotNumber || !entry.slotNumber || entry.slotNumber === slotNumber)
  )
  const currentDates = originMap[key] ?? []
  if (!currentDates.some(matches)) return originMap

  const nextDates = currentDates.filter((entry) => !matches(entry))
  if (nextDates.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return { ...originMap, [key]: nextDates }
}

export function removeStudentFromDeskLesson(desk: DeskCell, studentIndex: number) {
  if (!desk.lesson) return

  desk.lesson.studentSlots[studentIndex] = null
  if (!desk.lesson.studentSlots[0] && !desk.lesson.studentSlots[1]) {
    desk.lesson = undefined
  }
}

function setDeskStudentStatus(desk: DeskCell, studentIndex: number, entry: StudentStatusEntry | null) {
  const nextStatusSlots: [StudentStatusEntry | null, StudentStatusEntry | null] = desk.statusSlots
    ? cloneStatusSlots(desk.statusSlots) ?? [null, null]
    : [null, null]
  nextStatusSlots[studentIndex] = entry ? { ...entry } : null
  desk.statusSlots = nextStatusSlots.some((current) => current) ? nextStatusSlots : undefined
}

export function appendLectureStockCount(countMap: LectureStockCountMap, key: string, increment = 1) {
  return {
    ...countMap,
    [key]: (countMap[key] ?? 0) + increment,
  }
}

function removeLectureStockCount(countMap: LectureStockCountMap, key: string, decrement = 1) {
  const nextCount = (countMap[key] ?? 0) - decrement
  if (nextCount <= 0) {
    const { [key]: _removed, ...rest } = countMap
    return rest
  }

  return {
    ...countMap,
    [key]: nextCount,
  }
}

export function removeLecturePendingItemFromStockState(params: {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  item: {
    stockKey: string
    source: 'session' | 'manual'
    sessionId?: string
    originDateKey?: string
    originSlotNumber?: number
  }
}) {
  const { manualLectureStockCounts, manualLectureStockOrigins, item } = params
  const nextManualLectureStockCounts = item.source === 'session'
    ? appendLectureStockCount(manualLectureStockCounts, item.stockKey, -1)
    : removeLectureStockCount(manualLectureStockCounts, item.stockKey)
  const nextManualLectureStockOrigins = item.source === 'manual'
    ? (item.sessionId
      ? removeManualLectureStockOrigin(manualLectureStockOrigins, item.stockKey, {
          sessionId: item.sessionId,
          originDateKey: item.originDateKey,
          originSlotNumber: item.originSlotNumber,
        })
      : removeManualLectureStockOrigin(manualLectureStockOrigins, item.stockKey))
    : cloneManualLectureStockOrigins(manualLectureStockOrigins)

  return {
    nextManualLectureStockCounts,
    nextManualLectureStockOrigins,
  }
}

// spec-lecture-stock / INV-06: 欠席解除(handleClearStudentStatus)で、欠席化のとき未消化へ戻した1回分を
// 「盤面へ再配置し直す」ぶんだけ再消化する（消化を1回積み直す）。
// ★消してはならないガード（回帰源）:
//   manualLectureStockCounts は「負=消化」を記録するデルタ台帳。ここで removeLectureStockCount を使うと
//   「結果が0以下でキーごと削除」され、盤面に配置済みでも消化記録が消えて未消化に再出現する（二重計上）。
//   実害: 緑が丘 犬飼凜 の夏期講習・数学で配置済み4コマが未消化4回として幽霊表示（2026-07-17 実発生）。
//   handleMarkStudentAbsent の戻し appendLectureStockCount(+1) と対称に -1 を積むこと
//   （removeLecturePendingItemFromStockState の session 枝と同じ規約）。origin は該当1件だけ取り除く。
// ⚠️ テンプレ上書き(handleSaveRegularLessonTemplate 分岐C)には使わない。あちらは範囲一掃＋均衡復元で
//   意味が異なり、-1 の純減を積むと逆に未消化が過少計上になる（同ハンドラのコメント参照）。
// INV-06 / spec-makeup-stock §B-3（2026-07-31 オーナー確定・例外を作らない）:
// 「休み」にした講習コマを未消化講習へ戻すか。**手動追加(specialStockSource='manual')でも戻す。**
// 日程表の実績カウントは手動追加を除外しない（希望数側も +1 の調整が入る）ので、休みで実績から
// 外れた分を在庫へ戻さないと 希望1・実績0 のまま1コマが宙に浮く。
// 講習期間(specialSessionId)は手動追加時も必須入力なので通常は常に真。旧データで欠けている場合だけ
// 対象外にする（未消化講習は講習期間ごとに並ぶため、期間が無いと戻し先の行が決まらない）。
// ★休み側と休み解除側で必ず同じ判定を使う（片方だけ広げると解除後に在庫が残って誤増する）。
export function shouldReturnLectureStockOnAbsence(entry: { lessonType?: string | null; specialSessionId?: string; specialStockSource?: string }) {
  // ★specialStockSource（session / manual）は見ない。見た瞬間に「手動追加だけ戻らない」例外が復活する。
  return entry.lessonType === 'special' && Boolean(entry.specialSessionId)
}

// 生徒メニュー「編集」の確定で、置いてある生徒を書き換える(純関数・handleConfirmEdit の本体)。
// INV-06（2026-10-27 オーナー確定 案1・日大前校 室長報告「休みにしても未消化に入らない」）:
//   編集は区分を書き換えるだけで振替元を付けないため、印の無い振替元なしの振替は「未消化を 1 コマ使った」と数えられ
//   (consumeOriginDates の対応の取れない使用数)、後で休んで未消化へ入った 1 件を黙って相殺していた
//   (実例: 6/8・6/10 の科目の入れ替えを編集で振替にした生徒)。未消化を使う振替は未消化一覧から置く経路がある。
//   ★振替以外 → 振替 のときだけ専用の印 editedToMakeup を付ける(isStockNeutralEditedMakeup が消化から外す)。
//   ★manualAdded は使わない(regression-reviewer 2026-10-27): 流用すると手打ちの警告・格納不可・削除で回数を減らさない・
//   休日設定で時限つき返却(テンプレの自動発生と畳まれず誤増)・同日移動で手置きの通常に化ける、まで持ち込む。
//   既に振替のコマ(在庫由来・移動由来)の編集では付けない(付けると在庫由来が消化を外れて誤増)。既存データは書き換えない。
export function applyStudentEditDraft(
  student: StudentEntry,
  draft: { subject: SubjectLabel; lessonType: LessonType; teacherType: TeacherType; noteSuffix: string },
  /** 出自の印を付ける（機能フラグ templateDiffApply の教室だけ true・OFF は保存データに印を入れない＝regression-reviewer 要修正 A）。 */
  options: { stampOrigin?: boolean } = {},
): StudentEntry {
  const becomesMakeup = draft.lessonType === 'makeup' && student.lessonType !== 'makeup'
  // 出自の印（spec-template-conflict-v2 §9-11・regression-reviewer 重大-2）: 科目・授業時間・区分を手で変えた授業は手入力（青字・テンプレ反映で残る）。
  // 授業時間は両側を同じ正規化（resolveLessonMinutesNoteSuffix）で比べる＝何も変えずに確定しただけでは印を変えない。
  const changedByHand = draft.subject !== student.subject
    || draft.lessonType !== student.lessonType
    || (resolveLessonMinutesNoteSuffix(draft.lessonType, draft.noteSuffix) ?? '') !== (resolveLessonMinutesNoteSuffix(student.lessonType, student.noteSuffix) ?? '')
  return {
    ...student,
    subject: draft.subject,
    lessonType: draft.lessonType,
    teacherType: draft.teacherType,
    // 編集からも振替の授業時間を変更できる(追加でだけ選べて後から直せない非対称を作らない)。
    // 講習は呼び出し側(handleConfirmEdit)で「コマ表から編集できません」と弾いているため、ここには来ない。
    noteSuffix: resolveLessonMinutesNoteSuffix(draft.lessonType, draft.noteSuffix),
    ...(becomesMakeup ? { editedToMakeup: true } : {}),
    ...(options.stampOrigin && changedByHand ? { origin: 'manual' as const } : {}),
  }
}

// 「編集」の確定で、盤面の生徒と抑止の台帳をまとめて決める(純関数・handleConfirmEdit の本体)。
// INV-03／INV-06（2026-10-27 オーナー確定）: テンプレの通常授業を編集で振替にすると区分が通常でなくなり、以後の削除・格納・休み・移動が
//   通常授業の抑止キー(resolveSuppressedRegularLessonOccurrenceKey は通常だけを見る)を積まない。盤面は読み込みのたびにテンプレと
//   突き合わせ直される(remergeBoardWeeksWithManagedData)ので、振替のコマが席を空けると**元の通常授業が戻って二重になっていた**。
//   ★振替にした時点で元の授業の抑止キーを積む(同日移動で既に積まれていれば何もしない)。
//   ★科目も変えたときは、元の科目の振替(その日・その時限)も抑止する。未消化は**その時コマ表に入っていた科目**で数える(オーナー確定)＝
//     休日設定で元の科目の自動発生(テンプレ由来)まで立つと 1 コマが 2 件になるため。
//   ★振替 → 通常 へ編集し直したら、ここで積んだ分だけ外して印を消す(同日移動など他の操作が積んだ抑止は外さない)。
//   既存データ(この印を持たない振替)は書き換えない。
export function applyStudentEdit(params: {
  student: StudentEntry
  draft: { subject: SubjectLabel; lessonType: LessonType; teacherType: TeacherType; noteSuffix: string }
  cellDateKey: string
  cellSlotNumber: number
  suppressedRegularLessonOccurrences: string[]
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
  /** 出自の印を付ける（機能フラグ templateDiffApply の教室だけ true）。 */
  stampOrigin?: boolean
}): { student: StudentEntry; suppressedRegularLessonOccurrences: string[]; suppressedMakeupOrigins: MakeupOriginMap } {
  const { student: previous, cellDateKey, cellSlotNumber, resolveStockId } = params
  let suppressedRegularLessonOccurrences = params.suppressedRegularLessonOccurrences
  let suppressedMakeupOrigins = params.suppressedMakeupOrigins
  const next = applyStudentEditDraft(previous, params.draft, { stampOrigin: params.stampOrigin })

  // ★振替だけでなく増コマへ変えたときも積む（増コマもテンプレに従う授業ではない＝席が空けば元の授業が湧く・regression-reviewer 中-1 の兄弟）。
  const leavesTemplateLesson = next.lessonType === 'makeup' || next.lessonType === 'extra'
  if (leavesTemplateLesson && previous.lessonType === 'regular' && !previous.manualAdded) {
    // 元の授業の日付・時限は同日移動の元を優先する(collectClearedDayMakeupSuppressions と同じ規則＝テンプレ上の時限)。
    const original: EditedFromRegular = {
      subject: previous.subject,
      dateKey: previous.sameDayMoveSourceDate ?? cellDateKey,
      slotNumber: parseOriginSlotNumberFromLabel(previous.sameDayMoveSourceLabel) ?? cellSlotNumber,
    }
    // キーは権威関数 resolveSuppressedRegularLessonOccurrenceKeys（1 本目＝今の科目・buildManagedOccurrenceKey(previous, …) と同じ）。
    // INV-12（2026-11-07）: 先に「編集」で科目だけ変えていた（数→国）テンプレの授業は、2 本目＝テンプレの科目（数）のキーも積む。
    //   今の科目のキーだけだと、振替にしたコマが席を空けた後の再マージで元の机にテンプレの生徒（数）が戻る。フラグ ON（stampOrigin）も同じ 2 本（2026-11-07 オーナー決定・§4-1-2）。
    const [occurrenceKey, templateOccurrenceKey] = resolveSuppressedRegularLessonOccurrenceKeys(previous, original.dateKey, original.slotNumber, { templateOriginRules: Boolean(params.stampOrigin) })
    if (occurrenceKey && !suppressedRegularLessonOccurrences.includes(occurrenceKey)) {
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, occurrenceKey)
      original.addedOccurrenceKey = occurrenceKey
    }
    if (templateOccurrenceKey && !suppressedRegularLessonOccurrences.includes(templateOccurrenceKey)) {
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, templateOccurrenceKey)
      original.addedTemplateOccurrenceKey = templateOccurrenceKey
    }
    if (next.subject !== previous.subject) {
      const stockKey = buildMakeupStockKey(resolveStockId(previous), previous.subject)
      suppressedMakeupOrigins = appendMakeupOrigin(suppressedMakeupOrigins, stockKey, original.dateKey, original.slotNumber)
      original.addedMakeupSuppressionKey = stockKey
    }
    return { student: { ...next, editedFromRegular: original }, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
  }

  // ★外すのは「→ 通常」で、しかも**元の授業の日付・時限にいるまま**のときだけ（regression-reviewer 中-1・中-2）。
  //   振替 ⇄ 増コマの付け替えでは外さない（どちらもテンプレの授業ではない）。別の日・別の時限へ動かした後の「→ 通常」でも外さない
  //   （元の日には授業が無いまま＝通常授業を別の日へ動かしたときに移動の抑止が残るのと同じ）。
  const original = previous.editedFromRegular
  //   元の場所の通常授業に戻れば、科目が違っても席の合流でテンプレの授業と同じ 1 件になる（通常授業の科目だけを編集したときと同じ）。
  //   ★抑止キーを残すと合流先のテンプレ授業が消え、通常授業（印なし）は突き合わせで落ちる＝生徒が消える（誤減）ので必ず外す。
  const backInPlace = Boolean(original)
    && !previous.makeupSourceDate
    && original!.dateKey === (previous.sameDayMoveSourceDate ?? cellDateKey)
    && (previous.sameDayMoveSourceDate ? true : original!.slotNumber === cellSlotNumber)
  if (original && previous.lessonType !== 'regular' && next.lessonType === 'regular' && backInPlace) {
    if (original.addedOccurrenceKey) {
      suppressedRegularLessonOccurrences = removeSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, original.addedOccurrenceKey)
    }
    if (original.addedTemplateOccurrenceKey) {
      suppressedRegularLessonOccurrences = removeSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, original.addedTemplateOccurrenceKey)
    }
    // 元の科目の振替の抑止は、科目も元に戻したときだけ外す（違う科目のままなら未消化はその科目で数える＝オーナー確定。残しても
    // 元の科目の通常授業がその日に戻れば休日の返却は時限なしで畳まれるので害は無い）。
    if (original.addedMakeupSuppressionKey && next.subject === original.subject) {
      suppressedMakeupOrigins = removeMakeupOrigin(suppressedMakeupOrigins, original.addedMakeupSuppressionKey, original.dateKey, original.slotNumber)
    }
    const { editedToMakeup: _editedToMakeup, editedFromRegular: _editedFromRegular, ...rest } = next
    return { student: rest, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
  }

  // INV-06（2026-11-07・オーナー確定「その時コマ表に入っていた科目で数える」・spec-template-conflict-v2 §4-1-2）: テンプレの通常授業の科目だけを
  //   編集した（通常 → 通常・数→国）ときも、上の「→ 振替」と同じく**テンプレの科目の振替**（その日・その時限）を抑止する。抑止しないと、後でその日を
  //   休日にしたとき、席の授業（国）の返却とテンプレ行（数）の休日の自動発生が重なり 1 コマが 2 件になる（休みにしてから休日にしたときも 国 と 数）。
  //   テンプレの科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・抑止キーの権威関数と同じ）。時限は同じ日の中で動かした授業なら元の時限
  //   （上の「→ 振替」・collectClearedDayMakeupSuppressions と同じ）。規則は「編集の後の科目がテンプレの科目と違えば、その抑止が 1 件ある」:
  //   違う科目へ変えたとき無ければ積み（同じ抑止を 2 件にしない・この修正より前に編集した授業も次の編集で揃う）、テンプレの科目へ戻したら 1 件外す（数→国→数）。
  //   フラグ ON／OFF とも同じ。編集しないままの既存の保存データは書き換えない。
  if (previous.lessonType === 'regular' && next.lessonType === 'regular' && !previous.manualAdded && next.subject !== previous.subject) {
    // 在庫キー・日付・時限は外す操作の ensureTemplateSubjectMakeupSuppression と同じ権威関数 resolveTemplateSubjectMakeupOrigin（2026-11-07・積んだ抑止を同じ形で外す）。
    const templateOrigin = resolveTemplateSubjectMakeupOrigin(previous, cellDateKey, cellSlotNumber, resolveStockId)
    if (templateOrigin) {
      const { templateSubject, stockKey, dateKey: originDateKey, slotNumber: originSlotNumber } = templateOrigin
      const alreadySuppressed = (suppressedMakeupOrigins[stockKey] ?? []).some((origin) => origin.dateKey === originDateKey && origin.slotNumber === originSlotNumber)
      if (next.subject !== templateSubject && !alreadySuppressed) {
        suppressedMakeupOrigins = appendMakeupOrigin(suppressedMakeupOrigins, stockKey, originDateKey, originSlotNumber)
      } else if (next.subject === templateSubject && alreadySuppressed) {
        suppressedMakeupOrigins = removeMakeupOrigin(suppressedMakeupOrigins, stockKey, originDateKey, originSlotNumber)
      }
    }
  }

  return { student: next, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
}

export function reconsumeSessionLectureStock(params: {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  stockKey: string
  origin?: {
    sessionId?: string
    originDateKey?: string
    originSlotNumber?: number
  }
}) {
  return {
    nextManualLectureStockCounts: appendLectureStockCount(params.manualLectureStockCounts, params.stockKey, -1),
    nextManualLectureStockOrigins: removeManualLectureStockOrigin(params.manualLectureStockOrigins, params.stockKey, params.origin),
  }
}

// spec-lecture-stock / INV-06: 盤面コマ(session講習)の在庫キーに使う生徒識別子を解決する。
// 配置(consume)は提出データの studentId(=studentInputs のキー)で -1 し、配置コマの managedStudentId に
// その studentId を焼き込む。よって在庫を戻す/相殺する側も **managedStudentId を最優先**で使うのが正
// （提出希望数 buildLectureStockEntries も同じ studentId でキーする＝これが正準キー）。
// ★名前逆引き(managedStudentByAnyName.get(name))だけに頼ると、配置後に基本データで**改名**された生徒で
// 逆引きが外れ `name:表示名` に落ち、配置(-1)と戻し(+1)のキーがズレて残数が壊れる。managedStudentId は
// 改名に影響されない安定キーなので先に見る。未管理(name:)配置では managedStudentId が無く従来どおり名前解決。
export function resolveLectureStockStudentKey(
  entry: { managedStudentId?: string; name: string },
  managedStudentByAnyName: Map<string, StudentRow>,
  resolveDisplayName: (name: string) => string,
): string {
  return entry.managedStudentId
    ?? managedStudentByAnyName.get(entry.name)?.id
    ?? `name:${resolveDisplayName(entry.name)}`
}

type HolidayStockLedgers = {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  manualMakeupAdjustments: MakeupOriginMap
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
}

// INV-06(Issue #57): **出欠記録(statusSlots)を破棄・上書きする操作**が、消える前に「振替コマの記録」を
// 台帳へ確定(materialize)する唯一の共通関数。休日設定・全コマ削除(reconcileHolidayDeskStockReturns)と、
// 生徒移動での上書き(computeStudentMove の moved マーカー)・出欠付与の上書き(handleMarkStudent*)が共有する。
// 判定は resolveMakeupStatusOriginToMaterialize へ委譲(在庫由来=積まない・再浮上に任せる/移動由来=振替元日で積む/
// moved・holiday・手動追加の出席等=対象外)。同じ元コマを指す記録が複数あっても台帳へは1件だけ確定する
// (時限不明はワイルドカード＝過大計上しない側に倒す)。
export function materializeDisplacedStatusEntryIntoLedgers(params: {
  statusEntry: StudentStatusEntry
  manualMakeupAdjustments: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  ledgerOriginDatesByKey: Record<string, string[]>
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
// 戻り値の `stockKey` / `origin` / `fallbackAdded` は**この関数が実際に積んだもの**(2026-09-20)。
// 休日設定はこれを `holiday` 記録の控えへ焼き込み、休日解除の巻き戻しと1:1で対応させる。
}): {
  manualMakeupAdjustments: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  materialized: boolean
  stockKey: string
  origin: { dateKey: string; slotNumber: number | null } | null
  fallbackAdded: boolean
} {
  const { statusEntry, ledgerOriginDatesByKey, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  let { manualMakeupAdjustments, fallbackMakeupStudents } = params
  if (statusEntry.lessonType !== 'makeup' || !statusEntry.makeupSourceDate) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey: '', origin: null, fallbackAdded: false }
  }
  const stockKey = buildMakeupStockKey(resolveStockId(statusEntry as unknown as StudentEntry), statusEntry.subject)
  const materializedOrigin = resolveMakeupStatusOriginToMaterialize({
    statusEntry,
    ledgerOriginDates: ledgerOriginDatesByKey[stockKey] ?? [],
  })
  if (!materializedOrigin) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey, origin: null, fallbackAdded: false }
  }
  const alreadyMaterialized = (manualMakeupAdjustments[stockKey] ?? []).some((origin) => (
    origin.dateKey === materializedOrigin.dateKey
    && (origin.slotNumber == null || materializedOrigin.slotNumber == null || origin.slotNumber === materializedOrigin.slotNumber)
  ))
  if (alreadyMaterialized) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey, origin: null, fallbackAdded: false }
  }
  manualMakeupAdjustments = appendMakeupOrigin(manualMakeupAdjustments, stockKey, materializedOrigin.dateKey, materializedOrigin.slotNumber)
  const fallbackAdded = !managedStudentByAnyName.get(statusEntry.name) && !fallbackMakeupStudents[stockKey]
  if (!managedStudentByAnyName.get(statusEntry.name)) {
    fallbackMakeupStudents = {
      ...fallbackMakeupStudents,
      [stockKey]: { studentName: statusEntry.name, displayName: resolveDisplayName(statusEntry.name), subject: statusEntry.subject },
    }
  }
  return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: true, stockKey, origin: materializedOrigin, fallbackAdded }
}

// 休日化で「まだ在庫会計されていない1コマ」を未消化在庫へ戻す status（出欠記録）の集合。
// - **戻す**: attended / absent-no-makeup … mark 時に在庫を一切触っていない（session講習は消化 -1 のまま・
//   通常も振替 origin 未追加）。休日で授業が消えるので在庫へ戻さないと消化が孤児化＝過少計上（INV-06 違反）。
// - **戻さない**: absent … mark-absent が既に +1/振替 origin を積み済み（再度戻すと二重計上＝Issue #49）。
//   moved … 消化(-1)/振替は移動「先」のコマが保持（元の moved マーカーは会計を持たない）。
//   holiday … 休日設定で作った**表示専用**の記録（既に在庫へ返し終えた印）。再度戻すと二重計上。
// ※この集合は handleMarkStudent* 各ハンドラの在庫会計と1:1で対応する。ハンドラ側の会計を変えたらここも見直す。
const HOLIDAY_STOCK_RETURNABLE_STATUSES: ReadonlySet<StudentStatusKind> = new Set(['attended', 'absent-no-makeup'])

// 休日設定で「在庫へ返した＝会計を持たなくなった」出欠記録を、表示専用の holiday へ変換する集合。
// ★`HOLIDAY_STOCK_RETURNABLE_STATUSES` と**同じ集合であることが仕様**（在庫へ返した記録＝もう会計を
//   持たない記録＝表示専用にしてよい記録）。片方だけ足すと「在庫は返したのに会計つき記録が残る」
//   （＝二重計上）か「会計を持つ記録を表示専用にしてしまう」（＝在庫が消える）のどちらかになる。
const HOLIDAY_RECORD_CONVERTED_STATUSES: ReadonlySet<StudentStatusKind> = HOLIDAY_STOCK_RETURNABLE_STATUSES

// spec-lecture-stock / INV-06 (Issue #49): ある日を休日にするときの、机1つ分の「未消化在庫へ戻す」会計。
// - **studentSlots(未出欠の配置授業)** = 授業が消えるので必ず在庫へ戻す（session講習=+1/通常=振替 origin）。
// - **statusSlots(出欠済み)** = status ごとに在庫会計済みか否かが異なる（上記 HOLIDAY_STOCK_RETURNABLE_STATUSES）。
//     absent/moved は会計済みなので触らない（二重計上防止）。attended/absent-no-makeup は未会計なので戻す
//     （戻さないと消化 -1 が孤児化＝過少計上。commit 0260430 の正しい部分）。
// 机の破棄(lesson/statusSlots クリア)は呼び出し側が行う（この関数は台帳更新と件数だけを返す純関数）。
export function reconcileHolidayDeskStockReturns(params: {
  desk: DeskCell
  cellDateKey: string
  cellSlotNumber: number
  ledgers: HolidayStockLedgers
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /**
   * 在庫キーごとの台帳 origin（`collectMakeupOriginDatesByKey`）。休みにした振替コマを台帳へ確定させるとき、
   * 既に台帳にある（＝在庫由来で外れれば再浮上する）ものを二重に積まないための判定に使う。
   * ⚠️ **必ず `includeAbsentMakeupOrigins: false` の版を渡す**（算出で復元した自分自身を見て確定を取りやめないため）。
   * 省略不可にしてあるのは、新しい呼び出し側が黙って `{}` を渡して誤増するのを防ぐため。
   */
  ledgerOriginDatesByKey: Record<string, string[]>
  /**
   * 通常授業（`regular`／体験・増コマ）も在庫へ返すか。
   * - `true`（既定・**休日設定**）… その日は授業ができなくなるので、教室都合として全部返す。
   * - `false`（**その日の生徒を全コマ削除**）… 通常授業は「予定そのものを取り消す」扱いで返さず、
   *   呼び出し側が日程表の希望回数を −1 する。在庫から出したコマ（振替・講習）だけ返す。
   */
  includeRegularLessons?: boolean
  /**
   * 手動追加（`manualAdded`）の通常・増コマ・振替、および手動追加の講習（`specialStockSource:'manual'`）も
   * 在庫へ返すか（spec-makeup-stock §B-2-2b 表・§B-3・§B-4 / INV-06 / Issue #73・オーナー確定 2026-10-07）。
   * - `true`（**休日設定**）… §B-3「休み」と同根拠で返す。日程表の実績カウントは `manualAdded` を除外しないので、
   *   休日で盤面から消えた分を返さないと 1 コマ消える（日大前校 2026-10-07: 曜日変更を「旧曜日を削除＋新曜日に手動追加」で
   *   運用していた生徒が、新曜日の休日設定で未消化振替へ入らなかった）。
   * - `false`（既定・**全コマ削除／丸ごと振替の振替先処分／テンプレ保留の採用**）… 従来どおり返さない
   *   （通常授業すら返さない操作なので手動追加も返さず、希望回数 −1 の挙動も不変。2026-08-02 オーナー確定）。
   * ★既定を `true` にしてはいけない。全コマ削除経路は `returnedEntryIds` に入らないことを前提に希望回数を −1 している。
   */
  includeManualAddedLessons?: boolean
  /**
   * 配置(studentSlots)の**在庫由来の振替**(台帳に振替元日がある・手動追加でない)を台帳へ積まず、控えを 'none' にするか
   * （Issue #86・INV-06・2026-11-11・spec-makeup-stock §B-2-2c）。判定は格納の権威関数 resolveStoreMakeupOriginDate（出欠記録の側の
   * resolveMakeupStatusOriginToMaterialize と同じ ledgerOriginsIncludeDate）。在庫由来の振替は盤面から外れれば台帳の振替元が自動で再浮上するので、
   * 積むと同じ振替元が 2 つになり、保存 → 読み込み直し（normalizeMakeupOriginMapKeys が 1 つに畳む）のあとの休日解除が控えどおり 1 つ外して振替元が消えていた。
   * - `true`（**休日設定**だけ）… 積まない・控え 'none'（解除は 'none' の在庫由来の振替を別日のコマまで検査して席へ戻す・台帳は触らない）。
   * - `false`（既定・全コマ削除／丸ごと振替の振替先処分／テンプレ保留の採用）… 従来どおり積む（重なりは未消化の計算で畳まれ残は正しい・巻き戻す操作も無い＝挙動を変えない）。
   */
  skipLedgerBackedMakeupPlacements?: boolean
}): {
  ledgers: HolidayStockLedgers
  movedStudentCount: number
  returnedEntryIds: string[]
  /**
   * 休日解除(逆操作)のための控え(2026-09-20・INV-06)。席 index ごとに「この席の配置授業 / 既存の出欠記録で
   * 何を在庫へ返したか」を返す。`convertHolidayDeskEntriesToRecords` が作る `holiday` 記録へそのまま焼き込む
   * （＝解除側は控えだけを見て巻き戻す＝設定と厳密に対称）。
   * ★2つに分かれているのは、同じ席に「配置授業」と「既存の出欠記録」が同居しうるため
   *   （記録変換は既存記録を優先する＝そのとき残る記録の控えは `statusStamps` 側）。
   */
  stockReturnStamps: {
    placementStamps: Array<HolidayStockReturnStamp | undefined>
    statusStamps: Array<HolidayStockReturnStamp | undefined>
  }
} {
  const { desk, cellDateKey, cellSlotNumber, managedStudentByAnyName, resolveDisplayName, resolveStockId, ledgerOriginDatesByKey, includeRegularLessons = true, includeManualAddedLessons = false, skipLedgerBackedMakeupPlacements = false } = params
  let { manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, fallbackLectureStockStudents, fallbackMakeupStudents } = params.ledgers
  let movedStudentCount = 0
  const placementStamps: Array<HolidayStockReturnStamp | undefined> = [undefined, undefined]
  const statusStamps: Array<HolidayStockReturnStamp | undefined> = [undefined, undefined]
  // 在庫へ返した記録の id。呼び出し側が「返したものは希望回数を減らさない」を判定するのに使う
  // （返す＝別日にやる／返さない＝もうやらない、の組み合わせを崩さないため）。
  const returnedEntryIds: string[] = []

  // 1コマ分（session講習=+1 / 通常(非manual)=振替 origin）を在庫へ戻す共通処理。
  // makeupOriginDateKey は studentSlots と statusSlots で従来から異なる（前者=元の通常授業日、後者=当日）。
  // ★手動追加（manualAdded / specialStockSource:'manual'）は `includeManualAddedLessons` が true のとき（休日設定）だけ返す
  //   （2026-10-07 オーナー確定・Issue #73・INV-06。§B-3「休み」と同根拠＝実績カウントは manualAdded を含む）。
  //   false（全コマ削除・丸ごと振替・テンプレ保留の採用）では従来どおり返さない＝returnedEntryIds にも入れない。
  const returnEntryToStock = (
    entry: Pick<StudentEntry, 'id' | 'name' | 'subject' | 'lessonType' | 'managedStudentId' | 'specialStockSource' | 'specialSessionId' | 'makeupSourceDate' | 'makeupSourceLabel' | 'manualAdded' | 'editedToMakeup'>,
    makeupOriginDateKey: string,
    /** 手動追加を返すときだけ使う origin の時限（テンプレ由来の通常授業は従来どおり時限なしで積む・下記 M-1）。 */
    makeupOriginSlotNumber: number | null,
  ): HolidayStockReturnStamp => {
    movedStudentCount += 1
    if (entry.lessonType === 'special') {
      // 手動追加の講習は §B-4（休み）と同じ権威関数 shouldReturnLectureStockOnAbsence（講習期間の有無だけで判定・specialStockSource を
      // 見ない）で同じ返却経路へ通す（期間が無い旧データは戻し先の行が決まらないので対象外）。判定を書き直して分散させない（regression-reviewer L-1）。
      if (entry.specialStockSource === 'session' || (includeManualAddedLessons && shouldReturnLectureStockOnAbsence(entry))) {
        returnedEntryIds.push(entry.id) // 実際に在庫へ返したものだけ記録する（手動追加の講習は休日設定のときだけ返る）
        const lectureStockKey = buildLectureStockKey(
          resolveLectureStockStudentKey(entry, managedStudentByAnyName, resolveDisplayName),
          entry.subject,
          entry.specialSessionId,
        )
        manualLectureStockCounts = appendLectureStockCount(manualLectureStockCounts, lectureStockKey)
        manualLectureStockOrigins = appendManualLectureStockOrigin(manualLectureStockOrigins, lectureStockKey, {
          displayName: resolveDisplayName(entry.name),
          sessionId: entry.specialSessionId,
          originDateKey: entry.makeupSourceDate ?? cellDateKey,
          originSlotNumber: parseOriginSlotNumber(entry.makeupSourceLabel) ?? cellSlotNumber,
        })
        // fallback は key が `name:` に落ちたときだけ必要（managedStudentId 解決時は roster から表示名を引ける）
        const lectureFallbackAdded = !entry.managedStudentId && !managedStudentByAnyName.get(entry.name) && !params.ledgers.fallbackLectureStockStudents[lectureStockKey]
        if (!entry.managedStudentId && !managedStudentByAnyName.get(entry.name)) {
          fallbackLectureStockStudents = {
            ...fallbackLectureStockStudents,
            [lectureStockKey]: { displayName: resolveDisplayName(entry.name), subject: entry.subject },
          }
        }
        return {
          kind: 'lecture',
          originDateKey: entry.makeupSourceDate ?? cellDateKey,
          originSlotNumber: parseOriginSlotNumber(entry.makeupSourceLabel) ?? cellSlotNumber,
          fallbackAdded: lectureFallbackAdded,
        }
      }
      return { kind: 'none' } // 手動追加の講習（休日設定以外）／講習期間の無い旧データは在庫を消費していない＝返す先が無い
    }
    if (entry.lessonType === 'trial') {
      return { kind: 'none' } // 体験は振替の概念が無い（休みボタンも無い）＝休日設定で手動追加を返すときも対象外（§B-2-2b）
    }
    // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)も在庫を消費していないので、手動追加と同じく
    // 休日設定以外(全コマ削除・丸ごと振替の振替先処分・テンプレ保留の採用)では返さない＝returnedEntryIds に入れず、呼び出し側が回数 −1 する
    // (元は通常授業なので通常授業と同じ結果)。休日設定では返す。origin は時限なし(テンプレ由来＝自動 origin と畳まれる・下の M-1)。
    if ((!entry.manualAdded && !isStockNeutralEditedMakeup(entry)) || includeManualAddedLessons) {
      returnedEntryIds.push(entry.id) // 手動追加は在庫を消費していないので休日設定以外では返さない＝ここに入れない
      const stockKey = buildMakeupStockKey(resolveStockId(entry as StudentEntry), entry.subject)
      // ★手動追加は**時限つき**で積む（2026-10-07 regression-reviewer M-1・origin の同一性は日付＋時限＝2026-07-31 オーナー確定）。
      //   時限なしの origin は resolveEffectiveMakeupOriginDates で (1) Set により同じ日の 2 件が 1 件に畳まれ、(2) 同じ日付に時限つき origin
      //   （テンプレ授業の自動 origin `D#限`）があると「同一コマの重複表現」として落とされる。手動追加には自動 origin が無いので、時限なしで
      //   積むと、同じ日に同じ科目のテンプレ授業がある生徒や同じ日に 2 コマ手動追加した生徒で返りが 1 件に減る（#73 と同じ「入らない」の再発）。
      //   テンプレ由来の通常授業は従来どおり時限なし（自動 origin と畳まれるのが仕様・§B-2-2b 表の 1 行目）。ここは変えない。
      const manualOriginSlotNumber = entry.manualAdded ? makeupOriginSlotNumber : null
      manualMakeupAdjustments = appendMakeupOrigin(manualMakeupAdjustments, stockKey, makeupOriginDateKey, manualOriginSlotNumber)
      const makeupFallbackAdded = !managedStudentByAnyName.get(entry.name) && !params.ledgers.fallbackMakeupStudents[stockKey]
      if (!managedStudentByAnyName.get(entry.name)) {
        fallbackMakeupStudents = {
          ...fallbackMakeupStudents,
          [stockKey]: { studentName: entry.name, displayName: resolveDisplayName(entry.name), subject: entry.subject },
        }
      }
      return manualOriginSlotNumber != null
        ? { kind: 'makeup', originDateKey: makeupOriginDateKey, originSlotNumber: manualOriginSlotNumber, fallbackAdded: makeupFallbackAdded }
        : { kind: 'makeup', originDateKey: makeupOriginDateKey, fallbackAdded: makeupFallbackAdded }
    }
    return { kind: 'none' } // 手動追加(体験・手置き)は在庫を経由していない（休日設定では手置きも上の経路で返る・体験は常にここ）
  }

  const studentSlots = desk.lesson?.studentSlots ?? []
  for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
    const student = studentSlots[studentIndex]
    if (!student) continue
    // 在庫から出したコマ（振替・ストック由来の講習）は常に返す。通常・体験・増コマは呼び出し側の方針に従う。
    const isStockBackedLesson = student.lessonType === 'makeup' || student.lessonType === 'special'
    if (!includeRegularLessons && !isStockBackedLesson) continue
    // Issue #86（INV-06・休日設定だけ）: 在庫由来の振替（台帳に振替元日がある・手動追加でない）は積まない＝再浮上に任せ、控えは 'none'
    //   （出欠記録の側の「在庫由来は積まない」と同じ扱い）。件数・returnedEntryIds は従来どおり数える（再浮上で在庫へ戻っている）。
    //   移動由来（台帳に振替元が無い）は resolveStoreMakeupOriginDate が日付を返すので従来どおり下の returnEntryToStock で積む。
    if (
      skipLedgerBackedMakeupPlacements
      && student.lessonType === 'makeup'
      && !student.manualAdded
      && resolveStoreMakeupOriginDate({
        student,
        cellDateKey,
        ledgerOriginDates: ledgerOriginDatesByKey[buildMakeupStockKey(resolveStockId(student), student.subject)] ?? [],
      }) === null
    ) {
      movedStudentCount += 1
      returnedEntryIds.push(student.id)
      placementStamps[studentIndex] = { kind: 'none' }
      continue
    }
    placementStamps[studentIndex] = returnEntryToStock(student, resolveOriginalRegularDate(student, cellDateKey), resolveOriginalRegularSlotNumber(student, cellSlotNumber))
  }

  const statusSlots = desk.statusSlots ?? []
  for (let studentIndex = 0; studentIndex < statusSlots.length; studentIndex += 1) {
    const statusEntry = statusSlots[studentIndex]
    if (!statusEntry) continue
    // INV-06（2026-08-01 下流監査 → 2026-08-02 対称性監査で出席済み・振無休へ拡張）:
    // この操作は出欠記録ごと破棄する。**振替コマの出欠記録は、状態を問わず「振替元日」で会計**し、
    // 在庫由来（台帳に origin がある）なら積まない＝再浮上に任せる（resolveMakeupStatusOriginToMaterialize）。
    // 当日で積む従来の扱いだと、在庫由来は再浮上と合わせて二重計上、移動由来は同じ日の別 origin に
    // 吸収されて消える、という**由来による食い違い**が出る（実測: 出席済みで 在庫由来=残2／移動由来=残1）。
    if (statusEntry.lessonType === 'makeup' && statusEntry.makeupSourceDate) {
      // 確定処理は共通関数へ委譲(Issue #57 で移動・出欠付与の上書き経路と一本化。挙動不変)。
      const materializedResult = materializeDisplacedStatusEntryIntoLedgers({
        statusEntry,
        manualMakeupAdjustments,
        fallbackMakeupStudents,
        ledgerOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
      manualMakeupAdjustments = materializedResult.manualMakeupAdjustments
      fallbackMakeupStudents = materializedResult.fallbackMakeupStudents
      if (!materializedResult.materialized) {
        // ★手動追加の振替（手動追加の通常を別日へ動かした形など）の出席・振無休は materialize 対象外（在庫を経由していない）だが、
        //   休日設定（includeManualAddedLessons）では配置の手動追加と同じく §B-3 と同根拠で返す（regression-reviewer M-2・2026-10-07）。
        //   振替元日＋時限で積む（配置の規則と同じ）。absent は mark-absent が算出 origin で返し済み／moved は移動先が会計を持つので対象外。
        if (includeManualAddedLessons && statusEntry.manualAdded && HOLIDAY_STOCK_RETURNABLE_STATUSES.has(statusEntry.status)) {
          statusStamps[studentIndex] = returnEntryToStock(statusEntry, statusEntry.makeupSourceDate, parseOriginSlotNumber(statusEntry.makeupSourceLabel))
          continue
        }
        // 在庫由来（再浮上に任せる）／移動マーカー／手動追加の出席・振無休（休日設定以外）／確定済み。
        // ★在庫由来は「配置が消える＝台帳 origin が自動で再浮上」で返却が済むので、控えは 'none'
        //   （解除で席へ戻せば自動で再消化される＝台帳を触ってはいけない）。
        statusStamps[studentIndex] = { kind: 'none' }
        continue
      }
      movedStudentCount += 1
      returnedEntryIds.push(statusEntry.id)
      statusStamps[studentIndex] = {
        kind: 'makeup',
        originDateKey: materializedResult.origin?.dateKey,
        originSlotNumber: materializedResult.origin?.slotNumber ?? undefined,
        fallbackAdded: materializedResult.fallbackAdded,
      }
      continue
    }
    if (!HOLIDAY_STOCK_RETURNABLE_STATUSES.has(statusEntry.status)) continue // absent/moved は会計済みなので触らない
    if (!includeRegularLessons && statusEntry.lessonType !== 'special') continue // 全コマ削除では通常・体験・増コマを返さない
    statusStamps[studentIndex] = returnEntryToStock(statusEntry, cellDateKey, cellSlotNumber)
  }

  return {
    ledgers: { manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, fallbackLectureStockStudents, fallbackMakeupStudents },
    movedStudentCount,
    returnedEntryIds,
    stockReturnStamps: { placementStamps, statusStamps },
  }
}

// `holiday` 記録へ「休日設定で在庫へ返した控え」を焼き込む唯一の場所(2026-09-20)。
// 控えが無い(undefined)ときはフィールドを付けない＝**旧データと同じ形**にする(付ける/付けないの差だけで
// 「巻き戻せる記録か」を判別するため。空オブジェクトを入れると旧データと区別できなくなる)。
function withHolidayStockReturnStamp(record: StudentStatusEntry, stamp: HolidayStockReturnStamp | undefined): StudentStatusEntry {
  return stamp ? { ...record, holidayStockReturn: stamp } : record
}

// 休日設定(D5・オーナー確定 2026-09-16)で、机1つ分の中身を**記録として残す**純関数。
// 従来は `desk.statusSlots = undefined; desk.lesson = undefined` で全部消していたため、
// 「誰がその日に何を予定していたか」「誰が休んだ/出席していたか」が盤面からも日程表からも消えていた。
//
// ⚠️ **この関数は在庫台帳(ledgers)を一切触らない。** 在庫会計は必ず先に
//    `reconcileHolidayDeskStockReturns` が済ませ、この関数はその結果を「表示」へ写すだけ。
//    ここで会計を足すと INV-06(在庫の実態一致)違反になる。呼ぶ順序は「在庫戻し → 記録変換」で固定。
//
// 変換規則(§2-4):
//   - 既存の出欠記録 moved / absent … **そのまま残す**(会計済み。moved は移動先が、absent は台帳が持つ)。
//   - 既存の出欠記録 attended / absent-no-makeup … 在庫へ返し終えた＝会計を持たないので `holiday` へ変換
//     (id は保持。解除・監査で同一性を追えるようにするため)。
//   - 配置(lesson.studentSlots)の生徒 … `holiday` の表示専用記録を作る。ただし**同じ index に既存の
//     出欠記録があるときは既存を優先**する(会計を持つ記録を表示専用の記録で上書きしない)。
//   - 体験(trial) … 記録を作らない(日程表に載らず在庫も持たないため)。
//   - `enabled=false`(機能フラグ OFF) … 従来どおり全消去。既存の挙動と完全に一致させる。
//
// ★2026-09-20(オーナー確定・休日解除は逆操作): 作った `holiday` 記録に、直前の会計点が返した内容の控え
//   (`stockReturns` = `reconcileHolidayDeskStockReturns` の `stockReturnStamps`)を焼き込む。**台帳は触らない**
//   (控えを持つだけ)。控えが無い記録は解除で席へ戻さない(この改定より前のデータ＝巻き戻せない・安全側)。
export function convertHolidayDeskEntriesToRecords(params: {
  desk: DeskCell
  cell: SlotCell
  enabled: boolean
  stockReturns?: {
    placementStamps: Array<HolidayStockReturnStamp | undefined>
    statusStamps: Array<HolidayStockReturnStamp | undefined>
  }
}) {
  const { desk, cell, enabled, stockReturns } = params
  if (!enabled) {
    desk.statusSlots = undefined
    desk.lesson = undefined
    return
  }

  const nextStatusSlots: [StudentStatusEntry | null, StudentStatusEntry | null] = [null, null]
  for (let studentIndex = 0; studentIndex < 2; studentIndex += 1) {
    const existing = desk.statusSlots?.[studentIndex] ?? null
    if (existing) {
      nextStatusSlots[studentIndex] = HOLIDAY_RECORD_CONVERTED_STATUSES.has(existing.status)
        ? withHolidayStockReturnStamp({ ...existing, status: 'holiday' }, stockReturns?.statusStamps[studentIndex])
        : { ...existing }
      continue
    }
    const student = desk.lesson?.studentSlots[studentIndex] ?? null
    if (!student) continue
    if (student.lessonType === 'trial') continue
    nextStatusSlots[studentIndex] = withHolidayStockReturnStamp(
      buildStudentStatusEntry(student, cell, desk, 'holiday'),
      stockReturns?.placementStamps[studentIndex],
    )
  }

  desk.statusSlots = nextStatusSlots.some((entry) => entry) ? nextStatusSlots : undefined
  desk.lesson = undefined
}

// 休日解除で復元できなかった理由(メッセージと確認ダイアログに出す)。
//   'legacy-record'    … 控え(holidayStockReturn)が無い旧データ。巻き戻し量が決められないので触らない。
//   'seat-taken'       … 休日中/解除後にその席へ別の生徒が入っている。上書きしない。
//   'makeup-in-record' … 休日で出た振替を別日に組み、そこに出欠記録が付いている(実施済み)。授業を消さない。
export type HolidayReleaseSkipReason = 'legacy-record' | 'seat-taken' | 'makeup-in-record'

export type HolidayReleaseRemovedMakeup = {
  studentName: string
  dateKey: string
  slotNumber: number
  lessonType: 'makeup' | 'special'
}

export type HolidayReleaseRestorationResult = {
  nextWeeks: SlotCell[][]
  ledgers: HolidayStockLedgers
  /** 席へ戻した生徒の表示名(件数とメッセージに使う)。 */
  restoredStudentNames: string[]
  /**
   * 席へ戻した通常授業の抑止キー。呼び出し側は**このキーを抑止へ積まない/既にあれば外す**。
   * ★積んだままにすると、再マージ(mergeManagedWeek)でテンプレ授業が抑止され、盤面に戻した通常授業が
   *   「テンプレに無い managed lesson」として落とされて消える(INV-12/INV-03 の穴)。
   */
  restoredOccurrenceKeys: string[]
  /** 別日に組まれていて消した振替/講習コマ。 */
  removedMakeups: HolidayReleaseRemovedMakeup[]
  skipped: Array<{ studentName: string; reason: HolidayReleaseSkipReason }>
  /**
   * 決定記録 48（2026-10-25・(b)-2・templateDiffApply の教室だけ）: 戻す席に別の生徒が居たので、その机の**下段（保留・緑）**へ戻した生徒の表示名。
   * 在庫の巻き戻し・別日のコマの削除は席へ戻したときと同じ（下段の授業も在庫・回数に数える＝INV-06）。restoredStudentNames には含めない。
   */
  pendingRestoredStudentNames: string[]
  /**
   * 決定記録 59（2026-11-01・オーナー決定「広げる」・(b)-2）: 戻す席に**手入力の印の生徒**が居たので、その生徒を同じ机・同じ席の下段（保留・緑）へ残し、
   * 戻す通常授業を席（上段）へ置いた机の、下段へ残した生徒の表示名（「上段＝テンプレ／下段＝手入力」）。戻した生徒は restoredStudentNames に入る。
   */
  displacedOccupantNames: string[]
  /** 下段へ戻した結果の保留マップ（保留マップを渡したときだけ。変化が無ければ入力と同じ参照）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
}

// 「休日設定で出た未消化を、別日に組んだコマ」を探す。origin の一致条件は控え(stamp)の日付＋時限で、
// 在庫キー(振替=生徒×科目 / 講習=生徒×科目×講習期間)も突き合わせる。
// ★素朴に「日付だけ」で探すと同じ日付の別 origin(同日2コマ)を取り違えるので、時限が分かるときは時限一致を優先する
//   (resolveRemainingOriginToken と同じ「行自身の値で照合する」方針)。
// ★出欠記録(statusSlots)側に一致するコマがあれば `blocked`。実施済み(出席・休み・振無休)の授業は消さない。
//   moved / holiday は会計を持たない表示専用記録なので無視する(移動先の配置が別に見つかる)。
function findHolidayReleaseMakeupConsumption(params: {
  weeks: SlotCell[][]
  releasedDateKey: string
  stamp: HolidayStockReturnStamp
  record: StudentStatusEntry
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
}): { blocked: boolean; placement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null } {
  const { weeks, releasedDateKey, stamp, record, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  const originDateKey = stamp.originDateKey
  if (!originDateKey) return { blocked: false, placement: null }

  const expectedLessonType = stamp.kind === 'lecture' ? 'special' : 'makeup'
  const expectedStockKey = stamp.kind === 'lecture'
    ? buildLectureStockKey(resolveLectureStockStudentKey(record, managedStudentByAnyName, resolveDisplayName), record.subject, record.specialSessionId)
    : buildMakeupStockKey(resolveStockId(record as unknown as StudentEntry), record.subject)

  const matches = (entry: Pick<StudentEntry, 'name' | 'subject' | 'lessonType' | 'managedStudentId' | 'makeupSourceDate' | 'makeupSourceLabel' | 'specialSessionId' | 'manualAdded'>) => {
    if (entry.lessonType !== expectedLessonType) return false
    // ★手動追加（manualAdded）のコマは在庫を消費した配置ではないので「別日に組んだコマ」の候補にしない（regression-reviewer L-3・2026-10-07）。
    //   2026-10-07 以降は手動追加の振替にも 'makeup' の控えが付くため、同じ振替元日・同じ在庫キーの別日の手動追加コマを取り違えて消しうる。
    if (entry.manualAdded) return false
    if (entry.makeupSourceDate !== originDateKey) return false
    const stockKey = stamp.kind === 'lecture'
      ? buildLectureStockKey(resolveLectureStockStudentKey(entry, managedStudentByAnyName, resolveDisplayName), entry.subject, entry.specialSessionId)
      : buildMakeupStockKey(resolveStockId(entry as StudentEntry), entry.subject)
    return stockKey === expectedStockKey
  }
  const isExactSlot = (entry: { makeupSourceLabel?: string }) => (
    stamp.originSlotNumber != null && parseOriginSlotNumber(entry.makeupSourceLabel) === stamp.originSlotNumber
  )

  let fallbackPlacement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null = null
  let exactPlacement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null = null

  for (const week of weeks) {
    for (const cell of week) {
      if (cell.dateKey === releasedDateKey) continue // 解除する日そのもの(戻した席)は「別日」ではない
      for (const desk of cell.desks) {
        for (const statusEntry of desk.statusSlots ?? []) {
          if (!statusEntry) continue
          if (isStaleSeatMarkerStatus(statusEntry.status)) continue // moved / holiday は会計を持たない
          if (matches(statusEntry)) return { blocked: true, placement: null }
        }
        const studentSlots = desk.lesson?.studentSlots ?? []
        for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
          const entry = studentSlots[studentIndex]
          if (!entry || !matches(entry)) continue
          const found = { desk, studentIndex, cell, entry }
          if (isExactSlot(entry)) exactPlacement = exactPlacement ?? found
          else fallbackPlacement = fallbackPlacement ?? found
        }
      }
    }
  }

  return { blocked: false, placement: exactPlacement ?? fallbackPlacement }
}

// INV-06 / spec-makeup-stock §B-2-2c(オーナー確定 2026-09-20): **休日解除は休日設定の逆操作**。
// 休日設定で作った `holiday` 記録の生徒を元の席へ戻し、設定時に在庫へ返した分を**控え(holidayStockReturn)
// どおりに**巻き戻し、その未消化を既に別日へ組んでいたらその振替/講習コマを盤面から消す(在庫は中立)。
//
// ★対称性の作り方(往復で台帳が完全一致する根拠):
//   - 振替(kind:'makeup') … 設定時に積んだ origin を1件外す。**別日のコマを消しても外す**
//     (振替の消化は盤面走査で決まるので、コマを消せば消化 −1・origin を外して ±0)。
//   - 講習(kind:'lecture') … 別日のコマを**消していないときだけ** −1 と origin 消費を積み直す。
//     消したときは「設定時の +1」と「別日配置の −1」が打ち消し合っているので台帳を触ってはいけない
//     (講習在庫はデルタ台帳＝盤面を走査しないため。触ると誤減する)。
//   - 未管理生徒の表示名フォールバックは**この休日設定で新規に足した分だけ**消す(`fallbackAdded`)。
// ★対象は `holiday` 記録だけ。`absent`(会計の根拠)・`moved`(移動先が会計を持つ)・他の記録は触らない。
// ★席が別の生徒で埋まっている/控えが無い旧データ/別日の振替に出欠記録が付いている場合は**復元しない**
//   (安全側。台帳も盤面も触らず記録を残し、件数だけ呼び出し側へ返す)。
// ⚠️ 呼び出しは休日解除ハンドラの1点だけ。再マージ effect や読込経路で走らせてはいけない(INV-03)。
export function computeHolidayReleaseRestoration(params: {
  weeks: SlotCell[][]
  dateKey: string
  ledgers: HolidayStockLedgers
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /**
   * 決定記録 48（2026-10-25・spec-template-behavior §H Q42・機能フラグ templateDiffApply の教室だけ渡す）:
   * 戻す席に別の生徒が居る（'seat-taken'）とき、戻さずに記録を残す代わりに**その机の下段（保留・緑）へ戻す**（上段＝席に居る生徒）。
   * 在庫の巻き戻し・別日のコマの削除は席へ戻したときと同じ。null / 省略＝従来どおり（戻さず記録を残す・件数だけ知らせる）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 下段を作った日時（ISO）。省略時は現在時刻。 */
  createdAt?: string
  /** 機能フラグ templateDiffApply の教室だけ true（席へ戻した授業の抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。 */
  templateOriginRules?: boolean
}): HolidayReleaseRestorationResult {
  const { dateKey, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  const pendingRestoredStudentNames: string[] = []
  const displacedOccupantNames: string[] = []
  const nextWeeks = cloneWeeks(params.weeks)
  let ledgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.ledgers.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.ledgers.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.ledgers.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.ledgers.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.ledgers.fallbackMakeupStudents },
  }
  const restoredStudentNames: string[] = []
  const restoredOccurrenceKeys: string[] = []
  const removedMakeups: HolidayReleaseRemovedMakeup[] = []
  const skipped: Array<{ studentName: string; reason: HolidayReleaseSkipReason }> = []

  const targets: Array<{ desk: DeskCell; studentIndex: number; record: StudentStatusEntry }> = []
  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey !== dateKey) continue
      for (const desk of cell.desks) {
        const statusSlots = desk.statusSlots ?? []
        for (let studentIndex = 0; studentIndex < statusSlots.length; studentIndex += 1) {
          const record = statusSlots[studentIndex]
          if (record?.status !== 'holiday') continue
          targets.push({ desk, studentIndex, record })
        }
      }
    }
  }

  const cellByDesk = new Map<DeskCell, { cell: SlotCell; deskIndex: number }>()
  for (const week of nextWeeks) for (const cell of week) cell.desks.forEach((desk, deskIndex) => cellByDesk.set(desk, { cell, deskIndex }))

  for (const { desk, studentIndex, record } of targets) {
    const studentName = resolveDisplayName(record.name)
    const stamp = record.holidayStockReturn
    if (!stamp) {
      skipped.push({ studentName, reason: 'legacy-record' })
      continue
    }
    // 決定記録 48（(b)-2）: 席に別の生徒が居るとき、保留マップを渡されていれば**その机の下段**へ戻す（上段＝席に居る生徒）。
    // 渡されていない（フラグ OFF）／同じ机の下段にも入らない（別の机へ勝手に逃がさない）ときは従来どおり戻さず記録を残す。
    // 下段へ入るかは在庫の巻き戻しより**前**に決める（入らないのに台帳だけ巻き戻さない）。placeIntoPendingLower は入力を変えない純関数。
    const seatTaken = Boolean(desk.lesson?.studentSlots[studentIndex])
    const restoredStudent = buildStudentEntryFromStatus(record)
    const location = cellByDesk.get(desk)
    // 決定記録 59（オーナー決定 2026-11-01「広げる」・(b)-2）: 席に**手入力の印の生徒**が居るなら、緑 2 行の「上段＝テンプレ／下段＝手入力」を保つ＝
    // 戻す通常授業（テンプレの出現）を席（上段）へ置き、席に居た手入力の生徒を同じ机・同じ席の下段へ残す。押し出せるかの判定は Q40-2 の満席と同じ
    // 権威関数 planFullDeskDisplacement（手入力の印 studentHasManualMark・机がまだ保留でない・その席に出欠記録が無い）。戻す記録自身がその席の
    // 出欠記録（holiday）なので、判定にはその記録を外した机を渡す。対象は記録の席だけ（別の席の生徒は動かさない＝下段も同じ机・同じ席のときだけ）。
    // 席の生徒がテンプレの通常生徒（印なし）のときだけ、従来どおり戻す通常授業を下段へ（下の lowerPlacement・理由文で区別）。
    const displacementView = location
      ? { ...location.cell, desks: location.cell.desks.map((entry, index) => (index === location.deskIndex ? { ...desk, statusSlots: (desk.statusSlots ?? []).map((status, seat) => (seat === studentIndex ? null : status)) as DeskCell['statusSlots'] } : entry)) }
      : null
    const displacement = seatTaken && nextTemplatePendingDesks && location && displacementView
      ? planFullDeskDisplacement(displacementView, nextTemplatePendingDesks, location.deskIndex, studentIndex, dateKey)
      : null
    const displacedOccupant = displacement && displacement.seatIndex === studentIndex ? displacement.occupant : null
    const displacedPlacement = displacedOccupant && nextTemplatePendingDesks && location
      ? placeIntoPendingLower({
        cell: location.cell, pendingDesks: nextTemplatePendingDesks, preferredDeskIndex: location.deskIndex, preferredSeat: studentIndex, student: displacedOccupant,
        effectiveStartDate: dateKey, createdAt: params.createdAt ?? new Date().toISOString(), kind: 'holiday-release-displaced',
        note: `休日設定の解除（${dateKey}）で戻した通常授業がこの席に入るため、休みの間に手で置いた授業を下段（保留）に残しました。室長が採用か移動で片づけてください。`,
      })
      : null
    const restoreDisplacing = Boolean(displacedPlacement && location && displacedPlacement.deskIndex === location.deskIndex && displacedPlacement.seatIndex === studentIndex)
    // ★下段へ戻す授業には手入力の印（manualAdded）を付ける（regression-reviewer H-1・2026-10-25）: 下段の通常授業は印が無いと保留中の再保存（Q29）の
    //   候補から外れ、1 行に戻った後も Q21-8 の「印を持たない通常生徒を外す」で落ちる＝黙って消える。抑止キーを残したまま手で足し直した通常授業と同じ形
    //   （2026-10-07 の「手動追加の通常授業はテンプレの出現ではない」）にそろえる。会計: 削除時の −1 は手動追加と同じく積まない（INV-05・Q42-3・オーナー了承 2026-10-25＝決定記録 49。専用の印に分ける案は不採用）。
    const lowerStudent: StudentEntry = { ...restoredStudent, manualAdded: true }
    const lowerPlacement = seatTaken && !restoreDisplacing && nextTemplatePendingDesks && location
      ? placeIntoPendingLower({
        cell: location.cell, pendingDesks: nextTemplatePendingDesks, preferredDeskIndex: location.deskIndex, preferredSeat: studentIndex, student: lowerStudent,
        effectiveStartDate: dateKey, createdAt: params.createdAt ?? new Date().toISOString(), kind: 'holiday-release-seat-taken',
        note: `休日設定の解除（${dateKey}）で戻す席に別の生徒が居たため、保留（下段）に戻しました（席の生徒はテンプレの通常授業か、机が既に保留のため、戻す授業を下段にしました）。室長が動かすか採用で片づけてください。`,
      })
      : null
    const restoreToLower = Boolean(seatTaken && !restoreDisplacing && lowerPlacement && location && lowerPlacement.deskIndex === location.deskIndex)
    if (seatTaken && !restoreDisplacing && !restoreToLower) {
      skipped.push({ studentName, reason: 'seat-taken' })
      continue
    }

    // 既に別日へ組んである振替/講習コマを探す(消せないものが見つかったら復元しない)。
    // ★`kind:'none'` も検査する(2026-09-20・INV-06 レビュー指摘): 'none' には「**在庫由来**の振替(休日設定では
    //   台帳を積まない＝配置が消えると台帳 origin が自動で再浮上する)」が含まれる。再浮上した分を別日へ
    //   組み直してから解除すると、別日のコマが残ったまま元の席も復活して **1 origin に 2 コマ**になる
    //   (INV-06 の在庫実態一致／INV-12 の一意性が崩れる)。控えに origin を持たないので、記録自身の
    //   `makeupSourceDate` / `makeupSourceLabel` を origin として同じ検査にかける(「行自身の値で照合する」方針)。
    //   手動追加(manualAdded)は在庫を消化していない＝再浮上しないので対象外(別日のコマを消してはいけない)。
    //   講習の 'none'(手動追加の講習)も在庫を経由していないので対象外。
    //   ★2026-10-07 以降の休日設定は手動追加にも 'makeup' / 'lecture' の控えを焼き込む(Issue #73・§B-2-2b)ので、
    //     ここへ来る「'none'＋manualAdded」はそれより前に休日設定した旧記録。返していないものを巻き戻してはいけないので据え置く。
    //   台帳は触らない: 別日のコマを消す ⇒ origin が再浮上 → 席を戻す ⇒ 再び消化 で ±0(在庫中立)。
    const consumptionStamp: HolidayStockReturnStamp | null = stamp.kind !== 'none'
      ? stamp
      : (record.lessonType === 'makeup' && record.makeupSourceDate && !record.manualAdded
        ? { kind: 'makeup', originDateKey: record.makeupSourceDate, originSlotNumber: parseOriginSlotNumber(record.makeupSourceLabel) ?? undefined }
        : null)
    const consumption = !consumptionStamp
      ? { blocked: false, placement: null }
      : findHolidayReleaseMakeupConsumption({
        weeks: nextWeeks,
        releasedDateKey: dateKey,
        stamp: consumptionStamp,
        record,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
    if (consumption.blocked) {
      skipped.push({ studentName, reason: 'makeup-in-record' })
      continue
    }

    if (consumption.placement) {
      const { desk: placementDesk, studentIndex: placementIndex, cell: placementCell, entry } = consumption.placement
      removeStudentFromDeskLesson(placementDesk, placementIndex)
      removedMakeups.push({
        studentName,
        dateKey: placementCell.dateKey,
        slotNumber: placementCell.slotNumber,
        lessonType: entry.lessonType === 'special' ? 'special' : 'makeup',
      })
    }

    if (stamp.kind === 'makeup' && stamp.originDateKey) {
      const stockKey = buildMakeupStockKey(resolveStockId(record as unknown as StudentEntry), record.subject)
      ledgers = {
        ...ledgers,
        // 控えの時限を渡す＝休日設定で積んだ origin と同じ形のものだけを外す(同日2コマの取り違え防止)。
        manualMakeupAdjustments: removeMakeupOrigin(ledgers.manualMakeupAdjustments, stockKey, stamp.originDateKey, stamp.originSlotNumber),
      }
      if (stamp.fallbackAdded) {
        const { [stockKey]: _removed, ...restFallback } = ledgers.fallbackMakeupStudents
        ledgers = { ...ledgers, fallbackMakeupStudents: restFallback }
      }
    } else if (stamp.kind === 'lecture') {
      const lectureStockKey = buildLectureStockKey(
        resolveLectureStockStudentKey(record, managedStudentByAnyName, resolveDisplayName),
        record.subject,
        record.specialSessionId,
      )
      if (!consumption.placement) {
        // 別日に組み直していない＝設定時の「+1 と origin」がそのまま残っているので取り消す。
        // ★removeLectureStockCount は使わない(0以下でキーが消え配置済みが未消化に再出現する・負値デルタ台帳)。
        const reconsumed = reconsumeSessionLectureStock({
          manualLectureStockCounts: ledgers.manualLectureStockCounts,
          manualLectureStockOrigins: ledgers.manualLectureStockOrigins,
          stockKey: lectureStockKey,
          origin: {
            sessionId: record.specialSessionId,
            originDateKey: stamp.originDateKey,
            originSlotNumber: stamp.originSlotNumber,
          },
        })
        ledgers = {
          ...ledgers,
          manualLectureStockCounts: reconsumed.nextManualLectureStockCounts,
          manualLectureStockOrigins: reconsumed.nextManualLectureStockOrigins,
        }
      }
      if (stamp.fallbackAdded) {
        const { [lectureStockKey]: _removed, ...restFallback } = ledgers.fallbackLectureStockStudents
        ledgers = { ...ledgers, fallbackLectureStockStudents: restFallback }
      }
    }

    if (restoreToLower && lowerPlacement) {
      // 決定記録 48（(b)-2）: 席に別の生徒が居るので、その机の下段（保留・緑）へ戻す（上段＝席に居る生徒・記録は消す）。
      nextTemplatePendingDesks = lowerPlacement.nextPendingDesks
      setDeskStudentStatus(desk, studentIndex, null)
      pendingRestoredStudentNames.push(studentName)
    } else {
      if (restoreDisplacing && displacedPlacement && displacedOccupant) {
        // 決定記録 59（(b)-2）: 席に居た手入力の生徒を同じ机・同じ席の下段（保留・緑）へ残し、席は戻す通常授業で上書きする（上段＝テンプレ／下段＝手入力）。
        // もう一方の席が空なら lesson を記録の元の lesson id で作り直す（下の restoreStudentToDesk の再マージの畳み込みを効かせる・INV-12）。
        nextTemplatePendingDesks = displacedPlacement.nextPendingDesks
        displacedOccupantNames.push(resolveDisplayName(displacedOccupant.name))
        const otherSeatLive = (desk.lesson?.studentSlots ?? []).some((entry, seat) => seat !== studentIndex && Boolean(entry))
        if (!otherSeatLive) desk.lesson = undefined
        else if (desk.lesson) desk.lesson = { ...cloneDeskLesson(desk.lesson), studentSlots: desk.lesson.studentSlots.map((entry, seat) => (seat === studentIndex ? null : entry)) as [StudentEntry | null, StudentEntry | null] }
      }
      // 席へ戻す(記録は消す)。lesson は記録が持つ元の lesson id で作り直すので、テンプレ再マージは
      // lessonId 一致で同じ授業として畳める＝同じ生徒が同じコマに二重に出ない(INV-12)。
      restoreStudentToDesk(desk, studentIndex, record)
      setDeskStudentStatus(desk, studentIndex, null)
    }
    // ★手動追加(manualAdded)の通常授業はテンプレの出現(occurrence)ではないので抑止キーを返さない(兄弟監査 2026-10-07・INV-12/INV-03)。
    //   返すと、同じ生徒×科目×日付×時限のテンプレ授業を「削除」して手動で足し直していた席で、解除がその削除の抑止を外し、
    //   再マージでテンプレ授業が復活して手動追加と二重に出る。手動追加の席はテンプレ側の抑止に触れず戻すだけでよい。
    // ★下段へ戻した通常授業の抑止キーは**外さない**（決定記録 48・(b)-2）: 上段には別の生徒が居るので、抑止を外すと再マージがテンプレの授業を
    //   別の空き机へ置き、下段と 2 か所になる（INV-12）。下段が 1 行に戻る（Q28）ときは机の授業として戻るので抑止はそのままでよい。
    // INV-12（2026-11-07）: 科目だけ編集したテンプレの授業はテンプレの科目のキーも返す（フラグ OFF）。返さないと解除がテンプレの科目のキーを
    //   新たに積み（resolveHolidayReleaseSuppressedOccurrences）、戻した授業がテンプレの席ごと抑止されて再マージで消える。
    const occurrenceKeys = restoredStudent.manualAdded || restoreToLower
      ? null
      : resolveSuppressedRegularLessonOccurrenceKeys(restoredStudent, record.dateKey, record.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) })
    if (occurrenceKeys) restoredOccurrenceKeys.push(...occurrenceKeys)
    if (!restoreToLower) restoredStudentNames.push(studentName)
  }

  return { nextWeeks, ledgers, restoredStudentNames, restoredOccurrenceKeys, removedMakeups, skipped, pendingRestoredStudentNames, displacedOccupantNames, ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}) }
}

const HOLIDAY_RELEASE_SKIP_LABELS: Record<HolidayReleaseSkipReason, string> = {
  'legacy-record': 'この機能より前に作られた記録のため',
  'seat-taken': '席に別の生徒がいるため',
  'makeup-in-record': '別日に組んだコマに出欠記録があるため',
}

// 休日解除で戻せなかった理由を室長向けの1行にまとめる(確認ダイアログと完了メッセージで共有)。
export function summarizeHolidayReleaseSkips(skipped: Array<{ reason: HolidayReleaseSkipReason }>) {
  const counts = new Map<HolidayReleaseSkipReason, number>()
  for (const entry of skipped) counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1)
  return Array.from(counts.entries())
    .map(([reason, count]) => `${HOLIDAY_RELEASE_SKIP_LABELS[reason]}${count}件`)
    .join('・')
}

// spec-lecture-stock §6 / spec-schedule-pdf §D: ストック由来(session)講習の配置時、提出された授業時間を
// 盤面コマの noteSuffix('60'/'45'/'') として持たせ、日程表にも反映できるようにする。未設定=90='' 。
function resolveSessionLectureNoteSuffix(specialSessions: SpecialSessionRow[], sessionId: string | undefined, studentId: string | undefined, subject: string): string {
  if (!sessionId || !studentId) return ''
  const session = specialSessions.find((entry) => entry.id === sessionId)
  const minutes = resolveLectureSubjectDuration(session?.studentInputs[studentId], subject)
  return minutes === 60 ? '60' : minutes === 45 ? '45' : ''
}

function buildDatePriorityScore(dateKey: string) {
  return 99999999 - Number(dateKey.replace(/-/g, ''))
}

function buildDateSpacingRegularityScore(dateKeys: string[]) {
  const uniqueDateKeys = Array.from(new Set(dateKeys)).sort()
  if (uniqueDateKeys.length <= 1) return 1
  if (uniqueDateKeys.length === 2) return 2

  const gaps = uniqueDateKeys.slice(1).map((dateKey, index) => {
    const current = parseDateKey(dateKey)
    const previous = parseDateKey(uniqueDateKeys[index] ?? dateKey)
    return Math.round((current.getTime() - previous.getTime()) / 86400000)
  })
  const averageGap = gaps.reduce((total, gap) => total + gap, 0) / gaps.length
  const deviation = gaps.reduce((total, gap) => total + Math.abs(gap - averageGap), 0) / gaps.length

  if (deviation <= 0.5) return 3
  if (deviation <= 1.5) return 2
  if (deviation <= 3) return 1
  return 0
}

function toDateDayNumber(dateKey: string) {
  return Math.floor(parseDateKey(dateKey).getTime() / 86400000)
}

function appendSuppressedRegularLessonOccurrence(occurrences: string[], occurrenceKey: string) {
  return occurrences.includes(occurrenceKey) ? occurrences : [...occurrences, occurrenceKey]
}

function removeSuppressedRegularLessonOccurrence(occurrences: string[], occurrenceKey: string) {
  return occurrences.filter((current) => current !== occurrenceKey)
}

// 権威関数 resolveSuppressedRegularLessonOccurrenceKeys の戻り値（0〜2 本）をまとめて積む／外す。キーが無ければ同じ配列を返す。
function appendSuppressedRegularLessonOccurrences(occurrences: string[], occurrenceKeys: readonly string[]) {
  return occurrenceKeys.reduce((current, key) => appendSuppressedRegularLessonOccurrence(current, key), occurrences)
}

function removeSuppressedRegularLessonOccurrences(occurrences: string[], occurrenceKeys: readonly string[]) {
  if (occurrenceKeys.length === 0) return occurrences
  const removing = new Set(occurrenceKeys)
  return occurrences.filter((current) => !removing.has(current))
}

function cloneScheduleCountAdjustments(adjustments: ScheduleCountAdjustmentEntry[] = []) {
  return adjustments.map((entry) => ({ ...entry }))
}

function appendScheduleCountAdjustment(adjustments: ScheduleCountAdjustmentEntry[], nextEntry: ScheduleCountAdjustmentEntry) {
  const studentKey = nextEntry.studentKey.trim()
  const subject = nextEntry.subject.trim()
  const dateKey = nextEntry.dateKey.trim()
  const delta = Number.isFinite(Number(nextEntry.delta)) ? Math.trunc(Number(nextEntry.delta)) : 0

  if (!studentKey || !subject || !dateKey || delta === 0) return cloneScheduleCountAdjustments(adjustments)

  const nextAdjustments = cloneScheduleCountAdjustments(adjustments)
  const existingIndex = nextAdjustments.findIndex((entry) => (
    entry.studentKey === studentKey
    && entry.subject === subject
    && entry.countKind === nextEntry.countKind
    && entry.dateKey === dateKey
  ))

  if (existingIndex < 0) {
    nextAdjustments.push({
      studentKey,
      subject,
      countKind: nextEntry.countKind,
      dateKey,
      delta,
    })
  } else {
    const updatedDelta = nextAdjustments[existingIndex]!.delta + delta
    if (updatedDelta === 0) {
      nextAdjustments.splice(existingIndex, 1)
    } else {
      nextAdjustments[existingIndex] = {
        ...nextAdjustments[existingIndex]!,
        delta: updatedDelta,
      }
    }
  }

  return nextAdjustments.sort((left, right) => (
    left.studentKey.localeCompare(right.studentKey, 'ja')
    || left.dateKey.localeCompare(right.dateKey)
    || left.countKind.localeCompare(right.countKind)
    || left.subject.localeCompare(right.subject, 'ja')
  ))
}

export function appendDeletedStudentScheduleCountAdjustment(
  adjustments: ScheduleCountAdjustmentEntry[],
  student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'lessonType' | 'manualAdded'> & { studentId?: string },
  dateKey: string,
  managedStudentIdOverride?: string,
) {
  if (student.manualAdded) return adjustments
  return appendScheduleCountAdjustment(adjustments, {
    studentKey: (managedStudentIdOverride ?? student.managedStudentId ?? student.studentId ?? student.name).trim(),
    subject: student.subject,
    countKind: student.lessonType === 'special' ? 'special' : 'regular',
    dateKey,
    delta: -1,
  })
}

/**
 * 単発削除で「講習の希望数」を提出データ側（`subjectSlots`）で減らす対象か。＝在庫由来(session)の講習。
 * 希望数の呼称・正本は `docs/spec-invariants.md` INV-05（回数表示の実配置一致）に従う。
 */
export function isSessionLectureDeletion(student: Pick<StudentEntry, 'lessonType' | 'specialStockSource'>) {
  return student.lessonType === 'special' && student.specialStockSource === 'session'
}

/**
 * 単発削除の希望数会計。生徒日程表の講習「希望数」を減らす正本は 2 系統ある。
 *  - 在庫由来(session)の講習 … 正本＝提出データ `subjectSlots`（`decrementSubjectSlots: true` を返す）
 *  - それ以外 … 正本＝表示調整 `scheduleCountAdjustments`（`nextAdjustments` に −1 を積んで返す）
 *
 * ★**2つの帳簿の行き先をこの1関数だけで決める**。呼び出し側は戻り値を配るだけにし、
 *   「どちらを減らすか」を各所で独立に判定しない。両方積むと 1 回の削除で希望数が 2 減り、
 *   削除しただけで「希望数と一致していません！」が逆向きに出る（v1.5.468 で修正した本丸のバグ）。
 *   `74c830d` は subjectSlots −1 を足したときに旧経路の −1 を外し忘れて同じ事故を起こした。
 *   戻り値を分解して片方だけ別経路から取り直すと、その事故がそのまま再発する。
 */
export function resolveDeletedStudentCountAccounting(
  adjustments: ScheduleCountAdjustmentEntry[],
  student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'lessonType' | 'manualAdded' | 'specialStockSource'> & { studentId?: string },
  dateKey: string,
): { nextAdjustments: ScheduleCountAdjustmentEntry[]; decrementSubjectSlots: boolean } {
  if (isSessionLectureDeletion(student)) {
    return { nextAdjustments: adjustments, decrementSubjectSlots: true }
  }
  return {
    nextAdjustments: appendDeletedStudentScheduleCountAdjustment(adjustments, student, dateKey),
    decrementSubjectSlots: false,
  }
}

export function filterTemplateOverwriteHolidayDates(holidayDates: string[], effectiveStartDate: string) {
  return holidayDates.filter((dateKey) => dateKey < effectiveStartDate)
}

function buildDateCoverageScore(dateKeys: string[]) {
  const uniqueDateKeys = Array.from(new Set(dateKeys)).sort()
  if (uniqueDateKeys.length <= 1) return 0
  return Math.max(0, toDateDayNumber(uniqueDateKeys[uniqueDateKeys.length - 1]!) - toDateDayNumber(uniqueDateKeys[0]!))
}

function buildMinimumGapScore(dateKey: string, existingDateKeys: string[]) {
  if (existingDateKeys.length === 0) return 0
  const candidateDayNumber = toDateDayNumber(dateKey)
  return existingDateKeys.reduce((currentMin, currentDateKey) => (
    Math.min(currentMin, Math.abs(candidateDayNumber - toDateDayNumber(currentDateKey)))
  ), Number.MAX_SAFE_INTEGER)
}

function buildStudentWarningLocationKey(cellId: string, deskIndex: number, studentIndex: number) {
  return `${cellId}__${deskIndex}__${studentIndex}`
}

function isDateWithinRange(dateKey: string, startDate?: string, endDate?: string) {
  if (startDate && dateKey < startDate) return false
  if (endDate && dateKey > endDate) return false
  return true
}

function computeSpecialSessionDateDistance(session: SpecialSessionRow, dateKey: string) {
  if (dateKey >= session.startDate && dateKey <= session.endDate) return 0

  const targetTime = parseDateKey(dateKey).getTime()
  const startTime = parseDateKey(session.startDate).getTime()
  const endTime = parseDateKey(session.endDate).getTime()
  return Math.min(Math.abs(targetTime - startTime), Math.abs(targetTime - endTime))
}

function clearLectureStockAdjustmentsForStudentSession(params: {
  countMap: LectureStockCountMap
  originMap: Record<string, ManualLectureStockOrigin[]>
  fallbackStudents: Record<string, { displayName: string; subject?: string }>
  studentKey: string
  sessionId: string
}) {
  const nextCountMap = Object.fromEntries(Object.entries(params.countMap).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  const nextOriginMap = Object.fromEntries(Object.entries(params.originMap).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  const nextFallbackStudents = Object.fromEntries(Object.entries(params.fallbackStudents).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  return {
    nextCountMap,
    nextOriginMap,
    nextFallbackStudents,
  }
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

// 盤面の 1 週について、固定日（freezeDate。'' なら週全体）以降の管理セルを新テンプレから作り、再マージと同じ当て方・同じ順序
// （通常授業の抑止〔盤面の振替コマ由来を含む〕→ 丸ごと振替の日の足場講師 strip）を当てる。
// ★再マージ（remergeBoardWeekWithManagedData）とテンプレ差分反映の突き合わせ相手（buildTemplateDiffTemplateCells・
//   spec-template-behavior Q21-5）の**共通の準備**。以前は差分反映側が手で写していた（regression-reviewer R-5・2026-09-29 に一本化）。
//   ここを経路ごとに書き写すと、差分反映の結果が再マージの不動点でなくなる（保存直後の effect で書き換わる＝INV-02/INV-03）。
export function buildAppliedManagedPostFreezeCells(week: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  freezeDate: string
}): { postFreezeBoard: SlotCell[]; managedCells: Array<{ raw: SlotCell; applied: SlotCell; scaffoldTeachersStripped: boolean; wholeDayPairSource?: WholeDayPairSourceInfo; wholeDayPairTargetSource?: string }> } {
  const firstDateKey = week[0]?.dateKey ?? getReferenceDateKey(new Date())
  const weekStart = getWeekStart(parseDateKey(firstDateKey))
  const createdWeek = createBoardWeek(weekStart, {
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
  // 段 4（spec-template-conflict-v2 §3・規則の当て順の先頭）: 丸ごと振替の組（D → D'）を管理セル（テンプレの展開）へ当てる。
  // 再マージと差分反映（buildTemplateDiffTemplateCells）はどちらもここを通るので、付け替えの当て方はこの 1 か所だけ（経路ごとに写さない＝不動点・INV-03）。
  const pairApplied = applyWholeDayTransferPairsToManagedWeek(createdWeek, params)
  const managedWeek = pairApplied.week
  const postFreezeBoard = params.freezeDate ? week.filter((c) => c.dateKey >= params.freezeDate) : week
  const postFreezeManaged = params.freezeDate ? managedWeek.filter((c) => c.dateKey >= params.freezeDate) : managedWeek
  const managedCells = applyManagedCellSuppressions(postFreezeManaged, [postFreezeBoard], params.suppressedRegularLessonOccurrences)
  if (pairApplied.sourceInfoByCellId.size === 0 && pairApplied.targetSourceDateByCellId.size === 0) return { postFreezeBoard, managedCells }
  // 監査 重大-1(b): 付け替えの D' の抑止は「D の日付の削除記録」で決める（raw＝抑止前には残す）。再マージ（mergeManagedWeek が raw を見て
  // 盤面の付け替えを外す）と差分反映（applied で置き直す）が同じ答えになる。D' の日付のキー・盤面の振替から導く暗黙のキー（付け替え自身が D を
  // 振替元に持つので全員が当たる）は当てない＝D' 自身のテンプレの削除記録が付け替えを消さない。
  // 再監査 要確認-2: 盤面の振替から導く暗黙のキーは今までどおり効かせる。外すのは付け替えの印がある生徒（D を振替元に持つので全員が当たる）から導く分だけ。
  const boardWithoutPairStudents = postFreezeBoard.map((cell) => (!cell.desks.some((desk) => desk.lesson?.studentSlots.some((student) => student?.wholeDayPairSourceDate)) ? cell : {
    ...cell,
    desks: cell.desks.map((desk) => (!desk.lesson ? desk : { ...desk, lesson: { ...desk.lesson, studentSlots: desk.lesson.studentSlots.map((student) => (student?.wholeDayPairSourceDate ? null : student)) as [StudentEntry | null, StudentEntry | null] } })),
  }))
  const explicitKeys = buildSuppressedManagedOccurrenceKeys([], [boardWithoutPairStudents], params.suppressedRegularLessonOccurrences)
  // INV-03（2026-11-07）: 盤面の振替から導く暗黙のキーは振替の今の科目で作るので、「編集」で科目を変えた D のテンプレの授業（A 数→英）を付け替えの作成で D' へ移し、
  //   D' から別の日へ動かすと、その振替（授業 ID は D のテンプレの授業のまま）から D のテンプレの A（数）を外すキーが導けなかった。再マージは動かした跡の机
  //   （講師を手置きに固定した空き机）へ A を戻さず、テンプレの保存は A を D' に置いて答えが割れていた（机に別の生徒が残るときは両方とも A を D' に置き、A が 2 コマ）。
  //   授業 ID のテンプレの科目のキーも導く（collectMovedTemplateSubjectOccurrenceKeys）。D' に居る移した手入力（印 wholeDayPairMovedFrom）は §2-2 で A を置かないので足さない（従来どおり）。
  for (const key of collectMovedTemplateSubjectOccurrenceKeys([boardWithoutPairStudents])) explicitKeys.add(key)
  return {
    postFreezeBoard,
    managedCells: managedCells.map((entry) => {
      const info = pairApplied.sourceInfoByCellId.get(entry.raw.id)
      if (info) return { ...entry, wholeDayPairSource: info }
      const sourceDateKey = pairApplied.targetSourceDateByCellId.get(entry.raw.id)
      if (!sourceDateKey) return entry
      return { ...entry, wholeDayPairTargetSource: sourceDateKey, applied: { ...suppressManagedStudentsInCell({ ...entry.raw, dateKey: sourceDateKey }, explicitKeys), dateKey: entry.raw.dateKey } }
    }),
  }
}

/**
 * 段 4: 付け替えの移動元 D のセルに添える「D のテンプレの机」（D に「休)」記録を作り直す材料）。
 * templateDesks は D の日付の削除記録を当てる**前**の机。削除記録に当たる生徒は isSuppressed で示し、外すかどうかは記録を作る側
 * （overlayPreparedManagedCells）が D' の記録と合わせて決める（2026-11-08 確認リスト se-7: D' で記録にした生徒は D に「休)」を残す・§4-1-2）。
 */
export type WholeDayPairSourceInfo = { pair: WholeDayTransferPair; templateDesks: DeskCell[]; isSuppressed: (student: StudentEntry) => boolean }

// 段 4: 管理セル（createBoardWeek の結果）に丸ごと振替の組を当てる。D' のセルは D のテンプレ（D を開けた形で作る＝D を休日設定にしても追従する・4-2）
// の同じ時限・同じ机番号へ差し替え、D のセルは空にする（applyWholeDayTransferPairToManagedCell）。組の無い週は参照ごと返す。
// D・D' の日付の明示の削除記録（抑止キー）がある生徒は付け替えにも「休)」記録にも出さない（D' の分は後の抑止で外れる・D の分はここで外す）。
function applyWholeDayTransferPairsToManagedWeek(managedWeek: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
}): { week: SlotCell[]; sourceInfoByCellId: Map<string, WholeDayPairSourceInfo>; targetSourceDateByCellId: Map<string, string> } {
  const sourceInfoByCellId = new Map<string, WholeDayPairSourceInfo>()
  const targetSourceDateByCellId = new Map<string, string>()
  const pairs = parseWholeDayTransferPairs(params.suppressedRegularLessonOccurrences)
  if (pairs.length === 0) return { week: managedWeek, sourceInfoByCellId, targetSourceDateByCellId }
  const weekDates = new Set(managedWeek.map((cell) => cell.dateKey))
  const relevant = pairs.filter((pair) => weekDates.has(pair.sourceDateKey) || weekDates.has(pair.targetDateKey))
  if (relevant.length === 0) return { week: managedWeek, sourceInfoByCellId, targetSourceDateByCellId }
  const explicitKeys = new Set(params.suppressedRegularLessonOccurrences)
  const sourceCellsByPair = new Map<string, Map<number, SlotCell>>()
  const sourceCellsFor = (pair: WholeDayTransferPair) => {
    const cached = sourceCellsByPair.get(pair.sourceDateKey)
    if (cached) return cached
    const openedSettings: ClassroomSettings = { ...params.classroomSettings, forceOpenDates: [...new Set([...params.classroomSettings.forceOpenDates, pair.sourceDateKey])] }
    const sourceWeek = createBoardWeek(getWeekStart(parseDateKey(pair.sourceDateKey)), { ...params, classroomSettings: openedSettings })
    const bySlot = new Map(sourceWeek.filter((cell) => cell.dateKey === pair.sourceDateKey).map((cell) => [cell.slotNumber, cell] as const))
    sourceCellsByPair.set(pair.sourceDateKey, bySlot)
    return bySlot
  }
  const isSuppressedOn = (dateKey: string) => (student: StudentEntry, slotNumber: number) => explicitKeys.has(buildManagedOccurrenceKey(student, dateKey, slotNumber))
  const week = managedWeek.map((cell) => {
    const pair = relevant.find((item) => item.sourceDateKey === cell.dateKey || item.targetDateKey === cell.dateKey)
    if (!pair) return cell
    const role = pair.sourceDateKey === cell.dateKey ? 'source' : 'target'
    const sourceCellsBySlot = sourceCellsFor(pair)
    if (role === 'source') {
      // 「休)」記録の材料: D のテンプレの机と、付け替えに出さない生徒（D の日付の削除記録＝D' で消した・動かした・記録にした）の判定。
      // ★2026-11-08（確認リスト se-7・INV-06）: 削除記録に当たる生徒をここで机から外すと、D' で休み・振無休・出席にした（記録が D' に残る）生徒の
      //   「休)」まで消える（§4-1-2 は「D は休)のまま」）。机は外さずに渡し、D' の記録を見て外すかを overlayPreparedManagedCells が決める。
      const sourceCell = sourceCellsBySlot.get(cell.slotNumber)
      const onSource = isSuppressedOn(pair.sourceDateKey)
      const slotNumber = cell.slotNumber
      sourceInfoByCellId.set(cell.id, { pair, templateDesks: sourceCell?.desks ?? [], isSuppressed: (student) => onSource(student, slotNumber) })
    } else {
      targetSourceDateByCellId.set(cell.id, pair.sourceDateKey)
    }
    // raw（抑止前）には D のテンプレを全部残す。D の日付の削除記録は buildAppliedManagedPostFreezeCells が applied だけに当てる（監査 重大-1(b)）。
    return applyWholeDayTransferPairToManagedCell(cell, { pair: { ...pair, role }, sourceCellsBySlot, formatOriginLabel: formatStockOriginLabel })
  })
  return { week, sourceInfoByCellId, targetSourceDateByCellId }
}

// 盤面の 1 週を名簿・テンプレと突き合わせ直す(読込時と、名簿/テンプレ/設定変更時の effect で共通)。
// 旧実装は同じ処理が 2 か所に複製されていた。挙動は同一のまま関数へ寄せ、退塾生徒の剥がしを先頭に足した(2026-09-15)。
//   1. stripWithdrawnStudentsFromBoardWeek: 今日[JST]以降の退塾生徒のテンプレ由来通常授業を外す(固定日前の週も対象)。
//   2. テンプレ固定日(templateFreezeBeforeDate)より前のセルは再マージしない(INV-10 禁忌: テンプレ反映日以前のコマ表は不変)。
//   3. 固定日以降のセルだけ overlayBoardWeeksOnScheduleCells で再マージする。
/**
 * 第 2 版のテンプレ反映の規則（docs/spec-template-conflict-v2.md §2-2・§2-3・§2-4）を再マージにも当てる指定（機能フラグ templateDiffApply の教室だけ渡す）。
 * 渡すと、そのコマの手入力の生徒・記録（上段＋保留の下段）と同じ生徒、手置き講師（同じコマの別の机）と同じ講師を、テンプレから置かない
 * （templateConflictRules.ts の applyTemplateOriginRulesToManagedCell）。テンプレ保存の結果を再マージの不動点に保つため（INV-03）。
 * 渡さない（null・省略）教室は従来どおり（本番 3 校＝フラグ OFF の挙動は変えない）。
 */
export type TemplateOriginRemergeRules = { pendingDesks: TemplatePendingDeskMap | null }

export function remergeBoardWeekWithManagedData(rawWeek: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  todayKey: string
  templateOriginRules?: TemplateOriginRemergeRules | null
  /** 段 4: 丸ごと振替の D' の記録（盤面全体から作る・buildWholeDayPairTargetRecordLookup）。D の「休)」記録を残すかの判定に使う。 */
  wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null
}): SlotCell[] {
  const week = stripWithdrawnStudentsFromBoardWeek(rawWeek, params.students, params.todayKey)
  const freezeDate = params.classroomSettings.templateFreezeBeforeDate ?? ''
  // Pre-freeze week: 全セルが freezeDate 未満なら managed overlay を完全スキップ（禁忌: テンプレ反映日以前のコマ表は不変）
  const lastDateKey = week[week.length - 1]?.dateKey ?? ''
  if (freezeDate && lastDateKey < freezeDate) return week

  // 管理セルの準備（createBoardWeek → 固定日で分離 → 抑止 → 足場講師 strip）はテンプレ差分反映と共有する（R-5）。
  const { postFreezeBoard, managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate })
  if (!freezeDate) {
    return overlayPreparedManagedCells(managedCells, [week], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords)
  }
  // Mixed week: セル単位で分離し、pre-freeze セルは board データをそのまま保持
  const preFreezeBoard = week.filter((c) => c.dateKey < freezeDate)
  const postFreezeOverlaid = overlayPreparedManagedCells(managedCells, [postFreezeBoard], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords)
  return [...preFreezeBoard, ...postFreezeOverlaid].sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey)
    return a.slotNumber - b.slotNumber
  })
}

// 盤面**全体**(全週)を名簿・テンプレと突き合わせ直す合成関数。週ごとの再マージ + 机数の正規化。
// ★これを 1 か所に寄せている理由(2026-09-21・レビュー指摘・INV-02): 再マージの入口が 3 つある
//   (① 読込 createInitialBoardSnapshot / ② 名簿・テンプレ・設定変更の effect / ③ 退塾掃除の入力づくり)。
//   ③ は「掃除の入力を**再マージ適用後の最新 weeks** にする」ために必要で、①② と同じ結果でなければ
//   掃除の commit が再マージ結果(例: 別の生徒の改名反映)を**明示値で上書きして落とす**。
//   経路ごとに weeks.map(...) を書き写すとその同一性が静かに壊れるので、複製を作らずここを通すこと
//   (studentWithdrawSweep.test.ts / studentWithdrawDateExclusive.test.ts が呼び出し箇所を字面で固定している)。
export function remergeBoardWeeksWithManagedData(weeks: SlotCell[][], inputParams: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  todayKey: string
  /** 第 2 版の規則（機能フラグ templateDiffApply の教室だけ・TemplateOriginRemergeRules）。 */
  templateOriginRules?: TemplateOriginRemergeRules | null
}): SlotCell[][] {
  // 段 4 §9-21: D' に同じ生徒の手入力があって付け替えに置かなかった D の生徒の記録を「休み」に（D と D' は別の週なので盤面全体で当てる）。
  // 段 4（2026-11-08 確認リスト se-7）: D' の記録は D と別の週にあるので、盤面全体から 1 回だけ読んで各週の再マージへ渡す（記録は再マージで変わらない）。
  // 週単位の呼び出しは下の 1 か所だけ（studentWithdrawDateExclusive.test.ts が字面で固定）。
  const params = { ...inputParams, wholeDayPairTargetRecords: buildWholeDayPairTargetRecordLookup(weeks, inputParams.suppressedRegularLessonOccurrences, inputParams.templateOriginRules?.pendingDesks) }
  return settleWholeDayPairBlockedRecords(
    normalizeWeeksDeskCount(weeks.map((week) => remergeBoardWeekWithManagedData(week, params)), params.classroomSettings.deskCount),
    params.suppressedRegularLessonOccurrences, buildWholeDayPairTargetBlockResolver(params.templateOriginRules?.pendingDesks),
  )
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

/**
 * 段 4 §9-21（再監査 重大-A）: D' のコマで付け替えの生徒 S を置かないかを、差分反映・再マージの §2-2・§2-4 と同じ根拠（collectTemplateBlockersInCell＋
 * resolveTemplateStudentBlock）で決める。手入力の S・手入力の S の記録（休み・振無休・出席・保留の下段の記録）は根拠、付け替えの授業そのものと
 * その記録（印が組の D）は根拠から外す（外さないと自分自身を理由に置かない形になる）。
 */
export function buildWholeDayPairTargetBlockResolver(pendingDesks?: TemplatePendingDeskMap | null): WholeDayPairTargetBlockResolver {
  return (targetCell, entry, pair) => {
    const stripped = stripWholeDayPairOwnEntries(targetCell, pendingDesks, pair.sourceDateKey)
    return resolveTemplateStudentBlock(entry, collectTemplateBlockersInCell(stripped.cell, stripped.pendingDesks).students) !== null
  }
}

// テンプレ差分反映（Issue #72・spec-template-behavior §H・機能フラグ templateDiffApply）の突き合わせ相手を作る。
// 反映日以降の各コマについて、新テンプレから生成した管理セル（raw＝抑止前）と、盤面の再マージ
// overlayBoardWeeksOnScheduleCells と**同じ当て方・同じ順序**（通常授業の抑止〔盤面の振替コマ由来を含む〕→
// 丸ごと振替の日の足場講師 strip）を当てた後の姿（applied）を返す（Q21-5）。
// ★ここを overlay と別の当て方にすると、差分反映の結果が再マージの不動点でなくなり、保存直後の effect で書き換わる。
export function buildTemplateDiffTemplateCells(params: {
  weeks: SlotCell[][]
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  effectiveStartDate: string
  suppressedRegularLessonOccurrences: string[]
}): TemplateDiffTemplateCell[] {
  const result: TemplateDiffTemplateCell[] = []
  for (const week of params.weeks) {
    const firstDateKey = week[0]?.dateKey ?? ''
    if (!firstDateKey) continue
    const lastDateKey = week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '')
    if (lastDateKey < params.effectiveStartDate) continue
    // 管理セルの準備は再マージと同じ関数（buildAppliedManagedPostFreezeCells）を通す（R-5。手で写さない）。
    const { managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate: params.effectiveStartDate })
    // Q40-2 休日設定した振替元（オーナー承認 2026-10-25・テスト教室 tp-48/tp-49/tp-51）: 丸ごと振替した日（日単位抑止あり）が休日設定だと、
    // 休日の管理セルにはテンプレの授業が生成されず（Q21-6）、足した生徒が振替先へ置く対象に拾われなかった。その日だけを forceOpenDates で開けた
    // 形の管理セルを同じ準備関数で作り（抑止・strip も同じ）、拾うためだけのテンプレ机 closedTransferSourceDesks として添える。
    // 普通の休日（日単位抑止なし）は作らない＝従来どおり何もしない。
    const closedTransferDates = managedCells.filter((entry) => entry.scaffoldTeachersStripped && !entry.applied.isOpenDay).map((entry) => entry.raw.dateKey)
    const openedById = new Map<string, SlotCell>()
    const openedRawById = new Map<string, SlotCell>()
    if (closedTransferDates.length > 0) {
      const openedSettings: ClassroomSettings = { ...params.classroomSettings, forceOpenDates: [...new Set([...params.classroomSettings.forceOpenDates, ...closedTransferDates])] }
      const opened = buildAppliedManagedPostFreezeCells(week, { ...params, classroomSettings: openedSettings, freezeDate: params.effectiveStartDate })
      for (const entry of opened.managedCells) {
        if (!closedTransferDates.includes(entry.raw.dateKey)) continue
        openedById.set(entry.raw.id, entry.applied)
        openedRawById.set(entry.raw.id, entry.raw)
      }
    }
    for (const { raw, applied, scaffoldTeachersStripped } of managedCells) {
      const openedCell = openedById.get(raw.id)
      const openedRaw = openedRawById.get(raw.id)
      result.push({ raw: cloneSlotCell(raw), applied, scaffoldTeachersStripped, ...(openedCell ? { closedTransferSourceDesks: openedCell.desks } : {}), ...(openedRaw ? { closedTransferSourceRawDesks: cloneSlotCell(openedRaw).desks } : {}) })
    }
  }
  return result
}

/** Q40: テンプレの生徒（必ず管理生徒）の在庫台帳の鍵。保存が origin を積む鍵（Q40-2-4）。根拠 (b) の鍵は collectOrphanedMakeups が同じ形（管理生徒 ID__科目）で引く。 */
function resolveTemplateTransferStockKey(student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'manualAdded'>) {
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

// 差分反映の結果の 1 週に、保存直後の再マージ（remergeBoardWeekWithManagedData）と同じ管理セル準備・重ね合わせを反映日以降のセルだけ当てる。
// 退塾生徒の剥がし（今日基準・固定日前の週も対象）は保存と関係なく effect が当てるのでここでは当てない（反映日より前を触らない＝INV-10）。
function settleTemplateDiffWeekWithRemerge(week: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  effectiveStartDate: string
  /** Q39: 絞り込みの外のセルには重ね合わせも当てない（参照ごと不変）。 */
  slotFilter?: TemplateDiffSlotFilter | null
  /** 第 2 版（§2-2・§2-3・§2-4）の再マージの規則（保存結果の保留マップ）。 */
  templateOriginRules?: TemplateOriginRemergeRules | null
  /** 段 4: 丸ごと振替の D' の記録（盤面全体から作る・remergeBoardWeeksWithManagedData と同じ判定＝不動点）。 */
  wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null
}): SlotCell[] {
  const lastDateKey = week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '')
  if (lastDateKey < params.effectiveStartDate) return week
  const { postFreezeBoard, managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate: params.effectiveStartDate })
  const settledByDateSlot = new Map(overlayPreparedManagedCells(managedCells, [postFreezeBoard], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords).map((cell) => [buildCellDateSlotKey(cell), cell]))
  return week.map((cell) => {
    if (!isCellInTemplateDiffScope(cell, params.slotFilter)) return cell
    return cell.dateKey < params.effectiveStartDate ? cell : (settledByDateSlot.get(buildCellDateSlotKey(cell)) ?? cell)
  })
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

function resolveOriginalRegularDate(student: StudentEntry, fallbackDateKey: string) {
  return student.makeupSourceDate ?? student.sameDayMoveSourceDate ?? fallbackDateKey
}

// resolveOriginalRegularDate の時限版。振替コマは振替元ラベル("7/29(水) 5限")から、
// 通常/増コマはそのコマの時限から取る（同日移動でも時限は移動先＝現在のコマのものを使う）。
function resolveOriginalRegularSlotNumber(student: StudentEntry, fallbackSlotNumber: number) {
  if (student.makeupSourceDate) return parseOriginSlotNumberFromLabel(student.makeupSourceLabel)
  return fallbackSlotNumber
}

/**
 * 盤面の授業 1 コマを未消化振替の origin として扱うときの時限（INV-06・2026-11-07）。「休み」（computeStudentAbsentMark）・休み解除
 * （handleClearStudentStatus・テンプレ上書きの相殺）・格納（handleStoreStudent）・単発削除の抑制（handleDeleteStudent）が**同じ値**を使う
 * （積んだ形で外す＝removeMakeupOrigin の前提・origin の同一性は 日付＋時限＝spec-makeup-stock §2）。
 * - 振替元のあるコマ … 振替元ラベルの時限（resolveOriginalRegularSlotNumber と同じ）。
 * - それ以外（通常・増コマ・振替元のない振替）… 同じ日の中で動かした授業は**元の時限**（sameDayMoveSourceLabel）、動かしていなければそのコマの時限。
 *   全コマ削除の抑制（collectClearedDayMakeupSuppressions）・休日の自動発生（テンプレ行の時限）と同じ時限にそろえる。今の時限で積むと、
 *   後からその日を休日にしたとき自動発生と別の origin に数えて 1 コマが 2 件になる（誤増）。
 * ★以前は時限なし（日付だけ）で積んでいたため、同じ日に同じ科目を 2 コマ休むと resolveEffectiveMakeupOriginDates の Set で 1 件に畳まれていた
 *   （誤減）。時限なしの旧データは従来どおりワイルドカードとして数える（読み替えない）。
 */
export function resolveLessonMakeupOriginSlotNumber(
  student: Pick<StudentEntry, 'makeupSourceDate' | 'makeupSourceLabel' | 'sameDayMoveSourceLabel'>,
  cellSlotNumber: number,
): number | null {
  if (student.makeupSourceDate) return parseOriginSlotNumberFromLabel(student.makeupSourceLabel)
  return parseOriginSlotNumberFromLabel(student.sameDayMoveSourceLabel) ?? cellSlotNumber
}

/**
 * テンプレの通常授業の「テンプレの科目の振替」（休日の自動発生が立つ在庫キー・日付・時限）を決める**唯一の権威関数**（INV-06・2026-11-07）。
 * 科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・抑止キーの権威関数 resolveSuppressedRegularLessonOccurrenceKeys と同じ）。
 * 日付・時限は同じ日の中で動かした授業なら元の時限（sameDayMoveSourceLabel・collectClearedDayMakeupSuppressions と同じ＝テンプレ行の時限）。
 * 通常授業でない・手で足した授業・授業 ID がテンプレの形でないときは null。今の科目との比較はしない（呼び出し側が決める）。
 * 「編集」（applyStudentEdit の通常 → 通常）と、外す操作の ensureTemplateSubjectMakeupSuppression が共有する（片方だけ日付・時限を変えると、積んだ抑止を外せない）。
 */
export function resolveTemplateSubjectMakeupOrigin(
  student: StudentEntry,
  cellDateKey: string,
  cellSlotNumber: number,
  resolveStockId: (student: StudentEntry) => string,
): { templateSubject: string; stockKey: string; dateKey: string; slotNumber: number } | null {
  if (student.lessonType !== 'regular' || student.manualAdded) return null
  const dateKey = student.sameDayMoveSourceDate ?? cellDateKey
  const templateSubject = resolveTemplateLessonSubjectFromId(student, dateKey)
  if (!templateSubject) return null
  return {
    templateSubject,
    stockKey: buildMakeupStockKey(resolveStockId(student), templateSubject),
    dateKey,
    slotNumber: parseOriginSlotNumberFromLabel(student.sameDayMoveSourceLabel) ?? cellSlotNumber,
  }
}

/**
 * 盤面から授業を外す操作（単発削除・格納・休み・その日の生徒を全コマ削除）で、「編集」で科目だけ変えたテンプレの通常授業（授業 ID のテンプレの科目 ≠ 今の科目）なら、
 * **テンプレの科目**×その日×その時限の振替の抑止を 1 件立てる（INV-06・2026-11-07 オーナー指示「直して」・オーナー確定「その時コマ表に入っていた科目で数える」）。
 * 「編集」の通常 → 通常（applyStudentEdit）は 2026-11-07 から同じ抑止を積むが、それより前に科目を変えた授業（抑止の無い保存データ）を編集し直さずに外してから
 * その日を休日にすると、テンプレ行（数）から休日の自動発生が立ち、削除なら 0 のはずが 1、格納・休みなら 国 と 数 の 2 件になっていた（誤増）。
 * ★既にある（編集で積んだ・時限なしの旧い抑止で日付ごと落としている）なら重ねない＝常に 1 件（編集でテンプレの科目へ戻したときに 1 件外せば 0 件に戻る）。
 * ★科目を変えていない授業・手で足した授業・振替は何もしない（従来どおり）。今の科目の抑止・台帳は呼び出し側の従来の会計がそのまま扱う。
 */
export function ensureTemplateSubjectMakeupSuppression(
  suppressedMakeupOrigins: MakeupOriginMap,
  student: StudentEntry,
  cellDateKey: string,
  cellSlotNumber: number,
  resolveStockId: (student: StudentEntry) => string,
): MakeupOriginMap {
  const origin = resolveTemplateSubjectMakeupOrigin(student, cellDateKey, cellSlotNumber, resolveStockId)
  if (!origin || origin.templateSubject === student.subject) return suppressedMakeupOrigins
  const covered = (suppressedMakeupOrigins[origin.stockKey] ?? []).some((entry) => entry.dateKey === origin.dateKey && (!entry.slotNumber || entry.slotNumber === origin.slotNumber))
  if (covered) return suppressedMakeupOrigins
  return appendMakeupOrigin(suppressedMakeupOrigins, origin.stockKey, origin.dateKey, origin.slotNumber)
}

/**
 * 単発削除（盤面の × ・handleDeleteStudent）で積む振替の抑止（純関数・2026-11-07 にハンドラから挙動不変で切り出し）。
 * - 通常授業・編集で振替にした振替元なしの振替 … 元の授業の日付＋時限（resolveDeletedLessonSuppressionOrigin・時限なしの旧データの日は時限なし）。
 *   ＋「編集」で科目だけ変えたテンプレの授業はテンプレの科目の抑止（ensureTemplateSubjectMakeupSuppression・重ねない）。
 * - 振替元のある振替 … 振替元ラベルの時限（requireExactOrigin）。
 * 講習の希望数・回数表は呼び出し側（ハンドラ）が扱う。
 */
export function computeDeletedLessonMakeupSuppressions(params: {
  student: StudentEntry
  cellDateKey: string
  cellSlotNumber: number
  suppressedMakeupOrigins: MakeupOriginMap
  /** 在庫キーごとの有効 origin（collectMakeupOriginDatesByKey・抑制適用後）。 */
  makeupOriginDatesByKey: Record<string, string[]>
  /** 手動台帳の生の行（normalizeMakeupOriginMapKeys(manualMakeupAdjustments, students)・抑制前）。 */
  ledgerOriginsByKey: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { student, cellDateKey, cellSlotNumber, makeupOriginDatesByKey, ledgerOriginsByKey, resolveStockId } = params
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)

  // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)は元が通常授業なので、通常授業と同じく抑止を積む
  // (積まないと、削除した日を後から休日設定したときにテンプレの自動発生が +1 で湧く＝Issue #58 と同型の誤増)。
  if (student.lessonType === 'regular' || isStockNeutralEditedMakeup(student)) {
    const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
    // INV-06（2026-11-07）: 抑制は時限つき（テンプレ上の元の時限＝全コマ削除の抑制と同じ）。時限なしはその日付を丸ごと落とし、
    //   同じ日の別のコマの休み（未消化振替）まで消す。ただし時限なしの旧データがある日は従来どおり時限なし（M-1・resolveDeletedLessonSuppressionOrigin）。
    const suppression = resolveDeletedLessonSuppressionOrigin({
      dateKey: resolveOriginalRegularDate(student, cellDateKey),
      slotNumber: resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
      effectiveOriginTokens: makeupOriginDatesByKey[stockKey] ?? [],
      ledgerOrigins: ledgerOriginsByKey[stockKey] ?? [],
      requireExactOrigin: false,
    })
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, suppression.dateKey, suppression.slotNumber)
    // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を消しても、後の休日設定でテンプレの科目が湧かない。
    nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(nextSuppressedMakeupOrigins, student, cellDateKey, cellSlotNumber, resolveStockId)
  }

  if (student.lessonType === 'makeup' && student.makeupSourceDate) {
    const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
    // INV-06（2026-11-07）: 振替元ラベルの時限で抑制する（同じ日の別のコマの振替元を巻き込まない）。ラベルの無い振替・時限なしの旧データから置いた振替・
    //   ラベルの時限の origin が無い振替は従来どおり時限なし（M-1・resolveDeletedLessonSuppressionOrigin）。
    const suppression = resolveDeletedLessonSuppressionOrigin({
      dateKey: student.makeupSourceDate,
      slotNumber: resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
      effectiveOriginTokens: makeupOriginDatesByKey[stockKey] ?? [],
      ledgerOrigins: ledgerOriginsByKey[stockKey] ?? [],
      requireExactOrigin: true,
    })
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, suppression.dateKey, suppression.slotNumber)
  }
  return nextSuppressedMakeupOrigins
}

/**
 * 格納（未消化振替へ戻す・handleStoreStudent の講習以外）の台帳と抑止（純関数・2026-11-07 にハンドラから挙動不変で切り出し）。
 * 台帳 … 在庫由来の振替は台帳の origin が再浮上するので積まない／台帳に origin が無い「移動しただけの振替コマ」・通常授業は元の授業の日付＋時限で積む。
 * 抑止 … 格納は「未消化振替へ戻す」意思表示なので、同じ日付＋時限の今の科目の抑制を解除する（順序方式）。
 *   ＋「編集」で科目だけ変えたテンプレの授業はテンプレの科目の抑止を立てる（ensureTemplateSubjectMakeupSuppression・未消化は格納した科目の 1 件だけ）。
 */
export function computeStoredLessonMakeupLedgers(params: {
  student: StudentEntry
  cellDateKey: string
  cellSlotNumber: number
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  /** 在庫キーごとの有効 origin（collectMakeupOriginDatesByKey）。 */
  makeupOriginDatesByKey: Record<string, string[]>
  resolveStockId: (student: StudentEntry) => string
}): { stockKey: string; storeOriginDate: string | null; nextManualMakeupAdjustments: MakeupOriginMap; nextSuppressedMakeupOrigins: MakeupOriginMap } {
  const { student, cellDateKey, cellSlotNumber, manualMakeupAdjustments, suppressedMakeupOrigins, makeupOriginDatesByKey, resolveStockId } = params
  const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
  // INV-06: 在庫由来の振替は台帳の origin が再浮上するので積まない／台帳に origin が無い
  // 「移動しただけの振替コマ」は盤面が唯一の記録なので積む（外した瞬間の消滅を防ぐ）。
  const storeOriginDate = resolveStoreMakeupOriginDate({
    student,
    cellDateKey,
    ledgerOriginDates: makeupOriginDatesByKey[stockKey] ?? [],
  })
  // INV-06（2026-11-07）: 休みと同じ「元の授業の日付＋時限」で積む（時限なしだと同じ日に同じ科目の 2 コマを格納したとき 1 件に畳まれる）。
  const nextManualMakeupAdjustments = storeOriginDate
    ? appendMakeupOrigin(manualMakeupAdjustments, stockKey, storeOriginDate, resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber))
    : manualMakeupAdjustments
  // INV-06（順序方式）: 格納は「未消化振替へ戻す」意思表示なので、過去の削除でこの元コマ日が抑制
  // されていても解除する。在庫由来（storeOriginDate=null）でも台帳 origin の再浮上を抑制が止めるため、
  // 積む/積まないに関わらず解除する。
  const clearedSuppressedMakeupOrigins = clearMakeupOrigins(
    suppressedMakeupOrigins,
    stockKey,
    resolveOriginalRegularDate(student, cellDateKey),
    resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
  )
  // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を格納しても、後の休日設定でテンプレの科目が重ならない。
  const nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(clearedSuppressedMakeupOrigins, student, cellDateKey, cellSlotNumber, resolveStockId)
  return { stockKey, storeOriginDate, nextManualMakeupAdjustments, nextSuppressedMakeupOrigins }
}

/**
 * 授業を盤面から消す（単発削除・格納）ときに積む削除記録（抑止キー）。第 2 版（機能フラグ templateDiffApply の教室）では、同じ日の中で動かした
 * テンプレの授業（写し）を消したら**元の時限**に積む（同じ日の移動はキーを積まないので、今の時限に積むと元の時限にテンプレの授業が生き返る・
 * regression-reviewer 重大-1）。元の時限の決め方は権威関数 resolveSameDayMoveSourceSlot。OFF は従来どおり今の時限。
 */
export function resolveRemovedLessonOccurrenceKeyFor(student: StudentEntry, dateKey: string, slotNumber: number, templateOriginRules: boolean) {
  return resolveSuppressedRegularLessonOccurrenceKey(student, dateKey, templateOriginRules ? (resolveSameDayMoveSourceSlot(student, dateKey) ?? slotNumber) : slotNumber)
}

/**
 * 丸ごと振替の付け替え（段 4）の作成で D から D' へ移した手入力（印 wholeDayPairMovedFrom）のうち、**その生徒自身の D の授業**（授業 ID が D のテンプレの授業のまま・
 * 振替元が D＝resolveMovedTemplateLessonSubjectFromId）を D' で単発削除・格納したときの抑止キー（D の日付・その時限・今の科目とテンプレの科目）。
 * 2026-11-07 オーナー選択「戻さない」（spec-template-conflict-v2 §4-1-2）: D' の付け替えの展開は D の日付の削除記録で外れる（applyWholeDayTransferPairsToManagedWeek）ので、
 * テンプレ保存・再マージとも D' に D のテンプレのその生徒を戻さず、組を解除しても D に戻らない（ふだんの日の削除・科目を変えた授業の削除と同じ）。
 * 移した授業は振替（makeup）になっていて resolveSuppressedRegularLessonOccurrenceKeys がキーを返さないため、以前は §2-2 の根拠が消えた D' に D のテンプレの A が戻り、
 * 格納では未消化 +1 と D' の授業の二重になっていた。在庫からの振替・体験・手で足した授業・別の生徒（授業 ID が D のテンプレの授業でない）は対象外＝null。
 * ★削除・格納だけに使う（休み・出席は記録が §2-4 で止め、記録の生徒は印を持たないので積む／外すが対称にならない）。
 */
function resolveWholeDayPairMovedOwnLessonKeys(student: StudentEntry, cellDateKey: string, cellSlotNumber: number, templateOriginRules: boolean, wholeDayPairKeys: readonly string[]): string[] | null {
  const movedFrom = student.wholeDayPairMovedFrom
  // ★2026-11-07（残るリスクの兄弟・案 2）: 印は記録を通ると（休み→解除）・D' の中で動かすと落ちる。印が無くても、今の日が組の移動先 D' で、
  //   授業 ID が D のテンプレの授業のままで振替元が D なら（§9-21 の根拠外しと同じ判定 isWholeDayPairSourceOwnEntry）その生徒自身の D の授業として扱う。
  //   付け替えで展開した授業（出自テンプレ）は権威関数 resolveSuppressedRegularLessonOccurrenceKeys が D の日付のキーを返すので従来どおりそちらへ。
  //   組が無い・フラグ OFF・移動先でない日は今と同じ答え（印のある授業だけ）。
  const unmarkedPair = !movedFrom && templateOriginRules && !isWholeDayPairExpandedStudent(student)
    ? findWholeDayTransferPairForDate(wholeDayPairKeys, cellDateKey)
    : null
  const sourceDateKey = movedFrom?.dateKey
    ?? (unmarkedPair?.role === 'target' && isWholeDayPairSourceOwnEntry(student, unmarkedPair.sourceDateKey) ? unmarkedPair.sourceDateKey : null)
  if (!sourceDateKey || student.makeupSourceDate !== sourceDateKey) return null
  const templateSubject = resolveMovedTemplateLessonSubjectFromId(student)
  if (!templateSubject) return null
  const slotNumber = parseOriginSlotNumber(student.makeupSourceLabel) ?? movedFrom?.slotNumber ?? (movedFrom ? null : cellSlotNumber)
  if (!slotNumber) return null
  const keys = [buildManagedOccurrenceKey(student, sourceDateKey, slotNumber)]
  if (templateSubject !== student.subject) keys.push(buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, sourceDateKey, slotNumber))
  return keys
}

/**
 * 単発削除・格納で積む抑止キー（resolveRemovedLessonOccurrenceKeyFor の時限の決め方＋権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。
 * wholeDayPairKeys＝今の抑止キーの配列（丸ごと振替の組を読む・印の落ちた自分の D の授業の判定に使う）。省略＝組なし（今と同じ答え）。
 */
export function resolveRemovedLessonOccurrenceKeysFor(student: StudentEntry, dateKey: string, slotNumber: number, templateOriginRules: boolean, wholeDayPairKeys: readonly string[] = []): string[] {
  const pairMovedOwnLessonKeys = resolveWholeDayPairMovedOwnLessonKeys(student, dateKey, slotNumber, templateOriginRules, wholeDayPairKeys)
  if (pairMovedOwnLessonKeys) return pairMovedOwnLessonKeys
  return resolveSuppressedRegularLessonOccurrenceKeys(student, dateKey, templateOriginRules ? (resolveSameDayMoveSourceSlot(student, dateKey) ?? slotNumber) : slotNumber, { templateOriginRules })
}

/**
 * 盤面から授業を外す・動かす・記録にする（と、その逆で席へ戻す）ときに積む／外す通常授業の抑止キーを決める**唯一の権威関数**（INV-12・2026-11-07）。
 * 移動（メニュー・長押し D&D・日程表 D&D・入れ替え）・単発削除・格納・休み・振無休・出席・記録の解除・休日解除・丸ごと振替・全コマの処分がここを通す。
 * ★フラグ OFF・ON とも: 「編集」で科目だけ変えたテンプレの授業は、今の科目のキーに加えて**テンプレの科目**のキーも返す。
 *   再マージの抑止（suppressManagedStudentsInCell）はテンプレ側の生徒（テンプレの科目）のキーで照合するので、今の科目のキーだけでは
 *   元の机にテンプレの生徒が戻り、同じコマに 2 か所になっていた（緑が丘・水 5限 数→国 の後に同じコマの別の机へ移動・4 日分）。
 *   今の科目のキーも従来どおり返す（既に保存された記録の解除で外れるよう・保護者ページの写しも同じ形）。積む側と外す側で必ず同じ関数を使う
 *   （片方だけテンプレの科目を足すと、休み解除で戻した生徒がテンプレの席ごと抑止されて再マージで消える）。
 * ★フラグ ON（第 2 版）も同じ 2 本（2026-11-07 オーナー決定「本番の教室での、削除したあと戻らなくなる方に揃えて」・spec-template-conflict-v2 §4-1-2）。
 *   以前は ON だけ今の科目の 1 本で、科目を編集した授業（手入力の印つき）を単発削除・別の時限や別の日へ移動すると、§2-2 の根拠（同じコマの手入力の A）が
 *   消えて、再マージ・テンプレ保存で元の机にテンプレの A（元の科目）が戻った（別の日への移動・入れ替えでは再マージ〔§2-4 の記録〕と保存で答えが割れていた＝INV-03）。
 *   ON で科目を変えた授業は手入力の印が付き同じ日の移動の写しにならない（isSameDayTemplateMove・resolveSameDayMoveSourceSlot は テンプレ の印だけ）ので、
 *   積んだ 2 本を写しとして外す経路は無い（OFF の間に積んだ写しの 2 本は collectSameDayMovedTemplateOccurrenceKeys が同じ科目の並び
 *   〔resolveTemplateLessonSubjectVariants〕で両方外す）。options.templateOriginRules は呼び出し側の配線（字面のテスト）のために残す（今は答えを変えない）。
 * キーの形（buildManagedOccurrenceKey）は変えない。戻り値の順は [今の科目のキー, テンプレの科目のキー（あれば）]（applyStudentEdit が 1 本目・2 本目を分けて控える）。
 */
export function resolveSuppressedRegularLessonOccurrenceKeys(student: StudentEntry, dateKey: string, slotNumber: number, _options: { templateOriginRules: boolean }): string[] {
  const primary = resolveSuppressedRegularLessonOccurrenceKey(student, dateKey, slotNumber)
  if (!primary) return []
  if (isWholeDayPairExpandedStudent(student)) return [primary]
  // テンプレの科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・templateDiffApply.ts で写しのキー外しと共有）。
  const templateSubject = resolveTemplateLessonSubjectFromId(student, dateKey)
  if (!templateSubject || templateSubject === student.subject) return [primary]
  const templateKey = buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, dateKey, slotNumber)
  return templateKey === primary ? [primary] : [primary, templateKey]
}

function resolveSuppressedRegularLessonOccurrenceKey(student: StudentEntry, fallbackDateKey: string, fallbackSlotNumber: number) {
  // 段 4（spec-template-conflict-v2 §3）: 丸ごと振替の付け替えで D' に展開した授業もテンプレの授業なので、消した・動かした・記録にしたら
  // その日・その時限の削除記録を積む（積まないと再マージが D のテンプレから同じ授業を D' に展開し直す）。
  if (student.lessonType !== 'regular' && !isWholeDayPairExpandedStudent(student)) return null
  // 監査 要修正-B: 付け替えの授業のキーは移動元 D の日付（と D の時限＝同じ時限）で作る。D' の日付で積むと、解除の後に D' 自身のテンプレの同じ
  // 生徒×科目×時限を消す（INV-02/12）。D の日付のキーは付け替えの展開（D' の applied）からだけ外れる（buildAppliedManagedPostFreezeCells）。
  if (isWholeDayPairExpandedStudent(student)) return buildManagedOccurrenceKey(student, student.wholeDayPairSourceDate!, parseOriginSlotNumber(student.makeupSourceLabel) ?? fallbackSlotNumber)
  return buildManagedOccurrenceKey(student, fallbackDateKey, fallbackSlotNumber)
}

function parseOriginSlotNumber(makeupSourceLabel?: string) {
  const matched = String(makeupSourceLabel ?? '').match(/(\d+)限/)
  return matched ? Number(matched[1]) : null
}

function isReturnedToOriginalDate(student: StudentEntry, targetDateKey: string) {
  return Boolean(
    (student.makeupSourceDate && student.makeupSourceDate === targetDateKey)
    || (student.sameDayMoveSourceDate && student.sameDayMoveSourceDate === targetDateKey),
  )
}

export function normalizeLessonPlacement(student: StudentEntry, targetDateKey: string): StudentEntry {
  if (student.lessonType !== 'makeup' || !isReturnedToOriginalDate(student, targetDateKey)) return student
  return {
    ...student,
    lessonType: 'regular',
  }
}

export function prepareStudentForMove(student: StudentEntry, sourceDateKey: string, sourceSlotNumber: number, targetDateKey: string): StudentEntry {
  // §9-20（再監査 要修正-1）: 付け替えの作成で D から移した手入力の印は、動かしたら外す（体験・増コマ・講習の早い return より前に）。
  if (student.lessonType !== 'regular' && student.lessonType !== 'makeup') {
    if (!student.wholeDayPairMovedFrom) return { ...student }
    const { wholeDayPairMovedFrom: _moved, ...rest } = student
    void _moved
    return rest
  }

  const originalDateKey = resolveOriginalRegularDate(student, sourceDateKey)
  const originalLabel = student.makeupSourceLabel ?? student.sameDayMoveSourceLabel ?? formatStockOriginLabel(originalDateKey, sourceSlotNumber)

  // 出自の印（spec-template-conflict-v2 §1-1 #2・#7）: 同じ日の中の移動は元の印のまま（テンプレの授業はテンプレ）、別の日へ移した先は手入力。
  // 段 4: 付け替えで展開した授業（wholeDayPairSourceDate）は、動かしたら（同じ日の中でも）手入力にして印を外す（動かした先に D のテンプレが
  // 追従すると、元の席に展開し直す授業と 2 つになる。元の席には削除記録を積む＝resolveSuppressedRegularLessonOccurrenceKey）。
  const isPairExpanded = isWholeDayPairExpandedStudent(student)
  const movedOrigin = isPairExpanded ? 'manual' : resolveMovedStudentOrigin(student, sourceDateKey, targetDateKey)
  const originPatch = { ...(movedOrigin ? { origin: movedOrigin } : {}), ...(isPairExpanded ? { wholeDayPairSourceDate: undefined } : {}), ...(student.wholeDayPairMovedFrom ? { wholeDayPairMovedFrom: undefined } : {}) }
  if (student.lessonType === 'regular' && originalDateKey === targetDateKey) {
    return {
      ...student,
      ...originPatch,
      lessonType: 'regular',
      makeupSourceDate: undefined,
      makeupSourceLabel: undefined,
      sameDayMoveSourceDate: originalDateKey,
      sameDayMoveSourceLabel: originalLabel,
    }
  }

  return normalizeLessonPlacement({
    ...student,
    ...originPatch,
    lessonType: 'makeup',
    makeupSourceDate: originalDateKey,
    makeupSourceLabel: originalLabel,
    sameDayMoveSourceDate: undefined,
    sameDayMoveSourceLabel: undefined,
  }, targetDateKey)
}

export function formatStockOriginLabel(dateKey: string, slotNumber: number) {
  const date = parseDateKey(dateKey)
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]}) ${slotNumber}限`
}

function formatSignedStockCount(count: number) {
  return count > 0 ? `+${count}` : String(count)
}

/**
 * 未消化振替一覧から配置する際に割り当てる「振替元」を決める。
 * ユーザーが一覧で選んだ振替元日付(selectedOriginDate)が placementEntry の
 * remainingOriginDates に含まれていればその日付・ラベル・理由を返す。
 * 選択日付が無い/見つからない場合のみ最古(nextOriginDate)へフォールバックする。
 *
 * 回帰防止: 以前は配置時に常に nextOriginDate(= remainingOriginDates[0] = 最古)を
 *   使っており、選んだ振替元日付ではなく一番古い振替が割り当てられる不具合があった。
 */
export function resolveSelectedMakeupOrigin(
  placementEntry: Pick<MakeupStockEntry, 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'>
    & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>,
  selectedOriginToken: string | null,
) {
  // 2026-07-31 時限単位化: 同じ日付が2件並ぶ（同日同科目2コマ）ため、選択の識別子は
  // `日付#限` のトークン。旧UI/旧状態の「日付だけ」も同じ日付の先頭に一致させて受け付ける。
  const selectedOriginIndex = selectedOriginToken
    ? placementEntry.remainingOriginDates.findIndex((dateKey, index) => (
      buildOriginToken(dateKey, placementEntry.remainingOriginSlots?.[index] ?? null) === selectedOriginToken
      || dateKey === selectedOriginToken
    ))
    : -1

  if (selectedOriginIndex >= 0) {
    return {
      originDate: placementEntry.remainingOriginDates[selectedOriginIndex] ?? null,
      originLabel: placementEntry.remainingOriginLabels[selectedOriginIndex] ?? null,
      originReasonLabel: placementEntry.remainingOriginReasonLabels[selectedOriginIndex] ?? null,
    }
  }

  return {
    originDate: placementEntry.nextOriginDate,
    originLabel: placementEntry.nextOriginLabel,
    originReasonLabel: placementEntry.nextOriginReasonLabel,
  }
}

function buildGroupedMakeupStockTitle(entries: MakeupStockEntry[], balance: number) {
  const lines = [`残数: ${formatSignedStockCount(balance)}`]

  for (const entry of entries) {
    if (entry.balance > 0) {
      lines.push(`${entry.subject}: ${formatSignedStockCount(entry.balance)}`)
      const visibleOriginLabels = entry.remainingOriginLabels.slice(0, entry.balance)
      if (visibleOriginLabels.length > 0) {
        lines.push(`元の通常授業: ${visibleOriginLabels.map((label, index) => `${label}（${entry.remainingOriginReasonLabels[index] ?? '振替発生'}）`).join(', ')}`)
      }
    }

    if (entry.balance < 0 && entry.negativeReason) {
      lines.push(`${entry.subject}: ${entry.negativeReason}`)
    }
  }

  return lines.join('\n')
}

function buildGroupedLectureStockTitle(params: {
  requestedCount: number
  subjectTotals: Record<string, number>
}) {
  const lines = [`残数: ${formatSignedStockCount(params.requestedCount)}`]

  Object.entries(params.subjectTotals)
    .filter(([, requestedCount]) => requestedCount > 0)
    .sort((left, right) => {
      if (left[1] !== right[1]) return right[1] - left[1]
      return left[0].localeCompare(right[0], 'ja')
    })
    .forEach(([subject, requestedCount]) => {
      lines.push(`${subject}: ${formatSignedStockCount(requestedCount)}`)
    })

  return lines.join('\n')
}

function getStockStudentKeyFromEntryKey(entryKey: string) {
  return entryKey.split('__')[0] ?? entryKey
}

/**
 * 保護者からの休み連絡「振替先を今決める」(spec-parent-portal §0-5): 休みにした直後のコマを振替元として、
 * 既存の振替配置モードへ入ってよいか・どの在庫行とどの振替元を選ぶかを決める。
 * - 判定は**その科目の在庫行(raw)**の残数で行う。生徒単位のグループ残数で見ると、「英は先取り済み(残 0)・数は残 2」の生徒の
 *   英コマで配置モードへ入ってしまい、在庫の裏付けが無い英の振替が盤面に置かれる(未消化振替一覧の選択は raw.balance > 0 で絞っている)。
 * - 振替元の選択トークンは在庫行自身の値で作る(resolveRemainingOriginToken)。その日付が残っていない(先取りとの相殺など)ときは
 *   配置モードへ入らない = 休みの記録だけで終える。最古の振替元へ黙って付け替えない(INV-11)。
 */
export function resolveParentMakeupPlacement<Grouped extends { stockStudentKey: string }>(params: {
  groupedEntries: readonly Grouped[]
  rawEntries: ReadonlyArray<Pick<MakeupStockEntry, 'key' | 'balance' | 'remainingOriginDates'> & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>>
  stockKey: string
  originDate: string
  originSlotNumber: number | null
}): { entry: Grouped; rawKey: string; originToken: string } | null {
  const rawEntry = params.rawEntries.find((raw) => raw.key === params.stockKey)
  if (!rawEntry || rawEntry.balance <= 0) return null
  const originToken = resolveRemainingOriginToken(rawEntry, params.originDate, params.originSlotNumber)
  if (!originToken) return null
  const stockStudentKey = getStockStudentKeyFromEntryKey(params.stockKey)
  const entry = params.groupedEntries.find((candidate) => candidate.stockStudentKey === stockStudentKey)
  if (!entry) return null
  return { entry, rawKey: params.stockKey, originToken }
}

function resolveStockComparableStudentKey(student: StudentEntry, managedStudentByAnyName: Map<string, StudentRow>, resolveBoardStudentDisplayName: (name: string) => string) {
  const managedId = student.managedStudentId ?? managedStudentByAnyName.get(student.name)?.id
  return managedId ?? `name:${resolveBoardStudentDisplayName(student.name)}`
}

// 性能最適化(挙動不変): 盤面警告の「同日コマ」収集を生徒スロット毎の全盤面走査から、
// 全盤面1パスで構築する (生徒キー→日付→出現一覧) インデックス参照へ置き換えるためのビルダー。
// 走査順(週→セル→デスク→スロット)を従来の collectStudentOccurrencesOnDate と同一に保つため、
// 各 (生徒キー, 日付) の配列内容・並び順は従来の都度走査の結果と完全一致する。
export function buildStudentOccurrencesByDateIndex(
  sourceWeeks: SlotCell[][],
  managedStudentByAnyName: Map<string, StudentRow>,
  resolveBoardStudentDisplayName: (name: string) => string,
) {
  const index = new Map<string, Map<string, Array<{ occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>>>()
  for (const week of sourceWeeks) {
    for (const cell of week) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
          const student = desk.lesson?.studentSlots[studentIndex]
          if (!student) continue
          const studentKey = resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
          const byDate = index.get(studentKey) ?? new Map<string, Array<{ occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>>()
          const occurrences = byDate.get(cell.dateKey) ?? []
          occurrences.push({
            occurrenceKey: buildStudentWarningLocationKey(cell.id, deskIndex, studentIndex),
            slotNumber: cell.slotNumber,
            lessonType: student.lessonType,
            subject: student.subject,
          })
          byDate.set(cell.dateKey, occurrences)
          index.set(studentKey, byDate)
        }
      }
    }
  }
  return index
}

export function findDuplicateStudentInCellByKey(
  targetCell: SlotCell,
  studentKey: string,
  resolveComparableStudentKey: (student: StudentEntry) => string,
  excludedStudentIds?: string | Array<string | undefined>,
  /** 検索から外す席（机の番号＋生徒枠）。生徒の移動は授業 ID でなく席で除外する（同じ ID の 2 人を見分ける・INV-12 2026-11-07）。 */
  excludedSeats: ReadonlyArray<{ deskIndex: number; studentIndex: number }> = [],
) {
  // Issue #56: 入れ替えでは「動く生徒」と「入れ替え相手」の両方を除外して検索する必要があるため
  // 除外IDを複数受けられるようにした(単一 string の既存呼び出しはそのまま動く)。
  const excluded = new Set(
    (Array.isArray(excludedStudentIds) ? excludedStudentIds : [excludedStudentIds]).filter((id): id is string => Boolean(id)),
  )
  for (const [deskIndex, desk] of targetCell.desks.entries()) {
    for (const [studentIndex, student] of (desk.lesson?.studentSlots ?? []).entries()) {
      if (!student || excluded.has(student.id)) continue
      if (excludedSeats.some((seat) => seat.deskIndex === deskIndex && seat.studentIndex === studentIndex)) continue
      const existingKey = resolveComparableStudentKey(student)
      if (existingKey === studentKey) {
        return student
      }
    }
  }
  return null
}

function resolveDeskLabel(desk: DeskCell, deskIndex: number) {
  return formatDeskTeacherLabel(desk.teacher).trim() || `${deskIndex + 1}机目`
}

export function buildStudentStatusEntry(student: StudentEntry, cell: SlotCell, desk: DeskCell, status: StudentStatusKind): StudentStatusEntry {
  return {
    id: `${student.id}_${status}_${Date.now().toString(36)}`,
    studentId: student.id,
    sourceManagedLesson: isManagedLesson(desk.lesson),
    // 出自の印（spec-template-conflict-v2 §1-1）: 記録を外して席へ戻すときに生徒の印を戻すため控える。
    ...(student.origin ? { origin: student.origin } : {}),
    name: student.name,
    managedStudentId: student.managedStudentId,
    grade: student.grade,
    birthDate: student.birthDate,
    noteSuffix: student.noteSuffix,
    makeupSourceDate: student.makeupSourceDate,
    makeupSourceLabel: student.makeupSourceLabel,
    sameDayMoveSourceDate: student.sameDayMoveSourceDate,
    sameDayMoveSourceLabel: student.sameDayMoveSourceLabel,
    specialSessionId: student.specialSessionId,
    specialStockSource: student.specialStockSource,
    manualAdded: student.manualAdded,
    editedToMakeup: student.editedToMakeup,
    editedFromRegular: student.editedFromRegular,
    ...(student.wholeDayPairSourceDate ? { wholeDayPairSourceDate: student.wholeDayPairSourceDate } : {}),
    subject: student.subject,
    lessonType: student.lessonType,
    teacherType: student.teacherType,
    teacherName: desk.teacher,
    dateKey: cell.dateKey,
    slotNumber: cell.slotNumber,
    recordedAt: new Date().toISOString(),
    status,
    sourceLessonId: desk.lesson?.id ?? `restored_${cell.id}_${Date.now().toString(36)}`,
    sourceLessonNote: desk.lesson?.note,
    sourceLessonWarning: desk.lesson?.warning,
  }
}

// 「別日へ移した通常授業の**移動元**に残す記録(moved マーカー)」を作る唯一の場所。
// 別日D&D(computeStudentMove)と丸ごと振替(computeWholeDayTransfer・D4/2026-09-16)が共有する。
// ★形を分散させない: 移動先の日付・時限(moveDestinationDateKey / moveDestinationSlotNumber)まで含めて
//   1か所で組む。盤面の「移)日付」・振替元の「休)」表示・生徒日程表の振替欄が、この2つに依存している。
// ★会計は持たない(移動先の振替コマが持つ)。ここで在庫台帳を触ってはいけない(INV-06)。
export function buildMovedSourceStatusEntry(params: {
  student: StudentEntry
  sourceCell: SlotCell
  sourceDesk: DeskCell
  destinationDateKey: string
  destinationSlotNumber: number
}): StudentStatusEntry {
  const { student, sourceCell, sourceDesk, destinationDateKey, destinationSlotNumber } = params
  return {
    ...buildStudentStatusEntry(student, sourceCell, sourceDesk, 'moved'),
    moveDestinationDateKey: destinationDateKey,
    moveDestinationSlotNumber: destinationSlotNumber,
  }
}

export function buildStudentEntryFromStatus(statusEntry: StudentStatusEntry): StudentEntry {
  return {
    id: statusEntry.studentId,
    ...(statusEntry.origin ? { origin: statusEntry.origin } : {}),
    name: statusEntry.name,
    managedStudentId: statusEntry.managedStudentId,
    grade: statusEntry.grade,
    birthDate: statusEntry.birthDate,
    noteSuffix: statusEntry.noteSuffix,
    makeupSourceDate: statusEntry.makeupSourceDate,
    makeupSourceLabel: statusEntry.makeupSourceLabel,
    sameDayMoveSourceDate: statusEntry.sameDayMoveSourceDate,
    sameDayMoveSourceLabel: statusEntry.sameDayMoveSourceLabel,
    specialSessionId: statusEntry.specialSessionId,
    specialStockSource: statusEntry.specialStockSource,
    manualAdded: statusEntry.manualAdded,
    editedToMakeup: statusEntry.editedToMakeup,
    editedFromRegular: statusEntry.editedFromRegular,
    ...(statusEntry.wholeDayPairSourceDate ? { wholeDayPairSourceDate: statusEntry.wholeDayPairSourceDate } : {}),
    subject: statusEntry.subject,
    lessonType: statusEntry.lessonType,
    teacherType: statusEntry.teacherType,
  }
}

function restoreStudentToDesk(desk: DeskCell, studentIndex: number, statusEntry: StudentStatusEntry) {
  const restoredStudent = buildStudentEntryFromStatus(statusEntry)
  const nextLesson = desk.lesson
    ? cloneDeskLesson(desk.lesson)
    : {
        id: statusEntry.sourceLessonId,
        note: statusEntry.sourceLessonNote,
        warning: statusEntry.sourceLessonWarning,
        studentSlots: [null, null] as [StudentEntry | null, StudentEntry | null],
      }

  if (!nextLesson.note && statusEntry.sourceLessonNote) nextLesson.note = statusEntry.sourceLessonNote
  if (!nextLesson.warning && statusEntry.sourceLessonWarning) nextLesson.warning = statusEntry.sourceLessonWarning
  nextLesson.studentSlots[studentIndex] = restoredStudent
  desk.lesson = nextLesson
}

export function clearStudentStatusFromDesk(desk: DeskCell, studentIndex: number, statusEntry: StudentStatusEntry) {
  // moved(移動元マーカー)と holiday(休日設定で消えたコマの表示専用記録)は「配置の退避」ではないので、
  // 解除しても生徒を戻さない＝記録を消すだけ。
  // ★holiday を戻すと二重計上になる(INV-06): 休日設定の時点でその1コマは未消化在庫/台帳へ返却済みで、
  //   配置として戻すと在庫から出さずにコマだけ増える。戻すのは「未消化から置き直す」操作の仕事。
  if (isStaleSeatMarkerStatus(statusEntry.status)) {
    setDeskStudentStatus(desk, studentIndex, null)
    return null
  }

  const restoredStudent = buildStudentEntryFromStatus(statusEntry)
  restoreStudentToDesk(desk, studentIndex, statusEntry)
  setDeskStudentStatus(desk, studentIndex, null)
  return restoredStudent
}

// 席に生徒を置いたとき「前の人の印」として消す表示専用マーカーか。
// moved(移動元マーカー・ee5728c)と holiday(休日設定で消えたコマの表示専用記録・2026-09-16 オーナー要望)が該当する。
// ★どちらも会計を持たない(INV-06)。absent / 振無休は会計の根拠なので**含めない**(Issue #57: 上書きで消さず保持)。
// ★attended は配置自体がブロックされる(computeStudentMove 冒頭)ので含めない。
export function isStaleSeatMarkerStatus(status: StudentStatusKind | null | undefined) {
  return status === 'moved' || status === 'holiday'
}

// 空き席(生徒のいない席)メニューの出し分け。JSX の分岐をここへ寄せてテストで固定する(2026-09-16)。
//   'display-record'    … 生徒追加・体験授業・メモ・記録の表示解除(moved と、**営業日の holiday**)
//   'holiday-clear-only'… 休日記録の表示解除だけ(休日中のセルの holiday。休日セルへは配置もメモも不可)
// ★オーナー要望(2026-09-16): 休日解除した日の holiday 記録の席は、moved 記録の席と同じ操作ができる。
export type EmptySeatMenuVariant = 'attended' | 'absent' | 'absent-no-makeup' | 'holiday-clear-only' | 'display-record' | 'empty'
export function resolveEmptySeatMenuVariant(status: StudentStatusKind | null | undefined, isOpenDay: boolean): EmptySeatMenuVariant {
  if (status === 'attended') return 'attended'
  if (status === 'absent') return 'absent'
  if (status === 'absent-no-makeup') return 'absent-no-makeup'
  // 休日中のセルの表示専用記録(holiday / 丸ごと振替→休日設定で残った moved)は解除ボタンだけ。
  // 休日セルへは配置もメモも不可なので、moved も holiday と揃える(2026-09-16・休日解除後は同じ 4 ボタン)。
  if (isStaleSeatMarkerStatus(status)) return isOpenDay ? 'display-record' : 'holiday-clear-only'
  return 'empty'
}

// 'display-record' メニューの解除ボタン(文言・testid)。moved は従来の文言/testid を変えない。
export function resolveDisplayRecordClearButton(status: StudentStatusKind | null | undefined, transferSourceRestDisplayEnabled: boolean) {
  if (status === 'holiday') return { label: '休日記録の表示解除', testId: 'menu-clear-holiday-button' }
  return {
    label: transferSourceRestDisplayEnabled ? '休)表示解除(移動元)' : '移動元表示解除',
    testId: 'menu-clear-moved-button',
  }
}

function getStudentStatusActionLabel(status: StudentStatusKind) {
  if (status === 'attended') return '出席'
  if (status === 'absent-no-makeup') return '振無休'
  if (status === 'moved') return '移動元表示'
  if (status === 'holiday') return '休日記録表示'
  return '休み'
}

function getStudentStockMenuLabel(student: StudentEntry) {
  return student.lessonType === 'special' ? '未消化講習に戻す' : '未消化振替に戻す'
}

function hasMemoInStudentSlot(desk: DeskCell, studentIndex: number) {
  return Boolean(desk.memoSlots?.[studentIndex]?.trim())
}

function isStudentSlotBlocked(desk: DeskCell, studentIndex: number) {
  return Boolean(desk.lesson?.studentSlots[studentIndex]) || hasMemoInStudentSlot(desk, studentIndex)
}

function hasRegularPlacementConflict(cell: SlotCell, teacherId: string, studentIds: string[], teacherById: Map<string, TeacherRow>) {
  return cell.desks.some((desk) => {
    const teacher = teacherById.get(teacherId)
    const teacherConflict = Boolean(teacherId)
      && Boolean(teacher)
      && (getTeacherDisplayName(teacher as TeacherRow) === desk.teacher || teacher?.name === desk.teacher)
      && Boolean(desk.lesson)

    const studentConflict = desk.lesson?.studentSlots.some((student) => {
      if (!student) return false
      return studentIds.some((studentId) => student.id.startsWith(`${studentId}_`))
    }) ?? false

    return teacherConflict || studentConflict
  })
}

function createManagedStudentEntry(student: StudentRow, subject: SubjectLabel, dateKey: string, noteSuffix?: string): StudentEntry {
  return {
    id: `${student.id}_${dateKey}_${subject}`,
    name: getStudentDisplayName(student),
    managedStudentId: student.id,
    grade: student.birthDate ? resolveSchoolGradeLabel(student.birthDate, parseDateKey(dateKey)) : '中1',
    birthDate: student.birthDate || undefined,
    noteSuffix: normalizeRegularLessonNote(noteSuffix),
    subject,
    lessonType: 'regular',
    teacherType: 'normal',
  }
}

function resetManagedTeacherAssignment(desk: DeskCell) {
  desk.manualTeacher = false
  desk.teacherAssignmentSource = undefined
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = undefined
}

export function buildTeacherSelectionOptions(params: {
  teachers: TeacherRow[]
  cell: SlotCell
  deskIndex: number
  isTemplateMode: boolean
  templateReferenceDate?: string
}) {
  const { teachers, cell, deskIndex, isTemplateMode, templateReferenceDate } = params
  const targetDesk = cell.desks[deskIndex]
  if (!targetDesk) return []

  const referenceDate = isTemplateMode ? (templateReferenceDate || cell.dateKey) : cell.dateKey
  const currentTeacher = targetDesk.teacherAssignmentTeacherId
    ? teachers.find((teacher) => teacher.id === targetDesk.teacherAssignmentTeacherId)
    : teachers.find((teacher) => getTeacherDisplayName(teacher) === targetDesk.teacher || teacher.name === targetDesk.teacher)
  const visibleTeachers = teachers.filter((teacher) => {
    const status = resolveTeacherRosterStatus(teacher, referenceDate)
    return status !== '退塾'
  })
  const mergedTeachers = currentTeacher && !visibleTeachers.some((teacher) => teacher.id === currentTeacher.id)
    ? [...visibleTeachers, currentTeacher]
    : visibleTeachers

  // 同コマ(同セル)の他の机に既に割り振られている講師は選択肢から除外する。
  // 1人の講師が同じコマで複数の机を担当することはできないため(オーナー要望 2026-06-30)。
  // 編集中の机(deskIndex)自身の講師は除外しない(= currentTeacher は常に残す)。
  const assignedTeacherIds = new Set<string>()
  const assignedTeacherNames = new Set<string>()
  cell.desks.forEach((desk, index) => {
    if (index === deskIndex) return
    if (desk.teacherAssignmentTeacherId) assignedTeacherIds.add(desk.teacherAssignmentTeacherId)
    const name = desk.teacher?.trim()
    if (name) assignedTeacherNames.add(name)
  })
  const isAssignedElsewhere = (teacher: TeacherRow) => {
    if (currentTeacher && teacher.id === currentTeacher.id) return false
    if (assignedTeacherIds.has(teacher.id)) return true
    if (assignedTeacherNames.has(getTeacherDisplayName(teacher))) return true
    if (teacher.name && assignedTeacherNames.has(teacher.name)) return true
    return false
  }

  return mergedTeachers
    .filter((teacher) => !isAssignedElsewhere(teacher))
    .slice()
    .sort((left, right) => getTeacherDisplayName(left).localeCompare(getTeacherDisplayName(right), 'ja'))
    .map((teacher) => ({ id: teacher.id, name: getTeacherDisplayName(teacher) }))
}

export function buildBoardStudentSelectionOptions(students: StudentRow[], cellDateKey: string, managementReferenceDate = cellDateKey) {
  return students
    .filter((student) => {
      if (!isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, cellDateKey)) return false
      const status = resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, managementReferenceDate)
      return status !== '退塾'
    })
    .slice()
    .sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, cellDateKey))
    .map((student) => ({
      id: student.id,
      displayName: formatStudentSelectionLabel(student, cellDateKey),
      student,
    }))
}

export function buildTemplateStudentSelectionOptions(students: StudentRow[], templateReferenceDate: string) {
  return students
    .filter((student) => {
      const status = resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, templateReferenceDate)
      return status !== '退塾'
    })
    .slice()
    .sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, templateReferenceDate))
    .map((student) => ({
      id: student.id,
      displayName: formatStudentSelectionLabel(student, templateReferenceDate),
      student,
    }))
}

// spec-auto-assign-rules ⑧/「通常講師のみ」: このルールは在庫(振替・講習)の“割振り”を通常講師に限定するもので、
// 通常授業スロット(lessonType==='regular')そのものには適用しない。
// 通常授業は定義上その生徒の通常講師であり、基本データ側の通常授業を編集(講師変更/コマ・曜日変更/分割・統合/削除)した後、
// 盤面に“孤立保持”された旧通常授業スロット(旧講師名のまま; merge 保持パス L2361-2422 参照)が、
// ライブ regularLessons から都度算出する regularTeacherIds と食い違い、通常授業通りなのに違反になる回帰があった(2026-06-15 修正)。
// 巻き戻し禁止: regular スロットを除外しても在庫配置(makeup/lecture/special)の本来の警告は失われない。
export function shouldWarnRegularTeachersOnly(params: {
  ruleApplicable: boolean
  lessonType: LessonType
  teacherId: string | null
  regularTeacherIds: Set<string>
}): boolean {
  if (!params.ruleApplicable) return false
  if (params.lessonType === 'regular') return false
  if (!params.teacherId) return true
  return !params.regularTeacherIds.has(params.teacherId)
}

// spec-auto-assign-rules ⑧/「指定時限禁止」: このルールは在庫(振替・講習)の“割振り”を指定時限から外すためのもので、
// 固定の通常授業スロット(lessonType==='regular')そのものには適用しない(=赤文字にしない)。
// 「通常講師のみ」(shouldWarnRegularTeachersOnly)が通常授業を除外するのと同じ扱い。通常授業はコマ表テンプレで
// 既に時限が確定しており、禁止時限と重なっても割振り対象ではないため違反扱いしない(2026-06-28 修正)。
export function shouldWarnForbiddenPeriod(params: {
  ruleApplicable: boolean
  lessonType: LessonType
  slotNumber: number
  forbiddenPeriods: number[]
}): boolean {
  if (!params.ruleApplicable) return false
  if (params.lessonType === 'regular') return false
  return params.forbiddenPeriods.includes(params.slotNumber)
}

// spec-auto-assign-rules §E「ペア制約」: 警告(制約=赤「組み合わせ不可」/優先=「組み合わせ回避」)も、
// 指定時限禁止・通常講師のみ・科目分散と同じ原則で、固定の通常授業スロット(lessonType==='regular')は対象外。
// 通常授業はテンプレ由来の固定配置で割振り対象ではないため違反扱いしない(2026-07-04 監査領域8 A3 オーナー確定)。
// 自動割振スコア側(isPairConstraintBlocked)は割振り対象(振替・講習)の候補評価にのみ使われるため影響しない。
export function resolvePairConstraintWarningSeverity(params: {
  severity: 'none' | 'priority' | 'constraint'
  lessonType: LessonType
}): 'none' | 'priority' | 'constraint' {
  if (params.lessonType === 'regular') return 'none'
  return params.severity
}

// spec-auto-assign-rules §B/§C/§H/TODO6「制約事項ハードフィルタ」(2026-07-04 B案・オーナー確定):
// 区分=制約に設定されたルールに違反する候補を、findBestAutoAssignCandidate のスコア計算前に完全除外する。
// 除外は「そのルールが対象該当(applied) かつ 区分=制約(category) かつ 違反(preferred でない)」のときのみ。
// 複数制約は AND(どれか1つでも該当・制約・違反なら除外)。制約対象が1件も無ければ true を返さず割振結果は不変(ゴールデン)。
//
// ⚠️ 回帰注意(消してはならない前提):
//  - スコア次元・走査順は変えない。呼び出し側で「これが true なら continue」するだけの純粋関数。
//  - preferred 変数は呼び出し側の既存ソフト判定(firstPeriodPreferred/subjectCapablePreferred/regularTeacherPreferred/
//    lessonLimitSatisfied)をそのまま渡す。通常講師のみの判定元は配列+盤面の和集合(v1.5.317・regular-teachers-only-board-source)。
//  - 『絶対事項合計』ソフト次元(buildForcedConstraintScoreParts)は廃止せず残す(優先時のソフト挙動維持・§H)。
//  - コマ数上限は maxOne→maxTwo→maxThree の解決順で最初の1ルールだけ採用(resolveApplicableLessonLimitRule)。
//    そのルールの区分が制約かどうかで判定する(applied=上限が適用され、その適用ルールが制約区分のとき)。
export function shouldExcludeAutoAssignCandidateByConstraint(params: {
  forbidFirstPeriodApplied: boolean
  forbidFirstPeriodConstraint: boolean
  firstPeriodPreferred: boolean
  subjectCapableApplied: boolean
  subjectCapableConstraint: boolean
  subjectCapablePreferred: boolean
  regularTeacherApplied: boolean
  regularTeacherConstraint: boolean
  regularTeacherPreferred: boolean
  lessonLimitApplied: boolean
  lessonLimitConstraint: boolean
  lessonLimitSatisfied: boolean
}): boolean {
  if (params.forbidFirstPeriodApplied && params.forbidFirstPeriodConstraint && !params.firstPeriodPreferred) return true
  if (params.subjectCapableApplied && params.subjectCapableConstraint && !params.subjectCapablePreferred) return true
  if (params.regularTeacherApplied && params.regularTeacherConstraint && !params.regularTeacherPreferred) return true
  if (params.lessonLimitApplied && params.lessonLimitConstraint && !params.lessonLimitSatisfied) return true
  return false
}

function buildManagedRegularLessonsRange(params: {
  startDate: string
  endDate: string
  deskCount: number
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
}) {
  const { startDate, endDate, deskCount, classroomSettings, teachers, students, regularLessons } = params
  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]))
  const studentById = new Map(students.map((student) => [student.id, student]))
  const nextRange = applyClassroomAvailability([createEmptyBoardCells(startDate, endDate, deskCount)], classroomSettings)[0] ?? []
  const cellByDateSlot = new Map(nextRange.map((cell) => [`${cell.dateKey}_${cell.slotNumber}`, cell]))
  const monthDatesInScope = iterateMonthsInRange(startDate, endDate)

  for (const row of regularLessons) {
    const teacher = teacherById.get(row.teacherId)
    const scheduledDateKeys = monthDatesInScope.flatMap(({ year, monthIndex }) => getScheduledDatesInMonth(year, monthIndex, row.dayOfWeek)).filter((dateKey) => {
      const date = parseDateKey(dateKey)
      if (row.schoolYear !== resolveOperationalSchoolYear(date)) return false
      return true
    })
    if (scheduledDateKeys.length === 0) continue

    const openDateKeys = scheduledDateKeys.filter((dateKey) => {
      const date = parseDateKey(dateKey)
      if (classroomSettings.forceOpenDates.includes(dateKey)) return true
      if (classroomSettings.holidayDates.includes(dateKey)) return false
      if (classroomSettings.closedWeekdays.includes(date.getDay())) return false
      return true
    })

    const student1 = studentById.get(row.student1Id)
    const student2 = studentById.get(row.student2Id)
    const hasAssignedStudents = Boolean(student1 || student2)
    // 同席不可（spec-template-conflict-v2 §11）: 生徒が 1 人だけの行の印だけを、その生徒の項目へ運ぶ（印の無い行には項目を足さない）。
    const withNoCompanionMark = row.noCompanion === true && Boolean(student1) !== Boolean(student2 && row.subject2)
      ? (entry: StudentEntry): StudentEntry => ({ ...entry, noCompanion: true })
      : (entry: StudentEntry) => entry
    const hasTeacherOnlyDesk = Boolean(row.teacherId) && !hasAssignedStudents
    if (!hasAssignedStudents && !hasTeacherOnlyDesk) continue

    const student1ActiveDateKeys = student1
      ? scheduledDateKeys.filter((dateKey) => (
        isRegularLessonParticipantActiveOnDate(row, dateKey)
        && isActiveOnDate(student1.entryDate, student1.withdrawDate, student1.birthDate, dateKey)
      ))
      : []
    const student2ActiveDateKeys = student2 && row.subject2
      ? scheduledDateKeys.filter((dateKey) => (
        isRegularLessonParticipantActiveOnDate(row, dateKey)
        && isActiveOnDate(student2.entryDate, student2.withdrawDate, student2.birthDate, dateKey)
      ))
      : []

    const student1DateKeys = new Set(student1ActiveDateKeys)
    const student2DateKeys = student2 && row.subject2
      ? new Set(student2ActiveDateKeys)
      : new Set<string>()

    const activeDateKeys = hasTeacherOnlyDesk
      ? openDateKeys.slice().sort((left, right) => left.localeCompare(right))
      : Array.from(new Set([...student1ActiveDateKeys, ...student2ActiveDateKeys]))
          .filter((dateKey) => openDateKeys.includes(dateKey))
          .sort((left, right) => left.localeCompare(right))

    for (const dateKey of activeDateKeys) {
      const cell = cellByDateSlot.get(`${dateKey}_${row.slotNumber}`)
      if (!cell) continue

      const firstStudent = student1 && student1DateKeys.has(dateKey)
        ? withNoCompanionMark(createManagedStudentEntry(student1, row.subject1 as SubjectLabel, dateKey, row.student1Note))
        : null
      const secondStudent = student2 && row.subject2 && student2DateKeys.has(dateKey)
        ? withNoCompanionMark(createManagedStudentEntry(student2, row.subject2 as SubjectLabel, dateKey, row.student2Note))
        : null

      const participantIds = [
        firstStudent ? row.student1Id : '',
        secondStudent ? row.student2Id : '',
      ].filter(Boolean)
      // テンプレ由来の管理データ配置では、同一講師が複数デスクを担当するケースが
      // 正当に存在するため講師衝突チェックをスキップし、生徒重複のみ確認する
      if (hasRegularPlacementConflict(cell, '', participantIds, teacherById)) continue

      const targetDesk = cell.desks.find((desk) => !desk.lesson && !desk.teacher.trim())
        ?? cell.desks.find((desk) => !desk.lesson && !desk.teacher)
      if (!targetDesk) continue

      // テンプレ由来の管理データ配置では講師の在籍ステータスに関わらず講師名を表示する。
      // テンプレに明示的に設定された講師を忠実に反映し、「講師なし・生徒だけ」の状態を防ぐ。
      targetDesk.teacher = teacher ? getTeacherDisplayName(teacher) : '講師未割当'
      resetManagedTeacherAssignment(targetDesk)
      targetDesk.teacherAssignmentTeacherId = row.teacherId || undefined

      if (!firstStudent && !secondStudent) {
        targetDesk.lesson = undefined
        continue
      }

      targetDesk.lesson = {
        id: `managed_${row.id}_${dateKey}`,
        note: '管理データ反映',
        studentSlots: firstStudent ? [firstStudent, secondStudent] : [secondStudent, null],
      }
    }
  }

  return nextRange
}

function createBoardWeek(weekStart: Date, params: { classroomSettings: ClassroomSettings; teachers: TeacherRow[]; students: StudentRow[]; regularLessons: RegularLessonRow[] }) {
  return buildManagedRegularLessonsRange({
    startDate: toDateKey(weekStart),
    endDate: toDateKey(shiftDate(weekStart, boardDayLabels.length - 1)),
    deskCount: params.classroomSettings.deskCount,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
}

function isManagedLesson(lesson?: DeskLesson) {
  return Boolean(lesson && (lesson.note === '管理データ反映' || lesson.id.startsWith('managed_')))
}

function cloneDeskLesson(lesson: DeskLesson): DeskLesson {
  return {
    ...lesson,
    studentSlots: lesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
  }
}

function cloneStatusSlots(statusSlots?: [StudentStatusEntry | null, StudentStatusEntry | null]) {
  return statusSlots
    ? statusSlots.map((entry) => (entry ? { ...entry } : null)) as [StudentStatusEntry | null, StudentStatusEntry | null]
    : undefined
}

function cloneSlotCell(cell: SlotCell): SlotCell {
  return {
    ...cell,
    desks: cell.desks.map((desk) => ({
      ...desk,
      statusSlots: cloneStatusSlots(desk.statusSlots),
      lesson: desk.lesson ? cloneDeskLesson(desk.lesson) : undefined,
    })),
  }
}

// 盤面の生徒とテンプレ(managed)の生徒が同じ本人か(管理生徒 ID → 席 ID → 名前の順で突き合わせる)。
function isSameManagedStudentEntry(student: StudentEntry | null | undefined, managedStudent: StudentEntry | null | undefined): boolean {
  return Boolean(student && managedStudent && (
    (student.managedStudentId && managedStudent.managedStudentId && student.managedStudentId === managedStudent.managedStudentId)
    || student.id === managedStudent.id
    || student.name === managedStudent.name
  ))
}

// 盤面の通常生徒スロットが managedStudentId 等を欠く場合、テンプレ(managed)側の同一性を補完する。
// これを欠くと spread で managedStudentId が undefined 上書きされ、生徒日程表で本人に紐づかず
// 通常授業がカウントされない(同一生徒が複数の通常授業を持つと顕在化)。回帰防止: 6793374。
// 同席不可(spec-template-conflict-v2 §11・§1-1 #18/#19): 印 noCompanion はテンプレ(managed)のとおりに付け直し、
// 盤面の「この日だけ同席可」(noCompanionReleased)は印が残る間だけ保つ(applyTemplateNoCompanionMark)。上の補完の行は変えない。
function mergeManagedStudentIdentity(student: StudentEntry, managedStudent: StudentEntry): StudentEntry {
  return applyTemplateNoCompanionMark({
    ...managedStudent,
    ...student,
    id: student.id || managedStudent.id,
    managedStudentId: student.managedStudentId ?? managedStudent.managedStudentId,
    birthDate: student.birthDate ?? managedStudent.birthDate,
  }, managedStudent)
}

function mergeManagedDeskLesson(currentLesson: DeskLesson, managedLesson: DeskLesson, dateKey: string, isTemplateDriven: (student: StudentEntry, dateKey: string) => boolean = (student, key) => student.lessonType === 'regular' && !student.manualAdded && !isReturnedToOriginalDate(student, key)) {
  const nextLesson = cloneDeskLesson(managedLesson)
  // テンプレの初期値のまま使う席(下のループが盤面の生徒で置き換えなかった席)を後で見分けるための参照。
  const templateInitialSlots = [...nextLesson.studentSlots]

  currentLesson.studentSlots.forEach((student, slotIndex) => {
    if (!student) return

    const managedStudent = managedLesson.studentSlots[slotIndex]
    if (managedStudent && isSameManagedStudentEntry(student, managedStudent)) {
      // 同一性の補完は mergeManagedStudentIdentity(回帰防止: 6793374)。
      nextLesson.studentSlots[slotIndex] = mergeManagedStudentIdentity(student, managedStudent)
      return
    }

    // INV-02(2026-10-22・オーナー指示「上に詰めて並べ替え」で生徒2だけの机は生徒1へ寄せる): 盤面の並べ替え(pack / seat)は
    // 机の中で生徒2→生徒1へ寄せるが、テンプレがその生徒を生徒2に持っていると、ここでテンプレの席に戻され
    // 「寄せたのにリロードで生徒2に戻る」になっていた。テンプレの生徒1が空で、テンプレの生徒2が盤面の生徒1と同じ本人で、
    // 盤面の生徒2にその本人が居ない(＝寄せた後)ときだけ、盤面の席(生徒1)を保つ。テンプレが生徒1に別の生徒を置いたら
    // 従来どおりテンプレが正(下の「通常生徒はテンプレが配置を決める」へ落ちる)。逆方向(盤面が生徒2・テンプレが生徒1)は
    // 従来どおりテンプレに追従する(テンプレ側で寄せた結果を盤面にも反映する)。
    if (slotIndex === 0 && !managedStudent) {
      const managedSecondStudent = managedLesson.studentSlots[1]
      if (managedSecondStudent && isSameManagedStudentEntry(student, managedSecondStudent) && !isSameManagedStudentEntry(currentLesson.studentSlots[1], managedSecondStudent)) {
        nextLesson.studentSlots = [mergeManagedStudentIdentity(student, managedSecondStudent), null]
        return
      }
    }

    // Regular (non-manual, non-returned) students are always handled by managed data.
    // Skip them so the managed lesson drives their placement.
    if (isTemplateDriven(student, dateKey)) {
      return
    }

    if (managedStudent?.id === student.id) return

    const alreadyPresent = nextLesson.studentSlots.some((entry) => entry?.id === student.id)
    if (alreadyPresent) return

    if (!nextLesson.studentSlots[slotIndex]) {
      nextLesson.studentSlots[slotIndex] = { ...student }
      return
    }

    const emptySlotIndex = nextLesson.studentSlots.findIndex((entry) => !entry)
    if (emptySlotIndex >= 0) {
      nextLesson.studentSlots[emptySlotIndex] = { ...student }
      return
    }

    // 管理データの通常生徒で全スロットが埋まっている場合、
    // 盤面の非通常生徒（振替・手動追加等）が元のスロット位置の管理生徒を上書きする。
    // 盤面操作が管理データより優先される。
    // ★同席不可(§11 D4): 上の emptySlotIndex の空いている席が同席不可で閉じた席でも、そこへ入れる(ここの上書きへ進めない)。
    //   上書きすると手入力かテンプレの生徒のどちらかが消える。2 人同席で残し、警告「同席不可の机に同席の生徒がいます」の対象にする。
    nextLesson.studentSlots[slotIndex] = { ...student }
  })

  // 同席不可(§11 D3・§1-1 #19): テンプレの初期値のまま使った席(盤面ではその生徒が別の席に居て、上の同一性補完を通らなかった)にも、
  // 盤面の「この日だけ同席可」を引き継ぐ。印がテンプレに無ければ applyTemplateNoCompanionMark が両方消す(テンプレの初期値に印は無い)。
  templateInitialSlots.forEach((templateEntry, slotIndex) => {
    if (!templateEntry || nextLesson.studentSlots[slotIndex] !== templateEntry) return
    const boardStudent = currentLesson.studentSlots.find((student) => student?.noCompanionReleased === true && isSameManagedStudentEntry(student, templateEntry))
    if (!boardStudent) return
    nextLesson.studentSlots[slotIndex] = applyTemplateNoCompanionMark({ ...templateEntry, noCompanionReleased: true }, templateEntry)
  })

  return nextLesson
}

// ★export しているのは、保護者ポータルの写し(src/utils/parentSchedule.ts buildManagedOccurrenceKey)が
//   同じ鍵の形を使っていることをテストで突き合わせるため。鍵の形を変えると、写し側の抑止だけが外れて
//   「振替済みの通常授業が元の曜日にも湧く」(二重表示)になる。形を変えるときは両方直す。
export function buildManagedOccurrenceKey(student: StudentEntry, dateKey: string, slotNumber: number) {
  return `${student.managedStudentId ?? student.name}__${student.subject}__${dateKey}__${slotNumber}`
}

// 「この日はテンプレ由来の足場講師を足さない」を表す日単位の抑止キー（オーナー指示 2026-08-03）。
// 丸ごと振替した日は**講師の顔ぶれもユーザーの操作結果で固定**する。テンプレ足場講師（非manual）は
// 本来テンプレに追従する確定仕様（INV-02）だが、丸ごと振替は「その日の姿ごと別日へ移す」操作なので、
// 移送先にその日のテンプレ講師が湧くと「振替元と同じ表示」にならない（実測: 振替元=空／振替先=移送講師＋テンプレ講師）。
//
// ★実装ノート: 専用の永続フィールドを新設せず `suppressedRegularLessonOccurrences` に相乗りする。
//   この配列は 保存/復元・undo/redo・publish 3経路・App のダーティ署名・overlay への受け渡しが
//   **既に全経路で通っている**ため（新フィールドは約40箇所の配線が必要で、1つ漏れると黙って消える）。
//   キー書式は通常の抑止キー `${studentKey}__${subject}__${dateKey}__${slotNumber}` と同じ4分割にし、
//   **parts[2] が日付**になるようにする（テンプレ上書き時の日付フィルタがそのまま効く＝反映日以降は抑止解除）。
const TEMPLATE_TEACHER_SUPPRESSION_PREFIX = 'TEMPLATE_TEACHER__DAY__'

export function buildTemplateTeacherSuppressionKey(dateKey: string) {
  return `${TEMPLATE_TEACHER_SUPPRESSION_PREFIX}${dateKey}__0`
}

export function collectTemplateTeacherSuppressedDates(explicitlySuppressedKeys: string[] = []) {
  const dates = new Set<string>()
  for (const key of explicitlySuppressedKeys) {
    if (!key.startsWith(TEMPLATE_TEACHER_SUPPRESSION_PREFIX)) continue
    const dateKey = key.slice(TEMPLATE_TEACHER_SUPPRESSION_PREFIX.length).split('__')[0] ?? ''
    if (dateKey) dates.add(dateKey)
  }
  return dates
}

// 抑止対象の日の管理セルから「生徒のいない机の講師（＝テンプレ足場講師）」を落とす。
// mergeManagedWeek の再付与ループは第2引数(調整済み管理セル)の机だけを見るので、ここで落とせば湧かない。
// 生徒つきの机は落とさない（生徒ごと再配置される経路は通常授業の抑止キー側で止まる）。
// 机 1 つ分の形は差分反映の Q21-11 と共有する（stripTemplateScaffoldTeacherDesk・regression-reviewer L-7 兄弟 1）。
function stripTemplateScaffoldTeachers(cell: SlotCell): SlotCell {
  return {
    ...cell,
    desks: cell.desks.map(stripTemplateScaffoldTeacherDesk),
  }
}

function buildSuppressedManagedOccurrenceKeys(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedKeys: string[] = []) {
  const suppressedKeys = new Set<string>()
  const boardCellIds = new Set(boardWeeks.flat().map((cell) => cell.id))

  explicitlySuppressedKeys.forEach((key) => {
    if (key) suppressedKeys.add(key)
  })

  boardWeeks.forEach((week) => {
    week.forEach((cell) => {
      cell.desks.forEach((desk) => {
        desk.lesson?.studentSlots.forEach((student) => {
          if (!student || student.lessonType !== 'makeup' || !student.makeupSourceDate) return
          const originSlotNumber = parseOriginSlotNumber(student.makeupSourceLabel)
          if (!originSlotNumber) return
          if (student.makeupSourceDate === cell.dateKey && originSlotNumber === cell.slotNumber) return
          suppressedKeys.add(buildManagedOccurrenceKey(student, student.makeupSourceDate, originSlotNumber))
        })
      })
    })
  })

  void scheduleCells
  void boardCellIds

  return suppressedKeys
}

/**
 * 盤面の振替のうち、授業 ID がその振替元の日のテンプレの授業のまま（resolveMovedTemplateLessonSubjectFromId）で、科目だけ違う（「編集」で科目を変えた）ものから、
 * 振替元の日の**テンプレの科目**の抑止キーを導く（buildSuppressedManagedOccurrenceKeys の暗黙のキーは今の科目で作るため当たらない・INV-03・2026-11-07）。
 * 丸ごと振替の付け替えの D' のテンプレ（D のテンプレの展開）にだけ当てる（buildAppliedManagedPostFreezeCells）。付け替えでない日は、別の日へ動かしたときに
 * 権威関数 resolveSuppressedRegularLessonOccurrenceKeys が両方の科目の明示のキーを積むので要らない（本番の教室の再マージの答えを変えない）。
 * 付け替えの作成で D' へ移したまま（印 wholeDayPairMovedFrom）の手入力は D' で §2-2 により A を置かないので数えない（従来の答えと確認画面の理由を変えない）。
 */
function collectMovedTemplateSubjectOccurrenceKeys(boardWeeks: SlotCell[][]): Set<string> {
  const keys = new Set<string>()
  for (const week of boardWeeks) for (const cell of week) for (const desk of cell.desks) for (const student of desk.lesson?.studentSlots ?? []) {
    if (!student || student.wholeDayPairMovedFrom || student.lessonType !== 'makeup' || !student.makeupSourceDate) continue
    const originSlotNumber = parseOriginSlotNumber(student.makeupSourceLabel)
    if (!originSlotNumber) continue
    if (student.makeupSourceDate === cell.dateKey && originSlotNumber === cell.slotNumber) continue
    const templateSubject = resolveMovedTemplateLessonSubjectFromId(student)
    if (!templateSubject || templateSubject === student.subject) continue
    keys.add(buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, student.makeupSourceDate, originSlotNumber))
  }
  return keys
}

function suppressManagedStudentsInCell(managedCell: SlotCell, suppressedKeys: Set<string>) {
  if (suppressedKeys.size === 0) return cloneSlotCell(managedCell)

  const nextCell = cloneSlotCell(managedCell)
  nextCell.desks = nextCell.desks.map((desk) => {
    if (!desk.lesson || !isManagedLesson(desk.lesson)) return desk

    const nextStudentSlots = desk.lesson.studentSlots.map((student) => {
      if (!student) return null
      return suppressedKeys.has(buildManagedOccurrenceKey(student, nextCell.dateKey, nextCell.slotNumber)) ? null : student
    }) as [StudentEntry | null, StudentEntry | null]

    // 差分反映の Q21-11 も同じ関数で空の机を作る（保存結果を再マージの不動点に保つ・regression-reviewer L-7）。
    if (!nextStudentSlots[0] && !nextStudentSlots[1]) return buildFullySuppressedManagedDesk(desk)

    return {
      ...desk,
      lesson: {
        ...desk.lesson,
        studentSlots: nextStudentSlots,
      },
    }
  })

  return nextCell
}

function hasPlannedStudentInCell(cell: SlotCell, studentKey: string) {
  return cell.desks.some((desk) => desk.lesson?.studentSlots.some((student) => (
    Boolean(student) && (student!.managedStudentId ?? student!.name) === studentKey
  )))
}

function buildCellDateSlotKey(cell: Pick<SlotCell, 'dateKey' | 'slotNumber'>) {
  return `${cell.dateKey}_${cell.slotNumber}`
}

function buildCellLookupMaps(cells: SlotCell[]) {
  return {
    byId: new Map(cells.map((cell) => [cell.id, cell])),
    byDateSlot: new Map(cells.map((cell) => [buildCellDateSlotKey(cell), cell])),
  }
}

function findMatchingBoardCell(cell: SlotCell, maps: ReturnType<typeof buildCellLookupMaps>) {
  return maps.byId.get(cell.id) ?? maps.byDateSlot.get(buildCellDateSlotKey(cell))
}

function overlayManualRegularAdditionsOnPlannedCells(scheduleCells: SlotCell[], boardWeeks: SlotCell[][]) {
  if (boardWeeks.length === 0) return scheduleCells.map((cell) => cloneSlotCell(cell))

  const boardCellMaps = buildCellLookupMaps(boardWeeks.flat())
  return scheduleCells.map((cell) => {
    const boardCell = findMatchingBoardCell(cell, boardCellMaps)
    const nextCell = cloneSlotCell(cell)
    if (!boardCell) return nextCell

    boardCell.desks.forEach((boardDesk, deskIndex) => {
      boardDesk.lesson?.studentSlots.forEach((boardStudent, studentIndex) => {
        if (!boardStudent || boardStudent.lessonType !== 'regular' || !boardStudent.manualAdded) return

        const studentKey = boardStudent.managedStudentId ?? boardStudent.name
        if (hasPlannedStudentInCell(nextCell, studentKey)) return

        const targetDesk = nextCell.desks[deskIndex]
        if (!targetDesk) return

        if (!targetDesk.lesson) {
          targetDesk.teacher = boardDesk.teacher
          targetDesk.lesson = {
            id: `planned_manual_${cell.id}_${deskIndex + 1}`,
            note: '盤面追加反映',
            studentSlots: [null, null],
          }
        }

        if (!targetDesk.lesson.studentSlots[studentIndex]) {
          targetDesk.lesson.studentSlots[studentIndex] = { ...boardStudent }
          return
        }

        // 同席不可(spec-template-conflict-v2 §11): 回す先は同席不可で閉じていない空き席を先に使う。無ければ従来どおり(手入力を予定から落とさない・D4)。
        const hasOpenSeat = (desk: DeskCell) => !desk.lesson || desk.lesson.studentSlots.some((student, seat) => !student && !isSeatClosedByNoCompanion(desk, seat))
        const fallbackDesk = nextCell.desks.find(hasOpenSeat)
          ?? nextCell.desks.find((desk) => !desk.lesson || desk.lesson.studentSlots.some((student) => !student))
        if (!fallbackDesk) return
        if (!fallbackDesk.lesson) {
          fallbackDesk.teacher = boardDesk.teacher
          fallbackDesk.lesson = {
            id: `planned_manual_${cell.id}_fallback`,
            note: '盤面追加反映',
            studentSlots: [null, null],
          }
        }
        const openSlotIndex = fallbackDesk.lesson.studentSlots.findIndex((student, seat) => !student && !isSeatClosedByNoCompanion(fallbackDesk, seat))
        const emptySlotIndex = openSlotIndex >= 0 ? openSlotIndex : fallbackDesk.lesson.studentSlots.findIndex((student) => !student)
        if (emptySlotIndex >= 0) {
          fallbackDesk.lesson.studentSlots[emptySlotIndex] = { ...boardStudent }
        }
      })
    })

    return nextCell
  })
}

// 確認リスト v1.5.527 b-2(オーナー決定 2026-09-15): 生徒の退塾日は「その日から非在籍」。
// テンプレ生成(buildManagedRegularLessonsRange)は isActiveOnDate で退塾日以降を作らないが、既に盤面へ
// 実体化済みの週(今日を含む)は「テンプレ沈黙セルの盤面授業を保持する」分岐(Issue #28)で残り続け、
// テンプレ固定日(templateFreezeBeforeDate)より前の週はそもそも再マージされない。そこで盤面の週に対して、
// **max(退塾日, 今日[JST]) 以降**の日付だけ、退塾生徒の**テンプレ由来の通常授業**を外す(固定日の前後を問わない)。
//   - ★昨日以前の盤面には触れない(過去の週を遡って削らない・オーナー決定 2026-09-15)。
//   - 対象: 管理授業(isManagedLesson)の lessonType==='regular' かつ manualAdded でなく、元日付へ戻した移動でもない生徒。
//     managedStudentId が名簿にあり、その日が退塾日以降(isStudentWithdrawnOnDate)のときだけ。
//   - 対象外(消さない): 手置きの講習・振替・手動追加・移動授業、名簿で引けない生徒、出欠記録(statusSlots)。
//   - 机が空になったとき: 講師が manualTeacher、または机に出欠記録があれば講師を残す。そうでなければ
//     mergeManagedWeek の空き机と同じく講師を外す(INV-01: 今日以降に限りオーナー許容・盤面=講師日程表)。
//   - これはテンプレの再マージではない(固定日前の週でも剥がしだけを行い、テンプレから講師・授業を足さない=INV-10)。
//   - 講師の退職日・高3卒業・入塾日前は、この剥がしの対象にしない(今回は生徒の退塾日だけの改定)。
export function stripWithdrawnStudentsFromTemplateRegularLessons(
  cell: SlotCell,
  students: ReadonlyArray<Pick<StudentRow, 'id' | 'withdrawDate'>>,
  todayKey: string,
): SlotCell {
  if (students.length === 0) return cell
  if (cell.dateKey < todayKey) return cell
  const withdrawDateById = new Map(students.map((student) => [student.id, student.withdrawDate]))
  const shouldStrip = (student: StudentEntry | null) => Boolean(
    student
    && student.lessonType === 'regular'
    && !student.manualAdded
    && !isReturnedToOriginalDate(student, cell.dateKey)
    && student.managedStudentId
    && withdrawDateById.has(student.managedStudentId)
    && isStudentWithdrawnOnDate(withdrawDateById.get(student.managedStudentId) ?? '', cell.dateKey),
  )
  const needsStrip = cell.desks.some((desk) => desk.lesson && isManagedLesson(desk.lesson) && desk.lesson.studentSlots.some(shouldStrip))
  if (!needsStrip) return cell

  const nextCell = cloneSlotCell(cell)
  nextCell.desks = nextCell.desks.map((desk) => {
    if (!desk.lesson || !isManagedLesson(desk.lesson) || !desk.lesson.studentSlots.some(shouldStrip)) return desk
    const nextStudentSlots = desk.lesson.studentSlots.map((student) => (shouldStrip(student) ? null : student)) as [StudentEntry | null, StudentEntry | null]
    if (nextStudentSlots[0] || nextStudentSlots[1]) return { ...desk, lesson: { ...desk.lesson, studentSlots: nextStudentSlots } }
    if (desk.manualTeacher || hasRecordedStatusSlots(desk)) return { ...desk, lesson: undefined }
    return {
      ...desk,
      teacher: '',
      manualTeacher: false,
      teacherAssignmentSource: undefined,
      teacherAssignmentSessionId: undefined,
      teacherAssignmentTeacherId: undefined,
      lesson: undefined,
    }
  })
  return nextCell
}

// 盤面の 1 週(または任意のセル列)に剥がしを適用する。変化が無ければ同じ配列を返す。
export function stripWithdrawnStudentsFromBoardWeek(
  week: SlotCell[],
  students: ReadonlyArray<Pick<StudentRow, 'id' | 'withdrawDate'>>,
  todayKey: string,
): SlotCell[] {
  if (students.length === 0) return week
  let changed = false
  const next = week.map((cell) => {
    const stripped = stripWithdrawnStudentsFromTemplateRegularLessons(cell, students, todayKey)
    if (stripped !== cell) changed = true
    return stripped
  })
  return changed ? next : week
}

// ── 退塾スイープ(オーナー確定 2026-09-20・確認リスト b-2) ──────────────────────────────────────
// 基本データの「退塾」ボタンを押した生徒の **fromDateKey(= max(退塾日, 今日[JST])) 以降**の盤面の痕跡を消し切る純関数。
// 消すもの: その生徒の席(studentSlots ＝ 手で置いた講習・振替・増コマ・体験・手動追加・移動、通常授業も)と出欠記録(statusSlots)。
//   ・通常授業(テンプレ由来)は stripWithdrawnStudentsFromBoardWeek も剥がす。ここで消すのは二重の安全網で、
//     手動追加・同日移動など**剥がしの対象外**の通常授業もここで消える(オーナー確定 2026-09-20)。
// ★昨日以前のセルには一切触らない(出欠記録は請求・通常授業履歴の根拠)。変更が無かったセル・週は**同じ参照**で返す
//   (呼び出し側は changed=false なら commitWeeks しない ＝ 空の Undo を積まない)。
// ★他の生徒の席・講師(manualTeacher)・メモは不変。席が空いた机の講師は既存の削除系(handleDeleteStudent)と同じく
//   触らない(INV-01: 講師の帰属をこの掃除で動かさない)。
// ★在庫(INV-06): **未消化へは戻さない**。台帳(manualMakeupAdjustments / manualLectureStockCounts)へは一切足さず、
//   「破棄前に台帳へ確定」(materializeDisplacedStatusEntryIntoLedgers)もしない。代わりに、**席・記録を消したことで
//   在庫が湧く分だけ**抑止(suppressedMakeupOrigins)へ積む:
//     - 振替コマ(makeup・makeupSourceDate あり) … 盤面から外れると消化(collectMakeupUsageByKey)が減って台帳 origin が
//       再浮上し未消化 +1 になるので、その振替元日を抑止する(1コマ削除 handleDeleteStudent と同じ流儀＝日付ワイルドカード)。
//       manualAdded の振替と、消化に数えない記録(absent / holiday)は再浮上しないので積まない。
//     - 通常授業 … 後からその日を休日設定したときの自動計上(computeAutomaticShortageOrigins)が湧かないよう元の通常授業日を
//       抑止する(Issue #58 の全コマ削除と同じ)。★absent / moved / holiday の記録には積まない
//       (立っている在庫や移動先が持つ会計を消す誤減になる ＝ collectClearedDayMakeupSuppressions と同じ guard)。
//   ★抑止は**日付だけ**(時限なしのワイルドカード)で積む: 1コマ削除 handleDeleteStudent と同じ流儀。時限つきで積むと、
//     台帳側が時限なしトークンの origin(旧データ・日付だけの手動調整)に当たらず未消化が湧く(誤増)。同じ日の別コマの
//     origin まで巻き込む可能性はあるが、キーは「その生徒×科目」なので他の生徒には及ばず、退塾で消し切る意図にも沿う。
//     - 講習(special) … 残数は提出希望数 ± manualLectureStockCounts のデルタ台帳だけで決まり盤面を走査しないので、
//       席を消しても未消化講習は増えない(希望数 scheduleCountAdjustments / specialSessions も触らない＝オーナー確定)。
//       体験(trial)・増コマ(extra)は在庫を持たない。
// ★spec-template-behavior Q31（Issue #72・第 1 段 (C)）: テンプレ差分反映の保留（2 行）の**下段の生徒・記録も同じ規則で消す**
//   （templatePendingDesks を渡したときだけ。在庫は上と同じ＝未消化へ戻さず、湧く分だけ抑止へ積む。下段の振替は消化に数えている
//   〔resolveMakeupScanWeeks〕ので、消すと origin が再浮上する＝盤面の振替コマと同じく振替元日を抑止する）。下段に生きている生徒が
//   いなくなった机は、確定（commitWeeks）の中の Q28 で 1 行へ戻る。消したのは盤面の席・記録と同じく件数に数える。
export type StudentWithdrawSweepOutcome = {
  changed: boolean
  nextWeeks: SlotCell[][]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  /** 保留マップ（templatePendingDesks を渡したときだけ。変化が無ければ入力と同じ参照）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
  removedSeatCount: number
  removedStatusCount: number
  /**
   * 消した席・出欠記録 1 件ずつ(退塾取消の確認画面の「戻らない授業」・2026-11-05)。件数は removedSeatCount + removedStatusCount と同じ。
   * 表示のための写しで台帳ではない(在庫・請求の計算には使わない)。
   */
  removedLessons: StudentWithdrawRemovedLesson[]
}

export function computeStudentWithdrawSweep(params: {
  weeks: SlotCell[][]
  /** 名簿(managedStudentId を持たない古い席を「名簿で一意な名前」で拾うため)。 */
  students: ReadonlyArray<StudentRow>
  studentId: string
  fromDateKey: string
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
  /** Q31: 保留の下段も消す（機能フラグ templateDiffApply ON の教室だけ渡す）。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): StudentWithdrawSweepOutcome {
  const { weeks, students, studentId, fromDateKey, resolveStockId } = params
  const unchanged: StudentWithdrawSweepOutcome = {
    changed: false,
    nextWeeks: weeks,
    nextSuppressedMakeupOrigins: params.suppressedMakeupOrigins,
    ...(params.templatePendingDesks ? { nextTemplatePendingDesks: params.templatePendingDesks } : {}),
    removedSeatCount: 0,
    removedStatusCount: 0,
    removedLessons: [],
  }
  if (!studentId || !fromDateKey) return unchanged

  // 生徒の同一性は保護者連絡の自動処理と同じ決め方(managedStudentId 最優先・無ければ名簿で一意な名前)。
  const ownerByName = buildUniqueNameOwnerMap(students)
  const owns = (entry: Pick<StudentEntry, 'managedStudentId' | 'name'> | null | undefined) => (
    Boolean(entry && isBoardStudentOwnedBy(entry, studentId, ownerByName))
  )
  const isSweepTargetCell = (cell: SlotCell) => Boolean(cell.dateKey) && cell.dateKey >= fromDateKey
  const cellHasTrace = (cell: SlotCell) => cell.desks.some((desk) => (
    (desk.lesson?.studentSlots ?? []).some((student) => owns(student))
    || (desk.statusSlots ?? []).some((entry) => owns(entry))
  ))

  let removedSeatCount = 0
  let removedStatusCount = 0
  const removedLessons: StudentWithdrawRemovedLesson[] = []
  const recordRemovedSeat = (seat: StudentEntry, dateKey: string, slotNumber: number) => {
    removedLessons.push({ dateKey, slotNumber, kind: 'seat', lessonType: seat.lessonType, subject: seat.subject })
  }
  const recordRemovedStatus = (statusEntry: StudentStatusEntry, dateKey: string, slotNumber: number) => {
    removedLessons.push({ dateKey, slotNumber, kind: 'status', lessonType: statusEntry.lessonType, subject: statusEntry.subject, status: statusEntry.status })
  }
  let nextSuppressedMakeupOrigins = params.suppressedMakeupOrigins
  const appendedSuppressionTokens = new Set<string>()
  // 席・記録 1 件分の抑止(上のコメントの表がそのまま条件)。status は出欠記録を消すときだけ渡す。
  const suppressForRemovedEntry = (entry: StudentEntry, cellDateKey: string, status?: StudentStatusKind) => {
    const originDate = entry.lessonType === 'makeup'
      ? (entry.manualAdded || status === 'absent' || status === 'holiday' ? '' : entry.makeupSourceDate ?? '')
      : entry.lessonType === 'regular'
        ? (status === 'absent' || status === 'moved' || status === 'holiday' ? '' : resolveOriginalRegularDate(entry, cellDateKey))
        : ''
    if (!originDate) return
    const stockKey = buildMakeupStockKey(resolveStockId(entry), entry.subject)
    const token = `${stockKey}|${originDate}`
    if (appendedSuppressionTokens.has(token)) return
    appendedSuppressionTokens.add(token)
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, originDate)
  }

  let changed = false
  const nextWeeks = weeks.map((week) => {
    let weekChanged = false
    const nextWeek = week.map((cell) => {
      if (!isSweepTargetCell(cell) || !cellHasTrace(cell)) return cell
      weekChanged = true
      changed = true
      const nextCell = cloneSlotCell(cell)
      for (const desk of nextCell.desks) {
        // 席: index を先に集めてから削る(removeStudentFromDeskLesson が最後の1人で lesson を落とすため)。
        const ownedSeatIndexes = (desk.lesson?.studentSlots ?? [])
          .map((student, studentIndex) => (owns(student) ? studentIndex : -1))
          .filter((studentIndex) => studentIndex >= 0)
        for (const studentIndex of ownedSeatIndexes) {
          const seat = desk.lesson?.studentSlots[studentIndex]
          if (!seat) continue
          suppressForRemovedEntry(seat, nextCell.dateKey)
          recordRemovedSeat(seat, nextCell.dateKey, nextCell.slotNumber)
          removeStudentFromDeskLesson(desk, studentIndex)
          removedSeatCount += 1
        }
        // 出欠記録: 同じ机の他の生徒の記録は残す(setDeskStudentStatus が全部 null なら statusSlots を落とす)。
        const ownedStatusIndexes = (desk.statusSlots ?? [])
          .map((entry, statusIndex) => (owns(entry) ? statusIndex : -1))
          .filter((statusIndex) => statusIndex >= 0)
        for (const statusIndex of ownedStatusIndexes) {
          const statusEntry = desk.statusSlots?.[statusIndex]
          if (!statusEntry) continue
          suppressForRemovedEntry(buildStudentEntryFromStatus(statusEntry), nextCell.dateKey, statusEntry.status)
          recordRemovedStatus(statusEntry, nextCell.dateKey, nextCell.slotNumber)
          setDeskStudentStatus(desk, statusIndex, null)
          removedStatusCount += 1
        }
      }
      return nextCell
    })
    return weekChanged ? nextWeek : week
  })

  // Q31: 保留の下段（盤面のセルの日付で消去開始日以降のものだけ。孤児キーは日付が決まらないので触らない＝Q24-5）。
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  if (params.templatePendingDesks && hasTemplatePendingDesks(params.templatePendingDesks)) {
    const dateKeyByCellId = new Map<string, string>()
    // 退塾取消(2026-11-05): 下段から消した分の時限も「戻らない授業」に載せるため、キーのコマの時限も引く。
    const slotNumberByCellId = new Map<string, number>()
    for (const week of weeks) {
      for (const cell of week) {
        dateKeyByCellId.set(cell.id, cell.dateKey)
        slotNumberByCellId.set(cell.id, cell.slotNumber)
      }
    }
    let pendingChanged = false
    const updated: TemplatePendingDeskMap = {}
    for (const [key, pending] of Object.entries(params.templatePendingDesks)) {
      const parsed = parseTemplatePendingDeskKey(key)
      const cellDateKey = parsed ? dateKeyByCellId.get(parsed.cellId) : undefined
      const cellSlotNumber = parsed ? slotNumberByCellId.get(parsed.cellId) ?? 0 : 0
      const lower = pending.lower
      const ownedSeatIndexes = (lower.lesson?.studentSlots ?? []).map((student, index) => (owns(student) ? index : -1)).filter((index) => index >= 0)
      const ownedStatusIndexes = (lower.statusSlots ?? []).map((entry, index) => (owns(entry) ? index : -1)).filter((index) => index >= 0)
      if (!cellDateKey || cellDateKey < fromDateKey || (ownedSeatIndexes.length === 0 && ownedStatusIndexes.length === 0)) {
        updated[key] = pending
        continue
      }
      pendingChanged = true
      let nextEntry = pending
      if (ownedSeatIndexes.length > 0) {
        for (const index of ownedSeatIndexes) {
          const seat = lower.lesson?.studentSlots[index]
          if (!seat) continue
          suppressForRemovedEntry(seat, cellDateKey)
          recordRemovedSeat(seat, cellDateKey, cellSlotNumber)
        }
        nextEntry = removeTemplatePendingLowerStudents(nextEntry, ownedSeatIndexes).nextEntry
        removedSeatCount += ownedSeatIndexes.length
      }
      if (ownedStatusIndexes.length > 0) {
        const statusSlots = [...(nextEntry.lower.statusSlots ?? [null, null])] as [StudentStatusEntry | null, StudentStatusEntry | null]
        for (const index of ownedStatusIndexes) {
          const statusEntry = statusSlots[index]
          if (!statusEntry) continue
          suppressForRemovedEntry(buildStudentEntryFromStatus(statusEntry), cellDateKey, statusEntry.status)
          recordRemovedStatus(statusEntry, cellDateKey, cellSlotNumber)
          statusSlots[index] = null
          removedStatusCount += 1
        }
        const nextLower = { ...nextEntry.lower }
        if (statusSlots[0] || statusSlots[1]) nextLower.statusSlots = statusSlots
        else delete nextLower.statusSlots
        nextEntry = { ...nextEntry, lower: nextLower }
      }
      updated[key] = nextEntry
    }
    if (pendingChanged) {
      changed = true
      nextTemplatePendingDesks = updated
    }
  }
  if (!changed) return unchanged

  return {
    changed: true,
    nextWeeks,
    nextSuppressedMakeupOrigins,
    ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}),
    removedSeatCount,
    removedStatusCount,
    removedLessons,
  }
}

export type StudentWithdrawSweepBatch = {
  changed: boolean
  nextWeeks: SlotCell[][]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  /** Q31: 保留マップ（templatePendingDesks を渡したときだけ）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
  /** 実際に何かを消した生徒だけ(メッセージ・操作ログ用)。 */
  results: Array<{ studentId: string; displayName: string; fromDateKey: string; removedSeatCount: number; removedStatusCount: number; removedLessons: StudentWithdrawRemovedLesson[] }>
  /** 検出した対象集合の署名(同一マウント内での二重実行を抑える副ガード用。対象 0 なら空文字)。 */
  signature: string
}

// 退塾スイープの1回分(検出 → 対象者ぶんの掃除)をまとめた純関数。盤面の effect はこれを呼んで
// commitWeeks / 操作ログ / メッセージだけを担う(巨大コンポーネントのクロージャを検証できるようにするため)。
//
// ★★ 掃除の入力は「**再マージ適用後**の最新 weeks」にする(2026-09-21・レビュー指摘・INV-02) ★★
//   再マージ effect(deps に students・`setWeeks(updater)` で最新 weeks に適用)と、この掃除(commitWeeks へ
//   **明示値**を渡す)は、基本データから戻った同じ flush で走る。掃除が「その render の古い weeks」から作った
//   配列を commit すると、同じ flush で再マージが加えた変更(例: **別の生徒の表示名の直し**)が落ちた盤面が
//   そのまま自動保存に載る(= 保存された盤面から改名が消える)。そこで掃除も**同じ合成関数**
//   remergeBoardWeeksWithManagedData を先に通し、「再マージ済みの盤面」を土台に掃除して commit する。
//   再マージは冪等(読込時にも同じ関数を通してある)なので、掃除だけのときに余計な差分は生まれない。
//   ※820365d で消えた注意書きの論点をここへ復活させたもの。再マージ側の実装(入口・適用のしかた)を変えるときは
//     必ずここも合わせて見直す。合成関数を経路ごとに書き写すと、この同一性が静かに壊れる。
export function applyStudentWithdrawSweepToBoard(params: {
  weeks: SlotCell[][]
  students: StudentRow[]
  teachers: TeacherRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  suppressedRegularLessonOccurrences: string[]
  suppressedMakeupOrigins: MakeupOriginMap
  todayKey: string
  resolveStockId: (student: StudentEntry) => string
  /** Q31: 保留の下段も検出・掃除の対象にする（機能フラグ templateDiffApply ON の教室だけ渡す。OFF は null＝従来どおり）。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 第 2 版: 再マージに §2-2〜§2-4 の規則を当てる（機能フラグ templateDiffApply ON の教室だけ true・再マージ effect と同じ入力にする）。 */
  templateOriginRulesEnabled?: boolean
}): StudentWithdrawSweepBatch {
  const unchanged: StudentWithdrawSweepBatch = {
    changed: false,
    nextWeeks: params.weeks,
    nextSuppressedMakeupOrigins: params.suppressedMakeupOrigins,
    ...(params.templatePendingDesks ? { nextTemplatePendingDesks: params.templatePendingDesks } : {}),
    results: [],
    signature: '',
  }
  if (params.students.length === 0) return unchanged

  const remergedWeeks = remergeBoardWeeksWithManagedData(params.weeks, {
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    todayKey: params.todayKey,
    templateOriginRules: params.templateOriginRulesEnabled ? { pendingDesks: params.templatePendingDesks ?? null } : null,
  })
  const targets = collectStudentWithdrawSweepTargets({ weeks: remergedWeeks, students: params.students, todayKey: params.todayKey, templatePendingDesks: params.templatePendingDesks })
  if (targets.length === 0) return unchanged
  const signature = targets.map((target) => `${target.studentId}@${target.fromDateKey}`).join(',')

  let nextWeeks = remergedWeeks
  let nextSuppressedMakeupOrigins = params.suppressedMakeupOrigins
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  let changed = false
  const results: StudentWithdrawSweepBatch['results'] = []
  for (const target of targets) {
    const sweep = computeStudentWithdrawSweep({
      weeks: nextWeeks,
      students: params.students,
      studentId: target.studentId,
      fromDateKey: target.fromDateKey,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      resolveStockId: params.resolveStockId,
      templatePendingDesks: nextTemplatePendingDesks,
    })
    if (!sweep.changed) continue
    changed = true
    nextWeeks = sweep.nextWeeks
    nextSuppressedMakeupOrigins = sweep.nextSuppressedMakeupOrigins
    if (sweep.nextTemplatePendingDesks) nextTemplatePendingDesks = sweep.nextTemplatePendingDesks
    results.push({
      studentId: target.studentId,
      displayName: target.displayName,
      fromDateKey: target.fromDateKey,
      removedSeatCount: sweep.removedSeatCount,
      removedStatusCount: sweep.removedStatusCount,
      removedLessons: sweep.removedLessons,
    })
  }
  // 掃除で何も消えなかったときは盤面を差し替えない(再マージだけの差分を userInitiated な commit に載せない
  // ＝開いただけで未保存にしない。再マージ自体は再マージ effect が受動 publish で反映する)。
  if (!changed) return { ...unchanged, signature }
  return { changed: true, nextWeeks, nextSuppressedMakeupOrigins, ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}), results, signature }
}

// 休日(閉じた日)のセルを再マージするときの規則。overlayBoardWeeksOnScheduleCells の休日分岐だけが使う。
// ★8559c28(2026-05-30)の意図を維持: 休日には盤面側の授業(lesson)・講師・メモを**持ち込まない**
//   (休日に授業が湧く/講師が座る状態を作らない)。戻り値の土台は常に管理側(テンプレ)セル。
// ★2026-09-16(休日設定の記録保持 D5・INV-06): 盤面セルの**机ごとの statusSlots だけ**は机 index で引き継ぐ。
//   従来はこの分岐がセルを丸ごと管理側に差し替えていたため、休日設定で残した holiday/moved/absent 記録と、
//   丸ごと振替→休日設定の振替元 moved 記録が、読込(リロード)や名簿/テンプレ/設定変更の再マージで全部消えていた。
//   absent は会計を持つ(collectAbsentMakeupOrigins が非営業日も走査して算出 origin を復元する)ので、
//   消えると未消化振替が無言で減る(INV-06 誤減)。定休日を後から追加した日など、機能フラグ OFF でも同じ経路に乗る。
// ★記録を引き継ぐ机に限り、盤面側の講師ブロック(teacher・manualTeacher・teacherAssignment*)も一緒に引き継ぐ
//   (INV-01・2026-09-16 監査指摘)。テンプレ側の机(講師空)に記録だけ載せると、休日解除後の再マージで
//   mergeManagedWeek の v1.5.471 保護(hasRecordedStatusSlots: 記録のある机の講師は触らない/足場講師も置かない)により
//   講師が空のまま固定され、記録の teacherName と机の講師がずれて講師日程表・給与から落ちていた。
//   休日中は BoardGrid/配布用盤面が非営業日の講師名を隠すので、見た目は従来どおり。
//   移し方は丸ごと振替と同じ extractDeskTeacherBlock / applyDeskTeacherBlock に一本化する(フィールドの取りこぼし防止)。
//   記録の無い机は従来どおりテンプレ側(講師を持ち込まない=8559c28)。
// 管理側の机数を超える盤面の机は引き継がない(normalizeWeeksDeskCount と同じく机数設定が正)。
// 記録が1件も無ければ管理側セルをそのまま(参照同一で)返す。
export function carryBoardStatusRecordsOntoClosedDayCell(closedManagedCell: SlotCell, boardCell: SlotCell): SlotCell {
  let changed = false
  const desks = closedManagedCell.desks.map((managedDesk, deskIndex) => {
    const boardDesk = boardCell.desks[deskIndex]
    const boardStatusSlots = boardDesk?.statusSlots
    if (!boardDesk || !boardStatusSlots || !boardStatusSlots.some((entry) => entry != null)) return managedDesk
    changed = true
    const nextDesk: DeskCell = {
      ...managedDesk,
      statusSlots: [
        boardStatusSlots[0] ? { ...boardStatusSlots[0] } : null,
        boardStatusSlots[1] ? { ...boardStatusSlots[1] } : null,
      ] as [StudentStatusEntry | null, StudentStatusEntry | null],
    }
    applyDeskTeacherBlock(nextDesk, extractDeskTeacherBlock(boardDesk))
    return nextDesk
  })
  return changed ? { ...closedManagedCell, desks } : closedManagedCell
}

// テンプレから作った管理セルに、盤面の再マージと同じ当て方・同じ順序で抑止を当てる（raw＝抑止前・applied＝当てた後）。
// ★再マージ（overlayBoardWeeksOnScheduleCells ← remergeBoardWeekWithManagedData）とテンプレ差分反映の突き合わせ相手
//   （buildTemplateDiffTemplateCells・spec-template-behavior Q21-5）がこの 1 か所を共有する。片方だけ当て方を変えると、
//   差分反映の結果が再マージの不動点でなくなり、保存直後の effect で書き換わる（regression-reviewer R-5・2026-09-29）。
// scaffoldTeachersStripped: その日に足場講師 strip を当てたか。差分反映の Q21-11 が後から空けた机にも同じ strip を当てるために返す
// （抑止 → strip の順を差分反映でも守る・regression-reviewer L-7 兄弟 1）。再マージ側（overlayPreparedManagedCells）は使わない。
function applyManagedCellSuppressions(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedManagedKeys: string[] = []): Array<{ raw: SlotCell; applied: SlotCell; scaffoldTeachersStripped: boolean }> {
  const suppressedManagedKeys = buildSuppressedManagedOccurrenceKeys(scheduleCells, boardWeeks, explicitlySuppressedManagedKeys)

  // 丸ごと振替した日はテンプレ足場講師を足さない（日単位の抑止・オーナー指示 2026-08-03）。
  const templateTeacherSuppressedDates = collectTemplateTeacherSuppressedDates(explicitlySuppressedManagedKeys)

  return scheduleCells.map((managedCell) => {
    // ★順序が load-bearing: **必ず suppressManagedStudentsInCell の後に strip する**。
    //   テンプレの管理机は通常「講師＋管理授業(lesson)」の形で、strip は lesson 付きの机を素通しする。
    //   先に strip すると何も落ちず、そのあと抑止で lesson だけ消えて **teacher が残った机**（:2707 付近で
    //   意図的に teacher を残す仕様）が再付与ループの燃料になり、テンプレ講師が湧く挙動へ戻る。
    //   回帰テスト: inv06-whole-day-transfer「テンプレに授業がある日でも足場講師が湧かない」。
    const suppressedStudentsCell = suppressManagedStudentsInCell(managedCell, suppressedManagedKeys)
    const scaffoldTeachersStripped = templateTeacherSuppressedDates.has(managedCell.dateKey)
    const adjustedManagedCell = scaffoldTeachersStripped
      ? stripTemplateScaffoldTeachers(suppressedStudentsCell)
      : suppressedStudentsCell
    return { raw: managedCell, applied: adjustedManagedCell, scaffoldTeachersStripped }
  })
}

export function overlayBoardWeeksOnScheduleCells(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedManagedKeys: string[] = [], teacherAliases?: TeacherAliasResolver) {
  return overlayPreparedManagedCells(applyManagedCellSuppressions(scheduleCells, boardWeeks, explicitlySuppressedManagedKeys), boardWeeks, teacherAliases)
}

// 抑止を当て済みの管理セル（applyManagedCellSuppressions の戻り値）へ盤面を重ねる。抑止の当て方はここに書かない（上の 1 か所だけ）。
// 組の日の盤面セルから、組の無い形のテンプレの通常授業（出自テンプレの通常・付け替えの印なし）を外す（要確認-3）。
function stripNonPairTemplateRegulars(cell: SlotCell): SlotCell {
  let changed = false
  const desks = cell.desks.map((desk) => {
    if (!desk.lesson) return desk
    const slots = desk.lesson.studentSlots.map((student) => {
      if (student && student.lessonType === 'regular' && !isWholeDayPairExpandedStudent(student) && resolveStudentOrigin(student) === 'template') { changed = true; return null }
      return student
    }) as [StudentEntry | null, StudentEntry | null]
    if (slots[0] === desk.lesson.studentSlots[0] && slots[1] === desk.lesson.studentSlots[1]) return desk
    return { ...desk, lesson: slots[0] || slots[1] ? { ...desk.lesson, studentSlots: slots } : undefined }
  })
  return changed ? { ...cell, desks } : cell
}

function overlayPreparedManagedCells(preparedCells: Array<{ raw: SlotCell; applied: SlotCell; wholeDayPairSource?: WholeDayPairSourceInfo; wholeDayPairTargetSource?: string }>, boardWeeks: SlotCell[][], teacherAliases?: TeacherAliasResolver, templateOriginRules?: TemplateOriginRemergeRules | null, wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null) {
  const boardCellMaps = buildCellLookupMaps(boardWeeks.flat())
  const managedCellIds = new Set(preparedCells.map(({ raw }) => raw.id))
  // 第 2 版（フラグ ON の教室だけ）: 同じ日の中で動かしたテンプレの授業（写し）の元の時限には、テンプレの同じ授業を置き直さない（移動の抑止キーの代わり・§1-1 #2）。
  const sameDayMoveSourcesByDate = templateOriginRules ? collectSameDayMoveSourcesByDate(boardWeeks, templateOriginRules.pendingDesks) : null
  // 第 2 版 §2-4（フラグ ON の教室だけ）: 盤面の講師の休み（日付×時限×講師）。差分反映（runTemplateDiffApplyV2）と同じ述語を当てる（不動点・INV-03）。
  const teacherRestPredicate = templateOriginRules ? buildTemplateTeacherRestPredicate(boardWeeks, teacherAliases) : null
  const managedCellDateSlots = new Set(preparedCells.map(({ raw }) => buildCellDateSlotKey(raw)))

  // 監査 要確認-3（収束）: 組の日（D・D'）の盤面に、組の無い形で作り直された週のテンプレの通常授業（D' 自身・D のテンプレ由来）が残っていても、
  // 組がある限り付け替えの形に収束させる（D' 自身のテンプレは置かない・D は空）。手入力・付け替えの授業・記録には触らない。
  const pairCellIds = new Set(preparedCells.filter((prepared) => prepared.wholeDayPairSource || prepared.wholeDayPairTargetSource).map((prepared) => prepared.raw.id))
  if (pairCellIds.size > 0) {
    for (const [mapKey, boardCell] of boardCellMaps.byId) {
      if (!pairCellIds.has(boardCell.id)) continue
      boardCellMaps.byId.set(mapKey, stripNonPairTemplateRegulars(boardCell))
    }
    for (const [mapKey, boardCell] of boardCellMaps.byDateSlot) {
      if (!pairCellIds.has(boardCell.id)) continue
      boardCellMaps.byDateSlot.set(mapKey, stripNonPairTemplateRegulars(boardCell))
    }
  }
  const mergedCells = preparedCells.map((prepared) => {
    const merged = overlayPreparedManagedCell(prepared)
    // 段 4（spec-template-conflict-v2 §3）: 丸ごと振替の移動元 D は、D のテンプレの生徒の席へ表示専用の「休)」記録を毎回作り直す
    // （D の新テンプレに追従・会計を持たない・決定的に作る＝不動点）。盤面に D のセルが無い（週を外した）ときは作らない。
    if (!prepared.wholeDayPairSource || !findMatchingBoardCell(prepared.raw, boardCellMaps)) return merged
    const sourceInfo = prepared.wholeDayPairSource
    // 2026-11-08 オーナー決定「動かした先の時限を指すように」（INV-06）: 行き先の時限は D' でその生徒が居る（記録がある）時限。無ければ D の時限。
    const resolveDestinationSlotNumber = (student: StudentEntry) => wholeDayPairTargetRecords?.(sourceInfo.pair, merged.slotNumber, student) ?? null
    return deriveWholeDayPairSourceRecords(merged, {
      pair: sourceInfo.pair,
      templateDesks: sourceInfo.templateDesks,
      buildRecord: (student, desk) => buildMovedSourceStatusEntry({ student, sourceCell: merged, sourceDesk: desk, destinationDateKey: sourceInfo.pair.targetDateKey, destinationSlotNumber: resolveDestinationSlotNumber(student) ?? merged.slotNumber }),
      resolveDestinationSlotNumber,
      // D の日付の削除記録がある生徒は出さない（D' で消した・格納した・別の日へ動かした＝§4-1-2「消したまま」）。ただし D' に記録（休み・振無休・出席）
      // として残っている生徒は D に「休)」を残す（2026-11-08 確認リスト se-7・INV-06。D' の記録は盤面全体から読む＝buildWholeDayPairTargetRecordLookup）。
      // D' の中で動かして印が落ちた自分の授業（席・記録）も同じ（2026-11-08 オーナー決定「元の日に揃える」・時限は振替元の表示ラベルから）。
      isExcluded: (student) => sourceInfo.isSuppressed(student) && resolveDestinationSlotNumber(student) == null,
    })
  })
  function overlayPreparedManagedCell({ raw: managedCell, applied: adjustedManagedCell }: { raw: SlotCell; applied: SlotCell }) {
    // 抑止 → 足場講師 strip の順序（load-bearing）は applyManagedCellSuppressions のコメント参照。
    const boardCell = findMatchingBoardCell(managedCell, boardCellMaps)
    if (!boardCell) return adjustedManagedCell
    // 休日(閉じた日)は盤面の授業・講師・メモを持ち込まない(8559c28)。ただし出欠記録だけは引き継ぐ(2026-09-16)。
    // 理由と規則は carryBoardStatusRecordsOntoClosedDayCell を参照。
    if (!adjustedManagedCell.isOpenDay) return carryBoardStatusRecordsOntoClosedDayCell(adjustedManagedCell, boardCell)
    // 第3引数は**素の**管理セル（テンプレの沈黙判定に使う）。抑止で書き換えた側を渡すと判定が狂う。
    // 第 2 版（機能フラグ templateDiffApply の教室だけ）: 手入力の同じ生徒・記録・別の机の手置き講師と同じ講師をテンプレから外してから重ねる（§2-2〜§2-4）。
    const ruledManagedCell = templateOriginRules
      ? applyTemplateOriginRulesToManagedCell(adjustedManagedCell, boardCell, templateOriginRules.pendingDesks, teacherAliases, teacherRestPredicate ?? undefined, sameDayMoveSourcesByDate?.get(boardCell.dateKey) ?? [])
      : adjustedManagedCell
    return mergeManagedWeek([boardCell], [ruledManagedCell], [managedCell], teacherAliases, templateOriginRules)[0] ?? ruledManagedCell
  }

  // ボードにあるが managed cells にないセルも結果に追加する。
  // テンプレ反映前日付など managed cells が生成されないケースで
  // ボード上の実績・振替データが日程表から消えないようにする。
  for (const boardCell of boardWeeks.flat()) {
    if (managedCellIds.has(boardCell.id)) continue
    if (managedCellDateSlots.has(buildCellDateSlotKey(boardCell))) continue
    mergedCells.push(cloneSlotCell(boardCell))
  }

  return mergedCells
}

export function normalizeScheduleRange(range: ScheduleRangePreference, fallbackStartDate: string, fallbackEndDate: string): ScheduleRangePreference {
  const startDate = range.startDate || fallbackStartDate
  const endDate = range.endDate || fallbackEndDate

  if (startDate <= endDate) {
    return {
      startDate,
      endDate,
      periodValue: range.periodValue || '',
      personId: range.personId || '',
    }
  }

  return {
    startDate: endDate,
    endDate: startDate,
    periodValue: range.periodValue || '',
    personId: range.personId || '',
  }
}

export function clampPopoverPosition({
  anchorX,
  anchorY,
  viewportWidth,
  viewportHeight,
  popoverWidth,
  popoverHeight,
  offsetX = 10,
  offsetY = 10,
  minLeft = 12,
  minTop = 12,
  rightMargin = 16,
  bottomMargin = 12,
}: PopoverPositionParams) {
  return {
    left: Math.max(minLeft, Math.min(anchorX + offsetX, viewportWidth - popoverWidth - rightMargin)),
    top: Math.max(minTop, Math.min(anchorY + offsetY, viewportHeight - popoverHeight - bottomMargin)),
  }
}

// 保留の机メニュー・講師メニューの位置（確認リスト v1.5.573 その他欄「クリックメニューの下の方が画面から見切れてクリックできない」・2026-10-02）。
// 固定の推定高さ（保留の机メニュー 420px・講師メニュー 250px）で下端をクランプしていたため、中身がそれより背が高い（下段 2 件＋ボタン・
// 講師の出席記号つき候補など）か画面が低い端末では下のボタンが画面外に出ていた。実測サイズ（usePopoverMeasuredSize）があればそれで、
// 無ければ推定でクランプする（生徒メニューの resolveStudentMenuPosition と同じ流儀）。
export function resolveMeasuredPopoverPosition(params: {
  anchorX: number
  anchorY: number
  viewportWidth: number
  viewportHeight: number
  measuredSize: { width: number; height: number } | null
  fallbackWidth: number
  fallbackHeight: number
}) {
  return clampPopoverPosition({
    anchorX: params.anchorX,
    anchorY: params.anchorY,
    viewportWidth: params.viewportWidth,
    viewportHeight: params.viewportHeight,
    popoverWidth: params.measuredSize?.width ?? params.fallbackWidth,
    popoverHeight: params.measuredSize?.height ?? params.fallbackHeight,
    offsetX: 8,
    offsetY: 8,
    minLeft: 8,
    minTop: 8,
    rightMargin: 8,
    bottomMargin: 8,
  })
}

// ポップアップの実測サイズ（幅・高さ）。activeKey が真の間だけ ResizeObserver で測る（observe した直後の初回通知と、中身が変わって
// サイズが変わるたびに更新）。閉じている間は null。最初の 1 描画は推定（または前回の実測）で置かれ、実測が入り次第クランプし直す。
// effect の中で直接 setState しない（react-hooks/set-state-in-effect）。ResizeObserver の無い環境では推定サイズのまま。
function usePopoverMeasuredSize(ref: { readonly current: HTMLDivElement | null }, activeKey: unknown) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const element = activeKey ? ref.current : null
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const next = { width: element.offsetWidth, height: element.offsetHeight }
      setSize((current) => (current?.width === next.width && current.height === next.height ? current : next))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [activeKey, ref])
  return activeKey ? size : null
}

export function resolveStudentMenuPosition({
  menu,
  viewportWidth,
  viewportHeight,
  popoverWidth,
  popoverHeight,
}: StudentMenuPositionParams) {
  if (!menu) {
    return { left: 24, top: 108 }
  }

  if (menu.mode === 'edit') {
    return {
      left: Math.max(12, Math.min(menu.x + 10, viewportWidth - popoverWidth - 16)),
      top: 16,
    }
  }

  return clampPopoverPosition({
    anchorX: menu.x,
    anchorY: menu.y,
    viewportWidth,
    viewportHeight,
    popoverWidth,
    popoverHeight,
    bottomMargin: menu.mode === 'empty' ? 80 : 12,
  })
}

function buildBaseManagedScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
}) {
  const normalizedRange = normalizeScheduleRange(params.range, params.fallbackStartDate, params.fallbackEndDate)
  const effectiveRegularLessons = buildCombinedRegularLessonsFromHistory({
    regularLessons: params.regularLessons,
    regularLessonTemplateHistory: params.classroomSettings.regularLessonTemplateHistory,
    preTemplateRegularLessons: params.classroomSettings.preTemplateRegularLessons,
    teachers: params.teachers,
    students: params.students,
  })
  return buildManagedRegularLessonsRange({
    startDate: normalizedRange.startDate,
    endDate: normalizedRange.endDate,
    deskCount: params.classroomSettings.deskCount,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: effectiveRegularLessons,
  })
}

// 監査領域9 A1(2026-07-04 確定): 日程表 payload の plannedCells 送出は撤去済みで、本番からの呼び出しは無い。
// ただしこの関数はテンプレ→通常授業生成＋盤面 overlay の共有基盤(buildBaseManagedScheduleCellsForRange。
// 本番で使う buildScheduleCellsForRange と同じ)を通す検証面として多数のユニットテストが使うため定義を維持する。
export function buildManagedScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
  suppressedRegularLessonOccurrences?: string[]
}) {
  const baseCells = buildBaseManagedScheduleCellsForRange(params)

  return overlayManualRegularAdditionsOnPlannedCells(baseCells, params.boardWeeks)
}

export function buildScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
  suppressedRegularLessonOccurrences?: string[]
  // 【オーナー確定 2026-08-07・全教室】true で通常授業テンプレの再マージを行わず、盤面をそのまま返す。
  // featureRollout.boardOnlyScheduleCells(all-classrooms)から渡す。false 経路はロールバック用に残す。
  // 呼び出し側は必ず ensureWeeksCoverDateRange 済みの boardWeeks を渡すこと(未生成週はそこで
  // テンプレから生成されるため、再マージを外しても未来週が空白にならない前提が崩れる)。
  boardOnly?: boolean
  // 退塾生徒の剥がし(stripWithdrawnStudentsFromBoardWeek)の「今日」。省略時は JST の今日。テスト用に注入できる。
  todayKey?: string
}) {
  // 盤面をそのまま描く = 盤面と日程表がズレる余地が構造的に無くなる。
  if (params.boardOnly) return params.boardWeeks.flat().map((cell) => cloneSlotCell(cell))

  const managedCells = buildBaseManagedScheduleCellsForRange(params)
  const todayKey = params.todayKey ?? getJstTodayDateKey()
  const boardWeeks = params.boardWeeks.map((week) => stripWithdrawnStudentsFromBoardWeek(week, params.students, todayKey))

  return overlayBoardWeeksOnScheduleCells(managedCells, boardWeeks, params.suppressedRegularLessonOccurrences ?? [], buildTeacherAliasResolver(params.teachers))
}

// 出欠を記録済みの机は「実績が入った机」＝ユーザー操作の結果であり、空き机ではない。
// 下の再付与ループが空き机として奪うと、statusSlots は机に残ったまま teacher だけテンプレ足場講師へ
// 差し替わり、講師日程表で帰属が入れ替わる（元講師のコマは空白／テンプレ講師のページに他人の生徒）。
// 実測(2026-08-07 本番): 緑が丘 8/6 4限 加藤→井上 ほか本番3教室で15件。INV-01 の3例目の経路。
// mergeManagedWeek 冒頭の hasRecordedStatus（記録があれば teacher を消さない保護）と対称に、
// consumedManagedTeacherIndexes と targetDesk 選定でも必ず除外する。
function hasRecordedStatusSlots(desk: Pick<DeskCell, 'statusSlots'>) {
  return desk.statusSlots?.some((entry) => entry != null) ?? false
}

function mergeManagedWeek(currentWeek: SlotCell[], managedWeek: SlotCell[], originalManagedWeek?: SlotCell[], teacherAliases?: TeacherAliasResolver, templateOriginRules?: TemplateOriginRemergeRules | null) {
  // 第 2 版（機能フラグ templateDiffApply の教室だけ）: 出自＝手入力の通常授業（科目・授業時間を手で変えたテンプレの授業・§9-11）は
  // 手動追加と同じく「テンプレが置き場を決める生徒」にしない（盤面のまま残す）。フラグ OFF は従来の判定のまま。
  // 段 4（§1-1 #17）: 丸ごと振替の付け替えで展開した授業（振替の形）もテンプレが置き場を決める（D の新テンプレに追従させる・不動点）。
  const isTemplateDriven = (student: StudentEntry, dateKey: string) => isWholeDayPairExpandedStudent(student) || (student.lessonType === 'regular' && !student.manualAdded && !isReturnedToOriginalDate(student, dateKey)
    && !(templateOriginRules && isManualOriginStudent(student)))
  const managedCellById = new Map(managedWeek.map((cell) => [cell.id, cell]))
  const originalManagedCellById = originalManagedWeek
    ? new Map(originalManagedWeek.map((cell) => [cell.id, cell]))
    : undefined

  return currentWeek.map((cell) => {
    const managedCell = managedCellById.get(cell.id)
    if (!managedCell) return cell

    // テンプレが当該コマについて「本当に沈黙している」(=管理セルに元から managed lesson が無い) か、
    // 抑止により managed lesson が消えただけかを区別するため、抑止前の管理セルも参照する。
    const originalManagedCell = originalManagedCellById?.get(cell.id) ?? managedCell
    const originalManagedLessonCount = originalManagedCell.desks.reduce(
      (acc, desk) => acc + (desk.lesson && isManagedLesson(desk.lesson) ? 1 : 0),
      0,
    )
    const isTemplateSilentForCell = originalManagedLessonCount === 0

    const managedDesksByLessonId = new Map(
      managedCell.desks
        .filter((desk) => desk.lesson && isManagedLesson(desk.lesson))
        .map((desk) => [desk.lesson!.id, desk]),
    )
    const originalManagedDesksByLessonId = new Map(
      originalManagedCell.desks
        .filter((desk) => desk.lesson && isManagedLesson(desk.lesson))
        .map((desk) => [desk.lesson!.id, desk]),
    )
    // テンプレ(管理セル)に存在する生徒の同一性キー集合。盤面の通常授業がテンプレに一切無い場合の保持判定に使う。
    const managedStudentKeysInCell = new Set<string>()
    originalManagedCell.desks.forEach((managedDesk) => managedDesk.lesson?.studentSlots.forEach((managedStudent) => {
      if (managedStudent) managedStudentKeysInCell.add(managedStudent.managedStudentId ?? managedStudent.name)
    }))
    const preservedLessonIds = new Set<string>()

    // Pre-compute which managed lesson IDs have direct ID matches from board desks
    // so fallback doesn't steal a managed desk that another board desk will ID-match.
    const idMatchedManagedIds = new Set<string>()
    cell.desks.forEach((desk) => {
      if (desk.lesson && isManagedLesson(desk.lesson) && managedDesksByLessonId.has(desk.lesson.id)) {
        idMatchedManagedIds.add(desk.lesson.id)
      }
    })

    // 呼び名(表示名/ID)の対応表。削除記録の突き合わせ(下)と足場講師の据え置き(Issue #76)で同じものを使う(2026-10-14 / 2026-10-15)。
    const aliasesOf: TeacherAliasResolver = teacherAliases ?? ((key) => [key])
    // Issue #76: 授業なし・非 manual・出欠記録なしの「講師だけの机」(テンプレ由来の足場講師)の index。名前はいったん残し、
    // 下の据え置き判定(consumed 判定の後)で残す／消すを決める。
    const scaffoldCandidateIndexes = new Set<number>()

    const nextDesks = cell.desks.map((rawDesk, deskIndex) => {
      // 2026-11-07(オーナー指示・INV-02): 授業も出欠記録も無い机で、講師の居ない行の埋め草「講師未割当」を手置きの印で固定したもの
      // (v1.5.349 のガードが生徒を動かして空いた机の埋め草まで固定していた・既に保存されたデータ)は、講師なしの机(足場)として読む。
      // 本物の講師は対象外(isPinnedPlaceholderTeacherDesk は埋め草の文字だけを見る)。授業のある机の固定は外さない(講師の D&D で
      // 本物の講師を動かした跡の印で、外すと再マージがテンプレの講師をその机へ戻し同じ講師が 2 机になる＝INV-01)。
      // メモだけの机も外さない(外すと空き机としてテンプレの授業の置き場になる＝findManagedPlacementTargetDesk はメモを見ない・regression-reviewer 指摘 4)。
      const desk = !rawDesk.lesson && !hasRecordedStatusSlots(rawDesk) && !hasDeskSeatContent(rawDesk) && isPinnedPlaceholderTeacherDesk(rawDesk)
        ? { ...rawDesk, manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId: undefined }
        : rawDesk
      const lesson = desk.lesson
      if (!lesson || !isManagedLesson(lesson)) {
        const hasRecordedStatus = hasRecordedStatusSlots(desk)
        const isScaffoldSlot = !lesson && !desk.manualTeacher && !hasRecordedStatus
        if (isScaffoldSlot && desk.teacher.trim()) scaffoldCandidateIndexes.add(deskIndex)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          teacher: isScaffoldSlot && !scaffoldCandidateIndexes.has(deskIndex) ? '' : desk.teacher,
          manualTeacher: isScaffoldSlot ? false : desk.manualTeacher,
          teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
          teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
          // 回帰防止（Issue #88・2026-11-12・INV-01）: 授業か記録が残って講師名を残す机は、非 manual の講師（テンプレの講師）でも講師の ID を外さない。
          // 外すと講師日程表の書き出しが机の講師名と基本データ行の担当講師（regularTeacherIds）の両方へ生徒を載せ、同じ生徒が 2 人の講師に出る
          // （テンプレ保存で「移)の記録＋手入力の生徒」の机の授業が机固有の授業になった形）。差分反映の alignTeacherIdentityWithRemerge も同じ形に揃える。
          teacherAssignmentTeacherId: desk.manualTeacher || (!isScaffoldSlot && desk.teacher.trim()) ? desk.teacherAssignmentTeacherId : undefined,
          lesson: lesson ? cloneDeskLesson(lesson) : undefined,
        }
      }

      const managedDesk = managedDesksByLessonId.get(lesson.id)
      if (managedDesk?.lesson) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          teacher: desk.manualTeacher ? desk.teacher : managedDesk.teacher,
          teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
          teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
          teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : managedDesk.teacherAssignmentTeacherId,
          lesson: mergeManagedDeskLesson(lesson, managedDesk.lesson, cell.dateKey, isTemplateDriven),
        }
      }

      // Fallback: テンプレート行ID変更後にボードのmanaged lesson IDと管理セルのIDが不一致のとき、
      // ボード側に通常生徒（ドロップ対象）が残っている場合のみ、
      // 同じ生徒を含む管理デスクがあればそれをマージ対象にする（直接IDマッチ済みの管理デスクは除外）。
      const hasRegularStudentToPreserve = lesson.studentSlots.some((s) =>
        s && isTemplateDriven(s, cell.dateKey))
      if (hasRegularStudentToPreserve) {
        for (const [mId, md] of managedDesksByLessonId.entries()) {
          if (!md.lesson) continue
          if (idMatchedManagedIds.has(mId) || preservedLessonIds.has(mId)) continue
          const hasSharedStudent = md.lesson.studentSlots.some((ms) =>
            ms && lesson.studentSlots.some((bs) =>
              bs && (bs.managedStudentId && ms.managedStudentId
                ? bs.managedStudentId === ms.managedStudentId
                : bs.name === ms.name)))
          if (hasSharedStudent) {
            preservedLessonIds.add(mId)
            return {
              ...desk,
              statusSlots: cloneStatusSlots(desk.statusSlots),
              teacher: desk.manualTeacher ? desk.teacher : md.teacher,
              teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
              teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
              teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : md.teacherAssignmentTeacherId,
              lesson: mergeManagedDeskLesson(lesson, md.lesson, cell.dateKey, isTemplateDriven),
            }
          }
        }

        const originalSameLessonWasSuppressed = originalManagedDesksByLessonId.has(lesson.id)
        const sameDeskManagedLesson = managedCell.desks[deskIndex]?.lesson
        const sameDeskManagedLessonIsManaged = Boolean(sameDeskManagedLesson && isManagedLesson(sameDeskManagedLesson))
        // 同deskIndex を占める管理授業が「別の盤面デスクで lessonId 一致により消費される」場合、
        // それはこの盤面デスクの後継(再割当)ではなく、たまたま同indexに来た無関係なテンプレ授業。
        // このとき、盤面の通常生徒がテンプレに一切存在しない＝テンプレ未反映の盤面通常授業なので保持する。
        // 日程表=盤面の個人別ビューのため。これを欠くと夏期講習期間の井上陽斗の金曜英語のように、
        // テンプレに無い通常授業が同indexの別テンプレ授業と衝突して脱落し、生徒日程表でカウントされない。
        // ※ 通常授業の生徒が「別生徒へ再割当」されたケース(後継テンプレが同indexを占める)は従来どおり旧生徒を落とす。
        const sameDeskManagedLessonConsumedElsewhere = sameDeskManagedLessonIsManaged && idMatchedManagedIds.has(sameDeskManagedLesson!.id)
        const hasRegularStudentMissingFromManagedCell = lesson.studentSlots.some((boardStudent) =>
          boardStudent && isTemplateDriven(boardStudent, cell.dateKey)
          && !managedStudentKeysInCell.has(boardStudent.managedStudentId ?? boardStudent.name))
        if (!originalSameLessonWasSuppressed && (!sameDeskManagedLessonIsManaged || (sameDeskManagedLessonConsumedElsewhere && hasRegularStudentMissingFromManagedCell))) {
          preservedLessonIds.add(lesson.id)
          return {
            ...desk,
            statusSlots: cloneStatusSlots(desk.statusSlots),
            lesson: cloneDeskLesson(lesson),
          }
        }
      }

      // 管理セルにmanaged lessonが一切無い（テンプレがこのコマについて沈黙している）場合、
      // 盤面のレッスンをそのまま保持して日程表と盤面表示を一致させる。
      // 旧テンプレ由来のmanaged_*レッスンがコマ表に残っており、新テンプレに対応行が無いケースで
      // 日程表側の通常生徒が脱落していた不具合への対処。
      // ※抑止により managedDesksByLessonId が空になっただけのケースは除外する。
      if (isTemplateSilentForCell) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          lesson: cloneDeskLesson(lesson),
        }
      }

      // Managed lesson was fully suppressed (all managed students removed).
      // Preserve any non-managed carryover students (makeup, special, manual additions, returned-to-original).
      const carryoverSlots = lesson.studentSlots.map((s) => {
        if (!s) return null
        if (!isTemplateDriven(s, cell.dateKey)) return { ...s }
        return null
      }) as [StudentEntry | null, StudentEntry | null]

      if (carryoverSlots[0] || carryoverSlots[1]) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          lesson: { ...lesson, studentSlots: carryoverSlots },
        }
      }

      return {
        ...desk,
        statusSlots: cloneStatusSlots(desk.statusSlots),
        teacher: desk.manualTeacher ? desk.teacher : '',
        teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
        teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
        teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : undefined,
        lesson: undefined,
      }
    })

    // 削除記録(表示名か講師 ID)と突き合わせる管理机の講師。抑止・strip 後の管理机は講師 ID を持たないことがあるので、
    // 素の管理セル(originalManagedCell・buildManagedRegularLessonsRange が row.teacherId を入れる)から ID を補う(2026-10-14)。
    const managedTeacherRef = (managedDesk: DeskCell, idx: number) => ({
      teacher: managedDesk.teacher,
      teacherAssignmentTeacherId: managedDesk.teacherAssignmentTeacherId ?? originalManagedCell.desks[idx]?.teacherAssignmentTeacherId,
    })

    // 日程表登録(QR)の講師が、同じコマの別の机にテンプレの同じ講師として置かれているなら QR 机の講師を外す(オーナー指示 2026-10-15・
    // 確認リスト v1.5.596 その他「一コマに同じ講師が 2 人いる。日程表からの講師追加はテンプレが入っていたら消えて良い」)。
    // 判定は差分反映と同じ権威関数 findQrTeacherDesksSupersededByTemplate(templateDiffApply.ts)。読み込み時の再マージでも効くので、
    // 既に二重になっている週も開き直しで 1 人になる。その机の管理授業にテンプレの講師が居れば差分反映と同じくその講師(非 manual)にする。
    // 起動時の自己修復(reconcileSubmittedTeacherPlacements)は「その講師が既に居るコマ」には置き直さないので二重化に戻らない。
    // 2 回当てる: 下の配置ループの前(空いた机にテンプレの足場講師・授業が入れるように)と後(ループで新しく置かれた管理授業の講師も数える)。
    // 外した後にその机へ置く講師は差分反映と同じ権威関数 resolveSupersededQrDeskTeacherFields(同じ机番号のテンプレの講師・無ければ講師なし。
    // regression-reviewer M-1: 2 か所で別々に決めると差分反映と読み込み時の再マージで結果が食い違う)。戻り値は外した机の数。
    const cellTemplateDesksForQr = managedCell.desks.map((managedDesk, idx) => ({ ...managedTeacherRef(managedDesk, idx), lesson: managedDesk.lesson }))
    const dropQrTeachersSupersededByTemplate = () => {
      // 第 2 版（§9-13）: QR 提出で自動で入った講師は手置き講師と同じ手入力＝テンプレに寄せて外さない（旧 Q21-9 例外 1 は廃止）。
      // 同じ講師の二重は applyTemplateOriginRulesToManagedCell がテンプレ側の講師を置かないことで防ぐ（§2-3）。
      if (templateOriginRules) return 0
      const indexes = findQrTeacherDesksSupersededByTemplate(nextDesks, cellTemplateDesksForQr, aliasesOf)
      for (const index of indexes) {
        const desk = nextDesks[index]
        // 自己修復が「配置済み」と数えるための記録(types.ts)。差分反映と同じ形で書く(不動点)。
        desk.scheduleRegistrationSupersededByTemplate = buildScheduleRegistrationSupersession(desk)
        Object.assign(desk, resolveSupersededQrDeskTeacherFields(cellTemplateDesksForQr[index]))
        delete desk.teacherUnavailableWarning
      }
      return indexes.length
    }
    dropQrTeachersSupersededByTemplate()
    // Track managed teacher-only desks consumed by board desks with explicit teacher assignments (e.g. deleted, manual-replaced)
    // or desks where a lesson now exists (e.g. student was moved there)
    const consumedManagedTeacherIndexes = new Set<number>()
    managedCell.desks.forEach((managedDesk, idx) => {
      if (managedDesk.lesson || !managedDesk.teacher.trim()) return
      const boardDesk = nextDesks[idx]
      if (!boardDesk) return
      // If the board desk now has a lesson, the teacher slot is consumed.
      // 出欠記録だけが残る机も同様に「埋まっている」扱い（授業レコードが無くても実績が入っている）。
      // ここを漏らすとテンプレ足場講師が別の机へ湧き、盤面に無い講師が日程表にだけ出る。
      if (boardDesk.lesson || hasRecordedStatusSlots(boardDesk)) {
        consumedManagedTeacherIndexes.add(idx)
        return
      }
      // If the teacher was explicitly managed (deleted or replaced), mark consumed
      // 削除記録(deleted)が塞ぐのは**削除した講師と同じ講師**だけ(オーナー決定 2026-10-14・doesDeletedTeacherTombstoneBlock＝差分反映と同じ権威関数)。
      // テンプレのこの机の講師が別人なら消費しない＝その講師は下の配置で空き机へ置かれる。
      if (boardDesk.manualTeacher && (boardDesk.teacherAssignmentSource === 'manual-replaced' || (boardDesk.teacherAssignmentSource === 'deleted' && doesDeletedTeacherTombstoneBlock(boardDesk, managedTeacherRef(managedDesk, idx), teacherAliases)))) {
        consumedManagedTeacherIndexes.add(idx)
      }
    })

    // Collect teacher names that were explicitly deleted from any desk (regardless of index)
    // ★削除記録を消す(下)より前に集める＝この再マージでは消した講師を必ず外す。呼び名(表示名/ID)の対応表(aliasesOf・上で定義)で比べる(2026-10-14)。
    const deletedTeacherNameSet = new Set<string>()
    nextDesks.forEach((desk) => {
      if (desk.manualTeacher && desk.teacherAssignmentSource === 'deleted' && desk.teacherAssignmentTeacherId) {
        for (const key of aliasesOf(desk.teacherAssignmentTeacherId)) deletedTeacherNameSet.add(key)
      }
    })
    const isDeletedTeacher = (managedDesk: DeskCell, idx: number) => {
      const ref = managedTeacherRef(managedDesk, idx)
      return [...aliasesOf(ref.teacher), ...(ref.teacherAssignmentTeacherId ? aliasesOf(ref.teacherAssignmentTeacherId) : [])].some((key) => deletedTeacherNameSet.has(key))
    }

    // Issue #76(緑が丘校・2026-10-15・INV-02 / INV-01 兄弟): 足場講師(scaffoldCandidateIndexes)の据え置き。
    // テンプレ(抑止後の管理セル)のこのコマに同じ講師の「講師だけの机」があり、そのコマの他の机(授業あり・手置き・出欠記録あり)に
    // 同じ講師が居らず、削除記録で消した講師でもなければ、**机番号に関係なく**今の机に残す(同じ講師は 1 机まで＝下の alreadyPresent と同じ単位)。
    // 以前は無条件に講師を消してから下の再付与ループで「同じ机番号の盤面の机に授業があれば消費済み」と判定していたため、
    // 並べ替え(上に詰めて／同席番)で足場講師の机が下へ動き、元の机番号に生徒のいる机が来ると、消した講師がどの机にも戻らず
    // 盤面から消えていた(削除は必要条件でなく、テンプレの講師だけの机が埋まった机より上にあるコマの並べ替えでも同じ)。
    // テンプレ追従は不変: テンプレからその講師が消えた机・丸ごと振替の日(strip 済み＝管理セルに講師だけの机が無い)は従来どおり消える。
    const scaffoldTeacherIdByName = new Map<string, string | undefined>()
    managedCell.desks.forEach((managedDesk, idx) => {
      if (managedDesk.lesson) return
      const name = managedDesk.teacher.trim()
      if (name && !scaffoldTeacherIdByName.has(name)) scaffoldTeacherIdByName.set(name, managedTeacherRef(managedDesk, idx).teacherAssignmentTeacherId)
    })
    const presentTeacherNames = new Set(nextDesks.filter((_desk, index) => !scaffoldCandidateIndexes.has(index)).map((desk) => desk.teacher.trim()).filter(Boolean))
    for (const index of scaffoldCandidateIndexes) {
      const desk = nextDesks[index]
      const name = desk.teacher.trim()
      const deleted = [...aliasesOf(name), ...(desk.teacherAssignmentTeacherId ? aliasesOf(desk.teacherAssignmentTeacherId) : [])].some((key) => deletedTeacherNameSet.has(key))
      if (scaffoldTeacherIdByName.has(name) && !presentTeacherNames.has(name) && !deleted) {
        desk.teacherAssignmentTeacherId = scaffoldTeacherIdByName.get(name) ?? desk.teacherAssignmentTeacherId
        presentTeacherNames.add(name)
        continue
      }
      desk.teacher = ''
      desk.teacherAssignmentTeacherId = undefined
    }

    // 削除記録の机を空き机へ戻す(オーナー決定 2026-10-14「削除記録は削除した講師だけに有効に」): 消した講師がそのコマのテンプレの**どこにも居ない**ときだけ
    // (canClearDeletedTeacherTombstone)。居る間は記録を残す＝消した講師を再付与しない唯一の記憶なので(消すと次の再マージで戻る・2026-07-10 の再発)。
    // 空いた机には下の配置が「先頭の空き机」の規則でテンプレの講師を置く(別の講師が入る)。授業・出欠記録のある机は触らない。
    const cellTemplateTeachers = managedCell.desks.map((managedDesk, idx) => managedTeacherRef(managedDesk, idx))
    nextDesks.forEach((desk) => {
      if (desk.lesson || hasRecordedStatusSlots(desk) || !isTemplateDiffTeacherTombstone(desk)) return
      if (!canClearDeletedTeacherTombstone(desk, cellTemplateTeachers, teacherAliases)) return
      desk.teacher = ''
      desk.manualTeacher = false
      desk.teacherAssignmentSource = undefined
      desk.teacherAssignmentSessionId = undefined
      desk.teacherAssignmentTeacherId = undefined
    })

    // テンプレの講師だけの机(足場)を空き机へ置く。下のループと、QR 講師の重複の 2 回目で机が空いたときの置き直し(regression-reviewer L-1・
    // 再マージ 1 回で不動点にする)の両方から呼ぶ。
    const placeManagedTeacherOnlyDesk = (managedDesk: DeskCell, mi: number) => {
      if (!managedDesk.teacher.trim()) return
      if (consumedManagedTeacherIndexes.has(mi)) return

      // Skip if this teacher is already present on any desk in the cell
      const alreadyPresent = nextDesks.some((desk) => desk.teacher === managedDesk.teacher)
      if (alreadyPresent) return

      // Skip if this teacher was explicitly deleted from any desk in the cell
      if (isDeletedTeacher(managedDesk, mi)) return

      // 2026-11-07（regression-reviewer M-1・spec-template-conflict-v2 §4-1 の講師欄版）: 「下段(手入力)の講師を採用する」で取り下げたテンプレの講師は空き机へも置かない。
      // 差分反映（applyRulesToDesk）と同じ isTemplateTeacherDeclinedAtDesk で判定する（片方だけだと保存直後の再マージで取り下げた講師が空き机に湧く＝INV-03）。
      // 記録の机は並び替え（§9-22 案 A）で机番号がずれることがあるので、そのコマのどの机の記録でも見る（同じ講師は 1 コマに 1 机＝INV-01）。
      if (nextDesks.some((desk) => isTemplateTeacherDeclinedAtDesk(desk, managedTeacherRef(managedDesk, mi), teacherAliases))) return

      // 出欠記録のある机は実績が入った机なので奪わない（hasRecordedStatusSlots の説明を参照・INV-01）。
      // 講師の休み（§2-4）の机は最後の候補（休みの記録は机に残るので消えないが、空き机を先に使い、休みのグレーを別の講師で隠さない）。
      const targetDesk = findManagedPlacementTargetDesk(nextDesks)

      if (!targetDesk) return

      targetDesk.teacher = managedDesk.teacher
      targetDesk.manualTeacher = false
      targetDesk.teacherAssignmentSource = undefined
      targetDesk.teacherAssignmentSessionId = undefined
      targetDesk.teacherAssignmentTeacherId = managedDesk.teacherAssignmentTeacherId
      targetDesk.lesson = undefined
    }

    for (let mi = 0; mi < managedCell.desks.length; mi++) {
      const managedDesk = managedCell.desks[mi]
      if (!managedDesk.lesson) {
        placeManagedTeacherOnlyDesk(managedDesk, mi)
        continue
      }

      if (preservedLessonIds.has(managedDesk.lesson.id)) continue

      // 同上: 出欠記録のある机はテンプレ授業の置き場にしない（記録だけ残して講師が入れ替わるため）。休みの机は最後の候補（同上）。
      const targetDesk = findManagedPlacementTargetDesk(nextDesks)

      if (!targetDesk) continue

      targetDesk.teacher = managedDesk.teacher
      targetDesk.manualTeacher = false
      targetDesk.teacherAssignmentSource = undefined
      targetDesk.teacherAssignmentSessionId = undefined
      targetDesk.teacherAssignmentTeacherId = managedDesk.teacherAssignmentTeacherId
      targetDesk.lesson = cloneDeskLesson(managedDesk.lesson)
    }

    // QR 講師の重複の 2 回目(配置ループで置かれた管理授業の講師も見る。上の定義を参照)。机が空いたら足場講師の置き直しをもう一度回す
    // (regression-reviewer L-1: 回さないと 2 回目の再マージで初めて足場が入り、1 回で不動点にならない)。
    if (dropQrTeachersSupersededByTemplate() > 0) {
      managedCell.desks.forEach((managedDesk, mi) => { if (!managedDesk.lesson) placeManagedTeacherOnlyDesk(managedDesk, mi) })
    }

    return {
      ...cell,
      isOpenDay: managedCell.isOpenDay,
      desks: nextDesks,
    }
  })
}

// 再マージ（mergeManagedWeek）がテンプレの授業・講師だけの机を置く空き机。授業・手置き・出欠記録のある机は使わない（従来どおり）。
// 講師が空の机を先に、講師の休み（teacherRest・§2-4）の机は最後に回す（机数が足りないときだけ使う＝テンプレの授業を落とさない。休みの記録は残る）。
// 休みの無い盤面（フラグ OFF の教室を含む）では従来の 2 段の探し方と同じ結果になる。
function findManagedPlacementTargetDesk(desks: DeskCell[]): DeskCell | undefined {
  const free = (desk: DeskCell) => !desk.lesson && !desk.manualTeacher && !hasRecordedStatusSlots(desk)
  return desks.find((desk) => free(desk) && !desk.teacher && !hasDeskTeacherRest(desk))
    ?? desks.find((desk) => free(desk) && !hasDeskTeacherRest(desk))
    ?? desks.find((desk) => free(desk))
}

export function clearTeacherAssignment(desk: DeskCell) {
  desk.teacher = ''
  desk.manualTeacher = false
  desk.teacherAssignmentSource = undefined
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = undefined
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// setManualTeacherAssignment（講師を手で置く書き込み）は deskTeacherAssignment.ts へ切り出した（確認リストの「準備する」と共有・中身は同じ）。

export function setScheduleRegistrationTeacherAssignment(desk: DeskCell, teacherName: string, sessionId: string, teacherId: string) {
  desk.teacher = teacherName
  desk.manualTeacher = true
  desk.teacherAssignmentSource = 'schedule-registration'
  desk.teacherAssignmentSessionId = sessionId
  desk.teacherAssignmentTeacherId = teacherId
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// 削除tombstone(手動で講師を削除した記録: teacher='' だが manualTeacher=true / source='deleted')かどうか。
// これは「室長が意図的に講師を消した」手動編集で、テンプレ再マージ(mergeManagedWeek)がテンプレ講師の
// 再付与を抑止するための唯一のキー。repack で消すと次の overlay で削除した講師が赤く復活する
// (回帰防止 2026-07-10 / dev-fix: 「消した講師が更新で戻る」本番不具合。落合/永山 が土曜3-4限に赤で復活)。
// ★意味の区別（regression-reviewer N-4・2026-09-29）: これは「**空き机としての** tombstone」＝授業の無い机を
//   詰め直し・講習の講師自動割当・QR 自己修復が「空き机」とみなさないための判定（授業のある机はそもそも空き机でないので !lesson を含む）。
//   テンプレ差分反映の isTemplateDiffTeacherTombstone（templateDiffApply.ts）は「**講師欄の**削除記録」＝生徒が居る机でも
//   講師欄を削除のまま保つ判定（講師空∧deleted・manualTeacher を問わない）で、目的が違う。正規の tombstone
//   （applyDeletedTeacherTombstone / handleDeleteTeacher が作る teacher=''∧manualTeacher=true∧source='deleted'）の授業の無い机では
//   両者は一致する（templateDiffApply.test.ts で固定）。一方で他方を書くと非正規形（講師名あり∧deleted 等）の机で挙動が変わるので統一しない。
export function isDeletedTeacherTombstone(desk: DeskCell) {
  return !desk.lesson && Boolean(desk.manualTeacher) && desk.teacherAssignmentSource === 'deleted'
}

// 兄弟監査(2026-08-07・INV-01): 出欠を記録済みの机は「講師だけの机」ではない。
// lesson が無くても statusSlots に実績が入っており、詰め直しで講師名だけ別の机へ動かすと
// 記録はその場に残って別講師の実績になる(盤面そのものが壊れる)。tombstone と同じ扱いで固定する。
// spec-template-behavior Q31（Issue #72・第 1 段 (C)）: lockedDeskIds＝そのコマの保留（2 行）の机。上段が空いた保留の机も
// 「埋まっている」とみなし、講師を抜かない・講師の入れ先にもしない（保留マップのキーは机 ID なので、講師が動くと
// 下段が別の講師の下へずれる）。省略時（フラグ OFF・保留の無いコマ）は従来どおり。
export function repackTeacherOnlyDesks(desks: DeskCell[], lockedDeskIds?: ReadonlySet<string>) {
  const isLockedDesk = (desk: DeskCell) => Boolean(lockedDeskIds?.has(desk.id))
  const teacherOnlyDesks = desks
    // tombstone(teacher='')は teacher.trim() が空なので元々ここには入らないが、意図を明示して除外する。
    .filter((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk) && desk.teacher.trim())
    .map((desk) => ({
      teacher: desk.teacher,
      manualTeacher: Boolean(desk.manualTeacher),
      teacherAssignmentSource: desk.teacherAssignmentSource,
      teacherAssignmentSessionId: desk.teacherAssignmentSessionId,
      teacherAssignmentTeacherId: desk.teacherAssignmentTeacherId,
      // 準備で置いた講師の印（§E-2-4-2）: 同じ机に詰め直したとき（動いていない）だけ残し、別の机へ動いたら落とす。
      sourceDeskId: desk.id,
      checklistPrepTeacher: desk.checklistPrepTeacher,
    }))

  const nextDesks = desks.map((desk) => {
    if (desk.lesson) return desk
    // 削除tombstone は詰め直しでクリアせず、その机にそのまま残す(手動編集の永続化)。
    if (isDeletedTeacherTombstone(desk)) return desk
    // 出欠記録のある机も同様に据え置く(講師を剥がすと記録だけが講師なしで残る)。
    if (hasRecordedStatusSlots(desk)) return desk
    // 保留（2 行）の机も据え置く(Q31)。
    if (isLockedDesk(desk)) return desk
    // 講師の休み（spec-template-conflict-v2 §2-4）の机も据え置く(削除記録と同じ守り方。詰めると休みのグレーが別の講師で隠れる／上書きした講師が動く)。
    if (hasDeskTeacherRest(desk)) return desk
    const cleared: DeskCell = {
      ...desk,
      teacher: '',
      manualTeacher: false,
      teacherAssignmentSource: undefined,
      teacherAssignmentSessionId: undefined,
      teacherAssignmentTeacherId: undefined,
    }
    delete cleared.checklistPrepTeacher
    return cleared
  })

  let teacherOnlyIndex = 0
  for (let deskIndex = 0; deskIndex < nextDesks.length; deskIndex += 1) {
    if (nextDesks[deskIndex]?.lesson) continue
    // 削除tombstone の机は上書きしない(講師名ゼロ詰めの入れ先にしない)。
    if (isDeletedTeacherTombstone(nextDesks[deskIndex])) continue
    // 出欠記録のある机も入れ先にしない(記録済みの実績が別講師のものになる)。
    if (hasRecordedStatusSlots(nextDesks[deskIndex])) continue
    // 保留（2 行）の机も入れ先にしない(Q31)。
    if (isLockedDesk(nextDesks[deskIndex])) continue
    // 講師の休みの机も入れ先にしない(§2-4)。
    if (hasDeskTeacherRest(nextDesks[deskIndex])) continue
    const teacherOnlyDesk = teacherOnlyDesks[teacherOnlyIndex]
    if (!teacherOnlyDesk) break
    nextDesks[deskIndex] = {
      ...nextDesks[deskIndex],
      teacher: teacherOnlyDesk.teacher,
      manualTeacher: teacherOnlyDesk.manualTeacher,
      teacherAssignmentSource: teacherOnlyDesk.teacherAssignmentSource,
      teacherAssignmentSessionId: teacherOnlyDesk.teacherAssignmentSessionId,
      teacherAssignmentTeacherId: teacherOnlyDesk.teacherAssignmentTeacherId,
      ...(teacherOnlyDesk.checklistPrepTeacher && teacherOnlyDesk.sourceDeskId === nextDesks[deskIndex].id ? { checklistPrepTeacher: true as const } : {}),
    }
    teacherOnlyIndex += 1
  }

  return nextDesks
}

function removeAutoAssignedTeacherFromSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  teacher: TeacherRow
  /** Q31: 保留（2 行）の机は詰め直しで動かさない。フラグ OFF は null。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  let clearedCellCount = 0
  let hasChanges = false

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey < params.session.startDate || cell.dateKey > params.session.endDate) continue

      let cellChanged = false
      for (const desk of cell.desks) {
        if (desk.teacherAssignmentSource !== 'schedule-registration') continue
        if (desk.teacherAssignmentSessionId !== params.session.id) continue
        if (desk.teacherAssignmentTeacherId !== params.teacher.id) continue
        clearTeacherAssignment(desk)
        clearedCellCount += 1
        cellChanged = true
      }

      if (cellChanged) {
        cell.desks = repackTeacherOnlyDesks(cell.desks, collectTemplatePendingDeskIdsInCell(params.templatePendingDesks, cell.id))
        hasChanges = true
      }
    }
  }

  return {
    nextWeeks,
    teacherName: getTeacherDisplayName(params.teacher),
    clearedCellCount,
    hasChanges,
  }
}

// --- 登録解除リクエスト(一過性 unassign コマンド)の消費判定 ---------------------------
// Issue #46 回帰防止: 「登録解除」は App 側の永続 state `studentScheduleRequest` に載る一過性
// コマンド。盤面は key={boardMountKey} で教室ロード/画面遷移のたびに再マウントされ、その際
// 重複ガード(processedStudentScheduleRequestIdRef)が null にリセットされる。App state を
// null 化しないと、古い unassign リクエストが再マウント後に「新規」として再処理され、
// 再登録・再割振で組み直した講習コマが黙って消える。
// 対策: (1) 処理可能なリクエストだけ 1 回処理する判定を純関数化し、
//       (2) 処理したら App 側の state を必ず消費済み(null)にする。
// この 2 つが揃って初めて「再マウントで再発火しない」が成立する。純関数化してユニットで固定。
export function shouldProcessStudentScheduleRequest(
  request: StudentScheduleRequest | null | undefined,
  processedRequestId: number | null,
): boolean {
  if (!request) return false
  return processedRequestId !== request.requestId
}

// --- 講師の自動配置/解除リクエスト(一過性コマンド)の消費判定 ------------------------------
// Issue #46 と同型(2026-07-09 修正)。teacherAutoAssignRequest(mode: assign/unassign)も App 側の
// 永続 state に載る一過性コマンドで、盤面は key={boardMountKey} で教室ロード/画面遷移のたびに再マウント
// され、重複ガード(processedTeacherAutoAssignRequestIdRef)が null にリセットされる。App state を
// null 化しないと、古い unassign(講師の登録解除)が再マウント後に「新規」として再処理され、盤面から
// 講師が削除操作なしに勝手に消える(緑が丘 8/4 講習で門田/角田が消える報告)。studentScheduleRequest と
// 同じ2点で守る:(1)未処理の1件だけ処理する判定を純関数化、(2)処理したら App 側 state を消費(null)。
export function shouldProcessTeacherAutoAssignRequest(
  request: TeacherAutoAssignRequest | null | undefined,
  processedRequestId: number | null,
): boolean {
  if (!request) return false
  return processedRequestId !== request.requestId
}

// App 側の teacherAutoAssignRequest を「消費済み」にする。処理した requestId と現在の state の
// requestId が一致するときだけ null 化する(処理〜クリアの間に来たより新しいリクエストは消さない)。
export function consumeTeacherAutoAssignRequest(
  current: TeacherAutoAssignRequest | null,
  processedRequestId: number,
): TeacherAutoAssignRequest | null {
  if (current && current.requestId === processedRequestId) return null
  return current
}

// App 側の studentScheduleRequest を「消費済み」にする。処理した requestId と現在の state の
// requestId が一致するときだけ null 化する(処理〜クリアの間に新しいリクエストが来ていたら
// それは消さない = より新しい一過性コマンドを取りこぼさない)。
export function consumeStudentScheduleRequest(
  current: StudentScheduleRequest | null,
  processedRequestId: number,
): StudentScheduleRequest | null {
  if (current && current.requestId === processedRequestId) return null
  return current
}

// 日程表(別タブ)からの一過性リクエストは App 側で**順番待ちの列**に積む(確認リスト qs-2・2026-11-03)。
// 〜v1.5.679 は 1 枠の state で、盤面が開いていない間(特別講習データ画面など)に「登録解除」(unassign)を押したあと
// 日程表でコマを動かす(move)と、後の move が unassign を上書きして消し、講習コマが盤面に残ったままになった
// (開発用教室で実測: 10/23 の講習が登録解除後も残り、その後の移動だけが処理された)。
// 盤面は列の先頭だけを見て、処理したら requestId 一致の 1 件だけを列から外す(Issue #46 の消費規律はそのまま)。
/**
 * 登録解除(unassign)の講習・生徒が見つからないときの扱い(regression-reviewer 指摘 2026-11-03)。
 * 両方あれば 'process'。教室のデータを読み終える前は 'wait'(到着前の取りこぼし防止・従来どおり)。
 * 読み終えても見つからなければ 'discard'(列の先頭に残り続けて後ろの依頼を止めない)。
 */
export function resolveUnassignRequestMissingAction(input: { hasSession: boolean; hasStudent: boolean; isDataLoaded: boolean }): 'process' | 'wait' | 'discard' {
  if (input.hasSession && input.hasStudent) return 'process'
  return input.isDataLoaded ? 'discard' : 'wait'
}

// 講師の自動配置/解除(teacherAutoAssignRequest)も同じ列で持つ(兄弟監査 2026-11-03: 盤面が開いていない間に講師の登録解除 → 別の講師の登録が
// 届くと、1 枠では後の assign が unassign を上書きし、解除した講師が盤面に残る同じ形だった)。
export function enqueueStudentScheduleRequest<T extends { requestId: number }>(queue: readonly T[], request: T): T[] {
  return [...queue, request]
}

export function consumeStudentScheduleRequestQueue<T extends { requestId: number }>(queue: T[], processedRequestId: number): T[] {
  if (!queue.some((request) => request.requestId === processedRequestId)) return queue
  return queue.filter((request) => request.requestId !== processedRequestId)
}

// テスト用に export(挙動変更なし・オーナー確定 2026-07-06 の現状仕様固定のため)。
// この関数の挙動は「登録解除で special の配置だけ外し、makeup は残す」等の確定仕様。
// ScheduleBoardScreen.test.ts の回帰テストが本体ロジックを固定している。export を外さない。
export function removeStudentAssignmentsFromSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  student: StudentRow
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  restoreSessionStock?: boolean
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  const clearedSessionAdjustments = clearLectureStockAdjustmentsForStudentSession({
    countMap: params.manualLectureStockCounts,
    originMap: params.manualLectureStockOrigins,
    fallbackStudents: params.fallbackLectureStockStudents,
    studentKey: params.student.id,
    sessionId: params.session.id,
  })
  let nextManualLectureStockCounts = { ...clearedSessionAdjustments.nextCountMap }
  let nextManualLectureStockOrigins = cloneManualLectureStockOrigins(clearedSessionAdjustments.nextOriginMap)
  let nextFallbackLectureStockStudents = { ...clearedSessionAdjustments.nextFallbackStudents }
  const normalizeStudentNameKey = (value: string) => value.replace(/\s+/g, '')
  const registeredStudentName = params.student.name
  const displayStudentName = getStudentDisplayName(params.student)
  const registeredStudentNameKey = normalizeStudentNameKey(registeredStudentName)
  const displayStudentNameKey = normalizeStudentNameKey(displayStudentName)
  let clearedCellCount = 0
  let hasChanges = false

  for (const week of nextWeeks) {
    for (const cell of week) {
      for (const desk of cell.desks) {
        const lesson = desk.lesson
        if (lesson) {
          lesson.studentSlots.forEach((studentEntry, studentIndex) => {
          if (!studentEntry) return
          if (studentEntry.lessonType !== 'special') return
          const entryStudentNameKey = normalizeStudentNameKey(studentEntry.name)
          const matchesStudent = studentEntry.managedStudentId === params.student.id
            || entryStudentNameKey === registeredStudentNameKey
            || entryStudentNameKey === displayStudentNameKey
          if (!matchesStudent) return
          if (studentEntry.specialSessionId) {
            if (studentEntry.specialSessionId !== params.session.id) return
          } else if (
            studentEntry.specialStockSource !== 'session'
            || cell.dateKey < params.session.startDate
            || cell.dateKey > params.session.endDate
          ) {
            return
          }

          if (params.restoreSessionStock && studentEntry.specialStockSource === 'session') {
            const lectureStockKey = buildLectureStockKey(params.student.id, studentEntry.subject, params.session.id)
            nextManualLectureStockCounts = appendLectureStockCount(nextManualLectureStockCounts, lectureStockKey, 1)
            nextManualLectureStockOrigins = appendManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey, {
              displayName: getStudentDisplayName(params.student),
              sessionId: params.session.id,
              originDateKey: studentEntry.makeupSourceDate ?? cell.dateKey,
              originSlotNumber: parseOriginSlotNumber(studentEntry.makeupSourceLabel) ?? cell.slotNumber,
            })
            nextFallbackLectureStockStudents = {
              ...nextFallbackLectureStockStudents,
              [lectureStockKey]: {
                displayName: getStudentDisplayName(params.student),
                subject: studentEntry.subject,
              },
            }
          }

          removeStudentFromDeskLesson(desk, studentIndex)
          clearedCellCount += 1
          hasChanges = true
        })
        }

        if (desk.statusSlots) {
          desk.statusSlots.forEach((statusEntry, statusIndex) => {
            if (!statusEntry) return
            if (statusEntry.lessonType !== 'special') return
            const statusNameKey = normalizeStudentNameKey(statusEntry.name)
            const matchesStudent = statusEntry.managedStudentId === params.student.id
              || statusNameKey === registeredStudentNameKey
              || statusNameKey === displayStudentNameKey
            if (!matchesStudent) return
            if (statusEntry.specialSessionId) {
              if (statusEntry.specialSessionId !== params.session.id) return
            } else if (
              statusEntry.specialStockSource !== 'session'
              || cell.dateKey < params.session.startDate
              || cell.dateKey > params.session.endDate
            ) {
              return
            }
            setDeskStudentStatus(desk, statusIndex, null)
            clearedCellCount += 1
            hasChanges = true
          })
        }
      }
    }
  }

  return {
    nextWeeks,
    nextManualLectureStockCounts,
    nextManualLectureStockOrigins,
    nextFallbackLectureStockStudents,
    studentName: getStudentDisplayName(params.student),
    clearedCellCount,
    hasChanges,
  }
}

// 「未提出(countSubmitted=false)になった生徒の講習配置を盤面から自動除去する」effect の判定を純関数化。
// ★消してはならないガード(回帰防止 2026-07-06・講習自動割振の巻き戻し不具合):
//   - 除去対象は「前回は提出済み(基準集合=previousSubmittedKeys に居た)が、今回未提出になった
//     ＝登録解除された生徒」だけにする。提出→未提出の実遷移のみを外す(spec の本来の意図)。
//   - previousSubmittedKeys === null は「初回評価/再マウント直後で基準未取り込み」を意味し、
//     このときは除去を一切行わず、現在の提出済み集合を基準として返すだけにする。
//   なぜ「提出済み集合」を基準にするか(2026-07-06 厳密化):
//     旧実装は「前回の未提出集合に居なかった生徒」を除去対象にしていたため、トークン自動発行
//     (ensureSubmissionTokens は未提出エントリ countSubmitted:false をセッション途中に新規追加する)で
//     『初めから未提出』の生徒が現れると『新たに未提出』と誤判定し、removeStudentAssignmentsFromSpecialSession
//     が(氏名一致など経由で)配置を巻き戻す危険があった。基準を提出済み集合に切り替えると、一度も
//     提出済みでなかった生徒は決して除去対象にならず、誤除去を原理的に排除できる。
//   なぜ空 Set 初期化ではなく null 番兵か: 生徒は未提出でも fallback/manual ストックから講習を
//     自動割振できる。教室ロード直後の初回評価で既存配置を消さないよう、基準取り込み前(null)は除去しない。
export function resolveNewlyUnsubmittedSessionStudents(params: {
  specialSessions: SpecialSessionRow[]
  students: StudentRow[]
  previousSubmittedKeys: Set<string> | null
}): {
  newlyUnsubmitted: Array<{ session: SpecialSessionRow; student: StudentRow }>
  // 呼び出し側の ref に格納する次回基準(=今回の提出済み集合)。null のまま返すこともある(＝基準をまだ進めない)。
  nextBasisKeys: Set<string> | null
} {
  const { specialSessions, students, previousSubmittedKeys } = params

  // specialSessions 未ロード(空)の間は基準を進めない(除去もしない)。教室ロードは非同期で、盤面マウント
  // 直後に空→充填と遷移しうる。ここで空を基準に取り込むと、次に充填された時点で誤判定しうる。
  // 基準(previousSubmittedKeys)は据え置きで返す(null は null のまま=まだ未取り込み)。
  if (specialSessions.length === 0) {
    return { newlyUnsubmitted: [], nextBasisKeys: previousSubmittedKeys }
  }

  const currentSubmittedKeys = new Set<string>()
  const pendingUnsubmittedSessionStudents: Array<{ session: SpecialSessionRow; student: StudentRow }> = []
  for (const session of specialSessions) {
    for (const [studentId, input] of Object.entries(session.studentInputs)) {
      if (input.countSubmitted) {
        currentSubmittedKeys.add(`${session.id}__${studentId}`)
        continue
      }
      const student = students.find((entry) => entry.id === studentId) ?? null
      if (student) pendingUnsubmittedSessionStudents.push({ session, student })
    }
  }

  // 基準未取り込み(初回/再マウント)は除去しない。除去対象は「前回は提出済みだった生徒だけ」。
  const newlyUnsubmitted = previousSubmittedKeys === null
    ? []
    : pendingUnsubmittedSessionStudents.filter(
        ({ session, student }) => previousSubmittedKeys.has(`${session.id}__${student.id}`),
      )

  return { newlyUnsubmitted, nextBasisKeys: currentSubmittedKeys }
}

// 日程表コマ組み(別タブD&D)が一度の移動で自動拡張してよい週数の上限。
// 上限を設けない場合、盤面 weeks が際限なく肥大化し(cloneWeeks の全週クローン+Undo履歴×最大10で
// さらに増幅)、後続の全操作が重くなる(2026-07-09 メモリ肥大化の根本原因・オーナー確定で導入)。
// 盤面自体の通常の週送り(switchWeek/jumpToWeekByDate)には適用しない(スコープ限定)。
export const SCHEDULE_VIEW_MOVE_MAX_EXTENSION_WEEKS = 8

// weeks(現在ロード済みの週)から見て、startDate〜endDate が片側どれだけはみ出すかを日数で判定し、
// 上限(週数×7日)を超えていれば不成立の理由を返す。weeks が空(未ロード)なら制限しない(既存動作維持)。
export function checkScheduleViewMoveRangeWithinCap(
  weeks: SlotCell[][],
  startDate: string,
  endDate: string,
  maxExtensionWeeks: number = SCHEDULE_VIEW_MOVE_MAX_EXTENSION_WEEKS,
): { ok: true } | { ok: false; reason: string } {
  const firstLoadedDate = weeks[0]?.[0]?.dateKey
  const lastLoadedDate = weeks[weeks.length - 1]?.[6]?.dateKey
  if (!firstLoadedDate || !lastLoadedDate) return { ok: true }

  const maxDays = maxExtensionWeeks * 7
  const daysBefore = startDate < firstLoadedDate
    ? Math.round((parseDateKey(firstLoadedDate).getTime() - parseDateKey(startDate).getTime()) / 86400000)
    : 0
  const daysAfter = endDate > lastLoadedDate
    ? Math.round((parseDateKey(endDate).getTime() - parseDateKey(lastLoadedDate).getTime()) / 86400000)
    : 0

  if (daysBefore > maxDays || daysAfter > maxDays) {
    return {
      ok: false,
      reason: `表示中の週から離れすぎているため移動できません（約${maxExtensionWeeks}週間まで）。表示週を近づけてからお試しください。`,
    }
  }
  return { ok: true }
}

export function ensureWeeksCoverDateRange(params: {
  weeks: SlotCell[][]
  startDate: string
  endDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  let weekIndexOffset = 0

  // 前方(過去方向)への拡張分を一時配列に貯め、最後に一度だけ結合する(毎回配列全体をコピーするO(n^2)を回避)。
  const prependedWeeks: SlotCell[][] = []
  let firstDateKey = nextWeeks[0]?.[0]?.dateKey ?? params.startDate
  while (firstDateKey > params.startDate) {
    const firstWeekStart = getWeekStart(parseDateKey(firstDateKey))
    const previousWeekStart = shiftDate(firstWeekStart, -7)
    const newWeek = createBoardWeek(previousWeekStart, {
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
    })
    prependedWeeks.unshift(newWeek)
    firstDateKey = newWeek[0]?.dateKey ?? firstDateKey
    weekIndexOffset += 1
  }

  // 後方(未来方向)への拡張分も同様に一時配列へ貯める。
  const appendedWeeks: SlotCell[][] = []
  let lastDateKey = nextWeeks[nextWeeks.length - 1]?.[6]?.dateKey ?? params.endDate
  while (lastDateKey < params.endDate) {
    const baseLastWeek = appendedWeeks.length > 0 ? appendedWeeks[appendedWeeks.length - 1] : nextWeeks[nextWeeks.length - 1]
    const lastWeekStart = getWeekStart(parseDateKey(baseLastWeek?.[0]?.dateKey ?? params.endDate))
    const nextWeekStart = shiftDate(lastWeekStart, 7)
    const newWeek = createBoardWeek(nextWeekStart, {
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
    })
    appendedWeeks.push(newWeek)
    lastDateKey = newWeek[6]?.dateKey ?? lastDateKey
  }

  const finalWeeks = [...prependedWeeks, ...nextWeeks, ...appendedWeeks]

  return {
    weeks: finalWeeks,
    weekIndexOffset,
  }
}

function autoAssignTeacherToSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  teacher: TeacherRow
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  /**
   * spec-template-behavior Q31（Issue #72・第 1 段 (C)）: 保留（2 行）の机は「埋まっている」とみなし、空き机に数えない・
   * 講師を置かない・詰め直しで動かさない。フラグ templateDiffApply が OFF の教室は null（＝従来どおり）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
}) {
  const teacherName = getTeacherDisplayName(params.teacher)
  // 実効不可(unavailableSlots − reopenedSlots)。「出席可能に変更」済みコマは自動配置の対象に含める(2026-07-18)。
  const unavailableSlots = new Set(resolveEffectiveUnavailableSlots(params.session.teacherInputs[params.teacher.id]))
  const coveredWeeks = ensureWeeksCoverDateRange({
    weeks: params.weeks,
    startDate: params.session.startDate,
    endDate: params.session.endDate,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
  const nextWeeks = coveredWeeks.weeks
  let assignedCellCount = 0
  let skippedFullCellCount = 0
  let hasChanges = coveredWeeks.weekIndexOffset > 0 || coveredWeeks.weeks.length !== params.weeks.length

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey < params.session.startDate || cell.dateKey > params.session.endDate) continue
      if (!cell.isOpenDay) continue
      if (resolveTeacherRosterStatus(params.teacher, cell.dateKey) !== '在籍') continue

      const slotKey = `${cell.dateKey}_${cell.slotNumber}`
      if (unavailableSlots.has(slotKey)) continue

      const lockedDeskIds = collectTemplatePendingDeskIdsInCell(params.templatePendingDesks, cell.id)
      const isLockedDesk = (desk: DeskCell) => Boolean(lockedDeskIds?.has(desk.id))
      // Q41-5: 保留の下段に居る手置き講師も「そのコマに居る」と数える（数えないと保留中に別の机へ置き直し、解決後に同じ講師が 2 机になる）。
      const alreadyAssigned = cell.desks.some((desk) => desk.teacher === teacherName) || collectTemplatePendingLowerTeacherNames(params.templatePendingDesks, cell.id).includes(teacherName)
      // 講師の休み（spec-template-conflict-v2 §2-4・フラグ ON の教室だけ記録がある）: 室長がこのコマでこの講師を休みにしたなら置かない。
      if (!alreadyAssigned && isTeacherRestedInCell(cell, { teacher: teacherName, teacherAssignmentTeacherId: params.teacher.id })) continue
      if (alreadyAssigned) {
        const repackedDesks = repackTeacherOnlyDesks(cell.desks, lockedDeskIds)
        const repackedChanged = repackedDesks.some((desk, deskIndex) => (
          desk.teacher !== cell.desks[deskIndex]?.teacher || desk.manualTeacher !== Boolean(cell.desks[deskIndex]?.manualTeacher)
        ))
        if (repackedChanged) {
          cell.desks = repackedDesks
          hasChanges = true
        }
        continue
      }

      // 講師の居ない行の机の埋め草「講師未割当」だけの机は講師だけの机に数えない(空き机・2026-11-07・utils/deskTeacherLabel.ts)。
      // 数えると空き机のあるコマを満席と見なし、提出済みの講師が置かれなかった。
      const teacherOnlyDesks = cell.desks.filter((desk) => !desk.lesson && !isLockedDesk(desk) && hasRealDeskTeacher(desk.teacher))
      // 削除tombstone(teacher='' だが source='deleted'=室長が意図的に消した机)は「空き机」ではない。
      // 空き机としてカウント/配置先に選ぶと、講習の自動割当が tombstone を上書きして削除記録を壊し、
      // 次の再マージで削除した講師が赤く復活する(回帰防止 2026-07-10。repack だけでなくこの経路も塞ぐ)。
      // 出欠記録のある机も「空き机」ではない(講習の自動割当が講師を上書きすると実績の帰属が変わる)。
      // 保留（2 行）の机（上段が空いていても）も「空き机」ではない(Q31)。
      // 講師の休みの机（§2-4）も「空き机」ではない(休みの記録の机に別の講師を自動で置かない。手で置くのは室長)。
      const emptyDeskCount = cell.desks.filter((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk)).length
      if (teacherOnlyDesks.length >= emptyDeskCount) {
        skippedFullCellCount += 1
        continue
      }

      const nextDesks = cell.desks.map((desk) => ({ ...desk }))
      const candidateDesk = nextDesks.find((desk) => !desk.lesson && !desk.teacher.trim() && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
        // 埋め草だけの机は本物の講師だけの机より先に使う(本物の講師を上書きしない・2026-11-07)。
        ?? nextDesks.find((desk) => !desk.lesson && !hasRealDeskTeacher(desk.teacher) && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
        ?? nextDesks.find((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
      if (!candidateDesk) {
        skippedFullCellCount += 1
        continue
      }

      setScheduleRegistrationTeacherAssignment(candidateDesk, teacherName, params.session.id, params.teacher.id)
      cell.desks = repackTeacherOnlyDesks(nextDesks, lockedDeskIds)
      assignedCellCount += 1
      hasChanges = true
    }
  }

  return {
    nextWeeks,
    weekIndexOffset: coveredWeeks.weekIndexOffset,
    teacherName,
    assignedCellCount,
    skippedFullCellCount,
    hasChanges,
  }
}

// QR一括提出/手動登録の自動配置を、items 全件ぶん weeks に畳み込んで適用する純関数。
// ⚠️ 回帰防止(2026-06-30): 複数講師が同一バッチで届いても全員が出席可能コマへ配置されるよう、
// items を順に処理し workingWeeks を引き継ぐ(最後の1人だけにしない)。挙動・メッセージは
// 従来の単一リクエスト処理と1:1(items が1件なら従来と完全に同じ結果)。
export function applyTeacherAutoAssignRequest(params: {
  weeks: SlotCell[][]
  items: TeacherAutoAssignItem[]
  specialSessions: SpecialSessionRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  /** Q31: 保留（2 行）の机を空き机に数えない・詰め直しで動かさない。フラグ OFF は null。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): { nextWeeks: SlotCell[][]; weekIndexOffset: number; hasChanges: boolean; messages: string[] } {
  let workingWeeks = params.weeks
  let weekIndexOffset = 0
  let hasChanges = false
  const messages: string[] = []

  for (const item of params.items) {
    const session = params.specialSessions.find((entry) => entry.id === item.sessionId)
    const teacher = params.teachers.find((entry) => entry.id === item.teacherId)
    if (!session || !teacher) continue

    if (item.mode === 'unassign') {
      const result = removeAutoAssignedTeacherFromSpecialSession({ weeks: workingWeeks, session, teacher, templatePendingDesks: params.templatePendingDesks })
      if (!result.hasChanges) {
        messages.push(`${session.label} で ${result.teacherName} の日程表登録由来は見つかりませんでした。`)
        continue
      }
      workingWeeks = result.nextWeeks
      hasChanges = true
      messages.push(`${session.label} で ${result.teacherName} の日程表登録由来を ${result.clearedCellCount} コマ解除しました。`)
      continue
    }

    const result = autoAssignTeacherToSpecialSession({
      weeks: workingWeeks,
      session,
      teacher,
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
      templatePendingDesks: params.templatePendingDesks,
    })
    if (!result.hasChanges) {
      messages.push(`${session.label} で ${result.teacherName} の自動登録対象はありませんでした。`)
      continue
    }
    workingWeeks = result.nextWeeks
    weekIndexOffset += result.weekIndexOffset
    hasChanges = true
    messages.push(
      `${session.label} で ${result.teacherName} を ${result.assignedCellCount} コマ自動登録しました。`
      + (result.skippedFullCellCount > 0 ? ` ${result.skippedFullCellCount} コマは空き机がないためスキップしました。` : ''),
    )
  }

  return { nextWeeks: workingWeeks, weekIndexOffset, hasChanges, messages }
}

// 起動(マウント)時の自己修復: 「提出済み(countSubmitted=true)なのに盤面の出席可能コマに居ない講師」を
// 検出して自動配置し直す。
// ⚠️ 回帰防止(2026-06-30): countSubmitted と盤面配置は保存タイミングが非対称
// (countSubmitted=specialSessions は workspace 自動同期で永続化 / 盤面 weeks は手動保存のみ)。
// このため取り込み時に配置できても手動保存前にリロードすると配置だけ揮発し、以後は取り込みの
// countSubmitted ガード(App.tsx onSubmitted)でスキップされ二度と自動配置されず「提出したのに
// 出席可能コマに名前が出ない」状態でスタックした。countSubmitted=true は「盤面に居るべき」を意味する
// ので、未配置の講師だけを起動毎に冪等に配置し直す(リロードでも自己修復)。
// 既に一部でも schedule-registration で配置済みの講師は触らない(室長の手動調整・部分削除を尊重)。
// この講習の登録机を室長が削除した tombstone(講習ID付き)がある講師も触らない(2026-09-14)。
// 全コマから外したい場合は登録解除(countSubmitted=false)で対応する設計と整合する。
export function reconcileSubmittedTeacherPlacements(params: {
  weeks: SlotCell[][]
  specialSessions: SpecialSessionRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  /**
   * spec-template-behavior Q31（Issue #72・第 1 段 (C)）: 保留（2 行）の机。Q21-9 の例外で保留の机に残した QR 講師は
   * 机の講師（schedule-registration＋講習 ID）のままなので下の placedTeacherIds に数えられ「配置済み」になる。
   * 未配置の講師を置き直すときも保留の机は空き机に数えない。フラグ OFF は null（＝従来どおり）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): { nextWeeks: SlotCell[][]; weekIndexOffset: number; hasChanges: boolean; placedCount: number } {
  let workingWeeks = params.weeks
  let weekIndexOffset = 0
  let hasChanges = false
  let placedCount = 0

  for (const session of params.specialSessions) {
    // この講習の登録として既に schedule-registration で配置済みの講師ID(=盤面に居る講師)を集める。
    // ★盤面**全体**を見る(講習期間で絞らない・オーナー確定 2026-08-02)。
    //   「丸ごと振替」などでユーザーが講師の机を**講習期間外の日へ意図的に移した**場合、期間内だけを見ると
    //   「未配置」と誤判定して起動毎に期間内へ自動で置き直し、移動が巻き戻る(＝手動編集の巻き戻し・INV-02 違反。
    //   移動先にも残るため同じ講師が2か所に見える)。この関数が直したい不具合は「配置が揮発してどこにも居ない」
    //   ケースなので、盤面のどこかに居るなら再配置しないのが正しい(揮発ケースの復旧は従来どおり効く)。
    const placedTeacherIds = new Set<string>()
    // ★室長がこの講習の登録机を削除した tombstone を「配置済み(=室長が手動で外した)」として数える
    //   (回帰防止 2026-09-14・INV-02 / 案A)。数えないと、その講習での最後の登録机を消した講師が
    //   「提出済みなのに未配置」と誤判定され、盤面の再マウント(画面切替・リロード)毎に同コマの別の空き机へ
    //   置き直されていた(開発用教室 9/22 1・2限の能勢: 消すたびに tombstone が増え別机に再出)。
    //   判定は tombstone の講習ID一致に限定する(applyUserDeletedTeacherTombstone が登録机の削除時だけ残す)。
    //   講習IDの無い tombstone(通常授業の机の削除・丸ごと振替・旧データ)は数えない。講師名や期間だけで数えると、
    //   期間内に同講師の通常授業机を消しただけで「揮発した提出配置の自己修復」まで止まり、提出したのに出ない状態に戻る。
    const deletedTeacherKeysInSession = new Set<string>()
    // ★テンプレの同じ講師に寄せて外した QR 机の記録(scheduleRegistrationSupersededByTemplate・2026-10-15・Q21-9 例外 1 の絞り込み)も
    //   「配置済み」に数える。数えないと、その講習の QR 机が全部テンプレに寄せられた講師を「提出済みなのに未配置」と誤判定し、
    //   手で講師を替えた(manual-replaced)コマへ別の空き机で置き直す(2026-08-02 の手動編集の巻き戻しと同型・INV-02)。
    //   講師が居るコマには置かない(alreadyAssigned)ので寄せたコマ自体は二重化しないが、他のコマが対象になる。
    //   ★数えるのは**そのコマに同じ講師がまだ居る間だけ**(regression-reviewer M-2): 後でテンプレからその講師が消えると記録だけが残り、
    //   出勤予定として使う QR が戻らないまま講師がそのコマから消える。居なくなった記録は無視し、従来どおり自己修復が置き直す。
    const supersededTeacherKeysInSession = new Set<string>()
    for (const week of workingWeeks) {
      for (const cell of week) {
        for (const desk of cell.desks) {
          if (desk.teacherAssignmentSource === 'schedule-registration'
            && desk.teacherAssignmentSessionId === session.id
            && desk.teacherAssignmentTeacherId) {
            placedTeacherIds.add(desk.teacherAssignmentTeacherId)
          }
          const supersession = desk.scheduleRegistrationSupersededByTemplate
          if (supersession?.sessionId === session.id && supersession.teacherId) {
            const teacherRow = params.teachers.find((entry) => [entry.id, getTeacherDisplayName(entry), entry.name.trim()].includes(supersession.teacherId))
            const keys = new Set([supersession.teacherId, ...(teacherRow ? [teacherRow.id, getTeacherDisplayName(teacherRow), teacherRow.name.trim()] : [])])
            const stillPresent = cell.desks.some((other) => other.teacher.trim() !== '' && (keys.has(other.teacher.trim()) || (other.teacherAssignmentTeacherId ? keys.has(other.teacherAssignmentTeacherId) : false)))
            if (stillPresent) supersededTeacherKeysInSession.add(supersession.teacherId)
          }
          if (isDeletedTeacherTombstone(desk)
            && desk.teacherAssignmentSessionId === session.id
            && desk.teacherAssignmentTeacherId) {
            deletedTeacherKeysInSession.add(desk.teacherAssignmentTeacherId.trim())
          }
          // 講師の休み（spec-template-conflict-v2 §2-4）: この講習の登録机の講師を室長が休みにした記録も「配置済み(=室長が外した)」に数える
          // (削除記録と同じ理由・数えないと再マウント毎に同じ講師を別の空き机へ置き直す)。講習 ID の無い休み(通常授業の机)は数えない。
          if (desk.teacherRest?.sessionId === session.id && desk.teacherRest.teacherId) {
            deletedTeacherKeysInSession.add(desk.teacherRest.teacherId.trim())
          }
        }
      }
    }
    // 第 2 版（spec-template-conflict-v2 §9-13・§2-3）: QR の講師は手入力なので、テンプレ反映でテンプレの別の講師と重なると保留の下段の講師欄（2 行）へ移る。
    // 下段の QR 講師もこの講習の「配置済み」に数える（数えないと自己修復が同じ講師を別の空き机へ置き直し、同じ講師が 2 か所に出る＝INV-01）。
    // 保留マップは機能フラグ templateDiffApply の教室だけ渡る（OFF は従来どおり）。
    for (const pending of Object.values(params.templatePendingDesks ?? {})) {
      const lowerTeacher = pending.lower.teacher
      if (lowerTeacher?.teacherAssignmentSource === 'schedule-registration' && lowerTeacher.teacherAssignmentSessionId === session.id && lowerTeacher.teacherAssignmentTeacherId) {
        placedTeacherIds.add(lowerTeacher.teacherAssignmentTeacherId)
      }
    }

    for (const [teacherId, input] of Object.entries(session.teacherInputs)) {
      if (!input?.countSubmitted) continue
      if (placedTeacherIds.has(teacherId)) continue
      const teacher = params.teachers.find((entry) => entry.id === teacherId)
      if (!teacher) continue
      if ([teacher.id, getTeacherDisplayName(teacher), teacher.name.trim()].some((key) => key && deletedTeacherKeysInSession.has(key))) continue
      if ([teacher.id, getTeacherDisplayName(teacher), teacher.name.trim()].some((key) => key && supersededTeacherKeysInSession.has(key))) continue

      const result = autoAssignTeacherToSpecialSession({
        weeks: workingWeeks,
        session,
        teacher,
        classroomSettings: params.classroomSettings,
        teachers: params.teachers,
        students: params.students,
        regularLessons: params.regularLessons,
        templatePendingDesks: params.templatePendingDesks,
      })
      if (result.hasChanges) {
        workingWeeks = result.nextWeeks
        weekIndexOffset += result.weekIndexOffset
        hasChanges = true
      }
      if (result.assignedCellCount > 0) placedCount += 1
    }
  }

  return { nextWeeks: workingWeeks, weekIndexOffset, hasChanges, placedCount }
}

// 生徒移動で新規に作るレッスン(移動先が空き机のとき)。executeMoveStudent のローカル cloneLesson と同一仕様。
function buildMovedLesson(lesson: DeskLesson, student: StudentEntry): DeskLesson {
  return {
    id: `moved_${student.id}_${Date.now().toString(36)}`,
    warning: lesson.warning,
    note: lesson.note === '管理データ反映' ? undefined : lesson.note,
    studentSlots: [student, null],
  }
}

export type ComputeStudentMoveResult =
  // 検証で弾いた(選択は維持): メモ/出席済み/同コマ重複
  | { status: 'blocked'; message: string }
  // 取りやめ(選択は解除): 生徒未発見/同一位置/移動先机なし
  | { status: 'cancelled'; message: string }
  // 移動成立: commitWeeks 用の weeks と抑止リストを返す。
  // displacedStatusEntries = この移動が上書きで消した出欠記録(moved マーカー書き込み時の前記録・Issue #57)。
  // 呼び出し側は materializeDisplacedStatusEntryIntoLedgers で台帳確定してから commit すること(INV-06)。
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][]; nextSuppressedRegularLessonOccurrences: string[]; displacedStatusEntries: StudentStatusEntry[] }

// 生徒移動の純粋ロジック(weeks 変換・status 遷移・通常授業抑止・メッセージ生成)。
// React 状態に触れず、結果だけを返す。副作用(commitWeeks/setStatusMessage/setSelectedStudentId)は呼び出し側。
// ※ executeMoveStudent から挙動不変で抽出(テスト容易化)。回帰防止のため分岐・順序は元と1:1。
export function computeStudentMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cells: SlotCell[]
  movingStudentId: string
  cellId: string
  deskIndex: number
  studentIndex: number
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
  /**
   * 第 2 版（spec-template-conflict-v2 §1-1 #2・機能フラグ templateDiffApply の教室だけ true）: テンプレ由来の授業を同じ日の中で動かすときは
   * 移動の抑止キーを積まない（再マージは写しの元の時限にテンプレの同じ授業を置き直さない＝collectSameDayMoveSourcesByDate。次のテンプレ反映でテンプレの位置へ戻る）。
   */
  templateOriginRules?: boolean
  /**
   * 移動元として選んだ席（メニューの「移動」・長押し D&D・日程表 D&D）。テンプレの授業の id は時限を含まない（生徒ID_日付_科目）ので、
   * 同じ日に同じ科目を 2 コマ持つ生徒は id が重なる。席で移動元を決めないと後ろの時限を選んでも前の時限が動く（2026-11-07・INV-02 / INV-11）。
   * 省略・古い席（席の生徒が別の id）は従来どおり id で最初に見つかった授業（findStudentMoveSource）。
   */
  sourceSeat?: StudentMoveSourceSeat | null
}): ComputeStudentMoveResult {
  const {
    weeks, weekIndex, cells, movingStudentId, cellId, deskIndex, studentIndex,
    suppressedRegularLessonOccurrences, managedStudentByAnyName, resolveBoardStudentDisplayName,
  } = params

  const targetCellBeforeMove = cells.find((cell) => cell.id === cellId)
  const targetDeskBeforeMove = targetCellBeforeMove?.desks[deskIndex]
  const targetLessonBeforeMove = targetDeskBeforeMove?.lesson
  const targetStudentBeforeMove = targetLessonBeforeMove?.studentSlots[studentIndex] ?? null

  if (targetDeskBeforeMove && hasMemoInStudentSlot(targetDeskBeforeMove, studentIndex) && !targetStudentBeforeMove) {
    return { status: 'blocked', message: 'クリックした移動先にはメモがあります。メモを削除してから配置してください。' }
  }

  const targetStatusBeforeMove = targetDeskBeforeMove?.statusSlots?.[studentIndex] ?? null
  // 出席席は studentSlots が空(名前は statusSlots に退避)なので、studentSlots 依存だと素通りしていた(2026-07-09 修正)。
  // attended は配置も入れ替えも不可(欠席/振無休/移動済みは空席として配置可なのでブロックしない)。
  if (targetStatusBeforeMove?.status === 'attended') {
    return { status: 'blocked', message: '出席済みの生徒がいる席には配置・入れ替えできません。出席を解除してから操作してください。' }
  }

  let movedStudent: StudentEntry | null = null
  let sourceLessonSnapshot: DeskLesson | null = null
  let sourceCellId = ''
  let sourceDeskId = ''
  let sourceSlotIndex = -1
  let sourceDateKey = ''
  let sourceSlotNumber = 0

  const nextWeeks = cloneWeeks(weeks)
  const nextCells = nextWeeks[weekIndex]

  // 移動元は選んだ席で決める（同じ id の授業が 2 つあると id だけでは前の時限を取る・findStudentMoveSource）。
  // 席が無い・古いときは従来どおり全週を先頭から走査して最初に id が一致した授業。
  const sourceHit = findStudentMoveSource(nextWeeks.flat(), movingStudentId, params.sourceSeat)
  if (sourceHit && sourceHit.desk.lesson) {
    const { cell, desk, studentIndex: currentIndex } = sourceHit
    const sourceLesson = desk.lesson!
    movedStudent = sourceLesson.studentSlots[currentIndex]
    sourceLessonSnapshot = {
      ...sourceLesson,
      studentSlots: sourceLesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
    }
    sourceCellId = cell.id
    sourceDeskId = desk.id
    sourceSlotIndex = currentIndex
    sourceDateKey = cell.dateKey
    sourceSlotNumber = cell.slotNumber
    sourceLesson.studentSlots[currentIndex] = null
    if (!sourceLesson.studentSlots[0] && !sourceLesson.studentSlots[1]) {
      desk.lesson = undefined
    }
  }

  if (!movedStudent || !sourceLessonSnapshot) {
    return { status: 'cancelled', message: '選択中の生徒が見つかりませんでした。' }
  }

  if (sourceCellId === cellId && sourceDeskId === targetDeskBeforeMove?.id && sourceSlotIndex === studentIndex) {
    return { status: 'cancelled', message: '同じ位置をクリックしたため、移動は行いませんでした。' }
  }

  const targetCell = nextCells.find((cell) => cell.id === cellId)
  const targetDesk = targetCell?.desks[deskIndex]
  if (!targetCell || !targetDesk) {
    return { status: 'cancelled', message: '移動先の机が見つかりませんでした。' }
  }

  // 付け替えの授業（段 4）は同じ日の中の移動でも手入力になる（prepareStudentForMove）ので、元の席に削除記録を積む。
  const isSameDayTemplateMove = (student: StudentEntry, fromDateKey: string, toDateKey: string) => Boolean(params.templateOriginRules) && fromDateKey === toDateKey && resolveStudentOrigin(student) === 'template' && !isWholeDayPairExpandedStudent(student)
  // INV-12（2026-11-07）: キーは権威関数 resolveSuppressedRegularLessonOccurrenceKeys（フラグ OFF で科目だけ編集した授業はテンプレの科目のキーも）。
  const suppressedOccurrenceKeys = isSameDayTemplateMove(movedStudent, sourceDateKey, targetCell.dateKey) ? [] : resolveSuppressedRegularLessonOccurrenceKeys(movedStudent, sourceDateKey, sourceSlotNumber, { templateOriginRules: Boolean(params.templateOriginRules) })

  const movedStatusStudent = { ...movedStudent }
  movedStudent = prepareStudentForMove(movedStudent, sourceDateKey, sourceSlotNumber, targetCell.dateKey)

  // Check for duplicates (exclude both source and target students from check)
  const comparableStudentKey = resolveStockComparableStudentKey(movedStudent, managedStudentByAnyName, resolveBoardStudentDisplayName)
  const resolveComparableKey = (student: StudentEntry) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
  // Issue #56: 入れ替え相手(targetStudentBeforeMove)は出ていくので**検索から除外**する。
  // 旧実装の「見つかった1件が相手なら免除」だと、同コマに同一生徒が2エントリ(相手+別机)ある状態を
  // 検出できず素通りして二重配置になっていた。除外して残った同キーは常にブロックする。
  // INV-12（2026-11-07）: 除外は授業 ID でなく**席**で行う（入れ替え相手の席＝移動先の席。動かす生徒は上で移動元の席から抜いてある）。
  //   テンプレの授業の ID は `生徒ID_日付_科目` で、同じコマに同じ ID の 2 人（戻ったテンプレの生徒と動かした写し）が居ると、ID で除外すると
  //   片方を同じコマの空き机へ動かしても止まらなかった。
  const targetSeatExclusion = [{ deskIndex, studentIndex }]
  const duplicateStudent = findDuplicateStudentInCellByKey(
    targetCell,
    comparableStudentKey,
    resolveComparableKey,
    [],
    targetSeatExclusion,
  )
  if (duplicateStudent) {
    return { status: 'blocked', message: `同コマにすでに${resolveBoardStudentDisplayName(duplicateStudent.name)}が組まれているため移動できません。` }
  }
  // Issue #56: 入れ替え相手の着地先(移動元コマ)にも同一生徒がいないか検査する。ここに検査が無く、
  // 相手が移動元コマへ入ったとき既に同じ生徒が居ると二重配置になっていた(日程表D&Dスワップで顕在化)。
  // movedStudent は上で移動元から抜いた後なので、移動元コマに残っているのは「相手が入る前」の状態。
  // INV-12（2026-11-07）: 除外は授業 ID でなく席で行う（以前は相手と動かす生徒の ID を除外していたが、同じ ID の相手の写しが移動元コマに居ても素通りした）。
  //   相手は移動先の席に居るので、同じコマの中の入れ替えならその席だけを除く（別のコマなら除くものは無い＝移動元コマの同じ生徒は必ず止める）。
  if (targetStudentBeforeMove) {
    const sourceCellForSwapCheck = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const swapDuplicate = sourceCellForSwapCheck
      ? findDuplicateStudentInCellByKey(
          sourceCellForSwapCheck,
          resolveComparableKey(targetStudentBeforeMove),
          resolveComparableKey,
          [],
          sourceCellForSwapCheck.id === targetCell.id ? targetSeatExclusion : [],
        )
      : null
    if (swapDuplicate) {
      return { status: 'blocked', message: `入れ替え先の同コマにすでに${resolveBoardStudentDisplayName(swapDuplicate.name)}が組まれているため入れ替えできません。` }
    }
  }

  // Get the target student (for swap)
  const swapStudent = targetDesk.lesson?.studentSlots[studentIndex] ?? null

  // Issue #57: この移動が上書きで消した出欠記録(呼び出し側で台帳確定させる)。
  const displacedStatusEntries: StudentStatusEntry[] = []

  const targetLesson = targetDesk.lesson
  if (targetLesson) {
    targetLesson.studentSlots[studentIndex] = movedStudent
  } else {
    targetDesk.lesson = buildMovedLesson(sourceLessonSnapshot, movedStudent)
    if (movedStudent.lessonType === 'regular') {
      targetDesk.lesson.note = undefined
    }
    if (studentIndex === 1) {
      targetDesk.lesson.studentSlots = [null, movedStudent]
    }
  }

  // 回帰防止(ee5728c): 移動先スロットに残った「移)日付」マーカーは新しい生徒が引き継いで表示されるため消す。
  // ★Issue #57: 消すのは moved だけ。absent/振無休(前の生徒の欠席記録)は**保持**する——生徒日程表の「休」表示と、
  // 移動由来振替の在庫算出(collectAbsentMakeupOrigins が statusSlots から復元する)の両方の根拠のため。
  // 一律 null 化すると「休」が消え、移動由来の振替では未消化振替が1件無言で消滅していた(INV-06)。
  // 2026-09-16: 休日解除後の holiday 記録も moved と同じ側(表示専用・会計を持たない)。isStaleSeatMarkerStatus 参照。
  if (isStaleSeatMarkerStatus(targetDesk.statusSlots?.[studentIndex]?.status)) {
    setDeskStudentStatus(targetDesk, studentIndex, null)
  }

  // If swap: convert the swap student to makeup and place at source position
  if (swapStudent) {
    const convertedSwapStudent = prepareStudentForMove(swapStudent, targetCell.dateKey, targetCell.slotNumber, sourceDateKey)

    const sourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const sourceDesk = sourceCell?.desks.find((d) => d.id === sourceDeskId)
    if (sourceDesk) {
      if (sourceDesk.lesson) {
        sourceDesk.lesson.studentSlots[sourceSlotIndex] = convertedSwapStudent
      } else {
        sourceDesk.lesson = buildMovedLesson(sourceLessonSnapshot, convertedSwapStudent)
        sourceDesk.lesson.studentSlots = sourceSlotIndex === 0
          ? [convertedSwapStudent, null]
          : [null, convertedSwapStudent]
      }
      // 回帰防止: 入れ替え先(=元スロット)に滞留した「移)日付」マーカーも消し、移動日付の引き継ぎを防ぐ。
      // ★Issue #57: こちらも moved だけ。absent 系(前の生徒の欠席記録)は保持する(上の移動先側と同じ理由)。
      // 2026-09-16: holiday も moved と同じ側(isStaleSeatMarkerStatus)。
      if (isStaleSeatMarkerStatus(sourceDesk.statusSlots?.[sourceSlotIndex]?.status)) {
        setDeskStudentStatus(sourceDesk, sourceSlotIndex, null)
      }
    }
  }

  if (!swapStudent && sourceDateKey !== targetCell.dateKey && movedStatusStudent.lessonType === 'regular') {
    const sourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const sourceDesk = sourceCell?.desks.find((d) => d.id === sourceDeskId)
    if (sourceCell && sourceDesk) {
      // Issue #57: moved マーカーで上書きすると、このスロットに保持されていた前の生徒の出欠記録が消える。
      // 消える分を呼び出し側へ返し、振替コマの記録なら台帳へ確定(materialize)させる(INV-06「破棄する側で確定」)。
      const displacedByMovedMarker = sourceDesk.statusSlots?.[sourceSlotIndex]
      if (displacedByMovedMarker) displacedStatusEntries.push({ ...displacedByMovedMarker })
      setDeskStudentStatus(sourceDesk, sourceSlotIndex, buildMovedSourceStatusEntry({
        student: movedStatusStudent,
        sourceCell,
        sourceDesk: { ...sourceDesk, lesson: sourceLessonSnapshot },
        destinationDateKey: targetCell.dateKey,
        destinationSlotNumber: targetCell.slotNumber,
      }))
    }
  }

  // 仕様(v1.5.349): 生徒を移動して移動元の机が0人(レッスン無し)になっても講師名を保持する。
  // managed 再マージ(mergeManagedWeek 2467行付近)が非manualの自動割当講師を消すため、空き机を manual 扱いに固定する。
  // ※入れ替え(swap)では移動元に相手生徒が入り lesson が残るため、この分岐には入らない。
  // ★2026-11-07(オーナー指示・INV-02): 固定するのは本物の講師だけ(hasRealDeskTeacher)。講師の居ない行の机の埋め草「講師未割当」を固定すると、
  //   以後のテンプレ保存が手置きの講師として講師の一意に数え、詳細に「講師 講師未割当: 同じコマの机 n に手で置いた同じ講師が先にある…」が出続けた。
  const emptiedSourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
  const emptiedSourceDesk = emptiedSourceCell?.desks.find((d) => d.id === sourceDeskId)
  if (emptiedSourceDesk && !emptiedSourceDesk.lesson && hasRealDeskTeacher(emptiedSourceDesk.teacher) && !emptiedSourceDesk.manualTeacher) {
    emptiedSourceDesk.manualTeacher = true
  }

  // Suppress managed occurrences for both moved and swapped students
  let nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences([...suppressedRegularLessonOccurrences], suppressedOccurrenceKeys)

  if (swapStudent) {
    const swapSuppressedKeys = isSameDayTemplateMove(swapStudent, targetCell.dateKey, sourceDateKey) ? [] : resolveSuppressedRegularLessonOccurrenceKeys(swapStudent, targetCell.dateKey ?? '', targetCell.slotNumber ?? 0, { templateOriginRules: Boolean(params.templateOriginRules) })
    nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(nextSuppressedRegularLessonOccurrences, swapSuppressedKeys)
  }

  const message = swapStudent
    ? `${resolveBoardStudentDisplayName(movedStudent.name)} と ${resolveBoardStudentDisplayName(swapStudent.name)} を入れ替えました。`
    : `${resolveBoardStudentDisplayName(movedStudent.name)} を ${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, deskIndex)} へ移動しました。`

  return { status: 'moved', message, nextWeeks, nextSuppressedRegularLessonOccurrences, displacedStatusEntries }
}

/** 休みの本体（computeStudentAbsentMark）が読む・返す台帳（commitWeeks の引数と同じもの）。 */
export type StudentAbsentMarkLedgers = {
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  suppressedRegularLessonOccurrences: string[]
}

export type ComputeStudentAbsentMarkResult = {
  /** lecture-kept＝講習期間が特定できず未消化講習へ戻さない／lecture-returned＝未消化講習へ戻した／makeup-returned＝未消化振替へ戻した。 */
  kind: 'lecture-kept' | 'lecture-returned' | 'makeup-returned'
  nextWeeks: SlotCell[][]
  targetCell: SlotCell
  targetStudent: StudentEntry
  /** 休みの記録で上書きした前の生徒の出欠記録（台帳へは確定済み・操作ログ用）。 */
  displacedStatusEntry: StudentStatusEntry | null
  ledgers: StudentAbsentMarkLedgers
  /** 未消化振替へ戻したときの在庫キーと振替元（講習は null）。 */
  makeupStock: { stockKey: string; originDate: string; originSlotNumber: number | null } | null
}

// 「休み」の本体の純粋ロジック（2026-11-07・確認リストの「準備する」第 4 段が室長の操作と同じ処理を通すため markStudentAbsentAt から挙動不変で抽出）。
// 席（セル・机・生徒枠）を引数で受け、weekIndex の週だけを作り直す（cloneWeeksForActiveWeek）。分岐・順序・台帳の扱いは元と 1:1（INV-06）。
// 副作用（commitWeeks・操作ログ・メッセージ）は呼び出し側。席が見つからなければ null。
export function computeStudentAbsentMark(params: {
  weeks: SlotCell[][]
  weekIndex: number
  seat: { cellId: string; deskIndex: number; studentIndex: number }
  ledgerOriginDatesByKey: Record<string, string[]>
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'manualAdded'>) => string
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
} & StudentAbsentMarkLedgers): ComputeStudentAbsentMarkResult | null {
  const { weekIndex, seat, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  const nextWeeks = cloneWeeksForActiveWeek(params.weeks, weekIndex)
  const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === seat.cellId)
  const targetDesk = targetCell?.desks[seat.deskIndex]
  const targetLesson = targetDesk?.lesson
  const targetStudent = targetLesson?.studentSlots[seat.studentIndex]
  if (!targetCell || !targetDesk || !targetStudent) return null

  const unchanged: StudentAbsentMarkLedgers = {
    manualMakeupAdjustments: params.manualMakeupAdjustments,
    suppressedMakeupOrigins: params.suppressedMakeupOrigins,
    fallbackMakeupStudents: params.fallbackMakeupStudents,
    manualLectureStockCounts: params.manualLectureStockCounts,
    manualLectureStockOrigins: params.manualLectureStockOrigins,
    fallbackLectureStockStudents: params.fallbackLectureStockStudents,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
  }
  const absentStatusEntry = buildStudentStatusEntry(targetStudent, targetCell, targetDesk, 'absent')
  // Issue #57(INV-06): このスロットに保持されている前の生徒の出欠記録(移動時に保持されたもの)を
  // 上書きで消す前に、振替コマの記録なら台帳へ確定する(「破棄する側で確定」)。
  const displacedStatusEntry = targetDesk.statusSlots?.[seat.studentIndex] ?? null
  const displacedLedgers = displacedStatusEntry
    ? materializeDisplacedStatusEntryIntoLedgers({
        statusEntry: displacedStatusEntry,
        manualMakeupAdjustments: params.manualMakeupAdjustments,
        fallbackMakeupStudents: params.fallbackMakeupStudents,
        ledgerOriginDatesByKey: params.ledgerOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
    : { manualMakeupAdjustments: params.manualMakeupAdjustments, fallbackMakeupStudents: params.fallbackMakeupStudents, materialized: false }
  removeStudentFromDeskLesson(targetDesk, seat.studentIndex)
  setDeskStudentStatus(targetDesk, seat.studentIndex, absentStatusEntry)

  if (targetStudent.lessonType === 'special') {
    if (!shouldReturnLectureStockOnAbsence(targetStudent)) {
      return {
        kind: 'lecture-kept', nextWeeks, targetCell, targetStudent, displacedStatusEntry, makeupStock: null,
        ledgers: { ...unchanged, manualMakeupAdjustments: displacedLedgers.manualMakeupAdjustments, fallbackMakeupStudents: displacedLedgers.fallbackMakeupStudents },
      }
    }

    const lectureStudentKey = resolveLectureStockStudentKey(targetStudent, managedStudentByAnyName, resolveDisplayName)
    const lectureStockKey = buildLectureStockKey(lectureStudentKey, targetStudent.subject, targetStudent.specialSessionId)
    const nextManualLectureStockCounts = appendLectureStockCount(params.manualLectureStockCounts, lectureStockKey)
    const nextManualLectureStockOrigins = appendManualLectureStockOrigin(params.manualLectureStockOrigins, lectureStockKey, {
      displayName: resolveDisplayName(targetStudent.name),
      sessionId: targetStudent.specialSessionId,
      originDateKey: targetCell.dateKey,
      originSlotNumber: targetCell.slotNumber,
    })
    const nextFallbackLectureStockStudents = managedStudentByAnyName.get(targetStudent.name)
      ? params.fallbackLectureStockStudents
      : {
          ...params.fallbackLectureStockStudents,
          [lectureStockKey]: {
            displayName: resolveDisplayName(targetStudent.name),
            subject: targetStudent.subject,
          },
        }
    return {
      kind: 'lecture-returned', nextWeeks, targetCell, targetStudent, displacedStatusEntry, makeupStock: null,
      ledgers: {
        ...unchanged,
        manualMakeupAdjustments: displacedLedgers.manualMakeupAdjustments,
        fallbackMakeupStudents: displacedLedgers.fallbackMakeupStudents,
        manualLectureStockCounts: nextManualLectureStockCounts,
        manualLectureStockOrigins: nextManualLectureStockOrigins,
        fallbackLectureStockStudents: nextFallbackLectureStockStudents,
      },
    }
  }

  const stockKey = buildMakeupStockKey(resolveStockId(targetStudent), targetStudent.subject)
  const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(
    params.suppressedRegularLessonOccurrences,
    resolveSuppressedRegularLessonOccurrenceKeys(targetStudent, targetCell.dateKey, targetCell.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }),
  )
  // INV-06（回帰防止・2026-07-31）: 振替コマ（makeupSourceDate あり）を休みにしたときは、ここで
  // origin を積んではいけない。台帳に origin がある在庫由来の振替は「積む＋再浮上」で二重計上になり、
  // 台帳に origin が無い（＝別日へ移動しただけの）振替は makeupStock.ts の collectAbsentMakeupOrigins が
  // absent の出欠記録から**算出で**復元する。台帳へ書き戻すと休み解除（下の同条件ガード）と非対称になり、
  // 既存の壊れたデータも復旧しない。この非対称ガードは意図的なので条件を緩めないこと。
  // ★時限つきで積む（2026-11-07・INV-06）: 時限なしだと同じ日に同じ科目を 2 コマ休んだとき 1 件に畳まれる（resolveLessonMakeupOriginSlotNumber）。
  //   既知の限界 S-2: 修正前に時限なしで積んだ休み（4限 `D`）と修正後の休み（5限 `D#5`）が同じ日に並ぶと、時限なしはワイルドカードなので 1 件に数える
  //   （旧データは読み替えない＝過大計上しない側。直すならその 4限で休み解除 → もう一度休み）。
  //   既知の限界 S-3: 休日の自動発生はテンプレ行の時限で立つ。テンプレの時限を変えた後に、変える前の時限に残った休みの記録の日を休日にすると
  //   `D#旧限`（休み）と `D#新限`（自動発生）を別に数える（修正前は 1）。同じ日の中で動かした授業は元の時限（sameDayMoveSourceLabel）で積むので当たらない。
  //   手で足した通常授業（テンプレと別の時限）の休みは、テンプレの授業とは別のコマなので別に数えるのが正しい（修正前は 1 に畳まれていた）。
  const absentOriginSlotNumber = resolveLessonMakeupOriginSlotNumber(targetStudent, targetCell.slotNumber)
  const nextManualMakeupAdjustments = (targetStudent.lessonType === 'regular' || !targetStudent.makeupSourceDate)
    ? appendMakeupOrigin(displacedLedgers.manualMakeupAdjustments, stockKey, resolveOriginalRegularDate(targetStudent, targetCell.dateKey), absentOriginSlotNumber)
    : displacedLedgers.manualMakeupAdjustments
  // INV-06（順序方式・2026-07-31 オーナー確定）: 「休み」は「この授業は実施されなかった＝振替が要る」という
  // 意思表示なので、過去の削除（×／コマ削除）でこの元コマ日が抑制されていても解除する。逆に休みのあとで
  // ×を押せば抑制が積まれて消える＝**後にやった操作が勝つ**。休み解除では抑制を戻さない（解除は
  // 台帳 origin を取り下げるだけ）。
  // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を休みにしても、後の休日設定でテンプレの科目の自動発生が
  //   休みの 1 件に重ならない（ensureTemplateSubjectMakeupSuppression・今の科目の抑制の解除とは別の在庫キー＝休みの在庫は消さない）。
  const nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(
    clearMakeupOrigins(
      params.suppressedMakeupOrigins,
      stockKey,
      resolveOriginalRegularDate(targetStudent, targetCell.dateKey),
      absentOriginSlotNumber,
    ),
    targetStudent,
    targetCell.dateKey,
    targetCell.slotNumber,
    resolveStockId,
  )
  const managedStudent = managedStudentByAnyName.get(targetStudent.name)
  const nextFallbackMakeupStudents = managedStudent
    ? displacedLedgers.fallbackMakeupStudents
    : {
        ...displacedLedgers.fallbackMakeupStudents,
        [stockKey]: {
          studentName: targetStudent.name,
          displayName: resolveDisplayName(targetStudent.name),
          subject: targetStudent.subject,
        },
      }
  return {
    kind: 'makeup-returned', nextWeeks, targetCell, targetStudent, displacedStatusEntry,
    ledgers: {
      ...unchanged,
      manualMakeupAdjustments: nextManualMakeupAdjustments,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      fallbackMakeupStudents: nextFallbackMakeupStudents,
      suppressedRegularLessonOccurrences: nextSuppressedRegularLessonOccurrences,
    },
    // 振替元は日付と**時限**の両方を返す（呼び出し側の markStudentAbsentAt も同じ値を返す・INV-06/INV-11）。
    // 時限は台帳へ積んだ origin と同じ値（resolveLessonMakeupOriginSlotNumber）＝在庫行の時限と完全一致で選べる。
    makeupStock: {
      stockKey,
      originDate: resolveOriginalRegularDate(targetStudent, targetCell.dateKey),
      originSlotNumber: absentOriginSlotNumber,
    },
  }
}

export type ComputeMakeupStockPlacementResult =
  /** 席（セル・机）が見つからない（呼び出し側は何も言わずに戻る＝元の挙動）。 */
  | { status: 'missing' }
  | { status: 'blocked'; message: string }
  | { status: 'placed'; nextWeeks: SlotCell[][]; targetCell: SlotCell; targetDesk: DeskCell; nextStudent: StudentEntry; resolvedOriginDate: string | null }

// 未消化振替の配置の本体の純粋ロジック（2026-11-07・確認リストの「準備する」第 4 段のため handlePlaceMakeupFromStock から挙動不変で抽出）。
// 席の検査（埋まっている・メモ・同じコマに同じ生徒）→ 振替元（選んだ日付#限・無ければ最古）→ 振替の生徒と授業を作る、の順は元と 1:1。
// 休日の判定・出席不可コマの確認・commit・一覧の後始末は呼び出し側（UI の段）。台帳は触らない（置いた振替が在庫を消化する＝算出・INV-06）。
export function computeMakeupStockPlacement(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cellId: string
  deskIndex: number
  studentIndex: number
  /** 同じコマの重複判定に使う生徒の鍵（一覧の行の studentId。無ければ name:表示名）。 */
  stockStudentKey: string | null
  stockDisplayName: string
  placementEntry: Pick<MakeupStockEntry, 'studentId' | 'subject' | 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'> & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>
  selectedOriginToken: string | null
  students: readonly StudentRow[]
  createStudentId: (cellId: string, deskIndex: number, studentIndex: number) => string
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
}): ComputeMakeupStockPlacementResult {
  const { cellId, deskIndex, studentIndex, placementEntry, managedStudentByAnyName, resolveDisplayName } = params
  const nextWeeks = cloneWeeks(params.weeks)
  const targetCell = nextWeeks[params.weekIndex]?.find((cell) => cell.id === cellId)
  const targetDesk = targetCell?.desks[deskIndex]
  if (!targetCell || !targetDesk) return { status: 'missing' }

  if (targetDesk.lesson?.studentSlots[studentIndex]) {
    return { status: 'blocked', message: 'クリックした移動先は埋まっています。空欄の生徒マスを選んでください。' }
  }
  if (hasMemoInStudentSlot(targetDesk, studentIndex)) {
    return { status: 'blocked', message: 'クリックした移動先にはメモがあります。メモを削除してから配置してください。' }
  }

  const comparableStudentKey = params.stockStudentKey ?? `name:${params.stockDisplayName}`
  // コマ表の findDuplicateStudentInCell（移動と同じ権威関数）と同じ鍵の比べ方。
  const duplicateStudent = findDuplicateStudentInCellByKey(targetCell, comparableStudentKey, (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveDisplayName))
  if (duplicateStudent) {
    return { status: 'blocked', message: `同コマにすでに${resolveDisplayName(duplicateStudent.name)}が組まれているため振替できません。` }
  }

  // ユーザーが未消化振替一覧で選んだ振替元日付を割り当てる(最古へ巻き戻さない)。
  const { originDate: resolvedOriginDate, originLabel: resolvedOriginLabel, originReasonLabel: resolvedOriginReasonLabel } =
    resolveSelectedMakeupOrigin(placementEntry, params.selectedOriginToken)

  const managedStudent = placementEntry.studentId ? params.students.find((student) => student.id === placementEntry.studentId) : null
  const studentName = managedStudent ? getStudentDisplayName(managedStudent) : params.stockDisplayName
  const studentGrade = managedStudent?.birthDate ? resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey)) : '中1'
  const nextStudent: StudentEntry = normalizeLessonPlacement({
    id: params.createStudentId(cellId, deskIndex, studentIndex),
    name: studentName,
    managedStudentId: managedStudent?.id,
    grade: studentGrade,
    birthDate: managedStudent?.birthDate,
    makeupSourceDate: resolvedOriginDate ?? undefined,
    makeupSourceLabel: resolvedOriginLabel ?? undefined,
    subject: placementEntry.subject as SubjectLabel,
    lessonType: 'makeup',
    teacherType: 'normal',
  }, targetCell.dateKey)

  if (!targetDesk.lesson) {
    targetDesk.lesson = {
      id: `${cellId}_desk_${deskIndex + 1}_${nextStudent.lessonType}`,
      note: nextStudent.lessonType === 'makeup' && resolvedOriginLabel
        ? `元の通常授業: ${resolvedOriginLabel}${resolvedOriginReasonLabel ? `（${resolvedOriginReasonLabel}）` : ''}`
        : undefined,
      studentSlots: [null, null],
    }
  }

  targetDesk.lesson.studentSlots[studentIndex] = nextStudent
  return { status: 'placed', nextWeeks, targetCell, targetDesk, nextStudent, resolvedOriginDate }
}

/**
 * 確認リストの「準備する」第 4 段（checklistPrepSequence.ts）が盤面の操作に使う、室長の操作と同じ純関数（メニューの移動・長押し D&D〔computeStudentMove〕・
 * 「休み」〔computeStudentAbsentMark〕・未消化振替の配置〔computeMakeupStockPlacement〕）。準備の受け入れテストも同じものを使う（別実装を持たない）。
 */
export const CHECKLIST_PREP_BOARD_OPERATIONS: ChecklistPrepBoardOperations = {
  computeStudentMove,
  computeStudentAbsentMark,
  computeMakeupStockPlacement,
  applyClassroomAvailability,
}

// 机の「講師ブロック」(講師名＋割当メタ)を1まとまりとして扱うための型。DeskCell からこの6フィールド
// だけを抜き出して2机間で入れ替えることで、生徒(lesson)は動かさず講師だけを移動/入れ替えする。
type DeskTeacherBlock = {
  teacher: string
  manualTeacher?: boolean
  teacherAssignmentSource?: DeskCell['teacherAssignmentSource']
  teacherAssignmentSessionId?: string
  teacherAssignmentTeacherId?: string
  teacherUnavailableWarning?: boolean
}

function extractDeskTeacherBlock(desk: DeskCell): DeskTeacherBlock {
  return {
    teacher: desk.teacher,
    manualTeacher: desk.manualTeacher,
    teacherAssignmentSource: desk.teacherAssignmentSource,
    teacherAssignmentSessionId: desk.teacherAssignmentSessionId,
    teacherAssignmentTeacherId: desk.teacherAssignmentTeacherId,
    teacherUnavailableWarning: desk.teacherUnavailableWarning,
  }
}

function applyDeskTeacherBlock(desk: DeskCell, block: DeskTeacherBlock) {
  desk.teacher = block.teacher
  desk.manualTeacher = block.manualTeacher
  desk.teacherAssignmentSource = block.teacherAssignmentSource
  desk.teacherAssignmentSessionId = block.teacherAssignmentSessionId
  desk.teacherAssignmentTeacherId = block.teacherAssignmentTeacherId
  desk.teacherUnavailableWarning = block.teacherUnavailableWarning
  // 準備で置いた講師の印（§E-2-4-2）は講師ブロックに入れない＝講師を動かした・入れ替えた机（動かした先も元の机も）では落とす
  // （動かした準備の講師は後片づけの対象から外す。元の机に入った別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// 机の講師名から講師IDを解決して teacherAssignmentTeacherId を補完する(既に id があれば何もしない)。
// 盤面表示の resolveTeacherIdForDesk / resolveManagedTeacherForDesk と同じ「表示名 or 正式名で照合」規則。
// 照合できない講師名(旧表示名など)は undefined のまま残し、regularTeacherIds フォールバック(5395a05)を壊さない。
function backfillDeskTeacherAssignmentId(desk: DeskCell, teachers: TeacherRow[]) {
  if (!desk.teacher.trim() || desk.teacherAssignmentTeacherId) return
  const matched = teachers.find((teacher) => getTeacherDisplayName(teacher) === desk.teacher || teacher.name === desk.teacher)
  if (matched) desk.teacherAssignmentTeacherId = matched.id
}

export type ComputeTeacherMoveResult =
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][] }
  | { status: 'blocked'; message: string }
  | { status: 'cancelled'; message: string }

// 机の「生徒コンテンツ」(メモ/出欠ステータス/レッスン)を1まとまりとして扱う型。席まるごと入替
// (swapMode: 'seat')で講師ブロックと一緒に 2机間で移すために使う。DeskCell の id(=席番号)は動かさない。
type DeskStudentContent = {
  memoSlots?: DeskCell['memoSlots']
  statusSlots?: DeskCell['statusSlots']
  lesson?: DeskCell['lesson']
}

function extractDeskStudentContent(desk: DeskCell): DeskStudentContent {
  return { memoSlots: desk.memoSlots, statusSlots: desk.statusSlots, lesson: desk.lesson }
}

function applyDeskStudentContent(desk: DeskCell, content: DeskStudentContent) {
  desk.memoSlots = content.memoSlots
  desk.statusSlots = content.statusSlots
  desk.lesson = content.lesson
}

// 机に生徒がいるか(レッスンの studentSlots か statusSlots に生徒が1人でもいるか)。呼び出し側が
// 「生徒が絡む=講師だけ入替と席まるごと入替で結果が変わる」ときだけ選択モーダルを出す判定に使う。
// メモだけの席は生徒とはみなさない(オーナー確定 2026-07-21: モーダルは生徒が絡むときのみ)。
function deskHasStudentPresence(desk: DeskCell | undefined): boolean {
  if (!desk) return false
  const lessonHasStudent = !!desk.lesson?.studentSlots.some((slot) => slot != null)
  const statusHasStudent = !!desk.statusSlots?.some((slot) => slot != null)
  return lessonHasStudent || statusHasStudent
}

// 講師D&Dの移動元/移動先の 2机のどちらかに生徒がいるか(=選択モーダルを出すべきか)を返す純関数。
// どちらの机にも生徒がいなければ「講師だけ入替」と「席まるごと入替」は同結果なのでモーダル不要。
export function teacherMoveInvolvesStudents(cell: SlotCell | undefined, sourceDeskIndex: number, targetDeskIndex: number): boolean {
  if (!cell || sourceDeskIndex === targetDeskIndex) return false
  return deskHasStudentPresence(cell.desks[sourceDeskIndex]) || deskHasStudentPresence(cell.desks[targetDeskIndex])
}

// 講師の同コマ内D&D移動/入れ替え(spec: 盤面で講師を生徒のように長押しD&Dで動かせる・同一コマ限定)。
// swapMode='teacher'(既定・従来挙動): 机の「講師ブロック」(6フィールド)だけを 2机間で入れ替え、生徒
//   (lesson/メモ/出欠)は各机に残す。移動先が空き講師なら単純移動、講師がいれば入れ替え(swap)になる。
// swapMode='seat'(席まるごと入替・2026-07-21 追加): 講師ブロックに加え生徒コンテンツ(メモ/出欠/lesson)も
//   一緒に 2机間で入れ替える。席番号(desk.id)は固定し、講師と生徒のペアを保ったまま席を交換する
//   (オーナー要望: 席番号と講師生徒のペアを任意に合わせたい)。同一コマ内なので日付跨ぎの振替変換・
//   suppressed 更新は不要(生徒は同じコマの別机へ移るだけ)。
// 別コマ(cellId 違い)への移動は呼び出し側で弾く前提だが、この純関数は同一コマ内 index 指定のみを受ける。
// lesson の無い机に非manualの講師を残すと managed 再マージ(mergeManagedWeek)で消えるため、講師が入った
// 机は manualTeacher=true に固定する(既存の emptiedSourceDesk ガード=v1.5.349 と同型・回帰防止)。
export function computeTeacherMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cellId: string
  sourceDeskIndex: number
  targetDeskIndex: number
  // 着地した机の teacherAssignmentTeacherId を講師名から補完するために使う(二重表示防止・下記コメント)。
  teachers?: TeacherRow[]
  // 'teacher'(既定)=講師だけ入替 / 'seat'=生徒ごと席入替。
  swapMode?: 'teacher' | 'seat'
}): ComputeTeacherMoveResult {
  const { weeks, weekIndex, cellId, sourceDeskIndex, targetDeskIndex, teachers = [], swapMode = 'teacher' } = params

  if (sourceDeskIndex === targetDeskIndex) {
    return { status: 'cancelled', message: '同じ机へドロップしたため、講師の移動は行いませんでした。' }
  }

  const nextWeeks = cloneWeeks(weeks)
  const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === cellId)
  if (!targetCell) {
    return { status: 'cancelled', message: '移動先のコマが見つかりませんでした。' }
  }
  if (!targetCell.isOpenDay) {
    return { status: 'blocked', message: '休校コマには講師を配置できません。' }
  }

  const sourceDesk = targetCell.desks[sourceDeskIndex]
  const targetDesk = targetCell.desks[targetDeskIndex]
  if (!sourceDesk || !targetDesk) {
    return { status: 'cancelled', message: '対象の机が見つかりませんでした。' }
  }
  if (!sourceDesk.teacher.trim()) {
    return { status: 'blocked', message: '移動する講師がいません。' }
  }

  const sourceBlock = extractDeskTeacherBlock(sourceDesk)
  const targetBlock = extractDeskTeacherBlock(targetDesk)
  // 文に出す講師名は本物の講師だけ(講師の居ない行の机の埋め草「講師未割当」は講師ではない・2026-11-07)。
  // 埋め草の机(見た目は空欄)から本物の講師の机へ落としたときは、その講師が埋め草の机へ移ったと書く。
  const sourceIsReal = hasRealDeskTeacher(sourceBlock.teacher)
  const targetIsReal = hasRealDeskTeacher(targetBlock.teacher)
  const movedName = sourceIsReal ? sourceBlock.teacher.trim() : targetBlock.teacher.trim()
  const swappedName = sourceIsReal && targetIsReal ? targetBlock.teacher.trim() : ''
  const movedToDeskIndex = sourceIsReal ? targetDeskIndex : sourceDeskIndex
  // 埋め草の机(講師なし)から講師の居ない机へ: 講師だけ入替は動かすものが無い(見た目も空欄どうし)。生徒ごと席入替は、どちらかの机に
  // 生徒・出欠記録・メモがあれば中身を動かす(埋め草の修正の前からできた操作・regression-reviewer 指摘 1)。中身も無ければ何もしない。
  const seatContentOnly = !sourceIsReal && !targetIsReal
  if (seatContentOnly && !(swapMode === 'seat' && (hasDeskSeatContent(sourceDesk) || hasDeskSeatContent(targetDesk)))) {
    return { status: 'blocked', message: '移動する講師がいません。' }
  }
  const targetHadSeatContent = hasDeskSeatContent(targetDesk)

  applyDeskTeacherBlock(sourceDesk, targetBlock)
  applyDeskTeacherBlock(targetDesk, sourceBlock)

  // 席まるごと入替: 講師ブロックに続けて生徒コンテンツ(メモ/出欠/lesson)も 2机間で入れ替える。
  // 上書き前に両机の中身を退避してからクロス代入する(nextWeeks は既にクローン済みなので参照の付け替えで安全)。
  // これにより講師と生徒のペアが保たれたまま席(desk.id)だけが入れ替わる。移動先が空席なら単純に中身が移る。
  if (swapMode === 'seat') {
    const sourceContent = extractDeskStudentContent(sourceDesk)
    const targetContent = extractDeskStudentContent(targetDesk)
    applyDeskStudentContent(sourceDesk, targetContent)
    applyDeskStudentContent(targetDesk, sourceContent)
  }

  // 講師が入った机(lesson の有無に関わらず)は manual 固定にして再マージで消えないようにする。
  // ★埋め草「講師未割当」が入った机もここでは固定したまま(2026-11-07)。本物の講師を講師の居ない行の机へ動かした跡の印で、外すと
  //   再マージがテンプレの講師を元の机(生徒が残る机)へ戻し同じ講師が 2 机になる(INV-01)。手置きの講師としては数えない
  //   (placementOrigin の isPinnedPlaceholderTeacherDesk)。授業の無い机の固定は再マージ(mergeManagedWeek)が外す。
  if (sourceDesk.teacher.trim() && !sourceDesk.manualTeacher) sourceDesk.manualTeacher = true
  if (targetDesk.teacher.trim() && !targetDesk.manualTeacher) targetDesk.manualTeacher = true

  // テンプレ配置由来で teacherAssignmentTeacherId を持たない講師を入れ替え/移動した机は、着地した講師名から
  // id を解決して補完する。これを欠くと講師日程の書き出し(scheduleHtml serializeCells)が teacherId 不在の机に
  // regularTeacherIds(=生徒の基本データ担当講師=旧講師のID)を載せ、旧講師・新講師の両ページに同じ生徒が
  // 二重表示される(2026-07-11 報告: 開発用教室 落合↔山本 8/25 5限)。v1.5.388 の同日移動ガードは「生徒が動いた」
  // ことをキーにするが、swap では生徒が動かないため発火しない。ここで机側に id を持たせると書き出しは teacherId を
  // 使い regularTeacherIds を無視する(buildTeacherAssignments の else-if)。既に id を持つ机は上書きしない。
  backfillDeskTeacherAssignmentId(sourceDesk, teachers)
  backfillDeskTeacherAssignmentId(targetDesk, teachers)
  // §9-19・§9-25: 休んだ講師本人を D&D／入れ替えで同じコマのどこかへ置いたら、そのコマのその講師の休みを全部解除する（別の講師なら残す）。
  // 移動元・移動先の両方の机の講師について見る（入れ替えでは 2 人とも手で動いた）。講師のドラッグは同じコマの中だけ（コマをまたぐ移動は無い）。
  const restAliases = buildTeacherAliasResolver(teachers)
  releaseTeacherRestInCellIfSameTeacherPlaced(targetCell.desks, sourceDesk, restAliases)
  releaseTeacherRestInCellIfSameTeacherPlaced(targetCell.desks, targetDesk, restAliases)

  const message = seatContentOnly
    ? (targetHadSeatContent
        ? `${sourceDeskIndex + 1}机目と ${targetDeskIndex + 1}机目の席を生徒ごと入れ替えました。`
        : `${sourceDeskIndex + 1}机目の席を生徒ごと ${targetDeskIndex + 1}机目へ移動しました。`)
    : swapMode === 'seat'
    ? (swappedName
        ? `講師 ${movedName} と ${swappedName} を生徒ごと席入れ替えしました。`
        : `講師 ${movedName} を生徒ごと ${movedToDeskIndex + 1}机目へ移動しました。`)
    : (swappedName
        ? `講師 ${movedName} と ${swappedName} を入れ替えました。`
        : `講師 ${movedName} を ${movedToDeskIndex + 1}机目へ移動しました。`)

  return { status: 'moved', message, nextWeeks }
}

// ============================================================================
// 丸ごと振替（Issue #40 / spec-lecture-stock §4-2③・オーナー確定 2026-08-02）
//
// 振替元日の全コマ（講師・メモ・生徒）を同じ講師・生徒のまま振替先日へ移す。
// - 移送側は在庫台帳を一切触らない（通常→振替変換は「消化+1 と使用済み origin+1 が打ち消し合う均衡」で
//   在庫中立。台帳に何か積むと二重計上 = INV-06 違反）。
// - 振替先の既存コマの処分は「その日の生徒を全コマ削除」と同一裁定（reconcileHolidayDeskStockReturns
//   includeRegularLessons:false へ委譲・判定を2か所に分散させない = v1.5.464 の原則）:
//   在庫から出したコマ（振替・ストック由来講習）= 未消化へ返す／通常・体験・増コマ・手動追加 = 返さず
//   希望回数 −1（返した分は returnedEntryIds で −1 を飛ばす）。メモ・体験は消去のみ。
// - 出欠記録（statusSlots）が両日のどちらかに1件でもあれば実行不可（記録を消す下流操作にしない =
//   INV-06 の derived-origin-downstream-loss 回避。緩めるなら spec-invariants の下流列挙へ追加すること）。
// ============================================================================

export type WholeDayTransferSummary = {
  movedStudentCount: number
  /** 移送される講師の実人数(ユニーク名)。机×コマ数ではない。 */
  movedTeacherCount: number
  movedMemoCount: number
  clearedRegularCount: number
  clearedTrialCount: number
  clearedExtraCount: number
  clearedManualCount: number
  clearedMemoCount: number
  /** 上書きで消える振替先の講師の実人数(ユニーク名・移送講師と同名は除く)。破壊的操作の開示用。 */
  clearedTeacherCount: number
  returnedMakeupCount: number
  returnedLectureCount: number
  /**
   * 決定記録 48（2026-10-25・templateDiffApply の教室だけ）: 振替先に室長が置いていた体験・増コマ・手動追加を消さずに残した件数と名前。
   * kept＝元の机の空き席に残す／shifted＝同じコマの別の机へずらす／pending＝同じ机番号の下段（保留・緑）。
   * フラグ OFF（保留マップを渡さない）のときは undefined＝従来どおり消して −1（上の cleared* に数える）。
   * 2026-10-27（tp-62 のメモ欄「メモも消えないようにして」）: 振替先の席のメモも同じ順で残し、件数（kept/shifted/pending）と名前（「メモ:内容」）に含める。
   * memoCount / pendingMemoCount はメモを 1 件でも残したときだけ持つ（結果の帯に「振替先のメモ n件を残す」を添える・操作痕跡の displacedMemoCount）。
   */
  displaced?: { keptCount: number; shiftedCount: number; pendingCount: number; names: string[]; memoCount?: number; pendingMemoCount?: number }
}

export type ComputeWholeDayTransferResult =
  | {
      status: 'transferred'
      nextWeeks: SlotCell[][]
      summary: WholeDayTransferSummary
      nextManualMakeupAdjustments: MakeupOriginMap
      nextSuppressedMakeupOrigins: MakeupOriginMap
      nextFallbackMakeupStudents: Record<string, FallbackMakeupStudent>
      nextManualLectureStockCounts: LectureStockCountMap
      nextManualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
      nextFallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
      nextSuppressedRegularLessonOccurrences: string[]
      nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
      /** 決定記録 48: 保留マップを渡したときだけ。押し出された授業を下段に残した結果（変化が無ければ入力と同じ参照）。 */
      nextTemplatePendingDesks?: TemplatePendingDeskMap
    }
  | { status: 'blocked'; message: string }

function cellsHaveStatusEntries(cells: SlotCell[]) {
  return cells.some((cell) => cell.desks.some((desk) => desk.statusSlots?.some((entry) => entry != null)))
}

function cellsHaveTransferableContent(cells: SlotCell[]) {
  return cells.some((cell) => cell.desks.some((desk) => (
    desk.teacher.trim() !== ''
    || Boolean(desk.memoSlots?.some((memo) => memo != null && memo !== ''))
    || Boolean(desk.lesson?.studentSlots.some((student) => student != null))
  )))
}

/**
 * 日付メニューに「丸ごと振替を解除」を出すか（監査 要確認-5）。組がある日なら**フラグに関わらず**出す（組の展開はデータで決まるので、フラグを OFF に
 * 戻した教室でも解除できないと D' に付け替えが出続ける）。作るのは ON の教室だけ（handleWholeDayTransferTargetClick）。
 */
export function canReleaseWholeDayTransferPair(suppressedRegularLessonOccurrences: readonly string[], dateKey: string) {
  return findWholeDayTransferPairForDate(suppressedRegularLessonOccurrences, dateKey) !== null
}

// 段 4（フラグ ON の教室）のメニュー押下時のチェック。付け替えはテンプレの授業を組から展開するので、その日に盤面の中身が無くても
// テンプレに授業があれば始められる（中身の有無・同じ曜日かは振替先を選んだ後の computeWholeDayTransferPair が見る）。出欠記録だけ先に止める。
export function resolveWholeDayTransferPairSourceBlockReason(cells: SlotCell[]): string | null {
  if (cells.length === 0) return 'この日付は表示範囲外のため丸ごと振替できません。'
  if (cellsHaveStatusEntries(cells)) {
    return '出欠記録（出席・休み・振無休・移動）があるため丸ごと振替できません。出欠を解除してから実行してください。'
  }
  return null
}

// メニュー押下時（振替元決定前）の軽量チェック。null=開始可 / メッセージ=ブロック。
export function resolveWholeDayTransferSourceBlockReason(cells: SlotCell[]): string | null {
  if (cells.length === 0) return 'この日付は表示範囲外のため丸ごと振替できません。'
  if (cellsHaveStatusEntries(cells)) {
    return '出欠記録（出席・休み・振無休・移動）があるため丸ごと振替できません。出欠を解除してから実行してください。'
  }
  if (!cellsHaveTransferableContent(cells)) return 'この日には移動できるコマがありません。'
  return null
}

// 管理データ再マージがその日付へ通常授業を再配置しないよう、予定行ベースで抑止キーを積む
// （handleClearStudentsOnDate の row-scan と同型。盤面に無い予定行も拾うため per-student キーと併用する）。
function collectManagedOccurrenceSuppressionsForDate(params: {
  dateKey: string
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
}): string[] {
  const { dateKey, students, regularLessons } = params
  let next = params.suppressedRegularLessonOccurrences
  const targetDate = parseDateKey(dateKey)
  const targetDayOfWeek = targetDate.getDay()
  const schoolYear = resolveOperationalSchoolYear(targetDate)
  const studentById = new Map(students.map((s) => [s.id, s]))

  for (const row of regularLessons) {
    if (row.dayOfWeek !== targetDayOfWeek) continue
    if (row.schoolYear !== schoolYear) continue
    if (!isRegularLessonParticipantActiveOnDate(row, dateKey)) continue

    const participants = [
      { studentId: row.student1Id, subject: row.subject1 },
      { studentId: row.student2Id, subject: row.subject2 },
    ].filter((p) => p.studentId && p.subject)

    for (const participant of participants) {
      const student = studentById.get(participant.studentId)
      if (!student) continue
      if (!isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, dateKey)) continue
      next = appendSuppressedRegularLessonOccurrence(next, `${participant.studentId}__${participant.subject}__${dateKey}__${row.slotNumber}`)
    }
  }
  return next
}

// 講師を意図的に空にした机の削除 tombstone（handleDeleteTeacher と同一表現）。
// 素の空机にすると再マージ・講師日程反映が講師を復活させるため、tombstone で再付与を抑止する。
function applyDeletedTeacherTombstone(desk: DeskCell, deletedTeacherName: string) {
  desk.teacher = ''
  desk.manualTeacher = true
  desk.teacherAssignmentSource = 'deleted'
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = deletedTeacherName || undefined
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// ユーザーが講師メニューで講師を削除したときの tombstone(handleDeleteTeacher)。
// 講習登録(schedule-registration)の机を消した場合だけ講習IDを tombstone に残し、
// reconcileSubmittedTeacherPlacements が「室長が外した」と判別できるようにする(2026-09-14・INV-02)。
// 丸ごと振替の tombstone は講師ブロックごと移動先へ運ぶので対象外(applyDeletedTeacherTombstone のまま)。
export function applyUserDeletedTeacherTombstone(desk: DeskCell) {
  const deletedSessionId = desk.teacherAssignmentSource === 'schedule-registration' ? desk.teacherAssignmentSessionId : undefined
  applyDeletedTeacherTombstone(desk, desk.teacher)
  desk.teacherAssignmentSessionId = deletedSessionId
}

// 「その日の既存コマを処分する」机1つ分の共通処理（オーナー確定 2026-08-02 の裁定を1か所に集約）。
// 使う側は2つ:
//   - 丸ごと振替の Phase A（振替先の既存コマ）… メモも消す／消した通常の per-student 抑止キーも積む
//   - その日の生徒を全コマ削除（handleClearStudentsOnDate）… 講師とメモは残す／抑止は呼び出し側の row-scan のみ
// 在庫会計は権威関数 reconcileHolidayDeskStockReturns へ委譲（includeRegularLessons:false 固定）:
//   在庫から出したコマ（振替・ストック由来の講習）=未消化へ返す／通常・体験・増コマ・手動追加=返さず希望回数−1。
// ⚠️「返す」と「希望回数−1」を同時にやってはいけない（returnedEntryIds で −1 を飛ばす）。
export type DayDeskDisposalCounts = {
  clearedEntryCount: number
  returnedEntryCount: number
  clearedRegularCount: number
  clearedTrialCount: number
  clearedExtraCount: number
  clearedManualCount: number
  clearedMemoCount: number
  returnedMakeupCount: number
  returnedLectureCount: number
}

/**
 * 休日設定で、そのコマに残っている「編集」で科目だけ変えたテンプレの通常授業（席・出欠記録〔休み・振無休・出席・別の日へ動かした移動元〕）のテンプレの科目の
 * 振替の抑止を立てる（INV-06・2026-11-07 兄弟監査・ensureTemplateSubjectMakeupSuppression を通す）。休日設定は席の授業を今の科目（国）で未消化へ返し、
 * 未消化の計算はテンプレ行（数）からその日の休日の自動発生を立てるので、修正前に科目を変えた授業（抑止なし）を外さずに休日にすると 1 コマが 国 と 数 の 2 件、
 * 別の日へ動かしてから元の日を休日にすると 0 のはずが 数 の 1 件になっていた（オーナー確定「その時コマ表に入っていた科目で数える」）。
 * ★今の科目の台帳・抑止には触れない（返却は reconcileHolidayDeskStockReturns の仕事）。表示専用の holiday 記録は見ない（前の休日設定で返し終えた）。
 * ★休日解除（computeHolidayReleaseRestoration）では外さない: 席へ戻るのは 国 の授業なので、抑止が残るのが「科目がテンプレと違えば抑止 1 件」の規則どおり
 *   （「編集」でテンプレの科目へ戻したとき applyStudentEdit が外す）。
 * ★moved の記録にも積むが、今の科目とは別のキー（テンプレの科目）なので collectClearedDayMakeupSuppressions の moved のガード（INV 監査 2026-08-29）とぶつからない。
 */
export function collectHolidayTemplateSubjectSuppressions(params: {
  cell: SlotCell
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { cell, resolveStockId } = params
  let next = params.suppressedMakeupOrigins
  for (const desk of cell.desks) {
    for (const student of desk.lesson?.studentSlots ?? []) {
      if (student) next = ensureTemplateSubjectMakeupSuppression(next, student, cell.dateKey, cell.slotNumber, resolveStockId)
    }
    for (const statusEntry of desk.statusSlots ?? []) {
      if (!statusEntry || statusEntry.status === 'holiday') continue
      next = ensureTemplateSubjectMakeupSuppression(next, buildStudentEntryFromStatus(statusEntry), cell.dateKey, cell.slotNumber, resolveStockId)
    }
  }
  return next
}

// INV-06(Issue #58): 「その日の生徒を全コマ削除」で処分する通常授業の振替抑制(suppressedMakeupOrigins)を集める。
// 処分の裁定(v1.5.464)は「通常授業＝返さず希望回数−1(＝もうやらない)」なのに、その後この日を休日設定すると
// 休日振替の自動計算(computeAutomaticShortageOrigins)が**盤面ではなくテンプレを根拠に**振替を積み直し、
// 同じ1コマに「希望回数−1」と「未消化振替+1」が両方かかっていた(5週目を空けたい運用を直接妨げる)。
// 1コマずつの「削除」(handleDeleteStudent)が抑制を積むのと同じ扱いへ対称化する。
// ★時限つきで積む: 同じ生徒×科目の**欠席済み origin**(mark-absent が台帳へ確定済み＝未消化に立っている)を、
//   時限なし抑制(＝その日付を丸ごと落とすワイルドカード)で巻き込んで消さないため。
// ★absent の記録には積まない: その1コマの在庫は既に台帳に立っており、抑制すると立っている在庫が消える(誤減)。
// ★moved の記録にも積まない(INV監査 2026-08-29): moved の会計は**移動先の振替コマ**が持つ。移動先を休みに
//   すると算出復元(collectAbsentMakeupOrigins)が移動元日の origin を立てるが、ここで移動元日に抑制を積むと
//   その origin まで消える(誤減)。積まなくても #58 の狙いは崩れない: 休日設定の自動 origin は、盤面に残る
//   移動先の振替コマが消化(usedOriginDates)として打ち消すため中立になる。
//   attended/振無休の通常授業は「実施済み・振替なしで処理済み」なので、休日設定の自動計算が
//   積み直すべきでない＝抑制を積む。
// ★「全コマ削除→コマを足し直して休み」は順序方式(v1.5.459・後にやった操作が勝つ)のまま:
//   休み(handleMarkStudentAbsent)側の clearMakeupOrigins が同じ(日付,時限)の抑制を解除するので振替に入る。
// disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に呼ぶこと。
export function collectClearedDayMakeupSuppressions(params: {
  cell: SlotCell
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { cell, resolveStockId } = params
  let next = params.suppressedMakeupOrigins
  const appendSuppression = (studentLike: StudentEntry) => {
    const stockKey = buildMakeupStockKey(resolveStockId(studentLike), studentLike.subject)
    // 抑制は自動計算 origin(computeAutomaticShortageOrigins が**テンプレ行の時限**つきで積む)に当てるものなので、
    // 時限も「テンプレ上の元の時限」で積む。同日移動した通常授業は盤面の時限がテンプレとズレるため、
    // sameDayMoveSourceLabel("… 5限")の元時限を優先する(取れなければ現在のコマの時限=非移動ならテンプレと同じ)。
    // 現在の時限で積むと抑制トークンが自動 origin と一致せず、Issue #58 のバグが同日移動の授業でだけ残る。
    const templateSlotNumber = parseOriginSlotNumberFromLabel(studentLike.sameDayMoveSourceLabel) ?? cell.slotNumber
    next = appendMakeupOrigin(
      next,
      stockKey,
      resolveOriginalRegularDate(studentLike, cell.dateKey),
      templateSlotNumber,
    )
    // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）も、後の休日設定でテンプレの科目が湧かない（重ねない）。
    next = ensureTemplateSubjectMakeupSuppression(next, studentLike, cell.dateKey, cell.slotNumber, resolveStockId)
  }
  for (const desk of cell.desks) {
    // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)も元は通常授業なので、通常授業と同じく積む。
    for (const student of desk.lesson?.studentSlots ?? []) {
      if (!student || (student.lessonType !== 'regular' && !isStockNeutralEditedMakeup(student))) continue
      appendSuppression(student)
    }
    for (const statusEntry of desk.statusSlots ?? []) {
      if (!statusEntry || (statusEntry.lessonType !== 'regular' && !isStockNeutralEditedMakeup(statusEntry))) continue
      if (statusEntry.status === 'absent') continue // mark-absent が台帳へ確定済み(抑制すると立っている在庫が消える)
      if (statusEntry.status === 'moved') continue // 会計は移動先の振替コマが持つ(抑制すると移動先を休みにした算出 origin まで消える)
      if (statusEntry.status === 'holiday') continue // 休日設定で在庫へ返却済みの表示専用記録(抑制すると返した在庫が消える)
      appendSuppression(buildStudentEntryFromStatus(statusEntry))
    }
  }
  return next
}

export function disposeDayDeskEntries(params: {
  desk: DeskCell
  cellDateKey: string
  cellSlotNumber: number
  ledgers: HolidayStockLedgers
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  ledgerOriginDatesByKey: Record<string, string[]>
  /** 消した通常授業の per-student 抑止キーも積むか（丸ごと振替=true／全コマ削除は呼び出し側の row-scan のみ）。 */
  suppressClearedRegularOccurrences?: boolean
  /** メモも消すか（丸ごと振替=true・移送内容で上書きするため／全コマ削除=false・講師とメモは残す）。 */
  clearMemoSlots?: boolean
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
}): {
  ledgers: HolidayStockLedgers
  nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  nextSuppressedRegularLessonOccurrences: string[]
  counts: DayDeskDisposalCounts
} {
  const {
    desk, cellDateKey, cellSlotNumber, managedStudentByAnyName, resolveDisplayName, resolveStockId,
    ledgerOriginDatesByKey, suppressClearedRegularOccurrences = false, clearMemoSlots = false,
  } = params

  const counts: DayDeskDisposalCounts = {
    clearedEntryCount: 0,
    returnedEntryCount: 0,
    clearedRegularCount: 0,
    clearedTrialCount: 0,
    clearedExtraCount: 0,
    clearedManualCount: 0,
    clearedMemoCount: 0,
    returnedMakeupCount: 0,
    returnedLectureCount: 0,
  }

  const result = reconcileHolidayDeskStockReturns({
    desk,
    cellDateKey,
    cellSlotNumber,
    ledgers: params.ledgers,
    managedStudentByAnyName,
    resolveDisplayName,
    resolveStockId,
    ledgerOriginDatesByKey,
    includeRegularLessons: false,
  })
  const returnedIds = new Set(result.returnedEntryIds)
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  let nextSuppressed = params.suppressedRegularLessonOccurrences

  // studentSlots(未出欠) と statusSlots(出欠済み) の両方を同じ規則で処分する。
  // ★片方だけ走査するとそちらの会計が漏れる（INV-06 の再発温床。両方走査を必ず維持する）。
  const entries: Array<StudentEntry | StudentStatusEntry> = []
  for (const student of desk.lesson?.studentSlots ?? []) {
    if (student) entries.push(student)
  }
  for (const statusEntry of desk.statusSlots ?? []) {
    if (!statusEntry) continue
    // 【INV-05/INV-06・2026-09-16 監査で是正・moved も対象】**会計を持たない表示専用の記録は処分対象にしない**。
    //   holiday … 休日設定の時点で在庫へ返却済み。ここで更に「削除された授業」として希望回数 −1 すると、
    //             同じ1コマが二重に処分される（休日設定 → 休日解除 → 全コマ削除 で再現）。
    //   moved   … 会計は移動先の振替コマが持つ。移動元マーカーを −1 すると、移動しただけで予定数が減る
    //             （D4 で振替元日の全机に moved が並ぶため露出が増えるが、**機能フラグ OFF の経路にも
    //             元からあったバグ**＝別日D&D後にその日を全コマ削除すると同じことが起きていた）。
    // ★counts(件数)にも adjustments(予定/希望数)にも suppressed(再マージ抑止)にも入れない。
    //   記録そのものは下の `desk.statusSlots = undefined` で消える（処分操作の従来どおりの挙動）。
    if (statusEntry.status === 'holiday' || statusEntry.status === 'moved') continue
    entries.push(statusEntry)
  }

  for (const entry of entries) {
    counts.clearedEntryCount += 1
    if (returnedIds.has(entry.id)) {
      counts.returnedEntryCount += 1
      if (entry.lessonType === 'special') counts.returnedLectureCount += 1
      else counts.returnedMakeupCount += 1
      continue
    }
    // 在庫へ返さなかった分だけ希望回数を−1（manualAdded は関数内でスキップされる）。
    nextScheduleCountAdjustments = appendDeletedStudentScheduleCountAdjustment(nextScheduleCountAdjustments, entry, cellDateKey)
    if (entry.lessonType === 'regular') {
      counts.clearedRegularCount += 1
      if (suppressClearedRegularOccurrences) {
        nextSuppressed = appendSuppressedRegularLessonOccurrences(nextSuppressed, resolveSuppressedRegularLessonOccurrenceKeys(entry as StudentEntry, cellDateKey, cellSlotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }))
      }
    } else if (entry.lessonType === 'trial') {
      counts.clearedTrialCount += 1
    } else if (entry.lessonType === 'extra') {
      // 増コマは消去のみ・未消化へ入れない（オーナー指示 2026-08-02）。
      counts.clearedExtraCount += 1
    } else {
      counts.clearedManualCount += 1
    }
  }

  if (clearMemoSlots) {
    counts.clearedMemoCount += (desk.memoSlots ?? []).filter((memo) => memo != null && memo !== '').length
    desk.memoSlots = undefined
  }
  desk.lesson = undefined
  desk.statusSlots = undefined

  return {
    ledgers: result.ledgers,
    nextScheduleCountAdjustments,
    nextSuppressedRegularLessonOccurrences: nextSuppressed,
    counts,
  }
}

/**
 * 日付メニュー「生徒を空にする」（handleClearStudentsOnDate）の本体（純関数・2026-11-07 にハンドラから挙動不変で切り出し・入力は変えない）。
 * 会計（INV-06・2026-08-02 オーナー確定）: 在庫から出したコマ（振替・ストック由来の講習）は未消化へ返す／通常・体験・増コマ・手動追加は返さず回数 −1
 * （disposeDayDeskEntries）。処分した通常授業の振替の抑止（collectClearedDayMakeupSuppressions・Issue #58）と、テンプレの通常授業を再マージで
 * 置き直さない抑止キー（予定行の row-scan・collectManagedOccurrenceSuppressionsForDate）を積む。
 */
export function computeClearStudentsOnDate(params: {
  weeks: SlotCell[][]
  dateKey: string
  ledgers: HolidayStockLedgers
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  suppressedMakeupOrigins: MakeupOriginMap
  suppressedRegularLessonOccurrences: string[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  ledgerOriginDatesByKey: Record<string, string[]>
  /** 機能フラグ templateDiffApply の教室だけ true（丸ごと振替の付け替えの日の扱い）。省略＝OFF（本番の教室の答えは変えない）。 */
  templateOriginRules?: boolean
}): {
  nextWeeks: SlotCell[][]
  ledgers: HolidayStockLedgers
  nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  nextSuppressedRegularLessonOccurrences: string[]
  clearedCount: number
  returnedCount: number
} {
  const { dateKey } = params
  const nextWeeks = cloneWeeks(params.weeks)
  let clearedCount = 0
  let returnedCount = 0
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  // Issue #58(INV-06): 処分した通常授業が後からの休日設定(テンプレ根拠の自動計算)で振替に積み直されないよう、
  // 単発削除と同じ振替抑制を積む(詳細は collectClearedDayMakeupSuppressions のコメント)。
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)
  let clearLedgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.ledgers.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.ledgers.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.ledgers.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.ledgers.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.ledgers.fallbackMakeupStudents },
  }

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey !== dateKey) continue
      // 抑制の収集は disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に行う。
      nextSuppressedMakeupOrigins = collectClearedDayMakeupSuppressions({
        cell,
        suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
        resolveStockId: params.resolveStockId,
      })
      for (const desk of cell.desks) {
        // 処分の裁定は丸ごと振替(Phase A)と**同一の共通関数**へ委譲する（判定を2か所に分散させない）。
        // 在庫会計はさらに休日設定と同じ権威関数へ委譲され、違いは includeRegularLessons だけ:
        // 休日設定＝教室都合で全部返す／全コマ削除・丸ごと振替＝在庫由来だけ返す。
        // この経路は**講師とメモを残す**ので clearMemoSlots は false、通常授業の抑止は下の row-scan が担う。
        const disposal = disposeDayDeskEntries({
          desk,
          cellDateKey: cell.dateKey,
          cellSlotNumber: cell.slotNumber,
          ledgers: clearLedgers,
          scheduleCountAdjustments: nextScheduleCountAdjustments,
          suppressedRegularLessonOccurrences: [],
          managedStudentByAnyName: params.managedStudentByAnyName,
          resolveDisplayName: params.resolveDisplayName,
          resolveStockId: params.resolveStockId,
          ledgerOriginDatesByKey: params.ledgerOriginDatesByKey,
          suppressClearedRegularOccurrences: false,
          clearMemoSlots: false,
        })
        clearLedgers = disposal.ledgers
        nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
        clearedCount += disposal.counts.clearedEntryCount
        returnedCount += disposal.counts.returnedEntryCount
      }
    }
  }

  // Suppress managed regular lessons so the overlay doesn't re-place them
  // (row-scan の実体は丸ごと振替と共有の collectManagedOccurrenceSuppressionsForDate へ一本化。
  //  休日解除側 :7703 の同型ループは講師在籍フィルタが1行多い意図的な差があるため残している)。
  // ★丸ごと振替の付け替え（段 4・フラグ ON の教室だけ）の移動先 D' を空にしたら、予定行の削除記録は**移動元 D の日付**で積む
  //   （2026-11-07 オーナー指示「直して」・選択「戻さない」・INV-03/INV-12）。D' には D の曜日のテンプレを展開していて、その展開は D の日付の削除記録でしか外れない
  //   （buildAppliedManagedPostFreezeCells）。D' の日付で積むと、空にした D のテンプレの生徒（展開した授業・作成で D から移したその生徒自身の授業も §2-2 の根拠が
  //   消えて）が再マージ・テンプレ保存で D' に戻っていた。D' の日付では積まない（組がある間は効かず、解除の後に D' 自身のテンプレを消す＝resolveSuppressedRegularLessonOccurrenceKey の
  //   監査 要修正-B と同じ）。組を解除しても D の授業は D に戻らない（v1.5.706 の D' での削除と同じ）。D と D' は同じ曜日なので予定行は同じ。
  //   在庫・回数は上の disposeDayDeskEntries のまま（付け替えの授業は振替＝ふだんの日の移動由来の振替と同じく未消化へ返す）。
  // ★移動元 D を空にしたときは予定行の削除記録を積まない（兄弟監査 2026-11-07）。D のテンプレの授業は D' に展開していて D には無い（D は「休)」の記録だけ）。
  //   D の日付で積むと D' の付け替えの授業が会計なしで消えていた（「対象の生徒はいませんでした」と出るのに D' が空になる）。ふだんの日に別の日へ動かした授業の
  //   移動元を空にしても移動先の授業が残るのと同じ。D に後から置いた手入力は上の disposeDayDeskEntries がふだんどおり処分する。
  const pairOnDate = params.templateOriginRules ? findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey) : null
  const nextSuppressedRegularLessonOccurrences = pairOnDate?.role === 'source'
    ? params.suppressedRegularLessonOccurrences
    : collectManagedOccurrenceSuppressionsForDate({
      dateKey: pairOnDate?.role === 'target' ? pairOnDate.sourceDateKey : dateKey,
      students: params.students,
      regularLessons: params.regularLessons,
      suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    })

  return {
    nextWeeks,
    ledgers: clearLedgers,
    nextScheduleCountAdjustments,
    nextSuppressedMakeupOrigins,
    nextSuppressedRegularLessonOccurrences,
    clearedCount,
    returnedCount,
  }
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

function locateTemplatePendingBoardDesk(weeks: SlotCell[][], cellId: string, deskId: string) {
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

function replaceTemplatePendingBoardDesk(weeks: SlotCell[][], location: { weekIndex: number; cellIndex: number; deskIndex: number }, nextDesk: DeskCell) {
  return weeks.map((week, weekIndex) => (weekIndex !== location.weekIndex ? week : week.map((cell, cellIndex) => (
    cellIndex !== location.cellIndex ? cell : { ...cell, desks: cell.desks.map((desk, deskIndex) => (deskIndex === location.deskIndex ? nextDesk : desk)) }
  ))))
}

function liveTemplatePendingStudents(lesson: DeskLesson | undefined): StudentEntry[] {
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

export type ComputePendingLowerStudentMoveResult =
  | { status: 'blocked'; message: string }
  | { status: 'cancelled'; message: string }
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][]; nextTemplatePendingDesks: TemplatePendingDeskMap; collapsed: boolean }

/**
 * 保留の下段の生徒を別の机の空いた席へ移す（Q26-3「移動」）。実移動は盤面の computeStudentMove に委譲する
 * （別日なら振替化・同日なら同日移動の印＝既存の移動と同じ形）。そのために下段を一時的に机の中身として見せた盤面を作り、
 * 移動後に元の机（上段・机の出欠記録・メモ・講師）をそのまま戻す。
 *  - 移動先: 開校コマ・保留でない机（Q26-5）・生徒のいない席（入れ替えは不可）。同じコマに同じ生徒が生きていれば止める（INV-12）。
 *  - 下段には移動元の印（moved）を残さない（下段は盤面専用で、1 行に戻るとき表示専用の記録は捨てる＝Q28-3）。
 *  - 通常授業の抑止キーは積まない: 下段の通常授業は新テンプレに無い（あれば上段にいる）ので、積むと上段の同じ生徒×科目を
 *    再マージが消してしまう。
 *  - 下段に生きている生徒がいなくなれば 1 行へ戻す（戻せなければ 2 行のまま）。
 */
export function computePendingLowerStudentMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  /** 移動先の検査に使う表示中の週（開校判定を当てたもの）。 */
  cells: SlotCell[]
  templatePendingDesks: TemplatePendingDeskMap
  source: { cellId: string; deskId: string; lowerIndex: number }
  cellId: string
  deskIndex: number
  studentIndex: number
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
}): ComputePendingLowerStudentMoveResult {
  const found = findTemplatePendingDeskEntry(params.templatePendingDesks, params.source.cellId, params.source.deskId)
  const sourceLocation = locateTemplatePendingBoardDesk(params.weeks, params.source.cellId, params.source.deskId)
  const lowerStudent = found?.entry.lower.lesson?.studentSlots[params.source.lowerIndex] ?? null
  if (!found || !sourceLocation || !lowerStudent) return { status: 'cancelled', message: '移動する下段の生徒が見つかりませんでした。' }

  const targetViewCell = params.cells.find((cell) => cell.id === params.cellId)
  const targetViewDesk = targetViewCell?.desks[params.deskIndex]
  if (!targetViewCell || !targetViewDesk) return { status: 'cancelled', message: '移動先の机が見つかりませんでした。' }
  if (!targetViewCell.isOpenDay) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.closedCell }
  const landingBlock = resolveTemplatePendingLandingBlock(params.templatePendingDesks, targetViewCell, params.deskIndex, null, params.studentIndex)
  if (landingBlock) return { status: 'blocked', message: landingBlock }
  if (targetViewDesk.lesson?.studentSlots[params.studentIndex]) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.lowerMoveNeedsEmptySeat }

  // INV-12: 実際の盤面（上段を含む）で同じコマに同じ生徒が生きていないか。
  const targetRealCell = params.weeks.flat().find((cell) => cell.id === params.cellId)
  const resolveComparableKey = (student: StudentEntry) => resolveStockComparableStudentKey(student, params.managedStudentByAnyName, params.resolveBoardStudentDisplayName)
  // INV-12（2026-11-07）: 下段の生徒は盤面の席（weeks）に居ないので、授業 ID で除外しない（同じ ID の同じ生徒が上段・別の机に居ても素通りした）。
  //   移動先の席は上で空きを確かめてあるので、除外する席も無い（computeStudentMove の席での除外と同じ考え方）。
  const duplicate = targetRealCell ? findDuplicateStudentInCellByKey(targetRealCell, resolveComparableKey(lowerStudent), resolveComparableKey, []) : null
  if (duplicate) return { status: 'blocked', message: `同コマにすでに${params.resolveBoardStudentDisplayName(duplicate.name)}が組まれているため移動できません。` }

  // 同じ保留の机の上段の空席へ戻す（regression-reviewer H-1・2026-10-02・INV-02 / INV-13 / INV-06）。
  // 席単位化（Q34-12）で、下段の無い席（上段 [T, 空]・下段 [A, 空] の席 2）への「手入力データを移動」が着地ガードを通るようになった。
  // 下の「下段を一時的に机の中身にして computeStudentMove」の経路は、移動後に元の机を上段で上書きするため、同じ机では移した生徒が消えていた。
  // 同じ机は computeStudentMove を通さず、上段のその席に下段の生徒を置き、下段から外して合流規則で 1 行へ戻す。
  if (params.cellId === params.source.cellId && targetViewDesk.id === params.source.deskId) {
    const upperDesk = sourceLocation.desk
    if (upperDesk.lesson?.studentSlots[params.studentIndex]) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.lowerMoveNeedsEmptySeat }
    // テンプレの管理授業に同居させると再マージで落ちる生徒（別日移動の通常授業）は置かない（Q34-3 と同じ条件）。
    if (upperDesk.lesson && isTemplateManagedLesson(upperDesk.lesson) && !shouldSeatSurviveRemerge(lowerStudent, sourceLocation.cell.dateKey)) {
      return { status: 'blocked', message: '別日から移した通常授業はテンプレの机に置けません。「下段(手入力)を採用する」を選んでください。' }
    }
    const slots = [...(upperDesk.lesson?.studentSlots ?? [null, null])] as [StudentEntry | null, StudentEntry | null]
    slots[params.studentIndex] = { ...lowerStudent }
    const nextLesson: DeskLesson = upperDesk.lesson ? { ...upperDesk.lesson, studentSlots: slots } : { ...found.entry.lower.lesson!, studentSlots: slots }
    const nextDesk = alignTeacherIdentityWithRemerge({ ...upperDesk, lesson: nextLesson })
    const nextWeeks = replaceTemplatePendingBoardDesk(params.weeks, sourceLocation, nextDesk)
    const { nextEntry } = removeTemplatePendingLowerStudents(found.entry, [params.source.lowerIndex])
    const updatedMap = { ...params.templatePendingDesks, [found.key]: nextEntry }
    const settled = settleTemplatePendingDesk({ weeks: nextWeeks, templatePendingDesks: updatedMap, key: found.key })
    const movedLabel = `${params.resolveBoardStudentDisplayName(lowerStudent.name)} を同じ机の生徒${params.studentIndex + 1}の席へ戻しました。`
    if (settled.status === 'collapsed') {
      return { status: 'moved', message: `${movedLabel}${settled.teacherPending ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : '保留の机は 1 行に戻しました。'}`, nextWeeks: settled.nextWeeks, nextTemplatePendingDesks: settled.nextTemplatePendingDesks, collapsed: true }
    }
    return {
      status: 'moved',
      message: settled.status === 'kept' ? `${movedLabel}${describeTemplatePendingCollapseFailure(settled.reason)}` : `${movedLabel}${isTemplatePendingTeacherOnly(nextEntry.lower) ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : ''}`,
      nextWeeks,
      nextTemplatePendingDesks: updatedMap,
      collapsed: false,
    }
  }

  // 下段を一時的に机の中身として見せる（id は盤面と衝突しない一時 id にする）。
  const temporaryId = `${lowerStudent.id}__template_pending_lower_move`
  const surfacedLowerLesson: DeskLesson = {
    ...found.entry.lower.lesson!,
    studentSlots: found.entry.lower.lesson!.studentSlots.map((student, index) => (
      student ? { ...student, ...(index === params.source.lowerIndex ? { id: temporaryId } : {}) } : null
    )) as [StudentEntry | null, StudentEntry | null],
  }
  const surfacedDesk: DeskCell = { ...sourceLocation.desk, lesson: surfacedLowerLesson }
  delete surfacedDesk.statusSlots
  delete surfacedDesk.memoSlots
  const surfacedWeeks = replaceTemplatePendingBoardDesk(params.weeks, sourceLocation, surfacedDesk)

  const result = computeStudentMove({
    weeks: surfacedWeeks,
    weekIndex: params.weekIndex,
    cells: surfacedWeeks[params.weekIndex] ?? [],
    movingStudentId: temporaryId,
    cellId: params.cellId,
    deskIndex: params.deskIndex,
    studentIndex: params.studentIndex,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    managedStudentByAnyName: params.managedStudentByAnyName,
    resolveBoardStudentDisplayName: params.resolveBoardStudentDisplayName,
    // templateOriginRules は渡さない（従来どおり）。保留の机はフラグ ON の教室だけの経路だが、true にすると同じ日の中のテンプレの授業の移動が
    // 抑止キーを積まなくなる（isSameDayTemplateMove）＝下段に戻ったテンプレの授業を動かしたときの挙動が変わるので、ここでは決めない（2026-11-07 報告）。
    // 抑止キーの権威関数は一時 id（`…__template_pending_lower_move`）からテンプレの科目を読まないので、フラグ OFF 側の 2 本目は出ない。
  })
  if (result.status !== 'moved') return result

  // 元の机（上段・出欠記録・メモ・講師）をそのまま戻し、移した生徒の id を元に戻す。
  let nextWeeks = replaceTemplatePendingBoardDesk(result.nextWeeks, sourceLocation, sourceLocation.desk)
  nextWeeks = nextWeeks.map((week) => week.map((cell) => (cell.id !== params.cellId ? cell : {
    ...cell,
    desks: cell.desks.map((desk) => (!desk.lesson?.studentSlots.some((student) => student?.id === temporaryId) ? desk : {
      ...desk,
      lesson: { ...desk.lesson, studentSlots: desk.lesson.studentSlots.map((student) => (student?.id === temporaryId ? { ...student, id: lowerStudent.id } : student)) as [StudentEntry | null, StudentEntry | null] },
    })),
  })))

  const { nextEntry } = removeTemplatePendingLowerStudents(found.entry, [params.source.lowerIndex])
  const updatedMap = { ...params.templatePendingDesks, [found.key]: nextEntry }
  const settled = settleTemplatePendingDesk({ weeks: nextWeeks, templatePendingDesks: updatedMap, key: found.key })
  if (settled.status === 'collapsed') {
    return { status: 'moved', message: `${result.message}${settled.teacherPending ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : '保留の机は 1 行に戻しました。'}`, nextWeeks: settled.nextWeeks, nextTemplatePendingDesks: settled.nextTemplatePendingDesks, collapsed: true }
  }
  return {
    status: 'moved',
    message: settled.status === 'kept' ? `${result.message}${describeTemplatePendingCollapseFailure(settled.reason)}` : `${result.message}${isTemplatePendingTeacherOnly(nextEntry.lower) ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : ''}`,
    nextWeeks,
    nextTemplatePendingDesks: updatedMap,
    collapsed: false,
  }
}

/**
 * 下段の生徒の移動（Q26-3）の着地が出席不可提出コマかを確かめる対象（通常の移動の collectStudentMoveLandingPlacements と同じ形）。
 * 下段の移動は空いた席へだけ（入れ替え無し）なので、対象は移す生徒 1 人だけ。同じコマの中の移動（別の机）は対象にしない
 * （通常の移動と同じ・同じ時限なので出席可否は変わらない）。確認ダイアログ・黄色化は呼び出し側の confirmReopenForPlacements。
 */
export function collectPendingLowerMoveLandingPlacements(params: {
  weeks: SlotCell[][]
  cells: SlotCell[]
  templatePendingDesks: TemplatePendingDeskMap
  source: { cellId: string; deskId: string; lowerIndex: number }
  cellId: string
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
}): ReopenPlacementCheck[] {
  const found = findTemplatePendingDeskEntry(params.templatePendingDesks, params.source.cellId, params.source.deskId)
  const student = found?.entry.lower.lesson?.studentSlots[params.source.lowerIndex] ?? null
  const sourceCell = params.weeks.flat().find((cell) => cell.id === params.source.cellId)
  const targetCell = params.cells.find((cell) => cell.id === params.cellId)
  if (!student || !sourceCell || !targetCell) return []
  if (sourceCell.dateKey === targetCell.dateKey && sourceCell.slotNumber === targetCell.slotNumber) return []
  const byName = params.managedStudentByAnyName.get(student.name) ?? params.managedStudentByAnyName.get(params.resolveBoardStudentDisplayName(student.name))
  return [{
    managedStudentId: student.managedStudentId || byName?.id || null,
    displayName: params.resolveBoardStudentDisplayName(student.name),
    dateKey: targetCell.dateKey,
    slotNumber: targetCell.slotNumber,
  }]
}

export function computeWholeDayTransfer(params: {
  weeks: SlotCell[][]
  sourceDateKey: string
  targetDateKey: string
  manualMakeupAdjustments: MakeupOriginMap
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  suppressedRegularLessonOccurrences: string[]
  /** 振替抑制。振替先で処分する通常授業に全コマ削除(Issue #58)と同じ抑制を積んで返す(Issue #59・2026-08-29 オーナー確定)。 */
  suppressedMakeupOrigins: MakeupOriginMap
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  students: StudentRow[]
  teachers: TeacherRow[]
  regularLessons: RegularLessonRow[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /** 台帳 origin（collectMakeupOriginDatesByKey・includeAbsentMakeupOrigins:false 版）。全コマ削除と同じものを渡す。 */
  ledgerOriginDatesByKey: Record<string, string[]>
  /**
   * D4(オーナー確定 2026-09-16・機能フラグ transferSourceRestDisplay): 振替元の**通常授業**の生徒ごとに
   * 移動元記録(moved マーカー)を残すか。別日D&D(computeStudentMove)と**同じ形・同じ範囲**
   * (通常授業だけ。振替/講習/増コマ/体験は残さない)。
   * ★在庫会計は不変（moved は会計を持たない＝「移送側は在庫中立」の INV-06 マトリクスがそのまま通る）。
   * ★既知の副作用(仕様): 記録が残った日は cellsHaveStatusEntries で再度の丸ごと振替がブロックされる。
   *   解除は記録ごとの「休)表示解除」。
   * 既定 false ＝ 従来どおり振替元に何も残さない。
   */
  leaveSourceRestMarkers?: boolean
  /**
   * 決定記録 48（2026-10-25・spec-template-behavior §H Q42・機能フラグ templateDiffApply の教室だけ渡す）:
   * 振替先に室長が置いていた**体験・増コマ・手動追加（通常）**を消さず、移送後のコマの空き席へずらし（講師あり → なし・机番号順）、
   * 空き席が無ければ**同じ机番号の机の下段（保留・緑）**に残す（wholeDayTransferDisplaced.ts）。テンプレ由来の通常は従来どおり消して −1、
   * 振替・講習は従来どおり未消化へ。null / 省略＝従来どおり（本番 3 教室＝フラグ OFF の挙動は不変）。
   * 振替元・振替先に保留がある日は呼び出し側が事前に止める（Q31）ので、このマップに振替先の机のキーは無い前提（あっても新しい席を取り合わない）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 下段を作った日時（ISO）。省略時は現在時刻。テストの決定性のため。 */
  createdAt?: string
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
}): ComputeWholeDayTransferResult {
  const {
    weeks, sourceDateKey, targetDateKey, students, teachers, regularLessons,
    managedStudentByAnyName, resolveDisplayName, resolveStockId, ledgerOriginDatesByKey,
    leaveSourceRestMarkers = false,
  } = params
  const keepDisplacedLessons = params.templatePendingDesks != null

  if (sourceDateKey === targetDateKey) {
    return { status: 'blocked', message: '同じ日へは振替できません。別の日付を選んでください。' }
  }

  const nextWeeks = cloneWeeks(weeks)
  const flatCells = nextWeeks.flat()
  const sourceCells = flatCells.filter((cell) => cell.dateKey === sourceDateKey)
  const targetCells = flatCells.filter((cell) => cell.dateKey === targetDateKey)
  if (sourceCells.length === 0) return { status: 'blocked', message: `振替元 ${sourceDateKey} は表示範囲外です。` }
  if (targetCells.length === 0) return { status: 'blocked', message: `振替先 ${targetDateKey} は表示範囲外です。` }

  if (cellsHaveStatusEntries(sourceCells)) {
    return { status: 'blocked', message: '振替元に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  }
  if (cellsHaveStatusEntries(targetCells)) {
    return { status: 'blocked', message: '振替先に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  }
  if (!cellsHaveTransferableContent(sourceCells)) {
    return { status: 'blocked', message: '振替元の日に移動できるコマがありません。' }
  }

  // コマ構成(時限×机数)の1対1対応が取れない日は無言の部分移送になるため事前にブロックする
  // (deskCount は通常正規化されるが、この純関数は生 weeks を受けるので防御的に検査する)。
  const targetCellBySlot = new Map(targetCells.map((cell) => [cell.slotNumber, cell]))
  for (const sourceCell of sourceCells) {
    if (!cellsHaveTransferableContent([sourceCell])) continue
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell || targetCell.desks.length < sourceCell.desks.length) {
      return { status: 'blocked', message: '振替元と振替先のコマ構成（時限・机数）が一致しないため丸ごと振替できません。' }
    }
  }

  const summary: WholeDayTransferSummary = {
    movedStudentCount: 0,
    movedTeacherCount: 0,
    movedMemoCount: 0,
    clearedRegularCount: 0,
    clearedTrialCount: 0,
    clearedExtraCount: 0,
    clearedManualCount: 0,
    clearedMemoCount: 0,
    clearedTeacherCount: 0,
    returnedMakeupCount: 0,
    returnedLectureCount: 0,
  }

  let ledgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.fallbackMakeupStudents },
  }
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  let nextSuppressed = [...params.suppressedRegularLessonOccurrences]
  // Issue #59(2026-08-29 オーナー確定): 振替先で処分する通常授業には全コマ削除(Issue #58)と同じ振替抑制を積む。
  // 積まないと、振替先の日を後から休日設定したとき自動計算(テンプレ根拠)が処分済み通常授業の振替を
  // 積み直し「希望−1」と「振替+1」が二重にかかる(§4-2 の「全コマ削除と同一裁定」を抑制まで対称化)。
  // 振替元には積まない: 移送された振替コマの消化が自動 origin を打ち消して中立(#58 の moved スキップと同じ構図)。
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)

  // 決定記録 48: 振替先の体験・増コマ・手動追加は処分の前に机から取り出しておく（Phase C の後で置き直す）。
  // 取り出した分は disposeDayDeskEntries を通らない＝件数にも −1 にも抑制にも入らない（消していないので当然）。
  // 2026-10-27（tp-62 のメモ欄・オーナー指示「メモも消えないようにして」）: 振替先の席のメモも同じく取り出して置き直す
  // （取り出した分は clearMemoSlots の「消去: メモ」に数えない）。フラグ OFF は従来どおり消す。
  const displacedByCellId = new Map<string, WholeDayTransferDisplacedStudent[]>()
  const displacedMemosByCellId = new Map<string, WholeDayTransferDisplacedMemo[]>()
  if (keepDisplacedLessons) {
    for (const cell of targetCells) {
      const displaced = extractWholeDayTransferDisplacedStudents(cell)
      if (displaced.length > 0) displacedByCellId.set(cell.id, displaced)
      const memos = extractWholeDayTransferDisplacedMemos(cell)
      if (memos.length > 0) displacedMemosByCellId.set(cell.id, memos)
    }
  }

  // Phase A: 振替先の既存コマを処分（「その日の生徒を全コマ削除」と**同一の共通関数**へ委譲）。
  for (const cell of targetCells) {
    // 抑制の収集は disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に行う(全コマ削除と同順)。
    nextSuppressedMakeupOrigins = collectClearedDayMakeupSuppressions({
      cell,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      resolveStockId,
    })
    for (const desk of cell.desks) {
      const disposal = disposeDayDeskEntries({
        desk,
        cellDateKey: cell.dateKey,
        cellSlotNumber: cell.slotNumber,
        ledgers,
        scheduleCountAdjustments: nextScheduleCountAdjustments,
        suppressedRegularLessonOccurrences: nextSuppressed,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
        ledgerOriginDatesByKey,
        // 丸ごと振替は移送内容で上書きするのでメモも消し、消した通常の抑止キーも積む。
        suppressClearedRegularOccurrences: true,
        clearMemoSlots: true,
        templateOriginRules: params.templateOriginRules,
      })
      ledgers = disposal.ledgers
      nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
      nextSuppressed = disposal.nextSuppressedRegularLessonOccurrences
      summary.clearedRegularCount += disposal.counts.clearedRegularCount
      summary.clearedTrialCount += disposal.counts.clearedTrialCount
      summary.clearedExtraCount += disposal.counts.clearedExtraCount
      summary.clearedManualCount += disposal.counts.clearedManualCount
      summary.clearedMemoCount += disposal.counts.clearedMemoCount
      summary.returnedMakeupCount += disposal.counts.returnedMakeupCount
      summary.returnedLectureCount += disposal.counts.returnedLectureCount
    }
  }

  // Phase B: 再マージ抑止の row-scan を両日に適用（先=消去した通常の復活防止／元=空いた日への再配置防止）。
  nextSuppressed = collectManagedOccurrenceSuppressionsForDate({ dateKey: sourceDateKey, students, regularLessons, suppressedRegularLessonOccurrences: nextSuppressed })
  nextSuppressed = collectManagedOccurrenceSuppressionsForDate({ dateKey: targetDateKey, students, regularLessons, suppressedRegularLessonOccurrences: nextSuppressed })
  // テンプレ足場講師の再付与も両日で止める（オーナー指示 2026-08-03: 振替先に「その日のテンプレ講師」が
  // 湧くと振替元と同じ表示にならない。振替元も「空のまま残す」確定仕様どおり湧かせない）。
  nextSuppressed = appendSuppressedRegularLessonOccurrence(nextSuppressed, buildTemplateTeacherSuppressionKey(sourceDateKey))
  nextSuppressed = appendSuppressedRegularLessonOccurrence(nextSuppressed, buildTemplateTeacherSuppressionKey(targetDateKey))

  // Phase C: 机ブロック移送（slotNumber×机位置で1対1）。
  const movedTeacherNames = new Set<string>()
  const clearedTeacherNames = new Set<string>()
  for (const sourceCell of sourceCells) {
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell) continue
    for (let deskIndex = 0; deskIndex < sourceCell.desks.length; deskIndex += 1) {
      const srcDesk = sourceCell.desks[deskIndex]
      const dstDesk = targetCell.desks[deskIndex]
      if (!srcDesk || !dstDesk) continue

      const srcTeacherBlock = extractDeskTeacherBlock(srcDesk)
      // 講師の居ない行の机の埋め草「講師未割当」は講師ではない(2026-11-07・INV-01 / INV-02): 移す講師にも消える講師にも数えず、
      // 振替先へ手置きの講師として固定しない(振替元が埋め草の机は「振替元机は講師なし」と同じ扱い)。
      const srcTeacherName = hasRealDeskTeacher(srcTeacherBlock.teacher) ? srcTeacherBlock.teacher.trim() : ''
      const dstTeacherName = hasRealDeskTeacher(dstDesk.teacher) ? dstDesk.teacher.trim() : ''

      // 振替先に元からいた講師は上書きで消える(破壊的操作なので確認ダイアログで人数を開示する)。
      if (dstTeacherName && dstTeacherName !== srcTeacherName) clearedTeacherNames.add(dstTeacherName)
      if (srcTeacherName) {
        applyDeskTeacherBlock(dstDesk, srcTeacherBlock)
        // lesson の無い机の非manual講師は再マージで消えるため manual 固定（v1.5.349 ガードと同型）。
        if (!dstDesk.manualTeacher) dstDesk.manualTeacher = true
        // 講師名から id を補完（講師日程の二重表示防止・computeTeacherMove と同型）。
        backfillDeskTeacherAssignmentId(dstDesk, teachers)
        movedTeacherNames.add(srcTeacherName)
      } else if (dstTeacherName) {
        // 素の空にすると再マージ/講師日程反映で復活するため tombstone。
        applyDeletedTeacherTombstone(dstDesk, dstTeacherName)
      }

      if (srcDesk.memoSlots?.some((memo) => memo != null && memo !== '')) {
        dstDesk.memoSlots = [...srcDesk.memoSlots] as [string | null, string | null]
        summary.movedMemoCount += srcDesk.memoSlots.filter((memo) => memo != null && memo !== '').length
      }

      // D4: 振替元に残す移動元記録(moved)。**講師 tombstone を打つ前**に作る(記録の teacherName は
      // 「振替元でその授業を担当していた講師」＝移送前の名前でなければならない)。
      const sourceRestMarkers: Array<{ studentIndex: number; entry: StudentStatusEntry }> = []

      // 生徒のいない空 lesson シェルは移送しない(daymove_* の空 lesson を振替先に作らない)。
      if (srcDesk.lesson?.studentSlots.some((student) => student != null)) {
        const srcLesson = srcDesk.lesson
        const movedSlots = srcLesson.studentSlots.map((student, studentIndex) => {
          if (!student) return null
          // 移送した通常の元コマは抑止（computeStudentMove と同じ。変換前の student で判定する）。
          nextSuppressed = appendSuppressedRegularLessonOccurrences(nextSuppressed, resolveSuppressedRegularLessonOccurrenceKeys(student, sourceCell.dateKey, sourceCell.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }))
          summary.movedStudentCount += 1
          // D4(2026-09-16): 振替元に「休)→ 先」を出すための移動元記録。**通常授業だけ**(D3 と同じ範囲。
          // 振替/講習/増コマ/体験の別日移動は元に何も残さないのが従来からの仕様)。
          // ★事前ブロック(cellsHaveStatusEntries)により振替元の statusSlots は必ず空なので、
          //   Issue #57 の「上書きで出欠記録が消える(displaced)」はここでは起きない。
          if (leaveSourceRestMarkers && student.lessonType === 'regular') {
            sourceRestMarkers.push({
              studentIndex,
              // 丸ごと振替が作った記録の印（決定記録 46・Q40-9 が 1 対 1 の組と見なす根拠。1 コマ D&D の記録には付けない）。
              entry: {
                ...buildMovedSourceStatusEntry({
                  student,
                  sourceCell,
                  sourceDesk: srcDesk,
                  destinationDateKey: targetCell.dateKey,
                  destinationSlotNumber: targetCell.slotNumber,
                }),
                wholeDayTransfer: true,
              },
            })
          }
          // 通常→振替変換（元日+時限を焼く）。元の通常授業日へ戻る振替は通常へ復帰。他種別は素通し。
          return prepareStudentForMove(student, sourceCell.dateKey, sourceCell.slotNumber, targetCell.dateKey)
        }) as [StudentEntry | null, StudentEntry | null]
        dstDesk.lesson = {
          // managed_* の id のまま移すと isManagedLesson 扱いになり再マージに触られるため、移動 lesson として
          // 新しい決定的 id を振る（buildMovedLesson と同じ発想）。振替元は空になるので重複しない。
          id: `daymove_${sourceCell.dateKey}_${sourceCell.slotNumber}_${deskIndex}`,
          warning: srcLesson.warning,
          note: srcLesson.note === '管理データ反映' ? undefined : srcLesson.note,
          studentSlots: movedSlots,
        }
      }

      // 振替元の机は空にする。講師がいた机は tombstone（空の営業日のまま残す仕様・復活防止）。
      srcDesk.lesson = undefined
      srcDesk.memoSlots = undefined
      // D4: 空にしたあとで移動元記録を置く(lesson を消す前に置くと setDeskStudentStatus の結果が
      // 直後の lesson=undefined と噛み合わず読みにくいため、順序をここに固定する)。
      for (const marker of sourceRestMarkers) {
        setDeskStudentStatus(srcDesk, marker.studentIndex, marker.entry)
      }
      if (srcTeacherName) {
        applyDeletedTeacherTombstone(srcDesk, srcTeacherName)
      }
    }
  }
  summary.movedTeacherCount = movedTeacherNames.size
  summary.clearedTeacherCount = clearedTeacherNames.size

  // Phase D（決定記録 48）: 取り出しておいた体験・増コマ・手動追加を、移送後のコマへ置き直す（元の机の空き席 → 別の机の空き席 → 同じ机番号の下段）。
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  if (keepDisplacedLessons && nextTemplatePendingDesks) {
    const createdAt = params.createdAt ?? new Date().toISOString()
    const outcomes: ReturnType<typeof placeWholeDayTransferDisplacedStudents>['outcomes'] = []
    const memoOutcomes: WholeDayTransferDisplacedMemoOutcome[] = []
    for (const cell of targetCells) {
      const displaced = displacedByCellId.get(cell.id)
      if (!displaced || displaced.length === 0) continue
      const placed = placeWholeDayTransferDisplacedStudents({ cell, displaced, pendingDesks: nextTemplatePendingDesks, sourceDateKey, targetDateKey, createdAt })
      nextTemplatePendingDesks = placed.nextPendingDesks
      outcomes.push(...placed.outcomes)
      // 下段にも入らなかった分（理論上は起きない）は従来どおり処分して件数に出す（黙って消さない）。
      for (const item of placed.overflow) {
        const disposal = disposeDayDeskEntries({
          desk: { id: `${cell.id}_displaced_overflow_${item.deskIndex}_${item.seatIndex}`, teacher: '', lesson: { id: `overflow_${item.deskIndex}_${item.seatIndex}`, studentSlots: item.seatIndex === 0 ? [item.student, null] : [null, item.student] } },
          cellDateKey: cell.dateKey,
          cellSlotNumber: cell.slotNumber,
          ledgers,
          scheduleCountAdjustments: nextScheduleCountAdjustments,
          suppressedRegularLessonOccurrences: nextSuppressed,
          managedStudentByAnyName,
          resolveDisplayName,
          resolveStockId,
          ledgerOriginDatesByKey,
          suppressClearedRegularOccurrences: true,
          templateOriginRules: params.templateOriginRules,
        })
        ledgers = disposal.ledgers
        nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
        nextSuppressed = disposal.nextSuppressedRegularLessonOccurrences
        summary.clearedRegularCount += disposal.counts.clearedRegularCount
        summary.clearedTrialCount += disposal.counts.clearedTrialCount
        summary.clearedExtraCount += disposal.counts.clearedExtraCount
        summary.clearedManualCount += disposal.counts.clearedManualCount
      }
    }
    // メモは授業の置き直しの後（授業が先に空き席を取る）。同じ順（元の席 → 別の机 → 同じ机番号の下段）。
    for (const cell of targetCells) {
      const memos = displacedMemosByCellId.get(cell.id)
      if (!memos || memos.length === 0) continue
      const placed = placeWholeDayTransferDisplacedMemos({ cell, memos, pendingDesks: nextTemplatePendingDesks, sourceDateKey, targetDateKey, createdAt })
      nextTemplatePendingDesks = placed.nextPendingDesks
      memoOutcomes.push(...placed.outcomes)
      // 下段にも入らなかったメモ（理論上は起きない）は黙って消さず、消去の件数に出す。
      summary.clearedMemoCount += placed.overflow.length
    }
    summary.displaced = summarizeWholeDayTransferDisplaced(outcomes, memoOutcomes)
  }

  return {
    status: 'transferred',
    nextWeeks,
    summary,
    nextManualMakeupAdjustments: ledgers.manualMakeupAdjustments,
    nextSuppressedMakeupOrigins,
    nextFallbackMakeupStudents: ledgers.fallbackMakeupStudents,
    nextManualLectureStockCounts: ledgers.manualLectureStockCounts,
    nextManualLectureStockOrigins: ledgers.manualLectureStockOrigins,
    nextFallbackLectureStockStudents: ledgers.fallbackLectureStockStudents,
    nextSuppressedRegularLessonOccurrences: nextSuppressed,
    nextScheduleCountAdjustments,
    ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}),
  }
}

// ============================================================================
// 段 4: 丸ごと振替の付け替え（docs/spec-template-conflict-v2.md §3・機能フラグ templateDiffApply の教室だけ・4-1〜4-9）
//
// 正本は「D → D'」の組 1 本（wholeDayTransferPair.ts・抑止キーに相乗り）。組を作る／消す操作は次の 3 手だけで、テンプレの授業そのものは
// 共通の管理セルの準備（applyWholeDayTransferPairsToManagedWeek）が組から毎回展開する（個々の振替を正本にしない）:
//   1. D の手入力（出自＝手入力の生徒・メモ・手置き講師）を D' の同じ時限・同じ机番号・同じ席へ移す（1 コマの別日移動と同じ形・在庫中立）。
//      D' のその席に手入力（生徒・メモ・手置き講師）があれば実行不可（手入力どうしは重ねない＝消さない・動かさない）。
//   2. 組を抑止キーへ足す（解除は外す）。
//   3. D と D' のセルだけにテンプレの差分反映（computeTemplateDiffApply・第 2 版の規則）と再マージの重ね合わせを当てる。D' のテンプレ由来の授業は
//      D のテンプレに置き直され（D' 自身のテンプレは消去・在庫に入れない・決定記録 2）、D' の手入力と重なる席は 2 行（§2-1・4-6）。D は空になり
//      「休)」の記録が付く。
// ★在庫台帳・希望回数の補正は一切触らない（付け替えは在庫中立・4-5）。出欠記録が D・D' にあれば今どおり実行不可（記録を消す下流操作にしない）。
// ============================================================================

export type WholeDayTransferPairSummary = {
  /** D' に展開した D のテンプレの生徒の数（付け替え後の盤面・上段＋下段）。 */
  expandedStudentCount: number
  /** D から D' へ移した手入力（生徒・メモ）の数。 */
  movedManualCount: number
  /** D' から外れた D' 自身のテンプレの生徒の数（消去・在庫に入れない）。解除では外れた付け替えの生徒の数。 */
  removedTargetTemplateCount: number
  /** 新しく 2 行（保留）になった机の数。 */
  pendingCount: number
}

export type ComputeWholeDayTransferPairResult =
  | { status: 'transferred'; nextWeeks: SlotCell[][]; nextSuppressedRegularLessonOccurrences: string[]; nextTemplatePendingDesks: TemplatePendingDeskMap; summary: WholeDayTransferPairSummary }
  | { status: 'blocked'; message: string }

type WholeDayTransferPairParams = {
  weeks: SlotCell[][]
  sourceDateKey: string
  targetDateKey: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  templatePendingDesks: TemplatePendingDeskMap
  /** 2 行（保留）を作った日時（ISO）。テストの決定性のため。 */
  createdAt?: string
}

function countLiveStudentsOnDate(weeks: SlotCell[][], pendingDesks: TemplatePendingDeskMap, dateKey: string, predicate: (student: StudentEntry) => boolean) {
  let count = 0
  for (const cell of weeks.flat()) {
    if (cell.dateKey !== dateKey) continue
    for (const desk of cell.desks) {
      for (const student of desk.lesson?.studentSlots ?? []) if (student && predicate(student)) count += 1
      for (const student of pendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower.lesson?.studentSlots ?? []) if (student && predicate(student)) count += 1
    }
  }
  return count
}

// 組を足した／外した後の D・D' のセルへ、テンプレの差分反映と再マージの重ね合わせを当てる（作成と解除で共通）。
function settleWholeDayTransferPairDates(params: Omit<WholeDayTransferPairParams, 'createdAt'> & { createdAt: string }) {
  const dates = new Set([params.sourceDateKey, params.targetDateKey])
  const effectiveStartDate = params.sourceDateKey < params.targetDateKey ? params.sourceDateKey : params.targetDateKey
  const templateCells = buildTemplateDiffTemplateCells({
    weeks: params.weeks, classroomSettings: params.classroomSettings, teachers: params.teachers, students: params.students, regularLessons: params.regularLessons,
    effectiveStartDate, suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
  }).filter((entry) => dates.has(entry.applied.dateKey))
  const teacherAliases = buildTeacherAliasResolver(params.teachers)
  const diff = computeTemplateDiffApply({
    weeks: params.weeks, templateCells, effectiveStartDate, suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    pendingDesks: params.templatePendingDesks, createdAt: params.createdAt, teacherAliases, slotFilter: null,
    wholeDayTransferSettlement: { originDatesByKey: {}, scheduleCountAdjustments: [] },
    isTeacherOnRest: buildTemplateTeacherRestPredicate(params.weeks, teacherAliases) ?? undefined,
  })
  const suppressed = [...params.suppressedRegularLessonOccurrences, ...diff.addedSuppressedRegularLessonOccurrences.filter((key) => !params.suppressedRegularLessonOccurrences.includes(key))]
  const slotFilter: TemplateDiffSlotFilter = { slotKeys: new Set(), fullDates: dates }
  const wholeDayPairTargetRecords = buildWholeDayPairTargetRecordLookup(diff.nextWeeks, suppressed, diff.nextPendingDesks)
  const nextWeeks = settleWholeDayPairBlockedRecords(diff.nextWeeks.map((week) => (week.some((cell) => dates.has(cell.dateKey))
    ? settleTemplateDiffWeekWithRemerge(week, { ...params, suppressedRegularLessonOccurrences: suppressed, effectiveStartDate, slotFilter, templateOriginRules: { pendingDesks: diff.nextPendingDesks }, wholeDayPairTargetRecords })
    : week)), suppressed, buildWholeDayPairTargetBlockResolver(diff.nextPendingDesks))
  return { nextWeeks, nextPendingDesks: diff.nextPendingDesks, suppressed }
}

function resolveWholeDayTransferPairRangeBlock(params: Pick<WholeDayTransferPairParams, 'weeks' | 'classroomSettings'>, sourceDateKey: string, targetDateKey: string): string | null {
  const freezeDate = params.classroomSettings.templateFreezeBeforeDate ?? ''
  if (freezeDate && (sourceDateKey < freezeDate || targetDateKey < freezeDate)) {
    return `テンプレの反映日（${freezeDate}）より前の日は丸ごと振替できません。`
  }
  const flat = params.weeks.flat()
  if (!flat.some((cell) => cell.dateKey === sourceDateKey)) return `振替元 ${sourceDateKey} は表示範囲外です。`
  if (!flat.some((cell) => cell.dateKey === targetDateKey)) return `振替先 ${targetDateKey} は表示範囲外です。`
  return null
}

/**
 * Issue #87（INV-01・2026-11-12 オーナー決定「作る前に止める」・spec-template-conflict-v2 §3・§9-28）: 丸ごと振替の作成／解除の結果の盤面で、
 * そのコマ（日付×時限）の同じ講師が**新しく** 2 机以上になるコマを挙げる（操作の前から 2 机だった分は数えない＝この操作が作った形だけ）。
 * 同じ講師かは講師の一意の権威 isTeacherElsewhereInCell（表示名・講師 ID・呼び名の対応表）で見る。講師として数えるのは本物の講師の机だけ
 * （hasRealDeskTeacher: 空欄・埋め草「講師未割当」・休みの記録だけの机〔講師欄は空〕・削除記録〔講師欄は空〕は数えない）。保留の下段の講師は数えない（INV-13）。
 */
export function collectNewDuplicateTeachersInCells(beforeWeeks: SlotCell[][], afterWeeks: SlotCell[][], dateKeys: readonly string[], teachers: TeacherRow[]) {
  const aliases = buildTeacherAliasResolver(teachers)
  const dates = new Set(dateKeys)
  const realTeacherDesks = (cell: SlotCell | undefined) => (cell?.desks ?? []).filter((desk) => hasRealDeskTeacher(desk.teacher))
  // 机の id に使わない値を渡す＝その机自身も数える（isTeacherElsewhereInCell は渡した id の机を除く）。
  const countSameTeacher = (desks: DeskCell[], teacher: DeskCell) => desks.filter((desk) => isTeacherElsewhereInCell({ desks: [desk] }, '\u0000', teacher, aliases)).length
  const beforeBySlot = new Map(beforeWeeks.flat().filter((cell) => dates.has(cell.dateKey)).map((cell) => [`${cell.dateKey}_${cell.slotNumber}`, cell]))
  const found: Array<{ dateKey: string; slotNumber: number; teacher: string }> = []
  for (const cell of afterWeeks.flat()) {
    if (!dates.has(cell.dateKey)) continue
    const desks = realTeacherDesks(cell)
    const listed: DeskCell[] = []
    for (const desk of desks) {
      if (listed.some((other) => countSameTeacher([other], desk) > 0)) continue
      const afterCount = countSameTeacher(desks, desk)
      if (afterCount < 2) continue
      listed.push(desk)
      if (afterCount > countSameTeacher(realTeacherDesks(beforeBySlot.get(`${cell.dateKey}_${cell.slotNumber}`)), desk)) {
        found.push({ dateKey: cell.dateKey, slotNumber: cell.slotNumber, teacher: desk.teacher.trim() })
      }
    }
  }
  return found.sort((left, right) => dateKeys.indexOf(left.dateKey) - dateKeys.indexOf(right.dateKey) || left.slotNumber - right.slotNumber)
}

/** Issue #87: 丸ごと振替の作成（create）／解除（release）の結果で同じ講師が 1 コマに 2 机になるなら止める理由の文。ならなければ null。dateKeys の先頭が文の主の日。 */
function resolveWholeDayTransferPairDuplicateTeacherBlock(beforeWeeks: SlotCell[][], afterWeeks: SlotCell[][], dateKeys: [string, string], teachers: TeacherRow[], mode: 'create' | 'release'): string | null {
  const found = collectNewDuplicateTeachersInCells(beforeWeeks, afterWeeks, dateKeys, teachers)
  if (found.length === 0) return null
  const [mainDateKey] = dateKeys
  if (mode === 'release') {
    // 手直し 1（主セッション 2026-11-12）: 解除では片方の X は振替先に居て、もう片方は室長が振替元の日にあとから置いた X。何を外せばよいかを文に出す。
    const releaseListed = found.map((entry) => `講師 ${entry.teacher} が${entry.dateKey === mainDateKey ? '振替元' : '振替先'}の ${formatTemplateDiffMonthDay(entry.dateKey)} ${entry.slotNumber}限`)
    const releaseWhere = `${releaseListed.slice(0, 3).join('、')}${releaseListed.length > 3 ? `（ほか ${releaseListed.length - 3} か所）` : ''}`
    return `丸ごと振替を解除できません。${releaseWhere}に居ます（同じ講師を 2 つの机に置けません）。振替元の日に後から置いた講師を外してから、解除してください。`
  }
  const listed = found.map((entry) => `${entry.dateKey === mainDateKey ? '' : `${entry.dateKey} の `}${entry.slotNumber}限（講師 ${entry.teacher}）`)
  const where = `${listed.slice(0, 3).join('・')}${listed.length > 3 ? ` ほか ${listed.length - 3} か所` : ''}`
  // 文の形は同じ番号の机どうしの重なりで止める文（「振替先 D' の … ため丸ごと振替できません。」）にそろえる。
  return `振替先 ${mainDateKey} の ${where}で同じ講師が 2 つの机に居る形になるため、丸ごと振替できません（同じ講師を 1 コマの 2 つの机に置けません）。どちらかの講師を片づけてからやり直してください。`
}

export function computeWholeDayTransferPair(params: WholeDayTransferPairParams): ComputeWholeDayTransferPairResult {
  const { sourceDateKey, targetDateKey } = params
  if (sourceDateKey === targetDateKey) return { status: 'blocked', message: '同じ日へは振替できません。別の日付を選んでください。' }
  // 4-1（オーナー決定 2026-11-05）: 振替先は振替元と同じ曜日だけ。
  const weekdayBlock = resolveWholeDayTransferPairWeekdayBlock(sourceDateKey, targetDateKey)
  if (weekdayBlock) return { status: 'blocked', message: weekdayBlock }
  const rangeBlock = resolveWholeDayTransferPairRangeBlock(params, sourceDateKey, targetDateKey)
  if (rangeBlock) return { status: 'blocked', message: rangeBlock }
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    const existing = findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey)
    if (existing) return { status: 'blocked', message: `${dateKey} はすでに丸ごと振替（${existing.sourceDateKey} → ${existing.targetDateKey}）に使われています。先にその丸ごと振替を解除してください。` }
  }
  // 以前の形の丸ごと振替（日単位の足場講師の抑止が残る日）は段 5 で作り直すまで手入力として残す（§7）。重ねると規則がぶつかるので止める。
  const legacyDates = collectTemplateTeacherSuppressedDates(params.suppressedRegularLessonOccurrences)
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    if (legacyDates.has(dateKey)) return { status: 'blocked', message: `${dateKey} には以前の形の丸ごと振替が残っているため、丸ごと振替できません。` }
  }
  if (isClosedDate(targetDateKey, params.classroomSettings)) return { status: 'blocked', message: `振替先 ${targetDateKey} は休日です。先に営業日にしてから実行してください。` }
  const flat = params.weeks.flat()
  const sourceCells = flat.filter((cell) => cell.dateKey === sourceDateKey)
  const targetCells = flat.filter((cell) => cell.dateKey === targetDateKey)
  if (cellsHaveStatusEntries(sourceCells)) return { status: 'blocked', message: '振替元に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  if (cellsHaveStatusEntries(targetCells)) return { status: 'blocked', message: '振替先に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    const pendingBlock = resolveTemplatePendingDateBlockReason(params.templatePendingDesks, params.weeks, dateKey, '丸ごと振替')
    if (pendingBlock) return { status: 'blocked', message: pendingBlock }
  }
  const targetCellBySlot = new Map(targetCells.map((cell) => [cell.slotNumber, cell]))
  for (const sourceCell of sourceCells) {
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell || targetCell.desks.length < sourceCell.desks.length) {
      return { status: 'blocked', message: '振替元と振替先のコマ構成（時限・机数）が一致しないため丸ごと振替できません。' }
    }
  }

  // 1. D の手入力を D' の同じ席へ（重なれば実行不可）。
  const nextWeeksBase = cloneWeeks(params.weeks)
  const nextFlat = nextWeeksBase.flat()
  const pairCells = nextFlat.filter((cell) => cell.dateKey === sourceDateKey).map((sourceCell) => ({ sourceCell, targetCell: nextFlat.find((cell) => cell.dateKey === targetDateKey && cell.slotNumber === sourceCell.slotNumber) }))
  const conflicts: string[] = []
  for (const { sourceCell, targetCell } of pairCells) {
    if (!targetCell) continue
    sourceCell.desks.forEach((srcDesk, deskIndex) => {
      const dstDesk = targetCell.desks[deskIndex]
      if (!dstDesk) return
      const where = `${sourceCell.slotNumber}限 ${deskIndex + 1}机目`
      const dstManualAt = (seat: number) => {
        const occupant = dstDesk.lesson?.studentSlots[seat]
        return Boolean((occupant && resolveStudentOriginOnDate(occupant, targetDateKey) === 'manual') || (dstDesk.memoSlots?.[seat] ?? '').trim())
      }
      for (const seat of [0, 1]) {
        const student = srcDesk.lesson?.studentSlots[seat]
        const memo = (srcDesk.memoSlots?.[seat] ?? '').trim()
        const hasManual = Boolean(student && resolveStudentOriginOnDate(student, sourceDateKey) === 'manual') || Boolean(memo)
        if (hasManual && dstManualAt(seat)) conflicts.push(where)
      }
      if (isManualOriginDeskTeacher(srcDesk) && isManualOriginDeskTeacher(dstDesk) && srcDesk.teacher.trim() !== dstDesk.teacher.trim()) conflicts.push(`${where}の講師`)
    })
  }
  if (conflicts.length > 0) {
    const listed = [...new Set(conflicts)]
    return { status: 'blocked', message: `振替先 ${targetDateKey} の ${listed.slice(0, 3).join('・')}${listed.length > 3 ? ` ほか ${listed.length - 3} か所` : ''} に手入力の授業・メモ・講師があり、振替元の手入力と同じ席になるため丸ごと振替できません。どちらかを先に動かしてください。` }
  }
  let movedManualCount = 0
  for (const { sourceCell, targetCell } of pairCells) {
    if (!targetCell) continue
    sourceCell.desks.forEach((srcDesk, deskIndex) => {
      const dstDesk = targetCell.desks[deskIndex]
      if (!dstDesk) return
      for (const seat of [0, 1] as const) {
        const student = srcDesk.lesson?.studentSlots[seat]
        if (student && srcDesk.lesson && resolveStudentOriginOnDate(student, sourceDateKey) === 'manual') {
          const slots = [dstDesk.lesson?.studentSlots[0] ?? null, dstDesk.lesson?.studentSlots[1] ?? null] as [StudentEntry | null, StudentEntry | null]
          // §9-20: 解除で D の元の席へ戻すため、移したことと移す前の形（prepareStudentForMove が書き換える項目）を控える。
          const restore = Object.fromEntries(WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS.filter((field) => student[field] !== undefined).map((field) => [field, student[field]]))
          slots[seat] = { ...prepareStudentForMove(student, sourceDateKey, sourceCell.slotNumber, targetDateKey), origin: 'manual', wholeDayPairMovedFrom: { dateKey: sourceDateKey, slotNumber: targetCell.slotNumber, deskIndex, seat, lessonId: srcDesk.lesson.id, restore } }
          dstDesk.lesson = { ...(dstDesk.lesson ?? { id: `daymove_${sourceDateKey}_${sourceCell.slotNumber}_${deskIndex}` }), studentSlots: slots }
          const remaining = [...srcDesk.lesson.studentSlots] as [StudentEntry | null, StudentEntry | null]
          remaining[seat] = null
          srcDesk.lesson = remaining[0] || remaining[1] ? { ...srcDesk.lesson, studentSlots: remaining } : undefined
          movedManualCount += 1
        }
        const memo = srcDesk.memoSlots?.[seat]
        if (srcDesk.memoSlots && memo != null && memo.trim()) {
          const dstMemos = [dstDesk.memoSlots?.[0] ?? null, dstDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
          dstMemos[seat] = memo
          dstDesk.memoSlots = dstMemos
          const movedMemoFrom = [dstDesk.wholeDayPairMovedMemoFrom?.[0] ?? null, dstDesk.wholeDayPairMovedMemoFrom?.[1] ?? null] as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
          movedMemoFrom[seat] = { dateKey: sourceDateKey, text: memo }
          dstDesk.wholeDayPairMovedMemoFrom = movedMemoFrom
          const srcMemos = [srcDesk.memoSlots[0] ?? null, srcDesk.memoSlots[1] ?? null] as [string | null, string | null]
          srcMemos[seat] = null
          srcDesk.memoSlots = srcMemos[0] || srcMemos[1] ? srcMemos : undefined
          movedManualCount += 1
        }
      }
      if (isManualOriginDeskTeacher(srcDesk)) {
        const originalBlock = extractDeskTeacherBlock(srcDesk)
        applyDeskTeacherBlock(dstDesk, originalBlock)
        if (!dstDesk.manualTeacher) dstDesk.manualTeacher = true
        backfillDeskTeacherAssignmentId(dstDesk, params.teachers)
        dstDesk.wholeDayPairMovedTeacherFrom = {
          dateKey: sourceDateKey, teacher: dstDesk.teacher, ...(dstDesk.teacherAssignmentTeacherId ? { teacherId: dstDesk.teacherAssignmentTeacherId } : {}),
          block: Object.fromEntries(Object.entries(originalBlock).filter(([, value]) => value !== undefined)) as NonNullable<DeskCell['wholeDayPairMovedTeacherFrom']>['block'],
        }
        applyDeskTeacherBlock(srcDesk, { teacher: '' })
      }
    })
  }

  // 2. 組を足す → 3. D・D' のセルにテンプレの差分反映と再マージを当てる。
  const removedTargetTemplateCount = countLiveStudentsOnDate(params.weeks, params.templatePendingDesks, targetDateKey, (student) => resolveStudentOriginOnDate(student, targetDateKey) === 'template')
  const withPair = appendWholeDayTransferPair(params.suppressedRegularLessonOccurrences, { sourceDateKey, targetDateKey })
  const settled = settleWholeDayTransferPairDates({ ...params, weeks: nextWeeksBase, suppressedRegularLessonOccurrences: withPair, createdAt: params.createdAt ?? new Date().toISOString() })
  const expandedStudentCount = countLiveStudentsOnDate(settled.nextWeeks, settled.nextPendingDesks, targetDateKey, isWholeDayPairExpandedStudent)
  if (expandedStudentCount === 0 && movedManualCount === 0) return { status: 'blocked', message: '振替元の日に移動できる授業がありません。' }
  // Issue #87（INV-01・2026-11-12 オーナー決定「作る前に止める」・spec-template-conflict-v2 §3・§9-28）: 上の重なりの検査は同じ番号の机どうししか見ない。
  // D の手置き講師 X が D' の同じ時限の別の机にも居ると、作成の結果で X が 2 机になっていた。結果の盤面（差分反映＋再マージの後）で新しく 2 机になるなら作らない。
  const duplicateBlock = resolveWholeDayTransferPairDuplicateTeacherBlock(params.weeks, settled.nextWeeks, [targetDateKey, sourceDateKey], params.teachers, 'create')
  if (duplicateBlock) return { status: 'blocked', message: duplicateBlock }
  return {
    status: 'transferred',
    nextWeeks: settled.nextWeeks,
    nextSuppressedRegularLessonOccurrences: settled.suppressed,
    nextTemplatePendingDesks: settled.nextPendingDesks,
    summary: {
      expandedStudentCount,
      movedManualCount,
      removedTargetTemplateCount,
      pendingCount: Object.keys(settled.nextPendingDesks).filter((key) => !(key in params.templatePendingDesks)).length,
    },
  }
}

/** 段 4: 丸ごと振替の付け替えを解除する（組を消すと D へ戻る・D' に出欠記録があれば止める）。D' の手入力は残す（D' 自身のテンプレと重なる席は 2 行）。 */
export function computeWholeDayTransferPairRelease(params: Omit<WholeDayTransferPairParams, 'sourceDateKey' | 'targetDateKey'> & { dateKey: string }): ComputeWholeDayTransferPairResult {
  const pair = findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, params.dateKey)
  if (!pair) return { status: 'blocked', message: `${params.dateKey} は丸ごと振替の日ではありません。` }
  const rangeBlock = resolveWholeDayTransferPairRangeBlock(params, pair.sourceDateKey, pair.targetDateKey)
  if (rangeBlock) return { status: 'blocked', message: rangeBlock }
  const flat = params.weeks.flat()
  const targetCells = flat.filter((cell) => cell.dateKey === pair.targetDateKey)
  const pendingRecordOnTarget = targetCells.some((cell) => cell.desks.some((desk) => params.templatePendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower.statusSlots?.some((entry) => entry != null)))
  if (cellsHaveNonDerivedStatusEntries(targetCells) || pendingRecordOnTarget) {
    return { status: 'blocked', message: `振替先 ${pair.targetDateKey} に出欠記録（出席・休み・振無休など）があるため、丸ごと振替を解除できません。出欠を解除してから実行してください。` }
  }
  const nextWeeksBase = cloneWeeks(params.weeks).map((week) => week.map((cell) => (cell.dateKey === pair.sourceDateKey ? stripWholeDayPairDerivedRecords(cell) : cell)))
  // §9-20（オーナー決定 2026-11-05）: 作成で D から D' へ移した手入力（印 wholeDayPairMovedFrom）だけ D の元の席へ戻す。D' で後から置いた手入力は残す。
  const returnBlock = returnWholeDayPairMovedManuals(nextWeeksBase, pair, params.templatePendingDesks)
  if (returnBlock) return { status: 'blocked', message: returnBlock }
  const removedTargetTemplateCount = countLiveStudentsOnDate(params.weeks, params.templatePendingDesks, pair.targetDateKey, isWholeDayPairExpandedStudent)
  const withoutPair = removeWholeDayTransferPair(params.suppressedRegularLessonOccurrences, pair)
  const settled = settleWholeDayTransferPairDates({ ...params, sourceDateKey: pair.sourceDateKey, targetDateKey: pair.targetDateKey, weeks: nextWeeksBase, suppressedRegularLessonOccurrences: withoutPair, createdAt: params.createdAt ?? new Date().toISOString() })
  // Issue #87 の兄弟（INV-01）: 作成で移した手置き講師を D へ戻すとき、D の同じ時限の別の机にあとから同じ講師を置いていると 2 机になる。作成と同じ考えで止める。
  const duplicateBlock = resolveWholeDayTransferPairDuplicateTeacherBlock(params.weeks, settled.nextWeeks, [pair.sourceDateKey, pair.targetDateKey], params.teachers, 'release')
  if (duplicateBlock) return { status: 'blocked', message: duplicateBlock }
  return {
    status: 'transferred',
    nextWeeks: settled.nextWeeks,
    nextSuppressedRegularLessonOccurrences: settled.suppressed,
    nextTemplatePendingDesks: settled.nextPendingDesks,
    summary: {
      expandedStudentCount: 0,
      movedManualCount: 0,
      removedTargetTemplateCount,
      pendingCount: Object.keys(settled.nextPendingDesks).filter((key) => !(key in params.templatePendingDesks)).length,
    },
  }
}

const WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS = ['origin', 'lessonType', 'makeupSourceDate', 'makeupSourceLabel', 'sameDayMoveSourceDate', 'sameDayMoveSourceLabel'] as const

// §9-20: 解除で、作成時に D から D' へ移した手入力（生徒・メモ・手置き講師）を D の同じ時限・同じ机・同じ席へ戻す（weeks をその場で書き換える）。
// 戻す席が埋まっている・保留の下段に移っている ときは戻さず理由を返す（盤面は呼び出し側が捨てる）。
function returnWholeDayPairMovedManuals(weeks: SlotCell[][], pair: WholeDayTransferPair, pendingDesks: TemplatePendingDeskMap): string | null {
  const flat = weeks.flat()
  for (const targetCell of flat.filter((cell) => cell.dateKey === pair.targetDateKey)) {
    const sourceCell = flat.find((cell) => cell.dateKey === pair.sourceDateKey && cell.slotNumber === targetCell.slotNumber)
    for (const [deskIndex, dstDesk] of targetCell.desks.entries()) {
      const lower = pendingDesks[buildTemplatePendingDeskKey(targetCell.id, dstDesk.id)]?.lower
      if (lower?.lesson?.studentSlots.some((student) => student?.wholeDayPairMovedFrom?.dateKey === pair.sourceDateKey)) {
        return `振替先 ${pair.targetDateKey} の ${targetCell.slotNumber}限 ${deskIndex + 1}机目の緑の下の行に、振替元から移した授業があるため解除できません。先に緑の机を 1 行にしてください。`
      }
      const srcDesk = sourceCell?.desks[deskIndex]
      // 再監査 要修正-1・-2: 戻すのは「移したときの位置・中身のまま」のものだけ（D' の中で動かした・並べ替えた授業、D' で書き換えたメモ、
      // 替えた講師は D' に残す＝違う席・違う中身を D へ持っていかない）。
      const movedSeats = [0, 1].filter((seat) => {
        const marker = dstDesk.lesson?.studentSlots[seat]?.wholeDayPairMovedFrom
        if (marker?.dateKey !== pair.sourceDateKey) return false
        return (marker.slotNumber === undefined || marker.slotNumber === targetCell.slotNumber) && (marker.deskIndex === undefined || marker.deskIndex === deskIndex) && (marker.seat === undefined || marker.seat === seat)
      })
      const movedMemoSeats = [0, 1].filter((seat) => {
        const marker = dstDesk.wholeDayPairMovedMemoFrom?.[seat]
        return marker?.dateKey === pair.sourceDateKey && (dstDesk.memoSlots?.[seat] ?? '') === marker.text
      })
      const teacherMarker = dstDesk.wholeDayPairMovedTeacherFrom
      const movedTeacher = teacherMarker?.dateKey === pair.sourceDateKey && dstDesk.teacher.trim() !== '' && dstDesk.teacher === teacherMarker.teacher
        && (dstDesk.teacherAssignmentTeacherId ?? '') === (teacherMarker.teacherId ?? '')
      for (const seat of [0, 1]) {
        const student = dstDesk.lesson?.studentSlots[seat]
        if (!student?.wholeDayPairMovedFrom || student.wholeDayPairMovedFrom.dateKey !== pair.sourceDateKey || movedSeats.includes(seat)) continue
        const { wholeDayPairMovedFrom: _marker, ...rest } = student
        void _marker
        const slots = [...dstDesk.lesson!.studentSlots] as [StudentEntry | null, StudentEntry | null]
        slots[seat] = rest
        dstDesk.lesson = { ...dstDesk.lesson!, studentSlots: slots }
      }
      if (movedSeats.length === 0 && movedMemoSeats.length === 0 && !movedTeacher) {
        if (dstDesk.wholeDayPairMovedMemoFrom?.some((value) => value?.dateKey === pair.sourceDateKey)) {
          const remaining = dstDesk.wholeDayPairMovedMemoFrom.map((value) => (value?.dateKey === pair.sourceDateKey ? null : value)) as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
          if (remaining[0] || remaining[1]) dstDesk.wholeDayPairMovedMemoFrom = remaining
          else delete dstDesk.wholeDayPairMovedMemoFrom
        }
        if (dstDesk.wholeDayPairMovedTeacherFrom?.dateKey === pair.sourceDateKey) delete dstDesk.wholeDayPairMovedTeacherFrom
        continue
      }
      const where = `${targetCell.slotNumber}限 ${deskIndex + 1}机目`
      if (!srcDesk) return `振替元 ${pair.sourceDateKey} の ${where}が見つからないため解除できません。`
      for (const seat of [...movedSeats, ...movedMemoSeats]) {
        if (srcDesk.lesson?.studentSlots[seat] || srcDesk.statusSlots?.[seat] || (srcDesk.memoSlots?.[seat] ?? '').trim()) {
          return `振替元 ${pair.sourceDateKey} の ${where}の席がふさがっているため、振替元から移した授業・メモを戻せず解除できません。`
        }
      }
      if (movedTeacher && isManualOriginDeskTeacher(srcDesk) && srcDesk.teacher.trim() !== dstDesk.teacher.trim()) {
        return `振替元 ${pair.sourceDateKey} の ${where}に別の講師が手で置かれているため、振替元から移した講師を戻せず解除できません。`
      }
      for (const seat of movedSeats) {
        const moved = dstDesk.lesson!.studentSlots[seat]!
        const { wholeDayPairMovedFrom, ...rest } = moved
        const restored: StudentEntry = { ...rest }
        for (const field of WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS) delete restored[field]
        Object.assign(restored, wholeDayPairMovedFrom!.restore)
        const srcSlots = [srcDesk.lesson?.studentSlots[0] ?? null, srcDesk.lesson?.studentSlots[1] ?? null] as [StudentEntry | null, StudentEntry | null]
        srcSlots[seat] = restored
        srcDesk.lesson = { ...(srcDesk.lesson ?? { id: wholeDayPairMovedFrom!.lessonId ?? `daymove_back_${pair.sourceDateKey}_${targetCell.slotNumber}_${deskIndex}` }), studentSlots: srcSlots }
        const dstSlots = [...dstDesk.lesson!.studentSlots] as [StudentEntry | null, StudentEntry | null]
        dstSlots[seat] = null
        dstDesk.lesson = dstSlots[0] || dstSlots[1] ? { ...dstDesk.lesson!, studentSlots: dstSlots } : undefined
      }
      for (const seat of movedMemoSeats) {
        const srcMemos = [srcDesk.memoSlots?.[0] ?? null, srcDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
        srcMemos[seat] = dstDesk.memoSlots![seat]
        srcDesk.memoSlots = srcMemos
        const dstMemos = [dstDesk.memoSlots?.[0] ?? null, dstDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
        dstMemos[seat] = null
        dstDesk.memoSlots = dstMemos[0] || dstMemos[1] ? dstMemos : undefined
      }
      // 解除で組が消えるので、この組の印は戻した・戻さないに関わらず外す（D' に残ったものは D' の手入力になる）。
      if (dstDesk.wholeDayPairMovedMemoFrom) {
        const remaining = dstDesk.wholeDayPairMovedMemoFrom.map((value) => (value?.dateKey === pair.sourceDateKey ? null : value)) as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
        if (remaining[0] || remaining[1]) dstDesk.wholeDayPairMovedMemoFrom = remaining
        else delete dstDesk.wholeDayPairMovedMemoFrom
      }
      if (movedTeacher) {
        applyDeskTeacherBlock(srcDesk, { ...teacherMarker!.block })
        applyDeskTeacherBlock(dstDesk, { teacher: '' })
      }
      if (teacherMarker?.dateKey === pair.sourceDateKey) delete dstDesk.wholeDayPairMovedTeacherFrom
    }
  }
  return null
}

function formatWholeDayTransferPairDay(dateKey: string) {
  const date = parseDateKey(dateKey)
  return `${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]})`
}

export function buildWholeDayTransferPairConfirmMessage(sourceDateKey: string, targetDateKey: string, summary: WholeDayTransferPairSummary): string {
  const source = formatWholeDayTransferPairDay(sourceDateKey)
  const target = formatWholeDayTransferPairDay(targetDateKey)
  const lines = [
    `${source} の授業を ${target} へ丸ごと振替します。`,
    `${source} は「休)」、${target} は「振)」になります。あとでテンプレを変えても、${source} のテンプレの授業が ${target} に出ます。`,
    `移す授業: テンプレ ${summary.expandedStudentCount}件${summary.movedManualCount > 0 ? `・手入力 ${summary.movedManualCount}件` : ''}`,
  ]
  if (summary.removedTargetTemplateCount > 0) lines.push(`${target} のテンプレの授業 ${summary.removedTargetTemplateCount}件は出さなくなります（未消化には入れません）。`)
  if (summary.pendingCount > 0) lines.push(`${target} の手入力と重なる ${summary.pendingCount}机は 2 行（緑）になります。`)
  lines.push('よろしいですか？')
  return lines.join('\n')
}

export function buildWholeDayTransferPairReleaseConfirmMessage(pair: WholeDayTransferPair): string {
  const source = formatWholeDayTransferPairDay(pair.sourceDateKey)
  const target = formatWholeDayTransferPairDay(pair.targetDateKey)
  return `丸ごと振替（${source} → ${target}）を解除します。\n${source} にテンプレの授業が戻り、${target} には ${target} のテンプレの授業が戻ります。\n${source} から移した手入力は ${source} の元の席へ戻します（${target} で後から置いたものは残ります）。\nよろしいですか？`
}

/**
 * 休日解除で積む通常授業の抑止キー（休日解除ハンドラの 1 か所だけが呼ぶ・holidayReleaseRestoration.wiring.test が字面で固定）。
 * 休日を設定したとき在庫へ移した通常授業が、解除後の再マージでテンプレから湧き直して二重にならないよう、その日のテンプレの授業の抑止キーを積む。
 * ★席へ戻した通常授業は抑止しない(＝既にある抑止も外す)。抑止したままだと再マージで「テンプレに無い managed lesson」として戻した授業が落ちる。
 * ★段 4（spec-template-conflict-v2 §3・監査 重大-1）: 丸ごと振替の付け替えの組の日（D・D'）には積まない。組の下では D のテンプレは D' に
 *   付け替えて出し続けている（休日設定でも組は変わらない・4-2）ので、D の日付のキーを積むと D' の付け替えの授業が抑止され、
 *   再マージは盤面の付け替えを外せず残し・次のテンプレ保存で黙って消える（INV-02/03/06）。D' 自身のテンプレは元から展開しない。
 */
export function resolveHolidayReleaseSuppressedOccurrences(params: {
  dateKey: string
  regularLessons: RegularLessonRow[]
  students: StudentRow[]
  teachers: TeacherRow[]
  suppressedRegularLessonOccurrences: string[]
  restoredOccurrenceKeys: ReadonlySet<string>
}): string[] {
  const { dateKey, restoredOccurrenceKeys } = params
  let nextSuppressedRegularLessonOccurrences = params.suppressedRegularLessonOccurrences
    .filter((key) => !restoredOccurrenceKeys.has(key))
  if (findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey)) return nextSuppressedRegularLessonOccurrences
  const holidayDate = parseDateKey(dateKey)
  const holidayDayOfWeek = holidayDate.getDay()
  const schoolYear = resolveOperationalSchoolYear(holidayDate)
  const studentByIdLocal = new Map(params.students.map((s) => [s.id, s]))
  const teacherByIdLocal = new Map(params.teachers.map((t) => [t.id, t]))

  for (const row of params.regularLessons) {
    if (row.dayOfWeek !== holidayDayOfWeek) continue
    if (row.schoolYear !== schoolYear) continue
    const teacher = teacherByIdLocal.get(row.teacherId)
    if (teacher && resolveTeacherRosterStatus(teacher, dateKey) !== '在籍') continue
    if (!isRegularLessonParticipantActiveOnDate(row, dateKey)) continue

    const participants = [
      { studentId: row.student1Id, subject: row.subject1 },
      { studentId: row.student2Id, subject: row.subject2 },
    ].filter((p) => p.studentId && p.subject)

    for (const participant of participants) {
      const student = studentByIdLocal.get(participant.studentId)
      if (!student) continue
      if (!isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, dateKey)) continue
      const occurrenceKey = `${participant.studentId}__${participant.subject}__${dateKey}__${row.slotNumber}`
      if (restoredOccurrenceKeys.has(occurrenceKey)) continue // 席へ戻した分は抑止しない(戻した授業が再マージで消える)
      nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(nextSuppressedRegularLessonOccurrences, occurrenceKey)
    }
  }
  return nextSuppressedRegularLessonOccurrences
}

// 確認ダイアログ文面（0件の項目・行は省略）。
export function buildWholeDayTransferConfirmMessage(sourceDateKey: string, targetDateKey: string, summary: WholeDayTransferSummary): string {
  const formatDay = (dateKey: string) => {
    const date = parseDateKey(dateKey)
    return `${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]})`
  }
  const joinCounts = (items: Array<{ label: string; count: number; unit?: string }>) => (
    items.filter((item) => item.count > 0).map((item) => `${item.label}${item.count}${item.unit ?? '件'}`).join('・')
  )
  const moved = joinCounts([
    { label: '生徒', count: summary.movedStudentCount },
    { label: '講師', count: summary.movedTeacherCount, unit: '名' },
    { label: 'メモ', count: summary.movedMemoCount },
  ])
  const cleared = joinCounts([
    { label: '通常', count: summary.clearedRegularCount },
    { label: '体験', count: summary.clearedTrialCount },
    { label: '増コマ', count: summary.clearedExtraCount },
    { label: '手動追加', count: summary.clearedManualCount },
    { label: 'メモ', count: summary.clearedMemoCount },
    { label: '講師', count: summary.clearedTeacherCount, unit: '名' },
  ])
  const returned = joinCounts([
    { label: '講習', count: summary.returnedLectureCount },
    { label: '振替', count: summary.returnedMakeupCount },
  ])

  // 決定記録 48: 残す体験・増コマ・手動追加の件数と名前（別の机へ・保留〔下段〕へ）。0 件なら出さない。
  const displaced = summary.displaced
  const kept = displaced && displaced.names.length > 0
    ? `残す: ${displaced.names.length}件（${displaced.names.join('・')}${displaced.shiftedCount > 0 ? `・別の机へ${displaced.shiftedCount}件` : ''}${displaced.pendingCount > 0 ? `・保留(下段)に${displaced.pendingCount}件` : ''}）`
    : ''

  // 2 行（オーナー指示 2026-10-25「三行以上の長文を 1 行くらいに」）。消える件数（講師の人数も）の開示は残す（INV-06）。
  const head = `${formatDay(sourceDateKey)} の全コマを ${formatDay(targetDateKey)} へ丸ごと振替します${moved ? `（${moved}）` : ''}。`
  const existing = cleared || returned || kept
    ? `振替先は${[cleared ? `消去（未消化へ入れません）: ${cleared}` : '', returned ? `未消化へ返却: ${returned}` : '', kept].filter(Boolean).join('／')}。`
    : '振替先に既存のコマはありません。'
  return `${head}\n${existing}よろしいですか？`
}

// 講習自動割振の完了後にどのストック一覧モーダルを開くかを決める。
// 割振りきれない残があってもタップ配置モードには入れない(オーナー確定 2026-07-09)。
// 戻り値はどちらのモーダルを開くかのみで、選択キー(配置モードの武装)は一切返さない設計にすること
// (呼び出し側は常に selected*StockKey をクリアする=回帰防止観点)。
export function resolvePostLectureAutoAssignView(params: {
  remainingLectureCount: number
  remainingMakeupCount: number
}): { openLectureStock: boolean; openMakeupStock: boolean } {
  if (params.remainingMakeupCount > 0 && params.remainingLectureCount === 0) {
    return { openLectureStock: false, openMakeupStock: true }
  }
  return { openLectureStock: true, openMakeupStock: false }
}

export function ScheduleBoardScreen({ classroomSettings, classroomName, classroomStorageKey, teachers, students, regularLessons, specialSessions, autoAssignRules, pairConstraints, teacherAutoAssignRequest, onTeacherAutoAssignRequestProcessed, studentScheduleRequest, onStudentScheduleRequestProcessed, parentAbsenceRequest, onParentAbsenceRequestProcessed, checklistPrepRequest, onChecklistPrepRequestProcessed, onChecklistPrepRequestProgress, onParentAbsencePlacementSettled, isEditingStateLoadedForActingClassroom = false, initialBoardState, onBoardStateChange, onReplaceRegularLessons, onUpdateSpecialSessions, onApplyReopenedSlots, onUpdateClassroomSettings, onOpenBasicData, onOpenSpecialData, onOpenAutoAssignRules, onOpenBackupRestore, onPreTemplateSaveBackup, undoSnapshotLabel, onRestoreUndoSnapshot, onDismissUndoSnapshot, onLogout, onCopyDistributionUrl, onReportToDeveloper, reportAnswerUnreadCount, onOpenParentContactHistory, parentContactUnconfirmedCount, onSaveBoard, isBoardDirty, isBoardSaving, isBoardSaveDisabled, hasPendingSave, syncStatusMessage, syncProgressPercent, syncElapsedSeconds, onDeletionStockSummaryChange, onStudentWithdrawSweepApplied }: ScheduleBoardScreenProps) {
  void onUpdateSpecialSessions
  bumpMemCounter('board-render')
  // ⚠️ 機能フラグの教室判定は【教室ID】(会社ごとの登録台帳 src/utils/developmentClassroomRegistry.ts・2026-09-16)。
  //   `classroomStorageKey` は App.tsx が `actingClassroomId` を渡している値＝開いている教室の Firestore ドキュメントID。
  //   教室名だけを渡す形(2026-09-16 まで)に戻すと、開発用教室で development-only 機能が丸ごと無効になる。
  //   App 側の受け渡しは ScheduleBoardScreen.featureFlags.wiring.test.ts が字面で固定している。
  // 生徒日程表のオプション欄(休み欄を置き換え・振替左詰め)は開発用教室のみ有効。
  const studentScheduleOptionFieldEnabled = isFeatureEnabledForClassroom('studentScheduleOptionField', { id: classroomStorageKey })
  // 【移行中・INV-05】通常の予定数を盤面ベース（実績＋未振替の休み）で出すか。開発用教室から段階導入。
  const boardBasedPlannedCountEnabled = isFeatureEnabledForClassroom('boardBasedPlannedCount', { id: classroomStorageKey })
  // 【INV-01/INV-02】日程表を盤面そのままで描く(テンプレ再マージを行わない)。全教室で有効(2026-08-07)。
  const scheduleBoardOnlyEnabled = isFeatureEnabledForClassroom('boardOnlyScheduleCells', { id: classroomStorageKey })
  // 生徒名の長押しD&D移動は開発用教室のみ先行有効(検証後に全教室へ昇格予定)。
  const studentDragMoveEnabled = isFeatureEnabledForClassroom('studentDragAndDropMove', { id: classroomStorageKey })
  // 講師の長押しD&D移動/入れ替え(同一コマ内限定)は開発用教室のみ先行有効(検証後に全教室へ昇格予定)。
  const teacherDragMoveEnabled = isFeatureEnabledForClassroom('teacherDragAndDropMove', { id: classroomStorageKey })
  // 日程表コマ組み(別タブD&D・spec-student-schedule-dnd)は staging/開発用教室のみ先行有効。生徒ペイロードに
  // scheduleDndEnabled として渡し、埋め込みJSのD&D起動と各コマの pickerDesks(机選択モーダル用)の載せ分けに使う。
  const scheduleDndMoveEnabled = isFeatureEnabledForClassroom('studentScheduleDndMove', { id: classroomStorageKey })
  // 別タブ日程表の自動同期(デバウンス)＋同期スピナーも staging/開発用教室のみ。本番3教室は従来どおり
  // 「最新表示」ボタン/開いた時のみ更新に保つ(オーナー確定 2026-07-09: メモリ負荷が本番大教室で未検証のため)。
  const scheduleAutoSyncEnabled = isFeatureEnabledForClassroom('schedulePopupAutoSync', { id: classroomStorageKey })
  // 盤面PDFのコマ選択(A3縦は据え置き)。OFF の教室は従来どおりモーダルなしで表示週まるごと即出力する。
  const boardPrintSelectionEnabled = isFeatureEnabledForClassroom('boardPrintSelection', { id: classroomStorageKey })
  // 講習履歴(H-4・docs/plan-2026-09-11-five-requests.md §6)。生徒日程表タブの「講習集計結果」の左に
  // 「講習履歴」ボタンを出すかどうか。OFF の教室ではボタン自体を描かない(開発用教室のみ先行)。
  const lessonHistoryEnabled = isFeatureEnabledForClassroom('lessonHistory', { id: classroomStorageKey })
  // 同席不可(docs/spec-template-conflict-v2.md §11・D12)。ON の教室だけ「同席不可」を置く・外すボタンを出す。
  // ★席を閉じる判定はデータ(noCompanion.ts)で決まりフラグを読まない(OFF の教室でも印のある席は閉じたまま)。
  const noCompanionSeatEnabled = isFeatureEnabledForClassroom('noCompanionSeat', { id: classroomStorageKey })
  // 振替元「休)」表示・丸ごと振替/休日設定の記録保持・生徒日程表の振替欄の元起点統一(オーナー確定 2026-09-16)。
  // OFF の教室は従来どおり(移動元は「移」表示・丸ごと振替は振替元に何も残さない・休日設定は記録を全消去)。
  // ★表示と記録の保持だけを切り替えるフラグ。在庫会計(INV-06)は ON/OFF で同一。
  const transferSourceRestDisplayEnabled = isFeatureEnabledForClassroom('transferSourceRestDisplay', { id: classroomStorageKey })
  // 退塾の自動掃除(オーナー確定 2026-09-20 夜・段階導入はレビュー指摘 2026-09-21)。ON の教室だけ、盤面が
  // 「退塾日を過ぎているのに痕跡が残る生徒」を検出して今日以降のコマ・記録を確認なしで消す(自動保存に載る)。
  // OFF の教室(本番3教室)は従来どおり通常授業の剥がしだけ。退塾生徒の一覧名・行ロック・取り込みガードは
  // フラグに依らず全教室で有効(確認モーダルの本文だけ App→BasicDataScreen 側でフラグに応じて出し分ける)。
  const studentWithdrawAutoSweepEnabled = isFeatureEnabledForClassroom('studentWithdrawAutoSweep', { id: classroomStorageKey })
  // テンプレ保存の差分反映＋保留(Issue #72・spec-template-behavior §H・オーナー確定 2026-09-29・開発用教室のみ)。
  // ON の教室だけテンプレ保存が handleSaveRegularLessonTemplateByDiff を通る。OFF の教室は旧方式(上書き)のまま(保留のある教室を除く・N-1)。
  // ★保留マップ(templatePendingDesks)の保存・往復・在庫走査はフラグに依らず常に有効(Q33-3)。
  // N-1(2026-11-08): ここはフラグの値だけ。盤面の判定 templateDiffApplyEnabled は保留マップの state の後ろで
  // resolveTemplateDiffApplyActive から求める(保留が 1 件でも残る教室はフラグ OFF でも第 2 版の経路)。
  const templateDiffApplyFlagEnabled = isFeatureEnabledForClassroom('templateDiffApply', { id: classroomStorageKey })
  // 講習の自動割振を「ほかの講習期間」へも広げるチェック(2026-12-04)。OFF ならチェックを出さず今と同じ。
  const lectureCrossSessionAutoAssignEnabled = isFeatureEnabledForClassroom('lectureCrossSessionAutoAssign', { id: classroomStorageKey })
  // 対話用日程表は別タブ(生成HTML)経路に一本化済み。かつて検証していた React ビュー
  // (ドック⇄ポップアウト)は 2026-07-14 に撤去した(別ウィンドウへの pointer/D&D が届かず
  // 操作感も別タブに劣ったため)。日程表ボタンは常に従来の生成HTMLタブを開く。
  const boardExportRef = useRef<HTMLDivElement | null>(null)
  // 再マウント後も開いている日程表タブを見失わない(resolveOpenSchedulePopupWindow のコメント参照・null へ戻すと qs-1 が再発)。
  const studentScheduleWindowRef = useRef<Window | null>(resolveOpenSchedulePopupWindow('student'))
  const teacherScheduleWindowRef = useRef<Window | null>(resolveOpenSchedulePopupWindow('teacher'))
  const classroomSettingsRef = useRef(classroomSettings)
  const initialBoardSnapshotRef = useRef<ReturnType<typeof createInitialBoardSnapshot> | null>(null)
  if (!initialBoardSnapshotRef.current) {
    // 第 2 版（spec-template-conflict-v2 §2・§7）: 機能フラグ templateDiffApply の教室だけ、再マージに規則を当て、印の無い旧データに印を 1 回だけ付ける。
    // N-1(2026-11-08): 保留マップの state はまだ無いので、読み込んだ盤面の保留マップで同じ判定をする。
    initialBoardSnapshotRef.current = createInitialBoardSnapshot({ classroomSettings, teachers, students, regularLessons, initialBoardState, applyTemplateOriginRules: resolveTemplateDiffApplyActive({ flagEnabled: templateDiffApplyFlagEnabled, pendingDesks: normalizeTemplatePendingDeskMap(initialBoardState?.templatePendingDesks) }) })
  }
  const initialBoardSnapshot = initialBoardSnapshotRef.current
  const [weeks, setWeeks] = useState<SlotCell[][]>(() => initialBoardSnapshot.weeks)
  // 自動処理の操作痕跡(2026-11-09): 再反映の effect の本体で今の盤面を読むため(描画ごとに今の盤面を指す)。
  const weeksRef = useRef(weeks)
  weeksRef.current = weeks
  // 盤面を開いたときの再反映の痕跡: createInitialBoardSnapshot に渡した保存版の盤面(最初の描画の initialBoardState.weeks)と、マウントで 1 回だけの印。
  const initialSavedWeeksRef = useRef<SlotCell[][] | null>(initialBoardState?.weeks ?? null)
  const didTraceInitialRemergeRef = useRef(false)
  // 再反映の effect の痕跡: 前回記録したときの入力(同じ入力の 2 回目＝StrictMode の effect の二重実行は記録しない)。
  const lastRemergeTraceInputsRef = useRef<readonly unknown[] | null>(null)
  const normalizedWeeks = useMemo(() => applyClassroomAvailability(weeks, classroomSettings), [classroomSettings, weeks])
  const [weekIndex, setWeekIndex] = useState(initialBoardSnapshot.weekIndex)
  // 性能最適化(挙動不変): `?? []` が範囲外時に毎レンダー新配列を返すと cells 依存の useMemo 群が全て無効化されるため、
  // 参照を安定化する（値は従来と同一）。
  const cells = useMemo(() => normalizedWeeks[weekIndex] ?? [], [normalizedWeeks, weekIndex])
  const [selectedCellId, setSelectedCellId] = useState(initialBoardSnapshot.selectedCellId)
  const [selectedDeskIndex, setSelectedDeskIndex] = useState(initialBoardSnapshot.selectedDeskIndex)
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  // 移動元として選んだ席（2026-11-07・INV-02 / INV-11）。テンプレの授業の id は時限を含まないので、同じ日に同じ科目を 2 コマ持つ生徒は
  // id が重なる。selectedStudentId を立てる所（メニューの「移動」・長押し D&D・テンプレ編集）では必ず一緒に立てる（テンプレ編集は id が席ごとなので null）。
  // 使う側は findStudentMoveSource で「席の生徒が同じ id か」を確かめるので、解除し忘れて古い席が残っても別の生徒は動かない。
  const [selectedStudentSeat, setSelectedStudentSeat] = useState<StudentMoveSourceSeat | null>(null)
  // 長押しD&D移動の「掴んでいる」状態(画面周囲の色枠/盤面ハイライトの切替に使う)。開始・終了で
  // 1回だけ更新し、毎フレーム再描画は起こさない(追従プレビューは CursorFollowPreview に隔離済み)。
  const [isDragMoveActive, setIsDragMoveActive] = useState(false)
  // mousedown→長押し判定→ドラッグ中の一時状態。state にすると mousemove で再描画が走るため ref に保持する。
  const dragMoveRef = useRef<{
    timer: number | null
    armed: boolean
    startX: number
    startY: number
    cleanup: (() => void) | null
  } | null>(null)
  // 長押しドラッグで移動を確定した直後に発火する click が生徒メニューを開かないよう抑止するフラグ。
  const suppressNextStudentClickRef = useRef(false)
  // アンマウント時に進行中ドラッグの window リスナ/タイマーを確実に解放する(リーク防止)。
  useEffect(() => () => {
    const state = dragMoveRef.current
    if (!state) return
    if (state.timer !== null) window.clearTimeout(state.timer)
    state.cleanup?.()
    dragMoveRef.current = null
  }, [])
  // 講師の長押しD&D(同一コマ内限定)用。生徒ドラッグとは独立した ref/state で持つ(状態干渉を避ける)。
  const teacherDragMoveRef = useRef<{
    timer: number | null
    armed: boolean
    startX: number
    startY: number
    cleanup: (() => void) | null
  } | null>(null)
  // 掴んでいる講師名(CursorFollowPreview の追従ラベル用)。掴む/離すの数回だけ更新する。
  const [draggingTeacherLabel, setDraggingTeacherLabel] = useState<string | null>(null)
  // 講師ドラッグ確定直後の click が講師メニュー(机選択)を開かないよう抑止するフラグ。
  const suppressNextTeacherClickRef = useRef(false)
  // 講師D&Dで生徒が絡む机へドロップしたとき、「講師だけ入替」か「生徒ごと席入替」かを選ぶモーダルの
  // 保留状態(オーナー確定 2026-07-21)。生徒が絡まないドロップはモーダルを出さず即入替する。
  const [pendingTeacherSeatMove, setPendingTeacherSeatMove] = useState<{ cellId: string; sourceDeskIndex: number; targetDeskIndex: number } | null>(null)
  useEffect(() => () => {
    const state = teacherDragMoveRef.current
    if (!state) return
    if (state.timer !== null) window.clearTimeout(state.timer)
    state.cleanup?.()
    teacherDragMoveRef.current = null
  }, [])
  const [selectedMakeupStockKey, setSelectedMakeupStockKey] = useState<string | null>(null)
  const [selectedMakeupStockRawKey, setSelectedMakeupStockRawKey] = useState<string | null>(null)
  // 未消化振替一覧で「選んだ振替元日付」を保持する。配置時に最古(nextOriginDate)へ
  // 自動で巻き戻らないよう、選択した日付をそのまま割り当てるためのガード。
  const [selectedMakeupStockOriginDate, setSelectedMakeupStockOriginDate] = useState<string | null>(null)
  const [selectedLectureStockKey, setSelectedLectureStockKey] = useState<string | null>(null)
  // 未消化講習モーダルで選んだ科目(subject + sessionId)。手動配置でこの科目を尊重する。
  const [selectedLectureStockItemKey, setSelectedLectureStockItemKey] = useState<LecturePlacementSelectionKey | null>(null)
  const [selectedHolidayDate, setSelectedHolidayDate] = useState<string | null>(null)
  const [dayHeaderMenu, setDayHeaderMenu] = useState<{ dateKey: string; x: number; y: number } | null>(null)
  // 丸ごと振替の「振替先選択モード」(Issue #40)。振替元の日付キーを持つ間だけモード中。
  // 一時的な UI 状態なので永続化しない。commitWeeks(=盤面が変わる他操作)でも安全側で解除する。
  const [wholeDayTransferSourceDate, setWholeDayTransferSourceDate] = useState<string | null>(null)
  // 丸ごと振替ができない理由は、上部の状態欄だけだと見落とす(確認リスト r-2 要改善 2026-09-20)ので画面中央のダイアログでも出す。
  const [wholeDayTransferBlockedNotice, setWholeDayTransferBlockedNotice] = useState<string | null>(null)
  const notifyWholeDayTransferBlocked = (message: string) => {
    setStatusMessage(message)
    setWholeDayTransferBlockedNotice(message)
  }
  // 選択モード中は Escape でもキャンセルできる(モード中のみ keydown を張る)。
  useEffect(() => {
    if (!wholeDayTransferSourceDate) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWholeDayTransferSourceDate(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [wholeDayTransferSourceDate])
  const [studentMenu, setStudentMenu] = useState<StudentMenuState | null>(null)
  const studentMenuPopoverRef = useRef<HTMLDivElement | null>(null)
  const [studentMenuPopoverSize, setStudentMenuPopoverSize] = useState<{ width: number; height: number } | null>(null)
  const [memoDraft, setMemoDraft] = useState('')
  const [editStudentDraft, setEditStudentDraft] = useState<EditStudentDraft | null>(null)
  const [addExistingStudentDraft, setAddExistingStudentDraft] = useState<AddExistingStudentDraft | null>(null)
  const [trialStudentDraft, setTrialStudentDraft] = useState<TrialStudentDraft | null>(null)
  const [statusMessage, setStatusMessage] = useState('生徒をクリックして選ぶか、空いたマスをクリックしてメモを書けます。')
  const [suppressedRegularLessonOccurrences, setSuppressedRegularLessonOccurrences] = useState<string[]>(initialBoardSnapshot.suppressedRegularLessonOccurrences)
  const [scheduleCountAdjustments, setScheduleCountAdjustments] = useState<ScheduleCountAdjustmentEntry[]>(initialBoardSnapshot.scheduleCountAdjustments)
  const [manualMakeupAdjustments, setManualMakeupAdjustments] = useState<MakeupOriginMap>(initialBoardSnapshot.manualMakeupAdjustments)
  const [suppressedMakeupOrigins, setSuppressedMakeupOrigins] = useState<MakeupOriginMap>(initialBoardSnapshot.suppressedMakeupOrigins)
  const [fallbackMakeupStudents, setFallbackMakeupStudents] = useState<Record<string, FallbackMakeupStudent>>(initialBoardSnapshot.fallbackMakeupStudents)
  const [manualLectureStockCounts, setManualLectureStockCounts] = useState<LectureStockCountMap>(initialBoardSnapshot.manualLectureStockCounts)
  const [manualLectureStockOrigins, setManualLectureStockOrigins] = useState<Record<string, ManualLectureStockOrigin[]>>(initialBoardSnapshot.manualLectureStockOrigins)
  const [fallbackLectureStockStudents, setFallbackLectureStockStudents] = useState<Record<string, { displayName: string; subject?: string }>>(initialBoardSnapshot.fallbackLectureStockStudents)
  // spec-group-lesson §A/§G: 集団授業の盤面割当/出欠。個別授業(weeks)とは独立に保持し、
  // 全 publish 経路で再送出して保存往復で消えないようにする。変更は effect(3244)経由で publish される。
  const [groupClassEntries, setGroupClassEntries] = useState<GroupClassEntryMap>(initialBoardSnapshot.groupClassEntries ?? {})
  // spec-template-behavior §H Q24（Issue #72）: テンプレ差分反映の保留（2 行表示）の下段。フラグ templateDiffApply に依らず
  // 全 publish 経路で再送出する（Q33-3。フラグを戻した教室で黙って消さない）。下段は盤面画面専用（INV-13）。
  const [templatePendingDesks, setTemplatePendingDesks] = useState<TemplatePendingDeskMap>(initialBoardSnapshot.templatePendingDesks ?? {})
  // テンプレ差分反映の第 2 版の経路を使うか(盤面の唯一の判定・spec-template-behavior §H Q33 N-1・2026-11-08 オーナー決定)。
  // フラグ ON の教室、または保留が 1 件でも残る教室は true(データで決まる方式)。保留が 0 件になれば同じ画面のうちでも旧方式へ戻る。
  // ★回帰防止: フラグだけで判定に戻すと N-1(保留の在庫が消える)が再発する。
  const templateDiffApplyEnabled = resolveTemplateDiffApplyActive({ flagEnabled: templateDiffApplyFlagEnabled, pendingDesks: templatePendingDesks })
  // 再マージ effect が保留の下段を規則の材料に読むための写し（第 2 版・deps に入れない）。
  const templatePendingDesksRef = useRef(templatePendingDesks)
  templatePendingDesksRef.current = templatePendingDesks
  // 単発削除・格納の抑止キー（権威関数 resolveSuppressedRegularLessonOccurrenceKeys・フラグ OFF で科目だけ編集した授業はテンプレの科目のキーも・INV-12）。
  const resolveRemovedLessonOccurrenceKeys = (student: StudentEntry, dateKey: string, slotNumber: number) => resolveRemovedLessonOccurrenceKeysFor(student, dateKey, slotNumber, templateDiffApplyEnabled, suppressedRegularLessonOccurrences)
  // 第 1 段 (B)（Issue #72）: 盤面の 2 行表示・解決操作はフラグ ON の教室だけ。OFF の教室は保留マップがあっても
  // 描画・メニュー・ハンドラとも従来どおり（保留データの保存・往復だけはフラグに依らず続く＝Q33-3）。
  const activeTemplatePendingDesks = templateDiffApplyEnabled && hasTemplatePendingDesks(templatePendingDesks) ? templatePendingDesks : null
  // 保留の机のメニュー（下段の中身・採用ボタン）。deskId で持つ（机の並べ替えで index がずれても同じ机を指す）。
  // target: 'teacher'＝下段の講師欄から開いた講師の選択（テンプレの講師を採用／手入力の講師を採用・tp-64 2026-10-27）。無し＝席の 4 択。
  // pressed＝席のメニューを開いたときに押した行（上段／下段）。盤面の選択中の枠は押した行だけに付ける（tp-64・2026-11-06・resolveOpenedPendingRowHighlight）。
  const [templatePendingDeskMenu, setTemplatePendingDeskMenu] = useState<{ cellId: string; deskId: string; lowerIndex: number; x: number; y: number; target?: 'teacher'; pressed?: TemplatePendingPressedRow } | null>(null)
  const templatePendingDeskMenuRef = useRef<HTMLDivElement | null>(null)
  // 保留の机の週をまたいだ一覧（決定記録 48 §3・spec-template-behavior §H Q42-6）。「保留 n」バッジで開く。読むだけ（解決は保留の机メニュー）。
  const [isTemplatePendingListOpen, setTemplatePendingListOpen] = useState(false)
  // 一覧の「このコマへ」で移った先の机（週の切替を描画し終えてから画面内へスクロールする）。
  const [templatePendingListScrollTarget, setTemplatePendingListScrollTarget] = useState<{ cellId: string; deskIndex: number } | null>(null)
  const templatePendingDeskMenuSize = usePopoverMeasuredSize(templatePendingDeskMenuRef, templatePendingDeskMenu)
  // 下段の生徒の「移動」で移動先を待っている状態（次の生徒セルのクリックが移動先）。
  const [templatePendingLowerMove, setTemplatePendingLowerMove] = useState<{ cellId: string; deskId: string; lowerIndex: number; label: string } | null>(null)
  // commitWeeks の中で 1 行へ戻せなかった机の知らせ（ハンドラが出す完了メッセージの後ろへ足す）。
  const [templatePendingSettleNotice, setTemplatePendingSettleNotice] = useState<{ id: number; text: string } | null>(null)
  const [isLectureStockOpen, setIsLectureStockOpen] = useState(initialBoardSnapshot.isLectureStockOpen)
  const [isMakeupStockOpen, setIsMakeupStockOpen] = useState(initialBoardSnapshot.isMakeupStockOpen)
  const [isPrintingPdf, setIsPrintingPdf] = useState(false)
  // 操作を受け付けない処理(PDF出力など)の間だけ画面全体にスピナーを出す(確認リスト v1.5.504 その他・2026-09-12)。
  // null なら非表示。処理の開始/終了(finally)で必ず対にして更新する。
  const [busyOverlayMessage, setBusyOverlayMessage] = useState<string | null>(null)
  const [isBoardPrintSelectionOpen, setIsBoardPrintSelectionOpen] = useState(false)
  const [distributionQrModal, setDistributionQrModal] = useState<{ url: string; svg: string; isLoading: boolean } | null>(null)
  const [isTemplateMode, setIsTemplateMode] = useState(false)
  // テンプレ保存の確認(試し実行)の非同期待ちで「まだテンプレ画面か」「最新の要求か」を見る(2026-10-14)。
  const isTemplateModeRef = useRef(isTemplateMode)
  isTemplateModeRef.current = isTemplateMode
  const templateSavePreviewSeqRef = useRef(0)
  // テンプレモードに入ったら丸ごと振替の選択モードは解除する(戻ったとき古い振替元で突然復活させない)。
  useEffect(() => {
    if (isTemplateMode) setWholeDayTransferSourceDate(null)
  }, [isTemplateMode])
  const [templateCells, setTemplateCells] = useState<SlotCell[]>([])
  const [templateEffectiveStartDate, setTemplateEffectiveStartDate] = useState('')
  const [templateEditDraft, setTemplateEditDraft] = useState<TemplateEditDraft | null>(null)
  const [templateAddDraft, setTemplateAddDraft] = useState<TemplateAddDraft | null>(null)
  const [templateUndoStack, setTemplateUndoStack] = useState<TemplateHistoryEntry[]>([])
  const [templateRedoStack, setTemplateRedoStack] = useState<TemplateHistoryEntry[]>([])
  const templateFileInputRef = useRef<HTMLInputElement | null>(null)
  const [templateSaveConfirm, setTemplateSaveConfirm] = useState<TemplateSaveConfirmState | null>(null)
  const [templateImportDateOptions, setTemplateImportDateOptions] = useState<{ dates: string[]; xlsxModule: typeof import('xlsx'); workbook: import('xlsx').WorkBook } | null>(null)
  // 「並べ替え」ボタンを押したあとに、上に詰める / 同席番に揃える のどちらかを選ばせるモーダル。
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const [activeStockAutoAssignKey, setActiveStockAutoAssignKey] = useState<string | null>(null)
  const [isStudentScheduleOpen, setIsStudentScheduleOpen] = useState(() => hasOpenSchedulePopup('student'))
  const [isTeacherScheduleOpen, setIsTeacherScheduleOpen] = useState(() => hasOpenSchedulePopup('teacher'))
  // React 日程表ビュー(staging 先行)の表示状態。ドック/ポップアウトは生徒・講師で独立に切替できる。
  // 対話用日程表は別ウィンドウ(ポップアウト)既定(オーナー指示 2026-07-08)。dock はポップアップ
  // ブロック時のフォールバックのみ。
  const [studentScheduleRange, setStudentScheduleRange] = useState<ScheduleRangePreference | null>(initialBoardSnapshot.studentScheduleRange)
  const [teacherScheduleRange, setTeacherScheduleRange] = useState<ScheduleRangePreference | null>(initialBoardSnapshot.teacherScheduleRange)
  const [stockActionModal, setStockActionModal] = useState<StockActionModalState | null>(null)
  const [stockPanelsRestoreState, setStockPanelsRestoreState] = useState<StockPanelsRestoreState | null>(null)
  // 講習の自動割振モーダルで「未消化振替も同時に自動割り当てする」かどうか。既定 OFF(オーナー確定 2026-06-26)。
  const [includeMakeupInAutoAssign, setIncludeMakeupInAutoAssign] = useState(false)
  // 「ほかの講習期間にも割り振る」(2026-12-04)。既定 OFF・未消化講習のモーダルを開くたび OFF に戻す。
  // チェックを入れたときのモーダルの状態(オブジェクトそのもの)を覚え、今のモーダルと同じときだけ ON とみなす。
  // 開くたびに新しいオブジェクトになるので、開き直すと自動で OFF になる(開くボタン側に手を入れない)。
  const [extendLectureSessionsModal, setExtendLectureSessionsModal] = useState<StockActionModalState | null>(null)
  const extendLectureToOtherSessions = stockActionModal !== null && extendLectureSessionsModal === stockActionModal
  // 生徒選択モーダルの表示名検索クエリ（未消化講習・未消化振替で共用）
  const [stockStudentSearch, setStockStudentSearch] = useState('')
  const [autoAssignDebugReport, setAutoAssignDebugReport] = useState<AutoAssignDebugReport | null>(null)
  const [scheduleSyncTrigger, setScheduleSyncTrigger] = useState(0)
  // 別タブ自動同期のデバウンス遅延(ms)。通常編集は連打対策で1500ms、日程表コマ組みの移動は
  // 明示・低頻度操作なので次の1回だけ0msにして即同期する。0msにするのは移動確定側で、実際の同期発火時に
  // 1500へ戻す(即時 setScheduleSyncTrigger を別に足すと同期経路が二重化しスピナーが2回出るため統一する)。
  const scheduleSyncDelayRef = useRef(1500)
  const boardInteractionTokenRef = useRef(createInteractionLockToken('board'))
  const [interactionLockOwner, setInteractionLockOwner] = useState<InteractionSurface | null>(() => parseInteractionLockOwner(typeof window === 'undefined' ? null : window.localStorage.getItem(interactionLockStorageKey)))
  const [teacherMenu, setTeacherMenu] = useState<TeacherMenuState | null>(null)
  // spec-group-lesson §A/§B: 集団授業セルのメニューと出席者モーダル対象（モーダル本体は Phase 2）。
  const [groupClassMenu, setGroupClassMenu] = useState<GroupClassMenuState | null>(null)
  const [groupAttendanceTarget, setGroupAttendanceTarget] = useState<{ dateKey: string; band: GroupClassBand } | null>(null)
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([])
  const processedTeacherAutoAssignRequestIdRef = useRef<number | null>(null)
  // マウント(=教室ロード/リロード毎)で1回だけ、提出済み未配置の講師を自己修復するためのガード。
  const didReconcileSubmittedTeachersRef = useRef(false)
  const processedStudentScheduleRequestIdRef = useRef<number | null>(null)
  // 保護者からの休み連絡の自動処理(spec-parent-portal §0-5)。processed = 重複ガード(再マウントで消えるので App 側の消費と対)、
  // jumped = 対象日の週へジャンプ済みの requestId(ジャンプしても週が無いときに無限に待たないため)。
  const processedParentAbsenceRequestIdRef = useRef<number | null>(null)
  // 退塾スイープ: 同じ「名簿の内容 × 掃除の対象」で二重に走らせないための署名(同一マウント内の再実行防止)。
  // 掃除すると痕跡が消えて対象 0 になるので、正しさの保証は冪等性そのもの。これは無駄な再計算を防ぐ副ガード。
  const lastStudentWithdrawSweepSignatureRef = useRef<string>('')
  const parentAbsenceJumpedRequestIdRef = useRef<number | null>(null)
  // 「振替先を今決める」: 休みで在庫へ戻した直後、在庫一覧が更新されたレンダーで配置モードへ入るための受け渡し。
  const [pendingParentMakeupPlacement, setPendingParentMakeupPlacement] = useState<{ stockKey: string; originDate: string; originSlotNumber: number | null } | null>(null)
  // 配置モードの終了を App へ知らせるための印。selected=選択(selectedMakeupStockKey)が実際に立ったのを見たか。
  // 確認リストの「準備する」: 処理済みの requestId と、そのリクエストで週を移った回数(保護者連絡の ref とは別)。
  const processedChecklistPrepRequestIdRef = useRef<number | null>(null)
  const checklistPrepJumpRef = useRef<{ requestId: number; count: number } | null>(null)
  // 第 2 段（§E-2-4-2）: 盤面の準備・後片づけを当てたあと、次のレンダー（盤面の変化が入った weeks）で行うテンプレ保存の段。finish で捨てる。
  const checklistPrepTemplatePhaseRef = useRef<ChecklistPrepTemplatePhase | null>(null)
  // 第 4 段（§6）: 段を続ける準備の、次の段（盤面かテンプレが変わった次のレンダーで行う）。finish で捨てる。
  const checklistPrepSequenceRef = useRef<{ requestId: number; classroomId: string | null; state: ChecklistPrepSequenceState; queuedFromWeeks: SlotCell[][]; queuedFromPendingDesks: TemplatePendingDeskMap | null } | null>(null)
  const parentAbsencePlacementActiveRef = useRef(false)
  const parentAbsencePlacementSelectedSeenRef = useRef(false)
  // null = 基準未取り込み(初回/再マウント直後)。初回は除去せず基準記録のみ行う(resolveNewlyUnsubmittedSessionStudents)。
  // 基準は「提出済み集合」。提出→未提出へ実遷移した生徒だけを除去対象にし、トークン発行等で新規に
  // 現れた『初めから未提出』の生徒を誤除去しない(2026-07-06 厳密化)。空 Set 初期化は初回評価で
  // 既存の割振済み講習を消す回帰の原因だったため null 番兵にする。
  const prevSubmittedSessionStudentKeysRef = useRef<Set<string> | null>(null)
  const committedBoardChangeVersionRef = useRef(0)
  const lastSyncedCommittedBoardChangeVersionRef = useRef(0)
  // spec-group-lesson §A/§G: 集団授業の「ユーザー編集」フラグ。これが立っている受動 publish だけを
  // userInitiated:true(=保存/共有再公開する)として扱う。教室切替・ロードでは絶対に立たないので
  // クロス汚染(他教室データの誤書込み)を起こさない。集団のミューテーションでのみ true にする。
  const groupClassUserEditPendingRef = useRef(false)

  useEffect(() => {
    classroomSettingsRef.current = classroomSettings
  }, [classroomSettings])

  const handleEnterTemplateMode = useCallback(() => {
    const savedTemplate = classroomSettings.regularLessonTemplate
    const today = toDateKey(new Date())
    const filteredTemplate = resolveTemplateDiffBaseline({ template: savedTemplate, deskCount: classroomSettings.deskCount, teachers, students, todayKey: today })
    const templateBoardCells = filteredTemplate
      ? buildTemplateBoardCells({ template: filteredTemplate, teachers, students, deskCount: classroomSettings.deskCount })
      : copyBoardCellsForTemplate(cells)
    setTemplateCells(templateBoardCells)
    // Q39-5（オーナー確定 2026-10-14）: 差分反映の教室では反映開始日の既定を「来週の月曜」に（保存済みテンプレの反映日がそれより先ならその日）。
    // 旧方式（上書き）の教室は従来どおり「保存済みテンプレの反映日 or 今日」。
    setTemplateEffectiveStartDate(templateDiffApplyEnabled
      ? resolveDefaultTemplateEffectiveStartDate({ todayKey: today, savedEffectiveStartDate: filteredTemplate?.effectiveStartDate })
      : (filteredTemplate?.effectiveStartDate || today))
    setIsTemplateMode(true)
    setStudentMenu(null)
    setTeacherMenu(null)
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    setIsLectureStockOpen(false)
    setIsMakeupStockOpen(false)
    setTemplateEditDraft(null)
    setTemplateAddDraft(null)
    setTemplateUndoStack([])
    setTemplateRedoStack([])
    setStatusMessage(savedTemplate ? 'テンプレ編集中（前回のテンプレを読み込みました）。' : 'テンプレ編集中（コマ表の通常授業をコピーしました）。')
  }, [templateDiffApplyEnabled, cells, classroomSettings.deskCount, classroomSettings.regularLessonTemplate, students, teachers])

  const handleExitTemplateMode = useCallback(() => {
    setIsTemplateMode(false)
    setTemplateCells([])
    setStudentMenu(null)
    setTeacherMenu(null)
    setSelectedStudentId(null)
    setTemplateEditDraft(null)
    setTemplateAddDraft(null)
    setStatusMessage('コマ表に戻りました。')
  }, [])

  const pushTemplateUndo = useCallback((currentCells: SlotCell[]) => {
    setTemplateUndoStack((prev) => [...prev, { cells: currentCells.map((c) => ({ ...c, desks: c.desks.map((d) => ({ ...d, lesson: d.lesson ? { ...d.lesson, studentSlots: [...d.lesson.studentSlots] as [StudentEntry | null, StudentEntry | null] } : undefined })) })) }])
    setTemplateRedoStack([])
  }, [])

  const handleTemplateUndo = useCallback(() => {
    setTemplateUndoStack((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setTemplateRedoStack((redo) => [...redo, { cells: templateCells.map((c) => ({ ...c, desks: c.desks.map((d) => ({ ...d, lesson: d.lesson ? { ...d.lesson, studentSlots: [...d.lesson.studentSlots] as [StudentEntry | null, StudentEntry | null] } : undefined })) })) }])
      setTemplateCells(last.cells)
      return prev.slice(0, -1)
    })
  }, [templateCells])

  const handleTemplateRedo = useCallback(() => {
    setTemplateRedoStack((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setTemplateUndoStack((undo) => [...undo, { cells: templateCells.map((c) => ({ ...c, desks: c.desks.map((d) => ({ ...d, lesson: d.lesson ? { ...d.lesson, studentSlots: [...d.lesson.studentSlots] as [StudentEntry | null, StudentEntry | null] } : undefined })) })) }])
      setTemplateCells(last.cells)
      return prev.slice(0, -1)
    })
  }, [templateCells])

  // テンプレ差分反映の保存計画（spec-template-behavior §H・機能フラグ templateDiffApply ON の教室だけ）。
  // 保存本体（handleSaveRegularLessonTemplateByDiff）と保存前の確認文の件数（試し実行）の両方がこれを呼ぶ（Q32-1）。
  // ★旧方式との違い: 反映日以降の休日を消さない（Q2 改定）・抑止/希望回数補正/手動振替調整をクリアしない（Q10 改定）・
  //   在庫台帳を触らない（Q7〜Q9 改定・INV-06 拡張）。履歴・preTemplateRegularLessons・反映日の扱いは旧方式と同じ。
  // Q39: 「どのコマを突き合わせるか」の権威はこの 1 か所（試し実行と保存本体が同じ入力で同じ結果を得る・Q32-1）。
  //   基準＝保存時点の保存済みテンプレを編集画面と同じ在籍フィルタに通したもの（編集中に別の端末が保存しても、盤面が従う今のテンプレと比べる）。
  //   範囲＝テンプレ定義の差 ∪ 盤面の通常授業の行（regularLessons＝保存済みテンプレから作った行）と新しい行の差（regression-reviewer H-2b。
  //   退塾した講師が保存済みテンプレに残るコマなど、定義の差では見えないのに行が変わるコマを保存直後の再マージに任せない＝INV-03）。
  //   年度が違えば全コマ（H-2a・diffTemplateDefinitions の school-year）。
  const buildTemplateDiffSavePlan = useCallback((template: RegularLessonTemplate, createdAt: string, options?: { applyScope?: TemplateDiffApplyScope }) => {
    const normalizedTemplateRegularLessons = buildRegularLessonsFromTemplate({
      template,
      teachers,
      students,
    })
    const baselineTemplate = resolveTemplateDiffBaseline({ template: classroomSettings.regularLessonTemplate, deskCount: classroomSettings.deskCount, teachers, students, todayKey: toDateKey(new Date()) })
    const definitionDiff = diffTemplateDefinitions(baselineTemplate, template)
    const applyScope = options?.applyScope ?? resolveDefaultTemplateDiffApplyScope(definitionDiff)
    const extraSlotKeys = diffRegularLessonRowsBySlot(regularLessons, normalizedTemplateRegularLessons, resolveTemplateSchoolYear(template.effectiveStartDate))
    const previousEffectiveStartDate = [baselineTemplate?.effectiveStartDate ?? '', classroomSettings.templateFreezeBeforeDate ?? ''].sort().pop() || null
    const slotFilter = resolveTemplateDiffSlotFilter({ diff: definitionDiff, scope: applyScope, previousEffectiveStartDate, extraSlotKeys })
    const scopedSlotCount = new Set([...definitionDiff.changedSlotKeys, ...extraSlotKeys]).size
    // spec-template-behavior Q16/Q18: 履歴は「新反映日以上の旧履歴を捨て新テンプレを追加」・最新3件まで（旧方式と同じ）。
    const prevHistory = classroomSettings.regularLessonTemplateHistory ?? []
    const nextHistory = [
      ...prevHistory.filter((h) => h.effectiveStartDate < template.effectiveStartDate),
      template,
    ].slice(-REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT)
    const preTemplateRegularLessons = prevHistory.length === 0
      ? (classroomSettings.preTemplateRegularLessons ?? regularLessons)
      : classroomSettings.preTemplateRegularLessons
    // ★holidayDates はそのまま（filterTemplateOverwriteHolidayDates を通さない・Q2 改定）。
    const nextClassroomSettings: ClassroomSettings = {
      ...classroomSettings,
      regularLessonTemplate: template,
      regularLessonTemplateHistory: nextHistory,
      preTemplateRegularLessons,
      templateFreezeBeforeDate: template.effectiveStartDate,
    }
    const diff = computeTemplateDiffApplyForBoard({
      weeks,
      classroomSettings: nextClassroomSettings,
      scheduleCountAdjustments,
      teachers,
      students,
      regularLessons: normalizedTemplateRegularLessons,
      effectiveStartDate: template.effectiveStartDate,
      suppressedRegularLessonOccurrences,
      templatePendingDesks,
      createdAt,
      // Q39: 変えたコマだけ突き合わせる（試し実行と保存本体に同じ絞り込みを渡す）。
      slotFilter,
      // Q40: 在庫台帳は読むだけ（在庫由来の振替の根拠・以前の保存が積んだ origin の取り下げ）。抑止した origin も在庫と同じ入力で渡す。
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      // 決定記録 46（Q40-9）: 保存前のテンプレの行（時限を変えた生徒の丸ごと振替の振替を新しい時限へ動かす）。
      previousRegularLessons: regularLessons,
      // 2026-11-10（緑が丘の報告・INV-02）: 保存**前**の履歴とテンプレ適用前の通常授業（nextClassroomSettings ではない）。保存済みのテンプレが未来の反映日の版でも、
      // 並びの戻しの基準・時限の追従の比較相手を「その日付に効いていた保存前のテンプレ」で作る。
      previousRegularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      previousPreTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
    })
    // 範囲の説明は差分反映の後に作る（Q39-9 でその日を全コマにした日を入口から写す・regression-reviewer M-1）。
    const baseScopeNote = describeTemplateDiffScope(definitionDiff, applyScope, extraSlotKeys)
    const scopeNote: TemplateDiffScopeNote = baseScopeNote.scope === 'changed-slots' && diff.scopedFullDates.length > 0 ? { ...baseScopeNote, fullDates: diff.scopedFullDates } : baseScopeNote
    return { normalizedTemplateRegularLessons, nextClassroomSettings, diff, definitionDiff, applyScope, scopeNote, slotFilter, scopedSlotCount }
  }, [classroomSettings, manualMakeupAdjustments, regularLessons, students, suppressedMakeupOrigins, suppressedRegularLessonOccurrences, teachers, templatePendingDesks, weeks])

  // テンプレ保存（差分反映＋保留・機能フラグ templateDiffApply ON の教室だけ・Issue #72）。
  // 反映日以降の机ごとに突き合わせ（印の無い机だけ置き換え・印のある机は残す／採用／保留）、講師はテンプレに揃える。
  // 在庫台帳（manualMakeupAdjustments / manualLectureStockCounts 等）は触らない。抑止は Q21-11 / Q35 の追加だけ、希望回数は Q35-8 の −1 だけ。
  // 戻り値（保存した計画の件数・生徒ごとの理由・範囲）は確認リストの「準備する」第 2 段が結果の文の「詳細」に使う（§E-2-4-2）。手で保存する呼び出しは使わない（動きは不変）。
  const handleSaveRegularLessonTemplateByDiff = useCallback((template: RegularLessonTemplate, options?: { applyScope?: TemplateDiffApplyScope }): ChecklistPrepTemplateSaveResult => {
    // テンプレ保存前にバックアップを保存（非同期、完了を待たない）。旧方式と同じ（Q32-2）。
    if (onPreTemplateSaveBackup) {
      void onPreTemplateSaveBackup()
    }
    const plan = buildTemplateDiffSavePlan(template, new Date().toISOString(), { applyScope: options?.applyScope })
    onUpdateClassroomSettings(plan.nextClassroomSettings)
    onReplaceRegularLessons?.(plan.normalizedTemplateRegularLessons)

    const addedSuppressed = plan.diff.addedSuppressedRegularLessonOccurrences
    // Q36: 写しを外した同日移動の抑止キーは取り除く（残すと、その日の通常授業がテンプレの位置にも写しの位置にも無くなる）。
    const removedSuppressed = new Set(plan.diff.removedSuppressedRegularLessonOccurrences)
    const baseSuppressed = removedSuppressed.size > 0
      ? suppressedRegularLessonOccurrences.filter((key) => !removedSuppressed.has(key))
      : suppressedRegularLessonOccurrences
    const nextSuppressedRegularLessonOccurrences = addedSuppressed.length > 0
      ? [...baseSuppressed, ...addedSuppressed]
      : baseSuppressed
    // Q35-8（オーナー決定 2026-10-02「希望回数も補正して＝盤面の回数と同じ思想」）: 丸ごと振替した日に置かなかった生徒は、
    // 同じ日の実配置に同じ生徒×科目が残らなければ単発削除と同じ −1（判定は差分反映が「既存を採用」と同じ関数で済ませている）。
    // 対象はテンプレの通常授業だけ（lessonType='regular'）なので decrementSubjectSlots は常に false＝帳簿は scheduleCountAdjustments 一本
    // （「既存を採用」と同じ前提・regression-reviewer L-2。講習が対象になることはない）。
    let nextScheduleCountAdjustments = scheduleCountAdjustments
    for (const target of plan.diff.wholeDayTransferCountAdjustments) {
      nextScheduleCountAdjustments = resolveDeletedStudentCountAccounting(nextScheduleCountAdjustments, target.student, target.dateKey).nextAdjustments
    }
    // Q40-2-4（オーナー確定 2026-10-14・INV-06 の唯一の例外）: 丸ごと振替した日に足した生徒で振替先に空きが無く、その日が休日でないときだけ、
    // 未消化振替の origin を台帳に 1 件積む（休日なら自動の不足 origin に任せる）。鍵は管理生徒 ID（テンプレの生徒は必ず管理生徒）。
    // 積む origin には理由ラベル（TEMPLATE_TRANSFER_STOCK_REASON）を付け、その生徒×科目を後のテンプレ保存でその曜日から外したら同じ保存が取り下げる（M-2・足す→外すで台帳が元に戻る）。
    let nextManualMakeupAdjustments = manualMakeupAdjustments
    for (const removal of plan.diff.manualMakeupOriginRemovals) {
      nextManualMakeupAdjustments = removeTemplateTransferMakeupOrigin(nextManualMakeupAdjustments, removal.stockKey, removal.dateKey, removal.slotNumber)
    }
    for (const addition of plan.diff.manualMakeupOriginAdditions) {
      nextManualMakeupAdjustments = appendTemplateTransferMakeupOrigin(nextManualMakeupAdjustments, resolveTemplateTransferStockKey(addition.student), addition.dateKey, addition.slotNumber)
    }
    if (nextManualMakeupAdjustments !== manualMakeupAdjustments) setManualMakeupAdjustments(nextManualMakeupAdjustments)
    const nextWeeks = plan.diff.nextWeeks
    // テンプレ保存のあとは「元に戻す／やり直し」の履歴を空にする(オーナー指示 2026-11-01「テンプレ保存後の元に戻すの巻き戻し範囲を調べる」)。
    // テンプレ保存は盤面の履歴(undoStack)に自分の項目を積まないため、保存後に「元に戻す」を押すと**保存の 1 つ前の手操作の項目**が当たり、
    // テンプレ保存の結果とその手操作がまとめて巻き戻っていた(テスト教室 2026-10-31: 手で置いた講習とテンプレで足した生徒が一度に消えた)。
    // テンプレ保存はテンプレ定義(通常授業の行)も変えるので盤面だけ戻しても再マージで食い違う。戻したいときはテンプレを直して保存し直す。
    setUndoStack([])
    setRedoStack([])
    setWeeks(nextWeeks)
    setTemplatePendingDesks(plan.diff.nextPendingDesks)
    if (nextSuppressedRegularLessonOccurrences !== suppressedRegularLessonOccurrences) {
      setSuppressedRegularLessonOccurrences(nextSuppressedRegularLessonOccurrences)
    }
    if (nextScheduleCountAdjustments !== scheduleCountAdjustments) {
      setScheduleCountAdjustments(cloneScheduleCountAdjustments(nextScheduleCountAdjustments))
    }
    recordOperationTrace('board-rebuild', `通常授業テンプレ保存・差分反映${plan.scopeNote.scope === 'changed-slots' ? `（変えたコマだけ: ${[...plan.scopeNote.slotLabels, ...plan.scopeNote.extraSlotLabels].join('・')}）` : ''}: ${summarizeWeeksDiff(weeks, nextWeeks) || '机の変化なし'}`)
    committedBoardChangeVersionRef.current += 1
    onBoardStateChange?.({
      weeks: cloneWeeksForPublish(applyClassroomAvailability(nextWeeks, plan.nextClassroomSettings)),
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      suppressedRegularLessonOccurrences: [...nextSuppressedRegularLessonOccurrences],
      scheduleCountAdjustments: cloneScheduleCountAdjustments(nextScheduleCountAdjustments),
      manualMakeupAdjustments: cloneOriginMap(nextManualMakeupAdjustments),
      suppressedMakeupOrigins: cloneOriginMap(suppressedMakeupOrigins),
      fallbackMakeupStudents: { ...fallbackMakeupStudents },
      manualLectureStockCounts: { ...manualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(manualLectureStockOrigins),
      fallbackLectureStockStudents: { ...fallbackLectureStockStudents },
      groupClassEntries: cloneGroupClassEntryMap(groupClassEntries),
      ...buildTemplatePendingDesksPayload(plan.diff.nextPendingDesks),
      isLectureStockOpen,
      isMakeupStockOpen,
      studentScheduleRange,
      teacherScheduleRange,
    }, { userInitiated: true })
    // ナビバーは 1 行だけ（オーナー指示 2026-10-24）。内訳の文は操作の記録に残す（報告・開発ダッシュボードで読める）。
    recordOperationTrace('board-rebuild', buildTemplateDiffSavedMessage(template.effectiveStartDate, plan.diff.summary, plan.scopeNote))
    setStatusMessage(buildTemplateDiffSavedHeadline(template.effectiveStartDate, plan.diff.summary))

    setIsTemplateMode(false)
    setTemplateCells([])
    setTemplateSaveConfirm(null)
    return { summary: plan.diff.summary, studentNotes: plan.diff.studentNotes, scopeNote: plan.scopeNote }
  }, [buildTemplateDiffSavePlan, fallbackLectureStockStudents, fallbackMakeupStudents, groupClassEntries, isLectureStockOpen, isMakeupStockOpen, manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, onBoardStateChange, onPreTemplateSaveBackup, onReplaceRegularLessons, onUpdateClassroomSettings, scheduleCountAdjustments, selectedCellId, selectedDeskIndex, studentScheduleRange, suppressedMakeupOrigins, suppressedRegularLessonOccurrences, teacherScheduleRange, weekIndex, weeks])

  const handleSaveRegularLessonTemplate = useCallback((template: RegularLessonTemplate, overwrite: boolean) => {
    // テンプレ上書き前にバックアップを保存（非同期、完了を待たない）
    if (overwrite && onPreTemplateSaveBackup) {
      void onPreTemplateSaveBackup()
    }

    const normalizedTemplateRegularLessons = buildRegularLessonsFromTemplate({
      template,
      teachers,
      students,
    })

    // テンプレート履歴を更新: effectiveStartDate >= 新テンプレの開始日を除去し、新テンプレを追加。
    // spec-template-behavior Q16: 履歴は最新3件まで保管（古い側を破棄）。
    const prevHistory = classroomSettings.regularLessonTemplateHistory ?? []
    const nextHistory = [
      ...prevHistory.filter((h) => h.effectiveStartDate < template.effectiveStartDate),
      template,
    ].slice(-REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT)

    // 初回テンプレ保存時、テンプレ適用前の通常授業データを保存（予定回数計算用）
    const preTemplateRegularLessons = prevHistory.length === 0
      ? (classroomSettings.preTemplateRegularLessons ?? regularLessons)
      : classroomSettings.preTemplateRegularLessons

    onUpdateClassroomSettings({
      ...classroomSettings,
      ...(overwrite ? { holidayDates: filterTemplateOverwriteHolidayDates(classroomSettings.holidayDates, template.effectiveStartDate) } : {}),
      regularLessonTemplate: template,
      regularLessonTemplateHistory: nextHistory,
      preTemplateRegularLessons,
      ...(overwrite ? { templateFreezeBeforeDate: template.effectiveStartDate } : {}),
    })
    onReplaceRegularLessons?.(normalizedTemplateRegularLessons)

    if (overwrite) {
      const effectiveStart = template.effectiveStartDate

      // Return makeup/lecture students to stock before clearing
      let nextManualLectureStockCounts = { ...manualLectureStockCounts }
      let nextManualLectureStockOrigins = cloneManualLectureStockOrigins(manualLectureStockOrigins)
      const nextFallbackLectureStockStudents = { ...fallbackLectureStockStudents }
      let nextManualMakeupAdjustments = Object.fromEntries(
        Object.entries(manualMakeupAdjustments)
          .map(([key, origins]) => [key, origins.filter((origin) => origin.dateKey < effectiveStart)])
          .filter(([, origins]) => (origins as ManualMakeupOrigin[]).length > 0),
      ) as MakeupOriginMap
      const nextFallbackMakeupStudents = { ...fallbackMakeupStudents }
      let restoredCount = 0

      for (const week of weeks) {
        for (const cell of week) {
          const isInEffectiveRange = cell.dateKey >= effectiveStart
          if (!isInEffectiveRange) continue
          for (const desk of cell.desks) {
            // (A) effectiveStart以降の通常授業セル: 振替・講習を未消化へ返す
            for (const student of desk.lesson?.studentSlots ?? []) {
              if (!student) continue
              if (student.lessonType === 'special' && student.specialStockSource === 'session') {
                const lectureStudentKey = resolveLectureStockStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
                const lectureStockKey = buildLectureStockKey(lectureStudentKey, student.subject, student.specialSessionId)
                nextManualLectureStockCounts = appendLectureStockCount(nextManualLectureStockCounts, lectureStockKey)
                nextManualLectureStockOrigins = appendManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey, {
                  displayName: resolveBoardStudentDisplayName(student.name),
                  sessionId: student.specialSessionId,
                  originDateKey: student.makeupSourceDate ?? cell.dateKey,
                  originSlotNumber: parseOriginSlotNumber(student.makeupSourceLabel) ?? cell.slotNumber,
                })
                if (!managedStudentByAnyName.get(student.name)) {
                  nextFallbackLectureStockStudents[lectureStockKey] = {
                    displayName: resolveBoardStudentDisplayName(student.name),
                    subject: student.subject,
                  }
                }
                restoredCount += 1
              }
              if (student.lessonType === 'makeup' && !student.manualAdded) {
                const stockKey = buildMakeupStockKey(resolveBoardStudentStockId(student), student.subject)
                // Pre-freeze origins are already preserved by the initial dateKey < effectiveStart filter.
                // Re-appending them would create duplicate stock entries.
                // Post-freeze origins は復元しない:
                // テンプレ上書きで全抑制がクリアされ通常授業が再配置されるため、
                // 手動調整を復元すると「ボード上に通常授業 + ストックに未消化」の二重計上が発生する。
                // 実際のショートage（占有スロット、休日）は管理セル再構築で自動再計算される。
                const managedStudent = managedStudentByAnyName.get(student.name)
                if (!managedStudent) {
                  nextFallbackMakeupStudents[stockKey] = {
                    studentName: student.name,
                    displayName: resolveBoardStudentDisplayName(student.name),
                    subject: student.subject,
                  }
                }
                restoredCount += 1
              }
            }
            // (C) effectiveStart以降のabsent statusSlots が作った未消化振替・講習を相殺
            // ※ studentSlots ループの外で1回だけ処理する（二重相殺を防止）
            for (const statusEntry of desk.statusSlots ?? []) {
              if (!statusEntry || statusEntry.status !== 'absent') continue
              if (statusEntry.lessonType === 'special' && statusEntry.specialStockSource === 'session') {
                const lectureStudentKey = resolveLectureStockStudentKey(statusEntry, managedStudentByAnyName, resolveBoardStudentDisplayName)
                const lectureStockKey = buildLectureStockKey(lectureStudentKey, statusEntry.subject, statusEntry.specialSessionId ?? '')
                // ⚠️ ここは欠席解除(handleClearStudentStatus)とは意味が異なる。reconsumeSessionLectureStock で
                // 「単純化・統一」してはいけない（2026-07-17 の INV 監査で新規回帰と判明・回帰源）。
                // テンプレ上書きは範囲(>=effectiveStart)を一掃し「盤面配置 + 未消化 = 提出希望数」へ戻す処理
                // （8436bf5）。分岐A が配置済みを +1 返した時点で台帳は均衡(=0)しており、欠席分の +1 は既に
                // 未消化へ計上済み。ここで appendLectureStockCount(-1) の純減を積むと欠席数ぶん未消化が過少計上
                // になる（盤面0なのに在庫が減る）。欠席解除(site#2)は生徒を盤面へ再配置するので -1 が正、という
                // 対称性がここには無い。freeze 境界(凍結前配置が残る)絡みの過少/過剰は別課題(Issue #48・要分析)。
                nextManualLectureStockCounts = removeLectureStockCount(nextManualLectureStockCounts, lectureStockKey)
                nextManualLectureStockOrigins = removeManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey, {
                  sessionId: statusEntry.specialSessionId,
                  originDateKey: statusEntry.makeupSourceDate ?? cell.dateKey,
                  originSlotNumber: parseOriginSlotNumber(statusEntry.makeupSourceLabel) ?? cell.slotNumber,
                })
              } else if (statusEntry.lessonType === 'regular' || !statusEntry.makeupSourceDate) {
                const restoredStudent = buildStudentEntryFromStatus(statusEntry)
                const stockKey = buildMakeupStockKey(resolveBoardStudentStockId(restoredStudent), statusEntry.subject)
                // INV-06（2026-11-07）: 休みで積んだのと同じ時限で外す（休み解除と同じ）。
                nextManualMakeupAdjustments = removeMakeupOrigin(nextManualMakeupAdjustments, stockKey, resolveOriginalRegularDate(restoredStudent, statusEntry.dateKey), resolveLessonMakeupOriginSlotNumber(restoredStudent, cell.slotNumber))
              }
            }
          }
        }
      }

      setManualLectureStockCounts({ ...nextManualLectureStockCounts })
      setManualLectureStockOrigins(cloneManualLectureStockOrigins(nextManualLectureStockOrigins))
      setFallbackLectureStockStudents({ ...nextFallbackLectureStockStudents })
      setManualMakeupAdjustments(cloneOriginMap(nextManualMakeupAdjustments))
      setFallbackMakeupStudents(nextFallbackMakeupStudents)

      // (D) effectiveStart以降に削除された通常授業・振替の suppressed 抑制をクリア
      // （テンプレで通常授業が再生成されるため、抑制が残ると未消化が正しく計算されない）
      const nextSuppressedMakeupOrigins = Object.fromEntries(
        Object.entries(suppressedMakeupOrigins)
          .map(([key, origins]) => [key, origins.filter((origin) => origin.dateKey < effectiveStart)])
          .filter(([, origins]) => (origins as ManualMakeupOrigin[]).length > 0),
      ) as MakeupOriginMap

      // (E) effectiveStart以降の授業削除による希望回数補正をクリア
      // （テンプレで通常授業が再生成されるため、削除補正が残ると希望回数が二重に減る）
      const nextScheduleCountAdjustments = scheduleCountAdjustments.filter((adj) => adj.dateKey < effectiveStart)

      // (F) effectiveStart以降の通常授業抑制をクリア（テンプレで通常授業が再生成されるため）
      const nextSuppressedRegularLessonOccurrences = suppressedRegularLessonOccurrences.filter((key) => {
        const parts = key.split('__')
        const dateKey = parts[2] ?? ''
        return dateKey < effectiveStart
      })

      const clearedWeeks = weeks.map((week) =>
        week.map((cell) => {
          if (cell.dateKey >= effectiveStart) {
            // effectiveStart以降は全てクリア
            return {
              ...cell,
              desks: cell.desks.map((desk) => ({
                ...desk,
                teacher: '',
                manualTeacher: false,
                teacherAssignmentSource: undefined,
                teacherAssignmentSessionId: undefined,
                teacherAssignmentTeacherId: undefined,
                memoSlots: undefined,
                statusSlots: undefined,
                lesson: undefined,
              })),
            }
          }
          // effectiveStart以前のセルは一切変更しない（禁忌: テンプレ反映日以前のコマ表は不変）
          return cell
        }),
      )

      // テンプレ上書き直後に managed overlay を即時適用する。
      // setWeeks(clearedWeeks) だけでは管理データ反映が次回マウント時まで遅延し、
      // その間ストック計算が空セルを参照して未消化が増加するバグが発生する。
      const nextClassroomSettingsForOverlay: ClassroomSettings = {
        ...classroomSettings,
        holidayDates: filterTemplateOverwriteHolidayDates(classroomSettings.holidayDates, template.effectiveStartDate),
        regularLessonTemplate: template,
        regularLessonTemplateHistory: nextHistory,
        templateFreezeBeforeDate: template.effectiveStartDate,
      }
      const allManagedWeeks: SlotCell[][] = []
      const overlaidWeeks = clearedWeeks.map((week) => {
        const firstDateKey = week[0]?.dateKey ?? ''
        if (!firstDateKey) return week
        const lastDateKey = week[week.length - 1]?.dateKey ?? ''
        if (lastDateKey < effectiveStart) return week
        const weekStart = getWeekStart(parseDateKey(firstDateKey))
        const managedWeek = createBoardWeek(weekStart, {
          classroomSettings: nextClassroomSettingsForOverlay,
          teachers,
          students,
          regularLessons: normalizedTemplateRegularLessons,
        })
        allManagedWeeks.push(managedWeek)
        const preFreezeBoard = week.filter((c) => c.dateKey < effectiveStart)
        const postFreezeBoard = week.filter((c) => c.dateKey >= effectiveStart)
        const postFreezeManaged = managedWeek.filter((c) => c.dateKey >= effectiveStart)
        const postFreezeOverlaid = overlayBoardWeeksOnScheduleCells(postFreezeManaged, [postFreezeBoard], nextSuppressedRegularLessonOccurrences, buildTeacherAliasResolver(teachers))
        return [...preFreezeBoard, ...postFreezeOverlaid].sort((a, b) => {
          if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey)
          return a.slotNumber - b.slotNumber
        })
      })

      // テンプレ保存のあとは「元に戻す／やり直し」の履歴を空にする(オーナー指示 2026-11-01「テンプレ保存後の元に戻すの巻き戻し範囲を調べる」)。
      // テンプレ保存は盤面の履歴(undoStack)に自分の項目を積まないため、保存後に「元に戻す」を押すと**保存の 1 つ前の手操作の項目**が当たり、
      // テンプレ保存の結果とその手操作がまとめて巻き戻っていた(テスト教室 2026-10-31: 手で置いた講習とテンプレで足した生徒が一度に消えた)。
      // テンプレ保存はテンプレ定義(通常授業の行)も変えるので盤面だけ戻しても再マージで食い違う。戻したいときはテンプレを直して保存し直す。
      setUndoStack([])
      setRedoStack([])
      setWeeks(overlaidWeeks)
      setScheduleCountAdjustments(cloneScheduleCountAdjustments(nextScheduleCountAdjustments))
      setSuppressedMakeupOrigins(nextSuppressedMakeupOrigins)
      setSuppressedRegularLessonOccurrences(nextSuppressedRegularLessonOccurrences)
      // spec-template-behavior Q33-3: 旧方式(上書き)は反映日以降の机を丸ごと作り直すので、反映日以降の保留も一緒に消す
      // (反映日より前・盤面に無いキーは残す)。保留の無い教室(本番 3 教室)では何も変わらない(同じ参照が返る)。
      const nextTemplatePendingDesks = pruneTemplatePendingDesksOnOrAfter(templatePendingDesks, weeks, effectiveStart)
      if (nextTemplatePendingDesks !== templatePendingDesks) setTemplatePendingDesks(nextTemplatePendingDesks)
      recordOperationTrace('board-rebuild', `通常授業テンプレ保存・反映: ${summarizeWeeksDiff(weeks, overlaidWeeks) || '机の変化なし'}`)
      committedBoardChangeVersionRef.current += 1
      onBoardStateChange?.({
        weeks: cloneWeeksForPublish(applyClassroomAvailability(overlaidWeeks, nextClassroomSettingsForOverlay)),
        weekIndex,
        selectedCellId,
        selectedDeskIndex,
        suppressedRegularLessonOccurrences: [...nextSuppressedRegularLessonOccurrences],
        scheduleCountAdjustments: cloneScheduleCountAdjustments(nextScheduleCountAdjustments),
        manualMakeupAdjustments: cloneOriginMap(nextManualMakeupAdjustments),
        suppressedMakeupOrigins: cloneOriginMap(nextSuppressedMakeupOrigins),
        fallbackMakeupStudents: { ...nextFallbackMakeupStudents },
        manualLectureStockCounts: { ...nextManualLectureStockCounts },
        manualLectureStockOrigins: cloneManualLectureStockOrigins(nextManualLectureStockOrigins),
        fallbackLectureStockStudents: { ...nextFallbackLectureStockStudents },
        groupClassEntries: cloneGroupClassEntryMap(groupClassEntries),
        ...buildTemplatePendingDesksPayload(nextTemplatePendingDesks),
        isLectureStockOpen,
        isMakeupStockOpen,
        studentScheduleRange,
        teacherScheduleRange,
      }, { userInitiated: true })
      if (restoredCount > 0) {
        setStatusMessage(`テンプレを保存しました（${template.effectiveStartDate} 以降を作り直し・振替/講習 ${restoredCount}件は未消化へ）。`)
      } else {
        setStatusMessage(`テンプレを保存しました（${template.effectiveStartDate} 以降を作り直し）。`)
      }
    } else {
      setStatusMessage(`テンプレを保存しました（${template.effectiveStartDate} 以降を作り直し）。`)
    }

    setIsTemplateMode(false)
    setTemplateCells([])
    setTemplateSaveConfirm(null)
  }, [classroomSettings, fallbackLectureStockStudents, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, onPreTemplateSaveBackup, onReplaceRegularLessons, onUpdateClassroomSettings, students, teachers, weeks, suppressedRegularLessonOccurrences, scheduleCountAdjustments, suppressedMakeupOrigins, templatePendingDesks])

  useEffect(() => {
    if (!onBoardStateChange) return
    // 集団授業のユーザー編集フラグはどの分岐でも必ず消費する(教室切替などへ漏らさない)。
    const isGroupClassUserEdit = groupClassUserEditPendingRef.current
    groupClassUserEditPendingRef.current = false
    if (lastSyncedCommittedBoardChangeVersionRef.current !== committedBoardChangeVersionRef.current) {
      lastSyncedCommittedBoardChangeVersionRef.current = committedBoardChangeVersionRef.current
      return
    }
    bumpMemCounter('board-sync-publish')
    onBoardStateChange({
      weeks: cloneWeeksForPublish(normalizedWeeks),
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      suppressedRegularLessonOccurrences: [...suppressedRegularLessonOccurrences],
      scheduleCountAdjustments: cloneScheduleCountAdjustments(scheduleCountAdjustments),
      manualMakeupAdjustments: cloneOriginMap(manualMakeupAdjustments),
      suppressedMakeupOrigins: cloneOriginMap(suppressedMakeupOrigins),
      fallbackMakeupStudents: { ...fallbackMakeupStudents },
      manualLectureStockCounts: { ...manualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(manualLectureStockOrigins),
      fallbackLectureStockStudents: { ...fallbackLectureStockStudents },
      groupClassEntries: cloneGroupClassEntryMap(groupClassEntries),
      ...buildTemplatePendingDesksPayload(templatePendingDesks),
      isLectureStockOpen,
      isMakeupStockOpen,
      studentScheduleRange,
      teacherScheduleRange,
      // 集団のユーザー編集のときだけ userInitiated:true(=保存/共有再公開)。それ以外(ロード/教室切替/
      // 受動再計算)は false のまま＝一切書き込まない(クロス汚染防止)。
    }, { userInitiated: isGroupClassUserEdit })
  }, [
    fallbackLectureStockStudents,
    fallbackMakeupStudents,
    groupClassEntries,
    isLectureStockOpen,
    isMakeupStockOpen,
    manualLectureStockOrigins,
    manualLectureStockCounts,
    manualMakeupAdjustments,
    normalizedWeeks,
    onBoardStateChange,
    scheduleCountAdjustments,
    selectedCellId,
    selectedDeskIndex,
    suppressedRegularLessonOccurrences,
    studentScheduleRange,
    suppressedMakeupOrigins,
    teacherScheduleRange,
    templatePendingDesks,
    weekIndex,
  ])

  // 盤面を開いたときの再反映の痕跡(2026-11-09・spec-developer-report §D-3): createInitialBoardSnapshot が保存版から作り直した差を、マウントで 1 回だけ残す
  // (教室の読み込み・ほかの画面から戻ったとき。盤面は board 画面でだけ描かれるので、基本データの変更はほぼこちらに出る)
  // (ref で 1 回・StrictMode の effect の二重実行でも 1 回・INV-03)。保存版が無い(初期の盤面を作った)ときは残さない。盤面には触らない(INV-02)。
  useEffect(() => {
    if (didTraceInitialRemergeRef.current) return
    didTraceInitialRemergeRef.current = true
    const savedWeeks = initialSavedWeeksRef.current
    if (!savedWeeks?.length) return
    const initialWeeks = initialBoardSnapshotRef.current?.weeks
    if (!initialWeeks) return
    recordAutoBoardChange('board-rebuild', '盤面を開いたときの再反映', savedWeeks, initialWeeks)
  }, [])

  useEffect(() => {
    bumpMemCounter('overlay-recompute')
    const todayJstKey = getJstTodayDateKey()
    // 退塾ボタン/編集での退塾日入力はどちらも students を更新するので、この effect でその場に盤面へ反映される。
    const remergeParams = {
      classroomSettings,
      teachers,
      students,
      regularLessons,
      suppressedRegularLessonOccurrences,
      todayKey: todayJstKey,
      // 第 2 版（spec-template-conflict-v2 §2-2〜§2-4）: フラグ templateDiffApply の教室だけ。保留の下段の手入力も規則の材料にする
      // （保留マップは ref で読む＝保留の片づけのたびに再マージを走らせない。保留マップが変わる操作はどれも commitWeeks を通る）。
      templateOriginRules: templateDiffApplyEnabled ? { pendingDesks: templatePendingDesksRef.current } : null,
    }
    // 自動処理の操作痕跡(2026-11-09・spec-developer-report §D-3): 今の盤面から再反映を 1 回作り、変わった机をここ(effect の本体)で残す。
    // ★setWeeks の関数更新の中では記録しない(StrictMode は関数更新を 2 回呼ぶ・INV-03)。同じ入力の 2 回目(effect の二重実行)も残さない。
    // ★盤面は今までと同じ(INV-02): 関数更新は buildRemergeWeeksUpdater が、盤面がこのままなら作った結果を、待ちの更新があればその盤面から作り直した結果を返す。
    //   保留マップの ref は描画の中でしか書き換わらないので、ここで読んでも関数更新の中で読んでも同じ値。
    // 再反映を呼ぶのはこの 1 か所(経路ごとの呼び出しの数は studentWithdrawSweep / studentWithdrawDateExclusive のテストが字面で固定)。
    const remerge = (currentWeeks: SlotCell[][]) => remergeBoardWeeksWithManagedData(currentWeeks, remergeParams)
    const baseWeeks = weeksRef.current
    const remergedWeeks = remerge(baseWeeks)
    const traceInputs = [classroomSettings, teachers, students, regularLessons, suppressedRegularLessonOccurrences, templateDiffApplyEnabled, baseWeeks]
    if (!isSameRemergeTraceInputs(lastRemergeTraceInputsRef.current, traceInputs)) {
      lastRemergeTraceInputsRef.current = traceInputs
      recordAutoBoardChange('board-rebuild', '再反映(基本データ・テンプレの変更)', baseWeeks, remergedWeeks)
    }
    setWeeks(buildRemergeWeeksUpdater(baseWeeks, remergedWeeks, remerge))
  }, [classroomSettings, teachers, students, regularLessons, suppressedRegularLessonOccurrences, templateDiffApplyEnabled])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const runtimeWindow = getSchedulePopupRuntimeWindow()
    if (!isStudentScheduleOpen && !isTeacherScheduleOpen) {
      runtimeWindow.__lessonScheduleBoardWeeks = undefined
      return
    }
    runtimeWindow.__lessonScheduleBoardWeeks = normalizedWeeks
  }, [isStudentScheduleOpen, isTeacherScheduleOpen, normalizedWeeks])

  useEffect(() => {
    // Issue #46 同型: 未処理の1件だけを処理し、処理したら App 側の一過性 state を消費(null)する。
    // これをしないと盤面 key 再マウントで processedRef が消え、古い unassign(講師の登録解除)が
    // 再発火して講師が盤面から削除操作なしに勝手に消える。
    if (!shouldProcessTeacherAutoAssignRequest(teacherAutoAssignRequest, processedTeacherAutoAssignRequestIdRef.current)) return
    const request = teacherAutoAssignRequest!
    // セッション/講師が未ロードの間は消費せず、同マウント内での再評価(deps 変化)に委ねる。
    // ここで消費すると、データ到着前に来たリクエストを取りこぼす(reconcile と同じ待ち条件)。
    if (specialSessions.length === 0 || teachers.length === 0) return

    // 処理に着手した時点で重複ガードを立て、App 側の一過性 state も消費済み(null)にさせる。
    // これにより盤面 key 再マウント(processedRef リセット)後も同じリクエストが再発火しない。
    processedTeacherAutoAssignRequestIdRef.current = request.requestId
    onTeacherAutoAssignRequestProcessed?.(request.requestId)

    const result = applyTeacherAutoAssignRequest({
      weeks,
      items: request.items,
      specialSessions,
      teachers,
      students,
      regularLessons,
      classroomSettings,
      // spec-template-behavior Q31: 保留（2 行）の机は空き机に数えない・詰め直しで動かさない（フラグ OFF は null）。
      templatePendingDesks: activeTemplatePendingDesks,
    })

    if (result.hasChanges) {
      commitWeeks(
        result.nextWeeks,
        weekIndex + result.weekIndexOffset,
        selectedCellId,
        selectedDeskIndex,
      )
      // ★2 操作ログ(自動処理): QR 提出/登録解除に伴う講師の自動登録・解除を1件ずつ残す。
      for (const message of result.messages) {
        recordOperationEvent('auto-teacher-assign', { requestId: request.requestId, itemCount: request.items.length, message })
      }
      // 自動処理の操作痕跡(2026-11-09): QR 提出の反映が机を変えた差を残す(室長が日程表で押した「登録」は手の操作なので残さない)。
      // 頼みは requestId で 1 回だけ処理される(Issue #46)ので、記録も 1 回(INV-03)。
      if (request.source === 'qr-submission') recordAutoBoardChange('auto', 'QR 提出の反映', weeks, result.nextWeeks)
    }
    if (result.messages.length > 0) {
      setStatusMessage(result.messages[result.messages.length - 1])
    }
  }, [activeTemplatePendingDesks, classroomSettings, onTeacherAutoAssignRequestProcessed, regularLessons, selectedCellId, selectedDeskIndex, specialSessions, students, teacherAutoAssignRequest, teachers, weekIndex, weeks])

  // 起動時の自己修復(2026-06-30): 提出済み(countSubmitted=true)なのに盤面に居ない講師を配置し直す。
  // 盤面は boardMountKey で教室ロード/リロード毎に再マウントされ、その時 specialSessions と weeks は
  // 確定値で揃う。マウントで1回だけ走らせる(ref ガード)。specialSessions 未ロード(空)の間は待つ。
  // 取り込みの countSubmitted ガードでスキップされて配置漏れした講師を、リロードでも確実に復旧する。
  useEffect(() => {
    if (didReconcileSubmittedTeachersRef.current) return
    if (specialSessions.length === 0) return
    didReconcileSubmittedTeachersRef.current = true

    const result = reconcileSubmittedTeacherPlacements({
      weeks,
      specialSessions,
      teachers,
      students,
      regularLessons,
      classroomSettings,
      // spec-template-behavior Q31: 保留（2 行）の机の QR 講師は配置済みに数え、保留の机を置き直し先にしない（フラグ OFF は null）。
      templatePendingDesks: activeTemplatePendingDesks,
    })
    if (result.hasChanges) {
      commitWeeks(
        result.nextWeeks,
        weekIndex + result.weekIndexOffset,
        selectedCellId,
        selectedDeskIndex,
      )
      // ★2 操作ログ(自動処理): 起動時の自己修復が講師を置き直した(「講師が勝手に湧いた」系の調査用)。
      recordOperationEvent('auto-teacher-reconcile', { placedCount: result.placedCount, weekIndexOffset: result.weekIndexOffset })
      // 自動処理の操作痕跡(2026-11-09): 置き直した机の差も残す(ref で 1 回だけの effect・INV-03)。
      recordAutoBoardChange('auto', '起動時の自己修復(QR 提出の講師)', weeks, result.nextWeeks)
      if (result.placedCount > 0) {
        setStatusMessage(`提出済みで未配置だった講師 ${result.placedCount} 名を出席可能コマへ自動配置しました。保存してください。`)
      }
    }
  }, [activeTemplatePendingDesks, classroomSettings, regularLessons, selectedCellId, selectedDeskIndex, specialSessions, students, teachers, weekIndex, weeks])

  useEffect(() => {
    // Issue #46: shouldProcess で「未処理の 1 件」だけを対象にする。
    if (!shouldProcessStudentScheduleRequest(studentScheduleRequest, processedStudentScheduleRequestIdRef.current)) return
    const request = studentScheduleRequest!
    // move リクエストは別 effect(executeScheduleViewMove 定義後)で処理する。ここでは消費しない。
    if (request.mode !== 'unassign') return

    const session = specialSessions.find((entry) => entry.id === request.sessionId)
    const student = students.find((entry) => entry.id === request.studentId)
    // セッション/生徒が未ロードの間は消費せず、同マウント内での再評価(deps 変化)に委ねる。
    // ここで消費すると、データ到着前に来た unassign を取りこぼす。
    // ★ただし教室のデータを読み終えても見つからない(講習・生徒が消された)なら、理由を出して消費する
    //   (regression-reviewer 指摘 2026-11-03: 列の先頭が永久に残ると、後ろのコマ組み・登録解除が全部止まる)。
    const missingAction = resolveUnassignRequestMissingAction({ hasSession: Boolean(session), hasStudent: Boolean(student), isDataLoaded: isEditingStateLoadedForActingClassroom })
    if (missingAction === 'wait') return
    if (missingAction === 'discard' || !session || !student) {
      processedStudentScheduleRequestIdRef.current = request.requestId
      onStudentScheduleRequestProcessed?.(request.requestId)
      setStatusMessage('登録解除した講習か生徒が見つからなかったため、コマ表の講習授業は外していません。')
      return
    }

    // 処理に着手した時点で重複ガードを立て、App 側の一過性 state も消費済み(null)にさせる。
    // これにより盤面 key 再マウント(processedRef リセット)後も同じリクエストが再発火しない(Issue #46)。
    processedStudentScheduleRequestIdRef.current = request.requestId
    onStudentScheduleRequestProcessed?.(request.requestId)

    const result = removeStudentAssignmentsFromSpecialSession({
      weeks: normalizedWeeks,
      session,
      student,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
    })

    if (!result.hasChanges) {
      setStatusMessage(`${session.label} で ${result.studentName} の講習授業は見つかりませんでした。`)
      return
    }

    commitWeeks(
      result.nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      result.nextManualLectureStockCounts,
      result.nextManualLectureStockOrigins,
      result.nextFallbackLectureStockStudents,
    )
    // ★2 操作ログ(自動処理): 日程表からの登録解除リクエストで講習コマを自動除去した。
    recordOperationEvent('auto-student-unassign', { source: 'schedule-request', sessionLabel: session.label, studentName: result.studentName, clearedCellCount: result.clearedCellCount })
    setStatusMessage(`${session.label} で ${result.studentName} の講習授業を ${result.clearedCellCount} コマ解除しました。`)
  }, [classroomSettings.forceOpenDates, classroomSettings.holidayDates, fallbackLectureStockStudents, fallbackMakeupStudents, isEditingStateLoadedForActingClassroom, manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, normalizedWeeks, onStudentScheduleRequestProcessed, selectedCellId, selectedDeskIndex, specialSessions, studentScheduleRequest, students, suppressedMakeupOrigins, weekIndex])

  useEffect(() => {
    // Only clean up student+session pairs that are newly unsubmitted (not previously known).
    // 初回評価(basis=null)・specialSessions 未ロード(空)は除去せず基準記録に留める。空 Set 初期化だと
    // 既存の未提出配置=保存済みの自動割振済み講習まで初回に消える回帰(2026-07-06)の原因になるため、
    // 基準取り込みの判断を純関数 resolveNewlyUnsubmittedSessionStudents に一本化(nextBasisKeys を据え置く)。
    const { newlyUnsubmitted, nextBasisKeys } = resolveNewlyUnsubmittedSessionStudents({
      specialSessions,
      students,
      previousSubmittedKeys: prevSubmittedSessionStudentKeysRef.current,
    })
    prevSubmittedSessionStudentKeysRef.current = nextBasisKeys

    if (newlyUnsubmitted.length === 0) return

    let nextWeeks = cloneWeeks(normalizedWeeks)
    let nextManualLectureStockCounts = { ...manualLectureStockCounts }
    let nextManualLectureStockOrigins = cloneManualLectureStockOrigins(manualLectureStockOrigins)
    let nextFallbackLectureStockStudents = { ...fallbackLectureStockStudents }
    let hasChanges = false

    for (const { session, student } of newlyUnsubmitted) {
      const result = removeStudentAssignmentsFromSpecialSession({
        weeks: nextWeeks,
        session,
        student,
        manualLectureStockCounts: nextManualLectureStockCounts,
        manualLectureStockOrigins: nextManualLectureStockOrigins,
        fallbackLectureStockStudents: nextFallbackLectureStockStudents,
      })
      if (!result.hasChanges) continue

      nextWeeks = result.nextWeeks
      nextManualLectureStockCounts = result.nextManualLectureStockCounts
      nextManualLectureStockOrigins = result.nextManualLectureStockOrigins
      nextFallbackLectureStockStudents = result.nextFallbackLectureStockStudents
      hasChanges = true
      // ★2 操作ログ(自動処理): 提出が取り下げられた生徒の講習コマを自動除去した。
      recordOperationEvent('auto-student-unassign', { source: 'submission-reset', sessionLabel: session.label, studentName: result.studentName, clearedCellCount: result.clearedCellCount })
    }

    if (!hasChanges) return

    commitWeeks(
      nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      nextFallbackLectureStockStudents,
    )
    setStatusMessage('未登録になった講習授業をコマ表から外しました。')
  }, [classroomSettings.forceOpenDates, classroomSettings.holidayDates, fallbackLectureStockStudents, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, normalizedWeeks, selectedCellId, selectedDeskIndex, specialSessions, students, suppressedMakeupOrigins, weekIndex])

  useEffect(() => {
    if (!isStudentScheduleOpen) return

    const timerId = window.setInterval(() => {
      if (!studentScheduleWindowRef.current || studentScheduleWindowRef.current.closed) {
        studentScheduleWindowRef.current = null
        getSchedulePopupRuntimeWindow().__lessonScheduleStudentWindow = null
        setIsStudentScheduleOpen(false)
      }
    }, 800)

    return () => window.clearInterval(timerId)
  }, [isStudentScheduleOpen])

  useEffect(() => {
    if (!isTeacherScheduleOpen) return

    const timerId = window.setInterval(() => {
      if (!teacherScheduleWindowRef.current || teacherScheduleWindowRef.current.closed) {
        teacherScheduleWindowRef.current = null
        getSchedulePopupRuntimeWindow().__lessonScheduleTeacherWindow = null
        setIsTeacherScheduleOpen(false)
      }
    }, 800)

    return () => window.clearInterval(timerId)
  }, [isTeacherScheduleOpen])

  const refreshInteractionLockOwner = useCallback(() => {
    const nextPayload = readInteractionLockPayload()
    setInteractionLockOwner((nextPayload?.owner as InteractionSurface | undefined) ?? null)
  }, [])

  const acquireBoardInteraction = useCallback(() => {
    writeInteractionLockPayload({
      owner: 'board',
      token: boardInteractionTokenRef.current,
      updatedAt: Date.now(),
    })
    requestSchedulePopupInteractionYield()
    setInteractionLockOwner('board')
  }, [])

  const releaseBoardInteraction = useCallback(() => {
    const currentPayload = readInteractionLockPayload()
    if (currentPayload?.token === boardInteractionTokenRef.current) {
      writeInteractionLockPayload(null)
    }
    refreshInteractionLockOwner()
  }, [refreshInteractionLockOwner])

  useEffect(() => {
    refreshInteractionLockOwner()
    if (!document.hidden && document.hasFocus()) acquireBoardInteraction()

    const handleFocus = () => acquireBoardInteraction()
    const handleBlur = () => releaseBoardInteraction()
    const handleVisibilityChange = () => {
      if (document.hidden) {
        releaseBoardInteraction()
        return
      }
      if (document.hasFocus()) acquireBoardInteraction()
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key === interactionLockStorageKey) refreshInteractionLockOwner()
    }
    const heartbeat = window.setInterval(() => {
      const currentPayload = readInteractionLockPayload()
      if (document.hidden || !document.hasFocus()) {
        if (currentPayload?.token === boardInteractionTokenRef.current) releaseBoardInteraction()
        return
      }
      if (currentPayload?.token === boardInteractionTokenRef.current) {
        acquireBoardInteraction()
      } else {
        refreshInteractionLockOwner()
      }
    }, 1000)

    window.addEventListener('focus', handleFocus)
    window.addEventListener('blur', handleBlur)
    window.addEventListener('storage', handleStorage)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.clearInterval(heartbeat)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('blur', handleBlur)
      window.removeEventListener('storage', handleStorage)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      releaseBoardInteraction()
    }
  }, [acquireBoardInteraction, refreshInteractionLockOwner, releaseBoardInteraction])

  useEffect(() => {
    const handleScheduleRangeMessage = (event: MessageEvent) => {
      const message = event.data
      if (!message || message.type !== 'schedule-range-update') return
      if (message.viewType !== 'student' && message.viewType !== 'teacher') return
      if (typeof message.startDate !== 'string' || typeof message.endDate !== 'string') return
      writeStoredScheduleRange(message.viewType, {
        startDate: message.startDate,
        endDate: message.endDate,
        periodValue: typeof message.periodValue === 'string' ? message.periodValue : '',
        personId: typeof message.personId === 'string' ? message.personId : '',
      }, classroomStorageKey)

      const nextRange = {
        startDate: message.startDate,
        endDate: message.endDate,
        periodValue: typeof message.periodValue === 'string' ? message.periodValue : '',
        personId: typeof message.personId === 'string' ? message.personId : '',
      }

      if (message.viewType === 'student') setStudentScheduleRange(nextRange)
      else setTeacherScheduleRange(nextRange)
      // 「最新表示」ボタン(範囲適用)由来。日程表同期は scheduleSyncTrigger 変化時のみ行うため、
      // ここで明示的に trigger を進めて最新の盤面内容で1回だけ再生成する。
      setScheduleSyncTrigger((prev) => prev + 1)
    }

    window.addEventListener('message', handleScheduleRangeMessage)
    return () => window.removeEventListener('message', handleScheduleRangeMessage)
  }, [classroomStorageKey])

  useEffect(() => {
    const handlePopupReady = (event: MessageEvent) => {
      const message = event.data
      if (!message || message.type !== 'schedule-popup-ready') return
      setScheduleSyncTrigger((prev) => prev + 1)
    }
    window.addEventListener('message', handlePopupReady)
    return () => window.removeEventListener('message', handlePopupReady)
  }, [])

  useEffect(() => {
    const handleScheduleNoteMessage = (event: MessageEvent) => {
      const message = event.data
      if (!message || message.type !== 'schedule-note-update') return
      if (message.viewType !== 'student' && message.viewType !== 'teacher') return
      const noteId = typeof message.noteId === 'string' && message.noteId.trim().length > 0
        ? message.noteId
        : typeof message.noteKey === 'string' && message.noteKey.trim().length > 0
          ? `${message.viewType}:${message.noteKey}`
          : ''
      if (!noteId) return
      const value = typeof message.value === 'string' ? message.value : ''
      const currentSettings = classroomSettingsRef.current
      if ((currentSettings.scheduleNotes ?? {})[noteId] === value) return
      const nextSettings = {
        ...currentSettings,
        scheduleNotes: {
          ...(currentSettings.scheduleNotes ?? {}),
          [noteId]: value,
        },
      }
      classroomSettingsRef.current = nextSettings
      onUpdateClassroomSettings(nextSettings)
    }
    window.addEventListener('message', handleScheduleNoteMessage)
    return () => window.removeEventListener('message', handleScheduleNoteMessage)
  }, [onUpdateClassroomSettings])

  // 【講習履歴 H-3】日程表タブ(別タブ)からの `schedule-lesson-history-request` を受けて callable を呼び、
  // 送り主のタブへ `schedule-lesson-history-result` を返す。
  // ★ 中継が必要な理由: 履歴の正本 lessonLedgerDays は firestore.rules に match が無く、別タブどころか
  //   クライアントからは一切読めない。ここを消す/Firestore 直読みに変えると履歴が常に空になる。
  // ★ 読み取り専用。ここから Firestore へ書き込む処理を足さないこと(本番データ保護ルール)。
  useEffect(() => {
    // フラグ OFF の教室では中継自体を止める(ボタンは出ないが、念のため要求を受けても callable を呼ばない)。
    if (!lessonHistoryEnabled) return
    const handleLessonHistoryRequest = (event: MessageEvent) => {
      const request = parseScheduleLessonHistoryRequestMessage(event.data)
      if (!request) return
      const replyTarget = event.source as Window | null
      const reply = (message: ScheduleLessonHistoryResultMessage) => {
        try {
          replyTarget?.postMessage(message, '*')
        } catch {
          // 別タブが閉じられていれば何もしない(読み取りだけなので副作用は無い)。
        }
      }
      const classroomId = classroomStorageKey ?? ''
      if (!classroomId || !request.studentId) {
        reply(buildScheduleLessonHistoryResultMessage({
          requestId: request.requestId,
          result: { ok: false, error: classroomId ? '生徒が選ばれていません。生徒を選んでからもう一度お試しください。' : '教室が特定できませんでした。コマ表を開き直してください。' },
        }))
        return
      }
      // 別タブが要求した時点の教室 ≠ 現在開いている教室なら callable を呼ばずに弾く(教室分離・INV-08)。
      // タブを開いたまま別教室へ切り替えた後の古い要求で、別教室のデータを読ませないためのガード。
      if (isLessonHistoryClassroomMismatch(request.classroomId, classroomId)) {
        reply(buildScheduleLessonHistoryResultMessage({
          requestId: request.requestId,
          result: { ok: false, error: LESSON_HISTORY_CLASSROOM_MISMATCH_ERROR },
        }))
        return
      }
      void fetchStudentLessonHistoryViaFunction({ classroomId, studentId: request.studentId, from: request.from, to: request.to })
        .then((history) => reply(buildScheduleLessonHistoryResultMessage({ requestId: request.requestId, result: { ok: true, history } })))
        .catch((error) => reply(buildScheduleLessonHistoryResultMessage({ requestId: request.requestId, result: { ok: false, error: formatLessonHistoryErrorMessage(error) } })))
    }
    window.addEventListener('message', handleLessonHistoryRequest)
    return () => window.removeEventListener('message', handleLessonHistoryRequest)
  }, [classroomStorageKey, lessonHistoryEnabled])

  const displayWeekDate = cells[0]?.dateKey ?? getReferenceDateKey(new Date())
  const currentGradeReferenceDate = getReferenceDateKey(new Date())

  const managedStudentNameMap = useMemo(() => {
    const entries = students.flatMap((student) => {
      const displayName = getStudentDisplayName(student)
      return [[student.name, displayName], [displayName, displayName]] as Array<[string, string]>
    })
    return new Map(entries)
  }, [students])

  const managedStudentByRegisteredName = useMemo(
    () => new Map(students.map((student) => [student.name, student] as const)),
    [students],
  )

  // 性能最適化(挙動不変): 警告再計算ループ内の students.find(id一致) を O(1) 参照にする。
  // .find と同じ「最初の一致」を返すため、重複IDがあっても先勝ちで登録する。
  const managedStudentById = useMemo(() => {
    const byId = new Map<string, StudentRow>()
    for (const student of students) {
      if (!byId.has(student.id)) byId.set(student.id, student)
    }
    return byId
  }, [students])

  const managedStudentByAnyName = useMemo(() => buildManagedStudentByAnyNameMap(students), [students])

  const resolveBoardStudentDisplayName = useCallback((name: string) => managedStudentNameMap.get(name) ?? name, [managedStudentNameMap])
  // No.146: 盤面セルの表示専用・ID優先版(BoardGrid へ渡す)。登録名を改名しても既存配置のセルが
  // 新しい表示名になる。メッセージ等の名前ベース解決(resolveBoardStudentDisplayName)は従来どおり。
  const resolveBoardStudentEntryDisplayName = useCallback(
    (name: string, managedStudentId?: string) => resolveStudentEntryDisplayNameFromRoster({ name, managedStudentId }, managedStudentById, managedStudentNameMap),
    [managedStudentById, managedStudentNameMap],
  )
  // 外部生(生徒基本データのチェック)判定。盤面セルは生徒名しか持たないため、登録名・表示名の
  // 両方から引ける managedStudentByAnyName を経由する(体験/メモなど名簿外の名前は常に false)。
  const isExternalStudentName = useCallback(
    (name: string) => isExternalStudentRow(managedStudentByAnyName.get(name)),
    [managedStudentByAnyName],
  )
  const resolveBoardStudentGradeLabel = (name: string, fallbackGrade: string, dateKey: string, birthDate?: string) => {
    if (birthDate) return resolveSchoolGradeLabel(birthDate, parseDateKey(dateKey))
    const managedStudent = managedStudentByAnyName.get(name)
    if (!managedStudent?.birthDate) return fallbackGrade
    return resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(dateKey))
  }
  const resolveDisplayedBoardSubject = useCallback((student: Pick<StudentEntry, 'subject' | 'grade' | 'birthDate'>, dateKey: string) => {
    const gradeLabel = student.birthDate
      ? resolveGradeLabelFromBirthDate(student.birthDate, dateKey)
      : student.grade
    return resolveDisplayedSubjectForGrade(student.subject, gradeLabel)
  }, [])
  const resolveDisplayedLessonType = (name: string, subject: string, lessonType: LessonType | null, dateKey: string, slotNumber: number) => {
    if (lessonType !== 'regular') return lessonType

    const managedStudent = managedStudentByAnyName.get(name)
    if (!managedStudent) return 'regular'

    const lessonDate = parseDateKey(dateKey)
    const schoolYear = resolveOperationalSchoolYear(lessonDate)
    const dayOfWeek = lessonDate.getDay()

    const matchesStudent1 = regularLessons.some((row) => (
      row.schoolYear === schoolYear
      && row.student1Id === managedStudent.id
      && row.subject1 === subject
      && row.dayOfWeek === dayOfWeek
      && row.slotNumber === slotNumber
      && isRegularLessonParticipantActiveOnDate(row, dateKey)
    ))

    if (matchesStudent1) return 'regular'

    const matchesStudent2 = regularLessons.some((row) => (
      row.schoolYear === schoolYear
      && row.student2Id === managedStudent.id
      && row.subject2 === subject
      && row.dayOfWeek === dayOfWeek
      && row.slotNumber === slotNumber
      && isRegularLessonParticipantActiveOnDate(row, dateKey)
    ))

    return matchesStudent2 ? 'regular' : 'regular'
  }
  // 引数型は**実際に読むフィールドだけ**にする。盤面の出欠記録(StudentStatusEntry)や、
  // 未振替の休みの算出（computeOutstandingAbsenceOrigins）からも同じキー解決を使うため。
  const resolveBoardStudentStockId = (student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'manualAdded'>) => {
    const managedId = student.managedStudentId ?? managedStudentByAnyName.get(student.name)?.id
    if (managedId) return managedId

    const fallbackId = `name:${resolveBoardStudentDisplayName(student.name)}`
    return student.manualAdded ? `manual:${fallbackId}` : fallbackId
  }
  // 【移行中・INV-05】盤面ベースの予定数に渡す「まだ振替コマが組まれていない休み」。
  // ★weeks（盤面**全体**）から算出する。表示期間で絞った盤面から作ると、期間外へ置いた振替を
  //   消化できず「振替したのに未振替のまま」になる（＝元の期間の予定数が減らない）。
  // 無効な教室では計算そのものを走らせない（payload も空になる）。
  const outstandingAbsenceEntries = useMemo(() => (
    boardBasedPlannedCountEnabled
      ? buildOutstandingAbsenceEntries({ weeks, resolveStudentKey: resolveBoardStudentStockId })
      : []
  ), [boardBasedPlannedCountEnabled, weeks, managedStudentByAnyName])

  const getSelectableSubjectsForStudent = useCallback((student: StudentRow | null, dateKey: string) => {
    if (!student) return editableSubjects
    const gradeLabel = resolveSchoolGradeLabel(student.birthDate, parseDateKey(dateKey))
    return getSelectableStudentSubjectsForGrade(gradeLabel)
  }, [])

  const rawMakeupStockEntries = useMemo(() => buildMakeupStockEntries({
    students,
    teachers,
    regularLessons,
    classroomSettings,
    weeks: normalizedWeeks,
    manualAdjustments: manualMakeupAdjustments,
    suppressedOrigins: suppressedMakeupOrigins,
    fallbackStudents: fallbackMakeupStudents,
    resolveStudentKey: resolveBoardStudentStockId,
    // INV-06（2026-09-29 拡張・spec-template-behavior Q25-4）: 保留の下段も消化・欠席由来の走査に含める。
    templatePendingDesks,
    // 段 4（再監査 要確認-3）: 組の D' は組のキーからも読む（休日の自動発生が D' 自身のテンプレを数えない）。
    wholeDayPairKeys: suppressedRegularLessonOccurrences,
  }), [classroomSettings, fallbackMakeupStudents, manualMakeupAdjustments, normalizedWeeks, regularLessons, students, suppressedMakeupOrigins, suppressedRegularLessonOccurrences, teachers, templatePendingDesks])

  // 生徒日程表の振替欄が「未定」(＝振替先がまだ決まっていない)を出すための未消化振替 origin。
  // ★未消化一覧と**同じ算出結果**(rawMakeupStockEntries)から作る。日程表側で在庫を作り直すと
  //   「一覧には残っているのに振替欄は未定と言わない」のような食い違いが起きる(INV-06/INV-05)。
  // ★射影は権威 toOutstandingMakeupOriginEntries に一本化する(App.tsx の別タブ同期も同じ関数を使う。
  //   片方だけ別実装にすると、どちらの同期が最後に走ったかで振替欄の「未定」が変わる)。
  const outstandingMakeupOriginEntries = useMemo<SerializedOutstandingMakeupOrigin[]>(
    () => toOutstandingMakeupOriginEntries(rawMakeupStockEntries),
    [rawMakeupStockEntries],
  )

  // INV-06: 盤面操作（格納）で「この振替コマは台帳に origin を持つか」を判定するための有効 origin 一覧。
  // 未消化残の算出(buildMakeupStockEntries)と同じ発生源・同じ権威関数を使う。
  const makeupOriginDatesByKey = useMemo(() => collectMakeupOriginDatesByKey({
    students,
    regularLessons,
    classroomSettings,
    weeks: normalizedWeeks,
    manualAdjustments: manualMakeupAdjustments,
    suppressedOrigins: suppressedMakeupOrigins,
    resolveStudentKey: resolveBoardStudentStockId,
    templatePendingDesks,
    wholeDayPairKeys: suppressedRegularLessonOccurrences,
  }), [classroomSettings, manualMakeupAdjustments, normalizedWeeks, regularLessons, students, suppressedMakeupOrigins, suppressedRegularLessonOccurrences, templatePendingDesks])

  // INV-06: 休日設定のように「休みの出欠記録ごと破棄する」操作で使う台帳 origin 一覧。
  // ⚠️ こちらは **算出由来(absent)を除く**。含めると、算出で復元した自分自身を見て
  // 「台帳にあるから積まなくてよい」と誤読し、記録の破棄と同時に在庫が消える。
  const ledgerMakeupOriginDatesByKey = useMemo(() => collectMakeupOriginDatesByKey({
    students,
    regularLessons,
    classroomSettings,
    weeks: normalizedWeeks,
    manualAdjustments: manualMakeupAdjustments,
    suppressedOrigins: suppressedMakeupOrigins,
    resolveStudentKey: resolveBoardStudentStockId,
    includeAbsentMakeupOrigins: false,
    wholeDayPairKeys: suppressedRegularLessonOccurrences,
  }), [classroomSettings, manualMakeupAdjustments, normalizedWeeks, regularLessons, students, suppressedMakeupOrigins, suppressedRegularLessonOccurrences])

  const rawLectureStockEntries = useMemo(() => buildLectureStockEntries({
    specialSessions,
    students,
  }), [specialSessions, students])

  const makeupStockEntries = useMemo<GroupedMakeupStockEntry[]>(() => {
    const grouped = new Map<string, MakeupStockEntry[]>()

    for (const entry of rawMakeupStockEntries) {
      const stockStudentKey = getStockStudentKeyFromEntryKey(entry.key)
      const current = grouped.get(stockStudentKey) ?? []
      current.push(entry)
      grouped.set(stockStudentKey, current)
    }

    return Array.from(grouped.entries())
      .map(([stockStudentKey, entries]) => {
        const sortedEntries = [...entries].sort((left, right) => {
          const leftSelectable = left.balance > 0 ? 0 : 1
          const rightSelectable = right.balance > 0 ? 0 : 1
          if (leftSelectable !== rightSelectable) return leftSelectable - rightSelectable

          const leftDate = left.nextOriginDate ?? '9999-12-31'
          const rightDate = right.nextOriginDate ?? '9999-12-31'
          const dateCompare = leftDate.localeCompare(rightDate)
          if (dateCompare !== 0) return dateCompare

          return left.subject.localeCompare(right.subject, 'ja')
        })
        const nextPlacementEntry = sortedEntries.find((entry) => entry.balance > 0) ?? null
        const balance = entries.reduce((total, entry) => total + entry.balance, 0)
        const title = buildGroupedMakeupStockTitle(sortedEntries, balance)

        return {
          key: `${stockStudentKey}__-`,
          stockStudentKey,
          studentId: nextPlacementEntry?.studentId ?? entries.find((entry) => entry.studentId)?.studentId ?? null,
          displayName: nextPlacementEntry?.displayName ?? entries[0]?.displayName ?? stockStudentKey,
          balance,
          nextPlacementEntry,
          title,
        }
      })
      .filter((entry) => entry.balance !== 0)
      .sort((left, right) => {
        const leftStudent = left.studentId ? students.find((student) => student.id === left.studentId) ?? null : null
        const rightStudent = right.studentId ? students.find((student) => student.id === right.studentId) ?? null : null
        if (leftStudent && rightStudent) return compareStudentsByCurrentGradeThenName(leftStudent, rightStudent, currentGradeReferenceDate)
        if (leftStudent) return -1
        if (rightStudent) return 1
        return left.displayName.localeCompare(right.displayName, 'ja')
      })
  }, [currentGradeReferenceDate, rawMakeupStockEntries, students])

  // 一覧・バッジ用: 退塾済み生徒を表示から外す(データは残す)。詳細は excludeWithdrawnStudentStockEntries。
  const visibleMakeupStockEntries = useMemo(
    () => excludeWithdrawnStudentStockEntries(makeupStockEntries, students, currentGradeReferenceDate),
    [currentGradeReferenceDate, makeupStockEntries, students],
  )

  const makeupStockTotalCount = useMemo(
    () => visibleMakeupStockEntries.reduce((total, entry) => total + Math.max(0, entry.balance), 0),
    [visibleMakeupStockEntries],
  )

  // 残数計算本体は純関数へ切り出し（spec-lecture-stock データモデル・ゴールデンは lecturePendingItems.test.ts）
  const lecturePendingItemsByEntryKey = useMemo(() => buildLecturePendingItemsByEntryKey({
    rawLectureStockEntries,
    specialSessions,
    manualLectureStockCounts,
    manualLectureStockOrigins,
    fallbackLectureStockStudents,
    // 学年ごとの講習期間(§A-2-4): 項目の期間はその生徒の期間(自動割振の候補日・週の用意が追従する)。
    students,
  }), [fallbackLectureStockStudents, manualLectureStockCounts, manualLectureStockOrigins, rawLectureStockEntries, specialSessions, students])

  const lectureStockEntries = useMemo<GroupedLectureStockEntry[]>(() => {
    const entries = Array.from(lecturePendingItemsByEntryKey.entries())
      .map(([entryKey, scopedEntry]) => {
      if (scopedEntry.pendingItems.length === 0) return null

      const subjectTotals = scopedEntry.pendingItems.reduce<Record<string, number>>((totals, item) => {
        totals[item.subject] = (totals[item.subject] ?? 0) + 1
        return totals
      }, {})
      const nextPlacementEntry = Object.entries(subjectTotals)
        .filter(([, requestedCount]) => requestedCount > 0)
        .map(([subject, requestedCount]) => ({ subject: subject as SubjectLabel, requestedCount }))
        .sort((left, right) => {
          if (left.requestedCount !== right.requestedCount) return right.requestedCount - left.requestedCount
          return left.subject.localeCompare(right.subject, 'ja')
        })[0] ?? null

      return {
        key: entryKey,
        studentKey: scopedEntry.studentKey,
        studentId: scopedEntry.studentId,
        displayName: scopedEntry.displayName,
        sessionId: scopedEntry.sessionId,
        sessionLabel: scopedEntry.sessionLabel,
        requestedCount: scopedEntry.pendingItems.length,
        nextPlacementEntry: nextPlacementEntry ? { subject: nextPlacementEntry.subject, sessionId: scopedEntry.sessionId } : null,
        title: buildGroupedLectureStockTitle({
          requestedCount: scopedEntry.pendingItems.length,
          subjectTotals,
        }),
      }
    })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)

    return entries.sort((left, right) => {
      const leftStudent = left.studentId ? students.find((student) => student.id === left.studentId) ?? null : null
      const rightStudent = right.studentId ? students.find((student) => student.id === right.studentId) ?? null : null
      if (leftStudent && rightStudent) {
        const studentCompare = compareStudentsByCurrentGradeThenName(leftStudent, rightStudent, currentGradeReferenceDate)
        if (studentCompare !== 0) return studentCompare
      } else if (leftStudent || rightStudent) {
        return leftStudent ? -1 : 1
      } else {
        const nameCompare = left.displayName.localeCompare(right.displayName, 'ja')
        if (nameCompare !== 0) return nameCompare
      }
      const leftStart = left.sessionId
        ? (specialSessions.find((session) => session.id === left.sessionId)?.startDate ?? '9999-12-31')
        : '9999-12-31'
      const rightStart = right.sessionId
        ? (specialSessions.find((session) => session.id === right.sessionId)?.startDate ?? '9999-12-31')
        : '9999-12-31'
      if (leftStart !== rightStart) return leftStart.localeCompare(rightStart)
      return (left.sessionLabel ?? '盤面からストック').localeCompare(right.sessionLabel ?? '盤面からストック', 'ja')
    })
  }, [currentGradeReferenceDate, lecturePendingItemsByEntryKey, specialSessions, students])

  // 手動テスト No.119(2026-08-29): 「未消化講習」バッジを行数(entries.length)から未消化コマ数の合計へ。
  // 「未消化振替」バッジ(makeupStockTotalCount=balance 合計=コマ数)と単位を揃える。詳細は sumLectureStockRequestedCount。
  const visibleLectureStockEntries = useMemo(
    () => excludeWithdrawnStudentStockEntries(lectureStockEntries, students, currentGradeReferenceDate),
    [currentGradeReferenceDate, lectureStockEntries, students],
  )
  const lectureStockTotalCount = useMemo(
    () => sumLectureStockRequestedCount(visibleLectureStockEntries),
    [visibleLectureStockEntries],
  )

  // 未消化の講習/振替が残る生徒ID→残数を親(App)へ持ち上げる（盤面の残数と一致させるため盤面側で算出）。
  // BasicDataScreen の削除確認で誤削除（例: 講習提出済みの生徒を名簿から消す）を警告するのに使う。
  const deletionStockSummary = useMemo(
    () => deriveStudentDeletionStockSummary(
      lectureStockEntries.map((entry) => ({ studentId: entry.studentId, requestedCount: entry.requestedCount })),
      makeupStockEntries.map((entry) => ({ studentId: entry.studentId, balance: entry.balance })),
    ),
    [lectureStockEntries, makeupStockEntries],
  )
  useEffect(() => {
    onDeletionStockSummaryChange?.(deletionStockSummary)
  }, [deletionStockSummary, onDeletionStockSummaryChange])

  const runStockAutoAssign = async (entryKey: string, runner: () => void) => {
    setActiveStockAutoAssignKey(entryKey)
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
    try {
      runner()
    } finally {
      setActiveStockAutoAssignKey(null)
    }
  }

  const selectedMakeupStockEntry = useMemo(
    () => makeupStockEntries.find((entry) => entry.key === selectedMakeupStockKey) ?? null,
    [makeupStockEntries, selectedMakeupStockKey],
  )

  const selectedLectureStockEntry = useMemo(
    () => lectureStockEntries.find((entry) => entry.key === selectedLectureStockKey) ?? null,
    [lectureStockEntries, selectedLectureStockKey],
  )
  const autoAssignRuleByKey = useMemo(() => new Map(autoAssignRules.map((rule) => [rule.key, rule])), [autoAssignRules])

  // 性能最適化(挙動不変): isAutoAssignRuleApplicable は (ルール, 生徒ID, 学齢) の純関数で、
  // 「全員」ターゲット等はセルに依らず同結果のため、ルール変更まで (ruleKey|studentId|grade) でメモ化する。
  // 多ルール×全員の教室で警告再計算・自動割振がセル×ルール×生徒の繰り返し評価になるのを防ぐ。
  const autoAssignRuleApplicabilityCache = useMemo(() => {
    void autoAssignRuleByKey // ルール変更時にキャッシュを破棄するための無効化キー
    return new Map<string, boolean>()
  }, [autoAssignRuleByKey])
  const isRuleApplicableCached = useCallback((rule: AutoAssignRuleRow | undefined, studentId: string, studentGrade: GradeLabel) => {
    if (!rule) return false
    const cacheKey = `${rule.key}|${studentId}|${studentGrade}`
    const cached = autoAssignRuleApplicabilityCache.get(cacheKey)
    if (cached !== undefined) return cached
    const result = isAutoAssignRuleApplicable(rule, studentId, studentGrade)
    autoAssignRuleApplicabilityCache.set(cacheKey, result)
    return result
  }, [autoAssignRuleApplicabilityCache])
  const lectureConstraintGroups = useMemo(() => resolveLectureConstraintGroupOrder(autoAssignRules), [autoAssignRules])
  const autoAssignDebugLabelOrder = useMemo(() => {
    const labelByRuleKey: Partial<Record<AutoAssignRuleKey, string>> = {
      subjectCapableTeachersOnly: '科目対応講師',
      regularTeachersOnly: '通常担当講師',
      forbidFirstPeriod: '指定時限回避',
    }
    const labelByGroupKey: Record<LectureConstraintGroupKey, string> = {
      'day-spacing': '登校日集約/分散',
      'two-students': '2人同席優先',
      'lesson-limit': '同日授業数上限',
      'lesson-pattern': '授業並び方',
      'time-preference': '時限希望',
      'subject-diversity': '科目分散',
    }

    return [
      ...autoAssignRules
        .filter((rule) => forcedAutoAssignRuleKeys.has(rule.key))
        .map((rule) => labelByRuleKey[rule.key])
        .filter((label): label is string => Boolean(label)),
      ...lectureConstraintGroups.map((group) => labelByGroupKey[group.key]),
    ].filter((label, index, labels) => labels.indexOf(label) === index)
  }, [autoAssignRules, lectureConstraintGroups])
  // 実効不可(unavailableSlots − reopenedSlots)の集約。警告・自動割振・不可配置の確認ダイアログ判定が共有する
  // 単一ソース。「出席可能に変更」(黄色)済みのコマはここから消えるため、赤警告が消え自動割振の候補になる(2026-07-18)。
  const studentUnavailableSlotsById = useMemo(() => {
    const byId = new Map<string, Set<string>>()
    for (const session of specialSessions) {
      for (const [studentId, input] of Object.entries(session.studentInputs)) {
        const current = byId.get(studentId) ?? new Set<string>()
        for (const slotKey of resolveEffectiveUnavailableSlots(input)) current.add(slotKey)
        byId.set(studentId, current)
      }
    }
    return byId
  }, [specialSessions])

  const teacherUnavailableSlotsById = useMemo(() => {
    const byId = new Map<string, Set<string>>()
    for (const session of specialSessions) {
      for (const [teacherId, input] of Object.entries(session.teacherInputs)) {
        const current = byId.get(teacherId) ?? new Set<string>()
        for (const slotKey of resolveEffectiveUnavailableSlots(input)) current.add(slotKey)
        byId.set(teacherId, current)
      }
    }
    return byId
  }, [specialSessions])

  // 性能最適化(挙動不変): 解決結果は (teacherAssignmentTeacherId, デスク講師名, dateKey, teachers) のみで決まるため、
  // teachers が変わるまでキャッシュする。useCallback 化により警告 useMemo の deps が毎レンダーで無効化されるのも防ぐ。
  const managedTeacherForDeskCache = useMemo(() => {
    void teachers // 講師データ変更時にキャッシュを破棄するための無効化キー
    return new Map<string, TeacherRow | null>()
  }, [teachers])
  const resolveManagedTeacherForDesk = useCallback((desk: DeskCell, dateKey: string) => {
    const cacheKey = `${desk.teacherAssignmentTeacherId ?? ''}|${desk.teacher}|${dateKey}`
    const cached = managedTeacherForDeskCache.get(cacheKey)
    if (cached !== undefined) return cached

    const resolve = () => {
      if (desk.teacherAssignmentTeacherId) {
        const matchedTeacher = teachers.find((teacher) => teacher.id === desk.teacherAssignmentTeacherId)
        if (matchedTeacher && resolveTeacherRosterStatus(matchedTeacher, dateKey) === '在籍') return matchedTeacher
      }

      return teachers.find((teacher) => (
        resolveTeacherRosterStatus(teacher, dateKey) === '在籍'
        && (teacher.name === desk.teacher || getTeacherDisplayName(teacher) === desk.teacher)
      )) ?? null
    }

    const resolved = resolve()
    managedTeacherForDeskCache.set(cacheKey, resolved)
    return resolved
  }, [managedTeacherForDeskCache, teachers])

  const collectStudentLessonsOnDate = (sourceWeeks: SlotCell[][], studentKey: string, dateKey: string) => {
    const lessons: Array<{ slotNumber: number; lessonType: LessonType; subject: SubjectLabel }> = []
    for (const week of sourceWeeks) {
      for (const cell of week) {
        if (cell.dateKey !== dateKey) continue
        for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
          const desk = cell.desks[deskIndex]
          for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
            const student = desk.lesson?.studentSlots[studentIndex]
            if (!student) continue
            const currentKey = resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
            if (currentKey !== studentKey) continue
            lessons.push({ slotNumber: cell.slotNumber, lessonType: student.lessonType, subject: student.subject })
          }
        }
      }
    }
    return lessons
  }

  // 性能最適化(挙動不変): 旧 collectStudentOccurrencesOnDate(生徒スロット毎の全盤面走査)は
  // buildStudentOccurrencesByDateIndex(全盤面1パスのインデックス)に置き換え済み。

  const collectStudentAssignedDateKeys = (sourceWeeks: SlotCell[][], studentKey: string) => {
    const dateKeys = new Set<string>()
    for (const week of sourceWeeks) {
      for (const cell of week) {
        for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
          const desk = cell.desks[deskIndex]
          for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
            const student = desk.lesson?.studentSlots[studentIndex]
            if (!student) continue
            const currentKey = resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
            if (currentKey !== studentKey) continue
            dateKeys.add(cell.dateKey)
          }
        }
      }
    }
    return Array.from(dateKeys).sort()
  }

  // 性能最適化(挙動不変): 全 regularLessons の線形走査を (schoolYear_dayOfWeek) インデックス参照に置き換え、
  // 結果 Set を (studentId|dateKey) でメモ化する（regularLessons 変更で破棄）。
  // インデックスは元配列の並び順を保つため、走査順・Set 内容とも従来と同一。返した Set は呼び出し側で .has 参照のみ。
  const regularLessonsBySchoolYearAndDay = useMemo(() => {
    const index = new Map<string, RegularLessonRow[]>()
    for (const lesson of regularLessons) {
      const indexKey = `${lesson.schoolYear}_${lesson.dayOfWeek}`
      const current = index.get(indexKey)
      if (current) current.push(lesson)
      else index.set(indexKey, [lesson])
    }
    return index
  }, [regularLessons])
  // 「通常講師のみ」ルール用: 曜日を問わずその年度の全通常授業を学年度キーで引けるインデックス。
  const regularLessonsBySchoolYear = useMemo(() => {
    const index = new Map<number, RegularLessonRow[]>()
    for (const lesson of regularLessons) {
      const current = index.get(lesson.schoolYear)
      if (current) current.push(lesson)
      else index.set(lesson.schoolYear, [lesson])
    }
    return index
  }, [regularLessons])
  const regularTeacherIdsByStudentDateCache = useMemo(() => {
    void regularLessons // 通常授業データ変更時にキャッシュを破棄するための無効化キー
    return new Map<string, Set<string>>()
  }, [regularLessons])
  const resolveRegularTeacherIdsForStudentOnDate = useCallback((studentId: string, dateKey: string) => {
    const cacheKey = `${studentId}|${dateKey}`
    const cached = regularTeacherIdsByStudentDateCache.get(cacheKey)
    if (cached) return cached

    const lessonDate = parseDateKey(dateKey)
    const schoolYear = resolveOperationalSchoolYear(lessonDate)
    const dayOfWeek = lessonDate.getDay()
    const teacherIds = new Set<string>()

    for (const lesson of regularLessonsBySchoolYearAndDay.get(`${schoolYear}_${dayOfWeek}`) ?? []) {
      if (lesson.student1Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
      if (lesson.student2Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
    }

    regularTeacherIdsByStudentDateCache.set(cacheKey, teacherIds)
    return teacherIds
  }, [regularLessonsBySchoolYearAndDay, regularTeacherIdsByStudentDateCache])

  // 「通常講師のみ」ルール用: その生徒の通常授業担当講師を曜日問わず(その年度全体で)解決する。
  // spec-auto-assign-rules ⑧「通常講師のみ＝その生徒の通常授業担当講師だけに制限」。講習が通常授業と別曜日でも、
  // その生徒を通常授業で担当している講師なら満たすものとして扱う(曜日限定だと別曜日の講習で機能しない回帰の修正)。
  // 連続性スコア「通常担当講師との連続性」は従来どおり曜日別 resolveRegularTeacherIdsForStudentOnDate を使う(別目的)。
  const regularTeacherIdsAnyDayByStudentYearCache = useMemo(() => {
    void regularLessons
    return new Map<string, Set<string>>()
  }, [regularLessons])
  const resolveRegularTeacherIdsForStudentAnyDay = useCallback((studentId: string, dateKey: string) => {
    const schoolYear = resolveOperationalSchoolYear(parseDateKey(dateKey))
    const cacheKey = `${studentId}|${schoolYear}|${dateKey}`
    const cached = regularTeacherIdsAnyDayByStudentYearCache.get(cacheKey)
    if (cached) return cached

    const teacherIds = collectStudentRegularTeacherIds(regularLessonsBySchoolYear.get(schoolYear) ?? [], studentId, dateKey)

    regularTeacherIdsAnyDayByStudentYearCache.set(cacheKey, teacherIds)
    return teacherIds
  }, [regularLessonsBySchoolYear, regularTeacherIdsAnyDayByStudentYearCache])

  // 「通常講師のみ」ルール用: 盤面(persisted/テンプレ反映済)の通常授業からその生徒の担当講師を集める。
  // ライブ regularLessons 配列だけだと基本データ編集後に盤面と食い違うため、盤面側も併用して取りこぼしを防ぐ。
  const collectBoardRegularTeacherIdsForStudent = useCallback((weeks: SlotCell[][], studentKey: string) => collectStudentRegularTeacherIdsFromWeeks(
    weeks,
    studentKey,
    (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName),
    (desk, dateKey) => resolveManagedTeacherForDesk(desk, dateKey)?.id ?? null,
  ), [managedStudentByAnyName, resolveBoardStudentDisplayName, resolveManagedTeacherForDesk])

  // spec-auto-assign-rules §E / ⑧TODO5: ペア制約は 優先/制約 の2区分。
  // 制約(既定)=赤の制約警告、優先=なるべく回避(スコアのみ)。複数一致時は強い方(制約)を採用。
  // 性能最適化(挙動不変): useCallback 化で警告 useMemo の deps が毎レンダーで無効化されるのを防ぐ（判定ロジックは不変）。
  const resolvePairConstraintSeverity = useCallback((teacherId: string, primaryStudentId: string, otherStudent: StudentEntry | null): 'none' | 'priority' | 'constraint' => {
    const otherStudentId = otherStudent?.managedStudentId ?? (otherStudent ? managedStudentByRegisteredName.get(otherStudent.name)?.id : undefined)
    let severity: 'none' | 'priority' | 'constraint' = 'none'
    for (const constraint of pairConstraints) {
      if (constraint.type !== 'incompatible') continue
      const left = `${constraint.personAType}:${constraint.personAId}`
      const right = `${constraint.personBType}:${constraint.personBId}`

      const matchesTeacherStudent = (left === `teacher:${teacherId}` && right === `student:${primaryStudentId}`) || (right === `teacher:${teacherId}` && left === `student:${primaryStudentId}`)
      const matchesStudentStudent = Boolean(otherStudentId) && ((left === `student:${primaryStudentId}` && right === `student:${otherStudentId}`) || (right === `student:${primaryStudentId}` && left === `student:${otherStudentId}`))
      if (!matchesTeacherStudent && !matchesStudentStudent) continue

      if (resolvePairConstraintCategory(constraint) === 'constraint') return 'constraint'
      severity = 'priority'
    }
    return severity
  }, [managedStudentByRegisteredName, pairConstraints])

  const isPairConstraintBlocked = useCallback((teacherId: string, primaryStudentId: string, otherStudent: StudentEntry | null) => (
    resolvePairConstraintSeverity(teacherId, primaryStudentId, otherStudent) !== 'none'
  ), [resolvePairConstraintSeverity])

  // 生徒×講習ごとの「ほかの講習の期間」(2026-12-04・lectureCrossSessionAssign.ts)。警告の毎レンダー計算で
  // 講習コマごとに全講習を舐めないよう、specialSessions が変わるまで結果を使い回す(memory komahyou-perf-multi-rule-optimization)。
  const resolveCrossSessionRangesCached = useMemo(() => {
    const cache = new Map<string, Array<{ startDate: string; endDate: string }>>()
    return (studentId: string | null | undefined, sessionId: string | undefined) => {
      if (!studentId || !sessionId) return []
      const cacheKey = `${studentId}\u0000${sessionId}`
      const cached = cache.get(cacheKey)
      if (cached) return cached
      const ranges = resolveCrossSessionAssignableSessions({ specialSessions, sessionId, studentId })
        .map((session) => ({ startDate: session.startDate, endDate: session.endDate }))
      cache.set(cacheKey, ranges)
      return ranges
    }
  }, [specialSessions])

  // 生徒×講習ごとの「その生徒の講習期間」(学年ごとの講習期間・2026-12-04・spec-special-session-submission §A-2-4・INV-09)。
  // 判定は resolveStudentLecturePeriod の 1 本。警告の毎レンダー計算で講習コマごとに引き直さないよう、
  // specialSessions と名簿が変わるまで結果を使い回す。項目の無い講習は講習の startDate / endDate(今と同じ)。講習が無ければ null。
  const resolveStudentLecturePeriodCached = useMemo(() => {
    const cache = new Map<string, LecturePeriod | null>()
    const sessionById = new Map(specialSessions.map((session) => [session.id, session]))
    const studentById = new Map(students.map((student) => [student.id, student]))
    return (studentId: string | null | undefined, sessionId: string | undefined): LecturePeriod | null => {
      if (!sessionId) return null
      const cacheKey = `${studentId ?? ''}\u0000${sessionId}`
      if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null
      const session = sessionById.get(sessionId)
      const period = session ? resolveStudentLecturePeriod(session, studentId ? studentById.get(studentId) : undefined) : null
      cache.set(cacheKey, period)
      return period
    }
  }, [specialSessions, students])

  const buildLecturePendingItems = (entry: GroupedLectureStockEntry) => {
    return lecturePendingItemsByEntryKey.get(entry.key)?.pendingItems.map((item) => ({ ...item })) ?? []
  }

  // ユーザーが未消化講習モーダルで選んだ科目(subject + sessionId)を尊重して配置対象を解決する。
  // 未選択・不一致時は先頭へフォールバック(resolveSelectedLecturePlacementItem 内)。
  const resolveLecturePlacementItem = (entry: GroupedLectureStockEntry) =>
    resolveSelectedLecturePlacementItem(buildLecturePendingItems(entry), selectedLectureStockItemKey)

  const selectedLecturePlacementItem = selectedLectureStockEntry ? resolveLecturePlacementItem(selectedLectureStockEntry) : null

  const buildCommonAutoAssignScoreParts = (params: {
    studentId: string
    studentGradeOnDate: GradeLabel
    cell: SlotCell
    teacher: TeacherRow
    pairedStudent: StudentEntry | null
    // 科目分散(diversifySubjects)の判定に配置予定の科目(subject)と既存授業の科目を使う。
    subject: SubjectLabel
    existingLessons: Array<{ slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>
    assignedDateKeys: string[]
    lessonLimitSatisfied: boolean
    pairConstraintPreferred: boolean
  }) => {
    const scoreParts: AutoAssignScorePart[] = []
    const regularTeacherIds = resolveRegularTeacherIdsForStudentOnDate(params.studentId, params.cell.dateKey)
    const isAdjacentToAnyLesson = params.existingLessons.some((lesson) => Math.abs(lesson.slotNumber - params.cell.slotNumber) === 1)
    const hasOneSlotBreak = params.existingLessons.some((lesson) => Math.abs(lesson.slotNumber - params.cell.slotNumber) === 2)
    const isAdjacentToRegularLesson = params.existingLessons.some((lesson) => lesson.lessonType === 'regular' && Math.abs(lesson.slotNumber - params.cell.slotNumber) === 1)
    const dateAlreadyUsed = params.assignedDateKeys.includes(params.cell.dateKey)
    const dateKeysAfterPlacement = Array.from(new Set([...params.assignedDateKeys, params.cell.dateKey])).sort()
    const dateSpacingRegularityScore = buildDateSpacingRegularityScore(dateKeysAfterPlacement)

    for (const group of lectureConstraintGroups) {
      const applicableRule = group.ruleKeys
        .map((ruleKey) => autoAssignRuleByKey.get(ruleKey))
        .find((rule) => isRuleApplicableCached(rule, params.studentId, params.studentGradeOnDate))

      if (group.key === 'lesson-limit') {
        scoreParts.push({
          label: '同日授業数上限',
          value: applicableRule ? (params.lessonLimitSatisfied ? 2 : 0) : 0,
          detail: applicableRule ? (params.lessonLimitSatisfied ? '上限内' : '上限超過') : '対象ルールなし',
          applicable: Boolean(applicableRule),
          satisfied: applicableRule ? params.lessonLimitSatisfied : false,
        })
        continue
      }

      if (group.key === 'two-students') {
        if (applicableRule) {
          scoreParts.push({
            label: '2人同席優先',
            value: params.pairedStudent ? 2 : 0,
            detail: params.pairedStudent ? '同席あり' : '単独席',
            applicable: true,
            satisfied: Boolean(params.pairedStudent),
          })
        } else {
          scoreParts.push({
            label: '2人同席優先',
            value: params.pairedStudent ? 0 : 1,
            detail: '対象ルールなし',
            applicable: false,
            satisfied: false,
          })
        }
        continue
      }

      if (group.key === 'lesson-pattern') {
        if (!applicableRule) {
          scoreParts.push({ label: '授業並び方', value: 0, detail: '対象ルールなし', applicable: false, satisfied: false })
          continue
        }
        if (applicableRule.key === 'allowTwoConsecutiveLessons') {
          scoreParts.push({
            label: '授業並び方',
            value: isAdjacentToAnyLesson ? 3 : 0,
            detail: isAdjacentToAnyLesson ? '連続コマを作れる' : '隣接授業なし',
            applicable: true,
            satisfied: isAdjacentToAnyLesson,
          })
        } else if (applicableRule.key === 'requireBreakBetweenLessons') {
          scoreParts.push({
            label: '授業並び方',
            value: hasOneSlotBreak ? 3 : 0,
            detail: hasOneSlotBreak ? '一コマ空けを満たす' : '一コマ空けにならない',
            applicable: true,
            satisfied: hasOneSlotBreak,
          })
        } else {
          scoreParts.push({
            label: '授業並び方',
            value: isAdjacentToRegularLesson ? 3 : 0,
            detail: isAdjacentToRegularLesson ? '通常授業に接続できる' : '通常授業と離れる',
            applicable: true,
            satisfied: isAdjacentToRegularLesson,
          })
        }
        continue
      }

      if (group.key === 'day-spacing') {
        if (!applicableRule) {
          scoreParts.push({
            label: '登校日集約/分散',
            value: 0,
            detail: '対象ルールなし',
            applicable: false,
            satisfied: false,
          })
          continue
        }

        if (applicableRule.key === 'preferDateConcentration') {
          const coverageScore = buildDateCoverageScore(dateKeysAfterPlacement)
          const minimumGapScore = buildMinimumGapScore(params.cell.dateKey, params.assignedDateKeys)
          scoreParts.push({
            label: '登校日集約/分散',
            value: dateAlreadyUsed ? 100 + dateSpacingRegularityScore : coverageScore * 10 + minimumGapScore * 2 + dateSpacingRegularityScore,
            detail: dateAlreadyUsed
              ? `同じ登校日の ${params.cell.dateKey} にまとめる / 間隔 ${dateSpacingRegularityScore}`
              : `新しい登校日は既存日から離しつつ期間全体へ広げる / 範囲 ${coverageScore}日 / 最短間隔 ${minimumGapScore}日 / 間隔 ${dateSpacingRegularityScore}`,
            applicable: true,
            satisfied: dateAlreadyUsed,
          })
        } else {
          const coverageScore = buildDateCoverageScore(dateKeysAfterPlacement)
          const minimumGapScore = buildMinimumGapScore(params.cell.dateKey, params.assignedDateKeys)
          scoreParts.push({
            label: '登校日集約/分散',
            value: !dateAlreadyUsed ? 100 + coverageScore * 10 + minimumGapScore * 2 + dateSpacingRegularityScore : dateSpacingRegularityScore,
            detail: !dateAlreadyUsed
              ? `別日の登校へ分散 / 範囲 ${coverageScore}日 / 最短間隔 ${minimumGapScore}日 / 間隔 ${dateSpacingRegularityScore}`
              : `同じ登校日にまとまるため優先度低め / 間隔 ${dateSpacingRegularityScore}`,
            applicable: true,
            satisfied: !dateAlreadyUsed,
          })
        }
        continue
      }

      if (group.key === 'subject-diversity') {
        if (!applicableRule) {
          scoreParts.push({ label: '科目分散', value: 0, detail: '対象ルールなし', applicable: false, satisfied: false })
          continue
        }
        const adjacentSameSubject = hasAdjacentSameSubjectLesson(params.existingLessons, params.cell.slotNumber, params.subject)
        scoreParts.push({
          label: '科目分散',
          value: adjacentSameSubject ? 0 : 2,
          detail: adjacentSameSubject ? '隣接コマに同一科目があり優先度低め' : '隣接コマに同一科目なし',
          applicable: true,
          satisfied: !adjacentSameSubject,
        })
        continue
      }

      if (group.key === 'time-preference') {
        if (!applicableRule) {
          scoreParts.push({
            label: '時限希望',
            value: ({ 5: 5, 4: 4, 3: 3, 2: 2, 1: 1 } as Record<number, number>)[params.cell.slotNumber] ?? 0,
            detail: 'ルール未設定のため遅い時限を優先',
            applicable: false,
            satisfied: false,
          })
          continue
        }
        // ⑧TODO2: 時限優先スライダー。優先順 index0 を最高得点とし、順位が下がるほど減点する。
        const periodOrder = resolvePeriodPriorityOrder(applicableRule)
        const rankIndex = periodOrder.indexOf(params.cell.slotNumber)
        const effectiveRank = rankIndex < 0 ? periodOrder.length : rankIndex
        scoreParts.push({
          label: '時限希望',
          value: periodOrder.length - effectiveRank,
          detail: `優先する時限の順番 ${periodOrder.map((period) => `${period}限`).join('＞')}`,
          applicable: true,
          satisfied: effectiveRank < 3,
        })
        continue
      }

      scoreParts.push({ label: group.key, value: 0, detail: '未評価' })
    }

    scoreParts.push({
      label: '相性制約',
      value: params.pairConstraintPreferred ? 1 : 0,
      detail: params.pairConstraintPreferred ? '組み合わせ問題なし' : '相性制約で優先度低め',
    })
    scoreParts.push({
      label: '通常担当講師との連続性',
      value: regularTeacherIds.has(params.teacher.id) ? 1 : 0,
      detail: regularTeacherIds.has(params.teacher.id) ? '通常担当講師' : '通常担当ではない',
    })

    return scoreParts
  }

  const buildAutoAssignDebugReport = useCallback((params: {
    entryLabel: string
    mode: 'lecture' | 'makeup'
    placementCandidates: Array<LectureAutoAssignCandidate | MakeupAutoAssignCandidate>
    remainingCount: number
  }): AutoAssignDebugReport => {
    const satisfactionByLabel = new Map<string, { satisfied: number; applicable: number }>()
    params.placementCandidates.forEach((candidate) => {
      candidate.scoreParts.forEach((part) => {
        if (part.applicable !== true || part.satisfied === undefined) return
        const current = satisfactionByLabel.get(part.label) ?? { satisfied: 0, applicable: 0 }
        current.applicable += 1
        if (part.satisfied) current.satisfied += 1
        satisfactionByLabel.set(part.label, current)
      })
    })
    const complianceLines = autoAssignDebugLabelOrder
      .map((label) => {
        const current = satisfactionByLabel.get(label)
        if (!current || current.applicable === 0) return null
        const percent = Math.round((current.satisfied / current.applicable) * 100)
        return `${label}: ${percent}% (${current.satisfied}/${current.applicable})`
      })
      .filter((line): line is string => Boolean(line))

    return {
      title: `${params.mode === 'lecture' ? '講習' : '振替'}自動割振結果`,
      complianceLines,
      unassignedCount: Math.max(0, params.remainingCount),
    }
  }, [autoAssignDebugLabelOrder])

  // 講習・振替で共有する候補探索の核(回帰防止の肝)。セル×机×生徒スロットの規則評価は完全共通で、
  // 差分は3点だけをコールバックで注入する:
  //   1. selectMatchedItem … そのセルで割り当てる pending item の絞り込み(期間・出席不可など)
  //   2. buildLeadingScoreParts … スコア先頭の種別固有パート(講習: 未消化講習由来 / 振替: なし)
  //   3. buildTrailingScoreParts … スコア末尾の種別固有パート(講習: 講習終了日優先 / 振替: 振るい順優先)
  // 中段(絶対事項・共通スコア・日付優先)は常に同一順序で構築する。講習側の出力は従来と byte 一致。
  const findBestAutoAssignCandidate = <TItem extends { subject: SubjectLabel }>(params: {
    sourceWeeks: SlotCell[][]
    managedStudent: StudentRow
    studentKey: string
    selectMatchedItem: (context: {
      cell: SlotCell
      teacher: TeacherRow
      studentGradeOnDate: GradeLabel
      slotKey: string
      studentUnavailableSlots: Set<string>
    }) => TItem | null
    buildLeadingScoreParts: (matchedItem: TItem) => AutoAssignScorePart[]
    buildTrailingScoreParts: (matchedItem: TItem) => AutoAssignScorePart[]
  }): AutoAssignCandidateSearchResult<TItem> => {
    const studentUnavailableSlots = studentUnavailableSlotsById.get(params.managedStudent.id) ?? new Set<string>()
    let bestCandidate: AutoAssignCandidate<TItem> | null = null
    const evaluatedCandidates: AutoAssignCandidate<TItem>[] = []

    // 性能最適化(挙動不変): sourceWeeks は1回の探索中に変化しないため、セル非依存の集計（割振済日付・禁止時限ルール）は
    // 探索前に1回、日付のみに依存する集計（同日既存授業）は日付ごとに1回だけ計算して使い回す。
    // 各セルで都度計算していた従来と同一の値になる（評価候補・スコアは不変）。
    const assignedDateKeys = collectStudentAssignedDateKeys(params.sourceWeeks, params.studentKey)
    const existingLessonsByDateKey = new Map<string, Array<{ slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>>()
    const forbidFirstPeriodRule = autoAssignRuleByKey.get('forbidFirstPeriod')
    const forbiddenPeriods = resolveForbiddenPeriods(forbidFirstPeriodRule)
    // 「通常講師のみ」ルール用: 盤面の通常授業から見たその生徒の担当講師(探索中は不変なので1回だけ集計)。
    const boardRegularTeacherIds = collectBoardRegularTeacherIdsForStudent(params.sourceWeeks, params.studentKey)

    for (let nextWeekIndex = 0; nextWeekIndex < params.sourceWeeks.length; nextWeekIndex += 1) {
      const week = params.sourceWeeks[nextWeekIndex]
      for (const cell of week) {
        if (!cell.isOpenDay) continue
        if (!isActiveOnDate(params.managedStudent.entryDate, params.managedStudent.withdrawDate, params.managedStudent.birthDate, cell.dateKey)) continue
        if (findDuplicateStudentInCell(cell, params.studentKey)) continue

        const studentGradeOnDate = resolveSchoolGradeLabelForDateKey(params.managedStudent.birthDate, cell.dateKey)
        const forbidFirstPeriod = isRuleApplicableCached(forbidFirstPeriodRule, params.managedStudent.id, studentGradeOnDate)
        const subjectCapableTeachersOnly = isSubjectCapabilityConstraintApplicable(autoAssignRuleByKey, params.managedStudent.id, studentGradeOnDate, isRuleApplicableCached)
        const regularTeachersOnly = isRuleApplicableCached(autoAssignRuleByKey.get('regularTeachersOnly'), params.managedStudent.id, studentGradeOnDate)

        let existingLessons = existingLessonsByDateKey.get(cell.dateKey)
        if (!existingLessons) {
          existingLessons = collectStudentLessonsOnDate(params.sourceWeeks, params.studentKey, cell.dateKey)
          existingLessonsByDateKey.set(cell.dateKey, existingLessons)
        }
        const lessonLimit = resolveApplicableLessonLimit(autoAssignRuleByKey, params.managedStudent.id, studentGradeOnDate, isRuleApplicableCached)
        const lessonLimitSatisfied = lessonLimit === null || existingLessons.length < lessonLimit
        // spec-auto-assign-rules §B/TODO6「制約事項ハードフィルタ」(2026-07-04 B案・オーナー確定):
        // 区分=制約に設定された6ルールの違反候補を、スコア計算前に完全除外する準備(セル非依存の集計)。
        // 対象該当(applied)は上で解決済み。ここでは各ルールの区分が制約かどうかを1回だけ解決する。
        // コマ数上限は maxOne→maxTwo→maxThree の解決順で最初の1ルールだけを対象にし、その区分を見る。
        const applicableLessonLimitRule = resolveApplicableLessonLimitRule(autoAssignRuleByKey, params.managedStudent.id, studentGradeOnDate, isRuleApplicableCached)
        const forbidFirstPeriodConstraint = resolveRuleCategory(forbidFirstPeriodRule) === 'constraint'
        const subjectCapableConstraint = resolveRuleCategory(autoAssignRuleByKey.get('subjectCapableTeachersOnly')) === 'constraint'
        const regularTeacherConstraint = resolveRuleCategory(autoAssignRuleByKey.get('regularTeachersOnly')) === 'constraint'
        const lessonLimitConstraint = resolveRuleCategory(applicableLessonLimitRule) === 'constraint'

        // 「通常講師のみ」ルール判定は曜日問わずその生徒の通常授業担当講師で判定する(連続性スコアとは別)。
        // ライブ regularLessons 配列(any-day)と 実際の盤面(board) の両方の担当講師を合わせて取りこぼしを防ぐ。
        const arrayRegularTeacherIds = resolveRegularTeacherIdsForStudentAnyDay(params.managedStudent.id, cell.dateKey)
        const ruleRegularTeacherIds = boardRegularTeacherIds.size === 0
          ? arrayRegularTeacherIds
          : new Set<string>([...arrayRegularTeacherIds, ...boardRegularTeacherIds])
        const slotKey = `${cell.dateKey}_${cell.slotNumber}`

        for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
          const desk = cell.desks[deskIndex]
          const teacher = resolveManagedTeacherForDesk(desk, cell.dateKey)
          if (!teacher || !desk.teacher.trim()) continue

          for (let studentIndex = 0; studentIndex < 2; studentIndex += 1) {
            if (isStudentSlotBlocked(desk, studentIndex)) continue
            const pairedStudent = desk.lesson?.studentSlots[studentIndex === 0 ? 1 : 0] ?? null
            const pairConstraintPreferred = !isPairConstraintBlocked(teacher.id, params.managedStudent.id, pairedStudent)

            const matchedItem = params.selectMatchedItem({ cell, teacher, studentGradeOnDate, slotKey, studentUnavailableSlots })

            if (!matchedItem) continue

            const firstPeriodPreferred = !forbidFirstPeriod || !forbiddenPeriods.includes(cell.slotNumber)
            const subjectCapablePreferred = !subjectCapableTeachersOnly || canTeacherHandleStudentSubject(teacher, matchedItem.subject, studentGradeOnDate)
            const regularTeacherPreferred = !regularTeachersOnly || ruleRegularTeacherIds.has(teacher.id)
            // spec-auto-assign-rules §B/TODO6「制約事項ハードフィルタ」(2026-07-04 B案・オーナー確定・Issue #44):
            // 区分=制約かつ対象該当かつ違反の候補は、スコア構築より前に完全除外(continue)する。
            // 複数制約は AND。全候補が除外されて bestCandidate=null になれば、割振ループの「候補不足でストックに残す」
            // 経路(if (!candidate) break)で未消化在庫にそのまま残る。制約対象が1件も無ければ1件も除外せず結果は不変(ゴールデン)。
            // 判定は既存のソフト用 preferred 変数をそのまま再利用する(スコア次元・走査順は不変)。
            if (
              shouldExcludeAutoAssignCandidateByConstraint({
                forbidFirstPeriodApplied: forbidFirstPeriod,
                forbidFirstPeriodConstraint,
                firstPeriodPreferred,
                subjectCapableApplied: subjectCapableTeachersOnly,
                subjectCapableConstraint,
                subjectCapablePreferred,
                regularTeacherApplied: regularTeachersOnly,
                regularTeacherConstraint,
                regularTeacherPreferred,
                lessonLimitApplied: lessonLimit !== null,
                lessonLimitConstraint,
                lessonLimitSatisfied,
              })
            ) {
              continue
            }
            const scoreParts: AutoAssignScorePart[] = [
              ...params.buildLeadingScoreParts(matchedItem),
              ...buildForcedConstraintScoreParts({
                firstPeriodRuleApplied: forbidFirstPeriod,
                firstPeriodPreferred,
                subjectCapableRuleApplied: subjectCapableTeachersOnly,
                subjectCapablePreferred,
                regularTeacherRuleApplied: regularTeachersOnly,
                regularTeacherPreferred,
              }),
              ...buildCommonAutoAssignScoreParts({
                studentId: params.managedStudent.id,
                studentGradeOnDate,
                cell,
                teacher,
                pairedStudent,
                subject: matchedItem.subject,
                existingLessons,
                assignedDateKeys,
                lessonLimitSatisfied,
                pairConstraintPreferred,
              }),
              {
                label: '日付優先',
                value: buildDatePriorityScore(cell.dateKey),
                detail: '早い日付ほど高得点',
              },
              ...params.buildTrailingScoreParts(matchedItem),
            ]
            const scoreVector = scoreParts.map((part) => part.value)

            const nextCandidate: AutoAssignCandidate<TItem> = {
              weekIndex: nextWeekIndex,
              cell,
              deskIndex,
              studentIndex,
              desk,
              teacher,
              matchedItem,
              scoreVector,
              scoreParts,
            }
            evaluatedCandidates.push(nextCandidate)

            if (!bestCandidate || compareAutoAssignCandidateOrder(nextCandidate, bestCandidate) < 0) {
              bestCandidate = nextCandidate
            }
          }
        }
      }
    }

    return {
      bestCandidate,
      topCandidates: [...evaluatedCandidates].sort(compareAutoAssignCandidateOrder).slice(0, 5),
      evaluatedCandidateCount: evaluatedCandidates.length,
    }
  }

  const findBestLectureAutoAssignCandidate = (params: {
    sourceWeeks: SlotCell[][]
    pendingItems: LectureStockPendingItem[]
    managedStudent: StudentRow
    studentKey: string
    // ほかの講習の期間(2026-12-04・「ほかの講習期間にも割り振る」のときだけ)。既定は空＝今と同じ候補。スコアは触らない。
    extraRanges?: ReadonlyArray<{ startDate: string; endDate: string }>
  }): LectureAutoAssignCandidateSearchResult => findBestAutoAssignCandidate<LectureStockPendingItem>({
    sourceWeeks: params.sourceWeeks,
    managedStudent: params.managedStudent,
    studentKey: params.studentKey,
    selectMatchedItem: ({ cell, teacher, studentGradeOnDate, slotKey, studentUnavailableSlots }) => [...params.pendingItems]
      .filter((item) => {
        if (!isDateAssignableForLectureItem(cell.dateKey, item, params.extraRanges ?? [])) return false
        if (studentUnavailableSlots.has(slotKey)) return false
        if ((item.unavailableSlots ?? []).includes(slotKey)) return false
        return true
      })
      .sort((left, right) => {
        const leftCapable = canTeacherHandleStudentSubject(teacher, left.subject, studentGradeOnDate)
        const rightCapable = canTeacherHandleStudentSubject(teacher, right.subject, studentGradeOnDate)
        if (leftCapable !== rightCapable) return leftCapable ? -1 : 1
        const leftPriority = left.source === 'session' ? 0 : 1
        const rightPriority = right.source === 'session' ? 0 : 1
        if (leftPriority !== rightPriority) return leftPriority - rightPriority
        const leftEnd = left.endDate ?? '9999-12-31'
        const rightEnd = right.endDate ?? '9999-12-31'
        const endCompare = leftEnd.localeCompare(rightEnd)
        if (endCompare !== 0) return endCompare
        return left.subject.localeCompare(right.subject, 'ja')
      })[0] ?? null,
    buildLeadingScoreParts: (matchedItem) => [
      {
        label: '未消化講習由来',
        value: matchedItem.source === 'session' ? 1 : 0,
        detail: matchedItem.source === 'session' ? '講習期間の登録希望を優先' : '手動追加ストック',
      },
    ],
    buildTrailingScoreParts: (matchedItem) => [
      {
        label: '講習終了日優先',
        value: matchedItem.endDate ? 99999999 - Number(matchedItem.endDate.replace(/-/g, '')) : 0,
        detail: matchedItem.endDate ? `${matchedItem.endDate} までの講習を優先` : '期限なし',
      },
    ],
  })

  // 未消化振替の自動割振。講習(findBestLectureAutoAssignCandidate)と同一の規則・スコア中段を共有し、差分は
  //   - 対象セルは「トリガーした講習のその生徒の期間内」のみ(period・学年ごとの講習期間 §A-2-4)
  //   - 振るい順(古い origin)を優先する末尾スコア(講習終了日優先と同じ作り)
  // の2点だけ。matchedItem(=振替元固定の pending item)は科目対応→振るい順→科目名で選ぶ。
  const findBestMakeupAutoAssignCandidate = (params: {
    sourceWeeks: SlotCell[][]
    pendingItems: MakeupAutoAssignPendingItem[]
    managedStudent: StudentRow
    studentKey: string
    // トリガーした講習のその生徒の期間(resolveStudentLecturePeriod・学年ごとの講習期間 §A-2-4)。
    period: LecturePeriod
  }): AutoAssignCandidateSearchResult<MakeupAutoAssignPendingItem> => findBestAutoAssignCandidate<MakeupAutoAssignPendingItem>({
    sourceWeeks: params.sourceWeeks,
    managedStudent: params.managedStudent,
    studentKey: params.studentKey,
    selectMatchedItem: ({ cell, teacher, studentGradeOnDate, slotKey, studentUnavailableSlots }) => {
      if (!isDateWithinRange(cell.dateKey, params.period.startDate, params.period.endDate)) return null
      if (studentUnavailableSlots.has(slotKey)) return null
      return [...params.pendingItems]
        .sort((left, right) => {
          const leftCapable = canTeacherHandleStudentSubject(teacher, left.subject, studentGradeOnDate)
          const rightCapable = canTeacherHandleStudentSubject(teacher, right.subject, studentGradeOnDate)
          if (leftCapable !== rightCapable) return leftCapable ? -1 : 1
          const leftOrigin = left.makeupSourceDate ?? '9999-12-31'
          const rightOrigin = right.makeupSourceDate ?? '9999-12-31'
          const originCompare = leftOrigin.localeCompare(rightOrigin)
          if (originCompare !== 0) return originCompare
          return left.subject.localeCompare(right.subject, 'ja')
        })[0] ?? null
    },
    buildLeadingScoreParts: () => [],
    buildTrailingScoreParts: (matchedItem) => [
      {
        label: '振替元の振るい順優先',
        value: matchedItem.makeupSourceDate ? 99999999 - Number(matchedItem.makeupSourceDate.replace(/-/g, '')) : 0,
        detail: matchedItem.makeupSourceDate ? `${matchedItem.makeupSourceDate} の振替を優先（古い順）` : '振替元なし',
      },
    ],
  })

  const highlightedCell = useMemo(() => {
    if (!studentMenu || studentMenu.mode !== 'memo') return null
    return {
      cellId: studentMenu.cellId,
      deskIndex: studentMenu.deskIndex,
      studentIndex: studentMenu.studentIndex,
    }
  }, [studentMenu])

  const weekDates = useMemo(
    () => Array.from(new Map(cells.map((cell) => [cell.dateKey, cell])).values()),
    [cells],
  )

  const weekLabel = useMemo(() => {
    const first = weekDates[0]
    const last = weekDates[weekDates.length - 1]
    if (!first || !last) return '週表示なし'

    return `${first.dateLabel} - ${last.dateLabel}`
  }, [weekDates])

  const weekScheduleTitle = useMemo(() => formatWeekScheduleTitle(weekDates), [weekDates])
  const scheduleFallbackStartDate = weekDates[0]?.dateKey ?? displayWeekDate
  const scheduleFallbackEndDate = weekDates[weekDates.length - 1]?.dateKey ?? displayWeekDate

  const buildBoardWeeksForScheduleRange = useCallback((range: ScheduleRangePreference) => {
    const normalizedRange = normalizeScheduleRange(range, scheduleFallbackStartDate, scheduleFallbackEndDate)
    return ensureWeeksCoverDateRange({
      weeks: normalizedWeeks,
      startDate: normalizedRange.startDate,
      endDate: normalizedRange.endDate,
      classroomSettings,
      teachers,
      students,
      regularLessons,
    }).weeks
  }, [classroomSettings, normalizedWeeks, regularLessons, scheduleFallbackEndDate, scheduleFallbackStartDate, students, teachers])

  // 印刷用「全員表示」を実行する。React 日程表ビューのボタンからは直接呼び、旧生成HTMLタブからは
  // postMessage('open-all-schedule') 経由でも呼べるようにする(後方互換)。
  const runOpenAllSchedule = useCallback((viewType: 'all-student' | 'all-teacher', startDate: string, endDate: string, targetWindowName?: string) => {
    const range = { startDate, endDate, periodValue: '' }
    const scheduleBoardWeeks = buildBoardWeeksForScheduleRange(range)
    openAllScheduleHtml({
      viewType,
      targetWindowName,
      cells: buildScheduleCellsForRange({
        range,
        fallbackStartDate: scheduleFallbackStartDate,
        fallbackEndDate: scheduleFallbackEndDate,
        classroomSettings,
        teachers,
        students,
        regularLessons,
        boardWeeks: scheduleBoardWeeks,
        suppressedRegularLessonOccurrences,
        boardOnly: scheduleBoardOnlyEnabled,
      }),
      students,
      teachers,
      regularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      scheduleCountAdjustments,
      defaultStartDate: range.startDate,
      defaultEndDate: range.endDate,
      titleLabel: formatWeeklyScheduleTitle(range.startDate, range.endDate),
      classroomSettings,
      classroomStorageKey,
      // タブ名の教室名(2026-07-09 オーナー指示)。第三者手動テスト No.22/243 で未配線が発覚し 2026-08-29 に配線。
      classroomName: classroomName ?? '',
      optionFieldEnabled: studentScheduleOptionFieldEnabled,
      outstandingAbsences: outstandingAbsenceEntries,
      outstandingMakeupOrigins: outstandingMakeupOriginEntries,
      boardBasedPlannedCountEnabled,
      periodBands: specialSessions,
      specialSessions,
      groupClassEntries,
    })
  }, [buildBoardWeeksForScheduleRange, scheduleFallbackStartDate, scheduleFallbackEndDate, classroomSettings, classroomStorageKey, classroomName, teachers, students, regularLessons, suppressedRegularLessonOccurrences, scheduleCountAdjustments, studentScheduleOptionFieldEnabled, specialSessions, groupClassEntries])

  useEffect(() => {
    const handleOpenAllSchedule = (event: MessageEvent) => {
      const message = event.data
      if (!message || message.type !== 'open-all-schedule') return
      const requestedViewType = message.viewType === 'all-teacher' ? 'all-teacher' as const : 'all-student' as const
      const requestedStartDate = typeof message.startDate === 'string' ? message.startDate : scheduleFallbackStartDate
      const requestedEndDate = typeof message.endDate === 'string' ? message.endDate : scheduleFallbackEndDate
      const targetWindowName = typeof message.targetWindowName === 'string' ? message.targetWindowName : undefined
      runOpenAllSchedule(requestedViewType, requestedStartDate, requestedEndDate, targetWindowName)
    }
    window.addEventListener('message', handleOpenAllSchedule)
    return () => window.removeEventListener('message', handleOpenAllSchedule)
  }, [runOpenAllSchedule, scheduleFallbackStartDate, scheduleFallbackEndDate])

  const effectiveStudentScheduleRange = useMemo(
    () => normalizeScheduleRange(studentScheduleRange ?? { startDate: scheduleFallbackStartDate, endDate: scheduleFallbackEndDate, periodValue: '' }, scheduleFallbackStartDate, scheduleFallbackEndDate),
    [scheduleFallbackEndDate, scheduleFallbackStartDate, studentScheduleRange],
  )

  const effectiveTeacherScheduleRange = useMemo(
    () => normalizeScheduleRange(teacherScheduleRange ?? { startDate: scheduleFallbackStartDate, endDate: scheduleFallbackEndDate, periodValue: '' }, scheduleFallbackStartDate, scheduleFallbackEndDate),
    [scheduleFallbackEndDate, scheduleFallbackStartDate, teacherScheduleRange],
  )

  const studentScheduleCells = useMemo(() => {
    if (!isStudentScheduleOpen) return []
    return buildScheduleCellsForRange({
      range: effectiveStudentScheduleRange,
      fallbackStartDate: scheduleFallbackStartDate,
      fallbackEndDate: scheduleFallbackEndDate,
      classroomSettings,
      teachers,
      students,
      regularLessons,
      boardWeeks: buildBoardWeeksForScheduleRange(effectiveStudentScheduleRange),
      suppressedRegularLessonOccurrences,
      boardOnly: scheduleBoardOnlyEnabled,
    })
  }, [buildBoardWeeksForScheduleRange, classroomSettings, effectiveStudentScheduleRange, isStudentScheduleOpen, regularLessons, scheduleFallbackEndDate, scheduleBoardOnlyEnabled, scheduleFallbackStartDate, students, suppressedRegularLessonOccurrences, teachers])

  const teacherScheduleCells = useMemo(() => {
    if (!isTeacherScheduleOpen) return []
    return buildScheduleCellsForRange({
      range: effectiveTeacherScheduleRange,
      fallbackStartDate: scheduleFallbackStartDate,
      fallbackEndDate: scheduleFallbackEndDate,
      classroomSettings,
      teachers,
      students,
      regularLessons,
      boardWeeks: buildBoardWeeksForScheduleRange(effectiveTeacherScheduleRange),
      suppressedRegularLessonOccurrences,
      boardOnly: scheduleBoardOnlyEnabled,
    })
  }, [buildBoardWeeksForScheduleRange, classroomSettings, effectiveTeacherScheduleRange, isTeacherScheduleOpen, regularLessons, scheduleFallbackEndDate, scheduleBoardOnlyEnabled, scheduleFallbackStartDate, students, suppressedRegularLessonOccurrences, teachers])

  const studentScheduleTitle = useMemo(
    () => formatWeeklyScheduleTitle(effectiveStudentScheduleRange.startDate, effectiveStudentScheduleRange.endDate),
    [effectiveStudentScheduleRange.endDate, effectiveStudentScheduleRange.startDate],
  )

  const teacherScheduleTitle = useMemo(
    () => formatWeeklyScheduleTitle(effectiveTeacherScheduleRange.startDate, effectiveTeacherScheduleRange.endDate),
    [effectiveTeacherScheduleRange.endDate, effectiveTeacherScheduleRange.startDate],
  )

  const yearLabel = useMemo(() => {
    const years = Array.from(new Set(weekDates.map((cell) => cell.dateKey.slice(0, 4))))
    return years.join('/')
  }, [weekDates])

  const visibleSpecialSessions = useMemo(
    () => specialSessions
      .filter((session) => weekDates.some((day) => day.dateKey >= session.startDate && day.dateKey <= session.endDate))
      .sort((left, right) => left.startDate.localeCompare(right.startDate)),
    [specialSessions, weekDates],
  )

  const movingStudentContext = useMemo(() => {
    if (!selectedStudentId) return null
    // 移動中の表示（「〜を移動中」・日程表の強調・盤面の選択枠）も、動かす授業と同じ権威関数で決める（同じ id の授業の取り違え防止）。
    const hit = findStudentMoveSource(normalizedWeeks.flat(), selectedStudentId, selectedStudentSeat)
    if (!hit) return null
    return {
      cell: hit.cell,
      desk: hit.desk,
      student: hit.student,
      deskIndex: hit.deskIndex,
      studentIndex: hit.studentIndex,
    }
  }, [normalizedWeeks, selectedStudentId, selectedStudentSeat])
  // 盤面の選択枠は動かす授業の席だけに付ける（同じ id の授業が 2 つあると id では両方に枠が付いていた）。BoardGrid は memo なので useMemo で同じ参照を保つ。
  const selectedStudentBoardSeat = useMemo<StudentMoveSourceSeat | null>(
    () => (!isTemplateMode && movingStudentContext
      ? { cellId: movingStudentContext.cell.id, deskIndex: movingStudentContext.deskIndex, studentIndex: movingStudentContext.studentIndex }
      : null),
    [isTemplateMode, movingStudentContext],
  )

  useEffect(() => {
    syncStudentScheduleHtml({
      cells: studentScheduleCells,
      students,
      regularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      teachers,
      scheduleCountAdjustments,
      highlightedStudentSlot: movingStudentContext
        ? {
            studentId: movingStudentContext.student.managedStudentId ?? movingStudentContext.student.id,
            studentName: movingStudentContext.student.name,
            studentDisplayName: resolveBoardStudentDisplayName(movingStudentContext.student.name),
            dateKey: movingStudentContext.cell.dateKey,
            slotNumber: movingStudentContext.cell.slotNumber,
          }
        : null,
      defaultStartDate: effectiveStudentScheduleRange.startDate,
      defaultEndDate: effectiveStudentScheduleRange.endDate,
      defaultPeriodValue: effectiveStudentScheduleRange.periodValue,
      defaultPersonId: effectiveStudentScheduleRange.personId,
      titleLabel: studentScheduleTitle,
      classroomSettings,
      classroomStorageKey,
      classroomName: classroomName ?? '',
      optionFieldEnabled: studentScheduleOptionFieldEnabled,
      outstandingAbsences: outstandingAbsenceEntries,
      outstandingMakeupOrigins: outstandingMakeupOriginEntries,
      boardBasedPlannedCountEnabled,
      scheduleDndEnabled: scheduleDndMoveEnabled,
      lessonHistoryEnabled,
      periodBands: specialSessions,
      specialSessions,
      groupClassEntries,
      lazyQrLoading: true,
      showSubmittedQr: true,
      targetWindow: studentScheduleWindowRef.current,
    })
    // 日程表は「開いた時(schedule-popup-ready)」と「最新表示ボタン(range-update)」でのみ再生成する。
    // 以前は studentScheduleCells 等のデータ依存で出席編集ごとに全日程を再生成し、popup を開いたまま
    // 編集するとメモリの最大スパイク要因になっていた。依存を scheduleSyncTrigger だけにして自動再生成を停止。
    // 実行時には最新の studentScheduleCells 等(クロージャの最新値)を読むため内容は最新になる。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleSyncTrigger])

  useEffect(() => {
    syncTeacherScheduleHtml({
      cells: teacherScheduleCells,
      teachers,
      students,
      regularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      defaultStartDate: effectiveTeacherScheduleRange.startDate,
      defaultEndDate: effectiveTeacherScheduleRange.endDate,
      defaultPeriodValue: effectiveTeacherScheduleRange.periodValue,
      defaultPersonId: effectiveTeacherScheduleRange.personId,
      titleLabel: teacherScheduleTitle,
      classroomSettings,
      classroomStorageKey,
      classroomName: classroomName ?? '',
      periodBands: specialSessions,
      specialSessions,
      groupClassEntries,
      lazyQrLoading: true,
      showSubmittedQr: true,
      targetWindow: teacherScheduleWindowRef.current,
    })
    // 生徒側と同様、scheduleSyncTrigger(開いた時/最新表示)でのみ再生成し、編集ごとの自動再生成を停止。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleSyncTrigger])

  // ==== 別タブ日程表への自動同期(デバウンス・spec-schedule-popup-realtime-sync 大方針6の上書き) ====
  // 盤面編集を別タブ日程表へ自動反映する。ただし編集ごとに即再生成すると 2026-06-05 のメモリ障害を
  // 再発する([[komahyou-schedule-popup-sync]])。そこで:
  //   ①デバウンス(約1.5秒): 連打はまとめて1回だけ同期する。
  //   ②変化検知: 実送信は上の scheduleSyncTrigger 経由の sync*ScheduleHtml が担い、受信側(埋め込みJS)の
  //     buildPayloadFingerprint / skipNextEquivalentPayload が等価ペイロードの再描画をスキップする。
  //   ③表示範囲限定: studentScheduleCells / teacherScheduleCells は表示期間ぶんだけを算出済み。
  // ポップアップが開いているときだけ作動し、閉じている間は一切走らせない。
  // 反映が終わるまでの数秒はポップアップ側に「同期中」スピナーを最前面表示する(埋め込みJSの
  // __showScheduleSyncing を即時に呼ぶ→同期ペイロード適用で自動的に消える)。
  const syncSpinnerArmedRef = useRef(false)
  useEffect(() => {
    // 本番3教室(自動同期オフ)では編集ごとの再同期・スピナーを一切行わない(main 挙動: 最新表示/開いた時のみ更新)。
    // 開発用教室/staging のみ自動同期する(オーナー確定 2026-07-09)。
    if (!scheduleAutoSyncEnabled) {
      syncSpinnerArmedRef.current = false
      return
    }
    if (!isStudentScheduleOpen && !isTeacherScheduleOpen) {
      syncSpinnerArmedRef.current = false
      return
    }
    if (syncSpinnerArmedRef.current) {
      // 実編集による同期。即座にポップアップへ「同期中」を出す(反映まで最前面スピナー)。
      const showSyncing = (win: Window | null) => {
        try {
          const target = win as (Window & { __showScheduleSyncing?: () => void }) | null
          if (target && !target.closed && typeof target.__showScheduleSyncing === 'function') target.__showScheduleSyncing()
        } catch {
          // クロスウィンドウ参照が閉じている等は無視
        }
      }
      if (isStudentScheduleOpen) showSyncing(studentScheduleWindowRef.current)
      if (isTeacherScheduleOpen) showSyncing(teacherScheduleWindowRef.current)
    } else {
      // 初回(ポップアップを開いた直後)は初期表示なのでスピナーを出さない。
      syncSpinnerArmedRef.current = true
    }
    // 通常は1500ms。日程表コマ組みの移動は移動確定側が 0ms を要求する(scheduleSyncDelayRef)。
    // 実際に同期が発火したら次回以降の連打対策として既定(1500ms)へ戻す。
    const debounceDelay = scheduleSyncDelayRef.current
    const timer = window.setTimeout(() => {
      scheduleSyncDelayRef.current = 1500
      setScheduleSyncTrigger((prev) => prev + 1)
    }, debounceDelay)
    return () => window.clearTimeout(timer)
    // 表示内容に効く盤面データが変わるたびにデバウンスを張り直す(連打は最後の1回に集約)。
  }, [
    isStudentScheduleOpen,
    isTeacherScheduleOpen,
    studentScheduleCells,
    teacherScheduleCells,
    specialSessions,
    groupClassEntries,
    scheduleCountAdjustments,
    movingStudentContext,
    effectiveStudentScheduleRange,
    effectiveTeacherScheduleRange,
    classroomSettings.scheduleNotes,
    scheduleAutoSyncEnabled,
  ])

  // ==== React 日程表ビュー(staging 先行・spec-schedule-interactive-view) ====
  // 生成HTMLタブと同じ純関数(buildStudentPayload/buildTeacherPayload)で表示データを組み、
  const menuStudent = useMemo(() => {
    if (!studentMenu) return null
    const targetCell = cells.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetLesson = targetDesk?.lesson
    const targetStudent = targetLesson?.studentSlots[studentMenu.studentIndex] ?? null

    if (!targetCell || !targetDesk || !targetStudent) return null

    return {
      cell: targetCell,
      desk: targetDesk,
      student: targetStudent,
    }
  }, [cells, studentMenu])

  const editSubjectOptions = useMemo(() => {
    if (!menuStudent) return editableSubjects
    const baseOptions = getSelectableStudentSubjectsForGrade(menuStudent.student.grade)
    if (editStudentDraft && !baseOptions.includes(editStudentDraft.subject)) {
      return [editStudentDraft.subject, ...baseOptions]
    }
    return baseOptions
  }, [editStudentDraft, menuStudent])

  const emptyMenuContext = useMemo(() => {
    if (!studentMenu || (studentMenu.mode !== 'empty' && studentMenu.mode !== 'add' && studentMenu.mode !== 'memo' && studentMenu.mode !== 'trial')) return null
    const targetCell = cells.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetCell || !targetDesk) return null
    return {
      cell: targetCell,
      desk: targetDesk,
      statusEntry: targetDesk.statusSlots?.[studentMenu.studentIndex] ?? null,
    }
  }, [cells, studentMenu])

  // spec-template-behavior Q26-2・Q27（第 1 段 (B)）: 生徒メニューの対象が保留（2 行）の机の上段か（フラグ OFF なら常に false）。
  // 席ごと（オーナー決定 2026-10-02・Q34-12）: 保留に関わる席（下段がある・上段の生徒が下段と同じ生徒）の上段だけ制限する。
  const menuStudentPendingEntry = activeTemplatePendingDesks && menuStudent ? findTemplatePendingDeskEntry(activeTemplatePendingDesks, menuStudent.cell.id, menuStudent.desk.id) : null
  const menuStudentOnTemplatePendingDesk = Boolean(menuStudentPendingEntry && menuStudent && studentMenu && isTemplatePendingSeatLinked(menuStudent.desk, menuStudentPendingEntry.entry.lower, studentMenu.studentIndex))
  // 「保留を片づける」の対象の席: 押した席に下段があればその席、無ければ帯の席（regression-reviewer M-2）。
  const menuStudentPendingLowerSeat = menuStudentPendingEntry && studentMenu && hasTemplatePendingLowerSeatContent(menuStudentPendingEntry.entry.lower, studentMenu.studentIndex) ? studentMenu.studentIndex : null
  // 盤面の選択中の枠は押した行だけ（オーナー指示 2026-11-06・確認リスト tp-64 受付 20261105-234609713「クリックしている行だけハイライトして」）。
  // 保留の席の上段の生徒メニュー＝上段・保留メニュー＝押した行（pressed）・講師の 2 択＝講師欄の下段。BoardGrid は memo なので値が変わるときだけ作り直す。
  const studentMenuPendingUpperSeat = menuStudentOnTemplatePendingDesk && studentMenu && menuStudent
    ? { cellId: studentMenu.cellId, deskId: menuStudent.desk.id, seatIndex: studentMenu.studentIndex }
    : null
  const pendingUpperCellId = studentMenuPendingUpperSeat?.cellId ?? null
  const pendingUpperDeskId = studentMenuPendingUpperSeat?.deskId ?? null
  const pendingUpperSeatIndex = studentMenuPendingUpperSeat?.seatIndex ?? null
  const openedPendingRowHighlight = useMemo(() => resolveOpenedPendingRowHighlight({
    isTemplateMode,
    pendingDeskMenu: templatePendingDeskMenu,
    studentMenuPendingUpperSeat: pendingUpperCellId !== null && pendingUpperDeskId !== null && pendingUpperSeatIndex !== null
      ? { cellId: pendingUpperCellId, deskId: pendingUpperDeskId, seatIndex: pendingUpperSeatIndex }
      : null,
  }), [isTemplateMode, templatePendingDeskMenu, pendingUpperCellId, pendingUpperDeskId, pendingUpperSeatIndex])
  const emptyMenuVariant = resolveEmptySeatMenuVariant(emptyMenuContext?.statusEntry?.status, emptyMenuContext?.cell.isOpenDay ?? true)
  const displayRecordClearButton = resolveDisplayRecordClearButton(emptyMenuContext?.statusEntry?.status, transferSourceRestDisplayEnabled)

  const addableStudents = useMemo(() => {
    if (!emptyMenuContext) return []
    return students
      .filter((student) => isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, emptyMenuContext.cell.dateKey))
      .map((student) => ({
        id: student.id,
        displayName: formatStudentSelectionLabel(student),
        student,
      }))
      .sort((left, right) => compareStudentsByCurrentGradeThenName(left.student, right.student))
  }, [emptyMenuContext, students])

  const selectedAddStudent = useMemo(() => {
    if (!addExistingStudentDraft) return null
    return addableStudents.find((entry) => entry.id === addExistingStudentDraft.studentId)?.student ?? null
  }, [addExistingStudentDraft, addableStudents])

  const addableSubjects = useMemo(() => {
    if (!emptyMenuContext) return editableSubjects
    return getSelectableSubjectsForStudent(selectedAddStudent, emptyMenuContext.cell.dateKey)
  }, [emptyMenuContext, selectedAddStudent])

  const addableSpecialSessions = useMemo(() => {
    if (!emptyMenuContext) return []
    // 講師専用の講習(2026-11-03)は生徒を講習として足すときの選択肢に出さない(生徒の講習コマは作らない)。
    return selectStudentFacingSpecialSessions(specialSessions)
      .sort((left, right) => {
        const distanceCompare = computeSpecialSessionDateDistance(left, emptyMenuContext.cell.dateKey) - computeSpecialSessionDateDistance(right, emptyMenuContext.cell.dateKey)
        if (distanceCompare !== 0) return distanceCompare

        const leftInRange = emptyMenuContext.cell.dateKey >= left.startDate && emptyMenuContext.cell.dateKey <= left.endDate
        const rightInRange = emptyMenuContext.cell.dateKey >= right.startDate && emptyMenuContext.cell.dateKey <= right.endDate
        if (leftInRange !== rightInRange) return leftInRange ? -1 : 1

        return left.startDate.localeCompare(right.startDate) || left.label.localeCompare(right.label, 'ja')
      })
  }, [emptyMenuContext, specialSessions])

  // 性能最適化(挙動不変): 生徒スロット毎に全盤面を走査していた collectStudentOccurrencesOnDate を、
  // 全盤面1パスのインデックス構築＋O(1)参照に置き換える（配列内容・並び順は従来と同一）。
  const studentOccurrencesIndex = useMemo(
    () => buildStudentOccurrencesByDateIndex(normalizedWeeks, managedStudentByAnyName, resolveBoardStudentDisplayName),
    [managedStudentByAnyName, normalizedWeeks, resolveBoardStudentDisplayName],
  )

  const boardStudentWarningsByLocation = useMemo(() => {
    const warningMap = new Map<string, { reasons: Set<string>; hasConstraintReason: boolean; shouldHighlight: boolean }>()
    // 生徒名の赤文字ハイライト対象(=出席不可コマに配置された生徒)のロケーションキー。
    // 制約違反等の他警告は shouldHighlight(セル背景=黄)止まりで、名前は赤くしない(オーナー指示 2026-07-02)。
    const unavailablePlacementKeys = new Set<string>()
    const addWarning = (locationKeys: string[], reason: string, hasConstraintReason: boolean, shouldHighlight = hasConstraintReason) => {
      if (!reason) return
      for (const locationKey of locationKeys) {
        const current = warningMap.get(locationKey) ?? { reasons: new Set<string>(), hasConstraintReason: false, shouldHighlight: false }
        current.reasons.add(reason)
        current.hasConstraintReason = current.hasConstraintReason || hasConstraintReason
        current.shouldHighlight = current.shouldHighlight || shouldHighlight
        warningMap.set(locationKey, current)
      }
    }
    // ⑧TODO1: ルール違反の警告。区分=制約のときだけ「制約違反」扱い＋生徒名ハイライト。
    // 区分=優先のときは情報表示のみ（ハイライトせず・制約違反プレフィックスも付けない）。
    const addRuleWarning = (locationKeys: string[], ruleKey: AutoAssignRuleKey, baseLabel: string) => {
      const isConstraint = resolveRuleCategory(autoAssignRuleByKey.get(ruleKey)) === 'constraint'
      addWarning(locationKeys, `${isConstraint ? '制約事項' : '優先事項'}: ${baseLabel}`, isConstraint, isConstraint)
    }

    // 性能最適化(挙動不変): 禁止時限ルールはセル・生徒に依らないためループ外で1回だけ解決する。
    const forbidFirstPeriodRule = autoAssignRuleByKey.get('forbidFirstPeriod')
    const forbiddenPeriods = resolveForbiddenPeriods(forbidFirstPeriodRule)

    // 「通常講師のみ」用: 実際の盤面の通常授業からその生徒の担当講師を集めたマップ。
    // ライブ regularLessons 配列が基本データ編集後に盤面と食い違っても、盤面側の担当講師で補完して誤検知を防ぐ。
    const boardRegularTeacherIdsByStudentKey = new Map<string, Set<string>>()
    for (const cell of cells) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        const deskTeacher = resolveManagedTeacherForDesk(desk, cell.dateKey)
        if (!deskTeacher) continue
        for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
          const regularStudent = desk.lesson?.studentSlots[studentIndex]
          if (!regularStudent || regularStudent.lessonType !== 'regular') continue
          const key = resolveStockComparableStudentKey(regularStudent, managedStudentByAnyName, resolveBoardStudentDisplayName)
          const existing = boardRegularTeacherIdsByStudentKey.get(key)
          if (existing) existing.add(deskTeacher.id)
          else boardRegularTeacherIdsByStudentKey.set(key, new Set<string>([deskTeacher.id]))
        }
      }
    }

    for (const cell of cells) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
          const student = desk.lesson?.studentSlots[studentIndex]
          if (!student) continue

          const currentLocationKey = buildStudentWarningLocationKey(cell.id, deskIndex, studentIndex)
          if (student.warning) addWarning([currentLocationKey], student.warning, false)
          if (student.manualAdded) addWarning([currentLocationKey], '手動追加', false, true)

          const managedStudent = student.managedStudentId
            ? managedStudentById.get(student.managedStudentId) ?? managedStudentByRegisteredName.get(student.name) ?? null
            : managedStudentByRegisteredName.get(student.name) ?? null
          const studentGradeOnDate: GradeLabel = student.birthDate
            ? resolveSchoolGradeLabelForDateKey(student.birthDate, cell.dateKey)
            : student.grade
          const teacher = resolveManagedTeacherForDesk(desk, cell.dateKey)
          const pairedStudent = desk.lesson?.studentSlots[studentIndex === 0 ? 1 : 0] ?? null
          const slotKey = `${cell.dateKey}_${cell.slotNumber}`

          if (desk.teacher.trim() && !teacher) {
            addWarning([currentLocationKey], 'データ不整合: 講師データ不一致', true, true)
          }

          if (teacher && managedStudent && isSubjectCapabilityConstraintApplicable(autoAssignRuleByKey, managedStudent.id, studentGradeOnDate, isRuleApplicableCached) && !canTeacherHandleStudentSubject(teacher, student.subject, studentGradeOnDate)) {
            addRuleWarning([currentLocationKey], 'subjectCapableTeachersOnly', '科目対応講師のみ')
          }

          if (managedStudent) {
            // 通常講師のみ(shouldWarnRegularTeachersOnly)と同様、通常授業は指定時限禁止の対象外(赤文字にしない)。
            // この禁止ルールは在庫(振替・講習)の割振りを対象にするものであり、固定の通常授業は違反扱いしない。
            if (shouldWarnForbiddenPeriod({
              ruleApplicable: isRuleApplicableCached(forbidFirstPeriodRule, managedStudent.id, studentGradeOnDate),
              lessonType: student.lessonType,
              slotNumber: cell.slotNumber,
              forbiddenPeriods,
            })) {
              addRuleWarning([currentLocationKey], 'forbidFirstPeriod', '指定時限禁止')
            }

            const regularTeachersOnly = isRuleApplicableCached(autoAssignRuleByKey.get('regularTeachersOnly'), managedStudent.id, studentGradeOnDate)
            // 「通常講師のみ」違反判定は、ライブ配列(any-day)と 実際の盤面 の両方の担当講師で判定し、配置側(自動割振)と一致させる。
            const arrayRegularTeacherIds = resolveRegularTeacherIdsForStudentAnyDay(managedStudent.id, cell.dateKey)
            const boardRegularTeacherIds = boardRegularTeacherIdsByStudentKey.get(resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName))
            const regularTeacherIds = boardRegularTeacherIds && boardRegularTeacherIds.size > 0
              ? new Set<string>([...arrayRegularTeacherIds, ...boardRegularTeacherIds])
              : arrayRegularTeacherIds
            if (shouldWarnRegularTeachersOnly({ ruleApplicable: regularTeachersOnly, lessonType: student.lessonType, teacherId: teacher?.id ?? null, regularTeacherIds })) {
              addRuleWarning([currentLocationKey], 'regularTeachersOnly', '通常講師のみ')
            }

            const twoStudentsRuleApplied = isRuleApplicableCached(autoAssignRuleByKey.get('preferTwoStudentsPerTeacher'), managedStudent.id, studentGradeOnDate)
            if (twoStudentsRuleApplied && !pairedStudent) {
              addRuleWarning([currentLocationKey], 'preferTwoStudentsPerTeacher', '講師1人に生徒2人配置')
            }

            const comparableStudentKey = resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
            const sameDayOccurrences = studentOccurrencesIndex.get(comparableStudentKey)?.get(cell.dateKey) ?? []
            const lessonLimit = resolveApplicableLessonLimit(autoAssignRuleByKey, managedStudent.id, studentGradeOnDate, isRuleApplicableCached)
            const lessonLimitRuleKey = (['maxOneLesson', 'maxTwoLessons', 'maxThreeLessons'] as const).find((ruleKey) => isRuleApplicableCached(autoAssignRuleByKey.get(ruleKey), managedStudent.id, studentGradeOnDate))
            if (lessonLimit !== null && lessonLimitRuleKey && sameDayOccurrences.length > lessonLimit) {
              addRuleWarning(sameDayOccurrences.map((entry) => entry.occurrenceKey), lessonLimitRuleKey, `同日${lessonLimit}コマ上限`)
            }

            const lessonPatternRule = lectureConstraintGroups
              .find((group) => group.key === 'lesson-pattern')
              ?.ruleKeys
              .map((ruleKey) => autoAssignRuleByKey.get(ruleKey))
              .find((rule) => isRuleApplicableCached(rule, managedStudent.id, studentGradeOnDate))
            if (lessonPatternRule && sameDayOccurrences.length >= 2) {
              // 授業パターン違反の占有コマ算出は純粋関数 resolveLessonPatternWarnings へ集約(挙動不変)。
              const patternRuleKey = lessonPatternRule.key as LessonPatternRuleKey
              const warnKeys = resolveLessonPatternWarnings(sameDayOccurrences, patternRuleKey)
              if (warnKeys.length > 0) {
                const patternLabel = patternRuleKey === 'allowTwoConsecutiveLessons'
                  ? '2コマ連続'
                  : patternRuleKey === 'connectRegularLessons'
                    ? '通常連結2コマ'
                    : '一コマ空け'
                addRuleWarning(warnKeys, lessonPatternRule.key, patternLabel)
              }
            }

            // 科目分散(diversifySubjects): 隣接コマに同一科目の授業(通常含む)がある割振り対象(非通常)コマへ警告。
            if (isRuleApplicableCached(autoAssignRuleByKey.get('diversifySubjects'), managedStudent.id, studentGradeOnDate) && sameDayOccurrences.length >= 2) {
              const subjectDiversityWarnKeys = resolveSubjectDiversityWarnings(sameDayOccurrences)
              if (subjectDiversityWarnKeys.length > 0) {
                addRuleWarning(subjectDiversityWarnKeys, 'diversifySubjects', '科目分散')
              }
            }

            const unavailableSlots = studentUnavailableSlotsById.get(managedStudent.id)
            if (isStudentUnavailableAtSlot(unavailableSlots, slotKey)) {
              addWarning([currentLocationKey], '絶対事項: 出席可能コマのみ', true, true)
              unavailablePlacementKeys.add(currentLocationKey)
            }

            if (teacher) {
              // ペア制約の警告は他ソフト制約と同じく通常授業を対象外にする(resolvePairConstraintWarningSeverity)。
              const pairSeverity = resolvePairConstraintWarningSeverity({
                severity: resolvePairConstraintSeverity(teacher.id, managedStudent.id, pairedStudent),
                lessonType: student.lessonType,
              })
              if (pairSeverity === 'constraint') {
                addWarning([currentLocationKey], '制約事項: 組み合わせ不可', true, true)
              } else if (pairSeverity === 'priority') {
                addWarning([currentLocationKey], '優先事項: 組み合わせ回避', false, false)
              }
            }
          }

          if (student.lessonType === 'special') {
            // その生徒の講習期間(学年ごとの講習期間・§A-2-4・INV-09)。項目の無い講習は講習の期間のまま。
            const session = resolveStudentLecturePeriodCached(managedStudent?.id ?? student.managedStudentId, student.specialSessionId)
            // ほかの講習の期間(その生徒が出席不可日だけを出した講習)に置いた講習コマには出さない(2026-12-04・フラグに関係なくデータで決まる・INV-09)。
            if (isLectureOutsideAllowedPeriods(cell.dateKey, session, resolveCrossSessionRangesCached(managedStudent?.id ?? student.managedStudentId, student.specialSessionId))) {
              addWarning([currentLocationKey], '絶対事項: 講習期間内割振', true, true)
            }
          }
        }
      }
    }

    return new Map(Array.from(warningMap.entries()).map(([locationKey, value]) => {
      const reasons = Array.from(value.reasons)
      const text = value.hasConstraintReason ? ['制約違反', ...reasons].join('\n') : reasons.join('\n')
      return [locationKey, { text, highlight: value.shouldHighlight, unavailableHighlight: unavailablePlacementKeys.has(locationKey) }] as const
    }))
  }, [autoAssignRuleByKey, cells, isRuleApplicableCached, lectureConstraintGroups, managedStudentByAnyName, managedStudentById, managedStudentByRegisteredName, resolveBoardStudentDisplayName, resolveManagedTeacherForDesk, resolveCrossSessionRangesCached, resolvePairConstraintSeverity, resolveRegularTeacherIdsForStudentAnyDay, resolveStudentLecturePeriodCached, studentOccurrencesIndex, studentUnavailableSlotsById])

  const isTeacherWithdrawnOnDate = useCallback((teacherId: string | undefined, teacherName: string, dateKey: string) => {
    if (!teacherName) return false
    const teacher = teacherId
      ? teachers.find((t) => t.id === teacherId)
      : teachers.find((t) => getTeacherDisplayName(t) === teacherName)
    if (!teacher) return false
    return resolveTeacherRosterStatus(teacher, dateKey) !== '在籍'
  }, [teachers])

  const displayCells = useMemo(() => {
    const sourceCells = isTemplateMode ? templateCells : cells
    const slotKeyForCell = (dateKey: string, slotNumber: number) => `${dateKey}_${slotNumber}`
    const resolveTeacherIdForDesk = (desk: DeskCell) => {
      if (desk.teacherAssignmentTeacherId) return desk.teacherAssignmentTeacherId
      if (!desk.teacher) return undefined
      const matched = teachers.find((t) => getTeacherDisplayName(t) === desk.teacher || t.name === desk.teacher)
      return matched?.id
    }
    return sourceCells.map((cell) => ({
      ...cell,
      desks: cell.desks.map((desk, deskIndex) => {
        const teacherWithdrawn = !isTemplateMode && desk.teacher && isTeacherWithdrawnOnDate(desk.teacherAssignmentTeacherId, desk.teacher, cell.dateKey)
        const resolvedTeacher = teacherWithdrawn ? '' : desk.teacher
        let teacherUnavailableWarning = false
        if (!isTemplateMode && resolvedTeacher) {
          const teacherId = resolveTeacherIdForDesk(desk)
          if (teacherId) {
            const unavailableSlots = teacherUnavailableSlotsById.get(teacherId)
            if (unavailableSlots?.has(slotKeyForCell(cell.dateKey, cell.slotNumber))) {
              teacherUnavailableWarning = true
            }
          }
        }
        return {
          ...desk,
          teacher: resolvedTeacher,
          teacherUnavailableWarning,
          lesson: desk.lesson
            ? {
                ...desk.lesson,
                studentSlots: desk.lesson.studentSlots.map((student, studentIndex) => {
                  if (!student) return null
                  const warningEntry = isTemplateMode ? undefined : boardStudentWarningsByLocation.get(buildStudentWarningLocationKey(cell.id, deskIndex, studentIndex))
                  return {
                      ...student,
                      warning: warningEntry?.text,
                      warningHighlight: warningEntry?.highlight,
                      warningUnavailableHighlight: warningEntry?.unavailableHighlight,
                    }
                }) as [StudentEntry | null, StudentEntry | null],
              }
            : undefined,
        }
      }),
    }))
  }, [boardStudentWarningsByLocation, cells, isTeacherWithdrawnOnDate, isTemplateMode, templateCells, teacherUnavailableSlotsById, teachers])

  useEffect(() => {
    if (studentMenu?.mode !== 'add') return
    if (addableStudents.length === 0) {
      setAddExistingStudentDraft(null)
      return
    }

    setAddExistingStudentDraft((current) => {
      const fallbackStudent = addableStudents[0]
      const studentId = current && addableStudents.some((entry) => entry.id === current.studentId)
        ? current.studentId
        : fallbackStudent.id
      const resolvedStudent = addableStudents.find((entry) => entry.id === studentId)?.student ?? fallbackStudent.student
      const subjectOptions = getSelectableSubjectsForStudent(resolvedStudent, emptyMenuContext?.cell.dateKey ?? displayWeekDate)
      const subject = current && subjectOptions.includes(current.subject)
        ? current.subject
        : subjectOptions[0]
      const specialSessionId = current && addableSpecialSessions.some((session) => session.id === current.specialSessionId)
        ? current.specialSessionId
        : (addableSpecialSessions[0]?.id ?? '')

      return {
        studentId,
        subject,
        lessonType: current?.lessonType ?? 'regular',
        noteSuffix: current?.noteSuffix ?? '',
        specialSessionId,
      }
    })
  }, [addableSpecialSessions, addableStudents, displayWeekDate, emptyMenuContext, getSelectableSubjectsForStudent, studentMenu])

  const pointerPreviewLabel = useMemo(() => {
    if (draggingTeacherLabel) {
      return `講師 ${draggingTeacherLabel} を移動中(同じコマ内の机へドロップ)`
    }

    if (selectedMakeupStockEntry?.nextPlacementEntry) {
      const entry = selectedMakeupStockEntry.nextPlacementEntry
      const originLabel = entry.nextOriginLabel ?? '元コマ未設定'
      return `${selectedMakeupStockEntry.displayName} / ${entry.subject} / ${originLabel} の振替先を選択中`
    }

    if (selectedLectureStockEntry) {
      const subject = selectedLecturePlacementItem?.subject ?? selectedLectureStockEntry.nextPlacementEntry?.subject ?? '科目未設定'
      return `${selectedLectureStockEntry.displayName} / ${subject} / 未消化講習の配置先を選択中`
    }

    if (movingStudentContext) {
      const previewSlotLabel = movingStudentContext.student.lessonType === 'makeup'
        ? (movingStudentContext.student.makeupSourceLabel
          ?? (movingStudentContext.student.makeupSourceDate
            ? formatStockOriginLabel(movingStudentContext.student.makeupSourceDate, parseOriginSlotNumber(movingStudentContext.student.makeupSourceLabel) ?? movingStudentContext.cell.slotNumber)
            : `${movingStudentContext.cell.dateLabel} ${movingStudentContext.cell.slotLabel}`))
        : `${movingStudentContext.cell.dateLabel} ${movingStudentContext.cell.slotLabel}`
      return `${resolveBoardStudentDisplayName(movingStudentContext.student.name)} / ${movingStudentContext.student.subject} / ${previewSlotLabel} を移動中`
    }

    // 保留の下段の生徒の移動先待ち（メニューの「手入力データを移動」・長押し D&D のどちらも・Q26-8）。
    if (templatePendingLowerMove) {
      return `${templatePendingLowerMove.label} / 保留の下段（手入力データ） の移動先を選択中（空いている席へ）`
    }

    return null
  }, [draggingTeacherLabel, movingStudentContext, resolveBoardStudentDisplayName, selectedLecturePlacementItem, selectedLectureStockEntry, selectedMakeupStockEntry, templatePendingLowerMove])

  const isBoardInteractionLocked = interactionLockOwner !== null && interactionLockOwner !== 'board'
  const boardInteractionLockMessage = isBoardInteractionLocked
    ? `${getInteractionSurfaceLabel(interactionLockOwner)} を操作中です。この画面をクリックするとコマ表の操作へ切り替わります。`
    : ''

  useLayoutEffect(() => {
    if (!studentMenu) {
      setStudentMenuPopoverSize(null)
      return
    }

    const popoverElement = studentMenuPopoverRef.current
    if (!popoverElement) return

    const updateSize = () => {
      const nextSize = {
        width: popoverElement.offsetWidth,
        height: popoverElement.offsetHeight,
      }

      setStudentMenuPopoverSize((current) => {
        if (current?.width === nextSize.width && current.height === nextSize.height) {
          return current
        }
        return nextSize
      })
    }

    updateSize()

    if (typeof ResizeObserver === 'undefined') return

    const resizeObserver = new ResizeObserver(() => {
      updateSize()
    })
    resizeObserver.observe(popoverElement)
    return () => {
      resizeObserver.disconnect()
    }
  }, [studentMenu])


  const menuPosition = useMemo(() => {
    if (!studentMenu || typeof window === 'undefined') {
      return { left: 24, top: 108 }
    }

    const estimatedHeight = studentMenu.mode === 'add' ? 520 : studentMenu.mode === 'trial' ? 420 : studentMenu.mode === 'empty' ? 180 : studentMenu.mode === 'memo' ? 360 : 340
    const fallbackWidth = studentMenu.mode === 'memo' ? 280 : 320
    const popoverWidth = studentMenuPopoverSize?.width ?? fallbackWidth
    const popoverHeight = studentMenuPopoverSize?.height ?? estimatedHeight

    return resolveStudentMenuPosition({
      menu: studentMenu,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      popoverWidth,
      popoverHeight,
    })
  }, [studentMenu, studentMenuPopoverSize])

  const teacherMenuContext = useMemo(() => {
    if (!teacherMenu) return null
    const sourceCells = isTemplateMode ? templateCells : cells
    const targetCell = sourceCells.find((cell) => cell.id === teacherMenu.cellId)
    const targetDesk = targetCell?.desks[teacherMenu.deskIndex]
    if (!targetCell || !targetDesk) return null
    return { cell: targetCell, desk: targetDesk }
  }, [cells, isTemplateMode, teacherMenu, templateCells])

  const teacherMenuRef = useRef<HTMLDivElement | null>(null)
  const teacherMenuSize = usePopoverMeasuredSize(teacherMenuRef, teacherMenu)
  const teacherMenuPosition = useMemo(() => {
    if (!teacherMenu || typeof window === 'undefined') {
      return { left: 24, top: 108 }
    }
    // 実測サイズでクランプ（固定 260px の見積もりでは候補の多い講師メニューの下が画面外に出ていた・2026-10-02）。
    return resolveMeasuredPopoverPosition({
      anchorX: teacherMenu.x,
      anchorY: teacherMenu.y,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      measuredSize: teacherMenuSize,
      fallbackWidth: 320,
      fallbackHeight: 250,
    })
  }, [teacherMenu, teacherMenuSize])

  const templatePendingDeskMenuPosition = useMemo(() => {
    if (!templatePendingDeskMenu || typeof window === 'undefined') {
      return { left: 24, top: 108 }
    }
    return resolveMeasuredPopoverPosition({
      anchorX: templatePendingDeskMenu.x,
      anchorY: templatePendingDeskMenu.y,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      measuredSize: templatePendingDeskMenuSize,
      fallbackWidth: 320,
      fallbackHeight: 420,
    })
  }, [templatePendingDeskMenu, templatePendingDeskMenuSize])

  const teacherOptions = useMemo(() => {
    if (!teacherMenuContext || !teacherMenu) return []
    return buildTeacherSelectionOptions({
      teachers,
      cell: teacherMenuContext.cell,
      deskIndex: teacherMenu.deskIndex,
      isTemplateMode,
      templateReferenceDate: isTemplateMode ? templateEffectiveStartDate : undefined,
    })
  }, [isTemplateMode, teacherMenu?.deskIndex, teacherMenuContext, teachers, templateEffectiveStartDate])

  // 講習コマの講師選択セレクターに出席可否記号(○=出席可能/×=出席不可)を付ける(オーナー要望 2026-07-09)。
  // テンプレモード(実日付なし)や講習期間外・未提出は記号なし。teacherId ごとに記号を持つ Map。
  const teacherOptionLectureMarks = useMemo(() => {
    const marks = new Map<string, '○' | '×'>()
    if (isTemplateMode || !teacherMenuContext) return marks
    const { dateKey, slotNumber } = teacherMenuContext.cell
    for (const option of teacherOptions) {
      const mark = resolveTeacherLectureSlotMark({ specialSessions, teacherId: option.id, dateKey, slotNumber })
      if (mark) marks.set(option.id, mark)
    }
    return marks
  }, [isTemplateMode, teacherMenuContext, teacherOptions, specialSessions])

  const centeredStatusMessage = statusMessage.includes('同コマにすでに') && statusMessage.includes('できません。') ? statusMessage : null

  // ── Template mode helpers ──
  const cloneTemplateCells = (src: SlotCell[]): SlotCell[] =>
    src.map((c) => ({
      ...c,
      desks: c.desks.map((d) => ({
        ...d,
        lesson: d.lesson ? { ...d.lesson, studentSlots: [d.lesson.studentSlots[0] ? { ...d.lesson.studentSlots[0] } : null, d.lesson.studentSlots[1] ? { ...d.lesson.studentSlots[1] } : null] as [StudentEntry | null, StudentEntry | null] } : undefined,
      })),
    }))

  // spec-template-behavior Q4: 定休日(closedWeekdays)には講師・生徒を配置させない(混乱防止)。
  // テンプレ盤面セルの cellId は `template_{dayOfWeek}_{slot}` 形式で曜日を持つ。
  const isTemplateClosedDayCell = (cellId: string) => {
    const dayOfWeek = Number(cellId.replace('template_', '').split('_')[0])
    return (classroomSettings.closedWeekdays ?? []).includes(dayOfWeek)
  }

  // 同席不可(§11): テンプレの空欄メニューを開いた席が閉じているか・同席不可を置けるか(判定は noCompanion.ts と canSetTemplateEditorNoCompanion)。
  const templateEmptySeatNoCompanion = useMemo(() => {
    if (!isTemplateMode || !studentMenu || studentMenu.mode !== 'empty') return { closed: false, canSet: false }
    const targetDesk = templateCells.find((c) => c.id === studentMenu.cellId)?.desks[studentMenu.deskIndex]
    return { closed: isSeatClosedByNoCompanion(targetDesk, studentMenu.studentIndex), canSet: canSetTemplateEditorNoCompanion(targetDesk, studentMenu.studentIndex) }
  }, [isTemplateMode, studentMenu, templateCells])

  const templateMenuStudent = useMemo(() => {
    if (!isTemplateMode || !studentMenu) return null
    const targetCell = templateCells.find((c) => c.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const student = targetDesk?.lesson?.studentSlots[studentMenu.studentIndex]
    if (!student || !targetCell || !targetDesk) return null
    return { student, cell: targetCell, desk: targetDesk }
  }, [isTemplateMode, studentMenu, templateCells])

  const templateAddableStudents = useMemo(() => {
    if (!isTemplateMode) return []
    return buildTemplateStudentSelectionOptions(students, templateEffectiveStartDate)
  }, [isTemplateMode, students, templateEffectiveStartDate])

  const templateEditableSubjects = allStudentSubjectOptions

  const handleTemplateStudentClick = (cellId: string, deskIndex: number, studentIndex: number, hasStudent: boolean, _hasMemo: boolean, _statusKind: StudentStatusKind | null, x: number, y: number) => {
    setTeacherMenu(null)

    if (hasStudent) {
      if (selectedStudentId) {
        // Move with swap
        handleTemplateMoveStudent(cellId, deskIndex, studentIndex)
        return
      }
      setStudentMenu({ cellId, deskIndex, studentIndex, x, y, mode: 'root' })
      setStatusMessage('生徒メニューを開きました。')
      return
    }

    // Q4: 定休日には新規配置・移動とも不可。
    if (isTemplateClosedDayCell(cellId)) {
      setStatusMessage('定休日のため、講師・生徒を配置できません。')
      return
    }

    if (selectedStudentId) {
      handleTemplateMoveStudent(cellId, deskIndex, studentIndex)
      return
    }

    // 同席不可(§11・D11/D12): 閉じた席のメニューは「同席不可を解除」だけ。フラグ OFF の教室はボタンを出さないので、メニューを開かず理由を出す。
    if (!noCompanionSeatEnabled && isSeatClosedByNoCompanion(templateCells.find((c) => c.id === cellId)?.desks[deskIndex], studentIndex)) {
      setStudentMenu(null)
      setStatusMessage(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
      return
    }

    // Empty cell → show add menu
    setTemplateAddDraft(null)
    setStudentMenu({ cellId, deskIndex, studentIndex, x, y, mode: 'empty' })
    setStatusMessage('空欄メニューを開きました。')
  }

  const handleTemplateStartMove = () => {
    if (!templateMenuStudent) return
    setSelectedStudentId(templateMenuStudent.student.id)
    setSelectedStudentSeat(null) // テンプレ編集の生徒の id は席ごと（regularLessonTemplate）なので席は要らない。盤面の古い席を残さない。
    setStudentMenu(null)
    setStatusMessage(`${templateMenuStudent.student.name} を選択しました。移動先セルを左クリックしてください。（移動先に生徒がいる場合は入れ替えます）`)
  }

  const handleTemplateMoveStudent = (targetCellId: string, targetDeskIndex: number, targetStudentIndex: number) => {
    if (!selectedStudentId) return

    // Q4: 定休日への移動・入れ替えは不可。
    if (isTemplateClosedDayCell(targetCellId)) {
      setStatusMessage('定休日のため、講師・生徒を配置できません。')
      return
    }

    const next = cloneTemplateCells(templateCells)

    // Find source student
    let sourceStudent: StudentEntry | null = null
    let sourceCellIdx = -1
    let sourceDeskIdx = -1
    let sourceSlotIdx = -1
    for (let ci = 0; ci < next.length; ci++) {
      for (let di = 0; di < next[ci].desks.length; di++) {
        const lesson = next[ci].desks[di].lesson
        if (!lesson) continue
        for (let si = 0; si < 2; si++) {
          if (lesson.studentSlots[si]?.id === selectedStudentId) {
            sourceStudent = lesson.studentSlots[si]
            sourceCellIdx = ci
            sourceDeskIdx = di
            sourceSlotIdx = si
          }
        }
      }
    }
    if (!sourceStudent) {
      setSelectedStudentId(null)
      setStatusMessage('移動元の生徒が見つかりませんでした。')
      return
    }

    const targetCell = next.find((c) => c.id === targetCellId)
    const targetDesk = targetCell?.desks[targetDeskIndex]
    if (!targetDesk) {
      setSelectedStudentId(null)
      setStatusMessage('移動先が見つかりませんでした。')
      return
    }

    // Same position → cancel
    if (sourceCellIdx >= 0 && next[sourceCellIdx].id === targetCellId && sourceDeskIdx === targetDeskIndex && sourceSlotIdx === targetStudentIndex) {
      setSelectedStudentId(null)
      setStatusMessage('同じ位置をクリックしたため、移動は行いませんでした。')
      return
    }

    const targetLesson = targetDesk.lesson
    const targetStudent = targetLesson?.studentSlots[targetStudentIndex] ?? null

    const comparableStudentKey = resolveStockComparableStudentKey(sourceStudent, managedStudentByAnyName, resolveBoardStudentDisplayName)
    const duplicateStudent = findDuplicateStudentInCell(targetCell, comparableStudentKey, sourceStudent.id)
    if (duplicateStudent) {
      setStatusMessage(`同コマにすでに${resolveBoardStudentDisplayName(duplicateStudent.name)}が組まれているため移動できません。`)
      return
    }
    // Issue #56(INV監査 2026-08-29): 入れ替え相手の着地先(移動元コマ)にも同一生徒がいないか検査する。
    // 盤面(computeStudentMove)と同型の穴がテンプレ移動にも残っていた(検査ロジックは同じ関数を再利用)。
    if (targetStudent) {
      const swapDuplicate = findDuplicateStudentInCell(
        next[sourceCellIdx],
        resolveStockComparableStudentKey(targetStudent, managedStudentByAnyName, resolveBoardStudentDisplayName),
        [targetStudent.id, sourceStudent.id],
      )
      if (swapDuplicate) {
        setStatusMessage(`入れ替え先の同コマにすでに${resolveBoardStudentDisplayName(swapDuplicate.name)}が組まれているため入れ替えできません。`)
        return
      }
    }

    // 同席不可(§11・D6): 移動・入れ替えの結果、印のある生徒の机にほかの生徒が入るなら止める(閉じた席へ置く・印のある生徒を生徒の居る机へ移す)。
    // undo を積む前に検査する(止めたときに中身の変わらない undo を残さない)。
    const noCompanionBlock = resolveTemplateEditorMoveNoCompanionBlock({
      sourceDesk: next[sourceCellIdx].desks[sourceDeskIdx],
      sourceSeat: sourceSlotIdx,
      targetDesk,
      targetSeat: targetStudentIndex,
      sameDesk: next[sourceCellIdx].id === targetCellId && sourceDeskIdx === targetDeskIndex,
    })
    if (noCompanionBlock) {
      setStatusMessage(noCompanionBlock)
      return
    }

    // Save undo
    pushTemplateUndo(templateCells)

    // Remove source from original position
    const srcDesk = next[sourceCellIdx].desks[sourceDeskIdx]
    if (srcDesk.lesson) {
      srcDesk.lesson.studentSlots[sourceSlotIdx] = null
    }

    // Place source at target
    if (targetLesson) {
      targetLesson.studentSlots[targetStudentIndex] = sourceStudent
    } else {
      targetDesk.lesson = {
        id: `tpl_lesson_${Date.now().toString(36)}`,
        studentSlots: targetStudentIndex === 0 ? [sourceStudent, null] : [null, sourceStudent],
      }
    }

    // If swap: place target student at source position
    if (targetStudent) {
      if (srcDesk.lesson) {
        srcDesk.lesson.studentSlots[sourceSlotIdx] = targetStudent
      } else {
        srcDesk.lesson = {
          id: `tpl_lesson_${Date.now().toString(36)}_swap`,
          studentSlots: sourceSlotIdx === 0 ? [targetStudent, null] : [null, targetStudent],
        }
      }
      setStatusMessage(`${sourceStudent.name} と ${targetStudent.name} を入れ替えました。`)
    } else {
      // Clean up source desk if empty
      if (srcDesk.lesson && !srcDesk.lesson.studentSlots[0] && !srcDesk.lesson.studentSlots[1]) {
        srcDesk.lesson = undefined
      }
      setStatusMessage(`${sourceStudent.name} を移動しました。`)
    }

    setTemplateCells(next)
    setSelectedStudentId(null)
    setStudentMenu(null)
  }

  const handleTemplateDeleteStudent = () => {
    if (!studentMenu || !templateMenuStudent) return
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    const targetCell = next.find((c) => c.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetDesk?.lesson) return
    targetDesk.lesson.studentSlots[studentMenu.studentIndex] = null
    if (!targetDesk.lesson.studentSlots[0] && !targetDesk.lesson.studentSlots[1]) {
      targetDesk.lesson = undefined
    }
    setTemplateCells(next)
    setStudentMenu(null)
    setStatusMessage(`${templateMenuStudent.student.name} を削除しました。`)
  }

  const handleTemplateOpenEdit = () => {
    if (!studentMenu || !templateMenuStudent) return
    setTemplateEditDraft({
      studentId: templateMenuStudent.student.managedStudentId ?? '',
      subject: templateMenuStudent.student.subject,
      note: templateMenuStudent.student.noteSuffix ?? '',
    })
    setStudentMenu({ ...studentMenu, mode: 'edit' })
  }

  const handleTemplateConfirmEdit = () => {
    if (!studentMenu || !templateEditDraft || !templateMenuStudent) return
    const newStudentRow = students.find((s) => s.id === templateEditDraft.studentId)
    // INV-12(2026-10-14): 変更後の生徒が同じコマの別の席に既にいれば止める(移動と同じ権威関数 findDuplicateStudentInCell・自分の席は除く)。
    // undo を積む前に検査する(止めたときに中身の変わらない undo を残さない・regression-reviewer 指摘)。
    const editTargetCell = templateCells.find((c) => c.id === studentMenu.cellId)
    const editTargetStudent = editTargetCell?.desks[studentMenu.deskIndex]?.lesson?.studentSlots[studentMenu.studentIndex] ?? null
    if (newStudentRow && editTargetCell && editTargetStudent) {
      const candidateKey = resolveStockComparableStudentKey({ ...editTargetStudent, name: getStudentDisplayName(newStudentRow), managedStudentId: newStudentRow.id }, managedStudentByAnyName, resolveBoardStudentDisplayName)
      const duplicate = findDuplicateStudentInCell(editTargetCell, candidateKey, [editTargetStudent.id])
      if (duplicate) {
        setStatusMessage(`同コマにすでに${resolveBoardStudentDisplayName(duplicate.name)}が組まれているため変更できません。`)
        return
      }
    }
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    const targetCell = next.find((c) => c.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetStudent = targetDesk?.lesson?.studentSlots[studentMenu.studentIndex]
    if (!targetStudent) return

    const today = new Date()
    targetDesk!.lesson!.studentSlots[studentMenu.studentIndex] = {
      ...targetStudent,
      name: newStudentRow ? getStudentDisplayName(newStudentRow) : targetStudent.name,
      managedStudentId: templateEditDraft.studentId || targetStudent.managedStudentId,
      grade: newStudentRow ? (resolveGradeLabelFromBirthDate(newStudentRow.birthDate, today) || targetStudent.grade) as GradeLabel : targetStudent.grade,
      birthDate: newStudentRow?.birthDate ?? targetStudent.birthDate,
      subject: templateEditDraft.subject,
      noteSuffix: templateEditDraft.note || undefined,
    }
    setTemplateCells(next)
    setStudentMenu(null)
    setTemplateEditDraft(null)
    setStatusMessage(`${newStudentRow ? getStudentDisplayName(newStudentRow) : targetStudent.name} の情報を更新しました。`)
  }

  const handleTemplateOpenAdd = () => {
    if (!studentMenu || templateAddableStudents.length === 0) {
      setStatusMessage('追加できる在籍生徒が見つかりませんでした。')
      return
    }
    const defaultStudent = templateAddableStudents[0]
    setTemplateAddDraft({
      studentId: defaultStudent.id,
      subject: templateEditableSubjects[0],
      note: '',
    })
    setStudentMenu({ ...studentMenu, mode: 'add' })
    setStatusMessage('生徒追加メニューを開きました。')
  }

  const handleTemplateConfirmAdd = () => {
    if (!studentMenu || !templateAddDraft) return
    // Q4: 定休日には生徒を配置できない。
    if (isTemplateClosedDayCell(studentMenu.cellId)) {
      setStatusMessage('定休日のため、講師・生徒を配置できません。')
      return
    }
    const managedStudent = students.find((s) => s.id === templateAddDraft.studentId)
    if (!managedStudent) {
      setStatusMessage('追加対象の生徒が見つかりませんでした。')
      return
    }
    // 同席不可(§11・D2): 閉じた席には追加しない(判定は noCompanion.ts)。
    if (wouldPlacementBreakNoCompanion(templateCells.find((c) => c.id === studentMenu.cellId)?.desks[studentMenu.deskIndex], studentMenu.studentIndex, null)) {
      setStatusMessage(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
      return
    }
    // INV-12(2026-10-14): 同じコマに同じ生徒が既にいれば止める(移動と同じ権威関数 findDuplicateStudentInCell)。
    const addTargetCell = templateCells.find((c) => c.id === studentMenu.cellId)
    if (addTargetCell) {
      const candidate: StudentEntry = { id: '', name: getStudentDisplayName(managedStudent), managedStudentId: managedStudent.id, grade: '中1', subject: templateAddDraft.subject, lessonType: 'regular', teacherType: 'normal' }
      const duplicate = findDuplicateStudentInCell(addTargetCell, resolveStockComparableStudentKey(candidate, managedStudentByAnyName, resolveBoardStudentDisplayName))
      if (duplicate) {
        setStatusMessage(`同コマにすでに${resolveBoardStudentDisplayName(duplicate.name)}が組まれているため追加できません。`)
        return
      }
    }

    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    const targetCell = next.find((c) => c.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetDesk) return

    const today = new Date()
    const newStudent: StudentEntry = {
      id: `tpl_add_${Date.now().toString(36)}_${studentMenu.studentIndex}`,
      name: getStudentDisplayName(managedStudent),
      managedStudentId: managedStudent.id,
      grade: (resolveGradeLabelFromBirthDate(managedStudent.birthDate, today) || '中1') as GradeLabel,
      birthDate: managedStudent.birthDate,
      noteSuffix: templateAddDraft.note || undefined,
      subject: templateAddDraft.subject,
      lessonType: 'regular',
      teacherType: 'normal',
    }

    if (targetDesk.lesson) {
      targetDesk.lesson.studentSlots[studentMenu.studentIndex] = newStudent
    } else {
      targetDesk.lesson = {
        id: `tpl_lesson_${Date.now().toString(36)}`,
        studentSlots: studentMenu.studentIndex === 0 ? [newStudent, null] : [null, newStudent],
      }
    }

    setTemplateCells(next)
    setStudentMenu(null)
    setTemplateAddDraft(null)
    setStatusMessage(`${getStudentDisplayName(managedStudent)} を追加しました。`)
  }

  // 同席不可(§11・D1/D2): 空いている席に「同席不可」を置く(印は隣の生徒の授業に付く)。生徒がちょうど 1 人の机の空席だけ。
  const handleTemplateSetNoCompanion = () => {
    if (!studentMenu || !noCompanionSeatEnabled) return
    const sourceDesk = templateCells.find((c) => c.id === studentMenu.cellId)?.desks[studentMenu.deskIndex]
    const updated = sourceDesk ? setTemplateEditorNoCompanion(sourceDesk, studentMenu.studentIndex) : null
    if (!updated) return
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells).map((c) => (c.id !== studentMenu.cellId ? c : { ...c, desks: c.desks.map((d, index) => (index === studentMenu.deskIndex ? updated : d)) }))
    setTemplateCells(next)
    setStudentMenu(null)
    setStatusMessage('同席不可にしました。')
  }

  // 同席不可を解除(閉じた席のメニュー)。
  const handleTemplateClearNoCompanion = () => {
    if (!studentMenu || !noCompanionSeatEnabled) return
    const sourceDesk = templateCells.find((c) => c.id === studentMenu.cellId)?.desks[studentMenu.deskIndex]
    const updated = sourceDesk ? clearTemplateEditorNoCompanion(sourceDesk, studentMenu.studentIndex) : null
    if (!updated) return
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells).map((c) => (c.id !== studentMenu.cellId ? c : { ...c, desks: c.desks.map((d, index) => (index === studentMenu.deskIndex ? updated : d)) }))
    setTemplateCells(next)
    setStudentMenu(null)
    setStatusMessage('同席不可を解除しました。')
  }

  const handleTemplateSelectDesk = (cellId: string, deskIndex: number, x: number, y: number) => {
    setStudentMenu(null)
    // Q4: 定休日には講師を配置できない。
    if (isTemplateClosedDayCell(cellId)) {
      setTeacherMenu(null)
      setStatusMessage('定休日のため、講師・生徒を配置できません。')
      return
    }
    const targetCell = templateCells.find((c) => c.id === cellId)
    const targetDesk = targetCell?.desks[deskIndex]
    if (!targetCell || !targetDesk) return

    const matchedTeacher = teachers.find((t) => getTeacherDisplayName(t) === targetDesk.teacher || t.name === targetDesk.teacher)
    const initialName = matchedTeacher ? getTeacherDisplayName(matchedTeacher) : targetDesk.teacher
    const options = buildTeacherSelectionOptions({
      teachers,
      cell: targetCell,
      deskIndex,
      isTemplateMode: true,
      templateReferenceDate: templateEffectiveStartDate,
    })
    const resolvedName = options.some((o) => o.name === initialName) ? initialName : (options[0]?.name ?? '')
    setTeacherMenu({
      cellId,
      deskIndex,
      x,
      y,
      selectedTeacherName: resolvedName,
    })
    setStatusMessage(`講師選択を開きました: ${targetCell.dateLabel} ${targetCell.slotLabel} / ${deskIndex + 1}机目`)
  }

  const handleTemplateConfirmTeacher = () => {
    if (!teacherMenu) return
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    const targetCell = next.find((c) => c.id === teacherMenu.cellId)
    const targetDesk = targetCell?.desks[teacherMenu.deskIndex]
    if (!targetDesk) return
    // 講師を選び直した机は確認リストの準備の印を外す(後片づけで室長の講師を外さない・regression-reviewer M-1・INV-02)。
    setTemplateEditorDeskTeacher(targetDesk, teacherMenu.selectedTeacherName)
    setTemplateCells(next)
    setTeacherMenu(null)
    setStatusMessage(`講師を ${teacherMenu.selectedTeacherName || '未設定'} に変更しました。`)
  }

  const handleTemplateDeleteTeacher = () => {
    if (!teacherMenu) return
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    const targetCell = next.find((c) => c.id === teacherMenu.cellId)
    const targetDesk = targetCell?.desks[teacherMenu.deskIndex]
    if (!targetDesk) return
    setTemplateEditorDeskTeacher(targetDesk, '')
    setTemplateCells(next)
    setTeacherMenu(null)
    setStatusMessage('講師を削除しました。')
  }

  // spec-group-lesson §A: 集団授業セルの操作。これはユーザー編集なので、次の publish を
  // userInitiated:true(=未保存検知＋共有の自動再公開)として扱うフラグを立てる。
  // 教室切替/ロード(userInitiated:false)では絶対にここを通らないためクロス汚染しない。個別授業(weeks)には一切触れない。
  const commitGroupClassEntry = (
    dateKey: string,
    band: GroupClassBand,
    updater: (existing: GroupClassEntry | null) => GroupClassEntry | null,
  ) => {
    const key = groupClassEntryKey(dateKey, band)
    groupClassUserEditPendingRef.current = true
    setGroupClassEntries((current) => {
      const next = cloneGroupClassEntryMap(current)
      const updated = updater(next[key] ?? null)
      if (updated) next[key] = updated
      else delete next[key]
      return next
    })
  }

  const handleGroupSubjectCellClick = (dateKey: string, band: GroupClassBand, hasSubject: boolean, x: number, y: number) => {
    setStudentMenu(null)
    setTeacherMenu(null)
    setGroupClassMenu({ kind: hasSubject ? 'subject-actions' : 'subject-pick', dateKey, band, x, y })
  }

  const handleGroupTeacherCellClick = (dateKey: string, band: GroupClassBand, hasEntry: boolean, x: number, y: number) => {
    setStudentMenu(null)
    setTeacherMenu(null)
    // 科目未設定（entry なし）なら先に科目を選ばせる（GroupClassEntry は subject 必須のため）。
    setGroupClassMenu({ kind: hasEntry ? 'teacher' : 'subject-pick', dateKey, band, x, y })
  }

  const handlePickGroupSubject = (subject: GroupClassSubject) => {
    if (!groupClassMenu) return
    const { dateKey, band } = groupClassMenu
    commitGroupClassEntry(dateKey, band, (existing) => {
      // 科目変更時はそのセルの出欠をクリア（理科の欠席が社会名簿に残らないように）。講師は維持。
      if (existing && existing.subject === subject) return existing
      return { dateKey, band, subject, teacherName: existing?.teacherName, absentStudentIds: [], addedStudentIds: [] }
    })
    setGroupClassMenu(null)
    setStatusMessage(`集団授業を ${subject}（${groupClassBandTimeLabels[band]}）に設定しました。`)
  }

  const handlePickGroupTeacher = (teacherName: string) => {
    if (!groupClassMenu) return
    const { dateKey, band } = groupClassMenu
    commitGroupClassEntry(dateKey, band, (existing) => (existing ? { ...existing, teacherName: teacherName || undefined } : existing))
    setGroupClassMenu(null)
    setStatusMessage(`集団授業の担当講師を ${teacherName || '未設定'} に変更しました。`)
  }

  const handleDeleteGroupClassEntry = () => {
    if (!groupClassMenu) return
    const { dateKey, band } = groupClassMenu
    commitGroupClassEntry(dateKey, band, () => null)
    setGroupClassMenu(null)
    setStatusMessage('集団授業を削除しました。')
  }

  const handleOpenGroupAttendance = () => {
    if (!groupClassMenu) return
    setGroupAttendanceTarget({ dateKey: groupClassMenu.dateKey, band: groupClassMenu.band })
    setGroupClassMenu(null)
  }

  // spec-group-lesson §B: 出欠の唯一の入力点。欠席者と手動追加を盤面の集団エントリへ保存する。
  const handleSaveGroupAttendance = (absentStudentIds: string[], addedStudentIds: string[]) => {
    if (!groupAttendanceTarget) return
    const { dateKey, band } = groupAttendanceTarget
    commitGroupClassEntry(dateKey, band, (existing) => (existing ? { ...existing, absentStudentIds, addedStudentIds } : existing))
    setGroupAttendanceTarget(null)
    setStatusMessage('集団授業の出席状況を保存しました。')
  }

  const handleTemplateSaveRequest = () => {
    // INV-12(2026-10-14): 同じコマに同じ生徒が 2 か所にあるテンプレは保存しない(過去に追加・変更で作られた重複の救済。
    // 盤面生成が重複行を講師ごと飛ばすため、机の講師がテンプレと食い違う原因になっていた)。
    // ★全教室で止める(オーナー指示 2026-10-14「今後のテンプレ操作時に、そもそも同じ生徒を同じコマに配置できないようにして」)。
    //   本番の日大前校のテンプレにも同じ重複(金 3限)があるので、次の保存は文言どおり片方を外すまで止まる(案内は進行中テーマ台帳)。
    const duplicates = findTemplateDuplicateStudents(templateCells, (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName))
    if (duplicates.length > 0) {
      setStatusMessage(buildTemplateDuplicateStudentsMessage(duplicates, resolveBoardStudentDisplayName, (cell) => `${cell.dateLabel}曜 ${cell.slotLabel}`))
      return
    }
    const template = convertTemplateCellsToTemplate({
      cells: templateCells,
      teachers,
      students,
      effectiveStartDate: templateEffectiveStartDate,
      deskCount: classroomSettings.deskCount,
    })
    if (!templateDiffApplyEnabled) {
      setTemplateSaveConfirm({ mode: 'overwrite', template })
      return
    }
    // spec-template-behavior Q32-1: 差分反映の教室だけ、保存本体と同じ関数を試し実行して確認文の件数を出す。
    // 試し実行は反映日以降の全週を見るので数秒かかり、その間は何も操作できない。オーナー指摘(2026-10-14 確認リスト
    // 「ボタンを押してつぎのモーダルが出るまで操作できないのにローディングスピンがでない」)→ 先に BusyOverlay を描いてから計算する
    // (描画を 1 フレーム待たないとスピナーが出る前に同期計算で固まる)。
    setBusyOverlayMessage(TEMPLATE_DIFF_PREVIEW_BUSY_MESSAGE)
    const previewSeq = templateSavePreviewSeqRef.current + 1
    templateSavePreviewSeqRef.current = previewSeq
    void waitForNextPaint().then(() => {
      // 待っている間にテンプレ画面を離れた／もう一度押された(連打)なら、この回の結果は捨てる(古いテンプレの確認モーダルを
      // 通常の盤面の上に開かない・regression-reviewer 指摘)。
      if (templateSavePreviewSeqRef.current !== previewSeq || !isTemplateModeRef.current) {
        if (templateSavePreviewSeqRef.current === previewSeq) setBusyOverlayMessage(null)
        return
      }
      try {
        // Q39（オーナー案 2026-10-14）: 前回保存したテンプレ（編集を開いたときに読み込んだもの）と比べ、変えたコマだけを突き合わせるのを既定にする。
        // 変えたコマが 0（何も変えずに保存）・比べる前回が無い・机の数が違うときは従来どおり全コマ。
        const plan = buildTemplateDiffSavePlan(template, '')
        setTemplateSaveConfirm({ mode: 'overwrite', template, diffSummary: plan.diff.summary, studentNotes: plan.diff.studentNotes, definitionDiff: plan.definitionDiff, applyScope: plan.applyScope, scopeNote: plan.scopeNote, scopedSlotCount: plan.scopedSlotCount, todayKey: toDateKey(new Date()) })
      } catch (error) {
        // 試し実行で例外が出たら保存の確認に進まず理由を出す(以前は同期で投げていた＝同じく保存には進まない)。
        setStatusMessage(`テンプレの差分を確認できませんでした: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        setBusyOverlayMessage(null)
      }
    })
  }

  // 反映開始日の入力（2026-10-15 確認リスト tp-47 要改善「そもそも今日より前の日を選択できないようにして」）: 差分反映の教室は今日より前を今日へ丸める
  // （date 入力の min と二重。旧方式の教室は従来どおり自由）。
  const handleTemplateEffectiveStartDateChange = (value: string) => {
    setTemplateEffectiveStartDate(templateDiffApplyEnabled ? clampTemplateEffectiveStartDateToToday(value, toDateKey(new Date())) : value)
  }

  const handleTemplateSaveConfirm = async () => {
    if (!templateSaveConfirm) return
    // spec-template-behavior Q32-3: 差分反映の教室（機能フラグ templateDiffApply）は見出しを「テンプレ保存前の盤面」にする（OFF は従来の文言）。
    const templateReportMode = resolveTemplateReportMode(templateDiffApplyEnabled)
    setBusyOverlayMessage(resolveTemplateOverwriteReportLabels(templateReportMode).busyMessage)
    try {
      await exportTemplateOverwriteReport({
        weeks,
        effectiveStartDate: templateSaveConfirm.template.effectiveStartDate,
        resolveDisplayName: resolveBoardStudentDisplayName,
        mode: templateReportMode,
      })
    } catch {
      // PDF export failure should not block template save
    } finally {
      setBusyOverlayMessage(null)
    }
    // spec-template-behavior §H: 差分反映の教室（機能フラグ templateDiffApply）は新経路。それ以外は旧方式（上書き）のまま。
    if (templateDiffApplyEnabled) {
      handleSaveRegularLessonTemplateByDiff(templateSaveConfirm.template, { applyScope: templateSaveConfirm.applyScope })
      return
    }
    handleSaveRegularLessonTemplate(templateSaveConfirm.template, true)
  }

  const handleTemplateClear = () => {
    if (!window.confirm('テンプレートの内容をすべて空にします。よろしいですか？')) return
    pushTemplateUndo(templateCells)
    setTemplateCells(templateCells.map((cell) => ({
      ...cell,
      desks: cell.desks.map((desk) => ({
        ...desk,
        teacher: '',
        lesson: undefined,
      })),
    })))
    setStatusMessage('テンプレートを空にしました。')
  }

  const handleTemplateExport = async () => {
    const template = convertTemplateCellsToTemplate({
      cells: templateCells,
      teachers,
      students,
      effectiveStartDate: templateEffectiveStartDate,
      deskCount: classroomSettings.deskCount,
    })
    const xlsx = await import('xlsx')
    xlsx.writeFile(
      buildRegularLessonTemplateWorkbook(xlsx, { template, templateHistory: classroomSettings.regularLessonTemplateHistory, teachers, students, deskCount: classroomSettings.deskCount }),
      '通常授業テンプレート.xlsx',
    )
    setStatusMessage('通常授業テンプレートを Excel 出力しました。')
  }

  const handleTemplateImportClick = () => {
    templateFileInputRef.current?.click()
  }

  const handleTemplateImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const [file] = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!file) return
    try {
      const buffer = await file.arrayBuffer()
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'array' })
      const dates = listTemplateStartDatesFromWorkbook(xlsx, workbook)
      if (dates.length > 1) {
        setTemplateImportDateOptions({ dates, xlsxModule: xlsx, workbook })
        return
      }
      applyTemplateImport(xlsx, workbook)
    } catch {
      setStatusMessage('通常授業テンプレートの Excel 取り込みに失敗しました。')
    }
  }

  const applyTemplateImport = (xlsx: typeof import('xlsx'), workbook: import('xlsx').WorkBook, selectedStartDate?: string) => {
    const currentTemplate = convertTemplateCellsToTemplate({
      cells: templateCells,
      teachers,
      students,
      effectiveStartDate: templateEffectiveStartDate,
      deskCount: classroomSettings.deskCount,
    })
    const normalizedCurrent = normalizeRegularLessonTemplate(currentTemplate, classroomSettings.deskCount)
    const importedTemplate = parseRegularLessonTemplateWorkbook(xlsx, workbook, {
      fallbackTemplate: normalizedCurrent,
      teachers,
      students,
      deskCount: classroomSettings.deskCount,
      selectedStartDate,
    })
    const filteredImported = filterTemplateParticipantsForReferenceDate({ template: importedTemplate, deskCount: classroomSettings.deskCount, teachers, students, referenceDate: toDateKey(new Date()) })
    const importedCells = buildTemplateBoardCells({ template: filteredImported, teachers, students, deskCount: classroomSettings.deskCount })
    // INV-12(オーナー指示 2026-10-14): Excel に同じコマの同じ生徒が 2 か所あれば取り込まない(どこを直すかを文言で示す)。
    const duplicates = findTemplateDuplicateStudents(importedCells, (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName))
    if (duplicates.length > 0) {
      setStatusMessage(buildTemplateDuplicateStudentsMessage(duplicates, resolveBoardStudentDisplayName, (cell) => `${cell.dateLabel}曜 ${cell.slotLabel}`, 'import'))
      return
    }
    pushTemplateUndo(templateCells)
    setTemplateCells(importedCells)
    // Excel の反映開始日も今日より前は今日へ（tp-47・差分反映の教室だけ。min は手入力にしか効かない）。
    setTemplateEffectiveStartDate(templateDiffApplyEnabled ? clampTemplateEffectiveStartDateToToday(filteredImported.effectiveStartDate, toDateKey(new Date())) : filteredImported.effectiveStartDate)
    setStatusMessage(selectedStartDate ? `開始日 ${selectedStartDate} のテンプレートを Excel から取り込みました。` : '通常授業テンプレートを Excel から取り込みました。')
  }

  const handleTemplateImportWithDate = (selectedDate: string) => {
    if (!templateImportDateOptions) return
    const { xlsxModule, workbook } = templateImportDateOptions
    applyTemplateImport(xlsxModule, workbook, selectedDate)
    setTemplateImportDateOptions(null)
  }

  const handleTemplateSort = (mode: BoardSortMode) => {
    pushTemplateUndo(templateCells)
    const next = cloneTemplateCells(templateCells)
    if (mode === 'seat') {
      // テンプレは曜日ごとに dateKey が分かれているため、そのまま「1日=1曜日」の単位になる。
      const sorted = seatSortCells(next)
      sorted.forEach((cell, index) => { next[index].desks = cell.desks })
    } else {
      for (const cell of next) {
        cell.desks = packSortCellDesks(cell)
      }
    }
    setTemplateCells(next)
    setStudentMenu(null)
    setTeacherMenu(null)
    setStatusMessage(mode === 'seat'
      ? 'テンプレートを曜日ごとに同席番で並べ替えました。'
      : 'テンプレートを上に詰めて並べ替えました。')
  }
  // ── End template mode helpers ──

  const findDuplicateStudentInCell = (targetCell: SlotCell, studentKey: string, excludedStudentIds?: string | Array<string | undefined>) => {
    return findDuplicateStudentInCellByKey(
      targetCell,
      studentKey,
      (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName),
      excludedStudentIds,
    )
  }

  const createStudentId = (cellId: string, deskIndex: number, studentIndex: number) => {
    const stamp = Date.now().toString(36)
    return `${cellId}_${deskIndex}_${studentIndex}_${stamp}`
  }

  const createHistoryEntry = (
    sourceWeeks: SlotCell[][],
    sourceWeekIndex: number,
    sourceCellId: string,
    sourceDeskIndex: number,
    sourceHolidayDates: string[],
    sourceForceOpenDates: string[],
    sourceSuppressedRegularLessonOccurrences: string[],
    sourceScheduleCountAdjustments: ScheduleCountAdjustmentEntry[],
    sourceManualMakeupAdjustments: MakeupOriginMap,
    sourceSuppressedMakeupOrigins: MakeupOriginMap,
    sourceFallbackMakeupStudents: Record<string, FallbackMakeupStudent>,
    sourceManualLectureStockCounts: LectureStockCountMap,
    sourceManualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>,
    sourceFallbackLectureStockStudents: Record<string, { displayName: string }>,
    sourceSpecialSessionSubjectDelta?: SpecialSessionSubjectDelta,
    sourceTemplatePendingDesks: TemplatePendingDeskMap = templatePendingDesks,
  ): HistoryEntry => ({
    weeks: cloneWeeks(sourceWeeks),
    weekIndex: sourceWeekIndex,
    selectedCellId: sourceCellId,
    selectedDeskIndex: sourceDeskIndex,
    holidayDates: [...sourceHolidayDates],
    forceOpenDates: [...sourceForceOpenDates],
    suppressedRegularLessonOccurrences: [...sourceSuppressedRegularLessonOccurrences],
    scheduleCountAdjustments: cloneScheduleCountAdjustments(sourceScheduleCountAdjustments),
    manualMakeupAdjustments: cloneOriginMap(sourceManualMakeupAdjustments),
    suppressedMakeupOrigins: cloneOriginMap(sourceSuppressedMakeupOrigins),
    fallbackMakeupStudents: { ...sourceFallbackMakeupStudents },
    manualLectureStockCounts: { ...sourceManualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(sourceManualLectureStockOrigins),
    fallbackLectureStockStudents: { ...sourceFallbackLectureStockStudents },
    specialSessionSubjectDelta: sourceSpecialSessionSubjectDelta ? { ...sourceSpecialSessionSubjectDelta } : undefined,
    templatePendingDesks: cloneTemplatePendingDeskMap(sourceTemplatePendingDesks),
  })

  const commitWeeks = (
    requestedWeeks: SlotCell[][],
    nextWeekIndex: number,
    nextCellId: string,
    nextDeskIndex: number,
    nextHolidayDates: string[] = classroomSettings.holidayDates,
    nextForceOpenDates: string[] = classroomSettings.forceOpenDates,
    nextManualMakeupAdjustments: MakeupOriginMap = manualMakeupAdjustments,
    nextSuppressedMakeupOrigins: MakeupOriginMap = suppressedMakeupOrigins,
    nextFallbackMakeupStudents: Record<string, FallbackMakeupStudent> = fallbackMakeupStudents,
    nextManualLectureStockCounts: LectureStockCountMap = manualLectureStockCounts,
    nextManualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]> = manualLectureStockOrigins,
    nextFallbackLectureStockStudents: Record<string, { displayName: string }> = fallbackLectureStockStudents,
    nextSuppressedRegularLessonOccurrences: string[] = suppressedRegularLessonOccurrences,
    nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[] = scheduleCountAdjustments,
    // No.131: この操作が提出データ subjectSlots に行う差分(講習削除の -1 等)。undo/redo が逆・順適用する。
    specialSessionSubjectDelta?: SpecialSessionSubjectDelta,
    // spec-template-behavior Q26-6: 保留の解決操作(第 1 段 B)が保留マップを変えるときに渡す。既定は現在の保留マップ。
    requestedTemplatePendingDesks: TemplatePendingDeskMap = templatePendingDesks,
  ) => {
    let nextWeeks = requestedWeeks
    let nextTemplatePendingDesks = requestedTemplatePendingDesks
    // 出自の印（spec-template-conflict-v2 §1-1・1-1）: 盤面の操作はどれもここを通るので、置いた瞬間の生徒に印を付ける（印の無い生徒だけ・推定）。
    // 科目・授業時間の手直し（§9-11）と別日への移動は、それぞれの操作が先に明示で印を付けている。フラグ OFF の教室は付けない（保存の形を変えない）。
    if (templateDiffApplyEnabled) {
      const stamped = stampPlacementOrigins(nextWeeks, nextTemplatePendingDesks)
      nextWeeks = stamped.weeks
      nextTemplatePendingDesks = stamped.pendingDesks ?? nextTemplatePendingDesks
    }
    // spec-template-behavior Q28（Issue #72・第 1 段 (B)・機能フラグ templateDiffApply ON の教室だけ）:
    // 上段の休み・振無休・移動・削除などで上段か下段の生きている生徒がいなくなった保留の机を、この確定の中で 1 行へ戻す
    // （同じ 1 操作＝戻す 1 回で操作前へ戻る・INV-03）。戻せない（出欠枠超過・同じ生徒が 2 か所）なら 2 行のまま理由を知らせる。
    // フラグ OFF・保留の無い教室は素通り（従来と同じ参照のまま）。
    if (templateDiffApplyEnabled && hasTemplatePendingDesks(nextTemplatePendingDesks)) {
      const settled = settleTemplatePendingDesksAfterCommit({
        previousWeeks: weeks,
        previousTemplatePendingDesks: templatePendingDesks,
        weeks: nextWeeks,
        templatePendingDesks: nextTemplatePendingDesks,
      })
      nextWeeks = settled.nextWeeks
      nextTemplatePendingDesks = settled.nextTemplatePendingDesks
      if (settled.newlyStuck.length > 0) {
        setTemplatePendingSettleNotice({ id: Date.now(), text: `保留の机は 2 行のままです（${describeTemplatePendingCollapseFailure(settled.newlyStuck[0].reason)}）` })
      }
    }
    // 操作痕跡(2026-09-04): 盤面が変わる全操作はここを通るので、前後差分を端末内バッファへ残す
    // (「開発者へ報告」に同梱するだけ。サーバーへは送らない)。記録失敗は本体に影響させない。
    recordOperationTrace('board-commit', summarizeBoardCommitForTrace({
      previousWeeks: weeks,
      nextWeeks,
      holidayChanged: !areStringArraysEqual(nextHolidayDates, classroomSettings.holidayDates) || !areStringArraysEqual(nextForceOpenDates, classroomSettings.forceOpenDates),
      suppressedMakeupChanged: nextSuppressedMakeupOrigins !== suppressedMakeupOrigins,
      manualMakeupChanged: nextManualMakeupAdjustments !== manualMakeupAdjustments,
      lectureStockChanged: nextManualLectureStockCounts !== manualLectureStockCounts || nextManualLectureStockOrigins !== manualLectureStockOrigins,
      countAdjustmentsChanged: nextScheduleCountAdjustments !== scheduleCountAdjustments,
      suppressedRegularChanged: nextSuppressedRegularLessonOccurrences !== suppressedRegularLessonOccurrences,
    }))
    setUndoStack((current) => appendHistoryEntry(
      current,
      createHistoryEntry(weeks, weekIndex, selectedCellId, selectedDeskIndex, classroomSettings.holidayDates, classroomSettings.forceOpenDates, suppressedRegularLessonOccurrences, scheduleCountAdjustments, manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, fallbackLectureStockStudents, specialSessionSubjectDelta),
    ))
    setRedoStack([])
    const persistedClassroomSettings = !areStringArraysEqual(nextHolidayDates, classroomSettings.holidayDates) || !areStringArraysEqual(nextForceOpenDates, classroomSettings.forceOpenDates)
      ? {
        ...classroomSettings,
        holidayDates: [...nextHolidayDates],
        forceOpenDates: [...nextForceOpenDates],
      }
      : classroomSettings
    if (persistedClassroomSettings !== classroomSettings) {
      onUpdateClassroomSettings(persistedClassroomSettings)
    }
    setWeeks(nextWeeks)
    setWeekIndex(nextWeekIndex)
    setSelectedCellId(nextCellId)
    setSelectedDeskIndex(nextDeskIndex)
    setSuppressedRegularLessonOccurrences([...nextSuppressedRegularLessonOccurrences])
    setScheduleCountAdjustments(cloneScheduleCountAdjustments(nextScheduleCountAdjustments))
    setManualMakeupAdjustments(cloneOriginMap(nextManualMakeupAdjustments))
    setSuppressedMakeupOrigins(cloneOriginMap(nextSuppressedMakeupOrigins))
    setFallbackMakeupStudents(nextFallbackMakeupStudents)
    setManualLectureStockCounts({ ...nextManualLectureStockCounts })
    setManualLectureStockOrigins(cloneManualLectureStockOrigins(nextManualLectureStockOrigins))
    setFallbackLectureStockStudents({ ...nextFallbackLectureStockStudents })
    if (nextTemplatePendingDesks !== templatePendingDesks) setTemplatePendingDesks(cloneTemplatePendingDeskMap(nextTemplatePendingDesks))
    setStudentMenu(null)
    setTeacherMenu(null)
    setEditStudentDraft(null)
    // 丸ごと振替の選択モード中に他の盤面操作が確定したら安全側でモード解除(INV-03: 古い振替元での誤実行防止)。
    setWholeDayTransferSourceDate(null)
    committedBoardChangeVersionRef.current += 1
    onBoardStateChange?.({
      weeks: cloneWeeksForPublish(applyClassroomAvailability(nextWeeks, persistedClassroomSettings)),
      weekIndex: nextWeekIndex,
      selectedCellId: nextCellId,
      selectedDeskIndex: nextDeskIndex,
      suppressedRegularLessonOccurrences: [...nextSuppressedRegularLessonOccurrences],
      scheduleCountAdjustments: cloneScheduleCountAdjustments(nextScheduleCountAdjustments),
      manualMakeupAdjustments: cloneOriginMap(nextManualMakeupAdjustments),
      suppressedMakeupOrigins: cloneOriginMap(nextSuppressedMakeupOrigins),
      fallbackMakeupStudents: { ...nextFallbackMakeupStudents },
      manualLectureStockCounts: { ...nextManualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(nextManualLectureStockOrigins),
      fallbackLectureStockStudents: { ...nextFallbackLectureStockStudents },
      groupClassEntries: cloneGroupClassEntryMap(groupClassEntries),
      ...buildTemplatePendingDesksPayload(nextTemplatePendingDesks),
      isLectureStockOpen,
      isMakeupStockOpen,
      studentScheduleRange,
      teacherScheduleRange,
    }, { userInitiated: true })
  }

  const handleSelectDesk = (cellId: string, deskIndex: number, x: number, y: number) => {
    // 講師の長押しD&D確定直後の click は無視する(掴んだ机で講師メニューが開くのを防ぐ)。
    if (suppressNextTeacherClickRef.current) {
      suppressNextTeacherClickRef.current = false
      return
    }
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    setStudentMenu(null)
    setTemplatePendingDeskMenu(null)
    const targetCell = cells.find((cell) => cell.id === cellId)
    const targetDesk = targetCell?.desks[deskIndex]
    if (!targetCell || !targetDesk) {
      setTeacherMenu(null)
      setStatusMessage(`選択を更新しました: ${cellId} / ${deskIndex + 1}机目`)
      return
    }
    if (!targetCell.isOpenDay) {
      setTeacherMenu(null)
      setStatusMessage('休校セルでは講師を設定できません。営業日の講師セルを選んでください。')
      return
    }
    // spec-template-behavior Q26-5（第 1 段 (B)・フラグ ON の教室だけ）: 保留（2 行）の机では講師メニューを開かない。
    // tp-64: 下段に手置き講師が居る机は、講師欄の下の行で講師を選べることを案内する。
    const pendingAtTeacher = resolveTemplatePendingDeskAt(cellId, deskIndex)
    if (pendingAtTeacher) {
      setTeacherMenu(null)
      setStatusMessage(pendingAtTeacher.entry.lower.teacher ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : TEMPLATE_PENDING_MESSAGES.teacherLocked)
      return
    }

    const matchedTeacher = targetDesk.teacherAssignmentTeacherId
      ? teachers.find((teacher) => teacher.id === targetDesk.teacherAssignmentTeacherId)
      : teachers.find((teacher) => getTeacherDisplayName(teacher) === targetDesk.teacher || teacher.name === targetDesk.teacher)

    const initialName = matchedTeacher ? getTeacherDisplayName(matchedTeacher) : targetDesk.teacher
    const options = buildTeacherSelectionOptions({
      teachers,
      cell: targetCell,
      deskIndex,
      isTemplateMode: false,
    })
    const resolvedName = options.some((option) => option.name === initialName)
      ? initialName
      : (options[0]?.name ?? '')

    setTeacherMenu({
      cellId,
      deskIndex,
      x,
      y,
      selectedTeacherName: resolvedName,
    })
    setStatusMessage(`講師選択を開きました: ${targetCell.dateLabel} ${targetCell.slotLabel} / ${deskIndex + 1}机目`)
  }

  const handleConfirmTeacher = () => {
    const currentTeacherMenu = teacherMenu
    if (!currentTeacherMenu || !teacherMenuContext) return

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === currentTeacherMenu.cellId)
    const targetDesk = targetCell?.desks[currentTeacherMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    if (targetDesk.teacher === currentTeacherMenu.selectedTeacherName) {
      setTeacherMenu(null)
      setStatusMessage('講師設定は変更されませんでした。')
      return
    }

    const selectedTeacher = teacherOptions.find((option) => option.name === currentTeacherMenu.selectedTeacherName)
    // 出自（授業の無い机のテンプレ講師を替える＝manual-replaced）は確認リストの準備と同じ権威関数 1 本で決める。
    const teacherAssignmentSource = resolveManualTeacherAssignmentSource(targetDesk)
    setManualTeacherAssignment(targetCell, targetDesk, currentTeacherMenu.selectedTeacherName, selectedTeacher?.id, teacherAssignmentSource, buildTeacherAliasResolver(teachers))
    commitWeeks(nextWeeks, weekIndex, currentTeacherMenu.cellId, currentTeacherMenu.deskIndex)
    setTeacherMenu(null)
    setStatusMessage(`${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, currentTeacherMenu.deskIndex)} の講師を ${currentTeacherMenu.selectedTeacherName} に設定しました。`)
  }

  // 講師の休み（docs/spec-template-conflict-v2.md §2-4・段 3・機能フラグ templateDiffApply の教室だけ）。同じボタンで休み⇄解除。
  // 1 コマ（机）ごと（一括の操作は作らない・§9-4）。操作ログ（operationEvents）には残さない（§9-8）。削除記録とは別（applyUserDeletedTeacherTombstone は使わない）。
  const handleToggleTeacherRest = () => {
    const currentTeacherMenu = teacherMenu
    if (!currentTeacherMenu || !teacherMenuContext || !templateDiffApplyEnabled || isTemplateMode) return
    const result = computeToggleDeskTeacherRest({
      weeks,
      weekIndex,
      cellId: currentTeacherMenu.cellId,
      deskIndex: currentTeacherMenu.deskIndex,
      resolveTeacherId: (teacherName) => teachers.find((teacher) => getTeacherDisplayName(teacher) === teacherName || teacher.name === teacherName)?.id,
    })
    if (result.status === 'blocked') {
      setStatusMessage(result.message)
      return
    }
    commitWeeks(result.nextWeeks, weekIndex, currentTeacherMenu.cellId, currentTeacherMenu.deskIndex)
    setTeacherMenu(null)
    setStatusMessage(result.message)
  }

  const handleDeleteTeacher = () => {
    const currentTeacherMenu = teacherMenu
    if (!currentTeacherMenu || !teacherMenuContext) return

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === currentTeacherMenu.cellId)
    const targetDesk = targetCell?.desks[currentTeacherMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    // tombstone の正準表現は applyDeletedTeacherTombstone(丸ごと振替と共有)へ一本化。
    // ユーザー削除だけは講習登録の講習IDを残す(起動時の自己修復が置き直さないため・2026-09-14)。
    applyUserDeletedTeacherTombstone(targetDesk)
    commitWeeks(nextWeeks, weekIndex, currentTeacherMenu.cellId, currentTeacherMenu.deskIndex)
    setTeacherMenu(null)
    setStatusMessage(`${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, currentTeacherMenu.deskIndex)} の講師を削除しました。`)
  }

  const handleToggleHolidayDate = (dateKey: string) => {
    const isHoliday = classroomSettings.holidayDates.includes(dateKey)
    const isForceOpen = classroomSettings.forceOpenDates.includes(dateKey)
    const isClosedWeekday = classroomSettings.closedWeekdays.includes(parseDateKey(dateKey).getDay())

    // spec-template-behavior Q31（第 1 段 (B)・フラグ ON の教室だけ）: 保留（2 行）がある日を休校にする前に止める。
    // 休校日を営業日へ戻す向きは保留を壊さないので止めない。
    const templatePendingHolidayBlock = activeTemplatePendingDesks && !isHoliday && (!isClosedWeekday || isForceOpen)
      ? resolveTemplatePendingDateBlockReason(activeTemplatePendingDesks, weeks, dateKey, '休日設定')
      : null
    if (templatePendingHolidayBlock) {
      setStatusMessage(templatePendingHolidayBlock)
      return
    }

    if (isForceOpen) {
      commitWeeks(
        cloneWeeks(weeks),
        weekIndex,
        selectedCellId,
        selectedDeskIndex,
        classroomSettings.holidayDates,
        classroomSettings.forceOpenDates.filter((value) => value !== dateKey),
      )
      setSelectedHolidayDate(dateKey)
      setStudentMenu(null)
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      setStatusMessage(`${dateKey} を定休日に戻しました。休校表示に戻しました。`)
      return
    }

    if (isHoliday) {
      const nextForceOpenDates = isClosedWeekday
        ? [...classroomSettings.forceOpenDates.filter((value) => value !== dateKey), dateKey].sort()
        : classroomSettings.forceOpenDates.filter((value) => value !== dateKey)

      // 休日解除は休日設定の逆操作(オーナー確定 2026-09-20・INV-06 / spec-makeup-stock §B-2-2c):
      // 「休)」= holiday 記録の生徒を元の席へ戻し、設定時に返した在庫を控えどおり巻き戻し、
      // 既に別日へ組んでいた振替/講習コマは消す。フラグ OFF / 記録が無い日は従来どおり(復元は起きない)。
      const restoration = transferSourceRestDisplayEnabled
        ? computeHolidayReleaseRestoration({
          weeks,
          dateKey,
          ledgers: {
            manualLectureStockCounts,
            manualLectureStockOrigins,
            manualMakeupAdjustments,
            fallbackLectureStockStudents,
            fallbackMakeupStudents,
          },
          managedStudentByAnyName,
          resolveDisplayName: resolveBoardStudentDisplayName,
          resolveStockId: resolveBoardStudentStockId,
          // 決定記録 48（2026-10-25・templateDiffApply の教室だけ）: 戻す席に別の生徒が居れば、その机の下段（保留・緑）へ戻す。
          templatePendingDesks: templateDiffApplyEnabled ? templatePendingDesks : null,
          templateOriginRules: templateDiffApplyEnabled,
        })
        : null
      if (restoration && (restoration.restoredStudentNames.length > 0 || restoration.pendingRestoredStudentNames.length > 0 || restoration.skipped.length > 0)) {
        // 2 行（オーナー指示 2026-10-25）。
        const removedLabel = Array.from(new Set(restoration.removedMakeups.map((removed) => `${removed.dateKey} ${removed.slotNumber}限`))).join('、')
        const confirmText = `${dateKey} の休日設定を解除します${joinResultNotes([
          `元の席へ ${restoration.restoredStudentNames.length}人`,
          restoration.displacedOccupantNames.length > 0 ? `席に居た手入力の生徒を下の行に残して戻す ${restoration.displacedOccupantNames.length}人: ${restoration.displacedOccupantNames.join('・')}` : '',
          restoration.pendingRestoredStudentNames.length > 0 ? `席に別の生徒が居るため保留(下段)に戻す ${restoration.pendingRestoredStudentNames.length}人: ${restoration.pendingRestoredStudentNames.join('・')}` : '',
          restoration.removedMakeups.length > 0 ? `別日のコマ ${removedLabel} を削除` : '',
          restoration.skipped.length > 0 ? `戻せない ${restoration.skipped.length}人: ${summarizeHolidayReleaseSkips(restoration.skipped)}` : '',
        ])}。\nよろしいですか？`
        if (!window.confirm(confirmText)) {
          setStatusMessage('休日設定の解除をキャンセルしました。')
          return
        }
      }
      const restoredOccurrenceKeys = new Set(restoration?.restoredOccurrenceKeys ?? [])

      // Suppress managed regular lessons so they don't get re-placed by the overlay.
      // The manual makeup adjustments added when the holiday was set still apply,
      // and restoring the lessons would double-count.
      // ★席へ戻した通常授業は抑止しない(＝既にある抑止も外す)。抑止したままだと再マージで
      //   「テンプレに無い managed lesson」として戻した授業が落ち、解除直後の表示から消える。
      const nextSuppressedRegularLessonOccurrences = resolveHolidayReleaseSuppressedOccurrences({
        dateKey, regularLessons, students, teachers, suppressedRegularLessonOccurrences, restoredOccurrenceKeys,
      })

      commitWeeks(
        restoration?.nextWeeks ?? cloneWeeks(weeks),
        weekIndex,
        selectedCellId,
        selectedDeskIndex,
        classroomSettings.holidayDates.filter((value) => value !== dateKey),
        nextForceOpenDates,
        restoration?.ledgers.manualMakeupAdjustments,
        suppressedMakeupOrigins,
        restoration?.ledgers.fallbackMakeupStudents,
        restoration?.ledgers.manualLectureStockCounts,
        restoration?.ledgers.manualLectureStockOrigins,
        restoration?.ledgers.fallbackLectureStockStudents,
        nextSuppressedRegularLessonOccurrences,
        undefined,
        undefined,
        // 決定記録 48: 下段へ戻した分を保留マップへ（同じ 1 操作で確定・Undo 1 段で戻る・INV-03）。
        restoration?.nextTemplatePendingDesks ?? templatePendingDesks,
      )
      setSelectedHolidayDate(dateKey)
      setStudentMenu(null)
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      recordOperationEvent('holiday-toggle', {
        action: isClosedWeekday ? 'release-closed-weekday' : 'release-holiday',
        dateKey,
        restoredCount: restoration?.restoredStudentNames.length ?? 0,
        pendingRestoredCount: restoration?.pendingRestoredStudentNames.length ?? 0,
        displacedCount: restoration?.displacedOccupantNames.length ?? 0,
        removedMakeupCount: restoration?.removedMakeups.length ?? 0,
        skippedCount: restoration?.skipped.length ?? 0,
      })
      setStatusMessage(buildHolidayReleaseResultMessage({
        dateKey,
        isClosedWeekday,
        restoredCount: restoration?.restoredStudentNames.length ?? 0,
        pendingRestoredCount: restoration?.pendingRestoredStudentNames.length ?? 0,
        displacedCount: restoration?.displacedOccupantNames.length ?? 0,
        removedMakeupCount: restoration?.removedMakeups.length ?? 0,
        skippedCount: restoration?.skipped.length ?? 0,
        skippedSummary: restoration && restoration.skipped.length > 0 ? summarizeHolidayReleaseSkips(restoration.skipped) : '',
      }))
      return
    }

    if (isClosedWeekday) {
      commitWeeks(
        cloneWeeks(weeks),
        weekIndex,
        selectedCellId,
        selectedDeskIndex,
        classroomSettings.holidayDates,
        [...classroomSettings.forceOpenDates, dateKey].sort(),
      )
      setSelectedHolidayDate(dateKey)
      setStudentMenu(null)
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      setStatusMessage(`${dateKey} の定休日を解除しました。営業日にしました。`)
      return
    }

    const confirmed = window.confirm(`${dateKey} を休日にします（授業はすべてストックへ）。よろしいですか？`)
    if (!confirmed) {
      setStatusMessage('休日設定をキャンセルしました。')
      return
    }

    const nextWeeks = cloneWeeks(weeks)
    let ledgers: HolidayStockLedgers = {
      manualLectureStockCounts: { ...manualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(manualLectureStockOrigins),
      manualMakeupAdjustments: cloneOriginMap(manualMakeupAdjustments),
      fallbackLectureStockStudents: { ...fallbackLectureStockStudents },
      fallbackMakeupStudents: { ...fallbackMakeupStudents },
    }
    let movedStudentCount = 0
    let nextSuppressedMakeupOrigins = suppressedMakeupOrigins

    for (const week of nextWeeks) {
      for (const cell of week) {
        if (cell.dateKey !== dateKey) continue
        // INV-06（2026-11-07）: 科目だけ編集したテンプレの授業（席・記録）のテンプレの科目の自動発生を、返却と重ねない（机の中身を記録へ変える前に読む）。
        nextSuppressedMakeupOrigins = collectHolidayTemplateSubjectSuppressions({ cell, suppressedMakeupOrigins: nextSuppressedMakeupOrigins, resolveStockId: resolveBoardStudentStockId })

        for (const desk of cell.desks) {
          // 1机分の在庫戻しは reconcileHolidayDeskStockReturns へ集約。studentSlots(未出欠の配置)は必ず戻し、
          // statusSlots(出欠済み)は status 認識で戻す(attended/absent-no-makeup=未会計なので戻す・absent/moved=会計済みで触らない)。
          const result = reconcileHolidayDeskStockReturns({
            desk,
            cellDateKey: cell.dateKey,
            cellSlotNumber: cell.slotNumber,
            ledgers,
            managedStudentByAnyName,
            resolveDisplayName: resolveBoardStudentDisplayName,
            resolveStockId: resolveBoardStudentStockId,
            ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
            // 2026-10-07 オーナー確定(Issue #73・INV-06・spec-makeup-stock §B-2-2b/§B-3/§B-4): 休日設定では手動追加の
            // 通常・増コマ・振替も未消化振替へ、手動追加の講習も未消化講習へ返す(「休み」と同じ扱い)。
            // ★全コマ削除(handleClearStudentsOnDate → disposeDayDeskEntries)・丸ごと振替・テンプレ保留の採用には渡さない。
            includeManualAddedLessons: true,
            // Issue #86(INV-06): 在庫由来の振替の配置は台帳へ積まない(再浮上に任せる・控え none)。読み込み直してからの解除で振替元が消えないように。
            skipLedgerBackedMakeupPlacements: true,
          })
          ledgers = result.ledgers
          movedStudentCount += result.movedStudentCount
          // D5(2026-09-16): 机の中身の破棄は convertHolidayDeskEntriesToRecords へ集約する。
          // フラグ ON なら「在庫へ返し終えた記録」を表示専用(holiday)に変換して残し、
          // OFF なら従来どおり全消去する。★在庫会計はこの上の reconcile が唯一の担当(この関数は触らない)。
          // 2026-09-20: 返した内容の控え(stockReturnStamps)を記録へ焼き込む＝休日解除の巻き戻しの唯一の根拠。
          convertHolidayDeskEntriesToRecords({
            desk,
            cell,
            enabled: transferSourceRestDisplayEnabled,
            stockReturns: result.stockReturnStamps,
          })
        }
      }
    }

    commitWeeks(
      nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      [...classroomSettings.holidayDates, dateKey].sort(),
      classroomSettings.forceOpenDates.filter((value) => value !== dateKey),
      ledgers.manualMakeupAdjustments,
      nextSuppressedMakeupOrigins,
      ledgers.fallbackMakeupStudents,
      ledgers.manualLectureStockCounts,
      ledgers.manualLectureStockOrigins,
      ledgers.fallbackLectureStockStudents,
    )
    recordOperationEvent('holiday-toggle', { action: 'set-holiday', dateKey, movedStudentCount })
    setSelectedHolidayDate(dateKey)
    setSelectedStudentId(null)
    setStatusMessage(`${dateKey} を休日に設定しました。${movedStudentCount > 0 ? `${movedStudentCount}件の授業をストックへ移しました。` : '移行対象の授業はありませんでした。'}`)
  }

  const handleDayHeaderClick = (dateKey: string, x: number, y: number) => {
    // 丸ごと振替の選択モード中は、日付ヘッダークリック=振替先の指定として扱う
    // (休日ヘッダーの即時トグルも抑止し、誤って休日設定が走らないようにする)。
    if (wholeDayTransferSourceDate) {
      handleWholeDayTransferTargetClick(dateKey)
      return
    }

    const isHoliday = classroomSettings.holidayDates.includes(dateKey)
    const isForceOpen = classroomSettings.forceOpenDates.includes(dateKey)
    const isClosedWeekday = classroomSettings.closedWeekdays.includes(parseDateKey(dateKey).getDay())

    if (isHoliday || isForceOpen || isClosedWeekday) {
      handleToggleHolidayDate(dateKey)
      setDayHeaderMenu(null)
      return
    }

    setDayHeaderMenu({ dateKey, x, y })
  }

  // 丸ごと振替: メニューで振替元を決めたあと、振替先ヘッダーのクリックで実行する(Issue #40)。
  // ブロック(同日/非営業日/出欠記録あり)はモード維持で選び直し可。confirm キャンセルはモード解除。
  const handleWholeDayTransferTargetClick = (targetDateKey: string) => {
    const sourceDateKey = wholeDayTransferSourceDate
    if (!sourceDateKey) return

    // spec-template-behavior Q31（第 1 段 (B)・フラグ ON の教室だけ）: 振替元・振替先のどちらかに保留（2 行）があれば止める。
    const templatePendingTransferBlock = activeTemplatePendingDesks
      ? (resolveTemplatePendingDateBlockReason(activeTemplatePendingDesks, weeks, sourceDateKey, '丸ごと振替')
        ?? resolveTemplatePendingDateBlockReason(activeTemplatePendingDesks, weeks, targetDateKey, '丸ごと振替'))
      : null
    if (templatePendingTransferBlock) {
      notifyWholeDayTransferBlocked(templatePendingTransferBlock)
      return
    }

    if (targetDateKey === sourceDateKey) {
      notifyWholeDayTransferBlocked('同じ日へは振替できません。別の日付ヘッダーをクリックしてください。')
      return
    }

    const isHoliday = classroomSettings.holidayDates.includes(targetDateKey)
    const isForceOpen = classroomSettings.forceOpenDates.includes(targetDateKey)
    const isClosedWeekday = classroomSettings.closedWeekdays.includes(parseDateKey(targetDateKey).getDay())
    if (isHoliday || (isClosedWeekday && !isForceOpen)) {
      notifyWholeDayTransferBlocked(`振替先 ${targetDateKey} は休日です。先に営業日にしてから実行してください。`)
      return
    }

    // 段 4（docs/spec-template-conflict-v2.md §3・機能フラグ templateDiffApply の教室だけ）: 同じ曜日の日へ「D → D'」の組を作る付け替え。
    // 本番 3 校（フラグ OFF）は下の computeWholeDayTransfer のまま一切変えない。
    if (templateDiffApplyEnabled) {
      handleWholeDayTransferPairTarget(sourceDateKey, targetDateKey)
      return
    }

    const result = computeWholeDayTransfer({
      weeks,
      sourceDateKey,
      targetDateKey,
      manualMakeupAdjustments,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackMakeupStudents,
      fallbackLectureStockStudents,
      suppressedRegularLessonOccurrences,
      suppressedMakeupOrigins,
      scheduleCountAdjustments,
      students,
      teachers,
      regularLessons,
      managedStudentByAnyName,
      resolveDisplayName: resolveBoardStudentDisplayName,
      resolveStockId: resolveBoardStudentStockId,
      ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
      // D4: 振替元の通常授業に「休) → 先」の移動元記録を残す(機能フラグ有効時のみ)。
      leaveSourceRestMarkers: transferSourceRestDisplayEnabled,
      // 決定記録 48（2026-10-25・templateDiffApply の教室だけ）: 振替先の体験・増コマ・手動追加を消さず、空き席へずらすか同じ机番号の下段（保留）に残す。
      templatePendingDesks: templateDiffApplyEnabled ? templatePendingDesks : null,
      templateOriginRules: templateDiffApplyEnabled,
    })
    if (result.status === 'blocked') {
      notifyWholeDayTransferBlocked(result.message)
      return
    }

    const confirmed = window.confirm(buildWholeDayTransferConfirmMessage(sourceDateKey, targetDateKey, result.summary))
    if (!confirmed) {
      setWholeDayTransferSourceDate(null)
      setStatusMessage('丸ごと振替をキャンセルしました。')
      return
    }

    commitWeeks(
      result.nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      undefined,
      undefined,
      result.nextManualMakeupAdjustments,
      result.nextSuppressedMakeupOrigins,
      result.nextFallbackMakeupStudents,
      result.nextManualLectureStockCounts,
      result.nextManualLectureStockOrigins,
      result.nextFallbackLectureStockStudents,
      result.nextSuppressedRegularLessonOccurrences,
      result.nextScheduleCountAdjustments,
      undefined,
      // 決定記録 48: 下段に残した押し出しの授業を保留マップへ（同じ 1 操作で確定・Undo 1 段で戻る・INV-03）。
      result.nextTemplatePendingDesks ?? templatePendingDesks,
    )
    setSelectedHolidayDate(targetDateKey)
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    const returnedCount = result.summary.returnedLectureCount + result.summary.returnedMakeupCount
    const pendingCount = result.summary.displaced?.pendingCount ?? 0
    recordOperationEvent('whole-day-transfer', {
      sourceDateKey,
      targetDateKey,
      movedStudentCount: result.summary.movedStudentCount,
      movedTeacherCount: result.summary.movedTeacherCount,
      returnedCount,
      ...(result.summary.displaced ? { displacedKeptCount: result.summary.displaced.keptCount, displacedShiftedCount: result.summary.displaced.shiftedCount, displacedPendingCount: pendingCount, ...(result.summary.displaced.memoCount ? { displacedMemoCount: result.summary.displaced.memoCount } : {}) } : {}),
    })
    setStatusMessage(buildWholeDayTransferResultMessage({
      sourceDateKey,
      targetDateKey,
      movedStudentCount: result.summary.movedStudentCount,
      movedTeacherCount: result.summary.movedTeacherCount,
      returnedCount,
      pendingCount,
      keptMemoCount: result.summary.displaced?.memoCount ?? 0,
    }))
  }

  // 段 4: 付け替えの組を作る（同じ曜日だけ・在庫中立・同じ 1 操作で確定＝Undo 1 段で戻る）。
  const handleWholeDayTransferPairTarget = (sourceDateKey: string, targetDateKey: string) => {
    const result = computeWholeDayTransferPair({
      weeks, sourceDateKey, targetDateKey, classroomSettings, teachers, students, regularLessons,
      suppressedRegularLessonOccurrences, templatePendingDesks,
    })
    if (result.status === 'blocked') {
      notifyWholeDayTransferBlocked(result.message)
      return
    }
    const confirmed = window.confirm(buildWholeDayTransferPairConfirmMessage(sourceDateKey, targetDateKey, result.summary))
    if (!confirmed) {
      setWholeDayTransferSourceDate(null)
      setStatusMessage('丸ごと振替をキャンセルしました。')
      return
    }
    commitWeeks(
      result.nextWeeks, weekIndex, selectedCellId, selectedDeskIndex, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined,
      result.nextSuppressedRegularLessonOccurrences, undefined, undefined, result.nextTemplatePendingDesks,
    )
    setWholeDayTransferSourceDate(null)
    setSelectedHolidayDate(targetDateKey)
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    recordOperationEvent('whole-day-transfer', { sourceDateKey, targetDateKey, pair: true, movedStudentCount: result.summary.expandedStudentCount + result.summary.movedManualCount, pendingCount: result.summary.pendingCount })
    setStatusMessage(`${sourceDateKey} の授業を ${targetDateKey} へ丸ごと振替しました（テンプレ ${result.summary.expandedStudentCount}件${result.summary.movedManualCount > 0 ? `・手入力 ${result.summary.movedManualCount}件` : ''}）。保存すると確定します。`)
  }

  // 段 4: 付け替えの組を消す（D' に出欠記録があれば止める・D' の手入力は残す）。
  const handleReleaseWholeDayTransferPair = (dateKey: string) => {
    const pair = findWholeDayTransferPairForDate(suppressedRegularLessonOccurrences, dateKey)
    if (!pair) return
    const result = computeWholeDayTransferPairRelease({
      weeks, dateKey, classroomSettings, teachers, students, regularLessons, suppressedRegularLessonOccurrences, templatePendingDesks,
    })
    if (result.status === 'blocked') {
      notifyWholeDayTransferBlocked(result.message)
      return
    }
    if (!window.confirm(buildWholeDayTransferPairReleaseConfirmMessage(pair))) {
      setStatusMessage('丸ごと振替の解除をキャンセルしました。')
      return
    }
    commitWeeks(
      result.nextWeeks, weekIndex, selectedCellId, selectedDeskIndex, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined,
      result.nextSuppressedRegularLessonOccurrences, undefined, undefined, result.nextTemplatePendingDesks,
    )
    recordOperationEvent('whole-day-transfer', { sourceDateKey: pair.sourceDateKey, targetDateKey: pair.targetDateKey, pairRelease: true })
    setStatusMessage(`丸ごと振替（${pair.sourceDateKey} → ${pair.targetDateKey}）を解除しました。保存すると確定します。`)
  }

  const handleClearStudentsOnDate = (dateKey: string) => {
    // spec-template-behavior Q31（第 1 段 (B)・フラグ ON の教室だけ）: 保留（2 行）がある日は確認の前に止める。
    const templatePendingClearBlock = activeTemplatePendingDesks
      ? resolveTemplatePendingDateBlockReason(activeTemplatePendingDesks, weeks, dateKey, '生徒を空にする')
      : null
    if (templatePendingClearBlock) {
      setDayHeaderMenu(null)
      setStatusMessage(templatePendingClearBlock)
      return
    }
    // INV-06（2026-08-02 オーナー確定）: 在庫から出したコマ（振替・ストック由来の講習）は**未消化へ返す**。
    // 通常授業・体験・増コマ・手動追加コマは従来どおり返さず、日程表の希望回数を1減らす。
    // 「返す＝別日にやる（回数はそのまま）／返さない＝もうやらない（回数−1）」の組み合わせを崩さないこと。
    const confirmed = window.confirm(`${dateKey} の全コマの生徒を削除します（講師は残す・振替/講習は未消化へ・通常/体験/増コマは回数 −1）。\nよろしいですか？`)
    if (!confirmed) {
      setDayHeaderMenu(null)
      setStatusMessage('生徒削除をキャンセルしました。')
      return
    }

    // 本体は純関数 computeClearStudentsOnDate（2026-11-07 に挙動不変で切り出し・丸ごと振替の付け替えの日の扱いもそこ）。
    const {
      nextWeeks,
      ledgers: clearLedgers,
      nextScheduleCountAdjustments,
      nextSuppressedMakeupOrigins,
      nextSuppressedRegularLessonOccurrences,
      clearedCount,
      returnedCount,
    } = computeClearStudentsOnDate({
      weeks,
      dateKey,
      ledgers: { manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, fallbackLectureStockStudents, fallbackMakeupStudents },
      scheduleCountAdjustments,
      suppressedMakeupOrigins,
      suppressedRegularLessonOccurrences,
      students,
      regularLessons,
      managedStudentByAnyName,
      resolveDisplayName: resolveBoardStudentDisplayName,
      resolveStockId: resolveBoardStudentStockId,
      ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
      templateOriginRules: templateDiffApplyEnabled,
    })

    commitWeeks(
      nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      undefined,
      undefined,
      clearLedgers.manualMakeupAdjustments,
      nextSuppressedMakeupOrigins,
      clearLedgers.fallbackMakeupStudents,
      clearLedgers.manualLectureStockCounts,
      clearLedgers.manualLectureStockOrigins,
      clearLedgers.fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
      nextScheduleCountAdjustments,
    )
    setDayHeaderMenu(null)
    setSelectedHolidayDate(dateKey)
    setStudentMenu(null)
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    recordOperationEvent('clear-day-students', { dateKey, clearedCount, returnedCount })
    setStatusMessage(`${dateKey} の生徒を削除しました。${clearedCount > 0 ? `${clearedCount}件の生徒を削除しました。${returnedCount > 0 ? `うち${returnedCount}件を未消化ストックへ戻しました。` : ''}` : '対象の生徒はいませんでした。'}`)
  }

  // 「後から出席可能に変更」確認(2026-07-18): 着地コマが実効不可なら確認ダイアログを出す。
  // 戻り値: null=キャンセル(配置を中止) / []=変換不要 / targets=承認済み(commit 後に onApplyReopenedSlots へ渡す)。
  const confirmReopenForPlacements = (placements: ReopenPlacementCheck[]): ReopenTargetWithLabel[] | null => {
    const targets = collectReopenTargetsForPlacements({ placements, studentUnavailableSlotsById })
    if (targets.length === 0) return []
    if (!window.confirm(buildReopenConfirmMessage(targets))) return null
    return targets
  }

  const handlePlaceMakeupFromStock = (cellId: string, deskIndex: number, studentIndex: number) => {
    if (!selectedMakeupStockEntry) return
    const placementEntry = selectedMakeupStockRawKey
      ? rawMakeupStockEntries.find((raw) => raw.key === selectedMakeupStockRawKey) ?? selectedMakeupStockEntry.nextPlacementEntry
      : selectedMakeupStockEntry.nextPlacementEntry
    if (!placementEntry) {
      setStatusMessage('この生徒は配置できる振替残数がありません。')
      return
    }
    if (selectedMakeupStockEntry.balance <= 0) {
      setStatusMessage('この生徒は振替残数がありません。新しい通常残が発生するまで待ってください。')
      return
    }

    // 席（セル・机）が無ければ何も言わずに戻る（元の挙動・休日の判定より先）。
    const existingTargetDesk = weeks[weekIndex]?.find((cell) => cell.id === cellId)?.desks[deskIndex]
    if (!existingTargetDesk) return

    // INV-02 / INV-06（オーナー指示 2026-10-27・tp-63）: 休日（休校）のコマには置かない。判定は開校ルール適用後の cells。
    const closedDayPlacementBlock = resolveClosedDayStudentPlacementBlock(cells.find((cell) => cell.id === cellId))
    if (closedDayPlacementBlock) {
      setStatusMessage(closedDayPlacementBlock)
      return
    }

    // 席の検査（埋まっている・メモ・同じコマに同じ生徒）と振替の生徒・授業の組み立ては純関数 computeMakeupStockPlacement
    // （2026-11-07 に挙動不変で抽出・確認リストの「準備する」と共有）。ユーザーが一覧で選んだ振替元日付を割り当てる(最古へ巻き戻さない)。
    const placement = computeMakeupStockPlacement({
      weeks,
      weekIndex,
      cellId,
      deskIndex,
      studentIndex,
      stockStudentKey: selectedMakeupStockEntry.studentId,
      stockDisplayName: selectedMakeupStockEntry.displayName,
      placementEntry,
      selectedOriginToken: selectedMakeupStockOriginDate,
      students,
      createStudentId,
      managedStudentByAnyName,
      resolveDisplayName: resolveBoardStudentDisplayName,
    })
    if (placement.status === 'missing') return
    if (placement.status === 'blocked') {
      setStatusMessage(placement.message)
      return
    }
    const { targetCell, targetDesk, nextStudent, resolvedOriginDate } = placement

    // 「後から出席可能に変更」(2026-07-18): 出席不可提出コマへの振替配置は確認ダイアログ承認で黄色化する。
    const reopenTargets = confirmReopenForPlacements([{
      managedStudentId: placementEntry.studentId ?? selectedMakeupStockEntry.studentId,
      displayName: selectedMakeupStockEntry.displayName,
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
    }])
    if (!reopenTargets) {
      setStatusMessage('出席不可コマへの配置を取りやめました。')
      return
    }

    console.log('[振替ストック配置]', {
      placedStudent: { name: nextStudent.name, managedStudentId: nextStudent.managedStudentId, subject: nextStudent.subject, lessonType: nextStudent.lessonType, makeupSourceDate: nextStudent.makeupSourceDate },
      stockEntry: { key: selectedMakeupStockEntry.key, balance: selectedMakeupStockEntry.balance, studentId: selectedMakeupStockEntry.studentId },
      placementEntry: { key: placementEntry.key, studentId: placementEntry.studentId, nextOriginDate: placementEntry.nextOriginDate },
      selectedOriginDate: selectedMakeupStockOriginDate,
      resolvedOriginDate,
      targetDate: targetCell.dateKey,
    })
    commitWeeks(placement.nextWeeks, weekIndex, cellId, deskIndex)
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    // 配置完了後: 残数にかかわらず生徒選択モーダルは閉じる。
    setStockPanelsRestoreState(null)
    setIsMakeupStockOpen(false)
    setSelectedMakeupStockRawKey(null)
    setSelectedMakeupStockOriginDate(null)
    setSelectedMakeupStockKey(null)
    setStatusMessage(`${selectedMakeupStockEntry.displayName} の振替を ${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, deskIndex)} に追加しました。`)
  }

  const handlePlaceLectureFromStock = (cellId: string, deskIndex: number, studentIndex: number) => {
    if (!selectedLectureStockEntry) return
    if (selectedLectureStockEntry.requestedCount <= 0) {
      setStatusMessage('この未消化講習は残数がありません。')
      return
    }
    const placementEntry = resolveLecturePlacementItem(selectedLectureStockEntry)
    if (!placementEntry) {
      setStatusMessage('この未消化講習は配置できる科目残数がありません。')
      return
    }

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === cellId)
    const targetDesk = targetCell?.desks[deskIndex]
    if (!targetCell || !targetDesk) return

    // INV-02 / INV-06（オーナー指示 2026-10-27・tp-63）: 休日（休校）のコマには置かない。判定は開校ルール適用後の cells。
    const closedDayPlacementBlock = resolveClosedDayStudentPlacementBlock(cells.find((cell) => cell.id === cellId))
    if (closedDayPlacementBlock) {
      setStatusMessage(closedDayPlacementBlock)
      return
    }

    if (targetDesk.lesson?.studentSlots[studentIndex]) {
      setStatusMessage('クリックした移動先は埋まっています。空欄の生徒マスを選んでください。')
      return
    }
    if (hasMemoInStudentSlot(targetDesk, studentIndex)) {
      setStatusMessage('クリックした移動先にはメモがあります。メモを削除してから配置してください。')
      return
    }

    const comparableStudentKey = selectedLectureStockEntry.studentId ?? `name:${selectedLectureStockEntry.displayName}`
    const duplicateStudent = findDuplicateStudentInCell(targetCell, comparableStudentKey)
    if (duplicateStudent) {
      setStatusMessage(`同コマにすでに${resolveBoardStudentDisplayName(duplicateStudent.name)}が組まれているため配置できません。`)
      return
    }

    // 「後から出席可能に変更」(2026-07-18): 出席不可提出コマへの講習配置は確認ダイアログ承認で黄色化する。
    const reopenTargets = confirmReopenForPlacements([{
      managedStudentId: selectedLectureStockEntry.studentId,
      displayName: selectedLectureStockEntry.displayName,
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
    }])
    if (!reopenTargets) {
      setStatusMessage('出席不可コマへの配置を取りやめました。')
      return
    }

    const managedStudent = selectedLectureStockEntry.studentId ? students.find((student) => student.id === selectedLectureStockEntry.studentId) : null
    const studentName = managedStudent ? getStudentDisplayName(managedStudent) : selectedLectureStockEntry.displayName
    const studentGrade = managedStudent?.birthDate ? resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey)) : '中1'
    const nextStudent: StudentEntry = {
      id: createStudentId(cellId, deskIndex, studentIndex),
      name: studentName,
      managedStudentId: managedStudent?.id,
      grade: studentGrade,
      birthDate: managedStudent?.birthDate,
      makeupSourceDate: placementEntry.originDateKey,
      makeupSourceLabel: placementEntry.originDateKey && placementEntry.originSlotNumber
        ? formatStockOriginLabel(placementEntry.originDateKey, placementEntry.originSlotNumber)
        : undefined,
      subject: placementEntry.subject,
      lessonType: 'special',
      teacherType: 'normal',
      noteSuffix: resolveSessionLectureNoteSuffix(specialSessions, placementEntry.sessionId, selectedLectureStockEntry.studentId ?? undefined, placementEntry.subject),
      specialSessionId: placementEntry.sessionId,
      specialStockSource: placementEntry.source,
    }

    if (!targetDesk.lesson) {
      targetDesk.lesson = {
        id: `${cellId}_desk_${deskIndex + 1}_special`,
        studentSlots: [null, null],
      }
    }

    targetDesk.lesson.studentSlots[studentIndex] = nextStudent
    const lectureStockStudentKey = selectedLectureStockEntry.studentId ?? `name:${selectedLectureStockEntry.displayName}`
    const lectureStockKey = buildLectureStockKey(lectureStockStudentKey, placementEntry.subject, placementEntry.sessionId)
    const nextManualLectureStockCounts = appendLectureStockCount(manualLectureStockCounts, lectureStockKey, -1)
    const nextManualLectureStockOrigins = placementEntry.sessionId
      ? consumeManualLectureStockOrigin(manualLectureStockOrigins, lectureStockKey, {
          sessionId: placementEntry.sessionId,
          originDateKey: placementEntry.originDateKey,
          originSlotNumber: placementEntry.originSlotNumber,
        })
      : consumeManualLectureStockOrigin(manualLectureStockOrigins, lectureStockKey)
    commitWeeks(
      nextWeeks,
      weekIndex,
      cellId,
      deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      fallbackLectureStockStudents,
    )
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    // 配置完了後: 残数にかかわらず生徒選択モーダルは閉じる。
    setStockPanelsRestoreState(null)
    setIsLectureStockOpen(false)
    setSelectedLectureStockKey(null)
    setSelectedLectureStockItemKey(null)
    setStatusMessage(`${selectedLectureStockEntry.displayName} の講習 ${placementEntry.subject} を ${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, deskIndex)} に追加しました。`)
  }

  const handleAutoAssignLectureStockEntry = (entry: GroupedLectureStockEntry, options: { includeMakeup?: boolean; extendToOtherSessions?: boolean } = {}) => {
    if (entry.requestedCount <= 0) {
      setStatusMessage(`${entry.displayName} の未消化講習は残数がありません。`)
      return
    }
    if (!entry.studentId) {
      setStatusMessage(`${entry.displayName} は基本データの生徒と結び付いていないため、自動割振できません。`)
      return
    }

    const managedStudent = students.find((student) => student.id === entry.studentId)
    if (!managedStudent) {
      setStatusMessage(`${entry.displayName} の生徒情報が見つからないため、自動割振できません。`)
      return
    }

    const pendingItems = buildLecturePendingItems(entry)
    if (pendingItems.length === 0) {
      setStatusMessage(`${entry.displayName} の未消化講習に割振対象がありません。`)
      return
    }

    let nextWeeks = cloneWeeks(normalizedWeeks)
    let weekIndexOffset = 0
    // 「ほかの講習期間にも割り振る」(2026-12-04)のときだけ、その生徒が出席不可日だけを出したほかの講習の期間も候補にする。
    // コマは元の講習の分(specialSessionId・台帳のキーはそのまま)。チェック OFF なら空で今と同じ。
    const crossSessionRanges = options.extendToOtherSessions
      ? resolveCrossSessionAssignableSessions({ specialSessions, sessionId: entry.sessionId, studentId: entry.studentId })
        .map((session) => ({ startDate: session.startDate, endDate: session.endDate }))
      : []
    const sessionItems = pendingItems.filter((item) => item.startDate && item.endDate)
    if (sessionItems.length > 0) {
      const coveredWeeks = ensureWeeksCoverDateRange({
        weeks: nextWeeks,
        startDate: [...sessionItems.map((item) => item.startDate!), ...crossSessionRanges.map((range) => range.startDate)].reduce((currentMin, value) => (value < currentMin ? value : currentMin)),
        endDate: [...sessionItems.map((item) => item.endDate!), ...crossSessionRanges.map((range) => range.endDate)].reduce((currentMax, value) => (value > currentMax ? value : currentMax)),
        classroomSettings,
        teachers,
        students,
        regularLessons,
      })
      nextWeeks = applyClassroomAvailability(coveredWeeks.weeks, classroomSettings)
      weekIndexOffset = coveredWeeks.weekIndexOffset
    }

    let nextManualLectureStockCounts = manualLectureStockCounts
    let nextManualLectureStockOrigins = manualLectureStockOrigins
    const remainingItems = [...pendingItems]
    const placedItems: Array<{ dateLabel: string; slotLabel: string; deskLabel: string }> = []
    const placementCandidates: LectureAutoAssignCandidate[] = []
    const studentKey = entry.studentId

    while (remainingItems.length > 0) {
      const candidateSearch = findBestLectureAutoAssignCandidate({
        sourceWeeks: nextWeeks,
        pendingItems: remainingItems,
        managedStudent,
        studentKey,
        extraRanges: crossSessionRanges,
      })
      const candidate = candidateSearch.bestCandidate
      if (!candidate) break

      const targetCell = nextWeeks[candidate.weekIndex]?.find((cell) => cell.id === candidate.cell.id)
      const targetDesk = targetCell?.desks[candidate.deskIndex]
      if (!targetCell || !targetDesk) break

      const studentGrade = resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey))
      const nextStudent: StudentEntry = {
        id: createStudentId(targetCell.id, candidate.deskIndex, candidate.studentIndex),
        name: getStudentDisplayName(managedStudent),
        managedStudentId: managedStudent.id,
        grade: studentGrade,
        birthDate: managedStudent.birthDate,
        makeupSourceDate: candidate.matchedItem.originDateKey,
        makeupSourceLabel: candidate.matchedItem.originDateKey && candidate.matchedItem.originSlotNumber
          ? formatStockOriginLabel(candidate.matchedItem.originDateKey, candidate.matchedItem.originSlotNumber)
          : undefined,
        subject: candidate.matchedItem.subject,
        lessonType: 'special',
        teacherType: 'normal',
        noteSuffix: resolveSessionLectureNoteSuffix(specialSessions, candidate.matchedItem.sessionId, managedStudent.id, candidate.matchedItem.subject),
        specialSessionId: candidate.matchedItem.sessionId,
        specialStockSource: candidate.matchedItem.source,
      }

      if (!targetDesk.lesson) {
        targetDesk.lesson = {
          id: `${targetCell.id}_desk_${candidate.deskIndex + 1}_special`,
          studentSlots: [null, null],
        }
      }

      targetDesk.lesson.studentSlots[candidate.studentIndex] = nextStudent
      const lectureStockKey = buildLectureStockKey(studentKey, candidate.matchedItem.subject, candidate.matchedItem.sessionId)
      nextManualLectureStockCounts = appendLectureStockCount(nextManualLectureStockCounts, lectureStockKey, -1)
      nextManualLectureStockOrigins = candidate.matchedItem.sessionId
        ? consumeManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey, {
            sessionId: candidate.matchedItem.sessionId,
            originDateKey: candidate.matchedItem.originDateKey,
            originSlotNumber: candidate.matchedItem.originSlotNumber,
          })
        : consumeManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey)
      const pendingIndex = remainingItems.indexOf(candidate.matchedItem)
      if (pendingIndex >= 0) remainingItems.splice(pendingIndex, 1)
      placementCandidates.push(candidate)
      placedItems.push({
        dateLabel: targetCell.dateLabel,
        slotLabel: targetCell.slotLabel,
        deskLabel: resolveDeskLabel(targetDesk, candidate.deskIndex),
      })
    }

    // 選択式: 講習を全て配置し終えた後で、同じ生徒の未消化振替を「振るい順」から同一 nextWeeks 上に割り振る。
    // 対象セルはトリガーした講習(session)の期間内のみ。割り振り切れない分はストックに残す(エラーにしない)。
    const makeupPlacedItems: Array<{ dateLabel: string; slotLabel: string; deskLabel: string }> = []
    const makeupPlacementCandidates: MakeupAutoAssignCandidate[] = []
    let remainingMakeupCount = 0
    if (options.includeMakeup && entry.studentId) {
      const makeupSession = entry.sessionId ? specialSessions.find((session) => session.id === entry.sessionId) ?? null : null
      const makeupGroup = makeupStockEntries.find((group) => group.studentId === entry.studentId) ?? null
      if (makeupSession && makeupGroup) {
        const rawMakeupEntries = rawMakeupStockEntries.filter(
          (raw) => getStockStudentKeyFromEntryKey(raw.key) === makeupGroup.stockStudentKey && raw.balance > 0,
        )
        const remainingMakeupItems = buildMakeupAutoAssignPendingItems(rawMakeupEntries)
        while (remainingMakeupItems.length > 0) {
          const makeupSearch = findBestMakeupAutoAssignCandidate({
            sourceWeeks: nextWeeks,
            pendingItems: remainingMakeupItems,
            managedStudent,
            studentKey,
            period: resolveStudentLecturePeriod(makeupSession, managedStudent),
          })
          const makeupCandidate = makeupSearch.bestCandidate
          if (!makeupCandidate) break

          const targetCell = nextWeeks[makeupCandidate.weekIndex]?.find((cell) => cell.id === makeupCandidate.cell.id)
          const targetDesk = targetCell?.desks[makeupCandidate.deskIndex]
          if (!targetCell || !targetDesk) break

          const studentGrade = resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey))
          // 手動配置(handlePlaceMakeupFromStock)と同じ normalizeLessonPlacement / origin・note 付与を踏襲する(回帰防止)。
          const nextStudent: StudentEntry = normalizeLessonPlacement({
            id: createStudentId(targetCell.id, makeupCandidate.deskIndex, makeupCandidate.studentIndex),
            name: getStudentDisplayName(managedStudent),
            managedStudentId: managedStudent.id,
            grade: studentGrade,
            birthDate: managedStudent.birthDate,
            makeupSourceDate: makeupCandidate.matchedItem.makeupSourceDate,
            makeupSourceLabel: makeupCandidate.matchedItem.makeupSourceLabel,
            subject: makeupCandidate.matchedItem.subject,
            lessonType: 'makeup',
            teacherType: 'normal',
          }, targetCell.dateKey)

          if (!targetDesk.lesson) {
            targetDesk.lesson = {
              id: `${targetCell.id}_desk_${makeupCandidate.deskIndex + 1}_${nextStudent.lessonType}`,
              note: nextStudent.lessonType === 'makeup' && makeupCandidate.matchedItem.makeupSourceLabel
                ? `元の通常授業: ${makeupCandidate.matchedItem.makeupSourceLabel}${makeupCandidate.matchedItem.makeupSourceReasonLabel ? `（${makeupCandidate.matchedItem.makeupSourceReasonLabel}）` : ''}`
                : undefined,
              studentSlots: [null, null],
            }
          }

          targetDesk.lesson.studentSlots[makeupCandidate.studentIndex] = nextStudent
          const matchedIndex = remainingMakeupItems.indexOf(makeupCandidate.matchedItem)
          if (matchedIndex >= 0) remainingMakeupItems.splice(matchedIndex, 1)
          makeupPlacementCandidates.push(makeupCandidate)
          makeupPlacedItems.push({
            dateLabel: targetCell.dateLabel,
            slotLabel: targetCell.slotLabel,
            deskLabel: resolveDeskLabel(targetDesk, makeupCandidate.deskIndex),
          })
        }
        remainingMakeupCount = remainingMakeupItems.length
      }
    }

    if (placedItems.length === 0 && makeupPlacedItems.length === 0) {
      setAutoAssignDebugReport({
        title: '講習自動割振結果',
        complianceLines: [],
        unassignedCount: remainingItems.length,
      })
      setStatusMessage(`${entry.displayName} は条件に合う空きコマが見つからず、自動割振できませんでした。`)
      return
    }

    commitWeeks(
      nextWeeks,
      weekIndex + weekIndexOffset,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      fallbackLectureStockStudents,
    )
    // 開いている日程表popupを能動的に1回だけ再同期する(回帰修正 2026-06-28)。
    // 通常編集ごとの自動再生成はメモリスパイク回避のため停止しており(scheduleSyncTrigger 依存)、
    // 日程表popupは「開いた時」「最新表示ボタン」でしか更新されない。しかし「最新表示」は
    // popup→opener への postMessage 往復に依存するため、講習自動割振後に popup タブへ移って
    // 最新表示を押しても割り振った講習が反映されないことがあった(往復の取りこぼし/競合)。
    // 自動割振は明示的かつ低頻度の操作なので、ここで board→popup 方向(board が popup ハンドルを直接保持)で
    // 1回だけ同期トリガを進め、往復に依存せず確実に盤面内容と揃える。popup 未表示時は同期effectが no-op。
    setScheduleSyncTrigger((prev) => prev + 1)
    // レポートは講習・振替の候補を合算(共通ラベルのみ集計され種別固有ラベルは applicable 未指定で無視される)。
    setAutoAssignDebugReport(buildAutoAssignDebugReport({
      entryLabel: entry.displayName,
      mode: 'lecture',
      placementCandidates: [...placementCandidates, ...makeupPlacementCandidates],
      remainingCount: remainingItems.length + remainingMakeupCount,
    }))
    // 配置モードには入れない(オーナー確定 2026-07-09): 割振りきれない残があっても selected*StockKey は
    // 常にクリアし、タップ配置(武装状態)にはしない。開くモーダルだけを残数種別で選ぶ。
    const postView = resolvePostLectureAutoAssignView({
      remainingLectureCount: remainingItems.length,
      remainingMakeupCount,
    })
    setSelectedLectureStockKey(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockItemKey(null)
    setIsLectureStockOpen(postView.openLectureStock)
    setIsMakeupStockOpen(postView.openMakeupStock)
    // 上の帯は 1 行（オーナー指示 2026-10-25「三行以上の長文を 1 行に」）。件数だけ・残りは「候補なしで残り n」。
    setStatusMessage(buildAutoAssignResultMessage({
      displayName: entry.displayName,
      includeMakeup: Boolean(options.includeMakeup),
      placedLecture: placedItems.length,
      placedMakeup: makeupPlacedItems.length,
      remainingLecture: remainingItems.length,
      remainingMakeup: remainingMakeupCount,
    }))
  }

  const handleDeleteLecturePendingItem = (entry: GroupedLectureStockEntry, item: LectureStockPendingItem) => {
    const sessionLabel = item.sessionLabel ? ` (${item.sessionLabel})` : ''
    if (!window.confirm(`${entry.displayName} の未消化講習 ${item.subject}${sessionLabel} を削除します。よろしいですか？`)) {
      setStatusMessage('未消化講習の削除をキャンセルしました。')
      return
    }
    const { nextManualLectureStockCounts, nextManualLectureStockOrigins } = removeLecturePendingItemFromStockState({
      manualLectureStockCounts,
      manualLectureStockOrigins,
      item,
    })

    commitWeeks(
      weeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      fallbackLectureStockStudents,
    )

    if (entry.requestedCount <= 1) {
      setStockActionModal(null)
    }

    recordOperationEvent('lecture-stock-delete', {
      studentName: entry.displayName,
      managedStudentId: entry.studentId ?? '',
      subject: item.subject,
      sessionId: entry.sessionId ?? '',
      sessionLabel: entry.sessionLabel ?? '',
    })
    setStatusMessage(`${entry.displayName} の未消化講習 ${item.subject}${sessionLabel} を削除しました。`)
  }

  const handleDeleteMakeupOriginItem = (entry: GroupedMakeupStockEntry, item: MakeupStockOriginItem) => {
    if (!window.confirm(`${entry.displayName} の未消化振替 ${item.subject} (${item.label}) を削除します。よろしいですか？`)) {
      setStatusMessage('未消化振替の削除をキャンセルしました。')
      return
    }
    // 2026-07-31 時限単位化: 同じ日の別コマを巻き込まないよう、時限まで指定して抑制する。
    const nextSuppressedMakeupOrigins = appendMakeupOrigin(suppressedMakeupOrigins, item.rawEntryKey, item.date, item.slotNumber)

    commitWeeks(
      weeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      nextSuppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
    )

    if (entry.balance <= 1) {
      setStockActionModal(null)
    }

    recordOperationEvent('makeup-stock-delete', {
      studentName: entry.displayName,
      managedStudentId: entry.studentId ?? '',
      subject: item.subject,
      originDate: item.date,
      originSlotNumber: item.slotNumber ?? 0,
      originLabel: item.label,
    })
    setStatusMessage(`${entry.displayName} の未消化振替 ${item.subject} (${item.label}) を削除しました。`)
  }

  const executeMoveStudent = (cellId: string, deskIndex: number, studentIndex: number, sourceStudentIdOverride?: string | null, sourceSeatOverride?: StudentMoveSourceSeat | null) => {
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    setStudentMenu(null)

    // 長押しD&D は確定時に「掴んでいる生徒ID」を明示で渡す。state(selectedStudentId)は更新が
    // 非同期のため、ドロップ時に旧クロージャ経由で null と判定され配置されない不具合があった。
    const movingStudentId = sourceStudentIdOverride ?? selectedStudentId
    // 移動元として選んだ席（同じ id の授業が 2 つあっても選んだ方を動かす・2026-11-07 INV-02 / INV-11）。D&D は掴んだ席を明示で渡す
    // （id と同じく state 更新が非同期のため）。id だけ明示で渡された（席の無い）呼び出しは席を使わない（古い選択の席を混ぜない）。
    const movingSourceSeat = sourceStudentIdOverride ? (sourceSeatOverride ?? null) : selectedStudentSeat
    if (!movingStudentId) {
      setStatusMessage('移動する生徒はメニューの「移動」から選択してください。')
      return
    }

    // INV-02 / INV-06（オーナー指示 2026-10-27・確認リスト tp-63）: 休日（休校）のコマへは移動・入れ替えで生徒を置かない。
    // 休日の再マージは盤面の授業を持ち込まない（8559c28）ので、置けても再マージで黙って消える。判定は開校ルール適用後の
    // normalizedWeeks で行う（生 weeks の isOpenDay は古いことがある）。選択は維持して置き直せるようにする（blocked と同じ）。
    const closedDayMoveBlock = resolveStudentMoveClosedDayBlock({ cells: normalizedWeeks.flat(), movingStudentId, cellId, deskIndex, studentIndex, sourceSeat: movingSourceSeat })
    if (closedDayMoveBlock) {
      setStatusMessage(closedDayMoveBlock)
      return
    }

    // spec-template-behavior Q26-5（第 1 段 (B)・フラグ ON の教室だけ）: 他の机から保留（2 行）の机（上段の空席を含む）への
    // 移動・D&D の着地は不可。選択は維持して選び直せるようにする（blocked と同じ）。同じ机の中の席替えは通す。
    if (activeTemplatePendingDesks) {
      // 移動元の机は computeStudentMove と同じ権威関数で決める（同じ id の授業が 2 つあっても選んだ席の机・findStudentMoveSource）。
      const movingSourceHit = findStudentMoveSource(weeks.flat(), movingStudentId, movingSourceSeat)
      const sourceCell = movingSourceHit?.cell
      const sourceDesk = movingSourceHit?.desk
      const landingBlock = resolveTemplatePendingLandingBlock(
        activeTemplatePendingDesks,
        cells.find((cell) => cell.id === cellId),
        deskIndex,
        sourceCell && sourceDesk ? buildTemplatePendingDeskKey(sourceCell.id, sourceDesk.id) : null,
        studentIndex,
      )
      if (landingBlock) {
        setStatusMessage(landingBlock)
        return
      }
    }

    // 移動の純粋ロジックは computeStudentMove に集約(テスト容易化・挙動不変)。
    // ここでは結果に応じて React 状態(commit/メッセージ/選択解除)を反映するだけ。
    const result = computeStudentMove({
      weeks,
      weekIndex,
      cells,
      movingStudentId,
      cellId,
      deskIndex,
      studentIndex,
      suppressedRegularLessonOccurrences,
      managedStudentByAnyName,
      resolveBoardStudentDisplayName,
      templateOriginRules: templateDiffApplyEnabled,
      sourceSeat: movingSourceSeat,
    })

    if (result.status === 'blocked') {
      // メモ/出席済み/同コマ重複: 選択は維持して再操作できるようにする。
      setStatusMessage(result.message)
      return
    }
    if (result.status === 'cancelled') {
      // 生徒未発見/同一位置/移動先机なし: 選択を解除する。
      setSelectedStudentId(null)
      setStatusMessage(result.message)
      return
    }

    // 「後から出席可能に変更」(2026-07-18): 移動先(入れ替えは相手の着地=移動元も)が出席不可提出コマなら
    // 確認ダイアログ承認で黄色化する。キャンセル時は blocked と同様に選択を維持して再操作できるようにする。
    const reopenTargets = confirmReopenForPlacements(collectStudentMoveLandingPlacements({
      weeks,
      cells,
      movingStudentId,
      cellId,
      deskIndex,
      studentIndex,
      managedStudentByAnyName,
      resolveBoardStudentDisplayName,
      sourceSeat: movingSourceSeat,
    }))
    if (!reopenTargets) {
      setStatusMessage('出席不可コマへの移動を取りやめました。')
      return
    }

    // Issue #57(INV-06): 移動が上書きで消した出欠記録(移動由来振替の休み等)を台帳へ確定してから commit する。
    let nextManualMakeupAdjustments = manualMakeupAdjustments
    let nextFallbackMakeupStudents = fallbackMakeupStudents
    for (const displaced of result.displacedStatusEntries) {
      const materializedResult = materializeDisplacedStatusEntryIntoLedgers({
        statusEntry: displaced,
        manualMakeupAdjustments: nextManualMakeupAdjustments,
        fallbackMakeupStudents: nextFallbackMakeupStudents,
        ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName: resolveBoardStudentDisplayName,
        resolveStockId: resolveBoardStudentStockId,
      })
      nextManualMakeupAdjustments = materializedResult.manualMakeupAdjustments
      nextFallbackMakeupStudents = materializedResult.fallbackMakeupStudents
      // 操作ログ: 移動元の「移)」マーカーが前の生徒の出欠記録を上書きして消した(在庫は上で台帳へ確定済み・表示は消える)。
      recordOperationEvent('record-displaced', {
        studentName: resolveBoardStudentDisplayName(displaced.name),
        managedStudentId: displaced.managedStudentId ?? '',
        subject: displaced.subject,
        status: displaced.status,
        lessonType: displaced.lessonType ?? '',
        dateKey: displaced.dateKey,
        slotNumber: displaced.slotNumber,
        makeupSourceDate: displaced.makeupSourceDate ?? '',
        materialized: materializedResult.materialized,
      })
    }

    commitWeeks(result.nextWeeks, weekIndex, cellId, deskIndex, classroomSettings.holidayDates, classroomSettings.forceOpenDates, nextManualMakeupAdjustments, suppressedMakeupOrigins, nextFallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, fallbackLectureStockStudents, result.nextSuppressedRegularLessonOccurrences)
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    setSelectedStudentId(null)
    setStatusMessage(result.message)
  }

  // 長押しD&D のドロップ確定で呼ぶ安定参照。呼び出し時に常に最新の executeMoveStudent
  // (最新の weeks/cells を参照)を実行する。mousedown 時点の古いクロージャ(配置されない不具合)を回避する。
  const stableExecuteMoveStudent = useStableCallback(executeMoveStudent)

  // ==== 日程表コマ組み(spec-student-schedule-dnd) ====
  // 生徒日程表(別タブ・生成HTML)のD&D→机選択の確定で呼ばれる。盤面の computeStudentMove を直接使い、
  // 通常授業は既存の振替メカニズム(移動先に振替 manual 追加＋移動元当該日の抑制の両方)に乗る。
  // 自動割振ルール・警告は評価しない(物理的な空きのみ)。移動は未保存のローカル変更(手動保存で確定)。
  const executeScheduleViewMove = (source: ScheduleViewMoveSource, seat: ScheduleViewMoveSeat): { ok: boolean; message: string } => {
    // 週範囲の自動拡張(spec §D-2-1): 移動元・移動先の両日付を盤面 weeks がカバーするようにする。
    const rangeStart = source.sourceDateKey < seat.targetDateKey ? source.sourceDateKey : seat.targetDateKey
    const rangeEnd = source.sourceDateKey > seat.targetDateKey ? source.sourceDateKey : seat.targetDateKey
    // 週の自動拡張には上限を設ける(2026-07-09・オーナー確定): 上限を超える移動は weeks state を
    // 一切変更せず(ensureWeeksCoverDateRange を呼ばない)不成立として返す。理由は SCHEDULE_VIEW_MOVE_MAX_EXTENSION_WEEKS 参照。
    const rangeCapCheck = checkScheduleViewMoveRangeWithinCap(weeks, rangeStart, rangeEnd)
    if (!rangeCapCheck.ok) {
      return { ok: false, message: rangeCapCheck.reason }
    }
    const ensured = ensureWeeksCoverDateRange({ weeks, startDate: rangeStart, endDate: rangeEnd, classroomSettings, teachers, students, regularLessons })
    const target = findScheduleViewTargetCell(ensured.weeks, seat.targetDateKey, seat.targetSlotNumber)
    if (!target) {
      return { ok: false, message: '移動先の日付が運用範囲外のため移動できません。' }
    }
    // 休校日判定は開校ルール適用後のセルで行う(週を拡張した直後の cell は設定反映前のことがある)。
    const availabilityCell = findScheduleViewTargetCell(applyClassroomAvailability(ensured.weeks, classroomSettings), seat.targetDateKey, seat.targetSlotNumber)?.cell ?? target.cell
    if (!availabilityCell.isOpenDay) {
      return { ok: false, message: '移動先は休校日のため移動できません。' }
    }
    // 別タブの机選択が見せた席を、盤面の生セルの実際の机・席に解決する。日程表(overlay 済み)と盤面の生 weeks は
    // 机だけでなく机内の席の並びも食い違うことがあるため、deskId→講師名で机を、occupantEntryId(入れ替え)/実空き席で
    // 席を解決する(positional 依存で「空き席なのに埋まっている扱い」になる不具合の根治)。空きも入れ替え対象も無ければ不成立。
    const resolvedSeat = resolveScheduleViewTargetSeat(availabilityCell, seat)
    if (!resolvedSeat.ok) {
      return { ok: false, message: resolvedSeat.reason }
    }
    // spec-template-behavior Q26-5（第 1 段 (B)・フラグ ON の教室だけ）: 保留（2 行）の机への着地は不可。
    const templatePendingLandingBlock = activeTemplatePendingDesks
      ? resolveTemplatePendingLandingBlock(activeTemplatePendingDesks, availabilityCell, resolvedSeat.deskIndex, null, resolvedSeat.studentIndex)
      : null
    if (templatePendingLandingBlock) {
      return { ok: false, message: templatePendingLandingBlock }
    }
    // source 特定の頑健性(spec §D-2-2): entryId＋生徒id＋日付＋時限で特定。見つからなければ不成立。
    const sourceHit = findScheduleViewMoveSource(ensured.weeks, source)
    if (!sourceHit) {
      return { ok: false, message: '移動元の授業が盤面に見つかりませんでした。表示を確認して再度お試しください。' }
    }
    // 在席の席を選んだ場合は computeStudentMove が盤面同様に入れ替え(相手を移動元へ振替)する。
    const result = computeStudentMove({
      weeks: ensured.weeks,
      weekIndex: target.weekIndex,
      cells: ensured.weeks[target.weekIndex],
      movingStudentId: source.entryId,
      cellId: target.cell.id,
      deskIndex: resolvedSeat.deskIndex,
      studentIndex: resolvedSeat.studentIndex,
      suppressedRegularLessonOccurrences,
      managedStudentByAnyName,
      resolveBoardStudentDisplayName,
      templateOriginRules: templateDiffApplyEnabled,
      // 日付＋時限で見つけた移動元の席で動かす（同じ id の授業が同じ日の別の時限にあっても取り違えない・INV-02 / INV-11）。
      sourceSeat: { cellId: sourceHit.cellId, deskIndex: sourceHit.deskIndex, studentIndex: sourceHit.studentIndex },
    })
    if (result.status !== 'moved') {
      return { ok: false, message: result.message }
    }
    // 「後から出席可能に変更」(2026-07-18): 着地コマが実効不可なら、別タブ側の確認ダイアログで承認済み
    // (seat.reopenApproved)のときだけ黄色化して配置する。承認が無い(別タブの表示が古い等)場合は不成立にする。
    // window.confirm を盤面側で出しても別タブの裏に隠れて操作不能になるため、確認は別タブ側で行う。
    const reopenTargets = collectReopenTargetsForPlacements({
      placements: collectStudentMoveLandingPlacements({
        weeks: ensured.weeks,
        cells: ensured.weeks[target.weekIndex],
        movingStudentId: source.entryId,
        cellId: target.cell.id,
        deskIndex: resolvedSeat.deskIndex,
        studentIndex: resolvedSeat.studentIndex,
        managedStudentByAnyName,
        resolveBoardStudentDisplayName,
        sourceSeat: { cellId: sourceHit.cellId, deskIndex: sourceHit.deskIndex, studentIndex: sourceHit.studentIndex },
      }),
      studentUnavailableSlotsById,
    })
    if (reopenTargets.length > 0 && !seat.reopenApproved) {
      return { ok: false, message: '移動先は出席不可で提出されたコマです。「最新表示」で更新してから、確認画面で承認して移動してください。' }
    }
    // Issue #57(INV-06): 移動が上書きで消した出欠記録(移動由来振替の休み等)を台帳へ確定してから commit する。
    let nextManualMakeupAdjustments = manualMakeupAdjustments
    let nextFallbackMakeupStudents = fallbackMakeupStudents
    for (const displaced of result.displacedStatusEntries) {
      const materializedResult = materializeDisplacedStatusEntryIntoLedgers({
        statusEntry: displaced,
        manualMakeupAdjustments: nextManualMakeupAdjustments,
        fallbackMakeupStudents: nextFallbackMakeupStudents,
        ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName: resolveBoardStudentDisplayName,
        resolveStockId: resolveBoardStudentStockId,
      })
      nextManualMakeupAdjustments = materializedResult.manualMakeupAdjustments
      nextFallbackMakeupStudents = materializedResult.fallbackMakeupStudents
      // 操作ログ: 移動元の「移)」マーカーが前の生徒の出欠記録を上書きして消した(在庫は上で台帳へ確定済み・表示は消える)。
      recordOperationEvent('record-displaced', {
        studentName: resolveBoardStudentDisplayName(displaced.name),
        managedStudentId: displaced.managedStudentId ?? '',
        subject: displaced.subject,
        status: displaced.status,
        lessonType: displaced.lessonType ?? '',
        dateKey: displaced.dateKey,
        slotNumber: displaced.slotNumber,
        makeupSourceDate: displaced.makeupSourceDate ?? '',
        materialized: materializedResult.materialized,
      })
    }
    // 表示中の週は動かさない(週が前方に拡張された場合はオフセット分ずらして同じ週を指す)。
    commitWeeks(
      result.nextWeeks,
      weekIndex + ensured.weekIndexOffset,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      nextManualMakeupAdjustments,
      suppressedMakeupOrigins,
      nextFallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      result.nextSuppressedRegularLessonOccurrences,
    )
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    // 日程表コマ組みは明示的・低頻度操作。次の自動同期だけデバウンスを0msにして即反映する。
    // 即時 setScheduleSyncTrigger を別に足すと自動同期(デバウンス)と経路が二重化し、早期hide→再showで
    // スピナーが2回出るため、同期経路は自動同期effectに一本化して遅延だけ短縮する(2026-07-09 二重スピナー修正)。
    scheduleSyncDelayRef.current = 0
    setStatusMessage(`日程表コマ組み: ${result.message}`)
    return { ok: true, message: `${result.message} 手動保存で確定されます。` }
  }
  const stableExecuteScheduleViewMove = useStableCallback(executeScheduleViewMove)

  // 日程表コマ組み(spec-student-schedule-dnd): 別タブから来た mode:'move' の一過性リクエストを処理する。
  // unassign と同じ Issue #46 規律(処理時に processedRef を立て App 側 state を消費)。盤面 weeks が
  // まだ空(ロード前)なら消費せず待つ。executeScheduleViewMove は週の自動拡張・source再解決・
  // 不成立時の理由表示まで内包する(stable 参照なので依存に入れても再実行は request 変化時のみ)。
  useEffect(() => {
    if (!shouldProcessStudentScheduleRequest(studentScheduleRequest, processedStudentScheduleRequestIdRef.current)) return
    const request = studentScheduleRequest!
    if (request.mode !== 'move') return
    if (normalizedWeeks.length === 0) return
    processedStudentScheduleRequestIdRef.current = request.requestId
    onStudentScheduleRequestProcessed?.(request.requestId)
    const result = stableExecuteScheduleViewMove(request.source, request.seat)
    // 別タブへ結果を返す: 成功=移動先コマを数秒ハイライト / 失敗=理由を大きく表示(日程表に戻る導線)。
    // 成功時の盤面反映自体は自動同期(デバウンス)で別タブに届く。移動時は scheduleSyncDelayRef=0 により
    // その自動同期が即発火するため、1.5秒待たずに反映＋スピナー解消される(2026-07-09 二重スピナー修正で経路一本化)。
    const ackMessage = {
      type: 'schedule-student-move-result',
      ok: result.ok,
      message: result.message,
      targetDateKey: request.seat.targetDateKey,
      targetSlotNumber: request.seat.targetSlotNumber,
    }
    const ackTargets = new Set<Window>()
    if (studentScheduleWindowRef.current && !studentScheduleWindowRef.current.closed) ackTargets.add(studentScheduleWindowRef.current)
    ackTargets.forEach((win) => { try { win.postMessage(ackMessage, '*') } catch { /* non-fatal */ } })
  }, [normalizedWeeks.length, onStudentScheduleRequestProcessed, stableExecuteScheduleViewMove, studentScheduleRequest])

  // ==== テンプレ差分反映の保留（2 行）の解決（Issue #72・第 1 段 (B)・spec-template-behavior §H Q26〜Q28）====
  // ★フラグ templateDiffApply が OFF の教室では activeTemplatePendingDesks が null なので、以下はどれも何もしない
  //   （既存ハンドラへ足したガードも activeTemplatePendingDesks が null なら素通り＝従来どおり）。
  // ★解決操作は computePendingDeskResolution / computePendingLowerStudentMove（純関数）の結果を commitWeeks へ 1 回だけ渡す
  //   ＝1 操作 1 適用・版数 bump・userInitiated の publish・戻す/やり直しの対象（Q26-6・INV-03）。
  useEffect(() => {
    if (!templatePendingSettleNotice) return
    setStatusMessage((current) => (current ? `${current} ${templatePendingSettleNotice.text}` : templatePendingSettleNotice.text))
  }, [templatePendingSettleNotice])

  const templatePendingDeskCount = useMemo(() => countTemplatePendingDesksOnBoard(activeTemplatePendingDesks, weeks), [activeTemplatePendingDesks, weeks])
  // 一覧の行は開いている間だけ作る（件数と同じ除外規則・buildTemplatePendingList）。
  const templatePendingListRows = useMemo(
    () => (isTemplatePendingListOpen ? buildTemplatePendingList(activeTemplatePendingDesks, weeks) : []),
    [activeTemplatePendingDesks, isTemplatePendingListOpen, weeks],
  )

  const handleJumpToTemplatePendingDesk = (row: TemplatePendingListRow) => {
    if (!jumpToWeekByDate(row.dateKey)) {
      setStatusMessage('保留の机のコマが見つかりませんでした。表示を更新してから操作してください。')
      return
    }
    // jumpToWeekByDate は週の先頭のコマを選ぶので、その後で保留の机を選び直す（同じイベント内の更新はまとめて描画される）。
    setSelectedCellId(row.cellId)
    setSelectedDeskIndex(row.deskIndex)
    setTemplatePendingListOpen(false)
    setTemplatePendingListScrollTarget({ cellId: row.cellId, deskIndex: row.deskIndex })
    setStatusMessage(`保留 ${row.dateLabel} ${row.slotLabel} / ${row.deskIndex + 1}机目へ移動しました。緑の机の下の行を押して片づけます。`)
  }

  useEffect(() => {
    if (!templatePendingListScrollTarget) return
    const { cellId, deskIndex } = templatePendingListScrollTarget
    setTemplatePendingListScrollTarget(null)
    const escapedCellId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(cellId) : cellId.replace(/"/g, '\\"')
    const target = document.querySelector(`[data-cell-id="${escapedCellId}"][data-desk-index="${deskIndex}"]`)
    if (target && typeof (target as HTMLElement).scrollIntoView === 'function') (target as HTMLElement).scrollIntoView({ block: 'center', inline: 'center' })
  }, [templatePendingListScrollTarget])

  // フラグ OFF の教室・保留が無くなったときは一覧を閉じる（空の一覧を開いたままにしない）。
  useEffect(() => {
    if (isTemplatePendingListOpen && (isTemplateMode || templatePendingDeskCount === 0)) setTemplatePendingListOpen(false)
  }, [isTemplateMode, isTemplatePendingListOpen, templatePendingDeskCount])

  const resolveTemplatePendingDeskAt = (cellId: string, deskIndex: number) => {
    if (!activeTemplatePendingDesks) return null
    const cell = cells.find((item) => item.id === cellId)
    return findTemplatePendingDeskEntry(activeTemplatePendingDesks, cellId, cell?.desks[deskIndex]?.id)
  }

  // 席ごと（オーナー決定 2026-10-02・Q34-12）: その席が保留に関わる（下段がある・上段の生徒が下段と同じ生徒）ときだけ保留の制限を当てる。
  // 関わらない席は 1 行の席と同じ（出席・空席メニュー・着地）。講師欄のロックは机単位（resolveTemplatePendingDeskAt）のまま。
  const resolveTemplatePendingSeatAt = (cellId: string, deskIndex: number, seatIndex: number) => {
    const found = resolveTemplatePendingDeskAt(cellId, deskIndex)
    if (!found) return null
    const desk = cells.find((item) => item.id === cellId)?.desks[deskIndex]
    return desk && isTemplatePendingSeatLinked(desk, found.entry.lower, seatIndex) ? found : null
  }

  const templatePendingDeskMenuContext = useMemo(() => {
    if (!templatePendingDeskMenu || !activeTemplatePendingDesks) return null
    const found = findTemplatePendingDeskEntry(activeTemplatePendingDesks, templatePendingDeskMenu.cellId, templatePendingDeskMenu.deskId)
    const cell = cells.find((item) => item.id === templatePendingDeskMenu.cellId)
    const deskIndex = cell ? cell.desks.findIndex((desk) => desk.id === templatePendingDeskMenu.deskId) : -1
    if (!found || !cell || deskIndex < 0) return null
    return { ...found, cell, deskIndex, desk: cell.desks[deskIndex] }
  }, [activeTemplatePendingDesks, cells, templatePendingDeskMenu])

  // lowerIndex＝対象の席（押した下段の席。上段メニューの「保留を片づける」からは下段のある最初の席）。
  // メニューは 4 択（テンプレ授業を採用／手入力データを採用／手入力データを削除／手入力データを移動・確認リスト v1.5.576 その他欄）。
  // pressed＝押した行（下段・帯＝lower／上段の空席・「保留を片づける」＝upper）。盤面の枠は押した行だけ（オーナー指示 2026-11-06・tp-64）。
  const openTemplatePendingDeskMenu = (cellId: string, deskIndex: number, x: number, y: number, lowerIndex: number | undefined, pressed: TemplatePendingPressedRow) => {
    const deskId = cells.find((item) => item.id === cellId)?.desks[deskIndex]?.id
    const found = deskId ? resolveTemplatePendingDeskAt(cellId, deskIndex) : null
    if (!deskId || !found) return false
    setStudentMenu(null)
    setTeacherMenu(null)
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    // tp-64: 生徒の側が片づいて講師の選択だけが残る机は、講師の選択を開く。
    if (isTemplatePendingTeacherOnly(found.entry.lower)) {
      setTemplatePendingDeskMenu({ cellId, deskId, lowerIndex: 0, x, y, target: 'teacher' })
      setStatusMessage('講師の保留です。テンプレの講師か手入力の講師かを選んでください。')
      return true
    }
    setTemplatePendingDeskMenu({ cellId, deskId, lowerIndex: lowerIndex ?? resolveTemplatePendingBandSeat(found.entry.lower), x, y, pressed })
    setStatusMessage('保留の席です。残す方を選んでください。')
    return true
  }

  // 講師と生徒を別々に採用（オーナー確定 2026-10-27・確認リスト tp-64）: 緑の下の行の講師欄を押すと、講師の選択（2 択）を開く。
  const handleTemplatePendingLowerTeacherClick = (cellId: string, deskIndex: number, x: number, y: number) => {
    if (templatePendingLowerMove) {
      setStatusMessage(TEMPLATE_PENDING_MESSAGES.lowerMoveNeedsEmptySeat)
      return
    }
    const deskId = cells.find((item) => item.id === cellId)?.desks[deskIndex]?.id
    const found = deskId ? resolveTemplatePendingDeskAt(cellId, deskIndex) : null
    if (!deskId || !found?.entry.lower.teacher) return
    setStudentMenu(null)
    setTeacherMenu(null)
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    setTemplatePendingDeskMenu({ cellId, deskId, lowerIndex: 0, x, y, target: 'teacher' })
    setStatusMessage('講師の保留です。テンプレの講師か手入力の講師かを選んでください。')
  }

  const handleTemplatePendingLowerClick = (cellId: string, deskIndex: number, lowerIndex: number, x: number, y: number) => {
    if (suppressNextStudentClickRef.current) {
      suppressNextStudentClickRef.current = false
      return
    }
    // 下段の移動先を待っている間に下段（＝2 行の机）を押したら、移動先として扱う（着地不可の理由が出る）。
    if (templatePendingLowerMove) {
      executeTemplatePendingLowerMove(cellId, deskIndex, lowerIndex)
      return
    }
    openTemplatePendingDeskMenu(cellId, deskIndex, x, y, lowerIndex, { row: 'lower', seatIndex: lowerIndex })
  }

  const buildTemplatePendingLedgers = (): TemplatePendingResolutionLedgers => ({
    manualLectureStockCounts,
    manualLectureStockOrigins,
    manualMakeupAdjustments,
    fallbackLectureStockStudents,
    fallbackMakeupStudents,
    suppressedMakeupOrigins,
    suppressedRegularLessonOccurrences,
    scheduleCountAdjustments,
  })

  const buildTemplatePendingResolutionConfirm = (mode: TemplatePendingResolutionMode, lowerIndex: number | undefined) => {
    const context = templatePendingDeskMenuContext
    if (!context) return ''
    // tp-64: 講師欄の 2 択（講師だけを決める・生徒には触れない）。
    if (mode === 'adopt-template-teacher' || mode === 'adopt-existing-teacher') return buildTemplatePendingTeacherChoiceConfirm(context.desk, context.entry, mode === 'adopt-existing-teacher' ? 'manual' : 'template')
    const names = (students: Array<StudentEntry | null> | undefined) => (students ?? []).filter((student): student is StudentEntry => Boolean(student)).map((student) => resolveBoardStudentDisplayName(student.name)).join('・')
    // 席ごと（オーナー指示 2026-10-03・Q26-10）: 採用の 2 つも押した席（lowerIndex）の下段だけを対象にする。確認文に出す名前もその席の分だけ
    // （確認リスト v1.5.577 その他欄「生徒 1 の手入力データ削除を操作しているのに、生徒 2 の生徒名が説明欄にでてくる」）。
    const seatLower = lowerIndex === undefined ? context.entry.lower : splitTemplatePendingLowerSeat(context.entry.lower, lowerIndex).seatLower
    if (mode === 'adopt-template') {
      const lowerNames = names(seatLower.lesson?.studentSlots)
      const hasMemo = (seatLower.memoSlots ?? []).some((memo) => typeof memo === 'string' && memo.trim() !== '')
      // 1 行（オーナー指示 2026-10-24）。ストックへの戻し方の内訳は結果のメッセージで出る。
      const dropped = [lowerNames, hasMemo ? 'メモ' : ''].filter(Boolean).join('・')
      return `上段(テンプレ)を採用します。${dropped ? `下段の ${dropped} は外します。` : ''}よろしいですか？`
    }
    if (mode === 'adopt-existing' && context.entry.origin?.kind === 'same-slot-template-duplicate') {
      // 決定記録 57（A-10）・tp-75: この由来は机 T のテンプレの通常授業を外す（上段の生徒は取り下げない）。確認文も外す相手を出す。
      return buildTemplatePendingDuplicateAdoptConfirm(context.cell, context.desk.id, liveTemplatePendingStudents(seatLower.lesson), resolveBoardStudentDisplayName)
    }
    if (mode === 'adopt-existing') {
      // 取り下げる生徒は解決本体と同じ関数で決める（上段に残した既存の生徒・関係のない席のテンプレ生徒は出さない・regression-reviewer M-2）。
      // 講師には触れない（tp-64）ので講師の文は出さない。
      const withdrawnStudents = planTemplatePendingAdoptExisting({ cell: context.cell, desk: context.desk, entry: context.entry, seatIndex: lowerIndex }).withdrawnStudents
      const upperNames = names(withdrawnStudents)
      // 2026-11-01: 上段が丸ごと振替の追従で置いた振替なら未消化振替へ戻す（消えない）ことを書く。
      const makeupNote = withdrawnStudents.some((student) => student.lessonType === 'makeup' && student.makeupSourceDate && !student.manualAdded) ? '（振替は未消化振替へ戻します）' : ''
      return `下段(手入力)を採用します。${upperNames ? `テンプレ授業の ${upperNames} は取り下げます${makeupNote}。` : ''}よろしいですか？`
    }
    if (mode === 'delete-lower-memo') return '下段のメモを削除します。よろしいですか。'
    const student = lowerIndex === undefined ? null : context.entry.lower.lesson?.studentSlots[lowerIndex] ?? null
    if (!student) return ''
    const stockNote = student.lessonType === 'special'
      ? (student.specialStockSource === 'session' ? '未消化講習へ戻す' : '手動追加なので未消化へ戻さない')
      : student.lessonType === 'makeup'
        ? (student.manualAdded ? '手動追加なので未消化へ戻さない' : '未消化振替へ戻す')
        : '希望回数は変わらない'
    return `下段の ${resolveBoardStudentDisplayName(student.name)} を削除します（${stockNote}）。よろしいですか？`
  }

  const handleResolveTemplatePendingDesk = (mode: TemplatePendingResolutionMode, lowerIndex?: number) => {
    const context = templatePendingDeskMenuContext
    if (!context || !activeTemplatePendingDesks) return
    const confirmText = buildTemplatePendingResolutionConfirm(mode, lowerIndex)
    if (!confirmText) {
      setStatusMessage('保留の机の操作をキャンセルしました。')
      return
    }
    // 確認の前に結果を出す（確認リスト tp-64 その他欄・2026-10-27）: 実行できない操作で「取り下げます。よろしいですか？」を出し、OK の後に
    // 上のバーへ理由を出すだけで何も変わらない、を作らない。止まるなら確認を出さずに理由をダイアログで見せる（盤面は不変）。
    const result = computePendingDeskResolution({
      mode,
      weeks,
      cellId: context.cell.id,
      deskId: context.desk.id,
      lowerIndex,
      templatePendingDesks: activeTemplatePendingDesks,
      ledgers: buildTemplatePendingLedgers(),
      managedStudentByAnyName,
      resolveDisplayName: resolveBoardStudentDisplayName,
      resolveStockId: resolveBoardStudentStockId,
      ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
      teacherAliases: buildTeacherAliasResolver(teachers),
    })
    if (result.status === 'blocked') {
      window.alert(result.message)
      setStatusMessage(result.message)
      return
    }
    if (!window.confirm(confirmText)) {
      setStatusMessage('保留の机の操作をキャンセルしました。')
      return
    }
    commitWeeks(
      result.nextWeeks,
      weekIndex,
      context.cell.id,
      context.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      result.ledgers.manualMakeupAdjustments,
      result.ledgers.suppressedMakeupOrigins,
      result.ledgers.fallbackMakeupStudents,
      result.ledgers.manualLectureStockCounts,
      result.ledgers.manualLectureStockOrigins,
      result.ledgers.fallbackLectureStockStudents,
      result.ledgers.suppressedRegularLessonOccurrences,
      result.ledgers.scheduleCountAdjustments,
      undefined,
      result.nextTemplatePendingDesks,
    )
    // 2 行のまま（下段にまだ中身がある）ならメニューを開いたままにする。講師の選択（tp-64）は 1 回で閉じる。
    setTemplatePendingDeskMenu(result.collapsed || templatePendingDeskMenu?.target === 'teacher' ? null : templatePendingDeskMenu)
    setStatusMessage(result.message)
  }

  const handleStartTemplatePendingLowerMove = (lowerIndex: number) => {
    const context = templatePendingDeskMenuContext
    const student = context?.entry.lower.lesson?.studentSlots[lowerIndex] ?? null
    if (!context || !student) return
    const label = resolveBoardStudentDisplayName(student.name)
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    setTemplatePendingDeskMenu(null)
    setTemplatePendingLowerMove({ cellId: context.cell.id, deskId: context.desk.id, lowerIndex, label })
    setStatusMessage(`${label} の移動先の空いている席を押してください。`)
  }

  // sourceOverride: 長押し D&D のドロップ確定で「掴んでいる下段」を明示で渡す（state の templatePendingLowerMove は更新が非同期で、
  // mousedown 時点の古いクロージャ経由では null になりうる＝生徒 D&D の stableExecuteMoveStudent と同じ理由）。
  const executeTemplatePendingLowerMove = (cellId: string, deskIndex: number, studentIndex: number, sourceOverride?: { cellId: string; deskId: string; lowerIndex: number } | null) => {
    const source = sourceOverride ?? templatePendingLowerMove
    if (!source || !activeTemplatePendingDesks) return
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    setStudentMenu(null)
    const result = computePendingLowerStudentMove({
      weeks,
      weekIndex,
      cells,
      templatePendingDesks: activeTemplatePendingDesks,
      source: { cellId: source.cellId, deskId: source.deskId, lowerIndex: source.lowerIndex },
      cellId,
      deskIndex,
      studentIndex,
      suppressedRegularLessonOccurrences,
      managedStudentByAnyName,
      resolveBoardStudentDisplayName,
    })
    if (result.status === 'blocked') {
      // 選択は維持して別の席を選び直せるようにする（盤面の移動と同じ）。
      setStatusMessage(result.message)
      return
    }
    if (result.status === 'cancelled') {
      setTemplatePendingLowerMove(null)
      setStatusMessage(result.message)
      return
    }
    // 通常の移動と同じ「後から出席可能に変更」の確認（2026-07-18 の流儀・Issue #72 第 1 段 (C)）: 移動先が出席不可提出コマなら
    // 確認ダイアログを出し、承認で黄色化する。キャンセルは選択を維持して選び直せるようにする（通常の移動と同じ）。
    const reopenTargets = confirmReopenForPlacements(collectPendingLowerMoveLandingPlacements({
      weeks,
      cells,
      templatePendingDesks: activeTemplatePendingDesks,
      source: { cellId: source.cellId, deskId: source.deskId, lowerIndex: source.lowerIndex },
      cellId,
      managedStudentByAnyName,
      resolveBoardStudentDisplayName,
    }))
    if (!reopenTargets) {
      setStatusMessage('出席不可コマへの移動を取りやめました。')
      return
    }
    commitWeeks(
      result.nextWeeks,
      weekIndex,
      cellId,
      deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      suppressedRegularLessonOccurrences,
      scheduleCountAdjustments,
      undefined,
      result.nextTemplatePendingDesks,
    )
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    setTemplatePendingLowerMove(null)
    setStatusMessage(result.message)
  }

  // 長押し D&D のドロップ確定で呼ぶ安定参照（常に最新の weeks / cells / 保留マップを見る）。
  const stableExecuteTemplatePendingLowerMove = useStableCallback(executeTemplatePendingLowerMove)

  // 保留（2 行）の下段の生徒の長押し D&D（オーナー指示 2026-10-13「保留の生徒〔テンプレも既存もどちらも〕の移動を D&D でできるようにして」）。
  // 上段（テンプレ側）は従来の生徒 D&D（handleStudentMouseDown → executeMoveStudent・Q26-7）で動く。下段は td の mousedown を止めている
  // （BoardGrid の .sa-pending-lower）ので、ここで専用に掴む。掴む→落とすの実移動はメニューの「手入力データを移動」と同じ
  // executeTemplatePendingLowerMove（computePendingLowerStudentMove・Q26-8: 開校コマの保留でない机の空席か同じ机の上段の空席だけ・入れ替え不可）。
  // D&D は「離した瞬間に確定 or キャンセル」＝着地できない席（生徒のいる席・保留の机・休校コマ・同コマ重複）に離したら理由を出して選択を解除する。
  const pendingLowerDragSessionRef = useRef<LongPressDragSession | null>(null)
  useEffect(() => () => {
    pendingLowerDragSessionRef.current?.dispose()
    pendingLowerDragSessionRef.current = null
  }, [])
  const handleTemplatePendingLowerMouseDown = (cellId: string, deskIndex: number, lowerIndex: number, button: number, clientX: number, clientY: number) => {
    if (!studentDragMoveEnabled || !activeTemplatePendingDesks || button !== 0) return
    const sourceCell = cells.find((cell) => cell.id === cellId)
    const sourceDesk = sourceCell?.desks[deskIndex]
    if (!sourceCell || !sourceDesk) return
    const found = findTemplatePendingDeskEntry(activeTemplatePendingDesks, cellId, sourceDesk.id)
    const lowerStudent = found?.entry.lower.lesson?.studentSlots[lowerIndex] ?? null
    if (!found || !lowerStudent) return // 記録・メモだけの下段は掴めない（クリックで保留メニュー）。
    const source = { cellId, deskId: sourceDesk.id, lowerIndex }
    const label = resolveBoardStudentDisplayName(lowerStudent.name)

    pendingLowerDragSessionRef.current?.dispose()
    let armed = false
    pendingLowerDragSessionRef.current = startLongPressDragSession({
      button,
      clientX,
      clientY,
      onArm: () => {
        armed = true
        setSelectedStudentId(null)
        setSelectedMakeupStockKey(null)
        setSelectedLectureStockKey(null)
        setStudentMenu(null)
        setTemplatePendingDeskMenu(null)
        setTemplatePendingLowerMove({ ...source, label })
        setIsDragMoveActive(true)
      },
      onDrop: (target) => {
        pendingLowerDragSessionRef.current = null
        // ドロップ確定後に発火する click（上段の td／下段）が、着地先のメニューや保留メニューを開かないよう抑止する。
        suppressNextStudentClickRef.current = true
        window.setTimeout(() => { suppressNextStudentClickRef.current = false }, 0)
        setIsDragMoveActive(false)
        if (!target) {
          setTemplatePendingLowerMove(null)
          setStatusMessage('移動をキャンセルしました。')
          return
        }
        // 実移動はメニューの「手入力データを移動」と同じ経路（着地ガード・同コマ重複・出席不可コマの確認も同じ）。
        stableExecuteTemplatePendingLowerMove(target.cellId, target.deskIndex, target.studentIndex, source)
        // 着地できなかった（blocked）ときは理由のメッセージを残して選択だけ解除する（D&D は確定 or キャンセル）。
        setTemplatePendingLowerMove(null)
      },
      onCancel: (_reason, message) => {
        pendingLowerDragSessionRef.current = null
        // 長押し成立前の取りやめ（ただのクリック）は何も変えない。掴んだ後の Esc は選択と色枠を解除する。
        if (armed) {
          setIsDragMoveActive(false)
          setTemplatePendingLowerMove(null)
        }
        if (message) setStatusMessage(message)
      },
    })
  }

  const handleStudentClick = (cellId: string, deskIndex: number, studentIndex: number, hasStudent: boolean, hasMemo: boolean, _statusKind: StudentStatusKind | null, x: number, y: number) => {
    // 長押しD&Dで移動を確定した直後の click は無視する(掴んだセルでメニューが開くのを防ぐ)。
    if (suppressNextStudentClickRef.current) {
      suppressNextStudentClickRef.current = false
      return
    }
    // spec-template-behavior Q26-3（第 1 段 (B)・フラグ ON の教室だけ）: 下段の生徒の移動先待ちなら、このクリックが移動先。
    if (templatePendingLowerMove) {
      executeTemplatePendingLowerMove(cellId, deskIndex, studentIndex)
      return
    }
    setTemplatePendingDeskMenu(null)
    // Q26-5 / Q26-9（席ごと・2026-10-02）: 保留に関わる席（下段がある席）の空席・出欠記録・メモは、在庫からの配置先にも
    // メニューの入口にもしない（保留メニューを開く）。下段の無い席は 1 行の席と同じ（空欄メニュー・配置）。
    // 生徒を移動中なら executeMoveStudent 側の着地ガードが理由を出す（同じ机の中の席替えだけ通す）。
    if (!hasStudent && !selectedStudentId && resolveTemplatePendingSeatAt(cellId, deskIndex, studentIndex)) {
      if (selectedMakeupStockEntry || selectedLectureStockEntry) {
        setStatusMessage(TEMPLATE_PENDING_MESSAGES.landingBlocked)
        return
      }
      openTemplatePendingDeskMenu(cellId, deskIndex, x, y, studentIndex, { row: 'upper', seatIndex: studentIndex })
      return
    }
    setSelectedCellId(cellId)
    setSelectedDeskIndex(deskIndex)
    setTeacherMenu(null)
    const targetCell = cells.find((cell) => cell.id === cellId)
    const currentMemo = targetCell?.desks[deskIndex]?.memoSlots?.[studentIndex] ?? ''
    const currentStatus = targetCell?.desks[deskIndex]?.statusSlots?.[studentIndex] ?? null

    if (hasStudent) {
      if (selectedStudentId) {
        executeMoveStudent(cellId, deskIndex, studentIndex)
        return
      }
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      setSelectedLectureStockKey(null)
      setAddExistingStudentDraft(null)
      setStudentMenu({ cellId, deskIndex, studentIndex, x, y, mode: 'root' })
      setStatusMessage('生徒メニューを開きました。')
      return
    }

    if (hasMemo) {
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      setSelectedLectureStockKey(null)
      setAddExistingStudentDraft(null)
      setMemoDraft(currentMemo)
      setStudentMenu({ cellId, deskIndex, studentIndex, x, y, mode: 'memo' })
      setStatusMessage('メモ編集メニューを開きました。')
      return
    }

    if (selectedMakeupStockEntry) {
      handlePlaceMakeupFromStock(cellId, deskIndex, studentIndex)
      return
    }

    if (selectedLectureStockEntry) {
      handlePlaceLectureFromStock(cellId, deskIndex, studentIndex)
      return
    }

    if (!selectedStudentId) {
      // 休日セル上の休日記録(holiday)をここで一律に弾くと「休日記録の表示解除」へ辿り着けなくなるため、
      // holiday 記録があるセルだけはメニューを開く(2026-09-16)。休日解除後(営業日)の holiday はこの分岐に来ない。
      // ★それ以外の休校セルは従来どおりメモも配置も不可(挙動不変)。
      // moved も同じ(丸ごと振替→休日設定の日に残る移動元の記録を解除できるように)。
      if (targetCell && !targetCell.isOpenDay && !isStaleSeatMarkerStatus(currentStatus?.status)) {
        setStudentMenu(null)
        setStatusMessage('休校セルにはメモを保存できません。営業日の空欄セルを選んでください。')
        return
      }
      setSelectedStudentId(null)
      setAddExistingStudentDraft(null)
      setMemoDraft(currentMemo)
      setStudentMenu({ cellId, deskIndex, studentIndex, x, y, mode: 'empty' })
      setStatusMessage(currentStatus ? `${getStudentStatusActionLabel(currentStatus.status)}セルのメニューを開きました。` : '空欄メニューを開きました。')
      return
    }

    executeMoveStudent(cellId, deskIndex, studentIndex)
  }

  // 生徒名の長押しD&D移動(ライブ盤面・開発用教室限定)。長押し(約250ms)で「掴む」状態にして
  // selectedStudentId を立て、mouseup でドロップ先セルへ executeMoveStudent を呼ぶ。実移動ロジックは
  // 既存メニュー移動と完全に共有する(回帰防止)。毎フレーム処理は持たず(追従は CursorFollowPreview、
  // 移動先ハイライトは純CSS :hover)、状態更新は開始/終了/確定の数回だけに抑える(性能配慮)。
  const handleStudentMouseDown = (
    cellId: string,
    deskIndex: number,
    studentIndex: number,
    hasStudent: boolean,
    isAttended: boolean,
    button: number,
    clientX: number,
    clientY: number,
  ) => {
    // 左ボタンのみ・機能ON(開発用教室)・生徒がいるセルだけがドラッグ起点になり得る。
    if (!studentDragMoveEnabled || button !== 0 || !hasStudent) return

    // 進行中のドラッグがあれば後始末してから始める。
    if (dragMoveRef.current) {
      if (dragMoveRef.current.timer !== null) window.clearTimeout(dragMoveRef.current.timer)
      dragMoveRef.current.cleanup?.()
      dragMoveRef.current = null
    }

    // 起点の生徒IDを自分の state から解決する(executeMoveStudent は selectedStudentId を参照する)。
    const sourceCell = cells.find((cell) => cell.id === cellId)
    const sourceStudentId = sourceCell?.desks[deskIndex]?.lesson?.studentSlots[studentIndex]?.id ?? null
    if (!sourceStudentId) return
    // 掴んだ席（同じ id の授業が同じ日の別の時限にあっても、掴んだ授業を動かす・INV-02 / INV-11）。
    const sourceSeat: StudentMoveSourceSeat = { cellId, deskIndex, studentIndex }

    const DRAG_LONG_PRESS_MS = 250
    const PRE_ARM_CANCEL_PX = 8
    // ドラッグ中に盤面の端付近(=外側へ向かったとき)へ来たら、その方向へ盤面を自動スクロールする。
    const AUTO_SCROLL_EDGE_PX = 60   // 端からこの距離以内で発動
    const AUTO_SCROLL_MAX_SPEED = 22 // 1フレームあたりの最大スクロール量(px)

    // 最新のポインタ位置(オートスクロール用)。state にせず ref 同等の素の object で持ち、
    // mousemove で更新する(再描画を起こさない)。
    const lastPointer = { x: clientX, y: clientY }
    let autoScrollRafId: number | null = null

    // 端からの距離 dist(端の外側なら負)に応じたスクロール速度。外に出るほど速く(上限あり)。
    function edgeScrollSpeed(dist: number) {
      if (dist >= AUTO_SCROLL_EDGE_PX) return 0
      const ratio = Math.min(1, (AUTO_SCROLL_EDGE_PX - dist) / AUTO_SCROLL_EDGE_PX)
      return ratio * AUTO_SCROLL_MAX_SPEED
    }

    function autoScrollStep() {
      // 掴んでいる間だけ動く。容器は毎フレーム取り直す(週切替などでノードが変わっても追従)。
      const grid = document.querySelector<HTMLElement>('.slot-adjust-grid')
      if (grid) {
        const rect = grid.getBoundingClientRect()
        let dx = 0
        let dy = 0
        if (lastPointer.x < rect.left + AUTO_SCROLL_EDGE_PX) dx = -edgeScrollSpeed(lastPointer.x - rect.left)
        else if (lastPointer.x > rect.right - AUTO_SCROLL_EDGE_PX) dx = edgeScrollSpeed(rect.right - lastPointer.x)
        if (lastPointer.y < rect.top + AUTO_SCROLL_EDGE_PX) dy = -edgeScrollSpeed(lastPointer.y - rect.top)
        else if (lastPointer.y > rect.bottom - AUTO_SCROLL_EDGE_PX) dy = edgeScrollSpeed(rect.bottom - lastPointer.y)
        if (dx !== 0) grid.scrollLeft += dx
        if (dy !== 0) grid.scrollTop += dy
      }
      autoScrollRafId = window.requestAnimationFrame(autoScrollStep)
    }

    function cleanup() {
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
      window.removeEventListener('keydown', handleWindowKeyDown)
      if (autoScrollRafId !== null) {
        window.cancelAnimationFrame(autoScrollRafId)
        autoScrollRafId = null
      }
    }

    function cancel(clearSelection: boolean) {
      const state = dragMoveRef.current
      if (!state) return
      if (state.timer !== null) window.clearTimeout(state.timer)
      cleanup()
      dragMoveRef.current = null
      if (clearSelection) {
        setSelectedStudentId(null)
        setIsDragMoveActive(false)
      }
    }

    function handleWindowMouseMove(event: MouseEvent) {
      // オートスクロール用に最新ポインタ位置を常に更新する(armed 後も)。
      lastPointer.x = event.clientX
      lastPointer.y = event.clientY
      const state = dragMoveRef.current
      if (!state || state.armed) return // 掴んだ後の追従は CursorFollowPreview が担当する(ここでは何もしない)。
      // 長押し成立前に大きく動いたら「ドラッグ操作ではない」とみなして取りやめる(誤発火防止)。
      if (Math.abs(event.clientX - state.startX) > PRE_ARM_CANCEL_PX || Math.abs(event.clientY - state.startY) > PRE_ARM_CANCEL_PX) {
        cancel(false)
      }
    }

    function handleWindowMouseUp(event: MouseEvent) {
      const state = dragMoveRef.current
      if (!state) return
      const wasArmed = state.armed
      cancel(false) // タイマー/リスナを解除(選択はここでは消さない)。
      if (!wasArmed) return // 長押し未成立 = ただのクリック。通常の onClick(メニュー)に委ねる。

      // ドロップ確定後に発火する click は無視させる(掴んだセルでメニューが開くのを防ぐ)。
      suppressNextStudentClickRef.current = true
      window.setTimeout(() => { suppressNextStudentClickRef.current = false }, 0)

      const dropTarget = document.elementFromPoint(event.clientX, event.clientY)
      const dropCell = dropTarget?.closest<HTMLElement>('.sa-student[data-cell-id]') ?? null
      if (!dropCell) {
        // 盤面外/対象外にドロップ = キャンセル。
        setSelectedStudentId(null)
        setIsDragMoveActive(false)
        setStatusMessage('移動をキャンセルしました。')
        return
      }
      const targetCellId = dropCell.dataset.cellId ?? ''
      const targetDeskIndex = Number(dropCell.dataset.deskIndex)
      const targetStudentIndex = Number(dropCell.dataset.studentIndex)
      setIsDragMoveActive(false)
      if (!targetCellId || Number.isNaN(targetDeskIndex) || Number.isNaN(targetStudentIndex)) {
        setSelectedStudentId(null)
        return
      }
      // 実移動は既存処理を再利用(入れ替え/メモ/出席済み/重複/同位置などのブロックを踏襲)。
      // 掴んでいる生徒IDを明示で渡し、最新クロージャ経由で実行する(ドロップで確実に配置)。
      stableExecuteMoveStudent(targetCellId, targetDeskIndex, targetStudentIndex, sourceStudentId, sourceSeat)
      // D&D は「離した瞬間に確定 or キャンセル」。配置できないコマ(メモ/出席済み/重複等)に離した
      // 場合 executeMoveStudent はブロックして選択を残すが、D&D ではそのままキャンセル扱いにするため
      // 必ず選択を解除する(再クリックでの配置を残さない)。
      setSelectedStudentId(null)
    }

    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const wasArmed = dragMoveRef.current?.armed ?? false
      cancel(true)
      if (wasArmed) setStatusMessage('移動をキャンセルしました。')
    }

    const timer = window.setTimeout(() => {
      const state = dragMoveRef.current
      if (!state) return
      state.timer = null
      if (isAttended) {
        // 出席済みの生徒は掴めない(出席状態の不用意な移動を防ぐ)。
        cancel(false)
        setStatusMessage('出席済みの生徒は移動できません。出席を解除してから操作してください。')
        return
      }
      state.armed = true
      // 掴んだ瞬間に、長押し中に始まっていた文字選択を消す(以降は CSS の user-select:none で発生しない)。
      window.getSelection?.()?.removeAllRanges()
      setSelectedStudentId(sourceStudentId) // これで pointerPreviewLabel/CursorFollowPreview が出る。
      setSelectedStudentSeat(sourceSeat) // 移動中の表示（選択枠・「〜を移動中」）も掴んだ授業にする。
      setIsDragMoveActive(true)
      // 端へ寄ると盤面が自動スクロールする(画面外のコマへも移動できる)。掴んだ間だけ rAF で回す。
      if (autoScrollRafId === null) autoScrollRafId = window.requestAnimationFrame(autoScrollStep)
    }, DRAG_LONG_PRESS_MS)

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    window.addEventListener('keydown', handleWindowKeyDown)

    dragMoveRef.current = {
      timer,
      armed: false,
      startX: clientX,
      startY: clientY,
      cleanup,
    }
  }

  // 講師の長押しD&D移動/入れ替え(ライブ盤面・開発用教室限定・同一コマ内のみ)。生徒D&Dと同じ操作感
  // (約250ms長押しで掴む→追従プレビュー→ドロップ先の講師セルへ)だが、実移動は computeTeacherMove に
  // 集約し「同じコマ内の別の机」だけを対象にする(別コマへのドロップは無効)。生徒(lesson)は動かさない。
  const handleTeacherMouseDown = (
    cellId: string,
    deskIndex: number,
    hasTeacher: boolean,
    button: number,
    clientX: number,
    clientY: number,
  ) => {
    // 左ボタンのみ・機能ON(開発用教室)・講師がいる机だけがドラッグ起点になり得る。
    if (!teacherDragMoveEnabled || button !== 0 || !hasTeacher) return
    // spec-template-behavior Q26-5（第 1 段 (B)）: 保留（2 行）の机の講師は掴めない（クリックで理由が出る）。
    if (resolveTemplatePendingDeskAt(cellId, deskIndex)) return

    // 進行中の講師ドラッグがあれば後始末してから始める。
    if (teacherDragMoveRef.current) {
      if (teacherDragMoveRef.current.timer !== null) window.clearTimeout(teacherDragMoveRef.current.timer)
      teacherDragMoveRef.current.cleanup?.()
      teacherDragMoveRef.current = null
    }

    const sourceCell = cells.find((cell) => cell.id === cellId)
    const sourceDesk = sourceCell?.desks[deskIndex]
    const sourceTeacherName = sourceDesk?.teacher?.trim() ?? ''
    if (!sourceCell || !sourceDesk || !sourceTeacherName) return

    const DRAG_LONG_PRESS_MS = 250
    const PRE_ARM_CANCEL_PX = 8
    const AUTO_SCROLL_EDGE_PX = 60
    const AUTO_SCROLL_MAX_SPEED = 22

    const lastPointer = { x: clientX, y: clientY }
    let autoScrollRafId: number | null = null

    function edgeScrollSpeed(dist: number) {
      if (dist >= AUTO_SCROLL_EDGE_PX) return 0
      const ratio = Math.min(1, (AUTO_SCROLL_EDGE_PX - dist) / AUTO_SCROLL_EDGE_PX)
      return ratio * AUTO_SCROLL_MAX_SPEED
    }

    function autoScrollStep() {
      const grid = document.querySelector<HTMLElement>('.slot-adjust-grid')
      if (grid) {
        const rect = grid.getBoundingClientRect()
        let dx = 0
        let dy = 0
        if (lastPointer.x < rect.left + AUTO_SCROLL_EDGE_PX) dx = -edgeScrollSpeed(lastPointer.x - rect.left)
        else if (lastPointer.x > rect.right - AUTO_SCROLL_EDGE_PX) dx = edgeScrollSpeed(rect.right - lastPointer.x)
        if (lastPointer.y < rect.top + AUTO_SCROLL_EDGE_PX) dy = -edgeScrollSpeed(lastPointer.y - rect.top)
        else if (lastPointer.y > rect.bottom - AUTO_SCROLL_EDGE_PX) dy = edgeScrollSpeed(rect.bottom - lastPointer.y)
        if (dx !== 0) grid.scrollLeft += dx
        if (dy !== 0) grid.scrollTop += dy
      }
      autoScrollRafId = window.requestAnimationFrame(autoScrollStep)
    }

    function cleanup() {
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
      window.removeEventListener('keydown', handleWindowKeyDown)
      if (autoScrollRafId !== null) {
        window.cancelAnimationFrame(autoScrollRafId)
        autoScrollRafId = null
      }
    }

    function cancel(clearPreview: boolean) {
      const state = teacherDragMoveRef.current
      if (!state) return
      if (state.timer !== null) window.clearTimeout(state.timer)
      cleanup()
      teacherDragMoveRef.current = null
      if (clearPreview) {
        setDraggingTeacherLabel(null)
        setIsDragMoveActive(false)
      }
    }

    function handleWindowMouseMove(event: MouseEvent) {
      lastPointer.x = event.clientX
      lastPointer.y = event.clientY
      const state = teacherDragMoveRef.current
      if (!state || state.armed) return // 掴んだ後の追従は CursorFollowPreview が担当する。
      if (Math.abs(event.clientX - state.startX) > PRE_ARM_CANCEL_PX || Math.abs(event.clientY - state.startY) > PRE_ARM_CANCEL_PX) {
        cancel(false)
      }
    }

    function handleWindowMouseUp(event: MouseEvent) {
      const state = teacherDragMoveRef.current
      if (!state) return
      const wasArmed = state.armed
      cancel(false)
      if (!wasArmed) return // 長押し未成立 = ただのクリック。通常の onClick(机選択)に委ねる。

      // ドロップ確定後に発火する click は無視させる(掴んだ机で講師メニューが開くのを防ぐ)。
      suppressNextTeacherClickRef.current = true
      window.setTimeout(() => { suppressNextTeacherClickRef.current = false }, 0)

      setIsDragMoveActive(false)
      setDraggingTeacherLabel(null)

      const dropTarget = document.elementFromPoint(event.clientX, event.clientY)
      const dropCell = dropTarget?.closest<HTMLElement>('.sa-teacher[data-cell-id]') ?? null
      if (!dropCell) {
        setStatusMessage('講師の移動をキャンセルしました。')
        return
      }
      const targetCellId = dropCell.dataset.cellId ?? ''
      const targetDeskIndex = Number(dropCell.dataset.deskIndex)
      if (!targetCellId || Number.isNaN(targetDeskIndex)) {
        setStatusMessage('講師の移動をキャンセルしました。')
        return
      }
      // 同一コマ限定: 別コマの講師セルへ離してもキャンセル扱いにする。
      if (targetCellId !== cellId) {
        setStatusMessage('講師は同じコマ内の机へのみ移動できます。')
        return
      }
      // spec-template-behavior Q26-5（第 1 段 (B)）: 保留（2 行）の机への講師 D&D の着地は不可。
      if (resolveTemplatePendingDeskAt(cellId, targetDeskIndex)) {
        setStatusMessage(TEMPLATE_PENDING_MESSAGES.teacherLocked)
        return
      }

      // どちらかの机に生徒がいれば「講師だけ入替 / 生徒ごと席入替」の選択モーダルを出す(オーナー確定 2026-07-21)。
      // 生徒がいなければ両者は同結果なのでモーダルを出さず従来どおり講師だけ入替で確定する(無駄なクリックを避ける)。
      const dropSourceCell = cells.find((cell) => cell.id === cellId)
      if (teacherMoveInvolvesStudents(dropSourceCell, deskIndex, targetDeskIndex)) {
        setPendingTeacherSeatMove({ cellId, sourceDeskIndex: deskIndex, targetDeskIndex })
        return
      }

      const result = computeTeacherMove({
        weeks,
        weekIndex,
        cellId,
        sourceDeskIndex: deskIndex,
        targetDeskIndex,
        teachers,
      })
      if (result.status !== 'moved') {
        if (result.status === 'blocked') setStatusMessage(result.message)
        return
      }
      commitWeeks(result.nextWeeks, weekIndex, cellId, targetDeskIndex)
      setStatusMessage(result.message)
    }

    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const wasArmed = teacherDragMoveRef.current?.armed ?? false
      cancel(true)
      if (wasArmed) setStatusMessage('講師の移動をキャンセルしました。')
    }

    const timer = window.setTimeout(() => {
      const state = teacherDragMoveRef.current
      if (!state) return
      state.timer = null
      state.armed = true
      window.getSelection?.()?.removeAllRanges()
      setDraggingTeacherLabel(sourceTeacherName)
      setIsDragMoveActive(true)
      if (autoScrollRafId === null) autoScrollRafId = window.requestAnimationFrame(autoScrollStep)
    }, DRAG_LONG_PRESS_MS)

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    window.addEventListener('keydown', handleWindowKeyDown)

    teacherDragMoveRef.current = {
      timer,
      armed: false,
      startX: clientX,
      startY: clientY,
      cleanup,
    }
  }

  // 講師D&Dの選択モーダルで「講師だけ入替(teacher)」/「生徒ごと席入替(seat)」を選んだときに実移動を確定する。
  const executePendingTeacherMove = (swapMode: 'teacher' | 'seat') => {
    const pending = pendingTeacherSeatMove
    if (!pending) return
    setPendingTeacherSeatMove(null)
    const result = computeTeacherMove({
      weeks,
      weekIndex,
      cellId: pending.cellId,
      sourceDeskIndex: pending.sourceDeskIndex,
      targetDeskIndex: pending.targetDeskIndex,
      teachers,
      swapMode,
    })
    if (result.status !== 'moved') {
      if (result.status === 'blocked') setStatusMessage(result.message)
      return
    }
    commitWeeks(result.nextWeeks, weekIndex, pending.cellId, pending.targetDeskIndex)
    setStatusMessage(result.message)
  }

  const cancelPendingTeacherMove = () => {
    if (!pendingTeacherSeatMove) return
    setPendingTeacherSeatMove(null)
    setStatusMessage('講師の移動をキャンセルしました。')
  }

  const handleStartMove = () => {
    if (!menuStudent || !studentMenu) return // menuStudent は studentMenu の席から引くので、menuStudent があれば studentMenu もある。
    setSelectedStudentId(menuStudent.student.id)
    // メニューを開いた席を移動元として覚える（同じ id の授業が同じ日の別の時限にあっても、この席の授業を動かす・INV-02 / INV-11）。
    setSelectedStudentSeat({ cellId: studentMenu.cellId, deskIndex: studentMenu.deskIndex, studentIndex: studentMenu.studentIndex })
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    setIsMakeupStockOpen(false)
    setIsLectureStockOpen(false)
    setStockPanelsRestoreState(null)
    setStudentMenu(null)
    setStatusMessage(`${resolveBoardStudentDisplayName(menuStudent.student.name)} を選択しました。移動先セルを左クリックしてください。（移動先に生徒がいる場合は入れ替えます）`)
  }

  const handleOpenAddExistingStudent = () => {
    if (!studentMenu || !emptyMenuContext) return
    if (emptyMenuContext.statusEntry?.status === 'attended') {
      setStatusMessage('出席セルには既存生徒を追加できません。出席解除してから操作してください。')
      return
    }
    if (addableStudents.length === 0) {
      setStatusMessage('追加できる在籍生徒が見つかりませんでした。')
      return
    }

    const defaultStudent = addableStudents[0]?.student ?? null
    const defaultSubjects = getSelectableSubjectsForStudent(defaultStudent, emptyMenuContext.cell.dateKey)
    setAddExistingStudentDraft({
      studentId: defaultStudent?.id ?? '',
      subject: defaultSubjects[0] ?? editableSubjects[0],
      lessonType: 'regular',
      noteSuffix: '',
      specialSessionId: addableSpecialSessions[0]?.id ?? '',
    })
    setStudentMenu({ ...studentMenu, mode: 'add' })
    setStatusMessage('生徒追加メニューを開きました。')
  }

  const handleSaveAddedStudent = () => {
    if (!studentMenu || studentMenu.mode !== 'add' || !emptyMenuContext || !addExistingStudentDraft) return

    const managedStudent = students.find((student) => student.id === addExistingStudentDraft.studentId)
    if (!managedStudent) {
      setStatusMessage('追加対象の生徒が見つかりませんでした。')
      return
    }

    if (addExistingStudentDraft.lessonType === 'special' && !addExistingStudentDraft.specialSessionId) {
      setStatusMessage('講習を追加するには特別講習を選択してください。')
      return
    }

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    // INV-02 / INV-06（オーナー指示 2026-10-27・tp-63）: 休日（休校）のコマには追加しない（メニューは休日では開かないが、
    // 開いている間に休日になった場合の保険）。判定は開校ルール適用後のセル（emptyMenuContext は cells から引く）。
    const closedDayPlacementBlock = resolveClosedDayStudentPlacementBlock(emptyMenuContext.cell)
    if (closedDayPlacementBlock) {
      setStatusMessage(closedDayPlacementBlock)
      return
    }

    if (targetDesk.lesson?.studentSlots[studentMenu.studentIndex]) {
      setStatusMessage('この生徒マスにはすでに生徒が入っています。')
      return
    }
    if (hasMemoInStudentSlot(targetDesk, studentMenu.studentIndex)) {
      setStatusMessage('この生徒マスにはメモがあります。メモを削除してから追加してください。')
      return
    }

    const duplicateStudent = findDuplicateStudentInCell(targetCell, managedStudent.id)
    if (duplicateStudent) {
      setStatusMessage(`同コマにすでに${resolveBoardStudentDisplayName(duplicateStudent.name)}が組まれているため追加できません。`)
      return
    }

    // 「後から出席可能に変更」(2026-07-18): 出席不可提出コマへの手動追加も確認ダイアログ承認で黄色化する。
    const reopenTargets = confirmReopenForPlacements([{
      managedStudentId: managedStudent.id,
      displayName: resolveBoardStudentDisplayName(getStudentDisplayName(managedStudent)),
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
    }])
    if (!reopenTargets) {
      setStatusMessage('出席不可コマへの追加を取りやめました。')
      return
    }

    const studentName = getStudentDisplayName(managedStudent)
    const grade = resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey))
    const nextStudent: StudentEntry = {
      id: createStudentId(targetCell.id, studentMenu.deskIndex, studentMenu.studentIndex),
      name: studentName,
      managedStudentId: managedStudent.id,
      grade,
      birthDate: managedStudent.birthDate,
      subject: addExistingStudentDraft.subject,
      lessonType: addExistingStudentDraft.lessonType,
      teacherType: 'normal',
      // 授業時間(90/60/45分)を持てる区分。振替は 2026-08-01 に追加(オーナー要望)。体験のみ対象外。
      noteSuffix: resolveLessonMinutesNoteSuffix(addExistingStudentDraft.lessonType, addExistingStudentDraft.noteSuffix),
      manualAdded: true,
      specialSessionId: addExistingStudentDraft.lessonType === 'special' ? addExistingStudentDraft.specialSessionId : undefined,
      specialStockSource: addExistingStudentDraft.lessonType === 'special' ? 'manual' : undefined,
    }

    if (!targetDesk.lesson) {
      targetDesk.lesson = {
        id: `${targetCell.id}_desk_${studentMenu.deskIndex + 1}_manual`,
        studentSlots: [null, null],
      }
    }
    targetDesk.lesson.studentSlots[studentMenu.studentIndex] = nextStudent

    const nextManualLectureStockCounts = manualLectureStockCounts
    const nextManualLectureStockOrigins = manualLectureStockOrigins

    if (addExistingStudentDraft.lessonType === 'special') {
      const session = specialSessions.find((entry) => entry.id === addExistingStudentDraft.specialSessionId)
      if (!session) {
        setStatusMessage('選択した特別講習が見つかりませんでした。')
        return
      }
    }

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      fallbackLectureStockStudents,
    )
    if (reopenTargets.length > 0) onApplyReopenedSlots?.(reopenTargets)
    setAddExistingStudentDraft(null)
    setStatusMessage(
      addExistingStudentDraft.lessonType === 'special'
        ? `${studentName} を講習として追加しました。未消化講習数は増やしません。`
        : `${studentName} を ${lessonTypeLabels[addExistingStudentDraft.lessonType]} として追加しました。`,
    )
  }

  const handleCloseEdit = () => {
    if (!studentMenu) return
    setEditStudentDraft(null)
    setAddExistingStudentDraft(null)
    setTrialStudentDraft(null)
    setStudentMenu({ ...studentMenu, mode: menuStudent ? 'root' : 'empty' })
  }

  const handleOpenTrialStudent = () => {
    if (!studentMenu || !emptyMenuContext) return
    setTrialStudentDraft({ name: '', grade: '中1', subject: '英' })
    setStudentMenu({ ...studentMenu, mode: 'trial' })
  }

  const handleOpenStudentEdit = () => {
    if (!studentMenu || !menuStudent) return
    setEditStudentDraft({
      subject: menuStudent.student.subject,
      lessonType: menuStudent.student.lessonType,
      teacherType: menuStudent.student.teacherType,
      noteSuffix: normalizeRegularLessonNote(menuStudent.student.noteSuffix),
    })
    setStudentMenu({ ...studentMenu, mode: 'edit' })
  }

  const handleSaveTrialStudent = () => {
    if (!studentMenu || studentMenu.mode !== 'trial' || !emptyMenuContext || !trialStudentDraft) return
    if (!trialStudentDraft.name.trim()) {
      setStatusMessage('名前を入力してください。')
      return
    }

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    // INV-02 / INV-06（オーナー指示 2026-10-27・tp-63）: 休日（休校）のコマには追加しない（メニューは休日では開かないが、
    // 開いている間に休日になった場合の保険）。判定は開校ルール適用後のセル（emptyMenuContext は cells から引く）。
    const closedDayPlacementBlock = resolveClosedDayStudentPlacementBlock(emptyMenuContext.cell)
    if (closedDayPlacementBlock) {
      setStatusMessage(closedDayPlacementBlock)
      return
    }

    if (targetDesk.lesson?.studentSlots[studentMenu.studentIndex]) {
      setStatusMessage('この生徒マスにはすでに生徒が入っています。')
      return
    }
    if (hasMemoInStudentSlot(targetDesk, studentMenu.studentIndex)) {
      setStatusMessage('この生徒マスにはメモがあります。メモを削除してから追加してください。')
      return
    }

    const nextStudent: StudentEntry = {
      id: createStudentId(targetCell.id, studentMenu.deskIndex, studentMenu.studentIndex),
      name: trialStudentDraft.name.trim(),
      grade: trialStudentDraft.grade,
      subject: trialStudentDraft.subject,
      lessonType: 'trial',
      teacherType: 'normal',
      manualAdded: true,
    }

    if (!targetDesk.lesson) {
      targetDesk.lesson = {
        id: `${targetCell.id}_desk_${studentMenu.deskIndex + 1}_manual`,
        studentSlots: [null, null],
      }
    }
    targetDesk.lesson.studentSlots[studentMenu.studentIndex] = nextStudent

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
    )
    setTrialStudentDraft(null)
    setStatusMessage(`${trialStudentDraft.name.trim()} を体験授業として追加しました。`)
  }

  const handleConfirmEdit = () => {
    if (!studentMenu || !menuStudent || !editStudentDraft) return

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetStudent = targetDesk?.lesson?.studentSlots[studentMenu.studentIndex]
    if (!targetCell || !targetStudent) return

    if (targetStudent.lessonType === 'special' || editStudentDraft.lessonType === 'special') {
      setStatusMessage('講習授業はコマ表から編集できません。生徒日程表で登録解除して内容を直し、再登録してください。')
      return
    }

    // INV-03／INV-06: 区分を振替へ変えたら未消化を消化しない印と元の授業の抑止を積む(applyStudentEditDraft / applyStudentEdit の注記)。
    const edited = applyStudentEdit({
      student: targetStudent,
      draft: editStudentDraft,
      cellDateKey: targetCell.dateKey,
      cellSlotNumber: targetCell.slotNumber,
      suppressedRegularLessonOccurrences,
      suppressedMakeupOrigins,
      resolveStockId: resolveBoardStudentStockId,
      stampOrigin: templateDiffApplyEnabled,
    })
    targetDesk.lesson!.studentSlots[studentMenu.studentIndex] = edited.student

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      edited.suppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      edited.suppressedRegularLessonOccurrences,
    )
    setStatusMessage(`${resolveBoardStudentDisplayName(menuStudent.student.name)} の情報を更新しました。`)
  }

  const handleSaveMemo = () => {
    if (!studentMenu || studentMenu.mode !== 'memo') return

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    if (targetDesk.lesson?.studentSlots[studentMenu.studentIndex]) {
      setStatusMessage('この生徒マスにはすでに生徒が入っています。')
      return
    }

    const normalizedMemo = memoDraft.replace(/\r\n/g, '\n').trim()
    const nextMemoSlots: [string | null, string | null] = targetDesk.memoSlots ? [...targetDesk.memoSlots] as [string | null, string | null] : [null, null]
    nextMemoSlots[studentMenu.studentIndex] = normalizedMemo || null
    targetDesk.memoSlots = nextMemoSlots.some((value) => value) ? nextMemoSlots : undefined

    commitWeeks(nextWeeks, weekIndex, studentMenu.cellId, studentMenu.deskIndex)
    setMemoDraft(normalizedMemo)
    setStatusMessage(normalizedMemo
      ? `${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, studentMenu.deskIndex)} のメモを保存しました。`
      : `${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, studentMenu.deskIndex)} のメモを削除しました。`)
  }

  // selection = null は従来どおりの「表示週まるごと」出力(exportBoardPdf・無改変の経路)。
  const runPrintPdf = async (selection: BoardPrintSelection | null) => {
    if (!boardExportRef.current) {
      setStatusMessage('PDF出力対象が見つかりませんでした。')
      return
    }

    try {
      setIsPrintingPdf(true)
      setBusyOverlayMessage('PDF出力中… しばらくお待ちください')
      // 部分選択のときはタイトル(＝ファイル名)を残した曜日・時限で組む(確認リスト p-2・2026-09-12)。
      // 全選択・従来経路は週タイトルのまま。
      const printTitle = selection
        ? buildBoardPrintTitle(weekScheduleTitle, buildBoardPrintGrid(cells), selection)
        : weekScheduleTitle
      const params = {
        element: boardExportRef.current,
        fileName: `${printTitle}.pdf`,
        title: printTitle,
      }
      if (selection) await exportBoardPdfSelection(params, selection)
      else await exportBoardPdf(params)
      setStatusMessage(selection && !selection.isFullSelection
        ? `コマ表を PDF 出力しました（選択 ${selection.selectedCellCount} コマ）。`
        : 'コマ表を PDF 出力しました。')
    } catch (error) {
      setStatusMessage(`PDF出力に失敗しました: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setIsPrintingPdf(false)
      setBusyOverlayMessage(null)
    }
  }

  const handlePrintPdf = async () => {
    if (boardPrintSelectionEnabled) {
      setIsBoardPrintSelectionOpen(true)
      return
    }
    await runPrintPdf(null)
  }

  const handleCopyDistributionUrl = async () => {
    if (!onCopyDistributionUrl) {
      setStatusMessage('配布用URLを作成できません。')
      return
    }

    setDistributionQrModal({ url: '', svg: '', isLoading: true })
    try {
      const url = await onCopyDistributionUrl()
      setDistributionQrModal({ url, svg: generateQrSvg(url, 220), isLoading: false })
      setStatusMessage(`配布用URLをコピーしました: ${url}`)
    } catch (error) {
      setDistributionQrModal(null)
      setStatusMessage(`配布用URLの作成に失敗しました: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const handleOpenStudentSchedule = () => {
    if (studentScheduleWindowRef.current && !studentScheduleWindowRef.current.closed) {
      setStatusMessage('生徒日程は別タブで表示中です。')
      studentScheduleWindowRef.current.focus()
      return
    }

    const storedRange = normalizeScheduleRange(
      readStoredScheduleRange('student', scheduleFallbackStartDate, scheduleFallbackEndDate, classroomStorageKey),
      scheduleFallbackStartDate,
      scheduleFallbackEndDate,
    )
    setStudentScheduleRange(storedRange)
    const scheduleBoardWeeks = buildBoardWeeksForScheduleRange(storedRange)

    const nextWindow = openStudentScheduleHtml({
      cells: buildScheduleCellsForRange({
        range: storedRange,
        fallbackStartDate: scheduleFallbackStartDate,
        fallbackEndDate: scheduleFallbackEndDate,
        classroomSettings,
        teachers,
        students,
        regularLessons,
        boardWeeks: scheduleBoardWeeks,
        suppressedRegularLessonOccurrences,
        boardOnly: scheduleBoardOnlyEnabled,
      }),
      students,
      regularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      teachers,
      scheduleCountAdjustments,
      defaultStartDate: storedRange.startDate,
      defaultEndDate: storedRange.endDate,
      defaultPeriodValue: storedRange.periodValue,
      defaultPersonId: storedRange.personId,
      titleLabel: formatWeeklyScheduleTitle(storedRange.startDate, storedRange.endDate),
      classroomSettings,
      classroomStorageKey,
      classroomName: classroomName ?? '',
      optionFieldEnabled: studentScheduleOptionFieldEnabled,
      outstandingAbsences: outstandingAbsenceEntries,
      outstandingMakeupOrigins: outstandingMakeupOriginEntries,
      boardBasedPlannedCountEnabled,
      scheduleDndEnabled: scheduleDndMoveEnabled,
      lessonHistoryEnabled,
      periodBands: specialSessions,
      specialSessions,
      groupClassEntries,
      targetWindow: studentScheduleWindowRef.current,
    })
    if (!nextWindow) return
    studentScheduleWindowRef.current = nextWindow
    getSchedulePopupRuntimeWindow().__lessonScheduleStudentWindow = nextWindow
    setIsStudentScheduleOpen(true)
    setStatusMessage('生徒日程は別タブで表示中です。')
  }

  const handleOpenTeacherSchedule = () => {
    if (teacherScheduleWindowRef.current && !teacherScheduleWindowRef.current.closed) {
      setStatusMessage('講師日程は別タブで表示中です。')
      teacherScheduleWindowRef.current.focus()
      return
    }

    const storedRange = normalizeScheduleRange(
      readStoredScheduleRange('teacher', scheduleFallbackStartDate, scheduleFallbackEndDate, classroomStorageKey),
      scheduleFallbackStartDate,
      scheduleFallbackEndDate,
    )
    setTeacherScheduleRange(storedRange)
    const scheduleBoardWeeks = buildBoardWeeksForScheduleRange(storedRange)

    const nextWindow = openTeacherScheduleHtml({
      cells: buildScheduleCellsForRange({
        range: storedRange,
        fallbackStartDate: scheduleFallbackStartDate,
        fallbackEndDate: scheduleFallbackEndDate,
        classroomSettings,
        teachers,
        students,
        regularLessons,
        boardWeeks: scheduleBoardWeeks,
        suppressedRegularLessonOccurrences,
        boardOnly: scheduleBoardOnlyEnabled,
      }),
      teachers,
      students,
      regularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      defaultStartDate: storedRange.startDate,
      defaultEndDate: storedRange.endDate,
      defaultPeriodValue: storedRange.periodValue,
      defaultPersonId: storedRange.personId,
      titleLabel: formatWeeklyScheduleTitle(storedRange.startDate, storedRange.endDate),
      classroomSettings,
      classroomStorageKey,
      classroomName: classroomName ?? '',
      periodBands: specialSessions,
      specialSessions,
      groupClassEntries,
      targetWindow: teacherScheduleWindowRef.current,
    })
    if (!nextWindow) return
    teacherScheduleWindowRef.current = nextWindow
    getSchedulePopupRuntimeWindow().__lessonScheduleTeacherWindow = nextWindow
    setIsTeacherScheduleOpen(true)
    setStatusMessage('講師日程は別タブで表示中です。')
  }

  // 出欠付与(休み/振無休/出席)の操作ログ detail。★上書きで消える出欠記録(displaced)も残す:
  // 「休」の席へ別生徒を入れて出席にすると前の生徒の「休」表示が消える(2026-09-04 の調査で実在)。
  // 誰の記録が消えたかを後から追えるようにする。
  const buildStatusMarkDetail = (
    student: StudentEntry,
    cell: SlotCell,
    status: StudentStatusKind,
    displaced: StudentStatusEntry | null,
  ) => ({
    action: status,
    studentName: resolveBoardStudentDisplayName(student.name),
    managedStudentId: student.managedStudentId ?? '',
    subject: student.subject,
    lessonType: student.lessonType ?? '',
    dateKey: cell.dateKey,
    slotNumber: cell.slotNumber,
    makeupSourceDate: student.makeupSourceDate ?? '',
    ...(displaced ? {
      displacedStudentName: resolveBoardStudentDisplayName(displaced.name),
      displacedStatus: displaced.status,
      displacedSubject: displaced.subject,
    } : {}),
  })

  const handleStoreStudent = () => {
    if (!studentMenu || !menuStudent) return

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetLesson = targetDesk?.lesson
    if (!targetDesk || !targetLesson) return

    removeStudentFromDeskLesson(targetDesk, studentMenu.studentIndex)

    if (menuStudent.student.lessonType === 'special') {
      if (menuStudent.student.specialStockSource !== 'session') {
        commitWeeks(
          nextWeeks,
          weekIndex,
          studentMenu.cellId,
          studentMenu.deskIndex,
          classroomSettings.holidayDates,
          classroomSettings.forceOpenDates,
          manualMakeupAdjustments,
          suppressedMakeupOrigins,
          fallbackMakeupStudents,
          manualLectureStockCounts,
          manualLectureStockOrigins,
          fallbackLectureStockStudents,
        )
        setStatusMessage(`${resolveBoardStudentDisplayName(menuStudent.student.name)} の手動追加講習を盤面から外しました。未消化講習には戻しません。`)
        if (selectedStudentId === menuStudent.student.id) {
          setSelectedStudentId(null)
        }
        return
      }

      const lectureStudentKey = resolveLectureStockStudentKey(menuStudent.student, managedStudentByAnyName, resolveBoardStudentDisplayName)
      const lectureStockKey = buildLectureStockKey(lectureStudentKey, menuStudent.student.subject, menuStudent.student.specialSessionId)
      const nextManualLectureStockCounts = appendLectureStockCount(manualLectureStockCounts, lectureStockKey)
      const nextManualLectureStockOrigins = appendManualLectureStockOrigin(manualLectureStockOrigins, lectureStockKey, {
        displayName: resolveBoardStudentDisplayName(menuStudent.student.name),
        sessionId: menuStudent.student.specialSessionId,
        originDateKey: menuStudent.student.makeupSourceDate ?? targetCell.dateKey,
        originSlotNumber: parseOriginSlotNumber(menuStudent.student.makeupSourceLabel) ?? targetCell.slotNumber,
      })
      const nextFallbackLectureStockStudents = managedStudentByAnyName.get(menuStudent.student.name)
        ? fallbackLectureStockStudents
        : {
            ...fallbackLectureStockStudents,
            [lectureStockKey]: {
              displayName: resolveBoardStudentDisplayName(menuStudent.student.name),
              subject: menuStudent.student.subject,
            },
          }

      commitWeeks(
        nextWeeks,
        weekIndex,
        studentMenu.cellId,
        studentMenu.deskIndex,
        classroomSettings.holidayDates,
        classroomSettings.forceOpenDates,
        manualMakeupAdjustments,
        suppressedMakeupOrigins,
        fallbackMakeupStudents,
        nextManualLectureStockCounts,
        nextManualLectureStockOrigins,
        nextFallbackLectureStockStudents,
      )
      recordOperationEvent('lesson-store', {
        studentName: resolveBoardStudentDisplayName(menuStudent.student.name),
        managedStudentId: menuStudent.student.managedStudentId ?? '',
        subject: menuStudent.student.subject,
        lessonType: 'special',
        dateKey: targetCell.dateKey,
        slotNumber: targetCell.slotNumber,
        sessionId: menuStudent.student.specialSessionId ?? '',
      })
      setStatusMessage(`${resolveBoardStudentDisplayName(menuStudent.student.name)} を未消化講習へ戻しました。`)
      if (selectedStudentId === menuStudent.student.id) {
        setSelectedStudentId(null)
      }
      return
    }

    const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(suppressedRegularLessonOccurrences, resolveRemovedLessonOccurrenceKeys(menuStudent.student, targetCell.dateKey, targetCell.slotNumber))
    // 台帳と振替の抑止は純関数 computeStoredLessonMakeupLedgers（2026-11-07 に挙動不変で切り出し・INV-06。科目だけ編集したテンプレの授業はテンプレの科目の抑止も）。
    const { stockKey, storeOriginDate, nextManualMakeupAdjustments, nextSuppressedMakeupOrigins } = computeStoredLessonMakeupLedgers({
      student: menuStudent.student,
      cellDateKey: targetCell.dateKey,
      cellSlotNumber: targetCell.slotNumber,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      makeupOriginDatesByKey,
      resolveStockId: resolveBoardStudentStockId,
    })
    const managedStudent = managedStudentByAnyName.get(menuStudent.student.name)
    const nextFallbackMakeupStudents = managedStudent
      ? fallbackMakeupStudents
      : {
          ...fallbackMakeupStudents,
          [stockKey]: {
            studentName: menuStudent.student.name,
            displayName: resolveBoardStudentDisplayName(menuStudent.student.name),
            subject: menuStudent.student.subject,
          },
        }

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      nextManualMakeupAdjustments,
      nextSuppressedMakeupOrigins,
      nextFallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
    )
    recordOperationEvent('lesson-store', {
      studentName: resolveBoardStudentDisplayName(menuStudent.student.name),
      managedStudentId: menuStudent.student.managedStudentId ?? '',
      subject: menuStudent.student.subject,
      lessonType: menuStudent.student.lessonType ?? '',
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
      storedOriginDate: storeOriginDate ?? '',
    })
    setStatusMessage(`${resolveBoardStudentDisplayName(menuStudent.student.name)} を未消化振替へ戻しました。`)
    if (selectedStudentId === menuStudent.student.id) {
      setSelectedStudentId(null)
    }
  }

  // 「休み」の本体。席(セル・机・生徒枠)を引数で受ける: メニュー(handleMarkStudentAbsent)と、保護者からの休み連絡の
  // 自動処理(parentAbsenceRequest)が**同じ 1 本**を通る(会計 INV-06 の経路を分散させない)。表示中の週(weekIndex)が対象。
  // 戻り値: 席が見つからなければ null。makeupStock は未消化振替へ戻したときの在庫キーと振替元日付(講習コマは null)。
  const markStudentAbsentAt = (seat: ParentAbsenceTarget): { makeupStock: { stockKey: string; originDate: string; originSlotNumber: number | null } | null } | null => {
    // 本体（席の記録化・台帳の積み方・抑止の解除）は純関数 computeStudentAbsentMark（2026-11-07 に挙動不変で抽出・確認リストの「準備する」と共有）。
    const result = computeStudentAbsentMark({
      weeks,
      weekIndex,
      seat,
      manualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      suppressedRegularLessonOccurrences,
      ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
      managedStudentByAnyName,
      resolveDisplayName: resolveBoardStudentDisplayName,
      resolveStockId: resolveBoardStudentStockId,
      templateOriginRules: templateDiffApplyEnabled,
    })
    if (!result) return null
    const { targetCell, targetStudent, displacedStatusEntry, ledgers } = result

    if (result.kind === 'lecture-kept' || result.kind === 'lecture-returned') {
      commitWeeks(
        result.nextWeeks,
        weekIndex,
        seat.cellId,
        seat.deskIndex,
        classroomSettings.holidayDates,
        classroomSettings.forceOpenDates,
        ledgers.manualMakeupAdjustments,
        suppressedMakeupOrigins,
        ledgers.fallbackMakeupStudents,
        ledgers.manualLectureStockCounts,
        ledgers.manualLectureStockOrigins,
        ledgers.fallbackLectureStockStudents,
      )
      if (result.kind === 'lecture-kept') {
        recordOperationEvent('status-mark', { ...buildStatusMarkDetail(targetStudent, targetCell, 'absent', displacedStatusEntry), lectureStockReturned: false })
        setStatusMessage(`${resolveBoardStudentDisplayName(targetStudent.name)} を休みにしました。講習期間が特定できないため未消化講習には戻していません。`)
        return { makeupStock: null }
      }
      recordOperationEvent('status-mark', { ...buildStatusMarkDetail(targetStudent, targetCell, 'absent', displacedStatusEntry), lectureStockReturned: true })
      setStatusMessage(`${resolveBoardStudentDisplayName(targetStudent.name)} を休みにし、未消化講習へ戻しました。`)
      return { makeupStock: null }
    }

    commitWeeks(
      result.nextWeeks,
      weekIndex,
      seat.cellId,
      seat.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      ledgers.manualMakeupAdjustments,
      ledgers.suppressedMakeupOrigins,
      ledgers.fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      ledgers.suppressedRegularLessonOccurrences,
    )
    recordOperationEvent('status-mark', buildStatusMarkDetail(targetStudent, targetCell, 'absent', displacedStatusEntry))
    setStatusMessage(`${resolveBoardStudentDisplayName(targetStudent.name)} を休みにし、未消化振替へ戻しました。`)
    // 振替元は日付と**時限**の両方を返す。素の日付だけだと、同じ日に同じ科目の元コマが 2 つあるとき先頭の時限に当たり、
    // 置いた振替の「元の通常授業」表示と lessonLinks の紐付けが別コマを指す(2026-07-31 の時限単位化・INV-06/INV-11)。
    // 選択トークンへの変換は、在庫行自身の値で作る resolveRemainingOriginToken に任せる(ここで buildOriginToken しない)。
    return {
      makeupStock: {
        stockKey: result.makeupStock!.stockKey,
        originDate: resolveOriginalRegularDate(targetStudent, targetCell.dateKey),
        originSlotNumber: result.makeupStock!.originSlotNumber,
      },
    }
  }

  const handleMarkStudentAbsent = () => {
    if (!studentMenu || !menuStudent) return
    markStudentAbsentAt(studentMenu)
  }

  // 「振無休」の本体(markStudentAbsentAt と同じ理由で席を引数に取る)。席が見つからなければ false。
  const markStudentAbsentNoMakeupAt = (seat: ParentAbsenceTarget): boolean => {
    const nextWeeks = cloneWeeksForActiveWeek(weeks, weekIndex)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === seat.cellId)
    const targetDesk = targetCell?.desks[seat.deskIndex]
    const targetLesson = targetDesk?.lesson
    const targetStudent = targetLesson?.studentSlots[seat.studentIndex]
    if (!targetCell || !targetDesk || !targetStudent) return false

    const absentNoMakeupStatusEntry = buildStudentStatusEntry(targetStudent, targetCell, targetDesk, 'absent-no-makeup')
    // Issue #57(INV-06): 上書きで消える前の生徒の出欠記録を台帳へ確定(handleMarkStudentAbsent と同じ防御)。
    const displacedStatusEntry = targetDesk.statusSlots?.[seat.studentIndex] ?? null
    const displacedLedgers = displacedStatusEntry
      ? materializeDisplacedStatusEntryIntoLedgers({
          statusEntry: displacedStatusEntry,
          manualMakeupAdjustments,
          fallbackMakeupStudents,
          ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
          managedStudentByAnyName,
          resolveDisplayName: resolveBoardStudentDisplayName,
          resolveStockId: resolveBoardStudentStockId,
        })
      : { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false }
    removeStudentFromDeskLesson(targetDesk, seat.studentIndex)
    setDeskStudentStatus(targetDesk, seat.studentIndex, absentNoMakeupStatusEntry)

    const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(
      suppressedRegularLessonOccurrences,
      resolveSuppressedRegularLessonOccurrenceKeys(targetStudent, targetCell.dateKey, targetCell.slotNumber, { templateOriginRules: templateDiffApplyEnabled }),
    )

    commitWeeks(
      nextWeeks,
      weekIndex,
      seat.cellId,
      seat.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      displacedLedgers.manualMakeupAdjustments,
      suppressedMakeupOrigins,
      displacedLedgers.fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
    )
    recordOperationEvent('status-mark', buildStatusMarkDetail(targetStudent, targetCell, 'absent-no-makeup', displacedStatusEntry))
    setStatusMessage(`${resolveBoardStudentDisplayName(targetStudent.name)} を振無休にしました。`)
    return true
  }

  const handleMarkStudentAbsentNoMakeup = () => {
    if (!studentMenu || !menuStudent) return
    markStudentAbsentNoMakeupAt(studentMenu)
  }

  // --- 保護者からの休み連絡の自動処理(spec-parent-portal §0-5) -------------------------------------
  // App のモーダルで四択(休み/振無休/振替先を今決める)が選ばれると parentAbsenceRequest が届く。
  // 1) 対象日の週が表示中でなければ先にジャンプし(週が無ければ生成される)、次のレンダーで続きを行う。
  // 2) 席を純関数で探し、メニューと**同じ出欠処理**(markStudentAbsentAt / markStudentAbsentNoMakeupAt)を呼ぶ。
  // 3) 結果を必ず App へ返す(成功でも失敗でも)。App は結果を受けて一過性 state を消費(null)する(Issue #46 同型)。
  useEffect(() => {
    if (!shouldProcessParentAbsenceRequest(parentAbsenceRequest, processedParentAbsenceRequestIdRef.current)) return
    const request = parentAbsenceRequest!
    const finish = (ok: boolean, message: string) => {
      processedParentAbsenceRequestIdRef.current = request.requestId
      onParentAbsenceRequestProcessed?.({ requestId: request.requestId, messageId: request.messageId, action: request.action, studentId: request.studentId, dateKey: request.dateKey, slotNumber: request.slotNumber, lessonKind: request.lessonKind, ok, message })
    }
    // テンプレ編集中の cells はテンプレ用で、実日付の盤面ではない。出欠を書き込まない。
    if (isTemplateMode) {
      finish(false, 'テンプレート編集中は処理できません。編集を終了してから、もう一度選んでください。')
      return
    }
    const activeWeekCells = weeks[weekIndex] ?? []
    if (!activeWeekCells.some((cell) => cell.dateKey === request.dateKey)) {
      // ジャンプ済みなのに対象日が表示週に無い(休校日でセルが無い等)なら、無限に待たず失敗で返す。
      if (parentAbsenceJumpedRequestIdRef.current === request.requestId) {
        finish(false, PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE)
        return
      }
      parentAbsenceJumpedRequestIdRef.current = request.requestId
      // 移れたら、週が変わった次のレンダーでこの effect がもう一度走って続きを行う。移れなければ state が何も変わらず
      // 再実行されないので、ここで失敗として返す(返さないと App の保険タイマーまで「処理中…」のままになる)。
      if (!jumpToWeekByDate(request.dateKey)) finish(false, PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE)
      return
    }

    const resolution = resolveParentAbsenceTarget({
      cells: activeWeekCells,
      students,
      studentId: request.studentId,
      dateKey: request.dateKey,
      slotNumber: request.slotNumber,
      subject: request.subject,
      // 講習の連絡は講習の席だけ、それ以外は講習以外の席だけ(2026-11-03 §0-8・取り違え防止)。
      lessonKind: request.lessonKind,
      // spec-template-behavior Q31: 保留の下段にだけ居る生徒は自動処理せず一覧に残す（フラグ OFF は null＝従来どおり）。
      templatePendingDesks: activeTemplatePendingDesks,
    })
    if (!resolution.ok) {
      finish(false, resolution.reason === 'pending-lower-only' ? PARENT_ABSENCE_TARGET_PENDING_LOWER_MESSAGE : PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE)
      return
    }

    if (request.action === 'absent-no-makeup') {
      const applied = markStudentAbsentNoMakeupAt(resolution.target)
      finish(applied, applied ? '' : PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE)
      return
    }
    const applied = markStudentAbsentAt(resolution.target)
    if (!applied) {
      finish(false, PARENT_ABSENCE_TARGET_NOT_FOUND_MESSAGE)
      return
    }
    // 「振替先を今決める」: 休みで在庫へ戻したあと、在庫一覧(makeupStockEntries)が更新されたレンダーで配置モードへ入る。
    // 途中でキャンセルしても「休み＋未消化振替あり」で残る(連絡が消えない・オーナー確定 2026-09-18)。
    if (request.action === 'makeup-now' && applied.makeupStock) {
      setPendingParentMakeupPlacement(applied.makeupStock)
    }
    finish(true, '')
    // markStudentAbsentAt などは毎レンダー作り直されるクロージャ。deps に入れると毎レンダー再実行になるだけで、
    // 二重処理は processedParentAbsenceRequestIdRef と App 側の消費で防いでいる(teacherAutoAssignRequest と同じ作法)。
    // 値の deps(activeTemplatePendingDesks を含む)は漏らさない(regression-reviewer N-9(a)・Issue #72)。保留マップが変わって再実行されても
    // 処理済みの requestId は上の shouldProcessParentAbsenceRequest で弾かれるので無限ループにならない。
    // 下の disable が外しているのは上記のクロージャ(markStudentAbsentAt / markStudentAbsentNoMakeupAt / jumpToWeekByDate)だけ。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTemplatePendingDesks, isTemplateMode, onParentAbsenceRequestProcessed, parentAbsenceRequest, students, weekIndex, weeks])

  // --- 確認リストの「準備する」(2026-11-06 案 C 第 1 段・spec-developer-report §E-2-4・計画 docs/plan-2026-11-06-checklist-auto-prep.md) -----
  // 判断(断る・週を移る・置き場)は純関数 resolveChecklistPrepStep、置き方は applyChecklistPrepOps(体験・メモ・手で置く講師だけ＝在庫中立 INV-06・
  // 足すだけ INV-02)。ここは室長の操作と同じ commitWeeks を 1 回通すだけ(出自の印・Undo・保存ボタンは今どおり)。保存は自動でしない。
  // 第 2 段(§E-2-4-2・計画 docs/plan-2026-11-06-checklist-auto-prep-stage2.md・まず tp-64): 盤面の準備に続けて、テンプレへ確認用の生徒を登録し、
  // 手で保存するときと同じ handleSaveRegularLessonTemplateByDiff でテンプレを保存する(確認画面・保存前 PDF は出さない・サーバーへの保存はしない)。
  // 保存は盤面の準備が入った**次のレンダー**で行う(buildTemplateDiffSavePlan のクロージャが準備後の weeks を見るため)。後片づけ(kind: 'cleanup')も同じ 2 段。
  useEffect(() => {
    // 押した教室とコマ表の教室が違う・教室データの読み込みが済んでいない間は処理しない（消費もせず待つ。取りやめは App が教室切り替え・
    // boardMountKey で行う。この effect が取りやめより先に走っても前の教室で押した準備を置かない・INV-08・regression-reviewer 要確認 1）。
    if (!shouldProcessChecklistPrepRequest(checklistPrepRequest, processedChecklistPrepRequestIdRef.current, {
      classroomId: classroomStorageKey ?? null,
      isEditingStateLoaded: isEditingStateLoadedForActingClassroom,
    })) return
    const request = checklistPrepRequest!
    // facts(第119版・2026-11-07): 成功したとき、項目の文に差し込む準備の事実(いつ・どの机・誰)も返す。
    const finish = (ok: boolean, message: string, facts?: ChecklistPrepFacts) => {
      checklistPrepTemplatePhaseRef.current = null
      checklistPrepSequenceRef.current = null
      processedChecklistPrepRequestIdRef.current = request.requestId
      onChecklistPrepRequestProcessed?.({ requestId: request.requestId, ok, message, ...(facts ? { facts } : {}) })
    }
    const todayKey = toDateKey(new Date())
    const savedEffectiveStartDate = classroomSettings.regularLessonTemplate?.effectiveStartDate
    // 反映開始日は、テンプレ作成を開いたときの既定と同じ(差分反映の教室は「来週の月曜」か保存済みの反映日の遅い方)。
    const effectiveStartDate = templateDiffApplyEnabled
      ? resolveDefaultTemplateEffectiveStartDate({ todayKey, savedEffectiveStartDate })
      : (savedEffectiveStartDate || todayKey)
    // テンプレ保存の段(第 2 段): 見直し(教室・テンプレ編集中)→ 手で保存するときと同じ関数 → 結果の文。必ず finish する。
    const runChecklistPrepTemplatePhase = (phase: ChecklistPrepTemplatePhase) => {
      const blocked = resolveChecklistPrepTemplatePhaseBlock({ phaseClassroomId: phase.classroomId, classroomId: classroomStorageKey ?? null, isTemplateMode })
      if (blocked) {
        finish(false, buildChecklistPrepTemplateFailedMessage({ kind: phase.kind, reason: blocked, boardMessage: phase.boardMessage }))
        return
      }
      // INV-12: 手で保存するときと同じ重複ガード(同じコマに同じ生徒が 2 か所あるテンプレは保存しない)。テンプレを盤面の形にして当てる(取り込みと同じ)。
      const duplicates = findTemplateDuplicateStudents(buildTemplateBoardCells({ template: phase.template, teachers, students, deskCount: classroomSettings.deskCount }), (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName))
      if (duplicates.length > 0) {
        finish(false, buildChecklistPrepTemplateFailedMessage({ kind: phase.kind, reason: buildTemplateDuplicateStudentsMessage(duplicates, resolveBoardStudentDisplayName, (cell) => `${cell.dateLabel}曜 ${cell.slotLabel}`), boardMessage: phase.boardMessage }))
        return
      }
      let saved: ChecklistPrepTemplateSaveResult
      try {
        saved = handleSaveRegularLessonTemplateByDiff(phase.template)
      } catch (error) {
        finish(false, buildChecklistPrepTemplateFailedMessage({ kind: phase.kind, reason: error instanceof Error ? error.message : String(error), boardMessage: phase.boardMessage }))
        return
      }
      if (phase.kind === 'cleanup') {
        finish(true, buildChecklistPrepCleanupMessage({ removed: phase.removed, prepStudentsRemoved: phase.prepStudentsRemoved, templateRemoved: phase.templateRemoved, templateTeachersRemoved: phase.templateTeachersRemoved, templateSaved: { ...saved, effectiveStartDate: phase.template.effectiveStartDate, todayKey } }))
        return
      }
      // 第119版(2026-11-07・オーナー指示「など細かい事象説明は不要。今のシンプルにした文に、いつの誰を追記して」): 結果の文は 2 行だけ。
      // 確認用の生徒の名前はテンプレへの登録で決まるので、保存の後で facts に足して返す(項目の文へ差し込む)。
      finish(true, buildChecklistPrepDoneMessage({ slot: phase.facts.slot, templateSaved: true }), completeChecklistPrepFacts(phase.facts, phase.assigned))
    }
    // 第 4 段(§6・tp-71 / tp-72 / tp-75 / v2-3 / v2-6): テンプレ保存と盤面の操作を 1 レンダーに 1 段ずつ続ける。段の中身は純関数 planChecklistPrepSequenceStep、
    // 盤面の操作は室長の操作と同じ純関数(CHECKLIST_PREP_BOARD_OPERATIONS)、保存は手で保存するときと同じ handleSaveRegularLessonTemplateByDiff(確認画面は出さない)。
    // 段ごとに見直し(教室・テンプレ編集中・INV-08)→ 当てる → 次の段を積む(盤面が変わった次のレンダーで続ける・I-1 と同じ守り)。止まったら行ったことを書いて返す。
    const runChecklistPrepSequence = (state: ChecklistPrepSequenceState | null) => {
      if (state) {
        const blocked = resolveChecklistPrepTemplatePhaseBlock({ phaseClassroomId: request.classroomId, classroomId: classroomStorageKey ?? null, isTemplateMode })
        if (blocked) {
          finish(false, buildChecklistPrepSequenceFailedMessage(state, blocked))
          return
        }
      }
      const sequenceTemplate = resolveTemplateDiffBaseline({ template: classroomSettings.regularLessonTemplate, deskCount: classroomSettings.deskCount, teachers, students, todayKey })
      const sequenceProfile = pickChecklistPrepProfileStudent(students, todayKey)
      const action = planChecklistPrepSequenceStep(request.itemId, state, {
        weeks,
        normalizedWeeks,
        todayKey,
        effectiveStartDate,
        templatePendingDesks,
        teachers,
        teacherAliases: buildTeacherAliasResolver(teachers),
        template: sequenceTemplate,
        students,
        regularLessons,
        classroomSettings,
        ledgers: { manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, fallbackLectureStockStudents, suppressedRegularLessonOccurrences },
        ledgerMakeupOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName: resolveBoardStudentDisplayName,
        resolveStockId: resolveBoardStudentStockId,
        createStudentId,
        trialProfile: sequenceProfile ? { grade: resolveSchoolGradeLabelForDateKey(sequenceProfile.birthDate, todayKey), subject: '英' } : undefined,
        operations: CHECKLIST_PREP_BOARD_OPERATIONS,
      })
      if (action.kind === 'fail') {
        finish(false, buildChecklistPrepSequenceFailedMessage(state, action.reason))
        return
      }
      if (action.kind === 'jump') {
        const sequenceJumpCount = checklistPrepJumpRef.current?.requestId === request.requestId ? checklistPrepJumpRef.current.count : 0
        if (sequenceJumpCount >= CHECKLIST_PREP_MAX_JUMPS) {
          finish(false, CHECKLIST_PREP_JUMP_FAILED_MESSAGE)
          return
        }
        checklistPrepJumpRef.current = { requestId: request.requestId, count: sequenceJumpCount + 1 }
        // 移れたら、週が変わった次のレンダーで最初の段から決め直す。移れなければ失敗で返す。
        if (!jumpToWeekByDate(action.dateKey)) finish(false, CHECKLIST_PREP_JUMP_FAILED_MESSAGE)
        return
      }
      if (action.kind === 'done') {
        finish(true, buildChecklistPrepSequenceMessage(action.state), action.state.facts)
        return
      }
      let nextSequenceState: ChecklistPrepSequenceState
      if (action.kind === 'template') {
        const prepared = prepareChecklistPrepTemplateSave({ registrations: action.registrations, teacherRegistrations: action.teacherRegistrations, baseTemplate: sequenceTemplate, effectiveStartDate, students, savedAt: new Date().toISOString() })
        if (!prepared.ok) {
          finish(false, buildChecklistPrepSequenceFailedMessage(action.state, prepared.reason))
          return
        }
        // INV-12: 手で保存するときと同じ重複ガード(runChecklistPrepTemplatePhase と同じ)。
        const sequenceDuplicates = findTemplateDuplicateStudents(buildTemplateBoardCells({ template: prepared.template, teachers, students, deskCount: classroomSettings.deskCount }), (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName))
        if (sequenceDuplicates.length > 0) {
          finish(false, buildChecklistPrepSequenceFailedMessage(action.state, buildTemplateDuplicateStudentsMessage(sequenceDuplicates, resolveBoardStudentDisplayName, (cell) => `${cell.dateLabel}曜 ${cell.slotLabel}`)))
          return
        }
        try {
          // 手で保存するときと同じ保存。返す中身(確認画面の「詳細」の材料)は第119版から結果の文に載せない(手で保存するときに確認画面で見る)。
          handleSaveRegularLessonTemplateByDiff(prepared.template)
        } catch (error) {
          finish(false, buildChecklistPrepSequenceFailedMessage(action.state, error instanceof Error ? error.message : String(error)))
          return
        }
        nextSequenceState = recordChecklistPrepSequenceTemplateSaved(action.state, { assigned: prepared.assigned, assignedTeachers: prepared.assignedTeachers })
      } else {
        // 室長の操作と同じ確定(出自の印・保留の片づけ・Undo)。台帳は操作の純関数が返したもの(休みで +1・配置は算出で −1)。
        commitWeeks(
          action.weeks, action.weekIndex, action.cellId, action.deskIndex, classroomSettings.holidayDates, classroomSettings.forceOpenDates,
          action.ledgers.manualMakeupAdjustments, action.ledgers.suppressedMakeupOrigins, action.ledgers.fallbackMakeupStudents,
          action.ledgers.manualLectureStockCounts, action.ledgers.manualLectureStockOrigins, action.ledgers.fallbackLectureStockStudents, action.ledgers.suppressedRegularLessonOccurrences,
        )
        nextSequenceState = action.state
      }
      if (isChecklistPrepSequenceComplete(nextSequenceState)) {
        setStatusMessage('確認リストの準備をしました。保存を押してください。')
        finish(true, buildChecklistPrepSequenceMessage(nextSequenceState), nextSequenceState.facts)
        return
      }
      setStatusMessage('確認リストの準備を続けています。')
      checklistPrepSequenceRef.current = { requestId: request.requestId, classroomId: request.classroomId, state: nextSequenceState, queuedFromWeeks: weeks, queuedFromPendingDesks: templatePendingDesks }
      onChecklistPrepRequestProgress?.({ requestId: request.requestId, stage: 'board-applied', kind: 'prep', summary: summarizeChecklistPrepSequenceProgress(nextSequenceState) })
      return
    }
    // 第 4 段: 前のレンダーで段を当てたリクエストなら続きを行う(盤面かテンプレが変わったレンダーだけ・同じレンダーのクロージャでは待つ)。
    const sequenceTiming = resolveChecklistPrepTemplatePhaseTiming({ phase: checklistPrepSequenceRef.current, requestId: request.requestId, weeks, pendingDesks: templatePendingDesks })
    if (sequenceTiming === 'stale') checklistPrepSequenceRef.current = null
    if (sequenceTiming === 'wait') {
      return
    }
    if (sequenceTiming === 'run') {
      runChecklistPrepSequence(checklistPrepSequenceRef.current!.state)
      return
    }
    // 前のレンダーで盤面を当てたリクエストなら、ほかより先にテンプレ保存の段を行う(積んだ段は別のリクエストへ持ち越さない)。
    // ★盤面を当てたのと同じレンダーのクロージャ(準備前の weeks)では保存しない(StrictMode の effect の 2 回目など。保存すると準備前の weeks から
    //   盤面を作り直した setWeeks が準備を上書きして消す・修正ラウンド 1 I-1)。weeks が変わった次のレンダーで走る。
    const templatePhaseTiming = resolveChecklistPrepTemplatePhaseTiming({ phase: checklistPrepTemplatePhaseRef.current, requestId: request.requestId, weeks, pendingDesks: templatePendingDesks })
    if (templatePhaseTiming === 'stale') checklistPrepTemplatePhaseRef.current = null
    if (templatePhaseTiming === 'wait') {
      return
    }
    if (templatePhaseTiming === 'run') {
      runChecklistPrepTemplatePhase(checklistPrepTemplatePhaseRef.current!)
      return
    }
    // 後片づけで保存するテンプレの形(基準と同じ在籍の絞り込み・保存時刻)。反映開始日は max(今日, 保存済みの反映開始日)(主セッションの判断:
    // 今日より前の週に確認用の生徒を残さない・保存済みの先日付の版を前倒ししない)。
    const toSaveTemplate = (template: RegularLessonTemplate): RegularLessonTemplate => ({ ...(resolveTemplateDiffBaseline({ template, deskCount: classroomSettings.deskCount, teachers, students, todayKey }) ?? template), effectiveStartDate: resolveChecklistPrepCleanupEffectiveStartDate(todayKey, savedEffectiveStartDate), savedAt: new Date().toISOString() })
    // 後片づけ(§E-2-4-2 決定 4): 盤面の「確認用」と準備の印の講師・テンプレの確認用の生徒の登録だけを消す(INV-02)。件数 0 なら何も変えない。
    if (request.kind === 'cleanup') {
      const cleanupBlock = resolveChecklistPrepCleanupBlock({ isVerificationClassroom: isDevelopmentClassroom({ id: classroomStorageKey ?? null }), isTemplateMode })
      if (cleanupBlock) {
        finish(false, cleanupBlock)
        return
      }
      // 第 4 段(§6): 確認用の生徒の手入力の授業・出欠記録・台帳の分も消す(鍵は管理生徒 ID・ほかの生徒の分は触らない・INV-02 / INV-06)。
      const cleanupPlan = planChecklistPrepCleanup({ weeks, pendingDesks: templatePendingDesks, savedTemplate: templateDiffApplyEnabled ? classroomSettings.regularLessonTemplate : null, students, toSaveTemplate, ledgers: { manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, suppressedRegularLessonOccurrences } })
      if (cleanupPlan.nothing) {
        finish(true, CHECKLIST_PREP_CLEANUP_NOTHING_MESSAGE)
        return
      }
      if (cleanupPlan.boardChanged) {
        const led = cleanupPlan.ledgers ?? { manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, suppressedRegularLessonOccurrences }
        commitWeeks(
          cleanupPlan.weeks, weekIndex, selectedCellId, selectedDeskIndex, undefined, undefined,
          led.manualMakeupAdjustments, led.suppressedMakeupOrigins, led.fallbackMakeupStudents, undefined, undefined, undefined,
          led.suppressedRegularLessonOccurrences, undefined, undefined, cleanupPlan.pendingDesks ?? templatePendingDesks,
        )
        setStatusMessage('確認リストの後片づけをしました。保存を押してください。')
      }
      const boardMessage = cleanupPlan.boardChanged ? buildChecklistPrepCleanupMessage({ removed: cleanupPlan.removed, prepStudentsRemoved: cleanupPlan.prepStudentsRemoved, templateRemoved: 0 }) : ''
      if (!cleanupPlan.template) {
        finish(true, boardMessage)
        return
      }
      // queuedFromWeeks / queuedFromPendingDesks は盤面を当てる前の参照(両方そのままのレンダーでは保存しない・I-1。下の行だけ消すと weeks は同じ参照のまま・修正ラウンド 2)。
      const cleanupPhase: ChecklistPrepTemplatePhase = { kind: 'cleanup', requestId: request.requestId, classroomId: request.classroomId, template: cleanupPlan.template, removed: cleanupPlan.removed, prepStudentsRemoved: cleanupPlan.prepStudentsRemoved, templateRemoved: cleanupPlan.templateRemoved, templateTeachersRemoved: cleanupPlan.templateTeachersRemoved, boardMessage, queuedFromWeeks: weeks, queuedFromPendingDesks: templatePendingDesks }
      if (cleanupPlan.boardChanged) {
        checklistPrepTemplatePhaseRef.current = cleanupPhase
        onChecklistPrepRequestProgress?.({ requestId: request.requestId, stage: 'board-applied', kind: 'cleanup' })
        return
      }
      // 盤面を変えていなければ weeks は今のままなので、その場で保存する。
      runChecklistPrepTemplatePhase(cleanupPhase)
      return
    }
    // 第 4 段(§6): 段を続ける項目(tp-71 / tp-72 / tp-75 / v2-3 / v2-6)。断る判断は純関数(検証用教室・テンプレ編集中・差分反映の教室・確認用の生徒の数)。
    if (isChecklistPrepSequenceItemId(request.itemId)) {
      const sequenceBlock = resolveChecklistPrepSequenceStartBlock({ itemId: request.itemId, isVerificationClassroom: isDevelopmentClassroom({ id: classroomStorageKey ?? null }), isTemplateMode, templateDiffApplyEnabled, students })
      if (sequenceBlock) {
        finish(false, sequenceBlock)
        return
      }
      runChecklistPrepSequence(null)
      return
    }
    const jumpCount = checklistPrepJumpRef.current?.requestId === request.requestId ? checklistPrepJumpRef.current.count : 0
    const profileStudent = pickChecklistPrepProfileStudent(students, todayKey)
    // 第 2 段の項目は、テンプレの土台と確認用の生徒を planner へ渡す(テンプレの同じ席も空いている机だけを選ぶ)。差分反映の無い教室は第 1 段のまま。
    const needsTemplate = checklistPrepNeedsTemplate(request.itemId) && templateDiffApplyEnabled
    const prepTemplate = needsTemplate
      ? resolveTemplateDiffBaseline({ template: classroomSettings.regularLessonTemplate, deskCount: classroomSettings.deskCount, teachers, students, todayKey })
      : undefined
    const step = resolveChecklistPrepStep({
      request,
      isVerificationClassroom: isDevelopmentClassroom({ id: classroomStorageKey ?? null }),
      isTemplateMode,
      currentWeekIndex: weekIndex,
      jumpCount,
      input: {
        weeks: normalizedWeeks,
        todayKey,
        effectiveStartDate,
        templatePendingDesks: activeTemplatePendingDesks,
        teachers,
        teacherAliases: buildTeacherAliasResolver(teachers),
        trialProfile: profileStudent ? { grade: resolveSchoolGradeLabelForDateKey(profileStudent.birthDate, todayKey), subject: '英' } : undefined,
        template: prepTemplate,
        prepStudents: needsTemplate ? students.filter(isChecklistPrepStudent) : undefined,
      },
    })
    if (step.kind === 'finish') {
      finish(false, step.message)
      return
    }
    if (step.kind === 'jump') {
      checklistPrepJumpRef.current = { requestId: request.requestId, count: jumpCount + 1 }
      // 移れたら、週が変わった次のレンダーでこの effect がもう一度走って続きを行う。移れなければ state が変わらないので失敗で返す。
      if (!jumpToWeekByDate(step.dateKey)) finish(false, CHECKLIST_PREP_JUMP_FAILED_MESSAGE)
      return
    }
    // 第 2 段: 保存するテンプレ(確認用の生徒の登録)を盤面を当てる前に作る。作れなければ盤面も変えない(それより後は行わない・§E-2-4-2 安全)。
    // 第 3 段(§E-2-4-3): テンプレへの講師の登録(講師も生徒も居ない机だけ・準備の印つき)も同じテンプレで行う(tp-70 は講師だけ)。
    const templateSave = step.plan.templateRegistrations.length > 0 || step.plan.templateTeacherRegistrations.length > 0
      ? prepareChecklistPrepTemplateSave({ registrations: step.plan.templateRegistrations, teacherRegistrations: step.plan.templateTeacherRegistrations, baseTemplate: prepTemplate, effectiveStartDate, students, savedAt: new Date().toISOString() })
      : null
    if (templateSave && !templateSave.ok) {
      finish(false, templateSave.reason)
      return
    }
    const applied = applyChecklistPrepOps(weeks, step.plan.ops, buildTeacherAliasResolver(teachers))
    // 机や席が見つからず 1 つでも置けなかったら何も変えずに失敗で返す（置いていないのに「置きました」と言わない・要確認 3）。
    if (applied.skipped > 0) {
      finish(false, CHECKLIST_PREP_DESK_SHORTAGE_MESSAGE)
      return
    }
    // 手の操作のハンドラと同じく、このレンダーの weeks から作って確定する(同じ flush の再マージの結果を上書きしうるが、同じクリックで App が足すのは
    // テンプレに居ない確認用の生徒だけ=再マージの結果は変わらず、ほかの再マージの差は次の再マージとテンプレ保存の段の差分反映が作り直すので実害は無い・M-7)。
    commitWeeks(applied.weeks, weekIndex, step.plan.cellId, step.plan.deskIndex)
    setSelectedCellId(step.plan.cellId)
    setSelectedDeskIndex(step.plan.deskIndex)
    if (templateSave) {
      setStatusMessage('確認リストの準備を置きました。続けてテンプレを保存します。')
      checklistPrepTemplatePhaseRef.current = { kind: 'prep', requestId: request.requestId, classroomId: request.classroomId, template: templateSave.template, assigned: templateSave.assigned, assignedTeachers: templateSave.assignedTeachers, boardMessage: step.plan.message, queuedFromWeeks: weeks, queuedFromPendingDesks: templatePendingDesks, facts: step.plan.facts }
      onChecklistPrepRequestProgress?.({ requestId: request.requestId, stage: 'board-applied', kind: 'prep' })
      return
    }
    setStatusMessage('確認リストの準備を置きました。保存を押してください。')
    finish(true, step.plan.doneMessage, step.plan.facts)
    // jumpToWeekByDate / commitWeeks / handleSaveRegularLessonTemplateByDiff は毎レンダー作り直されるクロージャ。二重処理は processedChecklistPrepRequestIdRef と
    // App 側の消費で防ぐ(parentAbsenceRequest と同じ作法)。値の deps は漏らさない。テンプレ保存の段は commitWeeks が変えた weeks で次のレンダーに走る。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTemplatePendingDesks, checklistPrepRequest, classroomSettings, classroomStorageKey, fallbackLectureStockStudents, fallbackMakeupStudents, isEditingStateLoadedForActingClassroom, isTemplateMode, ledgerMakeupOriginDatesByKey, managedStudentByAnyName, manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, normalizedWeeks, onChecklistPrepRequestProcessed, onChecklistPrepRequestProgress, regularLessons, resolveBoardStudentDisplayName, students, suppressedMakeupOrigins, suppressedRegularLessonOccurrences, teachers, templateDiffApplyEnabled, templatePendingDesks, weekIndex, weeks])

  // --- 退塾スイープ(退塾した生徒の今日以降の痕跡消し・オーナー確定 2026-09-20 夜・確認リスト b-2/b-3) -------
  // 「退塾ボタンが命令を出す」方式をやめ、**盤面が『退塾日を過ぎているのに消去開始日以降に痕跡が残る生徒』を
  // 検出して掃除する**方式(オーナー確定: 日付入力で退塾日を入れた場合も、未来の退塾日がその日を過ぎた場合も、
  // 確認ダイアログなしで同じ消去が走る)。検出＋掃除は純関数 applyStudentWithdrawSweepToBoard。
  // ★フラグ studentWithdrawAutoSweep(開発用教室限定・2026-09-21 レビュー指摘)が OFF の教室では**一切走らせない**。
  //   確認なしの自動削除＋自動保存なので、本番3教室は従来どおり「退塾生徒の通常授業の剥がしだけ」に保つ。
  // ★掃除の入力は「再マージ適用後の最新 weeks」(applyStudentWithdrawSweepToBoard のコメント参照・INV-02)。
  //   ここで古い weeks を明示値で commit すると、同じ flush で再マージが加えた別の生徒の改名反映が落ちる。
  // ★発火点は**マウント時と students 変更時**(基本データから戻った時)。日付をまたいで開きっぱなしのときは
  //   次のマウント/名簿変更で走る(タイマーは置かない)。対象 0 なら commitWeeks しない=開いただけで未保存にしない。
  // ★安全条件(厳守):
  //   (a) テンプレ編集中(isTemplateMode)は走らせない。cells はテンプレ用で実日付の盤面ではない。
  //   (b) 教室切替直後の窓では走らせない: isEditingStateLoadedForActingClassroom(App の
  //       loadedEditingClassroomIdRef === actingClassroomId)が false の間は何もしない。加えて盤面は boardMountKey で
  //       再マウントされ、applyClassroomPayloadToState が students / boardState / boardMountKey を**同じ更新バッチ**で
  //       設定するので、マウント時の props は必ず同じ教室のものが揃う(この不変条件は studentWithdrawSweep の
  //       wiring テストで固定する)。生徒の特定は managedStudentId 優先・名簿で一意な名前のみ(sNNN は教室ごと独立採番)。
  //   (c) 自動 commit は既存の「起動時の自己修復」(reconcileSubmittedTeacherPlacements)と同じ作法。commitWeeks は
  //       userInitiated publish になるが、App 側の保存は shouldInjectEditingStateIntoClassroom で
  //       「その教室から読み込んだ編集 state か」を必ず確かめてから書く(クロス教室汚染防止のガードを迂回しない)。
  //   (d) 冪等: 掃除で痕跡が消えるので 2 回目の検出は対象 0。台帳(manualMakeupAdjustments/講習在庫/希望数)は不変で、
  //       抑止(suppressedMakeupOrigins)だけが変わる(在庫へ戻さない・INV-06)。
  useEffect(() => {
    if (!studentWithdrawAutoSweepEnabled) return
    if (isTemplateMode) return
    if (!isEditingStateLoadedForActingClassroom) return
    if (students.length === 0) return
    const sweep = applyStudentWithdrawSweepToBoard({
      weeks,
      students,
      teachers,
      regularLessons,
      classroomSettings,
      suppressedRegularLessonOccurrences,
      suppressedMakeupOrigins,
      todayKey: getJstTodayDateKey(),
      resolveStockId: resolveBoardStudentStockId,
      // spec-template-behavior Q31: 保留の下段の生徒・記録も消す（フラグ templateDiffApply OFF の教室は null＝従来どおり）。
      templatePendingDesks: activeTemplatePendingDesks,
      templateOriginRulesEnabled: templateDiffApplyEnabled,
    })
    if (!sweep.signature) return
    // 同じ対象集合で二重に走らせない(掃除しても再レンダーで同じ effect が走るため。掃除後は対象 0 になる)。
    if (lastStudentWithdrawSweepSignatureRef.current === sweep.signature) return
    lastStudentWithdrawSweepSignatureRef.current = sweep.signature
    if (!sweep.changed) return
    for (const result of sweep.results) {
      // 操作ログの種別は既存の 'lesson-delete' を使う(サーバーの受付一覧 functions/src/operationEvents.ts に
      // 無い kind は黙って捨てられるため、新種別は functions のデプロイと同時でないと記録が消える)。
      recordOperationEvent('lesson-delete', {
        source: 'student-withdraw-sweep',
        managedStudentId: result.studentId,
        studentName: result.displayName,
        fromDateKey: result.fromDateKey,
        removedSeatCount: result.removedSeatCount,
        removedStatusCount: result.removedStatusCount,
      })
    }
    // 対象者ぶんをまとめて 1 回で確定する(Undo も 1 回)。台帳は渡したものがそのまま=不変。
    commitWeeks(
      sweep.nextWeeks,
      weekIndex,
      selectedCellId,
      selectedDeskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      sweep.nextSuppressedMakeupOrigins,
      fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      // 通常授業の抑止・希望数は渡さない＝既定値（現状のまま）。undefined は既定値になる。
      undefined,
      undefined,
      undefined,
      // 下段を消した保留の机は commitWeeks の中の Q28 で 1 行へ戻る（同じ 1 操作）。フラグ OFF は従来どおり現在の保留マップ。
      sweep.nextTemplatePendingDesks ?? templatePendingDesks,
    )
    // 退塾取消(2026-11-05): 消した席・記録を App へ知らせ、名簿行へ「戻らない授業」として残す(取消の確認画面に出す)。
    //   commitWeeks の後・実際に消したときだけ(上の early return より後)。教室の一致は App 側でも確かめる(INV-08)。
    onStudentWithdrawSweepApplied?.(sweep.results.map((result) => ({ studentId: result.studentId, removedLessons: result.removedLessons })))
    setStatusMessage(buildStudentWithdrawSweepMessage(sweep.results))
    // commitWeeks などは毎レンダー作り直されるクロージャ。deps に入れると毎レンダー再実行になるだけで、
    // 二重実行は「掃除で対象が 0 になる(冪等)」と対象集合の署名 ref で防いでいる。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTemplatePendingDesks, isEditingStateLoadedForActingClassroom, isTemplateMode, students, studentWithdrawAutoSweepEnabled, weeks])

  // 「振替先を今決める」の続き: 在庫一覧にその生徒の残数が現れたら、その振替元日付を選んだ状態で配置モードへ入る。
  useEffect(() => {
    if (!pendingParentMakeupPlacement) return
    const placement = resolveParentMakeupPlacement({
      groupedEntries: makeupStockEntries,
      rawEntries: rawMakeupStockEntries,
      stockKey: pendingParentMakeupPlacement.stockKey,
      originDate: pendingParentMakeupPlacement.originDate,
      originSlotNumber: pendingParentMakeupPlacement.originSlotNumber,
    })
    setPendingParentMakeupPlacement(null)
    if (!placement) {
      // その科目の残数が無い(先取りを休みで相殺した等)。休みの記録は済んでいるので、配置モードに入らないだけ。
      setStatusMessage('休みにしました。この科目の未消化振替の残数が無いため、振替先の選択には進みません。')
      onParentAbsencePlacementSettled?.()
      return
    }
    parentAbsencePlacementActiveRef.current = true
    handleSelectMakeupStockEntry(placement.entry, {
      hidePanelsDuringPlacement: true,
      rawKey: placement.rawKey,
      originDate: placement.originToken,
    })
    setStatusMessage(`${placement.entry.displayName} を休みにしました。振替先の空欄セルを左クリックしてください(やめるときはキャンセル)。`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makeupStockEntries, pendingParentMakeupPlacement, rawMakeupStockEntries])

  // 振替配置モードが終わった(配置した/キャンセルした)ら App へ知らせ、残りの休み連絡のモーダルを開き直させる。
  // ★選択が実際に立った(selectedSeen)あとで null に戻ったときだけ「終わった」とみなす。配置モードへ入る setState が
  //   反映される前のレンダーでこの effect が走っても(コールバックの作り直し等)、終了と誤判定しない。
  useEffect(() => {
    if (!parentAbsencePlacementActiveRef.current) return
    if (selectedMakeupStockKey !== null) {
      parentAbsencePlacementSelectedSeenRef.current = true
      return
    }
    if (!parentAbsencePlacementSelectedSeenRef.current) return
    parentAbsencePlacementActiveRef.current = false
    parentAbsencePlacementSelectedSeenRef.current = false
    onParentAbsencePlacementSettled?.()
  }, [onParentAbsencePlacementSettled, selectedMakeupStockKey])

  const handleMarkStudentAttended = () => {
    if (!studentMenu || !menuStudent) return
    // spec-template-behavior Q27（第 1 段 (B)・フラグ ON の教室だけ）: 保留に関わる席（席ごと・2026-10-02）では出席を付けない。
    if (resolveTemplatePendingSeatAt(studentMenu.cellId, studentMenu.deskIndex, studentMenu.studentIndex)) {
      setStatusMessage(TEMPLATE_PENDING_MESSAGES.attendBlocked)
      return
    }

    const nextWeeks = cloneWeeksForActiveWeek(weeks, weekIndex)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetLesson = targetDesk?.lesson
    const targetStudent = targetLesson?.studentSlots[studentMenu.studentIndex]
    if (!targetCell || !targetDesk || !targetStudent) return

    const attendedStatusEntry = buildStudentStatusEntry(targetStudent, targetCell, targetDesk, 'attended')
    // Issue #57(INV-06): 上書きで消える前の生徒の出欠記録を台帳へ確定(handleMarkStudentAbsent と同じ防御)。
    const displacedStatusEntry = targetDesk.statusSlots?.[studentMenu.studentIndex] ?? null
    const displacedLedgers = displacedStatusEntry
      ? materializeDisplacedStatusEntryIntoLedgers({
          statusEntry: displacedStatusEntry,
          manualMakeupAdjustments,
          fallbackMakeupStudents,
          ledgerOriginDatesByKey: ledgerMakeupOriginDatesByKey,
          managedStudentByAnyName,
          resolveDisplayName: resolveBoardStudentDisplayName,
          resolveStockId: resolveBoardStudentStockId,
        })
      : { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false }
    removeStudentFromDeskLesson(targetDesk, studentMenu.studentIndex)
    setDeskStudentStatus(targetDesk, studentMenu.studentIndex, attendedStatusEntry)
    const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(
      suppressedRegularLessonOccurrences,
      resolveSuppressedRegularLessonOccurrenceKeys(targetStudent, targetCell.dateKey, targetCell.slotNumber, { templateOriginRules: templateDiffApplyEnabled }),
    )

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      displacedLedgers.manualMakeupAdjustments,
      suppressedMakeupOrigins,
      displacedLedgers.fallbackMakeupStudents,
      manualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
    )
    recordOperationEvent('status-mark', buildStatusMarkDetail(targetStudent, targetCell, 'attended', displacedStatusEntry))
    setStatusMessage(`${resolveBoardStudentDisplayName(targetStudent.name)} を出席にしました。`)
  }

  const handleClearStudentStatus = () => {
    if (!studentMenu || !emptyMenuContext?.statusEntry) return

    const statusEntry = emptyMenuContext.statusEntry
    const nextWeeks = cloneWeeksForActiveWeek(weeks, weekIndex)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    if (!targetCell || !targetDesk) return

    let nextManualMakeupAdjustments = manualMakeupAdjustments
    let nextManualLectureStockCounts = manualLectureStockCounts
    let nextManualLectureStockOrigins = manualLectureStockOrigins
    let nextSuppressedRegularLessonOccurrences = suppressedRegularLessonOccurrences

    const restoredStudent = clearStudentStatusFromDesk(targetDesk, studentMenu.studentIndex, statusEntry)

    if (restoredStudent) {
      // 記録にしたとき積んだキーと同じ権威関数で外す（片方だけテンプレの科目のキーを足すと、戻した授業がテンプレの席ごと抑止されて再マージで消える・INV-12）。
      nextSuppressedRegularLessonOccurrences = removeSuppressedRegularLessonOccurrences(
        nextSuppressedRegularLessonOccurrences,
        resolveSuppressedRegularLessonOccurrenceKeys(restoredStudent, statusEntry.dateKey, statusEntry.slotNumber, { templateOriginRules: templateDiffApplyEnabled }),
      )
    }

    if (statusEntry.status === 'absent' && restoredStudent) {
      if (statusEntry.lessonType === 'special') {
        // 休み側と同じ権威関数で判定する（手動追加も戻したので、解除でも同じ条件で再消化する）。
        if (shouldReturnLectureStockOnAbsence(statusEntry)) {
          const lectureStudentKey = resolveLectureStockStudentKey(statusEntry, managedStudentByAnyName, resolveBoardStudentDisplayName)
          const lectureStockKey = buildLectureStockKey(lectureStudentKey, statusEntry.subject, statusEntry.specialSessionId)
          // INV-06: 欠席化で戻した1回分を再消化する。負値デルタ台帳なので removeLectureStockCount は不可
          // （0以下でキーが消え配置済みでも未消化に再出現する）。reconsumeSessionLectureStock で -1 を積む。
          const reconsumed = reconsumeSessionLectureStock({
            manualLectureStockCounts: nextManualLectureStockCounts,
            manualLectureStockOrigins: nextManualLectureStockOrigins,
            stockKey: lectureStockKey,
            origin: {
              sessionId: statusEntry.specialSessionId,
              originDateKey: statusEntry.makeupSourceDate ?? targetCell.dateKey,
              originSlotNumber: parseOriginSlotNumber(statusEntry.makeupSourceLabel) ?? targetCell.slotNumber,
            },
          })
          nextManualLectureStockCounts = reconsumed.nextManualLectureStockCounts
          nextManualLectureStockOrigins = reconsumed.nextManualLectureStockOrigins
        }
      } else if (statusEntry.lessonType === 'regular' || !statusEntry.makeupSourceDate) {
        const stockKey = buildMakeupStockKey(resolveBoardStudentStockId(restoredStudent), statusEntry.subject)
        // INV-06（2026-11-07）: 休みで積んだのと同じ時限で外す（同じ日の別のコマの休みを外さない）。時限なしの旧データは removeMakeupOrigin が拾う。
        nextManualMakeupAdjustments = removeMakeupOrigin(nextManualMakeupAdjustments, stockKey, resolveOriginalRegularDate(restoredStudent, statusEntry.dateKey), resolveLessonMakeupOriginSlotNumber(restoredStudent, targetCell.slotNumber))
      }
    }

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      nextManualMakeupAdjustments,
      suppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      nextManualLectureStockOrigins,
      fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
    )
    recordOperationEvent('status-clear', {
      action: statusEntry.status,
      studentName: resolveBoardStudentDisplayName(statusEntry.name),
      managedStudentId: statusEntry.managedStudentId ?? '',
      subject: statusEntry.subject,
      lessonType: statusEntry.lessonType ?? '',
      dateKey: statusEntry.dateKey,
      slotNumber: statusEntry.slotNumber,
      makeupSourceDate: statusEntry.makeupSourceDate ?? '',
    })
    setStatusMessage(`${resolveBoardStudentDisplayName(statusEntry.name)} の${getStudentStatusActionLabel(statusEntry.status)}を解除しました。`)
  }

  // spec-lecture-stock §4 / TODO1: 講習コマの「削除」でストック由来(session)は希望数 −1。
  // subjectSlots は session×student×subject の希望回数。studentId 単位で1件減らす。
  // ★呼ぶのは単発削除だけ。「その日の生徒を全コマ削除」「丸ごと振替」は在庫へ**返す**ので希望数は
  //   減らさない（INV-06・2026-08-02 オーナー確定。「返す＝別日にやる／返さない＝もうやらない」）。
  const decrementSpecialSessionSubjectCount = (sessionId: string | undefined, studentId: string | undefined, subject: string) => {
    if (!sessionId || !studentId) return
    onUpdateSpecialSessions((prev) => prev.map((session) => {
      if (session.id !== sessionId) return session
      const input = session.studentInputs[studentId]
      if (!input) return session
      const current = input.subjectSlots[subject] ?? 0
      if (current <= 0) return session
      const nextSubjectSlots = { ...input.subjectSlots }
      const nextCount = current - 1
      if (nextCount <= 0) delete nextSubjectSlots[subject]
      else nextSubjectSlots[subject] = nextCount
      const nowIso = new Date().toISOString()
      return {
        ...session,
        studentInputs: { ...session.studentInputs, [studentId]: { ...input, subjectSlots: nextSubjectSlots, updatedAt: nowIso } },
        updatedAt: nowIso,
      }
    }))
  }

  const handleDeleteStudent = () => {
    if (!studentMenu || !menuStudent) return

    const studentDisplayName = resolveBoardStudentDisplayName(menuStudent.student.name)
    const isSessionLecture = isSessionLectureDeletion(menuStudent.student)
    const confirmBody = isSessionLecture
      ? '講習の希望数 −1・未消化へは戻りません'
      : '振替の対象になりません'
    const confirmed = window.confirm(`${studentDisplayName} のこの授業を削除します（${confirmBody}）。よろしいですか？`)
    if (!confirmed) {
      setStatusMessage('授業の削除をキャンセルしました。')
      return
    }

    const nextWeeks = cloneWeeks(weeks)
    const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === studentMenu.cellId)
    const targetDesk = targetCell?.desks[studentMenu.deskIndex]
    const targetLesson = targetDesk?.lesson
    if (!targetCell || !targetDesk || !targetLesson) return

    removeStudentFromDeskLesson(targetDesk, studentMenu.studentIndex)

    const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(suppressedRegularLessonOccurrences, resolveRemovedLessonOccurrenceKeys(menuStudent.student, targetCell.dateKey, targetCell.slotNumber))
    // ★希望数の2つの帳簿（表示調整 / 提出データ subjectSlots）の行き先は、この1つの戻り値だけで決める。
    //   下の講習分岐も countAccounting.decrementSubjectSlots を見る（片方を別経路で取り直さない＝二重減算防止）。
    const countAccounting = resolveDeletedStudentCountAccounting(scheduleCountAdjustments, menuStudent.student, targetCell.dateKey)
    const nextScheduleCountAdjustments = countAccounting.nextAdjustments
    // 振替の抑止（通常授業・振替・科目だけ編集したテンプレの授業のテンプレの科目）は純関数 computeDeletedLessonMakeupSuppressions（2026-11-07 に挙動不変で切り出し・INV-06）。
    const nextSuppressedMakeupOrigins = computeDeletedLessonMakeupSuppressions({
      student: menuStudent.student,
      cellDateKey: targetCell.dateKey,
      cellSlotNumber: targetCell.slotNumber,
      suppressedMakeupOrigins,
      makeupOriginDatesByKey,
      ledgerOriginsByKey: normalizeMakeupOriginMapKeys(manualMakeupAdjustments, students),
      resolveStockId: resolveBoardStudentStockId,
    })
    let nextManualLectureStockCounts = manualLectureStockCounts
    let deleteSubjectDelta: SpecialSessionSubjectDelta | undefined
    let statusSuffix = '振替対象にはしません。'

    if (menuStudent.student.lessonType === 'special') {
      if (countAccounting.decrementSubjectSlots) {
        // ストック由来の講習削除: 希望数 −1。配置時に消費した分(-1)を打ち消して残数会計を保つ
        // （削除は「戻す」ではないため、希望数自体を1減らして純減させる）。
        // ★この −1 が講習希望数の唯一の正本。上の countAccounting が同時に
        //   scheduleCountAdjustments へ積まないことを保証している（二重減算防止）。
        const lectureStudentKey = resolveLectureStockStudentKey(menuStudent.student, managedStudentByAnyName, resolveBoardStudentDisplayName)
        const lectureStockKey = buildLectureStockKey(lectureStudentKey, menuStudent.student.subject, menuStudent.student.specialSessionId)
        nextManualLectureStockCounts = appendLectureStockCount(manualLectureStockCounts, lectureStockKey, 1)
        decrementSpecialSessionSubjectCount(menuStudent.student.specialSessionId, menuStudent.student.managedStudentId, menuStudent.student.subject)
        // No.131: この -1 を履歴にも差分として記録し、undo が +1 を戻せるようにする(undo対象外だった帳簿の欠損防止)。
        // 記録条件は resolveDeleteSubjectDelta(実際に減るときだけ。無条件記録は undo で 0→1 の誤増を作る)。
        deleteSubjectDelta = resolveDeleteSubjectDelta(specialSessions, menuStudent.student)
        statusSuffix = '講習の希望数を1減らしました。'
      } else {
        // 手動追加の講習: 希望数に含まれないため変更なし。ストックへも戻さない。
        statusSuffix = '講習の予定を削除しました。'
      }
    }

    commitWeeks(
      nextWeeks,
      weekIndex,
      studentMenu.cellId,
      studentMenu.deskIndex,
      classroomSettings.holidayDates,
      classroomSettings.forceOpenDates,
      manualMakeupAdjustments,
      nextSuppressedMakeupOrigins,
      fallbackMakeupStudents,
      nextManualLectureStockCounts,
      manualLectureStockOrigins,
      fallbackLectureStockStudents,
      nextSuppressedRegularLessonOccurrences,
      nextScheduleCountAdjustments,
      deleteSubjectDelta,
    )
    recordOperationEvent('lesson-delete', {
      studentName: studentDisplayName,
      managedStudentId: menuStudent.student.managedStudentId ?? '',
      subject: menuStudent.student.subject,
      lessonType: menuStudent.student.lessonType ?? '',
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
      makeupSourceDate: menuStudent.student.makeupSourceDate ?? '',
    })
    setStatusMessage(`${studentDisplayName} の授業を削除しました。${statusSuffix}`)
    if (selectedStudentId === menuStudent.student.id) {
      setSelectedStudentId(null)
    }
  }

  const handleCancelSelection = () => {
    setSelectedStudentId(null)
    setTemplatePendingLowerMove(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    if (stockPanelsRestoreState) {
      setIsLectureStockOpen(stockPanelsRestoreState.lecture)
      setIsMakeupStockOpen(stockPanelsRestoreState.makeup)
      setStockPanelsRestoreState(null)
    } else {
      setIsMakeupStockOpen(false)
      setIsLectureStockOpen(false)
    }
    setStudentMenu(null)
    setTeacherMenu(null)
    setStatusMessage('選択をキャンセルしました。')
  }

  const handleToggleMakeupStock = () => {
    setStockPanelsRestoreState(null)
    setStudentMenu(null)
    setTeacherMenu(null)
    if (selectedMakeupStockKey) {
      setIsMakeupStockOpen(true)
      setStatusMessage('振替作業中です。終了する場合はキャンセルを押してください。')
      return
    }

    setIsMakeupStockOpen((current) => !current)
    if (!isMakeupStockOpen) {
      setIsLectureStockOpen(false)
      setSelectedStudentId(null)
      setSelectedLectureStockKey(null)
      setStockStudentSearch('')
      setStatusMessage('未消化振替一覧を開きました。生徒を選ぶと空欄セルへ配置できます。')
    }
  }

  const handleToggleLectureStock = () => {
    setStockPanelsRestoreState(null)
    setStudentMenu(null)
    setTeacherMenu(null)
    if (selectedLectureStockKey) {
      setIsLectureStockOpen(true)
      setStatusMessage('講習配置中です。終了する場合はキャンセルを押してください。')
      return
    }

    setIsLectureStockOpen((current) => !current)
    if (!isLectureStockOpen) {
      setIsMakeupStockOpen(false)
      setSelectedStudentId(null)
      setSelectedMakeupStockKey(null)
      setStockStudentSearch('')
      setStatusMessage('未消化講習一覧を開きました。生徒を選ぶと空欄セルへ配置できます。')
    }
  }

  const handleSelectLectureStockEntry = (entry: GroupedLectureStockEntry, options?: { hidePanelsDuringPlacement?: boolean; item?: LectureStockPendingItem }) => {
    if (entry.requestedCount <= 0) {
      setStatusMessage(`${entry.displayName} の未消化講習は残数がありません。`)
      return
    }

    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(entry.key)
    // モーダルで選んだ科目を記憶し、配置時にこの科目を尊重する(先頭科目の誤配置を防ぐ)。
    setSelectedLectureStockItemKey(options?.item ? { subject: options.item.subject, sessionId: options.item.sessionId } : null)
    if (options?.hidePanelsDuringPlacement) {
      setStockPanelsRestoreState({ lecture: isLectureStockOpen, makeup: isMakeupStockOpen })
      setIsLectureStockOpen(false)
      setIsMakeupStockOpen(false)
    } else {
      setStockPanelsRestoreState(null)
      setIsLectureStockOpen(true)
    }
    setStudentMenu(null)
    setTeacherMenu(null)
    setStatusMessage(`${entry.displayName} の未消化講習を選択しました。空欄セルを左クリックしてください。`)
  }

  const handleSelectMakeupStockEntry = (entry: GroupedMakeupStockEntry, options?: { hidePanelsDuringPlacement?: boolean; rawKey?: string; originDate?: string }) => {
    if (entry.balance <= 0) {
      setStatusMessage(`${entry.displayName} は先取り済みのため、残数が発生するまで選択できません。`)
      return
    }

    setSelectedStudentId(null)
    setSelectedLectureStockKey(null)
    setSelectedMakeupStockKey(entry.key)
    setSelectedMakeupStockRawKey(options?.rawKey ?? null)
    setSelectedMakeupStockOriginDate(options?.originDate ?? null)
    if (options?.hidePanelsDuringPlacement) {
      setStockPanelsRestoreState({ lecture: isLectureStockOpen, makeup: isMakeupStockOpen })
      setIsLectureStockOpen(false)
      setIsMakeupStockOpen(false)
    } else {
      setStockPanelsRestoreState(null)
      setIsMakeupStockOpen(true)
    }
    setStudentMenu(null)
    setTeacherMenu(null)
    setStatusMessage(`${entry.displayName} の未消化振替を選択しました。空欄セルを左クリックしてください。`)
  }

  const switchWeek = (nextWeekIndex: number) => {
    let nextWeeks = weeks
    let resolvedIndex = nextWeekIndex

    if (nextWeekIndex < 0) {
      const firstWeekStart = getWeekStart(parseDateKey(weeks[0]?.[0]?.dateKey ?? getReferenceDateKey(new Date())))
      const previousWeekStart = shiftDate(firstWeekStart, -7)
      nextWeeks = [createBoardWeek(previousWeekStart, { classroomSettings, teachers, students, regularLessons }), ...weeks]
      setWeeks(nextWeeks)
      resolvedIndex = 0
    } else if (nextWeekIndex >= weeks.length) {
      const lastWeekStart = getWeekStart(parseDateKey(weeks[weeks.length - 1]?.[0]?.dateKey ?? getReferenceDateKey(new Date())))
      const nextWeekStart = shiftDate(lastWeekStart, 7)
      nextWeeks = [...weeks, createBoardWeek(nextWeekStart, { classroomSettings, teachers, students, regularLessons })]
      setWeeks(nextWeeks)
      resolvedIndex = nextWeeks.length - 1
    }

    const nextWeek = nextWeeks[resolvedIndex]
    if (!nextWeek?.length) return

    setWeekIndex(resolvedIndex)
    setSelectedCellId(nextWeek[0].id)
    setSelectedDeskIndex(0)
    setStudentMenu(null)
    setStatusMessage(
      selectedStudentId || selectedMakeupStockKey || selectedLectureStockKey
        ? `${nextWeek[0].dateLabel} 週へ移動しました。選択中の内容をこの週へ配置できます。`
        : `${nextWeek[0].dateLabel} 週を表示しています。`,
    )
  }

  // 戻り値: 対象週へ移れたか。保護者からの休み連絡の自動処理が「移れなかった」を即座に失敗として返すのに使う。
  const jumpToWeekByDate = (dateKey: string): boolean => {
    if (!dateKey) return false
    const targetWeekStart = getWeekStart(parseDateKey(dateKey))
    const targetWeekStartKey = toDateKey(targetWeekStart)
    const targetWeekEndKey = toDateKey(shiftDate(targetWeekStart, 6))
    const coveredWeeks = ensureWeeksCoverDateRange({
      weeks,
      startDate: targetWeekStartKey,
      endDate: targetWeekEndKey,
      classroomSettings,
      teachers,
      students,
      regularLessons,
    })
    const nextWeeks = coveredWeeks.weeks
    const resolvedIndex = nextWeeks.findIndex((week) => week[0]?.dateKey === targetWeekStartKey)
    const nextWeekIndex = resolvedIndex >= 0 ? resolvedIndex : weekIndex + coveredWeeks.weekIndexOffset
    const nextWeek = nextWeeks[nextWeekIndex]
    if (!nextWeek?.length) return false

    if (coveredWeeks.weekIndexOffset > 0 || nextWeeks.length !== weeks.length) setWeeks(nextWeeks)
    setWeekIndex(nextWeekIndex)
    setSelectedCellId(nextWeek[0].id)
    setSelectedDeskIndex(0)
    setStudentMenu(null)
    setStatusMessage(`${nextWeek[0].dateLabel} 週へジャンプしました。`)
    return true
  }

  const handleUndo = () => {
    const previous = undoStack[undoStack.length - 1]
    if (!previous) return
    recordOperationTrace('undo', `元に戻す: ${summarizeWeeksDiff(weeks, previous.weeks) || '机の変化なし'}`)

    // No.131: delta はこの履歴対(操作)に紐づくため、redo 側エントリへ引き継ぐ(redo で再適用するため)。
    setRedoStack((current) => appendHistoryEntry(
      current,
      createHistoryEntry(weeks, weekIndex, selectedCellId, selectedDeskIndex, classroomSettings.holidayDates, classroomSettings.forceOpenDates, suppressedRegularLessonOccurrences, scheduleCountAdjustments, manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, fallbackLectureStockStudents, previous.specialSessionSubjectDelta),
    ))
    setUndoStack((current) => current.slice(0, -1))
    // No.131: この操作が提出データ subjectSlots に行った差分を**逆適用**する(講習削除の undo で希望数 +1 が戻る)。
    if (previous.specialSessionSubjectDelta) {
      const deltaEntry = previous.specialSessionSubjectDelta
      onUpdateSpecialSessions((current) => applySubjectSlotsDeltaToSessions(current, deltaEntry, -1))
    }
    // U-0a(INV-02): 戻し/やり直しの適用内容は純関数へ一元化し、commitWeeks と同じ publish payload を作る。
    const applied = applyHistoryEntry(previous, {
      classroomSettings,
      groupClassEntries,
      isLectureStockOpen,
      isMakeupStockOpen,
      studentScheduleRange,
      teacherScheduleRange,
    })
    if (applied.classroomSettingsChanged) {
      onUpdateClassroomSettings(applied.nextClassroomSettings)
    }
    setWeeks(previous.weeks)
    setWeekIndex(previous.weekIndex)
    setSelectedCellId(previous.selectedCellId)
    setSelectedDeskIndex(previous.selectedDeskIndex)
    setSuppressedRegularLessonOccurrences([...previous.suppressedRegularLessonOccurrences])
    setScheduleCountAdjustments(cloneScheduleCountAdjustments(previous.scheduleCountAdjustments))
    setManualMakeupAdjustments(cloneOriginMap(previous.manualMakeupAdjustments))
    setSuppressedMakeupOrigins(cloneOriginMap(previous.suppressedMakeupOrigins))
    setFallbackMakeupStudents(previous.fallbackMakeupStudents)
    setManualLectureStockCounts({ ...previous.manualLectureStockCounts })
    setManualLectureStockOrigins(cloneManualLectureStockOrigins(previous.manualLectureStockOrigins))
    setFallbackLectureStockStudents({ ...previous.fallbackLectureStockStudents })
    setTemplatePendingDesks(cloneTemplatePendingDeskMap(previous.templatePendingDesks))
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    setStudentMenu(null)
    setTeacherMenu(null)
    // U-0c(INV-03 兄弟): undo/redo は commitWeeks 等価の確定操作なので、丸ごと振替の選択モードも
    // commitWeeks と同じく安全側で解除する(古い振替元のまま誤って振替先を選ぶ余地を残さない)。
    setWholeDayTransferSourceDate(null)
    setEditStudentDraft(null)
    // U-0a(INV-02・回帰防止): 戻し/やり直しはユーザー起因の編集なので、commitWeeks と同じく
    // 版数を上げて userInitiated:true で publish する。これを外すと後追いの publish effect が
    // userInitiated:false で発火し、App 側が clean 署名を更新して「保存済み」と誤認する
    // (保存ボタンが効かず、リロードで戻す前の状態が復活する)。
    committedBoardChangeVersionRef.current += 1
    onBoardStateChange?.(applied.publishPayload, { userInitiated: true })
    setStatusMessage('1つ前の状態に戻しました。')
  }

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1]
    if (!next) return
    recordOperationTrace('redo', `やり直し: ${summarizeWeeksDiff(weeks, next.weeks) || '机の変化なし'}`)

    // No.131: delta を undo 側エントリへ引き継ぐ(もう一度 undo できるようにする)。
    setUndoStack((current) => appendHistoryEntry(
      current,
      createHistoryEntry(weeks, weekIndex, selectedCellId, selectedDeskIndex, classroomSettings.holidayDates, classroomSettings.forceOpenDates, suppressedRegularLessonOccurrences, scheduleCountAdjustments, manualMakeupAdjustments, suppressedMakeupOrigins, fallbackMakeupStudents, manualLectureStockCounts, manualLectureStockOrigins, fallbackLectureStockStudents, next.specialSessionSubjectDelta),
    ))
    setRedoStack((current) => current.slice(0, -1))
    // No.131: redo は操作のやり直しなので差分を**順適用**する(講習削除の redo で希望数 -1 が再適用される)。
    if (next.specialSessionSubjectDelta) {
      const deltaEntry = next.specialSessionSubjectDelta
      onUpdateSpecialSessions((current) => applySubjectSlotsDeltaToSessions(current, deltaEntry, 1))
    }
    // U-0a(INV-02): 戻し/やり直しの適用内容は純関数へ一元化し、commitWeeks と同じ publish payload を作る。
    const applied = applyHistoryEntry(next, {
      classroomSettings,
      groupClassEntries,
      isLectureStockOpen,
      isMakeupStockOpen,
      studentScheduleRange,
      teacherScheduleRange,
    })
    if (applied.classroomSettingsChanged) {
      onUpdateClassroomSettings(applied.nextClassroomSettings)
    }
    setWeeks(next.weeks)
    setWeekIndex(next.weekIndex)
    setSelectedCellId(next.selectedCellId)
    setSelectedDeskIndex(next.selectedDeskIndex)
    setSuppressedRegularLessonOccurrences([...next.suppressedRegularLessonOccurrences])
    setScheduleCountAdjustments(cloneScheduleCountAdjustments(next.scheduleCountAdjustments))
    setManualMakeupAdjustments(cloneOriginMap(next.manualMakeupAdjustments))
    setSuppressedMakeupOrigins(cloneOriginMap(next.suppressedMakeupOrigins))
    setFallbackMakeupStudents(next.fallbackMakeupStudents)
    setManualLectureStockCounts({ ...next.manualLectureStockCounts })
    setManualLectureStockOrigins(cloneManualLectureStockOrigins(next.manualLectureStockOrigins))
    setFallbackLectureStockStudents({ ...next.fallbackLectureStockStudents })
    setTemplatePendingDesks(cloneTemplatePendingDeskMap(next.templatePendingDesks))
    setSelectedStudentId(null)
    setSelectedMakeupStockKey(null)
    setSelectedLectureStockKey(null)
    setStudentMenu(null)
    setTeacherMenu(null)
    // U-0c(INV-03 兄弟): undo/redo は commitWeeks 等価の確定操作なので、丸ごと振替の選択モードも
    // commitWeeks と同じく安全側で解除する(古い振替元のまま誤って振替先を選ぶ余地を残さない)。
    setWholeDayTransferSourceDate(null)
    setEditStudentDraft(null)
    // U-0a(INV-02・回帰防止): 戻し/やり直しはユーザー起因の編集なので、commitWeeks と同じく
    // 版数を上げて userInitiated:true で publish する。これを外すと後追いの publish effect が
    // userInitiated:false で発火し、App 側が clean 署名を更新して「保存済み」と誤認する
    // (保存ボタンが効かず、リロードで戻す前の状態が復活する)。
    committedBoardChangeVersionRef.current += 1
    onBoardStateChange?.(applied.publishPayload, { userInitiated: true })
    setStatusMessage('取り消した操作をやり直しました。')
  }

  // 並べ替えの適用範囲は「テンプレ画面=テンプレ全体」「盤面=表示中の週だけ」に限定する
  // (オーナー確認 2026-08-16)。他の週には触れない。
  const handleBoardSort = (mode: BoardSortMode) => {
    const nextWeeks = cloneWeeks(weeks)
    const nextCells = nextWeeks[weekIndex]

    // spec-template-behavior Q31（Issue #72・第 1 段 (C)・フラグ ON の教室だけ）: 保留（2 行）の机は位置・机 ID・中身を固定し、
    // 他の机だけを並べ替える（保留マップのキーは机 ID）。フラグ OFF は activeTemplatePendingDesks が null＝従来どおり。
    // 第 2 版 §9-22 案 A（オーナー決定 2026-11-06・確認リスト v2-1）: テンプレ由来の机も手入力の机も動かす（表示中の週だけ）。固定するのは保留の机だけ。
    // 再マージは授業 ID で突き合わせるので並び替えた形は読み込みでも残り、次のテンプレ保存の直前に runTemplateDiffApplyV2 が
    // restoreTemplateDeskOrder でテンプレの並びへ戻してから机番号で突き合わせる（戻さないと 2 行・講師の入れ替わりになる）。
    const resolveLockedDeskIds = (cellId: string) => collectTemplatePendingDeskIdsInCell(activeTemplatePendingDesks, cellId)
    if (mode === 'seat') {
      const sorted = seatSortCells(nextCells, { skipStatusSlotPack: true, resolveLockedDeskIds })
      sorted.forEach((cell, index) => { nextCells[index].desks = cell.desks })
    } else {
      for (const cell of nextCells) {
        cell.desks = packSortCellDesks(cell, { skipStatusSlotPack: true, lockedDeskIds: resolveLockedDeskIds(cell.id) })
      }
    }

    commitWeeks(nextWeeks, weekIndex, selectedCellId, 0)
    setStatusMessage(mode === 'seat'
      ? '表示中の週だけ、1日の中で講師ができるだけ同じ席番になるよう並べ替えました。'
      : '表示中の週だけ、埋まっている机を上に詰めて並び替えました。')
  }

  const handleApplySortMode = (mode: BoardSortMode) => {
    setSortMenuOpen(false)
    if (isTemplateMode) handleTemplateSort(mode)
    else handleBoardSort(mode)
  }

  // BoardGrid を memo 化するため、渡す関数/配列 props を安定参照化する。
  // useStableCallback は identity を固定しつつ常に最新のクロージャを呼ぶため挙動は変わらない。
  const stableHandleSelectDesk = useStableCallback(handleSelectDesk)
  const stableHandleStudentClick = useStableCallback(handleStudentClick)
  const stableHandleTemplatePendingLowerClick = useStableCallback(handleTemplatePendingLowerClick)
  const stableHandleTemplatePendingLowerTeacherClick = useStableCallback(handleTemplatePendingLowerTeacherClick)
  const stableHandleTemplatePendingLowerMouseDown = useStableCallback(handleTemplatePendingLowerMouseDown)
  const stableHandleStudentMouseDown = useStableCallback(handleStudentMouseDown)
  const stableHandleTeacherMouseDown = useStableCallback(handleTeacherMouseDown)
  const stableHandleDayHeaderClick = useStableCallback(handleDayHeaderClick)
  const stableHandleTemplateSelectDesk = useStableCallback(handleTemplateSelectDesk)
  const stableHandleTemplateStudentClick = useStableCallback(handleTemplateStudentClick)
  const stableResolveStudentGradeLabel = useStableCallback(resolveBoardStudentGradeLabel)
  const stableResolveDisplayedLessonType = useStableCallback(resolveDisplayedLessonType)
  // 外部生表記(外))はテンプレモードでも同じにする(通常授業テンプレにも外部生が並ぶため)。
  const stableIsExternalStudentName = useStableCallback(isExternalStudentName)
  const stableTemplateGradeLabel = useStableCallback((_name: string, fallbackGrade: string, _dateKey: string, birthDate?: string) => (birthDate ? resolveSchoolGradeLabel(birthDate, new Date()) : fallbackGrade))
  const stableTemplateLessonType = useStableCallback((_name: string, _subject: string, lessonType: LessonType | null) => lessonType)
  const stableNoopDayHeaderClick = useStableCallback(() => {})
  const stableHandleGroupSubjectClick = useStableCallback(handleGroupSubjectCellClick)
  const stableHandleGroupTeacherClick = useStableCallback(handleGroupTeacherCellClick)
  const normalizedWeeksFlat = useMemo(() => normalizedWeeks.flat(), [normalizedWeeks])

  // BoardToolbar を memo 化するため、渡す関数 props を参照安定化する（挙動は不変）。
  const tbOnUndo = useStableCallback(isTemplateMode ? handleTemplateUndo : handleUndo)
  const tbOnRedo = useStableCallback(isTemplateMode ? handleTemplateRedo : handleRedo)
  const tbOnOpenSortMenu = useStableCallback(() => setSortMenuOpen(true))
  const tbOnCopyDistributionUrl = useStableCallback(handleCopyDistributionUrl)
  const tbOnGoPrevWeek = useStableCallback(() => switchWeek(weekIndex - 1))
  const tbOnGoNextWeek = useStableCallback(() => switchWeek(weekIndex + 1))
  const tbOnJumpToDate = useStableCallback(jumpToWeekByDate)
  const tbOnOpenTemplatePendingList = useStableCallback(() => setTemplatePendingListOpen(true))
  const tbOnToggleLectureStock = useStableCallback(handleToggleLectureStock)
  const tbOnToggleMakeupStock = useStableCallback(handleToggleMakeupStock)
  const tbOnOpenStudentSchedule = useStableCallback(handleOpenStudentSchedule)
  const tbOnOpenTeacherSchedule = useStableCallback(handleOpenTeacherSchedule)
  const tbOnOpenRegularTemplate = useStableCallback(handleEnterTemplateMode)
  const tbOnPrintPdf = useStableCallback(handlePrintPdf)
  const tbOnCancelSelection = useStableCallback(handleCancelSelection)
  const tbOnOpenBasicData = useStableCallback(onOpenBasicData)
  const tbOnOpenSpecialData = useStableCallback(onOpenSpecialData)
  const tbOnOpenAutoAssignRules = useStableCallback(onOpenAutoAssignRules)
  const tbOnOpenBackupRestore = useStableCallback(onOpenBackupRestore)
  const tbOnLogout = useStableCallback(onLogout)
  const tbOnRestoreUndoSnapshot = useStableCallback(onRestoreUndoSnapshot ?? (() => {}))
  const tbOnDismissUndoSnapshot = useStableCallback(onDismissUndoSnapshot ?? (() => {}))
  const tbOnTemplateExport = useStableCallback(() => void handleTemplateExport())
  const tbOnTemplateImport = useStableCallback(handleTemplateImportClick)
  const tbOnTemplateSaveOverwrite = useStableCallback(handleTemplateSaveRequest)
  const tbOnTemplateClear = useStableCallback(handleTemplateClear)
  const tbOnTemplateClose = useStableCallback(handleExitTemplateMode)
  const tbOnSaveBoard = useStableCallback(onSaveBoard ?? (() => {}))

  return (
    <div className="page-shell page-shell-board-only">
      <BusyOverlay message={busyOverlayMessage} />
      {isBoardPrintSelectionOpen ? (
        <BoardPrintSelectionModal
          grid={buildBoardPrintGrid(cells)}
          weekLabel={weekScheduleTitle}
          isPrinting={isPrintingPdf}
          storageKey={classroomStorageKey}
          onCancel={() => setIsBoardPrintSelectionOpen(false)}
          onSubmit={(selection) => {
            setIsBoardPrintSelectionOpen(false)
            void runPrintPdf(selection)
          }}
        />
      ) : null}
      {distributionQrModal ? (
        <div className="distribution-qr-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setDistributionQrModal(null) }}>
          <div className="distribution-qr-modal" role="dialog" aria-modal="true" aria-label="講師日程共有 QR" data-testid="distribution-qr-modal">
            {classroomName ? <div className="distribution-qr-classroom">{classroomName}</div> : null}
            <div className="distribution-qr-title">講師日程共有</div>
            {distributionQrModal.isLoading ? (
              <div className="distribution-qr-loading" role="status" aria-live="polite">
                <span className="distribution-qr-spinner" aria-hidden="true" />
                <span>QRを作成しています</span>
              </div>
            ) : (
              <>
                <div className="distribution-qr-code" dangerouslySetInnerHTML={{ __html: distributionQrModal.svg }} />
                <div className="distribution-qr-url">{distributionQrModal.url}</div>
              </>
            )}
            <div className="distribution-qr-actions">
              <button className="primary-button slim" type="button" onClick={() => setDistributionQrModal(null)} data-testid="distribution-qr-close-button">閉じる</button>
            </div>
          </div>
        </div>
      ) : null}
      {centeredStatusMessage ? (
        <div className="status-banner status-banner-floating" data-testid="center-status-banner" role="status" aria-live="polite">
          {centeredStatusMessage}
        </div>
      ) : null}
      {pointerPreviewLabel ? <CursorFollowPreview label={pointerPreviewLabel} /> : null}
      {isDragMoveActive ? <div className="drag-move-screen-frame" aria-hidden="true" data-testid="drag-move-screen-frame" /> : null}
      <main className={`page-main page-main-board-only${isTemplateMode ? ' template-mode-active' : ''}`} onPointerDownCapture={acquireBoardInteraction}>
        <section className="board-panel board-panel-unified">
          {isBoardInteractionLocked && !isTemplateMode ? <div className="interaction-lock-banner" data-testid="board-interaction-lock-banner">{boardInteractionLockMessage}</div> : null}
          {/* テンプレ編集の見出し行（題名・反映開始日・机数）は廃止し、反映開始日はツールバーのボタン行（エクセル取込の右）へ（オーナー指示 2026-10-02）。 */}
          <input ref={templateFileInputRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={(e) => { void handleTemplateImportFile(e) }} />
          <BoardToolbar
            weekLabel={weekLabel}
            weekStartDate={weekDates[0]?.dateKey ?? displayWeekDate}
            classroomName={classroomName}
            statusMessage={statusMessage}
            lectureStockTotalCount={lectureStockTotalCount}
            isLectureStockOpen={isLectureStockOpen}
            makeupStockTotalCount={makeupStockTotalCount}
            isMakeupStockOpen={isMakeupStockOpen}
            isMakeupMoveActive={selectedMakeupStockKey !== null || selectedLectureStockKey !== null}
            isPrintingPdf={isPrintingPdf}
            isStudentScheduleOpen={isStudentScheduleOpen}
            isTeacherScheduleOpen={isTeacherScheduleOpen}
            hasSelectedStudent={selectedStudentId !== null || selectedMakeupStockKey !== null || selectedLectureStockKey !== null || templatePendingLowerMove !== null}
            canUndo={isTemplateMode ? templateUndoStack.length > 0 : undoStack.length > 0}
            canRedo={isTemplateMode ? templateRedoStack.length > 0 : redoStack.length > 0}
            canGoPrevWeek={!isTemplateMode}
            canGoNextWeek={!isTemplateMode}
            isTemplateMode={isTemplateMode}
            onUndo={tbOnUndo}
            onRedo={tbOnRedo}
            onOpenSortMenu={tbOnOpenSortMenu}
            onCopyDistributionUrl={tbOnCopyDistributionUrl}
            onReportToDeveloper={onReportToDeveloper}
            reportAnswerUnreadCount={reportAnswerUnreadCount}
            onOpenParentContactHistory={onOpenParentContactHistory}
            parentContactUnconfirmedCount={parentContactUnconfirmedCount}
            templatePendingDeskCount={templatePendingDeskCount}
            onOpenTemplatePendingList={activeTemplatePendingDesks ? tbOnOpenTemplatePendingList : undefined}
            onGoPrevWeek={tbOnGoPrevWeek}
            onGoNextWeek={tbOnGoNextWeek}
            onJumpToDate={tbOnJumpToDate}
            onToggleLectureStock={tbOnToggleLectureStock}
            onToggleMakeupStock={tbOnToggleMakeupStock}
            onOpenStudentSchedule={tbOnOpenStudentSchedule}
            onOpenTeacherSchedule={tbOnOpenTeacherSchedule}
            onOpenRegularTemplate={tbOnOpenRegularTemplate}
            onPrintPdf={tbOnPrintPdf}
            onCancelSelection={tbOnCancelSelection}
            onOpenBasicData={tbOnOpenBasicData}
            onOpenSpecialData={tbOnOpenSpecialData}
            onOpenAutoAssignRules={tbOnOpenAutoAssignRules}
            onOpenBackupRestore={tbOnOpenBackupRestore}
            onLogout={tbOnLogout}
            undoSnapshotLabel={undoSnapshotLabel ?? null}
            onRestoreUndoSnapshot={tbOnRestoreUndoSnapshot}
            onDismissUndoSnapshot={tbOnDismissUndoSnapshot}
            onTemplateExport={tbOnTemplateExport}
            onTemplateImport={tbOnTemplateImport}
            templateEffectiveStartDate={isTemplateMode ? templateEffectiveStartDate : undefined}
            onTemplateEffectiveStartDateChange={handleTemplateEffectiveStartDateChange}
            templateEffectiveStartDateMin={isTemplateMode && templateDiffApplyEnabled ? toDateKey(new Date()) : undefined}
            onTemplateSaveOverwrite={tbOnTemplateSaveOverwrite}
            templateSaveButtonLabel={templateDiffApplyEnabled ? '反映開始日以降にこのテンプレを反映' : undefined}
            onTemplateClear={tbOnTemplateClear}
            onTemplateClose={tbOnTemplateClose}
            onSaveBoard={tbOnSaveBoard}
            isBoardDirty={isBoardDirty}
            isBoardSaving={isBoardSaving}
            isBoardSaveDisabled={isBoardSaveDisabled}
            hasPendingSave={hasPendingSave}
            syncStatusMessage={syncStatusMessage}
            syncProgressPercent={syncProgressPercent}
            syncElapsedSeconds={syncElapsedSeconds}
          />
          <div ref={boardExportRef} className="board-export-surface" data-testid="board-export-surface">
          {!isTemplateMode && stockActionModal ? (() => {
            if (stockActionModal.type === 'lecture') {
              const lectureEntry = lectureStockEntries.find((entry) => entry.key === stockActionModal.entryKey) ?? null
              if (!lectureEntry) return null
              const entryLabel = lectureEntry.displayName
              const canAutoAssign = Boolean(lectureEntry.studentId && (lectureEntry.requestedCount ?? 0) > 0)
              const pendingItems = lecturePendingItemsByEntryKey.get(lectureEntry.key)?.pendingItems ?? []
              const makeupBalanceForEntry = lectureEntry.studentId
                ? Math.max(0, makeupStockEntries.find((group) => group.studentId === lectureEntry.studentId)?.balance ?? 0)
                : 0
              // 「ほかの講習期間にも割り振る」の対象(2026-12-04)。フラグ ON かつ 1 本以上あるときだけチェックを出す。
              const extendTargetSessions = lectureCrossSessionAutoAssignEnabled
                ? resolveCrossSessionAssignableSessions({ specialSessions, sessionId: lectureEntry.sessionId, studentId: lectureEntry.studentId })
                : []

              return (
                <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setStockActionModal(null) }}>
                  <div className="auto-assign-modal" role="dialog" aria-modal="true" data-testid="stock-action-modal">
                    <div className="auto-assign-modal-title">{entryLabel}{lectureEntry.sessionLabel ? ` (${lectureEntry.sessionLabel})` : ''}</div>
                    <div className="student-menu-help-text">未消化の講習を選んで個別割振するか、自動割振で一括配置します。</div>
                    <div className="stock-origin-list">
                      {pendingItems.length === 0 ? (
                        <div className="makeup-stock-empty">配置可能な未消化講習がありません。</div>
                      ) : pendingItems.map((item, index) => (
                        <div className="stock-origin-item-shell" key={`${item.subject}-${item.sessionId ?? ''}-${index}`}>
                          <button
                            type="button"
                            className="stock-origin-item stock-origin-item-main"
                            disabled={activeStockAutoAssignKey !== null}
                            onClick={() => {
                              handleSelectLectureStockEntry(lectureEntry, { hidePanelsDuringPlacement: true, item })
                              setStockActionModal(null)
                            }}
                            data-testid={`stock-origin-item-${index}`}
                          >
                            <span className="stock-origin-subject">{item.subject}</span>
                            {item.sessionLabel ? <span className="stock-origin-meta">{item.sessionLabel}</span> : null}
                            {item.startDate && item.endDate ? <span className="stock-origin-meta">{item.startDate} ～ {item.endDate}</span> : null}
                          </button>
                          <button
                            type="button"
                            className="stock-origin-delete"
                            disabled={activeStockAutoAssignKey !== null}
                            onClick={() => handleDeleteLecturePendingItem(lectureEntry, item)}
                            aria-label={`${entryLabel} の未消化講習 ${item.subject} を削除`}
                            data-testid={`stock-origin-delete-${index}`}
                          >
                            x
                          </button>
                        </div>
                      ))}
                    </div>
                    <label className="auto-assign-include-makeup" data-testid="stock-action-modal-include-makeup">
                      <input
                        type="checkbox"
                        checked={includeMakeupInAutoAssign}
                        disabled={activeStockAutoAssignKey !== null}
                        onChange={(event) => setIncludeMakeupInAutoAssign(event.target.checked)}
                      />
                      <span>未消化振替も同時に自動割り当てする{makeupBalanceForEntry > 0 ? `（残${makeupBalanceForEntry}コマ）` : '（残なし）'}</span>
                    </label>
                    {lectureCrossSessionAutoAssignEnabled && extendTargetSessions.length > 0 ? (
                      <label className="auto-assign-include-makeup" data-testid="stock-action-modal-extend-sessions">
                        <input
                          type="checkbox"
                          checked={extendLectureToOtherSessions}
                          disabled={activeStockAutoAssignKey !== null}
                          onChange={(event) => setExtendLectureSessionsModal(event.target.checked ? stockActionModal : null)}
                        />
                        <span>ほかの講習期間にも割り振る（{extendTargetSessions.map((session) => session.label).join('、')}）</span>
                      </label>
                    ) : null}
                    <div className="auto-assign-modal-actions">
                      <button
                        className="primary-button"
                        type="button"
                        disabled={!canAutoAssign || activeStockAutoAssignKey !== null}
                        onClick={async () => {
                          const modalEntryKey = lectureEntry.key
                          if (!modalEntryKey) return
                          const includeMakeup = includeMakeupInAutoAssign
                          const extendToOtherSessions = lectureCrossSessionAutoAssignEnabled && extendTargetSessions.length > 0 && extendLectureToOtherSessions
                          const restoreState = { lecture: isLectureStockOpen, makeup: isMakeupStockOpen }
                          await runStockAutoAssign(modalEntryKey, () => {
                            setStockPanelsRestoreState(restoreState)
                            setIsLectureStockOpen(false)
                            setIsMakeupStockOpen(false)
                            handleAutoAssignLectureStockEntry(lectureEntry, { includeMakeup, extendToOtherSessions })
                            setIsLectureStockOpen(restoreState.lecture)
                            setIsMakeupStockOpen(restoreState.makeup)
                            setStockPanelsRestoreState(null)
                          })
                          setStockActionModal(null)
                        }}
                        data-testid="stock-action-modal-auto"
                      >
                        {activeStockAutoAssignKey === lectureEntry.key
                          ? <span className="button-loading-content"><span className="button-spinner" aria-hidden="true" />自動割振中</span>
                          : '自動割振'}
                      </button>
                      <button className="secondary-button slim" type="button" disabled={activeStockAutoAssignKey !== null} onClick={() => setStockActionModal(null)} data-testid="stock-action-modal-cancel">閉じる</button>
                    </div>
                  </div>
                </div>
              )
            }

            if (stockActionModal.type === 'makeup') {
              const makeupEntry = makeupStockEntries.find((entry) => entry.key === stockActionModal.entryKey) ?? null
              if (!makeupEntry) return null
              const stockStudentKey = makeupEntry.stockStudentKey
              const rawEntries = rawMakeupStockEntries.filter((raw) => getStockStudentKeyFromEntryKey(raw.key) === stockStudentKey && raw.balance > 0)

              const originItems: MakeupStockOriginItem[] = []
              for (const raw of rawEntries) {
                const visibleCount = Math.max(0, raw.balance)
                for (let i = 0; i < visibleCount && i < raw.remainingOriginDates.length; i++) {
                  originItems.push({
                    rawEntryKey: raw.key,
                    originIndex: i,
                    date: raw.remainingOriginDates[i] ?? '',
                    slotNumber: raw.remainingOriginSlots[i] ?? null,
                    label: raw.remainingOriginLabels[i] ?? '',
                    reasonLabel: raw.remainingOriginReasonLabels[i] ?? '振替発生',
                    subject: raw.subject,
                  })
                }
              }

              return (
                <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setStockActionModal(null) }}>
                  <div className="auto-assign-modal" role="dialog" aria-modal="true" data-testid="stock-action-modal">
                    <div className="auto-assign-modal-title">{makeupEntry.displayName}</div>
                    <div className="student-menu-help-text">配置したい未消化振替を選んでください。空欄セルをクリックして配置します。</div>
                    <div className="stock-origin-list">
                      {originItems.length === 0 ? (
                        <div className="makeup-stock-empty">配置可能な未消化振替がありません。</div>
                      ) : originItems.map((item, index) => (
                        <div className="stock-origin-item-shell" key={`${item.rawEntryKey}-${item.originIndex}`}>
                          <button
                            type="button"
                            className="stock-origin-item stock-origin-item-main"
                            onClick={() => {
                              handleSelectMakeupStockEntry(makeupEntry, { rawKey: item.rawEntryKey, originDate: buildOriginToken(item.date, item.slotNumber), hidePanelsDuringPlacement: true })
                              setStockActionModal(null)
                            }}
                            data-testid={`stock-origin-item-${index}`}
                          >
                            <span className="stock-origin-subject">{item.subject}</span>
                            <span className="stock-origin-meta">{item.label}</span>
                            <span className="stock-origin-meta">({item.reasonLabel})</span>
                          </button>
                          <button
                            type="button"
                            className="stock-origin-delete"
                            onClick={() => handleDeleteMakeupOriginItem(makeupEntry, item)}
                            aria-label={`${makeupEntry.displayName} の未消化振替 ${item.subject} を削除`}
                            data-testid={`stock-origin-delete-${index}`}
                          >
                            x
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="auto-assign-modal-actions">
                      <button className="secondary-button slim" type="button" onClick={() => setStockActionModal(null)} data-testid="stock-action-modal-cancel">閉じる</button>
                    </div>
                  </div>
                </div>
              )
            }

            return null
          })() : null}
          <BoardGrid
            cells={displayCells}
            linkResolutionCells={isTemplateMode ? displayCells : normalizedWeeksFlat}
            selectedStudentId={selectedStudentId}
            selectedStudentSeat={selectedStudentBoardSeat}
            highlightedCell={highlightedCell}
            highlightedHolidayDate={isTemplateMode ? null : selectedHolidayDate}
            yearLabel={isTemplateMode ? '' : yearLabel}
            specialPeriods={isTemplateMode ? EMPTY_SPECIAL_PERIODS : visibleSpecialSessions}
            groupClassEntries={groupClassEntries}
            resolveStudentDisplayName={resolveBoardStudentEntryDisplayName}
            resolveStudentGradeLabel={isTemplateMode ? stableTemplateGradeLabel : stableResolveStudentGradeLabel}
            resolveDisplayedLessonType={isTemplateMode ? stableTemplateLessonType : stableResolveDisplayedLessonType}
            isExternalStudentName={stableIsExternalStudentName}
            onDayHeaderClick={isTemplateMode ? stableNoopDayHeaderClick : stableHandleDayHeaderClick}
            onTeacherClick={isTemplateMode ? stableHandleTemplateSelectDesk : stableHandleSelectDesk}
            onStudentClick={isTemplateMode ? stableHandleTemplateStudentClick : stableHandleStudentClick}
            dragMoveActive={isDragMoveActive}
            highlightedPendingLower={isTemplateMode ? null : templatePendingLowerMove}
            openedPendingSeat={openedPendingRowHighlight}
            onStudentMouseDown={isTemplateMode ? undefined : stableHandleStudentMouseDown}
            onTeacherMouseDown={isTemplateMode ? undefined : stableHandleTeacherMouseDown}
            onGroupSubjectClick={stableHandleGroupSubjectClick}
            onGroupTeacherClick={stableHandleGroupTeacherClick}
            transferSourceRestDisplayEnabled={transferSourceRestDisplayEnabled}
            templatePendingDesks={isTemplateMode ? undefined : (activeTemplatePendingDesks ?? undefined)}
            showManualOriginColor={!isTemplateMode && templateDiffApplyEnabled}
            showTeacherRest={!isTemplateMode && templateDiffApplyEnabled}
            onTemplatePendingLowerClick={isTemplateMode || !activeTemplatePendingDesks ? undefined : stableHandleTemplatePendingLowerClick}
            onTemplatePendingLowerTeacherClick={isTemplateMode || !activeTemplatePendingDesks ? undefined : stableHandleTemplatePendingLowerTeacherClick}
            onTemplatePendingLowerMouseDown={isTemplateMode || !activeTemplatePendingDesks || !studentDragMoveEnabled ? undefined : stableHandleTemplatePendingLowerMouseDown}
          />
          {!isTemplateMode && templatePendingDeskMenuContext && templatePendingDeskMenu ? (
            // spec-template-behavior Q26-1・Q26-3・Q30（第 1 段 (B)）: 保留（2 行・緑）の机のメニュー。下段の中身と
            // 「テンプレを採用」「既存を採用」。狭い画面では盤面の下段が帯「保留 n」になり、帯のタップでここを開く。
            <div
              ref={templatePendingDeskMenuRef}
              className="student-menu-popover template-pending-desk-menu"
              style={templatePendingDeskMenuPosition}
              data-testid="template-pending-desk-menu"
            >
              <div className="student-menu-head">
                <strong>{templatePendingDeskMenu.target === 'teacher'
                  ? `保留 ${templatePendingDeskMenuContext.cell.dateLabel} ${templatePendingDeskMenuContext.cell.slotLabel} / ${templatePendingDeskMenuContext.deskIndex + 1}机目（講師: テンプレ ${formatDeskTeacherLabel(templatePendingDeskMenuContext.desk.teacher).trim() || 'なし'}／手入力 ${templatePendingDeskMenuContext.entry.lower.teacher?.teacher ?? ''}）`
                  : `保留 ${templatePendingDeskMenuContext.cell.dateLabel} ${templatePendingDeskMenuContext.cell.slotLabel} / ${templatePendingDeskMenuContext.deskIndex + 1}机目・席 ${templatePendingDeskMenu.lowerIndex + 1}（上段＝テンプレ／下段＝手入力）`}</strong>
                <button type="button" className="student-menu-close" onClick={() => setTemplatePendingDeskMenu(null)}>x</button>
              </div>
              {/* 4 択だけ（確認リスト v1.5.576 その他欄「このメニューがわかりにくい。まず選択肢として テンプレ授業を採用／手入力データを採用／
                  手入力データを削除／手入力データを移動 だけを表示して」）。手入力データ＝押した席の下段（生徒・メモ）。確認文はボタンを押したあとに出す。 */}
              {templatePendingDeskMenu.target === 'teacher' ? (
                // 講師と生徒を別々に採用（オーナー確定 2026-10-27・確認リスト tp-64）: 講師だけを決める 2 択。生徒の席には触れない。
                <div className="student-menu-section template-pending-desk-menu-actions" data-testid="template-pending-teacher-menu-actions">
                  <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('adopt-template-teacher')} data-testid="template-pending-adopt-template-teacher-button">上段(テンプレ)の講師を採用する</button>
                  <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('adopt-existing-teacher')} data-testid="template-pending-adopt-existing-teacher-button">下段(手入力)の講師を採用する</button>
                </div>
              ) : (() => {
                const lower = templatePendingDeskMenuContext.entry.lower
                const index = templatePendingDeskMenu.lowerIndex
                const lowerStudent = lower.lesson?.studentSlots[index] ?? null
                const lowerMemo = lower.memoSlots?.[index] ?? null
                return (
                  <div className="student-menu-section template-pending-desk-menu-actions" data-testid="template-pending-desk-menu-actions">
                    {/* 席ごと（オーナー指示 2026-10-03・Q26-10）: 採用の 2 つも押した席（index）の下段だけが対象。もう一方の席の下段は保留のまま。 */}
                    <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('adopt-template', index)} data-testid="template-pending-adopt-template-button">上段(テンプレ)を採用する</button>
                    <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('adopt-existing', index)} data-testid="template-pending-adopt-existing-button">下段(手入力)を採用する</button>
                    {lowerStudent ? (
                      <button type="button" className="menu-link-button" onClick={() => handleStartTemplatePendingLowerMove(index)} data-testid={`template-pending-lower-move-${index}`}>下段(手入力)を移動する</button>
                    ) : null}
                    {lowerStudent ? (
                      <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('delete-lower-student', index)} data-testid={`template-pending-lower-delete-${index}`}>下段(手入力)を削除する</button>
                    ) : lowerMemo && lowerMemo.trim() ? (
                      <button type="button" className="menu-link-button" onClick={() => handleResolveTemplatePendingDesk('delete-lower-memo', index)} data-testid={`template-pending-lower-memo-delete-${index}`}>下段(手入力)を削除する</button>
                    ) : null}
                  </div>
                )
              })()}
            </div>
          ) : null}
          {wholeDayTransferSourceDate && !isTemplateMode ? (
            <div className="whole-day-transfer-banner" data-testid="whole-day-transfer-banner">
              <span>丸ごと振替: 振替元 {wholeDayTransferSourceDate} — 振替先の日付ヘッダーをクリックしてください</span>
              <button
                type="button"
                className="secondary-button slim"
                data-testid="whole-day-transfer-cancel"
                onClick={() => {
                  setWholeDayTransferSourceDate(null)
                  setStatusMessage('丸ごと振替をキャンセルしました。')
                }}
              >キャンセル</button>
            </div>
          ) : null}
          {dayHeaderMenu ? (
            <div className="day-header-menu-backdrop" onClick={() => setDayHeaderMenu(null)}>
              <div
                className="day-header-menu"
                style={{ left: dayHeaderMenu.x, top: dayHeaderMenu.y }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="day-header-menu-title">{dayHeaderMenu.dateKey}</div>
                {canReleaseWholeDayTransferPair(suppressedRegularLessonOccurrences, dayHeaderMenu.dateKey) ? (
                  <button
                    className="day-header-menu-button"
                    data-testid="day-header-menu-transfer-release"
                    onClick={() => {
                      const dk = dayHeaderMenu.dateKey
                      setDayHeaderMenu(null)
                      handleReleaseWholeDayTransferPair(dk)
                    }}
                  >丸ごと振替を解除</button>
                ) : null}
                <button
                  className="day-header-menu-button"
                  data-testid="day-header-menu-transfer"
                  onClick={() => {
                    const dk = dayHeaderMenu.dateKey
                    setDayHeaderMenu(null)
                    const pairedWith = findWholeDayTransferPairForDate(suppressedRegularLessonOccurrences, dk)
                    const blockReason = (pairedWith ? `${dk} はすでに丸ごと振替（${pairedWith.sourceDateKey} → ${pairedWith.targetDateKey}）に使われています。先に「丸ごと振替を解除」してください。` : null)
                      ?? (templateDiffApplyEnabled
                        ? resolveWholeDayTransferPairSourceBlockReason(normalizedWeeks.flat().filter((cell) => cell.dateKey === dk))
                        : resolveWholeDayTransferSourceBlockReason(normalizedWeeks.flat().filter((cell) => cell.dateKey === dk)))
                      ?? (activeTemplatePendingDesks ? resolveTemplatePendingDateBlockReason(activeTemplatePendingDesks, weeks, dk, '丸ごと振替') : null)
                    if (blockReason) {
                      notifyWholeDayTransferBlocked(blockReason)
                      return
                    }
                    setWholeDayTransferSourceDate(dk)
                    setStatusMessage(templateDiffApplyEnabled
                      ? `丸ごと振替: 振替元 ${dk} を選択しました。振替先（同じ曜日の日）の日付ヘッダーをクリックしてください。`
                      : `丸ごと振替: 振替元 ${dk} を選択しました。振替先の日付ヘッダーをクリックしてください。`)
                  }}
                >丸ごと振替</button>
                <button
                  className="day-header-menu-button"
                  data-testid="day-header-menu-holiday"
                  onClick={() => {
                    const dk = dayHeaderMenu.dateKey
                    setDayHeaderMenu(null)
                    handleToggleHolidayDate(dk)
                  }}
                >休日設定</button>
                <button
                  className="day-header-menu-button"
                  data-testid="day-header-menu-clear-students"
                  onClick={() => {
                    const dk = dayHeaderMenu.dateKey
                    handleClearStudentsOnDate(dk)
                  }}
                >生徒を空にする</button>
              </div>
            </div>
          ) : null}
          </div>
          {!isTemplateMode && !studentMenu && !teacherMenu && !selectedStudentId && isLectureStockOpen ? (
            <div className="stock-select-modal-overlay">
              <div className="stock-select-modal" role="dialog" aria-modal="true" data-testid="lecture-stock-panel">
                <div className="makeup-stock-panel-head">
                  <div className="stock-floating-panel-title">
                    <strong>未消化講習</strong>
                    <span className="basic-data-muted-inline">生徒を選ぶと未消化一覧を表示します。表示名で検索できます。</span>
                  </div>
                  <button className="secondary-button slim stock-floating-close" type="button" onClick={() => setIsLectureStockOpen(false)} data-testid="lecture-stock-close-button">閉じる</button>
                </div>
                <input
                  type="text"
                  className="stock-select-search"
                  placeholder="表示名で検索"
                  value={stockStudentSearch}
                  onChange={(event) => setStockStudentSearch(event.target.value)}
                  autoFocus
                  data-testid="lecture-stock-search"
                />
                <div className="stock-select-list">
                  {(() => {
                    const query = stockStudentSearch.trim().toLowerCase()
                    if (visibleLectureStockEntries.length === 0) {
                      return <div className="makeup-stock-empty">現在の未消化講習はありません。</div>
                    }
                    const filtered = query ? visibleLectureStockEntries.filter((entry) => entry.displayName.toLowerCase().includes(query)) : visibleLectureStockEntries
                    if (filtered.length === 0) {
                      return <div className="makeup-stock-empty">「{stockStudentSearch}」に一致する生徒はいません。</div>
                    }
                    return filtered.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        className={`lecture-stock-row${selectedLectureStockKey === entry.key ? ' active' : ''}`}
                        onClick={() => setStockActionModal({ type: 'lecture', entryKey: entry.key })}
                        title={entry.title}
                        data-testid={`lecture-stock-entry-${entry.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                      >
                        <span className="makeup-stock-name">{entry.displayName}</span>
                        {entry.sessionLabel ? <span className="lecture-stock-session">{entry.sessionLabel}</span> : null}
                        <span className="status-chip">+{entry.requestedCount}</span>
                      </button>
                    ))
                  })()}
                </div>
              </div>
            </div>
          ) : null}
          {!isTemplateMode && !studentMenu && !teacherMenu && !selectedStudentId && isMakeupStockOpen ? (
            <div className="stock-select-modal-overlay">
              <div className="stock-select-modal" role="dialog" aria-modal="true" data-testid="makeup-stock-panel">
                <div className="makeup-stock-panel-head">
                  <div className="stock-floating-panel-title">
                    <strong>未消化振替</strong>
                    <span className="basic-data-muted-inline">残数のある生徒を選ぶと未消化一覧を表示します。表示名で検索できます。</span>
                  </div>
                  <button className="secondary-button slim stock-floating-close" type="button" onClick={() => setIsMakeupStockOpen(false)} data-testid="makeup-stock-close-button">閉じる</button>
                </div>
                <input
                  type="text"
                  className="stock-select-search"
                  placeholder="表示名で検索"
                  value={stockStudentSearch}
                  onChange={(event) => setStockStudentSearch(event.target.value)}
                  autoFocus
                  data-testid="makeup-stock-search"
                />
                <div className="stock-select-list">
                  {(() => {
                    const query = stockStudentSearch.trim().toLowerCase()
                    if (visibleMakeupStockEntries.length === 0) {
                      return <div className="makeup-stock-empty">現在の未消化振替はありません。</div>
                    }
                    const filtered = query ? visibleMakeupStockEntries.filter((entry) => entry.displayName.toLowerCase().includes(query)) : visibleMakeupStockEntries
                    if (filtered.length === 0) {
                      return <div className="makeup-stock-empty">「{stockStudentSearch}」に一致する生徒はいません。</div>
                    }
                    return filtered.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        className={`makeup-stock-row${selectedMakeupStockKey === entry.key ? ' active' : ''}${entry.balance < 0 ? ' is-negative' : ''}`}
                        onClick={() => setStockActionModal({ type: 'makeup', entryKey: entry.key })}
                        disabled={entry.balance <= 0}
                        title={entry.title}
                        data-testid={`makeup-stock-entry-${entry.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                      >
                        <span className="makeup-stock-name">{entry.displayName}</span>
                        <span className={`status-chip ${entry.balance < 0 ? 'secondary' : ''}`}>{entry.balance > 0 ? `+${entry.balance}` : entry.balance}</span>
                      </button>
                    ))
                  })()}
                </div>
              </div>
            </div>
          ) : null}
          {!isTemplateMode && autoAssignDebugReport ? (
            <div
              className="auto-assign-result-modal-overlay"
              data-testid="auto-assign-debug-overlay"
              onClick={(event) => { if (event.target === event.currentTarget) setAutoAssignDebugReport(null) }}
              role="presentation"
            >
              <section className="auto-assign-result-modal" data-testid="auto-assign-debug-panel" role="dialog" aria-modal="true" aria-label={autoAssignDebugReport.title}>
                <div className="auto-assign-result-modal-head">
                  <strong className="auto-assign-result-modal-title">{autoAssignDebugReport.title}</strong>
                  <button className="secondary-button slim" type="button" onClick={() => setAutoAssignDebugReport(null)} data-testid="auto-assign-debug-close">閉じる</button>
                </div>
                <div className="auto-assign-result-section">
                  <div className="auto-assign-result-section-title">ルール対応率</div>
                  {autoAssignDebugReport.complianceLines.length > 0 ? (
                    <ul className="auto-assign-result-compliance" data-testid="auto-assign-debug-compliance">
                      {autoAssignDebugReport.complianceLines.map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  ) : (
                    <div className="basic-data-muted-inline">対象ルールはありません。</div>
                  )}
                </div>
                {autoAssignDebugReport.unassignedCount > 0 ? (
                  <div className="auto-assign-result-unassigned" data-testid="auto-assign-debug-unassigned">
                    <div className="auto-assign-result-unassigned-count">割り当て不可コマ数：{autoAssignDebugReport.unassignedCount}コマ</div>
                    <div className="auto-assign-result-unassigned-note">(割り振れるコマがありませんでした。手動で講習期間外に割り振るなどしてください。)</div>
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}
          {teacherMenu && teacherMenuContext ? (
            <div
              ref={teacherMenuRef}
              className="student-menu-popover teacher-menu-popover"
              style={teacherMenuPosition}
              data-testid="teacher-action-menu"
            >
              <div className="student-menu-head">
                <strong>講師設定</strong>
                <button type="button" className="student-menu-close" onClick={() => setTeacherMenu(null)}>x</button>
              </div>
              <div className="student-menu-meta">
                {`${teacherMenuContext.cell.dateLabel} ${teacherMenuContext.cell.slotLabel} / ${teacherMenu.deskIndex + 1}机目`}
              </div>
              <div className="student-menu-section">
                <label className="student-menu-label" htmlFor="teacher-select-input">講師</label>
                {/* 虫眼鏡で絞り込み(オーナー要望 2026-10-16・SearchableSelect)。 */}
                <SearchableSelect
                  id="teacher-select-input"
                  className="student-menu-select"
                  value={teacherMenu.selectedTeacherName}
                  onChange={(nextTeacherName) => setTeacherMenu((current) => (current ? { ...current, selectedTeacherName: nextTeacherName } : current))}
                  testId="teacher-select-input"
                  options={teacherOptions.map((teacher) => {
                    const lectureMark = teacherOptionLectureMarks.get(teacher.id)
                    return { key: teacher.id, value: teacher.name, label: lectureMark ? teacher.name + '　' + lectureMark : teacher.name }
                  })}
                />
              </div>
              <div className="student-menu-section student-menu-actions">
                <button type="button" className="primary-button" onClick={isTemplateMode ? handleTemplateConfirmTeacher : handleConfirmTeacher} data-testid="teacher-select-confirm-button">保存</button>
                {/* 講師の居ない行の机の埋め草「講師未割当」（表示は空欄）は講師ではないので、削除・休みのボタンを出さない（2026-11-07・utils/deskTeacherLabel.ts）。 */}
                {hasRealDeskTeacher(teacherMenuContext?.desk.teacher) ? (
                  <button type="button" className="menu-link-button danger" onClick={isTemplateMode ? handleTemplateDeleteTeacher : handleDeleteTeacher} data-testid="teacher-delete-button">講師削除</button>
                ) : null}
                {/* 講師の休み（spec-template-conflict-v2 §2-4・段 3）: フラグ ON の教室のコマ表だけ。休みの机は同じボタンで解除。 */}
                {!isTemplateMode && templateDiffApplyEnabled && teacherMenuContext && (hasRealDeskTeacher(teacherMenuContext.desk.teacher) || hasDeskTeacherRest(teacherMenuContext.desk)) ? (
                  <button type="button" className="menu-link-button" onClick={handleToggleTeacherRest} data-testid="teacher-rest-button">
                    {hasDeskTeacherRest(teacherMenuContext.desk) ? `休みを解除する(${teacherMenuContext.desk.teacherRest!.teacher})` : '休み'}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {groupClassMenu ? (
            <div className="day-header-menu-backdrop" onClick={() => setGroupClassMenu(null)}>
              <div
                className="student-menu-popover group-class-menu-popover"
                style={{ left: Math.max(12, groupClassMenu.x - 20), top: Math.max(24, groupClassMenu.y + 8) }}
                onClick={(event) => event.stopPropagation()}
                data-testid="group-class-menu"
              >
                <div className="student-menu-head">
                  <strong>{`集団授業 ${groupClassBandTimeLabels[groupClassMenu.band]}`}</strong>
                  <button type="button" className="student-menu-close" onClick={() => setGroupClassMenu(null)}>x</button>
                </div>
                <div className="student-menu-meta">{groupClassMenu.dateKey}</div>
                {groupClassMenu.kind === 'subject-pick' ? (
                  <div className="student-menu-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {groupClassSubjects.map((subject) => (
                      <button key={subject} type="button" className="primary-button" onClick={() => handlePickGroupSubject(subject)} data-testid={`group-subject-option-${subject}`}>{subject}</button>
                    ))}
                  </div>
                ) : null}
                {groupClassMenu.kind === 'subject-actions' ? (
                  <div className="student-menu-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button type="button" className="primary-button" onClick={handleOpenGroupAttendance} data-testid="group-attendance-open">出席者一覧</button>
                    <button type="button" className="menu-link-button danger" onClick={handleDeleteGroupClassEntry} data-testid="group-entry-delete">削除</button>
                  </div>
                ) : null}
                {groupClassMenu.kind === 'teacher' ? (
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="group-teacher-select">担当講師</label>
                    {/* 選んだ瞬間に保存する選択なので、打つたびの自動選択はしない(SearchableSelect・2026-10-16)。 */}
                    <SearchableSelect
                      id="group-teacher-select"
                      className="student-menu-select"
                      value={groupClassEntries[groupClassEntryKey(groupClassMenu.dateKey, groupClassMenu.band)]?.teacherName ?? ''}
                      onChange={handlePickGroupTeacher}
                      autoSelectOnSearch={false}
                      testId="group-teacher-select"
                      options={[
                        { value: '', label: '未設定', pinned: true },
                        ...teachers.map((teacher) => {
                          const teacherDisplayName = getTeacherDisplayName(teacher)
                          return { key: teacher.id, value: teacherDisplayName, label: teacherDisplayName, searchText: teacher.name }
                        }),
                      ]}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          {groupAttendanceTarget ? (() => {
            const target = groupAttendanceTarget
            const entry = groupClassEntries[groupClassEntryKey(target.dateKey, target.band)]
            if (!entry) return null
            const subject = entry.subject
            const studentById = new Map(students.map((student) => [student.id, student]))
            // 名簿の初期メンバー = その科目に「参加」提出した中3（被覆する特別講習から）。
            const coveringSession = specialSessions.find((session) => target.dateKey >= session.startDate && target.dateKey <= session.endDate) ?? null
            const participantRows = coveringSession
              ? Object.entries(coveringSession.studentInputs)
                .filter(([, input]) => resolveGroupClassParticipation(input, subject))
                .map(([studentId]) => studentById.get(studentId))
                .filter((student): student is StudentRow => Boolean(student))
                .sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, target.dateKey))
                .map((student) => ({ id: student.id, name: getStudentDisplayName(student) }))
              : []
            // 手動追加の候補 = その日に在籍する中3全員。
            const grade9Candidates = students
              .filter((student) => resolveCurrentStudentGradeLabel(student, target.dateKey) === '中3')
              .sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, target.dateKey))
              .map((student) => ({ id: student.id, name: getStudentDisplayName(student) }))
            const dateCell = cells.find((cell) => cell.dateKey === target.dateKey)
            const dateLabel = dateCell ? `${target.dateKey}（${dateCell.dayLabel}）` : target.dateKey
            return (
              <GroupAttendanceModal
                key={`${target.dateKey}_${target.band}`}
                dateLabel={dateLabel}
                bandTimeLabel={groupClassBandTimeLabels[target.band]}
                subject={subject}
                teacherName={entry.teacherName}
                schoolName={classroomSettings.scheduleHeader?.schoolName}
                participants={participantRows}
                grade9Candidates={grade9Candidates}
                initialAbsentIds={entry.absentStudentIds}
                initialAddedIds={entry.addedStudentIds}
                onSave={handleSaveGroupAttendance}
                onCancel={() => setGroupAttendanceTarget(null)}
              />
            )
          })() : null}
          {sortMenuOpen ? (
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setSortMenuOpen(false) }}>
              <div className="auto-assign-modal" role="dialog" aria-modal="true" data-testid="board-sort-menu-modal" style={{ minWidth: 300 }}>
                <div className="auto-assign-modal-title">並べ替えの種類を選択</div>
                <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap' }}>
                  {isTemplateMode ? 'テンプレ全体に適用します。' : '表示中の週だけに適用します。'}
                </div>
                <div className="student-menu-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button type="button" className="primary-button" onClick={() => handleApplySortMode('pack')} data-testid="board-sort-pack-button">
                    上に詰めて並べ替え
                  </button>
                  <div className="student-menu-help-text">空いた机を下にまとめます。</div>
                  <button type="button" className="primary-button" onClick={() => handleApplySortMode('seat')} data-testid="board-sort-seat-button">
                    同席番で並べ替え
                  </button>
                  <div className="student-menu-help-text">{isTemplateMode ? '曜日ごとに' : '1日ごとに'}、講師をできるだけ同じ席番へ揃えます。</div>
                </div>
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="secondary-button" onClick={() => setSortMenuOpen(false)} data-testid="board-sort-cancel-button">キャンセル</button>
                </div>
              </div>
            </div>
          ) : null}
          {templateImportDateOptions ? (
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setTemplateImportDateOptions(null) }}>
              <div className="auto-assign-modal" role="dialog" aria-modal="true" style={{ minWidth: 260 }}>
                <div className="auto-assign-modal-title">取り込むテンプレートの開始日を選択</div>
                <div className="student-menu-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {templateImportDateOptions.dates.map((d) => (
                    <button key={d} className="primary-button" type="button" onClick={() => handleTemplateImportWithDate(d)}>{d}</button>
                  ))}
                </div>
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="secondary-button" onClick={() => setTemplateImportDateOptions(null)}>キャンセル</button>
                </div>
              </div>
            </div>
          ) : null}
          {!isTemplateMode && isTemplatePendingListOpen ? (
            // 決定記録 48 §3（spec-template-behavior §H Q42-6）: 保留（2 行・緑）の机の週をまたいだ一覧。読むだけ。
            // 片づけは「このコマへ」で移った先の緑の机の下段（保留の机メニュー）で行う。
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setTemplatePendingListOpen(false) }}>
              <div className="auto-assign-modal template-pending-list-modal" role="dialog" aria-modal="true" aria-label="保留の机の一覧" data-testid="template-pending-list-modal">
                <div className="auto-assign-modal-title">{`保留の机の一覧（${templatePendingListRows.length}机）`}</div>
                <div className="student-menu-help-text">日付の早い順。「このコマへ」でその週へ移り、緑の机の下の行を押して片づけます（下の行はコマ表の PDF・共有画面には出ません）。</div>
                <ul className="template-pending-list" data-testid="template-pending-list">
                  {templatePendingListRows.map((row) => (
                    <li key={row.key} className="template-pending-list-row" data-testid="template-pending-list-row">
                      <div className="template-pending-list-head">
                        {`${row.dateLabel}(${row.dayLabel}) ${row.slotLabel} / ${row.deskIndex + 1}机目`}
                        <span className="template-pending-list-kind">{row.kindLabel}</span>
                      </div>
                      <div className="template-pending-list-detail">
                        {`下の行(保留): ${row.lowerLabels.length > 0 ? row.lowerLabels.join('・') : '(なし)'} / 上の行: ${row.upperLabels.length > 0 ? row.upperLabels.join('・') : '(空き)'}`}
                      </div>
                      <div className="template-pending-list-reason">{row.reason}</div>
                      <button type="button" className="secondary-button slim" onClick={() => handleJumpToTemplatePendingDesk(row)} data-testid="template-pending-list-jump-button">このコマへ</button>
                    </li>
                  ))}
                </ul>
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="primary-button" onClick={() => setTemplatePendingListOpen(false)} data-testid="template-pending-list-close-button">閉じる</button>
                </div>
              </div>
            </div>
          ) : null}
          {wholeDayTransferBlockedNotice ? (
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setWholeDayTransferBlockedNotice(null) }}>
              <div className="auto-assign-modal" role="alertdialog" aria-modal="true" data-testid="whole-day-transfer-blocked-modal">
                <div className="auto-assign-modal-title">丸ごと振替はできません</div>
                <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap' }}>{wholeDayTransferBlockedNotice}</div>
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="primary-button" onClick={() => setWholeDayTransferBlockedNotice(null)} data-testid="whole-day-transfer-blocked-close-button">閉じる</button>
                </div>
              </div>
            </div>
          ) : null}
          {templateSaveConfirm ? (
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) setTemplateSaveConfirm(null) }}>
              <div className="auto-assign-modal" role="dialog" aria-modal="true" data-testid="template-save-confirm-modal">
                <div className="auto-assign-modal-title">
                  {templateSaveConfirm.diffSummary ? 'テンプレート保存' : 'テンプレート上書き保存'}
                </div>
                {/* 本文は 1 行だけ（オーナー指示 2026-10-24「文章が長すぎる。ユーザーはほとんど見ない。1 行くらいに大事なことだけ」）。
                    範囲・内訳・生徒ごとの理由・テンプレの変更点は「詳細」に畳む（中身は従来の確認文と同じ）。 */}
                <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap' }} data-testid="template-save-confirm-message">
                  {templateSaveConfirm.diffSummary
                    ? buildTemplateDiffConfirmHeadline(templateSaveConfirm.template.effectiveStartDate, templateSaveConfirm.diffSummary, { todayKey: templateSaveConfirm.todayKey })
                    : `${templateSaveConfirm.template.effectiveStartDate} 以降をテンプレだけで作り直します。手入力・メモ・振替・講習は消えます。`}
                </div>
                {templateSaveConfirm.diffSummary ? (
                  <details className="student-menu-section template-save-confirm-detail" data-testid="template-save-confirm-detail">
                    <summary className="student-menu-help-text" style={{ cursor: 'pointer' }}>詳細</summary>
                    <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap', maxHeight: 240, overflowY: 'auto' }} data-testid="template-save-confirm-detail-text">
                      {buildTemplateDiffConfirmDetail(templateSaveConfirm.template.effectiveStartDate, templateSaveConfirm.diffSummary, { scopeNote: templateSaveConfirm.scopeNote, todayKey: templateSaveConfirm.todayKey, studentNotes: templateSaveConfirm.studentNotes })}
                    </div>
                    {templateSaveConfirm.definitionDiff && !templateSaveConfirm.definitionDiff.allSlots && templateSaveConfirm.definitionDiff.changedSlotKeys.length > 0 ? (
                      // Q39: テンプレの変更点一覧。範囲は選ばせない（オーナー指示 2026-10-15・確認リスト v1.5.596 tp-44/tp-46 メモ「選択肢は不要で、
                      // 自動的に変更のあったコマだけ反映して。何も変更なかったときだけ自動で全コマ突き合わせにして」）: 変えたコマがあれば「変えたコマだけ」、
                      // 0 なら全コマ（resolveDefaultTemplateDiffApplyScope）。旧「すべてのコマを突き合わせる」のラジオは v1.5.598〜601 だけ存在した。
                      <div className="student-menu-section" data-testid="template-save-scope">
                        <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }} data-testid="template-save-changed-desks">
                          {['テンプレの変更点:', ...buildTemplateDefinitionDiffLines(templateSaveConfirm.definitionDiff, {
                            studentName: (studentId) => { const row = students.find((student) => student.id === studentId); return row ? getStudentDisplayName(row) : '' },
                            teacherName: (teacherId) => { const row = teachers.find((teacher) => teacher.id === teacherId); return row ? getTeacherDisplayName(row) : '' },
                          })].join('\n')}
                        </div>
                      </div>
                    ) : null}
                  </details>
                ) : null}
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="primary-button" onClick={handleTemplateSaveConfirm} disabled={busyOverlayMessage !== null} data-testid="template-save-confirm-execute-button">
                    {templateSaveConfirm.diffSummary ? '保存を実行' : '上書き保存を実行'}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => setTemplateSaveConfirm(null)} data-testid="template-save-confirm-cancel-button">キャンセル</button>
                </div>
              </div>
            </div>
          ) : null}
          {pendingTeacherSeatMove ? (
            <div className="auto-assign-modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) cancelPendingTeacherMove() }}>
              <div className="auto-assign-modal" role="dialog" aria-modal="true" data-testid="teacher-seat-move-modal" style={{ minWidth: 280 }}>
                <div className="auto-assign-modal-title">講師の入れ替え方法を選択</div>
                <div className="student-menu-help-text" style={{ whiteSpace: 'pre-wrap' }}>
                  {'この机には生徒がいます。どちらで入れ替えますか？'}
                </div>
                <div className="student-menu-section" style={{ display: 'flex', flexDirection: 'row', gap: 8 }}>
                  <button type="button" className="primary-button" style={{ flex: 1 }} data-testid="teacher-seat-move-teacher-button" onClick={() => executePendingTeacherMove('teacher')}>講師だけ入れ替え（生徒は残す）</button>
                  <button type="button" className="primary-button" style={{ flex: 1 }} data-testid="teacher-seat-move-seat-button" onClick={() => executePendingTeacherMove('seat')}>生徒ごと席を入れ替え</button>
                </div>
                <div className="student-menu-section student-menu-actions">
                  <button type="button" className="secondary-button" data-testid="teacher-seat-move-cancel-button" onClick={cancelPendingTeacherMove}>キャンセル</button>
                </div>
              </div>
            </div>
          ) : null}
          {isTemplateMode && studentMenu && (studentMenu.mode === 'root' || studentMenu.mode === 'empty' || studentMenu.mode === 'edit' || studentMenu.mode === 'add') ? (
            <div
              ref={studentMenuPopoverRef}
              className="student-menu-popover"
              style={menuPosition}
              data-testid="student-action-menu"
            >
              <div className="student-menu-head">
                <strong>{studentMenu.mode === 'empty' || studentMenu.mode === 'add'
                  ? '空欄メニュー'
                  : templateMenuStudent?.student.name ?? ''}</strong>
                <button type="button" className="student-menu-close" onClick={() => { setStudentMenu(null); setTemplateEditDraft(null); setTemplateAddDraft(null) }}>x</button>
              </div>
              {studentMenu.mode === 'root' && templateMenuStudent ? (
                <div className="student-menu-section">
                  <button type="button" className="menu-link-button" onClick={handleTemplateStartMove} data-testid="menu-move-button">移動</button>
                  <button type="button" className="menu-link-button" onClick={handleTemplateOpenEdit} data-testid="menu-edit-button">編集</button>
                  <button type="button" className="menu-link-button" onClick={handleTemplateDeleteStudent} data-testid="menu-delete-button">削除</button>
                </div>
              ) : studentMenu.mode === 'empty' ? (
                // 同席不可(§11・D11): 閉じた席は「同席不可を解除」だけ(生徒追加は出さない)。ボタンはフラグ ON の教室だけ(D12)。
                templateEmptySeatNoCompanion.closed ? (
                  <div className="student-menu-section">
                    {noCompanionSeatEnabled ? (
                      <button type="button" className="menu-link-button" onClick={handleTemplateClearNoCompanion} data-testid="menu-clear-no-companion-button">同席不可を解除</button>
                    ) : null}
                  </div>
                ) : (
                  <div className="student-menu-section">
                    <button type="button" className="menu-link-button" onClick={handleTemplateOpenAdd} data-testid="menu-open-add-existing-student-button">既存生徒追加</button>
                    {noCompanionSeatEnabled && templateEmptySeatNoCompanion.canSet ? (
                      <button type="button" className="menu-link-button" onClick={handleTemplateSetNoCompanion} data-testid="menu-set-no-companion-button">同席不可</button>
                    ) : null}
                  </div>
                )
              ) : studentMenu.mode === 'edit' && templateEditDraft ? (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">編集</strong>
                    <button type="button" className="menu-link-button subtle" onClick={() => { setTemplateEditDraft(null); setStudentMenu({ ...studentMenu, mode: 'root' }) }} data-testid="menu-edit-back-button">戻る</button>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleTemplateConfirmEdit} data-testid="menu-edit-confirm-button">保存</button>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="template-edit-student-select">生徒</label>
                    <SearchableSelect
                      id="template-edit-student-select"
                      className="student-menu-select"
                      value={templateEditDraft.studentId}
                      onChange={(nextStudentId) => setTemplateEditDraft((d) => d ? { ...d, studentId: nextStudentId } : d)}
                      testId="template-edit-student-select"
                      options={[
                        { value: '', label: '生徒なし', pinned: true },
                        ...templateAddableStudents.map((s) => ({ value: s.id, label: s.displayName })),
                      ]}
                    />
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="template-edit-subject-select">科目</label>
                    <select
                      id="template-edit-subject-select"
                      className="student-menu-select"
                      value={templateEditDraft.subject}
                      onChange={(e) => setTemplateEditDraft((d) => d ? { ...d, subject: e.target.value as SubjectLabel } : d)}
                      data-testid="template-edit-subject-select"
                    >
                      {templateEditableSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="student-menu-section">
                    <span className="student-menu-label">授業時間</span>
                    <div className="student-menu-type-grid student-menu-type-grid-time">
                      {[
                        { value: '', label: '90分' },
                        { value: '60', label: '60分' },
                        { value: '45', label: '45分' },
                      ].map((option) => (
                        <button
                          key={option.label}
                          type="button"
                          className={`student-type-button compact${normalizeRegularLessonNote(templateEditDraft.note) === option.value ? ' active' : ''}`}
                          onClick={() => setTemplateEditDraft((d) => d ? { ...d, note: option.value } : d)}
                          data-testid={`template-edit-lesson-minutes-${option.value || '90'}`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : studentMenu.mode === 'add' && templateAddDraft ? (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">追加</strong>
                    <button type="button" className="menu-link-button subtle" onClick={() => { setTemplateAddDraft(null); setStudentMenu({ ...studentMenu, mode: 'empty' }) }} data-testid="menu-add-back-button">戻る</button>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleTemplateConfirmAdd} data-testid="menu-add-existing-student-confirm-button">追加</button>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="template-add-student-select">生徒</label>
                    <SearchableSelect
                      id="template-add-student-select"
                      className="student-menu-select"
                      value={templateAddDraft.studentId}
                      onChange={(nextStudentId) => setTemplateAddDraft((d) => d ? { ...d, studentId: nextStudentId } : d)}
                      testId="template-add-student-select"
                      options={templateAddableStudents.map((s) => ({ value: s.id, label: s.displayName }))}
                    />
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="template-add-subject-select">科目</label>
                    <select
                      id="template-add-subject-select"
                      className="student-menu-select"
                      value={templateAddDraft.subject}
                      onChange={(e) => setTemplateAddDraft((d) => d ? { ...d, subject: e.target.value as SubjectLabel } : d)}
                      data-testid="template-add-subject-select"
                    >
                      {templateEditableSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="student-menu-section">
                    <span className="student-menu-label">授業時間</span>
                    <div className="student-menu-type-grid student-menu-type-grid-time">
                      {[
                        { value: '', label: '90分' },
                        { value: '60', label: '60分' },
                        { value: '45', label: '45分' },
                      ].map((option) => (
                        <button
                          key={option.label}
                          type="button"
                          className={`student-type-button compact${normalizeRegularLessonNote(templateAddDraft.note) === option.value ? ' active' : ''}`}
                          onClick={() => setTemplateAddDraft((d) => d ? { ...d, note: option.value } : d)}
                          data-testid={`template-add-lesson-minutes-${option.value || '90'}`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
          {!isTemplateMode && studentMenu && (studentMenu.mode === 'memo' || studentMenu.mode === 'empty' || studentMenu.mode === 'add' || studentMenu.mode === 'trial' || menuStudent) ? (
            <div
              ref={studentMenuPopoverRef}
              className={`student-menu-popover${studentMenu.mode === 'memo' ? ' student-menu-popover-memo' : ''}`}
              style={menuPosition}
              data-testid="student-action-menu"
            >
              <div className="student-menu-head">
                <strong>{studentMenu?.mode === 'memo'
                  ? 'メモ'
                  : studentMenu?.mode === 'empty'
                    ? '空欄メニュー'
                    : studentMenu?.mode === 'add'
                      ? '生徒追加'
                      : studentMenu?.mode === 'trial'
                        ? '体験授業'
                        : resolveBoardStudentDisplayName(menuStudent?.student.name ?? '')}</strong>
                <button type="button" className="student-menu-close" onClick={() => setStudentMenu(null)}>x</button>
              </div>
              {studentMenu?.mode === 'memo' ? null : studentMenu?.mode === 'empty' || studentMenu?.mode === 'add' || studentMenu?.mode === 'trial' ? (
                <div className="student-menu-meta">
                  {`${emptyMenuContext?.cell.dateLabel ?? ''} ${emptyMenuContext?.cell.slotLabel ?? ''} / ${studentMenu.deskIndex + 1}机目`}
                </div>
              ) : (
                <div className="student-menu-meta">
                  {`${resolveBoardStudentGradeLabel(menuStudent?.student.name ?? '', menuStudent?.student.grade ?? '', menuStudent?.cell.dateKey ?? displayWeekDate)} ${menuStudent ? resolveDisplayedBoardSubject(menuStudent.student, menuStudent.cell.dateKey) : ''}`}
                </div>
              )}
              {studentMenu?.mode === 'root' && menuStudentOnTemplatePendingDesk ? (
                // spec-template-behavior Q26-2・Q27（第 1 段 (B)・フラグ ON の教室だけ）: 保留（2 行）の机の上段は
                // 休み・振無休・移動・削除だけ（出席は付けない）。操作の後に上段が空けば commitWeeks が 1 行へ戻す（Q28）。
                <div className="student-menu-section" data-testid="template-pending-upper-menu">
                  <div className="student-menu-help-text">保留（2 行・緑）の席の上段（テンプレ授業）です。出席は保留を片づけてから付けてください。</div>
                  <div className="student-menu-button-row">
                    <button type="button" className="menu-link-button" onClick={handleMarkStudentAbsent} data-testid="menu-absence-button">休み</button>
                    <button type="button" className="menu-link-button" onClick={handleMarkStudentAbsentNoMakeup} data-testid="menu-absence-no-makeup-button">振無休</button>
                  </div>
                  <button type="button" className="menu-link-button" onClick={handleStartMove} data-testid="menu-move-button">移動</button>
                  <button type="button" className="menu-link-button" onClick={handleDeleteStudent} data-testid="menu-delete-button">削除</button>
                  <button type="button" className="menu-link-button subtle" onClick={() => openTemplatePendingDeskMenu(studentMenu.cellId, studentMenu.deskIndex, studentMenu.x, studentMenu.y, menuStudentPendingLowerSeat ?? undefined, { row: 'upper', seatIndex: studentMenu.studentIndex })} data-testid="template-pending-open-desk-menu-button">保留を片づける</button>
                </div>
              ) : studentMenu?.mode === 'root' ? (
                <div className="student-menu-section">
                  {menuStudent?.student.lessonType === 'trial' ? (
                    <>
                      <button type="button" className="menu-link-button" onClick={handleMarkStudentAttended} data-testid="menu-attendance-button">出席</button>
                      <button type="button" className="menu-link-button" onClick={handleDeleteStudent} data-testid="menu-delete-button">削除</button>
                    </>
                  ) : (
                    <>
                  <div className="student-menu-button-row student-menu-button-row-three-up">
                    <button type="button" className="menu-link-button" onClick={handleMarkStudentAttended} data-testid="menu-attendance-button">出席</button>
                    <button type="button" className="menu-link-button" onClick={handleMarkStudentAbsent} data-testid="menu-absence-button">休み</button>
                    <button type="button" className="menu-link-button" onClick={handleMarkStudentAbsentNoMakeup} data-testid="menu-absence-no-makeup-button">振無休</button>
                  </div>
                  <button type="button" className="menu-link-button" onClick={handleOpenStudentEdit} data-testid="menu-edit-button">編集</button>
                  <button type="button" className="menu-link-button" onClick={handleStartMove} data-testid="menu-move-button">移動</button>
                  {menuStudent?.student.lessonType === 'special' && menuStudent.student.specialStockSource !== 'session' ? (
                    <div className="student-menu-help-text" data-testid="menu-stock-disabled-note">手動追加した講習は未消化講習へ戻せません。不要な場合は削除してください。</div>
                  ) : menuStudent?.student.manualAdded && (menuStudent.student.lessonType === 'regular' || menuStudent.student.lessonType === 'makeup') ? (
                    <div className="student-menu-help-text" data-testid="menu-stock-disabled-note">手動追加した通常/振替は未消化振替へ戻せません。不要な場合は削除してください。</div>
                  ) : (
                    <>
                      <button type="button" className="menu-link-button" onClick={handleStoreStudent} data-testid="menu-stock-button">{menuStudent ? getStudentStockMenuLabel(menuStudent.student) : 'ストックへ戻す'}</button>
                    </>
                  )}
                  <button type="button" className="menu-link-button" onClick={handleDeleteStudent} data-testid="menu-delete-button">削除</button>
                    </>
                  )}
                </div>
              ) : studentMenu?.mode === 'empty' ? (
                <div className="student-menu-section">
                  {emptyMenuVariant === 'attended' ? (
                    <button type="button" className="menu-link-button" onClick={handleClearStudentStatus} data-testid="menu-clear-attendance-button">出席解除</button>
                  ) : emptyMenuVariant === 'absent' ? (
                    <>
                      <div className="student-menu-button-row student-menu-button-row-three-up">
                        <button type="button" className="menu-link-button" onClick={handleOpenAddExistingStudent} data-testid="menu-open-add-existing-student-button">生徒追加</button>
                        <button type="button" className="menu-link-button" onClick={handleOpenTrialStudent} data-testid="menu-open-trial-button">体験授業</button>
                        <button type="button" className="menu-link-button" onClick={() => setStudentMenu((current) => (current ? { ...current, mode: 'memo' } : current))} data-testid="menu-open-memo-button">メモ</button>
                        <button type="button" className="menu-link-button" onClick={handleClearStudentStatus} data-testid="menu-clear-absence-button">休み解除</button>
                      </div>
                    </>
                  ) : emptyMenuVariant === 'absent-no-makeup' ? (
                    <>
                      <div className="student-menu-button-row student-menu-button-row-three-up">
                        <button type="button" className="menu-link-button" onClick={handleOpenAddExistingStudent} data-testid="menu-open-add-existing-student-button">生徒追加</button>
                        <button type="button" className="menu-link-button" onClick={handleOpenTrialStudent} data-testid="menu-open-trial-button">体験授業</button>
                        <button type="button" className="menu-link-button" onClick={() => setStudentMenu((current) => (current ? { ...current, mode: 'memo' } : current))} data-testid="menu-open-memo-button">メモ</button>
                        <button type="button" className="menu-link-button" onClick={handleClearStudentStatus} data-testid="menu-clear-absence-no-makeup-button">振無休解除</button>
                      </div>
                    </>
                  ) : emptyMenuVariant === 'holiday-clear-only' ? (
                    // 休日中のセルの休日記録(表示専用)。休日セルへは配置もメモも不可なので、
                    // 解除ボタンだけを出す(解除＝記録を消すだけ。台帳は触らない)。
                    // 休日解除後(営業日)の holiday は下の display-record(moved と同じメニュー)へ行く(2026-09-16)。
                    <div className="student-menu-button-row">
                      <button type="button" className="menu-link-button" onClick={handleClearStudentStatus} data-testid={resolveDisplayRecordClearButton(emptyMenuContext?.statusEntry?.status, transferSourceRestDisplayEnabled).testId}>{resolveDisplayRecordClearButton(emptyMenuContext?.statusEntry?.status, transferSourceRestDisplayEnabled).label}</button>
                    </div>
                  ) : emptyMenuVariant === 'display-record' ? (
                    <>
                      <div className="student-menu-button-row student-menu-button-row-three-up">
                        <button type="button" className="menu-link-button" onClick={handleOpenAddExistingStudent} data-testid="menu-open-add-existing-student-button">生徒追加</button>
                        <button type="button" className="menu-link-button" onClick={handleOpenTrialStudent} data-testid="menu-open-trial-button">体験授業</button>
                        <button type="button" className="menu-link-button" onClick={() => setStudentMenu((current) => (current ? { ...current, mode: 'memo' } : current))} data-testid="menu-open-memo-button">メモ</button>
                        <button type="button" className="menu-link-button" onClick={handleClearStudentStatus} data-testid={displayRecordClearButton.testId}>{displayRecordClearButton.label}</button>
                      </div>
                    </>
                  ) : (
                    <div className="student-menu-button-row">
                      <button type="button" className="menu-link-button" onClick={handleOpenAddExistingStudent} data-testid="menu-open-add-existing-student-button">生徒追加</button>
                      <button type="button" className="menu-link-button" onClick={handleOpenTrialStudent} data-testid="menu-open-trial-button">体験授業</button>
                      <button type="button" className="menu-link-button" onClick={() => setStudentMenu((current) => (current ? { ...current, mode: 'memo' } : current))} data-testid="menu-open-memo-button">メモ</button>
                    </div>
                  )}
                </div>
              ) : studentMenu?.mode === 'add' ? (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">追加</strong>
                    <button type="button" className="menu-link-button subtle" onClick={handleCloseEdit} data-testid="menu-add-back-button">戻る</button>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleSaveAddedStudent} data-testid="menu-add-existing-student-confirm-button">追加</button>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="menu-add-student-select">生徒</label>
                    {/* 虫眼鏡で絞り込み(オーナー要望 2026-10-16)。絞り込みで選び直したときも下の onChange を通るので、科目の補正は従来どおり。 */}
                    <SearchableSelect
                      id="menu-add-student-select"
                      className="student-menu-select"
                      value={addExistingStudentDraft?.studentId ?? ''}
                      onChange={(nextStudentId) => setAddExistingStudentDraft((current) => {
                        const nextStudent = addableStudents.find((entry) => entry.id === nextStudentId)?.student ?? null
                        const nextSubjects = getSelectableSubjectsForStudent(nextStudent, emptyMenuContext?.cell.dateKey ?? displayWeekDate)
                        return current
                          ? {
                              ...current,
                              studentId: nextStudentId,
                              subject: nextSubjects.includes(current.subject) ? current.subject : nextSubjects[0],
                            }
                          : current
                      })}
                      testId="menu-add-student-select"
                      options={addableStudents.map((entry) => ({ value: entry.id, label: entry.displayName, searchText: entry.student.name }))}
                    />
                  </div>
                  <div className="student-menu-section">
                    <span className="student-menu-label">授業区分</span>
                    <div className="student-menu-type-grid student-menu-type-grid-lesson">
                      {editableLessonTypes.map((type) => (
                        <button
                          key={type}
                          type="button"
                          className={`student-type-button${addExistingStudentDraft?.lessonType === type ? ' active' : ''}`}
                          onClick={() => setAddExistingStudentDraft((current) => (current
                            ? {
                                ...current,
                                lessonType: type,
                                specialSessionId: type === 'special'
                                  ? (current.specialSessionId || addableSpecialSessions[0]?.id || '')
                                  : current.specialSessionId,
                              }
                            : current))}
                          data-testid={`menu-add-lesson-type-${type}`}
                        >
                          {lessonTypeLabels[type]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="menu-add-subject-select">科目</label>
                    <select
                      id="menu-add-subject-select"
                      className="student-menu-select"
                      value={addExistingStudentDraft?.subject ?? addableSubjects[0]}
                      onChange={(event) => setAddExistingStudentDraft((current) => (current ? { ...current, subject: event.target.value as SubjectLabel } : current))}
                      data-testid="menu-add-subject-select"
                    >
                      {addableSubjects.map((subject) => (
                        <option key={subject} value={subject}>{subject}</option>
                      ))}
                    </select>
                  </div>
                  {addExistingStudentDraft?.lessonType === 'special' ? (
                    <div className="student-menu-section">
                      <label className="student-menu-label" htmlFor="menu-add-special-session-select">特別講習</label>
                      <select
                        id="menu-add-special-session-select"
                        className="student-menu-select"
                        value={addExistingStudentDraft.specialSessionId}
                        onChange={(event) => setAddExistingStudentDraft((current) => (current ? { ...current, specialSessionId: event.target.value } : current))}
                        data-testid="menu-add-special-session-select"
                      >
                        {addableSpecialSessions.length === 0 ? <option value="">選択可能な講習なし</option> : null}
                        {addableSpecialSessions.map((session) => (
                          <option key={session.id} value={session.id}>{session.label}</option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {addExistingStudentDraft && LESSON_TYPES_WITH_MINUTES.includes(addExistingStudentDraft.lessonType) ? (
                    <div className="student-menu-section">
                      <span className="student-menu-label">授業時間</span>
                      <div className="student-menu-type-grid student-menu-type-grid-time">
                        {[
                          { value: '', label: '90分' },
                          { value: '60', label: '60分' },
                          { value: '45', label: '45分' },
                        ].map((option) => (
                          <button
                            key={option.label}
                            type="button"
                            className={`student-type-button compact${normalizeRegularLessonNote(addExistingStudentDraft.noteSuffix) === option.value ? ' active' : ''}`}
                            onClick={() => setAddExistingStudentDraft((current) => (current ? { ...current, noteSuffix: option.value } : current))}
                            data-testid={`menu-add-lesson-minutes-${option.value || '90'}`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : studentMenu?.mode === 'trial' ? (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">体験授業</strong>
                    <button type="button" className="menu-link-button subtle" onClick={handleCloseEdit} data-testid="menu-trial-back-button">戻る</button>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleSaveTrialStudent} data-testid="menu-trial-confirm-button">追加</button>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="menu-trial-name-input">名前</label>
                    <input
                      id="menu-trial-name-input"
                      className="student-menu-input"
                      value={trialStudentDraft?.name ?? ''}
                      onChange={(event) => setTrialStudentDraft((current) => current ? { ...current, name: event.target.value } : current)}
                      data-testid="menu-trial-name-input"
                      autoFocus
                    />
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="menu-trial-grade-select">学年</label>
                    <select
                      id="menu-trial-grade-select"
                      className="student-menu-select"
                      value={trialStudentDraft?.grade ?? '中1'}
                      onChange={(event) => setTrialStudentDraft((current) => current ? { ...current, grade: event.target.value as GradeLabel } : current)}
                      data-testid="menu-trial-grade-select"
                    >
                      {(['小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高1', '高2', '高3'] as GradeLabel[]).map((grade) => (
                        <option key={grade} value={grade}>{grade}</option>
                      ))}
                    </select>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="menu-trial-subject-select">科目</label>
                    <select
                      id="menu-trial-subject-select"
                      className="student-menu-select"
                      value={trialStudentDraft?.subject ?? '英'}
                      onChange={(event) => setTrialStudentDraft((current) => current ? { ...current, subject: event.target.value as SubjectLabel } : current)}
                      data-testid="menu-trial-subject-select"
                    >
                      {(['英', '数', '算', '算国', '国', '理', '生', '物', '化', '社', '理社'] as SubjectLabel[]).map((subject) => (
                        <option key={subject} value={subject}>{subject}</option>
                      ))}
                    </select>
                  </div>
                </>
              ) : studentMenu?.mode === 'memo' ? (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">メモ</strong>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleSaveMemo} data-testid="menu-memo-save-button">保存</button>
                  </div>
                  <div className="student-menu-section">
                    <textarea
                      id="student-memo-input"
                      className="student-menu-input student-menu-textarea"
                      value={memoDraft}
                      onChange={(event) => setMemoDraft(event.target.value)}
                      data-testid="menu-memo-textarea"
                    />
                    <div className="student-menu-hint">2行まで表示します。空で保存するとメモを削除</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="student-menu-section student-menu-inline-head">
                    <strong className="student-menu-section-title">編集</strong>
                    <button type="button" className="menu-link-button subtle" onClick={handleCloseEdit} data-testid="menu-edit-back-button">戻る</button>
                  </div>
                  <div className="student-menu-section student-menu-actions">
                    <button type="button" className="primary-button" onClick={handleConfirmEdit} data-testid="menu-edit-confirm-button">決定</button>
                  </div>
                  <div className="student-menu-section">
                    <span className="student-menu-label">授業区分</span>
                    <div className="student-menu-type-grid student-menu-type-grid-lesson">
                      {editableLessonTypes.map((type) => (
                        <button
                          key={type}
                          type="button"
                          className={`student-type-button${editStudentDraft?.lessonType === type ? ' active' : ''}`}
                          onClick={() => setEditStudentDraft((current) => (current ? { ...current, lessonType: type } : current))}
                          data-testid={`menu-lesson-type-${type}`}
                        >
                          {lessonTypeLabels[type]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="student-menu-section">
                    <span className="student-menu-label">講師区分</span>
                    <div className="student-menu-type-grid student-menu-type-grid-teacher">
                      {editableTeacherTypes.map((teacherType) => (
                        <button
                          key={teacherType}
                          type="button"
                          className={`student-type-button compact${editStudentDraft?.teacherType === teacherType ? ' active' : ''}`}
                          onClick={() => setEditStudentDraft((current) => (current ? { ...current, teacherType } : current))}
                          data-testid={`menu-teacher-type-${teacherType}`}
                        >
                          {teacherTypeLabels[teacherType]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="student-menu-section">
                    <label className="student-menu-label" htmlFor="student-subject-select">科目</label>
                    <select
                      id="student-subject-select"
                      className="student-menu-select"
                      value={editStudentDraft?.subject ?? editSubjectOptions[0] ?? editableSubjects[0]}
                      onChange={(event) => setEditStudentDraft((current) => (current ? { ...current, subject: event.target.value as SubjectLabel } : current))}
                      data-testid="menu-subject-select"
                    >
                      {editSubjectOptions.map((subject) => (
                        <option key={subject} value={subject}>{subject}</option>
                      ))}
                    </select>
                  </div>
                  {editStudentDraft && LESSON_TYPES_WITH_MINUTES.includes(editStudentDraft.lessonType) && editStudentDraft.lessonType !== 'special' ? (
                    <div className="student-menu-section">
                      <span className="student-menu-label">授業時間</span>
                      <div className="student-menu-type-grid student-menu-type-grid-time">
                        {[
                          { value: '', label: '90分' },
                          { value: '60', label: '60分' },
                          { value: '45', label: '45分' },
                        ].map((option) => (
                          <button
                            key={option.label}
                            type="button"
                            className={`student-type-button compact${normalizeRegularLessonNote(editStudentDraft.noteSuffix) === option.value ? ' active' : ''}`}
                            onClick={() => setEditStudentDraft((current) => (current ? { ...current, noteSuffix: option.value } : current))}
                            data-testid={`menu-lesson-minutes-${option.value || '90'}`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  )
}

// 性能最適化(挙動不変): isApplicable は isAutoAssignRuleApplicable と同値のメモ化版を注入するための引数。
// spec-auto-assign-rules §C/§H: 同日コマ数上限は maxOne→maxTwo→maxThree の解決順で最初に対象該当した1ルールだけ採る。
function resolveApplicableLessonLimitRule(ruleMap: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  return lectureConstraintGroupDefinitions[1].ruleKeys
    .map((ruleKey) => ruleMap.get(ruleKey))
    .find((rule) => isApplicable(rule, studentId, studentGrade)) ?? null
}

function resolveApplicableLessonLimit(ruleMap: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  const lessonLimitRule = resolveApplicableLessonLimitRule(ruleMap, studentId, studentGrade, isApplicable)

  if (lessonLimitRule?.key === 'maxOneLesson') return 1
  if (lessonLimitRule?.key === 'maxTwoLessons') return 2
  if (lessonLimitRule?.key === 'maxThreeLessons') return 3
  return null
}
