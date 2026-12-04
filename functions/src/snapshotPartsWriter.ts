// 週単位の分割保存(docs/spec-save-restore.md §9)の【サーバーの書き手】の純ロジック(段階 B・2026-10-28)。
//
// index.ts の saveClassroomSnapshotFromCallable / lectureSubmissionApi は Firestore の読み書き(トランザクション)だけを担い、
// 「何を書くか・書いてよいか」の判定はここの純関数で決める(§9-13 ユニット「保存の判定」・AC-9〜15)。
//  - buildSnapshotParts        … 教室データ全体を共有純関数で部品に分け、部品ごとに SHA-256・gzip(level 9)・全体ハッシュを作る。
//  - toSnapshotPartsToWrite / buildSnapshotPartsFromPartsSave … 従来の形(全体)と partsSave(変わった部品だけ・段階 C)を同じ「書く材料」にする。
//                                partsSave は検査 → 解凍 → JSON 解析 → sanitize → 中身からハッシュ(申告値は送っていない部品にだけ使う・§9-4-4 2〜3)。
//                                部品 1 つを作る処理(json・hash・圧縮・rawBytes)は buildSnapshotPartFromContent の 1 か所(従来の形と partsSave で共有)。
//  - resolveSaveAttemptReplay / resolveReplayManifestHashes / buildPartsSaveAttemptRecord … 同じ saveId の照合(全体ハッシュ)・リプレイの応答・
//                                saveAttempts の記録項目(段階 C・§9-17・§9-10・オーナー指示 2026-12-04「確認が面倒にならないよう」)。
//  - planSnapshotPartsCommit   … トランザクションの中で「目次 + 送られた部品」から 確定済みの再送 / STALE / 空データ / 上限超過 /
//                                書く部品(新 ID)と再利用する部品 と 新しい目次 を決める(§9-4-4 6・§9-4-5・§9-4-6)。
//                                段階 C: unchanged の申告ハッシュを目次と照合し、違えば base-mismatch(何も書かない・§9-4-4 6-4)。
//  - verifySnapshotPartsReadback … 読み戻し検証(目次の saveId・version・全体ハッシュ ＋ この保存で書いた部品すべて・§9-4-4 7)。
//  - mergeLectureSubmissionIntoPayload / buildQrMergedCorePart … QR 提出のマージ(K-9: 版数・savedAt・saveId 据え置き・§9-6)。
//  - resolveSnapshotPartsCapacityNotices … 85% の容量注意と 50% の「第 2 段着手の合図」(§9-3-7)。
//
// ★守ること(§9-2 K-1〜K-11 と INV-14)
//  - 部品は不変。中身が変われば必ず新しい文書 ID(buildSnapshotPartDocId = kind~key~v版~書き手)。同じ ID へは同じ内容しか書かない。
//  - 旧形式の教室の最初の保存(移行)は**全部品を書く**(旧本体からの「再利用」はしない・§9-4-4 6-5 の簡約)。一方通行(§9-7-1)。
//  - トランザクションの上限(書き込み 400 件・8MiB・1 文書 1MiB)を超えたら**分けて書かずに拒否**(§9-4-5)。
//  - 判定だけ。Firestore・メール・saveAttempts はここで触らない(トランザクションは再実行されうる)。
import { gunzipSync, gzipSync } from 'node:zlib'
import {
  buildSnapshotCompositeHashInput,
  buildSnapshotCompositeHashInputFromLayout,
  buildSnapshotCompositeHashInputFromManifest,
  buildSnapshotPartDocId,
  buildSnapshotPartHashInput,
  buildSnapshotPartHashMapFromManifest,
  buildSnapshotWeekPartKey,
  isSnapshotPartsManifest,
  isSnapshotWeekContentForKey,
  listSnapshotPartContents,
  listSnapshotPartKeysForLayout,
  listSnapshotPartReferences,
  normalizeSnapshotUiState,
  parseSnapshotPartKey,
  SNAPSHOT_BOARD_UI_FIELDS,
  SNAPSHOT_PART_ENCODING,
  SNAPSHOT_PART_KEY_BOARD,
  SNAPSHOT_PART_KEY_CORE,
  SNAPSHOT_PARTS_HASH_SCHEME,
  SNAPSHOT_PARTS_STORAGE_FORMAT,
  SNAPSHOT_PARTS_STORAGE_FORMAT_VERSION,
  SNAPSHOT_PARTS_SUBCOLLECTION,
  sanitizeSnapshotValue,
  splitClassroomSnapshotPayload,
  validateSnapshotPartsManifest,
  validateSnapshotPartsSaveShape,
  type SnapshotPartDoc,
  type SnapshotPartInfo,
  type SnapshotPartKind,
  type SnapshotPartsManifest,
  type SnapshotPartsSaveLayout,
  type SnapshotUiState,
  type SplitClassroomSnapshot,
} from './generated/classroomSnapshotParts'
import { countClassroomManagementData } from './classroomManagementCount'
import { resolveOptimisticVersionDecision } from './optimisticVersion'
import { estimateFirestoreDocumentBytes, FIRESTORE_DOCUMENT_MAX_BYTES, SNAPSHOT_CAPACITY_WARNING_RATIO, SNAPSHOT_GZIP_LEVEL } from './snapshotCapacity'
import { decodeSnapshotPartDoc, hashSnapshotPartInput } from './snapshotPartsReader'

// ---------------------------------------------------------------------------
// 上限(§9-3-7・§9-4-5)。Firestore の 500 件・10MiB の 8 割。
// ---------------------------------------------------------------------------
export const SNAPSHOT_PARTS_TX_MAX_WRITES = 400
export const SNAPSHOT_PARTS_TX_MAX_BYTES = 8 * 1024 * 1024
/** トランザクションの 50%(200 件・5MiB)以上で「第 2 段(部品の先書き)着手の合図」を知らせる。 */
export const SNAPSHOT_PARTS_TX_NOTICE_WRITES = 200
export const SNAPSHOT_PARTS_TX_NOTICE_BYTES = 5 * 1024 * 1024
/** core / board の保存サイズが 512KiB 以上で「部品の追加分割(第 2 段)着手の合図」を知らせる。 */
export const SNAPSHOT_PART_SPLIT_NOTICE_BYTES = 512 * 1024

/** SHA-256(16 進)。実装は読み手の hashSnapshotPartInput 1 つ(regression-reviewer 低-5: 二重実装にしない)。 */
export function sha256Hex(input: string): string {
  return hashSnapshotPartInput(input)
}

/**
 * 保存の書き手 ID(部品文書 ID の末尾 12 文字に入る)。saveId は `${savedAt}_${classroomId}_${uuid}` で先頭 12 文字が時刻(同じ時間帯で全保存が同じ)に
 * なるため、saveId の SHA-256 の先頭 12 文字を使う(regression-reviewer 中-1: 文書 ID が一意でないと「部品は不変」が崩れる)。
 */
export function buildSaveWriterId(saveId: string): string {
  return sha256Hex(saveId).slice(0, 12)
}

