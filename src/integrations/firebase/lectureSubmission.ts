import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, onSnapshot } from 'firebase/firestore'
import { getFirebaseFirestoreInstance } from './client'
import { getFirebaseBackendConfig } from './config'
import { isTeacherOnlySpecialSession, type SpecialSessionRow } from '../../components/special-data/specialSessionModel'
import type { LecturePeriod } from '../../components/special-data/lectureGradePeriods'

function generateSubmissionToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '')
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export type LectureSubmissionDoc = {
  workspaceKey: string
  classroomId: string
  sessionId: string
  personType: 'student' | 'teacher'
  personId: string
  personName: string
  sessionLabel: string
  sessionStartDate: string
  sessionEndDate: string
  closedWeekdays: number[]
  // コマ表側で個別に休日設定した日付(YYYY-MM-DD)。定休日と合わせて提出不可にする。後方互換のため optional。
  holidayDates?: string[]
  forceOpenDates: string[]
  availableSubjects: string[]
  slotCount: number
  slotNumbers?: number[]
  status: 'pending' | 'submitted'
  unavailableSlots: string[]
  // 「後から出席可能に変更」されたコマ(室長所有の配布情報・2026-07-18)。提出内容(unavailableSlots)とは
  // 別レイヤで、登録解除(resetLectureSubmissionDoc)でもクリアしない。新規提出(POST)でサーバーが空にリセットする。
  // 提出ページは unavailableSlots ∩ reopenedSlots を黄色表示する。後方互換のため optional。
  reopenedSlots?: string[]
  subjectSlots: Record<string, number>
  // 科目ごとの授業時間(分)。未設定=90分扱い。後方互換のため optional。
  subjectDurations?: Record<string, number>
  // spec-group-lesson §C: 集団授業の希望提出。
  // availableGroupClassSubjects=この生徒が選べる集団科目(中3のみ非空)。空/未設定=提出ページに集団欄を出さない。
  // groupClassParticipation=科目→参加(true)。未設定/false=不参加(既定)。後方互換のため optional。
  availableGroupClassSubjects?: string[]
  groupClassParticipation?: Record<string, boolean>
  // 生徒日程表のオプション欄(開発用教室)。optionLabels=学年共通のオプション文言(行0..4。空文字は提出ページに出さない)。
  // optionChecks=提出されたチェック状態(キー=行番号'0'..'4' -> true)。未設定/false=未チェック(既定)。後方互換のため optional。
  optionLabels?: string[]
  optionChecks?: Record<string, boolean>
  regularOnly: boolean
  occupiedSlots: Record<string, string>
  // spec-group-lesson §E: 中3の集団授業コマ(盤面に組まれた集団理科/集団社会)を提出ページの集団列に表示する。
  // key=`${dateKey}_${band}`(band=1|2)、value=科目('集団理科'|'集団社会')。中3のみ非空。後方互換のため optional。
  groupClassSlots?: Record<string, string>
  /**
   * 講習の日程を見せてよいか(オーナー確定 2026-11-03・SpecialSessionRow.schedulePublished の写し。フラグ OFF の教室は常に true)。
   * false の間は occupiedSlots に講習コマが入らず(App 側で落とす)、提出後の画面は組まれたコマを出さない。
   * 未設定(この項目ができる前の文書)は非公開扱い(2026-11-08〜・提出 API の GET が === true で返す)。後方互換のため optional。
   */
  schedulePublished?: boolean
  submittedAt: string | null
  // QR提出通知(モーダル)を室長へ一度でも表示した提出の「通知済み」記録(サーバー側=localStorage 非依存)。
  // 値は通知した時点の submittedAt と一致させる。次回起動の初回スナップショットで submittedAt===notifiedAt の
  // 提出は再通知しない。PCを閉じている間に届いた(未通知の)提出は notifiedAt が付かないので次回起動時に通知される。
  // 後方互換のため optional(旧トークンは undefined=未通知扱い)。
  notifiedAt?: string | null
  createdAt: string
}

