import { resolveGradeLabelFromBirthDate, resolveGradeNumberFromBirthDate } from '../../utils/studentGradeSubject'
import type { SpecialSessionRow } from './specialSessionModel'

/**
 * 学年ごとの講習期間(オーナー確定 2026-12-04・spec-special-session-submission §A-2)。
 * - 講習の任意項目 studentBasePeriod(標準の期間)と gradePeriods(学年ごとの行)を扱う純関数をここに集める。
 * - startDate / endDate は全学年を合わせた全体の期間(applyLectureGradePeriods が保存のたびに計算する)。
 * - 生徒の期間の判定は resolveStudentLecturePeriod の 1 本だけ(INV-09)。各所で書き直さない。
 * - 講師の期間・講習どうしの重なり禁止・保護者QRは全体の期間のまま(この関数を使わない)。
 */

export type LecturePeriod = { startDate: string; endDate: string }
export type LectureGradePeriodRow = { grades: string[]; startDate: string; endDate: string }

/** 学年の候補(小1〜高3 の 12 個)。並び順は表示順。 */
export const LECTURE_GRADE_PERIOD_GRADES: readonly string[] = ['小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高1', '高2', '高3']

type PeriodSession = Pick<SpecialSessionRow, 'startDate' | 'endDate' | 'studentBasePeriod' | 'gradePeriods'>

/** 学年ごとの行が 1 つ以上ある講習か。 */
export function hasLectureGradePeriods(session: PeriodSession): boolean {
  return Array.isArray(session.gradePeriods) && session.gradePeriods.length > 0
}

/**
 * 講習の期間を決めるための生徒の学年。講習の全体の開始日(session.startDate)の時点で、生年月日だけから引く(§A-2-2)。
 * 在籍状態は見ない(resolveCurrentStudentGradeLabel は入塾前・退塾を返すため使わない)。
 * 生年月日が無い・無効、または開始日に小1〜高3 の範囲外(就学前・高3 卒業後)なら ''(= 標準の期間)。
 */
export function resolveLectureStudentGrade(session: PeriodSession, birthDate: string | undefined): string {
  if (!birthDate || !session.startDate) return ''
  const gradeNumber = resolveGradeNumberFromBirthDate(birthDate, session.startDate)
  if (gradeNumber === null || gradeNumber < 1 || gradeNumber > 12) return ''
  return resolveGradeLabelFromBirthDate(birthDate, session.startDate)
}

/**
 * 生徒の講習期間(INV-09 の唯一の判定)。
 * - 行が無い講習 … startDate〜endDate(今と同じ)。
 * - 生徒の学年が入った行がある … その行の期間。
 * - どの行にも無い(学年が引けない生徒も) … studentBasePeriod(無ければ startDate〜endDate)。
 */
export function resolveStudentLecturePeriod(session: PeriodSession, student: { birthDate?: string } | null | undefined): LecturePeriod {
  const overall: LecturePeriod = { startDate: session.startDate, endDate: session.endDate }
  if (!hasLectureGradePeriods(session)) return overall
  const base = session.studentBasePeriod ? { startDate: session.studentBasePeriod.startDate, endDate: session.studentBasePeriod.endDate } : overall
  const grade = resolveLectureStudentGrade(session, student?.birthDate)
  if (!grade) return base
  const row = (session.gradePeriods ?? []).find((candidate) => candidate.grades.includes(grade))
  return row ? { startDate: row.startDate, endDate: row.endDate } : base
}

/** 全体の期間 = 標準の期間と全行を合わせた最初の日〜最後の日。 */
export function computeLectureOverallPeriod(base: LecturePeriod, rows: readonly LectureGradePeriodRow[]): LecturePeriod {
  let startDate = base.startDate
  let endDate = base.endDate
  for (const row of rows) {
    if (row.startDate && row.startDate < startDate) startDate = row.startDate
    if (row.endDate && row.endDate > endDate) endDate = row.endDate
  }
  return { startDate, endDate }
}

/**
 * 講習に標準の期間と学年ごとの行を書き込む(保存のたびに全体の期間を計算し直す)。
 * - 行が空 … studentBasePeriod / gradePeriods をキーごと消し、startDate / endDate = 標準の期間(項目の無い講習と同じ形に戻す)。
 * - 行がある … studentBasePeriod = 標準・gradePeriods = 行・startDate / endDate = 全体の期間。
 * それ以外の項目はそのまま残す。
 */
