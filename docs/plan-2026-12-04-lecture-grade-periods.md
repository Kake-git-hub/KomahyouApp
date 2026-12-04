# 学年ごとの講習期間 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development で作業ごとに進める（実装係 = dev-fix、レビュー = regression-reviewer）。テスト先行。手順はチェックボックス（`- [ ]`）。

**Goal:** 1 つの特別講習の中で、学年ごとに生徒の講習期間を変えられるようにする（例: 標準 3/20〜4/7、中3 だけ 3/20〜4/14）。

**Architecture:** 講習に任意項目 `studentBasePeriod`（標準の期間）と `gradePeriods`（学年ごとの行）を足し、`startDate / endDate` は全学年を合わせた全体の期間として保存のたびに計算する。
生徒の期間は純関数 `resolveStudentLecturePeriod` 1 本で決め、生徒側（未消化講習・警告・提出用QR・生徒日程表）だけがそれを使う。講師側・保護者QR・講習どうしの重なり禁止は全体の期間のまま（コードを変えない）。

**Spec:** `docs/spec-special-session-submission.md` §A-2（2026-12-04 オーナー確定）。つなぎ機能は `docs/spec-auto-assign-rules.md` §D-2。

## Global Constraints

- テスト先行。今のコードで落ちるのを見てから実装する。既存テストの assert を薄めない・書き換えない。
- `studentBasePeriod` と `gradePeriods` が無い講習は、すべての画面・計算・提出文書が今と完全に同じ。
- 学年の候補は `小1 小2 小3 小4 小5 小6 中1 中2 中3 高1 高2 高3` の 12 個。1 つの学年は 1 行にしか入れない。
- 学年は**講習の全体の開始日（`session.startDate`）**の時点で、**生年月日だけ**から引く（`src/utils/studentGradeSubject.ts` の `resolveGradeLabelFromBirthDate`）。`resolveCurrentStudentGradeLabel` は使わない（入塾前・退塾を返すため）。学年が引けない生徒は標準の期間。
- 講師の期間は全体の期間。講師側のコードは変えない。
- 機能フラグ `lectureGradePeriods`（scope `development-only`）は作成・編集欄だけを出し分ける。読む側はデータで決まる（フラグを読まない）。
- 提出文書へ書くのは配布情報だけ（`buildSubmissionDistributionPatch`）。status・unavailableSlots・subjectSlots・subjectDurations・groupClassParticipation・optionChecks・regularOnly・submittedAt は書かない（INV-07）。操作中の教室の文書だけに書く（INV-08）。
- 期間を縮めても、提出された不可コマ・盤面の講習コマ・未消化講習の数を変えない（INV-07 / INV-02 / INV-06）。
- `src/App.tsx` は CRLF を保つ（書き換えたら改行を確かめる）。
- `src/utils/scheduleHtml.ts` の埋め込みスクリプトで学年や生徒の期間を計算しない。TS 側で計算して payload で渡す（`new Function` の構文検証テストがある）。
- Functions・Firestore ルール・`parentSchedule.ts` とその functions の写しは変えない。
- `package.json` を触らない。画面の文言・文書・テストに生徒や講師の実名を書かない。
- 確認リストの項目は「操作 3 つまで → 確認 3 つまで」。`VERIFICATION_CHECKLIST_VERSION` は据え置き。
- つなぎ機能（`lectureCrossSessionAssign.ts`・`lectureCrossSessionAutoAssign`）は今回は撤去しない。併用して動くこと。
- 各作業のコミットで `CHANGELOG.md` の `## 未リリース` に 1 行（触れる INV-ID を書く）。

## Review Focus

1. **4/1 をまたぐ講習**: 生徒日程表の `currentGradeLabel` は今日の学年。期間は開始日の学年で引いているか（今日の学年を流用していないか）。
2. **全体の期間と行の食い違い**: カレンダー・Excel で標準の期間だけ変えたとき、`startDate / endDate` が必ず計算し直されるか。行を全部消したら項目ごと消えて今と同じ形に戻るか。
3. **書き直しの範囲**: 期間の書き直しが提出済み文書の提出内容を書かないか。期間が変わった講習だけでなく、日程表を開いたときの通常の後追い反映でも生徒ごとの期間を書くか。
4. **生徒側の判定の非対称**: 自動割振の候補・警告・未消化講習のモーダルの期間表示・提出ページの日付が、同じ生徒で同じ期間になるか（つなぎ機能の `extraRanges` を併用した場合も）。
5. **例外の生徒**: 生年月日が無い・開始日に入塾前・講習の途中で 4/1 に卒業する高3。