export async function ensureSubmissionTokens(
  session: SpecialSessionRow,
  // period: その生徒の講習期間(学年ごとの講習期間 §A-2-4・resolveStudentLecturePeriod の値)。無ければ講習の期間(今と同じ)。
  students: Array<{ id: string; name: string; availableSubjects: string[]; availableGroupClassSubjects?: string[]; occupiedSlots?: Record<string, string>; groupClassSlots?: Record<string, string>; optionLabels?: string[]; period?: LecturePeriod }>,
  teachers: Array<{ id: string; name: string; occupiedSlots?: Record<string, string> }>,
  classroomSettings: { closedWeekdays: number[]; holidayDates?: string[]; forceOpenDates: string[] },
  slotNumbers: number[],
  options: { schedulePublished?: boolean } = {},
): Promise<{ updatedSession: SpecialSessionRow; newTokens: Array<{ token: string; doc: LectureSubmissionDoc }> }> {
  const schedulePublished = options.schedulePublished !== false
  const config = getFirebaseBackendConfig()
  if (!config.enabled) return { updatedSession: session, newTokens: [] }

  const updatedAt = new Date().toISOString()
  const newTokens: Array<{ token: string; doc: LectureSubmissionDoc }> = []
  const updatedTeacherInputs = { ...session.teacherInputs }
  const updatedStudentInputs = { ...session.studentInputs }

  for (const teacher of teachers) {
    const existing = updatedTeacherInputs[teacher.id]
    if (existing?.submissionToken) continue
    const token = generateSubmissionToken()
    updatedTeacherInputs[teacher.id] = {
      ...(existing ?? { unavailableSlots: [], countSubmitted: false, updatedAt }),
      submissionToken: token,
    }
    newTokens.push({
      token,
      doc: {
        workspaceKey: config.workspaceKey,
        classroomId: '', // filled by caller
        sessionId: session.id,
        personType: 'teacher',
        personId: teacher.id,
        personName: teacher.name,
        sessionLabel: session.label,
        sessionStartDate: session.startDate,
        sessionEndDate: session.endDate,
        closedWeekdays: [...classroomSettings.closedWeekdays],
        holidayDates: [...(classroomSettings.holidayDates ?? [])],
        forceOpenDates: [...classroomSettings.forceOpenDates],
        availableSubjects: [],
        slotCount: slotNumbers.length,
        slotNumbers: [...slotNumbers],
        status: 'pending',
        unavailableSlots: [],
        subjectSlots: {},
        regularOnly: false,
        occupiedSlots: teacher.occupiedSlots ?? {},
        schedulePublished,
        submittedAt: null,
        createdAt: updatedAt,
      },
    })
  }

  // 講師専用の講習(2026-11-03)は生徒の提出用QRを作らない(呼び出し側 App.tsx でも生徒を 0 人にしている・二重の守り)。
  for (const student of isTeacherOnlySpecialSession(session) ? [] : students) {
    const existing = updatedStudentInputs[student.id]
    if (existing?.submissionToken) continue
    const token = generateSubmissionToken()
    updatedStudentInputs[student.id] = {
      ...(existing ?? { unavailableSlots: [], regularBreakSlots: [], subjectSlots: {}, regularOnly: false, countSubmitted: false, updatedAt }),
      submissionToken: token,
    }
    newTokens.push({
      token,
      doc: {
        workspaceKey: config.workspaceKey,
        classroomId: '', // filled by caller
        sessionId: session.id,
        personType: 'student',
        personId: student.id,
        personName: student.name,
        sessionLabel: session.label,
        sessionStartDate: student.period?.startDate ?? session.startDate,
        sessionEndDate: student.period?.endDate ?? session.endDate,
        closedWeekdays: [...classroomSettings.closedWeekdays],
        holidayDates: [...(classroomSettings.holidayDates ?? [])],
        forceOpenDates: [...classroomSettings.forceOpenDates],
        availableSubjects: [...student.availableSubjects],
        availableGroupClassSubjects: [...(student.availableGroupClassSubjects ?? [])],
        slotCount: slotNumbers.length,
        slotNumbers: [...slotNumbers],
        status: 'pending',
        unavailableSlots: [],
        subjectSlots: {},
        subjectDurations: {},
        groupClassParticipation: {},
        optionLabels: [...(student.optionLabels ?? [])],
        optionChecks: {},
        regularOnly: false,
        occupiedSlots: student.occupiedSlots ?? {},
        groupClassSlots: { ...(student.groupClassSlots ?? {}) },
        schedulePublished,
        submittedAt: null,
        createdAt: updatedAt,
      },
    })
  }

  const updatedSession: SpecialSessionRow = {
    ...session,
    teacherInputs: updatedTeacherInputs,
    studentInputs: updatedStudentInputs,
    updatedAt,
  }

  return { updatedSession, newTokens }
}

