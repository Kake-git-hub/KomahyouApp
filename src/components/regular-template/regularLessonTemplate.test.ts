import { describe, expect, it } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import * as xlsx from 'xlsx'
import { buildRegularLessonTemplateWorkbook, buildRegularLessonsFromTemplate, buildTemplateBoardCells, convertTemplateCellsToTemplate, copyBoardCellsForTemplate, filterTemplateParticipantsForReferenceDate, normalizeRegularLessonTemplate, parseRegularLessonTemplateWorkbook, type RegularLessonTemplate } from './regularLessonTemplate'

function createTeacher(overrides: Partial<TeacherRow> = {}): TeacherRow {
  return {
    id: 'teacher-1',
    name: '田中講師',
    email: 'teacher@example.com',
    entryDate: '2024-04-01',
    withdrawDate: '未定',
    subjectCapabilities: [],
    ...overrides,
  }
}

function createStudent(overrides: Partial<StudentRow> = {}): StudentRow {
  return {
    id: 'student-1',
    name: '山田 太郎',
    displayName: '山田',
    email: 'student@example.com',
    entryDate: '2024-04-01',
    withdrawDate: '未定',
    birthDate: '2013-05-01',
    ...overrides,
  }
}

function createTemplate(): RegularLessonTemplate {
  return {
    version: 1,
    effectiveStartDate: '2026-04-20',
    savedAt: '2026-04-17T00:00:00.000Z',
    cells: [
      {
        dayOfWeek: 1,
        slotNumber: 1,
        desks: [
          {
            deskIndex: 1,
            teacherId: 'teacher-active',
            students: [
              { studentId: 'student-active', subject: '数', note: '' },
              { studentId: 'student-withdrawn', subject: '英', note: '' },
            ],
          },
          {
            deskIndex: 2,
            teacherId: 'teacher-withdrawn',
            students: [null, null],
          },
        ],
      },
    ],
  }
}

describe('filterTemplateParticipantsForReferenceDate', () => {
  it('keeps only teachers and students visible at the template effective start date', () => {
    const teachers = [
      createTeacher({ id: 'teacher-active' }),
      createTeacher({ id: 'teacher-withdrawn', withdrawDate: '2026-04-10' }),
      createTeacher({ id: 'teacher-pre-entry', entryDate: '2026-05-01' }),
    ]
    const students = [
      createStudent({ id: 'student-active' }),
      createStudent({ id: 'student-withdrawn', withdrawDate: '2026-04-10' }),
      createStudent({ id: 'student-pre-entry', entryDate: '2026-05-01' }),
    ]

    const filtered = filterTemplateParticipantsForReferenceDate({
      template: createTemplate(),
      deskCount: 2,
      teachers,
      students,
    })

    expect(filtered.cells[0]?.desks[0]?.teacherId).toBe('teacher-active')
    expect(filtered.cells[0]?.desks[0]?.students).toEqual([
      { studentId: 'student-active', subject: '数', note: '' },
      null,
    ])
    expect(filtered.cells[0]?.desks[1]?.teacherId).toBe('')
  })

  // spec-template-behavior Q14: 入会前の講師もテンプレに先行配置できる（退塾のみ除外）。
  it('keeps teachers who are pre-entry at the template effective start date', () => {
    const template = createTemplate()
    template.cells[0]!.desks[1] = {
      deskIndex: 2,
      teacherId: 'teacher-pre-entry',
      students: [null, null],
    }

    const filtered = filterTemplateParticipantsForReferenceDate({
      template,
      deskCount: 2,
      teachers: [createTeacher({ id: 'teacher-pre-entry', entryDate: '2026-05-01' })],
      students: [],
    })

    expect(filtered.cells[0]?.desks[1]?.teacherId).toBe('teacher-pre-entry')
  })

  it('keeps students who are pre-entry at the template effective start date', () => {
    const template = createTemplate()
    template.cells[0]!.desks[1] = {
      deskIndex: 2,
      teacherId: '',
      students: [{ studentId: 'student-pre-entry', subject: '英', note: '' }, null],
    }

    const filtered = filterTemplateParticipantsForReferenceDate({
      template,
      deskCount: 2,
      teachers: [createTeacher({ id: 'teacher-active' })],
      students: [createStudent({ id: 'student-pre-entry', entryDate: '2026-05-01' })],
    })

    expect(filtered.cells[0]?.desks[1]?.students[0]).toEqual({ studentId: 'student-pre-entry', subject: '英', note: '' })
  })
})

// spec-template-behavior Q11: 反映日からその年度末(3/31)までの「単年度のみ」生成する。
describe('buildRegularLessonsFromTemplate single-year generation', () => {
  it('generates lessons only for the effective school year (no multi-year expansion)', () => {
    const lessons = buildRegularLessonsFromTemplate({
      template: createTemplate(), // effectiveStartDate '2026-04-20'
      teachers: [createTeacher({ id: 'teacher-active' })],
      students: [createStudent({ id: 'student-active' })],
    })

    expect(lessons.length).toBeGreaterThan(0)
    expect(new Set(lessons.map((row) => row.schoolYear))).toEqual(new Set([2026]))
    // 当年度内: 反映日(4/20) 〜 年度末(3/31)
    expect(lessons.every((row) => row.startDate === '2026-04-20' && row.endDate === '2027-03-31')).toBe(true)
  })
})

