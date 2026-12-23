// コマ表の移動と欠席の計算。生徒の移動・入れ替え(computeStudentMove)・講師の移動と入れ替え(computeTeacherMove)・
// 休み・振替なし休み(computeStudentAbsentMark)・振替の未消化からの配置(computeMakeupStockPlacement)・
// 保留の下段の生徒の移動(computePendingLowerStudentMove)・生徒の編集の適用・席の配置で解放する不可コマの集め方を置く。
// boardFoundation.ts と boardTemplateReapply.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import { getStudentDisplayName, type StudentRow, type TeacherRow } from '../basic-data/basicDataModel'
import type { ReopenSlotTarget } from '../special-data/specialSessionModel'
import { buildLectureStockKey } from './lectureStock'
import { buildMakeupStockKey, parseOriginSlotNumberFromLabel, resolveRemainingOriginToken, type MakeupStockEntry } from './makeupStock'
import { findStudentMoveSource, type StudentMoveSourceSeat } from './studentMoveSource'
import { resolveLessonMinutesNoteSuffix } from './mockData'
import type { DeskCell, DeskLesson, EditedFromRegular, LessonType, SlotCell, StudentEntry, StudentStatusEntry, SubjectLabel, TeacherType } from './types'
import { alignTeacherIdentityWithRemerge, isTemplateManagedLesson, shouldSeatSurviveRemerge, buildTeacherAliasResolver } from './templateDiffApply'
import {
  describeTemplatePendingCollapseFailure,
  findTemplatePendingDeskEntry,
  isTemplatePendingTeacherOnly,
  removeTemplatePendingLowerStudents,
  resolveTemplatePendingLandingBlock,
  settleTemplatePendingDesk,
  TEMPLATE_PENDING_MESSAGES,
} from './templatePendingResolution'
import { hasDeskSeatContent } from './teacherDragSource'
import { resolveStudentOrigin } from './placementOrigin'
import { hasRealDeskTeacher } from '../../utils/deskTeacherLabel'
import { resolveSameDayMoveSourceSlot } from './templateConflictRules'
import { hasDeskTeacherRest, releaseTeacherRestInCellIfSameTeacherPlaced } from './teacherRest'
import type { ChecklistPrepBoardOperations } from './checklistPrepSequence'
import type { TemplatePendingDeskMap } from './templatePendingDesks'
import { isWholeDayPairExpandedStudent } from './wholeDayTransferPair'
import type { ManualLectureStockOrigin } from '../../types/appState'
import { clearNoCompanionRelease, doesOperationAddNoCompanionViolation, isNoCompanionActive, NO_COMPANION_MOVE_BLOCKED_MESSAGE, NO_COMPANION_SEAT_BLOCKED_MESSAGE, resolveNoCompanionPlacementBlock } from './noCompanion'
import {
  type MakeupOriginMap,
  type LectureStockCountMap,
  type FallbackMakeupStudent,
  resolveSchoolGradeLabel,
  parseDateKey,
  cloneWeeksForActiveWeek,
  cloneWeeksAt,
  findWeekIndexesWithCell,
  applyClassroomAvailability,
  cloneManualLectureStockOrigins,
  appendManualLectureStockOrigin,
  removeManualLectureStockOrigin,
  appendMakeupOrigin,
  removeMakeupOrigin,
  clearMakeupOrigins,
  removeStudentFromDeskLesson,
  setDeskStudentStatus,
  appendLectureStockCount,
  removeLectureStockCount,
  shouldReturnLectureStockOnAbsence,
  resolveLectureStockStudentKey,
  materializeDisplacedStatusEntryIntoLedgers,
  appendSuppressedRegularLessonOccurrence,
  removeSuppressedRegularLessonOccurrence,
  appendSuppressedRegularLessonOccurrences,
  resolveOriginalRegularDate,
  resolveLessonMakeupOriginSlotNumber,
  resolveTemplateSubjectMakeupOrigin,
  ensureTemplateSubjectMakeupSuppression,
  resolveWholeDayPairMovedOwnLessonKeys,
  resolveSuppressedRegularLessonOccurrenceKeys,
  resolveSuppressedRegularLessonOccurrenceKey,
  normalizeLessonPlacement,
  prepareStudentForMove,
  resolveSelectedMakeupOrigin,
  resolveStockComparableStudentKey,
  findDuplicateStudentInCellByKey,
  resolveDeskLabel,
  buildStudentStatusEntry,
  buildMovedSourceStatusEntry,
  isStaleSeatMarkerStatus,
  hasMemoInStudentSlot,
  hasRecordedStatusSlots,
  isDeletedTeacherTombstone,
  extractDeskTeacherBlock,
  applyDeskTeacherBlock,
  backfillDeskTeacherAssignmentId,
} from './boardFoundation'
import { locateTemplatePendingBoardDesk, replaceTemplatePendingBoardDesk } from './boardTemplateReapply'

// ==== 「後から出席可能に変更」(黄色コマ・2026-07-18 講師K要望) ====
// 生徒の配置/移動/入替/手動追加/日程表D&Dが「実効不可コマ」に着地するとき、確認ダイアログで承認を取り、
// 承認されたコマを reopenedSlots(出席可能に変更)へラチェット追記するための純関数群。
// 判定は必ず実効不可(unavailableSlots − reopenedSlots)の集合で行う(変換済みコマは再確認しない)。

export type ReopenPlacementCheck = {
  managedStudentId: string | null | undefined
  displayName: string
  dateKey: string
  slotNumber: number
}

export type ReopenTargetWithLabel = ReopenSlotTarget & { displayName: string; dateKey: string; slotNumber: number }

