# 講習の自動割振を「ほかの講習期間」へも広げる 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development で作業ごとに進める(実装係 = dev-fix、レビュー = regression-reviewer)。テスト先行。手順はチェックボックス(`- [ ]`)。

**Goal:** 講習 A に科目数を出し、別の講習 B には出席不可日だけ(科目数 0)を出した生徒について、A の未消化講習コマを B の期間にも自動割振できるようにする。

**きっかけ(2026-12-04・オーナー経由の教室要望):** 中 3 だけ冬期講習を延ばすために講習を 2 本(12/14〜1/9 と 1/11〜1/31)作って配った。保護者は 1 本目にだけ科目数を入れ、2 本目には出席不可日だけを入れた。室長は対象の生徒だけ 2 本の期間へ割り振りたい。

**Architecture:** コマは「A の分」(`specialSessionId` = A)のまま置き、候補日の範囲だけを広げる。在庫の台帳・戻し先・登録解除は今のコードのまま A に閉じる(INV-06 に触らない)。広げてよい期間はデータから決める純関数 1 本に集め、自動割振の候補と盤面の警告の両方がそれを使う(INV-09)。

**Tech Stack:** React + TypeScript / vitest

**Spec:** `docs/spec-auto-assign-rules.md`(§「ほかの講習期間への割振」を作業 1 で書き足す)・`docs/spec-lecture-stock.md`・`docs/spec-special-session-submission.md`

## オーナー決定(2026-12-04)

1. 自動割振の画面にチェック「ほかの講習期間にも割り振る」を足す(既定 OFF)。入れたときだけ広げる。
2. 回数表は講習ごとに数え直さない。両方をまたぐ期間で見てもらう運用。
3. 割振の順番は今どおり早い日から。
4. まず開発用教室・テスト教室で出し、確認リストが OK になってから全教室へ。

## Global Constraints

- **広げてよい講習 B の条件**(全部満たす): A と別の講習 / 講師専用でない / その生徒の入力が `countSubmitted === true` / その生徒の希望コマが 0(`regularOnly` か、`subjectSlots` の合計が 0)。
- チェック OFF のとき、自動割振の候補・スコア・置かれるコマは今と完全に同じ(既存テストを 1 件も書き換えない)。
- 置くコマの `specialSessionId`・`specialStockSource`・台帳のキーは A のまま。提出データ(`studentInputs`)は書き換えない(INV-07)。
- 出席不可コマは今どおり全講習の入力を合わせた集合で避ける(`studentUnavailableSlotsById`。変更しない)。
- 「未消化振替も同時に」は今どおり A の期間だけ(広げない)。
- 盤面の赤い警告「絶対事項: 講習期間内割振」は、上の条件を満たす B の期間に置いた A のコマには出さない。これはフラグに関係なくデータで決まる(手で置いた場合も同じ)。それ以外は今どおり出す。
- チェックの表示は機能フラグ `lectureCrossSessionAutoAssign`(開発用教室・テスト教室だけ。ほかの「開発用教室で先行」のフラグと同じ scope の書き方)で出し分ける。
- 画面の文言・文書に生徒や講師の実名を書かない。`package.json` の version は触らない。

## Review Focus

- B が 2 本以上あるとき: 全部の期間が候補になり、週の読み込みも全部を覆う。
- 欠席や「ストックする」で戻した A のコマ(manual 項目)も、チェック ON なら B の期間へ再割振できる。
- B に科目数を 1 つでも出している生徒は対象外(チェックが出ない・警告も今どおり)。
- B に未提出(`countSubmitted` でない)の生徒は対象外(出席不可日が分からないため)。
- B の期間の週がまだ盤面に無い状態から実行しても置ける。

---

### Task 1: 広げてよい期間の純関数・自動割振・警告・チェック

**Files:**
- Create: `src/components/schedule-board/lectureCrossSessionAssign.ts`
- Test: `src/components/schedule-board/lectureCrossSessionAssign.test.ts`
- Modify: `src/components/schedule-board/ScheduleBoardScreen.tsx`(`findBestLectureAutoAssignCandidate`・`handleAutoAssignLectureStockEntry`・警告の「講習期間内割振」・未消化講習のモーダル)
- Modify: 機能フラグの定義(`lectureCrossSessionAutoAssign`)とそのテスト
- Modify: `docs/spec-auto-assign-rules.md`・`docs/spec-lecture-stock.md`・`src/components/auto-assign-rules/AutoAssignRuleScreen.tsx`(「期間内割振」の説明文に 1 文)
- Modify: `src/utils/verificationChecklist.ts`(+テスト)・`src/utils/developmentStatusLedger.ts`・`CHANGELOG.md`

**Interfaces (Produces):**

```ts
// lectureCrossSessionAssign.ts
/** 生徒 studentId が講習 sessionId の在庫を置いてよい「ほかの講習」。Global Constraints の条件。startDate 昇順。 */
export function resolveCrossSessionAssignableSessions(params: {
  specialSessions: readonly SpecialSessionRow[]
  sessionId: string | undefined
  studentId: string | null | undefined
}): SpecialSessionRow[]

/** 講習コマが置いてよい期間の外か。session の期間内、または extraSessions のどれかの期間内なら false。session が無ければ false。 */
export function isLectureOutsideAllowedPeriods(
  dateKey: string,
  session: { startDate: string; endDate: string } | null | undefined,
  extraSessions: ReadonlyArray<{ startDate: string; endDate: string }>,
): boolean

/** 自動割振の候補日の判定。item の期間内、または extraRanges のどれかの期間内なら true。item に期間が無いときは今の isDateWithinRange と同じ結果。 */
export function isDateAssignableForLectureItem(
  dateKey: string,
  item: { startDate?: string; endDate?: string },
  extraRanges: ReadonlyArray<{ startDate: string; endDate: string }>,
): boolean
```

