// 講師日程共有の「自分の予定」(docs/spec-schedule-pdf.md §P・2026-12-17 オーナー確定)。
// 講師が自分の名前を選ぶと、今日以降で自分が机に居て生徒が 1 人以上いるコマを日付順に並べる(月ごとのページ)。
// 1 コマの中身は共有のコマ表と同じ関数(resolveBoardShareSeatLines・getVisibleDateLabel・isExternalBoardShareStudent ほか)で決める。
import { describe, expect, it } from 'vitest'
import type { BoardShareCell, BoardShareStatusEntry, BoardShareStudentEntry } from '../../integrations/firebase/boardShare'
import { formatShortDateLabel } from '../schedule-board/lessonLinks'
import type { GroupClassEntry, GroupClassEntryMap } from '../schedule-board/groupClass'
import {
  buildBoardShareMySchedule,
  flagBoardShareMyScheduleRowStarts,
  formatBoardShareMyScheduleStartTime,
  filterBoardShareMyScheduleByMonth,
  formatBoardShareMonthLabel,
  getBoardShareMyScheduleStorageKey,
  listBoardShareMyScheduleMonths,
  listBoardShareTeacherNames,
  parseBoardShareMyScheduleState,
  resolveBoardShareMyScheduleMonth,
  resolveBoardShareStoredTeacherName,
  type BoardShareMyScheduleDeskEntry,
} from './boardShareMySchedule'

// 今日 = 2026-12-17(木)。端末のローカル日付で数える(new Date(年, 月, 日) はローカル)。
const TODAY = new Date(2026, 11, 17, 9, 0, 0)

function student(overrides: Partial<BoardShareStudentEntry> = {}): BoardShareStudentEntry {
  return {
    id: 'lesson-student',
    name: '生徒A',
    managedStudentId: 's001',
    grade: '中2',
    noteSuffix: '',
    makeupSourceDate: undefined,
    makeupSourceLabel: undefined,
    subject: '数',
    lessonType: 'regular',
    teacherType: 'normal',
    ...overrides,
  }
}

function status(overrides: Partial<BoardShareStatusEntry> = {}): BoardShareStatusEntry {
  return {
    id: 'status-1',
    name: '生徒C',
    managedStudentId: 's003',
    grade: '中1',
    noteSuffix: '',
    makeupSourceDate: undefined,
    makeupSourceLabel: undefined,
    subject: '英',
    lessonType: 'regular',
    teacherType: 'normal',
    moveDestinationDateKey: undefined,
    status: 'absent',
    ...overrides,
  }
}

type Desk = BoardShareCell['desks'][number]

function desk(id: string, teacher: string, students: [BoardShareStudentEntry | null, BoardShareStudentEntry | null] | null, statusSlots?: Desk['statusSlots']): Desk {
  return {
    id,
    teacher,
    ...(statusSlots ? { statusSlots } : {}),
    ...(students ? { lesson: { id: `${id}-lesson`, studentSlots: students } } : {}),
  }
}

function cell(dateKey: string, slotNumber: number, desks: Desk[], overrides: Partial<BoardShareCell> = {}): BoardShareCell {
  const [, month, day] = dateKey.split('-')
  return {
    id: `${dateKey}_${slotNumber}`,
    dateKey,
    dayLabel: '木',
    dateLabel: `${Number(month)}/${Number(day)}`,
    slotLabel: `${slotNumber}限`,
    slotNumber,
    timeLabel: undefined,
    desks,
    ...overrides,
  }
}

function group(dateKey: string, band: 1 | 2, subject: GroupClassEntry['subject'], teacherName?: string): GroupClassEntry {
  return { dateKey, band, subject, teacherName, absentStudentIds: [], addedStudentIds: [] }
}

function groupMap(...entries: GroupClassEntry[]): GroupClassEntryMap {
  return Object.fromEntries(entries.map((entry) => [`${entry.dateKey}_${entry.band}`, entry])) as GroupClassEntryMap
}

function deskEntries(days: ReturnType<typeof buildBoardShareMySchedule>) {
  return days.flatMap((day) => day.entries.filter((entry): entry is BoardShareMyScheduleDeskEntry => entry.kind === 'desk'))
}

