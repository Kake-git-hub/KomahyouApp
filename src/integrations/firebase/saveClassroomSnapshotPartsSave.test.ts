// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-2・§9-4-3・§9-4-7): saveClassroomSnapshotViaFunction の送り方。
// フラグ weeklySplitDeltaSave(2026-12-23 から全教室)が ON の教室は partsSave(変わった部品だけ)で送り、OFF なら従来の形(payload 全体)のまま。
// フラグの範囲は featureRollout.test.ts・snapshotPartsSaveRequest.test.ts で固定する。ここは ON/OFF を差し替えて送り方だけを見る(戻しても緑)。
// 台帳は getClassroomSnapshotPartsLedger(id, getClassroomSnapshotVersion(id)) で引く。成功の応答で台帳と版数を更新する。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSnapshotParts, buildSnapshotPartsFromPartsSave, gunzipBase64Utf8, planSnapshotPartsCommit, toSnapshotPartsToWrite } from '../../../functions/src/snapshotPartsWriter'
import { buildPartsBaseMismatchMessage, buildPartsFormatUnsupportedMessage, isWeeklySplitSnapshotStorageEnabledForClassroom, resolveSnapshotWriteFormat } from '../../../functions/src/snapshotStorageFormat'
import { buildSnapshotPartHashMapFromManifest, isSnapshotPartsManifest, sanitizeSnapshotValue } from '../../utils/classroomSnapshotParts'
import { saveClassroomSnapshotViaFunction } from './adminFunctions'
import { clearClassroomSnapshotPartsLedger, getClassroomSnapshotPartsLedger, recordClassroomSnapshotPartsLedgerFromLoad, setClassroomSnapshotPartsLedger } from './classroomSnapshotPartsLedger'
import { clearClassroomSnapshotVersions, getClassroomSnapshotVersion, setClassroomSnapshotVersion } from './classroomSnapshotVersions'
import type { AppSnapshotPayload } from '../../types/appState'

const callableImpl = vi.fn()
const env = vi.hoisted(() => ({ workspaceKey: 'main', deltaSave: true }))

vi.mock('../../utils/featureRollout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/featureRollout')>()),
  isFeatureEnabledForClassroom: (key: string) => key === 'weeklySplitDeltaSave' && env.deltaSave,
}))

vi.mock('firebase/functions', () => ({
  httpsCallable: () => (payload: unknown) => callableImpl(payload),
}))

vi.mock('./client', () => ({
  ensureFirebaseAuthenticatedUser: vi.fn(async () => {}),
  getFirebaseFunctionsInstance: () => ({}),
  getFirebaseFirestoreInstance: () => ({}),
}))

vi.mock('./config', () => ({
  getFirebaseBackendConfig: () => ({ workspaceKey: env.workspaceKey, projectId: 'komahyouapp-prod' }),
}))

vi.mock('./firestoreSanitize', () => ({
  sanitizeForFirestore: (value: unknown) => value,
}))

const DEV_CLASSROOM_ID = 'v8OZ7zH8vONNHjjYVcR1'
const TEST_CLASSROOM_ID = 'test_classroom_20260507_dai'
const PROD_CLASSROOM_ID = '5w5OMueETerSKrSf14HC'

function week(dateKey: string, status = 'attended') {
  return [1, 2].map((slot) => ({ id: `${dateKey}#${slot}`, dateKey, slotNumber: slot, desks: [{ teacherId: 't1', students: [{ studentId: 's1', status }] }] }))
}

function buildPayload(status = 'attended') {
  return {
    screen: 'board',
    classroomSettings: { deskCount: 14 },
    managers: [], teachers: [{ id: 't1', name: '講師A' }], students: [{ id: 's1', name: '生徒A' }],
    regularLessons: [], groupLessons: [], specialSessions: [], autoAssignRules: [], pairConstraints: [],
    boardState: { weeks: [week('2026-05-11'), week('2026-05-18', status)], weekIndex: 0, selectedCellId: '' },
  } as unknown as AppSnapshotPayload
}

function serverHashes(payload: AppSnapshotPayload) {
  return buildSnapshotParts(sanitizeSnapshotValue(payload) as Record<string, unknown>).partHashes
}

function sentRequest(index: number) {
  return callableImpl.mock.calls[index][0] as Record<string, unknown> & { partsSave?: { sent: Record<string, unknown>; unchanged: Record<string, string>; diag: { attempt: number; previousSaveTotalMs?: number } } }
}

