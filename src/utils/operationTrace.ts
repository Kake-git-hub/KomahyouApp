// 操作痕跡（「開発者へ報告」ボタンに同梱する、端末内だけの全操作リングバッファ）。
//
// 背景（2026-09-04 オーナー指示）: 室長から「この一ヶ月でバグがあったが忙しくて自分で対処した」と連絡があり、
// 何が起きたか追えなかった。全操作をサーバーへ常時送るのはコスト・ノイズともに見合わないので、
// **全操作は端末内(メモリ＋localStorage)にだけ残し、利用者が「開発者へ報告」を押した時だけ**直近分を
// 報告に同梱してサーバーへ送る。
//
// 設計の要点:
//  - 操作ログ `operationLog.ts`（在庫が減る・記録が消える操作だけをサーバーへ書く監査記録）とは別物。
//    こちらは**盤面が変わる全ての確定(commitWeeks)・undo/redo・保存・別タブからのメッセージ**を、
//    生徒名など人が読める要約で残す。操作ログのイベントもこちらへ写す（1本で時系列を読めるように）。
//  - サーバーへは書かない。報告に同梱されるまでは端末外に出ない。
//  - localStorage にも書いて再読み込みを跨いで残す（「昨日おかしかった」報告にも間に合わせる）。
//    容量は件数上限で抑える。読めなくても動作に影響しない（try/catch で握る）。
//  - モジュールスコープの単純なバッファ。巨大な ScheduleBoardScreen へ props を通さず記録できる
//    (operationLog.ts と同じ方式)。

import type { DeskCell, SlotCell } from '../components/schedule-board/types'
import { formatDeskTeacherLabel } from './deskTeacherLabel'

export type OperationTraceKind =
  /** 盤面の確定（commitWeeks）。summary に変わった机の差分を入れる */
  | 'board-commit'
  /** テンプレ/基本データ反映などの盤面再構築 */
  | 'board-rebuild'
  | 'undo'
  | 'redo'
  /** 手動保存の開始・成功・失敗 */
  | 'save'
  /** 操作ログ(operationLog)に記録された監査イベントの写し */
  | 'operation-event'
  /** 日程表など別タブから届いた postMessage */
  | 'schedule-message'
  /** 画面遷移・教室切替など */
  | 'navigation'
  /** 自動処理（起動時自己修復・QR提出反映など） */
  | 'auto'
  /** 画面で捕まえた例外(window.onerror / unhandledrejection / React ErrorBoundary・2026-10-22 案 3)。clientErrorCapture.ts が記録する */
  | 'error'

export type OperationTraceEntry = {
  /** ISO 時刻（クライアント時計） */
  at: string
  kind: OperationTraceKind
  /** 人が読める1行要約（生徒名など可。端末外へ出るのは報告時のみ） */
  summary: string
}

/**
 * 端末内に保持する件数の上限。2026-10-22(案 2)に 300 → 1000 へ拡大(「昨日おかしかった」をより長く遡れるように)。
 * 報告に同梱するのは新しい方から DEVELOPER_REPORT_TRACE_LIMIT(300)件、保存に相乗りさせるのは前回保存以降(最大 300 件)なので、
 * Firestore 文書(1MiB)の予算はこの値に依らない。localStorage は合計文字数の予算(OPERATION_TRACE_STORAGE_CHAR_BUDGET)で抑える。
 */
export const OPERATION_TRACE_LIMIT = 1000
/** 1 回の保存に相乗りさせる件数の上限(新しい方から)。サーバー functions/src/operationTraces.ts と同じ値。 */
export const OPERATION_TRACE_SAVE_LIMIT = 300
/** 1件の要約の最大長。差分が巨大でも1行に抑える。 */
/**
 * 2026-10-27 に 400 → 2000 へ拡大(オーナー判断 B)。日大前校の保存失敗(10/26)で、消えた作業をこの痕跡から読み戻したが、
 * 1 回で机を何台も動かした操作が 400 字で切れて一部が読めなかった。サーバー側 DEVELOPER_REPORT_TRACE_SUMMARY_LIMIT と同じ値。
 */
