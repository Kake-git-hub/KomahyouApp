# 週単位の分割保存 段階 C(変わった部品だけ送る) 実装計画

> **状態(2026-12-23): 完了。** 開発用教室の記録の判定が合格(差分 19 件・最大 77KB・中央値 1302ms・失敗 0)し、オーナー指示で全教室へ昇格。残りは段階 D(台帳 `snapshot-old-weeks-archive`)だけ。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> このアプリの上書き(CLAUDE.md「Superpowers との使い分け」): 実装係は `dev-fix`、レビューは `regression-reviewer` 1 人、worktree は作らない、
> 各作業はテスト先行、main マージは作業ごとに自動(下の「出す順」を守る)。

**Goal:** 保存のとき、教室データ全体(約 8MB)ではなく変わった部品(週・盤面の週以外・管理データ)だけを送り、保存を約 18 秒から 5 秒以内にする。

**Architecture:** サーバーは `partsSave`(送る部品 `sent` と、送らない部品の申告ハッシュ `unchanged`)を受け、申告を目次と同じトランザクションの中で照合してから書く。
端末は教室ごとの台帳(サーバーの目次の部品ハッシュ)を持ち、保存のたびに手元のデータを分割して全部品のハッシュを計算し、台帳と違う部品だけ送る。
従来の形(`payload` 全体)は受け付け続け、食い違い・非対応・環境不足のときの逃げ道にする。

**Tech Stack:** TypeScript / React / Firebase Cloud Functions(callable・Firestore トランザクション)/ Vitest。ブラウザは `crypto.subtle`・`CompressionStream`。

**Spec:** `docs/spec-save-restore.md` §9(§9-4 保存・§9-7 移行・§9-10 記録・§9-12 AC-6〜AC-16・§9-13・§9-17)。保証は `docs/spec-invariants.md` INV-02 / INV-03 / INV-07 / INV-08 / INV-14。
経緯は `docs/plan-2026-10-27-weekly-split-snapshot-handoff.md`。オーナー指示 2026-12-04「C のあとに D」で保留を解除。

## Global Constraints

- 保存は Cloud Functions 一本のまま。端末から `snapshotParts` へ直書きしない。起動時の書き戻しを復活させない(v1.5.405)。
- 従来の形(`payload` 全体)の保存は**今のテストが 1 件も変わらずに通る**こと(サーバーは「全部 sent」として同じ処理へ流す)。
- 部品のハッシュは**毎回中身から計算する**。参照の同一性・前回の結果の使い回しで計算を省かない(§9-4-2・INV-02)。
- 送られた部品は、サーバーが解凍 → JSON 解析 → `sanitizeSnapshotValue` → 自分で計算したハッシュで書く。端末の申告ハッシュで書かない。
- トランザクションの中は判定と書き込みだけ。上限は書き込み 400 件・8MiB。超えたら分けずに `too-large`。
- 共有ファイル `src/utils/classroomSnapshotParts.ts` を触ったら、同じコミットに `npm --prefix functions run sync-shared` の結果を入れる(import を足さない)。
- 失敗時の控え(`unsentCloudSave`)と JSON の自動退避は、手元の全体(`targetClassroom.data`)から作り続ける。
- エラーの先頭マーカー: `PARTS_BASE_MISMATCH`・`PARTS_FORMAT_UNSUPPORTED`(どちらも `failed-precondition`)。文言に `INTERNAL`・`timeout`・`STALE_SNAPSHOT` を含めない(既存の判定に誤って当たるため)。
- `src/App.tsx` は改行が CRLF。編集後に全行差分になっていないことを確かめる。
- 公開リポジトリ。生徒・講師の実名を書かない。本番への書き込みはしない(書く確認は開発用教室 `v8OZ7zH8vONNHjjYVcR1` だけ・オーナーが確認リストで行う)。
- 作業ごとに `CHANGELOG.md`、最後の作業で確認リストと進行中テーマ台帳を更新する。

## 出す順(各作業は単独で main へ出して安全)

1. Task 0(文書)→ Task 1・2(純関数・挙動は変わらない)→ **Task 3(Functions・先に反映し、Actions「Deploy Cloud Functions」の緑とライブの反映を確かめる)**
2. Task 4(端末の台帳・送り方は変えない)→ Task 5(差分送信・**開発用教室とテスト教室だけ**)→ Task 6(確認リスト・台帳)
3. 開発用教室の確認リストが OK になり、`saveAttempts` の `sendMode: 'delta'` と時間を読んで問題が無ければ、全教室へ昇格(別の push・オーナーへ報告してから)。

