// デモ教室へデモデータ(生徒 30・講師 15・テンプレ)を入れる道具のガード(2026-12-14)。
// 引数検査・通信のガード(読むのは対象教室まわりだけ・書くのは保存の callable 1 本だけ)・デモ室長の確認・上書きの確認・
// 認証(カスタムトークン → ID トークン)・保存のリクエストの形・保存後の読み戻し・ログに UID/メール/トークンを出さないことを固定する。
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertRequestAllowed,
  buildCustomToken,
  buildSaveId,
  buildSaveRequest,
  callableUrl,
  compareSummaries,
  fromFirestoreFields,
  loadSeedEntry,
  parseArgs,
  parseServiceAccountJson,
  readEnvFile,
  seedDemoClassrooms,
  validateArgs,
} from './seed-demo-classroom.mjs'

const PROJECT = 'komahyouapp-staging'
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`
const WS = `${BASE}/workspaces/demo`
const SIGN_IN = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken'
const LOOKUP = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup'
const CALLABLE = `https://asia-northeast1-${PROJECT}.cloudfunctions.net/saveClassroomSnapshot`
const ROOM_A = 'roomAAAAAAAAAAAAAAAA'
const ROOM_B = 'roomBBBBBBBBBBBBBBBB'
const UID_A = 'uidManagerAAAAAAAAAAAAAAAAA'
const UID_B = 'uidManagerBBBBBBBBBBBBBBBBB'
const DEMO_MAIL_A = 'demo-demo-0a1b2c3d@example.com'
const DEMO_MAIL_B = 'demo-demo-9f8e7d6c@example.com'
const NOW = new Date('2026-12-14T03:00:00.000Z')
const ID_TOKEN = 'id-token-SECRET-xyz'
const ACCESS_TOKEN = 'access-token-SECRET-abc'
const API_KEY = 'api-key-SECRET-123'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const SERVICE_ACCOUNT = {
  type: 'service_account',
  project_id: PROJECT,
  client_email: 'seed-test@komahyouapp-staging.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
}

const good = parseArgs(['--project', PROJECT, '--workspace', 'demo', '--classroom-name', 'スクールIE 船橋芝山校', '--classroom-name', 'スクールIE 布佐校'])

afterEach(() => {
  vi.useRealTimers()
})

describe('引数', () => {
  it('正しい指定は通る・--overwrite と --dry-run を読む', () => {
    expect(validateArgs(good)).toEqual([])
    expect(good.classroomNames).toEqual(['スクールIE 船橋芝山校', 'スクールIE 布佐校'])
    const flags = parseArgs(['--project', PROJECT, '--workspace', 'demo', '--classroom-name', 'x', '--overwrite', '--dry-run'])
    expect(flags.overwrite).toBe(true)
    expect(flags.dryRun).toBe(true)
  })

  it('--project は staging/prod だけ・--workspace は必須で main と命名規則違反を拒否・教室名は 1 つ以上で重複なし', () => {
    expect(validateArgs(parseArgs(['--workspace', 'demo', '--classroom-name', 'x'])).join('\n')).toMatch(/--project/)
    expect(validateArgs(parseArgs(['--project', 'other', '--workspace', 'demo', '--classroom-name', 'x'])).join('\n')).toMatch(/--project/)
    expect(validateArgs(parseArgs(['--project', PROJECT, '--classroom-name', 'x'])).join('\n')).toMatch(/--workspace/)
    expect(validateArgs(parseArgs(['--project', PROJECT, '--workspace', 'main', '--classroom-name', 'x'])).join('\n')).toMatch(/main/)
    expect(validateArgs(parseArgs(['--project', PROJECT, '--workspace', 'Bad_Key', '--classroom-name', 'x'])).join('\n')).toMatch(/命名規則/)
    expect(validateArgs(parseArgs(['--project', PROJECT, '--workspace', 'demo'])).join('\n')).toMatch(/--classroom-name/)
    expect(validateArgs(parseArgs(['--project', PROJECT, '--workspace', 'demo', '--classroom-name', 'x', '--classroom-name', 'x'])).join('\n')).toMatch(/重複/)
  })

  it('本番は --confirm <会社キー> が一致しないと拒否(--dry-run は不要)', () => {
    const prod = ['--project', 'komahyouapp-prod', '--workspace', 'c002', '--classroom-name', 'x']
    expect(validateArgs(parseArgs(prod)).join('\n')).toMatch(/--confirm/)
    expect(validateArgs(parseArgs([...prod, '--confirm', 'c003'])).join('\n')).toMatch(/--confirm/)
    expect(validateArgs(parseArgs([...prod, '--confirm', 'c002']))).toEqual([])
    expect(validateArgs(parseArgs([...prod, '--dry-run']))).toEqual([])
  })
})

