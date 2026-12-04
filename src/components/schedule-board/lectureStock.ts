import { formatStudentSelectionLabel, resolveScheduledStatus, type StudentRow } from '../basic-data/basicDataModel'
import type { SubjectLabel } from './types'
import { resolveEffectiveUnavailableSlots, selectStudentFacingSpecialSessions, type SpecialSessionRow } from '../special-data/specialSessionModel'
import type { LectureStockCountMap, ManualLectureStockOrigin } from '../../types/appState'
import { resolveStudentLecturePeriod } from '../special-data/lectureGradePeriods'

export type LectureStockEntry = {
  key: string
  sessionId: string
  sessionLabel: string
  studentId: string
  displayName: string
  subject: SubjectLabel
  requestedCount: number
}

export function buildLectureStockEntries(params: {
  specialSessions: SpecialSessionRow[]
  students: StudentRow[]
  // 表示名の学年ラベル基準日(YYYY-MM-DD)。省略時は今日基準(本番挙動)。
  // テストはゴールデンが年度替わり(毎年4/1)で揺れないよう固定日付を渡す。
  referenceDate?: string
}) {
  const { specialSessions, students, referenceDate } = params
  const studentMap = new Map(students.map((student) => [student.id, student]))

  // 講師専用の講習(2026-11-03)は生徒の講習として数えない(未消化講習・生徒授業台帳に出さない)。
  return selectStudentFacingSpecialSessions(specialSessions)
    .flatMap((session) => Object.entries(session.studentInputs).flatMap(([studentId, input]) => {
      if (!input.countSubmitted) return []
      if (input.regularOnly) return []

      const student = studentMap.get(studentId)
      const displayName = student ? formatStudentSelectionLabel(student, referenceDate) : studentId

      return Object.entries(input.subjectSlots)
        .map(([subject, requestedCount]) => ({
          key: `${session.id}__${studentId}__${subject}`,
          sessionId: session.id,
          sessionLabel: session.label,
          studentId,
          displayName,
          subject: subject as SubjectLabel,
          requestedCount: Number.isFinite(requestedCount) ? Math.max(0, Math.trunc(requestedCount)) : 0,
        }))
        .filter((entry) => entry.requestedCount > 0)
    }))
    .sort((left, right) => {
      const sessionCompare = left.sessionLabel.localeCompare(right.sessionLabel, 'ja')
      if (sessionCompare !== 0) return sessionCompare

      const studentCompare = left.displayName.localeCompare(right.displayName, 'ja')
      if (studentCompare !== 0) return studentCompare

      return left.subject.localeCompare(right.subject, 'ja')
    })
}

export function buildLectureStockKey(studentKey: string, subject: string, sessionId?: string) {
  return sessionId ? `${studentKey}__${subject}__${sessionId}` : `${studentKey}__${subject}`
}

export function buildLectureStockScopeKey(studentKey: string, sessionId?: string) {
  return `${studentKey}__${sessionId ?? '-'}`
}

export function parseLectureStockKey(key: string) {
  const [studentKey = key, subject = '', sessionId] = key.split('__')
  return { studentKey, subject, sessionId }
}

export type LectureStockPendingItem = {
  stockKey: string
  subject: SubjectLabel
  source: 'session' | 'manual'
  sessionId?: string
  sessionLabel?: string
  originDateKey?: string
  originSlotNumber?: number
  startDate?: string
  endDate?: string
  unavailableSlots?: string[]
}

export type LecturePendingScopedEntry = {
  studentKey: string
  studentId: string | null
  displayName: string
  sessionId?: string
  sessionLabel?: string
  pendingItems: LectureStockPendingItem[]
}