export async function writeSubmissionDocs(newTokens: Array<{ token: string; doc: LectureSubmissionDoc }>, classroomId: string) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !newTokens.length) return

  for (const entry of newTokens) {
    const docRef = doc(db, 'lectureSubmissions', entry.token)
    await setDoc(docRef, { ...entry.doc, classroomId })
  }
}

/**
 * TTL付きの「最近リセットされた提出トークン」ガード。
 *
 * 目的（消してはならないガード・監査領域7 B4 の是正 2026-07-04）:
 *   室長が日程表の登録トグルを OFF にすると、ローカル state は即座に countSubmitted=false へ
 *   楽観更新され、直後に resetLectureSubmissionDoc（getDoc→setDoc の非同期2ステップ）で
 *   Firestore doc を pending に戻す。この書き込みが完了する前に、購読中の onSnapshot が
 *   「まだ status='submitted' の（リセット前の）」スナップショットを配信すると、反映ロジックは
 *   「ローカルは未登録なのに submitted が来た＝新規提出」と誤認して countSubmitted を復活させる。
 *   ＝室長が登録解除した直後に登録が勝手に戻るレース。
 *
 * このガードは reset 前に token を add() し、購読反映側は has(token) が true の間その token の
 * 反映を無視する。ネットワーク遅延・リセット前後に届く古いスナップショットを吸収するため、
 * add から一定時間（既定2.5秒）後にタイマーで自動 delete する（即時 delete だと取りこぼす）。
 *
 * timer はテストから注入できる（set/clear を差し替えて仮想時間で検証する）。
 */
export type RecentlyResetGuard = {
  add(token: string): void
  has(token: string): boolean
  /** テスト/クリーンアップ用: 全タイマーを解除して集合を空にする。 */
  clear(): void
}

type GuardTimer = {
  set: (callback: () => void, delayMs: number) => number
  clear: (id: number) => void
}

const DEFAULT_RECENTLY_RESET_TTL_MS = 2500

export function createRecentlyResetGuard(
  ttlMs: number = DEFAULT_RECENTLY_RESET_TTL_MS,
  timer: GuardTimer = {
    set: (callback, delayMs) => (typeof window !== 'undefined' ? window.setTimeout(callback, delayMs) : (setTimeout(callback, delayMs) as unknown as number)),
    clear: (id) => (typeof window !== 'undefined' ? window.clearTimeout(id) : clearTimeout(id as unknown as ReturnType<typeof setTimeout>)),
  },
): RecentlyResetGuard {
  const tokens = new Set<string>()
  const timers = new Map<string, number>()

  const forget = (token: string) => {
    tokens.delete(token)
    const timerId = timers.get(token)
    if (timerId !== undefined) {
      timer.clear(timerId)
      timers.delete(token)
    }
  }

  return {
    add(token: string) {
      if (!token) return
      // 既存タイマーがあれば張り直して TTL を延長する（連続解除でも最後の add から ttlMs 保持）。
      const existing = timers.get(token)
      if (existing !== undefined) timer.clear(existing)
      tokens.add(token)
      timers.set(token, timer.set(() => forget(token), ttlMs))
    },
    has(token: string) {
      return tokens.has(token)
    },
    clear() {
      for (const id of timers.values()) timer.clear(id)
      timers.clear()
      tokens.clear()
    },
  }
}

/**
 * 本番データ保護(2026-07-19): この提出ドキュメントが「操作中の教室のもの」でなければ true。
 *
 * 開発用教室でも本番と同じく「登録=常にロック / 登録解除=常にリセット」する方針にしたため
 * (呼び出し側の isActingDevelopmentClassroom スキップを撤廃)、書き込みの直前にここで
 * doc.classroomId を権威として自教室以外への書き込みを構造的に禁止する。
 * 「提出先はトークンの classroomId で決まる」([[komahyou-dev-classroom-qr-token-contamination]])。
 * - expectedClassroomId 未指定(後方互換の直接呼び出し/テスト)や doc に classroomId が無い旧トークンは
 *   false を返して従来どおり書き込みを妨げない。
 * - expectedClassroomId 指定かつ doc.classroomId が別教室のときだけ true(=書き込みを弾く)。
 */