export const OPERATION_TRACE_SUMMARY_LIMIT = 2000
/** 盤面差分で列挙する机の上限。超えた分は「他N件」にまとめる。2026-10-27 に 6 → 20(机 1 台 ≒ 100 字 × 20 ≒ 要約の上限)。 */
export const OPERATION_TRACE_DIFF_ITEM_LIMIT = 20
/**
 * 盤面差分の机の列挙に使える文字数(要約の上限から、前置き「元に戻す: 」「通常授業テンプレ保存・差分反映（…）: 」と
 * 後ろの「 / 付随変更: …」「 | 他N件」の分を残した値)。2026-10-27 確認リスト sc-2(受付 20261027-144006023-5e34fa4b):
 * 丸ごと振替は机 1 台が 110〜130 字あり、20 台並べると 2000 字を超えて末尾が「…」で机の途中から切れていた。
 * 入りきらない机は途中で切らずに「他N件」へ回す(どの机が書かれていないかの境目が読めるように)。
 */
export const OPERATION_TRACE_DIFF_CHAR_BUDGET = OPERATION_TRACE_SUMMARY_LIMIT - 200
/**
 * localStorage に書く痕跡の合計文字数の予算(教室ごと)。要約を 2000 字に広げたので、1000 件 × 2000 字の最悪でも
 * 5MB の枠を食い切らないよう、超えたら古い方から localStorage へ書かない(メモリ上のバッファはそのまま)。
 * 普段の要約は 100〜300 字なので、ふだんは 1000 件すべてが残る。
 */
export const OPERATION_TRACE_STORAGE_CHAR_BUDGET = 800_000
const STORAGE_KEY_PREFIX = 'operation-trace:'
/** 保存に相乗りさせた最後の痕跡の時刻(教室ごと)。再読み込みを跨いで「前回保存以降」を正しく切り出すため localStorage にも置く。 */
const SAVED_MARKER_KEY_PREFIX = 'operation-trace-saved:'

export function appendOperationTrace(
  buffer: OperationTraceEntry[],
  entry: OperationTraceEntry,
  limit: number = OPERATION_TRACE_LIMIT,
): OperationTraceEntry[] {
  const next = [...buffer, entry]
  return next.length > limit ? next.slice(next.length - limit) : next
}

export function buildOperationTraceEntry(kind: OperationTraceKind, summary: string, now: Date = new Date()): OperationTraceEntry {
  const trimmed = summary.replace(/\s+/gu, ' ').trim()
  return {
    at: now.toISOString(),
    kind,
    summary: trimmed.length > OPERATION_TRACE_SUMMARY_LIMIT ? `${trimmed.slice(0, OPERATION_TRACE_SUMMARY_LIMIT - 1)}…` : trimmed,
  }
}

// ---------------------------------------------------------------------------
// 盤面差分の要約（commitWeeks の前後 weeks を比較して「どの机が何から何に変わったか」を1行にする）
// ---------------------------------------------------------------------------

function describeDesk(desk: DeskCell): string {
  const teacher = formatDeskTeacherLabel(desk.teacher).trim() || '講師なし'
  const students = (desk.lesson?.studentSlots ?? [null, null]).map((student, index) => {
    if (!student) {
      const status = desk.statusSlots?.[index]
      if (status) return `[${status.name}${formatStudentIdForTrace(status.managedStudentId, status.studentId)}${status.subject ? ` ${status.subject}` : ''}${status.moveDestinationDateKey ? ` 移)${status.moveDestinationDateKey}` : ''}]`
      const memo = desk.memoSlots?.[index]
      return memo ? `メモ:${memo}` : '空'
    }
    const marks = [
      student.lessonType,
      student.subject,
      student.makeupSourceLabel ? `振)${student.makeupSourceLabel}` : '',
      student.sameDayMoveSourceLabel ? `移)${student.sameDayMoveSourceLabel}` : '',
      student.noteSuffix ?? '',
    ].filter(Boolean).join(' ')
    return `${student.name}${formatStudentIdForTrace(student.managedStudentId, student.id)}(${marks})`
  })
  return `${teacher}: ${students.join(' / ')}`
}

/**
 * 生徒の識別子を「#id」で添える（オーナー指示 2026-09-04: 誰の何がバグだったかを取り違えずに追うため）。
 * 名簿の生徒ID(managedStudentId)を優先し、無ければ盤面上の id を使う。
 */
function formatStudentIdForTrace(managedStudentId: string | undefined, fallbackId: string | undefined): string {
  const id = managedStudentId?.trim() || fallbackId?.trim() || ''
  return id ? `#${id}` : ''
}

