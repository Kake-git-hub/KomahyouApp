// 講師日程共有の「自分の予定」(docs/spec-schedule-pdf.md §P・2026-12-17 オーナー確定)。見るだけの画面の一覧を組み立てる純関数。
//
// 講師が自分の名前を選ぶと、今日(端末のローカル日付)から共有データの最後の日までで、その講師が机に置かれていて
// **生徒か出欠の記録(出・休・振無休・移・休日)が 1 席以上ある**コマを日付順に並べる(講師名だけで生徒も記録も無い机は出さない)。
// 集団授業は担当講師名が一致するものを出す。
// ★1 コマの中身(名前・授業の印・学年・科目＋授業時間・講師の種別・振替元の日付・時間帯・何限)は共有のコマ表と同じ関数で決める
//   (resolveBoardShareSeatView・resolveBoardShareSeatLines・getVisibleDateLabel・isExternalBoardShareStudent・
//   resolveBoardShareTimeLabel・resolveBoardShareSlotLabel・hasRealDeskTeacher)。ここで規則を書き直さない(INV-04 の一致を保つ)。
// ★共有データは講師を名前の文字列だけで持つ(講師 ID は無い)。名前は前後の空白を除いて比べ、表示名が同じ講師は 1 人として扱う(§P の懸案)。

import { isExternalBoardShareStudent, type BoardShareCell } from '../../integrations/firebase/boardShare'
import { hasRealDeskTeacher } from '../../utils/deskTeacherLabel'
import { groupClassBandTimeLabels, groupClassBands, groupClassEntryKey, type GroupClassBand, type GroupClassEntryMap } from '../schedule-board/groupClass'
import {
  getVisibleDateLabel,
  resolveBoardShareLinkedDestinationDateKey,
  resolveBoardShareSeatLines,
  resolveBoardShareSeatView,
  resolveBoardShareSlotLabel,
  resolveBoardShareTimeLabel,
  type BoardShareSeatLines,
} from './BoardShareScreen'

export type BoardShareMyScheduleView = 'board' | 'mine'

export type BoardShareMyScheduleStudent = {
  key: string
  lines: BoardShareSeatLines
  /** 振替元の日付(共有のコマ表の日付の札と同じ)。無ければ空。 */
  dateLabel: string
  isExternalStudent: boolean
  /** 出欠の記録のある席(休・振無休・移・休日・出)。薄く見分けをつける。 */
  isStatus: boolean
}

export type BoardShareMyScheduleDeskEntry = {
  kind: 'desk'
  key: string
  dateKey: string
  slotNumber: number
  slotLabel: string
  timeLabel: string
  /** 共有のコマ表と同じ席番(そのコマの机の並びで 1 始まり)。 */
  seatNumber: number
  students: BoardShareMyScheduleStudent[]
}

export type BoardShareMyScheduleGroupEntry = {
  kind: 'group'
  key: string
  dateKey: string
  band: GroupClassBand
  timeLabel: string
  subject: string
}

export type BoardShareMyScheduleEntry = BoardShareMyScheduleDeskEntry | BoardShareMyScheduleGroupEntry

export type BoardShareMyScheduleDay = {
  dateKey: string
  /** 「12/17(木)」。共有データのセルの日付・曜日を使い、セルが無い日(集団授業だけ)は日付から作る。 */
  dateLabel: string
  entries: BoardShareMyScheduleEntry[]
}

export type BoardShareMyScheduleState = {
  view: BoardShareMyScheduleView
  teacherName: string
}

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const

function toLocalDateKey(today: Date) {
  return today.toLocaleDateString('sv-SE')
}

function normalizeTeacherName(name: string | null | undefined) {
  return typeof name === 'string' ? name.trim() : ''
}

function resolveLastCellDateKey(cells: readonly Pick<BoardShareCell, 'dateKey'>[]) {
  let lastDateKey = ''
  for (const cell of cells) {
    if (cell.dateKey > lastDateKey) lastDateKey = cell.dateKey
  }
  return lastDateKey
}

