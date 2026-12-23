import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveGradeNumberFromBirthDate as resolveServerGradeNumber } from '../../functions/src/monthlyStudentCount'
import { resolveStudentGradeLabel as resolveAutoAssignGradeLabel } from '../components/auto-assign-rules/autoAssignRuleModel'
import { resolveCurrentStudentGradeLabel, resolveGraduationWithdrawDate, resolveManagedStudentGradeLabel, type StudentRow } from '../components/basic-data/basicDataModel'
import { resolveSchoolGradeLabel as resolveBoardGradeLabel } from '../components/schedule-board/ScheduleBoardScreen'
import { openStudentScheduleHtml } from './scheduleHtml'
import { getGradeLabel as getScheduleViewGradeLabel } from './scheduleViewData'
import {
  getSelectableStudentSubjectsForGrade,
  normalizeRequestedSubjectForBirthDate,
  normalizeRequestedSubjectForGrade,
  resolveDisplayedSubjectForBirthDate,
  resolveDisplayedSubjectForGrade,
  resolveEnrollmentYearFromBirthDateParts,
  resolveGradeLabelFromBirthDate,
  resolveGradeNumberFromBirthDate,
} from './studentGradeSubject'

describe('studentGradeSubject', () => {
  it('resolves school grade from birth date and reference date', () => {
    expect(resolveGradeLabelFromBirthDate('2015-05-10', '2026-03-25')).toBe('小4')
    expect(resolveGradeLabelFromBirthDate('2012-05-10', '2026-03-25')).toBe('中1')
  })

  // 2026-12-23 オーナー指示で改定(旧: 4/1 生まれを 4/2 以降と同じ学年に数えていた)。
  it('同じ学年は 4/2〜翌 4/1 生まれ(4/1 生まれは早生まれ=前日までと同じ学年)', () => {
    expect(resolveGradeLabelFromBirthDate('2012-04-01', '2026-05-09')).toBe('中3')
    expect(resolveGradeLabelFromBirthDate('2012-04-02', '2026-05-09')).toBe('中2')
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-05-09')).toBe('中2')
    expect(resolveGradeLabelFromBirthDate('2013-04-02', '2026-05-09')).toBe('中1')
  })

  it('advances grades on the April 1 school-year boundary, not on birthdays inside the year', () => {
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-03-31')).toBe('中1')
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-04-01')).toBe('中2')
    expect(resolveGradeLabelFromBirthDate('2012-04-02', '2026-03-31')).toBe('中1')
    expect(resolveGradeLabelFromBirthDate('2012-04-02', '2026-04-01')).toBe('中2')
  })

  it('maps math display subject to 算 for elementary grades', () => {
    expect(resolveDisplayedSubjectForGrade('数', '小4')).toBe('算')
    expect(resolveDisplayedSubjectForBirthDate('数', '2015-05-10', '2026-03-25')).toBe('算')
  })

  it('maps math display subject to 数 for middle and high grades', () => {
    expect(resolveDisplayedSubjectForGrade('算', '中1')).toBe('数')
    expect(resolveDisplayedSubjectForBirthDate('算', '2012-05-10', '2026-03-25')).toBe('数')
  })

  it('keeps 算国 displayed as-is', () => {
    expect(resolveDisplayedSubjectForGrade('算国', '小4')).toBe('算国')
    expect(resolveDisplayedSubjectForBirthDate('算国', '2012-05-10', '2026-03-25')).toBe('算国')
  })

  it('normalizes legacy elementary requested subjects for middle school students', () => {
    expect(normalizeRequestedSubjectForGrade('算', '中1')).toBe('数')
    expect(normalizeRequestedSubjectForGrade('算国', '中1')).toBe('数')
    expect(normalizeRequestedSubjectForBirthDate('算国', '2012-05-10', '2026-04-10')).toBe('数')
  })

  it('keeps elementary requested subjects for elementary students', () => {
    expect(normalizeRequestedSubjectForGrade('算', '小4')).toBe('算')
    expect(normalizeRequestedSubjectForGrade('算国', '小4')).toBe('算国')
    expect(normalizeRequestedSubjectForBirthDate('算国', '2015-05-10', '2026-03-25')).toBe('算国')
  })

  it('returns 算国 and 理社 only for elementary selectable subjects', () => {
    expect(getSelectableStudentSubjectsForGrade('小4')).toEqual(['算', '算国', '英', '国', '理', '社', '理社'])
    expect(getSelectableStudentSubjectsForGrade('中1')).toEqual(['数', '英', '国', '理', '社'])
    expect(getSelectableStudentSubjectsForGrade('高1')).toEqual(['数', '英', '国', '生', '物', '化', '社'])
    // 理社は算国と同じく小学限定の合体科目。中高の選択肢には出さない。
    expect(getSelectableStudentSubjectsForGrade('中1')).not.toContain('理社')
    expect(getSelectableStudentSubjectsForGrade('高1')).not.toContain('理社')
  })

  it('keeps 理社 displayed as-is (合体科目・学年不問の表示)', () => {
    expect(resolveDisplayedSubjectForGrade('理社', '小4')).toBe('理社')
    expect(resolveDisplayedSubjectForBirthDate('理社', '2015-05-10', '2026-03-25')).toBe('理社')
  })

  it('keeps 理社 for elementary but folds it to 理 for non-elementary requests', () => {
    expect(normalizeRequestedSubjectForGrade('理社', '小4')).toBe('理社')
    expect(normalizeRequestedSubjectForBirthDate('理社', '2015-05-10', '2026-03-25')).toBe('理社')
    expect(normalizeRequestedSubjectForGrade('理社', '中1')).toBe('理')
    expect(normalizeRequestedSubjectForBirthDate('理社', '2012-05-10', '2026-04-10')).toBe('理')
  })
})
// 4/1 生まれの学年(2026-12-23 オーナー指示)。入学年度の計算は権威 resolveEnrollmentYearFromBirthDateParts のほかに写し・別実装が
// あるので、3/31・4/1・4/2 の境界を全経路で固定する(保護者QRは parentSchedule.test.ts・在籍人数は monthlyStudentCount.test.ts も)。
describe('学年の境界は 4/1 と 4/2 の間(全経路で一致)', () => {
  afterEach(() => vi.unstubAllGlobals())

  function student(birthDate: string): StudentRow {
    return { id: 's001', name: '生徒A', displayName: '生徒A', email: '', entryDate: '2015-04-01', withdrawDate: '', birthDate }
  }

  // 日程表の別タブに埋め込まれる getGradeLabel(出荷される HTML の実体)を取り出す。
  function extractEmbeddedGradeLabel() {
    const write = vi.fn()
    const popup = { document: { open: vi.fn(), write, close: vi.fn() }, focus: vi.fn() } as unknown as Window
    vi.stubGlobal('window', { open: () => popup, setTimeout: (callback: () => void) => { callback(); return 0 } })
    openStudentScheduleHtml({
      cells: [],
      students: [student('2012-05-10')],
      regularLessons: [],
      defaultStartDate: '2026-03-24',
      defaultEndDate: '2026-03-24',
      titleLabel: 'テスト',
      classroomSettings: { closedWeekdays: [0], holidayDates: [], forceOpenDates: [] },
      targetWindow: popup,
    })
    const match = (write.mock.calls[0]?.[0] as string).match(/function getGradeLabel\(birthDate, referenceDate\)\s*\{([\s\S]*?)\n {6}\}/)
    expect(match).toBeTruthy()
    return new Function('birthDate', 'referenceDate', match![1]) as (birthDate: string, referenceDate: string) => string
  }

  it('入学年度: 4/1 以前の生まれは誕生年+6・4/2 以降は+7。日が欠けた値は従来どおり月だけで決める', () => {
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 3, 31)).toBe(2018)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 4, 1)).toBe(2018)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 4, 2)).toBe(2019)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 5, 1)).toBe(2019)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 1, 1)).toBe(2018)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 3, Number.NaN)).toBe(2018)
    expect(resolveEnrollmentYearFromBirthDateParts(2012, 4, Number.NaN)).toBe(2019)
  })

  it.each([
    // 誕生日, 年度末(2026-03-31)の学年, 新年度(2026-04-01)の学年
    ['2012-03-31', '中2', '中3'],
    ['2012-04-01', '中2', '中3'],
    ['2012-04-02', '中1', '中2'],
    ['2014-03-31', '小6', '中1'],
    ['2014-04-01', '小6', '中1'],
    ['2014-04-02', '小5', '小6'],
    ['2009-03-31', '高2', '高3'],
    ['2009-04-01', '高2', '高3'],
    ['2009-04-02', '高1', '高2'],
  ])('%s 生まれは 2026-03-31 に %s・2026-04-01 に %s', (birthDate, gradeBefore, gradeAfter) => {
    const embeddedGradeLabel = extractEmbeddedGradeLabel()
    for (const [dateKey, expected] of [['2026-03-31', gradeBefore], ['2026-04-01', gradeAfter]]) {
      const date = new Date(`${dateKey}T00:00:00`)
      expect(resolveGradeLabelFromBirthDate(birthDate, dateKey), `権威@${dateKey}`).toBe(expected)
      expect(resolveBoardGradeLabel(birthDate, date), `盤面@${dateKey}`).toBe(expected)
      expect(resolveCurrentStudentGradeLabel(student(birthDate), dateKey), `基本データ@${dateKey}`).toBe(expected)
      expect(resolveManagedStudentGradeLabel(student(birthDate), dateKey), `管理データ@${dateKey}`).toBe(expected)
      expect(resolveAutoAssignGradeLabel(birthDate, dateKey), `自動割振@${dateKey}`).toBe(expected)
      expect(getScheduleViewGradeLabel(birthDate, dateKey), `日程表@${dateKey}`).toBe(expected)
      expect(embeddedGradeLabel(birthDate, dateKey), `日程表の別タブ@${dateKey}`).toBe(expected)
      expect(resolveServerGradeNumber(birthDate, dateKey), `在籍人数の記録@${dateKey}`).toBe(resolveGradeNumberFromBirthDate(birthDate, dateKey))
    }
  })

  it('4/1 生まれ以外の結果は変わらない(2012 年の毎日を従来の「4 月未満なら +6」と突き合わせる)', () => {
    for (let time = Date.UTC(2012, 0, 1); time <= Date.UTC(2012, 11, 31); time += 86_400_000) {
      const date = new Date(time)
      const month = date.getUTCMonth() + 1
      const day = date.getUTCDate()
      const legacy = month < 4 ? 2018 : 2019
      expect(resolveEnrollmentYearFromBirthDateParts(2012, month, day), `${month}/${day}`).toBe(month === 4 && day === 1 ? 2018 : legacy)
    }
  })

  it('未就学の境目と卒業日も 4/1 と 4/2 の間', () => {
    expect(resolveCurrentStudentGradeLabel(student('2020-04-01'), '2026-04-01')).toBe('小1')
    expect(resolveCurrentStudentGradeLabel(student('2020-04-02'), '2026-04-01')).toBe('未就学')
    expect(resolveGraduationWithdrawDate('2008-03-31')).toBe('2026-03-31')
    expect(resolveGraduationWithdrawDate('2008-04-01')).toBe('2026-03-31')
    expect(resolveGraduationWithdrawDate('2008/4/1')).toBe('2026-03-31')
    expect(resolveGraduationWithdrawDate('2008-04-02')).toBe('2027-03-31')
  })

  it('盤面: 日が欠けた・壊れた生年月日は従来どおり月だけで決まる', () => {
    const date = new Date(2026, 4, 9)
    expect(resolveBoardGradeLabel('2012-03', date)).toBe('中3')
    expect(resolveBoardGradeLabel('2012-04', date)).toBe('中2')
    expect(resolveBoardGradeLabel('2012-04-xx', date)).toBe('中2')
    expect(resolveBoardGradeLabel('未定', date)).toBe('高3')
  })
})
