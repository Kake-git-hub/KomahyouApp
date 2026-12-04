import type { LectureGradePeriodRow, LecturePeriod } from './lectureGradePeriods'

// 講習集計結果の「提出方法」。'qr'=保護者/講師がQRから提出、'manual'=室長が日程表の登録操作で確定。
// 未設定=不明(この機能導入前に登録済みだった既存データ)。後方互換のため optional。
export type SubmissionMethod = 'qr' | 'manual'

export type SpecialSessionTeacherInput = {
  unavailableSlots: string[]
  // 「後から出席可能に変更」されたコマ(2026-07-18 塚田先生要望)。提出された unavailableSlots は
  // 不変のまま(INV-07)、室長の明示操作(講師日程表のセルクリック→確認)でここに追記する上書きレイヤ。
  // 実効不可 = unavailableSlots − reopenedSlots(resolveEffectiveUnavailableSlots)。
  // 登録解除では保持し、QRからの新規再提出で空にリセットする(新しい提出が正)。戻す操作は設けない(ラチェット)。
  reopenedSlots?: string[]
  countSubmitted: boolean
  submissionToken?: string
  // 講習集計結果表示用。提出(登録)された日時(ISO文字列)と方法。登録解除で null/undefined に戻す。
  // 既存データ(未搬送)や登録前は未設定=表示は '—'。後方互換のため optional。
  submittedAt?: string | null
  submissionMethod?: SubmissionMethod
  // 混入防止(2026-07-09): このトークンを発行した教室ID。開発用教室が他教室の生データを
  // コピーしたときに「他教室由来のトークン」を見分けて弾くために使う(開発用教室でのみ判定)。
  // 本番教室ではこの値を参照せず、既存(未タグ)トークンも従来どおり動く。後方互換のため optional。
  submissionTokenClassroomId?: string
  updatedAt: string
}

export type SpecialSessionStudentInput = {
  unavailableSlots: string[]
  // 「後から出席可能に変更」されたコマ(2026-07-18 塚田先生要望)。提出された unavailableSlots は
  // 不変のまま(INV-07)、室長が不可コマへ配置/移動を確認ダイアログで承認したときにここへ追記する上書きレイヤ。
  // 実効不可 = unavailableSlots − reopenedSlots(resolveEffectiveUnavailableSlots)。日程表/QRでは黄色表示。
  // 登録解除では保持し、QRからの新規再提出で空にリセットする(新しい提出が正)。戻す操作は設けない(ラチェット)。
  reopenedSlots?: string[]
  regularBreakSlots: string[]
  subjectSlots: Record<string, number>
  // spec-lecture-stock §6 / TODO4: 科目ごとの授業時間(分)。未設定=90分扱い。
  // 既存提出データとの後方互換のため追加(optional)。subjectSlots は回数のまま維持する。
  subjectDurations?: Record<string, number>
  // spec-group-lesson §C: 集団授業(中3)の参加/不参加。科目('集団理科'|'集団社会') -> true=参加。
  // 回数ではなく参加可否。未設定=不参加。既存提出データとの後方互換のため optional。
  // 講習ストック/振替には影響させず、回数表(集理/集社)にのみ反映する。
  groupClassParticipation?: Record<string, boolean>
  // 生徒日程表のオプション欄(開発用教室)。QRで提出されたチェック状態。
  // キー=行番号('0'..'4') -> true=チェック。未設定/false=未チェック(既定)。後方互換のため optional。
  optionChecks?: Record<string, boolean>
  regularOnly: boolean
  countSubmitted: boolean
  submissionToken?: string
  // 混入防止(2026-07-09): このトークンを発行した教室ID。開発用教室が他教室の生データを
  // コピーしたときに「他教室由来のトークン」を見分けて弾くために使う(開発用教室でのみ判定)。
  // 本番教室ではこの値を参照せず、既存(未タグ)トークンも従来どおり動く。後方互換のため optional。
  submissionTokenClassroomId?: string
  // 講習集計結果表示用。提出(登録)された日時(ISO文字列)と方法。登録解除で null/undefined に戻す。
  // 既存データ(未搬送)や登録前は未設定=表示は '—'。後方互換のため optional。
  submittedAt?: string | null
  submissionMethod?: SubmissionMethod
  updatedAt: string
}