---

### Task 1: 型と純関数（生徒の期間・全体の期間・行の検査）

**Files:**
- Create: `src/components/special-data/lectureGradePeriods.ts`
- Test: `src/components/special-data/lectureGradePeriods.test.ts`
- Modify: `src/components/special-data/specialSessionModel.ts`（`SpecialSessionRow` に 2 項目）

**Interfaces (Produces):**
```ts
// specialSessionModel.ts の SpecialSessionRow に足す
studentBasePeriod?: LecturePeriod
gradePeriods?: LectureGradePeriodRow[]

// lectureGradePeriods.ts
export type LecturePeriod = { startDate: string; endDate: string }
export type LectureGradePeriodRow = { grades: string[]; startDate: string; endDate: string }
export const LECTURE_GRADE_PERIOD_GRADES: readonly string[]          // 小1〜高3 の 12 個
type PeriodSession = Pick<SpecialSessionRow, 'startDate' | 'endDate' | 'studentBasePeriod' | 'gradePeriods'>
export function hasLectureGradePeriods(session: PeriodSession): boolean           // 行が 1 つ以上
export function resolveLectureStudentGrade(session: PeriodSession, birthDate: string | undefined): string  // 開始日の学年・引けなければ ''
export function resolveStudentLecturePeriod(session: PeriodSession, student: { birthDate?: string } | null | undefined): LecturePeriod
export function computeLectureOverallPeriod(base: LecturePeriod, rows: readonly LectureGradePeriodRow[]): LecturePeriod
export function applyLectureGradePeriods<T extends SpecialSessionRow>(session: T, base: LecturePeriod, rows: readonly LectureGradePeriodRow[]): T
export function validateLectureGradePeriodRows(rows: readonly LectureGradePeriodRow[]): string | null  // 画面に出す文。問題なしは null
export function formatLectureGradePeriodNote(session: PeriodSession): string       // 一覧用 '（中3: 〜4/14）'。行が無ければ ''
export function describeNewSchoolYearGrades(session: PeriodSession, grades: readonly string[]): string  // 4/1 をまたぐときだけ '新学年では中2→中3'
```
- `applyLectureGradePeriods`: 行が空なら 2 項目を消し `startDate/endDate = base`。行があれば `studentBasePeriod = base`・`gradePeriods = rows`・`startDate/endDate = computeLectureOverallPeriod`。
- `resolveStudentLecturePeriod`: 行が無ければ `{startDate, endDate}`。学年の入った行があればその期間、無ければ `studentBasePeriod ?? {startDate, endDate}`。

**テスト（`lectureGradePeriods.test.ts`）:**
- 項目の無い講習（12/14〜1/9）: どの生徒も 12/14〜1/9。生年月日が無くても同じ。
- 標準 3/20〜4/7・中3 行 3/20〜4/14: 全体 3/20〜4/14。開始日 3/20 に中3 の生徒は 3/20〜4/14、中2 は 3/20〜4/7、生年月日なしは 3/20〜4/7。
- 学年は開始日基準: 3/20 に中2（4/1 に中3 になる）生徒は中2 の期間。
- 標準より短い行（高3 行 3/20〜3/31）: 高3 は 3/20〜3/31、全体は標準のまま。
- 標準の外の行（中3 行 4/8〜4/14）: 全体 3/20〜4/14。
- `applyLectureGradePeriods` で行を全部消すと 2 項目がキーごと消え、`startDate/endDate` が標準になる。
- 検査: 同じ学年が 2 行 → 「中3 が 2 つの行に入っています。」/ 学年が 0 個の行 → 「学年を選んでください。」/ 終了日が開始日より前 → 「終了日は開始日より後にしてください。」/ 正常は null。
- `formatLectureGradePeriodNote`: '（中3: 〜4/14）'。開始日も違えば '（中3: 3/25〜4/14）'。行が 2 つなら ' / ' でつなぐ。
- `describeNewSchoolYearGrades`: 3/20〜4/14 で ['中2'] → '新学年では中2→中3'。12/14〜1/9 では ''。