## Review Focus

1. QR 提出の取り込み(目次の core だけが変わる・saveId と版数は据え置き)の直後の保存 → 利用者に何も出さず、core を足した自動再送で成功する(Task 2・3・5)。
2. 食い違いのあと同じ saveId で 差分 → キーを足した差分 → 全量 と送り直す → `already-exists` にならず、二重にも書かれない(Task 3・5)。
3. 読み戻し失敗の巻き戻しなどで目次が旧形式・文書なしになった教室へ差分が来る → 部品の無い教室を作らず、全量へ誘導する(Task 2)。
4. 管理データを触らない保存(core が `unchanged`)→ 空データ上書き拒否で誤って止まらない。0 件の core を送る保存 → 必ず止まる(Task 2)。
5. `crypto.subtle` や `CompressionStream` の無い環境、Functions が古い版へ戻された状態 → 従来の形で保存できる(Task 5)。

---

### Task 0: 仕様の追記(spec-curator・コードなし)

**Files:** Modify: `docs/spec-save-restore.md`(§9-7-1 の表の C 行・§9-17 の末尾に「段階 C の実装メモ」)、`docs/runbooks/rollback.md`(A・B)

- [ ] §9-7-1: 段階 C の保留を解除(オーナー 2026-12-04)。「クライアント側のフラグは要らない」を「差分送信は端末のフラグ `weeklySplitDeltaSave` で開発用教室・テスト教室から始め、確認後に全教室へ」に改める。
- [ ] §9-17 に追記: (1) 同じ saveId の照合の鍵は、分割形式で書く保存では全体ハッシュ(`compositeHash`)にそろえる(差分では教室データ全体のハッシュを計算できないため。`saveAttempts.payloadHash` にも同じ値を入れ `hashScheme: 'parts-v1'` で見分ける)。
  (2) `PARTS_FORMAT_UNSUPPORTED` を返す条件 = 書く形式が旧形式、または前回の文書が分割形式の目次でない(移行の保存・巻き戻し後)。`saveAttempts` を書く前に返す。
  (3) 応答とリプレイ応答の `partHashes` は読み戻した目次から作る。(4) 古い Functions(`partsSave` を知らない)は `invalid-argument`「payload の形式が不正です。」を返すので、端末はこれを非対応と同じに扱い従来の形で 1 回送り直す。
  (5) `dataByteLength` は差分のとき「目次の rawBytes と送られた部品の rawBytes から出した合計」。
- [ ] `rollback.md`: 「Functions を Task 3 より前へ戻しても端末は従来の形で保存できる(自動)。分割形式の教室がある間は段階 A より前へ戻さない、は従来どおり」を追記。
- [ ] コミット(`docs:`)。

### Task 1: 共有の純関数(`partsSave` の検査と送り直しの判定)

**Files:** Modify: `src/utils/classroomSnapshotParts.ts` / Test: `src/utils/classroomSnapshotParts.test.ts` / 生成: `functions/src/generated/classroomSnapshotParts.ts`

**Interfaces — Produces:**
```ts
export type SnapshotPartsSaveLayout = { ui: unknown; hasBoardState: boolean; weekKeys: string[] }
/** 並びから部品キーを順に(core →〔hasBoardState なら board〕→ week:{キー})。 */
export function listSnapshotPartKeysForLayout(layout: SnapshotPartsSaveLayout): string[]
/** 形の検査。よければ null、だめなら理由の短い文(英数字の印: 'format' | 'week-keys-duplicate' | 'part-key-invalid' | 'key-missing:<k>' | 'key-extra:<k>' | 'key-twice:<k>' | 'hash-invalid:<k>')。 */
export function validateSnapshotPartsSaveShape(input: { format: unknown; hasBoardState: unknown; weekKeys: unknown; sentKeys: readonly string[]; unchanged: Record<string, unknown> }): string | null
/** 送られた週の中身から出した週キーの日付部分が、申告キーの日付部分と同じか。 */
export function isSnapshotWeekContentForKey(weekContent: unknown, declaredWeekKey: string): boolean
/** 並びと部品ハッシュの対応表から全体ハッシュの入力を作る(対応表に欠けがあれば例外)。 */
export function buildSnapshotCompositeHashInputFromLayout(layout: SnapshotPartsSaveLayout, partHashes: Record<string, string>): string
/** 食い違いのあとの次の送り方。attempt は今回が何回目の食い違いか(1 始まり)。 */
export function resolveSnapshotPartsResend(input: { attempt: number; previousSentKeys: readonly string[]; mismatchKeys: readonly string[]; allKeys: readonly string[] }): { sendMode: 'delta' | 'full' | 'give-up'; sentKeys: string[] }
```

