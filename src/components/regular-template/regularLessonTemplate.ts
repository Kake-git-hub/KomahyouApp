import { getStudentDisplayName, getTeacherDisplayName, resolveScheduledStatus, resolveTeacherRosterStatus, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import { normalizeRegularLessonNote, normalizeRegularLessonStudentColumns, resolveOperationalSchoolYear, resolveSchoolYearDateRange, type RegularLessonRow } from '../basic-data/regularLessonModel'
import type { DeskCell, GradeLabel, SlotCell, StudentEntry, SubjectLabel } from '../schedule-board/types'
import { findNoCompanionViolationSeats, isSeatClosedByNoCompanion, NO_COMPANION_LABEL, NO_COMPANION_MOVE_BLOCKED_MESSAGE, NO_COMPANION_SEAT_BLOCKED_MESSAGE } from '../schedule-board/noCompanion'
import { resolveDisplayedSubjectForBirthDate, resolveGradeLabelFromBirthDate } from '../../utils/studentGradeSubject'

type XlsxModule = typeof import('xlsx')

export type RegularLessonTemplateStudent = {
  studentId: string
  subject: SubjectLabel
  note?: string
  /**
   * 同席不可（docs/spec-template-conflict-v2.md §11・D1/D2）: この通常授業の机にほかの生徒を置かない。生徒が 1 人だけの机でだけ意味を持つ
   * （2 人の机では正規化・テンプレ作成の画面との往復で落とす）。true 以外の値は落とす。
   */
  noCompanion?: true
}

export type RegularLessonTemplateDesk = {
  deskIndex: number
  teacherId: string
  students: [RegularLessonTemplateStudent | null, RegularLessonTemplateStudent | null]
  /**
   * 確認リストの「準備する」（docs/spec-developer-report.md §E-2-4-3・開発用教室とテスト教室だけ）がこの机に登録した講師の ID（準備の印）。
   * 「後片づけ」は teacherId がこの ID と同じ机の講師だけを外す（あとで室長が替えた講師は外さない＝INV-02）。
   * teacherId と違えば印は無いのと同じ（正規化・在籍の絞り込み・テンプレ作成の画面の往復で落とす）。画面・日程表・PDF には出さない。
   */
  checklistPrepTeacherId?: string
}

/**
 * テンプレ作成の画面の机の講師を替える・消す（講師メニューの「保存」「削除」）。室長が講師を選び直した机は準備の印（checklistPrepTemplateTeacherId）を外す
 * （同じ講師を選び直しても室長が置いた講師として扱い、後片づけで外さない・regression-reviewer M-1・INV-02）。
 */
export function setTemplateEditorDeskTeacher(desk: DeskCell, teacherName: string) {
  desk.teacher = teacherName
  delete desk.checklistPrepTemplateTeacherId
}

/** 準備の印（checklistPrepTeacherId）が今の講師と同じときだけ印を返す（講師が替わった・外れた机の古い印は落とす）。 */
export function resolveChecklistPrepTemplateTeacherMark(desk: Pick<RegularLessonTemplateDesk, 'teacherId' | 'checklistPrepTeacherId'> | undefined): { checklistPrepTeacherId: string } | Record<string, never> {
  const mark = desk?.checklistPrepTeacherId?.trim()
  return mark && mark === desk?.teacherId ? { checklistPrepTeacherId: mark } : {}
}

export type RegularLessonTemplateCell = {
  dayOfWeek: number
  slotNumber: number
  desks: RegularLessonTemplateDesk[]
}

export type RegularLessonTemplate = {
  version: 1
  effectiveStartDate: string
  savedAt: string
  cells: RegularLessonTemplateCell[]
}

export const regularTemplateDayOptions = [1, 2, 3, 4, 5, 6, 0] as const
export const regularTemplateSlotNumbers = [1, 2, 3, 4, 5] as const

const subjectOptions: SubjectLabel[] = ['英', '数', '算', '算国', '国', '理', '生', '物', '化', '社', '理社']
const dayLabelByValue: Record<number, string> = {
  0: '日',
  1: '月',
  2: '火',
  3: '水',
  4: '木',
  5: '金',
  6: '土',
}
/** 曜日番号 → 表示（テンプレの変更点一覧などが同じ表を使う・2026-10-14）。 */
export const regularTemplateDayLabelByValue: Readonly<Record<number, string>> = dayLabelByValue

function toDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function normalizeDateString(value: unknown, xlsx?: XlsxModule) {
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

  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/u.test(text)) return text

  const slashMatch = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/u)
  if (slashMatch) {
    const [, year, month, day] = slashMatch
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }

  // M/D/YY or M/D/YYYY (Excel formatted text fallback)
  const mdyMatch = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/u)
  if (mdyMatch) {
    const [, monthStr, dayStr, yearStr] = mdyMatch
    const year = yearStr.length === 2 ? 2000 + Number(yearStr) : Number(yearStr)
    return `${String(year).padStart(4, '0')}-${monthStr.padStart(2, '0')}-${dayStr.padStart(2, '0')}`
  }

  return ''
}

