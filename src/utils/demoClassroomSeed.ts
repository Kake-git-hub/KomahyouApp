// デモ用の教室データ(生徒 30・講師 15・通常授業テンプレ)を組み立てる純関数(2026-12-14 オーナー指示「2 教室に 生徒1、生徒2、講師1、講師2
// という名前でいいので、生徒 30 人、講師 15 人をデータ入力して。テンプレも適当に作成して今週から保存して」)。
// 使い手は道具 tools/seed-demo-classroom.mjs だけ(アプリの画面からは呼ばない)。道具はここで作った教室データを、室長が「保存」を押したときと
// 同じ callable saveClassroomSnapshot へ送る。runbook: docs/runbooks/company-onboarding.md「デモ教室へデモデータを入れる」。
//
// ★作り方 = 室長が画面で行う順番をアプリの関数でなぞる(手で形を真似ない):
//   1. 基本データの「追加」: ID は画面と同じ採番(createNextManagedId)。項目は addTeacher / addStudent と同じ。
//   2. 初期設定の完了(completeInitialSetup): 盤面を createInitialBoardSnapshot で作り直す(先週・今週・来週の 3 週)。
//   3. テンプレ作成の画面で机に講師と生徒を置き、反映日を入れて保存: 画面の机(buildTemplateBoardCells の形)から
//      convertTemplateCellsToTemplate でテンプレを作り、handleSaveRegularLessonTemplateByDiff(第 2 版の差分反映・全教室)と同じ順で
//      buildRegularLessonsFromTemplate → 教室設定(履歴・反映日)→ computeTemplateDiffApplyForBoard → 盤面の保存形
//      (applyClassroomAvailability → cloneWeeksForPublish)を通す。
//   ★handleSaveRegularLessonTemplateByDiff は React の useCallback の中にあり外から呼べないため、その中の「呼ぶ関数と順番」だけをここに写した
//     (配線は src/utils/demoClassroomSeed.wiring.test.ts が本体の文字列で見張る)。新しい教室では差分反映の後処理
//     (丸ごと振替の補正・台帳の付け足し・抑止の足し引き)が 0 件になるはずなので、0 件でなければ例外にする(写していない処理を黙って飛ばさない)。
//
// ★日付: 反映日 = 実行日の属する週の月曜(JST)。盤面の関数は実行環境の時計(ローカル時刻)を読むので、TZ=Asia/Tokyo で動かすこと
//   (違えば例外)。乱数は使わない(同じ日付なら同じ結果)。
import { createNextManagedId } from '../components/basic-data/BasicDataScreen'
import { deriveManagedDisplayName, type GradeCeiling, type StudentRow, type TeacherRow, type TeacherSubjectCapability } from '../components/basic-data/basicDataModel'
import {
  buildRegularLessonsFromTemplate,
  buildTemplateBoardCells,
  convertTemplateCellsToTemplate,
  createRegularLessonTemplate,
  normalizeRegularLessonTemplate,
  type RegularLessonTemplate,
} from '../components/regular-template/regularLessonTemplate'
import { cloneGroupClassEntryMap } from '../components/schedule-board/groupClass'
import {
  applyClassroomAvailability,
  canTeacherHandleStudentSubject,
  cloneWeeksForPublish,
  computeTemplateDiffApplyForBoard,
  createInitialBoardSnapshot,
  REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT,
} from '../components/schedule-board/ScheduleBoardScreen'
import { buildTemplatePendingDesksPayload, resolveTemplateDiffApplyActive } from '../components/schedule-board/templatePendingDesks'
import type { GradeLabel, SubjectLabel } from '../components/schedule-board/types'
import type { AppSnapshotPayload, ClassroomSettings, PersistedBoardState } from '../types/appState'
import { buildEmptyClassroomPayload, createInitialClassroomSettings } from './emptyClassroomPayload'
import { isFeatureEnabledForClassroom } from './featureRollout'
import { resolveGradeLabelFromBirthDate } from './studentGradeSubject'

export const DEMO_STUDENT_COUNT = 30
export const DEMO_TEACHER_COUNT = 15
export const DEMO_STUDENT_NAME_PREFIX = '生徒'
export const DEMO_TEACHER_NAME_PREFIX = '講師'

