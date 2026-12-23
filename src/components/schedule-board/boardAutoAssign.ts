// コマ表の自動割振・警告・講習の登録の計算。候補の点数と制約の判定・警告の判定(shouldWarn… / resolve…Warnings)・
// 講師の自動割当(applyTeacherAutoAssignRequest / reconcileSubmittedTeacherPlacements)・登録解除のときの盤面からの取り外し・
// 日程表からの一過性の依頼の消し込み(consume…)・1 日のコマ数の上限の決め方を置く。
// boardFoundation.ts・boardManagedWeek.ts・boardMoveAbsence.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import { getStudentDisplayName, getTeacherDisplayName, resolveTeacherRosterStatus, type GradeCeiling, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import type { AutoAssignRuleKey, AutoAssignRuleRow, AutoAssignTarget } from '../auto-assign-rules/autoAssignRuleModel'
import { isHiddenAutoAssignRule } from '../auto-assign-rules/autoAssignRuleModel'
import { isRegularLessonParticipantActiveOnDate, type RegularLessonRow } from '../basic-data/regularLessonModel'
import type { SpecialSessionRow } from '../special-data/specialSessionModel'
import { resolveEffectiveUnavailableSlots, resolveLectureSubjectDuration } from '../special-data/specialSessionModel'
import { buildLectureStockKey, parseLectureStockKey, type LectureStockPendingItem } from './lectureStock'
import type { MakeupStockEntry } from './makeupStock'
import { getWeekStart, shiftDate } from './mockData'
import type { DeskCell, GradeLabel, LessonType, SlotCell, StudentEntry, SubjectLabel } from './types'
import { hasRealDeskTeacher } from '../../utils/deskTeacherLabel'
import { hasDeskTeacherRest, isTeacherRestedInCell } from './teacherRest'
import { collectTemplatePendingDeskIdsInCell, type TemplatePendingDeskMap, collectTemplatePendingLowerTeacherNames } from './templatePendingDesks'
import type { ClassroomSettings, StudentScheduleRequest, TeacherAutoAssignItem, TeacherAutoAssignRequest } from '../../App'
import type { ManualLectureStockOrigin } from '../../types/appState'
import { isNoCompanionActive } from './noCompanion'
import {
  type LectureStockCountMap,
  parseDateKey,
  cloneWeeks,
  cloneManualLectureStockOrigins,
  appendManualLectureStockOrigin,
  removeStudentFromDeskLesson,
  setDeskStudentStatus,
  appendLectureStockCount,
  buildStudentWarningLocationKey,
  parseOriginSlotNumber,
  resolveStockComparableStudentKey,
  hasRecordedStatusSlots,
  isDeletedTeacherTombstone,
} from './boardFoundation'
import { createBoardWeek } from './boardManagedWeek'
import { repackTeacherOnlyDesks } from './boardMoveAbsence'

export type AutoAssignScorePart = {
  label: string
  value: number
  detail: string
  applicable?: boolean
  satisfied?: boolean
}

export type MakeupAutoAssignPendingItem = {
  subject: SubjectLabel
  makeupSourceDate?: string
  makeupSourceLabel?: string
  makeupSourceReasonLabel?: string
}

// 講習・振替の自動割振候補は matchedItem の型だけが異なる。規則評価の共有(下記
// findBestAutoAssignCandidate)で同一構造を扱うため、共通のジェネリックを正本にする。
export type AutoAssignCandidate<TItem> = {
  weekIndex: number
  cell: SlotCell
  deskIndex: number
  studentIndex: number
  desk: DeskCell
  teacher: TeacherRow
  matchedItem: TItem
  scoreVector: number[]
  scoreParts: AutoAssignScorePart[]
}

export type LectureAutoAssignCandidate = AutoAssignCandidate<LectureStockPendingItem>
export type MakeupAutoAssignCandidate = AutoAssignCandidate<MakeupAutoAssignPendingItem>

export type AutoAssignCandidateSearchResult<TItem> = {
  bestCandidate: AutoAssignCandidate<TItem> | null
  topCandidates: AutoAssignCandidate<TItem>[]
  evaluatedCandidateCount: number
}

export type LectureAutoAssignCandidateSearchResult = AutoAssignCandidateSearchResult<LectureStockPendingItem>

// 振替ストック(科目別 raw)を「振るい順(古い origin から・balance 個)」で自動割振の pending items に展開する。
// 各 item は固定の振替元(makeupSourceDate/Label/ReasonLabel)を持ち、配置で1つ消費するたびに次の origin を使う。
// 回帰防止: balance を超えて生成しない(= 盤面再計算ベースの残数を超えて置かない保証)。
export function buildMakeupAutoAssignPendingItems(
  rawEntries: Array<Pick<MakeupStockEntry,
    'subject' | 'balance' | 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'>>,
): MakeupAutoAssignPendingItem[] {
  const items: MakeupAutoAssignPendingItem[] = []
  for (const raw of rawEntries) {
    const count = Math.max(0, raw.balance)
    for (let index = 0; index < count; index += 1) {
      items.push({
        subject: raw.subject as SubjectLabel,
        makeupSourceDate: raw.remainingOriginDates[index] ?? raw.nextOriginDate ?? undefined,
        makeupSourceLabel: raw.remainingOriginLabels[index] ?? raw.nextOriginLabel ?? undefined,
        makeupSourceReasonLabel: raw.remainingOriginReasonLabels[index] ?? raw.nextOriginReasonLabel ?? undefined,
      })
    }
  }
  return items
}

export type LectureConstraintGroupKey = 'two-students' | 'lesson-limit' | 'lesson-pattern' | 'day-spacing' | 'time-preference' | 'subject-diversity'
export const forcedAutoAssignRuleKeys = new Set<AutoAssignRuleKey>(['forbidFirstPeriod', 'regularTeachersOnly', 'subjectCapableTeachersOnly'])
const lectureConstraintGroupDefinitions: Array<{ key: LectureConstraintGroupKey; orderKey: AutoAssignRuleKey; ruleKeys: AutoAssignRuleKey[] }> = [
  { key: 'two-students', orderKey: 'preferTwoStudentsPerTeacher', ruleKeys: ['preferTwoStudentsPerTeacher'] },
  { key: 'lesson-limit', orderKey: 'maxOneLesson', ruleKeys: ['maxOneLesson', 'maxTwoLessons', 'maxThreeLessons'] },
  { key: 'lesson-pattern', orderKey: 'allowTwoConsecutiveLessons', ruleKeys: ['allowTwoConsecutiveLessons', 'requireBreakBetweenLessons', 'connectRegularLessons'] },
  { key: 'day-spacing', orderKey: 'preferDateConcentration', ruleKeys: ['preferDateConcentration', 'preferNextDayOrLater'] },
  { key: 'time-preference', orderKey: 'preferLateAfternoon', ruleKeys: ['preferLateAfternoon'] },
  { key: 'subject-diversity', orderKey: 'diversifySubjects', ruleKeys: ['diversifySubjects'] },
]
const gradeCeilingOrder: Record<GradeCeiling, number> = { 小: 1, 中: 2, 高1: 3, 高2: 4, 高3: 5 }

function resolveGradeCeiling(grade: GradeLabel): GradeCeiling {
  if (grade.startsWith('小')) return '小'
  if (grade.startsWith('中')) return '中'
  return grade as GradeCeiling
}

export function canTeacherHandleStudentSubject(teacher: TeacherRow, subject: SubjectLabel, grade: GradeLabel) {
  const studentGradeCeiling = resolveGradeCeiling(grade)
  return teacher.subjectCapabilities.some((capability) => (
    (
      capability.subject === subject
      || ((capability.subject === '数' || capability.subject === '算') && (subject === '数' || subject === '算'))
      || (subject === '算国' && (capability.subject === '国' || capability.subject === '数' || capability.subject === '算'))
      || (subject === '理社' && (capability.subject === '理' || capability.subject === '社'))
      || ((subject === '生' || subject === '物' || subject === '化') && capability.subject === '理')
    )
    && gradeCeilingOrder[capability.maxGrade] >= gradeCeilingOrder[studentGradeCeiling]
  ))
}

function matchesAutoAssignTarget(target: AutoAssignTarget, studentId: string, studentGrade: GradeLabel) {
  if (target.type === 'all') return true
  if (target.type === 'grade') return target.grade === studentGrade
  return target.studentIds.includes(studentId)
}

// 非表示ルール（登校日集約/分散）は対象設定が残っていても適用しない（画面から外せないため）。
export function isAutoAssignRuleApplicable(rule: AutoAssignRuleRow | undefined, studentId: string, studentGrade: GradeLabel) {
  if (!rule || isHiddenAutoAssignRule(rule.key) || rule.targets.length === 0) return false
  if (rule.excludeTargets.some((target) => matchesAutoAssignTarget(target, studentId, studentGrade))) return false
  return rule.targets.some((target) => matchesAutoAssignTarget(target, studentId, studentGrade))
}

