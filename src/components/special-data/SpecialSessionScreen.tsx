import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { AppMenu } from '../navigation/AppMenu'
import { getStudentDisplayName, getTeacherDisplayName, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import {
  applyLectureGradePeriods,
  computeLectureOverallPeriod,
  describeNewSchoolYearGrades,
  formatLectureGradePeriodNote,
  hasLectureGradePeriods,
  LECTURE_GRADE_PERIOD_GRADES,
  validateLectureGradePeriodRows,
  type LectureGradePeriodRow,
  type LecturePeriod,
} from './lectureGradePeriods'
import { isSpecialSessionSchedulePublished, isTeacherOnlySpecialSession, resolveNewSpecialSessionScheduleFields, resolveNewSpecialSessionTeacherOnlyFields, setSpecialSessionSchedulePublished, sortSpecialSessionsForList, type SpecialSessionRow } from './specialSessionModel'

type SpecialSessionScreenProps = {
  sessions: SpecialSessionRow[]
  students: StudentRow[]
  teachers: TeacherRow[]
  onUpdateSessions: Dispatch<SetStateAction<SpecialSessionRow[]>>
  onBackToBoard: () => void
  onOpenBasicData: () => void
  onOpenAutoAssignRules: () => void
  onOpenBackupRestore: () => void
  onLogout: () => void
  /** 機能フラグ lectureSchedulePublishToggle。ON のときだけ「日程」列(非公開／公開)を出し、新しい講習を非公開で作る。 */
  schedulePublishToggleEnabled?: boolean
  /** 機能フラグ teacherOnlySpecialSession。ON のときだけ作成欄に「講師専用」チェックを出す(付けられるのは作成時だけ)。 */
  teacherOnlyEnabled?: boolean
  /**
   * 機能フラグ lectureGradePeriods(学年ごとの講習期間・spec-special-session-submission §A-2)。ON のときだけ作成・編集欄に
   * 折りたたみ「学年ごとに期間を変える」を出す(講師専用の講習には出さない)。★一覧・Excel・保存した講習の形はフラグに依らずデータで決まる
   * (フラグ OFF の教室でも、項目のある講習を編集保存して項目を落とさない)。
   */
  gradePeriodsEnabled?: boolean
  /**
   * 編集の保存(「編集完了」)の直前に呼ぶ確認の差し込み口(作業 4 で期間を伸ばしたときの確認に使う)。
   * false なら保存せず、編集前の値へ戻す。省略時は確認なしで保存(今と同じ)。
   */
  confirmStudentPeriodChange?: (before: SpecialSessionRow, after: SpecialSessionRow) => boolean
}

type SessionDraft = {
  label: string
  startDate: string
  endDate: string
  // 講師専用(2026-11-03)。作成欄のチェック。フラグ OFF の教室では使わない(resolveNewSpecialSessionTeacherOnlyFields)。
  teacherOnly?: boolean
  // 学年ごとの講習期間の行(2026-12-04)。startDate / endDate は標準の期間。フラグ OFF・講師専用では使わない。
  gradeRows?: LectureGradePeriodRow[]
}

type DateCalendarProps = {
  visibleStartMonth: string
  selectedDates: string[]
  onDateClick: (date: string) => void
  rangeStart?: string
  rangeEnd?: string
  testIdPrefix: string
  showRange?: boolean
}

type XlsxModule = typeof import('xlsx')

const weekdayLabels = ['月', '火', '水', '木', '金', '土', '日']

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function toDateString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseDateString(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function toMondayWeekdayIndex(day: number) {
  return (day + 6) % 7
}

function formatMonthLabel(monthStart: string) {
  const [year, month] = monthStart.split('-').map(Number)
  return `${year}年${month}月`
}

function formatDateLabel(value: string) {
  const date = parseDateString(value)
  return `${date.getMonth() + 1}/${date.getDate()}(${weekdayLabels[toMondayWeekdayIndex(date.getDay())]})`
}

function compareDateString(left: string, right: string) {
  return left.localeCompare(right)
}

function toMonthKey(value: string) {
  return value.slice(0, 7)
}

function shiftMonthKey(monthKey: string, offset: number) {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(year, month - 1 + offset, 1)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

function normalizeSessionLabel(value: string) {
  return value.trim().replace(/\s+/g, ' ')
}

type SessionEditorFields = Pick<SpecialSessionRow, 'label' | 'startDate' | 'endDate' | 'studentBasePeriod' | 'gradePeriods'>

function hasSessionEditorChanges(previous: SessionEditorFields, next: SessionEditorFields) {
  return previous.label !== next.label
    || previous.startDate !== next.startDate
    || previous.endDate !== next.endDate
    // 学年ごとの講習期間(2026-12-04)。項目の無い講習どうしは両方 null で同じ(今と同じ判定)。
    || JSON.stringify(previous.studentBasePeriod ?? null) !== JSON.stringify(next.studentBasePeriod ?? null)
    || JSON.stringify(previous.gradePeriods ?? null) !== JSON.stringify(next.gradePeriods ?? null)
}

/**
 * 編集を取り消すときに、編集した項目(講習名・期間・学年ごとの期間)だけを編集前の値へ戻す。
 * 提出内容(studentInputs / teacherInputs)など編集欄で触らない項目は今の値のまま(編集中に QR の提出が届いても消さない)。
 */
function restoreSessionEditorFields<T extends SpecialSessionRow>(row: T, previous: SessionEditorFields): T {
  const { studentBasePeriod: _studentBasePeriod, gradePeriods: _gradePeriods, ...rest } = row
  void _studentBasePeriod
  void _gradePeriods
  return {
    ...rest,
    label: previous.label,
    startDate: previous.startDate,
    endDate: previous.endDate,
    ...(previous.studentBasePeriod ? { studentBasePeriod: previous.studentBasePeriod } : {}),
    ...(previous.gradePeriods ? { gradePeriods: previous.gradePeriods } : {}),
  } as T
}

/** 講習の標準の期間(学年ごとの行が無い講習は startDate〜endDate)。期間のカレンダーはこれを変える。 */
function resolveSessionBasePeriod(row: Pick<SpecialSessionRow, 'startDate' | 'endDate' | 'studentBasePeriod' | 'gradePeriods'>): LecturePeriod {
  if (hasLectureGradePeriods(row) && row.studentBasePeriod) return { startDate: row.studentBasePeriod.startDate, endDate: row.studentBasePeriod.endDate }
  return { startDate: row.startDate, endDate: row.endDate }
}

/** カレンダーで期間を選ぶ(1 回目で開始日・2 回目で終了日。前後が逆なら入れ替える)。 */
export function selectPeriodRangeDate(current: LecturePeriod, date: string): LecturePeriod {
  if (!current.startDate || current.endDate) return { startDate: date, endDate: '' }
  return compareDateString(date, current.startDate) < 0
    ? { startDate: date, endDate: current.startDate }
    : { startDate: current.startDate, endDate: date }
}

/** 学年ごとの期間の欄を出すか(フラグ ON かつ講師専用でない講習だけ)。 */
export function shouldShowLectureGradePeriodsEditor(gradePeriodsEnabled: boolean, teacherOnly: boolean) {
  return gradePeriodsEnabled && !teacherOnly
}

/**
 * 一覧の「講習期間」の欄。学年ごとの行がある講習は標準の期間＋学年ごとの期間の添え書き(例 '2026-03-20 〜 2026-04-07（中3: 〜4/14）')。
 * 行の無い講習は今と同じ表示。
 */
export function formatSpecialSessionPeriodCell(row: Pick<SpecialSessionRow, 'startDate' | 'endDate' | 'studentBasePeriod' | 'gradePeriods'>) {
  if (!row.startDate || !row.endDate) return '未設定'
  if (!hasLectureGradePeriods(row)) return `${row.startDate} 〜 ${row.endDate}`
  const base = resolveSessionBasePeriod(row)
  return `${base.startDate} 〜 ${base.endDate}${formatLectureGradePeriodNote(row)}`
}

type SpecialSessionIdentity = Pick<SpecialSessionRow, 'id' | 'label' | 'startDate' | 'endDate'>

function normalizeText(value: unknown) {
  return String(value ?? '').trim()
}

function findSessionWithSameLabel(sessions: SpecialSessionIdentity[], candidate: SpecialSessionIdentity) {
  const normalizedLabel = normalizeSessionLabel(candidate.label)
  if (!normalizedLabel) return null
  return sessions.find((session) => session.id !== candidate.id && normalizeSessionLabel(session.label) === normalizedLabel) ?? null
}

export function findSessionDateRangeConflict(sessions: SpecialSessionIdentity[], candidate: SpecialSessionIdentity) {
  if (!candidate.startDate || !candidate.endDate) return null
  return sessions.find((session) => (
    session.id !== candidate.id
    && session.startDate
    && session.endDate
    && compareDateString(candidate.startDate, session.endDate) <= 0
    && compareDateString(session.startDate, candidate.endDate) <= 0
  )) ?? null
}

/**
 * 講習の期間を保存する前の検査と組み立て(作成・編集の共通・2026-12-04)。順番は
 * 学年ごとの行の検査(validateLectureGradePeriodRows) → 全体の期間の計算(applyLectureGradePeriods) → 既存の検査(同じ講習名・全体の期間の重なり)。
 * rows が空なら学年ごとの項目を消し、startDate / endDate = base(項目の無い講習と同じ形)。
 */
export function resolveSpecialSessionPeriodSave<T extends SpecialSessionRow>(
  sessions: SpecialSessionIdentity[],
  session: T,
  base: LecturePeriod,
  rows: readonly LectureGradePeriodRow[],
): { ok: true; session: T } | { ok: false; message: string } {
  if (rows.length > 0) {
    if (!base.startDate || !base.endDate) return { ok: false, message: '講習期間はカレンダーで開始日と終了日を選択してください。' }
    const rowsMessage = validateLectureGradePeriodRows(rows)
    if (rowsMessage) return { ok: false, message: rowsMessage }
  }
  const next = applyLectureGradePeriods(session, base, rows)
  const message = validateSessionDraftAgainstSessions(sessions, next)
  return message ? { ok: false, message } : { ok: true, session: next }
}

function validateSessionDraftAgainstSessions(sessions: SpecialSessionIdentity[], candidate: SpecialSessionIdentity) {
  const duplicateLabelSession = findSessionWithSameLabel(sessions, candidate)
  if (duplicateLabelSession) {
    return '同じ講習名の特別講習データが既にあります。重複を解消してください。'
  }

  const conflictingSession = findSessionDateRangeConflict(sessions, candidate)
  if (conflictingSession) {
    return `「${conflictingSession.label}」と講習期間が重複しています。同期間の特別講習は作成できません。`
  }

  return ''
}

function normalizeBooleanCell(value: unknown) {
  const normalized = normalizeText(value).toLowerCase()
  return normalized === 'true'
    || normalized === '1'
    || normalized === 'yes'
    || normalized === 'y'
    || normalized === 'on'
    || normalized === '済'
    || normalized === '登録済'
    || normalized === 'はい'
}

function serializeSlotList(slots: string[]) {
  return slots.join(', ')
}

function parseSlotList(value: unknown) {
  return Array.from(new Set(
    normalizeText(value)
      .split(/[\n,、]+/)
      .map((entry) => entry.trim())
      .filter(Boolean),
  )).sort((left, right) => left.localeCompare(right, 'ja', { numeric: true }))
}

function serializeSubjectSlots(subjectSlots: Record<string, number>) {
  return Object.entries(subjectSlots)
    .filter(([, count]) => Number.isFinite(count) && count > 0)
    .sort(([left], [right]) => left.localeCompare(right, 'ja'))
    .map(([subject, count]) => `${subject}:${Math.trunc(count)}`)
    .join(', ')
}

function parseSubjectSlots(value: unknown) {
  return normalizeText(value)
    .split(/[\n,、]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce<Record<string, number>>((accumulator, entry) => {
      const [subjectText, countText = ''] = entry.split(/[:：]/)
      const subject = subjectText.trim()
      const count = Math.max(0, Math.trunc(Number(countText.trim())))
      if (!subject || !Number.isFinite(count) || count <= 0) return accumulator
      accumulator[subject] = count
      return accumulator
    }, {})
}

function normalizeExcelDate(value: unknown, xlsx?: XlsxModule) {
  if (value instanceof Date) {
    const y = value.getFullYear()
    const m = value.getMonth() + 1
    const d = value.getDate()
    if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return ''
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  if (typeof value === 'number') {
    const parsed = xlsx?.SSF?.parse_date_code(value)
    if (!parsed) return ''
    return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
  }

  const text = normalizeText(value)
  if (!text) return ''

  const directMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (directMatch) return text

  const slashMatch = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/)
  if (slashMatch) {
    const [, year, month, day] = slashMatch
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }

  const mdyMatch = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/)
  if (mdyMatch) {
    const [, monthStr, dayStr, yearStr] = mdyMatch
    const year = yearStr.length === 2 ? 2000 + Number(yearStr) : Number(yearStr)
    return `${String(year).padStart(4, '0')}-${monthStr.padStart(2, '0')}-${dayStr.padStart(2, '0')}`
  }

  return ''
}

function formatSlashDate(value: string) {
  const normalized = normalizeExcelDate(value)
  if (!normalized) return ''
  const [year, month, day] = normalized.split('-').map(Number)
  return `${year}/${month}/${day}`
}

function normalizeTimestampText(value: unknown) {
  const text = normalizeText(value)
  if (!text) return ''
  const matched = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/)
  if (!matched) return text
  const [, year, month, day, hour = '00', minute = '00'] = matched
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')} ${hour.padStart(2, '0')}:${minute}`
}

function formatSlashTimestamp(value: string) {
  const normalized = normalizeTimestampText(value)
  if (!normalized) return ''
  const [datePart, timePart = '00:00'] = normalized.split(' ')
  return `${formatSlashDate(datePart)} ${timePart}`
}

function toWorkbookDateCellValue(value: unknown) {
  const normalized = normalizeExcelDate(value)
  if (!normalized) return ''

  const [yearText, monthText, dayText] = normalized.split('-')
  return new Date(Number(yearText), Number(monthText) - 1, Number(dayText))
}

function createWorkbookSheet(xlsx: XlsxModule, rows: Record<string, unknown>[], dateColumns: string[] = [], headers: string[] = []) {
  const normalizedRows = rows.map((row) => {
    const orderedKeys = headers.length > 0 ? headers : Object.keys(row)
    const nextRow: Record<string, unknown> = Object.fromEntries(orderedKeys.map((key) => [key, row[key] ?? '']))
    for (const column of dateColumns) {
      if (!(column in nextRow)) continue
      nextRow[column] = toWorkbookDateCellValue(nextRow[column])
    }
    return nextRow
  })

  const resolvedHeaders = headers.length > 0 ? headers : (rows[0] ? Object.keys(rows[0]) : [])
  const sheet = normalizedRows.length > 0
    ? xlsx.utils.json_to_sheet(normalizedRows, { cellDates: true })
    : xlsx.utils.aoa_to_sheet([resolvedHeaders])

  for (const column of dateColumns) {
    const columnIndex = resolvedHeaders.indexOf(column)
    if (columnIndex < 0) continue

    for (let rowIndex = 0; rowIndex < normalizedRows.length; rowIndex += 1) {
      const cellRef = xlsx.utils.encode_cell({ r: rowIndex + 1, c: columnIndex })
      const cell = sheet[cellRef]
      if (!cell || !(cell.v instanceof Date)) continue
      cell.z = 'yyyy/m/d'
    }
  }

  return sheet
}

const specialSessionHeaders = ['講習ID', '講習名', '開始日', '終了日', '作成日時', '更新日時']
const studentInputHeaders = ['講習ID', '講習名', '生徒ID', '生徒名', '参加不可コマ', '希望科目数', '通常のみ', '希望科目数提出済', '入力更新日時']
const teacherInputHeaders = ['講習ID', '講習名', '講師ID', '講師名', '参加不可コマ', '講師予定提出済', '入力更新日時']

function buildStudentInputRows(sessions: SpecialSessionRow[], students: StudentRow[]) {
  const studentMap = new Map(students.map((student) => [student.id, getStudentDisplayName(student)]))
  return sessions.flatMap((session) => Object.entries(session.studentInputs).map(([studentId, input]) => ({
    講習ID: session.id,
    講習名: session.label,
    生徒ID: studentId,
    生徒名: studentMap.get(studentId) ?? studentId,
    参加不可コマ: serializeSlotList(input.unavailableSlots),
    希望科目数: serializeSubjectSlots(input.subjectSlots),
    通常のみ: input.regularOnly,
    希望科目数提出済: input.countSubmitted,
    入力更新日時: formatSlashTimestamp(input.updatedAt),
  })))
}

export function buildTemplateSpecialSessions(sessions: SpecialSessionRow[], students: StudentRow[], teachers: TeacherRow[]) {
  if (sessions.length === 0) return sessions

  const firstSession = sessions[0]
  if (!firstSession) return sessions

  const firstStudent = students[0]
  const firstTeacher = teachers[0]
  const startDate = parseDateString(firstSession.startDate)
  const secondDate = toDateString(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1))
  const thirdDate = toDateString(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 2))

  return sessions.map((session, index) => {
    if (index !== 0) return session
    return {
      ...session,
      studentInputs: firstStudent ? {
        [firstStudent.id]: {
          unavailableSlots: [`${firstSession.startDate}_2`],
          regularBreakSlots: [],
          subjectSlots: { 数: 2, 英: 1 },
          regularOnly: false,
          countSubmitted: true,
          updatedAt: `${firstSession.startDate} 10:00`,
        },
      } : {},
      teacherInputs: firstTeacher ? {
        [firstTeacher.id]: {
          unavailableSlots: [`${secondDate}_2`, `${thirdDate}_3`],
          countSubmitted: true,
          updatedAt: `${firstSession.startDate} 10:30`,
        },
      } : {},
    }
  })
}