describe('listBoardShareTeacherNames: 講師を選ぶ欄の一覧', () => {
  it('今日以降の机の講師名と集団授業の担当講師名を、前後の空白を除いて重複なく五十音で並べる', () => {
    const cells = [
      cell('2026-12-16', 1, [desk('d0', '講師Z', [student(), null])]), // きのう: 出さない
      cell('2026-12-17', 1, [desk('d1', ' 講師B ', [student(), null]), desk('d2', '講師A', null)]),
      cell('2026-12-18', 2, [desk('d3', '講師B', [student(), null]), desk('d4', '', [student(), null])]),
    ]
    const names = listBoardShareTeacherNames({ cells, groupClassEntries: groupMap(group('2026-12-18', 1, '集団理科', ' 講師C ')), today: TODAY })
    expect(names).toEqual(['講師A', '講師B', '講師C'])
  })

  it('埋め草(講師未割当・講師未設定)は講師として出さない', () => {
    const cells = [cell('2026-12-17', 1, [desk('d1', '講師未割当', [student(), null]), desk('d2', '講師未設定', null), desk('d3', '講師A', null)])]
    expect(listBoardShareTeacherNames({ cells, groupClassEntries: undefined, today: TODAY })).toEqual(['講師A'])
  })

  it('共有データの最後の日より後の集団授業の講師は出さない(範囲は作成済みの最後まで)', () => {
    const cells = [cell('2026-12-17', 1, [desk('d1', '講師A', null)])]
    const names = listBoardShareTeacherNames({ cells, groupClassEntries: groupMap(group('2026-12-24', 1, '集団社会', '講師D'), group('2026-12-10', 1, '集団社会', '講師E')), today: TODAY })
    expect(names).toEqual(['講師A'])
  })
})

