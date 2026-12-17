// 同席不可（docs/spec-template-conflict-v2.md §11・D3/D5/D6/D8/D11）× 盤面で生徒を席へ置く手動の経路（Task 6）。
// 経路ごとに「閉じた席へ置こうとすると止まり、盤面は 1 文字も変わらない（toEqual）」を固定する。
// 純関数の経路は関数で、画面のハンドラ（生徒追加・体験・メモ・講習の配置・メニュー）は判定の純関数＋配線の字面で固定する
// （描画テスト環境が無い・作法は boardAbsentAndStockPlacement.test.ts と同じ）。
// INV-02（手入力を消さない・動かさない）／INV-12（配置の一意性・置き方の経路の網羅）。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildStudentStatusEntry,
  clearStudentStatusFromDesk,
  computeHolidayReleaseRestoration,
  computeMakeupStockPlacement,
  computePendingLowerStudentMove,
  computeStudentAbsentMark,
  computeStudentMove,
  computeTeacherMove,
  computeWholeDayTransfer,
  isStudentSlotBlocked,
  summarizeHolidayReleaseSkips,
} from './ScheduleBoardScreen'
import {
  computeNoCompanionSeatToggle,
  findNoCompanionViolationSeats,
  isSeatClosedByNoCompanion,
  NO_COMPANION_MOVE_BLOCKED_MESSAGE,
  NO_COMPANION_PENDING_GUIDANCE,
  NO_COMPANION_SEAT_BLOCKED_MESSAGE,
  resolveNoCompanionMemoBlock,
  resolveNoCompanionPlacementBlock,
} from './noCompanion'
import { placeWholeDayTransferDisplacedStudents } from './wholeDayTransferDisplaced'
import { buildTemplatePendingDeskKey, type TemplatePendingDeskMap } from './templatePendingDesks'
import { applyChecklistPrepOps, isSeatEmpty } from './checklistPrep'
import { buildDeskPickerDesks, resolveScheduleViewTargetSeat } from '../schedule-view/scheduleViewMove'
import * as pairFx from './wholeDayTransferPair.fixture'
import type { DeskCell, SlotCell, StudentEntry } from './types'

