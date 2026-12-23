// コマ表の丸ごと振替の計算。1 日分の授業を別の日へまとめて移す計算(computeWholeDayTransfer)と、
// 同じ曜日どうしの付け替えの組(computeWholeDayTransferPair)・その解除・できない理由の判定・確認の文言を置く。
// boardFoundation.ts と boardManagedWeek.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import type { StudentRow, TeacherRow } from '../basic-data/basicDataModel'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import { isClosedDate } from './makeupStock'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from './types'
import { formatTemplateDiffMonthDay, computeTemplateDiffApply, buildTeacherAliasResolver, isTeacherElsewhereInCell } from './templateDiffApply'
import type { TemplateDiffSlotFilter } from './templateDefinitionDiff'
import { resolveTemplatePendingDateBlockReason } from './templatePendingResolution'
import { isManualOriginDeskTeacher } from './placementOrigin'
import { hasRealDeskTeacher } from '../../utils/deskTeacherLabel'
import { resolveStudentOriginOnDate } from './templateConflictRules'
import { buildTemplateTeacherRestPredicate } from './teacherRest'
import { buildTemplatePendingDeskKey, type TemplatePendingDeskMap } from './templatePendingDesks'
import { appendWholeDayTransferPair, buildWholeDayPairTargetRecordLookup, settleWholeDayPairBlockedRecords, cellsHaveNonDerivedStatusEntries, findWholeDayTransferPairForDate, isWholeDayPairExpandedStudent, removeWholeDayTransferPair, resolveWholeDayTransferPairWeekdayBlock, stripWholeDayPairDerivedRecords, type WholeDayTransferPair } from './wholeDayTransferPair'
import { extractWholeDayTransferDisplacedMemos, extractWholeDayTransferDisplacedStudents, placeWholeDayTransferDisplacedMemos, placeWholeDayTransferDisplacedStudents, summarizeWholeDayTransferDisplaced, type WholeDayTransferDisplacedMemo, type WholeDayTransferDisplacedMemoOutcome, type WholeDayTransferDisplacedStudent } from './wholeDayTransferDisplaced'
import type { ClassroomSettings } from '../../App'
import type { ManualLectureStockOrigin, ScheduleCountAdjustmentEntry } from '../../types/appState'
import {
  calendarDayLabels,
  type MakeupOriginMap,
  type LectureStockCountMap,
  type FallbackMakeupStudent,
  parseDateKey,
  cloneWeeks,
  cloneOriginMap,
  cloneManualLectureStockOrigins,
  setDeskStudentStatus,
  type HolidayStockLedgers,
  appendSuppressedRegularLessonOccurrence,
  appendSuppressedRegularLessonOccurrences,
  resolveSuppressedRegularLessonOccurrenceKeys,
  prepareStudentForMove,
  buildMovedSourceStatusEntry,
  buildTemplateTeacherSuppressionKey,
  collectTemplateTeacherSuppressedDates,
  extractDeskTeacherBlock,
  applyDeskTeacherBlock,
  backfillDeskTeacherAssignmentId,
  cellsHaveStatusEntries,
  collectManagedOccurrenceSuppressionsForDate,
  applyDeletedTeacherTombstone,
  collectClearedDayMakeupSuppressions,
  disposeDayDeskEntries,
} from './boardFoundation'
import { buildWholeDayPairTargetBlockResolver, buildTemplateDiffTemplateCells, settleTemplateDiffWeekWithRemerge } from './boardManagedWeek'

// ============================================================================
// 丸ごと振替（Issue #40 / spec-lecture-stock §4-2③・オーナー確定 2026-08-02）
//
// 振替元日の全コマ（講師・メモ・生徒）を同じ講師・生徒のまま振替先日へ移す。
// - 移送側は在庫台帳を一切触らない（通常→振替変換は「消化+1 と使用済み origin+1 が打ち消し合う均衡」で
//   在庫中立。台帳に何か積むと二重計上 = INV-06 違反）。
// - 振替先の既存コマの処分は「その日の生徒を全コマ削除」と同一裁定（reconcileHolidayDeskStockReturns
//   includeRegularLessons:false へ委譲・判定を2か所に分散させない = v1.5.464 の原則）:
//   在庫から出したコマ（振替・ストック由来講習）= 未消化へ返す／通常・体験・増コマ・手動追加 = 返さず
//   希望回数 −1（返した分は returnedEntryIds で −1 を飛ばす）。メモ・体験は消去のみ。
// - 出欠記録（statusSlots）が両日のどちらかに1件でもあれば実行不可（記録を消す下流操作にしない =
//   INV-06 の derived-origin-downstream-loss 回避。緩めるなら spec-invariants の下流列挙へ追加すること）。
// ============================================================================

export type WholeDayTransferSummary = {
  movedStudentCount: number
  /** 移送される講師の実人数(ユニーク名)。机×コマ数ではない。 */
  movedTeacherCount: number
  movedMemoCount: number
  clearedRegularCount: number
  clearedTrialCount: number
  clearedExtraCount: number
  clearedManualCount: number
  clearedMemoCount: number
  /** 上書きで消える振替先の講師の実人数(ユニーク名・移送講師と同名は除く)。破壊的操作の開示用。 */
  clearedTeacherCount: number
  returnedMakeupCount: number
  returnedLectureCount: number
  /**
   * 決定記録 48（2026-10-25・templateDiffApply の教室だけ）: 振替先に室長が置いていた体験・増コマ・手動追加を消さずに残した件数と名前。
   * kept＝元の机の空き席に残す／shifted＝同じコマの別の机へずらす／pending＝同じ机番号の下段（保留・緑）。
   * フラグ OFF（保留マップを渡さない）のときは undefined＝従来どおり消して −1（上の cleared* に数える）。
   * 2026-10-27（tp-62 のメモ欄「メモも消えないようにして」）: 振替先の席のメモも同じ順で残し、件数（kept/shifted/pending）と名前（「メモ:内容」）に含める。
   * memoCount / pendingMemoCount はメモを 1 件でも残したときだけ持つ（結果の帯に「振替先のメモ n件を残す」を添える・操作痕跡の displacedMemoCount）。
   */
  displaced?: { keptCount: number; shiftedCount: number; pendingCount: number; names: string[]; memoCount?: number; pendingMemoCount?: number }
}

export type ComputeWholeDayTransferResult =
  | {
      status: 'transferred'
      nextWeeks: SlotCell[][]
      summary: WholeDayTransferSummary
      nextManualMakeupAdjustments: MakeupOriginMap
      nextSuppressedMakeupOrigins: MakeupOriginMap
      nextFallbackMakeupStudents: Record<string, FallbackMakeupStudent>
      nextManualLectureStockCounts: LectureStockCountMap
      nextManualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
      nextFallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
      nextSuppressedRegularLessonOccurrences: string[]
      nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
      /** 決定記録 48: 保留マップを渡したときだけ。押し出された授業を下段に残した結果（変化が無ければ入力と同じ参照）。 */
      nextTemplatePendingDesks?: TemplatePendingDeskMap
    }
  | { status: 'blocked'; message: string }

function cellsHaveTransferableContent(cells: SlotCell[]) {
  return cells.some((cell) => cell.desks.some((desk) => (
    desk.teacher.trim() !== ''
    || Boolean(desk.memoSlots?.some((memo) => memo != null && memo !== ''))
    || Boolean(desk.lesson?.studentSlots.some((student) => student != null))
  )))
}

/**
 * 日付メニューに「丸ごと振替を解除」を出すか（監査 要確認-5）。組がある日なら**フラグに関わらず**出す（組の展開はデータで決まるので、フラグを OFF に
 * 戻した教室でも解除できないと D' に付け替えが出続ける）。作るのは ON の教室だけ（handleWholeDayTransferTargetClick）。
 */
export function canReleaseWholeDayTransferPair(suppressedRegularLessonOccurrences: readonly string[], dateKey: string) {
  return findWholeDayTransferPairForDate(suppressedRegularLessonOccurrences, dateKey) !== null
}

// 段 4（フラグ ON の教室）のメニュー押下時のチェック。付け替えはテンプレの授業を組から展開するので、その日に盤面の中身が無くても
// テンプレに授業があれば始められる（中身の有無・同じ曜日かは振替先を選んだ後の computeWholeDayTransferPair が見る）。出欠記録だけ先に止める。
export function resolveWholeDayTransferPairSourceBlockReason(cells: SlotCell[]): string | null {
  if (cells.length === 0) return 'この日付は表示範囲外のため丸ごと振替できません。'
  if (cellsHaveStatusEntries(cells)) {
    return '出欠記録（出席・休み・振無休・移動）があるため丸ごと振替できません。出欠を解除してから実行してください。'
  }
  return null
}

