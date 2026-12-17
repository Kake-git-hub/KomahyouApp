// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SlotCell } from '../components/schedule-board/types'

// html2canvas / jsPDF は実際のキャンバス描画・PDF生成を行うため、DOMを見るだけのテストでは
// スタブに差し替える(item 2/3 用)。トップレベルで mock を宣言し、対象モジュールは動的 import で
// mock 適用後に読み込む(vi.mock は hoisted されるが、captured* の参照を後から差し替えるため関数経由にする)。
const html2canvasMock = vi.fn(async (element: HTMLElement, _options?: { scale: number }) => {
  return {
    width: 100,
    height: 100,
    toDataURL: () => 'data:image/png;base64,',
    __capturedElement: element,
  } as unknown as HTMLCanvasElement
})

vi.mock('html2canvas', () => ({
  default: function html2canvasStub(...args: Parameters<typeof html2canvasMock>) {
    return html2canvasMock(...args)
  },
}))

class JsPdfStub {
  internal = { pageSize: { getWidth: () => 297, getHeight: () => 420 } }
  addImage = vi.fn()
  addPage = vi.fn()
  save = vi.fn()
}

vi.mock('jspdf', () => ({
  default: JsPdfStub,
}))

const {
  pruneBoardTableForSelection,
  exportBoardPdfSelection,
  lockStudentInnerHeightForPdf,
  studentInnerContentOverflows,
  PDF_LOCKED_INNER_HEIGHT_ATTRIBUTE,
  singleLineTextOverflows,
  clearGroupSubjectPlaceholdersForPdf,
  PDF_GROUP_SUBJECT_EMPTY_CLASS,
  pdfMemoTextOverflows,
} = await import('./pdf')
const {
  boardPrintCellKey,
  buildBoardPrintGrid,
  createInitialBoardPrintChecked,
  resolveBoardPrintSelection,
} = await import('./boardPrintSelection')

// BoardGrid.tsx と同じクラス構造・data 属性の合成テーブルを作る。
// (thead: 特別講習帯行 / 曜日ヘッダー colSpan=4 / 席・講師・生徒・生徒 の小見出し,
//  tbody: 集団行 + 時限 × 机行。時限ラベルは rowSpan=机数)
const DAYS = [
  { dateKey: '2026-09-14', isOpenDay: true },
  { dateKey: '2026-09-15', isOpenDay: false },
  { dateKey: '2026-09-16', isOpenDay: true },
  { dateKey: '2026-09-17', isOpenDay: true },
]
const SLOTS = [1, 2, 3]
const DESK_COUNT = 2

function buildCells(): SlotCell[] {
  const cells: SlotCell[] = []
  for (const day of DAYS) {
    for (const slotNumber of SLOTS) {
      cells.push({
        id: `${day.dateKey}_${slotNumber}`,
        dateKey: day.dateKey,
        dayLabel: '月',
        dateLabel: day.dateKey.slice(5),
        slotLabel: `${slotNumber}限`,
        slotNumber,
        timeLabel: '16:20-17:50',
        isOpenDay: day.isOpenDay,
        desks: [],
      })
    }
  }
  return cells
}

