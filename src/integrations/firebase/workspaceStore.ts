import { collection, doc, getDoc, getDocs, query, where, type DocumentReference, type Firestore } from 'firebase/firestore'
import { WORKSPACE_SNAPSHOT_SCHEMA_VERSION, type AppSnapshotPayload, type ClassroomSettings, type PersistedBoardState, type WorkspaceClassroom, type WorkspaceClassroomLoadFailure, type WorkspaceSnapshot, type WorkspaceUser, type WorkspaceUserRole } from '../../types/appState'
import type { SlotCell } from '../../components/schedule-board/types'
import { getFirebaseFirestoreInstance } from './client'
import { getFirebaseBackendConfig } from './config'
import { clearClassroomSnapshotPartsLedger, recordClassroomSnapshotPartsLedgerFromLoad } from './classroomSnapshotPartsLedger'
import { clearClassroomSnapshotVersions, setClassroomSnapshotVersion } from './classroomSnapshotVersions'
import { isSnapshotPartsManifest, SNAPSHOT_PARTS_SUBCOLLECTION } from '../../utils/classroomSnapshotParts'
import { buildSnapshotPartsLoadFailedMessage, isSnapshotPartsAssemblyError, readSnapshotPartsPayloadInBrowser } from './snapshotPartsClientRead'

const FIREBASE_COMPRESSED_SNAPSHOT_ENCODING = 'gzip-base64'
const FIREBASE_CHUNKED_COMPRESSED_SNAPSHOT_ENCODING = 'gzip-base64-chunked'
const FIREBASE_SPLIT_SNAPSHOT_ENCODING = 'split-documents'

type DecompressionStreamConstructor = new (format: 'gzip') => TransformStream

type FirebaseWorkspaceMemberDoc = {
  displayName: string
  email: string
  role: WorkspaceUserRole
  assignedClassroomId: string | null
  /** 請求画面の許可フラグ(P-11 ④ 第 1 段)。tools/provision-workspace.mjs が developer 会員に true を書く。 */
  billingAllowed?: boolean
}

type FirebaseClassroomDoc = {
  name: string
  contractStatus: WorkspaceClassroom['contractStatus']
  contractStartDate: string
  contractEndDate: string
  managerUserId: string
  isTemporarilySuspended?: boolean
  temporarySuspensionReason?: string
  updatedAt?: string
}

type FirebaseClassroomSnapshotDoc = {
  schemaVersion: number
  savedAt: string
  data?: FirebaseAppSnapshotPayload
  dataEncoding?: typeof FIREBASE_COMPRESSED_SNAPSHOT_ENCODING
    | typeof FIREBASE_CHUNKED_COMPRESSED_SNAPSHOT_ENCODING
    | typeof FIREBASE_SPLIT_SNAPSHOT_ENCODING
  compressedData?: string
  chunkCount?: number
  chunkSetId?: string
  splitSetId?: string
  shellDocId?: string
  settingsDocId?: string
  settingsCoreDocId?: string
  settingsTemplateDocId?: string
  settingsRegularTemplateDocId?: string
  settingsTemplateHistoryDocId?: string
  settingsPreTemplateRegularLessonsDocId?: string
  settingsPreTemplateRegularLessonDocIds?: string[]
  settingsInitialStocksDocId?: string
  boardMetaDocId?: string
  boardUiDocId?: string
  boardStockDocId?: string
  basicDataDocId?: string
  basicManagersDocId?: string
  basicTeachersDocId?: string
  basicStudentsDocId?: string
  basicRegularLessonsDocId?: string
  basicRegularLessonDocIds?: string[]
  basicGroupLessonsDocId?: string
  rulesDocId?: string
  boardWeekDocIds?: string[]
  boardWeekCount?: number
  dataByteLength?: number
  compressedByteLength?: number
  updatedBy: string
  updatedAt: string
  // A1: 楽観ロック用の版数。保存ごとに +1。旧データには無いので optional。
  version?: number
  // 週単位の分割保存(docs/spec-save-restore.md §9-3-4): この印があれば目次(中身は snapshotParts/ の部品)。
  // 目次の項目の正本は src/utils/classroomSnapshotParts.ts の SnapshotPartsManifest(読み手はそちらで検査する)。
  storageFormat?: string
}

type FirebaseClassroomSnapshotChunkDoc = {
  index: number
  data: string
  chunkSetId?: string
  updatedAt: string
}

