// デモ教室へデモデータ(生徒 30・講師 15・通常授業テンプレ)を入れる道具(2026-12-14 オーナー指示「2 教室に 生徒1、生徒2、講師1、講師2 という
// 名前でいいので、生徒 30 人、講師 15 人をデータ入力して。テンプレも適当に作成して今週から保存して」)。runbook: docs/runbooks/company-onboarding.md
// 「デモ教室へデモデータを入れる」。Actions: deploy-company-hosting.yml の setup=seed-demo-data。
//
//   TZ=Asia/Tokyo node tools/seed-demo-classroom.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> \
//     --classroom-name <教室名> [--classroom-name <教室名> …] [--overwrite] [--confirm <会社キー>] [--dry-run] \
//     [--env-file <.env 形式・VITE_FIREBASE_API_KEY を含む>] [--service-account-file <鍵 JSON>]
//
// ★書き込みはアプリの正規の保存経路だけ: callable saveClassroomSnapshot(室長が「保存」を押したときと同じ)。サーバーが週単位の分割保存・
//   版数照合・保存記録(saveAttempts)・操作痕跡・生徒授業台帳を作る。Firestore へは直接書かない。
//   認証は「その教室のデモ室長」として行う: サービスアカウントの鍵でカスタムトークンを署名(この道具の中・鍵はどこにも送らない)→
//   Identity Toolkit accounts:signInWithCustomToken(Web API キー)→ ID トークン → callable を HTTPS で呼ぶ。
//   教室データの中身はアプリの関数で作る(src/utils/demoClassroomSeed.ts を tools/seedDemoClassroomEntry.ts 経由で esbuild で束ねる)。
//
// ⚠️ 安全ガード(テストで固定・tools/seed-demo-classroom.test.mjs):
//   - --project は staging/prod の 2 つだけ・--workspace は必須で main は拒否・命名規則・--classroom-name は 1 つ以上・本番は --confirm <会社キー>。
//   - 対象教室は名前の完全一致で workspaces/<会社キー>/classrooms から引く(無ければ中止)。
//   - その教室の室長の会員文書が「役割=室長・担当教室=その教室・メール=demo-<会社キー>-<16 進 8 桁>@example.com」のときだけ書く
//     (室長を本番の人へ差し替えた後の教室には書かない)。さらにサインイン後、Auth 側(accounts:lookup)でもそのアカウントの UID が室長と同じで
//     メールが同じ形かを確かめる(会員文書だけデモ用のまま Auth を本番の人へ変えた教室にも書かない)。
//   - 全部の点検(教室・会員文書・人数・全教室ぶんのデモデータ作り・全教室の室長のサインインと Auth 側の確認)が通ってから書き始める。
//     1 教室でも合わなければ、どの教室にも書かずに中止。
//   - 送る版数(baseVersion)は読んだ文書の版数。版数の無い文書・文書が無いときは 0(サーバーは版数の無い文書を 0 とみなす・
//     functions/src/optimisticVersion.ts)。読んでから保存するまでに室長が保存していれば STALE で止まる。
//   - 既に生徒か講師が 3 人以上いる教室は --overwrite が無ければ中止(流し直しで二重にしない・入れたデータを黙って消さない)。1〜2 人は置き換える(ログに出す)。
//   - 読むのは対象の会社の教室一覧・対象教室の文書・その室長の会員文書・その教室のスナップショット(目次と部品)だけ。書くのは保存の callable 1 本だけ
//     (サインインは ID トークンの取得・accounts:lookup はその ID トークンのアカウントのメールの取得)。http() がそれ以外を例外で拒否する。
//   - --dry-run: 読む・確かめる・作る・室長のサインインと Auth 側の確認まで行い、保存の callable だけ呼ばない(鍵か API キーが無ければサインインの確認も
//     飛ばしてログに出す)。サインインするのでデモ室長アカウントの「最後のログイン」は更新される。
//   - 出力は教室名・教室 ID・人数・コマ数・保存結果だけ。UID・メール・トークン・鍵は出さない(公開リポジトリの Actions ログに残るため)。
//   - 保存後に読み戻し(アプリの読み手と同じ共有の読み手)、生徒 30・講師 15・テンプレの机の数などが入っていなければ失敗で終わる。
//
// 前提: FIRESTORE_ACCESS_TOKEN(無ければ gcloud auth print-access-token)= 読み取り用。GOOGLE_APPLICATION_CREDENTIALS か --service-account-file
//       = カスタムトークンの署名用の鍵。--env-file か FIREBASE_WEB_API_KEY = Web API キー(アプリのビルド設定の VITE_FIREBASE_API_KEY)。
import { execSync } from 'node:child_process'
import { createSign, randomUUID as nodeRandomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isInvokedDirectly } from './invoked-directly.mjs'
import { loadCompanySites, resolveCompanySite } from './company-sites.mjs'
import { demoEmailPattern, MAX_CLASSROOMS, MAX_CLASSROOM_NAME_LENGTH, redactSecrets } from './provision-classrooms.mjs'
import { ALLOWED_PROJECTS, PROD_PROJECT_ID, RESERVED_WORKSPACE_KEYS, UID_PATTERN, WORKSPACE_KEY_PATTERN, firestoreBase } from './provision-workspace.mjs'