function buildTable(options: { withColGroup?: boolean } = {}): HTMLElement {
  const dayKeys = DAYS.map((day) => day.dateKey)
  const bandDays = dayKeys.slice(0, 2)
  const gapDays = dayKeys.slice(2)

  const colGroup = options.withColGroup
    ? `<colgroup>${['<col class="c-time">', ...dayKeys.flatMap((dateKey) => [
      `<col class="c-seat-${dateKey}">`,
      `<col class="c-teacher-${dateKey}">`,
      `<col class="c-student1-${dateKey}">`,
      `<col class="c-student2-${dateKey}">`,
    ])].join('')}</colgroup>`
    : ''

  const periodRow = `<tr class="sa-period-row"><th class="sa-time-col"></th>`
    + `<th class="sa-period-band" colspan="${bandDays.length * 4}" data-date-keys="${bandDays.join(',')}">夏期講習</th>`
    + `<th class="sa-period-gap" colspan="${gapDays.length * 4}" data-date-keys="${gapDays.join(',')}"></th></tr>`

  const headerRow1 = `<tr class="sa-header-row1"><th class="sa-year-col">2026</th>`
    + dayKeys.map((dateKey) => `<th class="sa-day-header sa-day-group-header" colspan="4" data-date-key="${dateKey}">${dateKey}</th>`).join('')
    + `</tr>`

  const headerRow2 = `<tr class="sa-header-row2"><th class="sa-time-sub-header"></th>`
    + dayKeys.map((dateKey) => [
      `<th class="sa-sub-header sa-seat-header sa-day-group-start" data-date-key="${dateKey}">席</th>`,
      `<th class="sa-sub-header" data-date-key="${dateKey}">講師</th>`,
      `<th class="sa-sub-header" data-date-key="${dateKey}">生徒</th>`,
      `<th class="sa-sub-header sa-day-group-end" data-date-key="${dateKey}">生徒</th>`,
    ].join('')).join('')
    + `</tr>`

  const groupRow = `<tr class="sa-group-row"><td class="sa-time-cell sa-group-time-cell">集団</td>`
    + dayKeys.map((dateKey) => [
      `<td class="sa-seat-number sa-day-group-start sa-group-seat" data-date-key="${dateKey}"></td>`,
      `<td class="sa-teacher sa-group-teacher" data-date-key="${dateKey}">集団講師</td>`,
      `<td class="sa-student sa-group-subject sa-day-group-end${dateKey === '2026-09-14' ? '' : ' sa-group-subject-empty'}" colspan="2" data-date-key="${dateKey}"><div class="sa-group-subject-inner">${dateKey === '2026-09-14' ? '理科' : ''}</div></td>`,
    ].join('')).join('')
    + `</tr>`

  const bodyRows = SLOTS.flatMap((slotNumber) => Array.from({ length: DESK_COUNT }, (_, deskIndex) => {
    const timeCell = deskIndex === 0 ? `<td class="sa-time-cell" rowspan="${DESK_COUNT}">${slotNumber}限</td>` : ''
    const dayCells = dayKeys.map((dateKey) => [
      `<td class="sa-seat-number sa-day-group-start" data-date-key="${dateKey}" data-slot-number="${slotNumber}">${deskIndex + 1}</td>`,
      `<td class="sa-teacher sa-warning" data-date-key="${dateKey}" data-slot-number="${slotNumber}"><div class="sa-teacher-name">講師${deskIndex}</div></td>`,
      `<td class="sa-student" data-date-key="${dateKey}" data-slot-number="${slotNumber}"><div class="sa-student-inner">生徒A</div></td>`,
      `<td class="sa-student sa-day-group-end" data-date-key="${dateKey}" data-slot-number="${slotNumber}"><div class="sa-student-inner">生徒B</div></td>`,
    ].join('')).join('')
    return `<tr data-slot-number="${slotNumber}">${timeCell}${dayCells}</tr>`
  })).join('')

  const host = document.createElement('div')
  host.innerHTML = `<table>${colGroup}<thead>${periodRow}${headerRow1}${headerRow2}</thead><tbody>${groupRow}${bodyRows}</tbody></table>`
  return host.querySelector('table') as HTMLElement
}

const grid = buildBoardPrintGrid(buildCells())