function isForeignClassroomSubmissionDoc(
  data: { classroomId?: unknown } | undefined,
  expectedClassroomId?: string | null,
): boolean {
  if (!expectedClassroomId) return false
  const docClassroomId = typeof data?.classroomId === 'string' ? data.classroomId : ''
  return docClassroomId !== '' && docClassroomId !== expectedClassroomId
}

/**
 * 登録削除（spec §E / TODO2）: 提出内容をクリアして pending に戻し、同じQRで再提出可能にする。
 * occupiedSlots / availableSubjects / slotNumbers 等の配布情報は維持する。
 * reopenedSlots(後から出席可能に変更)も配布情報として維持する（クリア対象に加えると
 * 「登録解除しても黄色コマはキープ」の確定仕様(2026-07-18)が壊れる）。
 * expectedClassroomId を渡すと、別教室の doc には書き込まない(本番データ保護・上記ヘルパ参照)。
 */
/**
 * 登録解除で書く差分(純関数・テストで固定)。提出内容だけを空へ戻し pending にする。
 * ★配布情報(occupiedSlots / availableSubjects / slotNumbers / holidayDates / reopenedSlots / schedulePublished など)は
 *   **含めない**＝部分更新で既存値が残る(登録解除しても黄色はキープ・2026-07-18 確定仕様)。
 */
export type SubmissionResetContents = {
  unavailableSlots: string[]
  subjectSlots: Record<string, number>
  subjectDurations: Record<string, number>
  groupClassParticipation: Record<string, boolean>
  optionChecks: Record<string, boolean>
  regularOnly: boolean
}

/**
 * keepContents を渡すと(生徒の登録解除・確認リスト qs-2・オーナー指示 2026-11-03「提出用QRも解除後は解除前の登録した内容は
 * 残った状態で、未送信状態にして(日程表と同じ内容にしたい)」)、提出内容を空にせず**日程表の今の内容**を書いて pending に戻す
 * (保護者は前の内容から直して出し直せる)。講師の登録解除も同じく日程表の✕を渡す(オーナー確定 2026-11-03)。渡さないときは空へ戻す。
 * pending の文書は購読(status == submitted だけを見る)に拾われないので、書いた内容がアプリ側へ反映し直されることはない。
 */
export function buildSubmissionResetPatch(keepContents?: SubmissionResetContents): Record<string, unknown> {
  if (keepContents) {
    return {
      status: 'pending',
      unavailableSlots: [...keepContents.unavailableSlots],
      subjectSlots: { ...keepContents.subjectSlots },
      subjectDurations: { ...keepContents.subjectDurations },
      groupClassParticipation: { ...keepContents.groupClassParticipation },
      optionChecks: { ...keepContents.optionChecks },
      regularOnly: keepContents.regularOnly,
      submittedAt: null,
    }
  }
  return {
    status: 'pending',
    unavailableSlots: [],
    subjectSlots: {},
    subjectDurations: {},
    groupClassParticipation: {},
    optionChecks: {},
    regularOnly: false,
    submittedAt: null,
  }
}

export async function resetLectureSubmissionDoc(token: string, expectedClassroomId?: string | null, keepContents?: SubmissionResetContents) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !token) return

  const docRef = doc(db, 'lectureSubmissions', token)
  const existing = await getDoc(docRef)
  if (!existing.exists()) return
  const data = existing.data()
  if (isForeignClassroomSubmissionDoc(data, expectedClassroomId)) return

  // ★部分更新(2026-11-03・INV-07): 読んだ doc を丸ごと書き戻すと、読み→書きの間に別の書き込み(配布情報の後追い反映など)が
  //   入ったとき古い data で巻き戻す。書くのは登録解除で空へ戻す項目だけ。
  await updateDoc(docRef, buildSubmissionResetPatch(keepContents))
}

