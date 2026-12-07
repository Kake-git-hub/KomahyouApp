// 空フォーマット印刷の「集団授業の行を入れる」チェックと「コマを押して灰色にする」(Issue #92・2026-12-07 オーナー決定)。
// 計画: docs/plan-2026-12-07-empty-format-group-toggle-and-shading.md
// 生成した生徒日程表を jsdom で動かし、「空フォーマット印刷」ボタンで開くタブの HTML を取り出して、
// そのタブの埋め込みスクリプトも jsdom で実際に動かす(テンプレートリテラル内のエスケープ崩れも同時に捕まえる)。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openStudentScheduleHtml } from './scheduleHtml'
import type { StudentRow } from '../components/basic-data/basicDataModel'
import type { SlotCell } from '../components/schedule-board/types'
import type { GroupClassEntryMap } from '../components/schedule-board/groupClass'

// 2026-12-07 時点で 2011-06-01 生まれ = 中3・2012-06-01 生まれ = 中2
const middle3: StudentRow = { id: 's_m3', name: '生徒A', displayName: '生徒A', email: '', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2011-06-01' }
const middle2: StudentRow = { id: 's_m2', name: '生徒B', displayName: '生徒B', email: '', entryDate: '2025-04-01', withdrawDate: '未定', birthDate: '2012-06-01' }

// 2026-12-14(月)〜12-17(木)・12-16 は休校日・1 限と 2 限
const DATE_KEYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']
const HOLIDAY = '2026-12-16'

function buildCells(): SlotCell[] {
  const cells: SlotCell[] = []
  for (const dateKey of DATE_KEYS) {
    for (const slotNumber of [1, 2]) {
      cells.push({ id: `${dateKey}_${slotNumber}`, dateKey, dayLabel: '', dateLabel: '', slotLabel: `${slotNumber}限`, slotNumber, timeLabel: slotNumber === 1 ? '13:00-14:30' : '14:40-16:10', isOpenDay: dateKey !== HOLIDAY, desks: [] } as SlotCell)
    }
  }
  return cells
}

const GROUP_ENTRIES: GroupClassEntryMap = {
  '2026-12-15_1': { dateKey: '2026-12-15', band: 1, subject: '集団理科', teacherName: '講師A', absentStudentIds: [], addedStudentIds: [] },
}

function renderStudentScheduleHtml(personId: string, groupClassEntries: GroupClassEntryMap): string {
  const write = vi.fn()
  const popup = { closed: false, document: { open() {}, write, close() {} }, focus() {}, postMessage() {} } as unknown as Window
  vi.stubGlobal('window', {
    location: { origin: 'https://komahyouapp-prod.web.app' },
    open: () => popup,
    setTimeout: (callback: () => void) => { callback(); return 0 },
  })
  openStudentScheduleHtml({
    cells: buildCells(),
    students: [middle3, middle2],
    regularLessons: [],
    defaultStartDate: DATE_KEYS[0]!,
    defaultEndDate: DATE_KEYS[DATE_KEYS.length - 1]!,
    defaultPersonId: personId,
    titleLabel: 'テスト',
    classroomSettings: { closedWeekdays: [], holidayDates: [HOLIDAY], forceOpenDates: [] },
    groupClassEntries,
    targetWindow: popup,
  })
  const html = write.mock.calls[0]?.[0] as string
  vi.unstubAllGlobals()
  return html
}

type MemoryStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; keys(): string[] }
function createMemoryStorage(): MemoryStorage {
  const map = new Map<string, string>()
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    keys: () => Array.from(map.keys()),
  }
}

async function loadJsdom() {
  const jsdomModuleName = 'jsdom'
  return await import(/* @vite-ignore */ jsdomModuleName)
}