// メニュー押下時（振替元決定前）の軽量チェック。null=開始可 / メッセージ=ブロック。
export function resolveWholeDayTransferSourceBlockReason(cells: SlotCell[]): string | null {
  if (cells.length === 0) return 'この日付は表示範囲外のため丸ごと振替できません。'
  if (cellsHaveStatusEntries(cells)) {
    return '出欠記録（出席・休み・振無休・移動）があるため丸ごと振替できません。出欠を解除してから実行してください。'
  }
  if (!cellsHaveTransferableContent(cells)) return 'この日には移動できるコマがありません。'
  return null
}

export function computeWholeDayTransfer(params: {
  weeks: SlotCell[][]
  sourceDateKey: string
  targetDateKey: string
  manualMakeupAdjustments: MakeupOriginMap
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  suppressedRegularLessonOccurrences: string[]
  /** 振替抑制。振替先で処分する通常授業に全コマ削除(Issue #58)と同じ抑制を積んで返す(Issue #59・2026-08-29 オーナー確定)。 */
  suppressedMakeupOrigins: MakeupOriginMap
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  students: StudentRow[]
  teachers: TeacherRow[]
  regularLessons: RegularLessonRow[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /** 台帳 origin（collectMakeupOriginDatesByKey・includeAbsentMakeupOrigins:false 版）。全コマ削除と同じものを渡す。 */
  ledgerOriginDatesByKey: Record<string, string[]>
  /**
   * D4(オーナー確定 2026-09-16・機能フラグ transferSourceRestDisplay): 振替元の**通常授業**の生徒ごとに
   * 移動元記録(moved マーカー)を残すか。別日D&D(computeStudentMove)と**同じ形・同じ範囲**
   * (通常授業だけ。振替/講習/増コマ/体験は残さない)。
   * ★在庫会計は不変（moved は会計を持たない＝「移送側は在庫中立」の INV-06 マトリクスがそのまま通る）。
   * ★既知の副作用(仕様): 記録が残った日は cellsHaveStatusEntries で再度の丸ごと振替がブロックされる。
   *   解除は記録ごとの「休)表示解除」。
   * 既定 false ＝ 従来どおり振替元に何も残さない。
   */
  leaveSourceRestMarkers?: boolean
  /**
   * 決定記録 48（2026-10-25・spec-template-behavior §H Q42・機能フラグ templateDiffApply の教室だけ渡す）:
   * 振替先に室長が置いていた**体験・増コマ・手動追加（通常）**を消さず、移送後のコマの空き席へずらし（講師あり → なし・机番号順）、
   * 空き席が無ければ**同じ机番号の机の下段（保留・緑）**に残す（wholeDayTransferDisplaced.ts）。テンプレ由来の通常は従来どおり消して −1、
   * 振替・講習は従来どおり未消化へ。null / 省略＝従来どおり（本番 3 教室＝フラグ OFF の挙動は不変）。
   * 振替元・振替先に保留がある日は呼び出し側が事前に止める（Q31）ので、このマップに振替先の机のキーは無い前提（あっても新しい席を取り合わない）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 下段を作った日時（ISO）。省略時は現在時刻。テストの決定性のため。 */
  createdAt?: string
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
}): ComputeWholeDayTransferResult {
  const {
    weeks, sourceDateKey, targetDateKey, students, teachers, regularLessons,
    managedStudentByAnyName, resolveDisplayName, resolveStockId, ledgerOriginDatesByKey,
    leaveSourceRestMarkers = false,
  } = params
  const keepDisplacedLessons = params.templatePendingDesks != null

  if (sourceDateKey === targetDateKey) {
    return { status: 'blocked', message: '同じ日へは振替できません。別の日付を選んでください。' }
  }

  const nextWeeks = cloneWeeks(weeks)
  const flatCells = nextWeeks.flat()
  const sourceCells = flatCells.filter((cell) => cell.dateKey === sourceDateKey)
  const targetCells = flatCells.filter((cell) => cell.dateKey === targetDateKey)
  if (sourceCells.length === 0) return { status: 'blocked', message: `振替元 ${sourceDateKey} は表示範囲外です。` }
  if (targetCells.length === 0) return { status: 'blocked', message: `振替先 ${targetDateKey} は表示範囲外です。` }

  if (cellsHaveStatusEntries(sourceCells)) {
    return { status: 'blocked', message: '振替元に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  }
  if (cellsHaveStatusEntries(targetCells)) {
    return { status: 'blocked', message: '振替先に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  }
  if (!cellsHaveTransferableContent(sourceCells)) {
    return { status: 'blocked', message: '振替元の日に移動できるコマがありません。' }
  }

  // コマ構成(時限×机数)の1対1対応が取れない日は無言の部分移送になるため事前にブロックする
  // (deskCount は通常正規化されるが、この純関数は生 weeks を受けるので防御的に検査する)。
  const targetCellBySlot = new Map(targetCells.map((cell) => [cell.slotNumber, cell]))
  for (const sourceCell of sourceCells) {
    if (!cellsHaveTransferableContent([sourceCell])) continue
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell || targetCell.desks.length < sourceCell.desks.length) {
      return { status: 'blocked', message: '振替元と振替先のコマ構成（時限・机数）が一致しないため丸ごと振替できません。' }
    }
  }

  const summary: WholeDayTransferSummary = {
    movedStudentCount: 0,
    movedTeacherCount: 0,
    movedMemoCount: 0,
    clearedRegularCount: 0,
    clearedTrialCount: 0,
    clearedExtraCount: 0,
    clearedManualCount: 0,
    clearedMemoCount: 0,
    clearedTeacherCount: 0,
    returnedMakeupCount: 0,
    returnedLectureCount: 0,
  }

  let ledgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.fallbackMakeupStudents },
  }
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  let nextSuppressed = [...params.suppressedRegularLessonOccurrences]
  // Issue #59(2026-08-29 オーナー確定): 振替先で処分する通常授業には全コマ削除(Issue #58)と同じ振替抑制を積む。
  // 積まないと、振替先の日を後から休日設定したとき自動計算(テンプレ根拠)が処分済み通常授業の振替を
  // 積み直し「希望−1」と「振替+1」が二重にかかる(§4-2 の「全コマ削除と同一裁定」を抑制まで対称化)。
  // 振替元には積まない: 移送された振替コマの消化が自動 origin を打ち消して中立(#58 の moved スキップと同じ構図)。
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)

  // 決定記録 48: 振替先の体験・増コマ・手動追加は処分の前に机から取り出しておく（Phase C の後で置き直す）。
  // 取り出した分は disposeDayDeskEntries を通らない＝件数にも −1 にも抑制にも入らない（消していないので当然）。
  // 2026-10-27（tp-62 のメモ欄・オーナー指示「メモも消えないようにして」）: 振替先の席のメモも同じく取り出して置き直す
  // （取り出した分は clearMemoSlots の「消去: メモ」に数えない）。フラグ OFF は従来どおり消す。
  const displacedByCellId = new Map<string, WholeDayTransferDisplacedStudent[]>()
  const displacedMemosByCellId = new Map<string, WholeDayTransferDisplacedMemo[]>()
  if (keepDisplacedLessons) {
    for (const cell of targetCells) {
      const displaced = extractWholeDayTransferDisplacedStudents(cell)
      if (displaced.length > 0) displacedByCellId.set(cell.id, displaced)
      const memos = extractWholeDayTransferDisplacedMemos(cell)
      if (memos.length > 0) displacedMemosByCellId.set(cell.id, memos)
    }
  }

  // Phase A: 振替先の既存コマを処分（「その日の生徒を全コマ削除」と**同一の共通関数**へ委譲）。
  for (const cell of targetCells) {
    // 抑制の収集は disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に行う(全コマ削除と同順)。
    nextSuppressedMakeupOrigins = collectClearedDayMakeupSuppressions({
      cell,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      resolveStockId,
    })
    for (const desk of cell.desks) {
      const disposal = disposeDayDeskEntries({
        desk,
        cellDateKey: cell.dateKey,
        cellSlotNumber: cell.slotNumber,
        ledgers,
        scheduleCountAdjustments: nextScheduleCountAdjustments,
        suppressedRegularLessonOccurrences: nextSuppressed,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
        ledgerOriginDatesByKey,
        // 丸ごと振替は移送内容で上書きするのでメモも消し、消した通常の抑止キーも積む。
        suppressClearedRegularOccurrences: true,
        clearMemoSlots: true,
        templateOriginRules: params.templateOriginRules,
      })
      ledgers = disposal.ledgers
      nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
      nextSuppressed = disposal.nextSuppressedRegularLessonOccurrences
      summary.clearedRegularCount += disposal.counts.clearedRegularCount
      summary.clearedTrialCount += disposal.counts.clearedTrialCount
      summary.clearedExtraCount += disposal.counts.clearedExtraCount
      summary.clearedManualCount += disposal.counts.clearedManualCount
      summary.clearedMemoCount += disposal.counts.clearedMemoCount
      summary.returnedMakeupCount += disposal.counts.returnedMakeupCount
      summary.returnedLectureCount += disposal.counts.returnedLectureCount
    }
  }

  // Phase B: 再マージ抑止の row-scan を両日に適用（先=消去した通常の復活防止／元=空いた日への再配置防止）。
  nextSuppressed = collectManagedOccurrenceSuppressionsForDate({ dateKey: sourceDateKey, students, regularLessons, suppressedRegularLessonOccurrences: nextSuppressed })
  nextSuppressed = collectManagedOccurrenceSuppressionsForDate({ dateKey: targetDateKey, students, regularLessons, suppressedRegularLessonOccurrences: nextSuppressed })
  // テンプレ足場講師の再付与も両日で止める（オーナー指示 2026-08-03: 振替先に「その日のテンプレ講師」が
  // 湧くと振替元と同じ表示にならない。振替元も「空のまま残す」確定仕様どおり湧かせない）。
  nextSuppressed = appendSuppressedRegularLessonOccurrence(nextSuppressed, buildTemplateTeacherSuppressionKey(sourceDateKey))
  nextSuppressed = appendSuppressedRegularLessonOccurrence(nextSuppressed, buildTemplateTeacherSuppressionKey(targetDateKey))

  // Phase C: 机ブロック移送（slotNumber×机位置で1対1）。
  const movedTeacherNames = new Set<string>()
  const clearedTeacherNames = new Set<string>()
  for (const sourceCell of sourceCells) {
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell) continue
    for (let deskIndex = 0; deskIndex < sourceCell.desks.length; deskIndex += 1) {
      const srcDesk = sourceCell.desks[deskIndex]
      const dstDesk = targetCell.desks[deskIndex]
      if (!srcDesk || !dstDesk) continue

      const srcTeacherBlock = extractDeskTeacherBlock(srcDesk)
      // 講師の居ない行の机の埋め草「講師未割当」は講師ではない(2026-11-07・INV-01 / INV-02): 移す講師にも消える講師にも数えず、
      // 振替先へ手置きの講師として固定しない(振替元が埋め草の机は「振替元机は講師なし」と同じ扱い)。
      const srcTeacherName = hasRealDeskTeacher(srcTeacherBlock.teacher) ? srcTeacherBlock.teacher.trim() : ''
      const dstTeacherName = hasRealDeskTeacher(dstDesk.teacher) ? dstDesk.teacher.trim() : ''

      // 振替先に元からいた講師は上書きで消える(破壊的操作なので確認ダイアログで人数を開示する)。
      if (dstTeacherName && dstTeacherName !== srcTeacherName) clearedTeacherNames.add(dstTeacherName)
      if (srcTeacherName) {
        applyDeskTeacherBlock(dstDesk, srcTeacherBlock)
        // lesson の無い机の非manual講師は再マージで消えるため manual 固定（v1.5.349 ガードと同型）。
        if (!dstDesk.manualTeacher) dstDesk.manualTeacher = true
        // 講師名から id を補完（講師日程の二重表示防止・computeTeacherMove と同型）。
        backfillDeskTeacherAssignmentId(dstDesk, teachers)
        movedTeacherNames.add(srcTeacherName)
      } else if (dstTeacherName) {
        // 素の空にすると再マージ/講師日程反映で復活するため tombstone。
        applyDeletedTeacherTombstone(dstDesk, dstTeacherName)
      }

      if (srcDesk.memoSlots?.some((memo) => memo != null && memo !== '')) {
        dstDesk.memoSlots = [...srcDesk.memoSlots] as [string | null, string | null]
        summary.movedMemoCount += srcDesk.memoSlots.filter((memo) => memo != null && memo !== '').length
      }

      // D4: 振替元に残す移動元記録(moved)。**講師 tombstone を打つ前**に作る(記録の teacherName は
      // 「振替元でその授業を担当していた講師」＝移送前の名前でなければならない)。
      const sourceRestMarkers: Array<{ studentIndex: number; entry: StudentStatusEntry }> = []

      // 生徒のいない空 lesson シェルは移送しない(daymove_* の空 lesson を振替先に作らない)。
      if (srcDesk.lesson?.studentSlots.some((student) => student != null)) {
        const srcLesson = srcDesk.lesson
        const movedSlots = srcLesson.studentSlots.map((student, studentIndex) => {
          if (!student) return null
          // 移送した通常の元コマは抑止（computeStudentMove と同じ。変換前の student で判定する）。
          nextSuppressed = appendSuppressedRegularLessonOccurrences(nextSuppressed, resolveSuppressedRegularLessonOccurrenceKeys(student, sourceCell.dateKey, sourceCell.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }))
          summary.movedStudentCount += 1
          // D4(2026-09-16): 振替元に「休)→ 先」を出すための移動元記録。**通常授業だけ**(D3 と同じ範囲。
          // 振替/講習/増コマ/体験の別日移動は元に何も残さないのが従来からの仕様)。
          // ★事前ブロック(cellsHaveStatusEntries)により振替元の statusSlots は必ず空なので、
          //   Issue #57 の「上書きで出欠記録が消える(displaced)」はここでは起きない。
          if (leaveSourceRestMarkers && student.lessonType === 'regular') {
            sourceRestMarkers.push({
              studentIndex,
              // 丸ごと振替が作った記録の印（決定記録 46・Q40-9 が 1 対 1 の組と見なす根拠。1 コマ D&D の記録には付けない）。
              entry: {
                ...buildMovedSourceStatusEntry({
                  student,
                  sourceCell,
                  sourceDesk: srcDesk,
                  destinationDateKey: targetCell.dateKey,
                  destinationSlotNumber: targetCell.slotNumber,
                }),
                wholeDayTransfer: true,
              },
            })
          }
          // 通常→振替変換（元日+時限を焼く）。元の通常授業日へ戻る振替は通常へ復帰。他種別は素通し。
          return prepareStudentForMove(student, sourceCell.dateKey, sourceCell.slotNumber, targetCell.dateKey)
        }) as [StudentEntry | null, StudentEntry | null]
        dstDesk.lesson = {
          // managed_* の id のまま移すと isManagedLesson 扱いになり再マージに触られるため、移動 lesson として
          // 新しい決定的 id を振る（buildMovedLesson と同じ発想）。振替元は空になるので重複しない。
          id: `daymove_${sourceCell.dateKey}_${sourceCell.slotNumber}_${deskIndex}`,
          warning: srcLesson.warning,
          note: srcLesson.note === '管理データ反映' ? undefined : srcLesson.note,
          studentSlots: movedSlots,
        }
      }

      // 振替元の机は空にする。講師がいた机は tombstone（空の営業日のまま残す仕様・復活防止）。
      srcDesk.lesson = undefined
      srcDesk.memoSlots = undefined
      // D4: 空にしたあとで移動元記録を置く(lesson を消す前に置くと setDeskStudentStatus の結果が
      // 直後の lesson=undefined と噛み合わず読みにくいため、順序をここに固定する)。
      for (const marker of sourceRestMarkers) {
        setDeskStudentStatus(srcDesk, marker.studentIndex, marker.entry)
      }
      if (srcTeacherName) {
        applyDeletedTeacherTombstone(srcDesk, srcTeacherName)
      }
    }
  }
  summary.movedTeacherCount = movedTeacherNames.size
  summary.clearedTeacherCount = clearedTeacherNames.size

  // Phase D（決定記録 48）: 取り出しておいた体験・増コマ・手動追加を、移送後のコマへ置き直す（元の机の空き席 → 別の机の空き席 → 同じ机番号の下段）。
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  if (keepDisplacedLessons && nextTemplatePendingDesks) {
    const createdAt = params.createdAt ?? new Date().toISOString()
    const outcomes: ReturnType<typeof placeWholeDayTransferDisplacedStudents>['outcomes'] = []
    const memoOutcomes: WholeDayTransferDisplacedMemoOutcome[] = []
    for (const cell of targetCells) {
      const displaced = displacedByCellId.get(cell.id)
      if (!displaced || displaced.length === 0) continue
      const placed = placeWholeDayTransferDisplacedStudents({ cell, displaced, pendingDesks: nextTemplatePendingDesks, sourceDateKey, targetDateKey, createdAt })
      nextTemplatePendingDesks = placed.nextPendingDesks
      outcomes.push(...placed.outcomes)
      // 下段にも入らなかった分（理論上は起きない）は従来どおり処分して件数に出す（黙って消さない）。
      for (const item of placed.overflow) {
        const disposal = disposeDayDeskEntries({
          desk: { id: `${cell.id}_displaced_overflow_${item.deskIndex}_${item.seatIndex}`, teacher: '', lesson: { id: `overflow_${item.deskIndex}_${item.seatIndex}`, studentSlots: item.seatIndex === 0 ? [item.student, null] : [null, item.student] } },
          cellDateKey: cell.dateKey,
          cellSlotNumber: cell.slotNumber,
          ledgers,
          scheduleCountAdjustments: nextScheduleCountAdjustments,
          suppressedRegularLessonOccurrences: nextSuppressed,
          managedStudentByAnyName,
          resolveDisplayName,
          resolveStockId,
          ledgerOriginDatesByKey,
          suppressClearedRegularOccurrences: true,
          templateOriginRules: params.templateOriginRules,
        })
        ledgers = disposal.ledgers
        nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
        nextSuppressed = disposal.nextSuppressedRegularLessonOccurrences
        summary.clearedRegularCount += disposal.counts.clearedRegularCount
        summary.clearedTrialCount += disposal.counts.clearedTrialCount
        summary.clearedExtraCount += disposal.counts.clearedExtraCount
        summary.clearedManualCount += disposal.counts.clearedManualCount
      }
    }
    // メモは授業の置き直しの後（授業が先に空き席を取る）。同じ順（元の席 → 別の机 → 同じ机番号の下段）。
    for (const cell of targetCells) {
      const memos = displacedMemosByCellId.get(cell.id)
      if (!memos || memos.length === 0) continue
      const placed = placeWholeDayTransferDisplacedMemos({ cell, memos, pendingDesks: nextTemplatePendingDesks, sourceDateKey, targetDateKey, createdAt })
      nextTemplatePendingDesks = placed.nextPendingDesks
      memoOutcomes.push(...placed.outcomes)
      // 下段にも入らなかったメモ（理論上は起きない）は黙って消さず、消去の件数に出す。
      summary.clearedMemoCount += placed.overflow.length
    }
    summary.displaced = summarizeWholeDayTransferDisplaced(outcomes, memoOutcomes)
  }

  return {
    status: 'transferred',
    nextWeeks,
    summary,
    nextManualMakeupAdjustments: ledgers.manualMakeupAdjustments,
    nextSuppressedMakeupOrigins,
    nextFallbackMakeupStudents: ledgers.fallbackMakeupStudents,
    nextManualLectureStockCounts: ledgers.manualLectureStockCounts,
    nextManualLectureStockOrigins: ledgers.manualLectureStockOrigins,
    nextFallbackLectureStockStudents: ledgers.fallbackLectureStockStudents,
    nextSuppressedRegularLessonOccurrences: nextSuppressed,
    nextScheduleCountAdjustments,
    ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}),
  }
}

