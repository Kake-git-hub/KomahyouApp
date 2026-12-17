import { createHash, randomBytes } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { GoogleAuth, OAuth2Client } from 'google-auth-library'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https'
import { setGlobalOptions } from 'firebase-functions/v2/options'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import * as logger from 'firebase-functions/logger'
import { isDevelopmentClassroomIdentity, resolveDevelopmentClassroomId } from './developmentClassroomIdentity'
import { canDownloadClassroomServerBackup, resolveDevelopmentBackupAccessDecision, selectDevelopmentBackupSourceClassrooms } from './developmentBackupAccess'
import { countClassroomManagementData } from './classroomManagementCount'
// 保護者向け固定QR: 日程計算の権威は src/utils/parentSchedule.ts。functions へは prebuild(sync-shared)で複製した
// generated/parentSchedule.ts を使う(手書きコピーの持ち込み禁止・docs/spec-parent-portal.md §D)。
import {
  buildParentScheduleView,
  isParentStudentActiveOnDate,
  resolveParentScheduleRange,
  resolveParentPublishedLectureEndDateKey,
  toJstDateKey as toParentPortalJstDateKey,
} from './generated/parentSchedule'
import {
  buildParentPortalTokenFingerprint,
  buildStudentPortalOwnerId,
  decideParentPortalGetThrottle,
  findParentPortalStudent,
  generateStudentPortalToken,
  handleParentPortalGet,
  handleParentPortalPost,
  isAlreadyExistsError,
  isParentPortalEnabledForClassroom,
  normalizeIssueRequest,
  normalizeMarkNotifiedRequest,
  normalizeRevokeRequest,
  PARENT_ABSENCE_NOTICE_QUERY_LIMIT,
  PARENT_PORTAL_ERROR_INTERNAL,
  PARENT_PORTAL_ERROR_METHOD_NOT_ALLOWED,
  PARENT_PORTAL_ERROR_TOO_MANY_REQUESTS,
  pruneParentPortalGetThrottleKeys,
  readStudentPortalOwnerDoc,
  readStudentPortalTokenDoc,
  resolveIssueDecision,
  resolveParentMessageMarkWrites,
  resolveParentMessageRateLimitOutcome,
  resolveRevokeDecision,
  toParentPortalTokenPrefix,
  type ParentPortalDeps,
  type ParentPortalGetThrottleBucket,
  type StudentPortalTokenWrite,
} from './parentPortal'
import {
  countActiveStudentsOnDate,
  isFutureSnapshotDate,
  isMonthlyStudentCountSnapshotDate,
  toJstDateKey,
  toMonthKeyFromDateKey,
} from './monthlyStudentCount'
import { resolveOptimisticVersionDecision, STALE_SNAPSHOT_ERROR_MARKER } from './optimisticVersion'
import { requiresClassroomExistenceCheck, resolveClassroomAccessDecision } from './classroomAccess'
import { normalizeClientInfo, normalizeOperationEvents, type NormalizedOperationEvent } from './operationEvents'
import { buildOperationTraceDoc, normalizeSaveOperationTrace } from './operationTraces'
import { buildSaveFailureAlertMail, resolveSaveFailureAlertThrottle, SAVE_FAILURE_ALERT_COLLECTION, SAVE_FAILURE_ALERT_SMTP_TIMEOUTS, SAVE_FAILURE_ALERT_TIMEOUT_MS, shouldSendSaveFailureAlert, withTimeout, type SaveFailureAlertKind } from './saveFailureAlert'
import { classifySnapshotWriteFailure, estimateFirestoreDocumentBytes, FIRESTORE_DOCUMENT_MAX_BYTES, isSnapshotNearCapacity, resolveSnapshotCapacityRatio, SNAPSHOT_GZIP_LEVEL, SNAPSHOT_TOO_LARGE_ERROR_MARKER } from './snapshotCapacity'
import { assembleSnapshotPartsManifest, decodeSnapshotPartDoc, describeSnapshotAssemblyFailure, hashSnapshotPartInput, isSnapshotPartsAssemblyError, isSnapshotPartsManifest, SnapshotPartsAssemblyError } from './snapshotPartsReader'
import { buildSnapshotPartHashInput, buildSnapshotPartHashMapFromManifest, listSnapshotPartKeysForLayout, listSnapshotPartReferences, resolveSnapshotPartGcActions, SNAPSHOT_PARTS_STORAGE_FORMAT, SNAPSHOT_PARTS_SUBCOLLECTION, validateSnapshotPartsManifest } from './generated/classroomSnapshotParts'
import { buildPartsSaveAttemptRecord, buildQrMergedCorePart, buildQrMergeWriterId, buildSnapshotParts, buildSnapshotPartsFromPartsSave, gunzipBase64Utf8, isPartsKeyedSaveAttempt, mergeLectureSubmissionIntoPayload, normalizePartsSaveClientDiag, planSnapshotPartsCommit, resolvePartsSaveBaseVersionError, resolveReferencedSnapshotPartDocIds, resolveReplayManifestHashes, resolveSaveAttemptReplay, resolveSnapshotPartsCapacityNotices, resolveSnapshotPartsSendMode, shouldRollbackManifestAfterReadbackFailure, SNAPSHOT_MANIFEST_SELECT_FIELDS, summarizePreviousSaveAttempt, toSnapshotPartsToWrite, verifySnapshotPartsReadback, type LectureSubmissionMergeInput, type PartsSaveClientDiag, type SnapshotPartsToWrite } from './snapshotPartsWriter'
import { buildClientTooOldMessage, buildPartsBaseMismatchMessage, buildPartsFormatUnsupportedMessage, isClientNewEnoughForSnapshotParts, isWeeklySplitSnapshotStorageEnabledForClassroom, PARTS_INVALID_ERROR_MESSAGE, resolveSnapshotWriteFormat, SNAPSHOT_PARTS_MIN_CLIENT_APP_VERSION } from './snapshotStorageFormat'
import type { NormalizedDeveloperReportTraceEntry } from './developerReport'
import { isDeveloperMember, sortBillingWorkspaces, summarizeBillingWorkspace, type BillingWorkspaceSummary } from './billingWorkspaces'
import { buildDeveloperReportAttachmentStoragePath, buildDeveloperReportId, buildDeveloperReportMail, buildDeveloperReportStoragePath, isAutoErrorReportNote, isMailTransportConfigured, isVerificationChecklistReport, normalizeDeveloperReport, normalizeDeveloperReportAttachments, resolveDeveloperReportAttachmentLimit, resolveDeveloperReportMailSkipReason, selectDeveloperReportMailAttachment, shouldSendDeveloperReportMailOnWrite, trimDeveloperReportTraceToBudget, type DeveloperReportMailSource } from './developerReport'
import { createTransport } from 'nodemailer'
import { buildCloseIssueRequest, buildGetIssueRequest, GITHUB_ISSUE_CLOSE_TOKEN_MISSING_MESSAGE, interpretCloseIssueResponse, interpretGetIssueResponse, normalizeCloseGitHubIssueRequest, readGitHubIssueCloseToken } from './githubIssueClose'
import { buildPendingReportAnswerDoc, buildReportAnswerAiUpdate, normalizeAnswerDeveloperReportRequest, normalizeMarkReportAnswersReadRequest, normalizeResolveDeveloperReportRequest, planReportAnswerWrite, planReportResolveWrite, REPORT_ANSWERS_COLLECTION, resolveReportAnswerReadWrites, shouldCreateReportAnswerDoc, type ReportAnswerDoc } from './reportAnswers'
import { buildOtherClassroomNameWords, describeQuestionAiError, estimateQuestionAiCostYen, generateQuestionAiAnswer, isQuestionAiAnswerEnabledForClassroom, QUESTION_AI_MODEL, shouldAnswerQuestionWithAi } from './questionAiAnswer'
import { buildQuestionAiStudentDigest } from './questionAiStudentDigest'
import { findLectureSubmissionRegularOnlyConflict } from './lectureSubmissionRegularOnly'
import { buildLessonLedgerDayDoc, normalizeLessonLedger, toJstDateKeyFromIso, type NormalizedLessonLedger } from './lessonLedger'
import { buildEarliestLedgerAfterQuery, buildLatestLedgerQuery, handleGetStudentLessonHistory, isLessonHistoryDateKey, type LessonLedgerDayDocLike } from './lessonLedgerHistory'
import {
  compressBackupJson,
  GOOGLE_DRIVE_BACKUP_COMPRESSED_SUFFIX,
  shouldKeepGoogleDriveBackupByName,
  buildWorkspaceAutoBackupDisplayLabel,
  buildWorkspaceAutoBackupStoragePath,
  isWorkspaceAutoBackupSkippedAt,
  resolveBackupKindFromSummary,
  serializeWorkspaceBackupJson,
  shouldKeepWorkspaceAutoBackup,
  shouldKeepWorkspaceIncidentBackup,
  toQuarterHourlyDateKeyJst,
  WORKSPACE_INCIDENT_BACKUP_RETENTION_DAYS,
  buildClassroomSaveHistoryStoragePath,
  CLASSROOM_SAVE_HISTORY_PREFIX,
  CLASSROOM_SAVE_HISTORY_RETENTION_DAYS,
  shouldKeepClassroomSaveHistory,
  isGoogleDriveDailyPruneRunAt,
  type WorkspaceAutoBackupKind,
} from './workspaceBackupSchedule'
import {
  buildRetentionTargets,
  chunkItems,
  CLASSROOM_SAVE_HISTORY_PRUNE_PAGE_LIMIT,
  CLASSROOM_SAVE_HISTORY_PRUNE_TIME_BUDGET_MS,
  INCIDENT_BACKUP_PRUNE_TIME_BUDGET_MS,
  resolveRetentionCutoffIso,
  RETENTION_CLEANUP_FUNCTION_TIMEOUT_SECONDS,
  RETENTION_CLEANUP_PAGE_LIMIT,
  RETENTION_CLEANUP_TIME_BUDGET_MS,
  runBudgetedDeletionSweep,
  SNAPSHOT_PART_GC_TIME_BUDGET_MS,
  WORKSPACE_BACKUP_ORPHAN_PRUNE_TIME_BUDGET_MS,
  type RetentionTargetKey,
} from './retentionCleanup'
// 自動バックアップの教室別化(docs/spec-save-restore.md §10)。パス・教室ファイル・目次・3 点照合・全体の組み立て直しは
// src/utils/workspaceBackupLayout.ts が権威で、functions へは prebuild(sync-shared)で複製した generated/ を使う(手書きコピー禁止)。
import {
  assertSafeWorkspaceBackupClassroomId,
  assertSafeWorkspaceBackupDateKey,
  assertSafeWorkspaceBackupWorkspaceKey,
  buildGoogleDriveClassroomBackupFileName,
  buildGoogleDriveIndexBackupFileName,
  buildWorkspaceBackupClassroomStoragePath,
  buildWorkspaceBackupIndexStoragePath,
  buildWorkspaceBackupSnapshot,
  buildWorkspaceBackupTimePointPrefix,
  isOrphanedWorkspaceBackupFolder,
  isSafeWorkspaceBackupPathSegment,
  isWorkspaceBackupLayoutError,
  listWorkspaceBackupMissingClassroomIds,
  resolveWorkspaceBackupSummaryLayout,
  validateWorkspaceBackupClassroomFile,
  validateWorkspaceBackupIndex,
  WORKSPACE_BACKUP_INDEX_FILE_NAME,
  WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM,
  WORKSPACE_BACKUP_QUARTER_HOURLY_FOLDER,
  WORKSPACE_BACKUP_STORAGE_PREFIX,
  type WorkspaceBackupLayout,
} from './generated/workspaceBackupLayout'
import { parseWorkspaceAutoBackupLayoutConfig, readBackupDownloadPurpose, resolveWorkspaceAutoBackupLayout } from './workspaceBackupLayoutConfig'
import { writePerClassroomWorkspaceBackup, type PerClassroomBackupWriteIo } from './workspaceBackupWriter'
import { readVerificationChecklistVersion, selectVerificationChecklistStatusReports, VERIFICATION_CHECKLIST_STATUS_SELECT_FIELDS } from './verificationChecklistStatus'

initializeApp()

setGlobalOptions({
  region: process.env.FUNCTION_REGION ?? 'asia-northeast1',
  maxInstances: 10,
})

const firestore = getFirestore()
const auth = getAuth()
const storage = getStorage()
const STORAGE_BUCKET = process.env.STORAGE_BUCKET ?? 'komahyouapp-prod.firebasestorage.app'

const WORKSPACE_QUARTER_HOURLY_AUTO_BACKUP_SCHEDULE = process.env.WORKSPACE_QUARTER_HOURLY_AUTO_BACKUP_SCHEDULE ?? '*/15 * * * *'
const WORKSPACE_AUTO_BACKUP_TIME_ZONE = 'Asia/Tokyo'
const WORKSPACE_INCIDENT_BACKUP_PREFIX = 'workspace-incident-backups'
const WORKSPACE_LATEST_ROLLBACK_PREFIX = 'workspace-latest-rollbacks'
const FIREBASE_INLINE_SNAPSHOT_JSON_BYTE_LIMIT = 700_000
const FIREBASE_COMPRESSED_SNAPSHOT_ENCODING = 'gzip-base64'
const GOOGLE_DRIVE_API_SCOPE = 'https://www.googleapis.com/auth/drive'
/** Drive の間引きで同時に投げる DELETE の本数(教室別形式では 1 日 1 回に約 55 回 × 教室数が溜まるため・§10-6)。 */
const GOOGLE_DRIVE_DELETE_CONCURRENCY = 10
const GOOGLE_DRIVE_API_BASE_URL = 'https://www.googleapis.com/drive/v3'
const GOOGLE_DRIVE_UPLOAD_API_BASE_URL = 'https://www.googleapis.com/upload/drive/v3'
const GOOGLE_DRIVE_BACKUP_FOLDER_ID = (process.env.GOOGLE_DRIVE_BACKUP_FOLDER_ID ?? '').trim()
const GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64 = (process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64 ?? '').trim()
const GOOGLE_DRIVE_OAUTH_CLIENT_ID = (process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID ?? '').trim()
const GOOGLE_DRIVE_OAUTH_CLIENT_SECRET = (process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET ?? '').trim()
const GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN = (process.env.GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN ?? '').trim()

type ClassroomContractStatus = 'active' | 'suspended'

type WorkspaceUserRole = 'developer' | 'manager'

type FirebaseWorkspaceMemberDoc = {
  displayName?: string
  email?: string
  role?: WorkspaceUserRole
  assignedClassroomId?: string | null
}

type FirebaseClassroomDoc = {
  name?: string
  contractStatus?: ClassroomContractStatus
  contractStartDate?: string
  contractEndDate?: string
  managerUserId?: string
  isTemporarilySuspended?: boolean
  temporarySuspensionReason?: string
  updatedAt?: string
}

type FirebasePersistedBoardWeek = {
  cells?: unknown[]
}

type FirebasePersistedBoardState = {
  weeks?: Array<FirebasePersistedBoardWeek | unknown[]>
} & Record<string, unknown>

type FirebaseAppSnapshotPayload = {
  screen?: string
  classroomSettings?: Record<string, unknown>
  managers?: unknown[]
  teachers?: unknown[]
  students?: unknown[]
  regularLessons?: unknown[]
  groupLessons?: unknown[]
  specialSessions?: unknown[]
  autoAssignRules?: unknown[]
  pairConstraints?: unknown[]
  boardState?: FirebasePersistedBoardState | null
} & Record<string, unknown>

type FirebaseClassroomSnapshotDoc = {
  schemaVersion?: number
  savedAt?: string
  data?: FirebaseAppSnapshotPayload
  dataEncoding?: typeof FIREBASE_COMPRESSED_SNAPSHOT_ENCODING
  compressedData?: string
  dataByteLength?: number
  updatedBy?: string
  updatedAt?: string
  // A1: 楽観ロック用の単調増加版数。保存ごとに +1。旧データには無いので optional。
  version?: number
  // 週単位の分割保存(docs/spec-save-restore.md §9-3-4): この印があれば目次(中身は snapshotParts/ の部品)。
  // 目次の全項目は generated/classroomSnapshotParts.ts の SnapshotPartsManifest。ここでは読み手が触る分だけ書く。
  storageFormat?: string
  storageFormatVersion?: number
  saveId?: string
  compositeHash?: string
  managementCount?: number
}

type WorkspaceUser = {
  id: string
  name: string
  email: string
  role: WorkspaceUserRole
  assignedClassroomId: string | null
}

type WorkspaceClassroom = {
  id: string
  name: string
  contractStatus: ClassroomContractStatus
  contractStartDate: string
  contractEndDate: string
  managerUserId: string
  isTemporarilySuspended: boolean
  temporarySuspensionReason: string
  data: Record<string, unknown>
}

type WorkspaceSnapshot = {
  schemaVersion: number
  savedAt: string
  developerPassword: string
  developerCloudBackupEnabled: boolean
  developerCloudBackupFolderName: string
  developerCloudSyncedAutoBackupKeys: string[]
  currentUserId: string
  actingClassroomId: string | null
  classrooms: WorkspaceClassroom[]
  users: WorkspaceUser[]
}

type GoogleDriveBackupStatus = 'disabled' | 'synced' | 'failed'

type GoogleDriveBackupDiagnostic = {
  workspaceKey: string
  backupDateKey: string
  backupKind: WorkspaceAutoBackupKind
  status: GoogleDriveBackupStatus
  configured: boolean
  folderIdMasked: string
  authSource: 'application-default' | 'service-account-json' | 'oauth-refresh-token'
  serviceAccountEmail: string
  fileId?: string
  fileName?: string
  error?: string
  errorStatusCode?: number
  errorHint?: string
}

type WorkspaceAutoBackupSummaryDoc = {
  backupDateKey: string
  backupKind?: WorkspaceAutoBackupKind
  displayLabel?: string
  savedAt: string
  sourceSavedAt: string
  storagePath: string
  createdAt: string
  /** 分割形式で組み立てられず除いた教室(INV-14・§9-5-3)。無い＝旧版が書いた記録。 */
  missingClassroomIds?: string[]
  /**
   * 時点の形式(§10-3)。'per-classroom-v1' = 教室ごとの gzip＋目次(storagePath は index.json)。無い＝旧形式(全体 1 本)。
   * ★教室の一覧や教室名は要約に載せない(要約は会社のメンバー全員が読めるため・AC-B7)。一覧は Storage の目次からサーバーだけが読む。
   */
  layout?: WorkspaceBackupLayout
  /** 教室別形式で書いた教室ファイルの数(欠けた教室は含まない)。 */
  classroomCount?: number
  googleDriveBackupStatus?: GoogleDriveBackupStatus
  googleDriveBackupFileId?: string
  googleDriveBackupFileName?: string
  googleDriveBackupError?: string
  googleDriveBackupErrorHint?: string
  googleDriveBackupErrorAt?: string
  googleDriveBackupAuthSource?: string
  googleDriveBackupServiceAccountEmail?: string
  googleDriveBackupFolderIdMasked?: string
}

type ClassroomLatestRollbackStorageDoc = {
  classroomId: string
  sourceSavedAt: string
  capturedAt: string
  snapshot: FirebaseClassroomSnapshotDoc
}

// 保存ごとの教室版履歴(classroom-save-history/・2026-10-22 案 1)。直前ロールバックと同じ形に版数を足したもの
// (tools/snapshot-diff.mjs が同じ読み方で両方を読める)。
type ClassroomSaveHistoryStorageDoc = ClassroomLatestRollbackStorageDoc & { version: number }

type GoogleDriveFileMetadata = {
  id?: string
  name?: string
  appProperties?: Record<string, string>
}

type GoogleDriveFileListResponse = {
  files?: GoogleDriveFileMetadata[]
  nextPageToken?: string
}

let cachedGoogleDriveAuth: GoogleAuth | null = null
let cachedGoogleDriveOAuthClient: OAuth2Client | null = null

function readString(value: unknown, fieldName: string) {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} は文字列で指定してください。`)
  }

  return value.trim()
}

function readOptionalString(value: unknown, fieldName: string) {
  if (typeof value === 'undefined' || value === null) return ''
  return readString(value, fieldName)
}

function readPayloadObject(value: unknown, fieldName: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', `${fieldName} の形式が不正です。`)
  }

  return value as Record<string, unknown>
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false

  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sanitizeObjectEntries(entries: Array<[string, unknown]>) {
  const sanitizedObject: Record<string, unknown> = {}

  entries.forEach(([key, entry]) => {
    const sanitizedEntry = sanitizeFirestoreValue(entry)
    if (typeof sanitizedEntry !== 'undefined') {
      sanitizedObject[key] = sanitizedEntry
    }
  })

  return sanitizedObject
}

function sanitizeFirestoreValue(value: unknown): unknown {
  if (typeof value === 'undefined') return undefined
  if (value === null) return null
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (value instanceof Set) return Array.from(value, (entry) => {
    const sanitizedEntry = sanitizeFirestoreValue(entry)
    return typeof sanitizedEntry === 'undefined' ? null : sanitizedEntry
  })
  if (value instanceof Map) return sanitizeObjectEntries(Array.from(value.entries()).map(([key, entry]) => [String(key), entry]))
  if (typeof value === 'number' && !Number.isFinite(value) && !Number.isNaN(value)) return null

  if (Array.isArray(value)) {
    return value.map((entry) => {
      const sanitizedEntry = sanitizeFirestoreValue(entry)
      return typeof sanitizedEntry === 'undefined' ? null : sanitizedEntry
    })
  }

  if (isPlainObject(value)) {
    return sanitizeObjectEntries(Object.entries(value))
  }

  if (typeof value === 'object') {
    const jsonValue = typeof (value as { toJSON?: unknown }).toJSON === 'function'
      ? (value as { toJSON: () => unknown }).toJSON()
      : null
    if (jsonValue !== null) return sanitizeFirestoreValue(jsonValue)

    const enumerableEntries = Object.entries(value as Record<string, unknown>)
    if (enumerableEntries.length > 0) return sanitizeObjectEntries(enumerableEntries)
    return null
  }

  return value
}

function sanitizeForFirestore<T>(value: T): T {
  return sanitizeFirestoreValue(value) as T
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(',')}]`
  const objectValue = value as Record<string, unknown>
  return `{${Object.keys(objectValue).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(objectValue[key])}`).join(',')}}`
}

function hashSnapshotPayload(payload: Record<string, unknown>) {
  return createHash('sha256').update(stableStringify(payload), 'utf8').digest('hex')
}

async function assertNoSnapshotDataLoss(params: {
  snapshotRef: FirebaseFirestore.DocumentReference
  previousSnapshot: FirebaseClassroomSnapshotDoc | null
  /** 教室データ全体(従来の形)。 */
  nextPayload?: Record<string, unknown>
  /** 段階 C: partsSave で送られた core の管理データ件数(nextPayload の代わり・同じ数え方 countClassroomManagementData)。 */
  nextManagementCount?: number
}) {
  // どちらも無ければ 0 件として扱う(止める側に倒す)。
  const nextManagementCount = typeof params.nextManagementCount === 'number' ? params.nextManagementCount : countClassroomManagementData(params.nextPayload ?? {})
  if (nextManagementCount > 0) return
  if (!params.previousSnapshot) return

  // 前回の件数: 分割形式の目次なら managementCount をそのまま使う(部品を読まない・§9-4-6)。旧形式なら 1 回だけ解凍して数える。
  // 組み立てられない教室は例外のまま上へ(空の教室データで「前回 0 件」と誤判定して上書きを通さない・INV-14)。
  const previousManagementCount = isSnapshotPartsManifest(params.previousSnapshot) && typeof params.previousSnapshot.managementCount === 'number'
    ? params.previousSnapshot.managementCount
    : await (async () => {
      const previousPayload = await readClassroomSnapshotPayload(params.snapshotRef, params.previousSnapshot)
      return previousPayload ? countClassroomManagementData(previousPayload) : 1
    })()
  if (previousManagementCount <= 0) return

  // 安全弁(空の管理データで既存データを上書きしない)。画面には平易な文言だけを出し、件数は details とログへ残す。
  logger.warn('[saveClassroomSnapshot] 空の管理データでの上書きを中止しました', { previousManagementCount })
  throw new HttpsError('failed-precondition', '中身が空のため、保存を中止しました。教室データを確認してください。', {
    reason: 'empty-management-data',
    previousManagementCount,
  })
}

function isGoogleDriveBackupConfigured() {
  return GOOGLE_DRIVE_BACKUP_FOLDER_ID.length > 0
}

function isGoogleDriveOAuthConfigured() {
  return GOOGLE_DRIVE_OAUTH_CLIENT_ID.length > 0 && GOOGLE_DRIVE_OAUTH_CLIENT_SECRET.length > 0 && GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN.length > 0
}

function maskDiagnosticValue(value: string) {
  if (!value) return ''
  if (value.length <= 10) return `${value.slice(0, 2)}***${value.slice(-2)}`
  return `${value.slice(0, 6)}...${value.slice(-4)}`
}

function truncateDiagnosticText(value: string, maxLength = 1800) {
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength)}...`
}

function getGoogleDriveCredentialDiagnostic() {
  const oauthParts = [GOOGLE_DRIVE_OAUTH_CLIENT_ID, GOOGLE_DRIVE_OAUTH_CLIENT_SECRET, GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN]
  if (oauthParts.some((value) => value.length > 0)) {
    const missingFields = [
      GOOGLE_DRIVE_OAUTH_CLIENT_ID ? '' : 'GOOGLE_DRIVE_OAUTH_CLIENT_ID',
      GOOGLE_DRIVE_OAUTH_CLIENT_SECRET ? '' : 'GOOGLE_DRIVE_OAUTH_CLIENT_SECRET',
      GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN ? '' : 'GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN',
    ].filter(Boolean)
    return {
      authSource: 'oauth-refresh-token' as const,
      serviceAccountEmail: '',
      credentialError: missingFields.length > 0 ? `Google Drive OAuth 設定が不足しています: ${missingFields.join(', ')}` : '',
    }
  }

  if (!GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64) {
    return {
      authSource: 'application-default' as const,
      serviceAccountEmail: '',
      credentialError: '',
    }
  }

  try {
    const decodedJson = Buffer.from(GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64, 'base64').toString('utf8')
    const parsed = JSON.parse(decodedJson)
    const serviceAccountEmail = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.client_email === 'string'
      ? parsed.client_email
      : ''
    return {
      authSource: 'service-account-json' as const,
      serviceAccountEmail,
      credentialError: '',
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      authSource: 'service-account-json' as const,
      serviceAccountEmail: '',
      credentialError: `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64 の読込に失敗しました: ${message}`,
    }
  }
}

async function readDefaultRuntimeServiceAccountEmail() {
  if (!process.env.K_SERVICE) return ''

  try {
    const response = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email', {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(1000),
    })
    if (!response.ok) return ''
    return (await response.text()).trim()
  } catch {
    return ''
  }
}

function getGoogleDriveErrorStatusCode(error: unknown) {
  if (!(error instanceof Error)) return undefined
  const match = error.message.match(/failed \((\d{3})\)/)
  if (!match) return undefined
  const statusCode = Number(match[1])
  return Number.isFinite(statusCode) ? statusCode : undefined
}

function buildGoogleDriveErrorHint(message: string) {
  if (!message) return ''
  if (message.includes('GOOGLE_DRIVE_BACKUP_FOLDER_ID')) {
    return 'Functions の GOOGLE_DRIVE_BACKUP_FOLDER_ID が未設定です。functions/.env を設定して Functions を再デプロイしてください。'
  }
  if (message.includes('SERVICE_DISABLED') || message.includes('accessNotConfigured') || message.includes('drive.googleapis.com/overview')) {
    return 'Google Cloud Console で Google Drive API が未有効です。drive.googleapis.com を有効化して数分後に再実行してください。'
  }
  if (message.includes('storageQuotaExceeded') || message.includes('Service Accounts do not have storage quota')) {
    return '通常のマイドライブフォルダへサービスアカウントでは新規作成できません。共有ドライブを使うか、Google Drive OAuth refresh token を Functions に設定してください。'
  }
  if (message.includes('File not found') || message.includes('notFound') || message.includes('404')) {
    return 'Drive フォルダ ID が違うか、実行サービスアカウントにフォルダ共有権限がありません。フォルダ ID と共有先メールを確認してください。'
  }
  if (message.includes('insufficient') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
    return 'Drive 側の共有権限が不足しています。実行サービスアカウントを対象フォルダに編集者として共有してください。'
  }
  return ''
}

async function buildGoogleDriveBackupDiagnostic(params: {
  workspaceKey: string
  backupDateKey: string
  backupKind: WorkspaceAutoBackupKind
  status: GoogleDriveBackupStatus
  fileId?: string
  fileName?: string
  error?: unknown
}): Promise<GoogleDriveBackupDiagnostic> {
  const credentialDiagnostic = getGoogleDriveCredentialDiagnostic()
  const serviceAccountEmail = credentialDiagnostic.serviceAccountEmail || await readDefaultRuntimeServiceAccountEmail()
  const rawErrorMessage = params.error instanceof Error
    ? params.error.message
    : typeof params.error === 'undefined'
      ? (params.status === 'disabled' && !isGoogleDriveBackupConfigured()
          ? 'GOOGLE_DRIVE_BACKUP_FOLDER_ID が未設定のため、Google Drive 同期は実行されません。'
          : credentialDiagnostic.credentialError)
      : String(params.error)
  const error = rawErrorMessage ? truncateDiagnosticText(rawErrorMessage) : undefined

  return {
    workspaceKey: params.workspaceKey,
    backupDateKey: params.backupDateKey,
    backupKind: params.backupKind,
    status: params.status,
    configured: isGoogleDriveBackupConfigured(),
    folderIdMasked: maskDiagnosticValue(GOOGLE_DRIVE_BACKUP_FOLDER_ID),
    authSource: credentialDiagnostic.authSource,
    serviceAccountEmail,
    fileId: params.fileId,
    fileName: params.fileName,
    error,
    errorStatusCode: getGoogleDriveErrorStatusCode(params.error),
    errorHint: error ? buildGoogleDriveErrorHint(error) : undefined,
  }
}

function buildGoogleDriveBackupSummaryFields(diagnostic: GoogleDriveBackupDiagnostic, savedAt: string) {
  return {
    googleDriveBackupStatus: diagnostic.status,
    googleDriveBackupFileId: diagnostic.fileId ?? '',
    googleDriveBackupFileName: diagnostic.fileName ?? '',
    googleDriveBackupError: diagnostic.error ?? '',
    googleDriveBackupErrorHint: diagnostic.errorHint ?? '',
    googleDriveBackupErrorAt: diagnostic.status === 'failed' ? savedAt : '',
    googleDriveBackupAuthSource: diagnostic.authSource,
    googleDriveBackupServiceAccountEmail: diagnostic.serviceAccountEmail,
    googleDriveBackupFolderIdMasked: diagnostic.folderIdMasked,
  }
}

function requireGoogleDriveBackupFolderId() {
  if (!GOOGLE_DRIVE_BACKUP_FOLDER_ID) {
    throw new Error('GOOGLE_DRIVE_BACKUP_FOLDER_ID が未設定です。')
  }
  return GOOGLE_DRIVE_BACKUP_FOLDER_ID
}

function readGoogleDriveServiceAccountCredentials() {
  if (!GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64) return undefined

  try {
    const decodedJson = Buffer.from(GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64, 'base64').toString('utf8')
    const parsed = JSON.parse(decodedJson)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('decoded JSON is not an object')
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    const message = error instanceof Error ? error.message : 'JSON parse failed'
    throw new Error(`GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64 の読込に失敗しました: ${message}`)
  }
}

function getGoogleDriveAuth() {
  if (cachedGoogleDriveAuth) return cachedGoogleDriveAuth

  const credentials = readGoogleDriveServiceAccountCredentials()
  cachedGoogleDriveAuth = credentials
    ? new GoogleAuth({ credentials, scopes: [GOOGLE_DRIVE_API_SCOPE] })
    : new GoogleAuth({ scopes: [GOOGLE_DRIVE_API_SCOPE] })
  return cachedGoogleDriveAuth
}

function getGoogleDriveOAuthClient() {
  if (cachedGoogleDriveOAuthClient) return cachedGoogleDriveOAuthClient
  if (!isGoogleDriveOAuthConfigured()) {
    throw new Error('Google Drive OAuth 設定が不足しています。GOOGLE_DRIVE_OAUTH_CLIENT_ID / GOOGLE_DRIVE_OAUTH_CLIENT_SECRET / GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN を設定してください。')
  }

  cachedGoogleDriveOAuthClient = new OAuth2Client(GOOGLE_DRIVE_OAUTH_CLIENT_ID, GOOGLE_DRIVE_OAUTH_CLIENT_SECRET)
  cachedGoogleDriveOAuthClient.setCredentials({ refresh_token: GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN })
  return cachedGoogleDriveOAuthClient
}

async function getGoogleDriveAccessToken() {
  const client = isGoogleDriveOAuthConfigured()
    ? getGoogleDriveOAuthClient()
    : await getGoogleDriveAuth().getClient()
  const tokenResponse = await client.getAccessToken()
  const accessToken = typeof tokenResponse === 'string' ? tokenResponse : tokenResponse?.token
  if (!accessToken) {
    throw new Error('Google Drive API 用のアクセストークンを取得できませんでした。')
  }
  return accessToken
}

async function googleDriveApiFetch(params: {
  path: string
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string | undefined>
  headers?: Record<string, string>
  body?: string | Buffer
  upload?: boolean
}) {
  const accessToken = await getGoogleDriveAccessToken()
  const baseUrl = params.upload ? GOOGLE_DRIVE_UPLOAD_API_BASE_URL : GOOGLE_DRIVE_API_BASE_URL
  const url = new URL(`${baseUrl}${params.path}`)

  Object.entries(params.query ?? {}).forEach(([key, value]) => {
    if (typeof value === 'string' && value.length > 0) {
      url.searchParams.set(key, value)
    }
  })

  const response = await fetch(url, {
    method: params.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...params.headers,
    },
    body: params.body,
  })

  if (response.ok) return response

  const errorText = await response.text().catch(() => '')
  throw new Error(`Google Drive API ${params.method ?? 'GET'} ${params.path} failed (${response.status}): ${errorText}`)
}

