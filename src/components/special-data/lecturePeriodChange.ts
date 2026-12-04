import { LECTURE_GRADE_PERIOD_GRADES, hasLectureGradePeriods, resolveLectureStudentGrade, resolveStudentLecturePeriod } from './lectureGradePeriods'
import { buildSchedulePublishedMap, selectSchedulePublishChangedSessionIds, type SpecialSessionRow } from './specialSessionModel'

/**
 * 講習の期間を後から変えたとき(spec-special-session-submission §A-2-5・2026-12-04)の純関数。
 * - 発行済みQRの期間の書き直し: 期間の署名(全体・標準・学年ごとの行)が変わった講習を選ぶ(App.tsx が日程公開の切り替えと同じ所で書き直す)。
 *   学年の期間を使わない講習でも、全体の期間が変われば選ぶ(期間を変えても発行済みQRの期間が変わらなかった穴の修正・全講習に効く)。
 * - 伸ばすときの確認: 提出済み(countSubmitted)で、その生徒の期間が伸びる生徒を挙げる。
 * 生徒の期間は必ず resolveStudentLecturePeriod を通す(INV-09)。書き直すのは期間だけで提出内容は変えない(INV-07)。
 */

type PeriodStudent = { id: string; birthDate?: string }

function studentPeriodSignature(session: SpecialSessionRow): string {
  const rows = (session.gradePeriods ?? [])
    .map((row) => `${[...row.grades].sort().join(',')}:${row.startDate}~${row.endDate}`)
    .sort()
  const base = session.studentBasePeriod ? `${session.studentBasePeriod.startDate}~${session.studentBasePeriod.endDate}` : ''
  return JSON.stringify([session.startDate, session.endDate, base, rows])
}

/** 講習 ID → 期間の署名(全体・標準・行)。行の並び順・行の中の学年の並び順には依らない。 */
export function buildStudentPeriodSignatureMap(sessions: readonly SpecialSessionRow[]): Map<string, string> {
  return new Map(sessions.map((session) => [session.id, studentPeriodSignature(session)]))
}

/**
 * 前回から期間の署名が変わった講習の ID。初回(previous が null)と前回に無い講習(新しく作った・教室の切り替え)は選ばない
 * (selectSchedulePublishChangedSessionIds と同じ作り)。編集前へ戻す方向の変更も選ぶ。
 */
export function selectStudentPeriodChangedSessionIds(previous: ReadonlyMap<string, string> | null, sessions: readonly SpecialSessionRow[]): string[] {
  if (!previous) return []
  return sessions
    .filter((session) => previous.has(session.id) && previous.get(session.id) !== studentPeriodSignature(session))
    .map((session) => session.id)
}

/** 発行済みQRの書き直しで比べる「前回の記録」。どの教室で記録したかを持つ。 */
export type LectureSubmissionRewriteMemo = {
  classroomId: string | null
  published: Map<string, boolean>
  periodSignature: Map<string, string>
}

/**
 * 日程公開か期間を前回から変えた講習の ID(App.tsx の発行済みQRを書き直す effect の判定・2026-12-04)。
 * 前回の記録が別の教室(または教室を開いていない)なら初回と同じ扱いで何も選ばない。開発用教室へコピーした教室のように
 * 同じ講習 ID を持つ別の教室へ切り替えただけで、期間・日程公開の違いを「変更」と見て書き直さないため(INV-08)。
 * 日程公開と期間を同時に変えた講習は 1 回だけ返す。memo は次の比較に使う今回の記録。
 */
export function selectLectureSubmissionRewriteSessionIds(
  previous: LectureSubmissionRewriteMemo | null,
  classroomId: string | null,
  sessions: readonly SpecialSessionRow[],
): { sessionIds: string[]; memo: LectureSubmissionRewriteMemo } {
  const sameClassroom = previous !== null && classroomId !== null && previous.classroomId === classroomId
  const publishChanged = selectSchedulePublishChangedSessionIds(sameClassroom ? previous.published : null, sessions)
  const periodChanged = selectStudentPeriodChangedSessionIds(sameClassroom ? previous.periodSignature : null, sessions)
  return {
    sessionIds: [...new Set([...publishChanged, ...periodChanged])],
    memo: { classroomId, published: buildSchedulePublishedMap(sessions), periodSignature: buildStudentPeriodSignatureMap(sessions) },
  }
}

/**
 * 提出用QRを出す生徒か(在籍判定)を、その生徒の期間で見る(§A-2-4)。
 * 判定の形は今と同じ: 入塾日 <= 終了日、かつ退塾日が空・未定・開始日より後(退塾日の当日から非在籍・2026-09-15 改定)。
 * 学年の期間を使わない講習では、生徒の期間 = 講習の期間なので今と同じ結果。
 */
export function isStudentEnrolledForLecturePeriod(session: SpecialSessionRow, student: { birthDate?: string; entryDate: string; withdrawDate: string }): boolean {
  const period = resolveStudentLecturePeriod(session, student)
  return student.entryDate <= period.endDate && (!student.withdrawDate || student.withdrawDate === '未定' || student.withdrawDate > period.startDate)
}

export type ExtendedSubmittedStudent = {
  studentId: string
  /** 講習(after)の開始日で引いた学年(§A-2-2)。引けない生徒は ''。 */
  grade: string
  startDate: string
  endDate: string
  startExtended: boolean
  endExtended: boolean
}

