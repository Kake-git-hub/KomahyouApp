// 提出用QRの文書へ配布情報を後追い反映する 3 経路の配線(2026-11-03・INV-07 / INV-08)。
// 3 経路とも App.tsx から「操作中の教室 ID」を渡し、別教室の文書へ書かないこと、
// lectureSubmission.ts の実装が読んだ doc を丸ごと書き戻さない(setDoc({ ...data }) に戻らない)ことを字面で固定する。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8')
const IMPL = readFileSync(fileURLToPath(new URL('./lectureSubmission.ts', import.meta.url)), 'utf8')

function functionBody(name: string) {
  const start = IMPL.indexOf(`export async function ${name}(`)
  expect(start, name).toBeGreaterThan(0)
  const next = IMPL.indexOf('\nexport ', start + 10)
  return IMPL.slice(start, next > 0 ? next : undefined)
}

describe('配布情報の後追い反映(App.tsx → lectureSubmission.ts)', () => {
  it('App は 3 経路とも操作中の教室 ID を渡す(INV-08)', () => {
    expect(APP).toContain('updateSubmissionOccupiedSlots(existingTokenEntries, actingClassroomId)')
    expect(APP).toContain('updateSubmissionGroupClassEligibility(token, [...sessionGroupClassSubjects], actingClassroomId)')
    expect(APP).toContain('updateSubmissionReopenedSlots(input.submissionToken, input.reopenedSlots ?? [], actingClassroomId)')
  })

  it('後追い反映の 3 経路と登録・登録解除は、別教室ガードを通し、部分更新(updateDoc)だけで書く(INV-07)', () => {
    // 2026-11-03: 室長の「登録」(markLectureSubmissionDocAsSubmitted)と「登録解除」(resetLectureSubmissionDoc)も同じ形にした。
    for (const name of ['updateSubmissionOccupiedSlots', 'updateSubmissionGroupClassEligibility', 'updateSubmissionReopenedSlots', 'markLectureSubmissionDocAsSubmitted', 'resetLectureSubmissionDoc']) {
      const body = functionBody(name)
      expect(body, name).toContain('isForeignClassroomSubmissionDoc(')
      expect(body, name).toContain('await updateDoc(docRef, ')
      expect(body, name).not.toContain('setDoc(')
      expect(body, name).not.toContain('...data')
    }
  })

  it('後追い反映の生徒の項目にその生徒の期間、講師の項目に全体の期間が入る(学年ごとの講習期間 §A-2・INV-09)', () => {
    expect(APP).toContain('const studentPeriod = resolveStudentLecturePeriod(session, s)')
    expect(APP).toContain('sessionStartDate: studentPeriod.startDate, sessionEndDate: studentPeriod.endDate, reopenedSlots: studentInput?.reopenedSlots ?? [], schedulePublished })')
    expect(APP).toContain('sessionStartDate: session.startDate, sessionEndDate: session.endDate, reopenedSlots: teacherInput?.reopenedSlots ?? [], schedulePublished })')
    // 新規発行の生徒にもその生徒の期間を渡す・QR を出す生徒の在籍判定もその生徒の期間で見る
    expect(APP).toContain('period: resolveStudentLecturePeriod(session, s),')
    expect(APP).toContain('students.filter((s) => isStudentEnrolledForLecturePeriod(session, s))')
  })

  it('後追い反映の生徒と講師の両方の項目に、定休日と強制開校日を渡す(提出ページの休校日判定)', () => {
    expect(APP).toContain('const tokenClosedWeekdays = [...classroomSettings.closedWeekdays]')
    expect(APP).toContain('const tokenForceOpenDates = [...classroomSettings.forceOpenDates]')
    const passed = 'holidayDates: tokenHolidayDates, closedWeekdays: tokenClosedWeekdays, forceOpenDates: tokenForceOpenDates,'
    const pushes = APP.split('\n').filter((line) => line.includes('existingTokenEntries.push({'))
    expect(pushes).toHaveLength(2)
    for (const line of pushes) expect(line).toContain(passed)
  })

  it('期間が変わった講習は日程公開の切り替えと同じ所で、その講習の期間で書き直す(updateSubmissionOccupiedSlots 経由・操作中の教室 ID つき)', () => {
    // 2026-12-04 レビュー指摘(INV-08): 前回の記録は開いている教室ごと(教室を切り替えただけでは書き直さない・lecturePeriodChange.test.ts)。
    const call = 'selectLectureSubmissionRewriteSessionIds(previousLectureSubmissionRewriteRef.current, actingClassroomId, specialSessions)'
    expect(APP).toContain(call)
    expect(APP).toContain('previousLectureSubmissionRewriteRef.current = memo')
    const effectStart = APP.indexOf(call)
    const effectEnd = APP.indexOf('}, [actingClassroomId, ensureScheduleSubmissionTokens, specialSessions])', effectStart)
    expect(effectEnd).toBeGreaterThan(effectStart)
    const effect = APP.slice(effectStart, effectEnd)
    expect(effect).toContain('void ensureScheduleSubmissionTokens(session.startDate, session.endDate)')
    // 書き直しは ensureScheduleSubmissionTokens の後追い反映 1 本(別の書き込み経路を作らない)
    expect(APP.match(/updateSubmissionOccupiedSlots\(/g)?.length).toBe(1)
  })

  it('特別講習画面へ「伸ばすときの確認」を渡す(提出済みで期間が伸びる生徒がいるときだけ window.confirm・人数と表示名の一覧を見せる)', () => {
    expect(APP).toContain("confirmStudentPeriodChange={(before, after) => confirmLecturePeriodExtension(before, after, students, (text) => window.confirm(text), (studentId) => { const student = students.find((row) => row.id === studentId); return student ? getStudentDisplayName(student) : '' })}")
  })
})