function escapeGoogleDriveQueryLiteral(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function buildGoogleDriveBackupFileName(workspaceKey: string, backupDateKey: string, backupKind: WorkspaceAutoBackupKind) {
  const safeWorkspaceKey = workspaceKey.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace'
  // 2026-09-04: Drive は gzip でミラー(15GB 上限対策・日次 400 日保持)。復元時は解凍すれば元の JSON と同一。
  return `komahyouapp_${safeWorkspaceKey}_${backupKind}_${backupDateKey}${GOOGLE_DRIVE_BACKUP_COMPRESSED_SUFFIX}`
}

async function findGoogleDriveBackupFile(fileName: string) {
  const folderId = requireGoogleDriveBackupFolderId()
  const query = [
    `'${escapeGoogleDriveQueryLiteral(folderId)}' in parents`,
    `name = '${escapeGoogleDriveQueryLiteral(fileName)}'`,
    'trashed = false',
  ].join(' and ')
  const response = await googleDriveApiFetch({
    path: '/files',
    query: {
      q: query,
      fields: 'files(id,name,appProperties)',
      pageSize: '1',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    },
  })
  const payload = await response.json() as GoogleDriveFileListResponse
  return payload.files?.[0] ?? null
}

function buildGoogleDriveMultipartBody(metadata: Record<string, unknown>, content: Buffer, contentType: string) {
  const boundary = `komahyouapp-drive-${randomBytes(8).toString('hex')}`
  // 本文はバイナリ(gzip)なので文字列結合せず Buffer で連結する(文字列化すると壊れる)。
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`, 'utf8'),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ])
  return { boundary, body }
}

/**
 * Drive の設定フォルダへ gzip ファイルを 1 本作るか更新する(同じ名前を探して PATCH / POST)。旧形式の全体 1 本(upsertWorkspaceGoogleDriveBackup)と
 * 教室別形式の教室ファイル・目次(§10-6)が共通で使う。appProperties には必ず workspaceKey を入れる(間引きの一覧がこれで絞る・§8-2)。
 */
async function upsertGoogleDriveGzipFile(params: { fileName: string; body: Buffer; appProperties: Record<string, string> }) {
  const folderId = requireGoogleDriveBackupFolderId()
  const existingFile = await findGoogleDriveBackupFile(params.fileName)
  const metadata: Record<string, unknown> = {
    name: params.fileName,
    mimeType: 'application/gzip',
    appProperties: {
      ...params.appProperties,
      managedBy: 'komahyouapp-functions',
    },
  }
  if (!existingFile?.id) {
    metadata.parents = [folderId]
  }

  const { boundary, body } = buildGoogleDriveMultipartBody(metadata, params.body, 'application/gzip')
  const response = await googleDriveApiFetch({
    path: existingFile?.id ? `/files/${existingFile.id}` : '/files',
    method: existingFile?.id ? 'PATCH' : 'POST',
    upload: true,
    query: {
      uploadType: 'multipart',
      supportsAllDrives: 'true',
    },
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  })
  const payload = await response.json() as GoogleDriveFileMetadata

  return {
    fileId: payload.id ?? existingFile?.id ?? '',
    fileName: payload.name ?? params.fileName,
  }
}

async function upsertWorkspaceGoogleDriveBackup(params: {
  workspaceKey: string
  backupDateKey: string
  backupKind: WorkspaceAutoBackupKind
  snapshotJson: string
  savedAt: string
  sourceSavedAt: string
}) {
  if (!isGoogleDriveBackupConfigured()) return null

  return upsertGoogleDriveGzipFile({
    fileName: buildGoogleDriveBackupFileName(params.workspaceKey, params.backupDateKey, params.backupKind),
    body: compressBackupJson(params.snapshotJson),
    appProperties: {
      workspaceKey: params.workspaceKey,
      backupDateKey: params.backupDateKey,
      backupKind: params.backupKind,
      savedAt: params.savedAt,
      sourceSavedAt: params.sourceSavedAt,
    },
  })
}

async function listWorkspaceGoogleDriveBackupFiles(workspaceKey: string) {
  if (!isGoogleDriveBackupConfigured()) return [] as GoogleDriveFileMetadata[]

  const folderId = requireGoogleDriveBackupFolderId()
  const files: GoogleDriveFileMetadata[] = []
  let pageToken = ''
  const query = [
    `'${escapeGoogleDriveQueryLiteral(folderId)}' in parents`,
    'trashed = false',
    `appProperties has { key='workspaceKey' and value='${escapeGoogleDriveQueryLiteral(workspaceKey)}' }`,
  ].join(' and ')

  do {
    const response = await googleDriveApiFetch({
      path: '/files',
      query: {
        q: query,
        fields: 'nextPageToken,files(id,name,appProperties)',
        pageSize: '1000',
        includeItemsFromAllDrives: 'true',
        supportsAllDrives: 'true',
        pageToken: pageToken || undefined,
      },
    })
    const payload = await response.json() as GoogleDriveFileListResponse
    files.push(...(payload.files ?? []))
    pageToken = payload.nextPageToken ?? ''
  } while (pageToken)

  return files
}

function shouldKeepGoogleDriveBackupFile(file: GoogleDriveFileMetadata, nowMs: number) {
  const appProperties = file.appProperties ?? {}
  const savedAt = appProperties.savedAt ?? appProperties.sourceSavedAt ?? ''
  const savedAtMs = Date.parse(savedAt) || 0
  // 圧縮(.json.gz)は Storage と同じ段階間引き、旧来の非圧縮(.json)は 7 日で間引く(Drive 容量対策)。
  return shouldKeepGoogleDriveBackupByName({ name: file.name, savedAtMs, nowMs })
}

async function pruneWorkspaceGoogleDriveBackups(workspaceKey: string, referenceDate: Date) {
  if (!isGoogleDriveBackupConfigured()) return

  const nowMs = referenceDate.getTime()
  const files = await listWorkspaceGoogleDriveBackupFiles(workspaceKey)
  const staleFiles = files.filter((file) => !shouldKeepGoogleDriveBackupFile(file, nowMs))

  // 教室別形式(§10-6)では掃除が 1 日 1 回にまとまり、1 回の削除が「約 55 回 × 教室数」(20 教室で約 1,100 件)になる。Drive の rate limit で
  // 落ちないよう同時実行を抑える(regression-reviewer 中-3)。落ちた分は翌日の回がもう一度拾う。
  for (const chunk of chunkItems(staleFiles, GOOGLE_DRIVE_DELETE_CONCURRENCY)) {
    await Promise.all(chunk.map(async (file) => {
      if (!file.id) return
      await googleDriveApiFetch({
        path: `/files/${file.id}`,
        method: 'DELETE',
        query: {
          supportsAllDrives: 'true',
        },
      }).catch((error) => {
        logger.warn(`[AutoBackup] Failed to delete stale Google Drive backup: workspace=${workspaceKey}, fileId=${file.id}, message=${error instanceof Error ? error.message : String(error)}`)
      })
    }))
  }
}

function buildClassroomLatestRollbackStoragePath(workspaceKey: string, classroomId: string) {
  return `${WORKSPACE_LATEST_ROLLBACK_PREFIX}/${workspaceKey}/classrooms/${classroomId}/latest.json`
}

/**
 * 復元前の安全な控え(incident backup)のフォルダ名 `{reason}-{時刻}`(§8-1a・§10-4)。2026-10-29 から控えも教室ごとの gzip＋目次で
 * このフォルダの下に書く(BK-7: 全教室ぶんを残す・形式は教室別)。旧来の 1 本 `{reason}-{時刻}.json` は読み手(JSON 読込)がそのまま読める。
 * 90 日の掃除(pruneWorkspaceIncidentBackups)はファイルの作成時刻で 1 本ずつ判定するのでフォルダでもそのまま効く。
 */
function buildWorkspaceIncidentBackupFolderName(reason: string, savedAt: string) {
  const safeReason = reason.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'incident'
  const safeTimestamp = savedAt.replace(/[:.]/g, '-')
  return `${safeReason}-${safeTimestamp}`
}

async function writeWorkspaceIncidentBackup(workspaceKey: string, reason: string) {
  const savedAt = new Date().toISOString()
  try {
    const sources = await loadWorkspaceBackupSources(workspaceKey, savedAt)
    const folderName = buildWorkspaceIncidentBackupFolderName(reason, savedAt)
    // 教室ごとに順番に書く(1 教室ぶんのメモリ・AC-B18)。組み立てられない教室が 1 つでもあれば投げる(欠けた一式を控えにしない・M-1)。
    // Storage の書き込みは 1 回やり直してもだめなら投げる(下の catch で握る＝控え無しでも復元は進む・従来どおり)。
    const result = await writePerClassroomWorkspaceBackup({
      workspaceKey,
      backupDateKey: folderName,
      savedAt,
      sourceSavedAt: sources.latestSourceSavedAt,
      folderPrefix: `${WORKSPACE_INCIDENT_BACKUP_PREFIX}/${workspaceKey}/${folderName}/`,
      users: sources.users,
      classrooms: sources.classrooms,
      failurePolicy: { assembly: 'throw', write: 'throw' },
      io: buildPerClassroomBackupIo({ workspaceKey, reader: 'incident-backup', mirror: null }),
    })
    logger.info(`[IncidentBackup] Saved pre-restore safety snapshot to ${result.indexPath} (classrooms=${result.writtenClassroomIds.length}, bytes=${result.totalBytes}, gzip=${result.compressedBytes})`)
    return { storagePath: result.indexPath, savedAt }
  } catch (error) {
    // ★組み立てられない教室があるときは握らない(INV-14・regression-reviewer M-1): 欠けた一式を「復元前の安全な控え」にせず、
    //   呼び出し側(復元用ダウンロード)を止める。教室 ID の文字種違反(教室ファイルを作れない)も同じ扱い(BK-7: 全教室ぶんが揃わない控えで復元を進めない)。
    //   Storage の書き込み失敗は従来どおり握る(控え無しでも復元は進む)。
    if (isSnapshotPartsAssemblyError(error) || isWorkspaceBackupLayoutError(error)) throw error
    logger.error(`[IncidentBackup] Failed to save safety snapshot for workspace=${workspaceKey} reason=${reason}`, error)
    return null
  }
}

function stringifySnapshotPayload(payload: Record<string, unknown> | null) {
  if (!payload) return ''
  return JSON.stringify(payload)
}

async function writeLatestClassroomRollback(params: {
  workspaceKey: string
  classroomId: string
  snapshotRef: FirebaseFirestore.DocumentReference
  beforeSnapshot: FirebaseClassroomSnapshotDoc
  afterSnapshot?: FirebaseClassroomSnapshotDoc | null
}) {
  // 分割形式の目次なら部品から**教室データ全体**を組み立てて単一文書の形で書く(K-7・§9-6)。組み立てられなければ書かずに
  // 知らせて投げ直す(空や一部欠けの教室データを「直前の状態」として残さない・INV-14)。
  // 前後が同じ(メタだけの更新)なら書かない。分割形式どうしは全体ハッシュで判定してよい(§9-6)ので、after の部品は読まない。
  const afterSnapshot = params.afterSnapshot ?? null
  if (isSnapshotPartsManifest(params.beforeSnapshot) && isSnapshotPartsManifest(afterSnapshot) && params.beforeSnapshot.compositeHash === afterSnapshot.compositeHash) {
    return false
  }
  let beforePayload: Record<string, unknown> | null
  let afterPayload: Record<string, unknown> | null = null
  try {
    beforePayload = await readClassroomSnapshotPayload(params.snapshotRef, params.beforeSnapshot)
    // 旧形式の after だけ中身で比べる(分割形式の after は上のハッシュ比較で済ませ、50 文書の読み取りを省く)。
    if (afterSnapshot && !isSnapshotPartsManifest(afterSnapshot)) {
      afterPayload = await readClassroomSnapshotPayload(params.snapshotRef, afterSnapshot)
    }
  } catch (error) {
    await notifySnapshotAssemblyFailure({ workspaceKey: params.workspaceKey, classroomId: params.classroomId, reader: 'latest-rollback', error })
    throw error
  }
  if (!beforePayload) return false

  if (afterPayload && stringifySnapshotPayload(beforePayload) === stringifySnapshotPayload(afterPayload)) {
    return false
  }

  const capturedAt = new Date().toISOString()
  const storagePath = buildClassroomLatestRollbackStoragePath(params.workspaceKey, params.classroomId)
  const storageDoc: ClassroomLatestRollbackStorageDoc = {
    classroomId: params.classroomId,
    sourceSavedAt: params.beforeSnapshot.savedAt ?? '',
    capturedAt,
    snapshot: createStoredSnapshotDoc({
      payload: beforePayload,
      savedAt: params.beforeSnapshot.savedAt ?? capturedAt,
      updatedBy: params.beforeSnapshot.updatedBy ?? 'system',
      updatedAt: params.beforeSnapshot.updatedAt ?? params.beforeSnapshot.savedAt ?? capturedAt,
      schemaVersion: params.beforeSnapshot.schemaVersion ?? 1,
    }),
  }

  const bucket = storage.bucket(STORAGE_BUCKET)
  await bucket.file(storagePath).save(serializeWorkspaceBackupJson(storageDoc), {
    resumable: false,
    contentType: 'application/json; charset=utf-8',
    metadata: {
      cacheControl: 'private, max-age=0, no-transform',
    },
  })
  logger.info(`[LatestRollback] Saved latest classroom rollback: workspace=${params.workspaceKey}, classroom=${params.classroomId}, sourceSavedAt=${storageDoc.sourceSavedAt}`)
  return true
}

/**
 * 版履歴を書くか(純関数・テストで固定)。after に教室データが無ければ書かない。before があり、版数も保存時刻も同じなら
 * メタだけの更新(例: 自動バックアップの印)なので書かない。版数か保存時刻が進んでいれば保存なので書く(内容が同じ再保存も 1 回の保存として残す)。
 */
function shouldWriteClassroomSaveHistory(before: FirebaseClassroomSnapshotDoc | null, after: FirebaseClassroomSnapshotDoc): boolean {
  const hasPayload = Boolean(after.data && typeof after.data === 'object')
    || (after.dataEncoding === FIREBASE_COMPRESSED_SNAPSHOT_ENCODING && typeof after.compressedData === 'string' && after.compressedData.length > 0)
    || isSnapshotPartsManifest(after)
  if (!hasPayload) return false
  if (!before) return true
  return before.version !== after.version || before.savedAt !== after.savedAt
}

// 保存ごとの教室版履歴(2026-10-22 オーナー採用「即時対応のための案 1」・docs/spec-save-restore.md §8-1 #14)。
// classroomSnapshots の書き込みで **新しい版(after)** を classroom-save-history/{ws}/{classroomId}/ へ gzip で追記する。
// - 直前ロールバック(before を latest.json に 1 世代上書き)とは別物。復元 UI は読まない(調査専用・tools/snapshot-diff.mjs で読む)。
//   15 分毎バックアップでは拾えない「保存と保存の間」を、保存 1 回 1 本で 90 日ぶん辿れるようにする。
// - 内容が前と同じ書き込み(メタだけの更新・同じ内容の再保存)は書かない。
// - ★失敗は呼び出し側で握る(直前ロールバック=手動復旧の最後の砦 の書き込みを巻き添えにしない)。
// - 保持 90 日(CLASSROOM_SAVE_HISTORY_RETENTION_DAYS)。掃除は runSaveAttemptCleanup の pruneClassroomSaveHistory。
async function writeClassroomSaveHistory(params: {
  workspaceKey: string
  classroomId: string
  snapshotRef: FirebaseFirestore.DocumentReference
  beforeSnapshot?: FirebaseClassroomSnapshotDoc | null
  afterSnapshot: FirebaseClassroomSnapshotDoc
}) {
  if (!shouldWriteClassroomSaveHistory(params.beforeSnapshot ?? null, params.afterSnapshot)) return false

  const capturedAt = new Date().toISOString()
  const savedAt = params.afterSnapshot.savedAt ?? capturedAt
  const version = typeof params.afterSnapshot.version === 'number' ? params.afterSnapshot.version : 0
  const storagePath = buildClassroomSaveHistoryStoragePath(params.workspaceKey, params.classroomId, savedAt, version)
  // 旧形式の after 文書は既に保存形式(data または gzip-base64 の compressedData)なので、作り直さずそのまま包む(M-5: CPU とメモリを半分に)。
  // 分割形式の目次は中身を持たない(部品は掃除で消える)ので、**組み立てた教室データ全体**を単一文書の形にして書く(K-7・§9-6・AC-22)。
  // 組み立てられなければ書かずに知らせて投げる(呼び出し側がログだけにする・空で書かない)。
  const storageDoc: ClassroomSaveHistoryStorageDoc = {
    classroomId: params.classroomId,
    sourceSavedAt: savedAt,
    capturedAt,
    version,
    snapshot: isSnapshotPartsManifest(params.afterSnapshot)
      ? await buildAssembledStoredSnapshotDoc({ workspaceKey: params.workspaceKey, classroomId: params.classroomId, snapshotRef: params.snapshotRef, manifest: params.afterSnapshot, reader: 'save-history' })
      : params.afterSnapshot,
  }

  const bucket = storage.bucket(STORAGE_BUCKET)
  await bucket.file(storagePath).save(compressBackupJson(serializeWorkspaceBackupJson(storageDoc)), {
    resumable: false,
    contentType: 'application/gzip',
    metadata: {
      cacheControl: 'private, max-age=0, no-transform',
    },
  })
  logger.info(`[SaveHistory] Saved classroom save history: workspace=${params.workspaceKey}, classroom=${params.classroomId}, savedAt=${savedAt}, version=${version}, path=${storagePath}`)
  return true
}

function deserializeBoardState(boardState: FirebasePersistedBoardState | Record<string, unknown> | null | undefined) {
  if (!boardState || typeof boardState !== 'object') return null

  const rawWeeks = Array.isArray(boardState.weeks) ? boardState.weeks : []
  const weeks = rawWeeks.map((week) => {
    if (Array.isArray(week)) return week
    return Array.isArray(week?.cells) ? week.cells : []
  })

  return {
    ...boardState,
    weeks,
  }
}

function deserializeSnapshotPayload(payload: FirebaseAppSnapshotPayload | null | undefined) {
  if (!payload || typeof payload !== 'object') return null

  return {
    ...payload,
    boardState: deserializeBoardState(payload.boardState),
  }
}

function createStoredSnapshotDoc(params: {
  payload: Record<string, unknown>
  savedAt: string
  updatedBy: string
  updatedAt?: string
  schemaVersion?: number
  version?: number
}): FirebaseClassroomSnapshotDoc {
  const sanitizedPayload = sanitizeForFirestore(params.payload) as FirebaseAppSnapshotPayload
  const json = JSON.stringify(sanitizedPayload)
  const dataByteLength = Buffer.byteLength(json, 'utf8')
  const updatedAt = typeof params.updatedAt === 'string' ? params.updatedAt : params.savedAt
  const schemaVersion = typeof params.schemaVersion === 'number' ? params.schemaVersion : 1
  const versionField = typeof params.version === 'number' ? { version: params.version } : {}

  if (dataByteLength <= FIREBASE_INLINE_SNAPSHOT_JSON_BYTE_LIMIT) {
    return {
      schemaVersion,
      savedAt: params.savedAt,
      data: sanitizedPayload,
      updatedBy: params.updatedBy,
      updatedAt,
      ...versionField,
    }
  }

  return {
    schemaVersion,
    savedAt: params.savedAt,
    dataEncoding: FIREBASE_COMPRESSED_SNAPSHOT_ENCODING,
    // 圧縮は最大(level 9)。1 文書 1MiB 上限への余裕を作る(2026-10-27 日大前校の容量超過・snapshotCapacity.ts)。
    compressedData: gzipSync(Buffer.from(json, 'utf8'), { level: SNAPSHOT_GZIP_LEVEL }).toString('base64'),
    dataByteLength,
    updatedBy: params.updatedBy,
    updatedAt,
    ...versionField,
  }
}

function getStoredSnapshotEncoding(snapshot: FirebaseClassroomSnapshotDoc) {
  return snapshot.dataEncoding === FIREBASE_COMPRESSED_SNAPSHOT_ENCODING ? FIREBASE_COMPRESSED_SNAPSHOT_ENCODING : 'inline'
}

// 操作ログ(在庫が減る・記録が消える操作の監査記録)を保存リクエストから取り出して書く。
//
// - 置き場所は **スナップショット本体の外**(classroomSnapshots/{id}/operationEvents)。盤面データに混ぜると
//   復元/ロールバックで「消した記録」ごと巻き戻って監査に使えなくなるため。
// - 実行者(updatedBy)と受領時刻(recordedAt)は**サーバーが付ける**。クライアントの自己申告にしない。
// - ドキュメント id はイベント id。保存の再送(冪等リプレイ)で同じイベントが来ても重複しない。
// - ★**ここで失敗しても保存本体は成功のままにする**(監査記録は保存より優先度が低い)。呼び出し側は
//   この関数を await するが、内部で例外を握りつぶしてログに残す。
async function persistOperationEvents(params: {
  snapshotRef: FirebaseFirestore.DocumentReference
  events: NormalizedOperationEvent[]
  classroomId: string
  saveId: string
  savedAt: string
  updatedBy: string
  client?: { appVersion: string; userAgent: string }
}) {
  if (params.events.length === 0) return 0
  try {
    const recordedAt = new Date().toISOString()
    const collectionRef = params.snapshotRef.collection('operationEvents')
    const batch = firestore.batch()
    for (const event of params.events) {
      batch.set(collectionRef.doc(event.id), {
        classroomId: params.classroomId,
        saveId: params.saveId,
        savedAt: params.savedAt,
        updatedBy: params.updatedBy,
        ...(params.client?.appVersion ? { appVersion: params.client.appVersion } : {}),
        ...(params.client?.userAgent ? { userAgent: params.client.userAgent } : {}),
        kind: event.kind,
        detail: event.detail,
        // at=操作時刻(クライアント時計)。recordedAt=サーバー受領時刻。掃除は recordedAt を見る。
        at: event.at,
        recordedAt,
      })
    }
    await batch.commit()
    return params.events.length
  } catch (error) {
    logger.error(`[OperationLog] Failed to persist ${params.events.length} events for classroom=${params.classroomId} saveId=${params.saveId}`, error)
    return 0
  }
}

// 保存に相乗りした操作痕跡(2026-10-22 案 2)を classroomSnapshots/{id}/operationTraces/{saveId} へ残す。
// - 文書 id は saveId。保存の再送(冪等リプレイ)で同じ痕跡が来ても同じ内容で上書きされるだけ。
// - 版履歴(classroom-save-history/・案 1)と同じ saveId・savedAt・版数で突き合わせられる。
// - ★失敗しても保存本体は成功のまま(操作ログと同じ方針)。保持 90 日(OPERATION_TRACE_RETENTION_DAYS)。
async function persistOperationTrace(params: {
  snapshotRef: FirebaseFirestore.DocumentReference
  entries: NormalizedDeveloperReportTraceEntry[]
  classroomId: string
  saveId: string
  savedAt: string
  snapshotVersion: number | undefined
  updatedBy: string
  client?: { appVersion: string; userAgent: string }
}) {
  if (params.entries.length === 0) return false
  try {
    await params.snapshotRef.collection('operationTraces').doc(params.saveId).set(buildOperationTraceDoc({
      classroomId: params.classroomId,
      saveId: params.saveId,
      savedAt: params.savedAt,
      snapshotVersion: params.snapshotVersion,
      updatedBy: params.updatedBy,
      client: params.client,
      entries: params.entries,
      recordedAt: new Date().toISOString(),
    }))
    return true
  } catch (error) {
    logger.error(`[OperationTrace] Failed to persist ${params.entries.length} trace entries for classroom=${params.classroomId} saveId=${params.saveId}`, error)
    return false
  }
}

// 生徒授業台帳(生徒×科目の授業実績と未消化・元コマ一覧つき)を JST 日付ごとに残す。
// - 置き場所: classroomSnapshots/{id}/lessonLedgerDays/{YYYY-MM-DD}。同じ日の保存は上書き＝その日の最終状態。
// - 本文は gzip+base64、集計値は平文(lessonLedger.ts)。保持 2 年(掃除は runSaveAttemptCleanup)。
// - ★失敗しても保存本体は成功のまま(操作ログと同じ方針)。
async function persistLessonLedger(params: {
  snapshotRef: FirebaseFirestore.DocumentReference
  ledger: NormalizedLessonLedger | null
  classroomId: string
  saveId: string
  savedAt: string
  updatedBy: string
}) {
  if (!params.ledger) return false
  try {
    const dateKey = toJstDateKeyFromIso(params.savedAt)
    await params.snapshotRef.collection('lessonLedgerDays').doc(dateKey).set(buildLessonLedgerDayDoc({
      ledger: params.ledger,
      classroomId: params.classroomId,
      dateKey,
      savedAt: params.savedAt,
      saveId: params.saveId,
      updatedBy: params.updatedBy,
      recordedAt: new Date().toISOString(),
    }))
    return true
  } catch (error) {
    logger.error(`[LessonLedger] Failed to persist ledger for classroom=${params.classroomId} saveId=${params.saveId}`, error)
    return false
  }
}

function buildSaveAttemptPayload(params: {
  classroomId: string
  savedAt: string
  saveId: string
  payloadHash: string
  // stale / empty-management-data / base-mismatch は分割形式の書き手だけが使う終端(トランザクション内で判定するため started が残らないように・regression-reviewer 低-1)。
  // base-mismatch は段階 C(partsSave の申告ハッシュが目次と食い違った・端末が同じ saveId で送り直す・§9-4-7)。
  status: 'started' | 'verification-failed' | 'verified' | 'too-large' | 'write-failed' | 'stale' | 'empty-management-data' | 'base-mismatch'
  verified: boolean
  writeMode: string
  dataByteLength: number
  /** 保存する文書 1 件の見積もりサイズ(Firestore の計算方法・上限 1MiB)と使用率(2026-10-27)。 */
  documentByteLength?: number
  capacityRatio?: number
  snapshotEncoding: string
  updatedBy: string
  createdAt: string
  failedAt?: string
  verifiedAt?: string
  readbackHash?: string
  errorMessage?: string
  snapshotVersion?: number
  appVersion?: string
  userAgent?: string
  /** 分割形式(§9-10)の記録。storageFormat / hashScheme / compositeHash / sendMode / 件数・サイズ。旧形式では無し。 */
  partsSave?: Record<string, unknown>
}) {
  return {
    ...(params.partsSave ?? {}),
    ...(params.appVersion ? { appVersion: params.appVersion } : {}),
    ...(params.userAgent ? { userAgent: params.userAgent } : {}),
    classroomId: params.classroomId,
    savedAt: params.savedAt,
    saveId: params.saveId,
    payloadHash: params.payloadHash,
    status: params.status,
    verified: params.verified,
    writeMode: params.writeMode,
    dataByteLength: params.dataByteLength,
    ...(typeof params.documentByteLength === 'number' ? { documentByteLength: params.documentByteLength } : {}),
    ...(typeof params.capacityRatio === 'number' ? { capacityRatio: params.capacityRatio } : {}),
    snapshotEncoding: params.snapshotEncoding,
    updatedBy: params.updatedBy,
    createdAt: params.createdAt,
    ...(params.failedAt ? { failedAt: params.failedAt } : {}),
    ...(params.verifiedAt ? { verifiedAt: params.verifiedAt } : {}),
    ...(typeof params.readbackHash === 'string' ? { readbackHash: params.readbackHash } : {}),
    ...(params.errorMessage ? { errorMessage: params.errorMessage } : {}),
    // A1: 冪等リプレイ時にクライアントへ現在の版数を返すため保持する。
    ...(typeof params.snapshotVersion === 'number' ? { snapshotVersion: params.snapshotVersion } : {}),
  }
}

// 旧形式(1 文書: data 平文 / gzip-base64 の compressedData)だけを解く。★読み手はこれを直接呼ばず readClassroomSnapshotPayload を使う
// (分割形式の目次をこの関数に渡すと null=「空の教室」になり、欠けた教室を表示・保存してしまう・INV-14)。配線テスト snapshotPartsRead.wiring.test.ts。
function readLegacyStoredSnapshotPayload(snapshot: FirebaseClassroomSnapshotDoc | null | undefined) {
  if (!snapshot) return null

  if (snapshot.data && typeof snapshot.data === 'object') {
    return deserializeSnapshotPayload(snapshot.data)
  }

  if (snapshot.dataEncoding === FIREBASE_COMPRESSED_SNAPSHOT_ENCODING && typeof snapshot.compressedData === 'string' && snapshot.compressedData) {
    const json = gunzipSync(Buffer.from(snapshot.compressedData, 'base64')).toString('utf8')
    return deserializeSnapshotPayload(JSON.parse(json) as FirebaseAppSnapshotPayload)
  }

  return null
}

/**
 * 教室スナップショット文書を教室データへ展開する**唯一の読み手**(docs/spec-save-restore.md §9-5-4)。
 * - 旧形式(1 文書)は従来どおり同期的に解く。分割形式の目次(storageFormat='weekly-parts')は部品 snapshotParts/{docId} を
 *   firestore.getAll で取り、解凍・ハッシュ照合して組み立てる(共有純関数 generated/classroomSnapshotParts.ts)。
 * - 文書が無い(null)ときだけ null(新しい教室)。★目次があるのに組み立てられないときは例外(SnapshotPartsAssemblyError)で、
 *   空の教室データも一部だけの教室データも返さない(INV-14)。呼び出し側は空データで計算・書き込みをしない。
 * - トランザクションの中では目次だけ transaction.get し、部品は不変なのでトランザクション外(この関数)で読んでよい。
 */
async function readClassroomSnapshotPayload(
  snapshotRef: FirebaseFirestore.DocumentReference,
  snapshot: FirebaseClassroomSnapshotDoc | null | undefined,
): Promise<Record<string, unknown> | null> {
  if (!snapshot) return null
  if (!isSnapshotPartsManifest(snapshot)) return readLegacyStoredSnapshotPayload(snapshot)
  const partsCollection = snapshotRef.collection(SNAPSHOT_PARTS_SUBCOLLECTION)
  return assembleSnapshotPartsManifest(snapshot, {
    fetchPartDocs: async (docIds) => {
      const docs = await firestore.getAll(...docIds.map((docId) => partsCollection.doc(docId)))
      return docs.map((doc) => (doc.exists ? doc.data() ?? null : null))
    },
    refetchManifest: async () => {
      const latest = await snapshotRef.get()
      return latest.exists ? latest.data() ?? null : null
    },
  })
}

type SnapshotAssemblyReader = 'latest-rollback' | 'save-history' | 'auto-backup' | 'incident-backup' | 'student-count-ledger' | 'lecture-submission-merge'

/** 組み立て失敗(INV-14)をログと開発者メールで知らせる。メールの失敗は握る(呼び出し側の失敗処理を変えない)。 */
async function notifySnapshotAssemblyFailure(params: { workspaceKey: string; classroomId: string; reader: SnapshotAssemblyReader; error: unknown }) {
  const detail = `${params.reader}: ${describeSnapshotAssemblyFailure(params.error)}`
  logger.error(`[SnapshotAssembly] 教室データを組み立てられません workspace=${params.workspaceKey} classroom=${params.classroomId} ${detail}`)
  await notifySaveFailureByMail({
    kind: 'snapshot-assembly-failed',
    workspaceKey: params.workspaceKey,
    classroomId: params.classroomId,
    saveId: '',
    savedAt: new Date().toISOString(),
    updatedBy: 'system',
    client: { appVersion: '', userAgent: '' },
    detail,
  })
}

/** 分割形式の目次から教室データ全体を組み立て、旧来の単一文書の形(createStoredSnapshotDoc)にする(版履歴・直前ロールバック用・K-7)。 */
async function buildAssembledStoredSnapshotDoc(params: {
  workspaceKey: string
  classroomId: string
  snapshotRef: FirebaseFirestore.DocumentReference
  manifest: FirebaseClassroomSnapshotDoc
  reader: SnapshotAssemblyReader
}): Promise<FirebaseClassroomSnapshotDoc> {
  let payload: Record<string, unknown> | null
  try {
    payload = await readClassroomSnapshotPayload(params.snapshotRef, params.manifest)
  } catch (error) {
    await notifySnapshotAssemblyFailure({ workspaceKey: params.workspaceKey, classroomId: params.classroomId, reader: params.reader, error })
    throw error
  }
  if (!payload) throw new SnapshotPartsAssemblyError('invalid-manifest', [], ['目次から教室データが得られない'])
  const savedAt = params.manifest.savedAt ?? new Date().toISOString()
  return createStoredSnapshotDoc({
    payload,
    savedAt,
    updatedBy: params.manifest.updatedBy ?? 'system',
    updatedAt: params.manifest.updatedAt ?? savedAt,
    schemaVersion: params.manifest.schemaVersion ?? 1,
    version: params.manifest.version,
  })
}

function createEmptyAppSnapshotPayload() {
  return {
    screen: 'board',
    classroomSettings: {
      closedWeekdays: [0],
      holidayDates: [],
      forceOpenDates: [],
      deskCount: 14,
      initialSetupCompletedAt: '',
      initialSetupMakeupStocks: [],
      initialSetupLectureStocks: [],
    },
    managers: [],
    teachers: [],
    students: [],
    regularLessons: [],
    groupLessons: [],
    specialSessions: [],
    autoAssignRules: [],
    pairConstraints: [],
    boardState: null,
  } satisfies Record<string, unknown>
}

function toWorkspaceUser(userId: string, data: FirebaseWorkspaceMemberDoc): WorkspaceUser {
  const email = typeof data.email === 'string' ? data.email.trim() : ''
  const displayName = typeof data.displayName === 'string' ? data.displayName.trim() : ''
  const role = data.role === 'developer' ? 'developer' : 'manager'
  const assignedClassroomId = typeof data.assignedClassroomId === 'string'
    ? data.assignedClassroomId.trim() || null
    : null

  return {
    id: userId,
    name: displayName || email || userId,
    email,
    role,
    assignedClassroomId,
  }
}

function toWorkspaceClassroom(classroomId: string, data: FirebaseClassroomDoc, snapshotData: Record<string, unknown> | null): WorkspaceClassroom {
  return {
    id: classroomId,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : '名称未設定の教室',
    contractStatus: data.contractStatus === 'suspended' ? 'suspended' : 'active',
    contractStartDate: typeof data.contractStartDate === 'string' ? data.contractStartDate : '',
    contractEndDate: typeof data.contractEndDate === 'string' ? data.contractEndDate : '',
    managerUserId: typeof data.managerUserId === 'string' ? data.managerUserId : '',
    isTemporarilySuspended: Boolean(data.isTemporarilySuspended),
    temporarySuspensionReason: typeof data.temporarySuspensionReason === 'string' ? data.temporarySuspensionReason : '',
    data: snapshotData ?? createEmptyAppSnapshotPayload(),
  }
}

function getLatestSavedAt(classrooms: FirebaseClassroomDoc[], snapshots: FirebaseClassroomSnapshotDoc[], fallbackSavedAt: string) {
  const candidates = [
    ...classrooms.map((row) => (typeof row.updatedAt === 'string' ? row.updatedAt : '')),
    ...snapshots.map((row) => (typeof row.savedAt === 'string' ? row.savedAt : '')),
  ].filter(Boolean)

  return candidates.sort((left, right) => right.localeCompare(left))[0] ?? fallbackSavedAt
}

/**
 * ワークスペース全体のバックアップ用スナップショット(教室データ全体の JSON・K-8)。
 * 分割形式の教室は部品から組み立てる。組み立てられない教室(INV-14):
 *  - onAssemblyFailure='exclude'(15 分毎の自動バックアップ): その教室を**空で書かず**に除き、missingClassroomIds に残して開発者へ知らせる(§9-5-3・AC-21)。
 *  - onAssemblyFailure='throw'(復元前の安全スナップショット・開発者の書き出し): 例外(欠けた一式を「安全な控え」にしない)。
 */
/** バックアップの元になる会社(workspace)の読み取り結果(members・classrooms・classroomSnapshots の全件)。教室の並びは classrooms の文書 ID 順。 */
type WorkspaceBackupSourceClassroom = {
  id: string
  classroomDoc: FirebaseClassroomDoc
  snapshotDoc: FirebaseClassroomSnapshotDoc | undefined
  snapshotRef: FirebaseFirestore.DocumentReference
}

type WorkspaceBackupSources = {
  users: WorkspaceUser[]
  classrooms: WorkspaceBackupSourceClassroom[]
  latestSourceSavedAt: string
}

/** 旧形式(全体 1 本)・教室別形式・復元前の控えが共通で使う読み取り(教室データの組み立てはここでは行わない)。 */
async function loadWorkspaceBackupSources(workspaceKey: string, savedAt: string): Promise<WorkspaceBackupSources> {
  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const [memberSnapshots, classroomSnapshots, snapshotSnapshots] = await Promise.all([
    workspaceRef.collection('members').get(),
    workspaceRef.collection('classrooms').get(),
    workspaceRef.collection('classroomSnapshots').get(),
  ])

  const users = memberSnapshots.docs.map((entry) => toWorkspaceUser(entry.id, entry.data() as FirebaseWorkspaceMemberDoc))
  const snapshotByClassroomId = new Map(
    snapshotSnapshots.docs.map((entry) => [entry.id, entry.data() as FirebaseClassroomSnapshotDoc]),
  )
  const classrooms = classroomSnapshots.docs.map((entry) => ({
    id: entry.id,
    classroomDoc: entry.data() as FirebaseClassroomDoc,
    snapshotDoc: snapshotByClassroomId.get(entry.id),
    snapshotRef: workspaceRef.collection('classroomSnapshots').doc(entry.id),
  }))
  const latestSourceSavedAt = getLatestSavedAt(
    classrooms.map((entry) => entry.classroomDoc),
    snapshotSnapshots.docs.map((entry) => entry.data() as FirebaseClassroomSnapshotDoc),
    savedAt,
  )
  return { users, classrooms, latestSourceSavedAt }
}

/** 教室 1 つの元データの保存時刻(目次の sourceSavedAt・教室ファイルの backupFile.sourceSavedAt)。読めなければ ''。 */
function resolveClassroomSourceSavedAt(classroom: WorkspaceBackupSourceClassroom): string {
  if (typeof classroom.snapshotDoc?.savedAt === 'string') return classroom.snapshotDoc.savedAt
  if (typeof classroom.classroomDoc.updatedAt === 'string') return classroom.classroomDoc.updatedAt
  return ''
}

/**
 * 教室ごとに順番に書くループ(workspaceBackupWriter.ts)へ差し込む I/O(§10-4)。
 *  - 組み立ては唯一の読み手 readClassroomSnapshotPayload(INV-14: 組み立てられなければ例外・空にしない)。
 *  - Storage へは gzip(教室ファイル)と平文(目次)。mirror があれば Drive へ教室ごとの .json.gz と目次の .json.gz(appProperties に教室 ID と layout)。
 */
function buildPerClassroomBackupIo(params: {
  workspaceKey: string
  reader: SnapshotAssemblyReader
  mirror: { backupKind: WorkspaceAutoBackupKind; backupDateKey: string; savedAt: string; sourceSavedAt: string; onIndexMirrored?: (file: { fileId: string; fileName: string }) => void } | null
}): PerClassroomBackupWriteIo<WorkspaceBackupSourceClassroom> {
  const bucket = storage.bucket(STORAGE_BUCKET)
  const { workspaceKey, mirror } = params
  const driveProperties = mirror
    ? { workspaceKey, backupDateKey: mirror.backupDateKey, backupKind: mirror.backupKind, layout: WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM, savedAt: mirror.savedAt }
    : null
  return {
    assembleClassroom: async (classroom) => {
      const payload = await readClassroomSnapshotPayload(classroom.snapshotRef, classroom.snapshotDoc)
      return { entry: toWorkspaceClassroom(classroom.id, classroom.classroomDoc, payload ?? null), sourceSavedAt: resolveClassroomSourceSavedAt(classroom) }
    },
    hash: (json) => createHash('sha256').update(json, 'utf8').digest('hex'),
    compress: (json) => compressBackupJson(json),
    writeClassroomFile: async ({ path, body }) => {
      await bucket.file(path).save(body, {
        resumable: false,
        contentType: 'application/gzip',
        metadata: { cacheControl: 'private, max-age=0, no-transform' },
      })
    },
    mirrorClassroomFile: driveProperties && mirror
      ? async ({ classroomId, body, sourceSavedAt }) => {
          await upsertGoogleDriveGzipFile({
            fileName: buildGoogleDriveClassroomBackupFileName(workspaceKey, mirror.backupKind, mirror.backupDateKey, classroomId),
            body,
            appProperties: { ...driveProperties, classroomId, sourceSavedAt },
          })
        }
      : undefined,
    writeIndex: async ({ path, json }) => {
      await bucket.file(path).save(json, {
        resumable: false,
        contentType: 'application/json; charset=utf-8',
        metadata: { cacheControl: 'private, max-age=0, no-transform' },
      })
    },
    mirrorIndex: driveProperties && mirror
      ? async ({ json }) => {
          const file = await upsertGoogleDriveGzipFile({
            fileName: buildGoogleDriveIndexBackupFileName(workspaceKey, mirror.backupKind, mirror.backupDateKey),
            body: compressBackupJson(json),
            appProperties: { ...driveProperties, sourceSavedAt: mirror.sourceSavedAt },
          })
          mirror.onIndexMirrored?.(file)
        }
      : undefined,
    onAssemblyFailure: async ({ classroomId, error }) => {
      await notifySnapshotAssemblyFailure({ workspaceKey, classroomId, reader: params.reader, error })
    },
    onWriteFailure: async ({ classroomId, attempt, error }) => {
      logger.warn(`[AutoBackup] 教室ファイルの書き込みに失敗(${attempt} 回目) workspace=${workspaceKey} classroom=${classroomId}: ${error instanceof Error ? error.message : String(error)}`)
    },
  }
}

async function buildWorkspaceServerBackupSnapshot(workspaceKey: string, savedAt: string, options: { onAssemblyFailure: 'exclude' | 'throw'; reader: SnapshotAssemblyReader }) {
  const sources = await loadWorkspaceBackupSources(workspaceKey, savedAt)

  const missingClassroomIds: string[] = []
  const classrooms: WorkspaceClassroom[] = []
  // 教室ごとに逐次組み立てる(分割形式は 1 教室 約 50 文書・非圧縮 8MB。全教室を並列に解凍すると 512MiB で逼迫する・regression-reviewer L-6)。
  for (const entry of sources.classrooms) {
    try {
      const payload = await readClassroomSnapshotPayload(entry.snapshotRef, entry.snapshotDoc)
      classrooms.push(toWorkspaceClassroom(entry.id, entry.classroomDoc, payload ?? null))
    } catch (error) {
      await notifySnapshotAssemblyFailure({ workspaceKey, classroomId: entry.id, reader: options.reader, error })
      if (options.onAssemblyFailure === 'throw') throw error
      missingClassroomIds.push(entry.id)
    }
  }

  return {
    latestSourceSavedAt: sources.latestSourceSavedAt,
    missingClassroomIds,
    // 全体 JSON の形は共有純関数 buildWorkspaceBackupSnapshot(教室ファイル・目次からの組み立て直しと同じ 1 か所・AC-B1)。
    // actingClassroomId は先頭の教室、missingClassroomIds は 1 件以上のときだけ付く(INV-14)。JSON 読込側
    // (src/utils/workspaceBackupImport.ts)が「開いている教室が無い」を別教室で埋めないために missingClassroomIds を読む。
    snapshot: buildWorkspaceBackupSnapshot({ savedAt, users: sources.users, classrooms, missingClassroomIds }) satisfies WorkspaceSnapshot,
  }
}

async function pruneWorkspaceServerAutoBackups(workspaceKey: string, referenceDate: Date) {
  const nowMs = referenceDate.getTime()
  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const bucket = storage.bucket(STORAGE_BUCKET)
  const summarySnapshots = await workspaceRef.collection('workspaceAutoBackupSummaries').get()
  const batch = firestore.batch()
  let deleteCount = 0

  await Promise.all(summarySnapshots.docs.map(async (summaryDoc) => {
    const summary = summaryDoc.data() as WorkspaceAutoBackupSummaryDoc
    const savedAtMs = Date.parse(summary.savedAt || '') || 0
    const shouldKeep = shouldKeepWorkspaceAutoBackup({ savedAtMs, nowMs })
    if (shouldKeep) return

    // 消す順番はファイル → 要約(要約を先に消すとファイルが取り残される・AC-B12)。
    // 同じ時点キーに旧形式の 1 本と教室別形式のフォルダが混ざりうる(切り替えの前後に同じ 15 分枠で手動実行した・設定を戻した・regression-reviewer 中-2)ので、
    // 要約の layout に関係なく、旧形式の 1 本(storagePath と旧形式の既定パス)と時点フォルダ `15min/{key}/` の両方を消す(無ければ何も起きない)。
    const legacyPaths = new Set<string>()
    if (typeof summary.storagePath === 'string' && summary.storagePath.trim() && !summary.storagePath.endsWith(`/${WORKSPACE_BACKUP_INDEX_FILE_NAME}`)) legacyPaths.add(summary.storagePath)
    if (isSafeWorkspaceBackupPathSegment(summaryDoc.id)) legacyPaths.add(buildWorkspaceAutoBackupStoragePath(workspaceKey, summaryDoc.id, 'quarterHourly'))
    for (const legacyPath of legacyPaths) {
      await bucket.file(legacyPath).delete().catch(() => undefined)
    }
    if (isSafeWorkspaceBackupPathSegment(summaryDoc.id)) {
      const timePointPrefix = buildWorkspaceBackupTimePointPrefix(workspaceKey, summaryDoc.id)
      await bucket.deleteFiles({ prefix: timePointPrefix }).catch((error) => {
        logger.warn(`[AutoBackup] Failed to delete stale per-classroom backup folder: ${timePointPrefix}: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
    batch.delete(summaryDoc.ref)
    deleteCount += 1
  }))

  if (deleteCount === 0) return
  await batch.commit()
}

