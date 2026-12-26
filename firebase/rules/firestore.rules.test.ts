// Firestore セキュリティルールの分離保証テスト(層2: 本番critical)。
// 2026-06-06 の教室クロス汚染インシデント級を「ルールが弾く」ことをエミュレータで検証する。
// 実行: `npm run test:rules`(firestore エミュレータを起動して走らせる)。毎push ゲートには含めない。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where } from 'firebase/firestore'

const WORKSPACE = 'main'
// 複数会社展開(Phase 0 / T0-3): 会社 = workspace。2 社目をわざと用意し、**同じ教室 ID 'A'** を持たせて
// 「教室 ID が偶然一致しても会社の壁を越えられない」ことを検証する。
const OTHER_WORKSPACE = 'other'
let testEnv: RulesTestEnvironment

// 開発者(billing対象メール) / 教室A担当マネージャー / 教室B担当マネージャー
const DEV = 'dev-uid'
const MGR_A = 'mgrA-uid'
const MGR_B = 'mgrB-uid'
// 2 社目(other)の開発者・室長(担当は other 側の教室 A)
const DEV_OTHER = 'devO-uid'
// P-11 ④ 第 1 段: 固定メールではないが会員文書に billingAllowed:true を持つ developer(2 社目の請求担当の形)・フラグ false の developer。
const DEV_FLAGGED = 'devF-uid'
const DEV_UNFLAGGED = 'devU-uid'
const MGR_OTHER = 'mgrO-uid'
// 保護者向け固定QR(docs/spec-parent-portal.md §B-1)のトークン(32 文字・[A-Za-z0-9_-])。
const PORTAL_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345'

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-komahyou-rules',
    firestore: {
      rules: readFileSync(resolve('firebase/firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  })
})

afterAll(async () => {
  await testEnv.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  // ルール迂回でメンバー台帳と教室ドキュメントを用意する。
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, `workspaces/${WORKSPACE}/members/${DEV}`), { role: 'developer', email: 'bkkdmzn@gmail.com' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/members/${MGR_A}`), { role: 'manager', assignedClassroomId: 'A', email: 'a@example.com' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/members/${DEV_FLAGGED}`), { role: 'developer', email: 'flagged@example.com', billingAllowed: true })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/members/${DEV_UNFLAGGED}`), { role: 'developer', email: 'unflagged@example.com', billingAllowed: false })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/members/${MGR_B}`), { role: 'manager', assignedClassroomId: 'B', email: 'b@example.com' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classrooms/A`), { name: '教室A' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classrooms/B`), { name: '教室B' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 1 })
    // 週単位の分割保存(spec-save-restore §9-8): 教室 A/B と他社 A に部品を 1 件ずつ(CF が書く想定)。
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/A/snapshotParts/core~-~v1~x`), { classroomId: 'A', kind: 'core', key: '-', hash: 'h', encoding: 'gzip-base64', compressedData: 'H4sI' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/B/snapshotParts/core~-~v1~x`), { classroomId: 'B', kind: 'core', key: '-', hash: 'h', encoding: 'gzip-base64', compressedData: 'H4sI' })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A/snapshotParts/core~-~v1~x`), { classroomId: 'A', kind: 'core', key: '-', hash: 'h', encoding: 'gzip-base64', compressedData: 'H4sI' })
    // 保護者向け固定QR: 教室 A/B に未読の連絡を 1 件ずつ、トークン・索引・回数制限カウンタを 1 件ずつ(すべて CF が書く想定)。
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages/m-A`), { classroomId: 'A', studentId: 's1', body: 'A', notifiedAt: null, createdAt: '2026-09-13T00:00:00.000Z' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/B/parentMessages/m-B`), { classroomId: 'B', studentId: 's9', body: 'B', notifiedAt: null, createdAt: '2026-09-13T00:00:00.000Z' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/A/parentPortalRateLimits/classroom__2026-09-13T10`), { count: 1, createdAt: '2026-09-13T01:00:00.000Z', updatedAt: '2026-09-13T01:00:00.000Z' })
    // 「質問・要望」への回答(spec-developer-report §G-5): 教室 A/B に未読の回答を 1 件ずつ(CF が書く想定)。
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers/r-A`), { reportId: 'r-A', classroomId: 'A', category: 'question', questionNote: 'A?', answer: 'A!', answeredAt: '2026-09-28T00:00:00.000Z', readAt: null, unreadAnswer: true, reportedAt: '2026-09-27T00:00:00.000Z' })
    await setDoc(doc(db, `workspaces/${WORKSPACE}/classroomSnapshots/B/reportAnswers/r-B`), { reportId: 'r-B', classroomId: 'B', category: 'question', questionNote: 'B?', answer: 'B!', answeredAt: '2026-09-28T00:00:00.000Z', readAt: null, unreadAnswer: true, reportedAt: '2026-09-27T00:00:00.000Z' })
    await setDoc(doc(db, `studentPortalTokens/${PORTAL_TOKEN}`), { workspaceKey: WORKSPACE, classroomId: 'A', studentId: 's1', createdAt: '2026-09-13T00:00:00.000Z', createdByUid: MGR_A, revokedAt: null })
    await setDoc(doc(db, `studentPortalTokenOwners/A__s1`), { workspaceKey: WORKSPACE, classroomId: 'A', studentId: 's1', token: PORTAL_TOKEN, updatedAt: '2026-09-13T00:00:00.000Z' })
    // 2 社目(other)。教室 ID は main とわざと同じ 'A'(会社が違えば別物であることを確かめる)。
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}`), { name: OTHER_WORKSPACE, schemaVersion: 1 })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/members/${DEV_OTHER}`), { role: 'developer', email: 'dev@other.example.com' })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/members/${MGR_OTHER}`), { role: 'manager', assignedClassroomId: 'A', email: 'mgr@other.example.com' })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/classrooms/A`), { name: '他社の教室A' })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A`), { version: 1 })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A/parentMessages/m-O`), { classroomId: 'A', studentId: 's1', body: 'O', notifiedAt: null, createdAt: '2026-09-13T00:00:00.000Z' })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/billingMonths/2026-06`), { total: 1 })
    await setDoc(doc(db, `workspaces/${OTHER_WORKSPACE}/studentCountLedger/2026-06-15`), { studentCountTotal: 1 })
  })
})

