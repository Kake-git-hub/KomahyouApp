import { describe, expect, it } from 'vitest'
import {
  applyTemplateNoCompanionMark,
  findNoCompanionViolationSeats,
  isNoCompanionActive,
  isSeatClosedByNoCompanion,
  isSeatReleasedFromNoCompanion,
  releaseNoCompanionSeat,
  restoreNoCompanionSeat,
  wouldPlacementBreakNoCompanion,
} from './noCompanion'
import type { DeskCell, StudentEntry } from './types'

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