// 未消化講習の残数計算（spec-lecture-stock データモデル）。
// 講習残数は盤面を走査せず、提出希望数(requestedCount)の pending 展開に
// manualLectureStockCounts のデルタ台帳（負=session 配置消費・正=盤面戻し/繰越）を適用して算出する。
// ★消してはならないガード:
//   - 負デルタは pending 展開の先頭から個数分だけ削る（振替の元日付突き合わせとは別方式）。
//   - 正デルタは manualLectureStockOrigins のメタデータを先頭から対応付けて manual 項目として追加する。
// 符号・順序を変えると残数が静かにズレる（回帰テスト lecturePendingItems.test.ts で保護）。
export function buildLecturePendingItemsByEntryKey(params: {
  rawLectureStockEntries: LectureStockEntry[]
  specialSessions: SpecialSessionRow[]
  manualLectureStockCounts: LectureStockCountMap
  manualLectureStockOrigins: Record<string, ManualLectureStockOrigin[]>
  fallbackLectureStockStudents: Record<string, { displayName: string; subject?: string }>
  // 学年ごとの講習期間(2026-12-04・spec-special-session-submission §A-2-4・INV-09)。渡すと項目の期間(startDate / endDate)を
  // その生徒の期間(resolveStudentLecturePeriod)にする。省略時は今と同じ＝講習の startDate / endDate。
  // 項目の期間は自動割振の候補日・週の用意が使う。残数(項目の数と消化順)はこの値で変わらない。
  students?: ReadonlyArray<{ id: string; birthDate?: string }>
}): Map<string, LecturePendingScopedEntry> {
  const {
    rawLectureStockEntries,
    specialSessions,
    manualLectureStockCounts,
    manualLectureStockOrigins,
    fallbackLectureStockStudents,
    students,
  } = params

  const studentById = students ? new Map(students.map((student) => [student.id, student])) : null
  // 生徒×講習で使い回す(同じ生徒の項目は希望数ぶん並ぶ)。
  const periodCache = new Map<string, { startDate?: string; endDate?: string }>()
  const resolveItemPeriod = (session: SpecialSessionRow | null | undefined, studentKey: string): { startDate?: string; endDate?: string } => {
    if (!session) return { startDate: undefined, endDate: undefined }
    if (!studentById) return { startDate: session.startDate, endDate: session.endDate }
    const cacheKey = `${session.id}\u0000${studentKey}`
    const cached = periodCache.get(cacheKey)
    if (cached) return cached
    const period = resolveStudentLecturePeriod(session, studentById.get(studentKey))
    periodCache.set(cacheKey, period)
    return period
  }

  const expandedRawItemsByStockKey = new Map<string, Array<{
    studentKey: string
    studentId: string
    displayName: string
    item: LectureStockPendingItem
  }>>()

  for (const stockEntry of rawLectureStockEntries) {
    if (stockEntry.requestedCount <= 0) continue
    const session = specialSessions.find((currentSession) => currentSession.id === stockEntry.sessionId)
    // 実効不可(unavailableSlots − reopenedSlots)。「出席可能に変更」済みコマは自動割振の候補に含める。
    const unavailableSlots = resolveEffectiveUnavailableSlots(session?.studentInputs[stockEntry.studentId])
    const stockKey = buildLectureStockKey(stockEntry.studentId, stockEntry.subject, stockEntry.sessionId)
    const period = resolveItemPeriod(session, stockEntry.studentId)
    const currentItems = expandedRawItemsByStockKey.get(stockKey) ?? []
    for (let index = 0; index < stockEntry.requestedCount; index += 1) {
      currentItems.push({
        studentKey: stockEntry.studentId,
        studentId: stockEntry.studentId,
        displayName: stockEntry.displayName,
        item: {
          stockKey,
          subject: stockEntry.subject,
          source: 'session',
          sessionId: stockEntry.sessionId,
          sessionLabel: stockEntry.sessionLabel,
          startDate: period.startDate,
          endDate: period.endDate,
          unavailableSlots,
        },
      })
    }
    expandedRawItemsByStockKey.set(stockKey, currentItems)
  }

  const scopedItems = new Map<string, Array<{
    studentKey: string
    studentId: string | null
    displayName: string
    item: LectureStockPendingItem
  }>>()

  for (const [stockKey, rawItems] of expandedRawItemsByStockKey.entries()) {
    const adjustment = manualLectureStockCounts[stockKey] ?? 0
    const consumeCount = adjustment < 0 ? Math.min(rawItems.length, Math.abs(adjustment)) : 0
    for (const rawItem of rawItems.slice(consumeCount)) {
      const scopeKey = buildLectureStockScopeKey(rawItem.studentKey, rawItem.item.sessionId)
      const currentItems = scopedItems.get(scopeKey) ?? []
      currentItems.push({
        studentKey: rawItem.studentKey,
        studentId: rawItem.studentId,
        displayName: rawItem.displayName,
        item: rawItem.item,
      })
      scopedItems.set(scopeKey, currentItems)
    }
  }

  const metadataQueueByKey = new Map<string, ManualLectureStockOrigin[]>(
    Object.entries(manualLectureStockOrigins).map(([key, origins]) => [key, origins.map((origin) => ({ ...origin }))]),
  )

  for (const [stockKey, requestedCount] of Object.entries(manualLectureStockCounts)) {
    if (requestedCount <= 0) continue
    const { studentKey, subject, sessionId } = parseLectureStockKey(stockKey)
    const fallback = fallbackLectureStockStudents[stockKey]
    const fallbackDisplayName = fallback?.displayName ?? studentKey.replace(/^name:/, '')
    const metadataQueue = metadataQueueByKey.get(stockKey) ?? []

    for (let index = 0; index < requestedCount; index += 1) {
      const metadata = metadataQueue.shift()
      const resolvedSessionId = metadata?.sessionId ?? sessionId
      const session = resolvedSessionId
        ? specialSessions.find((currentSession) => currentSession.id === resolvedSessionId) ?? null
        : null
      const scopeKey = buildLectureStockScopeKey(studentKey, resolvedSessionId)
      const period = resolveItemPeriod(session, studentKey)
      const currentItems = scopedItems.get(scopeKey) ?? []
      currentItems.push({
        studentKey,
        studentId: studentKey.startsWith('name:') ? null : studentKey,
        displayName: metadata?.displayName ?? fallbackDisplayName,
        item: {
          stockKey,
          subject: (fallback?.subject ?? subject) as SubjectLabel,
          source: 'manual',
          sessionId: resolvedSessionId,
          originDateKey: metadata?.originDateKey,
          originSlotNumber: metadata?.originSlotNumber,
          sessionLabel: session?.label,
          startDate: period.startDate,
          endDate: period.endDate,
          unavailableSlots: session && !studentKey.startsWith('name:')
            ? resolveEffectiveUnavailableSlots(session.studentInputs[studentKey])
            : [],
        },
      })
      scopedItems.set(scopeKey, currentItems)
    }
  }

  return new Map(Array.from(scopedItems.entries()).map(([entryKey, items]) => {
    const [firstItem] = items
    return [
      entryKey,
      {
        studentKey: firstItem?.studentKey ?? entryKey.split('__')[0] ?? entryKey,
        studentId: firstItem?.studentId ?? null,
        displayName: firstItem?.displayName ?? entryKey.split('__')[0]?.replace(/^name:/, '') ?? entryKey,
        sessionId: firstItem?.item.sessionId,
        sessionLabel: firstItem?.item.sessionLabel,
        pendingItems: items.map(({ item }) => ({ ...item })),
      },
    ]
  }))
}
// 手動テスト No.119(2026-08-29): ツールバーの「未消化講習」バッジが行数(生徒×講習期間のエントリ数)で、
// 「未消化振替」バッジ(残コマ数の合計)と単位が食い違っていた。振替と同じ**コマ数合計**に揃える。
// 行数のままだと、同じ生徒に未消化が既にあるとき欠席で+1してもバッジが動かず
// 「未消化講習に戻らない」と誤認される(手動テスト No.118 の誤認の主因)。
export function sumLectureStockRequestedCount(entries: Array<{ requestedCount: number }>): number {
  return entries.reduce((total, entry) => total + Math.max(0, entry.requestedCount), 0)
}

