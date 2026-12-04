// 提出用QRへ載せる「組まれたコマ」(日程公開・オーナー確定 2026-11-03)。
import { describe, expect, it } from 'vitest'
import { buildSubmissionOccupiedSlotMaps, type SubmissionOccupiedSlotCell } from './submissionOccupiedSlots'

const student = (id: string, lessonType: string, subject: string) => ({ id: `entry-${id}-${lessonType}`, managedStudentId: id, lessonType, subject })

const cells: SubmissionOccupiedSlotCell[] = [
  // 12/24 1限: 講習の生徒だけの机(講師 A)と、通常の生徒だけの机(講師 B)。
  { dateKey: '2026-12-24', slotNumber: 1, desks: [
    { teacher: '講師A', lesson: { studentSlots: [student('s001', 'special', '数'), student('s002', 'special', '英')] } },
    { teacher: '講師B', lesson: { studentSlots: [student('s003', 'regular', '英'), null] } },
  ] },
  // 12/24 2限: 講習と振替が同じ机(講師 A)。1 人目が講習。
  { dateKey: '2026-12-24', slotNumber: 2, desks: [
    { teacher: '講師A', lesson: { studentSlots: [student('s001', 'special', '国'), student('s004', 'makeup', '数')] } },
    { teacher: '名簿にない講師', lesson: { studentSlots: [student('s005', 'extra', '理'), null] } },
    { teacher: '講師B' },
  ] },
]
const teacherIds: Record<string, string> = { 講師A: 't001', 講師B: 't002' }
const resolveTeacherId = (name: string) => teacherIds[name] ?? null
const toObject = (map: Map<string, Record<string, string>>) => Object.fromEntries(map)