const BOARD_TSX = readFileSync(fileURLToPath(new URL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')
const handlerBody = (name: string) => {
  const start = BOARD_TSX.indexOf(`const ${name} = (`)
  expect(start, name).toBeGreaterThan(0)
  const end = BOARD_TSX.indexOf('\n  const ', start + 10)
  return BOARD_TSX.slice(start, end)
}

type Slots = [StudentEntry | null, StudentEntry | null]
const mk = (id: string, extra: Partial<StudentEntry> = {}): StudentEntry => ({
  id, name: `生徒${id}`, managedStudentId: id, grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', ...extra,
})
const A = (extra: Partial<StudentEntry> = {}) => mk('s001', { noCompanion: true, ...extra })
const deskOf = (id: string, teacher: string, slots: Slots | null, extra: Partial<DeskCell> = {}): DeskCell => ({
  id, teacher, manualTeacher: false, ...(slots ? { lesson: { id: `l_${id}`, studentSlots: slots } } : {}), ...extra,
})
const cellOf = (id: string, dateKey: string, slotNumber: number, desks: DeskCell[]): SlotCell =>
  ({ id, dateKey, dayLabel: '', dateLabel: dateKey, slotLabel: `${slotNumber}限`, slotNumber, timeLabel: '', isOpenDay: true, desks }) as SlotCell

// c1（月 1 限）: 机 0 = 印のある A だけ（席 1 が閉じる）／机 1 = s002 だけ／机 2 = s003・s004 の 2 人／机 3 = 講師だけ。
// c2（火 1 限）: 机 0 = s005 だけ／机 1 = 講師だけ。
const board = (): SlotCell[][] => [[
  cellOf('c1', '2026-12-21', 1, [
    deskOf('d0', '講師A', [A(), null]),
    deskOf('d1', '講師B', [mk('s002'), null]),
    deskOf('d2', '講師C', [mk('s003'), mk('s004')]),
    deskOf('d3', '講師D', null),
  ]),
  cellOf('c2', '2026-12-22', 1, [
    deskOf('e0', '講師A', [mk('s005'), null]),
    deskOf('e1', '講師B', null),
  ]),
]]
const moveParams = (weeks: SlotCell[][]) => ({
  weeks, weekIndex: 0, cells: weeks[0],
  suppressedRegularLessonOccurrences: [] as string[],
  managedStudentByAnyName: new Map(),
  resolveBoardStudentDisplayName: (n: string) => n,
})
const deskAt = (weeks: SlotCell[][], cellId: string, deskIndex: number) => weeks.flat().find((c) => c.id === cellId)!.desks[deskIndex]
const noLedgers = () => ({
  manualMakeupAdjustments: {}, suppressedMakeupOrigins: {}, fallbackMakeupStudents: {},
  manualLectureStockCounts: {}, manualLectureStockOrigins: {}, fallbackLectureStockStudents: {}, suppressedRegularLessonOccurrences: [] as string[],
})
const stockEntry = () => ({
  studentId: 's009', subject: '数', remainingOriginDates: ['2026-12-14'], remainingOriginLabels: ['2026/12/14(月) 1限'], remainingOriginReasonLabels: ['休み'],
  nextOriginDate: '2026-12-14', nextOriginLabel: '2026/12/14(月) 1限', nextOriginReasonLabel: '休み',
})
const placeMakeup = (weeks: SlotCell[][], target: { cellId: string; deskIndex: number; studentIndex: number }) => computeMakeupStockPlacement({
  weeks, weekIndex: 0, ...target, stockStudentKey: 's009', stockDisplayName: '生徒s009', placementEntry: stockEntry(), selectedOriginToken: null, students: [],
  createStudentId: (cellId, deskIndex, studentIndex) => `${cellId}_${deskIndex}_${studentIndex}_x`, managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n,
})

type RouteOutcome = { blocked: boolean; weeks: SlotCell[][] }

// 経路の一覧表: 閉じた席（c1 机 0 の席 1）へ置こうとすると止まり、盤面は変わらない。
const ROUTES: Array<[string, (weeks: SlotCell[][]) => RouteOutcome]> = [
  ['1. 手動の生徒追加（handleSaveAddedStudent）', (weeks) => {
    const block = resolveNoCompanionPlacementBlock(deskAt(weeks, 'c1', 0), 1, null)
    expect(block).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
    const body = handlerBody('handleSaveAddedStudent')
    const guard = body.indexOf('resolveNoCompanionPlacementBlock(targetDesk, studentMenu.studentIndex, null)')
    expect(guard).toBeGreaterThan(0)
    expect(body.indexOf('commitWeeks(')).toBeGreaterThan(guard)
    return { blocked: Boolean(block), weeks }
  }],
  ['2. 体験授業（handleSaveTrialStudent）', (weeks) => {
    const block = resolveNoCompanionPlacementBlock(deskAt(weeks, 'c1', 0), 1, null)
    const body = handlerBody('handleSaveTrialStudent')
    const guard = body.indexOf('resolveNoCompanionPlacementBlock(targetDesk, studentMenu.studentIndex, null)')
    expect(guard).toBeGreaterThan(0)
    expect(body.indexOf('commitWeeks(')).toBeGreaterThan(guard)
    return { blocked: Boolean(block), weeks }
  }],
  ['3. メモ（handleSaveMemo・D11）', (weeks) => {
    const block = resolveNoCompanionMemoBlock(deskAt(weeks, 'c1', 0), 1, '自習')
    expect(block).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
    const body = handlerBody('handleSaveMemo')
    const guard = body.indexOf('resolveNoCompanionMemoBlock(targetDesk, studentMenu.studentIndex, normalizedMemo)')
    expect(guard).toBeGreaterThan(0)
    expect(body.indexOf('commitWeeks(')).toBeGreaterThan(guard)
    return { blocked: Boolean(block), weeks }
  }],
  ['4. 移動（同じ日の別の机・別の日から閉じた席へ）', (weeks) => {
    const sameDay = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's002', cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    expect(sameDay).toEqual({ status: 'blocked', message: NO_COMPANION_SEAT_BLOCKED_MESSAGE })
    const otherDay = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's005', cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    expect(otherDay).toEqual({ status: 'blocked', message: NO_COMPANION_SEAT_BLOCKED_MESSAGE })
    return { blocked: sameDay.status === 'blocked' && otherDay.status === 'blocked', weeks }
  }],
  ['5. 保留の下段の移動（computePendingLowerStudentMove）', (weeks) => {
    const lowerKey = buildTemplatePendingDeskKey('c2', 'e1')
    const pending: TemplatePendingDeskMap = { [lowerKey]: { lower: { lesson: { id: 'lower', studentSlots: [mk('s009', { manualAdded: true }), null] } }, effectiveStartDate: '2026-12-01', createdAt: 'x' } } as TemplatePendingDeskMap
    const result = computePendingLowerStudentMove({
      ...moveParams(weeks), templatePendingDesks: pending, source: { cellId: 'c2', deskId: 'e1', lowerIndex: 0 }, cellId: 'c1', deskIndex: 0, studentIndex: 1,
    })
    expect(result).toEqual({ status: 'blocked', message: NO_COMPANION_SEAT_BLOCKED_MESSAGE })
    return { blocked: result.status === 'blocked', weeks }
  }],
  ['6. 日程表のコマ組み（席の解決・机選びの一覧で選べない）', (weeks) => {
    const cell = weeks[0][0]
    const resolved = resolveScheduleViewTargetSeat(cell, { targetDateKey: '2026-12-21', targetSlotNumber: 1, deskIndex: 0, studentIndex: 1, deskId: 'd0' })
    expect(resolved.ok).toBe(false)
    if (!resolved.ok) expect(resolved.reason).toContain('席2=同席不可')
    const seat = buildDeskPickerDesks(cell)[0].seats[1]
    expect(seat.selectable).toBe(false)
    expect(seat.statusLabel).toBe('同席不可')
    // 印の無い机の空き席は従来どおり選べる。
    expect(buildDeskPickerDesks(cell)[1].seats[1].selectable).toBe(true)
    return { blocked: !resolved.ok && !seat.selectable, weeks }
  }],
  ['7. 未消化振替の配置（computeMakeupStockPlacement）', (weeks) => {
    const result = placeMakeup(weeks, { cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    expect(result).toEqual({ status: 'blocked', message: NO_COMPANION_SEAT_BLOCKED_MESSAGE })
    return { blocked: result.status === 'blocked', weeks }
  }],
  ['8. 未消化講習の手動配置（handlePlaceLectureFromStock）', (weeks) => {
    const block = resolveNoCompanionPlacementBlock(deskAt(weeks, 'c1', 0), 1, null)
    const body = handlerBody('handlePlaceLectureFromStock')
    const guard = body.indexOf('resolveNoCompanionPlacementBlock(targetDesk, studentIndex, null)')
    expect(guard).toBeGreaterThan(0)
    expect(body.indexOf('confirmReopenForPlacements(')).toBeGreaterThan(guard)
    expect(body.indexOf('commitWeeks(')).toBeGreaterThan(guard)
    return { blocked: Boolean(block), weeks }
  }],
  ['9. 休日解除の席の復元（閉じた席へは戻さない）', (weeks) => {
    const cell = weeks[0][0]
    const desk = cell.desks[0]
    const record = { ...buildStudentStatusEntry(mk('s006'), cell, desk, 'holiday'), holidayStockReturn: { kind: 'none' as const } }
    desk.statusSlots = [null, record]
    const before = JSON.parse(JSON.stringify(weeks))
    const released = computeHolidayReleaseRestoration({
      weeks, dateKey: '2026-12-21', ledgers: { manualLectureStockCounts: {}, manualLectureStockOrigins: {}, manualMakeupAdjustments: {}, fallbackLectureStockStudents: {}, fallbackMakeupStudents: {} },
      managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n, resolveStockId: (s) => s.managedStudentId ?? s.name,
    })
    expect(released.skipped).toEqual([{ studentName: '生徒s006', reason: 'no-companion' }])
    expect(summarizeHolidayReleaseSkips(released.skipped)).toBe('同席不可の席のため1件')
    expect(released.restoredStudentNames).toEqual([])
    expect(released.nextWeeks).toEqual(before)
    return { blocked: true, weeks: released.nextWeeks.map((week) => week.map((c) => (c.id !== 'c1' ? c : { ...c, desks: c.desks.map((d, i) => (i === 0 ? { ...d, statusSlots: undefined } : d)) }))) }
  }],
  ['10. 丸ごと振替で押し出した授業の行き先（閉じた席に残さない・ずらす）', (weeks) => {
    const cell = weeks[0][0]
    const before = JSON.parse(JSON.stringify(cell))
    const trial = mk('trial1', { lessonType: 'trial', manualAdded: true, managedStudentId: undefined })
    const placed = placeWholeDayTransferDisplacedStudents({
      cell: JSON.parse(JSON.stringify(cell)) as SlotCell, displaced: [{ cellId: 'c1', slotNumber: 1, deskIndex: 0, seatIndex: 1, student: trial }],
      pendingDesks: {}, sourceDateKey: '2026-12-14', targetDateKey: '2026-12-21', createdAt: 'x',
    })
    expect(placed.outcomes).toHaveLength(1)
    expect(placed.outcomes[0].placement).toBe('shifted')
    expect(placed.outcomes[0].placedDeskIndex).not.toBe(0)
    expect(cell).toEqual(before)
    return { blocked: placed.outcomes[0].placedDeskIndex !== 0, weeks }
  }],
  ['11. 確認リストの「準備する」（applyChecklistPrepOps・isSeatEmpty）', (weeks) => {
    expect(isSeatEmpty(deskAt(weeks, 'c1', 0), 1)).toBe(false)
    const applied = applyChecklistPrepOps(weeks, [{ kind: 'trial', cellId: 'c1', deskIndex: 0, studentIndex: 1, name: '体験', grade: '中1', subject: '英' }] as never)
    expect(applied.skipped).toBe(1)
    return { blocked: applied.skipped === 1, weeks: applied.weeks }
  }],
  ['12. 自動割当の席の候補（isStudentSlotBlocked・判定は次の Task でも同じ関数）', (weeks) => {
    expect(isStudentSlotBlocked(deskAt(weeks, 'c1', 0), 1)).toBe(true)
    expect(isStudentSlotBlocked(deskAt(weeks, 'c1', 1), 1)).toBe(false)
    return { blocked: true, weeks }
  }],
]

describe('同席不可 × 盤面で生徒を置く手動の経路（経路の一覧表）', () => {
  it.each(ROUTES)('%s: 閉じた席へは置けず、盤面は変わらない', (_name, run) => {
    const weeks = board()
    const before = JSON.parse(JSON.stringify(weeks))
    const outcome = run(weeks)
    expect(outcome.blocked).toBe(true)
    expect(outcome.weeks).toEqual(before)
    expect(isSeatClosedByNoCompanion(deskAt(outcome.weeks, 'c1', 0), 1)).toBe(true)
  })

  it('対照: 印の無い机の空き席へは従来どおり置ける（移動・振替）', () => {
    const moved = computeStudentMove({ ...moveParams(board()), movingStudentId: 's005', cellId: 'c1', deskIndex: 1, studentIndex: 1 })
    expect(moved.status).toBe('moved')
    expect(placeMakeup(board(), { cellId: 'c1', deskIndex: 1, studentIndex: 1 }).status).toBe('placed')
  })
})

describe('同席不可 × 入れ替え（D6・Review Focus 3）', () => {
  it('印のある A と 2 人机の生徒 B（s003）の入れ替え → 止まる。盤面は変わらない', () => {
    const weeks = board()
    const before = JSON.parse(JSON.stringify(weeks))
    const result = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's001', cellId: 'c1', deskIndex: 2, studentIndex: 0 })
    expect(result).toEqual({ status: 'blocked', message: NO_COMPANION_MOVE_BLOCKED_MESSAGE })
    expect(weeks).toEqual(before)
  })

  it('逆向き（2 人机の B を A の席へ）も止まる', () => {
    const result = computeStudentMove({ ...moveParams(board()), movingStudentId: 's003', cellId: 'c1', deskIndex: 0, studentIndex: 0 })
    expect(result).toEqual({ status: 'blocked', message: NO_COMPANION_MOVE_BLOCKED_MESSAGE })
  })

  it('A と 1 人机の生徒 C（s002）の入れ替え → 入れ替わり、A の印は A と一緒に動く（閉じる席も移る）', () => {
    const result = computeStudentMove({ ...moveParams(board()), movingStudentId: 's001', cellId: 'c1', deskIndex: 1, studentIndex: 0 })
    if (result.status !== 'moved') throw new Error(result.message)
    const d0 = deskAt(result.nextWeeks, 'c1', 0)
    const d1 = deskAt(result.nextWeeks, 'c1', 1)
    expect(d1.lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 's001', noCompanion: true })
    expect(d0.lesson?.studentSlots[0]?.managedStudentId).toBe('s002')
    expect(isSeatClosedByNoCompanion(d1, 1)).toBe(true)
    expect(isSeatClosedByNoCompanion(d0, 1)).toBe(false)
  })

  it('もとから違反している机（D4 で残した同席）の中の操作は止めない: [A, X] の X と 1 人机の Y を入れ替えても違反は増えない', () => {
    const weeks = board()
    weeks[0][0].desks[0].lesson!.studentSlots[1] = mk('s010', { lessonType: 'makeup', makeupSourceDate: '2026-12-14' })
    const result = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's010', cellId: 'c1', deskIndex: 1, studentIndex: 0 })
    expect(result.status).toBe('moved')
    if (result.status !== 'moved') return
    expect(findNoCompanionViolationSeats(deskAt(result.nextWeeks, 'c1', 0))).toEqual([0])
  })

  it('もとから違反している机から同席の生徒を外へ動かすのは止めない（違反が減る）', () => {
    const weeks = board()
    weeks[0][0].desks[0].lesson!.studentSlots[1] = mk('s010', { lessonType: 'makeup', makeupSourceDate: '2026-12-14' })
    const result = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's010', cellId: 'c1', deskIndex: 3, studentIndex: 0 })
    expect(result.status).toBe('moved')
  })
})

