import { describe, expect, it } from 'vitest'
import {
  LECTURE_GRADE_PERIOD_GRADES,
  applyLectureGradePeriods,
  computeLectureOverallPeriod,
  describeNewSchoolYearGrades,
  formatLectureGradePeriodNote,
  hasLectureGradePeriods,
  resolveLectureStudentGrade,
  resolveStudentLecturePeriod,
  validateLectureGradePeriodRows,
} from './lectureGradePeriods'
import type { SpecialSessionRow } from './specialSessionModel'

// 学年は講習の開始日で引く(spec-special-session-submission §A-2-2)。
// 2027-03-20 時点で: 2011-06-01 生まれ = 中3(2026 年度)・2012-06-01 生まれ = 中2(4/1 に中3 になる)・2008-06-01 生まれ = 高3
const BIRTH_MIDDLE3 = '2011-06-01'
const BIRTH_MIDDLE2 = '2012-06-01'
const BIRTH_HIGH3 = '2008-06-01'

function makeSession(overrides: Partial<SpecialSessionRow> = {}): SpecialSessionRow {
  return {
    id: 'session_spring',
    label: '2027 春期講習',
    startDate: '2027-03-20',
    endDate: '2027-04-07',
    teacherInputs: {},
    studentInputs: {},
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
    ...overrides,
  }
}

const SPRING_BASE = { startDate: '2027-03-20', endDate: '2027-04-07' }
const MIDDLE3_LONG = { grades: ['中3'], startDate: '2027-03-20', endDate: '2027-04-14' }