const dbFor = (uid: string, email: string) => testEnv.authenticatedContext(uid, { email }).firestore()
const mgrAdb = () => dbFor(MGR_A, 'a@example.com')
const mgrBdb = () => dbFor(MGR_B, 'b@example.com')
const devdb = () => dbFor(DEV, 'bkkdmzn@gmail.com')
const otherDevdb = () => dbFor(DEV_OTHER, 'dev@other.example.com')
const otherMgrdb = () => dbFor(MGR_OTHER, 'mgr@other.example.com')
const anondb = () => testEnv.unauthenticatedContext().firestore()

describe('Firestore rules: 教室アクセスの分離', () => {
  it('マネージャーは自分の担当教室を読める', async () => {
    await assertSucceeds(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classrooms/A`)))
  })

  it('マネージャーは担当外の教室を読めない(クロス汚染の入口を塞ぐ)', async () => {
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classrooms/B`)))
  })

  it('開発者は任意の教室を読める', async () => {
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/classrooms/B`)))
  })

  it('未参加ユーザーは教室を読めない', async () => {
    const outsider = testEnv.authenticatedContext('outsider-uid', { email: 'x@example.com' }).firestore()
    await assertFails(getDoc(doc(outsider, `workspaces/${WORKSPACE}/classrooms/A`)))
  })
})

describe('Firestore rules: 保存の裏口を塞ぐ(直書きは開発者のみ)', () => {
  it('マネージャーは自教室でも classroomSnapshots を直書きできない(CF経由のみ)', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 2 }))
  })

  it('マネージャーは担当外教室の classroomSnapshots を直書きできない', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/B`), { version: 2 }))
  })

  it('開発者は classroomSnapshots を直書きできる(教室作成の初期化用)', async () => {
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 2 }))
  })

  it('マネージャーは classrooms/classroomSettings を直書きできない', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classrooms/A`), { name: 'x' }))
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSettings/A`), { foo: 1 }))
  })
})

