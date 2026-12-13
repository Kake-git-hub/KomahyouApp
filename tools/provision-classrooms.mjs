// 既存の会社(workspace)へ、デモ室長つきの教室を足す道具(2026-12-13・オーナー指示「デモ用アカウントも作って教室を追加して。
// あとで室長名・メール・UID を差し替えられるように」)。runbook: docs/runbooks/company-onboarding.md §7-2。
//
//   node tools/provision-classrooms.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> \
//     --classroom-name <教室名> [--classroom-name <教室名> …] [--confirm <会社キー>] [--dry-run]
//
// 教室 1 つごとに作るもの:
//   (a) Firebase Auth のデモ用アカウント(Identity Toolkit REST `POST v1/projects/<project>/accounts`。firebase-admin の
//       auth.createUser と同じ入口)。メール = demo-<会社キー>-<16進 8 桁>@example.com・表示名 = デモ室長(<教室名>)・
//       パスワード = 暗号乱数(どこにも出さない・戻り値にも入れない = 誰も知らない)。
//   (b) Firestore に 1 回の commit で 3 文書(どれも currentDocument.exists=false の作成のみ)。形は
//       src/integrations/firebase/adminFunctions.ts の provisionFirebaseWorkspaceClassroomWithExistingUid と同じ
//       (棟の文書 workspaces/<会社キー> には書かない):
//         workspaces/<会社キー>/members/<uid>               … 室長会員(role: manager)
//         workspaces/<会社キー>/classrooms/<新ID>            … 教室
//         workspaces/<会社キー>/classroomSnapshots/<新ID>    … 空の教室データ(tools/empty-classroom-payload.json)
//   (c) (b) が失敗したら (a) で今作った Auth ユーザーだけを消す(accounts:delete)。
//
// 差し替え: 室長の名前・メールや UID はアプリの開発者画面(教室カード)で差し替える(updateWorkspaceClassroom /
//           reassignWorkspaceClassroomManager)。この道具は差し替えをしない。
//
// ⚠️ 安全ガード(テストで固定・tools/provision-classrooms.test.mjs):
//   - --workspace は必須・命名規則・main は拒否。--project は必須。本番は --confirm <会社キー> が一致しないと中止。
//   - 書き込み前に workspaces/<会社キー> を GET し、無ければ中止(会社を作る道具ではない)。
//   - 書き込み前に教室一覧を GET し、同じ名前の教室が既にあればその教室は作らず飛ばす(流し直しても二重にならない)。
//   - 読むのは workspaces/<会社キー> と workspaces/<会社キー>/classrooms だけ。書くのは Auth の作成/削除と
//     documents:commit(対象は workspaces/<会社キー>/(members|classrooms|classroomSnapshots)/<id> の作成だけ)。
//     Auth の削除は今回作った UID だけ。http() がそれ以外を例外で拒否する。
//   - 出力は教室名・教室 ID・作った/飛ばした・件数だけ。UID・メール・パスワード・トークンは出さない
//     (公開リポジトリの Actions ログに残るため)。
//
// 前提: 環境変数 FIRESTORE_ACCESS_TOKEN があればそれを使う。無ければ gcloud CLI の認証(`gcloud auth print-access-token`)。
//       サービスアカウントのトークンで呼ぶ想定(Firebase Authentication の管理者権限と Firestore の書き込み権限が要る)。
import { execSync } from 'node:child_process'
import { randomBytes as nodeRandomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isInvokedDirectly } from './invoked-directly.mjs'
import {
  ALLOWED_PROJECTS,
  PROD_PROJECT_ID,
  RESERVED_WORKSPACE_KEYS,
  UID_PATTERN,
  WORKSPACE_KEY_PATTERN,
  firestoreBase,
  redactMemberIds,
} from './provision-workspace.mjs'

export const USAGE = '使い方: node tools/provision-classrooms.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> --classroom-name <教室名> [--classroom-name <教室名> …] [--confirm <会社キー>] [--dry-run]'

export const MAX_CLASSROOMS = 10
export const MAX_CLASSROOM_NAME_LENGTH = 100
const AUTO_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const AUTO_ID_LENGTH = 20
const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export function parseArgs(argv) {
  const options = { project: '', workspaceKey: '', classroomNames: [], confirm: '', dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') { options.dryRun = true; continue }
    if (arg === '--project') { options.project = (argv[++index] ?? '').trim(); continue }
    if (arg === '--workspace') { options.workspaceKey = (argv[++index] ?? '').trim(); continue }
    if (arg === '--confirm') { options.confirm = (argv[++index] ?? '').trim(); continue }
    if (arg === '--classroom-name') { options.classroomNames.push((argv[++index] ?? '').trim()); continue }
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
    errors.push(`本番(${PROD_PROJECT_ID})へ作るには --confirm <会社キー>(= --workspace と同じ文字列)が必要です。`)
  }
  return errors
}