function toWorkbookDateCellValue(value: string) {
  const normalized = normalizeDateString(value)
  if (!normalized) return ''
  const [yearText, monthText, dayText] = normalized.split('-')
  return new Date(Number(yearText), Number(monthText) - 1, Number(dayText))
}

function createWorkbookSheet(xlsx: XlsxModule, rows: Record<string, unknown>[], dateColumns: string[] = []) {
  const normalizedRows = rows.map((row) => {
    const nextRow: Record<string, unknown> = { ...row }
    for (const column of dateColumns) {
      if (!(column in nextRow)) continue
      nextRow[column] = toWorkbookDateCellValue(String(nextRow[column] ?? ''))
    }
    return nextRow
  })

  const sheet = normalizedRows.length > 0
    ? xlsx.utils.json_to_sheet(normalizedRows, { cellDates: true })
    : xlsx.utils.aoa_to_sheet([['開始日', '曜日', '時限', '机', '講師', '生徒1', '科目1', '注記1', '生徒2', '科目2', '注記2']])

  const headers = normalizedRows[0] ? Object.keys(normalizedRows[0]) : []
  for (const column of dateColumns) {
    const columnIndex = headers.indexOf(column)
    if (columnIndex < 0) continue
    for (let rowIndex = 0; rowIndex < normalizedRows.length; rowIndex += 1) {
      const cellRef = xlsx.utils.encode_cell({ r: rowIndex + 1, c: columnIndex })
      const cell = sheet[cellRef]
      if (!cell || !(cell.v instanceof Date)) continue
      cell.z = 'yyyy-mm-dd'
    }
  }

  return sheet
}

function createEmptyDesk(deskIndex: number): RegularLessonTemplateDesk {
  return {
    deskIndex,
    teacherId: '',
    students: [null, null],
  }
}

function createEmptyCell(dayOfWeek: number, slotNumber: number, deskCount: number): RegularLessonTemplateCell {
  return {
    dayOfWeek,
    slotNumber,
    desks: Array.from({ length: deskCount }, (_, index) => createEmptyDesk(index + 1)),
  }
}

function normalizeTemplateStudent(student: RegularLessonTemplateStudent | null | undefined): RegularLessonTemplateStudent | null {
  if (!student?.studentId) return null
  return {
    studentId: student.studentId,
    subject: subjectOptions.includes(student.subject) ? student.subject : '英',
    note: normalizeRegularLessonNote(student.note),
    // 同席不可の印（§11）。true だけを残す（印の無い生徒は項目を足さない＝今と同じデータ）。
    ...(student.noCompanion === true ? { noCompanion: true as const } : {}),
  }
}

/** 同席不可の印は生徒が 1 人だけの机でだけ残す（2 人の机は印を落とす・§11 D2）。入力は変えない。 */
function dropNoCompanionOnSharedDesk(students: RegularLessonTemplateDesk['students']): RegularLessonTemplateDesk['students'] {
  if (!students[0] || !students[1]) return students
  if (!students[0].noCompanion && !students[1].noCompanion) return students
  const strip = (student: RegularLessonTemplateStudent): RegularLessonTemplateStudent => {
    const { noCompanion: _mark, ...rest } = student
    return rest
  }
  return [strip(students[0]), strip(students[1])]
}

function normalizeDayOfWeek(value: number) {
  return regularTemplateDayOptions.includes(value as (typeof regularTemplateDayOptions)[number]) ? value : 1
}

function normalizeSlotNumber(value: number) {
  return regularTemplateSlotNumbers.includes(value as (typeof regularTemplateSlotNumbers)[number]) ? value : 1
}

function buildTemplateCellKey(dayOfWeek: number, slotNumber: number) {
  return `${dayOfWeek}_${slotNumber}`
}

export function createRegularLessonTemplate(deskCount: number, effectiveStartDate = toDateKey(new Date())): RegularLessonTemplate {
  return {
    version: 1,
    effectiveStartDate: normalizeDateString(effectiveStartDate) || toDateKey(new Date()),
    savedAt: new Date().toISOString(),
    cells: regularTemplateDayOptions.flatMap((dayOfWeek) => regularTemplateSlotNumbers.map((slotNumber) => createEmptyCell(dayOfWeek, slotNumber, deskCount))),
  }
}

