// 同席不可（docs/spec-template-conflict-v2.md §11・D5・D9）× 自動割当・警告・出席（Task 7）。
// - 自動割当の候補の席は isStudentSlotBlocked で決まる（閉じた席を候補にしない・「この日だけ同席可」の席は候補になる）。
// - 警告「講師1人に生徒2人配置」は同席不可（印が効いている）の生徒には出さない。印の無い生徒には今までどおり出す。
// - 同席不可の生徒の隣に生徒が居る机は、同席不可の生徒に NO_COMPANION_VIOLATION_WARNING（隣の生徒には出さない）。
// - 出席にした同席不可の生徒の隣は閉じたまま（出席＝その場に居る・D5 で開くのは休み・振無休・別日へ移動だけ）。
// INV-09（警告と自動割当の対象の判定を食い違わせない）／INV-06（出席・出席解除の会計の項目は変えない）。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildStudentStatusEntry,
  clearStudentStatusFromDesk,
  computeHolidayReleaseRestoration,
  convertHolidayDeskEntriesToRecords,
  isStudentSlotBlocked,
  removeStudentFromDeskLesson,
  shouldWarnTwoStudentsPerTeacher,
} from './ScheduleBoardScreen'
import {
  computeNoCompanionSeatToggle,
  doesOperationAddNoCompanionViolation,
  findNoCompanionViolationSeats,
  isSeatClosedByNoCompanion,
  isSeatReleasedFromNoCompanion,
  NO_COMPANION_VIOLATION_WARNING,
  releaseNoCompanionSeat,
  resolveNoCompanionPlacementBlock,
  resolveNoCompanionSeatMenu,
  resolveNoCompanionViolationWarning,
  restoreNoCompanionSeat,
  wouldPlacementBreakNoCompanion,
} from './noCompanion'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusKind } from './types'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')

type Slots = [StudentEntry | null, StudentEntry | null]
const mk = (id: string, extra: Partial<StudentEntry> = {}): StudentEntry => ({
  id, name: `生徒${id}`, managedStudentId: id, grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', ...extra,
})
const A = (extra: Partial<StudentEntry> = {}) => mk('s001', { noCompanion: true, ...extra })
const deskOf = (slots: Slots | null, extra: Partial<DeskCell> = {}): DeskCell => ({
  id: 'd0', teacher: '講師A', manualTeacher: false, ...(slots ? { lesson: { id: 'l_d0', studentSlots: slots } } : {}), ...extra,
})
const cellOf = (desks: DeskCell[]): SlotCell =>
  ({ id: 'c1', dateKey: '2026-12-21', dayLabel: '', dateLabel: '2026-12-21', slotLabel: '1限', slotNumber: 1, timeLabel: '', isOpenDay: true, desks }) as SlotCell

// 盤面の「出席にする」（handleMarkStudentAttended）と同じ順: 記録を作り、席から生徒を外し、記録を席に置く。
const markStatus = (desk: DeskCell, seat: 0 | 1, status: StudentStatusKind): DeskCell => {
  const next: DeskCell = structuredClone(desk)
  const student = next.lesson!.studentSlots[seat]!
  const entry = buildStudentStatusEntry(student, cellOf([next]), next, status)
  removeStudentFromDeskLesson(next, seat)
  const statusSlots: [typeof entry | null, typeof entry | null] = [null, null]
  statusSlots[seat] = entry
  next.statusSlots = statusSlots
  return next
}
const unmarkStatus = (desk: DeskCell, seat: 0 | 1): DeskCell => {
  const next: DeskCell = structuredClone(desk)
  clearStudentStatusFromDesk(next, seat, next.statusSlots![seat]!)
  return next
}

