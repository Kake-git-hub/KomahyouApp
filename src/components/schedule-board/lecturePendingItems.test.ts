import { describe, expect, it } from 'vitest'
import {
  buildLectureStockEntries,
  sumLectureStockRequestedCount,
  buildLectureStockKey,
  buildLecturePendingItemsByEntryKey,
  type LecturePendingScopedEntry,
} from './lectureStock'
import { lectureSpecialSessions, lectureStockReferenceDate, lectureStudents } from './__fixtures__/sampleLectureStock'
import { applyLectureGradePeriods } from '../special-data/lectureGradePeriods'
import type { SpecialSessionRow, SpecialSessionStudentInput } from '../special-data/specialSessionModel'

// 未消化講習の残数（デルタ台帳適用後の pending items）のゴールデン。
//
// 講習残数は盤面を走査せず、提出希望数(requestedCount)の pending 展開に
// manualLectureStockCounts のデルタ台帳（負=session 配置消費・正=盤面戻し/繰越）を適用して算出する
// (spec-lecture-stock データモデル・仕様監査2026-07 領域5 C2 で明文化)。
// 既存の lectureStockSnapshot.test.ts は希望数(buildLectureStockEntries)のみ固定しており、
// デルタ適用後の残数は本ファイルが唯一の自動ゲート。
//
// ★回帰観点（符号・順序を触ると残数が静かにズレる）:
//   - 負デルタは該当 stockKey の pending 展開の先頭から個数分だけ削る（他科目・他セッションに波及しない）
//   - 負デルタ超過は 0 にクランプ（マイナス残を作らない）
//   - 正デルタは manualLectureStockOrigins のメタデータを先頭から対応付けて manual 項目として追加
//
// 意図的に仕様を変えたときだけ
//   npx vitest -u src/components/schedule-board/lecturePendingItems.test.ts
// で更新し、差分が仕様どおりか目視確認する。

const rawLectureStockEntries = buildLectureStockEntries({
  specialSessions: lectureSpecialSessions,
  students: lectureStudents,
  referenceDate: lectureStockReferenceDate,
})

function buildPending(params?: {
  manualLectureStockCounts?: Record<string, number>
  manualLectureStockOrigins?: Record<string, { displayName: string; sessionId?: string; originDateKey?: string; originSlotNumber?: number }[]>
  fallbackLectureStockStudents?: Record<string, { displayName: string; subject?: string }>
}) {
  return buildLecturePendingItemsByEntryKey({
    rawLectureStockEntries,
    specialSessions: lectureSpecialSessions,
    manualLectureStockCounts: params?.manualLectureStockCounts ?? {},
    manualLectureStockOrigins: params?.manualLectureStockOrigins ?? {},
    fallbackLectureStockStudents: params?.fallbackLectureStockStudents ?? {},
  })
}

function digest(map: Map<string, LecturePendingScopedEntry>): string {
  return Array.from(map.entries())
    .map(([scopeKey, entry]) => {
      const items = entry.pendingItems.map((item) => `${item.subject}(${item.source})`).join(' ')
      return `${scopeKey} | ${entry.displayName} | 残${entry.pendingItems.length} | ${items}`
    })
    .join('\n')
}

function subjectCounts(entry: LecturePendingScopedEntry | undefined): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const item of entry?.pendingItems ?? []) {
    counts[item.subject] = (counts[item.subject] ?? 0) + 1
  }
  return counts
}

const SUMMER_MATH_KEY = buildLectureStockKey('s_a', '数', 'sess_summer')