export function normalizeRegularLessonTemplate(template: RegularLessonTemplate | null | undefined, deskCount: number): RegularLessonTemplate {
  const fallback = createRegularLessonTemplate(deskCount)
  const source = template ?? fallback
  const cellByKey = new Map((source.cells ?? []).map((cell) => [buildTemplateCellKey(normalizeDayOfWeek(cell.dayOfWeek), normalizeSlotNumber(cell.slotNumber)), cell]))

  return {
    version: 1,
    effectiveStartDate: normalizeDateString(source.effectiveStartDate) || fallback.effectiveStartDate,
    savedAt: source.savedAt || new Date().toISOString(),
    cells: regularTemplateDayOptions.flatMap((dayOfWeek) => regularTemplateSlotNumbers.map((slotNumber) => {
      const existingCell = cellByKey.get(buildTemplateCellKey(dayOfWeek, slotNumber))
      const deskByIndex = new Map((existingCell?.desks ?? []).map((desk) => [desk.deskIndex, desk]))
      return {
        dayOfWeek,
        slotNumber,
        desks: Array.from({ length: Math.max(1, deskCount) }, (_, index) => {
          const deskIndex = index + 1
          const existingDesk = deskByIndex.get(deskIndex)
          return {
            deskIndex,
            teacherId: existingDesk?.teacherId ?? '',
            students: dropNoCompanionOnSharedDesk([
              normalizeTemplateStudent(existingDesk?.students?.[0]),
              normalizeTemplateStudent(existingDesk?.students?.[1]),
            ]),
            // 確認リストの準備の印（§E-2-4-3）。保存の基準・次の準備の土台（resolveTemplateDiffBaseline）を通っても残す。
            ...resolveChecklistPrepTemplateTeacherMark(existingDesk),
          }
        }),
      }
    })),
  }
}

export function filterTemplateParticipantsForReferenceDate(params: {
  template: RegularLessonTemplate | null | undefined
  deskCount: number
  teachers: TeacherRow[]
  students: StudentRow[]
  referenceDate?: string
}) {
  const { template, deskCount, teachers, students, referenceDate: overrideDate } = params
  const normalizedTemplate = normalizeRegularLessonTemplate(template, deskCount)
  const referenceDate = overrideDate || normalizedTemplate.effectiveStartDate
  // spec-template-behavior Q14: テンプレ対象は「入会前＋在籍」(退塾のみ除外)。
  // 入会前の講師も先行配置できるようにする。
  const visibleTeacherIds = new Set(
    teachers
      .filter((teacher) => resolveTeacherRosterStatus(teacher, referenceDate) !== '退塾')
      .map((teacher) => teacher.id),
  )
  const visibleStudentIds = new Set(
    students
      .filter((student) => {
        const status = resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, referenceDate)
        return status !== '退塾'
      })
      .map((student) => student.id),
  )

  return {
    ...normalizedTemplate,
    cells: normalizedTemplate.cells.map((cell) => ({
      ...cell,
      desks: cell.desks.map((desk) => {
        const { checklistPrepTeacherId: _mark, ...rest } = desk
        const teacherId = visibleTeacherIds.has(desk.teacherId) ? desk.teacherId : ''
        return {
          ...rest,
          teacherId,
          students: dropNoCompanionOnSharedDesk(desk.students.map((student) => {
            if (!student?.studentId) return null
            return visibleStudentIds.has(student.studentId) ? normalizeTemplateStudent(student) : null
          }) as RegularLessonTemplateDesk['students']),
          // 退塾で講師を外した机の印は落とす（印は今の講師と同じときだけ・§E-2-4-3）。
          ...resolveChecklistPrepTemplateTeacherMark({ teacherId, checklistPrepTeacherId: _mark }),
        }
      }),
    })),
  }
}

/**
 * テンプレ差分反映の基準（保存済みテンプレを、テンプレ作成の編集画面と同じ在籍の絞り込みに通したもの・今日を基準日）。テンプレが無ければ null。
 * 保存の計画（buildTemplateDiffSavePlan の baseline）・テンプレ作成を開くとき・確認リストの「準備する」の土台が同じこの 1 つを通す（基準を経路ごとに写さない）。
 */
export function resolveTemplateDiffBaseline(params: { template: RegularLessonTemplate | null | undefined; deskCount: number; teachers: TeacherRow[]; students: StudentRow[]; todayKey: string }): RegularLessonTemplate | null {
  if (!params.template) return null
  return filterTemplateParticipantsForReferenceDate({ template: params.template, deskCount: params.deskCount, teachers: params.teachers, students: params.students, referenceDate: params.todayKey })
}

export function hasRegularLessonTemplateAssignments(template: RegularLessonTemplate | null | undefined) {
  return (template?.cells ?? []).some((cell) => cell.desks.some((desk) => (
    Boolean(desk.teacherId)
    || desk.students.some((student) => Boolean(student?.studentId))
  )))
}