export const USAGE = '使い方: TZ=Asia/Tokyo node tools/seed-demo-classroom.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> --classroom-name <教室名> [--classroom-name <教室名> …] [--overwrite] [--confirm <会社キー>] [--dry-run] [--env-file <path>] [--service-account-file <path>]'

/** これ以上の生徒か講師がいる教室は --overwrite が要る(オーナーが試しに入れた 1〜2 件は置き換えてよい)。 */
export const OVERWRITE_THRESHOLD = 3
export const DEFAULT_FUNCTIONS_REGION = 'asia-northeast1'
export const SAVE_CALLABLE_NAME = 'saveClassroomSnapshot'
export const SIGN_IN_WITH_CUSTOM_TOKEN_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken'
/** ID トークンのアカウント情報(Firebase Auth の SDK の getAccountInfo と同じ: POST { idToken } → { users: [{ localId, email, … }] })。 */
export const ACCOUNTS_LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup'
/** Cloud Functions のリージョンの形(asia-northeast1・us-central1 など)。URL の組み立てに使うので形を固定する。 */
export const REGION_PATTERN = /^[a-z]+-[a-z]+[0-9]{1,2}$/
const CUSTOM_TOKEN_AUDIENCE = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit'
const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/
const PART_DOC_ID_PATTERN = /^[A-Za-z0-9_~.:-]{1,1500}$/
const REPO_ROOT = path.join(import.meta.dirname, '..')
const ENTRY_PATH = path.join(import.meta.dirname, 'seedDemoClassroomEntry.ts')

export function parseArgs(argv) {
  const options = { project: '', workspaceKey: '', classroomNames: [], confirm: '', dryRun: false, overwrite: false, envFile: '', serviceAccountFile: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') { options.dryRun = true; continue }
    if (arg === '--overwrite') { options.overwrite = true; continue }
    if (arg === '--project') { options.project = (argv[++index] ?? '').trim(); continue }
    if (arg === '--workspace') { options.workspaceKey = (argv[++index] ?? '').trim(); continue }
    if (arg === '--confirm') { options.confirm = (argv[++index] ?? '').trim(); continue }
    if (arg === '--classroom-name') { options.classroomNames.push((argv[++index] ?? '').trim()); continue }
    if (arg === '--env-file') { options.envFile = (argv[++index] ?? '').trim(); continue }
    if (arg === '--service-account-file') { options.serviceAccountFile = (argv[++index] ?? '').trim(); continue }
  }
  return options
}

export function validateArgs(options) {
  const errors = []
  if (!ALLOWED_PROJECTS.includes(options.project)) errors.push(`--project は ${ALLOWED_PROJECTS.join(' か ')} です(既定なし)。`)
  if (!options.workspaceKey) errors.push('--workspace <会社キー> は必須です。')
  else if (RESERVED_WORKSPACE_KEYS.includes(options.workspaceKey)) errors.push(`--workspace "${options.workspaceKey}" は既存運営会社(main)です。この道具では使えません。`)
  else if (!WORKSPACE_KEY_PATTERN.test(options.workspaceKey)) errors.push(`--workspace "${options.workspaceKey}" が命名規則(英小文字と数字・3〜16 文字)に合いません。`)
  const names = (options.classroomNames ?? []).map((name) => String(name).trim())
  if (names.length === 0) errors.push('--classroom-name <教室名> を 1 つ以上指定してください。')
  if (names.length > MAX_CLASSROOMS) errors.push(`--classroom-name は ${MAX_CLASSROOMS} 件までです(${names.length} 件)。`)
  if (names.some((name) => name === '')) errors.push('--classroom-name に空の教室名があります。')
  if (names.some((name) => name.length > MAX_CLASSROOM_NAME_LENGTH)) errors.push(`--classroom-name は ${MAX_CLASSROOM_NAME_LENGTH} 文字までです。`)
  const duplicates = names.filter((name, index) => name !== '' && names.indexOf(name) !== index)
  if (duplicates.length > 0) errors.push(`--classroom-name に重複があります: ${[...new Set(duplicates)].join(', ')}`)
  if (options.project === PROD_PROJECT_ID && !options.dryRun && options.confirm !== options.workspaceKey) {
    errors.push(`本番(${PROD_PROJECT_ID})へ書くには --confirm <会社キー>(= --workspace と同じ文字列)が必要です。`)
  }
  return errors
}

