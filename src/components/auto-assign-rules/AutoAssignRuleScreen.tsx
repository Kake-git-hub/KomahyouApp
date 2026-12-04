import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { AppMenu } from '../navigation/AppMenu'
import { SearchableSelect, type SearchableSelectOption } from '../common/SearchableSelect'
import { matchesSelectSearch } from '../../utils/searchableSelect'
import { compareStudentsByCurrentGradeThenName, formatStudentSelectionLabel, getReferenceDateKey, getTeacherDisplayName, isActiveOnDate, resolveTeacherRosterStatus, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import {
  autoAssignPeriodOptions,
  autoAssignRuleDefinitions,
  createAutoAssignTargetId,
  getAllowedRuleCategories,
  isHiddenAutoAssignRule,
  listAutoAssignTargetGrades,
  resolveForbiddenPeriods,
  resolvePeriodPriorityOrder,
  resolveRuleCategory,
  resolveStudentGradeLabel,
  type AutoAssignRuleCategory,
  type AutoAssignRuleKey,
  type AutoAssignRuleRow,
  type AutoAssignTarget,
  type AutoAssignTargetGrade,
} from './autoAssignRuleModel'
import { createPairConstraintId, resolvePairConstraintCategory, type PairConstraintCategory, type PairConstraintRow } from '../../types/pairConstraint'

type AutoAssignRuleScreenProps = {
  rules: AutoAssignRuleRow[]
  teachers: TeacherRow[]
  students: StudentRow[]
  pairConstraints: PairConstraintRow[]
  onUpdateRules: Dispatch<SetStateAction<AutoAssignRuleRow[]>>
  onUpdatePairConstraints: Dispatch<SetStateAction<PairConstraintRow[]>>
  onBackToBoard: () => void
  onOpenBasicData: () => void
  onOpenSpecialData: () => void
  onOpenBackupRestore: () => void
  onLogout: () => void
}

type TargetDraftType = 'all' | 'grade' | 'students'
type SelectionModalMode = 'target' | 'exclude'
type RuleGroupKey = 'day-spacing' | 'two-students' | 'lesson-limit' | 'lesson-pattern' | 'time-preference' | 'subject-diversity' | 'subject-capable' | 'regular-teachers' | 'forbid-period'
type XlsxModule = typeof import('xlsx')

// ⑧TODO1: 区分は rule.category で解決（resolveRuleCategory）。制約事項=section/警告/Excel の区分表示に使う。
const singleTargetRuleKeys = new Set<AutoAssignRuleKey>(['maxOneLesson', 'maxTwoLessons', 'maxThreeLessons'])
const fixedAbsoluteConstraints = [
  {
    key: 'keep-existing',
    label: '既存コマは変更しない',
    description: '自動割振は既存コマに触れず、空きコマだけで行います。',
  },
  {
    key: 'attendance-only',
    label: '出席可能コマのみ',
    description: '生徒の出席可能コマだけを候補にして割り振ります。',
  },
  {
    key: 'date-priority',
    label: '期間内割振',
    description: '講習ストックはその特別講習期間内に割振ります。出席できない日だけを出した別の講習の期間は、自動割振で「ほかの講習期間にも割り振る」を入れたときだけ使います。',
  },
] as const
const ruleGroupDefinitions: Array<{
  key: RuleGroupKey
  label: string
  description: string
  orderKey: AutoAssignRuleKey
  ruleKeys: AutoAssignRuleKey[]
}> = [
  {
    key: 'day-spacing',
    label: '登校日集約/分散',
    description: '登校日集約 / 登校日分散 をひとかたまりとして優先順位を付けます。',
    orderKey: 'preferDateConcentration',
    ruleKeys: ['preferDateConcentration', 'preferNextDayOrLater'],
  },
  {
    key: 'two-students',
    label: '講師1人に生徒2人配置',
    description: '講師1人に生徒2人配置を独立した制約として優先順位付けします。',
    orderKey: 'preferTwoStudentsPerTeacher',
    ruleKeys: ['preferTwoStudentsPerTeacher'],
  },
  {
    key: 'lesson-limit',
    label: '同日コマ数制約',
    description: '1コマ上限 / 2コマ上限 / 3コマ上限をひとかたまりとして優先順位を付けます。',
    orderKey: 'maxOneLesson',
    ruleKeys: ['maxOneLesson', 'maxTwoLessons', 'maxThreeLessons'],
  },
  {
    key: 'lesson-pattern',
    label: '連続・通常連結',
    description: '2コマ連続 / 一コマ空け / 通常連結2コマをひとかたまりとして優先順位を付けます。',
    orderKey: 'allowTwoConsecutiveLessons',
    ruleKeys: ['allowTwoConsecutiveLessons', 'requireBreakBetweenLessons', 'connectRegularLessons'],
  },
  {
    key: 'time-preference',
    label: '時限優先',
    description: '優先する時限の順番を 1〜5 限で並べ替えて優先順位を付けます。',
    orderKey: 'preferLateAfternoon',
    ruleKeys: ['preferLateAfternoon'],
  },
  {
    key: 'subject-diversity',
    label: '科目分散',
    description: '通常・講習を問わず、同じ日の隣り合うコマが同じ科目にならないよう分散します。',
    orderKey: 'diversifySubjects',
    ruleKeys: ['diversifySubjects'],
  },
  // ⑧TODO1: 制約可ルールを優先事項へ切り替えたとき、優先事項セクションに表示する受け皿（既定は制約事項のため非表示）。
  {
    key: 'subject-capable',
    label: '科目対応講師のみ',
    description: '講師の科目担当に収まる生徒だけを配置候補にします。',
    orderKey: 'subjectCapableTeachersOnly',
    ruleKeys: ['subjectCapableTeachersOnly'],
  },
  {
    key: 'regular-teachers',
    label: '通常講師のみ',
    description: '自動割振りを通常授業で担当している講師だけに制限します。',
    orderKey: 'regularTeachersOnly',
    ruleKeys: ['regularTeachersOnly'],
  },
  {
    key: 'forbid-period',
    label: '指定時限禁止',
    description: '対象者を、指定した時限に配置しないよう制限します。',
    orderKey: 'forbidFirstPeriod',
    ruleKeys: ['forbidFirstPeriod'],
  },
]

function createEmptyPairConstraintDraft(): PairConstraintRow {
  return {
    id: '',
    personAType: 'teacher',
    personAId: '',
    personBType: 'student',
    personBId: '',
    type: 'incompatible',
    category: 'constraint',
  }
}

function updateTimestamp() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day} ${hours}:${minutes}`
}

function isSameTarget(left: AutoAssignTarget, right: AutoAssignTarget) {
  if (left.type !== right.type) return false
  if (left.type === 'all' && right.type === 'all') return true
  if (left.type === 'grade' && right.type === 'grade') return left.grade === right.grade
  if (left.type === 'students' && right.type === 'students') {
    return left.studentIds.length === right.studentIds.length
      && left.studentIds.every((studentId, index) => studentId === right.studentIds[index])
  }
  return false
}

function dedupeTargets(targets: AutoAssignTarget[]) {
  const uniqueTargets: AutoAssignTarget[] = []
  for (const target of targets) {
    if (uniqueTargets.some((currentTarget) => isSameTarget(currentTarget, target))) continue
    uniqueTargets.push(target)
  }
  return uniqueTargets
}

function normalizeRule(rule: AutoAssignRuleRow): AutoAssignRuleRow {
  const legacyIncludeTargets = (rule.includeStudentIds ?? []).map<AutoAssignTarget>((studentId) => ({
    id: `legacy_include_${studentId}`,
    type: 'students',
    studentIds: [studentId],
    origin: 'manual',
  }))
  const legacyExcludeTargets = (rule.excludeStudentIds ?? []).map<AutoAssignTarget>((studentId) => ({
    id: `legacy_exclude_${studentId}`,
    type: 'students',
    studentIds: [studentId],
    origin: 'manual',
  }))

  return {
    ...rule,
    targets: dedupeTargets([...(rule.targets ?? []), ...legacyIncludeTargets]).map((target) => ({ ...target, origin: target.origin ?? 'manual' })),
    excludeTargets: dedupeTargets([...(rule.excludeTargets ?? []), ...legacyExcludeTargets]).map((target) => ({ ...target, origin: target.origin ?? 'manual' })),
    priorityScore: rule.priorityScore ?? 3,
    includeStudentIds: [],
    excludeStudentIds: [],
  }
}

function buildPairConstraintSignature(row: PairConstraintRow) {
  return [`${row.personAType}:${row.personAId}`, `${row.personBType}:${row.personBId}`].sort().join('|')
}

function normalizeText(value: unknown) {
  return String(value ?? '').trim()
}

function createWorkbookSheet(xlsx: XlsxModule, rows: Record<string, unknown>[]) {
  return xlsx.utils.json_to_sheet(rows)
}

function serializeAutoAssignTargets(targets: AutoAssignTarget[], studentNameById: Record<string, string>) {
  return targets.map((target) => {
    if (target.type === 'all') return 'all'
    if (target.type === 'grade') return `grade:${target.grade}`
    return `students:${target.studentIds.map((studentId) => studentNameById[studentId] ?? studentId).join(',')}`
  }).join('|')
}

function parseAutoAssignTargets(value: unknown, studentIdByName: Map<string, string>) {
  return normalizeText(value)
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap<AutoAssignTarget>((entry) => {
      if (entry === 'all') {
        return [{ id: createAutoAssignTargetId(), type: 'all', origin: 'manual' }]
      }
      if (entry.startsWith('grade:')) {
        const grade = normalizeText(entry.slice('grade:'.length)) as ReturnType<typeof listAutoAssignTargetGrades>[number]
        if (!grade) return []
        return [{ id: createAutoAssignTargetId(), type: 'grade', grade, origin: 'manual' }]
      }
      if (!entry.startsWith('students:')) return []

      const studentIds = entry.slice('students:'.length)
        .split(',')
        .map((name) => studentIdByName.get(name.trim()) ?? '')
        .filter(Boolean)

      if (studentIds.length === 0) return []
      return [{ id: createAutoAssignTargetId(), type: 'students', studentIds: Array.from(new Set(studentIds)), origin: 'manual' }]
    })
}

export function buildAutoAssignWorkbook(
  xlsx: XlsxModule,
  rules: AutoAssignRuleRow[],
  pairConstraints: PairConstraintRow[],
  teacherNameById: Record<string, string>,
  studentNameById: Record<string, string>,
) {
  const workbook = xlsx.utils.book_new()

  // 非表示ルールは出力しない（取込時は未記載ルール=現在の設定を維持するので消えない）。
  const knownRuleKeys = new Set(autoAssignRuleDefinitions.map((definition) => definition.key).filter((key) => !isHiddenAutoAssignRule(key)))
  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, rules.filter((rule) => knownRuleKeys.has(rule.key)).map((rule, index) => ({
    並び順: index + 1,
    ルールキー: rule.key,
    ルール名: rule.label,
    分類: resolveRuleCategory(rule) === 'constraint' ? '制約事項' : '優先事項',
    禁止時限: rule.key === 'forbidFirstPeriod' ? resolveForbiddenPeriods(rule).join(',') : '',
    優先時限順: rule.key === 'preferLateAfternoon' ? resolvePeriodPriorityOrder(rule).join(',') : '',
    対象: serializeAutoAssignTargets(rule.targets, studentNameById),
    対象外: serializeAutoAssignTargets(rule.excludeTargets, studentNameById),
  }))), 'ルール')

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, pairConstraints.map((row) => ({
    人物A種別: row.personAType === 'teacher' ? '講師' : '生徒',
    人物A: row.personAType === 'teacher' ? teacherNameById[row.personAId] ?? '' : studentNameById[row.personAId] ?? '',
    人物B種別: row.personBType === 'teacher' ? '講師' : '生徒',
    人物B: row.personBType === 'teacher' ? teacherNameById[row.personBId] ?? '' : studentNameById[row.personBId] ?? '',
    種別: '組み合わせ不可',
    区分: resolvePairConstraintCategory(row) === 'priority' ? '優先事項' : '制約事項',
  }))), 'ペア制約')

  xlsx.utils.book_append_sheet(workbook, createWorkbookSheet(xlsx, [
    { 項目: '対象/対象外', 説明: 'all または grade:中1 または students:青木太郎,伊藤花 を | 区切りで並べます。' },
    { 項目: 'ルールキー', 説明: 'current 出力のキー列をそのまま使ってください。未知のキーは取り込みません。' },
    { 項目: '分類', 説明: '制約事項 / 優先事項 を入力します。コマ数上限・指定時限禁止・科目対応講師のみ・通常講師のみ だけ制約事項にできます。他は優先事項に丸めます。' },
    { 項目: '禁止時限', 説明: '指定時限禁止ルールの禁止する時限を 1〜5 のカンマ区切りで入力します（例 1,2）。' },
    { 項目: '優先時限順', 説明: '時限優先ルールの優先順を 1〜5 で並べます（例 5,4,3,2,1）。先頭ほど優先します。' },
    { 項目: 'ペア制約', 説明: '人物A/B は種別に応じて講師名または生徒名で入力します。' },
    { 項目: '固定の絶対事項', 説明: '既存コマは変更しない / 出席可能コマのみ はアプリ固定のため Excel では編集しません。' },
  ]), '説明')

  return workbook
}

export function parseAutoAssignWorkbook(
  xlsx: XlsxModule,
  workbook: import('xlsx').WorkBook,
  fallbackRules: AutoAssignRuleRow[],
  fallbackPairConstraints: PairConstraintRow[],
  teacherIdByName: Map<string, string>,
  studentIdByName: Map<string, string>,
) {
  const readRows = (sheetName: string) => {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) return null
    return xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
  }

  const timestamp = updateTimestamp()
  const ruleRows = readRows('ルール')
  const importedRules = ruleRows
    ? ruleRows
        .map((row, index) => {
          const key = normalizeText(row['ルールキー']) as AutoAssignRuleKey
          const definition = autoAssignRuleDefinitions.find((entry) => entry.key === key)
          if (!definition) return null

          const forbiddenPeriods = key === 'forbidFirstPeriod'
            ? resolveForbiddenPeriods({ forbiddenPeriods: normalizeText(row['禁止時限']).split(/[,、\s]+/).map((value) => Number(value)).filter((value) => Number.isFinite(value)) })
            : undefined
          const periodPriorityOrder = key === 'preferLateAfternoon'
            ? resolvePeriodPriorityOrder({ periodPriorityOrder: normalizeText(row['優先時限順']).split(/[,、\s＞>]+/).map((value) => Number(value)).filter((value) => Number.isFinite(value)) })
            : undefined
          const requestedCategory: AutoAssignRuleCategory = normalizeText(row['分類']) === '制約事項' ? 'constraint' : 'priority'
          const category = resolveRuleCategory({ key, category: requestedCategory })

          return {
            order: Number(row['並び順']) || index + 1,
            rule: {
              ...definition,
              targets: parseAutoAssignTargets(row['対象'], studentIdByName),
              excludeTargets: parseAutoAssignTargets(row['対象外'], studentIdByName),
              priorityScore: 3,
              category,
              ...(forbiddenPeriods ? { forbiddenPeriods } : {}),
              ...(periodPriorityOrder ? { periodPriorityOrder } : {}),
              includeStudentIds: [],
              excludeStudentIds: [],
              updatedAt: timestamp,
            },
          }
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .sort((left, right) => left.order - right.order)
        .map((entry) => entry.rule)
    : null

  const fallbackByKey = new Map(fallbackRules.map((rule) => [rule.key, rule]))
  const rules = importedRules
    ? [
        ...importedRules,
        ...autoAssignRuleDefinitions
          .filter((definition) => !importedRules.some((rule) => rule.key === definition.key))
          .map((definition) => fallbackByKey.get(definition.key) ?? {
            ...definition,
            targets: [],
            excludeTargets: [],
            priorityScore: 3,
            includeStudentIds: [],
            excludeStudentIds: [],
            updatedAt: timestamp,
          }),
      ]
    : fallbackRules

  const pairRows = readRows('ペア制約')
  const pairConstraints = pairRows
    ? pairRows
        .map((row) => {
          const personAType: PairConstraintRow['personAType'] = normalizeText(row['人物A種別']) === '講師' ? 'teacher' : 'student'
          const personBType: PairConstraintRow['personBType'] = normalizeText(row['人物B種別']) === '講師' ? 'teacher' : 'student'
          return {
            id: createPairConstraintId(),
            personAType,
            personAId: personAType === 'teacher' ? teacherIdByName.get(normalizeText(row['人物A'])) ?? '' : studentIdByName.get(normalizeText(row['人物A'])) ?? '',
            personBType,
            personBId: personBType === 'teacher' ? teacherIdByName.get(normalizeText(row['人物B'])) ?? '' : studentIdByName.get(normalizeText(row['人物B'])) ?? '',
            type: 'incompatible' as const,
            category: (normalizeText(row['区分']) === '優先事項' ? 'priority' : 'constraint') as PairConstraintCategory,
          }
        })
        .filter((row) => row.personAId && row.personBId)
    : fallbackPairConstraints

  return { rules, pairConstraints }
}

export function AutoAssignRuleScreen({
  rules,
  teachers,
  students,
  pairConstraints,
  onUpdateRules,
  onUpdatePairConstraints,
  onBackToBoard,
  onOpenBasicData,
  onOpenSpecialData,
  onOpenBackupRestore,
  onLogout,
}: AutoAssignRuleScreenProps) {
  const [statusMessage, setStatusMessage] = useState('')
  const [draftTypes, setDraftTypes] = useState<Record<string, TargetDraftType>>({})
  const [draftGrades, setDraftGrades] = useState<Record<string, AutoAssignTargetGrade[]>>({})
  const [draftStudentIds, setDraftStudentIds] = useState<Record<string, string[]>>({})
  const [openModalState, setOpenModalState] = useState<{ ruleKey: AutoAssignRuleKey; mode: SelectionModalMode } | null>(null)
  const [pairConstraintDraft, setPairConstraintDraft] = useState<PairConstraintRow>(createEmptyPairConstraintDraft())
  const referenceDate = getReferenceDateKey(new Date())

  const visibleStudents = useMemo(() => students
    .filter((student) => isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, referenceDate))
    .slice()
    .sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, referenceDate)),
  [referenceDate, students])
  const visibleTeachers = useMemo(() => teachers
    .filter((teacher) => resolveTeacherRosterStatus(teacher, referenceDate) === '在籍')
    .slice()
    .sort((left, right) => getTeacherDisplayName(left).localeCompare(getTeacherDisplayName(right), 'ja')),
  [referenceDate, teachers])

  // 「個人」の生徒一覧の虫眼鏡絞り込み(2026-10-16)。null = 検索欄を閉じている。
  const [studentPickerSearch, setStudentPickerSearch] = useState<string | null>(null)
  const studentNameById = useMemo(() => Object.fromEntries(visibleStudents.map((student) => [student.id, formatStudentSelectionLabel(student, referenceDate)])), [referenceDate, visibleStudents])
  const teacherNameById = useMemo(() => Object.fromEntries(visibleTeachers.map((teacher) => [teacher.id, getTeacherDisplayName(teacher)])), [visibleTeachers])
  // ペア制約の人物A/B(講師/生徒)の選択肢(虫眼鏡で絞り込み・2026-10-16)。
  const buildPairPersonOptions = (personType: PairConstraintRow['personAType'], placeholder: string): SearchableSelectOption[] => [
    { value: '', label: placeholder, pinned: true },
    ...(personType === 'teacher'
      ? visibleTeachers.map((teacher) => ({ value: teacher.id, label: teacherNameById[teacher.id], searchText: teacher.name }))
      : visibleStudents.map((student) => ({ value: student.id, label: studentNameById[student.id], searchText: student.name }))),
  ]
  const studentGradeById = useMemo(() => Object.fromEntries(visibleStudents.map((student) => [student.id, resolveStudentGradeLabel(student.birthDate, referenceDate)])), [referenceDate, visibleStudents])
  const gradeOptions = useMemo(() => listAutoAssignTargetGrades(visibleStudents, referenceDate), [referenceDate, visibleStudents])
  const normalizedRules = useMemo(() => rules.map(normalizeRule), [rules])
  const forcedRules = useMemo(() => normalizedRules.filter((rule) => resolveRuleCategory(rule) === 'constraint'), [normalizedRules])
  // ⑧TODO1: 優先事項グループは区分=優先のルールだけを表示し、全て制約事項へ移ったグループは隠す。
  const orderedRuleGroups = useMemo(() => ruleGroupDefinitions
    .filter((group) => !group.ruleKeys.every(isHiddenAutoAssignRule))
    .map((group) => ({
      ...group,
      rules: group.ruleKeys
        .map((ruleKey) => normalizedRules.find((rule) => rule.key === ruleKey))
        .filter((rule): rule is AutoAssignRuleRow => Boolean(rule) && resolveRuleCategory(rule) === 'priority'),
      firstIndex: normalizedRules.findIndex((rule) => rule.key === group.orderKey),
    }))
    .filter((group) => group.rules.length > 0)
    .sort((left, right) => left.firstIndex - right.firstIndex),
  [normalizedRules])

  const findRuleGroup = (ruleKey: AutoAssignRuleKey) => ruleGroupDefinitions.find((group) => group.ruleKeys.includes(ruleKey))
  const getGroupRuleKeys = (ruleKey: AutoAssignRuleKey) => findRuleGroup(ruleKey)?.ruleKeys ?? []

  const collectReservedTargets = (ruleKey: AutoAssignRuleKey) => {
    const siblingRuleKeys = getGroupRuleKeys(ruleKey).filter((currentRuleKey) => currentRuleKey !== ruleKey)
    const siblingRules = normalizedRules.filter((rule) => siblingRuleKeys.includes(rule.key))

    return {
      hasAll: siblingRules.some((rule) => rule.targets.some((target) => target.type === 'all')),
      grades: new Set(siblingRules.flatMap((rule) => rule.targets.filter((target) => target.type === 'grade').map((target) => target.grade))),
      students: new Set(siblingRules.flatMap((rule) => rule.targets.flatMap((target) => target.type === 'students' ? target.studentIds : []))),
    }
  }

  const createModalKey = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => `${ruleKey}:${mode}`
  const resolveDraftType = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode): TargetDraftType => {
    const key = createModalKey(ruleKey, mode)
    if (mode === 'exclude') return draftTypes[key] === 'all' ? 'grade' : (draftTypes[key] ?? 'grade')
    return draftTypes[key] ?? 'all'
  }
  const resolveDraftGrades = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => draftGrades[createModalKey(ruleKey, mode)] ?? []
  const resolveDraftStudentIds = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => draftStudentIds[createModalKey(ruleKey, mode)] ?? []

  const resetModalDraft = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => {
    const key = createModalKey(ruleKey, mode)
    setStudentPickerSearch(null) // モーダルを開き直したら絞り込みは閉じた状態から
    setDraftTypes((current) => ({ ...current, [key]: mode === 'exclude' ? 'grade' : 'all' }))
    setDraftGrades((current) => ({ ...current, [key]: [] }))
    setDraftStudentIds((current) => ({ ...current, [key]: [] }))
  }

  const updateRules = (updater: (current: AutoAssignRuleRow[]) => AutoAssignRuleRow[], nextMessage: string) => {
    const nextTimestamp = updateTimestamp()
    onUpdateRules((current) => updater(current.map(normalizeRule)).map((rule) => ({
      ...rule,
      includeStudentIds: [],
      excludeStudentIds: [],
      updatedAt: nextTimestamp,
    })))
    setStatusMessage(nextMessage)
  }

  const resolveTargetStudentIds = (targets: AutoAssignTarget[]) => {
    const studentIds = new Set<string>()

    for (const target of targets) {
      if (target.type === 'all') {
        for (const student of visibleStudents) studentIds.add(student.id)
        continue
      }
      if (target.type === 'grade') {
        for (const student of visibleStudents) {
          if (studentGradeById[student.id] === target.grade) studentIds.add(student.id)
        }
        continue
      }
      for (const studentId of target.studentIds) studentIds.add(studentId)
    }

    return Array.from(studentIds).sort((left, right) => {
      const leftStudent = visibleStudents.find((student) => student.id === left)
      const rightStudent = visibleStudents.find((student) => student.id === right)
      if (leftStudent && rightStudent) return compareStudentsByCurrentGradeThenName(leftStudent, rightStudent, referenceDate)
      return (studentNameById[left] ?? '').localeCompare(studentNameById[right] ?? '', 'ja')
    })
  }

  const buildDraftTargets = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => {
    const draftType = resolveDraftType(ruleKey, mode)
    const selectedGrades = resolveDraftGrades(ruleKey, mode)
    const selectedStudentIds = resolveDraftStudentIds(ruleKey, mode)
      .slice()
      .sort((left, right) => {
        const leftStudent = visibleStudents.find((student) => student.id === left)
        const rightStudent = visibleStudents.find((student) => student.id === right)
        if (leftStudent && rightStudent) return compareStudentsByCurrentGradeThenName(leftStudent, rightStudent, referenceDate)
        return (studentNameById[left] ?? '').localeCompare(studentNameById[right] ?? '', 'ja')
      })

    if (draftType === 'all') {
      return [{ id: createAutoAssignTargetId(), type: 'all' as const }]
    }
    if (draftType === 'grade') {
      if (selectedGrades.length === 0) {
        setStatusMessage('学年別を選ぶ場合は対象学年を 1 つ以上選択してください。')
        return null
      }
      return selectedGrades.map((grade) => ({ id: createAutoAssignTargetId(), type: 'grade' as const, grade }))
    }
    if (selectedStudentIds.length === 0) {
      setStatusMessage(mode === 'target' ? '個人指定を選ぶ場合は生徒を 1 人以上選択してください。' : '対象外にする個人を 1 人以上選択してください。')
      return null
    }
    return [{ id: createAutoAssignTargetId(), type: 'students' as const, studentIds: selectedStudentIds }]
  }

  const collectOverlapNames = (rule: AutoAssignRuleRow, nextTargets: AutoAssignTarget[], mode: SelectionModalMode) => {
    const targetIds = resolveTargetStudentIds(mode === 'target' ? nextTargets : rule.targets)
    const excludeIds = resolveTargetStudentIds(mode === 'exclude' ? nextTargets : rule.excludeTargets)
    return targetIds.filter((studentId) => excludeIds.includes(studentId)).map((studentId) => studentNameById[studentId] ?? studentId)
  }

  const reconcileGroupTargets = (current: AutoAssignRuleRow[], changedRuleKey: AutoAssignRuleKey) => {
    const groupRuleKeys = getGroupRuleKeys(changedRuleKey)
    if (groupRuleKeys.length === 0) return current

    const changedRule = current.find((rule) => rule.key === changedRuleKey)
    if (!changedRule) return current

    const changedTargetIds = new Set(resolveTargetStudentIds(changedRule.targets))

    return current.map((rule) => {
      if (!groupRuleKeys.includes(rule.key) || rule.key === changedRuleKey) return rule

      const retainedExcludeTargets = rule.excludeTargets.filter((target) => !(target.origin === 'group-conflict' && target.sourceRuleKey === changedRuleKey))
      if (changedTargetIds.size === 0) {
        return {
          ...rule,
          excludeTargets: retainedExcludeTargets,
        }
      }

      const currentRuleTargetIds = new Set(resolveTargetStudentIds(rule.targets))
      const overlapStudentIds = Array.from(changedTargetIds).filter((studentId) => currentRuleTargetIds.has(studentId))
      const conflictTargets = overlapStudentIds.map<AutoAssignTarget>((studentId) => ({
        id: createAutoAssignTargetId(),
        type: 'students',
        studentIds: [studentId],
        origin: 'group-conflict',
        sourceRuleKey: changedRuleKey,
      }))

      return {
        ...rule,
        excludeTargets: dedupeTargets([...retainedExcludeTargets, ...conflictTargets]),
      }
    })
  }

  const addTargets = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode) => {
    const rule = normalizedRules.find((currentRule) => currentRule.key === ruleKey)
    if (!rule) return

    const nextTargets = buildDraftTargets(ruleKey, mode)
    if (!nextTargets) return

    const currentTargets = mode === 'target' ? rule.targets : rule.excludeTargets
    const uniqueNewTargets = nextTargets.filter((target) => !currentTargets.some((currentTarget) => isSameTarget(currentTarget, target)))
    if (uniqueNewTargets.length === 0) {
      setStatusMessage(mode === 'target' ? '同じ対象はすでに登録されています。' : '同じ対象外はすでに登録されています。')
      return
    }

    const overlapNames = collectOverlapNames(rule, uniqueNewTargets, mode)
    const overlapMessage = overlapNames.length > 0
      ? ` 対象外が優先されるため、${overlapNames.slice(0, 3).join(' / ')}${overlapNames.length > 3 ? ' ほか' : ''} は対象外として扱われます。`
      : ''

    updateRules((current) => {
      const nextRules = current.map((currentRule) => {
        if (currentRule.key !== ruleKey) return currentRule
        const normalizedRule = normalizeRule(currentRule)
        const manualNewTargets = uniqueNewTargets.map((target) => ({ ...target, origin: 'manual' as const, sourceRuleKey: undefined }))
        const nextRuleTargets = singleTargetRuleKeys.has(ruleKey)
          ? manualNewTargets
          : dedupeTargets([...normalizedRule.targets, ...manualNewTargets])
        const nextRuleExcludeTargets = mode === 'exclude'
          ? dedupeTargets([...normalizedRule.excludeTargets, ...manualNewTargets])
          : normalizedRule.excludeTargets

        return {
          ...normalizedRule,
          targets: mode === 'target' ? nextRuleTargets : normalizedRule.targets,
          excludeTargets: nextRuleExcludeTargets,
        }
      })

      return mode === 'target' ? reconcileGroupTargets(nextRules, ruleKey) : nextRules
    }, `${rule.label} に${mode === 'target' ? '対象' : '対象外'}を追加しました。${overlapMessage}`)

    setOpenModalState(null)
  }

  const clearTargets = (ruleKey: AutoAssignRuleKey) => {
    updateRules((current) => reconcileGroupTargets(current.map((rule) => rule.key === ruleKey ? { ...rule, targets: [] } : rule), ruleKey), '対象をクリアしました。')
  }

  const clearExcludeTargets = (ruleKey: AutoAssignRuleKey) => {
    updateRules((current) => current.map((rule) => rule.key === ruleKey ? { ...rule, excludeTargets: [] } : rule), '対象外をクリアしました。')
  }

  // ⑧TODO3: 指定時限禁止の禁止時限トグル。最低1つは残す（空にしない）。
  const toggleForbiddenPeriod = (ruleKey: AutoAssignRuleKey, period: number) => {
    updateRules((current) => current.map((rule) => {
      if (rule.key !== ruleKey) return rule
      const currentPeriods = resolveForbiddenPeriods(rule)
      const nextPeriods = currentPeriods.includes(period)
        ? currentPeriods.filter((value) => value !== period)
        : [...currentPeriods, period].sort((left, right) => left - right)
      return { ...rule, forbiddenPeriods: nextPeriods.length > 0 ? nextPeriods : currentPeriods }
    }), '指定時限禁止の時限を更新しました。')
  }

  // ⑧TODO1: ルールの区分（優先事項／制約事項）を切り替える。許可リスト外は無視。
  const setRuleCategory = (ruleKey: AutoAssignRuleKey, category: AutoAssignRuleCategory) => {
    if (!getAllowedRuleCategories(ruleKey).includes(category)) return
    updateRules((current) => current.map((rule) => rule.key === ruleKey ? { ...rule, category } : rule),
      category === 'constraint' ? '区分を制約事項に変更しました。' : '区分を優先事項に変更しました。')
  }

  // ⑧TODO2: 時限優先スライダー。優先順を1つずつ上下に入れ替える。
  const movePeriodPriority = (ruleKey: AutoAssignRuleKey, period: number, direction: 'up' | 'down') => {
    updateRules((current) => current.map((rule) => {
      if (rule.key !== ruleKey) return rule
      const order = resolvePeriodPriorityOrder(rule)
      const currentIndex = order.indexOf(period)
      const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
      if (currentIndex < 0 || targetIndex < 0 || targetIndex >= order.length) return rule
      const nextOrder = [...order]
      ;[nextOrder[currentIndex], nextOrder[targetIndex]] = [nextOrder[targetIndex], nextOrder[currentIndex]]
      return { ...rule, periodPriorityOrder: nextOrder }
    }), '時限優先の順番を更新しました。')
  }

  const moveRuleGroup = (groupKey: RuleGroupKey, direction: 'up' | 'down') => {
    const currentIndex = orderedRuleGroups.findIndex((group) => group.key === groupKey)
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= orderedRuleGroups.length) return

    const nextGroupOrder = orderedRuleGroups.map((group) => group.key)
    ;[nextGroupOrder[currentIndex], nextGroupOrder[targetIndex]] = [nextGroupOrder[targetIndex], nextGroupOrder[currentIndex]]

    updateRules((current) => {
      const byRuleKey = new Map(current.map((rule) => [rule.key, rule]))
      const nextForcedRules = current.filter((rule) => resolveRuleCategory(rule) === 'constraint')
      const forcedKeySet = new Set(nextForcedRules.map((rule) => rule.key))
      const nextGroupedRules = nextGroupOrder.flatMap((currentGroupKey) => {
        const groupDefinition = ruleGroupDefinitions.find((group) => group.key === currentGroupKey)
        if (!groupDefinition) return []
        return groupDefinition.ruleKeys
          .map((ruleKey) => byRuleKey.get(ruleKey))
          .filter((rule): rule is AutoAssignRuleRow => rule !== undefined && !forcedKeySet.has(rule.key))
      })
      const capturedKeys = new Set<AutoAssignRuleKey>([...forcedKeySet, ...nextGroupedRules.map((rule) => rule.key)])
      const leftoverRules = current.filter((rule) => !capturedKeys.has(rule.key))
      return [...nextForcedRules, ...nextGroupedRules, ...leftoverRules]
    }, direction === 'up' ? '制約グループの優先順位を上げました。' : '制約グループの優先順位を下げました。')
  }

  const toggleGrade = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode, grade: AutoAssignTargetGrade) => {
    const key = createModalKey(ruleKey, mode)
    setDraftGrades((current) => {
      const currentGrades = current[key] ?? []
      return {
        ...current,
        [key]: currentGrades.includes(grade)
          ? currentGrades.filter((currentGrade) => currentGrade !== grade)
          : [...currentGrades, grade],
      }
    })
  }

  const toggleStudent = (ruleKey: AutoAssignRuleKey, mode: SelectionModalMode, studentId: string) => {
    const key = createModalKey(ruleKey, mode)
    setDraftStudentIds((current) => {
      const currentIds = current[key] ?? []
      return {
        ...current,
        [key]: currentIds.includes(studentId)
          ? currentIds.filter((id) => id !== studentId)
          : [...currentIds, studentId],
      }
    })
  }

  const describeTarget = (target: AutoAssignTarget) => {
    if (target.type === 'all') return '全員'
    if (target.type === 'grade') return target.grade
    return target.studentIds.map((studentId) => studentNameById[studentId] ?? studentId).join(' / ')
  }

  const describeTargetTooltip = (target: AutoAssignTarget) => {
    if (target.type === 'all') return '全生徒を対象にします。'
    if (target.type === 'grade') return `${target.grade} の生徒を対象にします。`
    return target.studentIds.map((studentId) => studentNameById[studentId] ?? studentId).join('\n')
  }

  const summarizeTargets = (targets: AutoAssignTarget[], emptyLabel: string) => {
    if (targets.length === 0) return emptyLabel
    return targets.map((target) => describeTarget(target)).join(' / ')
  }

  const resolvePairPersonName = (personType: PairConstraintRow['personAType'], personId: string) => (
    personType === 'teacher' ? teacherNameById[personId] ?? personId : studentNameById[personId] ?? personId
  )

  const addPairConstraint = () => {
    if (!pairConstraintDraft.personAId || !pairConstraintDraft.personBId) {
      setStatusMessage('ペア制約を追加するには人物Aと人物Bを選択してください。')
      return
    }
    if (pairConstraintDraft.personAType === pairConstraintDraft.personBType && pairConstraintDraft.personAId === pairConstraintDraft.personBId) {
      setStatusMessage('同じ人物どうしはペア制約に登録できません。')
      return
    }

    const nextConstraint = { ...pairConstraintDraft, id: createPairConstraintId() }
    const nextSignature = buildPairConstraintSignature(nextConstraint)
    if (pairConstraints.some((row) => buildPairConstraintSignature(row) === nextSignature)) {
      setStatusMessage('同じペア制約はすでに登録されています。')
      return
    }

    onUpdatePairConstraints((current) => [...current, nextConstraint])
    setPairConstraintDraft(createEmptyPairConstraintDraft())
    setStatusMessage('ペア制約を追加しました。')
  }

  const updatePairConstraint = (id: string, patch: Partial<PairConstraintRow>) => {
    onUpdatePairConstraints((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row))
    setStatusMessage('ペア制約を更新しました。')
  }

  const removePairConstraint = (id: string) => {
    if (!window.confirm('このペア制約を削除します。よろしいですか？')) {
      setStatusMessage('ペア制約の削除をキャンセルしました。')
      return
    }
    onUpdatePairConstraints((current) => current.filter((row) => row.id !== id))
    setStatusMessage('ペア制約を削除しました。')
  }

  const renderStaticForcedConstraint = (constraint: typeof fixedAbsoluteConstraints[number]) => (
    <section key={constraint.key} className="auto-assign-rule-row auto-assign-rule-row-static is-strict" data-testid={`auto-assign-static-constraint-${constraint.key}`}>
      <div className="auto-assign-rule-topline">
        <div className="auto-assign-rule-title-group">
          <span className="status-chip warning">絶対事項</span>
          <h3>{constraint.label}</h3>
        </div>
      </div>
      <p className="auto-assign-rule-description">{constraint.description}</p>
      <div className="auto-assign-rule-summary">
        <span className="auto-assign-rule-summary-segment">＋対象: 全員</span>
        <span className="auto-assign-rule-summary-segment">変更不可</span>
      </div>
    </section>
  )

  const renderRuleCard = (
    rule: AutoAssignRuleRow,
    priorityLabel: string,
    tone: 'force' | 'constraint',
    options?: { hideTopline?: boolean; hideDescription?: boolean },
  ) => (
    <section key={rule.key} className={`auto-assign-rule-row${tone === 'force' ? ' is-force' : ' is-constraint'}`} data-testid={`auto-assign-rule-card-${rule.key}`}>
      {!options?.hideTopline ? (
        <div className="auto-assign-rule-topline">
          <div className="auto-assign-rule-title-group">
            <span className={tone === 'force' ? 'status-chip danger' : 'status-chip'} data-testid={`auto-assign-rule-priority-${rule.key}`}>
              {priorityLabel}
            </span>
            <h3>{rule.label}</h3>
          </div>
        </div>
      ) : null}
      {!options?.hideDescription ? <p className="auto-assign-rule-description">{rule.description}</p> : null}
      {getAllowedRuleCategories(rule.key).length > 1 ? (
        <div className="auto-assign-rule-category-row" data-testid={`auto-assign-rule-category-row-${rule.key}`}>
          <span className="auto-assign-rule-summary-segment">区分:</span>
          <select
            value={resolveRuleCategory(rule)}
            onChange={(event) => setRuleCategory(rule.key, event.target.value as AutoAssignRuleCategory)}
            data-testid={`auto-assign-rule-category-select-${rule.key}`}
          >
            <option value="constraint">制約事項</option>
            <option value="priority">優先事項</option>
          </select>
        </div>
      ) : null}
      {rule.key === 'forbidFirstPeriod' ? (
        <div className="auto-assign-rule-period-toggles" data-testid="auto-assign-forbidden-periods">
          <span className="auto-assign-rule-summary-segment">禁止する時限:</span>
          {autoAssignPeriodOptions.map((period) => {
            const active = resolveForbiddenPeriods(rule).includes(period)
            return (
              <button
                key={period}
                type="button"
                className={`student-type-button compact${active ? ' active' : ''}`}
                onClick={() => toggleForbiddenPeriod(rule.key, period)}
                data-testid={`auto-assign-forbidden-period-${period}`}
              >{period}限</button>
            )
          })}
        </div>
      ) : null}
      {rule.key === 'preferLateAfternoon' ? (
        <div className="auto-assign-rule-period-order" data-testid="auto-assign-period-priority-order">
          <span className="auto-assign-rule-summary-segment">優先する時限の順番:</span>
          <ol className="auto-assign-period-order-list">
            {resolvePeriodPriorityOrder(rule).map((period, index, order) => (
              <li key={period} className="auto-assign-period-order-item" data-testid={`auto-assign-period-order-item-${period}`}>
                <span className="auto-assign-period-order-rank">{index + 1}</span>
                <span className="auto-assign-period-order-label">{period}限</span>
                <button
                  type="button"
                  className="secondary-button slim"
                  onClick={() => movePeriodPriority(rule.key, period, 'up')}
                  disabled={index === 0}
                  data-testid={`auto-assign-period-order-up-${period}`}
                >上へ</button>
                <button
                  type="button"
                  className="secondary-button slim"
                  onClick={() => movePeriodPriority(rule.key, period, 'down')}
                  disabled={index === order.length - 1}
                  data-testid={`auto-assign-period-order-down-${period}`}
                >下へ</button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="auto-assign-rule-summary" data-testid={`auto-assign-rule-summary-${rule.key}`}>
        <span className="auto-assign-rule-summary-segment" data-testid={`auto-assign-rule-targets-${rule.key}`} title={rule.targets.map((target) => describeTargetTooltip(target)).join('\n\n')}>
          ＋対象: {summarizeTargets(rule.targets, 'なし')}
        </span>
        <span className="auto-assign-rule-summary-segment" data-testid={`auto-assign-exclude-list-${rule.key}`} title={rule.excludeTargets.map((target) => describeTargetTooltip(target)).join('\n\n')}>
          －対象: {summarizeTargets(rule.excludeTargets, 'なし')}
        </span>
      </div>
      <div className="auto-assign-rule-actions-row">
        <div className="auto-assign-rule-action-buttons">
          <button className="secondary-button slim" type="button" onClick={() => { resetModalDraft(rule.key, 'target'); setOpenModalState({ ruleKey: rule.key, mode: 'target' }) }} data-testid={`auto-assign-open-modal-${rule.key}`}>＋ 対象</button>
          <button className="secondary-button slim" type="button" onClick={() => { resetModalDraft(rule.key, 'exclude'); setOpenModalState({ ruleKey: rule.key, mode: 'exclude' }) }} data-testid={`auto-assign-open-exclude-modal-${rule.key}`}>－ 対象</button>
        </div>
        <div className="auto-assign-rule-action-buttons">
          <button className="secondary-button slim" type="button" onClick={() => clearTargets(rule.key)} disabled={rule.targets.length === 0} data-testid={`auto-assign-clear-targets-${rule.key}`}>対象クリア</button>
          <button className="secondary-button slim" type="button" onClick={() => clearExcludeTargets(rule.key)} disabled={rule.excludeTargets.length === 0} data-testid={`auto-assign-clear-exclude-targets-${rule.key}`}>除外クリア</button>
        </div>
      </div>
    </section>
  )

  const renderPairConstraintSection = () => (
    <section className="auto-assign-group-card auto-assign-pair-panel is-force" data-testid="auto-assign-pair-constraints-panel">
      <div className="auto-assign-group-topline">
        <div className="auto-assign-rule-title-group">
          <span className="status-chip danger">制約事項</span>
          <h3>ペア制約</h3>
        </div>
      </div>
      <p className="auto-assign-rule-description">ここで指定した組み合わせは、同席しないよう制限します。</p>
      <div className="basic-data-form-row wrap align-center auto-assign-pair-form">
        <select value={pairConstraintDraft.personAType} onChange={(event) => setPairConstraintDraft((current) => ({ ...current, personAType: event.target.value as PairConstraintRow['personAType'], personAId: '' }))} data-testid="auto-assign-pair-draft-person-a-type">
          <option value="teacher">講師</option>
          <option value="student">生徒</option>
        </select>
        <SearchableSelect
          wrapperClassName="inline"
          value={pairConstraintDraft.personAId}
          onChange={(nextId) => setPairConstraintDraft((current) => ({ ...current, personAId: nextId }))}
          testId="auto-assign-pair-draft-person-a-id"
          options={buildPairPersonOptions(pairConstraintDraft.personAType, '人物Aを選択')}
        />
        <span className="basic-data-xmark">×</span>
        <select value={pairConstraintDraft.personBType} onChange={(event) => setPairConstraintDraft((current) => ({ ...current, personBType: event.target.value as PairConstraintRow['personBType'], personBId: '' }))} data-testid="auto-assign-pair-draft-person-b-type">
          <option value="teacher">講師</option>
          <option value="student">生徒</option>
        </select>
        <SearchableSelect
          wrapperClassName="inline"
          value={pairConstraintDraft.personBId}
          onChange={(nextId) => setPairConstraintDraft((current) => ({ ...current, personBId: nextId }))}
          testId="auto-assign-pair-draft-person-b-id"
          options={buildPairPersonOptions(pairConstraintDraft.personBType, '人物Bを選択')}
        />
        <select value={pairConstraintDraft.category ?? 'constraint'} onChange={(event) => setPairConstraintDraft((current) => ({ ...current, category: event.target.value as PairConstraintCategory }))} data-testid="auto-assign-pair-draft-category">
          <option value="constraint">制約事項</option>
          <option value="priority">優先事項</option>
        </select>
        <button className="primary-button" type="button" onClick={addPairConstraint} data-testid="auto-assign-pair-save-button">保存</button>
      </div>
      <table className="basic-data-table" data-testid="auto-assign-pair-constraints-table">
        <thead>
          <tr>
            <th>人物A</th>
            <th></th>
            <th>人物B</th>
            <th>種別</th>
            <th>区分</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {pairConstraints.map((row) => (
            <tr key={row.id} data-testid={`auto-assign-pair-constraint-row-${row.id}`}>
              <td>
                <div className="basic-data-person-cell">
                  <select value={row.personAType} onChange={(event) => updatePairConstraint(row.id, { personAType: event.target.value as PairConstraintRow['personAType'], personAId: '' })} data-testid={`auto-assign-pair-person-a-type-${row.id}`}>
                    <option value="teacher">講師</option>
                    <option value="student">生徒</option>
                  </select>
                  {/* 保存済みの行は選んだ瞬間に書き換わるので、打つたびの自動選択はしない(2026-10-16)。 */}
                  <SearchableSelect
                    wrapperClassName="inline"
                    value={row.personAId}
                    onChange={(nextId) => updatePairConstraint(row.id, { personAId: nextId })}
                    autoSelectOnSearch={false}
                    testId={`auto-assign-pair-person-a-id-${row.id}`}
                    options={buildPairPersonOptions(row.personAType, '人物Aを選択')}
                  />
                </div>
              </td>
              <td className="basic-data-xmark-cell">×</td>
              <td>
                <div className="basic-data-person-cell">
                  <select value={row.personBType} onChange={(event) => updatePairConstraint(row.id, { personBType: event.target.value as PairConstraintRow['personBType'], personBId: '' })} data-testid={`auto-assign-pair-person-b-type-${row.id}`}>
                    <option value="teacher">講師</option>
                    <option value="student">生徒</option>
                  </select>
                  {/* 保存済みの行は選んだ瞬間に書き換わるので、打つたびの自動選択はしない(2026-10-16)。 */}
                  <SearchableSelect
                    wrapperClassName="inline"
                    value={row.personBId}
                    onChange={(nextId) => updatePairConstraint(row.id, { personBId: nextId })}
                    autoSelectOnSearch={false}
                    testId={`auto-assign-pair-person-b-id-${row.id}`}
                    options={buildPairPersonOptions(row.personBType, '人物Bを選択')}
                  />
                </div>
              </td>
              <td><span className="status-chip secondary">組み合わせ不可</span></td>
              <td>
                <select value={resolvePairConstraintCategory(row)} onChange={(event) => updatePairConstraint(row.id, { category: event.target.value as PairConstraintCategory })} data-testid={`auto-assign-pair-category-${row.id}`}>
                  <option value="constraint">制約事項</option>
                  <option value="priority">優先事項</option>
                </select>
              </td>
              <td>
                <div className="basic-data-row-actions">
                  <button className="secondary-button slim" type="button" onClick={() => removePairConstraint(row.id)} data-testid={`auto-assign-pair-remove-${row.id}`}>削除</button>
                </div>
              </td>
            </tr>
          ))}
          {pairConstraints.length === 0 ? <tr><td colSpan={6} className="basic-data-empty-row">ペア制約はまだありません。</td></tr> : null}
        </tbody>
      </table>
      <div className="auto-assign-pair-list" data-testid="auto-assign-pair-summary-list">
        {pairConstraints.map((row) => (
          <span key={`summary_${row.id}`} className="selection-pill auto-assign-target-chip">
            {resolvePairPersonName(row.personAType, row.personAId)} × {resolvePairPersonName(row.personBType, row.personBId)}
          </span>
        ))}
      </div>
    </section>
  )

  return (
    <div className="page-shell page-shell-basic-data">
      <section className="toolbar-panel" aria-label="自動割振ルールの操作バー">
        <div className="toolbar-row toolbar-row-primary">
          <div className="toolbar-group toolbar-group-compact">
            <AppMenu
              currentScreen="auto-assign-rules"
              onNavigate={(screen) => {
                if (screen === 'board') onBackToBoard()
                if (screen === 'basic-data') onOpenBasicData()
                if (screen === 'special-data') onOpenSpecialData()
                if (screen === 'backup-restore') onOpenBackupRestore()
              }}
              buttonTestId="auto-assign-rules-menu-button"
              boardItemTestId="auto-assign-rules-menu-open-board-button"
              basicDataItemTestId="auto-assign-rules-menu-open-basic-data-button"
              specialDataItemTestId="auto-assign-rules-menu-open-special-data-button"
              backupRestoreItemTestId="auto-assign-rules-menu-open-backup-button"
              footerActionLabel="ログアウト"
              onFooterActionClick={onLogout}
              footerActionTestId="auto-assign-rules-menu-logout-button"
            />
          </div>
        </div>
        {statusMessage ? (
          <div className="toolbar-row toolbar-row-secondary">
            <div className="toolbar-status" data-testid="auto-assign-rules-status">{statusMessage}</div>
          </div>
        ) : null}
      </section>

      <main className="page-main page-main-board-only">
        <section className="board-panel board-panel-unified special-session-panel" data-testid="auto-assign-rules-screen">
          <div className="basic-data-header">
            <div>
              <h2>自動割振ルール</h2>
              <p className="basic-data-subcopy">絶対事項・制約事項は必ず守り、候補が無ければ未消化に残します。</p>
              {/* 1 行＋詳細（オーナー指示 2026-10-25「三行以上の長文を 1 行くらいに」）。中身は従来の説明文と同じ。 */}
              <details className="basic-data-subcopy">
                <summary style={{ cursor: 'pointer' }}>詳細</summary>
                手動配置などで制約事項に違反したコマは、コマ表の赤字ツールチップに出ます。期間外への割振は行わず、期間内では優先事項を見ながら候補を並べます。さらにその下の優先事項グループをひとかたまりとして優先順位付けし、同じ優先事項グループ内で対象が重なった場合は最後に編集した優先事項側を優先して他方を対象外へ移します。
              </details>
            </div>
          </div>

          <div className="auto-assign-rule-group-head">絶対事項</div>
          <div className="auto-assign-rule-list">
            {fixedAbsoluteConstraints.map((constraint) => renderStaticForcedConstraint(constraint))}
          </div>

          <div className="auto-assign-rule-group-head">制約事項</div>
          <div className="auto-assign-rule-list">
            {forcedRules.map((rule) => renderRuleCard(rule, '制約事項', 'force'))}
            {renderPairConstraintSection()}
          </div>

          <div className="auto-assign-rule-group-head">優先事項</div>
          <div className="auto-assign-rule-groups">
            {orderedRuleGroups.map((group, index) => (
              <section key={group.key} className="auto-assign-group-card" data-testid={`auto-assign-group-${group.key}`}>
                <div className="auto-assign-group-topline">
                  <div className="auto-assign-rule-title-group">
                    <span className="status-chip" data-testid={`auto-assign-group-priority-${group.key}`}>{`優先 ${index + 1}`}</span>
                    <h3>{group.label}</h3>
                  </div>
                  <div className="auto-assign-rule-order-actions">
                    <button className="secondary-button slim" type="button" onClick={() => moveRuleGroup(group.key, 'up')} disabled={index === 0} data-testid={`auto-assign-group-move-up-${group.key}`}>上へ</button>
                    <button className="secondary-button slim" type="button" onClick={() => moveRuleGroup(group.key, 'down')} disabled={index === orderedRuleGroups.length - 1} data-testid={`auto-assign-group-move-down-${group.key}`}>下へ</button>
                  </div>
                </div>
                {group.rules.length > 1 ? <p className="auto-assign-rule-description">{group.description}</p> : null}
                <div className="auto-assign-group-rules">
                  {group.rules.map((rule) => renderRuleCard(rule, `優先 ${index + 1}`, 'constraint', group.rules.length === 1 ? { hideTopline: true, hideDescription: true } : undefined))}
                </div>
              </section>
            ))}
          </div>
        </section>
      </main>

      {openModalState !== null && (() => {
        const rule = normalizedRules.find((currentRule) => currentRule.key === openModalState.ruleKey)
        if (!rule) return null

        const draftType = resolveDraftType(rule.key, openModalState.mode)
        const selectedGrades = resolveDraftGrades(rule.key, openModalState.mode)
        const selectedStudentIds = resolveDraftStudentIds(rule.key, openModalState.mode)
        const reservedTargets = openModalState.mode === 'target' ? collectReservedTargets(rule.key) : null
        const visibleGradeOptions = openModalState.mode === 'target'
          ? gradeOptions.filter((grade) => !reservedTargets?.grades.has(grade))
          : gradeOptions
        const selectableStudents = openModalState.mode === 'target'
          ? visibleStudents.filter((student) => !reservedTargets?.students.has(student.id))
          : visibleStudents

        return (
          <div
            className="auto-assign-modal-overlay"
            data-testid={`auto-assign-modal-overlay-${openModalState.mode}-${rule.key}`}
            onClick={(event) => { if (event.target === event.currentTarget) setOpenModalState(null) }}
            onKeyDown={(event) => { if (event.key === 'Escape') setOpenModalState(null) }}
            role="presentation"
          >
            <div className="auto-assign-modal" data-testid={`auto-assign-modal-${openModalState.mode}-${rule.key}`} role="dialog" aria-modal="true">
              <div className="auto-assign-modal-title">{openModalState.mode === 'target' ? `＋対象 - ${rule.label}` : `－対象 - ${rule.label}`}</div>

              <div className="auto-assign-type-buttons">
                {openModalState.mode === 'target' && !reservedTargets?.hasAll ? (
                  <button
                    className={`secondary-button slim${draftType === 'all' ? ' active' : ''}`}
                    type="button"
                    aria-pressed={draftType === 'all'}
                    onClick={() => setDraftTypes((current) => ({ ...current, [createModalKey(rule.key, openModalState.mode)]: 'all' }))}
                    data-testid={`auto-assign-type-all-${rule.key}`}
                  >全員</button>
                ) : null}
                <button
                  className={`secondary-button slim${draftType === 'grade' ? ' active' : ''}`}
                  type="button"
                  aria-pressed={draftType === 'grade'}
                  onClick={() => setDraftTypes((current) => ({ ...current, [createModalKey(rule.key, openModalState.mode)]: 'grade' }))}
                  data-testid={`auto-assign-type-grade-${rule.key}`}
                >学年</button>
                <button
                  className={`secondary-button slim${draftType === 'students' ? ' active' : ''}`}
                  type="button"
                  aria-pressed={draftType === 'students'}
                  onClick={() => setDraftTypes((current) => ({ ...current, [createModalKey(rule.key, openModalState.mode)]: 'students' }))}
                  data-testid={`auto-assign-type-students-${rule.key}`}
                >個人</button>
              </div>

              {draftType === 'grade' ? (
                <div className="auto-assign-grade-buttons">
                  {visibleGradeOptions.map((grade) => (
                    <button
                      key={grade}
                      className={`secondary-button slim${selectedGrades.includes(grade) ? ' active' : ''}`}
                      type="button"
                      aria-pressed={selectedGrades.includes(grade)}
                      onClick={() => toggleGrade(rule.key, openModalState.mode, grade)}
                      data-testid={`auto-assign-grade-${grade}-${rule.key}`}
                    >{grade}</button>
                  ))}
                  {visibleGradeOptions.length === 0 ? <div className="auto-assign-target-empty">同じ制約グループ内で選べる学年はありません。</div> : null}
                </div>
              ) : null}

              {draftType === 'students' ? (
                <div className="searchable-select-search-row auto-assign-student-search-row">
                  <button
                    type="button"
                    className={`searchable-select-toggle${studentPickerSearch !== null ? ' active' : ''}`}
                    onClick={() => setStudentPickerSearch((current) => (current === null ? '' : null))}
                    aria-label={studentPickerSearch !== null ? '絞り込みを閉じる' : '名前で絞り込み'}
                    aria-pressed={studentPickerSearch !== null}
                    title={studentPickerSearch !== null ? '絞り込みを閉じる' : '名前で絞り込み'}
                    data-testid={`auto-assign-student-search-toggle-${rule.key}`}
                  ><span aria-hidden="true">🔍</span></button>
                  {studentPickerSearch !== null ? (
                    <>
                      <input
                        type="search"
                        className="searchable-select-search"
                        value={studentPickerSearch}
                        onChange={(event) => setStudentPickerSearch(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setStudentPickerSearch(null) } }}
                        placeholder="名前で絞り込み"
                        aria-label="名前で絞り込み"
                        autoFocus
                        data-testid={`auto-assign-student-search-${rule.key}`}
                      />
                      {/* 絞り込みで隠れても選択は外れない(選択中の人数を出して、見えない選択を忘れないようにする)。 */}
                      <span className="searchable-select-count">{`選択中 ${selectedStudentIds.length}名`}</span>
                    </>
                  ) : null}
                </div>
              ) : null}

              {draftType === 'students' ? (
                <div className="auto-assign-student-picker" data-testid={`auto-assign-student-picker-${rule.key}`}>
                  {selectableStudents
                    .filter((student) => !studentPickerSearch || matchesSelectSearch({ value: student.id, label: studentNameById[student.id] ?? '', searchText: student.name }, studentPickerSearch))
                    .map((student) => {
                    const isSelected = selectedStudentIds.includes(student.id)
                    return (
                      <button
                        key={student.id}
                        className={`secondary-button slim auto-assign-student-toggle${isSelected ? ' active' : ''}`}
                        type="button"
                        onClick={() => toggleStudent(rule.key, openModalState.mode, student.id)}
                        data-testid={openModalState.mode === 'target'
                          ? `auto-assign-student-toggle-${rule.key}-${student.id}`
                          : `auto-assign-exception-toggle-exclude-${rule.key}-${student.id}`}
                        aria-pressed={isSelected}
                      >
                        {studentNameById[student.id]}
                      </button>
                    )
                  })}
                  {selectableStudents.length === 0 ? <div className="auto-assign-target-empty">同じ制約グループ内で選べる個人はありません。</div> : null}
                  {selectableStudents.length > 0 && studentPickerSearch && !selectableStudents.some((student) => matchesSelectSearch({ value: student.id, label: studentNameById[student.id] ?? '', searchText: student.name }, studentPickerSearch))
                    ? <div className="auto-assign-target-empty" data-testid={`auto-assign-student-search-empty-${rule.key}`}>「{studentPickerSearch}」に一致する生徒はいません。</div>
                    : null}
                </div>
              ) : null}

              <div className="auto-assign-modal-actions">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => addTargets(rule.key, openModalState.mode)}
                  data-testid={openModalState.mode === 'target' ? `auto-assign-modal-confirm-${rule.key}` : `auto-assign-exception-confirm-exclude-${rule.key}`}
                >追加</button>
                <button className="secondary-button slim" type="button" onClick={() => setOpenModalState(null)} data-testid={`auto-assign-modal-cancel-${openModalState.mode}-${rule.key}`}>キャンセル</button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}