export function buildRegularLessonsFromTemplate(params: {
  template: RegularLessonTemplate | null | undefined
  teachers: TeacherRow[]
  students: StudentRow[]
}) {
  const { template, teachers: _teachers, students } = params
  if (!template || !hasRegularLessonTemplateAssignments(template)) return []

  const normalizedTemplate = normalizeRegularLessonTemplate(template, Math.max(...template.cells.map((cell) => cell.desks.length), 1))
  const studentById = new Map(students.map((student) => [student.id, student]))
  const effectiveStartDate = normalizedTemplate.effectiveStartDate
  const rows: RegularLessonRow[] = []

  // spec-template-behavior Q11: 反映日からその年度末(3/31)までの「単年度のみ」生成する。
  // 年度替わりでは必ずテンプレを作り直す運用のため、複数年の一括生成・上限年度は設けない。
  const schoolYear = resolveOperationalSchoolYear(parseDateKey(effectiveStartDate))
  const schoolYearRange = resolveSchoolYearDateRange(schoolYear)
  const sharedStartDate = effectiveStartDate > schoolYearRange.startDate ? effectiveStartDate : schoolYearRange.startDate
  const sharedEndDate = schoolYearRange.endDate

  for (const cell of normalizedTemplate.cells) {
    for (const desk of cell.desks) {
      const student1 = normalizeTemplateStudent(desk.students[0])
      const student2 = normalizeTemplateStudent(desk.students[1])
      if (!desk.teacherId && !student1 && !student2) continue

      const student1Row = student1 ? studentById.get(student1.studentId) : null
      const student2Row = student2 ? studentById.get(student2.studentId) : null
      const referenceDate = sharedStartDate
      // 同席不可（§11）: 生徒が 1 人だけの机の印を行へ運ぶ（生徒 2 の席に居ても normalizeRegularLessonStudentColumns が生徒 1 へ寄せ、印は行に残る）。
      const soleStudent = student1 && !student2 ? student1 : (!student1 && student2 ? student2 : null)

      rows.push({
        id: `template_${schoolYear}_${cell.dayOfWeek}_${cell.slotNumber}_${desk.deskIndex}`,
        schoolYear,
        teacherId: desk.teacherId,
        student1Id: student1?.studentId ?? '',
        subject1: student1 ? resolveDisplayedSubjectForBirthDate(student1.subject, student1Row?.birthDate, referenceDate) : '',
        student1Note: normalizeRegularLessonNote(student1?.note),
        startDate: sharedStartDate,
        endDate: sharedEndDate,
        student2Id: student2?.studentId ?? '',
        subject2: student2 ? resolveDisplayedSubjectForBirthDate(student2.subject, student2Row?.birthDate, referenceDate) : '',
        student2Note: normalizeRegularLessonNote(student2?.note),
        student2StartDate: sharedStartDate,
        student2EndDate: sharedEndDate,
        nextStudent1Id: '',
        nextSubject1: '',
        nextStudent2Id: '',
        nextSubject2: '',
        dayOfWeek: cell.dayOfWeek,
        slotNumber: cell.slotNumber,
        ...(soleStudent?.noCompanion === true ? { noCompanion: true } : {}),
      })
    }
  }

  // テンプレ由来の regularLessons はテンプレの deskIndex 順を保持する。
  // packSortRegularLessonRows の packPriority・講師名ソートは使わず、
  // (schoolYear, dayOfWeek, slotNumber, originalIndex) のみで安定ソートする。
  return rows
    .map((row, index) => ({ row: normalizeRegularLessonStudentColumns(row), index }))
    .sort((a, b) => {
      if (a.row.schoolYear !== b.row.schoolYear) return a.row.schoolYear - b.row.schoolYear
      if (a.row.dayOfWeek !== b.row.dayOfWeek) return a.row.dayOfWeek - b.row.dayOfWeek
      if (a.row.slotNumber !== b.row.slotNumber) return a.row.slotNumber - b.row.slotNumber
      return a.index - b.index
    })
    .map((entry) => entry.row)
}

/**
 * テンプレの Excel の「生徒1」「生徒2」のセルの値（§11 D13）。生徒が居れば名前、居なくて隣の生徒に同席不可の印があれば「同席不可」、どちらでもなければ空欄。
 * テンプレ作成の画面の Excel 出力と基本データの Excel 出力が同じこの 1 つを通す（取り込みは parseRegularLessonTemplateWorkbook が同じ文字列を印として読む）。
 */
export function formatTemplateWorkbookStudentCell(desk: Pick<RegularLessonTemplateDesk, 'students'>, seat: 0 | 1, resolveStudentName: (studentId: string) => string | undefined) {
  const student = desk.students[seat]
  if (student?.studentId) return resolveStudentName(student.studentId) ?? ''
  return desk.students[seat === 0 ? 1 : 0]?.noCompanion === true ? NO_COMPANION_LABEL : ''
}

export function buildRegularLessonTemplateWorkbook(xlsx: XlsxModule, params: {
  template: RegularLessonTemplate | null | undefined
  templateHistory?: RegularLessonTemplate[]
  teachers: TeacherRow[]
  students: StudentRow[]
  deskCount: number
}) {
  const { template, templateHistory, teachers, students, deskCount } = params
  const workbook = xlsx.utils.book_new()
  const teacherNameById = new Map(teachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)]))
  const studentNameById = new Map(students.map((student) => [student.id, getStudentDisplayName(student)]))

  // 履歴と現在のテンプレを合算し、開始日昇順で並べる
  const allTemplates: RegularLessonTemplate[] = []
  for (const hist of templateHistory ?? []) {
    allTemplates.push(normalizeRegularLessonTemplate(hist, deskCount))
  }
  const current = normalizeRegularLessonTemplate(template, deskCount)
  // 現在のテンプレが履歴に含まれていない場合は追加
  if (!allTemplates.some((t) => t.effectiveStartDate === current.effectiveStartDate)) {
    allTemplates.push(current)
  }
  allTemplates.sort((a, b) => a.effectiveStartDate.localeCompare(b.effectiveStartDate))

  const rows = allTemplates.flatMap((tmpl) =>
    tmpl.cells.flatMap((cell) => cell.desks.map((desk) => ({
      開始日: tmpl.effectiveStartDate,
      曜日: dayLabelByValue[cell.dayOfWeek] ?? '月',
      時限: `${cell.slotNumber}限`,
      机: desk.deskIndex,
      講師: teacherNameById.get(desk.teacherId) ?? '',
      生徒1: formatTemplateWorkbookStudentCell(desk, 0, (studentId) => studentNameById.get(studentId)),
      科目1: desk.students[0]?.subject ?? '',
      注記1: normalizeRegularLessonNote(desk.students[0]?.note),
      生徒2: formatTemplateWorkbookStudentCell(desk, 1, (studentId) => studentNameById.get(studentId)),
      科目2: desk.students[1]?.subject ?? '',
      注記2: normalizeRegularLessonNote(desk.students[1]?.note),
    }))),
  )

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, rows, ['開始日']), '通常授業テンプレ')
  return workbook
}

