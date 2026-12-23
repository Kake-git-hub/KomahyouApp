// コマ表の計算関数の土台。週・コマ・机・席の複製、鍵(キー)作り、名前引き、日付の読み書き、在庫台帳の足し引き、
// 席の状態の書き換え、操作の履歴(元に戻す)、教室の空き(休校日)の判定など、ほかの計算関数から広く使う下の層だけを置く。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx とコマ表の上の層(boardManagedWeek.ts など)を import しない。
import { getStudentDisplayName, getTeacherDisplayName, isActiveOnDate, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import { isRegularLessonParticipantActiveOnDate, resolveOperationalSchoolYear, type RegularLessonRow } from '../basic-data/regularLessonModel'
import type { SpecialSessionRow } from '../special-data/specialSessionModel'
import { buildLectureStockKey } from './lectureStock'
import { cloneGroupClassEntryMap, type GroupClassEntryMap } from './groupClass'
import { buildMakeupStockKey, buildOriginToken, isStockNeutralEditedMakeup, normalizeManagedMakeupStockKey, parseOriginSlotNumberFromLabel, resolveDeletedLessonSuppressionOrigin, resolveMakeupStatusOriginToMaterialize, resolveStoreMakeupOriginDate, type MakeupStockEntry, type ManualMakeupOrigin } from './makeupStock'
import { shiftDate } from './mockData'
import { boardSlotTimes } from './slotTimes'
import type { DeskCell, DeskLesson, GradeLabel, HolidayStockReturnStamp, SlotCell, StudentEntry, StudentStatusEntry, StudentStatusKind, SubjectLabel } from './types'
import { resolveMovedTemplateLessonSubjectFromId, resolveTemplateLessonSubjectFromId } from './templateDiffApply'
import { resolveMovedStudentOrigin } from './placementOrigin'
import { formatDeskTeacherLabel } from '../../utils/deskTeacherLabel'
import { buildTemplatePendingDesksPayload, type TemplatePendingDeskMap } from './templatePendingDesks'
import { isWholeDayPairSourceOwnEntry, findWholeDayTransferPairForDate, isWholeDayPairExpandedStudent } from './wholeDayTransferPair'
import type { ClassroomSettings } from '../../App'
import type { ManualLectureStockOrigin, PersistedBoardState, ScheduleCountAdjustmentEntry } from '../../types/appState'
import { resolveEnrollmentYearFromBirthDateParts } from '../../utils/studentGradeSubject'
import { isSeatClosedByNoCompanion } from './noCompanion'

export const boardDayLabels = ['月', '火', '水', '木', '金', '土', '日'] as const
export const calendarDayLabels = ['日', '月', '火', '水', '木', '金', '土'] as const

export type MakeupOriginMap = Record<string, ManualMakeupOrigin[]>
export type LectureStockCountMap = Record<string, number>

// 手動テスト No.131(2026-08-29): ストック由来講習の「削除」は2本の帳簿を動かす
// (undo対象の在庫台帳 manualLectureStockCounts と、undo**対象外**の提出データ subjectSlots)。
// undo が盤面と在庫台帳だけを戻すと、undo のたびに講習の希望数が1ずつ静かに欠損していた。
// 提出データ(specialSessions)は QR 提出などの並行更新があるため履歴スナップショットで丸ごと復元できない
// (INV-07: 提出の確定不変を壊す)。代わりに「その操作が subjectSlots に行った差分(delta)」を履歴エントリへ
// 記録し、undo は逆適用・redo は順適用する(差分適用なら並行更新と可換で、丸ごと上書きより安全)。
export type SpecialSessionSubjectDelta = {
  sessionId: string
  studentId: string
  subject: string
  delta: number
}

export type HistoryEntry = {
  weeks: SlotCell[][]
  weekIndex: number
  selectedCellId: string
  selectedDeskIndex: number
  holidayDates: string[]
  forceOpenDates: string[]
  suppressedRegularLessonOccurrences: string[]
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  fallbackMakeupStudents: Record<string, { studentName: string; displayName: string; subject: string }>
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string }>
  // この履歴対の操作が提出データ subjectSlots に行った差分。undo が逆適用・redo が順適用し、
  // undo⇄redo でエントリ間を引き継ぐ(上の SpecialSessionSubjectDelta のコメント参照)。
  specialSessionSubjectDelta?: SpecialSessionSubjectDelta
  // テンプレ差分反映の保留マップ（spec-template-behavior Q24-3・Q26-6）。戻す/やり直しで盤面と一緒に戻す。
  // 省略された履歴エントリ（テストの固定値など）は「保留なし」として扱う。
  templatePendingDesks?: TemplatePendingDeskMap
}

export type FallbackMakeupStudent = {
  studentName: string
  displayName: string
  subject: string
}

export function resolveSchoolGradeLabel(birthDate: string, today = new Date()): GradeLabel {
  const [yearText, monthText, dayText] = birthDate.split('-')
  const birthYear = Number(yearText)
  const birthMonth = Number(monthText)
  const birthDay = Number(dayText)

  const schoolYear = resolveOperationalSchoolYear(today)
  const enrollmentYear = resolveEnrollmentYearFromBirthDateParts(birthYear, birthMonth, birthDay)
  const gradeNumber = schoolYear - enrollmentYear + 1

  if (gradeNumber <= 1) return '小1'
  if (gradeNumber === 2) return '小2'
  if (gradeNumber === 3) return '小3'
  if (gradeNumber === 4) return '小4'
  if (gradeNumber === 5) return '小5'
  if (gradeNumber === 6) return '小6'
  if (gradeNumber === 7) return '中1'
  if (gradeNumber === 8) return '中2'
  if (gradeNumber === 9) return '中3'
  if (gradeNumber === 10) return '高1'
  if (gradeNumber === 11) return '高2'
  return '高3'
}

export function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

// 性能最適化(挙動不変): resolveSchoolGradeLabel は (birthDate, dateKey) の純関数のため結果をメモ化する。
// 警告再計算・自動割振で生徒×日付ごとに繰り返し呼ばれるホットパス用。
const schoolGradeLabelCacheByBirthDateAndDateKey = new Map<string, GradeLabel>()
export function resolveSchoolGradeLabelForDateKey(birthDate: string, dateKey: string): GradeLabel {
  const cacheKey = `${birthDate}|${dateKey}`
  const cached = schoolGradeLabelCacheByBirthDateAndDateKey.get(cacheKey)
  if (cached) return cached
  const result = resolveSchoolGradeLabel(birthDate, parseDateKey(dateKey))
  schoolGradeLabelCacheByBirthDateAndDateKey.set(cacheKey, result)
  return result
}

// Undo/Redo 履歴の保持上限。1 エントリは全週(週bounding後)のディープクローンを含むため、
// 上限を設けないと「出席/欠席/振替を埋めていく」操作のたびに履歴がメモリへ線形蓄積し動作が重くなる。
// 10 手分あれば実運用の「戻す」には十分。超過分は古い側から破棄する。
export const MAX_HISTORY_DEPTH = 10

// 手動テスト No.131: 提出データ subjectSlots へ差分(delta×sign)を適用する純関数。
// undo は sign=-1(逆適用)・redo は sign=+1(順適用)。適用先(講習/生徒入力)が既に無ければ何もしない
// (登録解除後の undo で幽霊行を作らない)。0 未満にはクランプし、0 になった科目はキーごと消す
// (decrementSpecialSessionSubjectCount と同じ正規化)。
// No.131 の記録条件(INV 監査 2026-08-29 指摘(A))。減算実体 decrementSpecialSessionSubjectCount は
// current <= 0 で no-op なのに delta を無条件に -1 で積むと、「提出データに当該科目が無い(または0)状態の
// session 由来コマ」を削除→undo したとき逆適用(+1)だけが効いて希望数が 0→1 に**誤増**する
// (到達例: 登録解除→別科目構成で再提出した後、旧科目の盤面コマを削除→undo)。
// 実際に減る(current > 0)ときだけ delta を記録する=減算実体と同じ判定。
export function resolveDeleteSubjectDelta(
  specialSessions: SpecialSessionRow[],
  student: { specialSessionId?: string; managedStudentId?: string; subject: string },
): SpecialSessionSubjectDelta | undefined {
  if (!student.specialSessionId || !student.managedStudentId) return undefined
  const current = specialSessions.find((session) => session.id === student.specialSessionId)
    ?.studentInputs[student.managedStudentId]?.subjectSlots[student.subject] ?? 0
  if (current <= 0) return undefined
  return { sessionId: student.specialSessionId, studentId: student.managedStudentId, subject: student.subject, delta: -1 }
}

export function applySubjectSlotsDeltaToSessions(
  sessions: SpecialSessionRow[],
  deltaEntry: SpecialSessionSubjectDelta,
  sign: 1 | -1,
): SpecialSessionRow[] {
  const applied = deltaEntry.delta * sign
  if (applied === 0) return sessions
  return sessions.map((session) => {
    if (session.id !== deltaEntry.sessionId) return session
    const input = session.studentInputs[deltaEntry.studentId]
    if (!input) return session
    const current = input.subjectSlots[deltaEntry.subject] ?? 0
    const nextCount = Math.max(0, current + applied)
    if (nextCount === current) return session
    const nextSubjectSlots = { ...input.subjectSlots }
    if (nextCount <= 0) delete nextSubjectSlots[deltaEntry.subject]
    else nextSubjectSlots[deltaEntry.subject] = nextCount
    const nowIso = new Date().toISOString()
    return {
      ...session,
      studentInputs: { ...session.studentInputs, [deltaEntry.studentId]: { ...input, subjectSlots: nextSubjectSlots, updatedAt: nowIso } },
      updatedAt: nowIso,
    }
  })
}

// 手動テスト No.146(2026-08-29): 盤面セルの表示名解決が名前逆引きだけだったため、基本データで
// **登録名**を変更すると既存配置のセルが旧名のまま残った(表示名フィールドのみの変更は従来から即反映)。
// 在庫キーは v1.5.451 で managedStudentId 最優先へ是正済みで、**表示だけ**が取り残されていた。
// セルが managedStudentId を持つならそれを最優先で名簿から解決し、無ければ従来の名前逆引きへ落とす
// (体験生・メモなど名簿外の名前はそのまま)。
export function resolveStudentEntryDisplayNameFromRoster(
  entry: { name: string; managedStudentId?: string },
  managedStudentById: Map<string, StudentRow>,
  managedStudentNameMap: Map<string, string>,
): string {
  const rosterStudent = entry.managedStudentId ? managedStudentById.get(entry.managedStudentId) : undefined
  if (rosterStudent) return getStudentDisplayName(rosterStudent)
  return managedStudentNameMap.get(entry.name) ?? entry.name
}

export function appendHistoryEntry(stack: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  if (stack.length >= MAX_HISTORY_DEPTH) {
    return [...stack.slice(stack.length - MAX_HISTORY_DEPTH + 1), entry]
  }
  return [...stack, entry]
}

export type HistoryApplyContext = {
  classroomSettings: ClassroomSettings
  groupClassEntries: GroupClassEntryMap
  isLectureStockOpen: boolean
  isMakeupStockOpen: boolean
  studentScheduleRange: ScheduleRangePreference | null
  teacherScheduleRange: ScheduleRangePreference | null
}

export type HistoryApplyResult = {
  nextClassroomSettings: ClassroomSettings
  classroomSettingsChanged: boolean
  publishPayload: PersistedBoardState
}

// U-0a / INV-02(手動編集の永続化・回帰防止): undo/redo で戻した盤面を「commitWeeks と同じ形」で
// 外へ publish するための純関数。
// 以前の handleUndo/handleRedo は committedBoardChangeVersionRef を上げず onBoardStateChange も呼ばず、
// 後追いの publish effect が userInitiated:false で発火していた。その結果 App 側 handleBoardStateChange が
// markStateLoadedClean() を実行して「戻した直後の盤面＝保存済み」と誤認し、保存ボタンが効かず
// リロードで undo 前の状態が復活していた(2026-09-12 修正)。
// 戻し操作はユーザー起因の編集なので、必ずこの payload を userInitiated:true で publish すること
// (版数 bump とセット。どちらかを外すと同じ回帰が再発する)。
export function applyHistoryEntry(entry: HistoryEntry, context: HistoryApplyContext): HistoryApplyResult {
  const classroomSettingsChanged = !areStringArraysEqual(entry.holidayDates, context.classroomSettings.holidayDates)
    || !areStringArraysEqual(entry.forceOpenDates, context.classroomSettings.forceOpenDates)
  const nextClassroomSettings: ClassroomSettings = classroomSettingsChanged
    ? {
      ...context.classroomSettings,
      holidayDates: [...entry.holidayDates],
      forceOpenDates: [...entry.forceOpenDates],
    }
    : context.classroomSettings
  return {
    nextClassroomSettings,
    classroomSettingsChanged,
    publishPayload: {
      weeks: cloneWeeksForPublish(applyClassroomAvailability(entry.weeks, nextClassroomSettings)),
      weekIndex: entry.weekIndex,
      selectedCellId: entry.selectedCellId,
      selectedDeskIndex: entry.selectedDeskIndex,
      suppressedRegularLessonOccurrences: [...entry.suppressedRegularLessonOccurrences],
      scheduleCountAdjustments: cloneScheduleCountAdjustments(entry.scheduleCountAdjustments),
      manualMakeupAdjustments: cloneOriginMap(entry.manualMakeupAdjustments),
      suppressedMakeupOrigins: cloneOriginMap(entry.suppressedMakeupOrigins),
      fallbackMakeupStudents: { ...entry.fallbackMakeupStudents },
      manualLectureStockCounts: { ...entry.manualLectureStockCounts },
      manualLectureStockOrigins: cloneManualLectureStockOrigins(entry.manualLectureStockOrigins),
      fallbackLectureStockStudents: { ...entry.fallbackLectureStockStudents },
      groupClassEntries: cloneGroupClassEntryMap(context.groupClassEntries),
      // spec-template-behavior Q24-3: 保留マップも戻した時点のものを publish する（空なら項目ごと載せない）。
      ...buildTemplatePendingDesksPayload(entry.templatePendingDesks),
      isLectureStockOpen: context.isLectureStockOpen,
      isMakeupStockOpen: context.isMakeupStockOpen,
      studentScheduleRange: context.studentScheduleRange,
      teacherScheduleRange: context.teacherScheduleRange,
    },
  }
}

export function cloneWeek(week: SlotCell[]): SlotCell[] {
  return week.map((cell) => ({
    ...cell,
    desks: cell.desks.map((desk) => ({
      ...desk,
      memoSlots: desk.memoSlots ? [...desk.memoSlots] as [string | null, string | null] : undefined,
      statusSlots: desk.statusSlots ? desk.statusSlots.map((entry) => (entry ? { ...entry } : null)) as [StudentStatusEntry | null, StudentStatusEntry | null] : undefined,
      lesson: desk.lesson
        ? {
            ...desk.lesson,
            studentSlots: desk.lesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
          }
        : undefined,
    })),
  }))
}

export function cloneWeeks(weeks: SlotCell[][]): SlotCell[][] {
  return weeks.map((week) => cloneWeek(week))
}