- [ ] **テストを先に書く**(今は関数が無いので落ちる)。固定すること:
  - `validateSnapshotPartsSaveShape`: 正しい形は null／`format` が `'weekly-parts-v1'` 以外／`weekKeys` の重複／sent と unchanged の両方にあるキー／どちらにも無いキー／並びに無いキー／`hasBoardState: false` なのに `board` がある／unchanged のハッシュが 64 桁の 16 進でない。
  - `isSnapshotWeekContentForKey`: 同じ開始日の 2 週目(`~2`)は日付部分で一致／別の週は不一致／日付の無い週。
  - `buildSnapshotCompositeHashInputFromLayout`: `splitClassroomSnapshotPayload` した実データで、既存の `buildSnapshotCompositeHashInput` と同じ文字列になる。
  - `resolveSnapshotPartsResend`: 1 回目 = 前回の sent ＋ 返されたキー(delta)／2 回目 = 全キー(full)／3 回目 = give-up／返されたキーが並びに無ければ full。
- [ ] 落ちるのを確かめる → 実装 → 通るのを確かめる(`npx vitest run src/utils/classroomSnapshotParts.test.ts`)。
- [ ] `npm --prefix functions run sync-shared` → パリティテスト(`functions/src/classroomSnapshotParts.parity.test.ts`)が通る。
- [ ] コミット(`feat:`・挙動は変わらない)。

### Task 2: サーバーの純関数(差分の組み立てと、照合つきの書き込み判定)

**Files:** Modify: `functions/src/snapshotPartsWriter.ts` / Test: `functions/src/snapshotPartsWriter.test.ts`

**Interfaces — Consumes:** Task 1 の関数(`./generated/classroomSnapshotParts`)。
**Produces:**
```ts
/** 書く材料。従来の形も差分も同じ型(従来の形は unchanged が空)。 */
export type SnapshotPartsToWrite = {
  layout: SnapshotPartsSaveLayout
  parts: BuiltSnapshotPart[]                 // 送られた(または全量から作った)部品だけ
  unchanged: Record<string, string>          // 送らない部品の申告ハッシュ
  partHashes: Record<string, string>         // 全部品キー → ハッシュ(parts は計算値・unchanged は申告値)
  compositeHash: string
  /** core を送ったときだけその中身の管理データ件数。送っていなければ null(目次の値を引き継ぐ)。 */
  sentCoreManagementCount: number | null
  /** 送られた部品の rawBytes の合計。 */
  sentRawBytes: number
}
export function toSnapshotPartsToWrite(built: BuiltSnapshotParts, managementCount: number): SnapshotPartsToWrite
export type DecodedPartsSave = { ok: true; value: SnapshotPartsToWrite } | { ok: false; reason: string }
/** partsSave を検査・解凍・sanitize・ハッシュ計算する。gunzip は外から渡す。 */
export function buildSnapshotPartsFromPartsSave(raw: unknown, deps: { gunzipBase64: (data: string) => string }): DecodedPartsSave
```
`planSnapshotPartsCommit` の入力は `built` / `managementCount` / `dataByteLength` の代わりに `toWrite: SnapshotPartsToWrite` を受け、結果に
`{ outcome: 'base-mismatch'; keys: string[] }` を足す。commit の結果に `managementCount`・`dataByteLength`(目次に入れた値)を載せる。

- [ ] **テストを先に書く**。固定すること(既存の `planSnapshotPartsCommit` のテストは、入力を `toSnapshotPartsToWrite(built, n)` に包むだけで期待値を変えない):
  - 差分: `unchanged` の申告が目次と全部同じ → commit。書くのは sent のうち目次とハッシュが違う部品だけ、`unchanged` の部品は目次の文書をそのまま参照(AC-6)。
  - 申告が 1 つ違う → `base-mismatch` でそのキーだけ返り、書き込み 0 件(AC-13)。判定の順は A1(STALE)が先(AC-11)。
  - 目次が旧形式・文書なし・壊れている で `unchanged` が 1 つでもある → `base-mismatch` で `unchanged` の全キー(Review Focus 3)。
  - core が `unchanged` → 目次の `managementCount` を引き継ぎ、空データ拒否に当たらない。0 件の core を送る → 拒否(AC-14・Review Focus 4)。
  - 目次に無い週キーを `unchanged` で申告 → `base-mismatch`。目次にある週を並びから外す(週の削除)→ commit で目次から消える。
  - `buildSnapshotPartsFromPartsSave`: `json` と `gzip-base64` の両方／形の不正(Task 1 の各理由)／JSON でない data／core・board がオブジェクトでない・週が配列でない／週キーの照合に落ちる → `ok:false`。
    送られた部品のハッシュは**中身からの計算値**(申告を混ぜても変わらない)。全量を `partsSave` で送った結果の `partHashes`・`compositeHash` が `buildSnapshotParts`(従来の形)と一致(AC-16)。
