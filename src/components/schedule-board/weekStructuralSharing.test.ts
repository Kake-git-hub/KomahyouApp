// 1〜2 週しか触らない操作は、触る週だけを複製する(2026-12-23・操作の計算量・INV-02 / INV-06)。
// 触らない週は同じ参照を次の盤面と「元に戻す」の履歴が共有する。だから
//   (1) 触らない週の机を読まない・複製しない(時間ではなく回数で固定)
//   (2) 渡した盤面を絶対に書き換えない(全部凍らせた盤面を渡しても動く)
// の 2 つを純粋関数ごとに固定する。画面を通した操作列(移動→入替→休み→…→元に戻す)は ScheduleBoardScreen.interaction.test.tsx。
import { describe, expect, it, vi } from 'vitest'

import { buildDemoClassroomPayload } from '../../utils/demoClassroomSeed'
import { getStudentDisplayName } from '../basic-data/basicDataModel'
import {
  cloneWeek,
  cloneWeeksAt,
  computeClearStudentsOnDate,
  computeMakeupStockPlacement,
  computeStudentAbsentMark,
  computeStudentMove,
  computeTeacherMove,
  snapshotWeeksForHistory,
} from './ScheduleBoardScreen'
import type { SlotCell } from './types'

const WEEKS = 52
const SOURCE = 20
const TARGET = 31

// デモ教室は「今日」の週を作るので、作る間だけ時計を止める(実行する日・タイムゾーンで結果が変わらない)。
const NOW = new Date('2026-12-16T12:00:00+09:00')
vi.useFakeTimers({ now: NOW })
const { payload } = buildDemoClassroomPayload({ now: NOW, classroomId: 'structural_sharing_test', workspaceKey: 'main' })
vi.useRealTimers()
const students = payload.students
const managedStudentByAnyName = new Map(students.flatMap((student) => [[student.name, student] as const, [getStudentDisplayName(student), student] as const]))
const resolveName = (name: string) => name

function shiftDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(deepFreeze)
  }
  return value
}

/** 架空のデモ教室の 1 週を 52 週ぶん並べ、全部凍らせる。週ごとに「机を読んだ回数」を数える(複製も机を読むので数に入る)。 */
function buildBoard() {
  const reads = Array.from({ length: WEEKS }, () => 0)
  const base = payload.boardState!.weeks[1]
  const weeks = Array.from({ length: WEEKS }, (_, weekIndex) => cloneWeek(base).map((cell) => {
    const dateKey = shiftDateKey(cell.dateKey, (weekIndex - WEEKS) * 7)
    const { desks, ...rest } = cell
    for (const desk of desks) for (const student of desk.lesson?.studentSlots ?? []) if (student) student.id = `${student.id}_w${weekIndex}`
    deepFreeze(desks)
    const counted = { ...rest, id: cell.id.replace(cell.dateKey, dateKey), dateKey } as SlotCell
    Object.defineProperty(counted, 'desks', { enumerable: true, get: () => { reads[weekIndex] += 1; return desks } })
    return Object.freeze(counted)
  }))
  weeks.forEach(Object.freeze)
  Object.freeze(weeks)
  return { weeks, reads }
}

type Board = ReturnType<typeof buildBoard>

const seats = (week: SlotCell[]) => week.flatMap((cell) => cell.desks.flatMap((desk, deskIndex) => [0, 1].map((studentIndex) => ({
  cellId: cell.id, dateKey: cell.dateKey, isOpenDay: cell.isOpenDay, deskIndex, studentIndex, student: desk.lesson?.studentSlots[studentIndex] ?? null,
  hasRecord: Boolean(desk.statusSlots?.[studentIndex] || desk.memoSlots?.[studentIndex]), mate: desk.lesson?.studentSlots[1 - studentIndex] ?? null, cell,
}))))

/** 生徒の居る席と、その生徒が居ないコマの空席。 */
function pickMove(sourceWeek: SlotCell[], targetWeek: SlotCell[]) {
  const from = seats(sourceWeek).find((seat) => seat.student)!
  const to = seats(targetWeek).find((seat) => seat.isOpenDay && !seat.student && !seat.hasRecord && !seat.mate
    && !seats([seat.cell]).some((other) => other.student?.managedStudentId === from.student!.managedStudentId))!
  return { from, to }
}

