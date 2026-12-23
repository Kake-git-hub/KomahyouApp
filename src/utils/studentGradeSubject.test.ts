import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveGradeNumberFromBirthDate as resolveServerGradeNumber } from '../../functions/src/monthlyStudentCount'
import { resolveStudentGradeLabel as resolveAutoAssignGradeLabel } from '../components/auto-assign-rules/autoAssignRuleModel'
import { resolveCurrentStudentGradeLabel, resolveManagedStudentGradeLabel, type StudentRow } from '../components/basic-data/basicDataModel'
import { resolveSchoolGradeLabel as resolveBoardGradeLabel } from '../components/schedule-board/boardFoundation'
import { openStudentScheduleHtml } from './scheduleHtml'
import { getGradeLabel as getScheduleViewGradeLabel } from './scheduleViewData'
import {
  resolveGradeNumberFromBirthDate,
  getSelectableStudentSubjectsForGrade,
  normalizeRequestedSubjectForBirthDate,
  normalizeRequestedSubjectForGrade,
  resolveDisplayedSubjectForBirthDate,
  resolveDisplayedSubjectForGrade,
  resolveGradeLabelFromBirthDate,
} from './studentGradeSubject'

describe('studentGradeSubject', () => {
  it('resolves school grade from birth date and reference date', () => {
    expect(resolveGradeLabelFromBirthDate('2015-05-10', '2026-03-25')).toBe('小4')
    expect(resolveGradeLabelFromBirthDate('2012-05-10', '2026-03-25')).toBe('中1')
  })

  it('uses the April 1 to next March 31 school-year grouping', () => {
    expect(resolveGradeLabelFromBirthDate('2012-04-01', '2026-05-09')).toBe('中2')
    expect(resolveGradeLabelFromBirthDate('2012-04-02', '2026-05-09')).toBe('中2')
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-05-09')).toBe('中1')
    expect(resolveGradeLabelFromBirthDate('2013-04-02', '2026-05-09')).toBe('中1')
  })

  it('advances grades on the April 1 school-year boundary, not on birthdays inside the year', () => {
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-03-31')).toBe('小6')
    expect(resolveGradeLabelFromBirthDate('2013-04-01', '2026-04-01')).toBe('中1')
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

// 4/1 生まれは 4/2 以降の生まれと同じ学年に数える(オーナー指示 2026-12-23・spec-basic-data §B)。
// 入学年度の計算は写し・別実装があるので、境目を全経路で突き合わせる(保護者QRは parentSchedule.test.ts)。
describe('学年の境目は 3/31 と 4/1 の間(全経路で一致)', () => {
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

  it.each([
    // 誕生日, 年度末(2026-03-31)の学年, 新年度(2026-04-01)の学年
    ['2013-03-31', '中1', '中2'],
    ['2013-04-01', '小6', '中1'],
    ['2013-04-02', '小6', '中1'],
    ['2009-03-31', '高2', '高3'],
    ['2009-04-01', '高1', '高2'],
    ['2009-04-02', '高1', '高2'],
  ])('%s 生まれは 2026-03-31 に %s・2026-04-01 に %s', (birthDate, gradeBefore, gradeAfter) => {
    const embeddedGradeLabel = extractEmbeddedGradeLabel()
    for (const [dateKey, expected] of [['2026-03-31', gradeBefore], ['2026-04-01', gradeAfter]]) {
      expect(resolveGradeLabelFromBirthDate(birthDate, dateKey), `権威@${dateKey}`).toBe(expected)
      expect(resolveBoardGradeLabel(birthDate, new Date(`${dateKey}T00:00:00`)), `盤面@${dateKey}`).toBe(expected)
      expect(resolveCurrentStudentGradeLabel(student(birthDate), dateKey), `基本データ@${dateKey}`).toBe(expected)
      expect(resolveManagedStudentGradeLabel(student(birthDate), dateKey), `管理データ@${dateKey}`).toBe(expected)
      expect(resolveAutoAssignGradeLabel(birthDate, dateKey), `自動割振@${dateKey}`).toBe(expected)
      expect(getScheduleViewGradeLabel(birthDate, dateKey), `日程表@${dateKey}`).toBe(expected)
      expect(embeddedGradeLabel(birthDate, dateKey), `日程表の別タブ@${dateKey}`).toBe(expected)
      expect(resolveServerGradeNumber(birthDate, dateKey), `在籍人数の記録@${dateKey}`).toBe(resolveGradeNumberFromBirthDate(birthDate, dateKey))
    }
  })
})