// 着地コマの一覧から「黄色化(=確認)が必要」なものを抽出する。studentUnavailableSlotsById は実効不可の集合。
export function collectReopenTargetsForPlacements(params: {
  placements: ReopenPlacementCheck[]
  studentUnavailableSlotsById: Map<string, Set<string>>
}): ReopenTargetWithLabel[] {
  const results: ReopenTargetWithLabel[] = []
  const seen = new Set<string>()
  for (const placement of params.placements) {
    if (!placement.managedStudentId) continue
    const slotKey = `${placement.dateKey}_${placement.slotNumber}`
    if (!params.studentUnavailableSlotsById.get(placement.managedStudentId)?.has(slotKey)) continue
    const dedupeKey = `${placement.managedStudentId}|${slotKey}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    results.push({
      personType: 'student',
      personId: placement.managedStudentId,
      slotKey,
      displayName: placement.displayName,
      dateKey: placement.dateKey,
      slotNumber: placement.slotNumber,
    })
  }
  return results
}

export function buildReopenConfirmMessage(targets: Array<Pick<ReopenTargetWithLabel, 'displayName' | 'dateKey' | 'slotNumber'>>): string {
  const formatSlotLabel = (dateKey: string, slotNumber: number) => {
    const [, month, day] = dateKey.split('-')
    return `${Number(month)}/${Number(day)} ${slotNumber}限`
  }
  const labels = targets.map((target) => `${target.displayName}: ${formatSlotLabel(target.dateKey, target.slotNumber)}`)
  // 2 行（オーナー指示 2026-10-25）。戻せない注意だけは残す。
  return `出席不可で提出されたコマへの配置です（${labels.join('、')}）。\nこのコマを「出席可能(黄色)」に変えて配置しますか？（不可には戻せません）`
}

// 移動/入れ替えの着地コマを列挙する(移動生徒→移動先、入れ替え相手→移動元)。
// computeStudentMove の分岐・順序は変更しない(回帰防止)。着地が「今いるコマと同じ」場合は対象外
// (既存配置の置き直しで確認を出さない=リリース時の既存配置は自動変換しない・オーナー確定 2026-07-18)。
export function collectStudentMoveLandingPlacements(params: {
  weeks: SlotCell[][]
  cells: SlotCell[]
  movingStudentId: string
  cellId: string
  deskIndex: number
  studentIndex: number
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
  /** 移動元として選んだ席（同じ id の授業が 2 つあっても選んだ方の着地で確認する・findStudentMoveSource）。 */
  sourceSeat?: StudentMoveSourceSeat | null
}): ReopenPlacementCheck[] {
  const { weeks, cells, movingStudentId, cellId, deskIndex, studentIndex, managedStudentByAnyName, resolveBoardStudentDisplayName } = params
  const targetCell = cells.find((cell) => cell.id === cellId)
  if (!targetCell) return []

  const resolveManagedId = (entry: StudentEntry): string | null => {
    if (entry.managedStudentId) return entry.managedStudentId
    const byName = managedStudentByAnyName.get(entry.name) ?? managedStudentByAnyName.get(resolveBoardStudentDisplayName(entry.name))
    return byName?.id ?? null
  }

  // 移動元は computeStudentMove と同じ権威関数で決める（選んだ席・無ければ id で最初の授業）。
  const movingSource = findStudentMoveSource(weeks.flat(), movingStudentId, params.sourceSeat)
  const movingEntry: StudentEntry | null = movingSource?.student ?? null
  const sourceCell: SlotCell | null = movingSource?.cell ?? null

  const placements: ReopenPlacementCheck[] = []
  const isSameSlot = (left: SlotCell | null, right: SlotCell) => Boolean(left && left.dateKey === right.dateKey && left.slotNumber === right.slotNumber)
  if (movingEntry && !isSameSlot(sourceCell, targetCell)) {
    placements.push({
      managedStudentId: resolveManagedId(movingEntry),
      displayName: resolveBoardStudentDisplayName(movingEntry.name),
      dateKey: targetCell.dateKey,
      slotNumber: targetCell.slotNumber,
    })
  }
  const swapPartner = targetCell.desks[deskIndex]?.lesson?.studentSlots[studentIndex] ?? null
  if (swapPartner && swapPartner.id !== movingStudentId && sourceCell && !isSameSlot(sourceCell, targetCell)) {
    placements.push({
      managedStudentId: resolveManagedId(swapPartner),
      displayName: resolveBoardStudentDisplayName(swapPartner.name),
      dateKey: sourceCell.dateKey,
      slotNumber: sourceCell.slotNumber,
    })
  }
  return placements
}

export function removeLecturePendingItemFromStockState(params: {
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  item: {
    stockKey: string
    source: 'session' | 'manual'
    sessionId?: string
    originDateKey?: string
    originSlotNumber?: number
  }
}) {
  const { manualLectureStockCounts, manualLectureStockOrigins, item } = params
  const nextManualLectureStockCounts = item.source === 'session'
    ? appendLectureStockCount(manualLectureStockCounts, item.stockKey, -1)
    : removeLectureStockCount(manualLectureStockCounts, item.stockKey)
  const nextManualLectureStockOrigins = item.source === 'manual'
    ? (item.sessionId
      ? removeManualLectureStockOrigin(manualLectureStockOrigins, item.stockKey, {
          sessionId: item.sessionId,
          originDateKey: item.originDateKey,
          originSlotNumber: item.originSlotNumber,
        })
      : removeManualLectureStockOrigin(manualLectureStockOrigins, item.stockKey))
    : cloneManualLectureStockOrigins(manualLectureStockOrigins)

  return {
    nextManualLectureStockCounts,
    nextManualLectureStockOrigins,
  }
}

// 生徒メニュー「編集」の確定で、置いてある生徒を書き換える(純関数・handleConfirmEdit の本体)。
// INV-06（2026-10-27 オーナー確定 案1・日大前校 室長報告「休みにしても未消化に入らない」）:
//   編集は区分を書き換えるだけで振替元を付けないため、印の無い振替元なしの振替は「未消化を 1 コマ使った」と数えられ
//   (consumeOriginDates の対応の取れない使用数)、後で休んで未消化へ入った 1 件を黙って相殺していた
//   (実例: 6/8・6/10 の科目の入れ替えを編集で振替にした生徒)。未消化を使う振替は未消化一覧から置く経路がある。
//   ★振替以外 → 振替 のときだけ専用の印 editedToMakeup を付ける(isStockNeutralEditedMakeup が消化から外す)。
//   ★manualAdded は使わない(regression-reviewer 2026-10-27): 流用すると手打ちの警告・格納不可・削除で回数を減らさない・
//   休日設定で時限つき返却(テンプレの自動発生と畳まれず誤増)・同日移動で手置きの通常に化ける、まで持ち込む。
//   既に振替のコマ(在庫由来・移動由来)の編集では付けない(付けると在庫由来が消化を外れて誤増)。既存データは書き換えない。
export function applyStudentEditDraft(
  student: StudentEntry,
  draft: { subject: SubjectLabel; lessonType: LessonType; teacherType: TeacherType; noteSuffix: string },
  /** 出自の印を付ける（機能フラグ templateDiffApply の教室だけ true・OFF は保存データに印を入れない＝regression-reviewer 要修正 A）。 */
  options: { stampOrigin?: boolean } = {},
): StudentEntry {
  const becomesMakeup = draft.lessonType === 'makeup' && student.lessonType !== 'makeup'
  // 出自の印（spec-template-conflict-v2 §9-11・regression-reviewer 重大-2）: 科目・授業時間・区分を手で変えた授業は手入力（青字・テンプレ反映で残る）。
  // 授業時間は両側を同じ正規化（resolveLessonMinutesNoteSuffix）で比べる＝何も変えずに確定しただけでは印を変えない。
  const changedByHand = draft.subject !== student.subject
    || draft.lessonType !== student.lessonType
    || (resolveLessonMinutesNoteSuffix(draft.lessonType, draft.noteSuffix) ?? '') !== (resolveLessonMinutesNoteSuffix(student.lessonType, student.noteSuffix) ?? '')
  return {
    ...student,
    subject: draft.subject,
    lessonType: draft.lessonType,
    teacherType: draft.teacherType,
    // 編集からも振替の授業時間を変更できる(追加でだけ選べて後から直せない非対称を作らない)。
    // 講習は呼び出し側(handleConfirmEdit)で「コマ表から編集できません」と弾いているため、ここには来ない。
    noteSuffix: resolveLessonMinutesNoteSuffix(draft.lessonType, draft.noteSuffix),
    ...(becomesMakeup ? { editedToMakeup: true } : {}),
    ...(options.stampOrigin && changedByHand ? { origin: 'manual' as const } : {}),
  }
}

// 「編集」の確定で、盤面の生徒と抑止の台帳をまとめて決める(純関数・handleConfirmEdit の本体)。
// INV-03／INV-06（2026-10-27 オーナー確定）: テンプレの通常授業を編集で振替にすると区分が通常でなくなり、以後の削除・格納・休み・移動が
//   通常授業の抑止キー(resolveSuppressedRegularLessonOccurrenceKey は通常だけを見る)を積まない。盤面は読み込みのたびにテンプレと
//   突き合わせ直される(remergeBoardWeeksWithManagedData)ので、振替のコマが席を空けると**元の通常授業が戻って二重になっていた**。
//   ★振替にした時点で元の授業の抑止キーを積む(同日移動で既に積まれていれば何もしない)。
//   ★科目も変えたときは、元の科目の振替(その日・その時限)も抑止する。未消化は**その時コマ表に入っていた科目**で数える(オーナー確定)＝
//     休日設定で元の科目の自動発生(テンプレ由来)まで立つと 1 コマが 2 件になるため。
//   ★振替 → 通常 へ編集し直したら、ここで積んだ分だけ外して印を消す(同日移動など他の操作が積んだ抑止は外さない)。
//   既存データ(この印を持たない振替)は書き換えない。
export function applyStudentEdit(params: {
  student: StudentEntry
  draft: { subject: SubjectLabel; lessonType: LessonType; teacherType: TeacherType; noteSuffix: string }
  cellDateKey: string
  cellSlotNumber: number
  suppressedRegularLessonOccurrences: string[]
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
  /** 出自の印を付ける（機能フラグ templateDiffApply の教室だけ true）。 */
  stampOrigin?: boolean
}): { student: StudentEntry; suppressedRegularLessonOccurrences: string[]; suppressedMakeupOrigins: MakeupOriginMap } {
  const { student: previous, cellDateKey, cellSlotNumber, resolveStockId } = params
  let suppressedRegularLessonOccurrences = params.suppressedRegularLessonOccurrences
  let suppressedMakeupOrigins = params.suppressedMakeupOrigins
  const next = applyStudentEditDraft(previous, params.draft, { stampOrigin: params.stampOrigin })

  // ★振替だけでなく増コマへ変えたときも積む（増コマもテンプレに従う授業ではない＝席が空けば元の授業が湧く・regression-reviewer 中-1 の兄弟）。
  const leavesTemplateLesson = next.lessonType === 'makeup' || next.lessonType === 'extra'
  if (leavesTemplateLesson && previous.lessonType === 'regular' && !previous.manualAdded) {
    // 元の授業の日付・時限は同日移動の元を優先する(collectClearedDayMakeupSuppressions と同じ規則＝テンプレ上の時限)。
    const original: EditedFromRegular = {
      subject: previous.subject,
      dateKey: previous.sameDayMoveSourceDate ?? cellDateKey,
      slotNumber: parseOriginSlotNumberFromLabel(previous.sameDayMoveSourceLabel) ?? cellSlotNumber,
    }
    // キーは権威関数 resolveSuppressedRegularLessonOccurrenceKeys（1 本目＝今の科目・buildManagedOccurrenceKey(previous, …) と同じ）。
    // INV-12（2026-11-07）: 先に「編集」で科目だけ変えていた（数→国）テンプレの授業は、2 本目＝テンプレの科目（数）のキーも積む。
    //   今の科目のキーだけだと、振替にしたコマが席を空けた後の再マージで元の机にテンプレの生徒（数）が戻る。フラグ ON（stampOrigin）も同じ 2 本（2026-11-07 オーナー決定・§4-1-2）。
    const [occurrenceKey, templateOccurrenceKey] = resolveSuppressedRegularLessonOccurrenceKeys(previous, original.dateKey, original.slotNumber, { templateOriginRules: Boolean(params.stampOrigin) })
    if (occurrenceKey && !suppressedRegularLessonOccurrences.includes(occurrenceKey)) {
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, occurrenceKey)
      original.addedOccurrenceKey = occurrenceKey
    }
    if (templateOccurrenceKey && !suppressedRegularLessonOccurrences.includes(templateOccurrenceKey)) {
      suppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, templateOccurrenceKey)
      original.addedTemplateOccurrenceKey = templateOccurrenceKey
    }
    if (next.subject !== previous.subject) {
      const stockKey = buildMakeupStockKey(resolveStockId(previous), previous.subject)
      suppressedMakeupOrigins = appendMakeupOrigin(suppressedMakeupOrigins, stockKey, original.dateKey, original.slotNumber)
      original.addedMakeupSuppressionKey = stockKey
    }
    return { student: { ...next, editedFromRegular: original }, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
  }

  // ★外すのは「→ 通常」で、しかも**元の授業の日付・時限にいるまま**のときだけ（regression-reviewer 中-1・中-2）。
  //   振替 ⇄ 増コマの付け替えでは外さない（どちらもテンプレの授業ではない）。別の日・別の時限へ動かした後の「→ 通常」でも外さない
  //   （元の日には授業が無いまま＝通常授業を別の日へ動かしたときに移動の抑止が残るのと同じ）。
  const original = previous.editedFromRegular
  //   元の場所の通常授業に戻れば、科目が違っても席の合流でテンプレの授業と同じ 1 件になる（通常授業の科目だけを編集したときと同じ）。
  //   ★抑止キーを残すと合流先のテンプレ授業が消え、通常授業（印なし）は突き合わせで落ちる＝生徒が消える（誤減）ので必ず外す。
  const backInPlace = Boolean(original)
    && !previous.makeupSourceDate
    && original!.dateKey === (previous.sameDayMoveSourceDate ?? cellDateKey)
    && (previous.sameDayMoveSourceDate ? true : original!.slotNumber === cellSlotNumber)
  if (original && previous.lessonType !== 'regular' && next.lessonType === 'regular' && backInPlace) {
    if (original.addedOccurrenceKey) {
      suppressedRegularLessonOccurrences = removeSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, original.addedOccurrenceKey)
    }
    if (original.addedTemplateOccurrenceKey) {
      suppressedRegularLessonOccurrences = removeSuppressedRegularLessonOccurrence(suppressedRegularLessonOccurrences, original.addedTemplateOccurrenceKey)
    }
    // 元の科目の振替の抑止は、科目も元に戻したときだけ外す（違う科目のままなら未消化はその科目で数える＝オーナー確定。残しても
    // 元の科目の通常授業がその日に戻れば休日の返却は時限なしで畳まれるので害は無い）。
    if (original.addedMakeupSuppressionKey && next.subject === original.subject) {
      suppressedMakeupOrigins = removeMakeupOrigin(suppressedMakeupOrigins, original.addedMakeupSuppressionKey, original.dateKey, original.slotNumber)
    }
    const { editedToMakeup: _editedToMakeup, editedFromRegular: _editedFromRegular, ...rest } = next
    return { student: rest, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
  }

  // INV-06（2026-11-07・オーナー確定「その時コマ表に入っていた科目で数える」・spec-template-conflict-v2 §4-1-2）: テンプレの通常授業の科目だけを
  //   編集した（通常 → 通常・数→国）ときも、上の「→ 振替」と同じく**テンプレの科目の振替**（その日・その時限）を抑止する。抑止しないと、後でその日を
  //   休日にしたとき、席の授業（国）の返却とテンプレ行（数）の休日の自動発生が重なり 1 コマが 2 件になる（休みにしてから休日にしたときも 国 と 数）。
  //   テンプレの科目は授業 ID から読む（resolveTemplateLessonSubjectFromId・抑止キーの権威関数と同じ）。時限は同じ日の中で動かした授業なら元の時限
  //   （上の「→ 振替」・collectClearedDayMakeupSuppressions と同じ）。規則は「編集の後の科目がテンプレの科目と違えば、その抑止が 1 件ある」:
  //   違う科目へ変えたとき無ければ積み（同じ抑止を 2 件にしない・この修正より前に編集した授業も次の編集で揃う）、テンプレの科目へ戻したら 1 件外す（数→国→数）。
  //   フラグ ON／OFF とも同じ。編集しないままの既存の保存データは書き換えない。
  if (previous.lessonType === 'regular' && next.lessonType === 'regular' && !previous.manualAdded && next.subject !== previous.subject) {
    // 在庫キー・日付・時限は外す操作の ensureTemplateSubjectMakeupSuppression と同じ権威関数 resolveTemplateSubjectMakeupOrigin（2026-11-07・積んだ抑止を同じ形で外す）。
    const templateOrigin = resolveTemplateSubjectMakeupOrigin(previous, cellDateKey, cellSlotNumber, resolveStockId)
    if (templateOrigin) {
      const { templateSubject, stockKey, dateKey: originDateKey, slotNumber: originSlotNumber } = templateOrigin
      const alreadySuppressed = (suppressedMakeupOrigins[stockKey] ?? []).some((origin) => origin.dateKey === originDateKey && origin.slotNumber === originSlotNumber)
      if (next.subject !== templateSubject && !alreadySuppressed) {
        suppressedMakeupOrigins = appendMakeupOrigin(suppressedMakeupOrigins, stockKey, originDateKey, originSlotNumber)
      } else if (next.subject === templateSubject && alreadySuppressed) {
        suppressedMakeupOrigins = removeMakeupOrigin(suppressedMakeupOrigins, stockKey, originDateKey, originSlotNumber)
      }
    }
  }

  return { student: next, suppressedRegularLessonOccurrences, suppressedMakeupOrigins }
}

/**
 * 授業を盤面から消す（単発削除・格納）ときに積む削除記録（抑止キー）。第 2 版（機能フラグ templateDiffApply の教室）では、同じ日の中で動かした
 * テンプレの授業（写し）を消したら**元の時限**に積む（同じ日の移動はキーを積まないので、今の時限に積むと元の時限にテンプレの授業が生き返る・
 * regression-reviewer 重大-1）。元の時限の決め方は権威関数 resolveSameDayMoveSourceSlot。OFF は従来どおり今の時限。
 */
export function resolveRemovedLessonOccurrenceKeyFor(student: StudentEntry, dateKey: string, slotNumber: number, templateOriginRules: boolean) {
  return resolveSuppressedRegularLessonOccurrenceKey(student, dateKey, templateOriginRules ? (resolveSameDayMoveSourceSlot(student, dateKey) ?? slotNumber) : slotNumber)
}

/**
 * 単発削除・格納で積む抑止キー（resolveRemovedLessonOccurrenceKeyFor の時限の決め方＋権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。
 * wholeDayPairKeys＝今の抑止キーの配列（丸ごと振替の組を読む・印の落ちた自分の D の授業の判定に使う）。省略＝組なし（今と同じ答え）。
 */
export function resolveRemovedLessonOccurrenceKeysFor(student: StudentEntry, dateKey: string, slotNumber: number, templateOriginRules: boolean, wholeDayPairKeys: readonly string[] = []): string[] {
  const pairMovedOwnLessonKeys = resolveWholeDayPairMovedOwnLessonKeys(student, dateKey, slotNumber, templateOriginRules, wholeDayPairKeys)
  if (pairMovedOwnLessonKeys) return pairMovedOwnLessonKeys
  return resolveSuppressedRegularLessonOccurrenceKeys(student, dateKey, templateOriginRules ? (resolveSameDayMoveSourceSlot(student, dateKey) ?? slotNumber) : slotNumber, { templateOriginRules })
}

export function getStockStudentKeyFromEntryKey(entryKey: string) {
  return entryKey.split('__')[0] ?? entryKey
}

/**
 * 保護者からの休み連絡「振替先を今決める」(spec-parent-portal §0-5): 休みにした直後のコマを振替元として、
 * 既存の振替配置モードへ入ってよいか・どの在庫行とどの振替元を選ぶかを決める。
 * - 判定は**その科目の在庫行(raw)**の残数で行う。生徒単位のグループ残数で見ると、「英は先取り済み(残 0)・数は残 2」の生徒の
 *   英コマで配置モードへ入ってしまい、在庫の裏付けが無い英の振替が盤面に置かれる(未消化振替一覧の選択は raw.balance > 0 で絞っている)。
 * - 振替元の選択トークンは在庫行自身の値で作る(resolveRemainingOriginToken)。その日付が残っていない(先取りとの相殺など)ときは
 *   配置モードへ入らない = 休みの記録だけで終える。最古の振替元へ黙って付け替えない(INV-11)。
 */
export function resolveParentMakeupPlacement<Grouped extends { stockStudentKey: string }>(params: {
  groupedEntries: readonly Grouped[]
  rawEntries: ReadonlyArray<Pick<MakeupStockEntry, 'key' | 'balance' | 'remainingOriginDates'> & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>>
  stockKey: string
  originDate: string
  originSlotNumber: number | null
}): { entry: Grouped; rawKey: string; originToken: string } | null {
  const rawEntry = params.rawEntries.find((raw) => raw.key === params.stockKey)
  if (!rawEntry || rawEntry.balance <= 0) return null
  const originToken = resolveRemainingOriginToken(rawEntry, params.originDate, params.originSlotNumber)
  if (!originToken) return null
  const stockStudentKey = getStockStudentKeyFromEntryKey(params.stockKey)
  const entry = params.groupedEntries.find((candidate) => candidate.stockStudentKey === stockStudentKey)
  if (!entry) return null
  return { entry, rawKey: params.stockKey, originToken }
}

// 兄弟監査(2026-08-07・INV-01): 出欠を記録済みの机は「講師だけの机」ではない。
// lesson が無くても statusSlots に実績が入っており、詰め直しで講師名だけ別の机へ動かすと
// 記録はその場に残って別講師の実績になる(盤面そのものが壊れる)。tombstone と同じ扱いで固定する。
// spec-template-behavior Q31（Issue #72・第 1 段 (C)）: lockedDeskIds＝そのコマの保留（2 行）の机。上段が空いた保留の机も
// 「埋まっている」とみなし、講師を抜かない・講師の入れ先にもしない（保留マップのキーは机 ID なので、講師が動くと
// 下段が別の講師の下へずれる）。省略時（フラグ OFF・保留の無いコマ）は従来どおり。
export function repackTeacherOnlyDesks(desks: DeskCell[], lockedDeskIds?: ReadonlySet<string>) {
  const isLockedDesk = (desk: DeskCell) => Boolean(lockedDeskIds?.has(desk.id))
  const teacherOnlyDesks = desks
    // tombstone(teacher='')は teacher.trim() が空なので元々ここには入らないが、意図を明示して除外する。
    .filter((desk) => !desk.lesson && !isDeletedTeacherTombstone(desk) && !hasRecordedStatusSlots(desk) && !isLockedDesk(desk) && !hasDeskTeacherRest(desk) && desk.teacher.trim())
    .map((desk) => ({
      teacher: desk.teacher,
      manualTeacher: Boolean(desk.manualTeacher),
      teacherAssignmentSource: desk.teacherAssignmentSource,
      teacherAssignmentSessionId: desk.teacherAssignmentSessionId,
      teacherAssignmentTeacherId: desk.teacherAssignmentTeacherId,
      // 準備で置いた講師の印（§E-2-4-2）: 同じ机に詰め直したとき（動いていない）だけ残し、別の机へ動いたら落とす。
      sourceDeskId: desk.id,
      checklistPrepTeacher: desk.checklistPrepTeacher,
    }))

  const nextDesks = desks.map((desk) => {
    if (desk.lesson) return desk
    // 削除tombstone は詰め直しでクリアせず、その机にそのまま残す(手動編集の永続化)。
    if (isDeletedTeacherTombstone(desk)) return desk
    // 出欠記録のある机も同様に据え置く(講師を剥がすと記録だけが講師なしで残る)。
    if (hasRecordedStatusSlots(desk)) return desk
    // 保留（2 行）の机も据え置く(Q31)。
    if (isLockedDesk(desk)) return desk
    // 講師の休み（spec-template-conflict-v2 §2-4）の机も据え置く(削除記録と同じ守り方。詰めると休みのグレーが別の講師で隠れる／上書きした講師が動く)。
    if (hasDeskTeacherRest(desk)) return desk
    const cleared: DeskCell = {
      ...desk,
      teacher: '',
      manualTeacher: false,
      teacherAssignmentSource: undefined,
      teacherAssignmentSessionId: undefined,
      teacherAssignmentTeacherId: undefined,
    }
    delete cleared.checklistPrepTeacher
    return cleared
  })

  let teacherOnlyIndex = 0
  for (let deskIndex = 0; deskIndex < nextDesks.length; deskIndex += 1) {
    if (nextDesks[deskIndex]?.lesson) continue
    // 削除tombstone の机は上書きしない(講師名ゼロ詰めの入れ先にしない)。
    if (isDeletedTeacherTombstone(nextDesks[deskIndex])) continue
    // 出欠記録のある机も入れ先にしない(記録済みの実績が別講師のものになる)。
    if (hasRecordedStatusSlots(nextDesks[deskIndex])) continue
    // 保留（2 行）の机も入れ先にしない(Q31)。
    if (isLockedDesk(nextDesks[deskIndex])) continue
    // 講師の休みの机も入れ先にしない(§2-4)。
    if (hasDeskTeacherRest(nextDesks[deskIndex])) continue
    const teacherOnlyDesk = teacherOnlyDesks[teacherOnlyIndex]
    if (!teacherOnlyDesk) break
    nextDesks[deskIndex] = {
      ...nextDesks[deskIndex],
      teacher: teacherOnlyDesk.teacher,
      manualTeacher: teacherOnlyDesk.manualTeacher,
      teacherAssignmentSource: teacherOnlyDesk.teacherAssignmentSource,
      teacherAssignmentSessionId: teacherOnlyDesk.teacherAssignmentSessionId,
      teacherAssignmentTeacherId: teacherOnlyDesk.teacherAssignmentTeacherId,
      ...(teacherOnlyDesk.checklistPrepTeacher && teacherOnlyDesk.sourceDeskId === nextDesks[deskIndex].id ? { checklistPrepTeacher: true as const } : {}),
    }
    teacherOnlyIndex += 1
  }

  return nextDesks
}

// 生徒移動で新規に作るレッスン(移動先が空き机のとき)。executeMoveStudent のローカル cloneLesson と同一仕様。
function buildMovedLesson(lesson: DeskLesson, student: StudentEntry): DeskLesson {
  return {
    id: `moved_${student.id}_${Date.now().toString(36)}`,
    warning: lesson.warning,
    note: lesson.note === '管理データ反映' ? undefined : lesson.note,
    studentSlots: [student, null],
  }
}

export type ComputeStudentMoveResult =
  // 検証で弾いた(選択は維持): メモ/出席済み/同コマ重複
  | { status: 'blocked'; message: string }
  // 取りやめ(選択は解除): 生徒未発見/同一位置/移動先机なし
  | { status: 'cancelled'; message: string }
  // 移動成立: commitWeeks 用の weeks と抑止リストを返す。
  // displacedStatusEntries = この移動が上書きで消した出欠記録(moved マーカー書き込み時の前記録・Issue #57)。
  // 呼び出し側は materializeDisplacedStatusEntryIntoLedgers で台帳確定してから commit すること(INV-06)。
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][]; nextSuppressedRegularLessonOccurrences: string[]; displacedStatusEntries: StudentStatusEntry[] }

// 生徒移動の純粋ロジック(weeks 変換・status 遷移・通常授業抑止・メッセージ生成)。
// React 状態に触れず、結果だけを返す。副作用(commitWeeks/setStatusMessage/setSelectedStudentId)は呼び出し側。
// ※ executeMoveStudent から挙動不変で抽出(テスト容易化)。回帰防止のため分岐・順序は元と1:1。
export function computeStudentMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cells: SlotCell[]
  movingStudentId: string
  cellId: string
  deskIndex: number
  studentIndex: number
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
  /**
   * 第 2 版（spec-template-conflict-v2 §1-1 #2・機能フラグ templateDiffApply の教室だけ true）: テンプレ由来の授業を同じ日の中で動かすときは
   * 移動の抑止キーを積まない（再マージは写しの元の時限にテンプレの同じ授業を置き直さない＝collectSameDayMoveSourcesByDate。次のテンプレ反映でテンプレの位置へ戻る）。
   */
  templateOriginRules?: boolean
  /**
   * 移動元として選んだ席（メニューの「移動」・長押し D&D・日程表 D&D）。テンプレの授業の id は時限を含まない（生徒ID_日付_科目）ので、
   * 同じ日に同じ科目を 2 コマ持つ生徒は id が重なる。席で移動元を決めないと後ろの時限を選んでも前の時限が動く（2026-11-07・INV-02 / INV-11）。
   * 省略・古い席（席の生徒が別の id）は従来どおり id で最初に見つかった授業（findStudentMoveSource）。
   */
  sourceSeat?: StudentMoveSourceSeat | null
}): ComputeStudentMoveResult {
  const {
    weeks, weekIndex, cells, movingStudentId, cellId, deskIndex, studentIndex,
    suppressedRegularLessonOccurrences, managedStudentByAnyName, resolveBoardStudentDisplayName,
  } = params

  const targetCellBeforeMove = cells.find((cell) => cell.id === cellId)
  const targetDeskBeforeMove = targetCellBeforeMove?.desks[deskIndex]
  const targetLessonBeforeMove = targetDeskBeforeMove?.lesson
  const targetStudentBeforeMove = targetLessonBeforeMove?.studentSlots[studentIndex] ?? null

  if (targetDeskBeforeMove && hasMemoInStudentSlot(targetDeskBeforeMove, studentIndex) && !targetStudentBeforeMove) {
    return { status: 'blocked', message: 'クリックした移動先にはメモがあります。メモを削除してから配置してください。' }
  }

  const targetStatusBeforeMove = targetDeskBeforeMove?.statusSlots?.[studentIndex] ?? null
  // 出席席は studentSlots が空(名前は statusSlots に退避)なので、studentSlots 依存だと素通りしていた(2026-07-09 修正)。
  // attended は配置も入れ替えも不可(欠席/振無休/移動済みは空席として配置可なのでブロックしない)。
  if (targetStatusBeforeMove?.status === 'attended') {
    return { status: 'blocked', message: '出席済みの生徒がいる席には配置・入れ替えできません。出席を解除してから操作してください。' }
  }

  let movedStudent: StudentEntry | null = null
  let sourceLessonSnapshot: DeskLesson | null = null
  let sourceCellId = ''
  let sourceDeskId = ''
  let sourceSlotIndex = -1
  let sourceDateKey = ''
  let sourceSlotNumber = 0

  // 複製するのは移動先（表示中）の週と移動元の週だけ。移動元の週は下と同じ権威関数で先に決める（複製の前後で中身は同じなので同じ席に当たる）。
  // 以降で書き換えるのは移動先のコマと、id が移動元と同じコマだけなので、その id のコマがある週はすべて複製に含める。
  const sourceCellBeforeMove = findStudentMoveSource(weeks.flat(), movingStudentId, params.sourceSeat)?.cell
  const nextWeeks = cloneWeeksAt(weeks, [weekIndex, ...(sourceCellBeforeMove ? findWeekIndexesWithCell(weeks, (cell) => cell.id === sourceCellBeforeMove.id) : [])])
  const nextCells = nextWeeks[weekIndex]

  // 移動元は選んだ席で決める（同じ id の授業が 2 つあると id だけでは前の時限を取る・findStudentMoveSource）。
  // 席が無い・古いときは従来どおり全週を先頭から走査して最初に id が一致した授業。
  const sourceHit = findStudentMoveSource(nextWeeks.flat(), movingStudentId, params.sourceSeat)
  if (sourceHit && sourceHit.desk.lesson) {
    const { cell, desk, studentIndex: currentIndex } = sourceHit
    const sourceLesson = desk.lesson!
    movedStudent = sourceLesson.studentSlots[currentIndex]
    sourceLessonSnapshot = {
      ...sourceLesson,
      studentSlots: sourceLesson.studentSlots.map((student) => (student ? { ...student } : null)) as [StudentEntry | null, StudentEntry | null],
    }
    sourceCellId = cell.id
    sourceDeskId = desk.id
    sourceSlotIndex = currentIndex
    sourceDateKey = cell.dateKey
    sourceSlotNumber = cell.slotNumber
    sourceLesson.studentSlots[currentIndex] = null
    if (!sourceLesson.studentSlots[0] && !sourceLesson.studentSlots[1]) {
      desk.lesson = undefined
    }
  }

  if (!movedStudent || !sourceLessonSnapshot) {
    return { status: 'cancelled', message: '選択中の生徒が見つかりませんでした。' }
  }

  if (sourceCellId === cellId && sourceDeskId === targetDeskBeforeMove?.id && sourceSlotIndex === studentIndex) {
    return { status: 'cancelled', message: '同じ位置をクリックしたため、移動は行いませんでした。' }
  }

  const targetCell = nextCells.find((cell) => cell.id === cellId)
  const targetDesk = targetCell?.desks[deskIndex]
  if (!targetCell || !targetDesk) {
    return { status: 'cancelled', message: '移動先の机が見つかりませんでした。' }
  }

  // 付け替えの授業（段 4）は同じ日の中の移動でも手入力になる（prepareStudentForMove）ので、元の席に削除記録を積む。
  const isSameDayTemplateMove = (student: StudentEntry, fromDateKey: string, toDateKey: string) => Boolean(params.templateOriginRules) && fromDateKey === toDateKey && resolveStudentOrigin(student) === 'template' && !isWholeDayPairExpandedStudent(student)
  // INV-12（2026-11-07）: キーは権威関数 resolveSuppressedRegularLessonOccurrenceKeys（フラグ OFF で科目だけ編集した授業はテンプレの科目のキーも）。
  const suppressedOccurrenceKeys = isSameDayTemplateMove(movedStudent, sourceDateKey, targetCell.dateKey) ? [] : resolveSuppressedRegularLessonOccurrenceKeys(movedStudent, sourceDateKey, sourceSlotNumber, { templateOriginRules: Boolean(params.templateOriginRules) })

  const movedStatusStudent = { ...movedStudent }
  movedStudent = prepareStudentForMove(movedStudent, sourceDateKey, sourceSlotNumber, targetCell.dateKey)
  // 同席不可（§11・D3）: 「この日だけ同席可」はその日のその机だけ。別の机へ動かす生徒は持ち出さない（印 noCompanion は一緒に動く・D6）。
  const isSameDeskMove = sourceCellId === targetCell.id && sourceDeskId === targetDesk.id
  if (!isSameDeskMove) movedStudent = clearNoCompanionRelease(movedStudent)

  // Check for duplicates (exclude both source and target students from check)
  const comparableStudentKey = resolveStockComparableStudentKey(movedStudent, managedStudentByAnyName, resolveBoardStudentDisplayName)
  const resolveComparableKey = (student: StudentEntry) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveBoardStudentDisplayName)
  // Issue #56: 入れ替え相手(targetStudentBeforeMove)は出ていくので**検索から除外**する。
  // 旧実装の「見つかった1件が相手なら免除」だと、同コマに同一生徒が2エントリ(相手+別机)ある状態を
  // 検出できず素通りして二重配置になっていた。除外して残った同キーは常にブロックする。
  // INV-12（2026-11-07）: 除外は授業 ID でなく**席**で行う（入れ替え相手の席＝移動先の席。動かす生徒は上で移動元の席から抜いてある）。
  //   テンプレの授業の ID は `生徒ID_日付_科目` で、同じコマに同じ ID の 2 人（戻ったテンプレの生徒と動かした写し）が居ると、ID で除外すると
  //   片方を同じコマの空き机へ動かしても止まらなかった。
  const targetSeatExclusion = [{ deskIndex, studentIndex }]
  const duplicateStudent = findDuplicateStudentInCellByKey(
    targetCell,
    comparableStudentKey,
    resolveComparableKey,
    [],
    targetSeatExclusion,
  )
  if (duplicateStudent) {
    return { status: 'blocked', message: `同コマにすでに${resolveBoardStudentDisplayName(duplicateStudent.name)}が組まれているため移動できません。` }
  }
  // Issue #56: 入れ替え相手の着地先(移動元コマ)にも同一生徒がいないか検査する。ここに検査が無く、
  // 相手が移動元コマへ入ったとき既に同じ生徒が居ると二重配置になっていた(日程表D&Dスワップで顕在化)。
  // movedStudent は上で移動元から抜いた後なので、移動元コマに残っているのは「相手が入る前」の状態。
  // INV-12（2026-11-07）: 除外は授業 ID でなく席で行う（以前は相手と動かす生徒の ID を除外していたが、同じ ID の相手の写しが移動元コマに居ても素通りした）。
  //   相手は移動先の席に居るので、同じコマの中の入れ替えならその席だけを除く（別のコマなら除くものは無い＝移動元コマの同じ生徒は必ず止める）。
  if (targetStudentBeforeMove) {
    const sourceCellForSwapCheck = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const swapDuplicate = sourceCellForSwapCheck
      ? findDuplicateStudentInCellByKey(
          sourceCellForSwapCheck,
          resolveComparableKey(targetStudentBeforeMove),
          resolveComparableKey,
          [],
          sourceCellForSwapCheck.id === targetCell.id ? targetSeatExclusion : [],
        )
      : null
    if (swapDuplicate) {
      return { status: 'blocked', message: `入れ替え先の同コマにすでに${resolveBoardStudentDisplayName(swapDuplicate.name)}が組まれているため入れ替えできません。` }
    }
  }

  // Get the target student (for swap)
  const swapStudent = targetDesk.lesson?.studentSlots[studentIndex] ?? null

  // Issue #57: この移動が上書きで消した出欠記録(呼び出し側で台帳確定させる)。
  const displacedStatusEntries: StudentStatusEntry[] = []

  const targetLesson = targetDesk.lesson
  if (targetLesson) {
    targetLesson.studentSlots[studentIndex] = movedStudent
  } else {
    targetDesk.lesson = buildMovedLesson(sourceLessonSnapshot, movedStudent)
    if (movedStudent.lessonType === 'regular') {
      targetDesk.lesson.note = undefined
    }
    if (studentIndex === 1) {
      targetDesk.lesson.studentSlots = [null, movedStudent]
    }
  }

  // 回帰防止(ee5728c): 移動先スロットに残った「移)日付」マーカーは新しい生徒が引き継いで表示されるため消す。
  // ★Issue #57: 消すのは moved だけ。absent/振無休(前の生徒の欠席記録)は**保持**する——生徒日程表の「休」表示と、
  // 移動由来振替の在庫算出(collectAbsentMakeupOrigins が statusSlots から復元する)の両方の根拠のため。
  // 一律 null 化すると「休」が消え、移動由来の振替では未消化振替が1件無言で消滅していた(INV-06)。
  // 2026-09-16: 休日解除後の holiday 記録も moved と同じ側(表示専用・会計を持たない)。isStaleSeatMarkerStatus 参照。
  if (isStaleSeatMarkerStatus(targetDesk.statusSlots?.[studentIndex]?.status)) {
    setDeskStudentStatus(targetDesk, studentIndex, null)
  }

  // If swap: convert the swap student to makeup and place at source position
  if (swapStudent) {
    const preparedSwapStudent = prepareStudentForMove(swapStudent, targetCell.dateKey, targetCell.slotNumber, sourceDateKey)
    const convertedSwapStudent = isSameDeskMove ? preparedSwapStudent : clearNoCompanionRelease(preparedSwapStudent)

    const sourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const sourceDesk = sourceCell?.desks.find((d) => d.id === sourceDeskId)
    if (sourceDesk) {
      if (sourceDesk.lesson) {
        sourceDesk.lesson.studentSlots[sourceSlotIndex] = convertedSwapStudent
      } else {
        sourceDesk.lesson = buildMovedLesson(sourceLessonSnapshot, convertedSwapStudent)
        sourceDesk.lesson.studentSlots = sourceSlotIndex === 0
          ? [convertedSwapStudent, null]
          : [null, convertedSwapStudent]
      }
      // 回帰防止: 入れ替え先(=元スロット)に滞留した「移)日付」マーカーも消し、移動日付の引き継ぎを防ぐ。
      // ★Issue #57: こちらも moved だけ。absent 系(前の生徒の欠席記録)は保持する(上の移動先側と同じ理由)。
      // 2026-09-16: holiday も moved と同じ側(isStaleSeatMarkerStatus)。
      if (isStaleSeatMarkerStatus(sourceDesk.statusSlots?.[sourceSlotIndex]?.status)) {
        setDeskStudentStatus(sourceDesk, sourceSlotIndex, null)
      }
    }
  }

  if (!swapStudent && sourceDateKey !== targetCell.dateKey && movedStatusStudent.lessonType === 'regular') {
    const sourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
    const sourceDesk = sourceCell?.desks.find((d) => d.id === sourceDeskId)
    if (sourceCell && sourceDesk) {
      // Issue #57: moved マーカーで上書きすると、このスロットに保持されていた前の生徒の出欠記録が消える。
      // 消える分を呼び出し側へ返し、振替コマの記録なら台帳へ確定(materialize)させる(INV-06「破棄する側で確定」)。
      const displacedByMovedMarker = sourceDesk.statusSlots?.[sourceSlotIndex]
      if (displacedByMovedMarker) displacedStatusEntries.push({ ...displacedByMovedMarker })
      setDeskStudentStatus(sourceDesk, sourceSlotIndex, buildMovedSourceStatusEntry({
        student: movedStatusStudent,
        sourceCell,
        sourceDesk: { ...sourceDesk, lesson: sourceLessonSnapshot },
        destinationDateKey: targetCell.dateKey,
        destinationSlotNumber: targetCell.slotNumber,
      }))
    }
  }

  // 同席不可（§11・D6・Task 6）: 結果の机（移動先と移動元）の形で判定する。入れ替えは置く先に生徒が居るので、置く前の席の判定では足りない。
  // 違反（印の効いた生徒の隣に生徒）が**増える**ときだけ止める。もとから違反している机（D4 で残した同席）の中の操作は止めない。
  // nextWeeks は複製なので、止めても入力の盤面は変わらない。印のある生徒を動かした（入れ替えた）ときは移動の文言、ほかは席の文言。
  {
    const originalCells = weeks.flat()
    const findDesk = (cellsToSearch: SlotCell[], deskCellId: string, deskId: string) => cellsToSearch.find((c) => c.id === deskCellId)?.desks.find((d) => d.id === deskId)
    const touched = isSameDeskMove ? [[cellId, targetDesk.id]] : [[cellId, targetDesk.id], [sourceCellId, sourceDeskId]]
    const nextCellsFlat = nextWeeks.flat()
    const beforeDesks = touched.map(([deskCellId, deskId]) => findDesk(originalCells, deskCellId, deskId))
    const afterDesks = touched.map(([deskCellId, deskId]) => findDesk(nextCellsFlat, deskCellId, deskId))
    if (doesOperationAddNoCompanionViolation(beforeDesks, afterDesks)) {
      return { status: 'blocked', message: isNoCompanionActive(movedStudent) || isNoCompanionActive(swapStudent) ? NO_COMPANION_MOVE_BLOCKED_MESSAGE : NO_COMPANION_SEAT_BLOCKED_MESSAGE }
    }
  }

  // 仕様(v1.5.349): 生徒を移動して移動元の机が0人(レッスン無し)になっても講師名を保持する。
  // managed 再マージ(mergeManagedWeek 2467行付近)が非manualの自動割当講師を消すため、空き机を manual 扱いに固定する。
  // ※入れ替え(swap)では移動元に相手生徒が入り lesson が残るため、この分岐には入らない。
  // ★2026-11-07(オーナー指示・INV-02): 固定するのは本物の講師だけ(hasRealDeskTeacher)。講師の居ない行の机の埋め草「講師未割当」を固定すると、
  //   以後のテンプレ保存が手置きの講師として講師の一意に数え、詳細に「講師 講師未割当: 同じコマの机 n に手で置いた同じ講師が先にある…」が出続けた。
  const emptiedSourceCell = nextWeeks.flat().find((c) => c.id === sourceCellId)
  const emptiedSourceDesk = emptiedSourceCell?.desks.find((d) => d.id === sourceDeskId)
  if (emptiedSourceDesk && !emptiedSourceDesk.lesson && hasRealDeskTeacher(emptiedSourceDesk.teacher) && !emptiedSourceDesk.manualTeacher) {
    emptiedSourceDesk.manualTeacher = true
  }

  // Suppress managed occurrences for both moved and swapped students
  let nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences([...suppressedRegularLessonOccurrences], suppressedOccurrenceKeys)

  if (swapStudent) {
    const swapSuppressedKeys = isSameDayTemplateMove(swapStudent, targetCell.dateKey, sourceDateKey) ? [] : resolveSuppressedRegularLessonOccurrenceKeys(swapStudent, targetCell.dateKey ?? '', targetCell.slotNumber ?? 0, { templateOriginRules: Boolean(params.templateOriginRules) })
    nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(nextSuppressedRegularLessonOccurrences, swapSuppressedKeys)
  }

  const message = swapStudent
    ? `${resolveBoardStudentDisplayName(movedStudent.name)} と ${resolveBoardStudentDisplayName(swapStudent.name)} を入れ替えました。`
    : `${resolveBoardStudentDisplayName(movedStudent.name)} を ${targetCell.dateLabel} ${targetCell.slotLabel} / ${resolveDeskLabel(targetDesk, deskIndex)} へ移動しました。`

  return { status: 'moved', message, nextWeeks, nextSuppressedRegularLessonOccurrences, displacedStatusEntries }
}

/** 休みの本体（computeStudentAbsentMark）が読む・返す台帳（commitWeeks の引数と同じもの）。 */
export type StudentAbsentMarkLedgers = {
  manualMakeupAdjustments: MakeupOriginMap
  suppressedMakeupOrigins: MakeupOriginMap
  fallbackMakeupStudents: Record<string, FallbackMakeupStudent>
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  suppressedRegularLessonOccurrences: string[]
}

export type ComputeStudentAbsentMarkResult = {
  /** lecture-kept＝講習期間が特定できず未消化講習へ戻さない／lecture-returned＝未消化講習へ戻した／makeup-returned＝未消化振替へ戻した。 */
  kind: 'lecture-kept' | 'lecture-returned' | 'makeup-returned'
  nextWeeks: SlotCell[][]
  targetCell: SlotCell
  targetStudent: StudentEntry
  /** 休みの記録で上書きした前の生徒の出欠記録（台帳へは確定済み・操作ログ用）。 */
  displacedStatusEntry: StudentStatusEntry | null
  ledgers: StudentAbsentMarkLedgers
  /** 未消化振替へ戻したときの在庫キーと振替元（講習は null）。 */
  makeupStock: { stockKey: string; originDate: string; originSlotNumber: number | null } | null
}

// 「休み」の本体の純粋ロジック（2026-11-07・確認リストの「準備する」第 4 段が室長の操作と同じ処理を通すため markStudentAbsentAt から挙動不変で抽出）。
// 席（セル・机・生徒枠）を引数で受け、weekIndex の週だけを作り直す（cloneWeeksForActiveWeek）。分岐・順序・台帳の扱いは元と 1:1（INV-06）。
// 副作用（commitWeeks・操作ログ・メッセージ）は呼び出し側。席が見つからなければ null。
export function computeStudentAbsentMark(params: {
  weeks: SlotCell[][]
  weekIndex: number
  seat: { cellId: string; deskIndex: number; studentIndex: number }
  ledgerOriginDatesByKey: Record<string, string[]>
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: Pick<StudentEntry, 'managedStudentId' | 'name' | 'manualAdded'>) => string
  /** 機能フラグ templateDiffApply の教室だけ true（抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。省略＝OFF。 */
  templateOriginRules?: boolean
} & StudentAbsentMarkLedgers): ComputeStudentAbsentMarkResult | null {
  const { weekIndex, seat, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  const nextWeeks = cloneWeeksForActiveWeek(params.weeks, weekIndex)
  const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === seat.cellId)
  const targetDesk = targetCell?.desks[seat.deskIndex]
  const targetLesson = targetDesk?.lesson
  const targetStudent = targetLesson?.studentSlots[seat.studentIndex]
  if (!targetCell || !targetDesk || !targetStudent) return null

  const unchanged: StudentAbsentMarkLedgers = {
    manualMakeupAdjustments: params.manualMakeupAdjustments,
    suppressedMakeupOrigins: params.suppressedMakeupOrigins,
    fallbackMakeupStudents: params.fallbackMakeupStudents,
    manualLectureStockCounts: params.manualLectureStockCounts,
    manualLectureStockOrigins: params.manualLectureStockOrigins,
    fallbackLectureStockStudents: params.fallbackLectureStockStudents,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
  }
  const absentStatusEntry = buildStudentStatusEntry(targetStudent, targetCell, targetDesk, 'absent')
  // Issue #57(INV-06): このスロットに保持されている前の生徒の出欠記録(移動時に保持されたもの)を
  // 上書きで消す前に、振替コマの記録なら台帳へ確定する(「破棄する側で確定」)。
  const displacedStatusEntry = targetDesk.statusSlots?.[seat.studentIndex] ?? null
  const displacedLedgers = displacedStatusEntry
    ? materializeDisplacedStatusEntryIntoLedgers({
        statusEntry: displacedStatusEntry,
        manualMakeupAdjustments: params.manualMakeupAdjustments,
        fallbackMakeupStudents: params.fallbackMakeupStudents,
        ledgerOriginDatesByKey: params.ledgerOriginDatesByKey,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
    : { manualMakeupAdjustments: params.manualMakeupAdjustments, fallbackMakeupStudents: params.fallbackMakeupStudents, materialized: false }
  removeStudentFromDeskLesson(targetDesk, seat.studentIndex)
  setDeskStudentStatus(targetDesk, seat.studentIndex, absentStatusEntry)

  if (targetStudent.lessonType === 'special') {
    if (!shouldReturnLectureStockOnAbsence(targetStudent)) {
      return {
        kind: 'lecture-kept', nextWeeks, targetCell, targetStudent, displacedStatusEntry, makeupStock: null,
        ledgers: { ...unchanged, manualMakeupAdjustments: displacedLedgers.manualMakeupAdjustments, fallbackMakeupStudents: displacedLedgers.fallbackMakeupStudents },
      }
    }

    const lectureStudentKey = resolveLectureStockStudentKey(targetStudent, managedStudentByAnyName, resolveDisplayName)
    const lectureStockKey = buildLectureStockKey(lectureStudentKey, targetStudent.subject, targetStudent.specialSessionId)
    const nextManualLectureStockCounts = appendLectureStockCount(params.manualLectureStockCounts, lectureStockKey)
    const nextManualLectureStockOrigins = appendManualLectureStockOrigin(params.manualLectureStockOrigins, lectureStockKey, {
      displayName: resolveDisplayName(targetStudent.name),
      sessionId: targetStudent.specialSessionId,
      originDateKey: targetCell.dateKey,
      originSlotNumber: targetCell.slotNumber,
    })
    const nextFallbackLectureStockStudents = managedStudentByAnyName.get(targetStudent.name)
      ? params.fallbackLectureStockStudents
      : {
          ...params.fallbackLectureStockStudents,
          [lectureStockKey]: {
            displayName: resolveDisplayName(targetStudent.name),
            subject: targetStudent.subject,
          },
        }
    return {
      kind: 'lecture-returned', nextWeeks, targetCell, targetStudent, displacedStatusEntry, makeupStock: null,
      ledgers: {
        ...unchanged,
        manualMakeupAdjustments: displacedLedgers.manualMakeupAdjustments,
        fallbackMakeupStudents: displacedLedgers.fallbackMakeupStudents,
        manualLectureStockCounts: nextManualLectureStockCounts,
        manualLectureStockOrigins: nextManualLectureStockOrigins,
        fallbackLectureStockStudents: nextFallbackLectureStockStudents,
      },
    }
  }

  const stockKey = buildMakeupStockKey(resolveStockId(targetStudent), targetStudent.subject)
  const nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrences(
    params.suppressedRegularLessonOccurrences,
    resolveSuppressedRegularLessonOccurrenceKeys(targetStudent, targetCell.dateKey, targetCell.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) }),
  )
  // INV-06（回帰防止・2026-07-31）: 振替コマ（makeupSourceDate あり）を休みにしたときは、ここで
  // origin を積んではいけない。台帳に origin がある在庫由来の振替は「積む＋再浮上」で二重計上になり、
  // 台帳に origin が無い（＝別日へ移動しただけの）振替は makeupStock.ts の collectAbsentMakeupOrigins が
  // absent の出欠記録から**算出で**復元する。台帳へ書き戻すと休み解除（下の同条件ガード）と非対称になり、
  // 既存の壊れたデータも復旧しない。この非対称ガードは意図的なので条件を緩めないこと。
  // ★時限つきで積む（2026-11-07・INV-06）: 時限なしだと同じ日に同じ科目を 2 コマ休んだとき 1 件に畳まれる（resolveLessonMakeupOriginSlotNumber）。
  //   既知の限界 S-2: 修正前に時限なしで積んだ休み（4限 `D`）と修正後の休み（5限 `D#5`）が同じ日に並ぶと、時限なしはワイルドカードなので 1 件に数える
  //   （旧データは読み替えない＝過大計上しない側。直すならその 4限で休み解除 → もう一度休み）。
  //   既知の限界 S-3: 休日の自動発生はテンプレ行の時限で立つ。テンプレの時限を変えた後に、変える前の時限に残った休みの記録の日を休日にすると
  //   `D#旧限`（休み）と `D#新限`（自動発生）を別に数える（修正前は 1）。同じ日の中で動かした授業は元の時限（sameDayMoveSourceLabel）で積むので当たらない。
  //   手で足した通常授業（テンプレと別の時限）の休みは、テンプレの授業とは別のコマなので別に数えるのが正しい（修正前は 1 に畳まれていた）。
  const absentOriginSlotNumber = resolveLessonMakeupOriginSlotNumber(targetStudent, targetCell.slotNumber)
  const nextManualMakeupAdjustments = (targetStudent.lessonType === 'regular' || !targetStudent.makeupSourceDate)
    ? appendMakeupOrigin(displacedLedgers.manualMakeupAdjustments, stockKey, resolveOriginalRegularDate(targetStudent, targetCell.dateKey), absentOriginSlotNumber)
    : displacedLedgers.manualMakeupAdjustments
  // INV-06（順序方式・2026-07-31 オーナー確定）: 「休み」は「この授業は実施されなかった＝振替が要る」という
  // 意思表示なので、過去の削除（×／コマ削除）でこの元コマ日が抑制されていても解除する。逆に休みのあとで
  // ×を押せば抑制が積まれて消える＝**後にやった操作が勝つ**。休み解除では抑制を戻さない（解除は
  // 台帳 origin を取り下げるだけ）。
  // INV-06（2026-11-07）: 修正前に科目だけ編集した授業（テンプレの科目の抑止なし）を休みにしても、後の休日設定でテンプレの科目の自動発生が
  //   休みの 1 件に重ならない（ensureTemplateSubjectMakeupSuppression・今の科目の抑制の解除とは別の在庫キー＝休みの在庫は消さない）。
  const nextSuppressedMakeupOrigins = ensureTemplateSubjectMakeupSuppression(
    clearMakeupOrigins(
      params.suppressedMakeupOrigins,
      stockKey,
      resolveOriginalRegularDate(targetStudent, targetCell.dateKey),
      absentOriginSlotNumber,
    ),
    targetStudent,
    targetCell.dateKey,
    targetCell.slotNumber,
    resolveStockId,
  )
  const managedStudent = managedStudentByAnyName.get(targetStudent.name)
  const nextFallbackMakeupStudents = managedStudent
    ? displacedLedgers.fallbackMakeupStudents
    : {
        ...displacedLedgers.fallbackMakeupStudents,
        [stockKey]: {
          studentName: targetStudent.name,
          displayName: resolveDisplayName(targetStudent.name),
          subject: targetStudent.subject,
        },
      }
  return {
    kind: 'makeup-returned', nextWeeks, targetCell, targetStudent, displacedStatusEntry,
    ledgers: {
      ...unchanged,
      manualMakeupAdjustments: nextManualMakeupAdjustments,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      fallbackMakeupStudents: nextFallbackMakeupStudents,
      suppressedRegularLessonOccurrences: nextSuppressedRegularLessonOccurrences,
    },
    // 振替元は日付と**時限**の両方を返す（呼び出し側の markStudentAbsentAt も同じ値を返す・INV-06/INV-11）。
    // 時限は台帳へ積んだ origin と同じ値（resolveLessonMakeupOriginSlotNumber）＝在庫行の時限と完全一致で選べる。
    makeupStock: {
      stockKey,
      originDate: resolveOriginalRegularDate(targetStudent, targetCell.dateKey),
      originSlotNumber: absentOriginSlotNumber,
    },
  }
}

export type ComputeMakeupStockPlacementResult =
  /** 席（セル・机）が見つからない（呼び出し側は何も言わずに戻る＝元の挙動）。 */
  | { status: 'missing' }
  | { status: 'blocked'; message: string }
  | { status: 'placed'; nextWeeks: SlotCell[][]; targetCell: SlotCell; targetDesk: DeskCell; nextStudent: StudentEntry; resolvedOriginDate: string | null }

// 未消化振替の配置の本体の純粋ロジック（2026-11-07・確認リストの「準備する」第 4 段のため handlePlaceMakeupFromStock から挙動不変で抽出）。
// 席の検査（埋まっている・メモ・同じコマに同じ生徒）→ 振替元（選んだ日付#限・無ければ最古）→ 振替の生徒と授業を作る、の順は元と 1:1。
// 休日の判定・出席不可コマの確認・commit・一覧の後始末は呼び出し側（UI の段）。台帳は触らない（置いた振替が在庫を消化する＝算出・INV-06）。
export function computeMakeupStockPlacement(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cellId: string
  deskIndex: number
  studentIndex: number
  /** 同じコマの重複判定に使う生徒の鍵（一覧の行の studentId。無ければ name:表示名）。 */
  stockStudentKey: string | null
  stockDisplayName: string
  placementEntry: Pick<MakeupStockEntry, 'studentId' | 'subject' | 'remainingOriginDates' | 'remainingOriginLabels' | 'remainingOriginReasonLabels' | 'nextOriginDate' | 'nextOriginLabel' | 'nextOriginReasonLabel'> & Partial<Pick<MakeupStockEntry, 'remainingOriginSlots'>>
  selectedOriginToken: string | null
  students: readonly StudentRow[]
  createStudentId: (cellId: string, deskIndex: number, studentIndex: number) => string
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
}): ComputeMakeupStockPlacementResult {
  const { cellId, deskIndex, studentIndex, placementEntry, managedStudentByAnyName, resolveDisplayName } = params
  const nextWeeks = cloneWeeksForActiveWeek(params.weeks, params.weekIndex)
  const targetCell = nextWeeks[params.weekIndex]?.find((cell) => cell.id === cellId)
  const targetDesk = targetCell?.desks[deskIndex]
  if (!targetCell || !targetDesk) return { status: 'missing' }

  if (targetDesk.lesson?.studentSlots[studentIndex]) {
    return { status: 'blocked', message: 'クリックした移動先は埋まっています。空欄の生徒マスを選んでください。' }
  }
  if (hasMemoInStudentSlot(targetDesk, studentIndex)) {
    return { status: 'blocked', message: 'クリックした移動先にはメモがあります。メモを削除してから配置してください。' }
  }
  // 同席不可（§11・D7: 未消化から置く振替は印を持たない）: 閉じた席には置かない。
  const noCompanionBlock = resolveNoCompanionPlacementBlock(targetDesk, studentIndex, null)
  if (noCompanionBlock) return { status: 'blocked', message: noCompanionBlock }

  const comparableStudentKey = params.stockStudentKey ?? `name:${params.stockDisplayName}`
  // コマ表の findDuplicateStudentInCell（移動と同じ権威関数）と同じ鍵の比べ方。
  const duplicateStudent = findDuplicateStudentInCellByKey(targetCell, comparableStudentKey, (student) => resolveStockComparableStudentKey(student, managedStudentByAnyName, resolveDisplayName))
  if (duplicateStudent) {
    return { status: 'blocked', message: `同コマにすでに${resolveDisplayName(duplicateStudent.name)}が組まれているため振替できません。` }
  }

  // ユーザーが未消化振替一覧で選んだ振替元日付を割り当てる(最古へ巻き戻さない)。
  const { originDate: resolvedOriginDate, originLabel: resolvedOriginLabel, originReasonLabel: resolvedOriginReasonLabel } =
    resolveSelectedMakeupOrigin(placementEntry, params.selectedOriginToken)

  const managedStudent = placementEntry.studentId ? params.students.find((student) => student.id === placementEntry.studentId) : null
  const studentName = managedStudent ? getStudentDisplayName(managedStudent) : params.stockDisplayName
  const studentGrade = managedStudent?.birthDate ? resolveSchoolGradeLabel(managedStudent.birthDate, parseDateKey(targetCell.dateKey)) : '中1'
  const nextStudent: StudentEntry = normalizeLessonPlacement({
    id: params.createStudentId(cellId, deskIndex, studentIndex),
    name: studentName,
    managedStudentId: managedStudent?.id,
    grade: studentGrade,
    birthDate: managedStudent?.birthDate,
    makeupSourceDate: resolvedOriginDate ?? undefined,
    makeupSourceLabel: resolvedOriginLabel ?? undefined,
    subject: placementEntry.subject as SubjectLabel,
    lessonType: 'makeup',
    teacherType: 'normal',
  }, targetCell.dateKey)

  if (!targetDesk.lesson) {
    targetDesk.lesson = {
      id: `${cellId}_desk_${deskIndex + 1}_${nextStudent.lessonType}`,
      note: nextStudent.lessonType === 'makeup' && resolvedOriginLabel
        ? `元の通常授業: ${resolvedOriginLabel}${resolvedOriginReasonLabel ? `（${resolvedOriginReasonLabel}）` : ''}`
        : undefined,
      studentSlots: [null, null],
    }
  }

  targetDesk.lesson.studentSlots[studentIndex] = nextStudent
  return { status: 'placed', nextWeeks, targetCell, targetDesk, nextStudent, resolvedOriginDate }
}