describe('buildBoardShareMySchedule: 選んだ講師のコマ', () => {
  it('生徒か記録がある机を出す。講師だけの机は出さない(記録だけの机も出す)', () => {
    const cells = [
      cell('2026-12-17', 1, [desk('d1', '講師A', null)]), // 講師だけ
      cell('2026-12-17', 2, [desk('d2', '講師A', [null, null], [status(), null])]), // 記録だけ
      cell('2026-12-17', 3, [desk('d3', '講師B', [student(), null]), desk('d4', '講師A', [null, student({ name: '生徒B' })])]),
    ]
    const days = buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })
    const entries = deskEntries(days)
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ slotNumber: 2, seatNumber: 1 })
    expect(entries[1]).toMatchObject({ dateKey: '2026-12-17', slotNumber: 3, seatNumber: 2, slotLabel: '3限', timeLabel: '16:20-17:50' })
    expect(entries[1].students.map((entry) => entry.lines.name)).toEqual(['生徒B'])
  })

  it('出席にした席(attended の記録だけの机)は生徒がいる席として出し、名前の後ろの印は「(出」', () => {
    const cells = [cell('2026-12-17', 1, [desk('d1', '講師A', [null, null], [status({ status: 'attended', name: '生徒C' }), null])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries).toHaveLength(1)
    expect(entries[0].students.map((entry) => entry.lines.name)).toEqual(['生徒C'])
    expect(entries[0].students[0].lines.statusLabel).toBe('(出')
  })

  it('生徒 1 人＋出席の記録 1 人の机は 2 人並ぶ', () => {
    const cells = [cell('2026-12-17', 1, [desk('d1', '講師A', [student(), null], [null, status({ status: 'attended', name: '生徒C' })])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries[0].students.map((entry) => `${entry.lines.name}${entry.lines.statusLabel}`)).toEqual(['生徒A', '生徒C(出'])
  })

  it('休・振無休・移・休日の記録だけの机も出す。印はコマ表と同じ(移は表示設定 ON なら「(休」・OFF なら「(移」)', () => {
    const cells = [cell('2026-12-17', 1, [
      desk('d1', '講師A', [null, null], [status({ status: 'absent' }), null]),
      desk('d2', '講師A', [null, null], [status({ status: 'absent-no-makeup' }), null]),
      desk('d3', '講師A', [null, null], [status({ status: 'moved' }), null]),
      desk('d4', '講師A', [null, null], [status({ status: 'holiday' }), null]),
    ])]
    const base = { teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set<string>(), today: TODAY }
    const labels = (enabled: boolean) => deskEntries(buildBoardShareMySchedule({ ...base, transferSourceRestDisplayEnabled: enabled })).map((entry) => entry.students[0].lines.statusLabel)
    expect(labels(false)).toEqual(['(休', '(振無休', '(移', '(休'])
    expect(labels(true)).toEqual(['(休', '(振無休', '(休', '(休'])
    const entries = deskEntries(buildBoardShareMySchedule(base))
    expect(entries.every((entry) => entry.students[0].isStatus)).toBe(true)
  })

  it('生徒も記録も無い講師だけの机は出さない', () => {
    const cells = [cell('2026-12-17', 1, [desk('d1', '講師A', null), desk('d2', '講師A', [null, null], [null, null])])]
    expect(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })).toEqual([])
  })

  it('生徒 1 人＋休の記録 1 人の机は 2 席並び、記録の席だけ isStatus', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [student(), null], [null, status({ name: '生徒C' })])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries).toHaveLength(1)
    expect(entries[0].students.map((entry) => `${entry.lines.name}${entry.lines.statusLabel}`)).toEqual(['生徒A', '生徒C(休'])
    expect(entries[0].students.map((entry) => entry.isStatus)).toEqual([false, true])
  })

  it('移の記録の日付の札は、リンク先(linkedDestinationDateKey)から出る', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [null, null], [status({ status: 'moved', id: 'st-moved', moveDestinationDateKey: '2026-12-21', linkedDestinationDateKey: '2026-12-22' }), null])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries[0].students[0].dateLabel).toBe(formatShortDateLabel('2026-12-22'))
    expect(entries[0].students[0].dateLabel).not.toBe('')
    const map = new Map([['st-moved', { dateKey: '2026-12-23' }]])
    const withMap = deskEntries(buildBoardShareMySchedule({
      teacherName: '講師A',
      cells: [cell('2026-12-18', 1, [desk('d1', '講師A', [null, null], [status({ status: 'moved', id: 'st-moved', moveDestinationDateKey: '2026-12-21' }), null])])],
      groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY, linkedLessonDestinationByStatusId: map,
    }))
    expect(withMap[0].students[0].dateLabel).toBe(formatShortDateLabel('2026-12-23'))
  })

  it('今日より前は出さない・今日は出す', () => {
    const cells = [
      cell('2026-12-16', 5, [desk('d1', '講師A', [student({ name: '生徒Y' }), null])]),
      cell('2026-12-17', 1, [desk('d1', '講師A', [student({ name: '生徒T' }), null])]),
    ]
    const days = buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })
    expect(days.map((day) => day.dateKey)).toEqual(['2026-12-17'])
    expect(days[0].dateLabel).toBe('12/17(木)')
  })

  it('講師名は前後の空白を除いて比べる(選んだ名前・机の名前の両方)', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', ' 講師A　', [student(), null])])]
    expect(deskEntries(buildBoardShareMySchedule({ teacherName: '講師A ', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))).toHaveLength(1)
  })

  it('埋め草の講師名を選んでも何も出ない', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師未割当', [student(), null])])]
    expect(buildBoardShareMySchedule({ teacherName: '講師未割当', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })).toEqual([])
  })

  it('未選択(空)なら何も出ない', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [student(), null])])]
    expect(buildBoardShareMySchedule({ teacherName: '', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })).toEqual([])
  })

  it('同じコマに同じ講師の机が 2 つあれば 2 つとも席番つきで出す', () => {
    const cells = [cell('2026-12-18', 2, [
      desk('d1', '講師B', [student({ name: '生徒X' }), null]),
      desk('d2', '講師A', [student({ name: '生徒A' }), null]),
      desk('d3', '講師A', [student({ name: '生徒B' }), student({ name: '生徒C', subject: '英' })]),
    ])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries.map((entry) => entry.seatNumber)).toEqual([2, 3])
    expect(entries[1].students.map((entry) => `${entry.lines.name}${entry.lines.subject}`)).toEqual(['生徒B数', '生徒C英'])
  })

  it('日付順・同じ日は集団授業(午前)→何限の順・机は席番の順', () => {
    const cells = [
      cell('2026-12-19', 1, [desk('d1', '講師A', [student(), null])]),
      cell('2026-12-18', 4, [desk('d1', '講師A', [student(), null])]),
      cell('2026-12-18', 2, [desk('d1', '講師A', [student(), null])]),
    ]
    const days = buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: groupMap(group('2026-12-18', 2, '集団社会', '講師A')), externalStudentIds: new Set(), today: TODAY })
    expect(days.map((day) => day.dateKey)).toEqual(['2026-12-18', '2026-12-19'])
    expect(days[0].entries.map((entry) => (entry.kind === 'group' ? `集団${entry.band}` : `${entry.slotNumber}限`))).toEqual(['集団2', '2限', '4限'])
  })

  it('集団授業は担当講師名が一致するものを「時間帯・科目」で出す(空白は除いて比べる・別の講師・科目なしは出さない)', () => {
    const cells = [cell('2026-12-24', 1, [])]
    const days = buildBoardShareMySchedule({
      teacherName: '講師A',
      cells,
      groupClassEntries: groupMap(group('2026-12-20', 1, '集団理科', ' 講師A '), group('2026-12-20', 2, '集団社会', '講師B'), group('2026-12-21', 1, '集団理科')),
      externalStudentIds: new Set(),
      today: TODAY,
    })
    expect(days).toHaveLength(1)
    expect(days[0].dateKey).toBe('2026-12-20')
    expect(days[0].entries).toEqual([expect.objectContaining({ kind: 'group', band: 1, timeLabel: '10:00-11:00', subject: '集団理科' })])
  })

  it('集団授業だけの日は、日付ラベルを日付から作る(曜日つき)', () => {
    const cells = [cell('2026-12-24', 1, [])]
    const days = buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: groupMap(group('2026-12-20', 1, '集団理科', '講師A')), externalStudentIds: new Set(), today: TODAY })
    expect(days[0].dateLabel).toBe('12/20(日)')
  })

  it('今日より前・共有データの最後の日より後の集団授業は出さない', () => {
    const cells = [cell('2026-12-20', 1, [])]
    const days = buildBoardShareMySchedule({
      teacherName: '講師A',
      cells,
      groupClassEntries: groupMap(group('2026-12-16', 1, '集団理科', '講師A'), group('2026-12-21', 1, '集団理科', '講師A')),
      externalStudentIds: new Set(),
      today: TODAY,
    })
    expect(days).toEqual([])
  })

  it('外部生の印は 外 にする(共有のコマ表と同じ isExternalBoardShareStudent)', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [student({ managedStudentId: 's009', lessonType: 'special' }), student({ managedStudentId: 's001' })])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(['s009']), today: TODAY }))
    expect(entries[0].students.map((entry) => entry.lines.marker)).toEqual(['外', '通'])
    expect(entries[0].students.map((entry) => entry.isExternalStudent)).toEqual([true, false])
  })

  it('振替は振替元の日付を出す(同じ日の振替元は出さない)・講師の種別と授業時間も共有のコマ表と同じ', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [
      student({ lessonType: 'makeup', makeupSourceDate: '2026-12-09', teacherType: 'substitute', noteSuffix: '60' }),
      student({ name: '生徒B', lessonType: 'makeup', makeupSourceDate: '2026-12-18' }),
    ])])]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries[0].students[0]).toMatchObject({ dateLabel: '12/9', lines: { marker: '振', subject: '数60', teacherTypeLabel: '代行講師' } })
    expect(entries[0].students[1].dateLabel).toBe('')
  })

  it('時間帯は公開データの timeLabel を優先する(resolveBoardShareTimeLabel と同じ)', () => {
    const cells = [cell('2026-12-18', 1, [desk('d1', '講師A', [student(), null])], { timeLabel: '13:30-15:00', slotLabel: '' })]
    const entries = deskEntries(buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY }))
    expect(entries[0]).toMatchObject({ timeLabel: '13:30-15:00', slotLabel: '1限' })
  })
})