// ---------------------------------------------------------------------------
// 部品を作る
// ---------------------------------------------------------------------------

export type BuiltSnapshotPart = {
  partKey: string
  kind: SnapshotPartKind
  key: string
  /** 部品ハッシュ(SHA-256 of stableStringify(sanitize 済みの中身))。 */
  hash: string
  /** 中身の JSON(sanitize 済み)。 */
  json: string
  compressedData: string
  rawBytes: number
  storedBytes: number
}

export type BuiltSnapshotParts = {
  split: SplitClassroomSnapshot
  parts: BuiltSnapshotPart[]
  /** 部品キー → ハッシュ(応答の partHashes・読み戻しの照合に使う)。 */
  partHashes: Record<string, string>
  compositeHash: string
}

/** 1 部品の圧縮(サーバーは常に level 9・§9-3-5)。 */
export function compressSnapshotPartJson(json: string): string {
  return gzipSync(Buffer.from(json, 'utf8'), { level: SNAPSHOT_GZIP_LEVEL }).toString('base64')
}

/**
 * 教室データ全体(従来の形 `payload`)を部品に分け、部品ごとのハッシュ・圧縮・全体ハッシュを作る。
 * 分割・週キーは共有純関数(splitClassroomSnapshotPayload)だけが行う。sanitize は分割の中で済む。
 */
/**
 * sanitize 済みの中身から部品 1 つを作る(JSON・SHA-256・gzip level 9・バイト数)。従来の形(buildSnapshotParts)と partsSave
 * (buildSnapshotPartsFromPartsSave)で**同じ 1 か所**を通す(Task 2 レビュー申し送り 8: 別々に書くと片方だけ変わって全体ハッシュが食い違う)。
 */
export function buildSnapshotPartFromContent(entry: { partKey: string; kind: SnapshotPartKind; key: string; content: unknown }): BuiltSnapshotPart {
  const json = JSON.stringify(entry.content)
  const hash = sha256Hex(buildSnapshotPartHashInput(entry.content))
  const compressedData = compressSnapshotPartJson(json)
  return {
    partKey: entry.partKey,
    kind: entry.kind,
    key: entry.key,
    hash,
    json,
    compressedData,
    rawBytes: Buffer.byteLength(json, 'utf8'),
    storedBytes: compressedData.length,
  }
}

export function buildSnapshotParts(payload: Record<string, unknown>): BuiltSnapshotParts {
  const split = splitClassroomSnapshotPayload(payload)
  const parts = listSnapshotPartContents(split).map<BuiltSnapshotPart>((entry) => buildSnapshotPartFromContent(entry))
  const partHashes: Record<string, string> = {}
  for (const part of parts) partHashes[part.partKey] = part.hash
  const compositeHash = sha256Hex(buildSnapshotCompositeHashInput({
    ui: split.ui,
    hasBoardState: split.hasBoardState,
    coreHash: partHashes[SNAPSHOT_PART_KEY_CORE],
    boardHash: split.hasBoardState ? partHashes[SNAPSHOT_PART_KEY_BOARD] ?? null : null,
    weeks: split.weeks.map((week) => [week.key, partHashes[buildSnapshotWeekPartKey(week.key)]] as const),
  }))
  return { split, parts, partHashes, compositeHash }
}

// ---------------------------------------------------------------------------
// 書く材料(従来の形も partsSave も同じ型・段階 C)
// ---------------------------------------------------------------------------

/** 書く材料。従来の形も差分も同じ型(従来の形は unchanged が空)。 */
export type SnapshotPartsToWrite = {
  layout: SnapshotPartsSaveLayout
  /** 送られた(または全量から作った)部品だけ。並びの順。 */
  parts: BuiltSnapshotPart[]
  /** 送らない部品の申告ハッシュ(部品キー → ハッシュ)。 */
  unchanged: Record<string, string>
  /** 全部品キー → ハッシュ(parts は中身からの計算値・unchanged は申告値)。 */
  partHashes: Record<string, string>
  compositeHash: string
  /** core を送ったときだけその中身の管理データ件数。送っていなければ null(目次の値を引き継ぐ)。 */
  sentCoreManagementCount: number | null
  /** 送られた部品の rawBytes の合計。 */
  sentRawBytes: number
}

/** 従来の形(教室データ全体から作った部品)を「全部品を送った」書く材料にする。 */
export function toSnapshotPartsToWrite(built: BuiltSnapshotParts, managementCount: number): SnapshotPartsToWrite {
  return {
    layout: { ui: built.split.ui, hasBoardState: built.split.hasBoardState, weekKeys: built.split.weeks.map((week) => week.key) },
    parts: built.parts,
    unchanged: {},
    partHashes: built.partHashes,
    compositeHash: built.compositeHash,
    sentCoreManagementCount: managementCount,
    sentRawBytes: built.parts.reduce((total, part) => total + part.rawBytes, 0),
  }
}

/** ok のときの sentDataBytes = 実際に受けた sent の data の総量(UTF-8 バイト・saveAttempts.requestBytes)。 */
export type DecodedPartsSave = { ok: true; value: SnapshotPartsToWrite; sentDataBytes: number } | { ok: false; reason: string }

/**
 * partsSave の受け付けの上限(Task 2 レビュー申し送り 4)。
 *  - sent の data の総量: 32MiB = 呼び出し 1 回の受け付けの上限(Cloud Functions 第 2 世代の HTTP リクエスト 32MiB)。従来の形(payload 全体)が
 *    受けられる大きさと同じで、これを超える partsSave はそもそも届かない。解凍の前に落とす。
 *  - 解凍後の合計: 64MiB(日大前校の教室データ全体は約 8MB・8 倍の余裕)。gzip の解凍には残りの量を maxOutputLength として渡し、
 *    小さな圧縮データが巨大に膨らむ入力でメモリ(512MiB)を食い切らない。
 */
export const SNAPSHOT_PARTS_SAVE_MAX_SENT_BYTES = 32 * 1024 * 1024
export const SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES = 64 * 1024 * 1024