describe('Firestore rules: members(権限台帳)の保護', () => {
  it('マネージャーは自分の member doc を読めるが他人のは読めない', async () => {
    await assertSucceeds(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/members/${MGR_A}`)))
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/members/${MGR_B}`)))
  })

  it('マネージャーは member doc を書き換えられない(権限昇格を防ぐ)', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/members/${MGR_A}`), { role: 'developer', email: 'a@example.com' }))
  })

  it('開発者は member doc を読み書きできる', async () => {
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/members/${MGR_B}`)))
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/members/${MGR_A}`), { role: 'manager', assignedClassroomId: 'A', email: 'a@example.com' }))
  })
})

describe('Firestore rules: billing は billing開発者のみ', () => {
  it('billing対象メールの開発者は billingMonths を読める', async () => {
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/billingMonths/2026-06`)))
  })

  it('マネージャーは billingMonths を読めない', async () => {
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/billingMonths/2026-06`)))
  })

  // P-11 ④ 第 1 段(2026-10-10): 会員文書の billingAllowed フラグでも許可する(メール固定はそのまま残す = 両経路が緑)。
  it('固定メールでなくても billingAllowed:true の developer は billingMonths と台帳を読める(フラグ経路)', async () => {
    const flagged = dbFor(DEV_FLAGGED, 'flagged@example.com')
    await assertSucceeds(getDoc(doc(flagged, `workspaces/${WORKSPACE}/billingMonths/2026-06`)))
    await assertSucceeds(setDoc(doc(flagged, `workspaces/${WORKSPACE}/billingMonths/2026-06`), { total: 1 }))
    await assertSucceeds(getDoc(doc(flagged, `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15`)))
  })

  it('billingAllowed:false(または無し)で固定メールでもない developer は読めない', async () => {
    const unflagged = dbFor(DEV_UNFLAGGED, 'unflagged@example.com')
    await assertFails(getDoc(doc(unflagged, `workspaces/${WORKSPACE}/billingMonths/2026-06`)))
    await assertFails(getDoc(doc(unflagged, `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15`)))
  })

  it('固定メールの developer はフラグ無しでも従来どおり読める(第 1 段ではメール固定を残す)', async () => {
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/billingMonths/2026-06`)))
  })

  // レビュー所見(2026-10-10): members は developer なら書けるので、許可外の developer が自分に billingAllowed:true を
  // 書けると請求の制限が外れる。フラグを変えられるのは請求許可者だけ。
  it('許可の無い developer は自分(や他人)の会員文書に billingAllowed:true を書けない', async () => {
    const unflagged = dbFor(DEV_UNFLAGGED, 'unflagged@example.com')
    await assertFails(updateDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/${DEV_UNFLAGGED}`), { billingAllowed: true }))
    await assertFails(setDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/${DEV_UNFLAGGED}`), { role: 'developer', email: 'unflagged@example.com', billingAllowed: true }))
    await assertFails(setDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/new-dev`), { role: 'developer', email: 'n@example.com', billingAllowed: true }))
  })

  it('許可の無い developer でもフラグを変えない会員文書の書き込み(室長発行・表示名変更)は従来どおりできる', async () => {
    const unflagged = dbFor(DEV_UNFLAGGED, 'unflagged@example.com')
    await assertSucceeds(updateDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/${MGR_A}`), { displayName: '改名' }))
    await assertSucceeds(setDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/new-mgr`), { role: 'manager', assignedClassroomId: 'A', email: 'n@example.com' }))
    // false → false(フラグ据え置き)も可。
    await assertSucceeds(updateDoc(doc(unflagged, `workspaces/${WORKSPACE}/members/${DEV_UNFLAGGED}`), { billingAllowed: false, displayName: 'x' }))
  })

  // 2026-10-10: 合算請求先名・合算に含めない教室は棟の文書の billing に保存する。変えられるのは請求許可者だけ。
  it('請求許可者は棟の文書の billing(合算請求先名・除外教室)を merge 保存できる', async () => {
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}`), { billing: { recipientName: '株式会社アーチ', excludedClassroomIds: ['A'] } }, { merge: true }))
    const flagged = dbFor(DEV_FLAGGED, 'flagged@example.com')
    await assertSucceeds(setDoc(doc(flagged, `workspaces/${WORKSPACE}`), { billing: { excludedClassroomIds: [] } }, { merge: true }))
  })

  it('許可の無い developer は棟の文書の billing を変えられないが、billing に触れない merge(教室追加時の name/updatedAt)は従来どおりできる', async () => {
    const unflagged = dbFor(DEV_UNFLAGGED, 'unflagged@example.com')
    await assertFails(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { billing: { recipientName: '乗っ取り' } }, { merge: true }))
    await assertSucceeds(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { name: WORKSPACE, schemaVersion: 1, updatedAt: '2026-10-10T00:00:00.000Z' }, { merge: true }))
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}`), { billing: { recipientName: '正規' } }, { merge: true }))
    await assertFails(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { billing: { recipientName: '正規', excludedClassroomIds: ['B'] } }, { merge: true }))
    await assertSucceeds(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { updatedAt: '2026-10-11T00:00:00.000Z' }, { merge: true }))
  })

  // 2026-10-10: 会社名(棟の文書の最上位 companyName)も請求画面から編集する。変えられるのは請求許可者だけ。
  it('会社名 companyName を変えられるのは請求許可者だけ', async () => {
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}`), { companyName: '株式会社アーチ' }, { merge: true }))
    const unflagged = dbFor(DEV_UNFLAGGED, 'unflagged@example.com')
    await assertFails(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { companyName: '乗っ取り' }, { merge: true }))
    // 会社名に触れない merge は従来どおり。
    await assertSucceeds(setDoc(doc(unflagged, `workspaces/${WORKSPACE}`), { updatedAt: '2026-10-12T00:00:00.000Z' }, { merge: true }))
  })

  it('室長は棟の文書を書けない(従来どおり)', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}`), { billing: { recipientName: 'x' } }, { merge: true }))
  })

  it('請求許可者(固定メール / フラグ)は会員文書に billingAllowed を立てられる・外せる', async () => {
    await assertSucceeds(updateDoc(doc(devdb(), `workspaces/${WORKSPACE}/members/${DEV_UNFLAGGED}`), { billingAllowed: true }))
    const flagged = dbFor(DEV_FLAGGED, 'flagged@example.com')
    await assertSucceeds(updateDoc(doc(flagged, `workspaces/${WORKSPACE}/members/${DEV_FLAGGED}`), { billingAllowed: false }))
  })
})

// 在籍生徒数の恒久記録(台帳)。請求の根拠なので、クライアントからは**読めるだけ**。
// 書き込みは Cloud Function の Admin SDK 経由のみ(ルールを迂回する)。
describe('Firestore rules: studentCountLedger は読み取り専用', () => {
  it('billing対象メールの開発者は台帳を読める', async () => {
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15`)))
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15/classrooms/A`)))
  })

  it('マネージャーは台帳を読めない', async () => {
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15`)))
  })

  it('billing開発者でも台帳へは書き込めない(恒久記録を画面操作で動かさない)', async () => {
    await assertFails(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15`), { studentCountTotal: 999 }))
    await assertFails(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/studentCountLedger/2026-06-15/classrooms/A`), { studentCount: 999 }))
  })
})