// 講習の授業時間(分)。90=既定、60/45 を許容。未設定や不正値は 90 に丸める。
export const lectureDurationOptions = [90, 60, 45] as const
export type LectureDurationMinutes = (typeof lectureDurationOptions)[number]

export function resolveLectureSubjectDuration(
  input: Pick<SpecialSessionStudentInput, 'subjectDurations'> | null | undefined,
  subject: string,
): LectureDurationMinutes {
  const raw = input?.subjectDurations?.[subject]
  return raw === 60 || raw === 45 ? raw : 90
}

// spec-group-lesson §C: 集団授業の希望提出科目（中3のみ表示）。
// 盤面の GroupClassSubject と同じラベルでキーを揃える。
export const groupClassSubmissionSubjects = ['集団理科', '集団社会'] as const
export type GroupClassSubmissionSubject = (typeof groupClassSubmissionSubjects)[number]

// 集団授業の参加可否。未設定や true 以外は不参加（既定）として扱う。
export function resolveGroupClassParticipation(
  input: Pick<SpecialSessionStudentInput, 'groupClassParticipation'> | null | undefined,
  subject: string,
): boolean {
  return input?.groupClassParticipation?.[subject] === true
}

// spec-group-lesson §C / Phase 7（2026-06-16）: 生徒日程表の「登録」で集団参加チェックをまとめて保存する。
// 室長の登録メッセージ（schedule-student-count-save）が運ぶ groupClassParticipation を反映するためのヘルパ。
//   raw === undefined（unsubmit 等で集団情報を送らないケース）→ 既存値を保全（消さない）。
//   raw が指定された場合 → 既知の集団科目だけを true で抽出して採用（空オブジェクト＝全不参加も尊重）。
// これを反映しないと生徒日程表での集団登録が出席者一覧に出ない回帰になる（QR提出は別経路で反映されるため気付きにくい）。
export function resolveSavedGroupClassParticipation(
  raw: unknown,
  previous: Record<string, boolean> | null | undefined,
): Record<string, boolean> {
  if (raw === undefined) return previous ?? {}
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const result: Record<string, boolean> = {}
  for (const subject of groupClassSubmissionSubjects) {
    if (source[subject] === true) result[subject] = true
  }
  return result
}

// 「後から出席可能に変更」レイヤの共有ヘルパ群(2026-07-18)。
// 不可コマの実効判定(警告・自動割振・○×記号・在庫アイテム)は必ずこの関数を通す。
// unavailableSlots を直接読むと reopenedSlots(出席可能に変更)が効かず、黄色コマに赤警告が出続ける回帰になる。
export function resolveEffectiveUnavailableSlots(
  input: Pick<SpecialSessionStudentInput, 'unavailableSlots' | 'reopenedSlots'> | Pick<SpecialSessionTeacherInput, 'unavailableSlots' | 'reopenedSlots'> | null | undefined,
): string[] {
  if (!input) return []
  const unavailable = Array.isArray(input.unavailableSlots) ? input.unavailableSlots : []
  const reopened = new Set(Array.isArray(input.reopenedSlots) ? input.reopenedSlots : [])
  if (reopened.size === 0) return unavailable
  return unavailable.filter((slotKey) => !reopened.has(slotKey))
}

