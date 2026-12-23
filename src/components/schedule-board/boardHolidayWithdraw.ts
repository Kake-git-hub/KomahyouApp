// コマ表の休日と退塾の計算。休日設定の記録への置き換え(convertHolidayDeskEntriesToRecords)・休日解除の席への復元
// (computeHolidayReleaseRestoration)・退塾した生徒の掃除(computeStudentWithdrawSweep)・その日の生徒を全コマ削除(computeClearStudentsOnDate)を置く。
// 在庫返却の本体 reconcileHolidayDeskStockReturns は、丸ごと振替なども使うので boardFoundation.ts にある。
// boardFoundation.ts と boardManagedWeek.ts の上に乗る。
// ScheduleBoardScreen.tsx から本文を変えずに移した(2026-12-23 作業 7・docs/plan-2026-12-23-review-improvements.md)。
// 循環を作らないため、このファイルは ScheduleBoardScreen.tsx を import しない。
import { isActiveOnDate, resolveTeacherRosterStatus, type StudentRow, type StudentWithdrawRemovedLesson, type TeacherRow } from '../basic-data/basicDataModel'
import { isRegularLessonParticipantActiveOnDate, resolveOperationalSchoolYear, type RegularLessonRow } from '../basic-data/regularLessonModel'
import { buildLectureStockKey } from './lectureStock'
import { buildMakeupStockKey } from './makeupStock'
import type { DeskCell, HolidayStockReturnStamp, SlotCell, StudentEntry, StudentStatusEntry, StudentStatusKind } from './types'
import { buildUniqueNameOwnerMap, isBoardStudentOwnedBy } from './parentAbsenceTarget'
import { collectStudentWithdrawSweepTargets } from './studentWithdrawSweep'
import { planFullDeskDisplacement } from './templateTransferFollow'
import { removeTemplatePendingLowerStudents } from './templatePendingResolution'
import { hasTemplatePendingDesks, parseTemplatePendingDeskKey, placeIntoPendingLower, type TemplatePendingDeskMap } from './templatePendingDesks'
import { findWholeDayTransferPairForDate } from './wholeDayTransferPair'
import type { ClassroomSettings } from '../../App'
import type { ScheduleCountAdjustmentEntry } from '../../types/appState'
import { isSeatClosedByNoCompanion, NO_COMPANION_PENDING_GUIDANCE } from './noCompanion'
import {
  type MakeupOriginMap,
  parseDateKey,
  cloneWeeks,
  cloneWeeksAt,
  findWeekIndexesWithCell,
  cloneOriginMap,
  cloneManualLectureStockOrigins,
  appendMakeupOrigin,
  removeMakeupOrigin,
  removeStudentFromDeskLesson,
  setDeskStudentStatus,
  reconsumeSessionLectureStock,
  resolveLectureStockStudentKey,
  type HolidayStockLedgers,
  HOLIDAY_RECORD_CONVERTED_STATUSES,
  appendSuppressedRegularLessonOccurrence,
  resolveOriginalRegularDate,
  ensureTemplateSubjectMakeupSuppression,
  resolveSuppressedRegularLessonOccurrenceKeys,
  parseOriginSlotNumber,
  buildStudentStatusEntry,
  buildStudentEntryFromStatus,
  restoreStudentToDesk,
  isStaleSeatMarkerStatus,
  cloneDeskLesson,
  cloneSlotCell,
  collectManagedOccurrenceSuppressionsForDate,
  applyDeletedTeacherTombstone,
  collectClearedDayMakeupSuppressions,
  disposeDayDeskEntries,
} from './boardFoundation'
import { remergeBoardWeeksWithManagedData } from './boardManagedWeek'

// `holiday` 記録へ「休日設定で在庫へ返した控え」を焼き込む唯一の場所(2026-09-20)。
// 控えが無い(undefined)ときはフィールドを付けない＝**旧データと同じ形**にする(付ける/付けないの差だけで
// 「巻き戻せる記録か」を判別するため。空オブジェクトを入れると旧データと区別できなくなる)。
function withHolidayStockReturnStamp(record: StudentStatusEntry, stamp: HolidayStockReturnStamp | undefined): StudentStatusEntry {
  return stamp ? { ...record, holidayStockReturn: stamp } : record
}

// 休日設定(D5・オーナー確定 2026-09-16)で、机1つ分の中身を**記録として残す**純関数。
// 従来は `desk.statusSlots = undefined; desk.lesson = undefined` で全部消していたため、
// 「誰がその日に何を予定していたか」「誰が休んだ/出席していたか」が盤面からも日程表からも消えていた。
//
// ⚠️ **この関数は在庫台帳(ledgers)を一切触らない。** 在庫会計は必ず先に
//    `reconcileHolidayDeskStockReturns` が済ませ、この関数はその結果を「表示」へ写すだけ。
//    ここで会計を足すと INV-06(在庫の実態一致)違反になる。呼ぶ順序は「在庫戻し → 記録変換」で固定。
//
// 変換規則(§2-4):
//   - 既存の出欠記録 moved / absent … **そのまま残す**(会計済み。moved は移動先が、absent は台帳が持つ)。
//   - 既存の出欠記録 attended / absent-no-makeup … 在庫へ返し終えた＝会計を持たないので `holiday` へ変換
//     (id は保持。解除・監査で同一性を追えるようにするため)。
//   - 配置(lesson.studentSlots)の生徒 … `holiday` の表示専用記録を作る。ただし**同じ index に既存の
//     出欠記録があるときは既存を優先**する(会計を持つ記録を表示専用の記録で上書きしない)。
//   - 体験(trial) … 記録を作らない(日程表に載らず在庫も持たないため)。
//   - `enabled=false`(機能フラグ OFF) … 従来どおり全消去。既存の挙動と完全に一致させる。
//
// ★2026-09-20(オーナー確定・休日解除は逆操作): 作った `holiday` 記録に、直前の会計点が返した内容の控え
//   (`stockReturns` = `reconcileHolidayDeskStockReturns` の `stockReturnStamps`)を焼き込む。**台帳は触らない**
//   (控えを持つだけ)。控えが無い記録は解除で席へ戻さない(この改定より前のデータ＝巻き戻せない・安全側)。
export function convertHolidayDeskEntriesToRecords(params: {
  desk: DeskCell
  cell: SlotCell
  enabled: boolean
  stockReturns?: {
    placementStamps: Array<HolidayStockReturnStamp | undefined>
    statusStamps: Array<HolidayStockReturnStamp | undefined>
  }
}) {
  const { desk, cell, enabled, stockReturns } = params
  if (!enabled) {
    desk.statusSlots = undefined
    desk.lesson = undefined
    return
  }

  const nextStatusSlots: [StudentStatusEntry | null, StudentStatusEntry | null] = [null, null]
  for (let studentIndex = 0; studentIndex < 2; studentIndex += 1) {
    const existing = desk.statusSlots?.[studentIndex] ?? null
    if (existing) {
      nextStatusSlots[studentIndex] = HOLIDAY_RECORD_CONVERTED_STATUSES.has(existing.status)
        ? withHolidayStockReturnStamp({ ...existing, status: 'holiday' }, stockReturns?.statusStamps[studentIndex])
        : { ...existing }
      continue
    }
    const student = desk.lesson?.studentSlots[studentIndex] ?? null
    if (!student) continue
    if (student.lessonType === 'trial') continue
    nextStatusSlots[studentIndex] = withHolidayStockReturnStamp(
      buildStudentStatusEntry(student, cell, desk, 'holiday'),
      stockReturns?.placementStamps[studentIndex],
    )
  }

  desk.statusSlots = nextStatusSlots.some((entry) => entry) ? nextStatusSlots : undefined
  desk.lesson = undefined
}

// 休日解除で復元できなかった理由(メッセージと確認ダイアログに出す)。
//   'legacy-record'    … 控え(holidayStockReturn)が無い旧データ。巻き戻し量が決められないので触らない。
//   'seat-taken'       … 休日中/解除後にその席へ別の生徒が入っている。上書きしない。
//   'no-companion'     … 戻す席が同席不可で閉じている（隣の生徒に印・§11）。閉じた席へは戻さない（保留マップがあれば同じ机の下段へ）。
//   'makeup-in-record' … 休日で出た振替を別日に組み、そこに出欠記録が付いている(実施済み)。授業を消さない。
export type HolidayReleaseSkipReason = 'legacy-record' | 'seat-taken' | 'makeup-in-record' | 'no-companion'

