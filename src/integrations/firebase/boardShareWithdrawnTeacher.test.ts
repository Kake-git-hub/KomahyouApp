import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SlotCell } from '../../components/schedule-board/types'
import { isDeskTeacherWithdrawnOnDate, type TeacherRow } from '../../components/basic-data/basicDataModel'
import { listBoardShareTeacherNames } from '../../components/board-share/boardShareMySchedule'
import { buildBoardShareTeacherRosterKey, compactBoardSharePayload } from './boardShare'
import { readBoardSource } from '../../components/schedule-board/boardSource.fixture'

// 講師日程共有(配布用盤面)は退塾日の翌日以降の机の講師名を出さない(docs/spec-schedule-pdf.md §P-9・2026-12-17 オーナー承認「退塾日後は隠す」)。
// 盤面(ScheduleBoardScreen の displayCells)は以前から表示だけ空にしていたが、共有は盤面の生データから公開していたため
// 退塾日より後も講師名が出続け、「自分の予定」の講師一覧にも残っていた。INV-04(盤面と共有の内容一致)。
// 判定は盤面と同じ 1 つの純関数 isDeskTeacherWithdrawnOnDate(講師は退塾日当日まで在籍・入塾日前も非在籍)。
// 加えて、基本データから削除した講師(名簿に居ない講師)は共有だけ日付によらず空にする(オーナー指示 2026-12-17・盤面は変えない)。

function teacher(overrides: Partial<TeacherRow> = {}): TeacherRow {
  return { id: 't001', name: '講師 太郎', displayName: '講師A', email: '', entryDate: '', withdrawDate: '', subjectCapabilities: [], ...overrides }
}

function buildCell(dateKey: string, desk: { teacher: string, teacherAssignmentTeacherId?: string, withStudent?: boolean, withStatus?: boolean }): SlotCell {
  return {
    id: `${dateKey}_3`,
    dateKey,
    dayLabel: '',
    dateLabel: dateKey.slice(5),
    slotLabel: '3限',
    slotNumber: 3,
    isOpenDay: true,
    desks: [{
      id: 'desk-1',
      teacher: desk.teacher,
      ...(desk.teacherAssignmentTeacherId ? { teacherAssignmentTeacherId: desk.teacherAssignmentTeacherId } : {}),
      statusSlots: desk.withStatus
        ? [{ id: `absent-${dateKey}`, studentId: 'st-2', name: '生徒B', managedStudentId: 's002', grade: '中1', subject: '英', lessonType: 'regular', teacherType: 'normal', status: 'absent', recordedAt: '2026-12-01T00:00:00.000Z' }, null]
        : [null, null],
      lesson: desk.withStudent === false
        ? undefined
        : { id: `lesson-${dateKey}`, studentSlots: [{ id: `st-${dateKey}`, name: '生徒A', managedStudentId: 's001', grade: '中2', subject: '数', lessonType: 'regular', teacherType: 'normal' }, null] },
    }],
  } as unknown as SlotCell
}

const baseInput = { schemaVersion: 1 as const, token: 't', classroomId: 'c', classroomName: '教室', sharedAt: '' }

describe('isDeskTeacherWithdrawnOnDate(盤面と共有が使う唯一の判定)', () => {
  const roster = [teacher({ withdrawDate: '2026-12-20' })]

  it('退塾日の翌日以降は退塾扱い・退塾日当日とそれ以前は在籍', () => {
    expect(isDeskTeacherWithdrawnOnDate(roster, 't001', '講師A', '2026-12-21')).toBe(true)
    expect(isDeskTeacherWithdrawnOnDate(roster, 't001', '講師A', '2026-12-20')).toBe(false)
    expect(isDeskTeacherWithdrawnOnDate(roster, 't001', '講師A', '2026-12-19')).toBe(false)
  })

  it('ID が無い机は表示名で講師を引く', () => {
    expect(isDeskTeacherWithdrawnOnDate(roster, undefined, '講師A', '2026-12-21')).toBe(true)
  })

  it('ID がある机は ID で引く(名簿に居ない ID なら表示名へは戻らない＝盤面と同じ)', () => {
    expect(isDeskTeacherWithdrawnOnDate(roster, 't999', '講師A', '2026-12-21')).toBe(false)
  })

  it('退塾日が未定・空、名簿に居ない講師名、空の講師名は退塾扱いにしない', () => {
    expect(isDeskTeacherWithdrawnOnDate([teacher({ withdrawDate: '未定' })], 't001', '講師A', '2027-03-01')).toBe(false)
    expect(isDeskTeacherWithdrawnOnDate([teacher({ withdrawDate: '' })], 't001', '講師A', '2027-03-01')).toBe(false)
    expect(isDeskTeacherWithdrawnOnDate(roster, undefined, '講師Z', '2026-12-21')).toBe(false)
    expect(isDeskTeacherWithdrawnOnDate(roster, 't001', '', '2026-12-21')).toBe(false)
  })
})

