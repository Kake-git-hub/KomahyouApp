import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildManagedStudentNameSortValue, formatStudentRosterTabLabel, compareManagedStudentsByGradeThenName, compareStudentsByCurrentGradeThenName, formatStudentSelectionLabel, isActiveOnDate, isStudentVisibleInManagement, isStudentWithdrawnOnDate, isTeacherVisibleInManagement, resolveCurrentStudentGradeLabel, resolveEffectiveManagedWithdrawDate, resolveGraduationWithdrawDate, resolveManagedRosterStatus, resolveManagedStudentGradeLabel, resolveManagedStudentRosterStatus, resolveScheduledStatus, resolveManagedStudentGradeSortValue, resolveManagementRosterStatusLabel, resolveTeacherRosterStatus, type StudentRow, type TeacherRow } from './basicDataModel'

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

function createTeacher(overrides: Partial<TeacherRow> = {}): TeacherRow {
  return {
    id: 'teacher-1',
    name: '山田講師',
    displayName: '山田',
    email: 'teacher@example.com',
    entryDate: '2024-04-01',
    withdrawDate: '未定',
    subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
    ...overrides,
  }
}

describe('basicDataModel student labels and sorting', () => {
  it('formats student selection labels with the school-year grade', () => {
    const student = createStudent({ displayName: '山田太郎', birthDate: '2013-05-01' })

    expect(resolveCurrentStudentGradeLabel(student, '2026-03-27')).toBe('小6')
    expect(formatStudentSelectionLabel(student, '2026-03-27')).toBe('山田太郎 (小6)')
  })

  it('does not advance the grade after the birthday inside the same school year', () => {
    const student = createStudent({ birthDate: '2013-05-01' })

    expect(resolveCurrentStudentGradeLabel(student, '2026-05-08')).toBe('中1')
  })

  // 2026-12-23 オーナー指示で改定(旧: 4/1 生まれを 4/2 以降と同じ学年に数えていた)。
  it('4/1 生まれは 3/31 以前の生まれと同じ学年・4/2 生まれから次の学年', () => {
    expect(resolveCurrentStudentGradeLabel(createStudent({ id: 'student-a', birthDate: '2012-04-01' }), '2026-05-09')).toBe('中3')
    expect(resolveCurrentStudentGradeLabel(createStudent({ id: 'student-b', birthDate: '2012-04-02' }), '2026-05-09')).toBe('中2')
    expect(resolveCurrentStudentGradeLabel(createStudent({ id: 'student-c', birthDate: '2013-04-01' }), '2026-05-09')).toBe('中2')
    expect(resolveCurrentStudentGradeLabel(createStudent({ id: 'student-d', birthDate: '2013-04-02' }), '2026-05-09')).toBe('中1')
  })

  it('sorts students by smaller current grade first and then by display name', () => {
    const students = [
      createStudent({ id: 'student-1', name: '高橋 花', displayName: '高橋', birthDate: '2009-05-01' }),
      createStudent({ id: 'student-2', name: '青木 太郎', displayName: '青木', birthDate: '2014-05-01' }),
      createStudent({ id: 'student-3', name: '伊藤 次郎', displayName: '伊藤', birthDate: '2014-04-02' }),
    ]

    const sorted = students.slice().sort((left, right) => compareStudentsByCurrentGradeThenName(left, right, '2026-03-27'))

    expect(sorted.map((student) => student.displayName)).toEqual(['伊藤', '青木', '高橋'])
  })

  // 盤面/請求/日程表が使う共有判定は従来どおり入塾日前を '入塾前' として扱う(未来入塾を盤面に先行表示しない)。
  it('keeps the shared board status of upcoming teachers as 入塾前 (unchanged)', () => {
    const upcomingTeacher = createTeacher({ entryDate: '2026-05-01' })

    expect(resolveTeacherRosterStatus(upcomingTeacher, '2026-04-21')).toBe('入塾前')
    expect(resolveManagementRosterStatusLabel(resolveTeacherRosterStatus(upcomingTeacher, '2026-04-21'))).toBe('非在籍')
    expect(resolveManagementRosterStatusLabel('退塾')).toBe('非在籍')
  })

  // 管理データ画面は入塾日を在籍判定に使わない(未来入塾でも在籍として名簿に出す・オーナー指示 2026-07-10)。
  it('shows future-entry teachers/students as 在籍 in management (entry date agnostic)', () => {
    const upcomingTeacher = createTeacher({ entryDate: '2026-05-01' })
    const upcomingStudent = createStudent({ entryDate: '2027-04-01', withdrawDate: '' })

    // 修正前(旧挙動: 入塾前=非在籍で隠す)なら false になり、修正後は true。
    expect(isTeacherVisibleInManagement(upcomingTeacher, '2026-04-21')).toBe(true)
    expect(resolveManagedRosterStatus(upcomingTeacher.withdrawDate, '', '2026-04-21')).toBe('在籍')
    expect(isStudentVisibleInManagement(upcomingStudent, '2026-04-22')).toBe(true)
    // 未来入塾でも現時点の生年月日ベース学年を表示する('入塾前' ラベルにしない)。生年月日 2013-05-01 → 中1。
    expect(resolveManagedStudentGradeLabel(upcomingStudent, '2026-04-22')).toBe('中1')

    // 共有(盤面)側は変わらず '入塾前'。
    expect(resolveCurrentStudentGradeLabel(upcomingStudent, '2026-04-22')).toBe('入塾前')
  })

  // 退塾日当日は在籍・翌日以降は非在籍(オーナー指示 Q3)。
  // 2026-09-15 改定(確認リスト v1.5.527 b-2・オーナー決定): 生徒の退塾日は「その日から非在籍」(在籍は前日まで)。
  it('treats a student as 在籍 until the day before the withdraw date and 非在籍 from the withdraw date in management', () => {
    const student = createStudent({ withdrawDate: '2026-03-31' })

    expect(resolveManagedStudentRosterStatus(student.withdrawDate, student.birthDate, '2026-03-30')).toBe('在籍')
    expect(isStudentVisibleInManagement(student, '2026-03-30')).toBe(true)
    expect(resolveManagedStudentRosterStatus(student.withdrawDate, student.birthDate, '2026-03-31')).toBe('非在籍')
    expect(isStudentVisibleInManagement(student, '2026-03-31')).toBe(false)
    expect(resolveManagedStudentGradeLabel(student, '2026-03-31')).toBe('非在籍')
    expect(resolveManagedStudentRosterStatus(student.withdrawDate, student.birthDate, '2026-04-01')).toBe('非在籍')
    expect(resolveManagedStudentGradeLabel(student, '2026-04-01')).toBe('非在籍')
  })

  // 講師の退職日は今回変えない(当日在籍・翌日から非在籍)。生徒の改定が講師へ波及したら落ちる。
  it('keeps the teacher withdraw date itself as 在籍 (teacher rule unchanged on 2026-09-15)', () => {
    expect(resolveManagedRosterStatus('2026-03-31', '', '2026-03-31')).toBe('在籍')
    expect(resolveManagedRosterStatus('2026-03-31', '', '2026-04-01')).toBe('非在籍')
    const teacher = { id: 't1', name: '講師', email: '', entryDate: '2024-04-01', withdrawDate: '2026-03-31', subjectCapabilities: [] } as TeacherRow
    expect(isTeacherVisibleInManagement(teacher, '2026-03-31')).toBe(true)
    expect(resolveTeacherRosterStatus(teacher, '2026-03-31')).toBe('在籍')
    expect(resolveTeacherRosterStatus(teacher, '2026-04-01')).toBe('退塾')
  })

  it('isStudentWithdrawnOnDate: 前日=false/当日=true/翌日=true、未定・空は false', () => {
    expect(isStudentWithdrawnOnDate('2026-09-15', '2026-09-14')).toBe(false)
    expect(isStudentWithdrawnOnDate('2026-09-15', '2026-09-15')).toBe(true)
    expect(isStudentWithdrawnOnDate('2026-09-15', '2026-09-16')).toBe(true)
    expect(isStudentWithdrawnOnDate('2026/9/15', '2026-09-15')).toBe(true)
    expect(isStudentWithdrawnOnDate('未定', '2026-09-15')).toBe(false)
    expect(isStudentWithdrawnOnDate('', '2026-09-15')).toBe(false)
  })

  // 高3卒業は「卒業日(高3学年度末=翌3/31)を退塾日として自動補完」して表示し、非在籍にする(Q2)。
  // 2026-09-15 オーナー決定: 表示は 3/31 のまま・卒業生は 3/31 まで在籍(自動補完日だけは「その日まで在籍」)。
  it('auto-fills the graduation date as the effective withdraw date for graduated students', () => {
    const graduated = createStudent({ birthDate: '2006-05-01', withdrawDate: '' }) // 高3卒業済み(卒業=2025-03-31)

    expect(resolveGraduationWithdrawDate('2006-05-01')).toBe('2025-03-31')
    expect(resolveEffectiveManagedWithdrawDate('', '2006-05-01', '2026-04-22')).toBe('2025-03-31')
    expect(resolveManagedStudentRosterStatus('', '2006-05-01', '2026-04-22')).toBe('非在籍')
    expect(isStudentVisibleInManagement(graduated, '2026-04-22')).toBe(false)
    // 卒業の境界そのもの: 3/31 は在籍(補完しない)、4/1 から非在籍。盤面側の判定と一致する。
    expect(resolveEffectiveManagedWithdrawDate('', '2006-05-01', '2025-03-31')).toBe('')
    expect(resolveManagedStudentRosterStatus('', '2006-05-01', '2025-03-31')).toBe('在籍')
    expect(resolveManagedStudentRosterStatus('', '2006-05-01', '2025-04-01')).toBe('非在籍')
    expect(isActiveOnDate('2020-04-01', '', '2006-05-01', '2025-03-31')).toBe(true)
    expect(isActiveOnDate('2020-04-01', '', '2006-05-01', '2025-04-01')).toBe(false)

    // 在籍中の高3(卒業前)は退塾日を自動補完しない=在籍のまま。
    const current3rd = createStudent({ birthDate: '2008-05-01', withdrawDate: '' })
    expect(resolveEffectiveManagedWithdrawDate('', '2008-05-01', '2026-04-22')).toBe('')
    expect(resolveManagedStudentRosterStatus('', '2008-05-01', '2026-04-22')).toBe('在籍')
    expect(resolveManagedStudentGradeLabel(current3rd, '2026-04-22')).toBe('高3')

    // 明示の退塾日があればそれを優先(卒業日で上書きしない)。
    expect(resolveEffectiveManagedWithdrawDate('2024-06-30', '2006-05-01', '2026-04-22')).toBe('2024-06-30')
  })

  // ★共有判定(盤面/請求/日程表)は入塾日前・退塾日当日(2026-09-15 改定)・高3卒業で非在籍のまま固定する。
  // 管理画面の入塾日不問ルールを将来ここへ"統一"すると落ちるようにして、意図しない波及を捕捉する。
  it('locks the shared isActiveOnDate: entry date and graduation still gate the board/billing', () => {
    // 入塾日前は非在籍(管理画面と違い共有側は隠す)。
    expect(isActiveOnDate('2027-04-01', '', '2013-05-01', '2026-04-22')).toBe(false)
    // 退塾日の前日は在籍・当日と翌日は非在籍(2026-09-15 改定)。
    expect(isActiveOnDate('2020-04-01', '2026-03-31', '2013-05-01', '2026-03-30')).toBe(true)
    expect(isActiveOnDate('2020-04-01', '2026-03-31', '2013-05-01', '2026-03-31')).toBe(false)
    expect(isActiveOnDate('2020-04-01', '2026-03-31', '2013-05-01', '2026-04-01')).toBe(false)
    expect(resolveScheduledStatus('2020-04-01', '2026-03-31', '2013-05-01', '2026-03-30')).toBe('在籍')
    expect(resolveScheduledStatus('2020-04-01', '2026-03-31', '2013-05-01', '2026-03-31')).toBe('退塾')
    expect(resolveScheduledStatus('2020-04-01', '2026-03-31', '2013-05-01', '2026-04-01')).toBe('退塾')
    // 高3卒業(翌4/1以降)は非在籍・卒業日当日(3/31)は在籍。
    expect(isActiveOnDate('2020-04-01', '', '2008-05-01', '2027-03-31')).toBe(true)
    expect(isActiveOnDate('2020-04-01', '', '2008-05-01', '2027-04-01')).toBe(false)
    // 在籍中は true。
    expect(isActiveOnDate('2020-04-01', '', '2013-05-01', '2026-04-22')).toBe(true)
  })

  // 講師(birthDate 空)は卒業補完がスキップされ、明示退塾日のみが効く。
  it('never auto-fills a graduation withdraw date for rows without birthDate (teachers)', () => {
    expect(resolveEffectiveManagedWithdrawDate('', '', '2099-04-22')).toBe('')
    expect(resolveManagedRosterStatus('', '', '2099-04-22')).toBe('在籍')
    expect(resolveEffectiveManagedWithdrawDate('2026-03-31', '', '2099-04-22')).toBe('2026-03-31')
  })

  // 管理データの並び順は未来入塾生徒も学年で並ぶ(末尾に落とさない)。
  it('sorts future-entry students by their current grade in management', () => {
    const students = [
      createStudent({ id: 'future', name: '未来 太郎', displayName: '未来', entryDate: '2027-04-01', withdrawDate: '', birthDate: '2014-05-01' }),
      createStudent({ id: 'senior', name: '先輩 花', displayName: '先輩', birthDate: '2009-05-01' }),
    ]

    const sorted = students.slice().sort((left, right) => compareManagedStudentsByGradeThenName(left, right, '2026-04-22'))
    expect(sorted.map((student) => student.displayName)).toEqual(['未来', '先輩'])
  })

  it('高3卒業後(翌4/1以降)は退塾(非在籍)として扱う / 在籍中の高3は高3表示', () => {
    const current3rd = createStudent({ birthDate: '2008-05-01' }) // 2026年度は高3(在籍中)
    const graduated = createStudent({ birthDate: '2006-05-01' }) // 高3卒業済み
    const withdrawnAdult = createStudent({ id: 'student-w', birthDate: '2006-05-01', withdrawDate: '2025-03-31' })

    expect(resolveCurrentStudentGradeLabel(current3rd, '2026-04-22')).toBe('高3')
    expect(resolveCurrentStudentGradeLabel(graduated, '2026-04-22')).toBe('退塾')
    expect(resolveCurrentStudentGradeLabel(withdrawnAdult, '2026-04-22')).toBe('退塾')
  })

  // 手動テスト No.148(2026-08-29): 生徒一覧の「学年」昇順ソートが学年ラベルの文字コード比較
  // (中U+4E2D < 小U+5C0F < 高U+9AD8)で「中→小→高」になっていた回帰防止。
  // ソートUIはこの数値キー(学齢順)を使う。ラベル文字列を直接比較するソートに戻すと落ちる。
  it('学年ソートキーは学齢順(小→中→高)の数値で、文字コード順(中→小→高)にならない', () => {
    const referenceDate = '2026-04-22'
    const sho5 = createStudent({ id: 's-sho', birthDate: '2015-05-01' }) // 小5
    const chu3 = createStudent({ id: 's-chu', birthDate: '2011-05-01' }) // 中3
    const ko2 = createStudent({ id: 's-ko', birthDate: '2009-05-01' }) // 高2

    const values = [chu3, sho5, ko2].map((student) => resolveManagedStudentGradeSortValue(student, referenceDate))
    // 数値キーで昇順に並べると 小5 → 中3 → 高2 になる
    const sorted = [chu3, sho5, ko2].slice().sort((a, b) => resolveManagedStudentGradeSortValue(a, referenceDate) - resolveManagedStudentGradeSortValue(b, referenceDate))
    expect(sorted.map((s) => s.id)).toEqual(['s-sho', 's-chu', 's-ko'])
    // 対して学年ラベルの文字列比較は「中→小→高」になる(=旧バグの形。これをソートに使ってはいけない)
    const byLabel = [chu3, sho5, ko2].slice().sort((a, b) => (resolveManagedStudentGradeLabel(a, referenceDate) > resolveManagedStudentGradeLabel(b, referenceDate) ? 1 : -1))
    expect(byLabel.map((s) => s.id)).toEqual(['s-chu', 's-sho', 's-ko'])
    expect(values.every((value) => typeof value === 'number')).toBe(true)
  })

  it('表示名ソートキーは学齢順のゼロ埋め数値+表示名で合成される(学年部分が文字コード順にならない)', () => {
    const referenceDate = '2026-04-22'
    const sho5 = createStudent({ id: 's-sho', displayName: 'たろう', birthDate: '2015-05-01' })
    const chu3 = createStudent({ id: 's-chu', displayName: 'じろう', birthDate: '2011-05-01' })

    expect(buildManagedStudentNameSortValue(sho5, referenceDate)).toBe('005_たろう')
    expect(buildManagedStudentNameSortValue(chu3, referenceDate)).toBe('103_じろう')
    // 文字列ソートでも小5が中3より前に来る(ゼロ埋めで桁が揃うため)
    expect(buildManagedStudentNameSortValue(sho5, referenceDate) < buildManagedStudentNameSortValue(chu3, referenceDate)).toBe(true)
  })
})

describe('formatStudentRosterTabLabel(Issue #94・生徒一覧の切り替えボタンの人数)', () => {
  it('在籍・退塾・0 人のラベルを作る', () => {
    expect(formatStudentRosterTabLabel('active', 123)).toBe('在籍生徒 123人')
    expect(formatStudentRosterTabLabel('withdrawn', 45)).toBe('退塾生徒 45人')
    expect(formatStudentRosterTabLabel('withdrawn', 0)).toBe('退塾生徒 0人')
  })

  it('画面は両ボタンで一覧の行数そのものを渡す(絞り込みでは変わらない合計)', () => {
    const source = readFileSync(fileURLToPath(new URL('./BasicDataScreen.tsx', import.meta.url)), 'utf8')
    expect(source).toContain("{formatStudentRosterTabLabel('active', activeStudentRows.length)}")
    expect(source).toContain("{formatStudentRosterTabLabel('withdrawn', withdrawnStudentRows.length)}")
  })
})