export type HolidayReleaseRemovedMakeup = {
  studentName: string
  dateKey: string
  slotNumber: number
  lessonType: 'makeup' | 'special'
}

export type HolidayReleaseRestorationResult = {
  nextWeeks: SlotCell[][]
  ledgers: HolidayStockLedgers
  /** 席へ戻した生徒の表示名(件数とメッセージに使う)。 */
  restoredStudentNames: string[]
  /**
   * 席へ戻した通常授業の抑止キー。呼び出し側は**このキーを抑止へ積まない/既にあれば外す**。
   * ★積んだままにすると、再マージ(mergeManagedWeek)でテンプレ授業が抑止され、盤面に戻した通常授業が
   *   「テンプレに無い managed lesson」として落とされて消える(INV-12/INV-03 の穴)。
   */
  restoredOccurrenceKeys: string[]
  /** 別日に組まれていて消した振替/講習コマ。 */
  removedMakeups: HolidayReleaseRemovedMakeup[]
  skipped: Array<{ studentName: string; reason: HolidayReleaseSkipReason }>
  /**
   * 決定記録 48（2026-10-25・(b)-2・templateDiffApply の教室だけ）: 戻す席に別の生徒が居たので、その机の**下段（保留・緑）**へ戻した生徒の表示名。
   * 在庫の巻き戻し・別日のコマの削除は席へ戻したときと同じ（下段の授業も在庫・回数に数える＝INV-06）。restoredStudentNames には含めない。
   */
  pendingRestoredStudentNames: string[]
  /**
   * 決定記録 59（2026-11-01・オーナー決定「広げる」・(b)-2）: 戻す席に**手入力の印の生徒**が居たので、その生徒を同じ机・同じ席の下段（保留・緑）へ残し、
   * 戻す通常授業を席（上段）へ置いた机の、下段へ残した生徒の表示名（「上段＝テンプレ／下段＝手入力」）。戻した生徒は restoredStudentNames に入る。
   */
  displacedOccupantNames: string[]
  /** 下段へ戻した結果の保留マップ（保留マップを渡したときだけ。変化が無ければ入力と同じ参照）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
}

// 「休日設定で出た未消化を、別日に組んだコマ」を探す。origin の一致条件は控え(stamp)の日付＋時限で、
// 在庫キー(振替=生徒×科目 / 講習=生徒×科目×講習期間)も突き合わせる。
// ★素朴に「日付だけ」で探すと同じ日付の別 origin(同日2コマ)を取り違えるので、時限が分かるときは時限一致を優先する
//   (resolveRemainingOriginToken と同じ「行自身の値で照合する」方針)。
// ★出欠記録(statusSlots)側に一致するコマがあれば `blocked`。実施済み(出席・休み・振無休)の授業は消さない。
//   moved / holiday は会計を持たない表示専用記録なので無視する(移動先の配置が別に見つかる)。
function findHolidayReleaseMakeupConsumption(params: {
  weeks: SlotCell[][]
  releasedDateKey: string
  stamp: HolidayStockReturnStamp
  record: StudentStatusEntry
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
}): { blocked: boolean; placement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null } {
  const { weeks, releasedDateKey, stamp, record, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  const originDateKey = stamp.originDateKey
  if (!originDateKey) return { blocked: false, placement: null }

  const expectedLessonType = stamp.kind === 'lecture' ? 'special' : 'makeup'
  const expectedStockKey = stamp.kind === 'lecture'
    ? buildLectureStockKey(resolveLectureStockStudentKey(record, managedStudentByAnyName, resolveDisplayName), record.subject, record.specialSessionId)
    : buildMakeupStockKey(resolveStockId(record as unknown as StudentEntry), record.subject)

  const matches = (entry: Pick<StudentEntry, 'name' | 'subject' | 'lessonType' | 'managedStudentId' | 'makeupSourceDate' | 'makeupSourceLabel' | 'specialSessionId' | 'manualAdded'>) => {
    if (entry.lessonType !== expectedLessonType) return false
    // ★手動追加（manualAdded）のコマは在庫を消費した配置ではないので「別日に組んだコマ」の候補にしない（regression-reviewer L-3・2026-10-07）。
    //   2026-10-07 以降は手動追加の振替にも 'makeup' の控えが付くため、同じ振替元日・同じ在庫キーの別日の手動追加コマを取り違えて消しうる。
    if (entry.manualAdded) return false
    if (entry.makeupSourceDate !== originDateKey) return false
    const stockKey = stamp.kind === 'lecture'
      ? buildLectureStockKey(resolveLectureStockStudentKey(entry, managedStudentByAnyName, resolveDisplayName), entry.subject, entry.specialSessionId)
      : buildMakeupStockKey(resolveStockId(entry as StudentEntry), entry.subject)
    return stockKey === expectedStockKey
  }
  const isExactSlot = (entry: { makeupSourceLabel?: string }) => (
    stamp.originSlotNumber != null && parseOriginSlotNumber(entry.makeupSourceLabel) === stamp.originSlotNumber
  )

  let fallbackPlacement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null = null
  let exactPlacement: { desk: DeskCell; studentIndex: number; cell: SlotCell; entry: StudentEntry } | null = null

  for (const week of weeks) {
    for (const cell of week) {
      if (cell.dateKey === releasedDateKey) continue // 解除する日そのもの(戻した席)は「別日」ではない
      for (const desk of cell.desks) {
        for (const statusEntry of desk.statusSlots ?? []) {
          if (!statusEntry) continue
          if (isStaleSeatMarkerStatus(statusEntry.status)) continue // moved / holiday は会計を持たない
          if (matches(statusEntry)) return { blocked: true, placement: null }
        }
        const studentSlots = desk.lesson?.studentSlots ?? []
        for (let studentIndex = 0; studentIndex < studentSlots.length; studentIndex += 1) {
          const entry = studentSlots[studentIndex]
          if (!entry || !matches(entry)) continue
          const found = { desk, studentIndex, cell, entry }
          if (isExactSlot(entry)) exactPlacement = exactPlacement ?? found
          else fallbackPlacement = fallbackPlacement ?? found
        }
      }
    }
  }

  return { blocked: false, placement: exactPlacement ?? fallbackPlacement }
}

// INV-06 / spec-makeup-stock §B-2-2c(オーナー確定 2026-09-20): **休日解除は休日設定の逆操作**。
// 休日設定で作った `holiday` 記録の生徒を元の席へ戻し、設定時に在庫へ返した分を**控え(holidayStockReturn)
// どおりに**巻き戻し、その未消化を既に別日へ組んでいたらその振替/講習コマを盤面から消す(在庫は中立)。
//
// ★対称性の作り方(往復で台帳が完全一致する根拠):
//   - 振替(kind:'makeup') … 設定時に積んだ origin を1件外す。**別日のコマを消しても外す**
//     (振替の消化は盤面走査で決まるので、コマを消せば消化 −1・origin を外して ±0)。
//   - 講習(kind:'lecture') … 別日のコマを**消していないときだけ** −1 と origin 消費を積み直す。
//     消したときは「設定時の +1」と「別日配置の −1」が打ち消し合っているので台帳を触ってはいけない
//     (講習在庫はデルタ台帳＝盤面を走査しないため。触ると誤減する)。
//   - 未管理生徒の表示名フォールバックは**この休日設定で新規に足した分だけ**消す(`fallbackAdded`)。
// ★対象は `holiday` 記録だけ。`absent`(会計の根拠)・`moved`(移動先が会計を持つ)・他の記録は触らない。
// ★席が別の生徒で埋まっている/控えが無い旧データ/別日の振替に出欠記録が付いている場合は**復元しない**
//   (安全側。台帳も盤面も触らず記録を残し、件数だけ呼び出し側へ返す)。
// ⚠️ 呼び出しは休日解除ハンドラの1点だけ。再マージ effect や読込経路で走らせてはいけない(INV-03)。
export function computeHolidayReleaseRestoration(params: {
  weeks: SlotCell[][]
  dateKey: string
  ledgers: HolidayStockLedgers
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  /**
   * 決定記録 48（2026-10-25・spec-template-behavior §H Q42・機能フラグ templateDiffApply の教室だけ渡す）:
   * 戻す席に別の生徒が居る（'seat-taken'）とき、戻さずに記録を残す代わりに**その机の下段（保留・緑）へ戻す**（上段＝席に居る生徒）。
   * 在庫の巻き戻し・別日のコマの削除は席へ戻したときと同じ。null / 省略＝従来どおり（戻さず記録を残す・件数だけ知らせる）。
   */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 下段を作った日時（ISO）。省略時は現在時刻。 */
  createdAt?: string
  /** 機能フラグ templateDiffApply の教室だけ true（席へ戻した授業の抑止キーの決め方・権威関数 resolveSuppressedRegularLessonOccurrenceKeys）。 */
  templateOriginRules?: boolean
}): HolidayReleaseRestorationResult {
  const { dateKey, managedStudentByAnyName, resolveDisplayName, resolveStockId } = params
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  const pendingRestoredStudentNames: string[] = []
  const displacedOccupantNames: string[] = []
  const nextWeeks = cloneWeeks(params.weeks)
  let ledgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.ledgers.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.ledgers.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.ledgers.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.ledgers.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.ledgers.fallbackMakeupStudents },
  }
  const restoredStudentNames: string[] = []
  const restoredOccurrenceKeys: string[] = []
  const removedMakeups: HolidayReleaseRemovedMakeup[] = []
  const skipped: Array<{ studentName: string; reason: HolidayReleaseSkipReason }> = []

  const targets: Array<{ desk: DeskCell; studentIndex: number; record: StudentStatusEntry }> = []
  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey !== dateKey) continue
      for (const desk of cell.desks) {
        const statusSlots = desk.statusSlots ?? []
        for (let studentIndex = 0; studentIndex < statusSlots.length; studentIndex += 1) {
          const record = statusSlots[studentIndex]
          if (record?.status !== 'holiday') continue
          targets.push({ desk, studentIndex, record })
        }
      }
    }
  }

  const cellByDesk = new Map<DeskCell, { cell: SlotCell; deskIndex: number }>()
  for (const week of nextWeeks) for (const cell of week) cell.desks.forEach((desk, deskIndex) => cellByDesk.set(desk, { cell, deskIndex }))

  for (const { desk, studentIndex, record } of targets) {
    const studentName = resolveDisplayName(record.name)
    const stamp = record.holidayStockReturn
    if (!stamp) {
      skipped.push({ studentName, reason: 'legacy-record' })
      continue
    }
    // 決定記録 48（(b)-2）: 席に別の生徒が居るとき、保留マップを渡されていれば**その机の下段**へ戻す（上段＝席に居る生徒）。
    // 渡されていない（フラグ OFF）／同じ机の下段にも入らない（別の机へ勝手に逃がさない）ときは従来どおり戻さず記録を残す。
    // 下段へ入るかは在庫の巻き戻しより**前**に決める（入らないのに台帳だけ巻き戻さない）。placeIntoPendingLower は入力を変えない純関数。
    const seatTaken = Boolean(desk.lesson?.studentSlots[studentIndex])
    const restoredStudent = buildStudentEntryFromStatus(record)
    const location = cellByDesk.get(desk)
    // 同席不可（§11・Task 6）: 戻す席が閉じていれば戻さない（席が埋まっているときと同じく、保留マップがあれば同じ机の下段へ）。
    // ★閉じているかは**解除の前の机**で決める: 同じ机の 2 人（印のある生徒と隣）が両方とも休日の記録なら、休日設定の逆操作として 2 人とも戻す
    //   （先に戻した印のある生徒で隣の席が閉じたとみなさない）。
    const originalDesk = location ? params.weeks.flat().find((entry) => entry.id === location.cell.id)?.desks[location.deskIndex] : undefined
    const seatClosed = !seatTaken && isSeatClosedByNoCompanion(originalDesk, studentIndex)
    // 決定記録 59（オーナー決定 2026-11-01「広げる」・(b)-2）: 席に**手入力の印の生徒**が居るなら、緑 2 行の「上段＝テンプレ／下段＝手入力」を保つ＝
    // 戻す通常授業（テンプレの出現）を席（上段）へ置き、席に居た手入力の生徒を同じ机・同じ席の下段へ残す。押し出せるかの判定は Q40-2 の満席と同じ
    // 権威関数 planFullDeskDisplacement（手入力の印 studentHasManualMark・机がまだ保留でない・その席に出欠記録が無い）。戻す記録自身がその席の
    // 出欠記録（holiday）なので、判定にはその記録を外した机を渡す。対象は記録の席だけ（別の席の生徒は動かさない＝下段も同じ机・同じ席のときだけ）。
    // 席の生徒がテンプレの通常生徒（印なし）のときだけ、従来どおり戻す通常授業を下段へ（下の lowerPlacement・理由文で区別）。
    const displacementView = location
      ? { ...location.cell, desks: location.cell.desks.map((entry, index) => (index === location.deskIndex ? { ...desk, statusSlots: (desk.statusSlots ?? []).map((status, seat) => (seat === studentIndex ? null : status)) as DeskCell['statusSlots'] } : entry)) }
      : null
    const displacement = seatTaken && nextTemplatePendingDesks && location && displacementView
      ? planFullDeskDisplacement(displacementView, nextTemplatePendingDesks, location.deskIndex, studentIndex, dateKey)
      : null
    const displacedOccupant = displacement && displacement.seatIndex === studentIndex ? displacement.occupant : null
    const displacedPlacement = displacedOccupant && nextTemplatePendingDesks && location
      ? placeIntoPendingLower({
        cell: location.cell, pendingDesks: nextTemplatePendingDesks, preferredDeskIndex: location.deskIndex, preferredSeat: studentIndex, student: displacedOccupant,
        effectiveStartDate: dateKey, createdAt: params.createdAt ?? new Date().toISOString(), kind: 'holiday-release-displaced',
        note: `休日設定の解除（${dateKey}）で戻した通常授業がこの席に入るため、休みの間に手で置いた授業を下段（保留）に残しました。室長が採用か移動で片づけてください。`,
      })
      : null
    const restoreDisplacing = Boolean(displacedPlacement && location && displacedPlacement.deskIndex === location.deskIndex && displacedPlacement.seatIndex === studentIndex)
    // ★下段へ戻す授業には手入力の印（manualAdded）を付ける（regression-reviewer H-1・2026-10-25）: 下段の通常授業は印が無いと保留中の再保存（Q29）の
    //   候補から外れ、1 行に戻った後も Q21-8 の「印を持たない通常生徒を外す」で落ちる＝黙って消える。抑止キーを残したまま手で足し直した通常授業と同じ形
    //   （2026-10-07 の「手動追加の通常授業はテンプレの出現ではない」）にそろえる。会計: 削除時の −1 は手動追加と同じく積まない（INV-05・Q42-3・オーナー了承 2026-10-25＝決定記録 49。専用の印に分ける案は不採用）。
    const lowerStudent: StudentEntry = { ...restoredStudent, manualAdded: true }
    const seatUnavailable = seatTaken || seatClosed
    const lowerPlacement = seatUnavailable && !restoreDisplacing && nextTemplatePendingDesks && location
      ? placeIntoPendingLower({
        cell: location.cell, pendingDesks: nextTemplatePendingDesks, preferredDeskIndex: location.deskIndex, preferredSeat: studentIndex, student: lowerStudent,
        effectiveStartDate: dateKey, createdAt: params.createdAt ?? new Date().toISOString(), kind: 'holiday-release-seat-taken',
        note: seatClosed
          ? `休日設定の解除（${dateKey}）で戻す席が同席不可の席だったため、保留（下段）に戻しました。${NO_COMPANION_PENDING_GUIDANCE}`
          : `休日設定の解除（${dateKey}）で戻す席に別の生徒が居たため、保留（下段）に戻しました（席の生徒はテンプレの通常授業か、机が既に保留のため、戻す授業を下段にしました）。室長が動かすか採用で片づけてください。`,
      })
      : null
    const restoreToLower = Boolean(seatUnavailable && !restoreDisplacing && lowerPlacement && location && lowerPlacement.deskIndex === location.deskIndex)
    if (seatUnavailable && !restoreDisplacing && !restoreToLower) {
      skipped.push({ studentName, reason: seatTaken ? 'seat-taken' : 'no-companion' })
      continue
    }

    // 既に別日へ組んである振替/講習コマを探す(消せないものが見つかったら復元しない)。
    // ★`kind:'none'` も検査する(2026-09-20・INV-06 レビュー指摘): 'none' には「**在庫由来**の振替(休日設定では
    //   台帳を積まない＝配置が消えると台帳 origin が自動で再浮上する)」が含まれる。再浮上した分を別日へ
    //   組み直してから解除すると、別日のコマが残ったまま元の席も復活して **1 origin に 2 コマ**になる
    //   (INV-06 の在庫実態一致／INV-12 の一意性が崩れる)。控えに origin を持たないので、記録自身の
    //   `makeupSourceDate` / `makeupSourceLabel` を origin として同じ検査にかける(「行自身の値で照合する」方針)。
    //   手動追加(manualAdded)は在庫を消化していない＝再浮上しないので対象外(別日のコマを消してはいけない)。
    //   講習の 'none'(手動追加の講習)も在庫を経由していないので対象外。
    //   ★2026-10-07 以降の休日設定は手動追加にも 'makeup' / 'lecture' の控えを焼き込む(Issue #73・§B-2-2b)ので、
    //     ここへ来る「'none'＋manualAdded」はそれより前に休日設定した旧記録。返していないものを巻き戻してはいけないので据え置く。
    //   台帳は触らない: 別日のコマを消す ⇒ origin が再浮上 → 席を戻す ⇒ 再び消化 で ±0(在庫中立)。
    const consumptionStamp: HolidayStockReturnStamp | null = stamp.kind !== 'none'
      ? stamp
      : (record.lessonType === 'makeup' && record.makeupSourceDate && !record.manualAdded
        ? { kind: 'makeup', originDateKey: record.makeupSourceDate, originSlotNumber: parseOriginSlotNumber(record.makeupSourceLabel) ?? undefined }
        : null)
    const consumption = !consumptionStamp
      ? { blocked: false, placement: null }
      : findHolidayReleaseMakeupConsumption({
        weeks: nextWeeks,
        releasedDateKey: dateKey,
        stamp: consumptionStamp,
        record,
        managedStudentByAnyName,
        resolveDisplayName,
        resolveStockId,
      })
    if (consumption.blocked) {
      skipped.push({ studentName, reason: 'makeup-in-record' })
      continue
    }

    if (consumption.placement) {
      const { desk: placementDesk, studentIndex: placementIndex, cell: placementCell, entry } = consumption.placement
      removeStudentFromDeskLesson(placementDesk, placementIndex)
      removedMakeups.push({
        studentName,
        dateKey: placementCell.dateKey,
        slotNumber: placementCell.slotNumber,
        lessonType: entry.lessonType === 'special' ? 'special' : 'makeup',
      })
    }

    if (stamp.kind === 'makeup' && stamp.originDateKey) {
      const stockKey = buildMakeupStockKey(resolveStockId(record as unknown as StudentEntry), record.subject)
      ledgers = {
        ...ledgers,
        // 控えの時限を渡す＝休日設定で積んだ origin と同じ形のものだけを外す(同日2コマの取り違え防止)。
        manualMakeupAdjustments: removeMakeupOrigin(ledgers.manualMakeupAdjustments, stockKey, stamp.originDateKey, stamp.originSlotNumber),
      }
      if (stamp.fallbackAdded) {
        const { [stockKey]: _removed, ...restFallback } = ledgers.fallbackMakeupStudents
        ledgers = { ...ledgers, fallbackMakeupStudents: restFallback }
      }
    } else if (stamp.kind === 'lecture') {
      const lectureStockKey = buildLectureStockKey(
        resolveLectureStockStudentKey(record, managedStudentByAnyName, resolveDisplayName),
        record.subject,
        record.specialSessionId,
      )
      if (!consumption.placement) {
        // 別日に組み直していない＝設定時の「+1 と origin」がそのまま残っているので取り消す。
        // ★removeLectureStockCount は使わない(0以下でキーが消え配置済みが未消化に再出現する・負値デルタ台帳)。
        const reconsumed = reconsumeSessionLectureStock({
          manualLectureStockCounts: ledgers.manualLectureStockCounts,
          manualLectureStockOrigins: ledgers.manualLectureStockOrigins,
          stockKey: lectureStockKey,
          origin: {
            sessionId: record.specialSessionId,
            originDateKey: stamp.originDateKey,
            originSlotNumber: stamp.originSlotNumber,
          },
        })
        ledgers = {
          ...ledgers,
          manualLectureStockCounts: reconsumed.nextManualLectureStockCounts,
          manualLectureStockOrigins: reconsumed.nextManualLectureStockOrigins,
        }
      }
      if (stamp.fallbackAdded) {
        const { [lectureStockKey]: _removed, ...restFallback } = ledgers.fallbackLectureStockStudents
        ledgers = { ...ledgers, fallbackLectureStockStudents: restFallback }
      }
    }

    if (restoreToLower && lowerPlacement) {
      // 決定記録 48（(b)-2）: 席に別の生徒が居るので、その机の下段（保留・緑）へ戻す（上段＝席に居る生徒・記録は消す）。
      nextTemplatePendingDesks = lowerPlacement.nextPendingDesks
      setDeskStudentStatus(desk, studentIndex, null)
      pendingRestoredStudentNames.push(studentName)
    } else {
      if (restoreDisplacing && displacedPlacement && displacedOccupant) {
        // 決定記録 59（(b)-2）: 席に居た手入力の生徒を同じ机・同じ席の下段（保留・緑）へ残し、席は戻す通常授業で上書きする（上段＝テンプレ／下段＝手入力）。
        // もう一方の席が空なら lesson を記録の元の lesson id で作り直す（下の restoreStudentToDesk の再マージの畳み込みを効かせる・INV-12）。
        nextTemplatePendingDesks = displacedPlacement.nextPendingDesks
        displacedOccupantNames.push(resolveDisplayName(displacedOccupant.name))
        const otherSeatLive = (desk.lesson?.studentSlots ?? []).some((entry, seat) => seat !== studentIndex && Boolean(entry))
        if (!otherSeatLive) desk.lesson = undefined
        else if (desk.lesson) desk.lesson = { ...cloneDeskLesson(desk.lesson), studentSlots: desk.lesson.studentSlots.map((entry, seat) => (seat === studentIndex ? null : entry)) as [StudentEntry | null, StudentEntry | null] }
      }
      // 席へ戻す(記録は消す)。lesson は記録が持つ元の lesson id で作り直すので、テンプレ再マージは
      // lessonId 一致で同じ授業として畳める＝同じ生徒が同じコマに二重に出ない(INV-12)。
      restoreStudentToDesk(desk, studentIndex, record)
      setDeskStudentStatus(desk, studentIndex, null)
    }
    // ★手動追加(manualAdded)の通常授業はテンプレの出現(occurrence)ではないので抑止キーを返さない(兄弟監査 2026-10-07・INV-12/INV-03)。
    //   返すと、同じ生徒×科目×日付×時限のテンプレ授業を「削除」して手動で足し直していた席で、解除がその削除の抑止を外し、
    //   再マージでテンプレ授業が復活して手動追加と二重に出る。手動追加の席はテンプレ側の抑止に触れず戻すだけでよい。
    // ★下段へ戻した通常授業の抑止キーは**外さない**（決定記録 48・(b)-2）: 上段には別の生徒が居るので、抑止を外すと再マージがテンプレの授業を
    //   別の空き机へ置き、下段と 2 か所になる（INV-12）。下段が 1 行に戻る（Q28）ときは机の授業として戻るので抑止はそのままでよい。
    // INV-12（2026-11-07）: 科目だけ編集したテンプレの授業はテンプレの科目のキーも返す（フラグ OFF）。返さないと解除がテンプレの科目のキーを
    //   新たに積み（resolveHolidayReleaseSuppressedOccurrences）、戻した授業がテンプレの席ごと抑止されて再マージで消える。
    const occurrenceKeys = restoredStudent.manualAdded || restoreToLower
      ? null
      : resolveSuppressedRegularLessonOccurrenceKeys(restoredStudent, record.dateKey, record.slotNumber, { templateOriginRules: Boolean(params.templateOriginRules) })
    if (occurrenceKeys) restoredOccurrenceKeys.push(...occurrenceKeys)
    if (!restoreToLower) restoredStudentNames.push(studentName)
  }

  return { nextWeeks, ledgers, restoredStudentNames, restoredOccurrenceKeys, removedMakeups, skipped, pendingRestoredStudentNames, displacedOccupantNames, ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}) }
}

