// 学年ごとの講習期間(2026-12-04 オーナー確定・spec-special-session-submission §A-2-4・INV-09 / INV-06)の盤面への配線。
// 生徒の期間は resolveStudentLecturePeriod の 1 本だけで決め、未消化講習の項目・自動割振の候補日・警告「講習期間内割振」・
// 「未消化振替も同時に」の候補日が同じ生徒で同じ期間になることを固定する。
// 前半は純関数と既存の export の組み合わせ、後半は描画テスト環境が無いので字面で固定する(作法は lectureCrossSessionAssign.wiring.test.ts と同じ)。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { applyLectureGradePeriods, resolveStudentLecturePeriod } from '../special-data/lectureGradePeriods'
import type { SpecialSessionRow, SpecialSessionStudentInput } from '../special-data/specialSessionModel'
import { isDateAssignableForLectureItem, isLectureOutsideAllowedPeriods } from './lectureCrossSessionAssign'
import { buildLecturePendingItemsByEntryKey, buildLectureStockEntries } from './lectureStock'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
const LEDGER_TS = readFileSync(fileURLToPath(new URL('../../utils/studentLessonLedger.ts', import.meta.url)), 'utf8')

// 2027-03-20 時点で 2011-06-01 生まれ = 中3・2012-06-01 生まれ = 中2
const MIDDLE3 = { id: 's_m3', birthDate: '2011-06-01' }
const MIDDLE2 = { id: 's_m2', birthDate: '2012-06-01' }

function input(subjectSlots: Record<string, number>): SpecialSessionStudentInput {
  return { unavailableSlots: [], regularBreakSlots: [], subjectSlots, regularOnly: false, countSubmitted: true, updatedAt: '2027-03-01T00:00:00.000Z' }
}

// 標準 3/20〜4/7・中3 行 3/20〜4/14
const SPRING = applyLectureGradePeriods<SpecialSessionRow>({
  id: 'sess_spring', label: '春期講習', startDate: '2027-03-20', endDate: '2027-04-07',
  teacherInputs: {}, studentInputs: { s_m3: input({ 数: 1 }), s_m2: input({ 数: 1 }) },
  createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z',
}, { startDate: '2027-03-20', endDate: '2027-04-07' }, [{ grades: ['中3'], startDate: '2027-03-20', endDate: '2027-04-14' }])

// つなぎ機能のほかの講習の期間(その生徒が出席不可日だけを出した講習)
const EXTRA_RANGE = { startDate: '2027-04-08', endDate: '2027-04-12' }

function pendingItemOf(studentId: string) {
  const map = buildLecturePendingItemsByEntryKey({
    rawLectureStockEntries: buildLectureStockEntries({ specialSessions: [SPRING], students: [], referenceDate: '2027-03-01' }),
    specialSessions: [SPRING],
    manualLectureStockCounts: {},
    manualLectureStockOrigins: {},
    fallbackLectureStockStudents: {},
    students: [MIDDLE3, MIDDLE2],
  })
  const item = map.get(`${studentId}__sess_spring`)?.pendingItems[0]
  if (!item) throw new Error(`no pending item for ${studentId}`)
  return item
}