describe('Task 7: 自動割当の候補の席（isStudentSlotBlocked・D9）', () => {
  it('閉じた席は候補にならない（講習も振替も置かれない）', () => {
    const desk = deskOf([A(), null])
    expect(isStudentSlotBlocked(desk, 1)).toBe(true)
  })

  it('閉じた席と普通の空席がある → 普通の空席だけが候補', () => {
    const cell = cellOf([deskOf([A(), null]), deskOf([mk('s002'), null])])
    const open = cell.desks.flatMap((desk, deskIndex) => [0, 1].filter((seat) => !isStudentSlotBlocked(desk, seat)).map((seat) => `${deskIndex}:${seat}`))
    expect(open).toEqual(['1:1'])
  })

  it('「この日だけ同席可」にした席は候補になる', () => {
    const released = releaseNoCompanionSeat(deskOf([A(), null]), 1)!
    expect(isStudentSlotBlocked(released, 1)).toBe(false)
  })

  it('自動割当の席の繰り返しは isStudentSlotBlocked を通る（配線）', () => {
    const start = BOARD_TSX.indexOf('const findBestAutoAssignCandidate = ')
    expect(start).toBeGreaterThan(0)
    const body = BOARD_TSX.slice(start, BOARD_TSX.indexOf('const findBestLectureAutoAssignCandidate = ', start))
    expect(body).toContain('if (isStudentSlotBlocked(desk, studentIndex)) continue')
  })
})

describe('Task 7: 警告「講師1人に生徒2人配置」（D9）', () => {
  it('同席不可の生徒には出ない', () => {
    expect(shouldWarnTwoStudentsPerTeacher({ ruleApplied: true, student: A(), pairedStudent: null })).toBe(false)
  })
  it('印の無い 1 人机の生徒には今までどおり出る', () => {
    expect(shouldWarnTwoStudentsPerTeacher({ ruleApplied: true, student: mk('s002'), pairedStudent: null })).toBe(true)
    expect(shouldWarnTwoStudentsPerTeacher({ ruleApplied: false, student: mk('s002'), pairedStudent: null })).toBe(false)
    expect(shouldWarnTwoStudentsPerTeacher({ ruleApplied: true, student: mk('s002'), pairedStudent: mk('s003') })).toBe(false)
  })
  it('「この日だけ同席可」にした生徒は隣が空いていれば今までどおり出る', () => {
    expect(shouldWarnTwoStudentsPerTeacher({ ruleApplied: true, student: A({ noCompanionReleased: true }), pairedStudent: null })).toBe(true)
  })
  it('警告を集める所は shouldWarnTwoStudentsPerTeacher と resolveNoCompanionViolationWarning を通る（配線）', () => {
    const start = BOARD_TSX.indexOf('const boardStudentWarningsByLocation = useMemo(')
    expect(start).toBeGreaterThan(0)
    const body = BOARD_TSX.slice(start, BOARD_TSX.indexOf('return new Map(Array.from(warningMap.entries())', start))
    expect(body).toContain('shouldWarnTwoStudentsPerTeacher({ ruleApplied: twoStudentsRuleApplied, student, pairedStudent })')
    expect(body).toContain('resolveNoCompanionViolationWarning(desk, studentIndex)')
    expect(body).not.toContain('if (twoStudentsRuleApplied && !pairedStudent)')
  })
})

describe('Task 7: 警告「同席不可の机に同席の生徒がいます」（D4）', () => {
  it('同席不可の生徒の隣に生徒が居る → 同席不可の生徒にだけ出る', () => {
    const desk = deskOf([A(), mk('s002')])
    expect(resolveNoCompanionViolationWarning(desk, 0)).toBe(NO_COMPANION_VIOLATION_WARNING)
    expect(resolveNoCompanionViolationWarning(desk, 1)).toBeNull()
  })
  it('「この日だけ同席可」の机では出ない', () => {
    const desk = deskOf([A({ noCompanionReleased: true }), mk('s002')])
    expect(resolveNoCompanionViolationWarning(desk, 0)).toBeNull()
  })
  it('印の無い 2 人机・1 人だけの同席不可の机では出ない', () => {
    expect(resolveNoCompanionViolationWarning(deskOf([mk('s003'), mk('s002')]), 0)).toBeNull()
    expect(resolveNoCompanionViolationWarning(deskOf([A(), null]), 0)).toBeNull()
  })
})

