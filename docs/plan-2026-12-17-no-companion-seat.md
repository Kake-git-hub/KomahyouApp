# 同席不可（生徒と講師の 1 対 1）実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development で作業ごとに進める（実装係 = dev-fix、レビュー = regression-reviewer）。テスト先行。手順はチェックボックス（`- [ ]`）。

**状態:** 実装済み（開発用教室・テスト教室で先行）。実装で決めたことは spec §11-6（`docs/spec-template-conflict-v2.md`）。オーナー承認は 2026-12-17「その案でよい」（D1〜D13 と「決めてもらう点」3 つ）。

**Goal:** テンプレで「同席不可」にした通常授業の机には、もう 1 人の生徒を手動でも自動割当でも置けないようにする。

**Architecture:** 印は席ではなく**テンプレの通常授業 1 件（生徒 × 科目 × 曜日 × 時限 × 講師）**に付ける（`noCompanion`）。テンプレ → 授業行 → 盤面の生徒の項目へそのまま運ぶ。
盤面では「隣の席の生徒に印があれば、この席は閉じている」を純関数 1 本（`noCompanion.ts`）で判定し、生徒を席へ置くすべての経路がそれを通す。印は生徒の項目に乗るので、机の並べ替え・丸ごと振替・講師の入れ替えで机が動いても一緒に動く。

**Tech Stack:** React + TypeScript、vitest（`npx vitest run <ファイル>`）。Cloud Functions と Firestore ルールは変えない。

**Spec:** `docs/spec-template-conflict-v2.md` に §11「同席不可」を足す（Task 1・spec-curator）。それまでの正本はこの文書の「設計」。

## 設計

オーナーの要望（2026-12-17）: 指定の生徒と講師の 1 対 1 を守る。テンプレで生徒セルを押したとき「生徒追加」とは別に「同席不可」を置け、その席は盤面で入力不可・自動割当でも入力不可。印は生徒に付けたいが、科目によって違う。進め方は「机に付ける」案。

### オーナーが決めたこと

- テンプレの空いている生徒セルを押して「同席不可」を置く。
- 置かれた席は、盤面で手動でも自動割当でも生徒を置けない。
- 同じ生徒でも科目によって 1 対 1 かどうかが違う → 印はテンプレの授業 1 件ごとに付ける（生徒全体の設定にはしない）。

### Claude の案（承認してほしい決めごと）

| # | 決めごと | 理由 |
|---|---|---|
| D1 | 印は「空いている席」ではなく、**隣に座っている生徒の授業**に付ける。画面では空いている側の席に「同席不可」と出す | テンプレの席の位置（生徒 1／生徒 2）は盤面に残らない（1 人だけの机は上の席へ寄せる・「上に詰める」並べ替え）。席に付けると途中でずれる |
| D2 | テンプレで「同席不可」を置けるのは、**生徒が 1 人だけ居る机の空いている席**だけ。生徒が居ない机・2 人居る机には置けない | 守る相手（指定の生徒）が居ないと印の意味が決まらない |
| D3 | 盤面の閉じた席を押すと、メニューは「この日だけ同席可にする」1 つだけ。押すとその日のその机だけ普通の空き席に戻る。戻した席のメニューに「同席不可に戻す」を出す | 急な振替でその日だけ 2 人にしたい場面の逃げ道。テンプレを直さずに済む |
| D4 | **すでに隣に居る手入力の生徒（振替・講習・手動追加）は消さない・動かさない。** 同席不可の生徒に警告「同席不可の机に同席の生徒がいます」を出すだけ。テンプレ保存の反映・読み込み直しでも同じ | 既存の原則「手入力が勝つ」（spec-template-conflict-v2 §1-1）。自動で追い出すと振替が消える事故になる |
| D5 | 同席不可の生徒が**休み・振無休・別日へ移動**した日は、その机は 2 席とも普通に使える。休みを解除して席へ戻すと印も戻る | 生徒が居ない日まで席を塞ぐと机が無駄になる |
| D6 | 同席不可の生徒を**手で動かす**と印は一緒に動く。動かす先の机にほかの生徒が居れば止める（文言「同席不可の授業は、ほかの生徒がいる机へ移せません」）。入れ替えも、結果として同席になるものは止める | 印は授業に付くので、置き場所が変わっても 1 対 1 のまま |
| D7 | 休みにして**未消化振替から置き直した授業には印を引き継がない**（第 1 版の限界）。振替先も 1 対 1 にしたいときは、置いた後に隣の席へメモを置く | 未消化の台帳（在庫）に印を持たせると会計の経路に触れる。まず範囲を絞る |
| D8 | 講師が替わっても印は残る（講師だけ入替・代講・講師の休み） | 守るのは「その授業はほかの生徒と同席させない」。講師が誰でも 1 対 1 |
| D9 | 自動割当は閉じた席を候補にしない。警告「講師1人に生徒2人配置」は同席不可の生徒には出さない | ルールどおりに置けない席で警告が出続けるのを防ぐ |
| D10 | 表示は**盤面とテンプレ作成の画面だけ**（空いている側の席にグレーで「同席不可」）。配布用盤面・盤面 PDF・生徒日程表・講師日程表・保護者 QR には出さない（空席に見える）。授業回数にも数えない | 第 1 版は室長の画面だけ。外へ出す表示は要望が出てから |
| D11 | 閉じた席にはメモも置けない（D3 のメニュー 1 つだけ） | 閉じた席の操作を 1 つに絞る。メモを置きたければ先に「この日だけ同席可」 |
| D12 | 機能フラグ `noCompanionSeat`（`development-only`）。フラグは**置く・解除するボタンだけ**を出し分ける。席を閉じる判定はデータで決まる（フラグを読まない） | 既存の作法（講師専用の特別講習・学年ごとの講習期間）と同じ。印を持つデータは開発用教室・テスト教室にしか生まれない |
| D13 | テンプレの Excel 出力は空いている側の生徒セルに `同席不可` と書き、取り込みは同じ文字列を印として読む | 出力 → 取り込みで印が消えない |