- [ ] 落ちるのを確かめる → 実装 → `npm --prefix functions test` が全部通る。
- [ ] コミット(`feat:`・index.ts は型合わせだけで挙動は変えない)。

### Task 3: サーバーの配線(Functions を先に反映)

**Files:** Modify: `functions/src/index.ts`(`saveClassroomSnapshotFromCallable`・`saveClassroomSnapshotAsParts`)、`functions/src/snapshotStorageFormat.ts`(マーカー定数)、`functions/src/saveFailureAlert.ts`(種類 `parts-invalid`)
/ Test: `functions/src/snapshotPartsSave.wiring.test.ts`(新規・`saveHistory.wiring.test.ts` の作法)、`functions/src/saveFailureAlert.test.ts`、`src/utils/inv14-snapshot-all-or-nothing.matrix.test.ts`(行を足す)

**Interfaces — Produces(端末が頼る応答とエラー):**
- 成功の応答に `compositeHash: string`・`partHashes: Record<string,string>`(**読み戻した目次から** `buildSnapshotPartHashMapFromManifest`)・`sendMode: 'legacy'|'full'|'delta'`。確定済みの再送・検証済みリプレイの応答にも同じ項目。
- `HttpsError('failed-precondition', 'PARTS_BASE_MISMATCH: …', { reason: 'parts-base-mismatch', keys: string[] })`
- `HttpsError('failed-precondition', 'PARTS_FORMAT_UNSUPPORTED: …', { reason: 'parts-format-unsupported' })`

- [ ] **テストを先に書く**(ソースの字面と順番で固定):
  - `rawData.partsSave` があるときは `payload` の必須検査を通らず `buildSnapshotPartsFromPartsSave` へ行く。`ok:false` は `invalid-argument` ＋ `parts-invalid` 通知。
  - 書く形式が旧形式、または前回の文書が目次でないとき、`saveAttempts` を書く前に `PARTS_FORMAT_UNSUPPORTED`。
  - 同じ saveId の照合は、分割形式で書く保存では全体ハッシュで行い、部品のハッシュ計算のあとに置く。
  - `base-mismatch` はトランザクションの中で判定され、`saveAttempts.status = 'base-mismatch'` を記録し、開発者通知をしない。
  - 応答の `partHashes` は読み戻した目次から作る(`built.partHashes` を返さない)。
  - マトリクスの書き手の行: 照合と書き込みが同じトランザクション／`unchanged` は再利用だけ／送られた部品はサーバー計算のハッシュで書く／応答は目次から。
- [ ] 落ちるのを確かめる → 実装。従来の形の保存は `toSnapshotPartsToWrite` を通して同じ道へ。`sendMode` は 従来の形 = `legacy`、`partsSave` で `unchanged` が空 = `full`、ほか = `delta`。`sentPartCount`・`requestBytes` は実際に受けた量。
- [ ] `npm --prefix functions test`・`npm --prefix functions run build`・ルートの `npm run test` が通る。regression-reviewer(K-1〜K-11・INV-03 / 07 / 14)。
- [ ] main へ出す → Actions「Deploy Cloud Functions」の緑 → 開発用教室でいつもどおり保存できること(従来の形・応答に項目が増えただけ)を `saveAttempts`(読み取り)で確かめてから次へ。

### Task 4: 端末の台帳(送り方はまだ変えない)

**Files:** Create: `src/integrations/firebase/classroomSnapshotPartsLedger.ts` / Test: 同 `.test.ts` / Modify: `src/integrations/firebase/workspaceStore.ts`(読込)、`src/integrations/firebase/adminFunctions.ts`(保存成功)、`src/App.tsx`(消す場面)

