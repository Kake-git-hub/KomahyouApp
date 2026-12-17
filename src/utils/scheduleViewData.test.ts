// 対話用日程表(別タブ・生成HTML)の表示算出(scheduleViewData)の回帰防止テスト。
// 埋め込みJS(生成HTML)と同じ入力(SchedulePayload)から同じ表示データが出ることを代表ケースで固定する
// (docs/handoff-popup-sync-and-dnd.md §6 Phase 0)。
import { describe, expect, it, vi } from 'vitest'
import type { SchedulePayload, SerializedCell, SerializedStudent, SerializedStudentEntry, SerializedStudentStatusEntry, SerializedTeacher } from './scheduleHtml'
import {
  buildCountRows,
  buildDateHeaders,
  buildStudentSheetViewModel,
  buildTeacherSheetViewModel,
  collectStudentMakeupRows,
  getVisibleStudents,
  getVisibleTeachers,
  hasCountMismatch,
  isStudentVisibleInRange,
  isVisibleInRange,
  resolveDefaultPersonId,
} from './scheduleViewData'
import { getJstTodayDateKey } from './jstDate'
import { resolveDeletedStudentCountAccounting } from '../components/schedule-board/ScheduleBoardScreen'

const TODAY = '2026-07-08'

function makeStudent(overrides: Partial<SerializedStudent> = {}): SerializedStudent {
  return {
    id: 'stu-1',
    name: '山田太',
    fullName: '山田 太郎',
    currentGradeLabel: '中2',
    currentGradeOrder: 102,
    birthDate: '2012-05-10',
    entryDate: '2025-04-01',
    withdrawDate: '',
    ...overrides,
  }
}

function makeTeacher(overrides: Partial<SerializedTeacher> = {}): SerializedTeacher {
  return {
    id: 'tea-1',
    name: '佐藤',
    fullName: '佐藤 花子',
    entryDate: '2024-04-01',
    withdrawDate: '',
    subjects: ['英中3'],
    ...overrides,
  }
}

function makeLessonStudent(overrides: Partial<SerializedStudentEntry> = {}): SerializedStudentEntry {
  return {
    id: 'entry-1',
    linkedStudentId: 'stu-1',
    name: '山田太',
    grade: '中2',
    subject: '英',
    lessonType: 'regular',
    teacherType: 'normal',
    manualAdded: false,
    ...overrides,
  }
}

function makeStatusEntry(overrides: Partial<SerializedStudentStatusEntry> = {}): SerializedStudentStatusEntry {
  return {
    id: 'status-1',
    linkedStudentId: 'stu-1',
    name: '山田太',
    grade: '中2',
    subject: '英',
    lessonType: 'regular',
    teacherType: 'normal',
    teacherName: '佐藤',
    recordedAt: '2026-07-01T00:00:00.000Z',
    status: 'attended',
    ...overrides,
  }
}

function makeCell(dateKey: string, slotNumber: number, desks: SerializedCell['desks'], isOpenDay = true): SerializedCell {
  return {
    dateKey,
    dateLabel: `${Number(dateKey.split('-')[1])}/${Number(dateKey.split('-')[2])}`,
    dayLabel: '月',
    slotNumber,
    slotLabel: `${slotNumber}限`,
    timeLabel: '16:20-17:50',
    isOpenDay,
    desks,
  }
}

function makePayload(overrides: Partial<SchedulePayload> = {}): SchedulePayload {
  return {
    titleLabel: 'テスト',
    classroomName: 'テスト教室',
    defaultStartDate: '2026-07-06',
    defaultEndDate: '2026-07-12',
    defaultPeriodValue: '',
    defaultPersonId: '',
    availableStartDate: '2026-07-06',
    availableEndDate: '2026-07-12',
    availability: { closedWeekdays: [], holidayDates: [], forceOpenDates: [] },
    periodBands: [],
    students: [makeStudent()],
    teachers: [],
    cells: [],
    scheduleNotes: {},
    expectedRegularOccurrences: [],
    countAdjustments: [],
    outstandingAbsences: [],
    specialSessions: [],
    groupClassEntries: {},
    classroomStorageKey: 'test',
    showSubmittedQr: true,
    optionFieldEnabled: false,
    ...overrides,
  }
}

const vmOptions = { startDate: '2026-07-06', endDate: '2026-07-12', studentId: 'stu-1', todayKey: TODAY }

