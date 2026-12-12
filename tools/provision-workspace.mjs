// 会社(workspace)の新設ツール(P-5/P-12・2026-10-10・spec docs/spec-multi-tenant.md §6-2 / 計画 plan-2026-09-18 §3)。
//
//   node tools/provision-workspace.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> \
//     --company-name <会社名> [--brand-name <ブランド名>] [--billing-recipient <請求先名>] [--billing-email <請求先メール>] \
//     [--unit-price <標準単価(円)>] (--developers-from <既存の会社キー> | --developer-uid <オーナーの UID> --developer-email <オーナーのメール> [--developer-name <表示名>]) \
//     [--confirm <会社キー>] [--dry-run]
//
//   開発者を既存の会社から写す入口(2026-12-12・GitHub Actions から流すとき用。公開リポジトリでログも公開なので UID・メールを入力に書かない):
//   node tools/provision-workspace.mjs --project … --workspace <会社キー> --company-name <会社名> --developers-from <写し元の会社キー(例 main)> …
//     … 書き込みの前に workspaces/<写し元>/members を GET で読み(読むだけ)、role == 'developer' の会員だけを新しい会社へ写す。
//       --developer-uid / --developer-email / --developer-name とは同時に使えない。出力は人数だけで UID・メールは出さない。
//
// 作るもの(この 2 文書だけ。教室・室長は作らない = 教室は 2 社目のサイトの開発者画面から作る・runbook §4 手順 6):
//   - workspaces/<会社キー>            … 棟の文書。会社名・ブランド名・請求先・標準単価(P-11 ①の形)
//   - workspaces/<会社キー>/members/<uid> … オーナーの developer 会員(billingAllowed: true = 請求許可フラグ・P-11 ④ 第 1 段)。
//     会社側の developer は作らない(オーナー確定 2026-09-18 D-8)。
//     --developers-from のときは写し元の developer 会員を 1 人ずつ(項目は buildCopiedDeveloperMemberDocs が決める・ほかの項目は写さない)。
//
// ⚠️ 安全ガード(変更禁止・spec §6-2「指定した新キー以外へ書けないガード」):
//   - --workspace は必須・命名規則(英小文字と数字・3〜16 文字)・**main は拒否**。
//   - 既存キーの指定は拒否: 棟の文書が**既に存在すれば中止**(create-only = Firestore の currentDocument.exists=false 前提つき PATCH)。
//   - 書き込みは `workspaces/<会社キー>` とその直下の members/<uid> の 2 文書だけ(--developers-from のときは members/<uid> が写し元の開発者の人数分)。http() がそれ以外の URL への書き込みを例外で拒否する。
//   - --project は必須(既定なし)。本番(komahyouapp-prod)はさらに `--confirm <会社キー>` が一致しないと中止。
//   - 既存運営会社(main)の文書・他社の文書には GET も含めて触らない。
//     例外は 1 つだけ: --developers-from を指定したときの `workspaces/<写し元>/members`(一覧)の GET。写し元の個別文書・
//     棟の文書・ほかのパスは読まず、写し元へは書かない。写す先の members/<uid> は写し元から選んだ UID の集合に限る。
//
// 前提: 環境変数 FIRESTORE_ACCESS_TOKEN があればそれを使う。無ければ gcloud CLI がオーナーアカウントで認証済み(`gcloud auth print-access-token` が通る)。本番はオーナー立会いで実行する
//       (CLAUDE.md 本番データ保護ルールの例外手順・runbook docs/runbooks/company-onboarding.md §4)。
import { execSync } from 'node:child_process'
import { isInvokedDirectly } from './invoked-directly.mjs'

export const USAGE = '使い方: node tools/provision-workspace.mjs --project <komahyouapp-staging|komahyouapp-prod> --workspace <会社キー> --company-name <会社名> (--developer-uid <uid> --developer-email <mail> [--developer-name <名>] | --developers-from <写し元の会社キー>) [--brand-name <名>] [--billing-recipient <名>] [--billing-email <mail>] [--unit-price <円>] [--confirm <会社キー>] [--dry-run]'