const HOLIDAY_RELEASE_SKIP_LABELS: Record<HolidayReleaseSkipReason, string> = {
  'legacy-record': 'この機能より前に作られた記録のため',
  'seat-taken': '席に別の生徒がいるため',
  'makeup-in-record': '別日に組んだコマに出欠記録があるため',
  'no-companion': '同席不可の席のため',
}

// 休日解除で戻せなかった理由を室長向けの1行にまとめる(確認ダイアログと完了メッセージで共有)。
export function summarizeHolidayReleaseSkips(skipped: Array<{ reason: HolidayReleaseSkipReason }>) {
  const counts = new Map<HolidayReleaseSkipReason, number>()
  for (const entry of skipped) counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1)
  return Array.from(counts.entries())
    .map(([reason, count]) => `${HOLIDAY_RELEASE_SKIP_LABELS[reason]}${count}件`)
    .join('・')
}

// ── 退塾スイープ(オーナー確定 2026-09-20・確認リスト b-2) ──────────────────────────────────────
// 基本データの「退塾」ボタンを押した生徒の **fromDateKey(= max(退塾日, 今日[JST])) 以降**の盤面の痕跡を消し切る純関数。
// 消すもの: その生徒の席(studentSlots ＝ 手で置いた講習・振替・増コマ・体験・手動追加・移動、通常授業も)と出欠記録(statusSlots)。
//   ・通常授業(テンプレ由来)は stripWithdrawnStudentsFromBoardWeek も剥がす。ここで消すのは二重の安全網で、
//     手動追加・同日移動など**剥がしの対象外**の通常授業もここで消える(オーナー確定 2026-09-20)。
// ★昨日以前のセルには一切触らない(出欠記録は請求・通常授業履歴の根拠)。変更が無かったセル・週は**同じ参照**で返す
//   (呼び出し側は changed=false なら commitWeeks しない ＝ 空の Undo を積まない)。
// ★他の生徒の席・講師(manualTeacher)・メモは不変。席が空いた机の講師は既存の削除系(handleDeleteStudent)と同じく
//   触らない(INV-01: 講師の帰属をこの掃除で動かさない)。
// ★在庫(INV-06): **未消化へは戻さない**。台帳(manualMakeupAdjustments / manualLectureStockCounts)へは一切足さず、
//   「破棄前に台帳へ確定」(materializeDisplacedStatusEntryIntoLedgers)もしない。代わりに、**席・記録を消したことで
//   在庫が湧く分だけ**抑止(suppressedMakeupOrigins)へ積む:
//     - 振替コマ(makeup・makeupSourceDate あり) … 盤面から外れると消化(collectMakeupUsageByKey)が減って台帳 origin が
//       再浮上し未消化 +1 になるので、その振替元日を抑止する(1コマ削除 handleDeleteStudent と同じ流儀＝日付ワイルドカード)。
//       manualAdded の振替と、消化に数えない記録(absent / holiday)は再浮上しないので積まない。
//     - 通常授業 … 後からその日を休日設定したときの自動計上(computeAutomaticShortageOrigins)が湧かないよう元の通常授業日を
//       抑止する(Issue #58 の全コマ削除と同じ)。★absent / moved / holiday の記録には積まない
//       (立っている在庫や移動先が持つ会計を消す誤減になる ＝ collectClearedDayMakeupSuppressions と同じ guard)。
//   ★抑止は**日付だけ**(時限なしのワイルドカード)で積む: 1コマ削除 handleDeleteStudent と同じ流儀。時限つきで積むと、
//     台帳側が時限なしトークンの origin(旧データ・日付だけの手動調整)に当たらず未消化が湧く(誤増)。同じ日の別コマの
//     origin まで巻き込む可能性はあるが、キーは「その生徒×科目」なので他の生徒には及ばず、退塾で消し切る意図にも沿う。
//     - 講習(special) … 残数は提出希望数 ± manualLectureStockCounts のデルタ台帳だけで決まり盤面を走査しないので、
//       席を消しても未消化講習は増えない(希望数 scheduleCountAdjustments / specialSessions も触らない＝オーナー確定)。
//       体験(trial)・増コマ(extra)は在庫を持たない。
// ★spec-template-behavior Q31（Issue #72・第 1 段 (C)）: テンプレ差分反映の保留（2 行）の**下段の生徒・記録も同じ規則で消す**
//   （templatePendingDesks を渡したときだけ。在庫は上と同じ＝未消化へ戻さず、湧く分だけ抑止へ積む。下段の振替は消化に数えている
//   〔resolveMakeupScanWeeks〕ので、消すと origin が再浮上する＝盤面の振替コマと同じく振替元日を抑止する）。下段に生きている生徒が
//   いなくなった机は、確定（commitWeeks）の中の Q28 で 1 行へ戻る。消したのは盤面の席・記録と同じく件数に数える。
export type StudentWithdrawSweepOutcome = {
  changed: boolean
  nextWeeks: SlotCell[][]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  /** 保留マップ（templatePendingDesks を渡したときだけ。変化が無ければ入力と同じ参照）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
  removedSeatCount: number
  removedStatusCount: number
  /**
   * 消した席・出欠記録 1 件ずつ(退塾取消の確認画面の「戻らない授業」・2026-11-05)。件数は removedSeatCount + removedStatusCount と同じ。
   * 表示のための写しで台帳ではない(在庫・請求の計算には使わない)。
   */
  removedLessons: StudentWithdrawRemovedLesson[]
}

