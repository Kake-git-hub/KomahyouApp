// @vitest-environment jsdom
// 画面を実際に押すテスト(2026-12-23・docs/test-strategy.md「画面を実際に押すテスト」)。
// 盤面の計算は純粋関数のテストが守るが、「ボタン → 処理 → 画面と App への通知」のつなぎ方はそこでは落ちない。
// ここは架空のデモ教室(demoClassroomSeed・生徒N / 講師N)で盤面を描き、室長と同じボタンと席だけを押して、
//   (1) 画面の表示  (2) App へ渡る保存通知(onBoardStateChange。userInitiated: true が「保存が要る」の印)
// の両方を確かめる。★内部関数を直接呼ばない・ソースの字面を調べない(それは別のテストの役割)。
// @testing-library は無いので react-dom/client の createRoot と act で描画する(作法は useInstallGuide.test.tsx)。
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppSnapshotPayload, ClassroomSettings, PersistedBoardState } from '../../types/appState'
import { buildDemoClassroomPayload } from '../../utils/demoClassroomSeed'
import { ScheduleBoardScreen } from './ScheduleBoardScreen'

// テンプレ保存の直前に出る控えの PDF だけは差し替える(jsdom に canvas が無い・ファイルを落とすだけで盤面には影響しない)。
const { exportReport } = vi.hoisted(() => ({ exportReport: vi.fn(async () => {}) }))
vi.mock('../../utils/pdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/pdf')>()),
  exportTemplateOverwriteReport: exportReport,
}))

// 触らない週は、操作の前後の盤面と「元に戻す」の履歴が同じ参照を共有する(2026-12-23・操作の計算量)。だから誰もその場で書き換えないことが前提。
// 操作のたびに通る操作の記録へ渡る「前の盤面・次の盤面」(state そのもの)を受け取ったところで全部凍らせ、後の操作が書き換えたら例外で落ちるようにする。
const { boards } = vi.hoisted(() => ({ boards: [] as Array<{ previous: readonly unknown[]; next: readonly unknown[] }> }))
vi.mock('../../utils/operationTrace', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../utils/operationTrace')>()
  const record = (previous: readonly unknown[], next: readonly unknown[]) => { boards.push({ previous: deepFreeze(previous), next: deepFreeze(next) }) }
  return {
    ...original,
    summarizeBoardCommitForTrace: (input: Parameters<typeof original.summarizeBoardCommitForTrace>[0]) => { record(input.previousWeeks, input.nextWeeks); return original.summarizeBoardCommitForTrace(input) },
    summarizeWeeksDiff: (previous: Parameters<typeof original.summarizeWeeksDiff>[0], next: Parameters<typeof original.summarizeWeeksDiff>[1]) => { record(previous, next); return original.summarizeWeeksDiff(previous, next) },
  }
})
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(deepFreeze)
  }
  return value
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// 2026-12-16(水)の日本時間 正午。UTC でも同じ日付なので、実行環境のタイムゾーンが UTC(CI)でも日本でも結果は同じ。
// ★想定しているのは UTC と日本時間だけ。日付は実行環境のローカル時刻で決まるので、ほかのタイムゾーン(例: UTC-12)では日付や曜日がずれて落ちうる。
// 今週 = 12/14〜12/20。デモ教室の盤面は先週・今週・来週の 3 週。
const NOW = new Date('2026-12-16T12:00:00+09:00')
const CLASSROOM_ID = 'interaction_test_classroom'

type Notice = { state: PersistedBoardState; userInitiated: boolean | undefined }

let payload: AppSnapshotPayload
let notices: Notice[]
let settingsUpdates: ClassroomSettings[]
let regularLessons: AppSnapshotPayload['regularLessons']
let root: Root | null = null
let container: HTMLDivElement | null = null