### オーナーに決めてもらう点

1. **D4**: あとからテンプレで同席不可にした机に、すでに振替や講習の生徒が居たとき、「残して警告だけ」でよいか。
2. **D7**: 振替先へ印を引き継がない第 1 版でよいか。
3. **D10**: 配布用盤面と盤面 PDF に「同席不可」を出さなくてよいか。

### 範囲外

- 生徒を置く経路ごとに違う「席が空いているか」の判定（メモを見る・見ない、出欠記録を見る・見ない）を 1 本にまとめること。今の挙動を変えるので別の作業にする。この計画は**同席不可の判定だけ**を全経路へ足す。
- 基本データで生徒に「いつも 1 対 1」を設定する機能。
- 相性制約（この 2 人は同席させない）との統合。

## Global Constraints

- テスト先行。今のコードで落ちるのを見てから実装する。既存テストの assert を薄めない・書き換えない（`*.matrix.test.ts` は足すだけ）。
- `noCompanion` の無いテンプレ・盤面は、すべての画面・計算・保存データが今と完全に同じ。
- 席が閉じているかの判定は `src/components/schedule-board/noCompanion.ts` の関数だけで行う。ほかの場所で `student.noCompanion` を直接読んで判定しない（表示とテンプレの往復を除く）。
- 印を `studentSlots` に生徒として入れない。`DeskLesson` や `DeskCell` に項目を足さない（「2 席とも空なら `lesson = undefined`」の処理が多数あり、印が消える）。
- 既存の関数を書き換える前に `git log -L` / `git blame` で過去の修正を確かめる（regression-guard）。`mergeManagedDeskLesson`・`mergeManagedStudentIdentity` の同一性補完（commit `6793374`）を spread で単純化しない。
- 手入力の生徒を反映・再マージで消さない・動かさない（INV-02）。同じ入力に 2 回当てても結果が変わらない（INV-03）。テンプレ反映日より前の週は変えない（INV-10）。
- 画面の文言は「同席不可」「この日だけ同席可にする」「同席不可に戻す」「同席不可を解除」。内部の言葉（フラグ名・項目名）を画面に出さない。
- Cloud Functions・`functions/src/generated/`・Firestore ルールは変えない。`src/utils/parentSchedule.ts` を変えたときだけ `npm --prefix functions run sync-shared` を流す。
- 公開リポジトリなので、テストデータ・文書に生徒や講師の実名を書かない（`s001`・`t001`・「生徒A」）。
- コミットごとに `CHANGELOG.md` の `## 未リリース` へ 1 行。`package.json` の version は手で変えない。コミット文に触れた INV 番号を書く。

## Review Focus