describe('月ごとのページ', () => {
  it('行ける月は今日の月〜共有データの最後の月(年をまたぐ)', () => {
    const cells = [cell('2026-11-20', 1, []), cell('2027-02-03', 1, []), cell('2026-12-30', 1, [])]
    expect(listBoardShareMyScheduleMonths({ cells, today: TODAY })).toEqual(['2026-12', '2027-01', '2027-02'])
  })

  it('共有データの最後の日が今日より前でも、今日の月だけは出す', () => {
    expect(listBoardShareMyScheduleMonths({ cells: [cell('2026-11-20', 1, [])], today: TODAY })).toEqual(['2026-12'])
    expect(listBoardShareMyScheduleMonths({ cells: [], today: TODAY })).toEqual(['2026-12'])
  })

  it('月の境目(12 月→翌年 1 月)で日付を分ける', () => {
    const cells = [
      cell('2026-12-31', 5, [desk('d1', '講師A', [student({ name: '生徒D' }), null])]),
      cell('2027-01-01', 1, [desk('d1', '講師A', [student({ name: '生徒E' }), null])]),
    ]
    const days = buildBoardShareMySchedule({ teacherName: '講師A', cells, groupClassEntries: undefined, externalStudentIds: new Set(), today: TODAY })
    expect(filterBoardShareMyScheduleByMonth(days, '2026-12').map((day) => day.dateKey)).toEqual(['2026-12-31'])
    expect(filterBoardShareMyScheduleByMonth(days, '2027-01').map((day) => day.dateKey)).toEqual(['2027-01-01'])
    expect(filterBoardShareMyScheduleByMonth(days, '2027-02')).toEqual([])
  })

  it('月の表示は YYYY年M月', () => {
    expect(formatBoardShareMonthLabel('2027-01')).toBe('2027年1月')
    expect(formatBoardShareMonthLabel('2026-12')).toBe('2026年12月')
  })

  it('いまの月が行ける月に無くなったら、いちばん近い端(最初の月 or 最後の月)へ寄せる', () => {
    const months = ['2026-12', '2027-01']
    expect(resolveBoardShareMyScheduleMonth('2027-01', months)).toBe('2027-01')
    expect(resolveBoardShareMyScheduleMonth('', months)).toBe('2026-12')
    expect(resolveBoardShareMyScheduleMonth('2026-11', months)).toBe('2026-12')
    expect(resolveBoardShareMyScheduleMonth('2027-03', months)).toBe('2027-01')
  })
})