// 保護者向け固定QR(docs/spec-parent-portal.md §B-1 / §E-2・受け入れ条件 K-2 / K-5)。
// 連絡(parentMessages)は自教室のみ read・write は全員不可。トークン・索引・回数制限カウンタは開発者でも read/write 不可。
describe('Firestore rules: 保護者向け固定QR(parentMessages は自教室のみ read・書き込みは CF のみ)', () => {
  const messageA = () => `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages/m-A`
  const messageB = () => `workspaces/${WORKSPACE}/classroomSnapshots/B/parentMessages/m-B`

  it('室長(mgrA)は自教室 A の連絡を読める(通知モーダルの購読)', async () => {
    await assertSucceeds(getDoc(doc(mgrAdb(), messageA())))
  })

  it('室長(mgrA)は未読(notifiedAt == null)の一覧クエリを自教室で実行できる(クライアントの購読と同じ形)', async () => {
    const unread = query(collection(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages`), where('notifiedAt', '==', null))
    await assertSucceeds(getDocs(unread))
  })

  it('室長(mgrB)は教室 A の連絡を読めない(他教室の連絡は購読しない = 教室分離)', async () => {
    await assertFails(getDoc(doc(mgrBdb(), messageA())))
    const unreadOfA = query(collection(mgrBdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages`), where('notifiedAt', '==', null))
    await assertFails(getDocs(unreadOfA))
  })

  it('開発者は任意の教室の連絡を読める', async () => {
    await assertSucceeds(getDoc(doc(devdb(), messageB())))
  })

  it('未認証は連絡を読めない(保護者ページは Firestore を直読みしない)', async () => {
    await assertFails(getDoc(doc(anondb(), messageA())))
  })

  it('連絡は誰も書けない(作成・既読化・削除は Cloud Function のみ)', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages/m-new`), { body: 'x', notifiedAt: null }))
    await assertFails(updateDoc(doc(mgrAdb(), messageA()), { notifiedAt: '2026-09-13T01:00:00.000Z' }))
    await assertFails(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages/m-new`), { body: 'x', notifiedAt: null }))
    await assertFails(updateDoc(doc(devdb(), messageA()), { notifiedAt: '2026-09-13T01:00:00.000Z' }))
    await assertFails(setDoc(doc(anondb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/parentMessages/m-new`), { body: 'x' }))
  })

  it('reportAnswers(質問・要望への回答)は自教室の室長だけ読める・他教室は読めない・書き込みは CF のみ(spec-developer-report §I-5)', async () => {
    const answerA = `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers/r-A`
    const answerB = `workspaces/${WORKSPACE}/classroomSnapshots/B/reportAnswers/r-B`
    await assertSucceeds(getDoc(doc(mgrAdb(), answerA)))
    // クライアントの購読と同じ形(reportedAt 降順・件数制限。where は使わない)＋将来の未読等値クエリ
    await assertSucceeds(getDocs(query(collection(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers`), orderBy('reportedAt', 'desc'), limit(100))))
    await assertSucceeds(getDocs(query(collection(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers`), where('unreadAnswer', '==', true))))
    await assertFails(getDoc(doc(mgrAdb(), answerB)))
    await assertFails(getDocs(query(collection(mgrBdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers`), where('unreadAnswer', '==', true))))
    await assertSucceeds(getDoc(doc(devdb(), answerB)))
    await assertFails(getDoc(doc(anondb(), answerA)))
    // 既読化・回答・作成はすべて CF 経由(誰も直接書けない)
    await assertFails(updateDoc(doc(mgrAdb(), answerA), { readAt: '2026-09-28T01:00:00.000Z', unreadAnswer: false }))
    await assertFails(updateDoc(doc(devdb(), answerA), { answer: '書き換え' }))
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers/r-new`), { answer: 'x' }))
    await assertFails(setDoc(doc(anondb(), `workspaces/${WORKSPACE}/classroomSnapshots/A/reportAnswers/r-new`), { answer: 'x' }))
  })

  it('studentPortalTokens は開発者・室長・未認証のいずれも read/write 不可(権威は CF のみ・公開 read 文書を作らない)', async () => {
    for (const db of [devdb(), mgrAdb(), anondb()]) {
      await assertFails(getDoc(doc(db, `studentPortalTokens/${PORTAL_TOKEN}`)))
      await assertFails(setDoc(doc(db, `studentPortalTokens/${PORTAL_TOKEN}`), { revokedAt: null }))
      await assertFails(setDoc(doc(db, `studentPortalTokens/${'x'.repeat(32)}`), { workspaceKey: WORKSPACE, classroomId: 'A', studentId: 's1', revokedAt: null }))
    }
  })

  it('studentPortalTokenOwners(索引)は開発者でも read/write 不可', async () => {
    for (const db of [devdb(), mgrAdb(), anondb()]) {
      await assertFails(getDoc(doc(db, 'studentPortalTokenOwners/A__s1')))
      await assertFails(setDoc(doc(db, 'studentPortalTokenOwners/A__s1'), { token: 'y'.repeat(32) }))
    }
  })

  it('parentPortalRateLimits(回数制限カウンタ)は開発者でも read/write 不可', async () => {
    const path = `workspaces/${WORKSPACE}/classroomSnapshots/A/parentPortalRateLimits/classroom__2026-09-13T10`
    for (const db of [devdb(), mgrAdb(), anondb()]) {
      await assertFails(getDoc(doc(db, path)))
      await assertFails(setDoc(doc(db, path), { count: 0 }))
    }
  })
})

// 複数会社展開(docs/plan-2026-09-15-multi-company-architecture.md §6 / Phase 0 T0-3)。
// 会社 = workspaces/{key}。DB は分けないので「会社の壁」はルールとメンバー台帳だけが担保する。
// ★ ある会社の開発者は、別会社では**ただの他人**でなければならない(開発者権限は会社の中だけ)。
// ★ 教室 ID は会社を跨いで衝突しうる(ここでは両社に教室 'A' がある)。ID 一致で通らないことを固定する。
// 週単位の分割保存の部品(docs/spec-save-restore.md §9-8 の 1〜7・2026-10-27)。
describe('Firestore rules: snapshotParts(分割保存の部品)は教室メンバー read のみ・書き込みは CF だけ', () => {
  const partA = () => `workspaces/${WORKSPACE}/classroomSnapshots/A/snapshotParts/core~-~v1~x`
  const partB = () => `workspaces/${WORKSPACE}/classroomSnapshots/B/snapshotParts/core~-~v1~x`
  const newPartA = () => `workspaces/${WORKSPACE}/classroomSnapshots/A/snapshotParts/core~-~v2~y`
  const partBody = { classroomId: 'A', kind: 'core', key: '-', hash: 'h2', encoding: 'gzip-base64', compressedData: 'H4sI' }

  it('1. 室長は自教室の snapshotParts を読める(getDoc・クライアントの組み立て)', async () => {
    await assertSucceeds(getDoc(doc(mgrAdb(), partA())))
  })

  it('2. 室長は担当外教室の snapshotParts を読めない(教室分離・INV-08)', async () => {
    await assertFails(getDoc(doc(mgrAdb(), partB())))
    await assertFails(getDoc(doc(mgrBdb(), partA())))
  })

  it('3. 室長は自教室でも snapshotParts を作成・更新・削除できない(保存は CF 一本・K-1)', async () => {
    await assertFails(setDoc(doc(mgrAdb(), newPartA()), partBody))
    await assertFails(updateDoc(doc(mgrAdb(), partA()), { hash: 'tampered' }))
    await assertFails(deleteDoc(doc(mgrAdb(), partA())))
  })

  it('4. 開発者は任意の教室の snapshotParts を読めるが、作成・更新・削除はできない(開発者も直書き不可)', async () => {
    await assertSucceeds(getDoc(doc(devdb(), partA())))
    await assertSucceeds(getDoc(doc(devdb(), partB())))
    await assertFails(setDoc(doc(devdb(), newPartA()), partBody))
    await assertFails(updateDoc(doc(devdb(), partA()), { hash: 'tampered' }))
    await assertFails(deleteDoc(doc(devdb(), partA())))
  })

  it('5. 未認証は snapshotParts を読めない', async () => {
    await assertFails(getDoc(doc(anondb(), partA())))
  })

  it('6. 会社 A の開発者・室長は会社 B の snapshotParts を読めない(ワークスペース越境)', async () => {
    const otherPart = `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A/snapshotParts/core~-~v1~x`
    await assertFails(getDoc(doc(devdb(), otherPart)))
    await assertFails(getDoc(doc(mgrAdb(), otherPart)))
    await assertFails(getDoc(doc(otherDevdb(), partA())))
    await assertFails(getDoc(doc(otherMgrdb(), partA())))
    await assertSucceeds(getDoc(doc(otherMgrdb(), otherPart)))
  })

  it('7. 既存の「室長は classroomSnapshots を直書きできない」「開発者は直書きできる(教室作成用)」は変わらない', async () => {
    await assertFails(setDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 2 }))
    await assertSucceeds(setDoc(doc(devdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 2 }))
    await assertSucceeds(getDoc(doc(mgrAdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`)))
  })
})