describe('通信のガード', () => {
  const guard = { projectId: PROJECT, workspaceKey: 'demo', region: 'asia-northeast1', allowedClassroomIds: new Set([ROOM_A]), allowedManagerUids: new Set([UID_A]) }

  it('読むのは対象の会社の教室一覧・対象教室の文書・その室長の会員文書・その教室のスナップショット(目次と部品)だけ', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${WS}/classrooms?pageSize=300` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${WS}/classrooms/${ROOM_A}` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${WS}/members/${UID_A}` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${WS}/classroomSnapshots/${ROOM_A}` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${WS}/classroomSnapshots/${ROOM_A}/snapshotParts/core~v3~abc%3A1` })).not.toThrow()
    for (const url of [
      `${BASE}/workspaces/main/classrooms`,
      `${BASE}/workspaces/main/classroomSnapshots/${ROOM_A}`,
      `${WS}`,
      `${WS}/members`,
      `${WS}/members/${UID_B}`,
      `${WS}/classrooms/${ROOM_B}`,
      `${WS}/classroomSnapshots/${ROOM_B}`,
      `${WS}/classroomSnapshots/${ROOM_A}/saveAttempts/x`,
      `${WS}/classroomSnapshots/${ROOM_A}/snapshotParts/../x`,
      `https://firestore.googleapis.com/v1/projects/komahyouapp-prod/databases/(default)/documents/workspaces/demo/classrooms`,
    ]) {
      expect(() => assertRequestAllowed({ ...guard, method: 'GET', url })).toThrow()
    }
  })

  it('書くのは対象教室の保存の callable 1 本だけ(サインインは ID トークンの取得・accounts:lookup はそのアカウントのメールの取得)', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${SIGN_IN}?key=${API_KEY}`, body: { token: 'x', returnSecureToken: true } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${LOOKUP}?key=${API_KEY}`, body: { idToken: 'x' } })).not.toThrow()
    // lookup は ID トークンだけを送る(localId や email を指定して他人を引く形は拒否)
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${LOOKUP}?key=${API_KEY}`, body: { localId: [UID_B] } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${LOOKUP}?key=${API_KEY}`, body: { idToken: 'x', email: ['a@example.com'] } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: 'https://identitytoolkit.googleapis.com/v1/accounts:update', body: { idToken: 'x' } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'main', classroomId: ROOM_A } } })).toThrow(/会社/)
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'demo', classroomId: ROOM_B } } })).toThrow(/教室/)
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `https://asia-northeast1-${PROJECT}.cloudfunctions.net/restoreLatestClassroomRollback`, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `https://asia-northeast1-komahyouapp-prod.cloudfunctions.net/saveClassroomSnapshot`, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${BASE}:commit`, body: { writes: [] } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'PATCH', url: `${WS}/classroomSnapshots/${ROOM_A}` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'DELETE', url: `${WS}/classroomSnapshots/${ROOM_A}` })).toThrow()
  })

  it('callable の URL はリージョンとプロジェクトから・リージョンの形が違えば例外', () => {
    expect(callableUrl(PROJECT, 'asia-northeast1')).toBe(CALLABLE)
    expect(callableUrl(PROJECT, 'us-central1')).toBe(`https://us-central1-${PROJECT}.cloudfunctions.net/saveClassroomSnapshot`)
    for (const region of ['', 'asia-northeast1.evil.com/x', 'ASIA-NORTHEAST1', 'asia_northeast1', 'evil.com#']) {
      expect(() => callableUrl(PROJECT, region)).toThrow(/リージョン/)
    }
  })
})