describe('講師日程共有: 退塾日の翌日以降の机は講師名を空にして公開する', () => {
  const roster = [teacher({ withdrawDate: '2026-12-20' })]

  function sharedTeacherByDate(cells: SlotCell[]) {
    const payload = compactBoardSharePayload({ ...baseInput, cells, teacherRoster: roster })
    return Object.fromEntries(payload.cells.map((cell) => [cell.dateKey, cell.desks[0].teacher]))
  }

  it('ID で引ける机: 退塾日の翌日以降は空・当日とそれ以前は残る', () => {
    const cells = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-28'].map((dateKey) => buildCell(dateKey, { teacher: '講師A', teacherAssignmentTeacherId: 't001' }))
    expect(sharedTeacherByDate(cells)).toEqual({ '2026-12-19': '講師A', '2026-12-20': '講師A', '2026-12-21': '', '2026-12-28': '' })
  })

  it('表示名で引く机(ID なし)も同じ', () => {
    const cells = ['2026-12-20', '2026-12-21'].map((dateKey) => buildCell(dateKey, { teacher: '講師A' }))
    expect(sharedTeacherByDate(cells)).toEqual({ '2026-12-20': '講師A', '2026-12-21': '' })
  })

  it('退塾日が未定・空の講師は残る', () => {
    const cells = [buildCell('2026-12-28', { teacher: '講師A', teacherAssignmentTeacherId: 't001' }), buildCell('2026-12-29', { teacher: '講師A' })]
    for (const withdrawDate of ['未定', '']) {
      const payload = compactBoardSharePayload({ ...baseInput, cells, teacherRoster: [teacher({ withdrawDate })] })
      expect(payload.cells.map((cell) => cell.desks[0].teacher)).toEqual(['講師A', '講師A'])
    }
  })

  it('生徒・休みの記録・机そのものは消さない(講師名だけ空)', () => {
    const cells = [buildCell('2026-12-21', { teacher: '講師A', teacherAssignmentTeacherId: 't001', withStatus: true })]
    const shared = compactBoardSharePayload({ ...baseInput, cells, teacherRoster: roster }).cells[0]
    const unfiltered = compactBoardSharePayload({ ...baseInput, cells }).cells[0]
    expect(shared.desks).toHaveLength(1)
    expect(shared.desks[0].teacher).toBe('')
    expect(shared.desks[0].lesson).toEqual(unfiltered.desks[0].lesson)
    expect(shared.desks[0].statusSlots).toEqual(unfiltered.desks[0].statusSlots)
    expect(shared.desks[0].id).toBe('desk-1')
  })

  it('名簿は公開ドキュメントに載せない(スキーマを変えない)', () => {
    const payload = compactBoardSharePayload({ ...baseInput, cells: [buildCell('2026-12-21', { teacher: '講師A' })], teacherRoster: roster })
    expect('teacherRoster' in payload).toBe(false)
    expect(Object.keys(payload.cells[0].desks[0]).sort()).toEqual(['id', 'lesson', 'statusSlots', 'teacher'])
  })

  it('「自分の予定」の講師一覧: 退塾日より後にしか机が無い講師は出ない', () => {
    const cells = [
      buildCell('2026-12-21', { teacher: '講師A', teacherAssignmentTeacherId: 't001' }),
      buildCell('2026-12-22', { teacher: '講師B' }),
    ]
    const today = new Date(2026, 11, 21, 9, 0, 0)
    const before = compactBoardSharePayload({ ...baseInput, cells })
    expect(listBoardShareTeacherNames({ cells: before.cells, groupClassEntries: {}, today })).toEqual(['講師A', '講師B'])
    const after = compactBoardSharePayload({ ...baseInput, cells, teacherRoster: [...roster, teacher({ id: 't002', displayName: '講師B' })] })
    expect(listBoardShareTeacherNames({ cells: after.cells, groupClassEntries: {}, today })).toEqual(['講師B'])
  })
})

