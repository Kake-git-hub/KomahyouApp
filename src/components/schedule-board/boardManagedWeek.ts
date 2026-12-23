// コマ表の土台の 2 本目。基本データ(テンプレの通常授業)から週のコマを作り、盤面へ重ね直す(再マージ)計算を置く。
// 丸ごと振替・退塾・テンプレ再反映が共通で使う下の層で、boardFoundation.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import { getReferenceDateKey, getStudentDisplayName, getTeacherDisplayName, isActiveOnDate, isStudentWithdrawnOnDate, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import { getJstTodayDateKey } from '../../utils/jstDate'
import { isRegularLessonParticipantActiveOnDate, normalizeRegularLessonNote, resolveOperationalSchoolYear, type RegularLessonRow } from '../basic-data/regularLessonModel'
import { getWeekStart, shiftDate } from './mockData'
import type { DeskCell, DeskLesson, SlotCell, StudentEntry, StudentStatusEntry, SubjectLabel } from './types'
import { buildFullySuppressedManagedDesk, resolveMovedTemplateLessonSubjectFromId, stripTemplateScaffoldTeacherDesk, buildTeacherAliasResolver, buildScheduleRegistrationSupersession, canClearDeletedTeacherTombstone, resolveSupersededQrDeskTeacherFields, doesDeletedTeacherTombstoneBlock, findQrTeacherDesksSupersededByTemplate, isTemplateDiffTeacherTombstone, isTemplateTeacherDeclinedAtDesk, type TeacherAliasResolver, type TemplateDiffTemplateCell } from './templateDiffApply'
import { isCellInTemplateDiffScope, type TemplateDiffSlotFilter } from './templateDefinitionDiff'
import { hasDeskSeatContent } from './teacherDragSource'
import { isManualOriginStudent, resolveStudentOrigin } from './placementOrigin'
import { isPinnedPlaceholderTeacherDesk } from '../../utils/deskTeacherLabel'
import { applyTemplateOriginRulesToManagedCell, collectSameDayMoveSourcesByDate, collectTemplateBlockersInCell, resolveTemplateStudentBlock } from './templateConflictRules'
import { buildTemplateTeacherRestPredicate, hasDeskTeacherRest } from './teacherRest'
import type { TemplatePendingDeskMap } from './templatePendingDesks'
import { applyWholeDayTransferPairToManagedCell, buildWholeDayPairTargetRecordLookup, type WholeDayPairTargetRecordLookup, settleWholeDayPairBlockedRecords, stripWholeDayPairOwnEntries, type WholeDayPairTargetBlockResolver, deriveWholeDayPairSourceRecords, isWholeDayPairExpandedStudent, parseWholeDayTransferPairs, type WholeDayTransferPair } from './wholeDayTransferPair'
import type { ClassroomSettings } from '../../App'
import { buildCombinedRegularLessonsFromHistory } from '../../utils/scheduleHtml'
import { applyTemplateNoCompanionMark } from './noCompanion'
import {
  boardDayLabels,
  resolveSchoolGradeLabel,
  parseDateKey,
  type ScheduleRangePreference,
  toDateKey,
  startOfMonth,
  createEmptyBoardCells,
  normalizeWeeksDeskCount,
  applyClassroomAvailability,
  parseOriginSlotNumber,
  isReturnedToOriginalDate,
  formatStockOriginLabel,
  buildMovedSourceStatusEntry,
  isManagedLesson,
  cloneDeskLesson,
  cloneStatusSlots,
  cloneSlotCell,
  buildManagedOccurrenceKey,
  collectTemplateTeacherSuppressedDates,
  buildCellDateSlotKey,
  hasRecordedStatusSlots,
  extractDeskTeacherBlock,
  applyDeskTeacherBlock,
} from './boardFoundation'

function iterateMonthsInRange(startDateKey: string, endDateKey: string) {
  const months: Array<{ year: number; monthIndex: number }> = []
  const cursor = startOfMonth(startDateKey)
  const limit = startOfMonth(endDateKey)

  while (cursor <= limit) {
    months.push({ year: cursor.getFullYear(), monthIndex: cursor.getMonth() })
    cursor.setMonth(cursor.getMonth() + 1)
  }

  return months
}

function getScheduledDatesInMonth(year: number, monthIndex: number, dayOfWeek: number) {
  const cursor = new Date(year, monthIndex, 1)
  const dates: string[] = []

  while (cursor.getMonth() === monthIndex) {
    if (cursor.getDay() === dayOfWeek) {
      dates.push(toDateKey(cursor))
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  return dates
}

// 盤面の 1 週について、固定日（freezeDate。'' なら週全体）以降の管理セルを新テンプレから作り、再マージと同じ当て方・同じ順序
// （通常授業の抑止〔盤面の振替コマ由来を含む〕→ 丸ごと振替の日の足場講師 strip）を当てる。
// ★再マージ（remergeBoardWeekWithManagedData）とテンプレ差分反映の突き合わせ相手（buildTemplateDiffTemplateCells・
//   spec-template-behavior Q21-5）の**共通の準備**。以前は差分反映側が手で写していた（regression-reviewer R-5・2026-09-29 に一本化）。
//   ここを経路ごとに書き写すと、差分反映の結果が再マージの不動点でなくなる（保存直後の effect で書き換わる＝INV-02/INV-03）。
export function buildAppliedManagedPostFreezeCells(week: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  freezeDate: string
}): { postFreezeBoard: SlotCell[]; managedCells: Array<{ raw: SlotCell; applied: SlotCell; scaffoldTeachersStripped: boolean; wholeDayPairSource?: WholeDayPairSourceInfo; wholeDayPairTargetSource?: string }> } {
  const firstDateKey = week[0]?.dateKey ?? getReferenceDateKey(new Date())
  const weekStart = getWeekStart(parseDateKey(firstDateKey))
  const createdWeek = createBoardWeek(weekStart, {
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
  // 段 4（spec-template-conflict-v2 §3・規則の当て順の先頭）: 丸ごと振替の組（D → D'）を管理セル（テンプレの展開）へ当てる。
  // 再マージと差分反映（buildTemplateDiffTemplateCells）はどちらもここを通るので、付け替えの当て方はこの 1 か所だけ（経路ごとに写さない＝不動点・INV-03）。
  const pairApplied = applyWholeDayTransferPairsToManagedWeek(createdWeek, params)
  const managedWeek = pairApplied.week
  const postFreezeBoard = params.freezeDate ? week.filter((c) => c.dateKey >= params.freezeDate) : week
  const postFreezeManaged = params.freezeDate ? managedWeek.filter((c) => c.dateKey >= params.freezeDate) : managedWeek
  const managedCells = applyManagedCellSuppressions(postFreezeManaged, [postFreezeBoard], params.suppressedRegularLessonOccurrences)
  if (pairApplied.sourceInfoByCellId.size === 0 && pairApplied.targetSourceDateByCellId.size === 0) return { postFreezeBoard, managedCells }
  // 監査 重大-1(b): 付け替えの D' の抑止は「D の日付の削除記録」で決める（raw＝抑止前には残す）。再マージ（mergeManagedWeek が raw を見て
  // 盤面の付け替えを外す）と差分反映（applied で置き直す）が同じ答えになる。D' の日付のキー・盤面の振替から導く暗黙のキー（付け替え自身が D を
  // 振替元に持つので全員が当たる）は当てない＝D' 自身のテンプレの削除記録が付け替えを消さない。
  // 再監査 要確認-2: 盤面の振替から導く暗黙のキーは今までどおり効かせる。外すのは付け替えの印がある生徒（D を振替元に持つので全員が当たる）から導く分だけ。
  const boardWithoutPairStudents = postFreezeBoard.map((cell) => (!cell.desks.some((desk) => desk.lesson?.studentSlots.some((student) => student?.wholeDayPairSourceDate)) ? cell : {
    ...cell,
    desks: cell.desks.map((desk) => (!desk.lesson ? desk : { ...desk, lesson: { ...desk.lesson, studentSlots: desk.lesson.studentSlots.map((student) => (student?.wholeDayPairSourceDate ? null : student)) as [StudentEntry | null, StudentEntry | null] } })),
  }))
  const explicitKeys = buildSuppressedManagedOccurrenceKeys([], [boardWithoutPairStudents], params.suppressedRegularLessonOccurrences)
  // INV-03（2026-11-07）: 盤面の振替から導く暗黙のキーは振替の今の科目で作るので、「編集」で科目を変えた D のテンプレの授業（A 数→英）を付け替えの作成で D' へ移し、
  //   D' から別の日へ動かすと、その振替（授業 ID は D のテンプレの授業のまま）から D のテンプレの A（数）を外すキーが導けなかった。再マージは動かした跡の机
  //   （講師を手置きに固定した空き机）へ A を戻さず、テンプレの保存は A を D' に置いて答えが割れていた（机に別の生徒が残るときは両方とも A を D' に置き、A が 2 コマ）。
  //   授業 ID のテンプレの科目のキーも導く（collectMovedTemplateSubjectOccurrenceKeys）。D' に居る移した手入力（印 wholeDayPairMovedFrom）は §2-2 で A を置かないので足さない（従来どおり）。
  for (const key of collectMovedTemplateSubjectOccurrenceKeys([boardWithoutPairStudents])) explicitKeys.add(key)
  return {
    postFreezeBoard,
    managedCells: managedCells.map((entry) => {
      const info = pairApplied.sourceInfoByCellId.get(entry.raw.id)
      if (info) return { ...entry, wholeDayPairSource: info }
      const sourceDateKey = pairApplied.targetSourceDateByCellId.get(entry.raw.id)
      if (!sourceDateKey) return entry
      return { ...entry, wholeDayPairTargetSource: sourceDateKey, applied: { ...suppressManagedStudentsInCell({ ...entry.raw, dateKey: sourceDateKey }, explicitKeys), dateKey: entry.raw.dateKey } }
    }),
  }
}

/**
 * 段 4: 付け替えの移動元 D のセルに添える「D のテンプレの机」（D に「休)」記録を作り直す材料）。
 * templateDesks は D の日付の削除記録を当てる**前**の机。削除記録に当たる生徒は isSuppressed で示し、外すかどうかは記録を作る側
 * （overlayPreparedManagedCells）が D' の記録と合わせて決める（2026-11-08 確認リスト se-7: D' で記録にした生徒は D に「休)」を残す・§4-1-2）。
 */
export type WholeDayPairSourceInfo = { pair: WholeDayTransferPair; templateDesks: DeskCell[]; isSuppressed: (student: StudentEntry) => boolean }

// 段 4: 管理セル（createBoardWeek の結果）に丸ごと振替の組を当てる。D' のセルは D のテンプレ（D を開けた形で作る＝D を休日設定にしても追従する・4-2）
// の同じ時限・同じ机番号へ差し替え、D のセルは空にする（applyWholeDayTransferPairToManagedCell）。組の無い週は参照ごと返す。
// D・D' の日付の明示の削除記録（抑止キー）がある生徒は付け替えにも「休)」記録にも出さない（D' の分は後の抑止で外れる・D の分はここで外す）。
function applyWholeDayTransferPairsToManagedWeek(managedWeek: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
}): { week: SlotCell[]; sourceInfoByCellId: Map<string, WholeDayPairSourceInfo>; targetSourceDateByCellId: Map<string, string> } {
  const sourceInfoByCellId = new Map<string, WholeDayPairSourceInfo>()
  const targetSourceDateByCellId = new Map<string, string>()
  const pairs = parseWholeDayTransferPairs(params.suppressedRegularLessonOccurrences)
  if (pairs.length === 0) return { week: managedWeek, sourceInfoByCellId, targetSourceDateByCellId }
  const weekDates = new Set(managedWeek.map((cell) => cell.dateKey))
  const relevant = pairs.filter((pair) => weekDates.has(pair.sourceDateKey) || weekDates.has(pair.targetDateKey))
  if (relevant.length === 0) return { week: managedWeek, sourceInfoByCellId, targetSourceDateByCellId }
  const explicitKeys = new Set(params.suppressedRegularLessonOccurrences)
  const sourceCellsByPair = new Map<string, Map<number, SlotCell>>()
  const sourceCellsFor = (pair: WholeDayTransferPair) => {
    const cached = sourceCellsByPair.get(pair.sourceDateKey)
    if (cached) return cached
    const openedSettings: ClassroomSettings = { ...params.classroomSettings, forceOpenDates: [...new Set([...params.classroomSettings.forceOpenDates, pair.sourceDateKey])] }
    const sourceWeek = createBoardWeek(getWeekStart(parseDateKey(pair.sourceDateKey)), { ...params, classroomSettings: openedSettings })
    const bySlot = new Map(sourceWeek.filter((cell) => cell.dateKey === pair.sourceDateKey).map((cell) => [cell.slotNumber, cell] as const))
    sourceCellsByPair.set(pair.sourceDateKey, bySlot)
    return bySlot
  }
  const isSuppressedOn = (dateKey: string) => (student: StudentEntry, slotNumber: number) => explicitKeys.has(buildManagedOccurrenceKey(student, dateKey, slotNumber))
  const week = managedWeek.map((cell) => {
    const pair = relevant.find((item) => item.sourceDateKey === cell.dateKey || item.targetDateKey === cell.dateKey)
    if (!pair) return cell
    const role = pair.sourceDateKey === cell.dateKey ? 'source' : 'target'
    const sourceCellsBySlot = sourceCellsFor(pair)
    if (role === 'source') {
      // 「休)」記録の材料: D のテンプレの机と、付け替えに出さない生徒（D の日付の削除記録＝D' で消した・動かした・記録にした）の判定。
      // ★2026-11-08（確認リスト se-7・INV-06）: 削除記録に当たる生徒をここで机から外すと、D' で休み・振無休・出席にした（記録が D' に残る）生徒の
      //   「休)」まで消える（§4-1-2 は「D は休)のまま」）。机は外さずに渡し、D' の記録を見て外すかを overlayPreparedManagedCells が決める。
      const sourceCell = sourceCellsBySlot.get(cell.slotNumber)
      const onSource = isSuppressedOn(pair.sourceDateKey)
      const slotNumber = cell.slotNumber
      sourceInfoByCellId.set(cell.id, { pair, templateDesks: sourceCell?.desks ?? [], isSuppressed: (student) => onSource(student, slotNumber) })
    } else {
      targetSourceDateByCellId.set(cell.id, pair.sourceDateKey)
    }
    // raw（抑止前）には D のテンプレを全部残す。D の日付の削除記録は buildAppliedManagedPostFreezeCells が applied だけに当てる（監査 重大-1(b)）。
    return applyWholeDayTransferPairToManagedCell(cell, { pair: { ...pair, role }, sourceCellsBySlot, formatOriginLabel: formatStockOriginLabel })
  })
  return { week, sourceInfoByCellId, targetSourceDateByCellId }
}

// 盤面の 1 週を名簿・テンプレと突き合わせ直す(読込時と、名簿/テンプレ/設定変更時の effect で共通)。
// 旧実装は同じ処理が 2 か所に複製されていた。挙動は同一のまま関数へ寄せ、退塾生徒の剥がしを先頭に足した(2026-09-15)。
//   1. stripWithdrawnStudentsFromBoardWeek: 今日[JST]以降の退塾生徒のテンプレ由来通常授業を外す(固定日前の週も対象)。
//   2. テンプレ固定日(templateFreezeBeforeDate)より前のセルは再マージしない(INV-10 禁忌: テンプレ反映日以前のコマ表は不変)。
//   3. 固定日以降のセルだけ overlayBoardWeeksOnScheduleCells で再マージする。
/**
 * 第 2 版のテンプレ反映の規則（docs/spec-template-conflict-v2.md §2-2・§2-3・§2-4）を再マージにも当てる指定（機能フラグ templateDiffApply の教室だけ渡す）。
 * 渡すと、そのコマの手入力の生徒・記録（上段＋保留の下段）と同じ生徒、手置き講師（同じコマの別の机）と同じ講師を、テンプレから置かない
 * （templateConflictRules.ts の applyTemplateOriginRulesToManagedCell）。テンプレ保存の結果を再マージの不動点に保つため（INV-03）。
 * 渡さない（null・省略）教室は従来どおり（本番 3 校＝フラグ OFF の挙動は変えない）。
 */
export type TemplateOriginRemergeRules = { pendingDesks: TemplatePendingDeskMap | null }

export function remergeBoardWeekWithManagedData(rawWeek: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  todayKey: string
  templateOriginRules?: TemplateOriginRemergeRules | null
  /** 段 4: 丸ごと振替の D' の記録（盤面全体から作る・buildWholeDayPairTargetRecordLookup）。D の「休)」記録を残すかの判定に使う。 */
  wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null
}): SlotCell[] {
  const week = stripWithdrawnStudentsFromBoardWeek(rawWeek, params.students, params.todayKey)
  const freezeDate = params.classroomSettings.templateFreezeBeforeDate ?? ''
  // Pre-freeze week: 全セルが freezeDate 未満なら managed overlay を完全スキップ（禁忌: テンプレ反映日以前のコマ表は不変）
  const lastDateKey = week[week.length - 1]?.dateKey ?? ''
  if (freezeDate && lastDateKey < freezeDate) return week

  // 管理セルの準備（createBoardWeek → 固定日で分離 → 抑止 → 足場講師 strip）はテンプレ差分反映と共有する（R-5）。
  const { postFreezeBoard, managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate })
  if (!freezeDate) {
    return overlayPreparedManagedCells(managedCells, [week], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords)
  }
  // Mixed week: セル単位で分離し、pre-freeze セルは board データをそのまま保持
  const preFreezeBoard = week.filter((c) => c.dateKey < freezeDate)
  const postFreezeOverlaid = overlayPreparedManagedCells(managedCells, [postFreezeBoard], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords)
  return [...preFreezeBoard, ...postFreezeOverlaid].sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey)
    return a.slotNumber - b.slotNumber
  })
}