export function listTemplateStartDatesFromWorkbook(xlsx: XlsxModule, workbook: import('xlsx').WorkBook): string[] {
  const sheet = workbook.Sheets['通常授業テンプレ']
  if (!sheet) return []
  const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true })
  const dateSet = new Set<string>()
  for (const row of rows) {
    const rawVal = row['開始日']
    const dateStr = normalizeDateString(rawVal, xlsx)
    if (dateStr) dateSet.add(dateStr)
  }
  const result = Array.from(dateSet).sort((a, b) => a.localeCompare(b))
  console.log('[template-import] detected dates:', result, '(row count:', rows.length, ')')
  return result
}

export function parseRegularLessonTemplateWorkbook(xlsx: XlsxModule, workbook: import('xlsx').WorkBook, params: {
  fallbackTemplate: RegularLessonTemplate | null | undefined
  teachers: TeacherRow[]
  students: StudentRow[]
  deskCount: number
  selectedStartDate?: string
}) {
  const sheet = workbook.Sheets['通常授業テンプレ']
  if (!sheet) return normalizeRegularLessonTemplate(params.fallbackTemplate, params.deskCount)

  const teacherIdByName = new Map<string, string>()
  for (const teacher of params.teachers) {
    teacherIdByName.set(teacher.name, teacher.id)
    teacherIdByName.set(getTeacherDisplayName(teacher), teacher.id)
  }

  const studentIdByName = new Map<string, string>()
  for (const student of params.students) {
    studentIdByName.set(student.name, student.id)
    studentIdByName.set(getStudentDisplayName(student), student.id)
  }

  const allRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
  // selectedStartDate が指定されている場合、その日付の行のみ使用
  const rows = params.selectedStartDate
    ? allRows.filter((row) => normalizeDateString(row['開始日'], xlsx) === params.selectedStartDate)
    : allRows
  const fallback = normalizeRegularLessonTemplate(params.fallbackTemplate, params.deskCount)
  const effectiveStartDate = params.selectedStartDate
    || normalizeDateString(rows.find((row) => normalizeDateString(row['開始日'], xlsx))?.['開始日'], xlsx)
    || fallback.effectiveStartDate
  const nextTemplate = createRegularLessonTemplate(params.deskCount, effectiveStartDate)
  const nextCellByKey = new Map(nextTemplate.cells.map((cell) => [buildTemplateCellKey(cell.dayOfWeek, cell.slotNumber), cell]))

  for (const row of rows) {
    const dayText = String(row['曜日'] ?? '').trim()
    const dayOfWeek = Object.entries(dayLabelByValue).find(([, label]) => label === dayText || `${label}曜` === dayText)?.[0]
    const slotMatch = String(row['時限'] ?? '').match(/(\d+)/u)
    const deskIndex = Math.max(1, Number(row['机']) || 1)
    if (!dayOfWeek || !slotMatch) continue

    const cell = nextCellByKey.get(buildTemplateCellKey(Number(dayOfWeek), Number(slotMatch[1])))
    const desk = cell?.desks[deskIndex - 1]
    if (!cell || !desk) continue

    const student1Text = String(row['生徒1'] ?? '').trim()
    const student2Text = String(row['生徒2'] ?? '').trim()
    const student1Id = studentIdByName.get(student1Text) ?? ''
    const student2Id = studentIdByName.get(student2Text) ?? ''
    const subject1 = String(row['科目1'] ?? '').trim() as SubjectLabel
    const subject2 = String(row['科目2'] ?? '').trim() as SubjectLabel
    // 同席不可（§11 D13）: 空いている側の生徒のセルが「同席不可」なら、隣の生徒の授業に印を付ける（生徒の名前として引けた文字列は生徒を優先）。
    const student1Mark = !student2Id && student2Text === NO_COMPANION_LABEL ? { noCompanion: true as const } : {}
    const student2Mark = !student1Id && student1Text === NO_COMPANION_LABEL ? { noCompanion: true as const } : {}

    desk.teacherId = teacherIdByName.get(String(row['講師'] ?? '').trim()) ?? ''
    desk.students = [
      student1Id ? { studentId: student1Id, subject: subjectOptions.includes(subject1) ? subject1 : '英', note: normalizeRegularLessonNote(String(row['注記1'] ?? '')), ...student1Mark } : null,
      student2Id ? { studentId: student2Id, subject: subjectOptions.includes(subject2) ? subject2 : '英', note: normalizeRegularLessonNote(String(row['注記2'] ?? '')), ...student2Mark } : null,
    ]
  }

  return normalizeRegularLessonTemplate(nextTemplate, params.deskCount)
}