// 出席/欠席など「現在表示している週のセルだけ」を編集するハンドラ用。
// 全週ディープクローン(cloneWeeks)は巨大教室で1編集ごとに過去週まで複製してメモリを圧迫するため、
// 編集対象の週だけ複製し、他週は参照を維持(構造共有)する。未変更週の参照が保たれることで
// normalizedWeeks(applyClassroomAvailability) の週単位メモ化もヒットし、再生成も回避できる。
// activeWeekIndex が範囲外のときは安全側で従来どおり全週クローンする。
export function cloneWeeksForActiveWeek(weeks: SlotCell[][], activeWeekIndex: number): SlotCell[][] {
  if (activeWeekIndex < 0 || activeWeekIndex >= weeks.length) return cloneWeeks(weeks)
  const next = weeks.slice()
  next[activeWeekIndex] = cloneWeek(weeks[activeWeekIndex])
  return next
}

// 2026-12-23(操作の計算量): 複数の週に触る操作(別の週からの移動・日付で指定する操作)用。指定した週だけ複製し、ほかの週は参照を維持する。
// 重複・範囲外の番号は無視する。★戻り値で書き換えてよいのは指定した週だけ。ほかの週は前の盤面・履歴・保存通知のキャッシュと共有している。
export function cloneWeeksAt(weeks: SlotCell[][], weekIndexes: readonly number[]): SlotCell[][] {
  const next = weeks.slice()
  for (const weekIndex of new Set(weekIndexes)) {
    if (weekIndex >= 0 && weekIndex < weeks.length) next[weekIndex] = cloneWeek(weeks[weekIndex])
  }
  return next
}

// 条件に合うコマを含む週の番号(cloneWeeksAt に渡す)。
export function findWeekIndexesWithCell(weeks: SlotCell[][], matches: (cell: SlotCell) => boolean): number[] {
  return weeks.flatMap((week, index) => (week.some(matches) ? [index] : []))
}

// 「元に戻す／やり直し」の履歴に積む盤面。週は複製せず参照を共有する(以前は 1 操作ごとに全週を複製していた・2026-12-23)。
// ★前提(INV-02): 盤面の state に入った週は、どの操作もその場で書き換えない(必ず複製した週を書き換える)。破ると履歴が書き換わり「元に戻す」で戻らない。
//   weekStructuralSharing.test.ts と ScheduleBoardScreen.interaction.test.tsx が、全部凍らせた盤面の上で操作列を流して固定する。
export function snapshotWeeksForHistory(weeks: SlotCell[][]): SlotCell[][] {
  return weeks.slice()
}

// onBoardStateChange(publish)用の週クローン。published weeks は App 側で読み取り専用に扱われる
// (署名生成 / スナップショット保存 / 日程表popup参照 などいずれも非破壊。コード監査済み)、かつ
// 盤面側も normalizedWeeks を描画専用に扱い破壊しない。applyClassroomAvailability の出力週は
// メモ化により未変更週で参照が安定するため、その参照をキーに deep clone をキャッシュして
// 未変更(過去)週は前回のクローンを再利用する。これで1編集あたりの publish クローンを
// 「変更された週」だけに限定でき、巨大教室での全週ディープクローン(メモリスパイク)を解消する。
// WeakMap なので未参照になった週のクローンは自然に解放される。
const publishWeekCloneCache = new WeakMap<SlotCell[], SlotCell[]>()
export function cloneWeeksForPublish(weeks: SlotCell[][]): SlotCell[][] {
  return weeks.map((week) => {
    const cached = publishWeekCloneCache.get(week)
    if (cached) return cached
    const clone = cloneWeek(week)
    publishWeekCloneCache.set(week, clone)
    return clone
  })
}

export type ScheduleRangePreference = {
  startDate: string
  endDate: string
  periodValue: string
  personId?: string
}

function createPlaceholderTeacherName() {
  return ''
}

export function toDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateLabel(dateKey: string) {
  const [, month, day] = dateKey.split('-')
  return `${Number(month)}/${Number(day)}`
}

export function startOfMonth(dateKey: string) {
  const [year, month] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, 1)
}

export function createEmptyBoardCells(startDateKey: string, endDateKey: string, deskCount: number): SlotCell[] {
  const startDate = parseDateKey(startDateKey)
  const endDate = parseDateKey(endDateKey)
  if (startDate > endDate) return []

  const cells: SlotCell[] = []

  for (let cursor = new Date(startDate); cursor <= endDate; cursor = shiftDate(cursor, 1)) {
    const date = new Date(cursor)
    const dateKey = toDateKey(date)
    const dateLabel = formatDateLabel(dateKey)
    const dayLabel = calendarDayLabels[date.getDay()]

    const dayCells = Array.from({ length: boardSlotTimes.length }, (_, slotIndex) => {
      const slotNumber = slotIndex + 1
      const cellId = `${dateKey}_${slotNumber}`

      const desks: DeskCell[] = Array.from({ length: deskCount }, (_, deskIndex) => ({
        id: `${cellId}_desk_${deskIndex + 1}`,
        teacher: createPlaceholderTeacherName(),
      }))

      return {
        id: cellId,
        dateKey,
        dayLabel,
        dateLabel,
        slotLabel: `${slotNumber}限`,
        slotNumber,
        timeLabel: boardSlotTimes[slotIndex],
        isOpenDay: true,
        desks,
      }
    })

    cells.push(...dayCells)
  }

  return cells
}

export function normalizeWeeksDeskCount(weeks: SlotCell[][], deskCount: number): SlotCell[][] {
  return weeks.map((week) => week.map((cell) => {
    const nextDesks = Array.from({ length: deskCount }, (_, deskIndex) => {
      const existingDesk = cell.desks[deskIndex]
      if (existingDesk) return existingDesk
      return {
        id: `${cell.id}_desk_${deskIndex + 1}`,
        teacher: createPlaceholderTeacherName(),
      }
    })

    return {
      ...cell,
      desks: nextDesks,
    }
  }))
}

function computeWeekAvailability(week: SlotCell[], classroomSettings: ClassroomSettings): SlotCell[] {
  const deskCount = classroomSettings.deskCount
  return week.map((cell) => {
    const nextDesks = cell.desks.length === deskCount
      ? cell.desks
      : Array.from({ length: deskCount }, (_, deskIndex) => cell.desks[deskIndex] ?? {
          id: `${cell.id}_desk_${deskIndex + 1}`,
          teacher: createPlaceholderTeacherName(),
        })
    return {
      ...cell,
      desks: nextDesks,
      isOpenDay: classroomSettings.forceOpenDates.includes(cell.dateKey)
        || (!classroomSettings.closedWeekdays.includes(parseDateKey(cell.dateKey).getDay()) && !classroomSettings.holidayDates.includes(cell.dateKey)),
    }
  })
}

// applyClassroomAvailability は normalizedWeeks(useMemo) や commitWeeks/publish で頻繁に呼ばれ、
// 毎回 全週・全セルを再生成していた。巨大教室では1編集ごとにこの全週再生成がメモリ確保の山を作る。
// 入力週オブジェクトの参照＋可用性に関わる設定(token)をキーに WeakMap でメモ化し、未変更週は
// 前回結果をそのまま返す。出力は描画・publish元として読み取り専用に使われる(publish時は別途
// cloneWeeks で複製される)ため、キャッシュ共有しても安全。WeakMap なので未参照週は自然に解放。
const weekAvailabilityCache = new WeakMap<SlotCell[], { token: string; result: SlotCell[] }>()

export function applyClassroomAvailability(weeks: SlotCell[][], classroomSettings: ClassroomSettings) {
  const token = [
    classroomSettings.deskCount,
    classroomSettings.closedWeekdays.join(','),
    classroomSettings.forceOpenDates.join(','),
    classroomSettings.holidayDates.join(','),
  ].join('|')
  return weeks.map((week) => {
    const cached = weekAvailabilityCache.get(week)
    if (cached && cached.token === token) return cached.result
    const result = computeWeekAvailability(week, classroomSettings)
    weekAvailabilityCache.set(week, { token, result })
    return result
  })
}

export function areStringArraysEqual(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export function cloneOriginMap(originMap: MakeupOriginMap): MakeupOriginMap {
  return Object.fromEntries(Object.entries(originMap).map(([key, values]) => [key, values.map((value) => ({ ...value }))]))
}

export function cloneManualLectureStockOrigins(originMap: Record<string, ManualLectureStockOrigin[]>) {
  return Object.fromEntries(Object.entries(originMap).map(([key, values]) => [key, values.map((value) => ({ ...value }))]))
}

export function normalizeFallbackMakeupStudentKeys(
  fallbackStudents: Record<string, FallbackMakeupStudent>,
  students: StudentRow[],
) {
  return Object.entries(fallbackStudents).reduce<Record<string, FallbackMakeupStudent>>((accumulator, [key, value]) => {
    accumulator[normalizeManagedMakeupStockKey(key, students)] = value
    return accumulator
  }, {})
}

export function appendManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, origin: ManualLectureStockOrigin) {
  const currentOrigins = originMap[key] ?? []
  return {
    ...originMap,
    [key]: [...currentOrigins, origin],
  }
}

export function removeManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, options?: {
  sessionId?: string
  originDateKey?: string
  originSlotNumber?: number
}) {
  return consumeManualLectureStockOrigin(originMap, key, options)
}