/** gzip-base64 を UTF-8 文字列へ。maxOutputLength を超える出力は ERR_BUFFER_TOO_LARGE の例外(index.ts が buildSnapshotPartsFromPartsSave に渡す)。 */
export function gunzipBase64Utf8(data: string, maxOutputLength: number): string {
  return gunzipSync(Buffer.from(data, 'base64'), { maxOutputLength }).toString('utf8')
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** core に入ってはいけない項目(分割で board / ui へ行く。混ざると組み立て直したとき別の教室データになる)。 */
const CORE_FORBIDDEN_FIELDS = ['boardState', 'screen'] as const
/** board に入ってはいけない項目(週と ui は別に持つ)。 */
const BOARD_FORBIDDEN_FIELDS = ['weeks', ...SNAPSHOT_BOARD_UI_FIELDS] as const

/**
 * partsSave(§9-4-1)を検査・解凍・sanitize・ハッシュ計算する(§9-4-4 2〜3)。gunzip は外から渡す。だめなら理由の短い印:
 * 'format'(本体がオブジェクトでない・または validateSnapshotPartsSaveShape の各理由) | 'sent-invalid' | 'sent-invalid:<k>' | 'ui-invalid' |
 * 'decode-failed:<k>' | 'json-invalid:<k>' | 'content-invalid:<k>' | 'week-key-mismatch:<k>'。
 * ★送られた部品のハッシュは**中身からの計算値**だけ(端末の申告は使わない)。申告値は送っていない部品(unchanged)にだけ使い、
 *   その照合は目次と突き合わせる planSnapshotPartsCommit が行う(INV-14)。
 */
export function buildSnapshotPartsFromPartsSave(
  raw: unknown,
  deps: {
    /** maxOutputLength = 解凍してよい残りのバイト数。超えたら例外にする(code 'ERR_BUFFER_TOO_LARGE' なら decoded-too-large)。 */
    gunzipBase64: (data: string, maxOutputLength: number) => string
    /** 上限の差し替え(テスト用)。省略時は SNAPSHOT_PARTS_SAVE_MAX_SENT_BYTES / SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES。 */
    maxSentBytes?: number
    maxDecodedBytes?: number
  },
): DecodedPartsSave {
  if (!isRecordObject(raw)) return { ok: false, reason: 'format' }
  // 信用できない入力: sent はオブジェクト、各値は { encoding: 'json' | 'gzip-base64', data: 文字列 }。
  const sentRaw = raw.sent
  if (!isRecordObject(sentRaw)) return { ok: false, reason: 'sent-invalid' }
  const sentKeys = Object.keys(sentRaw)
  for (const key of sentKeys) {
    const entry = sentRaw[key]
    if (!isRecordObject(entry) || (entry.encoding !== 'json' && entry.encoding !== SNAPSHOT_PART_ENCODING) || typeof entry.data !== 'string') {
      return { ok: false, reason: `sent-invalid:${key}` }
    }
  }
  // 受け付けの上限: 送られた data の総量(解凍の前)。
  const maxSentBytes = deps.maxSentBytes ?? SNAPSHOT_PARTS_SAVE_MAX_SENT_BYTES
  const maxDecodedBytes = deps.maxDecodedBytes ?? SNAPSHOT_PARTS_SAVE_MAX_DECODED_BYTES
  const sentDataBytes = sentKeys.reduce((total, key) => total + Buffer.byteLength((sentRaw[key] as { data: string }).data, 'utf8'), 0)
  if (sentDataBytes > maxSentBytes) return { ok: false, reason: 'sent-too-large' }
  const unchangedRaw = raw.unchanged
  const shapeError = validateSnapshotPartsSaveShape({
    format: raw.format,
    hasBoardState: raw.hasBoardState,
    weekKeys: raw.weekKeys,
    sentKeys,
    unchanged: unchangedRaw as Record<string, unknown>,
  })
  if (shapeError) return { ok: false, reason: shapeError }
  // ui は plain object(目次の検査 validateSnapshotPartsManifest と同じ基準: 配列・null・文字列は不可)。
  const uiRaw = raw.ui
  if (!uiRaw || typeof uiRaw !== 'object' || Array.isArray(uiRaw)) return { ok: false, reason: 'ui-invalid' }

  const layout: SnapshotPartsSaveLayout = {
    // 目次には平文で書くので、従来の形と同じく sanitize → JSON 往復で正規化する(splitClassroomSnapshotPayload と同じ)。
    ui: normalizeSnapshotUiState((sanitizeSnapshotValue(uiRaw) ?? {}) as SnapshotUiState),
    hasBoardState: raw.hasBoardState as boolean,
    weekKeys: [...(raw.weekKeys as string[])],
  }
  const unchanged: Record<string, string> = {}
  for (const [key, hash] of Object.entries(unchangedRaw as Record<string, unknown>)) unchanged[key] = hash as string

  const sentSet = new Set(sentKeys)
  const parts: BuiltSnapshotPart[] = []
  const partHashes: Record<string, string> = {}
  let sentCoreManagementCount: number | null = null
  let sentRawBytes = 0
  let decodedBytes = 0
  for (const partKey of listSnapshotPartKeysForLayout(layout)) {
    if (!sentSet.has(partKey)) {
      partHashes[partKey] = unchanged[partKey]
      continue
    }
    const parsedKey = parseSnapshotPartKey(partKey)
    if (!parsedKey) return { ok: false, reason: `content-invalid:${partKey}` }
    const entry = sentRaw[partKey] as { encoding: string; data: string }
    let text: string
    const remainingDecodedBytes = maxDecodedBytes - decodedBytes
    if (remainingDecodedBytes <= 0) return { ok: false, reason: `decoded-too-large:${partKey}` }
    if (entry.encoding === SNAPSHOT_PART_ENCODING) {
      try {
        text = deps.gunzipBase64(entry.data, remainingDecodedBytes)
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code === 'ERR_BUFFER_TOO_LARGE') return { ok: false, reason: `decoded-too-large:${partKey}` }
        return { ok: false, reason: `decode-failed:${partKey}` }
      }
    } else {
      text = entry.data
    }
    const textBytes = Buffer.byteLength(text, 'utf8')
    if (textBytes > remainingDecodedBytes) return { ok: false, reason: `decoded-too-large:${partKey}` }
    decodedBytes += textBytes
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return { ok: false, reason: `json-invalid:${partKey}` }
    }
    const content = sanitizeSnapshotValue(parsed) ?? null
    if (parsedKey.kind === 'week') {
      if (!Array.isArray(content)) return { ok: false, reason: `content-invalid:${partKey}` }
      if (!isSnapshotWeekContentForKey(content, parsedKey.key)) return { ok: false, reason: `week-key-mismatch:${partKey}` }
    } else {
      if (!isRecordObject(content)) return { ok: false, reason: `content-invalid:${partKey}` }
      const forbidden: readonly string[] = parsedKey.kind === 'core' ? CORE_FORBIDDEN_FIELDS : BOARD_FORBIDDEN_FIELDS
      if (forbidden.some((field) => Object.prototype.hasOwnProperty.call(content, field))) return { ok: false, reason: `content-invalid:${partKey}` }
      if (parsedKey.kind === 'core') sentCoreManagementCount = countClassroomManagementData(content)
    }
    // ★ハッシュは中身からの計算値(端末の申告を使わない)。作り方は従来の形と同じ 1 か所(buildSnapshotPartFromContent)。
    const part = buildSnapshotPartFromContent({ partKey, kind: parsedKey.kind, key: parsedKey.key, content })
    parts.push(part)
    partHashes[partKey] = part.hash
    sentRawBytes += part.rawBytes
  }
  const compositeHash = sha256Hex(buildSnapshotCompositeHashInputFromLayout(layout, partHashes))
  return { ok: true, value: { layout, parts, unchanged, partHashes, compositeHash, sentCoreManagementCount, sentRawBytes }, sentDataBytes }
}