/** 生徒の学年(小1=1 … 高2=11)と週の授業の科目(1〜2 コマ)。生徒1 から順に。科目は学年で選べる科目だけ(studentGradeSubject の一覧)。 */
const DEMO_STUDENT_PROFILES: ReadonlyArray<{ gradeNumber: number; subjects: readonly SubjectLabel[] }> = [
  { gradeNumber: 4, subjects: ['算'] },
  { gradeNumber: 4, subjects: ['算国'] },
  { gradeNumber: 5, subjects: ['英'] },
  { gradeNumber: 5, subjects: ['算'] },
  { gradeNumber: 5, subjects: ['国'] },
  { gradeNumber: 6, subjects: ['算'] },
  { gradeNumber: 6, subjects: ['英'] },
  { gradeNumber: 6, subjects: ['理社'] },
  { gradeNumber: 7, subjects: ['数'] },
  { gradeNumber: 7, subjects: ['英'] },
  { gradeNumber: 7, subjects: ['数'] },
  { gradeNumber: 7, subjects: ['英'] },
  { gradeNumber: 7, subjects: ['国'] },
  { gradeNumber: 8, subjects: ['数', '英'] },
  { gradeNumber: 8, subjects: ['英', '数'] },
  { gradeNumber: 8, subjects: ['数', '理'] },
  { gradeNumber: 8, subjects: ['英'] },
  { gradeNumber: 8, subjects: ['数'] },
  { gradeNumber: 9, subjects: ['数', '英'] },
  { gradeNumber: 9, subjects: ['英', '理'] },
  { gradeNumber: 9, subjects: ['数', '社'] },
  { gradeNumber: 9, subjects: ['英', '数'] },
  { gradeNumber: 9, subjects: ['数', '国'] },
  { gradeNumber: 9, subjects: ['理', '英'] },
  { gradeNumber: 10, subjects: ['数', '英'] },
  { gradeNumber: 10, subjects: ['英', '化'] },
  { gradeNumber: 10, subjects: ['数', '物'] },
  { gradeNumber: 11, subjects: ['数', '英'] },
  { gradeNumber: 11, subjects: ['英', '数'] },
  { gradeNumber: 11, subjects: ['化', '数'] },
]

const cap = (subject: string, maxGrade: GradeCeiling): TeacherSubjectCapability => ({ subject, maxGrade })

/**
 * 講師の担当科目(画面の講師の担当科目と同じ形)。講師1 から順に。
 * ★出勤できる曜日はアプリの講師データに項目が無い(講習の提出でだけ出勤不可を持つ)ので、割り振りの中だけで使う(resolveDemoTeacherWorkdays)。
 */
const DEMO_TEACHER_CAPABILITIES: ReadonlyArray<readonly TeacherSubjectCapability[]> = [
  [cap('数', '高3'), cap('英', '高3')],
  [cap('英', '高3'), cap('国', '高3')],
  [cap('数', '高3'), cap('理', '高3')],
  [cap('英', '高3'), cap('社', '中')],
  [cap('算', '小'), cap('国', '小'), cap('英', '中')],
  [cap('数', '中'), cap('理', '中'), cap('社', '中')],
  [cap('英', '中'), cap('国', '中')],
  [cap('数', '高3'), cap('物', '高3'), cap('化', '高3')],
  [cap('英', '高3'), cap('数', '中')],
  [cap('国', '高3'), cap('社', '高3')],
  [cap('数', '高2'), cap('英', '高2')],
  [cap('算', '小'), cap('理', '中'), cap('社', '中')],
  [cap('化', '高3'), cap('生', '高3'), cap('数', '中')],
  [cap('英', '高3'), cap('国', '中')],
  [cap('数', '高3'), cap('理', '高3')],
]

/** 授業を置く曜日(月〜金)と時限(3 限 16:20〜・4 限 18:00〜・5 限 19:40〜 = 平日の夕方)。 */
const DEMO_WEEKDAYS = [1, 2, 3, 4, 5] as const

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