/**
 * 登録解除（countSubmitted OFF）時の共通処理（INV-07）。
 *
 * reset 前に必ずトークンを recentlyReset ガードへ add してから pending へ戻す。生徒・講師の両解除経路を
 * この1関数へ集約し、「片方だけガードを付け忘れる」非対称を構造的に不可能にする。
 *   実害（このガード add を欠くと）: 解除で楽観的に countSubmitted=false へ更新した直後、reset 完了前に
 *   届いた「まだ submitted の」古いスナップショットを購読反映が「新規提出」と誤認し、登録と盤面配置を復活させる。
 *   生徒経路は v1.5.392 で add を入れたが、講師経路（schedule-teacher-count-save の解除）に add が欠けていた回帰。
 */
export function guardAndResetLectureSubmissionDoc(
  guard: RecentlyResetGuard,
  token: string | null | undefined,
  expectedClassroomId?: string | null,
  keepContents?: SubmissionResetContents,
) {
  if (!token) return Promise.resolve()
  guard.add(token)
  return resetLectureSubmissionDoc(token, expectedClassroomId, keepContents)
}

/**
 * spec-group-lesson §C: 既に配布済みのQR(集団欄なしで作られた古いトークン)でも中3が集団参加を選べるよう、
 * 未提出(pending)ドキュメントの availableGroupClassSubjects を後埋めする。
 * 提出済み(submitted)は再提出不可なので触らない。既に同値なら書き込まない(冪等)。
 */
export async function updateSubmissionGroupClassEligibility(token: string, availableGroupClassSubjects: string[], expectedClassroomId?: string | null) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !token) return

  const docRef = doc(db, 'lectureSubmissions', token)
  const existing = await getDoc(docRef)
  if (!existing.exists()) return
  const data = existing.data() as LectureSubmissionDoc
  if (data.status === 'submitted') return
  // 本番データ保護(INV-08): 別教室の doc には書かない。
  if (isForeignClassroomSubmissionDoc(data, expectedClassroomId)) return
  const current = Array.isArray(data.availableGroupClassSubjects) ? data.availableGroupClassSubjects : []
  const isSame = current.length === availableGroupClassSubjects.length
    && current.every((value, index) => value === availableGroupClassSubjects[index])
  if (isSame) return

  // ★部分更新(INV-07): 読んだ doc を丸ごと書き戻すと、読み→書きの間に保護者が提出(Functions の update)した
  //   内容を古い data で巻き戻す。書くのは配布情報の 1 項目だけ。
  await updateDoc(docRef, { availableGroupClassSubjects: [...availableGroupClassSubjects] })
}

/**
 * Mark a submission doc as submitted (lock from phone editing).
 *
 * 室長が生徒日程表の「登録」ボタンで決めた保護者所有フィールド(集団参加 groupClassParticipation /
 * オプション optionChecks)を渡された場合は、ロックと同時に提出ドキュメントへ書き戻す。
 * これを書き戻さないと doc 側が古い(空)ままになり、購読の反映(doc→ローカル)
 * (reflectParentOwnedSubmissionFields)が室長の手動設定を空で上書きして消す。
 * 実害: 生徒日程表で中3を集団に参加登録しても「最新表示」/再読込で集団参加が消える回帰
 * (登録解除→登録の経路では resetLectureSubmissionDoc が doc の集団参加を空に戻すため特に再発しやすい)。
 * 渡されないフィールドは従来どおり既存値を保全する(講師経路など)。
 */
/**
 * 室長の「登録」で書く差分(純関数・テストで固定)。status と提出日時、渡された保護者所有フィールドだけ。
 * ★保護者が出した不可コマ・希望科目数などは**含めない**(読み→書きの間に保護者が提出しても、その内容を古い data で消さない)。
 */
export function buildSubmissionLockPatch(
  parentOwnedFields: { groupClassParticipation?: Record<string, boolean>; optionChecks?: Record<string, boolean> } | undefined,
  submittedAt: string,
): Record<string, unknown> {
  return {
    ...(parentOwnedFields?.groupClassParticipation !== undefined
      ? { groupClassParticipation: { ...parentOwnedFields.groupClassParticipation } }
      : {}),
    ...(parentOwnedFields?.optionChecks !== undefined
      ? { optionChecks: { ...parentOwnedFields.optionChecks } }
      : {}),
    status: 'submitted',
    submittedAt,
  }
}

