import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  SAVE_CAPACITY_ALERT_MIN_INTERVAL_MS,
  SAVE_FAILURE_ALERT_COLLECTION,
  SAVE_FAILURE_ALERT_KINDS,
  SAVE_FAILURE_ALERT_MIN_INTERVAL_MS,
  SAVE_FAILURE_ALERT_SMTP_TIMEOUTS,
  SAVE_FAILURE_ALERT_TIMEOUT_MS,
  withTimeout,
  buildSaveFailureAlertMail,
  isSaveFailureAlertKind,
  resolveSaveFailureAlertThrottle,
  shouldSendSaveFailureAlert,
} from './saveFailureAlert'

const NOW = Date.parse('2026-10-22T07:00:00.000Z')

describe('shouldSendSaveFailureAlert(教室ごとに 1 時間に 1 通)', () => {
  it('間引きの仕様ロック: 1 時間', () => {
    expect(SAVE_FAILURE_ALERT_MIN_INTERVAL_MS).toBe(60 * 60 * 1000)
    expect(SAVE_FAILURE_ALERT_COLLECTION).toBe('saveFailureAlerts')
  })

  it('送信記録が無い・読めないなら送る。1 時間未満なら送らず、ちょうど 1 時間で送る', () => {
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: null, nowMs: NOW })).toBe(true)
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: 'bad', nowMs: NOW })).toBe(true)
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: '2026-10-22T06:30:00.000Z', nowMs: NOW })).toBe(false)
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: '2026-10-22T06:00:00.000Z', nowMs: NOW })).toBe(true)
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: '2026-10-22T05:59:59.000Z', nowMs: NOW })).toBe(true)
  })

  it('未来の記録(時計ずれ)は送らない側に倒す。間隔は差し替えられる', () => {
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: '2026-10-22T08:00:00.000Z', nowMs: NOW })).toBe(false)
    expect(shouldSendSaveFailureAlert({ lastSentAtIso: '2026-10-22T06:50:00.000Z', nowMs: NOW, minIntervalMs: 5 * 60 * 1000 })).toBe(true)
  })
})