// 同席不可（docs/spec-template-conflict-v2.md §11・D1/D2/D13）: 印はテンプレの通常授業 1 件（生徒の項目 noCompanion）に付き、
// 生徒が 1 人だけの机でだけ意味を持つ。正規化・テンプレ作成の画面との往復・Excel・授業行の作成で印を落とさない。
describe('同席不可の印（テンプレのデータ）', () => {
  const teachers = [createTeacher({ id: 't001', name: '講師A' })]
  const students = [
    createStudent({ id: 's001', name: '生徒A', displayName: '生徒A' }),
    createStudent({ id: 's002', name: '生徒B', displayName: '生徒B' }),
  ]
  function templateWith(studentsOfDesk: RegularLessonTemplate['cells'][number]['desks'][number]['students']): RegularLessonTemplate {
    return {
      version: 1,
      effectiveStartDate: '2026-04-20',
      savedAt: '2026-04-17T00:00:00.000Z',
      cells: [{ dayOfWeek: 1, slotNumber: 1, desks: [{ deskIndex: 1, teacherId: 't001', students: studentsOfDesk }] }],
    }
  }
  const deskOf = (template: RegularLessonTemplate) => template.cells.find((cell) => cell.dayOfWeek === 1 && cell.slotNumber === 1)!.desks[0]

  it('normalizeRegularLessonTemplate: 1 人机の noCompanion: true は残る', () => {
    const normalized = normalizeRegularLessonTemplate(templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null]), 1)
    expect(deskOf(normalized).students[0]).toEqual({ studentId: 's001', subject: '数', note: '', noCompanion: true })
  })
  it('normalizeRegularLessonTemplate: 生徒 2 の席の 1 人机でも残る', () => {
    const normalized = normalizeRegularLessonTemplate(templateWith([null, { studentId: 's001', subject: '数', note: '', noCompanion: true }]), 1)
    expect(deskOf(normalized).students[1]?.noCompanion).toBe(true)
  })
  it('normalizeRegularLessonTemplate: 2 人机の noCompanion は落ちる', () => {
    const normalized = normalizeRegularLessonTemplate(templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, { studentId: 's002', subject: '英', note: '' }]), 1)
    expect(deskOf(normalized).students[0]).toEqual({ studentId: 's001', subject: '数', note: '' })
    expect(deskOf(normalized).students[0]).not.toHaveProperty('noCompanion')
  })
  it('normalizeRegularLessonTemplate: true 以外の値は落ちる', () => {
    for (const value of ['yes', 1, false]) {
      const normalized = normalizeRegularLessonTemplate(templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: value as unknown as true }, null]), 1)
      expect(deskOf(normalized).students[0]).not.toHaveProperty('noCompanion')
    }
  })
  it('印の無いテンプレは正規化しても項目を足さない（今と同じ）', () => {
    const normalized = normalizeRegularLessonTemplate(templateWith([{ studentId: 's001', subject: '数', note: '' }, null]), 1)
    expect(deskOf(normalized).students[0]).toEqual({ studentId: 's001', subject: '数', note: '' })
  })

  it('filterTemplateParticipantsForReferenceDate（テンプレ作成を開くときの基準）を通しても印が残る', () => {
    const filtered = filterTemplateParticipantsForReferenceDate({ template: templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null]), deskCount: 1, teachers, students, referenceDate: '2026-04-20' })
    expect(deskOf(filtered).students[0]?.noCompanion).toBe(true)
  })

  it('buildTemplateBoardCells → convertTemplateCellsToTemplate の往復で印が残る', () => {
    const cells = buildTemplateBoardCells({ template: templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null]), teachers, students, deskCount: 1 })
    const boardDesk = cells.find((cell) => cell.id === 'template_1_1')!.desks[0]
    expect(boardDesk.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    const back = convertTemplateCellsToTemplate({ cells, teachers, students, effectiveStartDate: '2026-04-20', deskCount: 1 })
    expect(deskOf(back).students[0]).toEqual({ studentId: 's001', subject: '数', note: '', noCompanion: true })
  })
  it('convertTemplateCellsToTemplate: 2 人机に印のある生徒がいても印は落とす（D2）', () => {
    const cells = buildTemplateBoardCells({ template: templateWith([{ studentId: 's001', subject: '数', note: '' }, { studentId: 's002', subject: '英', note: '' }]), teachers, students, deskCount: 1 })
    const desk = cells.find((cell) => cell.id === 'template_1_1')!.desks[0]
    desk.lesson!.studentSlots[0] = { ...desk.lesson!.studentSlots[0]!, noCompanion: true }
    const back = convertTemplateCellsToTemplate({ cells, teachers, students, effectiveStartDate: '2026-04-20', deskCount: 1 })
    expect(deskOf(back).students[0]).not.toHaveProperty('noCompanion')
  })
  it('印の無いテンプレは往復しても項目を足さない', () => {
    const cells = buildTemplateBoardCells({ template: templateWith([{ studentId: 's001', subject: '数', note: '' }, null]), teachers, students, deskCount: 1 })
    expect(cells.find((cell) => cell.id === 'template_1_1')!.desks[0].lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    const back = convertTemplateCellsToTemplate({ cells, teachers, students, effectiveStartDate: '2026-04-20', deskCount: 1 })
    expect(deskOf(back).students[0]).toEqual({ studentId: 's001', subject: '数', note: '' })
  })
  it('copyBoardCellsForTemplate: 盤面の「この日だけ同席可」（noCompanionReleased）はテンプレへ写さない。印は写す', () => {
    const boardCell = {
      id: '2026-04-20_1', dateKey: '2026-04-20', dayLabel: '月', dateLabel: '4/20', slotLabel: '1限', slotNumber: 1, timeLabel: '', isOpenDay: true,
      desks: [{ id: 'd1', teacher: '講師A', lesson: { id: 'l1', studentSlots: [{ id: 'x', name: '生徒A', managedStudentId: 's001', grade: '中1' as const, subject: '数' as const, lessonType: 'regular' as const, teacherType: 'normal' as const, noCompanion: true, noCompanionReleased: true }, null] as [import('../schedule-board/types').StudentEntry, null] } }],
    }
    const copied = copyBoardCellsForTemplate([boardCell])
    const student = copied[0].desks[0].lesson?.studentSlots[0]
    expect(student?.noCompanion).toBe(true)
    expect(student).not.toHaveProperty('noCompanionReleased')
  })

  it('buildRegularLessonsFromTemplate: 印のある机の行に noCompanion: true', () => {
    const rows = buildRegularLessonsFromTemplate({ template: templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null]), teachers, students })
    expect(rows).toHaveLength(1)
    expect(rows[0].noCompanion).toBe(true)
  })
  it('buildRegularLessonsFromTemplate: 生徒 2 の席の生徒に印 → 行では生徒 1 へ寄り noCompanion: true が残る', () => {
    const rows = buildRegularLessonsFromTemplate({ template: templateWith([null, { studentId: 's001', subject: '数', note: '', noCompanion: true }]), teachers, students })
    expect(rows[0].student1Id).toBe('s001')
    expect(rows[0].student2Id).toBe('')
    expect(rows[0].noCompanion).toBe(true)
  })
  it('buildRegularLessonsFromTemplate: 印の無い机の行には項目を足さない', () => {
    const rows = buildRegularLessonsFromTemplate({ template: templateWith([{ studentId: 's001', subject: '数', note: '' }, null]), teachers, students })
    expect(rows[0]).not.toHaveProperty('noCompanion')
  })

  it('Excel: 出力 → 取り込みの往復で印が残る。空いている側のセルの値が「同席不可」', () => {
    const template = templateWith([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null])
    const workbook = buildRegularLessonTemplateWorkbook(xlsx, { template, teachers, students, deskCount: 1 })
    const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['通常授業テンプレ'], { defval: '' })
    const row = rows.find((item) => item['曜日'] === '月' && item['時限'] === '1限')!
    expect(row['生徒1']).toBe('生徒A')
    expect(row['生徒2']).toBe('同席不可')
    expect(row['科目2']).toBe('')
    const parsed = parseRegularLessonTemplateWorkbook(xlsx, workbook, { fallbackTemplate: null, teachers, students, deskCount: 1 })
    expect(deskOf(parsed).students).toEqual([{ studentId: 's001', subject: '数', note: '', noCompanion: true }, null])
  })
  it('Excel: 生徒 2 の席に印のある生徒 → 生徒1 のセルが「同席不可」で往復しても残る', () => {
    const template = templateWith([null, { studentId: 's001', subject: '数', note: '', noCompanion: true }])
    const workbook = buildRegularLessonTemplateWorkbook(xlsx, { template, teachers, students, deskCount: 1 })
    const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['通常授業テンプレ'], { defval: '' })
    const row = rows.find((item) => item['曜日'] === '月' && item['時限'] === '1限')!
    expect(row['生徒1']).toBe('同席不可')
    const parsed = parseRegularLessonTemplateWorkbook(xlsx, workbook, { fallbackTemplate: null, teachers, students, deskCount: 1 })
    expect(deskOf(parsed).students).toEqual([null, { studentId: 's001', subject: '数', note: '', noCompanion: true }])
  })
  it('Excel: 印の無い机の空いている側は空欄のまま（今と同じ）', () => {
    const template = templateWith([{ studentId: 's001', subject: '数', note: '' }, null])
    const workbook = buildRegularLessonTemplateWorkbook(xlsx, { template, teachers, students, deskCount: 1 })
    const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['通常授業テンプレ'], { defval: '' })
    const row = rows.find((item) => item['曜日'] === '月' && item['時限'] === '1限')!
    expect(row['生徒2']).toBe('')
    const parsed = parseRegularLessonTemplateWorkbook(xlsx, workbook, { fallbackTemplate: null, teachers, students, deskCount: 1 })
    expect(deskOf(parsed).students[0]).not.toHaveProperty('noCompanion')
  })
})
