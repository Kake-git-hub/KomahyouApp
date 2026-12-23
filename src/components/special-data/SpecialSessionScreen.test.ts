// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL as NodeURL } from 'node:url'
import { act, createElement, useState, type SetStateAction } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as xlsx from 'xlsx'
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { SpecialSessionRow } from './specialSessionModel'
import { buildSpecialSessionWorkbook, findSessionDateRangeConflict, formatSpecialSessionPeriodCell, parseSpecialSessionWorkbook, SpecialSessionScreen } from './SpecialSessionScreen'

const students: StudentRow[] = [
  {
    id: 's001',
    name: '青木 太郎',
    displayName: '青木太郎',
    email: 'aoki@example.com',
    entryDate: '2024-04-01',
    withdrawDate: '未定',
    birthDate: '2010-05-14',
  },
]

const teachers: TeacherRow[] = [
  {
    id: 't001',
    name: '田中講師',
    email: 'tanaka@example.com',
    entryDate: '2024-04-01',
    withdrawDate: '未定',
    subjectCapabilities: [{ subject: '数', maxGrade: '高3' }],
  },
]

const sessions: SpecialSessionRow[] = [
  {
    id: 'session_2026_spring',
    label: '2026 春期講習',
    startDate: '2026-03-23',
    endDate: '2026-04-05',
    studentInputs: {
      s001: {
        unavailableSlots: ['2026-03-24_2'],
        regularBreakSlots: ['2026-03-25_3'],
        subjectSlots: { 数: 2, 英: 1 },
        regularOnly: false,
        countSubmitted: true,
        updatedAt: '2026-03-20 12:00',
      },
    },
    teacherInputs: {
      t001: {
        unavailableSlots: ['2026-03-26_4'],
        countSubmitted: true,
        updatedAt: '2026-03-20 12:30',
      },
    },
    createdAt: '2026-03-15 09:00',
    updatedAt: '2026-03-20 12:45',
  },
]

describe('SpecialSessionScreen Excel workbook', () => {
  it('exports student and teacher input sheets', () => {
    const workbook = buildSpecialSessionWorkbook(xlsx, sessions, students, teachers)

    const studentRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['生徒日程入力'], { defval: '' })
    const teacherRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['講師日程入力'], { defval: '' })

    expect(studentRows).toEqual([
      expect.objectContaining({
        講習ID: 'session_2026_spring',
        講習名: '2026 春期講習',
        生徒ID: 's001',
        生徒名: '青木太郎',
        参加不可コマ: '2026-03-24_2',
        希望科目数: '英:1, 数:2',
        通常のみ: false,
        希望科目数提出済: true,
        入力更新日時: '2026/3/20 12:00',
      }),
    ])
    expect(teacherRows).toEqual([
      expect.objectContaining({
        講習ID: 'session_2026_spring',
        講習名: '2026 春期講習',
        講師ID: 't001',
        講師名: '田中講師',
        参加不可コマ: '2026-03-26_4',
        講師予定提出済: true,
      }),
    ])
  })

  it('imports student and teacher input sheets', () => {
    const workbook = xlsx.utils.book_new()

    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet([
      {
        講習ID: 'session_2026_spring',
        講習名: '2026 春期講習',
        開始日: '2026/3/23',
        終了日: '2026/4/5',
        作成日時: '2026/3/15 09:00',
        更新日時: '2026/3/21 10:00',
      },
    ]), '特別講習')

    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet([
      {
        講習ID: 'session_2026_spring',
        講習名: '2026 春期講習',
        生徒ID: 's001',
        生徒名: '青木太郎',
        参加不可コマ: '2026-03-24_2, 2026-03-27_1',
        希望科目数: '数:2, 英:1',
        通常のみ: false,
        希望科目数提出済: true,
        入力更新日時: '2026/3/21 10:30',
      },
    ]), '生徒日程入力')

    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet([
      {
        講習ID: 'session_2026_spring',
        講習名: '2026 春期講習',
        講師ID: 't001',
        講師名: '田中講師',
        参加不可コマ: '2026-03-26_4',
        講師予定提出済: true,
        入力更新日時: '2026/3/21 10:40',
      },
    ]), '講師日程入力')

    const parsed = parseSpecialSessionWorkbook(xlsx, workbook, [])

    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toEqual(expect.objectContaining({
      id: 'session_2026_spring',
      label: '2026 春期講習',
      startDate: '2026-03-23',
      endDate: '2026-04-05',
    }))
    expect(parsed[0]?.studentInputs.s001).toEqual({
      unavailableSlots: ['2026-03-24_2', '2026-03-27_1'],
      // 「後から出席可能に変更」(黄色)は Excel 往復の対象外。既存値が無ければ空で保全(2026-07-18)。
      reopenedSlots: [],
      regularBreakSlots: [],
      subjectSlots: { 数: 2, 英: 1 },
      regularOnly: false,
      countSubmitted: true,
      updatedAt: '2026-03-21 10:30',
    })
    expect(parsed[0]?.teacherInputs.t001).toEqual({
      unavailableSlots: ['2026-03-26_4'],
      reopenedSlots: [],
      countSubmitted: true,
      updatedAt: '2026-03-21 10:40',
    })
  })
})