describe('Firestore rules: ワークスペース(会社)越境の遮断', () => {
  it('会社Aの開発者は会社Bの workspace ドキュメントを読み書きできない', async () => {
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}`)))
    await assertFails(setDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}`), { name: 'hijacked' }))
  })

  it('会社Aの開発者は会社Bの教室を読み書きできない(教室 ID が同じ A でも)', async () => {
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`)))
    await assertFails(setDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`), { name: 'hijacked' }))
  })

  it('会社Aの開発者は会社Bの classroomSnapshots を読み書きできない(データ本体の越境を塞ぐ)', async () => {
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A`)))
    await assertFails(setDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A`), { version: 99 }))
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A/parentMessages/m-O`)))
  })

  it('会社Aの開発者は会社Bの members を読み書きできない(権限台帳の乗っ取りを塞ぐ)', async () => {
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/members/${MGR_OTHER}`)))
    await assertFails(setDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/members/${DEV}`), { role: 'developer', email: 'bkkdmzn@gmail.com' }))
  })

  it('会社Aの billing 開発者でも会社Bの billingMonths / studentCountLedger は読めない(請求の越境参照を塞ぐ)', async () => {
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/billingMonths/2026-06`)))
    await assertFails(setDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/billingMonths/2026-06`), { total: 999 }))
    await assertFails(getDoc(doc(devdb(), `workspaces/${OTHER_WORKSPACE}/studentCountLedger/2026-06-15`)))
  })

  it('会社Aの室長は会社Bの同 ID 教室(A)を読めない', async () => {
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`)))
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A`)))
    await assertFails(getDoc(doc(mgrAdb(), `workspaces/${OTHER_WORKSPACE}/classroomSnapshots/A/parentMessages/m-O`)))
  })

  it('会社Bの開発者は会社Aの members / 教室 / スナップショットを読み書きできない(逆向きも塞ぐ)', async () => {
    await assertFails(getDoc(doc(otherDevdb(), `workspaces/${WORKSPACE}/members/${MGR_A}`)))
    await assertFails(setDoc(doc(otherDevdb(), `workspaces/${WORKSPACE}/members/${MGR_A}`), { role: 'developer', email: 'a@example.com' }))
    await assertFails(getDoc(doc(otherDevdb(), `workspaces/${WORKSPACE}/classrooms/A`)))
    await assertFails(setDoc(doc(otherDevdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`), { version: 99 }))
  })

  it('会社Bの室長は会社Aの同 ID 教室(A)を読めない(担当 ID が一致していても会社が違えば他人)', async () => {
    await assertFails(getDoc(doc(otherMgrdb(), `workspaces/${WORKSPACE}/classrooms/A`)))
    await assertFails(getDoc(doc(otherMgrdb(), `workspaces/${WORKSPACE}/classroomSnapshots/A`)))
  })

  it('未認証はどちらの会社も読めない', async () => {
    await assertFails(getDoc(doc(anondb(), `workspaces/${WORKSPACE}/classrooms/A`)))
    await assertFails(getDoc(doc(anondb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`)))
  })

  it('それぞれの会社の中では従来どおり読める(壁は越境だけを止める・機能を壊していない)', async () => {
    await assertSucceeds(getDoc(doc(otherDevdb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`)))
    await assertSucceeds(getDoc(doc(otherMgrdb(), `workspaces/${OTHER_WORKSPACE}/classrooms/A`)))
    await assertSucceeds(getDoc(doc(devdb(), `workspaces/${WORKSPACE}/classrooms/A`)))
  })
})