/** Firestore の自動 ID と同じ形(英数字 20 文字)。偏りが出ないよう 248 以上の値は捨てる。 */
export function generateFirestoreAutoId(randomBytes = nodeRandomBytes) {
  let id = ''
  while (id.length < AUTO_ID_LENGTH) {
    for (const byte of Buffer.from(randomBytes(40))) {
      if (byte >= 248) continue
      id += AUTO_ID_ALPHABET[byte % AUTO_ID_ALPHABET.length]
      if (id.length === AUTO_ID_LENGTH) break
    }
  }
  return id
}

export function demoEmailPattern(workspaceKey) {
  return new RegExp(`^demo-${workspaceKey}-[0-9a-f]{8}@example\\.com$`)
}

/** デモ用アカウントの中身。パスワードは 24 バイトの暗号乱数(base64url で 32 文字)。 */
export function buildDemoAccount({ workspaceKey, classroomName }, randomBytes = nodeRandomBytes) {
  return {
    email: `demo-${workspaceKey}-${Buffer.from(randomBytes(4)).toString('hex')}@example.com`,
    displayName: `デモ室長(${classroomName})`,
    password: Buffer.from(randomBytes(24)).toString('base64url'),
  }
}

/** JST の今日(YYYY-MM-DD)。 */
export function todayJst(nowIso) {
  return new Date(Date.parse(nowIso) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** JS の値 → Firestore REST の Value(整数は integerValue = Web SDK と同じ)。 */
export function toFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  }
  if (typeof value === 'string') return { stringValue: value }
  if (Array.isArray(value)) {
    return value.length === 0 ? { arrayValue: {} } : { arrayValue: { values: value.map((entry) => toFirestoreValue(entry)) } }
  }
  if (typeof value === 'object') return { mapValue: { fields: toFirestoreFields(value) } }
  throw new Error(`Firestore に入れられない値です: ${typeof value}`)
}

export function toFirestoreFields(object) {
  const fields = {}
  for (const [key, entry] of Object.entries(object)) {
    if (entry === undefined) continue
    fields[key] = toFirestoreValue(entry)
  }
  return fields
}

/** 空の教室データ(src/utils/emptyClassroomPayload.ts の写し・一致は src 側のテストが門番)。 */
export function loadEmptyClassroomPayload() {
  return JSON.parse(readFileSync(new URL('./empty-classroom-payload.json', import.meta.url), 'utf8'))
}

function documentName(project, path) {
  return `projects/${project}/databases/(default)/documents/${path}`
}

/** 1 教室ぶんの commit の writes(3 文書・作成のみ)。純関数。 */
export function buildClassroomWrites({ project, workspaceKey, classroomId, classroomName, uid, email, displayName, nowIso, payload }) {
  const workspacePath = `workspaces/${workspaceKey}`
  const create = (path, fields) => ({ update: { name: documentName(project, path), fields }, currentDocument: { exists: false } })
  return [
    create(`${workspacePath}/members/${uid}`, {
      displayName: { stringValue: displayName },
      email: { stringValue: email },
      role: { stringValue: 'manager' },
      assignedClassroomId: { stringValue: classroomId },
      updatedAt: { stringValue: nowIso },
    }),
    create(`${workspacePath}/classrooms/${classroomId}`, {
      name: { stringValue: classroomName },
      contractStatus: { stringValue: 'active' },
      contractStartDate: { stringValue: todayJst(nowIso) },
      contractEndDate: { stringValue: '' },
      managerUserId: { stringValue: uid },
      isTemporarilySuspended: { booleanValue: false },
      temporarySuspensionReason: { stringValue: '' },
      updatedAt: { stringValue: nowIso },
    }),
    create(`${workspacePath}/classroomSnapshots/${classroomId}`, {
      schemaVersion: { integerValue: '1' },
      savedAt: { stringValue: nowIso },
      data: toFirestoreValue(payload),
      updatedBy: { stringValue: '' },
      updatedAt: { stringValue: nowIso },
    }),
  ]
}

function identityToolkitBase(projectId) {
  return `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`
}

