// 教室データ(または core 部品)の「管理データ件数」を数える純関数(空データ上書き拒否 K-4・§9-4-6 で使う)。
// 2026-12-04 に index.ts から中身を変えずに移した(段階 C の partsSave でも送られた core の件数を同じ数え方で数えるため)。
// ★数え方を変えると空データ上書き拒否の判定が変わる(目次の managementCount と比べる)。変えるときは両方の経路を確かめる。

export function countRegularTemplateEntries(template: unknown) {
  if (!template || typeof template !== 'object' || !Array.isArray((template as { cells?: unknown[] }).cells)) return 0
  return ((template as { cells: unknown[] }).cells).reduce<number>((cellTotal, cell) => {
    if (!cell || typeof cell !== 'object' || !Array.isArray((cell as { desks?: unknown[] }).desks)) return cellTotal
    return cellTotal + ((cell as { desks: unknown[] }).desks).reduce<number>((deskTotal, desk) => {
      if (!desk || typeof desk !== 'object') return deskTotal
      const students = Array.isArray((desk as { students?: unknown[] }).students)
        ? (desk as { students: unknown[] }).students.filter(Boolean).length
        : 0
      const teacher = typeof (desk as { teacherId?: unknown }).teacherId === 'string' && (desk as { teacherId: string }).teacherId.trim() ? 1 : 0
      return deskTotal + students + teacher
    }, 0)
  }, 0)
}

export function countClassroomManagementData(payload: Record<string, unknown>) {
  const settings = payload.classroomSettings && typeof payload.classroomSettings === 'object'
    ? payload.classroomSettings as Record<string, unknown>
    : {}
  return [
    payload.managers,
    payload.teachers,
    payload.students,
    payload.regularLessons,
    payload.groupLessons,
    settings.regularLessonTemplateHistory,
    settings.preTemplateRegularLessons,
    settings.initialSetupMakeupStocks,
    settings.initialSetupLectureStocks,
  ].reduce<number>((total, rows) => total + (Array.isArray(rows) ? rows.length : 0), 0)
    + countRegularTemplateEntries(settings.regularLessonTemplate)
}