describe('未消化講習の残数ゴールデン (buildLecturePendingItemsByEntryKey)', () => {
  it('デルタ無し: 提出希望数がそのまま pending 展開される(s_a 夏期は数3+英2=5)', () => {
    const map = buildPending()
    const summer = map.get('s_a__sess_summer')
    expect(subjectCounts(summer)).toEqual({ 数: 3, 英: 2 })
    expect(summer?.pendingItems.every((item) => item.source === 'session')).toBe(true)
    // 別セッションは別スコープ（冬期 数1 は夏期に混ざらない）
    expect(subjectCounts(map.get('s_a__sess_winter'))).toEqual({ 数: 1 })
  })

  it('配置1回(負デルタ-1)で該当科目だけがちょうど1減る(数3→2・英2は不変)', () => {
    const map = buildPending({ manualLectureStockCounts: { [SUMMER_MATH_KEY]: -1 } })
    expect(subjectCounts(map.get('s_a__sess_summer'))).toEqual({ 数: 2, 英: 2 })
    // 他生徒・他セッションに波及しない
    expect(subjectCounts(map.get('s_a__sess_winter'))).toEqual({ 数: 1 })
    expect(subjectCounts(map.get('s_d__sess_summer'))).toEqual({ 国: 2 })
  })

  it('負デルタが希望数を超えても0にクランプ(マイナス残を作らない)', () => {
    const map = buildPending({ manualLectureStockCounts: { [SUMMER_MATH_KEY]: -99 } })
    expect(subjectCounts(map.get('s_a__sess_summer'))).toEqual({ 英: 2 })
  })

  it('正デルタ(戻し/繰越)は manual 項目として追加され、fallback の表示名・科目を使う(name:キーは studentId null)', () => {
    const manualKey = buildLectureStockKey('name:体験 太郎', '理')
    const map = buildPending({
      manualLectureStockCounts: { [manualKey]: 1 },
      fallbackLectureStockStudents: { [manualKey]: { displayName: '体験太郎', subject: '理' } },
    })
    const entry = map.get('name:体験 太郎__-')
    expect(entry?.studentId).toBeNull()
    expect(entry?.displayName).toBe('体験太郎')
    expect(entry?.pendingItems).toEqual([
      expect.objectContaining({ stockKey: manualKey, subject: '理', source: 'manual' }),
    ])
  })

  it('正デルタは manualLectureStockOrigins のメタデータを先頭から対応付ける(sessionId解決・元日付引き継ぎ)', () => {
    const manualKey = buildLectureStockKey('s_a', '数', 'sess_summer')
    const map = buildPending({
      manualLectureStockCounts: { [manualKey]: 1 },
      manualLectureStockOrigins: {
        [manualKey]: [{ displayName: '青木太郎', sessionId: 'sess_summer', originDateKey: '2026-07-25', originSlotNumber: 3 }],
      },
    })
    const manualItems = map.get('s_a__sess_summer')?.pendingItems.filter((item) => item.source === 'manual')
    expect(manualItems).toEqual([
      expect.objectContaining({
        sessionId: 'sess_summer',
        sessionLabel: '夏期講習',
        originDateKey: '2026-07-25',
        originSlotNumber: 3,
      }),
    ])
  })

  it('同一スコープ内で負デルタ(超過消費)と正デルタ(戻し)が別キーに混在しても互いに干渉せず、残が負に振れない', () => {
    const summerEngKey = buildLectureStockKey('s_a', '英', 'sess_summer')
    const map = buildPending({
      manualLectureStockCounts: {
        [SUMMER_MATH_KEY]: -99,
        [summerEngKey]: 1,
      },
      manualLectureStockOrigins: {
        [summerEngKey]: [{ displayName: '青木太郎', sessionId: 'sess_summer', originDateKey: '2026-07-28' }],
      },
    })
    const summer = map.get('s_a__sess_summer')
    // 数は0にクランプ(超過消費がマイナス残にならない)・英は session 2 + 戻し(manual) 1 = 3
    expect(subjectCounts(summer)).toEqual({ 英: 3 })
    expect(summer?.pendingItems.filter((item) => item.source === 'manual')).toHaveLength(1)
    expect(summer?.pendingItems.length).toBe(3)
  })

  it('正デルタ複数件は manualLectureStockOrigins のメタデータが投入順(FIFO)どおりに対応する', () => {
    const manualKey = buildLectureStockKey('s_a', '数', 'sess_summer')
    const map = buildPending({
      manualLectureStockCounts: { [manualKey]: 2 },
      manualLectureStockOrigins: {
        [manualKey]: [
          { displayName: '青木太郎', sessionId: 'sess_summer', originDateKey: '2026-07-22' },
          { displayName: '青木太郎', sessionId: 'sess_summer', originDateKey: '2026-07-29' },
        ],
      },
    })
    const manualItems = map.get('s_a__sess_summer')?.pendingItems.filter((item) => item.source === 'manual')
    expect(manualItems?.map((item) => item.originDateKey)).toEqual(['2026-07-22', '2026-07-29'])
  })

  it('代表シナリオ(消費+戻し+繰越の混在)の残数がゴールデンと一致する', () => {
    const trialKey = buildLectureStockKey('name:体験 太郎', '理')
    const map = buildPending({
      manualLectureStockCounts: {
        [SUMMER_MATH_KEY]: -1,
        [trialKey]: 1,
      },
      fallbackLectureStockStudents: { [trialKey]: { displayName: '体験太郎', subject: '理' } },
    })
    expect(digest(map)).toMatchSnapshot()
  })
})