// 盤面**全体**(全週)を名簿・テンプレと突き合わせ直す合成関数。週ごとの再マージ + 机数の正規化。
// ★これを 1 か所に寄せている理由(2026-09-21・レビュー指摘・INV-02): 再マージの入口が 3 つある
//   (① 読込 createInitialBoardSnapshot / ② 名簿・テンプレ・設定変更の effect / ③ 退塾掃除の入力づくり)。
//   ③ は「掃除の入力を**再マージ適用後の最新 weeks** にする」ために必要で、①② と同じ結果でなければ
//   掃除の commit が再マージ結果(例: 別の生徒の改名反映)を**明示値で上書きして落とす**。
//   経路ごとに weeks.map(...) を書き写すとその同一性が静かに壊れるので、複製を作らずここを通すこと
//   (studentWithdrawSweep.test.ts / studentWithdrawDateExclusive.test.ts が呼び出し箇所を字面で固定している)。
export function remergeBoardWeeksWithManagedData(weeks: SlotCell[][], inputParams: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  todayKey: string
  /** 第 2 版の規則（機能フラグ templateDiffApply の教室だけ・TemplateOriginRemergeRules）。 */
  templateOriginRules?: TemplateOriginRemergeRules | null
}): SlotCell[][] {
  // 段 4 §9-21: D' に同じ生徒の手入力があって付け替えに置かなかった D の生徒の記録を「休み」に（D と D' は別の週なので盤面全体で当てる）。
  // 段 4（2026-11-08 確認リスト se-7）: D' の記録は D と別の週にあるので、盤面全体から 1 回だけ読んで各週の再マージへ渡す（記録は再マージで変わらない）。
  // 週単位の呼び出しは下の 1 か所だけ（studentWithdrawDateExclusive.test.ts が字面で固定）。
  const params = { ...inputParams, wholeDayPairTargetRecords: buildWholeDayPairTargetRecordLookup(weeks, inputParams.suppressedRegularLessonOccurrences, inputParams.templateOriginRules?.pendingDesks) }
  return settleWholeDayPairBlockedRecords(
    normalizeWeeksDeskCount(weeks.map((week) => remergeBoardWeekWithManagedData(week, params)), params.classroomSettings.deskCount),
    params.suppressedRegularLessonOccurrences, buildWholeDayPairTargetBlockResolver(params.templateOriginRules?.pendingDesks),
  )
}

/**
 * 段 4 §9-21（再監査 重大-A）: D' のコマで付け替えの生徒 S を置かないかを、差分反映・再マージの §2-2・§2-4 と同じ根拠（collectTemplateBlockersInCell＋
 * resolveTemplateStudentBlock）で決める。手入力の S・手入力の S の記録（休み・振無休・出席・保留の下段の記録）は根拠、付け替えの授業そのものと
 * その記録（印が組の D）は根拠から外す（外さないと自分自身を理由に置かない形になる）。
 */
export function buildWholeDayPairTargetBlockResolver(pendingDesks?: TemplatePendingDeskMap | null): WholeDayPairTargetBlockResolver {
  return (targetCell, entry, pair) => {
    const stripped = stripWholeDayPairOwnEntries(targetCell, pendingDesks, pair.sourceDateKey)
    return resolveTemplateStudentBlock(entry, collectTemplateBlockersInCell(stripped.cell, stripped.pendingDesks).students) !== null
  }
}

// テンプレ差分反映（Issue #72・spec-template-behavior §H・機能フラグ templateDiffApply）の突き合わせ相手を作る。
// 反映日以降の各コマについて、新テンプレから生成した管理セル（raw＝抑止前）と、盤面の再マージ
// overlayBoardWeeksOnScheduleCells と**同じ当て方・同じ順序**（通常授業の抑止〔盤面の振替コマ由来を含む〕→
// 丸ごと振替の日の足場講師 strip）を当てた後の姿（applied）を返す（Q21-5）。
// ★ここを overlay と別の当て方にすると、差分反映の結果が再マージの不動点でなくなり、保存直後の effect で書き換わる。
export function buildTemplateDiffTemplateCells(params: {
  weeks: SlotCell[][]
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  effectiveStartDate: string
  suppressedRegularLessonOccurrences: string[]
}): TemplateDiffTemplateCell[] {
  const result: TemplateDiffTemplateCell[] = []
  for (const week of params.weeks) {
    const firstDateKey = week[0]?.dateKey ?? ''
    if (!firstDateKey) continue
    const lastDateKey = week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '')
    if (lastDateKey < params.effectiveStartDate) continue
    // 管理セルの準備は再マージと同じ関数（buildAppliedManagedPostFreezeCells）を通す（R-5。手で写さない）。
    const { managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate: params.effectiveStartDate })
    // Q40-2 休日設定した振替元（オーナー承認 2026-10-25・テスト教室 tp-48/tp-49/tp-51）: 丸ごと振替した日（日単位抑止あり）が休日設定だと、
    // 休日の管理セルにはテンプレの授業が生成されず（Q21-6）、足した生徒が振替先へ置く対象に拾われなかった。その日だけを forceOpenDates で開けた
    // 形の管理セルを同じ準備関数で作り（抑止・strip も同じ）、拾うためだけのテンプレ机 closedTransferSourceDesks として添える。
    // 普通の休日（日単位抑止なし）は作らない＝従来どおり何もしない。
    const closedTransferDates = managedCells.filter((entry) => entry.scaffoldTeachersStripped && !entry.applied.isOpenDay).map((entry) => entry.raw.dateKey)
    const openedById = new Map<string, SlotCell>()
    const openedRawById = new Map<string, SlotCell>()
    if (closedTransferDates.length > 0) {
      const openedSettings: ClassroomSettings = { ...params.classroomSettings, forceOpenDates: [...new Set([...params.classroomSettings.forceOpenDates, ...closedTransferDates])] }
      const opened = buildAppliedManagedPostFreezeCells(week, { ...params, classroomSettings: openedSettings, freezeDate: params.effectiveStartDate })
      for (const entry of opened.managedCells) {
        if (!closedTransferDates.includes(entry.raw.dateKey)) continue
        openedById.set(entry.raw.id, entry.applied)
        openedRawById.set(entry.raw.id, entry.raw)
      }
    }
    for (const { raw, applied, scaffoldTeachersStripped } of managedCells) {
      const openedCell = openedById.get(raw.id)
      const openedRaw = openedRawById.get(raw.id)
      result.push({ raw: cloneSlotCell(raw), applied, scaffoldTeachersStripped, ...(openedCell ? { closedTransferSourceDesks: openedCell.desks } : {}), ...(openedRaw ? { closedTransferSourceRawDesks: cloneSlotCell(openedRaw).desks } : {}) })
    }
  }
  return result
}