1. 印のある生徒の隣に、テンプレ保存の反映で手入力の生徒（振替）が**ほかの席から回されて**入る → 回さない。もとの席に残る（Task 5 のテスト）。
2. 「この日だけ同席可」にした机が、ページを読み込み直した後・テンプレを保存し直した後・その週にほかの手入力が無いときも、同席可のまま（Task 4・Task 5 のテスト）。
3. 同席不可の生徒と、2 人机の生徒を入れ替える → 止まる。盤面は 1 文字も変わらない（Task 6 のテスト）。
4. テンプレで印だけを付けた・外した（生徒も講師も同じ）保存 → 「変更なし」にならず、今日以降の盤面に反映される。未保存の判定も変わる（Task 3・Task 5 のテスト）。
5. 同席不可の生徒を休みにする → 隣が開く → 隣へ振替を置く → 休みを解除する → 2 人とも残り、同席不可の生徒に警告が出る。どちらも消えない（Task 6・Task 7 のテスト）。

---

### Task 1: 仕様の正本と機能フラグ

**Files:**
- Modify: `docs/spec-template-conflict-v2.md`（§1-1 の表に 2 行・新しい §11「同席不可」）
- Modify: `src/utils/featureRollout.ts`、`src/utils/developmentStatusLedger.ts`
- Test: `src/utils/featureRollout.test.ts`、台帳の既存テスト

**Interfaces:**
- Produces: 機能フラグのキー `noCompanionSeat`（scope `development-only`）。読み方は既存の `isFeatureEnabledForClassroom`。

- [ ] **Step 1:** spec-curator を起動し、この文書の「設計」D1〜D13（オーナーの回答を反映した形）を `docs/spec-template-conflict-v2.md` §11 に書く。§1-1 の表へ「18 同席不可の印（テンプレの授業に付く）／テンプレ／―／新テンプレのとおりに付け直す」「19 この日だけ同席可（盤面の記録）／手入力／―／残す。印がテンプレから消えたら一緒に消える」を足す。§8 に触れる INV（02・03・09・10・12）を足す。
- [ ] **Step 2:** フラグのテストを足す（`noCompanionSeat` が開発用教室とテスト教室で true、本番の教室 ID で false）。落ちるのを見る。
- [ ] **Step 3:** `featureRolloutRegistry` に `noCompanionSeat: { scope: 'development-only', description: 'Template editor "no companion" mark button and the board per-day release button. Seat blocking itself is data-driven.' }` を足す。`developmentStatusLedger.ts` の「開発・テスト教室だけの機能」へ 1 行足す（題名「同席不可（1 対 1 の机）」）。
- [ ] **Step 4:** `npx vitest run src/utils` が通る。コミット。

### Task 2: 判定の純関数（`noCompanion.ts`）

**Files:**
- Create: `src/components/schedule-board/noCompanion.ts`、`src/components/schedule-board/noCompanion.test.ts`
- Modify: `src/components/schedule-board/types.ts`

**Interfaces:**
- Produces（types.ts）: `StudentEntry` に `noCompanion?: true`（テンプレが付ける）と `noCompanionReleased?: true`（盤面の「この日だけ同席可」）。`StudentStatusEntry` に `noCompanion?: true`（休みの間の控え・D5）。
- Produces（noCompanion.ts）:

```ts
export const NO_COMPANION_LABEL = '同席不可'
export const NO_COMPANION_SEAT_CLASS = 'sa-no-companion-seat'
export const NO_COMPANION_MOVE_BLOCKED_MESSAGE = '同席不可の授業は、ほかの生徒がいる机へ移せません'
export const NO_COMPANION_SEAT_BLOCKED_MESSAGE = '同席不可の席には置けません'
export const NO_COMPANION_VIOLATION_WARNING = '同席不可の机に同席の生徒がいます'

type Seat = 0 | 1
type DeskSeats = Pick<DeskCell, 'lesson'> | null | undefined

/** 印が効いている生徒か（印があり、この日だけ同席可にしていない）。 */
export function isNoCompanionActive(student: Pick<StudentEntry, 'noCompanion' | 'noCompanionReleased'> | null | undefined): boolean
/** この席は同席不可で閉じているか（この席に生徒が居らず、隣の席の生徒の印が効いている）。 */
export function isSeatClosedByNoCompanion(desk: DeskSeats, seat: number): boolean
/** この席は「この日だけ同席可」にした席か（この席に生徒が居らず、隣の生徒に noCompanion と noCompanionReleased がある）。 */
export function isSeatReleasedFromNoCompanion(desk: DeskSeats, seat: number): boolean
/** incoming をこの席へ置くと同席不可に反するか（席が閉じている、または incoming の印が効いていて隣に生徒が居る）。 */
export function wouldPlacementBreakNoCompanion(desk: DeskSeats, seat: number, incoming: Pick<StudentEntry, 'noCompanion' | 'noCompanionReleased'> | null | undefined): boolean
/** 机の中で、印が効いているのに隣に生徒が居る席の番号（警告を出す生徒の席）。 */
export function findNoCompanionViolationSeats(desk: DeskSeats): Seat[]
/** 「この日だけ同席可にする」／「同席不可に戻す」。対象が無ければ null。入力の机は変えない。 */
export function releaseNoCompanionSeat(desk: DeskCell, closedSeat: number): DeskCell | null
export function restoreNoCompanionSeat(desk: DeskCell, releasedSeat: number): DeskCell | null
/** テンプレ（権威）の印を盤面の生徒へ写す。テンプレに印が無ければ両方の項目を消す。あれば noCompanion を付け、盤面側の noCompanionReleased は保つ。 */
export function applyTemplateNoCompanionMark(boardStudent: StudentEntry, templateStudent: Pick<StudentEntry, 'noCompanion'>): StudentEntry
```

- [ ] **Step 1:** `noCompanion.test.ts` を書く。最低限の場合分け:
  - 隣が印あり → `isSeatClosedByNoCompanion` true。隣が印なし・隣が空・机に授業なし・印ありでも `noCompanionReleased` → false。印のある生徒**本人の席**は false。
  - `wouldPlacementBreakNoCompanion`: 閉じた席 → true。印のある生徒を、隣に生徒の居る席へ → true。印のある生徒を空の机へ → false。印の無い生徒を普通の空き席へ → false。
  - `findNoCompanionViolationSeats`: `[印あり, 手入力]` → `[0]`。`[印あり, null]` → `[]`。
  - `releaseNoCompanionSeat` → 隣の生徒に `noCompanionReleased: true`、入力は不変。`restoreNoCompanionSeat` で元と `toEqual`。閉じていない席 → null。
  - `applyTemplateNoCompanionMark`: テンプレに印なし → 盤面の `noCompanion` と `noCompanionReleased` が両方 `undefined`（キーごと無い）。テンプレに印あり・盤面が解除済み → 両方 true。
- [ ] **Step 2:** `npx vitest run src/components/schedule-board/noCompanion.test.ts` が「モジュールが無い」で落ちるのを見る。
- [ ] **Step 3:** types.ts に 3 項目（説明コメントつき・§11 への参照）を足し、`noCompanion.ts` を実装する。
- [ ] **Step 4:** テストが通る。`npx tsc -b` が通る。コミット。

### Task 3: テンプレの型・正規化・Excel・授業行・テンプレ作成の画面

