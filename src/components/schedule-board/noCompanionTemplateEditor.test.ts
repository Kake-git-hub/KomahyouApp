// @vitest-environment jsdom
// 同席不可（docs/spec-template-conflict-v2.md §11・D1/D2/D6/D10/D11/D12）のテンプレ作成の画面のテスト。
// 置く・外す・追加と移動を止める判定は純関数（regularLessonTemplate.ts）、席の表示は BoardGrid の静的レンダリング、
// 盤面 PDF の外しは jsdom、ScheduleBoardScreen の中のメニューの配線は字面で固定する。

import { readFileSync } from 'node:fs'
import { fileURLToPath, URL as NodeURL } from 'node:url'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { clearTemplateEditorNoCompanion, dropTemplateEditorNoCompanionOnStudentChange, resolveTemplateEditorMoveNoCompanionBlock, resolveTemplateEmptySeatClickBlock, setTemplateEditorNoCompanion } from '../regular-template/regularLessonTemplate'
import { NO_COMPANION_LABEL, NO_COMPANION_MOVE_BLOCKED_MESSAGE, NO_COMPANION_SEAT_BLOCKED_MESSAGE, NO_COMPANION_SEAT_CLASS, isSeatClosedByNoCompanion, wouldPlacementBreakNoCompanion } from './noCompanion'
import type { DeskCell, SlotCell, StudentEntry } from './types'

vi.mock('html2canvas', () => ({ default: vi.fn() }))
vi.mock('jspdf', () => ({ default: class {} }))

const { BoardGrid } = await import('./BoardGrid')
const { stripTemplatePendingLowerForPdf } = await import('../../utils/pdf')

const BOARD_TSX = readFileSync(fileURLToPath(new NodeURL('./ScheduleBoardScreen.tsx', import.meta.url)), 'utf8')

function student(id: string, managedStudentId: string, extra: Partial<StudentEntry> = {}): StudentEntry {
  return { id, name: `生徒${managedStudentId}`, managedStudentId, grade: '中1', subject: '数', lessonType: 'regular', teacherType: 'normal', ...extra }
}
function desk(slots: [StudentEntry | null, StudentEntry | null] | null, id = 'template_1_1_1'): DeskCell {
  return { id, teacher: '講師A', ...(slots ? { lesson: { id: `${id}_lesson`, studentSlots: slots } } : {}) }
}