export async function markLectureSubmissionDocAsSubmitted(
  token: string,
  parentOwnedFields?: { groupClassParticipation?: Record<string, boolean>; optionChecks?: Record<string, boolean> },
  expectedClassroomId?: string | null,
) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !token) return

  const docRef = doc(db, 'lectureSubmissions', token)
  const existing = await getDoc(docRef)
  if (!existing.exists()) return

  const data = existing.data()
  if (data.status === 'submitted') return
  // 本番データ保護: 別教室の doc はロックしない(開発用教室で他教室由来トークンを提出済みにしない)。
  if (isForeignClassroomSubmissionDoc(data, expectedClassroomId)) return

  // ★部分更新(2026-11-03・INV-07): 以前は読んだ doc を丸ごと書き戻していたため、読み(pending)→書きの間に
  //   保護者がスマホから提出すると、その不可コマ・希望科目数を読んだ時点の空の内容で消していた。
  //   書くのは buildSubmissionLockPatch の項目だけ(渡されないフィールドは既存値が残る＝講師経路など後方互換)。
  await updateDoc(docRef, buildSubmissionLockPatch(parentOwnedFields, new Date().toISOString()))
}

export async function deleteLectureSubmissionDoc(token: string) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !token) return

  const docRef = doc(db, 'lectureSubmissions', token)
  await deleteDoc(docRef)
}

/**
 * 「後から出席可能に変更」(reopenedSlots)を提出ドキュメントへ反映する。
 * 室長の変換操作(盤面/日程表)の直後に呼び、保護者/講師がQRを開いたとき黄色表示が即反映されるようにする。
 * 提出済み(submitted)ドキュメントも更新対象(変換は通常提出後に起きるため)。同値なら書き込まない(冪等)。
 */
export async function updateSubmissionReopenedSlots(token: string, reopenedSlots: string[], expectedClassroomId?: string | null) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !token) return

  const docRef = doc(db, 'lectureSubmissions', token)
  const existing = await getDoc(docRef)
  if (!existing.exists()) return
  const data = existing.data() as LectureSubmissionDoc
  // 本番データ保護(INV-08): 別教室の doc には書かない。
  if (isForeignClassroomSubmissionDoc(data, expectedClassroomId)) return
  const current = Array.isArray(data.reopenedSlots) ? data.reopenedSlots : []
  const isSame = current.length === reopenedSlots.length
    && current.every((value, index) => value === reopenedSlots[index])
  if (isSame) return

  // ★部分更新(INV-07): 提出内容(unavailableSlots・status 等)を古い data で巻き戻さないよう、この 1 項目だけ書く。
  await updateDoc(docRef, { reopenedSlots: [...reopenedSlots] })
}

export type SubmissionDistributionUpdate = {
  token: string
  occupiedSlots: Record<string, string>
  slotNumbers?: number[]
  holidayDates?: string[]
  // 定休日と強制開校日(盤面で営業日にした日)。holidayDates と合わせて提出ページの「休校日」を決める。
  closedWeekdays?: number[]
  forceOpenDates?: string[]
  groupClassSlots?: Record<string, string>
  optionLabels?: string[]
  availableSubjects?: string[]
  reopenedSlots?: string[]
  schedulePublished?: boolean
  // 講習の期間(学年ごとの講習期間 §A-2-5・2026-12-04)。生徒はその生徒の期間、講師は全体の期間。
  // 期間を後から変えたときに発行済みQRの期間を書き直す(提出済みの文書も期間だけは書き直す)。
  sessionStartDate?: string
  sessionEndDate?: string
}

/**
 * 既発行QRへ後追い反映する「配布情報」だけの差分(純関数・テストで固定)。
 * ★提出内容(status / unavailableSlots / subjectSlots / subjectDurations / groupClassParticipation / optionChecks /
 *   regularOnly / submittedAt / notifiedAt)は**決して含めない**(INV-07)。指定の無い項目はキーを作らない(既存値を残す)。
 */