/**
 * 確認リストの「準備する」第 4 段（checklistPrepSequence.ts）が盤面の操作に使う、室長の操作と同じ純関数（メニューの移動・長押し D&D〔computeStudentMove〕・
 * 「休み」〔computeStudentAbsentMark〕・未消化振替の配置〔computeMakeupStockPlacement〕）。準備の受け入れテストも同じものを使う（別実装を持たない）。
 */
export const CHECKLIST_PREP_BOARD_OPERATIONS: ChecklistPrepBoardOperations = {
  computeStudentMove,
  computeStudentAbsentMark,
  computeMakeupStockPlacement,
  applyClassroomAvailability,
}

export type ComputeTeacherMoveResult =
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][] }
  | { status: 'blocked'; message: string }
  | { status: 'cancelled'; message: string }

// 机の「生徒コンテンツ」(メモ/出欠ステータス/レッスン)を1まとまりとして扱う型。席まるごと入替
// (swapMode: 'seat')で講師ブロックと一緒に 2机間で移すために使う。DeskCell の id(=席番号)は動かさない。
type DeskStudentContent = {
  memoSlots?: DeskCell['memoSlots']
  statusSlots?: DeskCell['statusSlots']
  lesson?: DeskCell['lesson']
}

function extractDeskStudentContent(desk: DeskCell): DeskStudentContent {
  return { memoSlots: desk.memoSlots, statusSlots: desk.statusSlots, lesson: desk.lesson }
}

