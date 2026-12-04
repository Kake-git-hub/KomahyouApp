// 週単位の分割保存 段階 C(docs/spec-save-restore.md §9-4-1〜§9-4-3・§9-4-7・2026-12-04): 端末が「変わった部品だけ」送る partsSave。
//
// 役割:
//  - 手元の教室データを共有純関数で分け(splitClassroomSnapshotPayload)、部品ごとに送る JSON とハッシュを作る。
//    ★送る判定は**毎回中身から**(分割＋全部品のハッシュ)。前回のオブジェクトを覚えておく表や参照の比較で計算を省かない
//      (中で書き換えた週を「変わっていない」と申告するとサーバーは古い部品を再利用し、保存したつもりの編集が消える・INV-02 / INV-14)。
//    ★ハッシュはサーバー(functions/src/snapshotPartsWriter.ts buildSnapshotPartsFromPartsSave → buildSnapshotPartFromContent)と同じ入力:
//      送る JSON 文字列を JSON.parse し直した中身の buildSnapshotPartHashInput(sanitize → stableStringify)。サーバーが受け取って
//      解析した中身と同じものからハッシュを作るので、sanitize で変わる値(undefined・NaN・Date など)があっても食い違わない。
//  - 台帳(読込・保存成功時のサーバーの目次の部品ハッシュ)と比べ、違う部品だけ sent・同じ部品は unchanged(ハッシュ)にする。台帳が無ければ全量。
//  - 送り方: 差分 → 食い違い(PARTS_BASE_MISMATCH)なら同じ saveId・**同じ中身**(1 回目に作った分割とハッシュ)で送り直す
//    (1 回目=前回の sent＋返されたキー、2 回目=全量、3 回目=あきらめて通常の失敗・resolveSnapshotPartsResend)。
//    非対応(PARTS_FORMAT_UNSUPPORTED・古い Functions)・形の不正(parts-invalid)・手元の形の検査に落ちた・準備(ハッシュ/圧縮)に失敗
//    → 従来の形(payload 全体)で 1 回送る(保存を止めない)。STALE・already-exists・通信の失敗はそのまま投げる(App の既存の扱い)。
//  - 差分で送るのは開発用教室・テスト教室だけ(機能フラグ weeklySplitDeltaSave・development-only)＋crypto.subtle が使えるとき。
//    本番の教室は従来の形のまま 1 つも変えない。
import {
  buildSnapshotPartHashInput,
  listSnapshotPartContents,
  resolveSnapshotPartsResend,
  resolveSnapshotPartsToSend,
  SNAPSHOT_PART_ENCODING,
  SNAPSHOT_PARTS_SAVE_REQUEST_FORMAT,
  splitClassroomSnapshotPayload,
  validateSnapshotPartsSaveShape,
} from '../../utils/classroomSnapshotParts'
import { isFeatureEnabledForClassroom } from '../../utils/featureRollout'
import {
  PARTS_BASE_MISMATCH_ERROR_MARKER,
  PARTS_FORMAT_UNSUPPORTED_ERROR_MARKER,
  PARTS_INVALID_ERROR_MESSAGE,
  PARTS_SAVE_GAVE_UP_MESSAGE,
} from '../../utils/saveProgressMessages'
import { getFirebaseBackendConfig } from './config'

export type PartsSaveSentEntry = { encoding: 'gzip-base64' | 'json'; data: string }

export type PartsSaveBody = {
  format: 'weekly-parts-v1'
  ui: unknown
  hasBoardState: boolean
  weekKeys: string[]
  sent: Record<string, PartsSaveSentEntry>
  unchanged: Record<string, string>
}

/** 端末の診断(saveAttempts.clientDiag に記録される・保存の可否には使われない)。 */
export type PartsSaveDiag = { attempt: number; buildMs: number; previousSaveTotalMs?: number }

export type PartsSaveRequestBody = PartsSaveBody & { diag: PartsSaveDiag }

export type PartsSaveDeps = {
  /** 部品ハッシュ(SHA-256・小文字 16 進 64 桁)。 */
  hash: (input: string) => Promise<string>
  /** gzip して base64(サーバーの gunzipBase64 が読める形)。使えない環境は null(encoding: 'json')。 */
  gzipBase64: ((json: string) => Promise<string>) | null
}