// 講師日程共有(boardShares): リンク(トークン)を知っている人が 1 件ずつ開く文書。一覧・検索での取り出しは誰にも許さない(2026-12-26)。
describe('Firestore ルール: 講師日程共有(boardShares)はリンクを知る人だけが 1 件ずつ開ける', () => {
  const SHARE_TOKEN = 'share-token-for-rules-test'
  const sharePath = `boardShares/${SHARE_TOKEN}`

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), { schemaVersion: 1, token: SHARE_TOKEN, classroomId: 'A', workspaceKey: WORKSPACE })
    })
  })

  it('リンクを知っていれば未ログインでも開ける(配ったリンクは今までどおり・無い文書も権限エラーにしない)', async () => {
    await assertSucceeds(getDoc(doc(anondb(), sharePath)))
    await assertSucceeds(getDoc(doc(anondb(), 'boardShares/no-such-token')))
  })

  it('未ログインの人は一覧も検索もできない', async () => {
    await assertFails(getDocs(collection(anondb(), 'boardShares')))
    await assertFails(getDocs(query(collection(anondb(), 'boardShares'), limit(1))))
    await assertFails(getDocs(query(collection(anondb(), 'boardShares'), where('classroomId', '==', 'A'))))
  })

  it('ログインしていても一覧はできない(アプリは一覧を使わない)', async () => {
    await assertFails(getDocs(collection(mgrAdb(), 'boardShares')))
    await assertFails(getDocs(collection(devdb(), 'boardShares')))
  })

  it('室長は今までどおり共有を作れて更新できる。未ログインの書き込みと、削除はできない', async () => {
    await assertSucceeds(setDoc(doc(mgrAdb(), 'boardShares/new-token'), { classroomId: 'A' }))
    await assertSucceeds(setDoc(doc(mgrAdb(), sharePath), { classroomId: 'A' }))
    await assertFails(setDoc(doc(anondb(), sharePath), { classroomId: 'A' }))
    await assertFails(deleteDoc(doc(mgrAdb(), sharePath)))
  })
})

