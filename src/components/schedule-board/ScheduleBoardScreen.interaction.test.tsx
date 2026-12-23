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

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// 2026-12-16(水)の日本時間 正午。UTC でも同じ日付なので、実行環境のタイムゾーンが UTC(CI)でも日本でも結果は同じ。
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
  notices = []
  settingsUpdates = []
  payload = buildDemoClassroomPayload({ now: NOW, classroomId: CLASSROOM_ID, workspaceKey: 'main' }).payload
  regularLessons = payload.regularLessons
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

describe('コマ表の画面を実際に押す', { timeout: 20_000 }, () => {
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