/**
 * 提出済み(countSubmitted)で、その生徒の期間が伸びる(終了日が後ろへ・開始日が前へ)生徒。縮めただけ・変えないときは空。
 * 提出の状態は after(編集後の講習)の studentInputs で見る。
 */
export function listExtendedSubmittedStudents(before: SpecialSessionRow, after: SpecialSessionRow, students: readonly PeriodStudent[]): ExtendedSubmittedStudent[] {
  const result: ExtendedSubmittedStudent[] = []
  for (const student of students) {
    if (!after.studentInputs[student.id]?.countSubmitted) continue
    const beforePeriod = resolveStudentLecturePeriod(before, student)
    const afterPeriod = resolveStudentLecturePeriod(after, student)
    const endExtended = Boolean(afterPeriod.endDate && beforePeriod.endDate && afterPeriod.endDate > beforePeriod.endDate)
    const startExtended = Boolean(afterPeriod.startDate && beforePeriod.startDate && afterPeriod.startDate < beforePeriod.startDate)
    if (!endExtended && !startExtended) continue
    result.push({
      studentId: student.id,
      grade: resolveLectureStudentGrade(after, student.birthDate),
      startDate: afterPeriod.startDate,
      endDate: afterPeriod.endDate,
      startExtended,
      endExtended,
    })
  }
  return result
}

function formatMonthDay(dateKey: string): string {
  const [, month, day] = dateKey.split('-')
  return `${Number(month)}/${Number(day)}`
}

function resolveGroupLabel(after: SpecialSessionRow, grade: string): string {
  if (!hasLectureGradePeriods(after)) return ''
  const row = grade ? (after.gradePeriods ?? []).find((candidate) => candidate.grades.includes(grade)) : undefined
  if (!row) return '標準'
  return [...row.grades]
    .sort((left, right) => LECTURE_GRADE_PERIOD_GRADES.indexOf(left) - LECTURE_GRADE_PERIOD_GRADES.indexOf(right))
    .join('・')
}

/**
 * 伸ばすときの確認文。例「中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。」
 * 学年の期間を使わない講習は学年を付けない(「期間を 4/21 まで伸ばします。…」)。行に入らない学年は「標準」。
 * 開始日を早めたときは「3/15 から」、両方なら「3/15 から 4/21 まで」。行が複数なら「、」でつなぐ。
 */
export function buildPeriodExtensionConfirmText(extended: readonly ExtendedSubmittedStudent[], after: SpecialSessionRow): string {
  const phrases: string[] = []
  const seen = new Set<string>()
  for (const entry of extended) {
    const label = resolveGroupLabel(after, entry.grade)
    const range = [
      entry.startExtended ? `${formatMonthDay(entry.startDate)} から` : '',
      entry.endExtended ? `${formatMonthDay(entry.endDate)} まで` : '',
    ].filter(Boolean).join(' ')
    const phrase = `${label ? `${label} の` : ''}期間を ${range}`
    if (seen.has(phrase)) continue
    seen.add(phrase)
    phrases.push(phrase)
  }
  return `${phrases.join('、')}伸ばします。提出済みの ${extended.length} 人は、伸ばした日を出られる日として扱います。`
}

/** 確認文の下に添える一覧に出す人数の上限。超えた分は「ほか N 人」。 */
const EXTENDED_STUDENT_NAMES_LIMIT = 10

/**
 * 伸ばすときの確認に添える、期間が伸びる提出済みの生徒の一覧(§A-2-5「提出済みの人数と一覧を見せる」)。
 * 例「対象: 生徒A、生徒B」・11 人以上は先頭 10 人＋「 ほか N 人」。表示名が引けない生徒は生徒 ID。空なら ''。
 */
export function buildExtendedStudentNamesLine(extended: readonly ExtendedSubmittedStudent[], resolveStudentName: (studentId: string) => string): string {
  if (extended.length === 0) return ''
  const names = extended.slice(0, EXTENDED_STUDENT_NAMES_LIMIT).map((entry) => resolveStudentName(entry.studentId).trim() || entry.studentId)
  const rest = extended.length - names.length
  return `対象: ${names.join('、')}${rest > 0 ? ` ほか ${rest} 人` : ''}`
}

/**
 * 特別講習画面の「編集完了」の確認の差し込み口(confirmStudentPeriodChange)の中身。
 * 提出済みで期間が伸びる生徒が 1 人以上のときだけ confirm を呼び、その答えを返す。いなければ確認なしで true。
 * App.tsx は resolveStudentName(表示名)を渡し、人数に加えて一覧を見せる。
 */
export function confirmLecturePeriodExtension(
  before: SpecialSessionRow,
  after: SpecialSessionRow,
  students: readonly PeriodStudent[],
  confirm: (text: string) => boolean,
  /** 渡すと確認文の下に生徒の一覧(buildExtendedStudentNamesLine)を添える。 */
  resolveStudentName?: (studentId: string) => string,
): boolean {
  const extended = listExtendedSubmittedStudents(before, after, students)
  if (extended.length === 0) return true
  const text = buildPeriodExtensionConfirmText(extended, after)
  const namesLine = resolveStudentName ? buildExtendedStudentNamesLine(extended, resolveStudentName) : ''
  return confirm(namesLine ? `${text}\n${namesLine}` : text)
}