describe('同席不可 × 移動（D6）', () => {
  it('A を空の机へ → 印ごと移り、移った先の空き席が閉じる。元の机は開く', () => {
    const result = computeStudentMove({ ...moveParams(board()), movingStudentId: 's001', cellId: 'c1', deskIndex: 3, studentIndex: 0 })
    if (result.status !== 'moved') throw new Error(result.message)
    expect(deskAt(result.nextWeeks, 'c1', 3).lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(deskAt(result.nextWeeks, 'c1', 3), 1)).toBe(true)
    expect(deskAt(result.nextWeeks, 'c1', 0).lesson).toBeUndefined()
  })

  it('A を生徒の居る机の空席へ → 「同席不可の授業は、ほかの生徒がいる机へ移せません」で止まる。盤面は変わらない', () => {
    const weeks = board()
    const before = JSON.parse(JSON.stringify(weeks))
    const result = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's001', cellId: 'c1', deskIndex: 1, studentIndex: 1 })
    expect(result).toEqual({ status: 'blocked', message: NO_COMPANION_MOVE_BLOCKED_MESSAGE })
    expect(weeks).toEqual(before)
  })

  it('A を別の日の空の机へ → 振替になっても印は残る（別の日の机の空き席が閉じる）', () => {
    const result = computeStudentMove({ ...moveParams(board()), movingStudentId: 's001', cellId: 'c2', deskIndex: 1, studentIndex: 0 })
    if (result.status !== 'moved') throw new Error(result.message)
    const moved = deskAt(result.nextWeeks, 'c2', 1).lesson?.studentSlots[0]
    expect(moved).toMatchObject({ lessonType: 'makeup', noCompanion: true })
    expect(isSeatClosedByNoCompanion(deskAt(result.nextWeeks, 'c2', 1), 1)).toBe(true)
  })

  it('A の机の中で席を替える（席 0 → 席 1）のは止めない', () => {
    const result = computeStudentMove({ ...moveParams(board()), movingStudentId: 's001', cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    expect(result.status).toBe('moved')
  })

  it('「この日だけ同席可」の印は別の机へ持ち出さない（その日のその机だけ）', () => {
    const weeks = board()
    weeks[0][0].desks[0].lesson!.studentSlots[0] = A({ noCompanionReleased: true })
    const result = computeStudentMove({ ...moveParams(weeks), movingStudentId: 's001', cellId: 'c1', deskIndex: 3, studentIndex: 0 })
    if (result.status !== 'moved') throw new Error(result.message)
    const moved = deskAt(result.nextWeeks, 'c1', 3).lesson?.studentSlots[0]
    expect(moved?.noCompanion).toBe(true)
    expect(moved && 'noCompanionReleased' in moved).toBe(false)
  })
})