// 性能最適化(挙動不変): isApplicable は isAutoAssignRuleApplicable と同値のメモ化版を注入するための引数。
// 既定値は従来の直接呼び出しで、判定結果は注入有無で変わらない。
export function isSubjectCapabilityConstraintApplicable(autoAssignRuleByKey: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  return isApplicable(autoAssignRuleByKey.get('subjectCapableTeachersOnly'), studentId, studentGrade)
}

// 講習(special)が講習期間外のコマに置かれているか(絶対制約「講習期間内割振」の違反判定)。
export function isLectureOutsideSessionPeriod(dateKey: string, session: { startDate: string; endDate: string } | null | undefined): boolean {
  if (!session) return false
  return dateKey < session.startDate || dateKey > session.endDate
}

// 生徒の出席不可コマに授業が置かれているか(絶対制約「出席可能コマのみ」の違反判定)。slotKey = `${dateKey}_${slotNumber}`。
export function isStudentUnavailableAtSlot(unavailableSlots: Set<string> | null | undefined, slotKey: string): boolean {
  return Boolean(unavailableSlots?.has(slotKey))
}

// 講習コマの講師選択セレクターに付ける出席可否記号(オーナー要望 2026-07-09・全教室)。
// そのコマの日が講習期間内(いずれかの specialSession の [startDate,endDate] に含まれる)で、
// かつその講師が出席不可コマを提出済み(countSubmitted=true)のときのみ記号を返す:
//   - 出席可能(その slot が unavailableSlots に無い) → '○'
//   - 出席不可(その slot が unavailableSlots に有る) → '×'
// 未提出(teacherInputs 無し / countSubmitted=false)や講習期間外は '' (記号なし)。
// 講習期間は重複不可(spec A3)なので該当セッションは高々1つ。slotKey = `${dateKey}_${slotNumber}`。
export function resolveTeacherLectureSlotMark(params: {
  specialSessions: SpecialSessionRow[]
  teacherId: string
  dateKey: string
  slotNumber: number
}): '○' | '×' | '' {
  const { specialSessions, teacherId, dateKey, slotNumber } = params
  const session = specialSessions.find((entry) => !isLectureOutsideSessionPeriod(dateKey, entry))
  if (!session) return ''
  const input = session.teacherInputs[teacherId]
  if (!input || !input.countSubmitted) return ''
  const slotKey = `${dateKey}_${slotNumber}`
  // 実効不可で判定する: 「出席可能に変更」(reopenedSlots・黄色)済みのコマは ○(可能)扱い(2026-07-18)。
  return resolveEffectiveUnavailableSlots(input).includes(slotKey) ? '×' : '○'
}

export type LessonPatternRuleKey = 'allowTwoConsecutiveLessons' | 'requireBreakBetweenLessons' | 'connectRegularLessons'
export type LessonPatternOccurrence = { occurrenceKey: string; slotNumber: number; lessonType: LessonType }

// 授業パターン系ルール(2コマ連続 / 一コマ空け / 通常連結)の違反占有コマを算出する純粋関数。
// executeMoveStudent 同様、巨大な警告 useMemo のインライン判定を挙動不変で切り出してテスト可能にする。
// 戻り値 = 警告対象 occurrenceKey の配列(空=違反なし)。同日2コマ未満は常に空(回帰: 一コマだけなら一コマ空け違反を出さない)。
export function resolveLessonPatternWarnings(sameDayOccurrences: LessonPatternOccurrence[], ruleKey: LessonPatternRuleKey): string[] {
  if (sameDayOccurrences.length < 2) return []

  const occurrencesWithAdjacentLesson = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && Math.abs(entry.slotNumber - other.slotNumber) === 1))
  const occurrencesWithOneSlotBreak = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && Math.abs(entry.slotNumber - other.slotNumber) === 2))
  const occurrencesAdjacentToRegularLesson = sameDayOccurrences.filter((entry) => sameDayOccurrences.some((other) => entry.occurrenceKey !== other.occurrenceKey && other.lessonType === 'regular' && Math.abs(entry.slotNumber - other.slotNumber) === 1))

  if (ruleKey === 'allowTwoConsecutiveLessons' && occurrencesWithAdjacentLesson.length === 0) {
    return sameDayOccurrences.map((entry) => entry.occurrenceKey)
  }
  if (ruleKey === 'requireBreakBetweenLessons') {
    if (occurrencesWithAdjacentLesson.length > 0) {
      return occurrencesWithAdjacentLesson.map((entry) => entry.occurrenceKey)
    }
    if (occurrencesWithOneSlotBreak.length === 0) {
      return sameDayOccurrences.map((entry) => entry.occurrenceKey)
    }
  }
  if (ruleKey === 'connectRegularLessons' && occurrencesAdjacentToRegularLesson.length === 0) {
    return sameDayOccurrences.map((entry) => entry.occurrenceKey)
  }
  return []
}

// 科目分散ルール(diversifySubjects): 同日の隣接コマ(±1時限)に同じ科目の授業(通常・講習・振替を問わず)があるか。
// 自動割振スコアで「隣接同一科目」の候補を不利にするための純粋判定。
export function hasAdjacentSameSubjectLesson(
  existingLessons: Array<{ slotNumber: number; subject: SubjectLabel }>,
  slotNumber: number,
  subject: SubjectLabel,
): boolean {
  return existingLessons.some((lesson) => Math.abs(lesson.slotNumber - slotNumber) === 1 && lesson.subject === subject)
}

export type SubjectDiversityOccurrence = { occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }

// 科目分散ルールの違反占有コマを算出する純粋関数(盤面警告用)。
// 隣接(±1時限)に同一科目の授業(通常含む)があるコマのうち、割振り対象(通常授業以外)だけを警告する。
// 通常授業はコマ表テンプレ由来の固定配置のため違反扱いしない(指定時限禁止・通常講師のみと同じ扱い)。
export function resolveSubjectDiversityWarnings(sameDayOccurrences: SubjectDiversityOccurrence[]): string[] {
  if (sameDayOccurrences.length < 2) return []
  return sameDayOccurrences
    .filter((entry) => entry.lessonType !== 'regular')
    .filter((entry) => sameDayOccurrences.some((other) => (
      other.occurrenceKey !== entry.occurrenceKey
      && other.subject === entry.subject
      && Math.abs(other.slotNumber - entry.slotNumber) === 1
    )))
    .map((entry) => entry.occurrenceKey)
}

