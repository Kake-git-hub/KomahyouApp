// 講習の自動割振を「ほかの講習期間」へも広げる(2026-12-04 オーナー決定・docs/spec-auto-assign-rules.md「ほかの講習期間への割振」)。
// 広げてよい講習 B の条件(全部満たす): A と別の講習 / 講師専用でない / その生徒の入力が countSubmitted / 希望コマが 0。

import { describe, expect, it } from 'vitest'

import type { SpecialSessionRow, SpecialSessionStudentInput } from '../special-data/specialSessionModel'
import {
  isDateAssignableForLectureItem,
  isLectureOutsideAllowedPeriods,
  resolveCrossSessionAssignableSessions,
} from './lectureCrossSessionAssign'
import { isLectureOutsideSessionPeriod } from './ScheduleBoardScreen'

function input(overrides: Partial<SpecialSessionStudentInput> = {}): SpecialSessionStudentInput {
  return {
    unavailableSlots: [],
    regularBreakSlots: [],
    subjectSlots: {},
    regularOnly: false,
    countSubmitted: true,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

function session(id: string, startDate: string, endDate: string, studentInputs: Record<string, SpecialSessionStudentInput>, extra: Partial<SpecialSessionRow> = {}): SpecialSessionRow {
  return {
    id,
    label: `講習${id}`,
    startDate,
    endDate,
    teacherInputs: {},
    studentInputs,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

const A = session('A', '2026-12-14', '2027-01-09', { s001: input({ subjectSlots: { 数: 4 } }) })

describe('resolveCrossSessionAssignableSessions', () => {
  it('B に出席不可日だけ(科目数 0)を提出した生徒は B が対象になる', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input({ unavailableSlots: ['2027-01-12_1'] }) })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' }).map((s) => s.id)).toEqual(['B'])
  })

  it('B に科目数を 1 つでも出している生徒は対象外', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input({ subjectSlots: { 英: 1, 数: 0 } }) })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' })).toEqual([])
  })

  it('科目数が 0 だけ(や負・小数で 0 に切り捨てられる値)なら希望コマ 0 として対象', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input({ subjectSlots: { 英: 0, 数: 0.5, 国: -1 } }) })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' }).map((s) => s.id)).toEqual(['B'])
  })

  it('B が未提出(countSubmitted でない)なら対象外', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input({ countSubmitted: false }) })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' })).toEqual([])
  })

  it('B にその生徒の入力が無ければ対象外', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s002: input() })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' })).toEqual([])
  })

  it('B が講師専用なら対象外', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input() }, { teacherOnly: true })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' })).toEqual([])
  })

  it('B が「通常のみ」(regularOnly)なら科目数があっても対象', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input({ regularOnly: true, subjectSlots: { 英: 3 } }) })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: 's001' }).map((s) => s.id)).toEqual(['B'])
  })

  it('A 自身は含めない', () => {
    const A0 = session('A', '2026-12-14', '2027-01-09', { s001: input() })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A0], sessionId: 'A', studentId: 's001' })).toEqual([])
  })

  it('B が 2 本なら開始日の昇順で両方', () => {
    const C = session('C', '2027-02-01', '2027-02-10', { s001: input() })
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input() })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [C, A, B], sessionId: 'A', studentId: 's001' }).map((s) => s.id)).toEqual(['B', 'C'])
  })

  it('sessionId・studentId が無いと空', () => {
    const B = session('B', '2027-01-11', '2027-01-31', { s001: input() })
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: undefined, studentId: 's001' })).toEqual([])
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: null })).toEqual([])
    expect(resolveCrossSessionAssignableSessions({ specialSessions: [A, B], sessionId: 'A', studentId: undefined })).toEqual([])
  })
})

