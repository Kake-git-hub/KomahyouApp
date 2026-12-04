// 講習の自動割振を「ほかの講習期間」へも広げる(2026-12-04 オーナー決定・docs/spec-auto-assign-rules.md「ほかの講習期間への割振」)。
//
// 講習 A の未消化講習コマを、同じ生徒が別の講習 B に「出席不可日だけ」(希望コマ 0)を提出しているとき、B の期間にも置いてよい。
// コマは「A の分」(specialSessionId = A)のまま置き、在庫の台帳・戻し先・登録解除は A に閉じる(INV-06 に触らない)。
// 広げてよい期間はデータから決めるこの 1 本に集め、自動割振の候補と盤面の警告「講習期間内割振」の両方が使う(INV-09)。
// ★判定を各所で書き直さない(候補だけ広がって警告が残る/その逆の非対称を作らない)。

import { isTeacherOnlySpecialSession, type SpecialSessionRow, type SpecialSessionStudentInput } from '../special-data/specialSessionModel'

type DateRange = { startDate: string; endDate: string }

/**
 * 希望コマが 0 か。lectureStock.ts の buildLectureStockEntries(未消化講習を作る条件)と食い違わないように、
 * regularOnly か、subjectSlots の各値を同じ規則(有限なら max(0, trunc))で数えて 1 以上が無いとき。
 */
function hasNoRequestedLectureSlots(input: SpecialSessionStudentInput): boolean {
  if (input.regularOnly) return true
  return Object.values(input.subjectSlots ?? {}).every((count) => (Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0) <= 0)
}

/** 生徒 studentId が講習 sessionId の在庫を置いてよい「ほかの講習」。条件: A と別 / 講師専用でない / countSubmitted / 希望コマ 0。startDate 昇順。 */
export function resolveCrossSessionAssignableSessions(params: {
  specialSessions: readonly SpecialSessionRow[]
  sessionId: string | undefined
  studentId: string | null | undefined
}): SpecialSessionRow[] {
  const { specialSessions, sessionId, studentId } = params
  if (!sessionId || !studentId) return []
  return specialSessions
    .filter((session) => {
      if (session.id === sessionId) return false
      if (isTeacherOnlySpecialSession(session)) return false
      const input = session.studentInputs?.[studentId]
      if (!input || input.countSubmitted !== true) return false
      return hasNoRequestedLectureSlots(input)
    })
    .sort((left, right) => left.startDate.localeCompare(right.startDate) || left.id.localeCompare(right.id))
}

function isWithinRange(dateKey: string, range: DateRange) {
  return dateKey >= range.startDate && dateKey <= range.endDate
}

/** 講習コマが置いてよい期間の外か。session の期間内、または extraSessions のどれかの期間内なら false。session が無ければ false。 */
export function isLectureOutsideAllowedPeriods(
  dateKey: string,
  session: DateRange | null | undefined,
  extraSessions: ReadonlyArray<DateRange>,
): boolean {
  if (!session) return false
  if (isWithinRange(dateKey, session)) return false
  return !extraSessions.some((extra) => isWithinRange(dateKey, extra))
}

/** 自動割振の候補日の判定。item の期間内、または extraRanges のどれかの期間内なら true。item に期間が無いときは今の isDateWithinRange と同じ結果。 */
export function isDateAssignableForLectureItem(
  dateKey: string,
  item: { startDate?: string; endDate?: string },
  extraRanges: ReadonlyArray<DateRange>,
): boolean {
  const withinItem = !((item.startDate && dateKey < item.startDate) || (item.endDate && dateKey > item.endDate))
  if (withinItem) return true
  return extraRanges.some((extra) => isWithinRange(dateKey, extra))
}
