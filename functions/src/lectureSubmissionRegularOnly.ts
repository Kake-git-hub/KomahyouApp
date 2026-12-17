// 講習提出 POST(lectureSubmissionApi)の「通常授業のみ」と講習の希望コマ数の排他(案A・2026-12-17 オーナー承認)。
//
// 新しい提出画面はチェック時に希望コマ数を空にして送るが、キャッシュされた古い画面は両方送ってくる。
// 黙ってどちらかを捨てると保護者の意図と逆になりうるので、生徒の提出で両方入っていれば 400 で拒否し何も書かない
// (古い画面は result.error をそのまま表示する)。講師の提出・「通常のみ」だけ・コマ数だけは従来どおり通す。
// index.ts から新規 export しない(Firebase が export を関数としてデプロイするため)。判定はこのモジュールに置く。

export const LECTURE_SUBMISSION_REGULAR_ONLY_CONFLICT_ERROR =
  '「通常授業のみ」と講習の希望コマ数が両方入っています。ページを読み込み直して、どちらか一方にして提出してください。'

export function findLectureSubmissionRegularOnlyConflict(input: {
  personType: string
  regularOnly: boolean
  subjectSlots: Record<string, number>
}): string | null {
  if (input.personType !== 'student' || !input.regularOnly) return null
  const hasSlots = Object.values(input.subjectSlots).some((value) => typeof value === 'number' && value > 0)
  return hasSlots ? LECTURE_SUBMISSION_REGULAR_ONLY_CONFLICT_ERROR : null
}