function compareScoreVectors(left: number[], right: number[]) {
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

export function buildForcedConstraintScoreParts(params: {
  firstPeriodRuleApplied: boolean
  firstPeriodPreferred: boolean
  subjectCapableRuleApplied: boolean
  subjectCapablePreferred: boolean
  regularTeacherRuleApplied: boolean
  regularTeacherPreferred: boolean
}) {
  const forcedScores = [
    params.firstPeriodPreferred ? 1 : 0,
    params.subjectCapablePreferred ? 1 : 0,
    params.regularTeacherPreferred ? 1 : 0,
  ]
  return [
    {
      label: '絶対事項合計',
      value: forcedScores.reduce((total, score) => total + score, 0),
      detail: '指定時限回避・科目対応・通常担当講師の合計',
    },
    {
      // ⑧: デバッグレポート集計ラベル(autoAssignDebugLabelOrder)と一致させる（旧「1限回避」）。
      label: '指定時限回避',
      value: forcedScores[0] ?? 0,
      detail: !params.firstPeriodRuleApplied ? '対象ルールなし' : params.firstPeriodPreferred ? '満たす' : '指定時限のため優先度低め',
      applicable: params.firstPeriodRuleApplied,
      satisfied: params.firstPeriodRuleApplied ? params.firstPeriodPreferred : false,
    },
    {
      label: '科目対応講師',
      value: forcedScores[1] ?? 0,
      detail: !params.subjectCapableRuleApplied ? '対象ルールなし' : params.subjectCapablePreferred ? '満たす' : '科目対応外のため優先度低め',
      applicable: params.subjectCapableRuleApplied,
      satisfied: params.subjectCapableRuleApplied ? params.subjectCapablePreferred : false,
    },
    {
      label: '通常担当講師',
      value: forcedScores[2] ?? 0,
      detail: !params.regularTeacherRuleApplied ? '対象ルールなし' : params.regularTeacherPreferred ? '満たす' : '通常担当外',
      applicable: params.regularTeacherRuleApplied,
      satisfied: params.regularTeacherRuleApplied ? params.regularTeacherPreferred : false,
    },
  ]
}

export function compareAutoAssignCandidateOrder<T extends { scoreVector: number[]; cell: SlotCell; deskIndex: number; studentIndex: number }>(left: T, right: T) {
  const scoreCompare = compareScoreVectors(left.scoreVector, right.scoreVector)
  if (scoreCompare !== 0) return scoreCompare

  const dateCompare = left.cell.dateKey.localeCompare(right.cell.dateKey)
  if (dateCompare !== 0) return dateCompare
  if (left.cell.slotNumber !== right.cell.slotNumber) return left.cell.slotNumber - right.cell.slotNumber
  if (left.deskIndex !== right.deskIndex) return left.deskIndex - right.deskIndex
  return left.studentIndex - right.studentIndex
}

export function resolveLectureConstraintGroupOrder(rules: AutoAssignRuleRow[]) {
  return lectureConstraintGroupDefinitions
    .map((group) => {
      const orderIndex = rules.findIndex((rule) => rule.key === group.orderKey)
      // 新ルール追加(例: 科目分散)より前に保存された rules 配列にキーが無い場合は最下位に置く(-1 だと最上位に化けるため)。
      return { ...group, orderIndex: orderIndex < 0 ? Number.MAX_SAFE_INTEGER : orderIndex }
    })
    .sort((left, right) => left.orderIndex - right.orderIndex)
}

// 「通常講師のみ」ルール用: 与えた通常授業(年度で絞り込み済を想定)から、その生徒の担当講師IDを曜日問わず集める。
// spec-auto-assign-rules ⑧「通常講師のみ＝その生徒の通常授業担当講師だけに制限」。曜日で絞らないため、
// 講習が通常授業と別曜日でも その生徒の通常授業担当講師なら対象になる(旧:曜日限定で別曜日だと空集合→無効化していた回帰の修正)。
export function collectStudentRegularTeacherIds(lessons: RegularLessonRow[], studentId: string, dateKey: string): Set<string> {
  const teacherIds = new Set<string>()
  for (const lesson of lessons) {
    if (lesson.student1Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
    if (lesson.student2Id === studentId && isRegularLessonParticipantActiveOnDate(lesson, dateKey)) teacherIds.add(lesson.teacherId)
  }
  return teacherIds
}

// 「通常講師のみ」ルール用(回帰修正 2026-06-22): その生徒の通常授業担当講師を「実際の盤面」から特定する。
// 自動割振が探索する盤面(persisted/テンプレ反映済)は、基本データの通常授業を編集した後でも盤面に保持された
// 構成＝ユーザーが見ている『テンプレでの組み合わせ』を反映する。ライブ regularLessons 配列だけで判定すると
// 盤面と食い違い、別曜日の講習がその生徒の通常講師に割り振られない(スコア加点されない)不具合があった。
// 盤面の通常授業スロット(lessonType==='regular')でその生徒が座っているデスクの担当講師IDを集める。
// 生徒の同定・講師IDの解決は呼び出し側の関数を注入し、自動割振の他処理と同一の判定にする。
export function collectStudentRegularTeacherIdsFromWeeks(
  weeks: SlotCell[][],
  studentKey: string,
  resolveStudentKey: (student: StudentEntry) => string,
  resolveDeskTeacherId: (desk: DeskCell, dateKey: string) => string | null,
): Set<string> {
  const teacherIds = new Set<string>()
  for (const week of weeks) {
    for (const cell of week) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        const studentSlots = desk.lesson?.studentSlots ?? []
        let matched = false
        for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
          const student = studentSlots[studentIndex]
          if (!student || student.lessonType !== 'regular') continue
          if (resolveStudentKey(student) !== studentKey) continue
          matched = true
          break
        }
        if (!matched) continue
        const teacherId = resolveDeskTeacherId(desk, cell.dateKey)
        if (teacherId) teacherIds.add(teacherId)
      }
    }
  }
  return teacherIds
}

// spec-lecture-stock §6 / spec-schedule-pdf §D: ストック由来(session)講習の配置時、提出された授業時間を
// 盤面コマの noteSuffix('60'/'45'/'') として持たせ、日程表にも反映できるようにする。未設定=90='' 。
export function resolveSessionLectureNoteSuffix(specialSessions: SpecialSessionRow[], sessionId: string | undefined, studentId: string | undefined, subject: string): string {
  if (!sessionId || !studentId) return ''
  const session = specialSessions.find((entry) => entry.id === sessionId)
  const minutes = resolveLectureSubjectDuration(session?.studentInputs[studentId], subject)
  return minutes === 60 ? '60' : minutes === 45 ? '45' : ''
}

export function buildDatePriorityScore(dateKey: string) {
  return 99999999 - Number(dateKey.replace(/-/g, ''))
}

export function buildDateSpacingRegularityScore(dateKeys: string[]) {
  const uniqueDateKeys = Array.from(new Set(dateKeys)).sort()
  if (uniqueDateKeys.length <= 1) return 1
  if (uniqueDateKeys.length === 2) return 2

  const gaps = uniqueDateKeys.slice(1).map((dateKey, index) => {
    const current = parseDateKey(dateKey)
    const previous = parseDateKey(uniqueDateKeys[index] ?? dateKey)
    return Math.round((current.getTime() - previous.getTime()) / 86400000)
  })
  const averageGap = gaps.reduce((total, gap) => total + gap, 0) / gaps.length
  const deviation = gaps.reduce((total, gap) => total + Math.abs(gap - averageGap), 0) / gaps.length

  if (deviation <= 0.5) return 3
  if (deviation <= 1.5) return 2
  if (deviation <= 3) return 1
  return 0
}

function toDateDayNumber(dateKey: string) {
  return Math.floor(parseDateKey(dateKey).getTime() / 86400000)
}

export function buildDateCoverageScore(dateKeys: string[]) {
  const uniqueDateKeys = Array.from(new Set(dateKeys)).sort()
  if (uniqueDateKeys.length <= 1) return 0
  return Math.max(0, toDateDayNumber(uniqueDateKeys[uniqueDateKeys.length - 1]!) - toDateDayNumber(uniqueDateKeys[0]!))
}

export function buildMinimumGapScore(dateKey: string, existingDateKeys: string[]) {
  if (existingDateKeys.length === 0) return 0
  const candidateDayNumber = toDateDayNumber(dateKey)
  return existingDateKeys.reduce((currentMin, currentDateKey) => (
    Math.min(currentMin, Math.abs(candidateDayNumber - toDateDayNumber(currentDateKey)))
  ), Number.MAX_SAFE_INTEGER)
}

export function isDateWithinRange(dateKey: string, startDate?: string, endDate?: string) {
  if (startDate && dateKey < startDate) return false
  if (endDate && dateKey > endDate) return false
  return true
}

export function computeSpecialSessionDateDistance(session: SpecialSessionRow, dateKey: string) {
  if (dateKey >= session.startDate && dateKey <= session.endDate) return 0

  const targetTime = parseDateKey(dateKey).getTime()
  const startTime = parseDateKey(session.startDate).getTime()
  const endTime = parseDateKey(session.endDate).getTime()
  return Math.min(Math.abs(targetTime - startTime), Math.abs(targetTime - endTime))
}