function indexDesks(weeks: SlotCell[][]): Map<string, { cell: SlotCell; desk: DeskCell; deskIndex: number }> {
  const map = new Map<string, { cell: SlotCell; desk: DeskCell; deskIndex: number }>()
  for (const week of weeks) {
    for (const cell of week) {
      cell.desks.forEach((desk, deskIndex) => {
        map.set(`${cell.dateKey}#${cell.slotNumber}#${deskIndex}`, { cell, desk, deskIndex })
      })
    }
  }
  return map
}

/**
 * 前後の両方に同じ参照で入っている週を比較から外す(2026-12-23・操作の計算量)。同じ物は同じ文字になるので、要約は全部の週を読んだときと変わらない。
 * 机は「日付・時限・机番」で引き、同じ日が 2 つの週に重なると後の週が勝つ。外す週の日がほかの週にもあるときは結果が変わりうるので、外さずに全部比べる。
 */
function excludeSharedWeeks(previousWeeks: SlotCell[][], nextWeeks: SlotCell[][]): { previousWeeks: SlotCell[][]; nextWeeks: SlotCell[][] } {
  const all = { previousWeeks, nextWeeks }
  const previousSet = new Set(previousWeeks)
  const shared = new Set(nextWeeks.filter((week) => previousSet.has(week)))
  if (shared.size === 0) return all
  const weekByDate = new Map<string, SlotCell[]>()
  for (const week of new Set([...previousWeeks, ...nextWeeks])) {
    for (const cell of week) {
      // 壊れた盤面(机の並びが無い)は今までどおり「(差分要約に失敗)」にするため、外さずに全部比べる。
      if (!Array.isArray(cell.desks)) return all
      const owner = weekByDate.get(cell.dateKey)
      if (owner && owner !== week && (shared.has(owner) || shared.has(week))) return all
      weekByDate.set(cell.dateKey, week)
    }
  }
  return { previousWeeks: previousWeeks.filter((week) => !shared.has(week)), nextWeeks: nextWeeks.filter((week) => !shared.has(week)) }
}

/**
 * 前後の盤面を比較し、変わった机だけを「日付 限 机番: 前 → 後」で列挙した1行要約を返す。
 * 変化が無ければ空文字。比較は表示に効く項目(講師・生徒・出欠・メモ)の文字列化で行う。
 */
export function summarizeWeeksDiff(previousWeeks: SlotCell[][], nextWeeks: SlotCell[][]): string {
  // 痕跡の要約で本体の操作(commitWeeks)を止めない: 想定外の形が来ても例外を外へ出さない。
  try {
    return summarizeWeeksDiffUnsafe(previousWeeks, nextWeeks)
  } catch {
    return '(差分要約に失敗)'
  }
}

function summarizeWeeksDiffUnsafe(previousWeeks: SlotCell[][], nextWeeks: SlotCell[][]): string {
  const compared = excludeSharedWeeks(previousWeeks, nextWeeks)
  const before = indexDesks(compared.previousWeeks)
  const after = indexDesks(compared.nextWeeks)
  const keys = new Set<string>([...before.keys(), ...after.keys()])
  const changes: string[] = []
  const sortedKeys = [...keys].sort()
  for (const key of sortedKeys) {
    const prev = before.get(key)
    const next = after.get(key)
    const prevText = prev ? describeDesk(prev.desk) : '(机なし)'
    const nextText = next ? describeDesk(next.desk) : '(机なし)'
    if (prevText === nextText) continue
    const cell = (next ?? prev)!.cell
    const deskIndex = (next ?? prev)!.deskIndex
    changes.push(`${cell.dateKey} ${cell.slotNumber}限 机${deskIndex + 1}: ${prevText} → ${nextText}`)
  }
  if (changes.length === 0) return ''
  // 机の数(最大 20)と文字数(OPERATION_TRACE_DIFF_CHAR_BUDGET)の両方に収まる分だけ並べる。1 台目は長くても載せる(後で上限長で切られる)。
  const shown: string[] = []
  let length = 0
  for (const change of changes) {
    if (shown.length >= OPERATION_TRACE_DIFF_ITEM_LIMIT) break
    const added = (shown.length > 0 ? 3 : 0) + change.length
    if (shown.length > 0 && length + added > OPERATION_TRACE_DIFF_CHAR_BUDGET) break
    shown.push(change)
    length += added
  }
  const rest = changes.length - shown.length
  return `${shown.join(' | ')}${rest > 0 ? ` | 他${rest}件` : ''}`
}