/** 1 回の保存で作る部品の一式(送り直しでも作り直さない)。 */
export type PreparedSnapshotParts = {
  ui: unknown
  hasBoardState: boolean
  weekKeys: string[]
  /** 部品キーの並び(core →〔board〕→ 週・手元の順)。 */
  allKeys: string[]
  /** 部品キー → 送る JSON 文字列。 */
  jsonByKey: ReadonlyMap<string, string>
  /** 部品キー → ハッシュ(サーバーと同じ計算)。 */
  partHashes: Record<string, string>
  /** 部品キー → 送る形(圧縮済み)。送り直しで同じ部品を圧縮し直さない。 */
  encodedByKey: Map<string, PartsSaveSentEntry>
}

// ---------------------------------------------------------------------------
// 部品を作る
// ---------------------------------------------------------------------------

/**
 * 手元の教室データを部品に分け、送る JSON とハッシュを作る。★毎回中身から作る(参照の同一性で省かない)。
 */
export async function prepareSnapshotPartsForSave(payload: unknown, deps: PartsSaveDeps): Promise<PreparedSnapshotParts> {
  const split = splitClassroomSnapshotPayload(payload)
  const allKeys: string[] = []
  const jsonByKey = new Map<string, string>()
  const partHashes: Record<string, string> = {}
  for (const entry of listSnapshotPartContents(split)) {
    const json = JSON.stringify(entry.content)
    // サーバーは受け取った JSON を解析し直した中身からハッシュを作る。同じものから作る(sanitize で変わる値があっても食い違わない)。
    const hash = await deps.hash(buildSnapshotPartHashInput(JSON.parse(json)))
    allKeys.push(entry.partKey)
    jsonByKey.set(entry.partKey, json)
    partHashes[entry.partKey] = hash
  }
  return {
    ui: split.ui,
    hasBoardState: split.hasBoardState,
    weekKeys: split.weeks.map((week) => week.key),
    allKeys,
    jsonByKey,
    partHashes,
    encodedByKey: new Map(),
  }
}

async function encodePart(prepared: PreparedSnapshotParts, partKey: string, deps: PartsSaveDeps): Promise<PartsSaveSentEntry> {
  const cached = prepared.encodedByKey.get(partKey)
  if (cached) return cached
  const json = prepared.jsonByKey.get(partKey)
  if (typeof json !== 'string') throw new Error(`部品 ${partKey} がありません`)
  const entry: PartsSaveSentEntry = deps.gzipBase64
    ? { encoding: SNAPSHOT_PART_ENCODING, data: await deps.gzipBase64(json) }
    : { encoding: 'json', data: json }
  prepared.encodedByKey.set(partKey, entry)
  return entry
}

/** 作った部品の一式から送る中身を作る。forceSentKeys はそのキーを必ず sent に入れる('all' は全量)。台帳が null なら全量。 */
export async function buildPartsSaveBodyFromPrepared(
  prepared: PreparedSnapshotParts,
  input: { ledgerHashes: Record<string, string> | null; forceSentKeys?: readonly string[] | 'all' },
  deps: PartsSaveDeps,
): Promise<{ body: PartsSaveBody; sendMode: 'full' | 'delta'; allKeys: string[]; sentKeys: string[] }> {
  const compared = resolveSnapshotPartsToSend({ currentHashes: prepared.partHashes, ledgerHashes: input.ledgerHashes })
  const forced = input.forceSentKeys === 'all' ? new Set(prepared.allKeys) : new Set(input.forceSentKeys ?? [])
  const wanted = new Set([...compared.sent, ...forced])
  const sentKeys = prepared.allKeys.filter((key) => wanted.has(key))
  const sent: Record<string, PartsSaveSentEntry> = {}
  const unchanged: Record<string, string> = {}
  for (const key of prepared.allKeys) {
    if (wanted.has(key)) {
      sent[key] = await encodePart(prepared, key, deps)
    } else {
      unchanged[key] = compared.unchanged[key]
    }
  }
  return {
    body: {
      format: SNAPSHOT_PARTS_SAVE_REQUEST_FORMAT,
      ui: prepared.ui,
      hasBoardState: prepared.hasBoardState,
      weekKeys: [...prepared.weekKeys],
      sent,
      unchanged,
    },
    sendMode: Object.keys(unchanged).length === 0 ? 'full' : 'delta',
    allKeys: [...prepared.allKeys],
    sentKeys,
  }
}

