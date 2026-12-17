import type { LessonType, SlotCell, StudentEntry, StudentStatusEntry } from './types'

export type LinkedLessonDestination = {
  dateKey: string
  slotNumber: number
}

type LinkedStockKind = 'makeup' | 'special'

function parseOriginSlotNumber(makeupSourceLabel?: string) {
  const matched = String(makeupSourceLabel ?? '').match(/(\d+)限/)
  return matched ? Number(matched[1]) : null
}

function formatLinkKey(params: {
  stockKind: LinkedStockKind
  studentKey: string
  subject: string
  dateKey: string
  slotNumber: number | null
}) {
  const { stockKind, studentKey, subject, dateKey, slotNumber } = params
  return [stockKind, studentKey, subject, dateKey, String(slotNumber ?? '')].join('__')
}

function resolveComparableStudentKeys(entry: Pick<StudentEntry | StudentStatusEntry, 'managedStudentId' | 'name'>) {
  const keys: string[] = []
  if (entry.managedStudentId) keys.push(entry.managedStudentId)
  if (entry.name) keys.push(`name:${entry.name}`)
  return keys
}

type LessonLinkStudentEntry = Pick<StudentEntry, 'managedStudentId' | 'name' | 'makeupSourceDate' | 'makeupSourceLabel' | 'lessonType' | 'subject'>
type LessonLinkStatusEntry = Pick<StudentStatusEntry, 'id' | 'managedStudentId' | 'name' | 'makeupSourceDate' | 'makeupSourceLabel' | 'lessonType' | 'subject' | 'status'>
  // 記録と振替コマを 1 対 1 に結ぶ手掛かり(Issue #95)。無い記録(古い記録・共有画面の旧ドキュメント)は従来の照合だけで結ぶ。
  & Partial<Pick<StudentStatusEntry, 'moveDestinationDateKey' | 'moveDestinationSlotNumber' | 'sameDayMoveSourceDate' | 'sameDayMoveSourceLabel'>>
type LessonLinkSlotCell = Pick<SlotCell, 'dateKey' | 'slotNumber'> & {
  desks: Array<{
    lesson?: { studentSlots: Array<LessonLinkStudentEntry | null> }
    statusSlots?: Array<LessonLinkStatusEntry | null>
  }>
}

// 「この記録が指す元コマ」のリンクキー。元コマを起点に振替先(destination)を引くために使う。
// ★起点になるのは **absent / moved / holiday** の3種(2026-09-16・振替元「休)」表示):
//   - absent  … 休んだ元コマ(従来どおり)。
//   - moved   … 別日へ移動した通常授業の**移動元**コマ。元コマは「その記録が載っているコマ自身」。
//               makeupSourceDate は「元々どの通常授業か」を指すだけなので、ここで使うと起点がズレる。
//   - holiday … 休日設定で消えたコマの表示専用記録。absent と同じ規則(makeupSourceDate があり当日と違う
//               =元が振替コマなら起点にしない。元の absent 記録側が既にリンクを持つため)。
// ★attended / absent-no-makeup は「実施済み/振替なしで処理済み」なので起点にしない(従来どおり)。
// 記録が指す元コマ(在庫種別・日付・時限)。起点にならない記録は null。resolveStatusLinkKeys と resolveStatusLinkKeyTiers の共通の決め方
// (Issue #95 で 2 か所に分かれていたのを 1 つにした・挙動は同じ)。保護者QRの写し(parentSchedule.ts resolveStatusOrigin)も同じ。
function resolveStatusOrigin(statusEntry: LessonLinkStatusEntry, cell: LessonLinkSlotCell) {
  if (statusEntry.status !== 'absent' && statusEntry.status !== 'moved' && statusEntry.status !== 'holiday') return null
  const isMovedSourceMarker = statusEntry.status === 'moved'
  if (!isMovedSourceMarker && statusEntry.makeupSourceDate && statusEntry.makeupSourceDate !== cell.dateKey) return null

  const stockKind: LinkedStockKind = statusEntry.lessonType === 'special' ? 'special' : 'makeup'
  const dateKey = isMovedSourceMarker ? cell.dateKey : (statusEntry.makeupSourceDate ?? cell.dateKey)
  const slotNumber = isMovedSourceMarker
    ? cell.slotNumber
    : (parseOriginSlotNumber(statusEntry.makeupSourceLabel) ?? cell.slotNumber)
  return { stockKind, dateKey, slotNumber }
}