// 表示用: 「不可提出かつ出席可能に変更済み」= 黄色コマの集合(交差)。
// reopenedSlots 単独では表示しない(新規再提出後の残骸を黄色に出さないため、必ず unavailableSlots との交差を取る)。
export function resolveReopenedUnavailableSlots(
  input: Pick<SpecialSessionStudentInput, 'unavailableSlots' | 'reopenedSlots'> | Pick<SpecialSessionTeacherInput, 'unavailableSlots' | 'reopenedSlots'> | null | undefined,
): string[] {
  if (!input) return []
  const reopened = new Set(Array.isArray(input.reopenedSlots) ? input.reopenedSlots : [])
  if (reopened.size === 0) return []
  const unavailable = Array.isArray(input.unavailableSlots) ? input.unavailableSlots : []
  return unavailable.filter((slotKey) => reopened.has(slotKey))
}

export type ReopenSlotTarget = {
  personType: 'student' | 'teacher'
  personId: string
  slotKey: string
}

// 「出席可能に変更」のラチェット追記(純関数)。対象者の unavailableSlots に含まれ、まだ reopenedSlots に
// 無い slotKey だけを追加する(冪等・再実行しても二重追加しない)。該当が無いセッション/入力は参照を維持する。
// 提出データ(unavailableSlots)自体は変更しない(INV-07: 提出はユーザーの登録解除でのみ消える)。
export function appendReopenedSlots(
  sessions: SpecialSessionRow[],
  targets: ReopenSlotTarget[],
  updatedAt: string,
): SpecialSessionRow[] {
  if (targets.length === 0) return sessions
  return sessions.map((session) => {
    let studentInputs = session.studentInputs
    let teacherInputs = session.teacherInputs
    let changed = false
    for (const target of targets) {
      const dateKey = target.slotKey.split('_')[0] ?? ''
      if (!dateKey || dateKey < session.startDate || dateKey > session.endDate) continue
      if (target.personType === 'student') {
        const input = studentInputs[target.personId]
        if (!input || !input.unavailableSlots.includes(target.slotKey)) continue
        if ((input.reopenedSlots ?? []).includes(target.slotKey)) continue
        studentInputs = {
          ...studentInputs,
          [target.personId]: {
            ...input,
            reopenedSlots: [...(input.reopenedSlots ?? []), target.slotKey].sort((left, right) => left.localeCompare(right, 'ja', { numeric: true })),
            updatedAt,
          },
        }
        changed = true
      } else {
        const input = teacherInputs[target.personId]
        if (!input || !input.unavailableSlots.includes(target.slotKey)) continue
        if ((input.reopenedSlots ?? []).includes(target.slotKey)) continue
        teacherInputs = {
          ...teacherInputs,
          [target.personId]: {
            ...input,
            reopenedSlots: [...(input.reopenedSlots ?? []), target.slotKey].sort((left, right) => left.localeCompare(right, 'ja', { numeric: true })),
            updatedAt,
          },
        }
        changed = true
      }
    }
    if (!changed) return session
    return { ...session, studentInputs, teacherInputs, updatedAt }
  })
}