export function computeStudentWithdrawSweep(params: {
  weeks: SlotCell[][]
  /** 名簿(managedStudentId を持たない古い席を「名簿で一意な名前」で拾うため)。 */
  students: ReadonlyArray<StudentRow>
  studentId: string
  fromDateKey: string
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
  /** Q31: 保留の下段も消す（機能フラグ templateDiffApply ON の教室だけ渡す）。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
}): StudentWithdrawSweepOutcome {
  const { weeks, students, studentId, fromDateKey, resolveStockId } = params
  const unchanged: StudentWithdrawSweepOutcome = {
    changed: false,
    nextWeeks: weeks,
    nextSuppressedMakeupOrigins: params.suppressedMakeupOrigins,
    ...(params.templatePendingDesks ? { nextTemplatePendingDesks: params.templatePendingDesks } : {}),
    removedSeatCount: 0,
    removedStatusCount: 0,
    removedLessons: [],
  }
  if (!studentId || !fromDateKey) return unchanged

  // 生徒の同一性は保護者連絡の自動処理と同じ決め方(managedStudentId 最優先・無ければ名簿で一意な名前)。
  const ownerByName = buildUniqueNameOwnerMap(students)
  const owns = (entry: Pick<StudentEntry, 'managedStudentId' | 'name'> | null | undefined) => (
    Boolean(entry && isBoardStudentOwnedBy(entry, studentId, ownerByName))
  )
  const isSweepTargetCell = (cell: SlotCell) => Boolean(cell.dateKey) && cell.dateKey >= fromDateKey
  const cellHasTrace = (cell: SlotCell) => cell.desks.some((desk) => (
    (desk.lesson?.studentSlots ?? []).some((student) => owns(student))
    || (desk.statusSlots ?? []).some((entry) => owns(entry))
  ))

  let removedSeatCount = 0
  let removedStatusCount = 0
  const removedLessons: StudentWithdrawRemovedLesson[] = []
  const recordRemovedSeat = (seat: StudentEntry, dateKey: string, slotNumber: number) => {
    removedLessons.push({ dateKey, slotNumber, kind: 'seat', lessonType: seat.lessonType, subject: seat.subject })
  }
  const recordRemovedStatus = (statusEntry: StudentStatusEntry, dateKey: string, slotNumber: number) => {
    removedLessons.push({ dateKey, slotNumber, kind: 'status', lessonType: statusEntry.lessonType, subject: statusEntry.subject, status: statusEntry.status })
  }
  let nextSuppressedMakeupOrigins = params.suppressedMakeupOrigins
  const appendedSuppressionTokens = new Set<string>()
  // 席・記録 1 件分の抑止(上のコメントの表がそのまま条件)。status は出欠記録を消すときだけ渡す。
  const suppressForRemovedEntry = (entry: StudentEntry, cellDateKey: string, status?: StudentStatusKind) => {
    const originDate = entry.lessonType === 'makeup'
      ? (entry.manualAdded || status === 'absent' || status === 'holiday' ? '' : entry.makeupSourceDate ?? '')
      : entry.lessonType === 'regular'
        ? (status === 'absent' || status === 'moved' || status === 'holiday' ? '' : resolveOriginalRegularDate(entry, cellDateKey))
        : ''
    if (!originDate) return
    const stockKey = buildMakeupStockKey(resolveStockId(entry), entry.subject)
    const token = `${stockKey}|${originDate}`
    if (appendedSuppressionTokens.has(token)) return
    appendedSuppressionTokens.add(token)
    nextSuppressedMakeupOrigins = appendMakeupOrigin(nextSuppressedMakeupOrigins, stockKey, originDate)
  }

  let changed = false
  const nextWeeks = weeks.map((week) => {
    let weekChanged = false
    const nextWeek = week.map((cell) => {
      if (!isSweepTargetCell(cell) || !cellHasTrace(cell)) return cell
      weekChanged = true
      changed = true
      const nextCell = cloneSlotCell(cell)
      for (const desk of nextCell.desks) {
        // 席: index を先に集めてから削る(removeStudentFromDeskLesson が最後の1人で lesson を落とすため)。
        const ownedSeatIndexes = (desk.lesson?.studentSlots ?? [])
          .map((student, studentIndex) => (owns(student) ? studentIndex : -1))
          .filter((studentIndex) => studentIndex >= 0)
        for (const studentIndex of ownedSeatIndexes) {
          const seat = desk.lesson?.studentSlots[studentIndex]
          if (!seat) continue
          suppressForRemovedEntry(seat, nextCell.dateKey)
          recordRemovedSeat(seat, nextCell.dateKey, nextCell.slotNumber)
          removeStudentFromDeskLesson(desk, studentIndex)
          removedSeatCount += 1
        }
        // 出欠記録: 同じ机の他の生徒の記録は残す(setDeskStudentStatus が全部 null なら statusSlots を落とす)。
        const ownedStatusIndexes = (desk.statusSlots ?? [])
          .map((entry, statusIndex) => (owns(entry) ? statusIndex : -1))
          .filter((statusIndex) => statusIndex >= 0)
        for (const statusIndex of ownedStatusIndexes) {
          const statusEntry = desk.statusSlots?.[statusIndex]
          if (!statusEntry) continue
          suppressForRemovedEntry(buildStudentEntryFromStatus(statusEntry), nextCell.dateKey, statusEntry.status)
          recordRemovedStatus(statusEntry, nextCell.dateKey, nextCell.slotNumber)
          setDeskStudentStatus(desk, statusIndex, null)
          removedStatusCount += 1
        }
      }
      return nextCell
    })
    return weekChanged ? nextWeek : week
  })

  // Q31: 保留の下段（盤面のセルの日付で消去開始日以降のものだけ。孤児キーは日付が決まらないので触らない＝Q24-5）。
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  if (params.templatePendingDesks && hasTemplatePendingDesks(params.templatePendingDesks)) {
    const dateKeyByCellId = new Map<string, string>()
    // 退塾取消(2026-11-05): 下段から消した分の時限も「戻らない授業」に載せるため、キーのコマの時限も引く。
    const slotNumberByCellId = new Map<string, number>()
    for (const week of weeks) {
      for (const cell of week) {
        dateKeyByCellId.set(cell.id, cell.dateKey)
        slotNumberByCellId.set(cell.id, cell.slotNumber)
      }
    }
    let pendingChanged = false
    const updated: TemplatePendingDeskMap = {}
    for (const [key, pending] of Object.entries(params.templatePendingDesks)) {
      const parsed = parseTemplatePendingDeskKey(key)
      const cellDateKey = parsed ? dateKeyByCellId.get(parsed.cellId) : undefined
      const cellSlotNumber = parsed ? slotNumberByCellId.get(parsed.cellId) ?? 0 : 0
      const lower = pending.lower
      const ownedSeatIndexes = (lower.lesson?.studentSlots ?? []).map((student, index) => (owns(student) ? index : -1)).filter((index) => index >= 0)
      const ownedStatusIndexes = (lower.statusSlots ?? []).map((entry, index) => (owns(entry) ? index : -1)).filter((index) => index >= 0)
      if (!cellDateKey || cellDateKey < fromDateKey || (ownedSeatIndexes.length === 0 && ownedStatusIndexes.length === 0)) {
        updated[key] = pending
        continue
      }
      pendingChanged = true
      let nextEntry = pending
      if (ownedSeatIndexes.length > 0) {
        for (const index of ownedSeatIndexes) {
          const seat = lower.lesson?.studentSlots[index]
          if (!seat) continue
          suppressForRemovedEntry(seat, cellDateKey)
          recordRemovedSeat(seat, cellDateKey, cellSlotNumber)
        }
        nextEntry = removeTemplatePendingLowerStudents(nextEntry, ownedSeatIndexes).nextEntry
        removedSeatCount += ownedSeatIndexes.length
      }
      if (ownedStatusIndexes.length > 0) {
        const statusSlots = [...(nextEntry.lower.statusSlots ?? [null, null])] as [StudentStatusEntry | null, StudentStatusEntry | null]
        for (const index of ownedStatusIndexes) {
          const statusEntry = statusSlots[index]
          if (!statusEntry) continue
          suppressForRemovedEntry(buildStudentEntryFromStatus(statusEntry), cellDateKey, statusEntry.status)
          recordRemovedStatus(statusEntry, cellDateKey, cellSlotNumber)
          statusSlots[index] = null
          removedStatusCount += 1
        }
        const nextLower = { ...nextEntry.lower }
        if (statusSlots[0] || statusSlots[1]) nextLower.statusSlots = statusSlots
        else delete nextLower.statusSlots
        nextEntry = { ...nextEntry, lower: nextLower }
      }
      updated[key] = nextEntry
    }
    if (pendingChanged) {
      changed = true
      nextTemplatePendingDesks = updated
    }
  }
  if (!changed) return unchanged

  return {
    changed: true,
    nextWeeks,
    nextSuppressedMakeupOrigins,
    ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}),
    removedSeatCount,
    removedStatusCount,
    removedLessons,
  }
}

export type StudentWithdrawSweepBatch = {
  changed: boolean
  nextWeeks: SlotCell[][]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  /** Q31: 保留マップ（templatePendingDesks を渡したときだけ）。 */
  nextTemplatePendingDesks?: TemplatePendingDeskMap
  /** 実際に何かを消した生徒だけ(メッセージ・操作ログ用)。 */
  results: Array<{ studentId: string; displayName: string; fromDateKey: string; removedSeatCount: number; removedStatusCount: number; removedLessons: StudentWithdrawRemovedLesson[] }>
  /** 検出した対象集合の署名(同一マウント内での二重実行を抑える副ガード用。対象 0 なら空文字)。 */
  signature: string
}

// 退塾スイープの1回分(検出 → 対象者ぶんの掃除)をまとめた純関数。盤面の effect はこれを呼んで
// commitWeeks / 操作ログ / メッセージだけを担う(巨大コンポーネントのクロージャを検証できるようにするため)。
//
// ★★ 掃除の入力は「**再マージ適用後**の最新 weeks」にする(2026-09-21・レビュー指摘・INV-02) ★★
//   再マージ effect(deps に students・`setWeeks(updater)` で最新 weeks に適用)と、この掃除(commitWeeks へ
//   **明示値**を渡す)は、基本データから戻った同じ flush で走る。掃除が「その render の古い weeks」から作った
//   配列を commit すると、同じ flush で再マージが加えた変更(例: **別の生徒の表示名の直し**)が落ちた盤面が
//   そのまま自動保存に載る(= 保存された盤面から改名が消える)。そこで掃除も**同じ合成関数**
//   remergeBoardWeeksWithManagedData を先に通し、「再マージ済みの盤面」を土台に掃除して commit する。
//   再マージは冪等(読込時にも同じ関数を通してある)なので、掃除だけのときに余計な差分は生まれない。
//   ※820365d で消えた注意書きの論点をここへ復活させたもの。再マージ側の実装(入口・適用のしかた)を変えるときは
//     必ずここも合わせて見直す。合成関数を経路ごとに書き写すと、この同一性が静かに壊れる。
export function applyStudentWithdrawSweepToBoard(params: {
  weeks: SlotCell[][]
  students: StudentRow[]
  teachers: TeacherRow[]
  regularLessons: RegularLessonRow[]
  classroomSettings: ClassroomSettings
  suppressedRegularLessonOccurrences: string[]
  suppressedMakeupOrigins: MakeupOriginMap
  todayKey: string
  resolveStockId: (student: StudentEntry) => string
  /** Q31: 保留の下段も検出・掃除の対象にする（機能フラグ templateDiffApply ON の教室だけ渡す。OFF は null＝従来どおり）。 */
  templatePendingDesks?: TemplatePendingDeskMap | null
  /** 第 2 版: 再マージに §2-2〜§2-4 の規則を当てる（機能フラグ templateDiffApply ON の教室だけ true・再マージ effect と同じ入力にする）。 */
  templateOriginRulesEnabled?: boolean
}): StudentWithdrawSweepBatch {
  const unchanged: StudentWithdrawSweepBatch = {
    changed: false,
    nextWeeks: params.weeks,
    nextSuppressedMakeupOrigins: params.suppressedMakeupOrigins,
    ...(params.templatePendingDesks ? { nextTemplatePendingDesks: params.templatePendingDesks } : {}),
    results: [],
    signature: '',
  }
  if (params.students.length === 0) return unchanged

  const remergedWeeks = remergeBoardWeeksWithManagedData(params.weeks, {
    classroomSettings: params.classroomSettings,
    teachers: params.teachers,
    students: params.students,
    regularLessons: params.regularLessons,
    suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    todayKey: params.todayKey,
    templateOriginRules: params.templateOriginRulesEnabled ? { pendingDesks: params.templatePendingDesks ?? null } : null,
  })
  const targets = collectStudentWithdrawSweepTargets({ weeks: remergedWeeks, students: params.students, todayKey: params.todayKey, templatePendingDesks: params.templatePendingDesks })
  if (targets.length === 0) return unchanged
  const signature = targets.map((target) => `${target.studentId}@${target.fromDateKey}`).join(',')

  let nextWeeks = remergedWeeks
  let nextSuppressedMakeupOrigins = params.suppressedMakeupOrigins
  let nextTemplatePendingDesks = params.templatePendingDesks ?? undefined
  let changed = false
  const results: StudentWithdrawSweepBatch['results'] = []
  for (const target of targets) {
    const sweep = computeStudentWithdrawSweep({
      weeks: nextWeeks,
      students: params.students,
      studentId: target.studentId,
      fromDateKey: target.fromDateKey,
      suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
      resolveStockId: params.resolveStockId,
      templatePendingDesks: nextTemplatePendingDesks,
    })
    if (!sweep.changed) continue
    changed = true
    nextWeeks = sweep.nextWeeks
    nextSuppressedMakeupOrigins = sweep.nextSuppressedMakeupOrigins
    if (sweep.nextTemplatePendingDesks) nextTemplatePendingDesks = sweep.nextTemplatePendingDesks
    results.push({
      studentId: target.studentId,
      displayName: target.displayName,
      fromDateKey: target.fromDateKey,
      removedSeatCount: sweep.removedSeatCount,
      removedStatusCount: sweep.removedStatusCount,
      removedLessons: sweep.removedLessons,
    })
  }
  // 掃除で何も消えなかったときは盤面を差し替えない(再マージだけの差分を userInitiated な commit に載せない
  // ＝開いただけで未保存にしない。再マージ自体は再マージ effect が受動 publish で反映する)。
  if (!changed) return { ...unchanged, signature }
  return { changed: true, nextWeeks, nextSuppressedMakeupOrigins, ...(nextTemplatePendingDesks ? { nextTemplatePendingDesks } : {}), results, signature }
}

// ユーザーが講師メニューで講師を削除したときの tombstone(handleDeleteTeacher)。
// 講習登録(schedule-registration)の机を消した場合だけ講習IDを tombstone に残し、
// reconcileSubmittedTeacherPlacements が「室長が外した」と判別できるようにする(2026-09-14・INV-02)。
// 丸ごと振替の tombstone は講師ブロックごと移動先へ運ぶので対象外(applyDeletedTeacherTombstone のまま)。
export function applyUserDeletedTeacherTombstone(desk: DeskCell) {
  const deletedSessionId = desk.teacherAssignmentSource === 'schedule-registration' ? desk.teacherAssignmentSessionId : undefined
  applyDeletedTeacherTombstone(desk, desk.teacher)
  desk.teacherAssignmentSessionId = deletedSessionId
}

/**
 * 休日設定で、そのコマに残っている「編集」で科目だけ変えたテンプレの通常授業（席・出欠記録〔休み・振無休・出席・別の日へ動かした移動元〕）のテンプレの科目の
 * 振替の抑止を立てる（INV-06・2026-11-07 兄弟監査・ensureTemplateSubjectMakeupSuppression を通す）。休日設定は席の授業を今の科目（国）で未消化へ返し、
 * 未消化の計算はテンプレ行（数）からその日の休日の自動発生を立てるので、修正前に科目を変えた授業（抑止なし）を外さずに休日にすると 1 コマが 国 と 数 の 2 件、
 * 別の日へ動かしてから元の日を休日にすると 0 のはずが 数 の 1 件になっていた（オーナー確定「その時コマ表に入っていた科目で数える」）。
 * ★今の科目の台帳・抑止には触れない（返却は reconcileHolidayDeskStockReturns の仕事）。表示専用の holiday 記録は見ない（前の休日設定で返し終えた）。
 * ★休日解除（computeHolidayReleaseRestoration）では外さない: 席へ戻るのは 国 の授業なので、抑止が残るのが「科目がテンプレと違えば抑止 1 件」の規則どおり
 *   （「編集」でテンプレの科目へ戻したとき applyStudentEdit が外す）。
 * ★moved の記録にも積むが、今の科目とは別のキー（テンプレの科目）なので collectClearedDayMakeupSuppressions の moved のガード（INV 監査 2026-08-29）とぶつからない。
 */
export function collectHolidayTemplateSubjectSuppressions(params: {
  cell: SlotCell
  suppressedMakeupOrigins: MakeupOriginMap
  resolveStockId: (student: StudentEntry) => string
}): MakeupOriginMap {
  const { cell, resolveStockId } = params
  let next = params.suppressedMakeupOrigins
  for (const desk of cell.desks) {
    for (const student of desk.lesson?.studentSlots ?? []) {
      if (student) next = ensureTemplateSubjectMakeupSuppression(next, student, cell.dateKey, cell.slotNumber, resolveStockId)
    }
    for (const statusEntry of desk.statusSlots ?? []) {
      if (!statusEntry || statusEntry.status === 'holiday') continue
      next = ensureTemplateSubjectMakeupSuppression(next, buildStudentEntryFromStatus(statusEntry), cell.dateKey, cell.slotNumber, resolveStockId)
    }
  }
  return next
}

/**
 * 日付メニュー「生徒を空にする」（handleClearStudentsOnDate）の本体（純関数・2026-11-07 にハンドラから挙動不変で切り出し・入力は変えない）。
 * 会計（INV-06・2026-08-02 オーナー確定）: 在庫から出したコマ（振替・ストック由来の講習）は未消化へ返す／通常・体験・増コマ・手動追加は返さず回数 −1
 * （disposeDayDeskEntries）。処分した通常授業の振替の抑止（collectClearedDayMakeupSuppressions・Issue #58）と、テンプレの通常授業を再マージで
 * 置き直さない抑止キー（予定行の row-scan・collectManagedOccurrenceSuppressionsForDate）を積む。
 */
export function computeClearStudentsOnDate(params: {
  weeks: SlotCell[][]
  dateKey: string
  ledgers: HolidayStockLedgers
  scheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  suppressedMakeupOrigins: MakeupOriginMap
  suppressedRegularLessonOccurrences: string[]
  students: StudentRow[]
  regularLessons: RegularLessonRow[]
  managedStudentByAnyName: Map<string, StudentRow>
  resolveDisplayName: (name: string) => string
  resolveStockId: (student: StudentEntry) => string
  ledgerOriginDatesByKey: Record<string, string[]>
  /** 機能フラグ templateDiffApply の教室だけ true（丸ごと振替の付け替えの日の扱い）。省略＝OFF（本番の教室の答えは変えない）。 */
  templateOriginRules?: boolean
}): {
  nextWeeks: SlotCell[][]
  ledgers: HolidayStockLedgers
  nextScheduleCountAdjustments: ScheduleCountAdjustmentEntry[]
  nextSuppressedMakeupOrigins: MakeupOriginMap
  nextSuppressedRegularLessonOccurrences: string[]
  clearedCount: number
  returnedCount: number
} {
  const { dateKey } = params
  // 書き換えるのは dateKey のコマだけ（下のループ）なので、その日を含む週だけ複製する。
  const nextWeeks = cloneWeeksAt(params.weeks, findWeekIndexesWithCell(params.weeks, (cell) => cell.dateKey === dateKey))
  let clearedCount = 0
  let returnedCount = 0
  let nextScheduleCountAdjustments = params.scheduleCountAdjustments
  // Issue #58(INV-06): 処分した通常授業が後からの休日設定(テンプレ根拠の自動計算)で振替に積み直されないよう、
  // 単発削除と同じ振替抑制を積む(詳細は collectClearedDayMakeupSuppressions のコメント)。
  let nextSuppressedMakeupOrigins = cloneOriginMap(params.suppressedMakeupOrigins)
  let clearLedgers: HolidayStockLedgers = {
    manualLectureStockCounts: { ...params.ledgers.manualLectureStockCounts },
    manualLectureStockOrigins: cloneManualLectureStockOrigins(params.ledgers.manualLectureStockOrigins),
    manualMakeupAdjustments: cloneOriginMap(params.ledgers.manualMakeupAdjustments),
    fallbackLectureStockStudents: { ...params.ledgers.fallbackLectureStockStudents },
    fallbackMakeupStudents: { ...params.ledgers.fallbackMakeupStudents },
  }

  for (const week of nextWeeks) {
    for (const cell of week) {
      if (cell.dateKey !== dateKey) continue
      // 抑制の収集は disposeDayDeskEntries が lesson/statusSlots を破棄する**前**に行う。
      nextSuppressedMakeupOrigins = collectClearedDayMakeupSuppressions({
        cell,
        suppressedMakeupOrigins: nextSuppressedMakeupOrigins,
        resolveStockId: params.resolveStockId,
      })
      for (const desk of cell.desks) {
        // 処分の裁定は丸ごと振替(Phase A)と**同一の共通関数**へ委譲する（判定を2か所に分散させない）。
        // 在庫会計はさらに休日設定と同じ権威関数へ委譲され、違いは includeRegularLessons だけ:
        // 休日設定＝教室都合で全部返す／全コマ削除・丸ごと振替＝在庫由来だけ返す。
        // この経路は**講師とメモを残す**ので clearMemoSlots は false、通常授業の抑止は下の row-scan が担う。
        const disposal = disposeDayDeskEntries({
          desk,
          cellDateKey: cell.dateKey,
          cellSlotNumber: cell.slotNumber,
          ledgers: clearLedgers,
          scheduleCountAdjustments: nextScheduleCountAdjustments,
          suppressedRegularLessonOccurrences: [],
          managedStudentByAnyName: params.managedStudentByAnyName,
          resolveDisplayName: params.resolveDisplayName,
          resolveStockId: params.resolveStockId,
          ledgerOriginDatesByKey: params.ledgerOriginDatesByKey,
          suppressClearedRegularOccurrences: false,
          clearMemoSlots: false,
        })
        clearLedgers = disposal.ledgers
        nextScheduleCountAdjustments = disposal.nextScheduleCountAdjustments
        clearedCount += disposal.counts.clearedEntryCount
        returnedCount += disposal.counts.returnedEntryCount
      }
    }
  }

  // Suppress managed regular lessons so the overlay doesn't re-place them
  // (row-scan の実体は丸ごと振替と共有の collectManagedOccurrenceSuppressionsForDate へ一本化。
  //  休日解除側 :7703 の同型ループは講師在籍フィルタが1行多い意図的な差があるため残している)。
  // ★丸ごと振替の付け替え（段 4・フラグ ON の教室だけ）の移動先 D' を空にしたら、予定行の削除記録は**移動元 D の日付**で積む
  //   （2026-11-07 オーナー指示「直して」・選択「戻さない」・INV-03/INV-12）。D' には D の曜日のテンプレを展開していて、その展開は D の日付の削除記録でしか外れない
  //   （buildAppliedManagedPostFreezeCells）。D' の日付で積むと、空にした D のテンプレの生徒（展開した授業・作成で D から移したその生徒自身の授業も §2-2 の根拠が
  //   消えて）が再マージ・テンプレ保存で D' に戻っていた。D' の日付では積まない（組がある間は効かず、解除の後に D' 自身のテンプレを消す＝resolveSuppressedRegularLessonOccurrenceKey の
  //   監査 要修正-B と同じ）。組を解除しても D の授業は D に戻らない（v1.5.706 の D' での削除と同じ）。D と D' は同じ曜日なので予定行は同じ。
  //   在庫・回数は上の disposeDayDeskEntries のまま（付け替えの授業は振替＝ふだんの日の移動由来の振替と同じく未消化へ返す）。
  // ★移動元 D を空にしたときは予定行の削除記録を積まない（兄弟監査 2026-11-07）。D のテンプレの授業は D' に展開していて D には無い（D は「休)」の記録だけ）。
  //   D の日付で積むと D' の付け替えの授業が会計なしで消えていた（「対象の生徒はいませんでした」と出るのに D' が空になる）。ふだんの日に別の日へ動かした授業の
  //   移動元を空にしても移動先の授業が残るのと同じ。D に後から置いた手入力は上の disposeDayDeskEntries がふだんどおり処分する。
  const pairOnDate = params.templateOriginRules ? findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey) : null
  const nextSuppressedRegularLessonOccurrences = pairOnDate?.role === 'source'
    ? params.suppressedRegularLessonOccurrences
    : collectManagedOccurrenceSuppressionsForDate({
      dateKey: pairOnDate?.role === 'target' ? pairOnDate.sourceDateKey : dateKey,
      students: params.students,
      regularLessons: params.regularLessons,
      suppressedRegularLessonOccurrences: params.suppressedRegularLessonOccurrences,
    })

  return {
    nextWeeks,
    ledgers: clearLedgers,
    nextScheduleCountAdjustments,
    nextSuppressedMakeupOrigins,
    nextSuppressedRegularLessonOccurrences,
    clearedCount,
    returnedCount,
  }
}

