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
  readEnvFile,
  seedDemoClassrooms,
  validateArgs,
} from './seed-demo-classroom.mjs'

const PROJECT = 'komahyouapp-staging'
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`
const WS = `${BASE}/workspaces/demo`
const SIGN_IN = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken'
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

  it('書くのは対象教室の保存の callable 1 本だけ(サインインは ID トークンの取得)', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${SIGN_IN}?key=${API_KEY}`, body: { token: 'x', returnSecureToken: true } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'main', classroomId: ROOM_A } } })).toThrow(/会社/)
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: CALLABLE, body: { data: { workspaceKey: 'demo', classroomId: ROOM_B } } })).toThrow(/教室/)
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `https://asia-northeast1-${PROJECT}.cloudfunctions.net/restoreLatestClassroomRollback`, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `https://asia-northeast1-komahyouapp-prod.cloudfunctions.net/saveClassroomSnapshot`, body: { data: { workspaceKey: 'demo', classroomId: ROOM_A } } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${BASE}:commit`, body: { writes: [] } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'PATCH', url: `${WS}/classroomSnapshots/${ROOM_A}` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'DELETE', url: `${WS}/classroomSnapshots/${ROOM_A}` })).toThrow()
  })

  it('callable の URL はリージョンとプロジェクトから', () => {
    expect(callableUrl(PROJECT, 'asia-northeast1')).toBe(CALLABLE)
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
    // 版数を持たない文書(作ったばかりの教室)は版数を送らない(サーバーは照合しない)
    const noVersion = buildSaveRequest({ workspaceKey: 'demo', classroomId: ROOM_A, savedAt: 'x', saveId: 'y', payload: {}, baseVersion: undefined, lessonLedger: null, appVersion: '1.5.753', summary: {} })
    expect('baseVersion' in noVersion).toBe(false)
    expect('lessonLedger' in noVersion).toBe(false)
  })

  it('.env 形式の読み取り(API キーとプロジェクト)', () => {
    expect(readEnvFile('# c\nVITE_FIREBASE_API_KEY=abc\nVITE_FIREBASE_PROJECT_ID="komahyouapp-staging"\n\n')).toEqual({ VITE_FIREBASE_API_KEY: 'abc', VITE_FIREBASE_PROJECT_ID: 'komahyouapp-staging' })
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

/** 偽のサーバー。classrooms: [{ id, name, uid, email, role, assigned, students, version }]。 */
function makeFakeServer({ classrooms, callableError = null, readbackOverride = null }) {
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
      return json(200, { idToken: ID_TOKEN, localId: 'ignored' })
    }
    if (method === 'POST' && path === CALLABLE) {
      if (callableError) return json(400, { error: callableError })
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

describe('流れ', () => {
  it('2 教室: デモ室長を確かめ、室長としてサインインし、保存の callable で書き、読み戻して人数とテンプレを確かめる', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { logs, value } = deps(server, fake)
    const result = await seedDemoClassrooms(good, value)
    expect(result.seeded.map((entry) => entry.classroomId)).toEqual([ROOM_A, ROOM_B])

    const posts = server.calls.filter((call) => call.method === 'POST')
    expect(posts.map((call) => call.url.split('?')[0])).toEqual([SIGN_IN, CALLABLE, SIGN_IN, CALLABLE])
    // 室長ごとのカスタムトークン(uid = その教室の室長)
    const firstToken = posts[0].body.token
    expect(JSON.parse(Buffer.from(firstToken.split('.')[1], 'base64url').toString()).uid).toBe(UID_A)
    expect(JSON.parse(Buffer.from(posts[2].body.token.split('.')[1], 'base64url').toString()).uid).toBe(UID_B)
    // callable は ID トークンで呼ぶ
    expect(posts[1].headers.Authorization).toBe(`Bearer ${ID_TOKEN}`)
    const request = posts[1].body.data
    expect(request.workspaceKey).toBe('demo')
    expect(request.classroomId).toBe(ROOM_A)
    expect(request.baseVersion).toBe(2)
    expect(request.payload.marker).toBe(`built-${ROOM_A}`)
    expect(request.payload.basedOn).toBe('before') // 今の教室データを土台に渡す(設定と室長を引き継ぐ)
    expect(request.savedAt).toBe(NOW.toISOString())
    // 版数の無い教室(作ったばかり)は版数を送らない
    expect('baseVersion' in posts[3].body.data).toBe(false)
    // Firestore の読み取りはアクセストークン・サインインは鍵のクエリだけ(Authorization なし)
    for (const call of server.calls.filter((entry) => entry.method === 'GET')) expect(call.headers.Authorization).toBe(`Bearer ${ACCESS_TOKEN}`)
    expect(posts[0].headers.Authorization).toBeUndefined()

    const text = logs.join('\n')
    expect(text).toContain('スクールIE 船橋芝山校')
    expect(text).toContain(ROOM_A)
    expect(text).toMatch(/生徒 30.*講師 15/)
    expect(text).toMatch(/置き換え/) // オーナーが試しに入れた 1 件を置き換える旨
    assertNoSecrets(text)
  })

  it('--dry-run: 読んで確かめて作るだけ(サインインも保存もしない)', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { logs, value } = deps(server, fake)
    await seedDemoClassrooms({ ...good, dryRun: true }, value)
    expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])
    expect(fake.built).toHaveLength(2)
    expect(logs.join('\n')).toMatch(/--dry-run/)
    assertNoSecrets(logs.join('\n'))
  })

  it('名前の一致する教室が無ければ何も書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms({ ...good, classroomNames: ['スクールIE 船橋芝山校', 'スクールIE 無い校'] }, value)).rejects.toThrow(/無い校/)
    expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('室長がデモ用のメールでない(本番の人へ差し替え済み)教室があれば、どの教室にも書かずに中止', async () => {
    const server = makeFakeServer({ classrooms: [ROOMS[0], { ...ROOMS[1], email: 'someone@school.example.jp' }] })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    let message = ''
    await seedDemoClassrooms(good, value).catch((error) => { message = error.message })
    expect(message).toMatch(/デモ用/)
    assertNoSecrets(message)
    expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])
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
      expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])
    }
  })

  it('生徒か講師が 3 人以上入っている教室は --overwrite が無ければ中止・あれば置き換える', async () => {
    const rooms = [{ ...ROOMS[0], students: ['s001', 's002', 's003'] }, ROOMS[1]]
    const server = makeFakeServer({ classrooms: rooms })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake)
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/--overwrite/)
    expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])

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
    let message = ''
    await seedDemoClassrooms(good, value).catch((error) => { message = error.message })
    expect(message).toMatch(/PERMISSION_DENIED/)
    assertNoSecrets(message)
  })

  it('サービスアカウントのプロジェクトが --project と違えば中止', async () => {
    const server = makeFakeServer({ classrooms: ROOMS })
    const fake = patchEntryForParts(makeFakeEntry())
    const { value } = deps(server, fake, { serviceAccount: { ...SERVICE_ACCOUNT, project_id: 'komahyouapp-prod' } })
    await expect(seedDemoClassrooms(good, value)).rejects.toThrow(/サービスアカウント/)
    expect(server.calls.filter((call) => call.method === 'POST')).toEqual([])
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

  it('選択肢 seed-demo-data と入力 overwrite がある(既存の 3 つの選択肢はそのまま)', () => {
    expect(yml).toMatch(/options:\n\s+- deploy-only\n\s+- create-company-and-deploy\n\s+- add-demo-classrooms\n\s+- seed-demo-data\n/)
    expect(yml).toMatch(/\n {6}overwrite:\n {8}description: .*\n {8}type: boolean\n/)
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
    expect(step).toContain('TZ: Asia/Tokyo')
    const run = step.slice(step.indexOf('run: |'), step.indexOf('env:'))
    expect(run).not.toContain('${{')
    expect(yml.indexOf('- name: Seed demo data')).toBeLessThan(yml.indexOf('- name: Build app (company profile)'))
    expect(yml.indexOf('- name: Seed demo data')).toBeGreaterThan(yml.indexOf('- name: Write frontend build env'))
  })
})