/** 手元の教室データから送る中身を作る。forceSentKeys はそのキーを必ず sent に入れる('all' は全量)。台帳が null なら全量。 */
export async function buildPartsSaveBody(
  input: { payload: unknown; ledgerHashes: Record<string, string> | null; forceSentKeys?: readonly string[] | 'all' },
  deps: PartsSaveDeps,
): Promise<{ body: PartsSaveBody; sendMode: 'full' | 'delta'; allKeys: string[]; sentKeys: string[] }> {
  const prepared = await prepareSnapshotPartsForSave(input.payload, deps)
  return buildPartsSaveBodyFromPrepared(prepared, { ledgerHashes: input.ledgerHashes, forceSentKeys: input.forceSentKeys }, deps)
}

/** 送る前の形の検査(サーバーと同じ validateSnapshotPartsSaveShape)。よければ null。 */
export function validatePartsSaveBody(body: PartsSaveBody): string | null {
  return validateSnapshotPartsSaveShape({
    format: body.format,
    hasBoardState: body.hasBoardState,
    weekKeys: body.weekKeys,
    sentKeys: Object.keys(body.sent),
    unchanged: body.unchanged,
  })
}

// ---------------------------------------------------------------------------
// エラーの見分け
// ---------------------------------------------------------------------------

function readErrorParts(error: unknown): { message: string; code: string; details: Record<string, unknown> | null } {
  if (!error || typeof error !== 'object') return { message: String(error ?? ''), code: '', details: null }
  const record = error as { message?: unknown; code?: unknown; details?: unknown }
  const details = record.details && typeof record.details === 'object' && !Array.isArray(record.details) ? record.details as Record<string, unknown> : null
  return {
    message: typeof record.message === 'string' ? record.message : '',
    code: typeof record.code === 'string' ? record.code : '',
    details,
  }
}

/** 食い違い(申告が目次と違う・サーバーは何も書いていない)なら返されたキー(無ければ空)。違えば null。 */
export function isPartsBaseMismatchError(error: unknown): string[] | null {
  const { message, details } = readErrorParts(error)
  if (details?.reason !== 'parts-base-mismatch' && !message.includes(PARTS_BASE_MISMATCH_ERROR_MARKER)) return null
  const keys = Array.isArray(details?.keys) ? (details.keys as unknown[]).filter((key): key is string => typeof key === 'string') : []
  return keys
}

/** その教室は差分を受けられない(印)、または partsSave を知らない古い Functions(invalid-argument「payload の形式が不正です。」)。 */
export function isPartsFormatUnsupportedError(error: unknown): boolean {
  const { message, code, details } = readErrorParts(error)
  if (details?.reason === 'parts-format-unsupported' || message.includes(PARTS_FORMAT_UNSUPPORTED_ERROR_MARKER)) return true
  return code.endsWith('invalid-argument') && message === 'payload の形式が不正です。'
}

/** サーバーが partsSave の形を不正とした(parts-invalid)。 */
export function isPartsInvalidError(error: unknown): boolean {
  const { message, details } = readErrorParts(error)
  return details?.reason === 'parts-invalid' || message === PARTS_INVALID_ERROR_MESSAGE
}

/** 食い違いの送り直しを決まった回数でやめたときの失敗(内部の印を含まない文・App の既存の失敗表示に乗る)。 */
export class PartsSaveGaveUpError extends Error {
  /** 最後に返ったサーバーのエラー(調べるとき用・画面には出さない)。 */
  readonly lastError: unknown
  constructor(lastError: unknown) {
    super(PARTS_SAVE_GAVE_UP_MESSAGE)
    this.name = 'PartsSaveGaveUpError'
    this.lastError = lastError
  }
}

// ---------------------------------------------------------------------------
// 送り方
// ---------------------------------------------------------------------------

export type PartsSaveLegacyReason = 'local-shape-invalid' | 'prepare-failed' | 'format-unsupported' | 'parts-invalid'