function validateEmailAddress(value: string, fieldName: string) {
  const normalized = value.toLowerCase()
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailPattern.test(normalized)) {
    throw new HttpsError('invalid-argument', `${fieldName} の形式が不正です。`)
  }
  return normalized
}

function validateContractStatus(value: string) {
  if (value !== 'active' && value !== 'suspended') {
    throw new HttpsError('invalid-argument', 'contractStatus の値が不正です。')
  }

  return value satisfies ClassroomContractStatus
}

async function requireDeveloperMember(authUid: string | undefined, workspaceKey: string) {
  if (!authUid) {
    throw new HttpsError('unauthenticated', 'ログインしてください。')
  }

  const memberRef = firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(authUid)
  const memberSnapshot = await memberRef.get()
  if (!memberSnapshot.exists) {
    throw new HttpsError('permission-denied', 'この教室を利用する権限がありません。')
  }

  const member = memberSnapshot.data() as { role?: string } | undefined
  if (member?.role !== 'developer') {
    throw new HttpsError('permission-denied', '開発者権限が必要です。')
  }

  return memberRef
}

async function requireClassroomAccessMember(authUid: string | undefined, workspaceKey: string, classroomId: string) {
  if (!authUid) {
    throw new HttpsError('unauthenticated', 'ログインしてください。')
  }

  const memberRef = firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(authUid)
  const memberSnapshot = await memberRef.get()
  if (!memberSnapshot.exists) {
    throw new HttpsError('permission-denied', 'この教室を利用する権限がありません。')
  }

  const member = memberSnapshot.data() as { role?: string; assignedClassroomId?: string | null } | undefined
  // ⚠️ テナント(会社=workspace)越境ガード(2026-09-16・Phase 0 / T0-3): developer は以前 classroomId を
  // まったく検証していなかったため、別会社の教室 ID・存在しない ID でも通過していた。developer 経路だけ
  // 教室ドキュメントの存在を確認する(manager 経路は assignedClassroomId で既に会社内に束縛されており、
  // 読み取りを増やすと全教室の保存コストが上がるので無改変)。判定規則は classroomAccess.ts(純関数)。
  const classroomExists = requiresClassroomExistenceCheck(member)
    ? (await firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').doc(classroomId).get()).exists
    : undefined
  const decision = resolveClassroomAccessDecision(member, classroomId, classroomExists)
  if (!decision.allowed) {
    if (decision.reason === 'classroom-not-found') {
      throw new HttpsError('not-found', 'この教室が見つかりません。')
    }
    throw new HttpsError('permission-denied', 'この教室を保存する権限がありません。')
  }

  return memberRef
}

function buildTemporaryPassword() {
  return `Temp-${randomBytes(9).toString('base64url')}`
}

async function countClassrooms(workspaceKey: string) {
  const classroomsSnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').count().get()
  return classroomsSnapshot.data().count
}

function isFirebaseAuthError(error: unknown, code: string) {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === code)
}

async function deleteOrphanedWorkspaceAuthUserByEmail(workspaceKey: string, email: string) {
  let existingUser: Awaited<ReturnType<typeof auth.getUserByEmail>>

  try {
    existingUser = await auth.getUserByEmail(email)
  } catch (error) {
    if (isFirebaseAuthError(error, 'auth/user-not-found')) {
      return { deleted: false, uid: '' }
    }
    throw error
  }

  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const [memberSnapshot, classroomSnapshot] = await Promise.all([
    workspaceRef.collection('members').doc(existingUser.uid).get(),
    workspaceRef.collection('classrooms').where('managerUserId', '==', existingUser.uid).limit(1).get(),
  ])

  if (memberSnapshot.exists || !classroomSnapshot.empty) {
    return { deleted: false, uid: existingUser.uid }
  }

  await auth.deleteUser(existingUser.uid)
  logger.info(`Deleted orphaned Auth user before classroom provision: workspace=${workspaceKey}, uid=${existingUser.uid}`)
  return { deleted: true, uid: existingUser.uid }
}

async function createWorkspaceManagerAuthUser(params: {
  workspaceKey: string
  managerEmail: string
  managerName: string
  temporaryPassword: string
}) {
  try {
    return await auth.createUser({
      email: params.managerEmail,
      displayName: params.managerName,
      password: params.temporaryPassword,
    })
  } catch (error) {
    if (!isFirebaseAuthError(error, 'auth/email-already-exists')) {
      throw error
    }

    const cleanup = await deleteOrphanedWorkspaceAuthUserByEmail(params.workspaceKey, params.managerEmail)
    if (!cleanup.deleted) {
      throw error
    }

    return await auth.createUser({
      email: params.managerEmail,
      displayName: params.managerName,
      password: params.temporaryPassword,
    })
  }
}

export const provisionWorkspaceClassroom = onCall({ invoker: 'public' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomName = readString(rawData.classroomName, 'classroomName')
  const managerName = readString(rawData.managerName, 'managerName')
  const managerEmail = validateEmailAddress(readString(rawData.managerEmail, 'managerEmail'), 'managerEmail')
  const contractStartDate = readString(rawData.contractStartDate, 'contractStartDate')
  const contractEndDate = readOptionalString(rawData.contractEndDate, 'contractEndDate')
  const managerPassword = readOptionalString(rawData.managerPassword, 'managerPassword')
  const initialPayload = readPayloadObject(rawData.initialPayload, 'initialPayload')
  const sanitizedInitialPayload = sanitizeForFirestore(initialPayload)

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const classroomRef = workspaceRef.collection('classrooms').doc()
  const snapshotRef = workspaceRef.collection('classroomSnapshots').doc(classroomRef.id)
  const temporaryPassword = managerPassword || buildTemporaryPassword()
  const now = new Date().toISOString()

  let managerUserId = ''

  try {
    const managerUser = await createWorkspaceManagerAuthUser({
      workspaceKey,
      managerEmail,
      managerName,
      temporaryPassword,
    })
    managerUserId = managerUser.uid

    const batch = firestore.batch()
    batch.set(workspaceRef, {
      name: workspaceKey,
      schemaVersion: 1,
      updatedAt: Timestamp.now(),
    }, { merge: true })
    batch.set(workspaceRef.collection('members').doc(managerUser.uid), {
      displayName: managerName,
      email: managerEmail,
      role: 'manager',
      assignedClassroomId: classroomRef.id,
      updatedAt: now,
    })
    batch.set(classroomRef, {
      name: classroomName,
      contractStatus: 'active',
      contractStartDate,
      contractEndDate,
      managerUserId: managerUser.uid,
      isTemporarilySuspended: false,
      temporarySuspensionReason: '',
      updatedAt: now,
    })
    batch.set(snapshotRef, createStoredSnapshotDoc({
      payload: sanitizedInitialPayload,
      savedAt: now,
      updatedBy: request.auth?.uid ?? '',
      updatedAt: now,
      schemaVersion: 1,
    }))
    await batch.commit()

    return {
      classroomId: classroomRef.id,
      managerUserId: managerUser.uid,
      temporaryPassword,
    }
  } catch (error) {
    if (managerUserId) {
      await auth.deleteUser(managerUserId).catch(() => undefined)
    }

    if (error instanceof HttpsError) {
      throw error
    }

    const message = error instanceof Error ? error.message : '教室の追加に失敗しました。'
    throw new HttpsError('internal', message)
  }
})

export const reassignWorkspaceClassroomManager = onCall({ invoker: 'public' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  const managerName = readString(rawData.managerName, 'managerName')
  const managerEmail = validateEmailAddress(readString(rawData.managerEmail, 'managerEmail'), 'managerEmail')
  const managerUserId = readString(rawData.managerUserId, 'managerUserId')

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const classroomRef = workspaceRef.collection('classrooms').doc(classroomId)
  const classroomSnapshot = await classroomRef.get()
  if (!classroomSnapshot.exists) {
    throw new HttpsError('not-found', '対象の教室が見つかりません。')
  }

  const currentManagerUserId = readString(classroomSnapshot.get('managerUserId') ?? '', 'managerUserId')
  if (currentManagerUserId === managerUserId) {
    return {
      classroomId,
      managerUserId,
    }
  }

  try {
    await auth.getUser(managerUserId)
  } catch (error) {
    if (isFirebaseAuthError(error, 'auth/user-not-found')) {
      throw new HttpsError('not-found', '差し替え先の Authentication ユーザーが見つかりません。')
    }
    const message = error instanceof Error ? error.message : '差し替え先の Authentication ユーザー確認に失敗しました。'
    throw new HttpsError('internal', message)
  }

  const currentMemberRef = workspaceRef.collection('members').doc(currentManagerUserId)
  const nextMemberRef = workspaceRef.collection('members').doc(managerUserId)
  const nextMemberSnapshot = await nextMemberRef.get()
  if (nextMemberSnapshot.exists) {
    const assignedClassroomId = readOptionalString(nextMemberSnapshot.get('assignedClassroomId'), 'assignedClassroomId')
    if (assignedClassroomId && assignedClassroomId !== classroomId) {
      throw new HttpsError('already-exists', 'この UID はすでに別の教室へ割り当てられています。別ユーザーかどうかを確認してください。')
    }
  }

  const now = new Date().toISOString()
  const batch = firestore.batch()
  batch.set(workspaceRef, {
    name: workspaceKey,
    schemaVersion: 1,
    updatedAt: Timestamp.now(),
  }, { merge: true })
  batch.set(nextMemberRef, {
    displayName: managerName,
    email: managerEmail,
    role: 'manager',
    assignedClassroomId: classroomId,
    updatedAt: now,
  }, { merge: true })
  batch.set(classroomRef, {
    managerUserId,
    updatedAt: now,
  }, { merge: true })
  batch.delete(currentMemberRef)
  await batch.commit()

  let cleanupWarning = ''
  await auth.deleteUser(currentManagerUserId).catch((error) => {
    if (isFirebaseAuthError(error, 'auth/user-not-found')) {
      return undefined
    }
    cleanupWarning = error instanceof Error
      ? `旧 Authentication ユーザー削除に失敗しました: ${error.message}`
      : '旧 Authentication ユーザー削除に失敗しました。'
    logger.warn(`Failed to delete previous manager auth user: workspace=${workspaceKey}, uid=${currentManagerUserId}, message=${cleanupWarning}`)
    return undefined
  })

  return {
    classroomId,
    managerUserId,
    deletedPreviousManagerUserId: currentManagerUserId,
    cleanupWarning: cleanupWarning || undefined,
  }
})

export const updateWorkspaceClassroom = onCall({ invoker: 'public' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  const classroomName = readString(rawData.classroomName, 'classroomName')
  const managerName = readString(rawData.managerName, 'managerName')
  const managerEmail = validateEmailAddress(readString(rawData.managerEmail, 'managerEmail'), 'managerEmail')
  const contractStatus = validateContractStatus(readString(rawData.contractStatus, 'contractStatus'))
  const contractStartDate = readString(rawData.contractStartDate, 'contractStartDate')
  const contractEndDate = readOptionalString(rawData.contractEndDate, 'contractEndDate')

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const classroomRef = firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').doc(classroomId)
  const classroomSnapshot = await classroomRef.get()
  if (!classroomSnapshot.exists) {
    throw new HttpsError('not-found', '対象の教室が見つかりません。')
  }

  const classroom = classroomSnapshot.data() as { managerUserId?: string } | undefined
  const managerUserId = readString(classroom?.managerUserId ?? '', 'managerUserId')
  const memberRef = firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(managerUserId)

  try {
    await auth.updateUser(managerUserId, {
      email: managerEmail,
      displayName: managerName,
    })

    const batch = firestore.batch()
    batch.set(memberRef, {
      displayName: managerName,
      email: managerEmail,
      role: 'manager',
      assignedClassroomId: classroomId,
      updatedAt: new Date().toISOString(),
    }, { merge: true })
    batch.set(classroomRef, {
      name: classroomName,
      contractStatus,
      contractStartDate,
      contractEndDate,
      isTemporarilySuspended: contractStatus === 'suspended' ? false : Boolean(classroomSnapshot.get('isTemporarilySuspended')),
      temporarySuspensionReason: contractStatus === 'suspended' ? '' : (classroomSnapshot.get('temporarySuspensionReason') ?? ''),
      updatedAt: new Date().toISOString(),
    }, { merge: true })
    await batch.commit()

    return { classroomId }
  } catch (error) {
    const message = error instanceof Error ? error.message : '教室情報の更新に失敗しました。'
    throw new HttpsError('internal', message)
  }
})