/** commitWeeks 1回分の要約。机の差分に加え、机に現れない付随変更（休日・在庫・補正）も名前で残す。 */
export function summarizeBoardCommitForTrace(input: {
  previousWeeks: SlotCell[][]
  nextWeeks: SlotCell[][]
  holidayChanged?: boolean
  suppressedMakeupChanged?: boolean
  manualMakeupChanged?: boolean
  lectureStockChanged?: boolean
  countAdjustmentsChanged?: boolean
  suppressedRegularChanged?: boolean
}): string {
  const diff = summarizeWeeksDiff(input.previousWeeks, input.nextWeeks)
  const flags = [
    input.holidayChanged ? '休日設定' : '',
    input.suppressedMakeupChanged ? '未消化振替(抑制)' : '',
    input.manualMakeupChanged ? '未消化振替(手動)' : '',
    input.lectureStockChanged ? '未消化講習' : '',
    input.countAdjustmentsChanged ? '回数補正' : '',
    input.suppressedRegularChanged ? '通常授業抑制' : '',
  ].filter(Boolean)
  return [diff || '机の変化なし', flags.length > 0 ? `付随変更: ${flags.join('・')}` : ''].filter(Boolean).join(' / ')
}

// ---------------------------------------------------------------------------
// 教室ごとのバッファ（モジュールスコープ）＋ localStorage への永続化
// ---------------------------------------------------------------------------

const buffersByClassroomId = new Map<string, OperationTraceEntry[]>()
let currentClassroomId = ''

type TraceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function resolveStorage(): TraceStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

function storageKey(classroomId: string) {
  return `${STORAGE_KEY_PREFIX}${classroomId}`
}

function loadFromStorage(classroomId: string): OperationTraceEntry[] {
  const storage = resolveStorage()
  if (!storage) return []
  try {
    const raw = storage.getItem(storageKey(classroomId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is OperationTraceEntry => Boolean(item) && typeof item === 'object'
        && typeof (item as OperationTraceEntry).at === 'string'
        && typeof (item as OperationTraceEntry).kind === 'string'
        && typeof (item as OperationTraceEntry).summary === 'string')
      .slice(-OPERATION_TRACE_LIMIT)
  } catch {
    return []
  }
}

/** localStorage へ書く分を、新しい方から合計文字数の予算に収まるだけ選ぶ(順序は古い→新しいのまま)。 */
export function selectOperationTraceWithinStorageBudget(entries: readonly OperationTraceEntry[], budget: number = OPERATION_TRACE_STORAGE_CHAR_BUDGET): OperationTraceEntry[] {
  let total = 0
  let start = entries.length
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    const cost = entry.at.length + entry.kind.length + entry.summary.length + 32
    if (total + cost > budget) break
    total += cost
    start = index
  }
  return entries.slice(start)
}

function persistToStorage(classroomId: string, entries: OperationTraceEntry[]) {
  const storage = resolveStorage()
  if (!storage) return
  try {
    storage.setItem(storageKey(classroomId), JSON.stringify(selectOperationTraceWithinStorageBudget(entries)))
  } catch {
    // 容量超過など。痕跡はあくまで補助情報なので握りつぶす。
  }
}

function ensureBuffer(classroomId: string): OperationTraceEntry[] {
  const existing = buffersByClassroomId.get(classroomId)
  if (existing) return existing
  const loaded = loadFromStorage(classroomId)
  buffersByClassroomId.set(classroomId, loaded)
  return loaded
}

/** 現在開いている教室を登録する（App が actingClassroomId の変化で呼ぶ）。 */
export function setOperationTraceClassroomId(classroomId: string | null | undefined): void {
  currentClassroomId = classroomId ?? ''
}

export function getOperationTraceClassroomId(): string {
  return currentClassroomId
}

/**
 * 操作を記録する。教室が未登録なら捨てる（別教室へ混入させない＝操作ログと同じ方針）。
 * 例外は一切外へ出さない（記録の失敗で本体の操作を止めない）。
 */
export function recordOperationTrace(kind: OperationTraceKind, summary: string): OperationTraceEntry | null {
  try {
    if (!currentClassroomId) return null
    const entry = buildOperationTraceEntry(kind, summary)
    appendToCurrentClassroom(entry)
    return entry
  } catch {
    return null
  }
}

function appendToCurrentClassroom(entry: OperationTraceEntry) {
  const next = appendOperationTrace(ensureBuffer(currentClassroomId), entry)
  buffersByClassroomId.set(currentClassroomId, next)
  persistToStorage(currentClassroomId, next)
}