// オーナー指示(2026-09-14): 未消化のまま退塾した生徒を「未消化講習/未消化振替」の一覧とバッジから外す。
// **表示だけ**の絞り込みで、在庫・台帳・保存データは一切変えない(退塾日を消せば再び一覧に出る)。
// 退塾の判定は盤面と同じ resolveScheduledStatus(生徒は退塾日の当日から=2026-09-15 改定/高3卒業後)。入塾前は外さない。
// 名簿に居ない生徒(studentId なし・削除済み)は判定できないので従来どおり残す。
// ⚠️ 削除確認の残数警告(deriveStudentDeletionStockSummary)や自動割振は絞り込み前の一覧を使うこと。
export function excludeWithdrawnStudentStockEntries<T extends { studentId: string | null | undefined }>(
  entries: T[],
  students: Array<Pick<StudentRow, 'id' | 'entryDate' | 'withdrawDate' | 'birthDate'>>,
  referenceDate: string,
): T[] {
  const studentById = new Map(students.map((student) => [student.id, student]))
  return entries.filter((entry) => {
    const student = entry.studentId ? studentById.get(entry.studentId) : undefined
    if (!student) return true
    return resolveScheduledStatus(student.entryDate, student.withdrawDate, student.birthDate, referenceDate) !== '退塾'
  })
}