// 保存失敗・版数衝突の監視メール(2026-10-22 案 6・docs/runbooks/monitoring.md §3)。
// 利用者報告のメール即時通知と同じ SMTP 設定(REPORT_MAIL_*)で開発者へ送る。教室ごとに 1 時間に 1 通
// (workspaces/{ws}/saveFailureAlerts/{classroomId})。発生回数は送らなくても数える。
// ★ここで何が起きても保存の応答(利用者への文言)には影響させない: 例外は全部ここで握り、待ち時間も
//   SAVE_FAILURE_ALERT_TIMEOUT_MS(5 秒)で打ち切る(regression-reviewer M-1: SMTP が止まった晩に保存の失敗応答が
//   deadline-exceeded に化けて版数衝突の案内が出なくなる経路を塞ぐ)。
async function notifySaveFailureByMail(params: {
  kind: SaveFailureAlertKind
  workspaceKey: string
  classroomId: string
  saveId: string
  savedAt: string
  updatedBy: string
  client: { appVersion: string; userAgent: string }
  detail?: string
}) {
  try {
    const sent = await withTimeout(notifySaveFailureByMailUnbounded(params), SAVE_FAILURE_ALERT_TIMEOUT_MS, null)
    if (sent === null) logger.warn(`[SaveFailureAlert] Timed out after ${SAVE_FAILURE_ALERT_TIMEOUT_MS}ms kind=${params.kind} classroom=${params.classroomId}`)
    return sent === true
  } catch (error) {
    logger.error(`[SaveFailureAlert] Failed kind=${params.kind} classroom=${params.classroomId}: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

async function notifySaveFailureByMailUnbounded(params: {
  kind: SaveFailureAlertKind
  workspaceKey: string
  classroomId: string
  saveId: string
  savedAt: string
  updatedBy: string
  client: { appVersion: string; userAgent: string }
  detail?: string
}): Promise<boolean> {
  try {
    if (!isMailTransportConfigured(REPORT_MAIL_SMTP_URL, REPORT_MAIL_TO)) {
      logger.warn(`[SaveFailureAlert] Mail is not configured; skipped kind=${params.kind} classroom=${params.classroomId}`)
      return false
    }
    const workspaceRef = firestore.collection('workspaces').doc(params.workspaceKey)
    // 間引きの記録は教室ごと。上限が近い通知(capacity-warning)だけ別の文書・1 日 1 通(本物の失敗の通知を黙らせない)。
    const throttle = resolveSaveFailureAlertThrottle(params.kind, params.classroomId)
    const throttleRef = workspaceRef.collection(SAVE_FAILURE_ALERT_COLLECTION).doc(throttle.docId)
    const nowIso = new Date().toISOString()
    const throttleSnapshot = await throttleRef.get()
    const throttleData = (throttleSnapshot.data() ?? {}) as { lastSentAt?: string; occurrenceCount?: number }
    await throttleRef.set({
      classroomId: params.classroomId,
      lastOccurredAt: nowIso,
      lastKind: params.kind,
      occurrenceCount: FieldValue.increment(1),
    }, { merge: true })
    if (!shouldSendSaveFailureAlert({ lastSentAtIso: throttleData.lastSentAt, nowMs: Date.parse(nowIso), minIntervalMs: throttle.minIntervalMs })) {
      logger.info(`[SaveFailureAlert] Throttled kind=${params.kind} classroom=${params.classroomId} lastSentAt=${throttleData.lastSentAt ?? ''}`)
      return false
    }
    await throttleRef.set({ lastSentAt: nowIso }, { merge: true })
    let classroomName = ''
    try {
      const classroomSnapshot = await workspaceRef.collection('classrooms').doc(params.classroomId).get()
      classroomName = typeof classroomSnapshot.data()?.name === 'string' ? String(classroomSnapshot.data()?.name) : ''
    } catch (error) {
      logger.warn(`[SaveFailureAlert] Failed to read classroom name classroom=${params.classroomId}`, error)
    }
    const mail = buildSaveFailureAlertMail({
      kind: params.kind,
      workspaceKey: params.workspaceKey,
      classroomId: params.classroomId,
      classroomName,
      saveId: params.saveId,
      savedAt: params.savedAt,
      occurredAt: nowIso,
      updatedBy: params.updatedBy,
      appVersion: params.client.appVersion,
      userAgent: params.client.userAgent,
      detail: params.detail,
      occurrenceCount: (typeof throttleData.occurrenceCount === 'number' ? throttleData.occurrenceCount : 0) + 1,
      projectId: process.env.GCLOUD_PROJECT ?? 'komahyouapp-prod',
    })
    const transport = createTransport({ url: REPORT_MAIL_SMTP_URL, ...SAVE_FAILURE_ALERT_SMTP_TIMEOUTS })
    const fromAddress = REPORT_MAIL_FROM || decodeURIComponent(new URL(REPORT_MAIL_SMTP_URL).username)
    await transport.sendMail({
      from: `コマ表アプリ 監視 <${fromAddress}>`,
      to: REPORT_MAIL_TO,
      subject: mail.subject,
      text: mail.text,
    })
    logger.info(`[SaveFailureAlert] Sent kind=${params.kind} workspace=${params.workspaceKey} classroom=${params.classroomId} saveId=${params.saveId}`)
    return true
  } catch (error) {
    logger.error(`[SaveFailureAlert] Failed kind=${params.kind} classroom=${params.classroomId}: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}

/**
 * 保存の中身(段階 C・2026-12-04)。従来の形(payload = 教室データ全体)か、変わった部品だけの partsSave(受け付けで組み立て済みの書く材料)。
 * payloadHash は同じ saveId の照合と応答に使う鍵: 従来の形は教室データ全体のハッシュ(旧形式の書き手の記録・応答は段階 B と同じ値)、
 * partsSave は全体ハッシュ(compositeHash)。分割形式の書き手の記録の鍵は常に全体ハッシュ(§9-17 段階 C)。
 */
type IncomingSaveBody =
  | { kind: 'legacy'; sanitizedPayload: Record<string, unknown>; payloadHash: string }
  | { kind: 'parts-save'; toWrite: SnapshotPartsToWrite; requestBytes: number; payloadHash: string }

/**
 * 検証済みの保存の再送(冪等リプレイ)に、記録の結果を返す。ログ類は再送する: 初回で本体保存の後・ログ書き込みの前に落ちた場合を取りこぼさない
 * (ドキュメント id がイベント id なので、既に書けていれば同じ内容で上書きされるだけ)。extra は分割形式の書き手が足す項目(段階 C)。
 */
async function respondVerifiedSaveAttemptReplay(params: {
  snapshotRef: FirebaseFirestore.DocumentReference
  existingAttempt: { savedAt?: string; writeMode?: string; dataByteLength?: number; snapshotVersion?: number } | undefined
  classroomId: string
  saveId: string
  savedAt: string
  payloadHash: string
  updatedBy: string
  client: { appVersion: string; userAgent: string }
  operationEvents: NormalizedOperationEvent[]
  lessonLedger: NormalizedLessonLedger | null
  operationTrace: ReturnType<typeof normalizeSaveOperationTrace>
  extra?: Record<string, unknown>
}) {
  const { snapshotRef, existingAttempt, classroomId, saveId, savedAt, payloadHash, updatedBy } = params
  await persistOperationEvents({
    snapshotRef,
    events: params.operationEvents,
    classroomId,
    saveId,
    savedAt: existingAttempt?.savedAt || savedAt,
    updatedBy,
    client: params.client,
  })
  await persistLessonLedger({
    snapshotRef,
    ledger: params.lessonLedger,
    classroomId,
    saveId,
    savedAt: existingAttempt?.savedAt || savedAt,
    updatedBy,
  })
  await persistOperationTrace({
    snapshotRef,
    entries: params.operationTrace,
    classroomId,
    saveId,
    savedAt: existingAttempt?.savedAt || savedAt,
    snapshotVersion: typeof existingAttempt?.snapshotVersion === 'number' ? existingAttempt.snapshotVersion : undefined,
    updatedBy,
    client: params.client,
  })
  return {
    classroomId,
    savedAt: existingAttempt?.savedAt || savedAt,
    saveId,
    payloadHash,
    verified: true,
    idempotentReplay: true,
    writeMode: existingAttempt?.writeMode || 'cloud-function-verified-replay',
    dataByteLength: existingAttempt?.dataByteLength ?? 0,
    // A1: リプレイでもクライアントが版数を追従できるよう返す(無ければ undefined)。
    version: typeof existingAttempt?.snapshotVersion === 'number' ? existingAttempt.snapshotVersion : undefined,
    ...(params.extra ?? {}),
  }
}

/** 受け付けから今までのミリ秒(saveAttempts.serverMs・オーナー指示 2026-12-04 の確認用の記録)。 */
function resolveServerMs(receivedAtMs: number) {
  return Math.max(0, Math.round(Date.now() - receivedAtMs))
}

async function saveClassroomSnapshotFromCallable(request: CallableRequest, options?: { developmentOnly?: boolean }) {
  // 受け付けから応答直前までの時間(saveAttempts.serverMs・段階 C の確認用の記録)。
  const receivedAtMs = Date.now()
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  const savedAt = readString(rawData.savedAt, 'savedAt')
  const saveId = readString(rawData.saveId, 'saveId')
  // 段階 C(§9-4-1): 変わった部品だけ送る partsSave があれば payload(教室データ全体)を求めない(中身の検査は権限の確認の後)。
  // 無ければ従来どおり payload が必須(古い Functions と同じ「payload の形式が不正です。」)。
  const partsSaveRaw = rawData.partsSave
  const isPartsSaveRequest = typeof partsSaveRaw !== 'undefined' && partsSaveRaw !== null
  const legacySanitizedPayload = isPartsSaveRequest ? null : sanitizeForFirestore(readPayloadObject(rawData.payload, 'payload'))
  // 端末の診断(partsSave.diag・任意)。数値だけを丸めて記録に使う。保存の可否・全体ハッシュ・照合には入れない。
  const incomingClientDiag = isPartsSaveRequest && isPlainObject(partsSaveRaw) ? normalizePartsSaveClientDiag(partsSaveRaw.diag) : null
  // A1: クライアントが「読み込んだ時点の版数」。旧クライアントは送らない(undefined)。
  const incomingBaseVersion = typeof rawData.baseVersion === 'number' ? rawData.baseVersion : undefined
  // 操作ログ(相乗り・任意)。旧クライアントは送らない。壊れた要素はここで落とし、保存本体は巻き添えにしない。
  const incomingOperationEvents = normalizeOperationEvents(rawData.operationEvents, { fallbackIso: savedAt })
  // 保存した端末のアプリ版数と UA(2026-09-04)。「古いキャッシュの版で操作していた」を切り分けるための監査項目。
  const incomingClient = normalizeClientInfo(rawData.client)
  // 操作痕跡(相乗り・任意・2026-10-22 案 2)。前回保存以降の盤面の全確定・undo/redo など。旧クライアントは送らない。
  const incomingOperationTrace = normalizeSaveOperationTrace(rawData.operationTrace, { fallbackIso: savedAt })
  // 生徒授業台帳(相乗り・任意)。旧クライアントは送らない。壊れていれば null(保存本体は通す)。
  const incomingLessonLedger = normalizeLessonLedger(rawData.lessonLedger, { fallbackIso: savedAt })

  // 開発用教室限定の保存実験。教室IDの直書き定数はやめ、会社(workspaceKey)ごとの登録台帳から解決する
  // (docs/spec-multi-tenant.md。他社の workspace では「登録されていません」で必ず止まる)。
  if (options?.developmentOnly) {
    const developmentClassroomId = resolveDevelopmentClassroomId(workspaceKey)
    if (!developmentClassroomId) {
      throw new HttpsError('failed-precondition', 'このワークスペースには開発用教室が登録されていません。')
    }
    if (classroomId !== developmentClassroomId) {
      throw new HttpsError('failed-precondition', 'この保存実験は開発用教室だけで利用できます。')
    }
  }

  const memberRef = await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const classroomRef = workspaceRef.collection('classrooms').doc(classroomId)
  const snapshotRef = workspaceRef.collection('classroomSnapshots').doc(classroomId)
  const saveAttemptRef = snapshotRef.collection('saveAttempts').doc(saveId)

  // 段階 C(§9-4-4 2〜3): 送られた部品を解凍・解析・sanitize・ハッシュ計算(権限の確認の後・記録の照合の前)。gunzip には出力の上限つきの関数を渡す。
  // 部品の不正(形・解凍・週キー)と、unchanged があるのに baseVersion が無い保存は invalid-argument＋開発者へ parts-invalid(記録は書かない)。
  let incoming: IncomingSaveBody
  if (legacySanitizedPayload) {
    incoming = { kind: 'legacy', sanitizedPayload: legacySanitizedPayload, payloadHash: hashSnapshotPayload(legacySanitizedPayload) }
  } else {
    const decoded = buildSnapshotPartsFromPartsSave(partsSaveRaw, { gunzipBase64: gunzipBase64Utf8 })
    const invalidReason = decoded.ok ? resolvePartsSaveBaseVersionError(decoded.value, incomingBaseVersion) : decoded.reason
    if (!decoded.ok || invalidReason) {
      logger.warn(`[saveClassroomSnapshot] parts-invalid classroom=${classroomId} saveId=${saveId}: ${invalidReason}`)
      await notifySaveFailureByMail({
        kind: 'parts-invalid',
        workspaceKey,
        classroomId,
        saveId,
        savedAt,
        updatedBy: memberRef.id,
        client: incomingClient,
        detail: `parts-invalid: ${invalidReason}`,
      })
      throw new HttpsError('invalid-argument', PARTS_INVALID_ERROR_MESSAGE, { reason: 'parts-invalid', detail: invalidReason })
    }
    incoming = { kind: 'parts-save', toWrite: decoded.value, requestBytes: decoded.sentDataBytes, payloadHash: decoded.value.compositeHash }
  }
  const payloadHash = incoming.payloadHash

  const existingAttemptSnapshot = await saveAttemptRef.get()
  const existingAttemptData = existingAttemptSnapshot.exists ? (existingAttemptSnapshot.data() as Record<string, unknown> | undefined) ?? null : null
  // 段階 C(§9-17): 分割形式で書く保存の照合の鍵は全体ハッシュ。partsSave と、分割形式の書き手の記録(hashScheme)は、部品のハッシュ計算の
  // あとに saveClassroomSnapshotAsParts で照合する(ここで教室データ全体のハッシュで比べると、全体ハッシュを鍵にした記録の再送を already-exists にする)。
  // 旧形式の書き手の記録は従来どおりここで照合する。
  const deferAttemptCheck = incoming.kind === 'parts-save' || isPartsKeyedSaveAttempt(existingAttemptData)
  if (existingAttemptSnapshot.exists && !deferAttemptCheck) {
    const existingAttempt = existingAttemptSnapshot.data() as { payloadHash?: string; verified?: boolean; savedAt?: string; writeMode?: string; dataByteLength?: number; snapshotVersion?: number } | undefined
    if (existingAttempt?.payloadHash !== payloadHash) {
      throw new HttpsError('already-exists', '同じ saveId で異なる保存内容が送信されました。')
    }
    if (existingAttempt.verified) {
      // リプレイでも操作ログは書く(respondVerifiedSaveAttemptReplay)。
      return respondVerifiedSaveAttemptReplay({
        snapshotRef, existingAttempt, classroomId, saveId, savedAt, payloadHash, updatedBy: memberRef.id, client: incomingClient,
        operationEvents: incomingOperationEvents, lessonLedger: incomingLessonLedger, operationTrace: incomingOperationTrace,
      })
    }
  }
  // exists だが未verified = 同一saveIdの再試行(冪等リプレイ)。版数照合をスキップする。
  const isReplay = existingAttemptSnapshot.exists

  const classroomSnapshot = await classroomRef.get()
  if (!classroomSnapshot.exists) {
    throw new HttpsError('not-found', '対象の教室が見つかりません。')
  }
  const previousSnapshot = await snapshotRef.get()
  const previousSnapshotData = previousSnapshot.exists ? previousSnapshot.data() as FirebaseClassroomSnapshotDoc : null
  // 段階 B(docs/spec-save-restore.md §9-7-1・2026-10-28): 書く形式は resolveSnapshotWriteFormat が 1 か所で決める。
  // 分割形式の教室は**一方通行**(フラグ OFF でも旧形式へ戻さない)。旧形式の教室はフラグ ON なら この保存で分割形式へ移る。
  const writeFormat = resolveSnapshotWriteFormat({
    previousIsPartsManifest: isSnapshotPartsManifest(previousSnapshotData),
    flagEnabled: isWeeklySplitSnapshotStorageEnabledForClassroom({ workspaceKey, classroomId, projectId: SNAPSHOT_STORAGE_PROJECT_ID }),
  })
  // 段階 C(§9-17・§9-4-7): partsSave は分割形式の目次がある教室へだけ。書く形式が旧形式(フラグ OFF)・前回の文書が目次でない(移行の保存・
  // 読み戻し失敗の巻き戻し後)ときは、記録を書く前に PARTS_FORMAT_UNSUPPORTED を返し、端末に従来の形(payload 全体)で送り直させる(開発者通知なし)。
  if (incoming.kind === 'parts-save' && (writeFormat !== 'weekly-parts' || !isSnapshotPartsManifest(previousSnapshotData))) {
    throw new HttpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' })
  }
  // 古い画面(段階 A より前の版・版を送らない)は分割形式を読めず空の教室に見えるので、分割形式で書く保存は拒否する(§9-7-3・AC-18)。
  if (writeFormat === 'weekly-parts' && !isClientNewEnoughForSnapshotParts(incomingClient.appVersion)) {
    const detail = `client-too-old: 端末の版=${incomingClient.appVersion || '(無し)'} / 必要=${SNAPSHOT_PARTS_MIN_CLIENT_APP_VERSION} 以上 / 教室の形式=${isSnapshotPartsManifest(previousSnapshotData) ? 'weekly-parts' : 'legacy(移行前)'}`
    logger.error(`[saveClassroomSnapshot] ${detail} classroom=${classroomId} saveId=${saveId}`)
    try {
      await saveAttemptRef.set(buildSaveAttemptPayload({
        classroomId, savedAt, saveId, payloadHash, status: 'write-failed', verified: false, writeMode: 'cloud-function-rejected',
        dataByteLength: incoming.kind === 'legacy' ? Buffer.byteLength(JSON.stringify(incoming.sanitizedPayload), 'utf8') : incoming.toWrite.sentRawBytes, snapshotEncoding: 'none', updatedBy: memberRef.id,
        createdAt: new Date().toISOString(), failedAt: new Date().toISOString(), errorMessage: detail,
        snapshotVersion: previousSnapshotData?.version, appVersion: incomingClient.appVersion, userAgent: incomingClient.userAgent,
      }), { merge: true })
    } catch (recordError) {
      logger.error(`[saveClassroomSnapshot] Failed to record rejected saveAttempt classroom=${classroomId} saveId=${saveId}: ${recordError instanceof Error ? recordError.message : String(recordError)}`)
    }
    await notifySaveFailureByMail({ kind: 'client-too-old', workspaceKey, classroomId, saveId, savedAt, updatedBy: memberRef.id, client: incomingClient, detail })
    throw new HttpsError('failed-precondition', buildClientTooOldMessage(), { reason: 'client-too-old' })
  }
  if (writeFormat === 'weekly-parts') {
    return saveClassroomSnapshotAsParts({
      workspaceKey, classroomId, savedAt, saveId, incoming, incomingBaseVersion, incomingClient,
      incomingOperationEvents, incomingLessonLedger, incomingOperationTrace, updatedBy: memberRef.id, snapshotRef, saveAttemptRef, previousSnapshotData,
      existingAttempt: existingAttemptData, receivedAtMs, incomingClientDiag,
    })
  }
  // 以下は旧形式(1 文書)の書き手(フラグ OFF の教室)。分割形式の書き手は saveClassroomSnapshotAsParts。
  // 旧形式の書き手へ来るのは従来の形だけ(partsSave は上で PARTS_FORMAT_UNSUPPORTED を返している・念のため同じ拒否)。
  if (incoming.kind !== 'legacy') {
    throw new HttpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' })
  }
  const sanitizedPayload = incoming.sanitizedPayload
  // 分割形式の書き手の記録が残る saveId(読み戻し失敗の巻き戻しで旧形式へ戻った教室の再送など)は、後回しにした照合をここで従来どおり
  // 教室データ全体のハッシュで行う(この版より前の分割形式の記録は教室データ全体のハッシュ)。
  if (deferAttemptCheck && existingAttemptData) {
    const replayDecision = resolveSaveAttemptReplay({ existing: existingAttemptData, acceptedHashes: [payloadHash] })
    if (replayDecision === 'mismatch') throw new HttpsError('already-exists', '同じ saveId で異なる保存内容が送信されました。')
    if (replayDecision === 'verified-replay') {
      return respondVerifiedSaveAttemptReplay({
        snapshotRef, existingAttempt: existingAttemptData as { savedAt?: string; writeMode?: string; dataByteLength?: number; snapshotVersion?: number }, classroomId, saveId, savedAt, payloadHash,
        updatedBy: memberRef.id, client: incomingClient, operationEvents: incomingOperationEvents, lessonLedger: incomingLessonLedger, operationTrace: incomingOperationTrace,
      })
    }
  }
  try {
    await assertNoSnapshotDataLoss({
      snapshotRef,
      previousSnapshot: previousSnapshotData,
      nextPayload: sanitizedPayload,
    })
  } catch (error) {
    // 破壊防止ガードが働いた(= 端末側の教室データが空だった疑い)ときだけ開発者へ知らせ、従来どおり拒否する(案 6)。
    // 前回文書の解凍失敗など別の例外は種類が違うので送らない(L-7)。どちらも元の例外をそのまま投げ直す。
    if (error instanceof HttpsError && error.code === 'failed-precondition') {
      await notifySaveFailureByMail({
        kind: 'data-loss-guard',
        workspaceKey,
        classroomId,
        saveId,
        savedAt,
        updatedBy: memberRef.id,
        client: incomingClient,
        detail: error.message,
      })
    }
    throw error
  }

  // A1: 楽観ロック。別端末が先に更新していれば(版数不一致)古いベースなので拒否する。
  const versionDecision = resolveOptimisticVersionDecision({
    incomingBaseVersion,
    previousVersion: previousSnapshotData?.version,
    isReplay,
  })
  if (!versionDecision.ok) {
    // 多端末の同時編集の疑い。開発者へ知らせてから従来どおり拒否する(案 6・利用者への文言は不変)。
    await notifySaveFailureByMail({
      kind: 'stale-version',
      workspaceKey,
      classroomId,
      saveId,
      savedAt,
      updatedBy: memberRef.id,
      client: incomingClient,
      detail: `サーバー版数=${versionDecision.previousVersion} / 送信版数=${versionDecision.incomingBaseVersion}`,
    })
    throw new HttpsError(
      'failed-precondition',
      `${STALE_SNAPSHOT_ERROR_MARKER}:別の端末でこの教室のデータが更新されています(サーバー版数=${versionDecision.previousVersion}/送信版数=${versionDecision.incomingBaseVersion})。最新を読み込むため、画面を再読み込みしてください。`,
    )
  }
  const nextVersion = versionDecision.nextVersion

  const snapshotDoc = createStoredSnapshotDoc({
    payload: sanitizedPayload,
    savedAt,
    updatedBy: memberRef.id,
    updatedAt: savedAt,
    schemaVersion: 1,
    version: nextVersion,
  })
  const writeMode = snapshotDoc.dataEncoding === FIREBASE_COMPRESSED_SNAPSHOT_ENCODING ? 'cloud-function-compressed' : 'cloud-function-inline'
  const dataByteLength = snapshotDoc.dataByteLength ?? Buffer.byteLength(JSON.stringify(snapshotDoc.data ?? {}), 'utf8')
  // 1 文書 1MiB 上限に対する見積もり(2026-10-27 日大前校の容量超過・snapshotCapacity.ts)。保存記録に残して推移を追えるようにする。
  const documentByteLength = estimateFirestoreDocumentBytes(snapshotRef.path, snapshotDoc as unknown as Record<string, unknown>)
  const capacityRatio = resolveSnapshotCapacityRatio(documentByteLength)
  const saveAttemptCreatedAt = new Date().toISOString()
  const saveAttemptBase = {
    classroomId,
    savedAt,
    saveId,
    payloadHash,
    writeMode,
    dataByteLength,
    snapshotEncoding: getStoredSnapshotEncoding(snapshotDoc),
    updatedBy: memberRef.id,
    createdAt: saveAttemptCreatedAt,
    snapshotVersion: nextVersion,
    appVersion: incomingClient.appVersion,
    userAgent: incomingClient.userAgent,
    documentByteLength,
    capacityRatio,
  }
  // 容量超過は理由つきで記録し、開発者へ知らせ、利用者には「通信の失敗」と区別できるエラーで返す(2026-10-27)。
  // 以前は Firestore の拒否(HttpsError でない例外)がそのまま投げられ、記録は started のまま・画面は INTERNAL・メール無しだった。
  // 失敗の記録の書き込み自体が落ちても、利用者へ返すエラー(容量超過のマーカーなど)を差し替えない(regression-reviewer L-2)。
  const recordSaveAttemptFailure = async (status: 'too-large' | 'write-failed', errorMessage: string) => {
    try {
      await saveAttemptRef.set(buildSaveAttemptPayload({
        ...saveAttemptBase,
        status,
        verified: false,
        failedAt: new Date().toISOString(),
        errorMessage,
      }), { merge: true })
    } catch (recordError) {
      logger.error(`[saveClassroomSnapshot] Failed to record saveAttempt status=${status} classroom=${classroomId} saveId=${saveId}: ${recordError instanceof Error ? recordError.message : String(recordError)}`)
    }
  }
  const rejectAsTooLarge = async (detail: string): Promise<never> => {
    await recordSaveAttemptFailure('too-large', detail)
    await notifySaveFailureByMail({
      kind: 'snapshot-too-large',
      workspaceKey,
      classroomId,
      saveId,
      savedAt,
      updatedBy: memberRef.id,
      client: incomingClient,
      detail,
    })
    throw new HttpsError(
      'resource-exhausted',
      `${SNAPSHOT_TOO_LARGE_ERROR_MARKER}:教室のデータが保存できる大きさの上限を超えたため、保存できませんでした。`,
      { reason: 'snapshot-too-large', documentByteLength, maxBytes: FIRESTORE_DOCUMENT_MAX_BYTES },
    )
  }
  const capacityDetail = `文書サイズ(見積もり)=${documentByteLength} / 上限=${FIRESTORE_DOCUMENT_MAX_BYTES}(使用率 ${(capacityRatio * 100).toFixed(2)}%)・教室データ(非圧縮)=${dataByteLength}`
  // ★見積もりだけで書き込みを止めることはしない(見積もりが実際より数バイト大きいと、通るはずの保存を断ってしまう)。
  //   判定は Firestore の拒否(下の catch)を正とし、見積もりは記録と「上限が近い」通知にだけ使う。
  await saveAttemptRef.set(buildSaveAttemptPayload({
    ...saveAttemptBase,
    status: 'started',
    verified: false,
  }))
  try {
    await snapshotRef.set(snapshotDoc)
  } catch (error) {
    const errorText = error instanceof Error ? error.message : String(error)
    // 分類は純関数(snapshotCapacity.ts classifySnapshotWriteFailure)。Firestore の文言か、引数エラー＋見積もり超過なら容量超過。
    if (classifySnapshotWriteFailure(error, documentByteLength) === 'too-large') {
      await rejectAsTooLarge(`${capacityDetail}・Firestore: ${errorText}`)
    }
    // それ以外の書き込み失敗は理由を残して知らせ、元の例外をそのまま投げ直す(クライアントの再試行の判定を変えない)。
    await recordSaveAttemptFailure('write-failed', errorText)
    await notifySaveFailureByMail({
      kind: 'write-failed',
      workspaceKey,
      classroomId,
      saveId,
      savedAt,
      updatedBy: memberRef.id,
      client: incomingClient,
      detail: `${errorText}・${capacityDetail}`,
    })
    throw error
  }

  const readbackSnapshot = await snapshotRef.get()
  const readbackPayload = await readClassroomSnapshotPayload(snapshotRef, readbackSnapshot.exists ? readbackSnapshot.data() as FirebaseClassroomSnapshotDoc : null)
  const readbackHash = readbackPayload ? hashSnapshotPayload(readbackPayload) : ''
  if (readbackHash !== payloadHash) {
    await saveAttemptRef.set(buildSaveAttemptPayload({
      ...saveAttemptBase,
      status: 'verification-failed',
      verified: false,
      failedAt: new Date().toISOString(),
      readbackHash,
      errorMessage: 'Firebase保存後の読み戻し検証に失敗しました。',
    }), { merge: true })
    // 保存記録(saveAttempts)の errorMessage には開発者向けの原因文を残し、画面には平易な文言を出す。
    await notifySaveFailureByMail({
      kind: 'readback-failed',
      workspaceKey,
      classroomId,
      saveId,
      savedAt,
      updatedBy: memberRef.id,
      client: incomingClient,
      detail: `payloadHash=${payloadHash} readbackHash=${readbackHash || '(空)'}`,
    })
    throw new HttpsError('internal', '保存後の確認に失敗しました。もう一度保存してください。', { reason: 'readback-verification-failed' })
  }

  await saveAttemptRef.set(buildSaveAttemptPayload({
    ...saveAttemptBase,
    status: 'verified',
    verified: true,
    readbackHash,
    verifiedAt: new Date().toISOString(),
  }), { merge: true })

  // 操作ログは「保存が確定してから」書く。保存に失敗した操作は盤面にも残らないため、記録も残さない。
  await persistOperationEvents({
    snapshotRef,
    events: incomingOperationEvents,
    classroomId,
    saveId,
    savedAt,
    updatedBy: memberRef.id,
    client: incomingClient,
  })
  await persistLessonLedger({
    snapshotRef,
    ledger: incomingLessonLedger,
    classroomId,
    saveId,
    savedAt,
    updatedBy: memberRef.id,
  })
  await persistOperationTrace({
    snapshotRef,
    entries: incomingOperationTrace,
    classroomId,
    saveId,
    savedAt,
    snapshotVersion: nextVersion,
    updatedBy: memberRef.id,
    client: incomingClient,
  })

  // 保存は成功したが上限が近い(85% 以上)ときは開発者へ知らせる(教室ごとに 1 日 1 通・利用者の画面には出さない)。
  // 操作ログ・台帳・痕跡の書き込みを待たせないよう最後に置く(regression-reviewer L-3)。
  if (isSnapshotNearCapacity(documentByteLength)) {
    await notifySaveFailureByMail({
      kind: 'capacity-warning',
      workspaceKey,
      classroomId,
      saveId,
      savedAt,
      updatedBy: memberRef.id,
      client: incomingClient,
      detail: capacityDetail,
    })
  }

  return {
    classroomId,
    savedAt,
    saveId,
    payloadHash,
    verified: true,
    idempotentReplay: false,
    writeMode,
    dataByteLength,
    version: nextVersion,
  }
}

export const saveClassroomSnapshot = onCall({ invoker: 'public', timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  try {
    return await saveClassroomSnapshotFromCallable(request)
  } catch (error) {
    // 分割形式の組み立て失敗(INV-14)は HttpsError でないため画面が INTERNAL になる(memory「関数が INTERNAL しか返さない」)。原因文つきで包む。
    if (isSnapshotPartsAssemblyError(error)) {
      throw new HttpsError('internal', '教室データを読み込めなかったため、保存を中止しました。画面を再読み込みしてください。直らなければ開発者へ連絡してください。', { reason: 'snapshot-assembly-failed', detail: describeSnapshotAssemblyFailure(error) })
    }
    throw error
  }
})

export const saveDevelopmentClassroomSnapshot = onCall({ invoker: 'public', timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  return saveClassroomSnapshotFromCallable(request, { developmentOnly: true })
})

// 機能フラグの staging 判定に使う(weeklySplitSnapshotStorage)。gen2 では GCLOUD_PROJECT が入らないことがあるため候補を順に見る(PARENT_PORTAL_PROJECT_ID と同じ)。
const SNAPSHOT_STORAGE_PROJECT_ID = process.env.GCLOUD_PROJECT
  ?? process.env.GOOGLE_CLOUD_PROJECT
  ?? process.env.GCP_PROJECT
  ?? 'komahyouapp-prod'

/**
 * 週単位の分割保存の【書き手】(段階 B・docs/spec-save-restore.md §9-4-4〜§9-4-7・INV-14「保存する側の約束」)。
 * 従来の形(教室データ全体 payload)を受け、サーバーで部品に分けて書く。判定は純関数(snapshotPartsWriter.ts)。
 * 段階 C(2026-12-04): 変わった部品だけの partsSave も受ける。従来の形は toSnapshotPartsToWrite で「全部品を送った」書く材料にして
 * **同じ道**を通る(書く文書・目次・判定の順は段階 B のまま)。以降は書く材料 toWrite だけを見る。
 *  0. 同じ saveId の照合(全体ハッシュ・部品のハッシュ計算のあと)→ 空データの事前検査(従来の形は全体・partsSave は送った core だけ)。
 *  1. 部品を作る(分割・SHA-256・gzip level 9・全体ハッシュ)。saveAttempts に started を記録。
 *  2. **1 トランザクション**: 目次を transaction.get → 確定済みの再送(目次の saveId が同じ)なら何も書かない → A1 版数照合 →
 *     空データ上書き拒否(目次の managementCount)→ 同じハッシュの部品は再利用 → 上限判定(400 件・8MiB・1 文書 1MiB)→
 *     新しい部品を書き、目次を set(版数 +1)。トランザクションの中は判定と書き込みだけ(メール・記録は外・再実行されうるため)。
 *  3. 読み戻し検証: 目次(saveId・version・compositeHash)と**この保存で書いた部品すべて**を読み直して照合。不一致なら
 *     **目次を直前の内容へ戻し**(目次の saveId がこの saveId のときだけ)、verification-failed を記録して internal(AC-15)。
 *  4. verified を記録 → 操作ログ・授業台帳・操作痕跡(K-6)→ 容量通知(最後・K-5)。
 * ★旧形式の教室の最初の保存はここで分割形式へ移る(全部品を書く)。直前ロールバック(Storage)には移行前の教室データ全体が
 *   トリガ mirrorLatestClassroomRollback で残る(AC-17)。
 */
async function saveClassroomSnapshotAsParts(params: {
  workspaceKey: string
  classroomId: string
  savedAt: string
  saveId: string
  incoming: IncomingSaveBody
  incomingBaseVersion: number | undefined
  incomingClient: { appVersion: string; userAgent: string }
  incomingOperationEvents: NormalizedOperationEvent[]
  incomingLessonLedger: NormalizedLessonLedger | null
  incomingOperationTrace: ReturnType<typeof normalizeSaveOperationTrace>
  updatedBy: string
  snapshotRef: FirebaseFirestore.DocumentReference
  saveAttemptRef: FirebaseFirestore.DocumentReference
  previousSnapshotData: FirebaseClassroomSnapshotDoc | null
  /** 同じ saveId の記録(無ければ null)。照合は全体ハッシュで、部品のハッシュ計算のあとにここで行う(§9-17 段階 C)。 */
  existingAttempt: Record<string, unknown> | null
  /** 受け付けた時刻(saveAttempts.serverMs)。 */
  receivedAtMs: number
  /** 端末の診断(partsSave.diag を丸めたもの・記録だけ)。 */
  incomingClientDiag: PartsSaveClientDiag | null
}) {
  const { workspaceKey, classroomId, savedAt, saveId, incoming, incomingClient, updatedBy, snapshotRef, saveAttemptRef } = params
  // 書く材料(段階 C): 従来の形はサーバーで部品に分けて「全部品を送った」形にする(段階 B と同じ部品・ハッシュ・件数)。partsSave は受け付けで
  // 組み立て済み(送られた部品はサーバーが中身から計算したハッシュ・送らない部品は申告値)。以降は toWrite だけを見る。
  const toWrite: SnapshotPartsToWrite = incoming.kind === 'legacy'
    ? toSnapshotPartsToWrite(buildSnapshotParts(incoming.sanitizedPayload), countClassroomManagementData(incoming.sanitizedPayload))
    : incoming.toWrite
  // 従来の形の目次・記録・応答の dataByteLength は教室データ全体の JSON バイト(段階 B と同じ値)。partsSave は送った部品の rawBytes
  // (目次へ入れる値は計画が「目次の rawBytes＋送った部品」から出す)。
  const dataByteLength = incoming.kind === 'legacy' ? Buffer.byteLength(JSON.stringify(incoming.sanitizedPayload), 'utf8') : toWrite.sentRawBytes
  // 実際に受けた量: 従来の形は教室データ全体の JSON バイト(段階 B と同じ)・partsSave は sent の data の総量。
  const requestBytes = incoming.kind === 'legacy' ? dataByteLength : incoming.requestBytes
  const sendMode = resolveSnapshotPartsSendMode({ isLegacyPayload: incoming.kind === 'legacy', toWrite })

  // 同じ saveId の照合(§9-4-4 4・§9-17 段階 C・INV-03): 分割形式で書く保存は全体ハッシュで。部品のハッシュ計算のあと・記録を書く前。
  // 従来の形は、この版より前の分割形式の記録(教室データ全体のハッシュ)とも照合する(デプロイをまたいだ再送を already-exists にしない)。
  // 未検証の記録がある再送は書き直す(版数照合はトランザクションの中で目次の saveId から判定する・isReplay は使わない・§9-4-6)。
  const replayDecision = resolveSaveAttemptReplay({
    existing: params.existingAttempt,
    acceptedHashes: incoming.kind === 'legacy' ? [toWrite.compositeHash, incoming.payloadHash] : [toWrite.compositeHash],
  })
  if (replayDecision === 'mismatch') throw new HttpsError('already-exists', '同じ saveId で異なる保存内容が送信されました。')
  if (replayDecision === 'verified-replay') {
    // 検証済み: 記録の結果を返す(ログ類は再送)。端末の台帳の部品ハッシュは目次から(目次がこの saveId のときだけ・違えば載せない=端末は次を全量で送る)。
    const replayManifest = resolveReplayManifestHashes(params.previousSnapshotData, saveId)
    return respondVerifiedSaveAttemptReplay({
      snapshotRef, existingAttempt: params.existingAttempt as { savedAt?: string; writeMode?: string; dataByteLength?: number; snapshotVersion?: number }, classroomId, saveId, savedAt,
      payloadHash: incoming.payloadHash, updatedBy, client: incomingClient,
      operationEvents: params.incomingOperationEvents, lessonLedger: params.incomingLessonLedger, operationTrace: params.incomingOperationTrace,
      extra: {
        storageFormat: SNAPSHOT_PARTS_STORAGE_FORMAT,
        compositeHash: replayManifest?.compositeHash ?? toWrite.compositeHash,
        ...(replayManifest ? { partHashes: replayManifest.partHashes } : {}),
        sendMode,
      },
    })
  }

  // 空データ上書き拒否(K-4)。旧形式の前回文書はここで 1 回だけ解凍して数える(トランザクションの中では分割形式の目次の managementCount で再判定)。
  // 段階 C: 従来の形は教室データ全体の件数、partsSave は core を送ったときだけその core の件数で同じ検査をする(Task 2 レビュー申し送り 2)。
  // core を送らない保存は目次の件数を引き継ぐので検査しない(§9-4-6)。
  const dataLossGuardTarget = incoming.kind === 'legacy'
    ? { nextPayload: incoming.sanitizedPayload }
    : toWrite.sentCoreManagementCount !== null ? { nextManagementCount: toWrite.sentCoreManagementCount } : null
  if (dataLossGuardTarget) {
    try {
      await assertNoSnapshotDataLoss({ snapshotRef, previousSnapshot: params.previousSnapshotData, ...dataLossGuardTarget })
    } catch (error) {
      if (error instanceof HttpsError && error.code === 'failed-precondition') {
        await notifySaveFailureByMail({ kind: 'data-loss-guard', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient, detail: error.message })
      }
      throw error
    }
  }
  const partsCollection = snapshotRef.collection(SNAPSHOT_PARTS_SUBCOLLECTION)
  const saveAttemptCreatedAt = new Date().toISOString()
  // 記録の項目(§9-10・オーナー指示 2026-12-04): 送り方(legacy / full / delta)・送った部品数とキー・受けた量・前回の試行・端末の診断。
  const baseParts: Record<string, unknown> = buildPartsSaveAttemptRecord({ toWrite, sendMode, requestBytes, clientDiag: params.incomingClientDiag, previousAttempt: summarizePreviousSaveAttempt(params.existingAttempt) })
  const saveAttemptBase = {
    classroomId,
    savedAt,
    saveId,
    // 同じ saveId の照合の鍵は全体ハッシュ(§9-17 段階 C・hashScheme で見分ける)。
    payloadHash: toWrite.compositeHash,
    writeMode: 'cloud-function-parts',
    dataByteLength,
    snapshotEncoding: SNAPSHOT_PARTS_STORAGE_FORMAT,
    updatedBy,
    createdAt: saveAttemptCreatedAt,
    appVersion: incomingClient.appVersion,
    userAgent: incomingClient.userAgent,
  }
  const recordSaveAttemptFailure = async (status: 'too-large' | 'write-failed' | 'verification-failed' | 'stale' | 'empty-management-data' | 'base-mismatch', errorMessage: string, extra: Record<string, unknown> = {}) => {
    try {
      await saveAttemptRef.set(buildSaveAttemptPayload({
        ...saveAttemptBase,
        status,
        verified: false,
        failedAt: new Date().toISOString(),
        errorMessage,
        partsSave: { ...baseParts, ...extra, serverMs: resolveServerMs(params.receivedAtMs) },
      }), { merge: true })
    } catch (recordError) {
      logger.error(`[saveClassroomSnapshot] Failed to record saveAttempt status=${status} classroom=${classroomId} saveId=${saveId}: ${recordError instanceof Error ? recordError.message : String(recordError)}`)
    }
  }
  const buildTooLargeError = async (detail: string, documentByteLength: number): Promise<HttpsError> => {
    await recordSaveAttemptFailure('too-large', detail, { documentByteLength, capacityRatio: resolveSnapshotCapacityRatio(documentByteLength) })
    await notifySaveFailureByMail({ kind: 'snapshot-too-large', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient, detail })
    return new HttpsError(
      'resource-exhausted',
      `${SNAPSHOT_TOO_LARGE_ERROR_MARKER}:教室のデータが保存できる大きさの上限を超えたため、保存できませんでした。`,
      { reason: 'snapshot-too-large', documentByteLength, maxBytes: FIRESTORE_DOCUMENT_MAX_BYTES },
    )
  }

  await saveAttemptRef.set(buildSaveAttemptPayload({ ...saveAttemptBase, status: 'started', verified: false, partsSave: baseParts }))

  let txResult: { plan: ReturnType<typeof planSnapshotPartsCommit>; previousDoc: Record<string, unknown> | null }
  try {
    txResult = await firestore.runTransaction(async (transaction) => {
      const current = await transaction.get(snapshotRef)
      const currentDoc = current.exists ? (current.data() as Record<string, unknown>) : null
      const plan = planSnapshotPartsCommit({
        currentDoc,
        classroomId,
        snapshotPath: snapshotRef.path,
        saveId,
        savedAt,
        updatedBy,
        incomingBaseVersion: params.incomingBaseVersion,
        toWrite,
        // 目次の dataByteLength は従来の形だけ渡す(段階 B と同じ値)。partsSave は計画が目次の rawBytes＋送った部品から出す(申し送り 5)。
        ...(incoming.kind === 'legacy' ? { dataByteLength } : {}),
        createdAt: new Date().toISOString(),
      })
      if (plan.outcome !== 'commit') return { plan, previousDoc: currentDoc }
      // ★判定と書き込みだけ(メール・saveAttempts はトランザクションの外)。部品は不変なので同じ ID へは同じ内容しか書かれない(set)。
      for (const write of plan.partWrites) transaction.set(partsCollection.doc(write.docId), write.doc)
      transaction.set(snapshotRef, plan.manifest)
      return { plan, previousDoc: currentDoc }
    })
  } catch (error) {
    const errorText = error instanceof Error ? error.message : String(error)
    const estimatedMax = toWrite.parts.reduce((max, part) => Math.max(max, part.storedBytes), 0)
    if (classifySnapshotWriteFailure(error, estimatedMax) === 'too-large' || /too big|too large/i.test(errorText)) {
      throw await buildTooLargeError(`Firestore: ${errorText}`, estimatedMax)
    }
    await recordSaveAttemptFailure('write-failed', errorText)
    await notifySaveFailureByMail({ kind: 'write-failed', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient, detail: errorText })
    throw error
  }

  const { plan, previousDoc } = txResult
  if (plan.outcome === 'stale') {
    await recordSaveAttemptFailure('stale', `stale: サーバー版数=${plan.previousVersion} / 送信版数=${plan.incomingBaseVersion}`)
    await notifySaveFailureByMail({
      kind: 'stale-version', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient,
      detail: `サーバー版数=${plan.previousVersion} / 送信版数=${plan.incomingBaseVersion}`,
    })
    throw new HttpsError(
      'failed-precondition',
      `${STALE_SNAPSHOT_ERROR_MARKER}:別の端末でこの教室のデータが更新されています(サーバー版数=${plan.previousVersion}/送信版数=${plan.incomingBaseVersion})。最新を読み込むため、画面を再読み込みしてください。`,
    )
  }
  if (plan.outcome === 'empty-management-data') {
    logger.warn('[saveClassroomSnapshot] 空の管理データでの上書きを中止しました(分割形式)', { previousManagementCount: plan.previousManagementCount })
    await recordSaveAttemptFailure('empty-management-data', `empty-management-data: 前回の管理データ件数=${plan.previousManagementCount} / 今回=0`)
    await notifySaveFailureByMail({
      kind: 'data-loss-guard', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient,
      detail: `前回の管理データ件数=${plan.previousManagementCount} / 今回=0(分割形式の目次で判定)`,
    })
    throw new HttpsError('failed-precondition', '中身が空のため、保存を中止しました。教室データを確認してください。', {
      reason: 'empty-management-data',
      previousManagementCount: plan.previousManagementCount,
    })
  }
  if (plan.outcome === 'too-large') {
    throw await buildTooLargeError(`${plan.detail}・${incoming.kind === 'legacy' ? `教室データ(非圧縮)=${dataByteLength}` : `送った部品(非圧縮)=${toWrite.sentRawBytes}`}`, plan.maxDocumentBytes)
  }
  if (plan.outcome === 'base-mismatch') {
    // 段階 C(§9-4-7): 送らなかった部品の申告ハッシュが目次と食い違った(QR 提出の取り込みの直後など普通に起きる)。トランザクションの中の
    // 判定で何も書いていない。端末は details.keys の部品を足して同じ saveId で送り直す。開発者へは知らせない(記録だけ)。
    // 従来の形(unchanged が空)では起きない。
    await recordSaveAttemptFailure('base-mismatch', `base-mismatch: ${plan.keys.join(', ')}`, { mismatchKeys: plan.keys })
    throw new HttpsError('failed-precondition', buildPartsBaseMismatchMessage(), { reason: 'parts-base-mismatch', keys: plan.keys })
  }

  // 読み戻し検証(§9-4-4 7): 目次と、この保存で書いた部品すべて。確定済みの再送(already-committed)は目次が指す部品を全部読み直す。
  const committedManifest = plan.manifest
  const writtenParts = plan.outcome === 'commit'
    ? plan.partWrites.map((write) => ({ partKey: write.partKey, docId: write.docId, hash: write.doc.hash }))
    : listSnapshotPartReferences(plan.manifest).map((ref) => ({ partKey: ref.partKey, docId: ref.docId, hash: ref.hash }))
  const readbackSnapshot = await snapshotRef.get()
  const readbackPartDocs = writtenParts.length > 0
    ? (await firestore.getAll(...writtenParts.map((part) => partsCollection.doc(part.docId)))).map((doc) => (doc.exists ? doc.data() ?? null : null))
    : []
  const readback = verifySnapshotPartsReadback({
    manifestDoc: readbackSnapshot.exists ? readbackSnapshot.data() : null,
    expected: { saveId, version: committedManifest.version ?? 0, compositeHash: committedManifest.compositeHash },
    writtenParts,
    partDocs: readbackPartDocs,
  })
  const planStats = plan.outcome === 'commit'
    ? {
      writtenPartCount: plan.writtenPartKeys.length,
      reusedPartCount: plan.reusedPartKeys.length,
      writeCountInTx: plan.writeCount,
      maxPartDocumentBytes: plan.maxDocumentBytes,
      maxPartDocumentKey: plan.maxDocumentPartKey,
      corePartBytes: plan.corePartBytes,
      boardPartBytes: plan.boardPartBytes,
      manifestBytes: plan.manifestBytes,
      documentByteLength: plan.maxDocumentBytes,
      capacityRatio: resolveSnapshotCapacityRatio(plan.maxDocumentBytes),
    }
    : { writtenPartCount: 0, reusedPartCount: listSnapshotPartKeysForLayout(toWrite.layout).length, writeCountInTx: 0, replayOfCommittedManifest: true }
  if (!readback.ok) {
    // ★目次を直前の内容へ戻す(INV-14「保存する側の約束」・AC-15)。戻すのは「今の目次がこの保存が書いたものそのまま」(saveId と
    // compositeHash が一致)のときだけ(純関数 shouldRollbackManifestAfterReadbackFailure)。他の保存が先に進んでいれば(saveId が違う)、
    // QR マージが割り込んでいれば(compositeHash が違う)触らない(regression-reviewer 中-2)。
    // 確定済みの再送の読み戻し失敗は、この saveId で書いた目次を戻すと**確定済みの保存を取り消す**ことになるので戻さない(記録と通知だけ)。
    // 戻した後の部品は孤児として残り、掃除(§9-9)が 3 日後に消す(新しい教室で目次を削除した場合も同じ・regression-reviewer 低-4)。
    if (plan.outcome === 'commit') {
      try {
        await firestore.runTransaction(async (transaction) => {
          const latest = await transaction.get(snapshotRef)
          const latestDoc = latest.exists ? latest.data() : null
          if (!shouldRollbackManifestAfterReadbackFailure({ latestDoc, saveId, compositeHash: committedManifest.compositeHash })) return
          if (previousDoc) transaction.set(snapshotRef, previousDoc)
          else transaction.delete(snapshotRef)
        })
      } catch (rollbackError) {
        logger.error(`[saveClassroomSnapshot] 読み戻し失敗後の目次の巻き戻しに失敗 classroom=${classroomId} saveId=${saveId}: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
      }
    }
    await recordSaveAttemptFailure('verification-failed', `Firebase保存後の読み戻し検証に失敗しました。 ${readback.detail}`, { ...planStats, readbackHash: '', manifestRollbackAttempted: plan.outcome === 'commit' })
    await notifySaveFailureByMail({
      kind: 'readback-failed', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient,
      detail: `compositeHash=${committedManifest.compositeHash} ${readback.detail}${plan.outcome === 'commit' ? '(目次を直前の内容へ戻した)' : '(確定済みの再送のため目次は戻していない)'}`,
    })
    throw new HttpsError('internal', '保存後の確認に失敗しました。もう一度保存してください。', { reason: 'readback-verification-failed' })
  }

  const nextVersion = readback.manifest.version ?? 0
  // 応答・記録の dataByteLength: 従来の形は教室データ全体の JSON バイト(段階 B と同じ)、partsSave は目次に入れた値。
  const responseDataByteLength = incoming.kind === 'legacy' ? dataByteLength : (readback.manifest.dataByteLength ?? toWrite.sentRawBytes)
  await saveAttemptRef.set(buildSaveAttemptPayload({
    ...saveAttemptBase,
    dataByteLength: responseDataByteLength,
    status: 'verified',
    verified: true,
    readbackHash: readback.manifest.compositeHash,
    verifiedAt: new Date().toISOString(),
    snapshotVersion: nextVersion,
    partsSave: { ...baseParts, ...planStats, ...(readback.crossedByQrMerge ? { readbackCrossedByQrMerge: true } : {}) },
  }), { merge: true })

  // 操作ログ・授業台帳・操作痕跡は「保存が確定してから」(K-6)。失敗しても保存は成功のまま(各関数が握る)。
  await persistOperationEvents({ snapshotRef, events: params.incomingOperationEvents, classroomId, saveId, savedAt, updatedBy, client: incomingClient })
  await persistLessonLedger({ snapshotRef, ledger: params.incomingLessonLedger, classroomId, saveId, savedAt, updatedBy })
  await persistOperationTrace({ snapshotRef, entries: params.incomingOperationTrace, classroomId, saveId, savedAt, snapshotVersion: nextVersion, updatedBy, client: incomingClient })

  // 容量の通知は最後(K-5 / L-3)。85% は既存の capacity-warning(書いた文書の最大)、50% は第 2 段着手の合図(§9-3-7)。
  if (plan.outcome === 'commit') {
    const notices = resolveSnapshotPartsCapacityNotices(plan)
    if (notices.capacityWarning) {
      await notifySaveFailureByMail({ kind: 'capacity-warning', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient, detail: notices.detail })
    }
    if (notices.splitCapacityNotice) {
      await notifySaveFailureByMail({ kind: 'split-capacity-notice', workspaceKey, classroomId, saveId, savedAt, updatedBy, client: incomingClient, detail: notices.detail })
    }
  }

  // 確認用の記録(オーナー指示 2026-12-04): 受け付けから応答直前までの時間。記録の失敗は保存の成否に影響させない(保存は確定済み)。
  try {
    await saveAttemptRef.set({ serverMs: resolveServerMs(params.receivedAtMs) }, { merge: true })
  } catch (error) {
    logger.warn(`[saveClassroomSnapshot] Failed to record serverMs classroom=${classroomId} saveId=${saveId}: ${error instanceof Error ? error.message : String(error)}`)
  }

  return {
    classroomId,
    savedAt,
    saveId,
    // 従来の形は教室データ全体のハッシュ(段階 B と同じ値)・partsSave は全体ハッシュ。
    payloadHash: incoming.payloadHash,
    verified: true,
    idempotentReplay: plan.outcome !== 'commit',
    writeMode: 'cloud-function-parts',
    dataByteLength: responseDataByteLength,
    version: nextVersion,
    storageFormat: SNAPSHOT_PARTS_STORAGE_FORMAT,
    compositeHash: readback.manifest.compositeHash,
    // 端末の台帳(§9-4-2)は読み戻した目次の部品ハッシュから(QR の取り込みが割り込んでも今のサーバーの状態・書く材料の値を返さない)。
    partHashes: buildSnapshotPartHashMapFromManifest(readback.manifest),
    sendMode,
    writtenPartKeys: writtenParts.map((part) => part.partKey),
  }
}

// 講習履歴(生徒1人の出席・休み・振替・配置の一覧)を返す。テーマ5/H-2。
// 台帳 lessonLedgerDays はクライアントから読めない(firestore.rules に match なし)ので、
// 教室メンバー権限を確認したうえでサーバーが読み出す。★読み取り専用(Firestore へ書かない)。
export const getStudentLessonHistory = onCall({ invoker: 'public', timeoutSeconds: 60, memory: '512MiB' }, async (request) => {
  try {
    return await handleGetStudentLessonHistory(request.data, {
      requireAccess: (workspaceKey, classroomId) => requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId),
      invalidArgument: (message) => new HttpsError('invalid-argument', message),
      todayJst: toJstDateKeyFromIso(new Date().toISOString()),
      loadLatestLedgerDoc: async ({ workspaceKey, classroomId, to }) => {
        // 保存が無い日は文書が無いので「to 以前で最新」を読む(文書 ID = dateKey = YYYY-MM-DD)。
        // ★ 並べ替えはフィールド dateKey(buildLatestLedgerQuery)。文書 ID の降順は複合インデックスが必要で
        //   FAILED_PRECONDITION → クライアントには INTERNAL になった(確認リスト v1.5.504 h-2)。__name__ に戻さない。
        // ★ selectLessonLedgerDateKey と同じ規則(isLessonHistoryDateKey で不正 ID を除外してから最新を選ぶ)。
        //   通常は先頭が有効な日付キーのはずだが、念のため数件見て最初の有効な物を使う(捨てて null にしない)。
        const collection = firestore
          .collection('workspaces').doc(workspaceKey)
          .collection('classroomSnapshots').doc(classroomId)
          .collection('lessonLedgerDays')
        const snapshot = await buildLatestLedgerQuery(collection, to).get()
        const doc = snapshot.docs.find((candidate) => isLessonHistoryDateKey(candidate.id))
        return doc ? ({ ...(doc.data() as LessonLedgerDayDocLike), dateKey: doc.id }) : null
      },
      loadEarliestLedgerDocAfter: async ({ workspaceKey, classroomId, to }) => {
        // to 以前の台帳が無い(記録開始より前の期間)ときだけ呼ばれる。読み取りのみ。
        const collection = firestore
          .collection('workspaces').doc(workspaceKey)
          .collection('classroomSnapshots').doc(classroomId)
          .collection('lessonLedgerDays')
        const snapshot = await buildEarliestLedgerAfterQuery(collection, to).get()
        const doc = snapshot.docs.find((candidate) => isLessonHistoryDateKey(candidate.id))
        return doc ? ({ ...(doc.data() as LessonLedgerDayDocLike), dateKey: doc.id }) : null
      },
    })
  } catch (error) {
    throw toLessonHistoryHttpsError(error)
  }
})

// 想定外の例外(Firestore の索引不足・復号失敗など)を HttpsError('internal') に包み、原因文を details.reason でクライアントまで届ける
// (画面の文言は平易な「履歴を読み込めませんでした。」だけ・2026-10 文言見直し。原因は通信応答の details とログで追う)。
// 包まないと firebase-functions が汎用の「INTERNAL」だけを返し、利用者にも開発者にも原因が分からない
// (確認リスト v1.5.504 h-2 で実際に起きた)。HttpsError はそのまま通す(権限・入力エラーの種別を保つ)。
export function toLessonHistoryHttpsError(error: unknown): HttpsError {
  if (error instanceof HttpsError) return error
  const message = error instanceof Error ? error.message : String(error)
  logger.error('[getStudentLessonHistory] unexpected error', { message, stack: error instanceof Error ? error.stack : undefined })
  // 画面には原因の英文を出さない(2026-10 文言見直し)。原因は上の logger と details(reason)に残す。
  return new HttpsError('internal', '履歴を読み込めませんでした。', { reason: message.slice(0, 300) })
}

// 「開発者へ報告」(2026-09-04 オーナー指示): 利用者がボタン1つで、直近の操作痕跡と報告時点の教室データを
// 開発者へ送る。メタ＋操作痕跡は Firestore(workspaces/{ws}/developerReports)、教室データ本体は Storage へ。
// 通知(GitHub Issue 起票)は .github/workflows/developer-reports.yml が notifiedAt==null を拾って行う。
// 本番データ(classroomSnapshots 等)には一切書かない＝読み取り専用の安全な機能。
// 質問への AI 即時回答(試験・開発用教室のみ。spec-developer-report §G-7)は Claude API 直(API キー)で呼ぶ。
// 2026-10-16 オーナー指示で Vertex AI(割り当て 0 で 429 が続いた)から切り替え。キーは functions runtime env の
// ANTHROPIC_API_KEY(CI ではリポジトリ secret ANTHROPIC_API_KEY を deploy-functions.yml が .env へ追記)。未設定なら AI を呼ばない。
const QUESTION_AI_API_KEY = (process.env.ANTHROPIC_API_KEY ?? '').trim()

export const submitDeveloperReport = onCall({ invoker: 'public', timeoutSeconds: 180, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  const memberRef = await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)
  const memberSnapshot = await memberRef.get()
  const member = (memberSnapshot.data() ?? {}) as { email?: string; displayName?: string; role?: string }

  const recordedAt = new Date().toISOString()
  const report = normalizeDeveloperReport(rawData, { classroomId, fallbackIso: recordedAt })
  const reportId = buildDeveloperReportId(recordedAt, randomBytes(6).toString('hex'))
  const storagePath = buildDeveloperReportStoragePath(workspaceKey, classroomId, reportId)

  const classroomSnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').doc(classroomId).get()
  const classroomName = typeof classroomSnapshot.data()?.name === 'string' ? String(classroomSnapshot.data()?.name) : ''

  let snapshotByteLength = 0
  if (report.hasSnapshotPayload) {
    try {
      const json = JSON.stringify({
        reportId,
        workspaceKey,
        classroomId,
        classroomName,
        recordedAt,
        reportedAt: report.reportedAt,
        appVersion: report.appVersion,
        payload: sanitizeForFirestore(rawData.snapshotPayload as Record<string, unknown>),
      })
      const gz = gzipSync(Buffer.from(json, 'utf8'))
      snapshotByteLength = gz.byteLength
      await storage.bucket(STORAGE_BUCKET).file(storagePath).save(gz, {
        resumable: false,
        contentType: 'application/gzip',
        metadata: { cacheControl: 'private, max-age=0, no-transform' },
      })
    } catch (error) {
      // 教室データが保存できなくても報告本体(メタ＋痕跡)は残す。原因は Issue 側で分かるよう記録する。
      logger.error(`[DeveloperReport] Failed to store snapshot for report=${reportId}`, error)
      snapshotByteLength = -1
    }
  }

  // 開発用教室の確認リスト送信はメール・Issue 起票の対象外(2026-09-13 オーナー指示)。記録だけ残す。
  const isDevelopmentClassroom = isDevelopmentClassroomIdentity({ workspaceKey, classroomId })
  const isVerificationChecklist = isVerificationChecklistReport(report.note, isDevelopmentClassroom)
  // 画面エラーの自動報告(2026-10-22 案 3): メールは送るが Issue は作らない(同じエラーが複数端末から届いて Issue が増えるのを防ぐ)。
  const isAutoErrorReport = isAutoErrorReportNote(report.note)

  // 添付画像(確認リストのスクリーンショット・2026-10-14／一般の質問・要望モーダル・2026-10-22 オーナー決定)。教室データと同じフォルダへ
  // 1 枚ずつ保存し、保存できた分だけ文書に残す(1 枚の失敗で報告全体を落とさない)。画像本体は Firestore に入れない。
  // ★枚数は教室で分ける: 開発用教室(確認リスト)は 8 枚、それ以外の教室(一般モーダル「画面を撮る」「画像を選ぶ」)は 3 枚
  //   (resolveDeveloperReportAttachmentLimit)。2026-10-14〜22 の間は本番教室の attachments を捨てていた(入口が無かったため)。
  const attachments = normalizeDeveloperReportAttachments(rawData.attachments, { limit: resolveDeveloperReportAttachmentLimit(isDevelopmentClassroom) })
  const storedAttachments: Array<{ label: string; name: string; mimeType: string; byteLength: number; storagePath: string }> = []
  for (const [index, attachment] of attachments.entries()) {
    try {
      const attachmentPath = buildDeveloperReportAttachmentStoragePath(workspaceKey, classroomId, reportId, index, attachment.mimeType)
      await storage.bucket(STORAGE_BUCKET).file(attachmentPath).save(Buffer.from(attachment.base64, 'base64'), {
        resumable: false,
        contentType: attachment.mimeType,
        metadata: { cacheControl: 'private, max-age=0, no-transform' },
      })
      storedAttachments.push({ label: attachment.label, name: attachment.name, mimeType: attachment.mimeType, byteLength: attachment.byteLength, storagePath: attachmentPath })
    } catch (error) {
      logger.error(`[DeveloperReport] Failed to store attachment #${index + 1} for report=${reportId}`, error)
    }
  }

  // 質問への AI 即時回答(2026-10-30 全教室・isQuestionAiAnswerEnabledForClassroom)を呼ぶか。呼ぶなら文書に aiAnswerPending を立て、メール通知(notifyDeveloperReportByMail)は
  // AI の結果が書かれてから送る(オーナー指示 2026-10-16 夜「開発者にもメールでやり取りを知らせる」＝回答文をメールに載せる)。
  const answerWithAi = shouldAnswerQuestionWithAi({ category: report.category, isFeatureEnabled: isQuestionAiAnswerEnabledForClassroom({ workspaceKey, classroomId }), isVerificationChecklist })
  const reportRef = firestore.collection('workspaces').doc(workspaceKey).collection('developerReports').doc(reportId)
  await reportRef.set({
    reportId,
    workspaceKey,
    classroomId,
    classroomName,
    source: report.source,
    category: report.category,
    isTest: report.isTest,
    isVerificationChecklist,
    isAutoErrorReport,
    note: report.note,
    reportedAt: report.reportedAt,
    recordedAt,
    reportedBy: memberRef.id,
    reporterEmail: typeof member.email === 'string' ? member.email : '',
    reporterName: typeof member.displayName === 'string' ? member.displayName : '',
    reporterRole: typeof member.role === 'string' ? member.role : '',
    appVersion: report.appVersion,
    userAgent: report.userAgent,
    pageUrl: report.pageUrl,
    screen: report.screen,
    boardDirty: report.boardDirty,
    lastSavedAt: report.lastSavedAt,
    scheduleContext: report.scheduleContext,
    recentOperations: trimDeveloperReportTraceToBudget(report.recentOperations),
    recentOperationCount: report.recentOperations.length,
    snapshotStoragePath: report.hasSnapshotPayload && snapshotByteLength >= 0 ? storagePath : '',
    snapshotByteLength,
    attachments: storedAttachments,
    attachmentCount: attachments.length,
    // テスト扱い(#テスト)は Issue 起票をしない: 通知ワークフローは notifiedAt==null だけを拾うので、ここで埋めておく。
    // 確認リストも同様に Issue を作らない(開発者がツールで読んで修正する)。
    notifiedAt: report.isTest || isVerificationChecklist || isAutoErrorReport ? recordedAt : null,
    notifySkipped: report.isTest ? 'test' : isVerificationChecklist ? 'verification-checklist' : isAutoErrorReport ? 'auto-error' : null,
    issueNumber: null,
    aiAnswerPending: answerWithAi,
  })
  logger.info(`[DeveloperReport] Recorded report=${reportId} classroom=${classroomId} source=${report.source} category=${report.category} test=${report.isTest} autoError=${isAutoErrorReport} ops=${report.recentOperations.length} snapshotBytes=${snapshotByteLength} attachments=${storedAttachments.length}/${attachments.length}`)

  // 室長側の「これまでの質問と回答」履歴(spec-developer-report §G-5・2026-09-28): 回答待ちの軽量文書を教室ごとのパスへ作る。
  // 教室データ・操作痕跡・送信者は載せない。失敗しても報告本体は成功のまま(履歴に出ないだけ・回答時に作り直される)。
  const answerDocRef = firestore.collection('workspaces').doc(workspaceKey).collection('classroomSnapshots').doc(classroomId).collection(REPORT_ANSWERS_COLLECTION).doc(reportId)
  let answerDocCreated = false
  if (shouldCreateReportAnswerDoc({ isTest: report.isTest, isVerificationChecklist, isAutoErrorReport, reporterRole: member.role, isDevelopmentClassroom })) {
    try {
      await answerDocRef.set(buildPendingReportAnswerDoc({ reportId, classroomId, category: report.category, source: report.source, note: report.note, reportedAt: report.reportedAt, recordedAt }, recordedAt))
      answerDocCreated = true
    } catch (error) {
      logger.error(`[DeveloperReport] Failed to create pending reportAnswers doc for report=${reportId}`, error)
    }
  }

  // 質問への AI 即時回答(試験・開発用教室のみ)。報告の記録が済んでから呼ぶ(AI が失敗しても報告は残る)。
  // 結果は利用者へすぐ返す(オーナー承認なし・オーナー指示 2026-10-16 夜)と同時に報告文書へ追記し、aiAnswerPending を下ろす。
  // 下ろした書き込みでメール通知が送られ、開発者は回答文を見て、必要なら開発者画面「質問への回答」から訂正回答を送る。
  let aiAnswerFields: { aiAnswer?: string; aiAnswerError?: string } = {}
  if (answerWithAi) {
    try {
      // 他の教室の名前が回答に出たら止める(オーナー指定 2026-10-16「他教室の情報を一切出さない」の歯止め)。
      // 名前が読めなくても回答は止めない(AI には他教室のデータを渡していないので、ここは二重の安全策)。
      let otherClassroomNames: string[] = []
      try {
        const classroomsSnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').get()
        otherClassroomNames = buildOtherClassroomNameWords({
          currentClassroomName: classroomName,
          allClassroomNames: classroomsSnapshot.docs.filter((doc) => doc.id !== classroomId).map((doc) => (typeof doc.data()?.name === 'string' ? String(doc.data().name) : '')),
        })
      } catch (error) {
        logger.warn(`[DeveloperReport] Failed to load classroom names for AI answer guard report=${reportId}`, error)
      }
      // 質問に名前が出た生徒の数字(妥協案 B・2026-10-16 夜)。台帳はクライアントが権威関数で計算して同梱したもの。無ければ渡さない。
      const digest = buildQuestionAiStudentDigest({ note: report.note, ledger: report.studentLedger })
      const aiInput = {
        note: report.note,
        screen: report.screen,
        scheduleContext: report.scheduleContext,
        recentOperations: report.recentOperations,
        otherClassroomNames,
        ...(digest ? { studentDigest: digest.text, otherStudentNames: digest.otherStudentNames } : {}),
      }
      // 1 モデル(Haiku)だけ呼ぶ。開発中の二重回答(主 Sonnet・影 Haiku)は 2026-10-16 夜に終了(比較は評価ワークフローの compare で)。
      const aiResult = await generateQuestionAiAnswer(aiInput, { apiKey: QUESTION_AI_API_KEY })
      const answeredAt = new Date().toISOString()
      const digestFields = digest ? { aiAnswerDigestStudents: digest.mentionedNames } : {}
      if (aiResult.ok) {
        aiAnswerFields = { aiAnswer: aiResult.answer }
        await reportRef.set({ aiAnswer: aiResult.answer, aiAnswerModel: aiResult.model, aiAnsweredAt: answeredAt, aiAnswerInputTokens: aiResult.inputTokens, aiAnswerOutputTokens: aiResult.outputTokens, aiAnswerCostYen: estimateQuestionAiCostYen(QUESTION_AI_MODEL, aiResult.inputTokens, aiResult.outputTokens), ...digestFields, aiAnswerPending: false }, { merge: true })
        // 室長側の「これまでの質問と回答」にも AI の回答を写す(開発者の回答が来なくても読み返せる・オーナー指示 2026-10-22 qa-ai-1)。
        // 回答待ちの文書を作った報告だけ(テスト送信・確認リストは履歴に出さない)。失敗しても報告・AI 回答は成功のまま。
        const aiUpdate = answerDocCreated ? buildReportAnswerAiUpdate({ answer: aiResult.answer, answeredAt }) : null
        if (aiUpdate) {
          await answerDocRef.set(aiUpdate, { merge: true }).catch((writeError) => {
            logger.error(`[DeveloperReport] Failed to mirror AI answer to reportAnswers doc report=${reportId}`, writeError)
          })
        }
      } else {
        aiAnswerFields = { aiAnswerError: aiResult.error }
        // 決まりに反して止めた回答は、室長には見せず元の文を aiAnswerBlocked に残す(開発者が見直す)。
        await reportRef.set({
          aiAnswerError: aiResult.error,
          aiAnswerModel: QUESTION_AI_MODEL,
          aiAnsweredAt: answeredAt,
          ...(aiResult.blockedAnswer ? { aiAnswerBlocked: aiResult.blockedAnswer, aiAnswerInputTokens: aiResult.inputTokens ?? 0, aiAnswerOutputTokens: aiResult.outputTokens ?? 0, aiAnswerCostYen: estimateQuestionAiCostYen(QUESTION_AI_MODEL, aiResult.inputTokens ?? 0, aiResult.outputTokens ?? 0) } : {}),
          ...digestFields,
          aiAnswerPending: false,
        }, { merge: true })
      }
      logger.info(`[DeveloperReport] AI answer report=${reportId} model=${QUESTION_AI_MODEL} ok=${aiResult.ok}${aiResult.ok ? ` in=${aiResult.inputTokens} out=${aiResult.outputTokens}` : ` error=${aiResult.error}`} digestStudents=${digest?.mentionedNames.length ?? 'n/a'}`)
    } catch (error) {
      // 想定外の例外でも aiAnswerPending を必ず下ろす(下ろさないとメール通知が送られない)。報告本体は成功のまま。
      const message = describeQuestionAiError(error)
      logger.error(`[DeveloperReport] AI answer threw report=${reportId}: ${message}`, error)
      aiAnswerFields = { aiAnswerError: message }
      await reportRef.set({ aiAnswerError: message, aiAnswerModel: QUESTION_AI_MODEL, aiAnsweredAt: new Date().toISOString(), aiAnswerPending: false }, { merge: true }).catch((writeError) => {
        logger.error(`[DeveloperReport] Failed to clear aiAnswerPending report=${reportId}`, writeError)
      })
    }
  }
  return { reportId, storagePath: snapshotByteLength >= 0 && report.hasSnapshotPayload ? storagePath : '', recordedAt, isTest: report.isTest, ...aiAnswerFields }
})

// 確認リストの「どの教室で確認済みか」(2026-11-03 オーナー指示「開発用教室とテスト用教室の双方でチェックしているため、双方が重複チェック
// しないようにどちらの教室がチェック済みかわかるようにして」)。developerReports は rules で developer だけが読めるので、検証用教室
// (開発用教室・テスト教室)の利用者に、同じ会社の検証用教室から届いた**指定版の確認リスト送信の本文だけ**を返す。読み取り専用・書き込みなし。
// 選別と返す形は verificationChecklistStatus.ts(純関数)。送信者・操作痕跡・教室データ・画像の保存先は返さない。
export const listVerificationChecklistResults = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  const version = readVerificationChecklistVersion(rawData.version)
  if (!version) throw new HttpsError('invalid-argument', 'version は v1.2.3 の形で指定してください。')
  await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)
  // 本番教室からは読ませない(確認リストは検証用教室だけの道具)。
  if (!isDevelopmentClassroomIdentity({ workspaceKey, classroomId })) {
    throw new HttpsError('permission-denied', '確認リストは開発用教室・テスト教室だけで使えます。')
  }
  const snapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('developerReports')
    .where('isVerificationChecklist', '==', true)
    .select(...VERIFICATION_CHECKLIST_STATUS_SELECT_FIELDS)
    .get()
  const reports = selectVerificationChecklistStatusReports(
    snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() as Record<string, unknown> })),
    {
      version,
      isAllowedClassroom: (reportClassroomId) => isDevelopmentClassroomIdentity({ workspaceKey, classroomId: reportClassroomId }),
      developmentClassroomId: resolveDevelopmentClassroomId(workspaceKey),
    },
  )
  return { version, reports }
})

