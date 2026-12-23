import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from '../components/schedule-board/types'
import {
  OPERATION_TRACE_AUTO_CAP_SUMMARY,
  OPERATION_TRACE_AUTO_SAVE_LIMIT,
  OPERATION_TRACE_DIFF_ITEM_LIMIT,
  OPERATION_TRACE_LIMIT,
  OPERATION_TRACE_SAVE_LIMIT,
  OPERATION_TRACE_SUMMARY_LIMIT,
  appendOperationTrace,
  buildOperationTraceEntry,
  clearOperationTraceMemory,
  collectOperationTraceSinceLastSave,
  markOperationTraceSaved,
  peekOperationTrace,
  recordAutoBoardChange,
  recordOperationTrace,
  resetOperationTrace,
  selectOperationTraceSinceMarker,
  setOperationTraceClassroomId,
  summarizeBoardCommitForTrace,
  summarizeWeeksDiff,
  OPERATION_TRACE_STORAGE_CHAR_BUDGET,
  selectOperationTraceWithinStorageBudget,
} from './operationTrace'
import { clearOperationEvents, recordOperationEvent, setOperationLogClassroomId } from './operationLog'

function student(name: string, overrides: Partial<StudentEntry> = {}): StudentEntry {
  return {
    id: `s-${name}`,
    name,
    grade: '中1',
    subject: '数',
    lessonType: '通常',
    teacherType: '通常',
    ...overrides,
  } as StudentEntry
}

function desk(teacher: string, slots: [StudentEntry | null, StudentEntry | null], overrides: Partial<DeskCell> = {}): DeskCell {
  return { id: `d-${teacher}`, teacher, lesson: { id: 'l', studentSlots: slots }, ...overrides }
}

function cell(dateKey: string, slotNumber: number, desks: DeskCell[]): SlotCell {
  return { id: `${dateKey}-${slotNumber}`, dateKey, dayLabel: '月', dateLabel: dateKey, slotLabel: `${slotNumber}限`, slotNumber, timeLabel: '', isOpenDay: true, desks }
}

// localStorage の簡易スタブ(jsdom 無しの node 環境で永続化経路も検証する)。
function installStorage() {
  const store = new Map<string, string>()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  }
  vi.stubGlobal('window', { localStorage: storage })
  return store
}