/**
 * 休日解除で積む通常授業の抑止キー（休日解除ハンドラの 1 か所だけが呼ぶ・holidayReleaseRestoration.wiring.test が字面で固定）。
 * 休日を設定したとき在庫へ移した通常授業が、解除後の再マージでテンプレから湧き直して二重にならないよう、その日のテンプレの授業の抑止キーを積む。
 * ★席へ戻した通常授業は抑止しない(＝既にある抑止も外す)。抑止したままだと再マージで「テンプレに無い managed lesson」として戻した授業が落ちる。
 * ★段 4（spec-template-conflict-v2 §3・監査 重大-1）: 丸ごと振替の付け替えの組の日（D・D'）には積まない。組の下では D のテンプレは D' に
 *   付け替えて出し続けている（休日設定でも組は変わらない・4-2）ので、D の日付のキーを積むと D' の付け替えの授業が抑止され、
 *   再マージは盤面の付け替えを外せず残し・次のテンプレ保存で黙って消える（INV-02/03/06）。D' 自身のテンプレは元から展開しない。
 */
export function resolveHolidayReleaseSuppressedOccurrences(params: {
  dateKey: string
  regularLessons: RegularLessonRow[]
  students: StudentRow[]
  teachers: TeacherRow[]
  suppressedRegularLessonOccurrences: string[]
  restoredOccurrenceKeys: ReadonlySet<string>
}): string[] {
  const { dateKey, restoredOccurrenceKeys } = params
  let nextSuppressedRegularLessonOccurrences = params.suppressedRegularLessonOccurrences
    .filter((key) => !restoredOccurrenceKeys.has(key))
  if (findWholeDayTransferPairForDate(params.suppressedRegularLessonOccurrences, dateKey)) return nextSuppressedRegularLessonOccurrences
  const holidayDate = parseDateKey(dateKey)
  const holidayDayOfWeek = holidayDate.getDay()
  const schoolYear = resolveOperationalSchoolYear(holidayDate)
  const studentByIdLocal = new Map(params.students.map((s) => [s.id, s]))
  const teacherByIdLocal = new Map(params.teachers.map((t) => [t.id, t]))

  for (const row of params.regularLessons) {
    if (row.dayOfWeek !== holidayDayOfWeek) continue
    if (row.schoolYear !== schoolYear) continue
    const teacher = teacherByIdLocal.get(row.teacherId)
    if (teacher && resolveTeacherRosterStatus(teacher, dateKey) !== '在籍') continue
    if (!isRegularLessonParticipantActiveOnDate(row, dateKey)) continue

    const participants = [
      { studentId: row.student1Id, subject: row.subject1 },
      { studentId: row.student2Id, subject: row.subject2 },
    ].filter((p) => p.studentId && p.subject)

    for (const participant of participants) {
      const student = studentByIdLocal.get(participant.studentId)
      if (!student) continue
      if (!isActiveOnDate(student.entryDate, student.withdrawDate, student.birthDate, dateKey)) continue
      const occurrenceKey = `${participant.studentId}__${participant.subject}__${dateKey}__${row.slotNumber}`
      if (restoredOccurrenceKeys.has(occurrenceKey)) continue // 席へ戻した分は抑止しない(戻した授業が再マージで消える)
      nextSuppressedRegularLessonOccurrences = appendSuppressedRegularLessonOccurrence(nextSuppressedRegularLessonOccurrences, occurrenceKey)
    }
  }
  return nextSuppressedRegularLessonOccurrences
}