export function callableUrl(projectId, region = DEFAULT_FUNCTIONS_REGION, name = SAVE_CALLABLE_NAME) {
  if (!REGION_PATTERN.test(String(region))) throw new Error('Cloud Functions のリージョンの形が違います(例: asia-northeast1)。何も書いていません。')
  return `https://${region}-${projectId}.cloudfunctions.net/${name}`
}

/** Firestore REST の Value → JS の値(整数は Number)。 */
export function fromFirestoreValue(value) {
  if (!value || typeof value !== 'object') return null
  if ('nullValue' in value) return null
  if ('booleanValue' in value) return Boolean(value.booleanValue)
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return Number(value.doubleValue)
  if ('stringValue' in value) return String(value.stringValue)
  if ('timestampValue' in value) return String(value.timestampValue)
  if ('arrayValue' in value) return (value.arrayValue?.values ?? []).map((entry) => fromFirestoreValue(entry))
  if ('mapValue' in value) return fromFirestoreFields(value.mapValue?.fields ?? {})
  return null
}

export function fromFirestoreFields(fields) {
  const result = {}
  for (const [key, entry] of Object.entries(fields ?? {})) result[key] = fromFirestoreValue(entry)
  return result
}

/** .env 形式(KEY=VALUE・# はコメント・値の前後の引用符は外す)。 */
export function readEnvFile(text) {
  const result = {}
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const index = line.indexOf('=')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    let value = line.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    result[key] = value
  }
  return result
}