export function applyLectureGradePeriods<T extends SpecialSessionRow>(session: T, base: LecturePeriod, rows: readonly LectureGradePeriodRow[]): T {
  const { studentBasePeriod: _studentBasePeriod, gradePeriods: _gradePeriods, ...rest } = session
  void _studentBasePeriod
  void _gradePeriods
  if (rows.length === 0) {
    return { ...rest, startDate: base.startDate, endDate: base.endDate } as T
  }
  const overall = computeLectureOverallPeriod(base, rows)
  return {
    ...rest,
    startDate: overall.startDate,
    endDate: overall.endDate,
    studentBasePeriod: { startDate: base.startDate, endDate: base.endDate },
    gradePeriods: rows.map((row) => ({ grades: [...row.grades], startDate: row.startDate, endDate: row.endDate })),
  } as T
}

/** 学年ごとの行の検査。画面に出す文を返す。問題なしは null。 */
export function validateLectureGradePeriodRows(rows: readonly LectureGradePeriodRow[]): string | null {
  const seen = new Set<string>()
  for (const row of rows) {
    if (row.grades.length === 0) return '学年を選んでください。'
    if (!row.startDate || !row.endDate) return '期間を選んでください。'
    if (row.endDate < row.startDate) return '終了日は開始日より後にしてください。'
    for (const grade of row.grades) {
      if (seen.has(grade)) return `${grade} が 2 つの行に入っています。`
      seen.add(grade)
    }
  }
  return null
}

function formatMonthDay(dateKey: string): string {
  const [, month, day] = dateKey.split('-')
  return `${Number(month)}/${Number(day)}`
}

function sortGrades(grades: readonly string[]): string[] {
  return [...grades].sort((left, right) => LECTURE_GRADE_PERIOD_GRADES.indexOf(left) - LECTURE_GRADE_PERIOD_GRADES.indexOf(right))
}

/**
 * 一覧の期間の欄に添える学年ごとの期間。例 '（中3: 〜4/14）'。開始日が標準と違えば '（中3: 3/25〜4/14）'。
 * 行が 2 つ以上なら ' / ' でつなぐ。1 行に学年が複数なら '・' でつなぐ。行が無ければ ''。
 */
export function formatLectureGradePeriodNote(session: PeriodSession): string {
  if (!hasLectureGradePeriods(session)) return ''
  const base = session.studentBasePeriod ?? { startDate: session.startDate, endDate: session.endDate }
  const parts = (session.gradePeriods ?? []).map((row) => {
    const range = row.startDate === base.startDate
      ? `〜${formatMonthDay(row.endDate)}`
      : `${formatMonthDay(row.startDate)}〜${formatMonthDay(row.endDate)}`
    return `${sortGrades(row.grades).join('・')}: ${range}`
  })
  return `（${parts.join(' / ')}）`
}

function nextGradeLabel(grade: string): string {
  const index = LECTURE_GRADE_PERIOD_GRADES.indexOf(grade)
  if (index < 0) return ''
  return LECTURE_GRADE_PERIOD_GRADES[index + 1] ?? '卒業'
}

function spansNewSchoolYear(period: LecturePeriod): boolean {
  if (!period.startDate || !period.endDate) return false
  const startYear = Number(period.startDate.slice(0, 4))
  const endYear = Number(period.endDate.slice(0, 4))
  if (Number.isNaN(startYear) || Number.isNaN(endYear)) return false
  for (let year = startYear; year <= endYear; year += 1) {
    const april1 = `${year}-04-01`
    if (period.startDate < april1 && april1 <= period.endDate) return true
  }
  return false
}

/**
 * 4/1 をまたぐ講習(全体の期間で見る)のときだけ、選んだ学年の新学年を添える。例 '新学年では中2→中3'。
 * 学年は講習の開始日(旧学年)で選ぶので、室長が取り違えないための注記(§A-2-2)。またがない・学年が無ければ ''。
 * 複数の学年は '、' でつなぐ。高3 は '高3→卒業'。
 */
export function describeNewSchoolYearGrades(session: PeriodSession, grades: readonly string[]): string {
  if (grades.length === 0) return ''
  if (!spansNewSchoolYear({ startDate: session.startDate, endDate: session.endDate })) return ''
  const pairs = sortGrades(grades)
    .map((grade) => {
      const next = nextGradeLabel(grade)
      return next ? `${grade}→${next}` : ''
    })
    .filter(Boolean)
  return pairs.length > 0 ? `新学年では${pairs.join('、')}` : ''
}