// ---------------------------------------------------------------------------
// 自動処理の記録(2026-11-09 オーナー「室長から『並べたとおりになっていない』と言われる」の理由を後から追う・spec-developer-report §D-3)
// 再反映(基本データ・テンプレの変更)・盤面を開いたときの再反映・起動時の自己修復・QR 提出の反映が盤面を変えたとき、変わった机の要約を
// 「自動: <処理名>: <机の差>」で残す。盤面・保存・在庫には触らない(痕跡に行が増えるだけ・INV-02)。
// 記録の嵐を防ぐ(再反映の effect は依存が変わるたびに走る):
//   - 机が変わらなければ残さない。
//   - 前回保存以降で、直前の自動処理の行と同じ要約なら残さない(同じ再反映が何度走っても 1 行・INV-03)。
//   - 前回保存以降の自動処理の行は OPERATION_TRACE_AUTO_SAVE_LIMIT 件まで。超えたら 1 回だけ「自動処理の記録を省略(上限)」を残し、
//     それ以降は次の保存が成功するまで残さない(保存に載せる 300 件を手の操作の行のために空けておく)。
// 前回保存以降で数えるのは、保存ごとの痕跡の文書(classroomSnapshots/{id}/operationTraces/{saveId})だけで「なぜ変わったか」が読めるようにするため。
// ---------------------------------------------------------------------------

/** 1 回の保存に相乗りさせる自動処理の行の上限(手の操作の行を押し出さないため。保存の上限 OPERATION_TRACE_SAVE_LIMIT の内数)。 */
export const OPERATION_TRACE_AUTO_SAVE_LIMIT = 50
/** 自動処理の行の頭。テンプレ保存の再構築(board-rebuild)と見分ける印でもある。 */
export const OPERATION_TRACE_AUTO_PREFIX = '自動: '
/** 上限に達したときに 1 回だけ残す行。 */
export const OPERATION_TRACE_AUTO_CAP_SUMMARY = `${OPERATION_TRACE_AUTO_PREFIX}自動処理の記録を省略(上限)`

export type AutoBoardChangeKind = Extract<OperationTraceKind, 'board-rebuild' | 'auto'>

export function isAutoBoardChangeTraceEntry(entry: OperationTraceEntry): boolean {
  return (entry.kind === 'board-rebuild' || entry.kind === 'auto') && entry.summary.startsWith(OPERATION_TRACE_AUTO_PREFIX)
}

/**
 * 自動処理の行を残すかを決める(純関数)。entries は教室の痕跡(古い→新しい)・marker は前回保存の印。
 * summary を省くと上限の判定だけ(机の差を作る前に、上限で捨てるなら差の計算を省くため)。
 */
export function decideAutoBoardChangeTrace(entries: readonly OperationTraceEntry[], marker: string, summary?: string, limit: number = OPERATION_TRACE_AUTO_SAVE_LIMIT): 'record' | 'skip' | 'cap' {
  const autoSinceSave = selectOperationTraceSinceMarker(entries, marker, Number.POSITIVE_INFINITY).filter(isAutoBoardChangeTraceEntry)
  if (autoSinceSave.some((entry) => entry.summary === OPERATION_TRACE_AUTO_CAP_SUMMARY)) return 'skip'
  if (summary !== undefined && autoSinceSave[autoSinceSave.length - 1]?.summary === summary) return 'skip'
  return autoSinceSave.length >= limit ? 'cap' : 'record'
}

/**
 * 自動処理が盤面を変えたときに、変わった机の要約を痕跡に残す。before/after は処理の前後の盤面。
 * ★呼ぶのは effect の本体など 1 回の処理につき 1 回だけ走る所。setWeeks の関数更新の中では呼ばない(StrictMode が 2 回呼ぶ・INV-03)。
 * 例外は一切外へ出さない(記録の失敗で本体の処理を止めない)。
 */
export function recordAutoBoardChange(kind: AutoBoardChangeKind, label: string, before: SlotCell[][], after: SlotCell[][]): void {
  try {
    if (!currentClassroomId) return
    if (before === after) return
    const marker = readSavedMarker(currentClassroomId)
    if (decideAutoBoardChangeTrace(ensureBuffer(currentClassroomId), marker) === 'skip') return
    const diff = summarizeWeeksDiff(before, after)
    if (!diff) return
    const entry = buildOperationTraceEntry(kind, `${OPERATION_TRACE_AUTO_PREFIX}${label}: ${diff}`)
    const decision = decideAutoBoardChangeTrace(ensureBuffer(currentClassroomId), marker, entry.summary)
    if (decision === 'skip') return
    appendToCurrentClassroom(decision === 'cap' ? buildOperationTraceEntry(kind, OPERATION_TRACE_AUTO_CAP_SUMMARY) : entry)
  } catch {
    // noop
  }
}

