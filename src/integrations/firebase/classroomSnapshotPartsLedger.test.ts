// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-2): 端末が教室ごとに持つ「サーバーの目次の部品ハッシュ」の台帳。
// Task 4 では記録と破棄だけ(まだ誰も読まない)。版数の台帳(classroomSnapshotVersions)と対で動き、
// 教室をまたぐ・データを差し替える操作では古い台帳を残さない(INV-08)。記録は目次を持つ教室だけ(INV-14 の唯一の読み手の結果)。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveClassroomSnapshotViaFunction } from './adminFunctions'
import {
  clearClassroomSnapshotPartsLedger,
  getClassroomSnapshotPartsLedger,
  recordClassroomSnapshotPartsLedgerFromLoad,
  recordClassroomSnapshotPartsLedgerFromSaveResponse,
  setClassroomSnapshotPartsLedger,
} from './classroomSnapshotPartsLedger'
import { clearClassroomSnapshotVersions, getClassroomSnapshotVersion } from './classroomSnapshotVersions'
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
  getFirebaseBackendConfig: () => ({ workspaceKey: 'main' }),
}))

vi.mock('./firestoreSanitize', () => ({
  sanitizeForFirestore: (value: unknown) => value,
}))

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const HASH_C = 'c'.repeat(64)

function buildManifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    storageFormat: 'weekly-parts',
    storageFormatVersion: 1,
    version: 7,
    compositeHash: 'f'.repeat(64),
    managementCount: 3,
    dataByteLength: 100,
    hasBoardState: true,
    ui: {},
    parts: {
      core: { docId: 'core_1', hash: HASH_A, rawBytes: 1, storedBytes: 1 },
      board: { docId: 'board_1', hash: HASH_B, rawBytes: 1, storedBytes: 1 },
    },
    weeks: [{ key: '2026-12-07', docId: 'week_1', hash: HASH_C, rawBytes: 1, storedBytes: 1 }],
    lastWriter: 'save',
    ...overrides,
  }
}

beforeEach(() => {
  clearClassroomSnapshotPartsLedger()
  clearClassroomSnapshotVersions()
  callableImpl.mockReset()
})
afterEach(() => {
  clearClassroomSnapshotPartsLedger()
  clearClassroomSnapshotVersions()
})

describe('台帳そのもの(版数つき・教室ごと)', () => {
  it('版数が同じときだけ返し、違えば null(＝全量)', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 3, partHashes: { core: HASH_A } })
    expect(getClassroomSnapshotPartsLedger('room-1', 3)).toEqual({ core: HASH_A })
    expect(getClassroomSnapshotPartsLedger('room-1', 4)).toBeNull()
    expect(getClassroomSnapshotPartsLedger('room-1', undefined)).toBeNull()
  })

  it('教室ごとに別。ほかの教室の台帳は返さない', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 3, partHashes: { core: HASH_A } })
    setClassroomSnapshotPartsLedger('room-2', { version: 3, partHashes: { core: HASH_B } })
    expect(getClassroomSnapshotPartsLedger('room-1', 3)).toEqual({ core: HASH_A })
    expect(getClassroomSnapshotPartsLedger('room-2', 3)).toEqual({ core: HASH_B })
    expect(getClassroomSnapshotPartsLedger('room-3', 3)).toBeNull()
    expect(getClassroomSnapshotPartsLedger('', 3)).toBeNull()
  })

  it('教室を指定すればその教室だけ、引数なしなら全部消す', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 1, partHashes: { core: HASH_A } })
    setClassroomSnapshotPartsLedger('room-2', { version: 1, partHashes: { core: HASH_B } })
    clearClassroomSnapshotPartsLedger('room-1')
    expect(getClassroomSnapshotPartsLedger('room-1', 1)).toBeNull()
    expect(getClassroomSnapshotPartsLedger('room-2', 1)).toEqual({ core: HASH_B })
    clearClassroomSnapshotPartsLedger()
    expect(getClassroomSnapshotPartsLedger('room-2', 1)).toBeNull()
  })

  it('記録した対応表と返す対応表は内部と切り離す(呼び出し側の書き換えで台帳が変わらない)', () => {
    const partHashes = { core: HASH_A }
    setClassroomSnapshotPartsLedger('room-1', { version: 1, partHashes })
    partHashes.core = HASH_B
    const read = getClassroomSnapshotPartsLedger('room-1', 1)
    expect(read).toEqual({ core: HASH_A })
    if (read) read.core = HASH_C
    expect(getClassroomSnapshotPartsLedger('room-1', 1)).toEqual({ core: HASH_A })
  })

  it('版数が数でない・対応表の値が文字列でない記録は持たない(その教室の古い台帳も消す)', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 1, partHashes: { core: HASH_A } })
    setClassroomSnapshotPartsLedger('room-1', { version: Number.NaN, partHashes: { core: HASH_B } })
    expect(getClassroomSnapshotPartsLedger('room-1', 1)).toBeNull()
    setClassroomSnapshotPartsLedger('room-1', { version: 2, partHashes: { core: 5 } as unknown as Record<string, string> })
    expect(getClassroomSnapshotPartsLedger('room-1', 2)).toBeNull()
  })
})

