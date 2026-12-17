// 提出用QR(生徒)の「通常授業のみ（講習なし）」と講習の希望コマ数の排他(案A・2026-12-17 オーナー承認)。
//
// 以前は希望コマ数を入れたまま「通常授業のみ」にチェックでき、両方入ったまま提出できた。アプリは「通常のみ」を優先して
// 講習コマを読まない(lectureStock.ts ほか・読み方は変えない)ので、申込が取りこぼされた。
// ここでは画面側の判定・変換だけを持つ(純関数)。サーバー側の拒否は functions/src/lectureSubmissionRegularOnly.ts。
// 集団授業の参加・オプション・出席不可コマは「通常のみ」と独立なので扱わない。

export type LectureWish = {
  subjectSlots: Record<string, number>
  subjectDurations: Record<string, number>
}

/** 希望コマ数の合計(0 以下・数でない値は数えない)。 */
export function sumSubjectSlotCount(subjectSlots: Record<string, number>): number {
  let total = 0
  for (const value of Object.values(subjectSlots)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) total += value
  }
  return total
}

export function buildRegularOnlyConfirmMessage(total: number): string {
  return `「通常授業のみ」にすると、入力した講習の希望コマ数（計${total}コマ）は取り消されます。よろしいですか？`
}

/** チェックを入れるときに希望コマ数が 1 以上なら確認の文言。確認が要らなければ null(外すときも null)。 */
export function resolveRegularOnlyConfirmMessage(checked: boolean, subjectSlots: Record<string, number>): string | null {
  if (!checked) return null
  const total = sumSubjectSlotCount(subjectSlots)
  return total > 0 ? buildRegularOnlyConfirmMessage(total) : null
}

/** 切り替え後の状態。入れたら希望コマ数と授業時間を空にする。外したときは値を戻さない(空のまま入力できるようにするだけ)。 */
export function applyRegularOnlyChange(checked: boolean, current: LectureWish): LectureWish & { regularOnly: boolean } {
  if (checked) return { regularOnly: true, subjectSlots: {}, subjectDurations: {} }
  return { regularOnly: false, subjectSlots: current.subjectSlots, subjectDurations: current.subjectDurations }
}

/** 提出で送る講習の希望(保険)。「通常のみ」なら希望コマ数と授業時間を空にして送る。 */
export function buildSubmissionLectureWish(input: LectureWish & { regularOnly: boolean }): LectureWish {
  if (input.regularOnly) return { subjectSlots: {}, subjectDurations: {} }
  return { subjectSlots: input.subjectSlots, subjectDurations: input.subjectDurations }
}