/** 報告に同梱するために読み出す（バッファは消さない。報告後も痕跡は残す）。 */
export function peekOperationTrace(classroomId: string): OperationTraceEntry[] {
  if (!classroomId) return []
  return [...ensureBuffer(classroomId)]
}

// ---------------------------------------------------------------------------
// 保存への相乗り(2026-10-22 案 2・spec-developer-report §D)
// 「前回保存以降」の痕跡を保存リクエストに載せ、サーバーが classroomSnapshots/{id}/operationTraces/{saveId} へ残す。
// 印(最後に載せた痕跡の時刻)は保存が成功したときだけ進める(失敗した保存の分は次の保存にもう一度乗る)。
// ---------------------------------------------------------------------------

const savedMarkerByClassroomId = new Map<string, string>()

function savedMarkerKey(classroomId: string) {
  return `${SAVED_MARKER_KEY_PREFIX}${classroomId}`
}

function readSavedMarker(classroomId: string): string {
  const cached = savedMarkerByClassroomId.get(classroomId)
  if (typeof cached === 'string') return cached
  let marker = ''
  const storage = resolveStorage()
  if (storage) {
    try {
      marker = storage.getItem(savedMarkerKey(classroomId)) ?? ''
    } catch {
      marker = ''
    }
  }
  savedMarkerByClassroomId.set(classroomId, marker)
  return marker
}

/**
 * 前回保存以降の痕跡(古い順・新しい方から最大 limit 件)を純粋に切り出す。
 * 印が無い(初回・別端末)ときは手元の痕跡の新しい方から limit 件(一度だけ重複して届くことは許容。文書 id は saveId なので上書きにはならない)。
 */
export function selectOperationTraceSinceMarker(entries: readonly OperationTraceEntry[], marker: string, limit: number = OPERATION_TRACE_SAVE_LIMIT): OperationTraceEntry[] {
  const since = marker ? entries.filter((entry) => entry.at > marker) : [...entries]
  return since.length > limit ? since.slice(since.length - limit) : since
}

/** 保存リクエストに載せる分を切り出す(バッファは消さない・印も進めない。進めるのは保存成功後の markOperationTraceSaved)。 */
export function collectOperationTraceSinceLastSave(classroomId: string, limit: number = OPERATION_TRACE_SAVE_LIMIT): OperationTraceEntry[] {
  try {
    if (!classroomId) return []
    return selectOperationTraceSinceMarker(ensureBuffer(classroomId), readSavedMarker(classroomId), limit)
  } catch {
    return []
  }
}

/** 保存が成功したら、載せた痕跡の最後の時刻を印として残す(メモリ＋localStorage)。載せた分が無ければ何もしない。 */
export function markOperationTraceSaved(classroomId: string, sentEntries: readonly OperationTraceEntry[]): void {
  try {
    if (!classroomId || sentEntries.length === 0) return
    const last = sentEntries[sentEntries.length - 1].at
    const current = readSavedMarker(classroomId)
    if (current && last <= current) return
    savedMarkerByClassroomId.set(classroomId, last)
    const storage = resolveStorage()
    if (!storage) return
    try {
      storage.setItem(savedMarkerKey(classroomId), last)
    } catch {
      // 容量超過など。印が残らなくても次回に重複して届くだけ(文書 id は saveId)。
    }
  } catch {
    // noop
  }
}

/** アカウント切替時などに呼ぶ（メモリだけ捨てる。localStorage の痕跡は教室キーで分かれているので残してよい）。 */
export function clearOperationTraceMemory(): void {
  buffersByClassroomId.clear()
  savedMarkerByClassroomId.clear()
  currentClassroomId = ''
}

/** テスト用: 指定教室の痕跡をメモリ・localStorage 両方から消す。 */
export function resetOperationTrace(classroomId: string): void {
  buffersByClassroomId.delete(classroomId)
  savedMarkerByClassroomId.delete(classroomId)
  const storage = resolveStorage()
  if (!storage) return
  try {
    storage.removeItem(storageKey(classroomId))
    storage.removeItem(savedMarkerKey(classroomId))
  } catch {
    // noop
  }
}