// ---------------------------------------------------------------------------
// 受け付け・照合・記録の小さな判定(段階 C・index.ts saveClassroomSnapshotFromCallable / saveClassroomSnapshotAsParts が使う)
// ---------------------------------------------------------------------------

export type SnapshotPartsSendMode = 'legacy' | 'full' | 'delta'

/** 送り方(§9-10): 従来の形(payload 全体) = legacy／partsSave で送らない部品が無い = full／ほか = delta。 */
export function resolveSnapshotPartsSendMode(params: { isLegacyPayload: boolean; toWrite: SnapshotPartsToWrite }): SnapshotPartsSendMode {
  if (params.isLegacyPayload) return 'legacy'
  return Object.keys(params.toWrite.unchanged).length === 0 ? 'full' : 'delta'
}

/**
 * unchanged がある partsSave は baseVersion 必須(2026-12-04 決定・§9-17 段階 C)。差分は新しい端末しか送らないので、版数照合を
 * 飛ばす旧クライアント扱いで通す理由が無い。無ければ 'base-version-missing'(parts-invalid として invalid-argument)。
 */
export function resolvePartsSaveBaseVersionError(toWrite: SnapshotPartsToWrite, incomingBaseVersion: number | undefined): 'base-version-missing' | null {
  if (Object.keys(toWrite.unchanged).length === 0) return null
  return typeof incomingBaseVersion === 'number' ? null : 'base-version-missing'
}

/** 端末の診断(partsSave.diag)の記録の形。数値だけ・0〜600000 の整数。 */
export type PartsSaveClientDiag = { attempt?: number; buildMs?: number; previousSaveTotalMs?: number }
export const PARTS_SAVE_CLIENT_DIAG_MAX = 600000
const PARTS_SAVE_CLIENT_DIAG_FIELDS = ['attempt', 'buildMs', 'previousSaveTotalMs'] as const

/**
 * partsSave.diag を saveAttempts.clientDiag に記録する形へ(オーナー指示 2026-12-04)。有限の数値だけを 0〜600000 の整数に丸め、
 * ほかの項目(文字列・入れ子など)は捨てる。無い・形が違う・数値が 1 つも無いときは null(記録しないだけで保存は通す)。
 * ★diag は全体ハッシュ・照合に入れない(buildSnapshotPartsFromPartsSave は diag を見ない)。
 */
export function normalizePartsSaveClientDiag(raw: unknown): PartsSaveClientDiag | null {
  if (!isRecordObject(raw)) return null
  const diag: PartsSaveClientDiag = {}
  for (const field of PARTS_SAVE_CLIENT_DIAG_FIELDS) {
    const value = raw[field]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    diag[field] = Math.min(PARTS_SAVE_CLIENT_DIAG_MAX, Math.max(0, Math.round(value)))
  }
  return Object.keys(diag).length > 0 ? diag : null
}

/** saveAttempts.sentPartKeys に残す部品キーの最大数(週が多い全量送信でも記録を大きくしない)。 */
export const SNAPSHOT_PARTS_SENT_KEYS_RECORD_LIMIT = 20

export type PreviousSaveAttemptSummary = { status: string; mismatchKeys?: string[] }

/**
 * 同じ saveId の前の試行(未検証で残っている記録)の要約。started の記録は上書きするので、食い違い(base-mismatch)のあとの送り直しで
 * 成功したことが記録から読めるように残す。記録が無い・検証済みなら null。
 */
export function summarizePreviousSaveAttempt(existing: Record<string, unknown> | null): PreviousSaveAttemptSummary | null {
  if (!existing || existing.verified === true) return null
  const summary: PreviousSaveAttemptSummary = { status: typeof existing.status === 'string' && existing.status ? existing.status : 'unknown' }
  if (Array.isArray(existing.mismatchKeys)) summary.mismatchKeys = existing.mismatchKeys.filter((key): key is string => typeof key === 'string')
  return summary
}

/**
 * 分割形式の書き手が saveAttempts に残す項目(§9-10・オーナー指示 2026-12-04)。従来の形の保存でも同じ項目(sendMode = legacy)。
 * 完了・失敗の記録では件数・サイズ・serverMs などを足す(index.ts)。
 */
export function buildPartsSaveAttemptRecord(params: {
  toWrite: SnapshotPartsToWrite
  sendMode: SnapshotPartsSendMode
  /** 実際に受けた量(従来の形 = 教室データ全体の JSON バイト・partsSave = sent の data の総量)。 */
  requestBytes: number
  clientDiag: PartsSaveClientDiag | null
  previousAttempt: PreviousSaveAttemptSummary | null
}): Record<string, unknown> {
  return {
    storageFormat: SNAPSHOT_PARTS_STORAGE_FORMAT,
    hashScheme: SNAPSHOT_PARTS_HASH_SCHEME,
    compositeHash: params.toWrite.compositeHash,
    sendMode: params.sendMode,
    sentPartCount: params.toWrite.parts.length,
    sentPartKeys: params.toWrite.parts.slice(0, SNAPSHOT_PARTS_SENT_KEYS_RECORD_LIMIT).map((part) => part.partKey),
    requestBytes: params.requestBytes,
    ...(params.clientDiag ? { clientDiag: params.clientDiag } : {}),
    ...(params.previousAttempt ? { previousAttempt: params.previousAttempt } : {}),
  }
}

/** 分割形式の書き手の記録(全体ハッシュで照合する記録)か。hashScheme で見分ける(§9-17 段階 C)。 */
export function isPartsKeyedSaveAttempt(existing: Record<string, unknown> | null | undefined): boolean {
  return Boolean(existing) && existing?.hashScheme === SNAPSHOT_PARTS_HASH_SCHEME
}

/**
 * 同じ saveId の照合(§9-4-4 4・INV-03)。acceptedHashes は「同じ内容」とみなす鍵(分割形式で書く保存は全体ハッシュ。従来の形は
 * この版より前の分割形式の記録に入っていた教室データ全体のハッシュも足す=デプロイをまたいだ再送を already-exists にしない)。
 *  - none … 記録なし／mismatch … 鍵が違う(already-exists)／verified-replay … 検証済み(結果を返す)／retry … 未検証の記録がある再送(書き直す)。
 */
export function resolveSaveAttemptReplay(params: { existing: Record<string, unknown> | null; acceptedHashes: readonly string[] }): 'none' | 'mismatch' | 'verified-replay' | 'retry' {
  if (!params.existing) return 'none'
  const key = params.existing.payloadHash
  if (typeof key !== 'string' || !key || !params.acceptedHashes.includes(key)) return 'mismatch'
  return params.existing.verified === true ? 'verified-replay' : 'retry'
}

/**
 * 検証済みリプレイの応答に載せる全体ハッシュと部品ハッシュ(目次から・§9-4-4 9)。目次がこの saveId のもの(QR の取り込みで core だけ
 * 変わっていてもよい=今のサーバーの状態)のときだけ返す。別の保存が進んでいる・目次でない・壊れているなら null(端末は台帳を消して次は全量)。
 */