function buildTeacherInputRows(sessions: SpecialSessionRow[], teachers: TeacherRow[]) {
  const teacherMap = new Map(teachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)]))
  return sessions.flatMap((session) => Object.entries(session.teacherInputs).map(([teacherId, input]) => ({
    講習ID: session.id,
    講習名: session.label,
    講師ID: teacherId,
    講師名: teacherMap.get(teacherId) ?? teacherId,
    参加不可コマ: serializeSlotList(input.unavailableSlots),
    講師予定提出済: input.countSubmitted,
    入力更新日時: formatSlashTimestamp(input.updatedAt),
  })))
}

function createSessionId() {
  return `session_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export function buildSpecialSessionWorkbook(xlsx: XlsxModule, sessions: SpecialSessionRow[], students: StudentRow[], teachers: TeacherRow[]) {
  const workbook = xlsx.utils.book_new()

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, sessions.map((row) => ({
    講習ID: row.id,
    講習名: row.label,
    // 学年ごとの期間がある講習は標準の期間を書く(取り込みでは開始日・終了日を標準の期間として読むので、往復しても全体へ広がらない・2026-12-04)。
    開始日: resolveSessionBasePeriod(row).startDate,
    終了日: resolveSessionBasePeriod(row).endDate,
    作成日時: formatSlashTimestamp(row.createdAt),
    更新日時: formatSlashTimestamp(row.updatedAt),
  })), ['開始日', '終了日'], specialSessionHeaders), '特別講習')

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, buildStudentInputRows(sessions, students), [], studentInputHeaders), '生徒日程入力')

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, buildTeacherInputRows(sessions, teachers), [], teacherInputHeaders), '講師日程入力')

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, [
    { 項目: '講習ID/講習名', 説明: '講習ID を優先して取り込みます。講習名だけでも既存講習へ照合します。' },
    { 項目: '開始日/終了日', 説明: '2026/3/21 のようなスラッシュ表記または Excel の日付セルで入力できます。' },
    { 項目: '作成日時/更新日時', 説明: '必要な場合のみ 2026/3/21 09:30 のように入力します。空欄ならアプリ側で補います。' },
    { 項目: '生徒日程入力', 説明: '参加不可コマは `2026-03-23_1, 2026-03-24_2` のように、希望科目数は `数:2, 英:1` のように入力します。' },
    { 項目: '講師日程入力', 説明: '参加不可コマは `2026-03-23_1, 2026-03-24_2` のように入力します。' },
  ]), '説明')

  return workbook
}

function resolveSessionIdentity(row: Record<string, unknown>, sessionsById: Map<string, SpecialSessionRow>, sessionsByLabel: Map<string, SpecialSessionRow>) {
  const sessionId = normalizeText(row['講習ID'])
  if (sessionId && sessionsById.has(sessionId)) return sessionsById.get(sessionId) ?? null

  const label = normalizeSessionLabel(normalizeText(row['講習名']))
  if (label && sessionsByLabel.has(label)) return sessionsByLabel.get(label) ?? null

  return null
}

// options.schedulePublishToggleEnabled: 機能フラグ lectureSchedulePublishToggle。ON の教室では Excel で**新しく増えた講習**も
// 画面から作ったときと同じく非公開で始める(resolveNewSpecialSessionScheduleFields・2026-11-03 レビュー指摘 M1)。
export function parseSpecialSessionWorkbook(xlsx: XlsxModule, workbook: import('xlsx').WorkBook, fallback: SpecialSessionRow[], options: { schedulePublishToggleEnabled?: boolean } = {}) {
  const sheet = workbook.Sheets['特別講習']
  if (!sheet) return fallback

  const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
  const existingByLabel = new Map(fallback.map((row) => [normalizeSessionLabel(row.label), row]))
  const existingById = new Map(fallback.map((row) => [row.id, row]))
  const timestamp = updateTimestamp()

  const importedSessions = rows
    .map((row) => {
      const label = normalizeSessionLabel(normalizeText(row['講習名']))
      const startDate = normalizeExcelDate(row['開始日'], xlsx)
      const endDate = normalizeExcelDate(row['終了日'], xlsx)
      if (!label || !startDate || !endDate) return null

      const existing = existingByLabel.get(label)
      // 学年ごとの講習期間(2026-12-04)も Excel に列を持たない。講師専用と同じく講習 ID で照合し(ID の列が空の行だけ名前で照合)、
      // 既存講習の行を残す。開始日・終了日の列は標準の期間として読み、全体の期間を計算し直す。Excel で新しく増えた講習には付けない。
      const existingForGradePeriods = normalizeText(row['講習ID']) ? existingById.get(normalizeText(row['講習ID'])) : existing

      const importedRow = {
        id: normalizeText(row['講習ID']) || existing?.id || createSessionId(),
        label,
        startDate,
        endDate,
        teacherInputs: existing?.teacherInputs ?? {},
        studentInputs: existing?.studentInputs ?? {},
        createdAt: normalizeTimestampText(row['作成日時']) || existing?.createdAt || timestamp,
        updatedAt: normalizeTimestampText(row['更新日時']) || timestamp,
        // 日程公開(2026-11-03)は Excel に列を持たない。取り込みで既存講習の公開状態を落とさない(落とすと公開にした講習が未設定=非公開に戻る・2026-11-08〜)。
        // 新しく増えた講習(同じ講習名が無い)は画面から作ったときと同じ初期値(フラグ ON なら非公開)。
        ...(existing
          ? (existing.schedulePublished !== undefined ? { schedulePublished: existing.schedulePublished } : {})
          : resolveNewSpecialSessionScheduleFields(options.schedulePublishToggleEnabled === true)),
        // 講師専用(2026-11-03)も Excel に列を持たない。既存講習の印は落とさない(落とすと生徒側へ急に出る)。
        // Excel で新しく増えた講習には付けない(付けられるのは画面の作成欄だけ)。
        // ★講習 ID で照合する(レビュー指摘 L-1: 名前だけだと、名前を変えた行で印が落ちて生徒側へ急に出る・別 ID の同名の行が印を受け継ぐ)。
        //   講習 ID の列が空の行だけ名前で照合する。
        ...(isTeacherOnlySpecialSession(normalizeText(row['講習ID']) ? existingById.get(normalizeText(row['講習ID'])) : existing) ? { teacherOnly: true } : {}),
      } as SpecialSessionRow
      return existingForGradePeriods && hasLectureGradePeriods(existingForGradePeriods)
        ? applyLectureGradePeriods(importedRow, { startDate, endDate }, existingForGradePeriods.gradePeriods ?? [])
        : importedRow
    })
    .filter((row): row is SpecialSessionRow => Boolean(row))

  const importedById = new Map(importedSessions.map((session) => [session.id, session]))
  const importedByLabel = new Map(importedSessions.map((session) => [normalizeSessionLabel(session.label), session]))

  const studentInputSheet = workbook.Sheets['生徒日程入力']
  if (studentInputSheet) {
    const studentInputRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(studentInputSheet, { defval: '' })
    const nextStudentInputsBySessionId = new Map(importedSessions.map((session) => [session.id, {} as SpecialSessionRow['studentInputs']]))

    for (const row of studentInputRows) {
      const session = resolveSessionIdentity(row, importedById, importedByLabel)
      const studentId = normalizeText(row['生徒ID'])
      if (!session || !studentId) continue
      // 講師専用の講習には生徒の入力を取り込まない(生徒側から全部隠す講習に希望数や不可コマが入ると未消化講習へ出てしまう)。
      if (isTeacherOnlySpecialSession(session)) continue

      nextStudentInputsBySessionId.get(session.id)![studentId] = {
        unavailableSlots: parseSlotList(row['参加不可コマ']),
        // 「後から出席可能に変更」(黄色)は Excel 往復の対象外。regularBreakSlots と同じく既存値を保全する
        // (Excel 再取込で黄色が剥がれるのを防ぐ・2026-07-18)。
        reopenedSlots: importedById.get(session.id)?.studentInputs[studentId]?.reopenedSlots ?? [],
        regularBreakSlots: importedById.get(session.id)?.studentInputs[studentId]?.regularBreakSlots ?? [],
        subjectSlots: normalizeBooleanCell(row['通常のみ']) ? {} : parseSubjectSlots(row['希望科目数']),
        regularOnly: normalizeBooleanCell(row['通常のみ']),
        countSubmitted: normalizeBooleanCell(row['希望科目数提出済']),
        updatedAt: normalizeTimestampText(row['入力更新日時']) || session.updatedAt || timestamp,
      }
    }

    importedSessions.forEach((session, index) => {
      importedSessions[index] = {
        ...session,
        studentInputs: nextStudentInputsBySessionId.get(session.id) ?? {},
      }
    })
  }

  const teacherInputSheet = workbook.Sheets['講師日程入力']
  if (teacherInputSheet) {
    const teacherInputRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(teacherInputSheet, { defval: '' })
    const nextTeacherInputsBySessionId = new Map(importedSessions.map((session) => [session.id, {} as SpecialSessionRow['teacherInputs']]))

    for (const row of teacherInputRows) {
      const session = resolveSessionIdentity(row, importedById, importedByLabel)
      const teacherId = normalizeText(row['講師ID'])
      if (!session || !teacherId) continue

      nextTeacherInputsBySessionId.get(session.id)![teacherId] = {
        unavailableSlots: parseSlotList(row['参加不可コマ']),
        // 「後から出席可能に変更」(黄色)は Excel 往復の対象外。既存値を保全する(2026-07-18)。
        reopenedSlots: importedById.get(session.id)?.teacherInputs[teacherId]?.reopenedSlots ?? [],
        countSubmitted: normalizeBooleanCell(row['講師予定提出済']),
        updatedAt: normalizeTimestampText(row['入力更新日時']) || session.updatedAt || timestamp,
      }
    }

    importedSessions.forEach((session, index) => {
      importedSessions[index] = {
        ...session,
        teacherInputs: nextTeacherInputsBySessionId.get(session.id) ?? {},
      }
    })
  }

  return importedSessions
}

function isDateInRange(date: string, startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return false
  return compareDateString(date, startDate) >= 0 && compareDateString(date, endDate) <= 0
}

function resolveSeasonalDraftTemplate(today = new Date()) {
  const month = today.getMonth() + 1
  if (month <= 4) {
    return { label: `${today.getFullYear()} 春期講習`, startDate: `${today.getFullYear()}-03-20`, endDate: `${today.getFullYear()}-04-07` }
  }
  if (month <= 9) {
    return { label: `${today.getFullYear()} 夏期講習`, startDate: `${today.getFullYear()}-07-21`, endDate: `${today.getFullYear()}-08-28` }
  }
  return { label: `${today.getFullYear()} 冬期講習`, startDate: `${today.getFullYear()}-12-24`, endDate: `${today.getFullYear() + 1}-01-07` }
}

function createDraft(today = new Date()): SessionDraft {
  const template = resolveSeasonalDraftTemplate(today)
  return {
    label: template.label,
    startDate: template.startDate,
    endDate: template.endDate,
  }
}

function updateTimestamp() {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
}

function DateCalendar({ visibleStartMonth, selectedDates, onDateClick, rangeStart, rangeEnd, testIdPrefix, showRange = false }: DateCalendarProps) {
  const monthStarts = [visibleStartMonth, shiftMonthKey(visibleStartMonth, 1)]

  return (
    <div className="special-session-calendar-grid">
      {monthStarts.map((monthStart) => {
        const [year, month] = monthStart.split('-').map(Number)
        const firstDay = new Date(year, month - 1, 1)
        const firstWeekday = toMondayWeekdayIndex(firstDay.getDay())
        const daysInMonth = new Date(year, month, 0).getDate()
        const cells = Array.from({ length: firstWeekday + daysInMonth }, (_, index) => {
          if (index < firstWeekday) return null
          return toDateString(new Date(year, month - 1, index - firstWeekday + 1))
        })

        return (
          <section key={monthStart} className="special-session-calendar-month">
            <div className="special-session-calendar-head">{formatMonthLabel(monthStart)}</div>
            <div className="special-session-calendar-weekdays">
              {weekdayLabels.map((label) => <span key={label}>{label}</span>)}
            </div>
            <div className="special-session-calendar-days">
              {cells.map((date, index) => {
                if (!date) return <span key={`${monthStart}_blank_${index}`} className="special-session-calendar-empty" />

                const isSelected = selectedDates.includes(date)
                const isRangeEdge = date === rangeStart || date === rangeEnd
                const isInRange = showRange && isDateInRange(date, rangeStart, rangeEnd)

                return (
                  <button
                    key={date}
                    type="button"
                    className={[
                      'special-session-date-button',
                      'tone-blue',
                      isSelected ? 'is-selected' : '',
                      isRangeEdge ? 'is-range-edge' : '',
                      isInRange ? 'is-in-range' : '',
                    ].filter(Boolean).join(' ')}
                    onClick={() => onDateClick(date)}
                    data-testid={`${testIdPrefix}-${date}`}
                    aria-pressed={isSelected}
                  >
                    {date.slice(-2)}
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function formatMonthDayLabel(value: string) {
  const date = parseDateString(value)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

type LectureGradePeriodsEditorProps = {
  /** 'special-data-draft'(作成欄) / `special-data-session-${id}`(編集欄)。 */
  testIdPrefix: string
  open: boolean
  onToggle: () => void
  rows: LectureGradePeriodRow[]
  onChangeRows: (rows: LectureGradePeriodRow[]) => void
  /** 標準の期間(期間のカレンダーで選んだもの)。 */
  base: LecturePeriod
  visibleStartMonth: string
}

/** 学年ごとに期間を変える欄(spec-special-session-submission §A-2-3・2026-12-04)。 */
function LectureGradePeriodsEditor({ testIdPrefix, open, onToggle, rows, onChangeRows, base, visibleStartMonth }: LectureGradePeriodsEditorProps) {
  const baseComplete = Boolean(base.startDate && base.endDate)
  const overall = baseComplete ? computeLectureOverallPeriod(base, rows) : null
  const newSchoolYearText = overall ? describeNewSchoolYearGrades(overall, rows.flatMap((row) => row.grades)) : ''
  const updateRow = (index: number, nextRow: LectureGradePeriodRow) => onChangeRows(rows.map((row, rowIndex) => (rowIndex === index ? nextRow : row)))
  // 行ごとの表示月(画面だけの状態・講習データには書かない)。押していない行は undefined のまま上のカレンダーの月に従う。
  const [rowStartMonths, setRowStartMonths] = useState<(string | undefined)[]>([])
  const shiftRowMonth = (index: number, delta: number) => setRowStartMonths((current) => {
    const next = Array.from({ length: Math.max(current.length, index + 1) }, (_, rowIndex) => current[rowIndex])
    next[index] = shiftMonthKey(next[index] ?? visibleStartMonth, delta)
    return next
  })
  const removeRow = (index: number) => {
    // 後ろの行の表示月も 1 つ詰める。
    setRowStartMonths((current) => current.filter((_, rowIndex) => rowIndex !== index))
    onChangeRows(rows.filter((_, rowIndex) => rowIndex !== index))
  }
  const addRow = () => {
    // 足す行に、前にその位置にあった行の表示月が残らないようにする。
    setRowStartMonths((current) => current.slice(0, rows.length))
    onChangeRows([...rows, { grades: [], startDate: '', endDate: '' }])
  }

  return (
    <section className="special-session-grade-periods" data-testid={`${testIdPrefix}-grade-periods`}>
      <button
        className="secondary-button slim special-session-grade-periods-toggle"
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        data-testid={`${testIdPrefix}-grade-periods-toggle`}
      >
        {open ? '▼' : '▶'} 学年ごとに期間を変える（指定しない学年は標準の期間）
      </button>
      {open ? (
        <div className="special-session-grade-periods-body" data-testid={`${testIdPrefix}-grade-periods-body`}>
          {rows.map((row, index) => (
            <div key={index} className="special-session-grade-period-row" data-testid={`${testIdPrefix}-grade-period-${index}`}>
              <div className="special-session-grade-buttons">
                {LECTURE_GRADE_PERIOD_GRADES.map((grade) => {
                  const selected = row.grades.includes(grade)
                  return (
                    <button
                      key={grade}
                      type="button"
                      className={`secondary-button slim special-session-grade-button${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      onClick={() => updateRow(index, {
                        ...row,
                        grades: selected
                          ? row.grades.filter((entry) => entry !== grade)
                          : LECTURE_GRADE_PERIOD_GRADES.filter((entry) => entry === grade || row.grades.includes(entry)),
                      })}
                      data-testid={`${testIdPrefix}-grade-period-${index}-grade-${grade}`}
                    >
                      {grade}
                    </button>
                  )
                })}
              </div>
              <div className="special-session-picker-head">
                <p>{row.startDate && row.endDate ? `${formatDateLabel(row.startDate)} 〜 ${formatDateLabel(row.endDate)}` : row.startDate ? `${formatDateLabel(row.startDate)} を開始日にしました。終了日を選択してください。` : 'この行の開始日と終了日を順にクリックしてください。'}</p>
                <div className="basic-data-row-actions">
                  <button className="secondary-button slim" type="button" onClick={() => shiftRowMonth(index, -1)} data-testid={`${testIdPrefix}-grade-period-${index}-prev-month`}>前月</button>
                  <button className="secondary-button slim" type="button" onClick={() => shiftRowMonth(index, 1)} data-testid={`${testIdPrefix}-grade-period-${index}-next-month`}>次月</button>
                  <button className="secondary-button slim" type="button" onClick={() => removeRow(index)} data-testid={`${testIdPrefix}-grade-period-${index}-remove`}>この行を消す</button>
                </div>
              </div>
              <DateCalendar
                visibleStartMonth={rowStartMonths[index] ?? visibleStartMonth}
                selectedDates={[row.startDate, row.endDate].filter(Boolean)}
                onDateClick={(date) => updateRow(index, { ...row, ...selectPeriodRangeDate(row, date) })}
                rangeStart={row.startDate}
                rangeEnd={row.endDate}
                testIdPrefix={`${testIdPrefix}-grade-period-${index}-date`}
                showRange
              />
            </div>
          ))}
          <div className="basic-data-row-actions">
            <button className="secondary-button slim" type="button" onClick={addRow} data-testid={`${testIdPrefix}-grade-period-add`}>＋ 別の期間を足す</button>
          </div>
          {newSchoolYearText ? <p className="special-session-grade-periods-note" data-testid={`${testIdPrefix}-grade-periods-new-school-year`}>{newSchoolYearText}</p> : null}
          {overall ? (
            <p className="special-session-grade-periods-note" data-testid={`${testIdPrefix}-grade-periods-teacher-period`}>
              {`講師の期間: ${formatMonthDayLabel(overall.startDate)} 〜 ${formatMonthDayLabel(overall.endDate)}（全学年を合わせた期間）`}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export function SpecialSessionScreen({ sessions, students: _students, teachers: _teachers, onUpdateSessions, onBackToBoard, onOpenBasicData, onOpenAutoAssignRules, onOpenBackupRestore, onLogout, schedulePublishToggleEnabled = false, teacherOnlyEnabled = false, gradePeriodsEnabled = false, confirmStudentPeriodChange }: SpecialSessionScreenProps) {
  const [draft, setDraft] = useState<SessionDraft>(() => createDraft())
  const [statusMessage, setStatusMessage] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingSessionSnapshots, setEditingSessionSnapshots] = useState<Record<string, SessionEditorFields>>({})
  // 学年ごとの講習期間(2026-12-04)。編集中の行は「編集完了」まで画面の中だけに持つ(途中の空の行を講習へ書かない)。
  const [editingGradeRows, setEditingGradeRows] = useState<Record<string, LectureGradePeriodRow[]>>({})
  const [editingGradeOpen, setEditingGradeOpen] = useState<Record<string, boolean>>({})
  const [draftGradeOpen, setDraftGradeOpen] = useState(false)
  const [draftVisibleStartMonth, setDraftVisibleStartMonth] = useState(() => toMonthKey(createDraft().startDate))
  const [editingVisibleStartMonths, setEditingVisibleStartMonths] = useState<Record<string, string>>({})
  const sortedSessions = useMemo(() => sortSpecialSessionsForList(sessions), [sessions])

  const updateSession = (id: string, patch: Partial<SpecialSessionRow>) => {
    onUpdateSessions((current) => current.map((row) => (row.id === id ? { ...row, ...patch, updatedAt: editingSessionId === id ? row.updatedAt : updateTimestamp() } : row)))
  }

  const updateSessionRange = (id: string, date: string) => {
    onUpdateSessions((current) => current.map((row) => {
      if (row.id !== id) return row
      // 学年ごとの期間がある講習は、カレンダーで標準の期間を変え、全体の期間を計算し直す(2026-12-04)。行の無い講習は下の今までどおり。
      if (hasLectureGradePeriods(row)) {
        const nextBase = selectPeriodRangeDate(resolveSessionBasePeriod(row), date)
        return { ...applyLectureGradePeriods(row, nextBase, row.gradePeriods ?? []), updatedAt: editingSessionId === id ? row.updatedAt : updateTimestamp() }
      }
      if (!row.startDate || row.endDate) {
        return { ...row, startDate: date, endDate: '', updatedAt: editingSessionId === id ? row.updatedAt : updateTimestamp() }
      }

      const [startDate, endDate] = compareDateString(date, row.startDate) < 0 ? [date, row.startDate] : [row.startDate, date]
      return { ...row, startDate, endDate, updatedAt: editingSessionId === id ? row.updatedAt : updateTimestamp() }
    }))
  }

  const openSessionEditor = (id: string) => {
    const session = sessions.find((row) => row.id === id)
    if (!session) return

    setEditingSessionSnapshots((current) => ({
      ...current,
      [id]: {
        label: session.label,
        startDate: session.startDate,
        endDate: session.endDate,
        ...(session.studentBasePeriod ? { studentBasePeriod: session.studentBasePeriod } : {}),
        ...(session.gradePeriods ? { gradePeriods: session.gradePeriods } : {}),
      },
    }))
    setEditingGradeRows((current) => ({ ...current, [id]: (session.gradePeriods ?? []).map((row) => ({ ...row, grades: [...row.grades] })) }))
    // 行のある講習は開いた状態で出す(行が隠れたまま保存されないように)。行の無い講習は閉じて出す(既定)。
    setEditingGradeOpen((current) => ({ ...current, [id]: hasLectureGradePeriods(session) }))
    setEditingSessionId(id)
  }

  const clearSessionEditorState = (id: string) => {
    const dropKey = <T,>(current: Record<string, T>) => {
      if (!(id in current)) return current
      const next = { ...current }
      delete next[id]
      return next
    }
    setEditingSessionSnapshots(dropKey)
    setEditingGradeRows(dropKey)
    setEditingGradeOpen(dropKey)
  }

  const closeSessionEditor = (id: string) => {
    const previous = editingSessionSnapshots[id]
    const session = sessions.find((row) => row.id === id)
    // 学年ごとの行(編集欄の行。フラグ OFF・講師専用では欄を出さないので保存済みの行のまま)。
    const gradeRows = editingGradeRows[id] ?? session?.gradePeriods ?? []
    const usesGradePeriods = Boolean(session && (gradeRows.length > 0 || hasLectureGradePeriods(session)))

    const revertEditor = (message: string) => {
      if (!previous) return
      onUpdateSessions((current) => current.map((row) => (row.id === id ? restoreSessionEditorFields(row, previous) : row)))
      setEditingGradeRows((current) => ({ ...current, [id]: (previous.gradePeriods ?? []).map((row) => ({ ...row, grades: [...row.grades] })) }))
      setStatusMessage(message)
    }

    if (previous && session) {
      const base = resolveSessionBasePeriod(session)
      const candidate = usesGradePeriods ? applyLectureGradePeriods(session, base, gradeRows) : session
      if (hasSessionEditorChanges(previous, candidate)) {
        // 学年ごとの期間を使う講習は、行の検査 → 全体の期間の計算 → 同じ講習名・全体の期間の重なりの検査(resolveSpecialSessionPeriodSave)。
        // 使わない講習は今までどおり(講習をそのまま既存の検査へ)。
        const resolved = usesGradePeriods ? resolveSpecialSessionPeriodSave(sessions, session, base, gradeRows) : null
        const validationMessage = resolved
          ? (resolved.ok ? '' : resolved.message)
          : validateSessionDraftAgainstSessions(sessions, session)
        if (validationMessage) {
          revertEditor(validationMessage)
          return
        }
        if (confirmStudentPeriodChange && !confirmStudentPeriodChange(restoreSessionEditorFields(session, previous), candidate)) {
          revertEditor('特別講習データの変更を取り消しました。')
          return
        }
        onUpdateSessions((current) => current.map((row) => {
          if (row.id !== id) return row
          return usesGradePeriods
            ? { ...applyLectureGradePeriods(row, base, gradeRows), updatedAt: updateTimestamp() }
            : { ...row, updatedAt: updateTimestamp() }
        }))
        setStatusMessage('特別講習データを更新しました。')
      }
    }

    clearSessionEditorState(id)
    setEditingSessionId((current) => (current === id ? null : current))
  }

  // 日程公開トグル(オーナー確定 2026-11-03)。切り替える前に、保護者から見えるものが変わることを確認する。
  const toggleSchedulePublished = (row: SpecialSessionRow) => {
    const nextPublished = !isSpecialSessionSchedulePublished(row)
    const confirmText = nextPublished
      ? `「${row.label}」の日程を公開します。\n提出用QRと保護者QRに、組んだ講習の日程が表示されるようになります(保護者QRは盤面を保存したあとに反映)。よろしいですか？`
      : `「${row.label}」の日程を非公開に戻します。\n提出用QRと保護者QRから、講習の日程が見えなくなります。よろしいですか？`
    if (!window.confirm(confirmText)) return
    onUpdateSessions((current) => setSpecialSessionSchedulePublished(current, row.id, nextPublished, updateTimestamp()))
    setStatusMessage(nextPublished ? `「${row.label}」の日程を公開しました。` : `「${row.label}」の日程を非公開にしました。`)
  }

  const removeSession = (id: string) => {
    if (!window.confirm('この特別講習データを削除します。よろしいですか？')) {
      setStatusMessage('特別講習データの削除をキャンセルしました。')
      return
    }
    onUpdateSessions((current) => current.filter((row) => row.id !== id))
    clearSessionEditorState(id)
    setEditingSessionId((current) => (current === id ? null : current))
    setStatusMessage('特別講習データを削除しました。')
  }

  const handleDraftRangeSelect = (date: string) => {
    setDraft((current) => {
      if (!current.startDate || current.endDate) {
        setDraftVisibleStartMonth(toMonthKey(date))
        return { ...current, startDate: date, endDate: '' }
      }

      const [startDate, endDate] = compareDateString(date, current.startDate) < 0 ? [date, current.startDate] : [current.startDate, date]
      setDraftVisibleStartMonth(toMonthKey(startDate))
      return { ...current, startDate, endDate }
    })
  }

  const clearDraftRange = () => {
    setDraft((current) => ({ ...current, startDate: '', endDate: '' }))
  }

  const openCreateForm = () => {
    const nextDraft = createDraft()
    setDraft(nextDraft)
    setDraftVisibleStartMonth(toMonthKey(nextDraft.startDate))
    setDraftGradeOpen(false)
    setShowCreateForm(true)
  }

  const shiftEditingVisibleMonth = (id: string, offset: number, fallbackDate: string) => {
    setEditingVisibleStartMonths((current) => {
      const base = current[id] ?? toMonthKey(fallbackDate)
      return { ...current, [id]: shiftMonthKey(base, offset) }
    })
  }

  const createSession = () => {
    const normalizedLabel = normalizeSessionLabel(draft.label)
    if (!normalizedLabel) {
      setStatusMessage('講習名を入力してください。')
      return
    }
    if (!draft.startDate || !draft.endDate) {
      setStatusMessage('講習期間はカレンダーで開始日と終了日を選択してください。')
      return
    }
    // 学年ごとの行は欄を出しているとき(フラグ ON かつ講師専用でない)だけ付ける(2026-12-04)。
    const draftGradeRows = shouldShowLectureGradePeriodsEditor(gradePeriodsEnabled, teacherOnlyEnabled && draft.teacherOnly === true)
      ? draft.gradeRows ?? []
      : []
    const timestamp = updateTimestamp()
    const newSessionBase: SpecialSessionRow = {
      id: createSessionId(),
      label: normalizedLabel,
      startDate: draft.startDate,
      endDate: draft.endDate,
      teacherInputs: {},
      studentInputs: {},
      createdAt: timestamp,
      updatedAt: timestamp,
      // 講師専用の講習は公開トグルを出さないので非公開で始めない(項目を付けない=公開扱い・レビュー指摘 M-2)。
      ...resolveNewSpecialSessionScheduleFields(schedulePublishToggleEnabled && !(teacherOnlyEnabled && draft.teacherOnly === true)),
      ...resolveNewSpecialSessionTeacherOnlyFields(teacherOnlyEnabled, draft.teacherOnly === true),
    }
    const resolved = resolveSpecialSessionPeriodSave(sessions, newSessionBase, { startDate: draft.startDate, endDate: draft.endDate }, draftGradeRows)
    if (!resolved.ok) {
      setStatusMessage(resolved.message)
      return
    }
    const newSession = resolved.session
    onUpdateSessions((current) => [newSession, ...current])
    const nextDraft = createDraft()
    setDraft(nextDraft)
    setDraftVisibleStartMonth(toMonthKey(nextDraft.startDate))
    setShowCreateForm(false)
    setStatusMessage(teacherOnlyEnabled && draft.teacherOnly === true ? '講師専用の特別講習データを追加しました。' : '特別講習データを追加しました。')
  }

  return (
    <div className="page-shell page-shell-basic-data">
      <section className="toolbar-panel" aria-label="特別講習データの操作バー">
        <div className="toolbar-row toolbar-row-primary">
          <div className="toolbar-group toolbar-group-compact">
            <AppMenu
              currentScreen="special-data"
              onNavigate={(screen) => {
                if (screen === 'board') onBackToBoard()
                if (screen === 'basic-data') onOpenBasicData()
                if (screen === 'auto-assign-rules') onOpenAutoAssignRules()
                if (screen === 'backup-restore') onOpenBackupRestore()
              }}
              buttonTestId="special-data-menu-button"
              boardItemTestId="special-data-menu-open-board-button"
              basicDataItemTestId="special-data-menu-open-basic-data-button"
              autoAssignRulesItemTestId="special-data-menu-open-auto-assign-rules-button"
              backupRestoreItemTestId="special-data-menu-open-backup-button"
              footerActionLabel="ログアウト"
              onFooterActionClick={onLogout}
              footerActionTestId="special-data-menu-logout-button"
            />
          </div>
        </div>
        {statusMessage ? (
          <div className="toolbar-row toolbar-row-secondary">
            <div className="toolbar-status" data-testid="special-data-status">{statusMessage}</div>
          </div>
        ) : null}
      </section>

      <main className="page-main page-main-board-only">
        <section className="board-panel board-panel-unified special-session-panel" data-testid="special-data-screen">
          <div className="basic-data-header">
            <div>
              <h2>講習設定</h2>
              <p className="basic-data-subcopy">ここでは講習名と期間だけを登録します。欠席不可コマ・希望科目数は日程表とQRから登録します。</p>
            </div>
          </div>

          <section className="basic-data-section-card">
            <div className="special-session-list-header">
              <div className="basic-data-card-head">
                <h3>特別講習一覧</h3>
              </div>
              <button className="primary-button" type="button" onClick={() => (showCreateForm ? setShowCreateForm(false) : openCreateForm())} data-testid="special-data-toggle-create-button">
                {showCreateForm ? '作成フォームを閉じる' : '新規作成'}
              </button>
            </div>

            {showCreateForm ? (
              <section className="basic-data-section-card" data-testid="special-data-create-form">
                <div className="basic-data-card-head">
                  <h3>新しい特別講習を作成</h3>
                </div>
                <div className="special-session-name-row">
                  <label className="basic-data-inline-field basic-data-inline-field-medium special-session-inline-label">
                    <span>講習名</span>
                    <input value={draft.label} onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))} placeholder="2027 春期講習" data-testid="special-data-draft-label" />
                  </label>
                </div>
                <section className="special-session-picker-panel">
                  <div className="special-session-picker-head">
                    <div>
                      <strong>講習期間</strong>
                      <p>{draft.startDate && draft.endDate ? `${formatDateLabel(draft.startDate)} 〜 ${formatDateLabel(draft.endDate)}` : draft.startDate ? `${formatDateLabel(draft.startDate)} を開始日にしました。終了日を選択してください。` : '開始日と終了日を順にクリックしてください。'}</p>
                    </div>
                    <div className="basic-data-row-actions">
                      <button className="secondary-button slim" type="button" onClick={() => setDraftVisibleStartMonth((current) => shiftMonthKey(current, -1))}>前月</button>
                      <button className="secondary-button slim" type="button" onClick={() => setDraftVisibleStartMonth((current) => shiftMonthKey(current, 1))}>次月</button>
                      <button className="secondary-button slim" type="button" onClick={clearDraftRange} data-testid="special-data-clear-period-button">期間クリア</button>
                    </div>
                  </div>
                  <DateCalendar
                    visibleStartMonth={draftVisibleStartMonth}
                    selectedDates={[draft.startDate, draft.endDate].filter(Boolean)}
                    onDateClick={handleDraftRangeSelect}
                    rangeStart={draft.startDate}
                    rangeEnd={draft.endDate}
                    testIdPrefix="special-data-period-date"
                    showRange
                  />
                </section>
                {shouldShowLectureGradePeriodsEditor(gradePeriodsEnabled, teacherOnlyEnabled && draft.teacherOnly === true) ? (
                  <LectureGradePeriodsEditor
                    testIdPrefix="special-data-draft"
                    open={draftGradeOpen}
                    onToggle={() => setDraftGradeOpen((current) => !current)}
                    rows={draft.gradeRows ?? []}
                    onChangeRows={(rows) => setDraft((current) => ({ ...current, gradeRows: rows }))}
                    base={{ startDate: draft.startDate, endDate: draft.endDate }}
                    visibleStartMonth={draftVisibleStartMonth}
                  />
                ) : null}
                {teacherOnlyEnabled ? (
                  <label className="special-session-teacher-only-field" data-testid="special-data-draft-teacher-only-field">
                    <input
                      type="checkbox"
                      checked={draft.teacherOnly === true}
                      onChange={(event) => setDraft((current) => ({ ...current, teacherOnly: event.target.checked }))}
                      data-testid="special-data-draft-teacher-only"
                    />
                    <span>
                      <strong>講師専用(生徒・保護者には出さない)</strong>
                      <small>講師の予定だけを集めます。生徒日程表・生徒の提出用QR・保護者QR・講習回数には出ず、講師日程表と講師の提出用QRだけに出ます。作成したあとは変えられません。</small>
                    </span>
                  </label>
                ) : null}
                <div className="basic-data-actions-row">
                  <button className="primary-button" type="button" onClick={createSession} data-testid="special-data-create-button">特別講習を作成</button>
                </div>
              </section>
            ) : null}

            <table className="basic-data-table" data-testid="special-data-sessions-table">
              <thead><tr><th>講習名</th><th>講習期間</th>{schedulePublishToggleEnabled ? <th>保護者への公開</th> : null}<th>更新</th><th>操作</th></tr></thead>
              <tbody>
                {sortedSessions.flatMap((row) => {
                  const visibleStartMonth = editingVisibleStartMonths[row.id] ?? toMonthKey(row.startDate || toDateString(new Date()))
                  const isEditing = editingSessionId === row.id
                  // 期間のカレンダーは標準の期間を見せる・変える(学年ごとの行が無い講習は startDate〜endDate のまま)。
                  const basePeriod = resolveSessionBasePeriod(row)

                  return [
                    <tr key={row.id}>
                      <td>
                        <div className="special-session-list-name" data-testid={`special-data-session-summary-${row.id}`}>
                          <strong>{row.label}</strong>
                          {isTeacherOnlySpecialSession(row) ? <span className="special-session-teacher-only-badge" data-testid={`special-data-teacher-only-badge-${row.id}`}>講師専用</span> : null}
                        </div>
                      </td>
                      <td>{formatSpecialSessionPeriodCell(row)}</td>
                      {schedulePublishToggleEnabled ? (
                        <td>
                          {/* 講師専用の講習は保護者QRに出さないので公開トグルを出さない(保存された公開の値はいじらない・オーナー確定 2026-11-03)。 */}
                          {isTeacherOnlySpecialSession(row) ? (
                            <span className="basic-data-muted-inline" data-testid={`special-data-schedule-publish-teacher-only-${row.id}`}>講師専用のため出しません</span>
                          ) : (
                          <button
                            className={`secondary-button slim special-session-publish-toggle${isSpecialSessionSchedulePublished(row) ? ' is-published' : ''}`}
                            type="button"
                            aria-pressed={isSpecialSessionSchedulePublished(row)}
                            onClick={() => toggleSchedulePublished(row)}
                            title={isSpecialSessionSchedulePublished(row) ? '押すと非公開に戻します' : 'コマ組みが終わったら押して公開します'}
                            data-testid={`special-data-schedule-publish-${row.id}`}
                          >
                            {isSpecialSessionSchedulePublished(row) ? '公開中' : '非公開'}
                          </button>
                          )}
                        </td>
                      ) : null}
                      <td><span className="basic-data-muted-inline">{row.updatedAt}</span></td>
                      <td>
                        <div className="basic-data-row-actions">
                          <button className="secondary-button slim" type="button" onClick={() => (isEditing ? closeSessionEditor(row.id) : openSessionEditor(row.id))} data-testid={`special-data-edit-session-${row.id}`}>{isEditing ? '編集完了' : '編集'}</button>
                          <button className="secondary-button slim" type="button" onClick={() => removeSession(row.id)}>削除</button>
                        </div>
                      </td>
                    </tr>,
                    isEditing ? (
                      <tr key={`${row.id}_editor`}>
                        <td colSpan={schedulePublishToggleEnabled ? 5 : 4}>
                          <div className="special-session-editor-panel">
                            <div className="special-session-name-row">
                              <label className="basic-data-inline-field basic-data-inline-field-medium special-session-inline-label">
                                <span>講習名</span>
                                <input value={row.label} onChange={(event) => updateSession(row.id, { label: event.target.value })} data-testid={`special-data-session-label-${row.id}`} />
                              </label>
                            </div>
                            <section className="special-session-picker-panel">
                              <div className="special-session-picker-head">
                                <div>
                                  <strong>講習期間</strong>
                                  <p>{basePeriod.startDate && basePeriod.endDate ? `${formatDateLabel(basePeriod.startDate)} 〜 ${formatDateLabel(basePeriod.endDate)}` : basePeriod.startDate ? `${formatDateLabel(basePeriod.startDate)} を開始日にしました。終了日を選択してください。` : '開始日と終了日を順にクリックしてください。'}</p>
                                </div>
                                <div className="basic-data-row-actions">
                                  <button className="secondary-button slim" type="button" onClick={() => shiftEditingVisibleMonth(row.id, -1, row.startDate)}>前月</button>
                                  <button className="secondary-button slim" type="button" onClick={() => shiftEditingVisibleMonth(row.id, 1, row.startDate)}>次月</button>
                                </div>
                              </div>
                              <DateCalendar
                                visibleStartMonth={visibleStartMonth}
                                selectedDates={[basePeriod.startDate, basePeriod.endDate].filter(Boolean)}
                                onDateClick={(date) => updateSessionRange(row.id, date)}
                                rangeStart={basePeriod.startDate}
                                rangeEnd={basePeriod.endDate}
                                testIdPrefix={`special-data-session-period-${row.id}`}
                                showRange
                              />
                            </section>
                            {shouldShowLectureGradePeriodsEditor(gradePeriodsEnabled, isTeacherOnlySpecialSession(row)) ? (
                              <LectureGradePeriodsEditor
                                testIdPrefix={`special-data-session-${row.id}`}
                                open={editingGradeOpen[row.id] === true}
                                onToggle={() => setEditingGradeOpen((current) => ({ ...current, [row.id]: !current[row.id] }))}
                                rows={editingGradeRows[row.id] ?? []}
                                onChangeRows={(rows) => setEditingGradeRows((current) => ({ ...current, [row.id]: rows }))}
                                base={basePeriod}
                                visibleStartMonth={visibleStartMonth}
                              />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null,
                  ]
                })}
              </tbody>
            </table>
          </section>
        </section>
      </main>
    </div>
  )
}
