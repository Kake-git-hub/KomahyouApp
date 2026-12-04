// 保存の記録(saveAttempts)を読む道具の回帰防止テスト(週単位の分割保存 段階 C の確認・オーナー指示 2026-12-04)。
// 主目的: (1) 記録の並びから 1 保存 1 行と判定を作る、(2) 差分の保存が 0 件なら終了コード 2、
//         (3) 300KB 超・保存の通信の合計(端末)の中央値 5 秒超・失敗の残りはそれぞれ終了コード 1、
//         (4) base-mismatch → 同じ saveId の成功は「送り直しで成功」と数える、
//         (5) 保存の通信の合計(端末)は「次の保存の記録」の previousSaveTotalMs から取る(最後の保存は「次の保存待ち」)、
//         (6) 出す項目は白リストだけ(UID・端末情報・エラー文・中身らしい項目を出さない)。
//         (7) 300KB・5 秒の判定は普段の差分の保存(週の部品 2 個以下・キーが切られていない)だけ。テンプレの保存などは「判定の対象外(参考)」。
import { describe, expect, it } from 'vitest'
import {
  AC6_MAX_REQUEST_BYTES,
  CLIENT_TOTAL_MEDIAN_MAX_MS,
  buildSaveAttemptsReport,
  buildSaveAttemptsRunQueryBody,
  decodeRunQueryRows,
  formatSaveAttemptsReport,
  formatJstDateTime,
  toSaveAttemptRecord,
} from './save-attempts-report.lib.mjs'
import { parseArgs, validateArgs } from './save-attempts-report.mjs'

function attempt(overrides = {}) {
  return {
    saveId: 'save-1',
    savedAt: '2026-12-05T01:00:00.000Z',
    createdAt: '2026-12-05T01:00:00.500Z',
    status: 'verified',
    verified: true,
    snapshotVersion: 10,
    sendMode: 'delta',
    sentPartCount: 1,
    sentPartKeys: ['week:2026-12-01'],
    requestBytes: 40 * 1024,
    serverMs: 900,
    appVersion: '1.5.743',
    ...overrides,
  }
}

/** オーナーの 3 回の保存(1 回目は全量・2〜3 回目は差分)の典型。 */
function typicalThreeSaves() {
  return [
    attempt({ saveId: 'a', savedAt: '2026-12-05T01:00:00.000Z', snapshotVersion: 10, sendMode: 'full', sentPartCount: 30, requestBytes: 700 * 1024, clientDiag: { attempt: 1, buildMs: 300 } }),
    attempt({ saveId: 'b', savedAt: '2026-12-05T01:05:00.000Z', snapshotVersion: 11, clientDiag: { attempt: 1, buildMs: 200, previousSaveTotalMs: 6000 } }),
    attempt({ saveId: 'c', savedAt: '2026-12-05T01:10:00.000Z', snapshotVersion: 12, sendMode: 'delta', sentPartCount: 2, sentPartKeys: ['core', 'board'], clientDiag: { attempt: 1, buildMs: 180, previousSaveTotalMs: 2500 } }),
  ]
}

describe('parseArgs / validateArgs', () => {
  it('--workspace と --classroom は必須(既定値は無い)', () => {
    expect(parseArgs([])).toMatchObject({ workspaceKey: '', classroomId: '' })
    expect(validateArgs(parseArgs([]))).toHaveLength(2)
    expect(validateArgs(parseArgs(['--workspace', 'main', '--classroom', 'v8OZ7zH8vONNHjjYVcR1']))).toEqual([])
  })

  it('--since・--json・--limit を読む', () => {
    const options = parseArgs(['--workspace', 'main', '--classroom', 'x', '--since', '2026-12-05T00:00:00Z', '--json', '--limit', '50'])
    expect(options).toMatchObject({ since: '2026-12-05T00:00:00Z', json: true, limit: 50 })
  })

  it('--since が日時として読めなければエラー', () => {
    expect(validateArgs(parseArgs(['--workspace', 'main', '--classroom', 'x', '--since', 'きのう']))).toHaveLength(1)
  })
})