describe('scheduleViewData: 生徒シートの表示算出', () => {
  it('通常/振替/講習カードと出欠カードを生成HTMLと同じ規則で組み立てる', () => {
    const payload = makePayload({
      cells: [
        makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
        makeCell('2026-07-07', 2, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ id: 'entry-2', lessonType: 'special', subject: '数', noteSuffix: '60' } as Partial<SerializedStudentEntry> & { noteSuffix: string })] } }]),
        makeCell('2026-07-08', 3, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent-no-makeup', linkedDestinationDateKey: '2026-07-20', linkedDestinationSlotNumber: 5 })] }]),
      ],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)
    expect(vm).not.toBeNull()
    const row1 = vm!.rows.find((row) => row.slotNumber === 1)!
    const mondayCell = row1.cells.find((cell) => cell.dateKey === '2026-07-06')!
    expect(mondayCell.cards).toMatchObject([{ main: '英', sub: '通常', entryId: 'entry-1', draggable: true }])
    expect(mondayCell.title).toBe('英 / 通常 / 佐藤')

    const row2 = vm!.rows.find((row) => row.slotNumber === 2)!
    const lectureCell = row2.cells.find((cell) => cell.dateKey === '2026-07-07')!
    // 講習は科目に授業時間(60/45)を併記する(90は付けない)
    expect(lectureCell.cards).toMatchObject([{ main: '数60', sub: '講習', entryId: 'entry-2', draggable: true }])

    const row3 = vm!.rows.find((row) => row.slotNumber === 3)!
    const statusCell = row3.cells.find((cell) => cell.dateKey === '2026-07-08')!
    // 振無休 + 振替先(リンク先)の月日を主表示に出す
    // 出欠ステータス由来のカードは掴めない(draggable なし・日程表コマ組み §C-1)
    expect(statusCell.cards).toEqual([{ main: '振無休 7月20日', sub: '英 / 通常' }])
  })

  it('振替欄はコンパクト表記(年・曜日を省く)で、休み扱いの振替は載せない', () => {
    const payload = makePayload({
      cells: [
        makeCell('2026-07-10', 5, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ lessonType: 'makeup', makeupSourceLabel: '2026/4/1(水) 1限' })] } }]),
        makeCell('2026-07-11', 2, [{ teacher: '佐藤', statuses: [makeStatusEntry({ id: 'status-2', lessonType: 'makeup', makeupSourceLabel: '2026/4/2(木) 2限', status: 'absent' })] }]),
      ],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    expect(vm.makeupNotes).toEqual(['英 4/1 1限 → 7/10 5限'])
  })

  it('欠席欄は日時/講師/種別/科目で組み、振無休と振替先を追記する', () => {
    const payload = makePayload({
      cells: [
        makeCell('2026-07-06', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent' })] }]),
        makeCell('2026-07-07', 2, [{ teacher: '佐藤', statuses: [makeStatusEntry({ id: 'status-2', status: 'absent-no-makeup', linkedDestinationDateKey: '2026-07-21', linkedDestinationSlotNumber: 3 })] }]),
      ],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    expect(vm.absenceNotes[0]).toBe('7/6(月)1限 / 佐藤 / 通常 / 英')
    expect(vm.absenceNotes[1]).toBe('7/7(火)2限 / 佐藤 / 通常 / 英 (振無休) → 7/21(火)3限')
  })

  it('回数表: 欠席は数えず、希望数は補正(countAdjustments)を反映し、不一致で警告フラグ', () => {
    const payload = makePayload({
      cells: [
        makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
        makeCell('2026-07-07', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent' })] }]),
      ],
      expectedRegularOccurrences: [
        { linkedStudentId: 'stu-1', subject: '英', dateKey: '2026-07-06' },
        { linkedStudentId: 'stu-1', subject: '英', dateKey: '2026-07-07' },
      ],
      countAdjustments: [
        { studentKey: 'stu-1', subject: '英', countKind: 'regular', dateKey: '2026-07-07', delta: 1 },
      ],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    // 実績=1(欠席は数えない)、予定=2(テンプレ由来)+補正1=3
    expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 3 }])
    expect(vm.regularCountMismatch).toBe(true)
  })

  it('講習回数表: 実配置の授業時間(60分)を科目名に併記し、希望登録(QR)の希望数と比較する', () => {
    const payload = makePayload({
      cells: [
        makeCell('2026-07-06', 2, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ lessonType: 'special', subject: '数', noteSuffix: '60' } as Partial<SerializedStudentEntry> & { noteSuffix: string })] } }]),
      ],
      specialSessions: [{
        id: 'session-1',
        label: '夏期講習',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        teacherInputs: {},
        studentInputs: {
          'stu-1': { unavailableSlots: [], subjectSlots: { 数: 2 }, subjectDurations: { 数: 60 }, regularOnly: false, countSubmitted: true },
        },
      }],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    const mathRow = vm.lectureCountRows.find((row) => row.label.startsWith('数'))!
    expect(mathRow).toEqual({ label: '数60分', count: 1, desired: 2 })
    expect(vm.lectureCountMismatch).toBe(true)
  })

  // ★回帰防止(INV-05・v1.5.468): 在庫由来(session)講習を1コマ削除したとき、希望数は **1 だけ** 減る。
  // 削除会計 resolveDeletedStudentCountAccounting の結果をそのまま日程表へ流し、症状
  // （1減るはずが2減る＝提出データと表示調整の両方が引かれる）を実数値で固定する。
  // ⚠️ 希望3→残2 のシナリオにしてあるのは意図的。希望1→残0 だと applyCountAdjustments の
  //   0クランプで行ごと消え「希望=実績」に化けて二重減算が**素通りする**（実測で確認）。
  //   残数が正のままになる規模でないと症状を捕まえられない。
  it('在庫由来の講習を1コマ削除しても希望数は1しか減らない（実績2/希望2・警告なし）', () => {
    const deletedLecture = {
      managedStudentId: 'stu-1',
      name: '山田太',
      subject: '数' as const,
      lessonType: 'special' as const,
      specialStockSource: 'session' as const,
    }
    // 削除前は 希望3・盤面3コマ。1コマ削除した後の状態を会計の戻り値どおりに組み立てる。
    const accounting = resolveDeletedStudentCountAccounting([], deletedLecture, '2026-07-07')
    const subjectSlotsAfterDelete = accounting.decrementSubjectSlots ? 2 : 3

    const payload = makePayload({
      cells: [
        makeCell('2026-07-06', 2, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ lessonType: 'special', subject: '数' })] } }]),
        makeCell('2026-07-08', 2, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ id: 'entry-2', lessonType: 'special', subject: '数' })] } }]),
      ],
      countAdjustments: accounting.nextAdjustments,
      specialSessions: [{
        id: 'session-1',
        label: '夏期講習',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        teacherInputs: {},
        studentInputs: {
          'stu-1': { unavailableSlots: [], subjectSlots: { 数: subjectSlotsAfterDelete }, regularOnly: false, countSubmitted: true },
        },
      }],
    })

    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    const mathRow = vm.lectureCountRows.find((row) => row.label.startsWith('数'))!
    expect(mathRow).toEqual({ label: '数', count: 2, desired: 2 })
    expect(vm.lectureCountMismatch).toBe(false)
  })

  // ============================================================================
  // 【移行中・INV-05】盤面ベースの予定数（オーナー確定 2026-08-05・開発用教室から段階導入）
  // 予定数 ＝ その期間の実績 ＋ その期間の未振替の休み。テンプレ由来と表示調整は使わない。
  // ============================================================================
  describe('盤面ベースの予定数', () => {
    const boardBasedPayload = (overrides: Partial<SchedulePayload> = {}) => makePayload({
      boardBasedPlannedCountEnabled: true,
      // 旧方式のデータをあえて残す。新方式ではこれらを読み捨てるのが正しい。
      expectedRegularOccurrences: [
        { linkedStudentId: 'stu-1', subject: '英', dateKey: '2026-07-06' },
        { linkedStudentId: 'stu-1', subject: '英', dateKey: '2026-07-07' },
        { linkedStudentId: 'stu-1', subject: '英', dateKey: '2026-07-08' },
      ],
      countAdjustments: [
        { studentKey: 'stu-1', subject: '英', countKind: 'regular', dateKey: '2026-07-07', delta: -1 },
      ],
      ...overrides,
    })

    it('出欠記録が無ければ実績と一致し警告が出ない（テンプレ由来も表示調整も読み捨てる）', () => {
      const payload = boardBasedPayload({
        cells: [
          makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
        ],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 1 }])
      expect(vm.regularCountMismatch).toBe(false)
    })

    it('休んで振替がまだなら、その分だけ予定数が多い（警告あり）', () => {
      const payload = boardBasedPayload({
        cells: [
          makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
          makeCell('2026-07-07', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent' })] }]),
        ],
        outstandingAbsences: [{ studentKey: 'stu-1', subject: '英', dateKey: '2026-07-07' }],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 2 }])
      expect(vm.regularCountMismatch).toBe(true)
    })

    // ★オーナー確定の芯。振替を表示期間外へ置くと未振替から消えるので、元の期間の予定数からも減る。
    it('振替を表示期間外へ置くと、元の期間の予定数からも減って警告が消える', () => {
      const payload = boardBasedPayload({
        cells: [
          makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
          makeCell('2026-07-07', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent' })] }]),
        ],
        // 8月へ振替を置いた＝未振替一覧から消える（盤面全体で消化済みのため空）
        outstandingAbsences: [],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 1 }])
      expect(vm.regularCountMismatch).toBe(false)
    })

    it('未振替の休みは表示期間で絞る（期間外の休みは予定数に足さない）', () => {
      const payload = boardBasedPayload({
        cells: [makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }])],
        outstandingAbsences: [{ studentKey: 'stu-1', subject: '英', dateKey: '2026-06-01' }],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 1 }])
    })

    it('無効な教室では従来どおりテンプレ由来＋表示調整で出す（旧方式が生きている）', () => {
      const payload = boardBasedPayload({
        boardBasedPlannedCountEnabled: false,
        cells: [makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }])],
        outstandingAbsences: [{ studentKey: 'stu-1', subject: '英', dateKey: '2026-07-07' }],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      // テンプレ3回 − 表示調整1 = 2（未振替の休みは無視される）
      expect(vm.regularCountRows).toEqual([{ label: '英', count: 1, desired: 2 }])
    })

    it('講習の希望数は新方式でも提出データのまま（通常側の変更に巻き込まれない）', () => {
      const payload = boardBasedPayload({
        cells: [
          makeCell('2026-07-06', 2, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent({ lessonType: 'special', subject: '数' })] } }]),
        ],
        specialSessions: [{
          id: 'session-1',
          label: '夏期講習',
          startDate: '2026-07-01',
          endDate: '2026-07-31',
          teacherInputs: {},
          studentInputs: {
            'stu-1': { unavailableSlots: [], subjectSlots: { 数: 2 }, regularOnly: false, countSubmitted: true },
          },
        }],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      const mathRow = vm.lectureCountRows.find((row) => row.label.startsWith('数'))!
      expect(mathRow).toEqual({ label: '数', count: 1, desired: 2 })
      expect(vm.lectureCountMismatch).toBe(true)
    })
  })

  it('不可時間(QR提出)のコマは is-unavailable になる', () => {
    const payload = makePayload({
      cells: [makeCell('2026-07-06', 1, [])],
      specialSessions: [{
        id: 'session-1',
        label: '夏期講習',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        teacherInputs: {},
        studentInputs: {
          'stu-1': { unavailableSlots: ['2026-07-06_1'], subjectSlots: {}, regularOnly: false, countSubmitted: false },
        },
      }],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    const cell = vm.rows.find((row) => row.slotNumber === 1)!.cells.find((c) => c.dateKey === '2026-07-06')!
    expect(cell.isUnavailable).toBe(true)
  })

  it('集団授業(中3): 登録後は参加者のみ表示し欠席を（欠）で示し、講習回数に集理/集社を注入する', () => {
    const student = makeStudent({ currentGradeLabel: '中3', currentGradeOrder: 103 })
    const payload = makePayload({
      students: [student],
      cells: [makeCell('2026-07-06', 1, [])],
      groupClassEntries: {
        '2026-07-06_1': { dateKey: '2026-07-06', band: 1, subject: '集団理科', teacherName: '佐藤', addedStudentIds: [], absentStudentIds: [] },
        '2026-07-07_1': { dateKey: '2026-07-07', band: 1, subject: '集団理科', teacherName: '佐藤', addedStudentIds: [], absentStudentIds: ['stu-1'] },
      },
      specialSessions: [{
        id: 'session-1',
        label: '夏期講習',
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        teacherInputs: {},
        studentInputs: {
          'stu-1': { unavailableSlots: [], subjectSlots: {}, regularOnly: false, countSubmitted: true, groupClassParticipation: { 集団理科: true } },
        },
      }],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    const band1 = vm.groupRows.find((row) => row.band === '1')!
    expect(band1.cells[0]).toMatchObject({ label: '集理', state: 'normal' })
    expect(band1.cells[1]).toMatchObject({ label: '集理（欠）', state: 'absent' })
    const groupCount = vm.lectureCountRows.find((row) => row.label === '集理')!
    // 希望=期間内の名簿掲載コマ数(2)、実績=出席数(1)
    expect(groupCount).toEqual({ label: '集理', count: 1, desired: 2 })
  })

  it('QR: 提出済みで showSubmittedQr=false ならバッジのみ、未提出はトークンから解決する', () => {
    const submitted = buildStudentSheetViewModel(
      makePayload({ students: [makeStudent({ submissionSubmitted: true, submissionToken: 'token-1' })], showSubmittedQr: false }),
      { ...vmOptions, resolveQrSvg: () => '<svg>QR</svg>' },
    )!
    expect(submitted.qr).toEqual({ svg: '', submitted: true })

    const unsubmitted = buildStudentSheetViewModel(
      makePayload({ students: [makeStudent({ submissionToken: 'token-1' })] }),
      { ...vmOptions, resolveQrSvg: () => '<svg>QR</svg>' },
    )!
    expect(unsubmitted.qr).toEqual({ svg: '<svg>QR</svg>', submitted: false })
  })

  it('休日判定: 定休曜日・休校日・強制開校日と cells の isOpenDay フォールバックを併用する', () => {
    const payload = makePayload({
      availability: { closedWeekdays: [0], holidayDates: ['2026-07-07'], forceOpenDates: ['2026-07-12'] },
      cells: [makeCell('2026-07-08', 1, [], false)],
    })
    const headers = buildDateHeaders(payload, '2026-07-06', '2026-07-12')
    const byDate = new Map(headers.map((header) => [header.dateKey, header]))
    expect(byDate.get('2026-07-07')!.isOpenDay).toBe(false) // 休校日
    expect(byDate.get('2026-07-08')!.isOpenDay).toBe(false) // cells の isOpenDay=false を優先
    expect(byDate.get('2026-07-12')!.isOpenDay).toBe(true)  // 日曜(定休)だが強制開校
  })
})

describe('scheduleViewData: 講師シートの表示算出', () => {
  function makeTeacherPayload(overrides: Partial<SchedulePayload> = {}): SchedulePayload {
    return makePayload({
      students: [],
      teachers: [makeTeacher()],
      ...overrides,
    })
  }

  it('teacherId と講師名キーの両方で拾い、同一コマは重複させない(給与カウントも一致)', () => {
    const attended90 = makeStatusEntry({ status: 'attended' })
    const payload = makeTeacherPayload({
      cells: [
        makeCell('2026-07-06', 1, [{ teacher: '佐藤', teacherId: 'tea-1', statuses: [attended90] }]),
      ],
    })
    const vm = buildTeacherSheetViewModel(payload, { startDate: '2026-07-06', endDate: '2026-07-12', teacherId: 'tea-1', todayKey: TODAY })!
    const cell = vm.rows.find((row) => row.slotNumber === 1)!.cells.find((c) => c.dateKey === '2026-07-06')!
    expect(cell.people).toHaveLength(1)
    expect(cell.people[0]).toMatchObject({ name: '山田太', meta: '英 通 出席' })
    // 1名出席・中学以下・90分 → A90 が1コマ、出勤1日
    expect(vm.salary.rows).toEqual([{ cat: 'A90', label: 'A90 (1名/中学以下/90分)', count: 1 }])
    expect(vm.salary.attendanceDays).toBe(1)
  })

  it('給与: 2名出席は授業時間ペア、高校生を含むと C/D 側に数える', () => {
    const payload = makeTeacherPayload({
      cells: [
        makeCell('2026-07-06', 1, [{
          teacher: '佐藤', teacherId: 'tea-1',
          statuses: [
            makeStatusEntry({ id: 's1', status: 'attended', noteSuffix: '60' }),
            makeStatusEntry({ id: 's2', name: '高橋', grade: '高2', status: 'attended' }),
          ],
        }]),
      ],
    })
    const vm = buildTeacherSheetViewModel(payload, { startDate: '2026-07-06', endDate: '2026-07-12', teacherId: 'tea-1', todayKey: TODAY })!
    expect(vm.salary.rows).toEqual([{ cat: 'D90-60', label: 'D 90-60 (2名/高校以上/90+60分)', count: 1 }])
  })

  it('講師の回数表は欠席(absent)のみ除外する(振無休は数える)', () => {
    const payload = makeTeacherPayload({
      cells: [
        makeCell('2026-07-06', 1, [{
          teacher: '佐藤', teacherId: 'tea-1',
          statuses: [
            makeStatusEntry({ id: 's1', status: 'absent' }),
            makeStatusEntry({ id: 's2', status: 'absent-no-makeup', subject: '数' }),
          ],
        }]),
      ],
    })
    const vm = buildTeacherSheetViewModel(payload, { startDate: '2026-07-06', endDate: '2026-07-12', teacherId: 'tea-1', todayKey: TODAY })!
    expect(vm.regularCountRows).toEqual([{ label: '数', count: 1, desired: 1 }])
  })
})

describe('scheduleViewData: 共通ヘルパ', () => {
  it('buildCountRows は科目順(SUBJECT_SORT_ORDER)で並べ、hideZeroZero で0/0行を隠す', () => {
    const rows = buildCountRows({ 国: 1, 英: 2 }, { 数: 1 }, ['理'], { hideZeroZero: true })
    expect(rows.map((row) => row.label)).toEqual(['英', '数', '国'])
    expect(hasCountMismatch({ 英: 2 }, { 英: 2 })).toBe(false)
    expect(hasCountMismatch({ 英: 2 }, { 英: 3 })).toBe(true)
  })

  it('resolveDefaultPersonId は 指定id → defaultPersonId → 配置あり → 先頭 の順で決める', () => {
    const stu2 = makeStudent({ id: 'stu-2', name: '鈴木', fullName: '鈴木 一', currentGradeOrder: 101 })
    const payload = makePayload({
      students: [makeStudent(), stu2],
      cells: [makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }])],
    })
    expect(resolveDefaultPersonId(payload, 'student', '2026-07-06', '2026-07-12', 'stu-2', TODAY)).toBe('stu-2')
    // 指定なし → 配置のある stu-1 を優先(50音順先頭の stu-2 ではなく)
    expect(resolveDefaultPersonId(payload, 'student', '2026-07-06', '2026-07-12', '', TODAY)).toBe('stu-1')
  })
})