describe('学年ごとの講習期間 (§A-2)', () => {
  it('学年の候補は小1〜高3 の 12 個', () => {
    expect(LECTURE_GRADE_PERIOD_GRADES).toEqual(['小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高1', '高2', '高3'])
  })

  it('学年の境目は 4/1 と 4/2 の間(4/1 生まれは早い方の学年の期間)', () => {
    const session = makeSession({ studentBasePeriod: SPRING_BASE, gradePeriods: [MIDDLE3_LONG] })
    expect(resolveStudentLecturePeriod(session, { birthDate: '2012-04-01' }).endDate).toBe('2027-04-14')
    expect(resolveStudentLecturePeriod(session, { birthDate: '2012-04-02' }).endDate).toBe('2027-04-07')
  })

  it('項目の無い講習はどの生徒も講習の期間(生年月日が無くても同じ)', () => {
    const session = makeSession({ startDate: '2026-12-14', endDate: '2027-01-09' })
    expect(hasLectureGradePeriods(session)).toBe(false)
    const expected = { startDate: '2026-12-14', endDate: '2027-01-09' }
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE3 })).toEqual(expected)
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE2 })).toEqual(expected)
    expect(resolveStudentLecturePeriod(session, {})).toEqual(expected)
    expect(resolveStudentLecturePeriod(session, null)).toEqual(expected)
    expect(resolveStudentLecturePeriod(session, undefined)).toEqual(expected)
  })

  it('標準 3/20〜4/7・中3 行 3/20〜4/14: 全体 3/20〜4/14・中3 は延長・中2 と生年月日なしは標準', () => {
    const session = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    expect(hasLectureGradePeriods(session)).toBe(true)
    expect(session.startDate).toBe('2027-03-20')
    expect(session.endDate).toBe('2027-04-14')
    expect(session.studentBasePeriod).toEqual(SPRING_BASE)
    expect(session.gradePeriods).toEqual([MIDDLE3_LONG])
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE3 })).toEqual({ startDate: '2027-03-20', endDate: '2027-04-14' })
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE2 })).toEqual(SPRING_BASE)
    expect(resolveStudentLecturePeriod(session, {})).toEqual(SPRING_BASE)
    expect(resolveStudentLecturePeriod(session, null)).toEqual(SPRING_BASE)
  })

  it('学年は開始日基準: 3/20 に中2(4/1 に中3 になる)の生徒は中2 の期間', () => {
    const session = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    expect(resolveLectureStudentGrade(session, BIRTH_MIDDLE2)).toBe('中2')
    expect(resolveLectureStudentGrade(session, BIRTH_MIDDLE3)).toBe('中3')
    expect(resolveLectureStudentGrade(session, undefined)).toBe('')
    expect(resolveLectureStudentGrade(session, 'not-a-date')).toBe('')
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE2 })).toEqual(SPRING_BASE)
  })

  it('標準より短い行(高3 行 3/20〜3/31): 高3 は短く、全体は標準のまま', () => {
    const shortRow = { grades: ['高3'], startDate: '2027-03-20', endDate: '2027-03-31' }
    expect(computeLectureOverallPeriod(SPRING_BASE, [shortRow])).toEqual(SPRING_BASE)
    const session = applyLectureGradePeriods(makeSession(), SPRING_BASE, [shortRow])
    expect(session.startDate).toBe('2027-03-20')
    expect(session.endDate).toBe('2027-04-07')
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_HIGH3 })).toEqual({ startDate: '2027-03-20', endDate: '2027-03-31' })
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE3 })).toEqual(SPRING_BASE)
  })

  it('標準の外の行(中3 行 4/8〜4/14): 全体 3/20〜4/14', () => {
    const outsideRow = { grades: ['中3'], startDate: '2027-04-08', endDate: '2027-04-14' }
    expect(computeLectureOverallPeriod(SPRING_BASE, [outsideRow])).toEqual({ startDate: '2027-03-20', endDate: '2027-04-14' })
    // 行の開始日が標準より前なら全体の開始日も前へ
    const earlierRow = { grades: ['中3'], startDate: '2027-03-15', endDate: '2027-03-25' }
    expect(computeLectureOverallPeriod(SPRING_BASE, [earlierRow])).toEqual({ startDate: '2027-03-15', endDate: '2027-04-07' })
  })

  it('行を全部消すと 2 項目がキーごと消え、全体の期間は標準に戻る', () => {
    const withRows = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    const cleared = applyLectureGradePeriods(withRows, SPRING_BASE, [])
    expect('studentBasePeriod' in cleared).toBe(false)
    expect('gradePeriods' in cleared).toBe(false)
    expect(cleared.startDate).toBe('2027-03-20')
    expect(cleared.endDate).toBe('2027-04-07')
    expect(hasLectureGradePeriods(cleared)).toBe(false)
    // 他の項目は残す
    expect(cleared.id).toBe('session_spring')
    expect(cleared.label).toBe('2027 春期講習')
  })

  it('行の検査', () => {
    expect(validateLectureGradePeriodRows([MIDDLE3_LONG])).toBeNull()
    expect(validateLectureGradePeriodRows([])).toBeNull()
    expect(validateLectureGradePeriodRows([
      MIDDLE3_LONG,
      { grades: ['中2', '中3'], startDate: '2027-03-20', endDate: '2027-04-10' },
    ])).toBe('中3 が 2 つの行に入っています。')
    expect(validateLectureGradePeriodRows([{ grades: [], startDate: '2027-03-20', endDate: '2027-04-10' }])).toBe('学年を選んでください。')
    expect(validateLectureGradePeriodRows([{ grades: ['中3'], startDate: '2027-04-10', endDate: '2027-04-01' }])).toBe('終了日は開始日より後にしてください。')
    // 1 日だけの行は許す
    expect(validateLectureGradePeriodRows([{ grades: ['中3'], startDate: '2027-04-10', endDate: '2027-04-10' }])).toBeNull()
  })

  it('一覧用の添え書き', () => {
    expect(formatLectureGradePeriodNote(makeSession())).toBe('')
    const longer = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    expect(formatLectureGradePeriodNote(longer)).toBe('（中3: 〜4/14）')
    const startDiffers = applyLectureGradePeriods(makeSession(), SPRING_BASE, [{ grades: ['中3'], startDate: '2027-03-25', endDate: '2027-04-14' }])
    expect(formatLectureGradePeriodNote(startDiffers)).toBe('（中3: 3/25〜4/14）')
    const twoRows = applyLectureGradePeriods(makeSession(), SPRING_BASE, [
      MIDDLE3_LONG,
      { grades: ['高3'], startDate: '2027-03-20', endDate: '2027-03-31' },
    ])
    expect(formatLectureGradePeriodNote(twoRows)).toBe('（中3: 〜4/14 / 高3: 〜3/31）')
  })

  it('4/1 をまたぐ講習だけ新学年を添える', () => {
    const spring = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    expect(describeNewSchoolYearGrades(spring, ['中2'])).toBe('新学年では中2→中3')
    const winter = makeSession({ startDate: '2026-12-14', endDate: '2027-01-09' })
    expect(describeNewSchoolYearGrades(winter, ['中2'])).toBe('')
    expect(describeNewSchoolYearGrades(spring, [])).toBe('')
  })
  // 作業 1 のレビュー指摘: 学年は「講習の開始日」で引く(今日の日付で引かない)ことを縛る。
  // 今日(2026-12)の学年で引くと 2012-06 生まれは中2 になり、以下は標準の期間に落ちて失敗する。
  it('開始日が別の年度の講習(2028-03-20 始まり)では 2012-06 生まれは中3 の行に当たる', () => {
    const base = { startDate: '2028-03-20', endDate: '2028-04-07' }
    const middle3Row = { grades: ['中3'], startDate: '2028-03-20', endDate: '2028-04-14' }
    const session = applyLectureGradePeriods(makeSession({ startDate: '2028-03-20', endDate: '2028-04-07' }), base, [middle3Row])
    expect(resolveLectureStudentGrade(session, BIRTH_MIDDLE2)).toBe('中3')
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE2 })).toEqual({ startDate: '2028-03-20', endDate: '2028-04-14' })
  })

  it('開始日が 4/1 より後の講習(4/2〜4/10)では 2012-06 生まれは中3 の行に当たる', () => {
    const base = { startDate: '2027-04-02', endDate: '2027-04-10' }
    const middle3Row = { grades: ['中3'], startDate: '2027-04-02', endDate: '2027-04-14' }
    const session = applyLectureGradePeriods(makeSession({ startDate: '2027-04-02', endDate: '2027-04-10' }), base, [middle3Row])
    expect(resolveLectureStudentGrade(session, BIRTH_MIDDLE2)).toBe('中3')
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_MIDDLE2 })).toEqual({ startDate: '2027-04-02', endDate: '2027-04-14' })
  })

  it('就学前(2020-06 生まれ・2027-03-20 始まり)は標準の期間', () => {
    const session = applyLectureGradePeriods(makeSession(), SPRING_BASE, [{ grades: ['小1'], startDate: '2027-03-20', endDate: '2027-04-14' }])
    expect(resolveLectureStudentGrade(session, '2020-06-01')).toBe('')
    expect(resolveStudentLecturePeriod(session, { birthDate: '2020-06-01' })).toEqual(SPRING_BASE)
  })

  it('卒業後(2008-06 生まれ・2027-04-02 始まり)は標準の期間', () => {
    const base = { startDate: '2027-04-02', endDate: '2027-04-10' }
    const session = applyLectureGradePeriods(makeSession({ startDate: '2027-04-02', endDate: '2027-04-10' }), base, [{ grades: ['高3'], startDate: '2027-04-02', endDate: '2027-04-14' }])
    expect(resolveLectureStudentGrade(session, BIRTH_HIGH3)).toBe('')
    expect(resolveStudentLecturePeriod(session, { birthDate: BIRTH_HIGH3 })).toEqual(base)
  })

  it('行の検査: 期間が欠けた行は「期間を選んでください。」', () => {
    expect(validateLectureGradePeriodRows([{ grades: ['中3'], startDate: '', endDate: '2027-04-14' }])).toBe('期間を選んでください。')
    expect(validateLectureGradePeriodRows([{ grades: ['中3'], startDate: '2027-03-20', endDate: '' }])).toBe('期間を選んでください。')
  })

  it('一覧の添え書き: 1 行に複数学年は学年順に並べて「・」でつなぐ', () => {
    const session = applyLectureGradePeriods(makeSession(), SPRING_BASE, [{ grades: ['中3', '中1', '中2'], startDate: '2027-03-20', endDate: '2027-04-14' }])
    expect(formatLectureGradePeriodNote(session)).toBe('（中1・中2・中3: 〜4/14）')
  })

  it('新学年の注記: 高3 は「高3→卒業」・複数学年は学年順に「、」でつなぐ', () => {
    const spring = applyLectureGradePeriods(makeSession(), SPRING_BASE, [MIDDLE3_LONG])
    expect(describeNewSchoolYearGrades(spring, ['高3'])).toBe('新学年では高3→卒業')
    expect(describeNewSchoolYearGrades(spring, ['高3', '中2'])).toBe('新学年では中2→中3、高3→卒業')
  })
})
