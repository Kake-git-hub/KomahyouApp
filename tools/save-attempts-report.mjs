// 保存の記録(saveAttempts)を読み取り専用で表示し、週単位の分割保存 段階 C(変わった部品だけ送る)の合否を出す道具。
// オーナー指示 2026-12-04: 「確認が面倒にならないよう、必要なデータを吐き出せるデバッグ様式にする」。
// オーナーは開発用教室でいつもどおり保存するだけ。数字(送り方・送った量・かかった時間・送り直し)は保存の記録に残っていて、
// Claude がこの道具で読んで判定する。
//
// Firestore へは runQuery(読み取り)しかしない。書き込み・Cloud Functions の呼び出しはしない(本番データ保護ルール準拠)。
// 読む場所: workspaces/{ws}/classroomSnapshots/{classroomId}/saveAttempts(savedAt が --since 以降・新しい順に --limit 件)。
// 出す項目は白リスト(tools/save-attempts-report.lib.mjs の toSaveAttemptRecord)だけ。UID・端末情報・エラー文は出さない。
//
// 使い方:
//   export FIRESTORE_ACCESS_TOKEN=$(node tools/prod-readonly-token.mjs)   # クラウド環境(読み取り専用トークン)
//   node tools/save-attempts-report.mjs --workspace <key> --classroom <id> [--since <ISO 日時>] [--limit 200] [--json]
//   - --workspace・--classroom は必須(既定値は無い)。
//   - --since 省略時は 3 日前から。日付だけ(2026-12-05)も可(UTC の 0 時)。
//   - 終了コード: 0 = すべてよし / 1 = だめな項目あり / 2 = 記録が足りない(差分の保存がまだ無いなど)。
import { execFileSync, execSync } from 'node:child_process'
import { isInvokedDirectly } from './invoked-directly.mjs'
import { buildSaveAttemptsReport, buildSaveAttemptsRunQueryBody, decodeRunQueryRows, formatSaveAttemptsReport } from './save-attempts-report.lib.mjs'

const DEFAULT_PROJECT_ID = 'komahyouapp-prod'
const DEFAULT_SINCE_DAYS = 3
const DEFAULT_LIMIT = 200

export const USAGE = '使い方: node tools/save-attempts-report.mjs --workspace <key> --classroom <id> [--since <ISO 日時>] [--limit 200] [--json]'

export function parseArgs(argv) {
  const options = { workspaceKey: '', classroomId: '', since: '', limit: DEFAULT_LIMIT, project: DEFAULT_PROJECT_ID, json: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--workspace') { options.workspaceKey = argv[++index] ?? ''; continue }
    if (arg === '--classroom') { options.classroomId = argv[++index] ?? ''; continue }
    if (arg === '--since') { options.since = argv[++index] ?? ''; continue }
    if (arg === '--limit') { options.limit = Number(argv[++index] ?? DEFAULT_LIMIT); continue }
    if (arg === '--project') { options.project = argv[++index] ?? options.project; continue }
    if (arg === '--json') { options.json = true; continue }
    if (arg === '--help' || arg === '-h') { options.help = true; continue }
  }
  return options
}

export function validateArgs(options) {
  const errors = []
  if (!options.workspaceKey) errors.push('--workspace <key> は必須です。')
  if (!options.classroomId) errors.push('--classroom <id> は必須です(既定の教室はありません)。')
  if (options.since && !Number.isFinite(Date.parse(options.since))) errors.push(`--since を日時として読めません: ${options.since}`)
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1000) errors.push('--limit は 1〜1000 の整数です。')
  return errors
}

async function accessToken() {
  // 読み取り専用トークン(tools/prod-readonly-token.mjs)を環境変数で渡せる(他の tools と同じ作法)。
  if (process.env.FIRESTORE_ACCESS_TOKEN) return process.env.FIRESTORE_ACCESS_TOKEN.trim()
  if (process.env.KOMAHYOU_READONLY_SA_JSON_B64) {
    const { fetchReadonlyAccessToken } = await import('./prod-readonly-token.mjs')
    return (await fetchReadonlyAccessToken()).accessToken
  }
  if (process.platform === 'win32') return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim()
  return execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim()
}

async function firestoreRunQuery({ project, workspaceKey, classroomId, token, body }) {
  const parent = `workspaces/${encodeURIComponent(workspaceKey)}/classroomSnapshots/${encodeURIComponent(classroomId)}`
  const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${parent}:runQuery`
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Firestore runQuery failed: HTTP ${response.status} ${await response.text()}`)
  return response.json()
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(USAGE)
    return 0
  }
  const errors = validateArgs(options)
  if (errors.length > 0) {
    console.error(USAGE)
    for (const error of errors) console.error(`  - ${error}`)
    return 2
  }
  const sinceIso = options.since
    ? new Date(Date.parse(options.since)).toISOString()
    : new Date(Date.now() - DEFAULT_SINCE_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const token = await accessToken()
  const raw = await firestoreRunQuery({
    project: options.project,
    workspaceKey: options.workspaceKey,
    classroomId: options.classroomId,
    token,
    body: buildSaveAttemptsRunQueryBody({ sinceIso, limit: options.limit }),
  })
  const report = buildSaveAttemptsReport(decodeRunQueryRows(raw))
  if (options.json) console.log(JSON.stringify({ classroomId: options.classroomId, since: sinceIso, ...report }, null, 2))
  else console.log(formatSaveAttemptsReport(report, { classroomId: options.classroomId, sinceIso }))
  if (report.rows.length >= options.limit) console.error(`注意: 記録が --limit(${options.limit})件に達しました。古い記録は入っていません(--since を狭めるか --limit を増やす)。`)
  return report.verdict.exitCode
}

if (isInvokedDirectly(import.meta.url)) {
  try {
    process.exitCode = await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