function resolveStatusLinkKeys(statusEntry: LessonLinkStatusEntry, cell: LessonLinkSlotCell) {
  const origin = resolveStatusOrigin(statusEntry, cell)
  if (!origin) return []
  const slotCandidates: Array<number | null> = [origin.slotNumber, null]

  const keys: string[] = []
  for (const studentKey of resolveComparableStudentKeys(statusEntry)) {
    for (const slot of slotCandidates) {
      keys.push(formatLinkKey({ stockKind: origin.stockKind, studentKey, subject: statusEntry.subject, dateKey: origin.dateKey, slotNumber: slot }))
    }
  }
  return keys
}

function resolvePlacedLessonLinkKeys(student: LessonLinkStudentEntry, cell: LessonLinkSlotCell) {
  if (!student.makeupSourceDate) return []

  const stockKind: LinkedStockKind | null = student.lessonType === 'special'
    ? 'special'
    : student.lessonType === 'makeup' || student.lessonType === 'regular'
      ? 'makeup'
      : null

  if (!stockKind) return []
  if (student.makeupSourceDate === cell.dateKey) return []

  const subject = student.subject
  const dateKey = student.makeupSourceDate
  const slotNumber = parseOriginSlotNumber(student.makeupSourceLabel)
  const slotCandidates: Array<number | null> = slotNumber === null ? [null] : [slotNumber, null]

  const keys: string[] = []
  for (const studentKey of resolveComparableStudentKeys(student)) {
    for (const slot of slotCandidates) {
      keys.push(formatLinkKey({ stockKind, studentKey, subject, dateKey, slotNumber: slot }))
    }
  }
  return keys
}

// 記録が指す元コマのキー(resolveStatusLinkKeys)を、手掛かりの強さごとに分ける(Issue #95)。
// - slotKeys     … 時限つき(記録の元コマの時限 = 振替コマの makeupSourceLabel の時限)
// - sameDayKeys  … 同じ日の中で動かした授業の元の時限(sameDayMoveSourceLabel)。振替コマの makeupSourceLabel は動かす前の時限を持つ
//                  (ScheduleBoardScreen の振替元の時限の決め方)ので、動かした先の時限に載る記録はこちらで当たる。
// - anyKeys      … 時限なし(従来の拾い直し)
// - legacyKeys   … 従来の照合順(時限つき → 時限なし)。行き先が決まらない記録を従来どおりに戻すときに使う。
function resolveStatusLinkKeyTiers(statusEntry: LessonLinkStatusEntry, cell: LessonLinkSlotCell) {
  const legacyKeys = resolveStatusLinkKeys(statusEntry, cell)
  const slotKeys: string[] = []
  const anyKeys: string[] = []
  const sameDayKeys: string[] = []
  const origin = resolveStatusOrigin(statusEntry, cell)
  if (!origin) return { legacyKeys, slotKeys, sameDayKeys, anyKeys }
  const { stockKind, dateKey, slotNumber } = origin
  const sameDaySlotNumber = (!statusEntry.sameDayMoveSourceDate || statusEntry.sameDayMoveSourceDate === dateKey)
    ? parseOriginSlotNumber(statusEntry.sameDayMoveSourceLabel)
    : null
  for (const studentKey of resolveComparableStudentKeys(statusEntry)) {
    slotKeys.push(formatLinkKey({ stockKind, studentKey, subject: statusEntry.subject, dateKey, slotNumber }))
    anyKeys.push(formatLinkKey({ stockKind, studentKey, subject: statusEntry.subject, dateKey, slotNumber: null }))
    if (sameDaySlotNumber !== null && sameDaySlotNumber !== slotNumber) {
      sameDayKeys.push(formatLinkKey({ stockKind, studentKey, subject: statusEntry.subject, dateKey, slotNumber: sameDaySlotNumber }))
    }
  }
  return { legacyKeys, slotKeys, sameDayKeys, anyKeys }
}