describe('buildSaveFailureAlertMail', () => {
  const base = {
    workspaceKey: 'main',
    classroomId: 'cls1',
    classroomName: '教室A',
    saveId: 'save-abc',
    savedAt: '2026-10-22T06:58:00.000Z',
    occurredAt: '2026-10-22T06:58:03.000Z',
    updatedBy: 'uid-1',
    appVersion: '1.5.625',
    userAgent: 'Mozilla/5.0',
    projectId: 'komahyouapp-prod',
  }

  it('版数衝突: 件名に会社・教室・種類、本文に保存 ID・版数の詳細・確かめること・置き場所(JST 表記)', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'stale-version', detail: 'サーバー版数=42 / 送信版数=40', occurrenceCount: 3 })
    expect(mail.subject).toBe('【保存失敗】[コマ表アプリ 監視] main / 教室A / 版数の衝突')
    expect(mail.text).toContain('会社(workspace): main')
    expect(mail.text).toContain('教室: 教室A (cls1)')
    expect(mail.text).toContain('保存 ID: save-abc')
    expect(mail.text).toContain('発生時刻: 2026-10-22 15:58:03 JST')
    expect(mail.text).toContain('詳細: サーバー版数=42 / 送信版数=40')
    expect(mail.text).toContain('発生回数(直近の通知以降を含む累計): 3')
    expect(mail.text).toContain('2 つの端末(またはタブ)で開いていないか')
    expect(mail.text).toContain('saveAttempts: workspaces/main/classroomSnapshots/cls1/saveAttempts/save-abc')
    expect(mail.text).toContain('classroom-save-history/main/cls1/')
    expect(mail.text).toContain('tools/snapshot-diff.mjs')
  })

  it('破壊防止ガードは saveAttempts に残らない旨を出し、教室名が無ければ ID で呼ぶ。detail・回数が無ければ行ごと出さない', () => {
    const mail = buildSaveFailureAlertMail({ ...base, classroomName: '', kind: 'data-loss-guard' })
    expect(mail.subject).toBe('【保存失敗】[コマ表アプリ 監視] main / cls1 / 空の管理データでの上書きを中止')
    expect(mail.text).toContain('(保存前に止めたので saveAttempts には残らない)')
    expect(mail.text).not.toContain('詳細:')
    expect(mail.text).not.toContain('発生回数(直近の通知以降を含む累計)')
  })

  it('読み戻し失敗はログと saveAttempts の errorMessage を指す', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'readback-failed', detail: 'Firebase保存後の読み戻し検証に失敗しました。' })
    expect(mail.text).toContain('saveAttempts の errorMessage')
  })

  it('容量超過: 「保存が一切通らない・画面を閉じない」を確かめることに出し、件名は【保存失敗】', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'snapshot-too-large', detail: '文書サイズ(見積もり)=1048601 / 上限=1048576' })
    expect(mail.subject.startsWith('【保存失敗】')).toBe(true)
    expect(mail.subject).toContain('教室データが 1 文書の上限(1MiB)を超えて保存できない'.split('(')[0])
    expect(mail.text).toContain('保存が一切通らない')
    expect(mail.text).toContain('文書サイズ(見積もり)=1048601')
  })

  it('上限が近い通知は件名【容量注意】・保存は成功している旨・1 日 1 通(失敗の文言を出さない)', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'capacity-warning' })
    expect(mail.subject.startsWith('【容量注意】')).toBe(true)
    expect(mail.text).toContain('保存は成功しています')
    expect(mail.text).toContain('1 日 1 通')
    expect(mail.text).not.toContain('保存に失敗したため')
  })

  it('間引き: 失敗は教室ごとの文書で 1 時間、上限が近い通知は別の文書で 1 日(本物の失敗の通知を黙らせない)', () => {
    expect(resolveSaveFailureAlertThrottle('snapshot-too-large', 'c1')).toEqual({ docId: 'c1', minIntervalMs: SAVE_FAILURE_ALERT_MIN_INTERVAL_MS })
    expect(resolveSaveFailureAlertThrottle('write-failed', 'c1')).toEqual({ docId: 'c1', minIntervalMs: SAVE_FAILURE_ALERT_MIN_INTERVAL_MS })
    expect(resolveSaveFailureAlertThrottle('capacity-warning', 'c1')).toEqual({ docId: 'c1__capacity', minIntervalMs: SAVE_CAPACITY_ALERT_MIN_INTERVAL_MS })
    expect(SAVE_CAPACITY_ALERT_MIN_INTERVAL_MS).toBe(24 * 60 * 60 * 1000)
  })

  it('snapshot-assembly-failed(分割形式の組み立て失敗・INV-14)のメールは件名が【保存失敗】で、読み手名つきの detail とヒントが載る', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'snapshot-assembly-failed', saveId: '', updatedBy: 'system', detail: 'auto-backup: missing-part: week:2026-05-11' })
    expect(mail.subject).toContain('【保存失敗】')
    expect(mail.text).toContain('auto-backup: missing-part: week:2026-05-11')
    expect(mail.text).toContain('snapshotParts')
  })

  it('auto-backup-failed(15 分ごとの自動バックアップの会社単位の失敗・§10-4)のメールは件名が【バックアップ失敗】で、教室の行は「会社全体」・原因文とヒントが載る', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'auto-backup-failed', classroomId: 'auto-backup', saveId: '', updatedBy: 'system', detail: 'quarterHourly 2026-10-29T15-00: storage down' })
    expect(mail.subject).toContain('【バックアップ失敗】')
    expect(mail.subject).toContain('会社全体')
    expect(mail.text).toContain('教室: 会社全体')
    expect(mail.text).toContain('quarterHourly 2026-10-29T15-00: storage down')
    expect(mail.text).toContain('WORKSPACE_AUTO_BACKUP_LAYOUT')
    expect(mail.text).not.toContain('【保存失敗】')
    // 教室の保存ではないので、調査を誤誘導する saveAttempts・操作痕跡・版履歴・saveClassroomSnapshot のパスは出さない(低-4)。
    expect(mail.text).not.toContain('saveAttempts')
    expect(mail.text).not.toContain('operationTraces')
    expect(mail.text).not.toContain('classroom-save-history')
    expect(mail.text).not.toContain('saveClassroomSnapshot')
    expect(mail.text).toContain('workspaceAutoBackupSummaries')
    expect(mail.text).toContain('[AutoBackup]')
  })

  it('parts-invalid(差分保存の部品が不正・段階 C §9-4-7)は件名【保存失敗】・理由の印つきの detail・受け付けで止めたので saveAttempts に残らない旨', () => {
    const mail = buildSaveFailureAlertMail({ ...base, kind: 'parts-invalid', detail: 'parts-invalid: week-key-mismatch:week:2026-05-11' })
    expect(mail.subject).toBe('【保存失敗】[コマ表アプリ 監視] main / 教室A / 差分保存の部品が不正で保存を拒否')
    expect(mail.text).toContain('week-key-mismatch:week:2026-05-11')
    expect(mail.text).toContain('(受け付けで止めたので saveAttempts には残らない)')
    expect(mail.text).not.toContain('saveAttempts: workspaces/')
    expect(resolveSaveFailureAlertThrottle('parts-invalid', 'c1')).toEqual({ docId: 'c1', minIntervalMs: SAVE_FAILURE_ALERT_MIN_INTERVAL_MS })
  })

  it('種類の一覧と判定', () => {
    expect([...SAVE_FAILURE_ALERT_KINDS]).toEqual(['stale-version', 'readback-failed', 'data-loss-guard', 'snapshot-too-large', 'write-failed', 'capacity-warning', 'snapshot-assembly-failed', 'client-too-old', 'split-capacity-notice', 'auto-backup-failed', 'parts-invalid'])
    expect(isSaveFailureAlertKind('stale-version')).toBe(true)
    expect(isSaveFailureAlertKind('other')).toBe(false)
  })
})

