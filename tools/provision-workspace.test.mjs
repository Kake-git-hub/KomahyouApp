// 会社(workspace)新設ツールのガード(P-5/P-12・spec §6-2)。引数検査・文書の形・書き込み先ガードを固定する。
import { describe, expect, it } from 'vitest'
import { assertRequestAllowed, buildCopiedDeveloperMemberDocs, buildWorkspaceDocuments, parseArgs, provisionWorkspace, redactMemberIds, validateArgs } from './provision-workspace.mjs'

const good = parseArgs([
  '--project', 'komahyouapp-staging', '--workspace', 'demo', '--company-name', '株式会社デモ', '--brand-name', 'デモ塾',
  '--billing-recipient', '株式会社デモ 経理部', '--billing-email', 'keiri@demo.example.com', '--unit-price', '350',
  '--developer-uid', 'OWNER_UID', '--developer-email', 'Owner@Example.com', '--developer-name', 'オーナー',
])

describe('validateArgs', () => {
  it('staging・正しい引数なら合格(--confirm 不要)', () => {
    expect(validateArgs(good)).toEqual([])
  })

  it('--project / --workspace / --company-name / --developer-uid / --developer-email は必須', () => {
    const errors = validateArgs(parseArgs([]))
    expect(errors.join('\n')).toMatch(/--project/)
    expect(errors.join('\n')).toMatch(/--workspace/)
    expect(errors.join('\n')).toMatch(/--company-name/)
    expect(errors.join('\n')).toMatch(/--developer-uid/)
    expect(errors.join('\n')).toMatch(/--developer-email/)
  })

  it('main(既存運営会社)・命名規則違反は拒否(D-2)', () => {
    expect(validateArgs({ ...good, workspaceKey: 'main' }).join()).toMatch(/既存運営会社/)
    expect(validateArgs({ ...good, workspaceKey: 'Demo' }).join()).toMatch(/命名規則/)
    expect(validateArgs({ ...good, workspaceKey: 'ab' }).join()).toMatch(/命名規則/)
    expect(validateArgs({ ...good, workspaceKey: 'a'.repeat(17) }).join()).toMatch(/命名規則/)
    expect(validateArgs({ ...good, workspaceKey: 'de-mo' }).join()).toMatch(/命名規則/)
  })

  it('本番は --confirm <会社キー> が一致しないと拒否(--dry-run は除く)', () => {
    expect(validateArgs({ ...good, project: 'komahyouapp-prod' }).join()).toMatch(/--confirm/)
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', confirm: 'other' }).join()).toMatch(/--confirm/)
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', confirm: 'demo' })).toEqual([])
    expect(validateArgs({ ...good, project: 'komahyouapp-prod', dryRun: true })).toEqual([])
    expect(validateArgs({ ...good, project: 'other-project' }).join()).toMatch(/--project/)
  })

  it('メール形式・単価の形式を検査', () => {
    expect(validateArgs({ ...good, developerEmail: 'bad' }).join()).toMatch(/--developer-email/)
    expect(validateArgs({ ...good, developerUid: '../main' }).join()).toMatch(/--developer-uid/)
    expect(validateArgs({ ...good, developerUid: 'ok_Uid-1' })).toEqual([])
    expect(validateArgs({ ...good, billingEmail: 'bad' }).join()).toMatch(/--billing-email/)
    expect(validateArgs({ ...good, unitPrice: '-1' }).join()).toMatch(/--unit-price/)
    expect(validateArgs({ ...good, unitPrice: '3.5' }).join()).toMatch(/--unit-price/)
    expect(validateArgs({ ...good, unitPrice: '' })).toEqual([])
  })
})