// 「要望・報告」のメール即時通知(オーナー要望 2026-09-04: LINE ではなくメールへ直接、15分待たずに)。
// developerReports 文書の書き込みをトリガに SMTP で送る。設定は functions runtime env(functions/.env・CI では
// secret PROD_FUNCTIONS_ENV)の REPORT_MAIL_SMTP_URL / REPORT_MAIL_TO(任意 REPORT_MAIL_FROM)。未設定なら送らず記録だけ残す。
// 送信の成否は文書に mailSentAt / mailError として残す(本番データには触れない)。
// 2026-10-16 夜(オーナー指示「開発者にもメールでやり取りを知らせる」): 作成時ではなく **AI の回答が書かれてから**送る。
// 送るか否かは純関数 shouldSendDeveloperReportMailOnWrite(developerReport.ts)が決める(作成時に aiAnswerPending なら待ち、
// AI の結果で aiAnswerPending が下りた 1 回だけ送る。送信済み・スキップ済み・失敗済みの文書には送らない)。
const REPORT_MAIL_SMTP_URL = (process.env.REPORT_MAIL_SMTP_URL ?? '').trim()
const REPORT_MAIL_TO = (process.env.REPORT_MAIL_TO ?? '').trim()
const REPORT_MAIL_FROM = (process.env.REPORT_MAIL_FROM ?? '').trim()

export const notifyDeveloperReportByMail = onDocumentWritten({
  document: 'workspaces/{workspaceKey}/developerReports/{reportId}',
  timeoutSeconds: 60,
  memory: '256MiB',
}, async (event) => {
  const snapshot = event.data?.after
  if (!snapshot?.exists) return
  const data = snapshot.data() as DeveloperReportMailSource
  const before = event.data?.before?.exists ? (event.data.before.data() as DeveloperReportMailSource) : null
  if (!shouldSendDeveloperReportMailOnWrite(before, data)) return
  const workspaceKey = String(event.params.workspaceKey ?? '')
  const reportId = String(event.params.reportId ?? data.reportId ?? '')
  const mailSkipReason = resolveDeveloperReportMailSkipReason(data)
  if (mailSkipReason) {
    await snapshot.ref.set({ mailSkipped: mailSkipReason }, { merge: true })
    return
  }
  if (!isMailTransportConfigured(REPORT_MAIL_SMTP_URL, REPORT_MAIL_TO)) {
    logger.warn(`[DeveloperReportMail] Mail is not configured (REPORT_MAIL_SMTP_URL / REPORT_MAIL_TO). report=${reportId}`)
    await snapshot.ref.set({ mailSkipped: 'not-configured' }, { merge: true })
    return
  }
  const mail = buildDeveloperReportMail({ ...data, reportId }, {
    workspaceKey,
    projectId: process.env.GCLOUD_PROJECT ?? 'komahyouapp-prod',
    storageBucket: STORAGE_BUCKET,
  })
  // 添付画像の 1 枚目(1MB まで)をメールに付ける(オーナー決定 2026-10-22)。読めなくても本文は送る(置き場所は本文にある)。
  const mailAttachment = selectDeveloperReportMailAttachment(data.attachments)
  const mailAttachments: Array<{ filename: string; content: Buffer; contentType: string }> = []
  if (mailAttachment) {
    try {
      const [content] = await storage.bucket(STORAGE_BUCKET).file(mailAttachment.storagePath).download()
      // 添付名は利用者入力(name)でなく Storage の保存名(例 r1-img1.jpg・MIME で決めた拡張子)から作る(regression-reviewer M-4)。
      mailAttachments.push({ filename: mailAttachment.fileName, content, contentType: mailAttachment.mimeType })
    } catch (error) {
      logger.warn(`[DeveloperReportMail] Failed to load attachment for report=${reportId} path=${mailAttachment.storagePath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  try {
    const transport = createTransport(REPORT_MAIL_SMTP_URL)
    const fromAddress = REPORT_MAIL_FROM || decodeURIComponent(new URL(REPORT_MAIL_SMTP_URL).username)
    await transport.sendMail({
      from: `コマ表アプリ 要望・報告 <${fromAddress}>`,
      to: REPORT_MAIL_TO,
      subject: mail.subject,
      text: mail.text,
      ...(mailAttachments.length > 0 ? { attachments: mailAttachments } : {}),
    })
    await snapshot.ref.set({ mailSentAt: new Date().toISOString(), mailTo: REPORT_MAIL_TO, ...(mailAttachments.length > 0 ? { mailAttachmentPath: mailAttachment?.storagePath ?? '' } : {}) }, { merge: true })
    logger.info(`[DeveloperReportMail] Sent report=${reportId} to=${REPORT_MAIL_TO}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`[DeveloperReportMail] Failed report=${reportId}: ${message}`)
    await snapshot.ref.set({ mailError: message.slice(0, 500), mailErrorAt: new Date().toISOString() }, { merge: true })
  }
})

// 「質問・要望」への回答(docs/spec-developer-report.md §G-3 / §G-5・オーナー確定 2026-09-28「LINE ではなく画面で返す」)。
// 開発者だけが書ける(requireDeveloperMember)。権威は developerReports/{reportId} の回答フィールド(既存フィールドは触らない)。
// 室長の端末が読む軽量文書 classroomSnapshots/{classroomId}/reportAnswers/{reportId} へ同じ内容を写す(教室ごとのパス・INV-08)。
// 状態遷移は一方向(未回答 → 回答済み)。再回答は本文更新(revision +1)で既読を未読へ戻さない。純粋ロジックは reportAnswers.ts。
export const answerDeveloperReport = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  const parsed = normalizeAnswerDeveloperReportRequest(request.data)
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
  const { workspaceKey, reportId, answer } = parsed.value
  const memberRef = await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const reportRef = firestore.collection('workspaces').doc(workspaceKey).collection('developerReports').doc(reportId)
  try {
    // ★読み取り→書き込みを 1 トランザクションにする(regression-reviewer 指摘 2026-09-28): get と commit の間に室長が既読にすると、
    //   改訂時に古い readAt:null を書き戻して未読へ戻してしまう。トランザクション内で読んだ値で計画を作れば競合時は再実行される。
    const outcome = await firestore.runTransaction(async (tx) => {
      const reportSnapshot = await tx.get(reportRef)
      if (!reportSnapshot.exists) throw new HttpsError('not-found', 'この報告は見つかりません。')
      const reportData = (reportSnapshot.data() ?? {}) as Record<string, unknown>
      const classroomId = typeof reportData.classroomId === 'string' ? reportData.classroomId : ''
      if (!classroomId) throw new HttpsError('failed-precondition', 'この報告には教室が記録されていないため回答を返せません。')

      const answerRef = firestore.collection('workspaces').doc(workspaceKey).collection('classroomSnapshots').doc(classroomId).collection(REPORT_ANSWERS_COLLECTION).doc(reportId)
      const answerSnapshot = await tx.get(answerRef)
      const plan = planReportAnswerWrite({
        report: {
          reportId,
          classroomId,
          category: typeof reportData.category === 'string' ? reportData.category : 'bug',
          source: typeof reportData.source === 'string' ? reportData.source : '',
          note: typeof reportData.note === 'string' ? reportData.note : '',
          reportedAt: typeof reportData.reportedAt === 'string' ? reportData.reportedAt : '',
          recordedAt: typeof reportData.recordedAt === 'string' ? reportData.recordedAt : new Date().toISOString(),
          answerRevision: reportData.answerRevision,
        },
        existingAnswerDoc: answerSnapshot.exists ? (answerSnapshot.data() as Partial<ReportAnswerDoc>) : null,
        answer,
        answeredBy: memberRef.id,
        nowIso: new Date().toISOString(),
      })
      tx.set(reportRef, plan.reportUpdate, { merge: true })
      tx.set(answerRef, plan.answerDoc, { merge: true })
      return { classroomId, plan }
    })
    logger.info(`[DeveloperReport] Answered report=${reportId} classroom=${outcome.classroomId} revision=${outcome.plan.reportUpdate.answerRevision} isRevision=${outcome.plan.isRevision}`)
    return { reportId, classroomId: outcome.classroomId, answeredAt: outcome.plan.reportUpdate.answeredAt, answerRevision: outcome.plan.reportUpdate.answerRevision, isRevision: outcome.plan.isRevision }
  } catch (error) {
    // 想定外の例外は原因文つきで返す(画面に INTERNAL しか出ないと調べられない・CLAUDE.md 2026-09-12 の教訓)。
    if (error instanceof HttpsError) throw error
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`[DeveloperReport] answerDeveloperReport failed report=${reportId}: ${message}`)
    throw new HttpsError('internal', `回答を保存できませんでした: ${message.slice(0, 300)}`)
  }
})

// 室長が回答を「確認しました」(既読)。既読はサーバーが持ち、端末をまたいで同じ状態になる(localStorage を使わない)。
// 対象は必ず「その教室の」reportAnswers(パスで教室分離。他教室の ID を渡しても存在しないので何もしない)。
export const markReportAnswersRead = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  const parsed = normalizeMarkReportAnswersReadRequest(request.data)
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
  const { workspaceKey, classroomId, reportIds } = parsed.value
  await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)

  try {
    const collection = firestore.collection('workspaces').doc(workspaceKey).collection('classroomSnapshots').doc(classroomId).collection(REPORT_ANSWERS_COLLECTION)
    const snapshots = await firestore.getAll(...reportIds.map((reportId) => collection.doc(reportId)))
    const writes = resolveReportAnswerReadWrites(
      snapshots.map((snapshot) => ({
        id: snapshot.id,
        exists: snapshot.exists,
        classroomId: snapshot.data()?.classroomId,
        answeredAt: snapshot.data()?.answeredAt,
        readAt: snapshot.data()?.readAt,
      })),
      { classroomId, nowIso: new Date().toISOString() },
    )
    if (writes.length > 0) {
      const batch = firestore.batch()
      for (const write of writes) batch.update(collection.doc(write.id), write.update)
      await batch.commit()
    }
    logger.info('[markReportAnswersRead] done', { classroomId, requested: reportIds.length, updated: writes.length })
    return { updated: writes.length }
  } catch (error) {
    if (error instanceof HttpsError) throw error
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`[markReportAnswersRead] failed classroom=${classroomId}: ${message}`)
    throw new HttpsError('internal', `既読を記録できませんでした: ${message.slice(0, 300)}`)
  }
})

// 開発者の「解決済み」(オーナー指示 2026-09-28「LINE で対応済みの質問を対応完了とわかるように。室長側には非表示でOK」)。
// developerReports/{reportId} の resolvedAt / resolvedBy だけを書く(開発者のみ read)。室長側の reportAnswers には写さない
// (室長には見せない・未読バッジも変えない)。未解決に戻す(resolved: false)も同じ callable。純粋ロジックは reportAnswers.ts。
export const resolveDeveloperReport = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  const parsed = normalizeResolveDeveloperReportRequest(request.data)
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
  const { workspaceKey, reportId, resolved } = parsed.value
  const memberRef = await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const reportRef = firestore.collection('workspaces').doc(workspaceKey).collection('developerReports').doc(reportId)
  try {
    const reportSnapshot = await reportRef.get()
    if (!reportSnapshot.exists) throw new HttpsError('not-found', 'この報告は見つかりません。')
    const update = planReportResolveWrite({ resolved, resolvedBy: memberRef.id, nowIso: new Date().toISOString() })
    await reportRef.set(update, { merge: true })
    logger.info(`[DeveloperReport] Resolve report=${reportId} resolved=${resolved}`)
    return { reportId, resolved, resolvedAt: update.resolvedAt }
  } catch (error) {
    if (error instanceof HttpsError) throw error
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`[DeveloperReport] resolveDeveloperReport failed report=${reportId}: ${message}`)
    throw new HttpsError('internal', `解決済みの印を保存できませんでした: ${message.slice(0, 300)}`)
  }
})

/**
 * 開発ダッシュボードの「Issue を閉じる」(2026-11-03 オーナー指示・確認リスト v1.5.672 d-5)。開発者だけ。
 * このアプリのリポジトリの Issue を GitHub API で閉じる(PR は断る)。Firestore には書かない。トークンは runtime env の ISSUE_CLOSE_TOKEN。
 */
export const closeGitHubIssue = onCall({ invoker: 'public', timeoutSeconds: 30 }, async (request) => {
  const parsed = normalizeCloseGitHubIssueRequest(request.data)
  if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
  const { workspaceKey, issueNumber, reason } = parsed.value
  const memberRef = await requireDeveloperMember(request.auth?.uid, workspaceKey)
  const token = readGitHubIssueCloseToken(process.env)
  if (!token) throw new HttpsError('failed-precondition', GITHUB_ISSUE_CLOSE_TOKEN_MISSING_MESSAGE, { reason: 'token-missing' })
  try {
    const getRequest = buildGetIssueRequest(token, issueNumber)
    const getResponse = await fetch(getRequest.url, getRequest.init)
    const check = interpretGetIssueResponse(getResponse.status, await getResponse.json().catch(() => null))
    if (check.action === 'reject') throw new HttpsError(check.code, check.message)
    if (check.action === 'already-closed') return { issueNumber, closed: true, alreadyClosed: true, closedAt: '' }
    const closeRequest = buildCloseIssueRequest(token, issueNumber, reason)
    const closeResponse = await fetch(closeRequest.url, closeRequest.init)
    const result = interpretCloseIssueResponse(closeResponse.status, await closeResponse.json().catch(() => null))
    if (!result.ok) throw new HttpsError(result.code, result.message)
    logger.info(`[DeveloperDashboard] Closed issue #${issueNumber} reason=${reason} by=${memberRef.id}`)
    return { issueNumber, closed: true, alreadyClosed: false, closedAt: result.closedAt }
  } catch (error) {
    if (error instanceof HttpsError) throw error
    const message = error instanceof Error ? error.message : String(error)
    logger.error(`[DeveloperDashboard] closeGitHubIssue failed issue=#${issueNumber}: ${message}`)
    throw new HttpsError('internal', `Issue を閉じられませんでした: ${message.slice(0, 300)}`)
  }
})

export const deleteWorkspaceClassroom = onCall({ invoker: 'public' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const classroomCount = await countClassrooms(workspaceKey)
  if (classroomCount <= 1) {
    throw new HttpsError('failed-precondition', '最後の1教室は削除できません。')
  }

  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const classroomRef = workspaceRef.collection('classrooms').doc(classroomId)
  const snapshotRef = workspaceRef.collection('classroomSnapshots').doc(classroomId)
  const classroomSnapshot = await classroomRef.get()
  if (!classroomSnapshot.exists) {
    throw new HttpsError('not-found', '対象の教室が見つかりません。')
  }

  const managerUserId = readString(classroomSnapshot.get('managerUserId') ?? '', 'managerUserId')
  const batch = firestore.batch()
  batch.delete(classroomRef)
  batch.delete(snapshotRef)
  batch.delete(workspaceRef.collection('members').doc(managerUserId))
  await batch.commit()

  await auth.deleteUser(managerUserId).catch(() => undefined)

  return {
    classroomId,
    managerUserId,
    deletedAt: new Date().toISOString(),
  }
})

/** 知らない形式(将来の版)の要約は、どの読み手も進まない(空や一部の JSON を返さない・fail-closed)。 */
function throwUnknownBackupLayout(): never {
  throw new HttpsError('failed-precondition', 'このバックアップの形式はこの版では読めません。画面を再読み込みしてから、もう一度お試しください。', { reason: 'unknown-layout' })
}

/** 旧形式(全体 1 本)の読み手は、要約が旧形式のときだけ進む。教室別形式の時点を古い画面から開いたら再読み込みを促す(AC-B11)。 */
function assertLegacyBackupLayout(summary: WorkspaceAutoBackupSummaryDoc) {
  const layout = resolveWorkspaceBackupSummaryLayout(summary)
  if (layout === 'legacy') return
  if (layout === WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM) {
    throw new HttpsError('failed-precondition', 'この時点は新しい形式のバックアップです。画面を再読み込みしてから、もう一度お試しください。', { reason: 'per-classroom-layout' })
  }
  throwUnknownBackupLayout()
}

/** 教室 ID・時点キー・会社キーの文字種検査(パスを組み立てる前・Storage を読む前・AC-B5・INV-08)。違反は invalid-argument。 */
function assertSafeBackupPathArguments(params: { workspaceKey: string; backupDateKey: string; classroomId?: string }) {
  try {
    assertSafeWorkspaceBackupWorkspaceKey(params.workspaceKey)
    assertSafeWorkspaceBackupDateKey(params.backupDateKey)
    if (params.classroomId !== undefined) assertSafeWorkspaceBackupClassroomId(params.classroomId)
  } catch (error) {
    if (isWorkspaceBackupLayoutError(error)) throw new HttpsError('invalid-argument', '指定の形式が不正です。', { reason: error.reason })
    throw error
  }
}