function clearLectureStockAdjustmentsForStudentSession(params: {
  countMap: LectureStockCountMap
  originMap: Record<string, ManualLectureStockOrigin[]>
  fallbackStudents: Record<string, { displayName: string; subject?: string }>
  studentKey: string
  sessionId: string
}) {
  const nextCountMap = Object.fromEntries(Object.entries(params.countMap).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  const nextOriginMap = Object.fromEntries(Object.entries(params.originMap).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  const nextFallbackStudents = Object.fromEntries(Object.entries(params.fallbackStudents).filter(([key]) => {
    const parsed = parseLectureStockKey(key)
    return !(parsed.studentKey === params.studentKey && parsed.sessionId === params.sessionId)
  }))

  return {
    nextCountMap,
    nextOriginMap,
    nextFallbackStudents,
  }
}

// 性能最適化(挙動不変): 盤面警告の「同日コマ」収集を生徒スロット毎の全盤面走査から、
// 全盤面1パスで構築する (生徒キー→日付→出現一覧) インデックス参照へ置き換えるためのビルダー。
// 走査順(週→セル→デスク→スロット)を従来の collectStudentOccurrencesOnDate と同一に保つため、
// 各 (生徒キー, 日付) の配列内容・並び順は従来の都度走査の結果と完全一致する。
export function buildStudentOccurrencesByDateIndex(
  sourceWeeks: SlotCell[][],
  managedStudentByAnyName: Map<string, StudentRow>,
  resolveBoardStudentDisplayName: (name: string) => string,
) {
  const index = new Map<string, Map<string, Array<{ occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>>>()
  for (const week of sourceWeeks) {
    for (const cell of week) {
      for (let deskIndex = 0; deskIndex < cell.desks.length; deskIndex += 1) {
        const desk = cell.desks[deskIndex]
        for (let studentIndex = 0; studentIndex < (desk.lesson?.studentSlots.length ?? 0); studentIndex += 1) {
          const student = desk.lesson?.studentSlots[studentIndex]
          if (!student) continue
          const studentKey = resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
          const byDate = index.get(studentKey) ?? new Map<string, Array<{ occurrenceKey: string; slotNumber: number; lessonType: LessonType; subject: SubjectLabel }>>()
          const occurrences = byDate.get(cell.dateKey) ?? []
          occurrences.push({
            occurrenceKey: buildStudentWarningLocationKey(cell.id, deskIndex, studentIndex),
            slotNumber: cell.slotNumber,
            lessonType: student.lessonType,
            subject: student.subject,
          })
          byDate.set(cell.dateKey, occurrences)
          index.set(studentKey, byDate)
        }
      }
    }
  }
  return index
}

// spec-auto-assign-rules ⑧/「通常講師のみ」: このルールは在庫(振替・講習)の“割振り”を通常講師に限定するもので、
// 通常授業スロット(lessonType==='regular')そのものには適用しない。
// 通常授業は定義上その生徒の通常講師であり、基本データ側の通常授業を編集(講師変更/コマ・曜日変更/分割・統合/削除)した後、
// 盤面に“孤立保持”された旧通常授業スロット(旧講師名のまま; merge 保持パス L2361-2422 参照)が、
// ライブ regularLessons から都度算出する regularTeacherIds と食い違い、通常授業通りなのに違反になる回帰があった(2026-06-15 修正)。
// 巻き戻し禁止: regular スロットを除外しても在庫配置(makeup/lecture/special)の本来の警告は失われない。
export function shouldWarnRegularTeachersOnly(params: {
  ruleApplicable: boolean
  lessonType: LessonType
  teacherId: string | null
  regularTeacherIds: Set<string>
}): boolean {
  if (!params.ruleApplicable) return false
  if (params.lessonType === 'regular') return false
  if (!params.teacherId) return true
  return !params.regularTeacherIds.has(params.teacherId)
}

// 「講師1人に生徒2人配置」(preferTwoStudentsPerTeacher)の警告: 隣が空いている生徒に出す。
// 同席不可(spec-template-conflict-v2 §11・D9)の印が効いている生徒には出さない(隣は閉じた席で、自動割当も候補にしない＝INV-09)。
// 「この日だけ同席可」にした生徒は隣が開いているので今までどおり出す。
export function shouldWarnTwoStudentsPerTeacher(params: {
  ruleApplied: boolean
  student: Pick<StudentEntry, 'noCompanion' | 'noCompanionReleased'>
  pairedStudent: StudentEntry | null
}): boolean {
  if (!params.ruleApplied || params.pairedStudent) return false
  return !isNoCompanionActive(params.student)
}

// spec-auto-assign-rules ⑧/「指定時限禁止」: このルールは在庫(振替・講習)の“割振り”を指定時限から外すためのもので、
// 固定の通常授業スロット(lessonType==='regular')そのものには適用しない(=赤文字にしない)。
// 「通常講師のみ」(shouldWarnRegularTeachersOnly)が通常授業を除外するのと同じ扱い。通常授業はコマ表テンプレで
// 既に時限が確定しており、禁止時限と重なっても割振り対象ではないため違反扱いしない(2026-06-28 修正)。
export function shouldWarnForbiddenPeriod(params: {
  ruleApplicable: boolean
  lessonType: LessonType
  slotNumber: number
  forbiddenPeriods: number[]
}): boolean {
  if (!params.ruleApplicable) return false
  if (params.lessonType === 'regular') return false
  return params.forbiddenPeriods.includes(params.slotNumber)
}

// spec-auto-assign-rules §E「ペア制約」: 警告(制約=赤「組み合わせ不可」/優先=「組み合わせ回避」)も、
// 指定時限禁止・通常講師のみ・科目分散と同じ原則で、固定の通常授業スロット(lessonType==='regular')は対象外。
// 通常授業はテンプレ由来の固定配置で割振り対象ではないため違反扱いしない(2026-07-04 監査領域8 A3 オーナー確定)。
// 自動割振スコア側(isPairConstraintBlocked)は割振り対象(振替・講習)の候補評価にのみ使われるため影響しない。
export function resolvePairConstraintWarningSeverity(params: {
  severity: 'none' | 'priority' | 'constraint'
  lessonType: LessonType
}): 'none' | 'priority' | 'constraint' {
  if (params.lessonType === 'regular') return 'none'
  return params.severity
}

// spec-auto-assign-rules §B/§C/§H/TODO6「制約事項ハードフィルタ」(2026-07-04 B案・オーナー確定):
// 区分=制約に設定されたルールに違反する候補を、findBestAutoAssignCandidate のスコア計算前に完全除外する。
// 除外は「そのルールが対象該当(applied) かつ 区分=制約(category) かつ 違反(preferred でない)」のときのみ。
// 複数制約は AND(どれか1つでも該当・制約・違反なら除外)。制約対象が1件も無ければ true を返さず割振結果は不変(ゴールデン)。
//
// ⚠️ 回帰注意(消してはならない前提):
//  - スコア次元・走査順は変えない。呼び出し側で「これが true なら continue」するだけの純粋関数。
//  - preferred 変数は呼び出し側の既存ソフト判定(firstPeriodPreferred/subjectCapablePreferred/regularTeacherPreferred/
//    lessonLimitSatisfied)をそのまま渡す。通常講師のみの判定元は配列+盤面の和集合(v1.5.317・regular-teachers-only-board-source)。
//  - 『絶対事項合計』ソフト次元(buildForcedConstraintScoreParts)は廃止せず残す(優先時のソフト挙動維持・§H)。
//  - コマ数上限は maxOne→maxTwo→maxThree の解決順で最初の1ルールだけ採用(resolveApplicableLessonLimitRule)。
//    そのルールの区分が制約かどうかで判定する(applied=上限が適用され、その適用ルールが制約区分のとき)。
export function shouldExcludeAutoAssignCandidateByConstraint(params: {
  forbidFirstPeriodApplied: boolean
  forbidFirstPeriodConstraint: boolean
  firstPeriodPreferred: boolean
  subjectCapableApplied: boolean
  subjectCapableConstraint: boolean
  subjectCapablePreferred: boolean
  regularTeacherApplied: boolean
  regularTeacherConstraint: boolean
  regularTeacherPreferred: boolean
  lessonLimitApplied: boolean
  lessonLimitConstraint: boolean
  lessonLimitSatisfied: boolean
}): boolean {
  if (params.forbidFirstPeriodApplied && params.forbidFirstPeriodConstraint && !params.firstPeriodPreferred) return true
  if (params.subjectCapableApplied && params.subjectCapableConstraint && !params.subjectCapablePreferred) return true
  if (params.regularTeacherApplied && params.regularTeacherConstraint && !params.regularTeacherPreferred) return true
  if (params.lessonLimitApplied && params.lessonLimitConstraint && !params.lessonLimitSatisfied) return true
  return false
}

export function clearTeacherAssignment(desk: DeskCell) {
  desk.teacher = ''
  desk.manualTeacher = false
  desk.teacherAssignmentSource = undefined
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = undefined
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

// setManualTeacherAssignment（講師を手で置く書き込み）は deskTeacherAssignment.ts へ切り出した（確認リストの「準備する」と共有・中身は同じ）。

export function setScheduleRegistrationTeacherAssignment(desk: DeskCell, teacherName: string, sessionId: string, teacherId: string) {
  desk.teacher = teacherName
  desk.manualTeacher = true
  desk.teacherAssignmentSource = 'schedule-registration'
  desk.teacherAssignmentSessionId = sessionId
  desk.teacherAssignmentTeacherId = teacherId
  // 準備で置いた講師の印（§E-2-4-2）は落とす: 講師を書き換えた机は後片づけの対象から外す（別の講師を後片づけが消さない・INV-02）。
  delete desk.checklistPrepTeacher
}

function removeAutoAssignedTeacherFromSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  teacher: TeacherRow
  /** Q31: 保留（2 行）の机は詰め直しで動かさない。フラグ OFF は null。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  let clearedCellCount = 0
  let hasChanges = false

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey < params.session.startDate || cell.dateKey > params.session.endDate) continue

      let cellChanged = false
      for (const desk of cell.desks) {
        if (desk.teacherAssignmentSource !== 'schedule-registration') continue
        if (desk.teacherAssignmentSessionId !== params.session.id) continue
        if (desk.teacherAssignmentTeacherId !== params.teacher.id) continue
        clearTeacherAssignment(desk)
        clearedCellCount += 1
        cellChanged = true
      }

      if (cellChanged) {
        cell.desks = repackTeacherOnlyDesks(cell.desks, collectTemplatePendingDeskIdsInCell(params.templatePendingDesks, cell.id))
        hasChanges = true
      }
    }
  }

  return {
    nextWeeks,
    teacherName: getTeacherDisplayName(params.teacher),
    clearedCellCount,
    hasChanges,
  }
}

// --- 登録解除リクエスト(一過性 unassign コマンド)の消費判定 ---------------------------
// Issue #46 回帰防止: 「登録解除」は App 側の永続 state `studentScheduleRequest` に載る一過性
// コマンド。盤面は key={boardMountKey} で教室ロード/画面遷移のたびに再マウントされ、その際
// 重複ガード(processedStudentScheduleRequestIdRef)が null にリセットされる。App state を
// null 化しないと、古い unassign リクエストが再マウント後に「新規」として再処理され、
// 再登録・再割振で組み直した講習コマが黙って消える。
// 対策: (1) 処理可能なリクエストだけ 1 回処理する判定を純関数化し、
//       (2) 処理したら App 側の state を必ず消費済み(null)にする。
// この 2 つが揃って初めて「再マウントで再発火しない」が成立する。純関数化してユニットで固定。
export function shouldProcessStudentScheduleRequest(
  request: StudentScheduleRequest | null | undefined,
  processedRequestId: number | null,
): boolean {
  if (!request) return false
  return processedRequestId !== request.requestId
}

// --- 講師の自動配置/解除リクエスト(一過性コマンド)の消費判定 ------------------------------
// Issue #46 と同型(2026-07-09 修正)。teacherAutoAssignRequest(mode: assign/unassign)も App 側の
// 永続 state に載る一過性コマンドで、盤面は key={boardMountKey} で教室ロード/画面遷移のたびに再マウント
// され、重複ガード(processedTeacherAutoAssignRequestIdRef)が null にリセットされる。App state を
// null 化しないと、古い unassign(講師の登録解除)が再マウント後に「新規」として再処理され、盤面から
// 講師が削除操作なしに勝手に消える(緑が丘 8/4 講習で講師A/講師Bが消える報告)。studentScheduleRequest と
// 同じ2点で守る:(1)未処理の1件だけ処理する判定を純関数化、(2)処理したら App 側 state を消費(null)。
export function shouldProcessTeacherAutoAssignRequest(
  request: TeacherAutoAssignRequest | null | undefined,
  processedRequestId: number | null,
): boolean {
  if (!request) return false
  return processedRequestId !== request.requestId
}

// App 側の teacherAutoAssignRequest を「消費済み」にする。処理した requestId と現在の state の
// requestId が一致するときだけ null 化する(処理〜クリアの間に来たより新しいリクエストは消さない)。
export function consumeTeacherAutoAssignRequest(
  current: TeacherAutoAssignRequest | null,
  processedRequestId: number,
): TeacherAutoAssignRequest | null {
  if (current && current.requestId === processedRequestId) return null
  return current
}

// App 側の studentScheduleRequest を「消費済み」にする。処理した requestId と現在の state の
// requestId が一致するときだけ null 化する(処理〜クリアの間に新しいリクエストが来ていたら
// それは消さない = より新しい一過性コマンドを取りこぼさない)。
export function consumeStudentScheduleRequest(
  current: StudentScheduleRequest | null,
  processedRequestId: number,
): StudentScheduleRequest | null {
  if (current && current.requestId === processedRequestId) return null
  return current
}

// 日程表(別タブ)からの一過性リクエストは App 側で**順番待ちの列**に積む(確認リスト qs-2・2026-11-03)。
// 〜v1.5.679 は 1 枠の state で、盤面が開いていない間(特別講習データ画面など)に「登録解除」(unassign)を押したあと
// 日程表でコマを動かす(move)と、後の move が unassign を上書きして消し、講習コマが盤面に残ったままになった
// (開発用教室で実測: 10/23 の講習が登録解除後も残り、その後の移動だけが処理された)。
// 盤面は列の先頭だけを見て、処理したら requestId 一致の 1 件だけを列から外す(Issue #46 の消費規律はそのまま)。
/**
 * 登録解除(unassign)の講習・生徒が見つからないときの扱い(regression-reviewer 指摘 2026-11-03)。
 * 両方あれば 'process'。教室のデータを読み終える前は 'wait'(到着前の取りこぼし防止・従来どおり)。
 * 読み終えても見つからなければ 'discard'(列の先頭に残り続けて後ろの依頼を止めない)。
 */
export function resolveUnassignRequestMissingAction(input: { hasSession: boolean; hasStudent: boolean; isDataLoaded: boolean }): 'process' | 'wait' | 'discard' {
  if (input.hasSession && input.hasStudent) return 'process'
  return input.isDataLoaded ? 'discard' : 'wait'
}

// 講師の自動配置/解除(teacherAutoAssignRequest)も同じ列で持つ(兄弟監査 2026-11-03: 盤面が開いていない間に講師の登録解除 → 別の講師の登録が
// 届くと、1 枠では後の assign が unassign を上書きし、解除した講師が盤面に残る同じ形だった)。
export function enqueueStudentScheduleRequest<T extends { requestId: number }>(queue: readonly T[], request: T): T[] {
  return [...queue, request]
}

export function consumeStudentScheduleRequestQueue<T extends { requestId: number }>(queue: T[], processedRequestId: number): T[] {
  if (!queue.some((request) => request.requestId === processedRequestId)) return queue
  return queue.filter((request) => request.requestId !== processedRequestId)
}

// テスト用に export(挙動変更なし・オーナー確定 2026-07-06 の現状仕様固定のため)。
// この関数の挙動は「登録解除で special の配置だけ外し、makeup は残す」等の確定仕様。
// ScheduleBoardScreen.test.ts の回帰テストが本体ロジックを固定している。export を外さない。
export function removeStudentAssignmentsFromSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  student: StudentRow
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  restoreSessionStock?: boolean
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  const clearedSessionAdjustments = clearLectureStockAdjustmentsForStudentSession({
    countMap: params.manualLectureStockCounts,
    originMap: params.manualLectureStockOrigins,
    fallbackStudents: params.fallbackLectureStockStudents,
    studentKey: params.student.id,
    sessionId: params.session.id,
  })
  let nextManualLectureStockCounts = { ...clearedSessionAdjustments.nextCountMap }
  let nextManualLectureStockOrigins = cloneManualLectureStockOrigins(clearedSessionAdjustments.nextOriginMap)
  let nextFallbackLectureStockStudents = { ...clearedSessionAdjustments.nextFallbackStudents }
  const normalizeStudentNameKey = (value: string) => value.replace(/\s+/g, '')
  const registeredStudentName = params.student.name
  const displayStudentName = getStudentDisplayName(params.student)
  const registeredStudentNameKey = normalizeStudentNameKey(registeredStudentName)
  const displayStudentNameKey = normalizeStudentNameKey(displayStudentName)
  let clearedCellCount = 0
  let hasChanges = false

  for (const week of nextWeeks) {
    for (const cell of week) {
      for (const desk of cell.desks) {
        const lesson = desk.lesson
        if (lesson) {
          lesson.studentSlots.forEach((studentEntry, studentIndex) => {
          if (!studentEntry) return
          if (studentEntry.lessonType !== 'special') return
          const entryStudentNameKey = normalizeStudentNameKey(studentEntry.name)
          const matchesStudent = studentEntry.managedStudentId === params.student.id
            || entryStudentNameKey === registeredStudentNameKey
            || entryStudentNameKey === displayStudentNameKey
          if (!matchesStudent) return
          if (studentEntry.specialSessionId) {
            if (studentEntry.specialSessionId !== params.session.id) return
          } else if (
            studentEntry.specialStockSource !== 'session'
            || cell.dateKey < params.session.startDate
            || cell.dateKey > params.session.endDate
          ) {
            return
          }

          if (params.restoreSessionStock && studentEntry.specialStockSource === 'session') {
            const lectureStockKey = buildLectureStockKey(params.student.id, studentEntry.subject, params.session.id)
            nextManualLectureStockCounts = appendLectureStockCount(nextManualLectureStockCounts, lectureStockKey, 1)
            nextManualLectureStockOrigins = appendManualLectureStockOrigin(nextManualLectureStockOrigins, lectureStockKey, {
              displayName: getStudentDisplayName(params.student),
              sessionId: params.session.id,
              originDateKey: studentEntry.makeupSourceDate ?? cell.dateKey,
              originSlotNumber: parseOriginSlotNumber(studentEntry.makeupSourceLabel) ?? cell.slotNumber,
            })
            nextFallbackLectureStockStudents = {
              ...nextFallbackLectureStockStudents,
              [lectureStockKey]: {
                displayName: getStudentDisplayName(params.student),
                subject: studentEntry.subject,
              },
            }
          }

          removeStudentFromDeskLesson(desk, studentIndex)
          clearedCellCount += 1
          hasChanges = true
        })
        }

        if (desk.statusSlots) {
          desk.statusSlots.forEach((statusEntry, statusIndex) => {
            if (!statusEntry) return
            if (statusEntry.lessonType !== 'special') return
            const statusNameKey = normalizeStudentNameKey(statusEntry.name)
            const matchesStudent = statusEntry.managedStudentId === params.student.id
              || statusNameKey === registeredStudentNameKey
              || statusNameKey === displayStudentNameKey
            if (!matchesStudent) return
            if (statusEntry.specialSessionId) {
              if (statusEntry.specialSessionId !== params.session.id) return
            } else if (
              statusEntry.specialStockSource !== 'session'
              || cell.dateKey < params.session.startDate
              || cell.dateKey > params.session.endDate
            ) {
              return
            }
            setDeskStudentStatus(desk, statusIndex, null)
            clearedCellCount += 1
            hasChanges = true
          })
        }
      }
    }
  }

  return {
    nextWeeks,
    nextManualLectureStockCounts,
    nextManualLectureStockOrigins,
    nextFallbackLectureStockStudents,
    studentName: getStudentDisplayName(params.student),
    clearedCellCount,
    hasChanges,
  }
}

// 「未提出(countSubmitted=false)になった生徒の講習配置を盤面から自動除去する」effect の判定を純関数化。
// ★消してはならないガード(回帰防止 2026-07-06・講習自動割振の巻き戻し不具合):
//   - 除去対象は「前回は提出済み(基準集合=previousSubmittedKeys に居た)が、今回未提出になった
//     ＝登録解除された生徒」だけにする。提出→未提出の実遷移のみを外す(spec の本来の意図)。
//   - previousSubmittedKeys === null は「初回評価/再マウント直後で基準未取り込み」を意味し、
//     このときは除去を一切行わず、現在の提出済み集合を基準として返すだけにする。
//   なぜ「提出済み集合」を基準にするか(2026-07-06 厳密化):
//     旧実装は「前回の未提出集合に居なかった生徒」を除去対象にしていたため、トークン自動発行
//     (ensureSubmissionTokens は未提出エントリ countSubmitted:false をセッション途中に新規追加する)で
//     『初めから未提出』の生徒が現れると『新たに未提出』と誤判定し、removeStudentAssignmentsFromSpecialSession
//     が(氏名一致など経由で)配置を巻き戻す危険があった。基準を提出済み集合に切り替えると、一度も
//     提出済みでなかった生徒は決して除去対象にならず、誤除去を原理的に排除できる。
//   なぜ空 Set 初期化ではなく null 番兵か: 生徒は未提出でも fallback/manual ストックから講習を
//     自動割振できる。教室ロード直後の初回評価で既存配置を消さないよう、基準取り込み前(null)は除去しない。
export function resolveNewlyUnsubmittedSessionStudents(params: {
  specialSessions: SpecialSessionRow[]
  students: StudentRow[]
  previousSubmittedKeys: Set<string> | null
}): {
  newlyUnsubmitted: Array<{ session: SpecialSessionRow; student: StudentRow }>
  // 呼び出し側の ref に格納する次回基準(=今回の提出済み集合)。null のまま返すこともある(＝基準をまだ進めない)。
  nextBasisKeys: Set<string> | null
} {
  const { specialSessions, students, previousSubmittedKeys } = params

  // specialSessions 未ロード(空)の間は基準を進めない(除去もしない)。教室ロードは非同期で、盤面マウント
  // 直後に空→充填と遷移しうる。ここで空を基準に取り込むと、次に充填された時点で誤判定しうる。
  // 基準(previousSubmittedKeys)は据え置きで返す(null は null のまま=まだ未取り込み)。
  if (specialSessions.length === 0) {
    return { newlyUnsubmitted: [], nextBasisKeys: previousSubmittedKeys }
  }

  const currentSubmittedKeys = new Set<string>()
  const pendingUnsubmittedSessionStudents: Array<{ session: SpecialSessionRow; student: StudentRow }> = []
  for (const session of specialSessions) {
    for (const [studentId, input] of Object.entries(session.studentInputs)) {
      if (input.countSubmitted) {
        currentSubmittedKeys.add(`${session.id}__${studentId}`)
        continue
      }
      const student = students.find((entry) => entry.id === studentId) ?? null
      if (student) pendingUnsubmittedSessionStudents.push({ session, student })
    }
  }

  // 基準未取り込み(初回/再マウント)は除去しない。除去対象は「前回は提出済みだった生徒だけ」。
  const newlyUnsubmitted = previousSubmittedKeys === null
    ? []
    : pendingUnsubmittedSessionStudents.filter(
        ({ session, student }) => previousSubmittedKeys.has(`${session.id}__${student.id}`),
      )

  return { newlyUnsubmitted, nextBasisKeys: currentSubmittedKeys }
}

// 日程表コマ組み(別タブD&D)が一度の移動で自動拡張してよい週数の上限。
// 上限を設けない場合、盤面 weeks が際限なく肥大化し、後続の全操作が重くなる
// (2026-07-09 メモリ肥大化の根本原因・オーナー確定で導入)。操作の計算と「元に戻す」の履歴は 2026-12-23 から触る週だけの複製に
// なったが、名簿・テンプレの再反映は全週を作り直し、保存と署名の量も週数に比例するので、上限は残す。
// 盤面自体の通常の週送り(switchWeek/jumpToWeekByDate)には適用しない(スコープ限定)。
export const SCHEDULE_VIEW_MOVE_MAX_EXTENSION_WEEKS = 8

// weeks(現在ロード済みの週)から見て、startDate〜endDate が片側どれだけはみ出すかを日数で判定し、
// 上限(週数×7日)を超えていれば不成立の理由を返す。weeks が空(未ロード)なら制限しない(既存動作維持)。
export function checkScheduleViewMoveRangeWithinCap(
  weeks: SlotCell[][],
  startDate: string,
  endDate: string,
  maxExtensionWeeks: number = SCHEDULE_VIEW_MOVE_MAX_EXTENSION_WEEKS,
): { ok: true } | { ok: false; reason: string } {
  const firstLoadedDate = weeks[0]?.[0]?.dateKey
  const lastLoadedDate = weeks[weeks.length - 1]?.[6]?.dateKey
  if (!firstLoadedDate || !lastLoadedDate) return { ok: true }

  const maxDays = maxExtensionWeeks * 7
  const daysBefore = startDate < firstLoadedDate
    ? Math.round((parseDateKey(firstLoadedDate).getTime() - parseDateKey(startDate).getTime()) / 86400000)
    : 0
  const daysAfter = endDate > lastLoadedDate
    ? Math.round((parseDateKey(endDate).getTime() - parseDateKey(lastLoadedDate).getTime()) / 86400000)
    : 0

  if (daysBefore > maxDays || daysAfter > maxDays) {
    return {
      ok: false,
      reason: `表示中の週から離れすぎているため移動できません（約${maxExtensionWeeks}週間まで）。表示週を近づけてからお試しください。`,
    }
  }
  return { ok: true }
}

export function ensureWeeksCoverDateRange(params: {
  weeks: SlotCell[][]
  startDate: string
  endDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
}) {
  const nextWeeks = cloneWeeks(params.weeks)
  let weekIndexOffset = 0

  // 前方(過去方向)への拡張分を一時配列に貯め、最後に一度だけ結合する(毎回配列全体をコピーするO(n^2)を回避)。
  const prependedWeeks: SlotCell[][] = []
  let firstDateKey = nextWeeks[0]?.[0]?.dateKey ?? params.startDate
  while (firstDateKey > params.startDate) {
    const firstWeekStart = getWeekStart(parseDateKey(firstDateKey))
    const previousWeekStart = shiftDate(firstWeekStart, -7)
    const newWeek = createBoardWeek(previousWeekStart, {
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
    })
    prependedWeeks.unshift(newWeek)
    firstDateKey = newWeek[0]?.dateKey ?? firstDateKey
    weekIndexOffset += 1
  }

  // 後方(未来方向)への拡張分も同様に一時配列へ貯める。
  const appendedWeeks: SlotCell[][] = []
  let lastDateKey = nextWeeks[nextWeeks.length - 1]?.[6]?.dateKey ?? params.endDate
  while (lastDateKey < params.endDate) {
    const baseLastWeek = appendedWeeks.length > 0 ? appendedWeeks[appendedWeeks.length - 1] : nextWeeks[nextWeeks.length - 1]
    const lastWeekStart = getWeekStart(parseDateKey(baseLastWeek?.[0]?.dateKey ?? params.endDate))
    const nextWeekStart = shiftDate(lastWeekStart, 7)
    const newWeek = createBoardWeek(nextWeekStart, {
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
    })
    appendedWeeks.push(newWeek)
    lastDateKey = newWeek[6]?.dateKey ?? lastDateKey
  }

  const finalWeeks = [...prependedWeeks, ...nextWeeks, ...appendedWeeks]

  return {
    weeks: finalWeeks,
    weekIndexOffset,
  }
}

function autoAssignTeacherToSpecialSession(params: {
  weeks: SlotCell[][]
  session: SpecialSessionRow
  teacher: TeacherRow
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  /**
   * spec-template-behavior Q31（Issue #72・第 1 段 (C)）: 保留（2 行）の机は「埋まっている」とみなし、空き机に数えない・
   * 講師を置かない・詰め直しで動かさない。フラグ templateDiffApply が OFF の教室は null（＝従来どおり）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
}) {
  const teacherName = getTeacherDisplayName(params.teacher)
  // 実効不可(unavailableSlots − reopenedSlots)。「出席可能に変更」済みコマは自動配置の対象に含める(2026-07-18)。
  const unavailableSlots = new Set(resolveEffectiveUnavailableSlots(params.session.teacherInputs[params.teacher.id]))
  const coveredWeeks = ensureWeeksCoverDateRange({
    weeks: params.weeks,
    startDate: params.session.startDate,
    endDate: params.session.endDate,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
  const nextWeeks = coveredWeeks.weeks
  let assignedCellCount = 0
  let skippedFullCellCount = 0
  let hasChanges = coveredWeeks.weekIndexOffset > 0 || coveredWeeks.weeks.length !== params.weeks.length

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey < params.session.startDate || cell.dateKey > params.session.endDate) continue
      if (!cell.isOpenDay) continue
      if (resolveTeacherRosterStatus(params.teacher, cell.dateKey) !== '在籍') continue

      const slotKey = `${cell.dateKey}_${cell.slotNumber}`
      if (unavailableSlots.has(slotKey)) continue

      const lockedDeskIds = collectTemplatePendingDeskIdsInCell(params.templatePendingDesks, cell.id)
      const isLockedDesk = (desk: DeskCell) => Boolean(lockedDeskIds?.has(desk.id))
      // Q41-5: 保留の下段に居る手置き講師も「そのコマに居る」と数える（数えないと保留中に別の机へ置き直し、解決後に同じ講師が 2 机になる）。
      const alreadyAssigned = cell.desks.some((desk) => desk.teacher === teacherName) || collectTemplatePendingLowerTeacherNames(params.templatePendingDesks, cell.id).includes(teacherName)
      // 講師の休み（spec-template-conflict-v2 §2-4・フラグ ON の教室だけ記録がある）: 室長がこのコマでこの講師を休みにしたなら置かない。
      if (!alreadyAssigned && isTeacherRestedInCell(cell, { teacher: teacherName, teacherAssignmentTeacherId: params.teacher.id })) continue
      if (alreadyAssigned) {
        const repackedDesks = repackTeacherOnlyDesks(cell.desks, lockedDeskIds)
        const repackedChanged = repackedDesks.some((desk, deskIndex) => (
          desk.teacher !== cell.desks[deskIndex]?.teacher || desk.manualTeacher !== Boolean(cell.desks[deskIndex]?.manualTeacher)
        ))
        if (repackedChanged) {
          cell.desks = repackedDesks
          hasChanges = true
        }
        continue
      }

      // 講師の居ない行の机の埋め草「講師未割当」だけの机は講師だけの机に数えない(空き机・2026-11-07・utils/deskTeacherLabel.ts)。
      // 数えると空き机のあるコマを満席と見なし、提出済みの講師が置かれなかった。
      const teacherOnlyDesks = cell.desks.filter((desk) => !desk.lesson && !isLockedDesk(desk) && hasRealDeskTeacher(desk.teacher))
      // 削除tombstone(teacher='' だが source='deleted'=室長が意図的に消した机)は「空き机」ではない。
      // 空き机としてカウント/配置先に選ぶと、講習の自動割当が tombstone を上書きして削除記録を壊し、
      // 次の再マージで削除した講師が赤く復活する(回帰防止 2026-07-10。repack だけでなくこの経路も塞ぐ)。
      // 出欠記録のある机も「空き机」ではない(講習の自動割当が講師を上書きすると実績の帰属が変わる)。
      // 保留（2 行）の机（上段が空いていても）も「空き机」ではない(Q31)。
      // 講師の休みの机（§2-4）も「空き机」ではない(休みの記録の机に別の講師を自動で置かない。手で置くのは室長)。
      const emptyDeskCount = cell.desks.filter((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk)).length
      if (teacherOnlyDesks.length >= emptyDeskCount) {
        skippedFullCellCount += 1
        continue
      }

      const nextDesks = cell.desks.map((desk) => ({ ...desk }))
      const candidateDesk = nextDesks.find((desk) => !desk.lesson && !desk.teacher.trim() && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
        // 埋め草だけの机は本物の講師だけの机より先に使う(本物の講師を上書きしない・2026-11-07)。
        ?? nextDesks.find((desk) => !desk.lesson && !hasRealDeskTeacher(desk.teacher) && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
        ?? nextDesks.find((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk))
      if (!candidateDesk) {
        skippedFullCellCount += 1
        continue
      }

      setScheduleRegistrationTeacherAssignment(candidateDesk, teacherName, params.session.id, params.teacher.id)
      cell.desks = repackTeacherOnlyDesks(nextDesks, lockedDeskIds)
      assignedCellCount += 1
      hasChanges = true
    }
  }

  return {
    nextWeeks,
    weekIndexOffset: coveredWeeks.weekIndexOffset,
    teacherName,
    assignedCellCount,
    skippedFullCellCount,
    hasChanges,
  }
}

// QR一括提出/手動登録の自動配置を、items 全件ぶん weeks に畳み込んで適用する純関数。
// ⚠️ 回帰防止(2026-06-30): 複数講師が同一バッチで届いても全員が出席可能コマへ配置されるよう、
// items を順に処理し workingWeeks を引き継ぐ(最後の1人だけにしない)。挙動・メッセージは
// 従来の単一リクエスト処理と1:1(items が1件なら従来と完全に同じ結果)。
export function applyTeacherAutoAssignRequest(params: {
  weeks: SlotCell[][]
  items: TeacherAutoAssignItem[]
  specialSessions: SpecialSessionRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  /** Q31: 保留（2 行）の机を空き机に数えない・詰め直しで動かさない。フラグ OFF は null。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): { nextWeeks: SlotCell[][]; weekIndexOffset: number; hasChanges: boolean; messages: string[] } {
  let workingWeeks = params.weeks
  let weekIndexOffset = 0
  let hasChanges = false
  const messages: string[] = []

  for (const item of params.items) {
    const session = params.specialSessions.find((entry) => entry.id === item.sessionId)
    const teacher = params.teachers.find((entry) => entry.id === item.teacherId)
    if (!session || !teacher) continue

    if (item.mode === 'unassign') {
      const result = removeAutoAssignedTeacherFromSpecialSession({ weeks: workingWeeks, session, teacher, templatePendingDesks: params.templatePendingDesks })
      if (!result.hasChanges) {
        messages.push(`${session.label} で ${result.teacherName} の日程表登録由来は見つかりませんでした。`)
        continue
      }
      workingWeeks = result.nextWeeks
      hasChanges = true
      messages.push(`${session.label} で ${result.teacherName} の日程表登録由来を ${result.clearedCellCount} コマ解除しました。`)
      continue
    }

    const result = autoAssignTeacherToSpecialSession({
      weeks: workingWeeks,
      session,
      teacher,
      classroomSettings: params.classroomSettings,
      teachers: params.teachers,
      students: params.students,
      regularLessons: params.regularLessons,
      templatePendingDesks: params.templatePendingDesks,
    })
    if (!result.hasChanges) {
      messages.push(`${session.label} で ${result.teacherName} の自動登録対象はありませんでした。`)
      continue
    }
    workingWeeks = result.nextWeeks
    weekIndexOffset += result.weekIndexOffset
    hasChanges = true
    messages.push(
      `${session.label} で ${result.teacherName} を ${result.assignedCellCount} コマ自動登録しました。`
      + (result.skippedFullCellCount > 0 ? ` ${result.skippedFullCellCount} コマは空き机がないためスキップしました。` : ''),
    )
  }

  return { nextWeeks: workingWeeks, weekIndexOffset, hasChanges, messages }
}

// 起動(マウント)時の自己修復: 「提出済み(countSubmitted=true)なのに盤面の出席可能コマに居ない講師」を
// 検出して自動配置し直す。
// ⚠️ 回帰防止(2026-06-30): countSubmitted と盤面配置は保存タイミングが非対称
// (countSubmitted=specialSessions は workspace 自動同期で永続化 / 盤面 weeks は手動保存のみ)。
// このため取り込み時に配置できても手動保存前にリロードすると配置だけ揮発し、以後は取り込みの
// countSubmitted ガード(App.tsx onSubmitted)でスキップされ二度と自動配置されず「提出したのに
// 出席可能コマに名前が出ない」状態でスタックした。countSubmitted=true は「盤面に居るべき」を意味する
// ので、未配置の講師だけを起動毎に冪等に配置し直す(リロードでも自己修復)。
// 既に一部でも schedule-registration で配置済みの講師は触らない(室長の手動調整・部分削除を尊重)。
// この講習の登録机を室長が削除した tombstone(講習ID付き)がある講師も触らない(2026-09-14)。
// 全コマから外したい場合は登録解除(countSubmitted=false)で対応する設計と整合する。
export function reconcileSubmittedTeacherPlacements(params: {
  weeks: SlotCell[][]
  specialSessions: SpecialSessionRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  /**
   * spec-template-behavior Q31（Issue #72・第 1 段 (C)）: 保留（2 行）の机。Q21-9 の例外で保留の机に残した QR 講師は
   * 机の講師（schedule-registration＋講習 ID）のままなので下の placedTeacherIds に数えられ「配置済み」になる。
   * 未配置の講師を置き直すときも保留の机は空き机に数えない。フラグ OFF は null（＝従来どおり）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): { nextWeeks: SlotCell[][]; weekIndexOffset: number; hasChanges: boolean; placedCount: number } {
  let workingWeeks = params.weeks
  let weekIndexOffset = 0
  let hasChanges = false
  let placedCount = 0

  for (const session of params.specialSessions) {
    // この講習の登録として既に schedule-registration で配置済みの講師ID(=盤面に居る講師)を集める。
    // ★盤面**全体**を見る(講習期間で絞らない・オーナー確定 2026-08-02)。
    //   「丸ごと振替」などでユーザーが講師の机を**講習期間外の日へ意図的に移した**場合、期間内だけを見ると
    //   「未配置」と誤判定して起動毎に期間内へ自動で置き直し、移動が巻き戻る(＝手動編集の巻き戻し・INV-02 違反。
    //   移動先にも残るため同じ講師が2か所に見える)。この関数が直したい不具合は「配置が揮発してどこにも居ない」
    //   ケースなので、盤面のどこかに居るなら再配置しないのが正しい(揮発ケースの復旧は従来どおり効く)。
    const placedTeacherIds = new Set<string>()
    // ★室長がこの講習の登録机を削除した tombstone を「配置済み(=室長が手動で外した)」として数える
    //   (回帰防止 2026-09-14・INV-02 / 案A)。数えないと、その講習での最後の登録机を消した講師が
    //   「提出済みなのに未配置」と誤判定され、盤面の再マウント(画面切替・リロード)毎に同コマの別の空き机へ
    //   置き直されていた(開発用教室 9/22 1・2限の講師A: 消すたびに tombstone が増え別机に再出)。
    //   判定は tombstone の講習ID一致に限定する(applyUserDeletedTeacherTombstone が登録机の削除時だけ残す)。
    //   講習IDの無い tombstone(通常授業の机の削除・丸ごと振替・旧データ)は数えない。講師名や期間だけで数えると、
    //   期間内に同講師の通常授業机を消しただけで「揮発した提出配置の自己修復」まで止まり、提出したのに出ない状態に戻る。
    const deletedTeacherKeysInSession = new Set<string>()
    // ★テンプレの同じ講師に寄せて外した QR 机の記録(scheduleRegistrationSupersededByTemplate・2026-10-15・Q21-9 例外 1 の絞り込み)も
    //   「配置済み」に数える。数えないと、その講習の QR 机が全部テンプレに寄せられた講師を「提出済みなのに未配置」と誤判定し、
    //   手で講師を替えた(manual-replaced)コマへ別の空き机で置き直す(2026-08-02 の手動編集の巻き戻しと同型・INV-02)。
    //   講師が居るコマには置かない(alreadyAssigned)ので寄せたコマ自体は二重化しないが、他のコマが対象になる。
    //   ★数えるのは**そのコマに同じ講師がまだ居る間だけ**(regression-reviewer M-2): 後でテンプレからその講師が消えると記録だけが残り、
    //   出勤予定として使う QR が戻らないまま講師がそのコマから消える。居なくなった記録は無視し、従来どおり自己修復が置き直す。
    const supersededTeacherKeysInSession = new Set<string>()
    for (const week of workingWeeks) {
      for (const cell of week) {
        for (const desk of cell.desks) {
          if (desk.teacherAssignmentSource === 'schedule-registration'
            && desk.teacherAssignmentSessionId === session.id
            && desk.teacherAssignmentTeacherId) {
            placedTeacherIds.add(desk.teacherAssignmentTeacherId)
          }
          const supersession = desk.scheduleRegistrationSupersededByTemplate
          if (supersession?.sessionId === session.id && supersession.teacherId) {
            const teacherRow = params.teachers.find((entry) => [entry.id, getTeacherDisplayName(entry), entry.name.trim()].includes(supersession.teacherId))
            const keys = new Set([supersession.teacherId, ...(teacherRow ? [teacherRow.id, getTeacherDisplayName(teacherRow), teacherRow.name.trim()] : [])])
            const stillPresent = cell.desks.some((other) => other.teacher.trim() !== '' && (keys.has(other.teacher.trim()) || (other.teacherAssignmentTeacherId ? keys.has(other.teacherAssignmentTeacherId) : false)))
            if (stillPresent) supersededTeacherKeysInSession.add(supersession.teacherId)
          }
          if (isDeletedTeacherTombstone(desk)
            && desk.teacherAssignmentSessionId === session.id
            && desk.teacherAssignmentTeacherId) {
            deletedTeacherKeysInSession.add(desk.teacherAssignmentTeacherId.trim())
          }
          // 講師の休み（spec-template-conflict-v2 §2-4）: この講習の登録机の講師を室長が休みにした記録も「配置済み(=室長が外した)」に数える
          // (削除記録と同じ理由・数えないと再マウント毎に同じ講師を別の空き机へ置き直す)。講習 ID の無い休み(通常授業の机)は数えない。
          if (desk.teacherRest?.sessionId === session.id && desk.teacherRest.teacherId) {
            deletedTeacherKeysInSession.add(desk.teacherRest.teacherId.trim())
          }
        }
      }
    }
    // 第 2 版（spec-template-conflict-v2 §9-13・§2-3）: QR の講師は手入力なので、テンプレ反映でテンプレの別の講師と重なると保留の下段の講師欄（2 行）へ移る。
    // 下段の QR 講師もこの講習の「配置済み」に数える（数えないと自己修復が同じ講師を別の空き机へ置き直し、同じ講師が 2 か所に出る＝INV-01）。
    // 保留マップは機能フラグ templateDiffApply の教室だけ渡る（OFF は従来どおり）。
    for (const pending of Object.values(params.templatePendingDesks ?? {})) {
      const lowerTeacher = pending.lower.teacher
      if (lowerTeacher?.teacherAssignmentSource === 'schedule-registration' && lowerTeacher.teacherAssignmentSessionId === session.id && lowerTeacher.teacherAssignmentTeacherId) {
        placedTeacherIds.add(lowerTeacher.teacherAssignmentTeacherId)
      }
    }

    for (const [teacherId, input] of Object.entries(session.teacherInputs)) {
      if (!input?.countSubmitted) continue
      if (placedTeacherIds.has(teacherId)) continue
      const teacher = params.teachers.find((entry) => entry.id === teacherId)
      if (!teacher) continue
      if ([teacher.id, getTeacherDisplayName(teacher), teacher.name.trim()].some((key) => key && deletedTeacherKeysInSession.has(key))) continue
      if ([teacher.id, getTeacherDisplayName(teacher), teacher.name.trim()].some((key) => key && supersededTeacherKeysInSession.has(key))) continue

      const result = autoAssignTeacherToSpecialSession({
        weeks: workingWeeks,
        session,
        teacher,
        classroomSettings: params.classroomSettings,
        teachers: params.teachers,
        students: params.students,
        regularLessons: params.regularLessons,
        templatePendingDesks: params.templatePendingDesks,
      })
      if (result.hasChanges) {
        workingWeeks = result.nextWeeks
        weekIndexOffset += result.weekIndexOffset
        hasChanges = true
      }
      if (result.assignedCellCount > 0) placedCount += 1
    }
  }

  return { nextWeeks: workingWeeks, weekIndexOffset, hasChanges, placedCount }
}

// 講習自動割振の完了後にどのストック一覧モーダルを開くかを決める。
// 割振りきれない残があってもタップ配置モードには入れない(オーナー確定 2026-07-09)。
// 戻り値はどちらのモーダルを開くかのみで、選択キー(配置モードの武装)は一切返さない設計にすること
// (呼び出し側は常に selected*StockKey をクリアする=回帰防止観点)。
export function resolvePostLectureAutoAssignView(params: {
  remainingLectureCount: number
  remainingMakeupCount: number
}): { openLectureStock: boolean; openMakeupStock: boolean } {
  if (params.remainingMakeupCount > 0 && params.remainingLectureCount === 0) {
    return { openLectureStock: false, openMakeupStock: true }
  }
  return { openLectureStock: true, openMakeupStock: false }
}

// 性能最適化(挙動不変): isApplicable は isAutoAssignRuleApplicable と同値のメモ化版を注入するための引数。
// spec-auto-assign-rules §C/§H: 同日コマ数上限は maxOne→maxTwo→maxThree の解決順で最初に対象該当した1ルールだけ採る。
export function resolveApplicableLessonLimitRule(ruleMap: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  return lectureConstraintGroupDefinitions[1].ruleKeys
    .map((ruleKey) => ruleMap.get(ruleKey))
    .find((rule) => isApplicable(rule, studentId, studentGrade)) ?? null
}

export function resolveApplicableLessonLimit(ruleMap: Map<AutoAssignRuleKey, AutoAssignRuleRow>, studentId: string, studentGrade: GradeLabel, isApplicable: typeof isAutoAssignRuleApplicable = isAutoAssignRuleApplicable) {
  const lessonLimitRule = resolveApplicableLessonLimitRule(ruleMap, studentId, studentGrade, isApplicable)

  if (lessonLimitRule?.key === 'maxOneLesson') return 1
  if (lessonLimitRule?.key === 'maxTwoLessons') return 2
  if (lessonLimitRule?.key === 'maxThreeLessons') return 3
  return null
}
