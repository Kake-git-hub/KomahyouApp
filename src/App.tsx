import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { BasicDataScreen, buildWorkbook as buildBasicDataWorkbook, createNextManagedId, createTemplateBundle as createBasicDataTemplateBundle, initialGroupLessons, initialManagers, mergeImportedBundle, parseImportedBundle, type GroupLessonRow } from './components/basic-data/BasicDataScreen'
import { validateImportedBasicDataBundle } from './components/basic-data/basicDataImportValidation'
import type { StudentDeletionStockSummary } from './components/basic-data/deleteGuard'
import { AutoAssignRuleScreen, buildAutoAssignWorkbook, parseAutoAssignWorkbook } from './components/auto-assign-rules/AutoAssignRuleScreen'
import { autoAssignRuleDefinitions, backfillMissingAutoAssignRules, initialAutoAssignRules } from './components/auto-assign-rules/autoAssignRuleModel'
import { initialPairConstraints } from './types/pairConstraint'
import { deriveManagedDisplayName, getReferenceDateKey, getStudentDisplayName, getTeacherDisplayName, initialStudents, initialTeachers, isActiveOnDate, isExternalStudentRow, resolveCurrentStudentGradeLabel, type ManagerRow, type StudentRow, type StudentWithdrawRemovedLesson, type TeacherRow } from './components/basic-data/basicDataModel'
import { createInitialRegularLessons, packSortRegularLessonRows, type RegularLessonRow } from './components/basic-data/regularLessonModel'
import { buildSpecialSessionWorkbook, buildTemplateSpecialSessions, parseSpecialSessionWorkbook, SpecialSessionScreen } from './components/special-data/SpecialSessionScreen'
import { resolveStudentLecturePeriod } from './components/special-data/lectureGradePeriods'
import { buildStudentPeriodSignatureMap, confirmLecturePeriodExtension, isStudentEnrolledForLecturePeriod, selectStudentPeriodChangedSessionIds } from './components/special-data/lecturePeriodChange'
import { appendReopenedSlots, buildSchedulePublishedMap, groupClassSubmissionSubjects, initialSpecialSessions, isTeacherOnlySpecialSession, removedDefaultSpecialSessionIds, resolveSubmissionSchedulePublished, selectSchedulePublishChangedSessionIds, resolveSavedGroupClassParticipation, type ReopenSlotTarget, type SpecialSessionRow } from './components/special-data/specialSessionModel'
import { buildSubmissionOccupiedSlotMaps } from './utils/submissionOccupiedSlots'
import { ScheduleBoardScreen, buildScheduleCellsForRange, closeOpenSchedulePopupWindows, consumeStudentScheduleRequestQueue, enqueueStudentScheduleRequest, createPackedInitialBoardState, ensureWeeksCoverDateRange, normalizeScheduleRange, readStoredScheduleRange, type ScheduleRangePreference } from './components/schedule-board/ScheduleBoardScreen'
import { parseScheduleViewMoveMessage, type ScheduleViewMoveSeat, type ScheduleViewMoveSource } from './components/schedule-view/scheduleViewMove'
import { buildMakeupStockEntries, createBoardStudentStockIdResolver, toOutstandingMakeupOriginEntries } from './components/schedule-board/makeupStock'
// C1: 初回読み込みを軽くするため、起動直後に出ない画面は遅延読み込みにする(コンポーネントのみ・補助関数は持たない)。
// 配布画面(BoardShareScreen)はそれ自体が重いチャンク。開発者画面/請求/バックアップ復元も初期経路外。
const BackupRestoreScreen = lazy(() => import('./components/backup-restore/BackupRestoreScreen').then((m) => ({ default: m.BackupRestoreScreen })))
const BoardShareScreen = lazy(() => import('./components/board-share/BoardShareScreen').then((m) => ({ default: m.BoardShareScreen })))
const DeveloperAdminScreen = lazy(() => import('./components/developer-admin/DeveloperAdminScreen').then((m) => ({ default: m.DeveloperAdminScreen })))
const BillingAutomationScreen = lazy(() => import('./components/billing/BillingAutomationScreen').then((m) => ({ default: m.BillingAutomationScreen })))
import { buildRegularLessonsFromTemplate, hasRegularLessonTemplateAssignments } from './components/regular-template/regularLessonTemplate'
import { importedMasterData } from './data/importedMasterData.generated'
import { listVerificationChecklistResultsViaFunction, deleteFirebaseWorkspaceClassroom, deleteFirebaseWorkspaceClassroomDirect, downloadClassroomFromFirebaseServerAutoBackup, downloadFirebaseServerAutoBackupJson, listDevelopmentClassroomBackupSources, listFirebaseServerAutoBackupSummaries, listRecentFirebaseServerAutoBackupSummaries, provisionFirebaseWorkspaceClassroom, provisionFirebaseWorkspaceClassroomWithExistingUid, reassignFirebaseWorkspaceClassroomManagerWithExistingUid, saveClassroomSnapshotViaFunction, submitDeveloperReportViaFunction, triggerFirebaseServerAutoBackup, updateFirebaseWorkspaceClassroom, type DevelopmentClassroomBackupSources, type ServerAutoBackupSummary } from './integrations/firebase/adminFunctions'
import { buildManagerSelfRestoreConfirmation, isRestoreSourceForClassroom, listManagerSelfRestoreCandidates, replaceClassroomData, resolveManagerSelfRestoreCutoffIso, resolveManagerSelfRestoreGuard, type ManagerSelfRestoreConfirmation, type ManagerSelfRestoreSummary } from './components/backup-restore/managerSelfRestore'
import { canApplyUndoSnapshotToClassroom } from './utils/classroomScopedUndo'
import { createFirebaseAuthUser, getFirebaseCurrentUser, reauthenticateFirebaseUser, sendFirebasePasswordResetEmail, signInToFirebaseWithPassword, signOutFromFirebase, subscribeToFirebaseAuthChanges } from './integrations/firebase/client'
import { getFirebaseBackendConfig, isFirebaseAdminFunctionsEnabled, isFirebaseBackendEnabled } from './integrations/firebase/config'
import { clearClassroomSnapshotPartsLedger } from './integrations/firebase/classroomSnapshotPartsLedger'
import { buildSnapshotPartsLoadFailedClassroomsNotice } from './integrations/firebase/snapshotPartsClientRead'
import { loadFirebaseWorkspaceSnapshot } from './integrations/firebase/workspaceStore'
import { resolveWorkspaceBackupImportTarget } from './utils/workspaceBackupImport'
import { installUiPatrolHook, pickUiPatrolClassroom, shouldInstallUiPatrolHook } from './utils/uiPatrolHook'
import { ensureSubmissionTokens, writeSubmissionDocs, markLectureSubmissionDocAsSubmitted, guardAndResetLectureSubmissionDoc, createRecentlyResetGuard, updateSubmissionOccupiedSlots, updateSubmissionGroupClassEligibility, updateSubmissionReopenedSlots, markLectureSubmissionsNotified, subscribeLectureSubmissions, type SubmissionChangeEntry } from './integrations/firebase/lectureSubmission'
import type { SlotCell } from './components/schedule-board/types'
import { getWeekStart, shiftDate } from './components/schedule-board/mockData'
import { clearDeveloperCloudBackupHandle, clearPendingRemoteWorkspaceSnapshotMarker, loadAppSnapshot, loadDeveloperCloudBackupHandle, loadWorkspaceSnapshot, parseAppSnapshot, parseWorkspaceSnapshot, saveDailyWorkspaceAutoBackup, saveDeveloperCloudBackupHandle, saveWorkspaceSnapshot, serializeAppSnapshot, serializeWorkspaceSnapshot, writeWorkspaceToLocalStorageSync, type PendingRemoteWorkspaceSnapshotMarker } from './data/appSnapshotRepository'
import type { AppScreen, AppSnapshot, AppSnapshotPayload, ClassroomScreen, ClassroomSettings as SharedClassroomSettings, PersistedBoardState, WorkspaceClassroom, WorkspaceSnapshot, WorkspaceUser } from './types/appState'
import { formatWeeklyScheduleTitle, resolveSubmissionTokenTargetSessions, syncStudentScheduleHtml, syncTeacherScheduleHtml } from './utils/scheduleHtml'
import { compactBoardSharePayload, publishBoardShare, selectBoardShareCells, selectBoardShareLinkResolutionCells } from './integrations/firebase/boardShare'
import { getSelectableStudentSubjectsForGrade } from './utils/studentGradeSubject'
import { useClassroomTabLock } from './utils/useClassroomTabLock'
import { useAppVersionMonitor } from './utils/useAppVersionMonitor'
import { isDevelopmentClassroom, isSubmissionTokenOwnedByClassroom, resolveVerificationChecklistAudience, stripForeignSubmissionTokensFromInputs, stripParentPortalTokensFromStudents, stripSubmissionTokensFromInputs } from './utils/developmentClassroom'
import { isFeatureEnabledForClassroom } from './utils/featureRollout'
import { appDocumentTitle, appName, roleLabel } from '@company/profile'
import { reflectParentOwnedSubmissionFields } from './utils/submissionReflection'
import { bumpMemCounter } from './utils/memoryDiagnostics'
import { readBackupFileText } from './utils/backupFileText'
import { SERVER_AUTO_BACKUP_ESTIMATED_RETAINED_COUNT } from './utils/backupRetentionEstimate'
import { clearOperationEvents, restoreOperationEvents, setOperationLogClassroomId, takeOperationEvents } from './utils/operationLog'
import { clearOperationTraceMemory, collectOperationTraceSinceLastSave, markOperationTraceSaved, peekOperationTrace, recordOperationTrace, setOperationTraceClassroomId } from './utils/operationTrace'
import { buildUnsentCloudSaveOpenPrompt, buildUnsentCloudSaveRecord, buildUnsentCloudSaveReportBody, clearUnsentCloudSaveIfSameSession, deleteUnsentCloudSave, deleteUnsentCloudSaveIfUnchanged, isUnsentCloudSaveExpired, readUnsentCloudSave, resolveSaveFailureDialog, shouldPromptUnsentCloudSaveOnOpen, writeUnsentCloudSave, type UnsentCloudSaveRecord } from './utils/unsentCloudSave'
import { handleCapturedClientError, installClientErrorCapture, setClientErrorAutoReporter } from './utils/clientErrorCapture'
import { canCaptureBrowserTab, captureBrowserTabFromView, captureScreenToDataUrl } from './components/developer-report/screenCapture'
import { buildDeveloperReportRequestBody, formatDeveloperReportResultMessage, parseScheduleDeveloperReportMessage, SCHEDULE_DEVELOPER_REPORT_RESULT_MESSAGE_TYPE, validateDeveloperReportNote, type DeveloperReportAttachment, type DeveloperReportCategory, type DeveloperReportScheduleContext, type DeveloperReportSource, type DeveloperReportStudentLedger, type DeveloperReportSubmitResult } from './utils/developerReport'
import { DeveloperReportModal } from './components/developer-report/DeveloperReportModal'
import { useDeveloperReportWindow } from './components/developer-report/useDeveloperReportWindow'
import { VerificationChecklistPanel } from './components/developer-report/VerificationChecklistPanel'
import { VERIFICATION_CHECKLIST } from './utils/verificationChecklist'
import { ParentMessagesModal } from './components/parent-portal/ParentMessagesModal'
import { ParentContactHistoryModal } from './components/parent-portal/ParentContactHistoryModal'
import { markReportAnswersReadViaFunction, subscribeReportAnswers } from './integrations/firebase/reportAnswersStore'
import { countUnreadReportAnswers, selectReportAnswersForClassroom, sortReportAnswerEntries, type ReportAnswerEntry } from './utils/reportAnswers'
import { resolveSavedStudentIds } from './components/basic-data/parentPortalQr'
import { issueStudentPortalTokenViaFunction, markParentMessagesNotifiedViaFunction, revokeStudentPortalTokenViaFunction, subscribeParentMessageHistory, subscribeParentMessages } from './integrations/firebase/parentPortal'
import { addPendingParentAbsenceFinalize, buildParentContactHistory, buildParentMessageNotifications, mergeParentMessageEntries, chunkParentMessageIds, mergeParentMessageNotifications, selectParentMessagesForClassroom, selectUnnotifiedParentMessages, splitPendingParentAbsenceFinalize, type ParentAbsenceResolution, type ParentContactHistoryRow, type ParentMessageEntry, type ParentMessageNotification, type PendingParentAbsenceFinalize } from './utils/parentMessages'
import { consumeParentAbsenceRequest, hasParentAbsenceRecord, type ParentAbsenceRequest, type ParentAbsenceRequestResult } from './components/schedule-board/parentAbsenceTarget'
import { CHECKLIST_PREP_NOT_LOADED_MESSAGE, CHECKLIST_PREP_NOT_VERIFICATION_MESSAGE, CHECKLIST_PREP_TEMPLATE_PHASE_TIMEOUT_MS, CHECKLIST_PREP_TEMPLATE_STUDENT_COUNT, checklistPrepNeedsTemplate, consumeChecklistPrepRequest, resolveChecklistPrepAbortMessage, type ChecklistPrepRequest, type ChecklistPrepRequestProgress, type ChecklistPrepRequestResult, type ChecklistPrepResult } from './components/schedule-board/checklistPrep'
import { CHECKLIST_PREP_CLEANUP_NOT_VERIFICATION_MESSAGE, annotateChecklistPrepResultWithAddedStudents, ensureChecklistPrepStudents, resolveChecklistPrepStudentCount } from './components/schedule-board/checklistPrepTemplate'
import { applyGraduationWithdrawAutoFill, buildGraduationWithdrawAutoFillMessage } from './components/basic-data/graduationWithdraw'
import { appendStudentWithdrawSweepRemovedLessons, preserveWithdrawnStudentRowsOnImport } from './components/basic-data/withdrawGuard'
import { getJstTodayDateKey } from './utils/jstDate'
import { SAVE_PROGRESS_LABELS, SAVE_RESULT_MESSAGES, SNAPSHOT_TOO_LARGE_GUIDANCE_MESSAGE, SNAPSHOT_TOO_LARGE_STATUS_MESSAGE, formatCloudSaveNotFinishedMessage, formatSaveProgressClassroomLabel, formatSaveProgressStatus, isSnapshotTooLargeError, isTransientFirebaseSyncError, SNAPSHOT_TOO_LARGE_GUIDANCE_WITHOUT_BACKUP_MESSAGE } from './utils/saveProgressMessages'
import { buildStudentLessonLedger, clearStudentLessonLedgerSyncState, markStudentLessonLedgerSent, resolveStudentLessonLedgerFingerprint, shouldSendStudentLessonLedger, toJstDateKey } from './utils/studentLessonLedger'
import { trimBoardWeeksForMemory } from './components/schedule-board/boardWeekTrim'
import { collectTemplatePendingCellIds, templatePendingDesksForSignature } from './components/schedule-board/templatePendingDesks'
import { DATA_SIGNATURE_SEPARATOR, buildBoardSharePublishSignature, combineDataSignature, stringifySignaturePart } from './utils/dataSignatureDigest'
import { resolveRegisteredGroupClassSubjects } from './components/schedule-board/groupClass'
import './App.css'

export type ClassroomSettings = SharedClassroomSettings

const PENDING_WORKSPACE_SNAPSHOT_WRITE_INTERVAL_MS = 5000
// 確認リストの「準備する」(2026-11-06・案 C 第 1 段・spec-developer-report §E-2-4): コマ表が結果を返さないときの保険(週を移る分を見込んで保護者連絡の 8 秒より長め)。
const CHECKLIST_PREP_TIMEOUT_MS = 10000
const CHECKLIST_PREP_TIMEOUT_MESSAGE = 'コマ表で準備できませんでした。コマ表を開いてから、もう一度押してください。'
const CHECKLIST_PREP_CANCELLED_MESSAGE = '教室が切り替わったか、教室のデータが読み直されたため、準備を取りやめました。もう一度押してください。'
const CHECKLIST_PREP_SUPERSEDED_MESSAGE = '新しい準備を始めたため、前の準備は取りやめました。'

// 保存失敗時の作業指示(spec-save-restore.md §2)。自動リトライに頼らず、
// 自動ダウンロードしたバックアップを使って再ログイン後に復元する手順を明示する。
// 2 行（オーナー指示 2026-10-25「三行以上の長文を 1 行くらいに」）。何が起きたか＋すること、と復旧の道筋だけ。
const SAVE_FAILURE_GUIDANCE_MESSAGE = [
  '保存に失敗しました。接続を確認して、もう一度「保存」してください。',
  'バックアップをダウンロード済みです（直らないときは再ログイン →「バックアップを読み込む」）。',
].join('\n')
/** 上の案内からダウンロードの行を外したもの(自動保存の失敗ではダウンロードしないので・2026-10-27)。 */
const SAVE_FAILURE_GUIDANCE_WITHOUT_BACKUP_MESSAGE = SAVE_FAILURE_GUIDANCE_MESSAGE.split('\n')[0]

// C1: 遅延読み込み画面のロード中に出す軽量フォールバック。
function ScreenLoadingFallback() {
  return (
    <div className="workspace-auth-shell">
      <div className="workspace-auth-card">
        <h2>読み込み中</h2>
        <p>画面を準備しています。</p>
      </div>
    </div>
  )
}

// A1: サーバーが版数衝突(別端末が先に更新)を表す HttpsError メッセージに付ける安定マーカー。
// 開発者の読み込みで組み立てられず一覧から外した教室(INV-14・regression-reviewer M-2)を知らせる。室長は読み込み全体が失敗する(従来どおり)。
function notifyLoadFailedClassrooms(snapshot: { loadFailedClassrooms?: ReadonlyArray<{ name: string }> } | null | undefined) {
  const notice = buildSnapshotPartsLoadFailedClassroomsNotice(snapshot?.loadFailedClassrooms ?? [])
  if (notice) window.alert(notice)
}

// functions/src/optimisticVersion.ts の STALE_SNAPSHOT_ERROR_MARKER と一致させること。
const STALE_SNAPSHOT_ERROR_MARKER = 'STALE_SNAPSHOT'

function isStaleSnapshotConflictError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return message.includes(STALE_SNAPSHOT_ERROR_MARKER)
}

// 2 行（オーナー指示 2026-10-25）。保存を止めたこと・書き出し済み・再読み込み、と同時に開かない注意だけ。
const STALE_SNAPSHOT_GUIDANCE_MESSAGE = [
  '別の端末・タブでこの教室が更新されたため、保存を止めました（このタブの内容はダウンロード済み）。',
  '画面を再読み込みしてください。同じ教室を 2 か所で開かないでください。',
].join('\n')

function createRemoteSaveId(savedAt: string, classroomId: string) {
  const uniqueId = window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `${savedAt}_${classroomId}_${uniqueId}`.replace(/[^A-Za-z0-9_-]+/g, '-')
}

function useLatestState<T>(initialValue: T | (() => T)) {
  const [state, setState] = useState<T>(() => (typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue))
  const ref = useRef(state)
  // 最新 state を ref に同期する定番パターン(コールバックから最新値を読むため)。意図的。
  // eslint-disable-next-line react-hooks/refs
  ref.current = state

  const setLatestState = useCallback((nextValue: SetStateAction<T>) => {
    const resolvedValue = typeof nextValue === 'function'
      ? (nextValue as (currentValue: T) => T)(ref.current)
      : nextValue
    ref.current = resolvedValue
    setState(resolvedValue)
  }, [])

  return [state, setLatestState, ref] as const
}

export type TeacherAutoAssignItem = {
  sessionId: string
  teacherId: string
  mode: 'assign' | 'unassign'
}

export type TeacherAutoAssignRequest = {
  requestId: number
  // 1リクエストで複数講師ぶんを運ぶ。QR提出の一括取り込みで反映した講師全員を1リクエストにまとめ、
  // 受け手(ScheduleBoardScreen)が全件を盤面へ畳み込む。
  items: TeacherAutoAssignItem[]
  // QR 提出の購読が作った頼みの印(2026-11-09・自動処理の操作痕跡)。盤面は机を変えたら「自動: QR 提出の反映」を痕跡に残す。
  // 室長が日程表で押した「登録」「登録解除」の頼みには付けない(手の操作)。盤面の結果には効かない。
  source?: 'qr-submission'
}

// QR提出の一括取り込みで反映した講師全員ぶんの自動配置アイテムを作る。
// ⚠️ 回帰防止(2026-06-30): 以前は newlyAppliedEntries を for ループで1人ずつ
// setTeacherAutoAssignRequest していたが、リクエストは単一の useState のため、同一 Firestore
// スナップショットで複数講師の提出が届く(室長が起動/リロードした初回スナップショット等)と
// 最後の1人ぶんしか盤面配置されず、残りの講師が「出席不可を提出したのに出席可能コマに名前が
// 追加されない」不具合になっていた。全員を1リクエストの items にまとめて取りこぼしを無くす。
export function buildTeacherAutoAssignItems(
  entries: Array<{ personType: 'student' | 'teacher'; sessionId: string; personId: string }>,
): TeacherAutoAssignItem[] {
  return entries
    .filter((entry) => entry.personType === 'teacher')
    .map((entry) => ({ sessionId: entry.sessionId, teacherId: entry.personId, mode: 'assign' as const }))
}

// 生徒日程表(別タブ)から本体盤面へ渡す一過性リクエスト。Issue #46 の規律(App 永続 state に載せ、
// 処理側が requestId 一致時のみ消費)を踏襲する。mode で分岐:
//  - 'unassign': 講習の登録解除(schedule-student-count-save の countSubmitted=false 由来)。
//  - 'move'    : 日程表コマ組み(spec-student-schedule-dnd)。D&D+机選択の確定で送られ、
//                盤面の executeScheduleViewMove で実移動する。source/seat は純関数で検証済み。
export type StudentScheduleRequest =
  | {
      requestId: number
      mode: 'unassign'
      sessionId: string
      studentId: string
    }
  | {
      requestId: number
      mode: 'move'
      source: ScheduleViewMoveSource
      seat: ScheduleViewMoveSeat
    }

export type SubmissionAcknowledgementEntry = {
  id: string
  sessionId: string
  sessionLabel: string
  personType: 'student' | 'teacher'
  personId: string
  personName: string
  classroomName: string
}

export function buildSubmissionAcknowledgementEntries(
  entries: SubmissionChangeEntry[],
  params: {
    specialSessions: SpecialSessionRow[]
    students: StudentRow[]
    teachers: TeacherRow[]
    classroomName?: string | null
  },
): SubmissionAcknowledgementEntry[] {
  const sessionLabelById = new Map(params.specialSessions.map((session) => [session.id, session.label]))
  const studentNameById = new Map(params.students.map((student) => [student.id, getStudentDisplayName(student)]))
  const teacherNameById = new Map(params.teachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)]))

  return entries.map((entry) => ({
    id: `${entry.token}:${entry.sessionId}:${entry.personType}:${entry.personId}`,
    sessionId: entry.sessionId,
    sessionLabel: sessionLabelById.get(entry.sessionId) ?? entry.sessionId,
    personType: entry.personType,
    personId: entry.personId,
    personName: entry.personType === 'student'
      ? (studentNameById.get(entry.personId) ?? entry.personId)
      : (teacherNameById.get(entry.personId) ?? entry.personId),
    classroomName: params.classroomName?.trim() || '教室',
  }))
}

/**
 * 提出用QRの提出を購読で新しく反映したとき、開いている日程表タブを作り直すか(確認リスト qs-1・2026-11-03)。
 * 反映が 1 件でもあれば真。0 件(変化なし・保護者所有フィールドだけの反映)では作り直さない(全再生成の連発を避ける)。
 */
export function shouldSyncSchedulePopupsForSubmissions(newlyAppliedCount: number): boolean {
  return newlyAppliedCount > 0
}

/**
 * QR提出通知(モーダル)をまだ室長へ出していない提出だけを選ぶ。
 *
 * サーバー記録 notifiedAt が提出時刻 submittedAt と一致していれば「表示済み」＝出さない。
 * これにより「PCを閉じている間に届いた提出」(notifiedAt 未設定)を、次回起動の初回スナップショットでも
 * 通知できるようにする。呼び出し側は表示後に markLectureSubmissionsNotified で notifiedAt=submittedAt を
 * サーバーへ記録し、一度でも表示した提出は二度と再通知しない(localStorage 非依存)。
 * submittedAt が無い旧トークンは順序付けできないため通知対象外にする。
 */
export function selectUnnotifiedSubmissions(entries: SubmissionChangeEntry[]): SubmissionChangeEntry[] {
  return entries.filter((entry) => entry.submittedAt != null && entry.submittedAt !== entry.notifiedAt)
}

/**
 * 起動時(購読の初回スナップショット)に「PCを閉じている間に届いた提出」をモーダル通知する対象を選ぶ。
 *
 * 背景: QR提出は Cloud Functions が classroomSnapshot 側にも countSubmitted=true を先行マージするため、
 * 次回起動でロードした snapshot では既に countSubmitted=true になり、購読反映の newlyAppliedEntries には
 * 乗らない(＝countSubmitted ゲートだけでは閉PC提出を検出できない)。そこで起動時は反映差分ではなく
 * 当該教室の submitted 全件(activeEntries)を基準にし、
 *   - submittedAt が前回保存(lastSavedAt ウォーターマーク)より後 = 前回セッション以降に届いた未処理の提出
 *   - かつ未通知(notifiedAt !== submittedAt)
 * だけを拾う。ウォーターマークで「過去の処理済み提出の一斉氾濫」を防ぎ、notifiedAt で「一度表示した提出の
 * 再通知」を防ぐ(二重の氾濫防止)。ウォーターマークが不明(空/不正)なときは氾濫防止側に倒して何も出さない。
 *
 * ⚠️ 回帰監視点: この検出は「Cloud Functions の QR提出マージが classroomSnapshot の savedAt を据え置く」
 * (functions/src/index.ts の runTransaction が既存 savedAt を維持し now に上げない)ことに依存する。
 * もし functions 側が QR提出で savedAt を前進させると、ウォーターマークが提出時刻を追い越して閉PC提出を
 * 取りこぼす。functions の該当箇所を変えるときはここも見直すこと。
 */
export function selectStartupSubmissionsToNotify(
  activeEntries: SubmissionChangeEntry[],
  lastSavedAtWatermark: string,
): SubmissionChangeEntry[] {
  const watermarkMs = lastSavedAtWatermark ? new Date(lastSavedAtWatermark).getTime() : Number.NaN
  if (Number.isNaN(watermarkMs)) return []
  return selectUnnotifiedSubmissions(activeEntries).filter((entry) => {
    const submittedMs = new Date(entry.submittedAt as string).getTime()
    return !Number.isNaN(submittedMs) && submittedMs > watermarkMs
  })
}

type SchedulePopupRuntimeWindow = Window & typeof globalThis & {
  __lessonScheduleStudentWindow?: Window | null
  __lessonScheduleTeacherWindow?: Window | null
  __lessonScheduleBoardWeeks?: SlotCell[][]
}

type DeveloperCloudBackupPermissionOptions = {
  mode?: 'read' | 'readwrite'
}

type DeveloperCloudBackupWritable = {
  write: (data: string | Blob) => Promise<void>
  close: () => Promise<void>
}

type DeveloperCloudBackupFileHandle = {
  createWritable: () => Promise<DeveloperCloudBackupWritable>
}

type DeveloperCloudBackupDirectoryHandle = {
  kind: 'directory'
  name: string
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<DeveloperCloudBackupFileHandle>
  queryPermission?: (options?: DeveloperCloudBackupPermissionOptions) => Promise<PermissionState>
  requestPermission?: (options?: DeveloperCloudBackupPermissionOptions) => Promise<PermissionState>
}

type DeveloperCloudBackupRuntimeWindow = Window & typeof globalThis & {
  showDirectoryPicker?: (options?: DeveloperCloudBackupPermissionOptions) => Promise<DeveloperCloudBackupDirectoryHandle>
}

type BlazeFreeTierEstimate = {
  currentClassroomCount: number
  currentWorkspaceDailyBytes: number
  currentWorkspaceRetentionBytes: number
  currentWorkspaceUsageRate: number
  currentWorkspaceMaxRetentionDays: number
  estimatedAverageClassroomBytes: number
  estimatedReferenceDailyBytes: number
  estimatedReferenceRetentionBytes: number
  estimatedReferenceUsageRate: number
  estimatedReferenceMaxRetentionDays: number
  referenceClassroomCount: number
  estimatedRetainedBackupCount: number
  freeTierStorageBytes: number
}

// 保持される概算本数は src/utils/backupRetentionEstimate.ts(スペックロック付き)へ切り出した。
// 過去の実装がここだけ短縮反映漏れになっていたバグ(7a9b1e2)と、400日延長の取り残し(2026-09-04)の再発防止。
const BLAZE_STORAGE_FREE_TIER_BYTES = 5_000_000_000
const BLAZE_STORAGE_REFERENCE_CLASSROOM_COUNT = 50

function measureUtf8Bytes(text: string) {
  return new TextEncoder().encode(text).length
}

function measureJsonBytes(value: unknown) {
  return measureUtf8Bytes(JSON.stringify(value))
}

type DeveloperRestoreModalOption = {
  classroomId: string
  classroomName: string
  managerName: string
  existsInCurrent: boolean
  selected: boolean
}

type DeveloperRestoreModalState = {
  sourceLabel: string
  dataTimestampLabel?: string
  currentSnapshot: WorkspaceSnapshot
  restoringSnapshot: WorkspaceSnapshot
  options: DeveloperRestoreModalOption[]
}

type AddClassroomOptions = {
  classroomName: string
  managerName: string
  managerEmail?: string
  managerPassword?: string
  managerUserId?: string
  contractStartDate?: string
  contractEndDate?: string
}

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

function getSchedulePopupRuntimeWindow() {
  return window as SchedulePopupRuntimeWindow
}

function getDeveloperCloudBackupRuntimeWindow() {
  return window as DeveloperCloudBackupRuntimeWindow
}

function toDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getScheduleFallbackRange() {
  const weekStart = getWeekStart(new Date())
  return {
    startDate: toDateKey(weekStart),
    endDate: toDateKey(shiftDate(weekStart, 6)),
  }
}

function formatBackupFileName(savedAt: string, kind: string) {
  const parsed = new Date(savedAt)
  if (Number.isNaN(parsed.getTime())) return `コマ表アプリ_${kind}.json`

  const year = parsed.getFullYear()
  const month = `${parsed.getMonth() + 1}`.padStart(2, '0')
  const day = `${parsed.getDate()}`.padStart(2, '0')
  const hour = `${parsed.getHours()}`.padStart(2, '0')
  const minute = `${parsed.getMinutes()}`.padStart(2, '0')
  const second = `${parsed.getSeconds()}`.padStart(2, '0')
  return `コマ表アプリ_${kind}_${year}年${month}月${day}日_${hour}時${minute}分${second}秒.json`
}

function formatPreciseBackupFileName(savedAt: string, kind: string) {
  const parsed = new Date(savedAt)
  if (Number.isNaN(parsed.getTime())) return `コマ表アプリ_${kind}_${Date.now()}.json`

  const year = parsed.getFullYear()
  const month = `${parsed.getMonth() + 1}`.padStart(2, '0')
  const day = `${parsed.getDate()}`.padStart(2, '0')
  const hour = `${parsed.getHours()}`.padStart(2, '0')
  const minute = `${parsed.getMinutes()}`.padStart(2, '0')
  const second = `${parsed.getSeconds()}`.padStart(2, '0')
  const millisecond = `${parsed.getMilliseconds()}`.padStart(3, '0')
  return `コマ表アプリ_${kind}_${year}年${month}月${day}日_${hour}時${minute}分${second}秒${millisecond}.json`
}

function buildNormalizedScheduleRange(viewType: 'student' | 'teacher', range: ScheduleRangePreference | null, classroomStorageKey?: string | null) {
  const fallbackRange = getScheduleFallbackRange()
  return normalizeScheduleRange(
    range ?? readStoredScheduleRange(viewType, fallbackRange.startDate, fallbackRange.endDate, classroomStorageKey ?? undefined),
    fallbackRange.startDate,
    fallbackRange.endDate,
  )
}

function shouldUseImportedMasterData() {
  if (typeof navigator !== 'undefined' && navigator.webdriver) return false
  return importedMasterData.teachers.length > 0 && importedMasterData.students.length > 0
}

function isSnapshotPersistenceRuntimeEnabled() {
  if (typeof navigator !== 'undefined' && navigator.webdriver && !isFirebaseBackendEnabled()) return false
  return true
}

function isDeveloperCloudBackupSupported() {
  if (typeof window === 'undefined' || !window.isSecureContext) return false
  return typeof getDeveloperCloudBackupRuntimeWindow().showDirectoryPicker === 'function'
}

function isDeveloperCloudBackupDirectoryHandle(value: unknown): value is DeveloperCloudBackupDirectoryHandle {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return record.kind === 'directory'
    && typeof record.name === 'string'
    && typeof record.getFileHandle === 'function'
}

async function ensureDeveloperCloudBackupPermission(handle: DeveloperCloudBackupDirectoryHandle) {
  if (handle.queryPermission) {
    const currentPermission = await handle.queryPermission({ mode: 'readwrite' })
    if (currentPermission === 'granted') return true
  }

  if (handle.requestPermission) {
    const requestedPermission = await handle.requestPermission({ mode: 'readwrite' })
    return requestedPermission === 'granted'
  }

  return true
}

function getDeveloperCloudBackupFileName(savedAt: string) {
  return formatPreciseBackupFileName(savedAt, '開発者バックアップ_自動保存')
}

async function writeTextFileToDeveloperCloudDirectory(handle: DeveloperCloudBackupDirectoryHandle, fileName: string, content: string) {
  const fileHandle = await handle.getFileHandle(fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(content)
  await writable.close()
}

const removedDefaultSpecialSessionIdSet = new Set(removedDefaultSpecialSessionIds)

export function sanitizeClassroomSettings(settings: ClassroomSettings): ClassroomSettings {
  const initialSettings = createInitialClassroomSettings()
  const normalizedClosedWeekdays = Array.from(new Set(
    (Array.isArray(settings.closedWeekdays) ? settings.closedWeekdays : initialSettings.closedWeekdays)
      .filter((value): value is number => Number.isInteger(value) && value >= 0 && value <= 6),
  )).sort((left, right) => left - right)
  const normalizedHolidayDates = Array.from(new Set(
    (Array.isArray(settings.holidayDates) ? settings.holidayDates : initialSettings.holidayDates)
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
  )).sort((left, right) => left.localeCompare(right))
  const normalizedForceOpenDates = Array.from(new Set(
    (Array.isArray(settings.forceOpenDates) ? settings.forceOpenDates : initialSettings.forceOpenDates)
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0),
  )).sort((left, right) => left.localeCompare(right))
  const normalizedScheduleNotes = Object.fromEntries(Object.entries(settings.scheduleNotes ?? {})
    .filter((entry): entry is [string, string] => typeof entry[0] === 'string' && entry[0].trim().length > 0 && typeof entry[1] === 'string'))

  return {
    ...initialSettings,
    ...settings,
    closedWeekdays: normalizedClosedWeekdays.length > 0 ? normalizedClosedWeekdays : initialSettings.closedWeekdays,
    holidayDates: normalizedHolidayDates,
    forceOpenDates: normalizedForceOpenDates,
    deskCount: Math.max(1, Number(settings.deskCount) || initialSettings.deskCount),
    scheduleNotes: normalizedScheduleNotes,
    boardShareToken: typeof settings.boardShareToken === 'string' ? settings.boardShareToken : initialSettings.boardShareToken,
    initialSetupCompletedAt: typeof settings.initialSetupCompletedAt === 'string' ? settings.initialSetupCompletedAt : initialSettings.initialSetupCompletedAt,
    initialSetupMakeupStocks: Array.isArray(settings.initialSetupMakeupStocks) ? settings.initialSetupMakeupStocks : initialSettings.initialSetupMakeupStocks,
    initialSetupLectureStocks: Array.isArray(settings.initialSetupLectureStocks) ? settings.initialSetupLectureStocks : initialSettings.initialSetupLectureStocks,
  }
}

function sanitizeSpecialSessions(sessions: AppSnapshotPayload['specialSessions']) {
  return sessions.filter((session) => !removedDefaultSpecialSessionIdSet.has(session.id))
}

// 自動割振ルールの label / description は定義(autoAssignRuleDefinitions)を正本とし、読込時に同期する。
// 旧教室データに残る古いラベル(例: 旧「1限禁止」→現「指定時限禁止」)を表示・Excel出力で最新名へ揃える。
// key 以外(対象/区分/禁止時限など)は保存値を尊重し、表示用の label/description だけ定義から補完する。
// さらに、新ルール追加(例: 科目分散)より前に保存されたデータに無いルール行を末尾へ補完する(backfillMissingAutoAssignRules)。
function sanitizeAutoAssignRules(rules: AppSnapshotPayload['autoAssignRules']): AppSnapshotPayload['autoAssignRules'] {
  if (!Array.isArray(rules)) return rules
  return backfillMissingAutoAssignRules(rules.map((rule) => {
    const definition = autoAssignRuleDefinitions.find((entry) => entry.key === rule.key)
    if (!definition) return rule
    if (rule.label === definition.label && rule.description === definition.description) return rule
    return { ...rule, label: definition.label, description: definition.description }
  }))
}

function sanitizeClassroomPayload(payload: AppSnapshotPayload): AppSnapshotPayload {
  return {
    ...payload,
    classroomSettings: sanitizeClassroomSettings(payload.classroomSettings),
    specialSessions: sanitizeSpecialSessions(payload.specialSessions),
    autoAssignRules: sanitizeAutoAssignRules(payload.autoAssignRules),
  }
}

export function buildDevelopmentClassroomCopyPayload(sourcePayload: AppSnapshotPayload): AppSnapshotPayload {
  // 【本番データ混入防止・最優先】他教室→開発用教室コピーでは、コピー先(開発用)とコピー元(他教室)が
  // students / teachers / regularLessons / regularLessonTemplate などのネスト配列・オブジェクト参照を
  // 共有してはならない。共有していると、コピー後に開発用教室を編集した際にコピー元(他教室)のメモリ上
  // データまで書き換わり、全教室保存経路で他教室の Firestore に開発用データが混入する。
  // sanitizeClassroomPayload は浅いコピー(配列参照をそのまま保持)のため、コピー元を必ずディープクローン
  // してから加工し、両教室が一切の参照を共有しないようにする。
  const isolatedSource = cloneInitialValue(sourcePayload)
  const sanitizedSource = sanitizeClassroomPayload(isolatedSource)

  return sanitizeClassroomPayload({
    ...sanitizedSource,
    screen: 'board',
    classroomSettings: {
      ...sanitizedSource.classroomSettings,
      boardShareToken: '',
    },
    // 混入防止(INV-08): 保護者用QRの写しトークンと発行元教室タグも外す。残すと開発用教室の基本データから
    // 本番生徒のQRを表示・印刷でき、そのQRは発行元(本番)教室の日程を返す(講習提出トークンの 2026-07-09 事故と同型)。
    // 剥がすフィールドの定義は developmentClassroom の stripParentPortalToken に一本化(別実装を作らない)。
    students: stripParentPortalTokensFromStudents(Array.isArray(sanitizedSource.students) ? sanitizedSource.students : []),
    specialSessions: sanitizedSource.specialSessions.map((session) => ({
      ...session,
      // 混入防止: 提出トークンと発行元教室タグの両方を外す。開発用側で自分の教室のトークンを再発行させる。
      // 剥がすフィールドの定義は developmentClassroom の stripSubmissionToken に一本化(別実装を作らない)。
      teacherInputs: stripSubmissionTokensFromInputs(session.teacherInputs),
      studentInputs: stripSubmissionTokensFromInputs(session.studentInputs),
    })),
  })
}

function sanitizeAppSnapshot(snapshot: AppSnapshot): AppSnapshot {
  return {
    ...snapshot,
    ...sanitizeClassroomPayload(snapshot),
  }
}

function normalizeWorkspaceClassroom(classroom: WorkspaceClassroom): WorkspaceClassroom {
  return {
    ...classroom,
    isTemporarilySuspended: Boolean(classroom.isTemporarilySuspended),
    temporarySuspensionReason: classroom.temporarySuspensionReason ?? '',
    data: sanitizeClassroomPayload(classroom.data),
  }
}

function sanitizeWorkspaceSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snapshot,
    classrooms: snapshot.classrooms.map((classroom) => normalizeWorkspaceClassroom(classroom)),
  }
}

// 【本番データ混入防止・最優先】Firebase 同期で書き込む教室を決める。
// かつては targetClassroomIds 未指定だと【全教室】を書いていたが、これが混入の増幅器だった
// (メモリ/ローカルに古い・混入した他教室データがあると、それを全教室へ永続化して他教室を破壊する)。
// 対象未指定でも全教室は書かず、操作中の教室のみに限定する。複数教室を書く正当な操作(復元など)は
// 呼び出し側が対象IDを明示する。acting 不明なら何も書かない(安全側に倒す)。
export function resolveWorkspaceSyncTargetClassrooms(
  classrooms: WorkspaceClassroom[],
  targetClassroomIds: string[] | undefined,
  actingClassroomId: string | null,
): WorkspaceClassroom[] {
  if (targetClassroomIds && targetClassroomIds.length > 0) {
    const idSet = new Set(targetClassroomIds)
    return classrooms.filter((classroom) => idSet.has(classroom.id))
  }
  if (actingClassroomId) {
    return classrooms.filter((classroom) => classroom.id === actingClassroomId)
  }
  return []
}

// 【本番データ混入防止・2026-06-21 インシデント回帰防止】
// 編集中の state(students 等)は「読み込んだ教室(loadedEditingClassroomId)」のものである。
// これを別教室のドキュメントへ書き込むと、ある教室が別教室のデータで上書きされる混入が起きる。
// したがって編集 state を教室へ反映してよいのは、対象教室が現在の acting であり、かつ
// その acting が「編集 state を読み込んだ教室」と一致するときに限る。
export function shouldInjectEditingStateIntoClassroom(
  classroomId: string,
  actingClassroomId: string | null,
  loadedEditingClassroomId: string | null,
): boolean {
  if (!actingClassroomId) return false
  if (classroomId !== actingClassroomId) return false
  return loadedEditingClassroomId === actingClassroomId
}

export function buildWorkspaceSnapshotMergeFromSelection(currentSnapshot: WorkspaceSnapshot, restoringSnapshot: WorkspaceSnapshot, restoreByClassroomId: Map<string, boolean>) {
  const currentClassroomById = new Map(currentSnapshot.classrooms.map((classroom) => [classroom.id, normalizeWorkspaceClassroom(classroom)]))
  const restoringClassroomById = new Map(restoringSnapshot.classrooms.map((classroom) => [classroom.id, normalizeWorkspaceClassroom(classroom)]))

  const mergedClassrooms: WorkspaceClassroom[] = currentSnapshot.classrooms.map((classroom) => {
    const restoringClassroom = restoringClassroomById.get(classroom.id)
    if (!restoringClassroom) return classroom
    return restoreByClassroomId.get(classroom.id) ? restoringClassroom : classroom
  })

  restoringSnapshot.classrooms.forEach((classroom) => {
    if (currentClassroomById.has(classroom.id)) return
    if (!restoreByClassroomId.get(classroom.id)) return
    mergedClassrooms.push(normalizeWorkspaceClassroom(classroom))
  })

  const restoredCount = Array.from(restoreByClassroomId.values()).filter(Boolean).length

  const currentUserById = new Map(currentSnapshot.users.map((user) => [user.id, user]))
  const restoringUserById = new Map(restoringSnapshot.users.map((user) => [user.id, user]))
  const currentDeveloperUsers = currentSnapshot.users.filter((user) => user.role !== 'manager')
  const mergedManagers: WorkspaceUser[] = mergedClassrooms.flatMap((classroom) => {
    const restoringClassroom = restoringClassroomById.get(classroom.id)
    const useRestoringClassroom = restoringClassroom && restoreByClassroomId.get(classroom.id)
    // 復元する教室の室長は復元元の users から採る。復元元に無ければ(教室別形式の教室ファイル=1 教室だけの WorkspaceSnapshot は users が空・
    // docs/spec-save-restore.md §10-3)今の users から補う(室長をメモリ上で落とさない・regression-reviewer 低-7)。
    const sourceUser = useRestoringClassroom
      ? restoringUserById.get(classroom.managerUserId) ?? currentUserById.get(classroom.managerUserId)
      : currentUserById.get(classroom.managerUserId) ?? restoringUserById.get(classroom.managerUserId)
    return sourceUser ? [sourceUser] : []
  })
  const uniqueManagers = Array.from(new Map(mergedManagers.map((user) => [user.id, user])).values())
  const nextUsers = [...currentDeveloperUsers, ...uniqueManagers]
  const nextActingClassroomId = mergedClassrooms.some((classroom) => classroom.id === currentSnapshot.actingClassroomId)
    ? currentSnapshot.actingClassroomId
    : (mergedClassrooms[0]?.id ?? null)
  const nextCurrentUserId = nextUsers.some((user) => user.id === currentSnapshot.currentUserId)
    ? currentSnapshot.currentUserId
    : ''

  return {
    restoredCount,
    snapshot: {
      ...currentSnapshot,
      savedAt: restoringSnapshot.savedAt,
      classrooms: mergedClassrooms,
      users: nextUsers,
      currentUserId: nextCurrentUserId,
      actingClassroomId: nextActingClassroomId,
    },
  }
}

function buildDeveloperRestoreModalState(currentSnapshot: WorkspaceSnapshot, restoringSnapshot: WorkspaceSnapshot, sourceLabel: string, dataTimestampLabel?: string): DeveloperRestoreModalState {
  const currentClassroomById = new Map(currentSnapshot.classrooms.map((classroom) => [classroom.id, classroom]))
  const restoringManagerById = new Map(restoringSnapshot.users.filter((user) => user.role === 'manager').map((user) => [user.id, user.name]))
  return {
    sourceLabel,
    dataTimestampLabel,
    currentSnapshot,
    restoringSnapshot,
    options: restoringSnapshot.classrooms.map((classroom) => ({
      classroomId: classroom.id,
      classroomName: classroom.name || '名称未設定の教室',
      managerName: restoringManagerById.get(classroom.managerUserId) ?? '未設定',
      existsInCurrent: currentClassroomById.has(classroom.id),
      selected: true,
    })),
  }
}

async function syncWorkspaceArtifactsToDeveloperCloudDirectory(snapshot: WorkspaceSnapshot, handle: DeveloperCloudBackupDirectoryHandle) {
  await writeTextFileToDeveloperCloudDirectory(handle, getDeveloperCloudBackupFileName(snapshot.savedAt), serializeWorkspaceSnapshot(snapshot))
}

function cloneInitialValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value)
  }

  return JSON.parse(JSON.stringify(value)) as T
}

export function buildWorkspaceNavigationSnapshot(params: {
  snapshot: WorkspaceSnapshot
  classroomId: string
  nextScreen: AppScreen
  savedAt: string
}) {
  const targetClassroom = params.snapshot.classrooms.find((classroom) => classroom.id === params.classroomId)
  if (!targetClassroom) return params.snapshot

  return {
    ...params.snapshot,
    savedAt: params.savedAt,
    actingClassroomId: params.classroomId,
    classrooms: params.snapshot.classrooms.map((classroom) => classroom.id === params.classroomId
      ? {
          ...classroom,
          data: {
            ...classroom.data,
            screen: params.nextScreen === 'developer' ? 'board' : params.nextScreen,
          },
        }
      : classroom),
  }
}

function createImportedTeachers() {
  return importedMasterData.teachers.map((teacher) => ({
    ...teacher,
    displayName: deriveManagedDisplayName(teacher.name),
  }))
}

function createImportedStudents() {
  return importedMasterData.students.map((student) => ({
    ...student,
    displayName: deriveManagedDisplayName(student.name),
  }))
}

function createImportedRegularLessons(teachers = createImportedTeachers()) {
  return packSortRegularLessonRows(importedMasterData.regularLessons.map((row) => ({
    ...row,
    schoolYear: 2026,
  })), (row) => teachers.find((teacher) => teacher.id === row.teacherId)?.displayName ?? '')
}

function createInitialManagers() {
  return cloneInitialValue(initialManagers)
}

function createInitialTeachers(useImportedMasterData: boolean) {
  return useImportedMasterData ? createImportedTeachers() : cloneInitialValue(initialTeachers)
}

function createInitialStudents(useImportedMasterData: boolean) {
  return useImportedMasterData ? createImportedStudents() : cloneInitialValue(initialStudents)
}

function createInitialRegularLessonRows(useImportedMasterData: boolean) {
  return useImportedMasterData ? createImportedRegularLessons() : createInitialRegularLessons()
}

function createInitialGroupLessonRows() {
  return cloneInitialValue(initialGroupLessons)
}

function createInitialSpecialSessionRows() {
  return cloneInitialValue(initialSpecialSessions)
}

function createInitialAutoAssignRuleRows() {
  return cloneInitialValue(initialAutoAssignRules)
}

function createInitialPairConstraintRows() {
  return cloneInitialValue(initialPairConstraints)
}

function createInitialClassroomSettings(): ClassroomSettings {
  return {
    closedWeekdays: [0],
    holidayDates: [],
    forceOpenDates: [],
    deskCount: 14,
    scheduleNotes: {},
    boardShareToken: '',
    regularLessonTemplate: null,
    initialSetupCompletedAt: '',
    initialSetupMakeupStocks: [],
    initialSetupLectureStocks: [],
  }
}

function createDraftId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function buildInitialClassroomPayload(useImportedMasterData: boolean): AppSnapshotPayload {
  return {
    screen: 'board',
    classroomSettings: createInitialClassroomSettings(),
    managers: createInitialManagers(),
    teachers: createInitialTeachers(useImportedMasterData),
    students: createInitialStudents(useImportedMasterData),
    regularLessons: createInitialRegularLessonRows(useImportedMasterData),
    groupLessons: createInitialGroupLessonRows(),
    specialSessions: createInitialSpecialSessionRows(),
    autoAssignRules: createInitialAutoAssignRuleRows(),
    pairConstraints: createInitialPairConstraintRows(),
    boardState: null,
  }
}

function buildEmptyClassroomPayload(): AppSnapshotPayload {
  return {
    screen: 'board',
    classroomSettings: createInitialClassroomSettings(),
    managers: [],
    teachers: [],
    students: [],
    regularLessons: [],
    groupLessons: [],
    specialSessions: createInitialSpecialSessionRows(),
    autoAssignRules: createInitialAutoAssignRuleRows(),
    pairConstraints: createInitialPairConstraintRows(),
    boardState: null,
  }
}

function getTodayDateValue() {
  return toDateKey(new Date())
}

function createInitialWorkspace(useImportedMasterData: boolean): WorkspaceSnapshot {
  const classroomId = 'classroom_001'
  const managerUserId = 'manager_001'
  return {
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    developerCloudBackupEnabled: false,
    developerCloudBackupFolderName: '',
    developerCloudSyncedAutoBackupKeys: [],
    currentUserId: '',
    actingClassroomId: classroomId,
    users: [
      {
        id: 'developer_001',
        name: '開発者',
        email: 'developer@example.local',
        role: 'developer',
        assignedClassroomId: null,
      },
      {
        id: managerUserId,
        name: '初期教室管理者',
        email: 'classroom001@example.local',
        role: 'manager',
        assignedClassroomId: classroomId,
      },
    ],
    classrooms: [
      {
        id: classroomId,
        name: '初期教室',
        contractStatus: 'active',
        contractStartDate: getTodayDateValue(),
        contractEndDate: '',
        managerUserId,
        isTemporarilySuspended: false,
        temporarySuspensionReason: '',
        data: buildInitialClassroomPayload(useImportedMasterData),
      },
    ],
  }
}

function applyClassroomPayloadToState(payload: AppSnapshotPayload, handlers: {
  setScreen: (value: ClassroomScreen) => void
  setManagers: (value: ManagerRow[]) => void
  setTeachers: (value: TeacherRow[]) => void
  setStudents: (value: StudentRow[]) => void
  setRegularLessons: (value: RegularLessonRow[]) => void
  setGroupLessons: (value: GroupLessonRow[]) => void
  setSpecialSessions: (value: typeof initialSpecialSessions) => void
  setAutoAssignRules: (value: typeof initialAutoAssignRules) => void
  setPairConstraints: (value: typeof initialPairConstraints) => void
  setClassroomSettings: (value: ClassroomSettings) => void
  setBoardState: (value: PersistedBoardState | null) => void
  setBoardMountKey?: (updater: (prev: number) => number) => void
}) {
  const sanitizedPayload = sanitizeClassroomPayload(payload)
  handlers.setScreen(sanitizedPayload.screen)
  handlers.setManagers(sanitizedPayload.managers)
  handlers.setTeachers(sanitizedPayload.teachers)
  handlers.setStudents(sanitizedPayload.students)
  handlers.setRegularLessons(sanitizedPayload.regularLessons)
  handlers.setGroupLessons(sanitizedPayload.groupLessons)
  handlers.setSpecialSessions(sanitizedPayload.specialSessions)
  handlers.setAutoAssignRules(sanitizedPayload.autoAssignRules)
  handlers.setPairConstraints(sanitizedPayload.pairConstraints)
  handlers.setClassroomSettings(sanitizedPayload.classroomSettings)
  handlers.setBoardState(sanitizedPayload.boardState)
  handlers.setBoardMountKey?.((prev) => prev + 1)
}

function buildClassroomSnapshotPayload(params: {
  screen: ClassroomScreen
  classroomSettings: ClassroomSettings
  managers: ManagerRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  groupLessons: GroupLessonRow[]
  specialSessions: typeof initialSpecialSessions
  autoAssignRules: typeof initialAutoAssignRules
  pairConstraints: typeof initialPairConstraints
  boardState: PersistedBoardState | null
}): AppSnapshotPayload {
  return sanitizeClassroomPayload({
    screen: params.screen,
    classroomSettings: params.classroomSettings,
    managers: params.managers,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
    groupLessons: params.groupLessons,
    specialSessions: params.specialSessions,
    autoAssignRules: params.autoAssignRules,
    pairConstraints: params.pairConstraints,
    boardState: params.boardState,
  })
}

export function clampScreenForUserRole(screen: AppScreen, role: WorkspaceUser['role'] | null | undefined): AppScreen {
  if (role === 'developer') return screen
  return screen === 'developer' ? 'board' : screen
}

export function resolveInitialScreenForUser(
  classroomScreen: ClassroomScreen | null | undefined,
  role: WorkspaceUser['role'] | null | undefined,
): AppScreen {
  if (role === 'developer') return 'developer'
  if (!classroomScreen) return 'board'
  return clampScreenForUserRole(classroomScreen, role)
}

export function resolveHydratedScreenForUser(params: {
  classroomScreen: ClassroomScreen | null | undefined
  role: WorkspaceUser['role'] | null | undefined
  currentScreen: AppScreen
  previousUserId: string
  nextUserId: string
}): AppScreen {
  if (params.role !== 'developer') {
    return resolveInitialScreenForUser(params.classroomScreen, params.role)
  }

  const isSameDeveloperSession = Boolean(params.previousUserId) && params.previousUserId === params.nextUserId
  if (isSameDeveloperSession && params.currentScreen !== 'developer') {
    return clampScreenForUserRole(params.classroomScreen ?? 'board', params.role)
  }
  return 'developer'
}

export function shouldReturnDeveloperOnLogout(
  screen: AppScreen,
  role: WorkspaceUser['role'] | null | undefined,
) {
  return role === 'developer' && screen !== 'developer'
}

/**
 * 開発用教室(とテスト教室)から開発者画面へ戻るときの保存は、失敗しても画面に出さず通知もしない
 * (2026-11-03 オーナー指示「開発用教室から開発用画面に戻るときは保存失敗してても良いので表示、通知しないようにして」)。
 * 本番教室から戻るとき・室長のログアウトは従来どおり知らせる(本番データの保存失敗は必ず知らせる)。
 */
export function shouldSilenceSaveFailureOnDeveloperReturn(input: {
  screen: AppScreen
  role: WorkspaceUser['role'] | null | undefined
  isDevelopmentClassroom: boolean
}): boolean {
  return input.isDevelopmentClassroom && shouldReturnDeveloperOnLogout(input.screen, input.role)
}

export function shouldSyncCurrentClassroomBeforeOpen(
  currentScreen: AppScreen,
  role: WorkspaceUser['role'] | null | undefined,
) {
  return !(role === 'developer' && currentScreen === 'developer')
}

/**
 * 「開いている教室」の通知購読(QR提出通知・保護者からの休み連絡)を動かしてよいか。
 *
 * 開発者は教室を開いていなくても actingClassroomId(最後に開いた教室)を持つため、開発者画面(教室運営管理)に
 * いる間も購読がそのまま走っていた。その結果 (1) 室長向けの QR 提出モーダルが開発者画面に出る、
 * (2) markLectureSubmissionsNotified が notifiedAt をサーバーへ記録し、本来の教室の PC が閉じていた場合は
 * 次回起動の通知(selectStartupSubmissionsToNotify)が**出なくなる**(オーナー報告 2026-09-26: 開発者画面に
 * 講師の QR 提出モーダルが出た)。開発者が開発者画面にいる間は購読しない。教室を開いた時点(screen が
 * developer 以外)で購読が始まり、初回スナップショットの起動時経路から通知し直す。
 */
export function shouldSubscribeClassroomNotifications(
  currentScreen: AppScreen,
  role: WorkspaceUser['role'] | null | undefined,
) {
  return !(role === 'developer' && currentScreen === 'developer')
}

/**
 * 表示した QR 提出通知を「通知済み(notifiedAt)」としてサーバーへ記録してよいか。
 *
 * 通知済みの記録は「その教室の室長が見た」印。開発者が本番教室を開いて表示しただけで記録すると、室長 PC が
 * 閉じていた提出は次回起動の通知(selectStartupSubmissionsToNotify)から外れ、室長に届かない
 * (v1.5.559 の regression-reviewer 指摘 B-1・オーナー決定 2026-09-26「開発者は表示だけで通知済みを記録しない」)。
 *  - 室長(developer 以外): 常に記録する(従来どおり)。
 *  - 開発者 × 開発用教室: 記録する(開発用教室の室長は開発者自身なので、記録しないと毎リロード同じ通知が出る)。
 *  - 開発者 × 本番教室: 記録しない(表示だけ。開発者側は教室を開き直すたびに同じ通知が出るが、室長の通知を守る方を優先)。
 */
export function shouldRecordSubmissionNotified(
  role: WorkspaceUser['role'] | null | undefined,
  isDevelopmentClassroom: boolean,
) {
  return role !== 'developer' || isDevelopmentClassroom
}

export function hasPendingBoardSaveState(params: {
  isDirty: boolean
  isSavingNow: boolean
  isRemoteSyncPending: boolean
}) {
  return params.isDirty || params.isSavingNow || params.isRemoteSyncPending
}

export type RestoreFlagLifecycleEvent =
  | 'undo-snapshot-restore'
  | 'snapshot-load'
  | 'classroom-switch'
  | 'user-switch'
  | 'board-publish'

// U-0c / INV-02: ②一段スナップショット復元フラグ(pendingUnsavedUndoSnapshotRestoreRef)の寿命を決める。
// 復元は盤面以外の画面(基本データの初期取込・開発者画面のバックアップ復元)からも起動でき、その場合は
// 盤面が未マウントなので受動 publish が来ずフラグが立ちっぱなしになる。残留したまま教室切替/読込をすると、
// 切替先の盤面マウント時の正当な userInitiated:false publish が clean 化をスキップし、開いただけの教室が
// 未保存扱い(=自動保存が走る)になる。そこで明示 clean 化経路(読込/教室切替/ユーザー切替)では必ず落とす。
export function resolveRestoreFlagLifecycle(params: {
  event: RestoreFlagLifecycleEvent
  pending: boolean
  userInitiated?: boolean
}): { pendingAfter: boolean; suppressCleanMarking: boolean } {
  switch (params.event) {
    case 'undo-snapshot-restore':
      // 復元直後は「未保存の編集」。次の盤面 publish まで持ち越す。
      return { pendingAfter: true, suppressCleanMarking: false }
    case 'board-publish':
      // 盤面 publish は必ずフラグを消費する。受動 publish のときだけ clean 化を抑止する。
      return { pendingAfter: false, suppressCleanMarking: params.pending && !params.userInitiated }
    case 'snapshot-load':
    case 'classroom-switch':
    case 'user-switch':
    default:
      // 明示 clean 化経路。復元の未保存状態はここで破棄され、切替先の受動 publish は通常どおり clean 化する。
      return { pendingAfter: false, suppressCleanMarking: false }
  }
}

// U-0b / INV-02(手動編集の永続化): 盤面 publish を受けたとき clean 署名を更新してよいかを決める。
// userInitiated:false（ロード/教室切替/受動再計算/盤面の再マウント）は「読み込み直後＝保存済み」なので
// clean 化してよい。ただし②一段スナップショット復元（黄バナー「戻す」）の直後だけは例外で、
// 復元で盤面が再マウントされて発火する false publish で clean 化すると、戻した結果が「保存済み」と
// 誤認され保存できず、リロードで戻す前の状態が復活する。復元は未保存(dirty)として扱う。
// ★2026-09-20(INV-02・確認リスト その他「休日設定の直後に『最新データ』なのにリロードで消えた」): ユーザー編集の直後に来る
//   受動 publish(再マージ effect が classroomSettings 等の変化で盤面を作り直して出す 2 回目の publish)でも clean 化していた。
//   clean 署名が「いま画面にある未保存データ」へ進むので、保存ボタンは「最新データ」になり、自動保存タイマーも破棄され、
//   手動保存も離脱時 flush も no-op になる(=保存されない)。休日設定は 2 回目の publish で盤面の中身が変わるので必ず踏む。
//   → hasUnsavedUserEditBeforePublish(この publish の直前に、まだ保存されていないユーザー編集がある)なら clean 化しない。
//   ロード/教室切替/マウント直後の受動 publish は直前にユーザー編集が無いので従来どおり clean 化する(U-0c を壊さない)。
export function resolveBoardStateChangeCleanMarking(params: {
  userInitiated: boolean
  pendingUnsavedRestore: boolean
  hasUnsavedUserEditBeforePublish: boolean
}): { markClean: boolean; persist: boolean; consumePendingUnsavedRestore: boolean } {
  const lifecycle = resolveRestoreFlagLifecycle({
    event: 'board-publish',
    pending: params.pendingUnsavedRestore,
    userInitiated: params.userInitiated,
  })
  if (params.userInitiated) return { markClean: false, persist: true, consumePendingUnsavedRestore: true }
  return { markClean: !lifecycle.suppressCleanMarking && !params.hasUnsavedUserEditBeforePublish, persist: false, consumePendingUnsavedRestore: true }
}

// 「この publish の直前に、まだ保存されていないユーザー編集があるか」。
// - 直前の署名が clean 署名と同じなら未保存は無い。
// - 違っていても、ユーザー編集(userInitiated publish)のあとで clean 署名が進んでいれば(=保存成功 or 読み直し)、
//   その差はユーザー編集由来ではない(読込時の正規化差など)ので従来どおり clean 化してよい。
export function hasUnsavedUserEditBeforeBoardPublish(params: {
  signatureBeforePublish: string
  cleanSignature: string
  cleanSignatureAtLastUserEdit: string | null
}): boolean {
  if (params.cleanSignatureAtLastUserEdit === null) return false
  if (params.signatureBeforePublish === params.cleanSignature) return false
  return params.cleanSignatureAtLastUserEdit === params.cleanSignature
}


function mergeWorkspaceWithLocalPreferences(remoteSnapshot: WorkspaceSnapshot, localSnapshot: WorkspaceSnapshot | null) {
  if (!localSnapshot) return remoteSnapshot

  const merged: WorkspaceSnapshot = {
    ...remoteSnapshot,
    developerCloudBackupEnabled: localSnapshot.developerCloudBackupEnabled ?? remoteSnapshot.developerCloudBackupEnabled,
    developerCloudBackupFolderName: localSnapshot.developerCloudBackupFolderName ?? remoteSnapshot.developerCloudBackupFolderName,
    developerCloudSyncedAutoBackupKeys: localSnapshot.developerCloudSyncedAutoBackupKeys ?? remoteSnapshot.developerCloudSyncedAutoBackupKeys,
  }

  // NOTE: We intentionally do NOT merge local classroom data over remote here.
  // Firebase is the source of truth for classroom data in remote backend mode.
  // Allowing local to override remote based on savedAt caused stale/empty local
  // snapshots to wipe restored data on next login (e.g. after a backup restore).
  // Offline edits are still persisted to Firebase via the autosave + visibility
  // change handlers, so remote stays current under normal usage.

  const isRecentLocalSnapshot = Math.abs(getTimestampMillis(localSnapshot.savedAt) - Date.now()) <= 5 * 60 * 1000
  const localCurrentUser = localSnapshot.users.find((user) => user.id === localSnapshot.currentUserId) ?? null
  if (isRecentLocalSnapshot && localCurrentUser?.role === 'developer') {
    const localActingClassroomId = localSnapshot.actingClassroomId
    if (localActingClassroomId && merged.classrooms.some((classroom) => classroom.id === localActingClassroomId)) {
      merged.actingClassroomId = localActingClassroomId
      const localActingClassroom = localSnapshot.classrooms.find((classroom) => classroom.id === localActingClassroomId) ?? null
      if (localActingClassroom) {
        merged.classrooms = merged.classrooms.map((classroom) => classroom.id === localActingClassroomId
          ? {
              ...classroom,
              data: {
                ...classroom.data,
                screen: localActingClassroom.data.screen,
              },
            }
          : classroom)
      }
    }
  }

  return merged
}

function getTimestampMillis(value: string) {
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}

// 「保存し忘れ救済」(起動時の未保存ローカル書き戻し)は 2026-07-07 オーナー決定で完全撤去した。
// ★復活させてはならない経路(回帰防止):
//   旧実装は「前回終了時に未保存の変更があった」ことをマーカー(localStorage)に記録し、次回起動時に
//   ローカル残存データをサーバーより優先採用して黙って書き戻していた。この暗黙の自動補正が
//   2026-07-06 の本番障害(日大前校・割振済み講習が数分後に古い盤面で上書きされ未消化一覧へ戻る)の
//   主因となり、A3(a0dba9f・教室版数ゲート)で穴を塞いだ後も、QR提出のサーバー側反映が版数を
//   進めない等の際どい相互作用が残っていた。守れる価値(自動同期までの数十秒〜数分の作業)に対して
//   「ユーザーに説明できない暗黙の上書き」のリスクが見合わないため、経路ごと撤去した。
//   起動時は常にサーバー最新を正とする。救済を再導入する場合は、黙って書き戻すのではなく
//   必ずユーザーへ明示的に確認するUIにすること。詳細: docs/analysis-qr-submitted-at-2026-07-06.md

// A4(2026-07-06): 講習提出トークンの自動発行を specialSessions へ反映するときの「マージ」規則。
// ★消してはならないガード(講習が数分後に未配置へ戻る不具合の是正):
//   ensureScheduleSubmissionTokens は関数開始時点の session スナップショットから updatedSession を
//   組み立て、その後 await writeSubmissionDocs(ネットワーク) を挟んでから state へ反映する。旧実装は
//   setSpecialSessions(current => current.map(s => s.id===updatedSession.id ? updatedSession : s)) と
//   updatedSession で対象セッションを丸ごと置換していたため、await 中に届いた別生徒のQR提出反映
//   (subscribeLectureSubmissions → countSubmitted=true / subjectSlots)を古いスナップショットが上書きし、
//   その生徒が未提出へ巻き戻る → 未提出配置除去 effect(resolveNewlyUnsubmittedSessionStudents)が
//   盤面の割振済み講習を外し講習残数が満数へ戻る(「割り振ったのに数分後に戻る」の本体)。
//   よって「新規発行トークンの追加/後埋め」だけを current(最新)へマージし、既存エントリの
//   countSubmitted / subjectSlots 等は current を保持する(スナップショットで巻き戻さない)。
export function applyIssuedSubmissionTokensToSessions(
  currentSessions: SpecialSessionRow[],
  sessionId: string,
  issuedTokens: Array<{ personType: 'student' | 'teacher'; personId: string; token: string }>,
  updatedAt: string,
  // 混入防止(2026-07-09): 発行したトークンに「発行元教室ID」を刻む。開発用教室が他教室の
  // 生データをコピーしたとき、他教室由来トークンを日程表で見分けて弾くために使う([[komahyou-...]])。
  classroomId?: string,
): SpecialSessionRow[] {
  if (issuedTokens.length === 0) return currentSessions
  return currentSessions.map((session) => {
    if (session.id !== sessionId) return session
    const nextStudentInputs = { ...session.studentInputs }
    const nextTeacherInputs = { ...session.teacherInputs }
    let changed = false
    for (const issued of issuedTokens) {
      if (issued.personType === 'student') {
        const existing = nextStudentInputs[issued.personId]
        if (existing) {
          // 既存エントリはトークンが無いときだけ後埋め。他フィールド(countSubmitted/subjectSlots 等)は
          // current(最新)を保持し、古いスナップショットで巻き戻さない。
          if (!existing.submissionToken) {
            nextStudentInputs[issued.personId] = { ...existing, submissionToken: issued.token, submissionTokenClassroomId: classroomId }
            changed = true
          } else if (classroomId !== undefined && existing.submissionTokenClassroomId !== classroomId) {
            // 混入防止(2026-07-09): 開発用教室で他教室由来/未タグのトークンを、自教室タグ付きに差し替える。
            // ここに来るのは ensureScheduleSubmissionTokens が sessionForIssue で非所有トークンを外して
            // 再発行した生徒のみ(本番教室は素通しのため既発行済みは再発行対象にならず、この分岐に来ない)。
            // 提出内容(countSubmitted/subjectSlots 等)は ...existing で保持し、トークンだけ差し替える(巻き戻さない)。
            nextStudentInputs[issued.personId] = { ...existing, submissionToken: issued.token, submissionTokenClassroomId: classroomId }
            changed = true
          }
        } else {
          nextStudentInputs[issued.personId] = {
            unavailableSlots: [],
            regularBreakSlots: [],
            subjectSlots: {},
            regularOnly: false,
            countSubmitted: false,
            submissionToken: issued.token,
            submissionTokenClassroomId: classroomId,
            updatedAt,
          }
          changed = true
        }
      } else {
        const existing = nextTeacherInputs[issued.personId]
        if (existing) {
          if (!existing.submissionToken) {
            nextTeacherInputs[issued.personId] = { ...existing, submissionToken: issued.token, submissionTokenClassroomId: classroomId }
            changed = true
          } else if (classroomId !== undefined && existing.submissionTokenClassroomId !== classroomId) {
            // 混入防止(2026-07-09): 開発用教室で他教室由来/未タグの講師トークンを自教室タグ付きに差し替える(生徒と同じ)。
            nextTeacherInputs[issued.personId] = { ...existing, submissionToken: issued.token, submissionTokenClassroomId: classroomId }
            changed = true
          }
        } else {
          nextTeacherInputs[issued.personId] = {
            unavailableSlots: [],
            countSubmitted: false,
            submissionToken: issued.token,
            submissionTokenClassroomId: classroomId,
            updatedAt,
          }
          changed = true
        }
      }
    }
    if (!changed) return session
    return { ...session, studentInputs: nextStudentInputs, teacherInputs: nextTeacherInputs, updatedAt }
  })
}

// A4 配線ガード(2026-07-06): トークン発行の state 反映は、必ず「関数型アップデータで最新の current へ
// マージ」する。この一段のラッパーを経由させることで、呼び出し側が旧実装(クロージャに捕捉した stale な
// updatedSession での丸ごと置換)へ戻る回帰をユニットテストで固定できる(App.test.ts)。
// setSessions には setSpecialSessions(関数型アップデータ受け取り)を渡す。
export function reflectIssuedSubmissionTokens(
  setSessions: (updater: (current: SpecialSessionRow[]) => SpecialSessionRow[]) => void,
  sessionId: string,
  issuedTokens: Array<{ personType: 'student' | 'teacher'; personId: string; token: string }>,
  updatedAt: string,
  classroomId?: string,
): void {
  setSessions((current) => applyIssuedSubmissionTokensToSessions(current, sessionId, issuedTokens, updatedAt, classroomId))
}

// 起動/再読込時のワークスペース確定。常にサーバー(リモート)最新を正とし、ローカルからは
// 画面選択などのUI設定(mergeWorkspaceWithLocalPreferences)だけを引き継ぐ。
// マーカー引数は「保存し忘れ救済」撤去(2026-07-07)以降は一切参照しない。引数として残しているのは、
// 回帰テストが「旧実装なら書き戻しが発動した入力」をそのまま与えて『採用されないこと』を
// 固定できるようにするため(上の撤去コメント参照。黙った書き戻しを復活させないこと)。
export function resolveRemoteWorkspaceSnapshot(
  remoteSnapshot: WorkspaceSnapshot,
  localSnapshot: WorkspaceSnapshot | null,
  _marker?: PendingRemoteWorkspaceSnapshotMarker | null,
  _authenticatedUserId?: string,
  _remoteClassroomVersions?: Record<string, number>,
) {
  const mergedRemote = mergeWorkspaceWithLocalPreferences(remoteSnapshot, localSnapshot)
  return { snapshot: mergedRemote, usedPendingLocalSnapshot: false as const, pendingTargetClassroomIds: undefined }
}

// A2: タブが「隠れた」瞬間(別タブ/別アプリへ切替・最小化)に workspace をクラウド同期すべきか。
// 旧実装は無条件に丸ごと送信していたため、朝開いたまま放置したタブを夕方ちょっと触っただけで
// 古いデータが送信され、別端末で行った最新の編集を上書きする事故が起きえた。
// 未変更(hasUnsavedChanges=false)なら送信しない。handleBeforeUnload と同じ未変更判定に揃える。
export function shouldSyncWorkspaceOnVisibilityHidden(params: {
  isHidden: boolean
  hasWorkspaceData: boolean
  isRemoteBackendEnabled: boolean
  remoteSessionUserId: string | null
  hasUnsavedChanges: boolean
}): boolean {
  if (!params.isHidden) return false
  if (!params.hasWorkspaceData) return false
  if (!params.isRemoteBackendEnabled || !params.remoteSessionUserId) return false
  return params.hasUnsavedChanges
}

function getBoardShareTokenFromUrl() {
  const queryToken = new URLSearchParams(window.location.search).get('boardShare')?.trim()
  if (queryToken) return queryToken

  const hashMatch = window.location.hash.match(/^#\/?board-share\/([^/?#]+)/)
  if (hashMatch?.[1]) return decodeURIComponent(hashMatch[1]).trim()

  const pathMatch = window.location.pathname.match(/^\/board-share\/([^/]+)\/?$/)
  return pathMatch?.[1] ? decodeURIComponent(pathMatch[1]).trim() : ''
}

function getStoredBoardShareToken(classroomId: string) {
  const storageKey = `boardShareToken:${classroomId}`
  try {
    const stored = window.localStorage.getItem(storageKey)
    if (stored) return stored
    const token = window.crypto?.randomUUID?.() ?? `${classroomId}-${Date.now()}-${Math.random().toString(36).slice(2)}`
    window.localStorage.setItem(storageKey, token)
    return token
  } catch {
    return window.crypto?.randomUUID?.() ?? `${classroomId}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  }
}

async function copyTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

function getBoardShareOrigin() {
  if (window.location.origin === 'https://komahyouapp-prod.web.app') {
    return 'https://komahyouapp-prod.firebaseapp.com'
  }
  return window.location.origin
}

function buildBoardShareUrl(token: string) {
  return `${getBoardShareOrigin()}/share.html?token=${encodeURIComponent(token)}`
}

// メモリ削減のため盤面の週を「表示範囲＋手動編集週」に絞る。週配列が変わると weekIndex が
// ズレるため、トリム後に「見ていた週」を dateKey で再特定して weekIndex を補正する
// （見えなくなった未編集の遠い週は今週へフォールバック）。
function trimBoardStateForMemory(boardState: PersistedBoardState | null | undefined): PersistedBoardState | null {
  if (!boardState) return boardState ?? null
  const weeks = boardState.weeks
  if (!Array.isArray(weeks) || weeks.length <= 1) return boardState
  // 保留（テンプレ差分反映の 2 行表示）のある週は破棄しない（spec-template-behavior Q24-4・破棄すると保留マップのキーが宙に浮く）。
  const trimmedWeeks = trimBoardWeeksForMemory(weeks, { protectedCellIds: collectTemplatePendingCellIds(boardState.templatePendingDesks) })
  if (trimmedWeeks === weeks) return boardState

  const prevIndex = Math.min(Math.max(boardState.weekIndex ?? 0, 0), weeks.length - 1)
  const viewedDateKey = weeks[prevIndex]?.[0]?.dateKey ?? ''
  let nextIndex = viewedDateKey ? trimmedWeeks.findIndex((week) => week[0]?.dateKey === viewedDateKey) : -1
  if (nextIndex < 0) {
    const now = new Date()
    const todayKey = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`
    nextIndex = trimmedWeeks.findIndex((week) => week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '') >= todayKey)
    if (nextIndex < 0) nextIndex = 0
  }
  return { ...boardState, weeks: trimmedWeeks, weekIndex: nextIndex }
}

// 配布用トークンを教室 ID で必ず一意化する（冪等）。
// boardShareToken がバックアップ復元や教室データのコピーで別教室へ複製されても、
// 公開先ドキュメント boardShares/{token} と QR トークンが教室ごとに必ず異なるようにし、
// 異なる教室のデータで上書き・表示されるのを防ぐ。
export function buildClassroomScopedBoardShareToken(classroomId: string, baseToken: string) {
  const safeClassroomId = (classroomId ?? '').trim()
  const safeBaseToken = (baseToken ?? '').trim()
  if (!safeClassroomId) return safeBaseToken
  const prefix = `${safeClassroomId}__`
  return safeBaseToken.startsWith(prefix) ? safeBaseToken : `${prefix}${safeBaseToken}`
}

function resolveBoardShareToken(classroomId: string, classroomSettings: ClassroomSettings) {
  const baseToken = classroomSettings.boardShareToken || getStoredBoardShareToken(classroomId)
  return buildClassroomScopedBoardShareToken(classroomId, baseToken)
}

// データ署名（ダーティ判定用）はスライスごとに分割して結合する。
// こうすることで dataSignature をスライス単位でメモ化でき、生徒1人の編集で盤面全体を
// 再 stringify する無駄を避けられる。3つの生成器（dataSignature / buildCurrentDataSignature /
// buildClassroomDataSignature）が必ず同一フォーマットになるよう共通化する（ズレるとダーティ判定が壊れる）。
// 区切り・部分の作り方・つなぎ方は src/utils/dataSignatureDigest.ts に一本化した。

function buildBoardDataForSignature(boardState: PersistedBoardState | null | undefined) {
  if (!boardState) return null
  return {
    weeks: boardState.weeks,
    suppressedRegularLessonOccurrences: boardState.suppressedRegularLessonOccurrences,
    scheduleCountAdjustments: boardState.scheduleCountAdjustments,
    manualMakeupAdjustments: boardState.manualMakeupAdjustments,
    suppressedMakeupOrigins: boardState.suppressedMakeupOrigins,
    fallbackMakeupStudents: boardState.fallbackMakeupStudents,
    manualLectureStockCounts: boardState.manualLectureStockCounts,
    manualLectureStockOrigins: boardState.manualLectureStockOrigins,
    fallbackLectureStockStudents: boardState.fallbackLectureStockStudents,
    // spec-group-lesson §G: 集団授業の変更を未保存(ダーティ)として検知させる。
    // 含めないと集団の科目/講師/出欠を変えても保存対象と認識されない回帰になる。
    groupClassEntries: boardState.groupClassEntries,
    // spec-template-behavior Q24-3: テンプレ差分反映の保留マップ（空と未設定は同一視＝読込直後に未保存扱いにしない）。
    templatePendingDesks: templatePendingDesksForSignature(boardState.templatePendingDesks),
  }
}

function AuthenticatedApp() {
  bumpMemCounter('app-render')
  const isRemoteBackendEnabled = isFirebaseBackendEnabled()
  const isRemoteAdminAutomationEnabled = isFirebaseAdminFunctionsEnabled()
  const firebaseBackendConfig = getFirebaseBackendConfig()
  const isBillingRoute = window.location.pathname.replace(/\/+$/u, '') === '/billing'
  const useImportedMasterData = shouldUseImportedMasterData()
  useAppVersionMonitor(__APP_VERSION__)
  const initialSetupAutoOpenRef = useRef(false)
  const remoteClassroomUpdateTimeoutsRef = useRef<Record<string, number>>({})
  const teacherAutoAssignRequestIdRef = useRef(0)
  const studentScheduleRequestIdRef = useRef(0)
  // 監査領域7 B4 の是正: 登録解除直後にリセット前の submitted 購読で countSubmitted が復活する
  // レースを塞ぐガード（消してはならない）。reset 前に token を add し、TTL 経過まで購読反映を無視する。
  const recentlyResetSubmissionGuardRef = useRef(createRecentlyResetGuard())
  const [screen, setScreen, screenRef] = useLatestState<AppScreen>('board')
  const [managers, setManagers, managersRef] = useLatestState<ManagerRow[]>(() => createInitialManagers())
  const [teachers, setTeachers, teachersRef] = useLatestState(() => createInitialTeachers(useImportedMasterData))
  const [students, setStudents, studentsRef] = useLatestState(() => createInitialStudents(useImportedMasterData))
  const [regularLessons, setRegularLessons, regularLessonsRef] = useLatestState(() => createInitialRegularLessonRows(useImportedMasterData))
  const [groupLessons, setGroupLessons, groupLessonsRef] = useLatestState<GroupLessonRow[]>(() => createInitialGroupLessonRows())
  const [specialSessions, setSpecialSessions, specialSessionsRef] = useLatestState(() => createInitialSpecialSessionRows())
  const [autoAssignRules, setAutoAssignRules, autoAssignRulesRef] = useLatestState(() => createInitialAutoAssignRuleRows())
  const [pairConstraints, setPairConstraints, pairConstraintsRef] = useLatestState(() => createInitialPairConstraintRows())
  const [classroomSettings, setClassroomSettings, classroomSettingsRef] = useLatestState<ClassroomSettings>(() => createInitialClassroomSettings())
  const [boardState, setBoardState, boardStateRef] = useLatestState<PersistedBoardState | null>(null)
  const boardShareStateChangePublishTimerRef = useRef<number | null>(null)
  // ②一段スナップショット復元（黄バナー「戻す」）の直後は、再マウント由来の publish で clean 化しない
  // ための一過性フラグ（U-0b・INV-02）。最初の publish で必ず消費する。
  const pendingUnsavedUndoSnapshotRestoreRef = useRef(false)
  // boardShare 公開の多重発行ガード。出席などの連続編集で同一内容を何度も setDoc し、
  // Firestore 書き込みキューが枯渇 (resource-exhausted) してメモリが暴走するのを防ぐ。
  const boardSharePublishInFlightRef = useRef(false)
  const boardSharePendingStateRef = useRef<PersistedBoardState | null>(null)
  const lastPublishedBoardShareSignatureRef = useRef<string | null>(null)
  // 外部生チェックの変更は盤面を編集しないため、盤面変更ハンドラだけでは配布用盤面が古いまま残る。
  // 直前に公開した教室と外部生集合を覚えておき、同じ教室で集合が変わったときだけ追い公開する。
  const boardShareExternalStudentsRef = useRef<{ classroomId: string; signature: string } | null>(null)
  const publishBoardStateSnapshotRef = useRef<(state: PersistedBoardState) => void>(() => {})
  const [boardMountKey, setBoardMountKey] = useState(0)
  const [studentScheduleRange, setStudentScheduleRange] = useState<ScheduleRangePreference | null>(null)
  const [teacherScheduleRange, setTeacherScheduleRange] = useState<ScheduleRangePreference | null>(null)
  // 兄弟監査(2026-11-03・qs-2 と同じ形): 1 枠だと盤面が開いていない間に後の assign が講師の unassign を上書きしたため、順番待ちの列にする。
  const [teacherAutoAssignRequestQueue, setTeacherAutoAssignRequestQueue] = useState<TeacherAutoAssignRequest[]>([])
  // 確認リスト qs-2(2026-11-03): 1 枠だと盤面が開いていない間に後の move が unassign を上書きして消したため、順番待ちの列にする。
  // 盤面には先頭の 1 件だけを渡す(studentScheduleRequestQueue[0])。
  const [studentScheduleRequestQueue, setStudentScheduleRequestQueue] = useState<StudentScheduleRequest[]>([])
  // 確認リスト qs-1: 提出用QRの提出を反映したら開いている日程表タブを作り直す合図(数字が増えたら同期する)。
  const [submissionScheduleSyncTick, setSubmissionScheduleSyncTick] = useState(0)
  // Issue #46: 盤面が unassign リクエストを処理し終えたら、この一過性 state を消費済み(null)にする。
  // これをしないと盤面 key 再マウントで古いリクエストが再発火し、組み直した講習コマが消える。
  const handleStudentScheduleRequestProcessed = useCallback((requestId: number) => {
    setStudentScheduleRequestQueue((current) => consumeStudentScheduleRequestQueue(current, requestId))
  }, [])
  // Issue #46 同型(2026-07-09): 盤面が講師の自動配置/解除リクエストを処理し終えたら一過性 state を
  // 消費(null)にする。消さないと盤面 key 再マウントで processedRef が消え、古い unassign(登録解除)が
  // 再発火して講師が盤面から勝手に消える(8/4 講習で門田/角田が削除操作なしに消える報告)。
  const handleTeacherAutoAssignRequestProcessed = useCallback((requestId: number) => {
    setTeacherAutoAssignRequestQueue((current) => consumeStudentScheduleRequestQueue(current, requestId))
  }, [])
  const [persistenceMessage, setPersistenceMessage] = useState('保存データを確認しています。')
  // lastSavedAt はワークスペース snapshot の保存時刻。QR提出通知(モーダル)の起動時ウォーターマークに使うため
  // 最新値を ref でも参照できるようにする(購読 effect を毎保存で貼り直さずに閉PC提出の境界を判定する)。
  const [lastSavedAt, setLastSavedAt, lastSavedAtRef] = useLatestState('')
  const [isSavingNow, setIsSavingNow] = useState(false)
  const [isRemoteSyncPending, setIsRemoteSyncPending] = useState(false)
  const [isRemoteSyncVisible, setIsRemoteSyncVisible] = useState(false)
  const [remoteSyncProgress, setRemoteSyncProgress] = useState<{ percent: number; label: string; elapsedSeconds: number } | null>(null)
  const isSavingNowRef = useRef(false)
  const isRemoteSyncPendingRef = useRef(false)
  const isRemoteSyncVisibleRef = useRef(false)
  const remoteSaveInFlightRef = useRef(false)
  const queuedRemoteSnapshotRef = useRef<{
    snapshot: WorkspaceSnapshot
    targetClassroomIds?: string[]
    showSlowMessage?: boolean
    downloadBackupOnFailure?: boolean
    /** 失敗しても画面・ダイアログ・控え(未送信の保存)を出さない(開発用教室から開発者画面へ戻るときだけ・2026-11-03)。 */
    silentFailure?: boolean
    onSuccess?: () => void
    onFailure?: (error: unknown) => void
  } | null>(null)
  const remoteSyncSlowTimerRef = useRef<number | null>(null)
  const remoteSyncProgressTimerRef = useRef<number | null>(null)
  const delayedAutoRemoteSyncTimerRef = useRef<number | null>(null)
  const remoteSyncStartedAtRef = useRef(0)
  // 直近のローカル自動保存(IndexedDB書込)を開始した時刻。連続編集中の保存間隔を制御する。
  const autosaveLastStartedAtRef = useRef(0)
  const downloadedFirebaseFailureBackupKeysRef = useRef<Set<string>>(new Set())
  // 保存できなかった内容の控え(2026-10-27・utils/unsentCloudSave.ts): 失敗したその場で「開発者へ送る」を聞いた教室(この画面で初回だけ)と、
  // 送信の処理(submitDeveloperReport の後で定義するので ref 経由で呼ぶ)。
  const promptedUnsentCloudSaveClassroomIdsRef = useRef<Set<string>>(new Set())
  // 同じ教室での連続失敗の回数(保存が成功したら 0 に戻す)。一瞬の回線切れではその場で聞かないため。
  const consecutiveCloudSaveFailuresRef = useRef<Map<string, number>>(new Map())
  const sendUnsentCloudSaveRef = useRef<((record: UnsentCloudSaveRecord, trigger: 'on-failure' | 'on-open') => Promise<void>) | null>(null)
  // A1: 別端末が先に更新していて(版数衝突=STALE)クラウド保存が拒否された状態。
  // セットされると、同じ古いベースでの再送ループを止め、ユーザーに再読み込みを促す。
  const remoteStaleConflictRef = useRef(false)
  const [hasRemoteStaleConflict, setHasRemoteStaleConflict] = useState(false)
  isSavingNowRef.current = isSavingNow
  isRemoteSyncPendingRef.current = isRemoteSyncPending
  isRemoteSyncVisibleRef.current = isRemoteSyncVisible
  const updateSavingNow = useCallback((nextIsSaving: boolean) => {
    isSavingNowRef.current = nextIsSaving
    setIsSavingNow(nextIsSaving)
  }, [])

  const downloadFirebaseFailureBackup = useCallback((snapshot: WorkspaceSnapshot) => {
    const backupKey = `${snapshot.savedAt}:${snapshot.currentUserId}:${snapshot.actingClassroomId ?? 'none'}`
    if (downloadedFirebaseFailureBackupKeysRef.current.has(backupKey)) return false
    try {
      downloadTextFile(
        formatBackupFileName(snapshot.savedAt, 'Firebase同期失敗時バックアップ'),
        serializeWorkspaceSnapshot(snapshot),
        'application/json',
      )
      downloadedFirebaseFailureBackupKeysRef.current.add(backupKey)
      if (downloadedFirebaseFailureBackupKeysRef.current.size > 30) {
        const retained = Array.from(downloadedFirebaseFailureBackupKeysRef.current).slice(-20)
        downloadedFirebaseFailureBackupKeysRef.current = new Set(retained)
      }
      return true
    } catch {
      return false
    }
  }, [])

  const updateRemoteSyncPending = useCallback((nextIsPending: boolean) => {
    isRemoteSyncPendingRef.current = nextIsPending
    setIsRemoteSyncPending(nextIsPending)
  }, [])
  const updateRemoteSyncVisible = useCallback((nextIsVisible: boolean) => {
    isRemoteSyncVisibleRef.current = nextIsVisible
    setIsRemoteSyncVisible(nextIsVisible)
  }, [])
  const lastPendingWorkspaceSnapshotWriteAtRef = useRef(0)
  // 直近のユーザー編集(盤面の userInitiated publish)の時点の clean 署名。受動 publish が未保存の編集を clean 化しないための目印(INV-02)。
  const cleanSignatureAtLastUserBoardEditRef = useRef<string | null>(null)
  const [serverAutoBackupSummaries, setServerAutoBackupSummaries] = useState<ServerAutoBackupSummary[]>([])
  const [serverAutoBackupLoading, setServerAutoBackupLoading] = useState(false)
  const [studentHistoryState, setStudentHistoryState] = useState<null | { classroomName: string; entries: Array<{ dateKey: string; count: number }>; loading: boolean }>(null)
  const [workspaceUsers, setWorkspaceUsers, workspaceUsersRef] = useLatestState<WorkspaceUser[]>([])
  const [workspaceClassrooms, setWorkspaceClassrooms, workspaceClassroomsRef] = useLatestState<WorkspaceClassroom[]>([])
  const [developerCloudBackupEnabled, setDeveloperCloudBackupEnabled] = useState(false)
  const [developerCloudBackupFolderName, setDeveloperCloudBackupFolderName] = useState('')
  const [developerCloudBackupStatus, setDeveloperCloudBackupStatus] = useState('個人クラウドへの自動保存は未設定です。')
  const [developerCloudBackupHandle, setDeveloperCloudBackupHandle] = useState<DeveloperCloudBackupDirectoryHandle | null>(null)
  const [developerCloudSyncedAutoBackupKeys, setDeveloperCloudSyncedAutoBackupKeys] = useState<string[]>([])
  const [developerRestoreModalState, setDeveloperRestoreModalState] = useState<DeveloperRestoreModalState | null>(null)
  const [currentUserId, setCurrentUserId, currentUserIdRef] = useLatestState('')
  const [actingClassroomId, setActingClassroomId, actingClassroomIdRef] = useLatestState<string | null>(null)
  // 編集中 state(students 等)が「どの教室から読み込まれたか」を保持する。actingClassroomId と
  // これが一致するときだけ、編集 state を教室文書へ書き込んでよい(本番データ混入防止の不変条件)。
  const loadedEditingClassroomIdRef = useRef<string | null>(null)
  const [bulkTemporarySuspensionReason, setBulkTemporarySuspensionReason] = useState('')
  const [hasCheckedRemoteSession, setHasCheckedRemoteSession] = useState(!isRemoteBackendEnabled)
  const [remoteSessionUserId, setRemoteSessionUserId] = useState<string | null>(null)
  const [remoteLoginEmail, setRemoteLoginEmail] = useState('')
  const [remoteLoginPassword, setRemoteLoginPassword] = useState('')
  const [remoteAuthMessage, setRemoteAuthMessage] = useState('')
  const [isRemoteLoginSubmitting, setIsRemoteLoginSubmitting] = useState(false)
  const [hasHydratedSnapshot, setHasHydratedSnapshot] = useState(false)
  // INV-08: classroomId = このスナップショットを取った教室。別教室を開いた状態では戻さない(utils/classroomScopedUndo)。
  const [undoSnapshot, setUndoSnapshot] = useState<{ label: string; classroomId: string | null; data: AppSnapshotPayload } | null>(null)
  const [submissionAcknowledgements, setSubmissionAcknowledgements] = useState<SubmissionAcknowledgementEntry[]>([])
  // 保護者からの休み連絡(docs/spec-parent-portal.md §0-5・§E-2)。未処理(notifiedAt==null)の全件を購読で持ち、
  // モーダルの一覧は「全件 − 保存待ち − 画面から外した分」で導出する。状態は localStorage に持たない(別端末でも同じになる)。
  const [parentMessageEntries, setParentMessageEntries] = useState<ParentMessageEntry[]>([])
  // 「何もしない」でサーバーへ処理済みを記録できた連絡。購読から外れるまでの一瞬、画面に戻らないようにするだけ。
  const [hiddenParentMessageIds, setHiddenParentMessageIds] = useState<string[]>([])
  // 四択で盤面へ反映済み・**保存待ち**の連絡。盤面を保存できた時点で処理済み(notifiedAt)にする(オーナー確定 2026-09-18)。
  // ref は保存成功のコールバックから最新値を読むため(useLatestState は set と同時に ref も更新する)。
  const [pendingParentAbsenceFinalize, setPendingParentAbsenceFinalize, pendingParentAbsenceFinalizeRef] = useLatestState<PendingParentAbsenceFinalize[]>([])
  // 盤面への一過性コマンド(Issue #46 同型: 盤面が処理結果を返したら必ず消費=null にする)。
  const [parentAbsenceRequest, setParentAbsenceRequest] = useState<ParentAbsenceRequest | null>(null)
  const parentAbsenceRequestIdRef = useRef(0)
  // 四択を処理中の連絡 ID(二重実行防止)。連絡ごとのエラー(盤面にコマが無い等)。
  const [parentAbsenceBusyId, setParentAbsenceBusyId] = useState<string | null>(null)
  const [parentAbsenceErrors, setParentAbsenceErrors] = useState<Record<string, string>>({})
  // モーダルを畳んで左下の入口だけにするか。「あとで(盤面を見る)」と「振替先を今決める」で畳み、新着・配置終了で開き直す。
  const [isParentMessagesModalCollapsed, setIsParentMessagesModalCollapsed] = useState(false)
  // 盤面ツールバー「保護者連絡」の履歴(2026-09-19)。処理済みも含む直近の連絡(読み取りだけ)。未処理の権威は parentMessageEntries のまま。
  const [parentMessageHistoryEntries, setParentMessageHistoryEntries] = useState<ParentMessageEntry[]>([])
  // 「質問・要望」への回答(spec-developer-report §G-5・2026-09-28): 自教室の質問(回答待ち＋回答済み)。購読は下の effect。
  // 自動で開くモーダルは出さない(オーナー確定 2026-09-28)。ボタンの未読バッジと、同じモーダルの履歴タブに出すだけ。
  const [reportAnswerEntries, setReportAnswerEntries] = useState<ReportAnswerEntry[]>([])
  const [isParentContactHistoryOpen, setIsParentContactHistoryOpen] = useState(false)
  const currentUser = useMemo(() => workspaceUsers.find((user) => user.id === currentUserId) ?? null, [currentUserId, workspaceUsers])
  const actingClassroom = useMemo(() => workspaceClassrooms.find((classroom) => classroom.id === actingClassroomId) ?? null, [actingClassroomId, workspaceClassrooms])
  const isActingDevelopmentClassroom = useMemo(() => isDevelopmentClassroom(actingClassroom), [actingClassroom])
  // 確認リストを見る相手(2026-10-15): 開発用教室=全項目・テスト教室=テンプレ関係だけ。検証用教室でなければ null。
  const verificationChecklistAudience = useMemo(() => resolveVerificationChecklistAudience(actingClassroom), [actingClassroom])
  // 操作ログ: 記録先の教室を登録する。未登録の間に起きた操作は記録しない(別教室へ混入させない)。
  // ★useLayoutEffect にする: 盤面(子)の起動時自動処理は useEffect で走り、親の useEffect より先に実行される。
  //   親が useEffect だと最初の自動処理(講師の自己修復など)が教室未登録で捨てられる。layout effect は
  //   ツリー全体で passive effect より先に走るので、盤面の effect 時点で教室が登録済みになる。
  useLayoutEffect(() => {
    setOperationLogClassroomId(actingClassroomId)
    setOperationTraceClassroomId(actingClassroomId)
  }, [actingClassroomId])
  const manualFirebaseSaveStabilityEnabled = useMemo(
    () => isFeatureEnabledForClassroom('manualFirebaseSaveStability', actingClassroom),
    [actingClassroom],
  )
  // 保護者向け固定QR(docs/spec-parent-portal.md §H)。development-only フラグに加えてリモート(Firebase)が要る
  // (発行・連絡はすべて callable / Cloud Functions 経由のため、ローカル環境では入口を出さない)。
  // OFF の教室では QR ボタンも連絡の購読も一切行わない。昇格するときはサーバー側の
  // isParentPortalEnabledForClassroom(functions/src/parentPortal.ts)と同時に変える。
  const parentPortalQrEnabled = useMemo(
    () => isRemoteBackendEnabled && isFeatureEnabledForClassroom('parentPortalQr', actingClassroom),
    [actingClassroom, isRemoteBackendEnabled],
  )
  // 教室の通知購読(QR提出通知・保護者からの休み連絡)は「教室を開いている」ときだけ。開発者画面では止める
  // (shouldSubscribeClassroomNotifications のコメント参照・2026-09-26)。
  const isClassroomNotificationSubscriptionActive = shouldSubscribeClassroomNotifications(screen, currentUser?.role)
  // 購読コールバック内で最新のロール・開発用教室判定を読むための ref(購読を張り直さずに済ませる)。
  const currentUserRoleRef = useRef(currentUser?.role)
  currentUserRoleRef.current = currentUser?.role
  const isActingDevelopmentClassroomRef = useRef(isActingDevelopmentClassroom)
  isActingDevelopmentClassroomRef.current = isActingDevelopmentClassroom
  // 室長の自教室復元の入口(フラグ ＋ リモート有効)。教室取り違え防止の権威は resolveManagerSelfRestoreGuard とサーバーの担当教室判定。
  const managerSelfRestoreEnabled = useMemo(
    () => isRemoteBackendEnabled && isFeatureEnabledForClassroom('managerSelfRestore', actingClassroom),
    [actingClassroom, isRemoteBackendEnabled],
  )
  // 退塾の自動掃除(オーナー確定 2026-09-20 夜・段階導入はレビュー指摘 2026-09-21・docs/spec-basic-data.md §B)。
  // ON の教室だけ (a)盤面の退塾掃除(痕跡の自動削除＋自動保存・ScheduleBoardScreen 側で同じフラグを引く) と
  // (b)高3卒業の退塾日 自動入力(下の effect) が走る。OFF の教室(本番3教室)は従来どおり通常授業の剥がしだけ。
  // ★「退塾生徒」への改名・退塾後の行ロック・削除文言・Excel 取り込みガードはフラグに依らず全教室で有効。
  //   退塾確認モーダルの本文だけは OFF の教室で事実と違うので、このフラグを渡して出し分ける。
  const studentWithdrawAutoSweepEnabled = useMemo(
    () => isFeatureEnabledForClassroom('studentWithdrawAutoSweep', actingClassroom),
    [actingClassroom],
  )
  // Feature B: 開発用教室へ「他教室 × バックアップ時点」を読み込むための候補(サーバー由来)。
  // 旧「他教室コピー」(in-memory 参照)を廃止し、Storage の確定データのみを取り込む方式に置換。
  const [developmentBackupSources, setDevelopmentBackupSources] = useState<DevelopmentClassroomBackupSources>({ backups: [], classrooms: [] })
  const [developmentBackupLoading, setDevelopmentBackupLoading] = useState(false)
  // 室長の自教室復元(docs/spec-save-restore.md §4-1): 直近3日のバックアップ時点と取得中フラグ。
  const [managerSelfRestoreCandidates, setManagerSelfRestoreCandidates] = useState<ManagerSelfRestoreSummary[]>([])
  const [managerSelfRestoreLoading, setManagerSelfRestoreLoading] = useState(false)
  // 取得済み・確認待ちの復元データ。classroomId = 取得した教室(確認時にもう一度 3 者一致を照合する)。
  const [managerSelfRestorePending, setManagerSelfRestorePending] = useState<{ classroomId: string; backupLabel: string; payload: AppSnapshotPayload; confirmation: ManagerSelfRestoreConfirmation } | null>(null)
  const displayRegularLessons = useMemo(() => {
    const templateRows = buildRegularLessonsFromTemplate({
      template: classroomSettings.regularLessonTemplate,
      teachers,
      students,
    })
    return templateRows.length > 0 ? templateRows : regularLessons
  }, [classroomSettings.regularLessonTemplate, regularLessons, students, teachers])
  const isCurrentClassroomTemporarilySuspended = Boolean(actingClassroom?.isTemporarilySuspended)
  const isCurrentClassroomCancelled = actingClassroom?.contractStatus === 'suspended'
  const isCurrentClassroomSuspended = isCurrentClassroomCancelled || isCurrentClassroomTemporarilySuspended
  const areAllContractedClassroomsTemporarilySuspended = useMemo(() => {
    const contractedClassrooms = workspaceClassrooms.filter((classroom) => classroom.contractStatus === 'active')
    if (contractedClassrooms.length === 0) return false
    return contractedClassrooms.every((classroom) => classroom.isTemporarilySuspended)
  }, [workspaceClassrooms])
  const acknowledgeSubmissionEntry = useCallback((id: string) => {
    setSubmissionAcknowledgements((current) => current.filter((entry) => entry.id !== id))
  }, [])
  const acknowledgeAllSubmissions = useCallback(() => {
    setSubmissionAcknowledgements([])
  }, [])
  // モーダルの一覧 = 未処理の全件 − 保存待ち(盤面へ反映済み) − 画面から外した分(サーバーへ処理済みを記録済み)。
  // 保存待ちを捨てれば(教室データの読み直し・復元)、その連絡は自動で一覧へ戻る。
  const parentMessageNotifications = useMemo<ParentMessageNotification[]>(() => {
    const excludedIds = new Set([...pendingParentAbsenceFinalize.map((item) => item.messageId), ...hiddenParentMessageIds])
    // INV-08: 教室を切り替えた直後の 1 レンダーは前の教室の連絡と新しい教室の名簿が同時に見える。開いている教室の連絡だけに絞る。
    const unread = selectUnnotifiedParentMessages(selectParentMessagesForClassroom(parentMessageEntries, actingClassroomId), excludedIds)
    // 生徒名は名簿の現在名を優先する(改名に追従)。
    return mergeParentMessageNotifications([], buildParentMessageNotifications(unread, { students, classroomName: actingClassroom?.name }))
  }, [actingClassroom?.name, actingClassroomId, hiddenParentMessageIds, parentMessageEntries, pendingParentAbsenceFinalize, students])
  // 「保護者連絡」の履歴の行。未確認の集合は上のモーダルの一覧と同じ除外条件(保存待ち・hidden)で決まる。教室の絞り込みも同じ(INV-08)。
  const parentContactHistoryRows = useMemo<ParentContactHistoryRow[]>(() => buildParentContactHistory(
    selectParentMessagesForClassroom(mergeParentMessageEntries(parentMessageEntries, parentMessageHistoryEntries), actingClassroomId),
    { students, pendingIds: new Set(pendingParentAbsenceFinalize.map((item) => item.messageId)), hiddenIds: new Set(hiddenParentMessageIds) },
  ), [actingClassroomId, hiddenParentMessageIds, parentMessageEntries, parentMessageHistoryEntries, pendingParentAbsenceFinalize, students])
  const openParentContactHistory = useCallback(() => setIsParentContactHistoryOpen(true), [])
  // 質問・要望の履歴(自教室だけ・新しい順)と未読の回答件数(盤面ツールバー「質問・要望」のバッジ)。教室分離は doc の classroomId でも守る(INV-08)。
  const reportAnswers = useMemo(() => sortReportAnswerEntries(selectReportAnswersForClassroom(reportAnswerEntries, actingClassroomId)), [actingClassroomId, reportAnswerEntries])
  const unreadReportAnswerCount = useMemo(() => countUnreadReportAnswers(reportAnswers), [reportAnswers])
  // 既読(「確認しました」)をサーバーへ記録してよいか。開発者が本番教室を開いて読んだだけで既読にすると、室長のバッジが消えて届かない
  // (QR 提出通知の shouldRecordSubmissionNotified と同じ判断・オーナー決定 2026-09-26)。記録できないときはボタン自体を出さない。
  const canMarkReportAnswersRead = shouldRecordSubmissionNotified(currentUser?.role, isActingDevelopmentClassroom)
  const handleMarkReportAnswersRead = useCallback((reportIds: string[]) => {
    const classroomId = actingClassroomId
    if (!classroomId || reportIds.length === 0) return
    if (!shouldRecordSubmissionNotified(currentUserRoleRef.current, isActingDevelopmentClassroomRef.current)) return
    recordOperationTrace('navigation', `質問・要望の回答を確認 ${reportIds.length}件`)
    void markReportAnswersReadViaFunction({ classroomId, reportIds })
      .catch((error) => console.warn('[reportAnswers] mark read failed', error instanceof Error ? error.message : String(error)))
  }, [actingClassroomId])
  // 未確認の行を押したら履歴を閉じ、休み連絡のモーダルを開く(処理は既存の四択 1 本のまま)。
  // ★モーダルに出せる連絡が無い(2 本の購読の配信ずれ等)ときは履歴を閉じない(押したら何も出ずに履歴だけ消える、を作らない)。
  // ★振替先を選んでいる最中は開かない(モーダルが盤面を覆って席を選べなくなる。v1.5.550 の自動で開かない設計と同じ)。
  const openParentMessagesFromHistory = useCallback(() => {
    if (parentMessageNotifications.length === 0 || isParentAbsencePlacementActiveRef.current) return
    setIsParentContactHistoryOpen(false)
    setIsParentMessagesModalCollapsed(false)
  }, [parentMessageNotifications.length])
  // 新しい連絡が増えたらモーダルを開き直す。ただし「振替先を今決める」の配置中は盤面操作を遮らないよう開かない
  // (左下の入口の件数だけ増える。配置が終わったら handleParentAbsencePlacementSettled が開く)。
  const knownParentMessageIdsRef = useRef<Set<string>>(new Set())
  const isParentAbsencePlacementActiveRef = useRef(false)
  useEffect(() => {
    const known = knownParentMessageIdsRef.current
    const hasNew = parentMessageNotifications.some((entry) => !known.has(entry.id))
    knownParentMessageIdsRef.current = new Set(parentMessageNotifications.map((entry) => entry.id))
    if (hasNew && !isParentAbsencePlacementActiveRef.current) setIsParentMessagesModalCollapsed(false)
  }, [parentMessageNotifications])
  // 盤面以外の画面で四択が押されたときに盤面へ移るための入口(navigateClassroomScreen はこの下で定義されるので ref 経由)。
  const navigateClassroomScreenRef = useRef<(nextScreen: ClassroomScreen) => void>(() => {})
  const setParentAbsenceError = useCallback((messageId: string, message: string) => {
    setParentAbsenceErrors((current) => {
      if (!message) {
        if (!(messageId in current)) return current
        const next = { ...current }
        delete next[messageId]
        return next
      }
      return { ...current, [messageId]: message }
    })
  }, [])
  // 教室切替・フラグ OFF・ログアウトで休み連絡の状態をすべて捨てる(前の教室の生徒名・保存待ちを次の教室へ持ち越さない・INV-08)。
  const resetParentAbsenceNoticeState = useCallback(() => {
    setParentMessageEntries([])
    setParentMessageHistoryEntries([])
    setIsParentContactHistoryOpen(false)
    setHiddenParentMessageIds([])
    setPendingParentAbsenceFinalize([])
    setParentAbsenceRequest(null)
    setParentAbsenceBusyId(null)
    setParentAbsenceErrors({})
    setIsParentMessagesModalCollapsed(false)
    isParentAbsencePlacementActiveRef.current = false
    knownParentMessageIdsRef.current = new Set()
  }, [setPendingParentAbsenceFinalize])
  // 四択が押された。'manual'(何もしない)はその場でサーバーへ処理済みを記録する。盤面を変える 3 種は盤面へ一過性コマンドを送り、
  // 結果(handleParentAbsenceRequestProcessed)を待つ。★ここで 'notified' を送らない(盤面を保存できた時点で送る)。
  const handleParentAbsenceChoice = useCallback((notification: ParentMessageNotification, resolution: ParentAbsenceResolution) => {
    const classroomId = actingClassroomIdRef.current
    if (!classroomId || parentAbsenceBusyId !== null) return
    setParentAbsenceError(notification.id, '')
    setParentAbsenceBusyId(notification.id)
    if (resolution === 'manual') {
      void (async () => {
        try {
          await markParentMessagesNotifiedViaFunction({ classroomId, messageIds: [notification.id], stage: 'notified', resolution: 'manual' })
          setHiddenParentMessageIds((current) => (current.includes(notification.id) ? current : [...current, notification.id]))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          setParentAbsenceError(notification.id, `処理済みにできませんでした: ${message} 通信状態を確認して、もう一度お試しください。`)
        } finally {
          setParentAbsenceBusyId(null)
        }
      })()
      return
    }
    if (screenRef.current !== 'board') navigateClassroomScreenRef.current('board')
    parentAbsenceRequestIdRef.current += 1
    setParentAbsenceRequest({
      requestId: parentAbsenceRequestIdRef.current,
      messageId: notification.id,
      studentId: notification.studentId,
      dateKey: notification.absence.dateKey,
      slotNumber: notification.absence.slotNumber,
      subject: notification.absence.subject,
      action: resolution,
      lessonKind: notification.absence.lessonKind,
    })
  }, [actingClassroomIdRef, parentAbsenceBusyId, screenRef, setParentAbsenceError])
  // 盤面が一過性コマンドを処理し終えた。成功なら「保存待ち」に積み、保護者ページ向けに acknowledged を記録する。
  // 失敗(盤面にコマが無い等)なら盤面は何も変わっていないので、理由をその連絡に出して室長に選び直してもらう。
  const handleParentAbsenceRequestProcessed = useCallback((result: ParentAbsenceRequestResult) => {
    setParentAbsenceRequest((current) => consumeParentAbsenceRequest(current, result.requestId))
    setParentAbsenceBusyId(null)
    if (!result.ok) {
      setParentAbsenceError(result.messageId, result.message)
      setIsParentMessagesModalCollapsed(false)
      return
    }
    const classroomId = actingClassroomIdRef.current
    if (!classroomId) return
    setPendingParentAbsenceFinalize((current) => addPendingParentAbsenceFinalize(current, { messageId: result.messageId, classroomId, processedAt: new Date().toISOString(), studentId: result.studentId, dateKey: result.dateKey, slotNumber: result.slotNumber, ...(result.lessonKind ? { lessonKind: result.lessonKind } : {}) }))
    if (result.action === 'makeup-now') {
      // 振替先の空席を盤面で選ぶので、モーダルは畳んで左下の入口だけにする。
      isParentAbsencePlacementActiveRef.current = true
      setIsParentMessagesModalCollapsed(true)
    }
    // 「教室確認済」の記録は失敗しても盤面の処理は有効(保存成功時の 'notified' が acknowledgedAt も埋める)。
    void markParentMessagesNotifiedViaFunction({ classroomId, messageIds: [result.messageId], stage: 'acknowledged', resolution: result.action })
      .catch((error) => console.warn('[parentMessages] acknowledge failed', error instanceof Error ? error.message : String(error)))
  }, [actingClassroomIdRef, setParentAbsenceError, setPendingParentAbsenceFinalize])
  // ★退塾スイープの「依頼キュー」は撤去した(オーナー確定 2026-09-20 夜)。退塾ボタンだけでなく**日付入力での退塾日**も
  //   同じ消去を走らせる仕様になったため、盤面側が「退塾日を過ぎているのに痕跡が残る生徒」を検出する方式へ一般化した
  //   (collectStudentWithdrawSweepTargets)。命令を運ぶ state を残すと二重経路になるので復活させない。
  // 盤面が一定時間内に結果を返さなかった(盤面が開けない等)ときの保険。コマンドを捨てて選び直せるようにする。
  useEffect(() => {
    if (!parentAbsenceRequest) return
    const request = parentAbsenceRequest
    const timeoutId = window.setTimeout(() => {
      setParentAbsenceRequest((current) => consumeParentAbsenceRequest(current, request.requestId))
      setParentAbsenceBusyId((current) => (current === request.messageId ? null : current))
      setParentAbsenceError(request.messageId, '盤面で処理できませんでした。盤面を開いてから、もう一度選んでください。')
    }, 8000)
    return () => window.clearTimeout(timeoutId)
  }, [parentAbsenceRequest, setParentAbsenceError])
  // --- 確認リストの「準備する」(2026-11-06 オーナー選択「案 C(段階導入)」・spec-developer-report §E-2-4・計画 docs/plan-2026-11-06-checklist-auto-prep.md) ---
  // パネル(検証用教室だけでマウント)→ ここで一過性リクエスト checklistPrepRequest を立てる → コマ表の effect が 1 回だけ処理して結果を返す →
  // requestId で消費(null)して、待っているパネルの Promise を解く(Issue #46 同型・parentAbsenceRequest と同じ作法)。保存はしない(「保存」を押してもらう)。
  const [checklistPrepRequest, setChecklistPrepRequest] = useState<ChecklistPrepRequest | null>(null)
  const checklistPrepRequestIdRef = useRef(0)
  // 結果待ちのパネル(同時に 1 件だけ)。保険タイマーもここで持ち、結果・タイムアウト・取りやめのどれか 1 回で解く。
  // boardApplied: コマ表が盤面を当てた(テンプレ保存の段が残っている)。以後のタイムアウト・取りやめ・差し替えの文は「盤面には置きましたが…」(I-2)。
  const checklistPrepPendingRef = useRef<{ requestId: number; resolve: (result: ChecklistPrepResult) => void; timeoutId: number; boardApplied?: { kind: 'prep' | 'cleanup'; summary?: string } } | null>(null)
  const settleChecklistPrep = useCallback((requestId: number, result: ChecklistPrepResult) => {
    const pending = checklistPrepPendingRef.current
    if (!pending || pending.requestId !== requestId) return
    checklistPrepPendingRef.current = null
    window.clearTimeout(pending.timeoutId)
    pending.resolve(result)
  }, [])
  const cancelChecklistPrep = useCallback((message: string) => {
    setChecklistPrepRequest(null)
    const pending = checklistPrepPendingRef.current
    if (pending) settleChecklistPrep(pending.requestId, { ok: false, message: resolveChecklistPrepAbortMessage('cancelled', message, pending.boardApplied ?? null) })
  }, [settleChecklistPrep])
  // 保険タイマー(盤面が一定時間内に結果を返さなかったらリクエストを捨てて失敗で返す)。盤面を当てた後は延ばして張り直す(handleChecklistPrepRequestProgress)。
  const armChecklistPrepTimeout = useCallback((requestId: number, ms: number) => window.setTimeout(() => {
    setChecklistPrepRequest((current) => consumeChecklistPrepRequest(current, requestId))
    const pending = checklistPrepPendingRef.current
    if (pending && pending.requestId === requestId) settleChecklistPrep(requestId, { ok: false, message: resolveChecklistPrepAbortMessage('timeout', CHECKLIST_PREP_TIMEOUT_MESSAGE, pending.boardApplied ?? null) })
  }, ms), [settleChecklistPrep])
  // 「準備する」と「後片づけ」(kind: 'cleanup'・§E-2-4-2 決定 4)の共通の入口。同じ待ち合わせ・同じ保険タイマー・同じ取りやめ(教室切り替え・boardMountKey)。
  // 呼ぶ側が先に検証用教室かを確かめる(二重のガード)。
  const startChecklistPrepRequest = useCallback((itemId: string, kind: 'prep' | 'cleanup'): Promise<ChecklistPrepResult> => {
    const previous = checklistPrepPendingRef.current
    if (previous) settleChecklistPrep(previous.requestId, { ok: false, message: resolveChecklistPrepAbortMessage('superseded', CHECKLIST_PREP_SUPERSEDED_MESSAGE, previous.boardApplied ?? null) })
    // 準備はコマ表の上で行う。別の画面ならコマ表へ移る(コマ表がマウントされた最初のレンダーで effect が処理する)。
    if (screenRef.current !== 'board') navigateClassroomScreenRef.current('board')
    checklistPrepRequestIdRef.current += 1
    const requestId = checklistPrepRequestIdRef.current
    return new Promise<ChecklistPrepResult>((resolve) => {
      const timeoutId = armChecklistPrepTimeout(requestId, CHECKLIST_PREP_TIMEOUT_MS)
      checklistPrepPendingRef.current = { requestId, resolve, timeoutId }
      // 押した教室を載せる(コマ表は自分の教室と違うリクエストを処理しない・下の取りやめ effect より先にコマ表が走っても前の教室へ置かない・INV-08)。
      setChecklistPrepRequest({ requestId, itemId, classroomId: actingClassroomId, kind })
    })
  }, [actingClassroomId, armChecklistPrepTimeout, screenRef, settleChecklistPrep])
  const handleChecklistPrepare = useCallback((itemId: string): Promise<ChecklistPrepResult> => {
    // 二重のガード(パネルは検証用教室だけでマウント・コマ表も開いている教室で断る)。名簿へ足す前に断る(本番 3 校の名簿に確認用の生徒を足さない)。
    if (!isActingDevelopmentClassroom) return Promise.resolve({ ok: false, message: CHECKLIST_PREP_NOT_VERIFICATION_MESSAGE })
    // 第 2 段(§E-2-4-2 決定 3): テンプレへ登録する項目は、確認用の生徒を名簿へ足してからリクエストを立てる(同じレンダーでコマ表が足した名簿を受け取る)。
    // 足す人数はどの曜日・時限に当たっても足りる数(同じ曜日・時限に既に居る確認用の生徒は使わない・INV-12)。名簿から消さない(使い回す)。
    // id は基本データ画面の生徒追加と同じ作り方(createNextManagedId)。
    let added: StudentRow[] = []
    if (checklistPrepNeedsTemplate(itemId)) {
      // 教室データの読み込みが済む前は名簿へ足さない(読み込み前の名簿=前の教室の名簿へ足して次の教室の保存に載せない・INV-08・M-6)。
      if (loadedEditingClassroomIdRef.current !== actingClassroomId) return Promise.resolve({ ok: false, message: CHECKLIST_PREP_NOT_LOADED_MESSAGE })
      const ensured = ensureChecklistPrepStudents(studentsRef.current, resolveChecklistPrepStudentCount(classroomSettingsRef.current.regularLessonTemplate, studentsRef.current, CHECKLIST_PREP_TEMPLATE_STUDENT_COUNT[itemId]), {
        todayKey: getJstTodayDateKey(),
        createId: (taken) => createNextManagedId('student', [...taken]),
      })
      if (ensured.added.length > 0) setStudents(ensured.students)
      added = ensured.added
    }
    // 足したあとで断られても名簿は変わっているので、結果の文に足したことを書く(「何も変えていません」と言わない・M-2)。
    return startChecklistPrepRequest(itemId, 'prep').then((result) => annotateChecklistPrepResultWithAddedStudents(result, added))
  }, [actingClassroomId, classroomSettingsRef, isActingDevelopmentClassroom, setStudents, startChecklistPrepRequest, studentsRef])
  // 「後片づけ」(§E-2-4-2 決定 4): 盤面の「確認用」・準備の印の講師・テンプレの確認用の生徒の登録だけをコマ表が消してテンプレを保存する。
  const handleChecklistCleanup = useCallback((): Promise<ChecklistPrepResult> => {
    if (!isActingDevelopmentClassroom) return Promise.resolve({ ok: false, message: CHECKLIST_PREP_CLEANUP_NOT_VERIFICATION_MESSAGE })
    return startChecklistPrepRequest('', 'cleanup')
  }, [isActingDevelopmentClassroom, startChecklistPrepRequest])
  // コマ表が盤面を当てた(テンプレ保存の段が残る・I-2): 保険タイマーを延ばし、以後の取りやめの文を「盤面には置きましたが…」に切り替える。
  const handleChecklistPrepRequestProgress = useCallback((progress: ChecklistPrepRequestProgress) => {
    const pending = checklistPrepPendingRef.current
    if (!pending || pending.requestId !== progress.requestId) return
    window.clearTimeout(pending.timeoutId)
    // 第 4 段(§6): 段を続ける準備は「ここまでに行ったこと」(テンプレの保存を含む)も持ち、取りやめ・タイムアウトの文に使う。
    pending.boardApplied = { kind: progress.kind, ...(progress.summary ? { summary: progress.summary } : {}) }
    pending.timeoutId = armChecklistPrepTimeout(progress.requestId, CHECKLIST_PREP_TEMPLATE_PHASE_TIMEOUT_MS)
  }, [armChecklistPrepTimeout])
  const handleChecklistPrepRequestProcessed = useCallback((result: ChecklistPrepRequestResult) => {
    setChecklistPrepRequest((current) => consumeChecklistPrepRequest(current, result.requestId))
    // facts(第119版・2026-11-07): 項目の文に差し込む準備の事実(いつ・どの机・誰)もパネルまで運ぶ。
    settleChecklistPrep(result.requestId, { ok: result.ok, message: result.message, ...(result.facts ? { facts: result.facts } : {}) })
  }, [settleChecklistPrep])
  // 「振替先を今決める」の配置が終わった(配置した/キャンセルした)。残りの連絡があればモーダルを開き直す。
  const handleParentAbsencePlacementSettled = useCallback(() => {
    isParentAbsencePlacementActiveRef.current = false
    setIsParentMessagesModalCollapsed(false)
  }, [])
  // 盤面の保存に成功した。その保存に含まれる「保存待ち」の連絡を処理済み(notifiedAt)にする。
  // ★callable は 1 回 50 件までなので分割する。失敗した分は保存待ちへ戻し、次の保存で再送する。
  // ★処理済みにするのは、**保存した盤面に休みの記録(休み/振無休)が実在する**連絡だけ(hasParentAbsenceRecord)。
  //   四択のあと保存までに盤面の「元に戻す」や休み解除で記録が消えていたら、処理済みにせず保存待ちからも外す = 一覧へ戻る。
  const finalizeParentAbsenceNoticesAfterSave = useCallback((savedClassroomId: string, snapshotSavedAt: string, savedPayload: AppSnapshotPayload) => {
    const pendingBefore = pendingParentAbsenceFinalizeRef.current
    const { toFinalize, returned, remaining } = splitPendingParentAbsenceFinalize(pendingBefore, {
      classroomId: savedClassroomId,
      snapshotSavedAt,
      isRecordedInSavedBoard: (item) => hasParentAbsenceRecord({ weeks: savedPayload.boardState?.weeks, students: savedPayload.students, studentId: item.studentId, dateKey: item.dateKey, slotNumber: item.slotNumber, lessonKind: item.lessonKind }),
    })
    if (toFinalize.length === 0 && returned.length === 0) return
    setPendingParentAbsenceFinalize(remaining)
    if (returned.length > 0) setIsParentMessagesModalCollapsed(false)
    if (toFinalize.length === 0) return
    // 購読から外れるまでの一瞬、一覧へ戻らないようにする。
    setHiddenParentMessageIds((current) => Array.from(new Set([...current, ...toFinalize])))
    void (async () => {
      for (const chunk of chunkParentMessageIds(toFinalize)) {
        try {
          await markParentMessagesNotifiedViaFunction({ classroomId: savedClassroomId, messageIds: chunk, stage: 'notified' })
        } catch (error) {
          console.warn('[parentMessages] finalize failed', error instanceof Error ? error.message : String(error))
          const failed = new Set(chunk)
          setPendingParentAbsenceFinalize((current) => pendingBefore.filter((item) => failed.has(item.messageId)).reduce(addPendingParentAbsenceFinalize, current))
          setHiddenParentMessageIds((current) => current.filter((id) => !failed.has(id)))
        }
      }
    })()
  }, [pendingParentAbsenceFinalizeRef, setPendingParentAbsenceFinalize])
  // queueFirebaseWorkspaceSync(保存の成功点)から最新版を呼ぶための ref。
  const finalizeParentAbsenceNoticesAfterSaveRef = useRef(finalizeParentAbsenceNoticesAfterSave)
  useEffect(() => {
    finalizeParentAbsenceNoticesAfterSaveRef.current = finalizeParentAbsenceNoticesAfterSave
  }, [finalizeParentAbsenceNoticesAfterSave])
  // 基本データ画面から呼ぶ保護者用トークンの発行/失効(callable の薄い包み)。workspaceKey は wrapper が注入する。
  // 画面側は「教室が選ばれていない」を知らないので、ここで日本語のエラーにして投げ返す。
  const issueParentPortalToken = useCallback(async (studentId: string, options: { reissue: boolean }) => {
    const classroomId = actingClassroomIdRef.current
    if (!classroomId) throw new Error('教室が選択されていません。')
    const result = await issueStudentPortalTokenViaFunction({ classroomId, studentId, reissue: options.reissue })
    return { token: result.token }
  }, [actingClassroomIdRef])
  const revokeParentPortalToken = useCallback(async (studentId: string, reason: 'studentDeleted') => {
    const classroomId = actingClassroomIdRef.current
    if (!classroomId) return
    await revokeStudentPortalTokenViaFunction({ classroomId, studentId, reason })
  }, [actingClassroomIdRef])
  // 開発用教室の「確認リスト」パネルの送信口。submitDeveloperReport はこの下で定義されるため、
  // ref 越しに呼ぶ(識別子は安定させ、パネルの再描画を増やさない)。本番教室ではパネル自体を描画しない。
  const submitDeveloperReportRef = useRef<((input: { source: DeveloperReportSource; category: DeveloperReportCategory; note: unknown; scheduleContext?: DeveloperReportScheduleContext; attachments?: DeveloperReportAttachment[] }) => Promise<DeveloperReportSubmitResult>) | null>(null)
  const submitVerificationChecklistNote = useCallback(async (note: string, attachments?: DeveloperReportAttachment[]): Promise<DeveloperReportSubmitResult> => {
    const submit = submitDeveloperReportRef.current
    if (!submit) return { ok: false as const, error: '送信の準備ができていません。' }
    // 添付画像(確認リストのスクリーンショット・2026-10-14)は本文と同じ 1 通に載せる(別の経路は作らない)。
    return submit({ source: 'board', category: 'request', note, attachments })
  }, [])
  // 確認リストの「どの教室で確認済みか」(2026-11-03 オーナー指示): 開発用教室・テスト教室から送られた今の版の送信を読む(読み取り専用の Cloud Function)。
  const loadVerificationChecklistSharedResults = useCallback(async () => {
    if (!actingClassroomId) return []
    return listVerificationChecklistResultsViaFunction({ classroomId: actingClassroomId, version: VERIFICATION_CHECKLIST.version })
  }, [actingClassroomId])
  // 確認リストの文面の `{{student:<生徒ID>}}` を、開いている教室(開発用教室)の生徒データの名前にする
  // (2026-10-10 オーナー指示「開発用教室は名前を見ていいので、確認リストに生徒名を表示して」)。ソースに実名は置かない。
  const resolveVerificationChecklistStudentName = useCallback((studentId: string) => {
    const student = students.find((row) => row.id === studentId)
    return student ? (student.displayName || student.name) : null
  }, [students])
  // detachedOverlay = 別タブへ描く中身(「質問・要望」の別タブ・2026-10-29)。どの画面でも同じ位置に置き、画面を移っても描き続ける。
  const renderWithSubmissionAcknowledgement = useCallback((content: ReactNode, detachedOverlay: ReactNode = null) => {
    // A1: 版数衝突(別端末が先に更新)で停止中は、全画面共通の警告バナーで再読み込みを促す。
    const staleConflictBanner = hasRemoteStaleConflict ? (
      <div className="remote-stale-conflict-banner" role="alert" data-testid="remote-stale-conflict-banner">
        <span className="remote-stale-conflict-banner-text">
          別の端末で更新されたため保存を止めました（内容はダウンロード済み）。再読み込みしてください。
        </span>
        <button
          type="button"
          className="primary-button"
          onClick={() => window.location.reload()}
          data-testid="remote-stale-conflict-reload"
        >
          再読み込み
        </button>
      </div>
    ) : null

    // C1: 遅延読み込み画面(配布/開発者/請求/バックアップ復元)の解決待ちを Suspense で受ける。
    const suspendedContent = <Suspense fallback={<ScreenLoadingFallback />}>{content}</Suspense>

    // 開発用教室だけの確認リスト(2026-09-12)。本番教室では isActingDevelopmentClassroom が false なので
    // VerificationChecklistPanel を一切マウントしない(source-scan テストで固定)。画面分岐の外側に置き、
    // 盤面・基本データ・開発者画面など全画面の最前面に出す。
    const verificationChecklistPanel = isActingDevelopmentClassroom ? (
      <VerificationChecklistPanel
        key={actingClassroomId ?? 'none'}
        classroomId={actingClassroomId}
        classroomName={actingClassroom?.name}
        audience={verificationChecklistAudience ?? 'sandbox'}
        onSubmitNote={submitVerificationChecklistNote}
        loadSharedResults={loadVerificationChecklistSharedResults}
        resolveStudentName={resolveVerificationChecklistStudentName}
        onPrepare={handleChecklistPrepare}
        onCleanup={handleChecklistCleanup}
        onCaptureTab={canCaptureBrowserTab(typeof navigator !== 'undefined' ? navigator.mediaDevices : null) ? captureBrowserTabFromView : undefined}
      />
    ) : null

    if (submissionAcknowledgements.length === 0 && parentMessageNotifications.length === 0 && !isParentContactHistoryOpen && !staleConflictBanner) return <>{suspendedContent}{verificationChecklistPanel}{detachedOverlay}</>

    return (
      <>
        {suspendedContent}
        {verificationChecklistPanel}
        {detachedOverlay}
        {staleConflictBanner}
        {submissionAcknowledgements.length > 0 && (
        <div className="submission-acknowledgement-overlay" role="presentation">
          <div
            className="submission-acknowledgement-modal"
            role="dialog"
            aria-modal="true"
            aria-label="QR提出通知"
            data-testid="submission-acknowledgement-modal"
          >
            <div className="submission-acknowledgement-kicker">
              QR提出通知{submissionAcknowledgements.length > 1 ? `（${submissionAcknowledgements.length}件）` : ''}
            </div>
            <ul className="submission-acknowledgement-list">
              {submissionAcknowledgements.map((entry) => (
                <li key={entry.id} className="submission-acknowledgement-item" data-testid="submission-acknowledgement-item">
                  <button
                    type="button"
                    className="submission-acknowledgement-dismiss"
                    onClick={() => acknowledgeSubmissionEntry(entry.id)}
                    aria-label={`${entry.personName} の通知を消す`}
                    data-testid="submission-acknowledgement-dismiss"
                  >
                    ×
                  </button>
                  <div className="submission-acknowledgement-item-classroom">{entry.classroomName}</div>
                  <p className="submission-acknowledgement-message">
                    {entry.personType === 'student' ? '生徒' : '講師'}
                    {' '}
                    <strong>{entry.personName}</strong>
                    {' '}
                    が
                    {' '}
                    <strong>{entry.sessionLabel}</strong>
                    の QR 提出を完了しました。
                  </p>
                </li>
              ))}
            </ul>
            <div className="submission-acknowledgement-actions">
              <button type="button" className="primary-button" onClick={acknowledgeAllSubmissions} data-testid="submission-acknowledgement-confirm">
                すべて確認
              </button>
            </div>
          </div>
        </div>
        )}
        {/* 保護者からの休み連絡(docs/spec-parent-portal.md §0-5・§E-2)。QR提出通知と同じ overlay 構造を流用するので、
            両方同時に来たときは後ろ(こちら)が手前に重なる。件数 0 のときは何も描かない(モーダル側で null)。 */}
        <ParentMessagesModal
          notifications={parentMessageNotifications}
          collapsed={isParentMessagesModalCollapsed}
          busyId={parentAbsenceBusyId}
          errors={parentAbsenceErrors}
          onChoose={handleParentAbsenceChoice}
          onCollapse={() => setIsParentMessagesModalCollapsed(true)}
          onExpand={() => setIsParentMessagesModalCollapsed(false)}
        />
        {isParentContactHistoryOpen ? (
          <ParentContactHistoryModal rows={parentContactHistoryRows} onOpenUnconfirmed={openParentMessagesFromHistory} onClose={() => setIsParentContactHistoryOpen(false)} />
        ) : null}
      </>
    )
  }, [acknowledgeAllSubmissions, acknowledgeSubmissionEntry, submissionAcknowledgements, hasRemoteStaleConflict, actingClassroom, actingClassroomId, isActingDevelopmentClassroom, submitVerificationChecklistNote, loadVerificationChecklistSharedResults, resolveVerificationChecklistStudentName, parentMessageNotifications, isParentMessagesModalCollapsed, parentAbsenceBusyId, parentAbsenceErrors, handleParentAbsenceChoice, isParentContactHistoryOpen, parentContactHistoryRows, openParentMessagesFromHistory])

  const buildWorkspaceSnapshot = useCallback((savedAt: string): WorkspaceSnapshot => {
    const latestScreen = screenRef.current
    const latestManagers = managersRef.current
    const latestTeachers = teachersRef.current
    const latestStudents = studentsRef.current
    const latestRegularLessons = regularLessonsRef.current
    const latestGroupLessons = groupLessonsRef.current
    const latestSpecialSessions = specialSessionsRef.current
    const latestAutoAssignRules = autoAssignRulesRef.current
    const latestPairConstraints = pairConstraintsRef.current
    const latestClassroomSettings = classroomSettingsRef.current
    const latestBoardState = boardStateRef.current
    const latestWorkspaceUsers = workspaceUsersRef.current
    const latestWorkspaceClassrooms = workspaceClassroomsRef.current
    return {
      schemaVersion: 1,
      savedAt,
      developerCloudBackupEnabled,
      developerCloudBackupFolderName,
      developerCloudSyncedAutoBackupKeys,
      currentUserId,
      actingClassroomId,
      users: latestWorkspaceUsers,
      classrooms: latestWorkspaceClassrooms.map((classroom) => {
        // 編集 state はその教室から読み込んだものでなければ書き込まない(本番データ混入防止)。
        if (!shouldInjectEditingStateIntoClassroom(classroom.id, actingClassroomId, loadedEditingClassroomIdRef.current)) return classroom
        return {
          ...classroom,
          data: buildClassroomSnapshotPayload({
            screen: latestScreen === 'developer' ? 'board' : latestScreen,
            classroomSettings: latestClassroomSettings,
            managers: latestManagers,
            teachers: latestTeachers,
            students: latestStudents,
            regularLessons: latestRegularLessons,
            groupLessons: latestGroupLessons,
            specialSessions: latestSpecialSessions,
            autoAssignRules: latestAutoAssignRules,
            pairConstraints: latestPairConstraints,
            boardState: latestBoardState,
          }),
        }
      }),
    }
  }, [actingClassroomId, currentUserId, developerCloudBackupEnabled, developerCloudBackupFolderName, developerCloudSyncedAutoBackupKeys, autoAssignRulesRef, boardStateRef, classroomSettingsRef, groupLessonsRef, managersRef, pairConstraintsRef, regularLessonsRef, screenRef, specialSessionsRef, studentsRef, teachersRef, workspaceClassroomsRef, workspaceUsersRef])

  // 画面の自動巡回（tools/ui-patrol.mjs・docs/test-strategy.md 層 5）の読み口。開発用ビルド かつ ローカルモードだけ。
  // 本番ビルドでは import.meta.env.DEV が false に置き換わり、この if の中身ごと消える（tools/check-dist-dev-hooks.mjs が番人）。
  // 教室 ID は buildWorkspaceSnapshot が編集中の状態を差し込む先（actingClassroomId）と同じものを使う。
  useEffect(() => {
    if (import.meta.env.DEV) {
      if (!shouldInstallUiPatrolHook({ isDevBuild: import.meta.env.DEV, backendEnabled: isFirebaseBackendEnabled() })) return
      return installUiPatrolHook(window, {
        version: 1,
        backendMode: 'local',
        appVersion: __APP_VERSION__,
        readClassroom: () => pickUiPatrolClassroom(buildWorkspaceSnapshot(new Date().toISOString()), actingClassroomId),
      })
    }
  }, [actingClassroomId, buildWorkspaceSnapshot])

  const blazeFreeTierEstimate = useMemo<BlazeFreeTierEstimate | null>(() => {
    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
    const currentClassroomCount = snapshot.classrooms.length
    const currentWorkspaceDailyBytes = measureUtf8Bytes(serializeWorkspaceSnapshot(snapshot))
    if (currentClassroomCount === 0) {
      return {
        currentClassroomCount: 0,
        currentWorkspaceDailyBytes,
        currentWorkspaceRetentionBytes: 0,
        currentWorkspaceUsageRate: 0,
        currentWorkspaceMaxRetentionDays: 0,
        estimatedAverageClassroomBytes: 0,
        estimatedReferenceDailyBytes: 0,
        estimatedReferenceRetentionBytes: 0,
        estimatedReferenceUsageRate: 0,
        estimatedReferenceMaxRetentionDays: 0,
        referenceClassroomCount: BLAZE_STORAGE_REFERENCE_CLASSROOM_COUNT,
        estimatedRetainedBackupCount: SERVER_AUTO_BACKUP_ESTIMATED_RETAINED_COUNT,
        freeTierStorageBytes: BLAZE_STORAGE_FREE_TIER_BYTES,
      }
    }

    const developerUsers = snapshot.users.filter((user) => user.role === 'developer')
    const fixedSnapshot: WorkspaceSnapshot = {
      ...snapshot,
      currentUserId: developerUsers.some((user) => user.id === snapshot.currentUserId)
        ? snapshot.currentUserId
        : (developerUsers[0]?.id ?? ''),
      actingClassroomId: null,
      classrooms: [],
      users: developerUsers,
    }
    const fixedSnapshotBytes = measureUtf8Bytes(serializeWorkspaceSnapshot(fixedSnapshot))
    const classroomManagerUsers = snapshot.classrooms.flatMap((classroom) => {
      const manager = snapshot.users.find((user) => user.role === 'manager' && user.id === classroom.managerUserId)
      return manager ? [manager] : []
    })
    const totalClassroomBytes = snapshot.classrooms.reduce((sum, classroom) => sum + measureJsonBytes(classroom), 0)
    const totalManagerBytes = classroomManagerUsers.reduce((sum, user) => sum + measureJsonBytes(user), 0)
    const estimatedAverageClassroomBytes = Math.max(1, Math.round((totalClassroomBytes + totalManagerBytes) / currentClassroomCount))
    const estimateDailyBytes = (classroomCount: number) => fixedSnapshotBytes + estimatedAverageClassroomBytes * Math.max(0, classroomCount)

    const currentWorkspaceRetentionBytes = currentWorkspaceDailyBytes * SERVER_AUTO_BACKUP_ESTIMATED_RETAINED_COUNT
    const estimatedReferenceDailyBytes = estimateDailyBytes(BLAZE_STORAGE_REFERENCE_CLASSROOM_COUNT)
    const estimatedReferenceRetentionBytes = estimatedReferenceDailyBytes * SERVER_AUTO_BACKUP_ESTIMATED_RETAINED_COUNT

    return {
      currentClassroomCount,
      currentWorkspaceDailyBytes,
      currentWorkspaceRetentionBytes,
      currentWorkspaceUsageRate: currentWorkspaceRetentionBytes / BLAZE_STORAGE_FREE_TIER_BYTES * 100,
      currentWorkspaceMaxRetentionDays: Math.floor(BLAZE_STORAGE_FREE_TIER_BYTES / currentWorkspaceDailyBytes),
      estimatedAverageClassroomBytes,
      estimatedReferenceDailyBytes,
      estimatedReferenceRetentionBytes,
      estimatedReferenceUsageRate: estimatedReferenceRetentionBytes / BLAZE_STORAGE_FREE_TIER_BYTES * 100,
      estimatedReferenceMaxRetentionDays: Math.floor(BLAZE_STORAGE_FREE_TIER_BYTES / estimatedReferenceDailyBytes),
      referenceClassroomCount: BLAZE_STORAGE_REFERENCE_CLASSROOM_COUNT,
      estimatedRetainedBackupCount: SERVER_AUTO_BACKUP_ESTIMATED_RETAINED_COUNT,
      freeTierStorageBytes: BLAZE_STORAGE_FREE_TIER_BYTES,
    }
  }, [buildWorkspaceSnapshot])

  const queueRemoteWorkspaceClassroomUpdate = useCallback((params: {
    classroomId: string
    classroomName: string
    managerName: string
    managerEmail: string
    contractStatus: WorkspaceClassroom['contractStatus']
    contractStartDate: string
    contractEndDate: string
  }) => {
    if (!isRemoteBackendEnabled) return
    if (!isRemoteAdminAutomationEnabled) return
    if (!params.classroomName.trim() || !params.managerName.trim()) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.managerEmail.trim())) return

    const existingTimeoutId = remoteClassroomUpdateTimeoutsRef.current[params.classroomId]
    if (typeof existingTimeoutId === 'number') {
      window.clearTimeout(existingTimeoutId)
    }

    remoteClassroomUpdateTimeoutsRef.current[params.classroomId] = window.setTimeout(() => {
      void updateFirebaseWorkspaceClassroom({
        classroomId: params.classroomId,
        classroomName: params.classroomName,
        managerName: params.managerName,
        managerEmail: params.managerEmail,
        contractStatus: params.contractStatus,
        contractStartDate: params.contractStartDate,
        contractEndDate: params.contractEndDate,
      }).catch((error) => {
        const message = error instanceof Error ? error.message : 'Firebase への教室情報同期に失敗しました。'
        setPersistenceMessage(message)
      }).finally(() => {
        delete remoteClassroomUpdateTimeoutsRef.current[params.classroomId]
      })
    }, 700)
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled])

  // Compute a content signature that excludes purely UI-only fields (current week,
  // selected cell/desk, side-panel open state, schedule popup ranges). Navigating
  // weeks or opening the management screen must not flip the save button to 「保存」.
  // 盤面（最も大きい）と各スライスを個別にメモ化し、変更されたスライスだけ再 stringify する。
  // 例: 生徒1人の編集では students の署名だけ再計算され、盤面全週の再 stringify は発生しない。
  const boardStateSignaturePart = useMemo(() => stringifySignaturePart(buildBoardDataForSignature(boardState)), [boardState])
  const regularLessonsSignaturePart = useMemo(() => stringifySignaturePart(regularLessons), [regularLessons])
  const studentsSignaturePart = useMemo(() => stringifySignaturePart(students), [students])
  const teachersSignaturePart = useMemo(() => stringifySignaturePart(teachers), [teachers])
  const specialSessionsSignaturePart = useMemo(() => stringifySignaturePart(specialSessions), [specialSessions])
  const autoAssignRulesSignaturePart = useMemo(() => stringifySignaturePart(autoAssignRules), [autoAssignRules])
  const pairConstraintsSignaturePart = useMemo(() => stringifySignaturePart(pairConstraints), [pairConstraints])
  const classroomSettingsSignaturePart = useMemo(() => stringifySignaturePart(classroomSettings), [classroomSettings])
  const managersSignaturePart = useMemo(() => stringifySignaturePart(managers), [managers])
  const groupLessonsSignaturePart = useMemo(() => stringifySignaturePart(groupLessons), [groupLessons])
  const dataSignature = useMemo(() => [
    boardStateSignaturePart,
    regularLessonsSignaturePart,
    studentsSignaturePart,
    teachersSignaturePart,
    specialSessionsSignaturePart,
    autoAssignRulesSignaturePart,
    pairConstraintsSignaturePart,
    classroomSettingsSignaturePart,
    managersSignaturePart,
    groupLessonsSignaturePart,
  ].join(DATA_SIGNATURE_SEPARATOR), [
    boardStateSignaturePart,
    regularLessonsSignaturePart,
    studentsSignaturePart,
    teachersSignaturePart,
    specialSessionsSignaturePart,
    autoAssignRulesSignaturePart,
    pairConstraintsSignaturePart,
    classroomSettingsSignaturePart,
    managersSignaturePart,
    groupLessonsSignaturePart,
  ])

  const buildCurrentDataSignature = useCallback(() => combineDataSignature(
    stringifySignaturePart(buildBoardDataForSignature(boardStateRef.current)),
    {
      regularLessons: regularLessonsRef.current,
      students: studentsRef.current,
      teachers: teachersRef.current,
      specialSessions: specialSessionsRef.current,
      autoAssignRules: autoAssignRulesRef.current,
      pairConstraints: pairConstraintsRef.current,
      classroomSettings: classroomSettingsRef.current,
      managers: managersRef.current,
      groupLessons: groupLessonsRef.current,
    },
  ), [autoAssignRulesRef, boardStateRef, classroomSettingsRef, groupLessonsRef, managersRef, pairConstraintsRef, regularLessonsRef, specialSessionsRef, studentsRef, teachersRef])

  // 編集のたびにローカル(IndexedDB)へ間引き保存する。端末内の控えであり、
  // 次回起動時にサーバーを上書きする材料にはしない(「保存し忘れ救済」撤去 2026-07-07)。
  const writePendingWorkspaceSnapshotForRemoteSync = useCallback(() => {
    if (!isSnapshotPersistenceRuntimeEnabled()) return null
    if (workspaceUsersRef.current.length === 0 || workspaceClassroomsRef.current.length === 0) return null

    const now = Date.now()
    if (now - lastPendingWorkspaceSnapshotWriteAtRef.current < PENDING_WORKSPACE_SNAPSHOT_WRITE_INTERVAL_MS) return null
    lastPendingWorkspaceSnapshotWriteAtRef.current = now

    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
    try {
      void saveWorkspaceSnapshot(snapshot).catch(() => {
        lastPendingWorkspaceSnapshotWriteAtRef.current = 0
      })
      return snapshot
    } catch {
      lastPendingWorkspaceSnapshotWriteAtRef.current = 0
      return null
    }
  }, [actingClassroomIdRef, buildWorkspaceSnapshot, isRemoteBackendEnabled, remoteSessionUserId, workspaceClassroomsRef, workspaceUsersRef])

  const clearRemoteSyncSlowTimer = useCallback(() => {
    if (remoteSyncSlowTimerRef.current !== null) {
      window.clearTimeout(remoteSyncSlowTimerRef.current)
      remoteSyncSlowTimerRef.current = null
    }
  }, [])

  const clearRemoteSyncProgressTimer = useCallback(() => {
    if (remoteSyncProgressTimerRef.current !== null) {
      window.clearInterval(remoteSyncProgressTimerRef.current)
      remoteSyncProgressTimerRef.current = null
    }
  }, [])

  const clearDelayedAutoRemoteSyncTimer = useCallback(() => {
    if (delayedAutoRemoteSyncTimerRef.current !== null) {
      window.clearTimeout(delayedAutoRemoteSyncTimerRef.current)
      delayedAutoRemoteSyncTimerRef.current = null
    }
  }, [])

  const getRemoteSyncElapsedSeconds = useCallback(() => {
    if (!remoteSyncStartedAtRef.current) return 0
    return Math.max(0, Math.floor((Date.now() - remoteSyncStartedAtRef.current) / 1000))
  }, [])

  const getCurrentClassroomSyncTargetIds = useCallback((snapshot: WorkspaceSnapshot) => {
    const targetClassroomId = actingClassroomIdRef.current ?? snapshot.actingClassroomId
    return targetClassroomId && snapshot.classrooms.some((classroom) => classroom.id === targetClassroomId)
      ? [targetClassroomId]
      : undefined
  }, [actingClassroomIdRef])

  // 最後に保存/読込が完了した時点のデータ署名。state なので更新で再描画され、
  // ref (useLatestState が同期更新) なので各コールバックから常に最新値を読める。
  const [cleanSignature, setCleanSignature, cleanSignatureRef] = useLatestState<string>('')
  // 保存済みデータに居る生徒 id(保護者用QRの発行可否に使う・確認リスト その他 2026-09-13)。
  // 追加直後で未保存の生徒はサーバーの名簿に居ないので発行が失敗する → 保存が終わるまで QR ボタンをスピナーにする。
  const [savedStudentIds, setSavedStudentIds] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    setSavedStudentIds((previous) => resolveSavedStudentIds({
      hydrated: hasHydratedSnapshot,
      isClean: dataSignature === cleanSignature,
      students,
      previous,
    }))
  }, [cleanSignature, dataSignature, hasHydratedSnapshot, students])

  const buildClassroomDataSignature = useCallback((payload: AppSnapshotPayload | null | undefined) => combineDataSignature(
    stringifySignaturePart(buildBoardDataForSignature(payload?.boardState ?? null)),
    {
      regularLessons: payload?.regularLessons ?? [],
      students: payload?.students ?? [],
      teachers: payload?.teachers ?? [],
      specialSessions: payload?.specialSessions ?? [],
      autoAssignRules: payload?.autoAssignRules ?? [],
      pairConstraints: payload?.pairConstraints ?? [],
      classroomSettings: payload?.classroomSettings,
      managers: payload?.managers ?? [],
      groupLessons: payload?.groupLessons ?? [],
    },
  ), [])

  const markCleanIfSnapshotMatchesCurrent = useCallback((snapshot: WorkspaceSnapshot) => {
    const targetClassroomId = actingClassroomIdRef.current ?? snapshot.actingClassroomId
    const snapshotClassroom = targetClassroomId
      ? snapshot.classrooms.find((classroom) => classroom.id === targetClassroomId)
      : null
    const snapshotSignature = buildClassroomDataSignature(snapshotClassroom?.data)
    const currentSignature = buildCurrentDataSignature()
    if (!snapshotSignature || snapshotSignature !== currentSignature) return false
    setCleanSignature(currentSignature)
    return true
  }, [actingClassroomIdRef, buildClassroomDataSignature, buildCurrentDataSignature, setCleanSignature])

  const queueFirebaseWorkspaceSync = useCallback((snapshot: WorkspaceSnapshot, showSlowMessage = false, showProgress = false, targetClassroomIds?: string[], callbacks?: {
    downloadBackupOnFailure?: boolean
    silentFailure?: boolean
    onSuccess?: () => void
    onFailure?: (error: unknown) => void
  }) => {
    if (!isRemoteBackendEnabled || !remoteSessionUserId) return false
    // A1: 版数衝突で停止中は、再読み込みまでクラウド同期を再開しない(古いベースでの上書き再試行を断つ)。
    // ローカル保存(IndexedDB)は別経路で継続するため、編集内容はブラウザ内には残る。
    if (remoteStaleConflictRef.current) return false

    const existingQueuedItem = queuedRemoteSnapshotRef.current
    queuedRemoteSnapshotRef.current = {
      snapshot,
      targetClassroomIds,
      showSlowMessage: showSlowMessage || existingQueuedItem?.showSlowMessage,
      downloadBackupOnFailure: Boolean(callbacks?.downloadBackupOnFailure || existingQueuedItem?.downloadBackupOnFailure),
      // 黙るのは、まとめた保存がすべて「黙ってよい」ときだけ(先に積まれた通常の保存の失敗は知らせる)。
      silentFailure: Boolean(callbacks?.silentFailure && (!existingQueuedItem || existingQueuedItem.silentFailure)),
      onSuccess: () => {
        existingQueuedItem?.onSuccess?.()
        callbacks?.onSuccess?.()
      },
      onFailure: (error) => {
        existingQueuedItem?.onFailure?.(error)
        callbacks?.onFailure?.(error)
      },
    }
    updateRemoteSyncPending(true)
    if (showProgress) updateRemoteSyncVisible(true)
    if (showProgress) {
      remoteSyncStartedAtRef.current = Date.now()
      clearRemoteSyncProgressTimer()
      setRemoteSyncProgress({ percent: 1, label: SAVE_PROGRESS_LABELS.preparing, elapsedSeconds: 0 })
      remoteSyncProgressTimerRef.current = window.setInterval(() => {
        setRemoteSyncProgress((current) => current ? { ...current, elapsedSeconds: getRemoteSyncElapsedSeconds() } : current)
      }, 1000)
    }
    if (remoteSaveInFlightRef.current) return true

    remoteSaveInFlightRef.current = true
    const runNext = async (): Promise<void> => {
      const nextItem = queuedRemoteSnapshotRef.current
      if (!nextItem) {
        remoteSaveInFlightRef.current = false
        updateRemoteSyncPending(false)
        updateRemoteSyncVisible(false)
        setRemoteSyncProgress(null)
        clearRemoteSyncProgressTimer()
        clearRemoteSyncSlowTimer()
        return
      }

      queuedRemoteSnapshotRef.current = null
      remoteSyncStartedAtRef.current = Date.now()
      clearRemoteSyncSlowTimer()
      if (isRemoteSyncVisibleRef.current) {
        setRemoteSyncProgress({ percent: 1, label: SAVE_PROGRESS_LABELS.preparing, elapsedSeconds: 0 })
      }
      if (nextItem.showSlowMessage) {
        remoteSyncSlowTimerRef.current = window.setTimeout(() => {
          remoteSyncSlowTimerRef.current = null
          setPersistenceMessage(SAVE_RESULT_MESSAGES.slow)
        }, 5000)
      }

      let failed = false
      // この保存で送れなかった教室の控え(失敗したその場の「開発者へ送る」に使う)。
      let failedUnsentRecord: UnsentCloudSaveRecord | null = null
      try {
        const targetClassrooms = resolveWorkspaceSyncTargetClassrooms(
          nextItem.snapshot.classrooms,
          nextItem.targetClassroomIds,
          nextItem.snapshot.actingClassroomId,
        )
        if (targetClassrooms.length === 0) throw new Error('保存対象の教室データが見つかりません。')
        const startProgress = { percent: 20, label: SAVE_PROGRESS_LABELS.preparing }
        if (isRemoteSyncVisibleRef.current) {
          const elapsedSeconds = getRemoteSyncElapsedSeconds()
          setRemoteSyncProgress({ ...startProgress, elapsedSeconds })
          setPersistenceMessage(formatSaveProgressStatus(startProgress.label, startProgress.percent))
        }
        for (const [classroomIndex, targetClassroom] of targetClassrooms.entries()) {
          const percent = 20 + Math.floor((classroomIndex / targetClassrooms.length) * 75)
          const saveId = createRemoteSaveId(nextItem.snapshot.savedAt, targetClassroom.id)
          if (isRemoteSyncVisibleRef.current) {
            const elapsedSeconds = getRemoteSyncElapsedSeconds()
            const progress = { percent, label: formatSaveProgressClassroomLabel(classroomIndex + 1, targetClassrooms.length) }
            setRemoteSyncProgress({ ...progress, elapsedSeconds })
            setPersistenceMessage(formatSaveProgressStatus(progress.label, progress.percent))
          }
          const maxAttempts = manualFirebaseSaveStabilityEnabled ? 3 : 1
          let result: Awaited<ReturnType<typeof saveClassroomSnapshotViaFunction>> | null = null
          // 操作ログ: 前回保存以降に溜まった分をこの保存へ相乗りさせる。保存が失敗したらバッファへ戻して
          // 次回に再送する(イベント id をドキュメント id にするので、再送で重複しない)。
          const operationEvents = takeOperationEvents(targetClassroom.id)
          // 操作痕跡(2026-10-22 案 2): 前回保存以降の分をこの保存へ相乗りさせる。印(どこまで載せたか)は保存が成功したときだけ進める。
          const operationTrace = collectOperationTraceSinceLastSave(targetClassroom.id)
          // 生徒授業台帳: 盤面と同じ計算で生徒×科目の実績・未消化を出し、内容が変わった(または日付が変わった)
          // ときだけ相乗りさせる。計算に失敗しても保存は続ける(台帳は保存より優先度が低い)。
          let lessonLedgerToSend: ReturnType<typeof buildStudentLessonLedger> = null
          let lessonLedgerFingerprint = ''
          const lessonLedgerDateKey = toJstDateKey(nextItem.snapshot.savedAt)
          try {
            const ledger = buildStudentLessonLedger({ payload: targetClassroom.data, now: new Date(nextItem.snapshot.savedAt) })
            if (ledger) {
              lessonLedgerFingerprint = resolveStudentLessonLedgerFingerprint(ledger)
              if (shouldSendStudentLessonLedger(targetClassroom.id, lessonLedgerFingerprint, lessonLedgerDateKey)) {
                lessonLedgerToSend = ledger
              }
            }
          } catch (error) {
            console.warn('[LessonLedger] 台帳の計算に失敗したため、この保存には載せません。', error)
          }
          try {
          for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
              // すべての教室で同一の保存経路 (saveClassroomSnapshot) を使う。
              // かつて開発用教室だけ saveDevelopmentClassroomSnapshot へ分岐していたが、
              // 関数側が単一のハードコード ID しか受け付けず開発用教室の保存が必ず失敗していたため撤去した。
              result = await saveClassroomSnapshotViaFunction({
                classroomId: targetClassroom.id,
                savedAt: nextItem.snapshot.savedAt,
                saveId,
                payload: targetClassroom.data,
                ...(operationEvents.length > 0 ? { operationEvents } : {}),
                ...(lessonLedgerToSend ? { lessonLedger: lessonLedgerToSend } : {}),
                ...(operationTrace.length > 0 ? { operationTrace } : {}),
                client: { appVersion: __APP_VERSION__, userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent },
              })
              if (lessonLedgerToSend) markStudentLessonLedgerSent(targetClassroom.id, lessonLedgerFingerprint, lessonLedgerDateKey)
              markOperationTraceSaved(targetClassroom.id, operationTrace)
              recordOperationTrace('save', `保存成功 savedAt=${nextItem.snapshot.savedAt} version=${typeof result.version === 'number' ? result.version : '?'}`)
              // 保護者からの休み連絡: この保存に含まれる「保存待ち」を処理済みにする(spec-parent-portal §0-5・保存の成功点はここだけ)。
              // ★ここは全教室の保存が通る try の中。休み連絡の後処理で例外が出ても、成功した保存を「保存失敗」にしない
              //   (握りつぶしても連絡は未処理のまま残り、次回起動で再通知される=安全側)。
              try {
                finalizeParentAbsenceNoticesAfterSaveRef.current(targetClassroom.id, nextItem.snapshot.savedAt, targetClassroom.data)
              } catch (finalizeError) {
                console.warn('[parentMessages] finalize after save threw', finalizeError instanceof Error ? finalizeError.message : String(finalizeError))
              }
              // この画面で作った「保存できなかった内容の控え」は、この画面の内容が届いたので消す(別の画面の控えは消さない)。
              void clearUnsentCloudSaveIfSameSession(targetClassroom.id)
              consecutiveCloudSaveFailuresRef.current.delete(targetClassroom.id)
              break
            } catch (error) {
              if (!manualFirebaseSaveStabilityEnabled || !isTransientFirebaseSyncError(error) || attempt >= maxAttempts) {
                throw error
              }
              await new Promise<void>((resolve) => {
                window.setTimeout(resolve, 350 * attempt)
              })
            }
          }
          if (!result) throw new Error('クラウドへの保存を再試行しましたが完了できませんでした。')
          } catch (error) {
            restoreOperationEvents(targetClassroom.id, operationEvents)
            recordOperationTrace('save', `保存失敗: ${error instanceof Error ? error.message : String(error)}`)
            // 送れなかった教室データを上書きされない控えとして端末に残す(自動保存の失敗でも・2026-10-27)。書き戻しには使わない。
            // 版数衝突(別の端末が先に保存)は控えない: その経路は JSON の書き出しと再読み込みの案内を別に出す(二重に案内しない)。
            if (!isStaleSnapshotConflictError(error) && !nextItem.silentFailure) {
              try {
                consecutiveCloudSaveFailuresRef.current.set(targetClassroom.id, (consecutiveCloudSaveFailuresRef.current.get(targetClassroom.id) ?? 0) + 1)
                failedUnsentRecord = buildUnsentCloudSaveRecord({
                  classroomId: targetClassroom.id,
                  classroomName: targetClassroom.name,
                  snapshotSavedAt: nextItem.snapshot.savedAt,
                  error,
                  appVersion: __APP_VERSION__,
                  payload: targetClassroom.data,
                  recentOperations: collectOperationTraceSinceLastSave(targetClassroom.id),
                })
                void writeUnsentCloudSave(failedUnsentRecord)
              } catch {
                // 控えは補助。作れなくても保存失敗の流れは変えない。
              }
            }
            throw error
          }
        }
        const finishedProgress = { percent: 100, label: SAVE_PROGRESS_LABELS.finished }
        if (isRemoteSyncVisibleRef.current) {
          const elapsedSeconds = getRemoteSyncElapsedSeconds()
          setRemoteSyncProgress({ ...finishedProgress, elapsedSeconds })
          setPersistenceMessage(formatSaveProgressStatus(finishedProgress.label, finishedProgress.percent))
        }
        setLastSavedAt(nextItem.snapshot.savedAt)
        nextItem.onSuccess?.()
        const markedClean = markCleanIfSnapshotMatchesCurrent(nextItem.snapshot)
        if (!queuedRemoteSnapshotRef.current) {
          const wasRemoteSyncVisible = isRemoteSyncVisibleRef.current
          updateRemoteSyncPending(false)
          updateRemoteSyncVisible(false)
          setRemoteSyncProgress(null)
          clearRemoteSyncProgressTimer()
          if (wasRemoteSyncVisible) {
            setPersistenceMessage(markedClean
              ? SAVE_RESULT_MESSAGES.synced
              : SAVE_RESULT_MESSAGES.syncedSwitchingToLatest)
          }
        }
      } catch (error) {
        failed = true
        // 開発用教室から開発者画面へ戻るときの保存の失敗は、出さない・知らせない(2026-11-03 オーナー指示)。
        // 版数衝突の停止フラグも立てない(立てると次に開く教室の保存まで止まる)。キューに残りがあれば finally が続ける。
        if (nextItem.silentFailure) {
          recordOperationTrace('save', `保存失敗(開発用教室から開発者画面へ戻る・通知なし): ${error instanceof Error ? error.message : String(error)}`)
          updateRemoteSyncPending(Boolean(queuedRemoteSnapshotRef.current))
          setRemoteSyncProgress(null)
          clearRemoteSyncProgressTimer()
          setPersistenceMessage('開発者画面に戻りました。')
          nextItem.onFailure?.(error)
          return
        }
        // A1: 版数衝突(別端末が先に更新)は通常の同期失敗と分けて扱う。
        // 同じ古いベースで再送し続けても必ず失敗するため、再送ループを止めて再読み込みを促す。
        if (isStaleSnapshotConflictError(error)) {
          // このタブのデータを保全するためバックアップJSONを書き出す(スナップショット単位で重複DL抑止)。
          const downloadedStaleBackup = downloadFirebaseFailureBackup(nextItem.snapshot)
          // 以後の自動同期を止める(再読み込みまで)。キューも空にして即時の再送を断つ。
          queuedRemoteSnapshotRef.current = null
          updateRemoteSyncPending(false)
          updateRemoteSyncVisible(false)
          setRemoteSyncProgress(null)
          clearRemoteSyncProgressTimer()
          const alreadyFlagged = remoteStaleConflictRef.current
          remoteStaleConflictRef.current = true
          setHasRemoteStaleConflict(true)
          setPersistenceMessage(downloadedStaleBackup
            ? '別の端末で更新されたため保存を止めました（内容はダウンロード済み）。再読み込みしてください。'
            : '別の端末で更新されたため保存を止めました。再読み込みしてください。')
          // 初回だけダイアログで手順を明示する(連続編集での多重ダイアログを防ぐ)。
          if (!alreadyFlagged) {
            window.alert(STALE_SNAPSHOT_GUIDANCE_MESSAGE)
          }
          nextItem.onFailure?.(error)
          remoteSaveInFlightRef.current = false
          clearRemoteSyncSlowTimer()
          return
        }
        updateRemoteSyncPending(Boolean(queuedRemoteSnapshotRef.current))
        if (isRemoteSyncVisibleRef.current) {
          setRemoteSyncProgress(null)
          clearRemoteSyncProgressTimer()
        }
        // 失敗時は cleanSignature を更新しないため、未保存状態 (dataSignature !== cleanSignature) が自動的に維持される。
        const message = error instanceof Error ? error.message : SAVE_RESULT_MESSAGES.failedFallback
        const downloadedBackup = manualFirebaseSaveStabilityEnabled && nextItem.downloadBackupOnFailure
          ? downloadFirebaseFailureBackup(nextItem.snapshot)
          : false
        // 容量超過(2026-10-27 日大前校)は通信の失敗と区別する。「接続を確認してもう一度保存」は何度押しても通らないので出さない。
        const tooLarge = isSnapshotTooLargeError(error)
        if (isRemoteSyncVisibleRef.current) setPersistenceMessage(tooLarge ? SNAPSHOT_TOO_LARGE_STATUS_MESSAGE : formatCloudSaveNotFinishedMessage(message))
        if (isRemoteSyncVisibleRef.current && downloadedBackup && !tooLarge) {
          setPersistenceMessage(formatCloudSaveNotFinishedMessage(message, true))
        }
        // バックアップを新規ダウンロードした失敗時のみ、再ログイン→復元の作業指示を明示する
        // (downloadFirebaseFailureBackup はスナップショット単位で重複DLを抑止するため、案内も重複しない)。
        // 控えがあり、この画面・この教室でまだ聞いていなければ、同じ案内に「開発者へ送りますか？」を添えて聞く(2026-10-27)。
        // 出し分けは純関数 resolveSaveFailureDialog(一瞬の回線切れ・隠れたタブでは聞かない・容量超過の「再読み込みしない」は残す)。
        const unsentRecord = failedUnsentRecord as UnsentCloudSaveRecord | null
        const failureDialog = resolveSaveFailureDialog({
          guidance: tooLarge ? SNAPSHOT_TOO_LARGE_GUIDANCE_MESSAGE : SAVE_FAILURE_GUIDANCE_MESSAGE,
          guidanceWithoutBackup: tooLarge ? SNAPSHOT_TOO_LARGE_GUIDANCE_WITHOUT_BACKUP_MESSAGE : SAVE_FAILURE_GUIDANCE_WITHOUT_BACKUP_MESSAGE,
          downloadedBackup,
          record: unsentRecord,
          alreadyPrompted: unsentRecord ? promptedUnsentCloudSaveClassroomIdsRef.current.has(unsentRecord.classroomId) : true,
          isVisible: typeof document === 'undefined' || document.visibilityState === 'visible',
          isTransient: isTransientFirebaseSyncError(error),
          consecutiveFailures: unsentRecord ? consecutiveCloudSaveFailuresRef.current.get(unsentRecord.classroomId) ?? 0 : 0,
        })
        if (failureDialog.type === 'confirm' && unsentRecord) {
          promptedUnsentCloudSaveClassroomIdsRef.current.add(unsentRecord.classroomId)
          if (window.confirm(failureDialog.text)) void sendUnsentCloudSaveRef.current?.(unsentRecord, 'on-failure')
        } else if (failureDialog.type === 'alert') {
          window.alert(failureDialog.text)
        }
        nextItem.onFailure?.(error)
      } finally {
        clearRemoteSyncSlowTimer()
        if (queuedRemoteSnapshotRef.current) {
          void runNext()
        } else {
          remoteSaveInFlightRef.current = false
          if (failed) {
            updateRemoteSyncVisible(false)
            setRemoteSyncProgress(null)
            clearRemoteSyncProgressTimer()
          }
        }
      }
    }

    void runNext()
    return true
  }, [clearRemoteSyncProgressTimer, clearRemoteSyncSlowTimer, downloadFirebaseFailureBackup, getRemoteSyncElapsedSeconds, isRemoteBackendEnabled, manualFirebaseSaveStabilityEnabled, markCleanIfSnapshotMatchesCurrent, remoteSessionUserId, updateRemoteSyncPending, updateRemoteSyncVisible])

  // 未保存判定は描画時に dataSignature !== cleanSignature で導出するため、専用の同期 effect は不要。
  // 保存/読込が完了したタイミングで cleanSignature を更新するだけでよい。
  const markStateLoadedClean = useCallback((expectedCleanSignature?: string, lifecycleEvent: RestoreFlagLifecycleEvent = 'snapshot-load') => {
    // U-0c(INV-02): 明示 clean 化(読込/教室切替/ユーザー切替)では②復元の未保存フラグを必ず落とす。
    // 残すと切替先の教室で受動 publish が clean 化をスキップし、開いただけの教室が未保存扱いになる。
    pendingUnsavedUndoSnapshotRestoreRef.current = resolveRestoreFlagLifecycle({
      event: lifecycleEvent,
      pending: pendingUnsavedUndoSnapshotRestoreRef.current,
    }).pendingAfter
    const nextCleanSignature = expectedCleanSignature || buildCurrentDataSignature()
    lastPendingWorkspaceSnapshotWriteAtRef.current = 0
    // 明示 clean 化(読込/教室切替/ユーザー切替)ではユーザー編集の目印も落とす。署名は教室IDを含まないので、中身が同じ教室を
    // またぐと目印と clean 署名が一致し、開いただけの教室が未保存扱いになりうる(レビュー指摘 2026-09-20・U-0c の二重防御)。
    if (expectedCleanSignature) cleanSignatureAtLastUserBoardEditRef.current = null
    setCleanSignature(nextCleanSignature)
  }, [buildCurrentDataSignature, setCleanSignature])


  const applySnapshot = useCallback((snapshot: AppSnapshot, successMessage: string) => {
    const sanitizedBase = sanitizeAppSnapshot(snapshot)
    // 読込時に週をトリムしてメモリを抑える。clean 署名もトリム後の状態で計算し、
    // 読込直後に誤って「保存」(dirty)にならないよう一致させる。
    const trimmedBoardState = trimBoardStateForMemory(sanitizedBase.boardState)
    const sanitizedSnapshot = trimmedBoardState === sanitizedBase.boardState
      ? sanitizedBase
      : { ...sanitizedBase, boardState: trimmedBoardState }
    setScreen(sanitizedSnapshot.screen)
    setManagers(sanitizedSnapshot.managers)
    setTeachers(sanitizedSnapshot.teachers)
    setStudents(sanitizedSnapshot.students)
    setRegularLessons(sanitizedSnapshot.regularLessons)
    setGroupLessons(sanitizedSnapshot.groupLessons)
    setSpecialSessions(sanitizedSnapshot.specialSessions)
    setAutoAssignRules(sanitizedSnapshot.autoAssignRules)
    setPairConstraints(sanitizedSnapshot.pairConstraints)
    setClassroomSettings(sanitizedSnapshot.classroomSettings)
    setBoardState(sanitizedSnapshot.boardState)
    setLastSavedAt(sanitizedSnapshot.savedAt)
    setPersistenceMessage(successMessage)
    // ローカル単一教室の読込。編集 state の出所を現在の acting に合わせる。
    loadedEditingClassroomIdRef.current = actingClassroomIdRef.current
    markStateLoadedClean(buildClassroomDataSignature(sanitizedSnapshot), 'snapshot-load')
  }, [actingClassroomIdRef, buildClassroomDataSignature, markStateLoadedClean])

  const syncCurrentClassroomData = useCallback((targetClassroomId: string | null) => {
    if (!targetClassroomId) return
    // 編集 state がその教室から読み込まれたものでないなら、その教室へ書き戻さない(本番データ混入防止)。
    if (loadedEditingClassroomIdRef.current !== targetClassroomId) return
    const latestScreen = screenRef.current
    const latestManagers = managersRef.current
    const latestTeachers = teachersRef.current
    const latestStudents = studentsRef.current
    const latestRegularLessons = regularLessonsRef.current
    const latestGroupLessons = groupLessonsRef.current
    const latestSpecialSessions = specialSessionsRef.current
    const latestAutoAssignRules = autoAssignRulesRef.current
    const latestPairConstraints = pairConstraintsRef.current
    const latestClassroomSettings = classroomSettingsRef.current
    const latestBoardState = boardStateRef.current

    setWorkspaceClassrooms((current) => current.map((classroom) => {
      if (classroom.id !== targetClassroomId) return classroom

      return {
        ...classroom,
        data: buildClassroomSnapshotPayload({
          screen: latestScreen === 'developer' ? 'board' : latestScreen,
          classroomSettings: latestClassroomSettings,
          managers: latestManagers,
          teachers: latestTeachers,
          students: latestStudents,
          regularLessons: latestRegularLessons,
          groupLessons: latestGroupLessons,
          specialSessions: latestSpecialSessions,
          autoAssignRules: latestAutoAssignRules,
          pairConstraints: latestPairConstraints,
          // 保存・workspace コピーは週をトリムして肥大を防ぐ（手動編集週は保持。ライブ盤面は不変）。
          boardState: trimBoardStateForMemory(latestBoardState),
        }),
      }
    }))
  }, [autoAssignRulesRef, boardStateRef, classroomSettingsRef, groupLessonsRef, managersRef, pairConstraintsRef, regularLessonsRef, screenRef, specialSessionsRef, studentsRef, teachersRef, setWorkspaceClassrooms])

  const updateClassroomSettings = useCallback((nextClassroomSettings: ClassroomSettings) => {
    classroomSettingsRef.current = nextClassroomSettings
    setClassroomSettings(nextClassroomSettings)
  }, [])

  const saveUndoSnapshot = useCallback((label: string) => {
    const latestScreen = screenRef.current
    setUndoSnapshot({
      label,
      classroomId: actingClassroomIdRef.current,
      data: buildClassroomSnapshotPayload({
        screen: latestScreen === 'developer' ? 'board' : latestScreen,
        classroomSettings: classroomSettingsRef.current,
        managers: managersRef.current,
        teachers: teachersRef.current,
        students: studentsRef.current,
        regularLessons: regularLessonsRef.current,
        groupLessons: groupLessonsRef.current,
        specialSessions: specialSessionsRef.current,
        autoAssignRules: autoAssignRulesRef.current,
        pairConstraints: pairConstraintsRef.current,
        boardState: boardStateRef.current,
      }),
    })
  }, [actingClassroomIdRef, autoAssignRulesRef, boardStateRef, classroomSettingsRef, groupLessonsRef, managersRef, pairConstraintsRef, regularLessonsRef, screenRef, specialSessionsRef, studentsRef, teachersRef])

  const restoreUndoSnapshot = useCallback(() => {
    if (!undoSnapshot) return
    // INV-08(8316830 / v1.5.300・2026-06-13 再発の同型): 別の教室で取った Undo を、いま開いている教室へ適用しない。
    if (!canApplyUndoSnapshotToClassroom({ undoClassroomId: undoSnapshot.classroomId, actingClassroomId: actingClassroomIdRef.current })) {
      setUndoSnapshot(null)
      setPersistenceMessage('別の教室で行った操作のため、この教室では「直前の状態に戻す」を実行できません。')
      return
    }
    applyClassroomPayloadToState(undoSnapshot.data, {
      setScreen: (value) => setScreen(value),
      setManagers,
      setTeachers,
      setStudents,
      setRegularLessons,
      setGroupLessons,
      setSpecialSessions,
      setAutoAssignRules,
      setPairConstraints,
      setClassroomSettings,
      setBoardState,
      setBoardMountKey,
    })
    // undo は現在開いている教室の編集 state を戻す操作なので、出所は acting のまま。
    loadedEditingClassroomIdRef.current = actingClassroomIdRef.current
    // U-0b(INV-02): 戻した結果は「未保存の編集」。ここで clean 化すると保存できず、リロードで
    // 破壊的操作後の状態に戻ってしまう。盤面再マウント由来の false publish にも clean 化させない。
    pendingUnsavedUndoSnapshotRestoreRef.current = resolveRestoreFlagLifecycle({
      event: 'undo-snapshot-restore',
      pending: pendingUnsavedUndoSnapshotRestoreRef.current,
    }).pendingAfter
    setPersistenceMessage(`「${undoSnapshot.label}」の実行前の状態に戻しました。`)
    setUndoSnapshot(null)
  }, [actingClassroomIdRef, undoSnapshot])

  const dismissUndoSnapshot = useCallback(() => {
    setUndoSnapshot(null)
  }, [])

  const navigateClassroomScreen = useCallback((nextScreen: ClassroomScreen) => {
    syncCurrentClassroomData(actingClassroomId)
    setScreen(nextScreen)
  }, [actingClassroomId, syncCurrentClassroomData])
  // 保護者からの休み連絡の四択(上で定義)から盤面へ移るための入口を最新に保つ。
  useEffect(() => {
    navigateClassroomScreenRef.current = navigateClassroomScreen
  }, [navigateClassroomScreen])

  const openClassroom = useCallback((classroomId: string, nextScreen?: AppScreen) => {
    if (shouldSyncCurrentClassroomBeforeOpen(screenRef.current, currentUser?.role)) {
      syncCurrentClassroomData(actingClassroomId)
    }
    const nextClassroom = workspaceClassrooms.find((classroom) => classroom.id === classroomId)
    if (!nextClassroom) return
    const resolvedNextScreen = clampScreenForUserRole(nextScreen ?? nextClassroom.data.screen, currentUser?.role)

    setActingClassroomId(classroomId)
    // INV-08: 教室を開き直したら Undo は破棄する(別教室の盤面に前の教室の「直前の状態に戻す」を残さない)。
    setUndoSnapshot(null)
    // 同じ理由で、確認待ちの復元データ(前の教室のバックアップ)も破棄する。
    setManagerSelfRestorePending(null)
    // INV-08(regression-reviewer 指摘 2026-11-03): 日程表から積んだ一過性の依頼(登録解除・コマ組み・講師の自動配置)の列も、
    // 前の教室・前のセッションのものを次の教室で実行しないよう同じ 3 経路で捨てる。画面の行き来(navigateClassroomScreen)では捨てない(qs-2)。
    setStudentScheduleRequestQueue([])
    setTeacherAutoAssignRequestQueue([])
    // INV-08(段階 C・§9-4-2): 開いた教室の部品の台帳を消す(次の保存は全量・他教室の台帳と比べない)。
    clearClassroomSnapshotPartsLedger(classroomId)
    applyClassroomPayloadToState(nextClassroom.data, {
      setScreen: () => setScreen(resolvedNextScreen),
      setManagers,
      setTeachers,
      setStudents,
      setRegularLessons,
      setGroupLessons,
      setSpecialSessions,
      setAutoAssignRules,
      setPairConstraints,
      setClassroomSettings,
      setBoardState,
      setBoardMountKey,
    })
    // 編集 state はこの教室から読み込んだ、と記録する(本番データ混入防止の不変条件)。
    loadedEditingClassroomIdRef.current = classroomId
    const navigationSnapshot = buildWorkspaceNavigationSnapshot({
      snapshot: buildWorkspaceSnapshot(new Date().toISOString()),
      classroomId,
      nextScreen: resolvedNextScreen,
      savedAt: new Date().toISOString(),
    })
    writeWorkspaceToLocalStorageSync(navigationSnapshot)
    void saveWorkspaceSnapshot(navigationSnapshot).catch(() => {})
    markStateLoadedClean(buildClassroomDataSignature(nextClassroom.data), 'classroom-switch')
  }, [actingClassroomId, buildClassroomDataSignature, buildWorkspaceSnapshot, currentUser?.role, markStateLoadedClean, syncCurrentClassroomData, workspaceClassrooms])

  const applyWorkspaceSnapshot = useCallback((workspaceSnapshot: WorkspaceSnapshot, successMessage: string) => {
    const sanitizedWorkspaceSnapshot = sanitizeWorkspaceSnapshot(workspaceSnapshot)
    // メモリ削減: 各教室の盤面の週を「表示範囲＋手動編集週」へトリムする（手動編集は必ず保持）。
    const trimmedClassrooms = sanitizedWorkspaceSnapshot.classrooms.map((classroom) => {
      const trimmedBoardState = trimBoardStateForMemory(classroom.data.boardState)
      if (trimmedBoardState === classroom.data.boardState) return classroom
      return { ...classroom, data: { ...classroom.data, boardState: trimmedBoardState } }
    })
    const previousUserId = currentUserIdRef.current
    const currentScreen = screenRef.current
    // 【本番データ混入防止】新しいワークスペースを読み込む(ログイン/アカウント切替/復元)際は、
    // 前セッションの「直前に戻す(undo)」スナップショットを必ず破棄する。
    // これが残ると別教室の画面で undo バナーが出て、押すと前教室データを現在の教室へ書き込む。
    setUndoSnapshot(null)
    // 確認待ちの復元データ(室長の自教室復元)も同じ経路で必ず捨てる(openClassroom / applyWorkspaceSnapshot / logout の 3 兄弟)。
    setManagerSelfRestorePending(null)
    // INV-08(regression-reviewer 指摘 2026-11-03): 日程表から積んだ一過性の依頼(登録解除・コマ組み・講師の自動配置)の列も、
    // 前の教室・前のセッションのものを次の教室で実行しないよう同じ 3 経路で捨てる。画面の行き来(navigateClassroomScreen)では捨てない(qs-2)。
    setStudentScheduleRequestQueue([])
    setTeacherAutoAssignRequestQueue([])
    setWorkspaceUsers(sanitizedWorkspaceSnapshot.users)
    setWorkspaceClassrooms(trimmedClassrooms)
    setDeveloperCloudBackupEnabled(sanitizedWorkspaceSnapshot.developerCloudBackupEnabled ?? false)
    setDeveloperCloudBackupFolderName(sanitizedWorkspaceSnapshot.developerCloudBackupFolderName ?? '')
    setDeveloperCloudSyncedAutoBackupKeys(sanitizedWorkspaceSnapshot.developerCloudSyncedAutoBackupKeys ?? [])
    setCurrentUserId(sanitizedWorkspaceSnapshot.currentUserId)
    setActingClassroomId(sanitizedWorkspaceSnapshot.actingClassroomId)
    setLastSavedAt(sanitizedWorkspaceSnapshot.savedAt)
    setPersistenceMessage(successMessage)

    const currentWorkspaceUser = sanitizedWorkspaceSnapshot.users.find((user) => user.id === sanitizedWorkspaceSnapshot.currentUserId) ?? null
    const targetClassroomId = currentWorkspaceUser?.role === 'manager'
      ? currentWorkspaceUser.assignedClassroomId
      : sanitizedWorkspaceSnapshot.actingClassroomId
    const targetClassroom = trimmedClassrooms.find((classroom) => classroom.id === targetClassroomId) ?? trimmedClassrooms[0] ?? null
    const nextScreen = resolveHydratedScreenForUser({
      classroomScreen: targetClassroom?.data.screen,
      role: currentWorkspaceUser?.role,
      currentScreen,
      previousUserId,
      nextUserId: sanitizedWorkspaceSnapshot.currentUserId,
    })

    // 【本番データ混入防止・2026-06-21 インシデント】開発者画面で着地する場合でも、
    // actingClassroomId に対応する教室の編集 state(students 等)を必ず読み込む。
    // 以前は開発者画面のとき編集 state を読み込まず、前に開いていた別教室の名簿が
    // 残ったまま actingClassroomId だけ別教室に向き、自動保存がその別教室の文書へ
    // 前教室の名簿を書き込んで上書き汚染していた(日大前校が緑が丘/開発用データで上書き)。
    // 編集 state は常に actingClassroomId と一致させ、不変条件「編集 state は acting の教室のもの」を守る。
    if (targetClassroom) {
      applyClassroomPayloadToState(targetClassroom.data, {
        setScreen: () => setScreen(nextScreen),
        setManagers,
        setTeachers,
        setStudents,
        setRegularLessons,
        setGroupLessons,
        setSpecialSessions,
        setAutoAssignRules,
        setPairConstraints,
        setClassroomSettings,
        setBoardState,
        setBoardMountKey,
      })
      loadedEditingClassroomIdRef.current = targetClassroom.id
    } else {
      setScreen(nextScreen)
      loadedEditingClassroomIdRef.current = null
    }
    markStateLoadedClean(buildClassroomDataSignature(targetClassroom?.data), 'user-switch')
  // currentUserIdRef is stable (ref object), so no need to include currentUserId in deps.
  // This prevents the load effect from re-running when currentUserId changes during initial load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildClassroomDataSignature, currentUserIdRef, markStateLoadedClean])

  const reloadRemoteWorkspace = useCallback(async (successMessage: string, preferredActingClassroomId?: string | null) => {
    if (!remoteSessionUserId) return

    const [remoteSnapshot, localWorkspaceSnapshot] = await Promise.all([
      loadFirebaseWorkspaceSnapshot({
        authenticatedUserId: remoteSessionUserId,
        createEmptyClassroomPayload: buildEmptyClassroomPayload,
      }),
      loadWorkspaceSnapshot().catch(() => null),
    ])

    // 「保存し忘れ救済」撤去(2026-07-07): 常にサーバー最新を採用する(黙った書き戻しはしない)。
    const { snapshot: mergedSnapshot } = resolveRemoteWorkspaceSnapshot(remoteSnapshot, localWorkspaceSnapshot)
    const nextActingClassroomId = preferredActingClassroomId ?? actingClassroomId
    if (nextActingClassroomId && mergedSnapshot.classrooms.some((classroom) => classroom.id === nextActingClassroomId)) {
      mergedSnapshot.actingClassroomId = nextActingClassroomId
    }

    applyWorkspaceSnapshot(mergedSnapshot, successMessage)
    notifyLoadFailedClassrooms(remoteSnapshot)
    // A1: ワークスペースを読み直したら最新の版数をレジストリに取り込んだので、版数衝突の停止を解除する。
    remoteStaleConflictRef.current = false
    setHasRemoteStaleConflict(false)
    setRemoteAuthMessage('')
  }, [actingClassroomId, applyWorkspaceSnapshot, remoteSessionUserId])

  const queueCurrentWorkspaceSnapshotPersistence = useCallback((options?: { silentFailure?: boolean }) => {
    if (!isSnapshotPersistenceRuntimeEnabled()) return null
    clearDelayedAutoRemoteSyncTimer()
    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
    const targetClassroomIds = getCurrentClassroomSyncTargetIds(snapshot)

    void saveWorkspaceSnapshot(snapshot)
      .then(() => {
        setLastSavedAt(snapshot.savedAt)
      })
      .catch(() => {})

    if (isRemoteBackendEnabled && remoteSessionUserId) {
      queueFirebaseWorkspaceSync(snapshot, false, false, targetClassroomIds, options?.silentFailure ? { silentFailure: true } : undefined)
    }

    return snapshot
  }, [buildWorkspaceSnapshot, clearDelayedAutoRemoteSyncTimer, getCurrentClassroomSyncTargetIds, isRemoteBackendEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId])

  // 配布用盤面へ載せる外部生の managedStudentId 一覧(表示の 外) 置換に必要なのは ID の集合だけ)。
  // 並べ替え済みにして、名簿の並び順が変わっただけで署名がぶれないようにする。
  const boardShareExternalStudentIds = useMemo(
    () => students.filter((student) => isExternalStudentRow(student)).map((student) => student.id).sort(),
    [students],
  )

  const copyBoardDistributionUrl = useCallback(async () => {
    if (!actingClassroomId || !actingClassroom) throw new Error('配布対象の教室が見つかりません。')
    if (!boardState) throw new Error('配布できる盤面データがまだありません。')

    const token = resolveBoardShareToken(actingClassroomId, classroomSettings)
    if (!classroomSettings.boardShareToken) {
      setClassroomSettings((currentSettings) => currentSettings.boardShareToken ? currentSettings : { ...currentSettings, boardShareToken: token })
    }
    const url = buildBoardShareUrl(token)
    // 公開を待ってから URL を返す。公開が失敗した状態で QR を表示すると配布先で
    // 「見つかりません」になるため、失敗時は例外を投げて呼び出し側でエラー表示する。
    await publishBoardShare({
      schemaVersion: 1,
      token,
      classroomId: actingClassroomId,
      classroomName: actingClassroom.name,
      sharedAt: new Date().toISOString(),
      cells: selectBoardShareCells(boardState.weeks),
      // 振替先日付は盤面の全週から解決する(共有セルは先月の同じ日の週以降だけ・緑が丘 室長指摘 2026-09-26)。
      linkResolutionCells: selectBoardShareLinkResolutionCells(boardState.weeks),
      groupClassEntries: boardState.groupClassEntries ?? {},
      externalStudentIds: boardShareExternalStudentIds,
    })
    try {
      await copyTextToClipboard(url)
    } catch {
      // クリップボードコピー失敗は致命的でない（URL は QR とテキストで表示される）。
    }
    return url
  }, [actingClassroom, actingClassroomId, boardShareExternalStudentIds, boardState, classroomSettings])

  const publishBoardStateSnapshot = useCallback((nextBoardState: PersistedBoardState) => {
    if (!actingClassroomId || !actingClassroom) return
    if (!isFirebaseBackendEnabled()) return
    const token = resolveBoardShareToken(actingClassroomId, classroomSettings)
    if (!classroomSettings.boardShareToken) {
      setClassroomSettings((currentSettings) => currentSettings.boardShareToken ? currentSettings : { ...currentSettings, boardShareToken: token })
    }
    const sharedCells = selectBoardShareCells(nextBoardState.weeks)
    // spec-group-lesson §A: 集団授業の割当も共有画面に出すため publish に含める。
    const sharedGroupClassEntries = nextBoardState.groupClassEntries ?? {}
    // 共有対象セルを compact 化した内容で署名を作り、前回公開と同一なら publish をスキップ。
    // （出席などの連続編集で同一内容を何度も setDoc しないようにする。）
    const compactedCells = compactBoardSharePayload({
      schemaVersion: 1,
      token,
      classroomId: actingClassroomId,
      classroomName: actingClassroom.name,
      sharedAt: '',
      cells: sharedCells,
      linkResolutionCells: selectBoardShareLinkResolutionCells(nextBoardState.weeks),
    }).cells
    // 集団・外部生の変更だけでも再公開されるよう署名に含める。
    // ⚠️ externalStudentIds を署名から外すと、外部生チェックを付け外ししても署名が変わらず
    //    publish がスキップされ、配布用盤面だけ 通)/振)/講) のまま取り残される。
    // 大きいセル・集団の割当は要約(digest)にして ref に何 MB も持ち続けない(2026-12-03・Out of Memory)。
    const signature = buildBoardSharePublishSignature({
      token,
      classroomName: actingClassroom.name,
      compactedCells,
      groupClassEntries: sharedGroupClassEntries,
      externalStudentIds: boardShareExternalStudentIds,
    })
    if (signature === lastPublishedBoardShareSignatureRef.current) return

    // 公開中に新たな変更が来たら最新内容だけを保留し、完了後に1回だけ追い公開する
    // （同時 setDoc の多重発行を防ぐ single-flight）。
    if (boardSharePublishInFlightRef.current) {
      boardSharePendingStateRef.current = nextBoardState
      return
    }
    boardSharePublishInFlightRef.current = true
    bumpMemCounter('boardshare-publish')
    publishBoardShare({
      schemaVersion: 1,
      token,
      classroomId: actingClassroomId,
      classroomName: actingClassroom.name,
      sharedAt: new Date().toISOString(),
      cells: sharedCells,
      linkResolutionCells: selectBoardShareLinkResolutionCells(nextBoardState.weeks),
      groupClassEntries: sharedGroupClassEntries,
      externalStudentIds: boardShareExternalStudentIds,
    })
      .then(() => {
        lastPublishedBoardShareSignatureRef.current = signature
      })
      .catch((error) => {
        console.warn('Board share publish from board state change failed', error)
      })
      .finally(() => {
        boardSharePublishInFlightRef.current = false
        const pending = boardSharePendingStateRef.current
        if (pending) {
          boardSharePendingStateRef.current = null
          publishBoardStateSnapshotRef.current(pending)
        }
      })
  }, [actingClassroom, actingClassroomId, boardShareExternalStudentIds, classroomSettings])
  publishBoardStateSnapshotRef.current = publishBoardStateSnapshot

  // 外部生チェックを付け外ししただけでも配布用盤面を追い公開する(盤面編集を伴わないため)。
  // ★クロス教室汚染防止: 教室が切り替わった直後は公開しない。切替中は actingClassroomId が
  //   先に新教室へ変わり boardState/名簿が旧教室のまま残る窓があり、そこで公開すると
  //   旧教室の盤面を新教室のトークンで配布してしまう(2026-06-06 のクロス汚染と同じ形)。
  //   同じ教室のまま外部生集合が変わったときだけ実行する。
  useEffect(() => {
    const classroomId = actingClassroomId ?? ''
    const signature = boardShareExternalStudentIds.join(',')
    const previous = boardShareExternalStudentsRef.current
    boardShareExternalStudentsRef.current = { classroomId, signature }
    if (!classroomId) return
    if (!previous || previous.classroomId !== classroomId) return
    if (previous.signature === signature) return
    const currentBoardState = boardStateRef.current
    if (!currentBoardState) return
    publishBoardStateSnapshotRef.current(currentBoardState)
  }, [actingClassroomId, boardShareExternalStudentIds, boardStateRef])

  const handleBoardStateChange = useCallback((nextBoardState: PersistedBoardState, meta: { userInitiated: boolean } = { userInitiated: true }) => {
    // ★クロス教室汚染防止（厳守）: userInitiated:false（教室切替・ロード・受動同期）では
    // 一切の書き込み/リモート同期を起こさない。ここで writePendingWorkspaceSnapshotForRemoteSync
    // を呼ぶと、acting教室とメモリ上データが食い違う切替直後の窓で他教室データを書き込み得る
    // （2026-06-06 / 2026-06-13 のクロス汚染パターン）。集団授業の変更も例外にしない。
    // ★setBoardState の前に測る(後だと今回の publish の中身が署名に入る)。
    const hasUnsavedUserEditBeforePublish = hasUnsavedUserEditBeforeBoardPublish({
      signatureBeforePublish: buildCurrentDataSignature(),
      cleanSignature: cleanSignatureRef.current,
      cleanSignatureAtLastUserEdit: cleanSignatureAtLastUserBoardEditRef.current,
    })
    if (meta.userInitiated) cleanSignatureAtLastUserBoardEditRef.current = cleanSignatureRef.current
    setBoardState(nextBoardState)
    const cleanMarking = resolveBoardStateChangeCleanMarking({
      userInitiated: meta.userInitiated,
      pendingUnsavedRestore: pendingUnsavedUndoSnapshotRestoreRef.current,
      hasUnsavedUserEditBeforePublish,
    })
    if (cleanMarking.consumePendingUnsavedRestore) pendingUnsavedUndoSnapshotRestoreRef.current = false
    if (!cleanMarking.persist) {
      if (cleanMarking.markClean) markStateLoadedClean()
      return
    }
    writePendingWorkspaceSnapshotForRemoteSync()
    if (boardShareStateChangePublishTimerRef.current) window.clearTimeout(boardShareStateChangePublishTimerRef.current)
    boardShareStateChangePublishTimerRef.current = window.setTimeout(() => {
      boardShareStateChangePublishTimerRef.current = null
      publishBoardStateSnapshot(nextBoardState)
    }, 250)
  }, [buildCurrentDataSignature, cleanSignatureRef, markStateLoadedClean, publishBoardStateSnapshot, setBoardState, writePendingWorkspaceSnapshotForRemoteSync])

  useEffect(() => {
    if (screen !== 'developer') return
    if (!currentUser || currentUser.role === 'developer') return
    setScreen('board')
  }, [currentUser, screen])

  const addClassroom = useCallback((input?: AddClassroomOptions) => {
    if (isRemoteBackendEnabled) {
      const firebaseUser = getFirebaseCurrentUser()
      if (!firebaseUser || (remoteSessionUserId && firebaseUser.uid !== remoteSessionUserId)) {
        const message = 'Firebase のログイン状態を確認できません。再ログイン後にもう一度教室追加を実行してください。'
        setPersistenceMessage(message)
        window.alert(message)
        return
      }

      const classroomName = input?.classroomName?.trim() ?? window.prompt('追加する教室名を入力してください。', `新規教室 ${workspaceClassrooms.length + 1}`)?.trim() ?? ''
      if (!classroomName) {
        setPersistenceMessage('教室追加をキャンセルしました。')
        return
      }

      const managerName = input?.managerName?.trim() ?? window.prompt('管理者名を入力してください。', `教室管理者 ${workspaceClassrooms.length + 1}`)?.trim() ?? ''
      if (!managerName) {
        setPersistenceMessage('教室追加をキャンセルしました。')
        return
      }

      const managerEmail = input?.managerEmail?.trim() ?? window.prompt('管理者メールアドレスを入力してください。', '')?.trim() ?? ''

      const contractStartDate = input?.contractStartDate?.trim() || getTodayDateValue()
      const contractEndDate = input?.contractEndDate?.trim() || ''

      const managerPassword = input?.managerPassword?.trim() ?? ''
      const managerUserId = input?.managerUserId?.trim() ?? ''

      if (managerUserId) {
        setPersistenceMessage('教室を追加しています…')

        void provisionFirebaseWorkspaceClassroomWithExistingUid({
          classroomName,
          managerName,
          managerEmail,
          managerUserId,
          contractStartDate,
          contractEndDate,
          initialPayload: buildEmptyClassroomPayload(),
        }).then(async (result) => {
          await reloadRemoteWorkspace('教室を追加しました。既存の Firebase Auth UID を管理者として割り当てました。', result.classroomId)
          window.alert([
            `${classroomName} を追加しました。`,
            `管理者メール: ${managerEmail}`,
            `管理者 UID: ${managerUserId}`,
            'Firebase Auth 側で設定した既存パスワードをそのまま使用してください。',
          ].join('\n'))
        }).catch((error) => {
          const message = error instanceof Error ? error.message : '教室追加に失敗しました。'
          setPersistenceMessage(message)
          window.alert('教室追加に失敗しました: ' + message)
        })
        return
      }

      if (!isRemoteAdminAutomationEnabled) {
        const temporaryPassword = managerPassword || ('Koma' + Math.random().toString(36).slice(2, 8) + '!')
        setPersistenceMessage('管理者アカウントを作成しています…')

        void (async () => {
          try {
            const createdUid = await createFirebaseAuthUser(managerEmail, temporaryPassword)
            const result = await provisionFirebaseWorkspaceClassroomWithExistingUid({
              classroomName,
              managerName,
              managerEmail,
              managerUserId: createdUid,
              contractStartDate,
              contractEndDate,
              initialPayload: buildEmptyClassroomPayload(),
            })
            await reloadRemoteWorkspace('教室を追加しました。管理者アカウントを発行しました。', result.classroomId)
            window.alert([
              `${classroomName} を追加しました。`,
              `管理者メール: ${managerEmail}`,
              `初期パスワード: ${temporaryPassword}`,
              '初回ログイン後に管理者自身で変更してください。',
            ].join('\n'))
          } catch (error) {
            const message = error instanceof Error ? error.message : '教室追加に失敗しました。'
            setPersistenceMessage(message)
          }
        })()
        return
      }

      setPersistenceMessage('教室を追加しています…')

      void provisionFirebaseWorkspaceClassroom({
        classroomName,
        managerName,
        managerEmail,
        managerPassword: managerPassword || undefined,
        contractStartDate,
        contractEndDate,
        initialPayload: buildEmptyClassroomPayload(),
      }).then(async (result) => {
        await reloadRemoteWorkspace('教室を追加しました。管理者アカウントを Firebase Auth に発行しました。', result.classroomId)
        window.alert([
          `${classroomName} を追加しました。`,
          `管理者メール: ${managerEmail}`,
          `初期パスワード: ${result.temporaryPassword}`,
          '初回ログイン後に管理者自身で変更してください。',
        ].join('\n'))
      }).catch((error) => {
        const message = error instanceof Error ? error.message : '教室追加に失敗しました。'
        setPersistenceMessage(message)
        window.alert('教室追加に失敗しました: ' + message)
      })
      return
    }

    const classroomId = createDraftId('classroom')
    const managerId = createDraftId('manager')
    const nextClassroom: WorkspaceClassroom = {
      id: classroomId,
      name: `新規教室 ${workspaceClassrooms.length + 1}`,
      contractStatus: 'active',
      contractStartDate: getTodayDateValue(),
      contractEndDate: '',
      managerUserId: managerId,
      isTemporarilySuspended: false,
      temporarySuspensionReason: '',
      data: buildEmptyClassroomPayload(),
    }
    const nextManager: WorkspaceUser = {
      id: managerId,
      name: `教室管理者 ${workspaceClassrooms.length + 1}`,
      email: `${classroomId}@example.local`,
      role: 'manager',
      assignedClassroomId: classroomId,
    }
    setWorkspaceUsers((current) => [...current, nextManager])
    setWorkspaceClassrooms((current) => [...current, nextClassroom])
    setPersistenceMessage('教室を追加しました。管理者アカウントと契約状態を確認してください。')
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, reloadRemoteWorkspace, remoteSessionUserId, workspaceClassrooms.length])

  const updateClassroom = useCallback((classroomId: string, updates: {
    name?: string
    contractStatus?: WorkspaceClassroom['contractStatus']
    contractStartDate?: string
    contractEndDate?: string
    managerName?: string
    managerEmail?: string
    studentUnitPrice?: number
  }) => {
    const targetClassroom = workspaceClassrooms.find((classroom) => classroom.id === classroomId)
    if (!targetClassroom) return
    const currentManager = workspaceUsers.find((user) => user.id === targetClassroom.managerUserId)
    if (!currentManager) return

    const nextClassroom: WorkspaceClassroom = {
      ...targetClassroom,
      name: updates.name ?? targetClassroom.name,
      contractStatus: updates.contractStatus ?? targetClassroom.contractStatus,
      contractStartDate: updates.contractStartDate ?? targetClassroom.contractStartDate,
      contractEndDate: updates.contractEndDate ?? targetClassroom.contractEndDate,
      isTemporarilySuspended: (updates.contractStatus ?? targetClassroom.contractStatus) === 'suspended' ? false : targetClassroom.isTemporarilySuspended,
      temporarySuspensionReason: (updates.contractStatus ?? targetClassroom.contractStatus) === 'suspended' ? '' : targetClassroom.temporarySuspensionReason,
      studentUnitPrice: updates.studentUnitPrice ?? targetClassroom.studentUnitPrice,
    }
    const nextManager: WorkspaceUser = {
      ...currentManager,
      name: updates.managerName ?? currentManager.name,
      email: updates.managerEmail ?? currentManager.email,
    }

    setWorkspaceClassrooms((current) => current.map((classroom) => {
      if (classroom.id !== classroomId) return classroom
      return nextClassroom
    }))
    setWorkspaceUsers((current) => current.map((user) => {
      if (user.id !== targetClassroom.managerUserId) return user
      return nextManager
    }))

    if (isRemoteBackendEnabled) {
      queueRemoteWorkspaceClassroomUpdate({
        classroomId,
        classroomName: nextClassroom.name,
        managerName: nextManager.name,
        managerEmail: nextManager.email,
        contractStatus: nextClassroom.contractStatus,
        contractStartDate: nextClassroom.contractStartDate,
        contractEndDate: nextClassroom.contractEndDate,
      })
    }

    setPersistenceMessage('教室設定を更新しました。')
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, queueRemoteWorkspaceClassroomUpdate, workspaceClassrooms, workspaceUsers])

  const replaceClassroomManagerUid = useCallback((classroomId: string, managerUserId: string, managerEmail: string) => {
    if (!isRemoteBackendEnabled) {
      setPersistenceMessage('管理者 UID の差し替えは Firebase 運用時のみ利用できます。')
      return
    }

    const normalizedManagerUserId = managerUserId.trim()
    const normalizedManagerEmail = managerEmail.trim()
    if (!normalizedManagerUserId) {
      setPersistenceMessage('差し替え先の管理者 UID を入力してください。')
      return
    }
    if (!normalizedManagerEmail) {
      setPersistenceMessage('差し替え先の管理者メールアドレスを入力してください。')
      return
    }

    const targetClassroom = workspaceClassrooms.find((classroom) => classroom.id === classroomId)
    if (!targetClassroom) return

    if (normalizedManagerUserId === targetClassroom.managerUserId) {
      setPersistenceMessage('現在と同じ UID のため、差し替えは不要です。')
      return
    }

    const currentManager = workspaceUsers.find((user) => user.id === targetClassroom.managerUserId)
    if (!currentManager) {
      setPersistenceMessage('現在の管理者情報が見つからないため、UID を差し替えできません。')
      return
    }

    const confirmed = window.confirm(`「${targetClassroom.name || 'この教室'}」の管理者 UID を ${normalizedManagerUserId} に差し替えます。続行しますか?`)
    if (!confirmed) {
      setPersistenceMessage('管理者 UID の差し替えをキャンセルしました。')
      return
    }

    void reassignFirebaseWorkspaceClassroomManagerWithExistingUid({
      classroomId,
      managerName: currentManager.name,
      managerEmail: normalizedManagerEmail,
      managerUserId: normalizedManagerUserId,
    }).then(async (result) => {
      const successMessage = result.cleanupWarning
        ? `管理者 UID を差し替えました。${result.cleanupWarning}`
        : isRemoteAdminAutomationEnabled
          ? '管理者 UID を差し替えました。旧 Authentication ユーザーも削除しました。'
          : '管理者 UID を差し替えました。旧 Authentication ユーザーの削除は Firebase Console で確認してください。'
      await reloadRemoteWorkspace(successMessage, classroomId)
    }).catch((error) => {
      const message = error instanceof Error ? error.message : '管理者 UID の差し替えに失敗しました。'
      setPersistenceMessage(message)
    })
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, reloadRemoteWorkspace, workspaceClassrooms, workspaceUsers])

  // 未消化の講習/振替が残る生徒ID→残数（盤面から持ち上げる）。BasicDataScreen の削除確認で誤削除を警告する。
  const [studentDeletionStockSummary, setStudentDeletionStockSummary] = useState<StudentDeletionStockSummary>({})
  const studentDeletionStockSignatureRef = useRef('{}')
  const handleDeletionStockSummaryChange = useCallback((summary: StudentDeletionStockSummary) => {
    const signature = JSON.stringify(summary)
    if (signature === studentDeletionStockSignatureRef.current) return
    studentDeletionStockSignatureRef.current = signature
    setStudentDeletionStockSummary(summary)
  }, [])
  // 退塾取消(オーナー確定 2026-11-05・withdrawGuard.ts): 盤面の退塾スイープが消した席・出欠記録を、名簿行の
  // withdrawSweepRemovedLessons へ追記する(「退塾取消」の確認画面の「戻らない授業」)。高3卒業の退塾日 自動入力と同じく
  // 盤面の外から students を書くので、編集 state の出所が開いている教室と一致するときだけ書く(INV-08)。
  // 追記するものが無ければ同じ配列が返る(=未保存にならない)。保存は盤面の掃除と同じ手動保存に載る。
  const handleStudentWithdrawSweepApplied = useCallback((results: Array<{ studentId: string; removedLessons: StudentWithdrawRemovedLesson[] }>) => {
    if (!actingClassroomId || loadedEditingClassroomIdRef.current !== actingClassroomId) return
    setStudents((current) => appendStudentWithdrawSweepRemovedLessons(current, results))
  }, [actingClassroomId, setStudents])
  // 削除時のログインアカウント再認証（本番=firebase のみ。ローカル開発はログインアカウントが無いので不要）。
  // 教室削除(deleteClassroom)と同じ reauthenticateFirebaseUser を流用する。
  const verifyDeletePassword = useCallback(async (password: string) => {
    if (!isRemoteBackendEnabled) return true
    try {
      await reauthenticateFirebaseUser(password)
      return true
    } catch {
      return false
    }
  }, [isRemoteBackendEnabled])

  const deleteClassroom = useCallback(async (classroomId: string, password: string) => {
    if (isRemoteBackendEnabled) {
      try {
        await reauthenticateFirebaseUser(password)
      } catch {
        setPersistenceMessage('ログインパスワードが一致しないため、教室を削除できませんでした。')
        return
      }

      const targetClassroom = workspaceClassrooms.find((classroom) => classroom.id === classroomId)
      if (!targetClassroom) return

      const confirmed = window.confirm(`「${targetClassroom.name || 'この教室'}」を削除します。続行しますか?`)
      if (!confirmed) {
        setPersistenceMessage('教室削除をキャンセルしました。')
        return
      }

      const fallbackClassroomId = actingClassroomId === classroomId
        ? (workspaceClassrooms.find((classroom) => classroom.id !== classroomId)?.id ?? null)
        : actingClassroomId

      try {
        const deleteOperation = isRemoteAdminAutomationEnabled
          ? deleteFirebaseWorkspaceClassroom({ classroomId })
          : deleteFirebaseWorkspaceClassroomDirect({ classroomId })
        await deleteOperation
        await reloadRemoteWorkspace('教室を削除しました。', fallbackClassroomId)
      } catch (error) {
        const message = error instanceof Error ? error.message : '教室削除に失敗しました。'
        setPersistenceMessage(message)
        window.alert('教室削除に失敗しました: ' + message)
      }
      return
    }

    if (workspaceClassrooms.length <= 1) {
      setPersistenceMessage('最後の1教室は削除できません。')
      return
    }

    const targetClassroom = workspaceClassrooms.find((classroom) => classroom.id === classroomId)
    if (!targetClassroom) return

    setWorkspaceClassrooms((current) => current.filter((classroom) => classroom.id !== classroomId))
    setWorkspaceUsers((current) => current.filter((user) => user.id !== targetClassroom.managerUserId))
    if (actingClassroomId === classroomId) {
      const fallback = workspaceClassrooms.find((classroom) => classroom.id !== classroomId)
      if (fallback) openClassroom(fallback.id, currentUser?.role === 'developer' ? 'developer' : fallback.data.screen)
    }
    setPersistenceMessage('教室を削除しました。開発者バックアップまたは自動バックアップから復元できます。')
  }, [actingClassroomId, currentUser?.role, isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, openClassroom, reloadRemoteWorkspace, workspaceClassrooms])
  const toggleContractedClassroomsTemporarySuspension = useCallback(() => {
    const contractedClassrooms = workspaceClassrooms.filter((classroom) => classroom.contractStatus === 'active')
    if (contractedClassrooms.length === 0) {
      setPersistenceMessage('契約中の教室がないため、一時利用停止の対象がありません。')
      return
    }

    if (contractedClassrooms.every((classroom) => classroom.isTemporarilySuspended)) {
      setWorkspaceClassrooms((current) => current.map((classroom) => classroom.contractStatus === 'active'
        ? { ...classroom, isTemporarilySuspended: false, temporarySuspensionReason: '' }
        : classroom))
      setPersistenceMessage('契約中教室の一時利用停止を解除しました。')
      return
    }

    const normalizedReason = bulkTemporarySuspensionReason.trim()
    if (!normalizedReason) {
      setPersistenceMessage('一時停止理由を入力してください。')
      return
    }

    setWorkspaceClassrooms((current) => current.map((classroom) => classroom.contractStatus === 'active'
      ? { ...classroom, isTemporarilySuspended: true, temporarySuspensionReason: normalizedReason }
      : classroom))
    setPersistenceMessage('契約中教室を一時利用停止に変更しました。')
  }, [bulkTemporarySuspensionReason, workspaceClassrooms])

  const syncDeveloperCloudAutoBackups = useCallback(async (handleOverride?: DeveloperCloudBackupDirectoryHandle | null) => {
    if (!developerCloudBackupEnabled) return { synced: false, message: '' }
    if (!isRemoteBackendEnabled || !isRemoteAdminAutomationEnabled) return { synced: false, message: '' }

    if (!isDeveloperCloudBackupSupported()) {
      const message = 'このブラウザでは保存フォルダ連携を利用できません。'
      setDeveloperCloudBackupStatus(message)
      return { synced: false, message }
    }

    const targetHandle = handleOverride ?? developerCloudBackupHandle
    if (!targetHandle) {
      const message = '保存フォルダが見つかりません。開発者画面から再接続してください。'
      setDeveloperCloudBackupStatus(message)
      return { synced: false, message }
    }

    const granted = await ensureDeveloperCloudBackupPermission(targetHandle)
    if (!granted) {
      const message = '保存フォルダへの書き込み権限がありません。再設定してください。'
      setDeveloperCloudBackupStatus(message)
      return { synced: false, message }
    }

    const folderName = developerCloudBackupFolderName || targetHandle.name

    // サーバーバックアップ一覧を取得して未同期分をダウンロード・書き込み
    const summaries = await listFirebaseServerAutoBackupSummaries()
    setServerAutoBackupSummaries(summaries)
    const unsyncedSummaries = summaries.filter((s) => !developerCloudSyncedAutoBackupKeys.includes(s.backupDateKey))
    if (unsyncedSummaries.length === 0) {
      const message = `${folderName}: 同期済みです。(${summaries.length} 件)`
      setDeveloperCloudBackupStatus(message)
      return { synced: true, message }
    }

    setDeveloperCloudBackupStatus(`${folderName}: ${unsyncedSummaries.length} 件のバックアップを同期中…`)
    const newlySyncedKeys: string[] = []
    for (const summary of unsyncedSummaries) {
      try {
        // 形式は要約の layout で読み分ける(旧形式=全体 1 本・教室別形式=目次→教室ごと→組み立て・§10-5)。手元のファイルの形は変えない(1 時点 1 ファイル)。
        // ローカル同期の経路では復元前の控え(incident)を書かない(purpose: 'local-sync'・Q8・AC-B17)。
        const snapshotJson = await downloadFirebaseServerAutoBackupJson(summary, { purpose: 'local-sync' })
        const fileName = formatPreciseBackupFileName(summary.savedAt, '開発者バックアップ_自動保存')
        await writeTextFileToDeveloperCloudDirectory(targetHandle, fileName, snapshotJson)
        newlySyncedKeys.push(summary.backupDateKey)
      } catch {
        // 1件の失敗で全体を止めない
      }
    }

    if (newlySyncedKeys.length > 0) {
      setDeveloperCloudSyncedAutoBackupKeys((current) => [...current, ...newlySyncedKeys])
    }

    const message = `${folderName}: ${newlySyncedKeys.length} 件を同期しました。(全 ${summaries.length} 件)`
    setDeveloperCloudBackupStatus(message)
    return { synced: true, message }
  }, [developerCloudBackupEnabled, developerCloudBackupFolderName, developerCloudBackupHandle, developerCloudSyncedAutoBackupKeys, isRemoteAdminAutomationEnabled, isRemoteBackendEnabled])

  const connectDeveloperCloudBackupFolder = useCallback(async () => {
    if (!isDeveloperCloudBackupSupported()) {
      setDeveloperCloudBackupStatus('このブラウザでは保存フォルダ連携を利用できません。')
      setPersistenceMessage('保存フォルダの設定に失敗しました。対応ブラウザで開いてください。')
      return
    }

    try {
      const handle = await getDeveloperCloudBackupRuntimeWindow().showDirectoryPicker?.({ mode: 'readwrite' })
      if (!handle) {
        setDeveloperCloudBackupStatus('保存フォルダの選択をキャンセルしました。')
        return
      }

      const granted = await ensureDeveloperCloudBackupPermission(handle)
      if (!granted) {
        setDeveloperCloudBackupStatus('保存フォルダへの書き込み権限がありません。')
        setPersistenceMessage('保存フォルダの権限取得に失敗しました。')
        return
      }

      const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
      await syncWorkspaceArtifactsToDeveloperCloudDirectory(snapshot, handle)

      setDeveloperCloudBackupHandle(handle)
      setDeveloperCloudBackupEnabled(true)
      setDeveloperCloudBackupFolderName(handle.name)
      setDeveloperCloudSyncedAutoBackupKeys([])
      const persisted = await saveDeveloperCloudBackupHandle(handle)
      setDeveloperCloudBackupStatus(persisted
        ? `${handle.name} を保存フォルダに設定しました。`
        : `${handle.name} を保存フォルダに設定しました。再起動後は再選択が必要です。`)
      setPersistenceMessage(persisted
        ? '保存フォルダを設定しました。以後はサーバーバックアップ一覧取得時に最新バックアップを同期します。'
        : '保存フォルダを設定しました。今のセッション中は有効ですが、再起動後は再選択が必要です。')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setDeveloperCloudBackupStatus('保存フォルダの選択をキャンセルしました。')
        return
      }
      const message = error instanceof Error ? error.message : '保存フォルダの設定に失敗しました。'
      setDeveloperCloudBackupStatus(`保存フォルダの設定に失敗しました。${message}`)
      setPersistenceMessage(`保存フォルダの設定に失敗しました。${message}`)
    }
  }, [buildWorkspaceSnapshot])

  const disconnectDeveloperCloudBackupFolder = useCallback(async () => {
    setDeveloperCloudBackupEnabled(false)
    setDeveloperCloudBackupFolderName('')
    setDeveloperCloudBackupHandle(null)
    setDeveloperCloudSyncedAutoBackupKeys([])
    setDeveloperCloudBackupStatus('保存フォルダへの自動保存を停止しました。')
    await clearDeveloperCloudBackupHandle()
    setPersistenceMessage('保存フォルダへの自動保存を停止しました。')
  }, [])

  const openDeveloperRestoreModal = useCallback((restoringSnapshot: WorkspaceSnapshot, sourceLabel: string, dataTimestampLabel?: string) => {
    const currentSnapshot = buildWorkspaceSnapshot(new Date().toISOString())
    setDeveloperRestoreModalState(buildDeveloperRestoreModalState(currentSnapshot, restoringSnapshot, sourceLabel, dataTimestampLabel))
  }, [buildWorkspaceSnapshot])

  const closeDeveloperRestoreModal = useCallback(() => {
    setDeveloperRestoreModalState(null)
  }, [])

  const toggleDeveloperRestoreClassroom = useCallback((classroomId: string) => {
    setDeveloperRestoreModalState((current) => {
      if (!current) return current
      return {
        ...current,
        options: current.options.map((option) => option.classroomId === classroomId
          ? { ...option, selected: !option.selected }
          : option),
      }
    })
  }, [])

  const setAllDeveloperRestoreSelections = useCallback((selected: boolean) => {
    setDeveloperRestoreModalState((current) => {
      if (!current) return current
      return {
        ...current,
        options: current.options.map((option) => ({ ...option, selected })),
      }
    })
  }, [])

  const confirmDeveloperRestoreModal = useCallback(() => {
    if (!developerRestoreModalState) return
    const restoreByClassroomId = new Map(developerRestoreModalState.options.map((option) => [option.classroomId, option.selected]))
    const mergeResult = buildWorkspaceSnapshotMergeFromSelection(
      developerRestoreModalState.currentSnapshot,
      developerRestoreModalState.restoringSnapshot,
      restoreByClassroomId,
    )
    if (mergeResult.restoredCount === 0) {
      setPersistenceMessage('復元対象の教室が選択されなかったため、現在の状態を維持しました。')
      setDeveloperRestoreModalState(null)
      return
    }
    saveUndoSnapshot('開発者バックアップ復元')
    // INV-08(段階 C・§9-4-3): 復元の直後は全量で送る(部品の台帳を消す)。
    clearClassroomSnapshotPartsLedger()
    applyWorkspaceSnapshot(mergeResult.snapshot, `選択した教室だけ${developerRestoreModalState.sourceLabel}から復元しました。`)
    setDeveloperRestoreModalState(null)

    // 復元した教室は acting 教室とは限らない(例: 開発用を開いたまま日大前だけ復元)。
    // 全教室書き込みフォールバックを廃止したため、復元した教室IDを明示的に対象指定して
    // Firebase へ保存する(選択した教室「だけ」を確実に永続化し、他教室は一切触らない)。
    if (isRemoteBackendEnabled && remoteSessionUserId) {
      const restoredClassroomIds = Array.from(restoreByClassroomId.entries())
        .filter(([, selected]) => selected)
        .map(([classroomId]) => classroomId)
        .filter((classroomId) => mergeResult.snapshot.classrooms.some((classroom) => classroom.id === classroomId))
      if (restoredClassroomIds.length > 0) {
        queueFirebaseWorkspaceSync(mergeResult.snapshot, true, true, restoredClassroomIds, {
          onSuccess: () => setPersistenceMessage(`選択した教室(${restoredClassroomIds.length}件)を復元し、Firebase へ保存しました。`),
          onFailure: (error) => setPersistenceMessage(`復元しましたが Firebase 保存に失敗しました。${error instanceof Error ? error.message : ''}`),
        })
      }
    }
  }, [applyWorkspaceSnapshot, developerRestoreModalState, isRemoteBackendEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId, saveUndoSnapshot])

  const loginAsUser = useCallback((userId: string) => {
    syncCurrentClassroomData(actingClassroomId)
    const nextUser = workspaceUsers.find((user) => user.id === userId)
    if (!nextUser) return

    setCurrentUserId(userId)
    if (nextUser.role === 'developer') {
      setScreen('developer')
      return
    }

    const classroomId = nextUser.assignedClassroomId
    if (classroomId) openClassroom(classroomId)
  }, [actingClassroomId, openClassroom, syncCurrentClassroomData, workspaceUsers])

  const submitRemoteLogin = useCallback(async () => {
    const normalizedEmail = remoteLoginEmail.trim()
    if (!normalizedEmail || !remoteLoginPassword) {
      setRemoteAuthMessage('メールアドレスとパスワードを入力してください。')
      return
    }

    setIsRemoteLoginSubmitting(true)
    setRemoteAuthMessage('')

    try {
      await signInToFirebaseWithPassword(normalizedEmail, remoteLoginPassword)
      setPersistenceMessage('ログインしました。教室データを読み込みます。')
      setRemoteLoginPassword('')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ログインに失敗しました。'
      setRemoteAuthMessage(message)
    } finally {
      setIsRemoteLoginSubmitting(false)
    }
  }, [remoteLoginEmail, remoteLoginPassword])

  const submitPasswordReset = useCallback(async () => {
    const normalizedEmail = remoteLoginEmail.trim()
    if (!normalizedEmail) {
      setRemoteAuthMessage('パスワードリセット用のメールアドレスを入力してください。')
      return
    }
    try {
      await sendFirebasePasswordResetEmail(normalizedEmail)
      setRemoteAuthMessage(`${normalizedEmail} にパスワードリセットメールを送信しました。メール内のリンクから再設定してください。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'パスワードリセットメールの送信に失敗しました。'
      setRemoteAuthMessage(message)
    }
  }, [remoteLoginEmail])

  const logout = useCallback(() => {
    // 開発者画面からのログアウトでは教室を保存しない(2026-11-04)。開発者画面へ戻った時点で保存は出しているので、
    // ここで最後に開いていた教室(本番教室のこともある)の保存を出すと、サインアウトと競合して「ログインしてください」で断られ、
    // 次のログイン後に「日大前の保存に失敗」のような誤った失敗表示が出ていた(書き込みは起きていない)。
    const shouldPersistBeforeLogout = shouldSyncCurrentClassroomBeforeOpen(screenRef.current, currentUser?.role)
    if (shouldPersistBeforeLogout) syncCurrentClassroomData(actingClassroomId)
    const silentFailure = shouldSilenceSaveFailureOnDeveloperReturn({ screen: screenRef.current, role: currentUser?.role, isDevelopmentClassroom: isActingDevelopmentClassroomRef.current })
    const queuedSnapshot = shouldPersistBeforeLogout ? queueCurrentWorkspaceSnapshotPersistence({ silentFailure }) : null
    setSubmissionAcknowledgements([])
    resetParentAbsenceNoticeState()
    // 【本番データ混入防止】アカウント切替で前セッションの「直前に戻す(undo)」が残ると、
    // 別教室にログインした画面にバナーが出て、押すと前教室のデータを現在の教室へ書き込んでしまう。
    // ログアウト時に必ず undo を破棄する(在庫の取り違えを断つ)。
    setUndoSnapshot(null)
    // 確認待ちの復元データ(室長の自教室復元)も同じ経路で必ず捨てる(openClassroom / applyWorkspaceSnapshot / logout の 3 兄弟)。
    setManagerSelfRestorePending(null)
    setDeveloperRestoreModalState(null)
    // 日程表から積んだ一過性の依頼の列も捨てる(openClassroom / applyWorkspaceSnapshot と同じ・INV-08)。
    setStudentScheduleRequestQueue([])
    setTeacherAutoAssignRequestQueue([])
    // 操作ログの未送信バッファも破棄する。残すと、保存失敗で戻された前ユーザーの操作が
    // 次にログインした別ユーザーの保存に相乗りし、実行者(updatedBy)を誤記録する(INV 監査 2026-09-04 指摘)。
    clearOperationEvents()
    clearOperationTraceMemory()
    clearStudentLessonLedgerSyncState()
    // INV-08(段階 C・§9-4-2): 部品の台帳も前のセッションのものを残さない。
    clearClassroomSnapshotPartsLedger()

    if (shouldReturnDeveloperOnLogout(screenRef.current, currentUser?.role)) {
      setScreen('developer')
      setPersistenceMessage(queuedSnapshot && isRemoteBackendEnabled && remoteSessionUserId
        ? '開発者画面に戻りました。教室データを同期しています…'
        : '開発者画面に戻りました。')
      return
    }

    if (isRemoteBackendEnabled) {
      void signOutFromFirebase()
        .then(() => {
          setCurrentUserId('')
          setScreen('board')
          setPersistenceMessage('ログアウトしました。')
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : 'ログアウトに失敗しました。'
          setPersistenceMessage(message)
        })
      return
    }

    setCurrentUserId('')
    setScreen('board')
    setPersistenceMessage('ログアウトしました。')
  }, [actingClassroomId, currentUser?.role, isRemoteBackendEnabled, queueCurrentWorkspaceSnapshotPersistence, remoteSessionUserId, resetParentAbsenceNoticeState, syncCurrentClassroomData])

  const saveBoard = useCallback(() => {
    // クリックした瞬間に必ず「保存中…」表示へ切り替える。後続処理の順序やタイミングに
    // 依存せず、ユーザーが押したことが一目で分かるよう最優先でフラグを立てる。
    updateSavingNow(true)
    const shouldShowManualSaveProgress = isRemoteBackendEnabled && Boolean(remoteSessionUserId)
    if (shouldShowManualSaveProgress) {
      updateRemoteSyncVisible(true)
      setRemoteSyncProgress({ percent: 1, label: SAVE_PROGRESS_LABELS.savingOnDevice, elapsedSeconds: 0 })
    }

    clearDelayedAutoRemoteSyncTimer()
    syncCurrentClassroomData(actingClassroomId)
    if (!remoteSaveInFlightRef.current) remoteSyncStartedAtRef.current = Date.now()

    if (!isSnapshotPersistenceRuntimeEnabled()) {
      updateSavingNow(false)
      updateRemoteSyncVisible(false)
      setRemoteSyncProgress(null)
      setPersistenceMessage('スナップショット保存が無効化されています。')
      return
    }

    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())

    // 保存開始時のデータ署名を記録。保存完了時に現在のデータが当時と同じなら（＝保存中に
    // ユーザーが編集していなければ）clean 署名を更新して「最新データ」表示へ切り替える。
    const signatureAtStart = buildCurrentDataSignature()
    const finalizeClean = () => {
      if (buildCurrentDataSignature() === signatureAtStart) {
        setCleanSignature(signatureAtStart)
      }
    }

    const downloadFallbackBackup = () => {
      try {
        downloadTextFile(
          formatBackupFileName(snapshot.savedAt, '保存失敗時バックアップ'),
          serializeWorkspaceSnapshot(snapshot),
          'application/json',
        )
        return true
      } catch {
        return false
      }
    }

    void (async () => {
      const localResult = await saveWorkspaceSnapshot(snapshot).catch(() => ({ savedToIndexedDb: false, savedToLocalStorage: false }))
      const savedLocally = localResult.savedToIndexedDb || localResult.savedToLocalStorage

        if (savedLocally) {
          setLastSavedAt(snapshot.savedAt)
          if (isRemoteBackendEnabled && remoteSessionUserId) {
            queueFirebaseWorkspaceSync(snapshot, true, true, getCurrentClassroomSyncTargetIds(snapshot), {
              downloadBackupOnFailure: manualFirebaseSaveStabilityEnabled,
            onSuccess: () => {
              finalizeClean()
              updateSavingNow(false)
            },
            onFailure: () => {
              updateSavingNow(false)
            },
          })
            return
          }
          finalizeClean()
          updateSavingNow(false)
          updateRemoteSyncVisible(false)
          setRemoteSyncProgress(null)
          setPersistenceMessage('保存しました。')
          return
        }

        updateSavingNow(false)
        updateRemoteSyncVisible(false)
        setRemoteSyncProgress(null)
        const downloaded = downloadFallbackBackup()
        setPersistenceMessage(downloaded
          ? '保存できなかったため、バックアップを自動ダウンロードしました。'
          : '保存に失敗しました。バックアップを書き出してください。')
        if (downloaded) {
          window.alert(SAVE_FAILURE_GUIDANCE_MESSAGE)
        }
      })()
  }, [actingClassroomId, buildCurrentDataSignature, buildWorkspaceSnapshot, clearDelayedAutoRemoteSyncTimer, getCurrentClassroomSyncTargetIds, isRemoteBackendEnabled, manualFirebaseSaveStabilityEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId, syncCurrentClassroomData, setCleanSignature, updateRemoteSyncVisible, updateSavingNow])

  const hasAnyExistingSetupData = useCallback(() => (
    managers.length > 0
    || teachers.length > 0
    || students.length > 0
    || regularLessons.length > 0
    || hasRegularLessonTemplateAssignments(classroomSettings.regularLessonTemplate)
    || groupLessons.length > 0
    || specialSessions.some((session) => Object.keys(session.studentInputs).length > 0 || Object.keys(session.teacherInputs).length > 0)
    || autoAssignRules.some((rule) => rule.targets.length > 0 || rule.excludeTargets.length > 0)
    || pairConstraints.length > 0
    || boardState !== null
    || (classroomSettings.initialSetupMakeupStocks?.length ?? 0) > 0
    || (classroomSettings.initialSetupLectureStocks?.length ?? 0) > 0
  ), [autoAssignRules, boardState, classroomSettings.initialSetupLectureStocks, classroomSettings.initialSetupMakeupStocks, classroomSettings.regularLessonTemplate, groupLessons.length, managers.length, pairConstraints.length, regularLessons.length, specialSessions, students.length, teachers.length])

  const ensureScheduleSubmissionTokens = useCallback(async (scheduleStartDate: string, scheduleEndDate: string) => {
    const config = getFirebaseBackendConfig()
    if (!config.enabled || !actingClassroomId) return

    // No.201(2026-08-29): 表示範囲に講習が2つ重なると「!== 1 で return」となり、トークン発行と
    // 提出状況の後追い反映(occupiedSlots/reopenedSlots)が止まっていた。日程表のQR・バッジと同じ
    // 選択規則(resolveDisplayedOverlappingSession=表示開始日を含む講習を優先)で1つを選んで続行する。
    // 講師専用の講習(2026-11-03 レビュー指摘 M-1): 生徒日程表と講師日程表が QR を出す講習が違うことがあるので、その両方を処理する
    // (resolveSubmissionTokenTargetSessions。講師専用が無ければ従来どおり 1 件)。
    for (const session of resolveSubmissionTokenTargetSessions(specialSessions, scheduleStartDate, scheduleEndDate)) {
      // 生徒は退塾日の当日から非在籍(2026-09-15 改定)なので、講習開始日が退塾日以降なら対象外(>)。講師は当日在籍のまま(>=)。
      // 講師専用の講習(2026-11-03)は生徒の提出用QRを作らず、生徒の文書も書き直さない(生徒は 0 人として扱う・講師は従来どおり)。
      // 学年ごとの講習期間(2026-12-04・§A-2-4・INV-09): 生徒の在籍はその生徒の期間で見る(項目の無い講習は講習の期間=今と同じ)。
      const activeStudents = isTeacherOnlySpecialSession(session) ? [] : students.filter((s) => isStudentEnrolledForLecturePeriod(session, s))
      const activeTeachers = teachers.filter((t) => t.entryDate <= session.endDate && (!t.withdrawDate || t.withdrawDate === '未定' || t.withdrawDate >= session.startDate))

      // 混入防止(2026-07-09): 検証用教室(開発用教室・テスト教室)では、自教室が発行したものでない(他教室由来/タグ未設定)トークンを
      // 「無し」として扱い、下の ensureSubmissionTokens で自教室タグ付きに再発行させる。これにより
      // (1)他教室トークンが日程表に残らず本番への誤スキャンを構造的に防ぎ、(2)v1.5.415 のガードで
      // 未タグ既存トークンのQRが消えた回帰も解消する(再発行後は owned となりQRが出る)。本番教室は素通し。
      const sessionForIssue = isActingDevelopmentClassroom
        ? { ...session, studentInputs: stripForeignSubmissionTokensFromInputs(session.studentInputs, actingClassroomId), teacherInputs: stripForeignSubmissionTokensFromInputs(session.teacherInputs, actingClassroomId) }
        : session
      const allStudentsHaveTokens = activeStudents.every((s) => sessionForIssue.studentInputs[s.id]?.submissionToken)
      const allTeachersHaveTokens = activeTeachers.every((t) => sessionForIssue.teacherInputs[t.id]?.submissionToken)

      // Build occupied slots from board cells
      const runtimeWindow = getSchedulePopupRuntimeWindow()
      // 盤面データは boardStateRef(最新)から読む。boardState を依存に入れると出席等の編集ごとに
      // この callback の identity が変わり、これを依存する日程表同期 effect が毎編集で再発火して
      // popup を再生成してしまう(メモリ最大スパイク要因)。ref 経由なら呼び出し時に最新を参照しつつ
      // identity を安定化でき、同期は「popup を開いた時/範囲変更時/手動『最新表示』時」だけになる。
      const latestBoardStateForTokens = boardStateRef.current
      const sessionBoardWeeks = ensureWeeksCoverDateRange({
        weeks: latestBoardStateForTokens?.weeks ?? runtimeWindow.__lessonScheduleBoardWeeks ?? [],
        startDate: session.startDate,
        endDate: session.endDate,
        classroomSettings,
        teachers,
        students,
        regularLessons: displayRegularLessons,
      }).weeks
      const sessionCells = buildScheduleCellsForRange({
        range: { startDate: session.startDate, endDate: session.endDate, periodValue: '' },
        fallbackStartDate: session.startDate,
        fallbackEndDate: session.endDate,
        classroomSettings,
        teachers,
        students,
        regularLessons: displayRegularLessons,
        boardWeeks: sessionBoardWeeks,
        suppressedRegularLessonOccurrences: latestBoardStateForTokens?.suppressedRegularLessonOccurrences ?? [],
        boardOnly: isFeatureEnabledForClassroom('boardOnlyScheduleCells', actingClassroom),
      })
      const slotNumbers = Array.from(new Set(sessionCells.map((cell) => cell.slotNumber))).sort((left, right) => left - right)
      // 日程公開(オーナー確定 2026-11-03・機能フラグ lectureSchedulePublishToggle): 非公開の講習は講習コマを提出用QRへ載せない。
      // フラグ OFF の教室は常に公開扱い(従来どおり)。組み立ては純関数 buildSubmissionOccupiedSlotMaps(公開時は切り出し前と同じ結果)。
      // 講師専用の講習(2026-11-03 レビュー指摘 M-2)は公開トグルを出さないので常に公開扱い(講師の提出後の画面を「準備中」にしない・講師側は今のまま)。
      const schedulePublished = resolveSubmissionSchedulePublished(session, isFeatureEnabledForClassroom('lectureSchedulePublishToggle', actingClassroom))
      const schedulePublishToggleEnabled = isFeatureEnabledForClassroom('lectureSchedulePublishToggle', actingClassroom)
      const { studentOccupiedMap, teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
        cells: sessionCells,
        resolveTeacherId: (teacherName) => activeTeachers.find((t) => getTeacherDisplayName(t) === teacherName)?.id ?? null,
        includeLectureLessons: schedulePublished,
        // コマ自身の講習も公開のときだけ載せる(2026-12-04・保護者QR の isLectureEntrySessionPublished と同じ)。
        // 公開中の講習の期間に置いた非公開の講習のコマを出さない。ID が無い・見つからないコマは公開扱い(今どおり)。
        isLectureSessionPublished: (specialSessionId) => {
          if (!specialSessionId) return true
          const ownSession = specialSessions.find((row) => row.id === specialSessionId)
          return ownSession ? resolveSubmissionSchedulePublished(ownSession, schedulePublishToggleEnabled) : true
        },
      })

      // spec-group-lesson §E: 提出ページの集団列(1限の左)に出す、盤面の集団授業コマ(集理/集社)を抽出。
      // key=`${dateKey}_${band}`、value=科目。講習期間内のみ。中3生徒の提出ドキュメントへ載せる。
      const sessionGroupClassSlots: Record<string, string> = {}
      for (const entry of Object.values(latestBoardStateForTokens?.groupClassEntries ?? {})) {
        if (!entry || !entry.subject) continue
        if (entry.dateKey < session.startDate || entry.dateKey > session.endDate) continue
        sessionGroupClassSlots[`${entry.dateKey}_${entry.band}`] = entry.subject
      }
      // spec-group-lesson §C: 集団参加の選択肢は「その講習に少なくとも1回盤面登録された集団科目」だけ出す。
      // 集団を設定しない講習では空配列になり、QR提出ページの集団欄を出さない(中3でも)。
      const sessionGroupClassSubjects = resolveRegisteredGroupClassSubjects(
        latestBoardStateForTokens?.groupClassEntries,
        session.startDate,
        session.endDate,
      )

      const referenceDate = session.startDate
      // オプション欄(開発用教室のみ): 学年共通のオプション文言(行0..4)を QR 提出ドキュメントへ載せる。
      // キーは生徒日程表と同じ scheduleNotes 形式(student:student-option-grade-{学年}-{行})。
      // 重要: 生徒日程表のオプション欄は「今日基準の学年」(currentGradeLabel)でキーを作って保存する。
      //   ここで講習開始日基準の学年で読むと学年が食い違い空文字になり、QR にオプションが出ない不具合になる。
      //   そのため読み取りも生徒日程表と同じ「今日基準の学年」で行う。
      const optionReferenceDate = getReferenceDateKey(new Date())
      const optionFieldEnabled = isFeatureEnabledForClassroom('studentScheduleOptionField', actingClassroom)
      const resolveStudentOptionLabels = (student: StudentRow): string[] => {
        if (!optionFieldEnabled) return []
        const optionGradeLabel = resolveCurrentStudentGradeLabel(student, optionReferenceDate)
        const notes = classroomSettings.scheduleNotes ?? {}
        return Array.from({ length: 5 }, (_, i) => String(notes[`student:student-option-grade-${optionGradeLabel}-${i}`] ?? '').trim())
      }
      const studentsWithSubjects = activeStudents.map((s) => {
        const gradeLabel = resolveCurrentStudentGradeLabel(s, referenceDate)
        const isThirdGrade = gradeLabel === '中3'
        return {
          id: s.id,
          name: getStudentDisplayName(s),
          availableSubjects: getSelectableStudentSubjectsForGrade(gradeLabel),
          // spec-group-lesson §C: 集団授業の希望提出は中3のみ表示。学年は講習開始日基準で判定。
          availableGroupClassSubjects: isThirdGrade ? [...sessionGroupClassSubjects] : [],
          occupiedSlots: studentOccupiedMap.get(s.id) ?? {},
          // spec-group-lesson §E: 集団列は中3のみ。生徒日程表と同じく盤面の集団コマをそのまま反映する。
          groupClassSlots: isThirdGrade ? sessionGroupClassSlots : {},
          optionLabels: resolveStudentOptionLabels(s),
          // 学年ごとの講習期間(§A-2-4・INV-09): 新規文書の期間はその生徒の期間。
          period: resolveStudentLecturePeriod(session, s),
        }
      })
      const teacherList = activeTeachers.map((t) => ({ id: t.id, name: getTeacherDisplayName(t), occupiedSlots: teacherOccupiedMap.get(t.id) ?? {} }))

      const { updatedSession, newTokens } = allStudentsHaveTokens && allTeachersHaveTokens
        ? { updatedSession: sessionForIssue, newTokens: [] }
        : await ensureSubmissionTokens(sessionForIssue, studentsWithSubjects, teacherList, classroomSettings, slotNumbers, { schedulePublished })

      if (newTokens.length > 0) {
        await writeSubmissionDocs(newTokens, actingClassroomId)
        // A4: await 中に届いた別生徒のQR提出反映を巻き戻さないよう、丸ごと置換ではなく current へ
        // 新規発行トークンだけをマージする(reflectIssuedSubmissionTokens=配線ガード経由・テストで固定)。
        reflectIssuedSubmissionTokens(
          setSpecialSessions,
          updatedSession.id,
          newTokens.map((entry) => ({ personType: entry.doc.personType, personId: entry.doc.personId, token: entry.token })),
          updatedSession.updatedAt,
          actingClassroomId,
        )
      }

      // Update occupiedSlots on existing pending submission docs so phone shows current board state
      // 期間(sessionStartDate / sessionEndDate・2026-12-04 §A-2-5): 生徒はその生徒の期間、講師は全体の期間。期間を後から変えたときに
      // 発行済みQRの期間を書き直す(以前は発行時に凍結され変わらなかった)。書くのは配布情報だけ(INV-07)。
      const existingTokenEntries: Array<{ token: string; occupiedSlots: Record<string, string>; slotNumbers: number[]; holidayDates: string[]; groupClassSlots?: Record<string, string>; optionLabels?: string[]; availableSubjects?: string[]; sessionStartDate: string; sessionEndDate: string; reopenedSlots?: string[]; schedulePublished: boolean }> = []
      const newTokenSet = new Set(newTokens.map((t) => t.token))
      const tokenHolidayDates = [...classroomSettings.holidayDates]
      for (const s of activeStudents) {
        const studentInput = updatedSession.studentInputs[s.id]
        const token = studentInput?.submissionToken
        if (token && !newTokenSet.has(token)) {
          const gradeLabel = resolveCurrentStudentGradeLabel(s, referenceDate)
          const isThirdGrade = gradeLabel === '中3'
          const studentPeriod = resolveStudentLecturePeriod(session, s)
          existingTokenEntries.push({ token, occupiedSlots: studentOccupiedMap.get(s.id) ?? {}, slotNumbers, holidayDates: tokenHolidayDates, groupClassSlots: isThirdGrade ? sessionGroupClassSlots : {}, optionLabels: resolveStudentOptionLabels(s), availableSubjects: getSelectableStudentSubjectsForGrade(gradeLabel), sessionStartDate: studentPeriod.startDate, sessionEndDate: studentPeriod.endDate, reopenedSlots: studentInput?.reopenedSlots ?? [], schedulePublished })
          // spec-group-lesson §C: 既配布QR(集団欄なし)でも中3が集団を選べるよう、未提出なら集団科目を後埋め。
          // 盤面に登録された集団科目のみ。空(集団未設定の講習)なら集団欄を出さないよう [] で後埋めする。
          if (!studentInput?.countSubmitted && resolveCurrentStudentGradeLabel(s, referenceDate) === '中3') {
            void updateSubmissionGroupClassEligibility(token, [...sessionGroupClassSubjects], actingClassroomId).catch(() => { /* non-fatal */ })
          }
        }
      }
      for (const t of activeTeachers) {
        const teacherInput = updatedSession.teacherInputs[t.id]
        const token = teacherInput?.submissionToken
        if (token && !newTokenSet.has(token)) {
          existingTokenEntries.push({ token, occupiedSlots: teacherOccupiedMap.get(t.id) ?? {}, slotNumbers, holidayDates: tokenHolidayDates, sessionStartDate: session.startDate, sessionEndDate: session.endDate, reopenedSlots: teacherInput?.reopenedSlots ?? [], schedulePublished })
        }
      }
      if (existingTokenEntries.length > 0) {
        // 本番データ保護(INV-08): 操作中の教室の doc だけに書く。書くのは配布情報だけ(部分更新・INV-07)。
        updateSubmissionOccupiedSlots(existingTokenEntries, actingClassroomId).catch(() => { /* non-fatal */ })
      }
    }
  }, [actingClassroomId, boardStateRef, classroomSettings, displayRegularLessons, isActingDevelopmentClassroom, specialSessions, students, teachers])

  // 日程公開を切り替えた講習は、日程表の表示期間に関係なくその講習の提出用QRをすぐ書き直す(2026-11-03 レビュー指摘 M2)。
  // 上の ensureScheduleSubmissionTokens は「日程表の表示期間に重なる講習」だけを書き直すので、表示期間が別の講習だと
  // 非公開に戻しても講習コマが提出文書に残る・公開にしても提出後の画面が「準備中」のままになる。講習自身の期間を渡せば
  // resolveDisplayedOverlappingSession がその講習を選ぶ。初回と教室の切り替え(前回に無い講習)では動かない。
  // 学年ごとの講習期間(2026-12-04・§A-2-5): 期間(全体・標準・学年ごとの行)を変えた講習も同じ所で、その講習の期間で書き直す
  // (発行済みQRの sessionStartDate / sessionEndDate。学年の期間を使わない講習にも効く)。編集を取り消して戻した方向の変更も書き直す。
  // 日程公開と期間を同時に変えた講習は 1 回だけ書き直す(書き込み回数を増やさない)。
  const previousSchedulePublishedRef = useRef<Map<string, boolean> | null>(null)
  const previousStudentPeriodSignatureRef = useRef<Map<string, string> | null>(null)
  useEffect(() => {
    const changedIds = selectSchedulePublishChangedSessionIds(previousSchedulePublishedRef.current, specialSessions)
    previousSchedulePublishedRef.current = buildSchedulePublishedMap(specialSessions)
    const periodChangedIds = selectStudentPeriodChangedSessionIds(previousStudentPeriodSignatureRef.current, specialSessions)
    previousStudentPeriodSignatureRef.current = buildStudentPeriodSignatureMap(specialSessions)
    for (const sessionId of new Set([...changedIds, ...periodChangedIds])) {
      const session = specialSessions.find((row) => row.id === sessionId)
      if (!session?.startDate || !session.endDate) continue
      void ensureScheduleSubmissionTokens(session.startDate, session.endDate).catch(() => { /* non-fatal: 日程表を開いたときの書き直しで収束 */ })
    }
  }, [ensureScheduleSubmissionTokens, specialSessions])

  const buildPopupBoardWeeksForRange = useCallback((range: ScheduleRangePreference) => {
    const runtimeWindow = getSchedulePopupRuntimeWindow()
    const latestBoardState = boardStateRef.current
    const sourceWeeks = latestBoardState?.weeks ?? runtimeWindow.__lessonScheduleBoardWeeks ?? []
    return ensureWeeksCoverDateRange({
      weeks: sourceWeeks,
      startDate: range.startDate,
      endDate: range.endDate,
      classroomSettings,
      teachers,
      students,
      regularLessons: displayRegularLessons,
    }).weeks
  }, [boardStateRef, classroomSettings, displayRegularLessons, students, teachers])

  // 生徒日程表の振替欄が「未定」(振替先が未配置)を出すための未消化 origin。
  // ★盤面画面(ScheduleBoardScreen)にも同じ同期があるが、基本データ等へ移動して盤面が unmount された
  //   状態でも別タブは開いたまま更新される(この経路が唯一の同期になる)。片方だけ渡さないと
  //   「どちらの同期が最後に走ったか」で振替欄の表示が変わるので、同じ権威関数で同じものを渡す。
  const buildPopupOutstandingMakeupOrigins = useCallback(() => {
    const latestBoardState = boardStateRef.current
    if (!latestBoardState) return []
    return toOutstandingMakeupOriginEntries(buildMakeupStockEntries({
      students,
      teachers,
      regularLessons: displayRegularLessons,
      classroomSettings,
      weeks: latestBoardState.weeks ?? [],
      manualAdjustments: latestBoardState.manualMakeupAdjustments ?? {},
      suppressedOrigins: latestBoardState.suppressedMakeupOrigins ?? {},
      fallbackStudents: latestBoardState.fallbackMakeupStudents ?? {},
      resolveStudentKey: createBoardStudentStockIdResolver(students),
      // INV-06（2026-09-29 拡張）: 保留の下段の振替・欠席記録も消化・欠席由来の走査に含める（盤面画面と同じ入力）。
      templatePendingDesks: latestBoardState.templatePendingDesks,
      // 第 2 版 段 4（INV-06・最終確認の指摘）: 丸ごと振替の組の D' は休日振替を積まない（盤面の rawMakeupStockEntries と同じ入力）。
      wholeDayPairKeys: latestBoardState.suppressedRegularLessonOccurrences ?? [],
    }))
  }, [boardStateRef, classroomSettings, displayRegularLessons, students, teachers])

  const getHighlightedTeacherIdFromBoardState = useCallback((nextBoardState: PersistedBoardState | null | undefined) => {
    const selectedCellId = nextBoardState?.selectedCellId
    const selectedDeskIndex = nextBoardState?.selectedDeskIndex
    if (!selectedCellId || typeof selectedDeskIndex !== 'number' || selectedDeskIndex < 0) return undefined

    const selectedCell = (nextBoardState?.weeks ?? []).flat().find((cell) => cell.id === selectedCellId)
    const selectedDesk = selectedCell?.desks?.[selectedDeskIndex]
    const teacherName = typeof selectedDesk?.teacher === 'string' ? selectedDesk.teacher.trim() : ''
    if (!teacherName) return undefined

    return teachers.find((teacher) => getTeacherDisplayName(teacher) === teacherName)?.id
  }, [teachers])

  // force=false の自動同期は実行しない(ゲート)。日程表の再生成は popup を開いた時/「最新表示」
  // ボタン押下時など明示パス(force=true)のみに限定する。本番では編集→Firestore往復で
  // specialSessions 等が更新され、それを依存する effect が再発火して毎編集で popup を再生成して
  // しまう(メモリ最大スパイク)。トリガを個別に潰すのではなく、ここで一括して自動再生成を止める。
  // rangeOverride を渡すと state 反映待ちなしにその範囲で即同期できる(「最新表示」用)。
  // 混入防止(2026-07-09): 検証用教室(開発用教室・テスト教室)でのみ、日程表へ渡す前に「今開いている教室が発行したものではない」
  // 提出トークンを除去する。検証用教室は他教室の生データをコピーしてテストするため、コピー元(他教室=本番)の
  // トークンが残っていると、日程表がそのQRを表示→スキャンで本番へ誤書き込みする事故が起きる(2026-07-09 実発生)。
  // 本番教室ではこのガードは一切走らない(既存トークン・印刷済みQRは不変)。
  const applyDevelopmentScheduleTokenGuard = useCallback((sessions: SpecialSessionRow[]): SpecialSessionRow[] => {
    if (!isActingDevelopmentClassroom) return sessions
    return sessions.map((session) => ({
      ...session,
      studentInputs: stripForeignSubmissionTokensFromInputs(session.studentInputs, actingClassroomId),
      teacherInputs: stripForeignSubmissionTokensFromInputs(session.teacherInputs, actingClassroomId),
    }))
  }, [isActingDevelopmentClassroom, actingClassroomId])

  const syncStudentSchedulePopup = useCallback((force = false, rangeOverride: ScheduleRangePreference | null = null) => {
    if (!force) return
    const runtimeWindow = getSchedulePopupRuntimeWindow()
    const studentPopup = runtimeWindow.__lessonScheduleStudentWindow
    if (!studentPopup || studentPopup.closed) return
    bumpMemCounter('student-schedule-sync')
    const latestBoardState = boardStateRef.current
    const latestSpecialSessions = specialSessionsRef.current

    const range = buildNormalizedScheduleRange('student', rangeOverride ?? studentScheduleRange, actingClassroomId)
  const scheduleBoardWeeks = buildPopupBoardWeeksForRange(range)

    syncStudentScheduleHtml({
      cells: buildScheduleCellsForRange({
        range,
        fallbackStartDate: range.startDate,
        fallbackEndDate: range.endDate,
        classroomSettings,
        teachers,
        students,
        regularLessons: displayRegularLessons,
        boardWeeks: scheduleBoardWeeks,
        suppressedRegularLessonOccurrences: latestBoardState?.suppressedRegularLessonOccurrences ?? [],
        boardOnly: isFeatureEnabledForClassroom('boardOnlyScheduleCells', actingClassroom),
      }),
      students,
      regularLessons: displayRegularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      scheduleCountAdjustments: latestBoardState?.scheduleCountAdjustments ?? [],
      defaultStartDate: range.startDate,
      defaultEndDate: range.endDate,
      defaultPeriodValue: range.periodValue,
      defaultPersonId: range.personId,
      titleLabel: formatWeeklyScheduleTitle(range.startDate, range.endDate),
      classroomSettings,
      classroomStorageKey: actingClassroomId ?? undefined,
      classroomName: actingClassroom?.name ?? '',
      periodBands: applyDevelopmentScheduleTokenGuard(latestSpecialSessions),
      specialSessions: applyDevelopmentScheduleTokenGuard(latestSpecialSessions),
      outstandingMakeupOrigins: buildPopupOutstandingMakeupOrigins(),
      lazyQrLoading: true,
      showSubmittedQr: true,
      targetWindow: studentPopup,
    })
  }, [actingClassroom?.name, actingClassroomId, applyDevelopmentScheduleTokenGuard, boardStateRef, buildPopupBoardWeeksForRange, buildPopupOutstandingMakeupOrigins, classroomSettings, displayRegularLessons, specialSessionsRef, studentScheduleRange, students, teachers])

  // syncStudentSchedulePopup と同様に force=true の明示パスのみ同期する(自動再生成の停止)。
  const syncTeacherSchedulePopup = useCallback((force = false, rangeOverride: ScheduleRangePreference | null = null) => {
    if (!force) return
    const runtimeWindow = getSchedulePopupRuntimeWindow()
    const teacherPopup = runtimeWindow.__lessonScheduleTeacherWindow
    if (!teacherPopup || teacherPopup.closed) return
    bumpMemCounter('teacher-schedule-sync')
    const latestBoardState = boardStateRef.current
    const latestSpecialSessions = specialSessionsRef.current
    const highlightedTeacherId = getHighlightedTeacherIdFromBoardState(latestBoardState)

    const range = buildNormalizedScheduleRange('teacher', rangeOverride ?? teacherScheduleRange, actingClassroomId)
  const scheduleBoardWeeks = buildPopupBoardWeeksForRange(range)

    syncTeacherScheduleHtml({
      cells: buildScheduleCellsForRange({
        range,
        fallbackStartDate: range.startDate,
        fallbackEndDate: range.endDate,
        classroomSettings,
        teachers,
        students,
        regularLessons: displayRegularLessons,
        boardWeeks: scheduleBoardWeeks,
        suppressedRegularLessonOccurrences: latestBoardState?.suppressedRegularLessonOccurrences ?? [],
        boardOnly: isFeatureEnabledForClassroom('boardOnlyScheduleCells', actingClassroom),
      }),
      teachers,
      students,
      regularLessons: displayRegularLessons,
      regularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
      preTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
      defaultStartDate: range.startDate,
      defaultEndDate: range.endDate,
      defaultPeriodValue: range.periodValue,
      defaultPersonId: range.personId,
      titleLabel: formatWeeklyScheduleTitle(range.startDate, range.endDate),
      classroomSettings,
      classroomStorageKey: actingClassroomId ?? undefined,
      classroomName: actingClassroom?.name ?? '',
      highlightedTeacherId,
      periodBands: applyDevelopmentScheduleTokenGuard(latestSpecialSessions),
      specialSessions: applyDevelopmentScheduleTokenGuard(latestSpecialSessions),
      lazyQrLoading: true,
      showSubmittedQr: true,
      targetWindow: teacherPopup,
    })
  }, [actingClassroom?.name, actingClassroomId, applyDevelopmentScheduleTokenGuard, boardStateRef, buildPopupBoardWeeksForRange, classroomSettings, displayRegularLessons, getHighlightedTeacherIdFromBoardState, specialSessionsRef, students, teacherScheduleRange, teachers])

  // 「後から出席可能に変更」(黄色コマ・2026-07-18)の唯一の適用点。
  // 盤面の確認ダイアログ承認(生徒の配置/移動/入替/手動追加/日程表D&D)と、講師日程表のセルクリック承認
  // (schedule-teacher-reopen-save)の両方がここへ集まる。アプリ内 state(正)へラチェット追記した上で、
  // QR 提出ドキュメントへも反映し、保護者/講師が QR を開いたときに黄色が出るようにする。
  const applyReopenedSlotConversions = useCallback((targets: ReopenSlotTarget[]) => {
    if (targets.length === 0) return
    const updatedAt = new Date().toISOString()
    setSpecialSessions((current) => appendReopenedSlots(current, targets, updatedAt))

    // ドキュメント反映は ref の最新値へ同じ純関数を適用して算出する(冪等なので state 反映との順序に依存しない)。
    const nextSessions = appendReopenedSlots(specialSessionsRef.current, targets, updatedAt)
    const syncedTokens = new Set<string>()
    for (const target of targets) {
      for (const session of nextSessions) {
        const input = target.personType === 'student' ? session.studentInputs[target.personId] : session.teacherInputs[target.personId]
        if (!input?.submissionToken) continue
        if (syncedTokens.has(input.submissionToken)) continue
        // 混入防止(2026-07-09): 検証用教室では自教室発行でないトークンへ書き込まない(登録/解除経路と同じガード)。
        if (isActingDevelopmentClassroom && !isSubmissionTokenOwnedByClassroom(input, actingClassroomId)) continue
        syncedTokens.add(input.submissionToken)
        updateSubmissionReopenedSlots(input.submissionToken, input.reopenedSlots ?? [], actingClassroomId).catch(() => { /* non-fatal: 後追い反映(updateSubmissionOccupiedSlots)で収束 */ })
      }
    }
  }, [actingClassroomId, isActingDevelopmentClassroom, setSpecialSessions, specialSessionsRef])

  // 「開発者へ報告」(2026-09-04 オーナー指示): 利用者がボタン1つで、直近の操作痕跡(端末内リングバッファ)と
  // 報告時点の教室データ(未保存の変更込み)を開発者へ送る。本番データには一切書かない(Cloud Function は
  // 別コレクション developerReports と Storage にだけ書く)。盤面ツールバーと日程表タブの両方から呼ばれる。
  // 盤面の「質問・要望」は別タブで開く(2026-10-29 オーナー指示「AI 回答を見ながら画面操作する可能性があるので」・全教室)。
  // 開けなければ盤面のモーダル。教室を切り替えた・ログアウトしたら閉じる(resetKey・INV-08)。中身は下の developerReportContent。
  const developerReport = useDeveloperReportWindow({ classroomName: actingClassroom?.name ?? '', resetKey: `${actingClassroomId ?? ''}|${currentUserId}` })
  const buildDeveloperReportStudentLedger = (payload: AppSnapshotPayload): DeveloperReportStudentLedger | null => {
    try {
      const ledger = buildStudentLessonLedger({ payload })
      return ledger ? { computedAt: ledger.computedAt, rows: ledger.rows.map(({ studentKey: _studentKey, ...row }) => row), lectureRows: ledger.lectureRows.map(({ sessionId: _sessionId, ...row }) => row) } : null
    } catch {
      return null
    }
  }
  const submitDeveloperReport = useCallback(async (input: { source: DeveloperReportSource; category: DeveloperReportCategory; note: unknown; scheduleContext?: DeveloperReportScheduleContext; attachments?: DeveloperReportAttachment[] }) => {
    if (!actingClassroomId) return { ok: false as const, error: '教室が選択されていません。' }
    const currentScreen = screenRef.current
    const snapshotPayload = buildClassroomSnapshotPayload({
      screen: currentScreen === 'developer' ? 'board' : currentScreen,
      classroomSettings: classroomSettingsRef.current,
      managers: managersRef.current,
      teachers: teachersRef.current,
      // ★保護者用QRの写しトークンは外す(レビュー指摘 2026-09-13)。報告は教室データを Storage へ上げ、
      //   開発者が AI に読ませる前提の資料なので、**生きたベアラートークン**を持ち出し経路に載せない
      //   (再現には不要。権威は studentPortalTokens 側にある)。
      students: stripParentPortalTokensFromStudents<StudentRow>(studentsRef.current),
      regularLessons: regularLessonsRef.current,
      groupLessons: groupLessonsRef.current,
      specialSessions: specialSessionsRef.current,
      autoAssignRules: autoAssignRulesRef.current,
      pairConstraints: pairConstraintsRef.current,
      boardState: boardStateRef.current,
    })
    const body = buildDeveloperReportRequestBody({
      classroomId: actingClassroomId,
      source: input.source,
      category: input.category,
      note: input.note,
      appVersion: __APP_VERSION__,
      userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
      pageUrl: typeof window === 'undefined' ? '' : window.location.href,
      screen: currentScreen,
      boardDirty: hasHydratedSnapshot && dataSignature !== cleanSignatureRef.current,
      lastSavedAt: lastSavedAtRef.current,
      recentOperations: peekOperationTrace(actingClassroomId),
      scheduleContext: input.scheduleContext,
      snapshotPayload,
      attachments: input.attachments,
      // 質問のときだけ、保存時と同じ権威関数で生徒×科目の台帳を計算して同梱する(妥協案 B・2026-10-16)。
      // サーバーは質問に名前が出た生徒の行だけを AI へ渡す。失敗しても報告は送る。
      studentLedger: input.category === 'question' ? buildDeveloperReportStudentLedger(snapshotPayload) : null,
    })
    try {
      const result = await submitDeveloperReportViaFunction(body)
      recordOperationTrace('navigation', `質問・要望を送信 source=${input.source} category=${input.category} reportId=${result.reportId}${result.isTest ? ' (テスト)' : ''}`)
      if (result.aiAnswer || result.aiAnswerError) recordOperationTrace('navigation', `質問への AI 自動回答 reportId=${result.reportId} ${result.aiAnswer ? '回答あり' : `失敗: ${result.aiAnswerError}`}`)
      return { ok: true as const, reportId: result.reportId, isTest: result.isTest === true, ...(result.aiAnswer ? { aiAnswer: result.aiAnswer } : {}), ...(result.aiAnswerError ? { aiAnswerError: result.aiAnswerError } : {}) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      recordOperationTrace('navigation', `質問・要望の送信に失敗 source=${input.source}: ${message}`)
      return { ok: false as const, error: message }
    }
  }, [actingClassroomId, autoAssignRulesRef, boardStateRef, classroomSettingsRef, cleanSignatureRef, dataSignature, groupLessonsRef, hasHydratedSnapshot, lastSavedAtRef, managersRef, pairConstraintsRef, regularLessonsRef, screenRef, specialSessionsRef, studentsRef, teachersRef])
  // 保存できなかった内容の控えを「開発者へ送る」(2026-10-27・オーナー決定)。既存の「質問・要望」と同じ経路で、
  // 控えの教室データと失敗時点までの操作痕跡を送る(開発者へメール)。送れたら控えを消す。
  const sendUnsentCloudSave = useCallback(async (record: UnsentCloudSaveRecord, trigger: 'on-failure' | 'on-open') => {
    try {
      // 次の保存と同時に大きな報告を送ると遅い回線で保存が時間切れになりうるので、保存の通信が終わるのを待つ(最大 60 秒)。
      for (let waited = 0; remoteSaveInFlightRef.current && waited < 60; waited += 1) {
        await new Promise<void>((resolve) => { window.setTimeout(resolve, 1000) })
      }
      // 本文は純関数(送り先は控えの教室・保護者用QRのトークンは外す)。
      const body = buildUnsentCloudSaveReportBody(record, {
        trigger,
        appVersion: __APP_VERSION__,
        userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
        pageUrl: typeof window === 'undefined' ? '' : window.location.href,
      })
      const result = await submitDeveloperReportViaFunction(body)
      await deleteUnsentCloudSaveIfUnchanged(record.classroomId, record.failedAt)
      recordOperationTrace('navigation', `保存できなかった内容を開発者へ送信 trigger=${trigger} reportId=${result.reportId}`)
      window.alert('開発者へ送りました。原因と保存漏れを確認します。')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      recordOperationTrace('navigation', `保存できなかった内容の送信に失敗 trigger=${trigger}: ${message}`)
      window.alert('送れませんでした。保存できなかった内容が端末に残っていれば、次に開いたときにもう一度お知らせします。')
    }
  }, [])
  useEffect(() => {
    sendUnsentCloudSaveRef.current = sendUnsentCloudSave
  }, [sendUnsentCloudSave])
  // 教室を開いたとき、前回の画面で保存できなかった内容の控えが残っていれば「開発者へ送る」を聞く(この画面で教室ごとに 1 回)。
  // ★控えを盤面へ書き戻すことはしない(起動時は常にサーバー最新が正・v1.5.405)。キャンセルなら次回また聞く。
  const checkedUnsentCloudSaveClassroomIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!hasHydratedSnapshot || !actingClassroomId || !remoteSessionUserId) return
    if (checkedUnsentCloudSaveClassroomIdsRef.current.has(actingClassroomId)) return
    checkedUnsentCloudSaveClassroomIdsRef.current.add(actingClassroomId)
    const classroomId = actingClassroomId
    void (async () => {
      const record = await readUnsentCloudSave(classroomId)
      if (!record) return
      if (isUnsentCloudSaveExpired(record)) {
        void deleteUnsentCloudSave(classroomId)
        return
      }
      if (!shouldPromptUnsentCloudSaveOnOpen(record)) return
      if (window.confirm(buildUnsentCloudSaveOpenPrompt(record))) await sendUnsentCloudSaveRef.current?.(record, 'on-open')
    })()
  }, [actingClassroomId, hasHydratedSnapshot, remoteSessionUserId])
  // 確認リストのパネル(上で定義)から最新の submitDeveloperReport を呼べるようにする。
  useLayoutEffect(() => {
    submitDeveloperReportRef.current = submitDeveloperReport
  }, [submitDeveloperReport])
  // 画面エラーの自動捕捉(2026-10-22 案 3・spec-developer-report §D-2): window の例外と未処理の Promise 拒否を痕跡に残し、
  // 教室を開いているときは「質問・要望」と同じ経路(種類 bug・先頭行に目印)で自動報告を送る。歯止めは clientErrorCapture 側
  // (同じエラーは 1 回・1 タブ 3 通まで)。React の描画例外は main.tsx の AppErrorBoundary が同じ入口へ渡す。
  useEffect(() => {
    if (typeof window === 'undefined') return
    setClientErrorAutoReporter({
      submit: (note) => {
        const submit = submitDeveloperReportRef.current
        if (!submit || !actingClassroomIdRef.current) return Promise.resolve({ ok: false as const, error: '教室を開いていないため自動報告は送りません。' })
        return submit({ source: 'board', category: 'bug', note })
      },
      context: () => ({
        appVersion: __APP_VERSION__,
        screen: screenRef.current,
        url: window.location.href,
      }),
    })
    const uninstall = installClientErrorCapture(window, handleCapturedClientError)
    return () => {
      uninstall()
      setClientErrorAutoReporter(null)
    }
  }, [actingClassroomIdRef, screenRef])
  const { runSubmit: runDeveloperReportSubmit } = developerReport
  const handleDeveloperReportSubmit = useCallback(async (note: string, category: DeveloperReportCategory, attachments: DeveloperReportAttachment[] = []) => {
    // 添付画像(2026-10-22): モーダルで撮った／選んだ画像を同じ 1 通に載せる(確認リストと同じ経路・別の送信口は作らない)。
    // 結果は送った回が開いている間だけ出す(送信中に別タブを閉じた・教室を切り替えた後は出さない。報告自体は送れている)。
    await runDeveloperReportSubmit(async () => formatDeveloperReportResultMessage(await submitDeveloperReport({ source: 'board', category, note, ...(attachments.length > 0 ? { attachments } : {}) })))
  }, [runDeveloperReportSubmit, submitDeveloperReport])

  useEffect(() => {
    const handleScheduleRangeMessage = (event: MessageEvent) => {
      const message = event.data
      if (!message) return

      // 操作痕跡: 日程表など別タブからの操作メッセージを残す(開いた直後の ready/refresh は雑音なので除く)。
      if (typeof message.type === 'string' && message.type.startsWith('schedule-') && message.type !== 'schedule-popup-ready' && message.type !== 'schedule-refresh-request') {
        recordOperationTrace('schedule-message', `${message.type}${typeof message.personId === 'string' ? ` personId=${message.personId}` : ''}${typeof message.sessionId === 'string' ? ` sessionId=${message.sessionId}` : ''}`)
      }

      // 「開発者へ報告」(日程表タブ経由)。表示だけ見て「おかしい」と思った報告も本体が送り、結果を別タブへ返す。
      const developerReport = parseScheduleDeveloperReportMessage(message)
      if (developerReport) {
        const replyTarget = event.source as Window | null
        // 一言は必須(2026-09-04 改定)。日程表側モーダルでも検証するが、本体でも同じ規則で弾く。
        const noteError = validateDeveloperReportNote(developerReport.note)
        const submission = noteError
          ? Promise.resolve({ ok: false as const, error: noteError })
          : submitDeveloperReport({ source: 'schedule', category: developerReport.category, note: developerReport.note, scheduleContext: developerReport.scheduleContext, attachments: developerReport.attachments })
        void submission.then((result) => {
          try {
            replyTarget?.postMessage({ type: SCHEDULE_DEVELOPER_REPORT_RESULT_MESSAGE_TYPE, ok: result.ok, message: formatDeveloperReportResultMessage(result) }, '*')
          } catch {
            // 別タブが閉じられていれば何もしない(報告自体は送れている)。
          }
        })
        return
      }

      if (message.type === 'schedule-refresh-request') {
        // 明示リフレッシュ(force=true)
        if (message.viewType === 'student') syncStudentSchedulePopup(true)
        if (message.viewType === 'teacher') syncTeacherSchedulePopup(true)
        return
      }

      if (message.type === 'schedule-popup-ready') {
        // popup を開いた直後の初期同期(force=true)
        if (message.viewType === 'student') {
          const range = buildNormalizedScheduleRange('student', studentScheduleRange, actingClassroomId)
          void ensureScheduleSubmissionTokens(range.startDate, range.endDate)
            .then(() => { syncStudentSchedulePopup(true) })
            .catch(() => { syncStudentSchedulePopup(true) })
        }
        if (message.viewType === 'teacher') {
          const range = buildNormalizedScheduleRange('teacher', teacherScheduleRange, actingClassroomId)
          void ensureScheduleSubmissionTokens(range.startDate, range.endDate)
            .then(() => { syncTeacherSchedulePopup(true) })
            .catch(() => { syncTeacherSchedulePopup(true) })
        }
        return
      }

      if (message.type === 'schedule-student-move-request') {
        // 日程表コマ組み(spec-student-schedule-dnd): 別タブ(生成HTML)のD&D+机選択の確定で送られる。
        // 埋め込みJS(信頼境界外)の入力を純関数で厳密に検証し、mode:'move' の一過性リクエストとして
        // 盤面へ渡す(Issue #46 の規律: App 永続 state に載せ処理側が requestId 一致時のみ消費)。
        const parsedMove = parseScheduleViewMoveMessage(message)
        if (!parsedMove) return
        studentScheduleRequestIdRef.current += 1
        const moveRequest: StudentScheduleRequest = {
          requestId: studentScheduleRequestIdRef.current,
          mode: 'move',
          source: parsedMove.source,
          seat: parsedMove.seat,
        }
        setStudentScheduleRequestQueue((current) => enqueueStudentScheduleRequest(current, moveRequest))
        return
      }

      if (message.type === 'schedule-student-unavailable-save') {
        if (typeof message.sessionId !== 'string' || typeof message.personId !== 'string') return
        // 講師専用の講習には生徒の入力を入れない(生徒日程表には載らないので届かない前提・多重の守り・レビュー指摘 L-3)。
        if (isTeacherOnlySpecialSession(specialSessionsRef.current.find((session) => session.id === message.sessionId))) return
        if (!Array.isArray(message.unavailableSlots) || message.unavailableSlots.some((value: unknown) => typeof value !== 'string')) return

        const updatedAt = new Date().toISOString()
        const unavailableSlots = Array.from(new Set(message.unavailableSlots as string[])).sort((left, right) => left.localeCompare(right, 'ja', { numeric: true }))

        setSpecialSessions((current) => current.map((session) => {
          if (session.id !== message.sessionId) return session

          const previousInput = session.studentInputs[message.personId]
          return {
            ...session,
            studentInputs: {
              ...session.studentInputs,
              [message.personId]: {
                unavailableSlots,
                // 「出席可能に変更」(黄色)は室長所有の上書きレイヤ。明示再構築のため保全する(消すと黄色が剥がれる)。
                reopenedSlots: previousInput?.reopenedSlots ?? [],
                regularBreakSlots: previousInput?.regularBreakSlots ?? [],
                subjectSlots: previousInput?.subjectSlots ?? {},
                subjectDurations: previousInput?.subjectDurations ?? {},
                // spec-group-lesson §C: 明示再構築のため集団参加を保全（spread していないので消えるのを防ぐ）。
                groupClassParticipation: previousInput?.groupClassParticipation ?? {},
                // オプション欄(開発用教室): 明示再構築のためオプションチェックも保全（QR提出値を消さない）。
                optionChecks: previousInput?.optionChecks ?? {},
                regularOnly: Boolean(previousInput?.regularOnly),
                countSubmitted: Boolean(previousInput?.countSubmitted),
                submissionToken: previousInput?.submissionToken,
                updatedAt,
              },
            },
            updatedAt,
          }
        }))
        return
      }

      if (message.type === 'schedule-student-count-save') {
        if (typeof message.sessionId !== 'string' || typeof message.personId !== 'string') return
        // 講師専用の講習には生徒の入力を入れない(生徒日程表には載らないので届かない前提・多重の守り・レビュー指摘 L-3)。
        if (isTeacherOnlySpecialSession(specialSessionsRef.current.find((session) => session.id === message.sessionId))) return

        const rawSubjectSlots = message.subjectSlots && typeof message.subjectSlots === 'object'
          ? message.subjectSlots as Record<string, unknown>
          : {}
        const subjectSlots = Object.entries(rawSubjectSlots).reduce<Record<string, number>>((accumulator, [subject, value]) => {
          const normalizedValue = typeof value === 'number' ? value : Number(value)
          if (!Number.isFinite(normalizedValue)) return accumulator

          const count = Math.max(0, Math.trunc(normalizedValue))
          if (count > 0) accumulator[subject] = count
          return accumulator
        }, {})

        const updatedAt = new Date().toISOString()
        const regularOnly = Boolean(message.regularOnly)
        const countSubmitted = Boolean(message.countSubmitted)

        setSpecialSessions((current) => current.map((session) => {
          if (session.id !== message.sessionId) return session

          const previousInput = session.studentInputs[message.personId]
          return {
            ...session,
            studentInputs: {
              ...session.studentInputs,
              [message.personId]: {
                unavailableSlots: previousInput?.unavailableSlots ?? [],
                // 「出席可能に変更」(黄色)は登録/登録解除では保全する(確定仕様 2026-07-18: 解除しても黄色はキープ)。
                reopenedSlots: previousInput?.reopenedSlots ?? [],
                regularBreakSlots: previousInput?.regularBreakSlots ?? [],
                subjectSlots: regularOnly ? {} : subjectSlots,
                // 科目ごとの授業時間(分): 登録ダイアログ(生徒日程表)で送られた値を反映。QRと同じく 60/45 のみ採用、
                // 未送信(unsubmit等)は既存を保全して消さない(QR提出値を消さない)。regularOnly は空。
                subjectDurations: regularOnly ? {} : (() => {
                  const raw = message.subjectDurations
                  if (raw === undefined) return previousInput?.subjectDurations ?? {}
                  if (!raw || typeof raw !== 'object') return {}
                  const result: Record<string, number> = {}
                  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
                    const minutes = typeof value === 'number' ? value : Number(value)
                    if (minutes === 60 || minutes === 45) result[key] = minutes
                  }
                  return result
                })(),
                // spec-group-lesson §C / Phase 7: 集団参加は講習回数とは独立。「登録」ボタンで送られた値を反映し、
                // 未送信（unsubmit等）では既存を保全して消さない。反映漏れは出席者一覧に出ない回帰になる。
                groupClassParticipation: resolveSavedGroupClassParticipation(message.groupClassParticipation, previousInput?.groupClassParticipation),
                // オプション欄(開発用教室): 登録で送られたチェックを反映、未送信は既存を保全(QR提出値を消さない)。
                optionChecks: (() => {
                  const raw = message.optionChecks
                  if (raw === undefined) return previousInput?.optionChecks ?? {}
                  if (!raw || typeof raw !== 'object') return {}
                  const result: Record<string, boolean> = {}
                  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
                    if (value === true) result[key] = true
                  }
                  return result
                })(),
                regularOnly,
                countSubmitted,
                submissionToken: previousInput?.submissionToken,
                // 講習集計結果: 室長が登録操作で確定=method='manual'・日時は操作時刻。登録解除は日時/方法をクリア。
                // QR提出済みでも室長が再度「登録」で確定すれば「室長登録」に更新される(最後の操作が正)。
                submittedAt: countSubmitted ? updatedAt : null,
                submissionMethod: countSubmitted ? 'manual' : undefined,
                updatedAt,
              },
            },
            updatedAt,
          }
        }))

        if (!countSubmitted) {
          studentScheduleRequestIdRef.current += 1
          const unassignRequest: StudentScheduleRequest = {
            requestId: studentScheduleRequestIdRef.current,
            sessionId: message.sessionId,
            studentId: message.personId,
            mode: 'unassign',
          }
          setStudentScheduleRequestQueue((current) => enqueueStudentScheduleRequest(current, unassignRequest))
        }

        const targetSession = specialSessionsRef.current.find((session) => session.id === message.sessionId)
        const targetInput = targetSession?.studentInputs[message.personId]
        const studentToken = targetInput?.submissionToken
        // 本番と同一挙動(2026-07-19・オーナー指示): 開発用教室でも「登録=常にロック / 登録解除=常にリセット」する。
        // 以前は開発用教室で「自教室発行タグ付きトークン」以外はロック/リセットをスキップしていたが、その結果
        // 管理側は countSubmitted=true(提出済み表示)なのにトークンは pending のまま=QRが再提出可能、という
        // 非対称(=提出済みQRの上書き提出)が起きていた。混入防止(他教室=本番docへの誤書き込み)は
        // markLectureSubmissionDocAsSubmitted / resetLectureSubmissionDoc 側の doc.classroomId ガードで担保する
        // (actingClassroomId を渡す)。本番教室は doc.classroomId が常に一致するため挙動不変。
        if (studentToken) {
          // spec-special-session-submission §E / TODO2: 登録確定で提出ロック、登録解除(削除)で提出をリセット→同QRで再提出可能。
          // spec-group-lesson §C 回帰修正: 室長が日程表で決めた集団参加/オプションを提出ドキュメントにも書き戻す。
          // doc を更新しないと購読の反映(doc→ローカル)が空で上書きし、生徒日程表での集団参加登録が
          // 「最新表示」/再読込で消える(submissionReflection.ts と対になる修正)。
          if (countSubmitted) {
            markLectureSubmissionDocAsSubmitted(studentToken, {
              groupClassParticipation: targetInput?.groupClassParticipation ?? {},
              optionChecks: targetInput?.optionChecks ?? {},
            }, actingClassroomId).catch(() => { /* non-fatal */ })
          } else {
            // B4: reset 前に token をガードへ登録し、リセット前の古い submitted 購読で
            // countSubmitted が復活するのを防ぐ。TTL(既定2.5秒)後にガードが自動で解除する。
            // 生徒・講師で同じガード規律を共通ヘルパへ集約(INV-07)。
            // No.210(2026-08-29): reset の失敗を握り潰すと「登録解除できたのに再提出できない」が無言で起きる。
      // 失敗したら知らせて再操作を促す(ガード自体は積んであるので復活はしない)。
      // 確認リスト qs-2(オーナー指示 2026-11-03): 提出用QRは空にせず、日程表の今の内容(✕・希望科目数など)を残して未提出へ戻す。
      guardAndResetLectureSubmissionDoc(recentlyResetSubmissionGuardRef.current, studentToken, actingClassroomId, {
        unavailableSlots: targetInput?.unavailableSlots ?? [],
        subjectSlots: regularOnly ? {} : subjectSlots,
        subjectDurations: regularOnly ? {} : (targetInput?.subjectDurations ?? {}),
        groupClassParticipation: targetInput?.groupClassParticipation ?? {},
        optionChecks: targetInput?.optionChecks ?? {},
        regularOnly,
      }).catch(() => {
        window.alert('登録解除できませんでした。通信状態を確認して、もう一度お試しください。')
      })
          }
        }
        return
      }

      if (message.type === 'schedule-student-group-save') {
        // spec-group-lesson §C: 室長が日程表モーダルから集団参加を設定。既存の提出/登録データと提出状況は維持する。
        if (typeof message.sessionId !== 'string' || typeof message.personId !== 'string') return
        const rawParticipation = message.groupClassParticipation && typeof message.groupClassParticipation === 'object'
          ? message.groupClassParticipation as Record<string, unknown>
          : {}
        const groupClassParticipation: Record<string, boolean> = {}
        for (const subject of groupClassSubmissionSubjects) {
          if (rawParticipation[subject] === true) groupClassParticipation[subject] = true
        }
        const updatedAt = new Date().toISOString()
        setSpecialSessions((current) => current.map((session) => {
          if (session.id !== message.sessionId) return session
          const previousInput = session.studentInputs[message.personId]
          const nextInput = previousInput
            ? { ...previousInput, groupClassParticipation, updatedAt }
            : { unavailableSlots: [], regularBreakSlots: [], subjectSlots: {}, groupClassParticipation, regularOnly: false, countSubmitted: false, updatedAt }
          return {
            ...session,
            studentInputs: { ...session.studentInputs, [message.personId]: nextInput },
            updatedAt,
          }
        }))
        return
      }

      if (message.type === 'schedule-teacher-unavailable-save') {
        if (typeof message.sessionId !== 'string' || typeof message.personId !== 'string') return
        if (!Array.isArray(message.unavailableSlots) || message.unavailableSlots.some((value: unknown) => typeof value !== 'string')) return

        const updatedAt = new Date().toISOString()
        const unavailableSlots = Array.from(new Set(message.unavailableSlots as string[])).sort((left, right) => left.localeCompare(right, 'ja', { numeric: true }))

        setSpecialSessions((current) => current.map((session) => {
          if (session.id !== message.sessionId) return session

          const previousInput = session.teacherInputs[message.personId]
          return {
            ...session,
            teacherInputs: {
              ...session.teacherInputs,
              [message.personId]: {
                unavailableSlots,
                // 「出席可能に変更」(黄色)は室長所有の上書きレイヤ。明示再構築のため保全する(消すと黄色が剥がれる)。
                reopenedSlots: previousInput?.reopenedSlots ?? [],
                countSubmitted: Boolean(previousInput?.countSubmitted),
                submissionToken: previousInput?.submissionToken,
                // 出席不可の保存では登録状況を変えないので提出日時/方法も保全する(消すと集計結果が '—' に化ける)。
                submittedAt: previousInput?.submittedAt ?? null,
                submissionMethod: previousInput?.submissionMethod,
                updatedAt,
              },
            },
            updatedAt,
          }
        }))
        return
      }

      if (message.type === 'schedule-teacher-reopen-save') {
        // 講師日程表の不可コマ(グレー)クリック→確認ダイアログ承認で届く「出席可能に変更」(黄色化・2026-07-18)。
        // 提出データ(unavailableSlots)は触らず、reopenedSlots へのラチェット追記のみ(戻す操作は無い)。
        if (typeof message.personId !== 'string' || typeof message.slotKey !== 'string') return
        if (!/^\d{4}-\d{2}-\d{2}_\d+$/.test(message.slotKey)) return
        applyReopenedSlotConversions([{ personType: 'teacher', personId: message.personId, slotKey: message.slotKey }])
        return
      }

      if (message.type === 'schedule-teacher-count-save') {
        if (typeof message.sessionId !== 'string' || typeof message.personId !== 'string') return

        const updatedAt = new Date().toISOString()
        const countSubmitted = Boolean(message.countSubmitted)

        setSpecialSessions((current) => current.map((session) => {
          if (session.id !== message.sessionId) return session

          const previousInput = session.teacherInputs[message.personId]
          return {
            ...session,
            teacherInputs: {
              ...session.teacherInputs,
              [message.personId]: {
                unavailableSlots: previousInput?.unavailableSlots ?? [],
                // 「出席可能に変更」(黄色)は登録/登録解除では保全する(確定仕様 2026-07-18: 解除しても黄色はキープ)。
                reopenedSlots: previousInput?.reopenedSlots ?? [],
                countSubmitted,
                submissionToken: previousInput?.submissionToken,
                // 講習集計結果(講師): 室長が登録で確定=method='manual'・日時は操作時刻。解除は日時/方法をクリア。
                submittedAt: countSubmitted ? updatedAt : null,
                submissionMethod: countSubmitted ? 'manual' : undefined,
                updatedAt,
              },
            },
            updatedAt,
          }
        }))

        teacherAutoAssignRequestIdRef.current += 1
        const teacherRequest: TeacherAutoAssignRequest = {
          requestId: teacherAutoAssignRequestIdRef.current,
          items: [{
            sessionId: message.sessionId,
            teacherId: message.personId,
            mode: countSubmitted ? 'assign' : 'unassign',
          }],
        }
        setTeacherAutoAssignRequestQueue((current) => enqueueStudentScheduleRequest(current, teacherRequest))

        const targetTeacherSession = specialSessionsRef.current.find((session) => session.id === message.sessionId)
        const teacherTargetInput = targetTeacherSession?.teacherInputs[message.personId]
        const teacherToken = teacherTargetInput?.submissionToken
        // 本番と同一挙動(2026-07-19・オーナー指示): 開発用教室でも常にロック/リセットする(生徒と同じ)。
        // 混入防止(他教室=本番docへの誤書き込み)は書き込み関数側の doc.classroomId ガードで担保(actingClassroomId を渡す)。
        if (teacherToken) {
          // spec-special-session-submission §E / TODO2: 登録確定で提出ロック、登録解除(削除)で提出をリセット→同QRで再提出可能。
          if (countSubmitted) markLectureSubmissionDocAsSubmitted(teacherToken, undefined, actingClassroomId).catch(() => { /* non-fatal */ })
          // INV-07: 講師の登録解除も reset 前に必ずガードへ add する(生徒経路と対称・v1.5.392 の講師版)。
          // 欠けていると解除直後の古い submitted 購読で countSubmitted と盤面自動配置が復活する。
          // No.210: 生徒側と同じく reset 失敗を可視化する。
      // オーナー確定 2026-11-03(qs-2 と同じ): 講師も提出用QRの✕を空にせず、日程表の今の内容を残して未提出に戻す。
      else guardAndResetLectureSubmissionDoc(recentlyResetSubmissionGuardRef.current, teacherToken, actingClassroomId, {
        unavailableSlots: teacherTargetInput?.unavailableSlots ?? [],
        subjectSlots: {},
        subjectDurations: {},
        groupClassParticipation: {},
        optionChecks: {},
        regularOnly: false,
      }).catch(() => {
        window.alert('登録解除できませんでした。通信状態を確認して、もう一度お試しください。')
      })
        }
        return
      }

      if (message.type !== 'schedule-range-update') return
      if (message.viewType !== 'student' && message.viewType !== 'teacher') return
      if (typeof message.startDate !== 'string' || typeof message.endDate !== 'string') return

      const nextRange = {
        startDate: message.startDate,
        endDate: message.endDate,
        periodValue: typeof message.periodValue === 'string' ? message.periodValue : '',
        personId: typeof message.personId === 'string' ? message.personId : '',
      }

      // 「最新表示」ボタン由来。範囲を保存しつつ、state 反映を待たずに nextRange で即 force 同期する
      // (これが popup を更新する唯一の能動パス)。
      // 重要(回帰修正 2026-06-22): 盤面内容(講習の自動割振結果など)は QR トークンに依存しないため、
      // 先に同期して即反映する。以前は ensureScheduleSubmissionTokens(Firebase往復)の完了を待ってから
      // 同期していたため、本番(Firebaseモード)では講習の自動割振直後に「最新表示」を押しても、トークン確保の
      // 往復が終わるまで(あるいは失敗時に)盤面変更が popup に反映されない不具合があった。
      // トークンは QR 画像の更新にのみ必要なので、確保できたら再同期して QR を差し替える。
      if (message.viewType === 'student') {
        setStudentScheduleRange(nextRange)
        syncStudentSchedulePopup(true, nextRange)
        const range = buildNormalizedScheduleRange('student', nextRange, actingClassroomId)
        void ensureScheduleSubmissionTokens(range.startDate, range.endDate)
          .then(() => { syncStudentSchedulePopup(true, nextRange) })
          .catch(() => { /* 初回同期済みのためトークン確保失敗は無視 */ })
      } else {
        setTeacherScheduleRange(nextRange)
        syncTeacherSchedulePopup(true, nextRange)
        const range = buildNormalizedScheduleRange('teacher', nextRange, actingClassroomId)
        void ensureScheduleSubmissionTokens(range.startDate, range.endDate)
          .then(() => { syncTeacherSchedulePopup(true, nextRange) })
          .catch(() => { /* 初回同期済みのためトークン確保失敗は無視 */ })
      }
    }

    window.addEventListener('message', handleScheduleRangeMessage)
    return () => window.removeEventListener('message', handleScheduleRangeMessage)
  }, [submitDeveloperReport, actingClassroomId, applyReopenedSlotConversions, ensureScheduleSubmissionTokens, isActingDevelopmentClassroom, studentScheduleRange, teacherScheduleRange, syncStudentSchedulePopup, syncTeacherSchedulePopup])

  useEffect(() => {
    const timerId = window.setTimeout(() => syncStudentSchedulePopup(), 400)
    return () => window.clearTimeout(timerId)
  }, [syncStudentSchedulePopup])

  useEffect(() => {
    const timerId = window.setTimeout(() => syncTeacherSchedulePopup(), 400)
    return () => window.clearTimeout(timerId)
  }, [syncTeacherSchedulePopup])

  useEffect(() => {
    // 範囲・講習・コールバック変更時の再同期もデバウンスして、popup の全日程再生成の連発を防ぐ。
    const timerId = window.setTimeout(() => {
      const syncSchedulePopupForRange = (viewType: 'student' | 'teacher') => {
        const range = buildNormalizedScheduleRange(
          viewType,
          viewType === 'student' ? studentScheduleRange : teacherScheduleRange,
          actingClassroomId,
        )
        void ensureScheduleSubmissionTokens(range.startDate, range.endDate)
          .then(() => {
            if (viewType === 'student') syncStudentSchedulePopup()
            else syncTeacherSchedulePopup()
          })
          .catch(() => {
            if (viewType === 'student') syncStudentSchedulePopup()
            else syncTeacherSchedulePopup()
          })
      }

      syncSchedulePopupForRange('student')
      syncSchedulePopupForRange('teacher')
    }, 400)
    return () => window.clearTimeout(timerId)
  }, [actingClassroomId, ensureScheduleSubmissionTokens, specialSessions, studentScheduleRange, teacherScheduleRange, syncStudentSchedulePopup, syncTeacherSchedulePopup])

  // コマ表のタブを閉じる・再読み込みするときは、ここから開いた日程表タブ(生徒・講師)も閉じる(2026-11-03 オーナー確定)。
  // 再読み込みでも閉じる(ブラウザは区別できない・残しても新しいコマ表とはつながらない)。質問・要望／確認リストの別タブは watchDetachedWindow が閉じる。
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handlePageHide = () => {
      closeOpenSchedulePopupWindows()
    }
    window.addEventListener('pagehide', handlePageHide)
    return () => window.removeEventListener('pagehide', handlePageHide)
  }, [])

  // 確認リスト qs-1(オーナー指示 2026-11-03「提出時に生徒日程表も同時に更新されるようにしたい。開き直すまで提出状況更新されない」):
  // 提出用QRの提出を購読で反映したら、開いている日程表タブ(生徒・講師)をすぐ作り直す(force)。
  // 上の講習変更時の同期は force なしで何もしない(編集ごとの全再生成を止めた 2026-07 の方針)ので、提出だけはここで明示的に届ける。
  useEffect(() => {
    if (submissionScheduleSyncTick === 0) return
    const timerId = window.setTimeout(() => {
      syncStudentSchedulePopup(true)
      syncTeacherSchedulePopup(true)
    }, 300)
    return () => window.clearTimeout(timerId)
  }, [submissionScheduleSyncTick, syncStudentSchedulePopup, syncTeacherSchedulePopup])

  useEffect(() => {
    if (typeof window === 'undefined' || !boardState) return
    // 日程表ポップアップは __lessonScheduleBoardWeeks をボード実績データとして参照する。
    // 以前は screen !== 'board' のときだけ更新していたが、コマ表画面のままハードリロード
    // した場合などに global が初期化されず、ポップアップが空 boardWeeks で overlay して
    // 生徒授業が脱落していたため、screen に関わらず常に最新の boardState.weeks を反映する。
    // ※ この代入は軽量(参照差し替えのみ)。手動「盤面を反映」ボタン押下時に最新が使われる。
    getSchedulePopupRuntimeWindow().__lessonScheduleBoardWeeks = boardState.weeks
    // 以前は盤面変更のたびに講師/生徒/講習の全日程ポップアップを再生成していたが、出席等を
    // 連続入力する教室では(特に両 popup を開いたまま)毎編集の全日程再生成がメモリの最大スパイク要因
    // だった。日程表は popup ツールバーの「盤面を反映」ボタン(schedule-refresh-request)や範囲変更時
    // にのみ再同期する方式へ変更し、編集ごとの自動再生成を停止する。
  }, [boardState])

  // Real-time submission reflection from Firestore
  useEffect(() => {
    if (!isClassroomNotificationSubscriptionActive) {
      // 開発者画面では購読しない(室長向けの通知を開発者画面に出さない・notifiedAt を先取りして本来の教室の
      // 起動時通知を潰さない)。教室から戻ってきた直後に残っていた通知も捨てる。
      setSubmissionAcknowledgements([])
      return
    }
    if (!isRemoteBackendEnabled || !actingClassroomId) return

    const unsubscribe = subscribeLectureSubmissions(actingClassroomId, (entries, isInitial) => {
      bumpMemCounter('submission-snapshot')
      // Skip entries whose tokens were recently reset to avoid race condition
      const activeEntries = entries.filter((e) => !recentlyResetSubmissionGuardRef.current.has(e.token))
      if (activeEntries.length === 0) return

      const newlyAppliedEntries: typeof activeEntries = []

      // 登録済み生徒に対する保護者所有フィールド(optionChecks/groupClassParticipation)の反映が
      // あったか。newlyAppliedEntries とは別管理にし、これがあれば state を更新する(下の return 参照)。
      let reflectedParentFields = false

      setSpecialSessions((current) => {
        let updated = current
        for (const entry of activeEntries) {
          updated = updated.map((session) => {
            if (session.id !== entry.sessionId) return session
            const now = new Date().toISOString()
            if (entry.personType === 'teacher') {
              const existing = session.teacherInputs[entry.personId]
              if (existing?.countSubmitted) return session
              newlyAppliedEntries.push(entry)
              return {
                ...session,
                teacherInputs: {
                  ...session.teacherInputs,
                  [entry.personId]: {
                    ...existing,
                    unavailableSlots: entry.unavailableSlots,
                    // 新規提出は新しい不可申告が正。過去の「出席可能に変更」(黄色)はリセットする(Functions 側 POST と対称)。
                    reopenedSlots: [],
                    countSubmitted: true,
                    // 講習集計結果(講師): QR提出の反映なので method='qr'、日時は提出ドキュメントの submittedAt。
                    submittedAt: entry.submittedAt,
                    submissionMethod: 'qr',
                    updatedAt: now,
                  },
                },
                updatedAt: now,
              }
            } else {
              const existing = session.studentInputs[entry.personId]
              if (existing?.countSubmitted) {
                // 登録済みでも、保護者がQRで決める optionChecks / groupClassParticipation は
                // 常に最新の提出値を反映する(回数・配置は再実行しない)。反映しないと室長ローカルが
                // 古いまま手動保存され、Cloud Function がスナップショットへ統合した正しい提出値を
                // 上書きして消す(QRチェックが日程表に出ない不具合の本体)。変化が無ければ据え置き。
                const reflected = reflectParentOwnedSubmissionFields(existing, entry)
                if (!reflected) return session
                reflectedParentFields = true
                return {
                  ...session,
                  studentInputs: {
                    ...session.studentInputs,
                    [entry.personId]: { ...existing, ...reflected, updatedAt: now },
                  },
                  updatedAt: now,
                }
              }
              newlyAppliedEntries.push(entry)
              return {
                ...session,
                studentInputs: {
                  ...session.studentInputs,
                  [entry.personId]: {
                    ...existing,
                    unavailableSlots: entry.unavailableSlots,
                    // 新規提出は新しい不可申告が正。過去の「出席可能に変更」(黄色)はリセットする(Functions 側 POST と対称)。
                    reopenedSlots: [],
                    regularBreakSlots: existing?.regularBreakSlots ?? [],
                    subjectSlots: entry.subjectSlots,
                    subjectDurations: entry.regularOnly ? {} : entry.subjectDurations,
                    // spec-group-lesson §C: 提出された集団参加を反映(講習回数とは独立・既存は維持)。
                    groupClassParticipation: entry.groupClassParticipation ?? existing?.groupClassParticipation ?? {},
                    // オプション欄(開発用教室): 提出されたチェック状態を反映(既存は維持)。
                    optionChecks: entry.optionChecks ?? existing?.optionChecks ?? {},
                    regularOnly: entry.regularOnly,
                    countSubmitted: true,
                    // 講習集計結果(生徒): QR提出の反映なので method='qr'、日時は提出ドキュメントの submittedAt。
                    submittedAt: entry.submittedAt,
                    submissionMethod: 'qr',
                    updatedAt: now,
                  },
                },
                updatedAt: now,
              }
            }
          })
        }
        // 新規反映(登録)または保護者所有フィールドの反映が無ければ参照を維持し、不要な再描画を避ける。
        return newlyAppliedEntries.length > 0 || reflectedParentFields ? updated : current
      })

      // 確認リスト qs-1: 新しく反映した提出があれば、開いている日程表タブへすぐ届ける(下の effect が force 同期する)。
      if (shouldSyncSchedulePopupsForSubmissions(newlyAppliedEntries.length)) {
        setSubmissionScheduleSyncTick((current) => current + 1)
      }

      // Trigger board placement for newly submitted teachers (same as schedule-teacher-count-save handler)
      // ⚠️ 回帰防止(2026-06-30): 反映した講師全員を1リクエストの items にまとめる。1人ずつ
      // setTeacherAutoAssignRequest を呼ぶと単一 state が上書きされ最後の1人しか配置されない。
      const teacherAutoAssignItems = buildTeacherAutoAssignItems(newlyAppliedEntries)
      if (teacherAutoAssignItems.length > 0) {
        teacherAutoAssignRequestIdRef.current += 1
        const submissionTeacherRequest: TeacherAutoAssignRequest = {
          requestId: teacherAutoAssignRequestIdRef.current,
          items: teacherAutoAssignItems,
          source: 'qr-submission',
        }
        setTeacherAutoAssignRequestQueue((current) => enqueueStudentScheduleRequest(current, submissionTeacherRequest))
      }

      // QR提出通知(モーダル): PCを閉じている間に届いた提出も、次回起動時の最初に通知する。
      //  - 起動時(初回スナップショット): 反映差分(newlyAppliedEntries)は Cloud Functions の
      //    countSubmitted 先行マージにより閉PC提出を取りこぼすため、当該教室の submitted 全件から
      //    「前回保存(lastSavedAt)以降 かつ 未通知(notifiedAt)」を拾う(selectStartupSubmissionsToNotify)。
      //  - 実行中(リアルタイム): 従来どおり反映で countSubmitted が false→true になった提出だけ通知する。
      //    室長の手動登録は楽観更新で既に true のため除外され、自分の登録で通知が出る回帰を防ぐ。
      // 表示した提出は markLectureSubmissionsNotified で notifiedAt=submittedAt を記録し、再読込での再通知を防ぐ。
      const unnotifiedEntries = isInitial
        ? selectStartupSubmissionsToNotify(activeEntries, lastSavedAtRef.current)
        : selectUnnotifiedSubmissions(newlyAppliedEntries)
      if (unnotifiedEntries.length > 0) {
        const nextAcknowledgements = buildSubmissionAcknowledgementEntries(unnotifiedEntries, {
          specialSessions: specialSessionsRef.current,
          students: studentsRef.current,
          teachers: teachersRef.current,
          classroomName: actingClassroom?.name,
        })
        if (nextAcknowledgements.length > 0) {
          setSubmissionAcknowledgements((current) => {
            const existingIds = new Set(current.map((entry) => entry.id))
            const freshEntries = nextAcknowledgements.filter((entry) => !existingIds.has(entry.id))
            return freshEntries.length > 0 ? [...current, ...freshEntries] : current
          })
        }
        // 表示した提出をサーバーへ「通知済み」記録(次回起動で再通知しない)。actingClassroomId を渡し他教室 doc は触らない。
        // 開発者が本番教室を開いている場合は表示だけで記録しない(shouldRecordSubmissionNotified・室長の起動時通知を潰さない)。
        if (shouldRecordSubmissionNotified(currentUserRoleRef.current, isActingDevelopmentClassroomRef.current)) {
          void markLectureSubmissionsNotified(
            unnotifiedEntries
              .filter((entry): entry is SubmissionChangeEntry & { submittedAt: string } => entry.submittedAt != null)
              .map((entry) => ({ token: entry.token, submittedAt: entry.submittedAt })),
            actingClassroomId,
          )
        }
      }
    })

    return unsubscribe
  }, [actingClassroom?.name, actingClassroomId, isClassroomNotificationSubscriptionActive, isRemoteBackendEnabled, specialSessionsRef, studentsRef, teachersRef])

  // 保護者からの連絡(docs/spec-parent-portal.md §E-2 の三点セット: 購読 → 選別 → モーダル → 既読のサーバー記録)。
  // 未読のみを「開いている教室」で購読する(他教室の連絡は購読しない・INV-08)。教室切替・フラグ OFF・ログアウトでは
  // cleanup で購読を切り、前の教室の通知を残さない(他教室の生徒名が画面に残るのを防ぐ)。
  useEffect(() => {
    // 開発者画面では購読しない(QR提出通知と同じ理由・shouldSubscribeClassroomNotifications)。
    if (!isRemoteBackendEnabled || !actingClassroomId || !parentPortalQrEnabled || !isClassroomNotificationSubscriptionActive) return

    // 購読は毎回「未処理の全件」を渡す。一覧(parentMessageNotifications)はそこから導出する。
    const unsubscribe = subscribeParentMessages(actingClassroomId, (entries) => {
      setParentMessageEntries(entries)
    })
    // 履歴(処理済みも含む直近)は別購読。未処理の権威には使わない(件数上限で古い未処理が落ちるため)。
    const unsubscribeHistory = subscribeParentMessageHistory(actingClassroomId, (entries) => {
      setParentMessageHistoryEntries(entries)
    })

    return () => {
      unsubscribe()
      unsubscribeHistory()
      resetParentAbsenceNoticeState()
    }
  }, [actingClassroomId, isClassroomNotificationSubscriptionActive, isRemoteBackendEnabled, parentPortalQrEnabled, resetParentAbsenceNoticeState])

  // 「質問・要望」への回答(spec-developer-report §G-5・2026-09-28): 自教室の reportAnswers を購読し、未読件数(バッジ)と履歴を導く。
  // 開発者画面では購読しない(QR 提出通知・保護者連絡と同じ shouldSubscribeClassroomNotifications)。教室切替・ログアウトでは
  // cleanup で購読を切り、前の教室の質問文を残さない(INV-08)。ルール未反映(permission-denied)は store 側が code だけ記録する。
  useEffect(() => {
    if (!isRemoteBackendEnabled || !actingClassroomId || !isClassroomNotificationSubscriptionActive) return
    const unsubscribe = subscribeReportAnswers(actingClassroomId, (entries) => {
      setReportAnswerEntries(entries)
    })
    return () => {
      unsubscribe()
      setReportAnswerEntries([])
    }
  }, [actingClassroomId, isClassroomNotificationSubscriptionActive, isRemoteBackendEnabled])

  useEffect(() => {
    if (currentUserId) return
    setSubmissionAcknowledgements([])
    setReportAnswerEntries([])
    resetParentAbsenceNoticeState()
  }, [currentUserId, resetParentAbsenceNoticeState])

  // 教室データが丸ごと差し替わった(教室の開き直し・バックアップ復元・「直前に戻す」= applyClassroomPayloadToState)ときは、
  // 保存待ちの連絡を捨てる。盤面へ反映した休みは差し替えで消えているので、保存待ちのまま次の保存で処理済みにすると
  // 「連絡は処理済みなのに盤面は休みになっていない」が起きる。捨てれば一覧へ戻り、室長がもう一度選べる。
  // boardMountKey は applyClassroomPayloadToState だけが進める(画面遷移では進まない)。
  useEffect(() => {
    setPendingParentAbsenceFinalize([])
    setParentAbsenceRequest(null)
    setParentAbsenceBusyId(null)
    isParentAbsencePlacementActiveRef.current = false
    // 退塾スイープは命令を運ばない(検出方式)ので、ここで捨てるものは無い。教室が差し替わっても
    // 盤面は新しい名簿 × 新しい盤面で検出し直す(前の教室の掃除が流れることは無い・INV-08)。
  }, [boardMountKey, setPendingParentAbsenceFinalize])

  // 確認リストの「準備する」: 教室を切り替えた・教室データが差し替わった(boardMountKey)ら、リクエストを捨てて待っているパネルへは失敗で返す
  // (前の教室で押した準備を次の教室のコマ表へ置かない・INV-08)。
  useEffect(() => {
    cancelChecklistPrep(CHECKLIST_PREP_CANCELLED_MESSAGE)
  }, [actingClassroomId, boardMountKey, cancelChecklistPrep])

  // --- 高3卒業の退塾日 自動入力(オーナー確定 2026-09-20 夜・案A・graduationWithdraw.ts・INV-02) ---------------
  // 4/1 になったら、卒業年度を過ぎた高3の withdrawDate へ 3/31 を**実データとして**入れる(従来は管理データ画面の
  // 表示上だけ補完していた)。これで卒業生も「退塾」として扱われ、盤面の痕跡消し(退塾スイープ)・請求の在籍数・
  // 日程表のすべてが既存の退塾日の判定に自然に乗る。★判定関数(isActiveOnDate / resolveManagedStudentRosterStatus /
  //   hasGraduatedHighSchool)は無改変＝ロックテスト維持。**データ(withdrawDate)を入れることで実現する**。
  // ★1 人につき 1 回だけ(graduationWithdrawAutoFilledAt の印。室長が後で退塾日を消しても再入力しない)。
  //   既に退塾日が入っている生徒は上書きしない。高3以外・生年月日が無い生徒は対象外。
  // ★教室切替直後の窓では走らせない: 編集 state の出所(loadedEditingClassroomIdRef)が開いている教室と一致する
  //   ときだけ(保存側の shouldInjectEditingStateIntoClassroom と同じ判断・INV-08)。
  // ★ユーザー編集として保存される(開いただけで未保存→自動保存が走るのはオーナー了承済み)。冪等なので 2 回目は何もしない。
  useEffect(() => {
    // ★段階導入(レビュー指摘 2026-09-21): 実データ(withdrawDate)を確認なしで書き換える操作なので、
    //   フラグ studentWithdrawAutoSweep が ON の教室(開発用教室のみ)だけで走らせる。OFF の教室では
    //   従来どおり「表示上だけ 3/31 を補完」(resolveEffectiveManagedWithdrawDate)のまま。
    if (!studentWithdrawAutoSweepEnabled) return
    if (!actingClassroomId) return
    if (loadedEditingClassroomIdRef.current !== actingClassroomId) return
    const result = applyGraduationWithdrawAutoFill({ students, todayKey: getJstTodayDateKey(), nowIso: new Date().toISOString() })
    if (!result.changed) return
    setStudents(result.students)
    setPersistenceMessage(buildGraduationWithdrawAutoFillMessage(result.filledStudentIds.length))
  }, [actingClassroomId, setStudents, students, studentWithdrawAutoSweepEnabled])
  // 盤面を離れると盤面側の振替配置モードは消え、配置終了の知らせ(handleParentAbsencePlacementSettled)も来ない。
  // 「配置中」の印を残すと、以後の新着でモーダルが開き直らなくなるので、ここで下ろす。
  useEffect(() => {
    if (screen !== 'board') isParentAbsencePlacementActiveRef.current = false
  }, [screen])

  useEffect(() => {
    if (!isRemoteBackendEnabled) return

    let disposed = false
    const currentUser = getFirebaseCurrentUser()
    Promise.resolve(currentUser)
      .then((user) => {
        if (disposed) return
        setRemoteSessionUserId(user?.uid ?? null)
        setHasCheckedRemoteSession(true)
      })
      .catch((error) => {
        if (disposed) return
        const message = error instanceof Error ? error.message : '外部認証の初期化に失敗しました。'
        setRemoteAuthMessage(message)
        setHasCheckedRemoteSession(true)
      })

    const unsubscribe = subscribeToFirebaseAuthChanges((user) => {
      if (disposed) return
      setRemoteSessionUserId(user?.uid ?? null)
      setHasCheckedRemoteSession(true)
      if (!user) {
        setCurrentUserId('')
        setScreen('board')
      }
    })

    return () => {
      disposed = true
      unsubscribe()
    }
  }, [isRemoteBackendEnabled])

  useEffect(() => () => {
    Object.values(remoteClassroomUpdateTimeoutsRef.current).forEach((timeoutId) => window.clearTimeout(timeoutId))
  }, [])

  useEffect(() => {
    if (isRemoteBackendEnabled && !hasCheckedRemoteSession) return

    if (!isSnapshotPersistenceRuntimeEnabled()) {
      const initialWorkspace = createInitialWorkspace(useImportedMasterData)
      applyWorkspaceSnapshot(initialWorkspace, '')
      setPersistenceMessage('')
      setHasHydratedSnapshot(true)
      return
    }

    let disposed = false

    if (isRemoteBackendEnabled) {
      if (!remoteSessionUserId) {
        void Promise.all([
          loadDeveloperCloudBackupHandle().catch(() => null),
        ]).then(([storedDeveloperCloudBackupHandle]) => {
          if (disposed) return
          if (isDeveloperCloudBackupDirectoryHandle(storedDeveloperCloudBackupHandle)) {
            setDeveloperCloudBackupHandle(storedDeveloperCloudBackupHandle)
          }
          setWorkspaceUsers([])
          setWorkspaceClassrooms([])
          setHasHydratedSnapshot(true)
          setPersistenceMessage('ログインしてください。')
        })
        return () => {
          disposed = true
        }
      }

      void Promise.all([
        loadFirebaseWorkspaceSnapshot({
          authenticatedUserId: remoteSessionUserId,
          createEmptyClassroomPayload: buildEmptyClassroomPayload,
        }),
        loadWorkspaceSnapshot().catch(() => null),
        loadDeveloperCloudBackupHandle().catch(() => null),
      ])
        .then(([remoteSnapshot, localWorkspaceSnapshot, storedDeveloperCloudBackupHandle]) => {
          if (disposed) return
          if (isDeveloperCloudBackupDirectoryHandle(storedDeveloperCloudBackupHandle)) {
            setDeveloperCloudBackupHandle(storedDeveloperCloudBackupHandle)
          }
          // 「保存し忘れ救済」撤去(2026-07-07): 常にサーバー最新を採用する(黙った書き戻しはしない)。
          // 旧機能が localStorage に残したマーカーはもう参照しないため、ここで掃除だけする。
          clearPendingRemoteWorkspaceSnapshotMarker()
          const { snapshot: resolvedSnapshot } = resolveRemoteWorkspaceSnapshot(remoteSnapshot, localWorkspaceSnapshot)
          applyWorkspaceSnapshot(resolvedSnapshot, '教室データを読み込みました。')
          setRemoteAuthMessage('')
          setHasHydratedSnapshot(true)
          notifyLoadFailedClassrooms(remoteSnapshot)
        })
        .catch((error) => {
          if (disposed) return
          const message = error instanceof Error ? error.message : '教室データの読み込みに失敗しました。'
          setRemoteAuthMessage(message)
          setPersistenceMessage(message)
          setHasHydratedSnapshot(true)
        })

      return () => {
        disposed = true
      }
    }

    void Promise.all([
      loadWorkspaceSnapshot().catch(() => null),
      loadAppSnapshot().catch(() => null),
      loadDeveloperCloudBackupHandle().catch(() => null),
    ])
      .then(([workspaceSnapshot, legacySnapshot, storedDeveloperCloudBackupHandle]) => {
        if (disposed) return
        if (isDeveloperCloudBackupDirectoryHandle(storedDeveloperCloudBackupHandle)) {
          setDeveloperCloudBackupHandle(storedDeveloperCloudBackupHandle)
        }
        if (workspaceSnapshot) {
          applyWorkspaceSnapshot(workspaceSnapshot, '教室データを読み込みました。')
        } else if (legacySnapshot) {
          const migratedWorkspace = createInitialWorkspace(useImportedMasterData)
          migratedWorkspace.classrooms = migratedWorkspace.classrooms.map((classroom, index) => index === 0
            ? {
              ...classroom,
              data: {
                ...legacySnapshot,
                screen: legacySnapshot.screen,
              },
            }
            : classroom)
          migratedWorkspace.savedAt = legacySnapshot.savedAt
          applyWorkspaceSnapshot(migratedWorkspace, '既存の単一教室データを初期教室へ移行しました。')
        } else {
          const initialWorkspace = createInitialWorkspace(useImportedMasterData)
          applyWorkspaceSnapshot(initialWorkspace, '初期の教室データを作成しました。')
          setPersistenceMessage('保存データはまだありません。必要なら初期設定から開始してください。')
        }
        setHasHydratedSnapshot(true)
      })
      .catch(() => {
        if (disposed) return
        setPersistenceMessage('読み込めませんでした。少し待ってから開き直してください。')
        setHasHydratedSnapshot(true)
      })

    return () => {
      disposed = true
    }
  }, [applyWorkspaceSnapshot, hasCheckedRemoteSession, isRemoteBackendEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId, useImportedMasterData])

  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (!developerCloudBackupEnabled) {
      setDeveloperCloudBackupStatus('保存フォルダへの自動保存は未設定です。')
      return
    }

    if (developerCloudBackupFolderName && developerCloudBackupHandle) {
      setDeveloperCloudBackupStatus(`${developerCloudBackupFolderName} を保存フォルダとして使用します。`)
      // アプリ起動時にサーバーバックアップを差分同期する
      void syncDeveloperCloudAutoBackups().catch(() => {})
      return
    }

    setDeveloperCloudBackupStatus('保存フォルダの再接続が必要です。')
  }, [developerCloudBackupEnabled, developerCloudBackupFolderName, developerCloudBackupHandle, hasHydratedSnapshot, syncDeveloperCloudAutoBackups])

  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (!isSnapshotPersistenceRuntimeEnabled()) return
    if (workspaceUsers.length === 0 || workspaceClassrooms.length === 0) return
    // 算出済みの dataSignature を使い、変更ごとの余計な全データ stringify を避ける。
    if (dataSignature === cleanSignatureRef.current) return
    writePendingWorkspaceSnapshotForRemoteSync()
  }, [dataSignature, hasHydratedSnapshot, workspaceClassrooms.length, workspaceUsers.length, writePendingWorkspaceSnapshotForRemoteSync])

  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (!isSnapshotPersistenceRuntimeEnabled()) return
    if (workspaceUsers.length === 0 || workspaceClassrooms.length === 0) return
    // 既に算出済みの dataSignature を使い、変更ごとの余計な全データ stringify を避ける。
    if (dataSignature === cleanSignatureRef.current) return

    // 自動保存は1編集ごとに workspace 全体を IndexedDB へ直列化(structuredClone)するため、
    // 出席を連続入力する巨大教室では編集ピークの一因になっていた。debounce を 5 秒に延ばして
    // 連続入力中の保存をまとめる。ただし保存されない時間が延びすぎないよう、前回保存から
    // 最大 20 秒(maxWait)で必ず保存する。タブ切替/最小化/クローズ時は別途 visibilitychange/
    // beforeunload で flush されるため、通常の離脱でデータは失われない(クラッシュ時の未保存幅のみ拡大)。
    // (spec-save-restore.md §1: デバウンス5秒 / 最大20秒)
    const AUTOSAVE_DEBOUNCE_MS = 5000
    const AUTOSAVE_MAX_WAIT_MS = 20000
    const elapsedSinceLastSave = Date.now() - autosaveLastStartedAtRef.current
    const autosaveDelay = Math.max(0, Math.min(AUTOSAVE_DEBOUNCE_MS, AUTOSAVE_MAX_WAIT_MS - elapsedSinceLastSave))

    const timeoutId = window.setTimeout(() => {
      autosaveLastStartedAtRef.current = Date.now()
      bumpMemCounter('autosave-run')
      // 全データの deep clone と署名生成はデバウンス後にだけ行う。連続変更のたびに
      // workspace 全体を clone / stringify するのを避け、メモリ確保を大幅に削減する。
      const savedAt = new Date().toISOString()
      const snapshot = buildWorkspaceSnapshot(savedAt)
      const signatureAtStart = buildCurrentDataSignature()
      const finalizeClean = () => {
        if (buildCurrentDataSignature() === signatureAtStart) {
          setCleanSignature(signatureAtStart)
        }
      }
      if (!remoteSaveInFlightRef.current) remoteSyncStartedAtRef.current = Date.now()
      void saveWorkspaceSnapshot(snapshot)
        .then(() => {
          setLastSavedAt(snapshot.savedAt)

          if (isRemoteBackendEnabled && remoteSessionUserId) {
            clearDelayedAutoRemoteSyncTimer()
            updateRemoteSyncPending(true)
            delayedAutoRemoteSyncTimerRef.current = window.setTimeout(() => {
              delayedAutoRemoteSyncTimerRef.current = null
              queueFirebaseWorkspaceSync(snapshot, false, false, getCurrentClassroomSyncTargetIds(snapshot), {
                onSuccess: finalizeClean,
              })
            }, 12000)
            if (!isRemoteSyncVisibleRef.current) setPersistenceMessage('自動保存しました。')
          } else {
            finalizeClean()
            setPersistenceMessage('自動保存しました。')
          }

        })
        .catch(() => {
          setPersistenceMessage('自動保存に失敗しました。バックアップを書き出してください。')
        })
    }, autosaveDelay)

    return () => window.clearTimeout(timeoutId)
    // dataSignature を依存に含めることで、教室設定/通常授業/盤面など全ての保存対象データ変更後に
    // 自動保存(ローカル + Firebase)が必ず再走するようにする。これを外すと休日変更などが
    // ブラウザ終了前に Firebase へ同期されず、再ログイン時に古いリモートが優先されてしまう。
  }, [actingClassroomId, buildCurrentDataSignature, buildWorkspaceSnapshot, clearDelayedAutoRemoteSyncTimer, dataSignature, getCurrentClassroomSyncTargetIds, hasHydratedSnapshot, isRemoteBackendEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId, setCleanSignature, workspaceClassrooms.length, workspaceUsers.length])

  // Flush save on browser close / tab close to prevent data loss
  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (!isSnapshotPersistenceRuntimeEnabled()) return

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (workspaceUsers.length === 0 || workspaceClassrooms.length === 0) return
      const hasUnsavedLatestChanges = buildCurrentDataSignature() !== cleanSignatureRef.current
      const shouldBlockUnload = hasUnsavedLatestChanges || isSavingNowRef.current || isRemoteSyncPendingRef.current
      if (shouldBlockUnload) {
        event.preventDefault()
        event.returnValue = ''
      }

      if (!hasUnsavedLatestChanges) return
      // 「保存し忘れ救済」撤去(2026-07-07): マーカーは書かない。ローカル保存(下記)は端末内の
      // 控えとして残すが、次回起動時にサーバーを上書きする材料にはしない(常にサーバー最新を正とする)。
      const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
      try {
        writeWorkspaceToLocalStorageSync(snapshot)
      } catch {
        void saveWorkspaceSnapshot(snapshot).catch(() => {})
      }
    }

    // Save to Firebase when tab becomes hidden (tab switch, minimize, close)
    // This covers the case where the user closes the browser without logging out
    const handleVisibilityChange = () => {
      // A2: 無変更なら何も送らない。放置タブ(古いデータ)が visibilitychange を契機に
      // 最新データを丸ごと上書きする事故を防ぐ。実変更の上書きブロックは A1(サーバー側)で担保。
      const shouldSync = shouldSyncWorkspaceOnVisibilityHidden({
        isHidden: document.visibilityState === 'hidden',
        hasWorkspaceData: workspaceUsers.length > 0 && workspaceClassrooms.length > 0,
        isRemoteBackendEnabled,
        remoteSessionUserId,
        hasUnsavedChanges: buildCurrentDataSignature() !== cleanSignatureRef.current,
      })
      if (!shouldSync || !remoteSessionUserId) return
      const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
      void saveWorkspaceSnapshot(snapshot).catch(() => {})
      queueFirebaseWorkspaceSync(snapshot, false, false, getCurrentClassroomSyncTargetIds(snapshot))
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [buildCurrentDataSignature, buildWorkspaceSnapshot, getCurrentClassroomSyncTargetIds, hasHydratedSnapshot, isRemoteBackendEnabled, queueFirebaseWorkspaceSync, remoteSessionUserId, workspaceClassrooms.length, workspaceUsers.length])

  useEffect(() => {
    if (!currentUser) return
    if (currentUser.role !== 'manager') return
    if (!currentUser.assignedClassroomId) return
    if (actingClassroomId === currentUser.assignedClassroomId) return
    openClassroom(currentUser.assignedClassroomId)
  }, [actingClassroomId, currentUser, openClassroom])

  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (typeof navigator === 'undefined' || !navigator.webdriver) return
    if (isRemoteBackendEnabled) return
    if (currentUser) return
    const fallbackManager = workspaceUsers.find((user) => user.role === 'manager') ?? workspaceUsers[0]
    if (!fallbackManager) return
    loginAsUser(fallbackManager.id)
  }, [currentUser, hasHydratedSnapshot, isRemoteBackendEnabled, loginAsUser, workspaceUsers])

  useEffect(() => {
    if (typeof document === 'undefined') return
    if (!currentUser) {
      document.title = appName()
      return
    }

    const classroomName = actingClassroom?.name?.trim()
    if (screen === 'developer') {
      // 開発者画面は開発者専用で特定の校舎に紐づかないため、タブ名に校舎名は出さない。
      // (acting 教室名を出すと、前に開いていた教室名が残って混乱を招く)
      document.title = appDocumentTitle(`${roleLabel('developer')}画面`)
      return
    }

    document.title = appDocumentTitle(classroomName ?? '')
  }, [actingClassroom?.name, currentUser, screen])

  useEffect(() => {
    if (!hasHydratedSnapshot) return
    if (typeof navigator !== 'undefined' && navigator.webdriver) return
    if (screen === 'developer') return
    if (classroomSettings.initialSetupCompletedAt) return
    if (initialSetupAutoOpenRef.current) return
    initialSetupAutoOpenRef.current = true
    setScreen('backup-restore')
  }, [classroomSettings.initialSetupCompletedAt, hasHydratedSnapshot, screen])

  // spec-save-restore §4: ローカル自動バックアップの「復元UI」は廃止（復元はJSONバックアップ一本）。
  // テンプレート上書き前のローカル退避(書き込み側)は安全網として維持する（②二段階保存廃止の際に再判断）。
  const savePreTemplateSaveBackup = useCallback(async () => {
    saveUndoSnapshot('テンプレート上書き保存')
    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
    await saveDailyWorkspaceAutoBackup(snapshot)
    setPersistenceMessage('テンプレート上書き前のバックアップを保存しました。')
  }, [buildWorkspaceSnapshot, saveUndoSnapshot])

  // 手動バックアップは「開いている1教室分の完全スナップショット(テンプレ・設定・盤面・ストックを含む)」を
  // AppSnapshot 形式で書き出す。読み込み(importBackup)は AppSnapshot を優先的に完全復元するため、
  // この1ファイルだけで現在の教室を丸ごと復元できる(spec-save-restore.md §5)。
  const exportBackup = useCallback(() => {
    const savedAt = new Date().toISOString()
    const snapshot: AppSnapshot = {
      schemaVersion: 1,
      savedAt,
      ...buildClassroomSnapshotPayload({
        screen: screen === 'developer' ? 'board' : screen,
        classroomSettings,
        managers,
        teachers,
        students,
        regularLessons,
        groupLessons,
        specialSessions,
        autoAssignRules,
        pairConstraints,
        boardState,
      }),
    }
    downloadTextFile(formatBackupFileName(savedAt, '手動バックアップ'), serializeAppSnapshot(snapshot), 'application/json')
    setLastSavedAt(savedAt)
    setPersistenceMessage('この教室のバックアップを書き出しました。')
  }, [screen, classroomSettings, managers, teachers, students, regularLessons, groupLessons, specialSessions, autoAssignRules, pairConstraints, boardState])

  const exportWorkspaceBackup = useCallback(() => {
    const snapshot = buildWorkspaceSnapshot(new Date().toISOString())
    downloadTextFile(formatBackupFileName(snapshot.savedAt, '開発者バックアップ'), serializeWorkspaceSnapshot(snapshot), 'application/json')
    setLastSavedAt(snapshot.savedAt)
    setPersistenceMessage('開発者バックアップを書き出しました。')
  }, [buildWorkspaceSnapshot])

  const importWorkspaceBackup = useCallback(async (file: File, _password: string) => {
    try {
      // Google Drive のミラー(.json.gz)をそのまま取り込める(2026-09-04)。バックアップ読み込みは必ず readBackupFileText を通す。
      const text = await readBackupFileText(file)
      const snapshot = parseWorkspaceSnapshot(text)
      // INV-08(段階 C・§9-4-3): JSON 読込の後は全量で送る(部品の台帳を消す)。
      clearClassroomSnapshotPartsLedger()
      openDeveloperRestoreModal(snapshot, '開発者バックアップ')
      setPersistenceMessage('復元する教室をモーダルで選択してください。')
    } catch {
      setPersistenceMessage('開発者バックアップの読み込みに失敗しました。ファイル形式を確認してください。')
    }
  }, [openDeveloperRestoreModal])

  const importBackup = useCallback(async (file: File) => {
    // 読み込みの結果は操作の記録(利用者報告に同梱)にも残す(2026-10-30 確認リスト ab-4「反応がない」の切り分け・ファイル名に生徒名は入らない)。
    recordOperationTrace('navigation', `バックアップを読み込む file=${file.name} size=${file.size}`)
    try {
      // Google Drive のミラーは gzip(.json.gz)なので、解凍せずそのまま取り込める(2026-09-04)。
      const text = await readBackupFileText(file)
      let snapshot: AppSnapshot
      try {
        snapshot = parseAppSnapshot(text)
      } catch {
        // AppSnapshot形式でない場合、WorkspaceSnapshot形式を試す
        const workspaceSnapshot = parseWorkspaceSnapshot(text)
        // 開いている教室が JSON に無ければ止める(先頭の別教室へ落とさない・INV-08・分割保存の段階 A で「教室を除いた」バックアップが生まれたため)。
        const importTarget = resolveWorkspaceBackupImportTarget(workspaceSnapshot, actingClassroomId)
        if (!importTarget.ok) {
          // 画面上部の小さな文だけでは気づけない(ab-4)ので、止めた理由は確認ダイアログでも出す。
          recordOperationTrace('navigation', `バックアップを読み込めず: ${importTarget.message}`)
          setPersistenceMessage(importTarget.message)
          window.alert(`${importTarget.message}\n\n読み込んだファイル: ${file.name}\n(教室ごとのバックアップは、その教室を開いて読み込んでください。ファイル名の末尾が教室 ID です)`)
          return
        }
        const targetClassroom = importTarget.classroom
        snapshot = {
          schemaVersion: workspaceSnapshot.schemaVersion,
          savedAt: workspaceSnapshot.savedAt,
          ...targetClassroom.data,
        }
      }
      const confirmed = window.confirm([
        `${new Date(snapshot.savedAt).toLocaleString('ja-JP')} のバックアップで、今のデータを上書きします。`,
        '復元してよろしいですか？',
      ].join('\n'))
      if (!confirmed) {
        setPersistenceMessage('バックアップの復元をキャンセルしました。')
        return
      }
      saveUndoSnapshot('バックアップ復元')
      // INV-08(段階 C・§9-4-3): JSON 読込の後は全量で送る(開いている教室の部品の台帳を消す)。
      if (actingClassroomId) clearClassroomSnapshotPartsLedger(actingClassroomId)
      applySnapshot(snapshot, 'バックアップを読み込みました。')
      recordOperationTrace('navigation', `バックアップを読み込んだ file=${file.name} savedAt=${snapshot.savedAt}`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      recordOperationTrace('navigation', `バックアップの読み込みに失敗 file=${file.name}: ${reason}`)
      setPersistenceMessage('バックアップの読み込みに失敗しました。ファイル形式を確認してください。')
      window.alert(`バックアップの読み込みに失敗しました。\n\n読み込んだファイル: ${file.name}\n理由: ${reason}`)
    }
  }, [actingClassroomId, applySnapshot, saveUndoSnapshot])

  const loadServerAutoBackupSummaries = useCallback(async () => {
    if (!isRemoteBackendEnabled || !isRemoteAdminAutomationEnabled) {
      setPersistenceMessage('Firebase Functions が無効です。接続設定を確認してください。')
      return
    }
    setServerAutoBackupLoading(true)
    try {
      const summaries = await listFirebaseServerAutoBackupSummaries()
      setServerAutoBackupSummaries(summaries)
      setPersistenceMessage(`サーバーバックアップ一覧を取得しました。${summaries.length} 件`)

      // サーバーバックアップ一覧取得のタイミングで自動同期フォルダへ同期する
      if (summaries.length > 0 && developerCloudBackupEnabled && developerCloudBackupHandle) {
        void syncDeveloperCloudAutoBackups().catch(() => {
          setDeveloperCloudBackupStatus('自動同期フォルダへの同期に失敗しました。')
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'サーバーバックアップ一覧の取得に失敗しました。'
      setPersistenceMessage(message)
    } finally {
      setServerAutoBackupLoading(false)
    }
  }, [developerCloudBackupEnabled, developerCloudBackupHandle, isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, syncDeveloperCloudAutoBackups])

  const triggerServerAutoBackup = useCallback(async () => {
    if (!isRemoteBackendEnabled || !isRemoteAdminAutomationEnabled) {
      setPersistenceMessage('Firebase Functions が無効です。接続設定を確認してください。')
      return
    }
    setServerAutoBackupLoading(true)
    try {
      const result = await triggerFirebaseServerAutoBackup()
      setPersistenceMessage(`サーバーバックアップを実行しました。(${result.backupDateKey}, ${result.workspaceCount} ワークスペース)`)
      // 完了後に一覧を再取得
      const summaries = await listFirebaseServerAutoBackupSummaries()
      setServerAutoBackupSummaries(summaries)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'サーバーバックアップの実行に失敗しました。'
      setPersistenceMessage(message)
    } finally {
      setServerAutoBackupLoading(false)
    }
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled])

  const loadStudentHistory = useCallback((classroomId: string) => {
    const allClassrooms = workspaceClassrooms.map((c) =>
      c.id === actingClassroomId
        ? { ...c, data: buildClassroomSnapshotPayload({ screen: screen === 'developer' ? 'board' : screen, classroomSettings, managers, teachers, students, regularLessons, groupLessons, specialSessions, autoAssignRules, pairConstraints, boardState }) }
        : c,
    )
    const classroom = allClassrooms.find((c) => c.id === classroomId)
    if (!classroom) return
    const studentList = classroom.data.students
    if (studentList.length === 0) {
      setStudentHistoryState({ classroomName: classroom.name, entries: [], loading: false })
      return
    }
    const today = new Date()
    const entries: Array<{ dateKey: string; count: number }> = []
    const startDate = new Date(today.getFullYear(), today.getMonth() - 11, 1)
    for (let d = new Date(startDate); d <= today; d.setMonth(d.getMonth() + 1)) {
      const dateKey = d.toISOString().slice(0, 7)
      const refDate = `${dateKey}-01`
      const count = studentList.filter((s) => isActiveOnDate(s.entryDate, s.withdrawDate, s.birthDate, refDate)).length
      entries.push({ dateKey, count })
    }
    setStudentHistoryState({ classroomName: classroom.name, entries, loading: false })
  }, [workspaceClassrooms, actingClassroomId, screen, classroomSettings, managers, teachers, students, regularLessons, groupLessons, specialSessions, autoAssignRules, pairConstraints, boardState])

  const restoreServerAutoBackup = useCallback(async (backupDateKey: string) => {
    if (!isRemoteBackendEnabled || !isRemoteAdminAutomationEnabled) {
      setPersistenceMessage('Firebase Functions が無効です。接続設定を確認してください。')
      return
    }
    const summary = serverAutoBackupSummaries.find((entry) => entry.backupDateKey === backupDateKey)
    setServerAutoBackupLoading(true)
    setPersistenceMessage('サーバーバックアップをダウンロードしています…')
    try {
      // 形式は要約の layout で読み分ける(旧形式=全体 1 本・教室別形式=目次→教室ごと→組み立て・§10-5)。復元なのでサーバーが復元前の控えを書く。
      // 組み立てた全体は旧形式と同じ WorkspaceSnapshot なので、教室選択モーダル(openDeveloperRestoreModal)は変えない(AC-B15)。
      const snapshotJson = await downloadFirebaseServerAutoBackupJson(summary ?? { backupDateKey }, {
        purpose: 'restore',
        onProgress: (done, total) => setPersistenceMessage(`サーバーバックアップをダウンロードしています…(教室 ${done}/${total})`),
      })
      const snapshot = parseWorkspaceSnapshot(snapshotJson)
      // INV-08(段階 C・§9-4-3): 復元の後は全量で送る(部品の台帳を消す)。
      clearClassroomSnapshotPartsLedger()
      openDeveloperRestoreModal(
        snapshot,
        `サーバーバックアップ (${summary?.displayLabel ?? backupDateKey})`,
        summary?.sourceSavedAt,
      )
      setPersistenceMessage('復元する教室をモーダルで選択してください。')
    } catch (error) {
      console.error('[restoreServerAutoBackup] error:', error)
      const message = error instanceof Error ? error.message : 'サーバーバックアップのダウンロードに失敗しました。'
      setPersistenceMessage(`復元エラー: ${message}`)
    } finally {
      setServerAutoBackupLoading(false)
    }
  }, [isRemoteAdminAutomationEnabled, isRemoteBackendEnabled, openDeveloperRestoreModal, serverAutoBackupSummaries])

  // spec-save-restore §4: 教室画面の「サーバーバックアップ復元」「直前のFirebase保存前へ戻す」は廃止。
  // サーバー復元は開発者画面(restoreServerAutoBackup→openDeveloperRestoreModal)のみ。rollbackはUndoで代替。

  // Feature B: 読み込み元(他教室)× バックアップ時点の候補をサーバーから取得する。
  // in-memory の他教室参照を一切使わないため、検証用教室の室長アカウントでも機能する。
  const loadDevelopmentBackupSources = useCallback(async () => {
    if (!isActingDevelopmentClassroom) {
      setPersistenceMessage('この操作は検証用教室(開発用教室・テスト教室)でのみ実行できます。')
      return
    }
    if (!isRemoteBackendEnabled) {
      setPersistenceMessage('Firebase が無効です。接続設定を確認してください。')
      return
    }
    setDevelopmentBackupLoading(true)
    setPersistenceMessage('読み込み可能な教室とバックアップ時点を取得しています…')
    try {
      const sources = await listDevelopmentClassroomBackupSources()
      setDevelopmentBackupSources(sources)
      setPersistenceMessage(`読み込み候補を取得しました(教室${sources.classrooms.length}件 / バックアップ${sources.backups.length}件)。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : '読み込み候補の取得に失敗しました。'
      setPersistenceMessage(`取得エラー: ${message}`)
    } finally {
      setDevelopmentBackupLoading(false)
    }
  }, [isActingDevelopmentClassroom, isRemoteBackendEnabled])

  // Feature B: 選んだ教室の「選んだバックアップ時点」のデータを開発用教室へ読み込む。
  // サーバーから確定データを取得→ディープクローン(共有トークン除去)→【開発用教室のみ】へ書き込む。
  // 他教室には一切書き込まないため、データ混入が構造的に発生しない。
  const loadClassroomBackupIntoDevelopment = useCallback(async (backupDateKey: string, sourceClassroomId: string) => {
    if (!actingClassroomId || !isActingDevelopmentClassroom) {
      setPersistenceMessage('この操作は検証用教室(開発用教室・テスト教室)でのみ実行できます。')
      return
    }
    if (!backupDateKey || !sourceClassroomId) {
      setPersistenceMessage('読み込み元の教室とバックアップ時点を選択してください。')
      return
    }
    if (sourceClassroomId === actingClassroomId) {
      setPersistenceMessage('いま開いている教室自身は読み込み元にできません。')
      return
    }

    setDevelopmentBackupLoading(true)
    setPersistenceMessage('選択した教室のバックアップを取得しています…')
    try {
      const loadTargetClassroomId = actingClassroomId
      const source = await downloadClassroomFromFirebaseServerAutoBackup(backupDateKey, sourceClassroomId)
      // 自教室復元(prepareOwnClassroomRestore)と同じ守り: 応答が要求した教室のものでない／取得中に
      // 開いている教室が変わった → 読み込まない(同じ callable の 2 経路で守りを非対称にしない)。
      if (!isRestoreSourceForClassroom(source.classroomId, sourceClassroomId) || actingClassroomIdRef.current !== loadTargetClassroomId) {
        setPersistenceMessage('教室が一致しないため、読み込みを中止しました。')
        return
      }
      const sourceStudentCount = source.data?.students?.length ?? 0
      const sourceTeacherCount = source.data?.teachers?.length ?? 0
      const sourceTemplateCells = source.data?.classroomSettings?.regularLessonTemplate?.cells?.length ?? 0
      const backupLabel = developmentBackupSources.backups.find((backup) => backup.backupDateKey === backupDateKey)?.displayLabel ?? backupDateKey
      // 取り違え防止の規模の行は残す（2026-06-06 の上書き事故の再発防止）。それ以外は 1 行に（オーナー指示 2026-10-25）。
      const confirmed = window.confirm([
        `「${source.classroomName || sourceClassroomId}」(${backupLabel})で、この教室のデータを上書きします。`,
        `生徒${sourceStudentCount}名 / 講師${sourceTeacherCount}名 / テンプレ${sourceTemplateCells}コマ — 想定と違えば中止してください。`,
        '続行しますか？',
      ].join('\n'))
      if (!confirmed) {
        setPersistenceMessage('バックアップの読み込みをキャンセルしました。')
        return
      }

      // buildDevelopmentClassroomCopyPayload はディープクローン+共有トークン除去を行う(参照共有なし)。
      const loadedPayload = buildDevelopmentClassroomCopyPayload(source.data)
      saveUndoSnapshot(`他教室バックアップ読込 (${source.classroomName || sourceClassroomId})`)
      // INV-08(段階 C・§9-4-3): 他教室のデータを読み込んだ後は全量で送る(開いている教室の部品の台帳を消す)。
      clearClassroomSnapshotPartsLedger(actingClassroomId)
      // 書き込みは【開発用教室(acting)のみ】。他教室の workspaceClassrooms スロットは触らない。
      setWorkspaceClassrooms((current) => current.map((classroom) =>
        classroom.id === actingClassroomId
          ? { ...classroom, data: loadedPayload }
          : classroom))
      applyClassroomPayloadToState(loadedPayload, {
        setScreen: (value) => setScreen(value),
        setManagers,
        setTeachers,
        setStudents,
        setRegularLessons,
        setGroupLessons,
        setSpecialSessions,
        setAutoAssignRules,
        setPairConstraints,
        setClassroomSettings,
        setBoardState,
        setBoardMountKey,
      })
      // 読み込み先は開発用教室(acting)のみ。編集 state の出所も acting に一致させる。
      loadedEditingClassroomIdRef.current = actingClassroomId
      setPersistenceMessage(`「${source.classroomName || sourceClassroomId}」(${backupLabel})のデータをこの教室へ読み込みました。保存してください。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'バックアップの読み込みに失敗しました。'
      setPersistenceMessage(`読み込みエラー: ${message}`)
    } finally {
      setDevelopmentBackupLoading(false)
    }
  }, [actingClassroomId, actingClassroomIdRef, developmentBackupSources, isActingDevelopmentClassroom, saveUndoSnapshot, setWorkspaceClassrooms])

  // 室長の自教室復元(docs/spec-save-restore.md §4-1): 直近7日のバックアップ時点を取得する(読み取りのみ)。
  const loadManagerSelfRestoreCandidates = useCallback(async () => {
    const guard = resolveManagerSelfRestoreGuard({
      featureEnabled: managerSelfRestoreEnabled,
      isRemoteBackendEnabled,
      role: currentUser?.role,
      assignedClassroomId: currentUser?.assignedClassroomId,
      actingClassroomId,
      targetClassroomId: actingClassroomId,
    })
    if (!guard.ok) {
      setPersistenceMessage(guard.message)
      return
    }
    setManagerSelfRestoreLoading(true)
    setPersistenceMessage('バックアップ時点を取得しています…')
    try {
      const now = new Date()
      const summaries = await listRecentFirebaseServerAutoBackupSummaries(resolveManagerSelfRestoreCutoffIso(now))
      const candidates = listManagerSelfRestoreCandidates(summaries, now)
      setManagerSelfRestoreCandidates(candidates)
      setPersistenceMessage(candidates.length > 0 ? `バックアップ時点を取得しました(${candidates.length}件)。` : '直近3日のバックアップが見つかりませんでした。')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'バックアップ時点の取得に失敗しました。'
      setPersistenceMessage(`取得エラー: ${message}`)
    } finally {
      setManagerSelfRestoreLoading(false)
    }
  }, [actingClassroomId, currentUser, isRemoteBackendEnabled, managerSelfRestoreEnabled])

  // 室長の自教室復元(1/2・準備): 自教室の時点データを取得 → 教室ID照合 → 確認モーダル用に保持する。ここでは何も書き換えない。
  // ★復元元も復元先も actingClassroomId(= 担当教室)。他教室の ID を渡す引数は持たせない(2026-06-06 取り違え事故の再発防止)。
  // ★パスワード要求はやめ、画面中央の大きな確認モーダルを必ず挟む(オーナー指示 2026-09-18)。権限はサーバーの担当教室判定。
  const prepareOwnClassroomRestore = useCallback(async (backupDateKey: string) => {
    const restoreClassroomId = actingClassroomId
    const guard = resolveManagerSelfRestoreGuard({
      featureEnabled: managerSelfRestoreEnabled,
      isRemoteBackendEnabled,
      role: currentUser?.role,
      assignedClassroomId: currentUser?.assignedClassroomId,
      actingClassroomId: restoreClassroomId,
      targetClassroomId: restoreClassroomId,
    })
    if (!guard.ok || !restoreClassroomId) {
      setPersistenceMessage(guard.ok ? '復元する教室を確認できませんでした。' : guard.message)
      return
    }
    const backup = managerSelfRestoreCandidates.find((entry) => entry.backupDateKey === backupDateKey)
    if (!backup) {
      setPersistenceMessage('選んだバックアップ時点が一覧にありません。「バックアップ時点を取得」からやり直してください。')
      return
    }

    setManagerSelfRestorePending(null)
    setManagerSelfRestoreLoading(true)
    setPersistenceMessage('選択した時点のバックアップを取得しています…')
    try {
      const source = await downloadClassroomFromFirebaseServerAutoBackup(backupDateKey, restoreClassroomId)
      // 応答の教室IDが要求と違う / 取得中に開いている教室が変わった → 読み込まない。
      if (!isRestoreSourceForClassroom(source.classroomId, restoreClassroomId) || actingClassroomIdRef.current !== restoreClassroomId) {
        setPersistenceMessage('取得したバックアップがいま開いている教室のものではないため、復元を中止しました。')
        return
      }
      // 自教室の復元なので共有トークンは剥がさない(剥がすのは他教室→検証用教室コピーの buildDevelopmentClassroomCopyPayload だけ)。
      // 参照共有を断つディープクローンは行う。
      setManagerSelfRestorePending({
        classroomId: restoreClassroomId,
        backupLabel: backup.displayLabel,
        payload: sanitizeClassroomPayload({ ...cloneInitialValue(source.data), screen: 'board' }),
        confirmation: buildManagerSelfRestoreConfirmation({
          classroomName: source.classroomName,
          backupLabel: backup.displayLabel,
          sourceSavedAt: backup.sourceSavedAt,
          studentCount: source.data?.students?.length ?? 0,
          teacherCount: source.data?.teachers?.length ?? 0,
          templateCellCount: source.data?.classroomSettings?.regularLessonTemplate?.cells?.length ?? 0,
        }),
      })
      setPersistenceMessage('バックアップを取得しました。確認画面の内容を読んでから実行してください。')
    } catch (error) {
      setPersistenceMessage(`復元エラー: ${error instanceof Error ? error.message : 'バックアップの取得に失敗しました。'}`)
    } finally {
      setManagerSelfRestoreLoading(false)
    }
  }, [actingClassroomId, actingClassroomIdRef, currentUser, isRemoteBackendEnabled, managerSelfRestoreCandidates, managerSelfRestoreEnabled])

  const cancelOwnClassroomRestore = useCallback(() => {
    setManagerSelfRestorePending(null)
    setPersistenceMessage('バックアップからの復元をやめました。データは変わっていません。')
  }, [])

  // 室長の自教室復元(2/2・確定操作): 確認モーダルで「読み込む」を押したときだけ、【画面へ読込のみ】を行う。
  // サーバーへは書かない。確定は室長の「保存」(既存の保存経路だけを通す)。保存前は「直前の状態に戻す」で取り消せる。
  const confirmOwnClassroomRestore = useCallback(() => {
    const pending = managerSelfRestorePending
    if (!pending) return
    setManagerSelfRestorePending(null)
    // 確認モーダルはバックアップ/復元画面でしか描かない。それ以外の画面から呼ばれたら(= モーダルを見ていない)読み込まない。
    if (screenRef.current !== 'backup-restore') return
    // 確認中に教室や権限が変わっていないか、取得した教室IDを復元対象としてもう一度 3 者一致を照合する。
    const guard = resolveManagerSelfRestoreGuard({
      featureEnabled: managerSelfRestoreEnabled,
      isRemoteBackendEnabled,
      role: currentUser?.role,
      assignedClassroomId: currentUser?.assignedClassroomId,
      actingClassroomId: actingClassroomIdRef.current,
      targetClassroomId: pending.classroomId,
    })
    if (!guard.ok) {
      setPersistenceMessage(guard.message)
      return
    }
    const restoreClassroomId = pending.classroomId
    const restoredPayload = pending.payload
    saveUndoSnapshot(`サーバーバックアップ復元 (${pending.backupLabel})`)
    // INV-08(段階 C・§9-4-3): 復元の後は全量で送る(自教室の部品の台帳を消す)。
    clearClassroomSnapshotPartsLedger(restoreClassroomId)
    // 書き込むのは【いま開いている自教室】のスロットだけ。他教室の workspaceClassrooms スロットは触らない。
    setWorkspaceClassrooms((current) => replaceClassroomData(current, restoreClassroomId, restoredPayload))
    applyClassroomPayloadToState(restoredPayload, {
      setScreen: (value) => setScreen(value),
      setManagers,
      setTeachers,
      setStudents,
      setRegularLessons,
      setGroupLessons,
      setSpecialSessions,
      setAutoAssignRules,
      setPairConstraints,
      setClassroomSettings,
      setBoardState,
      setBoardMountKey,
    })
    loadedEditingClassroomIdRef.current = restoreClassroomId
    setPersistenceMessage(`${pending.backupLabel} の状態を読み込みました。確認して「保存」で確定してください。`)
  }, [actingClassroomIdRef, currentUser, isRemoteBackendEnabled, managerSelfRestoreEnabled, managerSelfRestorePending, saveUndoSnapshot, screenRef, setWorkspaceClassrooms])

  const exportBasicDataTemplate = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildBasicDataWorkbook(xlsx, createBasicDataTemplateBundle()), '基本データテンプレート.xlsx')
    setPersistenceMessage('基本データの Excel テンプレートを出力しました。')
  }, [])

  const exportBasicDataCurrent = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildBasicDataWorkbook(xlsx, { managers, teachers, students, classroomSettings }), '基本データ_現在.xlsx')
    setPersistenceMessage('基本データを Excel 出力しました。')
  }, [classroomSettings, managers, students, teachers])

  const importInitialBasicDataWorkbook = useCallback(async (file: File) => {
    try {
      if (hasAnyExistingSetupData() && !window.confirm([
        '基本データを初期取り込みします（今の基本データ・ルール・盤面・開始時点ストックは初期化）。',
        '続行しますか？',
      ].join('\n'))) {
        setPersistenceMessage('基本データの初期取り込みをキャンセルしました。')
        return
      }

      const buffer = await file.arrayBuffer()
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'array' })
      const fallbackBundle = { managers, teachers, students, classroomSettings }
      const imported = parseImportedBundle(xlsx, workbook, fallbackBundle)
      const resetClassroomSettings = {
        ...createInitialClassroomSettings(),
        ...imported.classroomSettings,
        closedWeekdays: imported.classroomSettings.closedWeekdays,
        holidayDates: [],
        forceOpenDates: imported.classroomSettings.forceOpenDates,
        deskCount: imported.classroomSettings.deskCount,
      }
      const initialImportedBundle = {
        ...imported,
        classroomSettings: resetClassroomSettings,
      }
      const validationErrors = validateImportedBasicDataBundle(initialImportedBundle)
      if (validationErrors.length > 0) {
        window.alert([
          '取り込みを中断しました。次の矛盾を直してから取り込み直してください。',
          ...validationErrors.map((message, index) => `${index + 1}. ${message}`),
        ].join('\n'))
        setPersistenceMessage('基本データに矛盾が見つかったため、取り込みを中断しました。')
        return
      }

      saveUndoSnapshot('基本データ初期取込')

      setManagers(initialImportedBundle.managers)
      setTeachers(initialImportedBundle.teachers)
      setStudents(initialImportedBundle.students)
      setRegularLessons([])
      setGroupLessons([])
      setClassroomSettings(initialImportedBundle.classroomSettings)
      setAutoAssignRules(createInitialAutoAssignRuleRows())
      setPairConstraints(createInitialPairConstraintRows())
      const initialBoardRegularLessons = buildRegularLessonsFromTemplate({
        template: initialImportedBundle.classroomSettings.regularLessonTemplate,
        teachers: initialImportedBundle.teachers,
        students: initialImportedBundle.students,
      })
      setBoardState(createPackedInitialBoardState({
        classroomSettings: initialImportedBundle.classroomSettings,
        teachers: initialImportedBundle.teachers,
        students: initialImportedBundle.students,
        regularLessons: initialBoardRegularLessons,
      }))
      // 取り込み先は現在開いている教室の編集 state。出所を acting に明示する。
      loadedEditingClassroomIdRef.current = actingClassroomIdRef.current
      setPersistenceMessage('基本データを初期取り込みしました。特別講習、ルール、盤面、開始時点ストックは初期化しました。')
    } catch {
      setPersistenceMessage('基本データの Excel 初期取り込みに失敗しました。シート名と列名を確認してください。')
    }
  }, [classroomSettings, hasAnyExistingSetupData, managers, saveUndoSnapshot, students, teachers])

  const importDiffBasicDataWorkbook = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer()
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'array' })
      const fallbackBundle = { managers, teachers, students, classroomSettings }
      const imported = parseImportedBundle(xlsx, workbook, fallbackBundle)
      const merged = mergeImportedBundle(imported, fallbackBundle)
      const validationErrors = validateImportedBasicDataBundle(merged)
      if (validationErrors.length > 0) {
        window.alert([
          '取り込みを中断しました。次の矛盾を直してから取り込み直してください。',
          ...validationErrors.map((message, index) => `${index + 1}. ${message}`),
        ].join('\n'))
        setPersistenceMessage('基本データに矛盾が見つかったため、取り込みを中断しました。')
        return
      }

      setManagers(merged.managers)
      setTeachers(merged.teachers)
      // 退塾済み(非在籍)の生徒の行は取り込みで書き換えない(オーナー確定 2026-09-20 夜)。退塾後は画面でも編集できない
      // ので、Excel 経由で退塾日が消える/変わる裏口を作らない(ガードは純関数 preserveWithdrawnStudentRowsOnImport)。
      setStudents(preserveWithdrawnStudentRowsOnImport(merged.students, students, getJstTodayDateKey()))
      setClassroomSettings(merged.classroomSettings)
      if (!boardState) {
        const mergedBoardRegularLessons = buildRegularLessonsFromTemplate({
          template: merged.classroomSettings.regularLessonTemplate,
          teachers: merged.teachers,
          students: merged.students,
        })
        setBoardState(createPackedInitialBoardState({
          classroomSettings: merged.classroomSettings,
          teachers: merged.teachers,
          students: merged.students,
          regularLessons: mergedBoardRegularLessons,
        }))
      }
      // 取り込み先は現在開いている教室の編集 state。出所を acting に明示する。
      loadedEditingClassroomIdRef.current = actingClassroomIdRef.current
      if (!hasAnyExistingSetupData()) {
        setPersistenceMessage('基本データを Excel から取り込みました。初期盤面を生成しました。')
      } else {
        setPersistenceMessage('基本データの差分を Excel から取り込みました。特別講習、ルール、盤面、ストックは保持しています。')
      }
    } catch {
      setPersistenceMessage('基本データの Excel 差分取り込みに失敗しました。シート名と列名を確認してください。')
    }
  }, [actingClassroomIdRef, boardState, classroomSettings, hasAnyExistingSetupData, managers, students, teachers])

  const exportSpecialDataTemplate = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildSpecialSessionWorkbook(xlsx, buildTemplateSpecialSessions(initialSpecialSessions, students, teachers), students, teachers), '特別講習データテンプレート.xlsx')
    setPersistenceMessage('特別講習データの Excel テンプレートを出力しました。')
  }, [students, teachers])

  const exportSpecialDataCurrent = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildSpecialSessionWorkbook(xlsx, specialSessions, students, teachers), '特別講習データ_現在.xlsx')
    setPersistenceMessage('特別講習データを Excel 出力しました。')
  }, [specialSessions, students, teachers])

  const importSpecialDataWorkbook = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer()
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'array' })
      setSpecialSessions(parseSpecialSessionWorkbook(xlsx, workbook, specialSessions, { schedulePublishToggleEnabled: isFeatureEnabledForClassroom('lectureSchedulePublishToggle', actingClassroom) }))
      setPersistenceMessage('特別講習データを Excel から取り込みました。')
    } catch {
      setPersistenceMessage('特別講習データの Excel 取り込みに失敗しました。シート名と列名を確認してください。')
    }
  }, [actingClassroom, specialSessions])

  const exportAutoAssignTemplate = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildAutoAssignWorkbook(xlsx, initialAutoAssignRules, [], Object.fromEntries(teachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)])), Object.fromEntries(students.map((student) => [student.id, getStudentDisplayName(student)]))), '自動割振ルールテンプレート.xlsx')
    setPersistenceMessage('自動割振ルールの Excel テンプレートを出力しました。')
  }, [students, teachers])

  const exportAutoAssignCurrent = useCallback(async () => {
    const xlsx = await import('xlsx')
    xlsx.writeFile(buildAutoAssignWorkbook(xlsx, autoAssignRules, pairConstraints, Object.fromEntries(teachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)])), Object.fromEntries(students.map((student) => [student.id, getStudentDisplayName(student)]))), '自動割振ルール_現在.xlsx')
    setPersistenceMessage('自動割振ルールを Excel 出力しました。')
  }, [autoAssignRules, pairConstraints, students, teachers])

  const importAutoAssignWorkbookFile = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer()
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'array' })
      const teacherIdByName = new Map<string, string>()
      teachers.forEach((teacher) => {
        teacherIdByName.set(teacher.name, teacher.id)
        teacherIdByName.set(getTeacherDisplayName(teacher), teacher.id)
      })
      const studentIdByName = new Map<string, string>()
      students.forEach((student) => {
        studentIdByName.set(student.name, student.id)
        studentIdByName.set(getStudentDisplayName(student), student.id)
      })
      const imported = parseAutoAssignWorkbook(xlsx, workbook, autoAssignRules, pairConstraints, teacherIdByName, studentIdByName)
      setAutoAssignRules(imported.rules)
      setPairConstraints(imported.pairConstraints)
      setPersistenceMessage('自動割振ルールを Excel から取り込みました。')
    } catch {
      setPersistenceMessage('自動割振ルールの Excel 取り込みに失敗しました。シート名と列名を確認してください。')
    }
  }, [autoAssignRules, pairConstraints, students, teachers])

  const completeInitialSetup = useCallback(() => {
    const completedAt = new Date().toISOString()
    const nextClassroomSettings = {
      ...classroomSettings,
      initialSetupCompletedAt: completedAt,
    }
    setClassroomSettings(nextClassroomSettings)
    setBoardState(createPackedInitialBoardState({
      classroomSettings: nextClassroomSettings,
      teachers,
      students,
      regularLessons: displayRegularLessons,
    }))
    // INV-08(段階 C・§9-4-3): 初期設定のリセットの後は全量で送る(開いている教室の部品の台帳を消す)。
    if (actingClassroomId) clearClassroomSnapshotPartsLedger(actingClassroomId)
    setPersistenceMessage('初期設定を完了し、管理データと開始時点ストックを反映したコマ表にリセットしました。')
    setScreen('board')
  }, [actingClassroomId, classroomSettings, displayRegularLessons, students, teachers])

  const { blocked: isDuplicateTab } = useClassroomTabLock({
    enabled: hasHydratedSnapshot && currentUser?.role === 'manager',
    classroomId: actingClassroomId,
    userId: currentUser?.id ?? null,
  })

  // 「質問・要望」の中身。別タブで開いていればそのタブへ createPortal で描き(renderScreen がどの画面でも同じ位置に置くので、
  // 基本データなど別の画面へ移っても入力・回答は消えない)、別タブを開けなかったときだけ盤面のモーダルで出す。
  const developerReportContent = developerReport.session ? (
    <DeveloperReportModal
      key={developerReport.session.openId}
      presentation={developerReport.target ? 'window' : 'modal'}
      windowBlocked={developerReport.session.windowBlocked}
      classroomName={actingClassroom?.name ?? ''}
      aiAnswerEnabled={isFeatureEnabledForClassroom('questionAiAnswer', actingClassroom)}
      sending={developerReport.session.sending}
      resultMessage={developerReport.session.resultMessage}
      onSubmit={(note, category, attachments) => { void handleDeveloperReportSubmit(note, category, attachments) }}
      onClose={developerReport.close}
      onCaptureScreen={captureScreenToDataUrl}
      onCaptureTab={canCaptureBrowserTab(typeof navigator !== 'undefined' ? navigator.mediaDevices : null) ? captureBrowserTabFromView : undefined}
      answers={isRemoteBackendEnabled ? reportAnswers : undefined}
      canMarkAnswersRead={canMarkReportAnswersRead}
      onMarkAnswersRead={handleMarkReportAnswersRead}
    />
  ) : null
  const developerReportWindowPortal = developerReportContent && developerReport.target ? createPortal(developerReportContent, developerReport.target.root) : null
  const renderScreen = (content: ReactNode) => renderWithSubmissionAcknowledgement(content, developerReportWindowPortal)

  if (!hasHydratedSnapshot) {
    return <div className="workspace-auth-shell"><div className="workspace-auth-card"><h2>読み込み中</h2><p>教室データを準備しています。</p></div></div>
  }

  if (isDuplicateTab) {
    return renderScreen(
      <div className="workspace-auth-shell">
        <div className="workspace-auth-card" data-testid="duplicate-tab-block">
          <h2>このタブは利用できません</h2>
          <p>同じ教室を既に別のタブまたはウィンドウで開いています。</p>
          <p>コマ表は教室ごとに1つのタブでだけ使えます。</p>
          <p>先に開いているタブを閉じてから、このページを再読み込みしてください。</p>
          <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 16 }}>再読み込み</button>
        </div>
      </div>
    )
  }

  if (!currentUser) {
    if (isRemoteBackendEnabled) {
      return renderScreen(
        <div className="workspace-auth-shell">
          <div className="workspace-auth-card" data-testid="firebase-login-card">
            <h1>{appName()}ログイン</h1>
            <form className="workspace-auth-form" onSubmit={(event) => {
              event.preventDefault()
              void submitRemoteLogin()
            }}>
              <label className="workspace-auth-field">
                <span>メールアドレス</span>
                <input data-testid="firebase-login-email" type="email" value={remoteLoginEmail} onChange={(event) => setRemoteLoginEmail(event.target.value)} autoComplete="username" />
              </label>
              <label className="workspace-auth-field">
                <span>パスワード</span>
                <input data-testid="firebase-login-password" type="password" value={remoteLoginPassword} onChange={(event) => setRemoteLoginPassword(event.target.value)} autoComplete="current-password" />
              </label>
              <div className="workspace-auth-actions">
                <button data-testid="firebase-login-submit" className="primary-button" type="submit" disabled={isRemoteLoginSubmitting}>{isRemoteLoginSubmitting ? 'ログイン中...' : 'ログイン'}</button>
              </div>
            </form>
            <div className="workspace-auth-actions">
              <button data-testid="firebase-password-reset" className="menu-link-button" type="button" onClick={() => void submitPasswordReset()}>パスワードリセットまたはパスワード変更</button>
            </div>
            {remoteAuthMessage ? <div data-testid="firebase-auth-message" className="workspace-auth-note workspace-auth-note-error">{remoteAuthMessage}</div> : null}
          </div>
        </div>
      )
    }

    return renderScreen(
      <div className="workspace-auth-shell">
        <div className="workspace-auth-card">
          <p className="panel-kicker">Local Session</p>
          <h1>仮ログイン</h1>
          <div className="workspace-account-list">
            {workspaceUsers.map((user) => {
              const assignedClassroomName = user.assignedClassroomId
                ? workspaceClassrooms.find((classroom) => classroom.id === user.assignedClassroomId)?.name ?? '未割当'
                : '全教室'
              return (
                <button key={user.id} className="workspace-account-card" type="button" onClick={() => loginAsUser(user.id)}>
                  <strong>{user.name}</strong>
                  <span>{user.role === 'developer' ? roleLabel('developer') : roleLabel('classroomAdmin')}</span>
                  <span>{user.email}</span>
                  <span>対象: {assignedClassroomName}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  if (isBillingRoute) {
    return renderScreen(
      <BillingAutomationScreen
        currentUser={currentUser}
        authMode={isRemoteBackendEnabled ? 'firebase' : 'local'}
        classrooms={workspaceClassrooms.map((classroom) => classroom.id === actingClassroomId
          ? {
            ...classroom,
            data: buildClassroomSnapshotPayload({
              screen: screen === 'developer' ? 'board' : screen,
              classroomSettings,
              managers,
              teachers,
              students,
              regularLessons,
              groupLessons,
              specialSessions,
              autoAssignRules,
              pairConstraints,
              boardState,
            }),
          }
          : classroom)}
        users={workspaceUsers}
        onBackToDeveloper={() => {
          window.history.pushState({}, '', '/')
          setScreen('developer')
        }}
        onLogout={logout}
      />
    )
  }

  if (screen === 'developer' && currentUser.role === 'developer') {
    return renderScreen(
      <DeveloperAdminScreen
        currentUser={currentUser}
        authMode={isRemoteBackendEnabled ? 'firebase' : 'local'}
        firebaseProjectId={firebaseBackendConfig.projectId}
        persistenceMessage={persistenceMessage}
        developerCloudBackupEnabled={developerCloudBackupEnabled}
        developerCloudBackupFolderName={developerCloudBackupFolderName}
        developerCloudBackupStatus={developerCloudBackupStatus}
        onConnectDeveloperCloudBackupFolder={() => void connectDeveloperCloudBackupFolder()}
        onDisconnectDeveloperCloudBackupFolder={() => void disconnectDeveloperCloudBackupFolder()}
        classrooms={workspaceClassrooms.map((classroom) => classroom.id === actingClassroomId
          ? {
            ...classroom,
            data: buildClassroomSnapshotPayload({
              screen: screen === 'developer' ? 'board' : screen,
              classroomSettings,
              managers,
              teachers,
              students,
              regularLessons,
              groupLessons,
              specialSessions,
              autoAssignRules,
              pairConstraints,
              boardState,
            }),
          }
          : classroom)}
        users={workspaceUsers}
        actingClassroomId={actingClassroomId}
        onAddClassroom={addClassroom}
        blazeFreeTierEstimate={blazeFreeTierEstimate}
        serverAutoBackupSummaries={serverAutoBackupSummaries}
        serverAutoBackupLoading={serverAutoBackupLoading}
        serverAutoBackupDiagnostics={[]}
        onLoadServerAutoBackupSummaries={() => void loadServerAutoBackupSummaries()}
        onTriggerServerAutoBackup={() => void triggerServerAutoBackup()}
        onRestoreServerAutoBackup={(backupDateKey) => void restoreServerAutoBackup(backupDateKey)}
        bulkTemporarySuspensionReason={bulkTemporarySuspensionReason}
        onBulkTemporarySuspensionReasonChange={setBulkTemporarySuspensionReason}
        areAllContractedClassroomsTemporarilySuspended={areAllContractedClassroomsTemporarilySuspended}
        onToggleContractedClassroomsTemporarySuspension={toggleContractedClassroomsTemporarySuspension}
        onUpdateClassroom={updateClassroom}
        onReplaceClassroomManagerUid={replaceClassroomManagerUid}
        onExportWorkspaceBackup={exportWorkspaceBackup}
        onImportWorkspaceBackup={importWorkspaceBackup}
        onRestoreAutoBackup={() => {}}
        onLoadStudentHistory={loadStudentHistory}
        studentHistoryState={studentHistoryState}
        onCloseStudentHistory={() => setStudentHistoryState(null)}
        restoreModalState={developerRestoreModalState ? {
          sourceLabel: developerRestoreModalState.sourceLabel,
          dataTimestampLabel: developerRestoreModalState.dataTimestampLabel,
          options: developerRestoreModalState.options,
        } : null}
        onToggleRestoreClassroom={toggleDeveloperRestoreClassroom}
        onSelectAllRestoreClassrooms={() => setAllDeveloperRestoreSelections(true)}
        onClearAllRestoreClassrooms={() => setAllDeveloperRestoreSelections(false)}
        onConfirmRestoreSelection={confirmDeveloperRestoreModal}
        onCancelRestoreSelection={closeDeveloperRestoreModal}
        onDeleteClassroom={deleteClassroom}
        onOpenClassroom={(classroomId) => openClassroom(classroomId, 'board')}
        onLogout={logout}
      />
    )
  }

  if (currentUser.role === 'manager' && isCurrentClassroomSuspended) {
    return renderScreen(
      <div className="workspace-auth-shell">
        <div className="workspace-auth-card workspace-auth-card--warning">
          <p className="panel-kicker">Suspended</p>
          <h1>{actingClassroom?.name ?? '教室'} は停止中です</h1>
          {isCurrentClassroomTemporarilySuspended && actingClassroom?.temporarySuspensionReason ? (
            <div className="toolbar-status">停止理由: {actingClassroom.temporarySuspensionReason}</div>
          ) : null}
          <div className="workspace-status-bar__actions">
            <button className="secondary-button slim" type="button" onClick={logout}>ログアウト</button>
          </div>
        </div>
      </div>
    )
  }

  if (screen === 'basic-data') {
    return renderScreen(
      <BasicDataScreen
        classroomSettings={classroomSettings}
        teachers={teachers}
        students={students}
        onUpdateTeachers={setTeachers}
        onUpdateStudents={setStudents}
        onUpdateClassroomSettings={setClassroomSettings}
        studentDeletionStockSummary={studentDeletionStockSummary}
        requiresDeletePassword={isRemoteBackendEnabled}
        onVerifyDeletePassword={verifyDeletePassword}
        classroomId={actingClassroomId}
        classroomName={actingClassroom?.name}
        parentPortalQrEnabled={parentPortalQrEnabled}
        studentWithdrawAutoSweepEnabled={studentWithdrawAutoSweepEnabled}
        savedStudentIds={savedStudentIds}
        onIssueParentPortalToken={parentPortalQrEnabled ? issueParentPortalToken : undefined}
        onRevokeParentPortalToken={parentPortalQrEnabled ? revokeParentPortalToken : undefined}
        onBackToBoard={() => navigateClassroomScreen('board')}
        onOpenSpecialData={() => navigateClassroomScreen('special-data')}
        onOpenAutoAssignRules={() => navigateClassroomScreen('auto-assign-rules')}
        onOpenBackupRestore={() => navigateClassroomScreen('backup-restore')}
        onLogout={logout}
      />
    )
  }

  if (screen === 'special-data') {
    return renderScreen(
      <SpecialSessionScreen
        sessions={specialSessions}
        students={students}
        teachers={teachers}
        onUpdateSessions={setSpecialSessions}
        onBackToBoard={() => navigateClassroomScreen('board')}
        onOpenBasicData={() => navigateClassroomScreen('basic-data')}
        onOpenAutoAssignRules={() => navigateClassroomScreen('auto-assign-rules')}
        onOpenBackupRestore={() => navigateClassroomScreen('backup-restore')}
        onLogout={logout}
        schedulePublishToggleEnabled={isFeatureEnabledForClassroom('lectureSchedulePublishToggle', actingClassroom)}
        teacherOnlyEnabled={isFeatureEnabledForClassroom('teacherOnlySpecialSession', actingClassroom)}
        gradePeriodsEnabled={isFeatureEnabledForClassroom('lectureGradePeriods', actingClassroom)}
        // 期間を伸ばすときの確認(§A-2-5): 提出済みで期間が伸びる生徒が 1 人以上のときだけ出し、人数と表示名の一覧を見せる。断ると編集を始めた時点へ戻る(画面側)。
        confirmStudentPeriodChange={(before, after) => confirmLecturePeriodExtension(before, after, students, (text) => window.confirm(text), (studentId) => { const student = students.find((row) => row.id === studentId); return student ? getStudentDisplayName(student) : '' })}
      />
    )
  }

  if (screen === 'auto-assign-rules') {
    return renderScreen(
      <AutoAssignRuleScreen
        rules={autoAssignRules}
        teachers={teachers}
        students={students}
        pairConstraints={pairConstraints}
        onUpdateRules={setAutoAssignRules}
        onUpdatePairConstraints={setPairConstraints}
        onBackToBoard={() => navigateClassroomScreen('board')}
        onOpenBasicData={() => navigateClassroomScreen('basic-data')}
        onOpenSpecialData={() => navigateClassroomScreen('special-data')}
        onOpenBackupRestore={() => navigateClassroomScreen('backup-restore')}
        onLogout={logout}
      />
    )
  }

  if (screen === 'backup-restore') {
    return renderScreen(
      <BackupRestoreScreen
        onBackToBoard={() => navigateClassroomScreen('board')}
        onOpenBasicData={() => navigateClassroomScreen('basic-data')}
        onOpenSpecialData={() => navigateClassroomScreen('special-data')}
        onOpenAutoAssignRules={() => navigateClassroomScreen('auto-assign-rules')}
        onLogout={logout}
        persistenceMessage={persistenceMessage}
        lastSavedAt={lastSavedAt}
        onExportBackup={exportBackup}
        onImportBackup={importBackup}
        classroomSettings={classroomSettings}
        students={students}
        specialSessions={specialSessions}
        onUpdateClassroomSettings={setClassroomSettings}
        onCompleteInitialSetup={completeInitialSetup}
        onExportBasicDataTemplate={exportBasicDataTemplate}
        onExportBasicDataCurrent={exportBasicDataCurrent}
        onImportInitialBasicDataWorkbook={importInitialBasicDataWorkbook}
        onImportDiffBasicDataWorkbook={importDiffBasicDataWorkbook}
        onExportSpecialDataTemplate={exportSpecialDataTemplate}
        onExportSpecialDataCurrent={exportSpecialDataCurrent}
        onImportSpecialDataWorkbook={importSpecialDataWorkbook}
        onExportAutoAssignTemplate={exportAutoAssignTemplate}
        onExportAutoAssignCurrent={exportAutoAssignCurrent}
        onImportAutoAssignWorkbook={importAutoAssignWorkbookFile}
        undoSnapshotLabel={undoSnapshot?.label ?? null}
        onRestoreUndoSnapshot={restoreUndoSnapshot}
        onDismissUndoSnapshot={dismissUndoSnapshot}
        isDevelopmentClassroom={isActingDevelopmentClassroom}
        developmentBackupSources={developmentBackupSources}
        developmentBackupLoading={developmentBackupLoading}
        onLoadDevelopmentBackupSources={() => void loadDevelopmentBackupSources()}
        onLoadClassroomBackupIntoDevelopment={(backupDateKey, sourceClassroomId) => void loadClassroomBackupIntoDevelopment(backupDateKey, sourceClassroomId)}
        managerSelfRestoreEnabled={managerSelfRestoreEnabled}
        managerSelfRestoreCandidates={managerSelfRestoreCandidates}
        managerSelfRestoreLoading={managerSelfRestoreLoading}
        onLoadManagerSelfRestoreCandidates={() => void loadManagerSelfRestoreCandidates()}
        managerSelfRestoreConfirmation={managerSelfRestorePending?.confirmation ?? null}
        onPrepareOwnClassroomRestore={(backupDateKey) => void prepareOwnClassroomRestore(backupDateKey)}
        onConfirmOwnClassroomRestore={confirmOwnClassroomRestore}
        onCancelOwnClassroomRestore={cancelOwnClassroomRestore}
      />
    )
  }

  // 未保存判定はデータ署名と clean 署名の単純比較に一本化。ハイドレーション前は未保存扱いしない。
  const hasImmediateUnsavedBoardChanges = hasHydratedSnapshot && dataSignature !== cleanSignature
  const boardHasPendingSave = hasPendingBoardSaveState({
    isDirty: hasImmediateUnsavedBoardChanges,
    isSavingNow,
    isRemoteSyncPending,
  })
  const shouldShowRemoteSyncStatus = manualFirebaseSaveStabilityEnabled
    ? Boolean(isRemoteSyncVisible)
    : isRemoteSyncPending && (isRemoteSyncVisible || hasImmediateUnsavedBoardChanges)

  return renderScreen(
    <>
    <ScheduleBoardScreen
      key={boardMountKey}
      classroomSettings={classroomSettings}
      classroomName={actingClassroom?.name}
      classroomStorageKey={actingClassroomId ?? undefined}
      teachers={teachers}
      students={students}
      regularLessons={displayRegularLessons}
      specialSessions={specialSessions}
      autoAssignRules={autoAssignRules}
      pairConstraints={pairConstraints}
      teacherAutoAssignRequest={teacherAutoAssignRequestQueue[0] ?? null}
      onTeacherAutoAssignRequestProcessed={handleTeacherAutoAssignRequestProcessed}
      studentScheduleRequest={studentScheduleRequestQueue[0] ?? null}
      onStudentScheduleRequestProcessed={handleStudentScheduleRequestProcessed}
      parentAbsenceRequest={parentAbsenceRequest}
      onParentAbsenceRequestProcessed={handleParentAbsenceRequestProcessed}
      checklistPrepRequest={checklistPrepRequest}
      onChecklistPrepRequestProcessed={handleChecklistPrepRequestProcessed}
      onChecklistPrepRequestProgress={handleChecklistPrepRequestProgress}
      isEditingStateLoadedForActingClassroom={Boolean(actingClassroomId) && loadedEditingClassroomIdRef.current === actingClassroomId}
      onParentAbsencePlacementSettled={handleParentAbsencePlacementSettled}
      initialBoardState={boardState}
      onBoardStateChange={handleBoardStateChange}
      onReplaceRegularLessons={setRegularLessons}
      onUpdateSpecialSessions={setSpecialSessions}
      onApplyReopenedSlots={applyReopenedSlotConversions}
      onUpdateClassroomSettings={updateClassroomSettings}
      onOpenBasicData={() => navigateClassroomScreen('basic-data')}
      onOpenSpecialData={() => navigateClassroomScreen('special-data')}
      onOpenAutoAssignRules={() => navigateClassroomScreen('auto-assign-rules')}
      onOpenBackupRestore={() => navigateClassroomScreen('backup-restore')}
      onPreTemplateSaveBackup={savePreTemplateSaveBackup}
      undoSnapshotLabel={undoSnapshot?.label ?? null}
      onRestoreUndoSnapshot={restoreUndoSnapshot}
      onDismissUndoSnapshot={dismissUndoSnapshot}
      onLogout={logout}
      onCopyDistributionUrl={copyBoardDistributionUrl}
      onReportToDeveloper={developerReport.open}
      reportAnswerUnreadCount={unreadReportAnswerCount}
      onOpenParentContactHistory={parentPortalQrEnabled ? openParentContactHistory : undefined}
      parentContactUnconfirmedCount={parentMessageNotifications.length}
      onSaveBoard={saveBoard}
      isBoardDirty={hasImmediateUnsavedBoardChanges}
      isBoardSaving={isSavingNow || (isRemoteSyncPending && isRemoteSyncVisible)}
      isBoardSaveDisabled={isSavingNow || (isRemoteSyncPending && isRemoteSyncVisible)}
      hasPendingSave={boardHasPendingSave}
      syncStatusMessage={shouldShowRemoteSyncStatus
        ? (remoteSyncProgress ? formatSaveProgressStatus(remoteSyncProgress.label, remoteSyncProgress.percent) : SAVE_PROGRESS_LABELS.preparing)
        : (manualFirebaseSaveStabilityEnabled ? undefined : ((isSavingNow || hasImmediateUnsavedBoardChanges) ? persistenceMessage : undefined))}
      syncProgressPercent={shouldShowRemoteSyncStatus ? remoteSyncProgress?.percent ?? 1 : null}
      syncElapsedSeconds={shouldShowRemoteSyncStatus ? remoteSyncProgress?.elapsedSeconds ?? 0 : null}
      onDeletionStockSummaryChange={handleDeletionStockSummaryChange}
      onStudentWithdrawSweepApplied={handleStudentWithdrawSweepApplied}
    />
    {developerReport.target ? null : developerReportContent}
    </>
  )
}

function App() {
  const boardShareToken = getBoardShareTokenFromUrl()
  // C1: BoardShareScreen は遅延読み込みのため Suspense で受ける。
  if (boardShareToken) {
    return (
      <Suspense fallback={<ScreenLoadingFallback />}>
        <BoardShareScreen token={boardShareToken} />
      </Suspense>
    )
  }
  return <AuthenticatedApp />
}

export default App