export type PartsSaveOutcome<T> = {
  data: T
  route: 'parts' | 'legacy'
  legacyReason?: PartsSaveLegacyReason
  /** 食い違いで送り直した回数(App の一時エラーの再試行とは別)。 */
  mismatchResends: number
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
}

/** diag の数値の上限(サーバーの PARTS_SAVE_CLIENT_DIAG_MAX と同じ・端末でも 0〜600000 の整数に収める)。 */
const PARTS_SAVE_DIAG_MAX_MS = 600000

function clampDiagMs(value: number): number {
  return Math.min(PARTS_SAVE_DIAG_MAX_MS, Math.max(0, Math.round(value)))
}

/**
 * 差分(partsSave)で送り、だめなら決まった形で送り直す・従来の形へ切り替える。callParts / callLegacy は同じ saveId で呼ぶ前提。
 */
export async function sendSnapshotWithPartsSave<T>(params: {
  payload: unknown
  ledgerHashes: Record<string, string> | null
  /** 前回の保存(この教室)で、保存の処理開始から成功の応答までにかかった合計 ms。 */
  previousSaveTotalMs?: number | null
  callParts: (partsSave: PartsSaveRequestBody) => Promise<T>
  callLegacy: () => Promise<T>
  deps: PartsSaveDeps
}): Promise<PartsSaveOutcome<T>> {
  const sendLegacy = async (legacyReason: PartsSaveLegacyReason, mismatchResends: number): Promise<PartsSaveOutcome<T>> => ({
    data: await params.callLegacy(),
    route: 'legacy',
    legacyReason,
    mismatchResends,
  })

  let prepared: PreparedSnapshotParts
  let built: Awaited<ReturnType<typeof buildPartsSaveBodyFromPrepared>>
  const buildStartedAt = nowMs()
  try {
    prepared = await prepareSnapshotPartsForSave(params.payload, params.deps)
    built = await buildPartsSaveBodyFromPrepared(prepared, { ledgerHashes: params.ledgerHashes }, params.deps)
  } catch (error) {
    console.warn('[partsSave] 部品の準備に失敗したため、教室データ全体で保存します。', error instanceof Error ? error.message : String(error))
    return sendLegacy('prepare-failed', 0)
  }
  let buildMs = nowMs() - buildStartedAt

  // 手元の形の検査(週キーの書式など)に落ちたら差分を送らない(本番に書式外の週があっても従来どおり保存できる・決定 4)。
  const shapeError = validatePartsSaveBody(built.body)
  if (shapeError) {
    console.warn(`[partsSave] 差分の形の検査に落ちたため、教室データ全体で保存します: ${shapeError}`)
    return sendLegacy('local-shape-invalid', 0)
  }

  let mismatchCount = 0
  for (;;) {
    // buildMs: 1 回目は部品の準備(分割・ハッシュ・圧縮)の時間。送り直しのときは組み直し(足した部品の圧縮など)の時間だけ。
    const diag: PartsSaveDiag = {
      attempt: mismatchCount + 1,
      buildMs: clampDiagMs(buildMs),
      ...(typeof params.previousSaveTotalMs === 'number' && Number.isFinite(params.previousSaveTotalMs) ? { previousSaveTotalMs: clampDiagMs(params.previousSaveTotalMs) } : {}),
    }
    try {
      const data = await params.callParts({ ...built.body, diag })
      return { data, route: 'parts', mismatchResends: mismatchCount }
    } catch (error) {
      const mismatchKeys = isPartsBaseMismatchError(error)
      if (mismatchKeys) {
        mismatchCount += 1
        const resend = resolveSnapshotPartsResend({ attempt: mismatchCount, previousSentKeys: built.sentKeys, mismatchKeys, allKeys: built.allKeys })
        if (resend.sendMode === 'give-up') throw new PartsSaveGaveUpError(error)
        // 同じ saveId の送り直しは同じ中身(1 回目に作った分割とハッシュ・手元のデータから作り直さない)。返されたキーを sent へ移すだけ。
        const rebuildStartedAt = nowMs()
        try {
          built = await buildPartsSaveBodyFromPrepared(
            prepared,
            { ledgerHashes: params.ledgerHashes, forceSentKeys: resend.sendMode === 'full' ? 'all' : resend.sentKeys },
            params.deps,
          )
        } catch (rebuildError) {
          // 組み直し(足した部品の圧縮など)に失敗 → 準備の失敗と同じく従来の形で 1 回(同じ saveId・同じ中身なので照合は通る)。
          console.warn('[partsSave] 送り直しの部品の組み直しに失敗したため、教室データ全体で保存します。', rebuildError instanceof Error ? rebuildError.message : String(rebuildError))
          return sendLegacy('prepare-failed', mismatchCount)
        }
        buildMs = nowMs() - rebuildStartedAt
        continue
      }
      // その教室は差分を受けられない・形が不正 → 従来の形で 1 回(サーバーは記録を書いていない)。
      if (isPartsFormatUnsupportedError(error)) return sendLegacy('format-unsupported', mismatchCount)
      if (isPartsInvalidError(error)) return sendLegacy('parts-invalid', mismatchCount)
      // STALE・already-exists・通信の失敗などは送り直さない(App の既存の扱いへ)。
      throw error
    }
  }
}

