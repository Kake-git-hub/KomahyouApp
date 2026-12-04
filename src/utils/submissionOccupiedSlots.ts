// 提出用QR(講習の希望提出ページ)へ載せる「組まれたコマ」(occupiedSlots)を盤面のセルから作る純関数。
// App.tsx ensureScheduleSubmissionTokens の中にあった組み立てをそのまま切り出し、日程公開(2026-11-03)の
// 「非公開の講習コマを載せない」を足した。
//
// ★includeLectureLessons=true のときは**切り出し前と同じ結果**にする(既存の挙動を変えない):
//   - 生徒: その生徒の授業ごとに buildOccupiedSlotLabel(種別1文字+科目)。同じコマに 2 つあれば先勝ち。
//   - 講師: 机の講師名を教室の講師へ照合し、机の席順(生徒1→生徒2)で最初にいる生徒の種別で全長ラベル。
//     生徒1が休みで生徒2だけの机も生徒2の種別。生徒が 1 人もいない机(メモだけ含む)は載せない。
// ★includeLectureLessons=false(講習が非公開)のとき:
//   - 生徒: 講習(special)の授業を載せない。通常・振替・増コマは今どおり載せる
//     (提出前の画面の「組まれているコマに×を付けると確認が出る」には通常授業の位置が要る)。
//   - 講師: 講習の生徒しかいない机は載せない。講習以外の生徒もいる机は、その生徒の種別でラベルを付ける。
//   提出用QRの文書(誰でもトークンで読める)に講習の配置そのものを書かないことが目的なので、画面で隠すのではなく
//   ここで落とす(オーナー確定 2026-11-03「コマ組みが終わるまで保護者に講習の日程を見せない」)。
// ★isLectureSessionPublished(2026-12-04): 講習コマは「その講習(期間の講習)が公開」に加えて「コマ自身の講習
//   (specialSessionId)も公開」のときだけ載せる。公開中の講習 B の期間に置いた非公開の講習 A のコマを出さないため
//   (保護者QR parentSchedule.ts の isLectureEntrySessionPublished と同じ考え方)。省略時は今と同じ結果。
//   specialSessionId の無い古いコマはコールバックが true を返す(includeLectureLessons だけで決まる)。
import { buildOccupiedSlotLabel } from './occupiedSlotLabel'

export type SubmissionOccupiedSlotStudent = {
  id: string
  managedStudentId?: string
  lessonType?: string
  subject?: string
  specialSessionId?: string
}

export type SubmissionOccupiedSlotCell = {
  dateKey: string
  slotNumber: number
  desks: Array<{
    teacher: string
    lesson?: { studentSlots: Array<SubmissionOccupiedSlotStudent | null | undefined> } | null
  }>
}

const TEACHER_LESSON_TYPE_LABELS: Record<string, string> = { extra: '増コマ', regular: '通常', makeup: '振替', special: '講習' }

export function buildSubmissionOccupiedSlotMaps(params: {
  cells: readonly SubmissionOccupiedSlotCell[]
  /** 机の講師名 → 教室の講師ID(見つからなければ null)。 */
  resolveTeacherId: (teacherName: string) => string | null
  includeLectureLessons: boolean
  /** コマ自身の講習(specialSessionId)が公開か。省略時は includeLectureLessons だけで決める(今と同じ)。 */
  isLectureSessionPublished?: (specialSessionId: string | undefined) => boolean
}): { studentOccupiedMap: Map<string, Record<string, string>>; teacherOccupiedMap: Map<string, Record<string, string>> } {
  const studentOccupiedMap = new Map<string, Record<string, string>>()
  const teacherOccupiedMap = new Map<string, Record<string, string>>()
  const ensure = (map: Map<string, Record<string, string>>, key: string) => {
    if (!map.has(key)) map.set(key, {})
    return map.get(key)!
  }

  // 講習コマを隠すか(生徒側・講師側で同じ判定を使う)。講習以外のコマは隠さない。
  const isHiddenLecture = (slot: SubmissionOccupiedSlotStudent) => slot.lessonType === 'special'
    && (!params.includeLectureLessons || (params.isLectureSessionPublished ? !params.isLectureSessionPublished(slot.specialSessionId) : false))

  for (const cell of params.cells) {
    const slotKey = `${cell.dateKey}_${cell.slotNumber}`
    for (const desk of cell.desks) {
      if (!desk.lesson) continue
      const studentSlots = desk.lesson.studentSlots
      const teacherId = params.resolveTeacherId(desk.teacher)
      if (teacherId) {
        // 机の席順(生徒1→生徒2)で最初にいる生徒の種別。生徒1が休みで生徒2だけが授業を受ける机も載せる。
        // 生徒が 1 人もいない机(メモだけ含む)は載せない。
        const firstStudent = studentSlots.find((slot) => slot)
        let teacherLessonType: string | null = firstStudent ? firstStudent.lessonType ?? '' : null
        if (studentSlots.some((slot) => slot && isHiddenLecture(slot))) {
          const visible = studentSlots.find((slot) => slot && !isHiddenLecture(slot))
          teacherLessonType = visible ? visible.lessonType ?? '' : null
        }
        if (teacherLessonType !== null) {
          const existing = ensure(teacherOccupiedMap, teacherId)
          if (!existing[slotKey]) existing[slotKey] = TEACHER_LESSON_TYPE_LABELS[teacherLessonType] ?? ''
        }
      }
      for (const studentSlot of studentSlots) {
        if (!studentSlot) continue
        if (isHiddenLecture(studentSlot)) continue
        const studentId = studentSlot.managedStudentId ?? studentSlot.id
        const existing = ensure(studentOccupiedMap, studentId)
        // オーナー指示(2026-07-19): 生徒の割振コマは「種別+科目」で表記する(例: 講習の数学→'講数'、通常の英語→'通英')。
        // 講師側は生徒が2人で科目が一意でないため種別全長ラベルのまま。
        if (!existing[slotKey]) existing[slotKey] = buildOccupiedSlotLabel(studentSlot.lessonType, studentSlot.subject)
      }
    }
  }
  return { studentOccupiedMap, teacherOccupiedMap }
}