describe('setTemplateEditorNoCompanion（D2: 生徒がちょうど 1 人の机の空いている席だけ）', () => {
  it('1 人机の空席 → 隣の生徒に noCompanion: true。入力は変えない', () => {
    const source = desk([student('a', 's001'), null])
    const next = setTemplateEditorNoCompanion(source, 1)
    expect(next?.lesson?.studentSlots[0]?.noCompanion).toBe(true)
    expect(next?.lesson?.studentSlots[1]).toBeNull()
    expect(isSeatClosedByNoCompanion(next, 1)).toBe(true)
    expect(source.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
  })
  it('生徒 2 の席に居る 1 人机の空いた生徒 1 の席にも置ける', () => {
    const next = setTemplateEditorNoCompanion(desk([null, student('a', 's001')]), 0)
    expect(next?.lesson?.studentSlots[1]?.noCompanion).toBe(true)
  })
  it('0 人机・2 人机・生徒の居る席・すでに閉じた席 → null', () => {
    expect(setTemplateEditorNoCompanion(desk(null), 0)).toBeNull()
    expect(setTemplateEditorNoCompanion(desk([null, null]), 0)).toBeNull()
    expect(setTemplateEditorNoCompanion(desk([student('a', 's001'), student('b', 's002')]), 1)).toBeNull()
    expect(setTemplateEditorNoCompanion(desk([student('a', 's001'), null]), 0)).toBeNull()
    expect(setTemplateEditorNoCompanion(desk([student('a', 's001', { noCompanion: true }), null]), 1)).toBeNull()
  })
})

describe('clearTemplateEditorNoCompanion（同席不可を解除）', () => {
  it('閉じた席 → 隣の生徒の印を外す（項目ごと消す）', () => {
    const next = clearTemplateEditorNoCompanion(desk([student('a', 's001', { noCompanion: true }), null]), 1)
    expect(next?.lesson?.studentSlots[0]).not.toHaveProperty('noCompanion')
    expect(isSeatClosedByNoCompanion(next, 1)).toBe(false)
  })
  it('閉じた席でなければ null', () => {
    expect(clearTemplateEditorNoCompanion(desk([student('a', 's001'), null]), 1)).toBeNull()
    expect(clearTemplateEditorNoCompanion(desk([student('a', 's001', { noCompanion: true }), null]), 0)).toBeNull()
    expect(clearTemplateEditorNoCompanion(desk(null), 0)).toBeNull()
  })
})

describe('追加・移動を止める（D6）', () => {
  const closed = setTemplateEditorNoCompanion(desk([student('a', 's001'), null]), 1)!

  it('閉じた席への「既存生徒追加」は止まる（wouldPlacementBreakNoCompanion）', () => {
    expect(wouldPlacementBreakNoCompanion(closed, 1, null)).toBe(true)
    expect(wouldPlacementBreakNoCompanion(desk([student('a', 's001'), null]), 1, null)).toBe(false)
  })

  it('印のある生徒を、生徒の居る机の空席へ移動 → 止まる', () => {
    const target = desk([student('b', 's002'), null], 'template_1_1_2')
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: closed, sourceSeat: 0, targetDesk: target, targetSeat: 1, sameDesk: false })).toBe(NO_COMPANION_MOVE_BLOCKED_MESSAGE)
  })
  it('ほかの生徒を閉じた席へ移動 → 止まる', () => {
    const source = desk([student('b', 's002'), null], 'template_1_1_2')
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: source, sourceSeat: 0, targetDesk: closed, targetSeat: 1, sameDesk: false })).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
  })
  it('印のある生徒と 2 人机の生徒の入れ替え → 止まる（結果が同席になる）', () => {
    const pair = desk([student('b', 's002'), student('c', 's003')], 'template_1_1_2')
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: closed, sourceSeat: 0, targetDesk: pair, targetSeat: 0, sameDesk: false })).toBe(NO_COMPANION_MOVE_BLOCKED_MESSAGE)
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: pair, sourceSeat: 0, targetDesk: closed, targetSeat: 0, sameDesk: false })).toBe(NO_COMPANION_MOVE_BLOCKED_MESSAGE)
  })
  it('空の机へ移動 → 止まらない（印は生徒の項目と一緒に移る）', () => {
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: closed, sourceSeat: 0, targetDesk: desk(null, 'template_1_1_2'), targetSeat: 1, sameDesk: false })).toBeNull()
  })
  it('同じ机の中で席を替える → 止まらない', () => {
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: closed, sourceSeat: 0, targetDesk: closed, targetSeat: 1, sameDesk: true })).toBeNull()
  })
  it('1 人机どうしの入れ替え（どちらも 1 人のまま）→ 止まらない', () => {
    const other = desk([student('b', 's002'), null], 'template_1_1_2')
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: closed, sourceSeat: 0, targetDesk: other, targetSeat: 0, sameDesk: false })).toBeNull()
  })
  it('印の無い机どうしの移動は今と同じ（止めない）', () => {
    const pair = desk([student('b', 's002'), student('c', 's003')], 'template_1_1_2')
    expect(resolveTemplateEditorMoveNoCompanionBlock({ sourceDesk: desk([student('a', 's001'), null]), sourceSeat: 0, targetDesk: pair, targetSeat: 0, sameDesk: false })).toBeNull()
  })
})

const CELL_ID = 'template_1_1'
function templateCell(desk0: DeskCell): SlotCell {
  return { id: CELL_ID, dateKey: 'template_1', dayLabel: '', dateLabel: '月', slotLabel: '1限', slotNumber: 1, timeLabel: '', isOpenDay: true, desks: [desk0] }
}
function render(cell: SlotCell) {
  return renderToStaticMarkup(createElement(BoardGrid, {
    cells: [cell], selectedStudentId: null, highlightedCell: null, highlightedHolidayDate: null, yearLabel: '2026', specialPeriods: [],
    resolveStudentDisplayName: (name: string) => name, resolveStudentGradeLabel: (_name: string, grade: string) => grade,
    resolveDisplayedLessonType: (_name: string, _subject: string, lessonType) => lessonType,
    onDayHeaderClick: () => {}, onTeacherClick: () => {}, onStudentClick: () => {},
  }))
}