/** 教室別形式の時点の目次(index.json)を Storage から読んで検査する(会社・時点の照合つき・§10-5)。 */
async function readWorkspaceBackupIndex(workspaceKey: string, backupDateKey: string) {
  const indexPath = buildWorkspaceBackupIndexStoragePath(workspaceKey, backupDateKey)
  const file = storage.bucket(STORAGE_BUCKET).file(indexPath)
  const [exists] = await file.exists()
  if (!exists) {
    // 室長の自教室復元の画面にも出る文言なので Storage のパスは出さない(ログだけ・regression-reviewer 低-5)。
    logger.warn(`readWorkspaceBackupIndex: index not found at ${indexPath}`)
    throw new HttpsError('not-found', '指定したサーバーバックアップが見つかりません。')
  }
  const [content] = await file.download()
  try {
    return validateWorkspaceBackupIndex(JSON.parse(content.toString('utf8')), { workspaceKey, backupDateKey })
  } catch (error) {
    logger.error(`readWorkspaceBackupIndex: invalid index at ${indexPath}`, error)
    throw new HttpsError('failed-precondition', 'このバックアップの目次を読めませんでした。開発者へご連絡ください。', { reason: 'invalid-backup-index', detail: error instanceof Error ? error.message : String(error) })
  }
}

/**
 * 教室別形式の時点から 1 教室を返す(室長の自教室復元・Feature B・開発者の全体復元の教室ごとの取得・§10-5)。
 *  - 目次でその教室が無い(組み立てられなかった・書けなかった)→ 旧形式と同じ not-found。
 *  - ★その教室のファイル**だけ**を読む(ほかの教室のファイルは開かない・AC-B4)。読んだあと backupFile と中身の教室 ID を要求と照合する(AC-B6)。
 * 応答の形は旧形式と同じ(classroomId・classroomName・savedAt・dataGzipBase64)。
 */
async function downloadClassroomFromPerClassroomBackup(params: { workspaceKey: string; backupDateKey: string; classroomId: string }) {
  const { workspaceKey, backupDateKey, classroomId } = params
  const index = await readWorkspaceBackupIndex(workspaceKey, backupDateKey)
  const indexEntry = index.classrooms.find((entry) => entry.id === classroomId)
  if (!indexEntry) {
    throw new HttpsError('not-found', 'バックアップ内に該当教室のデータが見つかりません。')
  }
  const classroomPath = buildWorkspaceBackupClassroomStoragePath(workspaceKey, backupDateKey, classroomId)
  const file = storage.bucket(STORAGE_BUCKET).file(classroomPath)
  const [exists] = await file.exists()
  if (!exists) {
    logger.warn(`downloadClassroomFromPerClassroomBackup: classroom file not found at ${classroomPath}`)
    throw new HttpsError('not-found', 'バックアップ内に該当教室のデータが見つかりません。')
  }
  const [content] = await file.download()
  let classroomFile: ReturnType<typeof validateWorkspaceBackupClassroomFile>
  try {
    const json = gunzipSync(content).toString('utf8')
    // 目次の sha256 と照合する(同じ 15 分枠で 2 回書かれて目次とファイルがずれた・途中で壊れた、を見分ける・regression-reviewer 低-3)。
    const sha256 = createHash('sha256').update(json, 'utf8').digest('hex')
    if (sha256 !== indexEntry.sha256) throw new Error(`sha256 が目次と一致しない(index=${indexEntry.sha256.slice(0, 12)}… file=${sha256.slice(0, 12)}…)`)
    classroomFile = validateWorkspaceBackupClassroomFile(JSON.parse(json), { workspaceKey, backupDateKey, classroomId })
  } catch (error) {
    logger.error(`downloadClassroomFromPerClassroomBackup: invalid classroom file at ${classroomPath}`, error)
    throw new HttpsError('failed-precondition', 'バックアップの教室ファイルを読めませんでした(別の教室のファイルか、壊れています)。開発者へご連絡ください。', { reason: 'invalid-classroom-file', detail: error instanceof Error ? error.message : String(error) })
  }
  const classroom = classroomFile.classrooms[0]
  // 1教室分でも数MBになりうるため、callable の応答上限(約10MB)対策で gzip+base64 で返す(旧形式と同じ)。
  const dataGzipBase64 = gzipSync(Buffer.from(JSON.stringify(classroom.data), 'utf8')).toString('base64')
  return {
    classroomId: classroom.id,
    classroomName: classroom.name,
    savedAt: classroomFile.savedAt,
    dataGzipBase64,
  }
}

export const downloadServerAutoBackup = onCall({ invoker: 'public', timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const backupDateKey = readString(rawData.backupDateKey, 'backupDateKey')
  const purpose = readBackupDownloadPurpose(rawData.purpose)

  logger.info(`downloadServerAutoBackup: workspaceKey=${workspaceKey}, backupDateKey=${backupDateKey}, purpose=${purpose}`)

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const summarySnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('workspaceAutoBackupSummaries').doc(backupDateKey).get()
  if (!summarySnapshot.exists) {
    throw new HttpsError('not-found', `指定したサーバーバックアップが見つかりません。(${backupDateKey})`)
  }
  const summary = summarySnapshot.data() as WorkspaceAutoBackupSummaryDoc
  // 旧形式(全体 1 本)の読み手。教室別形式の時点は prepareServerAutoBackupRestore ＋ 教室ごとの取得で読む(§10-5)。
  assertLegacyBackupLayout(summary)
  const storagePath = typeof summary.storagePath === 'string' && summary.storagePath.trim()
    ? summary.storagePath
    : buildWorkspaceAutoBackupStoragePath(workspaceKey, backupDateKey, summary.backupKind === 'hourly' ? 'hourly' : 'daily')
  const bucket = storage.bucket(STORAGE_BUCKET)
  const file = bucket.file(storagePath)
  const [exists] = await file.exists()
  if (!exists) {
    logger.warn(`downloadServerAutoBackup: file not found at ${storagePath}`)
    throw new HttpsError('not-found', `指定したサーバーバックアップが見つかりません。(${storagePath})`)
  }

  // 復元前の安全な控えは復元のときだけ(ローカル同期フォルダの経路では書かない・Q8・AC-B17)。
  if (purpose === 'restore') {
    try {
      await writeWorkspaceIncidentBackup(workspaceKey, `pre-restore-workspace-${backupDateKey}`)
    } catch (error) {
      // 分割形式の教室を組み立てられず安全な控えを作れない → 復元を進めない(INV-14・M-1)。原因は builder が通知済み。
      throw new HttpsError('failed-precondition', '復元前の安全な控えを作れないため、復元を進められません。開発者へご連絡ください。', { reason: 'incident-backup-assembly-failed', detail: describeSnapshotAssemblyFailure(error) })
    }
  }

  const [content] = await file.download()
  // ワークスペースバックアップは数十 MB に達する。Firebase callable のレスポンス上限(約10MB)を
  // 超えると `internal` で失敗するため、gzip+base64 で圧縮して返す(クライアントが展開する)。
  const compressed = gzipSync(content)
  logger.info(`downloadServerAutoBackup: downloaded ${content.length} bytes, compressed to ${compressed.length} bytes from ${storagePath}`)
  return { snapshotGzipBase64: compressed.toString('base64') }
})

/**
 * 教室別形式の時点(§10-5)の開発者の全体復元・ローカル同期の準備。復元('restore')なら復元前の控え(全教室ぶん・教室別)を先に書き、
 * 時点の目次(教室の並びと項目・users・欠けた教室)を返す。クライアントは教室ごとに downloadClassroomFromServerAutoBackup を呼んで
 * 全体(WorkspaceSnapshot)を組み立て、今までと同じ教室選択モーダルへ渡す(全体を 1 本で返さない = メモリを教室数に比例させない・AC-B18)。
 * 旧形式の時点は従来の downloadServerAutoBackup(こちらは failed-precondition で知らせる)。
 */
export const prepareServerAutoBackupRestore = onCall({ invoker: 'public', timeoutSeconds: 300, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const backupDateKey = readString(rawData.backupDateKey, 'backupDateKey')
  const purpose = readBackupDownloadPurpose(rawData.purpose)
  assertSafeBackupPathArguments({ workspaceKey, backupDateKey })

  logger.info(`prepareServerAutoBackupRestore: workspaceKey=${workspaceKey}, backupDateKey=${backupDateKey}, purpose=${purpose}`)

  await requireDeveloperMember(request.auth?.uid, workspaceKey)

  const summarySnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('workspaceAutoBackupSummaries').doc(backupDateKey).get()
  if (!summarySnapshot.exists) {
    throw new HttpsError('not-found', `指定したサーバーバックアップが見つかりません。(${backupDateKey})`)
  }
  const layout = resolveWorkspaceBackupSummaryLayout(summarySnapshot.data())
  if (layout === 'legacy') {
    throw new HttpsError('failed-precondition', 'この時点は従来の形式のバックアップです。', { reason: 'legacy-layout' })
  }
  if (layout !== WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM) throwUnknownBackupLayout()

  const index = await readWorkspaceBackupIndex(workspaceKey, backupDateKey)

  // 復元前の安全な控えは復元のときだけ(ローカル同期フォルダの経路では書かない・Q8・AC-B17)。
  if (purpose === 'restore') {
    try {
      await writeWorkspaceIncidentBackup(workspaceKey, `pre-restore-workspace-${backupDateKey}`)
    } catch (error) {
      throw new HttpsError('failed-precondition', '復元前の安全な控えを作れないため、復元を進められません。開発者へご連絡ください。', { reason: 'incident-backup-assembly-failed', detail: describeSnapshotAssemblyFailure(error) })
    }
  }

  return { layout, index }
})

// 検証用(サンドボックス)教室の判定は ./developmentClassroomIdentity(登録台帳の複製を読む薄いラッパ)。
// 判定は (workspaceKey, classroomId) の完全一致。教室名は見ない(2026-09-16・docs/spec-multi-tenant.md)。

// 「他教室のバックアップを検証用教室(開発用教室・テスト教室)へ読み込む(Feature B)」のアクセス判定。
// 許可: 開発者、または【検証用教室の室長】(サンドボックスのため任意教室を読み込める)。
async function resolveDevelopmentBackupAccess(authUid: string | undefined, workspaceKey: string) {
  if (!authUid) throw new HttpsError('unauthenticated', 'ログインしてください。')
  const memberSnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(authUid).get()
  if (!memberSnapshot.exists) throw new HttpsError('permission-denied', 'この教室を利用する権限がありません。')
  const member = memberSnapshot.data() as FirebaseWorkspaceMemberDoc
  // 判定は純関数(./developmentBackupAccess・2026-12-14 切り出し)。member と同じ会社(workspaceKey)の台帳で引く。
  // 教室名は判定に使わないので、教室 doc は読まない(登録台帳に (workspaceKey, 教室ID) があるかだけ)。
  const decision = resolveDevelopmentBackupAccessDecision(workspaceKey, member)
  if (decision.allowed && decision.isDeveloper) return { member, isDeveloper: true as const }
  if (decision.allowed) return { member, isDeveloper: false as const, developmentClassroomId: decision.developmentClassroomId }
  throw new HttpsError('permission-denied', 'この操作には開発者または検証用教室(開発用教室・テスト教室)の権限が必要です。')
}

// Feature B のピッカー用: 利用可能なバックアップ一覧と、読み込み元として選べる教室(id+名前)を返す。
// 検証用教室(開発用教室・テスト教室)の室長でも直接 Firestore を読まずに済むよう、サーバー(admin権限)でまとめて返す。
export const listDevelopmentClassroomBackupSources = onCall({ invoker: 'public', timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  await resolveDevelopmentBackupAccess(request.auth?.uid, workspaceKey)

  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const [summariesSnapshot, classroomsSnapshot] = await Promise.all([
    workspaceRef.collection('workspaceAutoBackupSummaries').orderBy('savedAt', 'desc').limit(200).get(),
    workspaceRef.collection('classrooms').get(),
  ])

  const backups = summariesSnapshot.docs.map((entry) => {
    const data = entry.data() as WorkspaceAutoBackupSummaryDoc
    return {
      backupDateKey: String(data.backupDateKey ?? entry.id),
      backupKind: resolveBackupKindFromSummary(data.backupKind, entry.id),
      displayLabel: String(data.displayLabel ?? data.backupDateKey ?? entry.id),
      savedAt: String(data.savedAt ?? ''),
      sourceSavedAt: String(data.sourceSavedAt ?? ''),
    }
  })

  // 読み込み元候補は検証用教室(開発用教室・テスト教室)を除いた全教室。サンドボックス同士のコピーはしない。
  const classrooms = selectDevelopmentBackupSourceClassrooms(workspaceKey, classroomsSnapshot.docs
    .map((entry) => ({ id: entry.id, name: (entry.data() as FirebaseClassroomDoc).name ?? entry.id })))

  return { backups, classrooms }
})

export const downloadClassroomFromServerAutoBackup = onCall({ invoker: 'public', timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  const backupDateKey = readString(rawData.backupDateKey, 'backupDateKey')
  const classroomId = readString(rawData.classroomId, 'classroomId')
  // 文字種検査はパスを組み立てる前・Storage を読む前(`/`・`..`・許可外の文字は invalid-argument・AC-B5・INV-08)。
  assertSafeBackupPathArguments({ workspaceKey, backupDateKey, classroomId })

  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'ログインしてください。')
  }

  const memberRef = firestore.collection('workspaces').doc(workspaceKey).collection('members').doc(request.auth.uid)
  const memberSnapshot = await memberRef.get()
  if (!memberSnapshot.exists) {
    throw new HttpsError('permission-denied', 'この教室を利用する権限がありません。')
  }

  // 許可: 開発者 / 自分の担当教室 / 検証用教室(開発用教室・テスト教室)の室長(任意教室を自教室へ読み込むため)。
  // 判定は純関数(./developmentBackupAccess・2026-12-14 切り出し)。member と同じ会社(workspaceKey)の台帳で引く。
  const member = memberSnapshot.data() as FirebaseWorkspaceMemberDoc | undefined
  if (!canDownloadClassroomServerBackup({ workspaceKey, member, classroomId })) {
    throw new HttpsError('permission-denied', 'この教室のバックアップにアクセスする権限がありません。')
  }

  const summarySnapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('workspaceAutoBackupSummaries').doc(backupDateKey).get()
  if (!summarySnapshot.exists) {
    throw new HttpsError('not-found', '指定したサーバーバックアップが見つかりません。')
  }
  const summary = summarySnapshot.data() as WorkspaceAutoBackupSummaryDoc
  // 形式は要約の layout で読み分ける(§10-5)。教室別形式はその教室のファイルだけを読む。知らない形式は進まない。
  const layout = resolveWorkspaceBackupSummaryLayout(summary)
  if (layout === WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM) {
    return downloadClassroomFromPerClassroomBackup({ workspaceKey, backupDateKey, classroomId })
  }
  if (layout !== 'legacy') throwUnknownBackupLayout()
  const storagePath = typeof summary.storagePath === 'string' && summary.storagePath.trim()
    ? summary.storagePath
    : buildWorkspaceAutoBackupStoragePath(workspaceKey, backupDateKey, summary.backupKind === 'hourly' ? 'hourly' : 'daily')
  const bucket = storage.bucket(STORAGE_BUCKET)
  const file = bucket.file(storagePath)
  const [exists] = await file.exists()
  if (!exists) {
    throw new HttpsError('not-found', '指定したサーバーバックアップが見つかりません。')
  }

  const [content] = await file.download()
  const snapshot = JSON.parse(content.toString('utf-8')) as WorkspaceSnapshot
  const classroom = snapshot.classrooms?.find((c) => c.id === classroomId)
  if (!classroom) {
    throw new HttpsError('not-found', 'バックアップ内に該当教室のデータが見つかりません。')
  }

  // 1教室分でも数MBになりうるため、callable の応答上限(約10MB)対策で gzip+base64 で返す。
  const dataGzipBase64 = gzipSync(Buffer.from(JSON.stringify(classroom.data), 'utf8')).toString('base64')
  return {
    classroomId: classroom.id,
    classroomName: classroom.name,
    savedAt: snapshot.savedAt,
    dataGzipBase64,
  }
})

export const mirrorLatestClassroomRollback = onDocumentWritten({
  document: 'workspaces/{workspaceKey}/classroomSnapshots/{classroomId}',
  timeoutSeconds: 120,
  memory: '512MiB',
}, async (event) => {
  const beforeSnapshot = event.data?.before.data() as FirebaseClassroomSnapshotDoc | undefined
  const afterSnapshot = event.data?.after.data() as FirebaseClassroomSnapshotDoc | undefined
  // 分割形式の目次なら部品(snapshotParts)を読む必要があるので、目次文書の参照を渡す(before / after は同じパス)。
  const snapshotRef = firestore.collection('workspaces').doc(event.params.workspaceKey).collection('classroomSnapshots').doc(event.params.classroomId)

  // ★順序(regression-reviewer M-5): 直前ロールバック(手動復旧の最後の砦)を**先に**書く。版履歴を先に待つと、版履歴が
  //   時間切れ・OOM で止まったとき直前ロールバックまで書かれない。直前ロールバックの失敗は従来どおり最後に投げ直す。
  let rollbackError: unknown = null
  if (beforeSnapshot) {
    try {
      await writeLatestClassroomRollback({
        workspaceKey: event.params.workspaceKey,
        classroomId: event.params.classroomId,
        snapshotRef,
        beforeSnapshot,
        afterSnapshot,
      })
    } catch (error) {
      logger.error(`[LatestRollback] Failed to mirror previous classroom snapshot: workspace=${event.params.workspaceKey}, classroom=${event.params.classroomId}`, error)
      rollbackError = error
    }
  }

  // 保存ごとの教室版履歴(案 1・2026-10-22)。新しい版があれば追記する。失敗はログだけ(直前ロールバックを巻き添えにしない)。
  // 初回保存(before なし)も 1 本目として残す。
  if (afterSnapshot) {
    try {
      await writeClassroomSaveHistory({
        workspaceKey: event.params.workspaceKey,
        classroomId: event.params.classroomId,
        snapshotRef,
        beforeSnapshot,
        afterSnapshot,
      })
    } catch (error) {
      logger.error(`[SaveHistory] Failed to write classroom save history: workspace=${event.params.workspaceKey}, classroom=${event.params.classroomId}`, error)
    }
  }

  if (rollbackError) throw rollbackError
})

// 旧「直前のFirebase保存へ戻す」ダウンロード callable(downloadLatestClassroomRollback)は
// クライアント参照0件のデッドコードとして撤去済み(2026-07-04・仕様監査 領域2 補足)。
// 書き込み側 mirrorLatestClassroomRollback とヘルパー(writeLatestClassroomRollback 等)は
// Storage への直前保存ミラー(手動復旧の最後の砦)として維持する。

// 2026-07-10 オーナー確定: 生成は15分毎(quarterHourly)の1本のみに一本化。旧・毎時生成
// (createWorkspaceServerHourlyBackups)と日次生成(createWorkspaceServerAutoBackups)の
// スケジュール関数は廃止した(保持は shouldKeepWorkspaceAutoBackup によるプルーン時の間引きへ移行)。

// 2026-07-09: 初回デプロイ時に cloudscheduler.jobs.update の403でスケジューラー紐付けだけ失敗し、
// 関数はACTIVEだがトリガー無しの状態で取り残された(権限付与後の再デプロイが「変更なし」でスキップされたため)。
// このコメントは再デプロイを強制してスケジューラージョブを作り直すための実質的な差分。
// 2026-10-22: 別会社 10 教室の追加(合計 15 教室前後)に備えて 300 秒/1GiB → 540 秒/2GiB へ増強
// (spec-multi-tenant §7-16「15 教室前後で枠切れ」の見込み。全 workspace を 1 回の実行で直列に回すため、
//  教室数に比例して時間とメモリが伸びる)。恒久対策の「会社(workspace)ごとの分割実行」は別 Issue(§1 の計画)。
export const createWorkspaceServerQuarterHourlyBackups = onSchedule({
  schedule: WORKSPACE_QUARTER_HOURLY_AUTO_BACKUP_SCHEDULE,
  timeZone: WORKSPACE_AUTO_BACKUP_TIME_ZONE,
  timeoutSeconds: 540,
  memory: '2GiB',
}, async () => {
  // 静音時間帯(JST 3:15〜8:45)は取得をスキップして回数を抑える(3:00の日次アンカーは取得する)。
  // 手動トリガー(triggerWorkspaceServerAutoBackup)はこのスキップの対象外(オーナーが明示実行するため)。
  const now = new Date()
  if (isWorkspaceAutoBackupSkippedAt(now)) {
    logger.info(`[AutoBackup] Skipped quarterHourly run (quiet hours JST): ${now.toISOString()}`)
    return
  }
  await runWorkspaceServerAutoBackup('quarterHourly')
})

// A4: 保存ごとに増える saveAttempts(冪等保存の重複防止記録)を定期的に掃除する。
// saveAttempts は保存リクエストの再送(ネットワーク再試行)を見分けるための一時記録で、
// 数十日後の saveId が再送されることはないため、保持期間を過ぎたものは削除して無限増加を防ぐ。
// 削除対象は classroomSnapshots/{id}/saveAttempts のみ。スナップショット本体・バックアップ・
// 版数(version はメインdoc)には一切触れない。
const SAVE_ATTEMPT_RETENTION_DAYS = Math.max(7, Math.trunc(Number(process.env.SAVE_ATTEMPT_RETENTION_DAYS)) || 30)
const SAVE_ATTEMPT_CLEANUP_SCHEDULE = process.env.SAVE_ATTEMPT_CLEANUP_SCHEDULE ?? '30 3 * * *'
// ★2026-09-04 撤去: 旧 SAVE_ATTEMPT_CLEANUP_BATCH_LIMIT = 300(WriteBatch で一括削除)。
// 1件最大 1MiB の saveAttempts では Firestore のトランザクション上限 10MiB を超えて毎晩失敗していた。
// 削除は retentionCleanup.ts の予算に従う個別 delete へ移行済み。定数を復活させてバッチへ戻さないこと。
// 操作ログの保持期間。オーナー確定(2026-09-04)で **1 年**(年度をまたいで遡れること)。
// saveAttempts(30日)より長いのは、こちらが「いつ誰が消したか」の監査記録で、後から問い合わせが来るため。
const OPERATION_EVENT_RETENTION_DAYS = Math.max(30, Math.trunc(Number(process.env.OPERATION_EVENT_RETENTION_DAYS)) || 365)
// 生徒授業台帳の保持期間。「1年分を振り返れる」(オーナー指示 2026-09-04)を年度末でも満たすよう **2 年**。
const LESSON_LEDGER_RETENTION_DAYS = Math.max(400, Math.trunc(Number(process.env.LESSON_LEDGER_RETENTION_DAYS)) || 730)
// 保存に相乗りした操作痕跡(operationTraces・2026-10-22 案 2)。版履歴(classroom-save-history)と同じ 90 日。
const OPERATION_TRACE_RETENTION_DAYS = Math.max(7, Math.trunc(Number(process.env.OPERATION_TRACE_RETENTION_DAYS)) || 90)
// 保護者からの連絡(classroomSnapshots/{id}/parentMessages)の保持期間。docs/spec-parent-portal.md §E-2 で **365 日**。
// 下限 30 日は「室長が未確認のまま消える」事故を env の打ち間違いで起こさないため。
const PARENT_MESSAGE_RETENTION_DAYS = Math.max(30, Math.trunc(Number(process.env.PARENT_MESSAGE_RETENTION_DAYS)) || 365)
// 保護者連絡の回数制限カウンタ(parentPortalRateLimits)の保持期間。日・時単位のキーなので 7 日で十分(同 §E-1)。
const PARENT_PORTAL_RATE_LIMIT_RETENTION_DAYS = Math.max(1, Math.trunc(Number(process.env.PARENT_PORTAL_RATE_LIMIT_RETENTION_DAYS)) || 7)

// 復元前スナップショットの間引きを「消さずに件数だけ数える」空実行にするフラグ。
// ★本番初回は 3,978 本 = 46.8GB を不可逆に消すことになるため、まず dry-run で
//   実データの件数・日付分布をログで実測してから本番有効化する(safe-release / 事故対応の事前実測)。
const INCIDENT_BACKUP_PRUNE_DRY_RUN = (process.env.INCIDENT_BACKUP_PRUNE_DRY_RUN ?? '').trim() === '1'

