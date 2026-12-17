import { doc, getDoc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore'
import type { SlotCell, StudentEntry, StudentStatusEntry } from '../../components/schedule-board/types'
import { getTeacherDisplayName, isDeskTeacherWithdrawnOnDate, type TeacherRow } from '../../components/basic-data/basicDataModel'
import { normalizeGroupClassEntryMap, type GroupClassEntryMap } from '../../components/schedule-board/groupClass'
import { buildLinkedLessonDestinationMap } from '../../components/schedule-board/lessonLinks'
import { hasRealDeskTeacher } from '../../utils/deskTeacherLabel'
import { getFirebaseFirestoreInstance } from './client'
import { getFirebaseBackendConfig } from './config'
import { sanitizeForFirestore } from './firestoreSanitize'

export type BoardShareStudentEntry = Pick<
  StudentEntry,
  'id' | 'name' | 'managedStudentId' | 'grade' | 'noteSuffix' | 'makeupSourceDate' | 'makeupSourceLabel' | 'subject' | 'lessonType' | 'teacherType'
>

export type BoardShareStatusEntry = Pick<
  StudentStatusEntry,
  'id' | 'name' | 'managedStudentId' | 'grade' | 'noteSuffix' | 'makeupSourceDate' | 'makeupSourceLabel' | 'subject' | 'lessonType' | 'teacherType' | 'moveDestinationDateKey' | 'status'
> & {
  // 公開時に**盤面の全週**から解決した「この記録が指す授業の今の置き場所(日付)」。共有画面の休)/移) の日付に使う。
  // 共有するセルは先月の同じ日を含む週以降だけ(selectBoardShareCells・当時は今週以降)なので、振替先がそれより前の週にあると
  // 共有画面側のリンク解決では見つからず、移動元記録が持つ古い移動先日付が出ていた(緑が丘 室長指摘 2026-09-26)。
  // 旧ドキュメント・リンクが無い記録には無い(optional)。無いときは共有画面が従来どおり共有セルから解決する。
  linkedDestinationDateKey?: string
}

export type BoardShareCell = Pick<SlotCell, 'id' | 'dateKey' | 'dayLabel' | 'dateLabel' | 'slotLabel' | 'slotNumber'> & {
  // コマの時間帯(例 16:20-17:50)。共有画面のフッターは「N限」ではなくこれを表示する。
  // 旧ドキュメントには存在しないため optional。画面側で slotNumber から補完する(後方互換)。
  timeLabel?: string
  desks: Array<{
    id: string
    teacher: string
    statusSlots?: [BoardShareStatusEntry | null, BoardShareStatusEntry | null]
    lesson?: {
      id: string
      studentSlots: [BoardShareStudentEntry | null, BoardShareStudentEntry | null]
    }
  }>
}

export type BoardSharePayload = {
  schemaVersion: 1
  token: string
  classroomId: string
  classroomName: string
  sharedAt: string
  cells: BoardShareCell[]
  // spec-group-lesson §A: 集団授業の割当(共有画面に集団行を表示するため)。後方互換のため optional。
  groupClassEntries?: GroupClassEntryMap
  // 外部生(生徒基本データの「外部生」チェック)の managedStudentId 一覧。共有画面はこれを見て
  // 授業区分表記を 外) に置き換える。⚠️ 名簿そのものは共有しない(必要なのは ID の集合だけ)。
  // 未設定/旧ドキュメントは「外部生なし」として扱う(後方互換)。
  externalStudentIds?: string[]
}

export type BoardSharePayloadInput = Omit<BoardSharePayload, 'cells'> & {
  cells: SlotCell[]
  // 振替先日付の解決に使うセル(盤面の全週)。共有はしない(ドキュメントに載せない)。
  // 未指定なら cells だけで解決する(従来と同じ結果)。
  linkResolutionCells?: SlotCell[]
  // 講師名簿。退塾日の翌日以降(と入塾日前)の机の講師名を盤面と同じ判定で空にし、名簿に居ない(削除済みの)講師名も空にする
  // (shouldHideBoardShareDeskTeacher・spec-schedule-pdf §P-9)。
  // 共有はしない(ドキュメントに載せない)。未指定なら講師名はそのまま(従来と同じ結果)。
  // ★App の公開 2 経路と署名用 compact の 3 か所すべてが渡すこと(署名に入らないと退塾日を入れても公開がスキップされる)。
  teacherRoster?: readonly TeacherRow[]
}

const BOARD_SHARE_GZIP_ENCODING = 'gzip-base64'

// Firestore の 1 ドキュメント上限は約 1MiB。週を多く蓄積した盤面では cells がこれを
// 超えて setDoc がサイレント失敗し「コマ表が見つかりません」になる。盤面セルは
// 反復構造が多く gzip で 1 割以下に圧縮できるため、cells を圧縮して保存する。
type StoredBoardShareDoc = {
  schemaVersion: 1
  token: string
  classroomId: string
  classroomName: string
  sharedAt: string
  // 会社(workspace)識別子。boardShares はワークスペースの外にあるトップレベルコレクションなので、
  // classroomId だけでは「どの会社の教室か」が決まらない(複数会社展開 Phase 0 / T0-3)。
  // ★書くだけ・読みは無改変(旧ドキュメントには無いので optional。公開画面の表示条件に使わない)。
  workspaceKey?: string
  cells?: BoardShareCell[]
  cellsEncoding?: typeof BOARD_SHARE_GZIP_ENCODING
  compressedCells?: string
  groupClassEntries?: GroupClassEntryMap
  externalStudentIds?: string[]
}

type CompressionStreamConstructor = new (format: 'gzip') => TransformStream
type DecompressionStreamConstructor = new (format: 'gzip') => TransformStream

function getCompressionStreamConstructor() {
  return (globalThis as { CompressionStream?: CompressionStreamConstructor }).CompressionStream
}

function getDecompressionStreamConstructor() {
  return (globalThis as { DecompressionStream?: DecompressionStreamConstructor }).DecompressionStream
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function gzipTextToBase64(text: string) {
  const CompressionStreamClass = getCompressionStreamConstructor()
  if (!CompressionStreamClass) return null
  const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStreamClass('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  return bytesToBase64(new Uint8Array(buffer))
}

async function gunzipBase64ToText(value: string) {
  const DecompressionStreamClass = getDecompressionStreamConstructor()
  if (!DecompressionStreamClass) {
    throw new Error('このブラウザでは表示できません。Chrome か Edge の最新版で開いてください。')
  }
  const stream = new Blob([base64ToBytes(value)]).stream().pipeThrough(new DecompressionStreamClass('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  return new TextDecoder().decode(buffer)
}

// 読み取り側は無改変(後方互換: workspaceKey を持たない旧ドキュメントもそのまま復元する)。export はテスト用。
export async function hydrateBoardShareDoc(data: StoredBoardShareDoc | null | undefined): Promise<BoardSharePayload | null> {
  if (!data) return null
  const base = {
    schemaVersion: data.schemaVersion,
    token: data.token,
    classroomId: data.classroomId,
    classroomName: data.classroomName,
    sharedAt: data.sharedAt,
    groupClassEntries: normalizeGroupClassEntryMap(data.groupClassEntries),
    externalStudentIds: normalizeExternalStudentIds(data.externalStudentIds),
  }
  if (data.cellsEncoding === BOARD_SHARE_GZIP_ENCODING && typeof data.compressedCells === 'string') {
    const json = await gunzipBase64ToText(data.compressedCells)
    return { ...base, cells: JSON.parse(json) as BoardShareCell[] }
  }
  return { ...base, cells: Array.isArray(data.cells) ? data.cells : [] }
}

// 共有ドキュメントの externalStudentIds を正規化する。旧ドキュメント(未設定)・型崩れは空配列。
// 重複と空文字を落として並べ替え、公開時の署名比較が値の並び順で揺れないようにする。
export function normalizeExternalStudentIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids = value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
  return Array.from(new Set(ids)).sort()
}

// 共有画面での外部生判定の唯一の権威関数。managedStudentId を持たない体験生・メモは常に false。
export function isExternalBoardShareStudent(
  externalStudentIds: ReadonlySet<string>,
  student: Pick<BoardShareStudentEntry, 'managedStudentId'> | null | undefined,
) {
  const managedStudentId = student?.managedStudentId
  return Boolean(managedStudentId && externalStudentIds.has(managedStudentId))
}

function compactStudentEntry(student: StudentEntry | null): BoardShareStudentEntry | null {
  if (!student) return null
  const { id, name, managedStudentId, grade, noteSuffix, makeupSourceDate, makeupSourceLabel, subject, lessonType, teacherType } = student
  return { id, name, managedStudentId, grade, noteSuffix, makeupSourceDate, makeupSourceLabel, subject, lessonType, teacherType }
}

function compactStatusEntry(status: StudentStatusEntry | null, linkedDestinationDateKey?: string): BoardShareStatusEntry | null {
  if (!status) return null
  const { id, name, managedStudentId, grade, noteSuffix, makeupSourceDate, makeupSourceLabel, subject, lessonType, teacherType, moveDestinationDateKey, status: statusKind } = status
  return {
    id, name, managedStudentId, grade, noteSuffix, makeupSourceDate, makeupSourceLabel, subject, lessonType, teacherType, moveDestinationDateKey, status: statusKind,
    ...(linkedDestinationDateKey ? { linkedDestinationDateKey } : {}),
  }
}

// 公開時のリンク解決に渡す「盤面の全週」(BoardSharePayloadInput.linkResolutionCells)を作る唯一の場所。
// 盤面(ScheduleBoardScreen → BoardGrid の linkResolutionCells)と同じく全週を使う。壊れた週(配列でない)は飛ばす。
// ★App の公開 2 経路(URL コピー・盤面変更の自動公開)と、署名用の compact の 3 か所すべてがこれを渡すこと
//   (署名用が共有セルだけだと、前の週の振替を動かしても署名が変わらず公開がスキップされる)。boardShareLinkedDestination.test.ts で固定。
export function selectBoardShareLinkResolutionCells(weeks: readonly SlotCell[][]): SlotCell[] {
  return weeks.filter((week) => Array.isArray(week)).flat()
}

// 配布用盤面に載せる週の下限 = 「先月の同じ日」(ローカル日付の YYYY-MM-DD)。
// 先月に同じ日が無いとき(3/31 → 2 月)は先月の末日に丸める。1 月は前年 12 月。
// Issue #91・オーナー確定 2026-11-28(spec-schedule-pdf N-1): 講師が過去の週の予定を確かめられるよう、今週以降から広げた。
export function resolveBoardSharePastLimitDateKey(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear()
  const month = referenceDate.getMonth()
  // new Date(y, m, 0) は m 月の前月末日。先月 = month - 1 なので、その末日は new Date(year, month, 0)。
  const lastDayOfPrevMonth = new Date(year, month, 0)
  const day = Math.min(referenceDate.getDate(), lastDayOfPrevMonth.getDate())
  const limit = new Date(lastDayOfPrevMonth.getFullYear(), lastDayOfPrevMonth.getMonth(), day)
  return `${limit.getFullYear()}-${`${limit.getMonth() + 1}`.padStart(2, '0')}-${`${limit.getDate()}`.padStart(2, '0')}`
}

// 配布用盤面には「先月の同じ日を含む週以降」のセルだけを含める(週の中のいちばん遅い dateKey >= 下限)。
// 古い週を除外して配布ペイロード(1MiB 上限)を抑えつつ、配布先では 1 か月前〜先の予定を表示できる(手動編集済みの先の週も含まれる)。
// 盤面は過去 6 週を手元に持つ(boardWeekTrim)ので、1 か月前の週は必ず残っている。
// 振替先日付の解決は別(selectBoardShareLinkResolutionCells=全週)。
export function selectBoardShareCells(weeks: readonly SlotCell[][], referenceDate: Date = new Date()): SlotCell[] {
  const limitKey = resolveBoardSharePastLimitDateKey(referenceDate)
  const cells: SlotCell[] = []
  for (const week of weeks) {
    if (!Array.isArray(week) || week.length === 0) continue
    let maxDateKey = ''
    for (const cell of week) {
      if (cell.dateKey > maxDateKey) maxDateKey = cell.dateKey
    }
    if (maxDateKey >= limitKey) {
      for (const cell of week) cells.push(cell)
    }
  }
  // 該当が1件も無い（古い週しか保持していない）場合は、空配信を避けて全週にフォールバック。
  return cells.length > 0 ? cells : weeks.filter((week) => Array.isArray(week)).flat()
}

// 共有するとき机の講師名を空にするか(生徒・記録・机は残す・spec-schedule-pdf §P-9)。
//  1. 退塾日の翌日以降(と入塾日前): 盤面(displayCells)と同じ純関数 isDeskTeacherWithdrawnOnDate。INV-04。
//  2. 基本データの名簿に居ない講師(削除済み): 日付によらず空。★共有だけの決まり(盤面は名前をそのまま出す・オーナー指示 2026-12-17)。
//     名簿に居るかは盤面の resolveManagedTeacherForDesk と同じく ID 優先→氏名・表示名。埋め草(講師未割当など)と空欄は触らない。
// ★名簿が空・未指定のとき(教室切替直後・旧呼び出し)は何もしない。全講師を消した共有を公開しないための安全側のガード。
export function shouldHideBoardShareDeskTeacher(
  teacherRoster: readonly TeacherRow[] | undefined,
  teacherId: string | undefined,
  teacherName: string,
  dateKey: string,
) {
  if (!teacherRoster || teacherRoster.length === 0) return false
  if (!hasRealDeskTeacher(teacherName)) return false
  if (isDeskTeacherWithdrawnOnDate(teacherRoster, teacherId, teacherName, dateKey)) return true
  return !isDeskTeacherInRoster(teacherRoster, teacherId, teacherName)
}

function isDeskTeacherInRoster(teacherRoster: readonly TeacherRow[], teacherId: string | undefined, teacherName: string) {
  if (teacherId && teacherRoster.some((teacher) => teacher.id === teacherId)) return true
  const name = teacherName.trim()
  return teacherRoster.some((teacher) => teacher.name.trim() === name || getTeacherDisplayName(teacher) === name)
}

export function compactBoardSharePayload(payload: BoardSharePayloadInput): BoardSharePayload {
  // linkResolutionCells は解決にだけ使い、公開ドキュメントには載せない(spread で漏らさない)。
  const { linkResolutionCells, teacherRoster, ...rest } = payload
  // 盤面(BoardGrid の linkResolutionCells=全週)と同じ範囲でリンクを解決する(INV-04: 盤面と共有画面の一致)。
  const linkedDestinationByStatusId = buildLinkedLessonDestinationMap(linkResolutionCells ?? payload.cells)
  const resolveLinkedDateKey = (status: StudentStatusEntry | null) => (status ? linkedDestinationByStatusId.get(status.id)?.dateKey : undefined)
  return {
    ...rest,
    cells: payload.cells.map((cell) => ({
      id: cell.id,
      dateKey: cell.dateKey,
      dayLabel: cell.dayLabel,
      dateLabel: cell.dateLabel,
      slotLabel: cell.slotLabel,
      slotNumber: cell.slotNumber,
      timeLabel: cell.timeLabel,
      desks: cell.desks.map((desk) => ({
        id: desk.id,
        teacher: shouldHideBoardShareDeskTeacher(teacherRoster, desk.teacherAssignmentTeacherId, desk.teacher, cell.dateKey) ? '' : desk.teacher,
        statusSlots: desk.statusSlots
          ? [
              compactStatusEntry(desk.statusSlots[0], resolveLinkedDateKey(desk.statusSlots[0])),
              compactStatusEntry(desk.statusSlots[1], resolveLinkedDateKey(desk.statusSlots[1])),
            ]
          : undefined,
        lesson: desk.lesson
          ? {
              id: desk.lesson.id,
              studentSlots: [compactStudentEntry(desk.lesson.studentSlots[0]), compactStudentEntry(desk.lesson.studentSlots[1])],
            }
          : undefined,
      })),
    })),
  }
}

// 講師名簿のうち、机の講師名を隠す判定(shouldHideBoardShareDeskTeacher)に使う項目だけの鍵(講師の削除・追加でも変わる)。
// App はこれが同じ教室のまま変わったら共有を追い公開する(退塾日を入れる・講師を消すだけでは盤面が変わらないため)。
export function buildBoardShareTeacherRosterKey(teachers: readonly TeacherRow[]) {
  return teachers.map((teacher) => [teacher.id, teacher.name, getTeacherDisplayName(teacher), teacher.entryDate, teacher.withdrawDate].join('\u0001')).join('\u0002')
}

function requireFirestore() {
  const firestore = getFirebaseFirestoreInstance()
  if (!firestore) throw new Error('Firebase 設定が不足しているため、配布用URLを作成できません。')
  return firestore
}

// 共有ドキュメントの「本体以外」を組み立てる純関数(publishBoardShare の唯一の書き込み形)。
// workspaceKey は会社(workspace)の識別子。空のとき(ローカル開発など env 未設定)は書かない
// ＝旧ドキュメントと同じ形にする(空文字を保存して「会社不明」と「会社=空」を混同させない)。
// ⚠️ 圧縮(cellsEncoding/compressedCells)と externalStudentIds/groupClassEntries の正規化は
// 過去の修正(1MiB 超えでの共有失敗・外部生表示)。ここを「単純化」して落とさないこと。
export function buildBoardShareDocBase(compacted: BoardSharePayload, workspaceKey: string) {
  const normalizedWorkspaceKey = typeof workspaceKey === 'string' ? workspaceKey.trim() : ''
  return {
    schemaVersion: compacted.schemaVersion,
    token: compacted.token,
    classroomId: compacted.classroomId,
    classroomName: compacted.classroomName,
    sharedAt: compacted.sharedAt,
    ...(normalizedWorkspaceKey ? { workspaceKey: normalizedWorkspaceKey } : {}),
    groupClassEntries: normalizeGroupClassEntryMap(compacted.groupClassEntries),
    externalStudentIds: normalizeExternalStudentIds(compacted.externalStudentIds),
  }
}

export async function publishBoardShare(payload: BoardSharePayloadInput) {
  const firestore = requireFirestore()
  const compacted = compactBoardSharePayload(payload)
  const base = buildBoardShareDocBase(compacted, getFirebaseBackendConfig().workspaceKey)
  // 圧縮して Firestore 1MiB 上限を回避する。CompressionStream 非対応環境では従来どおり
  // 非圧縮で保存（小さい盤面はそのまま通る）。
  const compressedCells = await gzipTextToBase64(JSON.stringify(compacted.cells)).catch(() => null)
  const docData: StoredBoardShareDoc = compressedCells
    ? { ...base, cellsEncoding: BOARD_SHARE_GZIP_ENCODING, compressedCells }
    : { ...base, cells: compacted.cells }
  await setDoc(doc(firestore, 'boardShares', payload.token), sanitizeForFirestore(docData))
}

export async function loadBoardShare(token: string) {
  const firestore = requireFirestore()
  const snapshot = await getDoc(doc(firestore, 'boardShares', token))
  if (!snapshot.exists()) return null
  return hydrateBoardShareDoc(snapshot.data() as StoredBoardShareDoc)
}

export function subscribeBoardShare(
  token: string,
  onValue: (payload: BoardSharePayload | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const firestore = requireFirestore()
  return onSnapshot(
    doc(firestore, 'boardShares', token),
    (snapshot) => {
      if (!snapshot.exists()) {
        onValue(null)
        return
      }
      hydrateBoardShareDoc(snapshot.data() as StoredBoardShareDoc)
        .then(onValue)
        .catch((error) => onError(error instanceof Error ? error : new Error(String(error))))
    },
    onError,
  )
}