// 範囲 = 今日〜共有データ(セル)の最後の日。集団授業の割当は共有データに全期間ぶん載るので、同じ範囲で切る(§P「作成済みの最後まで」)。
function isWithinRange(dateKey: string, todayKey: string, lastDateKey: string) {
  return dateKey >= todayKey && dateKey <= lastDateKey
}

function listGroupEntriesInRange(groupClassEntries: GroupClassEntryMap | undefined, todayKey: string, lastDateKey: string) {
  return Object.values(groupClassEntries ?? {}).filter((entry) => Boolean(entry && entry.subject && isWithinRange(entry.dateKey, todayKey, lastDateKey)))
}

function formatDateLabelFromKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const weekday = WEEKDAY_LABELS[new Date(year, month - 1, day).getDay()]
  return `${month}/${day}(${weekday})`
}

/** 講師を選ぶ欄の一覧: 今日以降の机の講師(埋め草を除く)と集団授業の担当講師。前後の空白を除き、重複なく五十音で並べる。 */
export function listBoardShareTeacherNames({ cells, groupClassEntries, today }: {
  cells: readonly BoardShareCell[]
  groupClassEntries: GroupClassEntryMap | undefined
  today: Date
}): string[] {
  const todayKey = toLocalDateKey(today)
  const lastDateKey = resolveLastCellDateKey(cells)
  const names = new Set<string>()
  for (const cell of cells) {
    if (cell.dateKey < todayKey) continue
    for (const desk of cell.desks) {
      if (!hasRealDeskTeacher(desk.teacher)) continue
      names.add(normalizeTeacherName(desk.teacher))
    }
  }
  for (const entry of listGroupEntriesInRange(groupClassEntries, todayKey, lastDateKey)) {
    const name = normalizeTeacherName(entry.teacherName)
    if (hasRealDeskTeacher(name)) names.add(name)
  }
  return Array.from(names).sort((left, right) => left.localeCompare(right, 'ja'))
}

