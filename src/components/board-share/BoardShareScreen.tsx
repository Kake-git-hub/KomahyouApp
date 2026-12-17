import { useEffect, useMemo, useState } from 'react'
import { isExternalBoardShareStudent, loadBoardShare, subscribeBoardShare, type BoardShareCell, type BoardSharePayload, type BoardShareStatusEntry, type BoardShareStudentEntry } from '../../integrations/firebase/boardShare'
import { getWeekStart, lessonTypeLabels, teacherTypeLabels } from '../schedule-board/mockData'
import { groupClassBandTimeLabels, groupClassBands, groupClassEntryKey, type GroupClassEntry } from '../schedule-board/groupClass'
import { buildLinkedLessonDestinationMap, formatShortDateLabel, resolveMovedSourceDestinationLabel } from '../schedule-board/lessonLinks'
import { getBoardSlotTimeLabel } from '../schedule-board/slotTimes'
import type { LessonType, StudentStatusKind, TeacherType } from '../schedule-board/types'
import { normalizeRegularLessonNote } from '../basic-data/regularLessonModel'
import { isFeatureEnabledForClassroom } from '../../utils/featureRollout'
import { formatDeskTeacherLabel } from '../../utils/deskTeacherLabel'
import { InstallGuideBanner } from '../common/InstallGuideBanner'
import { useInstallGuide } from '../common/useInstallGuide'
import { BoardShareMySchedulePanel } from './BoardShareMySchedulePanel'
import {
  buildBoardShareMySchedule,
  filterBoardShareMyScheduleByMonth,
  formatBoardShareMonthLabel,
  getBoardShareMyScheduleStorageKey,
  listBoardShareMyScheduleMonths,
  listBoardShareTeacherNames,
  parseBoardShareMyScheduleState,
  resolveBoardShareMyScheduleMonth,
  resolveBoardShareStoredTeacherName,
  type BoardShareMyScheduleState,
  type BoardShareMyScheduleView,
} from './boardShareMySchedule'

type BoardShareScreenProps = {
  token: string
}

type BoardShareSelection = {
  dateKey: string
  slotNumber: number
}

function getSelectionStorageKey(token: string) {
  return `boardShareSelection:${token}`
}

function readStoredSelection(token: string): BoardShareSelection | null {
  try {
    const rawValue = window.localStorage.getItem(getSelectionStorageKey(token))
    if (!rawValue) return null
    const parsed = JSON.parse(rawValue) as Partial<BoardShareSelection>
    if (typeof parsed.dateKey !== 'string' || typeof parsed.slotNumber !== 'number') return null
    return { dateKey: parsed.dateKey, slotNumber: parsed.slotNumber }
  } catch {
    return null
  }
}

function writeStoredSelection(token: string, selection: BoardShareSelection) {
  try {
    window.localStorage.setItem(getSelectionStorageKey(token), JSON.stringify(selection))
  } catch {
    // localStorage が使えない環境では表示状態の保存だけ諦める。
  }
}

// 「自分の予定」で選んだ講師名と、最後に開いていた側(spec-schedule-pdf §P)。コマ表の日付・コマの記録とは別のキー。
function readStoredMySchedule(token: string): BoardShareMyScheduleState {
  try {
    return parseBoardShareMyScheduleState(window.localStorage.getItem(getBoardShareMyScheduleStorageKey(token)))
  } catch {
    return parseBoardShareMyScheduleState(null)
  }
}

function writeStoredMySchedule(token: string, state: BoardShareMyScheduleState) {
  try {
    window.localStorage.setItem(getBoardShareMyScheduleStorageKey(token), JSON.stringify(state))
  } catch {
    // localStorage が使えない端末では覚えないだけ。
  }
}