describe('pruneBoardTableForSelection', () => {
  it('全選択では一切間引かない(＝従来出力と同一)', () => {
    const table = buildTable()
    const before = table.innerHTML
    pruneBoardTableForSelection(table, resolveBoardPrintSelection(grid, createInitialBoardPrintChecked(grid)))
    expect(table.innerHTML).toBe(before)
  })

  it('空選択でも何もしない(出力自体が無効なので DOM を壊さない)', () => {
    const table = buildTable()
    const before = table.innerHTML
    pruneBoardTableForSelection(table, resolveBoardPrintSelection(grid, []))
    expect(table.innerHTML).toBe(before)
  })

  it('未選択の曜日を列ごと落とす(ヘッダー・小見出し・集団行・本体・定休日列)', () => {
    const table = buildTable()
    const selection = resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-16', 1),
      boardPrintCellKey('2026-09-16', 2),
      boardPrintCellKey('2026-09-16', 3),
    ])
    pruneBoardTableForSelection(table, selection)

    // 残る曜日は 1 日(定休日 2026-09-15 と未選択の 2 日が消える)。
    // applyBoardPdfColumnWidths は .sa-day-header の数で列幅を組み直すため、この数が正であれば列幅も揃う。
    const dayHeaders = Array.from(table.querySelectorAll('.sa-day-header'))
    expect(dayHeaders.map((header) => header.getAttribute('data-date-key'))).toEqual(['2026-09-16'])
    expect(table.querySelectorAll('.sa-header-row2 th')).toHaveLength(1 + 4)
    expect(table.querySelectorAll('.sa-group-row td')).toHaveLength(1 + 3)
    expect(table.querySelectorAll('tbody tr[data-slot-number] .sa-student')).toHaveLength(SLOTS.length * DESK_COUNT * 2)
  })

  it('未選択の時限を行ごと落とす(時限ラベルの rowSpan セルも一緒に消える)', () => {
    const table = buildTable()
    const selection = resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-14', 2),
      boardPrintCellKey('2026-09-16', 2),
      boardPrintCellKey('2026-09-17', 2),
    ])
    pruneBoardTableForSelection(table, selection)

    const rows = Array.from(table.querySelectorAll('tr[data-slot-number]'))
    expect(rows).toHaveLength(DESK_COUNT)
    expect(rows.every((row) => row.getAttribute('data-slot-number') === '2')).toBe(true)
    expect(table.querySelectorAll('.sa-time-cell')).toHaveLength(2) // 集団行 + 2限のラベル
    expect(table.querySelectorAll('.sa-day-header')).toHaveLength(3)
  })

  it('集団行は時限の間引きに追従せず常に残る(曜日の間引きのみ効く・docs §I-0)', () => {
    const table = buildTable()
    // 時限は 2 限だけを選ぶ(1・3限は行ごと消える)が、集団行(tr.sa-group-row)は slot を持たないので残る。
    const selection = resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-14', 2),
      boardPrintCellKey('2026-09-16', 2),
      boardPrintCellKey('2026-09-17', 2),
    ])
    pruneBoardTableForSelection(table, selection)

    const groupRows = table.querySelectorAll('tr.sa-group-row')
    expect(groupRows).toHaveLength(1)
    // 曜日の間引きは集団行にも効く(選択されなかった曜日のセルは消える)。
    expect(groupRows[0].querySelectorAll('[data-date-key]')).toHaveLength(3 * 3)
  })

  it('帯セル(特別講習)の colSpan を残った曜日数で組み直し、全部消えたら帯ごと消す', () => {
    const table = buildTable()
    // 帯にかかるのは 2026-09-14 / 2026-09-15(定休日)。14 日だけ残す。
    const selection = resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-14', 1),
      boardPrintCellKey('2026-09-17', 1),
    ])
    pruneBoardTableForSelection(table, selection)

    const band = table.querySelector('.sa-period-band')
    expect(band?.getAttribute('colspan')).toBe('4')
    const gap = table.querySelector('.sa-period-gap')
    expect(gap?.getAttribute('colspan')).toBe('4')

    const tableWithoutBandDays = buildTable()
    pruneBoardTableForSelection(tableWithoutBandDays, resolveBoardPrintSelection(grid, [boardPrintCellKey('2026-09-17', 1)]))
    expect(tableWithoutBandDays.querySelector('.sa-period-band')).toBeNull()
    expect(tableWithoutBandDays.querySelector('.sa-period-gap')?.getAttribute('colspan')).toBe('4')
  })

  it('矩形内の未選択コマは構造を残したまま空白化する(席番号は残す)', () => {
    const table = buildTable()
    const selection = resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-14', 1),
      boardPrintCellKey('2026-09-17', 3),
    ])
    expect(selection.blankCellKeys).toEqual([
      boardPrintCellKey('2026-09-14', 3),
      boardPrintCellKey('2026-09-17', 1),
    ])

    pruneBoardTableForSelection(table, selection)

    const blankTeachers = Array.from(table.querySelectorAll('[data-date-key="2026-09-14"][data-slot-number="3"].sa-teacher'))
    expect(blankTeachers).toHaveLength(DESK_COUNT)
    expect(blankTeachers.every((cell) => cell.innerHTML === '')).toBe(true)
    // 黄色警告の背景は空白セルに残さない。
    expect(blankTeachers.every((cell) => !cell.classList.contains('sa-warning'))).toBe(true)
    const blankStudents = Array.from(table.querySelectorAll('[data-date-key="2026-09-17"][data-slot-number="1"].sa-student'))
    expect(blankStudents).toHaveLength(DESK_COUNT * 2)
    expect(blankStudents.every((cell) => cell.innerHTML === '')).toBe(true)
    // 席番号は構造の目印として残す。
    const seats = Array.from(table.querySelectorAll('[data-date-key="2026-09-17"][data-slot-number="1"].sa-seat-number'))
    expect(seats.map((seat) => seat.textContent)).toEqual(['1', '2'])
    // 選択したコマの中身は無傷。
    const keptStudents = Array.from(table.querySelectorAll('[data-date-key="2026-09-14"][data-slot-number="1"].sa-student'))
    expect(keptStudents.every((cell) => cell.innerHTML !== '')).toBe(true)
  })

  it('既に colgroup がある場合は未選択曜日の 4 本だけを落とす', () => {
    const table = buildTable({ withColGroup: true })
    pruneBoardTableForSelection(table, resolveBoardPrintSelection(grid, [
      boardPrintCellKey('2026-09-16', 1),
      boardPrintCellKey('2026-09-17', 1),
    ]))

    const cols = Array.from(table.querySelectorAll('col')).map((col) => col.className)
    expect(cols).toEqual([
      'c-time',
      'c-seat-2026-09-16', 'c-teacher-2026-09-16', 'c-student1-2026-09-16', 'c-student2-2026-09-16',
      'c-seat-2026-09-17', 'c-teacher-2026-09-17', 'c-student1-2026-09-17', 'c-student2-2026-09-17',
    ])
  })
})