// 保持期間を過ぎた文書を「1件ずつの delete」で消す。WriteBatch(トランザクション)は使わない。
// ★回帰防止(2026-09-04): 旧実装は 300 件を WriteBatch でまとめて削除しており、2026-06-03 以前に書かれた
// 巨大な saveAttempts(1件最大 1MiB)で Firestore のトランザクション上限 10MiB を超え、
// `3 INVALID_ARGUMENT: Transaction too big` で毎晩失敗していた(30日保持が事実上無効・17,519件滞留)。
// 掃除は冪等なので原子性は不要。バッチへ戻すとこの障害が再発する(retentionCleanup.ts の説明を参照)。
//
// ★.select() は必須: 削除に本文は要らないのに、200件 × 最大 1MiB を読むと memory:512MiB の関数が
// OOM で落ちて「エラー名が変わっただけの停滞」になる。射影を外さないこと。
async function deleteExpiredDocuments(params: {
  collection: FirebaseFirestore.CollectionReference
  timestampField: string
  cutoffIso: string
  startedAtMs: number
}) {
  return runBudgetedDeletionSweep<FirebaseFirestore.DocumentReference>({
    // 削除すると次回のクエリ結果から外れるので、毎回同じ条件で引き直せば先へ進む(pageToken 不要)。
    // ページが満杯だった = まだ残っている、という印だけを返す。
    loadPage: async () => {
      const page = await params.collection
        .where(params.timestampField, '<', params.cutoffIso)
        .limit(RETENTION_CLEANUP_PAGE_LIMIT)
        .select()
        .get()
      return {
        items: page.docs.map((doc) => doc.ref),
        nextPageToken: page.size >= RETENTION_CLEANUP_PAGE_LIMIT ? 'more' : undefined,
      }
    },
    deleteItem: async (ref) => {
      try {
        await ref.delete()
        return true
      } catch (error) {
        logger.warn(`[RetentionCleanup] Failed to delete ${ref.path}: ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
    },
    startedAtMs: params.startedAtMs,
    timeBudgetMs: RETENTION_CLEANUP_TIME_BUDGET_MS,
  })
}

// 復元前セーフティスナップショット(workspace-incident-backups/)の間引き。
// ★2026-09-04: このプレフィックスにはこれまで自動削除が無く、本番に 3,978 本 = 46.8GB が残置されていた。
// 作成時刻は GCS のオブジェクト metadata(timeCreated)を正とする(ファイル名の解析に頼らない)。
// ★Firestore 巡回とは**独立した時間予算**を持ち、かつ Firestore 巡回より**先**に走らせる。
//   予算を共有して後ろに置くと、Firestore 側が時間を使い切った晩は1ページだけ見て打ち切り、
//   翌晩もまた1ページ目から読み直すため、滞留分が永久に減らない。
type IncidentBackupFile = { name: string; metadata?: { timeCreated?: string }; delete: () => Promise<unknown> }

async function pruneWorkspaceIncidentBackups(nowMs: number) {
  const bucket = storage.bucket(STORAGE_BUCKET)

  return runBudgetedDeletionSweep<IncidentBackupFile>({
    loadPage: async (pageToken) => {
      const [files, nextQuery] = await bucket.getFiles({
        prefix: `${WORKSPACE_INCIDENT_BACKUP_PREFIX}/`,
        maxResults: RETENTION_CLEANUP_PAGE_LIMIT,
        autoPaginate: false,
        pageToken,
      }) as unknown as [IncidentBackupFile[], { pageToken?: string } | null]

      // 保持対象はここで除外する。作成時刻が読めないもの・未来日時は shouldKeep 側で必ず残る。
      const expired = files.filter((file) => !shouldKeepWorkspaceIncidentBackup({
        createdAtMs: Date.parse(file.metadata?.timeCreated ?? '') || 0,
        nowMs,
      }))
      return { items: expired, nextPageToken: nextQuery?.pageToken }
    },
    deleteItem: async (file) => {
      if (INCIDENT_BACKUP_PRUNE_DRY_RUN) {
        logger.info(`[IncidentBackupPrune][dry-run] would delete ${file.name} (timeCreated=${file.metadata?.timeCreated ?? 'unknown'})`)
        return true
      }
      try {
        await file.delete()
        return true
      } catch (error) {
        logger.warn(`[IncidentBackupPrune] Failed to delete ${file.name}: ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
    },
    startedAtMs: nowMs,
    timeBudgetMs: INCIDENT_BACKUP_PRUNE_TIME_BUDGET_MS,
  })
}

// 保存ごとの教室版履歴(classroom-save-history/・保持 90 日・2026-10-22 案 1)の間引き。
// incident backup と同じ作法(作成時刻は GCS の timeCreated を正とし、読めないものは残す・独立した時間予算)。
async function pruneClassroomSaveHistory(nowMs: number) {
  const bucket = storage.bucket(STORAGE_BUCKET)

  return runBudgetedDeletionSweep<IncidentBackupFile>({
    loadPage: async (pageToken) => {
      const [files, nextQuery] = await bucket.getFiles({
        prefix: `${CLASSROOM_SAVE_HISTORY_PREFIX}/`,
        maxResults: CLASSROOM_SAVE_HISTORY_PRUNE_PAGE_LIMIT,
        autoPaginate: false,
        pageToken,
      }) as unknown as [IncidentBackupFile[], { pageToken?: string } | null]

      const expired = files.filter((file) => !shouldKeepClassroomSaveHistory({
        createdAtMs: Date.parse(file.metadata?.timeCreated ?? '') || 0,
        nowMs,
      }))
      return { items: expired, nextPageToken: nextQuery?.pageToken }
    },
    deleteItem: async (file) => {
      try {
        await file.delete()
        return true
      } catch (error) {
        logger.warn(`[SaveHistoryPrune] Failed to delete ${file.name}: ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
    },
    startedAtMs: nowMs,
    timeBudgetMs: CLASSROOM_SAVE_HISTORY_PRUNE_TIME_BUDGET_MS,
  })
}

/**
 * 旧版の部品の掃除(docs/spec-save-restore.md §9-9・§8-1 #17・AC-25)。cleanupOldSaveAttempts の巡回に**独立した時間予算**で同乗する。
 * 規則は純関数 resolveSnapshotPartGcActions(参照なし＋印なし → 印を付ける / 印から 3 日 → 目次を読み直して再確認してから削除 /
 * 参照あり＋印あり → 印を消す)。
 *  - 目次(classroomSnapshots/{id})が**無い**教室(削除済み)は何もしない。旧形式の文書の教室は「参照なし」として扱う
 *    (読み戻し失敗で旧形式へ戻った移行の部品を 3 日後に消す)。壊れた目次(検査に落ちる)の教室は触らない(安全側)。
 *  - 部品は gcMarkedAt だけ select で読む(中身は読まない)。目次も必要な項目だけ select(旧形式の compressedData を読まない)。
 *  - 空実行は SNAPSHOT_PART_GC_DRY_RUN=1(判定だけログに出す)。
 */
const SNAPSHOT_PART_GC_DRY_RUN = (process.env.SNAPSHOT_PART_GC_DRY_RUN ?? '').trim() === '1'

async function pruneSnapshotParts(startedAtMs: number) {
  const result = { classrooms: 0, marked: 0, unmarked: 0, removed: 0, skippedInvalidManifest: 0, stoppedByBudget: false, dryRun: SNAPSHOT_PART_GC_DRY_RUN }
  const nowIso = new Date().toISOString()
  const isOverBudget = () => Date.now() - startedAtMs >= SNAPSHOT_PART_GC_TIME_BUDGET_MS
  const workspacesSnapshot = await firestore.collection('workspaces').get()
  for (const workspaceDoc of workspacesSnapshot.docs) {
    const snapshotsSnapshot = await workspaceDoc.ref.collection('classroomSnapshots').select(...SNAPSHOT_MANIFEST_SELECT_FIELDS).get()
    for (const snapshotDoc of snapshotsSnapshot.docs) {
      if (isOverBudget()) {
        result.stoppedByBudget = true
        return result
      }
      try {
        const referenced = resolveReferencedSnapshotPartDocIds(snapshotDoc.data())
        if (!referenced) {
          result.skippedInvalidManifest += 1
          continue
        }
        const partsCollection = snapshotDoc.ref.collection(SNAPSHOT_PARTS_SUBCOLLECTION)
        const partsSnapshot = await partsCollection.select('gcMarkedAt').get()
        if (partsSnapshot.empty) continue
        result.classrooms += 1
        const actions = resolveSnapshotPartGcActions({
          referencedDocIds: referenced,
          parts: partsSnapshot.docs.map((doc) => ({ docId: doc.id, gcMarkedAt: (doc.get('gcMarkedAt') as string | null | undefined) ?? null })),
          nowIso,
        })
        logger.info(`[SnapshotPartsGc] workspace=${workspaceDoc.id} classroom=${snapshotDoc.id} parts=${partsSnapshot.size} referenced=${referenced.size} mark=${actions.mark.length} unmark=${actions.unmark.length} remove=${actions.remove.length}${SNAPSHOT_PART_GC_DRY_RUN ? ' (DRY RUN)' : ''}`)
        if (SNAPSHOT_PART_GC_DRY_RUN) {
          result.marked += actions.mark.length
          result.unmarked += actions.unmark.length
          result.removed += actions.remove.length
          continue
        }
        for (const docId of actions.mark) {
          if (isOverBudget()) {
            result.stoppedByBudget = true
            return result
          }
          await partsCollection.doc(docId).update({ gcMarkedAt: nowIso })
          result.marked += 1
        }
        for (const docId of actions.unmark) {
          if (isOverBudget()) {
            result.stoppedByBudget = true
            return result
          }
          await partsCollection.doc(docId).update({ gcMarkedAt: FieldValue.delete() })
          result.unmarked += 1
        }
        if (actions.remove.length > 0) {
          // 削除の直前に目次を読み直し、まだ参照されていないことを確かめる(目次の巻き戻しで再び参照された部品を消さない)。
          const latestManifest = await snapshotDoc.ref.get()
          const latestReferenced = latestManifest.exists ? resolveReferencedSnapshotPartDocIds(latestManifest.data()) : null
          if (!latestReferenced) continue
          for (const docId of actions.remove) {
            if (isOverBudget()) {
              result.stoppedByBudget = true
              return result
            }
            if (latestReferenced.has(docId)) {
              await partsCollection.doc(docId).update({ gcMarkedAt: FieldValue.delete() })
              result.unmarked += 1
              continue
            }
            await partsCollection.doc(docId).delete()
            result.removed += 1
          }
        }
      } catch (error) {
        logger.error(`[SnapshotPartsGc] Failed for workspace=${workspaceDoc.id} classroom=${snapshotDoc.id}`, error)
      }
    }
  }
  return result
}

// 教室別形式の自動バックアップの取り残し(要約の無い時点フォルダ `15min/{key}/`・書き終わる前に時間切れ・メモリ不足・例外で止まった回・§10-6)の掃除を
// 「消さずに件数だけ数える」空実行にするか。★既定は空実行(1)。実物の件数をログで確かめてから 0 にして削除を有効にする
// (incident backup の間引きと同じ手順・safe-release の事前実測)。
const WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN = (process.env.WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN ?? '1').trim() !== '0'

type WorkspaceBackupOrphanPruneResult = { workspaces: number; folders: number; orphans: number; deletedFiles: number; failed: number; stoppedByBudget: boolean; dryRun: boolean }

/**
 * 要約(workspaceAutoBackupSummaries)の無い時点フォルダのうち、作成から 1 日以上たったものを消す(§10-6・AC-B10)。
 * 判定は純関数 isOrphanedWorkspaceBackupFolder(要約がある・作成時刻が読めない・未来・1 日より新しいものは消さない)。
 * 旧形式の 1 本(`15min/{key}.json`)はフォルダでないので対象外。独立した時間予算(30 秒)で、Firestore 巡回より先に走らせる。
 */
async function pruneOrphanedWorkspaceBackupFolders(startedAtMs: number): Promise<WorkspaceBackupOrphanPruneResult> {
  const result: WorkspaceBackupOrphanPruneResult = { workspaces: 0, folders: 0, orphans: 0, deletedFiles: 0, failed: 0, stoppedByBudget: false, dryRun: WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN }
  const bucket = storage.bucket(STORAGE_BUCKET)
  const nowMs = Date.now()
  const isOverBudget = () => Date.now() - startedAtMs >= WORKSPACE_BACKUP_ORPHAN_PRUNE_TIME_BUDGET_MS
  const workspacesSnapshot = await firestore.collection('workspaces').select().get()
  for (const workspaceDoc of workspacesSnapshot.docs) {
    const workspaceKey = workspaceDoc.id
    if (!isSafeWorkspaceBackupPathSegment(workspaceKey)) continue
    result.workspaces += 1
    const summaryIds = new Set((await workspaceDoc.ref.collection('workspaceAutoBackupSummaries').select().get()).docs.map((doc) => doc.id))
    const folderRoot = `${WORKSPACE_BACKUP_STORAGE_PREFIX}/${workspaceKey}/${WORKSPACE_BACKUP_QUARTER_HOURLY_FOLDER}/`
    let pageToken: string | undefined
    do {
      if (isOverBudget()) {
        result.stoppedByBudget = true
        return result
      }
      // delimiter 付きの一覧で「フォルダ」(prefixes)だけを取る。直下のファイル(旧形式の 1 本)は見ない。
      const [, nextQuery, apiResponse] = await bucket.getFiles({
        prefix: folderRoot,
        delimiter: '/',
        autoPaginate: false,
        maxResults: 1000,
        pageToken,
      }) as unknown as [unknown[], { pageToken?: string } | null, { prefixes?: string[] } | undefined]
      for (const folderPrefix of apiResponse?.prefixes ?? []) {
        if (isOverBudget()) {
          result.stoppedByBudget = true
          return result
        }
        const backupDateKey = folderPrefix.slice(folderRoot.length).replace(/\/$/, '')
        if (!backupDateKey || backupDateKey.includes('/')) continue
        result.folders += 1
        if (summaryIds.has(backupDateKey)) continue
        const [files] = await bucket.getFiles({ prefix: folderPrefix }) as unknown as [IncidentBackupFile[]]
        const newestFileCreatedAtMs = files.reduce((max, file) => Math.max(max, Date.parse(file.metadata?.timeCreated ?? '') || 0), 0)
        if (!isOrphanedWorkspaceBackupFolder({ hasSummary: false, newestFileCreatedAtMs, nowMs })) continue
        result.orphans += 1
        if (WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN) {
          logger.info(`[BackupOrphanPrune][dry-run] would delete ${folderPrefix} (files=${files.length}, newest=${newestFileCreatedAtMs > 0 ? new Date(newestFileCreatedAtMs).toISOString() : 'unknown'})`)
          continue
        }
        for (const file of files) {
          try {
            await file.delete()
            result.deletedFiles += 1
          } catch (error) {
            result.failed += 1
            logger.warn(`[BackupOrphanPrune] Failed to delete ${file.name}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
        logger.info(`[BackupOrphanPrune] deleted ${folderPrefix} (files=${files.length})`)
      }
      pageToken = nextQuery?.pageToken
    } while (pageToken)
  }
  return result
}

async function runSaveAttemptCleanup() {
  const startedAtMs = Date.now()
  const cutoffIsoByTarget: Record<RetentionTargetKey, string> = {
    saveAttempts: resolveRetentionCutoffIso(startedAtMs, SAVE_ATTEMPT_RETENTION_DAYS),
    operationEvents: resolveRetentionCutoffIso(startedAtMs, OPERATION_EVENT_RETENTION_DAYS),
    operationTraces: resolveRetentionCutoffIso(startedAtMs, OPERATION_TRACE_RETENTION_DAYS),
    lessonLedgerDays: resolveRetentionCutoffIso(startedAtMs, LESSON_LEDGER_RETENTION_DAYS),
    parentMessages: resolveRetentionCutoffIso(startedAtMs, PARENT_MESSAGE_RETENTION_DAYS),
    parentPortalRateLimits: resolveRetentionCutoffIso(startedAtMs, PARENT_PORTAL_RATE_LIMIT_RETENTION_DAYS),
  }
  const deletedByTarget: Record<RetentionTargetKey, number> = { saveAttempts: 0, operationEvents: 0, operationTraces: 0, lessonLedgerDays: 0, parentMessages: 0, parentPortalRateLimits: 0 }

  // ★Storage の間引きを先に行う(独立した時間予算)。Firestore 巡回の後ろに置くと滞留分が永久に減らない。
  let incidentPrune = { deleted: 0, failed: 0, pagesLoaded: 0, stoppedByBudget: false }
  try {
    incidentPrune = await pruneWorkspaceIncidentBackups(startedAtMs)
  } catch (error) {
    logger.error('[SaveAttemptCleanup] Failed to prune workspace incident backups', error)
  }
  // 保存ごとの教室版履歴(90 日)。incident backup と同じく独立した予算で、Firestore 巡回より先に走らせる。
  let saveHistoryPrune = { deleted: 0, failed: 0, pagesLoaded: 0, stoppedByBudget: false }
  try {
    saveHistoryPrune = await pruneClassroomSaveHistory(Date.now())
  } catch (error) {
    logger.error('[SaveAttemptCleanup] Failed to prune classroom save history', error)
  }
  // 旧版の部品の掃除(分割保存 §9-9)。独立した予算(60 秒)で、Firestore 巡回より先に走らせる。
  let snapshotPartsPrune = { classrooms: 0, marked: 0, unmarked: 0, removed: 0, skippedInvalidManifest: 0, stoppedByBudget: false, dryRun: SNAPSHOT_PART_GC_DRY_RUN }
  try {
    snapshotPartsPrune = await pruneSnapshotParts(Date.now())
  } catch (error) {
    logger.error('[SaveAttemptCleanup] Failed to prune snapshot parts', error)
  }
  // 教室別形式の自動バックアップの取り残し(要約の無い時点フォルダ・§10-6)。独立した予算(30 秒)・既定は空実行(件数だけ数える)。
  let orphanPrune: WorkspaceBackupOrphanPruneResult = { workspaces: 0, folders: 0, orphans: 0, deletedFiles: 0, failed: 0, stoppedByBudget: false, dryRun: WORKSPACE_BACKUP_ORPHAN_PRUNE_DRY_RUN }
  try {
    orphanPrune = await pruneOrphanedWorkspaceBackupFolders(Date.now())
  } catch (error) {
    logger.error('[SaveAttemptCleanup] Failed to prune orphaned workspace backup folders', error)
  }

  const workspacesSnapshot = await firestore.collection('workspaces').get()
  const firestoreSweepStartedAtMs = Date.now()
  let stoppedByBudget = incidentPrune.stoppedByBudget || saveHistoryPrune.stoppedByBudget || snapshotPartsPrune.stoppedByBudget || orphanPrune.stoppedByBudget

  for (const workspaceDoc of workspacesSnapshot.docs) {
    const snapshotsSnapshot = await workspaceDoc.ref.collection('classroomSnapshots').get()
    for (const snapshotDoc of snapshotsSnapshot.docs) {
      // 教室に入る前にも予算を見る。教室数が増えたとき、残り全教室ぶんの「最低1ページ」で
      // timeoutSeconds=300 を突き抜けるのを防ぐ。
      if (Date.now() - firestoreSweepStartedAtMs >= RETENTION_CLEANUP_TIME_BUDGET_MS) {
        stoppedByBudget = true
        break
      }

      // createdAt / recordedAt は ISO 文字列。辞書順=時系列順なので文字列比較で「保持期間より古い」を抽出できる。
      // 1教室で失敗しても他教室・他コレクションの掃除を止めない(旧実装は最初の例外で全体が死んでいた)。
      for (const target of buildRetentionTargets()) {
        try {
          const result = await deleteExpiredDocuments({
            collection: snapshotDoc.ref.collection(target.collectionId),
            timestampField: target.timestampField,
            cutoffIso: cutoffIsoByTarget[target.key],
            startedAtMs: firestoreSweepStartedAtMs,
          })
          deletedByTarget[target.key] += result.deleted
          if (result.stoppedByBudget) stoppedByBudget = true
          if (result.failed > 0) {
            logger.warn(`[SaveAttemptCleanup] ${result.failed} deletions failed for ${target.collectionId} (classroom=${snapshotDoc.id})`)
          }
        } catch (error) {
          logger.error(`[SaveAttemptCleanup] Failed to prune ${target.collectionId} for classroom=${snapshotDoc.id}`, error)
        }
      }
    }
  }

  const summary = `[SaveAttemptCleanup] Deleted ${deletedByTarget.saveAttempts} saveAttempts (< ${cutoffIsoByTarget.saveAttempts}, retentionDays=${SAVE_ATTEMPT_RETENTION_DAYS}), ${deletedByTarget.operationEvents} operationEvents (< ${cutoffIsoByTarget.operationEvents}, retentionDays=${OPERATION_EVENT_RETENTION_DAYS}), ${deletedByTarget.operationTraces} operationTraces (< ${cutoffIsoByTarget.operationTraces}, retentionDays=${OPERATION_TRACE_RETENTION_DAYS}), ${deletedByTarget.lessonLedgerDays} lessonLedgerDays (< ${cutoffIsoByTarget.lessonLedgerDays}, retentionDays=${LESSON_LEDGER_RETENTION_DAYS}), ${deletedByTarget.parentMessages} parentMessages (< ${cutoffIsoByTarget.parentMessages}, retentionDays=${PARENT_MESSAGE_RETENTION_DAYS}), ${deletedByTarget.parentPortalRateLimits} parentPortalRateLimits (retentionDays=${PARENT_PORTAL_RATE_LIMIT_RETENTION_DAYS}), ${incidentPrune.deleted} incident backups (retentionDays=${WORKSPACE_INCIDENT_BACKUP_RETENTION_DAYS}${INCIDENT_BACKUP_PRUNE_DRY_RUN ? ', DRY RUN' : ''}), ${saveHistoryPrune.deleted} classroom save-history files (retentionDays=${CLASSROOM_SAVE_HISTORY_RETENTION_DAYS}), snapshot parts gc: ${snapshotPartsPrune.classrooms} classrooms / marked ${snapshotPartsPrune.marked} / unmarked ${snapshotPartsPrune.unmarked} / removed ${snapshotPartsPrune.removed} / skipped(invalid manifest) ${snapshotPartsPrune.skippedInvalidManifest}${snapshotPartsPrune.dryRun ? ' (DRY RUN)' : ''}, backup orphan folders: ${orphanPrune.orphans} orphan / ${orphanPrune.folders} folders / deleted ${orphanPrune.deletedFiles} files / failed ${orphanPrune.failed}${orphanPrune.dryRun ? ' (DRY RUN)' : ''}`
  if (stoppedByBudget) {
    // ★予算で打ち切った = まだ滞留している。3ヶ月気づかなかった障害の再発を早く見つけるため error で出す。
    logger.error(`${summary} — 予算上限で打ち切りました(滞留が残っています)。翌日以降の実行で続きを消します。`)
  } else {
    logger.info(summary)
  }

  return {
    deleted: deletedByTarget.saveAttempts,
    cutoffIso: cutoffIsoByTarget.saveAttempts,
    retentionDays: SAVE_ATTEMPT_RETENTION_DAYS,
    deletedOperationEvents: deletedByTarget.operationEvents,
    operationEventCutoffIso: cutoffIsoByTarget.operationEvents,
    operationEventRetentionDays: OPERATION_EVENT_RETENTION_DAYS,
    deletedOperationTraces: deletedByTarget.operationTraces,
    operationTraceRetentionDays: OPERATION_TRACE_RETENTION_DAYS,
    deletedLessonLedgerDays: deletedByTarget.lessonLedgerDays,
    deletedParentMessages: deletedByTarget.parentMessages,
    deletedParentPortalRateLimits: deletedByTarget.parentPortalRateLimits,
    deletedIncidentBackups: incidentPrune.deleted,
    incidentBackupDryRun: INCIDENT_BACKUP_PRUNE_DRY_RUN,
    deletedClassroomSaveHistoryFiles: saveHistoryPrune.deleted,
    snapshotPartsPrune,
    workspaceBackupOrphanPrune: orphanPrune,
    stoppedByBudget,
  }
}

// timeoutSeconds は 3 つの時間予算(incident 90 秒＋版履歴 60 秒＋Firestore 180 秒)に余裕を持たせた 540 秒(2026-10-22・300 から延長)。
export const cleanupOldSaveAttempts = onSchedule({
  schedule: SAVE_ATTEMPT_CLEANUP_SCHEDULE,
  timeZone: WORKSPACE_AUTO_BACKUP_TIME_ZONE,
  timeoutSeconds: RETENTION_CLEANUP_FUNCTION_TIMEOUT_SECONDS,
  memory: '512MiB',
}, async () => {
  await runSaveAttemptCleanup()
})

// ───────────────────────────────────────────────────────────────────────────
// 毎月15日の在籍生徒数の恒久記録(台帳)。オーナー指示 2026-08-08。
//
// 請求画面の生徒数は選択中の集計日でライブ再計算していたため、名簿から生徒を消したり
// 入塾日/退塾日を後から直すと「当時の人数」を再現できなかった(自動バックアップも保持は最長7日)。
// 毎月15日 0:00(JST)時点の在籍数をここで自動記録し、請求画面はこの台帳を読む。
//
// ⚠️ 台帳は**書き込み一回きり(write-once)**。同じ集計日の記録が既にあれば上書きしない。
//   恒久記録である以上、後から名簿を直しても記録が動いてはいけない。batch.create で
//   既存があればコミットごと失敗させ、同時実行でも二重記録・上書きが起きないようにする。
//   この write-once を「便利だから」と set(merge) に緩めないこと(記録が消える回帰になる)。
const STUDENT_COUNT_LEDGER_SCHEDULE = process.env.STUDENT_COUNT_LEDGER_SCHEDULE ?? '10 0 15 * *'

type StudentCountLedgerSource = 'scheduled' | 'manual'

async function recordStudentCountLedgerEntry(workspaceKey: string, snapshotDate: string, source: StudentCountLedgerSource, recordedBy: string) {
  const workspaceRef = firestore.collection('workspaces').doc(workspaceKey)
  const ledgerRef = workspaceRef.collection('studentCountLedger').doc(snapshotDate)

  const existing = await ledgerRef.get()
  if (existing.exists) {
    logger.info(`[StudentCountLedger] Skipped (already recorded): workspace=${workspaceKey} snapshotDate=${snapshotDate}`)
    return { created: false, workspaceKey, snapshotDate, classroomCount: 0, studentCountTotal: 0 }
  }

  const [classroomSnapshots, snapshotSnapshots] = await Promise.all([
    workspaceRef.collection('classrooms').get(),
    workspaceRef.collection('classroomSnapshots').get(),
  ])
  if (classroomSnapshots.empty) {
    logger.info(`[StudentCountLedger] Skipped (no classrooms): workspace=${workspaceKey}`)
    return { created: false, workspaceKey, snapshotDate, classroomCount: 0, studentCountTotal: 0 }
  }

  const snapshotByClassroomId = new Map(
    snapshotSnapshots.docs.map((entry) => [entry.id, entry.data() as FirebaseClassroomSnapshotDoc]),
  )
  const recordedAt = new Date().toISOString()

  // 組み立てられない教室があれば例外(在籍 0 名として恒久記録に残さない・INV-14)。write-once の台帳なので誤った値を書かない方が安全。
  const entries = await Promise.all(classroomSnapshots.docs.map(async (entry) => {
    const classroomData = entry.data() as FirebaseClassroomDoc
    let payload: Record<string, unknown> | null
    try {
      payload = await readClassroomSnapshotPayload(workspaceRef.collection('classroomSnapshots').doc(entry.id), snapshotByClassroomId.get(entry.id))
    } catch (error) {
      await notifySnapshotAssemblyFailure({ workspaceKey, classroomId: entry.id, reader: 'student-count-ledger', error })
      throw error
    }
    const { studentCount, studentIds } = countActiveStudentsOnDate(payload?.students, snapshotDate)
    return {
      classroomId: entry.id,
      classroomName: typeof classroomData.name === 'string' ? classroomData.name : '',
      snapshotDate,
      monthKey: toMonthKeyFromDateKey(snapshotDate),
      studentCount,
      studentIds,
      recordedAt,
      recordedBy,
      source,
    }
  }))

  const studentCountTotal = entries.reduce((total, entry) => total + entry.studentCount, 0)
  const batch = firestore.batch()
  entries.forEach((entry) => {
    batch.set(ledgerRef.collection('classrooms').doc(entry.classroomId), entry)
  })
  // create: 既存の記録があればコミット全体が失敗する = 恒久記録を上書きしない。
  batch.create(ledgerRef, {
    snapshotDate,
    monthKey: toMonthKeyFromDateKey(snapshotDate),
    classroomCount: entries.length,
    studentCountTotal,
    recordedAt,
    recordedBy,
    source,
  })

  try {
    await batch.commit()
  } catch (error) {
    // ALREADY_EXISTS(=6): 同時実行で先に記録された。恒久記録が守られた結果なので正常扱い。
    const code = (error as { code?: number | string } | null)?.code
    if (code === 6 || code === 'already-exists') {
      logger.info(`[StudentCountLedger] Skipped (raced): workspace=${workspaceKey} snapshotDate=${snapshotDate}`)
      return { created: false, workspaceKey, snapshotDate, classroomCount: 0, studentCountTotal: 0 }
    }
    throw error
  }

  logger.info(`[StudentCountLedger] Recorded: workspace=${workspaceKey} snapshotDate=${snapshotDate} classrooms=${entries.length} students=${studentCountTotal} source=${source}`)
  return { created: true, workspaceKey, snapshotDate, classroomCount: entries.length, studentCountTotal }
}

async function runMonthlyStudentCountLedger(snapshotDate: string, source: StudentCountLedgerSource, recordedBy: string) {
  const workspacesSnapshot = await firestore.collection('workspaces').get()
  const results = []
  for (const workspaceDoc of workspacesSnapshot.docs) {
    results.push(await recordStudentCountLedgerEntry(workspaceDoc.id, snapshotDate, source, recordedBy))
  }
  return { snapshotDate, source, results }
}

export const recordMonthlyStudentCounts = onSchedule({
  schedule: STUDENT_COUNT_LEDGER_SCHEDULE,
  timeZone: WORKSPACE_AUTO_BACKUP_TIME_ZONE,
  timeoutSeconds: 300,
  memory: '512MiB',
}, async () => {
  // schedule は 15日 00:10 JST。関数内の new Date() は UTC 基準なので JST の日付キーへ寄せる。
  const snapshotDate = toJstDateKey(new Date())
  if (!isMonthlyStudentCountSnapshotDate(snapshotDate)) {
    logger.warn(`[StudentCountLedger] Unexpected run date (skipped): ${snapshotDate}`)
    return
  }
  await runMonthlyStudentCountLedger(snapshotDate, 'scheduled', 'scheduler')
})

// 手動記録(開発者のみ)。定期実行が始まる前の当月分を埋める、あるいは障害で取り逃した月を
// 後から記録するための入口。write-once なので既存の記録は上書きしない。
// snapshotDate を省略すると「今日(JST)」を記録する。
export const triggerMonthlyStudentCountRecord = onCall({ invoker: 'public', timeoutSeconds: 300, memory: '512MiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  await requireDeveloperMember(request.auth?.uid, workspaceKey)
  const requestedDate = typeof rawData.snapshotDate === 'string' ? rawData.snapshotDate.trim() : ''
  if (requestedDate && !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
    throw new HttpsError('invalid-argument', 'snapshotDate は YYYY-MM-DD 形式で指定してください。')
  }
  const todayJstDateKey = toJstDateKey(new Date())
  // 未来日は記録させない。台帳は write-once なので、先回りして記録すると当日の定期実行が
  // スキップされ、本当のその日時点の在籍数が永久に残らなくなる(請求画面の既定集計日は
  // 当月15日＝月の前半は未来日になるため、実際に踏み得る穴)。
  if (requestedDate && isFutureSnapshotDate(requestedDate, todayJstDateKey)) {
    throw new HttpsError('invalid-argument', '未来の日付は記録できません。その日を過ぎてから記録してください（当月15日分は15日 0:10 に自動記録されます）。')
  }
  const snapshotDate = requestedDate || todayJstDateKey
  return recordStudentCountLedgerEntry(workspaceKey, snapshotDate, 'manual', request.auth?.uid ?? '')
})

// 「全社」一覧の窓口(P-11 ③・2026-10-10・docs/spec-multi-tenant.md §7-12 / §13)。
// 呼び出した人が developer として所属する workspace だけを返す(会社の壁 §1-2・他社の棟は存在すら返さない)。
// 読み取りのみ(何も書かない)。各 workspace の会社名・請求先・標準単価(棟の文書)と教室数、本人の請求許可フラグを返す。
export const listBillingWorkspaces = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  const authUid = request.auth?.uid
  if (!authUid) {
    throw new HttpsError('unauthenticated', 'ログインしてください。')
  }
  try {
    const workspaceSnapshots = await firestore.collection('workspaces').get()
    const entries: BillingWorkspaceSummary[] = []
    for (const workspaceDoc of workspaceSnapshots.docs) {
      const memberSnapshot = await workspaceDoc.ref.collection('members').doc(authUid).get()
      if (!memberSnapshot.exists || !isDeveloperMember(memberSnapshot.data())) continue
      const classroomCount = await countClassrooms(workspaceDoc.id)
      entries.push(summarizeBillingWorkspace({
        workspaceKey: workspaceDoc.id,
        workspaceData: workspaceDoc.data(),
        memberData: memberSnapshot.data(),
        classroomCount,
      }))
    }
    return { workspaces: sortBillingWorkspaces(entries) }
  } catch (error) {
    if (error instanceof HttpsError) throw error
    throw new HttpsError('internal', `全社一覧の取得に失敗しました: ${error instanceof Error ? error.message : String(error)}`)
  }
})

export const triggerWorkspaceServerAutoBackup = onCall({ invoker: 'public', timeoutSeconds: 300, memory: '1GiB' }, async (request) => {
  const rawData = readPayloadObject(request.data, 'request.data')
  const workspaceKey = readString(rawData.workspaceKey, 'workspaceKey')
  await requireDeveloperMember(request.auth?.uid, workspaceKey)
  const result = await runWorkspaceServerAutoBackup('quarterHourly')
  // 会社ごとの try/catch(§10-4)で例外が応答に乗らなくなった分、手動実行は従来どおり失敗を画面に出す(AC-B20・regression-reviewer 中-1)。
  if (result.failures.length > 0) {
    throw new HttpsError('internal', `サーバーバックアップの実行に失敗しました: ${result.failures.map((failure) => `${failure.workspaceKey}: ${failure.message}`).join(' / ')}`, { reason: 'auto-backup-failed', failures: result.failures })
  }
  return result
})

type WorkspaceAutoBackupRunResult = {
  workspaceKey: string
  backupDateKey: string
  storagePath: string
  backupKind: WorkspaceAutoBackupKind
  layout: WorkspaceBackupLayout
  googleDriveBackup: GoogleDriveBackupDiagnostic
}

type WorkspaceAutoBackupRunParams = {
  workspaceDoc: FirebaseFirestore.QueryDocumentSnapshot
  backupKind: WorkspaceAutoBackupKind
  backupDateKey: string
  savedAt: string
  now: Date
}

async function runWorkspaceServerAutoBackup(backupKind: WorkspaceAutoBackupKind) {
  const now = new Date()
  const savedAt = now.toISOString()
  const backupDateKey = toQuarterHourlyDateKeyJst(now)
  // 書く形式は runtime env(WORKSPACE_AUTO_BACKUP_LAYOUT / _OVERRIDES・§10-7)。読むのは設定に関係なく両形式。
  const layoutConfig = parseWorkspaceAutoBackupLayoutConfig(process.env)
  for (const warning of layoutConfig.warnings) logger.warn(`[AutoBackup] ${warning}`)
  logger.info(`[AutoBackup] Starting ${backupKind} backup run: backupDateKey=${backupDateKey}, savedAt=${savedAt}, bucket=${STORAGE_BUCKET}, defaultLayout=${layoutConfig.defaultLayout}`)
  const workspacesSnapshot = await firestore.collection('workspaces').get()
  logger.info(`[AutoBackup] Found ${workspacesSnapshot.docs.length} workspace(s)`)
  const results: WorkspaceAutoBackupRunResult[] = []
  const failures: Array<{ workspaceKey: string; message: string }> = []

  for (const workspaceDoc of workspacesSnapshot.docs) {
    const workspaceKey = workspaceDoc.id
    // ★会社ごとに例外を閉じ込める(1 社の失敗をほかの社のその回のバックアップへ広げない・AC-B19・§10-4)。
    //   失敗は関数ログと開発者メール(auto-backup-failed・会社ごとに 1 時間 1 通)で知らせ、手動実行の応答にも failures で返す。
    try {
      let layout = resolveWorkspaceAutoBackupLayout(workspaceKey, layoutConfig)
      if (layout === WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM && !isSafeWorkspaceBackupPathSegment(workspaceKey)) {
        logger.error(`[AutoBackup] workspace=${workspaceKey} の会社キーに Storage のパスへ使えない文字があるため、旧形式で書きます`)
        layout = 'legacy'
      }
      logger.info(`[AutoBackup] Processing workspace: ${workspaceKey} (${backupKind}, layout=${layout})`)
      const params: WorkspaceAutoBackupRunParams = { workspaceDoc, backupKind, backupDateKey, savedAt, now }
      results.push(layout === WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM
        ? await runPerClassroomWorkspaceBackupForWorkspace(params)
        : await runLegacyWorkspaceBackupForWorkspace(params))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error(`[AutoBackup] workspace=${workspaceKey} の ${backupKind} バックアップ(${backupDateKey})に失敗しました。ほかの会社は続行します`, error)
      failures.push({ workspaceKey, message })
      await notifySaveFailureByMail({
        kind: 'auto-backup-failed',
        workspaceKey,
        classroomId: 'auto-backup',
        saveId: '',
        savedAt,
        updatedBy: 'system',
        client: { appVersion: '', userAgent: '' },
        detail: `${backupKind} ${backupDateKey}: ${message}`,
      })
    }
  }

  logger.info(`[AutoBackup] Completed ${backupKind}: ${results.length} workspace(s) backed up${failures.length > 0 ? `, ${failures.length} failed (${failures.map((failure) => failure.workspaceKey).join(',')})` : ''}`)
  return { backupDateKey, backupKind, workspaceCount: results.length, results, failures, googleDriveBackups: results.map((result) => result.googleDriveBackup) }
}

/**
 * 教室別形式(§10-4・`WORKSPACE_AUTO_BACKUP_LAYOUT=per-classroom-v1`)。教室ごとに「組み立て → gzip → Storage → Drive」を順番に行い
 * (1 教室ぶんのメモリ・AC-B18)、すべての教室の後に目次、その後に要約(ここで初めて一覧に出る・AC-B10)、最後に間引き。
 * 組み立てられない教室は空で書かずに除く(INV-14・AC-B8)。書き込みに 2 回失敗した教室も除く(write-failed・AC-B9)。
 * Drive の一覧と掃除は 1 日 1 回(JST 3:00 の回)だけ(ファイル数が教室数倍になるため・§10-6)。
 */
async function runPerClassroomWorkspaceBackupForWorkspace(params: WorkspaceAutoBackupRunParams): Promise<WorkspaceAutoBackupRunResult> {
  const { workspaceDoc, backupKind, backupDateKey, savedAt, now } = params
  const workspaceKey = workspaceDoc.id
  const sources = await loadWorkspaceBackupSources(workspaceKey, savedAt)
  // 目次の Drive ファイル(同期済みの印として要約・workspace 文書に残す)。クロージャから書くので入れ物にする。
  const driveIndexHolder: { file: { fileId: string; fileName: string } | null } = { file: null }
  const mirror = isGoogleDriveBackupConfigured()
    ? {
        backupKind,
        backupDateKey,
        savedAt,
        sourceSavedAt: sources.latestSourceSavedAt,
        onIndexMirrored: (file: { fileId: string; fileName: string }) => {
          driveIndexHolder.file = file
        },
      }
    : null
  const written = await writePerClassroomWorkspaceBackup({
    workspaceKey,
    backupDateKey,
    savedAt,
    sourceSavedAt: sources.latestSourceSavedAt,
    folderPrefix: buildWorkspaceBackupTimePointPrefix(workspaceKey, backupDateKey),
    users: sources.users,
    classrooms: sources.classrooms,
    failurePolicy: { assembly: 'exclude', write: 'exclude' },
    io: buildPerClassroomBackupIo({ workspaceKey, reader: 'auto-backup', mirror }),
  })
  const missingClassroomIds = listWorkspaceBackupMissingClassroomIds(written.index)
  if (missingClassroomIds.length > 0) {
    logger.error(`[AutoBackup] 組み立てられない・書けない教室を除いて書く(INV-14) workspace=${workspaceKey} missing=${written.missingClassrooms.map((entry) => `${entry.id}:${entry.reason}`).join(',')}`)
  }
  logger.info(`[AutoBackup] Saved per-classroom backup to Storage: ${written.indexPath} (classrooms=${written.writtenClassroomIds.length}, bytes=${written.totalBytes}, gzip=${written.compressedBytes})`)

  // 要約(一覧の正本)。★教室の一覧や教室名は載せない(要約は会社のメンバー全員が読めるため・AC-B7)。
  const summaryRef = workspaceDoc.ref.collection('workspaceAutoBackupSummaries').doc(backupDateKey)
  await Promise.all([
    summaryRef.set({
      backupDateKey,
      backupKind,
      displayLabel: buildWorkspaceAutoBackupDisplayLabel(backupDateKey, backupKind),
      savedAt,
      sourceSavedAt: sources.latestSourceSavedAt,
      storagePath: written.indexPath,
      createdAt: savedAt,
      // 組み立てられず・書けずに除いた教室(§9-5-3・§10-4)。空配列でも残し、15 分毎のバックアップが整合監視を兼ねるようにする。
      missingClassroomIds,
      layout: WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM,
      classroomCount: written.writtenClassroomIds.length,
    } satisfies WorkspaceAutoBackupSummaryDoc, { merge: true }),
    workspaceDoc.ref.set({
      serverAutoBackupLastSavedAt: savedAt,
      serverAutoBackupLastBackupDateKey: backupDateKey,
      serverAutoBackupLastBackupKind: backupKind,
      serverAutoBackupLastStoragePath: written.indexPath,
    }, { merge: true }),
  ])
  logger.info(`[AutoBackup] Saved summary for workspace=${workspaceKey}, backupDateKey=${backupDateKey}, backupKind=${backupKind}, layout=${WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM}`)

  await pruneWorkspaceServerAutoBackups(workspaceKey, now)

  let googleDriveBackup = await buildGoogleDriveBackupDiagnostic({ workspaceKey, backupDateKey, backupKind, status: 'disabled' })
  if (mirror) {
    const mirroredIndex = driveIndexHolder.file
    if (written.mirrorFailures.length === 0) {
      googleDriveBackup = await buildGoogleDriveBackupDiagnostic({
        workspaceKey,
        backupDateKey,
        backupKind,
        status: 'synced',
        fileId: mirroredIndex?.fileId ?? '',
        fileName: mirroredIndex?.fileName ?? '',
      })
      await workspaceDoc.ref.set({
        googleDriveBackupLastSyncedAt: savedAt,
        googleDriveBackupLastBackupDateKey: backupDateKey,
        googleDriveBackupLastBackupKind: backupKind,
        googleDriveBackupLastFileId: mirroredIndex?.fileId ?? '',
        googleDriveBackupLastFileName: mirroredIndex?.fileName ?? '',
        googleDriveBackupLastError: '',
      }, { merge: true })
      await summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true })
      logger.info(`[AutoBackup] Synced Google Drive backup (per classroom): workspace=${workspaceKey}, files=${written.writtenClassroomIds.length + 1}, index=${mirroredIndex?.fileName ?? ''}`)
    } else {
      const message = written.mirrorFailures.map((failure) => `${failure.target}: ${failure.message}`).join(' / ')
      googleDriveBackup = await buildGoogleDriveBackupDiagnostic({ workspaceKey, backupDateKey, backupKind, status: 'failed', error: new Error(message) })
      logger.error(`[AutoBackup] Google Drive sync failed for ${written.mirrorFailures.length} file(s): workspace=${workspaceKey}, backupDateKey=${backupDateKey}, backupKind=${backupKind}: ${message}`)
      await Promise.all([
        workspaceDoc.ref.set({
          googleDriveBackupLastError: message,
          googleDriveBackupLastErrorHint: googleDriveBackup.errorHint ?? '',
          googleDriveBackupLastErrorAt: savedAt,
          googleDriveBackupLastBackupDateKey: backupDateKey,
          googleDriveBackupLastBackupKind: backupKind,
          googleDriveBackupLastAuthSource: googleDriveBackup.authSource,
          googleDriveBackupLastServiceAccountEmail: googleDriveBackup.serviceAccountEmail,
          googleDriveBackupLastFolderIdMasked: googleDriveBackup.folderIdMasked,
        }, { merge: true }),
        summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true }),
      ]).catch(() => undefined)
    }
    if (isGoogleDriveDailyPruneRunAt(now)) {
      try {
        await pruneWorkspaceGoogleDriveBackups(workspaceKey, now)
      } catch (error) {
        logger.warn(`[AutoBackup] Google Drive prune failed: workspace=${workspaceKey}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  } else {
    await summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true }).catch(() => undefined)
  }
  return { workspaceKey, backupDateKey, storagePath: written.indexPath, backupKind, layout: WORKSPACE_BACKUP_LAYOUT_PER_CLASSROOM, googleDriveBackup }
}

/** 旧形式(会社ごとに全教室を 1 本の JSON・非圧縮)。2026-10-29 の教室別化より前の挙動をそのまま残す(BK-4・設定を戻せば次の回からこれで書く)。 */
async function runLegacyWorkspaceBackupForWorkspace(params: WorkspaceAutoBackupRunParams): Promise<WorkspaceAutoBackupRunResult> {
  const { workspaceDoc, backupKind, backupDateKey, savedAt, now } = params
  const workspaceKey = workspaceDoc.id
  const bucket = storage.bucket(STORAGE_BUCKET)
  const { snapshot, latestSourceSavedAt, missingClassroomIds } = await buildWorkspaceServerBackupSnapshot(workspaceKey, savedAt, { onAssemblyFailure: 'exclude', reader: 'auto-backup' })
  if (missingClassroomIds.length > 0) {
    logger.error(`[AutoBackup] 組み立てられない教室を除いて書く(INV-14) workspace=${workspaceKey} missingClassroomIds=${missingClassroomIds.join(',')}`)
  }
  const storagePath = buildWorkspaceAutoBackupStoragePath(workspaceKey, backupDateKey, backupKind)
  const snapshotJson = serializeWorkspaceBackupJson(snapshot)

  await bucket.file(storagePath).save(snapshotJson, {
    resumable: false,
    contentType: 'application/json; charset=utf-8',
    metadata: {
      cacheControl: 'private, max-age=0, no-transform',
    },
  })
  logger.info(`[AutoBackup] Saved to Storage: ${storagePath}`)

  const summaryRef = workspaceDoc.ref.collection('workspaceAutoBackupSummaries').doc(backupDateKey)

  await Promise.all([
    summaryRef.set({
      backupDateKey,
      backupKind,
      displayLabel: buildWorkspaceAutoBackupDisplayLabel(backupDateKey, backupKind),
      savedAt,
      sourceSavedAt: latestSourceSavedAt,
      storagePath,
      createdAt: savedAt,
      // 組み立てられずに除いた教室(§9-5-3)。空配列でも残し、15 分毎のバックアップが整合監視を兼ねるようにする。
      missingClassroomIds,
      // 同じ時点キーに教室別形式の要約が先に書かれていても(切り替えを戻した直後など)、この回の形式を明示して読み手を旧形式へ向ける(merge で layout が残らないように・中-2)。
      layout: 'legacy',
      classroomCount: snapshot.classrooms.length,
    } satisfies WorkspaceAutoBackupSummaryDoc, { merge: true }),
    workspaceDoc.ref.set({
      serverAutoBackupLastSavedAt: savedAt,
      serverAutoBackupLastBackupDateKey: backupDateKey,
      serverAutoBackupLastBackupKind: backupKind,
      serverAutoBackupLastStoragePath: storagePath,
    }, { merge: true }),
  ])
  logger.info(`[AutoBackup] Saved summary for workspace=${workspaceKey}, backupDateKey=${backupDateKey}, backupKind=${backupKind}`)

  await pruneWorkspaceServerAutoBackups(workspaceKey, now)
  let googleDriveBackup = await buildGoogleDriveBackupDiagnostic({
    workspaceKey,
    backupDateKey,
    backupKind,
    status: 'disabled',
  })
  if (isGoogleDriveBackupConfigured()) {
    try {
      const googleDriveResult = await upsertWorkspaceGoogleDriveBackup({
        workspaceKey,
        backupDateKey,
        backupKind,
        snapshotJson,
        savedAt,
        sourceSavedAt: latestSourceSavedAt,
      })
      await pruneWorkspaceGoogleDriveBackups(workspaceKey, now)
      googleDriveBackup = await buildGoogleDriveBackupDiagnostic({
        workspaceKey,
        backupDateKey,
        backupKind,
        status: 'synced',
        fileId: googleDriveResult?.fileId ?? '',
        fileName: googleDriveResult?.fileName ?? '',
      })
      await workspaceDoc.ref.set({
        googleDriveBackupLastSyncedAt: savedAt,
        googleDriveBackupLastBackupDateKey: backupDateKey,
        googleDriveBackupLastBackupKind: backupKind,
        googleDriveBackupLastFileId: googleDriveResult?.fileId ?? '',
        googleDriveBackupLastFileName: googleDriveResult?.fileName ?? '',
        googleDriveBackupLastError: '',
      }, { merge: true })
      await summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true })
      logger.info(`[AutoBackup] Synced Google Drive backup: workspace=${workspaceKey}, fileName=${googleDriveResult?.fileName ?? ''}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      googleDriveBackup = await buildGoogleDriveBackupDiagnostic({
        workspaceKey,
        backupDateKey,
        backupKind,
        status: 'failed',
        error,
      })
      logger.error(`[AutoBackup] Google Drive sync failed: workspace=${workspaceKey}, backupDateKey=${backupDateKey}, backupKind=${backupKind}`, error)
      await Promise.all([
        workspaceDoc.ref.set({
          googleDriveBackupLastError: message,
          googleDriveBackupLastErrorHint: googleDriveBackup.errorHint ?? '',
          googleDriveBackupLastErrorAt: savedAt,
          googleDriveBackupLastBackupDateKey: backupDateKey,
          googleDriveBackupLastBackupKind: backupKind,
          googleDriveBackupLastAuthSource: googleDriveBackup.authSource,
          googleDriveBackupLastServiceAccountEmail: googleDriveBackup.serviceAccountEmail,
          googleDriveBackupLastFolderIdMasked: googleDriveBackup.folderIdMasked,
        }, { merge: true }),
        summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true }),
      ]).catch(() => undefined)
    }
  } else {
    await summaryRef.set(buildGoogleDriveBackupSummaryFields(googleDriveBackup, savedAt), { merge: true }).catch(() => undefined)
  }
  return { workspaceKey, backupDateKey, storagePath, backupKind, layout: 'legacy', googleDriveBackup }
}