// 休み・移動元・休日の記録(元コマ)から、その授業が今置かれている振替コマ(振替先)を引く。
// ★Issue #95(INV-04・2026-12-17・緑が丘報告の調査中に見つけた穴)の回帰防止: 同じ生徒が同じ日に同じ科目を 2 コマ持ち、両方を別々の日へ振り替え、
//   片方が「同じ日の別の時限へ動かしてから振り替えた」コマだと、従来の照合(時限つき → 時限なし・振替コマは日付の早い順に先着)では
//   2 つの記録が同じ振替コマ(早い方)へ結び付き、生徒日程表の振替授業欄が「4限 → 1/8」「5限 → 1/8」になっていた。
//   記録と振替コマを**できるだけ 1 対 1** に結ぶ。確かな手掛かりの順に、まだ誰にも取られていない振替コマを取る:
//     1. 移動元の記録(moved)が自分で持つ移動先(moveDestinationDateKey / SlotNumber)が、その振替コマの位置と一致
//     2. 時限つきの照合(記録の元コマの時限 = 振替コマの makeupSourceLabel の時限)
//     3. 同日移動の元の時限(sameDayMoveSourceLabel)= 振替コマの makeupSourceLabel の時限
//     4. 時限なしの照合
//   段ごとに全部の記録を(盤面の並び順で)回してから次の段へ進む(弱い手掛かりの記録が強い手掛かりの振替コマを先に取らない)。
//   段 1〜3 で取った振替コマは、後の段の記録に渡さない。段 4 は段 1〜3 で取られていない振替コマを選ぶだけで、段 4 どうしは
//   従来どおり共有してよい(時限なしの照合は誰の物か決められない＝迷う形)。
// ★迷う形は従来どおり: どの段でも空いた振替コマが無い記録は、従来の照合の結果(同じ振替コマを共有してよい)に戻す。
//   ただし段 1(記録の移動先の位置)で別の記録に確定した振替コマは使わない(確かに別の記録の物＝修正前に誤って出ていた日付)。
// ★振替をさらに別の日へ動かした形(A→B→C・記録の移動先は古い B のまま)は段 1 に当たらず、段 2〜4 が今の位置 C を引く
//   (resolveMovedSourceDestinationLabel の注記・確認リスト v1.5.555 の件は不変)。
// ★振替先(destination)になるもの・起点になる記録の種類・同じ日を振替先にしない規則は従来どおり(下の回帰防止コメント)。
// ★保護者QRの日程(src/utils/parentSchedule.ts → functions へ複製)に同じ規則の写しがある。変えるときは両方を直す
//   (起点の種類まで揃える。holiday は保護者ページの行に出ないが取り合いには加わる。parentSchedule.test.ts のパリティテストが門番)。
export function buildLinkedLessonDestinationMap(cells: LessonLinkSlotCell[]) {
  const sortedCells = [...cells].sort((left, right) => {
    if (left.dateKey !== right.dateKey) return left.dateKey.localeCompare(right.dateKey)
    return left.slotNumber - right.slotNumber
  })
  // 振替先の候補(振替コマ 1 つ = 1 件)。キーごとに候補の番号を盤面の並び順(日付 → 時限)で持つ。
  const destinations: LinkedLessonDestination[] = []
  const destinationIndexesByLinkKey = new Map<string, number[]>()
  const registerDestination = (entry: LessonLinkStudentEntry, cell: LessonLinkSlotCell) => {
    const linkKeys = resolvePlacedLessonLinkKeys(entry, cell)
    if (linkKeys.length === 0) return
    const index = destinations.length
    destinations.push({ dateKey: cell.dateKey, slotNumber: cell.slotNumber })
    for (const linkKey of linkKeys) {
      const list = destinationIndexesByLinkKey.get(linkKey) ?? []
      if (!list.includes(index)) list.push(index)
      destinationIndexesByLinkKey.set(linkKey, list)
    }
  }

  for (const cell of sortedCells) {
    for (const desk of cell.desks) {
      for (const student of desk.lesson?.studentSlots ?? []) {
        if (!student) continue
        registerDestination(student, cell)
      }
      // 回帰防止(緑が丘 室長報告 2026-09-04): 振替コマを「出席」「振無休」にすると studentSlots → statusSlots へ
      // 移る。配置(studentSlots)だけを振替先とみなすと、出席にした瞬間に元コマの「休」の振替先日付が消えていた。
      // 在庫会計(makeupStock.ts collectMakeupUsageByKey)はこれらを消化として数えるので、表示も同じ扱いにする。
      // ★absent(振替コマ自体を休みにした＝在庫へ戻った)と moved(会計は移動先が持つ・移動先の配置が別途リンクする)は
      //   振替先にしない。ここを緩めると「戻った振替」や移動元マーカーへ誤ってリンクする。
      // ★holiday(休日設定で消えたコマの表示専用記録・2026-09-16)も同じ理由で振替先にしない
      //   (在庫は休日設定の時点で返却済み＝このコマは何も消化していない)。
      for (const statusEntry of desk.statusSlots ?? []) {
        if (!statusEntry) continue
        if (statusEntry.status !== 'attended' && statusEntry.status !== 'absent-no-makeup') continue
        registerDestination(statusEntry, cell)
      }
    }
  }

  type OriginRecord = { statusEntry: LessonLinkStatusEntry; cell: LessonLinkSlotCell; tiers: ReturnType<typeof resolveStatusLinkKeyTiers> }
  const originRecords: OriginRecord[] = []
  for (const cell of sortedCells) {
    for (const desk of cell.desks) {
      for (const statusEntry of desk.statusSlots ?? []) {
        if (!statusEntry) continue
        const tiers = resolveStatusLinkKeyTiers(statusEntry, cell)
        if (tiers.legacyKeys.length === 0) continue
        originRecords.push({ statusEntry, cell, tiers })
      }
    }
  }

  const collectCandidates = (linkKeys: string[]) => {
    const indexes: number[] = []
    for (const linkKey of linkKeys) {
      for (const index of destinationIndexesByLinkKey.get(linkKey) ?? []) {
        if (!indexes.includes(index)) indexes.push(index)
      }
    }
    return indexes.sort((left, right) => left - right)
  }
  const resolveMoveDestinationCandidates = (record: OriginRecord) => {
    const { moveDestinationDateKey, moveDestinationSlotNumber } = record.statusEntry
    if (record.statusEntry.status !== 'moved' || !moveDestinationDateKey) return []
    return collectCandidates(record.tiers.legacyKeys).filter((index) => (
      destinations[index]!.dateKey === moveDestinationDateKey
      && (moveDestinationSlotNumber === undefined || destinations[index]!.slotNumber === moveDestinationSlotNumber)
    ))
  }
  const tierCandidates: Array<(record: OriginRecord) => number[]> = [
    resolveMoveDestinationCandidates,
    (record) => collectCandidates(record.tiers.slotKeys),
    (record) => collectCandidates(record.tiers.sameDayKeys),
    (record) => collectCandidates(record.tiers.anyKeys),
  ]

  const assignedIndexByRecord = new Map<OriginRecord, number>()
  const claimedIndexes = new Set<number>()
  const movedDestinationClaimOwner = new Map<number, OriginRecord>()
  tierCandidates.forEach((resolveCandidates, tierIndex) => {
    for (const record of originRecords) {
      if (assignedIndexByRecord.has(record)) continue
      for (const index of resolveCandidates(record)) {
        if (claimedIndexes.has(index)) continue
        if (destinations[index]!.dateKey === record.cell.dateKey) continue
        assignedIndexByRecord.set(record, index)
        // 段 4(時限なし)は手掛かりが弱いので取ったことにしない(同じ段の記録どうしは従来どおり同じ振替コマを共有してよい)。
        // 例: 移動先に授業が残っている古い移動元の記録が時限なしで拾った振替コマを、休みの記録から奪わない。
        if (tierIndex < 3) claimedIndexes.add(index)
        if (tierIndex === 0) movedDestinationClaimOwner.set(index, record)
        break
      }
    }
  })

  // 従来の照合(キーの順に、そのキーで最初に登録された振替コマ)。空いた振替コマが無い記録はこれに戻す。
  const resolveLegacyIndex = (record: OriginRecord) => {
    for (const linkKey of record.tiers.legacyKeys) {
      const index = destinationIndexesByLinkKey.get(linkKey)?.[0]
      if (index === undefined || destinations[index]!.dateKey === record.cell.dateKey) continue
      return index
    }
    return undefined
  }

  const destinationByStatusId = new Map<string, LinkedLessonDestination>()
  for (const record of originRecords) {
    let index = assignedIndexByRecord.get(record)
    if (index === undefined) {
      const legacyIndex = resolveLegacyIndex(record)
      const owner = legacyIndex === undefined ? undefined : movedDestinationClaimOwner.get(legacyIndex)
      if (legacyIndex !== undefined && (!owner || owner === record)) index = legacyIndex
    }
    if (index === undefined) continue
    destinationByStatusId.set(record.statusEntry.id, destinations[index]!)
  }

  return destinationByStatusId
}