describe('認証と保存のリクエスト', () => {
  it('カスタムトークンはサービスアカウントの鍵で RS256 署名・uid は室長・aud は Identity Toolkit・1 時間', () => {
    const token = buildCustomToken({ serviceAccount: SERVICE_ACCOUNT, uid: UID_A, nowSeconds: 1_800_000_000 })
    const [header, payload, signature] = token.split('.')
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
    expect(claims).toEqual({
      iss: SERVICE_ACCOUNT.client_email,
      sub: SERVICE_ACCOUNT.client_email,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
      uid: UID_A,
    })
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${header}.${payload}`)
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('保存のリクエストはアプリの saveClassroomSnapshotViaFunction と同じ項目(版数・端末の版・台帳・操作痕跡)', () => {
    const saveId = buildSaveId('2026-12-14T03:00:00.000Z', ROOM_A, '1234-abcd')
    expect(saveId).toBe(`2026-12-14T03-00-00-000Z_${ROOM_A}_1234-abcd`)
    const request = buildSaveRequest({
      workspaceKey: 'demo', classroomId: ROOM_A, savedAt: '2026-12-14T03:00:00.000Z', saveId, payload: { students: [] }, baseVersion: 4,
      lessonLedger: { students: [] }, appVersion: '1.5.753', summary: { studentCount: 30, teacherCount: 15, templateDeskCount: 29, effectiveStartDate: '2026-12-14' },
    })
    expect(Object.keys(request).sort()).toEqual(['baseVersion', 'classroomId', 'client', 'lessonLedger', 'operationTrace', 'payload', 'saveId', 'savedAt', 'workspaceKey'])
    expect(request.baseVersion).toBe(4)
    expect(request.client.appVersion).toBe('1.5.753')
    expect(request.client.userAgent).toMatch(/seed-demo-classroom/)
    expect(request.operationTrace).toHaveLength(1)
    expect(request.operationTrace[0]).toMatchObject({ at: '2026-12-14T03:00:00.000Z', kind: 'auto' })
    expect(request.operationTrace[0].summary).toMatch(/生徒 30・講師 15/)
    // 版数を持たない文書(作ったばかりの教室・文書が無い)は 0 を送る(サーバーの optimisticVersion は版数の無い文書を 0 とみなす。
    // 送らないと照合が効かず、道具の読み取りと保存の間に室長が保存した中身を黙って上書きする)
    const noVersion = buildSaveRequest({ workspaceKey: 'demo', classroomId: ROOM_A, savedAt: 'x', saveId: 'y', payload: {}, baseVersion: undefined, lessonLedger: null, appVersion: '1.5.753', summary: {} })
    expect(noVersion.baseVersion).toBe(0)
    expect('lessonLedger' in noVersion).toBe(false)
    expect(buildSaveRequest({ workspaceKey: 'demo', classroomId: ROOM_A, savedAt: 'x', saveId: 'y', payload: {}, baseVersion: Number.NaN, appVersion: '1', summary: {} }).baseVersion).toBe(0)
  })

  it('.env 形式の読み取り(API キーとプロジェクト)', () => {
    expect(readEnvFile('# c\nVITE_FIREBASE_API_KEY=abc\nVITE_FIREBASE_PROJECT_ID="komahyouapp-staging"\n\n')).toEqual({ VITE_FIREBASE_API_KEY: 'abc', VITE_FIREBASE_PROJECT_ID: 'komahyouapp-staging' })
  })

  it('サービスアカウントの JSON が読めないときは中身の断片を出さない', () => {
    const broken = '{"type":"service_account","private_key":"-----BEGIN PRIVATE KEY-----\\nMIIEvSECRETSECRET'
    let message = ''
    try { parseServiceAccountJson(broken) } catch (error) { message = error.message }
    expect(message).toMatch(/サービスアカウント/)
    expect(message).not.toContain('SECRET')
    expect(message).not.toContain('PRIVATE')
    expect(message).not.toContain('service_account')
    expect(() => parseServiceAccountJson('[1]')).toThrow(/サービスアカウント/)
    expect(parseServiceAccountJson(JSON.stringify(SERVICE_ACCOUNT)).client_email).toBe(SERVICE_ACCOUNT.client_email)
  })

  it('Firestore REST の値を JS の値へ', () => {
    expect(fromFirestoreFields({ a: { integerValue: '3' }, b: { mapValue: { fields: { c: { arrayValue: { values: [{ stringValue: 'x' }, { nullValue: null }] } } } } }, d: { arrayValue: {} }, e: { booleanValue: true }, f: { doubleValue: 1.5 } }))
      .toEqual({ a: 3, b: { c: ['x', null] }, d: [], e: true, f: 1.5 })
  })

  it('読み戻しの要約の比較', () => {
    const summary = { studentCount: 30, teacherCount: 15, templateDeskCount: 29, templateStudentLessonCount: 45, effectiveStartDate: '2026-12-14', boardStudentLessonCount: 90 }
    expect(compareSummaries(summary, { ...summary })).toEqual([])
    expect(compareSummaries(summary, { ...summary, studentCount: 1 })).toEqual(['studentCount: 期待 30 / 読み戻し 1'])
  })
})

// ---------------------------------------------------------------------------
// 流れ(偽の fetch と偽のアプリの関数)
// ---------------------------------------------------------------------------

const SUMMARY = { studentCount: 30, teacherCount: 15, templateDeskCount: 29, templateStudentLessonCount: 45, effectiveStartDate: '2026-12-14', boardStudentLessonCount: 90 }

function people(count, prefix) {
  return Array.from({ length: count }, (_, index) => ({ id: `${prefix}${index + 1}` }))
}

function makeFakeEntry() {
  const built = []
  return {
    built,
    entry: {
      buildDemoClassroomPayload: ({ classroomId, basePayload }) => {
        const payload = { marker: `built-${classroomId}`, students: people(30, 's'), teachers: people(15, 't'), basedOn: basePayload?.marker ?? null }
        built.push(payload)
        return { payload, summary: SUMMARY }
      },
      summarizeDemoClassroomPayload: (payload) => payload.summary ?? (payload.marker?.startsWith('built-') ? SUMMARY : { ...SUMMARY, studentCount: (payload.students ?? []).length }),
      buildStudentLessonLedger: () => ({ ledger: true }),
      sanitizeForFirestore: (value) => value,
      readClassroomSnapshotDoc: async (doc, io) => {
        if (doc.storageFormat === 'weekly-parts') {
          const parts = await io.fetchPartDocs(['core~1'])
          return parts[0]?.payload ?? null
        }
        return doc.data ?? null
      },
    },
  }
}

function restDoc(path, fields) {
  return { name: `projects/${PROJECT}/databases/(default)/documents/${path}`, fields }
}

/**
 * 偽のサーバー。classrooms: [{ id, name, uid, email, role, assigned, students, version, noMember, authEmail, authUid }]。
 * authEmail / authUid は Auth 側(accounts:lookup)が返すメールと UID(既定は会員文書と同じ)。
 * callableErrors: { [classroomId]: error }(その教室の保存だけ失敗させる)。
 */
function makeFakeServer({ classrooms, callableError = null, callableErrors = {}, readbackOverride = null }) {
  const calls = []
  const saved = new Map()
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body, headers: init.headers ?? {} })
    const json = (status, value) => ({ ok: status >= 200 && status < 300, status, json: async () => value, text: async () => JSON.stringify(value) })
    const path = String(url).split('?')[0]
    if (method === 'GET' && path === `${WS}/classrooms`) {
      return json(200, { documents: classrooms.map((room) => restDoc(`workspaces/demo/classrooms/${room.id}`, { name: { stringValue: room.name }, managerUserId: { stringValue: room.uid } })) })
    }
    for (const room of classrooms) {
      if (method === 'GET' && path === `${WS}/members/${room.uid}`) {
        if (room.noMember) return json(404, { error: { code: 404, status: 'NOT_FOUND' } })
        return json(200, restDoc(`workspaces/demo/members/${room.uid}`, { email: { stringValue: room.email }, role: { stringValue: room.role ?? 'manager' }, assignedClassroomId: { stringValue: room.assigned ?? room.id } }))
      }
      if (method === 'GET' && path === `${WS}/classroomSnapshots/${room.id}`) {
        const after = saved.get(room.id)
        if (after) {
          return json(200, restDoc(`workspaces/demo/classroomSnapshots/${room.id}`, { storageFormat: { stringValue: 'weekly-parts' }, version: { integerValue: String((room.version ?? 0) + 1) }, saveId: { stringValue: after.saveId } }))
        }
        if (room.version === undefined) return json(200, restDoc(`workspaces/demo/classroomSnapshots/${room.id}`, { data: { mapValue: { fields: { students: { arrayValue: { values: (room.students ?? []).map((id) => ({ mapValue: { fields: { id: { stringValue: id } } } })) } } } } } }))
        return json(200, restDoc(`workspaces/demo/classroomSnapshots/${room.id}`, { storageFormat: { stringValue: 'weekly-parts' }, version: { integerValue: String(room.version) } }))
      }
      if (method === 'GET' && path.startsWith(`${WS}/classroomSnapshots/${room.id}/snapshotParts/`)) {
        const after = saved.get(room.id)
        const payload = after ? (readbackOverride ?? after.payload) : { marker: 'before', students: (room.students ?? []).map((id) => ({ id })), teachers: [] }
        return json(200, restDoc(`x`, { payloadMarker: { stringValue: 'p' } , __payload: { stringValue: JSON.stringify(payload) } }))
      }
    }
    if (method === 'POST' && path === SIGN_IN) {
      const uid = JSON.parse(Buffer.from(String(body.token).split('.')[1], 'base64url').toString()).uid
      return json(200, { idToken: `${ID_TOKEN}:${uid}`, localId: uid })
    }
    if (method === 'POST' && path === LOOKUP) {
      const uid = String(body?.idToken ?? '').split(':').pop()
      const room = classrooms.find((entry) => entry.uid === uid)
      if (!room) return json(400, { error: { message: 'INVALID_ID_TOKEN' } })
      return json(200, { kind: 'identitytoolkit#GetAccountInfoResponse', users: [{ localId: room.authUid ?? room.uid, email: room.authEmail ?? room.email, emailVerified: false }] })
    }
    if (method === 'POST' && path === CALLABLE) {
      const error = callableErrors[body.data.classroomId] ?? callableError
      if (error) return json(400, { error })
      saved.set(body.data.classroomId, { saveId: body.data.saveId, payload: body.data.payload })
      return json(200, { result: { classroomId: body.data.classroomId, verified: true, version: 1, saveId: body.data.saveId, payloadHash: 'h' } })
    }
    return json(404, { error: { message: 'not found' } })
  }
  return { calls, fetchImpl, saved }
}

function patchEntryForParts(fake) {
  // 偽のサーバーの部品文書(__payload に JSON)を読む
  const original = fake.entry.readClassroomSnapshotDoc
  fake.entry.readClassroomSnapshotDoc = async (doc, io) => {
    if (doc.storageFormat === 'weekly-parts') {
      const parts = await io.fetchPartDocs(['core~1'])
      return parts[0]?.__payload ? JSON.parse(parts[0].__payload) : null
    }
    return original(doc, io)
  }
  return fake
}

function deps(server, fake, extra = {}) {
  const logs = []
  return {
    logs,
    value: {
      fetchImpl: server.fetchImpl,
      token: ACCESS_TOKEN,
      log: (line) => logs.push(String(line)),
      now: NOW,
      entry: fake.entry,
      serviceAccount: SERVICE_ACCOUNT,
      apiKey: API_KEY,
      region: 'asia-northeast1',
      appVersion: '1.5.753',
      randomUUID: () => 'fixed-uuid',
      ...extra,
    },
  }
}

const ROOMS = [
  { id: ROOM_A, name: 'スクールIE 船橋芝山校', uid: UID_A, email: DEMO_MAIL_A, students: ['s001'], version: 2 },
  { id: ROOM_B, name: 'スクールIE 布佐校', uid: UID_B, email: DEMO_MAIL_B, students: [] },
]

function assertNoSecrets(text) {
  for (const secret of [UID_A, UID_B, DEMO_MAIL_A, DEMO_MAIL_B, ID_TOKEN, ACCESS_TOKEN, API_KEY, 'BEGIN PRIVATE KEY']) expect(text).not.toContain(secret)
}

const postsOf = (server) => server.calls.filter((call) => call.method === 'POST')
const callablePostsOf = (server) => postsOf(server).filter((call) => call.url.split('?')[0] === CALLABLE)

async function runExpectingFailure(promise) {
  let message = ''
  await promise.then(() => { throw new Error('失敗するはずが成功した') }, (error) => { message = error.message })
  return message
}

describe('流れ', () => {
  it('2 教室: デモ室長を確かめ、全教室の室長としてサインインと Auth 側のメールの確認を済ませてから、保存の callable で書き、読み戻す', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { logs, value } = deps(server, fake)
    const result = await seedDemoClassrooms(good, value)
    expect(result.seeded.map((entry) => entry.classroomId)).toEqual([ROOM_A, ROOM_B])

    const posts = postsOf(server)
    // 全教室ぶんのサインインと lookup が、最初の保存より前に済んでいる
    expect(posts.map((call) => call.url.split('?')[0])).toEqual([SIGN_IN, LOOKUP, SIGN_IN, LOOKUP, CALLABLE, CALLABLE])
    // 室長ごとのカスタムトークン(uid = その教室の室長)
    expect(JSON.parse(Buffer.from(posts[0].body.token.split('.')[1], 'base64url').toString()).uid).toBe(UID_A)
    expect(JSON.parse(Buffer.from(posts[2].body.token.split('.')[1], 'base64url').toString()).uid).toBe(UID_B)
    // lookup は ID トークンだけを送り、鍵のクエリで呼ぶ
    expect(posts[1].body).toEqual({ idToken: `${ID_TOKEN}:${UID_A}` })
    expect(posts[1].url).toContain(`key=${encodeURIComponent(API_KEY)}`)
    // callable はその教室の室長の ID トークンで呼ぶ
    expect(posts[4].headers.Authorization).toBe(`Bearer ${ID_TOKEN}:${UID_A}`)
    expect(posts[5].headers.Authorization).toBe(`Bearer ${ID_TOKEN}:${UID_B}`)
    const request = posts[4].body.data
    expect(request.workspaceKey).toBe('demo')
    expect(request.classroomId).toBe(ROOM_A)
    expect(request.baseVersion).toBe(2)
    expect(request.payload.marker).toBe(`built-${ROOM_A}`)
    expect(request.payload.basedOn).toBe('before') // 今の教室データを土台に渡す(設定と室長を引き継ぐ)
    expect(request.savedAt).toBe(NOW.toISOString())
    // 版数の無い教室(作ったばかり)は 0 を送る(サーバーは版数の無い文書を 0 とみなして照合する)
    expect(posts[5].body.data.classroomId).toBe(ROOM_B)
    expect(posts[5].body.data.baseVersion).toBe(0)
    // Firestore の読み取りはアクセストークン・サインインと lookup は鍵のクエリだけ(Authorization なし)
    for (const call of server.calls.filter((entry) => entry.method === 'GET')) expect(call.headers.Authorization).toBe(`Bearer ${ACCESS_TOKEN}`)
    expect(posts[0].headers.Authorization).toBeUndefined()
    expect(posts[1].headers.Authorization).toBeUndefined()

    const text = logs.join('\n')
    expect(text).toContain('スクールIE 船橋芝山校')
    expect(text).toContain(ROOM_A)
    expect(text).toMatch(/生徒 30.*講師 15/)
    expect(text).toMatch(/置き換え/) // オーナーが試しに入れた 1 件を置き換える旨
    assertNoSecrets(text)
  })

  it('--dry-run: 読んで確かめて作り、室長のサインインと Auth 側のメールの確認までする(保存の callable は呼ばない)', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { logs, value } = deps(server, fake)
    await seedDemoClassrooms({ ...good, dryRun: true }, value)
    expect(postsOf(server).map((call) => call.url.split('?')[0])).toEqual([SIGN_IN, LOOKUP, SIGN_IN, LOOKUP])
    expect(callablePostsOf(server)).toEqual([])
    expect(fake.built).toHaveLength(2)
    expect(logs.join('\n')).toMatch(/--dry-run/)
    assertNoSecrets(logs.join('\n'))
  })

  it('--dry-run で Auth 側がデモ用でなければ失敗で終わる(本番の前の予行で気づける)', async () => {
    const server = makeFakeServer({ classrooms: [ROOMS[0], { ...ROOMS[1], authEmail: 'someone@school.example.jp' }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    const message = await runExpectingFailure(seedDemoClassrooms({ ...good, dryRun: true }, value))
    expect(message).toMatch(/Auth/)
    expect(callablePostsOf(server)).toEqual([])
  })

  it('--dry-run で鍵か API キーが無ければ、サインインの確認は飛ばしたとログに出す(POST は 0 本)', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { logs, value } = deps(server, fake, { serviceAccount: null, apiKey: '' })
    await seedDemoClassrooms({ ...good, dryRun: true }, value)
    expect(postsOf(server)).toEqual([])
    expect(logs.join('\n')).toMatch(/Auth 側の確認は飛ばしました/)
  })

  it('名前の一致する教室が無ければ何も書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms({ ...good, classroomNames: ['スクールIE 船橋芝山校', 'スクールIE 無い校'] }, value)).rejects.toThrow(/無い校/)
    expect(postsOf(server)).toEqual([])
  })

  it('教室一覧に同じ名前の教室が 2 つあれば何も書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: [...ROOMS, { ...ROOMS[1], id: 'roomCCCCCCCCCCCCCCCC', uid: 'uidManagerCCCCCCCCCCCCCCCCC' }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/重複/)
    expect(postsOf(server)).toEqual([])
  })

  it('室長の会員文書が無い(404)教室があれば何も書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: [ROOMS[0], { ...ROOMS[1], noMember: true }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/会員文書がありません/)
    expect(postsOf(server)).toEqual([])
  })

  it('2 つ目の教室でデモデータ作りが失敗したら、どの教室にも書かない(POST 0 本)', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const build = fake.entry.buildDemoClassroomPayload
    fake.entry.buildDemoClassroomPayload = (params) => {
      if (params.classroomId === ROOM_B) throw new Error('テンプレ保存の後処理が空ではありません')
      return build(params)
    }
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/後処理/)
    expect(postsOf(server)).toEqual([])
  })

  it('室長がデモ用のメールでない(本番の人へ差し替え済み)教室があれば、どの教室にも書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: [ROOMS[0], { ...ROOMS[1], email: 'someone@school.example.jp' }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    const message = await runExpectingFailure(seedDemoClassrooms(good, value))
    expect(message).toMatch(/デモ用/)
    assertNoSecrets(message)
    expect(postsOf(server)).toEqual([])
  })

  it('会員文書のメールが大文字まじり(デモ用の形と違う)なら中止', async () => {
    const server = makeFakeServer({ classrooms: [ROOMS[0], { ...ROOMS[1], email: DEMO_MAIL_B.toUpperCase() }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/デモ用/)
    expect(postsOf(server)).toEqual([])
  })

  it('Auth 側のメールがデモ用でない(会員文書だけデモ用のまま)教室があれば、どの教室にも保存の callable を呼ばない', async () => {
    for (const room of [
      { ...ROOMS[1], authEmail: 'someone@school.example.jp' },
      { ...ROOMS[1], authEmail: DEMO_MAIL_B.toUpperCase() },
      { ...ROOMS[1], authEmail: 'demo-c002-0a1b2c3d@example.com' },
      { ...ROOMS[1], authEmail: '' },
      { ...ROOMS[1], authUid: 'uidSomeoneElseXXXXXXXXXXXXX' },
    ]) {
      const server = makeFakeServer({ classrooms: [ROOMS[0], room] })
      const fake = patchEntryForParts(makeFakeEntry())
      const { logs, value } = deps(server, fake)
      const message = await runExpectingFailure(seedDemoClassrooms(good, value))
      expect(message).toMatch(/Auth/)
      expect(message).toMatch(/何も書いていません/)
      assertNoSecrets(message)
      assertNoSecrets(logs.join('\n'))
      expect(message).not.toContain('someone@school.example.jp')
      expect(callablePostsOf(server)).toEqual([])
    }
  })

  it('別の会社のデモ用メール・室長でない・担当教室が違う会員も拒否', async () => {
    for (const room of [
      { ...ROOMS[0], email: 'demo-c002-0a1b2c3d@example.com' },
      { ...ROOMS[0], role: 'developer' },
      { ...ROOMS[0], assigned: ROOM_B },
    ]) {
      const server = makeFakeServer({ classrooms: [room, ROOMS[1]] })
      const fake = patchEntryForParts(makeFakeEntry())
      const { value } = deps(server, fake)
      await expect(seedDemoClassrooms(good, value)).rejects.toThrow()
      expect(postsOf(server)).toEqual([])
    }
  })

  it('生徒か講師が 3 人以上入っている教室は --overwrite が無ければ中止・あれば置き換える', async () => {
    const rooms = [{ ...ROOMS[0], students: ['s001', 's002', 's003'] }, ROOMS[1]]
    const server = makeFakeServer({ classrooms: rooms })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/--overwrite/)
    expect(postsOf(server)).toEqual([])

    const server2 = makeFakeServer({ classrooms: rooms })
    const fake2 = patchEntryForParts(makeFakeEntry())
    const run2 = deps(server2, fake2)
    const result = await seedDemoClassrooms({ ...good, overwrite: true }, run2.value)
    expect(result.seeded).toHaveLength(2)
  })

  it('読み戻しの人数が合わなければ失敗で終わる', async () => {
    const server = makeFakeServer({ classrooms: ROOMS, readbackOverride: { marker: 'wrong', students: people(29, 's'), teachers: people(15, 't') } })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/読み戻し/)
  })

  it('callable のエラーは原因文つきで失敗(UID・メール・トークンは出さない)', async () => {
    const server = makeFakeServer({ classrooms: ROOMS, callableError: { status: 'PERMISSION_DENIED', message: `この教室を保存する権限がありません。 ${UID_A} ${DEMO_MAIL_A}` } })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    const message = await runExpectingFailure(seedDemoClassrooms(good, value))
    expect(message).toMatch(/PERMISSION_DENIED/)
    assertNoSecrets(message)
  })

  it('2 つ目の教室の保存が版数の食い違い(failed-precondition / STALE)なら、そこで止まり保存済みの教室の数が出る', async () => {
    const stale = { status: 'FAILED_PRECONDITION', message: 'STALE_SNAPSHOT:別の端末でこの教室のデータが更新されています(サーバー版数=1/送信版数=0)。' }
    const server = makeFakeServer({ classrooms: ROOMS, callableErrors: { [ROOM_B]: stale } })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    const message = await runExpectingFailure(seedDemoClassrooms(good, value))
    expect(message).toMatch(/スクールIE 布佐校/)
    expect(message).toMatch(/STALE_SNAPSHOT/)
    expect(message).toMatch(/保存した教室: 1 件/)
    expect(callablePostsOf(server)).toHaveLength(2)
    assertNoSecrets(message)
  })

  it('サービスアカウントのプロジェクトが --project と違えば中止', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake, { serviceAccount: { ...SERVICE_ACCOUNT, project_id: 'komahyouapp-prod' } })
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/サービスアカウント/)
    expect(postsOf(server)).toEqual([])
  })

  it('リージョンの形が違えば何もしないで中止', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake, { region: 'asia-northeast1.evil.example/x' })
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/リージョン/)
    expect(server.calls).toEqual([])
  })
})

describe('アプリの関数を束ねて使う(esbuild)', () => {
  it('束ねた関数でデモデータを作れ、要約が生徒 30・講師 15', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const { entry, cleanup } = await loadSeedEntry()
    try {
      const { payload, summary } = entry.buildDemoClassroomPayload({ now: NOW, classroomId: ROOM_A, workspaceKey: 'demo', basePayload: null })
      expect(summary.studentCount).toBe(30)
      expect(summary.teacherCount).toBe(15)
      expect(entry.summarizeDemoClassroomPayload(payload)).toEqual(summary)
      expect(entry.buildStudentLessonLedger({ payload, now: NOW })).not.toBeNull()
      expect(entry.sanitizeForFirestore({ a: undefined, b: 1 })).toEqual({ b: 1 })
    } finally {
      await cleanup()
    }
  }, 60_000)
})

describe('ワークフロー deploy-company-hosting.yml の配線(setup=seed-demo-data)', () => {
  const yml = readFileSync(new URL('../.github/workflows/deploy-company-hosting.yml', import.meta.url), 'utf8')
  const step = yml.slice(yml.indexOf('- name: Seed demo data'), yml.indexOf('- name: Build app (company profile)'))

  it('選択肢 seed-demo-data と入力 overwrite・dry_run がある(既存の 3 つの選択肢はそのまま)', () => {
    expect(yml).toMatch(/options:\n\s+- deploy-only\n\s+- create-company-and-deploy\n\s+- add-demo-classrooms\n\s+- seed-demo-data\n/)
    expect(yml).toMatch(/\n {6}overwrite:\n {8}description: .*\n {8}type: boolean\n/)
    expect(yml).toMatch(/\n {6}dry_run:\n {8}description: .*\n {8}type: boolean\n {8}required: false\n {8}default: false\n/)
  })

  it('step は seed-demo-data のときだけ・ビルドの前・入力は env 経由・本番は --confirm・トークンは隠す・TZ は JST', () => {
    expect(step).toContain("if: ${{ inputs.setup == 'seed-demo-data' }}")
    expect(step).toContain('node tools/seed-demo-classroom.mjs "$@"')
    expect(step).toContain('--classroom-name "$NAME"')
    expect(step).toContain('--confirm "$CONFIRM"')
    expect(step).toContain('--overwrite')
    expect(step).toContain('--env-file .env.production.local')
    expect(step).toContain('--service-account-file "$RUNNER_TEMP/firebase-sa.json"')
    expect(step).toContain('echo "::add-mask::$FIRESTORE_ACCESS_TOKEN"')
    expect(step).toContain('CLASSROOM_NAMES: ${{ inputs.classroom_names }}')
    expect(step).toContain('OVERWRITE: ${{ inputs.overwrite }}')
    expect(step).toContain('DRY_RUN: ${{ inputs.dry_run }}')
    expect(step).toMatch(/if \[ "\$DRY_RUN" = "true" \]; then\n\s+set -- "\$@" --dry-run\n/)
    expect(step).toContain('TZ: Asia/Tokyo')
    const run = step.slice(step.indexOf('run: |'), step.indexOf('env:'))
    expect(run).not.toContain('${{')
    expect(yml.indexOf('- name: Seed demo data')).toBeLessThan(yml.indexOf('- name: Build app (company profile)'))
    expect(yml.indexOf('- name: Seed demo data')).toBeGreaterThan(yml.indexOf('- name: Write frontend build env'))
  })
})