**Files:**
- Modify: `src/components/regular-template/regularLessonTemplate.ts`、`src/components/basic-data/regularLessonModel.ts`
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`（テンプレ作成の画面: `handleTemplateStudentClick`・空欄メニュー・`handleTemplateConfirmAdd`・`handleTemplateMoveStudent`）
- Modify: `src/components/schedule-board/BoardGrid.tsx`
- Modify: テンプレの差分を数える所（`templateDefinitionDiff` を定義しているファイル）
- Test: `regularLessonTemplate.test.ts`、`regularLessonModel` のテスト、`noCompanionTemplateEditor.test.ts`（新規）、`ScheduleBoardScreen.featureFlags.wiring.test.ts`

**Interfaces:**
- Consumes: Task 2 の `isSeatClosedByNoCompanion`・`wouldPlacementBreakNoCompanion`・`NO_COMPANION_LABEL`・`NO_COMPANION_SEAT_CLASS`、Task 1 のフラグ。
- Produces:
  - `RegularLessonTemplateStudent.noCompanion?: true`
  - `RegularLessonRow.noCompanion?: boolean`（生徒が 1 人だけの行でだけ意味を持つ）
  - テンプレ作成の画面用の純関数（`regularLessonTemplate.ts`）:

```ts
/** テンプレ作成の画面で、机の空いている席に「同席不可」を置く。生徒がちょうど 1 人の机の空席でなければ null。入力は変えない。 */
export function setTemplateEditorNoCompanion(desk: DeskCell, emptySeat: number): DeskCell | null
/** 「同席不可を解除」。閉じた席でなければ null。 */
export function clearTemplateEditorNoCompanion(desk: DeskCell, closedSeat: number): DeskCell | null
```

- [ ] **Step 1: テスト（テンプレのデータ）**
  - `normalizeRegularLessonTemplate`: 1 人机の `noCompanion: true` は残る。2 人机の `noCompanion` は落ちる。`true` 以外の値（`'yes'`・`1`）は落ちる。
  - `buildTemplateBoardCells` → `convertTemplateCellsToTemplate` の往復で印が残る。
  - `buildRegularLessonsFromTemplate`: 印のある机の行に `noCompanion: true`。生徒 2 の席に居る生徒に印があっても、行では生徒 1 へ寄り `noCompanion: true` が残る。
  - Excel: `buildRegularLessonTemplateWorkbook` → `parseRegularLessonTemplateWorkbook` の往復で印が残る。空いている側のセルの値が `同席不可`。
  - テンプレの差分: 生徒・講師・科目が同じで印だけ違う 2 つのテンプレ → 「変更あり」と数える（Review Focus 4）。
- [ ] **Step 2: テスト（テンプレ作成の画面）** `noCompanionTemplateEditor.test.ts`
  - `setTemplateEditorNoCompanion`: 1 人机の空席 → 隣の生徒に `noCompanion: true`。0 人机・2 人机・生徒の居る席 → null。
  - 閉じた席への「既存生徒追加」は止まる（`wouldPlacementBreakNoCompanion` を通す）。印のある生徒を、生徒の居る机の空席へ移動 → 止まる。空の机へ移動 → 印ごと移る。
  - 配線テスト: フラグ OFF の教室では空欄メニューに「同席不可」のボタンが無い。
- [ ] **Step 3:** すべて落ちるのを見る。
- [ ] **Step 4:** 実装する。
  - 正規化・往復・Excel・行の作成に印を通す（手本は `checklistPrepTeacherId` を通す `resolveChecklistPrepTemplateTeacherMark`）。`normalizeRegularLessonStudentColumns` が生徒 2 を 1 へ寄せても行の `noCompanion` は残す。
  - 空欄メニュー（`mode: 'empty'`）に「同席不可」ボタン（`data-testid="menu-set-no-companion-button"`・D2 の条件を満たす席でだけ出す・フラグ ON だけ）。閉じた席を押したときは「同席不可を解除」（`data-testid="menu-clear-no-companion-button"`）だけを出す。どちらも `pushTemplateUndo` を先に呼ぶ。
  - `BoardGrid.tsx` の `renderStudentCell`: 生徒もメモも無く `isSeatClosedByNoCompanion` が true の席に、クラス `NO_COMPANION_SEAT_CLASS`・文字 `NO_COMPANION_LABEL` をグレーで出す（盤面とテンプレ作成の画面で同じ部品）。PDF 用の写しではこのクラスを外す（D10・保留の下段のクラスを外す既存の処理と同じ場所）。
- [ ] **Step 5:** `npx vitest run src/components/regular-template src/components/basic-data src/components/schedule-board/noCompanionTemplateEditor.test.ts` が通る。コミット。

### Task 4: テンプレ → 盤面の展開と再マージ

**Files:**
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`（`buildManagedRegularLessonsRange`・`mergeManagedStudentIdentity`・`mergeManagedDeskLesson`・`overlayManualRegularAdditionsOnPlannedCells`）
- Modify: `src/components/schedule-board/boardWeekTrim.ts`
- Test: `src/components/schedule-board/noCompanionRemerge.test.ts`（新規）、`boardWeekTrim.test.ts`

**Interfaces:**
- Consumes: Task 2 の `applyTemplateNoCompanionMark`・`isSeatClosedByNoCompanion`、Task 3 の `RegularLessonRow.noCompanion`。
- Produces: 盤面の通常授業の生徒に `noCompanion` が付く。以降の Task はこれを前提にする。

