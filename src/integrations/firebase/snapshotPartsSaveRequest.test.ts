// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-1〜§9-4-3・§9-4-7): 端末が「変わった部品だけ」送る partsSave の組み立てと送り方。
// 送る判定は毎回手元の中身から(分割＋全部品のハッシュ・参照の同一性で省かない＝INV-02)。ハッシュはサーバーの計算と一致すること(INV-14)。
// 食い違い(PARTS_BASE_MISMATCH)の送り直しは同じ saveId・同じ中身で 1 回目=前回の sent＋返されたキー、2 回目=全量、3 回目=通常の失敗(INV-03)。
// 差分が使えない(非対応・形が不正・手元の検査に落ちた・準備に失敗)ときは従来の形(payload 全体)で送る(保存を止めない)。
import { gunzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { buildSnapshotParts, buildSnapshotPartsFromPartsSave, gunzipBase64Utf8 } from '../../../functions/src/snapshotPartsWriter'
import { buildPartsBaseMismatchMessage, buildPartsFormatUnsupportedMessage, PARTS_INVALID_ERROR_MESSAGE } from '../../../functions/src/snapshotStorageFormat'
import { isTransientFirebaseSyncError, PARTS_SAVE_GAVE_UP_MESSAGE } from '../../utils/saveProgressMessages'
import { resolveExpectedFeatureScope } from '../../utils/featureRollout'
import { sanitizeSnapshotValue } from '../../utils/classroomSnapshotParts'
import { hashSnapshotPartInputInBrowser } from './snapshotPartsClientRead'
import {
  buildPartsSaveBody,
  createPartsSaveCallable,
  gzipTextToBase64InBrowser,
  isPartsBaseMismatchError,
  isPartsFormatUnsupportedError,
  isPartsInvalidError,
  prepareSnapshotPartsForSave,
  sendSnapshotWithPartsSave,
  shouldSendPartsSaveForClassroom,
  type PartsSaveRequestBody,
} from './snapshotPartsSaveRequest'

const DEV_CLASSROOM_ID = 'v8OZ7zH8vONNHjjYVcR1'
const TEST_CLASSROOM_ID = 'test_classroom_20260507_dai'
const PROD_CLASSROOM_IDS = ['5w5OMueETerSKrSf14HC', 'KzFnOQoTFLsCxwUp1tvh']

const realDeps = { hash: hashSnapshotPartInputInBrowser, gzipBase64: gzipTextToBase64InBrowser }
const jsonDeps = { hash: hashSnapshotPartInputInBrowser, gzipBase64: null }

function week(dateKey: string, studentName = '生徒A') {
  return [1, 2].map((slot) => ({
    id: `${dateKey}#${slot}`,
    dateKey,
    slotNumber: slot,
    desks: [{ teacherId: 't1', students: [{ studentId: 's1', name: studentName, status: 'attended', note: undefined }], memo: undefined }],
  }))
}

/** 実データの形(サーバーの sanitize で中身が変わる値=undefined・NaN・Infinity・Date・-0・配列の中の undefined を含む)。 */
function buildPayload(options: { weeks?: unknown[][]; studentName?: string } = {}) {
  return {
    screen: 'board',
    classroomSettings: { deskCount: 14, closedWeekdays: [0], holidayDates: [], unknownField: undefined, ratio: Number.NaN, limit: Number.POSITIVE_INFINITY, zero: -0 },
    managers: [],
    teachers: [{ id: 't1', name: '講師A', joinedAt: new Date('2026-04-01T00:00:00.000Z'), tags: ['x', undefined, 'y'] }],
    students: [{ id: 's1', name: options.studentName ?? '生徒A', birthDate: undefined }],
    regularLessons: [],
    groupLessons: [],
    specialSessions: [],
    autoAssignRules: [],
    pairConstraints: [],
    boardState: {
      weeks: options.weeks ?? [week('2026-05-11'), week('2026-05-18'), week('2026-05-25')],
      weekIndex: 1,
      selectedCellId: '',
      suppressedRegularLessonOccurrences: ['x'],
    },
  }
}

function gunzipNodeBase64(data: string) {
  return gunzipSync(Buffer.from(data, 'base64')).toString('utf8')
}

describe('buildPartsSaveBody(手元の教室データから送る中身を作る)', () => {
  it('台帳なしは全量(unchanged は空)・週の順は手元のまま・部品キーは共有関数の並び', async () => {
    const payload = buildPayload({ weeks: [week('2026-05-25'), week('2026-05-11'), week('2026-05-18')] })
    const result = await buildPartsSaveBody({ payload, ledgerHashes: null }, realDeps)
    expect(result.sendMode).toBe('full')
    expect(result.body.format).toBe('weekly-parts-v1')
    expect(result.body.hasBoardState).toBe(true)
    // 週の順は日付順に並べ直さない(手元の配列の順)。
    expect(result.body.weekKeys).toEqual(['2026-05-25', '2026-05-11', '2026-05-18'])
    expect(result.allKeys).toEqual(['core', 'board', 'week:2026-05-25', 'week:2026-05-11', 'week:2026-05-18'])
    expect(result.sentKeys).toEqual(result.allKeys)
    expect(Object.keys(result.body.sent)).toEqual(result.allKeys)
    expect(result.body.unchanged).toEqual({})
  })

  it('1 週だけ変えた → sent はその週だけ・ほかは unchanged(台帳のハッシュ)(AC-6)', async () => {
    const first = await prepareSnapshotPartsForSave(buildPayload(), realDeps)
    const edited = buildPayload({ weeks: [week('2026-05-11'), week('2026-05-18', '生徒A(改名)'), week('2026-05-25')] })
    const result = await buildPartsSaveBody({ payload: edited, ledgerHashes: first.partHashes }, realDeps)
    expect(result.sendMode).toBe('delta')
    expect(result.sentKeys).toEqual(['week:2026-05-18'])
    expect(Object.keys(result.body.sent)).toEqual(['week:2026-05-18'])
    expect(result.body.unchanged).toEqual({
      core: first.partHashes.core,
      board: first.partHashes.board,
      'week:2026-05-11': first.partHashes['week:2026-05-11'],
      'week:2026-05-25': first.partHashes['week:2026-05-25'],
    })
  })

  it('同じオブジェクトを中で書き換えただけ(参照は同じ)でも、その週が sent に入る(INV-02・参照の同一性で省かない)', async () => {
    const payload = buildPayload()
    const first = await buildPartsSaveBody({ payload, ledgerHashes: null }, realDeps)
    const ledgerHashes = (await prepareSnapshotPartsForSave(payload, realDeps)).partHashes
    // 週の配列・コマ・机のオブジェクトはそのまま(参照は同じ)、中の生徒の状態だけ書き換える。
    const weeks = payload.boardState.weeks as Array<Array<{ desks: Array<{ students: Array<{ status: string }> }> }>>
    weeks[2][1].desks[0].students[0].status = 'absent'
    const second = await buildPartsSaveBody({ payload, ledgerHashes }, realDeps)
    expect(first.sentKeys).toHaveLength(5)
    expect(second.sentKeys).toEqual(['week:2026-05-25'])
    // 同じ参照のまま core を書き換えても core が送られる。
    payload.students[0].name = '生徒A(改名)'
    const third = await buildPartsSaveBody({ payload, ledgerHashes }, realDeps)
    expect(third.sentKeys).toEqual(['core', 'week:2026-05-25'])
  })

  it('forceSentKeys はそのキーを必ず sent に入れる。all は全量', async () => {
    const prepared = await prepareSnapshotPartsForSave(buildPayload(), realDeps)
    const forced = await buildPartsSaveBody({ payload: buildPayload(), ledgerHashes: prepared.partHashes, forceSentKeys: ['week:2026-05-11'] }, realDeps)
    expect(forced.sentKeys).toEqual(['week:2026-05-11'])
    expect(Object.keys(forced.body.unchanged)).toEqual(['core', 'board', 'week:2026-05-18', 'week:2026-05-25'])
    const all = await buildPartsSaveBody({ payload: buildPayload(), ledgerHashes: prepared.partHashes, forceSentKeys: 'all' }, realDeps)
    expect(all.sendMode).toBe('full')
    expect(all.sentKeys).toEqual(all.allKeys)
    expect(all.body.unchanged).toEqual({})
  })

  it('gzip が使えない環境は encoding: json(中身は JSON 文字列)。使えるときは gzip-base64 でサーバーの gunzip が読める', async () => {
    const plain = await buildPartsSaveBody({ payload: buildPayload(), ledgerHashes: null }, jsonDeps)
    for (const entry of Object.values(plain.body.sent)) {
      expect(entry.encoding).toBe('json')
      expect(() => JSON.parse(entry.data)).not.toThrow()
    }
    const zipped = await buildPartsSaveBody({ payload: buildPayload(), ledgerHashes: null }, realDeps)
    for (const [key, entry] of Object.entries(zipped.body.sent)) {
      expect(entry.encoding).toBe('gzip-base64')
      expect(gunzipNodeBase64(entry.data)).toBe(plain.body.sent[key].data)
      expect(gunzipBase64Utf8(entry.data, 1024 * 1024)).toBe(plain.body.sent[key].data)
    }
  })

  it('端末のハッシュはサーバーの計算と一致する(sanitize で変わる値を含む実データ形・gzip/json とも)。差分の全体ハッシュは全量の従来の形と同じ', async () => {
    const payload = buildPayload()
    // 従来の形(payload 全体)をサーバーが分けた結果。
    const legacy = buildSnapshotParts(sanitizeSnapshotValue(payload) as Record<string, unknown>)
    for (const deps of [realDeps, jsonDeps]) {
      const prepared = await prepareSnapshotPartsForSave(payload, deps)
      expect(prepared.partHashes).toEqual(legacy.partHashes)
      for (const hash of Object.values(prepared.partHashes)) expect(hash).toMatch(/^[0-9a-f]{64}$/u)
      const full = await buildPartsSaveBody({ payload, ledgerHashes: null }, deps)
      const decodedFull = buildSnapshotPartsFromPartsSave(full.body, { gunzipBase64: gunzipBase64Utf8 })
      if (!decodedFull.ok) throw new Error(decodedFull.reason)
      expect(decodedFull.value.partHashes).toEqual(prepared.partHashes)
      expect(decodedFull.value.compositeHash).toBe(legacy.compositeHash)
      // 差分(core だけ送る)でもサーバーの全体ハッシュは全量と同じ。
      const ledger = { ...prepared.partHashes, core: 'f'.repeat(64) }
      const delta = await buildPartsSaveBody({ payload, ledgerHashes: ledger }, deps)
      expect(delta.sentKeys).toEqual(['core'])
      const decodedDelta = buildSnapshotPartsFromPartsSave(delta.body, { gunzipBase64: gunzipBase64Utf8 })
      if (!decodedDelta.ok) throw new Error(decodedDelta.reason)
      expect(decodedDelta.value.compositeHash).toBe(legacy.compositeHash)
    }
  })

  it('盤面なしの教室は core だけ(週も board も無い)', async () => {
    const payload = { ...buildPayload(), boardState: null }
    const result = await buildPartsSaveBody({ payload, ledgerHashes: null }, realDeps)
    expect(result.body.hasBoardState).toBe(false)
    expect(result.body.weekKeys).toEqual([])
    expect(result.allKeys).toEqual(['core'])
  })
})

describe('エラーの見分け(サーバーの印・details の reason)', () => {
  function httpsError(code: string, message: string, details?: unknown) {
    return Object.assign(new Error(message), { code: `functions/${code}`, details })
  }

  it('食い違い: reason parts-base-mismatch の keys を返す。違えば null', () => {
    expect(isPartsBaseMismatchError(httpsError('failed-precondition', buildPartsBaseMismatchMessage(), { reason: 'parts-base-mismatch', keys: ['core', 'week:2026-05-11'] }))).toEqual(['core', 'week:2026-05-11'])
    // details が落ちても印があれば食い違い(keys 不明=空)。
    expect(isPartsBaseMismatchError(new Error(buildPartsBaseMismatchMessage()))).toEqual([])
    expect(isPartsBaseMismatchError(httpsError('failed-precondition', 'STALE_SNAPSHOT:別の端末で更新'))).toBeNull()
    expect(isPartsBaseMismatchError(httpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' }))).toBeNull()
    expect(isPartsBaseMismatchError(null)).toBeNull()
  })

  it('非対応: 印・reason、または古い Functions の invalid-argument「payload の形式が不正です。」', () => {
    expect(isPartsFormatUnsupportedError(httpsError('failed-precondition', buildPartsFormatUnsupportedMessage(), { reason: 'parts-format-unsupported' }))).toBe(true)
    expect(isPartsFormatUnsupportedError(new Error(buildPartsFormatUnsupportedMessage()))).toBe(true)
    expect(isPartsFormatUnsupportedError(httpsError('invalid-argument', 'payload の形式が不正です。'))).toBe(true)
    expect(isPartsFormatUnsupportedError(httpsError('failed-precondition', 'payload の形式が不正です。'))).toBe(false)
    expect(isPartsFormatUnsupportedError(httpsError('failed-precondition', buildPartsBaseMismatchMessage(), { reason: 'parts-base-mismatch', keys: [] }))).toBe(false)
  })

  it('形が不正: reason parts-invalid か、サーバーの文言', () => {
    expect(isPartsInvalidError(httpsError('invalid-argument', PARTS_INVALID_ERROR_MESSAGE, { reason: 'parts-invalid', detail: 'format' }))).toBe(true)
    expect(isPartsInvalidError(httpsError('invalid-argument', PARTS_INVALID_ERROR_MESSAGE))).toBe(true)
    expect(isPartsInvalidError(httpsError('invalid-argument', 'payload の形式が不正です。'))).toBe(false)
  })

  it('PARTS_* は一時エラー(App の 3 回再試行)に入らず、STALE(版数衝突)とも取り違えない', () => {
    for (const message of [buildPartsBaseMismatchMessage(), buildPartsFormatUnsupportedMessage(), PARTS_INVALID_ERROR_MESSAGE, PARTS_SAVE_GAVE_UP_MESSAGE]) {
      expect(isTransientFirebaseSyncError(new Error(message)), message).toBe(false)
      expect(message).not.toContain('STALE_SNAPSHOT')
    }
    // 印に INTERNAL などが混ざっても再試行しない。
    expect(isTransientFirebaseSyncError(new Error('PARTS_BASE_MISMATCH: INTERNAL'))).toBe(false)
    expect(isTransientFirebaseSyncError(new Error('PARTS_FORMAT_UNSUPPORTED: timeout'))).toBe(false)
  })
})

describe('shouldSendPartsSaveForClassroom(差分で送る条件)', () => {
  const subtle = { digest: async () => new ArrayBuffer(32) }
  it('全教室(weeklySplitDeltaSave = all-classrooms・2026-12-23 昇格)。別会社・新しい教室も。記録した戻しなら開発用・テスト教室だけ', () => {
    expect(shouldSendPartsSaveForClassroom(DEV_CLASSROOM_ID, { subtle, workspaceKey: 'main' })).toBe(true)
    expect(shouldSendPartsSaveForClassroom(TEST_CLASSROOM_ID, { subtle, workspaceKey: 'main' })).toBe(true)
    const everywhere = resolveExpectedFeatureScope('weeklySplitDeltaSave') === 'all-classrooms'
    for (const id of PROD_CLASSROOM_IDS) expect(shouldSendPartsSaveForClassroom(id, { subtle, workspaceKey: 'main' }), id).toBe(everywhere)
    expect(shouldSendPartsSaveForClassroom('new-classroom', { subtle, workspaceKey: 'c002' })).toBe(everywhere)
  })

  it('crypto.subtle が使えない環境は従来の形', () => {
    expect(shouldSendPartsSaveForClassroom(DEV_CLASSROOM_ID, { subtle: undefined, workspaceKey: 'main' })).toBe(false)
  })
})

type Sent = { kind: 'parts'; body: PartsSaveRequestBody } | { kind: 'legacy' }

function mismatch(keys: string[]) {
  return Object.assign(new Error(buildPartsBaseMismatchMessage()), { code: 'functions/failed-precondition', details: { reason: 'parts-base-mismatch', keys } })
}

function scriptedServer(script: Array<'ok' | Error>) {
  const calls: Sent[] = []
  let index = 0
  const next = () => {
    const step = script[index]
    index += 1
    if (step === undefined) throw new Error('script exhausted')
    if (step instanceof Error) throw step
    return { ok: true, call: index }
  }
  return {
    calls,
    callParts: vi.fn(async (body: PartsSaveRequestBody) => {
      calls.push({ kind: 'parts', body: JSON.parse(JSON.stringify(body)) as PartsSaveRequestBody })
      return next()
    }),
    callLegacy: vi.fn(async () => {
      calls.push({ kind: 'legacy' })
      return next()
    }),
  }
}

async function ledgerWith(overrides: Record<string, string>) {
  const prepared = await prepareSnapshotPartsForSave(buildPayload(), realDeps)
  return { ...prepared.partHashes, ...overrides }
}

describe('sendSnapshotWithPartsSave(送り方)', () => {
  it('成功: 差分で 1 回。diag(attempt・buildMs・前回の保存の合計 ms)を付ける', async () => {
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const server = scriptedServer(['ok'])
    const outcome = await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: ledger, previousSaveTotalMs: 1234, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    expect(outcome.route).toBe('parts')
    expect(server.calls).toHaveLength(1)
    const body = (server.calls[0] as { body: PartsSaveRequestBody }).body
    expect(Object.keys(body.sent)).toEqual(['week:2026-05-18'])
    expect(body.diag.attempt).toBe(1)
    expect(body.diag.previousSaveTotalMs).toBe(1234)
    expect(typeof body.diag.buildMs).toBe('number')
    expect(body.diag.buildMs).toBeGreaterThanOrEqual(0)
    expect(server.callLegacy).not.toHaveBeenCalled()
  })

  it('食い違い → 返されたキーを足して同じ中身で再送 → もう一度なら全量 → それでもなら通常の失敗(内部語を出さない)', async () => {
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const server = scriptedServer([mismatch(['core']), mismatch(['board']), mismatch(['week:2026-05-11'])])
    const promise = sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: ledger, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    await expect(promise).rejects.toThrow(PARTS_SAVE_GAVE_UP_MESSAGE)
    await promise.catch((error: unknown) => {
      expect((error as Error).message).not.toMatch(/PARTS_|STALE_SNAPSHOT/u)
      expect(isTransientFirebaseSyncError(error)).toBe(false)
    })
    expect(server.calls.map((call) => call.kind)).toEqual(['parts', 'parts', 'parts'])
    const bodies = server.calls.map((call) => (call as { body: PartsSaveRequestBody }).body)
    expect(Object.keys(bodies[0].sent)).toEqual(['week:2026-05-18'])
    // 1 回目の送り直し = 前回の sent ＋ 返されたキー(並びの順)。
    expect(Object.keys(bodies[1].sent)).toEqual(['core', 'week:2026-05-18'])
    // 2 回目の送り直し = 全量。
    expect(Object.keys(bodies[2].sent)).toEqual(['core', 'board', 'week:2026-05-11', 'week:2026-05-18', 'week:2026-05-25'])
    expect(bodies[2].unchanged).toEqual({})
    expect(bodies.map((body) => body.diag.attempt)).toEqual([1, 2, 3])
    // 同じ中身: 同じキーの部品は 3 回とも同じデータ、並び(ui・週キー)も同じ。
    for (const body of bodies.slice(1)) {
      expect(body.weekKeys).toEqual(bodies[0].weekKeys)
      expect(body.ui).toEqual(bodies[0].ui)
      for (const [key, entry] of Object.entries(body.sent)) {
        if (bodies[2].sent[key]) expect(entry).toEqual(bodies[2].sent[key])
      }
    }
    expect(server.callLegacy).not.toHaveBeenCalled()
  })

  it('送り直しは手元のデータから作り直さない(1 回目の分割とハッシュをそのまま使う)', async () => {
    const payload = buildPayload()
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const server = scriptedServer([mismatch(['core']), 'ok'])
    const original = server.callParts.getMockImplementation()!
    server.callParts.mockImplementation(async (body: PartsSaveRequestBody) => {
      // 1 回目の応答の前に手元のデータが変わっても、送り直しの中身は 1 回目と同じ。
      payload.students[0].name = '生徒A(改名)'
      ;(payload.boardState.weeks as Array<Array<{ dateKey: string }>>)[1][0].dateKey = '2026-05-19'
      return original(body)
    })
    const outcome = await sendSnapshotWithPartsSave({ payload, ledgerHashes: ledger, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    expect(outcome.route).toBe('parts')
    const resend = (server.calls[1] as { body: PartsSaveRequestBody }).body
    expect(resend.weekKeys).toEqual(['2026-05-11', '2026-05-18', '2026-05-25'])
    const core = JSON.parse(gunzipNodeBase64(resend.sent.core.data)) as { students: Array<{ name: string }> }
    expect(core.students[0].name).toBe('生徒A')
  })

  it('食い違いの再送 2 回で成功しても 1 回の呼び出し(App の一時エラー 3 回とは別に数える)', async () => {
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const server = scriptedServer([mismatch(['core']), mismatch([]), 'ok'])
    const outcome = await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: ledger, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    expect(outcome).toMatchObject({ route: 'parts', mismatchResends: 2 })
    expect(server.callParts).toHaveBeenCalledTimes(3)
  })

  it('非対応(PARTS_FORMAT_UNSUPPORTED・古い Functions) → 従来の形で 1 回', async () => {
    for (const error of [
      Object.assign(new Error(buildPartsFormatUnsupportedMessage()), { code: 'functions/failed-precondition', details: { reason: 'parts-format-unsupported' } }),
      Object.assign(new Error('payload の形式が不正です。'), { code: 'functions/invalid-argument' }),
    ]) {
      const server = scriptedServer([error, 'ok'])
      const outcome = await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
      expect(outcome).toMatchObject({ route: 'legacy', legacyReason: 'format-unsupported' })
      expect(server.calls.map((call) => call.kind)).toEqual(['parts', 'legacy'])
    }
  })

  it('非対応のあとの従来の形が失敗したら、その失敗をそのまま投げる(もう送り直さない)', async () => {
    const unsupported = Object.assign(new Error(buildPartsFormatUnsupportedMessage()), { details: { reason: 'parts-format-unsupported' } })
    const server = scriptedServer([unsupported, new Error('INTERNAL')])
    await expect(sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })).rejects.toThrow('INTERNAL')
    expect(server.calls).toHaveLength(2)
  })

  it('サーバーが形の不正(parts-invalid)を返したら従来の形で 1 回(決定 4)', async () => {
    const invalid = Object.assign(new Error(PARTS_INVALID_ERROR_MESSAGE), { code: 'functions/invalid-argument', details: { reason: 'parts-invalid', detail: 'format' } })
    const server = scriptedServer([invalid, 'ok'])
    const outcome = await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    expect(outcome).toMatchObject({ route: 'legacy', legacyReason: 'parts-invalid' })
    expect(server.calls.map((call) => call.kind)).toEqual(['parts', 'legacy'])
  })

  it('手元の形の検査に落ちた(週キーの書式外)ら差分を送らず従来の形で 1 回(決定 4)', async () => {
    const payload = buildPayload({ weeks: [week('2026/05/11'), week('2026-05-18')] })
    const server = scriptedServer(['ok'])
    const outcome = await sendSnapshotWithPartsSave({ payload, ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    expect(outcome).toMatchObject({ route: 'legacy', legacyReason: 'local-shape-invalid' })
    expect(server.callParts).not.toHaveBeenCalled()
    expect(server.calls.map((call) => call.kind)).toEqual(['legacy'])
  })

  it('準備(ハッシュ・圧縮)に失敗したら従来の形で 1 回', async () => {
    const server = scriptedServer(['ok'])
    const outcome = await sendSnapshotWithPartsSave({
      payload: buildPayload(), ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy,
      deps: { hash: async () => { throw new Error('no subtle') }, gzipBase64: null },
    })
    expect(outcome).toMatchObject({ route: 'legacy', legacyReason: 'prepare-failed' })
    expect(server.callParts).not.toHaveBeenCalled()
  })

  it('食い違いの送り直しで部品の組み直し(圧縮)に失敗したら、従来の形で 1 回(準備の失敗と同じ道・Task 5 レビュー 1)', async () => {
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const server = scriptedServer([mismatch(['core']), 'ok'])
    let gzipCalls = 0
    const deps = {
      hash: hashSnapshotPartInputInBrowser,
      // 1 回目(週 1 つ)だけ圧縮でき、送り直しで足す core の圧縮は失敗する。
      gzipBase64: async (json: string) => {
        gzipCalls += 1
        if (gzipCalls > 1) throw new Error('gzip failed')
        return gzipTextToBase64InBrowser(json)
      },
    }
    const outcome = await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: ledger, callParts: server.callParts, callLegacy: server.callLegacy, deps })
    expect(outcome).toMatchObject({ route: 'legacy', legacyReason: 'prepare-failed', mismatchResends: 1 })
    expect(server.calls.map((call) => call.kind)).toEqual(['parts', 'legacy'])
  })

  it('diag の数値は端末でも 0〜600000 に収める(前回の合計 ms・組み立ての ms)', async () => {
    const server = scriptedServer(['ok'])
    let tick = 0
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => {
      tick += 1
      return tick === 1 ? 0 : 5_000_000
    })
    try {
      await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, previousSaveTotalMs: 9_999_999, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })
    } finally {
      spy.mockRestore()
    }
    const body = (server.calls[0] as { body: PartsSaveRequestBody }).body
    expect(body.diag.previousSaveTotalMs).toBe(600000)
    expect(body.diag.buildMs).toBe(600000)
    const negative = scriptedServer(['ok'])
    await sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, previousSaveTotalMs: -5, callParts: negative.callParts, callLegacy: negative.callLegacy, deps: realDeps })
    expect((negative.calls[0] as { body: PartsSaveRequestBody }).body.diag.previousSaveTotalMs).toBe(0)
  })

  it('STALE(版数衝突)・already-exists・通信の失敗は送り直さずそのまま投げる(App の既存の扱いへ)', async () => {
    for (const error of [
      Object.assign(new Error('STALE_SNAPSHOT:別の端末でこの教室のデータが更新されています'), { code: 'functions/failed-precondition' }),
      Object.assign(new Error('同じ saveId で異なる保存内容が送信されました。'), { code: 'functions/already-exists' }),
      Object.assign(new Error('INTERNAL'), { code: 'functions/internal' }),
    ]) {
      const server = scriptedServer([error])
      await expect(sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: null, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })).rejects.toBe(error)
      expect(server.calls).toHaveLength(1)
    }
  })

  it('食い違いの送り直しで already-exists が返ったら送り直しをやめて投げる(決定 3)', async () => {
    const ledger = await ledgerWith({ 'week:2026-05-18': 'e'.repeat(64) })
    const exists = Object.assign(new Error('同じ saveId で異なる保存内容が送信されました。'), { code: 'functions/already-exists' })
    const server = scriptedServer([mismatch(['core']), exists])
    await expect(sendSnapshotWithPartsSave({ payload: buildPayload(), ledgerHashes: ledger, callParts: server.callParts, callLegacy: server.callLegacy, deps: realDeps })).rejects.toBe(exists)
    expect(server.calls.map((call) => call.kind)).toEqual(['parts', 'parts'])
  })
})