// 差分反映の結果の 1 週に、保存直後の再マージ（remergeBoardWeekWithManagedData）と同じ管理セル準備・重ね合わせを反映日以降のセルだけ当てる。
// 退塾生徒の剥がし（今日基準・固定日前の週も対象）は保存と関係なく effect が当てるのでここでは当てない（反映日より前を触らない＝INV-10）。
export function settleTemplateDiffWeekWithRemerge(week: SlotCell[], params: {
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  suppressedRegularLessonOccurrences: string[]
  effectiveStartDate: string
  /** Q39: 絞り込みの外のセルには重ね合わせも当てない（参照ごと不変）。 */
  slotFilter?: TemplateDiffSlotFilter | null
  /** 第 2 版（§2-2・§2-3・§2-4）の再マージの規則（保存結果の保留マップ）。 */
  templateOriginRules?: TemplateOriginRemergeRules | null
  /** 段 4: 丸ごと振替の D' の記録（盤面全体から作る・remergeBoardWeeksWithManagedData と同じ判定＝不動点）。 */
  wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null
}): SlotCell[] {
  const lastDateKey = week.reduce((max, cell) => (cell.dateKey > max ? cell.dateKey : max), '')
  if (lastDateKey < params.effectiveStartDate) return week
  const { postFreezeBoard, managedCells } = buildAppliedManagedPostFreezeCells(week, { ...params, freezeDate: params.effectiveStartDate })
  const settledByDateSlot = new Map(overlayPreparedManagedCells(managedCells, [postFreezeBoard], buildTeacherAliasResolver(params.teachers), params.templateOriginRules, params.wholeDayPairTargetRecords).map((cell) => [buildCellDateSlotKey(cell), cell]))
  return week.map((cell) => {
    if (!isCellInTemplateDiffScope(cell, params.slotFilter)) return cell
    return cell.dateKey < params.effectiveStartDate ? cell : (settledByDateSlot.get(buildCellDateSlotKey(cell)) ?? cell)
  })
}

function hasRegularPlacementConflict(cell: SlotCell, teacherId: string, studentIds: string[], teacherById: Map<string, TeacherRow>) {
  return cell.desks.some((desk) => {
    const teacher = teacherById.get(teacherId)
    const teacherConflict = Boolean(teacherId)
      && Boolean(teacher)
      && (getTeacherDisplayName(teacher as TeacherRow) === desk.teacher || teacher?.name === desk.teacher)
      && Boolean(desk.lesson)

    const studentConflict = desk.lesson?.studentSlots.some((student) => {
      if (!student) return false
      return studentIds.some((studentId) => student.id.startsWith(`${studentId}_`))
    }) ?? false

    return teacherConflict || studentConflict
  })
}

function createManagedStudentEntry(student: StudentRow, subject: SubjectLabel, dateKey: string, noteSuffix?: string): StudentEntry {
  return {
    id: `${student.id}_${dateKey}_${subject}`,
    name: getStudentDisplayName(student),
    managedStudentId: student.id,
    grade: student.birthDate ? resolveSchoolGradeLabel(student.birthDate, parseDateKey(dateKey)) : '中1',
    birthDate: student.birthDate || undefined,
    noteSuffix: normalizeRegularLessonNote(noteSuffix),
    subject,
    lessonType: 'regular',
    teacherType: 'normal',
  }
}

function resetManagedTeacherAssignment(desk: DeskCell) {
  desk.manualTeacher = false
  desk.teacherAssignmentSource = undefined
  desk.teacherAssignmentSessionId = undefined
  desk.teacherAssignmentTeacherId = undefined
}

function buildManagedRegularLessonsRange(params: {
  startDate: string
  endDate: string
  deskCount: number
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
}) {
  const { startDate, endDate, deskCount, classroomSettings, teachers, students, regularLessons } = params
  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]))
  const studentById = new Map(students.map((student) => [student.id, student]))
  const nextRange = applyClassroomAvailability([createEmptyBoardCells(startDate, endDate, deskCount)], classroomSettings)[0] ?? []
  const cellByDateSlot = new Map(nextRange.map((cell) => [`${cell.dateKey}_${cell.slotNumber}`, cell]))
  const monthDatesInScope = iterateMonthsInRange(startDate, endDate)

  for (const row of regularLessons) {
    const teacher = teacherById.get(row.teacherId)
    const scheduledDateKeys = monthDatesInScope.flatMap(({ year, monthIndex }) => getScheduledDatesInMonth(year, monthIndex, row.dayOfWeek)).filter((dateKey) => {
      const date = parseDateKey(dateKey)
      if (row.schoolYear !== resolveOperationalSchoolYear(date)) return false
      return true
    })
    if (scheduledDateKeys.length === 0) continue

    const openDateKeys = scheduledDateKeys.filter((dateKey) => {
      const date = parseDateKey(dateKey)
      if (classroomSettings.forceOpenDates.includes(dateKey)) return true
      if (classroomSettings.holidayDates.includes(dateKey)) return false
      if (classroomSettings.closedWeekdays.includes(date.getDay())) return false
      return true
    })

    const student1 = studentById.get(row.student1Id)
    const student2 = studentById.get(row.student2Id)
    const hasAssignedStudents = Boolean(student1 || student2)
    // 同席不可（spec-template-conflict-v2 §11）: 生徒が 1 人だけの行の印だけを、その生徒の項目へ運ぶ（印の無い行には項目を足さない）。
    const withNoCompanionMark = row.noCompanion === true && Boolean(student1) !== Boolean(student2 && row.subject2)
      ? (entry: StudentEntry): StudentEntry => ({ ...entry, noCompanion: true })
      : (entry: StudentEntry) => entry
    const hasTeacherOnlyDesk = Boolean(row.teacherId) && !hasAssignedStudents
    if (!hasAssignedStudents && !hasTeacherOnlyDesk) continue

    const student1ActiveDateKeys = student1
      ? scheduledDateKeys.filter((dateKey) => (
        isRegularLessonParticipantActiveOnDate(row, dateKey)
        && isActiveOnDate(student1.entryDate, student1.withdrawDate, student1.birthDate, dateKey)
      ))
      : []
    const student2ActiveDateKeys = student2 && row.subject2
      ? scheduledDateKeys.filter((dateKey) => (
        isRegularLessonParticipantActiveOnDate(row, dateKey)
        && isActiveOnDate(student2.entryDate, student2.withdrawDate, student2.birthDate, dateKey)
      ))
      : []

    const student1DateKeys = new Set(student1ActiveDateKeys)
    const student2DateKeys = student2 && row.subject2
      ? new Set(student2ActiveDateKeys)
      : new Set<string>()

    const activeDateKeys = hasTeacherOnlyDesk
      ? openDateKeys.slice().sort((left, right) => left.localeCompare(right))
      : Array.from(new Set([...student1ActiveDateKeys, ...student2ActiveDateKeys]))
          .filter((dateKey) => openDateKeys.includes(dateKey))
          .sort((left, right) => left.localeCompare(right))

    for (const dateKey of activeDateKeys) {
      const cell = cellByDateSlot.get(`${dateKey}_${row.slotNumber}`)
      if (!cell) continue

      const firstStudent = student1 && student1DateKeys.has(dateKey)
        ? withNoCompanionMark(createManagedStudentEntry(student1, row.subject1 as SubjectLabel, dateKey, row.student1Note))
        : null
      const secondStudent = student2 && row.subject2 && student2DateKeys.has(dateKey)
        ? withNoCompanionMark(createManagedStudentEntry(student2, row.subject2 as SubjectLabel, dateKey, row.student2Note))
        : null

      const participantIds = [
        firstStudent ? row.student1Id : '',
        secondStudent ? row.student2Id : '',
      ].filter(Boolean)
      // テンプレ由来の管理データ配置では、同一講師が複数デスクを担当するケースが
      // 正当に存在するため講師衝突チェックをスキップし、生徒重複のみ確認する
      if (hasRegularPlacementConflict(cell, '', participantIds, teacherById)) continue

      const targetDesk = cell.desks.find((desk) => !desk.lesson && !desk.teacher.trim())
        ?? cell.desks.find((desk) => !desk.lesson && !desk.teacher)
      if (!targetDesk) continue

      // テンプレ由来の管理データ配置では講師の在籍ステータスに関わらず講師名を表示する。
      // テンプレに明示的に設定された講師を忠実に反映し、「講師なし・生徒だけ」の状態を防ぐ。
      targetDesk.teacher = teacher ? getTeacherDisplayName(teacher) : '講師未割当'
      resetManagedTeacherAssignment(targetDesk)
      targetDesk.teacherAssignmentTeacherId = row.teacherId || undefined

      if (!firstStudent && !secondStudent) {
        targetDesk.lesson = undefined
        continue
      }

      targetDesk.lesson = {
        id: `managed_${row.id}_${dateKey}`,
        note: '管理データ反映',
        studentSlots: firstStudent ? [firstStudent, secondStudent] : [secondStudent, null],
      }
    }
  }

  return nextRange
}

export function createBoardWeek(weekStart: Date, params: { classroomSettings: ClassroomSettings; teachers: TeacherRow[]; students: StudentRow[]; regularLessons: RegularLessonRow[] }) {
  return buildManagedRegularLessonsRange({
    startDate: toDateKey(weekStart),
    endDate: toDateKey(shiftDate(weekStart, boardDayLabels.length - 1)),
    deskCount: params.classroomSettings.deskCount,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
  })
}

// 盤面の生徒とテンプレ(managed)の生徒が同じ本人か(管理生徒 ID → 席 ID → 名前の順で突き合わせる)。
function isSameManagedStudentEntry(student: StudentEntry | null | undefined, managedStudent: StudentEntry | null | undefined): boolean {
  return Boolean(student && managedStudent && (
    (student.managedStudentId && managedStudent.managedStudentId && student.managedStudentId === managedStudent.managedStudentId)
    || student.id === managedStudent.id
    || student.name === managedStudent.name
  ))
}

// 盤面の通常生徒スロットが managedStudentId 等を欠く場合、テンプレ(managed)側の同一性を補完する。
// これを欠くと spread で managedStudentId が undefined 上書きされ、生徒日程表で本人に紐づかず
// 通常授業がカウントされない(同一生徒が複数の通常授業を持つと顕在化)。回帰防止: 6793374。
// 同席不可(spec-template-conflict-v2 §11・§1-1 #18/#19): 印 noCompanion はテンプレ(managed)のとおりに付け直し、
// 盤面の「この日だけ同席可」(noCompanionReleased)は印が残る間だけ保つ(applyTemplateNoCompanionMark)。上の補完の行は変えない。
function mergeManagedStudentIdentity(student: StudentEntry, managedStudent: StudentEntry): StudentEntry {
  return applyTemplateNoCompanionMark({
    ...managedStudent,
    ...student,
    id: student.id || managedStudent.id,
    managedStudentId: student.managedStudentId ?? managedStudent.managedStudentId,
    birthDate: student.birthDate ?? managedStudent.birthDate,
  }, managedStudent)
}