// ============================================================================
// 段 4: 丸ごと振替の付け替え（docs/spec-template-conflict-v2.md §3・機能フラグ templateDiffApply の教室だけ・4-1〜4-9）
//
// 正本は「D → D'」の組 1 本（wholeDayTransferPair.ts・抑止キーに相乗り）。組を作る／消す操作は次の 3 手だけで、テンプレの授業そのものは
// 共通の管理セルの準備（applyWholeDayTransferPairsToManagedWeek）が組から毎回展開する（個々の振替を正本にしない）:
//   1. D の手入力（出自＝手入力の生徒・メモ・手置き講師）を D' の同じ時限・同じ机番号・同じ席へ移す（1 コマの別日移動と同じ形・在庫中立）。
//      D' のその席に手入力（生徒・メモ・手置き講師）があれば実行不可（手入力どうしは重ねない＝消さない・動かさない）。
//   2. 組を抑止キーへ足す（解除は外す）。
//   3. D と D' のセルだけにテンプレの差分反映（computeTemplateDiffApply・第 2 版の規則）と再マージの重ね合わせを当てる。D' のテンプレ由来の授業は
//      D のテンプレに置き直され（D' 自身のテンプレは消去・在庫に入れない・決定記録 2）、D' の手入力と重なる席は 2 行（§2-1・4-6）。D は空になり
//      「休)」の記録が付く。
// ★在庫台帳・希望回数の補正は一切触らない（付け替えは在庫中立・4-5）。出欠記録が D・D' にあれば今どおり実行不可（記録を消す下流操作にしない）。
// ============================================================================