- [ ] **Step 1: テスト** `noCompanionRemerge.test.ts`
  - 印のある行から作った週で、その生徒に `noCompanion: true`。印の無い行の生徒にはキーが無い。
  - 再マージ（`mergeManagedWeek`）: テンプレで印を外すと盤面の生徒の `noCompanion` と `noCompanionReleased` が消える。印を付けると付く。
  - 「この日だけ同席可」（`noCompanionReleased`）は再マージを 2 回当てても残る（INV-03・Review Focus 2）。
  - 印のある生徒の隣に手入力の振替が居る机を再マージ → 振替はその席に残る（消えない・動かない・D4）。
  - 机の 2 席がテンプレの生徒で埋まり、盤面の手入力が「空いている席へ回される」経路（`mergeManagedDeskLesson` の `emptySlotIndex`）で、空いている席が閉じた席しか無い → 既存の「元の席の管理生徒を上書きする」へは**進めず**、今のとおり空いている席へ入れる（手入力を失わない・D4）。結果は 2 人同席で、Task 7 の警告の対象になることをコメントで固定する。
  - テンプレ反映日より前の週には印が付かない（INV-10）。
  - `weekHasManualBoardData`: `noCompanionReleased` のある生徒だけが居る週 → true（週の間引きで消えない）。
- [ ] **Step 2:** 落ちるのを見る。
- [ ] **Step 3:** 実装する。`buildManagedRegularLessonsRange` は行の `noCompanion` が true で生徒が 1 人のときだけ生徒の項目へ付ける。`mergeManagedStudentIdentity` は戻り値に `applyTemplateNoCompanionMark` を通す（既存の同一性補完の行は 1 行も消さない）。
- [ ] **Step 4:** 新規テストと `npx vitest run src/components/schedule-board` 全体が通る。コミット（INV-02・INV-03・INV-10）。

### Task 5: テンプレ保存の反映（差分反映）

**Files:**
- Modify: `src/components/schedule-board/templateConflictRules.ts`（`applyRulesToDesk` の `upperFree`・`applyTemplateOriginRulesToManagedCell`）
- Modify: `src/components/schedule-board/templateDiffApply.ts`（`occupancyOf`・`occupancyForStudents`・`mergeLowerStudentsIntoFreeSeats`）
- Modify: `src/components/schedule-board/templateTransferFollow.ts`（`isSeatFree`）
- Test: `src/components/schedule-board/noCompanionDiffApply.test.ts`（新規）、`inv02-manual-edit-persistence.matrix.test.ts`（行を足す）

**Interfaces:**
- Consumes: Task 2 の `isSeatClosedByNoCompanion`・`applyTemplateNoCompanionMark`。

- [ ] **Step 1: テスト**
  - 印だけを付けたテンプレを保存 → 今日以降の週のその生徒に印が付く。印だけを外した保存 → 消える（Review Focus 4）。
  - 新テンプレが印のある生徒を置く机で、手入力の振替が**その生徒の席**に居る → 2 行（上＝テンプレ・下＝手入力）。隣の閉じた席へは回さない（Review Focus 1）。
  - 手入力の振替が**隣の席**に居る → そのまま残る（D4）。
  - 保留の下段を「空いている席へ入れる」処理（`mergeLowerStudentsIntoFreeSeats`）は閉じた席を空きと数えない。
  - 振替の追従（`templateTransferFollow`）は閉じた席を行き先に選ばない。
  - 差分反映の結果と、同じ入力を再マージした結果が一致する。差分反映を 2 回当てても変わらない（INV-03）。「この日だけ同席可」は保存の反映でも残る（Review Focus 2）。
  - 未保存の判定: 印の有無・「この日だけ同席可」の有無で `dataSignatureDigest.ts` の要約が変わる。
- [ ] **Step 2:** 落ちるのを見る。
- [ ] **Step 3:** 実装する。席が空いているかを見ている各所に `isSeatClosedByNoCompanion` の否定を足すだけにする（規則の順番「丸ごと振替 → 休み → 生徒の一意 → 講師の一意 → 席」は変えない）。
- [ ] **Step 4:** 新規テスト・`inv*.matrix.test.ts`・`templateConflictRules` と `templateDiffApply` の既存テストが通る。コミット（INV-02・INV-03・INV-13）。

### Task 6: 盤面で生徒を置く手動の経路