describe('operationTrace: リングバッファと要約', () => {
  it('上限を超えたら古いものから捨てる', () => {
    let buffer = [] as ReturnType<typeof buildOperationTraceEntry>[]
    for (let index = 0; index < OPERATION_TRACE_LIMIT + 5; index += 1) {
      buffer = appendOperationTrace(buffer, buildOperationTraceEntry('board-commit', `op-${index}`))
    }
    expect(buffer).toHaveLength(OPERATION_TRACE_LIMIT)
    expect(buffer[0]?.summary).toBe('op-5')
    expect(buffer[buffer.length - 1]?.summary).toBe(`op-${OPERATION_TRACE_LIMIT + 4}`)
  })

  it('要約は空白を畳み、上限長で切る', () => {
    const entry = buildOperationTraceEntry('save', `  a\n\n b   ${'x'.repeat(OPERATION_TRACE_SUMMARY_LIMIT + 500)}`, new Date('2026-09-04T01:02:03.000Z'))
    expect(entry.at).toBe('2026-09-04T01:02:03.000Z')
    expect(entry.summary.startsWith('a b x')).toBe(true)
    expect(entry.summary.length).toBe(OPERATION_TRACE_SUMMARY_LIMIT)
    expect(entry.summary.endsWith('…')).toBe(true)
  })

  it('summarizeWeeksDiff は変わった机だけを「日付 限 机番: 前 → 後」で列挙する', () => {
    const before = [[cell('2026-09-04', 3, [desk('田中', [student('青木'), null]), desk('鈴木', [null, null])])]]
    const after = [[cell('2026-09-04', 3, [desk('田中', [null, null], { statusSlots: [{ id: 'st', studentId: 's-青木', sourceManagedLesson: false, name: '青木', grade: '中1', subject: '数', lessonType: '通常', teacherType: '通常', teacherName: '田中', dateKey: '2026-09-04', slotNumber: 3 } as unknown as StudentStatusEntry, null] }), desk('鈴木', [null, null])])]]
    const summary = summarizeWeeksDiff(before, after)
    // 生徒名に加えて生徒ID(#managedStudentId・無ければ盤面id)を添える(2026-09-04: 誰の何がバグかを取り違えない)。
    expect(summary).toBe('2026-09-04 3限 机1: 田中: 青木#s-青木(通常 数) / 空 → 田中: [青木#s-青木 数] / 空')
    expect(summarizeWeeksDiff(before, before)).toBe('')
  })

  it('名簿の生徒ID(managedStudentId)があればそれを優先して添える', () => {
    const before = [[cell('2026-09-04', 3, [desk('田中', [null, null])])]]
    const after = [[cell('2026-09-04', 3, [desk('田中', [student('青木', { managedStudentId: 's012' }), null])])]]
    expect(summarizeWeeksDiff(before, after)).toBe('2026-09-04 3限 机1: 田中: 空 / 空 → 田中: 青木#s012(通常 数) / 空')
  })

  it('回帰(2026-10-27 日大前校): 1 回で机を 14 台動かした操作も、要約が切れずに全部の机を読める', () => {
    // 10/26 の保存失敗で、保存に相乗りした痕跡から消えた作業を読み戻したとき、机を何台も動かした操作が 400 字で切れていた。
    expect(OPERATION_TRACE_SUMMARY_LIMIT).toBeGreaterThanOrEqual(2000)
    expect(OPERATION_TRACE_DIFF_ITEM_LIMIT).toBeGreaterThanOrEqual(20)
    const teachers = Array.from({ length: 14 }, (_, index) => `講師${index}`)
    const before = [[cell('2026-11-11', 3, teachers.map((name) => desk(name, [null, null])))]]
    const after = [[cell('2026-11-11', 3, teachers.map((name, index) => desk(name, [student(`生徒${index}`, { managedStudentId: `s${100 + index}` }), null])))]]
    const entry = buildOperationTraceEntry('board-commit', summarizeWeeksDiff(before, after))
    expect(entry.summary.endsWith('…')).toBe(false)
    expect(entry.summary).not.toContain('他')
    for (let index = 0; index < 14; index += 1) expect(entry.summary).toContain(`#s${100 + index}`)
  })

  it('回帰(2026-10-27 確認リスト sc-2): 机 1 台が長い操作(丸ごと振替)でも、末尾が机の途中で「…」切れにならず、入りきらない机は「他N件」に回る', () => {
    // 受付 20261027-144006023-5e34fa4b: 10/28 → 10/29 の丸ごと振替(机 45 台)の要約が 2000 字で切れ、16 台目の途中で「…」になっていた。
    const teachers = Array.from({ length: 30 }, (_, index) => `講師${index}`)
    const longStudent = (index: number, slot: number) => student(`とても長い名前の生徒さんの氏名${index}-${slot}号`, { managedStudentId: `s${100 + index}`, subject: '数' })
    const before = [[cell('2026-10-28', 5, teachers.map((name, index) => desk(name, [longStudent(index, 1), longStudent(index, 2)])))]]
    const after = [[cell('2026-10-28', 5, teachers.map(() => desk('', [null, null])))]]
    const prefix = '元に戻す: '
    const suffix = ' / 付随変更: 休日設定・未消化振替(抑制)・未消化振替(手動)・未消化講習・回数補正・通常授業抑制'
    const diff = summarizeWeeksDiff(before, after)
    const entry = buildOperationTraceEntry('undo', `${prefix}${diff}${suffix}`)
    expect(entry.summary.endsWith('…')).toBe(false)
    expect(entry.summary.length).toBeLessThanOrEqual(OPERATION_TRACE_SUMMARY_LIMIT)
    const rest = /他(\d+)件/u.exec(diff)
    expect(rest).not.toBeNull()
    const shownCount = diff.split(' | ').length - 1
    expect(shownCount + Number(rest![1])).toBe(30)
    // 並んだ机は途中で切れていない(最後の机も「→ 講師なし: 空 / 空」で終わる)
    expect(diff.split(' | ').slice(0, -1).every((part) => part.endsWith('→ 講師なし: 空 / 空'))).toBe(true)
  })

  it('localStorage へ書く分は合計文字数の予算に収め、新しい方を残す(メモリのバッファは減らさない)', () => {
    const entries = Array.from({ length: 10 }, (_, index) => buildOperationTraceEntry('board-commit', `${index}-${'x'.repeat(90)}`))
    const kept = selectOperationTraceWithinStorageBudget(entries, 500)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThan(10)
    expect(kept[kept.length - 1]?.summary.startsWith('9-')).toBe(true)
    expect(selectOperationTraceWithinStorageBudget(entries)).toHaveLength(10)
    // 最悪(1000 件 × 上限長)でも localStorage の 5MB 枠(UTF-16 で約 250 万字)を食い切らない予算
    expect(OPERATION_TRACE_STORAGE_CHAR_BUDGET).toBeLessThanOrEqual(1_000_000)
  })

  it('要約の上限はサーバー(functions/src/developerReport.ts)と同じ値', () => {
    const server = readFileSync(fileURLToPath(new URL('../../functions/src/developerReport.ts', import.meta.url)), 'utf8')
    expect(server).toContain(`export const DEVELOPER_REPORT_TRACE_SUMMARY_LIMIT = ${OPERATION_TRACE_SUMMARY_LIMIT}`)
  })

  it('summarizeWeeksDiff は列挙上限を超えた分を「他N件」にまとめ、机の追加/削除も拾う', () => {
    const manyDesks = Array.from({ length: OPERATION_TRACE_DIFF_ITEM_LIMIT + 3 }, (_, index) => desk(`T${index}`, [null, null]))
    const before = [[cell('2026-09-05', 1, manyDesks)]]
    const after = [[cell('2026-09-05', 1, manyDesks.map((_, index) => desk(`T${index}`, [student(`生徒${index}`), null])))]]
    const summary = summarizeWeeksDiff(before, after)
    expect(summary).toContain(`他${3}件`)
    expect(summary.split(' | ')).toHaveLength(OPERATION_TRACE_DIFF_ITEM_LIMIT + 1)

    const removed = summarizeWeeksDiff([[cell('2026-09-05', 1, [desk('A', [null, null])])]], [[cell('2026-09-05', 1, [])]])
    expect(removed).toBe('2026-09-05 1限 机1: A: 空 / 空 → (机なし)')
  })

  it('summarizeBoardCommitForTrace は机の変化が無くても付随変更(休日/在庫/補正)を名前で残す', () => {
    const weeks = [[cell('2026-09-04', 1, [desk('田中', [null, null])])]]
    expect(summarizeBoardCommitForTrace({ previousWeeks: weeks, nextWeeks: weeks, holidayChanged: true, suppressedMakeupChanged: true })).toBe('机の変化なし / 付随変更: 休日設定・未消化振替(抑制)')
    expect(summarizeBoardCommitForTrace({ previousWeeks: weeks, nextWeeks: weeks })).toBe('机の変化なし')
  })
})

