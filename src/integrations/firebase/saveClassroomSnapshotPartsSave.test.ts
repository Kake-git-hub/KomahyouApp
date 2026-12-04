// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-2・§9-4-3・§9-4-7): saveClassroomSnapshotViaFunction の送り方。
// 開発用教室・テスト教室だけ partsSave(変わった部品だけ)で送り、本番の教室は従来の形(payload 全体)のまま 1 つも変えない。
// 台帳は getClassroomSnapshotPartsLedger(id, getClassroomSnapshotVersion(id)) で引く。成功の応答で台帳と版数を更新する。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSnapshotParts } from '../../../functions/src/snapshotPartsWriter'
import { buildPartsBaseMismatchMessage, buildPartsFormatUnsupportedMessage } from '../../../functions/src/snapshotStorageFormat'
import { sanitizeSnapshotValue } from '../../utils/classroomSnapshotParts'
import { saveClassroomSnapshotViaFunction } from './adminFunctions'
import { clearClassroomSnapshotPartsLedger, getClassroomSnapshotPartsLedger, setClassroomSnapshotPartsLedger } from './classroomSnapshotPartsLedger'
import { clearClassroomSnapshotVersions, getClassroomSnapshotVersion, setClassroomSnapshotVersion } from './classroomSnapshotVersions'
import type { AppSnapshotPayload } from '../../types/appState'

const callableImpl = vi.fn()

vi.mock('firebase/functions', () => ({
  httpsCallable: () => (payload: unknown) => callableImpl(payload),
}))

vi.mock('./client', () => ({
  ensureFirebaseAuthenticatedUser: vi.fn(async () => {}),
  getFirebaseFunctionsInstance: () => ({}),
  getFirebaseFirestoreInstance: () => ({}),
}))

vi.mock('./config', () => ({
  getFirebaseBackendConfig: () => ({ workspaceKey: 'main', projectId: 'komahyouapp-prod' }),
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

describe('saveClassroomSnapshotViaFunction の送り方(段階 C)', () => {
  beforeEach(() => {
    clearClassroomSnapshotVersions()
    clearClassroomSnapshotPartsLedger()
    callableImpl.mockReset()
  })
  afterEach(() => {
    clearClassroomSnapshotVersions()
    clearClassroomSnapshotPartsLedger()
  })

  it('本番の教室(フラグ OFF)は従来の形(payload 全体・partsSave なし)のまま', async () => {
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

  it('crypto.subtle が使えない環境は開発用教室でも従来の形', async () => {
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

  it.each([DEV_CLASSROOM_ID, TEST_CLASSROOM_ID])('%s: 台帳なしは partsSave の全量(payload を送らない)。応答で台帳と版数ができ、次は差分', async (classroomId) => {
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