function mergeManagedDeskLesson(currentLesson: DeskLesson, managedLesson: DeskLesson, dateKey: string, isTemplateDriven: (student: StudentEntry, dateKey: string) => boolean = (student, key) => student.lessonType === 'regular' && !student.manualAdded && !isReturnedToOriginalDate(student, key)) {
  const nextLesson = cloneDeskLesson(managedLesson)
  // テンプレの初期値のまま使う席(下のループが盤面の生徒で置き換えなかった席)を後で見分けるための参照。
  const templateInitialSlots = [...nextLesson.studentSlots]

  currentLesson.studentSlots.forEach((student, slotIndex) => {
    if (!student) return

    const managedStudent = managedLesson.studentSlots[slotIndex]
    if (managedStudent && isSameManagedStudentEntry(student, managedStudent)) {
      // 同一性の補完は mergeManagedStudentIdentity(回帰防止: 6793374)。
      nextLesson.studentSlots[slotIndex] = mergeManagedStudentIdentity(student, managedStudent)
      return
    }

    // INV-02(2026-10-22・オーナー指示「上に詰めて並べ替え」で生徒2だけの机は生徒1へ寄せる): 盤面の並べ替え(pack / seat)は
    // 机の中で生徒2→生徒1へ寄せるが、テンプレがその生徒を生徒2に持っていると、ここでテンプレの席に戻され
    // 「寄せたのにリロードで生徒2に戻る」になっていた。テンプレの生徒1が空で、テンプレの生徒2が盤面の生徒1と同じ本人で、
    // 盤面の生徒2にその本人が居ない(＝寄せた後)ときだけ、盤面の席(生徒1)を保つ。テンプレが生徒1に別の生徒を置いたら
    // 従来どおりテンプレが正(下の「通常生徒はテンプレが配置を決める」へ落ちる)。逆方向(盤面が生徒2・テンプレが生徒1)は
    // 従来どおりテンプレに追従する(テンプレ側で寄せた結果を盤面にも反映する)。
    if (slotIndex === 0 && !managedStudent) {
      const managedSecondStudent = managedLesson.studentSlots[1]
      if (managedSecondStudent && isSameManagedStudentEntry(student, managedSecondStudent) && !isSameManagedStudentEntry(currentLesson.studentSlots[1], managedSecondStudent)) {
        nextLesson.studentSlots = [mergeManagedStudentIdentity(student, managedSecondStudent), null]
        return
      }
    }

    // Regular (non-manual, non-returned) students are always handled by managed data.
    // Skip them so the managed lesson drives their placement.
    if (isTemplateDriven(student, dateKey)) {
      return
    }

    if (managedStudent?.id === student.id) return

    const alreadyPresent = nextLesson.studentSlots.some((entry) => entry?.id === student.id)
    if (alreadyPresent) return

    if (!nextLesson.studentSlots[slotIndex]) {
      nextLesson.studentSlots[slotIndex] = { ...student }
      return
    }

    const emptySlotIndex = nextLesson.studentSlots.findIndex((entry) => !entry)
    if (emptySlotIndex >= 0) {
      nextLesson.studentSlots[emptySlotIndex] = { ...student }
      return
    }

    // 管理データの通常生徒で全スロットが埋まっている場合、
    // 盤面の非通常生徒（振替・手動追加等）が元のスロット位置の管理生徒を上書きする。
    // 盤面操作が管理データより優先される。
    // ★同席不可(§11 D4): 上の emptySlotIndex の空いている席が同席不可で閉じた席でも、そこへ入れる(ここの上書きへ進めない)。
    //   上書きすると手入力かテンプレの生徒のどちらかが消える。2 人同席で残し、警告「同席不可の机に同席の生徒がいます」の対象にする。
    nextLesson.studentSlots[slotIndex] = { ...student }
  })

  // 同席不可(§11 D3・§1-1 #19): テンプレの初期値のまま使った席(盤面ではその生徒が別の席に居て、上の同一性補完を通らなかった)にも、
  // 盤面の「この日だけ同席可」を引き継ぐ。印がテンプレに無ければ applyTemplateNoCompanionMark が両方消す(テンプレの初期値に印は無い)。
  templateInitialSlots.forEach((templateEntry, slotIndex) => {
    if (!templateEntry || nextLesson.studentSlots[slotIndex] !== templateEntry) return
    // 引き継ぐ相手は同じ生徒で同じ科目の盤面の生徒だけ(印は授業 1 件に付く・wave C-2)。上の同一性補完の判定(isSameManagedStudentEntry)は変えない。
    const boardStudent = currentLesson.studentSlots.find((student) => student?.noCompanionReleased === true && student.subject === templateEntry.subject && isSameManagedStudentEntry(student, templateEntry))
    if (!boardStudent) return
    nextLesson.studentSlots[slotIndex] = applyTemplateNoCompanionMark({ ...templateEntry, noCompanionReleased: true }, templateEntry)
  })

  return nextLesson
}

// 抑止対象の日の管理セルから「生徒のいない机の講師（＝テンプレ足場講師）」を落とす。
// mergeManagedWeek の再付与ループは第2引数(調整済み管理セル)の机だけを見るので、ここで落とせば湧かない。
// 生徒つきの机は落とさない（生徒ごと再配置される経路は通常授業の抑止キー側で止まる）。
// 机 1 つ分の形は差分反映の Q21-11 と共有する（stripTemplateScaffoldTeacherDesk・regression-reviewer L-7 兄弟 1）。
function stripTemplateScaffoldTeachers(cell: SlotCell): SlotCell {
  return {
    ...cell,
    desks: cell.desks.map(stripTemplateScaffoldTeacherDesk),
  }
}

function buildSuppressedManagedOccurrenceKeys(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedKeys: string[] = []) {
  const suppressedKeys = new Set<string>()
  const boardCellIds = new Set(boardWeeks.flat().map((cell) => cell.id))

  explicitlySuppressedKeys.forEach((key) => {
    if (key) suppressedKeys.add(key)
  })

  boardWeeks.forEach((week) => {
    week.forEach((cell) => {
      cell.desks.forEach((desk) => {
        desk.lesson?.studentSlots.forEach((student) => {
          if (!student || student.lessonType !== 'makeup' || !student.makeupSourceDate) return
          const originSlotNumber = parseOriginSlotNumber(student.makeupSourceLabel)
          if (!originSlotNumber) return
          if (student.makeupSourceDate === cell.dateKey && originSlotNumber === cell.slotNumber) return
          suppressedKeys.add(buildManagedOccurrenceKey(student, student.makeupSourceDate, originSlotNumber))
        })
      })
    })
  })

  void scheduleCells
  void boardCellIds

  return suppressedKeys
}

/**
 * 盤面の振替のうち、授業 ID がその振替元の日のテンプレの授業のまま（resolveMovedTemplateLessonSubjectFromId）で、科目だけ違う（「編集」で科目を変えた）ものから、
 * 振替元の日の**テンプレの科目**の抑止キーを導く（buildSuppressedManagedOccurrenceKeys の暗黙のキーは今の科目で作るため当たらない・INV-03・2026-11-07）。
 * 丸ごと振替の付け替えの D' のテンプレ（D のテンプレの展開）にだけ当てる（buildAppliedManagedPostFreezeCells）。付け替えでない日は、別の日へ動かしたときに
 * 権威関数 resolveSuppressedRegularLessonOccurrenceKeys が両方の科目の明示のキーを積むので要らない（本番の教室の再マージの答えを変えない）。
 * 付け替えの作成で D' へ移したまま（印 wholeDayPairMovedFrom）の手入力は D' で §2-2 により A を置かないので数えない（従来の答えと確認画面の理由を変えない）。
 */
function collectMovedTemplateSubjectOccurrenceKeys(boardWeeks: SlotCell[][]): Set<string> {
  const keys = new Set<string>()
  for (const week of boardWeeks) for (const cell of week) for (const desk of cell.desks) for (const student of desk.lesson?.studentSlots ?? []) {
    if (!student || student.wholeDayPairMovedFrom || student.lessonType !== 'makeup' || !student.makeupSourceDate) continue
    const originSlotNumber = parseOriginSlotNumber(student.makeupSourceLabel)
    if (!originSlotNumber) continue
    if (student.makeupSourceDate === cell.dateKey && originSlotNumber === cell.slotNumber) continue
    const templateSubject = resolveMovedTemplateLessonSubjectFromId(student)
    if (!templateSubject || templateSubject === student.subject) continue
    keys.add(buildManagedOccurrenceKey({ ...student, subject: templateSubject as SubjectLabel }, student.makeupSourceDate, originSlotNumber))
  }
  return keys
}

function suppressManagedStudentsInCell(managedCell: SlotCell, suppressedKeys: Set<string>) {
  if (suppressedKeys.size === 0) return cloneSlotCell(managedCell)

  const nextCell = cloneSlotCell(managedCell)
  nextCell.desks = nextCell.desks.map((desk) => {
    if (!desk.lesson || !isManagedLesson(desk.lesson)) return desk

    const nextStudentSlots = desk.lesson.studentSlots.map((student) => {
      if (!student) return null
      return suppressedKeys.has(buildManagedOccurrenceKey(student, nextCell.dateKey, nextCell.slotNumber)) ? null : student
    }) as [StudentEntry | null, StudentEntry | null]

    // 差分反映の Q21-11 も同じ関数で空の机を作る（保存結果を再マージの不動点に保つ・regression-reviewer L-7）。
    if (!nextStudentSlots[0] && !nextStudentSlots[1]) return buildFullySuppressedManagedDesk(desk)

    return {
      ...desk,
      lesson: {
        ...desk.lesson,
        studentSlots: nextStudentSlots,
      },
    }
  })

  return nextCell
}

function hasPlannedStudentInCell(cell: SlotCell, studentKey: string) {
  return cell.desks.some((desk) => desk.lesson?.studentSlots.some((student) => (
    Boolean(student) && (student!.managedStudentId ?? student!.name) === studentKey
  )))
}

function buildCellLookupMaps(cells: SlotCell[]) {
  return {
    byId: new Map(cells.map((cell) => [cell.id, cell])),
    byDateSlot: new Map(cells.map((cell) => [buildCellDateSlotKey(cell), cell])),
  }
}

function findMatchingBoardCell(cell: SlotCell, maps: ReturnType<typeof buildCellLookupMaps>) {
  return maps.byId.get(cell.id) ?? maps.byDateSlot.get(buildCellDateSlotKey(cell))
}

function overlayManualRegularAdditionsOnPlannedCells(scheduleCells: SlotCell[], boardWeeks: SlotCell[][]) {
  if (boardWeeks.length === 0) return scheduleCells.map((cell) => cloneSlotCell(cell))

  const boardCellMaps = buildCellLookupMaps(boardWeeks.flat())
  return scheduleCells.map((cell) => {
    const boardCell = findMatchingBoardCell(cell, boardCellMaps)
    const nextCell = cloneSlotCell(cell)
    if (!boardCell) return nextCell

    boardCell.desks.forEach((boardDesk, deskIndex) => {
      boardDesk.lesson?.studentSlots.forEach((boardStudent, studentIndex) => {
        if (!boardStudent || boardStudent.lessonType !== 'regular' || !boardStudent.manualAdded) return

        const studentKey = boardStudent.managedStudentId ?? boardStudent.name
        if (hasPlannedStudentInCell(nextCell, studentKey)) return

        const targetDesk = nextCell.desks[deskIndex]
        if (!targetDesk) return

        if (!targetDesk.lesson) {
          targetDesk.teacher = boardDesk.teacher
          targetDesk.lesson = {
            id: `planned_manual_${cell.id}_${deskIndex + 1}`,
            note: '盤面追加反映',
            studentSlots: [null, null],
          }
        }

        if (!targetDesk.lesson.studentSlots[studentIndex]) {
          targetDesk.lesson.studentSlots[studentIndex] = { ...boardStudent }
          return
        }

        // 同席不可(§11・wave C-1): 回す先は閉じた席でも後回しにしない(盤面の再マージ mergeManagedDeskLesson・D4 と同じ机へ回し、講師の帰属をそろえる)。
        const fallbackDesk = nextCell.desks.find((desk) => !desk.lesson || desk.lesson.studentSlots.some((student) => !student))
        if (!fallbackDesk) return
        if (!fallbackDesk.lesson) {
          fallbackDesk.teacher = boardDesk.teacher
          fallbackDesk.lesson = {
            id: `planned_manual_${cell.id}_fallback`,
            note: '盤面追加反映',
            studentSlots: [null, null],
          }
        }
        const emptySlotIndex = fallbackDesk.lesson.studentSlots.findIndex((student) => !student)
        if (emptySlotIndex >= 0) {
          fallbackDesk.lesson.studentSlots[emptySlotIndex] = { ...boardStudent }
        }
      })
    })

    return nextCell
  })
}