/** App の代わり: 渡された設定・通常授業・盤面を state に持ち、App と同じく盤面へ渡し返す。 */
function Host() {
  const [settings, setSettings] = useState(payload.classroomSettings)
  const [lessons, setLessons] = useState(payload.regularLessons)
  const [board, setBoard] = useState<PersistedBoardState | null>(payload.boardState)
  const [handleBoardStateChange] = useState(() => (state: PersistedBoardState, meta?: { userInitiated: boolean }) => {
    deepFreeze(state.weeks)
    notices.push({ state, userInitiated: meta?.userInitiated })
    setBoard(state)
  })
  useEffect(() => { regularLessons = lessons }, [lessons])
  return (
    <ScheduleBoardScreen
      classroomSettings={settings}
      classroomName="デモ教室"
      classroomStorageKey={CLASSROOM_ID}
      teachers={payload.teachers}
      students={payload.students}
      regularLessons={lessons}
      specialSessions={payload.specialSessions}
      autoAssignRules={payload.autoAssignRules}
      pairConstraints={payload.pairConstraints}
      isEditingStateLoadedForActingClassroom
      initialBoardState={board}
      onBoardStateChange={handleBoardStateChange}
      onReplaceRegularLessons={setLessons}
      onUpdateSpecialSessions={() => {}}
      onUpdateClassroomSettings={(next) => { settingsUpdates.push(next); setSettings(next) }}
      onOpenBasicData={() => {}}
      onOpenSpecialData={() => {}}
      onOpenAutoAssignRules={() => {}}
      onOpenBackupRestore={() => {}}
      onLogout={() => {}}
    />
  )
}

// ---- 押す・読む ----

const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const get = (testId: string) => {
  const element = find(testId)
  if (!element) throw new Error(`画面に ${testId} がありません(ツールバーの文: ${find('toolbar-status')?.textContent ?? 'なし'})`)
  return element
}
const text = (testId: string) => get(testId).textContent ?? ''

/** 押して、その後の描画・タイマー(次の描画待ちなど)が落ち着くまで進める。 */
async function press(testId: string) {
  const element = get(testId)
  if (element instanceof HTMLButtonElement && element.disabled) throw new Error(`${testId} は押せない状態です`)
  await act(async () => {
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    element.click()
    await vi.advanceTimersByTimeAsync(100)
  })
}

async function pickDate(testId: string, value: string) {
  const input = get(testId) as HTMLInputElement
  await act(async () => {
    // React は value の setter を差し替えているので、元の setter で入れてから input を発火する(手入力と同じ経路)。
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** プルダウンで 1 つ選ぶ(一覧に出ていない値は選べない)。 */
async function choose(testId: string, value: string) {
  const select = get(testId) as HTMLSelectElement
  if (!Array.from(select.options).some((option) => option.value === value)) throw new Error(`${testId} に ${value} がありません(一覧: ${Array.from(select.options, (option) => option.value).join('・')})`)
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

/** 席の鍵 `日付_時限-机-席`(画面の testid と同じ並び)。 */
const seatTestId = (seat: string) => `student-cell-${seat}`

/** 表示中の週の、何か書かれている席 → 文字。 */
function readScreen(): Record<string, string> {
  return Object.fromEntries(Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="student-cell-"]'))
    .filter((element) => element.textContent)
    .map((element) => [element.dataset.testid!.slice('student-cell-'.length), element.textContent!]))
}

/** 盤面データの、生徒が居る席 → `生徒名 科目`(全部の週)。 */
function readLessons(state: PersistedBoardState): Record<string, string> {
  return Object.fromEntries(state.weeks.flat().flatMap((cell) => cell.desks.flatMap((desk, deskIndex) => (
    (desk.lesson?.studentSlots ?? []).flatMap((student, seatIndex) => (student ? [[`${cell.id}-${deskIndex}-${seatIndex}`, `${student.name} ${student.subject}`] as const] : []))
  ))))
}

/** 盤面データの、出欠・移動の記録がある席 → `生徒名 種類`(全部の週)。 */
function readRecords(state: PersistedBoardState): Record<string, string> {
  return Object.fromEntries(state.weeks.flat().flatMap((cell) => cell.desks.flatMap((desk, deskIndex) => (
    (desk.statusSlots ?? []).flatMap((entry, seatIndex) => (entry ? [[`${cell.id}-${deskIndex}-${seatIndex}`, `${entry.name} ${entry.status}`] as const] : []))
  ))))
}

function without(map: Record<string, string>, ...seats: string[]) {
  return Object.fromEntries(Object.entries(map).filter(([seat]) => !seats.includes(seat)))
}

const userNotices = () => notices.filter((notice) => notice.userInitiated === true)
const latestState = () => notices[notices.length - 1].state

/** action の間に「保存が要る」通知がちょうど 1 回飛んだことと、その後に別の中身で上書き通知されていないことを確かめ、その中身を返す。 */
async function expectOneSaveNotice(action: () => Promise<void>): Promise<PersistedBoardState> {
  const before = userNotices().length
  await action()
  const added = userNotices().slice(before)
  expect(added).toHaveLength(1)
  expect(readLessons(latestState())).toEqual(readLessons(added[0].state))
  expect(readRecords(latestState())).toEqual(readRecords(added[0].state))
  return added[0].state
}

/** ツールバー「未消化振替」を開いて一覧(生徒名+残数)を読み、閉じる。 */
async function readMakeupStock(): Promise<string[]> {
  await press('makeup-stock-chip')
  const rows = Array.from(get('makeup-stock-panel').querySelectorAll('[data-testid^="makeup-stock-entry-"]')).map((row) => row.textContent ?? '')
  await press('makeup-stock-close-button')
  return rows
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  window.localStorage.clear()
  exportReport.mockClear()
  boards.length = 0
  notices = []
  settingsUpdates = []
  payload = buildDemoClassroomPayload({ now: NOW, classroomId: CLASSROOM_ID, workspaceKey: 'main' }).payload
  regularLessons = payload.regularLessons
  deepFreeze(payload.boardState!.weeks)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<Host />)
    await vi.advanceTimersByTimeAsync(100)
  })
})

afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = null
  container = null
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// 生徒9 = 木曜 4 限・1 机目の左(隣は生徒14)。移動先は金曜 4 限・3 机目の右の空席(隣は生徒20)。
const STUDENT_SEAT = '2026-12-17_4-0-0'
const EMPTY_SEAT = '2026-12-18_4-2-1'

async function moveStudent() {
  await press(seatTestId(STUDENT_SEAT))
  await press('menu-move-button')
  expect(text('toolbar-status')).toContain('生徒9 を選択しました')
  await press(seatTestId(EMPTY_SEAT))
}

async function markAbsent() {
  await press(seatTestId(STUDENT_SEAT))
  await press('menu-absence-button')
}

describe('コマ表の画面を実際に押す', { timeout: 90_000 }, () => {
  it('開いただけでは「保存が要る」通知を出さず、画面はデモ教室の今週を出す', () => {
    expect(userNotices()).toEqual([])
    expect(text('week-label')).toContain('12/14 - 12/20')
    expect(text(seatTestId(STUDENT_SEAT))).toContain('生徒9')
    expect(readScreen()[EMPTY_SEAT]).toBeUndefined()
    expect(readLessons(payload.boardState!)[STUDENT_SEAT]).toBe('生徒9 数')
  })

  it('移動: メニューの「移動」→ 空席を押すと、その生徒だけが動く', async () => {
    const screenBefore = readScreen()
    const lessonsBefore = readLessons(payload.boardState!)

    const saved = await expectOneSaveNotice(moveStudent)

    // 通知: 生徒9 だけが元の席から移動先へ。ほかの席は全部の週で 1 つも変わらない。
    expect(readLessons(saved)).toEqual({ ...without(lessonsBefore, STUDENT_SEAT), [EMPTY_SEAT]: '生徒9 数' })
    expect(readRecords(saved)).toEqual({ [STUDENT_SEAT]: '生徒9 moved' })
    // 画面: 同じ 2 席だけが変わる。
    const screenAfter = readScreen()
    expect(screenAfter[EMPTY_SEAT]).toContain('生徒9')
    expect(without(screenAfter, STUDENT_SEAT, EMPTY_SEAT)).toEqual(without(screenBefore, STUDENT_SEAT))
    expect(find('student-action-menu')).toBeNull()
    // 移動は休みではないので未消化は増えない。
    expect(await readMakeupStock()).toEqual([])
  })

  it('休み: メニューの「休み」を押すと、席が休みの記録になり未消化振替に 1 件入る', async () => {
    const screenBefore = readScreen()
    const lessonsBefore = readLessons(payload.boardState!)
    expect(await readMakeupStock()).toEqual([])

    const saved = await expectOneSaveNotice(markAbsent)

    expect(readLessons(saved)).toEqual(without(lessonsBefore, STUDENT_SEAT))
    expect(readRecords(saved)).toEqual({ [STUDENT_SEAT]: '生徒9 absent' })
    const screenAfter = readScreen()
    expect(screenAfter[STUDENT_SEAT]).toContain('休')
    expect(without(screenAfter, STUDENT_SEAT)).toEqual(without(screenBefore, STUDENT_SEAT))
    expect(await readMakeupStock()).toEqual(['生徒9 (中1)+1'])
  })

  it('元に戻す: 押すたびに 1 操作ずつ戻り、戻した中身も「保存が要る」通知になる', async () => {
    const screenBefore = readScreen()
    const lessonsBefore = readLessons(payload.boardState!)
    expect((get('undo-button') as HTMLButtonElement).disabled).toBe(true)

    // 1 操作目 = 生徒9 を移動、2 操作目 = 生徒4(木曜 3 限)を休み。
    const afterMove = await expectOneSaveNotice(moveStudent)
    const screenAfterMove = readScreen()
    await expectOneSaveNotice(async () => {
      await press(seatTestId('2026-12-17_3-0-0'))
      await press('menu-absence-button')
    })
    expect(await readMakeupStock()).toEqual(['生徒4 (小5)+1'])

    // 1 回目: 休みだけが戻り(未消化も消える)、移動は残る。
    const undoneOnce = await expectOneSaveNotice(() => press('undo-button'))
    expect(readLessons(undoneOnce)).toEqual(readLessons(afterMove))
    expect(readRecords(undoneOnce)).toEqual(readRecords(afterMove))
    expect(readScreen()).toEqual(screenAfterMove)
    expect(await readMakeupStock()).toEqual([])

    // 2 回目: 移動も戻って、開いたときの盤面と同じになる。
    const undoneTwice = await expectOneSaveNotice(() => press('undo-button'))
    expect(readLessons(undoneTwice)).toEqual(lessonsBefore)
    expect(readRecords(undoneTwice)).toEqual({})
    expect(undoneTwice.suppressedRegularLessonOccurrences).toEqual(payload.boardState!.suppressedRegularLessonOccurrences)
    expect(readScreen()).toEqual(screenBefore)
    expect((get('undo-button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('テンプレ保存: テンプレで生徒を動かして保存を実行すると、反映日以降の盤面だけが変わる', async () => {
    const screenBefore = readScreen()
    const lessonsBefore = readLessons(payload.boardState!)
    const rowsOf = (studentId: string) => regularLessons.filter((row) => row.student1Id === studentId || row.student2Id === studentId).map((row) => `${row.dayOfWeek}曜 ${row.slotNumber}限`)
    const student4 = payload.students.find((student) => student.name === '生徒4')!.id
    expect(rowsOf(student4)).toEqual(['4曜 3限'])

    // 生徒4 を木曜 3 限から水曜 4 限・1 机目の右(隣は生徒13)へ。反映日は来週の月曜。
    await press('board-regular-template-button')
    await pickDate('template-effective-start-date', '2026-12-21')
    await press(seatTestId('template_4_3-0-0'))
    await press('menu-move-button')
    await press(seatTestId('template_3_4-0-1'))
    expect(text(seatTestId('template_3_4-0-1'))).toContain('生徒4')

    // 「保存」だけではまだ何も変えない。確認の画面で「保存を実行」を押して初めて変わる。
    await press('template-save-overwrite-button')
    expect(text('template-save-confirm-message')).toContain('12/21')
    expect(text('template-save-changed-desks')).toContain('生徒4')
    expect(userNotices()).toEqual([])
    expect(settingsUpdates).toEqual([])

    const saved = await expectOneSaveNotice(() => press('template-save-confirm-execute-button'))

    // 通知: 来週の生徒4 だけが水曜 4 限へ。今週と先週は不変。
    expect(readLessons(saved)).toEqual({ ...without(lessonsBefore, '2026-12-24_3-0-0'), '2026-12-23_4-0-1': '生徒4 算' })
    expect(readRecords(saved)).toEqual({})
    // テンプレの本体(教室の設定)と通常授業の行も App へ渡る。
    expect(settingsUpdates).toHaveLength(1)
    expect(settingsUpdates[0].regularLessonTemplate?.effectiveStartDate).toBe('2026-12-21')
    expect(rowsOf(student4)).toEqual(['3曜 4限'])
    expect(exportReport).toHaveBeenCalledTimes(1)

    // 画面: 盤面に戻り、今週はそのまま。来週へ送ると生徒4 が水曜 4 限に居る。
    expect(find('template-save-confirm-modal')).toBeNull()
    expect(find('template-save-overwrite-button')).toBeNull()
    expect(readScreen()).toEqual(screenBefore)
    await press('next-week-button')
    expect(text(seatTestId('2026-12-23_4-0-1'))).toContain('生徒4')
    expect(readScreen()['2026-12-24_3-0-0']).toBeUndefined()
  })
})

// ---- 触らない週の共有(凍らせた盤面の上で操作列を流す) ----

/** 直前の操作で参照が変わった週の番号。 */
function touchedWeeks() {
  const { previous, next } = boards[boards.length - 1]
  expect(next).toHaveLength(previous.length)
  return next.flatMap((week, index) => (week === previous[index] ? [] : [index]))
}

async function writeMemo(seat: string, memo: string) {
  await press(seatTestId(seat))
  await press('menu-open-memo-button')
  const input = get('menu-memo-textarea') as HTMLTextAreaElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, memo)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await press('menu-memo-save-button')
}

/** 盤面の中身(生徒・記録・講師・メモ)。 */
const facts = (weeks: PersistedBoardState['weeks']) => ({ lessons: readLessons({ weeks } as PersistedBoardState), records: readRecords({ weeks } as PersistedBoardState), teachers: weeks.flat().map((cell) => cell.desks.map((desk) => desk.teacher)), memos: weeks.flat().map((cell) => cell.desks.map((desk) => desk.memoSlots?.join('|') ?? '')) })

describe('触らない週は複製せず共有し、共有した週を誰も書き換えない', { timeout: 120_000 }, () => {
  it('履歴は週を複製しない: 元に戻す・やり直しは、操作の前(戻す前)の週そのものへ戻す(保存通知の写しも作り直さない)', async () => {
    const memo = await expectOneSaveNotice(() => writeMemo(EMPTY_SEAT, '見学'))
    expect(touchedWeeks()).toEqual([1])
    const before = boards[boards.length - 1].previous

    // 確定のたびに名簿・テンプレの再反映が全部の週を作り直すので、戻す直前の盤面とは比べない。戻した先が操作の前の週そのものかを見る。
    const settled = latestState()
    const undone = await expectOneSaveNotice(() => press('undo-button'))
    boards[boards.length - 1].next.forEach((week, index) => expect(week).toBe(before[index]))
    expect(undone.weeks[0]).toBe(memo.weeks[0])
    expect(undone.weeks[2]).toBe(memo.weeks[2])
    expect(readScreen()[EMPTY_SEAT]).toBeUndefined()

    const redone = await expectOneSaveNotice(() => press('redo-button'))
    expect(redone.weeks.map((week, index) => week === settled.weeks[index])).toEqual([true, true, true])
    expect(readScreen()[EMPTY_SEAT]).toContain('見学')
  })

  it('移動 → 入れ替え → 休み → 解除 → 削除 → 元に戻す → やり直し → 別の週の操作 → 全部戻す → 全部やり直す', async () => {
    vi.stubGlobal('confirm', () => true)
    window.confirm = () => true
    const snapshot = (state: PersistedBoardState) => structuredClone(state.weeks)
    const states = [snapshot(payload.boardState!)]
    const operate = async (weekIndex: number, action: () => Promise<void>) => {
      const saved = await expectOneSaveNotice(action)
      expect(touchedWeeks()).toEqual([weekIndex])
      states.push(snapshot(saved))
      return saved
    }

    // 今週(1 番目の週)
    await operate(1, moveStudent)
    const swapped = await operate(1, async () => {
      await press(seatTestId('2026-12-17_4-0-1'))
      await press('menu-move-button')
      await press(seatTestId('2026-12-18_4-2-0'))
    })
    expect(readLessons(swapped)['2026-12-18_4-2-0']).toContain('生徒14')
    expect(readLessons(swapped)['2026-12-17_4-0-1']).toContain('生徒20')
    const student4 = seatTestId('2026-12-17_3-0-0')
    await operate(1, async () => { await press(student4); await press('menu-absence-button') })
    await operate(1, async () => { await press(student4); await press('menu-clear-absence-button') })
    const deleted = await operate(1, async () => { await press(student4); await press('menu-delete-button') })
    expect(readLessons(deleted)['2026-12-17_3-0-0']).toBeUndefined()

    const undone = await expectOneSaveNotice(() => press('undo-button'))
    expect(readLessons(undone)['2026-12-17_3-0-0']).toContain('生徒4')
    expect(readLessons(await expectOneSaveNotice(() => press('redo-button')))).toEqual(readLessons(deleted))

    // 来週(2 番目の週)
    await press('next-week-button')
    const next4 = seatTestId('2026-12-24_3-0-0')
    await operate(2, async () => { await press(next4); await press('menu-attendance-button') })
    await operate(2, async () => { await press('teacher-cell-2026-12-24_4-0'); await press('teacher-delete-button') })
    await operate(2, () => writeMemo('2026-12-25_4-2-1', '見学'))
    await operate(2, async () => { await press('day-header-2026-12-25'); await press('day-header-menu-clear-students') })
    await operate(2, async () => { await press('board-sort-menu-button'); await press('board-sort-pack-button') })

    // 履歴は 10 操作ぶん。1 つずつ戻すと各時点とまったく同じ盤面になり、やり直すと最後の盤面へ戻る。
    // (盤面は操作のたびに名簿・テンプレの再反映を通るので、生徒・記録・講師・メモで比べる)
    expect(states).toHaveLength(11)
    for (let index = states.length - 2; index >= 0; index -= 1) {
      expect(facts((await expectOneSaveNotice(() => press('undo-button'))).weeks)).toEqual(facts(states[index]))
    }
    expect((get('undo-button') as HTMLButtonElement).disabled).toBe(true)
    for (let index = 1; index < states.length; index += 1) {
      expect(facts((await expectOneSaveNotice(() => press('redo-button'))).weeks)).toEqual(facts(states[index]))
    }
  })
})

describe('凍らせた盤面の上で押す: 追加・編集・未消化へ戻す・別の週への移動・講師の設定・日付ごとの操作', { timeout: 120_000 }, () => {
  const cellAt = (state: PersistedBoardState, cellId: string) => state.weeks.flat().find((cell) => cell.id === cellId)!
  const studentAt = (state: PersistedBoardState, cellId: string, deskIndex: number, seat: number) => cellAt(state, cellId).desks[deskIndex].lesson?.studentSlots[seat]
  const studentId = (name: string) => payload.students.find((student) => student.name === name)!.id
  const onDate = (map: Record<string, string>, dateKey: string) => Object.fromEntries(Object.entries(map).filter(([seat]) => seat.startsWith(dateKey)))
  const exceptDate = (map: Record<string, string>, ...dateKeys: string[]) => Object.fromEntries(Object.entries(map).filter(([seat]) => !dateKeys.some((dateKey) => seat.startsWith(dateKey))))

  /** 押した結果、参照が変わった週が期待どおりかまで見る。 */
  async function operate(weekIndexes: number[], action: () => Promise<void>) {
    const saved = await expectOneSaveNotice(action)
    expect(touchedWeeks()).toEqual(weekIndexes)
    return saved
  }

  /** 元に戻すを 1 回押すと、渡した盤面の中身へ戻る。 */
  async function expectUndoTo(weeks: PersistedBoardState['weeks']) {
    expect(facts((await expectOneSaveNotice(() => press('undo-button'))).weeks)).toEqual(facts(weeks))
  }

  async function addStudent(seat: string, name: string, subject: string) {
    await press(seatTestId(seat))
    await press('menu-open-add-existing-student-button')
    await choose('menu-add-student-select', studentId(name))
    await choose('menu-add-subject-select', subject)
    await press('menu-add-existing-student-confirm-button')
  }

  it('生徒の追加: 空席 → 生徒追加 → 生徒と科目を選んで追加すると、その席にだけ入る(未消化は増えない)', async () => {
    const lessonsBefore = readLessons(payload.boardState!)
    const saved = await operate([1], () => addStudent(EMPTY_SEAT, '生徒5', '算'))
    expect(readLessons(saved)).toEqual({ ...lessonsBefore, [EMPTY_SEAT]: '生徒5 算' })
    expect(readRecords(saved)).toEqual({})
    expect(studentAt(saved, '2026-12-18_4', 2, 1)).toMatchObject({ managedStudentId: studentId('生徒5'), lessonType: 'regular', manualAdded: true })
    expect(text(seatTestId(EMPTY_SEAT))).toContain('生徒5')
    expect(await readMakeupStock()).toEqual([])
    await expectUndoTo(payload.boardState!.weeks)
    expect(readScreen()[EMPTY_SEAT]).toBeUndefined()
  })

  it('編集: 科目・講師区分・授業時間を変えて決定すると、その生徒だけが変わる(ほかの週の同じ生徒は変わらない)', async () => {
    const lessonsBefore = readLessons(payload.boardState!)
    const saved = await operate([1], async () => {
      await press(seatTestId(STUDENT_SEAT))
      await press('menu-edit-button')
      await choose('menu-subject-select', '英')
      await press('menu-teacher-type-substitute')
      await press('menu-lesson-minutes-60')
      await press('menu-edit-confirm-button')
    })
    expect(readLessons(saved)).toEqual({ ...lessonsBefore, [STUDENT_SEAT]: '生徒9 英' })
    expect(studentAt(saved, '2026-12-17_4', 0, 0)).toMatchObject({ teacherType: 'substitute', noteSuffix: '60', lessonType: 'regular' })
    expect(text(seatTestId(STUDENT_SEAT))).toContain('英')
    await expectUndoTo(payload.boardState!.weeks)
  })

  it('未消化へ戻す: 席が空き、未消化振替に 1 件入る。元に戻すと両方戻る', async () => {
    const saved = await operate([1], async () => {
      await press(seatTestId(STUDENT_SEAT))
      await press('menu-stock-button')
    })
    expect(readLessons(saved)).toEqual(without(readLessons(payload.boardState!), STUDENT_SEAT))
    expect(readRecords(saved)).toEqual({})
    expect(readScreen()[STUDENT_SEAT]).toBeUndefined()
    expect(await readMakeupStock()).toEqual(['生徒9 (中1)+1'])
    await expectUndoTo(payload.boardState!.weeks)
    expect(await readMakeupStock()).toEqual([])
  })

  it('別の週への移動: 移動を選んで来週へ送り空席を押すと、今週と来週の 2 週だけが変わる', async () => {
    const target = '2026-12-25_4-2-1'
    const saved = await operate([1, 2], async () => {
      await press(seatTestId(STUDENT_SEAT))
      await press('menu-move-button')
      await press('next-week-button')
      await press(seatTestId(target))
    })
    expect(readLessons(saved)).toEqual({ ...without(readLessons(payload.boardState!), STUDENT_SEAT), [target]: '生徒9 数' })
    expect(readRecords(saved)).toEqual({ [STUDENT_SEAT]: '生徒9 moved' })
    expect(text('week-label')).toContain('12/21 - 12/27')
    expect(text(seatTestId(target))).toContain('生徒9')
    expect(await readMakeupStock()).toEqual([])
    await expectUndoTo(payload.boardState!.weeks)
  })

  it('講師の設定: 講師を選んで保存・休み・休みの解除が、その机の講師だけを変える', async () => {
    const cellId = '2026-12-17_4'
    const teacherCell = `teacher-cell-${cellId}-0`
    const teachersOf = (state: PersistedBoardState) => Object.fromEntries(state.weeks.flat().flatMap((cell) => cell.desks.map((desk, index) => [`${cell.id}-${index}`, desk.teacher])))
    const teachersBefore = teachersOf(payload.boardState!)
    const inCell = new Set(cellAt(payload.boardState!, cellId).desks.map((desk) => desk.teacher))
    const teacher = payload.teachers.find((entry) => !inCell.has(entry.name))!

    const changed = await operate([1], async () => {
      await press(teacherCell)
      await choose('teacher-select-input', teacher.name)
      await press('teacher-select-confirm-button')
    })
    expect(teachersOf(changed)).toEqual({ ...teachersBefore, [`${cellId}-0`]: teacher.name })
    expect(cellAt(changed, cellId).desks[0]).toMatchObject({ manualTeacher: true, teacherAssignmentTeacherId: teacher.id })
    expect(readLessons(changed)).toEqual(readLessons(payload.boardState!))
    expect(text(teacherCell)).toContain(teacher.name)

    await expectUndoTo(payload.boardState!.weeks)

    // 休み: 講師欄が空になり、生徒は残る。もう一度押すと記録が消え、再反映でテンプレの講師が戻る。
    const teacherBefore = teachersBefore[`${cellId}-0`]
    const toggleRest = async () => { await press(teacherCell); await press('teacher-rest-button') }
    const rested = await operate([1], toggleRest)
    expect(teachersOf(rested)).toEqual({ ...teachersBefore, [`${cellId}-0`]: '' })
    expect(cellAt(rested, cellId).desks[0].teacherRest?.teacher).toBe(teacherBefore)
    expect(readLessons(rested)).toEqual(readLessons(payload.boardState!))
    expect(text(`teacher-rest-${cellId}-0`)).toContain(teacherBefore)
    const released = await operate([1], toggleRest)
    expect(cellAt(released, cellId).desks[0].teacherRest).toBeUndefined()
    expect(find(`teacher-rest-${cellId}-0`)).toBeNull()
    expect(teachersOf(latestState())).toEqual(teachersBefore)
    expect(text(teacherCell)).toContain(teacherBefore)

    await expectUndoTo(rested.weeks)
    await expectUndoTo(payload.boardState!.weeks)
  })

  // 日付ごとの操作は全部の週を作り直すので、週の参照ではなく中身(その日だけが変わること)で見る。
  it('休日設定と解除: その日の授業だけが未消化へ移り、解除すると元の席と在庫へ戻る', async () => {
    const confirm = vi.fn((_message?: string) => true)
    vi.stubGlobal('confirm', confirm)
    const day = '2026-12-17'
    const lessonsBefore = readLessons(payload.boardState!)
    const dayLessons = onDate(lessonsBefore, day)
    expect(Object.keys(dayLessons).length).toBeGreaterThan(5)

    const closed = await expectOneSaveNotice(async () => { await press(`day-header-${day}`); await press('day-header-menu-holiday') })
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(`${day} を休日にします`))
    expect(settingsUpdates[settingsUpdates.length - 1].holidayDates).toEqual([day])
    expect(readLessons(closed)).toEqual(exceptDate(lessonsBefore, day))
    expect(readRecords(closed)).toEqual(Object.fromEntries(Object.entries(dayLessons).map(([seat, lesson]) => [seat, `${lesson.split(' ')[0]} holiday`])))
    expect(await readMakeupStock()).toHaveLength(Object.keys(dayLessons).length)
    // 一覧はテンプレからも数えるので、台帳(保存される側)も見る。
    const ledger = (state: PersistedBoardState) => Object.values(state.manualMakeupAdjustments ?? {}).flat()
    expect(ledger(closed)).toHaveLength(Object.keys(dayLessons).length)

    // 休日の見出しはメニューを出さず、そのまま解除になる。
    const opened = await expectOneSaveNotice(() => press(`day-header-${day}`))
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('休日設定を解除します'))
    expect(settingsUpdates[settingsUpdates.length - 1].holidayDates).toEqual([])
    expect(readLessons(opened)).toEqual(lessonsBefore)
    expect(readRecords(opened)).toEqual({})
    expect(ledger(opened)).toEqual([])
    expect(await readMakeupStock()).toEqual([])

    await expectUndoTo(closed.weeks)
    await expectUndoTo(payload.boardState!.weeks)
  })

  it('丸ごと振替と解除: 振替元の日が空き、手で足した生徒ごと来週の同じ曜日へ移る。解除すると戻る', async () => {
    const confirm = vi.fn((_message?: string) => true)
    vi.stubGlobal('confirm', confirm)
    const [source, target] = ['2026-12-17', '2026-12-24']
    const lessonsBefore = readLessons(payload.boardState!)
    const emptySeat = '2026-12-17_5-6-1'
    const added = await operate([1], () => addStudent(emptySeat, '生徒5', '算'))

    const transferred = await expectOneSaveNotice(async () => {
      await press(`day-header-${source}`)
      await press('day-header-menu-transfer')
      expect(text('whole-day-transfer-banner')).toContain(source)
      await press('next-week-button')
      await press(`day-header-${target}`)
    })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(find('whole-day-transfer-banner')).toBeNull()
    expect(onDate(readLessons(transferred), source)).toEqual({})
    expect(readLessons(transferred)).toEqual({ ...exceptDate(lessonsBefore, source), [emptySeat.replace(source, target)]: '生徒5 算' })
    expect(await readMakeupStock()).toEqual([])

    const released = await expectOneSaveNotice(async () => {
      await press(`day-header-${target}`)
      await press('day-header-menu-transfer-release')
    })
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(facts(released.weeks)).toEqual(facts(added.weeks))

    await expectUndoTo(transferred.weeks)
    await expectUndoTo(added.weeks)
  })
})