export function resolveReplayManifestHashes(manifestDoc: unknown, saveId: string): { compositeHash: string; partHashes: Record<string, string> } | null {
  if (!isSnapshotPartsManifest(manifestDoc)) return null
  const validation = validateSnapshotPartsManifest(manifestDoc)
  if (!validation.ok || validation.manifest.saveId !== saveId) return null
  return { compositeHash: validation.manifest.compositeHash, partHashes: buildSnapshotPartHashMapFromManifest(validation.manifest) }
}

// ---------------------------------------------------------------------------
// 保存の判定(トランザクションの中で呼ぶ・純関数)
// ---------------------------------------------------------------------------

export type SnapshotPartWrite = {
  partKey: string
  docId: string
  doc: SnapshotPartDoc
  /** Firestore の計算方法での文書サイズ(見積もり)。 */
  documentBytes: number
}

export type SnapshotPartsCommitPlan =
  | { outcome: 'already-committed'; manifest: SnapshotPartsManifest }
  | { outcome: 'stale'; previousVersion: number; incomingBaseVersion: number }
  /** unchanged の申告が目次と食い違う(目次に無い・ハッシュが違う・目次が旧形式/無い/壊れている)。keys は送り直してほしい部品キー(並びの順)。 */
  | { outcome: 'base-mismatch'; keys: string[] }
  | { outcome: 'empty-management-data'; previousManagementCount: number }
  | { outcome: 'too-large'; detail: string; maxDocumentBytes: number; maxDocumentPartKey: string; writeCount: number; totalBytes: number }
  | {
    outcome: 'commit'
    nextVersion: number
    manifest: SnapshotPartsManifest
    partWrites: SnapshotPartWrite[]
    writtenPartKeys: string[]
    reusedPartKeys: string[]
    /** トランザクションの書き込み件数(部品 + 目次)。saveAttempts.writeCountInTx。 */
    writeCount: number
    totalBytes: number
    maxDocumentBytes: number
    maxDocumentPartKey: string
    manifestBytes: number
    corePartBytes: number
    boardPartBytes: number
    /** 目次に入れた管理データ件数(core を送っていなければ目次から引き継いだ値)。 */
    managementCount: number
    /** 目次に入れた教室データの非圧縮バイト(参考値)。 */
    dataByteLength: number
  }

export type SnapshotPartsCommitInput = {
  /** トランザクションで読んだ目次文書の data()(旧形式の文書・存在しないときは null)。 */
  currentDoc: unknown
  classroomId: string
  /** 目次文書のデータベース内パス(workspaces/{ws}/classroomSnapshots/{id})。サイズ見積もりに使う。 */
  snapshotPath: string
  saveId: string
  savedAt: string
  updatedBy: string
  incomingBaseVersion: number | undefined
  /** 書く材料(従来の形は toSnapshotPartsToWrite・partsSave は buildSnapshotPartsFromPartsSave)。 */
  toWrite: SnapshotPartsToWrite
  /**
   * 教室データ全体の JSON の総バイト(非圧縮・参考値)。従来の形は呼び出し側が全体から数えた値を渡す(段階 B と同じ値を目次に入れる)。
   * 省略時は「目次の rawBytes(送っていない部品)＋送られた部品の rawBytes」の合計。
   */
  dataByteLength?: number
  createdAt: string
  schemaVersion?: number
}

function readManifestPartInfos(manifest: SnapshotPartsManifest): Map<string, SnapshotPartInfo> {
  const map = new Map<string, SnapshotPartInfo>()
  const weekInfoByKey = new Map(manifest.weeks.map((week) => [week.key, week]))
  for (const ref of listSnapshotPartReferences(manifest)) {
    const info = ref.kind === 'core' ? manifest.parts.core : ref.kind === 'board' ? manifest.parts.board : weekInfoByKey.get(ref.key)
    if (info) map.set(ref.partKey, { docId: info.docId, hash: info.hash, rawBytes: info.rawBytes, storedBytes: info.storedBytes })
  }
  return map
}

/**
 * 目次と送られた部品から、書くもの・再利用するものと新しい目次を決める(§9-4-4 6-1〜6-8)。
 * 順序: 確定済みの再送(目次の saveId が同じ) → A1 版数照合(isReplay は使わない=「記録はあるが未検証」では飛ばさない・§9-4-6) →
 * unchanged の申告の照合(段階 C・違えば base-mismatch で何も書かない) →
 * 空データ上書き拒否(目次の managementCount) → 再利用/新規の振り分け → 上限判定 → 新しい目次。
 */
