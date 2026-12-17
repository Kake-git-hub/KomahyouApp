// 同席不可（生徒と講師の 1 対 1）の判定（docs/spec-template-conflict-v2.md §11）。
// 印はテンプレの通常授業 1 件の生徒の項目 noCompanion に付き、隣の席が閉じているかはこのファイルの関数だけで決める。
// 席に生徒を置く経路・警告・テンプレ反映は必ずここを通す（ほかで student.noCompanion を直接読んで判定しない）。
// 純関数のみ（入力の机は変えない）。

import type { DeskCell, StudentEntry } from './types'

export const NO_COMPANION_LABEL = '同席不可'
export const NO_COMPANION_SEAT_CLASS = 'sa-no-companion-seat'
export const NO_COMPANION_MOVE_BLOCKED_MESSAGE = '同席不可の授業は、ほかの生徒がいる机へ移せません'
export const NO_COMPANION_SEAT_BLOCKED_MESSAGE = '同席不可の席には置けません'
export const NO_COMPANION_VIOLATION_WARNING = '同席不可の机に同席の生徒がいます'

type Seat = 0 | 1
type DeskSeats = Pick<DeskCell, 'lesson'> | null | undefined
type MarkFields = Pick<StudentEntry, 'noCompanion' | 'noCompanionReleased'>

const otherSeat = (seat: number): Seat => (seat === 0 ? 1 : 0)

/** 印が効いている生徒か（印があり、この日だけ同席可にしていない）。 */
export function isNoCompanionActive(student: MarkFields | null | undefined): boolean {
  return !!student && student.noCompanion === true && student.noCompanionReleased !== true
}

/** この席は同席不可で閉じているか（この席に生徒が居らず、隣の席の生徒の印が効いている）。 */
export function isSeatClosedByNoCompanion(desk: DeskSeats, seat: number): boolean {
  const slots = desk?.lesson?.studentSlots
  if (!slots || slots[seat]) return false
  return isNoCompanionActive(slots[otherSeat(seat)])
}

/** この席は「この日だけ同席可」にした席か（この席に生徒が居らず、隣の生徒に noCompanion と noCompanionReleased がある）。 */
export function isSeatReleasedFromNoCompanion(desk: DeskSeats, seat: number): boolean {
  const slots = desk?.lesson?.studentSlots
  if (!slots || slots[seat]) return false
  const neighbor = slots[otherSeat(seat)]
  return !!neighbor && neighbor.noCompanion === true && neighbor.noCompanionReleased === true
}

/** incoming をこの席へ置くと同席不可に反するか（席が閉じている、または incoming の印が効いていて隣に生徒が居る）。 */
export function wouldPlacementBreakNoCompanion(desk: DeskSeats, seat: number, incoming: MarkFields | null | undefined): boolean {
  if (isSeatClosedByNoCompanion(desk, seat)) return true
  if (!isNoCompanionActive(incoming)) return false
  return !!desk?.lesson?.studentSlots?.[otherSeat(seat)]
}

/** 机の中で、印が効いているのに隣に生徒が居る席の番号（警告を出す生徒の席）。 */
export function findNoCompanionViolationSeats(desk: DeskSeats): Seat[] {
  const slots = desk?.lesson?.studentSlots
  if (!slots) return []
  const seats: Seat[] = []
  for (const seat of [0, 1] as const) {
    if (isNoCompanionActive(slots[seat]) && slots[otherSeat(seat)]) seats.push(seat)
  }
  return seats
}

function withNeighbor(desk: DeskCell, seat: number, update: (student: StudentEntry) => StudentEntry): DeskCell | null {
  const lesson = desk.lesson
  if (!lesson) return null
  const neighborSeat = otherSeat(seat)
  const neighbor = lesson.studentSlots[neighborSeat]
  if (!neighbor) return null
  const slots: [StudentEntry | null, StudentEntry | null] = [lesson.studentSlots[0], lesson.studentSlots[1]]
  slots[neighborSeat] = update(neighbor)
  return { ...desk, lesson: { ...lesson, studentSlots: slots } }
}

/** 「この日だけ同席可にする」。閉じた席でなければ null。入力の机は変えない。 */
export function releaseNoCompanionSeat(desk: DeskCell, closedSeat: number): DeskCell | null {
  if (!isSeatClosedByNoCompanion(desk, closedSeat)) return null
  return withNeighbor(desk, closedSeat, (student) => ({ ...student, noCompanionReleased: true }))
}

/** 「同席不可に戻す」。解除した席でなければ null。入力の机は変えない。 */
export function restoreNoCompanionSeat(desk: DeskCell, releasedSeat: number): DeskCell | null {
  if (!isSeatReleasedFromNoCompanion(desk, releasedSeat)) return null
  return withNeighbor(desk, releasedSeat, (student) => {
    const { noCompanionReleased: _released, ...rest } = student
    return rest
  })
}

/** テンプレ（権威）の印を盤面の生徒へ写す。テンプレに印が無ければ両方の項目を消す。あれば noCompanion を付け、盤面側の noCompanionReleased は保つ。 */
export function applyTemplateNoCompanionMark(boardStudent: StudentEntry, templateStudent: Pick<StudentEntry, 'noCompanion'>): StudentEntry {
  if (templateStudent.noCompanion === true) return { ...boardStudent, noCompanion: true }
  const { noCompanion: _mark, noCompanionReleased: _released, ...rest } = boardStudent
  return rest
}