describe('operationTrace: 前後が同じ参照の週は読まない(2026-12-23・操作の計算量)', () => {
  /** 机の中身を読んだ回数を数える週(時間ではなく回数で固定する)。 */
  function countedWeek(cells: SlotCell[]) {
    const counter = { reads: 0 }
    const countDesk = (entry: DeskCell) => new Proxy(entry, { get: (target, key) => { counter.reads += 1; return Reflect.get(target, key) } })
    return { week: cells.map((entry) => ({ ...entry, desks: entry.desks.map(countDesk) })), counter }
  }
  const day = (index: number) => new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10)
  const weekAt = (index: number, name = `生徒${index}`) => [cell(day(index), 1, [desk('講師1', [student(name), null])]), cell(day(index), 2, [desk('講師2', [null, null])])]
  /** 参照を共有しない写しで作った答え(=全部の週を読む答え)と 1 文字も違わない。 */
  function expectSameAsFullRead(previous: SlotCell[][], next: SlotCell[][]) {
    const summary = summarizeWeeksDiff(previous, next)
    expect(summary).toBe(summarizeWeeksDiff(structuredClone(previous), structuredClone(next)))
    return summary
  }

  it('156 週のうち 1 週だけ変えたら、残り 155 週の机は 1 度も読まない(要約は同じ)', () => {
    const counted = Array.from({ length: 156 }, (_, index) => countedWeek(weekAt(index)))
    const previous = counted.map((entry) => entry.week)
    const next = previous.slice()
    next[100] = weekAt(100, '生徒X')
    const summary = summarizeWeeksDiff(previous, next)
    expect(counted.reduce((total, entry, index) => total + (index === 100 ? 0 : entry.counter.reads), 0)).toBe(0)
    expect(counted[100].counter.reads).toBeGreaterThan(0)
    expect(summary).toBe(`${day(100)} 1限 机1: 講師1: 生徒100#s-生徒100(通常 数) / 空 → 講師1: 生徒X#s-生徒X(通常 数) / 空`)
  })

  it('週の追加・削除・並び替え・差し替えが混ざっても、全部の週を読んだ答えと 1 文字も違わない', () => {
    const weeks = Array.from({ length: 6 }, (_, index) => weekAt(index))
    const [w0, w1, w2, w3, w4, w5] = weeks
    expect(expectSameAsFullRead(weeks, [...weeks])).toBe('')
    expect(expectSameAsFullRead(weeks, [w5, w4, w3, w2, w1, w0])).toBe('')
    expect(expectSameAsFullRead(weeks, [weekAt(9), ...weeks])).toContain('(机なし) →')
    expect(expectSameAsFullRead(weeks, [w0, w1, w3, w4, w5])).toContain('→ (机なし)')
    expect(expectSameAsFullRead(weeks, [w4, weekAt(2, '生徒Y'), w0, weekAt(8), w5])).toContain('生徒Y')
    expect(expectSameAsFullRead([], weeks)).not.toBe('')
    expect(expectSameAsFullRead(weeks, [])).not.toBe('')
  })

  it('同じ日が 2 つの週に重なっていても(後の週が勝つ)、全部の週を読んだ答えと同じ', () => {
    const shared = weekAt(0)
    const overlap = weekAt(0, '生徒Z')
    const other = weekAt(1)
    expectSameAsFullRead([shared, other], [shared, overlap, other])
    expectSameAsFullRead([shared, other], [overlap, shared, other])
    expectSameAsFullRead([shared, overlap], [overlap, shared])
    expectSameAsFullRead([shared, overlap, other], [shared, other])
  })
})