type FirebaseClassroomSettingsDoc = {
  settings: ClassroomSettings
  savedAt: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSplitShellDoc = Pick<FirebaseAppSnapshotPayload, 'screen'> & {
  classroomSettings?: ClassroomSettings
  boardState?: FirebasePersistedBoardState | null
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSplitSettingsDoc = {
  classroomSettings: ClassroomSettings
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsCoreDoc = Pick<ClassroomSettings,
  'closedWeekdays'
  | 'holidayDates'
  | 'forceOpenDates'
  | 'deskCount'
  | 'scheduleNotes'
  | 'scheduleHeader'
  | 'boardShareToken'
  | 'initialSetupCompletedAt'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsTemplateDoc = Pick<ClassroomSettings,
  'regularLessonTemplate'
  | 'regularLessonTemplateHistory'
  | 'preTemplateRegularLessons'
  | 'templateFreezeBeforeDate'
  | 'initialSetupMakeupStocks'
  | 'initialSetupLectureStocks'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsRegularTemplateDoc = Pick<ClassroomSettings,
  'regularLessonTemplate'
  | 'templateFreezeBeforeDate'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsTemplateHistoryDoc = Pick<ClassroomSettings, 'regularLessonTemplateHistory'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsPreTemplateRegularLessonsDoc = Pick<ClassroomSettings, 'preTemplateRegularLessons'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsPreTemplateRegularLessonChunkDoc = Pick<ClassroomSettings, 'preTemplateRegularLessons'> & {
  index: number
  splitSetId: string
  savedAt: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSettingsInitialStocksDoc = Pick<ClassroomSettings,
  'initialSetupMakeupStocks'
  | 'initialSetupLectureStocks'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBoardMetaDoc = Omit<FirebasePersistedBoardState, 'weeks'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBoardUiDoc = Pick<FirebasePersistedBoardState,
  'weekIndex'
  | 'selectedCellId'
  | 'selectedDeskIndex'
  | 'isLectureStockOpen'
  | 'isMakeupStockOpen'
  | 'studentScheduleRange'
  | 'teacherScheduleRange'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBoardStockDoc = Pick<FirebasePersistedBoardState,
  'suppressedRegularLessonOccurrences'
  | 'scheduleCountAdjustments'
  | 'manualMakeupAdjustments'
  | 'suppressedMakeupOrigins'
  | 'fallbackMakeupStudents'
  | 'manualLectureStockCounts'
  | 'manualLectureStockOrigins'
  | 'fallbackLectureStockStudents'
  // spec-group-lesson §G: 集団授業の割当/出欠。分割読込(boardUi && boardStock)経路でも
  // 復元されるよう Pick に含める（含めないと往復で消える）。
  | 'groupClassEntries'
  // spec-template-behavior Q24-3: テンプレ差分反映の保留マップ。分割読込経路でも往復させる（含めないと往復で消える）。
  | 'templatePendingDesks'
> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSplitBasicDataDoc = Pick<FirebaseAppSnapshotPayload, 'managers' | 'teachers' | 'students' | 'regularLessons' | 'groupLessons'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicManagersDoc = Pick<FirebaseAppSnapshotPayload, 'managers'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicTeachersDoc = Pick<FirebaseAppSnapshotPayload, 'teachers'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicStudentsDoc = Pick<FirebaseAppSnapshotPayload, 'students'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicRegularLessonsDoc = Pick<FirebaseAppSnapshotPayload, 'regularLessons'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicRegularLessonChunkDoc = Pick<FirebaseAppSnapshotPayload, 'regularLessons'> & {
  index: number
  splitSetId: string
  savedAt: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBasicGroupLessonsDoc = Pick<FirebaseAppSnapshotPayload, 'groupLessons'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomSplitRulesDoc = Pick<FirebaseAppSnapshotPayload, 'specialSessions' | 'autoAssignRules' | 'pairConstraints'> & {
  savedAt: string
  splitSetId: string
  updatedBy: string
  updatedAt: string
}

type FirebaseClassroomBoardWeekDoc = FirebasePersistedBoardWeek & {
  index: number
  splitSetId: string
  savedAt: string
  updatedBy: string
  updatedAt: string
}

type FirebasePersistedBoardWeek = {
  cells: SlotCell[]
}

type FirebasePersistedBoardState = Omit<PersistedBoardState, 'weeks'> & {
  weeks: FirebasePersistedBoardWeek[]
}

type FirebaseAppSnapshotPayload = Omit<AppSnapshotPayload, 'boardState'> & {
  boardState: FirebasePersistedBoardState | null
}

function requireFirestore() {
  const firestore = getFirebaseFirestoreInstance()
  if (!firestore) {
    // 開発者向けの原因(画面には出さない): Firebase の接続情報(.env の VITE_FIREBASE_*)が未設定。
    console.error('[workspaceStore] Firestore を初期化できません。.env の Firebase 接続情報を確認してください。')
    throw new Error('接続設定がされていません。開発者へご連絡ください。')
  }
  return firestore
}

function getWorkspaceRef(firestore: Firestore) {
  const config = getFirebaseBackendConfig()
  return doc(firestore, 'workspaces', config.workspaceKey)
}

function getMembersCollection(firestore: Firestore) {
  return collection(getWorkspaceRef(firestore), 'members')
}

function getClassroomsCollection(firestore: Firestore) {
  return collection(getWorkspaceRef(firestore), 'classrooms')
}

function getSnapshotsCollection(firestore: Firestore) {
  return collection(getWorkspaceRef(firestore), 'classroomSnapshots')
}

function getClassroomSettingsCollection(firestore: Firestore) {
  return collection(getWorkspaceRef(firestore), 'classroomSettings')
}

function getSnapshotChunksCollection(snapshotRef: DocumentReference) {
  return collection(snapshotRef, 'chunks')
}

function getSnapshotPartsCollection(snapshotRef: DocumentReference) {
  return collection(snapshotRef, 'parts')
}

// 週単位の分割保存の部品(2026-10-27)。旧 chunks / parts / boardWeeks とは別名(取り違え防止)。
function getSnapshotWeeklyPartsCollection(snapshotRef: DocumentReference) {
  return collection(snapshotRef, SNAPSHOT_PARTS_SUBCOLLECTION)
}

function getSnapshotBoardWeeksCollection(snapshotRef: DocumentReference) {
  return collection(snapshotRef, 'boardWeeks')
}

function toWorkspaceUser(userId: string, data: FirebaseWorkspaceMemberDoc): WorkspaceUser {
  return {
    id: userId,
    name: data.displayName?.trim() || data.email?.trim() || userId,
    email: data.email?.trim() || '',
    role: data.role,
    assignedClassroomId: data.assignedClassroomId ?? null,
    // true のときだけ載せる(undefined キーを作らない: 既存のスナップショット比較・保存 payload を汚さない)。
    ...(data.billingAllowed === true ? { billingAllowed: true } : {}),
  }
}

function deserializeBoardState(boardState: FirebasePersistedBoardState | PersistedBoardState | null | undefined): PersistedBoardState | null {
  if (!boardState) return null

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

function deserializeSnapshotPayload(payload: FirebaseAppSnapshotPayload | AppSnapshotPayload | null | undefined): AppSnapshotPayload | null {
  if (!payload) return null

  return {
    ...payload,
    boardState: deserializeBoardState(payload.boardState),
  }
}

function fromBase64(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function getDecompressionStreamConstructor() {
  return (globalThis as { DecompressionStream?: DecompressionStreamConstructor }).DecompressionStream
}

async function gunzipBase64ToText(value: string) {
  const DecompressionStreamClass = getDecompressionStreamConstructor()
  if (!DecompressionStreamClass) {
    throw new Error('このブラウザでは開けません。Chrome か Edge の最新版でお使いください。')
  }

  const stream = new Blob([fromBase64(value)]).stream().pipeThrough(new DecompressionStreamClass('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  return new TextDecoder().decode(buffer)
}

async function readFirebaseSnapshotPayload(snapshot: FirebaseClassroomSnapshotDoc | null | undefined, snapshotRef?: DocumentReference) {
  if (!snapshot) return null

  // 週単位の分割保存(目次 + snapshotParts)。★旧 3 形式の枝より先に判定する(目次は data / compressedData を持たないので、下の
  // 枝に落ちると null=「空の教室」になり、欠けた教室を表示・保存してしまう・INV-14)。組み立てられなければ例外(空にしない)。
  if (isSnapshotPartsManifest(snapshot)) {
    if (!snapshotRef) throw new Error('教室データの参照がありません。開発者へご連絡ください。')
    return readWeeklyPartsSnapshotPayload(snapshot, snapshotRef)
  }

  if (snapshot.dataEncoding === FIREBASE_SPLIT_SNAPSHOT_ENCODING && snapshotRef) {
    return readSplitSnapshotPayload(snapshot, snapshotRef)
  }

  if (snapshot.data) {
    return deserializeSnapshotPayload(snapshot.data)
  }

  if (snapshot.dataEncoding === FIREBASE_COMPRESSED_SNAPSHOT_ENCODING && typeof snapshot.compressedData === 'string' && snapshot.compressedData) {
    const json = await gunzipBase64ToText(snapshot.compressedData)
    return deserializeSnapshotPayload(JSON.parse(json) as FirebaseAppSnapshotPayload)
  }

  if (snapshot.dataEncoding === FIREBASE_CHUNKED_COMPRESSED_SNAPSHOT_ENCODING && snapshotRef) {
    const chunkSetId = snapshot.chunkSetId
    const chunksCollection = getSnapshotChunksCollection(snapshotRef)
    const chunkSnapshots = await getDocs(chunkSetId
      ? query(chunksCollection, where('chunkSetId', '==', chunkSetId))
      : chunksCollection)
    const compressedData = chunkSnapshots.docs
      .map((entry) => entry.data() as FirebaseClassroomSnapshotChunkDoc)
      .filter((entry) => chunkSetId ? entry.chunkSetId === chunkSetId : !entry.chunkSetId)
      .sort((left, right) => left.index - right.index)
      .slice(0, Math.max(0, snapshot.chunkCount ?? 0))
      .map((entry) => entry.data)
      .join('')
    if (compressedData) {
      const json = await gunzipBase64ToText(compressedData)
      return deserializeSnapshotPayload(JSON.parse(json) as FirebaseAppSnapshotPayload)
    }
  }

  return null
}

// 分割形式(weekly-parts)の目次から教室データ全体を組み立てる(docs/spec-save-restore.md §9-5)。部品は目次が指す文書 ID だけを
// 並列 getDoc で取る(サブコレクション全体は読まない)。読み手の共通手順(欠けたら目次を 1 回読み直す・fail-closed)は共有純関数。
async function readWeeklyPartsSnapshotPayload(snapshot: FirebaseClassroomSnapshotDoc, snapshotRef: DocumentReference): Promise<AppSnapshotPayload> {
  const partsCollection = getSnapshotWeeklyPartsCollection(snapshotRef)
  const assembled = await readSnapshotPartsPayloadInBrowser(snapshot, {
    getPartDoc: async (docId) => {
      const partSnapshot = await getDoc(doc(partsCollection, docId))
      return partSnapshot.exists() ? partSnapshot.data() : null
    },
    getManifest: async () => {
      const latest = await getDoc(snapshotRef)
      return latest.exists() ? latest.data() : null
    },
    gunzipBase64ToText,
  })
  // 共有関数の組み立て結果は今日の deserializeSnapshotPayload と同じ形(同一性の約束 §9-5-1)。
  return assembled as unknown as AppSnapshotPayload
}

async function readSplitSnapshotPayload(snapshot: FirebaseClassroomSnapshotDoc, snapshotRef: DocumentReference) {
  const splitSetId = snapshot.splitSetId
  const usesSplitBasicDocIds = Boolean(snapshot.basicManagersDocId
    && snapshot.basicTeachersDocId
    && snapshot.basicStudentsDocId
    && (snapshot.basicRegularLessonsDocId || Array.isArray(snapshot.basicRegularLessonDocIds))
    && snapshot.basicGroupLessonsDocId)
  const usesDocIds = Boolean(snapshot.shellDocId && (snapshot.basicDataDocId || usesSplitBasicDocIds) && snapshot.rulesDocId)
  const preTemplateRegularLessonDocIds = snapshot.settingsPreTemplateRegularLessonDocIds ?? []
  const basicRegularLessonDocIds = snapshot.basicRegularLessonDocIds ?? []
  if (!splitSetId && !usesDocIds) return null

  const partsCollection = getSnapshotPartsCollection(snapshotRef)
  const boardWeeksCollection = getSnapshotBoardWeeksCollection(snapshotRef)
  const boardWeekDocIds = snapshot.boardWeekDocIds ?? []
  const [shellSnapshot, settingsSnapshot, settingsCoreSnapshot, settingsTemplateSnapshot, settingsRegularTemplateSnapshot, settingsTemplateHistorySnapshot, settingsPreTemplateRegularLessonsSnapshot, settingsPreTemplateRegularLessonChunkSnapshots, settingsInitialStocksSnapshot, boardMetaSnapshot, boardUiSnapshot, boardStockSnapshot, basicDataSnapshot, basicManagersSnapshot, basicTeachersSnapshot, basicStudentsSnapshot, basicRegularLessonsSnapshot, basicRegularLessonChunkSnapshots, basicGroupLessonsSnapshot, rulesSnapshot, boardWeekResults] = await Promise.all([
    getDoc(doc(partsCollection, snapshot.shellDocId ?? `${splitSetId}_shell`)),
    snapshot.settingsDocId ? getDoc(doc(partsCollection, snapshot.settingsDocId)) : Promise.resolve(null),
    snapshot.settingsCoreDocId ? getDoc(doc(partsCollection, snapshot.settingsCoreDocId)) : Promise.resolve(null),
    snapshot.settingsTemplateDocId ? getDoc(doc(partsCollection, snapshot.settingsTemplateDocId)) : Promise.resolve(null),
    snapshot.settingsRegularTemplateDocId ? getDoc(doc(partsCollection, snapshot.settingsRegularTemplateDocId)) : Promise.resolve(null),
    snapshot.settingsTemplateHistoryDocId ? getDoc(doc(partsCollection, snapshot.settingsTemplateHistoryDocId)) : Promise.resolve(null),
    snapshot.settingsPreTemplateRegularLessonsDocId ? getDoc(doc(partsCollection, snapshot.settingsPreTemplateRegularLessonsDocId)) : Promise.resolve(null),
    Promise.all(preTemplateRegularLessonDocIds.map((docId) => getDoc(doc(partsCollection, docId)))),
    snapshot.settingsInitialStocksDocId ? getDoc(doc(partsCollection, snapshot.settingsInitialStocksDocId)) : Promise.resolve(null),
    snapshot.boardMetaDocId ? getDoc(doc(partsCollection, snapshot.boardMetaDocId)) : Promise.resolve(null),
    snapshot.boardUiDocId ? getDoc(doc(partsCollection, snapshot.boardUiDocId)) : Promise.resolve(null),
    snapshot.boardStockDocId ? getDoc(doc(partsCollection, snapshot.boardStockDocId)) : Promise.resolve(null),
    snapshot.basicDataDocId ? getDoc(doc(partsCollection, snapshot.basicDataDocId)) : Promise.resolve(null),
    snapshot.basicManagersDocId ? getDoc(doc(partsCollection, snapshot.basicManagersDocId)) : Promise.resolve(null),
    snapshot.basicTeachersDocId ? getDoc(doc(partsCollection, snapshot.basicTeachersDocId)) : Promise.resolve(null),
    snapshot.basicStudentsDocId ? getDoc(doc(partsCollection, snapshot.basicStudentsDocId)) : Promise.resolve(null),
    snapshot.basicRegularLessonsDocId ? getDoc(doc(partsCollection, snapshot.basicRegularLessonsDocId)) : Promise.resolve(null),
    Promise.all(basicRegularLessonDocIds.map((docId) => getDoc(doc(partsCollection, docId)))),
    snapshot.basicGroupLessonsDocId ? getDoc(doc(partsCollection, snapshot.basicGroupLessonsDocId)) : Promise.resolve(null),
    getDoc(doc(partsCollection, snapshot.rulesDocId ?? `${splitSetId}_rules`)),
    usesDocIds
      ? Promise.all(boardWeekDocIds.map((docId) => getDoc(doc(boardWeeksCollection, docId))))
      : getDocs(query(boardWeeksCollection, where('splitSetId', '==', splitSetId))),
  ])

  if (!shellSnapshot.exists() || (!basicDataSnapshot?.exists() && !usesSplitBasicDocIds) || !rulesSnapshot.exists()) return null
  const shell = shellSnapshot.data() as FirebaseClassroomSplitShellDoc
  const settings = settingsSnapshot?.exists() ? settingsSnapshot.data() as FirebaseClassroomSplitSettingsDoc : null
  const settingsCore = settingsCoreSnapshot?.exists() ? settingsCoreSnapshot.data() as FirebaseClassroomSettingsCoreDoc : null
  const settingsTemplate = settingsTemplateSnapshot?.exists() ? settingsTemplateSnapshot.data() as FirebaseClassroomSettingsTemplateDoc : null
  const settingsRegularTemplate = settingsRegularTemplateSnapshot?.exists() ? settingsRegularTemplateSnapshot.data() as FirebaseClassroomSettingsRegularTemplateDoc : null
  const settingsTemplateHistory = settingsTemplateHistorySnapshot?.exists() ? settingsTemplateHistorySnapshot.data() as FirebaseClassroomSettingsTemplateHistoryDoc : null
  const settingsPreTemplateRegularLessons = settingsPreTemplateRegularLessonsSnapshot?.exists() ? settingsPreTemplateRegularLessonsSnapshot.data() as FirebaseClassroomSettingsPreTemplateRegularLessonsDoc : null
  const settingsPreTemplateRegularLessonChunks = settingsPreTemplateRegularLessonChunkSnapshots
    .filter((entry) => entry.exists())
    .map((entry) => entry.data() as FirebaseClassroomSettingsPreTemplateRegularLessonChunkDoc)
  const settingsInitialStocks = settingsInitialStocksSnapshot?.exists() ? settingsInitialStocksSnapshot.data() as FirebaseClassroomSettingsInitialStocksDoc : null
  const boardMeta = boardMetaSnapshot?.exists() ? boardMetaSnapshot.data() as FirebaseClassroomBoardMetaDoc : null
  const boardUi = boardUiSnapshot?.exists() ? boardUiSnapshot.data() as FirebaseClassroomBoardUiDoc : null
  const boardStock = boardStockSnapshot?.exists() ? boardStockSnapshot.data() as FirebaseClassroomBoardStockDoc : null
  const basicData = basicDataSnapshot?.exists() ? basicDataSnapshot.data() as FirebaseClassroomSplitBasicDataDoc : null
  const basicManagers = basicManagersSnapshot?.exists() ? basicManagersSnapshot.data() as FirebaseClassroomBasicManagersDoc : null
  const basicTeachers = basicTeachersSnapshot?.exists() ? basicTeachersSnapshot.data() as FirebaseClassroomBasicTeachersDoc : null
  const basicStudents = basicStudentsSnapshot?.exists() ? basicStudentsSnapshot.data() as FirebaseClassroomBasicStudentsDoc : null
  const basicRegularLessons = basicRegularLessonsSnapshot?.exists() ? basicRegularLessonsSnapshot.data() as FirebaseClassroomBasicRegularLessonsDoc : null
  const basicRegularLessonChunks = basicRegularLessonChunkSnapshots
    .filter((entry) => entry.exists())
    .map((entry) => entry.data() as FirebaseClassroomBasicRegularLessonChunkDoc)
  const basicGroupLessons = basicGroupLessonsSnapshot?.exists() ? basicGroupLessonsSnapshot.data() as FirebaseClassroomBasicGroupLessonsDoc : null
  const rules = rulesSnapshot.data() as FirebaseClassroomSplitRulesDoc
  if (!usesDocIds && (
    shell.splitSetId !== splitSetId
    || (settings && settings.splitSetId !== splitSetId)
    || (settingsCore && settingsCore.splitSetId !== splitSetId)
    || (settingsTemplate && settingsTemplate.splitSetId !== splitSetId)
    || (settingsRegularTemplate && settingsRegularTemplate.splitSetId !== splitSetId)
    || (settingsTemplateHistory && settingsTemplateHistory.splitSetId !== splitSetId)
    || (settingsPreTemplateRegularLessons && settingsPreTemplateRegularLessons.splitSetId !== splitSetId)
    || settingsPreTemplateRegularLessonChunks.some((entry) => entry.splitSetId !== splitSetId)
    || (settingsInitialStocks && settingsInitialStocks.splitSetId !== splitSetId)
    || (basicData && basicData.splitSetId !== splitSetId)
    || (basicManagers && basicManagers.splitSetId !== splitSetId)
    || (basicTeachers && basicTeachers.splitSetId !== splitSetId)
    || (basicStudents && basicStudents.splitSetId !== splitSetId)
    || (basicRegularLessons && basicRegularLessons.splitSetId !== splitSetId)
    || basicRegularLessonChunks.some((entry) => entry.splitSetId !== splitSetId)
    || (basicGroupLessons && basicGroupLessons.splitSetId !== splitSetId)
    || rules.splitSetId !== splitSetId
    || (boardMeta && boardMeta.splitSetId !== splitSetId)
    || (boardUi && boardUi.splitSetId !== splitSetId)
    || (boardStock && boardStock.splitSetId !== splitSetId)
  )) return null

  const boardWeekDocs = Array.isArray(boardWeekResults) ? boardWeekResults : boardWeekResults.docs
  const weeks = boardWeekDocs
    .filter((entry) => entry.exists())
    .map((entry) => entry.data() as FirebaseClassroomBoardWeekDoc)
    .filter((entry) => usesDocIds || entry.splitSetId === splitSetId)
    .sort((left, right) => left.index - right.index)
    .slice(0, Math.max(0, snapshot.boardWeekCount ?? 0))
    .map((entry) => ({ cells: Array.isArray(entry.cells) ? entry.cells : [] }))

  const boardState = boardUi && boardStock
    ? { ...boardUi, ...boardStock, weeks }
    : (boardMeta ? { ...boardMeta, weeks } : (shell.boardState ? { ...shell.boardState, weeks } : null))
  const chunkedPreTemplateRegularLessons = preTemplateRegularLessonDocIds.length > 0 && settingsPreTemplateRegularLessonChunks.length === preTemplateRegularLessonDocIds.length
    ? settingsPreTemplateRegularLessonChunks
      .sort((left, right) => left.index - right.index)
      .flatMap((entry) => Array.isArray(entry.preTemplateRegularLessons) ? entry.preTemplateRegularLessons : [])
    : null
  const classroomSettings = settingsCore
    ? ({
      ...(settings?.classroomSettings ?? shell.classroomSettings ?? {}),
      ...settingsCore,
      ...(settingsTemplate ?? {}),
      ...(settingsRegularTemplate ?? {}),
      ...(settingsTemplateHistory ?? {}),
      ...(settingsPreTemplateRegularLessons ?? {}),
      ...(chunkedPreTemplateRegularLessons ? { preTemplateRegularLessons: chunkedPreTemplateRegularLessons } : {}),
      ...(settingsInitialStocks ?? {}),
    } as ClassroomSettings)
    : (settings?.classroomSettings ?? shell.classroomSettings)
  const mergedBasicData = {
    managers: basicManagers?.managers ?? basicData?.managers ?? [],
    teachers: basicTeachers?.teachers ?? basicData?.teachers ?? [],
    students: basicStudents?.students ?? basicData?.students ?? [],
    regularLessons: basicRegularLessonDocIds.length > 0 && basicRegularLessonChunks.length === basicRegularLessonDocIds.length
      ? basicRegularLessonChunks
        .sort((left, right) => left.index - right.index)
        .flatMap((entry) => Array.isArray(entry.regularLessons) ? entry.regularLessons : [])
      : basicRegularLessons?.regularLessons ?? basicData?.regularLessons ?? [],
    groupLessons: basicGroupLessons?.groupLessons ?? basicData?.groupLessons ?? [],
  }

  return deserializeSnapshotPayload({
    screen: shell.screen,
    classroomSettings,
    managers: mergedBasicData.managers,
    teachers: mergedBasicData.teachers,
    students: mergedBasicData.students,
    regularLessons: mergedBasicData.regularLessons,
    groupLessons: mergedBasicData.groupLessons,
    specialSessions: rules.specialSessions ?? [],
    autoAssignRules: rules.autoAssignRules ?? [],
    pairConstraints: rules.pairConstraints ?? [],
    boardState,
  } as FirebaseAppSnapshotPayload)
}

function toWorkspaceClassroom(classroomId: string, data: FirebaseClassroomDoc, snapshotData: AppSnapshotPayload | null, createEmptyClassroomPayload: () => AppSnapshotPayload): WorkspaceClassroom {
  return {
    id: classroomId,
    name: data.name?.trim() || '名称未設定の教室',
    contractStatus: data.contractStatus === 'suspended' ? 'suspended' : 'active',
    contractStartDate: data.contractStartDate ?? '',
    contractEndDate: data.contractEndDate ?? '',
    managerUserId: data.managerUserId,
    isTemporarilySuspended: Boolean(data.isTemporarilySuspended),
    temporarySuspensionReason: data.temporarySuspensionReason ?? '',
    data: snapshotData ?? createEmptyClassroomPayload(),
  }
}

function getLatestSavedAt(classrooms: FirebaseClassroomDoc[], snapshots: FirebaseClassroomSnapshotDoc[]) {
  const candidates = [
    ...classrooms.map((row) => row.updatedAt ?? ''),
    ...snapshots.map((row) => row.savedAt ?? ''),
  ].filter(Boolean)

  return candidates.sort((left, right) => right.localeCompare(left))[0] ?? new Date().toISOString()
}

async function loadWorkspaceMembership(firestore: Firestore, authenticatedUserId: string) {
  const membershipRef = doc(getMembersCollection(firestore), authenticatedUserId)
  const membershipSnapshot = await getDoc(membershipRef)
  if (!membershipSnapshot.exists()) {
    // 開発者向けの原因(画面には出さない): workspaces/{key}/members/{uid} が無い。
    console.error(`[workspaceStore] members ドキュメントがありません: workspaceKey=${getFirebaseBackendConfig().workspaceKey} uid=${authenticatedUserId}`)
    throw new Error('このアカウントはこの教室に登録されていません。開発者へご連絡ください。')
  }

  return membershipSnapshot.data() as FirebaseWorkspaceMemberDoc
}

export async function loadFirebaseWorkspaceSnapshot(params: {
  authenticatedUserId: string
  createEmptyClassroomPayload: () => AppSnapshotPayload
}) {
  const firestore = requireFirestore()
  const workspaceRef = getWorkspaceRef(firestore)
  const workspaceSnapshot = await getDoc(workspaceRef)
  if (!workspaceSnapshot.exists()) {
    // 開発者向けの原因(画面には出さない): workspaces/{key} が無い。docs/firebase-backend.md の初期セットアップを確認する。
    console.error(`[workspaceStore] workspace ドキュメントがありません: workspaceKey=${getFirebaseBackendConfig().workspaceKey}`)
    throw new Error('教室データが見つかりません。開発者へご連絡ください。')
  }

  const membership = await loadWorkspaceMembership(firestore, params.authenticatedUserId)
  const currentUser = toWorkspaceUser(params.authenticatedUserId, membership)

  const memberSnapshots = membership.role === 'developer'
    ? await getDocs(getMembersCollection(firestore))
    : null

  const users = memberSnapshots
    ? memberSnapshots.docs.map((entry) => toWorkspaceUser(entry.id, entry.data() as FirebaseWorkspaceMemberDoc))
    : [currentUser]

  const classroomDocSnapshots = membership.role === 'developer'
    ? await getDocs(getClassroomsCollection(firestore))
    : (membership.assignedClassroomId
      ? { docs: [await getDoc(doc(getClassroomsCollection(firestore), membership.assignedClassroomId))].filter((entry) => entry.exists()) }
      : { docs: [] })

  const snapshotDocSnapshots = membership.role === 'developer'
    ? await getDocs(getSnapshotsCollection(firestore))
    : (membership.assignedClassroomId
      ? { docs: [await getDoc(doc(getSnapshotsCollection(firestore), membership.assignedClassroomId))].filter((entry) => entry.exists()) }
      : { docs: [] })

  const snapshotByClassroomId = new Map(
    snapshotDocSnapshots.docs.map((entry) => {
      const data = entry.data() as FirebaseClassroomSnapshotDoc
      return [entry.id, data]
    }),
  )

  // A1: 各教室の現在の版数をレジストリへ記録する。版数フィールドが無い旧データは 0 とみなす。
  // 先に clear することで、別アカウント/別教室の古い版数が残らないようにする。
  clearClassroomSnapshotVersions()
  clearClassroomSnapshotPartsLedger()
  snapshotByClassroomId.forEach((data, classroomId) => {
    setClassroomSnapshotVersion(classroomId, typeof data.version === 'number' ? data.version : 0)
  })

  const settingsDocSnapshots = membership.role === 'developer'
    ? await getDocs(getClassroomSettingsCollection(firestore))
    : (membership.assignedClassroomId
      ? { docs: [await getDoc(doc(getClassroomSettingsCollection(firestore), membership.assignedClassroomId))].filter((entry) => entry.exists()) }
      : { docs: [] })

  const settingsByClassroomId = new Map(
    settingsDocSnapshots.docs.map((entry) => [entry.id, entry.data() as FirebaseClassroomSettingsDoc]),
  )

  // ★組み立てられない教室(INV-14): 空の教室にせず、表示も保存もしない(§9-5-3)。
  //   室長(1 教室)は読み込み全体を失敗にする(従来どおり)。開発者は 1 教室の失敗で全教室が開けなくなるので(regression-reviewer M-2)、
  //   その教室だけ一覧から外して loadFailedClassrooms に残し、App が案内を出す(外した教室は開けない＝保存もされない)。
  const loadFailedClassrooms: WorkspaceClassroomLoadFailure[] = []
  const loadedClassrooms = await Promise.all(classroomDocSnapshots.docs.map(async (entry) => {
    const data = entry.data() as FirebaseClassroomDoc
    const snapshot = snapshotByClassroomId.get(entry.id)
    const settingsDoc = settingsByClassroomId.get(entry.id)
    let payload: AppSnapshotPayload | null
    try {
      payload = await readFirebaseSnapshotPayload(snapshot, doc(getSnapshotsCollection(firestore), entry.id))
    } catch (error) {
      //   開発者向けの原因(部品キー・理由)は console に残し、画面には平易な文言だけを出す(§9-5-3)。
      if (isSnapshotPartsAssemblyError(error)) {
        console.error(`[workspaceStore] 教室データを組み立てられません classroomId=${entry.id} reason=${error.reason} parts=${error.partKeys.join(',')} ${error.details.join(' / ')}`)
        if (membership.role === 'developer') {
          loadFailedClassrooms.push({ id: entry.id, name: data.name?.trim() || '', message: buildSnapshotPartsLoadFailedMessage(data.name ?? '') })
          return null
        }
        throw new Error(buildSnapshotPartsLoadFailedMessage(data.name ?? ''))
      }
      throw error
    }
    // 段階 C(§9-4-2): 組み立てられた教室だけ、読んだ目次の部品ハッシュを版数の台帳と同じ版数で記録する(旧形式の教室は記録しない)。
    // 読み取り中に目次を読み直して新しい版を組み立てた場合も、台帳は版数の台帳と同じ「最初に読んだ目次の版」の値なので食い違わない
    // (その版数での保存はサーバーが版数衝突で止める)。
    recordClassroomSnapshotPartsLedgerFromLoad(entry.id, snapshot, typeof snapshot?.version === 'number' ? snapshot.version : 0)
    if (payload && settingsDoc && (settingsDoc.savedAt ?? '') > (snapshot?.savedAt ?? '')) {
      payload.classroomSettings = settingsDoc.settings
    }
    return toWorkspaceClassroom(entry.id, data, payload, params.createEmptyClassroomPayload)
  }))
  const classrooms = loadedClassrooms.filter((classroom): classroom is WorkspaceClassroom => classroom !== null)

  const actingClassroomId = currentUser.role === 'manager'
    ? currentUser.assignedClassroomId
    : (classrooms[0]?.id ?? null)

  return {
    schemaVersion: WORKSPACE_SNAPSHOT_SCHEMA_VERSION,
    savedAt: getLatestSavedAt(
      classroomDocSnapshots.docs.map((entry) => entry.data() as FirebaseClassroomDoc),
      [
        ...snapshotDocSnapshots.docs.map((entry) => entry.data() as FirebaseClassroomSnapshotDoc),
        ...settingsDocSnapshots.docs.map((entry) => ({ savedAt: (entry.data() as FirebaseClassroomSettingsDoc).savedAt }) as FirebaseClassroomSnapshotDoc),
      ],
    ),
    developerCloudBackupEnabled: false,
    developerCloudBackupFolderName: '',
    developerCloudSyncedAutoBackupKeys: [],
    currentUserId: currentUser.id,
    actingClassroomId,
    users,
    classrooms,
    ...(loadFailedClassrooms.length > 0 ? { loadFailedClassrooms } : {}),
  } satisfies WorkspaceSnapshot
}