beforeEach(() => {
  clearClassroomSnapshotVersions()
  clearClassroomSnapshotPartsLedger()
  callableImpl.mockReset()
  env.workspaceKey = 'main'
  env.deltaSave = true
})
afterEach(() => {
  clearClassroomSnapshotVersions()
  clearClassroomSnapshotPartsLedger()
})

describe('saveClassroomSnapshotViaFunction の送り方(段階 C)', () => {
  it('フラグ OFF(戻したとき)は、台帳があっても従来の形(payload 全体・partsSave なし)のまま', async () => {
    env.deltaSave = false
    const payload = buildPayload()
    setClassroomSnapshotVersion(PROD_CLASSROOM_ID, 3)
    setClassroomSnapshotPartsLedger(PROD_CLASSROOM_ID, { version: 3, partHashes: serverHashes(payload) })
    callableImpl.mockResolvedValue({ data: { classroomId: PROD_CLASSROOM_ID, version: 4, verified: true } })
    await saveClassroomSnapshotViaFunction({ classroomId: PROD_CLASSROOM_ID, savedAt: 't', saveId: 's1', payload })
    expect(callableImpl).toHaveBeenCalledTimes(1)
    const sent = sentRequest(0)
    expect(sent.payload).toBe(payload)
    expect('partsSave' in sent).toBe(false)
    expect(sent.baseVersion).toBe(3)
  })

  it('crypto.subtle が使えない環境はフラグ ON でも従来の形', async () => {
    const original = globalThis.crypto
    vi.stubGlobal('crypto', { ...original, subtle: undefined })
    try {
      callableImpl.mockResolvedValue({ data: { classroomId: DEV_CLASSROOM_ID, version: 1, verified: true } })
      await saveClassroomSnapshotViaFunction({ classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 's1', payload: buildPayload() })
      const sent = sentRequest(0)
      expect('payload' in sent).toBe(true)
      expect('partsSave' in sent).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([DEV_CLASSROOM_ID, TEST_CLASSROOM_ID, PROD_CLASSROOM_ID])('%s: 台帳なしは partsSave の全量(payload を送らない)。応答で台帳と版数ができ、次は差分', async (classroomId) => {
    const payload = buildPayload()
    const hashes = serverHashes(payload)
    callableImpl.mockResolvedValueOnce({ data: { classroomId, version: 1, verified: true, partHashes: hashes, sendMode: 'full' } })
    await saveClassroomSnapshotViaFunction({ classroomId, savedAt: 't1', saveId: 's1', payload })
    const first = sentRequest(0)
    expect('payload' in first).toBe(false)
    expect(Object.keys(first.partsSave!.sent)).toEqual(['core', 'board', 'week:2026-05-11', 'week:2026-05-18'])
    expect(first.partsSave!.unchanged).toEqual({})
    expect(getClassroomSnapshotVersion(classroomId)).toBe(1)
    expect(getClassroomSnapshotPartsLedger(classroomId, 1)).toEqual(hashes)

    // 2 回目: 1 週だけ変えた → その週だけ送り、baseVersion を付ける。前回の保存の合計 ms を diag に載せる。
    const edited = buildPayload('absent')
    callableImpl.mockResolvedValueOnce({ data: { classroomId, version: 2, verified: true, partHashes: serverHashes(edited), sendMode: 'delta' } })
    await saveClassroomSnapshotViaFunction({ classroomId, savedAt: 't2', saveId: 's2', payload: edited })
    const second = sentRequest(1)
    expect(second.baseVersion).toBe(1)
    expect(Object.keys(second.partsSave!.sent)).toEqual(['week:2026-05-18'])
    expect(Object.keys(second.partsSave!.unchanged)).toEqual(['core', 'board', 'week:2026-05-11'])
    expect(second.partsSave!.diag.attempt).toBe(1)
    expect(typeof second.partsSave!.diag.previousSaveTotalMs).toBe('number')
    expect(getClassroomSnapshotVersion(classroomId)).toBe(2)
    expect(getClassroomSnapshotPartsLedger(classroomId, 2)).toEqual(serverHashes(edited))
  })

  it('台帳の版数が版数の台帳と違えば全量(台帳は getClassroomSnapshotPartsLedger(id, 版数) で引く)', async () => {
    const payload = buildPayload()
    setClassroomSnapshotVersion(DEV_CLASSROOM_ID, 5)
    setClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, { version: 4, partHashes: serverHashes(payload) })
    callableImpl.mockResolvedValue({ data: { classroomId: DEV_CLASSROOM_ID, version: 6, verified: true, partHashes: serverHashes(payload) } })
    await saveClassroomSnapshotViaFunction({ classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 's1', payload })
    expect(sentRequest(0).partsSave!.unchanged).toEqual({})
    expect(sentRequest(0).baseVersion).toBe(5)
  })

  it('食い違い → 同じ saveId で返されたキーを足して再送して成功 → 台帳と版数を更新', async () => {
    const payload = buildPayload('absent')
    const ledger = serverHashes(buildPayload())
    setClassroomSnapshotVersion(DEV_CLASSROOM_ID, 7)
    setClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, { version: 7, partHashes: ledger })
    callableImpl.mockRejectedValueOnce(Object.assign(new Error(buildPartsBaseMismatchMessage()), { code: 'functions/failed-precondition', details: { reason: 'parts-base-mismatch', keys: ['core'] } }))
    callableImpl.mockResolvedValueOnce({ data: { classroomId: DEV_CLASSROOM_ID, version: 8, verified: true, partHashes: serverHashes(payload) } })
    await saveClassroomSnapshotViaFunction({ classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 'same-save', payload })
    expect(callableImpl).toHaveBeenCalledTimes(2)
    expect(sentRequest(0).saveId).toBe('same-save')
    expect(sentRequest(1).saveId).toBe('same-save')
    expect(sentRequest(1).baseVersion).toBe(7)
    expect(Object.keys(sentRequest(0).partsSave!.sent)).toEqual(['week:2026-05-18'])
    expect(Object.keys(sentRequest(1).partsSave!.sent)).toEqual(['core', 'week:2026-05-18'])
    expect(sentRequest(1).partsSave!.diag.attempt).toBe(2)
    expect(getClassroomSnapshotVersion(DEV_CLASSROOM_ID)).toBe(8)
    expect(getClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, 8)).toEqual(serverHashes(payload))
  })

  it('非対応 → 同じ saveId・同じ baseVersion で従来の形を 1 回。応答に partHashes が無ければ台帳を消す', async () => {
    const payload = buildPayload()
    setClassroomSnapshotVersion(DEV_CLASSROOM_ID, 2)
    callableImpl.mockRejectedValueOnce(Object.assign(new Error(buildPartsFormatUnsupportedMessage()), { code: 'functions/failed-precondition', details: { reason: 'parts-format-unsupported' } }))
    callableImpl.mockResolvedValueOnce({ data: { classroomId: DEV_CLASSROOM_ID, version: 3, verified: true } })
    await saveClassroomSnapshotViaFunction({ classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 'same-save', payload })
    expect(callableImpl).toHaveBeenCalledTimes(2)
    const legacy = sentRequest(1)
    expect(legacy.payload).toBe(payload)
    expect('partsSave' in legacy).toBe(false)
    expect(legacy.saveId).toBe('same-save')
    expect(legacy.baseVersion).toBe(2)
    expect(getClassroomSnapshotVersion(DEV_CLASSROOM_ID)).toBe(3)
    expect(getClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, 3)).toBeNull()
  })

  it('STALE は送り直さず、台帳と版数に触らない', async () => {
    const payload = buildPayload()
    setClassroomSnapshotVersion(DEV_CLASSROOM_ID, 2)
    setClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, { version: 2, partHashes: serverHashes(payload) })
    const stale = Object.assign(new Error('STALE_SNAPSHOT:別の端末でこの教室のデータが更新されています'), { code: 'functions/failed-precondition' })
    callableImpl.mockRejectedValueOnce(stale)
    await expect(saveClassroomSnapshotViaFunction({ classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 's', payload })).rejects.toBe(stale)
    expect(callableImpl).toHaveBeenCalledTimes(1)
    expect(getClassroomSnapshotVersion(DEV_CLASSROOM_ID)).toBe(2)
    expect(getClassroomSnapshotPartsLedger(DEV_CLASSROOM_ID, 2)).toEqual(serverHashes(payload))
  })
})

