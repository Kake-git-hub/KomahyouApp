import { describe, expect, it } from 'vitest'
import {
  applyTemplateNoCompanionMark,
  clearNoCompanionRelease,
  computeNoCompanionSeatToggle,
  doesOperationAddNoCompanionViolation,
  findNoCompanionViolationSeats,
  NO_COMPANION_MOVE_BLOCKED_MESSAGE,
  NO_COMPANION_SEAT_BLOCKED_MESSAGE,
  resolveNoCompanionMemoBlock,
  resolveNoCompanionPlacementBlock,
  resolveNoCompanionSeatMenu,
  isNoCompanionActive,
  isSeatClosedByNoCompanion,
  isSeatReleasedFromNoCompanion,
  releaseNoCompanionSeat,
  restoreNoCompanionSeat,
  wouldPlacementBreakNoCompanion,
} from './noCompanion'
import type { DeskCell, SlotCell, StudentEntry } from './types'

const student = (id: string, extra: Partial<StudentEntry> = {}): StudentEntry => ({
  id,
  name: `生徒${id}`,
  grade: '中1',
  subject: '数',
  lessonType: 'regular',
  teacherType: 'normal',
  ...extra,
} as StudentEntry)

const desk = (a: StudentEntry | null, b: StudentEntry | null): DeskCell =>
  ({ id: 'd1', teacher: '講師A', lesson: { id: 'l1', studentSlots: [a, b] } }) as DeskCell

describe('noCompanion: isNoCompanionActive', () => {
  it('印があり解除していないときだけ true', () => {
    expect(isNoCompanionActive(student('a', { noCompanion: true }))).toBe(true)
    expect(isNoCompanionActive(student('a', { noCompanion: true, noCompanionReleased: true }))).toBe(false)
    expect(isNoCompanionActive(student('a'))).toBe(false)
    expect(isNoCompanionActive(null)).toBe(false)
  })
})

describe('noCompanion: isSeatClosedByNoCompanion', () => {
  it('隣が印あり → 空いている席は閉じている', () => {
    expect(isSeatClosedByNoCompanion(desk(student('a', { noCompanion: true }), null), 1)).toBe(true)
    expect(isSeatClosedByNoCompanion(desk(null, student('a', { noCompanion: true })), 0)).toBe(true)
  })
  it('印の無い隣・空の隣・授業なし・解除済みは閉じていない', () => {
    expect(isSeatClosedByNoCompanion(desk(student('a'), null), 1)).toBe(false)
    expect(isSeatClosedByNoCompanion(desk(null, null), 1)).toBe(false)
    expect(isSeatClosedByNoCompanion({ lesson: undefined }, 1)).toBe(false)
    expect(isSeatClosedByNoCompanion(null, 1)).toBe(false)
    expect(isSeatClosedByNoCompanion(desk(student('a', { noCompanion: true, noCompanionReleased: true }), null), 1)).toBe(false)
  })
  it('印のある生徒本人の席は閉じていない', () => {
    expect(isSeatClosedByNoCompanion(desk(student('a', { noCompanion: true }), null), 0)).toBe(false)
  })
})

describe('noCompanion: isSeatReleasedFromNoCompanion', () => {
  it('解除済みの席だけ true', () => {
    const d = desk(student('a', { noCompanion: true, noCompanionReleased: true }), null)
    expect(isSeatReleasedFromNoCompanion(d, 1)).toBe(true)
    expect(isSeatReleasedFromNoCompanion(d, 0)).toBe(false)
    expect(isSeatReleasedFromNoCompanion(desk(student('a', { noCompanion: true }), null), 1)).toBe(false)
    expect(isSeatReleasedFromNoCompanion(desk(student('a'), null), 1)).toBe(false)
  })
})

describe('noCompanion: wouldPlacementBreakNoCompanion', () => {
  it('閉じた席へは置けない', () => {
    expect(wouldPlacementBreakNoCompanion(desk(student('a', { noCompanion: true }), null), 1, student('b'))).toBe(true)
  })
  it('印のある生徒を隣に生徒の居る席へ置くと反する', () => {
    expect(wouldPlacementBreakNoCompanion(desk(student('a'), null), 1, student('b', { noCompanion: true }))).toBe(true)
  })
  it('印のある生徒を空の机へは置ける', () => {
    expect(wouldPlacementBreakNoCompanion(desk(null, null), 0, student('b', { noCompanion: true }))).toBe(false)
    expect(wouldPlacementBreakNoCompanion(null, 0, student('b', { noCompanion: true }))).toBe(false)
  })
  it('印の無い生徒を普通の空き席へは置ける', () => {
    expect(wouldPlacementBreakNoCompanion(desk(student('a'), null), 1, student('b'))).toBe(false)
  })
})