**Files:**
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`
  - `isStudentSlotBlocked`（閉じた席を「塞がっている」に足す。`export` する）
  - `handleStudentClick`、`handleSaveAddedStudent`、`handleSaveTrialStudent`、メモの保存
  - `computeStudentMove`（移動と入れ替え）、`computePendingLowerStudentMove`、`prepareStudentForMove`
  - `computeMakeupStockPlacement`、`handlePlaceLectureFromStock`
  - `computeHolidayReleaseRestoration`、`clearStudentStatusFromDesk` / `restoreStudentToDesk` / `buildStudentEntryFromStatus`、休みにする処理（出欠記録を作る所）
  - `computeWholeDayTransfer` / `computeWholeDayTransferPair` と解除
- Modify: `src/components/schedule-board/wholeDayTransferDisplaced.ts`（`isSeatFree`）、`src/components/schedule-view/scheduleViewMove.ts`（`resolveScheduleViewTargetSeat`・`buildDeskPickerDesks`）、`checklistPrep.ts`（`isSeatEmpty`）、`checklistPrepSequence.ts`（`isTargetSeatFree`）
- Test: `src/components/schedule-board/noCompanionRoutes.test.ts`（新規・経路の一覧表）、`deskSort.test.ts`、`inv12-placement-uniqueness.matrix.test.ts`（行を足す）

**Interfaces:**
- Consumes: Task 2 の関数と文言の定数。
- Produces: 盤面のメニュー用の操作 `handleReleaseNoCompanionSeat(cellId, deskIndex, seat)`・`handleRestoreNoCompanionSeat(...)`（Undo へ積む・操作痕跡へ「同席可にした／同席不可に戻した」を残す）。

- [ ] **Step 1: テスト** `noCompanionRoutes.test.ts`。経路を表（`it.each`）で並べ、閉じた席へ置こうとすると**止まり、盤面が `toEqual` で不変**を確かめる。行:
  1. 手動の生徒追加
  2. 体験授業
  3. メモ（D11）
  4. 移動（別の机から閉じた席へ）
  5. 保留の下段の移動
  6. 日程表のコマ組み（席の解決・机選びの一覧で選べない）
  7. 未消化振替の配置
  8. 未消化講習の手動配置
  9. 休日解除の席の復元（閉じた席へは戻さず保留へ）
  10. 丸ごと振替で押し出した授業の行き先
  
  続けて個別のテスト:
  - 入れ替え: 同席不可の生徒 A と、2 人机の生徒 B → 止まる・不変（Review Focus 3）。A と 1 人机の生徒 C → 入れ替わり、A の印は A と一緒に動く。
  - 移動: A を空の机へ → 印ごと移る。A を生徒の居る机の空席へ → `NO_COMPANION_MOVE_BLOCKED_MESSAGE` で止まる（D6）。別の日へ動かしても印は残る。
  - 休み: A を休みにすると出欠記録に `noCompanion: true` が控えられ、隣の席は開く（D5）。隣へ振替を置き、A の休みを解除 → A は印つきで戻り、振替も残る（Review Focus 5）。
  - 「この日だけ同席可にする」→ 隣へ手動追加できる → 追加した生徒を消す →「同席不可に戻す」で元の盤面と `toEqual`。Undo 1 回で戻る。
  - 丸ごと振替・付け替えで動いた先でも席は閉じたまま。講師の入れ替え（講師だけ／生徒ごと）の後も閉じたまま（D8）。
  - `deskSort.test.ts`: 生徒 2 の席に居る印つきの生徒を上へ詰めても印が残り、空いた側が閉じる。
- [ ] **Step 2:** 落ちるのを見る。
- [ ] **Step 3:** 実装する。判定は Task 2 の関数を呼ぶだけにし、経路ごとの既存の判定（メモ・出欠記録の見方）は変えない。盤面の空席メニューに閉じた席用の分岐を足す（`resolveEmptySeatMenuVariant` の呼び出し側で、閉じた席なら「この日だけ同席可にする」`data-testid="menu-release-no-companion-button"` だけ・解除済みの席なら通常のメニュー＋「同席不可に戻す」`data-testid="menu-restore-no-companion-button"`。どちらもフラグ ON だけ）。
- [ ] **Step 4:** `npx vitest run src/components/schedule-board src/components/schedule-view` が通る。コミット（INV-02・INV-12）。

### Task 7: 自動割当と警告

**Files:**
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`（`findBestAutoAssignCandidate` の席の繰り返し・警告を集める所の `preferTwoStudentsPerTeacher`）
- Test: `src/components/schedule-board/noCompanionAutoAssign.test.ts`（新規）