function applyDeskStudentContent(desk: DeskCell, content: DeskStudentContent) {
  desk.memoSlots = content.memoSlots
  desk.statusSlots = content.statusSlots
  desk.lesson = content.lesson
}

// 机に生徒がいるか(レッスンの studentSlots か statusSlots に生徒が1人でもいるか)。呼び出し側が
// 「生徒が絡む=講師だけ入替と席まるごと入替で結果が変わる」ときだけ選択モーダルを出す判定に使う。
// メモだけの席は生徒とはみなさない(オーナー確定 2026-07-21: モーダルは生徒が絡むときのみ)。
function deskHasStudentPresence(desk: DeskCell | undefined): boolean {
  if (!desk) return false
  const lessonHasStudent = !!desk.lesson?.studentSlots.some((slot) => slot != null)
  const statusHasStudent = !!desk.statusSlots?.some((slot) => slot != null)
  return lessonHasStudent || statusHasStudent
}

// 講師D&Dの移動元/移動先の 2机のどちらかに生徒がいるか(=選択モーダルを出すべきか)を返す純関数。
// どちらの机にも生徒がいなければ「講師だけ入替」と「席まるごと入替」は同結果なのでモーダル不要。
export function teacherMoveInvolvesStudents(cell: SlotCell | undefined, sourceDeskIndex: number, targetDeskIndex: number): boolean {
  if (!cell || sourceDeskIndex === targetDeskIndex) return false
  return deskHasStudentPresence(cell.desks[sourceDeskIndex]) || deskHasStudentPresence(cell.desks[targetDeskIndex])
}