describe('読込のとき(目次の教室だけ記録・INV-14)', () => {
  it('目次(weekly-parts)の教室は目次の部品ハッシュを版数と組で記録する', () => {
    recordClassroomSnapshotPartsLedgerFromLoad('room-1', buildManifest(), 7)
    expect(getClassroomSnapshotPartsLedger('room-1', 7)).toEqual({ core: HASH_A, board: HASH_B, 'week:2026-12-07': HASH_C })
  })

  it('旧形式の教室は記録しない(前に持っていた台帳も消す)', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 7, partHashes: { core: HASH_A } })
    recordClassroomSnapshotPartsLedgerFromLoad('room-1', { data: {}, version: 7 }, 7)
    expect(getClassroomSnapshotPartsLedger('room-1', 7)).toBeNull()
    recordClassroomSnapshotPartsLedgerFromLoad('room-2', null, 0)
    expect(getClassroomSnapshotPartsLedger('room-2', 0)).toBeNull()
  })

  it('検査に通らない目次は記録しない(前に持っていた台帳も消す)', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 7, partHashes: { core: HASH_A } })
    recordClassroomSnapshotPartsLedgerFromLoad('room-1', buildManifest({ parts: {} }), 7)
    expect(getClassroomSnapshotPartsLedger('room-1', 7)).toBeNull()
  })

  it('目次に version が無い教室は版数の台帳と同じ 0 と組で記録する', () => {
    recordClassroomSnapshotPartsLedgerFromLoad('room-1', buildManifest({ version: undefined }), 0)
    expect(getClassroomSnapshotPartsLedger('room-1', 0)).toEqual({ core: HASH_A, board: HASH_B, 'week:2026-12-07': HASH_C })
  })
})

describe('保存成功の応答から(saveClassroomSnapshotViaFunction)', () => {
  const emptyPayload = {} as AppSnapshotPayload

  it('応答に partHashes があれば応答の version と組で記録する(版数の台帳と同じ値)', async () => {
    callableImpl.mockResolvedValue({ data: { classroomId: 'room-1', version: 5, verified: true, partHashes: { core: HASH_A, board: HASH_B }, compositeHash: 'x', sendMode: 'full' } })
    await saveClassroomSnapshotViaFunction({ classroomId: 'room-1', savedAt: 't', saveId: 's1', payload: emptyPayload })
    expect(getClassroomSnapshotVersion('room-1')).toBe(5)
    expect(getClassroomSnapshotPartsLedger('room-1', 5)).toEqual({ core: HASH_A, board: HASH_B })
  })

  it('応答に partHashes が無ければ(旧形式・目次の saveId が違うリプレイ)その教室の台帳を消す。ほかの教室は触らない', async () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 4, partHashes: { core: HASH_A } })
    setClassroomSnapshotPartsLedger('room-2', { version: 9, partHashes: { core: HASH_C } })
    callableImpl.mockResolvedValue({ data: { classroomId: 'room-1', version: 5, verified: true } })
    await saveClassroomSnapshotViaFunction({ classroomId: 'room-1', savedAt: 't', saveId: 's2', payload: emptyPayload })
    expect(getClassroomSnapshotPartsLedger('room-1', 4)).toBeNull()
    expect(getClassroomSnapshotPartsLedger('room-1', 5)).toBeNull()
    expect(getClassroomSnapshotPartsLedger('room-2', 9)).toEqual({ core: HASH_C })
  })

  it('応答に version が無ければ組にできないので消す', () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 4, partHashes: { core: HASH_A } })
    recordClassroomSnapshotPartsLedgerFromSaveResponse('room-1', { partHashes: { core: HASH_B } })
    expect(getClassroomSnapshotPartsLedger('room-1', 4)).toBeNull()
  })

  it('保存が失敗(例外)したときは台帳に触らない(食い違いの扱いは Task 5)', async () => {
    setClassroomSnapshotPartsLedger('room-1', { version: 4, partHashes: { core: HASH_A } })
    callableImpl.mockRejectedValue(new Error('boom'))
    await expect(saveClassroomSnapshotViaFunction({ classroomId: 'room-1', savedAt: 't', saveId: 's3', payload: emptyPayload })).rejects.toThrow('boom')
    expect(getClassroomSnapshotPartsLedger('room-1', 4)).toEqual({ core: HASH_A })
  })
})

