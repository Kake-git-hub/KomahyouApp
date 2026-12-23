import { hasGraduatedHighSchool, resolveEnrollmentYearFromBirthDateParts, resolveGradeLabelFromBirthDate } from '../../utils/studentGradeSubject'
import type { LessonType, StudentStatusKind } from '../schedule-board/types'

export type GradeCeiling = '小' | '中' | '高1' | '高2' | '高3'
export type ManagerRow = { id: string; name: string; email: string }
export type TeacherSubjectCapability = { subject: string; maxGrade: GradeCeiling }

export type TeacherRow = {
  id: string
  name: string
  displayName?: string
  email: string
  entryDate: string
  withdrawDate: string
  subjectCapabilities: TeacherSubjectCapability[]
}
export type StudentRow = {
  id: string
  name: string
  displayName: string
  email: string
  entryDate: string
  withdrawDate: string
  birthDate: string
  // 外部生フラグ(2026-08-01)。true の生徒は盤面の授業区分表記を通)/振)/講)/増) ではなく 外) で表示する。
  // ⚠️ これは「表示のみ」のフラグ。StudentEntry.lessonType は従来どおり保持し、振替在庫・講習ストック・
  // コマ数集計・自動割振の計算には一切影響させない(オーナー判断 2026-08-01)。集計側へ波及させると
  // INV-06(在庫整合)まで巻き込むため、ここを「実データの授業区分を書き換える」実装に変えてはいけない。
  // 後方互換のため optional(未設定=外部生でない)。
  isExternal?: boolean
  // 保護者向け固定QR(docs/spec-parent-portal.md §B-1・2026-09-13)。
  // parentPortalToken は QR 描画用の「写し」で、権威は Firestore `studentPortalTokens/{token}`(CF のみ読み書き)。
  // 写しは表示のためだけに存在し、検証には使わない(検証は必ず権威 doc を読む。§G-2)。
  // parentPortalTokenClassroomId は発行元教室タグ。他教室のデータを開発用教室へコピーしたとき、写しが残って
  // 本番生徒の QR が開発用教室に出る事故(講習提出トークン b2e2048 / v1.5.415 と同型)を防ぐため、
  // 剥がし(stripParentPortalToken*)は src/utils/developmentClassroom.ts の単一権威で行う(§B-3)。
  // Excel 出力(buildWorkbook)には載せない(ベアラートークンの漏えい防止)。後方互換のため optional。
  parentPortalToken?: string
  parentPortalTokenClassroomId?: string
  // 非在籍一覧の「削除」(オーナー指示 2026-09-13・spec-basic-data §H)。行は物理削除せず、削除した日時(ISO)を
  // 記録して基本データ画面(在籍/非在籍の両一覧・Excel 出力・差分取込の一致判定)からだけ外す。
  // 盤面・日程表・請求などは従来どおり日付ベースの在籍判定で扱う(削除できるのは退塾済みの生徒だけなので
  // 現在日付では既に対象外・過去の記録や名前解決は残る)。判定は isStudentDeletedFromApp に一元化する。
  // 後方互換のため optional(未設定=削除されていない)。
  deletedAt?: string
  // 高3卒業の退塾日自動入力(オーナー確定 2026-09-20・案A・graduationWithdraw.ts)。卒業年度を過ぎた高3の
  // withdrawDate へ 3/31 を**実データとして**1 回だけ入れた印(ISO 日時)。印があれば二度と自動入力しない
  // (室長が後で退塾日を消しても勝手に戻さない)。後方互換のため optional(未設定=自動入力していない)。
  graduationWithdrawAutoFilledAt?: string
  // 退塾取消(オーナー確定 2026-11-05・withdrawGuard.ts)の確認画面に出す「戻らない授業」の記録。
  // 退塾スイープ(computeStudentWithdrawSweep)が消した今日以降の手置きの席・出欠記録を、盤面から App 経由で**追記**する。
  // 退塾ボタン(applyStudentWithdrawToday)で退塾したときは [] で始める ＝ 「記録あり・0 件」と
  // 「未設定 ＝ この機能より前の退塾など(記録が無い)」を区別する。退塾取消(applyStudentWithdrawCancel)で外す。
  // 表示のためだけの写しで、在庫・請求・盤面の計算には使わない。後方互換のため optional。
  withdrawSweepRemovedLessons?: StudentWithdrawRemovedLesson[]
}