- [ ] テストを書く → `npx vitest run src/components/special-data/lectureGradePeriods.test.ts` で落ちるのを見る
- [ ] 実装して通す
- [ ] `npm run lint && npx vitest run && npm run build` → コミット（CHANGELOG 1 行）

### Task 2: 作成・編集画面・一覧・Excel・フラグ

**Files:**
- Modify: `src/components/special-data/SpecialSessionScreen.tsx`、Test: `src/components/special-data/SpecialSessionScreen.test.ts`
- Modify: `src/utils/featureRollout.ts`（`lectureGradePeriods`・scope `development-only`）、Test: `src/utils/featureRollout.test.ts`
- Modify: `src/utils/developmentStatusLedger.ts`（行 `lecture-grade-periods` を `development-only`・`featureKeys: ['lectureGradePeriods']`）

**Interfaces:** Consumes Task 1 のすべて。Produces（Task 4 が使う）: 編集の保存の直前に呼ぶ確認の差し込み口
```ts
// SpecialSessionScreen の props に足す(省略時は確認なしで保存＝今と同じ)
confirmStudentPeriodChange?: (before: SpecialSessionRow, after: SpecialSessionRow) => boolean
```

**画面:** 期間の下に折りたたみ「学年ごとに期間を変える（指定しない学年は標準の期間）」（既定は閉じる・フラグ ON かつ講師専用でないときだけ）。1 行 = 学年ボタン 12 個＋期間のカレンダー＋「この行を消す」、下に「＋ 別の期間を足す」、`describeNewSchoolYearGrades` の文、「講師の期間: 3/20 〜 4/14（全学年を合わせた期間）」。保存は `validateLectureGradePeriodRows` → `applyLectureGradePeriods` → 既存の重なり検査（全体の期間）の順。一覧の期間の後ろに `formatLectureGradePeriodNote`。

**テスト（`SpecialSessionScreen.test.ts` に describe「学年ごとの講習期間」）:**
- フラグ OFF では折りたたみが出ない。講師専用のチェックを入れても出ない。
- 中3 行 3/20〜4/14 を足して作成 → 保存された講習は全体 3/20〜4/14・`studentBasePeriod` 3/20〜4/7。
- 中3 を 2 行に入れると作成できず、検査の文が出る。
- 全体の期間が別の講習と 1 日重なると作成できない（標準だけなら重ならない場合も）。
- Excel の取り込みで、同じ講習の `studentBasePeriod / gradePeriods` が残り、開始日・終了日の列は標準の期間として扱われ全体が計算し直される。新しく増えた講習には付かない。
- 一覧に '（中3: 〜4/14）' が出る。
- フラグ OFF の教室でも、項目のある講習を編集保存すると項目が残る（落とさない）。

- [ ] テストを書く → 落ちるのを見る → 実装 → 通す → lint / vitest / build → コミット

### Task 3: 未消化講習・自動割振・警告・振替も同時に

