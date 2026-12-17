// 同席不可（docs/spec-template-conflict-v2.md §11-6）: 保留の「下段（手入力）を採用」と同席不可で閉じた席（最終レビュー 2026-12-17 指摘 1）。
// 「この日だけ同席可」にした後の採用は通る（保留のメニューから解除へたどり着ける）・印の無い机は今のまま・閉じた席が理由でない文言は今のまま。

import { describe, expect, it } from 'vitest'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { ClassroomSettings } from '../../types/appState'
import type { DeskCell, SlotCell, StudentEntry } from './types'
import { buildManagedScheduleCellsForRange, computePendingDeskResolution, type TemplatePendingResolutionLedgers } from './ScheduleBoardScreen'
import { buildTemplatePendingDeskKey, type TemplatePendingDeskMap } from './templatePendingDesks'
import { describeTemplatePendingCollapseFailure } from './templatePendingResolution'
import { computeNoCompanionSeatToggle, findNoCompanionViolationSeats } from './noCompanion'

const WEEK_START = '2026-10-05'
const WEEK_END = '2026-10-11'
const DATE = '2026-10-07'
const SLOT = 5
const CELL_ID = `${DATE}_${SLOT}`

const studentRow = (id: string, name: string): StudentRow => ({ id, name, displayName: name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-05-01' })
const teacherRow = (id: string, name: string): TeacherRow => ({ id, name, email: `${id}@example.com`, entryDate: '2025-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }] })
const students = [studentRow('s001', '生徒A'), studentRow('s002', '生徒B'), studentRow('s003', '生徒C')]
const teachers = [teacherRow('t001', '講師A'), teacherRow('t002', '講師B')]
const row = (id: string, teacherId: string, student1Id: string, extra: Partial<RegularLessonRow> = {}): RegularLessonRow => ({
  id, schoolYear: 2026, teacherId, student1Id, subject1: student1Id ? '数' : '', startDate: '', endDate: '', student2Id: '', subject2: '',
  student2StartDate: '', student2EndDate: '', nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 3, slotNumber: SLOT,
  ...extra,
})
const settings = () => ({ closedWeekdays: [], holidayDates: [], forceOpenDates: [], deskCount: 2, templateFreezeBeforeDate: DATE }) as unknown as ClassroomSettings

function buildWeeks(rows: RegularLessonRow[]): SlotCell[][] {
  return [buildManagedScheduleCellsForRange({ range: { startDate: WEEK_START, endDate: WEEK_END, periodValue: '', personId: '' }, fallbackStartDate: WEEK_START, fallbackEndDate: WEEK_END, classroomSettings: settings(), teachers, students, regularLessons: rows, boardWeeks: [] })]
}
const cellOf = (weeks: SlotCell[][]) => weeks.flat().find((cell) => cell.id === CELL_ID)!
const desk0Of = (weeks: SlotCell[][]) => cellOf(weeks).desks[0]
const ids = (desk: DeskCell) => (desk.lesson?.studentSlots ?? [null, null]).map((student) => student?.managedStudentId ?? null)
const manualC = (): StudentEntry => ({ id: 'manual_s003', name: '生徒C', managedStudentId: 's003', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal', manualAdded: true })

const emptyLedgers = (): TemplatePendingResolutionLedgers => ({
  manualLectureStockCounts: {}, manualLectureStockOrigins: {}, manualMakeupAdjustments: {}, fallbackLectureStockStudents: {}, fallbackMakeupStudents: {},
  suppressedMakeupOrigins: {}, suppressedRegularLessonOccurrences: [], scheduleCountAdjustments: [],
})
const CONTEXT = {
  managedStudentByAnyName: new Map<string, StudentRow>(students.map((student) => [student.name, student])),
  resolveDisplayName: (name: string) => name,
  resolveStockId: (student: StudentEntry) => student.managedStudentId ?? student.name,
  ledgerOriginDatesByKey: {} as Record<string, string[]>,
}

/** 上段 = [印のある A, 空]（テンプレ）・下段の生徒 2 の席 = 手入力 C の保留。 */
function setup(rows: RegularLessonRow[]) {
  const weeks = buildWeeks(rows)
  const deskId = desk0Of(weeks).id
  const key = buildTemplatePendingDeskKey(CELL_ID, deskId)
  const pending: TemplatePendingDeskMap = { [key]: { lower: { lesson: { id: 'pending_lower', studentSlots: [null, manualC()] } }, effectiveStartDate: DATE, createdAt: '2026-09-29T10:00:00.000Z' } }
  return { weeks, deskId, key, pending }
}
const adopt = (weeks: SlotCell[][], deskId: string, pending: TemplatePendingDeskMap) => computePendingDeskResolution({ mode: 'adopt-existing', weeks, cellId: CELL_ID, deskId, lowerIndex: 1, templatePendingDesks: pending, ledgers: emptyLedgers(), ...CONTEXT })

describe('同席不可: 保留の「下段（手入力）を採用」で上がる先の席が閉じている', () => {
  // 案 Y（2026-12-17 確定・§11-6）: 今までどおり（v1.5.572 の旧来の予備）。確認文で A の取り下げを見せたうえで、印のある A を取り下げ（抑止キー）、
  // C が生徒 2 の席に 1 人で座る。A が外れるので同席不可の違反は生まれない。
  it('上がる先が閉じた席でも採用は通る: A は取り下げ（抑止キー）・C が 1 人で座る・同席不可の違反は無い', () => {
    const { weeks, deskId, key, pending } = setup([row('r0', 't001', 's001', { noCompanion: true }), row('r1', 't002', '')])
    const result = adopt(weeks, deskId, pending)
    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return
    const desk = desk0Of(result.nextWeeks)
    expect(ids(desk)).toEqual([null, 's003'])
    expect(result.ledgers.suppressedRegularLessonOccurrences).toEqual([`s001__数__${DATE}__${SLOT}`])
    expect(result.nextTemplatePendingDesks[key]).toBeUndefined()
    expect(findNoCompanionViolationSeats(desk)).toEqual([])
    expect(result.message).toContain('生徒A を取り下げ')
  })

  it('対照: A を「この日だけ同席可」にした後の採用は通る（A は残り、C が生徒 2 の席へ上がる・保留は消える）', () => {
    const { weeks, deskId, key, pending } = setup([row('r0', 't001', 's001', { noCompanion: true }), row('r1', 't002', '')])
    const released = computeNoCompanionSeatToggle(weeks, 0, CELL_ID, 0, 1, 'release')
    expect(released).not.toBeNull()
    const result = adopt(released!, deskId, pending)
    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return
    expect(ids(desk0Of(result.nextWeeks))).toEqual(['s001', 's003'])
    expect(result.nextTemplatePendingDesks[key]).toBeUndefined()
  })

  it('守り: 印の無い机は今までどおり採用が通る（A は残り、C が生徒 2 の席へ）', () => {
    const { weeks, deskId, pending } = setup([row('r0', 't001', 's001'), row('r1', 't002', '')])
    const result = adopt(weeks, deskId, pending)
    expect(result.status).toBe('applied')
    if (result.status === 'applied') expect(ids(desk0Of(result.nextWeeks))).toEqual(['s001', 's003'])
  })

  it('守り: 閉じた席が理由でない both-rows-live の文言は今のまま', () => {
    expect(describeTemplatePendingCollapseFailure('both-rows-live')).toBe('元の席が空いていません。上段の生徒を動かすか「テンプレを採用」を選んでください。')
  })
})