describe('noCompanion: findNoCompanionViolationSeats', () => {
  it('印ありの隣に生徒 → その席', () => {
    expect(findNoCompanionViolationSeats(desk(student('a', { noCompanion: true }), student('b')))).toEqual([0])
    expect(findNoCompanionViolationSeats(desk(student('b'), student('a', { noCompanion: true })))).toEqual([1])
  })
  it('隣が空・解除済みなら無し', () => {
    expect(findNoCompanionViolationSeats(desk(student('a', { noCompanion: true }), null))).toEqual([])
    expect(findNoCompanionViolationSeats(desk(student('a', { noCompanion: true, noCompanionReleased: true }), student('b')))).toEqual([])
    expect(findNoCompanionViolationSeats(null)).toEqual([])
  })
})

describe('noCompanion: release / restore', () => {
  it('解除は隣の生徒に印を付け、入力は変えない。戻すと元と同じ', () => {
    const original = desk(student('a', { noCompanion: true }), null)
    const snapshot = JSON.parse(JSON.stringify(original))
    const released = releaseNoCompanionSeat(original, 1)
    expect(released?.lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
    expect(original).toEqual(snapshot)
    const restored = restoreNoCompanionSeat(released!, 1)
    expect(restored).toEqual(original)
    expect(restored?.lesson?.studentSlots[0] && 'noCompanionReleased' in restored.lesson.studentSlots[0]).toBe(false)
  })
  it('対象でない席は null', () => {
    expect(releaseNoCompanionSeat(desk(student('a'), null), 1)).toBeNull()
    expect(releaseNoCompanionSeat(desk(student('a', { noCompanion: true }), null), 0)).toBeNull()
    expect(restoreNoCompanionSeat(desk(student('a', { noCompanion: true }), null), 1)).toBeNull()
  })
})

describe('noCompanion: applyTemplateNoCompanionMark', () => {
  it('テンプレに印が無ければ両方の項目をキーごと消す', () => {
    const out = applyTemplateNoCompanionMark(student('a', { noCompanion: true, noCompanionReleased: true }), {})
    expect(out.noCompanion).toBeUndefined()
    expect(out.noCompanionReleased).toBeUndefined()
    expect('noCompanion' in out).toBe(false)
    expect('noCompanionReleased' in out).toBe(false)
  })
  it('テンプレに印があれば付け、盤面の解除は保つ', () => {
    const out = applyTemplateNoCompanionMark(student('a', { noCompanionReleased: true }), { noCompanion: true })
    expect(out.noCompanion).toBe(true)
    expect(out.noCompanionReleased).toBe(true)
    expect(applyTemplateNoCompanionMark(student('a'), { noCompanion: true }).noCompanionReleased).toBeUndefined()
  })
})

describe('noCompanion: 席番号が 0・1 以外（Task 6 の申し送り a）', () => {
  it('seat が 2・-1 なら閉じていない・解除済みでもない・置いても反しない', () => {
    const marked = desk(student('a', { noCompanion: true }), null)
    for (const seat of [2, -1]) {
      expect(isSeatClosedByNoCompanion(marked, seat)).toBe(false)
      expect(isSeatReleasedFromNoCompanion(desk(student('a', { noCompanion: true, noCompanionReleased: true }), null), seat)).toBe(false)
      expect(wouldPlacementBreakNoCompanion(marked, seat, student('b'))).toBe(false)
      expect(wouldPlacementBreakNoCompanion(desk(student('a'), null), seat, student('b', { noCompanion: true }))).toBe(false)
      expect(releaseNoCompanionSeat(marked, seat)).toBeNull()
    }
  })
})

describe('noCompanion: 申し送り b の 3 点', () => {
  it('隣が印あり＋解除済みなら wouldPlacementBreakNoCompanion は false', () => {
    expect(wouldPlacementBreakNoCompanion(desk(student('a', { noCompanion: true, noCompanionReleased: true }), null), 1, student('b'))).toBe(false)
  })
  it('[印あり, 印あり] の机は違反席が [0, 1]', () => {
    expect(findNoCompanionViolationSeats(desk(student('a', { noCompanion: true }), student('b', { noCompanion: true })))).toEqual([0, 1])
  })
  it('applyTemplateNoCompanionMark は入力の生徒を変えない', () => {
    const withMark = student('a', { noCompanion: true, noCompanionReleased: true })
    const snapshotA = JSON.parse(JSON.stringify(withMark))
    applyTemplateNoCompanionMark(withMark, {})
    expect(withMark).toEqual(snapshotA)
    const plain = student('b')
    const snapshotB = JSON.parse(JSON.stringify(plain))
    applyTemplateNoCompanionMark(plain, { noCompanion: true })
    expect(plain).toEqual(snapshotB)
  })
})

describe('noCompanion: 盤面の手動の置き方の止め方（Task 6）', () => {
  it('resolveNoCompanionPlacementBlock: 閉じた席は席の文言、印のある生徒を生徒の居る机へは移動の文言、ほかは null', () => {
    expect(resolveNoCompanionPlacementBlock(desk(student('a', { noCompanion: true }), null), 1, null)).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
    expect(resolveNoCompanionPlacementBlock(desk(student('a'), null), 1, student('b', { noCompanion: true }))).toBe(NO_COMPANION_MOVE_BLOCKED_MESSAGE)
    expect(resolveNoCompanionPlacementBlock(desk(student('a'), null), 1, student('b'))).toBeNull()
    expect(resolveNoCompanionPlacementBlock(desk(student('a', { noCompanion: true, noCompanionReleased: true }), null), 1, null)).toBeNull()
  })
  it('resolveNoCompanionMemoBlock: 閉じた席へ新しいメモは止める。前からあるメモの書き換え・消すは止めない（D11・D4）', () => {
    const closed = desk(student('a', { noCompanion: true }), null)
    expect(resolveNoCompanionMemoBlock(closed, 1, 'メモ')).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
    expect(resolveNoCompanionMemoBlock(closed, 1, '')).toBeNull()
    expect(resolveNoCompanionMemoBlock({ ...closed, memoSlots: [null, '前のメモ'] }, 1, '書き換え')).toBeNull()
    expect(resolveNoCompanionMemoBlock(desk(student('a'), null), 1, 'メモ')).toBeNull()
  })
  it('doesOperationAddNoCompanionViolation: 違反が増えるときだけ true（もとから違反している机の中の操作は止めない）', () => {
    const marked = student('a', { noCompanion: true })
    expect(doesOperationAddNoCompanionViolation([desk(marked, null)], [desk(marked, student('b'))])).toBe(true)
    expect(doesOperationAddNoCompanionViolation([desk(marked, student('b'))], [desk(marked, student('c'))])).toBe(false)
    expect(doesOperationAddNoCompanionViolation([desk(marked, student('b'))], [desk(marked, null)])).toBe(false)
    expect(doesOperationAddNoCompanionViolation([desk(null, null)], [desk(marked, null)])).toBe(false)
  })
  it('clearNoCompanionRelease: 解除の印だけを外し、入力は変えない。無ければ同じ参照', () => {
    const released = student('a', { noCompanion: true, noCompanionReleased: true })
    const out = clearNoCompanionRelease(released)
    expect('noCompanionReleased' in out).toBe(false)
    expect(out.noCompanion).toBe(true)
    expect(released.noCompanionReleased).toBe(true)
    const plain = student('b')
    expect(clearNoCompanionRelease(plain)).toBe(plain)
  })
})

describe('noCompanion: 盤面の空欄メニュー（D3・D12）', () => {
  it('閉じた席: フラグ ON なら「この日だけ同席可にする」、OFF なら出さない（閉じていることは同じ）', () => {
    const closed = desk(student('a', { noCompanion: true }), null)
    expect(resolveNoCompanionSeatMenu(closed, 1, true)).toEqual({ closed: true, showRelease: true, showRestore: false })
    expect(resolveNoCompanionSeatMenu(closed, 1, false)).toEqual({ closed: true, showRelease: false, showRestore: false })
  })
  it('解除済みの席: フラグ ON なら「同席不可に戻す」。普通の席は何も出さない', () => {
    const released = desk(student('a', { noCompanion: true, noCompanionReleased: true }), null)
    expect(resolveNoCompanionSeatMenu(released, 1, true)).toEqual({ closed: false, showRelease: false, showRestore: true })
    expect(resolveNoCompanionSeatMenu(released, 1, false)).toEqual({ closed: false, showRelease: false, showRestore: false })
    expect(resolveNoCompanionSeatMenu(desk(student('a'), null), 1, true)).toEqual({ closed: false, showRelease: false, showRestore: false })
  })
  it('出欠記録が残っている閉じた席（盤面に「同席不可」と出ない席）でも「この日だけ同席可にする」を出す', () => {
    const closedWithRecord = { ...desk(student('a', { noCompanion: true }), null), statusSlots: [null, { status: 'absent' }] } as unknown as DeskCell
    expect(resolveNoCompanionSeatMenu(closedWithRecord, 1, true).showRelease).toBe(true)
  })
})

describe('noCompanion: computeNoCompanionSeatToggle（盤面のメニューの本体）', () => {
  const weeksOf = (d: DeskCell) => [[{ id: 'c1', dateKey: '2026-12-21', slotNumber: 1, desks: [d] }]] as unknown as SlotCell[][]
  it('同席可にして、戻すと元の盤面と同じ。入力の週は変えない。対象でなければ null', () => {
    const original = weeksOf(desk(student('a', { noCompanion: true }), null))
    const snapshot = JSON.parse(JSON.stringify(original))
    const released = computeNoCompanionSeatToggle(original, 0, 'c1', 0, 1, 'release')
    expect(released?.[0][0].desks[0].lesson?.studentSlots[0]?.noCompanionReleased).toBe(true)
    expect(original).toEqual(snapshot)
    expect(computeNoCompanionSeatToggle(released!, 0, 'c1', 0, 1, 'restore')).toEqual(original)
    expect(computeNoCompanionSeatToggle(original, 0, 'c1', 0, 1, 'restore')).toBeNull()
    expect(computeNoCompanionSeatToggle(original, 0, 'nope', 0, 1, 'release')).toBeNull()
  })
})