// 退塾スイープが消した席・出欠記録 1 件分(退塾取消の確認画面の「戻らない授業」1 行)。
export type StudentWithdrawRemovedLesson = {
  dateKey: string
  slotNumber: number
  /** seat = 席(手で置いた講習・振替など) / status = 出欠記録 */
  kind: 'seat' | 'status'
  lessonType: LessonType
  subject: string
  /** 出欠記録のときだけ */
  status?: StudentStatusKind
}

/** 生徒一覧の切り替えボタンのラベル(Issue #94)。count は一覧に出る行数(絞り込みでは変えない合計)。 */
export function formatStudentRosterTabLabel(view: 'active' | 'withdrawn', count: number): string {
  return `${view === 'active' ? '在籍生徒' : '退塾生徒'} ${count}人`
}

// 基本データ画面から削除済みかの唯一の判定。呼び出し側で row.deletedAt を直読みしない。
export function isStudentDeletedFromApp(student: Pick<StudentRow, 'deletedAt'> | null | undefined) {
  return Boolean(student?.deletedAt?.trim())
}

// 外部生判定の唯一の権威関数。呼び出し側で row.isExternal を直読みしない(判定の分散を防ぐ)。
// 引数は StudentRow 全体で受ける。`Pick<StudentRow, 'isExternal'>` にすると isExternal だけの
// 弱い型(全プロパティが optional)になり、isExternal 未設定の生徒を渡した呼び出しが TS2559 で落ちる。
export function isExternalStudentRow(student: StudentRow | null | undefined) {
  return student?.isExternal === true
}

// Excel 取り込み用。日本語/英語/記号のいずれの真値表記も外部生として受ける(空欄=外部生でない)。
export function parseExternalStudentFlag(value: unknown) {
  if (typeof value === 'boolean') return value
  const normalized = String(value ?? '').trim().toLowerCase()
  if (!normalized) return false
  return ['はい', 'true', '1', 'yes', 'y', '○', '◯', '〇', 'o', '✓', '✔', '外部生', '外'].includes(normalized)
}