// BoardGrid.tsx の描画先(`.slot-adjust-grid` > table)を模した要素を作る(exportBoardPdfSelection の入口)。
function buildElement(options: { withColGroup?: boolean } = {}): HTMLElement {
  const wrapper = document.createElement('div')
  const gridEl = document.createElement('div')
  gridEl.className = 'slot-adjust-grid'
  gridEl.appendChild(buildTable(options))
  wrapper.appendChild(gridEl)
  return wrapper
}

describe('exportBoardPdfSelection (html2canvas/jsPDF はモック)', () => {
  beforeEach(() => {
    html2canvasMock.mockClear()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('空選択は何も出力しない(html2canvas を呼ばない・no-op)', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, [])
    expect(selection.isEmpty).toBe(true)

    await exportBoardPdfSelection({ element, fileName: 'blank.pdf', title: '盤面' }, selection)

    expect(html2canvasMock).not.toHaveBeenCalled()
  })

  it('全選択は scale=1.1・間引きなし(DOM 不変)で従来の exportBoardPdf 経路と同一になる', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, createInitialBoardPrintChecked(grid))
    expect(selection.isFullSelection).toBe(true)

    await exportBoardPdfSelection({ element, fileName: 'full.pdf', title: '盤面' }, selection)

    expect(html2canvasMock).toHaveBeenCalledTimes(1)
    const [capturedElement, options] = html2canvasMock.mock.calls[0]

    // ⚠️ 将来「全選択にも解像度アップ」を入れると赤くなる形(回帰防止)。
    expect(options?.scale).toBe(1.1)
    // pruneBoardTableForSelection が走っていないことを DOM で確認(全曜日のヘッダーが残り、空白化もされていない)。
    expect(capturedElement.querySelectorAll('.sa-day-header')).toHaveLength(DAYS.length)
    expect(capturedElement.querySelectorAll('.sa-print-blank')).toHaveLength(0)
  })

  it('集団行の時限ラベル「集団」は横書き(回転しない)で出す・通常の時限ラベルは従来どおり縦回転(p-6)', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, createInitialBoardPrintChecked(grid))

    await exportBoardPdfSelection({ element, fileName: 'full.pdf', title: '盤面' }, selection)

    const [capturedElement] = html2canvasMock.mock.calls[0]
    const groupLabel = capturedElement.querySelector<HTMLElement>('.sa-group-time-cell .sa-group-time-label')
    expect(groupLabel?.textContent).toBe('集団')
    expect(groupLabel?.style.transform).toBe('')
    const slotLabel = capturedElement.querySelector<HTMLElement>('tr[data-slot-number] .sa-time-cell > div')
    expect(slotLabel?.style.transform).toBe('rotate(-90deg)')
  })

  it('講師名は nowrap + overflow hidden を付けてセルに収まるまで縮める前提を必ず作る(jsdom は寸法 0 なので初期値のまま・p-3)', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, [boardPrintCellKey('2026-09-14', 1)])

    await exportBoardPdfSelection({ element, fileName: 'one.pdf', title: '盤面' }, selection)

    const [capturedElement] = html2canvasMock.mock.calls[0]
    const names = Array.from(capturedElement.querySelectorAll<HTMLElement>('tr[data-slot-number] .sa-teacher-name'))
    expect(names.length).toBeGreaterThan(0)
    expect(names.every((node) => node.style.whiteSpace === 'nowrap' && node.style.overflow === 'hidden')).toBe(true)
  })

  // 確認リスト第2版 p-2/p-3(Issue #63・2026-09-12): 生徒のいる行だけ文字に合わせて伸び、空席の行と高さが揃わなかった。
  // 机行の生徒欄の内側を「机行の高さ − 上下 padding」に固定し、文字はその中に収まるまで縮める。
  it('部分選択では机行の生徒欄の内側(.sa-student-inner)を行の高さに固定し overflow:hidden にする(集団行は据え置き)', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, [boardPrintCellKey('2026-09-14', 1), boardPrintCellKey('2026-09-14', 2)])

    await exportBoardPdfSelection({ element, fileName: 'partial.pdf', title: '盤面' }, selection)

    const [capturedElement] = html2canvasMock.mock.calls[0]
    const deskInners = Array.from(capturedElement.querySelectorAll<HTMLElement>('tr[data-slot-number] .sa-student-inner'))
    expect(deskInners.length).toBeGreaterThan(0)
    // jsdom は寸法 0 → relief は {1,1,1} なので机行 62px − padding 4px = 58px。
    expect(deskInners.every((node) => node.style.height === '58px' && node.style.maxHeight === '58px' && node.style.overflow === 'hidden' && node.style.boxSizing === 'border-box')).toBe(true)
    // 集団行の生徒欄(理科など)は行の高さが違うので触らない。
    const groupCells = Array.from(capturedElement.querySelectorAll<HTMLElement>('tr.sa-group-row .sa-student'))
    expect(groupCells.length).toBeGreaterThan(0)
    expect(groupCells.every((node) => node.style.maxHeight === '')).toBe(true)
  })

  it('全選択(従来出力)では生徒欄の内側の高さを固定しない(p-1「従来と同じ」を保つ)', async () => {
    const element = buildElement()
    const selection = resolveBoardPrintSelection(grid, createInitialBoardPrintChecked(grid))

    await exportBoardPdfSelection({ element, fileName: 'full.pdf', title: '盤面' }, selection)

    const [capturedElement] = html2canvasMock.mock.calls[0]
    const inners = Array.from(capturedElement.querySelectorAll<HTMLElement>('tr[data-slot-number] .sa-student-inner'))
    expect(inners.length).toBeGreaterThan(0)
    expect(inners.every((node) => node.style.height === '' && node.style.maxHeight === '')).toBe(true)
  })

  it('lockStudentInnerHeightForPdf は行の高さ(倍率適用後)から上下 padding を引いた高さにする', () => {
    const table = buildTable()
    lockStudentInnerHeightForPdf(table, 62 * 2)
    const inner = table.querySelector<HTMLElement>('tr[data-slot-number] .sa-student-inner')
    expect(inner?.style.height).toBe('120px')
    lockStudentInnerHeightForPdf(table, 1)
    expect(inner?.style.height).toBe('0px')
  })

  // 確認リスト第3版 p-2/p-3(v1.5.506 の結果・2026-09-13): 「文字が大きすぎてセルからはみ出ている」。
  // 内側を固定高さにすると flex の子が押し潰されて scrollHeight が伸びず、はみ出し判定が一度も真にならなかった。
  // 子の flex-shrink を 0 にし、判定は子の高さの合計 vs 固定高さで行う。
  describe('固定した生徒欄の内側のはみ出し判定(第3版 p-2/p-3)', () => {
    function buildInner(childHeights: number[], clientHeight: number, locked: boolean): HTMLElement {
      const inner = document.createElement('div')
      inner.className = 'sa-student-inner'
      childHeights.forEach((height) => {
        const child = document.createElement('div')
        child.getBoundingClientRect = () => ({ height } as unknown as DOMRect)
        inner.appendChild(child)
      })
      Object.defineProperty(inner, 'clientHeight', { value: clientHeight, configurable: true })
      if (locked) inner.setAttribute(PDF_LOCKED_INNER_HEIGHT_ATTRIBUTE, '1')
      return inner
    }

    it('lockStudentInnerHeightForPdf は目印属性を付け、子の flex-shrink を 0 にする(押し潰されない)', () => {
      const table = buildTable()
      const inner = table.querySelector<HTMLElement>('tr[data-slot-number] .sa-student-inner')!
      const nameRow = document.createElement('div')
      nameRow.className = 'sa-student-name-row'
      const detail = document.createElement('div')
      detail.className = 'sa-student-detail'
      inner.append(nameRow, detail)

      lockStudentInnerHeightForPdf(table, 62)

      expect(inner.getAttribute(PDF_LOCKED_INNER_HEIGHT_ATTRIBUTE)).toBe('1')
      expect(nameRow.style.flexShrink).toBe('0')
      expect(detail.style.flexShrink).toBe('0')
      // 集団行の生徒欄には目印を付けない。
      expect(table.querySelectorAll(`tr.sa-group-row [${PDF_LOCKED_INNER_HEIGHT_ATTRIBUTE}]`)).toHaveLength(0)
      expect(table.querySelectorAll(`tr[data-slot-number] [${PDF_LOCKED_INNER_HEIGHT_ATTRIBUTE}]`).length).toBeGreaterThan(0)
    })

    it('子の高さの合計が固定した高さを超えたら「はみ出し」(scrollHeight が伸びなくても検出する)', () => {
      expect(studentInnerContentOverflows(buildInner([40, 40], 58, true))).toBe(true)
      expect(studentInnerContentOverflows(buildInner([28, 28], 58, true))).toBe(false)
      // 許容 1px 以内は収まっている扱い(従来判定と同じ閾値)。
      expect(studentInnerContentOverflows(buildInner([30, 29], 58, true))).toBe(false)
    })

    it('固定していない内側(全選択の従来出力)では常に false(従来の判定だけを使う)', () => {
      expect(studentInnerContentOverflows(buildInner([40, 40], 58, false))).toBe(false)
      // 寸法 0(jsdom 等)でも false(初期値のまま・落ちない)。
      expect(studentInnerContentOverflows(buildInner([40, 40], 0, true))).toBe(false)
    })
  })

  // 確認リスト第4版 p-3(v1.5.508 の結果・2026-09-13): 「講師名が大きすぎて見切れている」。
  // 従来は td(padding 込み)の幅と scrollWidth を比べていたため、中央寄せ flex の左側はみ出しが検出できず、
  // 文字幅 65px がボックス 50px に「収まった」扱いになっていた。文字そのものの幅をボックス自身の幅と比べる。
  describe('講師名(1 行テキスト)のはみ出し判定(第4版 p-3)', () => {
    function buildNameNode(params: { textWidth: number; clientWidth: number; scrollWidth?: number; boxClientWidth?: number }) {
      const box = document.createElement('td')
      const node = document.createElement('div')
      node.className = 'sa-teacher-name'
      node.textContent = '白川智'
      box.appendChild(node)
      Object.defineProperty(node, 'clientWidth', { value: params.clientWidth, configurable: true })
      Object.defineProperty(node, 'scrollWidth', { value: params.scrollWidth ?? params.clientWidth, configurable: true })
      Object.defineProperty(node, 'scrollHeight', { value: 0, configurable: true })
      Object.defineProperty(box, 'clientWidth', { value: params.boxClientWidth ?? params.clientWidth + 6, configurable: true })
      Object.defineProperty(box, 'clientHeight', { value: 100, configurable: true })
      const originalCreateRange = document.createRange
      document.createRange = () => ({
        selectNodeContents: () => {},
        getBoundingClientRect: () => ({ width: params.textWidth } as DOMRect),
      }) as unknown as Range
      return { node, box, restore: () => { document.createRange = originalCreateRange } }
    }

    it('文字幅がボックス自身の幅を超えていれば、scrollWidth が td に収まっていても「はみ出し」(実測値の再現)', () => {
      // 実測: 文字幅 65px / ボックス 50px / scrollWidth 57 / td 56px → 旧判定は false(見切れたまま)。
      const { node, box, restore } = buildNameNode({ textWidth: 65, clientWidth: 50, scrollWidth: 57, boxClientWidth: 56 })
      try {
        expect(singleLineTextOverflows(node, box)).toBe(true)
      } finally {
        restore()
      }
    })

    it('文字幅がボックスに収まっていれば「はみ出し」ではない(許容 1px)', () => {
      const { node, box, restore } = buildNameNode({ textWidth: 50.9, clientWidth: 50, scrollWidth: 50, boxClientWidth: 56 })
      try {
        expect(singleLineTextOverflows(node, box)).toBe(false)
      } finally {
        restore()
      }
    })

    it('寸法 0 の環境(jsdom)では false(初期値のまま・落ちない)', () => {
      const box = document.createElement('td')
      const node = document.createElement('div')
      node.textContent = '白川智'
      box.appendChild(node)
      expect(singleLineTextOverflows(node, box)).toBe(false)
    })
  })

  // 確認リスト第4版 p-3 メモ「講師未割り当ては空白でよい」(2026-09-13): 集団行の未設定科目セルは画面では
  // CSS ::before の「＋ 科目を選択」ガイドが出る。紙には要らないので PDF クローンでは目印クラスを外す。
  describe('集団行の「＋ 科目を選択」ガイドは PDF に出さない(第4版 p-3)', () => {
    it('clearGroupSubjectPlaceholdersForPdf は目印クラスだけを外す(セル・内容は残す)', () => {
      const table = buildTable()
      expect(table.querySelectorAll(`.${PDF_GROUP_SUBJECT_EMPTY_CLASS}`).length).toBeGreaterThan(0)
      clearGroupSubjectPlaceholdersForPdf(table)
      expect(table.querySelectorAll(`.${PDF_GROUP_SUBJECT_EMPTY_CLASS}`)).toHaveLength(0)
      expect(table.querySelectorAll('tr.sa-group-row .sa-group-subject')).toHaveLength(DAYS.length)
      expect(table.querySelector('tr.sa-group-row .sa-group-subject')?.textContent).toBe('理科')
    })

    it('全選択・部分選択のどちらの出力でもガイドが消えている(盤面 DOM は不変)', async () => {
      for (const keys of [createInitialBoardPrintChecked(grid), [boardPrintCellKey('2026-09-14', 1), boardPrintCellKey('2026-09-16', 1)]]) {
        html2canvasMock.mockClear()
        const element = buildElement()
        expect(element.querySelectorAll(`.${PDF_GROUP_SUBJECT_EMPTY_CLASS}`).length).toBeGreaterThan(0)
        await exportBoardPdfSelection({ element, fileName: 'x.pdf', title: '盤面' }, resolveBoardPrintSelection(grid, keys))
        const [capturedElement] = html2canvasMock.mock.calls[0]
        expect(capturedElement.querySelectorAll(`.${PDF_GROUP_SUBJECT_EMPTY_CLASS}`)).toHaveLength(0)
        expect(element.querySelectorAll(`.${PDF_GROUP_SUBJECT_EMPTY_CLASS}`).length).toBeGreaterThan(0)
      }
    })
  })

  // 2026-10-13 オーナー報告「コマ表を PDF 印刷するとメモ入力の文字が小さい」。
  // メモは行の高さを 1em 前後に詰めるため、游ゴシック・メイリオ等では最終行の字形の下端(0.2〜0.3em)が
  // scrollHeight に載り、旧判定(scrollHeight > clientHeight + 1)が常に「はみ出し」になって約 10px まで縮んでいた
  // (同じ文字数・改行の生徒セルは約 28px)。縦は「3 行目ができた(約 1em 増えた)」ときだけ真にする。
  describe('メモ(手入力)の文字サイズは生徒セルと同じ感覚で出す(2026-10-13)', () => {
    function buildMemoNode(params: { clientHeight: number; scrollHeight: number; clientWidth?: number; scrollWidth?: number }) {
      const node = document.createElement('span')
      node.className = 'sa-student-name sa-student-name-note'
      Object.defineProperty(node, 'clientHeight', { value: params.clientHeight, configurable: true })
      Object.defineProperty(node, 'scrollHeight', { value: params.scrollHeight, configurable: true })
      Object.defineProperty(node, 'clientWidth', { value: params.clientWidth ?? 108, configurable: true })
      Object.defineProperty(node, 'scrollWidth', { value: params.scrollWidth ?? params.clientWidth ?? 108, configurable: true })
      return node
    }

    it('字形の下端が少し載るだけ(1em 未満)なら収まっている扱い(旧判定は「はみ出し」)', () => {
      // 実測(メイリオ相当の字の高さ・28px・2 行): clientHeight 55 / scrollHeight 62。
      expect(pdfMemoTextOverflows(buildMemoNode({ clientHeight: 55, scrollHeight: 62 }), 28)).toBe(false)
    })

    it('折り返して 3 行目ができたら「はみ出し」', () => {
      // 実測(28px で「山田太郎」が 1 行に収まらず 3 行): clientHeight 55 / scrollHeight 84。
      expect(pdfMemoTextOverflows(buildMemoNode({ clientHeight: 55, scrollHeight: 84 }), 28)).toBe(true)
    })

    it('改行できない長い英数字が横にはみ出したら「はみ出し」', () => {
      expect(pdfMemoTextOverflows(buildMemoNode({ clientHeight: 55, scrollHeight: 55, clientWidth: 108, scrollWidth: 140 }), 28)).toBe(true)
    })

    it('寸法 0 の環境(jsdom)では false(初期値のまま・落ちない)', () => {
      expect(pdfMemoTextOverflows(buildMemoNode({ clientHeight: 0, scrollHeight: 0, clientWidth: 0 }), 34)).toBe(false)
    })

    // 出力経路の通し: メモの寸法を「メイリオ相当(字の高さ 1.5em・行の高さ約 1em)」で模し、
    // 3 行目ができる大きさ(1 行の幅 108px に 4 文字が入らない)を超えたら折り返す。
    function stubMemoMetrics(charsPerLine: number) {
      const proto = HTMLElement.prototype
      const originals = {
        clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')!,
        scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!,
        clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!,
        scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!,
      }
      const memoMetrics = (node: HTMLElement) => {
        const fontSize = Number.parseFloat(node.style.fontSize) || 0
        const lineHeight = Math.round(fontSize * 0.98)
        const lines = fontSize * charsPerLine > 108 ? 3 : 2
        return { clientHeight: lineHeight * 2, scrollHeight: lineHeight * lines + Math.round(fontSize * 0.26) }
      }
      const isMemo = (node: unknown) => node instanceof HTMLElement && node.classList.contains('sa-student-name-note')
      Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: HTMLElement) { return isMemo(this) ? memoMetrics(this).clientHeight : originals.clientHeight.get!.call(this) } })
      Object.defineProperty(proto, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return isMemo(this) ? memoMetrics(this).scrollHeight : originals.scrollHeight.get!.call(this) } })
      Object.defineProperty(proto, 'clientWidth', { configurable: true, get(this: HTMLElement) { return isMemo(this) ? 108 : originals.clientWidth.get!.call(this) } })
      Object.defineProperty(proto, 'scrollWidth', { configurable: true, get(this: HTMLElement) { return isMemo(this) ? 108 : originals.scrollWidth.get!.call(this) } })
      return () => {
        delete (proto as unknown as Record<string, unknown>).clientHeight
        delete (proto as unknown as Record<string, unknown>).scrollHeight
        delete (proto as unknown as Record<string, unknown>).clientWidth
        delete (proto as unknown as Record<string, unknown>).scrollWidth
      }
    }

    async function exportMemoFontSize(memoText: string, charsPerLine: number) {
      html2canvasMock.mockClear()
      const element = buildElement()
      const inner = element.querySelector<HTMLElement>('tr[data-slot-number] .sa-student-inner')!
      inner.innerHTML = ''
      const memo = document.createElement('span')
      memo.className = 'sa-student-name sa-student-name-note'
      memo.textContent = memoText
      inner.appendChild(memo)
      const restore = stubMemoMetrics(charsPerLine)
      try {
        await exportBoardPdfSelection({ element, fileName: 'memo.pdf', title: '盤面' }, resolveBoardPrintSelection(grid, createInitialBoardPrintChecked(grid)))
      } finally {
        restore()
        document.body.innerHTML = ''
      }
      const [capturedElement] = html2canvasMock.mock.calls[0]
      return Number.parseFloat(capturedElement.querySelector<HTMLElement>('.sa-student-name-note')!.style.fontSize)
    }

    it('2 行に収まるメモは生徒セルと同じ上限(34px)のまま出す(旧: 下限近くまで縮んだ)', async () => {
      expect(await exportMemoFontSize('面談\n欠席', 2)).toBe(34)
    })

    it('34px では 1 行に入らないメモは、3 行目ができない大きさまでだけ縮める', async () => {
      const fontSize = await exportMemoFontSize('山田太郎\n中2数学', 4)
      expect(fontSize).toBeLessThanOrEqual(27)
      expect(fontSize).toBeGreaterThan(25)
    })
  })
})