describe('buildWorkspaceDocuments(棟の文書 = P-11 ①の形・developer 会員 = billingAllowed フラグ)', () => {
  it('会社名・ブランド名・請求先・標準単価を棟の文書に、オーナーを developer(billingAllowed:true)に', () => {
    const docs = buildWorkspaceDocuments(good, '2026-10-10T00:00:00.000Z')
    expect(docs.workspacePath).toBe('workspaces/demo')
    expect(docs.memberPath).toBe('workspaces/demo/members/OWNER_UID')
    expect(docs.workspaceDoc).toEqual({
      name: { stringValue: 'demo' },
      schemaVersion: { integerValue: '1' },
      companyName: { stringValue: '株式会社デモ' },
      brandName: { stringValue: 'デモ塾' },
      billing: { mapValue: { fields: {
        recipientName: { stringValue: '株式会社デモ 経理部' },
        recipientEmail: { stringValue: 'keiri@demo.example.com' },
        standardUnitPrice: { integerValue: '350' },
      } } },
      createdAt: { stringValue: '2026-10-10T00:00:00.000Z' },
      updatedAt: { timestampValue: '2026-10-10T00:00:00.000Z' },
      provisionedBy: { stringValue: 'tools/provision-workspace.mjs' },
    })
    expect(docs.memberDoc).toEqual({
      displayName: { stringValue: 'オーナー' },
      email: { stringValue: 'owner@example.com' },
      role: { stringValue: 'developer' },
      assignedClassroomId: { nullValue: null },
      billingAllowed: { booleanValue: true },
      updatedAt: { stringValue: '2026-10-10T00:00:00.000Z' },
    })
  })

  it('省略時の既定: 請求先名 = 会社名・請求先メール空・標準単価 300・表示名 = メール', () => {
    const docs = buildWorkspaceDocuments({ ...good, brandName: '', billingRecipient: '', billingEmail: '', unitPrice: '', developerName: '' })
    expect(docs.workspaceDoc.brandName).toEqual({ stringValue: '' })
    expect(docs.workspaceDoc.billing.mapValue.fields.recipientName).toEqual({ stringValue: '株式会社デモ' })
    expect(docs.workspaceDoc.billing.mapValue.fields.recipientEmail).toEqual({ stringValue: '' })
    expect(docs.workspaceDoc.billing.mapValue.fields.standardUnitPrice).toEqual({ integerValue: '300' })
    expect(docs.memberDoc.displayName).toEqual({ stringValue: 'owner@example.com' })
  })
})