// 全教室昇格(2026-12-23)の前提: どの形の教室でも、保存が止まらず正しい中身になる。サーバーは index.ts と同じ順
// (書く形式の判定 → 非対応の返し → トランザクションの判定)を本物の純関数でなぞる小さな模型(順そのものは snapshotPartsSave.wiring.test.ts が固定)。
describe('いろいろな教室での差分保存(サーバーの純関数とつないで・INV-14)', () => {
  type Doc = Record<string, unknown>
  type Request = { classroomId: string; workspaceKey: string; saveId: string; savedAt: string; baseVersion?: number; payload?: Record<string, unknown>; partsSave?: unknown }
  const httpsError = (message: string, reason?: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), { code: 'functions/failed-precondition', details: reason ? { reason, ...extra } : undefined })

  function fakeServer(initialDoc: Doc | null) {
    const state = { doc: initialDoc, accepted: [] as string[] }
    const save = async (request: Request) => {
      const previousIsPartsManifest = isSnapshotPartsManifest(state.doc)
      const writeFormat = resolveSnapshotWriteFormat({
        previousIsPartsManifest,
        flagEnabled: isWeeklySplitSnapshotStorageEnabledForClassroom({ workspaceKey: request.workspaceKey, classroomId: request.classroomId, projectId: 'komahyouapp-prod' }),
      })
      expect(writeFormat).toBe('weekly-parts')
      if (request.partsSave && !previousIsPartsManifest) throw httpsError(buildPartsFormatUnsupportedMessage(), 'parts-format-unsupported')
      let toWrite
      if (request.partsSave) {
        const decoded = buildSnapshotPartsFromPartsSave(request.partsSave, { gunzipBase64: gunzipBase64Utf8 })
        if (!decoded.ok) throw new Error(decoded.reason)
        toWrite = decoded.value
      } else {
        toWrite = toSnapshotPartsToWrite(buildSnapshotParts(sanitizeSnapshotValue(request.payload) as Record<string, unknown>), 2)
      }
      const plan = planSnapshotPartsCommit({
        currentDoc: state.doc, classroomId: request.classroomId, snapshotPath: `workspaces/${request.workspaceKey}/classroomSnapshots/${request.classroomId}`,
        saveId: request.saveId, savedAt: request.savedAt, incomingBaseVersion: request.baseVersion, updatedBy: 'u1', createdAt: request.savedAt, toWrite,
      })
      if (plan.outcome === 'stale') throw httpsError('STALE_SNAPSHOT:別の端末でこの教室のデータが更新されています')
      if (plan.outcome === 'base-mismatch') throw httpsError(buildPartsBaseMismatchMessage(), 'parts-base-mismatch', { keys: plan.keys })
      if (plan.outcome !== 'commit') throw new Error(plan.outcome)
      state.doc = plan.manifest as unknown as Doc
      state.accepted.push(!request.partsSave ? 'legacy' : Object.keys((request.partsSave as { unchanged: object }).unchanged).length === 0 ? 'full' : 'delta')
      return { data: { classroomId: request.classroomId, version: plan.nextVersion, verified: true, partHashes: buildSnapshotPartHashMapFromManifest(plan.manifest) } }
    }
    callableImpl.mockImplementation(save)
    return { state, save }
  }

  const manifestHashes = (doc: Doc | null) => buildSnapshotPartHashMapFromManifest(doc as unknown as Parameters<typeof buildSnapshotPartHashMapFromManifest>[0])
  /** 画面を開いたとき(workspaceStore.ts)と同じ台帳づくり。 */
  function openClassroom(classroomId: string, doc: Doc | null) {
    const version = typeof doc?.version === 'number' ? doc.version : 0
    setClassroomSnapshotVersion(classroomId, version)
    recordClassroomSnapshotPartsLedgerFromLoad(classroomId, doc, version)
  }
  const saveFromScreen = (classroomId: string, saveId: string, payload: AppSnapshotPayload) => saveClassroomSnapshotViaFunction({ classroomId, savedAt: '2026-12-23T00:00:00.000Z', saveId, payload })
  const legacyDoc = { schemaVersion: 1, version: 7, dataEncoding: 'gzip-base64', compressedData: 'x' }

  it.each([
    ['本番の会社・目次の無い旧形式の教室', 'main', PROD_CLASSROOM_ID, legacyDoc, 8],
    ['別会社 c002・目次の無い旧形式の教室', 'c002', 'c002-classroom', legacyDoc, 8],
    ['本番の会社・まだ一度も保存していない新しい教室', 'main', 'new-classroom', null, 1],
    ['別会社 c002・まだ一度も保存していない新しい教室', 'c002', 'new-classroom', null, 1],
  ])('%s: 1 回目は従来の形へ切り替えて保存でき、2 回目から差分になる', async (_label, workspaceKey, classroomId, doc, firstVersion) => {
    env.workspaceKey = workspaceKey
    const { state } = fakeServer(doc)
    openClassroom(classroomId, doc)
    await saveFromScreen(classroomId, 'save-1', buildPayload())
    expect(state.accepted).toEqual(['legacy'])
    expect(callableImpl).toHaveBeenCalledTimes(2)
    expect(sentRequest(1).workspaceKey).toBe(workspaceKey)
    expect(sentRequest(1).saveId).toBe('save-1')
    expect(getClassroomSnapshotVersion(classroomId)).toBe(firstVersion)
    expect(manifestHashes(state.doc)).toEqual(serverHashes(buildPayload()))

    await saveFromScreen(classroomId, 'save-2', buildPayload('absent'))
    expect(state.accepted).toEqual(['legacy', 'delta'])
    expect(Object.keys(sentRequest(2).partsSave!.sent)).toEqual(['week:2026-05-18'])
    expect(manifestHashes(state.doc)).toEqual(serverHashes(buildPayload('absent')))
  })

  it('古い版の端末(従来の形しか送らない)が間に保存しても、差分が古い部品を残さない: 版数違いで止まり、開き直したあとの差分は正しい', async () => {
    const { state, save } = fakeServer(null)
    openClassroom(PROD_CLASSROOM_ID, null)
    await saveFromScreen(PROD_CLASSROOM_ID, 'save-1', buildPayload())
    // 古い版の端末が同じ教室を保存する(教室データ全体・この画面の台帳には伝わらない)。
    const fromOldClient = buildPayload('absent')
    await save({ classroomId: PROD_CLASSROOM_ID, workspaceKey: 'main', saveId: 'old-client', savedAt: 't', baseVersion: 1, payload: fromOldClient as unknown as Record<string, unknown> })
    const beforeStale = state.doc
    await expect(saveFromScreen(PROD_CLASSROOM_ID, 'save-2', buildPayload())).rejects.toThrow('STALE_SNAPSHOT')
    expect(state.doc).toBe(beforeStale)

    openClassroom(PROD_CLASSROOM_ID, state.doc)
    const edited = buildPayload('makeup')
    await saveFromScreen(PROD_CLASSROOM_ID, 'save-3', edited)
    expect(state.accepted).toEqual(['legacy', 'legacy', 'delta'])
    expect(manifestHashes(state.doc)).toEqual(serverHashes(edited))

    // その目次へ、古い版の端末がまた教室データ全体で保存できる(差分の目次は従来の形の保存を妨げない)。
    await save({ classroomId: PROD_CLASSROOM_ID, workspaceKey: 'main', saveId: 'old-client-2', savedAt: 't', baseVersion: 3, payload: fromOldClient as unknown as Record<string, unknown> })
    expect(manifestHashes(state.doc)).toEqual(serverHashes(fromOldClient))
  })
})