export function buildSubmissionDistributionPatch(entry: SubmissionDistributionUpdate): Record<string, unknown> {
  return {
    occupiedSlots: { ...entry.occupiedSlots },
    // 既発行トークンにも最新の休日設定を反映する(後から休日を設定/解除した場合に提出側へ伝播)。
    ...(entry.holidayDates ? { holidayDates: [...entry.holidayDates] } : {}),
    // 定休日・強制開校日も同じく反映する(2026-12-23)。以前は発行時に凍結され、定休日を営業日にしても提出ページが「休校日」のままだった。
    // 空配列も書く(営業日の取り消しを伝える)。
    ...(entry.closedWeekdays ? { closedWeekdays: [...entry.closedWeekdays] } : {}),
    ...(entry.forceOpenDates ? { forceOpenDates: [...entry.forceOpenDates] } : {}),
    ...(entry.slotNumbers ? { slotNumbers: [...entry.slotNumbers], slotCount: entry.slotNumbers.length } : {}),
    // spec-group-lesson §E: 既発行QRにも最新の集団授業コマ(集理/集社)を反映する。
    ...(entry.groupClassSlots ? { groupClassSlots: { ...entry.groupClassSlots } } : {}),
    // オプション欄(開発用教室): 既発行QRにも最新のオプション文言(学年共通)を反映する。
    ...(entry.optionLabels ? { optionLabels: [...entry.optionLabels] } : {}),
    // 既発行QRにも最新の選択可能科目を反映する。理社など後から追加した科目が、
    // トークン発行済みの生徒の提出画面に出ないのを防ぐ(availableSubjects は発行時に凍結されるため)。
    // 提出済みドキュメントでも害はない(提出画面は subjectSlots>0 の科目だけ表示するため未選択科目は出ない)。
    ...(entry.availableSubjects ? { availableSubjects: [...entry.availableSubjects] } : {}),
    // 「後から出席可能に変更」(reopenedSlots)の後追い反映。変換直後の updateSubmissionReopenedSlots が
    // 失敗した場合でも、日程表を開いたタイミングでアプリ内の正へ収束させる(アプリ内 state が正)。
    ...(entry.reopenedSlots ? { reopenedSlots: [...entry.reopenedSlots] } : {}),
    // 日程公開(2026-11-03)。公開/非公開の切り替えを既発行QRへ伝える(提出後の画面で組まれたコマを出すかどうか)。
    ...(typeof entry.schedulePublished === 'boolean' ? { schedulePublished: entry.schedulePublished } : {}),
    // 講習の期間(2026-12-04)。以前は発行時に凍結され、期間を後から変えても発行済みQRの期間が変わらなかった。
    // 期間は配布情報(提出ページが出す日の範囲)。提出内容(不可コマ等)は書かない(INV-07)。空の値は書かない(作りかけの期間で上書きしない)。
    ...(entry.sessionStartDate ? { sessionStartDate: entry.sessionStartDate } : {}),
    ...(entry.sessionEndDate ? { sessionEndDate: entry.sessionEndDate } : {}),
  }
}

/**
 * Update occupiedSlots on existing submission docs so the phone screen reflects current board state.
 *
 * ★部分更新(updateDoc・2026-11-03 修正・INV-07): 以前は getDoc → `setDoc({ ...data, ... })` の丸ごと書き戻しで、
 *   読みと書きの間に保護者がスマホから提出(Functions の docRef.update)すると、提出済みを古い data(未提出)で
 *   巻き戻せた。書くのは buildSubmissionDistributionPatch の配布情報だけにする。
 * ★本番データ保護(INV-08・2026-11-03): expectedClassroomId を渡すと、別教室の doc には書き込まない
 *   (isForeignClassroomSubmissionDoc。登録・登録解除・通知済みと同じガード)。
 * 読むのは「doc があるか」と「どの教室の doc か」を確かめるためだけ(無い doc へ updateDoc すると例外になる)。
 */
export async function updateSubmissionOccupiedSlots(
  entries: SubmissionDistributionUpdate[],
  expectedClassroomId?: string | null,
) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !entries.length) return

  for (const entry of entries) {
    if (!entry.token) continue
    const docRef = doc(db, 'lectureSubmissions', entry.token)
    const existing = await getDoc(docRef)
    if (!existing.exists()) continue
    if (isForeignClassroomSubmissionDoc(existing.data(), expectedClassroomId)) continue
    await updateDoc(docRef, buildSubmissionDistributionPatch(entry))
  }
}