/** 触った週だけが新しい参照で、ほかの週は同じ参照・机を読んだ回数 0。 */
function expectOnlyTouched(board: Board, nextWeeks: SlotCell[][], touched: number[]) {
  expect(nextWeeks).not.toBe(board.weeks)
  expect(nextWeeks).toHaveLength(WEEKS)
  expect(nextWeeks.flatMap((week, index) => (week === board.weeks[index] ? [] : [index]))).toEqual(touched)
  expect(board.reads.reduce((total, count, index) => total + (touched.includes(index) ? 0 : count), 0)).toBe(0)
  for (const index of touched) {
    expect(nextWeeks[index]).toHaveLength(board.weeks[index].length)
    nextWeeks[index].forEach((cell, cellIndex) => expect(cell.desks).not.toBe(board.weeks[index][cellIndex].desks))
  }
}

function ledgers() {
  return {
    manualMakeupAdjustments: {}, suppressedMakeupOrigins: {}, fallbackMakeupStudents: {}, manualLectureStockCounts: {},
    manualLectureStockOrigins: {}, fallbackLectureStockStudents: {}, suppressedRegularLessonOccurrences: [] as string[],
  }
}

function move(board: Board, from: { cellId: string; deskIndex: number; studentIndex: number; student: { id: string } | null }, to: { cellId: string; deskIndex: number; studentIndex: number }, weekIndex: number, withSeat = true) {
  board.reads.fill(0)
  return computeStudentMove({
    weeks: board.weeks, weekIndex, cells: board.weeks[weekIndex], movingStudentId: from.student!.id,
    cellId: to.cellId, deskIndex: to.deskIndex, studentIndex: to.studentIndex,
    suppressedRegularLessonOccurrences: [], managedStudentByAnyName, resolveBoardStudentDisplayName: resolveName, templateOriginRules: true,
    ...(withSeat ? { sourceSeat: { cellId: from.cellId, deskIndex: from.deskIndex, studentIndex: from.studentIndex } } : {}),
  })
}