describe('同席不可は盤面 PDF に出さない（spec-template-conflict-v2 §11・D10・Task 8）', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { BoardGrid } = await import('../components/schedule-board/BoardGrid')
  const { stripTemplatePendingLowerForPdf } = await import('./pdf')
  type Student = NonNullable<NonNullable<SlotCell['desks'][number]['lesson']>['studentSlots'][number]>
  const studentOf = (extra: Partial<Student> = {}): Student => ({ id: 'x1', name: '生徒A', managedStudentId: 's001', grade: '中1', subject: '数', lessonType: 'regular', teacherType: 'normal', ...extra })
  const cellWith = (first: Student, second: Student | null = null): SlotCell => ({
    id: '2026-10-07_5', dateKey: '2026-10-07', dayLabel: '水', dateLabel: '10/7', slotLabel: '5限', slotNumber: 5, timeLabel: '', isOpenDay: true,
    desks: [{ id: 'd1', teacher: '講師A', lesson: { id: 'l1', studentSlots: [first, second] } }],
  })
  const pdfMarkup = (cell: SlotCell) => {
    const container = document.createElement('div')
    container.innerHTML = renderToStaticMarkup(createElement(BoardGrid, {
      cells: [cell], selectedStudentId: null, highlightedCell: null, highlightedHolidayDate: null, yearLabel: '2026', specialPeriods: [],
      resolveStudentDisplayName: (name: string) => name, resolveStudentGradeLabel: (_name: string, grade: string) => grade,
      resolveDisplayedLessonType: (_name: string, _subject: string, lessonType) => lessonType,
      onDayHeaderClick: () => {}, onTeacherClick: () => {}, onStudentClick: () => {},
    }))
    stripTemplatePendingLowerForPdf(container)
    // 外したクラスの名残（空の class 属性）は見た目に出ないので比べない。
    container.querySelectorAll('[class=""]').forEach((node) => node.removeAttribute('class'))
    return container
  }

  it('閉じた席・違反の机（隣に生徒）の PDF の複製は、席の文字も形も印の無い盤面と同じ（空席に見える）', () => {
    for (const [plain, marked] of [
      [cellWith(studentOf()), cellWith(studentOf({ noCompanion: true }))],
      [cellWith(studentOf(), studentOf({ id: 'x2', name: '生徒B', managedStudentId: 's002' })), cellWith(studentOf({ noCompanion: true }), studentOf({ id: 'x2', name: '生徒B', managedStudentId: 's002' }))],
      [cellWith(studentOf()), cellWith(studentOf({ noCompanion: true, noCompanionReleased: true }))],
    ] as const) {
      const plainPdf = pdfMarkup(plain)
      const markedPdf = pdfMarkup(marked)
      expect(markedPdf.textContent).toBe(plainPdf.textContent)
      expect(markedPdf.textContent).not.toContain('同席不可')
      expect(markedPdf.innerHTML).toBe(plainPdf.innerHTML)
    }
  })
})