describe('学年ごとの講習期間: 警告と自動割振の候補日 (§A-2-4)', () => {
  it('警告「講習期間内割振」: 中2 の講習コマを 4/10 に置くと出る・中3 は出ない', () => {
    expect(isLectureOutsideAllowedPeriods('2027-04-10', resolveStudentLecturePeriod(SPRING, MIDDLE2), [])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2027-04-10', resolveStudentLecturePeriod(SPRING, MIDDLE3), [])).toBe(false)
    // 中2 も標準の期間の中なら出ない
    expect(isLectureOutsideAllowedPeriods('2027-04-07', resolveStudentLecturePeriod(SPRING, MIDDLE2), [])).toBe(false)
  })

  it('自動割振の候補日: 中2 は 4/8 以降が入らない・中3 は 4/14 まで入る(警告と同じ期間)', () => {
    const middle2Item = pendingItemOf('s_m2')
    expect(isDateAssignableForLectureItem('2027-04-07', middle2Item, [])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-04-08', middle2Item, [])).toBe(false)
    expect(isDateAssignableForLectureItem('2027-04-14', middle2Item, [])).toBe(false)
    const middle3Item = pendingItemOf('s_m3')
    expect(isDateAssignableForLectureItem('2027-04-14', middle3Item, [])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-04-15', middle3Item, [])).toBe(false)
    // 候補日と警告が同じ生徒で同じ期間(非対称を作らない)
    for (const dateKey of ['2027-03-19', '2027-03-20', '2027-04-07', '2027-04-08', '2027-04-14', '2027-04-15']) {
      for (const student of [MIDDLE2, MIDDLE3]) {
        const item = pendingItemOf(student.id)
        expect(isDateAssignableForLectureItem(dateKey, item, []), `${student.id} ${dateKey}`)
          .toBe(!isLectureOutsideAllowedPeriods(dateKey, resolveStudentLecturePeriod(SPRING, student), []))
      }
    }
  })

  it('つなぎ機能の期間を足したときは、その期間も警告なし・候補に入る(併用)', () => {
    const middle2Period = resolveStudentLecturePeriod(SPRING, MIDDLE2)
    expect(isLectureOutsideAllowedPeriods('2027-04-10', middle2Period, [EXTRA_RANGE])).toBe(false)
    expect(isLectureOutsideAllowedPeriods('2027-04-13', middle2Period, [EXTRA_RANGE])).toBe(true)
    const middle2Item = pendingItemOf('s_m2')
    expect(isDateAssignableForLectureItem('2027-04-10', middle2Item, [EXTRA_RANGE])).toBe(true)
    expect(isDateAssignableForLectureItem('2027-04-13', middle2Item, [EXTRA_RANGE])).toBe(false)
  })

  it('名簿で引けない生徒(managedStudentId が無い・名前だけの講習コマ)は標準の期間で判定する(全体の期間や中3 の行の期間を使わない)', () => {
    // 盤面は studentId が無い・名簿に無いとき resolveStudentLecturePeriod(session, undefined) を呼ぶ(下の「盤面の配線」で字面を固定)。
    const unknownPeriod = resolveStudentLecturePeriod(SPRING, undefined)
    expect(unknownPeriod).toEqual({ startDate: '2027-03-20', endDate: '2027-04-07' })
    expect(isLectureOutsideAllowedPeriods('2027-04-08', unknownPeriod, [])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2027-04-14', unknownPeriod, [])).toBe(true)
    expect(isLectureOutsideAllowedPeriods('2027-04-07', unknownPeriod, [])).toBe(false)
  })
})

describe('学年ごとの講習期間: 盤面の配線', () => {
  it('未消化講習の項目は生徒を渡して作る(盤面・生徒授業台帳)', () => {
    expect(BOARD_TSX).toMatch(/fallbackLectureStockStudents,\n(?:\s*\/\/.*\n)?\s+students,\n\s+\}\), \[fallbackLectureStockStudents, [^\]]*students\]\)/u)
    expect(LEDGER_TS).toMatch(/fallbackLectureStockStudents: boardState\.fallbackLectureStockStudents \?\? \{\},\n(?:\s*\/\/.*\n)?\s+students,\n\s+\}\)/u)
  })

  it('警告「講習期間内割振」はその生徒の期間(resolveStudentLecturePeriod を通す使い回しの関数)で見る', () => {
    expect(BOARD_TSX).toContain('const resolveStudentLecturePeriodCached = useMemo(')
    expect(BOARD_TSX).toContain('resolveStudentLecturePeriod(session, studentId ? studentById.get(studentId) : undefined)')
    expect(BOARD_TSX).toContain('const session = resolveStudentLecturePeriodCached(managedStudent?.id ?? student.managedStudentId, student.specialSessionId)')
  })

  it('「未消化振替も同時に」の候補日はトリガーした講習のその生徒の期間', () => {
    expect(BOARD_TSX).toContain('period: resolveStudentLecturePeriod(makeupSession, managedStudent),')
    expect(BOARD_TSX).toContain('if (!isDateWithinRange(cell.dateKey, params.period.startDate, params.period.endDate)) return null')
    expect(BOARD_TSX).not.toContain('if (!isDateWithinRange(cell.dateKey, params.session.startDate, params.session.endDate)) return null')
  })
})