describe('配線(ソース走査)', () => {
  const adminFunctionsTs = readFileSync(fileURLToPath(new URL('./adminFunctions.ts', import.meta.url)), 'utf8')
  const save = adminFunctionsTs.slice(adminFunctionsTs.indexOf('export async function saveClassroomSnapshotViaFunction('), adminFunctionsTs.indexOf('export type SubmitDeveloperReportResponse'))

  it('台帳は版数の台帳と同じ版数で引き、差分の判定は教室ごとのフラグ＋crypto.subtle(shouldSendPartsSaveForClassroom)', () => {
    expect(save).toContain('getClassroomSnapshotPartsLedger(input.classroomId, baseVersion)')
    expect(save).toContain('const baseVersion = getClassroomSnapshotVersion(input.classroomId)')
    expect(save).toContain('shouldSendPartsSaveForClassroom(input.classroomId)')
  })

  it('従来の形のリクエスト(payload は sanitizeForFirestore 済み)はそのまま。成功の後で版数と台帳を更新する', () => {
    expect(save).toContain('payload: sanitizeForFirestore(input.payload),')
    const afterCall = save.slice(save.indexOf('const result = await callable('))
    expect(afterCall).toContain('setClassroomSnapshotVersion(input.classroomId, result.data.version)')
    expect(afterCall).toContain('recordClassroomSnapshotPartsLedgerFromSaveResponse(input.classroomId, result.data)')
  })
})