export function planSnapshotPartsCommit(input: SnapshotPartsCommitInput): SnapshotPartsCommitPlan {
  const currentDoc = input.currentDoc && typeof input.currentDoc === 'object' ? input.currentDoc as Record<string, unknown> : null
  const currentManifest = isSnapshotPartsManifest(currentDoc) ? currentDoc : null

  // 6-2: 既に確定済みの再送(同じ saveId の目次がある)。何も書かない。
  if (currentManifest && currentManifest.saveId === input.saveId) {
    return { outcome: 'already-committed', manifest: currentManifest }
  }

  // 6-3: A1 版数照合をトランザクションの中で。
  const previousVersion = typeof currentDoc?.version === 'number' ? currentDoc.version as number : undefined
  const decision = resolveOptimisticVersionDecision({ incomingBaseVersion: input.incomingBaseVersion, previousVersion, isReplay: false })
  if (!decision.ok) {
    return { outcome: 'stale', previousVersion: decision.previousVersion, incomingBaseVersion: decision.incomingBaseVersion }
  }
  const nextVersion = decision.nextVersion

  const toWrite = input.toWrite
  const layoutKeys = listSnapshotPartKeysForLayout(toWrite.layout)
  const validManifest = currentManifest && validateSnapshotPartsManifest(currentManifest).ok ? currentManifest : null

  // 6-4(段階 C): unchanged の申告ハッシュを目次と照合。違うキーがあれば何も書かずに base-mismatch(端末がそのキーを足して送り直す)。
  // 目次が旧形式・文書なし・壊れているときは、unchanged の部品を参照できない(部品の無い教室を作らない・INV-14)ので全キーを返す。
  const unchangedKeys = layoutKeys.filter((key) => Object.prototype.hasOwnProperty.call(toWrite.unchanged, key))
  if (unchangedKeys.length > 0) {
    if (!validManifest) return { outcome: 'base-mismatch', keys: unchangedKeys }
    const manifestInfos = readManifestPartInfos(validManifest)
    const mismatched = unchangedKeys.filter((key) => manifestInfos.get(key)?.hash !== toWrite.unchanged[key])
    // core を送らない保存は目次の件数を引き継ぐ。目次に件数が無ければ推測で埋めず core を送り直させる(空データ上書き拒否を効かせる)。
    if (Object.prototype.hasOwnProperty.call(toWrite.unchanged, SNAPSHOT_PART_KEY_CORE) && typeof validManifest.managementCount !== 'number' && !mismatched.includes(SNAPSHOT_PART_KEY_CORE)) {
      mismatched.unshift(SNAPSHOT_PART_KEY_CORE)
    }
    if (mismatched.length > 0) return { outcome: 'base-mismatch', keys: layoutKeys.filter((key) => mismatched.includes(key)) }
  }

  // 6-6: 空データ上書き拒否(分割形式の目次は managementCount で・旧形式は呼び出し側が事前に 1 回解凍して数えている)。
  // core を送った保存だけが件数を変えうる(送っていなければ目次の件数を引き継ぐ・§9-4-6)。
  const managementCount = toWrite.sentCoreManagementCount
    ?? (validManifest && typeof validManifest.managementCount === 'number' ? validManifest.managementCount : null)
  // ここへ null で来るのは「core を送らず目次に件数も無い」だけで、上の照合で base-mismatch にしている(念のため推測で埋めない)。
  if (managementCount === null) return { outcome: 'base-mismatch', keys: [SNAPSHOT_PART_KEY_CORE] }
  if (currentManifest && typeof currentManifest.managementCount === 'number' && toWrite.sentCoreManagementCount !== null && toWrite.sentCoreManagementCount <= 0 && currentManifest.managementCount > 0) {
    return { outcome: 'empty-management-data', previousManagementCount: currentManifest.managementCount }
  }

  // 6-5: 目次と同じハッシュの部品は既存の文書を再利用。旧形式(または目次が壊れている)なら全部品を書く。
  const previousInfos = validManifest ? readManifestPartInfos(validManifest) : new Map<string, SnapshotPartInfo>()
  const sentByKey = new Map(toWrite.parts.map((part) => [part.partKey, part]))
  const partWrites: SnapshotPartWrite[] = []
  const writtenPartKeys: string[] = []
  const reusedPartKeys: string[] = []
  const infoByPartKey = new Map<string, SnapshotPartInfo>()
  let totalBytes = 0
  let maxDocumentBytes = 0
  let maxDocumentPartKey = ''
  let corePartBytes = 0
  let boardPartBytes = 0
  for (const partKey of layoutKeys) {
    if (Object.prototype.hasOwnProperty.call(toWrite.unchanged, partKey)) {
      // 送られていない部品は目次の文書をそのまま参照する(照合済み)。
      const previous = previousInfos.get(partKey)
      if (!previous) throw new Error(`送られていない部品が目次にありません: ${partKey}`)
      infoByPartKey.set(partKey, previous)
      reusedPartKeys.push(partKey)
      continue
    }
    const part = sentByKey.get(partKey)
    if (!part) throw new Error(`部品がありません: ${partKey}`)
    const previous = previousInfos.get(part.partKey)
    if (previous && previous.hash === part.hash) {
      infoByPartKey.set(part.partKey, previous)
      reusedPartKeys.push(part.partKey)
      continue
    }
    const docId = buildSnapshotPartDocId({ kind: part.kind, key: part.key, version: nextVersion, writerId: buildSaveWriterId(input.saveId) })
    const doc: SnapshotPartDoc = {
      classroomId: input.classroomId,
      kind: part.kind,
      key: part.key,
      hash: part.hash,
      encoding: SNAPSHOT_PART_ENCODING,
      compressedData: part.compressedData,
      rawByteLength: part.rawBytes,
      createdAt: input.createdAt,
      createdBy: input.saveId,
      createdForVersion: nextVersion,
    }
    const documentBytes = estimateFirestoreDocumentBytes(`${input.snapshotPath}/${SNAPSHOT_PARTS_SUBCOLLECTION}/${docId}`, doc as unknown as Record<string, unknown>)
    partWrites.push({ partKey: part.partKey, docId, doc, documentBytes })
    writtenPartKeys.push(part.partKey)
    infoByPartKey.set(part.partKey, { docId, hash: part.hash, rawBytes: part.rawBytes, storedBytes: part.storedBytes })
    totalBytes += documentBytes
    if (documentBytes > maxDocumentBytes) {
      maxDocumentBytes = documentBytes
      maxDocumentPartKey = part.partKey
    }
    if (part.partKey === SNAPSHOT_PART_KEY_CORE) corePartBytes = documentBytes
    if (part.partKey === SNAPSHOT_PART_KEY_BOARD) boardPartBytes = documentBytes
  }

  const layout = toWrite.layout
  const core = infoByPartKey.get(SNAPSHOT_PART_KEY_CORE)
  if (!core) throw new Error('core 部品がありません')
  const board = layout.hasBoardState ? infoByPartKey.get(SNAPSHOT_PART_KEY_BOARD) : undefined
  const dataByteLength = input.dataByteLength ?? layoutKeys.reduce((total, partKey) => {
    const rawBytes = infoByPartKey.get(partKey)?.rawBytes
    return total + (typeof rawBytes === 'number' && Number.isFinite(rawBytes) ? rawBytes : 0)
  }, 0)
  const manifest: SnapshotPartsManifest = {
    schemaVersion: input.schemaVersion ?? 1,
    storageFormat: SNAPSHOT_PARTS_STORAGE_FORMAT,
    storageFormatVersion: SNAPSHOT_PARTS_STORAGE_FORMAT_VERSION,
    version: nextVersion,
    savedAt: input.savedAt,
    updatedAt: input.savedAt,
    updatedBy: input.updatedBy,
    saveId: input.saveId,
    compositeHash: toWrite.compositeHash,
    managementCount,
    dataByteLength,
    hasBoardState: layout.hasBoardState,
    ui: layout.ui as SnapshotUiState,
    parts: board ? { core, board } : { core },
    weeks: layout.weekKeys.map((weekKey) => {
      const info = infoByPartKey.get(buildSnapshotWeekPartKey(weekKey))
      if (!info) throw new Error(`週の部品がありません: ${weekKey}`)
      return { key: weekKey, ...info }
    }),
    lastWriter: 'save',
  }
  const manifestBytes = estimateFirestoreDocumentBytes(input.snapshotPath, manifest as unknown as Record<string, unknown>)
  totalBytes += manifestBytes
  if (manifestBytes > maxDocumentBytes) {
    maxDocumentBytes = manifestBytes
    maxDocumentPartKey = 'manifest'
  }
  const writeCount = partWrites.length + 1

  // 6-7: 上限判定(§9-4-5)。超えたら分けて書かずに拒否。
  if (maxDocumentBytes > FIRESTORE_DOCUMENT_MAX_BYTES) {
    return {
      outcome: 'too-large',
      detail: `文書 ${maxDocumentPartKey} の見積もり ${maxDocumentBytes} バイトが 1 文書の上限 ${FIRESTORE_DOCUMENT_MAX_BYTES} を超えた`,
      maxDocumentBytes, maxDocumentPartKey, writeCount, totalBytes,
    }
  }
  if (writeCount > SNAPSHOT_PARTS_TX_MAX_WRITES || totalBytes > SNAPSHOT_PARTS_TX_MAX_BYTES) {
    return {
      outcome: 'too-large',
      detail: `1 回の書き込み(トランザクション)が上限を超えた: 件数 ${writeCount}/${SNAPSHOT_PARTS_TX_MAX_WRITES}・合計 ${totalBytes}/${SNAPSHOT_PARTS_TX_MAX_BYTES} バイト`,
      maxDocumentBytes, maxDocumentPartKey, writeCount, totalBytes,
    }
  }

  return {
    outcome: 'commit',
    nextVersion,
    manifest,
    partWrites,
    writtenPartKeys,
    reusedPartKeys,
    writeCount,
    totalBytes,
    maxDocumentBytes,
    maxDocumentPartKey,
    manifestBytes,
    corePartBytes,
    boardPartBytes,
    managementCount,
    dataByteLength,
  }
}