// 「後から出席可能に変更」(黄色コマ・2026-07-18): pending item が持つ unavailableSlots は
// 実効不可(unavailableSlots − reopenedSlots)。自動割振の候補フィルタ(item.unavailableSlots)が
// 黄色化済みコマを避け続ける巻き戻り(resolveEffectiveUnavailableSlots を外す)を検知する。
describe('pending item の unavailableSlots は実効不可(reopenedSlots を除外)', () => {
  const reopenSession = {
    id: 'sess_reopen',
    label: '夏期講習',
    startDate: '2026-07-21',
    endDate: '2026-08-28',
    teacherInputs: {},
    studentInputs: {
      s_r: {
        unavailableSlots: ['2026-07-25_3', '2026-07-26_2'],
        reopenedSlots: ['2026-07-25_3'],
        regularBreakSlots: [],
        subjectSlots: { 数: 1 },
        regularOnly: false,
        countSubmitted: true,
        updatedAt: '2026-07-18T00:00:00.000Z',
      },
    },
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-18T00:00:00.000Z',
  }
  const reopenStudents = [{
    id: 's_r',
    name: '黄色 太郎',
    displayName: '黄色',
    email: 'r@example.com',
    entryDate: '2025-04-01',
    withdrawDate: '未定',
    birthDate: '2012-05-01',
  }]

  it('session 由来 / manual(正デルタ)由来の両方で reopened コマが除外される', () => {
    const rawEntries = buildLectureStockEntries({
      specialSessions: [reopenSession],
      students: reopenStudents,
      referenceDate: lectureStockReferenceDate,
    })
    const manualKey = buildLectureStockKey('s_r', '数', 'sess_reopen')
    const map = buildLecturePendingItemsByEntryKey({
      rawLectureStockEntries: rawEntries,
      specialSessions: [reopenSession],
      manualLectureStockCounts: { [manualKey]: 1 },
      manualLectureStockOrigins: { [manualKey]: [{ displayName: '黄色', sessionId: 'sess_reopen' }] },
      fallbackLectureStockStudents: {},
    })
    const items = map.get('s_r__sess_reopen')?.pendingItems ?? []
    expect(items.length).toBe(2)
    for (const item of items) {
      expect(item.unavailableSlots).toEqual(['2026-07-26_2'])
    }
  })
})

// 手動テスト No.119(2026-08-29): 「未消化講習」バッジは行数(生徒×講習期間)ではなく**未消化コマ数の合計**。
// 「未消化振替」バッジ(残コマ数合計)と単位を揃える。行数(entries.length)へ戻すと、同じ生徒の2コマ目以降で
// バッジが動かず「欠席にしても未消化講習に戻らない」と誤認される(No.118)。
describe('sumLectureStockRequestedCount (未消化講習バッジの単位=コマ数合計)', () => {
  it('全エントリの requestedCount を合計する(行数ではない)', () => {
    const entries = [
      { requestedCount: 3 }, // 生徒A: 3コマ
      { requestedCount: 1 }, // 生徒B: 1コマ
    ]
    expect(sumLectureStockRequestedCount(entries)).toBe(4) // 行数(2)ではなくコマ数(4)
  })

  it('空配列は0・負値は0として扱う', () => {
    expect(sumLectureStockRequestedCount([])).toBe(0)
    expect(sumLectureStockRequestedCount([{ requestedCount: -1 }, { requestedCount: 2 }])).toBe(2)
  })
})