/** JST の日付(YYYY-MM-DD)。 */
export function resolveJstDateKey(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** JST で now の属する週の月曜(盤面の getWeekStart と同じく月曜始まり・日曜は前の月曜)。 */
export function resolveJstWeekStartDateKey(now: Date): string {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  const day = jst.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  jst.setUTCDate(jst.getUTCDate() + diff)
  return jst.toISOString().slice(0, 10)
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** 学年の年度(4/1 始まり)。 */
function resolveSchoolYear(dateKey: string) {
  const [year, month] = dateKey.split('-').map(Number)
  return month >= 4 ? year : year - 1
}

/** 講師の出勤できる曜日(割り振りの中だけで使う・週 3 日・どの曜日も 9 人)。講師1 = 月水金、講師2 = 月火木 … */
export function resolveDemoTeacherWorkdays(teacherIndex: number): number[] {
  return [teacherIndex % 5, (teacherIndex + 2) % 5, (teacherIndex + 4) % 5].map((offset) => offset + 1).sort((a, b) => a - b)
}

/** 講師 15 人(基本データの「追加」と同じ項目・ID は画面の採番 createNextManagedId・表示名は deriveManagedDisplayName)。 */
export function buildDemoTeachers(params: { entryDate: string }): TeacherRow[] {
  const teachers: TeacherRow[] = []
  DEMO_TEACHER_CAPABILITIES.forEach((capabilities, index) => {
    const name = `${DEMO_TEACHER_NAME_PREFIX}${index + 1}`
    teachers.push({
      id: createNextManagedId('teacher', teachers.map((row) => row.id)),
      name,
      // 画面の講師の「追加」(BasicDataScreen addTeacher)と同じく、表示名の欄が空なら名前から作る(結果は名前と同じ「講師N」)。
      displayName: deriveManagedDisplayName(name),
      email: '',
      entryDate: params.entryDate,
      withdrawDate: '未定',
      subjectCapabilities: capabilities.map((entry) => ({ ...entry })),
    })
  })
  return teachers
}

/**
 * 生徒 30 人(基本データの「追加」と同じ項目・ID は画面の採番)。生年月日は referenceDate の年度でその学年になる 4/2〜12 月生まれ
 * (学年の計算 resolveGradeNumberFromBirthDate は 4/2〜翌 4/1 生まれを同じ学年に数える)。
 */
export function buildDemoStudents(params: { entryDate: string; referenceDate: string }): StudentRow[] {
  const schoolYear = resolveSchoolYear(params.referenceDate)
  const students: StudentRow[] = []
  DEMO_STUDENT_PROFILES.forEach((profile, index) => {
    const name = `${DEMO_STUDENT_NAME_PREFIX}${index + 1}`
    const birthYear = schoolYear - 6 - profile.gradeNumber
    const month = 4 + (index % 9)
    const day = 2 + ((index * 7) % 26)
    students.push({
      id: createNextManagedId('student', students.map((row) => row.id)),
      name,
      displayName: name,
      email: '',
      entryDate: params.entryDate,
      withdrawDate: '',
      birthDate: `${String(birthYear).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`,
      isExternal: false,
    })
  })
  return students
}

export type DemoTemplateDeskPlan = {
  dayOfWeek: number
  slotNumber: number
  /** テンプレの机番号(1 始まり)。 */
  deskIndex: number
  teacherId: string
  students: Array<{ studentId: string; subject: SubjectLabel }>
}

function resolveDemoSlotNumber(gradeNumber: number, studentIndex: number, lessonIndex: number) {
  if (gradeNumber <= 6) return 3
  if (gradeNumber <= 8) return 4
  if (gradeNumber === 9) return (studentIndex + lessonIndex) % 2 === 0 ? 4 : 5
  return 5
}

/**
 * テンプレの机の割り振り(決め打ち)。生徒ごとの科目を曜日(2 コマの生徒は 2 日あけた別の日)と時限(小学生 3 限・中1〜2 4 限・中3 4/5 限・高校 5 限)に置き、
 * コマごとに先頭から 2 人ずつ「両方を教えられる講師」がいれば同じ机にまとめる(いなければ 1 人)。講師は出勤できる曜日・そのコマに未配置・
 * 担当科目と学年の上限(canTeacherHandleStudentSubject)で選び、同じ日に入っている講師 → 担当の少ない講師 → ID の順で決める。
 * 講師が見つからない・机が足りないときは例外(作れない形を黙って作らない)。
 */
export function planDemoTemplateDesks(params: { students: StudentRow[]; teachers: TeacherRow[]; referenceDate: string; deskCount: number }): DemoTemplateDeskPlan[] {
  const { students, teachers, referenceDate, deskCount } = params
  type PlannedLesson = { studentId: string; subject: SubjectLabel; grade: GradeLabel; order: number }
  const lessonsByCell = new Map<string, PlannedLesson[]>()
  students.forEach((student, studentIndex) => {
    const profile = DEMO_STUDENT_PROFILES[studentIndex]
    if (!profile) return
    const grade = resolveGradeLabelFromBirthDate(student.birthDate, referenceDate)
    if (!grade) throw new Error(`生徒 ${student.id} の学年を決められません。`)
    profile.subjects.forEach((subject, lessonIndex) => {
      const dayOfWeek = DEMO_WEEKDAYS[(studentIndex + lessonIndex * 2) % DEMO_WEEKDAYS.length]
      const slotNumber = resolveDemoSlotNumber(profile.gradeNumber, studentIndex + 1, lessonIndex)
      const key = `${dayOfWeek}_${slotNumber}`
      lessonsByCell.set(key, [...(lessonsByCell.get(key) ?? []), { studentId: student.id, subject, grade, order: studentIndex }])
    })
  })

  const deskCountByTeacher = new Map<string, number>()
  const daysByTeacher = new Map<string, Set<number>>()
  const workdaysByTeacher = new Map(teachers.map((teacher, index) => [teacher.id, new Set(resolveDemoTeacherWorkdays(index))]))
  const plan: DemoTemplateDeskPlan[] = []
  const cellKeys = [...lessonsByCell.keys()].sort((left, right) => {
    const [leftDay, leftSlot] = left.split('_').map(Number)
    const [rightDay, rightSlot] = right.split('_').map(Number)
    return leftDay - rightDay || leftSlot - rightSlot
  })
  for (const key of cellKeys) {
    const [dayOfWeek, slotNumber] = key.split('_').map(Number)
    const remaining = [...(lessonsByCell.get(key) ?? [])].sort((left, right) => left.order - right.order)
    const usedTeacherIds = new Set<string>()
    const pickTeacher = (lessons: PlannedLesson[]) => {
      const candidates = teachers.filter((teacher) => (
        workdaysByTeacher.get(teacher.id)?.has(dayOfWeek)
        && !usedTeacherIds.has(teacher.id)
        && lessons.every((lesson) => canTeacherHandleStudentSubject(teacher, lesson.subject, lesson.grade))
      ))
      candidates.sort((left, right) => {
        const leftSameDay = daysByTeacher.get(left.id)?.has(dayOfWeek) ? 0 : 1
        const rightSameDay = daysByTeacher.get(right.id)?.has(dayOfWeek) ? 0 : 1
        return leftSameDay - rightSameDay
          || (deskCountByTeacher.get(left.id) ?? 0) - (deskCountByTeacher.get(right.id) ?? 0)
          || left.id.localeCompare(right.id)
      })
      return candidates[0] ?? null
    }
    // 教えられる講師の少ない生徒から机を決める(化学の生徒が後回しになって化学の講師を取られない)。同数なら生徒の順。
    const countCandidates = (lesson: PlannedLesson) => teachers.filter((teacher) => (
      workdaysByTeacher.get(teacher.id)?.has(dayOfWeek) && !usedTeacherIds.has(teacher.id) && canTeacherHandleStudentSubject(teacher, lesson.subject, lesson.grade)
    )).length
    let deskIndex = 0
    while (remaining.length > 0) {
      remaining.sort((left, right) => countCandidates(left) - countCandidates(right) || left.order - right.order)
      const first = remaining.shift()!
      let partnerIndex = -1
      let teacher: TeacherRow | null = null
      for (let index = 0; index < remaining.length; index += 1) {
        const candidate = pickTeacher([first, remaining[index]])
        if (candidate) {
          partnerIndex = index
          teacher = candidate
          break
        }
      }
      const deskLessons = [first]
      if (partnerIndex >= 0) deskLessons.push(...remaining.splice(partnerIndex, 1))
      else teacher = pickTeacher([first])
      if (!teacher) throw new Error(`曜日 ${dayOfWeek}・${slotNumber} 限に生徒 ${first.studentId}(${first.subject})を教えられる講師がいません。`)
      deskIndex += 1
      if (deskIndex > deskCount) throw new Error(`曜日 ${dayOfWeek}・${slotNumber} 限の机が教室の机の数(${deskCount})を超えます。`)
      usedTeacherIds.add(teacher.id)
      deskCountByTeacher.set(teacher.id, (deskCountByTeacher.get(teacher.id) ?? 0) + 1)
      daysByTeacher.set(teacher.id, new Set([...(daysByTeacher.get(teacher.id) ?? []), dayOfWeek]))
      plan.push({ dayOfWeek, slotNumber, deskIndex, teacherId: teacher.id, students: deskLessons.map((lesson) => ({ studentId: lesson.studentId, subject: lesson.subject })) })
    }
  }
  return plan
}

/**
 * 割り振りからテンプレを作る。テンプレ作成の画面の机(buildTemplateBoardCells の形)に置いてから、画面の保存と同じ convertTemplateCellsToTemplate で
 * テンプレにする(画面が保存する形そのもの)。savedAt は now(convertTemplateCellsToTemplate は実行時の時計を入れるので上書きする)。
 */
export function buildDemoRegularLessonTemplate(params: {
  plan: DemoTemplateDeskPlan[]
  teachers: TeacherRow[]
  students: StudentRow[]
  deskCount: number
  effectiveStartDate: string
  savedAt: string
}): RegularLessonTemplate {
  const draft = createRegularLessonTemplate(params.deskCount, params.effectiveStartDate)
  for (const desk of params.plan) {
    const cell = draft.cells.find((entry) => entry.dayOfWeek === desk.dayOfWeek && entry.slotNumber === desk.slotNumber)
    const target = cell?.desks[desk.deskIndex - 1]
    if (!cell || !target) throw new Error(`テンプレに曜日 ${desk.dayOfWeek}・${desk.slotNumber} 限・机 ${desk.deskIndex} がありません。`)
    target.teacherId = desk.teacherId
    target.students = [
      desk.students[0] ? { studentId: desk.students[0].studentId, subject: desk.students[0].subject, note: '' } : null,
      desk.students[1] ? { studentId: desk.students[1].studentId, subject: desk.students[1].subject, note: '' } : null,
    ]
  }
  const editorCells = buildTemplateBoardCells({ template: normalizeRegularLessonTemplate(draft, params.deskCount), teachers: params.teachers, students: params.students, deskCount: params.deskCount })
  const template = convertTemplateCellsToTemplate({ cells: editorCells, teachers: params.teachers, students: params.students, effectiveStartDate: params.effectiveStartDate, deskCount: params.deskCount })
  return { ...template, savedAt: params.savedAt }
}

/** 既存の教室データから引き継ぐ教室の設定(机の数・休校曜日・休日・日程表の見出し・配布トークン・初期設定の日時)。テンプレの項目は引き継がない。 */
function buildBaseClassroomSettings(base: ClassroomSettings | null | undefined, nowIso: string): ClassroomSettings {
  const initial = createInitialClassroomSettings()
  return {
    ...initial,
    closedWeekdays: Array.isArray(base?.closedWeekdays) ? [...base.closedWeekdays] : initial.closedWeekdays,
    holidayDates: Array.isArray(base?.holidayDates) ? [...base.holidayDates] : initial.holidayDates,
    forceOpenDates: Array.isArray(base?.forceOpenDates) ? [...base.forceOpenDates] : initial.forceOpenDates,
    deskCount: typeof base?.deskCount === 'number' && base.deskCount > 0 ? base.deskCount : initial.deskCount,
    scheduleNotes: { ...(base?.scheduleNotes ?? {}) },
    ...(base?.scheduleHeader ? { scheduleHeader: { ...base.scheduleHeader } } : {}),
    boardShareToken: base?.boardShareToken ?? '',
    // 初期設定は済ませた扱いにする(空のままだと室長が開いたとき初期設定の画面へ飛ぶ・App.tsx の自動で開く処理)。
    initialSetupCompletedAt: base?.initialSetupCompletedAt || nowIso,
  }
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export type DemoClassroomSummary = {
  studentCount: number
  teacherCount: number
  /** テンプレの中身のある机の数(= 通常授業の行の数)。 */
  templateDeskCount: number
  /** テンプレの生徒の授業の数(週あたり)。 */
  templateStudentLessonCount: number
  effectiveStartDate: string
  /** 盤面に置かれた生徒の授業の数(保存した週ぶん)。 */
  boardStudentLessonCount: number
}

/** 教室データの要約(道具のログと、保存後の読み戻しの検査に使う)。名前は入れない。 */
export function summarizeDemoClassroomPayload(payload: AppSnapshotPayload): DemoClassroomSummary {
  const template = payload.classroomSettings?.regularLessonTemplate ?? null
  const desks = (template?.cells ?? []).flatMap((cell) => cell.desks)
  return {
    studentCount: (payload.students ?? []).length,
    teacherCount: (payload.teachers ?? []).length,
    templateDeskCount: desks.filter((desk) => desk.teacherId || desk.students.some((student) => student?.studentId)).length,
    templateStudentLessonCount: desks.reduce((sum, desk) => sum + desk.students.filter((student) => student?.studentId).length, 0),
    effectiveStartDate: template?.effectiveStartDate ?? '',
    boardStudentLessonCount: (payload.boardState?.weeks ?? []).flat().reduce((sum, cell) => sum + cell.desks.reduce((deskSum, desk) => deskSum + (desk.lesson?.studentSlots ?? []).filter(Boolean).length, 0), 0),
  }
}

/**
 * デモ用の教室データ一式。basePayload(今の教室データ・無ければ空の教室データ)からは教室の設定と室長だけを引き継ぎ、名簿・テンプレ・盤面・講習・
 * 自動割振ルールは作り直す(上書き)。
 */
export function buildDemoClassroomPayload(params: {
  now: Date
  classroomId: string
  workspaceKey: string
  basePayload?: AppSnapshotPayload | null
}): { payload: AppSnapshotPayload; summary: DemoClassroomSummary } {
  const { now, classroomId, workspaceKey } = params
  const todayKey = resolveJstDateKey(now)
  if (localDateKey(new Date()) !== todayKey) {
    throw new Error(`実行環境の日付(${localDateKey(new Date())})が JST の日付(${todayKey})と違います。盤面の関数は実行環境の時計を読むので、TZ=Asia/Tokyo で実行してください。`)
  }
  const nowIso = now.toISOString()
  const effectiveStartDate = resolveJstWeekStartDateKey(now)
  const empty = buildEmptyClassroomPayload()
  const base = params.basePayload ?? empty

  // 盤面の判定(第 2 版の差分反映)。全教室で ON(featureRollout templateDiffApply)。OFF の教室は旧方式の保存になるので、この関数では作らない。
  const flagEnabled = isFeatureEnabledForClassroom('templateDiffApply', { id: classroomId }, workspaceKey)
  if (!resolveTemplateDiffApplyActive({ flagEnabled, pendingDesks: {} })) {
    throw new Error('この教室はテンプレ保存の第 2 版(templateDiffApply)が OFF です。デモデータは第 2 版の保存の形で作るため中止しました。')
  }

  // 1. 基本データ(名簿)。入塾日 = 反映日(今週の月曜)。
  const teachers = buildDemoTeachers({ entryDate: effectiveStartDate })
  const students = buildDemoStudents({ entryDate: effectiveStartDate, referenceDate: todayKey })

  // 2. 初期設定の完了と同じく、名簿と(まだ空の)通常授業で盤面を作る。
  const classroomSettings = buildBaseClassroomSettings(base.classroomSettings, nowIso)
  const regularLessonsBefore: AppSnapshotPayload['regularLessons'] = []
  const initial = createInitialBoardSnapshot({ classroomSettings, teachers, students, regularLessons: regularLessonsBefore, initialBoardState: null, applyTemplateOriginRules: true })

  // 3. テンプレ作成の画面で置いて保存(handleSaveRegularLessonTemplateByDiff → buildTemplateDiffSavePlan と同じ関数・同じ順)。
  const plan = planDemoTemplateDesks({ students, teachers, referenceDate: todayKey, deskCount: classroomSettings.deskCount })
  const template = buildDemoRegularLessonTemplate({ plan, teachers, students, deskCount: classroomSettings.deskCount, effectiveStartDate, savedAt: nowIso })
  const normalizedTemplateRegularLessons = buildRegularLessonsFromTemplate({ template, teachers, students })
  const prevHistory = classroomSettings.regularLessonTemplateHistory ?? []
  const nextHistory = [...prevHistory.filter((entry) => entry.effectiveStartDate < template.effectiveStartDate), template].slice(-REGULAR_LESSON_TEMPLATE_HISTORY_LIMIT)
  const preTemplateRegularLessons = prevHistory.length === 0 ? (classroomSettings.preTemplateRegularLessons ?? regularLessonsBefore) : classroomSettings.preTemplateRegularLessons
  const nextClassroomSettings: ClassroomSettings = {
    ...classroomSettings,
    regularLessonTemplate: template,
    regularLessonTemplateHistory: nextHistory,
    preTemplateRegularLessons,
    templateFreezeBeforeDate: template.effectiveStartDate,
  }
  const diff = computeTemplateDiffApplyForBoard({
    weeks: initial.weeks,
    classroomSettings: nextClassroomSettings,
    scheduleCountAdjustments: initial.scheduleCountAdjustments,
    teachers,
    students,
    regularLessons: normalizedTemplateRegularLessons,
    effectiveStartDate: template.effectiveStartDate,
    suppressedRegularLessonOccurrences: initial.suppressedRegularLessonOccurrences,
    templatePendingDesks: initial.templatePendingDesks ?? {},
    createdAt: nowIso,
    // 第 2 版は絞り込みを使わない(computeTemplateDiffApplyForBoard の中で null にする)ので、保存前のテンプレが無いこの教室では渡さない。
    slotFilter: null,
    manualMakeupAdjustments: initial.manualMakeupAdjustments,
    suppressedMakeupOrigins: initial.suppressedMakeupOrigins,
    previousRegularLessons: regularLessonsBefore,
    previousRegularLessonTemplateHistory: classroomSettings.regularLessonTemplateHistory,
    previousPreTemplateRegularLessons: classroomSettings.preTemplateRegularLessons,
  })
  // 新しい教室では差分反映の後処理が 0 件のはず(写していない処理を黙って飛ばさない)。
  const leftovers = [
    ['addedSuppressedRegularLessonOccurrences', diff.addedSuppressedRegularLessonOccurrences.length],
    ['removedSuppressedRegularLessonOccurrences', diff.removedSuppressedRegularLessonOccurrences.length],
    ['wholeDayTransferCountAdjustments', diff.wholeDayTransferCountAdjustments.length],
    ['manualMakeupOriginRemovals', diff.manualMakeupOriginRemovals.length],
    ['manualMakeupOriginAdditions', diff.manualMakeupOriginAdditions.length],
    ['nextPendingDesks', Object.keys(diff.nextPendingDesks ?? {}).length],
  ].filter(([, count]) => Number(count) > 0)
  if (leftovers.length > 0) {
    throw new Error(`テンプレ保存の後処理が空ではありません(${leftovers.map(([name, count]) => `${name}=${count}`).join(', ')})。新しい教室の形ではないので中止しました。`)
  }

  const boardState: PersistedBoardState = {
    weeks: cloneWeeksForPublish(applyClassroomAvailability(diff.nextWeeks, nextClassroomSettings)),
    weekIndex: initial.weekIndex,
    selectedCellId: initial.selectedCellId,
    selectedDeskIndex: initial.selectedDeskIndex,
    suppressedRegularLessonOccurrences: [...initial.suppressedRegularLessonOccurrences],
    scheduleCountAdjustments: deepClone(initial.scheduleCountAdjustments),
    manualMakeupAdjustments: deepClone(initial.manualMakeupAdjustments),
    suppressedMakeupOrigins: deepClone(initial.suppressedMakeupOrigins),
    fallbackMakeupStudents: { ...initial.fallbackMakeupStudents },
    manualLectureStockCounts: { ...initial.manualLectureStockCounts },
    manualLectureStockOrigins: deepClone(initial.manualLectureStockOrigins),
    fallbackLectureStockStudents: { ...initial.fallbackLectureStockStudents },
    groupClassEntries: cloneGroupClassEntryMap(initial.groupClassEntries),
    ...buildTemplatePendingDesksPayload(diff.nextPendingDesks),
    isLectureStockOpen: initial.isLectureStockOpen,
    isMakeupStockOpen: initial.isMakeupStockOpen,
    studentScheduleRange: initial.studentScheduleRange,
    teacherScheduleRange: initial.teacherScheduleRange,
  }

  const payload: AppSnapshotPayload = {
    screen: 'board',
    classroomSettings: nextClassroomSettings,
    managers: deepClone(base.managers ?? []),
    teachers,
    students,
    regularLessons: normalizedTemplateRegularLessons,
    groupLessons: [],
    specialSessions: empty.specialSessions,
    autoAssignRules: empty.autoAssignRules,
    pairConstraints: empty.pairConstraints,
    boardState,
  }
  return { payload, summary: summarizeDemoClassroomPayload(payload) }
}