describe('講師日程共有: 基本データから削除した講師(名簿に居ない講師)は日付によらず講師名を空にする(共有だけの決まり)', () => {
  const roster = [teacher({ id: 't001', displayName: '講師A' }), teacher({ id: 't002', name: '講師 花子', displayName: '講師B' })]
  const compactTeachers = (cells: SlotCell[], teacherRoster: readonly TeacherRow[] | undefined = roster) => (
    compactBoardSharePayload({ ...baseInput, cells, teacherRoster }).cells.map((cell) => cell.desks[0].teacher)
  )

  it('名簿に居ない講師名(ID なし)は過去の日付でも空', () => {
    expect(compactTeachers([buildCell('2026-11-01', { teacher: '講師Z' }), buildCell('2027-01-10', { teacher: '講師Z' })])).toEqual(['', ''])
  })

  it('ID が名簿に無く、表示名でも名簿の誰にも当たらない机は空', () => {
    expect(compactTeachers([buildCell('2026-12-21', { teacher: '講師Z', teacherAssignmentTeacherId: 't999' })])).toEqual([''])
  })

  it('ID が名簿に無くても、表示名・氏名で名簿の講師に当たるなら残す(盤面の resolve と同じく ID 優先→名前)', () => {
    expect(compactTeachers([
      buildCell('2026-12-21', { teacher: '講師B', teacherAssignmentTeacherId: 't999' }),
      buildCell('2026-12-22', { teacher: '講師 花子' }),
    ])).toEqual(['講師B', '講師 花子'])
  })

  it('埋め草(講師未割当・講師未設定)と空の講師欄はそのまま', () => {
    expect(compactTeachers([
      buildCell('2026-12-21', { teacher: '講師未割当' }),
      buildCell('2026-12-22', { teacher: '講師未設定' }),
      buildCell('2026-12-23', { teacher: '' }),
    ])).toEqual(['講師未割当', '講師未設定', ''])
  })

  it('名簿が空・未指定なら何も変えない(教室切替直後などに全講師を消して公開しない)', () => {
    const cells = [buildCell('2026-12-21', { teacher: '講師Z' }), buildCell('2026-12-22', { teacher: '講師A', teacherAssignmentTeacherId: 't001' })]
    expect(compactTeachers(cells, [])).toEqual(['講師Z', '講師A'])
    expect(compactBoardSharePayload({ ...baseInput, cells }).cells.map((cell) => cell.desks[0].teacher)).toEqual(['講師Z', '講師A'])
  })

  it('生徒と記録は残す', () => {
    const shared = compactBoardSharePayload({ ...baseInput, cells: [buildCell('2026-12-21', { teacher: '講師Z', withStatus: true })], teacherRoster: roster }).cells[0]
    expect(shared.desks[0].teacher).toBe('')
    expect(shared.desks[0].lesson?.studentSlots[0]?.name).toBe('生徒A')
    expect(shared.desks[0].statusSlots?.[0]?.name).toBe('生徒B')
  })

  it('「自分の予定」の講師一覧に削除済みの講師は出ない', () => {
    const cells = [buildCell('2026-12-21', { teacher: '講師Z' }), buildCell('2026-12-22', { teacher: '講師B', teacherAssignmentTeacherId: 't002' })]
    const payload = compactBoardSharePayload({ ...baseInput, cells, teacherRoster: roster })
    expect(listBoardShareTeacherNames({ cells: payload.cells, groupClassEntries: {}, today: new Date(2026, 11, 21, 9, 0, 0) })).toEqual(['講師B'])
  })

  it('盤面と共有する純関数は退塾日の判定だけ(名簿に居ない講師は盤面では隠さない)', () => {
    expect(isDeskTeacherWithdrawnOnDate(roster, undefined, '講師Z', '2026-12-21')).toBe(false)
  })
})

describe('講師日程共有: 退塾で隠す処理の配線(App・盤面)', () => {
  const appSource = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8').replace(/\r\n/g, '\n')

  it('App の公開 2 経路と署名用 compact の 3 か所すべてが名簿を渡す(署名に入らないと退塾日を入れても共有が変わらない)', () => {
    expect(appSource.match(/teacherRoster: teachers,/g) ?? []).toHaveLength(3)
    expect(appSource.match(/compactBoardSharePayload\(\{/g) ?? []).toHaveLength(1)
    expect(appSource.match(/publishBoardShare\(\{/g) ?? []).toHaveLength(2)
  })

  it('講師名簿(退塾日など)を変えたら、同じ教室のままなら共有を追い公開する', () => {
    expect(appSource).toMatch(/buildBoardShareTeacherRosterKey\(teachers\)/)
    expect(appSource).toMatch(/boardShareTeacherRosterRef\.current = \{ classroomId, signature \}/)
    // 名前の入力中に 1 文字ごと出さないよう待ってから出し、その間に教室が変わったら出さない。
    expect(appSource).toMatch(/if \(actingClassroomIdRef\.current !== classroomId\) return/)
  })

  it('盤面も同じ関数で講師名を隠す(規則を 2 か所に書かない)', () => {
    const boardSource = readBoardSource()
    expect(boardSource).toMatch(/isDeskTeacherWithdrawnOnDate\(teachers, teacherId, teacherName, dateKey\)/)
  })

  it('名簿の鍵は判定に使う項目(ID・氏名・表示名・入塾日・退塾日・講師の増減)が変わったときだけ変わる', () => {
    const base = [teacher({ withdrawDate: '' })]
    const key = buildBoardShareTeacherRosterKey(base)
    expect(buildBoardShareTeacherRosterKey([teacher({ withdrawDate: '' , email: 'x' })])).toBe(key)
    expect(buildBoardShareTeacherRosterKey([teacher({ withdrawDate: '2026-12-20' })])).not.toBe(key)
    expect(buildBoardShareTeacherRosterKey([teacher({ entryDate: '2026-12-01' })])).not.toBe(key)
    expect(buildBoardShareTeacherRosterKey([teacher({ displayName: '講師C' })])).not.toBe(key)
    // 講師を基本データから消したときも変わる(削除済みの講師名を共有から消すため)。
    expect(buildBoardShareTeacherRosterKey([...base, teacher({ id: 't002', displayName: '講師B' })])).not.toBe(key)
    expect(buildBoardShareTeacherRosterKey([])).not.toBe(key)
  })
})