describe('同席不可 × 休み（D5・Review Focus 5）', () => {
  const absent = (weeks: SlotCell[][]) => computeStudentAbsentMark({
    weeks, weekIndex: 0, seat: { cellId: 'c1', deskIndex: 0, studentIndex: 0 }, ledgerOriginDatesByKey: {}, managedStudentByAnyName: new Map(),
    resolveDisplayName: (n) => n, resolveStockId: (s) => s.managedStudentId ?? s.name, ...noLedgers(),
  })

  it('A を休みにすると出欠記録に印が控えられ、隣の席は開く。隣へ振替を置いて休みを解除 → A は印つきで戻り、振替も残る（警告の対象）', () => {
    const marked = absent(board())
    if (!marked) throw new Error('absent')
    const d0 = deskAt(marked.nextWeeks, 'c1', 0)
    expect(d0.statusSlots?.[0]).toMatchObject({ status: 'absent', noCompanion: true })
    expect(isSeatClosedByNoCompanion(d0, 1)).toBe(false)

    const placed = placeMakeup(marked.nextWeeks, { cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    if (placed.status !== 'placed') throw new Error(placed.status)
    const weeks = placed.nextWeeks
    const desk = deskAt(weeks, 'c1', 0)
    const restored = clearStudentStatusFromDesk(desk, 0, desk.statusSlots![0]!)
    expect(restored).toMatchObject({ managedStudentId: 's001', noCompanion: true })
    expect(desk.lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 's001', noCompanion: true })
    expect(desk.lesson?.studentSlots[1]).toMatchObject({ managedStudentId: undefined, lessonType: 'makeup' })
    expect(findNoCompanionViolationSeats(desk)).toEqual([0])
  })

  it('印の無い生徒の出欠記録には印の項目を足さない（保存の形を変えない）', () => {
    const weeks = board()
    const cell = weeks[0][0]
    const entry = buildStudentStatusEntry(mk('s002'), cell, cell.desks[1], 'absent')
    expect('noCompanion' in entry).toBe(false)
  })
})

describe('同席不可 × 盤面のメニュー（D3）', () => {
  it('「この日だけ同席可にする」→ 隣へ置ける → 置いた生徒を消す →「同席不可に戻す」で元の盤面と同じ', () => {
    const original = board()
    const released = computeNoCompanionSeatToggle(original, 0, 'c1', 0, 1, 'release')
    if (!released) throw new Error('release')
    expect(resolveNoCompanionPlacementBlock(deskAt(released, 'c1', 0), 1, null)).toBeNull()
    const placed = placeMakeup(released, { cellId: 'c1', deskIndex: 0, studentIndex: 1 })
    if (placed.status !== 'placed') throw new Error(placed.status)
    expect(findNoCompanionViolationSeats(deskAt(placed.nextWeeks, 'c1', 0))).toEqual([])
    const removed = JSON.parse(JSON.stringify(placed.nextWeeks)) as SlotCell[][]
    deskAt(removed, 'c1', 0).lesson!.studentSlots[1] = null
    const restored = computeNoCompanionSeatToggle(removed, 0, 'c1', 0, 1, 'restore')
    expect(restored).toEqual(board())
  })

  it('メニューのハンドラは commitWeeks（＝元に戻す 1 回で戻る）を通し、操作痕跡に残す。ボタンはフラグ ON の分岐の内側', () => {
    for (const [name, action, trace] of [['handleReleaseNoCompanionSeat', "'release'", 'この日だけ同席可にした'], ['handleRestoreNoCompanionSeat', "'restore'", '同席不可に戻した']] as const) {
      const body = handlerBody(name)
      const compute = body.indexOf(`computeNoCompanionSeatToggle(weeks, weekIndex, cellId, deskIndex, seat, ${action})`)
      expect(compute, name).toBeGreaterThan(0)
      expect(body.indexOf('commitWeeks(nextWeeks, weekIndex, cellId, deskIndex)')).toBeGreaterThan(compute)
      expect(body).toContain(trace)
    }
    expect(BOARD_TSX).toMatch(/noCompanionSeatMenu\.showRelease \? \(\s*<button[^\n]*data-testid="menu-release-no-companion-button">この日だけ同席可にする<\/button>/u)
    expect(BOARD_TSX).toMatch(/noCompanionSeatMenu\.showRestore \? \(\s*<button[^\n]*data-testid="menu-restore-no-companion-button">同席不可に戻す<\/button>/u)
    expect(BOARD_TSX).toContain('resolveNoCompanionSeatMenu(emptyMenuContext?.desk, studentMenu?.studentIndex ?? -1, noCompanionSeatEnabled)')
  })
})

describe('同席不可 × 机が動く操作（丸ごと振替・付け替え・講師の入れ替え・D8）', () => {
  it('丸ごと振替: A は振替先の同じ机番号へ印ごと移り、空いた側の席は閉じたまま', () => {
    const weeks = board()
    // 丸ごと振替は振替元と振替先の机の数がそろっている必要がある。
    weeks[0][1].desks.push(deskOf('e2', '講師C', null), deskOf('e3', '講師D', null))
    const result = computeWholeDayTransfer({
      weeks, sourceDateKey: '2026-12-21', targetDateKey: '2026-12-22', ...noLedgers(), scheduleCountAdjustments: [],
      students: [], teachers: [], regularLessons: [], managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n,
      resolveStockId: (s) => s.managedStudentId ?? s.name, ledgerOriginDatesByKey: {},
    })
    if (result.status !== 'transferred') throw new Error(result.status)
    const moved = deskAt(result.nextWeeks, 'c2', 0)
    expect(moved.lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 's001', noCompanion: true })
    expect(isSeatClosedByNoCompanion(moved, 1)).toBe(true)
  })

  it('付け替え: テンプレの印のある授業は付け替え先の日でも席を閉じる', () => {
    const rows = [pairFx.row('r0', 't1', 'sA', '', { noCompanion: true }), pairFx.row('r1', 't2', 'sB')]
    const result = pairFx.pairedOrThrow(pairFx.pairOf(pairFx.buildBoard(rows), { rows }))
    const desk = pairFx.cellAt(result.nextWeeks, pairFx.D2).desks.find((d) => d.lesson?.studentSlots.some((s) => s?.managedStudentId === 'sA'))!
    const seat = desk.lesson!.studentSlots.findIndex((s) => s?.managedStudentId === 'sA')
    expect(desk.lesson!.studentSlots[seat]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(desk, seat === 0 ? 1 : 0)).toBe(true)
  })

  it.each([['teacher'], ['seat']] as const)('講師の入れ替え（swapMode=%s）の後も A の机の空き席は閉じたまま', (swapMode) => {
    const result = computeTeacherMove({ weeks: board(), weekIndex: 0, cellId: 'c1', sourceDeskIndex: 0, targetDeskIndex: 3, swapMode })
    if (result.status !== 'moved') throw new Error(result.message)
    const desks = deskAt(result.nextWeeks, 'c1', 0).lesson ? [deskAt(result.nextWeeks, 'c1', 0)] : [deskAt(result.nextWeeks, 'c1', 3)]
    const deskWithA = desks[0]
    expect(deskWithA.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(isSeatClosedByNoCompanion(deskWithA, 1)).toBe(true)
  })
})

describe('同席不可 × 休日解除（閉じた席へは戻さず保留へ・逆操作は保つ）', () => {
  const ledgers = () => ({ manualLectureStockCounts: {}, manualLectureStockOrigins: {}, manualMakeupAdjustments: {}, fallbackLectureStockStudents: {}, fallbackMakeupStudents: {} })
  const release = (weeks: SlotCell[][], templatePendingDesks?: TemplatePendingDeskMap) => computeHolidayReleaseRestoration({
    weeks, dateKey: '2026-12-21', ledgers: ledgers(), managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n,
    resolveStockId: (s) => s.managedStudentId ?? s.name, ...(templatePendingDesks ? { templatePendingDesks, createdAt: 'x' } : {}),
  })

  it('保留マップがあれば、閉じた席の生徒は同じ机の下段へ戻す（記録は消える・席は空いたまま）', () => {
    const weeks = board()
    const cell = weeks[0][0]
    cell.desks[0].statusSlots = [null, { ...buildStudentStatusEntry(mk('s006'), cell, cell.desks[0], 'holiday'), holidayStockReturn: { kind: 'none' } }]
    const released = release(weeks, {})
    expect(released.pendingRestoredStudentNames).toEqual(['生徒s006'])
    const desk = deskAt(released.nextWeeks, 'c1', 0)
    expect(desk.lesson?.studentSlots[1]).toBeNull()
    expect(released.nextTemplatePendingDesks?.[buildTemplatePendingDeskKey('c1', 'd0')]?.lower.lesson?.studentSlots[1]?.managedStudentId).toBe('s006')
  })

  it('休日設定の逆操作: 同じ机の A（印）と隣の生徒が 2 人とも休日の記録なら、2 人とも席へ戻す', () => {
    const weeks = board()
    const cell = weeks[0][0]
    const desk = cell.desks[0]
    const recordA = { ...buildStudentStatusEntry(A(), cell, desk, 'holiday'), holidayStockReturn: { kind: 'none' as const } }
    const recordB = { ...buildStudentStatusEntry(mk('s006', { lessonType: 'makeup', makeupSourceDate: '2026-12-14', manualAdded: true }), cell, desk, 'holiday'), holidayStockReturn: { kind: 'none' as const } }
    desk.lesson = undefined
    desk.statusSlots = [recordA, recordB]
    const released = release(weeks)
    expect(released.skipped).toEqual([])
    const after = deskAt(released.nextWeeks, 'c1', 0)
    expect(after.lesson?.studentSlots[0]).toMatchObject({ managedStudentId: 's001', noCompanion: true })
    expect(after.lesson?.studentSlots[1]?.managedStudentId).toBe('s006')
  })
})

// 最終レビュー 2026-12-17 指摘 1: 休日解除で戻す席が同席不可で閉じていて保留（下段）へ戻したときの案内は、保留のメニューの採用ではなく
// 「この日だけ同席可にする」か動かす（下段の採用は閉じた席へ上がれない・上段の採用は戻した生徒を捨てる）。
describe('休日解除で同席不可の席から保留（下段）へ戻したときの案内', () => {
  it('理由文は「この日だけ同席可にする」か下段の生徒を動かす案内（採用を勧めない）', () => {
    const weeks = board()
    const cell = weeks[0][0]
    const desk = cell.desks[0]
    desk.statusSlots = [null, { ...buildStudentStatusEntry(mk('s006'), cell, desk, 'holiday'), holidayStockReturn: { kind: 'none' as const } }]
    const released = computeHolidayReleaseRestoration({
      weeks, dateKey: '2026-12-21', ledgers: { manualLectureStockCounts: {}, manualLectureStockOrigins: {}, manualMakeupAdjustments: {}, fallbackLectureStockStudents: {}, fallbackMakeupStudents: {} },
      managedStudentByAnyName: new Map(), resolveDisplayName: (n) => n, resolveStockId: (s) => s.managedStudentId ?? s.name,
      templatePendingDesks: {}, templateOriginRules: true, createdAt: '2026-12-17T00:00:00.000Z',
    })
    expect(released.pendingRestoredStudentNames).toEqual(['生徒s006'])
    const entry = released.nextTemplatePendingDesks?.[buildTemplatePendingDeskKey('c1', 'd0')]
    expect(entry?.lower.lesson?.studentSlots[1]?.managedStudentId).toBe('s006')
    expect(entry?.origin?.note).toBe(`休日設定の解除（2026-12-21）で戻す席が同席不可の席だったため、保留（下段）に戻しました。${NO_COMPANION_PENDING_GUIDANCE}`)
    expect(NO_COMPANION_PENDING_GUIDANCE).toBe('『この日だけ同席可にする』か、下段の生徒をほかの席へ動かしてください。')
    expect(entry?.origin?.note).not.toContain('採用')
  })
})