export type WholeDayTransferPairSummary = {
  /** D' に展開した D のテンプレの生徒の数（付け替え後の盤面・上段＋下段）。 */
  expandedStudentCount: number
  /** D から D' へ移した手入力（生徒・メモ）の数。 */
  movedManualCount: number
  /** D' から外れた D' 自身のテンプレの生徒の数（消去・在庫に入れない）。解除では外れた付け替えの生徒の数。 */
  removedTargetTemplateCount: number
  /** 新しく 2 行（保留）になった机の数。 */
  pendingCount: number
}

export type ComputeWholeDayTransferPairResult =
  | { status: 'transferred'; nextWeeks: SlotCell[][]; nextSuppressedRegularLessonOccurrences: string[]; nextTemplatePendingDesks: TemplatePendingDeskMap; summary: WholeDayTransferPairSummary }
  | { status: 'blocked'; message: string }

type WholeDayTransferPairParams = {
  weeks: SlotCell[][]
  sourceDateKey: string
  targetDateKey: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  templatePendingDesks: TemplatePendingDeskMap
  /** 2 行（保留）を作った日時（ISO）。テストの決定性のため。 */
  createdAt?: string
}

function countLiveStudentsOnDate(weeks: SlotCell[][], pendingDesks: TemplatePendingDeskMap, dateKey: string, predicate: (student: StudentEntry) => boolean) {
  let count = 0
  for (const cell of weeks.flat()) {
    if (cell.dateKey !== dateKey) continue
    for (const desk of cell.desks) {
      for (const student of desk.lesson?.studentSlots ?? []) if (student && predicate(student)) count += 1
      for (const student of pendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower.lesson?.studentSlots ?? []) if (student && predicate(student)) count += 1
    }
  }
  return count
}

// 組を足した／外した後の D・D' のセルへ、テンプレの差分反映と再マージの重ね合わせを当てる（作成と解除で共通）。
function settleWholeDayTransferPairDates(params: Omit<WholeDayTransferPairParams, 'createdAt'> & { createdAt: string }) {
  const dates = new Set([params.sourceDateKey, params.targetDateKey])
  const effectiveStartDate = params.sourceDateKey < params.targetDateKey ? params.sourceDateKey : params.targetDateKey
  const templateCells = buildTemplateDiffTemplateCells({
    weeks: params.weeks, classroomSettings: params.classroomSettings, teachers: params.teachers, students: params.students, regularLessons: params.regularLessons,
    effectiveStartDate, suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
  }).filter((entry) => dates.has(entry.applied.dateKey))
  const teacherAliases = buildTeacherAliasResolver(params.teachers)
  const diff = computeTemplateDiffApply({
    weeks: params.weeks, templateCells, effectiveStartDate, suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    pendingDesks: params.templatePendingDesks, createdAt: params.createdAt, teacherAliases, slotFilter: null,
    wholeDayTransferSettlement: { originDatesByKey: {}, scheduleCountAdjustments: [] },
    isTeacherOnRest: buildTemplateTeacherRestPredicate(params.weeks, teacherAliases) ?? undefined,
  })
  const suppressed = [...params.suppressedRegularLessonOccurrences, ...diff.addedSuppressedRegularLessonOccurrences.filter((key) => !params.suppressedRegularLessonOccurrences.includes(key))]
  const slotFilter: TemplateDiffSlotFilter = { slotKeys: new Set(), fullDates: dates }
  const wholeDayPairTargetRecords = buildWholeDayPairTargetRecordLookup(diff.nextWeeks, suppressed, diff.nextPendingDesks)
  const nextWeeks = settleWholeDayPairBlockedRecords(diff.nextWeeks.map((week) => (week.some((cell) => dates.has(cell.dateKey))
    ? settleTemplateDiffWeekWithRemerge(week, { ...params, suppressedRegularLessonOccurrences: suppressed, effectiveStartDate, slotFilter, templateOriginRules: { pendingDesks: diff.nextPendingDesks }, wholeDayPairTargetRecords })
    : week)), suppressed, buildWholeDayPairTargetBlockResolver(diff.nextPendingDesks))
  return { nextWeeks, nextPendingDesks: diff.nextPendingDesks, suppressed }
}