**Interfaces — Produces:**
```ts
export type ClassroomSnapshotPartsLedgerEntry = { version: number; partHashes: Record<string, string> }
export function setClassroomSnapshotPartsLedger(classroomId: string, entry: ClassroomSnapshotPartsLedgerEntry): void
/** 版数が expectedVersion と同じときだけ返す。違えば null(＝全量)。 */
export function getClassroomSnapshotPartsLedger(classroomId: string, expectedVersion: number | undefined): Record<string, string> | null
export function clearClassroomSnapshotPartsLedger(classroomId?: string): void   // 引数なしは全消去
```

- [ ] **テストを先に書く**: 版数が違えば null／教室ごとに別／全消去／読込で目次の教室だけ記録され旧形式の教室は記録されない(`saveClassroomSnapshotVersion.test.ts` の作法で callable を mock)／保存成功の応答に `partHashes` があれば記録、無ければその教室を消す。
  配線テスト: 台帳を消す呼び出しが、`loadFirebaseWorkspaceSnapshot`(全消去)・ログアウト・`openClassroom`・`restoreServerAutoBackup`・`importBackup`・`importWorkspaceBackup`・`confirmDeveloperRestoreModal`・初期設定のリセットにあること(INV-08)。
- [ ] 落ちるのを確かめる → 実装(`classroomSnapshotVersions.ts` と同じくモジュールの Map)。
- [ ] `npm run lint`・`npm run test`・`npm run build`。regression-reviewer(INV-08)。コミット → main(挙動は変わらない)。

### Task 5: 端末の差分送信(開発用教室・テスト教室だけ)

**Files:** Create: `src/integrations/firebase/snapshotPartsSaveRequest.ts` / Test: 同 `.test.ts` / Modify: `src/integrations/firebase/adminFunctions.ts`(`saveClassroomSnapshotViaFunction`)、`src/utils/featureRollout.ts`(`weeklySplitDeltaSave`・`development-only`)、`src/utils/saveProgressMessages.ts`(マーカーの判定)、`src/utils/inv14-snapshot-all-or-nothing.matrix.test.ts`

**Interfaces — Produces:**
```ts
export type PartsSaveBody = { format: 'weekly-parts-v1'; ui: unknown; hasBoardState: boolean; weekKeys: string[]; sent: Record<string, { encoding: 'gzip-base64' | 'json'; data: string }>; unchanged: Record<string, string> }
/** 手元の教室データから送る中身を作る。forceSentKeys はそのキーを必ず sent に入れる('all' は全量)。台帳が null なら全量。 */
export async function buildPartsSaveBody(input: { payload: unknown; ledgerHashes: Record<string, string> | null; forceSentKeys?: readonly string[] | 'all' }, deps: { hash: (input: string) => Promise<string>; gzipBase64: ((json: string) => Promise<string>) | null }): Promise<{ body: PartsSaveBody; sendMode: 'full' | 'delta'; allKeys: string[]; sentKeys: string[] }>
export function isPartsBaseMismatchError(error: unknown): string[] | null      // keys を返す。違えば null
export function isPartsFormatUnsupportedError(error: unknown): boolean       // マーカー、または古い Functions の invalid-argument「payload の形式が不正です。」
```

- [ ] **テストを先に書く**:
  - `buildPartsSaveBody`: 1 週だけ変えた → sent はその週だけ・ほかは unchanged(AC-6)／**同じオブジェクトを中で書き換えただけ(参照は同じ)でも、その週が sent に入る**(INV-02・Review Focus の型)／台帳なしは全量／`forceSentKeys`／gzip 無しは `json`／週の順は手元のまま。
  - 送り方(callable を mock): フラグ OFF の教室・`crypto.subtle` 無し → 従来の形／食い違い → 返されたキーを足して**同じ saveId** で再送 → もう一度なら全量 → それでもなら通常の失敗(Review Focus 1・2)／非対応 → 従来の形で 1 回(Review Focus 5)／STALE は再送しない／成功で台帳と版数を更新／食い違いの再送は App の一時エラー 3 回と別に数える。
  - マトリクス(端末の行): 送る判定が毎回 `splitClassroomSnapshotPayload` と全部品のハッシュ計算を通る(`WeakMap`・参照比較で省いていないことを字面で固定)。
- [ ] 落ちるのを確かめる → 実装。gzip は `boardShare.ts` の `CompressionStream` の書き方に合わせる。差分で送るのは `isFeatureEnabledForClassroom('weeklySplitDeltaSave', …)` が真で、台帳の教室が分割形式のときだけ。
- [ ] `npm run lint`・`npm run test`・`npm run build`・`node tools/ui-patrol.mjs`(保存の経路を触ったので `--incidents` も)。regression-reviewer(INV-02 / 03 / 07 / 08 / 14・全体レビュー)。