export const initialTeachers: TeacherRow[] = [
  { id: 't001', name: '田中講師', email: 'tanaka@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }, { subject: '英', maxGrade: '高2' }] },
  { id: 't002', name: '佐藤講師', email: 'sato@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '数', maxGrade: '中' }] },
  { id: 't003', name: '鈴木講師', email: 'suzuki@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高3' }, { subject: '理', maxGrade: '高2' }] },
  { id: 't004', name: '高橋講師', email: 'takahashi@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '国', maxGrade: '高3' }] },
  { id: 't005', name: '伊藤講師', email: 'ito-teacher@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '国', maxGrade: '高3' }, { subject: '社', maxGrade: '高3' }] },
  { id: 't006', name: '渡辺講師', email: 'watanabe@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '理', maxGrade: '高3' }] },
  { id: 't007', name: '中村講師', email: 'nakamura@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '英', maxGrade: '高3' }, { subject: '社', maxGrade: '高2' }] },
  { id: 't008', name: '小林講師', email: 'kobayashi@example.com', entryDate: '2024-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '数', maxGrade: '高2' }, { subject: '英', maxGrade: '高1' }] },
  { id: 't009', name: '加藤講師', email: 'kato@example.com', entryDate: '2026-04-01', withdrawDate: '未定', subjectCapabilities: [{ subject: '英', maxGrade: '高2' }] },
  { id: 't010', name: '吉田講師', email: 'yoshida@example.com', entryDate: '2024-04-01', withdrawDate: '2025-03-31', subjectCapabilities: [{ subject: '国', maxGrade: '高3' }, { subject: '社', maxGrade: '高3' }] },
]

export const initialStudents: StudentRow[] = [
  { id: 's001', name: '青木 太郎', displayName: '青木太郎', email: 'aoki@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-05-14' },
  { id: 's002', name: '伊藤 花', displayName: '伊藤花', email: 'ito-hana@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-06-10' },
  { id: 's003', name: '上田 陽介', displayName: '上田陽介', email: 'ueda@example.com', entryDate: '2023-04-01', withdrawDate: '未定', birthDate: '2009-07-22' },
  { id: 's004', name: '岡本 美咲', displayName: '岡本美咲', email: 'okamoto@example.com', entryDate: '2022-04-01', withdrawDate: '未定', birthDate: '2008-09-18' },
  { id: 's005', name: '加藤 未来', displayName: '加藤未来', email: 'kato-miku@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-01-08' },
  { id: 's006', name: '木村 陸', displayName: '木村陸', email: 'kimura@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-11-30' },
  { id: 's007', name: '工藤 玲奈', displayName: '工藤玲奈', email: 'kudo@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-02-17' },
  { id: 's008', name: '小泉 蒼', displayName: '小泉蒼', email: 'koizumi@example.com', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2013-08-04' },
  { id: 's009', name: '斎藤 由奈', displayName: '斎藤由奈', email: 'saito@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-12-21' },
  { id: 's010', name: '坂本 翔', displayName: '坂本翔', email: 'sakamoto@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-03-09' },
  { id: 's011', name: '清水 結衣', displayName: '清水結衣', email: 'shimizu@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-10-01' },
  { id: 's012', name: '菅原 大智', displayName: '菅原大智', email: 'sugawara@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-01-25' },
  { id: 's013', name: '高田 奈々', displayName: '高田奈々', email: 'takada@example.com', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2013-06-12' },
  { id: 's014', name: '竹内 悠真', displayName: '竹内悠真', email: 'takeuchi@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-02-27' },
  { id: 's015', name: '谷口 晴', displayName: '谷口晴', email: 'taniguchi@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-07-19' },
  { id: 's016', name: '辻本 葵', displayName: '辻本葵', email: 'tsujimoto@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-09-05' },
  { id: 's017', name: '戸田 颯', displayName: '戸田颯', email: 'toda@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-05-26' },
  { id: 's018', name: '中島 心春', displayName: '中島心春', email: 'nakajima@example.com', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2013-04-14' },
  { id: 's019', name: '西村 光', displayName: '西村光', email: 'nishimura@example.com', entryDate: '2023-04-01', withdrawDate: '未定', birthDate: '2009-12-03' },
  { id: 's020', name: '野口 ひなた', displayName: '野口ひなた', email: 'noguchi@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-08-29' },
  { id: 's021', name: '長谷川 玲', displayName: '長谷川玲', email: 'hasegawa@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-06-01' },
  { id: 's022', name: '林 大和', displayName: '林大和', email: 'hayashi@example.com', entryDate: '2024-09-01', withdrawDate: '未定', birthDate: '2012-07-07' },
  { id: 's023', name: '平野 美月', displayName: '平野美月', email: 'hirano@example.com', entryDate: '2026-02-01', withdrawDate: '未定', birthDate: '2011-04-23' },
  { id: 's024', name: '福田 翔太', displayName: '福田翔太', email: 'fukuda@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2010-11-11' },
  { id: 's025', name: '藤井 彩音', displayName: '藤井彩音', email: 'fujii@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2012-03-15' },
  { id: 's026', name: '堀 直人', displayName: '堀直人', email: 'hori@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-05-20' },
  { id: 's027', name: '松田 凛', displayName: '松田凛', email: 'matsuda@example.com', entryDate: '2026-04-01', withdrawDate: '未定', birthDate: '2013-09-09' },
  { id: 's028', name: '三浦 蓮', displayName: '三浦蓮', email: 'miura@example.com', entryDate: '2024-04-01', withdrawDate: '2026-02-28', birthDate: '2010-01-13' },
  { id: 's029', name: '宮崎 咲', displayName: '宮崎咲', email: 'miyazaki@example.com', entryDate: '2024-04-01', withdrawDate: '未定', birthDate: '2011-12-24' },
  { id: 's030', name: '森本 陽', displayName: '森本陽', email: 'morimoto@example.com', entryDate: '2024-04-01', withdrawDate: '2026-03-31', birthDate: '2012-10-30' },
]

// 日付テキストの正規化(空欄・「未定」は日付未設定=''・YYYY/M/D も受ける)。退塾日の有無を見る側が
// 同じ判定を再実装しないよう export する(graduationWithdraw.ts / withdrawGuard.ts)。
export function normalizeDateText(value: string) {
  const text = value.trim()
  if (!text || text === '未定') return ''
  const directMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (directMatch) return text
  const slashMatch = text.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/)
  if (!slashMatch) return ''
  const [, year, month, day] = slashMatch
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

export function formatManagedDateValue(value: string) {
  return value.trim() || '未定'
}

export function deriveManagedDisplayName(name: string) {
  const trimmed = name.trim()
  if (!trimmed) return ''
  return trimmed.split(/[\s\u3000]+/u)[0] ?? trimmed
}

export function getStudentDisplayName(student: StudentRow) {
  return student.displayName.trim() || deriveManagedDisplayName(student.name) || student.name.trim()
}

function resolveSchoolGradeLabelFromBirthDate(birthDate: string, today = new Date()) {
  const normalized = normalizeDateText(birthDate)
  if (!normalized) return '-'

  const [yearText, monthText, dayText] = normalized.split('-')
  const birthYear = Number(yearText)
  const birthMonth = Number(monthText)
  const birthDay = Number(dayText)
  if ([birthYear, birthMonth, birthDay].some((value) => Number.isNaN(value))) return '-'

  const referenceDate = new Date(today)
  if (Number.isNaN(referenceDate.getTime())) return '-'

  const schoolYear = referenceDate >= new Date(referenceDate.getFullYear(), 3, 1) ? referenceDate.getFullYear() : referenceDate.getFullYear() - 1
  const enrollmentYear = resolveEnrollmentYearFromBirthDateParts(birthYear, birthMonth, birthDay)
  if (schoolYear < enrollmentYear) return '未就学'

  return resolveGradeLabelFromBirthDate(normalized, referenceDate) || '-'
}

function resolveStudentGradeSortOrder(gradeLabel: string) {
  if (gradeLabel === '未就学') return 0

  const elementaryMatch = gradeLabel.match(/^小(\d+)$/)
  if (elementaryMatch) return Number(elementaryMatch[1])

  const middleMatch = gradeLabel.match(/^中(\d+)$/)
  if (middleMatch) return 100 + Number(middleMatch[1])

  const highMatch = gradeLabel.match(/^高(\d+)$/)
  if (highMatch) return 200 + Number(highMatch[1])

  if (gradeLabel === '退塾') return 901
  if (gradeLabel === '非表示') return 902
  return 999
}

export function resolveCurrentStudentGradeLabel(student: StudentRow, referenceDate = getReferenceDateKey(new Date())) {
  const scheduledStatus = resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, referenceDate)
  if (scheduledStatus !== '在籍') return scheduledStatus

  const [yearText, monthText, dayText] = referenceDate.split('-')
  const referenceDateValue = new Date(Number(yearText), Number(monthText) - 1, Number(dayText))
  return resolveSchoolGradeLabelFromBirthDate(student.birthDate, referenceDateValue)
}

export function formatStudentSelectionLabel(student: StudentRow, referenceDate = getReferenceDateKey(new Date())) {
  const gradeLabel = resolveCurrentStudentGradeLabel(student, referenceDate)
  const displayName = getStudentDisplayName(student)
  return gradeLabel && gradeLabel !== '-' ? `${displayName} (${gradeLabel})` : displayName
}

export function compareStudentsByCurrentGradeThenName(left: StudentRow, right: StudentRow, referenceDate = getReferenceDateKey(new Date())) {
  const gradeOrderDiff = resolveStudentGradeSortOrder(resolveCurrentStudentGradeLabel(left, referenceDate)) - resolveStudentGradeSortOrder(resolveCurrentStudentGradeLabel(right, referenceDate))
  if (gradeOrderDiff !== 0) return gradeOrderDiff

  const displayNameCompare = getStudentDisplayName(left).localeCompare(getStudentDisplayName(right), 'ja')
  if (displayNameCompare !== 0) return displayNameCompare

  return left.name.localeCompare(right.name, 'ja')
}

export function getTeacherDisplayName(teacher: TeacherRow) {
  return teacher.displayName?.trim() || deriveManagedDisplayName(teacher.name) || teacher.name.trim()
}

export function getReferenceDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

// ★生徒の退塾日の意味(オーナー決定 2026-09-15・確認リスト v1.5.527 b-2):
//   退塾日は「その日から非在籍」(在籍は退塾日の前日まで)。退塾日当日の盤面・日程表・請求・保護者QRからも外す。
//   生徒の在籍判定(isActiveOnDate / resolveScheduledStatus / resolveManagedStudentRosterStatus)はすべてこの述語を通す。
//   ⚠️講師の退職日は変えない(resolveTeacherRosterStatus / resolveManagedRosterStatus は従来どおり当日在籍)。
//   写し: functions/src/monthlyStudentCount.ts isStudentActiveOnDate・src/utils/parentSchedule.ts isParentStudentActiveOnDate
//   ・src/utils/scheduleViewData.ts isVisibleInRange(生徒)・scheduleHtml.ts 埋め込み isVisibleInRange(生徒)。片方だけ変えない。
export function isStudentWithdrawnOnDate(withdrawDate: string, referenceDate: string) {
  const normalizedWithdrawDate = normalizeDateText(withdrawDate)
  return Boolean(normalizedWithdrawDate) && referenceDate >= normalizedWithdrawDate
}

// 生徒の在籍判定(spec-basic-data.md): 入塾日前・退塾日当日以降・高3卒業後は非在籍。手動の非表示(isHidden)は廃止。
// 生徒は birthDate で高3卒業を判定する。★呼び出し元は生徒のみ(講師は resolveTeacherRosterStatus を使う)。
export function isActiveOnDate(entryDate: string, withdrawDate: string, birthDate: string, referenceDate: string) {
  const normalizedEntryDate = normalizeDateText(entryDate)
  if (normalizedEntryDate && referenceDate < normalizedEntryDate) return false
  if (isStudentWithdrawnOnDate(withdrawDate, referenceDate)) return false
  if (hasGraduatedHighSchool(birthDate, referenceDate)) return false
  return true
}

// 講師の在籍状態: 手動の非表示(isHidden)は廃止。休職などで隠す場合は退塾日で代用する(spec決定C)。
export function resolveTeacherRosterStatus(teacher: TeacherRow, referenceDate: string) {
  const normalizedEntryDate = normalizeDateText(teacher.entryDate)
  if (normalizedEntryDate && referenceDate < normalizedEntryDate) return '入塾前'
  const normalizedWithdrawDate = normalizeDateText(teacher.withdrawDate)
  if (normalizedWithdrawDate && referenceDate > normalizedWithdrawDate) return '退塾'
  return '在籍'
}

// 机の講師名をその日に隠すか(盤面 ScheduleBoardScreen の displayCells と講師日程共有 compactBoardSharePayload の唯一の判定)。
// ID(teacherAssignmentTeacherId)があれば ID で、無ければ表示名で名簿の講師を引き、その日に在籍でなければ true
// (講師は退塾日当日まで在籍・入塾日前も非在籍＝resolveTeacherRosterStatus)。名簿に居ない講師・空の講師名は false。
// ★ID があって名簿に見つからないときに表示名へ戻らないのは盤面の従来挙動。片方だけ変えない(spec-schedule-pdf §P-9・INV-04)。
export function isDeskTeacherWithdrawnOnDate(teachers: readonly TeacherRow[], teacherId: string | undefined, teacherName: string, dateKey: string) {
  if (!teacherName) return false
  const teacher = teacherId
    ? teachers.find((t) => t.id === teacherId)
    : teachers.find((t) => getTeacherDisplayName(t) === teacherName)
  if (!teacher) return false
  return resolveTeacherRosterStatus(teacher, dateKey) !== '在籍'
}

// 管理データ画面の在籍表示はマネージド判定(入塾日不問)を使う。盤面/請求/日程表は
// 引き続き resolveTeacherRosterStatus / resolveScheduledStatus / isActiveOnDate 側で
// 入塾日前・高3卒業を尊重する(未来入塾の生徒を入塾日前から盤面に出さない)。
export function isTeacherVisibleInManagement(teacher: TeacherRow, referenceDate: string) {
  return resolveManagedRosterStatus(teacher.withdrawDate, '', referenceDate) === '在籍'
}

export function isStudentVisibleInManagement(student: StudentRow, referenceDate: string) {
  return resolveManagedStudentRosterStatus(student.withdrawDate, student.birthDate, referenceDate) === '在籍'
}

export function resolveManagementRosterStatusLabel(status: string) {
  if (status === '在籍') return '在籍'
  if (status === '非表示') return '非表示'
  return '非在籍'
}

// 生徒の在籍状態(spec-basic-data.md): 手動の非表示(isHidden)は廃止。入塾前・退塾(退塾日当日から)・高3卒業後で判定する。
// ★呼び出し元は生徒のみ(講師は resolveTeacherRosterStatus を使う)。
export function resolveScheduledStatus(entryDate: string, withdrawDate: string, birthDate: string, referenceDate: string) {
  const normalizedEntryDate = normalizeDateText(entryDate)
  if (normalizedEntryDate && referenceDate < normalizedEntryDate) return '入塾前'
  if (isStudentWithdrawnOnDate(withdrawDate, referenceDate)) return '退塾'
  if (hasGraduatedHighSchool(birthDate, referenceDate)) return '退塾'
  return '在籍'
}

// ── 管理データ画面(BasicDataScreen)専用の在籍表示(オーナー指示 2026-07-10) ──
// 方針: 入塾日は在籍判定に使わない(未来入塾でも在籍として名簿に出す)。生徒は退塾日の当日から非在籍
// (2026-09-15 改定・isStudentWithdrawnOnDate)。講師は従来どおり退職日の翌日から非在籍(当日在籍)。
// 高3卒業は「卒業日(高3学年度末=3/31)を退塾日として自動補完」して表示する(明示の退塾日があればそれを優先)。
// ★自動補完の卒業日だけは「その日まで在籍」(hasGraduatedHighSchool の境界どおり 4/1 から非在籍)。
//   手入力の退塾日は「その日から非在籍」(2026-09-15 オーナー決定)。盤面/請求/日程表は isActiveOnDate / resolveScheduledStatus を使い、
// 入塾日前・高3卒業を尊重する(入塾日不問はこの画面限定)。

// 高3卒業日(=高3学年度末の翌3/31)を返す。生年月日が無効なら空文字。
// ★表示用。卒業生は 3/31 まで在籍(2026-09-15 オーナー決定で 4/1 案は取り消し)。在籍判定は hasGraduatedHighSchool で行う。
export function resolveGraduationWithdrawDate(birthDate: string): string {
  const normalized = normalizeDateText(birthDate)
  if (!normalized) return ''
  const [yearText, monthText, dayText] = normalized.split('-')
  const birthYear = Number(yearText)
  const birthMonth = Number(monthText)
  const birthDay = Number(dayText)
  if (Number.isNaN(birthYear) || Number.isNaN(birthMonth)) return ''
  const enrollmentYear = resolveEnrollmentYearFromBirthDateParts(birthYear, birthMonth, birthDay)
  // 高3(学年番号12)の学年度は schoolYear=enrollmentYear+11。その年度末=翌年3/31=(enrollmentYear+12)-03-31。
  return `${enrollmentYear + 12}-03-31`
}

// 管理データ表示上の実効退塾日: 明示退塾日を最優先。無ければ高3卒業済みのとき卒業日を自動補完。
// (講師は birthDate を持たない=空文字のため卒業補完はスキップされ、明示退塾日のみが効く。)
export function resolveEffectiveManagedWithdrawDate(withdrawDate: string, birthDate: string, referenceDate: string): string {
  const explicit = normalizeDateText(withdrawDate)
  if (explicit) return explicit
  if (hasGraduatedHighSchool(birthDate, referenceDate)) return resolveGraduationWithdrawDate(birthDate)
  return ''
}

// 管理データの【講師】在籍/非在籍(入塾日は不問・退職日当日は在籍・翌日以降は非在籍)。
// ⚠️2026-09-15 の「退塾日当日から非在籍」は生徒だけの改定。講師はこの関数のまま変えない。生徒は下の
// resolveManagedStudentRosterStatus を使うこと(ここへ生徒を通すと当日在籍に戻る)。
export function resolveManagedRosterStatus(withdrawDate: string, birthDate: string, referenceDate: string): '在籍' | '非在籍' {
  const effectiveWithdraw = resolveEffectiveManagedWithdrawDate(withdrawDate, birthDate, referenceDate)
  if (effectiveWithdraw && referenceDate > effectiveWithdraw) return '非在籍'
  return '在籍'
}

// 管理データの【生徒】在籍/非在籍(入塾日は不問)。
//   - 手入力の退塾日: その日から非在籍(isStudentWithdrawnOnDate)。
//   - 退塾日が無い高3卒業生: hasGraduatedHighSchool の境界どおり 3/31 まで在籍・4/1 から非在籍
//     (表示上の自動補完日 3/31 を isStudentWithdrawnOnDate に通すと 3/31 が非在籍になるので通さない)。
export function resolveManagedStudentRosterStatus(withdrawDate: string, birthDate: string, referenceDate: string): '在籍' | '非在籍' {
  if (normalizeDateText(withdrawDate)) return isStudentWithdrawnOnDate(withdrawDate, referenceDate) ? '非在籍' : '在籍'
  return hasGraduatedHighSchool(birthDate, referenceDate) ? '非在籍' : '在籍'
}

// 管理データの生徒ステータス列: 在籍中は学年ラベル(未来入塾でも生年月日から算出)、非在籍は '非在籍'。
export function resolveManagedStudentGradeLabel(student: StudentRow, referenceDate: string): string {
  if (resolveManagedStudentRosterStatus(student.withdrawDate, student.birthDate, referenceDate) === '非在籍') return '非在籍'
  const [yearText, monthText, dayText] = referenceDate.split('-')
  const referenceDateValue = new Date(Number(yearText), Number(monthText) - 1, Number(dayText))
  return resolveSchoolGradeLabelFromBirthDate(student.birthDate, referenceDateValue)
}

// 手動テスト No.148(2026-08-29): 生徒一覧の「学年」ソートが学年ラベルの文字コード比較
// (中U+4E2D < 小U+5C0F < 高U+9AD8)になり、昇順が「中→小→高」だった。ソートUIは
// この学齢順の数値キー(未就学0/小N=N/中N=100+N/高N=200+N/非在籍系=末尾)を使うこと。
export function resolveManagedStudentGradeSortValue(student: StudentRow, referenceDate: string): number {
  return resolveStudentGradeSortOrder(resolveManagedStudentGradeLabel(student, referenceDate))
}

// 「表示名」ソートも「学年ラベル_表示名」の文字列合成で学年部分が文字コード順になっていた同根バグ。
// 学齢順キーをゼロ埋めした文字列で合成する(3桁=最大999のフォールバックまで桁が揃う)。
export function buildManagedStudentNameSortValue(student: StudentRow, referenceDate: string): string {
  return `${String(resolveManagedStudentGradeSortValue(student, referenceDate)).padStart(3, '0')}_${getStudentDisplayName(student)}`
}

// 管理データの生徒並び順: マネージド学年ラベルで昇順(非在籍は末尾)→表示名→氏名。
export function compareManagedStudentsByGradeThenName(left: StudentRow, right: StudentRow, referenceDate: string) {
  const gradeOrderDiff = resolveStudentGradeSortOrder(resolveManagedStudentGradeLabel(left, referenceDate)) - resolveStudentGradeSortOrder(resolveManagedStudentGradeLabel(right, referenceDate))
  if (gradeOrderDiff !== 0) return gradeOrderDiff

  const displayNameCompare = getStudentDisplayName(left).localeCompare(getStudentDisplayName(right), 'ja')
  if (displayNameCompare !== 0) return displayNameCompare

  return left.name.localeCompare(right.name, 'ja')
}