// 講習の提出(lectureSubmissions)と講師日程共有の書き込みは、会員として登録された人(室長・開発者)だけ(2026-12-27)。
// 保護者の提出は Cloud Functions(Admin SDK)が書くのでルールの対象外。
describe('Firestore ルール: 講習の提出は登録済みの室長と開発者が使う', () => {
  const OUTSIDER = 'no-member-uid'
  const MGR_C002 = 'mgrC002-uid'
  const outsiderDb = () => testEnv.authenticatedContext(OUTSIDER, { email: 'outsider@example.com' }).firestore()
  const c002Db = () => testEnv.authenticatedContext(MGR_C002, { email: 'c002@example.com' }).firestore()
  const submission = (workspaceKey: string, classroomId: string) => ({ workspaceKey, classroomId, status: 'submitted', personId: 's1' })
  // アプリの購読(subscribeLectureSubmissions)と同じ形の検索。
  const submittedOf = (db: ReturnType<typeof mgrAdb>, classroomId: string) =>
    query(collection(db, 'lectureSubmissions'), where('classroomId', '==', classroomId), where('status', '==', 'submitted'))

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, `workspaces/c002/members/${MGR_C002}`), { role: 'manager', assignedClassroomId: 'C', email: 'c002@example.com' })
      await setDoc(doc(db, 'lectureSubmissions/sub-A'), submission(WORKSPACE, 'A'))
      await setDoc(doc(db, 'lectureSubmissions/sub-C'), submission('c002', 'C'))
      await setDoc(doc(db, 'boardShares/share-A'), { workspaceKey: WORKSPACE, classroomId: 'A' })
    })
  })

  it.each([
    ['main の室長', () => mgrAdb(), WORKSPACE, 'A', 'sub-A'],
    ['main の開発者', () => devdb(), WORKSPACE, 'A', 'sub-A'],
    ['2 社目の室長', () => c002Db(), 'c002', 'C', 'sub-C'],
  ])('%s は今までどおり全部の操作ができる(発行・無い文書の確認・購読・更新・削除)', async (_label, db, workspaceKey, classroomId, id) => {
    await assertSucceeds(setDoc(doc(db(), 'lectureSubmissions/new-token'), submission(workspaceKey, classroomId)))
    await assertSucceeds(getDoc(doc(db(), 'lectureSubmissions/no-such-token')))
    await assertSucceeds(getDocs(submittedOf(db(), classroomId)))
    await assertSucceeds(getDoc(doc(db(), `lectureSubmissions/${id}`)))
    await assertSucceeds(updateDoc(doc(db(), `lectureSubmissions/${id}`), { notifiedAt: 'x' }))
    await assertSucceeds(deleteDoc(doc(db(), `lectureSubmissions/${id}`)))
    await assertSucceeds(setDoc(doc(db(), 'boardShares/new-share'), { workspaceKey, classroomId }))
  })

  it('会員登録の無い人は、ログインしていても提出を読めない・書けない', async () => {
    for (const db of [outsiderDb(), anondb()]) {
      await assertFails(getDoc(doc(db, 'lectureSubmissions/sub-A')))
      await assertFails(getDocs(submittedOf(db, 'A')))
      await assertFails(getDocs(collection(db, 'lectureSubmissions')))
      await assertFails(setDoc(doc(db, 'lectureSubmissions/new-token'), submission(WORKSPACE, 'A')))
      await assertFails(updateDoc(doc(db, 'lectureSubmissions/sub-A'), { status: 'pending' }))
      await assertFails(deleteDoc(doc(db, 'lectureSubmissions/sub-A')))
    }
  })

  it('会員登録の無い人は、講師日程共有を書けない(リンクで開くのは今までどおり)', async () => {
    await assertFails(setDoc(doc(outsiderDb(), 'boardShares/new-share'), { classroomId: 'A' }))
    await assertFails(setDoc(doc(outsiderDb(), 'boardShares/share-A'), { classroomId: 'A' }))
    await assertSucceeds(getDoc(doc(outsiderDb(), 'boardShares/share-A')))
  })
})
