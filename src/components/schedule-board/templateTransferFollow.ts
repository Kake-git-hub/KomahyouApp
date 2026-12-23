// テンプレの生徒の増減を、丸ごと振替・休日の振替に追従させる純関数（spec-template-behavior §H Q40・Issue #75 段 2・オーナー確定 2026-10-14）。
//
// 1. 根拠を失った振替（外した生徒）: 振替元（makeupSourceDate）が反映日以降で、新テンプレ（抑止前）がその日（日単位）にその生徒×科目の通常授業を持たず、
//    在庫の正本（collectMakeupOriginDatesByKey＝台帳・振替の休みの記録・テンプレ行×休日の自動発生・保留の下段）もその日の origin を持たない振替は、
//    保存で机から外す。振替元の移動元記録（moved）も消す。在庫台帳は触らない（発生も消化も消えるので残数は動かない・INV-06）。
//    手動追加・出欠記録付き・保留の下段・管理生徒 ID の無い振替は触らない（オーナー確定 I・監査 M-B）。
// 2. 丸ごと振替した日に足した生徒: Q35 が「置かなかった」テンプレの生徒のうち、その日が振替元（移動元記録がある）なら、振替先の同じ時限・
//    同じ机番号の空いた席へ振替として置く（丸ごと振替と同じ形・在庫中立）。置けなければ未消化（振替元が休日なら自動発生に任せ、
//    休日でなければ台帳に origin を 1 件積む＝INV-06 の唯一の例外・オーナー確定 H）。どちらも Q35-8 の希望回数 −1 は積まない。
//
// このファイルは純関数だけ。巨大コンポーネントの関数（prepareStudentForMove・buildMovedSourceStatusEntry）は引数で受ける（循環 import を避ける）。

import type { ClassroomSettings } from '../../types/appState'
import type { RegularLessonRow } from '../basic-data/regularLessonModel'
import type { DeskCell, SlotCell, StudentEntry, StudentStatusEntry } from './types'
import { resolveMovedTemplateLessonSubjectFromId, studentHasManualMark, studentSubjectKey, type TemplateDiffTemplateCell } from './templateDiffApply'
import { resolveDayOfWeekFromDateKey, type TemplateDiffSlotFilter } from './templateDefinitionDiff'
import { buildMakeupStockKey, isClosedDate, originTokenDateKey, parseOriginSlotNumberFromLabel, type ManualMakeupOrigin } from './makeupStock'
import { buildTemplatePendingDeskKey, isTemplatePendingLowerEmpty, placeIntoPendingLower, type TemplatePendingDeskMap } from './templatePendingDesks'
import { isWholeDayPairExpandedStudent } from './wholeDayTransferPair'
import { clearNoCompanionRelease, isNoCompanionActive, isSeatClosedByNoCompanion, wouldPlacementBreakNoCompanion } from './noCompanion'

type StudentPair = [StudentEntry | null, StudentEntry | null]
type StatusPair = [StudentStatusEntry | null, StudentStatusEntry | null]

function liveStudentsOf(desk: DeskCell): StudentEntry[] {
  const slots: Array<StudentEntry | null> = desk.lesson?.studentSlots ?? [null, null]
  return slots.filter((student): student is StudentEntry => student != null)
}

/**
 * そのコマに同じ生徒が居るか（INV-12・regression-reviewer 2026-10-26 L-1）: 上段の生きている生徒に加え、**保留の下段の生徒**も見る
 * （下段は配置ではないが、上段へ同じ生徒を置くと解決で 2 か所になる）。Q40-2 の 'duplicate' と Q40-9 の両方がこれを使う。
 */
function isStudentPresentInCell(cell: SlotCell, pendingDesks: TemplatePendingDeskMap, identity: string) {
  return cell.desks.some((desk) => liveStudentsOf(desk).some((student) => studentIdentity(student) === identity)
    || (pendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower.lesson?.studentSlots ?? []).some((student) => student != null && studentIdentity(student) === identity))
}

function dateSlotKey(dateKey: string, slotNumber: number) {
  return `${dateKey}_${slotNumber}`
}