export function buildTemplateBoardCells(params: {
  template: RegularLessonTemplate
  teachers: TeacherRow[]
  students: StudentRow[]
  deskCount: number
}): SlotCell[] {
  const { template, teachers, students, deskCount } = params
  const normalized = normalizeRegularLessonTemplate(template, deskCount)
  const teacherNameById = new Map(teachers.map((t) => [t.id, getTeacherDisplayName(t)]))
  const studentById = new Map(students.map((s) => [s.id, s]))
  const today = new Date()

  return normalized.cells.map((cell) => {
    const cellId = `template_${cell.dayOfWeek}_${cell.slotNumber}`
    return {
      id: cellId,
      dateKey: `template_${cell.dayOfWeek}`,
      dayLabel: '',
      dateLabel: dayLabelByValue[cell.dayOfWeek] ?? '',
      slotLabel: `${cell.slotNumber}限`,
      slotNumber: cell.slotNumber,
      timeLabel: '',
      isOpenDay: true,
      desks: cell.desks.map((desk) => {
        const teacherName = teacherNameById.get(desk.teacherId) ?? ''
        const student1 = desk.students[0]
        const student2 = desk.students[1]
        const student1Row = student1 ? studentById.get(student1.studentId) : null
        const student2Row = student2 ? studentById.get(student2.studentId) : null
        const hasContent = Boolean(desk.teacherId || student1?.studentId || student2?.studentId)

        const prepMark = resolveChecklistPrepTemplateTeacherMark(desk)
        return {
          id: `${cellId}_${desk.deskIndex}`,
          teacher: teacherName,
          // 確認リストの準備の印（§E-2-4-3）。テンプレ作成で講師名を替えた机は convertTemplateCellsToTemplate が印を落とす。
          ...(prepMark.checklistPrepTeacherId ? { checklistPrepTemplateTeacherId: prepMark.checklistPrepTeacherId } : {}),
          lesson: hasContent ? {
            id: `${cellId}_lesson_${desk.deskIndex}`,
            studentSlots: [
              student1?.studentId && student1Row ? {
                id: `${cellId}_s1_${desk.deskIndex}`,
                name: getStudentDisplayName(student1Row),
                managedStudentId: student1.studentId,
                grade: (resolveGradeLabelFromBirthDate(student1Row.birthDate, today) || '中1') as GradeLabel,
                birthDate: student1Row.birthDate,
                noteSuffix: normalizeRegularLessonNote(student1.note),
                subject: student1.subject,
                lessonType: 'regular' as const,
                teacherType: 'normal' as const,
                ...(student1.noCompanion === true ? { noCompanion: true } : {}),
              } : null,
              student2?.studentId && student2Row ? {
                id: `${cellId}_s2_${desk.deskIndex}`,
                name: getStudentDisplayName(student2Row),
                managedStudentId: student2.studentId,
                grade: (resolveGradeLabelFromBirthDate(student2Row.birthDate, today) || '中1') as GradeLabel,
                birthDate: student2Row.birthDate,
                noteSuffix: normalizeRegularLessonNote(student2.note),
                subject: student2.subject,
                lessonType: 'regular' as const,
                teacherType: 'normal' as const,
                ...(student2.noCompanion === true ? { noCompanion: true } : {}),
              } : null,
            ] as [import('../schedule-board/types').StudentEntry | null, import('../schedule-board/types').StudentEntry | null],
          } : undefined,
        }
      }),
    }
  })
}

/** 盤面の「この日だけ同席可」（noCompanionReleased）はその日だけの印なので、テンプレへは写さない（印 noCompanion は写す・§11 D3）。 */
function withoutNoCompanionRelease(student: StudentEntry): StudentEntry {
  if (!('noCompanionReleased' in student)) return student
  const { noCompanionReleased: _released, ...rest } = student
  return rest
}

