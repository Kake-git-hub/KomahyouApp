// 保存の記録(classroomSnapshots/{id}/saveAttempts/{saveId})から、1 保存 1 行の表と判定を作る純関数
// (週単位の分割保存 段階 C の確認・オーナー指示 2026-12-04「確認が面倒にならないよう、必要なデータを吐き出せるデバッグ様式に」)。
// 道具本体は tools/save-attempts-report.mjs(Firestore を読むだけ)。
//
// ★記録の項目(functions/src/index.ts の buildSaveAttemptPayload / snapshotPartsWriter.ts の buildPartsSaveAttemptRecord):
//   sendMode('legacy'|'full'|'delta')・sentPartCount・sentPartKeys(最大 20 個)・requestBytes・serverMs・status・verified・
//   snapshotVersion・mismatchKeys(base-mismatch のとき)・previousAttempt { status, mismatchKeys }(同じ saveId の前の試行)・
//   clientDiag { attempt, buildMs, previousSaveTotalMs }(端末の診断・サーバーが 0〜600000 に丸めたもの)。
//   記録は saveId ごとに 1 文書。base-mismatch のあと同じ saveId で成功すると、成功の記録に previousAttempt が残る。
// ★保存の通信の合計(端末): previousSaveTotalMs は「その教室の前回の保存(成功)で、端末の保存の関数 1 回分(送り直しを含む)にかかった時間」
//   (App 側の準備は入らない)。ある保存の分は次の保存の記録に入っている(src/integrations/firebase/snapshotPartsSaveRequest.ts・adminFunctions.ts)。
//   最後の保存の分は「次の保存待ち」。
// ★判定の対象(最終レビュー 2026-12-04): 300KB(AC-6「1 週だけ編集」)と 5 秒(AC-7「普段の保存(1〜2 週の編集)」)は、成功した差分の保存のうち
//   送った週の部品(week: で始まるキー)が 2 個以下のものだけで判定する。テンプレの保存など先の週がまとめて送られる保存は行に出すが「判定の対象外(参考)」。
//   sentPartKeys は最大 20 個しか記録されないので、sentPartCount が 20 を超える(キーが切られている)保存も対象外。
// ★出す項目は白リスト(toSaveAttemptRecord)だけ。updatedBy(UID)・userAgent・errorMessage・各ハッシュなどは出さない。
//   記録に生徒名などの中身は無いが、項目が増えても出力に混ざらないように絞る。

/** AC-6: 差分の保存のリクエストの大きさの上限(300KB = 300 × 1024 バイト)。 */
export const AC6_MAX_REQUEST_BYTES = 300 * 1024
/** AC-7(暫定): 普段の差分の保存の、保存の通信の合計(端末)の中央値の上限。 */
export const CLIENT_TOTAL_MEDIAN_MAX_MS = 5000
/** 判定の対象にする差分の保存の、送った週の部品の上限(AC-7「1〜2 週の編集」)。 */
export const JUDGED_MAX_WEEK_PARTS = 2
/** saveAttempts.sentPartKeys に記録されるキーの上限(functions の SNAPSHOT_PARTS_SENT_KEYS_RECORD_LIMIT と同じ)。 */
export const SENT_PART_KEYS_RECORD_LIMIT = 20

const SEND_MODES = ['legacy', 'full', 'delta']

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function stringOrNull(value) {
  return typeof value === 'string' && value ? value : null
}

function stringList(value) {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : []
}

// ---------------------------------------------------------------------------
// Firestore REST
// ---------------------------------------------------------------------------