/**
 * 従来の形の保存の呼び出し(リクエストに payload)を包み、partsSave で送る呼び出しにする。payload を外して partsSave を載せ、
 * ほかの項目(saveId・savedAt・baseVersion・操作ログなど)はそのまま。従来の形へ切り替えるときは**同じリクエスト**をそのまま送る。
 */
export function createPartsSaveCallable<Req extends { payload?: unknown; partsSave?: PartsSaveRequestBody }, Res>(
  callable: (request: Req) => Promise<Res>,
  options: { ledgerHashes: Record<string, string> | null; previousSaveTotalMs: number | null | undefined; deps: PartsSaveDeps },
): (request: Req) => Promise<Res> {
  return async (request) => {
    const { payload, ...rest } = request
    const outcome = await sendSnapshotWithPartsSave<Res>({
      payload,
      ledgerHashes: options.ledgerHashes,
      previousSaveTotalMs: options.previousSaveTotalMs,
      callParts: (partsSave) => callable({ ...rest, partsSave } as Req),
      callLegacy: () => callable(request),
      deps: options.deps,
    })
    return outcome.data
  }
}

// ---------------------------------------------------------------------------
// ブラウザの道具と、差分で送る条件
// ---------------------------------------------------------------------------

type CompressionStreamConstructor = new (format: 'gzip') => TransformStream

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

/** gzip して base64(boardShare.ts と同じ CompressionStream の書き方)。CompressionStream が無い環境は呼ばない(resolveBrowserPartsSaveDeps が null を渡す)。 */
export async function gzipTextToBase64InBrowser(text: string): Promise<string> {
  const CompressionStreamClass = (globalThis as { CompressionStream?: CompressionStreamConstructor }).CompressionStream
  if (!CompressionStreamClass) throw new Error('CompressionStream が使えません')
  const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStreamClass('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  return bytesToBase64(new Uint8Array(buffer))
}

/** ブラウザの道具(ハッシュは crypto.subtle・gzip は CompressionStream が無ければ null=json で送る)。 */
export function resolveBrowserPartsSaveDeps(hash: (input: string) => Promise<string>): PartsSaveDeps {
  const hasCompressionStream = typeof (globalThis as { CompressionStream?: unknown }).CompressionStream === 'function'
  return { hash, gzipBase64: hasCompressionStream ? gzipTextToBase64InBrowser : null }
}

/**
 * 差分で送るか: 教室ごとの機能フラグ weeklySplitDeltaSave(開発用教室・テスト教室)が真で、crypto.subtle が使えるとき。
 * env はテスト用(省略時は今の環境)。
 */
export function shouldSendPartsSaveForClassroom(
  classroomId: string,
  env?: { subtle?: unknown; workspaceKey?: string },
): boolean {
  const subtle = env ? env.subtle : (globalThis as { crypto?: { subtle?: unknown } }).crypto?.subtle
  if (!subtle || typeof (subtle as { digest?: unknown }).digest !== 'function') return false
  const workspaceKey = env?.workspaceKey ?? getFirebaseBackendConfig().workspaceKey
  return isFeatureEnabledForClassroom('weeklySplitDeltaSave', { id: classroomId }, workspaceKey)
}