export function consumeManualLectureStockOrigin(originMap: Record<string, ManualLectureStockOrigin[]>, key: string, options?: {
  sessionId?: string
  originDateKey?: string
  originSlotNumber?: number
}) {
  const currentOrigins = originMap[key] ?? []
  if (currentOrigins.length === 0) return originMap

  const targetIndex = options?.originDateKey
    ? currentOrigins.findIndex((origin) => origin.originDateKey === options.originDateKey
      && origin.originSlotNumber === options.originSlotNumber
      && (!options.sessionId || origin.sessionId === options.sessionId))
    : options?.sessionId
      ? currentOrigins.findIndex((origin) => origin.sessionId === options.sessionId)
      : 0
  const resolvedIndex = targetIndex >= 0 ? targetIndex : 0
  const nextOrigins = currentOrigins.filter((_, index) => index !== resolvedIndex)

  if (nextOrigins.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return {
    ...originMap,
    [key]: nextOrigins,
  }
}

export function appendMakeupOrigin(originMap: MakeupOriginMap, key: string, originDate: string, slotNumber?: number | null) {
  const nextDates = originMap[key] ?? []
  // 時限を持たせるのは「削除(抑制)」など時限が特定できる操作だけ。時限なしは同じ日付の全 origin を指す
  // ワイルドカードとして扱われる（makeupStock.ts の resolveEffectiveMakeupOriginDates）。
  const nextOrigin = slotNumber ? { dateKey: originDate, slotNumber } : { dateKey: originDate }
  return {
    ...originMap,
    [key]: [...nextDates, nextOrigin].sort((left, right) => left.dateKey.localeCompare(right.dateKey)),
  }
}

// 1件だけ外す。**外すのは「積んだときと同じ形の origin」**（2026-09-20・INV-06 レビュー指摘）。
// ★同じ日付に「時限つき」と「時限なし」の origin が併存しうる（同じ日に2コマある生徒・削除抑制は時限つき・
//   休日設定の配置ぶんは時限なし）。素朴に「同じ日付の先頭」を外すと、残すべき別コマの origin を誤って外して
//   件数は合うのに**照合先が入れ替わる**（時限なしはその日の全 origin を指すワイルドカードなので、以後の
//   消化判定がずれて残数が狂う）。積んだときの形＝`appendMakeupOrigin` に渡した slotNumber を鏡にして外す:
//   時限つきで積んだら「同じ時限 → 時限なし → 同日の先頭」、時限なしで積んだら「時限なし → 同日の先頭」。
// ★export は検証のため(欠席解除 handleClearStudentStatus など、巨大コンポーネント内の呼び出しは
//   描画テストできないので、この関数自体の挙動を回帰テストで固定する)。
export function removeMakeupOrigin(originMap: MakeupOriginMap, key: string, originDate: string, originSlotNumber?: number | null) {
  const currentDates = originMap[key] ?? []
  const indexOf = (predicate: (entry: ManualMakeupOrigin) => boolean) => currentDates.findIndex(predicate)
  let targetIndex = originSlotNumber != null
    ? indexOf((entry) => entry.dateKey === originDate && entry.slotNumber === originSlotNumber)
    : -1
  if (targetIndex < 0) targetIndex = indexOf((entry) => entry.dateKey === originDate && entry.slotNumber == null)
  if (targetIndex < 0) targetIndex = indexOf((entry) => entry.dateKey === originDate)
  if (targetIndex < 0) return originMap

  const nextDates = currentDates.filter((_, index) => index !== targetIndex)
  if (nextDates.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return {
    ...originMap,
    [key]: nextDates,
  }
}

// INV-06（2026-07-31・順序方式）: 「休み」「未消化振替へ戻す(格納)」は、その元コマ日の**抑制を解除**する。
// 削除（×／コマ削除）は抑制を積む。＝**後にやった操作が勝つ**。これで
//   削除 → コマを足し直す → 休み ⇒ 未消化振替に入る（足し直して休んだ＝振替が必要という意思表示）
//   休み → ×で消す        ⇒ 消えたまま（意図的な削除を尊重する）
// の両方が、操作の順番だけで説明できる。日付単位で全件外す（同じ日の抑制が複数積まれていても解除する）。
export function clearMakeupOrigins(originMap: MakeupOriginMap, key: string, originDate: string, slotNumber?: number | null) {
  // 時限まで分かるときは「同じ日付 かつ（時限なし＝旧データ or 同じ時限）」だけを外す。
  // 同じ日の別コマ（例: 数4限を削除済み・数5限を休み）まで巻き込んで解除しない。
  const matches = (entry: ManualMakeupOrigin) => (
    entry.dateKey === originDate && (!slotNumber || !entry.slotNumber || entry.slotNumber === slotNumber)
  )
  const currentDates = originMap[key] ?? []
  if (!currentDates.some(matches)) return originMap

  const nextDates = currentDates.filter((entry) => !matches(entry))
  if (nextDates.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }

  return { ...originMap, [key]: nextDates }
}

export function removeStudentFromDeskLesson(desk: DeskCell, studentIndex: number) {
  if (!desk.lesson) return

  desk.lesson.studentSlots[studentIndex] = null
  if (!desk.lesson.studentSlots[0] && !desk.lesson.studentSlots[1]) {
    desk.lesson = undefined
  }
}

export function setDeskStudentStatus(desk: DeskCell, studentIndex: number, entry: StudentStatusEntry | null) {
  const nextStatusSlots: [StudentStatusEntry | null, StudentStatusEntry | null] = desk.statusSlots
    ? cloneStatusSlots(desk.statusSlots) ?? [null, null]
    : [null, null]
  nextStatusSlots[studentIndex] = entry ? { ...entry } : null
  desk.statusSlots = nextStatusSlots.some((current) => current) ? nextStatusSlots : undefined
}

export function appendLectureStockCount(countMap: LectureStockCountMap, key: string, increment = 1) {
  return {
    ...countMap,
    [key]: (countMap[key] ?? 0) + increment,
  }
}

export function removeLectureStockCount(countMap: LectureStockCountMap, key: string, decrement = 1) {
  const nextCount = (countMap[key] ?? 0) - decrement
  if (nextCount <= 0) {
    const { [key]: _removed, ...rest } = countMap
    return rest
  }

  return {
    ...countMap,
    [key]: nextCount,
  }
}

// spec-lecture-stock / INV-06: 欠席解除(handleClearStudentStatus)で、欠席化のとき未消化へ戻した1回分を
// 「盤面へ再配置し直す」ぶんだけ再消化する（消化を1回積み直す）。
// ★消してはならないガード（回帰源）:
//   manualLectureStockCounts は「負=消化」を記録するデルタ台帳。ここで removeLectureStockCount を使うと
//   「結果が0以下でキーごと削除」され、盤面に配置済みでも消化記録が消えて未消化に再出現する（二重計上）。
//   実害: 緑が丘 生徒A の夏期講習・数学で配置済み4コマが未消化4回として幽霊表示（2026-07-17 実発生）。
//   handleMarkStudentAbsent の戻し appendLectureStockCount(+1) と対称に -1 を積むこと
//   （removeLecturePendingItemFromStockState の session 枝と同じ規約）。origin は該当1件だけ取り除く。
// ⚠️ テンプレ上書き(handleSaveRegularLessonTemplate 分岐C)には使わない。あちらは範囲一掃＋均衡復元で
//   意味が異なり、-1 の純減を積むと逆に未消化が過少計上になる（同ハンドラのコメント参照）。
// INV-06 / spec-makeup-stock §B-3（2026-07-31 オーナー確定・例外を作らない）:
// 「休み」にした講習コマを未消化講習へ戻すか。**手動追加(specialStockSource='manual')でも戻す。**
// 日程表の実績カウントは手動追加を除外しない（希望数側も +1 の調整が入る）ので、休みで実績から
// 外れた分を在庫へ戻さないと 希望1・実績0 のまま1コマが宙に浮く。
// 講習期間(specialSessionId)は手動追加時も必須入力なので通常は常に真。旧データで欠けている場合だけ
// 対象外にする（未消化講習は講習期間ごとに並ぶため、期間が無いと戻し先の行が決まらない）。
// ★休み側と休み解除側で必ず同じ判定を使う（片方だけ広げると解除後に在庫が残って誤増する）。
export function shouldReturnLectureStockOnAbsence(entry: { lessonType?: string | null; specialSessionId?: string; specialStockSource?: string }) {
  // ★specialStockSource（session / manual）は見ない。見た瞬間に「手動追加だけ戻らない」例外が復活する。
  return entry.lessonType === 'special' && Boolean(entry.specialSessionId)
}

export function reconsumeSessionLectureStock(params: {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  stockKey: string
  origin?: {
    sessionId?: string
    originDateKey?: string
    originSlotNumber?: number
  }
}) {
  return {
    nextManualLectureStockCounts: appendLectureStockCount(params.manualLectureStockCounts, params.stockKey, -1),
    nextManualLectureStockOrigins: removeManualLectureStockOrigin(params.manualLectureStockOrigins, params.stockKey, params.origin),
  }
}

// spec-lecture-stock / INV-06: 盤面コマ(session講習)の在庫キーに使う生徒識別子を解決する。
// 配置(consume)は提出データの studentId(=studentInputs のキー)で -1 し、配置コマの managedStudentId に
// その studentId を焼き込む。よって在庫を戻す/相殺する側も **managedStudentId を最優先**で使うのが正
// （提出希望数 buildLectureStockEntries も同じ studentId でキーする＝これが正準キー）。
// ★名前逆引き(managedStudentByAnyName.get(name))だけに頼ると、配置後に基本データで**改名**された生徒で
// 逆引きが外れ `name:表示名` に落ち、配置(-1)と戻し(+1)のキーがズレて残数が壊れる。managedStudentId は
// 改名に影響されない安定キーなので先に見る。未管理(name:)配置では managedStudentId が無く従来どおり名前解決。
export function resolveLectureStockStudentKey(
  entry: { managedStudentId?: string; name: string },
  managedStudentByAnyName: Map<string, StudentRow>,
  resolveDisplayName: (name: string) => string,
): string {
  return entry.managedStudentId
    ?? managedStudentByAnyName.get(entry.name)?.id
    ?? `name:${resolveDisplayName(entry.name)}`
}

export type HolidayStockLedgers = {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  manualMakeupAdjustments: MakeupOriginMap
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
}

// INV-06(Issue #57): **出欠記録(statusSlots)を破棄・上書きする操作**が、消える前に「振替コマの記録」を
// 台帳へ確定(materialize)する唯一の共通関数。休日設定・全コマ削除(reconcileHolidayDeskStockReturns)と、
// 生徒移動での上書き(computeStudentMove の moved マーカー)・出欠付与の上書き(handleMarkStudent*)が共有する。
// 判定は resolveMakeupStatusOriginToMaterialize へ委譲(在庫由来=積まない・再浮上に任せる/移動由来=振替元日で積む/
// moved・holiday・手動追加の出席等=対象外)。同じ元コマを指す記録が複数あっても台帳へは1件だけ確定する
// (時限不明はワイルドカード＝過大計上しない側に倒す)。
export function materializeDisplacedStatusEntryIntoLedgers(params: {
  statusEntry: StudentStatusEntry
  manualMakeupAdjustments: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  ledgerOriginDatesByKey: Record<string, string[]>
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
// 戻り値の `stockKey` / `origin` / `fallbackAdded` は**この関数が実際に積んだもの**(2026-09-20)。
// 休日設定はこれを `holiday` 記録の控えへ焼き込み、休日解除の巻き戻しと1:1で対応させる。
}): {
  manualMakeupAdjustments: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  materialized: boolean
  stockKey: string
  origin: { dateKey: string; slotNumber: number | null } | null
  fallbackAdded: boolean
} {
  const { statusEntry, ledgerOriginDatesByKey, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  let { manualMakeupAdjustments, fallbackMakeupStudents } = params
  if (statusEntry.lessonType !== 'makeup' || !statusEntry.makeupSourceDate) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey: '', origin: null, fallbackAdded: false }
  }
  const stockKey = buildMakeupStockKey(resolveStockId(statusEntry as unknown as StudentEntry), statusEntry.subject)
  const materializedOrigin = resolveMakeupStatusOriginToMaterialize({
    statusEntry,
    ledgerOriginDates: ledgerOriginDatesByKey[stockKey] ?? [],
  })
  if (!materializedOrigin) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey, origin: null, fallbackAdded: false }
  }
  const alreadyMaterialized = (manualMakeupAdjustments[stockKey] ?? []).some((origin) => (
    origin.dateKey === materializedOrigin.dateKey
    && (origin.slotNumber == null || materializedOrigin.slotNumber == null || origin.slotNumber === materializedOrigin.slotNumber)
  ))
  if (alreadyMaterialized) {
    return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: false, stockKey, origin: null, fallbackAdded: false }
  }
  manualMakeupAdjustments = appendMakeupOrigin(manualMakeupAdjustments, stockKey, materializedOrigin.dateKey, materializedOrigin.slotNumber)
  const fallbackAdded = !managedStudentByAnyName.get(statusEntry.name) && !fallbackMakeupStudents[stockKey]
  if (!managedStudentByAnyName.get(statusEntry.name)) {
    fallbackMakeupStudents = {
      ...fallbackMakeupStudents,
      [stockKey]: { studentName: statusEntry.name, displayName: resolveDisplayName(statusEntry.name), subject: statusEntry.subject },
    }
  }
  return { manualMakeupAdjustments, fallbackMakeupStudents, materialized: true, stockKey, origin: materializedOrigin, fallbackAdded }
}

// 休日化で「まだ在庫会計されていない1コマ」を未消化在庫へ戻す status（出欠記録）の集合。
// - **戻す**: attended / absent-no-makeup … mark 時に在庫を一切触っていない（session講習は消化 -1 のまま・
//   通常も振替 origin 未追加）。休日で授業が消えるので在庫へ戻さないと消化が孤児化＝過少計上（INV-06 違反）。
// - **戻さない**: absent … mark-absent が既に +1/振替 origin を積み済み（再度戻すと二重計上＝Issue #49）。
//   moved … 消化(-1)/振替は移動「先」のコマが保持（元の moved マーカーは会計を持たない）。
//   holiday … 休日設定で作った**表示専用**の記録（既に在庫へ返し終えた印）。再度戻すと二重計上。
// ※この集合は handleMarkStudent* 各ハンドラの在庫会計と1:1で対応する。ハンドラ側の会計を変えたらここも見直す。
const HOLIDAY_STOCK_RETURNABLE_STATUSES: ReadonlySet<StudentStatusKind> = new Set(['attended', 'absent-no-makeup'])

// 休日設定で「在庫へ返した＝会計を持たなくなった」出欠記録を、表示専用の holiday へ変換する集合。
// ★`HOLIDAY_STOCK_RETURNABLE_STATUSES` と**同じ集合であることが仕様**（在庫へ返した記録＝もう会計を
//   持たない記録＝表示専用にしてよい記録）。片方だけ足すと「在庫は返したのに会計つき記録が残る」
//   （＝二重計上）か「会計を持つ記録を表示専用にしてしまう」（＝在庫が消える）のどちらかになる。
export const HOLIDAY_RECORD_CONVERTED_STATUSES: ReadonlySet<StudentStatusKind> = HOLIDAY_STOCK_RETURNABLE_STATUSES