// 講師の同コマ内D&D移動/入れ替え(spec: 盤面で講師を生徒のように長押しD&Dで動かせる・同一コマ限定)。
// swapMode='teacher'(既定・従来挙動): 机の「講師ブロック」(6フィールド)だけを 2机間で入れ替え、生徒
//   (lesson/メモ/出欠)は各机に残す。移動先が空き講師なら単純移動、講師がいれば入れ替え(swap)になる。
// swapMode='seat'(席まるごと入替・2026-07-21 追加): 講師ブロックに加え生徒コンテンツ(メモ/出欠/lesson)も
//   一緒に 2机間で入れ替える。席番号(desk.id)は固定し、講師と生徒のペアを保ったまま席を交換する
//   (オーナー要望: 席番号と講師生徒のペアを任意に合わせたい)。同一コマ内なので日付跨ぎの振替変換・
//   suppressed 更新は不要(生徒は同じコマの別机へ移るだけ)。
// 別コマ(cellId 違い)への移動は呼び出し側で弾く前提だが、この純関数は同一コマ内 index 指定のみを受ける。
// lesson の無い机に非manualの講師を残すと managed 再マージ(mergeManagedWeek)で消えるため、講師が入った
// 机は manualTeacher=true に固定する(既存の emptiedSourceDesk ガード=v1.5.349 と同型・回帰防止)。
export function computeTeacherMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  cellId: string
  sourceDeskIndex: number
  targetDeskIndex: number
  // 着地した机の teacherAssignmentTeacherId を講師名から補完するために使う(二重表示防止・下記コメント)。
  teachers?: TeacherRow[]
  // 'teacher'(既定)=講師だけ入替 / 'seat'=生徒ごと席入替。
  swapMode?: 'teacher' | 'seat'
}): ComputeTeacherMoveResult {
  const { weeks, weekIndex, cellId, sourceDeskIndex, targetDeskIndex, teachers = [], swapMode = 'teacher' } = params

  if (sourceDeskIndex === targetDeskIndex) {
    return { status: 'cancelled', message: '同じ机へドロップしたため、講師の移動は行いませんでした。' }
  }

  const nextWeeks = cloneWeeksForActiveWeek(weeks, weekIndex)
  const targetCell = nextWeeks[weekIndex]?.find((cell) => cell.id === cellId)
  if (!targetCell) {
    return { status: 'cancelled', message: '移動先のコマが見つかりませんでした。' }
  }
  if (!targetCell.isOpenDay) {
    return { status: 'blocked', message: '休校コマには講師を配置できません。' }
  }

  const sourceDesk = targetCell.desks[sourceDeskIndex]
  const targetDesk = targetCell.desks[targetDeskIndex]
  if (!sourceDesk || !targetDesk) {
    return { status: 'cancelled', message: '対象の机が見つかりませんでした。' }
  }
  if (!sourceDesk.teacher.trim()) {
    return { status: 'blocked', message: '移動する講師がいません。' }
  }

  const sourceBlock = extractDeskTeacherBlock(sourceDesk)
  const targetBlock = extractDeskTeacherBlock(targetDesk)
  // 文に出す講師名は本物の講師だけ(講師の居ない行の机の埋め草「講師未割当」は講師ではない・2026-11-07)。
  // 埋め草の机(見た目は空欄)から本物の講師の机へ落としたときは、その講師が埋め草の机へ移ったと書く。
  const sourceIsReal = hasRealDeskTeacher(sourceBlock.teacher)
  const targetIsReal = hasRealDeskTeacher(targetBlock.teacher)
  const movedName = sourceIsReal ? sourceBlock.teacher.trim() : targetBlock.teacher.trim()
  const swappedName = sourceIsReal && targetIsReal ? targetBlock.teacher.trim() : ''
  const movedToDeskIndex = sourceIsReal ? targetDeskIndex : sourceDeskIndex
  // 埋め草の机(講師なし)から講師の居ない机へ: 講師だけ入替は動かすものが無い(見た目も空欄どうし)。生徒ごと席入替は、どちらかの机に
  // 生徒・出欠記録・メモがあれば中身を動かす(埋め草の修正の前からできた操作・regression-reviewer 指摘 1)。中身も無ければ何もしない。
  const seatContentOnly = !sourceIsReal && !targetIsReal
  if (seatContentOnly && !(swapMode === 'seat' && (hasDeskSeatContent(sourceDesk) || hasDeskSeatContent(targetDesk)))) {
    return { status: 'blocked', message: '移動する講師がいません。' }
  }
  const targetHadSeatContent = hasDeskSeatContent(targetDesk)

  applyDeskTeacherBlock(sourceDesk, targetBlock)
  applyDeskTeacherBlock(targetDesk, sourceBlock)

  // 席まるごと入替: 講師ブロックに続けて生徒コンテンツ(メモ/出欠/lesson)も 2机間で入れ替える。
  // 上書き前に両机の中身を退避してからクロス代入する(nextWeeks は既にクローン済みなので参照の付け替えで安全)。
  // これにより講師と生徒のペアが保たれたまま席(desk.id)だけが入れ替わる。移動先が空席なら単純に中身が移る。
  if (swapMode === 'seat') {
    const sourceContent = extractDeskStudentContent(sourceDesk)
    const targetContent = extractDeskStudentContent(targetDesk)
    applyDeskStudentContent(sourceDesk, targetContent)
    applyDeskStudentContent(targetDesk, sourceContent)
  }

  // 講師が入った机(lesson の有無に関わらず)は manual 固定にして再マージで消えないようにする。
  // ★埋め草「講師未割当」が入った机もここでは固定したまま(2026-11-07)。本物の講師を講師の居ない行の机へ動かした跡の印で、外すと
  //   再マージがテンプレの講師を元の机(生徒が残る机)へ戻し同じ講師が 2 机になる(INV-01)。手置きの講師としては数えない
  //   (placementOrigin の isPinnedPlaceholderTeacherDesk)。授業の無い机の固定は再マージ(mergeManagedWeek)が外す。
  if (sourceDesk.teacher.trim() && !sourceDesk.manualTeacher) sourceDesk.manualTeacher = true
  if (targetDesk.teacher.trim() && !targetDesk.manualTeacher) targetDesk.manualTeacher = true

  // テンプレ配置由来で teacherAssignmentTeacherId を持たない講師を入れ替え/移動した机は、着地した講師名から
  // id を解決して補完する。これを欠くと講師日程の書き出し(scheduleHtml serializeCells)が teacherId 不在の机に
  // regularTeacherIds(=生徒の基本データ担当講師=旧講師のID)を載せ、旧講師・新講師の両ページに同じ生徒が
  // 二重表示される(2026-07-11 報告: 開発用教室 講師A↔講師B 8/25 5限)。v1.5.388 の同日移動ガードは「生徒が動いた」
  // ことをキーにするが、swap では生徒が動かないため発火しない。ここで机側に id を持たせると書き出しは teacherId を
  // 使い regularTeacherIds を無視する(buildTeacherAssignments の else-if)。既に id を持つ机は上書きしない。
  backfillDeskTeacherAssignmentId(sourceDesk, teachers)
  backfillDeskTeacherAssignmentId(targetDesk, teachers)
  // §9-19・§9-25: 休んだ講師本人を D&D／入れ替えで同じコマのどこかへ置いたら、そのコマのその講師の休みを全部解除する（別の講師なら残す）。
  // 移動元・移動先の両方の机の講師について見る（入れ替えでは 2 人とも手で動いた）。講師のドラッグは同じコマの中だけ（コマをまたぐ移動は無い）。
  const restAliases = buildTeacherAliasResolver(teachers)
  releaseTeacherRestInCellIfSameTeacherPlaced(targetCell.desks, sourceDesk, restAliases)
  releaseTeacherRestInCellIfSameTeacherPlaced(targetCell.desks, targetDesk, restAliases)

  const message = seatContentOnly
    ? (targetHadSeatContent
        ? `${sourceDeskIndex + 1}机目と ${targetDeskIndex + 1}机目の席を生徒ごと入れ替えました。`
        : `${sourceDeskIndex + 1}机目の席を生徒ごと ${targetDeskIndex + 1}机目へ移動しました。`)
    : swapMode === 'seat'
    ? (swappedName
        ? `講師 ${movedName} と ${swappedName} を生徒ごと席入れ替えしました。`
        : `講師 ${movedName} を生徒ごと ${movedToDeskIndex + 1}机目へ移動しました。`)
    : (swappedName
        ? `講師 ${movedName} と ${swappedName} を入れ替えました。`
        : `講師 ${movedName} を ${movedToDeskIndex + 1}机目へ移動しました。`)

  return { status: 'moved', message, nextWeeks }
}

