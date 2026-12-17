// 通常授業の行（RegularLessonRow）の正規化（同席不可の印 noCompanion を落とさない・docs/spec-template-conflict-v2.md §11）。
import { describe, expect, it } from 'vitest'
import { normalizeRegularLessonStudentColumns, packSortRegularLessonRows, type RegularLessonRow } from './regularLessonModel'

function row(overrides: Partial<RegularLessonRow> = {}): RegularLessonRow {
  return {
    id: 'r1', schoolYear: 2026, teacherId: 't001', student1Id: '', subject1: '', student1Note: '', startDate: '', endDate: '',
    student2Id: 's001', subject2: '数', student2Note: '', student2StartDate: '', student2EndDate: '',
    nextStudent1Id: '', nextSubject1: '', nextStudent2Id: '', nextSubject2: '', dayOfWeek: 1, slotNumber: 1, ...overrides,
  }
}

describe('normalizeRegularLessonStudentColumns と同席不可の印', () => {
  it('生徒 2 を 1 へ寄せても行の noCompanion は残る', () => {
    const normalized = normalizeRegularLessonStudentColumns(row({ noCompanion: true }))
    expect(normalized.student1Id).toBe('s001')
    expect(normalized.student2Id).toBe('')
    expect(normalized.noCompanion).toBe(true)
  })
  it('packSortRegularLessonRows を通しても残る', () => {
    const [sorted] = packSortRegularLessonRows([row({ noCompanion: true })])
    expect(sorted.noCompanion).toBe(true)
  })
  it('印の無い行には項目を足さない', () => {
    expect(normalizeRegularLessonStudentColumns(row())).not.toHaveProperty('noCompanion')
  })
})