// 盤面(BoardGrid の getStudentStatusLabel)と同じ規則。移動元マーカー(moved)は機能フラグ
// transferSourceRestDisplay が ON の教室で「休」と出す(オーナー確定 2026-09-16・表示だけの置き換え)。
// ★配布用盤面は公開ページなので教室設定を読めない。判定は共有ドキュメントの classroomId で行う
//   (盤面側と同じ登録台帳・同じ関数)。両側がズレると同じ記録が盤面では「休」・共有では「移」になる。
// ★holiday(休日設定で消えたコマの表示専用記録)はフラグに依らず常に「休」。
export function getStudentStatusLabel(status: StudentStatusKind, transferSourceRestDisplayEnabled = false) {
  if (status === 'attended') return '出'
  if (status === 'absent-no-makeup') return '振無休'
  if (status === 'holiday') return '休'
  if (status === 'moved') return transferSourceRestDisplayEnabled ? '休' : '移'
  return '休'
}

// 外部生(生徒基本データの「外部生」チェック)は、通/振/講/増/体 をまとめて 外 で表示する。
// 盤面(BoardGrid の getLessonPrefix)と同じ規則。⚠️ lessonType の実データは書き換えない。
function getLessonShortLabel(lessonType: LessonType, isExternalStudent = false) {
  if (isExternalStudent) return '外'
  if (lessonType === 'extra') return '増'
  if (lessonType === 'regular') return '通'
  if (lessonType === 'makeup') return '振'
  if (lessonType === 'special') return '講'
  return '体'
}

// 授業区分の全角ラベル(セル下段のチップ)も外部生では 外部生 に置き換える。
export function getLessonTypeLabel(lessonType: LessonType, isExternalStudent = false) {
  if (isExternalStudent) return '外部生'
  return lessonTypeLabels[lessonType]
}

function getTeacherTypeLabel(teacherType: TeacherType) {
  if (teacherType === 'normal') return ''
  return teacherTypeLabels[teacherType]
}

export function formatStudentLabel(
  student: BoardShareStudentEntry | BoardShareStatusEntry | null | undefined,
  isExternalStudent = false,
) {
  if (!student) return ''
  const noteSuffix = normalizeRegularLessonNote(student.noteSuffix)
  const lessonLabel = getLessonShortLabel(student.lessonType, isExternalStudent)
  const teacherTypeLabel = getTeacherTypeLabel(student.teacherType)
  return [
    `${lessonLabel}) ${student.name}`,
    student.grade,
    `${student.subject}${noteSuffix}`,
    teacherTypeLabel,
  ].filter(Boolean).join(' / ')
}

// 生徒の欄に出す 2 段の文字(docs/spec-schedule-pdf.md §N・2026-11-15 オーナー確定・見た目だけ)。
// 上段 = 名前＋記録の印(記録だけの席は「(休」など)、下段 = 授業の印・学年・科目＋授業時間・講師の種別(通常講師は空)。
// ★引数は resolveBoardShareSeatView の戻り値(visibleStudent / visibleStatus)をそのまま渡す。生徒がいる席では
//   visibleStatus が null なので記録の印は付かない(INV-04)。印・授業時間・講師の種別・記録の印は formatStudentLabel と
//   同じ既存の関数で決める(規則を書き直さない)。右端にあった「通常／振替…」は marker と同じ内容なので markerLabel を title にだけ使う。
// ★記録の印(statusLabel)は名前(name)と分けて持つ。名前に続けると長い名前の「…」に印が巻き込まれて消える(名前より印が大事)。
//   画面は名前の直後に縮まない別の span で出し、見た目の連なり「名前(休」は変えない。
export type BoardShareSeatLines = {
  name: string
  statusLabel: string
  marker: string
  markerLabel: string
  grade: string
  subject: string
  teacherTypeLabel: string
}

export function resolveBoardShareSeatLines(
  visibleStudent: BoardShareStudentEntry | BoardShareStatusEntry | null | undefined,
  visibleStatus: Pick<BoardShareStatusEntry, 'status'> | null | undefined,
  options: { isExternalStudent?: boolean; transferSourceRestDisplayEnabled?: boolean } = {},
): BoardShareSeatLines | null {
  if (!visibleStudent) return null
  const isExternalStudent = Boolean(options.isExternalStudent)
  const statusSuffix = visibleStatus ? `(${getStudentStatusLabel(visibleStatus.status, Boolean(options.transferSourceRestDisplayEnabled))}` : ''
  return {
    name: visibleStudent.name,
    statusLabel: statusSuffix,
    marker: getLessonShortLabel(visibleStudent.lessonType, isExternalStudent),
    markerLabel: getLessonTypeLabel(visibleStudent.lessonType, isExternalStudent),
    grade: visibleStudent.grade,
    subject: `${visibleStudent.subject}${normalizeRegularLessonNote(visibleStudent.noteSuffix)}`,
    teacherTypeLabel: getTeacherTypeLabel(visibleStudent.teacherType),
  }
}