function resolveWholeDayTransferPairRangeBlock(params: Pick<WholeDayTransferPairParams, 'weeks' | 'classroomSettings'>, sourceDateKey: string, targetDateKey: string): string | null {
  const freezeDate = params.classroomSettings.templateFreezeBeforeDate ?? ''
  if (freezeDate && (sourceDateKey < freezeDate || targetDateKey < freezeDate)) {
    return `テンプレの反映日（${freezeDate}）より前の日は丸ごと振替できません。`
  }
  const flat = params.weeks.flat()
  if (!flat.some((cell) => cell.dateKey === sourceDateKey)) return `振替元 ${sourceDateKey} は表示範囲外です。`
  if (!flat.some((cell) => cell.dateKey === targetDateKey)) return `振替先 ${targetDateKey} は表示範囲外です。`
  return null
}

/**
 * Issue #87（INV-01・2026-11-12 オーナー決定「作る前に止める」・spec-template-conflict-v2 §3・§9-28）: 丸ごと振替の作成／解除の結果の盤面で、
 * そのコマ（日付×時限）の同じ講師が**新しく** 2 机以上になるコマを挙げる（操作の前から 2 机だった分は数えない＝この操作が作った形だけ）。
 * 同じ講師かは講師の一意の権威 isTeacherElsewhereInCell（表示名・講師 ID・呼び名の対応表）で見る。講師として数えるのは本物の講師の机だけ
 * （hasRealDeskTeacher: 空欄・埋め草「講師未割当」・休みの記録だけの机〔講師欄は空〕・削除記録〔講師欄は空〕は数えない）。保留の下段の講師は数えない（INV-13）。
 */
export function collectNewDuplicateTeachersInCells(beforeWeeks: SlotCell[][], afterWeeks: SlotCell[][], dateKeys: readonly string[], teachers: TeacherRow[]) {
  const aliases = buildTeacherAliasResolver(teachers)
  const dates = new Set(dateKeys)
  const realTeacherDesks = (cell: SlotCell | undefined) => (cell?.desks ?? []).filter((desk) => hasRealDeskTeacher(desk.teacher))
  // 机の id に使わない値を渡す＝その机自身も数える（isTeacherElsewhereInCell は渡した id の机を除く）。
  const countSameTeacher = (desks: DeskCell[], teacher: DeskCell) => desks.filter((desk) => isTeacherElsewhereInCell({ desks: [desk] }, '\u0000', teacher, aliases)).length
  const beforeBySlot = new Map(beforeWeeks.flat().filter((cell) => dates.has(cell.dateKey)).map((cell) => [`${cell.dateKey}_${cell.slotNumber}`, cell]))
  const found: Array<{ dateKey: string; slotNumber: number; teacher: string }> = []
  for (const cell of afterWeeks.flat()) {
    if (!dates.has(cell.dateKey)) continue
    const desks = realTeacherDesks(cell)
    const listed: DeskCell[] = []
    for (const desk of desks) {
      if (listed.some((other) => countSameTeacher([other], desk) > 0)) continue
      const afterCount = countSameTeacher(desks, desk)
      if (afterCount < 2) continue
      listed.push(desk)
      if (afterCount > countSameTeacher(realTeacherDesks(beforeBySlot.get(`${cell.dateKey}_${cell.slotNumber}`)), desk)) {
        found.push({ dateKey: cell.dateKey, slotNumber: cell.slotNumber, teacher: desk.teacher.trim() })
      }
    }
  }
  return found.sort((left, right) => dateKeys.indexOf(left.dateKey) - dateKeys.indexOf(right.dateKey) || left.slotNumber - right.slotNumber)
}

/** Issue #87: 丸ごと振替の作成（create）／解除（release）の結果で同じ講師が 1 コマに 2 机になるなら止める理由の文。ならなければ null。dateKeys の先頭が文の主の日。 */
function resolveWholeDayTransferPairDuplicateTeacherBlock(beforeWeeks: SlotCell[][], afterWeeks: SlotCell[][], dateKeys: [string, string], teachers: TeacherRow[], mode: 'create' | 'release'): string | null {
  const found = collectNewDuplicateTeachersInCells(beforeWeeks, afterWeeks, dateKeys, teachers)
  if (found.length === 0) return null
  const [mainDateKey] = dateKeys
  if (mode === 'release') {
    // 手直し 1（主セッション 2026-11-12）: 解除では片方の X は振替先に居て、もう片方は室長が振替元の日にあとから置いた X。何を外せばよいかを文に出す。
    const releaseListed = found.map((entry) => `講師 ${entry.teacher} が${entry.dateKey === mainDateKey ? '振替元' : '振替先'}の ${formatTemplateDiffMonthDay(entry.dateKey)} ${entry.slotNumber}限`)
    const releaseWhere = `${releaseListed.slice(0, 3).join('、')}${releaseListed.length > 3 ? `（ほか ${releaseListed.length - 3} か所）` : ''}`
    return `丸ごと振替を解除できません。${releaseWhere}に居ます（同じ講師を 2 つの机に置けません）。振替元の日に後から置いた講師を外してから、解除してください。`
  }
  const listed = found.map((entry) => `${entry.dateKey === mainDateKey ? '' : `${entry.dateKey} の `}${entry.slotNumber}限（講師 ${entry.teacher}）`)
  const where = `${listed.slice(0, 3).join('・')}${listed.length > 3 ? ` ほか ${listed.length - 3} か所` : ''}`
  // 文の形は同じ番号の机どうしの重なりで止める文（「振替先 D' の … ため丸ごと振替できません。」）にそろえる。
  return `振替先 ${mainDateKey} の ${where}で同じ講師が 2 つの机に居る形になるため、丸ごと振替できません（同じ講師を 1 コマの 2 つの机に置けません）。どちらかの講師を片づけてからやり直してください。`
}