// 確認リスト v1.5.527 b-2(2026-09-15): 生徒の退塾日は「その日から非在籍」。日程表の生徒一覧も退塾日当日から出さない。
// 講師の退職日は変えない(当日在籍)。scheduleHtml.ts の埋め込み isStudentVisibleInRange と対。
describe('日程表の表示対象: 生徒は退塾日当日から外す・講師は当日在籍のまま', () => {
  it('isStudentVisibleInRange: 今日との比較 前日=表示/当日=非表示/翌日以降=非表示', () => {
    const student = { entryDate: '2025-04-01', withdrawDate: TODAY }
    expect(isStudentVisibleInRange(student, '2026-07-01', '2026-07-31', '2026-07-07')).toBe(true)
    expect(isStudentVisibleInRange(student, '2026-07-01', '2026-07-31', TODAY)).toBe(false)
    expect(isStudentVisibleInRange(student, '2026-07-01', '2026-07-31', '2026-07-09')).toBe(false)
  })

  it('isStudentVisibleInRange: 表示範囲の開始日が退塾日以降なら範囲外(退塾日の前日までが在籍)', () => {
    const student = { entryDate: '2025-04-01', withdrawDate: '2026-08-10' }
    expect(isStudentVisibleInRange(student, '2026-08-09', '2026-08-15', TODAY)).toBe(true)
    expect(isStudentVisibleInRange(student, '2026-08-10', '2026-08-15', TODAY)).toBe(false)
    expect(isStudentVisibleInRange({ entryDate: '2025-04-01', withdrawDate: '未定' }, '2026-08-10', '2026-08-15', TODAY)).toBe(true)
  })

  it('講師(isVisibleInRange)は退職日当日も表示のまま', () => {
    const teacher = { entryDate: '2024-04-01', withdrawDate: TODAY }
    expect(isVisibleInRange(teacher, '2026-07-01', '2026-07-31', TODAY)).toBe(true)
    expect(isVisibleInRange(teacher, '2026-07-01', '2026-07-31', '2026-07-09')).toBe(false)
  })

  it('getVisibleStudents は生徒用・getVisibleTeachers は講師用の判定を使う', () => {
    const payload = {
      students: [makeStudent({ id: 'stu-today', withdrawDate: TODAY }), makeStudent({ id: 'stu-tomorrow', withdrawDate: '2026-07-09' })],
      teachers: [makeTeacher({ id: 'tea-today', withdrawDate: TODAY })],
    } as unknown as SchedulePayload
    expect(getVisibleStudents(payload, '2026-07-01', '2026-07-31', TODAY).map((student) => student.id)).toEqual(['stu-tomorrow'])
    expect(getVisibleTeachers(payload, '2026-07-01', '2026-07-31', TODAY).map((teacher) => teacher.id)).toEqual(['tea-today'])
  })
})