// 学年ごとの講習期間(2026-12-04 オーナー確定・spec-special-session-submission §A-2-4・INV-09)。
// 未消化講習の項目の期間(startDate / endDate)はその生徒の期間(resolveStudentLecturePeriod)。
// 自動割振の候補日・週の用意は項目の期間に追従する。students を渡さない呼び出しと、項目の無い講習は今と同じ。
describe('学年ごとの講習期間: 未消化講習の項目の期間 (§A-2-4)', () => {
  // 2027-03-20 時点で 2011-06-01 生まれ = 中3・2012-06-01 生まれ = 中2
  const gradeStudents = [
    { id: 's_m3', birthDate: '2011-06-01' },
    { id: 's_m2', birthDate: '2012-06-01' },
  ]
  function input(subjectSlots: Record<string, number>): SpecialSessionStudentInput {
    return { unavailableSlots: [], regularBreakSlots: [], subjectSlots, regularOnly: false, countSubmitted: true, updatedAt: '2027-03-01T00:00:00.000Z' }
  }
  function springSession(withRows: boolean): SpecialSessionRow {
    const base: SpecialSessionRow = {
      id: 'sess_spring', label: '春期講習', startDate: '2027-03-20', endDate: '2027-04-07',
      teacherInputs: {}, studentInputs: { s_m3: input({ 数: 2 }), s_m2: input({ 英: 1 }) },
      createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
    }
    return withRows
      ? applyLectureGradePeriods(base, { startDate: '2027-03-20', endDate: '2027-04-07' }, [{ grades: ['中3'], startDate: '2027-03-20', endDate: '2027-04-14' }])
      : base
  }
  const M3_MANUAL_KEY = buildLectureStockKey('s_m3', '数', 'sess_spring')
  const M2_MANUAL_KEY = buildLectureStockKey('s_m2', '英', 'sess_spring')

  function build(session: SpecialSessionRow, withStudents: boolean) {
    const raw = buildLectureStockEntries({ specialSessions: [session], students: [], referenceDate: '2027-03-01' })
    return buildLecturePendingItemsByEntryKey({
      rawLectureStockEntries: raw,
      specialSessions: [session],
      manualLectureStockCounts: { [M3_MANUAL_KEY]: 1, [M2_MANUAL_KEY]: 1 },
      manualLectureStockOrigins: {
        [M3_MANUAL_KEY]: [{ displayName: '生徒A', sessionId: 'sess_spring', originDateKey: '2027-03-22', originSlotNumber: 1 }],
        [M2_MANUAL_KEY]: [{ displayName: '生徒B', sessionId: 'sess_spring', originDateKey: '2027-03-22', originSlotNumber: 2 }],
      },
      fallbackLectureStockStudents: {},
      ...(withStudents ? { students: gradeStudents } : {}),
    })
  }
  function periods(map: Map<string, LecturePendingScopedEntry>, scopeKey: string) {
    return (map.get(scopeKey)?.pendingItems ?? []).map((item) => `${item.source}:${item.startDate}~${item.endDate}`)
  }

  it('中3 は提出分も手動で戻した分も 3/20〜4/14・中2 は 3/20〜4/7', () => {
    const map = build(springSession(true), true)
    // 提出 数2 + 戻し 1 (残数は今と同じ)
    expect(periods(map, 's_m3__sess_spring')).toEqual([
      'session:2027-03-20~2027-04-14',
      'session:2027-03-20~2027-04-14',
      'manual:2027-03-20~2027-04-14',
    ])
    expect(periods(map, 's_m2__sess_spring')).toEqual([
      'session:2027-03-20~2027-04-07',
      'manual:2027-03-20~2027-04-07',
    ])
  })

  it('students を渡さないと今と同じ(講習の startDate / endDate = 全体の期間)', () => {
    const map = build(springSession(true), false)
    for (const scopeKey of ['s_m3__sess_spring', 's_m2__sess_spring']) {
      for (const label of periods(map, scopeKey)) expect(label.split(':')[1]).toBe('2027-03-20~2027-04-14')
    }
  })

  it('項目の無い講習は students を渡しても今と同じ', () => {
    const withStudents = build(springSession(false), true)
    const withoutStudents = build(springSession(false), false)
    expect(Array.from(withStudents.entries())).toEqual(Array.from(withoutStudents.entries()))
    for (const label of periods(withStudents, 's_m3__sess_spring')) expect(label.split(':')[1]).toBe('2027-03-20~2027-04-07')
  })

  it('名簿に居ない生徒は標準の期間(学年が引けない)', () => {
    const map = buildLecturePendingItemsByEntryKey({
      rawLectureStockEntries: buildLectureStockEntries({ specialSessions: [springSession(true)], students: [], referenceDate: '2027-03-01' }),
      specialSessions: [springSession(true)],
      manualLectureStockCounts: {},
      manualLectureStockOrigins: {},
      fallbackLectureStockStudents: {},
      students: [],
    })
    for (const label of periods(map, 's_m3__sess_spring')) expect(label.split(':')[1]).toBe('2027-03-20~2027-04-07')
  })
})