export type SpecialSessionRow = {
  id: string
  label: string
  startDate: string
  endDate: string
  teacherInputs: Record<string, SpecialSessionTeacherInput>
  studentInputs: Record<string, SpecialSessionStudentInput>
  createdAt: string
  updatedAt: string
  /**
   * 講習の日程(盤面で組んだ講習コマ)を保護者へ見せてよいか(オーナー確定 2026-11-03・機能フラグ lectureSchedulePublishToggle)。
   * - false / 未設定 … 非公開(false はフラグ ON の教室で新しく作った講習の初期値)。提出用QRに講習コマを載せず、
   *   提出後は組まれたコマを隠す。保護者QRにも講習コマを出さない。
   *   ★未設定はこの項目ができる前に作った講習。2026-11-03 は「公開」扱いだったが、2026-11-08 オーナー指示
   *   「本番教室のすでに作成済みの特別講習をすべて非公開にして」で非公開へ改めた(本番 2 校の講習 10 件はすべて未設定だった)。
   * - true … 公開(室長が「保護者への公開」を押したときだけ)。
   * 判定は必ず isSpecialSessionSchedulePublished を通す(各所で比較を散らさない。提出用QR・保護者QR・提出 API の GET も同じ答え)。
   */
  schedulePublished?: boolean
  /**
   * 講師専用の講習(オーナー確定 2026-11-03・機能フラグ teacherOnlySpecialSession)。講師の予定(出勤できないコマ)だけを集める。
   * - true … 生徒側から全部隠す: 生徒日程表(講習の切り替え・講習回数・提出用QR)・生徒の提出用QRの発行・保護者QR・
   *   盤面で生徒を講習として足すときの講習の選択・未消化講習に出さない。講師日程表と講師の提出用QRには従来どおり出す。
   * - 未設定 / false … 従来どおり(生徒にも出る)。
   * ★作成するときにだけ付けられる(あとから付け外ししない・オーナー確定 2026-11-03)。発行済みの生徒QRが残る状態を作らないため。
   * ★判定は必ず isTeacherOnlySpecialSession を通す(各所で `=== true` を散らさない)。生徒向けの一覧は selectStudentFacingSpecialSessions。
   */
  teacherOnly?: boolean
  /**
   * 学年ごとの講習期間(オーナー確定 2026-12-04・spec-special-session-submission §A-2)。どちらも無い講習は今と完全に同じ。
   * - studentBasePeriod … 標準の期間(どの行にも入っていない学年の生徒の期間)。
   * - gradePeriods … 学年ごとの行。1 つの学年は 1 行にしか入れない。
   * startDate / endDate は全学年を合わせた全体の期間(applyLectureGradePeriods が保存のたびに計算する)。
   * ★生徒の期間は必ず resolveStudentLecturePeriod を通す(INV-09)。講師の期間は全体の期間。
   */
  studentBasePeriod?: LecturePeriod
  gradePeriods?: LectureGradePeriodRow[]
}

/**
 * 提出用QRの文書に書く「日程公開」(2026-11-03)。トグルが使えない教室(フラグ OFF)は常に公開。
 * ★講師専用の講習は公開トグルを出さないので常に公開扱い(レビュー指摘 M-2: 非公開のままだと講師の提出後の画面が「準備中」から戻せない)。
 */
export function resolveSubmissionSchedulePublished(session: Pick<SpecialSessionRow, 'schedulePublished' | 'teacherOnly'>, toggleEnabled: boolean): boolean {
  return !toggleEnabled || isTeacherOnlySpecialSession(session) || isSpecialSessionSchedulePublished(session)
}

/** 講師専用の講習か(生徒・保護者には出さない)。true のときだけ講師専用。 */
export function isTeacherOnlySpecialSession(session: Pick<SpecialSessionRow, 'teacherOnly'> | null | undefined): boolean {
  return session?.teacherOnly === true
}

/**
 * 生徒・保護者に見せる講習だけに絞る(講師専用を除く)。生徒日程表の payload・盤面で生徒を講習として足す選択・未消化講習が使う。
 * 講師側(講師日程表・講師の提出用QR・講師の自動配置)には使わない(講師専用も出す)。
 */
export function selectStudentFacingSpecialSessions<T extends Pick<SpecialSessionRow, 'teacherOnly'>>(sessions: readonly T[] | null | undefined): T[] {
  return (sessions ?? []).filter((session) => !isTeacherOnlySpecialSession(session))
}

/**
 * 講習を新しく作るときの講師専用の項目。チェックが使える教室(機能フラグ ON)でチェックしたときだけ teacherOnly: true を付ける。
 * それ以外(フラグ OFF・チェックなし)は項目を付けない(未設定=従来どおり)。
 */
export function resolveNewSpecialSessionTeacherOnlyFields(featureEnabled: boolean, checked: boolean): Pick<SpecialSessionRow, 'teacherOnly'> {
  return featureEnabled && checked ? { teacherOnly: true } : {}
}