describe('Task 7: 出席にした同席不可の生徒の隣は閉じたまま（D5）', () => {
  it('出席にしても隣は閉じたまま（手動追加・自動割当とも置けない）', () => {
    const attended = markStatus(deskOf([A(), null]), 0, 'attended')
    expect(attended.lesson).toBeUndefined()
    expect(attended.statusSlots?.[0]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(attended, 1)).toBe(true)
    expect(isStudentSlotBlocked(attended, 1)).toBe(true)
    expect(resolveNoCompanionPlacementBlock(attended, 1, null)).not.toBeNull()
    expect(resolveNoCompanionSeatMenu(attended, 1, true)).toEqual({ closed: true, showRelease: true, showRestore: false })
    // 出席の席そのものは閉じた席ではない（出席の記録がある）。
    expect(isSeatClosedByNoCompanion(attended, 0)).toBe(false)
  })

  it('出席の席が 2 席目でも同じ', () => {
    const attended = markStatus(deskOf([null, A()]), 1, 'attended')
    expect(isSeatClosedByNoCompanion(attended, 0)).toBe(true)
  })

  it('出席を解除すると印つきで戻り、隣は閉じたまま', () => {
    const restored = unmarkStatus(markStatus(deskOf([A(), null]), 0, 'attended'), 0)
    expect(restored.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(restored.statusSlots).toBeUndefined()
    expect(isSeatClosedByNoCompanion(restored, 1)).toBe(true)
  })

  it('出席の間に「この日だけ同席可」→ 隣へ置ける。「同席不可に戻す」→ また閉じる', () => {
    const attended = markStatus(deskOf([A(), null]), 0, 'attended')
    const released = releaseNoCompanionSeat(attended, 1)!
    expect(released).not.toBeNull()
    expect(released.statusSlots?.[0]?.noCompanionReleased).toBe(true)
    expect(isSeatClosedByNoCompanion(released, 1)).toBe(false)
    expect(isSeatReleasedFromNoCompanion(released, 1)).toBe(true)
    expect(isStudentSlotBlocked(released, 1)).toBe(false)
    expect(resolveNoCompanionSeatMenu(released, 1, true)).toEqual({ closed: false, showRelease: false, showRestore: true })
    // 入力の机は変えない。
    expect(attended.statusSlots?.[0]?.noCompanionReleased).toBeUndefined()

    const restoredSeat = restoreNoCompanionSeat(released, 1)!
    expect(restoredSeat.statusSlots?.[0]?.noCompanionReleased).toBeUndefined()
    expect(restoredSeat.statusSlots?.[0]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(restoredSeat, 1)).toBe(true)
  })

  it('盤面のメニューの本体（computeNoCompanionSeatToggle）も出席の机で効く', () => {
    const attended = markStatus(deskOf([A(), null]), 0, 'attended')
    const weeks = [[cellOf([attended])]]
    const next = computeNoCompanionSeatToggle(weeks, 0, 'c1', 0, 1, 'release')!
    expect(next).not.toBeNull()
    expect(isSeatClosedByNoCompanion(next[0][0].desks[0], 1)).toBe(false)
  })

  it('「この日だけ同席可」は出席の記録へ控え、出席を解除して席へ戻すと戻る', () => {
    const attended = markStatus(deskOf([A({ noCompanionReleased: true }), null]), 0, 'attended')
    expect(attended.statusSlots?.[0]?.noCompanionReleased).toBe(true)
    expect(isSeatClosedByNoCompanion(attended, 1)).toBe(false)
    const restored = unmarkStatus(attended, 0)
    expect(restored.lesson?.studentSlots[0]).toMatchObject({ noCompanion: true, noCompanionReleased: true })
    expect(isSeatClosedByNoCompanion(restored, 1)).toBe(false)
  })

  it('出席の間に「この日だけ同席可」→ 出席解除 → 同席可のまま戻る', () => {
    const released = releaseNoCompanionSeat(markStatus(deskOf([A(), null]), 0, 'attended'), 1)!
    const restored = unmarkStatus(released, 0)
    expect(restored.lesson?.studentSlots[0]).toMatchObject({ noCompanion: true, noCompanionReleased: true })
    expect(isSeatReleasedFromNoCompanion(restored, 1)).toBe(true)
  })

  it('出席の同席不可の生徒の隣に、同席不可の生徒を置く・違反の数は今と同じ見方', () => {
    const attended = markStatus(deskOf([A(), null]), 0, 'attended')
    expect(wouldPlacementBreakNoCompanion(attended, 1, mk('s002'))).toBe(true)
    // 出席の生徒（印なし）の隣へ同席不可の生徒を置くのも止める（出席＝その場に居る）。
    const plainAttended = markStatus(deskOf([mk('s003'), null]), 0, 'attended')
    expect(wouldPlacementBreakNoCompanion(plainAttended, 1, A())).toBe(true)
    // 出席の同席不可の生徒と、隣に居る生徒（D4 で残った同席）は違反として数える。
    const withNeighbor: DeskCell = { ...attended, lesson: { id: 'l', studentSlots: [null, mk('s002')] } }
    expect(findNoCompanionViolationSeats(withNeighbor)).toEqual([0])
    expect(doesOperationAddNoCompanionViolation([attended], [withNeighbor])).toBe(true)
  })

  for (const status of ['absent', 'absent-no-makeup', 'moved', 'holiday'] as const) {
    it(`${status} の記録は今までどおり隣が開く`, () => {
      const marked = markStatus(deskOf([A(), null]), 0, status)
      expect(isSeatClosedByNoCompanion(marked, 1)).toBe(false)
      expect(isStudentSlotBlocked(marked, 1)).toBe(false)
      expect(findNoCompanionViolationSeats({ ...marked, lesson: { id: 'l', studentSlots: [null, mk('s002')] } })).toEqual([])
      expect(wouldPlacementBreakNoCompanion(marked, 1, A({ id: 's009', managedStudentId: 's009' }))).toBe(false)
    })
  }

  it('印の無い生徒の出席は今と同じ（隣は開いている）', () => {
    const attended = markStatus(deskOf([mk('s002'), null]), 0, 'attended')
    expect(isSeatClosedByNoCompanion(attended, 1)).toBe(false)
    expect(isStudentSlotBlocked(attended, 1)).toBe(false)
    expect(attended.statusSlots?.[0]).not.toHaveProperty('noCompanion')
    expect(attended.statusSlots?.[0]).not.toHaveProperty('noCompanionReleased')
    expect(releaseNoCompanionSeat(attended, 1)).toBeNull()
  })

  it('出席の記録のある机: 「この日だけ同席可にする」は隣の閉じた席に出て、出席の生徒本人の席には出ない', () => {
    const attended = markStatus(deskOf([A(), null]), 0, 'attended')
    expect(resolveNoCompanionSeatMenu(attended, 1, true)).toEqual({ closed: true, showRelease: true, showRestore: false })
    expect(resolveNoCompanionSeatMenu(attended, 0, true)).toEqual({ closed: false, showRelease: false, showRestore: false })
    expect(releaseNoCompanionSeat(attended, 0)).toBeNull()
    const released = releaseNoCompanionSeat(attended, 1)!
    expect(resolveNoCompanionSeatMenu(released, 0, true)).toEqual({ closed: false, showRelease: false, showRestore: false })
    expect(restoreNoCompanionSeat(released, 0)).toBeNull()
  })
})

// 前の Task のレビュー指摘（2026-12-17）: 「この日だけ同席可」をすべての種類の出欠記録へ控え、席へ戻すと戻す（INV-02・逆の操作で元に戻る）。
// 隣が開くかの判定は変えない（出席の記録だけが席を閉じる）。
describe('「この日だけ同席可」はすべての出欠記録へ控え、戻すと戻る（INV-02）', () => {
  const releasedA = () => releaseNoCompanionSeat(deskOf([A(), null]), 1)!

  for (const status of ['absent', 'absent-no-makeup'] as const) {
    it(`解除済みの A → ${status} → 解除で noCompanionReleased が残る（隣は開いたまま）`, () => {
      const marked = markStatus(releasedA(), 0, status)
      expect(marked.statusSlots?.[0]).toMatchObject({ status, noCompanion: true, noCompanionReleased: true })
      expect(isSeatClosedByNoCompanion(marked, 1)).toBe(false)
      const restored = unmarkStatus(marked, 0)
      expect(restored.lesson?.studentSlots[0]).toMatchObject({ noCompanion: true, noCompanionReleased: true })
      expect(isSeatReleasedFromNoCompanion(restored, 1)).toBe(true)
      expect(isSeatClosedByNoCompanion(restored, 1)).toBe(false)
    })
  }

  it('解除していない A の記録には noCompanionReleased を付けない', () => {
    for (const status of ['attended', 'absent', 'absent-no-makeup', 'moved', 'holiday'] as const) {
      expect(markStatus(deskOf([A(), null]), 0, status).statusSlots?.[0]).not.toHaveProperty('noCompanionReleased')
    }
  })

  it('印の無い生徒の記録に項目を増やさない（noCompanionReleased だけ付いた生徒でも）', () => {
    const entry = markStatus(deskOf([mk('s002', { noCompanionReleased: true }), null]), 0, 'absent').statusSlots?.[0]
    expect(entry).not.toHaveProperty('noCompanion')
    expect(entry).not.toHaveProperty('noCompanionReleased')
  })

  const ledgers = () => ({ manualLectureStockCounts: {}, manualLectureStockOrigins: {}, manualMakeupAdjustments: {}, fallbackLectureStockStudents: {}, fallbackMakeupStudents: {} })
  const holidayCycle = (desk: DeskCell) => {
    const cell = cellOf([structuredClone(desk)])
    convertHolidayDeskEntriesToRecords({ desk: cell.desks[0], cell, enabled: true })
    cell.desks[0].statusSlots = cell.desks[0].statusSlots!.map((entry) => (entry ? { ...entry, holidayStockReturn: { kind: 'none' as const } } : null)) as DeskCell['statusSlots']
    const recorded = structuredClone(cell.desks[0])
    const released = computeHolidayReleaseRestoration({
      weeks: [[cell]], dateKey: cell.dateKey, ledgers: ledgers(), managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n,
      resolveStockId: (s) => s.managedStudentId ?? s.name,
    })
    return { recorded, released, after: released.nextWeeks[0][0].desks[0] }
  }

  it('休日設定 → 休日解除: 解除済みの A は noCompanionReleased つきで戻る', () => {
    const { recorded, released, after } = holidayCycle(releasedA())
    expect(recorded.statusSlots?.[0]).toMatchObject({ status: 'holiday', noCompanion: true, noCompanionReleased: true })
    expect(released.skipped).toEqual([])
    expect(after.lesson?.studentSlots[0]).toMatchObject({ noCompanion: true, noCompanionReleased: true })
    expect(isSeatReleasedFromNoCompanion(after, 1)).toBe(true)
  })

  it('休日設定 → 休日解除（2 人とも戻す経路）: 解除済みの A と隣の B が 2 人とも戻り、違反にならない', () => {
    const both = releaseNoCompanionSeat(deskOf([A(), null]), 1)!
    both.lesson!.studentSlots[1] = mk('s002', { lessonType: 'makeup', makeupSourceDate: '2026-12-14', manualAdded: true })
    expect(findNoCompanionViolationSeats(both)).toEqual([])
    const { released, after } = holidayCycle(both)
    expect(released.skipped).toEqual([])
    expect(after.lesson?.studentSlots[0]).toMatchObject({ noCompanion: true, noCompanionReleased: true })
    expect(after.lesson?.studentSlots[1]?.managedStudentId).toBe('s002')
    expect(findNoCompanionViolationSeats(after)).toEqual([])
  })

  it('出席 → 休日設定 → 休日解除でも控えが残る（出席の記録を休日の記録へ変える経路）', () => {
    const attended = markStatus(releasedA(), 0, 'attended')
    const { recorded } = holidayCycle(attended)
    expect(recorded.statusSlots?.[0]).toMatchObject({ status: 'holiday', noCompanionReleased: true })
  })
})