export function computeWholeDayTransferPair(params: WholeDayTransferPairParams): ComputeWholeDayTransferPairResult {
  const { sourceDateKey, targetDateKey } = params
  if (sourceDateKey === targetDateKey) return { status: 'blocked', message: '同じ日へは振替できません。別の日付を選んでください。' }
  // 4-1（オーナー決定 2026-11-05）: 振替先は振替元と同じ曜日だけ。
  const weekdayBlock = resolveWholeDayTransferPairWeekdayBlock(sourceDateKey, targetDateKey)
  if (weekdayBlock) return { status: 'blocked', message: weekdayBlock }
  const rangeBlock = resolveWholeDayTransferPairRangeBlock(params, sourceDateKey, targetDateKey)
  if (rangeBlock) return { status: 'blocked', message: rangeBlock }
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    const existing = findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey)
    if (existing) return { status: 'blocked', message: `${dateKey} はすでに丸ごと振替（${existing.sourceDateKey} → ${existing.targetDateKey}）に使われています。先にその丸ごと振替を解除してください。` }
  }
  // 以前の形の丸ごと振替（日単位の足場講師の抑止が残る日）は段 5 で作り直すまで手入力として残す（§7）。重ねると規則がぶつかるので止める。
  const legacyDates = collectTemplateTeacherSuppressedDates(params.suppressedRegularLessonOccurrences)
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    if (legacyDates.has(dateKey)) return { status: 'blocked', message: `${dateKey} には以前の形の丸ごと振替が残っているため、丸ごと振替できません。` }
  }
  if (isClosedDate(targetDateKey, params.classroomSettings)) return { status: 'blocked', message: `振替先 ${targetDateKey} は休日です。先に営業日にしてから実行してください。` }
  const flat = params.weeks.flat()
  const sourceCells = flat.filter((cell) => cell.dateKey === sourceDateKey)
  const targetCells = flat.filter((cell) => cell.dateKey === targetDateKey)
  if (cellsHaveStatusEntries(sourceCells)) return { status: 'blocked', message: '振替元に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  if (cellsHaveStatusEntries(targetCells)) return { status: 'blocked', message: '振替先に出欠記録があるため丸ごと振替できません。出欠を解除してから実行してください。' }
  for (const dateKey of [sourceDateKey, targetDateKey]) {
    const pendingBlock = resolveTemplatePendingDateBlockReason(params.templatePendingDesks, params.weeks, dateKey, '丸ごと振替')
    if (pendingBlock) return { status: 'blocked', message: pendingBlock }
  }
  const targetCellBySlot = new Map(targetCells.map((cell) => [cell.slotNumber, cell]))
  for (const sourceCell of sourceCells) {
    const targetCell = targetCellBySlot.get(sourceCell.slotNumber)
    if (!targetCell || targetCell.desks.length < sourceCell.desks.length) {
      return { status: 'blocked', message: '振替元と振替先のコマ構成（時限・机数）が一致しないため丸ごと振替できません。' }
    }
  }

  // 1. D の手入力を D' の同じ席へ（重なれば実行不可）。
  const nextWeeksBase = cloneWeeks(params.weeks)
  const nextFlat = nextWeeksBase.flat()
  const pairCells = nextFlat.filter((cell) => cell.dateKey === sourceDateKey).map((sourceCell) => ({ sourceCell, targetCell: nextFlat.find((cell) => cell.dateKey === targetDateKey && cell.slotNumber === sourceCell.slotNumber) }))
  const conflicts: string[] = []
  for (const { sourceCell, targetCell } of pairCells) {
    if (!targetCell) continue
    sourceCell.desks.forEach((srcDesk, deskIndex) => {
      const dstDesk = targetCell.desks[deskIndex]
      if (!dstDesk) return
      const where = `${sourceCell.slotNumber}限 ${deskIndex + 1}机目`
      const dstManualAt = (seat: number) => {
        const occupant = dstDesk.lesson?.studentSlots[seat]
        return Boolean((occupant && resolveStudentOriginOnDate(occupant, targetDateKey) === 'manual') || (dstDesk.memoSlots?.[seat] ?? '').trim())
      }
      for (const seat of [0, 1]) {
        const student = srcDesk.lesson?.studentSlots[seat]
        const memo = (srcDesk.memoSlots?.[seat] ?? '').trim()
        const hasManual = Boolean(student && resolveStudentOriginOnDate(student, sourceDateKey) === 'manual') || Boolean(memo)
        if (hasManual && dstManualAt(seat)) conflicts.push(where)
      }
      if (isManualOriginDeskTeacher(srcDesk) && isManualOriginDeskTeacher(dstDesk) && srcDesk.teacher.trim() !== dstDesk.teacher.trim()) conflicts.push(`${where}の講師`)
    })
  }
  if (conflicts.length > 0) {
    const listed = [...new Set(conflicts)]
    return { status: 'blocked', message: `振替先 ${targetDateKey} の ${listed.slice(0, 3).join('・')}${listed.length > 3 ? ` ほか ${listed.length - 3} か所` : ''} に手入力の授業・メモ・講師があり、振替元の手入力と同じ席になるため丸ごと振替できません。どちらかを先に動かしてください。` }
  }
  let movedManualCount = 0
  for (const { sourceCell, targetCell } of pairCells) {
    if (!targetCell) continue
    sourceCell.desks.forEach((srcDesk, deskIndex) => {
      const dstDesk = targetCell.desks[deskIndex]
      if (!dstDesk) return
      for (const seat of [0, 1] as const) {
        const student = srcDesk.lesson?.studentSlots[seat]
        if (student && srcDesk.lesson && resolveStudentOriginOnDate(student, sourceDateKey) === 'manual') {
          const slots = [dstDesk.lesson?.studentSlots[0] ?? null, dstDesk.lesson?.studentSlots[1] ?? null] as [StudentEntry | null, StudentEntry | null]
          // §9-20: 解除で D の元の席へ戻すため、移したことと移す前の形（prepareStudentForMove が書き換える項目）を控える。
          const restore = Object.fromEntries(WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS.filter((field) => student[field] !== undefined).map((field) => [field, student[field]]))
          slots[seat] = { ...prepareStudentForMove(student, sourceDateKey, sourceCell.slotNumber, targetDateKey), origin: 'manual', wholeDayPairMovedFrom: { dateKey: sourceDateKey, slotNumber: targetCell.slotNumber, deskIndex, seat, lessonId: srcDesk.lesson.id, restore } }
          dstDesk.lesson = { ...(dstDesk.lesson ?? { id: `daymove_${sourceDateKey}_${sourceCell.slotNumber}_${deskIndex}` }), studentSlots: slots }
          const remaining = [...srcDesk.lesson.studentSlots] as [StudentEntry | null, StudentEntry | null]
          remaining[seat] = null
          srcDesk.lesson = remaining[0] || remaining[1] ? { ...srcDesk.lesson, studentSlots: remaining } : undefined
          movedManualCount += 1
        }
        const memo = srcDesk.memoSlots?.[seat]
        if (srcDesk.memoSlots && memo != null && memo.trim()) {
          const dstMemos = [dstDesk.memoSlots?.[0] ?? null, dstDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
          dstMemos[seat] = memo
          dstDesk.memoSlots = dstMemos
          const movedMemoFrom = [dstDesk.wholeDayPairMovedMemoFrom?.[0] ?? null, dstDesk.wholeDayPairMovedMemoFrom?.[1] ?? null] as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
          movedMemoFrom[seat] = { dateKey: sourceDateKey, text: memo }
          dstDesk.wholeDayPairMovedMemoFrom = movedMemoFrom
          const srcMemos = [srcDesk.memoSlots[0] ?? null, srcDesk.memoSlots[1] ?? null] as [string | null, string | null]
          srcMemos[seat] = null
          srcDesk.memoSlots = srcMemos[0] || srcMemos[1] ? srcMemos : undefined
          movedManualCount += 1
        }
      }
      if (isManualOriginDeskTeacher(srcDesk)) {
        const originalBlock = extractDeskTeacherBlock(srcDesk)
        applyDeskTeacherBlock(dstDesk, originalBlock)
        if (!dstDesk.manualTeacher) dstDesk.manualTeacher = true
        backfillDeskTeacherAssignmentId(dstDesk, params.teachers)
        dstDesk.wholeDayPairMovedTeacherFrom = {
          dateKey: sourceDateKey, teacher: dstDesk.teacher, ...(dstDesk.teacherAssignmentTeacherId ? { teacherId: dstDesk.teacherAssignmentTeacherId } : {}),
          block: Object.fromEntries(Object.entries(originalBlock).filter(([, value]) => value !== undefined)) as NonNullable<DeskCell['wholeDayPairMovedTeacherFrom']>['block'],
        }
        applyDeskTeacherBlock(srcDesk, { teacher: '' })
      }
    })
  }

  // 2. 組を足す → 3. D・D' のセルにテンプレの差分反映と再マージを当てる。
  const removedTargetTemplateCount = countLiveStudentsOnDate(params.weeks, params.templatePendingDesks, targetDateKey, (student) => resolveStudentOriginOnDate(student, targetDateKey) === 'template')
  const withPair = appendWholeDayTransferPair(params.suppressedRegularLessonOccurrences, { sourceDateKey, targetDateKey })
  const settled = settleWholeDayTransferPairDates({ ...params, weeks: nextWeeksBase, suppressedRegularLessonOccurrences: withPair, createdAt: params.createdAt ?? new Date().toISOString() })
  const expandedStudentCount = countLiveStudentsOnDate(settled.nextWeeks, settled.nextPendingDesks, targetDateKey, isWholeDayPairExpandedStudent)
  if (expandedStudentCount === 0 && movedManualCount === 0) return { status: 'blocked', message: '振替元の日に移動できる授業がありません。' }
  // Issue #87（INV-01・2026-11-12 オーナー決定「作る前に止める」・spec-template-conflict-v2 §3・§9-28）: 上の重なりの検査は同じ番号の机どうししか見ない。
  // D の手置き講師 X が D' の同じ時限の別の机にも居ると、作成の結果で X が 2 机になっていた。結果の盤面（差分反映＋再マージの後）で新しく 2 机になるなら作らない。
  const duplicateBlock = resolveWholeDayTransferPairDuplicateTeacherBlock(params.weeks, settled.nextWeeks, [targetDateKey, sourceDateKey], params.teachers, 'create')
  if (duplicateBlock) return { status: 'blocked', message: duplicateBlock }
  return {
    status: 'transferred',
    nextWeeks: settled.nextWeeks,
    nextSuppressedRegularLessonOccurrences: settled.suppressed,
    nextTemplatePendingDesks: settled.nextPendingDesks,
    summary: {
      expandedStudentCount,
      movedManualCount,
      removedTargetTemplateCount,
      pendingCount: Object.keys(settled.nextPendingDesks).filter((key) => !(key in params.templatePendingDesks)).length,
    },
  }
}

/** 段 4: 丸ごと振替の付け替えを解除する（組を消すと D へ戻る・D' に出欠記録があれば止める）。D' の手入力は残す（D' 自身のテンプレと重なる席は 2 行）。 */
export function computeWholeDayTransferPairRelease(params: Omit<WholeDayTransferPairParams, 'sourceDateKey' | 'targetDateKey'> & { dateKey: string }): ComputeWholeDayTransferPairResult {
  const pair = findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, params.dateKey)
  if (!pair) return { status: 'blocked', message: `${params.dateKey} は丸ごと振替の日ではありません。` }
  const rangeBlock = resolveWholeDayTransferPairRangeBlock(params, pair.sourceDateKey, pair.targetDateKey)
  if (rangeBlock) return { status: 'blocked', message: rangeBlock }
  const flat = params.weeks.flat()
  const targetCells = flat.filter((cell) => cell.dateKey === pair.targetDateKey)
  const pendingRecordOnTarget = targetCells.some((cell) => cell.desks.some((desk) => params.templatePendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower.statusSlots?.some((entry) => entry != null)))
  if (cellsHaveNonDerivedStatusEntries(targetCells) || pendingRecordOnTarget) {
    return { status: 'blocked', message: `振替先 ${pair.targetDateKey} に出欠記録（出席・休み・振無休など）があるため、丸ごと振替を解除できません。出欠を解除してから実行してください。` }
  }
  const nextWeeksBase = cloneWeeks(params.weeks).map((week) => week.map((cell) => (cell.dateKey === pair.sourceDateKey ? stripWholeDayPairDerivedRecords(cell) : cell)))
  // §9-20（オーナー決定 2026-11-05）: 作成で D から D' へ移した手入力（印 wholeDayPairMovedFrom）だけ D の元の席へ戻す。D' で後から置いた手入力は残す。
  const returnBlock = returnWholeDayPairMovedManuals(nextWeeksBase, pair, params.templatePendingDesks)
  if (returnBlock) return { status: 'blocked', message: returnBlock }
  const removedTargetTemplateCount = countLiveStudentsOnDate(params.weeks, params.templatePendingDesks, pair.targetDateKey, isWholeDayPairExpandedStudent)
  const withoutPair = removeWholeDayTransferPair(params.suppressedRegularLessonOccurrences, pair)
  const settled = settleWholeDayTransferPairDates({ ...params, sourceDateKey: pair.sourceDateKey, targetDateKey: pair.targetDateKey, weeks: nextWeeksBase, suppressedRegularLessonOccurrences: withoutPair, createdAt: params.createdAt ?? new Date().toISOString() })
  // Issue #87 の兄弟（INV-01）: 作成で移した手置き講師を D へ戻すとき、D の同じ時限の別の机にあとから同じ講師を置いていると 2 机になる。作成と同じ考えで止める。
  const duplicateBlock = resolveWholeDayTransferPairDuplicateTeacherBlock(params.weeks, settled.nextWeeks, [pair.sourceDateKey, pair.targetDateKey], params.teachers, 'release')
  if (duplicateBlock) return { status: 'blocked', message: duplicateBlock }
  return {
    status: 'transferred',
    nextWeeks: settled.nextWeeks,
    nextSuppressedRegularLessonOccurrences: settled.suppressed,
    nextTemplatePendingDesks: settled.nextPendingDesks,
    summary: {
      expandedStudentCount: 0,
      movedManualCount: 0,
      removedTargetTemplateCount,
      pendingCount: Object.keys(settled.nextPendingDesks).filter((key) => !(key in params.templatePendingDesks)).length,
    },
  }
}

const WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS = ['origin', 'lessonType', 'makeupSourceDate', 'makeupSourceLabel', 'sameDayMoveSourceDate', 'sameDayMoveSourceLabel'] as const

// §9-20: 解除で、作成時に D から D' へ移した手入力（生徒・メモ・手置き講師）を D の同じ時限・同じ机・同じ席へ戻す（weeks をその場で書き換える）。
// 戻す席が埋まっている・保留の下段に移っている ときは戻さず理由を返す（盤面は呼び出し側が捨てる）。
function returnWholeDayPairMovedManuals(weeks: SlotCell[][], pair: WholeDayTransferPair, pendingDesks: TemplatePendingDeskMap): string | null {
  const flat = weeks.flat()
  for (const targetCell of flat.filter((cell) => cell.dateKey === pair.targetDateKey)) {
    const sourceCell = flat.find((cell) => cell.dateKey === pair.sourceDateKey && cell.slotNumber === targetCell.slotNumber)
    for (const [deskIndex, dstDesk] of targetCell.desks.entries()) {
      const lower = pendingDesks[buildTemplatePendingDeskKey(targetCell.id, dstDesk.id)]?.lower
      if (lower?.lesson?.studentSlots.some((student) => student?.wholeDayPairMovedFrom?.dateKey === pair.sourceDateKey)) {
        return `振替先 ${pair.targetDateKey} の ${targetCell.slotNumber}限 ${deskIndex + 1}机目の緑の下の行に、振替元から移した授業があるため解除できません。先に緑の机を 1 行にしてください。`
      }
      const srcDesk = sourceCell?.desks[deskIndex]
      // 再監査 要修正-1・-2: 戻すのは「移したときの位置・中身のまま」のものだけ（D' の中で動かした・並べ替えた授業、D' で書き換えたメモ、
      // 替えた講師は D' に残す＝違う席・違う中身を D へ持っていかない）。
      const movedSeats = [0, 1].filter((seat) => {
        const marker = dstDesk.lesson?.studentSlots[seat]?.wholeDayPairMovedFrom
        if (marker?.dateKey !== pair.sourceDateKey) return false
        return (marker.slotNumber === undefined || marker.slotNumber === targetCell.slotNumber) && (marker.deskIndex === undefined || marker.deskIndex === deskIndex) && (marker.seat === undefined || marker.seat === seat)
      })
      const movedMemoSeats = [0, 1].filter((seat) => {
        const marker = dstDesk.wholeDayPairMovedMemoFrom?.[seat]
        return marker?.dateKey === pair.sourceDateKey && (dstDesk.memoSlots?.[seat] ?? '') === marker.text
      })
      const teacherMarker = dstDesk.wholeDayPairMovedTeacherFrom
      const movedTeacher = teacherMarker?.dateKey === pair.sourceDateKey && dstDesk.teacher.trim() !== '' && dstDesk.teacher === teacherMarker.teacher
        && (dstDesk.teacherAssignmentTeacherId ?? '') === (teacherMarker.teacherId ?? '')
      for (const seat of [0, 1]) {
        const student = dstDesk.lesson?.studentSlots[seat]
        if (!student?.wholeDayPairMovedFrom || student.wholeDayPairMovedFrom.dateKey !== pair.sourceDateKey || movedSeats.includes(seat)) continue
        const { wholeDayPairMovedFrom: _marker, ...rest } = student
        void _marker
        const slots = [...dstDesk.lesson!.studentSlots] as [StudentEntry | null, StudentEntry | null]
        slots[seat] = rest
        dstDesk.lesson = { ...dstDesk.lesson!, studentSlots: slots }
      }
      if (movedSeats.length === 0 && movedMemoSeats.length === 0 && !movedTeacher) {
        if (dstDesk.wholeDayPairMovedMemoFrom?.some((value) => value?.dateKey === pair.sourceDateKey)) {
          const remaining = dstDesk.wholeDayPairMovedMemoFrom.map((value) => (value?.dateKey === pair.sourceDateKey ? null : value)) as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
          if (remaining[0] || remaining[1]) dstDesk.wholeDayPairMovedMemoFrom = remaining
          else delete dstDesk.wholeDayPairMovedMemoFrom
        }
        if (dstDesk.wholeDayPairMovedTeacherFrom?.dateKey === pair.sourceDateKey) delete dstDesk.wholeDayPairMovedTeacherFrom
        continue
      }
      const where = `${targetCell.slotNumber}限 ${deskIndex + 1}机目`
      if (!srcDesk) return `振替元 ${pair.sourceDateKey} の ${where}が見つからないため解除できません。`
      for (const seat of [...movedSeats, ...movedMemoSeats]) {
        if (srcDesk.lesson?.studentSlots[seat] || srcDesk.statusSlots?.[seat] || (srcDesk.memoSlots?.[seat] ?? '').trim()) {
          return `振替元 ${pair.sourceDateKey} の ${where}の席がふさがっているため、振替元から移した授業・メモを戻せず解除できません。`
        }
      }
      if (movedTeacher && isManualOriginDeskTeacher(srcDesk) && srcDesk.teacher.trim() !== dstDesk.teacher.trim()) {
        return `振替元 ${pair.sourceDateKey} の ${where}に別の講師が手で置かれているため、振替元から移した講師を戻せず解除できません。`
      }
      for (const seat of movedSeats) {
        const moved = dstDesk.lesson!.studentSlots[seat]!
        const { wholeDayPairMovedFrom, ...rest } = moved
        const restored: StudentEntry = { ...rest }
        for (const field of WHOLE_DAY_PAIR_MOVED_RESTORE_FIELDS) delete restored[field]
        Object.assign(restored, wholeDayPairMovedFrom!.restore)
        const srcSlots = [srcDesk.lesson?.studentSlots[0] ?? null, srcDesk.lesson?.studentSlots[1] ?? null] as [StudentEntry | null, StudentEntry | null]
        srcSlots[seat] = restored
        srcDesk.lesson = { ...(srcDesk.lesson ?? { id: wholeDayPairMovedFrom!.lessonId ?? `daymove_back_${pair.sourceDateKey}_${targetCell.slotNumber}_${deskIndex}` }), studentSlots: srcSlots }
        const dstSlots = [...dstDesk.lesson!.studentSlots] as [StudentEntry | null, StudentEntry | null]
        dstSlots[seat] = null
        dstDesk.lesson = dstSlots[0] || dstSlots[1] ? { ...dstDesk.lesson!, studentSlots: dstSlots } : undefined
      }
      for (const seat of movedMemoSeats) {
        const srcMemos = [srcDesk.memoSlots?.[0] ?? null, srcDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
        srcMemos[seat] = dstDesk.memoSlots![seat]
        srcDesk.memoSlots = srcMemos
        const dstMemos = [dstDesk.memoSlots?.[0] ?? null, dstDesk.memoSlots?.[1] ?? null] as [string | null, string | null]
        dstMemos[seat] = null
        dstDesk.memoSlots = dstMemos[0] || dstMemos[1] ? dstMemos : undefined
      }
      // 解除で組が消えるので、この組の印は戻した・戻さないに関わらず外す（D' に残ったものは D' の手入力になる）。
      if (dstDesk.wholeDayPairMovedMemoFrom) {
        const remaining = dstDesk.wholeDayPairMovedMemoFrom.map((value) => (value?.dateKey === pair.sourceDateKey ? null : value)) as NonNullable<DeskCell['wholeDayPairMovedMemoFrom']>
        if (remaining[0] || remaining[1]) dstDesk.wholeDayPairMovedMemoFrom = remaining
        else delete dstDesk.wholeDayPairMovedMemoFrom
      }
      if (movedTeacher) {
        applyDeskTeacherBlock(srcDesk, { ...teacherMarker!.block })
        applyDeskTeacherBlock(dstDesk, { teacher: '' })
      }
      if (teacherMarker?.dateKey === pair.sourceDateKey) delete dstDesk.wholeDayPairMovedTeacherFrom
    }
  }
  return null
}

function formatWholeDayTransferPairDay(dateKey: string) {
  const date = parseDateKey(dateKey)
  return `${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]})`
}

export function buildWholeDayTransferPairConfirmMessage(sourceDateKey: string, targetDateKey: string, summary: WholeDayTransferPairSummary): string {
  const source = formatWholeDayTransferPairDay(sourceDateKey)
  const target = formatWholeDayTransferPairDay(targetDateKey)
  const lines = [
    `${source} の授業を ${target} へ丸ごと振替します。`,
    `${source} は「休)」、${target} は「振)」になります。あとでテンプレを変えても、${source} のテンプレの授業が ${target} に出ます。`,
    `移す授業: テンプレ ${summary.expandedStudentCount}件${summary.movedManualCount > 0 ? `・手入力 ${summary.movedManualCount}件` : ''}`,
  ]
  if (summary.removedTargetTemplateCount > 0) lines.push(`${target} のテンプレの授業 ${summary.removedTargetTemplateCount}件は出さなくなります（未消化には入れません）。`)
  if (summary.pendingCount > 0) lines.push(`${target} の手入力と重なる ${summary.pendingCount}机は 2 行（緑）になります。`)
  lines.push('よろしいですか？')
  return lines.join('\n')
}

export function buildWholeDayTransferPairReleaseConfirmMessage(pair: WholeDayTransferPair): string {
  const source = formatWholeDayTransferPairDay(pair.sourceDateKey)
  const target = formatWholeDayTransferPairDay(pair.targetDateKey)
  return `丸ごと振替（${source} → ${target}）を解除します。\n${source} にテンプレの授業が戻り、${target} には ${target} のテンプレの授業が戻ります。\n${source} から移した手入力は ${source} の元の席へ戻します（${target} で後から置いたものは残ります）。\nよろしいですか？`
}

// 確認ダイアログ文面（0件の項目・行は省略）。
export function buildWholeDayTransferConfirmMessage(sourceDateKey: string, targetDateKey: string, summary: WholeDayTransferSummary): string {
  const formatDay = (dateKey: string) => {
    const date = parseDateKey(dateKey)
    return `${date.getMonth() + 1}/${date.getDate()}(${calendarDayLabels[date.getDay()]})`
  }
  const joinCounts = (items: Array<{ label: string; count: number; unit?: string }>) => (
    items.filter((item) => item.count > 0).map((item) => `${item.label}${item.count}${item.unit ?? '件'}`).join('・')
  )
  const moved = joinCounts([
    { label: '生徒', count: summary.movedStudentCount },
    { label: '講師', count: summary.movedTeacherCount, unit: '名' },
    { label: 'メモ', count: summary.movedMemoCount },
  ])
  const cleared = joinCounts([
    { label: '通常', count: summary.clearedRegularCount },
    { label: '体験', count: summary.clearedTrialCount },
    { label: '増コマ', count: summary.clearedExtraCount },
    { label: '手動追加', count: summary.clearedManualCount },
    { label: 'メモ', count: summary.clearedMemoCount },
    { label: '講師', count: summary.clearedTeacherCount, unit: '名' },
  ])
  const returned = joinCounts([
    { label: '講習', count: summary.returnedLectureCount },
    { label: '振替', count: summary.returnedMakeupCount },
  ])

  // 決定記録 48: 残す体験・増コマ・手動追加の件数と名前（別の机へ・保留〔下段〕へ）。0 件なら出さない。
  const displaced = summary.displaced
  const kept = displaced && displaced.names.length > 0
    ? `残す: ${displaced.names.length}件（${displaced.names.join('・')}${displaced.shiftedCount > 0 ? `・別の机へ${displaced.shiftedCount}件` : ''}${displaced.pendingCount > 0 ? `・保留(下段)に${displaced.pendingCount}件` : ''}）`
    : ''

  // 2 行（オーナー指示 2026-10-25「三行以上の長文を 1 行くらいに」）。消える件数（講師の人数も）の開示は残す（INV-06）。
  const head = `${formatDay(sourceDateKey)} の全コマを ${formatDay(targetDateKey)} へ丸ごと振替します${moved ? `（${moved}）` : ''}。`
  const existing = cleared || returned || kept
    ? `振替先は${[cleared ? `消去（未消化へ入れません）: ${cleared}` : '', returned ? `未消化へ返却: ${returned}` : '', kept].filter(Boolean).join('／')}。`
    : '振替先に既存のコマはありません。'
  return `${head}\n${existing}よろしいですか？`
}