export function copyBoardCellsForTemplate(cells: SlotCell[]): SlotCell[] {
  const calendarDayLabelsLocal = ['日', '月', '火', '水', '木', '金', '土'] as const

  return cells.map((cell) => {
    const date = parseDateKey(cell.dateKey)
    const jsDay = date.getDay()
    const templateCellId = `template_${jsDay}_${cell.slotNumber}`

    return {
      id: templateCellId,
      dateKey: `template_${jsDay}`,
      dayLabel: '',
      dateLabel: calendarDayLabelsLocal[jsDay],
      slotLabel: cell.slotLabel,
      slotNumber: cell.slotNumber,
      timeLabel: cell.timeLabel,
      isOpenDay: true,
      desks: cell.desks.map((desk, deskIdx) => {
        const s0 = desk.lesson?.studentSlots[0]
        const s1 = desk.lesson?.studentSlots[1]
        const regular0: StudentEntry | null = s0 && s0.lessonType === 'regular'
          ? withoutNoCompanionRelease({ ...s0, id: `${templateCellId}_s0_${deskIdx}` })
          : null
        const regular1: StudentEntry | null = s1 && s1.lessonType === 'regular'
          ? withoutNoCompanionRelease({ ...s1, id: `${templateCellId}_s1_${deskIdx}` })
          : null
        const hasContent = Boolean(desk.teacher) || Boolean(regular0) || Boolean(regular1)
        const result: DeskCell = {
          id: `${templateCellId}_desk_${deskIdx + 1}`,
          teacher: desk.teacher,
          lesson: hasContent && (regular0 || regular1)
            ? {
                id: `${templateCellId}_lesson_${deskIdx}`,
                studentSlots: [regular0, regular1],
              }
            : undefined,
        }
        return result
      }),
    }
  })
}