describe('日程表の「今日」は JST(2026-09-15・UTC だと JST 0:00〜8:59 に前日になっていた)', () => {
  it('日程表が使う getJstTodayDateKey(jstDate.ts) は日本時間の日付を返す', () => {
    expect(getJstTodayDateKey(new Date('2026-09-14T15:00:00Z'))).toBe('2026-09-15')
    expect(getJstTodayDateKey(new Date('2026-09-14T14:59:59Z'))).toBe('2026-09-14')
    expect(getJstTodayDateKey(new Date('2026-09-15T14:59:59Z'))).toBe('2026-09-15')
  })

  it('todayKey 省略時も JST の今日で判定する(生徒: JST 9/15 0:30 に 9/15 退塾は非表示・講師: 9/14 退職は非表示)', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-09-14T15:30:00Z'))
      expect(isStudentVisibleInRange({ entryDate: '2024-04-01', withdrawDate: '2026-09-15' }, '2026-09-01', '2026-09-30')).toBe(false)
      expect(isStudentVisibleInRange({ entryDate: '2024-04-01', withdrawDate: '2026-09-16' }, '2026-09-01', '2026-09-30')).toBe(true)
      expect(isVisibleInRange({ entryDate: '2024-04-01', withdrawDate: '2026-09-14' }, '2026-09-01', '2026-09-30')).toBe(false)
      expect(isVisibleInRange({ entryDate: '2024-04-01', withdrawDate: '2026-09-15' }, '2026-09-01', '2026-09-30')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

// ============================================================================
// 振替元「休)」表示（オーナー確定 2026-09-16・機能フラグ transferSourceRestDisplay）
//
// moved(移動元マーカー) / holiday(休日設定で消えたコマの表示専用記録)は payload に載るようになったが、
// **会計は持たない**。生徒日程表のセルにだけ「休」カードとして描き、回数表・講師日程表・給与へは
// 一切流さない（INV-05 回数表示の実配置一致 / INV-06 在庫の実態一致）。
// ★掴めない(draggable でない)ことも固定する。lessonType は 'regular' のままなので、記録カードとして
//   分岐しないと「存在しない授業」を D&D で動かせてしまう（spec-student-schedule-dnd §C-1）。
// ★修正なしでは「draggable=true になる」「回数が 1 増える」「講師セルに人が増える」で落ちる。
// ============================================================================
describe('scheduleViewData: 移動元(moved)・休日記録(holiday)の扱い', () => {
  const restCases = [
    ['moved', '移動元マーカー'],
    ['holiday', '休日記録'],
  ] as const

  for (const [status, label] of restCases) {
    it(`${label}(${status})は「休」カードで掴めない`, () => {
      const payload = makePayload({
        cells: [makeCell('2026-07-06', 1, [{
          teacher: '佐藤',
          statuses: [makeStatusEntry({ status, linkedDestinationDateKey: '2026-07-20', linkedDestinationSlotNumber: 5 })],
        }])],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      const cell = vm.rows.find((row) => row.slotNumber === 1)!.cells.find((entry) => entry.dateKey === '2026-07-06')!
      expect(cell.cards).toHaveLength(1)
      expect(cell.cards[0]!.main).toBe('休 7月20日')
      expect(cell.cards[0]!.draggable).toBeUndefined()
      expect(cell.cards[0]!.entryId).toBeUndefined()
    })

    it(`${label}(${status})は通常回数の実績に数えない`, () => {
      const payload = makePayload({
        cells: [
          makeCell('2026-07-06', 1, [{ teacher: '佐藤', lesson: { students: [makeLessonStudent()] } }]),
          makeCell('2026-07-07', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ id: 'status-rest', status })] }]),
        ],
      })
      const vm = buildStudentSheetViewModel(payload, vmOptions)!
      // 実配置は 7/6 の 1 コマだけ。記録カードを数えると 2 になる。
      expect(vm.regularCountRows.map((row) => [row.label, row.count])).toEqual([['英', 1]])
    })

    it(`${label}(${status})は講師日程表に出さない(セル・振替欄・回数のすべて)`, () => {
      const cells = [makeCell('2026-07-06', 1, [{
        teacher: '佐藤',
        teacherId: 'tea-1',
        statuses: [makeStatusEntry({
          id: 'status-rest',
          status,
          lessonType: 'makeup',
          makeupSourceLabel: '2026/7/1(水) 2限',
        })],
      }])]
      const payload = makePayload({ teachers: [makeTeacher()], cells })
      const vm = buildTeacherSheetViewModel(payload, { startDate: '2026-07-06', endDate: '2026-07-12', teacherId: 'tea-1', todayKey: TODAY })!
      const cell = vm.rows.find((row) => row.slotNumber === 1)!.cells.find((entry) => entry.dateKey === '2026-07-06')!
      expect(cell.people).toEqual([])
      expect(vm.makeupNotes).toEqual([])
    })
  }

  it('moved はリンク解決が無ければ自分の移動先日付を出す(振替先が表示範囲外のとき)', () => {
    const payload = makePayload({
      cells: [makeCell('2026-07-06', 1, [{
        teacher: '佐藤',
        statuses: [makeStatusEntry({ status: 'moved', moveDestinationDateKey: '2026-08-03', moveDestinationSlotNumber: 2 })],
      }])],
    })
    const vm = buildStudentSheetViewModel(payload, vmOptions)!
    const cell = vm.rows.find((row) => row.slotNumber === 1)!.cells.find((entry) => entry.dateKey === '2026-07-06')!
    expect(cell.cards[0]!.main).toBe('休 8月3日')
  })
})

describe('scheduleViewData: 振替欄の元起点統一(collectStudentMakeupRows)', () => {
  const student = makeStudent()

  function run(entries: Parameters<typeof collectStudentMakeupRows>[1], outstanding: SchedulePayload['outstandingMakeupOrigins'] = []) {
    return collectStudentMakeupRows(makePayload({ outstandingMakeupOrigins: outstanding }), entries, student, '2026-07-06')
  }

  const absentOrigin = {
    dateKey: '2026-07-06',
    slotNumber: 1,
    teacher: '佐藤',
    timeLabel: '16:20-17:50',
    lesson: makeStatusEntry({ status: 'absent' }),
  }

  it('①元だけ範囲内・振替先が組まれている: 「科目 元 → 先」', () => {
    expect(run([{ ...absentOrigin, lesson: makeStatusEntry({ status: 'absent', linkedDestinationDateKey: '2026-07-20', linkedDestinationSlotNumber: 5 }) }]))
      .toEqual(['英 7/6 1限 → 7/20 5限'])
  })

  it('②元だけ範囲内・未消化に残っている: 「未定」', () => {
    expect(run([absentOrigin], [{ studentKey: 'stu-1', studentName: '山田太', subject: '英', dateKey: '2026-07-06', slotNumber: 1 }]))
      .toEqual(['英 7/6 1限 → 未定'])
  })

  it('③先だけ範囲内: 従来どおり配置済み振替コマから1行', () => {
    expect(run([{
      dateKey: '2026-07-09',
      slotNumber: 4,
      teacher: '佐藤',
      timeLabel: '16:20-17:50',
      lesson: makeLessonStudent({ lessonType: 'makeup', makeupSourceDate: '2026-06-24', makeupSourceLabel: '2026/6/24(水) 2限' }),
    }])).toEqual(['英 6/24 2限 → 7/9 4限'])
  })

  it('★④元も先も範囲内: 重複排除して1行', () => {
    expect(run([
      { ...absentOrigin, lesson: makeStatusEntry({ status: 'absent', linkedDestinationDateKey: '2026-07-09', linkedDestinationSlotNumber: 4 }) },
      {
        dateKey: '2026-07-09',
        slotNumber: 4,
        teacher: '佐藤',
        timeLabel: '16:20-17:50',
        lesson: makeLessonStudent({ lessonType: 'makeup', makeupSourceDate: '2026-07-06', makeupSourceLabel: '2026/7/6(月) 1限' }),
      },
    ])).toEqual(['英 7/6 1限 → 7/9 4限'])
  })

  // 回帰防止(緑が丘 2026-12-17 報告・INV-04): 埋め込みJS版と同じ規則。同日移動で時限がずれた記録と振替コマは1行。
  const shiftedMakeup = (dateKey: string, slotNumber: number) => ({
    dateKey,
    slotNumber,
    teacher: '佐藤',
    timeLabel: '16:20-17:50',
    lesson: makeLessonStudent({ lessonType: 'makeup', makeupSourceDate: '2026-07-06', makeupSourceLabel: '2026/7/6(月) 5限' }),
  })

  it('★同日移動(moved)で時限がずれても1行(記録が載っているコマの時限を残す)', () => {
    expect(run([
      {
        ...absentOrigin,
        slotNumber: 4,
        lesson: makeStatusEntry({ status: 'moved', linkedDestinationDateKey: '2026-07-09', linkedDestinationSlotNumber: 5, moveDestinationDateKey: '2026-07-09', moveDestinationSlotNumber: 5 }),
      },
      shiftedMakeup('2026-07-09', 5),
    ])).toEqual(['英 7/6 4限 → 7/9 5限'])
  })

  it('★休み(absent)で時限がずれた形も1行', () => {
    expect(run([
      { ...absentOrigin, slotNumber: 4, lesson: makeStatusEntry({ status: 'absent', linkedDestinationDateKey: '2026-07-09', linkedDestinationSlotNumber: 5 }) },
      shiftedMakeup('2026-07-09', 5),
    ])).toEqual(['英 7/6 4限 → 7/9 5限'])
  })

  it('★同じ日に同じ科目を2つ別々に振り替えたときは2行のまま', () => {
    expect(run([
      { ...absentOrigin, slotNumber: 4, lesson: makeStatusEntry({ status: 'absent', linkedDestinationDateKey: '2026-07-09', linkedDestinationSlotNumber: 5 }) },
      { ...absentOrigin, slotNumber: 5, lesson: makeStatusEntry({ status: 'absent' }) },
      shiftedMakeup('2026-07-09', 5),
      shiftedMakeup('2026-07-16', 5),
    ])).toEqual(['英 7/6 4限 → 7/9 5限', '英 7/6 5限 → 7/16 5限'])
  })

  it('★振替先も未消化も無ければ「未定」に倒す(行ごと消さない)', () => {
    expect(run([absentOrigin])).toEqual(['英 7/6 1限 → 未定'])
  })

  it('生徒日程表の振替欄はフラグ ON のときだけ新方式に切り替わる', () => {
    const cells = [makeCell('2026-07-06', 1, [{ teacher: '佐藤', statuses: [makeStatusEntry({ status: 'absent' })] }])]
    const off = buildStudentSheetViewModel(makePayload({ cells }), vmOptions)!
    // OFF: 従来どおり「配置済み振替コマ」起点のみ＝休みだけでは1行も出ない
    expect(off.makeupNotes).toEqual([])
    const on = buildStudentSheetViewModel(makePayload({ cells, transferSourceRestDisplayEnabled: true }), vmOptions)!
    expect(on.makeupNotes).toEqual(['英 7/6 1限 → 未定'])
  })
})