describe('findSessionDateRangeConflict', () => {
  it('detects overlapping special session ranges', () => {
    const conflict = findSessionDateRangeConflict(sessions, {
      id: 'session_2026_summer',
      label: '2026 夏期講習',
      startDate: '2026-04-01',
      endDate: '2026-04-10',
    })

    expect(conflict?.id).toBe('session_2026_spring')
  })

  it('allows adjacent non-overlapping special session ranges', () => {
    const conflict = findSessionDateRangeConflict(sessions, {
      id: 'session_2026_summer',
      label: '2026 夏期講習',
      startDate: '2026-04-06',
      endDate: '2026-04-20',
    })

    expect(conflict).toBeNull()
  })
})

describe('SpecialSessionScreen 編集パネルの案内文（回帰: 死んだ別タブ導線）', () => {
  // 別タブ経路は TODO1（v1.5.378 系）で撤去済み。編集パネル内に取り残されていた死んだ案内文
  // 「…別タブで開きます。」を日程表/QR 案内へ統一した（監査 A1/C1・オーナー確定 2026-07-04）。
  // 巻き戻り防止のため、ソースに廃止済み文言が復活していないことを検証する。
  const source = readFileSync(fileURLToPath(new NodeURL('./SpecialSessionScreen.tsx', import.meta.url)), 'utf8')

  it('編集パネルの案内文に廃止済みの「別タブ」導線への言及が含まれない', () => {
    expect(source).not.toContain('別タブで開きます')
    expect(source).not.toMatch(/期間帯をクリックすると別タブ/)
  })

  it('登録経路の案内は日程表とQRに統一され、画面上部の1か所だけに出る(一覧下の重複注記は削除済み)', () => {
    expect(source).toContain('欠席不可コマ・希望科目数は日程表とQRから登録します')
    expect(source.split('日程表とQRから登録します').length - 1).toBe(1)
    expect(source).not.toContain('欠席不可コマ・希望科目数の登録は日程表（生徒/講師）とQRから行います')
  })

  it('文言の整理(オーナー確定 2026-10): 削除確認は全角「？」・入力例に「テスト」を付けない', () => {
    expect(source).toContain('この特別講習データを削除します。よろしいですか？')
    expect(source).not.toContain('この特別講習データを削除します。よろしいですか。')
    expect(source).toContain('placeholder="2027 春期講習"')
    expect(source).not.toContain('春期講習テスト')
  })
})

// ── 学年ごとの講習期間(spec-special-session-submission §A-2・計画 docs/plan-2026-12-04-lecture-grade-periods.md 作業 2) ──
// 作成・編集欄はフラグ lectureGradePeriods(gradePeriodsEnabled)で出し分ける。一覧・Excel・保存した講習の形はデータで決まる。
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type ScreenOptions = {
  initialSessions?: SpecialSessionRow[]
  gradePeriodsEnabled?: boolean
  teacherOnlyEnabled?: boolean
  confirmStudentPeriodChange?: (before: SpecialSessionRow, after: SpecialSessionRow) => boolean
}