export const ALLOWED_PROJECTS = ['komahyouapp-staging', 'komahyouapp-prod']
export const PROD_PROJECT_ID = 'komahyouapp-prod'
export const WORKSPACE_KEY_PATTERN = /^[a-z0-9]{3,16}$/
export const RESERVED_WORKSPACE_KEYS = ['main']
export const DEFAULT_STANDARD_UNIT_PRICE = 300

export function parseArgs(argv) {
  const options = {
    project: '', workspaceKey: '', companyName: '', brandName: '', billingRecipient: '', billingEmail: '', unitPrice: '',
    developerUid: '', developerEmail: '', developerName: '', developersFrom: '', confirm: '', dryRun: false,
  }
  const map = {
    '--project': 'project', '--workspace': 'workspaceKey', '--company-name': 'companyName', '--brand-name': 'brandName',
    '--billing-recipient': 'billingRecipient', '--billing-email': 'billingEmail', '--unit-price': 'unitPrice',
    '--developer-uid': 'developerUid', '--developer-email': 'developerEmail', '--developer-name': 'developerName', '--confirm': 'confirm',
    '--developers-from': 'developersFrom',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') { options.dryRun = true; continue }
    const field = map[arg]
    if (field) { options[field] = (argv[++index] ?? '').trim(); continue }
  }
  return options
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Firebase Auth の UID(英数字と _ -)。URL に埋め込むので `../` のような文字列を通さない(ガードは解決前の文字列で比較するため)。
export const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export function validateArgs(options) {
  const errors = []
  if (!ALLOWED_PROJECTS.includes(options.project)) errors.push(`--project は ${ALLOWED_PROJECTS.join(' か ')} です(既定なし)。`)
  if (!options.workspaceKey) errors.push('--workspace <会社キー> は必須です。')
  else if (!WORKSPACE_KEY_PATTERN.test(options.workspaceKey)) errors.push(`--workspace "${options.workspaceKey}" が命名規則(英小文字と数字・3〜16 文字)に合いません。`)
  else if (RESERVED_WORKSPACE_KEYS.includes(options.workspaceKey)) errors.push(`--workspace "${options.workspaceKey}" は既存運営会社のキーです。新設には使えません。`)
  if (!options.companyName) errors.push('--company-name <会社名> は必須です。')
  if (options.developersFrom) {
    // 写し元の会社キー: main か命名規則に合うキー。新設する会社と同じキーは拒否(自分自身から写すことはない)。
    if (options.developerUid || options.developerEmail || options.developerName) {
      errors.push('--developers-from は --developer-uid / --developer-email / --developer-name と同時に指定できません。')
    }
    if (!RESERVED_WORKSPACE_KEYS.includes(options.developersFrom) && !WORKSPACE_KEY_PATTERN.test(options.developersFrom)) {
      errors.push(`--developers-from "${options.developersFrom}" は main か命名規則(英小文字と数字・3〜16 文字)に合う会社キーです。`)
    } else if (options.developersFrom === options.workspaceKey) {
      errors.push('--developers-from に --workspace と同じ会社キーは使えません。')
    }
  } else {
    if (!options.developerUid) errors.push('--developer-uid <オーナーの Firebase Auth UID> は必須です(または --developers-from <写し元の会社キー>)。')
    else if (!UID_PATTERN.test(options.developerUid)) errors.push(`--developer-uid "${options.developerUid}" の形式が不正です(英数字と _ - のみ・128 文字まで)。`)
    if (!options.developerEmail) errors.push('--developer-email <オーナーのメール> は必須です(または --developers-from <写し元の会社キー>)。')
    else if (!EMAIL_PATTERN.test(options.developerEmail)) errors.push(`--developer-email "${options.developerEmail}" の形式が不正です。`)
  }
  if (options.billingEmail && !EMAIL_PATTERN.test(options.billingEmail)) errors.push(`--billing-email "${options.billingEmail}" の形式が不正です。`)
  if (options.unitPrice !== '' && !(/^\d+$/.test(options.unitPrice) && Number(options.unitPrice) >= 0)) errors.push(`--unit-price "${options.unitPrice}" は 0 以上の整数(円)で指定します。`)
  if (options.project === PROD_PROJECT_ID && !options.dryRun && options.confirm !== options.workspaceKey) {
    errors.push(`本番(${PROD_PROJECT_ID})へ作るには --confirm <会社キー>(= --workspace と同じ文字列)が必要です。`)
  }
  return errors
}

/** 棟の文書と developer 会員の文書(Firestore REST の fields 形式)。純関数(テストで形を固定)。 */
export function buildWorkspaceDocuments(options, nowIso = new Date().toISOString()) {
  const unitPrice = options.unitPrice === '' ? DEFAULT_STANDARD_UNIT_PRICE : Number(options.unitPrice)
  const workspaceDoc = {
    name: { stringValue: options.workspaceKey },
    schemaVersion: { integerValue: '1' },
    companyName: { stringValue: options.companyName },
    brandName: { stringValue: options.brandName || '' },
    billing: {
      mapValue: {
        fields: {
          recipientName: { stringValue: options.billingRecipient || options.companyName },
          recipientEmail: { stringValue: options.billingEmail || '' },
          standardUnitPrice: { integerValue: String(unitPrice) },
        },
      },
    },
    createdAt: { stringValue: nowIso },
    updatedAt: { timestampValue: nowIso },
    provisionedBy: { stringValue: 'tools/provision-workspace.mjs' },
  }
  if (options.developersFrom) {
    // 開発者は写し元から写す(buildCopiedDeveloperMemberDocs)。ここでは棟の文書だけ。
    return { workspacePath: `workspaces/${options.workspaceKey}`, memberPath: null, workspaceDoc, memberDoc: null }
  }
  const memberDoc = {
    displayName: { stringValue: options.developerName || options.developerEmail.toLowerCase() },
    email: { stringValue: options.developerEmail.toLowerCase() },
    role: { stringValue: 'developer' },
    assignedClassroomId: { nullValue: null },
    billingAllowed: { booleanValue: true },
    updatedAt: { stringValue: nowIso },
  }
  return {
    workspacePath: `workspaces/${options.workspaceKey}`,
    memberPath: `workspaces/${options.workspaceKey}/members/${options.developerUid}`,
    workspaceDoc,
    memberDoc,
  }
}

/** Firestore REST の文書名(…/members/<uid>)の末尾 = UID。 */
function memberUidFromName(name) {
  const text = String(name ?? '')
  return text.slice(text.lastIndexOf('/') + 1)
}

/**
 * 写し元の会員文書(Firestore REST の一覧応答の documents)から developer だけを選び、新しい会社の会員文書を作る。純関数。
 * 写す項目は displayName(無ければ空文字)・email(小文字)・role・assignedClassroomId:null・billingAllowed(写し元が true のときだけ true)・updatedAt。
 * 写し元のほかの項目は写さない。developer が 0 人、または UID が UID_PATTERN に合わない会員が 1 人でも居たら例外(UID は文言に出さない)。
 */
export function buildCopiedDeveloperMemberDocs(sourceMemberDocuments, nowIso = new Date().toISOString()) {
  const documents = Array.isArray(sourceMemberDocuments) ? sourceMemberDocuments : []
  const badCount = documents.filter((doc) => !UID_PATTERN.test(memberUidFromName(doc?.name))).length
  if (badCount > 0) throw new Error(`写し元に UID の形式が不正な会員が ${badCount} 人居ます。中止しました(何も書いていません)。`)
  const developers = documents.filter((doc) => doc?.fields?.role?.stringValue === 'developer')
  if (developers.length === 0) throw new Error('写し元の開発者(role=developer)が 0 人です。中止しました(何も書いていません)。')
  return developers.map((doc) => {
    const fields = doc.fields
    return {
      uid: memberUidFromName(doc.name),
      memberDoc: {
        displayName: { stringValue: typeof fields.displayName?.stringValue === 'string' ? fields.displayName.stringValue : '' },
        email: { stringValue: String(fields.email?.stringValue ?? '').toLowerCase() },
        role: { stringValue: 'developer' },
        assignedClassroomId: { nullValue: null },
        billingAllowed: { booleanValue: fields.billingAllowed?.booleanValue === true },
        updatedAt: { stringValue: nowIso },
      },
    }
  })
}

/** URL・エラー文の `members/<uid>` を伏せ字にする(公開ログに UID を出さない)。一覧の `members?…` はそのまま。 */
export function redactMemberIds(text) {
  return String(text).replace(/members\/[^\s"'?/\\]+/g, 'members/<伏せ字>')
}

export function firestoreBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`
}

/**
 * 書き込み先のガード。許すのは `workspaces/<会社キー>`(棟の文書)と `workspaces/<会社キー>/members/<uid>` だけ。
 * それ以外(他社・main・教室・別プロジェクト)への PATCH/POST/DELETE は例外。GET も棟の文書(と会員文書)だけ。
 * `<uid>` は従来の developerUid か、--developers-from で写し元から選んだ UID の集合(copiedDeveloperUids)に含まれるものだけ。
 * 例外 1 つ: developersFrom が渡されたときだけ `GET <base>/workspaces/<写し元>/members`(一覧・クエリ付き可)を許す。
 * 写し元の個別文書・棟の文書・ほかのパスは読めず、写し元へは書けない。エラー文の UID は伏せ字。
 */
export function assertRequestAllowed({ method, url, projectId, workspaceKey, developerUid, developersFrom, copiedDeveloperUids }) {
  const base = firestoreBase(projectId)
  const workspaceUrl = `${base}/workspaces/${workspaceKey}`
  const memberUids = new Set()
  if (developerUid !== undefined) memberUids.add(String(developerUid))
  for (const uid of copiedDeveloperUids ?? []) {
    if (UID_PATTERN.test(String(uid))) memberUids.add(String(uid))
  }
  const memberUrls = new Set([...memberUids].map((uid) => `${workspaceUrl}/members/${uid}`))
  const path = url.split('?')[0]
  const shown = redactMemberIds(url)
  const isTarget = path === workspaceUrl || memberUrls.has(path)
  if (method === 'GET') {
    if (developersFrom && developersFrom !== workspaceKey
      && (RESERVED_WORKSPACE_KEYS.includes(developersFrom) || WORKSPACE_KEY_PATTERN.test(developersFrom))
      && path === `${base}/workspaces/${developersFrom}/members`) return
    if (!isTarget) throw new Error(`読み取りを拒否(棟の文書と会員文書以外): ${shown}`)
    return
  }
  if (method !== 'PATCH') throw new Error(`許可されていないメソッド: ${method} ${shown}`)
  if (!isTarget) throw new Error(`書き込みを拒否(新設する workspace 以外): ${method} ${shown}`)
  if (!url.includes('currentDocument.exists=false')) throw new Error(`create-only の前提(currentDocument.exists=false)が無い書き込みを拒否: ${shown}`)
}

function getAccessToken() {
  const fromEnv = (process.env.FIRESTORE_ACCESS_TOKEN ?? '').trim()
  if (fromEnv) return fromEnv
  return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim()
}

async function http(method, url, body, guard, token, fetchImpl = fetch) {
  assertRequestAllowed({ method, url, ...guard })
  const res = await fetchImpl(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 404) return null
  if (!res.ok) {
    const text = await res.text()
    // 公開ログに UID を出さない(URL と応答本文の members/<uid> を伏せ字に)。
    throw new Error(`${method} ${redactMemberIds(url)} -> ${res.status}: ${redactMemberIds(text.slice(0, 300))}`)
  }
  return res.json()
}

export function describePlan(options, docs) {
  const lines = [
    `project      : ${options.project}${options.project === PROD_PROJECT_ID ? '  ★本番' : ''}`,
    `workspace    : ${options.workspaceKey}`,
    `会社名        : ${options.companyName}`,
    `ブランド名     : ${options.brandName || '(なし)'}`,
    `請求先        : ${docs.workspaceDoc.billing.mapValue.fields.recipientName.stringValue} <${docs.workspaceDoc.billing.mapValue.fields.recipientEmail.stringValue || '-'}>`,
    `標準単価      : ${docs.workspaceDoc.billing.mapValue.fields.standardUnitPrice.integerValue} 円/生徒`,
    options.developersFrom
      ? `developer    : ${options.developersFrom} の開発者を写す`
      : `developer    : ${docs.memberDoc.email.stringValue} (uid=${options.developerUid}, billingAllowed=true)`,
    `作成する文書  : ${docs.workspacePath} / ${options.developersFrom ? `${docs.workspacePath}/members/<写し元の開発者>` : docs.memberPath}`,
  ]
  return lines.join('\n')
}

/** 写し元の会員一覧を GET で読む(pageSize=300・nextPageToken があれば続きも)。 */
async function listSourceMembers(base, developersFrom, guard, token, fetchImpl) {
  const documents = []
  let pageToken = ''
  for (let page = 0; page < 100; page += 1) {
    const url = `${base}/workspaces/${developersFrom}/members?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    const json = await http('GET', url, undefined, guard, token, fetchImpl)
    documents.push(...(json?.documents ?? []))
    pageToken = json?.nextPageToken ?? ''
    if (!pageToken) return documents
  }
  throw new Error('写し元の会員一覧のページが多すぎます。中止しました(何も書いていません)。')
}

/** 検査済みの options で会社を作る(main から呼ぶ・テストは偽の fetchImpl で通す)。 */
export async function provisionWorkspace(options, { fetchImpl = fetch, token, log = console.log, nowIso = new Date().toISOString() } = {}) {
  const docs = buildWorkspaceDocuments(options, nowIso)
  log(describePlan(options, docs))
  if (options.dryRun) {
    log('\n--dry-run: 何も書き込みません。')
    return
  }

  const guard = options.developersFrom
    ? { projectId: options.project, workspaceKey: options.workspaceKey, developersFrom: options.developersFrom, copiedDeveloperUids: [] }
    : { projectId: options.project, workspaceKey: options.workspaceKey, developerUid: options.developerUid }
  const base = firestoreBase(options.project)
  const accessToken = token ?? getAccessToken()

  // --developers-from: 書き込みの前に写し元を読み、写す開発者を決める(0 人・不正 UID ならここで中止 = 何も書かない)。
  let copied = []
  if (options.developersFrom) {
    const sourceDocuments = await listSourceMembers(base, options.developersFrom, guard, accessToken, fetchImpl)
    copied = buildCopiedDeveloperMemberDocs(sourceDocuments, nowIso)
    guard.copiedDeveloperUids = copied.map((entry) => entry.uid)
  }

  const existing = await http('GET', `${base}/${docs.workspacePath}`, undefined, guard, accessToken, fetchImpl)
  if (existing) {
    throw new Error(`workspaces/${options.workspaceKey} は既に存在します(既存キーの指定は拒否)。別のキーを使うか、既存の会社ならこのツールは使いません。`)
  }

  await http('PATCH', `${base}/${docs.workspacePath}?currentDocument.exists=false`, { fields: docs.workspaceDoc }, guard, accessToken, fetchImpl)
  log(`作成: ${docs.workspacePath}`)
  if (options.developersFrom) {
    for (const entry of copied) {
      await http('PATCH', `${base}/${docs.workspacePath}/members/${entry.uid}?currentDocument.exists=false`, { fields: entry.memberDoc }, guard, accessToken, fetchImpl)
    }
    log(`作成: 開発者 ${copied.length} 人を登録(${options.developersFrom} から写した)`)
  } else {
    await http('PATCH', `${base}/${docs.memberPath}?currentDocument.exists=false`, { fields: docs.memberDoc }, guard, accessToken, fetchImpl)
    log(`作成: ${docs.memberPath}`)
  }

  const check = await http('GET', `${base}/${docs.workspacePath}`, undefined, guard, accessToken, fetchImpl)
  log(`照合: companyName=${check?.fields?.companyName?.stringValue ?? '?'} standardUnitPrice=${check?.fields?.billing?.mapValue?.fields?.standardUnitPrice?.integerValue ?? '?'}`)
  log('\n次の手順(runbook §4): リポジトリ側の登録(src/company/profiles/<会社キー>.ts → tools/company-sites.json → .firebaserc / firebase.json)→ Actions「Deploy Company Hosting」(setup=deploy-only。Hosting サイトが無ければ先に Firebase コンソールで作る。secret の登録は不要)。')
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const errors = validateArgs(options)
  if (errors.length > 0) {
    console.error(`${errors.join('\n')}\n${USAGE}`)
    process.exitCode = 1
    return
  }
  await provisionWorkspace(options)
}

if (isInvokedDirectly(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