// spec-lecture-stock / INV-06 (Issue #49): ある日を休日にするときの、机1つ分の「未消化在庫へ戻す」会計。
// - **studentSlots(未出欠の配置授業)** = 授業が消えるので必ず在庫へ戻す（session講習=+1/通常=振替 origin）。
// - **statusSlots(出欠済み)** = status ごとに在庫会計済みか否かが異なる（上記 HOLIDAY_STOCK_RETURNABLE_STATUSES）。
//     absent/moved は会計済みなので触らない（二重計上防止）。attended/absent-no-makeup は未会計なので戻す
//     （戻さないと消化 -1 が孤児化＝過少計上。commit 0260430 の正しい部分）。
// 机の破棄(lesson/statusSlots クリア)は呼び出し側が行う（この関数は台帳更新と件数だけを返す純関数）。
export function reconcileHolidayDeskStockReturns(params: {
  desk: DeskCell
  cellDateKey: string
  cellSlotNumber: number
  ledgers: HolidayStockLedgers
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /**
   * 在庫キーごとの台帳 origin（`collectMakeupOriginDatesByKey`）。休みにした振替コマを台帳へ確定させるとき、
   * 既に台帳にある（＝在庫由来で外れれば再浮上する）ものを二重に積まないための判定に使う。
   * ⚠️ **必ず `includeAbsentMakeupOrigins: false` の版を渡す**（算出で復元した自分自身を見て確定を取りやめないため）。
   * 省略不可にしてあるのは、新しい呼び出し側が黙って `{}` を渡して誤増するのを防ぐため。
   */
  ledgerOriginDatesByKey: Record<string, string[]>
  /**
   * 通常授業（`regular`／体験・増コマ）も在庫へ返すか。
   * - `true`（既定・**休日設定**）… その日は授業ができなくなるので、教室都合として全部返す。
   * - `false`（**その日の生徒を全コマ削除**）… 通常授業は「予定そのものを取り消す」扱いで返さず、
   *   呼び出し側が日程表の希望回数を −1 する。在庫から出したコマ（振替・講習）だけ返す。
   */
  includeRegularLessons?: boolean
  /**
   * 手動追加（`manualAdded`）の通常・増コマ・振替、および手動追加の講習（`specialStockSource:'manual'`）も
   * 在庫へ返すか（spec-makeup-stock §B-2-2b 表・§B-3・§B-4 / INV-06 / Issue #73・オーナー確定 2026-10-07）。
   * - `true`（**休日設定**）… §B-3「休み」と同根拠で返す。日程表の実績カウントは `manualAdded` を除外しないので、
   *   休日で盤面から消えた分を返さないと 1 コマ消える（日大前校 2026-10-07: 曜日変更を「旧曜日を削除＋新曜日に手動追加」で
   *   運用していた生徒が、新曜日の休日設定で未消化振替へ入らなかった）。
   * - `false`（既定・**全コマ削除／丸ごと振替の振替先処分／テンプレ保留の採用**）… 従来どおり返さない
   *   （通常授業すら返さない操作なので手動追加も返さず、希望回数 −1 の挙動も不変。2026-08-02 オーナー確定）。
   * ★既定を `true` にしてはいけない。全コマ削除経路は `returnedEntryIds` に入らないことを前提に希望回数を −1 している。
   */
  includeManualAddedLessons?: boolean
  /**
   * 配置(studentSlots)の**在庫由来の振替**(台帳に振替元日がある・手動追加でない)を台帳へ積まず、控えを 'none' にするか
   * （Issue #86・INV-06・2026-11-11・spec-makeup-stock §B-2-2c）。判定は格納の権威関数 resolveStoreMakeupOriginDate（出欠記録の側の
   * resolveMakeupStatusOriginToMaterialize と同じ ledgerOriginsIncludeDate）。在庫由来の振替は盤面から外れれば台帳の振替元が自動で再浮上するので、
   * 積むと同じ振替元が 2 つになり、保存 → 読み込み直し（normalizeMakeupOriginMapKeys が 1 つに畳む）のあとの休日解除が控えどおり 1 つ外して振替元が消えていた。
   * - `true`（**休日設定**だけ）… 積まない・控え 'none'（解除は 'none' の在庫由来の振替を別日のコマまで検査して席へ戻す・台帳は触らない）。
   * - `false`（既定・全コマ削除／丸ごと振替の振替先処分／テンプレ保留の採用）… 従来どおり積む（重なりは未消化の計算で畳まれ残は正しい・巻き戻す操作も無い＝挙動を変えない）。
   */
  skipLedgerBackedMakeupPlacements?: boolean
}): {
  ledgers: HolidayStockLedgers
  movedStudentCount: number
  returnedEntryIds: string[]
  /**
   * 休日解除(逆操作)のための控え(2026-09-20・INV-06)。席 index ごとに「この席の配置授業 / 既存の出欠記録で
   * 何を在庫へ返したか」を返す。`convertHolidayDeskEntriesToRecords` が作る `holiday` 記録へそのまま焼き込む
   * （＝解除側は控えだけを見て巻き戻す＝設定と厳密に対称）。
   * ★2つに分かれているのは、同じ席に「配置授業」と「既存の出欠記録」が同居しうるため
   *   （記録変換は既存記録を優先する＝そのとき残る記録の控えは `statusStamps` 側）。
   */
  stockReturnStamps: {
    placementStamps: Array<HolidayStockReturnStamp | undefined>
    statusStamps: Array<HolidayStockReturnStamp | undefined>
  }
} {
  const { desk, cellDateKey, cellSlotNumber, managedStudentByAnyName, resolveDisplayName, resolveStockId, ledgerOriginDatesByKey, includeRegularLessons = true, includeManualAddedLessons = false, skipLedgerBackedMakeupPlacements = false } = params
  let { manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, fallbackLectureStockStudents, fallbackMakeupStudents } = params.ledgers
  let movedStudentCount = 0
  const placementStamps: Array<HolidayStockReturnStamp | undefined> = [undefined, undefined]
  const statusStamps: Array<HolidayStockReturnStamp | undefined> = [undefined, undefined]
  // 在庫へ返した記録の id。呼び出し側が「返したものは希望回数を減らさない」を判定するのに使う
  // （返す＝別日にやる／返さない＝もうやらない、の組み合わせを崩さないため）。
  const returnedEntryIds: string[] = []

  // 1コマ分（session講習=+1 / 通常(非manual)=振替 origin）を在庫へ戻す共通処理。
  // makeupOriginDateKey は studentSlots と statusSlots で従来から異なる（前者=元の通常授業日、後者=当日）。
  // ★手動追加（manualAdded / specialStockSource:'manual'）は `includeManualAddedLessons` が true のとき（休日設定）だけ返す
  //   （2026-10-07 オーナー確定・Issue #73・INV-06。§B-3「休み」と同根拠＝実績カウントは manualAdded を含む）。
  //   false（全コマ削除・丸ごと振替・テンプレ保留の採用）では従来どおり返さない＝returnedEntryIds にも入れない。
  const returnEntryToStock = (
    entry: Pick<StudentEntry, 'id' | 'name' | 'subject' | 'lessonType' | 'managedStudentId' | 'specialStockSource' | 'specialSessionId' | 'makeupSourceDate' | 'makeupSourceLabel' | 'manualAdded' | 'editedToMakeup'>,
    makeupOriginDateKey: string,
    /** 手動追加を返すときだけ使う origin の時限（テンプレ由来の通常授業は従来どおり時限なしで積む・下記 M-1）。 */
    makeupOriginSlotNumber: number | null,
  ): HolidayStockReturnStamp => {
    movedStudentCount += 1
    if (entry.lessonType === 'special') {
      // 手動追加の講習は §B-4（休み）と同じ権威関数 shouldReturnLectureStockOnAbsence（講習期間の有無だけで判定・specialStockSource を
      // 見ない）で同じ返却経路へ通す（期間が無い旧データは戻し先の行が決まらないので対象外）。判定を書き直して分散させない（regression-reviewer L-1）。
      if (entry.specialStockSource === 'session' || (includeManualAddedLessons && shouldReturnLectureStockOnAbsence(entry))) {
        returnedEntryIds.push(entry.id) // 実際に在庫へ返したものだけ記録する（手動追加の講習は休日設定のときだけ返る）
        const lectureStockKey = buildLectureStockKey(
          resolveLectureStockStudentKey(entry, managedStudentByAnyName, resolveDisplayName),
          entry.subject,
          entry.specialSessionId,
        )
        manualLectureStockCounts = appendLectureStockCount(manualLectureStockCounts, lectureStockKey)
        manualLectureStockOrigins = appendManualLectureStockOrigin(manualLectureStockOrigins, lectureStockKey, {
          displayName: resolveDisplayName(entry.name),
          sessionId: entry.specialSessionId,
          originDateKey: entry.makeupSourceDate ?? cellDateKey,
          originSlotNumber: parseOriginSlotNumber(entry.makeupSourceLabel) ?? cellSlotNumber,
        })
        // fallback は key が `name:` に落ちたときだけ必要（managedStudentId 解決時は roster から表示名を引ける）
        const lectureFallbackAdded = !entry.managedStudentId && !managedStudentByAnyName.get(entry.name) && !params.ledgers.fallbackLectureStockStudents[lectureStockKey]
        if (!entry.managedStudentId && !managedStudentByAnyName.get(entry.name)) {
          fallbackLectureStockStudents = {
            ...fallbackLectureStockStudents,
            [lectureStockKey]: { displayName: resolveDisplayName(entry.name), subject: entry.subject },
          }
        }
        return {
          kind: 'lecture',
          originDateKey: entry.makeupSourceDate ?? cellDateKey,
          originSlotNumber: parseOriginSlotNumber(entry.makeupSourceLabel) ?? cellSlotNumber,
          fallbackAdded: lectureFallbackAdded,
        }
      }
      return { kind: 'none' } // 手動追加の講習（休日設定以外）／講習期間の無い旧データは在庫を消費していない＝返す先が無い
    }
    if (entry.lessonType === 'trial') {
      return { kind: 'none' } // 体験は振替の概念が無い（休みボタンも無い）＝休日設定で手動追加を返すときも対象外（§B-2-2b）
    }
    // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)も在庫を消費していないので、手動追加と同じく
    // 休日設定以外(全コマ削除・丸ごと振替の振替先処分・テンプレ保留の採用)では返さない＝returnedEntryIds に入れず、呼び出し側が回数 −1 する
    // (元は通常授業なので通常授業と同じ結果)。休日設定では返す。origin は時限なし(テンプレ由来＝自動 origin と畳まれる・下の M-1)。
    if ((!entry.manualAdded && !isStockNeutralEditedMakeup(entry)) || includeManualAddedLessons) {
      returnedEntryIds.push(entry.id) // 手動追加は在庫を消費していないので休日設定以外では返さない＝ここに入れない
      const stockKey = buildMakeupStockKey(resolveStockId(entry as StudentEntry), entry.subject)
      // ★手動追加は**時限つき**で積む（2026-10-07 regression-reviewer M-1・origin の同一性は日付＋時限＝2026-07-31 オーナー確定）。
      //   時限なしの origin は resolveEffectiveMakeupOriginDates で (1) Set により同じ日の 2 件が 1 件に畳まれ、(2) 同じ日付に時限つき origin
      //   （テンプレ授業の自動 origin `D#限`）があると「同一コマの重複表現」として落とされる。手動追加には自動 origin が無いので、時限なしで
      //   積むと、同じ日に同じ科目のテンプレ授業がある生徒や同じ日に 2 コマ手動追加した生徒で返りが 1 件に減る（#73 と同じ「入らない」の再発）。
      //   テンプレ由来の通常授業は従来どおり時限なし（自動 origin と畳まれるのが仕様・§B-2-2b 表の 1 行目）。ここは変えない。
      const manualOriginSlotNumber = entry.manualAdded ? makeupOriginSlotNumber : null
      manualMakeupAdjustments = appendMakeupOrigin(manualMakeupAdjustments, stockKey, makeupOriginDateKey, manualOriginSlotNumber)
      const makeupFallbackAdded = !managedStudentByAnyName.get(entry.name) && !params.ledgers.fallbackMakeupStudents[stockKey]
      if (!managedStudentByAnyName.get(entry.name)) {
        fallbackMakeupStudents = {
          ...fallbackMakeupStudents,
          [stockKey]: { studentName: entry.name, displayName: resolveDisplayName(entry.name), subject: entry.subject },
        }
      }
      return manualOriginSlotNumber != null
        ? { kind: 'makeup', originDateKey: makeupOriginDateKey, originSlotNumber: manualOriginSlotNumber, fallbackAdded: makeupFallbackAdded }
        : { kind: 'makeup', originDateKey: makeupOriginDateKey, fallbackAdded: makeupFallbackAdded }
    }
    return { kind: 'none' } // 手動追加(体験・手置き)は在庫を経由していない（休日設定では手置きも上の経路で返る・体験は常にここ）
  }

  const studentSlots = desk.lesson?.studentSlots ?? []
  for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
    const student = studentSlots[studentIndex]
    if (!student) continue
    // 在庫から出したコマ（振替・ストック由来の講習）は常に返す。通常・体験・増コマは呼び出し側の方針に従う。
    const isStockBackedLesson = student.lessonType === 'makeup' || student.lessonType === 'special'
    if (!includeRegularLessons && !isStockBackedLesson) continue
    // Issue #86（INV-06・休日設定だけ）: 在庫由来の振替（台帳に振替元日がある・手動追加でない）は積まない＝再浮上に任せ、控えは 'none'
    //   （出欠記録の側の「在庫由来は積まない」と同じ扱い）。件数・returnedEntryIds は従来どおり数える（再浮上で在庫へ戻っている）。
    //   移動由来（台帳に振替元が無い）は resolveStoreMakeupOriginDate が日付を返すので従来どおり下の returnEntryToStock で積む。
    if (
      skipLedgerBackedMakeupPlacements
      && student.lessonType === 'makeup'
      && !student.manualAdded
      && resolveStoreMakeupOriginDate({
        student,
        cellDateKey,
        ledgerOriginDates: ledgerOriginDatesByKey[buildMakeupStockKey(resolveStockId(student), student.subject)] ?? [],
      }) === null
    ) {
      movedStudentCount += 1
      returnedEntryIds.push(student.id)
      placementStamps[studentIndex] = { kind: 'none' }
      continue
    }
    placementStamps[studentIndex] = returnEntryToStock(student, resolveOriginalRegularDate(student, cellDateKey), resolveOriginalRegularSlotNumber(student, cellSlotNumber))
  }

  const statusSlots = desk.statusSlots ?? []
  for (let studentIndex = 0; studentIndex < statusSlots.length; studentIndex += 1) {
    const statusEntry = statusSlots[studentIndex]
    if (!statusEntry) continue
    // INV-06（2026-08-01 下流監査 → 2026-08-02 対称性監査で出席済み・振無休へ拡張）:
    // この操作は出欠記録ごと破棄する。**振替コマの出欠記録は、状態を問わず「振替元日」で会計**し、
    // 在庫由来（台帳に origin がある）なら積まない＝再浮上に任せる（resolveMakeupStatusOriginToMaterialize）。
    // 当日で積む従来の扱いだと、在庫由来は再浮上と合わせて二重計上、移動由来は同じ日の別 origin に
    // 吸収されて消える、という**由来による食い違い**が出る（実測: 出席済みで 在庫由来=残2／移動由来=残1）。
    if (statusEntry.lessonType === 'makeup' && statusEntry.makeupSourceDate) {
      // 確定処理は共通関数へ委譲(Issue #57 で移動・出欠付与の上書き経路と一本化。挙動不変)。
      const materializedResult = materializeDisplacedStatusEntryIntoLedgers({
        statusEntry,
        manualMakeupAdjustments,
        fallbackMakeupStudents,
        ledgerOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
      manualMakeupAdjustments = materializedResult.manualMakeupAdjustments
      fallbackMakeupStudents = materializedResult.fallbackMakeupStudents
      if (!materializedResult.materialized) {
        // ★手動追加の振替（手動追加の通常を別日へ動かした形など）の出席・振無休は materialize 対象外（在庫を経由していない）だが、
        //   休日設定（includeManualAddedLessons）では配置の手動追加と同じく §B-3 と同根拠で返す（regression-reviewer M-2・2026-10-07）。
        //   振替元日＋時限で積む（配置の規則と同じ）。absent は mark-absent が算出 origin で返し済み／moved は移動先が会計を持つので対象外。
        if (includeManualAddedLessons && statusEntry.manualAdded && HOLIDAY_STOCK_RETURNABLE_STATUSES.has(statusEntry.status)) {
          statusStamps[studentIndex] = returnEntryToStock(statusEntry, statusEntry.makeupSourceDate, parseOriginSlotNumber(statusEntry.makeupSourceLabel))
          continue
        }
        // 在庫由来（再浮上に任せる）／移動マーカー／手動追加の出席・振無休（休日設定以外）／確定済み。
        // ★在庫由来は「配置が消える＝台帳 origin が自動で再浮上」で返却が済むので、控えは 'none'
        //   （解除で席へ戻せば自動で再消化される＝台帳を触ってはいけない）。
        statusStamps[studentIndex] = { kind: 'none' }
        continue
      }
      movedStudentCount += 1
      returnedEntryIds.push(statusEntry.id)
      statusStamps[studentIndex] = {
        kind: 'makeup',
        originDateKey: materializedResult.origin?.dateKey,
        originSlotNumber: materializedResult.origin?.slotNumber ?? undefined,
        fallbackAdded: materializedResult.fallbackAdded,
      }
      continue
    }
    if (!HOLIDAY_STOCK_RETURNABLE_STATUSES.has(statusEntry.status)) continue // absent/moved は会計済みなので触らない
    if (!includeRegularLessons && statusEntry.lessonType !== 'special') continue // 全コマ削除では通常・体験・増コマを返さない
    statusStamps[studentIndex] = returnEntryToStock(statusEntry, cellDateKey, cellSlotNumber)
  }

  return {
    ledgers: { manualLectureStockCounts, manualLectureStockOrigins, manualMakeupAdjustments, fallbackLectureStockStudents, fallbackMakeupStudents },
    movedStudentCount,
    returnedEntryIds,
    stockReturnStamps: { placementStamps, statusStamps },
  }
}

export function appendSuppressedRegularLessonOccurrence(occurrences: string[], occurrenceKey: string) {
  return occurrences.includes(occurrenceKey) ? occurrences : [...occurrences, occurrenceKey]
}

export function removeSuppressedRegularLessonOccurrence(occurrences: string[], occurrenceKey: string) {
  return occurrences.filter((current) => current !== occurrenceKey)
}

// 権威関数 resolveSuppressedRegularLessonOccurrenceKeys の戻り値（0〜2 本）をまとめて積む／外す。キーが無ければ同じ配列を返す。
export function appendSuppressedRegularLessonOccurrences(occurrences: string[], occurrenceKeys: readonly string[]) {
  return occurrenceKeys.reduce((current, key) => appendSuppressedRegularLessonOccurrence(current, key), occurrences)
}

export function removeSuppressedRegularLessonOccurrences(occurrences: string[], occurrenceKeys: readonly string[]) {
  if (occurrenceKeys.length === 0) return occurrences
  const removing = new Set(occurrenceKeys)
  return occurrences.filter((current) => !removing.has(current))
}

export function cloneScheduleCountAdjustments(adjustments: ScheduleCountAdjustmentEntry[] = []) {
  return adjustments.map((entry) => ({ ...entry }))
}

function appendScheduleCountAdjustment(adjustments: ScheduleCountAdjustmentEntry[], nextEntry: ScheduleCountAdjustmentEntry) {
  const studentKey = nextEntry.studentKey.trim()
  const subject = nextEntry.subject.trim()
  const dateKey = nextEntry.dateKey.trim()
  const delta = Number.isFinite(Number(nextEntry.delta)) ? Math.trunc(Number(nextEntry.delta)) : 0

  if (!studentKey || !subject || !dateKey || delta === 0) return cloneScheduleCountAdjustments(adjustments)

  const nextAdjustments = cloneScheduleCountAdjustments(adjustments)
  const existingIndex = nextAdjustments.findIndex((entry) => (
    entry.studentKey === studentKey
    && entry.subject === subject
    && entry.countKind === nextEntry.countKind
    && entry.dateKey === dateKey
  ))

  if (existingIndex < 0) {
    nextAdjustments.push({
      studentKey,
      subject,
      countKind: nextEntry.countKind,
      dateKey,
      delta,
    })
  } else {
    const updatedDelta = nextAdjustments[existingIndex]!.delta + delta
    if (updatedDelta === 0) {
      nextAdjustments.splice(existingIndex, 1)
    } else {
      nextAdjustments[existingIndex] = {
        ...nextAdjustments[existingIndex]!,
        delta: updatedDelta,
      }
    }
  }

  return nextAdjustments.sort((left, right) => (
    left.studentKey.localeCompare(right.studentKey, 'ja')
    || left.dateKey.localeCompare(right.dateKey)
    || left.countKind.localeCompare(right.countKind)
    || left.subject.localeCompare(right.subject, 'ja')
  ))
}

export function appendDeletedStudentScheduleCountAdjustment(
  adjustments: ScheduleCountAdjustmentEntry[],
  student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'lessonType' | 'manualAdded'> & { studentId?: string },
  dateKey: string,
  managedStudentIdOverride?: string,
) {
  if (student.manualAdded) return adjustments
  return appendScheduleCountAdjustment(adjustments, {
    studentKey: (managedStudentIdOverride ?? student.managedStudentId ?? student.studentId ?? student.name).trim(),
    subject: student.subject,
    countKind: student.lessonType === 'special' ? 'special' : 'regular',
    dateKey,
    delta: -1,
  })
}

/**
 * 単発削除で「講習の希望数」を提出データ側（`subjectSlots`）で減らす対象か。＝在庫由来(session)の講習。
 * 希望数の呼称・正本は `docs/spec-invariants.md` INV-05（回数表示の実配置一致）に従う。
 */
export function isSessionLectureDeletion(student: Pick<StudentEntry, 'lessonType' | 'specialStockSource'>) {
  return student.lessonType === 'special' && student.specialStockSource === 'session'
}

/**
 * 単発削除の希望数会計。生徒日程表の講習「希望数」を減らす正本は 2 系統ある。
 *  - 在庫由来(session)の講習 … 正本＝提出データ `subjectSlots`（`decrementSubjectSlots: true` を返す）
 *  - それ以外 … 正本＝表示調整 `scheduleCountAdjustments`（`nextAdjustments` に −1 を積んで返す）
 *
 * ★**2つの帳簿の行き先をこの1関数だけで決める**。呼び出し側は戻り値を配るだけにし、
 *   「どちらを減らすか」を各所で独立に判定しない。両方積むと 1 回の削除で希望数が 2 減り、
 *   削除しただけで「希望数と一致していません！」が逆向きに出る（v1.5.468 で修正した本丸のバグ）。
 *   `74c830d` は subjectSlots −1 を足したときに旧経路の −1 を外し忘れて同じ事故を起こした。
 *   戻り値を分解して片方だけ別経路から取り直すと、その事故がそのまま再発する。
 */
export function resolveDeletedStudentCountAccounting(
  adjustments: ScheduleCountAdjustmentEntry[],
  student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject' | 'lessonType' | 'manualAdded' | 'specialStockSource'> & { studentId?: string },
  dateKey: string,
): { nextAdjustments: ScheduleCountAdjustmentEntry[]; decrementSubjectSlots: boolean } {
  if (isSessionLectureDeletion(student)) {
    return { nextAdjustments: adjustments, decrementSubjectSlots: true }
  }
  return {
    nextAdjustments: appendDeletedStudentScheduleCountAdjustment(adjustments, student, dateKey),
    decrementSubjectSlots: false,
  }
}

export function buildStudentWarningLocationKey(cellId: string, deskIndex: number, studentIndex: number) {
  return `${cellId}__${deskIndex}__${studentIndex}`
}

export function resolveOriginalRegularDate(student: StudentEntry, fallbackDateKey: string) {
  return student.makeupSourceDate ?? student.sameDayMoveSourceDate ?? fallbackDateKey
}

// resolveOriginalRegularDate の時限版。振替コマは振替元ラベル("7/29(水) 5限")から、
// 通常/増コマはそのコマの時限から取る（同日移動でも時限は移動先＝現在のコマのものを使う）。
function resolveOriginalRegularSlotNumber(student: StudentEntry, fallbackSlotNumber: number) {
  if (student.makeupSourceDate) return parseOriginSlotNumberFromLabel(student.makeupSourceLabel)
  return fallbackSlotNumber
}

/**
 * 盤面の授業 1 コマを未消化振替の origin として扱うときの時限（INV-06・2026-11-07）。「休み」（computeStudentAbsentMark）・休み解除
 * （handleClearStudentStatus・テンプレ上書きの相殺）・格納（handleStoreStudent）・単発削除の抑制（handleDeleteStudent）が**同じ値**を使う
 * （積んだ形で外す＝removeMakeupOrigin の前提・origin の同一性は 日付＋時限＝spec-makeup-stock §2）。
 * - 振替元のあるコマ … 振替元ラベルの時限（resolveOriginalRegularSlotNumber と同じ）。
 * - それ以外（通常・増コマ・振替元のない振替）… 同じ日の中で動かした授業は**元の時限**（sameDayMoveSourceLabel）、動かしていなければそのコマの時限。
 *   全コマ削除の抑制（collectClearedDayMakeupSuppressions）・休日の自動発生（テンプレ行の時限）と同じ時限にそろえる。今の時限で積むと、
 *   後からその日を休日にしたとき自動発生と別の origin に数えて 1 コマが 2 件になる（誤増）。
 * ★以前は時限なし（日付だけ）で積んでいたため、同じ日に同じ科目を 2 コマ休むと resolveEffectiveMakeupOriginDates の Set で 1 件に畳まれていた
 *   （誤減）。時限なしの旧データは従来どおりワイルドカードとして数える（読み替えない）。
 */
export function resolveLessonMakeupOriginSlotNumber(
  student: Pick<StudentEntry, 'makeupSourceDate' | 'makeupSourceLabel' | 'sameDayMoveSourceLabel'>,
  cellSlotNumber: number,
): number | null {
  if (student.makeupSourceDate) return parseOriginSlotNumberFromLabel(student.makeupSourceLabel)
  return parseOriginSlotNumberFromLabel(student.sameDayMoveSourceLabel) ?? cellSlotNumber
}

/**
 * テンプレの通常授業の「テンプレの科目の振替」（休日の自動発生が立つ在庫キー・日付・時限）を決める**唯一の権威関数**（INV-06・2026-11-07）。
 * 科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・抑止キーの権威関数 resolveSuppressedRegularLessonOccurrenceKeys と同じ）。
 * 日付・時限は同じ日の中で動かした授業なら元の時限（sameDayMoveSourceLabel・collectClearedDayMakeupSuppressions と同じ＝テンプレ行の時限）。
 * 通常授業でない・手で足した授業・授業 ID がテンプレの形でないときは null。今の科目との比較はしない（呼び出し側が決める）。
 * 「編集」（applyStudentEdit の通常 → 通常）と、外す操作の ensureTemplateSubjectMakeupSuppression が共有する（片方だけ日付・時限を変えると、積んだ抑止を外せない）。
 */
export function resolveTemplateSubjectMakeupOrigin(
  student: StudentEntry,
  cellDateKey: string,
  cellSlotNumber: number,
  resolveStockId: (student: StudentEntry) => string,
): { templateSubject: string; stockKey: string; dateKey: string; slotNumber: number } | null {
  if (student.lessonType !== 'regular' || student.manualAdded) return null
  const dateKey = student.sameDayMoveSourceDate ?? cellDateKey
  const templateSubject = resolveTemplateLessonSubjectFromId(student, dateKey)
  if (!templateSubject) return null
  return {
    templateSubject,
    stockKey: buildMakeupStockKey(resolveStockId(student), templateSubject),
    dateKey,
    slotNumber: parseOriginSlotNumberFromLabel(student.sameDayMoveSourceLabel) ?? cellSlotNumber,
  }
}

/**
 * 盤面から授業を外す操作（単発削除・格納・休み・その日の生徒を全コマ削除）で、「編集」で科目だけ変えたテンプレの通常授業（授業 ID のテンプレの科目 ≠ 今の科目）なら、
 * **テンプレの科目**×その日×その時限の振替の抑止を 1 件立てる（INV-06・2026-11-07 オーナー指示「直して」・オーナー確定「その時コマ表に入っていた科目で数える」）。
 * 「編集」の通常 → 通常（applyStudentEdit）は 2026-11-07 から同じ抑止を積むが、それより前に科目を変えた授業（抑止の無い保存データ）を編集し直さずに外してから
 * その日を休日にすると、テンプレ行（数）から休日の自動発生が立ち、削除なら 0 のはずが 1、格納・休みなら 国 と 数 の 2 件になっていた（誤増）。
 * ★既にある（編集で積んだ・時限なしの旧い抑止で日付ごと落としている）なら重ねない＝常に 1 件（編集でテンプレの科目へ戻したときに 1 件外せば 0 件に戻る）。
 * ★科目を変えていない授業・手で足した授業・振替は何もしない（従来どおり）。今の科目の抑止・台帳は呼び出し側の従来の会計がそのまま扱う。
 */
export function ensureTemplateSubjectMakeupSuppression(
  suppressedMakeupOrigins: MakeupOriginMap,
  student: StudentEntry,
  cellDateKey: string,
  cellSlotNumber: number,
  resolveStockId: (student: StudentEntry) => string,
): MakeupOriginMap {
  const origin = resolveTemplateSubjectMakeupOrigin(student, cellDateKey, cellSlotNumber, resolveStockId)
  if (!origin || origin.templateSubject === student.subject) return suppressedMakeupOrigins
  const covered = (suppressedMakeupOrigins[origin.stockKey] ?? []).some((entry) => entry.dateKey === origin.dateKey && (!entry.slotNumber || entry.slotNumber === origin.slotNumber))
  if (covered) return suppressedMakeupOrigins
  return appendMakeupOrigin(suppressedMakeupOrigins, origin.stockKey, origin.dateKey, origin.slotNumber)
}

/**
 * 単発削除（盤面の × ・handleDeleteStudent）で積む振替の抑止（純関数・2026-11-07 にハンドラから挙動不変で切り出し）。
 * - 通常授業・編集で振替にした振替元なしの振替 … 元の授業の日付＋時限（resolveDeletedLessonSuppressionOrigin・時限なしの旧データの日は時限なし）。
 *   ＋「編集」で科目だけ変えたテンプレの授業はテンプレの科目の抑止（ensureTemplateSubjectMakeupSuppression・重ねない）。
 * - 振替元のある振替 … 振替元ラベルの時限（requireExactOrigin）。
 * 講習の希望数・回数表は呼び出し側（ハンドラ）が扱う。
 */
export function computeDeletedLessonMakeupSuppressions(params: {
  student: StudentEntry
  cellDateKey: string
  cellSlotNumber: number
  suppressedMakeupOrigins: MakeupOriginMap
  /** 在庫キーごとの有効 origin（collectMakeupOriginDatesByKey・抑制適用後）。 */
  makeupOriginDatesByKey: Record<string, string[]>
  /** 手動台帳の生の行（normalizeMakeupOriginMapKeys(manualMakeupAdjustments, students)・抑制前）。 */
  ledgerOriginsByKey: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { student, cellDateKey, cellSlotNumber, makeupOriginDatesByKey, ledgerOriginsByKey, resolveStockId } = params
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)

  // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)は元が通常授業なので、通常授業と同じく抑止を積む
  // (積まないと、削除した日を後から休日設定したときにテンプレの自動発生が +1 で湧く＝Issue #58 と同型の誤増)。
  if (student.lessonType === 'regular' || isStockNeutralEditedMakeup(student)) {
    const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
    // INV-06（2026-11-07）: 抑制は時限つき（テンプレ上の元の時限＝全コマ削除の抑制と同じ）。時限なしはその日付を丸ごと落とし、
    //   同じ日の別のコマの休み（未消化振替）まで消す。ただし時限なしの旧データがある日は従来どおり時限なし（M-1・resolveDeletedLessonSuppressionOrigin）。
    const suppression = resolveDeletedLessonSuppressionOrigin({
      dateKey: resolveOriginalRegularDate(student, cellDateKey),
      slotNumber: resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
      effectiveOriginTokens: makeupOriginDatesByKey[stockKey] ?? [],
      ledgerOrigins: ledgerOriginsByKey[stockKey] ?? [],
      requireExactOrigin: false,
    })
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, suppression.dateKey, suppression.slotNumber)
    // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を消しても、後の休日設定でテンプレの科目が湧かない。
    nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(nextSuppressedMakeupOrigins, student, cellDateKey, cellSlotNumber, resolveStockId)
  }

  if (student.lessonType === 'makeup' && student.makeupSourceDate) {
    const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
    // INV-06（2026-11-07）: 振替元ラベルの時限で抑制する（同じ日の別のコマの振替元を巻き込まない）。ラベルの無い振替・時限なしの旧データから置いた振替・
    //   ラベルの時限の origin が無い振替は従来どおり時限なし（M-1・resolveDeletedLessonSuppressionOrigin）。
    const suppression = resolveDeletedLessonSuppressionOrigin({
      dateKey: student.makeupSourceDate,
      slotNumber: resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
      effectiveOriginTokens: makeupOriginDatesByKey[stockKey] ?? [],
      ledgerOrigins: ledgerOriginsByKey[stockKey] ?? [],
      requireExactOrigin: true,
    })
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, suppression.dateKey, suppression.slotNumber)
  }
  return nextSuppressedMakeupOrigins
}