/** サービスアカウントの鍵の JSON。読めないときのエラー文に中身の断片(JSON.parse の文言は入力の一部を含む)を出さない。 */
export function parseServiceAccountJson(text) {
  let value
  try {
    value = JSON.parse(String(text))
  } catch {
    throw new Error('サービスアカウントの JSON を読めません(形が違います)。何も書いていません。')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('サービスアカウントの JSON の形が違います。何も書いていません。')
  return value
}

/** 保存の saveId(アプリの createRemoteSaveId と同じ形: `${savedAt}_${classroomId}_${uuid}` の記号を - に)。 */
export function buildSaveId(savedAt, classroomId, uuid) {
  return `${savedAt}_${classroomId}_${uuid}`.replace(/[^A-Za-z0-9_-]+/g, '-')
}

/**
 * 保存の callable に送る data。アプリの saveClassroomSnapshotViaFunction(src/integrations/firebase/adminFunctions.ts)と同じ項目:
 * workspaceKey・classroomId・savedAt・saveId・payload(sanitizeForFirestore 済み)・baseVersion(読んだ版数・無ければ 0)・lessonLedger(生徒授業台帳)・
 * client(アプリの版数・UA)・operationTrace(操作痕跡・この道具で入れたことを残す)。変わった部品だけ送る形(partsSave)は使わない(全量)。
 */
export function buildSaveRequest({ workspaceKey, classroomId, savedAt, saveId, payload, baseVersion, lessonLedger, appVersion, summary }) {
  return {
    workspaceKey,
    classroomId,
    savedAt,
    saveId,
    payload,
    // 版数の無い文書(作ったばかりの教室)・文書が無いときは 0。サーバー(functions/src/optimisticVersion.ts)は版数の無い文書を 0 とみなすので
    // 照合は通り、読んでから保存するまでに室長が保存していれば(版数 1 以上)STALE で止まる。送らないと照合が効かない(レビュー I-1)。
    baseVersion: typeof baseVersion === 'number' && Number.isFinite(baseVersion) ? baseVersion : 0,
    ...(lessonLedger ? { lessonLedger } : {}),
    operationTrace: [{
      at: savedAt,
      kind: 'auto',
      summary: `デモデータを入れた(tools/seed-demo-classroom.mjs): 生徒 ${summary?.studentCount ?? '?'}・講師 ${summary?.teacherCount ?? '?'}・テンプレ ${summary?.templateDeskCount ?? '?'} 机・反映日 ${summary?.effectiveStartDate ?? '?'}`,
    }],
    client: { appVersion, userAgent: 'komahyou-seed-demo-classroom (tools/seed-demo-classroom.mjs)' },
  }
}

/** Firebase のカスタムトークン(サービスアカウントの鍵で RS256 署名・1 時間)。firebase-admin の createCustomToken と同じ形。 */
export function buildCustomToken({ serviceAccount, uid, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const header = encode({ alg: 'RS256', typ: 'JWT' })
  const claims = encode({ iss: serviceAccount.client_email, sub: serviceAccount.client_email, aud: CUSTOM_TOKEN_AUDIENCE, iat: nowSeconds, exp: nowSeconds + 3600, uid })
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  return `${header}.${claims}.${signer.sign(serviceAccount.private_key).toString('base64url')}`
}

/** 要約の食い違い(読み戻しの検査)。 */
export function compareSummaries(expected, actual) {
  const mismatches = []
  for (const key of Object.keys(expected)) {
    if (expected[key] !== actual?.[key]) mismatches.push(`${key}: 期待 ${expected[key]} / 読み戻し ${actual?.[key]}`)
  }
  return mismatches
}

/**
 * エラー文から UID・メールに加え、トークンらしい長い文字列(JWT)も伏せる。secrets(この実行で扱った室長の UID・メール・キー・トークン)は
 * 文中のどこにあっても伏せる(サーバーのエラー文が UID をそのまま含む場合に備える)。
 */
function redact(text, secrets = []) {
  let result = String(text)
  for (const secret of secrets) {
    if (secret && String(secret).length >= 6) result = result.split(String(secret)).join('<伏せ字>')
  }
  return redactSecrets(result).replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g, '<トークン伏せ字>')
}

/**
 * 通信のガード。GET は対象の会社の教室一覧・対象教室の文書・その室長の会員文書・対象教室のスナップショット(目次と部品)だけ。
 * POST はサインイン(ID トークンの取得)・accounts:lookup(ID トークンだけを送る形)・対象教室の保存の callable だけ。ほかのメソッド・URL は例外。
 * allowedClassroomIds / allowedManagerUids は教室一覧を読んだ後に足す(一覧の前は空)。
 */
export function assertRequestAllowed({ method, url, body, projectId, workspaceKey, region = DEFAULT_FUNCTIONS_REGION, allowedClassroomIds, allowedManagerUids }) {
  const workspaceUrl = `${firestoreBase(projectId)}/workspaces/${workspaceKey}`
  const urlPath = String(url).split('?')[0]
  const shown = redact(urlPath)
  if (method === 'GET') {
    if (urlPath === `${workspaceUrl}/classrooms`) return
    if (urlPath.startsWith(`${workspaceUrl}/`)) {
      const rest = urlPath.slice(workspaceUrl.length + 1).split('/')
      const [collection, id] = rest
      if (rest.length === 2 && collection === 'classrooms' && allowedClassroomIds?.has(id)) return
      if (rest.length === 2 && collection === 'members' && allowedManagerUids?.has(id) && UID_PATTERN.test(id)) return
      if (rest.length === 2 && collection === 'classroomSnapshots' && allowedClassroomIds?.has(id)) return
      if (rest.length === 4 && collection === 'classroomSnapshots' && allowedClassroomIds?.has(id) && rest[2] === 'snapshotParts') {
        const partId = decodeURIComponent(rest[3])
        if (PART_DOC_ID_PATTERN.test(partId) && !partId.includes('..')) return
      }
    }
    throw new Error(`読み取りを拒否(対象教室まわり以外): ${shown}`)
  }
  if (method !== 'POST') throw new Error(`許可されていないメソッド: ${method} ${shown}`)
  if (urlPath === SIGN_IN_WITH_CUSTOM_TOKEN_URL) return
  if (urlPath === ACCOUNTS_LOOKUP_URL) {
    // ID トークンのアカウントだけを引く(localId・email を指定して他人を引く形は送らない)。
    if (body && typeof body === 'object' && Object.keys(body).length === 1 && typeof body.idToken === 'string' && body.idToken) return
    throw new Error('アカウントの照会を拒否(ID トークン以外の指定)。')
  }
  if (urlPath === callableUrl(projectId, region)) {
    const data = body?.data ?? {}
    if (data.workspaceKey !== workspaceKey) throw new Error('保存を拒否(対象の会社ではない)。')
    if (!allowedClassroomIds?.has(data.classroomId)) throw new Error('保存を拒否(対象の教室ではない)。')
    return
  }
  throw new Error(`書き込みを拒否(許可されていない URL): ${shown}`)
}

function getAccessToken() {
  const fromEnv = (process.env.FIRESTORE_ACCESS_TOKEN ?? '').trim()
  if (fromEnv) return fromEnv
  return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim()
}

async function http(method, url, { body, headers = {} } = {}, guard, fetchImpl) {
  assertRequestAllowed({ method, url, body, ...guard })
  const res = await fetchImpl(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (method === 'GET' && res.status === 404) return null
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`${method} ${redact(String(url).split('?')[0])} -> ${res.status}: ${redact(text.slice(0, 400))}`)
  }
  return res.json()
}