describe('operationTrace: 教室ごとの記録と localStorage 永続化', () => {
  beforeEach(() => {
    clearOperationTraceMemory()
    clearOperationEvents()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('教室未登録なら記録しない(別教室への混入防止)', () => {
    installStorage()
    expect(recordOperationTrace('board-commit', 'x')).toBeNull()
    expect(peekOperationTrace('c1')).toEqual([])
  })

  it('記録は教室ごとに分かれ、localStorage にも書かれ、メモリを捨てても読み戻せる', () => {
    const store = installStorage()
    setOperationTraceClassroomId('c1')
    recordOperationTrace('board-commit', '操作A')
    setOperationTraceClassroomId('c2')
    recordOperationTrace('undo', '操作B')
    expect(peekOperationTrace('c1').map((e) => e.summary)).toEqual(['操作A'])
    expect(peekOperationTrace('c2').map((e) => e.summary)).toEqual(['操作B'])
    expect(store.has('operation-trace:c1')).toBe(true)

    // 再読み込み相当: メモリを捨てても localStorage から復元される。
    clearOperationTraceMemory()
    expect(peekOperationTrace('c1').map((e) => e.summary)).toEqual(['操作A'])
    // peek はバッファを消さない(報告後も痕跡は残る)。
    expect(peekOperationTrace('c1')).toHaveLength(1)

    resetOperationTrace('c1')
    expect(peekOperationTrace('c1')).toEqual([])
    expect(store.has('operation-trace:c1')).toBe(false)
  })

  it('localStorage が壊れていても落ちず、無いときも記録できる(メモリのみ)', () => {
    const store = installStorage()
    store.set('operation-trace:c3', '{not json')
    setOperationTraceClassroomId('c3')
    expect(recordOperationTrace('save', 'ok')).not.toBeNull()
    expect(peekOperationTrace('c3').map((e) => e.summary)).toEqual(['ok'])

    vi.unstubAllGlobals()
    clearOperationTraceMemory()
    setOperationTraceClassroomId('c4')
    expect(recordOperationTrace('save', 'no-window')).not.toBeNull()
    expect(peekOperationTrace('c4')).toHaveLength(1)
  })

  it('操作ログ(operationLog)の記録は痕跡にも写る(1本の時系列で読める)', () => {
    installStorage()
    setOperationLogClassroomId('c5')
    setOperationTraceClassroomId('c5')
    recordOperationEvent('lesson-delete', { studentName: '青木 太郎', subject: '数' })
    const trace = peekOperationTrace('c5')
    expect(trace).toHaveLength(1)
    expect(trace[0]?.kind).toBe('operation-event')
    expect(trace[0]?.summary).toBe('lesson-delete studentName=青木 太郎 subject=数')
  })
})

describe('operationTrace: 要約は本体の操作を止めない', () => {
  it('壊れた盤面データでも例外を出さず、失敗を示す文字列を返す', () => {
    const broken = [[{ dateKey: '2026-09-04', slotNumber: 1, desks: null }]] as unknown as SlotCell[][]
    expect(summarizeWeeksDiff(broken, broken)).toBe('(差分要約に失敗)')
    expect(summarizeBoardCommitForTrace({ previousWeeks: broken, nextWeeks: broken, holidayChanged: true })).toBe('(差分要約に失敗) / 付随変更: 休日設定')
  })
})

describe('operationTrace: 保存への相乗り(2026-10-22 案 2・前回保存以降の切り出しと印)', () => {
  beforeEach(() => {
    clearOperationTraceMemory()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('端末内の保持は 1000 件・保存に載せるのは最大 300 件(報告と同じ)', () => {
    expect(OPERATION_TRACE_LIMIT).toBe(1000)
    expect(OPERATION_TRACE_SAVE_LIMIT).toBe(300)
  })

  it('selectOperationTraceSinceMarker: 印より新しい痕跡だけを古い順に返し、上限を超えたら新しい方を残す', () => {
    const entries = ['01', '02', '03', '04'].map((m) => ({ at: `2026-10-22T06:${m}:00.000Z`, kind: 'board-commit' as const, summary: m }))
    expect(selectOperationTraceSinceMarker(entries, '2026-10-22T06:02:00.000Z').map((e) => e.summary)).toEqual(['03', '04'])
    // 印が無ければ全部(初回)。上限は新しい方から。
    expect(selectOperationTraceSinceMarker(entries, '').map((e) => e.summary)).toEqual(['01', '02', '03', '04'])
    expect(selectOperationTraceSinceMarker(entries, '', 2).map((e) => e.summary)).toEqual(['03', '04'])
    // 印と同じ時刻の痕跡は「載せた」扱い(> で比較)。
    expect(selectOperationTraceSinceMarker(entries, '2026-10-22T06:04:00.000Z')).toEqual([])
  })

  it('collect → markOperationTraceSaved で印が進み、次の collect は新しい分だけ。印は localStorage にも残る', () => {
    const store = installStorage()
    setOperationTraceClassroomId('c1')
    recordOperationTrace('board-commit', '操作A')
    recordOperationTrace('undo', '操作B')
    const first = collectOperationTraceSinceLastSave('c1')
    expect(first.map((e) => e.summary)).toEqual(['操作A', '操作B'])
    // collect はバッファを消さない(報告の recentOperations は引き続き全件)。
    expect(peekOperationTrace('c1')).toHaveLength(2)

    markOperationTraceSaved('c1', first)
    expect(store.get('operation-trace-saved:c1')).toBe(first[1].at)
    expect(collectOperationTraceSinceLastSave('c1')).toEqual([])

    // 次の操作は印より後の時刻になるように少し待ってから記録する。
    const later = new Date(Date.parse(first[1].at) + 5).toISOString()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(later))
    recordOperationTrace('save', '操作C')
    vi.useRealTimers()
    expect(collectOperationTraceSinceLastSave('c1').map((e) => e.summary)).toEqual(['操作C'])

    // 再読み込み相当: メモリを捨てても印は localStorage から戻る。
    clearOperationTraceMemory()
    expect(collectOperationTraceSinceLastSave('c1').map((e) => e.summary)).toEqual(['操作C'])
  })

  it('保存に失敗したら印を進めない(次の保存に同じ分がもう一度乗る)・空の送信では印を触らない・教室未指定は空', () => {
    installStorage()
    setOperationTraceClassroomId('c2')
    recordOperationTrace('board-commit', 'X')
    const sent = collectOperationTraceSinceLastSave('c2')
    expect(sent).toHaveLength(1)
    // 失敗 = markOperationTraceSaved を呼ばない → もう一度同じ分が返る。
    expect(collectOperationTraceSinceLastSave('c2')).toEqual(sent)
    markOperationTraceSaved('c2', [])
    expect(collectOperationTraceSinceLastSave('c2')).toEqual(sent)
    expect(collectOperationTraceSinceLastSave('')).toEqual([])
    markOperationTraceSaved('c2', sent)
    // 古い印で上書きしない。
    markOperationTraceSaved('c2', [{ at: '2000-01-01T00:00:00.000Z', kind: 'save', summary: 'old' }])
    expect(collectOperationTraceSinceLastSave('c2')).toEqual([])
  })

  it('localStorage が無くても動く(メモリの印だけ)', () => {
    vi.unstubAllGlobals()
    setOperationTraceClassroomId('c3')
    recordOperationTrace('auto', 'Y')
    const sent = collectOperationTraceSinceLastSave('c3')
    markOperationTraceSaved('c3', sent)
    expect(collectOperationTraceSinceLastSave('c3')).toEqual([])
  })
})

describe('operationTrace: 教室をまたがない(INV-08 の兄弟・保存への相乗り)', () => {
  beforeEach(() => {
    clearOperationTraceMemory()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('c1 の痕跡は collect(c2) に混ざらず、c1 の印を進めても c2 の切り出しは変わらない', () => {
    installStorage()
    setOperationTraceClassroomId('c1')
    recordOperationTrace('board-commit', 'c1 の操作')
    setOperationTraceClassroomId('c2')
    recordOperationTrace('undo', 'c2 の操作')
    const c1 = collectOperationTraceSinceLastSave('c1')
    const c2 = collectOperationTraceSinceLastSave('c2')
    expect(c1.map((e) => e.summary)).toEqual(['c1 の操作'])
    expect(c2.map((e) => e.summary)).toEqual(['c2 の操作'])
    markOperationTraceSaved('c1', c1)
    expect(collectOperationTraceSinceLastSave('c1')).toEqual([])
    expect(collectOperationTraceSinceLastSave('c2').map((e) => e.summary)).toEqual(['c2 の操作'])
  })

  it('App.tsx の配線: 痕跡は空でないときだけ送り、印は保存成功(callable の後)でだけ進める(失敗の catch では進めない)', () => {
    const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8').replace(/\r\n/gu, '\n')
    expect(app).toContain("...(operationTrace.length > 0 ? { operationTrace } : {}),")
    const call = app.indexOf('result = await saveClassroomSnapshotViaFunction({')
    const mark = app.indexOf('markOperationTraceSaved(targetClassroom.id, operationTrace)')
    const restore = app.indexOf('restoreOperationEvents(targetClassroom.id, operationEvents)')
    expect(call).toBeGreaterThan(-1)
    expect(mark).toBeGreaterThan(call)
    // 失敗側の catch(操作ログを戻す場所)より前にあり、catch の中には無い。
    expect(mark).toBeLessThan(restore)
    expect(app.slice(restore - 400, restore + 200)).not.toContain('markOperationTraceSaved(')
  })
})

// 自動処理の操作痕跡(2026-11-09 オーナー「並べたとおりになっていない」の理由を後から追う・INV-02 / INV-03)。
// 再反映・盤面を開いたときの再反映・起動時の自己修復・QR 提出の反映が机を変えたときだけ「自動: <処理名>: <机の差>」を残す。
// 記録の嵐を防ぐ: 机が変わらなければ残さない・前回保存以降で直前の自動処理の行と同じ要約は残さない・前回保存以降の自動処理の行は 50 件まで。
describe('operationTrace: 自動処理の記録(recordAutoBoardChange)', () => {
  const weeksWithTeacher = (teacher: string): SlotCell[][] => [[cell('2026-11-10', 1, [desk(teacher, [student('青木', { managedStudentId: 's001' }), null])])]]
  const autoLines = (classroomId: string) => peekOperationTrace(classroomId).filter((entry) => entry.summary.startsWith('自動: '))
  let clock = Date.parse('2026-11-09T01:00:00.000Z')
  beforeEach(() => {
    clearOperationTraceMemory()
    installStorage()
    vi.useFakeTimers()
    clock = Date.parse('2026-11-09T01:00:00.000Z')
    vi.setSystemTime(clock)
    setOperationTraceClassroomId('auto1')
    resetOperationTrace('auto1')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const tick = () => {
    clock += 1000
    vi.setSystemTime(clock)
  }

  it('机が変わらないときは何も残さない', () => {
    recordAutoBoardChange('board-rebuild', '再反映(基本データ・テンプレの変更)', weeksWithTeacher('田中'), weeksWithTeacher('田中'))
    expect(peekOperationTrace('auto1')).toEqual([])
  })

  it('机が変わったら「自動: <処理名>: <机の差>」を 1 行残す(生徒は 名前#ID)', () => {
    recordAutoBoardChange('board-rebuild', '再反映(基本データ・テンプレの変更)', weeksWithTeacher('田中'), weeksWithTeacher('佐藤'))
    const trace = peekOperationTrace('auto1')
    expect(trace).toHaveLength(1)
    expect(trace[0].kind).toBe('board-rebuild')
    expect(trace[0].summary).toBe('自動: 再反映(基本データ・テンプレの変更): 2026-11-10 1限 机1: 田中: 青木#s001(通常 数) / 空 → 佐藤: 青木#s001(通常 数) / 空')
  })

  it('教室が未登録なら残さない(別教室へ混入させない)', () => {
    setOperationTraceClassroomId('')
    recordAutoBoardChange('auto', 'QR 提出の反映', weeksWithTeacher('田中'), weeksWithTeacher('佐藤'))
    expect(peekOperationTrace('auto1')).toEqual([])
  })

  it('同じ要約が続けば 1 行(間に手の操作が入っても、直前の自動処理の行と同じなら残さない)・違う要約なら残す', () => {
    recordAutoBoardChange('board-rebuild', '盤面を開いたときの再反映', weeksWithTeacher('田中'), weeksWithTeacher('佐藤'))
    tick()
    recordAutoBoardChange('board-rebuild', '盤面を開いたときの再反映', weeksWithTeacher('田中'), weeksWithTeacher('佐藤'))
    tick()
    recordOperationTrace('board-commit', '手の操作')
    tick()
    recordAutoBoardChange('board-rebuild', '盤面を開いたときの再反映', weeksWithTeacher('田中'), weeksWithTeacher('佐藤'))
    expect(autoLines('auto1')).toHaveLength(1)
    tick()
    recordAutoBoardChange('auto', '起動時の自己修復(QR 提出の講師)', weeksWithTeacher('田中'), weeksWithTeacher('鈴木'))
    expect(autoLines('auto1').map((entry) => entry.kind)).toEqual(['board-rebuild', 'auto'])
    expect(peekOperationTrace('auto1')).toHaveLength(3)
  })

  it('前回保存以降の自動処理の行は 50 件まで。超えたら 1 回だけ「自動処理の記録を省略(上限)」を残し、手の操作の行は押し出さない', () => {
    expect(OPERATION_TRACE_AUTO_SAVE_LIMIT).toBe(50)
    recordOperationTrace('board-commit', '手の操作(前)')
    for (let index = 0; index < 60; index += 1) {
      tick()
      recordAutoBoardChange('board-rebuild', '再反映(基本データ・テンプレの変更)', weeksWithTeacher('田中'), weeksWithTeacher(`講師${index}`))
    }
    tick()
    recordOperationTrace('board-commit', '手の操作(後)')
    const lines = autoLines('auto1')
    expect(lines).toHaveLength(51)
    expect(lines.filter((entry) => entry.summary === OPERATION_TRACE_AUTO_CAP_SUMMARY)).toHaveLength(1)
    expect(lines[50].summary).toBe(OPERATION_TRACE_AUTO_CAP_SUMMARY)
    expect(OPERATION_TRACE_AUTO_CAP_SUMMARY).toBe('自動: 自動処理の記録を省略(上限)')
    const summaries = peekOperationTrace('auto1').map((entry) => entry.summary)
    expect(summaries[0]).toBe('手の操作(前)')
    expect(summaries[summaries.length - 1]).toBe('手の操作(後)')
    expect(collectOperationTraceSinceLastSave('auto1')).toHaveLength(53)
  })

  it('保存が成功したら数え直す(次の保存ぶんはまた 50 件まで残る)', () => {
    for (let index = 0; index < 55; index += 1) {
      tick()
      recordAutoBoardChange('auto', 'QR 提出の反映', weeksWithTeacher('田中'), weeksWithTeacher(`講師${index}`))
    }
    expect(autoLines('auto1')).toHaveLength(51)
    markOperationTraceSaved('auto1', collectOperationTraceSinceLastSave('auto1'))
    tick()
    recordAutoBoardChange('auto', 'QR 提出の反映', weeksWithTeacher('田中'), weeksWithTeacher('保存後の講師'))
    const sinceSave = collectOperationTraceSinceLastSave('auto1')
    expect(sinceSave.map((entry) => entry.summary)).toHaveLength(1)
    expect(sinceSave[0].summary).toContain('保存後の講師')
  })

  // 修正ラウンド 1(レビュー Minor-5 a): 保存に失敗した(markOperationTraceSaved を呼ばない)ときは印が進まないので、上限は解けない。
  it('保存に失敗した(印を進めない)ら上限は解けない(省略の行のあとは次の保存が成功するまで残さない)', () => {
    for (let index = 0; index < 55; index += 1) {
      tick()
      recordAutoBoardChange('auto', 'QR 提出の反映', weeksWithTeacher('田中'), weeksWithTeacher(`講師${index}`))
    }
    expect(autoLines('auto1')).toHaveLength(51)
    // 保存リクエストに載せる分を切り出したが、保存は失敗した(markOperationTraceSaved を呼ばない)。
    const sent = collectOperationTraceSinceLastSave('auto1')
    expect(sent).toHaveLength(51)
    tick()
    recordOperationTrace('save', '保存失敗: テスト')
    tick()
    recordAutoBoardChange('auto', 'QR 提出の反映', weeksWithTeacher('田中'), weeksWithTeacher('保存失敗後の講師'))
    expect(autoLines('auto1')).toHaveLength(51)
    expect(peekOperationTrace('auto1').some((entry) => entry.summary.includes('保存失敗後の講師'))).toBe(false)
    // 次の保存の切り出しには、失敗した保存の分(自動の 51 行)ももう一度乗る。
    expect(collectOperationTraceSinceLastSave('auto1').filter((entry) => entry.summary.startsWith('自動: '))).toHaveLength(51)
  })

  it('記録の失敗で本体を止めない(壊れた盤面でも例外を出さない)', () => {
    const broken = [[{ dateKey: '2026-09-04', slotNumber: 1, desks: null }]] as unknown as SlotCell[][]
    expect(() => recordAutoBoardChange('auto', 'QR 提出の反映', broken, broken)).not.toThrow()
  })
})
