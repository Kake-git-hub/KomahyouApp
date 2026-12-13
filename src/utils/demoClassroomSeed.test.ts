// デモ用の教室データ(生徒 30・講師 15・通常授業テンプレ)を組み立てる純関数のテスト(2026-12-14 オーナー指示・c002 のデモ教室)。
// 道具 tools/seed-demo-classroom.mjs がこの関数で作ったデータを保存の callable(saveClassroomSnapshot)へ送る。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getStudentDisplayName, getTeacherDisplayName, resolveScheduledStatus } from '../components/basic-data/basicDataModel'
import { buildRegularLessonsFromTemplate } from '../components/regular-template/regularLessonTemplate'
import { canTeacherHandleStudentSubject, createInitialBoardSnapshot } from '../components/schedule-board/ScheduleBoardScreen'
import { resolveStudentOrigin } from '../components/schedule-board/placementOrigin'
import type { GradeLabel, SlotCell } from '../components/schedule-board/types'
import { auditClassroomSnapshot } from '../../tools/invAuditEntry'
import { buildEmptyClassroomPayload } from './emptyClassroomPayload'
import {
  DEMO_STUDENT_COUNT,
  DEMO_TEACHER_COUNT,
  buildDemoClassroomPayload,
  buildDemoStudents,
  buildDemoTeachers,
  planDemoTemplateDesks,
  resolveJstDateKey,
  resolveJstWeekStartDateKey,
  summarizeDemoClassroomPayload,
} from './demoClassroomSeed'
import {
  elementaryStudentSubjectOptions,
  highSchoolStudentSubjectOptions,
  middleSchoolStudentSubjectOptions,
  resolveGradeLabelFromBirthDate,
} from './studentGradeSubject'

// 2026-12-14(月) 12:00 JST = 03:00 UTC(UTC でも同じ日付なので、実行環境の TZ に依らない)。
const MONDAY_NOW = new Date('2026-12-14T03:00:00.000Z')
// 2026-12-16(水) 12:00 JST(週の途中に流した場合)。
const WEDNESDAY_NOW = new Date('2026-12-16T03:00:00.000Z')
const CLASSROOM_ID = 'demoClassroomA0000001'

function useClock(now: Date) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
}

afterEach(() => {
  vi.useRealTimers()
})

function subjectOptionsForGrade(grade: string) {
  if (grade.startsWith('小')) return elementaryStudentSubjectOptions
  if (grade.startsWith('中')) return middleSchoolStudentSubjectOptions
  return highSchoolStudentSubjectOptions
}

function studentCellsOfDate(weeks: SlotCell[][], dateKey: string) {
  return weeks.flat().filter((cell) => cell.dateKey === dateKey)
}

function lessonNamesInCell(cell: SlotCell) {
  return cell.desks.flatMap((desk) => (desk.lesson?.studentSlots ?? []).filter(Boolean).map((student) => student!.name))
}

describe('JST の日付と週の月曜', () => {
  it('UTC の夜でも JST の日付・月曜を返す', () => {
    // 2026-12-13 16:55 UTC = 2026-12-14 01:55 JST(月)
    expect(resolveJstDateKey(new Date('2026-12-13T16:55:00Z'))).toBe('2026-12-14')
    expect(resolveJstWeekStartDateKey(new Date('2026-12-13T16:55:00Z'))).toBe('2026-12-14')
    // 日曜は前の月曜の週(盤面の getWeekStart と同じ・月曜始まり)
    expect(resolveJstWeekStartDateKey(new Date('2026-12-20T03:00:00Z'))).toBe('2026-12-14')
    expect(resolveJstWeekStartDateKey(WEDNESDAY_NOW)).toBe('2026-12-14')
  })
})