// ---------------------------------------------------------------------------
// 読み戻し検証(§9-4-4 7・AC-15)
// ---------------------------------------------------------------------------

export type SnapshotPartsReadbackInput = {
  /** 読み直した目次文書の data()(無ければ null)。 */
  manifestDoc: unknown
  expected: { saveId: string; version: number; compositeHash: string }
  /** この保存で書いた部品(目次が指す docId と期待ハッシュ)。書いていない部品は不変なので読み直さない。 */
  writtenParts: ReadonlyArray<{ partKey: string; docId: string; hash: string }>
  /** writtenParts と同じ並びで読み直した部品文書の data()(無ければ null)。 */
  partDocs: ReadonlyArray<unknown | null>
}

export function verifySnapshotPartsReadback(input: SnapshotPartsReadbackInput): { ok: true; manifest: SnapshotPartsManifest; crossedByQrMerge: boolean } | { ok: false; detail: string } {
  const validation = validateSnapshotPartsManifest(input.manifestDoc)
  if (!validation.ok) return { ok: false, detail: `目次が読めない: ${validation.errors.join(' / ')}` }
  const manifest = validation.manifest
  if (manifest.saveId !== input.expected.saveId) return { ok: false, detail: `目次の saveId が違う(${String(manifest.saveId)} ≠ ${input.expected.saveId})` }
  if (manifest.version !== input.expected.version) return { ok: false, detail: `目次の version が違う(${String(manifest.version)} ≠ ${input.expected.version})` }
  // QR 提出のマージ(§9-6・K-9)は saveId・version を据え置いたまま core だけ差し替え、compositeHash を変える。保存の読み戻しの直前に
  // 割り込むと compositeHash が合わないが、保存は確定している(regression-reviewer 中-2)。この場合は core 以外の書いた部品が今も参照されて
  // いることで成功と扱う(core は QR が新しい版にしたので読み直さない)。
  const crossedByQrMerge = manifest.lastWriter === 'qr-submission' && manifest.compositeHash !== input.expected.compositeHash
  if (!crossedByQrMerge && manifest.compositeHash !== input.expected.compositeHash) return { ok: false, detail: '目次の compositeHash が違う' }
  if (sha256Hex(buildSnapshotCompositeHashInputFromManifest(manifest)) !== manifest.compositeHash) return { ok: false, detail: '目次の部品一覧から作った全体ハッシュが compositeHash と合わない' }
  const referenced = new Map(listSnapshotPartReferences(manifest).map((ref) => [ref.partKey, ref]))
  const failures: string[] = []
  input.writtenParts.forEach((written, index) => {
    if (crossedByQrMerge && written.partKey === SNAPSHOT_PART_KEY_CORE) return
    const ref = referenced.get(written.partKey)
    if (!ref || ref.docId !== written.docId || ref.hash !== written.hash) {
      failures.push(`${written.partKey}: 目次が別の文書を指している`)
      return
    }
    const partDoc = input.partDocs[index]
    if (!partDoc) {
      failures.push(`${written.partKey}: 部品文書が無い(${written.docId})`)
      return
    }
    try {
      const content = decodeSnapshotPartDoc(partDoc)
      const hash = hashSnapshotPartInput(buildSnapshotPartHashInput(content))
      if (hash !== written.hash) failures.push(`${written.partKey}: ハッシュ不一致`)
    } catch (error) {
      failures.push(`${written.partKey}: 解凍できない(${error instanceof Error ? error.message : String(error)})`)
    }
  })
  if (failures.length > 0) return { ok: false, detail: failures.join(' / ') }
  return { ok: true, manifest, crossedByQrMerge }
}

/**
 * 読み戻し失敗のあと目次を直前の内容へ戻してよいか(純関数・AC-15・regression-reviewer 中-2)。
 * 戻すのは「今の目次がこの保存が書いたものそのまま」(saveId と compositeHash が一致)のときだけ。QR マージが割り込んで compositeHash が
 * 変わっていれば戻さない(戻すと確定済みの保存と QR の反映を両方消す)。別の保存が進んでいれば saveId が違うので戻さない。
 */
export function shouldRollbackManifestAfterReadbackFailure(params: { latestDoc: unknown; saveId: string; compositeHash: string }): boolean {
  if (!isSnapshotPartsManifest(params.latestDoc)) return false
  return params.latestDoc.saveId === params.saveId && params.latestDoc.compositeHash === params.compositeHash
}

// ---------------------------------------------------------------------------
// 掃除の参照集合(§9-9・pruneSnapshotParts が使う)
// ---------------------------------------------------------------------------

/** 掃除が目次から読む項目(select)。validateSnapshotPartsManifest が要求する項目をすべて含む(テストで固定)。 */
export const SNAPSHOT_MANIFEST_SELECT_FIELDS = ['storageFormat', 'storageFormatVersion', 'hasBoardState', 'ui', 'parts', 'weeks', 'compositeHash', 'version', 'saveId', 'lastWriter'] as const

/**
 * 目次が参照している部品の文書 ID の集合。旧形式の文書(目次でない)は空集合(参照なし＝旧形式が正)、壊れた目次(検査に落ちる)は null(触らない)。
 */
export function resolveReferencedSnapshotPartDocIds(manifestDoc: unknown): ReadonlySet<string> | null {
  if (!isSnapshotPartsManifest(manifestDoc)) return new Set<string>()
  const validation = validateSnapshotPartsManifest(manifestDoc)
  if (!validation.ok) return null
  return new Set(listSnapshotPartReferences(validation.manifest).map((ref) => ref.docId))
}

// ---------------------------------------------------------------------------
// QR 提出のマージ(§9-6・K-9)
// ---------------------------------------------------------------------------

export type LectureSubmissionMergeInput = {
  sessionId: string
  personType: 'student' | 'teacher' | string
  personId: string
  token: string
  now: string
  unavailableSlots: unknown
  subjectSlots: unknown
  subjectDurations: unknown
  groupClassParticipation: unknown
  optionChecks: unknown
  regularOnly: boolean
}

/**
 * 教室データ(または core 部品)の specialSessions へ提出を反映した**新しいオブジェクト**を返す。対象の講習が無ければ null
 * (何も書かない)。反映の中身は従来の lectureSubmissionApi と同一(旧形式・分割形式で共通に使う)。
 */