// 確認リスト v1.5.527 b-2(オーナー決定 2026-09-15): 生徒の退塾日は「その日から非在籍」。
// テンプレ生成(buildManagedRegularLessonsRange)は isActiveOnDate で退塾日以降を作らないが、既に盤面へ
// 実体化済みの週(今日を含む)は「テンプレ沈黙セルの盤面授業を保持する」分岐(Issue #28)で残り続け、
// テンプレ固定日(templateFreezeBeforeDate)より前の週はそもそも再マージされない。そこで盤面の週に対して、
// **max(退塾日, 今日[JST]) 以降**の日付だけ、退塾生徒の**テンプレ由来の通常授業**を外す(固定日の前後を問わない)。
//   - ★昨日以前の盤面には触れない(過去の週を遡って削らない・オーナー決定 2026-09-15)。
//   - 対象: 管理授業(isManagedLesson)の lessonType==='regular' かつ manualAdded でなく、元日付へ戻した移動でもない生徒。
//     managedStudentId が名簿にあり、その日が退塾日以降(isStudentWithdrawnOnDate)のときだけ。
//   - 対象外(消さない): 手置きの講習・振替・手動追加・移動授業、名簿で引けない生徒、出欠記録(statusSlots)。
//   - 机が空になったとき: 講師が manualTeacher、または机に出欠記録があれば講師を残す。そうでなければ
//     mergeManagedWeek の空き机と同じく講師を外す(INV-01: 今日以降に限りオーナー許容・盤面=講師日程表)。
//   - これはテンプレの再マージではない(固定日前の週でも剥がしだけを行い、テンプレから講師・授業を足さない=INV-10)。
//   - 講師の退職日・高3卒業・入塾日前は、この剥がしの対象にしない(今回は生徒の退塾日だけの改定)。
export function stripWithdrawnStudentsFromTemplateRegularLessons(
  cell: SlotCell,
  students: ReadonlyArray<Pick<StudentRow, 'id' | 'withdrawDate'>>,
  todayKey: string,
): SlotCell {
  if (students.length === 0) return cell
  if (cell.dateKey < todayKey) return cell
  const withdrawDateById = new Map(students.map((student) => [student.id, student.withdrawDate]))
  const shouldStrip = (student: StudentEntry | null) => Boolean(
    student
    && student.lessonType === 'regular'
    && !student.manualAdded
    && !isReturnedToOriginalDate(student, cell.dateKey)
    && student.managedStudentId
    && withdrawDateById.has(student.managedStudentId)
    && isStudentWithdrawnOnDate(withdrawDateById.get(student.managedStudentId) ?? '', cell.dateKey),
  )
  const needsStrip = cell.desks.some((desk) => desk.lesson && isManagedLesson(desk.lesson) && desk.lesson.studentSlots.some(shouldStrip))
  if (!needsStrip) return cell

  const nextCell = cloneSlotCell(cell)
  nextCell.desks = nextCell.desks.map((desk) => {
    if (!desk.lesson || !isManagedLesson(desk.lesson) || !desk.lesson.studentSlots.some(shouldStrip)) return desk
    const nextStudentSlots = desk.lesson.studentSlots.map((student) => (shouldStrip(student) ? null : student)) as [StudentEntry | null, StudentEntry | null]
    if (nextStudentSlots[0] || nextStudentSlots[1]) return { ...desk, lesson: { ...desk.lesson, studentSlots: nextStudentSlots } }
    if (desk.manualTeacher || hasRecordedStatusSlots(desk)) return { ...desk, lesson: undefined }
    return {
      ...desk,
      teacher: '',
      manualTeacher: false,
      teacherAssignmentSource: undefined,
      teacherAssignmentSessionId: undefined,
      teacherAssignmentTeacherId: undefined,
      lesson: undefined,
    }
  })
  return nextCell
}

// 盤面の 1 週(または任意のセル列)に剥がしを適用する。変化が無ければ同じ配列を返す。
export function stripWithdrawnStudentsFromBoardWeek(
  week: SlotCell[],
  students: ReadonlyArray<Pick<StudentRow, 'id' | 'withdrawDate'>>,
  todayKey: string,
): SlotCell[] {
  if (students.length === 0) return week
  let changed = false
  const next = week.map((cell) => {
    const stripped = stripWithdrawnStudentsFromTemplateRegularLessons(cell, students, todayKey)
    if (stripped !== cell) changed = true
    return stripped
  })
  return changed ? next : week
}

// 休日(閉じた日)のセルを再マージするときの規則。overlayBoardWeeksOnScheduleCells の休日分岐だけが使う。
// ★8559c28(2026-05-30)の意図を維持: 休日には盤面側の授業(lesson)・講師・メモを**持ち込まない**
//   (休日に授業が湧く/講師が座る状態を作らない)。戻り値の土台は常に管理側(テンプレ)セル。
// ★2026-09-16(休日設定の記録保持 D5・INV-06): 盤面セルの**机ごとの statusSlots だけ**は机 index で引き継ぐ。
//   従来はこの分岐がセルを丸ごと管理側に差し替えていたため、休日設定で残した holiday/moved/absent 記録と、
//   丸ごと振替→休日設定の振替元 moved 記録が、読込(リロード)や名簿/テンプレ/設定変更の再マージで全部消えていた。
//   absent は会計を持つ(collectAbsentMakeupOrigins が非営業日も走査して算出 origin を復元する)ので、
//   消えると未消化振替が無言で減る(INV-06 誤減)。定休日を後から追加した日など、機能フラグ OFF でも同じ経路に乗る。
// ★記録を引き継ぐ机に限り、盤面側の講師ブロック(teacher・manualTeacher・teacherAssignment*)も一緒に引き継ぐ
//   (INV-01・2026-09-16 監査指摘)。テンプレ側の机(講師空)に記録だけ載せると、休日解除後の再マージで
//   mergeManagedWeek の v1.5.471 保護(hasRecordedStatusSlots: 記録のある机の講師は触らない/足場講師も置かない)により
//   講師が空のまま固定され、記録の teacherName と机の講師がずれて講師日程表・給与から落ちていた。
//   休日中は BoardGrid/配布用盤面が非営業日の講師名を隠すので、見た目は従来どおり。
//   移し方は丸ごと振替と同じ extractDeskTeacherBlock / applyDeskTeacherBlock に一本化する(フィールドの取りこぼし防止)。
//   記録の無い机は従来どおりテンプレ側(講師を持ち込まない=8559c28)。
// 管理側の机数を超える盤面の机は引き継がない(normalizeWeeksDeskCount と同じく机数設定が正)。
// 記録が1件も無ければ管理側セルをそのまま(参照同一で)返す。
export function carryBoardStatusRecordsOntoClosedDayCell(closedManagedCell: SlotCell, boardCell: SlotCell): SlotCell {
  let changed = false
  const desks = closedManagedCell.desks.map((managedDesk, deskIndex) => {
    const boardDesk = boardCell.desks[deskIndex]
    const boardStatusSlots = boardDesk?.statusSlots
    if (!boardDesk || !boardStatusSlots || !boardStatusSlots.some((entry) => entry != null)) return managedDesk
    changed = true
    const nextDesk: DeskCell = {
      ...managedDesk,
      statusSlots: [
        boardStatusSlots[0] ? { ...boardStatusSlots[0] } : null,
        boardStatusSlots[1] ? { ...boardStatusSlots[1] } : null,
      ] as [StudentStatusEntry | null, StudentStatusEntry | null],
    }
    applyDeskTeacherBlock(nextDesk, extractDeskTeacherBlock(boardDesk))
    return nextDesk
  })
  return changed ? { ...closedManagedCell, desks } : closedManagedCell
}

// テンプレから作った管理セルに、盤面の再マージと同じ当て方・同じ順序で抑止を当てる（raw＝抑止前・applied＝当てた後）。
// ★再マージ（overlayBoardWeeksOnScheduleCells ← remergeBoardWeekWithManagedData）とテンプレ差分反映の突き合わせ相手
//   （buildTemplateDiffTemplateCells・spec-template-behavior Q21-5）がこの 1 か所を共有する。片方だけ当て方を変えると、
//   差分反映の結果が再マージの不動点でなくなり、保存直後の effect で書き換わる（regression-reviewer R-5・2026-09-29）。
// scaffoldTeachersStripped: その日に足場講師 strip を当てたか。差分反映の Q21-11 が後から空けた机にも同じ strip を当てるために返す
// （抑止 → strip の順を差分反映でも守る・regression-reviewer L-7 兄弟 1）。再マージ側（overlayPreparedManagedCells）は使わない。
function applyManagedCellSuppressions(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedManagedKeys: string[] = []): Array<{ raw: SlotCell; applied: SlotCell; scaffoldTeachersStripped: boolean }> {
  const suppressedManagedKeys = buildSuppressedManagedOccurrenceKeys(scheduleCells, boardWeeks, explicitlySuppressedManagedKeys)

  // 丸ごと振替した日はテンプレ足場講師を足さない（日単位の抑止・オーナー指示 2026-08-03）。
  const templateTeacherSuppressedDates = collectTemplateTeacherSuppressedDates(explicitlySuppressedManagedKeys)

  return scheduleCells.map((managedCell) => {
    // ★順序が load-bearing: **必ず suppressManagedStudentsInCell の後に strip する**。
    //   テンプレの管理机は通常「講師＋管理授業(lesson)」の形で、strip は lesson 付きの机を素通しする。
    //   先に strip すると何も落ちず、そのあと抑止で lesson だけ消えて **teacher が残った机**（:2707 付近で
    //   意図的に teacher を残す仕様）が再付与ループの燃料になり、テンプレ講師が湧く挙動へ戻る。
    //   回帰テスト: inv06-whole-day-transfer「テンプレに授業がある日でも足場講師が湧かない」。
    const suppressedStudentsCell = suppressManagedStudentsInCell(managedCell, suppressedManagedKeys)
    const scaffoldTeachersStripped = templateTeacherSuppressedDates.has(managedCell.dateKey)
    const adjustedManagedCell = scaffoldTeachersStripped
      ? stripTemplateScaffoldTeachers(suppressedStudentsCell)
      : suppressedStudentsCell
    return { raw: managedCell, applied: adjustedManagedCell, scaffoldTeachersStripped }
  })
}

export function overlayBoardWeeksOnScheduleCells(scheduleCells: SlotCell[], boardWeeks: SlotCell[][], explicitlySuppressedManagedKeys: string[] = [], teacherAliases?: TeacherAliasResolver) {
  return overlayPreparedManagedCells(applyManagedCellSuppressions(scheduleCells, boardWeeks, explicitlySuppressedManagedKeys), boardWeeks, teacherAliases)
}

// 抑止を当て済みの管理セル（applyManagedCellSuppressions の戻り値）へ盤面を重ねる。抑止の当て方はここに書かない（上の 1 か所だけ）。
// 組の日の盤面セルから、組の無い形のテンプレの通常授業（出自テンプレの通常・付け替えの印なし）を外す（要確認-3）。
function stripNonPairTemplateRegulars(cell: SlotCell): SlotCell {
  let changed = false
  const desks = cell.desks.map((desk) => {
    if (!desk.lesson) return desk
    const slots = desk.lesson.studentSlots.map((student) => {
      if (student && student.lessonType === 'regular' && !isWholeDayPairExpandedStudent(student) && resolveStudentOrigin(student) === 'template') { changed = true; return null }
      return student
    }) as [StudentEntry | null, StudentEntry | null]
    if (slots[0] === desk.lesson.studentSlots[0] && slots[1] === desk.lesson.studentSlots[1]) return desk
    return { ...desk, lesson: slots[0] || slots[1] ? { ...desk.lesson, studentSlots: slots } : undefined }
  })
  return changed ? { ...cell, desks } : cell
}