/** 生徒の同一性（INV-12 の二重配置判定＝科目を問わず同じ生徒）。 */
function studentIdentity(student: Pick<StudentEntry, 'managedStudentId' | 'name'>) {
  return student.managedStudentId ?? student.name
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 根拠を失った振替
// ─────────────────────────────────────────────────────────────────────────────

export type OrphanedMakeupRemoval = {
  cellId: string
  /** 振替が置かれていたコマの日付（確認の画面の「振替先 M/D」用・2026-10-21）。 */
  targetDateKey: string
  deskId: string
  seatIndex: number
  student: StudentEntry
  sourceDateKey: string
  /** 振替元の時限（ラベルから取れないときは null）。範囲の判定にだけ使う（根拠は日単位で見る・Q40-1）。 */
  sourceSlotNumber: number | null
  /** 決定記録 48（2026-10-25）: 保留の下段に居る振替（Q40-2 の満席で下段へ置いたもの）。下段から外す。 */
  inLower?: boolean
}

export type MakeupOriginLedger = Record<string, ManualMakeupOrigin[]>

/** Q40-2 が台帳へ積む未消化 origin の印（理由ラベル）。外した生徒の分を保存が取り下げる（M-2）ときの判別に使う。 */
export const TEMPLATE_TRANSFER_STOCK_REASON = 'テンプレ保存（丸ごと振替で置けなかった分）'

export type TemplateTransferLedgerRemoval = {
  stockKey: string
  dateKey: string
  /** 積んだときの時限（Q40-2 は必ず時限つきで積む）。理由ラベルと合わせて同じ形の 1 件だけを外す。 */
  slotNumber: number
}

// Q40-2-4: テンプレ保存が積む未消化 origin（丸ごと振替で置けなかった分）。理由ラベルを付けて積む（取り下げ M-2 の判別用・在庫パネルの理由表示にも出る）。
// 時限は丸ごと振替の振替元のコマが分かっているので必ず付ける（removeTemplateTransferMakeupOrigin が同じ形で外す）。
export function appendTemplateTransferMakeupOrigin(originMap: MakeupOriginLedger, key: string, originDate: string, slotNumber: number): MakeupOriginLedger {
  const nextOrigin: ManualMakeupOrigin = { dateKey: originDate, slotNumber, reasonLabel: TEMPLATE_TRANSFER_STOCK_REASON }
  return {
    ...originMap,
    [key]: [...(originMap[key] ?? []), nextOrigin].sort((left, right) => left.dateKey.localeCompare(right.dateKey)),
  }
}

// Q40-2 M-2: テンプレ保存が積んだ印つき origin を 1 件だけ取り下げる。**理由ラベルまで同じ origin だけ**を外す（日付×時限が同じ手積みの origin が先頭に居ても
// それを外さない＝何も変えない保存〔全コマ〕を重ねても手積みの分が減らない）。無ければ台帳は参照ごとそのまま。
export function removeTemplateTransferMakeupOrigin(originMap: MakeupOriginLedger, key: string, originDate: string, slotNumber: number): MakeupOriginLedger {
  const currentDates = originMap[key] ?? []
  const targetIndex = currentDates.findIndex((entry) => entry.dateKey === originDate && entry.slotNumber === slotNumber && entry.reasonLabel === TEMPLATE_TRANSFER_STOCK_REASON)
  if (targetIndex < 0) return originMap
  const nextDates = currentDates.filter((_, index) => index !== targetIndex)
  if (nextDates.length === 0) {
    const { [key]: _removed, ...rest } = originMap
    return rest
  }
  return { ...originMap, [key]: nextDates }
}

/**
 * 振替元の**日**が「テンプレで変えたコマ」の範囲に入るか（その曜日のどれかの時限が範囲なら入る・日単位）。
 * 2026-10-21 改定（テスト教室 tp-51）: 以前は振替元の時限が分かるときだけ曜日×時限で判定していたが、根拠 (a)(b) は日単位なので範囲も日単位に揃える。
 * 時限で絞ると「時限を変える → 科目を変える」の 2 回目の保存（変えたコマ＝新しい時限だけ）で、旧時限を振替元に持つ旧科目の振替が範囲の外に
 * なり、根拠が無いのに消えず、後日の無関係な保存（同じ曜日の旧時限を触る保存）で初めて消えていた（確認文にも「消します」が出ない）。
 */
function isSourceInScope(sourceDateKey: string, _sourceSlotNumber: number | null, filter: TemplateDiffSlotFilter | null | undefined) {
  if (!filter) return true
  if (filter.fullBeforeDate && sourceDateKey < filter.fullBeforeDate) return true
  if (filter.fullDates?.has(sourceDateKey)) return true
  const dayOfWeek = resolveDayOfWeekFromDateKey(sourceDateKey)
  for (const key of filter.slotKeys) if (key.startsWith(`${dayOfWeek}__`)) return true
  return false
}

export type OrphanedMakeupCollection = {
  removals: OrphanedMakeupRemoval[]
  /** Q40-2 が積んだ未消化 origin のうち、その生徒×科目がその曜日のテンプレから外れたもの（保存が取り下げる・M-2）。 */
  ledgerRemovals: TemplateTransferLedgerRemoval[]
}

/**
 * 根拠を失った振替を集める（Q40-1）。対象は上段の生きている振替で、管理生徒 ID を持つものだけ（保留の下段・出欠記録・手動追加・名前だけの振替は見ない）。
 * 根拠は**日単位・生徒×科目**で見る（在庫の消化が同じ日付へフォールバックする `consumeOriginDates` と揃える〔決定記録 58 以降、移送で置かれた振替は時限が明示的に食い違う台帳・欠席の origin を食わないが、根拠の判定は日単位のまま＝消さない側に倒す〕。時限だけ変えたテンプレで振替を消さない＝監査 H-1/H-3）:
 *   (a) 新テンプレがその日（同じ曜日）にその生徒×科目の通常授業を持つ（管理セルの raw か、テンプレ行〔休日のコマは管理セルが空になるので行でも見る〕）
 *   (b) 在庫の正本がその生徒×科目の**その日の有効な origin** を持つ（台帳の origin〔通常授業の休みはここに積まれる〕・振替の休みの記録から立つ origin〔振替元の日〕・
 *       テンプレ行×休日の自動発生・保留の下段の記録。`collectMakeupOriginDatesByKey` を取り下げ後の台帳と保存後の盤面で呼ぶ＝判定を在庫と分けない・監査 H-2/H-A）
 */
export function collectOrphanedMakeups(params: {
  weeks: SlotCell[][]
  /** 新テンプレの管理セル（抑止前の raw を見る）。休日のコマは空になるので、根拠 (a) はテンプレ行（regularLessons）でも見る。 */
  templateCells: readonly TemplateDiffTemplateCell[]
  /** 新テンプレの通常授業の行（曜日×時限×生徒 ID×表示科目）。休日設定した日でも「テンプレがその生徒を持つ」を判定するための正本。 */
  regularLessons: readonly RegularLessonRow[]
  /** 保存前の在庫台帳（M-2 の取り下げ対象を探す）。 */
  manualMakeupAdjustments: MakeupOriginLedger
  /** 取り下げ後の台帳を渡すと、生徒×科目（`${管理生徒 ID}__${科目}`）ごとの有効な origin トークンを返す（呼び出し側が在庫の正本 collectMakeupOriginDatesByKey を配線する）。 */
  resolveLedgerOriginDates: (ledgerAfterRemovals: MakeupOriginLedger) => Record<string, string[]>
  effectiveStartDate: string
  slotFilter?: TemplateDiffSlotFilter | null
  /** 決定記録 48（2026-10-25）: 保留の下段の振替も走査する（Q40-2 の満席で下段へ置いた振替が足す→外すで孤児として残らないように・regression-reviewer M-2）。 */
  pendingDesks?: TemplatePendingDeskMap | null
}): OrphanedMakeupCollection {
  const rowKeysByDay = new Map<number, Set<string>>()
  for (const row of params.regularLessons) {
    for (const [studentId, subject] of [[row.student1Id, row.subject1], [row.student2Id, row.subject2]] as const) {
      if (!studentId) continue
      rowKeysByDay.set(row.dayOfWeek, (rowKeysByDay.get(row.dayOfWeek) ?? new Set<string>()).add(`${studentId}__${subject}`))
    }
  }
  const templateByDate = new Map<string, Set<string>>()
  for (const entry of params.templateCells) {
    const raw = entry.raw
    const byDate = templateByDate.get(raw.dateKey) ?? new Set<string>()
    for (const desk of raw.desks) for (const student of liveStudentsOf(desk)) byDate.add(studentSubjectKey(student))
    templateByDate.set(raw.dateKey, byDate)
  }

  // M-2: Q40-2 が積んだ未消化 origin は、その生徒×科目がその曜日のテンプレから外れたら取り下げる（足す→外す、で台帳が元に戻る）。
  // 根拠 (b) は**取り下げ後の台帳**で引く（取り下げる origin を根拠に数えると、根拠の無い振替が次の保存まで残る＝監査 M-A）。
  const ledgerRemovals: TemplateTransferLedgerRemoval[] = []
  let ledgerAfterRemovals = params.manualMakeupAdjustments
  for (const [stockKey, origins] of Object.entries(params.manualMakeupAdjustments)) {
    const separator = stockKey.lastIndexOf('__')
    if (separator < 0) continue
    const studentId = stockKey.slice(0, separator)
    const subject = stockKey.slice(separator + 2)
    for (const origin of origins) {
      if (origin.reasonLabel !== TEMPLATE_TRANSFER_STOCK_REASON || origin.slotNumber == null || origin.dateKey < params.effectiveStartDate) continue
      if (!isSourceInScope(origin.dateKey, origin.slotNumber, params.slotFilter)) continue
      if (rowKeysByDay.get(resolveDayOfWeekFromDateKey(origin.dateKey))?.has(`${studentId}__${subject}`)) continue
      ledgerRemovals.push({ stockKey, dateKey: origin.dateKey, slotNumber: origin.slotNumber })
      ledgerAfterRemovals = removeTemplateTransferMakeupOrigin(ledgerAfterRemovals, stockKey, origin.dateKey, origin.slotNumber)
    }
  }
  const originDatesByKey = params.resolveLedgerOriginDates(ledgerAfterRemovals)

  const templateHasSubject = (student: StudentEntry, subject: string, dateKey: string) => {
    if (templateByDate.get(dateKey)?.has(studentSubjectKey({ ...student, subject: subject as StudentEntry['subject'] }))) return true
    return Boolean(rowKeysByDay.get(resolveDayOfWeekFromDateKey(dateKey))?.has(`${student.managedStudentId}__${subject}`))
  }
  // 2026-11-07（INV-12 / INV-02 / INV-03・spec-template-conflict-v2 §4-1-2）: 「編集」で科目を変えた（数→国）テンプレの授業を別の日へ動かした振替は、
  //   振替元の日のテンプレの授業（数）そのもの。科目（国）だけで突き合わせると根拠が無いと見なされ、テンプレ保存のたびに振替が外れ、
  //   振替元の日の抑止キー（国）も外れて元の机にテンプレの授業（数）が戻っていた（再マージは振替を残す＝保存と答えが割れる）。授業 ID のテンプレの科目でも根拠を引く。
  const templateHas = (student: StudentEntry, dateKey: string) => {
    if (templateHasSubject(student, student.subject, dateKey)) return true
    const movedTemplateSubject = resolveMovedTemplateLessonSubjectFromId(student)
    return Boolean(movedTemplateSubject && movedTemplateSubject !== student.subject && student.makeupSourceDate === dateKey && templateHasSubject(student, movedTemplateSubject, dateKey))
  }
  const ledgerHas = (student: StudentEntry, dateKey: string) => (originDatesByKey[buildMakeupStockKey(student.managedStudentId ?? student.name, student.subject)] ?? []).some((token) => originTokenDateKey(token) === dateKey)
  const hasBasis = (student: StudentEntry, dateKey: string) => templateHas(student, dateKey) || ledgerHas(student, dateKey)

  const removals: OrphanedMakeupRemoval[] = []
  const scan = (cell: SlotCell, deskId: string, slots: readonly (StudentEntry | null)[] | undefined, inLower: boolean) => {
    slots?.forEach((student, seatIndex) => {
      if (!student || student.lessonType !== 'makeup' || student.manualAdded || !student.makeupSourceDate) return
      // 段 4（spec-template-conflict-v2 §3）: 丸ごと振替の付け替えで展開した授業はテンプレ（D のテンプレから毎回展開し直す）。孤児の判定に入れない
      // （テンプレから外れた生徒は展開し直しで消える。ここで外すと「振替を外した」の理由の行が誤って出る）。
      if (isWholeDayPairExpandedStudent(student)) return
      // 管理生徒 ID の無い振替（名前だけ・旧データ）はテンプレの生徒と突き合わせられないので触らない（消さない側に倒す・監査 M-B）。
      if (!student.managedStudentId) return
      const sourceDateKey = student.makeupSourceDate
      if (sourceDateKey < params.effectiveStartDate) return
      const sourceSlotNumber = parseOriginSlotNumberFromLabel(student.makeupSourceLabel) ?? null
      if (!isSourceInScope(sourceDateKey, sourceSlotNumber, params.slotFilter)) return
      if (hasBasis(student, sourceDateKey)) return
      removals.push({ cellId: cell.id, targetDateKey: cell.dateKey, deskId, seatIndex, student, sourceDateKey, sourceSlotNumber, ...(inLower ? { inLower: true } : {}) })
    })
  }
  for (const week of params.weeks) for (const cell of week) {
    if (cell.dateKey < params.effectiveStartDate) continue
    for (const desk of cell.desks) {
      scan(cell, desk.id, desk.lesson?.studentSlots, false)
      // 決定記録 48: 下段の振替（Q40-2 の満席で置いたもの・テンプレ保存の保留の下段の振替）も同じ根拠で見る。
      const lower = params.pendingDesks?.[buildTemplatePendingDeskKey(cell.id, desk.id)]?.lower
      if (lower?.lesson) scan(cell, desk.id, lower.lesson.studentSlots, true)
    }
  }
  return { removals, ledgerRemovals }
}

/** 根拠を失った振替を机から外し、振替元の移動元記録（moved・その日のその生徒×科目）も消す。触ったセルの ID を返す（保存直後の再マージの重ね合わせに渡す）。 */
export function removeOrphanedMakeups(weeks: SlotCell[][], removals: readonly OrphanedMakeupRemoval[], pendingDesks: TemplatePendingDeskMap = {}): { weeks: SlotCell[][]; removedMovedRecords: number; touchedCellIds: Set<string>; nextPendingDesks: TemplatePendingDeskMap } {
  if (removals.length === 0) return { weeks, removedMovedRecords: 0, touchedCellIds: new Set(), nextPendingDesks: pendingDesks }
  const byDesk = new Map<string, OrphanedMakeupRemoval[]>()
  for (const removal of removals) {
    if (removal.inLower) continue
    const key = `${removal.cellId}__${removal.deskId}`
    byDesk.set(key, [...(byDesk.get(key) ?? []), removal])
  }
  // 決定記録 48: 下段の振替は保留マップから外す。下段が空になれば保留のキーごと消す（上段はそのまま＝合流の計算は要らない）。
  let nextPendingDesks = pendingDesks
  for (const removal of removals) {
    if (!removal.inLower) continue
    const key = buildTemplatePendingDeskKey(removal.cellId, removal.deskId)
    const entry = nextPendingDesks[key]
    if (!entry?.lower.lesson) continue
    const slots = [...entry.lower.lesson.studentSlots] as StudentPair
    slots[removal.seatIndex] = null
    const lower = { ...entry.lower, lesson: { ...entry.lower.lesson, studentSlots: slots } }
    if (!slots.some(Boolean)) delete (lower as { lesson?: unknown }).lesson
    nextPendingDesks = { ...nextPendingDesks }
    if (isTemplatePendingLowerEmpty(lower)) delete nextPendingDesks[key]
    else nextPendingDesks[key] = { ...entry, lower }
  }
  // 振替元の移動元記録: 日 × 生徒×科目（根拠と同じく日単位。時限だけ変えた写しを残さない）
  const movedTargets = new Map<string, Set<string>>()
  for (const removal of removals) {
    movedTargets.set(removal.sourceDateKey, (movedTargets.get(removal.sourceDateKey) ?? new Set<string>()).add(studentSubjectKey(removal.student)))
  }
  const touchedCellIds = new Set<string>()
  let removedMovedRecords = 0
  // 変化の無い週は配列ごと同じ参照で返す（反映日より前だけの週は参照ごと不変＝INV-10・監査 L-A）。
  const nextWeeks = weeks.map((week) => {
    const nextWeek = week.map((cell) => {
      const movedKeys = movedTargets.get(cell.dateKey) ?? new Set<string>()
      let changed = false
      const desks = cell.desks.map((desk) => {
        let next = desk
        const deskRemovals = byDesk.get(`${cell.id}__${desk.id}`)
        if (deskRemovals && next.lesson) {
          const slots = [...next.lesson.studentSlots] as StudentPair
          for (const removal of deskRemovals) slots[removal.seatIndex] = null
          next = { ...next }
          if (slots.some(Boolean)) next.lesson = { ...next.lesson!, studentSlots: slots }
          else delete next.lesson
          changed = true
        }
        if (movedKeys.size > 0 && next.statusSlots?.some((entry) => entry && entry.status === 'moved' && movedKeys.has(studentSubjectKey(entry)))) {
          const statusSlots = next.statusSlots.map((entry) => (entry && entry.status === 'moved' && movedKeys.has(studentSubjectKey(entry)) ? (removedMovedRecords += 1, null) : entry)) as StatusPair
          next = { ...next }
          if (statusSlots.some(Boolean)) next.statusSlots = statusSlots
          else delete next.statusSlots
          changed = true
        }
        return next
      })
      if (!changed) return cell
      touchedCellIds.add(cell.id)
      return { ...cell, desks }
    })
    return nextWeek.some((cell, index) => cell !== week[index]) ? nextWeek : week
  })
  return { weeks: nextWeeks, removedMovedRecords, touchedCellIds, nextPendingDesks }
}

/**
 * Q40-1 で外した振替の、振替元の日の**生徒×科目の抑止キー**（時限は問わない＝根拠・移動元記録の消去と同じ日単位）。保存がこのキーを抑止から取り除く。
 * 2026-10-27（確認リスト tp-51 の兄弟監査・保存則の監査が「無言の消失」として検出）: 抑止キーは「その日のテンプレの授業は丸ごと振替（や D&D）で別の日へ
 * 移した」という処分の印で、Q40-1 はその移した先の振替を消す。キーだけ残すと、後で同じ生徒×科目をその曜日のテンプレへ戻したとき（科目 数→英→数 の往復・
 * 外す→戻す）に、キーが Q35 の「置かなかった生徒」も通常授業も止め、精算済みの説明（消した振替）も無い＝置かず・未消化にせず・−1 もせずに消えていた。
 * 外すキーは新テンプレがその日に持たない生徒×科目のもの（Q40-1 の根拠 (a) が日単位）なので、この保存の盤面には効かない（再マージの不動点は変わらない）。
 * 日単位抑止（TEMPLATE_TEACHER__DAY__）は生徒×科目の形でないので触らない（丸ごと振替の日の印はそのまま）。
 */
export function collectOrphanedMakeupSuppressionKeys(removals: readonly OrphanedMakeupRemoval[], suppressed: readonly string[]): string[] {
  if (removals.length === 0) return []
  // 「編集」で科目を変えた振替は、振替元の日に授業 ID のテンプレの科目のキーも積んでいる（resolveSuppressedRegularLessonOccurrenceKeys・2026-11-07）。
  // 外した振替のその科目のキーも外す（残すと、その生徒×科目をその曜日へ戻す保存で授業が置かれず消える＝下の tp-51 と同じ穴）。
  const prefixes = new Set(removals.flatMap((removal) => {
    const subjects = [removal.student.subject as string]
    const movedTemplateSubject = resolveMovedTemplateLessonSubjectFromId(removal.student)
    if (movedTemplateSubject && movedTemplateSubject !== removal.student.subject && removal.student.makeupSourceDate === removal.sourceDateKey) subjects.push(movedTemplateSubject)
    return subjects.map((subject) => `${studentSubjectKey({ ...removal.student, subject: subject as StudentEntry['subject'] })}__${removal.sourceDateKey}__`)
  }))
  return suppressed.filter((key) => {
    for (const prefix of prefixes) if (key.startsWith(prefix) && /^\d+$/u.test(key.slice(prefix.length))) return true
    return false
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. 丸ごと振替した日に足した生徒
// ─────────────────────────────────────────────────────────────────────────────

/** Q35 の手順 0 で「丸ごと振替した日なので置かなかった」テンプレの生徒（テンプレの机番号・席つき）。 */
export type WholeDayTransferSkippedStudent = {
  student: StudentEntry
  dateKey: string
  slotNumber: number
  /** テンプレの机の位置（0 始まり）。 */
  deskIndex: number
  /** テンプレの席（0=生徒 1・1=生徒 2）。 */
  seatIndex: number
}

export type WholeDayTransferPlacement = {
  student: StudentEntry
  sourceDateKey: string
  sourceSlotNumber: number
  targetDateKey: string
  targetCellId: string
  deskId: string
  seatIndex: number
  /** 同じ机番号の机に置けず、同じコマの別の机（保留でなく空席。講師の有無は問わない）へ置いた（Q40-2 改定・オーナー確定 2026-10-21 L-5 (a)）。 */
  fallbackDesk: boolean
  /** 置いた机に講師が居ない（講師が付くまで講師日程表には出ない。確認の画面の理由に出す・オーナー指示 2026-10-21）。 */
  teacherless: boolean
}

export type WholeDayTransferStocked = {
  student: StudentEntry
  sourceDateKey: string
  sourceSlotNumber: number
  /** true ＝ 台帳に origin を 1 件積む（振替元が休日でない）。false ＝ 休日・定休日なので自動の不足 origin に任せる。 */
  ledger: boolean
  /**
   * no-seat ＝ 振替先のコマが満席（どの机にも空席が無い。保留の机は数えない）。duplicate ＝ 同じコマに同じ生徒が生きている。no-target-cell ＝ 振替先のコマが無い。
   * （2026-10-21 オーナー指示: 講師のいない机にも置き、未消化にするのは満席のときだけ。no-teacher / pending-desk は使わなくなった＝互換のため型に残す）
   */
  reason: 'no-seat' | 'no-teacher' | 'pending-desk' | 'duplicate' | 'no-target-cell'
}

/** 精算済みとして触らなかった生徒（確認の画面に理由を出すため・2026-10-21）。 */
export type WholeDayTransferSettled = { student: StudentEntry; sourceDateKey: string; sourceSlotNumber: number }

/**
 * 決定記録 48（2026-10-25・(b)-1）: 振替先のコマが満席で、同じ机番号の机の**下段（保留・緑）**へ振替として置いた生徒。
 * 旧「満席なら未消化（台帳に origin 1 件＝INV-06 の唯一の例外）」を置き換える。在庫中立（下段の振替も消化に数える＝INV-06 の 3 本目の走査）。
 * 上段の席が空けば Q28 で自動で 1 行に戻る。既知の限界 L-5（台帳に積んでも残数が増えない消失）はこれで閉じる。
 */
export type WholeDayTransferPendingPlacement = {
  student: StudentEntry
  sourceDateKey: string
  sourceSlotNumber: number
  targetDateKey: string
  targetCellId: string
  /** 下段を持つ机（同じ机番号。埋まっていれば次の机）。 */
  deskId: string
  deskIndex: number
  /** 下段の席（displaced の形では、下段へ残した手入力の生徒の席＝上段の振替を置いた席）。 */
  seatIndex: number
  /** 同じ机番号の下段が埋まっていて次の机の下段へ置いた（lower の形だけ）。 */
  fallbackDesk: boolean
  /**
   * オーナー決定 2026-11-01（テスト教室 6/29 4限 席14・「上段＝テンプレ／下段＝手入力の関係を保つ」）:
   *  - displaced … 席に居た手入力の生徒（Q22 の印）を同じ机・同じ席の下段（保留）へ残し、その席（上段）へテンプレの生徒の振替を置いた。
   *  - lower     … 従来の形。振替そのものを下段へ置いた（席の生徒が振替先の日のテンプレの通常生徒＝手入力でない、または机が既に保留のとき）。
   */
  shape: 'displaced' | 'lower'
  /** displaced の形で下段へ残した手入力の生徒。 */
  displacedStudent?: StudentEntry
}

export type WholeDayTransferFollowPlan = {
  weeks: SlotCell[][]
  placed: WholeDayTransferPlacement[]
  stocked: WholeDayTransferStocked[]
  settled: WholeDayTransferSettled[]
  /** 決定記録 48: 満席のため同じ机番号の下段（保留）へ置いた生徒。 */
  pendingPlaced: WholeDayTransferPendingPlacement[]
  /** 下段へ置いた結果の保留マップ（変化が無ければ入力と同じ参照）。入口が nextPendingDesks へ合流させる。 */
  nextPendingDesks: TemplatePendingDeskMap
  /** 希望回数 −1 から外す生徒（`${生徒×科目}__${日付}`）。置いた／未消化にした生徒。 */
  handledKeys: Set<string>
  /** 置いた／未消化にした件数（確認文の「置かず振替を優先 k 名」から引く数。同じ生徒が同じ日に 2 回スキップされても件数で数える・L-1）。 */
  handledCount: number
  touchedCellIds: Set<string>
}

export function buildWholeDayTransferHandledKey(student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'subject'>, dateKey: string) {
  return `${studentSubjectKey(student)}__${dateKey}`
}

/** 振替元の日の移動元記録から振替先（日付・時限）を引く。同じ時限の記録を優先し、無ければその日のどれかの記録（時限は同じと見なす）。 */
export function resolveWholeDayTransferDestination(weeks: SlotCell[][], sourceDateKey: string, sourceSlotNumber: number): { dateKey: string; slotNumber: number } | null {
  let fallback: { dateKey: string; slotNumber: number } | null = null
  for (const week of weeks) for (const cell of week) {
    if (cell.dateKey !== sourceDateKey) continue
    for (const desk of cell.desks) for (const entry of desk.statusSlots ?? []) {
      if (!entry || entry.status !== 'moved' || !entry.moveDestinationDateKey) continue
      if (cell.slotNumber === sourceSlotNumber) return { dateKey: entry.moveDestinationDateKey, slotNumber: entry.moveDestinationSlotNumber ?? sourceSlotNumber }
      if (!fallback) fallback = { dateKey: entry.moveDestinationDateKey, slotNumber: sourceSlotNumber }
    }
  }
  return fallback
}

// 授業も記録も無い席（移動元の記録「休) → 先」の置き場・L-3）。同席不可の閉じた席も記録は置ける（記録は席に居る人に数えない・wave D-3）。
function isSeatFree(desk: DeskCell, seatIndex: number) {
  return !desk.lesson?.studentSlots[seatIndex] && !desk.statusSlots?.[seatIndex]
}

// 生徒の置き場（振替の追従・時限の追従）。同席不可（spec-template-conflict-v2 §11）: 隣の生徒の印で閉じた席は空きと数えない。
function isStudentSeatFree(desk: DeskCell, seatIndex: number) {
  return isSeatFree(desk, seatIndex) && !isSeatClosedByNoCompanion(desk, seatIndex)
}

/**
 * 科目変更の置き場の手がかり（確認リスト tp-51・2026-10-27 オーナー報告「同じコマ内で科目を変えると、丸ごと振替した日のコマでその生徒がいなくなる」）。
 * 同じ保存で Q40-1 が外した旧科目の振替（上段）と、振替元の日に残っていた旧科目の移動元記録の**盤面上の机と席**。
 * Q40-2 は新科目を「テンプレの机番号」の机へ置くが、丸ごと振替の 1 対 1 の写像は**盤面の机番号**（振替元の机 i → 振替先の机 i）で、
 * 盤面の机の並びはテンプレの机番号とずれうる（手置き講師・Q41-13 のずらし・同じコマ内の D&D・再マージの講師机の置き直し など）。ずれていると
 * 新科目の振替が別の講師の机へ入り（その机が満席なら次の机・下段）、元の日の「休)」も別の机に付くか付かず、室長からは「移した先の机から生徒が消えた」と見える。
 * 同じ生徒×振替元の日×時限で旧科目を外した席があれば、新科目はまずその席へ置く（＝科目だけ差し替わる。外す＋足すの「足す」を外した場所へ）。
 */
export type ReplacedTransferSeat = {
  /** 生徒の同一性（studentIdentity）。科目は問わない（旧科目と新科目は別の生徒×科目）。 */
  identity: string
  sourceDateKey: string
  /** 外した振替の振替元の時限（ラベルから取れないときは null＝日付と振替先のコマで突き合わせる）。 */
  sourceSlotNumber: number | null
  targetCellId: string
  targetDeskId: string
  targetSeatIndex: number
  /** 振替元の日に残っていた旧科目の移動元記録の位置（見つからなければ無し＝テンプレの机番号へ記録する従来の形）。 */
  source?: { cellId: string; deskId: string; seatIndex: number }
}

/** Q40-1 で外す旧科目の振替から、科目変更の置き場の手がかりを集める（外す**前**の盤面を渡す）。保留の下段の振替は対象外（下段は Q42 の机番号で置き直す）。 */
export function collectReplacedTransferSeats(weeks: SlotCell[][], removals: readonly OrphanedMakeupRemoval[]): ReplacedTransferSeat[] {
  const result: ReplacedTransferSeat[] = []
  const usedSources = new Set<string>()
  for (const removal of removals) {
    if (removal.inLower) continue
    const subjectKey = studentSubjectKey(removal.student)
    let source: ReplacedTransferSeat['source']
    for (const week of weeks) {
      for (const cell of week) {
        if (cell.dateKey !== removal.sourceDateKey) continue
        if (removal.sourceSlotNumber != null && cell.slotNumber !== removal.sourceSlotNumber) continue
        cell.desks.forEach((desk) => {
          if (source) return
          desk.statusSlots?.forEach((entry, seatIndex) => {
            if (source || !entry || entry.status !== 'moved' || studentSubjectKey(entry) !== subjectKey) return
            if (entry.moveDestinationDateKey && entry.moveDestinationDateKey !== removal.targetDateKey) return
            const key = `${cell.id}__${desk.id}__${seatIndex}`
            if (usedSources.has(key)) return
            usedSources.add(key)
            source = { cellId: cell.id, deskId: desk.id, seatIndex }
          })
        })
        if (source) break
      }
      if (source) break
    }
    result.push({ identity: studentIdentity(removal.student), sourceDateKey: removal.sourceDateKey, sourceSlotNumber: removal.sourceSlotNumber, targetCellId: removal.cellId, targetDeskId: removal.deskId, targetSeatIndex: removal.seatIndex, ...(source ? { source } : {}) })
  }
  return result
}

/**
 * Q40-2: 丸ごと振替した日（振替元）に足した生徒を振替先へ置く計画。置けない生徒は未消化（休日なら自動・休日でなければ台帳へ）。
 */
export function planWholeDayTransferPlacements(params: {
  weeks: SlotCell[][]
  skipped: readonly WholeDayTransferSkippedStudent[]
  pendingDesks: TemplatePendingDeskMap
  classroomSettings: ClassroomSettings
  /** 反映日。振替先が反映日より前（後ろ向きの丸ごと振替）なら触らない（INV-10・監査 H-4）。 */
  effectiveStartDate: string
  /**
   * 精算済みの生徒（権威関数 resolveWholeDayTransferSettlement が決めた集合。skipped と同じ要素参照）。触らない（置かず・未消化にせず・−1 もしない＝Q35-8 と同じ判定・2026-10-21）。
   * 省略不可（省略できると全員を置こうとして再保存で二重になる）。
   */
  settled: ReadonlySet<WholeDayTransferSkippedStudent>
  prepareStudentForMove: (student: StudentEntry, sourceDateKey: string, sourceSlotNumber: number, targetDateKey: string) => StudentEntry
  buildMovedSourceStatusEntry: (params: { student: StudentEntry; sourceCell: SlotCell; sourceDesk: DeskCell; destinationDateKey: string; destinationSlotNumber: number }) => StudentStatusEntry
  /** 下段を作る日時（ISO・保存の createdAt）。省略時は現在時刻。 */
  createdAt?: string
  /**
   * 科目変更の置き場の手がかり（collectReplacedTransferSeats・tp-51 2026-10-27）。同じ生徒×振替元の日×時限で旧科目の振替を外した席があれば、
   * 新科目はまずその机・席へ置き、元の日の「休)」も旧科目の記録があった机・席へ付ける。省略時は従来どおりテンプレの机番号から。
   */
  replacedSeats?: readonly ReplacedTransferSeat[]
}): WholeDayTransferFollowPlan {
  const placed: WholeDayTransferPlacement[] = []
  const stocked: WholeDayTransferStocked[] = []
  const pendingPlaced: WholeDayTransferPendingPlacement[] = []
  let nextPendingDesks = params.pendingDesks
  const handledKeys = new Set<string>()
  let handledCount = 0
  const touchedCellIds = new Set<string>()
  if (params.skipped.length === 0) return { weeks: params.weeks, placed, stocked, settled: [], pendingPlaced, nextPendingDesks, handledKeys, handledCount, touchedCellIds }

  // セルは参照で持ち替える（触ったセルだけ新しいオブジェクトに）。
  const cellById = new Map<string, SlotCell>()
  for (const week of params.weeks) for (const cell of week) cellById.set(cell.id, cell)
  const cellByDateSlot = new Map<string, string>()
  for (const cell of cellById.values()) cellByDateSlot.set(dateSlotKey(cell.dateKey, cell.slotNumber), cell.id)
  const replaceCell = (cell: SlotCell) => { cellById.set(cell.id, cell); touchedCellIds.add(cell.id) }

  const stock = (item: WholeDayTransferSkippedStudent, reason: WholeDayTransferStocked['reason']) => {
    stocked.push({ student: item.student, sourceDateKey: item.dateKey, sourceSlotNumber: item.slotNumber, ledger: !isClosedDate(item.dateKey, params.classroomSettings), reason })
    handledKeys.add(buildWholeDayTransferHandledKey(item.student, item.dateKey))
    handledCount += 1
  }

  const settled: WholeDayTransferSettled[] = []
  const unusedReplacedSeats = [...(params.replacedSeats ?? [])]
  for (const item of params.skipped) {
    if (params.settled.has(item)) {
      settled.push({ student: item.student, sourceDateKey: item.dateKey, sourceSlotNumber: item.slotNumber })
      continue
    }
    const destination = resolveWholeDayTransferDestination(params.weeks, item.dateKey, item.slotNumber)
    // 移動元記録が無い日（振替先の日そのもの／2026-09-16 より前の古い丸ごと振替の振替元）は、振替先の日と区別できないので従来どおり Q35-8（置かず −1）に任せる。
    // 振替先の日は丸ごと振替の処分（全コマ削除と同一裁定＝通常授業は −1）と同じ扱いが筋。オーナー確定 K の「未消化扱い」は振替元の日（記録あり）で置けないときに当てる
    // （主セッション判断・異議があれば古い振替元も未消化へ）。
    if (!destination) continue
    // 後ろ向きの丸ごと振替（振替先が反映日より前）は反映日より前のセルに触れない（INV-10）。従来どおり Q35-8 に任せる。
    if (destination.dateKey < params.effectiveStartDate) continue
    const targetCellId = cellByDateSlot.get(dateSlotKey(destination.dateKey, destination.slotNumber))
    const targetCell = targetCellId ? cellById.get(targetCellId) : undefined
    if (!targetCell) { stock(item, 'no-target-cell'); continue }
    const identity = studentIdentity(item.student)
    if (isStudentPresentInCell(targetCell, nextPendingDesks, identity)) { stock(item, 'duplicate'); continue }
    // 置ける机か（保留でない・空席がある。講師の有無は問わない＝オーナー指示 2026-10-21「講師のいない席でも割り振り、満席のときだけ未消化へ」。
    // 講師が居ない机に置いた授業は、室長が手で講師なしの机に置いた授業と同じ扱い＝講師が付くまで講師日程表に出ない）。
    const freeSeatOf = (desk: DeskCell, preferredSeat = item.seatIndex) => (isStudentSeatFree(desk, preferredSeat) ? preferredSeat : (isStudentSeatFree(desk, preferredSeat === 0 ? 1 : 0) ? (preferredSeat === 0 ? 1 : 0) : -1))
    const judge = (desk: DeskCell | undefined, preferredSeat = item.seatIndex): { seatIndex: number } | 'no-seat' => {
      if (!desk) return 'no-seat'
      if (params.pendingDesks[buildTemplatePendingDeskKey(targetCell.id, desk.id)]) return 'no-seat'
      const seatIndex = freeSeatOf(desk, preferredSeat)
      return seatIndex < 0 ? 'no-seat' : { seatIndex }
    }
    // tp-51（2026-10-27）: 同じ保存で旧科目の振替を外した席（同じ生徒×振替元の日×時限・振替先の同じコマ）があれば、それが「移した先の同じ机」。
    // テンプレの机番号は盤面の机の並びとずれうる（collectReplacedTransferSeats の説明）ので、こちらを先に見る。
    const replacedIndex = unusedReplacedSeats.findIndex((hint) => hint.identity === identity && hint.sourceDateKey === item.dateKey
      && (hint.sourceSlotNumber == null || hint.sourceSlotNumber === item.slotNumber) && hint.targetCellId === targetCell.id)
    const replaced = replacedIndex >= 0 ? unusedReplacedSeats.splice(replacedIndex, 1)[0] : undefined
    const replacedDesk = replaced ? targetCell.desks.find((desk) => desk.id === replaced.targetDeskId) : undefined
    const replacedJudge = replacedDesk ? judge(replacedDesk, replaced!.targetSeatIndex) : 'no-seat'
    // 優先順: （科目変更なら旧科目を外した机）→ 同じ机番号の机（丸ごと振替の 1 対 1 の写像）→ 同じコマの別の机で講師が居る机（机番号の順）→ 講師の居ない机（机番号の順）。
    // どの机にも空席が無い（満席）ときだけ未消化（オーナー確定 2026-10-21・既知の限界 L-5）。
    const sameDesk = targetCell.desks[item.deskIndex]
    const sameDeskJudge = judge(sameDesk)
    let targetDesk: DeskCell | undefined
    let seatIndex = -1
    let fallbackDesk = false
    const candidates = [...targetCell.desks.filter((desk) => desk !== sameDesk && desk !== replacedDesk && desk.teacher.trim()), ...targetCell.desks.filter((desk) => desk !== sameDesk && desk !== replacedDesk && !desk.teacher.trim())]
    // 同席不可（§11・wave D-5）: 印の効いている生徒は、同じ優先順で相方（生徒・出席の記録）の居ない机を先に選ぶ。無ければ下の今までどおりの順で置く
    // （授業を失わない・警告「同席不可の机に同席の生徒がいます」で見える）。印の無い生徒はここを通らない（今と同じ）。
    // 「この日だけ同席可」は運ばない（最終レビュー 2026-12-17・§11-6・手の移動と同じ D3「その日のその机だけ」）: 外した後の印で置き場を選び、外した形で置く。
    const incoming = clearNoCompanionRelease(item.student)
    if (isNoCompanionActive(incoming)) {
      const ordered = [
        ...(replacedDesk ? [{ desk: replacedDesk, verdict: replacedJudge, fallback: false }] : []),
        ...(sameDesk ? [{ desk: sameDesk, verdict: sameDeskJudge, fallback: false }] : []),
        ...candidates.map((desk) => ({ desk, verdict: judge(desk), fallback: true })),
      ]
      for (const { desk, verdict, fallback } of ordered) {
        if (typeof verdict === 'string' || wouldPlacementBreakNoCompanion(desk, verdict.seatIndex, incoming)) continue
        targetDesk = desk; seatIndex = verdict.seatIndex; fallbackDesk = fallback
        break
      }
    }
    if (!targetDesk) {
      if (replacedDesk && typeof replacedJudge !== 'string') { targetDesk = replacedDesk; seatIndex = replacedJudge.seatIndex }
      else if (typeof sameDeskJudge !== 'string') { targetDesk = sameDesk; seatIndex = sameDeskJudge.seatIndex }
      else {
        for (const desk of candidates) {
          const verdict = judge(desk)
          if (typeof verdict === 'string') continue
          targetDesk = desk; seatIndex = verdict.seatIndex; fallbackDesk = true
          break
        }
      }
    }
    const moved = params.prepareStudentForMove({ ...incoming, id: `transfer_${item.dateKey}_${item.slotNumber}_${item.deskIndex}_${item.seatIndex}` }, item.dateKey, item.slotNumber, destination.dateKey)
    if (!targetDesk || seatIndex < 0) {
      // 決定記録 48（2026-10-25・(b)-1）: 満席なら未消化へ逃がさず、同じ机番号の机を**保留（緑・2 行）**にする。
      // 下段の振替・講習は在庫の消化に数える（INV-06 の 3 本目の走査）ので台帳には積まない＝在庫中立。L-5（台帳に積んでも残数が増えない消失）はこれで閉じる。
      // tp-51（2026-10-27）: 科目変更で旧科目を外した机があればその机を先に見る（旧科目の机が保留の机だったときなど）。
      const lowerDeskIndex = replacedDesk ? targetCell.desks.indexOf(replacedDesk) : item.deskIndex
      const lowerSeat = replaced && replacedDesk ? replaced.targetSeatIndex : item.seatIndex
      const createdAt = params.createdAt ?? new Date().toISOString()
      // ★オーナー決定 2026-11-01（テスト教室 6/29 4限 席14「生徒Aが手置きで生徒Bがテンプレなのに逆に認識される」）: 緑 2 行は「上段＝テンプレ／下段＝手入力」。
      //   振替そのものを下段へ置くとこの関係が逆転し、下段のメニュー（手入力データを採用／削除／移動）の意味も逆になる。そこで、同じ机番号の机が
      //   まだ保留でなく、席に手入力の印（Q22・studentHasManualMark）を持つ生徒が居れば、その生徒を同じ机・同じ席の下段へ残し、その席へ振替を置く。
      //   望みの席（テンプレの席）→ もう一方の席の順。同じ振替元の日から丸ごと振替で来た振替（同じ組の写像）は押し出さない（それもテンプレ由来）。
      //   両席ともテンプレの通常生徒（印なし）か、机が既に保留なら従来どおり振替を下段へ（理由文で「席の生徒はテンプレの生徒」と分かるようにする）。
      const displacement = planFullDeskDisplacement(targetCell, nextPendingDesks, lowerDeskIndex, lowerSeat, item.dateKey)
      let displaced = false
      if (displacement) {
        const lowerPlacement = placeIntoPendingLower({ cell: targetCell, pendingDesks: nextPendingDesks, preferredDeskIndex: lowerDeskIndex, preferredSeat: displacement.seatIndex, student: displacement.occupant, effectiveStartDate: destination.dateKey, createdAt, kind: 'transfer-follow-displaced', note: buildTransferFollowDisplacedNote(item.dateKey, destination.dateKey) })
        // 机は保留でなく下段は空なので必ず同じ机・同じ席へ入る（入らなければ従来の形へ＝黙って別の机にしない）。
        if (lowerPlacement && lowerPlacement.deskIndex === lowerDeskIndex && lowerPlacement.seatIndex === displacement.seatIndex) {
          nextPendingDesks = lowerPlacement.nextPendingDesks
          const slots = [...(displacement.desk.lesson?.studentSlots ?? [null, null])] as StudentPair
          slots[displacement.seatIndex] = moved
          const nextTargetDesk: DeskCell = { ...displacement.desk, lesson: { ...(displacement.desk.lesson ?? { id: `daymove_${item.dateKey}_${item.slotNumber}_${item.deskIndex}` }), studentSlots: slots } }
          replaceCell({ ...targetCell, desks: targetCell.desks.map((desk) => (desk === displacement.desk ? nextTargetDesk : desk)) })
          pendingPlaced.push({ student: item.student, sourceDateKey: item.dateKey, sourceSlotNumber: item.slotNumber, targetDateKey: destination.dateKey, targetCellId: targetCell.id, deskId: displacement.desk.id, deskIndex: lowerDeskIndex, seatIndex: displacement.seatIndex, fallbackDesk: false, shape: 'displaced', displacedStudent: displacement.occupant })
          displaced = true
        }
      }
      if (!displaced) {
        const lowerPlacement = placeIntoPendingLower({ cell: targetCell, pendingDesks: nextPendingDesks, preferredDeskIndex: lowerDeskIndex, preferredSeat: lowerSeat, student: moved, effectiveStartDate: destination.dateKey, createdAt, kind: 'transfer-follow-full', note: buildTransferFollowPendingNote(item.dateKey, destination.dateKey) })
        if (!lowerPlacement) { stock(item, 'no-seat'); continue }
        nextPendingDesks = lowerPlacement.nextPendingDesks
        pendingPlaced.push({ student: item.student, sourceDateKey: item.dateKey, sourceSlotNumber: item.slotNumber, targetDateKey: destination.dateKey, targetCellId: targetCell.id, deskId: lowerPlacement.deskId, deskIndex: lowerPlacement.deskIndex, seatIndex: lowerPlacement.seatIndex, fallbackDesk: lowerPlacement.deskIndex !== lowerDeskIndex, shape: 'lower' })
      }
    } else {
      const teacherless = !targetDesk.teacher.trim()
      const slots = [...(targetDesk.lesson?.studentSlots ?? [null, null])] as StudentPair
      slots[seatIndex] = moved
      const placedDesk = targetDesk
      const nextTargetDesk: DeskCell = { ...placedDesk, lesson: placedDesk.lesson ? { ...placedDesk.lesson, studentSlots: slots } : { id: `daymove_${item.dateKey}_${item.slotNumber}_${item.deskIndex}`, studentSlots: slots } }
      replaceCell({ ...targetCell, desks: targetCell.desks.map((desk) => (desk === placedDesk ? nextTargetDesk : desk)) })
      placed.push({ student: item.student, sourceDateKey: item.dateKey, sourceSlotNumber: item.slotNumber, targetDateKey: destination.dateKey, targetCellId: targetCell.id, deskId: placedDesk.id, seatIndex, fallbackDesk, teacherless })
    }
    handledKeys.add(buildWholeDayTransferHandledKey(item.student, item.dateKey))
    handledCount += 1

    // 振替元の日のテンプレの机に移動元記録（休)→ 先）を残す（丸ごと振替と同じ表示）。席が埋まっていれば記録は残さない（配置は成立）。
    // tp-51（2026-10-27）: 科目変更なら、旧科目の記録があった机・席（Q40-1 が消した場所）を先に見る（テンプレの机番号は盤面の机とずれうる）。
    const sourceCellId = cellByDateSlot.get(dateSlotKey(item.dateKey, item.slotNumber))
    const sourceCell = sourceCellId ? cellById.get(sourceCellId) : undefined
    const replacedSourceDesk = replaced?.source && sourceCell && replaced.source.cellId === sourceCell.id ? sourceCell.desks.find((desk) => desk.id === replaced.source!.deskId) : undefined
    const statusSeatOf = (desk: DeskCell, preferredSeat: number) => (isSeatFree(desk, preferredSeat) ? preferredSeat : (isSeatFree(desk, preferredSeat === 0 ? 1 : 0) ? (preferredSeat === 0 ? 1 : 0) : -1))
    const useReplacedSource = Boolean(replacedSourceDesk && statusSeatOf(replacedSourceDesk, replaced!.source!.seatIndex) >= 0)
    const sourceDesk = useReplacedSource ? replacedSourceDesk : sourceCell?.desks[item.deskIndex]
    if (sourceCell && sourceDesk) {
      // 記録を置く席は授業も記録も無い席（isSeatFree と同じ判定・L-3）。
      const statusSeat = statusSeatOf(sourceDesk, useReplacedSource ? replaced!.source!.seatIndex : item.seatIndex)
      if (statusSeat >= 0) {
        // 丸ごと振替の組の印（決定記録 46・Q40-9 の根拠）。
        const entry: StudentStatusEntry = { ...params.buildMovedSourceStatusEntry({ student: item.student, sourceCell, sourceDesk, destinationDateKey: destination.dateKey, destinationSlotNumber: destination.slotNumber }), wholeDayTransfer: true }
        const statusSlots = [...(sourceDesk.statusSlots ?? [null, null])] as StatusPair
        statusSlots[statusSeat] = entry
        replaceCell({ ...sourceCell, desks: sourceCell.desks.map((desk) => (desk === sourceDesk ? { ...sourceDesk, statusSlots } : desk)) })
      }
    }
  }

  if (touchedCellIds.size === 0) return { weeks: params.weeks, placed, stocked, settled, pendingPlaced, nextPendingDesks, handledKeys, handledCount, touchedCellIds }
  const weeks = params.weeks.map((week) => {
    const next = week.map((cell) => cellById.get(cell.id) ?? cell)
    return next.some((cell, index) => cell !== week[index]) ? next : week
  })
  return { weeks, placed, stocked, settled, pendingPlaced, nextPendingDesks, handledKeys, handledCount, touchedCellIds }
}

/** 下段の理由文（Q40-2 の満席・決定記録 48・従来の形＝振替そのものを下段へ置いた。席の生徒がテンプレの通常生徒か、机が既に保留のとき）。 */
export function buildTransferFollowPendingNote(sourceDateKey: string, targetDateKey: string) {
  return `テンプレ保存で丸ごと振替した日（${sourceDateKey}）に足した生徒の振替先（${targetDateKey}）が満席だったため、保留（下段）に振替として置きました（${TEMPLATE_DERIVED_SEATS_REASON}）。室長が動かすか採用で片づけてください。`
}

/**
 * 満席で振替そのものを下段へ置く形の理由（tp-73・オーナー回答 2026-11-05「通常とはテンプレ由来のもの。手入力で置いたものは手入力扱い」・決定記録 65）。
 * 上段＝テンプレ由来／下段＝手入力 の関係が逆になる（下段がテンプレ由来の振替）ので、そう分かる文にする。旧文「席の生徒はテンプレの生徒なので」は誤解を招いた
 * （手動追加の振替で満席でも出ていた）。押し出せない席には出欠記録のある席・既に保留の机もある。
 */
export const TEMPLATE_DERIVED_SEATS_REASON = '席の 2 人ともテンプレ由来の生徒（または出欠の記録がある席・既に保留の机）のため、手入力として下段へ回せません'

/** 時限変更の追従の満席で振替そのものを下段へ置いた理由文（slot-follow-full・決定記録 46 → 65 で文を改定）。 */
export function buildSlotFollowPendingNote(oldSlot: number, newSlot: number) {
  return `テンプレで時限を変えた（${oldSlot}限 → ${newSlot}限）ので丸ごと振替の振替を新しい時限へ移しましたが、満席だったため保留（下段）に置きました（${TEMPLATE_DERIVED_SEATS_REASON}）。下段がテンプレ由来の振替です。室長が動かすか採用で片づけてください。`
}

/** 下段の理由文（時限変更の追従の満席・決定記録 59・2026-11-01）: 席に居た手入力の生徒を下段へ残し、その席に追従の振替を置いた形。 */
export function buildSlotFollowDisplacedNote(oldSlot: number, newSlot: number) {
  return `テンプレで時限を変えた（${oldSlot}限 → ${newSlot}限）ので丸ごと振替の振替を新しい時限へ移しましたが、満席だったため、この席に居た手入力の生徒を下段（保留）に残し、上段に振替を置きました。室長が採用か移動で片づけてください。`
}

/** 下段の理由文（Q40-2 の満席・オーナー決定 2026-11-01）: 席に居た手入力の生徒を下段へ残し、その席にテンプレの生徒の振替を置いた形。 */
export function buildTransferFollowDisplacedNote(sourceDateKey: string, targetDateKey: string) {
  return `テンプレ保存で丸ごと振替した日（${sourceDateKey}）に足した生徒の振替先（${targetDateKey}）が満席だったため、この席に居た手入力の生徒を下段（保留）に残し、上段にテンプレの生徒の振替を置きました。室長が採用か移動で片づけてください。`
}

/** 丸ごと振替の写像そのもの（同じ振替元の日から来た、手入力の印の無い振替）か。押し出さない「同じ組」（決定記録 65・2026-11-05）。 */
export function isWholeDayTransferMappedMakeup(student: StudentEntry, sourceDateKey: string) {
  return student.lessonType === 'makeup' && student.makeupSourceDate === sourceDateKey && !student.manualAdded
}

/**
 * Q40-2 の満席で「上段＝テンプレ／下段＝手入力」を保つための押し出し先（オーナー決定 2026-11-01）。純関数。
 * 同じ机番号の机がまだ保留でなく、望みの席 → もう一方の席の順に、手入力の印（Q22・studentHasManualMark）を持つ生きている生徒が居て
 * その席に出欠記録が無ければ、その席と生徒を返す。同じ振替元の日から丸ごと振替で来た振替（同じ組の写像＝テンプレ由来）は押し出さない。
 * 無ければ null（従来の形＝振替そのものを下段へ）。
 * ★2026-11-05（tp-73・決定記録 65・オーナー回答「通常とはテンプレ由来のもの。手入力で置いたものは手入力扱い」）: 「同じ組の振替」は**手入力の印の無い**
 *   振替（丸ごと振替の写像そのもの＝manualAdded でない）だけ。同じ振替元の日でも、手動追加の振替（manualAdded）は手入力なので押し出す（実例: 開発用教室
 *   11/27(金) 5限 机 13・14 で、テンプレ由来の振替＋手動追加の振替の満席に、追従の振替が下段に入っていた）。
 */
export function planFullDeskDisplacement(cell: SlotCell, pendingDesks: TemplatePendingDeskMap, deskIndex: number, preferredSeat: number, sourceDateKey: string): { desk: DeskCell; seatIndex: number; occupant: StudentEntry } | null {
  const desk = cell.desks[deskIndex]
  if (!desk) return null
  if (pendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)]) return null
  const seats = preferredSeat === 0 ? [0, 1] : [1, 0]
  for (const seatIndex of seats) {
    const occupant = desk.lesson?.studentSlots[seatIndex] ?? null
    if (!occupant || desk.statusSlots?.[seatIndex]) continue
    if (!studentHasManualMark(occupant)) continue
    if (isWholeDayTransferMappedMakeup(occupant, sourceDateKey)) continue
    return { desk, seatIndex, occupant }
  }
  return null
}


/**
 * 保留の「手入力データを採用」で上段の振替（丸ごと振替の追従・Q40-2 / 丸ごと振替の写像）を取り下げたとき、振替元の日に残っている
 * その生徒×科目の移動元記録（moved・行き先がそのコマの日）を消す（2026-11-01）。
 * 取り下げた振替は呼び出し側が未消化振替（台帳 origin）へ戻すので、記録を残すと「休)→ 先」の先に授業が無い写しだけが残る。純関数。
 * ★regression-reviewer 2026-11-01（要修正 1 (a)）: 照合は**日付×生徒×科目×行き先の日に加えて振替元の時限**（振替のラベル `makeupSourceLabel` の時限＝記録の
 *   あるセルの時限）で行い、取り下げた振替 1 件につき記録 1 件だけ消す。同じ生徒×科目が同じ振替元の日に 2 時限以上ある（連続授業）形で、
 *   取り下げていない時限の記録まで消さない（Q40-1 の removeOrphanedMakeups は日単位だが、あちらは根拠が日単位で消えるときの処理）。
 *   ラベルから時限が取れない旧データは従来どおり日単位（それでも件数は 1 件）。
 */
export function removeMovedSourceRecordsForWithdrawnMakeups(weeks: SlotCell[][], students: readonly StudentEntry[], targetDateKey: string): { weeks: SlotCell[][]; removedMovedRecords: number } {
  type Target = { dateKey: string; slotNumber: number | null; key: string; remaining: number }
  const targets: Target[] = []
  for (const student of students) {
    if (student.lessonType !== 'makeup' || !student.makeupSourceDate) continue
    const slotNumber = parseOriginSlotNumberFromLabel(student.makeupSourceLabel)
    const key = studentSubjectKey(student)
    const found = targets.find((target) => target.dateKey === student.makeupSourceDate && target.slotNumber === slotNumber && target.key === key)
    if (found) found.remaining += 1
    else targets.push({ dateKey: student.makeupSourceDate, slotNumber, key, remaining: 1 })
  }
  if (targets.length === 0) return { weeks, removedMovedRecords: 0 }
  const matchTarget = (cell: SlotCell, entry: StudentStatusEntry | null): Target | null => {
    if (!entry || entry.status !== 'moved') return null
    if ((entry.moveDestinationDateKey ?? targetDateKey) !== targetDateKey) return null
    const key = studentSubjectKey(entry)
    return targets.find((target) => target.remaining > 0 && target.dateKey === cell.dateKey && target.key === key && (target.slotNumber == null || target.slotNumber === cell.slotNumber)) ?? null
  }
  let removedMovedRecords = 0
  const nextWeeks = weeks.map((week) => {
    const nextWeek = week.map((cell) => {
      if (!targets.some((target) => target.dateKey === cell.dateKey)) return cell
      let changed = false
      const desks = cell.desks.map((desk) => {
        if (!desk.statusSlots) return desk
        const statusSlots = desk.statusSlots.map((entry) => {
          const target = matchTarget(cell, entry)
          if (!target) return entry
          target.remaining -= 1
          removedMovedRecords += 1
          changed = true
          return null
        }) as StatusPair
        if (statusSlots.every((entry, index) => entry === desk.statusSlots![index])) return desk
        const next = { ...desk }
        if (statusSlots.some(Boolean)) next.statusSlots = statusSlots
        else delete next.statusSlots
        return next
      })
      return changed ? { ...cell, desks } : cell
    })
    return nextWeek.some((cell, index) => cell !== week[index]) ? nextWeek : week
  })
  return { weeks: nextWeeks, removedMovedRecords }
}

/** 保存直後の再マージの重ね合わせを、追従で触ったセルにも当てるための絞り込み。絞り込みが無い（全コマ）ならそのまま。 */
export function extendTemplateDiffSlotFilterWithCells(filter: TemplateDiffSlotFilter | null | undefined, cellIds: ReadonlySet<string>): TemplateDiffSlotFilter | null | undefined {
  if (!filter || cellIds.size === 0) return filter
  return { ...filter, cellIds: new Set([...(filter.cellIds ?? []), ...cellIds]) }
}

// ============================================================================
// 決定記録 46（オーナー決定 2026-10-25・spec-template-behavior §H Q40-9）: テンプレで時限を変えたら、丸ごと振替で移送済みの振替も新しい時限へ動かす。
//
// ★対象は「同じ授業」とみなせるものだけ＝丸ごと振替の 1 対 1 の写像が残っている組（振替元 D の旧時限に移動元記録〔moved・振替先 T・旧時限〕があり、
//   振替先 T の旧時限の上段にその生徒×科目の振替〔もと＝D の旧時限〕が生きている）。生徒×科目×振替元の日付×時限が一致するもの。
// ★きっかけは Q40-3 の「精算済み」（新しい時限の分は移送済みの振替が説明している＝置かない）。精算済みの生徒について、旧テンプレ→新テンプレで
//   その曜日の時限が 1 つだけ入れ替わった（旧時限が 1 つ消え、新しい時限が 1 つ増えた）ときだけ動かす。曖昧な形（2 つ以上の増減）は動かさない＝今までどおり。
// ★動かさない（決定 46 の例外）: 振替先が反映日より前／振替に出欠記録あり（上段に生きていない）／室長が手で動かした後（T の旧時限に居ない）／
//   保留の机の上段・下段／新しい時限に同じ生徒が既に居る（INV-12）／振替先のコマが無い。
// ★置き方: 新しい時限のテンプレの机番号（Q35 が置かなかった生徒の机・席）→ 同じコマの別の机（講師あり → なし・机番号順）→ 満席なら同じ机番号の
//   下段（保留・緑・決定記録 48・placeIntoPendingLower）。振替の「もと」ラベルの時限を新しい時限に、移動元記録を D の新しい時限の机へ移す。
// ★会計: 在庫中立（振替を別のコマへ移すだけ・移動元記録は会計を持たない）。台帳・抑止キー・希望回数は触らない（新しい時限の抑止キーは Q35 が既に積む。
//   旧時限の抑止キーはテンプレがその時限に生徒を持たなくなるので効かない）。
// ============================================================================

export type SlotChangeFollowMove = {
  student: StudentEntry
  sourceDateKey: string
  oldSlotNumber: number
  newSlotNumber: number
  targetDateKey: string
  targetCellId: string
  deskId: string
  deskIndex: number
  seatIndex: number
  /** upper＝上段の空席へ／pending＝保留の机にした（下段へ置いた従来の形、または displacedStudent 付き＝押し出しで上段へ置いた形）。 */
  placement: 'upper' | 'pending'
  /** テンプレの机番号が使えず別の机へ置いた／下段が次の机。 */
  fallbackDesk: boolean
  /** 上段に置いた机に講師が居ない。 */
  teacherless: boolean
  /** 決定記録 59（2026-11-01）: 満席の席に居た手入力の生徒を下段へ残し、その席（上段）へ追従の振替を置いた（origin 'slot-follow-displaced'）。 */
  displacedStudent?: StudentEntry
}

export type SlotChangeFollowPlan = {
  weeks: SlotCell[][]
  nextPendingDesks: TemplatePendingDeskMap
  moves: SlotChangeFollowMove[]
  touchedCellIds: Set<string>
}

/** 旧テンプレ→新テンプレで、曜日 dow の生徒×科目の時限が 1 つだけ入れ替わったなら旧時限を返す（newSlot が増えた側でなければ null）。 */
export function resolveTemplateSlotChange(previousRows: readonly RegularLessonRow[], nextRows: readonly RegularLessonRow[], dow: number, studentId: string, subject: string, newSlot: number, schoolYear?: number): number | null {
  const slotsOf = (rows: readonly RegularLessonRow[]) => {
    const slots = new Set<number>()
    for (const row of rows) {
      if (row.dayOfWeek !== dow) continue
      // 年度で絞る（保存前の行には複数の年度が入りうる・regression-reviewer 2026-10-26 L-3。diffRegularLessonRowsBySlot と同じ）。
      if (schoolYear != null && row.schoolYear !== schoolYear) continue
      if ((row.student1Id === studentId && row.subject1 === subject) || (row.student2Id === studentId && row.subject2 === subject)) slots.add(row.slotNumber)
    }
    return slots
  }
  const before = slotsOf(previousRows)
  const after = slotsOf(nextRows)
  const removed = [...before].filter((slot) => !after.has(slot))
  const added = [...after].filter((slot) => !before.has(slot))
  if (removed.length !== 1 || added.length !== 1 || added[0] !== newSlot) return null
  return removed[0]
}

/** 曜日 dow で、旧テンプレ → 新テンプレの時限が 1 つだけ入れ替わった生徒×科目の一覧（入れ替わりが曖昧な生徒×科目は入れない）。 */
export function listTemplateSlotChanges(previousRows: readonly RegularLessonRow[], nextRows: readonly RegularLessonRow[], dow: number, schoolYear?: number): Array<{ studentId: string; subject: string; oldSlot: number; newSlot: number }> {
  const keysOf = (rows: readonly RegularLessonRow[]) => {
    const keys = new Map<string, { studentId: string; subject: string }>()
    for (const row of rows) {
      if (row.dayOfWeek !== dow || (schoolYear != null && row.schoolYear !== schoolYear)) continue
      for (const [studentId, subject] of [[row.student1Id, row.subject1], [row.student2Id, row.subject2]] as const) {
        if (studentId && subject) keys.set(`${studentId}__${subject}`, { studentId, subject })
      }
    }
    return keys
  }
  const all = new Map([...keysOf(previousRows), ...keysOf(nextRows)])
  const changes: Array<{ studentId: string; subject: string; oldSlot: number; newSlot: number }> = []
  for (const { studentId, subject } of all.values()) {
    const newSlots = [...new Set(nextRows.filter((row) => row.dayOfWeek === dow && (schoolYear == null || row.schoolYear === schoolYear) && ((row.student1Id === studentId && row.subject1 === subject) || (row.student2Id === studentId && row.subject2 === subject))).map((row) => row.slotNumber))]
    for (const newSlot of newSlots) {
      const oldSlot = resolveTemplateSlotChange(previousRows, nextRows, dow, studentId, subject, newSlot, schoolYear)
      if (oldSlot != null) changes.push({ studentId, subject, oldSlot, newSlot })
    }
  }
  return changes
}

export function planSlotChangeTransferFollow(params: {
  weeks: SlotCell[][]
  pendingDesks: TemplatePendingDeskMap
  /** 保存前のテンプレの行。無ければ何もしない（呼び出し側は必ず渡す＝配線テストで固定）。 */
  previousRegularLessons: readonly RegularLessonRow[] | null | undefined
  /**
   * 2026-11-10（緑が丘の報告の兄弟監査・INV-02）: 振替元の日付に効いていた保存前のテンプレの行を返す（保存前の履歴から合成した行を日付で絞ったもの）。
   * 保存済みのテンプレが反映日より後に効く未来版だと、previousRegularLessons（未来版）はその日に効いていないので、ありもしない時限の入れ替わりを拾い・
   * 本当の入れ替わりを見落とす。省略時は previousRegularLessons を全日付に当てる（従来どおり）。
   */
  resolvePreviousRegularLessonsOnDate?: (dateKey: string) => readonly RegularLessonRow[]
  regularLessons: readonly RegularLessonRow[]
  /**
   * 新しい時限のテンプレの机・席の手がかり（Q35 が置かなかった生徒＝精算済みを含む・机・席つき）。無ければテンプレの管理セル（抑止前の raw ／休日は
   * closedTransferSourceDesks）から引き、それも無ければ振替の今の机番号・席を使う（丸ごと振替の 1 対 1 の机番号）。
   */
  settled: readonly WholeDayTransferSkippedStudent[]
  /** テンプレの管理セル（差分反映が作ったもの）。机・席の手がかり。 */
  templateCells?: readonly TemplateDiffTemplateCell[]
  effectiveStartDate: string
  createdAt: string
  formatOriginLabel: (dateKey: string, slotNumber: number) => string
  buildMovedSourceStatusEntry: (params: { student: StudentEntry; sourceCell: SlotCell; sourceDesk: DeskCell; destinationDateKey: string; destinationSlotNumber: number }) => StudentStatusEntry
  /**
   * 丸ごと振替の振替先の日（日単位の足場講師の抑止がある日＝丸ごと振替が両日に積む印）。振替先 T がこれに入らなければ動かさない
   * （regression-reviewer 2026-10-26 M-1: 1 コマの別日 D&D の振替と移動元記録は「行き先の時限＝旧時限」を満たしうるので、時限だけでは丸ごと振替と区別できない＝INV-02）。
   */
  wholeDayTransferDates: ReadonlySet<string>
  /** 年度の解決（日付 → 年度）。省略時は年度で絞らない。 */
  resolveSchoolYear?: (dateKey: string) => number
  /** 移動元記録から元の授業の生徒を作る（盤面の buildStudentEntryFromStatus・手で写さない＝再監査 L-E）。 */
  studentFromStatus: (entry: StudentStatusEntry) => StudentEntry
}): SlotChangeFollowPlan {
  const moves: SlotChangeFollowMove[] = []
  const touchedCellIds = new Set<string>()
  let nextPendingDesks = params.pendingDesks
  if (!params.previousRegularLessons) return { weeks: params.weeks, nextPendingDesks, moves, touchedCellIds }

  const cellById = new Map<string, SlotCell>()
  for (const week of params.weeks) for (const cell of week) cellById.set(cell.id, cell)
  const cellByDateSlot = new Map<string, string>()
  for (const cell of cellById.values()) cellByDateSlot.set(dateSlotKey(cell.dateKey, cell.slotNumber), cell.id)
  const cellAt = (dateKey: string, slotNumber: number) => {
    const id = cellByDateSlot.get(dateSlotKey(dateKey, slotNumber))
    return id ? cellById.get(id) : undefined
  }
  const replaceDesk = (cell: SlotCell, deskIndex: number, desk: DeskCell) => {
    const next = { ...cell, desks: cell.desks.map((entry, index) => (index === deskIndex ? desk : entry)) }
    cellById.set(cell.id, next)
    touchedCellIds.add(cell.id)
    return next
  }
  const isPendingDesk = (cell: SlotCell, desk: DeskCell) => Boolean(nextPendingDesks[buildTemplatePendingDeskKey(cell.id, desk.id)])
  // 生徒の置き場（同席不可の閉じた席を避ける）と、移動元の記録の置き場（Task 5 より前の判定のまま・wave D-3）を分ける。
  const freeSeatOf = (desk: DeskCell, preferred: number) => (isStudentSeatFree(desk, preferred) ? preferred : (isStudentSeatFree(desk, preferred === 0 ? 1 : 0) ? (preferred === 0 ? 1 : 0) : -1))
  const recordSeatOf = (desk: DeskCell, preferred: number) => (isSeatFree(desk, preferred) ? preferred : (isSeatFree(desk, preferred === 0 ? 1 : 0) ? (preferred === 0 ? 1 : 0) : -1))

  // きっかけ（オーナー決定 2026-10-26「往復でも戻す」・regression-reviewer M-2）: 精算済みに頼らず、丸ごと振替した日（反映日以降）ごとに
  // 「その曜日の時限の 1 対 1 の入れ替わり」を見る。精算済みだけを見ると、往復（5限 → 3限 → 5限）の 2 回目は旧時限の抑止キーが残っていて
  // Q35 の「置かなかった生徒」にならず、きっかけが立たなかった。
  const positionHint = (dateKey: string, slotNumber: number, studentId: string, subject: string): { deskIndex: number; seatIndex: number } | null => {
    const fromSettled = params.settled.find((entry) => entry.dateKey === dateKey && entry.slotNumber === slotNumber && entry.student.managedStudentId === studentId && entry.student.subject === subject)
    if (fromSettled) return { deskIndex: fromSettled.deskIndex, seatIndex: fromSettled.seatIndex }
    const templateCell = params.templateCells?.find((entry) => entry.raw.dateKey === dateKey && entry.raw.slotNumber === slotNumber)
    if (!templateCell) return null
    // 抑止前の形（普通の日は raw・休日は開けた形の raw）。抑止後の形は往復の 2 回目に生徒が居ない（再監査 L-C）。
    const desks = templateCell.raw.desks.some((desk) => liveStudentsOf(desk).length > 0) ? templateCell.raw.desks : (templateCell.closedTransferSourceRawDesks ?? templateCell.closedTransferSourceDesks ?? [])
    for (let deskIndex = 0; deskIndex < desks.length; deskIndex += 1) {
      const seatIndex = (desks[deskIndex].lesson?.studentSlots ?? []).findIndex((student) => student?.managedStudentId === studentId && student.subject === subject)
      if (seatIndex >= 0) return { deskIndex, seatIndex }
    }
    return null
  }
  const sourceDates = [...new Set([...cellById.values()].map((cell) => cell.dateKey))]
    .filter((dateKey) => dateKey >= params.effectiveStartDate && params.wholeDayTransferDates.has(dateKey))
    .sort()
  const candidates: Array<{ sourceDateKey: string; studentId: string; subject: string; oldSlot: number; newSlot: number }> = []
  for (const sourceDateKey of sourceDates) {
    const previousRows = params.resolvePreviousRegularLessonsOnDate?.(sourceDateKey) ?? params.previousRegularLessons
    for (const change of listTemplateSlotChanges(previousRows, params.regularLessons, resolveDayOfWeekFromDateKey(sourceDateKey), params.resolveSchoolYear?.(sourceDateKey))) {
      candidates.push({ sourceDateKey, ...change })
    }
  }

  for (const candidate of candidates) {
    const { sourceDateKey, studentId, oldSlot, newSlot } = candidate
    const subjectKey = `${studentId}__${candidate.subject}`

    // 1. 振替元 D の移動元記録で、行き先の時限が旧時限のもの（丸ごと振替の 1 対 1）。ふつうは D の旧時限の机にある。
    //    前回の追従で記録の移し先が無く旧時限に残った（行き先の時限だけ直した）記録も同じ形で拾う（再監査 L-D）。旧時限のコマを優先。
    const sourceCellsOfDay = [...cellById.values()].filter((cell) => cell.dateKey === sourceDateKey).sort((a, b) => (a.slotNumber === oldSlot ? -1 : b.slotNumber === oldSlot ? 1 : a.slotNumber - b.slotNumber))
    let oldSourceCell: SlotCell | undefined
    let recordDeskIndex = -1
    let recordSeat = -1
    for (const cell of sourceCellsOfDay) {
      cell.desks.forEach((desk, deskIndex) => desk.statusSlots?.forEach((entry, seat) => {
        if (recordDeskIndex >= 0 || !entry || entry.status !== 'moved' || !entry.moveDestinationDateKey) return
        if (studentSubjectKey(entry) !== subjectKey) return
        if ((entry.moveDestinationSlotNumber ?? cell.slotNumber) !== oldSlot) return
        oldSourceCell = cell
        recordDeskIndex = deskIndex
        recordSeat = seat
      }))
      if (recordDeskIndex >= 0) break
    }
    if (!oldSourceCell || recordDeskIndex < 0) continue
    const oldRecord = oldSourceCell.desks[recordDeskIndex].statusSlots![recordSeat]!
    const targetDateKey = oldRecord.moveDestinationDateKey!
    if (targetDateKey < params.effectiveStartDate) continue
    // M-1: 振替先が丸ごと振替の日でなければ（1 コマの別日 D&D など室長が置き先を選んだ授業）動かさない。
    if (!params.wholeDayTransferDates.has(targetDateKey) || !params.wholeDayTransferDates.has(sourceDateKey)) continue

    // 2. 振替先 T の旧時限の上段に生きている振替（もと＝D の旧時限）。保留の机は動かさない。
    const oldTargetCell = cellAt(targetDateKey, oldSlot)
    const newTargetCell = cellAt(targetDateKey, newSlot)
    if (!oldTargetCell || !newTargetCell) continue
    let makeupDeskIndex = -1
    let makeupSeat = -1
    oldTargetCell.desks.forEach((desk, deskIndex) => desk.lesson?.studentSlots.forEach((student, seat) => {
      if (makeupDeskIndex >= 0 || !student || student.lessonType !== 'makeup' || student.manualAdded) return
      if (studentSubjectKey(student) !== subjectKey || student.makeupSourceDate !== sourceDateKey) return
      if (parseOriginSlotNumberFromLabel(student.makeupSourceLabel) !== oldSlot) return
      makeupDeskIndex = deskIndex
      makeupSeat = seat
    }))
    if (makeupDeskIndex < 0) continue
    if (isPendingDesk(oldTargetCell, oldTargetCell.desks[makeupDeskIndex])) continue
    // M-A（再監査 2026-10-26・INV-02）: D と T がそれぞれ丸ごと振替の日でも、D → T が 1 つの丸ごと振替の組とは限らない（別の丸ごと振替の日へ 1 コマ D&D した振替）。
    // 組の根拠＝記録の印（丸ごと振替・Q40-2・Q40-9 が付ける）。印の無い旧データは、振替の授業 ID が丸ごと振替の付ける `daymove_<D>_` で始まること。
    if (!oldRecord.wholeDayTransfer && !(oldTargetCell.desks[makeupDeskIndex].lesson?.id ?? '').startsWith(`daymove_${sourceDateKey}_`)) continue
    // INV-12: 新しい時限に同じ生徒が既に居る（上段・保留の下段）なら動かさない。
    if (isStudentPresentInCell(newTargetCell, nextPendingDesks, studentId)) continue

    const makeup = oldTargetCell.desks[makeupDeskIndex].lesson!.studentSlots[makeupSeat]!
    // 「この日だけ同席可」は運ばない（最終レビュー 2026-12-17・§11-6・丸ごと振替の追従と同じ）。
    const moved: StudentEntry = clearNoCompanionRelease({ ...makeup, makeupSourceLabel: params.formatOriginLabel(sourceDateKey, newSlot) })
    // 新しい時限のテンプレの机・席（無ければ振替の今の机番号・席＝丸ごと振替の 1 対 1 の机番号）。
    // 移動元記録と確認の画面の生徒は、旧時限の移動元記録が持つ元の授業の形で作る（盤面の buildStudentEntryFromStatus・再監査 L-E）。
    const recordStudent = params.studentFromStatus(oldRecord)
    // 新しい時限のテンプレの机・席。テンプレがその日の新しい時限にその生徒を持たない（開始日より前など）なら動かさない（同じ授業ではない・再監査 L-B）。
    const hint = positionHint(sourceDateKey, newSlot, studentId, candidate.subject)
    if (!hint) continue
    const item = { ...hint, student: recordStudent }

    // 3. 置き先（新しい時限のテンプレの机 → 別の机〔講師あり → なし〕 → 下段）。置き先が決まってから旧時限から外す（置けないのに外さない）。
    let placedDeskIndex = -1
    let placedSeat = -1
    const preferredDesk = newTargetCell.desks[item.deskIndex]
    const indexed = newTargetCell.desks.map((desk, index) => ({ desk, index })).filter(({ index }) => index !== item.deskIndex)
    const otherDesksInOrder = [...indexed.filter(({ desk }) => desk.teacher.trim()), ...indexed.filter(({ desk }) => !desk.teacher.trim())]
    // 同席不可（§11・wave D-5 の兄弟）: 印の効いている振替は、同じ優先順で相方（生徒・出席の記録）の居ない机を先に選ぶ。無ければ下の今までどおりの順。
    if (isNoCompanionActive(moved)) {
      for (const { desk, index } of [...(preferredDesk ? [{ desk: preferredDesk, index: item.deskIndex }] : []), ...otherDesksInOrder]) {
        if (isPendingDesk(newTargetCell, desk)) continue
        const seat = freeSeatOf(desk, item.seatIndex)
        if (seat < 0 || wouldPlacementBreakNoCompanion(desk, seat, moved)) continue
        placedDeskIndex = index
        placedSeat = seat
        break
      }
    }
    if (placedDeskIndex < 0 && preferredDesk && !isPendingDesk(newTargetCell, preferredDesk)) {
      const seat = freeSeatOf(preferredDesk, item.seatIndex)
      if (seat >= 0) { placedDeskIndex = item.deskIndex; placedSeat = seat }
    }
    if (placedDeskIndex < 0) {
      for (const { desk, index } of otherDesksInOrder) {
        if (isPendingDesk(newTargetCell, desk)) continue
        const seat = freeSeatOf(desk, item.seatIndex)
        if (seat < 0) continue
        placedDeskIndex = index
        placedSeat = seat
        break
      }
    }
    // 決定記録 59（オーナー決定 2026-11-01「時限変更の追従 (b)-3 にも上段＝テンプレ／下段＝手入力を広げる」）: 満席なら Q40-2 と同じ押し出し
    // （planFullDeskDisplacement）。席に手入力の印の生徒が居ればその生徒を同じ机・同じ席の下段へ残し、追従の振替を上段へ。押し出さない相手も同じ
    // （同じ組の振替・出欠記録のある席）。両席ともテンプレの通常生徒／机が既に保留なら従来どおり振替を下段へ（理由文で区別）。
    let displacement: ReturnType<typeof planFullDeskDisplacement> = null
    let displacedLower: ReturnType<typeof placeIntoPendingLower> = null
    if (placedDeskIndex < 0) {
      displacement = planFullDeskDisplacement(newTargetCell, nextPendingDesks, item.deskIndex, item.seatIndex, sourceDateKey)
      if (displacement) {
        displacedLower = placeIntoPendingLower({
          cell: newTargetCell, pendingDesks: nextPendingDesks, preferredDeskIndex: item.deskIndex, preferredSeat: displacement.seatIndex, student: displacement.occupant,
          effectiveStartDate: targetDateKey, createdAt: params.createdAt, kind: 'slot-follow-displaced', note: buildSlotFollowDisplacedNote(oldSlot, newSlot),
        })
        if (!displacedLower || displacedLower.deskIndex !== item.deskIndex || displacedLower.seatIndex !== displacement.seatIndex) { displacement = null; displacedLower = null }
      }
    }
    let lowerPlacement: ReturnType<typeof placeIntoPendingLower> = null
    if (placedDeskIndex < 0 && !displacement) {
      lowerPlacement = placeIntoPendingLower({
        cell: newTargetCell, pendingDesks: nextPendingDesks, preferredDeskIndex: item.deskIndex, preferredSeat: item.seatIndex, student: moved,
        effectiveStartDate: targetDateKey, createdAt: params.createdAt, kind: 'slot-follow-full',
        note: buildSlotFollowPendingNote(oldSlot, newSlot),
      })
      if (!lowerPlacement) continue
    }

    // 4. 旧時限から外す。
    const oldDesk = oldTargetCell.desks[makeupDeskIndex]
    const oldSlots = [...oldDesk.lesson!.studentSlots] as StudentPair
    oldSlots[makeupSeat] = null
    const nextOldDesk: DeskCell = { ...oldDesk }
    if (oldSlots.some(Boolean)) nextOldDesk.lesson = { ...oldDesk.lesson!, studentSlots: oldSlots }
    else delete nextOldDesk.lesson
    replaceDesk(oldTargetCell, makeupDeskIndex, nextOldDesk)

    // 5. 新しい時限へ置く。
    const freshNewTargetCell = cellById.get(newTargetCell.id)!
    let teacherless = false
    if (lowerPlacement) {
      nextPendingDesks = lowerPlacement.nextPendingDesks
    } else if (displacement && displacedLower) {
      // 押し出し: 席の手入力の生徒は下段（保留）へ、追従の振替をその席（上段）へ。
      nextPendingDesks = displacedLower.nextPendingDesks
      const desk = freshNewTargetCell.desks[item.deskIndex]
      const slots = [...(desk.lesson?.studentSlots ?? [null, null])] as StudentPair
      slots[displacement.seatIndex] = moved
      teacherless = !desk.teacher.trim()
      replaceDesk(freshNewTargetCell, item.deskIndex, { ...desk, lesson: { ...(desk.lesson ?? { id: `daymove_${sourceDateKey}_${newSlot}_${item.deskIndex}` }), studentSlots: slots } })
    } else {
      const desk = freshNewTargetCell.desks[placedDeskIndex]
      const slots = [...(desk.lesson?.studentSlots ?? [null, null])] as StudentPair
      slots[placedSeat] = moved
      teacherless = !desk.teacher.trim()
      replaceDesk(freshNewTargetCell, placedDeskIndex, { ...desk, lesson: desk.lesson ? { ...desk.lesson, studentSlots: slots } : { id: `daymove_${sourceDateKey}_${newSlot}_${placedDeskIndex}`, studentSlots: slots } })
    }

    // 6. 移動元記録を D の新しい時限の机（テンプレの机 → 同じコマの別の机の空いた席）へ移す。どこにも空きが無ければ旧時限の記録をそのまま残す
    //    （記録を消すと「休)」と次の追従の手がかりを失う・regression-reviewer 2026-10-26 L-4）。
    const sourceNew = cellAt(sourceDateKey, newSlot)
    let recordTarget: { deskIndex: number; seat: number } | null = null
    if (sourceNew) {
      const order = [item.deskIndex, ...sourceNew.desks.map((_, index) => index).filter((index) => index !== item.deskIndex)]
      for (const deskIndex of order) {
        const desk = sourceNew.desks[deskIndex]
        if (!desk) continue
        const seat = recordSeatOf(desk, item.seatIndex)
        if (seat >= 0) { recordTarget = { deskIndex, seat }; break }
      }
    }
    if (!recordTarget) {
      // 移し先が無いときは旧時限に残すが、行き先の時限は新しい時限に直す（次の追従〔往復〕の手がかりを保つ・再監査 L-D）。
      const sourceOld = cellById.get(oldSourceCell.id)!
      const recordDesk = sourceOld.desks[recordDeskIndex]
      const recordSlots = [...recordDesk.statusSlots!] as StatusPair
      recordSlots[recordSeat] = { ...oldRecord, moveDestinationSlotNumber: newSlot, wholeDayTransfer: true }
      replaceDesk(sourceOld, recordDeskIndex, { ...recordDesk, statusSlots: recordSlots })
    }
    if (sourceNew && recordTarget) {
      const sourceOld = cellById.get(oldSourceCell.id)!
      const recordDesk = sourceOld.desks[recordDeskIndex]
      const recordSlots = [...recordDesk.statusSlots!] as StatusPair
      recordSlots[recordSeat] = null
      const nextRecordDesk: DeskCell = { ...recordDesk }
      if (recordSlots.some(Boolean)) nextRecordDesk.statusSlots = recordSlots
      else delete nextRecordDesk.statusSlots
      replaceDesk(sourceOld, recordDeskIndex, nextRecordDesk)
      const freshSourceNew = cellById.get(sourceNew.id)!
      const sourceNewDesk = freshSourceNew.desks[recordTarget.deskIndex]
      const entry: StudentStatusEntry = { ...params.buildMovedSourceStatusEntry({ student: item.student, sourceCell: freshSourceNew, sourceDesk: sourceNewDesk, destinationDateKey: targetDateKey, destinationSlotNumber: newSlot }), wholeDayTransfer: true }
      const statusSlots = [...(sourceNewDesk.statusSlots ?? [null, null])] as StatusPair
      statusSlots[recordTarget.seat] = entry
      replaceDesk(freshSourceNew, recordTarget.deskIndex, { ...sourceNewDesk, statusSlots })
    }

    moves.push(displacement && displacedLower
      ? {
        student: item.student, sourceDateKey, oldSlotNumber: oldSlot, newSlotNumber: newSlot, targetDateKey, targetCellId: newTargetCell.id,
        deskId: displacement.desk.id, deskIndex: item.deskIndex, seatIndex: displacement.seatIndex,
        placement: 'pending', fallbackDesk: false, teacherless, displacedStudent: displacement.occupant,
      }
      : {
        student: item.student, sourceDateKey, oldSlotNumber: oldSlot, newSlotNumber: newSlot, targetDateKey, targetCellId: newTargetCell.id,
        deskId: lowerPlacement ? lowerPlacement.deskId : freshNewTargetCell.desks[placedDeskIndex].id,
        deskIndex: lowerPlacement ? lowerPlacement.deskIndex : placedDeskIndex,
        seatIndex: lowerPlacement ? lowerPlacement.seatIndex : placedSeat,
        placement: lowerPlacement ? 'pending' : 'upper',
        fallbackDesk: (lowerPlacement ? lowerPlacement.deskIndex : placedDeskIndex) !== item.deskIndex,
        teacherless,
      })
  }

  if (touchedCellIds.size === 0) return { weeks: params.weeks, nextPendingDesks, moves, touchedCellIds }
  const weeks = params.weeks.map((week) => {
    const next = week.map((cell) => cellById.get(cell.id) ?? cell)
    return next.some((cell, index) => cell !== week[index]) ? next : week
  })
  return { weeks, nextPendingDesks, moves, touchedCellIds }
}