export function mergeLectureSubmissionIntoPayload(payload: Record<string, unknown>, input: LectureSubmissionMergeInput): Record<string, unknown> | null {
  if (!Array.isArray(payload.specialSessions)) return null
  const sessions = [...(payload.specialSessions as Array<Record<string, unknown>>)]
  const sessionIndex = sessions.findIndex((session) => session && typeof session === 'object' && session.id === input.sessionId)
  if (sessionIndex < 0) return null

  const session = { ...sessions[sessionIndex] }
  const inputKey = input.personType === 'teacher' ? 'teacherInputs' : 'studentInputs'
  const inputs = { ...((session[inputKey] ?? {}) as Record<string, Record<string, unknown>>) }
  const existingInput = inputs[input.personId] ?? {}
  inputs[input.personId] = {
    ...existingInput,
    unavailableSlots: input.unavailableSlots,
    // 新規提出でスナップショット側の「出席可能に変更」(reopenedSlots)もリセット(doc 側と対称)。
    reopenedSlots: [],
    ...(input.personType === 'student'
      ? {
        subjectSlots: input.subjectSlots,
        subjectDurations: input.subjectDurations,
        groupClassParticipation: input.groupClassParticipation,
        optionChecks: input.optionChecks,
        regularOnly: input.regularOnly,
        regularBreakSlots: existingInput.regularBreakSlots ?? [],
      }
      : {}),
    countSubmitted: true,
    submissionToken: input.token,
    // 講習集計結果の提出日時/方法。QR からの提出なので method='qr'、時刻は提出時刻(now)。
    submittedAt: input.now,
    submissionMethod: 'qr',
    updatedAt: input.now,
  }
  session[inputKey] = inputs
  sessions[sessionIndex] = session
  return { ...payload, specialSessions: sessions }
}

/**
 * QR マージの書き手 ID(部品文書 ID の末尾 12 文字に入る)。`q` + ミリ秒の 36 進(8 文字・2059 年まで) + 乱数 3 文字 = 12 文字で、
 * 同じ秒の提出 2 件でも別の ID になる(regression-reviewer 中-1)。
 */
export function buildQrMergeWriterId(nowMs: number, random: string): string {
  const stamp = Math.max(0, Math.floor(nowMs)).toString(36).padStart(8, '0').slice(-8)
  return `q${stamp}${random.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).padEnd(3, '0')}`
}

/**
 * マージ後の core から新しい core 部品と目次を作る(純関数)。core の中身(ハッシュ)が変わらなければ null(何も書かない)。
 * ★版数・savedAt・saveId は据え置き(K-9)。lastWriter='qr-submission'・updatedAt=now・compositeHash/managementCount/dataByteLength は更新。
 */
export function buildQrMergedCorePart(params: {
  manifest: SnapshotPartsManifest
  classroomId: string
  mergedCore: Record<string, unknown>
  managementCount: number
  now: string
  writerId: string
}): { docId: string; doc: SnapshotPartDoc; manifest: SnapshotPartsManifest } | null {
  const core = sanitizeSnapshotValue(params.mergedCore) as Record<string, unknown>
  const hash = sha256Hex(buildSnapshotPartHashInput(core))
  if (hash === params.manifest.parts.core.hash) return null
  const json = JSON.stringify(core)
  const compressedData = compressSnapshotPartJson(json)
  const version = typeof params.manifest.version === 'number' ? params.manifest.version : 0
  const docId = buildSnapshotPartDocId({ kind: 'core', key: '-', version, writerId: params.writerId })
  const rawBytes = Buffer.byteLength(json, 'utf8')
  const doc: SnapshotPartDoc = {
    classroomId: params.classroomId,
    kind: 'core',
    key: '-',
    hash,
    encoding: SNAPSHOT_PART_ENCODING,
    compressedData,
    rawByteLength: rawBytes,
    createdAt: params.now,
    createdBy: params.writerId,
    createdForVersion: version,
  }
  const previousCore = params.manifest.parts.core
  const nextManifest: SnapshotPartsManifest = {
    ...params.manifest,
    updatedAt: params.now,
    parts: { ...params.manifest.parts, core: { docId, hash, rawBytes, storedBytes: compressedData.length } },
    managementCount: params.managementCount,
    dataByteLength: Math.max(0, (params.manifest.dataByteLength ?? 0) - (previousCore.rawBytes ?? 0) + rawBytes),
    lastWriter: 'qr-submission',
    compositeHash: '',
  }
  nextManifest.compositeHash = sha256Hex(buildSnapshotCompositeHashInputFromManifest(nextManifest))
  return { docId, doc, manifest: nextManifest }
}

// ---------------------------------------------------------------------------
// 容量の通知(§9-3-7・§9-10)
// ---------------------------------------------------------------------------

export type SnapshotPartsCapacityNotices = {
  /** 書いた文書のうち最大のものが 85% 以上(既存の capacity-warning を全文書に適用)。 */
  capacityWarning: boolean
  /** 第 2 段着手の合図(split-capacity-notice): core/board が 512KiB 以上、または書き込み件数/バイトが上限の 50% 以上。 */
  splitCapacityNotice: boolean
  detail: string
}

export function resolveSnapshotPartsCapacityNotices(plan: Extract<SnapshotPartsCommitPlan, { outcome: 'commit' }>): SnapshotPartsCapacityNotices {
  const capacityWarning = plan.maxDocumentBytes / FIRESTORE_DOCUMENT_MAX_BYTES >= SNAPSHOT_CAPACITY_WARNING_RATIO
  const reasons: string[] = []
  if (plan.corePartBytes >= SNAPSHOT_PART_SPLIT_NOTICE_BYTES) reasons.push(`core 部品 ${plan.corePartBytes} バイト(512KiB 以上)`)
  if (plan.boardPartBytes >= SNAPSHOT_PART_SPLIT_NOTICE_BYTES) reasons.push(`board 部品 ${plan.boardPartBytes} バイト(512KiB 以上)`)
  if (plan.writeCount >= SNAPSHOT_PARTS_TX_NOTICE_WRITES) reasons.push(`書き込み件数 ${plan.writeCount}(上限 ${SNAPSHOT_PARTS_TX_MAX_WRITES} の 50% 以上)`)
  if (plan.totalBytes >= SNAPSHOT_PARTS_TX_NOTICE_BYTES) reasons.push(`書き込み合計 ${plan.totalBytes} バイト(上限 ${SNAPSHOT_PARTS_TX_MAX_BYTES} の 50% 以上)`)
  return {
    capacityWarning,
    splitCapacityNotice: reasons.length > 0,
    detail: [
      `最大文書=${plan.maxDocumentPartKey} ${plan.maxDocumentBytes} バイト(上限 ${FIRESTORE_DOCUMENT_MAX_BYTES})`,
      `書き込み ${plan.writeCount} 件・合計 ${plan.totalBytes} バイト`,
      ...reasons,
    ].join('・'),
  }
}