describe('createPartsSaveCallable(従来の形の呼び出しを包む)', () => {
  it('payload を外して partsSave を載せる(saveId・savedAt・baseVersion などはそのまま)。非対応なら同じリクエストを従来の形で', async () => {
    const raw = vi.fn()
    raw.mockRejectedValueOnce(Object.assign(new Error(buildPartsFormatUnsupportedMessage()), { details: { reason: 'parts-format-unsupported' } }))
    raw.mockResolvedValueOnce({ data: { version: 2 } })
    const callable = createPartsSaveCallable(raw, { ledgerHashes: null, previousSaveTotalMs: undefined, deps: realDeps })
    const request = { workspaceKey: 'main', classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 'save-1', baseVersion: 1, payload: buildPayload() }
    const result = await callable(request)
    expect(result).toEqual({ data: { version: 2 } })
    const first = raw.mock.calls[0][0] as Record<string, unknown>
    expect('payload' in first).toBe(false)
    expect(first).toMatchObject({ workspaceKey: 'main', classroomId: DEV_CLASSROOM_ID, savedAt: 't', saveId: 'save-1', baseVersion: 1 })
    expect((first.partsSave as { format: string }).format).toBe('weekly-parts-v1')
    expect(raw.mock.calls[1][0]).toBe(request)
  })
})