export function formatShortDateLabel(dateKey?: string) {
  if (!dateKey) return ''
  const [, month = '', day = ''] = dateKey.split('-')
  if (!month || !day) return ''
  return `${Number(month)}/${Number(day)}`
}

// スロットに表示する「移)日付」ラベルを解決する。
// 回帰防止: 実在の生徒が入っているスロット(hasStudent)では、滞留したステータス由来の
// 移動日付(moved / リンク先)を表示してはいけない。前の生徒の移動ステータスが残っていても、
// 上書きした新しい生徒が他人の移動日付を引き継がず、本人の makeupSourceDate のみを表示する。
export function resolveVisibleSlotDateLabel(params: {
  /** studentSlots に実在の生徒が入っているか (studentName が真) */
  hasStudent: boolean
  /** 生徒名 or ステータス名のどちらかがあるか (effectiveName が真) */
  hasContent: boolean
  resolvedLessonType: LessonType | null
  effectiveMakeupSourceDate?: string
  statusEntry?: Pick<StudentStatusEntry, 'status' | 'moveDestinationDateKey'> | null
  linkedDestinationDateKey?: string
}) {
  const { hasStudent, hasContent, resolvedLessonType, effectiveMakeupSourceDate, statusEntry, linkedDestinationDateKey } = params
  const makeupSourceDateLabel = hasContent && resolvedLessonType === 'makeup' ? formatShortDateLabel(effectiveMakeupSourceDate) : ''
  const moveDestinationDateLabel = !hasStudent && statusEntry?.status === 'moved'
    ? resolveMovedSourceDestinationLabel(statusEntry.moveDestinationDateKey, linkedDestinationDateKey)
    : ''
  // 回帰防止(2026-09-16): 移動先日付を持たない古い moved 記録は、リンク先があっても日付を出さない
  // (振替元「休)」表示のために moved も buildLinkedLessonDestinationMap の起点にしたので、無条件にリンク先へ
  // フォールバックさせると機能フラグ OFF の教室で古い記録の表示が変わる)。resolveMovedSourceDestinationLabel 参照。
  const linkedDestinationDateLabel = !hasStudent && statusEntry && statusEntry.status !== 'moved'
    ? formatShortDateLabel(linkedDestinationDateKey)
    : ''
  return makeupSourceDateLabel || moveDestinationDateLabel || linkedDestinationDateLabel
}