// 生徒日程表を動かして「空フォーマット印刷」を押し、開いたタブに書かれた HTML を返す。
async function openEmptyFormatHtml(personId: string, groupClassEntries: GroupClassEntryMap = GROUP_ENTRIES): Promise<string> {
  const html = renderStudentScheduleHtml(personId, groupClassEntries)
  const { JSDOM, VirtualConsole } = await loadJsdom()
  const virtualConsole = new VirtualConsole()
  const errors: string[] = []
  virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message))
  let written = ''
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    virtualConsole,
    url: 'https://komahyouapp-prod.web.app/',
    beforeParse(window: Window) {
      ;(window as unknown as { open: () => unknown }).open = () => ({
        document: { open() {}, write(chunk: string) { written += chunk }, close() {} },
      })
    },
  })
  const button = dom.window.document.getElementById('schedule-empty-format-button') as HTMLButtonElement | null
  expect(button).toBeTruthy()
  button!.click()
  expect(errors).toEqual([])
  expect(written).toContain('空フォーマット印刷')
  dom.window.close()
  return written
}

// 空フォーマットのタブの HTML を動かす(opener の localStorage を差し替えて保存先を観察する)。
async function runEmptyFormatTab(html: string, storage: MemoryStorage) {
  const { JSDOM, VirtualConsole } = await loadJsdom()
  const virtualConsole = new VirtualConsole()
  const errors: string[] = []
  virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message))
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    virtualConsole,
    url: 'https://komahyouapp-prod.web.app/',
    beforeParse(window: Window) {
      Object.defineProperty(window, 'opener', { value: { localStorage: storage }, configurable: true })
    },
  })
  const document = dom.window.document as Document
  const cell = (dateKey: string, slot: number) => document.querySelector(`[data-empty-format-slot="${dateKey}_${slot}"]`) as HTMLElement | null
  const shadedKeys = () => Array.from(document.querySelectorAll('[data-empty-format-slot].is-unavailable')).map((el) => el.getAttribute('data-empty-format-slot')).sort()
  const shadingKey = () => storage.keys().find((key) => key.endsWith('empty-format:shaded-slots'))
  const stored = () => {
    const key = shadingKey()
    return key ? (JSON.parse(storage.getItem(key) || '[]') as string[]).slice().sort() : []
  }
  return { dom, document, errors, cell, shadedKeys, stored, shadingKey }
}

describe('空フォーマット: 集団授業の行を入れる(Issue #92)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('中3 以外の生徒で開くとチェックはオフで、集団の行と集理・集社は隠す印が付く', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = await openEmptyFormatHtml('s_m2')
    const tab = await runEmptyFormatTab(html, createMemoryStorage())
    expect(tab.errors).toEqual([])
    const toggle = tab.document.getElementById('empty-format-group-toggle') as HTMLInputElement | null
    expect(toggle).toBeTruthy()
    expect(toggle!.checked).toBe(false)
    expect(toggle!.closest('.print-only-hidden')).toBeTruthy()
    expect(tab.document.body.classList.contains('empty-format-hide-group')).toBe(true)
    // 行そのものは出力し、印(クラス)で隠す。
    expect(tab.document.querySelectorAll('tr.group-class-row.empty-format-group-row').length).toBe(2)
    const countLabels = Array.from(tab.document.querySelectorAll('tr.empty-format-group-count td:first-child')).map((el) => el.textContent)
    expect(countLabels).toEqual(['集理', '集社'])
    // 画面にも印刷にも効く隠し方(@media に閉じない)。
    expect(html).toContain('body.empty-format-hide-group .empty-format-group-row')
    expect(html).toContain('body.empty-format-hide-group .empty-format-group-count')
  })

  it('中3 の生徒で開くとチェックはオンで、集団の行は隠れない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = await openEmptyFormatHtml('s_m3')
    const tab = await runEmptyFormatTab(html, createMemoryStorage())
    const toggle = tab.document.getElementById('empty-format-group-toggle') as HTMLInputElement
    expect(toggle.checked).toBe(true)
    expect(tab.document.body.classList.contains('empty-format-hide-group')).toBe(false)
  })

  it('チェックの切り替えで隠す印が付いたり外れたりする(オン→オフ→オン)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = await openEmptyFormatHtml('s_m3')
    const tab = await runEmptyFormatTab(html, createMemoryStorage())
    const toggle = tab.document.getElementById('empty-format-group-toggle') as HTMLInputElement
    const change = () => toggle.dispatchEvent(new tab.dom.window.Event('change', { bubbles: true }))
    toggle.checked = false
    change()
    expect(tab.document.body.classList.contains('empty-format-hide-group')).toBe(true)
    toggle.checked = true
    change()
    expect(tab.document.body.classList.contains('empty-format-hide-group')).toBe(false)
    expect(tab.errors).toEqual([])
  })

  it('表示期間に集団コマが無いときはチェックも集団の行も出さない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = await openEmptyFormatHtml('s_m2', {})
    const tab = await runEmptyFormatTab(html, createMemoryStorage())
    expect(tab.document.getElementById('empty-format-group-toggle')).toBeNull()
    expect(tab.document.querySelectorAll('tr.group-class-row').length).toBe(0)
    expect(tab.document.querySelectorAll('tr.empty-format-group-count').length).toBe(0)
    expect(tab.document.body.classList.contains('empty-format-hide-group')).toBe(false)
  })
})