function overlayPreparedManagedCells(preparedCells: Array<{ raw: SlotCell; applied: SlotCell; wholeDayPairSource?: WholeDayPairSourceInfo; wholeDayPairTargetSource?: string }>, boardWeeks: SlotCell[][], teacherAliases?: TeacherAliasResolver, templateOriginRules?: TemplateOriginRemergeRules | null, wholeDayPairTargetRecords?: WholeDayPairTargetRecordLookup | null) {
  const boardCellMaps = buildCellLookupMaps(boardWeeks.flat())
  const managedCellIds = new Set(preparedCells.map(({ raw }) => raw.id))
  // 第 2 版（フラグ ON の教室だけ）: 同じ日の中で動かしたテンプレの授業（写し）の元の時限には、テンプレの同じ授業を置き直さない（移動の抑止キーの代わり・§1-1 #2）。
  const sameDayMoveSourcesByDate = templateOriginRules ? collectSameDayMoveSourcesByDate(boardWeeks, templateOriginRules.pendingDesks) : null
  // 第 2 版 §2-4（フラグ ON の教室だけ）: 盤面の講師の休み（日付×時限×講師）。差分反映（runTemplateDiffApplyV2）と同じ述語を当てる（不動点・INV-03）。
  const teacherRestPredicate = templateOriginRules ? buildTemplateTeacherRestPredicate(boardWeeks, teacherAliases) : null
  const managedCellDateSlots = new Set(preparedCells.map(({ raw }) => buildCellDateSlotKey(raw)))

  // 監査 要確認-3（収束）: 組の日（D・D'）の盤面に、組の無い形で作り直された週のテンプレの通常授業（D' 自身・D のテンプレ由来）が残っていても、
  // 組がある限り付け替えの形に収束させる（D' 自身のテンプレは置かない・D は空）。手入力・付け替えの授業・記録には触らない。
  const pairCellIds = new Set(preparedCells.filter((prepared) => prepared.wholeDayPairSource || prepared.wholeDayPairTargetSource).map((prepared) => prepared.raw.id))
  if (pairCellIds.size > 0) {
    for (const [mapKey, boardCell] of boardCellMaps.byId) {
      if (!pairCellIds.has(boardCell.id)) continue
      boardCellMaps.byId.set(mapKey, stripNonPairTemplateRegulars(boardCell))
    }
    for (const [mapKey, boardCell] of boardCellMaps.byDateSlot) {
      if (!pairCellIds.has(boardCell.id)) continue
      boardCellMaps.byDateSlot.set(mapKey, stripNonPairTemplateRegulars(boardCell))
    }
  }
  const mergedCells = preparedCells.map((prepared) => {
    const merged = overlayPreparedManagedCell(prepared)
    // 段 4（spec-template-conflict-v2 §3）: 丸ごと振替の移動元 D は、D のテンプレの生徒の席へ表示専用の「休)」記録を毎回作り直す
    // （D の新テンプレに追従・会計を持たない・決定的に作る＝不動点）。盤面に D のセルが無い（週を外した）ときは作らない。
    if (!prepared.wholeDayPairSource || !findMatchingBoardCell(prepared.raw, boardCellMaps)) return merged
    const sourceInfo = prepared.wholeDayPairSource
    // 2026-11-08 オーナー決定「動かした先の時限を指すように」（INV-06）: 行き先の時限は D' でその生徒が居る（記録がある）時限。無ければ D の時限。
    const resolveDestinationSlotNumber = (student: StudentEntry) => wholeDayPairTargetRecords?.(sourceInfo.pair, merged.slotNumber, student) ?? null
    return deriveWholeDayPairSourceRecords(merged, {
      pair: sourceInfo.pair,
      templateDesks: sourceInfo.templateDesks,
      buildRecord: (student, desk) => buildMovedSourceStatusEntry({ student, sourceCell: merged, sourceDesk: desk, destinationDateKey: sourceInfo.pair.targetDateKey, destinationSlotNumber: resolveDestinationSlotNumber(student) ?? merged.slotNumber }),
      resolveDestinationSlotNumber,
      // D の日付の削除記録がある生徒は出さない（D' で消した・格納した・別の日へ動かした＝§4-1-2「消したまま」）。ただし D' に記録（休み・振無休・出席）
      // として残っている生徒は D に「休)」を残す（2026-11-08 確認リスト se-7・INV-06。D' の記録は盤面全体から読む＝buildWholeDayPairTargetRecordLookup）。
      // D' の中で動かして印が落ちた自分の授業（席・記録）も同じ（2026-11-08 オーナー決定「元の日に揃える」・時限は振替元の表示ラベルから）。
      isExcluded: (student) => sourceInfo.isSuppressed(student) && resolveDestinationSlotNumber(student) == null,
    })
  })
  function overlayPreparedManagedCell({ raw: managedCell, applied: adjustedManagedCell }: { raw: SlotCell; applied: SlotCell }) {
    // 抑止 → 足場講師 strip の順序（load-bearing）は applyManagedCellSuppressions のコメント参照。
    const boardCell = findMatchingBoardCell(managedCell, boardCellMaps)
    if (!boardCell) return adjustedManagedCell
    // 休日(閉じた日)は盤面の授業・講師・メモを持ち込まない(8559c28)。ただし出欠記録だけは引き継ぐ(2026-09-16)。
    // 理由と規則は carryBoardStatusRecordsOntoClosedDayCell を参照。
    if (!adjustedManagedCell.isOpenDay) return carryBoardStatusRecordsOntoClosedDayCell(adjustedManagedCell, boardCell)
    // 第3引数は**素の**管理セル（テンプレの沈黙判定に使う）。抑止で書き換えた側を渡すと判定が狂う。
    // 第 2 版（機能フラグ templateDiffApply の教室だけ）: 手入力の同じ生徒・記録・別の机の手置き講師と同じ講師をテンプレから外してから重ねる（§2-2〜§2-4）。
    const ruledManagedCell = templateOriginRules
      ? applyTemplateOriginRulesToManagedCell(adjustedManagedCell, boardCell, templateOriginRules.pendingDesks, teacherAliases, teacherRestPredicate ?? undefined, sameDayMoveSourcesByDate?.get(boardCell.dateKey) ?? [])
      : adjustedManagedCell
    return mergeManagedWeek([boardCell], [ruledManagedCell], [managedCell], teacherAliases, templateOriginRules)[0] ?? ruledManagedCell
  }

  // ボードにあるが managed cells にないセルも結果に追加する。
  // テンプレ反映前日付など managed cells が生成されないケースで
  // ボード上の実績・振替データが日程表から消えないようにする。
  for (const boardCell of boardWeeks.flat()) {
    if (managedCellIds.has(boardCell.id)) continue
    if (managedCellDateSlots.has(buildCellDateSlotKey(boardCell))) continue
    mergedCells.push(cloneSlotCell(boardCell))
  }

  return mergedCells
}

export function normalizeScheduleRange(range: ScheduleRangePreference, fallbackStartDate: string, fallbackEndDate: string): ScheduleRangePreference {
  const startDate = range.startDate || fallbackStartDate
  const endDate = range.endDate || fallbackEndDate

  if (startDate <= endDate) {
    return {
      startDate,
      endDate,
      periodValue: range.periodValue || '',
      personId: range.personId || '',
    }
  }

  return {
    startDate: endDate,
    endDate: startDate,
    periodValue: range.periodValue || '',
    personId: range.personId || '',
  }
}

function buildBaseManagedScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
}) {
  const normalizedRange = normalizeScheduleRange(params.range, params.fallbackStartDate, params.fallbackEndDate)
  const effectiveRegularLessons = buildCombinedRegularLessonsFromHistory({
    regularLessons: params.regularLessons,
    regularLessonTemplateHistory: params.classroomSettings.regularLessonTemplateHistory,
    preTemplateRegularLessons: params.classroomSettings.preTemplateRegularLessons,
    teachers: params.teachers,
    students: params.students,
  })
  return buildManagedRegularLessonsRange({
    startDate: normalizedRange.startDate,
    endDate: normalizedRange.endDate,
    deskCount: params.classroomSettings.deskCount,
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: effectiveRegularLessons,
  })
}

// 監査領域9 A1(2026-07-04 確定): 日程表 payload の plannedCells 送出は撤去済みで、本番からの呼び出しは無い。
// ただしこの関数はテンプレ→通常授業生成＋盤面 overlay の共有基盤(buildBaseManagedScheduleCellsForRange。
// 本番で使う buildScheduleCellsForRange と同じ)を通す検証面として多数のユニットテストが使うため定義を維持する。
export function buildManagedScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
  suppressedRegularLessonOccurrences?: string[]
}) {
  const baseCells = buildBaseManagedScheduleCellsForRange(params)

  return overlayManualRegularAdditionsOnPlannedCells(baseCells, params.boardWeeks)
}