// 配布用盤面の「日付」ラベル。moved(移動元)は盤面(lessonLinks.ts resolveVisibleSlotDateLabel)と同じ規則
// resolveMovedSourceDestinationLabel(リンク先 → 自分の移動先。移動先を持たない古い記録は空)で解決する。
// 2026-09-22: 振替をさらに別日へ動かしたとき(A→B→C)、A の記録が持つ B ではなく今置かれている C を出す(盤面と同じ修正)。
export function getVisibleDateLabel(student: Pick<BoardShareStudentEntry, 'lessonType' | 'makeupSourceDate'> | BoardShareStatusEntry | null | undefined, status: Pick<BoardShareStatusEntry, 'status' | 'moveDestinationDateKey'> | null, cell: Pick<BoardShareCell, 'dateKey'>, linkedDestinationDateKey?: string) {
  if (!student) return ''
  if (status?.status === 'moved') return resolveMovedSourceDestinationLabel(status.moveDestinationDateKey, linkedDestinationDateKey)
  if (status) return formatShortDateLabel(linkedDestinationDateKey)
  if (student.lessonType === 'makeup' && student.makeupSourceDate && student.makeupSourceDate !== cell.dateKey) {
    return formatShortDateLabel(student.makeupSourceDate)
  }
  return ''
}

// 席 1 つ分の「表示に使う生徒」と「表示に使う出欠記録」を決める唯一の規則(盤面 BoardGrid renderStudentCell と同じ)。
// 盤面は studentSlots に生徒がいれば、同じ index に残った出欠記録を名前・「(休」ラベル・日付のどれにも使わない
// (記録は hover の補足に出るだけ)。配布用盤面は従来 `student ?? status` で名前だけ生徒を優先し、ラベル・日付・
// 見た目(board-share-status)は記録があれば無条件に付けていたため、**別の生徒の休み記録が残る席に新しい生徒(体験など)を
// 置くと、その生徒に「(休」が付いて休み扱いに見えた**(緑が丘 室長報告 2026-09-28: 9/28 4限 体)小5算 が休み表示)。
// ★配置(lesson.studentSlots)と記録(statusSlots)は別の生徒でも同じ index に同居しうる(休み記録は席を空けるだけで
//   記録は残る)。index が同じというだけで「同じ生徒の記録」とは限らないので、生徒がいる席では記録を使わない。INV-04。
export function resolveBoardShareSeatView<
  TStudent extends object,
  TStatus extends object,
>(student: TStudent | null | undefined, status: TStatus | null | undefined): { visibleStudent: TStudent | TStatus | null; visibleStatus: TStatus | null } {
  if (student) return { visibleStudent: student, visibleStatus: null }
  return { visibleStudent: status ?? null, visibleStatus: status ?? null }
}

// 共有画面で使う「記録が指す授業の今の置き場所」。公開時に盤面の全週から解決した値(linkedDestinationDateKey)を優先し、
// 無いとき(旧ドキュメント・公開時にもリンクが無い)だけ共有セルから解決する。
// ★共有セルは先月の同じ日の週以降だけ(Issue #91 より前は今週以降)なので、共有セルだけで解決すると前の週へ動かした振替を見失い、古い移動先日付が出る
//   (緑が丘 室長指摘 2026-09-26)。優先順を逆にしないこと。
export function resolveBoardShareLinkedDestinationDateKey(
  status: Pick<BoardShareStatusEntry, 'id' | 'linkedDestinationDateKey'> | null | undefined,
  linkedDestinationByStatusId: ReadonlyMap<string, { dateKey: string }>,
) {
  if (!status) return undefined
  return status.linkedDestinationDateKey || linkedDestinationByStatusId.get(status.id)?.dateKey
}