describe('空フォーマット: コマを押して灰色にする(Issue #92)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function openTab(storage = createMemoryStorage()) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = await openEmptyFormatHtml('s_m3')
    return { html, tab: await runEmptyFormatTab(html, storage), storage }
  }

  it('対象は休校日以外の通常のコマだけ(休校日・集団の行には目印を付けない)・押せるようにする', async () => {
    const { html, tab } = await openTab()
    const keys = Array.from(tab.document.querySelectorAll('[data-empty-format-slot]')).map((el) => el.getAttribute('data-empty-format-slot')).sort()
    expect(keys).toEqual(['2026-12-14_1', '2026-12-14_2', '2026-12-15_1', '2026-12-15_2', '2026-12-17_1', '2026-12-17_2'])
    expect(tab.document.querySelectorAll('tr.group-class-row [data-empty-format-slot]').length).toBe(0)
    expect(tab.document.querySelectorAll('[data-empty-format-row]').length).toBe(2)
    expect(tab.document.querySelectorAll('[data-empty-format-col]').length).toBe(3)
    expect(html).toContain('[data-empty-format-slot],[data-empty-format-row],[data-empty-format-col]{pointer-events:auto;cursor:pointer;}')
    // 灰色は既存の is-unavailable。印刷でも色が出る指定(@media print の !important)がタブへ写した style に入っている。
    const printCss = html.slice(html.indexOf('@media print'))
    expect(printCss).toMatch(/\.slot-cell\.is-unavailable,\s*\.slot-button\.is-unavailable,\s*\.header-toggle\.is-unavailable \{\s*background: #d1d6dc !important;/)
    // 説明の一言と「塗りをすべて消す」は印刷に出ない場所にある。
    const toolbar = tab.document.querySelector('.empty-format-toolbar.print-only-hidden') as HTMLElement
    expect(toolbar.textContent).toContain('コマを押すと灰色(授業なし)にできます。時限・日付を押すとまとめて塗れます。')
    expect(toolbar.querySelector('#empty-format-clear-shading')?.textContent).toBe('塗りをすべて消す')
  })

  it('コマを押すと灰色になって保存され、もう一度押すと白へ戻る', async () => {
    const { tab } = await openTab()
    tab.cell('2026-12-14', 1)!.click()
    expect(tab.shadedKeys()).toEqual(['2026-12-14_1'])
    expect(tab.stored()).toEqual(['2026-12-14_1'])
    tab.cell('2026-12-14', 1)!.click()
    expect(tab.shadedKeys()).toEqual([])
    expect(tab.stored()).toEqual([])
    expect(tab.errors).toEqual([])
  })

  it('時限の見出しはその行を、日付の見出しはその列をまとめて切り替える(全部灰色→全部白・それ以外→全部灰色)', async () => {
    const { tab } = await openTab()
    const row1 = tab.document.querySelector('[data-empty-format-row="1"]') as HTMLElement
    tab.cell('2026-12-14', 1)!.click()
    row1.click()
    expect(tab.shadedKeys()).toEqual(['2026-12-14_1', '2026-12-15_1', '2026-12-17_1'])
    row1.click()
    expect(tab.shadedKeys()).toEqual([])
    const col15 = tab.document.querySelector('[data-empty-format-col="2026-12-15"]') as HTMLElement
    col15.click()
    expect(tab.shadedKeys()).toEqual(['2026-12-15_1', '2026-12-15_2'])
    col15.click()
    expect(tab.shadedKeys()).toEqual([])
    expect(tab.stored()).toEqual([])
  })

  it('休校日のセルは押しても日付見出しを押しても変わらない', async () => {
    const { tab } = await openTab()
    const holidayCell = tab.document.querySelector(`tbody tr:not(.group-class-row) td.is-holiday`) as HTMLElement
    expect(holidayCell).toBeTruthy()
    holidayCell.click()
    // 休校日の日付見出しには押せる目印(data-empty-format-col)を付けない。開校日には付く。
    expect(tab.document.querySelector(`[data-empty-format-col="${HOLIDAY}"]`)).toBeNull()
    expect(tab.document.querySelector('th.holiday-col[data-empty-format-col]')).toBeNull()
    expect(tab.document.querySelector('[data-empty-format-col="2026-12-15"]')).toBeTruthy()
    expect(tab.document.querySelectorAll('td.is-holiday.is-unavailable').length).toBe(0)
    expect(tab.stored()).toEqual([])
  })

  it('開き直すと塗りを復元し、「塗りをすべて消す」は表示中の期間だけ消す', async () => {
    const storage = createMemoryStorage()
    const first = await openTab(storage)
    first.tab.cell('2026-12-15', 2)!.click()
    const key = first.tab.shadingKey()!
    expect(key).toMatch(/^schedule-shared:.*:global:empty-format:shaded-slots$/)
    // 別の期間の記録を足しておく(消さずに残す)。
    storage.setItem(key, JSON.stringify(['2026-12-15_2', '2027-01-05_1']))

    const second = await runEmptyFormatTab(first.html, storage)
    expect(second.shadedKeys()).toEqual(['2026-12-15_2'])
    ;(second.document.getElementById('empty-format-clear-shading') as HTMLButtonElement).click()
    expect(second.shadedKeys()).toEqual([])
    expect(second.stored()).toEqual(['2027-01-05_1'])
    expect(second.errors).toEqual([])
  })

  it('壊れた保存内容でも止まらない', async () => {
    const storage = createMemoryStorage()
    const first = await openTab(storage)
    first.tab.cell('2026-12-14', 1)!.click()
    storage.setItem(first.tab.shadingKey()!, '{broken')
    const second = await runEmptyFormatTab(first.html, storage)
    expect(second.errors).toEqual([])
    expect(second.shadedKeys()).toEqual([])
    second.cell('2026-12-14', 2)!.click()
    expect(second.stored()).toEqual(['2026-12-14_2'])
  })

  it('空フォーマットのタブの埋め込みスクリプトはすべて構文として正しい', async () => {
    const { html } = await openTab()
    const blocks = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), (match) => match[1])
    expect(blocks.length).toBeGreaterThanOrEqual(3)
    for (const block of blocks) expect(() => new Function(block!)).not.toThrow()
  })

  it('空フォーマットでない生徒日程表(画面)には目印も隠す印も付かない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T03:00:00Z'))
    const html = renderStudentScheduleHtml('s_m3', GROUP_ENTRIES)
    const { JSDOM, VirtualConsole } = await loadJsdom()
    const virtualConsole = new VirtualConsole()
    const errors: string[] = []
    virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message))
    const dom = new JSDOM(html, { runScripts: 'dangerously', virtualConsole, url: 'https://komahyouapp-prod.web.app/' })
    const document = dom.window.document as Document
    expect(errors).toEqual([])
    expect(document.querySelectorAll('.sheet').length).toBe(1)
    // 中3 の生徒日程表には集団の行が出る(今までどおり)が、空フォーマット専用の印は付かない。
    expect(document.querySelectorAll('tr.group-class-row').length).toBe(2)
    expect(document.querySelectorAll('[data-empty-format-slot],[data-empty-format-row],[data-empty-format-col],.empty-format-group-row,.empty-format-group-count').length).toBe(0)
    dom.window.close()
  })
})