describe('index.ts の配線(ソース走査)', () => {
  const indexTs = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8')
  const save = indexTs.slice(indexTs.indexOf('async function saveClassroomSnapshotFromCallable'), indexTs.indexOf('export const saveClassroomSnapshot = onCall('))

  it('保存の失敗点(破壊防止ガード・版数衝突・読み戻し失敗・容量超過・書き込み失敗)と上限が近いときにメールを送り、どれも await する', () => {
    expect(save).toContain("kind: 'data-loss-guard'")
    expect(save).toContain("kind: 'stale-version'")
    expect(save).toContain("kind: 'readback-failed'")
    expect(save).toContain("kind: 'snapshot-too-large'")
    expect(save).toContain("kind: 'write-failed'")
    expect(save).toContain("kind: 'capacity-warning'")
    // 7 件目 = 古い画面からの分割形式の保存の拒否(client-too-old・段階 B 2026-10-28・§9-7-3)。段階 A の暫定ガード
    // (parts-format-write-unsupported)は段階 B で分割形式の書き手 saveClassroomSnapshotAsParts に置き換わった。
    expect(save).toContain("kind: 'client-too-old'")
    expect(save).not.toContain('parts-format-write-unsupported')
    // 8 件目 = 差分保存(partsSave)の部品の不正(parts-invalid・段階 C 2026-12-04・§9-4-7)。受け付けで止めるので記録は書かない。
    expect(save).toContain("kind: 'parts-invalid'")
    expect(save.split('await notifySaveFailureByMail(').length - 1).toBe(8)
    // 分割形式の書き手も同じ失敗点でメールを送る(空データ・版数衝突・容量超過・書き込み失敗・読み戻し失敗・容量注意・第 2 段の合図)。
    const parts = indexTs.slice(indexTs.indexOf('async function saveClassroomSnapshotAsParts('), indexTs.indexOf('// 講習履歴(生徒1人の出席・休み・振替・配置の一覧)を返す。'))
    for (const kind of ['data-loss-guard', 'stale-version', 'snapshot-too-large', 'write-failed', 'readback-failed', 'capacity-warning', 'split-capacity-notice']) {
      expect(parts, kind).toContain(`kind: '${kind}'`)
    }
    // data-loss-guard は 2 か所(旧形式の前回文書を解凍して数える事前ガード＋トランザクション内の目次 managementCount の再判定)。
    expect(parts.split("kind: 'data-loss-guard'").length - 1).toBe(2)
    expect(parts.split('await notifySaveFailureByMail(').length - 1).toBe(8)
  })

  it('メールの失敗は保存の応答に影響させない(関数内で握る・throw しない)。待ち時間は 5 秒で打ち切り、SMTP にも上限を付ける(M-1)', () => {
    const body = indexTs.slice(indexTs.indexOf('async function notifySaveFailureByMail('), indexTs.indexOf('async function saveClassroomSnapshotFromCallable'))
    expect(body).toContain('catch (error)')
    expect(body).not.toContain('throw')
    expect(body).toContain('withTimeout(notifySaveFailureByMailUnbounded(params), SAVE_FAILURE_ALERT_TIMEOUT_MS, null)')
    expect(body).toContain('createTransport({ url: REPORT_MAIL_SMTP_URL, ...SAVE_FAILURE_ALERT_SMTP_TIMEOUTS })')
    // 破壊防止ガードのメールは failed-precondition(ガードが働いた)のときだけ(L-7)。元の例外は必ず投げ直す。
    expect(save).toContain("if (error instanceof HttpsError && error.code === 'failed-precondition') {")
    expect(save).toMatch(/kind: 'data-loss-guard',[\s\S]*?\}\)\s*\}\s*throw error/u)
    // 間引きの判定と発生回数の記録は教室ごとの文書(saveFailureAlerts/{classroomId})。
    expect(body).toContain('resolveSaveFailureAlertThrottle(params.kind, params.classroomId)')
    expect(body).toContain('.collection(SAVE_FAILURE_ALERT_COLLECTION).doc(throttle.docId)')
    expect(body).toContain('minIntervalMs: throttle.minIntervalMs')
    expect(body).toContain('shouldSendSaveFailureAlert(')
    expect(body).toContain('FieldValue.increment(1)')
  })
})

describe('withTimeout(メール通知の待ち時間の上限・M-1)', () => {
  it('時間内に終われば結果、過ぎたら fallback(例外にしない)。全体上限は保存の callable(120 秒)より十分短く、SMTP の各段より長い', async () => {
    expect(SAVE_FAILURE_ALERT_TIMEOUT_MS).toBe(5_000)
    expect(SAVE_FAILURE_ALERT_TIMEOUT_MS).toBeLessThan(120_000 / 4)
    for (const value of Object.values(SAVE_FAILURE_ALERT_SMTP_TIMEOUTS)) expect(value).toBeLessThanOrEqual(SAVE_FAILURE_ALERT_TIMEOUT_MS)
    await expect(withTimeout(Promise.resolve(true), 1_000, null)).resolves.toBe(true)
    const never = new Promise<boolean>(() => {})
    await expect(withTimeout(never, 10, null)).resolves.toBeNull()
    await expect(withTimeout(Promise.reject(new Error('x')), 1_000, null)).rejects.toThrow('x')
  })
})