describe('名簿(生徒 30・講師 15)', () => {
  it('名前は「生徒1」〜「生徒30」「講師1」〜「講師15」、ID は画面の採番と同じ s001 / t001 から', () => {
    const teachers = buildDemoTeachers({ entryDate: '2026-12-14' })
    const students = buildDemoStudents({ entryDate: '2026-12-14', referenceDate: '2026-12-14' })
    expect(DEMO_TEACHER_COUNT).toBe(15)
    expect(DEMO_STUDENT_COUNT).toBe(30)
    expect(teachers.map((teacher) => teacher.name)).toEqual(Array.from({ length: 15 }, (_, index) => `講師${index + 1}`))
    expect(teachers.map((teacher) => teacher.id)).toEqual(Array.from({ length: 15 }, (_, index) => `t${String(index + 1).padStart(3, '0')}`))
    expect(students.map((student) => student.name)).toEqual(Array.from({ length: 30 }, (_, index) => `生徒${index + 1}`))
    expect(students.map((student) => student.id)).toEqual(Array.from({ length: 30 }, (_, index) => `s${String(index + 1).padStart(3, '0')}`))
    expect(students.map(getStudentDisplayName)).toEqual(students.map((student) => student.name))
    expect(teachers.map(getTeacherDisplayName)).toEqual(teachers.map((teacher) => teacher.name))
  })

  it('画面の「追加」と同じ項目を持ち、入塾日の日から在籍・学年は小〜高まで散らばる', () => {
    const teachers = buildDemoTeachers({ entryDate: '2026-12-14' })
    const students = buildDemoStudents({ entryDate: '2026-12-14', referenceDate: '2026-12-14' })
    for (const teacher of teachers) {
      expect(Object.keys(teacher).sort()).toEqual(['displayName', 'email', 'entryDate', 'id', 'name', 'subjectCapabilities', 'withdrawDate'])
      expect(teacher.entryDate).toBe('2026-12-14')
      expect(teacher.withdrawDate).toBe('未定')
      expect(teacher.email).toBe('')
      expect(teacher.subjectCapabilities.length).toBeGreaterThan(0)
    }
    for (const student of students) {
      expect(Object.keys(student).sort()).toEqual(['birthDate', 'displayName', 'email', 'entryDate', 'id', 'isExternal', 'name', 'withdrawDate'])
      expect(student.entryDate).toBe('2026-12-14')
      expect(student.withdrawDate).toBe('')
      expect(student.isExternal).toBe(false)
      expect(resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, '2026-12-14')).toBe('在籍')
    }
    const grades = new Set(students.map((student) => resolveGradeLabelFromBirthDate(student.birthDate, '2026-12-14')))
    expect([...grades].some((grade) => grade.startsWith('小'))).toBe(true)
    expect([...grades].some((grade) => grade.startsWith('中'))).toBe(true)
    expect([...grades].some((grade) => grade.startsWith('高'))).toBe(true)
    expect(grades.has('高3')).toBe(false) // 3 月末で卒業(非在籍)になる学年は入れない
  })
})