export function buildScheduleCellsForRange(params: {
  range: ScheduleRangePreference
  fallbackStartDate: string
  fallbackEndDate: string
  classroomSettings: ClassroomSettings
  teachers: TeacherRow[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  boardWeeks: SlotCell[][]
  suppressedRegularLessonOccurrences?: string[]
  // 【オーナー確定 2026-08-07・全教室】true で通常授業テンプレの再マージを行わず、盤面をそのまま返す。
  // featureRollout.boardOnlyScheduleCells(all-classrooms)から渡す。false 経路はロールバック用に残す。
  // 呼び出し側は必ず ensureWeeksCoverDateRange 済みの boardWeeks を渡すこと(未生成週はそこで
  // テンプレから生成されるため、再マージを外しても未来週が空白にならない前提が崩れる)。
  boardOnly?: boolean
  // 退塾生徒の剥がし(stripWithdrawnStudentsFromBoardWeek)の「今日」。省略時は JST の今日。テスト用に注入できる。
  todayKey?: string
}) {
  // 盤面をそのまま描く = 盤面と日程表がズレる余地が構造的に無くなる。
  if (params.boardOnly) return params.boardWeeks.flat().map((cell) => cloneSlotCell(cell))

  const managedCells = buildBaseManagedScheduleCellsForRange(params)
  const todayKey = params.todayKey ?? getJstTodayDateKey()
  const boardWeeks = params.boardWeeks.map((week) => stripWithdrawnStudentsFromBoardWeek(week, params.students, todayKey))

  return overlayBoardWeeksOnScheduleCells(managedCells, boardWeeks, params.suppressedRegularLessonOccurrences ?? [], buildTeacherAliasResolver(params.teachers))
}

function mergeManagedWeek(currentWeek: SlotCell[], managedWeek: SlotCell[], originalManagedWeek?: SlotCell[], teacherAliases?: TeacherAliasResolver, templateOriginRules?: TemplateOriginRemergeRules | null) {
  // 第 2 版（機能フラグ templateDiffApply の教室だけ）: 出自＝手入力の通常授業（科目・授業時間を手で変えたテンプレの授業・§9-11）は
  // 手動追加と同じく「テンプレが置き場を決める生徒」にしない（盤面のまま残す）。フラグ OFF は従来の判定のまま。
  // 段 4（§1-1 #17）: 丸ごと振替の付け替えで展開した授業（振替の形）もテンプレが置き場を決める（D の新テンプレに追従させる・不動点）。
  const isTemplateDriven = (student: StudentEntry, dateKey: string) => isWholeDayPairExpandedStudent(student) || (student.lessonType === 'regular' && !student.manualAdded && !isReturnedToOriginalDate(student, dateKey)
    && !(templateOriginRules && isManualOriginStudent(student)))
  const managedCellById = new Map(managedWeek.map((cell) => [cell.id, cell]))
  const originalManagedCellById = originalManagedWeek
    ? new Map(originalManagedWeek.map((cell) => [cell.id, cell]))
    : undefined

  return currentWeek.map((cell) => {
    const managedCell = managedCellById.get(cell.id)
    if (!managedCell) return cell

    // テンプレが当該コマについて「本当に沈黙している」(=管理セルに元から managed lesson が無い) か、
    // 抑止により managed lesson が消えただけかを区別するため、抑止前の管理セルも参照する。
    const originalManagedCell = originalManagedCellById?.get(cell.id) ?? managedCell
    const originalManagedLessonCount = originalManagedCell.desks.reduce(
      (acc, desk) => acc + (desk.lesson && isManagedLesson(desk.lesson) ? 1 : 0),
      0,
    )
    const isTemplateSilentForCell = originalManagedLessonCount === 0

    const managedDesksByLessonId = new Map(
      managedCell.desks
        .filter((desk) => desk.lesson && isManagedLesson(desk.lesson))
        .map((desk) => [desk.lesson!.id, desk]),
    )
    const originalManagedDesksByLessonId = new Map(
      originalManagedCell.desks
        .filter((desk) => desk.lesson && isManagedLesson(desk.lesson))
        .map((desk) => [desk.lesson!.id, desk]),
    )
    // テンプレ(管理セル)に存在する生徒の同一性キー集合。盤面の通常授業がテンプレに一切無い場合の保持判定に使う。
    const managedStudentKeysInCell = new Set<string>()
    originalManagedCell.desks.forEach((managedDesk) => managedDesk.lesson?.studentSlots.forEach((managedStudent) => {
      if (managedStudent) managedStudentKeysInCell.add(managedStudent.managedStudentId ?? managedStudent.name)
    }))
    const preservedLessonIds = new Set<string>()

    // Pre-compute which managed lesson IDs have direct ID matches from board desks
    // so fallback doesn't steal a managed desk that another board desk will ID-match.
    const idMatchedManagedIds = new Set<string>()
    cell.desks.forEach((desk) => {
      if (desk.lesson && isManagedLesson(desk.lesson) && managedDesksByLessonId.has(desk.lesson.id)) {
        idMatchedManagedIds.add(desk.lesson.id)
      }
    })

    // 呼び名(表示名/ID)の対応表。削除記録の突き合わせ(下)と足場講師の据え置き(Issue #76)で同じものを使う(2026-10-14 / 2026-10-15)。
    const aliasesOf: TeacherAliasResolver = teacherAliases ?? ((key) => [key])
    // Issue #76: 授業なし・非 manual・出欠記録なしの「講師だけの机」(テンプレ由来の足場講師)の index。名前はいったん残し、
    // 下の据え置き判定(consumed 判定の後)で残す／消すを決める。
    const scaffoldCandidateIndexes = new Set<number>()

    const nextDesks = cell.desks.map((rawDesk, deskIndex) => {
      // 2026-11-07(オーナー指示・INV-02): 授業も出欠記録も無い机で、講師の居ない行の埋め草「講師未割当」を手置きの印で固定したもの
      // (v1.5.349 のガードが生徒を動かして空いた机の埋め草まで固定していた・既に保存されたデータ)は、講師なしの机(足場)として読む。
      // 本物の講師は対象外(isPinnedPlaceholderTeacherDesk は埋め草の文字だけを見る)。授業のある机の固定は外さない(講師の D&D で
      // 本物の講師を動かした跡の印で、外すと再マージがテンプレの講師をその机へ戻し同じ講師が 2 机になる＝INV-01)。
      // メモだけの机も外さない(外すと空き机としてテンプレの授業の置き場になる＝findManagedPlacementTargetDesk はメモを見ない・regression-reviewer 指摘 4)。
      const desk = !rawDesk.lesson && !hasRecordedStatusSlots(rawDesk) && !hasDeskSeatContent(rawDesk) && isPinnedPlaceholderTeacherDesk(rawDesk)
        ? { ...rawDesk, manualTeacher: false, teacherAssignmentSource: undefined, teacherAssignmentSessionId: undefined, teacherAssignmentTeacherId: undefined }
        : rawDesk
      const lesson = desk.lesson
      if (!lesson || !isManagedLesson(lesson)) {
        const hasRecordedStatus = hasRecordedStatusSlots(desk)
        const isScaffoldSlot = !lesson && !desk.manualTeacher && !hasRecordedStatus
        if (isScaffoldSlot && desk.teacher.trim()) scaffoldCandidateIndexes.add(deskIndex)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          teacher: isScaffoldSlot && !scaffoldCandidateIndexes.has(deskIndex) ? '' : desk.teacher,
          manualTeacher: isScaffoldSlot ? false : desk.manualTeacher,
          teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
          teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
          // 回帰防止（Issue #88・2026-11-12・INV-01）: 授業か記録が残って講師名を残す机は、非 manual の講師（テンプレの講師）でも講師の ID を外さない。
          // 外すと講師日程表の書き出しが机の講師名と基本データ行の担当講師（regularTeacherIds）の両方へ生徒を載せ、同じ生徒が 2 人の講師に出る
          // （テンプレ保存で「移)の記録＋手入力の生徒」の机の授業が机固有の授業になった形）。差分反映の alignTeacherIdentityWithRemerge も同じ形に揃える。
          teacherAssignmentTeacherId: desk.manualTeacher || (!isScaffoldSlot && desk.teacher.trim()) ? desk.teacherAssignmentTeacherId : undefined,
          lesson: lesson ? cloneDeskLesson(lesson) : undefined,
        }
      }

      const managedDesk = managedDesksByLessonId.get(lesson.id)
      if (managedDesk?.lesson) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          teacher: desk.manualTeacher ? desk.teacher : managedDesk.teacher,
          teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
          teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
          teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : managedDesk.teacherAssignmentTeacherId,
          lesson: mergeManagedDeskLesson(lesson, managedDesk.lesson, cell.dateKey, isTemplateDriven),
        }
      }

      // Fallback: テンプレート行ID変更後にボードのmanaged lesson IDと管理セルのIDが不一致のとき、
      // ボード側に通常生徒（ドロップ対象）が残っている場合のみ、
      // 同じ生徒を含む管理デスクがあればそれをマージ対象にする（直接IDマッチ済みの管理デスクは除外）。
      const hasRegularStudentToPreserve = lesson.studentSlots.some((s) =>
        s && isTemplateDriven(s, cell.dateKey))
      if (hasRegularStudentToPreserve) {
        for (const [mId, md] of managedDesksByLessonId.entries()) {
          if (!md.lesson) continue
          if (idMatchedManagedIds.has(mId) || preservedLessonIds.has(mId)) continue
          const hasSharedStudent = md.lesson.studentSlots.some((ms) =>
            ms && lesson.studentSlots.some((bs) =>
              bs && (bs.managedStudentId && ms.managedStudentId
                ? bs.managedStudentId === ms.managedStudentId
                : bs.name === ms.name)))
          if (hasSharedStudent) {
            preservedLessonIds.add(mId)
            return {
              ...desk,
              statusSlots: cloneStatusSlots(desk.statusSlots),
              teacher: desk.manualTeacher ? desk.teacher : md.teacher,
              teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
              teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
              teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : md.teacherAssignmentTeacherId,
              lesson: mergeManagedDeskLesson(lesson, md.lesson, cell.dateKey, isTemplateDriven),
            }
          }
        }

        const originalSameLessonWasSuppressed = originalManagedDesksByLessonId.has(lesson.id)
        const sameDeskManagedLesson = managedCell.desks[deskIndex]?.lesson
        const sameDeskManagedLessonIsManaged = Boolean(sameDeskManagedLesson && isManagedLesson(sameDeskManagedLesson))
        // 同deskIndex を占める管理授業が「別の盤面デスクで lessonId 一致により消費される」場合、
        // それはこの盤面デスクの後継(再割当)ではなく、たまたま同indexに来た無関係なテンプレ授業。
        // このとき、盤面の通常生徒がテンプレに一切存在しない＝テンプレ未反映の盤面通常授業なので保持する。
        // 日程表=盤面の個人別ビューのため。これを欠くと夏期講習期間の生徒Aの金曜英語のように、
        // テンプレに無い通常授業が同indexの別テンプレ授業と衝突して脱落し、生徒日程表でカウントされない。
        // ※ 通常授業の生徒が「別生徒へ再割当」されたケース(後継テンプレが同indexを占める)は従来どおり旧生徒を落とす。
        const sameDeskManagedLessonConsumedElsewhere = sameDeskManagedLessonIsManaged && idMatchedManagedIds.has(sameDeskManagedLesson!.id)
        const hasRegularStudentMissingFromManagedCell = lesson.studentSlots.some((boardStudent) =>
          boardStudent && isTemplateDriven(boardStudent, cell.dateKey)
          && !managedStudentKeysInCell.has(boardStudent.managedStudentId ?? boardStudent.name))
        if (!originalSameLessonWasSuppressed && (!sameDeskManagedLessonIsManaged || (sameDeskManagedLessonConsumedElsewhere && hasRegularStudentMissingFromManagedCell))) {
          preservedLessonIds.add(lesson.id)
          return {
            ...desk,
            statusSlots: cloneStatusSlots(desk.statusSlots),
            lesson: cloneDeskLesson(lesson),
          }
        }
      }

      // 管理セルにmanaged lessonが一切無い（テンプレがこのコマについて沈黙している）場合、
      // 盤面のレッスンをそのまま保持して日程表と盤面表示を一致させる。
      // 旧テンプレ由来のmanaged_*レッスンがコマ表に残っており、新テンプレに対応行が無いケースで
      // 日程表側の通常生徒が脱落していた不具合への対処。
      // ※抑止により managedDesksByLessonId が空になっただけのケースは除外する。
      if (isTemplateSilentForCell) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          lesson: cloneDeskLesson(lesson),
        }
      }

      // Managed lesson was fully suppressed (all managed students removed).
      // Preserve any non-managed carryover students (makeup, special, manual additions, returned-to-original).
      const carryoverSlots = lesson.studentSlots.map((s) => {
        if (!s) return null
        if (!isTemplateDriven(s, cell.dateKey)) return { ...s }
        return null
      }) as [StudentEntry | null, StudentEntry | null]

      if (carryoverSlots[0] || carryoverSlots[1]) {
        preservedLessonIds.add(lesson.id)
        return {
          ...desk,
          statusSlots: cloneStatusSlots(desk.statusSlots),
          lesson: { ...lesson, studentSlots: carryoverSlots },
        }
      }

      return {
        ...desk,
        statusSlots: cloneStatusSlots(desk.statusSlots),
        teacher: desk.manualTeacher ? desk.teacher : '',
        teacherAssignmentSource: desk.manualTeacher ? desk.teacherAssignmentSource : undefined,
        teacherAssignmentSessionId: desk.manualTeacher ? desk.teacherAssignmentSessionId : undefined,
        teacherAssignmentTeacherId: desk.manualTeacher ? desk.teacherAssignmentTeacherId : undefined,
        lesson: undefined,
      }
    })

    // 削除記録(表示名か講師 ID)と突き合わせる管理机の講師。抑止・strip 後の管理机は講師 ID を持たないことがあるので、
    // 素の管理セル(originalManagedCell・buildManagedRegularLessonsRange が row.teacherId を入れる)から ID を補う(2026-10-14)。
    const managedTeacherRef = (managedDesk: DeskCell, idx: number) => ({
      teacher: managedDesk.teacher,
      teacherAssignmentTeacherId: managedDesk.teacherAssignmentTeacherId ?? originalManagedCell.desks[idx]?.teacherAssignmentTeacherId,
    })

    // 日程表登録(QR)の講師が、同じコマの別の机にテンプレの同じ講師として置かれているなら QR 机の講師を外す(オーナー指示 2026-10-15・
    // 確認リスト v1.5.596 その他「一コマに同じ講師が 2 人いる。日程表からの講師追加はテンプレが入っていたら消えて良い」)。
    // 判定は差分反映と同じ権威関数 findQrTeacherDesksSupersededByTemplate(templateDiffApply.ts)。読み込み時の再マージでも効くので、
    // 既に二重になっている週も開き直しで 1 人になる。その机の管理授業にテンプレの講師が居れば差分反映と同じくその講師(非 manual)にする。
    // 起動時の自己修復(reconcileSubmittedTeacherPlacements)は「その講師が既に居るコマ」には置き直さないので二重化に戻らない。
    // 2 回当てる: 下の配置ループの前(空いた机にテンプレの足場講師・授業が入れるように)と後(ループで新しく置かれた管理授業の講師も数える)。
    // 外した後にその机へ置く講師は差分反映と同じ権威関数 resolveSupersededQrDeskTeacherFields(同じ机番号のテンプレの講師・無ければ講師なし。
    // regression-reviewer M-1: 2 か所で別々に決めると差分反映と読み込み時の再マージで結果が食い違う)。戻り値は外した机の数。
    const cellTemplateDesksForQr = managedCell.desks.map((managedDesk, idx) => ({ ...managedTeacherRef(managedDesk, idx), lesson: managedDesk.lesson }))
    const dropQrTeachersSupersededByTemplate = () => {
      // 第 2 版（§9-13）: QR 提出で自動で入った講師は手置き講師と同じ手入力＝テンプレに寄せて外さない（旧 Q21-9 例外 1 は廃止）。
      // 同じ講師の二重は applyTemplateOriginRulesToManagedCell がテンプレ側の講師を置かないことで防ぐ（§2-3）。
      if (templateOriginRules) return 0
      const indexes = findQrTeacherDesksSupersededByTemplate(nextDesks, cellTemplateDesksForQr, aliasesOf)
      for (const index of indexes) {
        const desk = nextDesks[index]
        // 自己修復が「配置済み」と数えるための記録(types.ts)。差分反映と同じ形で書く(不動点)。
        desk.scheduleRegistrationSupersededByTemplate = buildScheduleRegistrationSupersession(desk)
        Object.assign(desk, resolveSupersededQrDeskTeacherFields(cellTemplateDesksForQr[index]))
        delete desk.teacherUnavailableWarning
      }
      return indexes.length
    }
    dropQrTeachersSupersededByTemplate()
    // Track managed teacher-only desks consumed by board desks with explicit teacher assignments (e.g. deleted, manual-replaced)
    // or desks where a lesson now exists (e.g. student was moved there)
    const consumedManagedTeacherIndexes = new Set<number>()
    managedCell.desks.forEach((managedDesk, idx) => {
      if (managedDesk.lesson || !managedDesk.teacher.trim()) return
      const boardDesk = nextDesks[idx]
      if (!boardDesk) return
      // If the board desk now has a lesson, the teacher slot is consumed.
      // 出欠記録だけが残る机も同様に「埋まっている」扱い（授業レコードが無くても実績が入っている）。
      // ここを漏らすとテンプレ足場講師が別の机へ湧き、盤面に無い講師が日程表にだけ出る。
      if (boardDesk.lesson || hasRecordedStatusSlots(boardDesk)) {
        consumedManagedTeacherIndexes.add(idx)
        return
      }
      // If the teacher was explicitly managed (deleted or replaced), mark consumed
      // 削除記録(deleted)が塞ぐのは**削除した講師と同じ講師**だけ(オーナー決定 2026-10-14・doesDeletedTeacherTombstoneBlock＝差分反映と同じ権威関数)。
      // テンプレのこの机の講師が別人なら消費しない＝その講師は下の配置で空き机へ置かれる。
      if (boardDesk.manualTeacher && (boardDesk.teacherAssignmentSource === 'manual-replaced' || (boardDesk.teacherAssignmentSource === 'deleted' && doesDeletedTeacherTombstoneBlock(boardDesk, managedTeacherRef(managedDesk, idx), teacherAliases)))) {
        consumedManagedTeacherIndexes.add(idx)
      }
    })

    // Collect teacher names that were explicitly deleted from any desk (regardless of index)
    // ★削除記録を消す(下)より前に集める＝この再マージでは消した講師を必ず外す。呼び名(表示名/ID)の対応表(aliasesOf・上で定義)で比べる(2026-10-14)。
    const deletedTeacherNameSet = new Set<string>()
    nextDesks.forEach((desk) => {
      if (desk.manualTeacher && desk.teacherAssignmentSource === 'deleted' && desk.teacherAssignmentTeacherId) {
        for (const key of aliasesOf(desk.teacherAssignmentTeacherId)) deletedTeacherNameSet.add(key)
      }
    })
    const isDeletedTeacher = (managedDesk: DeskCell, idx: number) => {
      const ref = managedTeacherRef(managedDesk, idx)
      return [...aliasesOf(ref.teacher), ...(ref.teacherAssignmentTeacherId ? aliasesOf(ref.teacherAssignmentTeacherId) : [])].some((key) => deletedTeacherNameSet.has(key))
    }

    // Issue #76(緑が丘校・2026-10-15・INV-02 / INV-01 兄弟): 足場講師(scaffoldCandidateIndexes)の据え置き。
    // テンプレ(抑止後の管理セル)のこのコマに同じ講師の「講師だけの机」があり、そのコマの他の机(授業あり・手置き・出欠記録あり)に
    // 同じ講師が居らず、削除記録で消した講師でもなければ、**机番号に関係なく**今の机に残す(同じ講師は 1 机まで＝下の alreadyPresent と同じ単位)。
    // 以前は無条件に講師を消してから下の再付与ループで「同じ机番号の盤面の机に授業があれば消費済み」と判定していたため、
    // 並べ替え(上に詰めて／同席番)で足場講師の机が下へ動き、元の机番号に生徒のいる机が来ると、消した講師がどの机にも戻らず
    // 盤面から消えていた(削除は必要条件でなく、テンプレの講師だけの机が埋まった机より上にあるコマの並べ替えでも同じ)。
    // テンプレ追従は不変: テンプレからその講師が消えた机・丸ごと振替の日(strip 済み＝管理セルに講師だけの机が無い)は従来どおり消える。
    const scaffoldTeacherIdByName = new Map<string, string | undefined>()
    managedCell.desks.forEach((managedDesk, idx) => {
      if (managedDesk.lesson) return
      const name = managedDesk.teacher.trim()
      if (name && !scaffoldTeacherIdByName.has(name)) scaffoldTeacherIdByName.set(name, managedTeacherRef(managedDesk, idx).teacherAssignmentTeacherId)
    })
    const presentTeacherNames = new Set(nextDesks.filter((_desk, index) => !scaffoldCandidateIndexes.has(index)).map((desk) => desk.teacher.trim()).filter(Boolean))
    for (const index of scaffoldCandidateIndexes) {
      const desk = nextDesks[index]
      const name = desk.teacher.trim()
      const deleted = [...aliasesOf(name), ...(desk.teacherAssignmentTeacherId ? aliasesOf(desk.teacherAssignmentTeacherId) : [])].some((key) => deletedTeacherNameSet.has(key))
      if (scaffoldTeacherIdByName.has(name) && !presentTeacherNames.has(name) && !deleted) {
        desk.teacherAssignmentTeacherId = scaffoldTeacherIdByName.get(name) ?? desk.teacherAssignmentTeacherId
        presentTeacherNames.add(name)
        continue
      }
      desk.teacher = ''
      desk.teacherAssignmentTeacherId = undefined
    }

    // 削除記録の机を空き机へ戻す(オーナー決定 2026-10-14「削除記録は削除した講師だけに有効に」): 消した講師がそのコマのテンプレの**どこにも居ない**ときだけ
    // (canClearDeletedTeacherTombstone)。居る間は記録を残す＝消した講師を再付与しない唯一の記憶なので(消すと次の再マージで戻る・2026-07-10 の再発)。
    // 空いた机には下の配置が「先頭の空き机」の規則でテンプレの講師を置く(別の講師が入る)。授業・出欠記録のある机は触らない。
    const cellTemplateTeachers = managedCell.desks.map((managedDesk, idx) => managedTeacherRef(managedDesk, idx))
    nextDesks.forEach((desk) => {
      if (desk.lesson || hasRecordedStatusSlots(desk) || !isTemplateDiffTeacherTombstone(desk)) return
      if (!canClearDeletedTeacherTombstone(desk, cellTemplateTeachers, teacherAliases)) return
      desk.teacher = ''
      desk.manualTeacher = false
      desk.teacherAssignmentSource = undefined
      desk.teacherAssignmentSessionId = undefined
      desk.teacherAssignmentTeacherId = undefined
    })

    // テンプレの講師だけの机(足場)を空き机へ置く。下のループと、QR 講師の重複の 2 回目で机が空いたときの置き直し(regression-reviewer L-1・
    // 再マージ 1 回で不動点にする)の両方から呼ぶ。
    const placeManagedTeacherOnlyDesk = (managedDesk: DeskCell, mi: number) => {
      if (!managedDesk.teacher.trim()) return
      if (consumedManagedTeacherIndexes.has(mi)) return

      // Skip if this teacher is already present on any desk in the cell
      const alreadyPresent = nextDesks.some((desk) => desk.teacher === managedDesk.teacher)
      if (alreadyPresent) return

      // Skip if this teacher was explicitly deleted from any desk in the cell
      if (isDeletedTeacher(managedDesk, mi)) return

      // 2026-11-07（regression-reviewer M-1・spec-template-conflict-v2 §4-1 の講師欄版）: 「下段(手入力)の講師を採用する」で取り下げたテンプレの講師は空き机へも置かない。
      // 差分反映（applyRulesToDesk）と同じ isTemplateTeacherDeclinedAtDesk で判定する（片方だけだと保存直後の再マージで取り下げた講師が空き机に湧く＝INV-03）。
      // 記録の机は並び替え（§9-22 案 A）で机番号がずれることがあるので、そのコマのどの机の記録でも見る（同じ講師は 1 コマに 1 机＝INV-01）。
      if (nextDesks.some((desk) => isTemplateTeacherDeclinedAtDesk(desk, managedTeacherRef(managedDesk, mi), teacherAliases))) return

      // 出欠記録のある机は実績が入った机なので奪わない（hasRecordedStatusSlots の説明を参照・INV-01）。
      // 講師の休み（§2-4）の机は最後の候補（休みの記録は机に残るので消えないが、空き机を先に使い、休みのグレーを別の講師で隠さない）。
      const targetDesk = findManagedPlacementTargetDesk(nextDesks)

      if (!targetDesk) return

      targetDesk.teacher = managedDesk.teacher
      targetDesk.manualTeacher = false
      targetDesk.teacherAssignmentSource = undefined
      targetDesk.teacherAssignmentSessionId = undefined
      targetDesk.teacherAssignmentTeacherId = managedDesk.teacherAssignmentTeacherId
      targetDesk.lesson = undefined
    }

    for (let mi = 0; mi < managedCell.desks.length; mi++) {
      const managedDesk = managedCell.desks[mi]
      if (!managedDesk.lesson) {
        placeManagedTeacherOnlyDesk(managedDesk, mi)
        continue
      }

      if (preservedLessonIds.has(managedDesk.lesson.id)) continue

      // 同上: 出欠記録のある机はテンプレ授業の置き場にしない（記録だけ残して講師が入れ替わるため）。休みの机は最後の候補（同上）。
      const targetDesk = findManagedPlacementTargetDesk(nextDesks)

      if (!targetDesk) continue

      targetDesk.teacher = managedDesk.teacher
      targetDesk.manualTeacher = false
      targetDesk.teacherAssignmentSource = undefined
      targetDesk.teacherAssignmentSessionId = undefined
      targetDesk.teacherAssignmentTeacherId = managedDesk.teacherAssignmentTeacherId
      targetDesk.lesson = cloneDeskLesson(managedDesk.lesson)
    }

    // QR 講師の重複の 2 回目(配置ループで置かれた管理授業の講師も見る。上の定義を参照)。机が空いたら足場講師の置き直しをもう一度回す
    // (regression-reviewer L-1: 回さないと 2 回目の再マージで初めて足場が入り、1 回で不動点にならない)。
    if (dropQrTeachersSupersededByTemplate() > 0) {
      managedCell.desks.forEach((managedDesk, mi) => { if (!managedDesk.lesson) placeManagedTeacherOnlyDesk(managedDesk, mi) })
    }

    return {
      ...cell,
      isOpenDay: managedCell.isOpenDay,
      desks: nextDesks,
    }
  })
}

// 再マージ（mergeManagedWeek）がテンプレの授業・講師だけの机を置く空き机。授業・手置き・出欠記録のある机は使わない（従来どおり）。
// 講師が空の机を先に、講師の休み（teacherRest・§2-4）の机は最後に回す（机数が足りないときだけ使う＝テンプレの授業を落とさない。休みの記録は残る）。
// 休みの無い盤面（フラグ OFF の教室を含む）では従来の 2 段の探し方と同じ結果になる。
function findManagedPlacementTargetDesk(desks: DeskCell[]): DeskCell | undefined {
  const free = (desk: DeskCell) => !desk.lesson && !desk.manualTeacher && !hasRecordedStatusSlots(desk)
  return desks.find((desk) => free(desk) && !desk.teacher && !hasDeskTeacherRest(desk))
    ?? desks.find((desk) => free(desk) && !hasDeskTeacherRest(desk))
    ?? desks.find((desk) => free(desk))
}
