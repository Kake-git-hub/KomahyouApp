import { describe, expect, it, vi } from 'vitest'
import {
  buildExtendedStudentNamesLine,
  buildPeriodExtensionConfirmText,
  buildStudentPeriodSignatureMap,
  confirmLecturePeriodExtension,
  isStudentEnrolledForLecturePeriod,
  listExtendedSubmittedStudents,
  selectLectureSubmissionRewriteSessionIds,
  selectStudentPeriodChangedSessionIds,
} from './lecturePeriodChange'
import type { SpecialSessionRow } from './specialSessionModel'

// 2027-03-20 時点で: 2011-06-01 生まれ = 中3・2012-06-01 生まれ = 中2(lectureGradePeriods.test.ts と同じ基準)
const BIRTH_MIDDLE3 = '2011-06-01'
const BIRTH_MIDDLE2 = '2012-06-01'

function makeSession(overrides: Partial<SpecialSessionRow> = {}): SpecialSessionRow {
  return {
    id: 'session_spring',
    label: '2027 春期講習',
    startDate: '2027-03-20',
    endDate: '2027-04-07',
    teacherInputs: {},
    studentInputs: {},
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
    ...overrides,
  }
}

function studentInput(countSubmitted: boolean) {
  return { unavailableSlots: [], regularBreakSlots: [], subjectSlots: {}, regularOnly: false, countSubmitted, updatedAt: '2026-12-04T00:00:00.000Z' }
}

const BASE = { startDate: '2027-03-20', endDate: '2027-04-07' }
const INPUTS = {
  s_m3_a: studentInput(true),
  s_m3_b: studentInput(true),
  s_m3_pending: studentInput(false),
  s_m2: studentInput(true),
}
const STUDENTS = [
  { id: 's_m3_a', birthDate: BIRTH_MIDDLE3 },
  { id: 's_m3_b', birthDate: BIRTH_MIDDLE3 },
  { id: 's_m3_pending', birthDate: BIRTH_MIDDLE3 },
  { id: 's_m2', birthDate: BIRTH_MIDDLE2 },
]

function sessionWithMiddle3Until(endDate: string, overrides: Partial<SpecialSessionRow> = {}) {
  return makeSession({
    startDate: '2027-03-20',
    endDate: endDate > BASE.endDate ? endDate : BASE.endDate,
    studentBasePeriod: { ...BASE },
    gradePeriods: [{ grades: ['中3'], startDate: '2027-03-20', endDate }],
    studentInputs: INPUTS,
    ...overrides,
  })
}

