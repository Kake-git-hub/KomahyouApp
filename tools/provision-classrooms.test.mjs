// 既存の会社へデモ室長つきの教室を足す道具のガード(2026-12-13)。引数検査・書き込み先ガード・文書の形・
// 同じ名前の教室の飛ばし・失敗時の後始末・出力に UID/メール/パスワードを出さないことを固定する。
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  assertRequestAllowed,
  buildClassroomWrites,
  buildDemoAccount,
  generateFirestoreAutoId,
  loadEmptyClassroomPayload,
  parseArgs,
  provisionClassrooms,
  toFirestoreValue,
  todayJst,
  validateArgs,
} from './provision-classrooms.mjs'

const PROJECT = 'komahyouapp-staging'
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`
const AUTH = `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}`
const DOC_PREFIX = `projects/${PROJECT}/databases/(default)/documents`
const NOW = '2026-12-13T16:30:00.000Z' // JST では 2026-12-14 01:30

const good = parseArgs(['--project', PROJECT, '--workspace', 'demo', '--classroom-name', 'スクールIE 船橋芝山校', '--classroom-name', 'スクールIE 布佐校'])

/** 決まった列を返す乱数(テスト用)。呼ぶたびに値が進む。 */
function fakeRandomBytes() {
  let counter = 0
  return (size) => {
    const bytes = Buffer.alloc(size)
    for (let index = 0; index < size; index += 1) {
      bytes[index] = (counter * 37 + index * 11 + 5) % 248
      counter += 1
    }
    return bytes
  }
}

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) }
}

/** 偽の fetch。呼び出しを記録し、handlers で応答を決める。 */
function makeFetch({ workspaceExists = true, existingClassrooms = [], commitStatus = 200, createStatus = 200 } = {}) {
  const calls = []
  let uidCounter = 0
  const fetchImpl = async (url, init) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body, headers: init?.headers })
    const path = url.split('?')[0]
    if (method === 'GET' && path === `${BASE}/workspaces/demo`) {
      return workspaceExists ? jsonResponse(200, { name: `${DOC_PREFIX}/workspaces/demo`, fields: {} }) : jsonResponse(404, {})
    }
    if (method === 'GET' && path === `${BASE}/workspaces/demo/classrooms`) {
      return jsonResponse(200, {
        documents: existingClassrooms.map((entry) => ({ name: `${DOC_PREFIX}/workspaces/demo/classrooms/${entry.id}`, fields: { name: { stringValue: entry.name } } })),
      })
    }
    if (method === 'POST' && url === `${AUTH}/accounts`) {
      if (createStatus !== 200) return jsonResponse(createStatus, { error: { message: 'EMAIL_EXISTS' } })
      uidCounter += 1
      return jsonResponse(200, { kind: 'identitytoolkit#SignupNewUserResponse', localId: `NEWUID${uidCounter}`, email: body.email })
    }
    if (method === 'POST' && url === `${AUTH}/accounts:delete`) {
      return jsonResponse(200, { kind: 'identitytoolkit#DeleteAccountResponse' })
    }
    if (method === 'POST' && url === `${BASE}:commit`) {
      if (commitStatus !== 200) return jsonResponse(commitStatus, { error: { message: `already exists: ${body.writes[0].update.name}` } })
      return jsonResponse(200, { writeResults: body.writes.map(() => ({})), commitTime: NOW })
    }
    return jsonResponse(500, { error: 'unexpected' })
  }
  return { fetchImpl, calls }
}

async function run(options, fetchOptions) {
  const { fetchImpl, calls } = makeFetch(fetchOptions)
  const logs = []
  let error = null
  let result = null
  try {
    result = await provisionClassrooms(options, { fetchImpl, token: 'TOKEN_SECRET', log: (line) => logs.push(String(line)), nowIso: NOW, randomBytes: fakeRandomBytes() })
  } catch (caught) {
    error = caught
  }
  return { calls, logs, error, result, output: logs.join('\n') }
}

describe('validateArgs', () => {
  it('staging・正しい引数なら合格(--confirm 不要)', () => {
    expect(good.classroomNames).toEqual(['スクールIE 船橋芝山校', 'スクールIE 布佐校'])
    expect(validateArgs(good)).toEqual([])
  })

  it('--project / --workspace / --classroom-name は必須', () => {
    const text = validateArgs(parseArgs([])).join('\n')
    expect(text).toMatch(/--project/)
    expect(text).toMatch(/--workspace/)
    expect(text).toMatch(/--classroom-name/)
  })

  it('main・命名規則違反の会社キーは拒否', () => {
    expect(validateArgs({ ...good, workspaceKey: 'main' }).join()).toMatch(/main/)
    expect(validateArgs({ ...good, workspaceKey: 'Demo' }).join()).toMatch(/命名規則/)
    expect(validateArgs({ ...good, workspaceKey: '../x' }).join()).toMatch(/命名規則/)
    expect(validateArgs({ ...good, project: 'other' }).join()).toMatch(/--project/)
  })

  it('本番は --confirm が会社キーと一致しないと拒否(--dry-run は除く)', () => {
    expect(validateArgs({ ...good, project: 'komahyouapp-prod' }).join()).toMatch(/--confirm/)
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', confirm: 'other' }).join()).toMatch(/--confirm/)
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', confirm: 'demo' })).toEqual([])
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', dryRun: true })).toEqual([])
  })

  it('教室名: 空文字・入力の中の重複・11 件以上・長すぎは拒否', () => {
    expect(validateArgs({ ...good, classroomNames: ['A', ''] }).join()).toMatch(/空/)
    expect(validateArgs({ ...good, classroomNames: ['A', ' A '] }).join()).toMatch(/重複/)
    expect(validateArgs({ ...good, classroomNames: Array.from({ length: 11 }, (_, i) => `教室${i}`) }).join()).toMatch(/10/)
    expect(validateArgs({ ...good, classroomNames: Array.from({ length: 10 }, (_, i) => `教室${i}`) })).toEqual([])
    expect(validateArgs({ ...good, classroomNames: ['あ'.repeat(101)] }).join()).toMatch(/100/)
  })

  it('parseArgs は教室名の前後の空白を落とす', () => {
    expect(parseArgs(['--classroom-name', '  布佐校 ']).classroomNames).toEqual(['布佐校'])
  })
})

describe('部品', () => {
  it('教室 ID は英数字 20 文字(Firestore の自動 ID と同じ形)', () => {
    const random = fakeRandomBytes()
    const first = generateFirestoreAutoId(random)
    const second = generateFirestoreAutoId(random)
    expect(first).toMatch(/^[A-Za-z0-9]{20}$/)
    expect(second).toMatch(/^[A-Za-z0-9]{20}$/)
    expect(first).not.toBe(second)
  })

  it('デモ用アカウント: メールは demo-<会社キー>-<16進 8 桁>@example.com・名前はデモ室長(教室名)・パスワード 24 文字以上', () => {
    const account = buildDemoAccount({ workspaceKey: 'demo', classroomName: '布佐校' }, fakeRandomBytes())
    expect(account.email).toMatch(/^demo-demo-[0-9a-f]{8}@example\.com$/)
    expect(account.displayName).toBe('デモ室長(布佐校)')
    expect(account.password.length).toBeGreaterThanOrEqual(24)
  })

  it('今日の日付は JST', () => {
    expect(todayJst('2026-12-13T16:30:00.000Z')).toBe('2026-12-14')
    expect(todayJst('2026-12-13T14:59:59.000Z')).toBe('2026-12-13')
  })

  it('Firestore 値のエンコード(整数・小数・真偽・null・文字列・配列・入れ子)', () => {
    expect(toFirestoreValue(14)).toEqual({ integerValue: '14' })
    expect(toFirestoreValue(1.5)).toEqual({ doubleValue: 1.5 })
    expect(toFirestoreValue(true)).toEqual({ booleanValue: true })
    expect(toFirestoreValue(null)).toEqual({ nullValue: null })
    expect(toFirestoreValue('a')).toEqual({ stringValue: 'a' })
    expect(toFirestoreValue([])).toEqual({ arrayValue: {} })
    expect(toFirestoreValue([1, 'x'])).toEqual({ arrayValue: { values: [{ integerValue: '1' }, { stringValue: 'x' }] } })
    expect(toFirestoreValue({})).toEqual({ mapValue: { fields: {} } })
    expect(toFirestoreValue({ a: { b: [] } })).toEqual({ mapValue: { fields: { a: { mapValue: { fields: { b: { arrayValue: {} } } } } } } })
  })

  it('空の教室データは tools/empty-classroom-payload.json を読む', () => {
    const fromFile = JSON.parse(readFileSync(new URL('./empty-classroom-payload.json', import.meta.url), 'utf8'))
    expect(loadEmptyClassroomPayload()).toEqual(fromFile)
  })
})

describe('buildClassroomWrites(adminFunctions.ts の provisionFirebaseWorkspaceClassroomWithExistingUid と同じ形・棟の文書は書かない)', () => {
  it('members / classrooms / classroomSnapshots の 3 文書を作成のみの前提つきで', () => {
    const payload = { screen: 'board', boardState: null, students: [] }
    const writes = buildClassroomWrites({
      project: PROJECT, workspaceKey: 'demo', classroomId: 'C'.repeat(20), classroomName: '布佐校', uid: 'UID1',
      email: 'demo-demo-0a0b0c0d@example.com', displayName: 'デモ室長(布佐校)', nowIso: NOW, payload,
    })
    expect(writes).toHaveLength(3)
    for (const write of writes) expect(write.currentDocument).toEqual({ exists: false })
    expect(writes[0].update).toEqual({
      name: `${DOC_PREFIX}/workspaces/demo/members/UID1`,
      fields: {
        displayName: { stringValue: 'デモ室長(布佐校)' },
        email: { stringValue: 'demo-demo-0a0b0c0d@example.com' },
        role: { stringValue: 'manager' },
        assignedClassroomId: { stringValue: 'C'.repeat(20) },
        updatedAt: { stringValue: NOW },
      },
    })
    expect(writes[1].update).toEqual({
      name: `${DOC_PREFIX}/workspaces/demo/classrooms/${'C'.repeat(20)}`,
      fields: {
        name: { stringValue: '布佐校' },
        contractStatus: { stringValue: 'active' },
        contractStartDate: { stringValue: '2026-12-14' },
        contractEndDate: { stringValue: '' },
        managerUserId: { stringValue: 'UID1' },
        isTemporarilySuspended: { booleanValue: false },
        temporarySuspensionReason: { stringValue: '' },
        updatedAt: { stringValue: NOW },
      },
    })
    expect(writes[2].update).toEqual({
      name: `${DOC_PREFIX}/workspaces/demo/classroomSnapshots/${'C'.repeat(20)}`,
      fields: {
        schemaVersion: { integerValue: '1' },
        savedAt: { stringValue: NOW },
        data: toFirestoreValue(payload),
        updatedBy: { stringValue: '' },
        updatedAt: { stringValue: NOW },
      },
    })
    expect(writes.some((write) => write.update.name.endsWith('/workspaces/demo'))).toBe(false)
  })
})

describe('assertRequestAllowed(書き込み先ガード)', () => {
  const guard = { projectId: PROJECT, workspaceKey: 'demo', createdUids: new Set(['UID1']) }
  const okWrite = (name) => ({ update: { name, fields: {} }, currentDocument: { exists: false } })

  it('GET は棟の文書と教室一覧だけ', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/demo` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/demo/classrooms?pageSize=300` })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/main` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/main/classrooms` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/demo/members` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `${BASE}/workspaces/demo/classroomSnapshots/X` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'GET', url: `https://firestore.googleapis.com/v1/projects/other/databases/(default)/documents/workspaces/demo` })).toThrow()
  })

  it('PATCH / DELETE は拒否', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'PATCH', url: `${BASE}/workspaces/demo/classrooms/X?currentDocument.exists=false` })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'DELETE', url: `${BASE}/workspaces/demo/classrooms/X` })).toThrow()
  })

  it('Auth の作成はこの会社のデモ用メールだけ', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts`, body: { email: 'demo-demo-0a0b0c0d@example.com', password: 'x'.repeat(24), displayName: 'd' } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts`, body: { email: 'someone@example.com', password: 'x'.repeat(24) } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts`, body: { email: 'demo-main-0a0b0c0d@example.com', password: 'x'.repeat(24) } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `https://identitytoolkit.googleapis.com/v1/projects/other/accounts`, body: { email: 'demo-demo-0a0b0c0d@example.com' } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts:update`, body: { localId: 'UID1' } })).toThrow()
  })

  it('Auth の削除は今回作ったユーザーだけ', () => {
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts:delete`, body: { localId: 'UID1' } })).not.toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts:delete`, body: { localId: 'OTHER' } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${AUTH}/accounts:delete`, body: {} })).toThrow()
  })

  it('commit は members/classrooms/classroomSnapshots の作成だけ・この会社だけ', () => {
    const url = `${BASE}:commit`
    const ok = [okWrite(`${DOC_PREFIX}/workspaces/demo/members/UID1`), okWrite(`${DOC_PREFIX}/workspaces/demo/classrooms/AAAA`), okWrite(`${DOC_PREFIX}/workspaces/demo/classroomSnapshots/AAAA`)]
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url, body: { writes: ok } })).not.toThrow()
    const bad = (write) => () => assertRequestAllowed({ ...guard, method: 'POST', url, body: { writes: [...ok, write] } })
    expect(bad(okWrite(`${DOC_PREFIX}/workspaces/demo`))).toThrow()
    expect(bad(okWrite(`${DOC_PREFIX}/workspaces/main/classrooms/AAAA`))).toThrow()
    expect(bad(okWrite(`${DOC_PREFIX}/workspaces/demo/classrooms/AAAA/weeks/w1`))).toThrow()
    expect(bad(okWrite(`${DOC_PREFIX}/workspaces/demo/saveAttempts/AAAA`))).toThrow()
    expect(bad(okWrite(`projects/other/databases/(default)/documents/workspaces/demo/classrooms/AAAA`))).toThrow()
    expect(bad(okWrite(`${DOC_PREFIX}/workspaces/demo/classrooms/..`))).toThrow()
    expect(bad({ update: { name: `${DOC_PREFIX}/workspaces/demo/classrooms/AAAA`, fields: {} } })).toThrow()
    expect(bad({ delete: `${DOC_PREFIX}/workspaces/demo/classrooms/AAAA`, currentDocument: { exists: false } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url, body: { writes: [] } })).toThrow()
    expect(() => assertRequestAllowed({ ...guard, method: 'POST', url: `${BASE}:batchWrite`, body: { writes: ok } })).toThrow()
  })
})

describe('provisionClassrooms(本体・偽の fetch)', () => {
  it('教室ごとに Auth を作り、3 文書を 1 回の commit で作る', async () => {
    const { calls, error, result, output } = await run(good)
    expect(error).toBeNull()
    const writes = calls.filter((call) => call.method !== 'GET')
    expect(writes.map((call) => call.url)).toEqual([`${AUTH}/accounts`, `${BASE}:commit`, `${AUTH}/accounts`, `${BASE}:commit`])
    // 書き込みの前に棟の文書と教室一覧を読む
    expect(calls[0].method).toBe('GET')
    expect(calls[0].url).toBe(`${BASE}/workspaces/demo`)
    expect(calls[1].url.split('?')[0]).toBe(`${BASE}/workspaces/demo/classrooms`)
    // Auth の作成要求の形
    const create = writes[0].body
    expect(Object.keys(create).sort()).toEqual(['displayName', 'email', 'password'])
    expect(create.displayName).toBe('デモ室長(スクールIE 船橋芝山校)')
    expect(create.email).toMatch(/^demo-demo-[0-9a-f]{8}@example\.com$/)
    expect(create.password.length).toBeGreaterThanOrEqual(24)
    expect(writes[0].headers.Authorization).toBe('Bearer TOKEN_SECRET')
    // commit の中身 = 作った UID とメール
    const commit = writes[1].body.writes
    expect(commit).toHaveLength(3)
    expect(commit[0].update.name).toBe(`${DOC_PREFIX}/workspaces/demo/members/NEWUID1`)
    expect(commit[0].update.fields.email.stringValue).toBe(create.email)
    const classroomId = commit[1].update.name.split('/').pop()
    expect(classroomId).toMatch(/^[A-Za-z0-9]{20}$/)
    expect(commit[2].update.name.split('/').pop()).toBe(classroomId)
    expect(commit[1].update.fields.managerUserId.stringValue).toBe('NEWUID1')
    expect(commit[2].update.fields.data).toEqual(toFirestoreValue(loadEmptyClassroomPayload()))
    // 戻り値・出力に UID・メール・パスワード・トークンを出さない
    expect(result.created.map((entry) => entry.name)).toEqual(['スクールIE 船橋芝山校', 'スクールIE 布佐校'])
    expect(result.created[0].classroomId).toBe(classroomId)
    expect(result.skipped).toEqual([])
    const serialized = `${output}\n${JSON.stringify(result)}`
    for (const secret of ['NEWUID1', 'NEWUID2', create.email, writes[2].body.email, create.password, writes[2].body.password, 'TOKEN_SECRET']) {
      expect(serialized).not.toContain(secret)
    }
    expect(output).toContain(classroomId)
    expect(output).toMatch(/作った 2 件/)
  })

  it('2 つの教室で別のメール・別のパスワード・別の教室 ID', async () => {
    const { calls } = await run(good)
    const creates = calls.filter((call) => call.url === `${AUTH}/accounts`).map((call) => call.body)
    expect(creates[0].email).not.toBe(creates[1].email)
    expect(creates[0].password).not.toBe(creates[1].password)
    const commits = calls.filter((call) => call.url === `${BASE}:commit`).map((call) => call.body.writes[1].update.name)
    expect(commits[0]).not.toBe(commits[1])
  })

  it('会社が無ければ何も書かずに中止', async () => {
    const { calls, error } = await run(good, { workspaceExists: false })
    expect(error?.message).toMatch(/存在しません/)
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('同じ名前の教室が既にあれば、その教室は作らず飛ばす(流し直しても二重にならない)', async () => {
    const { calls, error, result, output } = await run(good, { existingClassrooms: [{ id: 'EXISTING00000000000A', name: 'スクールIE 船橋芝山校' }] })
    expect(error).toBeNull()
    expect(calls.filter((call) => call.url === `${AUTH}/accounts`)).toHaveLength(1)
    expect(calls.filter((call) => call.url === `${BASE}:commit`)).toHaveLength(1)
    expect(result.skipped).toEqual([{ name: 'スクールIE 船橋芝山校', classroomId: 'EXISTING00000000000A' }])
    expect(result.created.map((entry) => entry.name)).toEqual(['スクールIE 布佐校'])
    expect(output).toMatch(/飛ばした 1 件/)
  })

  it('全部あれば何も書かない', async () => {
    const { calls, result } = await run(good, { existingClassrooms: [{ id: 'A1', name: 'スクールIE 船橋芝山校' }, { id: 'A2', name: ' スクールIE 布佐校 ' }] })
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
    expect(result.created).toEqual([])
  })

  it('commit が失敗したら、今作った Auth ユーザーだけを消して中止(UID は出さない)', async () => {
    const { calls, error, output } = await run(good, { commitStatus: 409 })
    expect(error).not.toBeNull()
    const nonGet = calls.filter((call) => call.method !== 'GET')
    expect(nonGet.map((call) => call.url)).toEqual([`${AUTH}/accounts`, `${BASE}:commit`, `${AUTH}/accounts:delete`])
    expect(nonGet[2].body).toEqual({ localId: 'NEWUID1' })
    expect(`${output}\n${error.message}`).not.toContain('NEWUID1')
    expect(`${output}\n${error.message}`).not.toContain(nonGet[0].body.email)
  })

  it('Auth の作成が失敗したら Firestore には書かない', async () => {
    const { calls, error } = await run(good, { createStatus: 400 })
    expect(error).not.toBeNull()
    expect(calls.filter((call) => call.url === `${BASE}:commit`)).toEqual([])
    expect(calls.filter((call) => call.url === `${AUTH}/accounts:delete`)).toEqual([])
  })

  it('--dry-run は GET だけ(Auth も作らない)', async () => {
    const { calls, output, result } = await run({ ...good, dryRun: true }, { existingClassrooms: [{ id: 'A1', name: 'スクールIE 布佐校' }] })
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
    expect(output).toMatch(/dry-run/)
    expect(output).toContain('スクールIE 船橋芝山校')
    expect(result.created).toEqual([])
  })
})

describe('ワークフロー deploy-company-hosting.yml の配線(setup=add-demo-classrooms)', () => {
  const yml = readFileSync(new URL('../.github/workflows/deploy-company-hosting.yml', import.meta.url), 'utf8')
  const step = yml.slice(yml.indexOf('- name: Add demo classrooms'), yml.indexOf('- name: Create Hosting site if missing'))

  it('選択肢と入力 classroom_names がある', () => {
    expect(yml).toMatch(/options:\n\s+- deploy-only\n\s+- create-company-and-deploy\n\s+- add-demo-classrooms\n/)
    expect(yml).toMatch(/\n {6}classroom_names:\n/)
  })

  it('step は add-demo-classrooms のときだけ・入力は env 経由・本番は --confirm', () => {
    expect(step).toContain("if: ${{ inputs.setup == 'add-demo-classrooms' }}")
    expect(step).toContain('node tools/provision-classrooms.mjs "$@"')
    expect(step).toContain('--classroom-name "$NAME"')
    expect(step).toContain('--confirm "$CONFIRM"')
    expect(step).toContain('echo "::add-mask::$FIRESTORE_ACCESS_TOKEN"')
    expect(step).toContain('CLASSROOM_NAMES: ${{ inputs.classroom_names }}')
    const run = step.slice(step.indexOf('run: |'), step.indexOf('env:'))
    expect(run).not.toContain('${{')
  })
})