export type ComputePendingLowerStudentMoveResult =
  | { status: 'blocked'; message: string }
  | { status: 'cancelled'; message: string }
  | { status: 'moved'; message: string; nextWeeks: SlotCell[][]; nextTemplatePendingDesks: TemplatePendingDeskMap; collapsed: boolean }

/**
 * 保留の下段の生徒を別の机の空いた席へ移す（Q26-3「移動」）。実移動は盤面の computeStudentMove に委譲する
 * （別日なら振替化・同日なら同日移動の印＝既存の移動と同じ形）。そのために下段を一時的に机の中身として見せた盤面を作り、
 * 移動後に元の机（上段・机の出欠記録・メモ・講師）をそのまま戻す。
 *  - 移動先: 開校コマ・保留でない机（Q26-5）・生徒のいない席（入れ替えは不可）。同じコマに同じ生徒が生きていれば止める（INV-12）。
 *  - 下段には移動元の印（moved）を残さない（下段は盤面専用で、1 行に戻るとき表示専用の記録は捨てる＝Q28-3）。
 *  - 通常授業の抑止キーは積まない: 下段の通常授業は新テンプレに無い（あれば上段にいる）ので、積むと上段の同じ生徒×科目を
 *    再マージが消してしまう。
 *  - 下段に生きている生徒がいなくなれば 1 行へ戻す（戻せなければ 2 行のまま）。
 */