describe('buildSubmissionOccupiedSlotMaps', () => {
  it('公開(includeLectureLessons=true)は切り出し前と同じ: 生徒は種別1文字+科目、講師は机の1人目の種別', () => {
    const { studentOccupiedMap, teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({ cells, resolveTeacherId, includeLectureLessons: true })
    expect(toObject(studentOccupiedMap)).toEqual({
      s001: { '2026-12-24_1': '講数', '2026-12-24_2': '講国' },
      s002: { '2026-12-24_1': '講英' },
      s003: { '2026-12-24_1': '通英' },
      s004: { '2026-12-24_2': '振数' },
      s005: { '2026-12-24_2': '増理' },
    })
    expect(toObject(teacherOccupiedMap)).toEqual({
      t001: { '2026-12-24_1': '講習', '2026-12-24_2': '講習' },
      t002: { '2026-12-24_1': '通常' },
    })
  })

  it('非公開(includeLectureLessons=false)は講習コマを載せない。通常・振替・増コマは残す', () => {
    const { studentOccupiedMap, teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({ cells, resolveTeacherId, includeLectureLessons: false })
    expect(toObject(studentOccupiedMap)).toEqual({
      s003: { '2026-12-24_1': '通英' },
      s004: { '2026-12-24_2': '振数' },
      s005: { '2026-12-24_2': '増理' },
    })
    // 講習の生徒しかいない机(12/24 1限 講師A)は載せない。講習と振替の机は振替でラベルを付ける。
    expect(toObject(teacherOccupiedMap)).toEqual({
      t001: { '2026-12-24_2': '振替' },
      t002: { '2026-12-24_1': '通常' },
    })
    expect(JSON.stringify(toObject(studentOccupiedMap))).not.toContain('講')
  })

  describe('生徒1が休みで生徒2が授業を受ける机(講師ラベルは席順で最初にいる生徒)', () => {
    const deskCells = (slots: SubmissionOccupiedSlotCell['desks'][number]['lesson']): SubmissionOccupiedSlotCell[] => [
      { dateKey: '2026-12-26', slotNumber: 1, desks: [{ teacher: '講師A', lesson: slots }] },
    ]
    it.each([
      ['makeup', '振替'],
      ['regular', '通常'],
    ])('生徒1=null・生徒2=%s → 講師ラベル %s(公開・非公開とも)', (lessonType, label) => {
      for (const includeLectureLessons of [true, false]) {
        const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
          cells: deskCells({ studentSlots: [null, student('s002', lessonType, '英')] }), resolveTeacherId, includeLectureLessons,
        })
        expect(toObject(teacherOccupiedMap)).toEqual({ t001: { '2026-12-26_1': label } })
      }
    })
    it('生徒1がいる机は従来どおり生徒1の種別', () => {
      const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
        cells: deskCells({ studentSlots: [student('s001', 'regular', '英'), student('s002', 'makeup', '数')] }), resolveTeacherId, includeLectureLessons: true,
      })
      expect(toObject(teacherOccupiedMap)).toEqual({ t001: { '2026-12-26_1': '通常' } })
    })
    it('両席 null の机は載せない', () => {
      const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
        cells: deskCells({ studentSlots: [null, null] }), resolveTeacherId, includeLectureLessons: true,
      })
      expect(toObject(teacherOccupiedMap)).toEqual({})
    })
    it('メモだけの机(生徒なし)は載せない(オーナー確定・今の仕様)', () => {
      const memoOnly = { studentSlots: [null, null], memoSlots: [{ text: 'メモ' }] } as unknown as NonNullable<SubmissionOccupiedSlotCell['desks'][number]['lesson']>
      const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
        cells: deskCells(memoOnly), resolveTeacherId, includeLectureLessons: true,
      })
      expect(toObject(teacherOccupiedMap)).toEqual({})
    })
    it('机にメモだけある(授業なし)机は載せない(本番の形: memoSlots は机に付き lesson は無い)', () => {
      const memoDesk = { teacher: '講師A', memoSlots: [null, '手打ちの生徒'] } as unknown as SubmissionOccupiedSlotCell['desks'][number]
      const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({
        cells: [{ dateKey: '2026-12-26', slotNumber: 1, desks: [memoDesk] }], resolveTeacherId, includeLectureLessons: true,
      })
      expect(toObject(teacherOccupiedMap)).toEqual({})
    })
    it('生徒1=null・生徒2=講習 → 公開は「講習」、非公開は載せない', () => {
      const lesson = { studentSlots: [null, student('s002', 'special', '数')] }
      expect(toObject(buildSubmissionOccupiedSlotMaps({ cells: deskCells(lesson), resolveTeacherId, includeLectureLessons: true }).teacherOccupiedMap))
        .toEqual({ t001: { '2026-12-26_1': '講習' } })
      expect(toObject(buildSubmissionOccupiedSlotMaps({ cells: deskCells(lesson), resolveTeacherId, includeLectureLessons: false }).teacherOccupiedMap))
        .toEqual({})
    })
  })

  // 講習ごとの公開(2026-12-04): 公開中の講習 B の期間に置いた、非公開の講習 A のコマを載せない
  // (保護者QR の isLectureEntrySessionPublished と同じ「コマ自身の講習も公開のときだけ」)。
  describe('コマ自身の講習の公開(isLectureSessionPublished)', () => {
    const lectureOf = (id: string, sessionId: string | undefined, subject: string) => ({ ...student(id, 'special', subject), specialSessionId: sessionId })
    const published: Record<string, boolean> = { 'session-a': false, 'session-b': true }
    const isLectureSessionPublished = (sessionId: string | undefined) => (sessionId ? published[sessionId] ?? true : true)
    const crossCells: SubmissionOccupiedSlotCell[] = [
      { dateKey: '2026-12-27', slotNumber: 1, desks: [
        // A の講習だけの机(講師A)
        { teacher: '講師A', lesson: { studentSlots: [lectureOf('s001', 'session-a', '数'), null] } },
        // A の講習と振替の机(講師B)
        { teacher: '講師B', lesson: { studentSlots: [lectureOf('s002', 'session-a', '英'), student('s003', 'makeup', '国')] } },
      ] },
      { dateKey: '2026-12-27', slotNumber: 2, desks: [
        // B の講習の机(講師A)と、ID の無い古い講習コマ(講師B)
        { teacher: '講師A', lesson: { studentSlots: [lectureOf('s001', 'session-b', '理'), null] } },
        { teacher: '講師B', lesson: { studentSlots: [lectureOf('s004', undefined, '社'), null] } },
      ] },
    ]

    it('(a) コールバック無しは今と同じ(講習の公開フラグだけで決める)', () => {
      const withoutCallback = buildSubmissionOccupiedSlotMaps({ cells, resolveTeacherId, includeLectureLessons: true })
      const withAllPublished = buildSubmissionOccupiedSlotMaps({ cells, resolveTeacherId, includeLectureLessons: true, isLectureSessionPublished: () => true })
      expect(toObject(withAllPublished.studentOccupiedMap)).toEqual(toObject(withoutCallback.studentOccupiedMap))
      expect(toObject(withAllPublished.teacherOccupiedMap)).toEqual(toObject(withoutCallback.teacherOccupiedMap))
      const crossWithout = buildSubmissionOccupiedSlotMaps({ cells: crossCells, resolveTeacherId, includeLectureLessons: true })
      expect(crossWithout.studentOccupiedMap.get('s001')).toEqual({ '2026-12-27_1': '講数', '2026-12-27_2': '講理' })
    })

    it('(b) B 公開・A 非公開: A のコマは生徒側に載らない。B と ID 無しのコマは載る', () => {
      const { studentOccupiedMap } = buildSubmissionOccupiedSlotMaps({ cells: crossCells, resolveTeacherId, includeLectureLessons: true, isLectureSessionPublished })
      expect(toObject(studentOccupiedMap)).toEqual({
        s001: { '2026-12-27_2': '講理' },
        s003: { '2026-12-27_1': '振国' },
        s004: { '2026-12-27_2': '講社' },
      })
    })

    it('(c) 講師側: A の生徒しかいない机は載らず、ほかの種別の生徒がいればその種別', () => {
      const { teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({ cells: crossCells, resolveTeacherId, includeLectureLessons: true, isLectureSessionPublished })
      expect(toObject(teacherOccupiedMap)).toEqual({
        t001: { '2026-12-27_2': '講習' },
        t002: { '2026-12-27_1': '振替', '2026-12-27_2': '講習' },
      })
    })

    it('(d) specialSessionId の無い講習コマは includeLectureLessons だけで決める', () => {
      const idless: SubmissionOccupiedSlotCell[] = [{ dateKey: '2026-12-28', slotNumber: 1, desks: [
        { teacher: '講師A', lesson: { studentSlots: [lectureOf('s004', undefined, '社'), null] } },
      ] }]
      const shown = buildSubmissionOccupiedSlotMaps({ cells: idless, resolveTeacherId, includeLectureLessons: true, isLectureSessionPublished })
      expect(toObject(shown.studentOccupiedMap)).toEqual({ s004: { '2026-12-28_1': '講社' } })
      expect(toObject(shown.teacherOccupiedMap)).toEqual({ t001: { '2026-12-28_1': '講習' } })
      const hidden = buildSubmissionOccupiedSlotMaps({ cells: idless, resolveTeacherId, includeLectureLessons: false, isLectureSessionPublished })
      expect(toObject(hidden.studentOccupiedMap)).toEqual({})
      expect(toObject(hidden.teacherOccupiedMap)).toEqual({})
    })
  })

  it('同じコマに 2 つあれば先勝ち(切り出し前と同じ)', () => {
    const doubled: SubmissionOccupiedSlotCell[] = [{ dateKey: '2026-12-25', slotNumber: 3, desks: [
      { teacher: '講師A', lesson: { studentSlots: [student('s001', 'regular', '英'), null] } },
      { teacher: '講師A', lesson: { studentSlots: [student('s001', 'makeup', '数'), null] } },
    ] }]
    const { studentOccupiedMap, teacherOccupiedMap } = buildSubmissionOccupiedSlotMaps({ cells: doubled, resolveTeacherId, includeLectureLessons: true })
    expect(studentOccupiedMap.get('s001')).toEqual({ '2026-12-25_3': '通英' })
    expect(teacherOccupiedMap.get('t001')).toEqual({ '2026-12-25_3': '通常' })
  })
})
