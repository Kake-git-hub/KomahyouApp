// 同席不可（生徒と講師の 1 対 1）の判定（docs/spec-template-conflict-v2.md §11）。
// 印はテンプレの通常授業 1 件の生徒の項目 noCompanion に付き、隣の席が閉じているかはこのファイルの関数だけで決める。
// 席に生徒を置く経路・警告・テンプレ反映は必ずここを通す（ほかで student.noCompanion を直接読んで判定しない）。
// 純関数のみ（入力の机は変えない）。

import type { DeskCell, SlotCell, StudentEntry } from './types'

export const NO_COMPANION_LABEL = '同席不可'
export const NO_COMPANION_SEAT_CLASS = 'sa-no-companion-seat'
export const NO_COMPANION_MOVE_BLOCKED_MESSAGE = '同席不可の授業は、ほかの生徒がいる机へ移せません'
export const NO_COMPANION_SEAT_BLOCKED_MESSAGE = '同席不可の席には置けません'
export const NO_COMPANION_VIOLATION_WARNING = '同席不可の机に同席の生徒がいます'

type Seat = 0 | 1
type DeskSeats = Pick<DeskCell, 'lesson'> | null | undefined
type MarkFields = Pick<StudentEntry, 'noCompanion' | 'noCompanionReleased'>

// 席は 0（生徒 1）か 1（生徒 2）だけ。それ以外の番号はどの関数も「閉じていない・対象でない」と答える（Task 6 申し送り a）。
const isSeat = (seat: number): seat is Seat => seat === 0 || seat === 1
const otherSeat = (seat: Seat): Seat => (seat === 0 ? 1 : 0)

/** 印が効いている生徒か（印があり、この日だけ同席可にしていない）。 */
export function isNoCompanionActive(student: MarkFields | null | undefined): boolean {
  return !!student && student.noCompanion === true && student.noCompanionReleased !== true
}

/** この席は同席不可で閉じているか（この席に生徒が居らず、隣の席の生徒の印が効いている）。 */
export function isSeatClosedByNoCompanion(desk: DeskSeats, seat: number): boolean {
  const slots = desk?.lesson?.studentSlots
  if (!isSeat(seat) || !slots || slots[seat]) return false
  return isNoCompanionActive(slots[otherSeat(seat)])
}

/** この席は「この日だけ同席可」にした席か（この席に生徒が居らず、隣の生徒に noCompanion と noCompanionReleased がある）。 */
export function isSeatReleasedFromNoCompanion(desk: DeskSeats, seat: number): boolean {
  const slots = desk?.lesson?.studentSlots
  if (!isSeat(seat) || !slots || slots[seat]) return false
  const neighbor = slots[otherSeat(seat)]
  return !!neighbor && neighbor.noCompanion === true && neighbor.noCompanionReleased === true
}

/** incoming をこの席へ置くと同席不可に反するか（席が閉じている、または incoming の印が効いていて隣に生徒が居る）。 */
export function wouldPlacementBreakNoCompanion(desk: DeskSeats, seat: number, incoming: MarkFields | null | undefined): boolean {
  if (!isSeat(seat)) return false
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
  if (!lesson || !isSeat(seat)) return null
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

/** 盤面の手動の置き方（生徒追加・体験・未消化振替/講習の配置・下段の移動）でこの席へ置けるか。置けなければ画面の文言（席が閉じている／印のある生徒を生徒の居る机へ）。 */
export function resolveNoCompanionPlacementBlock(desk: DeskSeats, seat: number, incoming: MarkFields | null | undefined): string | null {
  if (isSeatClosedByNoCompanion(desk, seat)) return NO_COMPANION_SEAT_BLOCKED_MESSAGE
  if (wouldPlacementBreakNoCompanion(desk, seat, incoming)) return NO_COMPANION_MOVE_BLOCKED_MESSAGE
  return null
}

/**
 * 閉じた席へのメモ（D11）。新しく置くメモだけを止める。前からあるメモ（印が後から付いた机）の書き換え・消すは止めない（D4: 手入力を消さない）。
 */
export function resolveNoCompanionMemoBlock(desk: (DeskSeats & Pick<DeskCell, 'memoSlots'>) | null | undefined, seat: number, nextMemo: string): string | null {
  if (!nextMemo.trim()) return null
  if (desk?.memoSlots?.[seat]?.trim()) return null
  return isSeatClosedByNoCompanion(desk, seat) ? NO_COMPANION_SEAT_BLOCKED_MESSAGE : null
}

function countNoCompanionViolations(desks: readonly DeskSeats[]): number {
  return desks.reduce((count, desk) => count + findNoCompanionViolationSeats(desk).length, 0)
}

/**
 * 操作（移動・入れ替え）の前後の机で、違反の数が増えたか。結果の机の形で判定する（入れ替えは置く先に生徒が居るので wouldPlacementBreak では足りない）。
 * もとから違反している机（D4 で残した同席）の中の操作は、違反が増えない限り止めない。before / after は同じ机を同じ順に並べる（重複させない）。
 */
export function doesOperationAddNoCompanionViolation(before: readonly DeskSeats[], after: readonly DeskSeats[]): boolean {
  return countNoCompanionViolations(after) > countNoCompanionViolations(before)
}

/** 「この日だけ同席可」の印だけを外す（別の机へ動かした生徒は、その日のその机の解除を持ち出さない）。無ければ同じ参照。 */
export function clearNoCompanionRelease<T extends MarkFields>(student: T): T {
  if (student.noCompanionReleased !== true) return student
  const { noCompanionReleased: _released, ...rest } = student
  return rest as T
}

/**
 * 盤面の空欄メニューの同席不可の分岐（D3・D12）。closed はデータで決まる（フラグを読まない）。ボタンはフラグ ON の教室だけ。
 * 出欠記録が残っている席（盤面に「同席不可」と出ない席）も、閉じていれば「この日だけ同席可にする」を出す。
 */
export function resolveNoCompanionSeatMenu(desk: DeskSeats, seat: number, enabled: boolean): { closed: boolean; showRelease: boolean; showRestore: boolean } {
  const closed = isSeatClosedByNoCompanion(desk, seat)
  return { closed, showRelease: enabled && closed, showRestore: enabled && isSeatReleasedFromNoCompanion(desk, seat) }
}

/** 盤面のメニュー「この日だけ同席可にする」「同席不可に戻す」の本体。触る週・コマ・机だけ作り直す。対象でなければ null。入力は変えない。 */
export function computeNoCompanionSeatToggle(weeks: SlotCell[][], weekIndex: number, cellId: string, deskIndex: number, seat: number, action: 'release' | 'restore'): SlotCell[][] | null {
  const week = weeks[weekIndex]
  const cell = week?.find((entry) => entry.id === cellId)
  const desk = cell?.desks[deskIndex]
  if (!week || !cell || !desk) return null
  const nextDesk = action === 'release' ? releaseNoCompanionSeat(desk, seat) : restoreNoCompanionSeat(desk, seat)
  if (!nextDesk) return null
  const nextCell: SlotCell = { ...cell, desks: cell.desks.map((entry, index) => (index === deskIndex ? nextDesk : entry)) }
  return weeks.map((entry, index) => (index !== weekIndex ? entry : entry.map((c) => (c.id === cellId ? nextCell : c))))
}