describe('覚えること(端末の localStorage・トークンごと)', () => {
  it('保存キーはトークンごと・コマ表の選択(boardShareSelection)とは別', () => {
    expect(getBoardShareMyScheduleStorageKey('tok1')).toBe('boardShareMySchedule:tok1')
    expect(getBoardShareMyScheduleStorageKey('tok1')).not.toBe('boardShareSelection:tok1')
  })

  it('覚えた値を読み解く。壊れた値・無い値はコマ表側・未選択', () => {
    expect(parseBoardShareMyScheduleState(JSON.stringify({ view: 'mine', teacherName: '講師A' }))).toEqual({ view: 'mine', teacherName: '講師A' })
    expect(parseBoardShareMyScheduleState(null)).toEqual({ view: 'board', teacherName: '' })
    expect(parseBoardShareMyScheduleState('{壊れた')).toEqual({ view: 'board', teacherName: '' })
    expect(parseBoardShareMyScheduleState(JSON.stringify({ view: 'other', teacherName: 3 }))).toEqual({ view: 'board', teacherName: '' })
  })

  it('覚えた講師名が一覧に無くなっていたら未選択へ戻す(空白は除いて比べる)', () => {
    expect(resolveBoardShareStoredTeacherName('講師A', ['講師A', '講師B'])).toBe('講師A')
    expect(resolveBoardShareStoredTeacherName(' 講師B ', ['講師A', '講師B'])).toBe('講師B')
    expect(resolveBoardShareStoredTeacherName('講師Z', ['講師A'])).toBe('')
    expect(resolveBoardShareStoredTeacherName('', ['講師A'])).toBe('')
  })
})

describe('1 行表示の部品(オーナー指示 2026-12-17「スクロール量を減らして」)', () => {
  it('時間帯の文字から始まりの時刻だけを取り出す(最初の区切りより前・無ければ全文・空は空)', () => {
    expect(formatBoardShareMyScheduleStartTime('13:00-14:30')).toBe('13:00')
    expect(formatBoardShareMyScheduleStartTime('10:00-11:00')).toBe('10:00')
    expect(formatBoardShareMyScheduleStartTime(' 16:20 - 17:50 ')).toBe('16:20')
    expect(formatBoardShareMyScheduleStartTime('1限')).toBe('1限')
    expect(formatBoardShareMyScheduleStartTime('')).toBe('')
  })

  it('同じ日の最初の行だけ true(日が変わると true)', () => {
    const days = [
      { dateKey: '2026-12-18', dateLabel: '12/18(金)', entries: [{ key: 'a' }, { key: 'b' }, { key: 'c' }] },
      { dateKey: '2026-12-19', dateLabel: '12/19(土)', entries: [{ key: 'd' }] },
    ]
    const rows = flagBoardShareMyScheduleRowStarts(days as never)
    expect(rows.map((row) => [row.entry.key, row.isDayStart, row.dateLabel])).toEqual([
      ['a', true, '12/18(金)'], ['b', false, '12/18(金)'], ['c', false, '12/18(金)'], ['d', true, '12/19(土)'],
    ])
  })
})