describe('isLectureOutsideAllowedPeriods', () => {
  const range = { startDate: '2026-04-06', endDate: '2026-04-20' }
  const extra = { startDate: '2026-04-25', endDate: '2026-04-30' }
  const dates = ['2026-04-05', '2026-04-06', '2026-04-07', '2026-04-19', '2026-04-20', '2026-04-21', '2026-04-24', '2026-04-25', '2026-04-30', '2026-05-01']

  it('extraSessions が空なら isLectureOutsideSessionPeriod と同じ結果(境界日も)', () => {
    for (const dateKey of dates) {
      expect(isLectureOutsideAllowedPeriods(dateKey, range, []), dateKey).toBe(isLectureOutsideSessionPeriod(dateKey, range))
    }
    expect(isLectureOutsideAllowedPeriods('2026-04-05', null, [])).toBe(false)
    expect(isLectureOutsideAllowedPeriods('2026-04-05', undefined, [extra])).toBe(false)
  })

  it('ほかの講習の期間内(境界日を含む)なら期間外としない', () => {
    expect(isLectureOutsideAllowedPeriods('2026-04-24', range, [extra])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2026-04-25', range, [extra])).toBe(false)
    expect(isLectureOutsideAllowedPeriods('2026-04-30', range, [extra])).toBe(false)
    expect(isLectureOutsideAllowedPeriods('2026-05-01', range, [extra])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2026-04-21', range, [extra])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2026-04-20', range, [extra])).toBe(false)
  })
})

describe('isDateAssignableForLectureItem', () => {
  const extra = { startDate: '2026-04-25', endDate: '2026-04-30' }
  // 今の isDateWithinRange と同じ規則(startDate より前・endDate より後は不可。未設定側は制限なし)。
  const legacy = (dateKey: string, startDate?: string, endDate?: string) => !((startDate && dateKey < startDate) || (endDate && dateKey > endDate))
  const dates = ['2026-04-05', '2026-04-06', '2026-04-07', '2026-04-19', '2026-04-20', '2026-04-21', '2026-04-25', '2026-05-01']

  it('extraRanges が空なら今と同じ結果(期間あり・片側だけ・期間なし)', () => {
    const items = [
      { startDate: '2026-04-06', endDate: '2026-04-20' },
      { startDate: '2026-04-06' },
      { endDate: '2026-04-20' },
      {},
    ]
    for (const item of items) {
      for (const dateKey of dates) {
        expect(isDateAssignableForLectureItem(dateKey, item, []), `${JSON.stringify(item)} ${dateKey}`).toBe(legacy(dateKey, item.startDate, item.endDate))
      }
    }
  })

  it('ほかの講習の期間内(境界日を含む)なら候補にする', () => {
    const item = { startDate: '2026-04-06', endDate: '2026-04-20' }
    expect(isDateAssignableForLectureItem('2026-04-24', item, [extra])).toBe(false)
    expect(isDateAssignableForLectureItem('2026-04-25', item, [extra])).toBe(true)
    expect(isDateAssignableForLectureItem('2026-04-30', item, [extra])).toBe(true)
    expect(isDateAssignableForLectureItem('2026-05-01', item, [extra])).toBe(false)
    expect(isDateAssignableForLectureItem('2026-04-05', item, [extra])).toBe(false)
  })

  it('期間の無い項目は今どおりどの日も候補', () => {
    expect(isDateAssignableForLectureItem('2026-01-01', {}, [extra])).toBe(true)
  })
})

describe('戻した在庫・出し直しの扱い', () => {
  it('欠席や「ストックする」で戻した在庫(manual・A の期間)も、extraRanges に B の期間を渡すと B の期間の日で候補になる', () => {
    const returned = { startDate: '2026-12-14', endDate: '2027-01-09' }
    const extra = { startDate: '2027-01-11', endDate: '2027-01-31' }
    expect(isDateAssignableForLectureItem('2027-01-12', returned, [])).toBe(false)
    expect(isDateAssignableForLectureItem('2027-01-12', returned, [extra])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-01-11', returned, [extra])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-01-31', returned, [extra])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-02-01', returned, [extra])).toBe(false)
  })

  it('B に科目数を出し直すと B は対象から外れ、その期間の日の警告が戻る(データで決まる)', () => {
    const before = session('B', '2027-01-11', '2027-01-31', { s001: input({ unavailableSlots: ['2027-01-12_1'] }) })
    const after = session('B', '2027-01-11', '2027-01-31', { s001: input({ subjectSlots: { 数: 1 } }) })
    const range = { startDate: A.startDate, endDate: A.endDate }
    const resolve = (b: SpecialSessionRow) =>
      resolveCrossSessionAssignableSessions({ specialSessions: [A, b], sessionId: 'A', studentId: 's001' }).map((s) => ({ startDate: s.startDate, endDate: s.endDate }))
    expect(isLectureOutsideAllowedPeriods('2027-01-12', range, resolve(before))).toBe(false)
    expect(resolve(after)).toEqual([])
    expect(isLectureOutsideAllowedPeriods('2027-01-12', range, resolve(after))).toBe(true)
  })
})