/** 講習の日程を保護者へ見せてよいか。true のときだけ公開。未設定(既存の講習)も非公開(オーナー指示 2026-11-08)。 */
export function isSpecialSessionSchedulePublished(session: Pick<SpecialSessionRow, 'schedulePublished'> | null | undefined): boolean {
  return session?.schedulePublished === true
}

/**
 * 講習を新しく作るときの日程公開の初期値。トグルが使える教室(機能フラグ ON)では非公開(false)で始める。
 * フラグ OFF の教室では項目を付けない(提出用QRは resolveSubmissionSchedulePublished がフラグ OFF を常に公開にする)。
 * ★2026-11-08 から未設定も非公開扱い(isSpecialSessionSchedulePublished)。2026-11-08 時点で全教室フラグ ON。
 */
export function resolveNewSpecialSessionScheduleFields(toggleEnabled: boolean): Pick<SpecialSessionRow, 'schedulePublished'> {
  return toggleEnabled ? { schedulePublished: false } : {}
}

/**
 * 日程公開が前回から変わった講習の ID(2026-11-03 レビュー指摘 M2)。
 * 切り替えた講習の提出用QRを、日程表の表示期間に関係なくすぐ書き直すために使う。
 * previous が null(初回)なら空。前回に無かった講習(新規作成・教室の切り替え)は数えない。
 */
export function selectSchedulePublishChangedSessionIds(previous: ReadonlyMap<string, boolean> | null, sessions: readonly SpecialSessionRow[]): string[] {
  if (!previous) return []
  return sessions
    .filter((session) => previous.has(session.id) && previous.get(session.id) !== isSpecialSessionSchedulePublished(session))
    .map((session) => session.id)
}

export function buildSchedulePublishedMap(sessions: readonly SpecialSessionRow[]): Map<string, boolean> {
  return new Map(sessions.map((session) => [session.id, isSpecialSessionSchedulePublished(session)]))
}

/** 1 講習の日程公開を切り替える(他の講習・他の項目は触らない)。同じ値なら同じ配列を返す。 */
export function setSpecialSessionSchedulePublished(sessions: SpecialSessionRow[], sessionId: string, published: boolean, updatedAt: string): SpecialSessionRow[] {
  let changed = false
  const next = sessions.map((session) => {
    if (session.id !== sessionId) return session
    if (isSpecialSessionSchedulePublished(session) === published && session.schedulePublished !== undefined) return session
    changed = true
    return { ...session, schedulePublished: published, updatedAt }
  })
  return changed ? next : sessions
}

/**
 * 特別講習一覧の並び順(オーナー指示 2026-11-03「特別講習一覧が並び替わらないように、講習期間が新しいものを上からソートで固定して」)。
 * 期間が未設定の講習(作りかけ)を先頭、そのあとは開始日の新しい順 → 終了日の新しい順 → 作成日時 → id。
 * ★更新日時(updatedAt)では並べない: 日程公開の切り替えや編集のたびに行が上へ跳んでいた(〜v1.5.679)。
 */
export function sortSpecialSessionsForList<T extends Pick<SpecialSessionRow, 'id' | 'startDate' | 'endDate' | 'createdAt'>>(sessions: readonly T[]): T[] {
  return sessions.slice().sort((left, right) => {
    const leftUnset = left.startDate ? 1 : 0
    const rightUnset = right.startDate ? 1 : 0
    if (leftUnset !== rightUnset) return leftUnset - rightUnset
    return right.startDate.localeCompare(left.startDate)
      || right.endDate.localeCompare(left.endDate)
      || (right.createdAt ?? '').localeCompare(left.createdAt ?? '')
      || left.id.localeCompare(right.id)
  })
}

export const removedDefaultSpecialSessionIds = [
  'session_2026_summer',
  'session_2026_spring',
  'session_2026_exam',
  'session_2026_winter',
]

export const initialSpecialSessions: SpecialSessionRow[] = []