// フッターに出すコマの表示ラベル。講師は「何限か」より「何時からか」を見るため時間帯を出す。
// 公開済みの旧ドキュメントには timeLabel が無いので、slotNumber から盤面と同じ定義で補完する。
// どちらも取れない場合だけ従来の「N限」に倒す(後方互換・表示が空にならないことを保証)。
export function resolveBoardShareTimeLabel(
  cell: Pick<BoardShareCell, 'timeLabel' | 'slotLabel'> | null | undefined,
  slotNumber: number,
) {
  const cellTimeLabel = cell?.timeLabel?.trim()
  if (cellTimeLabel) return cellTimeLabel
  const slotTimeLabel = getBoardSlotTimeLabel(slotNumber)
  if (slotTimeLabel) return slotTimeLabel
  return cell?.slotLabel || `${slotNumber}限`
}

// 日付の右に添える「何限か」。時間帯だけだと何コマ目か分かりにくいので併記する(2026-08-08)。
// 公開データの slotLabel を優先し、空/未設定なら slotNumber から組み立てる(表示が空にならない)。
export function resolveBoardShareSlotLabel(
  cell: Pick<BoardShareCell, 'slotLabel'> | null | undefined,
  slotNumber: number,
) {
  const cellSlotLabel = cell?.slotLabel?.trim()
  if (cellSlotLabel) return cellSlotLabel
  return `${slotNumber}限`
}

function sortCells(cells: BoardShareCell[]) {
  return [...cells].sort((left, right) => {
    const dateCompare = left.dateKey.localeCompare(right.dateKey)
    if (dateCompare !== 0) return dateCompare
    return left.slotNumber - right.slotNumber
  })
}

function pickInitialDate(cells: readonly Pick<BoardShareCell, 'dateKey'>[], today: Date = new Date()) {
  const todayKey = today.toLocaleDateString('sv-SE')
  const dateKeys = Array.from(new Set(cells.map((cell) => cell.dateKey))).sort()
  return dateKeys.find((dateKey) => dateKey >= todayKey) ?? dateKeys[0] ?? ''
}

// 共有画面を開いたときの最初の日付(spec-schedule-pdf §N-1・Issue #91)。
// 前に見ていた日(端末に保存)が今週以降ならその日、今週より前(先週以前)なら今日(pickInitialDate)。保存なし・共有セルに無い日も今日。
// ★先月の週まで配るようになったので、過去へ戻って閉じた講師が次に開くと過去の日から始まらないようにする(オーナーへ「開いたら今日」)。
//   今週の中の日(きのう等)と未来の日の復元は変更前と同じ。週の始まりは盤面と同じ月曜(getWeekStart)。
export function resolveBoardShareInitialDateKey({ storedDateKey, cells, today = new Date() }: {
  storedDateKey: string | null | undefined
  cells: readonly Pick<BoardShareCell, 'dateKey'>[]
  today?: Date
}): string {
  const currentWeekStartKey = getWeekStart(today).toLocaleDateString('sv-SE')
  if (storedDateKey && storedDateKey >= currentWeekStartKey && cells.some((cell) => cell.dateKey === storedDateKey)) return storedDateKey
  return pickInitialDate(cells, today)
}