/**
 * 格納（未消化振替へ戻す・handleStoreStudent の講習以外）の台帳と抑止（純関数・2026-11-07 にハンドラから挙動不変で切り出し）。
 * 台帳 … 在庫由来の振替は台帳の origin が再浮上するので積まない／台帳に origin が無い「移動しただけの振替コマ」・通常授業は元の授業の日付＋時限で積む。
 * 抑止 … 格納は「未消化振替へ戻す」意思表示なので、同じ日付＋時限の今の科目の抑制を解除する（順序方式）。
 *   ＋「編集」で科目だけ変えたテンプレの授業はテンプレの科目の抑止を立てる（ensureTemplateSubjectMakeupSuppression・未消化は格納した科目の 1 件だけ）。
 */
export function computeStoredLessonMakeupLedgers(params: {
  student: StudentEntry
  cellDateKey: string
  cellSlotNumber: number
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  /** 在庫キーごとの有効 origin（collectMakeupOriginDatesByKey）。 */
  makeupOriginDatesByKey: Record<string, string[]>
  resolveStockId: (student: StudentEntry) => string
}): { stockKey: string; storeOriginDate: string | null; nextManualMakeupAdjustments: MakeupOriginMap; nextSuppressedMakeupOrigins: MakeupOriginMap } {
  const { student, cellDateKey, cellSlotNumber, manualMakeupAdjustments, suppressedMakeupOrigins, makeupOriginDatesByKey, resolveStockId } = params
  const stockKey = buildMakeupStockKey(resolveStockId(student), student.subject)
  // INV-06: 在庫由来の振替は台帳の origin が再浮上するので積まない／台帳に origin が無い
  // 「移動しただけの振替コマ」は盤面が唯一の記録なので積む（外した瞬間の消滅を防ぐ）。
  const storeOriginDate = resolveStoreMakeupOriginDate({
    student,
    cellDateKey,
    ledgerOriginDates: makeupOriginDatesByKey[stockKey] ?? [],
  })
  // INV-06（2026-11-07）: 休みと同じ「元の授業の日付＋時限」で積む（時限なしだと同じ日に同じ科目の 2 コマを格納したとき 1 件に畳まれる）。
  const nextManualMakeupAdjustments = storeOriginDate
    ? appendMakeupOrigin(manualMakeupAdjustments, stockKey, storeOriginDate, resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber))
    : manualMakeupAdjustments
  // INV-06（順序方式）: 格納は「未消化振替へ戻す」意思表示なので、過去の削除でこの元コマ日が抑制
  // されていても解除する。在庫由来（storeOriginDate=null）でも台帳 origin の再浮上を抑制が止めるため、
  // 積む/積まないに関わらず解除する。
  const clearedSuppressedMakeupOrigins = clearMakeupOrigins(
    suppressedMakeupOrigins,
    stockKey,
    resolveOriginalRegularDate(student, cellDateKey),
    resolveLessonMakeupOriginSlotNumber(student, cellSlotNumber),
  )
  // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を格納しても、後の休日設定でテンプレの科目が重ならない。
  const nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(clearedSuppressedMakeupOrigins, student, cellDateKey, cellSlotNumber, resolveStockId)
  return { stockKey, storeOriginDate, nextManualMakeupAdjustments, nextSuppressedMakeupOrigins }
}