/** tools/seedDemoClassroomEntry.ts を束ねて読み込む(tools/inv-audit.mjs の loadAuditor と同じ設定)。 */
export async function loadSeedEntry() {
  const { build } = await import('esbuild')
  const cacheRoot = path.join(REPO_ROOT, 'node_modules', '.cache')
  mkdirSync(cacheRoot, { recursive: true })
  const outDir = await mkdtemp(path.join(cacheRoot, 'seed-demo-'))
  const cleanup = () => rm(outDir, { recursive: true, force: true })
  try {
    const outfile = path.join(outDir, 'seed.mjs')
    await build({
      entryPoints: [ENTRY_PATH],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      logLevel: 'silent',
      loader: { '.css': 'empty' },
      packages: 'external',
      alias: { '@company': path.join(REPO_ROOT, 'src', 'company') },
      define: { 'import.meta.env': JSON.stringify({ MODE: 'production', PROD: true, DEV: false }) },
    })
    const entry = await import(pathToFileURL(outfile).href)
    return { entry, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}

function countPeople(payload) {
  return { students: Array.isArray(payload?.students) ? payload.students.length : 0, teachers: Array.isArray(payload?.teachers) ? payload.teachers.length : 0 }
}

/**
 * 検査済みの options でデモデータを入れる(main から呼ぶ・テストは偽の fetchImpl と偽の entry で通す)。
 * 1. 教室一覧 → 名前の完全一致 → 室長の会員文書(デモ用か)→ 今の教室データ(人数・版数)→ デモデータ作り(送る形・台帳まで)を、全教室ぶん先に済ませる。
 * 2. 全教室の室長としてサインインし、Auth 側(accounts:lookup)で UID とメールの形を確かめる(--dry-run でも行う)。
 *    1・2 のどこかで 1 つでも駄目なら何も書かない(レビュー I-2・I-3)。
 * 3. 教室ごとに: 保存の callable → 読み戻して要約を照合(--dry-run ではしない)。
 */
export async function seedDemoClassrooms(options, {
  fetchImpl = fetch,
  token,
  log = console.log,
  now = new Date(),
  entry,
  serviceAccount,
  apiKey,
  region = DEFAULT_FUNCTIONS_REGION,
  appVersion,
  randomUUID = nodeRandomUUID,
  referer = '',
} = {}) {
  const secrets = new Set([apiKey, token, serviceAccount?.client_email].filter(Boolean))
  try {
    return await runSeed(options, { fetchImpl, token, log, now, entry, serviceAccount, apiKey, region, appVersion, randomUUID, referer, secrets })
  } catch (error) {
    throw new Error(redact(error instanceof Error ? error.message : String(error), [...secrets]))
  }
}

async function runSeed(options, { fetchImpl, token, log, now, entry, serviceAccount, apiKey, region, appVersion, randomUUID, referer, secrets }) {
  if (!entry) throw new Error('アプリの関数(entry)がありません。')
  const saveUrl = callableUrl(options.project, region) // リージョンの形をここで確かめる(通信の前)
  const names = options.classroomNames.map((name) => String(name).trim())
  const guard = { projectId: options.project, workspaceKey: options.workspaceKey, region, allowedClassroomIds: new Set(), allowedManagerUids: new Set() }
  const workspaceUrl = `${firestoreBase(options.project)}/workspaces/${options.workspaceKey}`
  const hasAuthMaterial = Boolean(serviceAccount?.private_key && serviceAccount?.client_email && apiKey)
  if (!options.dryRun || hasAuthMaterial) {
    if (!serviceAccount?.private_key || !serviceAccount?.client_email) throw new Error('サービスアカウントの鍵がありません(GOOGLE_APPLICATION_CREDENTIALS か --service-account-file)。何も書いていません。')
    if (serviceAccount.project_id !== options.project) throw new Error(`サービスアカウントのプロジェクトが --project(${options.project})と違います。何も書いていません。`)
    if (!apiKey) throw new Error('Web API キーがありません(--env-file の VITE_FIREBASE_API_KEY か FIREBASE_WEB_API_KEY)。何も書いていません。')
  }
  if (!options.dryRun && !appVersion) throw new Error('アプリの版数がありません。何も書いていません。')
  const accessToken = token ?? getAccessToken()
  secrets.add(accessToken)
  const readHeaders = { Authorization: `Bearer ${accessToken}` }
  const get = (url) => http('GET', url, { headers: readHeaders }, guard, fetchImpl)

  log(`project   : ${options.project}${options.project === PROD_PROJECT_ID ? '  ★本番' : ''}`)
  log(`workspace : ${options.workspaceKey}`)

  // 1. 教室一覧(名前 → 教室 ID と室長)。
  const byName = new Map()
  let pageToken = ''
  for (let page = 0; page < 100; page += 1) {
    const listing = await get(`${workspaceUrl}/classrooms?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`)
    for (const document of listing?.documents ?? []) {
      const fields = fromFirestoreFields(document.fields)
      const name = String(fields.name ?? '').trim()
      const id = String(document.name ?? '').split('/').pop()
      if (name && DOC_ID_PATTERN.test(id)) byName.set(name, [...(byName.get(name) ?? []), { id, managerUserId: String(fields.managerUserId ?? '') }])
    }
    pageToken = listing?.nextPageToken ?? ''
    if (!pageToken) break
  }
  const targets = []
  for (const name of names) {
    const found = byName.get(name) ?? []
    if (found.length === 0) throw new Error(`教室「${name}」が workspaces/${options.workspaceKey}/classrooms にありません。何も書いていません。`)
    if (found.length > 1) throw new Error(`教室「${name}」が ${found.length} つあります(名前が重複)。何も書いていません。`)
    targets.push({ name, classroomId: found[0].id, managerUserId: found[0].managerUserId })
  }

  // 2. 全教室ぶん先に確かめる(デモ室長・今の人数・版数)。
  const demoEmail = demoEmailPattern(options.workspaceKey)
  for (const target of targets) {
    guard.allowedClassroomIds.add(target.classroomId)
    if (!UID_PATTERN.test(target.managerUserId)) throw new Error(`教室「${target.name}」に室長が登録されていません。何も書いていません。`)
    guard.allowedManagerUids.add(target.managerUserId)
    secrets.add(target.managerUserId)
    const member = await get(`${workspaceUrl}/members/${target.managerUserId}`)
    const memberFields = member ? fromFirestoreFields(member.fields) : null
    if (memberFields?.email) secrets.add(String(memberFields.email))
    if (!memberFields) throw new Error(`教室「${target.name}」の室長の会員文書がありません。何も書いていません。`)
    if (memberFields.role !== 'manager' || memberFields.assignedClassroomId !== target.classroomId) {
      throw new Error(`教室「${target.name}」の室長の会員文書が、この教室の室長ではありません。何も書いていません。`)
    }
    if (!demoEmail.test(String(memberFields.email ?? ''))) {
      throw new Error(`教室「${target.name}」の室長がデモ用のアカウントではありません(本番の室長へ差し替え済みの教室には書きません)。何も書いていません。`)
    }
    const snapshotUrl = `${workspaceUrl}/classroomSnapshots/${target.classroomId}`
    const readSnapshot = async () => {
      const document = await get(snapshotUrl)
      return document ? fromFirestoreFields(document.fields) : null
    }
    target.readSnapshot = readSnapshot
    target.readPayload = (doc) => entry.readClassroomSnapshotDoc(doc, {
      fetchPartDocs: (docIds) => Promise.all(docIds.map(async (docId) => {
        const part = await get(`${snapshotUrl}/snapshotParts/${encodeURIComponent(docId)}`)
        return part ? fromFirestoreFields(part.fields) : null
      })),
      refetchManifest: readSnapshot,
    })
    const snapshotDoc = await readSnapshot()
    // 版数の無い文書・文書が無いときは 0(サーバーと同じ見なし・buildSaveRequest も 0 に揃える)。
    target.baseVersion = typeof snapshotDoc?.version === 'number' && Number.isFinite(snapshotDoc.version) ? snapshotDoc.version : 0
    target.basePayload = await target.readPayload(snapshotDoc)
    const count = countPeople(target.basePayload)
    target.existing = count
    if ((count.students >= OVERWRITE_THRESHOLD || count.teachers >= OVERWRITE_THRESHOLD) && !options.overwrite) {
      throw new Error(`教室「${target.name}」には既に生徒 ${count.students} 人・講師 ${count.teachers} 人がいます。置き換えるなら --overwrite を付けてください。何も書いていません。`)
    }
  }
  for (const target of targets) {
    const { students, teachers } = target.existing
    const note = students + teachers === 0 ? '' : `・今の生徒 ${students} 人・講師 ${teachers} 人は置き換えます`
    log(`対象: ${target.name}(教室 ID ${target.classroomId}・室長はデモ用${note})`)
  }

  // 3. 全教室ぶんのデモデータを先に作る(送る形・生徒授業台帳まで)。1 つでも例外なら何も書かない(レビュー I-2)。
  for (const target of targets) {
    let built
    try {
      const { payload, summary } = entry.buildDemoClassroomPayload({ now, classroomId: target.classroomId, workspaceKey: options.workspaceKey, basePayload: target.basePayload })
      built = { summary, payload: entry.sanitizeForFirestore(payload), lessonLedger: entry.buildStudentLessonLedger({ payload, now }) }
    } catch (error) {
      throw new Error(`教室「${target.name}」のデモデータを作れませんでした。何も書いていません。\n${error instanceof Error ? error.message : String(error)}`)
    }
    target.built = built
    const { summary } = built
    log(`作る: ${target.name} 生徒 ${summary.studentCount}・講師 ${summary.teacherCount}・テンプレ ${summary.templateDeskCount} 机(生徒の授業 ${summary.templateStudentLessonCount} コマ/週)・反映日 ${summary.effectiveStartDate}・盤面の授業 ${summary.boardStudentLessonCount} コマ`)
  }

  // 4. 全教室の室長としてサインインし、Auth 側でも UID とメールの形を確かめる(レビュー I-3・書き込みの前に全教室ぶん)。
  //    会員文書だけデモ用のまま、Auth のアカウントを本番の人へ変えた教室にも書かない。ログにメール・UID・トークンは出さない。
  if (hasAuthMaterial) {
    const authHeaders = referer ? { Referer: referer } : {}
    for (const target of targets) {
      const customToken = buildCustomToken({ serviceAccount, uid: target.managerUserId, nowSeconds: Math.floor(now.getTime() / 1000) })
      const signIn = await http('POST', `${SIGN_IN_WITH_CUSTOM_TOKEN_URL}?key=${encodeURIComponent(apiKey)}`, {
        body: { token: customToken, returnSecureToken: true },
        headers: authHeaders,
      }, guard, fetchImpl)
      const idToken = String(signIn?.idToken ?? '')
      if (!idToken) throw new Error(`教室「${target.name}」の室長としてサインインできませんでした(ID トークンが無い)。何も書いていません。`)
      secrets.add(idToken)
      if (signIn?.refreshToken) secrets.add(String(signIn.refreshToken))
      const lookup = await http('POST', `${ACCOUNTS_LOOKUP_URL}?key=${encodeURIComponent(apiKey)}`, { body: { idToken }, headers: authHeaders }, guard, fetchImpl)
      const users = Array.isArray(lookup?.users) ? lookup.users : []
      const account = users.length === 1 ? users[0] : null
      const accountEmail = String(account?.email ?? '')
      const accountUid = String(account?.localId ?? '')
      if (accountEmail) secrets.add(accountEmail)
      if (accountUid) secrets.add(accountUid)
      if (!account || accountUid !== target.managerUserId) {
        throw new Error(`教室「${target.name}」の室長のアカウントを Auth 側で確かめられませんでした(UID が合わない)。何も書いていません。`)
      }
      if (!demoEmail.test(accountEmail)) {
        throw new Error(`教室「${target.name}」の室長のアカウントが Auth 側でデモ用のメールではありません(本番の室長へ差し替え済みの教室には書きません)。何も書いていません。`)
      }
      target.idToken = idToken
    }
    log(`室長の確認: ${targets.length} 教室とも Auth 側もデモ用のアカウント`)
  } else {
    log('--dry-run: サービスアカウントの鍵か Web API キーが無いので、室長のサインインと Auth 側の確認は飛ばしました。')
  }

  if (options.dryRun) {
    log(`\n--dry-run: 保存はしていません(対象 ${targets.length} 教室)。`)
    return { seeded: [], targets: targets.map((target) => ({ name: target.name, classroomId: target.classroomId })) }
  }

  // 5. 教室ごとに保存し、読み戻す。
  const seeded = []
  for (const target of targets) {
    const { payload, summary, lessonLedger } = target.built
    const savedAt = now.toISOString()
    const saveId = buildSaveId(savedAt, target.classroomId, randomUUID())
    const data = buildSaveRequest({
      workspaceKey: options.workspaceKey,
      classroomId: target.classroomId,
      savedAt,
      saveId,
      payload,
      baseVersion: target.baseVersion,
      lessonLedger,
      appVersion,
      summary,
    })
    let response
    try {
      response = await http('POST', saveUrl, { body: { data }, headers: { Authorization: `Bearer ${target.idToken}` } }, guard, fetchImpl)
    } catch (error) {
      throw new Error(`教室「${target.name}」の保存に失敗しました。保存した教室: ${seeded.length} 件。\n${redact(error instanceof Error ? error.message : String(error))}`)
    }
    if (response?.error) throw new Error(`教室「${target.name}」の保存に失敗しました。保存した教室: ${seeded.length} 件。\n${redact(JSON.stringify(response.error).slice(0, 400))}`)
    const result = response?.result ?? {}
    if (result.verified !== true) throw new Error(`教室「${target.name}」の保存の応答が確認済みではありません。保存した教室: ${seeded.length} 件。`)

    // 読み戻し(アプリの読み手と同じ共有の読み手)。
    const after = await target.readSnapshot()
    if (typeof after?.saveId === 'string' && after.saveId !== saveId) throw new Error(`教室「${target.name}」の読み戻しで、目次がこの保存ではありません(別の保存が後から入った可能性)。`)
    const readback = await target.readPayload(after)
    const mismatches = compareSummaries(summary, entry.summarizeDemoClassroomPayload(readback ?? {}))
    if (mismatches.length > 0) throw new Error(`教室「${target.name}」の読み戻しが作ったデータと合いません: ${mismatches.join(' / ')}`)
    seeded.push({ name: target.name, classroomId: target.classroomId, version: result.version ?? null })
    log(`保存した: ${target.name}(教室 ID ${target.classroomId}・版数 ${result.version ?? '?'}・書き方 ${result.writeMode ?? '?'})・読み戻し OK`)
  }

  log(`\n保存した ${seeded.length} 教室。室長として画面で確かめるときは、開発者画面からその教室を開いてください。`)
  return { seeded, targets: targets.map((target) => ({ name: target.name, classroomId: target.classroomId })) }
}

function resolveReferer(workspaceKey, projectId) {
  try {
    const site = resolveCompanySite(loadCompanySites(), workspaceKey, projectId)
    return site?.url ? `${String(site.url).replace(/\/$/, '')}/` : ''
  } catch {
    return ''
  }
}

async function main() {
  // 盤面の関数は実行環境の時計(ローカル時刻)を読む。JST の日付で作るため、Date を使う前に合わせる。
  process.env.TZ = 'Asia/Tokyo'
  const options = parseArgs(process.argv.slice(2))
  const errors = validateArgs(options)
  if (errors.length > 0) {
    console.error(`${errors.join('\n')}\n${USAGE}`)
    process.exitCode = 1
    return
  }
  const env = options.envFile ? readEnvFile(readFileSync(options.envFile, 'utf8')) : {}
  if (env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_PROJECT_ID !== options.project) {
    throw new Error(`--env-file のプロジェクトが --project(${options.project})と違います。何も書いていません。`)
  }
  const apiKey = (process.env.FIREBASE_WEB_API_KEY ?? '').trim() || env.VITE_FIREBASE_API_KEY || ''
  const region = env.VITE_FIREBASE_FUNCTIONS_REGION || DEFAULT_FUNCTIONS_REGION
  const serviceAccountFile = options.serviceAccountFile || (process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '').trim()
  const serviceAccount = serviceAccountFile ? parseServiceAccountJson(readFileSync(serviceAccountFile, 'utf8')) : null
  const appVersion = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version
  const { entry, cleanup } = await loadSeedEntry()
  try {
    await seedDemoClassrooms(options, { entry, apiKey, region, serviceAccount, appVersion, referer: resolveReferer(options.workspaceKey, options.project) })
  } finally {
    await cleanup()
  }
}

if (isInvokedDirectly(import.meta.url)) {
  main().catch((error) => {
    console.error(redact(error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  })
}