/** 選んだ講師のコマを日付ごとに並べる(同じ日は 集団授業(午前) → 何限 → 席番 の順)。未選択・埋め草は空。 */
export function buildBoardShareMySchedule({ teacherName, cells, groupClassEntries, externalStudentIds, today, transferSourceRestDisplayEnabled = false, linkedLessonDestinationByStatusId = new Map() }: {
  teacherName: string
  cells: readonly BoardShareCell[]
  groupClassEntries: GroupClassEntryMap | undefined
  externalStudentIds: ReadonlySet<string>
  today: Date
  /** コマ表と同じ値(振替元「休)」表示の設定を教室IDで判定した値)。 */
  transferSourceRestDisplayEnabled?: boolean
  /** コマ表と同じ buildLinkedLessonDestinationMap(sortedCells) の結果。 */
  linkedLessonDestinationByStatusId?: ReadonlyMap<string, { dateKey: string }>
}): BoardShareMyScheduleDay[] {
  const targetName = normalizeTeacherName(teacherName)
  if (!hasRealDeskTeacher(targetName)) return []
  const todayKey = toLocalDateKey(today)
  const lastDateKey = resolveLastCellDateKey(cells)
  const dayByDateKey = new Map<string, BoardShareMyScheduleDay>()
  const ensureDay = (dateKey: string, dateLabel: string) => {
    const existing = dayByDateKey.get(dateKey)
    if (existing) return existing
    const created: BoardShareMyScheduleDay = { dateKey, dateLabel, entries: [] }
    dayByDateKey.set(dateKey, created)
    return created
  }
  const deskEntriesByDateKey = new Map<string, BoardShareMyScheduleDeskEntry[]>()
  const cellDateLabelByDateKey = new Map<string, string>()

  for (const cell of cells) {
    if (cell.dateKey < todayKey) continue
    if (!cellDateLabelByDateKey.has(cell.dateKey) && cell.dateLabel) {
      cellDateLabelByDateKey.set(cell.dateKey, `${cell.dateLabel}${cell.dayLabel ? `(${cell.dayLabel})` : ''}`)
    }
    cell.desks.forEach((desk, deskIndex) => {
      if (!hasRealDeskTeacher(desk.teacher) || normalizeTeacherName(desk.teacher) !== targetName) return
      const students: BoardShareMyScheduleStudent[] = []
      for (let studentIndex = 0; studentIndex < 2; studentIndex += 1) {
        const student = desk.lesson?.studentSlots[studentIndex] ?? null
        const statusEntry = desk.statusSlots?.[studentIndex] ?? null
        // 席の見え方は共有のコマ表と同じ規則で決める。コマ表が出す席は全部並べる(生徒がいる席＋出・休・振無休・移・休日の記録の席・オーナー指示 2026-12-17)。
        const { visibleStudent, visibleStatus } = resolveBoardShareSeatView(student, statusEntry)
        if (!visibleStudent) continue
        const isExternalStudent = isExternalBoardShareStudent(externalStudentIds, visibleStudent)
        const lines = resolveBoardShareSeatLines(visibleStudent, visibleStatus, { isExternalStudent, transferSourceRestDisplayEnabled })
        if (!lines) continue
        students.push({
          key: `${desk.id}-student-${studentIndex}`,
          lines,
          dateLabel: getVisibleDateLabel(visibleStudent, visibleStatus, cell, resolveBoardShareLinkedDestinationDateKey(visibleStatus, linkedLessonDestinationByStatusId)),
          isExternalStudent,
          isStatus: Boolean(visibleStatus),
        })
      }
      if (students.length === 0) return
      const entries = deskEntriesByDateKey.get(cell.dateKey) ?? []
      entries.push({
        kind: 'desk',
        key: `${cell.id}-${desk.id}-${deskIndex}`,
        dateKey: cell.dateKey,
        slotNumber: cell.slotNumber,
        slotLabel: resolveBoardShareSlotLabel(cell, cell.slotNumber),
        timeLabel: resolveBoardShareTimeLabel(cell, cell.slotNumber),
        seatNumber: deskIndex + 1,
        students,
      })
      deskEntriesByDateKey.set(cell.dateKey, entries)
    })
  }

  const groupEntriesByDateKey = new Map<string, BoardShareMyScheduleGroupEntry[]>()
  const groupEntriesInRange = listGroupEntriesInRange(groupClassEntries, todayKey, lastDateKey)
  const groupEntryByKey = new Map(groupEntriesInRange.map((entry) => [groupClassEntryKey(entry.dateKey, entry.band), entry]))
  const groupDateKeys = Array.from(new Set(groupEntriesInRange.map((entry) => entry.dateKey)))
  for (const dateKey of groupDateKeys) {
    for (const band of groupClassBands) {
      const entry = groupEntryByKey.get(groupClassEntryKey(dateKey, band))
      if (!entry || normalizeTeacherName(entry.teacherName) !== targetName) continue
      const entries = groupEntriesByDateKey.get(dateKey) ?? []
      entries.push({ kind: 'group', key: `group-${dateKey}_${band}`, dateKey, band, timeLabel: groupClassBandTimeLabels[band], subject: entry.subject })
      groupEntriesByDateKey.set(dateKey, entries)
    }
  }

  const dateKeys = Array.from(new Set([...deskEntriesByDateKey.keys(), ...groupEntriesByDateKey.keys()])).sort()
  for (const dateKey of dateKeys) {
    const day = ensureDay(dateKey, cellDateLabelByDateKey.get(dateKey) ?? formatDateLabelFromKey(dateKey))
    const deskEntries = [...(deskEntriesByDateKey.get(dateKey) ?? [])].sort((left, right) => (left.slotNumber - right.slotNumber) || (left.seatNumber - right.seatNumber))
    // 集団授業は午前(10:00/11:10)で個別のコマ(13:00〜)より前なので、同じ日の先頭に置く(共有のコマ表でも机の一覧の上)。
    day.entries.push(...(groupEntriesByDateKey.get(dateKey) ?? []), ...deskEntries)
  }
  return dateKeys.map((dateKey) => dayByDateKey.get(dateKey)!)
}