function blankSession(id: string, label: string, startDate: string, endDate: string, extra: Partial<SpecialSessionRow> = {}): SpecialSessionRow {
  return { id, label, startDate, endDate, studentInputs: {}, teacherInputs: {}, createdAt: '2026-02-01 09:00', updatedAt: '2026-02-01 09:00', ...extra }
}

describe('学年ごとの講習期間', () => {
  let container: HTMLDivElement
  let root: Root
  let latestSessions: SpecialSessionRow[] = []

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 作成欄の初期値が「2026 春期講習 3/20〜4/7」になり、カレンダーが 3 月・4 月を出す日。
    vi.setSystemTime(new Date(2026, 1, 10, 10, 0))
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function renderScreen(options: ScreenOptions = {}) {
    latestSessions = options.initialSessions ?? []
    const record = (rows: SpecialSessionRow[]) => {
      latestSessions = rows
    }
    function Harness() {
      const [rows, setRows] = useState<SpecialSessionRow[]>(options.initialSessions ?? [])
      const handleUpdate = (action: SetStateAction<SpecialSessionRow[]>) => setRows((current) => {
        const next = typeof action === 'function' ? action(current) : action
        record(next)
        return next
      })
      return createElement(SpecialSessionScreen, {
        sessions: rows,
        students,
        teachers,
        onUpdateSessions: handleUpdate,
        onBackToBoard: () => {},
        onOpenBasicData: () => {},
        onOpenAutoAssignRules: () => {},
        onOpenBackupRestore: () => {},
        onLogout: () => {},
        teacherOnlyEnabled: options.teacherOnlyEnabled,
        gradePeriodsEnabled: options.gradePeriodsEnabled,
        confirmStudentPeriodChange: options.confirmStudentPeriodChange,
      })
    }
    act(() => root.render(createElement(Harness)))
  }

  const byTestId = (testId: string) => container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  const click = (testId: string) => {
    const element = byTestId(testId)
    if (!element) throw new Error(`not found: ${testId}`)
    act(() => element.click())
  }
  const statusText = () => byTestId('special-data-status')?.textContent ?? ''

  function openCreateFormWithGradeRow(grades: string[], startDate: string, endDate: string, rowIndex = 0) {
    if (!byTestId('special-data-create-form')) click('special-data-toggle-create-button')
    if (!byTestId('special-data-draft-grade-periods-body')) click('special-data-draft-grade-periods-toggle')
    click('special-data-draft-grade-period-add')
    for (const grade of grades) click(`special-data-draft-grade-period-${rowIndex}-grade-${grade}`)
    click(`special-data-draft-grade-period-${rowIndex}-date-${startDate}`)
    click(`special-data-draft-grade-period-${rowIndex}-date-${endDate}`)
  }

  it('フラグ OFF では作成欄に折りたたみが出ない', () => {
    renderScreen({ gradePeriodsEnabled: false })
    click('special-data-toggle-create-button')
    expect(byTestId('special-data-create-form')).not.toBeNull()
    expect(byTestId('special-data-draft-grade-periods-toggle')).toBeNull()
    expect(container.textContent).not.toContain('学年ごとに期間を変える')
  })

  it('フラグ ON では折りたたみが出て、既定は閉じている。講師専用のチェックを入れると消える', () => {
    renderScreen({ gradePeriodsEnabled: true, teacherOnlyEnabled: true })
    click('special-data-toggle-create-button')
    const toggle = byTestId('special-data-draft-grade-periods-toggle')
    expect(toggle?.textContent).toContain('学年ごとに期間を変える（指定しない学年は標準の期間）')
    expect(byTestId('special-data-draft-grade-periods-body')).toBeNull()
    click('special-data-draft-teacher-only')
    expect(byTestId('special-data-draft-grade-periods-toggle')).toBeNull()
  })

  it('中3 の行 3/20〜4/14 を足して作成すると、全体 3/20〜4/14・標準の期間 3/20〜4/7 で保存される', () => {
    renderScreen({ gradePeriodsEnabled: true })
    openCreateFormWithGradeRow(['中3'], '2026-03-20', '2026-04-14')
    expect(byTestId('special-data-draft-grade-periods-teacher-period')?.textContent).toBe('講師の期間: 3/20 〜 4/14（全学年を合わせた期間）')
    // 4/1 をまたぐので新学年の注記が出る(学年は開始日の旧学年で選ぶ)。
    expect(byTestId('special-data-draft-grade-periods-new-school-year')?.textContent).toBe('新学年では中3→高1')
    click('special-data-create-button')
    expect(latestSessions).toHaveLength(1)
    expect(latestSessions[0]).toEqual(expect.objectContaining({
      label: '2026 春期講習',
      startDate: '2026-03-20',
      endDate: '2026-04-14',
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    }))
  })

  it('行を足さずに作成した講習は項目を持たない(今と同じ形)', () => {
    renderScreen({ gradePeriodsEnabled: true })
    click('special-data-toggle-create-button')
    click('special-data-create-button')
    expect(latestSessions).toHaveLength(1)
    expect(latestSessions[0]).toEqual(expect.objectContaining({ startDate: '2026-03-20', endDate: '2026-04-07' }))
    expect('studentBasePeriod' in latestSessions[0]!).toBe(false)
    expect('gradePeriods' in latestSessions[0]!).toBe(false)
  })

  it('講師専用にした講習には、開いて入れた行があっても付けない', () => {
    renderScreen({ gradePeriodsEnabled: true, teacherOnlyEnabled: true })
    openCreateFormWithGradeRow(['中3'], '2026-03-20', '2026-04-14')
    click('special-data-draft-teacher-only')
    click('special-data-create-button')
    expect(latestSessions).toHaveLength(1)
    expect(latestSessions[0]).toEqual(expect.objectContaining({ teacherOnly: true, startDate: '2026-03-20', endDate: '2026-04-07' }))
    expect('gradePeriods' in latestSessions[0]!).toBe(false)
  })

  it('中3 を 2 つの行に入れると作成できず、検査の文が出る', () => {
    renderScreen({ gradePeriodsEnabled: true })
    openCreateFormWithGradeRow(['中3'], '2026-03-20', '2026-04-14', 0)
    openCreateFormWithGradeRow(['中2', '中3'], '2026-03-23', '2026-04-10', 1)
    click('special-data-create-button')
    expect(latestSessions).toHaveLength(0)
    expect(statusText()).toBe('中3 が 2 つの行に入っています。')
  })

  it('「この行を消す」で行が消え、残りの行だけで保存される', () => {
    renderScreen({ gradePeriodsEnabled: true })
    openCreateFormWithGradeRow(['中3'], '2026-03-20', '2026-04-14', 0)
    openCreateFormWithGradeRow(['中3'], '2026-03-23', '2026-04-10', 1)
    click('special-data-draft-grade-period-1-remove')
    click('special-data-create-button')
    expect(latestSessions[0]?.gradePeriods).toEqual([{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }])
  })

  it('全体の期間が別の講習と 1 日重なると作成できない(標準の期間だけなら重ならなくても)', () => {
    const other = blankSession('session_other', '2026 春期特訓', '2026-04-14', '2026-04-20')
    renderScreen({ gradePeriodsEnabled: true, initialSessions: [other] })
    openCreateFormWithGradeRow(['中3'], '2026-03-20', '2026-04-14')
    click('special-data-create-button')
    expect(latestSessions).toEqual([other])
    expect(statusText()).toBe('「2026 春期特訓」と講習期間が重複しています。同期間の特別講習は作成できません。')
  })

  it('一覧の期間の欄に学年ごとの期間を添える(標準の期間＋（中3: 〜4/14）)', () => {
    const session = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-14', {
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    })
    expect(formatSpecialSessionPeriodCell(session)).toBe('2026-03-20 〜 2026-04-07（中3: 〜4/14）')
    // 項目の無い講習は今と同じ。
    expect(formatSpecialSessionPeriodCell(blankSession('a', 'x', '2026-03-20', '2026-04-07'))).toBe('2026-03-20 〜 2026-04-07')
    expect(formatSpecialSessionPeriodCell(blankSession('b', 'y', '', ''))).toBe('未設定')
    renderScreen({ gradePeriodsEnabled: false, initialSessions: [session] })
    expect(byTestId('special-data-sessions-table')?.textContent).toContain('（中3: 〜4/14）')
  })

  it('フラグ OFF の教室でも、項目のある講習を編集保存すると項目が残り、標準の期間の変更で全体が計算し直される', () => {
    const session = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-14', {
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    })
    renderScreen({ gradePeriodsEnabled: false, initialSessions: [session] })
    click('special-data-edit-session-session_grade')
    expect(byTestId('special-data-session-session_grade-grade-periods-toggle')).toBeNull()
    // 名前だけ変えて保存 → 項目はそのまま。
    const input = byTestId('special-data-session-label-session_grade') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, '2026 春期講習A')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click('special-data-edit-session-session_grade')
    expect(latestSessions[0]).toEqual(expect.objectContaining({
      label: '2026 春期講習A',
      startDate: '2026-03-20',
      endDate: '2026-04-14',
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    }))
    // 期間のカレンダーは標準の期間を変える。3/18〜4/16 にすると全体も 3/18〜4/16。
    click('special-data-edit-session-session_grade')
    click('special-data-session-period-session_grade-2026-03-18')
    click('special-data-session-period-session_grade-2026-04-16')
    click('special-data-edit-session-session_grade')
    expect(latestSessions[0]).toEqual(expect.objectContaining({
      startDate: '2026-03-18',
      endDate: '2026-04-16',
      studentBasePeriod: { startDate: '2026-03-18', endDate: '2026-04-16' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    }))
  })

  it('フラグ ON の編集で行を全部消すと、項目ごと消えて全体の期間 = 標準の期間に戻る', () => {
    const session = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-14', {
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    })
    renderScreen({ gradePeriodsEnabled: true, initialSessions: [session] })
    click('special-data-edit-session-session_grade')
    // 行のある講習は開いた状態で出す(行が隠れたまま保存されないように)。
    expect(byTestId('special-data-session-session_grade-grade-periods-body')).not.toBeNull()
    click('special-data-session-session_grade-grade-period-0-remove')
    click('special-data-edit-session-session_grade')
    expect(latestSessions[0]).toEqual(expect.objectContaining({ startDate: '2026-03-20', endDate: '2026-04-07' }))
    expect('studentBasePeriod' in latestSessions[0]!).toBe(false)
    expect('gradePeriods' in latestSessions[0]!).toBe(false)
  })

  it('編集の保存の直前に confirmStudentPeriodChange(before, after) を呼び、false なら保存しない(元に戻す)', () => {
    const session = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-07')
    const confirm = vi.fn(() => false)
    renderScreen({ gradePeriodsEnabled: true, initialSessions: [session], confirmStudentPeriodChange: confirm })
    click('special-data-edit-session-session_grade')
    click('special-data-session-session_grade-grade-periods-toggle')
    click('special-data-session-session_grade-grade-period-add')
    click('special-data-session-session_grade-grade-period-0-grade-中3')
    click('special-data-session-session_grade-grade-period-0-date-2026-03-20')
    click('special-data-session-session_grade-grade-period-0-date-2026-04-14')
    click('special-data-edit-session-session_grade')
    expect(confirm).toHaveBeenCalledTimes(1)
    const [before, after] = confirm.mock.calls[0] as unknown as [SpecialSessionRow, SpecialSessionRow]
    expect(before).toEqual(expect.objectContaining({ startDate: '2026-03-20', endDate: '2026-04-07' }))
    expect(after).toEqual(expect.objectContaining({ startDate: '2026-03-20', endDate: '2026-04-14', gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }] }))
    expect(latestSessions[0]).toEqual(expect.objectContaining({ startDate: '2026-03-20', endDate: '2026-04-07' }))
    expect('gradePeriods' in latestSessions[0]!).toBe(false)
    expect(statusText()).toBe('特別講習データの変更を取り消しました。')
    // 取り消すと編集欄の行も編集前(行なし)に戻る。もう一度入れて true なら保存される。
    expect(byTestId('special-data-session-session_grade-grade-period-0')).toBeNull()
    confirm.mockReturnValue(true)
    click('special-data-session-session_grade-grade-period-add')
    click('special-data-session-session_grade-grade-period-0-grade-中3')
    click('special-data-session-session_grade-grade-period-0-date-2026-03-20')
    click('special-data-session-session_grade-grade-period-0-date-2026-04-14')
    click('special-data-edit-session-session_grade')
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(latestSessions[0]).toEqual(expect.objectContaining({ endDate: '2026-04-14', studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' } }))
  })

  it('Excel の取り込みで、同じ講習の studentBasePeriod / gradePeriods が残り、開始日・終了日は標準の期間として全体を計算し直す。新しく増えた講習には付かない', () => {
    const existing = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-14', {
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    })
    // 書き出しの開始日・終了日は標準の期間(取り込みで標準として読むので、往復しても標準が全体へ広がらない)。
    const exported = buildSpecialSessionWorkbook(xlsx, [existing], students, teachers)
    const exportedRows = xlsx.utils.sheet_to_json<Record<string, unknown>>(exported.Sheets['特別講習'], { defval: '', raw: false })
    expect(exportedRows[0]).toEqual(expect.objectContaining({ 講習ID: 'session_grade' }))
    expect(parseSpecialSessionWorkbook(xlsx, exported, [existing])[0]).toEqual(expect.objectContaining({
      startDate: '2026-03-20',
      endDate: '2026-04-14',
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
    }))

    const workbook = xlsx.utils.book_new()
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet([
      { 講習ID: 'session_grade', 講習名: '2026 春期講習', 開始日: '2026/3/18', 終了日: '2026/4/8', 作成日時: '', 更新日時: '' },
      { 講習ID: '', 講習名: '2026 夏期講習', 開始日: '2026/7/21', 終了日: '2026/8/28', 作成日時: '', 更新日時: '' },
    ]), '特別講習')
    const parsed = parseSpecialSessionWorkbook(xlsx, workbook, [existing])
    expect(parsed[0]).toEqual(expect.objectContaining({
      id: 'session_grade',
      startDate: '2026-03-18',
      endDate: '2026-04-14',
      studentBasePeriod: { startDate: '2026-03-18', endDate: '2026-04-08' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    }))
    expect(parsed[1]).toEqual(expect.objectContaining({ label: '2026 夏期講習', startDate: '2026-07-21', endDate: '2026-08-28' }))
    expect('gradePeriods' in parsed[1]!).toBe(false)
    expect('studentBasePeriod' in parsed[1]!).toBe(false)
  })

  // 学年の行の「前月」「次月」(確認リスト gp-1・2026-12-23)。表示月は画面だけの状態で、行ごとに独立。
  const monthHeads = (testId: string) => Array.from(byTestId(testId)!.querySelectorAll('.special-session-calendar-head')).map((head) => head.textContent)
  const topMonthHeads = (dateTestId: string) => Array.from(byTestId(dateTestId)!.closest('.special-session-calendar-grid')!.querySelectorAll('.special-session-calendar-head')).map((head) => head.textContent)

  it('作成欄の行の「次月」はその行だけ月を送り、出した月の日付を終了日にして保存できる。「前月」で戻る', () => {
    renderScreen({ gradePeriodsEnabled: true })
    openCreateFormWithGradeRow(['中2'], '2026-03-23', '2026-04-10', 0)
    click('special-data-draft-grade-period-add')
    click('special-data-draft-grade-period-1-grade-中3')
    click('special-data-draft-grade-period-1-next-month')
    expect(monthHeads('special-data-draft-grade-period-1')).toEqual(['2026年4月', '2026年5月'])
    expect(monthHeads('special-data-draft-grade-period-0')).toEqual(['2026年3月', '2026年4月'])
    expect(topMonthHeads('special-data-period-date-2026-03-20')).toEqual(['2026年3月', '2026年4月'])
    click('special-data-draft-grade-period-1-prev-month')
    expect(monthHeads('special-data-draft-grade-period-1')).toEqual(['2026年3月', '2026年4月'])
    click('special-data-draft-grade-period-1-date-2026-03-20')
    click('special-data-draft-grade-period-1-next-month')
    click('special-data-draft-grade-period-1-date-2026-05-08')
    click('special-data-create-button')
    expect(latestSessions[0]?.endDate).toBe('2026-05-08')
    expect(latestSessions[0]?.gradePeriods).toStrictEqual([
      { grades: ['中2'], startDate: '2026-03-23', endDate: '2026-04-10' },
      { grades: ['中3'], startDate: '2026-03-20', endDate: '2026-05-08' },
    ])
  })

  it('編集欄の行でも「前月」「次月」が効き、講習期間のカレンダーは動かない', () => {
    const session = blankSession('session_grade', '2026 春期講習', '2026-03-20', '2026-04-14', {
      studentBasePeriod: { startDate: '2026-03-20', endDate: '2026-04-07' },
      gradePeriods: [{ grades: ['中3'], startDate: '2026-03-20', endDate: '2026-04-14' }],
    })
    renderScreen({ gradePeriodsEnabled: true, initialSessions: [session] })
    click('special-data-edit-session-session_grade')
    const rowId = 'special-data-session-session_grade-grade-period-0'
    click(`${rowId}-prev-month`)
    expect(monthHeads(rowId)).toEqual(['2026年2月', '2026年3月'])
    expect(topMonthHeads('special-data-session-period-session_grade-2026-03-20')).toEqual(['2026年3月', '2026年4月'])
    click(`${rowId}-next-month`)
    click(`${rowId}-next-month`)
    expect(monthHeads(rowId)).toEqual(['2026年4月', '2026年5月'])
  })

  it('上のカレンダーの月を送ると、押していない行は一緒に動き、押した行は動かない', () => {
    renderScreen({ gradePeriodsEnabled: true })
    click('special-data-toggle-create-button')
    click('special-data-draft-grade-periods-toggle')
    for (let count = 0; count < 2; count += 1) click('special-data-draft-grade-period-add')
    click('special-data-draft-grade-period-1-next-month')
    const topNext = Array.from(byTestId('special-data-create-form')!.querySelectorAll('button')).find((button) => button.textContent === '次月')!
    for (let count = 0; count < 2; count += 1) act(() => { topNext.click() })
    expect(monthHeads('special-data-draft-grade-period-0')).toEqual(['2026年5月', '2026年6月'])
    expect(monthHeads('special-data-draft-grade-period-1')).toEqual(['2026年4月', '2026年5月'])
  })

  it('行を消しても、残りの行の表示月はずれない', () => {
    renderScreen({ gradePeriodsEnabled: true })
    click('special-data-toggle-create-button')
    click('special-data-draft-grade-periods-toggle')
    for (let count = 0; count < 3; count += 1) click('special-data-draft-grade-period-add')
    click('special-data-draft-grade-period-0-prev-month')
    click('special-data-draft-grade-period-2-next-month')
    click('special-data-draft-grade-period-0-remove')
    expect(monthHeads('special-data-draft-grade-period-0')).toEqual(['2026年3月', '2026年4月'])
    expect(monthHeads('special-data-draft-grade-period-1')).toEqual(['2026年4月', '2026年5月'])
    // 消したあとに足した行は、上のカレンダーと同じ月で始まる。
    click('special-data-draft-grade-period-1-remove')
    click('special-data-draft-grade-period-add')
    expect(monthHeads('special-data-draft-grade-period-1')).toEqual(['2026年3月', '2026年4月'])
  })
})