describe('席の表示（D10: 盤面とテンプレ作成の画面だけ・PDF には出さない）', () => {
  it('閉じた席にクラスと「同席不可」を出す', () => {
    const html = render(templateCell(desk([student('a', 's001', { noCompanion: true }), null])))
    expect(html).toContain(NO_COMPANION_SEAT_CLASS)
    expect(html).toContain(NO_COMPANION_LABEL)
  })
  it('印の無い 1 人机・この日だけ同席可にした席は出さない', () => {
    expect(render(templateCell(desk([student('a', 's001'), null])))).not.toContain(NO_COMPANION_LABEL)
    const released = render(templateCell(desk([student('a', 's001', { noCompanion: true, noCompanionReleased: true }), null])))
    expect(released).not.toContain(NO_COMPANION_SEAT_CLASS)
    expect(released).not.toContain(NO_COMPANION_LABEL)
  })
  it('盤面 PDF の複製からはクラスと「同席不可」を外す（空席に見える）。生徒は残る', () => {
    const container = document.createElement('div')
    container.innerHTML = render(templateCell(desk([student('a', 's001', { noCompanion: true }), null])))
    expect(container.querySelector(`.${NO_COMPANION_SEAT_CLASS}`)).not.toBeNull()
    stripTemplatePendingLowerForPdf(container)
    expect(container.querySelector(`.${NO_COMPANION_SEAT_CLASS}`)).toBeNull()
    expect(container.textContent).not.toContain(NO_COMPANION_LABEL)
    expect(container.textContent).toContain('生徒s001')
  })
})

describe('テンプレ作成の画面のメニューの配線（ScheduleBoardScreen の字面）', () => {
  const templateMenu = BOARD_TSX.slice(BOARD_TSX.indexOf("{isTemplateMode && studentMenu && (studentMenu.mode === 'root'"), BOARD_TSX.indexOf("{!isTemplateMode && studentMenu && (studentMenu.mode === 'memo'"))
  it('「同席不可」「同席不可を解除」のボタンがあり、どちらもフラグ（noCompanionSeatEnabled）の内側', () => {
    expect(templateMenu).toContain('data-testid="menu-set-no-companion-button"')
    expect(templateMenu).toContain('data-testid="menu-clear-no-companion-button"')
    const setIndex = templateMenu.indexOf('data-testid="menu-set-no-companion-button"')
    const clearIndex = templateMenu.indexOf('data-testid="menu-clear-no-companion-button"')
    const before = (index: number) => templateMenu.slice(Math.max(0, index - 600), index)
    expect(before(setIndex)).toContain('noCompanionSeatEnabled')
    expect(before(clearIndex)).toContain('noCompanionSeatEnabled')
  })
  it('置く・外す処理はどちらも先に pushTemplateUndo を呼ぶ', () => {
    for (const name of ['handleTemplateSetNoCompanion', 'handleTemplateClearNoCompanion']) {
      const start = BOARD_TSX.indexOf(`const ${name} = `)
      expect(start, name).toBeGreaterThan(0)
      const body = BOARD_TSX.slice(start, BOARD_TSX.indexOf('setTemplateCells(', start))
      expect(body, name).toContain('pushTemplateUndo(templateCells)')
    }
  })
  it('追加は wouldPlacementBreakNoCompanion、移動は resolveTemplateEditorMoveNoCompanionBlock を通す', () => {
    const add = BOARD_TSX.slice(BOARD_TSX.indexOf('const handleTemplateConfirmAdd = '), BOARD_TSX.indexOf('const handleTemplateSelectDesk = '))
    expect(add).toContain('wouldPlacementBreakNoCompanion(')
    expect(add.indexOf('wouldPlacementBreakNoCompanion(')).toBeLessThan(add.indexOf('pushTemplateUndo('))
    const move = BOARD_TSX.slice(BOARD_TSX.indexOf('const handleTemplateMoveStudent = '), BOARD_TSX.indexOf('const handleTemplateDeleteStudent = '))
    expect(move).toContain('resolveTemplateEditorMoveNoCompanionBlock(')
    expect(move.indexOf('resolveTemplateEditorMoveNoCompanionBlock(')).toBeLessThan(move.indexOf('pushTemplateUndo('))
  })
})