/**
 * QR提出通知(モーダル)を室長へ一度でも表示した提出を「通知済み」としてサーバーへ記録する。
 * notifiedAt には通知した時点の submittedAt を保存し、次回起動の初回スナップショットで
 * submittedAt === notifiedAt の提出は再通知しない(localStorage を使わずサーバーで既読管理)。
 * これにより「PCを閉じている間に届いた提出」は notifiedAt が付いていないため次回起動時に通知でき、
 * 一度でも表示した提出は二度と再通知しない。
 * 冪等: 既に同じ submittedAt で通知済みなら書き込まない。
 * 本番データ保護: expectedClassroomId を渡すと別教室の doc には書き込まない(isForeignClassroomSubmissionDoc)。
 * 書き込みは updateDoc の部分更新で notifiedAt だけを書く。全上書き(setDoc)にすると getDoc→書き込みの
 * 窓で保護者が並行して再提出(Functions の docRef.update)した提出内容を古い data で巻き戻す恐れがあるため
 * (INV-07・提出データ確定不変)。この関数は起動ごと・通知ごとに自動で走るので特にその窓を閉じる。
 */
export async function markLectureSubmissionsNotified(
  entries: Array<{ token: string; submittedAt: string }>,
  expectedClassroomId?: string | null,
) {
  const db = getFirebaseFirestoreInstance()
  if (!db || !entries.length) return

  for (const entry of entries) {
    if (!entry.token || !entry.submittedAt) continue
    const docRef = doc(db, 'lectureSubmissions', entry.token)
    const existing = await getDoc(docRef)
    if (!existing.exists()) continue
    const data = existing.data() as LectureSubmissionDoc
    if (isForeignClassroomSubmissionDoc(data, expectedClassroomId)) continue
    if (data.notifiedAt === entry.submittedAt) continue
    await updateDoc(docRef, { notifiedAt: entry.submittedAt })
  }
}

export type SubmissionChangeEntry = {
  token: string
  sessionId: string
  personType: 'student' | 'teacher'
  personId: string
  unavailableSlots: string[]
  subjectSlots: Record<string, number>
  subjectDurations: Record<string, number>
  groupClassParticipation: Record<string, boolean>
  optionChecks: Record<string, boolean>
  regularOnly: boolean
  // 講習集計結果の「提出日時」列に使う。QR提出ドキュメントの提出時刻(ISO文字列)。未設定=null。
  submittedAt: string | null
  // 「通知済み」記録(サーバー). submittedAt と一致していれば既にモーダル通知済み=再通知しない。未設定=未通知。
  notifiedAt: string | null
}

export function subscribeLectureSubmissions(
  classroomId: string,
  // isInitial=true は購読直後の初回スナップショット(=既存の提出済みドキュメントの一括配信)。
  // 起動直後に過去の提出を「新着」として通知してしまうのを呼び出し側で抑止できるようにする。
  onSubmitted: (entries: SubmissionChangeEntry[], isInitial: boolean) => void,
): () => void {
  const db = getFirebaseFirestoreInstance()
  if (!db || !classroomId) return () => {}

  const q = query(
    collection(db, 'lectureSubmissions'),
    where('classroomId', '==', classroomId),
    where('status', '==', 'submitted'),
  )

  let isInitialSnapshot = true
  const unsubscribe = onSnapshot(q, (snapshot) => {
    const isInitial = isInitialSnapshot
    isInitialSnapshot = false
    const entries: SubmissionChangeEntry[] = []
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        const data = change.doc.data() as LectureSubmissionDoc
        entries.push({
          token: change.doc.id,
          sessionId: data.sessionId,
          personType: data.personType,
          personId: data.personId,
          unavailableSlots: data.unavailableSlots ?? [],
          subjectSlots: data.subjectSlots ?? {},
          subjectDurations: data.subjectDurations ?? {},
          groupClassParticipation: data.groupClassParticipation ?? {},
          optionChecks: data.optionChecks ?? {},
          regularOnly: data.regularOnly ?? false,
          submittedAt: typeof data.submittedAt === 'string' ? data.submittedAt : null,
          notifiedAt: typeof data.notifiedAt === 'string' ? data.notifiedAt : null,
        })
      }
    }
    if (entries.length > 0) onSubmitted(entries, isInitial)
  })

  return unsubscribe
}