describe('配線(ソースの字面で固定・INV-08 / INV-14)', () => {
  const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
  const workspaceStoreTs = read('./workspaceStore.ts')
  const adminFunctionsTs = read('./adminFunctions.ts')
  const appTsx = read('../../App.tsx')

  const sliceFrom = (source: string, start: string, end: string) => {
    const from = source.indexOf(start)
    expect(from, start).toBeGreaterThan(-1)
    const to = source.indexOf(end, from + start.length)
    expect(to, end).toBeGreaterThan(from)
    return source.slice(from, to)
  }

  it('loadFirebaseWorkspaceSnapshot: 版数の台帳と並べて部品の台帳を全消去し、組み立てに成功した教室だけ読込の目次から記録する', () => {
    const load = sliceFrom(workspaceStoreTs, 'export async function loadFirebaseWorkspaceSnapshot(', 'return toWorkspaceClassroom(')
    const clearVersions = load.indexOf('clearClassroomSnapshotVersions()')
    const clearParts = load.indexOf('clearClassroomSnapshotPartsLedger()')
    expect(clearVersions).toBeGreaterThan(-1)
    expect(clearParts).toBeGreaterThan(clearVersions)
    expect(clearParts - clearVersions).toBeLessThan(80)
    const record = load.indexOf('recordClassroomSnapshotPartsLedgerFromLoad(entry.id, snapshot, ')
    expect(record).toBeGreaterThan(load.indexOf('payload = await readFirebaseSnapshotPayload('))
    // 記録の版数は版数の台帳に入れたのと同じ式(読込の目次の version・無ければ 0)。
    expect(load).toContain("recordClassroomSnapshotPartsLedgerFromLoad(entry.id, snapshot, typeof snapshot?.version === 'number' ? snapshot.version : 0)")
    expect(load).toContain("setClassroomSnapshotVersion(classroomId, typeof data.version === 'number' ? data.version : 0)")
    // 組み立て失敗(catch で外す・投げ直す)の後ろ＝成功した教室だけ記録する。
    expect(record).toBeGreaterThan(load.lastIndexOf('throw error'))
  })

  it('saveClassroomSnapshotViaFunction: 成功の応答で版数の台帳と並べて部品の台帳を記録する(失敗の例外では通らない位置)', () => {
    const save = sliceFrom(adminFunctionsTs, 'export async function saveClassroomSnapshotViaFunction(', 'return result.data')
    const afterCall = save.slice(save.indexOf('const result = await callable('))
    expect(afterCall).toContain('setClassroomSnapshotVersion(input.classroomId, result.data.version)')
    expect(afterCall).toContain('recordClassroomSnapshotPartsLedgerFromSaveResponse(input.classroomId, result.data)')
  })

  it.each([
    ['logout', 'const logout = useCallback(', 'clearClassroomSnapshotPartsLedger()'],
    ['openClassroom', 'const openClassroom = useCallback(', 'clearClassroomSnapshotPartsLedger(classroomId)'],
    ['restoreServerAutoBackup', 'const restoreServerAutoBackup = useCallback(', 'clearClassroomSnapshotPartsLedger()'],
    ['importBackup', 'const importBackup = useCallback(', 'clearClassroomSnapshotPartsLedger(actingClassroomId)'],
    ['importWorkspaceBackup', 'const importWorkspaceBackup = useCallback(', 'clearClassroomSnapshotPartsLedger()'],
    ['confirmDeveloperRestoreModal', 'const confirmDeveloperRestoreModal = useCallback(', 'clearClassroomSnapshotPartsLedger()'],
    ['completeInitialSetup(初期設定のリセット)', 'const completeInitialSetup = useCallback(', 'clearClassroomSnapshotPartsLedger(actingClassroomId)'],
    ['confirmOwnClassroomRestore(室長の自教室復元)', 'const confirmOwnClassroomRestore = useCallback(', 'clearClassroomSnapshotPartsLedger(restoreClassroomId)'],
    ['loadClassroomBackupIntoDevelopment(Feature B 読込)', 'const loadClassroomBackupIntoDevelopment = useCallback(', 'clearClassroomSnapshotPartsLedger(actingClassroomId)'],
  ])('App.tsx の %s で部品の台帳を消す(INV-08)', (_name, start, call) => {
    const body = sliceFrom(appTsx, start, '}, [')
    expect(body).toContain(call)
  })

  it('App.tsx は台帳を台帳モジュールから取り込む', () => {
    expect(appTsx).toContain("import { clearClassroomSnapshotPartsLedger } from './integrations/firebase/classroomSnapshotPartsLedger'")
  })
})