**Files:**
- Modify: `src/components/schedule-board/lectureStock.ts`（項目の `startDate / endDate`・2 か所）、Test: `src/components/schedule-board/lecturePendingItems.test.ts`
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`（警告「絶対事項: 講習期間内割振」・`findBestMakeupAutoAssignCandidate` の候補日）
- Test: Create `src/components/schedule-board/lectureGradePeriods.wiring.test.ts`

**Interfaces:**
- Consumes: `resolveStudentLecturePeriod`。
- Changes: `buildLecturePendingItemsByEntryKey` の params に `students?: ReadonlyArray<{ id: string; birthDate?: string }>` を足す（省略時は今と同じ＝講習の期間）。呼び出し側（`ScheduleBoardScreen.tsx`・`src/utils/studentLessonLedger.ts`）は生徒を渡す。
- 警告は `isLectureOutsideAllowedPeriods(dateKey, <その生徒の期間>, <つなぎ機能の期間>)`（`lectureCrossSessionAssign.ts` の関数をそのまま使う）。
- 「未消化振替も同時に」は、トリガーした講習のその生徒の期間を候補日にする。

**テスト:**
- `lecturePendingItems.test.ts`: 標準 3/20〜4/7・中3 行 〜4/14 の講習で、中3 の提出分の項目と、手動で戻した分（manual 項目）の項目が 3/20〜4/14、中2 は 3/20〜4/7。`students` を渡さないと今と同じ。項目の無い講習は今と同じ。
- `lectureGradePeriods.wiring.test.ts`（純関数と既存の export を組み合わせて）: 中2 の講習コマを 4/10 に置くと警告の判定が true、中3 は false。中2 の自動割振の候補日に 4/8 以降が入らない（`isDateAssignableForLectureItem` に項目を渡して確認）。つなぎ機能の期間を足したときは、その期間も警告なし（既存のつなぎ機能のテストは書き換えない）。
- `ScheduleBoardScreen.tsx` の配線は `lectureCrossSessionAssign.wiring.test.ts` と同じ作法（ソースの呼び出しを確かめる）で、警告と振替の候補日が `resolveStudentLecturePeriod` を通ることを固定する。

- [ ] テストを書く → 落ちるのを見る → 実装 → 通す → lint / vitest / build → コミット（INV-09 / INV-06）

### Task 4: 提出用QR（生徒ごとの期間・期間変更の書き直し・伸ばすときの確認）

**Files:**
- Modify: `src/integrations/firebase/lectureSubmission.ts`、Test: `src/integrations/firebase/lectureSubmission.test.ts`
- Modify: `src/App.tsx`（`ensureScheduleSubmissionTokens`・期間が変わった講習の書き直し・確認の差し込み）
- Create: `src/components/special-data/lecturePeriodChange.ts`、Test: `src/components/special-data/lecturePeriodChange.test.ts`

**Interfaces:**
```ts
// lectureSubmission.ts
// ensureSubmissionTokens の students の要素に足す: period?: LecturePeriod(あれば文書の sessionStartDate/EndDate はそれ・無ければ講習の期間)
// SubmissionDistributionUpdate に足す: sessionStartDate?: string; sessionEndDate?: string(あれば patch に入れる)

// lecturePeriodChange.ts
export function selectStudentPeriodChangedSessionIds(previous: ReadonlyMap<string, string> | null, sessions: readonly SpecialSessionRow[]): string[]
export function buildStudentPeriodSignatureMap(sessions: readonly SpecialSessionRow[]): Map<string, string>  // 講習 ID → 全体・標準・行の署名
export function listExtendedSubmittedStudents(before: SpecialSessionRow, after: SpecialSessionRow, students: readonly StudentRow[]): Array<{ studentId: string; grade: string; endDate: string }>
export function buildPeriodExtensionConfirmText(extended: ReturnType<typeof listExtendedSubmittedStudents>, after: SpecialSessionRow): string
```
- `App.tsx`: QR を出す生徒の在籍判定と、各生徒の文書の期間（新規・後追い反映の両方）に `resolveStudentLecturePeriod`。講師は全体の期間を後追い反映にも入れる。期間の署名が変わった講習は、日程公開の切り替え（`selectSchedulePublishChangedSessionIds`）と同じ場所で、その講習の期間で書き直す。
- 確認: `confirmStudentPeriodChange` に `listExtendedSubmittedStudents` が 1 人以上のときだけ `window.confirm(buildPeriodExtensionConfirmText(...))`。

**テスト:**
- `lectureSubmission.test.ts`: `period` を渡した生徒の新規文書は 3/20〜4/14、渡さない生徒・講師は講習の期間。`buildSubmissionDistributionPatch` に期間を渡すと `sessionStartDate / sessionEndDate` が入り、提出内容 8 項目（Global Constraints）のキーは入らない。渡さないと期間のキーも作らない（今と同じ）。
- `lecturePeriodChange.test.ts`: 中3 行を 4/14 → 4/21 に伸ばすと、中3 で `countSubmitted` の生徒だけ返す（未提出・中2 は返さない）。縮めたときは空。確認文は「中3 の期間を 4/21 まで伸ばします。提出済みの 2 人は、伸ばした日を出られる日として扱います。」の形。署名は行の並び順だけ違っても同じ。初回（previous が null）は空。
- `App.tsx` の配線はソースの呼び出しを確かめる配線テスト（`lectureSubmissionWrites.wiring.test.ts` に足す）: 後追い反映の生徒の項目に期間が入る・期間の書き直しが `updateSubmissionOccupiedSlots` 経由（操作中の教室 ID つき）。

- [ ] テストを書く → 落ちるのを見る → 実装 → 通す → App.tsx の CRLF を確かめる → lint / vitest / build → コミット（INV-07 / INV-08）

### Task 5: 生徒日程表（登録モーダル・置けるコマ数・不可コマの範囲・期間外の灰色・集計の見出し）

**Files:**
- Modify: `src/utils/scheduleHtml.ts`、Test: `src/utils/scheduleHtml.test.ts`
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx` と `src/App.tsx`（生徒日程表の payload を作る所で生徒の期間を渡す・必要な所だけ）