describe('assertRequestAllowed(指定した新キー以外へ書けないガード・spec §6-2)', () => {
  const guard = { projectId: 'komahyouapp-staging', workspaceKey: 'demo', developerUid: 'OWNER_UID' }
  const base = 'https://firestore.googleapis.com/v1/projects/komahyouapp-staging/databases/(default)/documents'

  it('棟の文書と会員文書への create-only PATCH と GET だけ許す', () => {
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/demo?currentDocument.exists=false`, ...guard })).not.toThrow()
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/demo/members/OWNER_UID?currentDocument.exists=false`, ...guard })).not.toThrow()
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base}/workspaces/demo`, ...guard })).not.toThrow()
  })

  it('main・他社・教室・別 UID・別プロジェクト・上書き(前提なし)・DELETE/POST は拒否', () => {
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/main?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/other?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/demo/classrooms/x?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/demo/members/OTHER?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base.replace('komahyouapp-staging', 'komahyouapp-prod')}/workspaces/demo?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base}/workspaces/demo`, ...guard })).toThrow(/create-only/)
    expect(() => assertRequestAllowed({ method: 'DELETE', url: `${base}/workspaces/demo`, ...guard })).toThrow(/メソッド/)
    expect(() => assertRequestAllowed({ method: 'POST', url: `${base}/workspaces/demo:commit`, ...guard })).toThrow(/メソッド/)
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base}/workspaces/main`, ...guard })).toThrow(/拒否/)
  })
})

// ---- 既存の会社の開発者を写す入口(--developers-from・2026-12-12 計画 plan-2026-12-12-second-company-staging-rehearsal Task 1) ----
// 公開リポジトリ: テストの値は作り物(dev-uid-1・a@example.com)だけ。
const base2 = 'https://firestore.googleapis.com/v1/projects/komahyouapp-staging/databases/(default)/documents'
const fromMain = parseArgs([
  '--project', 'komahyouapp-staging', '--workspace', 'demo', '--company-name', '株式会社デモ', '--developers-from', 'main',
])
const sourceMembers = [
  { name: 'projects/komahyouapp-staging/databases/(default)/documents/workspaces/main/members/dev-uid-1', fields: {
    displayName: { stringValue: '開発者A' }, email: { stringValue: 'A@Example.com' }, role: { stringValue: 'developer' },
    billingAllowed: { booleanValue: true }, assignedClassroomId: { stringValue: 'room1' }, secretNote: { stringValue: 'x' },
  } },
  { name: 'projects/komahyouapp-staging/databases/(default)/documents/workspaces/main/members/dev-uid-2', fields: {
    email: { stringValue: 'b@example.com' }, role: { stringValue: 'developer' }, billingAllowed: { stringValue: 'true' },
  } },
  { name: 'projects/komahyouapp-staging/databases/(default)/documents/workspaces/main/members/mgr-uid-1', fields: {
    displayName: { stringValue: '室長A' }, email: { stringValue: 'm@example.com' }, role: { stringValue: 'manager' },
  } },
]

describe('validateArgs(--developers-from)', () => {
  it('--developers-from main だけなら合格(--developer-uid / --developer-email 不要)', () => {
    expect(validateArgs(fromMain)).toEqual([])
    expect(validateArgs({ ...fromMain, developersFrom: 'abc123' })).toEqual([])
  })

  it('--developer-uid / --developer-email / --developer-name との同時指定はエラー', () => {
    expect(validateArgs({ ...fromMain, developerUid: 'dev-uid-1' }).join()).toMatch(/同時/)
    expect(validateArgs({ ...fromMain, developerEmail: 'a@example.com' }).join()).toMatch(/同時/)
    expect(validateArgs({ ...fromMain, developerName: '開発者A' }).join()).toMatch(/同時/)
  })

  it('どちらも無いのはエラー', () => {
    const errors = validateArgs({ ...fromMain, developersFrom: '' }).join('\n')
    expect(errors).toMatch(/--developer-uid/)
    expect(errors).toMatch(/--developers-from/)
  })

  it('写し元 = 新キー・命名規則違反は拒否', () => {
    expect(validateArgs({ ...fromMain, developersFrom: 'demo' }).join()).toMatch(/--developers-from/)
    expect(validateArgs({ ...fromMain, developersFrom: 'Main' }).join()).toMatch(/--developers-from/)
    expect(validateArgs({ ...fromMain, developersFrom: '../x' }).join()).toMatch(/--developers-from/)
  })
})

describe('buildCopiedDeveloperMemberDocs(写し元の developer だけを決まった項目で写す)', () => {
  it('developer だけ選び、displayName・email(小文字)・role・assignedClassroomId:null・billingAllowed・updatedAt だけ写す', () => {
    const docs = buildCopiedDeveloperMemberDocs(sourceMembers, '2026-12-12T00:00:00.000Z')
    expect(docs.map((doc) => doc.uid)).toEqual(['dev-uid-1', 'dev-uid-2'])
    expect(docs[0].memberDoc).toEqual({
      displayName: { stringValue: '開発者A' },
      email: { stringValue: 'a@example.com' },
      role: { stringValue: 'developer' },
      assignedClassroomId: { nullValue: null },
      billingAllowed: { booleanValue: true },
      updatedAt: { stringValue: '2026-12-12T00:00:00.000Z' },
    })
    // 表示名が無ければ空文字・billingAllowed は boolean の true のときだけ true
    expect(docs[1].memberDoc.displayName).toEqual({ stringValue: '' })
    expect(docs[1].memberDoc.billingAllowed).toEqual({ booleanValue: false })
  })

  it('developer が 0 人なら例外(何も書かずに中止)', () => {
    expect(() => buildCopiedDeveloperMemberDocs([sourceMembers[2]], 'now')).toThrow(/0 人/)
    expect(() => buildCopiedDeveloperMemberDocs([], 'now')).toThrow(/0 人/)
  })

  it('UID が形式に合わない会員が 1 人でも居たら例外(UID は文言に出さない)', () => {
    const bad = { ...sourceMembers[0], name: 'projects/p/databases/(default)/documents/workspaces/main/members/bad%2Fuid' }
    let message = ''
    try { buildCopiedDeveloperMemberDocs([...sourceMembers, bad], 'now') } catch (error) { message = error.message }
    expect(message).toMatch(/形式/)
    expect(message).not.toMatch(/bad/)
  })
})

describe('assertRequestAllowed(--developers-from のときだけ写し元の会員一覧 GET を許す)', () => {
  const guard = { projectId: 'komahyouapp-staging', workspaceKey: 'demo', developersFrom: 'main', copiedDeveloperUids: ['dev-uid-1', 'dev-uid-2'] }

  it('写し元の会員一覧 GET(クエリ付き可)は許す', () => {
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/members`, ...guard })).not.toThrow()
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/members?pageSize=300&pageToken=abc`, ...guard })).not.toThrow()
  })

  it('写し元の個別文書・棟の文書・ほかのパスの GET は拒否', () => {
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/members/dev-uid-1`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/classrooms`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/other/members`, ...guard })).toThrow(/拒否/)
  })

  it('写し元への PATCH は拒否', () => {
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/main/members?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/main/members/dev-uid-1?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
  })

  it('写し元から選んだ UID への create-only PATCH は許し、集合に無い UID は拒否', () => {
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/demo?currentDocument.exists=false`, ...guard })).not.toThrow()
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/demo/members/dev-uid-2?currentDocument.exists=false`, ...guard })).not.toThrow()
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/demo/members/mgr-uid-1?currentDocument.exists=false`, ...guard })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/demo/members/dev-uid-2`, ...guard })).toThrow(/create-only/)
  })

  it('developersFrom 無しでは写し元の会員一覧 GET も拒否', () => {
    const plain = { projectId: 'komahyouapp-staging', workspaceKey: 'demo', developerUid: 'OWNER_UID' }
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/members`, ...plain })).toThrow(/拒否/)
    expect(() => assertRequestAllowed({ method: 'GET', url: `${base2}/workspaces/main/members?pageSize=300`, ...plain })).toThrow(/拒否/)
  })

  it('拒否の文言に会員の UID を出さない', () => {
    let message = ''
    try { assertRequestAllowed({ method: 'PATCH', url: `${base2}/workspaces/demo/members/mgr-uid-1?currentDocument.exists=false`, ...guard }) } catch (error) { message = error.message }
    expect(message).toMatch(/拒否/)
    expect(message).not.toMatch(/mgr-uid-1/)
    expect(redactMemberIds(`${base2}/workspaces/main/members/dev-uid-1?x=1`)).toBe(`${base2}/workspaces/main/members/<伏せ字>?x=1`)
    expect(redactMemberIds(`${base2}/workspaces/main/members?pageSize=300`)).toBe(`${base2}/workspaces/main/members?pageSize=300`)
  })
})

describe('provisionWorkspace(--developers-from の通し・偽の fetch)', () => {
  function makeFetch({ pages = [{ documents: sourceMembers }], workspaceExists = false, failMemberWrite = false } = {}) {
    const calls = []
    let pageIndex = 0
    const fetchImpl = async (url, init) => {
      calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined })
      const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) })
      if (init.method === 'GET' && url.includes('/workspaces/main/members')) return json(200, pages[pageIndex++] ?? {})
      if (init.method === 'GET' && url.split('?')[0] === `${base2}/workspaces/demo`) {
        const created = calls.some((c) => c.method === 'PATCH' && c.url.startsWith(`${base2}/workspaces/demo?`))
        return (workspaceExists || created) ? json(200, { fields: { companyName: { stringValue: '株式会社デモ' } } }) : json(404, {})
      }
      if (init.method === 'PATCH' && url.includes('/members/') && failMemberWrite) {
        return json(409, { error: { message: `Document already exists: ${url.split('?')[0].replace(base2, 'projects/p/databases/(default)/documents')}` } })
      }
      if (init.method === 'PATCH') return json(200, {})
      return json(404, {})
    }
    return { fetchImpl, calls }
  }

  it('写し元を読んで(続きのページも)、棟の文書 → 開発者を 1 人ずつ create-only で作り、出力に UID・メールが出ない', async () => {
    const { fetchImpl, calls } = makeFetch({ pages: [{ documents: sourceMembers.slice(0, 1), nextPageToken: 'tok2' }, { documents: sourceMembers.slice(1) }] })
    const logs = []
    await provisionWorkspace(fromMain, { fetchImpl, token: 't', log: (line) => logs.push(line), nowIso: '2026-12-12T00:00:00.000Z' })
    const listCalls = calls.filter((c) => c.url.includes('/workspaces/main/members'))
    expect(listCalls.map((c) => c.url)).toEqual([
      `${base2}/workspaces/main/members?pageSize=300`,
      `${base2}/workspaces/main/members?pageSize=300&pageToken=tok2`,
    ])
    const writes = calls.filter((c) => c.method === 'PATCH').map((c) => c.url)
    expect(writes).toEqual([
      `${base2}/workspaces/demo?currentDocument.exists=false`,
      `${base2}/workspaces/demo/members/dev-uid-1?currentDocument.exists=false`,
      `${base2}/workspaces/demo/members/dev-uid-2?currentDocument.exists=false`,
    ])
    const output = logs.join('\n')
    expect(output).toMatch(/main の開発者を写す/)
    expect(output).toMatch(/開発者 2 人を登録/)
    for (const secret of ['dev-uid-1', 'dev-uid-2', 'mgr-uid-1', 'a@example.com', 'A@Example.com', 'b@example.com', '開発者A']) {
      expect(output).not.toContain(secret)
    }
  })

  it('写し元に developer が 0 人なら何も書かずに中止', async () => {
    const { fetchImpl, calls } = makeFetch({ pages: [{ documents: [sourceMembers[2]] }] })
    await expect(provisionWorkspace(fromMain, { fetchImpl, token: 't', log: () => {} })).rejects.toThrow(/0 人/)
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([])
  })

  it('棟の文書が既にあれば何も書かずに中止', async () => {
    const { fetchImpl, calls } = makeFetch({ workspaceExists: true })
    await expect(provisionWorkspace(fromMain, { fetchImpl, token: 't', log: () => {} })).rejects.toThrow(/既に存在/)
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([])
  })

  it('HTTP エラー文に会員の UID を出さない', async () => {
    const { fetchImpl } = makeFetch({ failMemberWrite: true })
    let message = ''
    try { await provisionWorkspace(fromMain, { fetchImpl, token: 't', log: () => {} }) } catch (error) { message = error.message }
    expect(message).toMatch(/409/)
    expect(message).toContain('members/<伏せ字>')
    expect(message).not.toContain('dev-uid-1')
  })

  it('--dry-run は何も読まず書かない', async () => {
    const { fetchImpl, calls } = makeFetch()
    const logs = []
    await provisionWorkspace({ ...fromMain, dryRun: true }, { fetchImpl, token: 't', log: (line) => logs.push(line) })
    expect(calls).toEqual([])
    expect(logs.join('\n')).toMatch(/main の開発者を写す/)
  })

  it('従来の --developer-uid 入口も同じ関数で棟の文書 → 会員文書の順に作る', async () => {
    const { fetchImpl, calls } = makeFetch()
    await provisionWorkspace(good, { fetchImpl, token: 't', log: () => {} })
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.url)).toEqual([
      `${base2}/workspaces/demo?currentDocument.exists=false`,
      `${base2}/workspaces/demo/members/OWNER_UID?currentDocument.exists=false`,
    ])
    expect(calls.some((c) => c.url.includes('/workspaces/main'))).toBe(false)
  })
})