- [ ] **Step 1:** `lectureCrossSessionAssign.test.ts` を書く。最低限の場合分け: B が条件を満たす / B に科目数あり / B 未提出 / B が講師専用 / `regularOnly` / A 自身は含めない / B が 2 本で昇順 / `sessionId`・`studentId` が無いと空。`isLectureOutsideAllowedPeriods` と `isDateAssignableForLectureItem` は境界日(開始日・終了日・その前後)と `extraRanges` が空のとき今と同じ結果になること。
- [ ] **Step 2:** `npx vitest run src/components/schedule-board/lectureCrossSessionAssign.test.ts` が落ちるのを見る。
- [ ] **Step 3:** 純関数を実装して通す。
- [ ] **Step 4:** 盤面へつなぐ(テスト先行。巨大コンポーネントの中のロジックは純関数側で検証し、つなぎは既存の `ScheduleBoardScreen.test.ts` の作法に合わせて足す)。
  - `findBestLectureAutoAssignCandidate` に `extraRanges?`(既定 `[]`)を足し、期間の絞り込みを `isDateAssignableForLectureItem` に替える。スコアは触らない。
  - `handleAutoAssignLectureStockEntry` の options に `extendToOtherSessions?: boolean` を足す。ON のとき `resolveCrossSessionAssignableSessions` の期間を `extraRanges` に渡し、`ensureWeeksCoverDateRange` の範囲にも含める。
  - 警告: `isLectureOutsideSessionPeriod` の呼び出しを、その生徒の `resolveCrossSessionAssignableSessions` を渡した `isLectureOutsideAllowedPeriods` に替える(`isLectureOutsideSessionPeriod` 自体と既存テストは残す)。毎レンダーの重さに注意し、生徒×講習ごとに結果を使い回す(memory `komahyou-perf-multi-rule-optimization`)。
  - モーダル: フラグ ON かつ対象の講習が 1 本以上あるときだけ、「未消化振替も同時に…」の下にチェック `ほかの講習期間にも割り振る（<講習名>、…）` を出す(`data-testid="stock-action-modal-extend-sessions"`・既定 OFF・モーダルを開くたび OFF に戻す)。
- [ ] **Step 5:** 仕様書・ルール画面の説明・確認リスト(開発用教室での手順つき項目、`VERIFICATION_CHECKLIST_VERSION` を次の版へ)・進行中テーマ台帳(「開発・テスト教室だけの機能」に 1 行)・`CHANGELOG.md`(INV-06 / INV-09 に触れる旨)を更新。
- [ ] **Step 6:** `npm run lint && npx vitest run && npm run build` が全部通るのを見て、コミット。

### Task 2: 提出用QRの「組まれたコマ」で、非公開の講習のコマが見える穴を塞ぐ

**背景:** 講習 B の提出用QRに載せるコマは B の期間のセルから作り、講習コマを載せるかは B の公開フラグだけで決めている。A が非公開・B が公開だと、B の期間に置いた A のコマが載る。保護者QR(`parentSchedule.ts` の `isLectureEntrySessionPublished`)と同じく「コマ自身の講習も公開のときだけ」に揃える。

**Files:**
- Modify: `src/utils/submissionOccupiedSlots.ts`、Test: 同じ場所の既存テスト
- Modify: `src/App.tsx`(`buildSubmissionOccupiedSlotMaps` の呼び出し。⚠️ App.tsx は書き換え後に CRLF を保つ)
- Modify: `docs/spec-special-session-submission.md`・`CHANGELOG.md`

**Interfaces:**

```ts
// SubmissionOccupiedSlotStudent に specialSessionId?: string を足す
// buildSubmissionOccupiedSlotMaps の params に足す(省略時は今と同じ結果):
isLectureSessionPublished?: (specialSessionId: string | undefined) => boolean
```

- 講習コマ(`lessonType === 'special'`)を載せる条件 = `includeLectureLessons` かつ(`isLectureSessionPublished` が無い、または `isLectureSessionPublished(slot.specialSessionId)` が true)。`specialSessionId` が無い古いコマは `includeLectureLessons` だけで決める(コールバック側で `undefined` → true を返す)。生徒側・講師側の両方の分岐に同じ条件を使う(今の `!includeLectureLessons` の分岐を「このコマは隠す」の判定 1 つにまとめる)。
- App.tsx 側は、コマの講習を `specialSessions` から引き、`resolveSubmissionSchedulePublished(その講習, フラグ)` を返す。見つからない ID は true。

- [ ] **Step 1:** テストを足す: (a) コールバック無しは今と同じ (b) B 公開・A 非公開で A のコマが生徒側に載らない (c) 講師側も A の生徒しかいない机は載らず、ほかの種別の生徒がいればその種別 (d) `specialSessionId` 無しのコマは今どおり。落ちるのを見る。
- [ ] **Step 2:** 実装して通す。App.tsx をつなぐ。
- [ ] **Step 3:** 仕様書と `CHANGELOG.md` を更新。`npm run lint && npx vitest run && npm run build` を通してコミット。

### 仕上げ(主セッション)

- [ ] regression-reviewer で全体レビュー(INV-06 / INV-07 / INV-09・チェック OFF で不変・既存テストの薄化なし)。
- [ ] 盤面を触ったので `node tools/ui-patrol.mjs --out <スクラッチ領域>` を回す。
- [ ] `CHANGELOG.md` を次の版でラベル付けし、main へマージ → CI・ライブの版を確認。