/**
 * 丸ごと振替の付け替え（段 4）の作成で D から D' へ移した手入力（印 wholeDayPairMovedFrom）のうち、**その生徒自身の D の授業**（授業 ID が D のテンプレの授業のまま・
 * 振替元が D＝resolveMovedTemplateLessonSubjectFromId）を D' で単発削除・格納したときの抑止キー（D の日付・その時限・今の科目とテンプレの科目）。
 * 2026-11-07 オーナー選択「戻さない」（spec-template-conflict-v2 §4-1-2）: D' の付け替えの展開は D の日付の削除記録で外れる（applyWholeDayTransferPairsToManagedWeek）ので、
 * テンプレ保存・再マージとも D' に D のテンプレのその生徒を戻さず、組を解除しても D に戻らない（ふだんの日の削除・科目を変えた授業の削除と同じ）。
 * 移した授業は振替（makeup）になっていて resolveSuppressedRegularLessonOccurrenceKeys がキーを返さないため、以前は §2-2 の根拠が消えた D' に D のテンプレの A が戻り、
 * 格納では未消化 +1 と D' の授業の二重になっていた。在庫からの振替・体験・手で足した授業・別の生徒（授業 ID が D のテンプレの授業でない）は対象外＝null。
 * ★削除・格納だけに使う（休み・出席は記録が §2-4 で止め、記録の生徒は印を持たないので積む／外すが対称にならない）。
 */
export function resolveWholeDayPairMovedOwnLessonKeys(student: StudentEntry, cellDateKey: string, cellSlotNumber: number, templateOriginRules: boolean, wholeDayPairKeys: readonly string[]): string[] | null {
  const movedFrom = student.wholeDayPairMovedFrom
  // ★2026-11-07（残るリスクの兄弟・案 2）: 印は記録を通ると（休み→解除）・D' の中で動かすと落ちる。印が無くても、今の日が組の移動先 D' で、
  //   授業 ID が D のテンプレの授業のままで振替元が D なら（§9-21 の根拠外しと同じ判定 isWholeDayPairSourceOwnEntry）その生徒自身の D の授業として扱う。
  //   付け替えで展開した授業（出自テンプレ）は権威関数 resolveSuppressedRegularLessonOccurrenceKeys が D の日付のキーを返すので従来どおりそちらへ。
  //   組が無い・フラグ OFF・移動先でない日は今と同じ答え（印のある授業だけ）。
  const unmarkedPair = !movedFrom && templateOriginRules && !isWholeDayPairExpandedStudent(student)
    ? findWholeDayTransferPairForDate(wholeDayPairKeys, cellDateKey)
    : null
  const sourceDateKey = movedFrom?.dateKey
    ?? (unmarkedPair?.role === 'target' && isWholeDayPairSourceOwnEntry(student, unmarkedPair.sourceDateKey) ? unmarkedPair.sourceDateKey : null)
  if (!sourceDateKey || student.makeupSourceDate !== sourceDateKey) return null
  const templateSubject = resolveMovedTemplateLessonSubjectFromId(student)
  if (!templateSubject) return null
  const slotNumber = parseOriginSlotNumber(student.makeupSourceLabel) ?? movedFrom?.slotNumber ?? (movedFrom ? null : cellSlotNumber)
  if (!slotNumber) return null
  const keys = [buildManagedOccurrenceKey(student, sourceDateKey, slotNumber)]
  if (templateSubject !== student.subject) keys.push(buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, sourceDateKey, slotNumber))
  return keys
}

/**
 * 盤面から授業を外す・動かす・記録にする（と、その逆で席へ戻す）ときに積む／外す通常授業の抑止キーを決める**唯一の権威関数**（INV-12・2026-11-07）。
 * 移動（メニュー・長押し D&D・日程表 D&D・入れ替え）・単発削除・格納・休み・振無休・出席・記録の解除・休日解除・丸ごと振替・全コマの処分がここを通す。
 * ★フラグ OFF・ON とも: 「編集」で科目だけ変えたテンプレの授業は、今の科目のキーに加えて**テンプレの科目**のキーも返す。
 *   再マージの抑止（suppressManagedStudentsInCell）はテンプレ側の生徒（テンプレの科目）のキーで照合するので、今の科目のキーだけでは
 *   元の机にテンプレの生徒が戻り、同じコマに 2 か所になっていた（緑が丘・水 5限 数→国 の後に同じコマの別の机へ移動・4 日分）。
 *   今の科目のキーも従来どおり返す（既に保存された記録の解除で外れるよう・保護者ページの写しも同じ形）。積む側と外す側で必ず同じ関数を使う
 *   （片方だけテンプレの科目を足すと、休み解除で戻した生徒がテンプレの席ごと抑止されて再マージで消える）。
 * ★フラグ ON（第 2 版）も同じ 2 本（2026-11-07 オーナー決定「本番の教室での、削除したあと戻らなくなる方に揃えて」・spec-template-conflict-v2 §4-1-2）。
 *   以前は ON だけ今の科目の 1 本で、科目を編集した授業（手入力の印つき）を単発削除・別の時限や別の日へ移動すると、§2-2 の根拠（同じコマの手入力の A）が
 *   消えて、再マージ・テンプレ保存で元の机にテンプレの A（元の科目）が戻った（別の日への移動・入れ替えでは再マージ〔§2-4 の記録〕と保存で答えが割れていた＝INV-03）。
 *   ON で科目を変えた授業は手入力の印が付き同じ日の移動の写しにならない（isSameDayTemplateMove・resolveSameDayMoveSourceSlot は テンプレ の印だけ）ので、
 *   積んだ 2 本を写しとして外す経路は無い（OFF の間に積んだ写しの 2 本は collectSameDayMovedTemplateOccurrenceKeys が同じ科目の並び
 *   〔resolveTemplateLessonSubjectVariants〕で両方外す）。options.templateOriginRules は呼び出し側の配線（字面のテスト）のために残す（今は答えを変えない）。
 * キーの形（buildManagedOccurrenceKey）は変えない。戻り値の順は [今の科目のキー, テンプレの科目のキー（あれば）]（applyStudentEdit が 1 本目・2 本目を分けて控える）。
 */
export function resolveSuppressedRegularLessonOccurrenceKeys(student: StudentEntry, dateKey: string, slotNumber: number, _options: { templateOriginRules: boolean }): string[] {
  const primary = resolveSuppressedRegularLessonOccurrenceKey(student, dateKey, slotNumber)
  if (!primary) return []
  if (isWholeDayPairExpandedStudent(student)) return [primary]
  // テンプレの科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・templateDiffApply.ts で写しのキー外しと共有）。
  const templateSubject = resolveTemplateLessonSubjectFromId(student, dateKey)
  if (!templateSubject || templateSubject === student.subject) return [primary]
  const templateKey = buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, dateKey, slotNumber)
  return templateKey === primary ? [primary] : [primary, templateKey]
}

export function resolveSuppressedRegularLessonOccurrenceKey(student: StudentEntry, fallbackDateKey: string, fallbackSlotNumber: number) {
  // 段 4（spec-template-conflict-v2 §3）: 丸ごと振替の付け替えで D' に展開した授業もテンプレの授業なので、消した・動かした・記録にしたら
  // その日・その時限の削除記録を積む（積まないと再マージが D のテンプレから同じ授業を D' に展開し直す）。
  if (student.lessonType !== 'regular' && !isWholeDayPairExpandedStudent(student)) return null
  // 監査 要修正-B: 付け替えの授業のキーは移動元 D の日付（と D の時限＝同じ時限）で作る。D' の日付で積むと、解除の後に D' 自身のテンプレの同じ
  // 生徒×科目×時限を消す（INV-02/12）。D の日付のキーは付け替えの展開（D' の applied）からだけ外れる（buildAppliedManagedPostFreezeCells）。
  if (isWholeDayPairExpandedStudent(student)) return buildManagedOccurrenceKey(student, student.wholeDayPairSourceDate!, parseOriginSlotNumber(student.makeupSourceLabel) ?? fallbackSlotNumber)
  return buildManagedOccurrenceKey(student, fallbackDateKey, fallbackSlotNumber)
}

export function parseOriginSlotNumber(makeupSourceLabel?: string) {
  const matched = String(makeupSourceLabel ?? '').match(/(\d+)限/)
  return matched ? Number(matched[1]) : null
}

export function isReturnedToOriginalDate(student: StudentEntry, targetDateKey: string) {
  return Boolean(
    (student.makeupSourceDate && student.makeupSourceDate === targetDateKey)
    || (student.sameDayMoveSourceDate && student.sameDayMoveSourceDate === targetDateKey),
  )
}

export function normalizeLessonPlacement(student: StudentEntry, targetDateKey: string): StudentEntry {
  if (student.lessonType !== 'makeup' || !isReturnedToOriginalDate(student, targetDateKey)) return student
  return {
    ...student,
    lessonType: 'regular',
  }
}

export function prepareStudentForMove(student: StudentEntry, sourceDateKey: string, sourceSlotNumber: number, targetDateKey: string): StudentEntry {
  // §9-20（再監査 要修正-1）: 付け替えの作成で D から移した手入力の印は、動かしたら外す（体験・増コマ・講習の早い return より前に）。
  if (student.lessonType !== 'regular' && student.lessonType !== 'makeup') {
    if (!student.wholeDayPairMovedFrom) return { ...student }
    const { wholeDayPairMovedFrom: _moved, ...rest } = student
    void _moved
    return rest
  }

  const originalDateKey = resolveOriginalRegularDate(student, sourceDateKey)
  const originalLabel = student.makeupSourceLabel ?? student.sameDayMoveSourceLabel ?? formatStockOriginLabel(originalDateKey, sourceSlotNumber)

  // 出自の印（spec-template-conflict-v2 §1-1 #2・#7）: 同じ日の中の移動は元の印のまま（テンプレの授業はテンプレ）、別の日へ移した先は手入力。
  // 段 4: 付け替えで展開した授業（wholeDayPairSourceDate）は、動かしたら（同じ日の中でも）手入力にして印を外す（動かした先に D のテンプレが
  // 追従すると、元の席に展開し直す授業と 2 つになる。元の席には削除記録を積む＝resolveSuppressedRegularLessonOccurrenceKey）。
  const isPairExpanded = isWholeDayPairExpandedStudent(student)
  const movedOrigin = isPairExpanded ? 'manual' : resolveMovedStudentOrigin(student, sourceDateKey, targetDateKey)
  const originPatch = { ...(movedOrigin ? { origin: movedOrigin } : {}), ...(isPairExpanded ? { wholeDayPairSourceDate: undefined } : {}), ...(student.wholeDayPairMovedFrom ? { wholeDayPairMovedFrom: undefined } : {}) }
  if (student.lessonType === 'regular' && originalDateKey === targetDateKey) {
    return {
      ...student,
      ...originPatch,
      lessonType: 'regular',
      makeupSourceDate: undefined,
      makeupSourceLabel: undefined,
      sameDayMoveSourceDate: originalDateKey,
      sameDayMoveSourceLabel: originalLabel,
    }
  }

  return normalizeLessonPlacement({
    ...student,
    ...originPatch,
    lessonType: 'makeup',
    makeupSourceDate: originalDateKey,
    makeupSourceLabel: originalLabel,
    sameDayMoveSourceDate: undefined,
    sameDayMoveSourceLabel: undefined,
  }, targetDateKey)
}

export function formatStockOriginLabel(dateKey: string, slotNumber: number) {
  const date = parseDateKey(dateKey)
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]}) ${slotNumber}限`
}

/**
 * 未消化振替一覧から配置する際に割り当てる「振替元」を決める。
 * ユーザーが一覧で選んだ振替元日付(selectedOriginDate)が placementEntry の
 * remainingOriginDates に含まれていればその日付・ラベル・理由を返す。
 * 選択日付が無い/見つからない場合のみ最古(nextOriginDate)へフォールバックする。
 *
 * 回帰防止: 以前は配置時に常に nextOriginDate(= remainingOriginDates[0] = 最古)を
 *   使っており、選んだ振替元日付ではなく一番古い振替が割り当てられる不具合があった。
 */
export function resolveSelectedMakeupOrigin(
  placementEntry: Pick<MakeupStockEntry, 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'>
    & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>,
  selectedOriginToken: string | null,
) {
  // 2026-07-31 時限単位化: 同じ日付が2件並ぶ（同日同科目2コマ）ため、選択の識別子は
  // `日付#限` のトークン。旧UI/旧状態の「日付だけ」も同じ日付の先頭に一致させて受け付ける。
  const selectedOriginIndex = selectedOriginToken
    ? placementEntry.remainingOriginDates.findIndex((dateKey, index) => (
      buildOriginToken(dateKey, placementEntry.remainingOriginSlots?.[index] ?? null) === selectedOriginToken
      || dateKey === selectedOriginToken
    ))
    : -1

  if (selectedOriginIndex >= 0) {
    return {
      originDate: placementEntry.remainingOriginDates[selectedOriginIndex] ?? null,
      originLabel: placementEntry.remainingOriginLabels[selectedOriginIndex] ?? null,
      originReasonLabel: placementEntry.remainingOriginReasonLabels[selectedOriginIndex] ?? null,
    }
  }

  return {
    originDate: placementEntry.nextOriginDate,
    originLabel: placementEntry.nextOriginLabel,
    originReasonLabel: placementEntry.nextOriginReasonLabel,
  }
}

export function resolveStockComparableStudentKey(student: StudentEntry, managedStudentByAnyName: Map<string, StudentRow>, resolveBoardStudentDisplayName: (name: string) => string) {
  const managedId = student.managedStudentId ?? managedStudentByAnyName.get(student.name)?.id
  return managedId ?? `name:${resolveBoardStudentDisplayName(student.name)}`
}

export function findDuplicateStudentInCellByKey(
  targetCell: SlotCell,
  studentKey: string,
  resolveComparableStudentKey: (student: StudentEntry) => string,
  excludedStudentIds?: string | Array<string | undefined>,
  /** 検索から外す席（机の番号＋生徒枠）。生徒の移動は授業 ID でなく席で除外する（同じ ID の 2 人を見分ける・INV-12 2026-11-07）。 */
  excludedSeats: ReadonlyArray<{ deskIndex: number; studentIndex: number }> = [],
) {
  // Issue #56: 入れ替えでは「動く生徒」と「入れ替え相手」の両方を除外して検索する必要があるため
  // 除外IDを複数受けられるようにした(単一 string の既存呼び出しはそのまま動く)。
  const excluded = new Set(
    (Array.isArray(excludedStudentIds) ? excludedStudentIds : [excludedStudentIds]).filter((id): id is string => Boolean(id)),
  )
  for (const [deskIndex, desk] of targetCell.desks.entries()) {
    for (const [studentIndex, student] of (desk.lesson?.studentSlots ?? []).entries()) {
      if (!student || excluded.has(student.id)) continue
      if (excludedSeats.some((seat) => seat.deskIndex === deskIndex && seat.studentIndex === studentIndex)) continue
      const existingKey = resolveComparableStudentKey(student)
      if (existingKey === studentKey) {
        return student
      }
    }
  }
  return null
}