describe('触る週だけを複製する(52 週の盤面・全部凍らせて渡す)', () => {
  it('cloneWeeksAt: 指定した週だけ複製し、重複・範囲外の番号は無視する', () => {
    const board = buildBoard()
    const next = cloneWeeksAt(board.weeks, [TARGET, SOURCE, SOURCE, -1, WEEKS])
    expectOnlyTouched(board, next, [SOURCE, TARGET])
    expect(next[SOURCE]).toEqual(cloneWeek(board.weeks[SOURCE]))
  })

  it('履歴に積む写しは週を複製しない(配列だけ新しい)', () => {
    const board = buildBoard()
    expectOnlyTouched(board, snapshotWeeksForHistory(board.weeks), [])
  })

  it('生徒の移動: 同じ週の中なら 1 週、別の週からなら移動元と移動先の 2 週', () => {
    const board = buildBoard()
    const within = pickMove(board.weeks[TARGET], board.weeks[TARGET])
    const moved = move(board, within.from, within.to, TARGET)
    if (moved.status !== 'moved') throw new Error(moved.message)
    expectOnlyTouched(board, moved.nextWeeks, [TARGET])

    const across = pickMove(board.weeks[SOURCE], board.weeks[TARGET])
    const crossed = move(board, across.from, across.to, TARGET)
    if (crossed.status !== 'moved') throw new Error(crossed.message)
    expectOnlyTouched(board, crossed.nextWeeks, [SOURCE, TARGET])
    expect(seats(crossed.nextWeeks[TARGET]).find((seat) => seat.cellId === across.to.cellId && seat.deskIndex === across.to.deskIndex && seat.studentIndex === across.to.studentIndex)?.student?.managedStudentId).toBe(across.from.student!.managedStudentId)
    expect(seats(crossed.nextWeeks[SOURCE]).some((seat) => seat.student?.id === across.from.student!.id)).toBe(false)
  })

  it('生徒の移動: 席を渡さない呼び方(id だけ)でも、複製するのは移動元と移動先の週だけ', () => {
    const board = buildBoard()
    const { from, to } = pickMove(board.weeks[SOURCE], board.weeks[TARGET])
    const result = move(board, from, to, TARGET, false)
    if (result.status !== 'moved') throw new Error(result.message)
    expect(result.nextWeeks.flatMap((week, index) => (week === board.weeks[index] ? [] : [index]))).toEqual([SOURCE, TARGET])
  })

  it('生徒の入れ替え(別の週どうし): 2 週だけ。両方の席が入れ替わる', () => {
    const board = buildBoard()
    const from = seats(board.weeks[SOURCE]).find((seat) => seat.student)!
    const has = (cell: SlotCell, id: string | undefined) => seats([cell]).some((seat) => seat.student?.managedStudentId === id)
    const to = seats(board.weeks[TARGET]).find((seat) => seat.student && !has(seat.cell, from.student!.managedStudentId) && !has(from.cell, seat.student.managedStudentId))!
    const result = move(board, from, to, TARGET)
    if (result.status !== 'moved') throw new Error(result.message)
    expectOnlyTouched(board, result.nextWeeks, [SOURCE, TARGET])
    expect(result.message).toContain('入れ替えました')
  })

  it('講師の移動: 表示中の週だけ', () => {
    const board = buildBoard()
    const cell = board.weeks[TARGET].find((entry) => entry.isOpenDay && entry.desks[0].teacher.trim())!
    board.reads.fill(0)
    for (const swapMode of ['teacher', 'seat'] as const) {
      const result = computeTeacherMove({ weeks: board.weeks, weekIndex: TARGET, cellId: cell.id, sourceDeskIndex: 0, targetDeskIndex: cell.desks.length - 1, teachers: payload.teachers, swapMode })
      if (result.status !== 'moved') throw new Error(result.message)
      expectOnlyTouched(board, result.nextWeeks, [TARGET])
    }
  })

  it('休み・未消化振替の配置・その日の生徒を空にする: その週だけ', () => {
    const board = buildBoard()
    const { from, to } = pickMove(board.weeks[TARGET], board.weeks[TARGET])
    board.reads.fill(0)
    const absent = computeStudentAbsentMark({
      weeks: board.weeks, weekIndex: TARGET, seat: from, ledgerOriginDatesByKey: {}, managedStudentByAnyName, resolveDisplayName: resolveName,
      resolveStockId: (student) => student.managedStudentId ?? student.name, templateOriginRules: true, ...ledgers(),
    })!
    expectOnlyTouched(board, absent.nextWeeks, [TARGET])

    const placed = computeMakeupStockPlacement({
      weeks: board.weeks, weekIndex: TARGET, cellId: to.cellId, deskIndex: to.deskIndex, studentIndex: to.studentIndex,
      stockStudentKey: from.student!.managedStudentId!, stockDisplayName: from.student!.name,
      placementEntry: {
        studentId: from.student!.managedStudentId!, subject: from.student!.subject, remainingOriginDates: [], remainingOriginLabels: [], remainingOriginReasonLabels: [],
        nextOriginDate: null, nextOriginLabel: null, nextOriginReasonLabel: null,
      },
      selectedOriginToken: null, students, createStudentId: () => 'placed', managedStudentByAnyName, resolveDisplayName: resolveName,
    })
    if (placed.status !== 'placed') throw new Error(placed.status)
    expectOnlyTouched(board, placed.nextWeeks, [TARGET])

    const cleared = computeClearStudentsOnDate({
      weeks: board.weeks, dateKey: from.dateKey, ledgers: ledgers(), scheduleCountAdjustments: [], suppressedMakeupOrigins: {}, suppressedRegularLessonOccurrences: [],
      students, regularLessons: payload.regularLessons, managedStudentByAnyName, resolveDisplayName: resolveName,
      resolveStockId: (student) => student.managedStudentId ?? student.name, ledgerOriginDatesByKey: {}, templateOriginRules: true,
    })
    expectOnlyTouched(board, cleared.nextWeeks, [TARGET])
    expect(cleared.clearedCount).toBeGreaterThan(0)
  })
})