describe('runQuery の組み立てと読み取り', () => {
  it('savedAt(ISO 文字列)の範囲と並べ替えだけ(複合索引を要らない形)', () => {
    const body = buildSaveAttemptsRunQueryBody({ sinceIso: '2026-12-05T00:00:00.000Z', limit: 100 })
    expect(body.structuredQuery.from).toEqual([{ collectionId: 'saveAttempts' }])
    expect(body.structuredQuery.where.fieldFilter).toEqual({ field: { fieldPath: 'savedAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: '2026-12-05T00:00:00.000Z' } })
    expect(body.structuredQuery.orderBy).toEqual([{ field: { fieldPath: 'savedAt' }, direction: 'DESCENDING' }])
    expect(body.structuredQuery.limit).toBe(100)
  })

  it('runQuery の返り値(Firestore の型つき値)を普通の値へ', () => {
    const rows = decodeRunQueryRows([
      { readTime: 'x' },
      {
        document: {
          name: 'projects/p/databases/(default)/documents/workspaces/main/classroomSnapshots/c/saveAttempts/a',
          fields: {
            saveId: { stringValue: 'a' },
            requestBytes: { integerValue: '1234' },
            verified: { booleanValue: true },
            sentPartKeys: { arrayValue: { values: [{ stringValue: 'core' }] } },
            clientDiag: { mapValue: { fields: { attempt: { integerValue: '2' } } } },
          },
        },
      },
    ])
    expect(rows).toEqual([{ saveId: 'a', requestBytes: 1234, verified: true, sentPartKeys: ['core'], clientDiag: { attempt: 2 } }])
  })
})

describe('toSaveAttemptRecord(出す項目の白リスト)', () => {
  it('UID・端末情報・エラー文・ハッシュ・中身らしい項目は落とす', () => {
    const record = toSaveAttemptRecord(attempt({
      updatedBy: 'uid-SECRET',
      userAgent: 'Mozilla/5.0 SECRET',
      errorMessage: 'base-mismatch: core SECRET',
      payloadHash: 'hash-SECRET',
      compositeHash: 'hash2-SECRET',
      readbackHash: 'hash3-SECRET',
      payload: { students: [{ name: '生徒A-SECRET' }] },
      name: '講師A-SECRET',
      classroomId: 'room-SECRET',
      clientDiag: { attempt: 1, buildMs: 10, previousSaveTotalMs: 20, note: '生徒A-SECRET' },
      previousAttempt: { status: 'base-mismatch', mismatchKeys: ['core'], extra: 'SECRET' },
    }))
    const text = JSON.stringify(record)
    expect(text).not.toMatch(/SECRET/u)
    expect(Object.keys(record).sort()).toEqual([
      'appVersion', 'clientDiag', 'createdAt', 'mismatchKeys', 'previousAttempt', 'requestBytes', 'saveId', 'savedAt',
      'sendMode', 'sentPartCount', 'sentPartKeys', 'serverMs', 'snapshotVersion', 'status', 'verified',
    ].sort())
    expect(record.clientDiag).toEqual({ attempt: 1, buildMs: 10, previousSaveTotalMs: 20 })
    expect(record.previousAttempt).toEqual({ status: 'base-mismatch', mismatchKeys: ['core'] })
  })

  it('報告全体(行・判定・文字の出力)にも白リスト外の値が出ない', () => {
    const records = typicalThreeSaves().map((raw) => ({ ...raw, updatedBy: 'uid-SECRET', userAgent: 'UA-SECRET', errorMessage: 'SECRET', payload: { name: '生徒A-SECRET' } }))
    const report = buildSaveAttemptsReport(records)
    expect(JSON.stringify(report)).not.toMatch(/SECRET/u)
    expect(formatSaveAttemptsReport(report, { classroomId: 'room', sinceIso: '2026-12-05T00:00:00.000Z' })).not.toMatch(/SECRET/u)
  })

  it('部品キーは文字列だけ・数は 20 までの記録をそのまま(数値は有限の数だけ)', () => {
    const record = toSaveAttemptRecord(attempt({ sentPartKeys: ['core', 5, { a: 1 }, 'board'], requestBytes: 'x', serverMs: Number.NaN }))
    expect(record.sentPartKeys).toEqual(['core', 'board'])
    expect(record.requestBytes).toBeNull()
    expect(record.serverMs).toBeNull()
  })
})

describe('buildSaveAttemptsReport(行)', () => {
  it('古い順に 1 保存 1 行。保存の通信の合計(端末)は次の保存の記録から、最後の保存は「次の保存待ち」', () => {
    const shuffled = [typicalThreeSaves()[2], typicalThreeSaves()[0], typicalThreeSaves()[1]]
    const report = buildSaveAttemptsReport(shuffled)
    expect(report.rows.map((row) => row.saveId)).toEqual(['a', 'b', 'c'])
    expect(report.rows.map((row) => row.clientTotalMs)).toEqual([6000, 2500, null])
    expect(report.rows.map((row) => row.clientTotalState)).toEqual(['known', 'known', 'pending'])
    expect(report.rows[1]).toMatchObject({ timeJst: '2026-12-05 10:05:00', snapshotVersion: 11, sendMode: 'delta', sentPartCount: 1, sentPartKeys: ['week:2026-12-01'], requestKb: 40, serverMs: 900, buildMs: 200, resendCount: 0, result: 'ok' })
  })

  it('失敗した保存には保存の通信の合計(端末)を付けない(次の記録の値はその前の成功の分)', () => {
    const records = [
      attempt({ saveId: 'a', savedAt: '2026-12-05T01:00:00.000Z' }),
      attempt({ saveId: 'b', savedAt: '2026-12-05T01:01:00.000Z', status: 'stale', verified: false, clientDiag: { attempt: 1, buildMs: 5, previousSaveTotalMs: 3000 } }),
      attempt({ saveId: 'c', savedAt: '2026-12-05T01:02:00.000Z', clientDiag: { attempt: 1, buildMs: 5, previousSaveTotalMs: 3000 } }),
    ]
    const report = buildSaveAttemptsReport(records)
    expect(report.rows.map((row) => row.clientTotalState)).toEqual(['known', 'not-applicable', 'pending'])
    expect(report.rows[0].clientTotalMs).toBe(3000)
  })

  it('次の保存の記録に端末の時間が無い(従来の形・別のタブ)なら「不明」', () => {
    const records = [
      attempt({ saveId: 'a', savedAt: '2026-12-05T01:00:00.000Z' }),
      attempt({ saveId: 'b', savedAt: '2026-12-05T01:01:00.000Z', sendMode: 'legacy' }),
    ]
    expect(buildSaveAttemptsReport(records).rows[0].clientTotalState).toBe('unknown')
  })

  it('送り直しの回数は clientDiag.attempt − 1(前の試行が base-mismatch なら少なくとも 1)', () => {
    const records = [
      attempt({ saveId: 'a', clientDiag: { attempt: 3, buildMs: 5 } }),
      attempt({ saveId: 'b', savedAt: '2026-12-05T01:01:00.000Z', previousAttempt: { status: 'base-mismatch', mismatchKeys: ['core'] } }),
    ]
    expect(buildSaveAttemptsReport(records).rows.map((row) => row.resendCount)).toEqual([2, 1])
  })

  it('段階 C より前の記録(sendMode が無い)は送り方「—」で数えない', () => {
    const report = buildSaveAttemptsReport([attempt({ sendMode: undefined })])
    expect(report.rows[0].sendMode).toBeNull()
    expect(report.verdict.exitCode).toBe(2)
  })
})

describe('buildSaveAttemptsReport(判定と終了コード)', () => {
  it('典型の 3 回(全量 1・差分 2): すべてよし → 0', () => {
    const report = buildSaveAttemptsReport(typicalThreeSaves())
    expect(report.verdict.exitCode).toBe(0)
    expect(report.verdict.checks.map((check) => [check.id, check.state])).toEqual([
      ['delta-request-size', 'ok'],
      ['client-total-median', 'ok'],
      ['mismatch-resend', 'ok'],
      ['no-remaining-failure', 'ok'],
    ])
    expect(report.verdict.deltaCount).toBe(2)
    // 中央値は差分の保存で保存の通信の合計(端末)が分かるもの(b = 2500)だけ。全量(a = 6000)は入れない。
    expect(report.verdict.clientTotalMedianMs).toBe(2500)
  })

  it('記録が 0 件・差分の保存が 0 件 → 2', () => {
    expect(buildSaveAttemptsReport([]).verdict.exitCode).toBe(2)
    expect(buildSaveAttemptsReport([attempt({ sendMode: 'full' }), attempt({ saveId: 'b', sendMode: 'legacy', savedAt: '2026-12-05T02:00:00.000Z' })]).verdict.exitCode).toBe(2)
  })

  it('差分はあるが保存の通信の合計(端末)がまだ 1 つも分からない(差分は最後の 1 回だけ) → 2', () => {
    const report = buildSaveAttemptsReport([attempt({ saveId: 'a', sendMode: 'full' }), attempt({ saveId: 'b', savedAt: '2026-12-05T02:00:00.000Z', clientDiag: { attempt: 1, buildMs: 5, previousSaveTotalMs: 9000 } })])
    expect(report.verdict.checks.find((check) => check.id === 'client-total-median').state).toBe('insufficient')
    expect(report.verdict.exitCode).toBe(2)
  })

  it(`差分の保存の requestBytes が 300KB(${AC6_MAX_REQUEST_BYTES} バイト)を超える → 1`, () => {
    const records = typicalThreeSaves()
    records[1].requestBytes = AC6_MAX_REQUEST_BYTES + 1
    const report = buildSaveAttemptsReport(records)
    expect(report.verdict.checks.find((check) => check.id === 'delta-request-size').state).toBe('ng')
    expect(report.verdict.exitCode).toBe(1)
    // ちょうど 300KB はよし
    records[1].requestBytes = AC6_MAX_REQUEST_BYTES
    expect(buildSaveAttemptsReport(records).verdict.exitCode).toBe(0)
  })

  it(`保存の通信の合計(端末)の中央値が 5 秒(${CLIENT_TOTAL_MEDIAN_MAX_MS}ms)を超える → 1`, () => {
    const records = typicalThreeSaves()
    records[2].clientDiag.previousSaveTotalMs = CLIENT_TOTAL_MEDIAN_MAX_MS + 1
    const report = buildSaveAttemptsReport(records)
    expect(report.verdict.checks.find((check) => check.id === 'client-total-median').state).toBe('ng')
    expect(report.verdict.exitCode).toBe(1)
  })

  it('失敗が残っている(base-mismatch のまま・started のまま・stale など) → 1', () => {
    for (const status of ['base-mismatch', 'started', 'stale', 'write-failed', 'verification-failed', 'too-large', 'empty-management-data']) {
      const records = [...typicalThreeSaves(), attempt({ saveId: 'z', savedAt: '2026-12-05T03:00:00.000Z', status, verified: false })]
      const report = buildSaveAttemptsReport(records)
      expect(report.verdict.checks.find((check) => check.id === 'no-remaining-failure').state).toBe('ng')
      expect(report.verdict.exitCode).toBe(1)
      expect(report.rows.at(-1).result).toBe(status)
    }
  })

  it('失敗が残っているのが優先(差分 0 件でも 1)', () => {
    expect(buildSaveAttemptsReport([attempt({ sendMode: 'full', status: 'write-failed', verified: false })]).verdict.exitCode).toBe(1)
  })

  it('base-mismatch → 同じ saveId で成功は「送り直しで成功」と数える(失敗の残りではない)', () => {
    const records = typicalThreeSaves()
    records[1] = { ...records[1], previousAttempt: { status: 'base-mismatch', mismatchKeys: ['core'] }, clientDiag: { attempt: 2, buildMs: 20, previousSaveTotalMs: 6000 } }
    const report = buildSaveAttemptsReport(records)
    expect(report.verdict.exitCode).toBe(0)
    expect(report.verdict.mismatchResolvedCount).toBe(1)
    expect(report.rows[1]).toMatchObject({ result: 'ok-after-mismatch', resendCount: 1, mismatchKeys: ['core'] })
    expect(report.verdict.checks.find((check) => check.id === 'mismatch-resend')).toMatchObject({ state: 'ok' })
  })

  it('「base-mismatch のまま」の行は食い違ったキーも出す', () => {
    const report = buildSaveAttemptsReport([attempt({ status: 'base-mismatch', verified: false, mismatchKeys: ['core', 'board'] })])
    expect(report.rows[0]).toMatchObject({ result: 'base-mismatch', mismatchKeys: ['core', 'board'] })
    expect(report.verdict.checks.find((check) => check.id === 'mismatch-resend').state).toBe('ng')
  })
})

describe('formatSaveAttemptsReport / formatJstDateTime', () => {
  it('JST の時刻', () => {
    expect(formatJstDateTime('2026-12-04T15:30:05.000Z')).toBe('2026-12-05 00:30:05')
    expect(formatJstDateTime('x')).toBe('—')
  })

  it('1 保存 1 行と判定を文字で出す(次の保存待ち・送り直しで成功・終了コード)', () => {
    const records = typicalThreeSaves()
    records[1] = { ...records[1], previousAttempt: { status: 'base-mismatch', mismatchKeys: ['core'] }, clientDiag: { attempt: 2, buildMs: 20, previousSaveTotalMs: 6000 } }
    const text = formatSaveAttemptsReport(buildSaveAttemptsReport(records), { classroomId: 'room', sinceIso: '2026-12-05T00:00:00.000Z' })
    expect(text).toContain('2026-12-05 10:05:00')
    expect(text).toContain('次の保存待ち')
    expect(text).toContain('送り直しで成功')
    expect(text).toContain('week:2026-12-01')
    expect(text).toContain('終了コード 0')
  })

  it('部品キーが 20 を超えて切られている(記録の数 > キーの数)ときは残りの数を出す', () => {
    const keys = Array.from({ length: 20 }, (_, index) => `week:2026-01-${String(index + 1).padStart(2, '0')}`)
    const text = formatSaveAttemptsReport(buildSaveAttemptsReport([attempt({ sendMode: 'full', sentPartCount: 35, sentPartKeys: keys })]), { classroomId: 'room', sinceIso: '2026-12-05T00:00:00.000Z' })
    expect(text).toContain('他 15')
  })
})

describe('判定の対象は「普段の保存」だけ(週の部品 2 個以下の差分・最終レビュー 2026-12-04)', () => {
  /** ds-1 の 4 回: 1 全量 / 2 テンプレの保存(先の週がまとめて送られる) / 3・4 普段の保存。 */
  function fourSaves() {
    const templateWeeks = Array.from({ length: 12 }, (_, index) => `week:2026-12-${String(index + 1).padStart(2, '0')}`)
    return [
      attempt({ saveId: 'a', savedAt: '2026-12-05T01:00:00.000Z', sendMode: 'full', sentPartCount: 30, requestBytes: 700 * 1024, clientDiag: { attempt: 1, buildMs: 300 } }),
      attempt({ saveId: 'b', savedAt: '2026-12-05T01:05:00.000Z', sentPartCount: 13, sentPartKeys: ['core', ...templateWeeks], requestBytes: 900 * 1024, clientDiag: { attempt: 1, buildMs: 200, previousSaveTotalMs: 6000 } }),
      attempt({ saveId: 'c', savedAt: '2026-12-05T01:10:00.000Z', sentPartCount: 2, sentPartKeys: ['board', 'week:2026-12-01'], clientDiag: { attempt: 1, buildMs: 180, previousSaveTotalMs: 9000 } }),
      attempt({ saveId: 'd', savedAt: '2026-12-05T01:15:00.000Z', sentPartCount: 1, sentPartKeys: ['week:2026-12-01'], clientDiag: { attempt: 1, buildMs: 150, previousSaveTotalMs: 2500 } }),
    ]
  }

  it('テンプレの保存(週の部品が 3 個以上)は 300KB 超・時間が長くても判定に入れない → 0', () => {
    const report = buildSaveAttemptsReport(fourSaves())
    expect(report.rows.map((row) => row.judged)).toEqual([false, false, true, true])
    expect(report.verdict.exitCode).toBe(0)
    expect(report.verdict.deltaCount).toBe(2)
    // 中央値は普段の保存 c(= 2500・d の記録から)だけ。テンプレの保存 b(= 9000)は入れない。
    expect(report.verdict.clientTotalMedianMs).toBe(2500)
  })

  it('対象外の差分の行には「判定の対象外(参考)」の印を出す', () => {
    const text = formatSaveAttemptsReport(buildSaveAttemptsReport(fourSaves()), { classroomId: 'room', sinceIso: '2026-12-05T00:00:00.000Z' })
    const lines = text.split('\n')
    expect(lines.find((line) => line.includes('10:05:00'))).toContain('判定の対象外(参考)')
    expect(lines.find((line) => line.includes('10:15:00'))).not.toContain('判定の対象外')
    expect(text).toContain('保存の通信の合計(端末)')
    expect(text).not.toContain('端末の合計 ')
  })

  it('週の部品がちょうど 2 個なら対象・3 個なら対象外', () => {
    const two = buildSaveAttemptsReport([attempt({ sentPartCount: 3, sentPartKeys: ['core', 'week:2026-12-01', 'week:2026-12-08'] })])
    expect(two.rows[0].judged).toBe(true)
    const three = buildSaveAttemptsReport([attempt({ sentPartCount: 3, sentPartKeys: ['week:2026-12-01', 'week:2026-12-08', 'week:2026-12-15'] })])
    expect(three.rows[0].judged).toBe(false)
  })

  it('記録されたキーが 20 個で切られている(sentPartCount > 20)保存は対象外', () => {
    const keys = ['core', 'board', ...Array.from({ length: 18 }, (_, index) => `x${index}`)]
    const report = buildSaveAttemptsReport([attempt({ sentPartCount: 25, sentPartKeys: keys })])
    expect(report.rows[0].judged).toBe(false)
  })

  it('対象の保存が 0 件(差分はテンプレの保存だけ)なら記録が足りない → 2(300KB 超でも 1 にしない)', () => {
    const report = buildSaveAttemptsReport(fourSaves().slice(0, 2))
    expect(report.verdict.exitCode).toBe(2)
    expect(report.verdict.checks.find((check) => check.id === 'delta-request-size').state).toBe('insufficient')
  })
})