export function resolveDeskLabel(desk: DeskCell, deskIndex: number) {
  return formatDeskTeacherLabel(desk.teacher).trim() || `${deskIndex + 1}机目`
}

export function buildStudentStatusEntry(student: StudentEntry, cell: SlotCell, desk: DeskCell, status: StudentStatusKind): StudentStatusEntry {
  return {
    id: `${student.id}_${status}_${Date.now().toString(36)}`,
    studentId: student.id,
    sourceManagedLesson: isManagedLesson(desk.lesson),
    // 出自の印（spec-template-conflict-v2 §1-1）: 記録を外して席へ戻すときに生徒の印を戻すため控える。
    ...(student.origin ? { origin: student.origin } : {}),
    name: student.name,
    managedStudentId: student.managedStudentId,
    grade: student.grade,
    birthDate: student.birthDate,
    noteSuffix: student.noteSuffix,
    makeupSourceDate: student.makeupSourceDate,
    makeupSourceLabel: student.makeupSourceLabel,
    sameDayMoveSourceDate: student.sameDayMoveSourceDate,
    sameDayMoveSourceLabel: student.sameDayMoveSourceLabel,
    specialSessionId: student.specialSessionId,
    specialStockSource: student.specialStockSource,
    manualAdded: student.manualAdded,
    editedToMakeup: student.editedToMakeup,
    editedFromRegular: student.editedFromRegular,
    ...(student.wholeDayPairSourceDate ? { wholeDayPairSourceDate: student.wholeDayPairSourceDate } : {}),
    // 同席不可（§11・D5）: 記録の間は印を記録に控える（席へ戻すと印も戻る）。
    // 「この日だけ同席可」も、印があるときだけ**すべての種類の記録**へ控える（休み/振無休/休日の解除で同じ日の同じ机へ戻るのに、
    // 解除が消えて室長の許した机が閉じ直る＝逆の操作で元に戻らない、を防ぐ・INV-02・2026-12-17 レビュー指摘）。
    // 隣が開くかは記録の種類で決まる（出席の記録だけが席を閉じる・noCompanion.ts の seatOccupant）。印の無い生徒の記録には項目を増やさない。
    ...(student.noCompanion === true ? { noCompanion: true as const } : {}),
    ...(student.noCompanion === true && student.noCompanionReleased === true ? { noCompanionReleased: true as const } : {}),
    subject: student.subject,
    lessonType: student.lessonType,
    teacherType: student.teacherType,
    teacherName: desk.teacher,
    dateKey: cell.dateKey,
    slotNumber: cell.slotNumber,
    recordedAt: new Date().toISOString(),
    status,
    sourceLessonId: desk.lesson?.id ?? `restored_${cell.id}_${Date.now().toString(36)}`,
    sourceLessonNote: desk.lesson?.note,
    sourceLessonWarning: desk.lesson?.warning,
  }
}

// 「別日へ移した通常授業の**移動元**に残す記録(moved マーカー)」を作る唯一の場所。
// 別日D&D(computeStudentMove)と丸ごと振替(computeWholeDayTransfer・D4/2026-09-16)が共有する。
// ★形を分散させない: 移動先の日付・時限(moveDestinationDateKey / moveDestinationSlotNumber)まで含めて
//   1か所で組む。盤面の「移)日付」・振替元の「休)」表示・生徒日程表の振替欄が、この2つに依存している。
// ★会計は持たない(移動先の振替コマが持つ)。ここで在庫台帳を触ってはいけない(INV-06)。
export function buildMovedSourceStatusEntry(params: {
  student: StudentEntry
  sourceCell: SlotCell
  sourceDesk: DeskCell
  destinationDateKey: string
  destinationSlotNumber: number
}): StudentStatusEntry {
  const { student, sourceCell, sourceDesk, destinationDateKey, destinationSlotNumber } = params
  return {
    ...buildStudentStatusEntry(student, sourceCell, sourceDesk, 'moved'),
    moveDestinationDateKey: destinationDateKey,
    moveDestinationSlotNumber: destinationSlotNumber,
  }
}

export function buildStudentEntryFromStatus(statusEntry: StudentStatusEntry): StudentEntry {
  return {
    id: statusEntry.studentId,
    ...(statusEntry.origin ? { origin: statusEntry.origin } : {}),
    name: statusEntry.name,
    managedStudentId: statusEntry.managedStudentId,
    grade: statusEntry.grade,
    birthDate: statusEntry.birthDate,
    noteSuffix: statusEntry.noteSuffix,
    makeupSourceDate: statusEntry.makeupSourceDate,
    makeupSourceLabel: statusEntry.makeupSourceLabel,
    sameDayMoveSourceDate: statusEntry.sameDayMoveSourceDate,
    sameDayMoveSourceLabel: statusEntry.sameDayMoveSourceLabel,
    specialSessionId: statusEntry.specialSessionId,
    specialStockSource: statusEntry.specialStockSource,
    manualAdded: statusEntry.manualAdded,
    editedToMakeup: statusEntry.editedToMakeup,
    editedFromRegular: statusEntry.editedFromRegular,
    ...(statusEntry.wholeDayPairSourceDate ? { wholeDayPairSourceDate: statusEntry.wholeDayPairSourceDate } : {}),
    // 同席不可（§11・D5）: 記録に控えた印を席へ戻す生徒へ戻す。
    ...(statusEntry.noCompanion === true ? { noCompanion: true as const } : {}),
    // 記録に控えた「この日だけ同席可」も戻す（印があるときだけ・別の机へ動かす経路は移動の側で外す＝clearNoCompanionRelease）。
    ...(statusEntry.noCompanion === true && statusEntry.noCompanionReleased === true ? { noCompanionReleased: true as const } : {}),
    subject: statusEntry.subject,
    lessonType: statusEntry.lessonType,
    teacherType: statusEntry.teacherType,
  }
}

export function restoreStudentToDesk(desk: DeskCell, studentIndex: number, statusEntry: StudentStatusEntry) {
  const restoredStudent = buildStudentEntryFromStatus(statusEntry)
  const nextLesson = desk.lesson
    ? cloneDeskLesson(desk.lesson)
    : {
        id: statusEntry.sourceLessonId,
        note: statusEntry.sourceLessonNote,
        warning: statusEntry.sourceLessonWarning,
        studentSlots: [null, null] as [StudentEntry | null, StudentEntry | null],
      }

  if (!nextLesson.note && statusEntry.sourceLessonNote) nextLesson.note = statusEntry.sourceLessonNote
  if (!nextLesson.warning && statusEntry.sourceLessonWarning) nextLesson.warning = statusEntry.sourceLessonWarning
  nextLesson.studentSlots[studentIndex] = restoredStudent
  desk.lesson = nextLesson
}

export function clearStudentStatusFromDesk(desk: DeskCell, studentIndex: number, statusEntry: StudentStatusEntry) {
  // moved(移動元マーカー)と holiday(休日設定で消えたコマの表示専用記録)は「配置の退避」ではないので、
  // 解除しても生徒を戻さない＝記録を消すだけ。
  // ★holiday を戻すと二重計上になる(INV-06): 休日設定の時点でその1コマは未消化在庫/台帳へ返却済みで、
  //   配置として戻すと在庫から出さずにコマだけ増える。戻すのは「未消化から置き直す」操作の仕事。
  if (isStaleSeatMarkerStatus(statusEntry.status)) {
    setDeskStudentStatus(desk, studentIndex, null)
    return null
  }

  const restoredStudent = buildStudentEntryFromStatus(statusEntry)
  restoreStudentToDesk(desk, studentIndex, statusEntry)
  setDeskStudentStatus(desk, studentIndex, null)
  return restoredStudent
}

// 席に生徒を置いたとき「前の人の印」として消す表示専用マーカーか。
// moved(移動元マーカー・ee5728c)と holiday(休日設定で消えたコマの表示専用記録・2026-09-16 オーナー要望)が該当する。
// ★どちらも会計を持たない(INV-06)。absent / 振無休は会計の根拠なので**含めない**(Issue #57: 上書きで消さず保持)。
// ★attended は配置自体がブロックされる(computeStudentMove 冒頭)ので含めない。
export function isStaleSeatMarkerStatus(status: StudentStatusKind | null | undefined) {
  return status === 'moved' || status === 'holiday'
}

export function hasMemoInStudentSlot(desk: DeskCell, studentIndex: number) {
  return Boolean(desk.memoSlots?.[studentIndex]?.trim())
}

// 席が塞がっているか（生徒・メモ・同席不可で閉じた席〔§11・noCompanion.ts〕）。自動割当の候補の席もこれで決める（D9）。
export function isStudentSlotBlocked(desk: DeskCell, studentIndex: number) {
  return Boolean(desk.lesson?.studentSlots[studentIndex]) || hasMemoInStudentSlot(desk, studentIndex) || isSeatClosedByNoCompanion(desk, studentIndex)
}

export function isManagedLesson(lesson?: DeskLesson) {
  return Boolean(lesson && (lesson.note === '管理データ反映' || lesson.id.startsWith('managed_')))
}

export function cloneDeskLesson(lesson: DeskLesson): DeskLesson {
  return {
    ...lesson,
    studentSlots: lesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
  }
}

export function cloneStatusSlots(statusSlots?: [StudentStatusEntry | null, StudentStatusEntry | null]) {
  return statusSlots
    ? statusSlots.map((entry) => (entry ? { ...entry } : null)) as [StudentStatusEntry | null, StudentStatusEntry | null]
    : undefined
}

export function cloneSlotCell(cell: SlotCell): SlotCell {
  return {
    ...cell,
    desks: cell.desks.map((desk) => ({
      ...desk,
      statusSlots: cloneStatusSlots(desk.statusSlots),
      lesson: desk.lesson ? cloneDeskLesson(desk.lesson) : undefined,
    })),
  }
}

// ★export しているのは、保護者ポータルの写し(src/utils/parentSchedule.ts buildManagedOccurrenceKey)が
//   同じ鍵の形を使っていることをテストで突き合わせるため。鍵の形を変えると、写し側の抑止だけが外れて
//   「振替済みの通常授業が元の曜日にも湧く」(二重表示)になる。形を変えるときは両方直す。
export function buildManagedOccurrenceKey(student: StudentEntry, dateKey: string, slotNumber: number) {
  return `${student.managedStudentId ?? student.name}__${student.subject}__${dateKey}__${slotNumber}`
}

// 「この日はテンプレ由来の足場講師を足さない」を表す日単位の抑止キー（オーナー指示 2026-08-03）。
// 丸ごと振替した日は**講師の顔ぶれもユーザーの操作結果で固定**する。テンプレ足場講師（非manual）は
// 本来テンプレに追従する確定仕様（INV-02）だが、丸ごと振替は「その日の姿ごと別日へ移す」操作なので、
// 移送先にその日のテンプレ講師が湧くと「振替元と同じ表示」にならない（実測: 振替元=空／振替先=移送講師＋テンプレ講師）。
//
// ★実装ノート: 専用の永続フィールドを新設せず `suppressedRegularLessonOccurrences` に相乗りする。
//   この配列は 保存/復元・undo/redo・publish 3経路・App のダーティ署名・overlay への受け渡しが
//   **既に全経路で通っている**ため（新フィールドは約40箇所の配線が必要で、1つ漏れると黙って消える）。
//   キー書式は通常の抑止キー `${studentKey}__${subject}__${dateKey}__${slotNumber}` と同じ4分割にし、
//   **parts[2] が日付**になるようにする（テンプレ上書き時の日付フィルタがそのまま効く＝反映日以降は抑止解除）。
const TEMPLATE_TEACHER_SUPPRESSION_PREFIX = 'TEMPLATE_TEACHER__DAY__'

export function buildTemplateTeacherSuppressionKey(dateKey: string) {
  return `${TEMPLATE_TEACHER_SUPPRESSION_PREFIX}${dateKey}__0`
}

export function collectTemplateTeacherSuppressedDates(explicitlySuppressedKeys: string[] = []) {
  const dates = new Set<string>()
  for (const key of explicitlySuppressedKeys) {
    if (!key.startsWith(TEMPLATE_TEACHER_SUPPRESSION_PREFIX)) continue
    const dateKey = key.slice(TEMPLATE_TEACHER_SUPPRESSION_PREFIX.length).split('__')[0] ?? ''
    if (dateKey) dates.add(dateKey)
  }
  return dates
}

export function buildCellDateSlotKey(cell: Pick<SlotCell, 'dateKey' | 'slotNumber'>) {
  return `${cell.dateKey}_${cell.slotNumber}`
}

// 出欠を記録済みの机は「実績が入った机」＝ユーザー操作の結果であり、空き机ではない。
// 下の再付与ループが空き机として奪うと、statusSlots は机に残ったまま teacher だけテンプレ足場講師へ
// 差し替わり、講師日程表で帰属が入れ替わる（元講師のコマは空白／テンプレ講師のページに他人の生徒）。
// 実測(2026-08-07 本番): 緑が丘 8/6 4限 講師A→講師B ほか本番3教室で15件。INV-01 の3例目の経路。
// mergeManagedWeek 冒頭の hasRecordedStatus（記録があれば teacher を消さない保護）と対称に、
// consumedManagedTeacherIndexes と targetDesk 選定でも必ず除外する。
export function hasRecordedStatusSlots(desk: Pick<DeskCell, 'statusSlots'>) {
  return desk.statusSlots?.some((entry) => entry != null) ?? false
}

// 削除tombstone(手動で講師を削除した記録: teacher='' だが manualTeacher=true / source='deleted')かどうか。
// これは「室長が意図的に講師を消した」手動編集で、テンプレ再マージ(mergeManagedWeek)がテンプレ講師の
// 再付与を抑止するための唯一のキー。repack で消すと次の overlay で削除した講師が赤く復活する
// (回帰防止 2026-07-10 / dev-fix: 「消した講師が更新で戻る」本番不具合。講師A/講師B が土曜3-4限に赤で復活)。
// ★意味の区別（regression-reviewer N-4・2026-09-29）: これは「**空き机としての** tombstone」＝授業の無い机を
//   詰め直し・講習の講師自動割当・QR 自己修復が「空き机」とみなさないための判定（授業のある机はそもそも空き机でないので !lesson を含む）。
//   テンプレ差分反映の isTemplateDiffTeacherTombstone（templateDiffApply.ts）は「**講師欄の**削除記録」＝生徒が居る机でも
//   講師欄を削除のまま保つ判定（講師空∧deleted・manualTeacher を問わない）で、目的が違う。正規の tombstone
//   （applyDeletedTeacherTombstone / handleDeleteTeacher が作る teacher=''∧manualTeacher=true∧source='deleted'）の授業の無い机では
//   両者は一致する（templateDiffApply.test.ts で固定）。一方で他方を書くと非正規形（講師名あり∧deleted 等）の机で挙動が変わるので統一しない。
export function isDeletedTeacherTombstone(desk: DeskCell) {
  return !desk.lesson && Boolean(desk.manualTeacher) && desk.teacherAssignmentSource === 'deleted'
}