// ---------------------------------------------------------------------------
// Lecture submission API (unauthenticated access via token)
// ---------------------------------------------------------------------------

type LectureSubmissionDoc = {
  workspaceKey: string
  classroomId: string
  sessionId: string
  personType: 'student' | 'teacher'
  personId: string
  personName: string
  sessionLabel: string
  sessionStartDate: string
  sessionEndDate: string
  closedWeekdays: number[]
  // コマ表側で個別に休日設定した日付(YYYY-MM-DD)。定休日(closedWeekdays)と合わせて提出不可にする。
  holidayDates?: string[]
  forceOpenDates: string[]
  availableSubjects: string[]
  slotCount: number
  slotNumbers?: number[]
  status: 'pending' | 'submitted'
  unavailableSlots: string[]
  // 「後から出席可能に変更」されたコマ(室長所有の配布情報・2026-07-18)。登録解除では維持され、
  // 新規提出(POST)で空にリセットする(新しい提出が正)。提出ページは unavailableSlots との交差を黄色表示。
  reopenedSlots?: string[]
  subjectSlots: Record<string, number>
  // 科目ごとの授業時間(分)。未設定=90分扱い。後方互換のため optional。
  subjectDurations?: Record<string, number>
  // spec-group-lesson §C: 集団授業(中3のみ)。availableGroupClassSubjects=選べる集団科目(中3のみ非空)。
  // groupClassParticipation=科目→参加(true)。未設定/false=不参加(既定)。後方互換のため optional。
  availableGroupClassSubjects?: string[]
  groupClassParticipation?: Record<string, boolean>
  // 生徒日程表のオプション欄(開発用教室)。optionLabels=学年共通のオプション文言(行0..4。空文字は提出ページに出さない)。
  // optionChecks=提出されたチェック状態(キー=行番号'0'..'4' -> true)。後方互換のため optional。
  optionLabels?: string[]
  optionChecks?: Record<string, boolean>
  regularOnly: boolean
  occupiedSlots: Record<string, string>
  // spec-group-lesson §E: 中3の集団授業コマ。key=`${dateKey}_${band}`、value=科目。後方互換のため optional。
  groupClassSlots?: Record<string, string>
  // 講習の日程を見せてよいか(2026-11-03)。false の間は提出後の画面で組まれたコマを出さない。未設定=公開(旧文書)。
  schedulePublished?: boolean
  submittedAt: string | null
  createdAt: string
}

function extractTokenFromPath(rawPath: string) {
  const segments = rawPath.replace(/^\/+|\/+$/g, '').split('/')
  return segments.pop() || ''
}

function isValidSlotKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  return /^\d{4}-\d{2}-\d{2}_\d+$/.test(value)
}

function sanitizeUnavailableSlots(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter(isValidSlotKey).slice(0, 5000)
}

function sanitizeSubjectSlots(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, number> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof key === 'string' && key.length <= 10 && typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 999) {
      result[key] = val
    }
  }
  return result
}

// 授業時間(分)は 45/60/90 のみ許容。90(既定)や不正値は保存しない(=未設定として90扱い)。
function sanitizeSubjectDurations(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, number> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof key === 'string' && key.length <= 10 && (val === 45 || val === 60)) {
      result[key] = val
    }
  }
  return result
}

// spec-group-lesson §C: 集団授業の参加可否。allowed(=その生徒が選べる集団科目)のキーだけ、true(参加)のみ保存。
// false/未設定は不参加(既定)として保存しない。中3でない生徒は allowed が空＝何も保存されない。
function sanitizeGroupClassParticipation(value: unknown, allowed: string[]): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const allowSet = new Set(allowed)
  const result: Record<string, boolean> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (allowSet.has(key) && val === true) result[key] = true
  }
  return result
}

// オプション欄(開発用教室): optionLabels の非空行(行番号'0'..'4')のみ true(チェック)を保存。
// 空ラベルの行や未チェックは保存しない(未チェックが既定)。
function sanitizeOptionChecks(value: unknown, optionLabels: string[]): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const allowSet = new Set(
    optionLabels
      .map((label, index) => (typeof label === 'string' && label.trim() ? String(index) : ''))
      .filter((key) => key !== ''),
  )
  const result: Record<string, boolean> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (allowSet.has(key) && val === true) result[key] = true
  }
  return result
}

function sanitizeSlotNumbers(value: unknown, fallbackCount: number) {
  const source = Array.isArray(value) && value.length > 0
    ? value
    : Array.from({ length: Math.max(1, Math.min(20, fallbackCount || 7)) }, (_, index) => index + 1)

  return Array.from(new Set(source
    .map((slotNumber) => Math.trunc(Number(slotNumber)))
    .filter((slotNumber) => Number.isFinite(slotNumber) && slotNumber > 0 && slotNumber <= 20)))
    .sort((left, right) => left - right)
}

export const lectureSubmissionApi = onRequest({
  cors: true,
  region: process.env.FUNCTION_REGION ?? 'asia-northeast1',
  maxInstances: 10,
}, async (req, res) => {
  // 提出状態を端末キャッシュで見せない(確認リスト qs-2 要改善 2026-11-03: iOS Safari で登録解除のあと開き直しても
  // 「すでに提出済み」のままだった。Android は戻る)。保護者QR(parentPortalApi)と同じく全応答に付ける。
  // ★firebase.json の headers だけに頼らない(関数の応答には関数側で付ける)。ページ側の fetch も cache:'no-store'。
  res.set('Cache-Control', 'no-store')
  const token = extractTokenFromPath(req.path)
  if (!token || token.length < 16 || token.length > 64) {
    res.status(400).json({ error: 'Invalid token' })
    return
  }

  const docRef = firestore.collection('lectureSubmissions').doc(token)

  if (req.method === 'GET') {
    const doc = await docRef.get()
    if (!doc.exists) {
      res.status(404).json({ error: 'Not found' })
      return
    }

    const data = doc.data() as LectureSubmissionDoc
    res.json({
      personName: data.personName ?? '',
      personType: data.personType ?? '',
      sessionLabel: data.sessionLabel ?? '',
      sessionStartDate: data.sessionStartDate ?? '',
      sessionEndDate: data.sessionEndDate ?? '',
      closedWeekdays: data.closedWeekdays ?? [],
      holidayDates: data.holidayDates ?? [],
      forceOpenDates: data.forceOpenDates ?? [],
      availableSubjects: data.availableSubjects ?? [],
      slotCount: data.slotCount ?? 7,
      slotNumbers: sanitizeSlotNumbers(data.slotNumbers, data.slotCount ?? 7),
      status: data.status ?? 'pending',
      unavailableSlots: data.unavailableSlots ?? [],
      reopenedSlots: data.reopenedSlots ?? [],
      subjectSlots: data.subjectSlots ?? {},
      subjectDurations: data.subjectDurations ?? {},
      availableGroupClassSubjects: data.availableGroupClassSubjects ?? [],
      groupClassParticipation: data.groupClassParticipation ?? {},
      optionLabels: data.optionLabels ?? [],
      optionChecks: data.optionChecks ?? {},
      regularOnly: data.regularOnly ?? false,
      occupiedSlots: data.occupiedSlots ?? {},
      groupClassSlots: data.groupClassSlots ?? {},
      // 日程公開(2026-11-03)。true のときだけ公開。未設定(旧文書)も非公開(2026-11-08 オーナー指示「作成済みの特別講習をすべて非公開に」)。
      schedulePublished: data.schedulePublished === true,
    })
    return
  }

  if (req.method === 'POST') {
    const doc = await docRef.get()
    if (!doc.exists) {
      res.status(404).json({ error: 'Not found' })
      return
    }

    const data = doc.data() as LectureSubmissionDoc
    if (data.status === 'submitted') {
      res.status(409).json({ error: 'Already submitted' })
      return
    }

    const body = typeof req.body === 'object' && req.body !== null ? req.body : {}
    const unavailableSlots = sanitizeUnavailableSlots(body.unavailableSlots)
    const subjectSlots = data.personType === 'student' ? sanitizeSubjectSlots(body.subjectSlots) : {}
    const subjectDurations = data.personType === 'student' ? sanitizeSubjectDurations(body.subjectDurations) : {}
    const groupClassParticipation = data.personType === 'student'
      ? sanitizeGroupClassParticipation(body.groupClassParticipation, data.availableGroupClassSubjects ?? [])
      : {}
    const optionChecks = data.personType === 'student'
      ? sanitizeOptionChecks(body.optionChecks, data.optionLabels ?? [])
      : {}
    const regularOnly = data.personType === 'student' ? Boolean(body.regularOnly) : false
    // 「通常授業のみ」と講習の希望コマ数が両方入った提出は拒否し、何も書かない(案A・2026-12-17)。
    // 古い提出画面は両方送ってくる。黙ってどちらかを捨てると保護者の意図と逆になりうる(アプリは通常のみを優先して講習を読まない)。
    const regularOnlyConflict = findLectureSubmissionRegularOnlyConflict({ personType: data.personType, regularOnly, subjectSlots })
    if (regularOnlyConflict) {
      res.status(400).json({ error: regularOnlyConflict })
      return
    }
    const now = new Date().toISOString()

    await docRef.update({
      status: 'submitted',
      unavailableSlots,
      // 新規提出は新しい不可申告が正。過去の「出席可能に変更」(reopenedSlots)は古い提出への上書きなので破棄する。
      reopenedSlots: [],
      subjectSlots,
      subjectDurations,
      groupClassParticipation,
      optionChecks,
      regularOnly,
      submittedAt: now,
    })

    // Also update the classroom snapshot so admin sees the data immediately
    try {
      const snapshotRef = firestore
        .collection('workspaces').doc(data.workspaceKey)
        .collection('classroomSnapshots').doc(data.classroomId)

      const mergeInput: LectureSubmissionMergeInput = {
        sessionId: data.sessionId, personType: data.personType, personId: data.personId, token, now,
        unavailableSlots, subjectSlots, subjectDurations, groupClassParticipation, optionChecks, regularOnly,
      }
      await firestore.runTransaction(async (transaction) => {
        const snapshotDoc = await transaction.get(snapshotRef)
        if (!snapshotDoc.exists) return

        const snapshotData = snapshotDoc.data() as FirebaseClassroomSnapshotDoc
        if (isSnapshotPartsManifest(snapshotData)) {
          // 分割形式(段階 B・docs/spec-save-restore.md §9-6): 目次だけ transaction.get し、core 部品は不変なのでトランザクション外で読む。
          // 提出を反映した**新しい core 部品**を書き、目次の core だけ差し替える。★版数・savedAt・saveId は据え置き(K-9)・
          // lastWriter='qr-submission'。core が読めない・合わないときはマージしない(空で計算しない・INV-14)。
          const validation = validateSnapshotPartsManifest(snapshotData)
          if (!validation.ok) throw new SnapshotPartsAssemblyError('invalid-manifest', [], validation.errors)
          const manifest = validation.manifest
          const coreSnapshot = await snapshotRef.collection(SNAPSHOT_PARTS_SUBCOLLECTION).doc(manifest.parts.core.docId).get()
          if (!coreSnapshot.exists) throw new SnapshotPartsAssemblyError('missing-part', ['core'])
          let core: unknown
          try {
            core = decodeSnapshotPartDoc(coreSnapshot.data())
          } catch (decodeError) {
            throw new SnapshotPartsAssemblyError('decode-failed', ['core'], [decodeError instanceof Error ? decodeError.message : String(decodeError)])
          }
          if (hashSnapshotPartInput(buildSnapshotPartHashInput(core)) !== manifest.parts.core.hash) throw new SnapshotPartsAssemblyError('hash-mismatch', ['core'])
          if (!core || typeof core !== 'object' || Array.isArray(core)) throw new SnapshotPartsAssemblyError('invalid-part-content', ['core'])
          const mergedCore = mergeLectureSubmissionIntoPayload(core as Record<string, unknown>, mergeInput)
          if (!mergedCore) return
          const next = buildQrMergedCorePart({
            manifest, classroomId: data.classroomId, mergedCore, managementCount: countClassroomManagementData(mergedCore), now,
            writerId: buildQrMergeWriterId(Date.now(), randomBytes(3).toString('hex')),
          })
          if (!next) return
          // 部品は不変: 新しい ID で create(万一 ID が衝突したら確定時に失敗し、マージは中止・提出は lectureSubmissions に残る)。
          transaction.create(snapshotRef.collection(SNAPSHOT_PARTS_SUBCOLLECTION).doc(next.docId), next.doc)
          transaction.set(snapshotRef, next.manifest)
          return
        }
        const payload = readLegacyStoredSnapshotPayload(snapshotData)
        if (!payload) return
        const merged = mergeLectureSubmissionIntoPayload(payload, mergeInput)
        if (!merged) return

        transaction.set(snapshotRef, createStoredSnapshotDoc({
          payload: merged,
          savedAt: typeof snapshotData?.savedAt === 'string' && snapshotData.savedAt ? snapshotData.savedAt : now,
          updatedBy: typeof snapshotData?.updatedBy === 'string' ? snapshotData.updatedBy : '',
          updatedAt: now,
          schemaVersion: typeof snapshotData?.schemaVersion === 'number' ? snapshotData.schemaVersion : 1,
          // A1: QR提出のサーバー側マージは楽観ロックの版数を据え置く(+1しない)。
          // 版数を変えると、提出のたびに管理者側の保存が STALE 誤判定でブロックされてしまう。
          // (提出内容は管理者側の onSnapshot 購読でローカルにも反映されるため、版数据え置きで整合する)
          version: typeof snapshotData?.version === 'number' ? snapshotData.version : undefined,
        }))
      })
    } catch (error) {
      // Non-fatal: submission is saved even if snapshot update fails
      // (提出は lectureSubmissions に残り、管理者側は購読で反映する)。ただし黙って捨てない: 容量超過(1MiB)でも
      // ここは失敗するので、原因をログに残す(2026-10-27 日大前校・regression-reviewer L-5)。
      logger.error(`[submitLectureSubmission] Snapshot merge failed workspace=${data.workspaceKey} classroom=${data.classroomId}: ${error instanceof Error ? error.message : String(error)}`)
      // 分割形式の core が欠ける・合わない(INV-14)は開発者へ知らせる(マージはしていない・提出は残っている)。
      if (isSnapshotPartsAssemblyError(error)) {
        await notifySnapshotAssemblyFailure({ workspaceKey: data.workspaceKey, classroomId: data.classroomId, reader: 'lecture-submission-merge', error })
      }
    }

    res.json({ success: true, submittedAt: now })
    return
  }

  res.status(405).json({ error: 'Method not allowed' })
})

// ---------------------------------------------------------------------------
// 保護者向け固定QR(生徒別ポータル)。docs/spec-parent-portal.md(正本)。
// 検証順・文言・回数制限の判定・文書の形は functions/src/parentPortal.ts(純ロジック・テスト済み)。
// ここは Firestore の I/O 配線だけ(index.ts から新規 export しない = 関数トリガ以外を増やさない)。
// ⚠️ スナップショット本体(classroomSnapshots/{id})は**読み取りのみ**。書くのは
//   studentPortalTokens / studentPortalTokenOwners(トップレベル・CF 専用)と
//   classroomSnapshots/{id}/parentMessages・parentPortalRateLimits(サブコレクション)だけ。
//   盤面・在庫・出欠・提出には一切書かない(§J-1)。lectureSubmissionApi は無改変。
// ---------------------------------------------------------------------------

// 機能フラグの staging 判定に使う(isParentPortalEnabledForClassroom)。本番は 'komahyouapp-prod'。
// gen2(Cloud Run 実行)では GCLOUD_PROJECT が入らないことがあるため、注入されうる名前を順に見る。
// ここを取り違えると staging でも本番扱いになり、staging の教室が 403 になって実機検証ができない。
const PARENT_PORTAL_PROJECT_ID = process.env.GCLOUD_PROJECT
  ?? process.env.GOOGLE_CLOUD_PROJECT
  ?? process.env.GCP_PROJECT
  ?? 'komahyouapp-prod'

function studentPortalTokenRef(token: string) {
  return firestore.collection('studentPortalTokens').doc(token)
}

function studentPortalOwnerRef(ownerId: string) {
  return firestore.collection('studentPortalTokenOwners').doc(ownerId)
}

function parentPortalClassroomSnapshotRef(workspaceKey: string, classroomId: string) {
  return firestore.collection('workspaces').doc(workspaceKey).collection('classroomSnapshots').doc(classroomId)
}

// ハンドラへ差し込む I/O。読み取りはトークン doc → 教室 doc → スナップショットの順で、ハンドラが
// 前段で落とした場合は後段を呼ばない(K-4「読んでから弾く実装にしない」はハンドラ側のテストで固定)。
function buildParentPortalDeps(): ParentPortalDeps {
  return {
    loadToken: async (token) => {
      const snapshot = await studentPortalTokenRef(token).get()
      return snapshot.exists ? readStudentPortalTokenDoc(snapshot.data()) : null
    },
    loadClassroom: async (workspaceKey, classroomId) => {
      const snapshot = await firestore.collection('workspaces').doc(workspaceKey).collection('classrooms').doc(classroomId).get()
      if (!snapshot.exists) return null
      const data = snapshot.data() as FirebaseClassroomDoc | undefined
      return { name: typeof data?.name === 'string' ? data.name : '' }
    },
    loadSnapshot: async (workspaceKey, classroomId) => {
      const snapshot = await parentPortalClassroomSnapshotRef(workspaceKey, classroomId).get()
      if (!snapshot.exists) return null
      const data = snapshot.data() as FirebaseClassroomSnapshotDoc
      // 旧形式(inline data / gzip-base64)と分割形式(weekly-parts)を唯一の読み手 readClassroomSnapshotPayload が解く。
      // 組み立てられなければ例外(保護者ページは 500・空の日程を出さない・INV-14)。
      const payload = await readClassroomSnapshotPayload(parentPortalClassroomSnapshotRef(workspaceKey, classroomId), data)
      if (!payload) return null
      return { payload, savedAt: typeof data.savedAt === 'string' && data.savedAt ? data.savedAt : null }
    },
    buildScheduleView: (payload, studentId, range) => buildParentScheduleView(payload, studentId, range),
    // 公開中の講習が来月以降まで続くときは、その終了月まで「次の月」で進められる(2026-11-03 §0-8)。
    resolveRange: (input, todayKey, payload) => resolveParentScheduleRange(input, todayKey, resolveParentPublishedLectureEndDateKey(payload, todayKey)),
    // 在籍判定は盤面・日程表と同じ isActiveOnDate の写し(§F。管理データ画面の入塾日不問規則は使わない)。
    isStudentActive: (student, dateKey) => isParentStudentActiveOnDate(student, dateKey),
    isEnabled: ({ workspaceKey, id }) => isParentPortalEnabledForClassroom({ workspaceKey, id, projectId: PARENT_PORTAL_PROJECT_ID }),
    todayJst: () => toParentPortalJstDateKey(new Date()),
    nowIso: () => new Date().toISOString(),
    // 回数制限(§E-1): トークン×JST 日と教室×JST 時の 2 カウンタを 1 トランザクションで
    // 「読む → 判定 → **許可のときだけ** +1」する。判定と書き込み内容は
    // resolveParentMessageRateLimitOutcome(純関数)が決める。
    // ★拒否のときは 1 件も書かない: 加算していた旧実装では、1 本の漏洩QRから連打すると教室×時カウンタが
    //   上限を越え、同じ教室の他の保護者が 1 時間送れなくなった(＋書き込み課金が止まらない)。
    consumeMessageQuota: async ({ workspaceKey, classroomId, tokenDayKey, classroomHourKey }) => {
      const collection = parentPortalClassroomSnapshotRef(workspaceKey, classroomId).collection('parentPortalRateLimits')
      const tokenRef = collection.doc(tokenDayKey)
      const classroomRef = collection.doc(classroomHourKey)
      return firestore.runTransaction(async (transaction) => {
        const [tokenSnapshot, classroomSnapshot] = await transaction.getAll(tokenRef, classroomRef)
        const outcome = resolveParentMessageRateLimitOutcome({
          tokenCounter: tokenSnapshot.exists ? tokenSnapshot.data() : null,
          classroomCounter: classroomSnapshot.exists ? classroomSnapshot.data() : null,
          nowIso: new Date().toISOString(),
        })
        if (outcome.writes) {
          transaction.set(tokenRef, outcome.writes.token)
          transaction.set(classroomRef, outcome.writes.classroom)
        }
        return { allowed: outcome.allowed, error: outcome.error }
      })
    },
    // 同じコマの連絡が既にあるか(決定的 messageId)。回数制限の**前**に見るので、二重タップで枠を食わない。
    hasAbsenceNotice: async ({ workspaceKey, classroomId, messageId }) => {
      const snapshot = await parentPortalClassroomSnapshotRef(workspaceKey, classroomId).collection('parentMessages').doc(messageId).get()
      return snapshot.exists
    },
    // ★`absenceKey` の**単一フィールド範囲条件だけ**で引く(orderBy を足さない)。
    //   documentId や別フィールドで並べ替えると複合インデックスが要り、FAILED_PRECONDITION →
    //   画面には INTERNAL しか出ない(2026-09-12 の教訓)。指紋が先頭なので他生徒の連絡はキー空間ごと外れる。
    loadAbsenceNotices: async ({ workspaceKey, classroomId, startKey, endKey }) => {
      const query = await parentPortalClassroomSnapshotRef(workspaceKey, classroomId).collection('parentMessages')
        .where('absenceKey', '>=', startKey)
        .where('absenceKey', '<=', endKey)
        .limit(PARENT_ABSENCE_NOTICE_QUERY_LIMIT)
        .get()
      return query.docs.map((doc) => doc.data())
    },
    saveMessage: async ({ workspaceKey, classroomId, messageId, doc }) => {
      // 文書 ID は決定的(abs-{指紋}-{日付}-{限})。create なので同じコマの二重連絡は Firestore が原子的に弾く。
      try {
        await parentPortalClassroomSnapshotRef(workspaceKey, classroomId).collection('parentMessages').doc(messageId).create(doc)
        return { created: true }
      } catch (error) {
        // ALREADY_EXISTS だけを「二重連絡(409)」に変える。他の失敗は投げ直して 500 にする
        // (握り潰すと保存できていないのに「受け付けています」と返してしまう)。
        if (isAlreadyExistsError(error)) return { created: false }
        throw error
      }
    },
  }
}

// GET のスロットル(§0-2・レビュー指摘 2026-09-13)。GET は Firestore へ書かないので、回数制限も
// 「書かない」形にする: このインスタンスのメモリでトークン指紋ごとに件数を数える。1 GET はトークン doc +
// 教室 doc + **教室スナップショット(gzip 解凍)** の読み取りなので、無制限だと漏洩QR 1 枚で読み取りと CPU を
// 増幅できる。インスタンス単位なので厳密な上限ではない(maxInstances と合わせた歯止め)。
const parentPortalGetThrottleBuckets = new Map<string, ParentPortalGetThrottleBucket>()

function allowParentPortalGet(token: string): boolean {
  const key = buildParentPortalTokenFingerprint(token)
  const nowMs = Date.now()
  const decision = decideParentPortalGetThrottle(parentPortalGetThrottleBuckets.get(key), nowMs)
  parentPortalGetThrottleBuckets.set(key, decision.bucket)
  pruneParentPortalGetThrottleKeys(parentPortalGetThrottleBuckets, nowMs)
  return decision.allowed
}

// 公開 API `/api/parent/{token}`(Hosting rewrite → この関数)。GET = 日程、POST = 室長への連絡。認証なし(ベアラートークン)。
// CORS は本番/staging のホスティングと開発(localhost)に限定する(§G-2「必要最小限」。ページは Hosting rewrite 経由
// なので本来は同一オリジンで、全許可にする理由がない)。maxInstances で暴走コストを抑える。
export const parentPortalApi = onRequest({
  cors: [/^https:\/\/komahyouapp-prod\.web\.app$/, /^https:\/\/komahyouapp-staging\.web\.app$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/],
  region: process.env.FUNCTION_REGION ?? 'asia-northeast1',
  maxInstances: 10,
}, async (req, res) => {
  // 古い日程を端末キャッシュで見せない(§C)。エラー応答も含めて全応答に付ける。
  res.set('Cache-Control', 'no-store')
  const token = extractTokenFromPath(req.path)
  const tokenPrefix = toParentPortalTokenPrefix(token)
  try {
    if (req.method === 'GET') {
      if (!allowParentPortalGet(token)) {
        logger.warn('[parentPortalApi] get throttled', { tokenPrefix })
        res.status(429).json({ error: PARENT_PORTAL_ERROR_TOO_MANY_REQUESTS })
        return
      }
      const result = await handleParentPortalGet({ token, from: req.query.from, to: req.query.to }, buildParentPortalDeps())
      res.status(result.status).json(result.body)
      return
    }
    if (req.method === 'POST') {
      const result = await handleParentPortalPost({ token, rawBody: req.body }, buildParentPortalDeps())
      if (result.status === 429) {
        logger.warn('[parentPortalApi] rate limited', { tokenPrefix })
      }
      res.status(result.status).json(result.body)
      return
    }
    res.status(405).json({ error: PARENT_PORTAL_ERROR_METHOD_NOT_ALLOWED })
  } catch (error) {
    // ★ログはトークン先頭 6 文字だけ。本文・生徒名・トークン全文を残さない(§G-1)。
    // Firestore の例外メッセージは文書パスを含むことがあるため、トークン文字列が混じっていたら伏せる。
    const rawMessage = error instanceof Error ? error.message : String(error)
    const message = token ? rawMessage.split(token).join(`${tokenPrefix}…`) : rawMessage
    logger.error('[parentPortalApi] unexpected error', { tokenPrefix, method: req.method, message })
    res.status(500).json({ error: PARENT_PORTAL_ERROR_INTERNAL })
  }
})

// 想定外の例外を HttpsError('internal', 平易な文言, { reason: 原因 }) に包む(getStudentLessonHistory と同じ理由: 包まないと
// 汎用の INTERNAL しか返らず原因が分からない・確認リスト v1.5.504 h-2)。HttpsError はそのまま通す。
function toParentPortalHttpsError(functionName: string, error: unknown): HttpsError {
  if (error instanceof HttpsError) return error
  const message = error instanceof Error ? error.message : String(error)
  logger.error(`[${functionName}] unexpected error`, { message, stack: error instanceof Error ? error.stack : undefined })
  // 画面には原因の英文を出さない(2026-10 文言見直し)。原因は上の logger と details(reason)に残す。
  return new HttpsError('internal', '処理できませんでした。時間をおいてお試しください。', { reason: message.slice(0, 300) })
}

// 機能フラグ(§H)はサーバー側でも評価する(クライアントで隠すだけにしない)。
// 判定は登録台帳の (workspaceKey, 教室ID)。教室名は見ない(2026-09-16・docs/spec-multi-tenant.md)。
async function requireParentPortalEnabledClassroom(workspaceKey: string, classroomId: string) {
  if (!isParentPortalEnabledForClassroom({ workspaceKey, id: classroomId, projectId: PARENT_PORTAL_PROJECT_ID })) {
    throw new HttpsError('failed-precondition', '保護者用QRはこの教室ではまだ利用できません。')
  }
}

// 名簿(保存済みスナップショット)にその生徒が実在するか。発行時のゴミ文書と、名簿から消えた生徒への
// 発行を防ぐ。在籍(退塾・卒業)はここでは見ない: 閲覧可否は API 側が当日の日付で判定する(§G-2 4 段目)。
async function requireParentPortalStudentExists(workspaceKey: string, classroomId: string, studentId: string) {
  const snapshotRef = firestore.collection('workspaces').doc(workspaceKey).collection('classroomSnapshots').doc(classroomId)
  const snapshot = await snapshotRef.get()
  const payload = snapshot.exists ? await readClassroomSnapshotPayload(snapshotRef, snapshot.data() as FirebaseClassroomSnapshotDoc) : null
  if (!payload || !findParentPortalStudent(payload, studentId)) {
    throw new HttpsError('not-found', 'この生徒が見つかりません。基本データを保存してからもう一度お試しください。')
  }
}

// 索引(owner)とそれが指すトークン doc をトランザクション内で読む。索引が無ければ両方 null。
async function loadStudentPortalOwnerAndToken(transaction: FirebaseFirestore.Transaction, classroomId: string, studentId: string) {
  const ownerSnapshot = await transaction.get(studentPortalOwnerRef(buildStudentPortalOwnerId(classroomId, studentId)))
  const existingOwner = ownerSnapshot.exists ? readStudentPortalOwnerDoc(ownerSnapshot.data()) : null
  if (!existingOwner) return { existingOwner: null, existingToken: null }
  const tokenSnapshot = await transaction.get(studentPortalTokenRef(existingOwner.token))
  const existingToken = tokenSnapshot.exists ? readStudentPortalTokenDoc(tokenSnapshot.data()) : null
  return { existingOwner, existingToken }
}

// resolveIssueDecision / resolveRevokeDecision が返した書き込みをそのまま適用する(判断はここでしない)。
function applyStudentPortalTokenWrites(transaction: FirebaseFirestore.Transaction, writes: StudentPortalTokenWrite[]) {
  for (const write of writes) {
    switch (write.op) {
      case 'revokeToken':
        // 失効は不可逆(§B-2)。revokedAt を埋めるだけで doc は消さない(410 の根拠として残す)。
        transaction.update(studentPortalTokenRef(write.token), { revokedAt: write.revokedAt, revokedReason: write.revokedReason })
        break
      case 'createToken':
        // create = 同じトークンが既にあれば失敗(乱数衝突・再送の二重発行を防ぐ)。
        transaction.create(studentPortalTokenRef(write.token), write.doc)
        break
      case 'setOwner':
        transaction.set(studentPortalOwnerRef(write.ownerId), write.doc)
        break
      case 'deleteOwner':
        transaction.delete(studentPortalOwnerRef(write.ownerId))
        break
    }
  }
}

// 発行(getOrIssue・冪等)。基本データの「QR」ボタン初回押下で呼ばれ、有効トークンがあればそれを返す。
// reissue=true で旧トークンを `revokedReason='reissue'` にしてから新規発行(有効は常に 1 本・§B-2)。
export const issueStudentPortalToken = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  try {
    const parsed = normalizeIssueRequest(request.data)
    if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
    const { workspaceKey, classroomId, studentId, reissue } = parsed.value
    const memberRef = await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)
    await requireParentPortalEnabledClassroom(workspaceKey, classroomId)
    // 名簿に居ない生徒のトークンを作らない(ゴミ文書と、名簿から消えた生徒への発行を防ぐ)。
    // 在籍(退塾・卒業)まではここで見ない: 発行そのものは在籍判定の前でも起こりうる(未来入塾の生徒へ先に配る)。
    // 閲覧可否は API 側の在籍検証(§G-2 4 段目)が当日の日付で決める。
    await requireParentPortalStudentExists(workspaceKey, classroomId, studentId)

    const nowIso = new Date().toISOString()
    const newToken = generateStudentPortalToken()
    const decision = await firestore.runTransaction(async (transaction) => {
      const { existingOwner, existingToken } = await loadStudentPortalOwnerAndToken(transaction, classroomId, studentId)
      const resolved = resolveIssueDecision({
        existingOwner,
        existingToken,
        reissue,
        nowIso,
        newToken,
        // createdByUid はサーバーが付ける(自己申告にしない・§B-1)。
        issuer: { workspaceKey, classroomId, studentId, createdByUid: memberRef.id },
      })
      applyStudentPortalTokenWrites(transaction, resolved.writes)
      return resolved
    })

    const tokenPrefix = toParentPortalTokenPrefix(decision.token)
    logger.info('[issueStudentPortalToken] done', { classroomId, studentId, reissued: decision.reissued, writes: decision.writes.length, tokenPrefix })
    return { token: decision.token, reissued: decision.reissued }
  } catch (error) {
    throw toParentPortalHttpsError('issueStudentPortalToken', error)
  }
})

// 明示失効(manual)／名簿削除に伴う失効(studentDeleted)。不可逆(復活させない。必要なら再発行)。
export const revokeStudentPortalToken = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  try {
    const parsed = normalizeRevokeRequest(request.data)
    if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
    const { workspaceKey, classroomId, studentId, reason } = parsed.value
    await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)

    const nowIso = new Date().toISOString()
    const decision = await firestore.runTransaction(async (transaction) => {
      const { existingOwner, existingToken } = await loadStudentPortalOwnerAndToken(transaction, classroomId, studentId)
      const resolved = resolveRevokeDecision({ existingOwner, existingToken, reason, nowIso, classroomId, studentId })
      applyStudentPortalTokenWrites(transaction, resolved.writes)
      return resolved
    })

    logger.info('[revokeStudentPortalToken] done', { classroomId, studentId, reason, revoked: decision.revoked })
    return { revoked: decision.revoked }
  } catch (error) {
    throw toParentPortalHttpsError('revokeStudentPortalToken', error)
  }
})

// 室長が盤面側で連絡を処理したときの既読化(§E-2・2026-09-18 で 2 段になった)。サーバー時刻で**部分更新**する
// (他のフィールドは触らない。QR提出の markNotified と同じ作法)。
//  - stage='acknowledged' … 四択を押した時点。acknowledgedAt(＋resolution)だけ。保護者ページに「教室確認済」が出る。
//  - stage='notified'(省略時) … 処理完了(盤面保存済み / 「何もしない」)。未読購読から外れる。既読は上書きしない。
// 書き込み内容の決定は resolveParentMessageMarkWrites(純関数・テスト済み)。
export const markParentMessagesNotified = onCall({ invoker: 'public', timeoutSeconds: 60 }, async (request) => {
  try {
    const parsed = normalizeMarkNotifiedRequest(request.data)
    if (!parsed.ok) throw new HttpsError('invalid-argument', parsed.reason)
    const { workspaceKey, classroomId, messageIds, stage, resolution } = parsed.value
    await requireClassroomAccessMember(request.auth?.uid, workspaceKey, classroomId)

    // 対象は必ず「その教室の」parentMessages(パスで教室分離。他教室の ID を渡しても存在しないので何もしない)。
    const collection = parentPortalClassroomSnapshotRef(workspaceKey, classroomId).collection('parentMessages')
    const snapshots = await firestore.getAll(...messageIds.map((messageId) => collection.doc(messageId)))
    const writes = resolveParentMessageMarkWrites(
      snapshots.map((snapshot) => ({
        id: snapshot.id,
        exists: snapshot.exists,
        notifiedAt: snapshot.data()?.notifiedAt,
        acknowledgedAt: snapshot.data()?.acknowledgedAt,
      })),
      { stage, resolution, nowIso: new Date().toISOString() },
    )
    if (writes.length > 0) {
      const batch = firestore.batch()
      for (const write of writes) {
        batch.update(collection.doc(write.id), write.update)
      }
      await batch.commit()
    }

    logger.info('[markParentMessagesNotified] done', { classroomId, stage, requested: messageIds.length, updated: writes.length })
    return { updated: writes.length }
  } catch (error) {
    throw toParentPortalHttpsError('markParentMessagesNotified', error)
  }
})