describe('テンプレの割り振り(決め打ち・現実的な形)', () => {
  const referenceDate = '2026-12-14'
  const teachers = buildDemoTeachers({ entryDate: referenceDate })
  const students = buildDemoStudents({ entryDate: referenceDate, referenceDate })
  const plan = planDemoTemplateDesks({ students, teachers, referenceDate, deskCount: 14 })
  const studentById = new Map(students.map((student) => [student.id, student]))
  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]))

  it('生徒 1 人あたり週 1〜2 コマ・全員が入る', () => {
    const countByStudent = new Map<string, number>()
    for (const desk of plan) for (const entry of desk.students) countByStudent.set(entry.studentId, (countByStudent.get(entry.studentId) ?? 0) + 1)
    expect(countByStudent.size).toBe(30)
    for (const count of countByStudent.values()) {
      expect(count).toBeGreaterThanOrEqual(1)
      expect(count).toBeLessThanOrEqual(2)
    }
  })

  it('1 机に講師 1 人＋生徒 1〜2 人・平日(月〜金)の夕方(3〜5 限)・机は教室の机の数まで', () => {
    expect(plan.length).toBeGreaterThan(0)
    for (const desk of plan) {
      expect(desk.teacherId).toMatch(/^t\d{3}$/)
      expect(desk.students.length).toBeGreaterThanOrEqual(1)
      expect(desk.students.length).toBeLessThanOrEqual(2)
      expect(desk.dayOfWeek).toBeGreaterThanOrEqual(1)
      expect(desk.dayOfWeek).toBeLessThanOrEqual(5)
      expect([3, 4, 5]).toContain(desk.slotNumber)
      expect(desk.deskIndex).toBeGreaterThanOrEqual(1)
      expect(desk.deskIndex).toBeLessThanOrEqual(14)
    }
  })

  it('同じコマに同じ講師・同じ生徒は 2 回出ない(机番号も重ならない)・同じ生徒の 2 コマは別の日', () => {
    const byCell = new Map<string, typeof plan>()
    for (const desk of plan) byCell.set(`${desk.dayOfWeek}_${desk.slotNumber}`, [...(byCell.get(`${desk.dayOfWeek}_${desk.slotNumber}`) ?? []), desk])
    for (const desks of byCell.values()) {
      const teacherIds = desks.map((desk) => desk.teacherId)
      expect(new Set(teacherIds).size).toBe(teacherIds.length)
      const studentIds = desks.flatMap((desk) => desk.students.map((entry) => entry.studentId))
      expect(new Set(studentIds).size).toBe(studentIds.length)
      const deskIndexes = desks.map((desk) => desk.deskIndex)
      expect(new Set(deskIndexes).size).toBe(deskIndexes.length)
    }
    const daysByStudent = new Map<string, number[]>()
    for (const desk of plan) for (const entry of desk.students) daysByStudent.set(entry.studentId, [...(daysByStudent.get(entry.studentId) ?? []), desk.dayOfWeek])
    for (const days of daysByStudent.values()) expect(new Set(days).size).toBe(days.length)
  })

  it('科目は学年で選べる科目・講師は担当科目と学年の上限で教えられる生徒だけ(盤面の判定 canTeacherHandleStudentSubject)', () => {
    for (const desk of plan) {
      const teacher = teacherById.get(desk.teacherId)!
      for (const entry of desk.students) {
        const student = studentById.get(entry.studentId)!
        const grade = resolveGradeLabelFromBirthDate(student.birthDate, referenceDate) as GradeLabel
        expect(subjectOptionsForGrade(grade)).toContain(entry.subject)
        expect(canTeacherHandleStudentSubject(teacher, entry.subject, grade)).toBe(true)
      }
    }
  })

  it('講師は決めた出勤できる曜日にだけ入る(週 3 日まで)', () => {
    const daysByTeacher = new Map<string, Set<number>>()
    for (const desk of plan) daysByTeacher.set(desk.teacherId, new Set([...(daysByTeacher.get(desk.teacherId) ?? []), desk.dayOfWeek]))
    for (const days of daysByTeacher.values()) expect(days.size).toBeLessThanOrEqual(3)
  })

  it('同じ入力なら同じ結果(乱数を使わない)', () => {
    expect(planDemoTemplateDesks({ students, teachers, referenceDate, deskCount: 14 })).toEqual(plan)
  })
})