describe('テンプレ作成の画面の「編集」（wave B-1: 印は授業 1 件に付くので、別の生徒へ替えたら落とす）', () => {
  const marked = student('a', 's001', { noCompanion: true, subject: '数' })
  it('生徒を別の生徒へ替えた → noCompanion と noCompanionReleased を落とす', () => {
    const next = dropTemplateEditorNoCompanionOnStudentChange({ ...marked, noCompanionReleased: true }, { ...marked, noCompanionReleased: true, name: '生徒s002', managedStudentId: 's002' })
    expect(next).not.toHaveProperty('noCompanion')
    expect(next).not.toHaveProperty('noCompanionReleased')
    expect(next.managedStudentId).toBe('s002')
  })
  it('科目だけ・メモだけの変更では残す（同じ生徒）', () => {
    expect(dropTemplateEditorNoCompanionOnStudentChange(marked, { ...marked, subject: '英' }).noCompanion).toBe(true)
    expect(dropTemplateEditorNoCompanionOnStudentChange(marked, { ...marked, noteSuffix: '(メモ)' }).noCompanion).toBe(true)
  })
  it('ID の無い古い生徒は名前で比べる（同じ名前なら残し、違えば落とす）', () => {
    const legacy: StudentEntry = { ...marked, managedStudentId: undefined }
    expect(dropTemplateEditorNoCompanionOnStudentChange(legacy, { ...legacy, managedStudentId: 's001' }).noCompanion).toBe(true)
    expect(dropTemplateEditorNoCompanionOnStudentChange(legacy, { ...legacy, name: '生徒s009', managedStudentId: 's009' })).not.toHaveProperty('noCompanion')
  })
  it('印の無い生徒は同じ参照のまま（項目を足さない）', () => {
    const plain = student('a', 's001')
    const after = { ...plain, name: '生徒s002', managedStudentId: 's002' }
    expect(dropTemplateEditorNoCompanionOnStudentChange(plain, after)).toBe(after)
  })
  it('handleTemplateConfirmEdit が書き込む生徒をこの関数に通す（字面）', () => {
    const edit = BOARD_TSX.slice(BOARD_TSX.indexOf('const handleTemplateConfirmEdit = '), BOARD_TSX.indexOf('const handleTemplateOpenAdd = '))
    expect(edit).toContain('dropTemplateEditorNoCompanionOnStudentChange(targetStudent, ')
  })
})

describe('テンプレ作成の画面の閉じた席を押す（wave B-2: フラグ OFF の教室はメニューを開かず文言を出す）', () => {
  const closed = desk([student('a', 's001', { noCompanion: true }), null])
  it('フラグ OFF で閉じた席 → 「同席不可の席には置けません」', () => {
    expect(resolveTemplateEmptySeatClickBlock(closed, 1, false)).toBe(NO_COMPANION_SEAT_BLOCKED_MESSAGE)
  })
  it('フラグ ON（メニューに「同席不可を解除」が出る）・閉じていない席・印の無い机 → null（メニューを開く）', () => {
    expect(resolveTemplateEmptySeatClickBlock(closed, 1, true)).toBeNull()
    expect(resolveTemplateEmptySeatClickBlock(desk([student('a', 's001', { noCompanion: true, noCompanionReleased: true }), null]), 1, false)).toBeNull()
    expect(resolveTemplateEmptySeatClickBlock(desk([student('a', 's001'), null]), 1, false)).toBeNull()
    expect(resolveTemplateEmptySeatClickBlock(desk(null), 0, false)).toBeNull()
  })
  it('handleTemplateStudentClick は空欄メニューを開く前にこの関数を通し、止めたらメニューを開かない（字面）', () => {
    const click = BOARD_TSX.slice(BOARD_TSX.indexOf('const handleTemplateStudentClick = '), BOARD_TSX.indexOf('const handleTemplateStartMove = '))
    const guard = click.indexOf('resolveTemplateEmptySeatClickBlock(')
    expect(guard).toBeGreaterThan(0)
    expect(guard).toBeLessThan(click.indexOf("mode: 'empty'"))
    expect(click.slice(guard, click.indexOf("mode: 'empty'"))).toContain('return')
  })
})