// 机の「講師ブロック」(講師名＋割当メタ)を1まとまりとして扱うための型。DeskCell からこの6フィールド
// だけを抜き出して2机間で入れ替えることで、生徒(lesson)は動かさず講師だけを移動/入れ替えする。
type DeskTeacherBlock = {
  teacher: string
  manualTeacher?: boolean
  teacherAssignmentSource?: DeskCell['teacherAssignmentSource']
  teacherAssignmentSessionId?: string
  teacherAssignmentTeacherId?: string
  teacherUnavailableWarning?: boolean
}

export function extractDeskTeacherBlock(desk: DeskCell): DeskTeacherBlock {
  return {
    teacher: desk.teacher,
    manualTeacher: desk.manualTeacher,
    teacherAssignmentSource: desk.teacherAssignmentSource,
    teacherAssignmentSessionId: desk.teacherAssignmentSessionId,
    teacherAssignmentTeacherId: desk.teacherAssignmentTeacherId,
    teacherUnavailableWarning: desk.teacherUnavailableWarning,
  }
}

export function applyDeskTeacherBlock(desk: DeskCell, block: DeskTeacherBlock) {
  desk.teacher = block.teacher
  desk.manualTeacher = block.manualTeacher
  desk.teacherAssignmentSource = block.teacherAssignmentSource
  desk.teacherAssignmentSessionId = block.teacherAssignmentSessionId
  desk.teacherAssignmentTeacherId = block.teacherAssignmentTeacherId
  desk.teacherUnavailableWarning = block.teacherUnavailableWarning
  // 準備で置いた講師の印（§E-2-4-2）は講師ブロックに入れない＝講師を動かした・入れ替えた机（動かした先も元の机も）では落とす
  // （動かした準備の講師は後片づけの対象から外す。元の机に入った別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// 机の講師名から講師IDを解決して teacherAssignmentTeacherId を補完する(既に id があれば何もしない)。
// 盤面表示の resolveTeacherIdForDesk / resolveManagedTeacherForDesk と同じ「表示名 or 正式名で照合」規則。
// 照合できない講師名(旧表示名など)は undefined のまま残し、regularTeacherIds フォールバック(5395a05)を壊さない。
export function backfillDeskTeacherAssignmentId(desk: DeskCell, teachers: TeacherRow[]) {
  if (!desk.teacher.trim() || desk.teacherAssignmentTeacherId) return
  const matched = teachers.find((teacher) => getTeacherDisplayName(teacher) === desk.teacher || teacher.name === desk.teacher)
  if (matched) desk.teacherAssignmentTeacherId = matched.id
}

export function cellsHaveStatusEntries(cells: SlotCell[]) {
  return cells.some((cell) => cell.desks.some((desk) => desk.statusSlots?.some((entry) => entry != null)))
}

// 管理データ再マージがその日付へ通常授業を再配置しないよう、予定行ベースで抑止キーを積む
// （handleClearStudentsOnDate の row-scan と同型。盤面に無い予定行も拾うため per-student キーと併用する）。
export function collectManagedOccurrenceSuppressionsForDate(params: {
  dateKey: string
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
}): string[] {
  const { dateKey, students, regularLessons } = params
  let next = params.suppressedRegularLessonOccurrences
  const targetDate = parseDateKey(dateKey)
  const targetDayOfWeek = targetDate.getDay()
  const schoolYear = resolveOperationalSchoolYear(targetDate)
  const studentById = new Map(students.map((s) => [s.id, s]))

  for (const row of regularLessons) {
    if (row.dayOfWeek !== targetDayOfWeek) continue
    if (row.schoolYear !== schoolYear) continue
    if (!isRegularLessonParticipantActiveOnDate(row, dateKey)) continue

    const participants = [
      { studentId: row.student1Id, subject: row.subject1 },
      { studentId: row.student2Id, subject: row.subject2 },
    ].filter((p) => p.studentId && p.subject)

    for (const participant of participants) {
      const student = studentById.get(participant.studentId)
      if (!student) continue
      if (!isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, dateKey)) continue
      next = appendSuppressedRegularLessonOccurrence(next, `${participant.studentId}__${participant.subject}__${dateKey}__${row.slotNumber}`)
    }
  }
  return next
}

// 講師を意図的に空にした机の削除 tombstone（handleDeleteTeacher と同一表現）。
// 素の空机にすると再マージ・講師日程反映が講師を復活させるため、tombstone で再付与を抑止する。
export function applyDeletedTeacherTombstone(desk: DeskCell, deletedTeacherName: string) {
  desk.teacher = ''
  desk.manualTeacher = true
  desk.teacherAssignmentSource = 'deleted'
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = deletedTeacherName || undefined
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// 「その日の既存コマを処分する」机1つ分の共通処理（オーナー確定 2026-08-02 の裁定を1か所に集約）。
// 使う側は2つ:
//   - 丸ごと振替の Phase A（振替先の既存コマ）… メモも消す／消した通常の per-student 抑止キーも積む
//   - その日の生徒を全コマ削除（handleClearStudentsOnDate）… 講師とメモは残す／抑止は呼び出し側の row-scan のみ
// 在庫会計は権威関数 reconcileHolidayDeskStockReturns へ委譲（includeRegularLessons:false 固定）:
//   在庫から出したコマ（振替・ストック由来の講習）=未消化へ返す／通常・体験・増コマ・手動追加=返さず希望回数−1。
// ⚠️「返す」と「希望回数−1」を同時にやってはいけない（returnedEntryIds で −1 を飛ばす）。
export type DayDeskDisposalCounts = {
  clearedEntryCount: number
  returnedEntryCount: number
  clearedRegularCount: number
  clearedTrialCount: number
  clearedExtraCount: number
  clearedManualCount: number
  clearedMemoCount: number
  returnedMakeupCount: number
  returnedLectureCount: number
}

// INV-06(Issue #58): 「その日の生徒を全コマ削除」で処分する通常授業の振替抑制(suppressedMakeupOrigins)を集める。
// 処分の裁定(v1.5.464)は「通常授業＝返さず希望回数−1(＝もうやらない)」なのに、その後この日を休日設定すると
// 休日振替の自動計算(computeAutomaticShortageOrigins)が**盤面ではなくテンプレを根拠に**振替を積み直し、
// 同じ1コマに「希望回数−1」と「未消化振替+1」が両方かかっていた(5週目を空けたい運用を直接妨げる)。
// 1コマずつの「削除」(handleDeleteStudent)が抑制を積むのと同じ扱いへ対称化する。
// ★時限つきで積む: 同じ生徒×科目の**欠席済み origin**(mark-absent が台帳へ確定済み＝未消化に立っている)を、
//   時限なし抑制(＝その日付を丸ごと落とすワイルドカード)で巻き込んで消さないため。
// ★absent の記録には積まない: その1コマの在庫は既に台帳に立っており、抑制すると立っている在庫が消える(誤減)。
// ★moved の記録にも積まない(INV監査 2026-08-29): moved の会計は**移動先の振替コマ**が持つ。移動先を休みに
//   すると算出復元(collectAbsentMakeupOrigins)が移動元日の origin を立てるが、ここで移動元日に抑制を積むと
//   その origin まで消える(誤減)。積まなくても #58 の狙いは崩れない: 休日設定の自動 origin は、盤面に残る
//   移動先の振替コマが消化(usedOriginDates)として打ち消すため中立になる。
//   attended/振無休の通常授業は「実施済み・振替なしで処理済み」なので、休日設定の自動計算が
//   積み直すべきでない＝抑制を積む。
// ★「全コマ削除→コマを足し直して休み」は順序方式(v1.5.459・後にやった操作が勝つ)のまま:
//   休み(handleMarkStudentAbsent)側の clearMakeupOrigins が同じ(日付,時限)の抑制を解除するので振替に入る。
// disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に呼ぶこと。
export function collectClearedDayMakeupSuppressions(params: {
  cell: SlotCell
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { cell, resolveStockId } = params
  let next = params.suppressedMakeupOrigins
  const appendSuppression = (studentLike: StudentEntry) => {
    const stockKey = buildMakeupStockKey(resolveStockId(studentLike), studentLike.subject)
    // 抑制は自動計算 origin(computeAutomaticShortageOrigins が**テンプレ行の時限**つきで積む)に当てるものなので、
    // 時限も「テンプレ上の元の時限」で積む。同日移動した通常授業は盤面の時限がテンプレとズレるため、
    // sameDayMoveSourceLabel("… 5限")の元時限を優先する(取れなければ現在のコマの時限=非移動ならテンプレと同じ)。
    // 現在の時限で積むと抑制トークンが自動 origin と一致せず、Issue #58 のバグが同日移動の授業でだけ残る。
    const templateSlotNumber = parseOriginSlotNumberFromLabel(studentLike.sameDayMoveSourceLabel) ?? cell.slotNumber
    next = appendMakeupOrigin(
      next,
      stockKey,
      resolveOriginalRegularDate(studentLike, cell.dateKey),
      templateSlotNumber,
    )
    // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）も、後の休日設定でテンプレの科目が湧かない（重ねない）。
    next = ensureTemplateSubjectMakeupSuppression(next, studentLike, cell.dateKey, cell.slotNumber, resolveStockId)
  }
  for (const desk of cell.desks) {
    // INV-06（2026-10-27）: 編集で振替にした振替元なしの振替(isStockNeutralEditedMakeup)も元は通常授業なので、通常授業と同じく積む。
    for (const student of desk.lesson?.studentSlots ?? []) {
      if (!student || (student.lessonType !== 'regular' && !isStockNeutralEditedMakeup(student))) continue
      appendSuppression(student)
    }
    for (const statusEntry of desk.statusSlots ?? []) {
      if (!statusEntry || (statusEntry.lessonType !== 'regular' && !isStockNeutralEditedMakeup(statusEntry))) continue
      if (statusEntry.status === 'absent') continue // mark-absent が台帳へ確定済み(抑制すると立っている在庫が消える)
      if (statusEntry.status === 'moved') continue // 会計は移動先の振替コマが持つ(抑制すると移動先を休みにした算出 origin まで消える)
      if (statusEntry.status === 'holiday') continue // 休日設定で在庫へ返却済みの表示専用記録(抑制すると返した在庫が消える)
      appendSuppression(buildStudentEntryFromStatus(statusEntry))
    }
  }
  return next
}

export function disposeDayDeskEntries(params: {
  desk: DeskCell
  cellDateKey: string
  cellSlotNumber: number
  ledgers: HolidayStockLedgers
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  ledgerOriginDatesByKey: Record<string, string[]>
  /** 消した通常授業の per-student 抑止キーも積むか（丸ごと振替=true／全コマ削除は呼び出し側の row-scan のみ）。 */
  suppressClearedRegularOccurrences?: boolean
  /** メモも消すか（丸ごと振替=true・移送内容で上書きするため／全コマ削除=false・講師とメモは残す）。 */
  clearMemoSlots?: boolean
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
}): {
  ledgers: HolidayStockLedgers
  nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  nextSuppressedRegularLessonOccurrences: string[]
  counts: DayDeskDisposalCounts
} {
  const {
    desk, cellDateKey, cellSlotNumber, managedStudentByAnyName, resolveDisplayName, resolveStockId,
    ledgerOriginDatesByKey, suppressClearedRegularOccurrences = false, clearMemoSlots = false,
  } = params

  const counts: DayDeskDisposalCounts = {
    clearedEntryCount: 0,
    returnedEntryCount: 0,
    clearedRegularCount: 0,
    clearedTrialCount: 0,
    clearedExtraCount: 0,
    clearedManualCount: 0,
    clearedMemoCount: 0,
    returnedMakeupCount: 0,
    returnedLectureCount: 0,
  }

  const result = reconcileHolidayDeskStockReturns({
    desk,
    cellDateKey,
    cellSlotNumber,
    ledgers: params.ledgers,
    managedStudentByAnyName,
    resolveDisplayName,
    resolveStockId,
    ledgerOriginDatesByKey,
    includeRegularLessons: false,
  })
  const returnedIds = new Set(result.returnedEntryIds)
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  let nextSuppressed = params.suppressedRegularLessonOccurrences

  // studentSlots(未出欠) と statusSlots(出欠済み) の両方を同じ規則で処分する。
  // ★片方だけ走査するとそちらの会計が漏れる（INV-06 の再発温床。両方走査を必ず維持する）。
  const entries: Array<StudentEntry | StudentStatusEntry> = []
  for (const student of desk.lesson?.studentSlots ?? []) {
    if (student) entries.push(student)
  }
  for (const statusEntry of desk.statusSlots ?? []) {
    if (!statusEntry) continue
    // 【INV-05/INV-06・2026-09-16 監査で是正・moved も対象】**会計を持たない表示専用の記録は処分対象にしない**。
    //   holiday … 休日設定の時点で在庫へ返却済み。ここで更に「削除された授業」として希望回数 −1 すると、
    //             同じ1コマが二重に処分される（休日設定 → 休日解除 → 全コマ削除 で再現）。
    //   moved   … 会計は移動先の振替コマが持つ。移動元マーカーを −1 すると、移動しただけで予定数が減る
    //             （D4 で振替元日の全机に moved が並ぶため露出が増えるが、**機能フラグ OFF の経路にも
    //             元からあったバグ**＝別日D&D後にその日を全コマ削除すると同じことが起きていた）。
    // ★counts(件数)にも adjustments(予定/希望数)にも suppressed(再マージ抑止)にも入れない。
    //   記録そのものは下の `desk.statusSlots = undefined` で消える（処分操作の従来どおりの挙動）。
    if (statusEntry.status === 'holiday' || statusEntry.status === 'moved') continue
    entries.push(statusEntry)
  }

  for (const entry of entries) {
    counts.clearedEntryCount += 1
    if (returnedIds.has(entry.id)) {
      counts.returnedEntryCount += 1
      if (entry.lessonType === 'special') counts.returnedLectureCount += 1
      else counts.returnedMakeupCount += 1
      continue
    }
    // 在庫へ返さなかった分だけ希望回数を−1（manualAdded は関数内でスキップされる）。
    nextScheduleCountAdjustments = appendDeletedStudentScheduleCountAdjustment(nextScheduleCountAdjustments, entry, cellDateKey)
    if (entry.lessonType === 'regular') {
      counts.clearedRegularCount += 1
      if (suppressClearedRegularOccurrences) {
        nextSuppressed = appendSuppressedRegularLessonOccurrences(nextSuppressed, resolveSuppressedRegularLessonOccurrenceKeys(entry as StudentEntry, cellDateKey, cellSlotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }))
      }
    } else if (entry.lessonType === 'trial') {
      counts.clearedTrialCount += 1
    } else if (entry.lessonType === 'extra') {
      // 増コマは消去のみ・未消化へ入れない（オーナー指示 2026-08-02）。
      counts.clearedExtraCount += 1
    } else {
      counts.clearedManualCount += 1
    }
  }

  if (clearMemoSlots) {
    counts.clearedMemoCount += (desk.memoSlots ?? []).filter((memo) => memo != null && memo !== '').length
    desk.memoSlots = undefined
  }
  desk.lesson = undefined
  desk.statusSlots = undefined

  return {
    ledgers: result.ledgers,
    nextScheduleCountAdjustments,
    nextSuppressedRegularLessonOccurrences: nextSuppressed,
    counts,
  }
}