export function computePendingLowerStudentMove(params: {
  weeks: SlotCell[][]
  weekIndex: number
  /** 移動先の検査に使う表示中の週（開校判定を当てたもの）。 */
  cells: SlotCell[]
  templatePendingDesks: TemplatePendingDeskMap
  source: { cellId: string; deskId: string; lowerIndex: number }
  cellId: string
  deskIndex: number
  studentIndex: number
  suppressedRegularLessonOccurrences: string[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
}): ComputePendingLowerStudentMoveResult {
  const found = findTemplatePendingDeskEntry(params.templatePendingDesks, params.source.cellId, params.source.deskId)
  const sourceLocation = locateTemplatePendingBoardDesk(params.weeks, params.source.cellId, params.source.deskId)
  const lowerStudent = found?.entry.lower.lesson?.studentSlots[params.source.lowerIndex] ?? null
  if (!found || !sourceLocation || !lowerStudent) return { status: 'cancelled', message: '移動する下段の生徒が見つかりませんでした。' }

  const targetViewCell = params.cells.find((cell) => cell.id === params.cellId)
  const targetViewDesk = targetViewCell?.desks[params.deskIndex]
  if (!targetViewCell || !targetViewDesk) return { status: 'cancelled', message: '移動先の机が見つかりませんでした。' }
  if (!targetViewCell.isOpenDay) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.closedCell }
  const landingBlock = resolveTemplatePendingLandingBlock(params.templatePendingDesks, targetViewCell, params.deskIndex, null, params.studentIndex)
  if (landingBlock) return { status: 'blocked', message: landingBlock }
  if (targetViewDesk.lesson?.studentSlots[params.studentIndex]) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.lowerMoveNeedsEmptySeat }
  // 同席不可（§11）: 閉じた席へは移さない。印のある下段の生徒を生徒の居る机へも移さない（下の同じ机の経路も含む。別の机は computeStudentMove も見る）。
  const noCompanionBlock = resolveNoCompanionPlacementBlock(targetViewDesk, params.studentIndex, lowerStudent)
  if (noCompanionBlock) return { status: 'blocked', message: noCompanionBlock }

  // INV-12: 実際の盤面（上段を含む）で同じコマに同じ生徒が生きていないか。
  const targetRealCell = params.weeks.flat().find((cell) => cell.id === params.cellId)
  const resolveComparableKey = (student: StudentEntry) => resolveStockComparableStudentKey(student, params.managedStudentByAnyName, params.resolveBoardStudentDisplayName)
  // INV-12（2026-11-07）: 下段の生徒は盤面の席（weeks）に居ないので、授業 ID で除外しない（同じ ID の同じ生徒が上段・別の机に居ても素通りした）。
  //   移動先の席は上で空きを確かめてあるので、除外する席も無い（computeStudentMove の席での除外と同じ考え方）。
  const duplicate = targetRealCell ? findDuplicateStudentInCellByKey(targetRealCell, resolveComparableKey(lowerStudent), resolveComparableKey, []) : null
  if (duplicate) return { status: 'blocked', message: `同コマにすでに${params.resolveBoardStudentDisplayName(duplicate.name)}が組まれているため移動できません。` }

  // 同じ保留の机の上段の空席へ戻す（regression-reviewer H-1・2026-10-02・INV-02 / INV-13 / INV-06）。
  // 席単位化（Q34-12）で、下段の無い席（上段 [T, 空]・下段 [A, 空] の席 2）への「手入力データを移動」が着地ガードを通るようになった。
  // 下の「下段を一時的に机の中身にして computeStudentMove」の経路は、移動後に元の机を上段で上書きするため、同じ机では移した生徒が消えていた。
  // 同じ机は computeStudentMove を通さず、上段のその席に下段の生徒を置き、下段から外して合流規則で 1 行へ戻す。
  if (params.cellId === params.source.cellId && targetViewDesk.id === params.source.deskId) {
    const upperDesk = sourceLocation.desk
    if (upperDesk.lesson?.studentSlots[params.studentIndex]) return { status: 'blocked', message: TEMPLATE_PENDING_MESSAGES.lowerMoveNeedsEmptySeat }
    const upperNoCompanionBlock = resolveNoCompanionPlacementBlock(upperDesk, params.studentIndex, lowerStudent)
    if (upperNoCompanionBlock) return { status: 'blocked', message: upperNoCompanionBlock }
    // テンプレの管理授業に同居させると再マージで落ちる生徒（別日移動の通常授業）は置かない（Q34-3 と同じ条件）。
    if (upperDesk.lesson && isTemplateManagedLesson(upperDesk.lesson) && !shouldSeatSurviveRemerge(lowerStudent, sourceLocation.cell.dateKey)) {
      return { status: 'blocked', message: '別日から移した通常授業はテンプレの机に置けません。「下段(手入力)を採用する」を選んでください。' }
    }
    const slots = [...(upperDesk.lesson?.studentSlots ?? [null, null])] as [StudentEntry | null, StudentEntry | null]
    slots[params.studentIndex] = { ...lowerStudent }
    const nextLesson: DeskLesson = upperDesk.lesson ? { ...upperDesk.lesson, studentSlots: slots } : { ...found.entry.lower.lesson!, studentSlots: slots }
    const nextDesk = alignTeacherIdentityWithRemerge({ ...upperDesk, lesson: nextLesson })
    const nextWeeks = replaceTemplatePendingBoardDesk(params.weeks, sourceLocation, nextDesk)
    const { nextEntry } = removeTemplatePendingLowerStudents(found.entry, [params.source.lowerIndex])
    const updatedMap = { ...params.templatePendingDesks, [found.key]: nextEntry }
    const settled = settleTemplatePendingDesk({ weeks: nextWeeks, templatePendingDesks: updatedMap, key: found.key })
    const movedLabel = `${params.resolveBoardStudentDisplayName(lowerStudent.name)} を同じ机の生徒${params.studentIndex + 1}の席へ戻しました。`
    if (settled.status === 'collapsed') {
      return { status: 'moved', message: `${movedLabel}${settled.teacherPending ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : '保留の机は 1 行に戻しました。'}`, nextWeeks: settled.nextWeeks, nextTemplatePendingDesks: settled.nextTemplatePendingDesks, collapsed: true }
    }
    return {
      status: 'moved',
      message: settled.status === 'kept' ? `${movedLabel}${describeTemplatePendingCollapseFailure(settled.reason)}` : `${movedLabel}${isTemplatePendingTeacherOnly(nextEntry.lower) ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : ''}`,
      nextWeeks,
      nextTemplatePendingDesks: updatedMap,
      collapsed: false,
    }
  }

  // 下段を一時的に机の中身として見せる（id は盤面と衝突しない一時 id にする）。
  const temporaryId = `${lowerStudent.id}__template_pending_lower_move`
  const surfacedLowerLesson: DeskLesson = {
    ...found.entry.lower.lesson!,
    studentSlots: found.entry.lower.lesson!.studentSlots.map((student, index) => (
      student ? { ...student, ...(index === params.source.lowerIndex ? { id: temporaryId } : {}) } : null
    )) as [StudentEntry | null, StudentEntry | null],
  }
  const surfacedDesk: DeskCell = { ...sourceLocation.desk, lesson: surfacedLowerLesson }
  delete surfacedDesk.statusSlots
  delete surfacedDesk.memoSlots
  const surfacedWeeks = replaceTemplatePendingBoardDesk(params.weeks, sourceLocation, surfacedDesk)

  const result = computeStudentMove({
    weeks: surfacedWeeks,
    weekIndex: params.weekIndex,
    cells: surfacedWeeks[params.weekIndex] ?? [],
    movingStudentId: temporaryId,
    cellId: params.cellId,
    deskIndex: params.deskIndex,
    studentIndex: params.studentIndex,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    managedStudentByAnyName: params.managedStudentByAnyName,
    resolveBoardStudentDisplayName: params.resolveBoardStudentDisplayName,
    // templateOriginRules は渡さない（従来どおり）。保留の机はフラグ ON の教室だけの経路だが、true にすると同じ日の中のテンプレの授業の移動が
    // 抑止キーを積まなくなる（isSameDayTemplateMove）＝下段に戻ったテンプレの授業を動かしたときの挙動が変わるので、ここでは決めない（2026-11-07 報告）。
    // 抑止キーの権威関数は一時 id（`…__template_pending_lower_move`）からテンプレの科目を読まないので、フラグ OFF 側の 2 本目は出ない。
  })
  if (result.status !== 'moved') return result

  // 元の机（上段・出欠記録・メモ・講師）をそのまま戻し、移した生徒の id を元に戻す。
  let nextWeeks = replaceTemplatePendingBoardDesk(result.nextWeeks, sourceLocation, sourceLocation.desk)
  nextWeeks = nextWeeks.map((week) => (!week.some((cell) => cell.id === params.cellId) ? week : week.map((cell) => (cell.id !== params.cellId ? cell : {
    ...cell,
    desks: cell.desks.map((desk) => (!desk.lesson?.studentSlots.some((student) => student?.id === temporaryId) ? desk : {
      ...desk,
      lesson: { ...desk.lesson, studentSlots: desk.lesson.studentSlots.map((student) => (student?.id === temporaryId ? { ...student, id: lowerStudent.id } : student)) as [StudentEntry | null, StudentEntry | null] },
    })),
  }))))

  const { nextEntry } = removeTemplatePendingLowerStudents(found.entry, [params.source.lowerIndex])
  const updatedMap = { ...params.templatePendingDesks, [found.key]: nextEntry }
  const settled = settleTemplatePendingDesk({ weeks: nextWeeks, templatePendingDesks: updatedMap, key: found.key })
  if (settled.status === 'collapsed') {
    return { status: 'moved', message: `${result.message}${settled.teacherPending ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : '保留の机は 1 行に戻しました。'}`, nextWeeks: settled.nextWeeks, nextTemplatePendingDesks: settled.nextTemplatePendingDesks, collapsed: true }
  }
  return {
    status: 'moved',
    message: settled.status === 'kept' ? `${result.message}${describeTemplatePendingCollapseFailure(settled.reason)}` : `${result.message}${isTemplatePendingTeacherOnly(nextEntry.lower) ? TEMPLATE_PENDING_MESSAGES.teacherChoiceRemains : ''}`,
    nextWeeks,
    nextTemplatePendingDesks: updatedMap,
    collapsed: false,
  }
}