/** エラー文から UID(members/<uid>・localId)とメールを伏せる。 */
export function redactSecrets(text) {
  return redactMemberIds(String(text))
    .replace(/[^\s"'<>@,;:()]+@[^\s"'<>@,;:()]+/g, '<メール伏せ字>')
    .replace(/("localId"\s*:\s*")[^"]*"/g, '$1<伏せ字>"')
}

/**
 * 通信のガード。GET は棟の文書と教室一覧だけ。POST は Auth の作成(この会社のデモ用メールだけ)・
 * Auth の削除(今回作った UID だけ)・documents:commit(この会社の members/classrooms/classroomSnapshots の作成だけ)。
 * ほかのメソッド・URL は例外。
 */
export function assertRequestAllowed({ method, url, body, projectId, workspaceKey, createdUids }) {
  const base = firestoreBase(projectId)
  const workspaceUrl = `${base}/workspaces/${workspaceKey}`
  const path = String(url).split('?')[0]
  const shown = redactSecrets(path)
  if (method === 'GET') {
    if (path === workspaceUrl || path === `${workspaceUrl}/classrooms`) return
    throw new Error(`読み取りを拒否(棟の文書と教室一覧以外): ${shown}`)
  }
  if (method !== 'POST') throw new Error(`許可されていないメソッド: ${method} ${shown}`)
  if (url === `${identityToolkitBase(projectId)}/accounts`) {
    if (!demoEmailPattern(workspaceKey).test(String(body?.email ?? ''))) throw new Error('Auth の作成を拒否(この会社のデモ用メールではない)。')
    if (body?.localId !== undefined) throw new Error('Auth の作成を拒否(UID の指定は使わない)。')
    return
  }
  if (url === `${identityToolkitBase(projectId)}/accounts:delete`) {
    const uid = String(body?.localId ?? '')
    if (!uid || !createdUids?.has(uid)) throw new Error('Auth の削除を拒否(今回作ったユーザーではない)。')
    return
  }
  if (url === `${base}:commit`) {
    const writes = body?.writes
    if (!Array.isArray(writes) || writes.length === 0) throw new Error('commit を拒否(writes が空)。')
    const prefix = `${documentName(projectId, `workspaces/${workspaceKey}`)}/`
    for (const write of writes) {
      const keys = Object.keys(write ?? {}).sort().join(',')
      if (keys !== 'currentDocument,update') throw new Error(`commit を拒否(作成以外の書き込み: ${keys})。`)
      if (write.currentDocument?.exists !== false || Object.keys(write.currentDocument).length !== 1) {
        throw new Error('commit を拒否(作成のみの前提 currentDocument.exists=false が無い)。')
      }
      const name = String(write.update?.name ?? '')
      const rest = name.startsWith(prefix) ? name.slice(prefix.length).split('/') : []
      if (rest.length !== 2 || !['members', 'classrooms', 'classroomSnapshots'].includes(rest[0]) || !DOC_ID_PATTERN.test(rest[1]) || rest[1] === '..' || rest[1] === '.') {
        throw new Error(`commit を拒否(この会社の members / classrooms / classroomSnapshots 以外): ${redactSecrets(name)}`)
      }
    }
    return
  }
  throw new Error(`書き込みを拒否(許可されていない URL): ${shown}`)
}

function getAccessToken() {
  const fromEnv = (process.env.FIRESTORE_ACCESS_TOKEN ?? '').trim()
  if (fromEnv) return fromEnv
  return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim()
}

async function http(method, url, body, guard, token, fetchImpl) {
  assertRequestAllowed({ method, url, body, ...guard })
  const res = await fetchImpl(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (method === 'GET' && res.status === 404) return null
  if (!res.ok) {
    const text = await res.text()
    // 公開ログに UID・メールを出さない。URL はクエリを落とし、本文は伏せ字にする。
    throw new Error(`${method} ${redactSecrets(String(url).split('?')[0])} -> ${res.status}: ${redactSecrets(text.slice(0, 300))}`)
  }
  return res.json()
}

/** 既存の教室一覧(名前 → 教室 ID)。pageSize=300・nextPageToken があれば続きも。 */
async function listExistingClassrooms(workspaceUrl, guard, token, fetchImpl) {
  const byName = new Map()
  let pageToken = ''
  for (let page = 0; page < 100; page += 1) {
    const url = `${workspaceUrl}/classrooms?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    const json = await http('GET', url, undefined, guard, token, fetchImpl)
    for (const doc of json?.documents ?? []) {
      const name = String(doc?.fields?.name?.stringValue ?? '').trim()
      const id = String(doc?.name ?? '').split('/').pop()
      if (name && !byName.has(name)) byName.set(name, id)
    }
    pageToken = json?.nextPageToken ?? ''
    if (!pageToken) return byName
  }
  throw new Error('教室一覧のページが多すぎます。中止しました(何も書いていません)。')
}

/** 検査済みの options で教室を足す(main から呼ぶ・テストは偽の fetchImpl と乱数で通す)。戻り値に UID・メール・パスワードは入れない。 */
export async function provisionClassrooms(options, { fetchImpl = fetch, token, log = console.log, nowIso = new Date().toISOString(), randomBytes = nodeRandomBytes } = {}) {
  const names = options.classroomNames.map((name) => String(name).trim())
  const guard = { projectId: options.project, workspaceKey: options.workspaceKey, createdUids: new Set() }
  const workspaceUrl = `${firestoreBase(options.project)}/workspaces/${options.workspaceKey}`
  const accessToken = token ?? getAccessToken()

  log(`project   : ${options.project}${options.project === PROD_PROJECT_ID ? '  ★本番' : ''}`)
  log(`workspace : ${options.workspaceKey}`)

  const workspace = await http('GET', workspaceUrl, undefined, guard, accessToken, fetchImpl)
  if (!workspace) throw new Error(`workspaces/${options.workspaceKey} は存在しません。会社を先に作ってください(この道具は会社を作りません)。何も書いていません。`)
  const existing = await listExistingClassrooms(workspaceUrl, guard, accessToken, fetchImpl)

  const created = []
  const skipped = []
  const toCreate = []
  for (const name of names) {
    if (existing.has(name)) skipped.push({ name, classroomId: existing.get(name) })
    else toCreate.push(name)
  }
  for (const entry of skipped) log(`飛ばした: ${entry.name}(同じ名前の教室が既にある・教室 ID ${entry.classroomId})`)

  if (options.dryRun) {
    for (const name of toCreate) log(`作る予定: ${name}(デモ室長つき)`)
    log(`\n--dry-run: 何も書き込みません(作る予定 ${toCreate.length} 件・飛ばす ${skipped.length} 件)。`)
    return { created, skipped }
  }

  const payload = loadEmptyClassroomPayload()
  for (const name of toCreate) {
    const account = buildDemoAccount({ workspaceKey: options.workspaceKey, classroomName: name }, randomBytes)
    const signUp = await http('POST', `${identityToolkitBase(options.project)}/accounts`, account, guard, accessToken, fetchImpl)
    const uid = String(signUp?.localId ?? '')
    if (!UID_PATTERN.test(uid)) throw new Error(`Auth のユーザーを作れませんでした(応答に UID が無い・${name})。作った教室: ${created.length} 件。`)
    guard.createdUids.add(uid)
    const classroomId = generateFirestoreAutoId(randomBytes)
    const writes = buildClassroomWrites({
      project: options.project, workspaceKey: options.workspaceKey, classroomId, classroomName: name, uid,
      email: account.email, displayName: account.displayName, nowIso, payload,
    })
    try {
      await http('POST', `${firestoreBase(options.project)}:commit`, { writes }, guard, accessToken, fetchImpl)
    } catch (error) {
      let cleanup = '今作ったデモ用アカウントは消しました。'
      try {
        await http('POST', `${identityToolkitBase(options.project)}/accounts:delete`, { localId: uid }, guard, accessToken, fetchImpl)
      } catch {
        cleanup = '今作ったデモ用アカウントを消せませんでした(Firebase コンソールの Authentication で demo-<会社キー>-… を消してください)。'
      }
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`教室「${name}」の文書を作れませんでした。${cleanup} 作った教室: ${created.length} 件。\n${redactSecrets(reason)}`)
    }
    created.push({ name, classroomId })
    log(`作った: ${name}(教室 ID ${classroomId}・デモ室長つき)`)
  }

  log(`\n作った ${created.length} 件・飛ばした ${skipped.length} 件。室長の差し替えは開発者画面の教室カードから(runbook docs/runbooks/company-onboarding.md §7-2)。`)
  return { created, skipped }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const errors = validateArgs(options)
  if (errors.length > 0) {
    console.error(`${errors.join('\n')}\n${USAGE}`)
    process.exitCode = 1
    return
  }
  await provisionClassrooms(options)
}

if (isInvokedDirectly(import.meta.url)) {
  main().catch((error) => {
    console.error(redactSecrets(error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  })
}