/** 時間帯の文字(13:00-14:30)から始まりの時刻だけを出す(最初の「-」より前・無ければ全文)。1 行表示の左の欄の下段用。 */
export function formatBoardShareMyScheduleStartTime(timeLabel: string) {
  const text = timeLabel.trim()
  const index = text.indexOf('-')
  return (index < 0 ? text : text.slice(0, index)).trim()
}

export type BoardShareMyScheduleRow<TEntry extends { key: string } = BoardShareMyScheduleEntry> = {
  entry: TEntry
  dateKey: string
  dateLabel: string
  /** その日の最初の行(日の区切りの線を引く・2 行目以降は日付を薄くする)。 */
  isDayStart: boolean
}

/** 日ごとの一覧を 1 コマ 1 行の並びにする(日付は全行に持たせ、日の最初の行に印をつける)。 */
export function flagBoardShareMyScheduleRowStarts<TEntry extends { key: string } = BoardShareMyScheduleEntry>(
  days: readonly { dateKey: string; dateLabel: string; entries: readonly TEntry[] }[],
): BoardShareMyScheduleRow<TEntry>[] {
  return days.flatMap((day) => day.entries.map((entry, index) => ({ entry, dateKey: day.dateKey, dateLabel: day.dateLabel, isDayStart: index === 0 })))
}

function toMonthKey(dateKey: string) {
  return dateKey.slice(0, 7)
}

function nextMonthKey(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number)
  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`
}

/** 行ける月('YYYY-MM'): 今日の月〜共有データの最後の月。最後の日が今日より前でも今日の月だけは出す。 */
export function listBoardShareMyScheduleMonths({ cells, today }: { cells: readonly Pick<BoardShareCell, 'dateKey'>[]; today: Date }): string[] {
  const firstMonth = toMonthKey(toLocalDateKey(today))
  const lastDateKey = resolveLastCellDateKey(cells)
  const lastMonth = lastDateKey && toMonthKey(lastDateKey) > firstMonth ? toMonthKey(lastDateKey) : firstMonth
  const months = [firstMonth]
  while (months[months.length - 1] < lastMonth) months.push(nextMonthKey(months[months.length - 1]))
  return months
}

export function filterBoardShareMyScheduleByMonth(days: readonly BoardShareMyScheduleDay[], monthKey: string): BoardShareMyScheduleDay[] {
  return days.filter((day) => toMonthKey(day.dateKey) === monthKey)
}

export function formatBoardShareMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number)
  return `${year}年${month}月`
}

/** いまの月が行ける月に無ければ近い端へ寄せる(空・前すぎる→最初の月、後ろすぎる→最後の月)。 */
export function resolveBoardShareMyScheduleMonth(currentMonthKey: string, months: readonly string[]) {
  if (months.length === 0) return currentMonthKey
  if (months.includes(currentMonthKey)) return currentMonthKey
  if (currentMonthKey && currentMonthKey > months[months.length - 1]) return months[months.length - 1]
  return months[0]
}

/** 覚えておく場所(共有トークンごと)。コマ表の日付・コマの記録(boardShareSelection:)とは別のキー。 */
export function getBoardShareMyScheduleStorageKey(token: string) {
  return `boardShareMySchedule:${token}`
}

export function parseBoardShareMyScheduleState(rawValue: string | null | undefined): BoardShareMyScheduleState {
  const fallback: BoardShareMyScheduleState = { view: 'board', teacherName: '' }
  if (!rawValue) return fallback
  try {
    const parsed = JSON.parse(rawValue) as Partial<BoardShareMyScheduleState> | null
    if (!parsed || typeof parsed !== 'object') return fallback
    return {
      view: parsed.view === 'mine' ? 'mine' : 'board',
      teacherName: typeof parsed.teacherName === 'string' ? parsed.teacherName : '',
    }
  } catch {
    return fallback
  }
}

/** 覚えた講師名が今の一覧に無ければ未選択(空)に戻す。 */
export function resolveBoardShareStoredTeacherName(storedTeacherName: string, teacherNames: readonly string[]) {
  const name = normalizeTeacherName(storedTeacherName)
  return name && teacherNames.includes(name) ? name : ''
}