### Task 6: 確認の道具(読み取りだけ)・確認リスト・進行中テーマ台帳・記録

オーナー指示 2026-12-04: 「開発用教室から始める形でよい。確認が面倒にならないように、必要なデータを吐き出せるデバッグ様式にする」。
→ オーナーは開発用教室で**いつもどおり保存するだけ**。数字(送り方・送った量・かかった時間・送り直し)は保存の記録に残し、Claude が道具で読んで判定する。

**Files:** Create: `tools/save-attempts-report.mjs`・`tools/save-attempts-report.lib.mjs`・`tools/save-attempts-report.test.mjs` / Modify: `src/utils/verificationChecklist.ts`(＋テスト)、`src/utils/developmentStatusLedger.ts`、`CHANGELOG.md`、`docs/runbooks/`(道具の使い方 1 節)、`.claude/memory/komahyou-snapshot-1mib-capacity-incident.md`(索引も)

**Interfaces — Consumes:** `saveAttempts` の項目(Task 3 で記録): `sendMode`・`sentPartCount`・`sentPartKeys`(最大 20 個)・`requestBytes`・`serverMs`・`status`(`base-mismatch` を含む)・`mismatchKeys`・`clientDiag: { attempt, buildMs, previousSaveTotalMs }`(Task 5 で端末が `partsSave.diag` として送る。サーバーは数値だけを 0〜600000 に丸めて記録・ほかの項目は捨てる)。

**Produces:** `node tools/save-attempts-report.mjs --workspace main --classroom <id> [--since <ISO 日時>] [--json]`
- 読み取り(GET / runQuery)だけ。`FIRESTORE_ACCESS_TOKEN`(`tools/prod-readonly-token.mjs`)を使う。`--workspace` 必須(既存の道具と同じ)。
- 1 保存 1 行: 時刻(JST)・版数・`sendMode`・送った部品数とキー・`requestBytes`(KB)・`serverMs`・端末の合計時間(次の保存の `previousSaveTotalMs`)・送り直しの回数・結果。
- 末尾に判定: 差分の保存の `requestBytes` が 300KB 以下か(AC-6)／端末の合計時間の中央値が 5 秒以内か／`base-mismatch` のあと同じ saveId で成功しているか／失敗が残っていないか。全部よければ終了コード 0、だめなら 1、記録が足りなければ 2。
- 生徒名などの中身は出さない(記録に無い)。

- [ ] **テストを先に書く**(`.lib.mjs` の純関数): 記録の並びから行と判定を作る／差分 0 件は終了コード 2／300KB 超・5 秒超・失敗の残りはそれぞれ 1／`base-mismatch` → 同じ saveId の成功は「送り直しで成功」と数える。
- [ ] 実装。`tools/invoked-directly.mjs` の作法に合わせる。
- [ ] 確認リストは**1 項目だけ**(開発用教室・テスト教室): 操作 = 「コマを 1 つ動かして保存 → テンプレを 1 か所変えて保存 → もう一度コマを動かして保存」、確認 = 「3 回とも『最新データ』になり、読み込み直しても残っている」。数字の確認はオーナーに求めない。
- [ ] 台帳 `classroom-snapshot-capacity` を「開発・テスト教室だけの機能」の段階へ(フラグの scope とそろえる・次の一手 = 記録を読んで問題が無ければ全教室へ)。
- [ ] Task 5 と同じ push で main へ → ライブ確認 → オーナーが保存したあと Claude が道具で開発用教室の記録を読み、結果を報告する。QR 提出直後の保存(Review Focus 1)は自動テストで守り、実機では記録に `base-mismatch` → 成功が出たら読む。

## Self-Review(2026-12-04)

- 仕様 §9-4-1〜7・AC-6〜16 は Task 1〜5 に割り当て済み。AC-7・8・23(時間の目標・暫定)は Task 6 の実測で確かめる(staging の本番サイズでの計測は必須にしない＝2026-11-05 オーナー指示。必要なら全教室へ上げる前に行う)。
- 仕様と違う点は 2 つ(端末のフラグで段階導入・照合の鍵を全体ハッシュへ)。どちらも Task 0 で仕様へ書き足す。前者は 2026-12-04 にオーナーが了承(開発用教室から始める)。
- 段階 D(古い週を読まない)はこの計画の外。段階 C が全教室へ出たあと、案(懸案と妥協案)を出して相談する。