/** saveAttempts を savedAt(ISO 文字列)の範囲で新しい順に引く(単一項目の範囲＋同じ項目の並べ替え=自動の索引で足りる)。 */
export function buildSaveAttemptsRunQueryBody({ sinceIso, limit }) {
  return {
    structuredQuery: {
      from: [{ collectionId: 'saveAttempts' }],
      where: { fieldFilter: { field: { fieldPath: 'savedAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: sinceIso } } },
      orderBy: [{ field: { fieldPath: 'savedAt' }, direction: 'DESCENDING' }],
      limit,
    },
  }
}

function decodeFirestoreValue(value) {
  if (!isPlainObject(value)) return null
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return Number(value.doubleValue)
  if ('booleanValue' in value) return Boolean(value.booleanValue)
  if ('nullValue' in value) return null
  if ('timestampValue' in value) return value.timestampValue
  if ('arrayValue' in value) return (value.arrayValue?.values ?? []).map(decodeFirestoreValue)
  if ('mapValue' in value) return decodeFirestoreFields(value.mapValue?.fields ?? {})
  return null
}

function decodeFirestoreFields(fields) {
  const result = {}
  for (const [key, value] of Object.entries(fields ?? {})) result[key] = decodeFirestoreValue(value)
  return result
}

/** runQuery の返り値(行の配列)を普通の値の配列へ。文書の無い行(readTime だけ)は捨てる。 */
export function decodeRunQueryRows(rows) {
  if (!Array.isArray(rows)) return []
  return rows.filter((row) => isPlainObject(row?.document)).map((row) => decodeFirestoreFields(row.document.fields ?? {}))
}

// ---------------------------------------------------------------------------
// 1 記録 → 白リストの形
// ---------------------------------------------------------------------------

function pickClientDiag(raw) {
  if (!isPlainObject(raw)) return null
  const diag = {}
  for (const field of ['attempt', 'buildMs', 'previousSaveTotalMs']) {
    const value = finiteNumberOrNull(raw[field])
    if (value !== null) diag[field] = value
  }
  return Object.keys(diag).length > 0 ? diag : null
}

function pickPreviousAttempt(raw) {
  if (!isPlainObject(raw)) return null
  return { status: stringOrNull(raw.status) ?? 'unknown', mismatchKeys: stringList(raw.mismatchKeys) }
}

/** 記録 1 件から出してよい項目だけを取り出す(白リスト)。 */
export function toSaveAttemptRecord(raw) {
  const source = isPlainObject(raw) ? raw : {}
  return {
    saveId: stringOrNull(source.saveId),
    savedAt: stringOrNull(source.savedAt),
    createdAt: stringOrNull(source.createdAt),
    status: stringOrNull(source.status) ?? 'unknown',
    verified: source.verified === true,
    snapshotVersion: finiteNumberOrNull(source.snapshotVersion),
    sendMode: SEND_MODES.includes(source.sendMode) ? source.sendMode : null,
    sentPartCount: finiteNumberOrNull(source.sentPartCount),
    sentPartKeys: stringList(source.sentPartKeys),
    requestBytes: finiteNumberOrNull(source.requestBytes),
    serverMs: finiteNumberOrNull(source.serverMs),
    mismatchKeys: stringList(source.mismatchKeys),
    previousAttempt: pickPreviousAttempt(source.previousAttempt),
    clientDiag: pickClientDiag(source.clientDiag),
    appVersion: stringOrNull(source.appVersion),
  }
}

// ---------------------------------------------------------------------------
// 行と判定
// ---------------------------------------------------------------------------

/** ISO 日時 → 'YYYY-MM-DD HH:mm:ss'(JST)。読めなければ '—'。 */
export function formatJstDateTime(iso) {
  const ms = typeof iso === 'string' ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(ms)) return '—'
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)
}

function compareRecords(left, right) {
  const a = `${left.savedAt ?? ''}|${left.createdAt ?? ''}`
  const b = `${right.savedAt ?? ''}|${right.createdAt ?? ''}`
  return a < b ? -1 : a > b ? 1 : 0
}

function median(values) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

function resolveResult(record) {
  if (record.status === 'verified' && record.verified) {
    return record.previousAttempt?.status === 'base-mismatch' ? 'ok-after-mismatch' : 'ok'
  }
  return record.status
}

/**
 * 記録の並び(順不同・生の記録でも白リスト済みでもよい)から、古い順の行と判定を作る。
 * 判定(全部よければ終了コード 0・だめなら 1・記録が足りなければ 2・1 が優先):
 *   delta-request-size … 判定の対象(成功した差分の保存で週の部品 2 個以下・キーが切られていない)の requestBytes が 300KB 以下か(AC-6)
 *   client-total-median … 判定の対象の保存の通信の合計(端末・分かるものだけ)の中央値が 5 秒以内か(AC-7 暫定)
 *   mismatch-resend … base-mismatch のまま終わった保存が無いか(同じ saveId で成功していれば「送り直しで成功」と数える)
 *   no-remaining-failure … 成功していない保存(started のまま・stale・base-mismatch など)が残っていないか
 */
export function buildSaveAttemptsReport(rawRecords) {
  const records = (Array.isArray(rawRecords) ? rawRecords : []).map(toSaveAttemptRecord).sort(compareRecords)
  const rows = records.map((record, index) => {
    const ok = record.status === 'verified' && record.verified
    const next = records[index + 1]
    let clientTotalMs = null
    let clientTotalState
    if (!ok) clientTotalState = 'not-applicable'
    else if (!next) clientTotalState = 'pending'
    else if (typeof next.clientDiag?.previousSaveTotalMs === 'number') {
      clientTotalMs = next.clientDiag.previousSaveTotalMs
      clientTotalState = 'known'
    } else clientTotalState = 'unknown'
    const attemptResends = typeof record.clientDiag?.attempt === 'number' ? Math.max(0, record.clientDiag.attempt - 1) : 0
    const resendCount = Math.max(attemptResends, record.previousAttempt?.status === 'base-mismatch' ? 1 : 0)
    const mismatchKeys = record.mismatchKeys.length > 0 ? record.mismatchKeys : (record.previousAttempt?.mismatchKeys ?? [])
    const weekPartCount = record.sentPartKeys.filter((key) => key.startsWith('week:')).length
    const keysComplete = record.sentPartCount !== null && record.sentPartCount <= SENT_PART_KEYS_RECORD_LIMIT && record.sentPartCount <= record.sentPartKeys.length
    const judged = ok && record.sendMode === 'delta' && keysComplete && weekPartCount <= JUDGED_MAX_WEEK_PARTS
    return {
      saveId: record.saveId,
      savedAt: record.savedAt,
      timeJst: formatJstDateTime(record.savedAt),
      snapshotVersion: record.snapshotVersion,
      appVersion: record.appVersion,
      sendMode: record.sendMode,
      sentPartCount: record.sentPartCount,
      sentPartKeys: record.sentPartKeys,
      weekPartCount,
      /** 300KB・5 秒の判定の対象(普段の差分の保存)か。 */
      judged,
      requestBytes: record.requestBytes,
      requestKb: record.requestBytes === null ? null : Math.round((record.requestBytes / 1024) * 10) / 10,
      serverMs: record.serverMs,
      buildMs: record.clientDiag?.buildMs ?? null,
      clientTotalMs,
      clientTotalState,
      resendCount,
      mismatchKeys,
      result: resolveResult(record),
    }
  })

  const isOk = (row) => row.result === 'ok' || row.result === 'ok-after-mismatch'
  const deltaRows = rows.filter((row) => row.judged)
  const referenceDeltaCount = rows.filter((row) => isOk(row) && row.sendMode === 'delta' && !row.judged).length
  const oversized = deltaRows.filter((row) => row.requestBytes !== null && row.requestBytes > AC6_MAX_REQUEST_BYTES)
  const knownTotals = deltaRows.filter((row) => row.clientTotalState === 'known').map((row) => row.clientTotalMs)
  const clientTotalMedianMs = median(knownTotals)
  const failures = rows.filter((row) => !isOk(row))
  const mismatchRemaining = rows.filter((row) => row.result === 'base-mismatch')
  const mismatchResolvedCount = rows.filter((row) => row.result === 'ok-after-mismatch').length

  const checks = [
    {
      id: 'delta-request-size',
      label: `普段の差分の保存(週の部品 2 個以下)の送った量が 300KB 以下(AC-6)`,
      state: deltaRows.length === 0 ? 'insufficient' : oversized.length > 0 ? 'ng' : 'ok',
      detail: deltaRows.length === 0
        ? '判定の対象になる差分の保存がまだ無い'
        : `対象 ${deltaRows.length} 件・最大 ${Math.max(...deltaRows.map((row) => row.requestKb ?? 0))}KB${oversized.length > 0 ? `・超えたもの ${oversized.length} 件` : ''}`,
    },
    {
      id: 'client-total-median',
      label: '普段の差分の保存の、保存の通信の合計(端末)の中央値が 5 秒以内(AC-7 暫定)',
      state: knownTotals.length === 0 ? 'insufficient' : clientTotalMedianMs > CLIENT_TOTAL_MEDIAN_MAX_MS ? 'ng' : 'ok',
      detail: knownTotals.length === 0
        ? '保存の通信の合計(端末)が分かる対象の保存がまだ無い(最後の保存の分は次の保存の記録に入る)'
        : `中央値 ${clientTotalMedianMs}ms(${knownTotals.length} 件)`,
    },
    {
      id: 'mismatch-resend',
      label: '食い違い(base-mismatch)のあと同じ saveId で成功している',
      state: mismatchRemaining.length > 0 ? 'ng' : 'ok',
      detail: `送り直しで成功 ${mismatchResolvedCount} 件・食い違いのまま ${mismatchRemaining.length} 件`,
    },
    {
      id: 'no-remaining-failure',
      label: '失敗が残っていない',
      state: failures.length > 0 ? 'ng' : 'ok',
      detail: failures.length > 0 ? failures.map((row) => `${row.timeJst} ${row.result}`).join(' / ') : '失敗 0 件',
    },
  ]
  const exitCode = checks.some((check) => check.state === 'ng') ? 1 : checks.some((check) => check.state === 'insufficient') ? 2 : 0
  return {
    rows,
    verdict: {
      exitCode,
      checks,
      recordCount: rows.length,
      deltaCount: deltaRows.length,
      referenceDeltaCount,
      fullCount: rows.filter((row) => isOk(row) && row.sendMode === 'full').length,
      legacyCount: rows.filter((row) => isOk(row) && row.sendMode === 'legacy').length,
      clientTotalMedianMs,
      mismatchResolvedCount,
    },
  }
}

// ---------------------------------------------------------------------------
// 文字の出力
// ---------------------------------------------------------------------------

const RESULT_LABELS = { ok: '成功', 'ok-after-mismatch': '送り直しで成功' }
const STATE_LABELS = { ok: 'よし', ng: 'だめ', insufficient: '記録が足りない' }
const CLIENT_TOTAL_LABELS = { pending: '次の保存待ち', unknown: '不明', 'not-applicable': '—' }

function formatPartKeys(row) {
  if (row.sentPartKeys.length === 0) return '—'
  const rest = row.sentPartCount !== null && row.sentPartCount > row.sentPartKeys.length ? ` …他 ${row.sentPartCount - row.sentPartKeys.length}` : ''
  return `${row.sentPartKeys.join(', ')}${rest}`
}

function formatMs(value) {
  return value === null ? '—' : `${value}ms`
}

export function formatSaveAttemptsReport(report, { classroomId, sinceIso }) {
  const lines = [`# 保存の記録(${classroomId} / ${formatJstDateTime(sinceIso)} JST 以降 / ${report.rows.length} 件)`, '']
  if (report.rows.length === 0) lines.push('(記録がありません)')
  for (const row of report.rows) {
    const clientTotal = row.clientTotalState === 'known' ? formatMs(row.clientTotalMs) : CLIENT_TOTAL_LABELS[row.clientTotalState]
    const result = RESULT_LABELS[row.result] ?? `失敗: ${row.result}`
    const mismatch = row.mismatchKeys.length > 0 ? `・食い違い ${row.mismatchKeys.join(', ')}` : ''
    lines.push(
      `- ${row.timeJst} 版数 ${row.snapshotVersion ?? '—'}(端末 ${row.appVersion ?? '—'}) 送り方 ${row.sendMode ?? '—'}`
      + ` 部品 ${row.sentPartCount ?? '—'} [${formatPartKeys(row)}] ${row.requestKb === null ? '—' : `${row.requestKb}KB`}`
      + ` サーバー ${formatMs(row.serverMs)} 組み立て ${formatMs(row.buildMs)} 保存の通信の合計(端末) ${clientTotal}`
      + ` 送り直し ${row.resendCount} 回 → ${result}${mismatch}`
      + (row.sendMode === 'delta' && (row.result === 'ok' || row.result === 'ok-after-mismatch') && !row.judged ? ' ※判定の対象外(参考)' : ''),
    )
  }
  const { verdict } = report
  lines.push('', `## 判定(対象の差分 ${verdict.deltaCount} 件・対象外の差分 ${verdict.referenceDeltaCount} 件・全量 ${verdict.fullCount} 件・従来の形 ${verdict.legacyCount} 件)`, '')
  for (const check of verdict.checks) lines.push(`- [${STATE_LABELS[check.state]}] ${check.label}: ${check.detail}`)
  const summary = verdict.exitCode === 0 ? 'すべてよし' : verdict.exitCode === 1 ? 'だめな項目あり' : '記録が足りない'
  lines.push('', `終了コード ${verdict.exitCode}(${summary})`)
  return lines.join('\n')
}