export function BoardShareScreen({ token }: BoardShareScreenProps) {
  const initialSelection = useMemo(() => readStoredSelection(token), [token])
  const [payload, setPayload] = useState<BoardSharePayload | null>(null)
  const [message, setMessage] = useState('コマ表を読み込んでいます。')
  // 最初の日付は読み込み後に resolveBoardShareInitialDateKey で決める(保存済みの過去の日をそのまま使わない・§N-1)。
  const [selectedDateKey, setSelectedDateKey] = useState('')
  const [selectedSlotNumber, setSelectedSlotNumber] = useState(initialSelection?.slotNumber ?? 1)
  // iOS Safari は 100dvh → flex → grid(repeat,minmax(0,1fr)) のネストで初回レイアウトを誤り、
  // 一部のデスクが見切れる(初回だけ一部が見えない)ことがある。日付/コマ変更で直るのと同じく、
  // 初回ペイント後に一度だけデスク一覧を再マウントして再レイアウトを促す(nonce を key に使う)。
  const [layoutNonce, setLayoutNonce] = useState(0)
  // 「自分の予定」(spec-schedule-pdf §P)。最初は前に開いていた側・前に選んだ講師(一覧に無ければ未選択)。月は今日の月から。
  const initialMySchedule = useMemo(() => readStoredMySchedule(token), [token])
  const [view, setView] = useState<BoardShareMyScheduleView>(initialMySchedule.view)
  const [myTeacherName, setMyTeacherName] = useState(initialMySchedule.teacherName)
  const [myMonthKey, setMyMonthKey] = useState('')
  // 「ホーム画面に追加」の帯(spec-schedule-pdf §O)。共有データを読めたときだけ(読み込み中・見つからない画面では manifest も帯も出さない)。
  const installGuide = useInstallGuide('board-share', token, payload !== null && !message)

  const applyPayload = (nextPayload: BoardSharePayload) => {
    setPayload(nextPayload)
    setSelectedDateKey((currentDateKey) => {
      if (nextPayload.cells.some((cell) => cell.dateKey === currentDateKey)) return currentDateKey
      return resolveBoardShareInitialDateKey({ storedDateKey: readStoredSelection(token)?.dateKey, cells: nextPayload.cells })
    })
    setSelectedSlotNumber((currentSlotNumber) => {
      if (nextPayload.cells.some((cell) => cell.slotNumber === currentSlotNumber)) return currentSlotNumber
      const storedSelection = readStoredSelection(token)
      if (storedSelection && nextPayload.cells.some((cell) => cell.slotNumber === storedSelection.slotNumber)) return storedSelection.slotNumber
      return Math.min(...nextPayload.cells.map((cell) => cell.slotNumber))
    })
    setMessage('')
  }

  useEffect(() => {
    let cancelled = false
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setMessage('コマ表の読み込みに時間がかかっています。通信状態を確認してください。')
    }, 10000)

    loadBoardShare(token).then((nextPayload) => {
      if (cancelled || !nextPayload) return
      window.clearTimeout(slowTimer)
      applyPayload(nextPayload)
    }).catch(() => {
      // live subscription below will surface the readable error if the first read fails too.
    })

    const unsubscribe = subscribeBoardShare(
      token,
      (nextPayload) => {
        if (cancelled) return
        window.clearTimeout(slowTimer)
        if (!nextPayload) {
          setMessage('コマ表が見つかりませんでした。URLを確認してください。')
          return
        }
        applyPayload(nextPayload)
      },
      (error) => {
        if (cancelled) return
        window.clearTimeout(slowTimer)
        setMessage(error instanceof Error ? error.message : 'コマ表の読み込みに失敗しました。')
      },
    )
    return () => {
      cancelled = true
      window.clearTimeout(slowTimer)
      unsubscribe()
    }
  }, [token])

  const sortedCells = useMemo(() => sortCells(payload?.cells ?? []), [payload])
  const dateOptions = useMemo(() => Array.from(new Map(sortedCells.map((cell) => [cell.dateKey, cell])).values()), [sortedCells])
  const slotOptions = useMemo(() => Array.from(new Set(sortedCells.map((cell) => cell.slotNumber))).sort((left, right) => left - right), [sortedCells])
  const linkedLessonDestinationByStatusId = useMemo(() => buildLinkedLessonDestinationMap(sortedCells), [sortedCells])
  // 外部生の managedStudentId 集合。旧ドキュメント(未設定)は空集合＝全員通常表示になる(後方互換)。
  const externalStudentIds = useMemo(() => new Set(payload?.externalStudentIds ?? []), [payload])
  // 振替元「休)」表示(2026-09-16)。公開ページは教室設定を持たないため、共有ドキュメントの教室IDで判定する。
  const transferSourceRestDisplayEnabled = isFeatureEnabledForClassroom('transferSourceRestDisplay', { id: payload?.classroomId })
  const currentCell = sortedCells.find((cell) => cell.dateKey === selectedDateKey && cell.slotNumber === selectedSlotNumber) ?? null
  // spec-group-lesson §A: 選択日の集団授業(2バンド)。デスク一覧の上に表示する。
  const groupEntriesForDate = useMemo<GroupClassEntry[]>(() => {
    const map = payload?.groupClassEntries ?? {}
    return groupClassBands
      .map((band) => map[groupClassEntryKey(selectedDateKey, band)])
      .filter((entry): entry is GroupClassEntry => Boolean(entry && entry.subject))
  }, [payload, selectedDateKey])

  useEffect(() => {
    if (!selectedDateKey || !selectedSlotNumber) return
    writeStoredSelection(token, { dateKey: selectedDateKey, slotNumber: selectedSlotNumber })
  }, [selectedDateKey, selectedSlotNumber, token])

  // 「自分の予定」の一覧(spec-schedule-pdf §P)。今日は端末のローカル日付。共有データが更新されると作り直す(既存の購読のまま)。
  const myTeacherNames = useMemo(() => listBoardShareTeacherNames({ cells: sortedCells, groupClassEntries: payload?.groupClassEntries, today: new Date() }), [sortedCells, payload])
  const effectiveMyTeacherName = resolveBoardShareStoredTeacherName(myTeacherName, myTeacherNames)
  const myMonths = useMemo(() => listBoardShareMyScheduleMonths({ cells: sortedCells, today: new Date() }), [sortedCells])
  const effectiveMyMonthKey = resolveBoardShareMyScheduleMonth(myMonthKey, myMonths)
  const myScheduleDays = useMemo(() => buildBoardShareMySchedule({
    teacherName: effectiveMyTeacherName,
    cells: sortedCells,
    groupClassEntries: payload?.groupClassEntries,
    externalStudentIds,
    today: new Date(),
    transferSourceRestDisplayEnabled,
    linkedLessonDestinationByStatusId,
  }), [effectiveMyTeacherName, sortedCells, payload, externalStudentIds, transferSourceRestDisplayEnabled, linkedLessonDestinationByStatusId])
  const myScheduleDaysInMonth = useMemo(() => filterBoardShareMyScheduleByMonth(myScheduleDays, effectiveMyMonthKey), [myScheduleDays, effectiveMyMonthKey])

  // 覚えるのは共有データを読めてから(読む前は講師の一覧が空なので、覚えた講師名を消してしまう)。一覧に無い名前は未選択で覚え直す。
  useEffect(() => {
    if (!payload) return
    writeStoredMySchedule(token, { view, teacherName: effectiveMyTeacherName })
  }, [payload, token, view, effectiveMyTeacherName])

  // 初回にデスク一覧が描画できたら、次フレームで一度だけ再マウントして iOS の初回レイアウト崩れを補正する。
  // layoutNonce 自体をガードにして StrictMode(dev)の二重実行でも確実に1回発火させる(本番は単発)。
  // 「自分の予定」側で開いたときは机の一覧が無いので、コマ表側へ切り替えて机の一覧が出たときに 1 回だけ行う。
  useEffect(() => {
    if (layoutNonce > 0) return
    if (view !== 'board') return
    if (!payload || !selectedDateKey) return
    const frameId = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setLayoutNonce(1))
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [payload, selectedDateKey, layoutNonce, view])

  const moveDate = (offset: number) => {
    if (dateOptions.length === 0) return
    const currentIndex = Math.max(0, dateOptions.findIndex((cell) => cell.dateKey === selectedDateKey))
    const nextIndex = Math.min(dateOptions.length - 1, Math.max(0, currentIndex + offset))
    setSelectedDateKey(dateOptions[nextIndex]?.dateKey ?? selectedDateKey)
  }

  const moveSlot = (offset: number) => {
    if (slotOptions.length === 0) return
    const currentIndex = Math.max(0, slotOptions.findIndex((slotNumber) => slotNumber === selectedSlotNumber))
    const nextIndex = Math.min(slotOptions.length - 1, Math.max(0, currentIndex + offset))
    setSelectedSlotNumber(slotOptions[nextIndex] ?? selectedSlotNumber)
  }

  // 「今日」ボタンは廃止(2026-08-08)。日付ボタン(=日付ピッカー)から today へ跳べるため、
  // 限られた横幅は前日/前コマ/後コマ/翌日の4つと時間表示に割り当てる。

  if (message) {
    return <div className="board-share-shell"><div className="board-share-message">{message}</div></div>
  }

  const currentDateLabel = currentCell ? `${currentCell.dateLabel}${currentCell.dayLabel ? `(${currentCell.dayLabel})` : ''}` : selectedDateKey
  const currentTimeLabel = resolveBoardShareTimeLabel(currentCell, selectedSlotNumber)
  const currentSlotLabel = resolveBoardShareSlotLabel(currentCell, selectedSlotNumber)
  const firstDateKey = dateOptions[0]?.dateKey
  const lastDateKey = dateOptions[dateOptions.length - 1]?.dateKey
  const firstSlotNumber = slotOptions[0]
  const lastSlotNumber = slotOptions[slotOptions.length - 1]
  const myMonthIndex = myMonths.indexOf(effectiveMyMonthKey)
  const moveMyMonth = (offset: number) => {
    const nextMonthKey = myMonths[myMonthIndex + offset]
    if (nextMonthKey) setMyMonthKey(nextMonthKey)
  }

  return (
    <div className="board-share-shell board-share-shell--with-tabs">
      {/* いちばん上の切り替え(spec-schedule-pdf §P)。共有データを読めたときだけ(読み込み中・見つからない画面は上の message で返している)。 */}
      <nav className="board-share-tabs" role="tablist" aria-label="表示の切り替え">
        <button type="button" role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'is-active' : ''} onClick={() => setView('board')}>コマ表</button>
        <button type="button" role="tab" aria-selected={view === 'mine'} className={view === 'mine' ? 'is-active' : ''} onClick={() => setView('mine')}>自分の予定</button>
      </nav>

      {view === 'mine' ? (
        <BoardShareMySchedulePanel
          teacherNames={myTeacherNames}
          teacherName={effectiveMyTeacherName}
          onTeacherNameChange={setMyTeacherName}
          days={myScheduleDaysInMonth}
        />
      ) : (
      <main className="board-share-main" aria-label="コマ表">
        {groupEntriesForDate.length > 0 ? (
          <div className="board-share-group-list" aria-label="集団授業">
            {groupEntriesForDate.map((entry) => (
              <div className="board-share-group" key={`${entry.dateKey}_${entry.band}`}>
                <span className="board-share-group-time">集団 {groupClassBandTimeLabels[entry.band]}</span>
                <span className="board-share-group-subject">{entry.subject}</span>
                {entry.teacherName ? <span className="board-share-group-teacher">{entry.teacherName}</span> : null}
              </div>
            ))}
          </div>
        ) : null}
        {currentCell ? (
          <div key={`board-share-desk-list-${layoutNonce}`} className="board-share-desk-list" style={{ '--board-share-desk-count': currentCell.desks.length } as React.CSSProperties}>
            {currentCell.desks.map((desk, deskIndex) => {
              const firstStudent = desk.lesson?.studentSlots[0] ?? null
              const secondStudent = desk.lesson?.studentSlots[1] ?? null
              const firstStatus = desk.statusSlots?.[0] ?? null
              const secondStatus = desk.statusSlots?.[1] ?? null
              const studentSlots = [
                { student: firstStudent, status: firstStatus },
                { student: secondStudent, status: secondStatus },
              ]
              // 1 行 = 1 机。左から 席番｜講師名｜生徒 1｜生徒 2(コマ表と同じ並び・spec-schedule-pdf §N・2026-11-15)。
              return (
                <section className="board-share-desk" key={desk.id}>
                  <div className="board-share-seat">{deskIndex + 1}</div>
                  {/* 講師名は 2 行まで。欄(-cell)が背景と縦の真ん中寄せを持ち、中の div が 2 行で「…」に切る(切った行が下に覗かないように分ける)。 */}
                  <div className="board-share-teacher-cell">
                    <div className="board-share-teacher">{formatDeskTeacherLabel(desk.teacher)}</div>
                  </div>
                  {studentSlots.map(({ student, status }, studentIndex) => {
                    // 生徒がいる席では同じ index の出欠記録を使わない(盤面と同じ・resolveBoardShareSeatView 参照)。
                    const { visibleStudent, visibleStatus } = resolveBoardShareSeatView(student, status)
                    const isExternalStudent = isExternalBoardShareStudent(externalStudentIds, visibleStudent)
                    const visibleDateLabel = getVisibleDateLabel(visibleStudent, visibleStatus, currentCell, resolveBoardShareLinkedDestinationDateKey(visibleStatus, linkedLessonDestinationByStatusId))
                    const lines = resolveBoardShareSeatLines(visibleStudent, visibleStatus, { isExternalStudent, transferSourceRestDisplayEnabled })
                    // 欄全体の title は旧形の 1 行の文字。PC でマウスを乗せると切れた名前・科目が読める(スマホでは出ない)。
                    // 記録の印は lines.statusLabel をそのまま使う(作り直さない)。
                    const seatTitle = lines ? `${formatStudentLabel(visibleStudent, isExternalStudent)}${lines.statusLabel}` : undefined
                    return (
                      <div className={`board-share-student${visibleStatus ? ' board-share-status' : ''}`} key={`${desk.id}-student-${studentIndex}`} title={seatTitle}>
                        {lines ? (
                          <>
                            <span className="board-share-student-name-row">
                              <span className="board-share-student-name">{lines.name}</span>
                              {lines.statusLabel ? <span className="board-share-student-status-label">{lines.statusLabel}</span> : null}
                              {visibleDateLabel ? <span className="board-share-origin-date">{visibleDateLabel}</span> : null}
                            </span>
                            <span className="board-share-student-detail">
                              <span className="board-share-student-marker" title={lines.markerLabel} aria-label={lines.markerLabel}>{lines.marker}</span>
                              <span className="board-share-student-grade">{lines.grade}</span>
                              <span className="board-share-student-subject">{lines.subject}</span>
                              {lines.teacherTypeLabel ? <span className="board-share-student-teacher-type">{lines.teacherTypeLabel}</span> : null}
                            </span>
                          </>
                        ) : null}
                      </div>
                    )
                  })}
                </section>
              )
            })}
          </div>
        ) : (
          <div className="board-share-message">この日のコマ表はありません。</div>
        )}
      </main>
      )}

      {/* フッターの上の段に並べる(重ねない)。帯が無いときは段も無い(格子の行は内容に合わせる)。 */}
      {installGuide.mode !== 'hidden' ? (
        <InstallGuideBanner mode={installGuide.mode} placement="inline" onAdd={installGuide.promptInstall} onDismiss={installGuide.dismiss} />
      ) : null}

      {view === 'mine' ? (
        <footer className="board-share-footer board-share-footer--month">
          <button type="button" onClick={() => moveMyMonth(-1)} disabled={myMonthIndex <= 0}>◀前の月</button>
          <span className="board-share-month-text" aria-live="polite">{formatBoardShareMonthLabel(effectiveMyMonthKey)}</span>
          <button type="button" onClick={() => moveMyMonth(1)} disabled={myMonthIndex < 0 || myMonthIndex >= myMonths.length - 1}>次の月▶</button>
        </footer>
      ) : (
      <footer className="board-share-footer">
        <label className="board-share-footer-info" aria-label="表示日を選択">
          <span className="board-share-date-row">
            <span className="board-share-date-text">{currentDateLabel}</span>
            <span className="board-share-slot-number-text">{currentSlotLabel}</span>
          </span>
          <span className="board-share-slot-text">{currentTimeLabel}</span>
          <input
            type="date"
            value={selectedDateKey}
            min={firstDateKey}
            max={lastDateKey}
            onChange={(event) => setSelectedDateKey(event.currentTarget.value)}
          />
        </label>
        <div className="board-share-controls" aria-label="表示切り替え">
          <button type="button" onClick={() => moveDate(-1)} disabled={firstDateKey === selectedDateKey}>◀前日</button>
          <button type="button" onClick={() => moveSlot(-1)} disabled={firstSlotNumber === selectedSlotNumber}>▲前コマ</button>
          <button type="button" onClick={() => moveSlot(1)} disabled={lastSlotNumber === selectedSlotNumber}>▼後コマ</button>
          <button type="button" onClick={() => moveDate(1)} disabled={lastDateKey === selectedDateKey}>翌日▶</button>
        </div>
      </footer>
      )}
    </div>
  )
}