**Interfaces:**
```ts
// OpenScheduleHtmlParams / payload に足す(講習ごと・行のある講習だけ。無い講習はキーを作らない)
studentLecturePeriods?: Record<string /* sessionId */, Record<string /* studentId */, { startDate: string; endDate: string }>>
export function buildStudentLecturePeriodsPayload(sessions: readonly SpecialSessionRow[], students: readonly StudentRow[]): Record<string, Record<string, LecturePeriod>>
```
- 埋め込みスクリプトは `DATA.studentLecturePeriods[sessionId][studentId]` を読み、無ければ講習の期間を使う（計算はしない）。

**テスト（`scheduleHtml.test.ts` に describe「学年ごとの講習期間」）:**
- `buildStudentLecturePeriodsPayload`: 行の無い講習はキーなし。中3 行の講習で中3 の生徒 3/20〜4/14・中2 3/20〜4/7。講師専用の講習はキーなし。
- 生成した HTML の埋め込みスクリプトが `new Function` の構文検証を通る（既存テストのまま通ること）。
- 中2 の生徒の登録モーダルの見出しが「（3/20 - 4/7）」、置けるコマ数は 3/20〜4/7 の分だけ、不可コマは 4/8 以降に付けられない。中3 は 4/14 まで。
- 生徒日程表で中2 の生徒の 4/8〜4/14 のセルに期間外の灰色のクラスが付く。行の無い講習では付かない。
- 講習集計結果の見出しに '（中3: 〜4/14）' が添わる。
- 期間の帯・期間セレクトは全体の期間 3/20〜4/14 のまま。

- [ ] テストを書く → 落ちるのを見る → 実装 → 通す → lint / vitest / build → コミット（INV-04）

### Task 6: 仕上げ（確認リスト・台帳・文書）

**Files:**
- Modify: `src/utils/verificationChecklist.ts`（+ `src/utils/verificationChecklist.test.ts` が通ること）
- Modify: `src/utils/developmentStatusLedger.ts`・`CHANGELOG.md`・`docs/spec-special-session-submission.md` §A-2（見出しの「未実装」を「開発用/テスト教室で先行中」に）

**確認リストの項目（id は `gp-1`〜`gp-4`・`introducedIn` は main に入る版）:**
- gp-1: 操作「特別講習データで、中3 だけ期間を 1 週間延ばした講習を作る」→ 確認「一覧に（中3: 〜終了日）が出る」「講師の期間が延ばした日まで出る」。
- gp-2: 操作「中3 と中2 の生徒の提出用QRを開く」→ 確認「中3 は延ばした日まで、中2 は標準の終了日までの日付が出る」。
- gp-3: 操作「中2 の未消化講習を自動割振する」「中2 の講習コマを延ばした期間の日へ手で置く」→ 確認「自動割振は標準の期間にだけ置く」「手で置いたコマに赤の警告が出る」。
- gp-4: 操作「提出済みの中3 がいる状態で中3 の期間をさらに延ばす」→ 確認「確認に提出済みの人数が出る」「その生徒の提出用QRの日付が延びる」「出られない日の印は消えない」。

- [ ] 確認リストと台帳を更新 → `npx vitest run src/utils/verificationChecklist src/utils/developmentStatusLedger`
- [ ] 盤面を触ったので `node tools/ui-patrol.mjs --out <スクラッチ領域>/ui-patrol` を回す（「変」が出たら `--baseline-ref origin/main` で切り分け）
- [ ] lint / vitest / build → コミット → regression-reviewer の全体レビュー（INV-09/07/06/02/04/08・項目なしで不変・既存テストの薄化なし）