describe('期間を伸ばすときの確認 (§A-2-5・INV-07)', () => {
  it('中3 行を 4/14 → 4/21 に伸ばすと、中3 で提出済みの生徒だけ返す(未提出・中2 は返さない)', () => {
    const before = sessionWithMiddle3Until('2027-04-14')
    const after = sessionWithMiddle3Until('2027-04-21')
    const extended = listExtendedSubmittedStudents(before, after, STUDENTS)
    expect(extended.map((entry) => entry.studentId)).toEqual(['s_m3_a', 's_m3_b'])
    expect(extended.every((entry) => entry.grade === '中3' && entry.endDate === '2027-04-21')).toBe(true)
  })

  it('縮めたときは空', () => {
    const before = sessionWithMiddle3Until('2027-04-21')
    const after = sessionWithMiddle3Until('2027-04-14')
    expect(listExtendedSubmittedStudents(before, after, STUDENTS)).toEqual([])
  })

  it('期間を変えない・講習名だけ変えたときは空', () => {
    const before = sessionWithMiddle3Until('2027-04-14')
    expect(listExtendedSubmittedStudents(before, { ...before, label: '春期講習(改)' }, STUDENTS)).toEqual([])
  })

  it('学年の期間を使わない講習でも、終了日を伸ばせば提出済みの生徒を全員返す', () => {
    const before = makeSession({ studentInputs: INPUTS })
    const after = makeSession({ endDate: '2027-04-10', studentInputs: INPUTS })
    expect(listExtendedSubmittedStudents(before, after, STUDENTS).map((entry) => entry.studentId)).toEqual(['s_m3_a', 's_m3_b', 's_m2'])
  })

  it('確認文は「中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。」の形', () => {
    const before = sessionWithMiddle3Until('2027-04-14')
    const after = sessionWithMiddle3Until('2027-04-21')
    const extended = listExtendedSubmittedStudents(before, after, STUDENTS)
    expect(buildPeriodExtensionConfirmText(extended, after)).toBe('中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。')
  })

  it('学年の期間を使わない講習の確認文は学年を付けない', () => {
    const before = makeSession({ studentInputs: INPUTS })
    const after = makeSession({ endDate: '2027-04-10', studentInputs: INPUTS })
    const extended = listExtendedSubmittedStudents(before, after, STUDENTS)
    expect(buildPeriodExtensionConfirmText(extended, after)).toBe('期間を 4/10 まで伸ばします。提出済みの 3 人は、伸ばした日を出られる日として扱います。')
  })

  it('開始日を早めたときも伸ばしたとして扱い、確認文は開始日を示す', () => {
    const before = makeSession({ studentInputs: INPUTS })
    const after = makeSession({ startDate: '2027-03-15', studentInputs: INPUTS })
    const extended = listExtendedSubmittedStudents(before, after, STUDENTS)
    expect(extended).toHaveLength(3)
    expect(buildPeriodExtensionConfirmText(extended, after)).toBe('期間を 3/15 から伸ばします。提出済みの 3 人は、伸ばした日を出られる日として扱います。')
  })

  it('確認の差し込み口: 伸ばした提出済みの生徒がいないときは確認を出さずに保存する', () => {
    const confirm = vi.fn(() => false)
    const before = sessionWithMiddle3Until('2027-04-21')
    const after = sessionWithMiddle3Until('2027-04-14')
    expect(confirmLecturePeriodExtension(before, after, STUDENTS, confirm)).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('確認の差し込み口: 1 人以上なら確認を出し、その答えを返す', () => {
    const before = sessionWithMiddle3Until('2027-04-14')
    const after = sessionWithMiddle3Until('2027-04-21')
    const declined = vi.fn(() => false)
    expect(confirmLecturePeriodExtension(before, after, STUDENTS, declined)).toBe(false)
    expect(declined).toHaveBeenCalledWith('中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。')
    const accepted = vi.fn(() => true)
    expect(confirmLecturePeriodExtension(before, after, STUDENTS, accepted)).toBe(true)
  })
})

describe('伸ばすときの確認に提出済みの生徒の一覧を添える (§A-2-5「人数と一覧を見せる」)', () => {
  const NAMES: Record<string, string> = { s_m3_a: '生徒A', s_m3_b: '生徒B', s_m3_pending: '生徒C', s_m2: '生徒D' }
  const nameOf = (studentId: string) => NAMES[studentId] ?? ''

  it('一覧は期間が伸びる提出済みの生徒の表示名を並べる(未提出・伸びない学年は入れない)', () => {
    const extended = listExtendedSubmittedStudents(sessionWithMiddle3Until('2027-04-14'), sessionWithMiddle3Until('2027-04-21'), STUDENTS)
    expect(buildExtendedStudentNamesLine(extended, nameOf)).toBe('対象: 生徒A、生徒B')
  })

  it('11 人以上なら先頭 10 人＋「ほか N 人」', () => {
    const many = Array.from({ length: 13 }, (_, index) => ({ studentId: `s${index + 1}`, grade: '', startDate: '2027-03-20', endDate: '2027-04-10', startExtended: false, endExtended: true }))
    const line = buildExtendedStudentNamesLine(many, (studentId) => `生徒${studentId.slice(1)}`)
    expect(line).toBe('対象: 生徒1、生徒2、生徒3、生徒4、生徒5、生徒6、生徒7、生徒8、生徒9、生徒10 ほか 3 人')
    const ten = many.slice(0, 10)
    expect(buildExtendedStudentNamesLine(ten, (studentId) => `生徒${studentId.slice(1)}`)).toBe('対象: 生徒1、生徒2、生徒3、生徒4、生徒5、生徒6、生徒7、生徒8、生徒9、生徒10')
  })

  it('表示名が引けない生徒は生徒 ID で出す・空の一覧は空文字', () => {
    const extended = listExtendedSubmittedStudents(sessionWithMiddle3Until('2027-04-14'), sessionWithMiddle3Until('2027-04-21'), STUDENTS)
    expect(buildExtendedStudentNamesLine(extended, (studentId) => (studentId === 's_m3_a' ? '生徒A' : ''))).toBe('対象: 生徒A、s_m3_b')
    expect(buildExtendedStudentNamesLine([], nameOf)).toBe('')
  })

  it('確認の差し込み口に表示名の引き方を渡すと、確認文の下に一覧を添える', () => {
    const confirm = vi.fn(() => true)
    expect(confirmLecturePeriodExtension(sessionWithMiddle3Until('2027-04-14'), sessionWithMiddle3Until('2027-04-21'), STUDENTS, confirm, nameOf)).toBe(true)
    expect(confirm).toHaveBeenCalledWith('中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。\n対象: 生徒A、生徒B')
  })
})

describe('期間の署名と書き直す講習の選択 (§A-2-5)', () => {
  it('初回(previous が null)は空', () => {
    expect(selectStudentPeriodChangedSessionIds(null, [sessionWithMiddle3Until('2027-04-14')])).toEqual([])
  })

  it('署名は行の並び順・行の中の学年の並び順だけ違っても同じ', () => {
    const left = makeSession({
      studentBasePeriod: { ...BASE },
      gradePeriods: [
        { grades: ['中3', '中2'], startDate: '2027-03-20', endDate: '2027-04-14' },
        { grades: ['高3'], startDate: '2027-03-20', endDate: '2027-03-31' },
      ],
    })
    const right = makeSession({
      studentBasePeriod: { ...BASE },
      gradePeriods: [
        { grades: ['高3'], startDate: '2027-03-20', endDate: '2027-03-31' },
        { grades: ['中2', '中3'], startDate: '2027-03-20', endDate: '2027-04-14' },
      ],
    })
    expect(buildStudentPeriodSignatureMap([left]).get(left.id)).toBe(buildStudentPeriodSignatureMap([right]).get(right.id))
    expect(selectStudentPeriodChangedSessionIds(buildStudentPeriodSignatureMap([left]), [right])).toEqual([])
  })

  it('行の期間・標準の期間・全体の期間のどれが変わっても選ぶ(学年の期間を使わない講習も)', () => {
    const plain = makeSession({ id: 'plain' })
    const graded = sessionWithMiddle3Until('2027-04-14', { id: 'graded' })
    const previous = buildStudentPeriodSignatureMap([plain, graded])
    expect(selectStudentPeriodChangedSessionIds(previous, [plain, graded])).toEqual([])
    expect(selectStudentPeriodChangedSessionIds(previous, [{ ...plain, endDate: '2027-04-10' }, graded])).toEqual(['plain'])
    expect(selectStudentPeriodChangedSessionIds(previous, [plain, sessionWithMiddle3Until('2027-04-21', { id: 'graded' })])).toEqual(['graded'])
    expect(selectStudentPeriodChangedSessionIds(previous, [plain, { ...graded, studentBasePeriod: { startDate: '2027-03-20', endDate: '2027-04-05' } }])).toEqual(['graded'])
    // 行を全部消して項目の無い形へ戻したときも選ぶ
    const { studentBasePeriod: _base, gradePeriods: _rows, ...withoutRows } = graded
    void _base
    void _rows
    expect(selectStudentPeriodChangedSessionIds(previous, [plain, withoutRows])).toEqual(['graded'])
  })

  it('講習名・提出内容・日程公開だけの変更では選ばない(書き込み回数を増やさない)', () => {
    const graded = sessionWithMiddle3Until('2027-04-14')
    const previous = buildStudentPeriodSignatureMap([graded])
    expect(selectStudentPeriodChangedSessionIds(previous, [{ ...graded, label: '別名', schedulePublished: true, studentInputs: {} }])).toEqual([])
  })

  it('前回に無い講習(新しく作った・教室を切り替えた)は選ばない', () => {
    const previous = buildStudentPeriodSignatureMap([makeSession({ id: 'old' })])
    expect(selectStudentPeriodChangedSessionIds(previous, [makeSession({ id: 'new' })])).toEqual([])
  })

  it('伸ばしたあと「編集前へ戻す」方向の変更も選ぶ(断ったあとの後追い反映で QR の期間を元へ書き直す)', () => {
    const original = sessionWithMiddle3Until('2027-04-14')
    const extended = sessionWithMiddle3Until('2027-04-21')
    // 編集中のカレンダー操作で講習へ即反映された形を前回とする
    const previous = buildStudentPeriodSignatureMap([extended])
    expect(selectStudentPeriodChangedSessionIds(previous, [original])).toEqual([original.id])
    // 学年の期間を使わない講習でも同じ
    const plainExtended = makeSession({ endDate: '2027-04-10' })
    expect(selectStudentPeriodChangedSessionIds(buildStudentPeriodSignatureMap([plainExtended]), [makeSession()])).toEqual([plainExtended.id])
  })
})

describe('提出用QRを出す生徒の在籍判定はその生徒の期間で見る (§A-2-4)', () => {
  const graded = sessionWithMiddle3Until('2027-04-14')
  it('標準の期間が終わったあとに入塾する中3 は、中3 の期間に入っていれば対象', () => {
    const student = { birthDate: BIRTH_MIDDLE3, entryDate: '2027-04-10', withdrawDate: '' }
    expect(isStudentEnrolledForLecturePeriod(graded, student)).toBe(true)
    expect(isStudentEnrolledForLecturePeriod(graded, { ...student, birthDate: BIRTH_MIDDLE2 })).toBe(false)
  })

  it('学年の期間を使わない講習は今と同じ(入塾日 <= 終了日・退塾日 > 開始日・未定/空は在籍)', () => {
    const plain = makeSession()
    expect(isStudentEnrolledForLecturePeriod(plain, { birthDate: '', entryDate: '2027-04-07', withdrawDate: '' })).toBe(true)
    expect(isStudentEnrolledForLecturePeriod(plain, { birthDate: '', entryDate: '2027-04-08', withdrawDate: '' })).toBe(false)
    expect(isStudentEnrolledForLecturePeriod(plain, { birthDate: '', entryDate: '2026-04-01', withdrawDate: '2027-03-20' })).toBe(false)
    expect(isStudentEnrolledForLecturePeriod(plain, { birthDate: '', entryDate: '2026-04-01', withdrawDate: '2027-03-21' })).toBe(true)
    expect(isStudentEnrolledForLecturePeriod(plain, { birthDate: '', entryDate: '2026-04-01', withdrawDate: '未定' })).toBe(true)
  })
})

describe('発行済みQRを書き直す講習の選択は、開いている教室ごとに前回と比べる (§A-2-5・INV-08)', () => {
  it('同じ教室で期間や日程公開を変えた講習は選ぶ(期間と公開を同時に変えても 1 回)', () => {
    const first = selectLectureSubmissionRewriteSessionIds(null, 'classroom_a', [makeSession()])
    expect(first.sessionIds).toEqual([])
    const changed = selectLectureSubmissionRewriteSessionIds(first.memo, 'classroom_a', [makeSession({ endDate: '2027-04-10', schedulePublished: true })])
    expect(changed.sessionIds).toEqual(['session_spring'])
    const published = selectLectureSubmissionRewriteSessionIds(changed.memo, 'classroom_a', [makeSession({ endDate: '2027-04-10', schedulePublished: false })])
    expect(published.sessionIds).toEqual(['session_spring'])
  })

  it('同じ講習 ID を持つ別の教室へ切り替えただけでは、期間や日程公開が違っても選ばない(初回と同じ扱い)', () => {
    const inA = selectLectureSubmissionRewriteSessionIds(null, 'classroom_a', [makeSession({ schedulePublished: true })])
    const switched = selectLectureSubmissionRewriteSessionIds(inA.memo, 'classroom_dev', [sessionWithMiddle3Until('2027-04-14', { schedulePublished: false })])
    expect(switched.sessionIds).toEqual([])
    // 切り替えたあとの教室で変えた分は選ぶ
    const edited = selectLectureSubmissionRewriteSessionIds(switched.memo, 'classroom_dev', [sessionWithMiddle3Until('2027-04-21', { schedulePublished: false })])
    expect(edited.sessionIds).toEqual(['session_spring'])
  })

  it('教室を開いていない(null)ときから教室を開いたときも選ばない', () => {
    const none = selectLectureSubmissionRewriteSessionIds(null, null, [makeSession()])
    expect(selectLectureSubmissionRewriteSessionIds(none.memo, 'classroom_a', [makeSession({ endDate: '2027-04-10' })]).sessionIds).toEqual([])
  })
})