// 移動元マーカー(moved)に添える「移動先の日付」。盤面(resolveVisibleSlotDateLabel)と配布用盤面
// (BoardShareScreen getVisibleDateLabel)が共有する唯一の解決規則。
// ★確認リスト v1.5.555 その他欄(2026-09-22)「盤面で振替し、さらにそこから再度別日に振り替えたとき、元の授業の
//   振替先日が追いついていません。日程表は問題ない」の修正:
//   通常授業 A を別日 B へ動かすと A に moved 記録(moveDestinationDateKey = B)が残る。その振替コマを B から C へ
//   さらに動かしても、A の記録が持つ B は書き換わらない(記録は移動時に 1 度だけ作る・INV-06 の会計は移動先が持つ)。
//   一方リンク解決(buildLinkedLessonDestinationMap)は「今その授業が置かれているコマ」= C を指すので、
//   生徒日程表(scheduleViewData / scheduleHtml: リンク先 → 自分の移動先 の順)は正しく C を出していた。
//   盤面だけが自分の B を出していたので、同じ順(リンク先 → 自分の移動先)に揃える。
// ★ただし**移動先日付を持たない古い moved 記録**はリンク先があっても空のまま(2026-09-16 の回帰防止をそのまま維持:
//   機能フラグ OFF の教室で古い記録の表示を変えない)。リンク先を使うのは「自分の移動先を持つ記録」だけ。
// ★リンクが引けないとき(移動先を休みにして未消化へ戻した・移動先が消えた 等)は自分の移動先を出す(従来どおり)。
export function resolveMovedSourceDestinationLabel(moveDestinationDateKey: string | undefined, linkedDestinationDateKey: string | undefined) {
  if (!moveDestinationDateKey) return ''
  return formatShortDateLabel(linkedDestinationDateKey) || formatShortDateLabel(moveDestinationDateKey)
}