export function convertTemplateCellsToTemplate(params: {
  cells: SlotCell[]
  teachers: TeacherRow[]
  students: StudentRow[]
  effectiveStartDate: string
  deskCount: number
}): RegularLessonTemplate {
  const { cells: templateCells, teachers, students, effectiveStartDate, deskCount } = params
  const teacherIdByName = new Map(teachers.map((t) => [getTeacherDisplayName(t), t.id]))
  const studentIdByName = new Map(students.map((s) => [getStudentDisplayName(s), s.id]))

  const cellByKey = new Map<string, RegularLessonTemplateCell>()

  for (const cell of templateCells) {
    const parts = cell.id.replace('template_', '').split('_')
    const dayOfWeek = Number(parts[0])
    const slotNumber = Number(parts[1])
    const key = buildTemplateCellKey(dayOfWeek, slotNumber)
    if (cellByKey.has(key)) continue

    cellByKey.set(key, {
      dayOfWeek,
      slotNumber,
      desks: cell.desks.map((desk, idx) => {
        const teacherId = teacherIdByName.get(desk.teacher) ?? ''
        const s0 = desk.lesson?.studentSlots[0]
        const s1 = desk.lesson?.studentSlots[1]
        return {
          deskIndex: idx + 1,
          teacherId,
          // 同席不可の印（§11）: 1 人だけの机の印は残す。2 人の机は落とす（dropNoCompanionOnSharedDesk）。
          students: dropNoCompanionOnSharedDesk([
            s0 ? { studentId: s0.managedStudentId ?? studentIdByName.get(s0.name) ?? '', subject: s0.subject, note: normalizeRegularLessonNote(s0.noteSuffix), ...(s0.noCompanion === true ? { noCompanion: true as const } : {}) } : null,
            s1 ? { studentId: s1.managedStudentId ?? studentIdByName.get(s1.name) ?? '', subject: s1.subject, note: normalizeRegularLessonNote(s1.noteSuffix), ...(s1.noCompanion === true ? { noCompanion: true as const } : {}) } : null,
          ]),
          // 確認リストの準備の印（§E-2-4-3）: 何も変えずに保存し直しても残す。講師を替えた机（今の講師が印の講師と違う）は落とす。
          ...resolveChecklistPrepTemplateTeacherMark({ teacherId, checklistPrepTeacherId: desk.checklistPrepTemplateTeacherId }),
        }
      }),
    })
  }

  const resultCells: RegularLessonTemplateCell[] = regularTemplateDayOptions.flatMap((dayOfWeek) =>
    regularTemplateSlotNumbers.map((slotNumber) => {
      const key = buildTemplateCellKey(dayOfWeek, slotNumber)
      return cellByKey.get(key) ?? createEmptyCell(dayOfWeek, slotNumber, deskCount)
    }),
  )

  return {
    version: 1,
    effectiveStartDate: normalizeDateString(effectiveStartDate) || toDateKey(new Date()),
    savedAt: new Date().toISOString(),
    cells: resultCells,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// テンプレ作成の画面の同席不可（docs/spec-template-conflict-v2.md §11・D1/D2/D6）
// 席が閉じているかの判定は noCompanion.ts の関数だけで行う（ここで student.noCompanion を読んで判定しない）。
// ─────────────────────────────────────────────────────────────────────────────

const otherTemplateSeat = (seat: number): 0 | 1 => (seat === 0 ? 1 : 0)

/** この席に「同席不可」を置けるか（D2: 生徒がちょうど 1 人の机の空いている席で、まだ閉じていない）。 */
export function canSetTemplateEditorNoCompanion(desk: DeskCell | null | undefined, emptySeat: number) {
  const slots = desk?.lesson?.studentSlots
  if (!slots || (emptySeat !== 0 && emptySeat !== 1)) return false
  if (slots[emptySeat] || !slots[otherTemplateSeat(emptySeat)]) return false
  return !isSeatClosedByNoCompanion(desk, emptySeat)
}

/** テンプレ作成の画面で、机の空いている席に「同席不可」を置く。生徒がちょうど 1 人の机の空席でなければ null。入力は変えない。 */
export function setTemplateEditorNoCompanion(desk: DeskCell, emptySeat: number): DeskCell | null {
  if (!canSetTemplateEditorNoCompanion(desk, emptySeat) || !desk.lesson) return null
  const neighborSeat = otherTemplateSeat(emptySeat)
  const slots: [StudentEntry | null, StudentEntry | null] = [desk.lesson.studentSlots[0], desk.lesson.studentSlots[1]]
  slots[neighborSeat] = { ...slots[neighborSeat]!, noCompanion: true }
  return { ...desk, lesson: { ...desk.lesson, studentSlots: slots } }
}

/** 「同席不可を解除」。閉じた席でなければ null。入力は変えない。 */
export function clearTemplateEditorNoCompanion(desk: DeskCell, closedSeat: number): DeskCell | null {
  if (!isSeatClosedByNoCompanion(desk, closedSeat) || !desk.lesson) return null
  const neighborSeat = otherTemplateSeat(closedSeat)
  const slots: [StudentEntry | null, StudentEntry | null] = [desk.lesson.studentSlots[0], desk.lesson.studentSlots[1]]
  const { noCompanion: _mark, noCompanionReleased: _released, ...rest } = slots[neighborSeat]!
  slots[neighborSeat] = rest
  return { ...desk, lesson: { ...desk.lesson, studentSlots: slots } }
}

/**
 * テンプレ作成の画面の「編集」で生徒を別の生徒へ替えたら、印（同席不可・この日だけ同席可）を落とす（wave B-1）。
 * 印は授業 1 件（生徒 × 科目 …）に付くので、別の生徒は別の授業。科目だけ・メモだけの変更（同じ生徒）では残す。
 * 同じ生徒かは、両方に生徒 ID があれば ID、無ければ名前で比べる。印の無い生徒は after をそのまま返す。
 */
export function dropTemplateEditorNoCompanionOnStudentChange(before: StudentEntry, after: StudentEntry): StudentEntry {
  if (!('noCompanion' in after) && !('noCompanionReleased' in after)) return after
  const sameStudent = before.managedStudentId && after.managedStudentId
    ? before.managedStudentId === after.managedStudentId
    : before.name === after.name
  if (sameStudent) return after
  const { noCompanion: _mark, noCompanionReleased: _released, ...rest } = after
  return rest
}

/** テンプレ作成の画面の空いている席を押したとき、メニューを開かずに出す文言（wave B-2）。フラグ OFF の教室の閉じた席だけ（ON はメニューに「同席不可を解除」が出る）。 */
export function resolveTemplateEmptySeatClickBlock(desk: DeskCell | null | undefined, seat: number, noCompanionSeatEnabled: boolean): string | null {
  if (noCompanionSeatEnabled) return null
  return isSeatClosedByNoCompanion(desk, seat) ? NO_COMPANION_SEAT_BLOCKED_MESSAGE : null
}

/**
 * テンプレ作成の画面の生徒の移動（入れ替えを含む）が同席不可に反するか。反するなら画面に出す文言、反しなければ null（D6）。
 * 移動の結果の 2 つの机（同じ机なら 1 つ）に「印が効いているのに隣に生徒が居る」席ができれば止める。
 * 閉じた席へ置こうとした（移動先の席が閉じている）ときは「同席不可の席には置けません」、それ以外（印のある生徒をほかの生徒の居る机へ）は移動の文言。
 */
export function resolveTemplateEditorMoveNoCompanionBlock(params: { sourceDesk: DeskCell; sourceSeat: number; targetDesk: DeskCell; targetSeat: number; sameDesk: boolean }): string | null {
  const { sourceDesk, sourceSeat, targetDesk, targetSeat, sameDesk } = params
  const sourceSlots: [StudentEntry | null, StudentEntry | null] = [sourceDesk.lesson?.studentSlots[0] ?? null, sourceDesk.lesson?.studentSlots[1] ?? null]
  const targetSlots: [StudentEntry | null, StudentEntry | null] = sameDesk ? sourceSlots : [targetDesk.lesson?.studentSlots[0] ?? null, targetDesk.lesson?.studentSlots[1] ?? null]
  const moving = sourceSlots[sourceSeat]
  if (!moving) return null
  const displaced = targetSlots[targetSeat]
  sourceSlots[sourceSeat] = null
  targetSlots[targetSeat] = moving
  if (displaced) sourceSlots[sourceSeat] = displaced
  const breaks = findNoCompanionViolationSeats({ lesson: { id: '', studentSlots: targetSlots } }).length > 0
    || (!sameDesk && findNoCompanionViolationSeats({ lesson: { id: '', studentSlots: sourceSlots } }).length > 0)
  if (!breaks) return null
  return isSeatClosedByNoCompanion(targetDesk, targetSeat) ? NO_COMPANION_SEAT_BLOCKED_MESSAGE : NO_COMPANION_MOVE_BLOCKED_MESSAGE
}