/**
 * 下段の生徒の移動（Q26-3）の着地が出席不可提出コマかを確かめる対象（通常の移動の collectStudentMoveLandingPlacements と同じ形）。
 * 下段の移動は空いた席へだけ（入れ替え無し）なので、対象は移す生徒 1 人だけ。同じコマの中の移動（別の机）は対象にしない
 * （通常の移動と同じ・同じ時限なので出席可否は変わらない）。確認ダイアログ・黄色化は呼び出し側の confirmReopenForPlacements。
 */
export function collectPendingLowerMoveLandingPlacements(params: {
  weeks: SlotCell[][]
  cells: SlotCell[]
  templatePendingDesks: TemplatePendingDeskMap
  source: { cellId: string; deskId: string; lowerIndex: number }
  cellId: string
  managedStudentByAnyName: Map<string, StudentRow>
  resolveBoardStudentDisplayName: (name: string) => string
}): ReopenPlacementCheck[] {
  const found = findTemplatePendingDeskEntry(params.templatePendingDesks, params.source.cellId, params.source.deskId)
  const student = found?.entry.lower.lesson?.studentSlots[params.source.lowerIndex] ?? null
  const sourceCell = params.weeks.flat().find((cell) => cell.id === params.source.cellId)
  const targetCell = params.cells.find((cell) => cell.id === params.cellId)
  if (!student || !sourceCell || !targetCell) return []
  if (sourceCell.dateKey === targetCell.dateKey && sourceCell.slotNumber === targetCell.slotNumber) return []
  const byName = params.managedStudentByAnyName.get(student.name) ?? params.managedStudentByAnyName.get(params.resolveBoardStudentDisplayName(student.name))
  return [{
    managedStudentId: student.managedStudentId || byName?.id || null,
    displayName: params.resolveBoardStudentDisplayName(student.name),
    dateKey: targetCell.dateKey,
    slotNumber: targetCell.slotNumber,
  }]
}