**Interfaces:**
- Consumes: Task 6 の `isStudentSlotBlocked`、Task 2 の `isNoCompanionActive`・`findNoCompanionViolationSeats`・`NO_COMPANION_VIOLATION_WARNING`。

- [ ] **Step 1: テスト**
  - 候補が閉じた席しか無い → 講習も振替も置かれず未消化に残る。閉じた席と普通の空席がある → 普通の空席へ置く。「この日だけ同席可」にした席は候補になる。
  - 同席不可の生徒には警告「講師1人に生徒2人配置」が出ない。印の無い 1 人机の生徒には今までどおり出る。
  - 同席不可の生徒の隣に生徒が居る机 → 同席不可の生徒に `NO_COMPANION_VIOLATION_WARNING`。隣の生徒には出ない。「この日だけ同席可」の机では出ない。
- [ ] **Step 2:** 落ちるのを見る。
- [ ] **Step 3:** 実装する（自動割当は Task 6 の `isStudentSlotBlocked` を通っていれば席の判定は足さない。テストで確かめるだけ）。警告は既存の `addRuleWarning` と同じ集め方へ足す。
- [ ] **Step 4:** 通る。コミット（INV-09）。

### Task 8: 外へ出さないことの固定・確認リスト・全体確認

**Files:**
- Test: `src/integrations/firebase/boardShare` のテスト、`src/utils/parentSchedule` のテスト、`scheduleHtml` のテスト、`pdf` のテスト（それぞれ行を足す）
- Modify: `src/utils/verificationChecklist.ts`（とそのテスト）、`CHANGELOG.md`

- [ ] **Step 1: テスト（D10 を固定）** 印つきの盤面とテンプレを入力にして、次が**印の無い入力と同じ出力**になることを確かめる: 配布用盤面の写し、保護者 QR の日程、生徒日程表と講師日程表の HTML と回数、盤面 PDF の席の文字。今のコードで通るはず（通らなければ、その出力が項目をそのまま写している＝修正する）。
- [ ] **Step 2:** `npm --prefix functions test`（保護者 QR の写しの一致テスト）が通る。`src/utils/parentSchedule.ts` を変えていなければ `functions/` に差分が無いことを `git status` で確かめる。
- [ ] **Step 3:** 確認リストに項目を足す（操作は 3 つまで・確認は 3 つまで）。`VERIFICATION_CHECKLIST_VERSION` を次にデプロイされる版へ上げる。
  - nc-1: テンプレで 1 人机の空席を押して「同席不可」→ 保存 → 盤面のその席が「同席不可」になり、押しても生徒追加が出ない。
  - nc-2: その席が候補になる未消化講習を自動割振 → その席には入らない。
  - nc-3: 「この日だけ同席可にする」→ 生徒を追加できる → 保存して読み込み直しても残る。
  - nc-4: 同席不可の生徒を休みにする → 隣の席が普通の空席になる。
- [ ] **Step 4:** `npm run lint`・`npm run test:unit`・`npm run build` が通る。
- [ ] **Step 5:** `node tools/ui-patrol.mjs --out <スクラッチ領域>/ui-patrol --baseline-ref origin/main` を流し、新しい「変」が 0（終了コード 0）を確かめる。
- [ ] **Step 6:** regression-reviewer で全体をレビューする（INV-02・03・09・10・12・13、Task 6 の経路の表に漏れが無いか、`mergeManagedDeskLesson` の過去修正を巻き戻していないか）。指摘を直してから safe-release のチェックリストへ進む。

---

## 自己点検の記録

- 設計 D1〜D13 と対応する Task: D1・D2・D13 → Task 3／D3・D5・D6・D8・D11 → Task 6／D4 → Task 4・5・7／D7 → 範囲外として設計に明記／D9 → Task 7／D10 → Task 3（PDF のクラス）・Task 8／D12 → Task 1・3・6。
- Review Focus 1〜5 のテストは Task 4・5・6・7 に入れた。
- 確かめていない前提（実装係が最初に確かめる）: 休みにする処理が出欠記録を作る関数の名前、テンプレの差分を数える関数の場所、テンプレの Excel の列の並び、`RegularLessonRow` を基本データの画面や年度更新が書き換える経路で `noCompanion` が落ちないか。違っていたら実装を止めて報告する。