describe('教室データ一式(テンプレを今週の月曜から保存した形)', () => {
  beforeEach(() => useClock(MONDAY_NOW))

  it('生徒 30・講師 15・テンプレ(反映日=今週の月曜)・通常授業の行はテンプレから作った行と同じ', () => {
    const { payload, summary } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    expect(payload.students).toHaveLength(30)
    expect(payload.teachers).toHaveLength(15)
    const template = payload.classroomSettings.regularLessonTemplate!
    expect(template.effectiveStartDate).toBe('2026-12-14')
    expect(template.savedAt).toBe(MONDAY_NOW.toISOString())
    expect(payload.classroomSettings.templateFreezeBeforeDate).toBe('2026-12-14')
    expect(payload.classroomSettings.regularLessonTemplateHistory).toEqual([template])
    expect(payload.classroomSettings.preTemplateRegularLessons).toEqual([])
    expect(payload.regularLessons).toEqual(buildRegularLessonsFromTemplate({ template, teachers: payload.teachers, students: payload.students }))
    expect(payload.regularLessons.every((row) => row.startDate === '2026-12-14')).toBe(true)
    expect(summary).toEqual(summarizeDemoClassroomPayload(payload))
    expect(summary.studentCount).toBe(30)
    expect(summary.teacherCount).toBe(15)
    expect(summary.templateDeskCount).toBe(payload.regularLessons.length)
    expect(summary.templateStudentLessonCount).toBeGreaterThanOrEqual(30)
    expect(summary.templateStudentLessonCount).toBeLessThanOrEqual(60)
    expect(summary.effectiveStartDate).toBe('2026-12-14')
    // 初期設定は済ませた扱い(室長が開いたとき初期設定の画面へ飛ばさない)
    expect(payload.classroomSettings.initialSetupCompletedAt).toBe(MONDAY_NOW.toISOString())
  })

  it('今週と来週の盤面にテンプレどおり講師と生徒が並び、先週には出ない', () => {
    const { payload } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const weeks = payload.boardState!.weeks
    const template = payload.classroomSettings.regularLessonTemplate!
    const teacherName = new Map(payload.teachers.map((teacher) => [teacher.id, teacher.name]))
    const studentName = new Map(payload.students.map((student) => [student.id, student.name]))
    const expectDayMatchesTemplate = (dateKey: string, dayOfWeek: number) => {
      const cells = studentCellsOfDate(weeks, dateKey)
      expect(cells.length).toBeGreaterThan(0)
      for (const templateCell of template.cells.filter((cell) => cell.dayOfWeek === dayOfWeek)) {
        const boardCell = cells.find((cell) => cell.slotNumber === templateCell.slotNumber)!
        const expectedDesks = templateCell.desks.filter((desk) => desk.teacherId)
        const boardDesks = boardCell.desks.filter((desk) => desk.teacher)
        expect(boardDesks.map((desk) => desk.teacher)).toEqual(expectedDesks.map((desk) => teacherName.get(desk.teacherId)))
        expect(boardDesks.map((desk) => (desk.lesson?.studentSlots ?? []).filter(Boolean).map((student) => student!.name))).toEqual(
          expectedDesks.map((desk) => desk.students.filter(Boolean).map((student) => studentName.get(student!.studentId))),
        )
      }
    }
    for (let offset = 0; offset < 5; offset += 1) {
      const thisWeek = `2026-12-${String(14 + offset).padStart(2, '0')}`
      expectDayMatchesTemplate(thisWeek, offset + 1)
      const nextWeek = `2026-12-${String(21 + offset).padStart(2, '0')}`
      expectDayMatchesTemplate(nextWeek, offset + 1)
      const lastWeek = `2026-12-${String(7 + offset).padStart(2, '0')}`
      for (const cell of studentCellsOfDate(weeks, lastWeek)) expect(lessonNamesInCell(cell)).toEqual([])
    }
  })

  it('置いた授業はテンプレの出自の印・通常授業(在庫・出欠記録は空)', () => {
    const { payload } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const students = payload.boardState!.weeks.flat().flatMap((cell) => cell.desks.flatMap((desk) => (desk.lesson?.studentSlots ?? []).filter(Boolean)))
    expect(students.length).toBeGreaterThan(0)
    for (const student of students) {
      expect(student!.lessonType).toBe('regular')
      // 出自の印はテンプレ(差分反映が付けない席は印なし＝推定でテンプレ・開き直しで印が付く。読み手は resolveStudentOrigin)。
      expect(resolveStudentOrigin(student!)).toBe('template')
      expect(student!.managedStudentId).toMatch(/^s\d{3}$/)
    }
    const board = payload.boardState!
    expect(board.manualMakeupAdjustments).toEqual({})
    expect(board.manualLectureStockCounts).toEqual({})
    expect(board.suppressedRegularLessonOccurrences).toEqual([])
    expect(board.scheduleCountAdjustments).toEqual([])
    expect(board.templatePendingDesks).toBeUndefined()
  })

  it('保証台帳の洗い出し(tools/invAuditEntry.ts)で違反 0 件', () => {
    const { payload } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const result = auditClassroomSnapshot({ classroomId: CLASSROOM_ID, payload, today: '2026-12-14' })
    expect(result.findings.filter((finding) => finding.severity === 'bug')).toEqual([])
  })

  it('開き直しても盤面が変わらない(読み込み時の再反映の不動点 = アプリの保存経路と同じ形)', () => {
    const { payload } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const reopened = createInitialBoardSnapshot({
      classroomSettings: payload.classroomSettings,
      teachers: payload.teachers,
      students: payload.students,
      regularLessons: payload.regularLessons,
      initialBoardState: payload.boardState,
      applyTemplateOriginRules: true,
    })
    const stripOrigin = (value: unknown) => JSON.parse(JSON.stringify(value, (key, entry) => (key === 'origin' ? undefined : entry)))
    expect(stripOrigin(reopened.weeks)).toEqual(stripOrigin(payload.boardState!.weeks))
  })

  it('同じ入力なら同じ結果', () => {
    const first = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    const second = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    expect(JSON.stringify(second.payload)).toBe(JSON.stringify(first.payload))
  })

  it('既存の教室データからは教室の設定(机の数・休校曜日・休日・日程表の見出し・配布トークン・初期設定の日時)と室長だけを引き継ぐ', () => {
    const base = buildEmptyClassroomPayload()
    base.classroomSettings = { ...base.classroomSettings, deskCount: 10, holidayDates: ['2026-12-31'], boardShareToken: 'token-x', initialSetupCompletedAt: '2026-12-13T00:00:00.000Z', scheduleHeader: { schoolName: '見出し' } }
    base.managers = [{ id: 'manager_001', name: '室長', email: '' }]
    base.students = [{ id: 's001', name: '試し', displayName: '試し', email: '', entryDate: '2026-12-13', withdrawDate: '', birthDate: '2012-05-01' }]
    const { payload } = buildDemoClassroomPayload({ now: MONDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: base })
    expect(payload.classroomSettings.deskCount).toBe(10)
    expect(payload.classroomSettings.holidayDates).toEqual(['2026-12-31'])
    expect(payload.classroomSettings.boardShareToken).toBe('token-x')
    expect(payload.classroomSettings.initialSetupCompletedAt).toBe('2026-12-13T00:00:00.000Z')
    expect(payload.classroomSettings.scheduleHeader).toEqual({ schoolName: '見出し' })
    expect(payload.managers).toEqual(base.managers)
    expect(payload.students.map((student) => student.name)).toEqual(Array.from({ length: 30 }, (_, index) => `生徒${index + 1}`))
    expect(payload.boardState!.weeks.every((week) => week.every((cell) => cell.desks.length === 10))).toBe(true)
  })

  it('実行環境の日付が JST の日付と違う(TZ が Asia/Tokyo でない)ときは作らない', () => {
    vi.setSystemTime(new Date('2026-12-13T16:00:00Z')) // UTC 12/13・JST 12/14
    if (resolveJstDateKey(new Date()) === `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`) return // 実行環境が JST なら比べられない
    expect(() => buildDemoClassroomPayload({ now: new Date('2026-12-13T16:00:00Z'), classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })).toThrow(/TZ=Asia\/Tokyo/)
  })
})

describe('週の途中に流したとき', () => {
  beforeEach(() => useClock(WEDNESDAY_NOW))

  it('反映日は今週の月曜・今日以降の盤面にテンプレどおり並ぶ', () => {
    const { payload } = buildDemoClassroomPayload({ now: WEDNESDAY_NOW, classroomId: CLASSROOM_ID, workspaceKey: 'demo', basePayload: buildEmptyClassroomPayload() })
    expect(payload.classroomSettings.regularLessonTemplate!.effectiveStartDate).toBe('2026-12-14')
    const weeks = payload.boardState!.weeks
    for (const dateKey of ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21']) {
      const names = studentCellsOfDate(weeks, dateKey).flatMap(lessonNamesInCell)
      expect(names.length).toBeGreaterThan(0)
    }
  })
})
