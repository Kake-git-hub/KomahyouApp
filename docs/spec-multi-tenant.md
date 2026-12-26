# 確定仕様：マルチテナント（会社＝workspace）の境界（正本）

- **正本**: この文書。`docs/spec-index.md` の 12 ドメイン正本とは**直交する横断層**（`spec-invariants.md` と同じ扱い）。
  会社（テナント）の境界・開発用教室の識別・越境の遮断・運用ツールの棟指定を定義する。
- **起案日**: 2026-09-16（Phase 0 T0-1）。**根拠**: 計画 `docs/plan-2026-09-15-multi-company-architecture.md`
  （§2 判定基準／§4 DB を分けない設計／§6 問題点 15 件／§7 段階計画／§9 オーナー回答／§10 オーナー質疑の確定値）。
  §0〜§6 はオーナー確定値（2026-09-16）を仕様として固定したもの。§7 は Phase 1〜3 の**確定値の要約のみ**で、
  詳細は各 Phase の仕様追補で確定する（**この文書で未定義を勝手に埋めない**）。
- **背景**: 本アプリは「1 社（既存運営会社）の 3 教室」を前提に育ってきたが、Firestore の最上位は最初から
  `workspaces/{workspaceKey}` であり、rules・callable・定期関数はすべて workspace 単位で書かれている。
  複数会社を同じ Firebase プロジェクトで受け入れるにあたり、**「会社の壁がどこで担保されるか」を仕様として
  明文化し、名前一致・既定値・暗黙の `main` 前提といった「未定義の温床」を Phase 0 で塞ぐ**のが本書の目的。
- **実装との対応**（Phase 0 時点）: `src/utils/developmentClassroomRegistry.ts`（新設・T0-2）／
  `src/utils/developmentClassroom.ts`／`functions/src/developmentClassroomIdentity.ts` ＋ `functions/src/generated/`／
  `functions/src/index.ts`（`requireClassroomAccessMember`・T0-3）／`src/integrations/firebase/boardShare.ts`／
  `firebase/rules/firestore.rules.test.ts`／`tools/*.mjs`（T0-4）。
- **実装との対応**（Phase 1・2026-09-18・§11）: `src/company/profile.ts`（新設・T1-1）／
  `src/utils/companyFeatureDefaults.ts`（新設・T1-2）＋ `functions/src/generated/companyFeatureDefaults.ts`／
  `src/utils/featureRollout.ts`・`functions/src/parentPortal.ts`・`functions/src/questionAiAnswer.ts`（T1-2）／
  `src/App.tsx`・`src/utils/scheduleHtml.ts`（T1-3・T1-4）／`src/components/schedule-board/BoardToolbar.tsx`・
  `src/components/navigation/AppMenu.tsx`（T1-5）。

---

## 0. 用語（この文書の言葉づかい）

| 用語 | 定義 |
|---|---|
| **会社** | 本アプリを契約して使う事業者。**データ上は `workspaces/{workspaceKey}` 1 件と 1 対 1 で対応する**。 |
| **workspace（棟）** | `workspaces/{workspaceKey}` 文書とその配下一式。会社の比喩として「棟」と呼ぶことがある（会話用の別名で、コード上の識別子は常に `workspaceKey`）。 |
| **workspaceKey** | workspace のドキュメント ID。フロントは**ビルド時に `VITE_FIREBASE_WORKSPACE_KEY` で焼き込む**（UI から選べない・現状維持）。 |
| **既存運営会社** | 現在稼働中の会社。workspaceKey は **`main`**。**改名移行はしない**（オーナー確定 2026-09-16・計画 §9-2）。 |
| **会社名** | **棟の文書 `workspaces/{workspaceKey}` のフィールドに持つ**（項目は Phase 3 で確定）。既存運営会社の会社名は「スクールIE」**ではない**ため、コード・文書・コミットメッセージで既存運営会社を「スクールIE 社」と呼ばない（「スクールIE」は教室の屋号であり、教室データ `ClassroomSettings.scheduleHeader` の値）。 |
| **教室** | `workspaces/{workspaceKey}/classrooms/{classroomId}`。室長（manager）は 1 人 1 教室。 |
| **コア** | 全会社で共通の実装（§2 の判定でコアに分類されるもの）。本リポジトリが唯一の出所。 |
| **会社固有** | 会社ごとに差し替えてよい部分（ブランド・呼称・機能の既定 ON/OFF・帳票の注記・追加画面）。Phase 1 で `src/company/` に集約する。 |
| **開発用教室** | その会社で**書き込みを伴う検証をしてよい教室**。§4 のレジストリに登録された `kind: 'development'` の 1 件。 |
| **サンドボックス教室** | 開発用教室に準じて扱う追加の検証用教室（`kind: 'sandbox'`）。 |

> 用語の注意：`company` / `organization` / `tenant` という識別子はコード・データに**存在しない**（計画 §1-8）。
> 新設するとしても **Phase 1 の会社レイヤ（`src/company/`）に限る**。Firestore のパスや保存データの形に
> 「会社」を表す新しい階層を足さない（会社 ＝ workspace で十分に表現できる）。

---

## 1. テナントモデル（会社の壁はどこにあるか）

### 1-1. データ配置

1. **会社に属するデータはすべて `workspaces/{workspaceKey}/...` の配下に置く**（教室メタ・スナップショット・
   設定・請求月・在籍数台帳・開発者報告・保護者連絡など）。新しいコレクションを足すときも**必ずこの配下**に置く。
2. **トップレベルのコレクションは例外**であり、新設には「未認証の一般公開経路が必要」という正当化が要る
   （QR 提出 `lectureSubmissions`・講師日程共有 `boardShares`・保護者トークン `studentPortalTokens`）。
   この場合でも**文書に `workspaceKey` フィールドを持たせ、どの会社のものか自明にする**（§5-3）。
3. Storage のバックアップは `workspace-auto-backups/{workspaceKey}/...`（既存どおり・workspace 別）。

### 1-2. 所属（members）

1. 権限は `workspaces/{workspaceKey}/members/{uid}` にだけ存在する。**会社をまたぐ権限は存在しない。**
2. `role: 'developer'` は**その workspace 内の全教室**にアクセスできる。`role: 'manager'` は
   `assignedClassroomId` の 1 教室のみ。
3. Auth のアカウント（UID）は全社共通プールだが、**ある会社のサイトで別会社の利用者がログインしても、
   その workspace に `members/{uid}` が無ければ rules と callable の両方で拒否される**。この二重の拒否を
   Phase 0 の rules 越境テストで固定する（§5-4）。
4. 同じ人物が 2 社に関わる場合は、**両方の workspace に member 文書を作る**（UID は同じでよい）。
5. 他社側の開発担当者を `developer` として入れる想定は**無い**（オーナー確定 2026-09-16・計画 §9-7）。
   将来入れる場合も、付与は当該 workspace の member 1 件に限る。

### 1-3. 越境禁止の原則

- **ある会社のビルド・セッション・callable 呼び出しが、別会社の workspace のデータを読む／書くことは一切ない。**
- 実装上の担保は 3 層。どれか 1 つが破れても他で止まることを意図している。
  1. **ビルド固定**: `workspaceKey` は env で焼き込み、UI・URL から選べない。
  2. **rules**: `workspaces/{ws}/**` の read/write は当該 workspace の `members/{uid}` を引いて判定する。
  3. **callable**: 全 callable が引数 `workspaceKey` を受け、`members` を引いて所属を検証する
     （`requireDeveloperMember` / `requireClassroomAccessMember`）。加えて §5-1 の教室存在検査。
- **調査・デバッグでも越境しない。** 他社 workspace のデータは読み取りも必要最小限とし、当該会社の同意の
  範囲内でのみ行う（計画 §8-4）。

### 1-4. 既存 workspace `main` を改名しない

- 既存運営会社の workspaceKey は `main` のまま存置する（オーナー確定 2026-09-16）。改名は Storage パス・
  バックアップ・請求台帳・既に配布済みの QR／共有リンクに波及するため**行わない**。
- 文書・コード・ツールで `main` を「既定値」として暗黙に仮定しない（§6）。`main` は「既存運営会社のキー」
  であって「既定のキー」ではない。

### 1-5. 教室 ID は自動採番のみ（例外 1 件）

- **新しい教室の ID は Firestore の自動採番 ID のみを使う。手入力・意味のある文字列の ID は禁止**
  （オーナー確定 2026-09-16・計画 §10-1）。理由：会社をまたいで同じ ID が並存すると、共有リンク・
  バックアップ・監査で取り違えの芽になる（計画 §6-9）。
- **例外は既存の `test_classroom_20260507_dai`（テスト教室）1 件のみ**。既存のため存置する。
  以後この例外を増やさない。
- 会社が違っても `classroomId` が偶然一致しうる前提で設計する（手入力 ID の既存例があるため）。
  **教室を指すときは常に `(workspaceKey, classroomId)` の組で指す。**

---

## 2. コア／会社固有の判定基準（計画 §2 の確定）

### 2-1. 判定フロー（この順に問う。1 つでも該当したらコア）

1. **他社の教室データを読める／書ける経路に触るか**（Firestore パス・rules・callable・定期関数・
   バックアップ／復元・トークン発行）→ **コア**。
2. **保存データの形（`AppSnapshotPayload`・`schemaVersion`）を変えるか** → **コア**。
   同じ DB を複数のフロント版が読み書きするため、形の変更はコアが一元管理し後方互換を保証する。
3. **`docs/spec-invariants.md` に載る保証（INV）を触るか** → **コア**。マトリクステストもコアで動かす。
4. **請求の根拠（在籍数台帳・請求月）に触るか** → **コア**。
5. 上のどれにも当たらず、**見え方・言葉・入口の有無・帳票の体裁・追加画面**なら → **会社固有**。

### 2-2. 層と置き場

| 層 | 内容 | 置き場 | 変更者 |
|---|---|---|---|
| **L0 バックエンド** | functions / firestore.rules / storage.rules / indexes / Hosting rewrites の関数指定 | コアリポジトリのみ | コア |
| **L1 ドメイン** | 型・保存／復元・盤面／在庫／日程表の純関数・自動割振・請求計算・機能フラグ基盤 | `src/utils` `src/data` `src/types` `src/integrations` | コア |
| **L2 画面の骨格** | App／盤面／基本データ／日程表 HTML 生成。会社レイヤを**参照する側** | `src/components` `src/App.tsx` `src/utils/scheduleHtml.ts` | コア |
| **L3 会社レイヤ** | ブランド・呼称辞書・機能の既定 ON/OFF・帳票の注記／体裁差・追加画面・`workspaceKey`・Hosting サイト名 | `src/company/`（Phase 1 で新設） | 会社 |

### 2-3. 運用ルール

- 会社固有にできる範囲は **(1) ロゴ・名称・色・呼称 (2) 機能の有無 (3) 帳票の項目追加・注記 (4) 独自の画面・集計**
  の 4 種（オーナー確定 2026-09-16・計画 §10-2）。
- **巨大ファイル（`ScheduleBoardScreen.tsx` / `scheduleHtml.ts`）は、会社差のためには分割しない。**（2026-12-23 に計算関数を `board*.ts` へ移したのは、会社差とは関係ない読みやすさのための引っ越し。） 会社差は「差し込み口
  （フック）を数か所開ける」ことで表現する。会社レイヤがコア本体を直接編集し始めた時点で、上流同期の
  衝突と回帰の温床になる（計画 §6-10）。
- 要望が来たら毎回「**差し込み口で足りるか／コアの機能にすべきか**」を §2-1 で判定する。判定結果は
  該当ドメイン正本か本書のどちらかに 1 回だけ記す（重複ゼロ）。

---

## 3. 本番データ保護ルールの全 workspace 適用

CLAUDE.md の「本番データ保護ルール」は 1 社前提（教室 ID の表が `main` の 5 教室）で書かれている。
これを**全 workspace へ一般化**した規範が以下であり、会社が増えても文言を書き換えずに済む形にする。

1. **Claude（および自動化されたセッション）が Firestore / Storage へ書き込んでよいのは、
   §4 のレジストリに登録された開発用教室・サンドボックス教室のみ**。会社が増えても、その会社の
   レジストリ登録が済むまで**その会社への書き込みは一切できない**（未登録＝書き込み不可が既定）。
2. **登録済み以外のすべての教室は読み取り専用**として扱う。「その会社に開発用教室があるはずだ」という
   推測で書かない（名前・雰囲気で判断しない＝§4 の名前判定廃止と同じ思想）。
3. **他社 workspace は読み取りも必要最小限**。調査は当該会社の同意範囲内で行う（§1-3）。
4. **復元・コピー系の操作は「開いている教室（`actingClassroomId`）」に書き込む**という性質が最も危険で
   あり続ける（2026-06-06 のクロス汚染事故）。実行前に必ず **`(workspaceKey, classroomId)` の両方**を
   確認する。教室名だけの確認は不可。
5. 新しい会社（workspace）の作成は、**安全装置付きの専用コマンドに限定**する（§6-2・Phase 3 T3-1）。
   開発者画面から会社を作れるようにはしない。
6. staging プロジェクト（`komahyouapp-staging`）は**書き込み自由**（本番と分離されたプロジェクト）。
   本規範は本番プロジェクト `komahyouapp-prod` のデータに対する規範である。

---

## 4. 開発用教室レジストリ（Phase 0 T0-2 の仕様）

### 4-1. As-Is（問題）

- 開発用教室の判定が **(1) 単一 ID 定数 (2) サンドボックス ID 配列 (3) 教室名「開発用教室」の文字一致
  (4) ID に `dev` / `development` を含む曖昧一致** の 4 経路に散っており、**クライアントとサーバーで
  二重実装（手動同期）**されている（計画 §6-2 / §6-3）。
- **名前一致は他社に対して危険**：別の会社が「開発用教室」という名前の教室を作ると、開発用限定機能・
  開発用保存経路・AI 回答が**その会社で誤発火**する。
- **ID の曖昧一致も危険**：会社が増えるほど `dev` を含む ID の偶然一致が起きやすくなる。

### 4-2. To-Be（確定仕様）

1. **開発用教室は `(workspaceKey, classroomId)` の組を明示登録して識別する。** 唯一の権威は
   `src/utils/developmentClassroomRegistry.ts`（新設）。
2. 登録項目は次のとおり。
   - `workspaceKey`（会社のキー）／`classroomId`（Firestore ドキュメント ID・**大文字小文字を区別し完全一致**）／
     `kind`（`'development'` ＝その会社の開発用教室／`'sandbox'` ＝追加の検証用教室）／`label`（人間向けメモ）。
3. **レジストリの不変条件**（テストで固定する）。
   - 同一 `(workspaceKey, classroomId)` の重複が無い。
   - `kind: 'development'` は **workspaceKey ごとに高々 1 件**（＝1 社 1 開発用教室・オーナー確定 2026-09-16）。
   - `classroomId` は空文字でない。
4. **教室名による判定を廃止する。** 「開発用教室」という名前の教室でも、レジストリに未登録なら
   **開発用教室として扱わない**。
5. **ID の曖昧一致（`dev` / `development` の部分一致・`dev_` 前方一致など）を廃止する。** 完全一致のみ。
6. **登録 ID でも `workspaceKey` が違えば false**（会社の壁）。判定関数は必ず workspaceKey を受け取る。
7. **クライアントとサーバーは同一の権威を使う。** サーバー側（`functions/`）はクライアントの権威ファイルを
   `functions/scripts/sync-shared.mjs` で生成複製し、**パリティテストで「同じ入力 → 同じ結果」を固定**する
   （保護者ポータルの `parentSchedule` で確立済みの手法）。手書きの第 2 実装を作らない。
8. **その会社に開発用教室が登録されていない場合の挙動**：
   - 開発用限定機能は **OFF**（安全側）。
   - 開発用教室を必要とするサーバー処理（開発用スナップショット保存など）は
     **`failed-precondition`**（「このワークスペースには開発用教室が登録されていません。」）で明示的に失敗する。
     暗黙に別の教室へフォールバックしない。
9. **staging は当面レジストリに登録しない。** staging の検証用教室（`staging_test_classroom` ほか）は
   `featureRollout` の **`staging-environment` スコープ（プロジェクト ID 判定）** が担う。現に staging には
   「開発用教室」という名前の教室が無く、旧・名前判定は staging で一度も真になっていない（＝この変更で
   staging の挙動は変わらない）。→ 登録の要否は §10-2 の未決事項。
   **2026-12-14 追記**: 検証環境だけにある架空の会社 `demo` の開発用教室（`8sn3WBVIGyfhsZLS6uZW`）は、2 社目の予行のため台帳へ登録した。
   会社キー `demo` は本番に無いので本番の判定は変わらない。staging の `main` の教室は従来どおり登録しない。
10. **ローカルモード（Firebase 未設定）では `workspaceKey` が空文字になる**ため、レジストリのどの行にも
    一致せず、**開発用教室として扱われない**。旧実装では ID に `dev` を含むローカルのダミー教室が
    開発用教室として振る舞えたが、**この仕様では振る舞わない**（安全側・意図した挙動変更）。
    ローカルでの開発用限定機能の検証方法は §10-3 の未決事項。
11. **`kind: 'sandbox'` は開発用教室と同じ扱いにする（オーナー確定 2026-09-16）。** 機能の解放も防御側の
    ガードも `kind` で区別せず、**登録されていれば検証用教室**として同一に判定する。したがってテスト教室
    `test_classroom_20260507_dai` でも開発用限定機能（盤面ベース予定数・講習履歴・AI 即答表示など）が有効になる。
    - `kind` の用途は **`resolveDevelopmentClassroomId`（会社ごとに 1 件の開発用教室を一意に決める）だけ**。
      開発用スナップショット保存のような「会社に 1 つの宛先」を要する処理がこれを使う。
    - 段階導入中のフラグをテスト教室で先に出したくない場合に限り、その機能側で `kind === 'development'` に
      絞る（既定は絞らない）。**判定関数そのものに kind の分岐を持ち込まない**（権威を分散させない）。

### 4-3. この判定が効く範囲（片方だけ有効にしない）

開発用教室の判定は、次の**両方**に使われる。**片方だけ有効／無効にすると 2026-07-09 の QR 混入事故が再発する**
（既存コードのコメントに明記されている意図的なガード。薄めない）。

- **解放側**: 開発用限定機能・他教室バックアップの読み込み（Feature B）・開発用スナップショット保存・
  開発者報告の AI 回答・保護者ポータル（第 1 段）。
- **防御側**: 混入防止ガード（自教室が発行していない提出トークンの QR を出さない／他教室からコピーした
  データのトークンを剥がす）。

---

## 5. 越境ガード（Phase 0 T0-3 の仕様）

### 5-1. callable の教室存在検査（developer 経路）

1. `requireClassroomAccessMember(uid, workspaceKey, classroomId)` の **developer 経路**に
   「`workspaces/{workspaceKey}/classrooms/{classroomId}` が存在すること」の検査を追加する。
   存在しなければ **`not-found`**（「この教室が見つかりません。」）。
2. **manager 経路は無改変**。`assignedClassroomId === classroomId` の一致判定により既に workspace 内へ
   束縛されており、読み取りを増やすと全操作のコストと回帰リスクが上がる。
3. **判定は純関数に切り出す**（役割・割当教室・要求教室・教室の存在有無 → 許可／拒否理由）。呼び出し側は
   その結果に従うだけにし、判定の分散（権威の二重化）を作らない。
4. developer 専用で `classroomId` を受ける callable（教室の削除・更新・室長の付け替え・バックアップからの
   ダウンロードなど）は、**既に教室文書を読んで存在確認しているか**を点検し、していなければ同じ検査を足す。
   バックアップ由来のものは「**そのバックアップの中にその教室が含まれるか**」を確認する。
5. この検査が守る保証：**開発者の端末・ツールが誤って別会社の教室 ID を渡しても、その会社の workspace に
   存在しない限り操作は成立しない**（2026-06-06 型の取り違え事故に対する最後の砦）。

### 5-2. 何を守らないか（明示）

- この検査は「**別会社の workspaceKey を渡した場合**」を守るものではない。それは `members` 検査（§1-3）が
  既に止めている。守るのは「**正しい workspaceKey ＋ 別会社（または存在しない）教室 ID**」の組み合わせ。

### 5-3. トップレベル公開文書への `workspaceKey` 付与

1. `boardShares/{token}`（講師日程共有）に **`workspaceKey` を書き足す**（発行時のみ）。
2. **読み取り側は無改変**とする。既存の共有リンク（`workspaceKey` を持たない文書）を壊さないため、
   読み取りでの必須化・照合は**行わない**（後方互換）。
3. 目的は**監査・削除・オフボーディング時に「どの会社の共有か」が分かること**。越境の実害を今すぐ塞ぐ
   ものではない（教室 ID は自動採番で実質一意・§1-5）。
4. 同様に、今後トップレベルへ文書を作る機能は**発行時に `workspaceKey` を書く**ことを既定とする（§1-1-2）。
5. `boardShares` は rules で **`get` だけ公開**（リンクのトークンを知る人が 1 件ずつ開ける。**一覧・検索〔`list`〕は誰にも許さない**・2026-12-26 オーナー承認）のため、**`workspaceKey` は配布 URL の閲覧者に
   見える値**になる。会社キーは秘密情報ではない前提（版ラベル `コア版+会社識別子` にも載せる・§7）で、
   秘密にしたい識別子を会社キーに使わない。書き込みは登録済みの会員（`isRegisteredMember`・2026-12-27）だけ（別会社のログイン利用者が
   他社トークンを上書きし得る構造上の穴は残る）。Phase 1 以降で `workspaceKey` を書き込み条件に使うか
   Cloud Functions 経由へ寄せるかを判断する（§10 未決）。

### 5-4. rules 越境テストの保証内容

`npm run test:rules` に**第 2 workspace を使った越境ケース**を追加し、次を自動で保証する。

| # | 保証 |
|---|---|
| R-1 | 会社 A の developer は、会社 B の workspace 文書・教室・スナップショット・members・請求月・在籍数台帳を **read も write もできない** |
| R-2 | 会社 A の manager は、会社 B の**同じ ID の教室**を読めない（ID 衝突があっても会社の壁が優先する） |
| R-3 | 会社 B の developer は、会社 A の members を書けない |
| R-4 | 未認証は両方の workspace に対して read/write できない |

- **rules 本文の変更は想定しない**（既に workspace 単位で書かれている）。**上記のいずれかが落ちた場合は
  本物の穴**であり、その場では直さず**オーナーへ報告**して別タスクにする（仕様の穴か実装の穴かを先に決める）。

---

## 6. 運用ツールの棟指定必須（Phase 0 T0-4 の仕様）

### 6-1. `--workspace` の必須化

1. `tools/*.mjs` のうち Firestore / Storage を参照するものは、**`--workspace <key>` を必須引数**とする。
   未指定なら使い方を表示して異常終了する。**`'main'` の既定値を廃止**する。
2. 理由：既定値があると、会社が増えたときに**「何も指定しなければ既存運営会社を触る」**という事故の形が
   残る。コマンド履歴・runbook のコピペが最も起きやすい経路であり、既定値の廃止が最小コストの対策。
3. `copy-prod-classroom-to-staging.mjs` は**既定教室（日大前）も廃止**し `--classroom <id>` を必須にする
   （本番教室 ID を既定値としてリポジトリに置かない・計画 §6-12）。
4. `--project`（本番／staging の選択）の既定値は**据え置き**。プロジェクトの取り違えは URL・出力で気づける
   のに対し、workspace の取り違えは静かに成功してしまうため、危険度が異なる。
5. env（`VITE_FIREBASE_WORKSPACE_KEY`）から workspace を読む既存経路は残してよい。**削るのは「env も引数も
   無いときに `'main'` を使う」フォールバックだけ**。
6. 引数解析は**テスト可能な純関数**として切り出し、各ツールで「`--workspace` 無し → エラー／有り → 反映」を
   ユニットテストで固定する。
7. 呼び出し側（GitHub Actions のワークフロー入力・`docs/runbooks/*`・`docs/*`・`CLAUDE.md`・
   `.claude/skills/**` のコマンド例）も**同時に追随**させる。片方だけ変えると手順書どおりに実行して失敗する。

### 6-2. 会社（workspace）の新設

- 新しい会社の作成は **安全装置付きの専用コマンドに限定**する（開発者画面からは作らない・オーナー確定
  2026-09-16）。**指定した新キー以外へ書けないガード**（既存キーの指定は拒否）を必須とする。
  実装は Phase 3（T3-1）。
- 実行の入口は Actions の「Deploy Company Hosting」（`setup=create-company-and-deploy`・2026-12-12）。会社の文書の作成・開発者の登録・
  Hosting サイトの作成・配信・ライブ検証を 1 回で行う。開発者は `--developers-from main` で `main` の開発者を写す（入力欄にメール・UID を書かない）。
- 開発用教室は会社ごとに 1 つ（§7-14・2026-12-14）。会社を作ったあと `setup=add-demo-classrooms` で「開発用教室」を作り、
  教室 ID を台帳へ登録 → main マージ（Functions が自動デプロイ）→ 会社のサイトを `setup=deploy-only` で再配信する（runbook §8）。

---

## 7. Phase 1〜3 の確定値（要約・詳細は各 Phase で確定）

> ここに書くのは**オーナーが 2026-09-16 に確定した値**だけである。値の解釈・データ形・画面の詳細は
> **各 Phase の仕様追補で確定する**（本書で先回りして埋めない）。

| # | 項目 | 確定値 | 詳細化 |
|---|---|---|---|
| 7-1 | 機能スイッチの段数 | **当面 2 段（基本スコープ → 会社既定）**。教室別上書き（O-1）は**再開しない**が、**3 段目を後から差し込める構造**にしておく | Phase 1（T1-2）で詳細化 |
| 7-2 | 呼称の会社差 | **役割名だけ**（「室長」「開発者」など 2〜3 語）。画面と印刷を**同時に**辞書化。既定は現在の言葉（出力不変）。授業用語（講習・振替・コマ 等）の辞書化は**やらない** | Phase 1（T1-3）で詳細化 |
| 7-3 | 帳票の会社差 | `scheduleHtml.ts` の生徒／講師日程・空フォーマットに「追加注記」「ヘッダ差替」の**差し込み口を 2〜3 個**。既定は空で**出力不変** | Phase 1（T1-4）で詳細化 |
| 7-4 | 画面の会社差 | ツールバー追加ボタン・追加メニューの**登録口**。既定は空で DOM 不変 | Phase 1（T1-5）で詳細化 |
| 7-5 | 会社プロファイル | `src/company/profile.ts`（会社キー＝workspaceKey・表示名・アプリ名・ロゴ既定・呼称辞書・機能既定・会社版番号）。現行値を最初のプロファイルとして抽出 | Phase 1（T1-1）で詳細化 |
| 7-6 | 会社ごとの URL | 同一プロジェクトの **multi-site（`komahyou-<会社>.web.app`）で開始**。独自ドメインは必要な会社だけ後から。**既に配布済みの QR（既存 3 教室）は不変** | Phase 2（T2-1）で詳細化 |
| 7-7 | 版番号 | **コア版 ＋ 会社識別子**（例 `1.5.530+companyB.12`）。**会社リポジトリは版番号を押さない**（CI の自動 bump をしない） | Phase 2（T2-2）で詳細化 |
| 7-8 | 会社リポジトリ | **上流フォーク方式（B 案）**。**オーナー管理の私有リポジトリ**で他社に見せない。フォークが変更してよいのは `src/company/` と会社用ドキュメントのみ。functions／rules のワークフローと鍵は置かない（Hosting 専用の鍵だけ） | Phase 2（T2-2〜T2-4）で詳細化 |
| 7-9 | フォークを切る時期 | **Phase 1 完了時点で立ち止まり、2 社目の要望の大きさを見てから決める**（Phase 1 までで単一リポジトリでも会社差は表現できる） | Phase 1 完了時にオーナー判断 |
| 7-10 | 請求の宛先 | **会社（workspace）宛の合算請求書を追加**し、**教室宛も残す**（会社ごとに選べる）。**既存運営会社にも適用** | Phase 3（T3-3）で詳細化 |
| 7-11 | 請求の許可者 | メールのハードコード（コード＋rules の 2 箇所）から **members のフラグへ移行**。切替は「**先にフラグを立ててからハードコードを消す**」順で、片方だけの状態を作らない | Phase 3（T3-3）で詳細化 |
| 7-12 | 全社一覧 | **既存運営会社側の請求画面に「全社」タブ**。列挙はサーバーの窓口 callable **1 本**（自分が developer である workspace だけ返す） | Phase 3（T3-3）で詳細化 |
| 7-13 | 単価 | **会社の標準単価（棟の文書）＋ 教室で上書き**。教室ごとの例外は現状どおり | Phase 3（T3-3）で詳細化 |
| 7-14 | 会社の開発用教室 | **会社ごとに 1 つ**（オーナー決定 2026-12-14・2026-12-12 の「全社でひとつ」は取り消し）。各社の workspace の中に「開発用教室」を作り、台帳へ `kind: 'development'` で登録する（`main` の開発用教室と同じ扱い：開発者画面から開ける・確認リスト・先行機能・他教室バックアップの読み込み）。他社の教室データを開発用教室へ写す道は作らない（§1-3・判定も読み書きも呼び出しの会社の中だけ）。登録済み：`c002` と検証環境の `demo`（2026-12-14）。（経緯：2026-09-16/18「会社ごとに 1 教室」→ 2026-12-12「全社でひとつ」→ 2026-12-14 に会社ごとへ戻した。§4-2 の不変条件〔会社ごとに高々 1 件〕は変えない） | 会社を作るときに作る（runbook §8） |
| 7-15 | オフボーディング | workspace 単位の書き出し（既存バックアップ形式）と削除手順。**削除は二重確認**（本番データ保護ルール） | Phase 3（T3-4）で詳細化 |
| 7-16 | 想定規模 | **1〜2 年で全社合計 10〜30 教室**。バックアップ関数（300 秒／1GiB）は**15 教室前後で枠切れの見込み**で、**棟ごとの分割実行**を Phase 2 と並行で別 Issue として着手 | 本計画の外（別 Issue） |

---

## 8. 受け入れ条件（Phase 0 の実装タスクが満たすべき検証可能な条件）

> 各条件は**テストまたは機械的確認で真偽が判定できる**形で書く。実装 Issue にそのまま転記する。

### 8-1. T0-2（開発用教室レジストリ）

- [ ] `(workspaceKey='main', classroomId='v8OZ7zH8vONNHjjYVcR1')` は開発用教室と判定される（`kind='development'`）。
- [ ] `(workspaceKey='main', classroomId='test_classroom_20260507_dai')` は検証用教室と判定される（`kind='sandbox'`）。
- [ ] **教室名が「開発用教室」でも、レジストリに未登録の ID なら false**（他社が同名の教室を作っても誤発火しない）。
- [ ] **レジストリに登録済みの ID でも、`workspaceKey` が別なら false**（会社の壁）。
- [ ] 本番 3 教室（日大前・緑が丘・薬円台）の ID は `main` でも false。
- [ ] `dev` / `development` / `dev_xxx` など**曖昧一致で通っていた ID は false**。
- [ ] 開発用教室 ID の解決関数は、`main` で `v8OZ7zH8vONNHjjYVcR1` を返し、**未登録の workspaceKey では null** を返す。
- [ ] 未登録 workspace で開発用教室を要求するサーバー処理は **`failed-precondition`** で失敗する
      （別教室へフォールバックしない）。
- [ ] レジストリの不変条件テストがある：重複なし／`kind='development'` は workspaceKey ごとに高々 1 件／
      `classroomId` が空でない。
- [ ] **パリティテスト**があり、クライアント権威と functions の生成複製が**同じ入力に対して同じ結果**を返す
      （生成漏れがビルドで検出される）。
- [ ] 既存テストのうち「**名前で通る**」ことを期待していたケースは、**false を期待する形に書き換えられている**
      （期待値の反転が明示的にテストへ残っている）。
- [ ] 判定の権威が 1 モジュールに集約され、**名前一致と ID 曖昧一致のコードがリポジトリから消えている**
      （`grep` で確認できる）。

### 8-2. T0-3（越境ガード）

- [ ] developer が「その workspace に**存在しない** classroomId」を渡した callable は **`not-found`** で失敗する。
- [ ] manager 経路の判定は**変更前と同じ結果**（許可／拒否のケースをテストで固定・読み取り回数も増えない）。
- [ ] アクセス判定が純関数として切り出され、役割 × 割当教室 × 要求教室 × 教室の存在有無の組み合わせが
      ユニットテストで網羅されている。
- [ ] `boardShares` の**新規発行文書に `workspaceKey` が入る**（発行の純関数テストで固定）。
- [ ] **`workspaceKey` を持たない既存の共有文書が、これまでどおり読める**（後方互換のテストがある）。
- [ ] `npm run test:rules` に**第 2 workspace の越境ケース**（§5-4 の R-1〜R-4）が追加され、緑である。
- [ ] rules 本文は**変更していない**（変更が必要だった場合は、その事実がオーナーへ報告されている）。

### 8-3. T0-4（ツールの棟指定必須）

- [ ] 対象ツールを **`--workspace` 無しで実行すると、使い方を表示して異常終了する**（`main` を暗黙に使わない）。
- [ ] `--workspace <key>` を渡すと、その値が実際の参照先に反映される（ユニットテストで確認）。
- [ ] `copy-prod-classroom-to-staging` は **`--classroom` 無しで異常終了**し、本番教室 ID が既定値として
      コードに残っていない。
- [ ] リポジトリ内のコマンド例（workflows・runbooks・docs・CLAUDE.md・skills）が**すべて `--workspace` 付き**
      に更新されている（`grep` で未更新が 0 件）。
- [ ] ワークフローの YAML は、追加した入力の受け渡し以外**差分が無い**。

### 8-4. 共通（Phase 0 全体）

- [ ] 各タスクの変更に**同一コミットでユニットテスト**が付いている（CLAUDE.md のテストゲート）。
- [ ] `npm run lint` / `npm run test:unit` / `npm run build` が緑。functions を触った場合は functions のビルドも緑。
- [ ] **既存の意図的なガード**（QR 混入防止・開発用教室判定の解放側と防御側のセット・`spec-invariants.md` の
      INV）を薄めていないことを regression-reviewer が確認している。
- [ ] 本番 Firestore への書き込みを**一切行っていない**（Phase 0 は読み取りも不要）。

---

## 9. INV 候補（オーナー承認待ち・台帳へはまだ追加していない）

> `docs/spec-invariants.md` は本書では**編集しない**。追加・文言改定は**オーナー承認事項**であるため、
> ここに**文案だけ**置く。承認されたら台帳へ 1 回だけ書き、本書からは INV-ID で逆参照する（重複ゼロ原則）。

**候補 INV-C1（会社（workspace）越境の遮断）**

> 文案：「**ある会社（workspace）の利用者・ビルド・自動処理は、別会社の workspace のデータを読むことも
> 書くこともできない。** 教室を指す操作は常に `(workspaceKey, classroomId)` の組で解決し、片方だけの一致
> （同じ教室 ID が別会社に存在する場合を含む）で成立してはならない。」

- **追加理由の候補**: 台帳の追加条件のうち **(2)「新機能でリスクの高い面を特定した」** に該当する
  （複数会社の受け入れは新規の高リスク面）。(1)「実際にユーザー体験のバグが起きた」には該当しないが、
  2026-06-06 の教室取り違え事故は**同型の構造**（対象の同一性確認が弱いまま破壊的操作が通る）である。
- **層**: 強制（`*.matrix.test.ts` 義務）とするか、準観察（既存の rules テスト＋callable テストで担保）と
  するかは**オーナー判断**。現時点の担保は §5-4 の rules 越境テストと §5-1 の callable 純関数テストで、
  これらは**経路網羅ではない**（強制にするならマトリクスの軸は「rules／callable／ツール／バックアップ復元」×
  「同 ID の別会社教室／存在しない教室／別会社の workspaceKey」になる想定）。
- **上限への影響**: 台帳は現在 12 件（INV-12 まで・上限 15〜20 件）。追加すると 13 件。
- **判断が要る点**: そもそも追加するか／強制か準観察か／文案の文言。→ §10-4。

---

## 10. 未決事項（オーナー確認・別タスク）

### 10-1. 規約上プロジェクト分離を要求する会社が出た場合の扱い（計画 §9-8・未回答）

- 現状の設計は「**1 Firebase プロジェクト＋会社＝workspace**」。規約・監査要件で**プロジェクト分離**を
  求める会社が現れた場合のみ、例外として別プロジェクトを立てる（コアは env でプロジェクトを切り替えられる
  ことを staging で実証済み）。
- **未決**: 例外を認めるか／認める場合の追加コスト（functions・rules・indexes・Scheduler・監視・staging を
  N 回デプロイ。一括請求は各プロジェクトの台帳を突合する別ツールが必要）をどう扱うか。
- **暫定の扱い**: 「**該当する会社が出たときに判断する**」（オーナー回答どおり）。Phase 0〜3 の設計はこの
  例外を前提にしない。

### 10-2. staging の検証用教室をレジストリに登録するか

- 現状（§4-2-9）：**登録しない**。staging 向けの機能解放は `staging-environment` スコープ
  （プロジェクト ID 判定）が担い、レジストリは本番プロジェクトの会社別開発用教室だけを持つ。
  例外（2026-12-14）：検証環境だけの架空の会社 `demo` の開発用教室は登録した（会社キーが本番と重ならないため・§4-2-9 追記）。
- **論点**: staging の教室で「開発用教室限定の機能」を検証したい場面が出たとき、
  (a) レジストリに staging の workspaceKey ＋ 教室 ID を足す／(b) `staging-environment` スコープを使う／
  (c) 判定を「レジストリ **または** staging プロジェクト」にする、のいずれを採るか。
- **暫定**: (b)。staging では**プロジェクト全体が検証環境**なので教室単位の区別に意味が薄い、という理由。
  ただし「開発用教室**だけ** ON」の機能を staging で試したい要望が出たら再検討する。

### 10-3. ローカルモード（Firebase 未設定）での開発用限定機能の検証方法

- §4-2-10 のとおり、ローカルモードでは `workspaceKey` が空文字になり、**開発用教室として判定されない**
  （旧実装では ID に `dev` を含むダミー教室が開発用教室として振る舞えた）。
- **論点**: ローカルで開発用限定機能を触りたい場合、
  (a) `.env.local` に `VITE_FIREBASE_WORKSPACE_KEY=main` と開発用教室 ID を設定して確認する／
  (b) レジストリにローカル用の行（`workspaceKey: ''` など）を足す／
  (c) ローカルでの確認は諦め、staging または開発用教室（実 Firebase）で確認する、のいずれを採るか。
- **暫定**: (c)。レジストリに「空キー」の行を足すと、**空キーで通る穴**を作ることになり §4 の趣旨（未登録は
  常に false）に反するため。開発中に不便が出たら (a) を手順化する。
- **影響の確認が必要**: この挙動変更でローカル開発の手順が変わる箇所（`docs/`・skills の記述）が無いか、
  T0-2 の実装時に `grep` で点検する。

### 10-4. INV 候補の採否（§9）

- 「会社（workspace）越境の遮断」を `docs/spec-invariants.md` へ追加するか。追加するなら**強制／準観察**の別と
  文言。**オーナー承認まで台帳は編集しない。**
- **期限の目安（2026-09-18・regression-reviewer 所見）**: Phase 1 で `companyKey`・会社既定台帳という「会社を跨ぐ判断軸」が
  コードに入り、Phase 2 でフォーク＋multi-site へ進むため、**Phase 2 着手前に採否を確定**する。

### 10-5. CLAUDE.md の本番データ保護ルールの書き換え時期

- §3 は「全 workspace へ一般化した規範」を仕様として定義したが、**CLAUDE.md 本文（教室 ID の表を含む）は
  本タスクでは書き換えていない**（Phase 0 T0-1 の担当範囲外）。
- **論点**: 2 社目が実在する前に CLAUDE.md を一般化するか（先に書くと表と規範が二重管理になる）、
  2 社目の受け入れ時（Phase 3）に併せて書き換えるか。
- **暫定**: **Phase 3 で書き換える**。それまでは本書 §3 が規範の正本で、CLAUDE.md の表は
  「`main` の教室一覧」という具体例として読む。

### 10-6. `boardShares` の書き込み条件と旧文書の会社帰属（Phase 0 レビュー所見・2026-09-16）

- **書き込み条件**: rules は `create, update: isRegisteredMember()`（会員として登録された人・2026-12-27）。別会社のログイン利用者が他社の
  トークンを上書きし得る構造上の穴が残る（トークンは推測困難で実害は低い）。
- **旧文書の帰属**: `workspaceKey` を持たない既存の共有文書は、将来 `/share` 表示や掃除ツールで会社を
  参照するとき「未設定＝`main` 由来とみなす」移行規則が要る（現状は読みが参照しないので未定義のまま）。
- **暫定**: Phase 1 で「`workspaceKey` を書き込み条件に使う」か「発行を Cloud Functions 経由に寄せる」かを決める。
  それまで読みは無改変（§5-3-2）。

### 10-7. テスト教室（`kind: sandbox`）の扱い → **解決済み（オーナー確定 2026-09-16）**

- **確定**: テスト教室は**開発用教室と同じ扱い**。仕様本文 §4-2-11 へ移した（この項目は経緯の記録）。
- 経緯: 旧配線（盤面側が教室名だけで判定）では、テスト教室 `test_classroom_20260507_dai` で盤面ベース予定数・
  講習履歴・AI 即答表示が**偶然 OFF** だった。台帳化で検証用教室として扱われ **ON になる**
  （`src/utils/featureRollout.test.ts` で期待値を固定）。オーナーが同一扱いを確定したため、この挙動が正となる。

---

## 11. Phase 1 追補：会社レイヤ（2026-09-18 実装・§7-1〜§7-5 の詳細化）

> §7 の確定値（オーナー 2026-09-16）を実装できる粒度に詳細化したもの。**既定値（既存運営会社 = `main`）では
> 画面・帳票・API の出力が Phase 1 の前後で完全に同じ**（出力不変）。ここに書いた形以外の会社差を
> 出したくなったら、まず §2-1 で「差し込み口で足りるか／コアの機能にすべきか」を判定する。

### 11-1. 会社プロファイル（T1-1・§7-5）

- 入口は **`src/company/profile.ts`**（コア本体からは alias **`@company/profile`**。vite / vitest / tsconfig で同一定義）。
  **会社ごとの値は `src/company/profiles/<会社キー>.ts`**（P-1・2026-10-10。計画 `plan-2026-09-18-second-company-onboarding.md` §3）。
  型と既定値は `src/company/profileTypes.ts`、登録簿は `src/company/profiles/index.ts`（会社キー → 定義。キー＝ファイル名＝
  定義の `companyKey` を `profile.test.ts` が検査）。
- **会社の選択**: env **`VITE_COMPANY_KEY`**（無ければ `VITE_FIREBASE_WORKSPACE_KEY`、どちらも無ければ `main` = ローカルモード）で
  登録簿から 1 社を選ぶ（`resolveCompanyKeyFromEnv` / `selectCompanyProfile`）。**未登録のキーは例外 = fail-closed**（既定の
  `main` に黙って落とさない）。`VITE_COMPANY_KEY` と `VITE_FIREBASE_WORKSPACE_KEY` が両方あって食い違う場合も例外（会社 B の
  プロファイルで会社 A に接続するビルドを作らせない）。同じ規則を `vite.config.ts`（`resolveCompanyKeyForBuild`）が
  **ビルド開始時**に検査し、`src/company/profiles/<会社キー>.ts` が無ければビルドを止める（`profileBuildGuard.test.ts`）。
- `CompanyProfile` の項目: `companyKey`（= workspaceKey。接続先 env と一致させる）／`displayName`（**会社名**・例「株式会社アーチ」・
  画面・帳票・請求書に出さない。請求の会社名は棟の文書 §7-10）／`brandName`（**ブランド名**・例「スクールIE」・D-6 で会社名と
  分けた・画面に出さない）／`appName`（タブ名・ログイン題名）／`logoDefault`（帳票の既定ロゴ・null = なし）／
  `roleLabels`（§11-3）／`featureDefaults`（§11-2 の台帳からの**派生値**・手書き禁止。`profiles/<会社キー>.ts` の定義型
  `CompanyProfileDefinition` には無く、`selectCompanyProfile` が補う）／`companyVersion`（§7-7・
  Phase 1 では値だけ持ち表示への配線は Phase 2）／`reportHooks`（§11-4）／`screenExtensions`（§11-5）。
- 既定値（`profiles/main.ts`）= 既存運営会社（株式会社アーチ・ブランド スクールIE）の現行値。プロファイルは `Object.freeze` し
  実行時に書き換えない。`main` を選ぶと Phase 1 時点の出力と完全に同じ（出力不変・テストで固定）。
- **会社の壁とは無関係**: プロファイルを別会社のキーにしても他社データは見えない・書けない（壁は §1 の
  workspaceKey・rules・callable 検査が担う）。プロファイルは見た目と差し込み口だけを決める。
- `companyKey` と接続先 env `VITE_FIREBASE_WORKSPACE_KEY` の一致は `src/company/profile.test.ts` が検査する
  （env が設定された環境で食い違うと赤。フォークは env と profile を同時に変える）。
- **タブ名（D-7・P-2・2026-10-10 確定）**: `document.title` は **`<アプリ名>_<場面>`** の形（`appDocumentTitle(scene)`）。
  教室を開いていれば「コマ表アプリ_緑が丘校」、開発者画面は「コマ表アプリ_開発者画面」、ログイン前は「コマ表アプリ」だけ。
  旧形「<教室名> | コマ表アプリ」へ戻さない（`roleLabels.wiring.test.ts` が字面を固定）。日程表タブ（`scheduleHtml.ts`）は対象外。
  `index.html` の静的 `<title>` は**コアの値（`DEFAULT_APP_NAME`）で固定**し、実行時に差し替える（ロード中の一瞬だけ静的値が
  見える）。フォークを切らない方針（計画 §0）なので「`appName` を変えるとき `index.html` も編集が要る」宿題はこれで閉じる。

### 11-2. 機能スイッチの 2 段解決（T1-2・§7-1）

- 解決順は **(1) 基本スコープ → (2) 会社既定 → [(3) 教室別上書き = 予約のみ・未再開]** で、純関数
  `resolveFeatureEnabledByLayers` 1 か所に集約する（`src/utils/companyFeatureDefaults.ts`）。
  - (1) は従来の `featureRolloutRegistry[key].scope`（development-only / staging-environment / all-classrooms）。
  - (2) は **コア台帳 `COMPANY_FEATURE_DEFAULTS`** を `(workspaceKey, featureKey)` で引いた `'on' | 'off' | null`。
    `'on'` = その会社の**全教室**で有効（開発用教室限定の機能を会社全体へ出す）、`'off'` = **全教室**で無効
    （開発用教室でも無効）、行なし = (1) のとおり。**既存運営会社 `main` は行なし**（= 従来どおり）。
  - (3) は `FeatureLayerInput.classroomOverride` を `null` 固定で予約。O-1 を再開するときはここを `boolean | null`
    に広げ (2) の後に適用する（順序を入れ替えない）。
- **会社既定の置き場はコア**（フォークの `src/company/` ではない）。理由: 保護者ポータル（`parentPortalQr`）・
  質問 AI（`questionAiAnswer`）はサーバー側にも同じ述語があり、クライアントだけ会社既定を変えると
  「QR は出るのに API は 403」の非対称になる。台帳は `sync-shared` で `functions/src/generated/` へ複製し、
  サーバー述語 `isParentPortalEnabledForClassroom` / `isQuestionAiAnswerEnabledForClassroom` も同じ関数・
  同じキーで解決する（パリティテスト `functions/src/companyFeatureDefaults.parity.test.ts`・
  `functions/src/featureCompanyLayer.test.ts`・`src/utils/featureRollout.test.ts` の字面固定）。
  会社プロファイルの `featureDefaults` は台帳から `companyKey` で引いた派生値（`src/company/profile.test.ts`）。
- 台帳の `featureKey` は文字列（自己完結の制約）。`featureRolloutRegistry` に実在することを
  `src/utils/companyFeatureDefaults.test.ts` が検査する。
- **段階公開との関係（制約）**: 会社既定 `'on'` は会社の**全教室**に効くため、ドメイン正本が「本番 1 教室（オーナー
  指定）→ 全教室」の段階公開を要求する機能（現時点 `parentPortalQr`・`spec-parent-portal.md` §H）には、教室別上書き
  （O-1）を再開するまで `'on'` を書かない。同テストが歯止めとして固定する。

### 11-3. 呼称（役割名）辞書（T1-3・§7-2）

- 辞書は `CompanyProfile.roleLabels`（`manager` = 室長／`classroomAdmin` = 教室管理者／`developer` = 開発者）。
  読み取りは `roleLabel(key)`、アプリ名は `appName()`。**役割名だけ**を辞書化し、授業用語（講習・振替・コマ…）は
  辞書化しない（オーナー確定）。
- 辞書経由に置き換えた箇所（**全域置換はしない**。この一覧が対象の正本）:

  | 箇所 | 画面／印刷 | 内容 |
  |---|---|---|
  | `src/App.tsx` アカウント一覧 | 画面 | 役割表示「開発者」「教室管理者」 |
  | `src/App.tsx` `document.title` ×3 | 画面 | 「コマ表アプリ」「開発者画面 \| コマ表アプリ」「<教室名> \| コマ表アプリ」 |
  | `src/App.tsx` ログイン題名 | 画面 | 「コマ表アプリログイン」 |
  | `src/utils/scheduleHtml.ts` 講習集計結果の提出方法 | 印刷・画面 | 「室長登録」（`resolveSubmissionMethodLabel`） |
  | `src/utils/scheduleHtml.ts` 本体タブ未検出の警告 ×2 | 画面 | 「コマ表アプリ本体のタブが…」 |

- 埋め込み JS へは `escapeForEmbeddedJsString` で差し込む（辞書値に引用符・改行があってもスクリプトが壊れない・
  `src/company/roleLabels.wiring.test.ts`）。既定辞書で「室長登録」等の出力が不変であることを同テストと
  既存 `scheduleHtml.test.ts` が固定する。
- 対象外（意図的）: コメント・ログ文言・エラー文の中の「室長」「開発者」、サーバー（functions）の AI プロンプト、
  請求書の「コマ表アプリ運営事務局」（請求は Phase 3 で会社名を棟の文書に持つ・§7-10）。
  加えて次も Phase 1 では辞書化しない（理由つき。フォークから要望が出たら §2-1 で再判定）:
  開発者専用画面の文言「開発者画面へ戻る」「開発者画面に戻りました」「開発者画面の操作バー」（開発者＝コア運営者しか
  見ない画面で、会社の利用者に見えない）／バックアップのファイル名「コマ表アプリ_…json」（既存ファイルとの
  一貫性を優先・検索性）／タブロック画面の「コマ表アプリは教室ごとに 1 タブ…」（説明文で名前ではない）。

### 11-4. 帳票フック（T1-4・§7-3）

- 差し込み口は `CompanyReportHooks`（6 項目・**すべて空文字が既定 = 出力不変**）。帳票は別タブの埋め込み JS が
  描くため、関数ではなく**静的 HTML 文字列**を `createScheduleHtml` が `COMPANY_REPORT_HOOKS` として **1 回だけ**
  埋め込む（payload とは別。別タブ同期 `schedule-data-update` で payload が入れ替わっても差し込みは不変）。

  | 項目 | 効く場所 | 挙動 |
  |---|---|---|
  | `studentHeaderHtml` / `teacherHeaderHtml` | 生徒／講師日程表 1 枚の上部ブロック（`buildHeaderHtml`） | 空でなければ**丸ごと置換**。トークン `{{period}}` `{{nameLabel}}` `{{name}}` `{{page}}` は HTML エスケープ、`{{qr}}` は QR SVG をそのまま。空フォーマットは生徒側ヘッダ |
  | `studentNoteHtml` / `teacherNoteHtml` | 各 1 枚の末尾（回数表の下） | 空でなければ `<div class="company-note">` で包んで挿入 |
  | `emptyFormatNoteHtml` | 空フォーマット | 生徒側の注記の代わりに使う |
  | `logoDefaultUrl`（`logoDefault` から補完） | ロゴ欄（日程表・空フォーマット） | 利用者ロゴが未設定のときだけ表示。利用者ロゴが常に優先 |

- ロゴ欄の中身の決定は `renderLogoBoxInner(src)` 1 か所（既定ヘッダ・`syncLogo`・空フォーマットの置換が共有）。
  既定ロゴなし・利用者ロゴなしのときは従来どおり「ロゴ欄」。空フォーマットのロゴ置換は logo-box の中身全体を
  置き換える（placeholder 一致ではない。既定ロゴが入っていても利用者ロゴが勝つ・挙動テストで固定）。
- **ヘッダ差替の副作用（注意）**: 丸ごと置換なので、テンプレートに `{{qr}}` を書かなければ QR は出ず、
  `data-shared-input="school-info"` / `"sheet-title"` / `data-shared-image="logo"` を含めなければ校舎名・題名・ロゴの
  共有入力（別タブ同期・空フォーマットの差し込み）は効かない。会社がヘッダ差替を使うときは、これらを残すか
  意図的に捨てるかを会社側ドキュメントに書く。
- 対象外（意図的・§7-3 の範囲外）: 配布用盤面（`BoardShareScreen`）・盤面 PDF・日程表タブの操作バー。
- テスト: `src/company/reportHooks.wiring.test.ts`（既定で空・ヘッダ差替のトークン展開・ロゴ優先順・注記・
  埋め込みの `\u003c` 逃がし）。埋め込みスクリプト全体の構文妥当性は既存 `scheduleHtml.test.ts` が固定する。

### 11-5. 画面フック（T1-5・§7-4）

- 登録口は `CompanyScreenExtensions`（`boardToolbarButtons` / `appMenuItems`・**既定は空配列 = DOM 不変**）。
  - 追加ボタンは盤面ツールバーの「質問・要望」の右に `data-company-button="<id>"` で並ぶ。テンプレート編集モードでは出さない。
  - 追加メニュー項目は既存 5 項目の下・「ログアウト」の上に `data-company-menu-item="<id>"` で並ぶ。
- 押したときに渡す文脈は `CompanyScreenActionContext = { classroomName, weekStartDate }` だけ（コアの内部 state・
  盤面データは渡さない。フォークがコアの形に依存しないため）。メニューからは `weekStartDate` は空文字。
- テスト: `src/company/screenExtensions.wiring.test.ts`（jsdom・既定で `data-company-*` が 0 件・登録時の位置と文脈）。

### 11-6. Phase 1 完了時の判断（§7-9）

- Phase 1 で **単一リポジトリのまま**会社差（呼称・帳票の注記／ヘッダ・追加ボタン／メニュー・機能の会社既定）を
  表現できる状態になった。**フォーク（方式 B）を切るかは、2 社目の要望の大きさを見てオーナーが判断**する。
- §10-6（`boardShares` の書き込み条件）は Phase 1 でも未決のまま（読みは無改変）。Phase 2 の Hosting multi-site
  と併せて判断する。

---

## 12. Phase 2 追補：会社ごとの Hosting サイトと配信（2026-10-10 実装・§7-6/§7-7 の詳細化・計画 plan-2026-09-18 P-3/P-4）

### 12-1. 会社サイト一覧と Hosting target（P-3・T2-1）

- **正本は `tools/company-sites.json`** 1 ファイル（会社キー → プロジェクトごとの `siteId`・`url`・`monitor`）。
  `.firebaserc` の **hosting target 名 = 会社キー**（`targets.<projectId>.hosting.<会社キー> = [siteId]`）、`firebase.json` の
  `hosting` は**会社ごとに 1 要素の配列**（`target` 以外の中身は `main` と同一）。整合は `tools/company-sites.test.mjs` が
  CI で検査する（JSON に足したのに target が無い／hosting 要素の中身が会社ごとにズレた、を止める）。
- 既存運営会社 `main` は `komahyouapp-prod.web.app`／`komahyouapp-staging.web.app` のまま（配布済み QR・共有リンク・
  保護者ページの URL は不変）。旧 target 名 `default` は廃止。
- **`--only hosting` だけで配信しない**（配列化により全会社のサイトへ同じ dist が出る）。既存の自動デプロイ
  `deploy-firebase-hosting.yml`・staging の `deploy-staging.yml`・`tools/deploy-firebase.mjs` は `hosting:main` を明示する
  （計画 §3 の「既存ワークフロー無改変」はこの 1 語だけ例外。理由は上）。
- ライブ検証 `tools/verify-firebase-hosting.mjs` は `--company <会社キー>`（既定 `main`）で一覧からサイト URL を引く
  （`--site` が最優先・未登録の会社は例外）。外形監視 `tools/uptime-check.mjs` は `monitor: true` の会社の本番サイトを
  すべて監視し、`MONITOR_STAGING=1` で staging も足す（`buildTargets`）。
- 会社を足す手順（runbook `docs/runbooks/company-onboarding.md`）: JSON に 1 行 → `.firebaserc` のサイトのあるプロジェクトに target →
  `firebase.json` の hosting に `main` の要素を複製して `target` だけ変える → プロファイルを足す → CI 緑 →
  Actions「Deploy Company Hosting」を `setup=create-company-and-deploy` で流す（Hosting サイトはワークフローが作る。コンソール作業は不要）。
  続けて開発用教室を作って台帳へ登録し、main マージのあと会社のサイトを `deploy-only` で再配信する（runbook §8・2026-12-14）。
- **本番のサイトは `monitor: true` の会社だけ必須**（2026-12-12）。サイトは 1 つ以上必要で、検証環境だけの会社
  （例 `demo` = 予行用の架空の会社「仮社名」・`komahyou-demo-staging`）は `monitor: false` で staging だけ書ける。
  `.firebaserc` の target はサイトのあるプロジェクトにだけ足す。Hosting サイトは §12-2 の `create-company-and-deploy` が無ければ作る。

### 12-2. 会社ごとの配信 CI（P-4・T2-2 の単一リポ版）

- `.github/workflows/deploy-company-hosting.yml`（**手動 `workflow_dispatch` のみ**・入力 = 会社キー・配信先プロジェクト）。
  **bump なし・functions/rules なし**・`--only hosting:<会社キー>`。版番号はコア版のまま（`version.json` は `package.json`
  の値。会社版 `companyVersion` は空 = `formatAppVersionLabel` はコア版だけを返す）。
- Secret は会社キー付き: `FIREBASE_WEB_ENV_<会社キー>`（本番）／`STAGING_FIREBASE_WEB_ENV_<会社キー>`（staging）。
  中身は `.env` 形式で **`VITE_FIREBASE_WORKSPACE_KEY=<会社キー>` と `VITE_COMPANY_KEY=<会社キー>`** を含める。
  **会社ごとの secret は任意**（2026-12-12）: 無ければ既存の `FIREBASE_WEB_ENV`／`STAGING_FIREBASE_WEB_ENV` から
  `company-deploy-guard.mjs --derive-env`（`deriveCompanyEnvText`）が上の 2 行だけ `<会社キー>` に置き換えて作る。どちらも同じ env 検査を通す。
- 入力 `setup=create-company-and-deploy`（既定は `deploy-only`）のときはビルド前に、会社の文書の作成と `main` の開発者の写し
  （`provision-workspace.mjs --developers-from main`・本番は入力 `confirm` が必要・既にあれば失敗）と、Hosting サイトが無ければ作成を行う。
- **fail-closed の前提検査 `tools/company-deploy-guard.mjs`**（`company-deploy-guard.test.mjs`）: 会社キーの命名規則・
  `main` の拒否（既存運営会社は自動デプロイ側）・`src/company/profiles/<会社キー>.ts` と登録簿・会社サイト一覧・
  `.firebaserc` target・`firebase.json` 要素・secret の env（workspace／会社キー／projectId の一致・`local` でない）。
  どれか 1 つでも欠けたらビルド前に止まる。その後 `vite.config.ts` の会社ガード（§11-1）→ 配信 → `verify --company`。
- 既存運営会社（`main`）の配信経路（`deploy-firebase-hosting.yml`・自動 bump・functions/rules は別ワークフロー）は不変。

---

## 13. Phase 3 追補：会社宛の請求（2026-10-10 実装・§7-10〜§7-13 の詳細化・計画 plan-2026-09-18 P-11）

### 13-1. 棟の文書の会社項目（P-11 ①・§7-13）

- `workspaces/{workspaceKey}` に `companyName`・`brandName`・`billing.recipientName`・`billing.recipientEmail`・
  `billing.standardUnitPrice` を持つ（`docs/firebase-backend.md`）。書くのは `tools/provision-workspace.mjs`（新設時）。既存運営会社
  `main` は項目が無くてもよく、その場合は従来どおり（会社名の代わりに `main`、標準単価なし）。
- 読み方は **クライアント `src/utils/companyBilling.ts` `parseCompanyBillingProfile`** と **サーバー
  `functions/src/billingWorkspaces.ts` `summarizeBillingWorkspace`** の鏡像 2 か所。ズレは
  `functions/src/billingWorkspaces.parity.test.ts` が検出する。
- **単価の優先順**: 保存済みの請求行 > 教室の `studentUnitPrice` > 会社の標準単価 > 既定 300 円（`resolveBillingUnitPrice`）。
  `main` は標準単価が無いので出力不変（テストで固定）。

### 13-2. 会社宛合算請求書（P-11 ②・§7-10）

- 請求画面「この会社」タブの **「会社宛合算請求書PDF」** が、表示中の教室行を 1 通にまとめる（`buildCompanyInvoice` →
  `companyInvoiceHtml.ts` → `createCompanyInvoicePdfBlob`）。宛名は `billing.recipientName`（無ければ会社名、無ければ workspaceKey）
  御中。請求書番号は `INV-YYYYMM-<会社キー>-ALL`（教室宛 `INV-YYYYMM-<教室>` と区別）。
- **消費税は合算の税抜額に 1 回**（教室ごとの税の合計と 1 円ずれ得る。合算請求書の税額はこちらが正）。
- 教室宛の請求書・メール作成・保存状態（`billingMonths`）は**無改変**（会社ごとに教室宛／会社宛を選べる）。請求先メールがあれば
  Gmail 作成画面を開く（CC は従来どおり運営控え）。

### 13-2b. 合算に含める教室・合算請求先名（2026-10-10 オーナー要望）

- 請求画面「この会社」タブの表に **「合算」列（教室ごとのチェック）**。外した教室は会社宛合算請求書・「会社宛合算（税込）」・
  「全社」タブの合算から外れる。**教室宛の請求書・保存（`billingMonths`）・教室ごとの金額には影響しない**。
- 保存先は棟の文書 **`billing.excludedClassroomIds`**（合算に含めない教室 ID の配列・ソート済み）。**未保存（項目なし）の会社は
  登録済みの検証用教室（`developmentClassroomRegistry`＝開発用教室・テスト教室）を既定で除外**し、チェックを 1 回でも触ると配列で保存
  されて以後はその一覧どおり（空配列＝全教室を含める）。判定は `resolveCompanyInvoiceExcludedIds`（`src/utils/companyBilling.ts`）。
  サーバー `listBillingWorkspaces` は生の配列（未保存は null）を返し、既定の解決はクライアントだけで行う。
- **合算請求先名**は同タブの入力欄（blur / Enter で保存）→ `billing.recipientName`。請求書の宛名は「<請求先名> 御中」。
  空にすると会社名（未設定なら workspace キー）に戻る。
- **会社名**は同タブの入力欄（blur / Enter）→ 棟の文書の最上位 `companyName`。「この会社（…）」タブの表示と、合算請求先名が空のときの
  宛名に使う（空なら workspace キー）。保存後に棟の文書を読み直して宛名の既定を確定する。
- **合算請求先メール**は同タブの入力欄（blur / Enter・`normalizeRecipientEmail` で 1 件の形式を検査し小文字化・不正なら保存しない）→
  `billing.recipientEmail`。**「会社宛合算メール作成」ボタン**（宛先未設定・合算 0 教室では押せない）は教室ごとの「メール作成」と同じ
  ハイブリッド: `VITE_GOOGLE_OAUTH_CLIENT_ID` があれば合算請求書PDFを添付した Gmail 下書き、無ければ PDF をダウンロードして作成画面。
  CC は運営控え。準備した日時と宛先を `billingMonths/{月}.companyInvoice`（`draftCreatedAt`・`recipientEmail`・`draftId`）に残し、
  画面に「準備済 日時 → 宛先」を出す。「会社宛合算請求書PDF」ボタンはダウンロードだけ（メールは開かない）。
- 書き込みは `saveFirebaseCompanyBillingSettings`（棟の文書へ `billing` だけ merge）。rules `workspaceBillingUnchanged()` で
  **`billing` と `companyName` を変えられるのは請求許可者だけ**（教室追加時の `name`/`updatedAt` の merge など `billing` に触れない書き込みは従来どおり）。

### 13-3. 全社タブと窓口 callable（P-11 ③・§7-12）

- callable **`listBillingWorkspaces`** 1 本（引数なし・読み取りのみ）。**呼び出した人が developer として所属する workspace だけ**を
  返す（他社の棟は存在すら返さない・§1-2）。各行は棟の文書の会社項目＋教室数＋本人の `billingAllowed`。並びは `main` 先頭。
- 請求画面「全社」タブは、列挙された各社の **保存済み請求行**（`billingMonths/{月}/classrooms`）と恒久記録の有無を
  その workspace を指定して読み（rules は各社の developer 会員で請求許可がある人だけ通す）、会社宛合算を一覧する。
  他社の名簿（生徒）は読まない。開いている会社の最新の行を反映するには先に「この会社」タブで保存する（画面に明記）。

### 13-4. 請求の許可者（P-11 ④ 第 1 段・§7-11）

- 判定は **developer かつ（`members/{uid}.billingAllowed == true` または 従来のメール固定）** の 2 経路。
  rules `isBillingDeveloper` と `src/utils/companyBilling.ts` `isBillingAllowedUser` を同時に変える（片方だけ変えない）。
  rules の検証は `firebase/rules/firestore.rules.test.ts`（フラグ経路・フラグ無し拒否・メール固定の維持）。
- **フラグを変えられるのは請求許可者だけ**（レビュー所見 2026-10-10）: `members/{uid}` の create/update は developer に開いているので、
  rules `billingAllowedUnchanged()` で「`billingAllowed` を変える書き込みは `isBillingDeveloper` のみ」に絞る（許可外の developer が
  自分に `true` を書いて請求を読めるようになる穴を塞ぐ。室長発行・表示名変更など他の書き込みは従来どおり）。
- 「全社」タブの生徒数は、その workspace の恒久記録があれば記録値、無ければ保存時の値（金額は保存値）。
- **第 2 段（メール固定の撤去）は別 push**。前提: オーナーが各 workspace（`main` と 2 社目）の自分の会員文書に
  `billingAllowed: true` を立て（Firebase コンソール or 新設時は `provision-workspace.mjs` が付与）、請求画面が開けることを確認
  してから、rules と `BILLING_ALLOWED_EMAILS` を同じ push で消す（§2-A 影響 3 承認済み・runbook `company-onboarding.md`）。

---

## 変更履歴

| 日付 | 内容 |
|---|---|
| 2026-12-14 | §7 の 7-14 を「会社ごとに 1 つ」へ戻した（オーナー決定・12/12 の「全社でひとつ」を取り消し）。`c002`（本番）と検証環境の `demo` の開発用教室を台帳へ登録。§4-2-9・§10-2 に `demo` の例外、§6-2・§12-1 に開発用教室を作る手順（runbook §8）を追記。他教室バックアップの読み込みの権限判定を純関数 `functions/src/developmentBackupAccess.ts` へ切り出し、同じ会社の中だけで動くことをテストで固定。 |
| 2026-12-12 | §7 の 7-14 を「全社でひとつ（`main` の開発用教室）」に改定（旧「会社ごとに 1 教室」を取り消し）。§6-2 に実行の入口（Actions の Deploy Company Hosting・`--developers-from main`）、§12-1 の「会社を足す手順」を今の流れに更新。検証環境の予行（架空の会社 `demo`）は 1 回で成功。 |
| 2026-12-12 | §12-1 本番のサイト必須を `monitor: true` の会社だけに緩め、検証環境だけの架空の会社 `demo` を登録。§12-2 会社ごとの secret を任意に（無ければ既存の env から作る）・`setup=create-company-and-deploy` で会社の文書と Hosting サイトを作ってから配信（計画 plan-2026-12-12-second-company-staging-rehearsal Task 2）。 |
| 2026-09-16 | 初版（Phase 0 T0-1）。計画 `plan-2026-09-15-multi-company-architecture.md` の §2 / §4 / §9 / §10 の確定値を仕様として固定。§7 は Phase 1〜3 の確定値要約のみ。§9 の INV 候補と §10 の未決 5 件はオーナー確認待ち。 |
| 2026-09-16 | オーナー確定「テスト教室は開発用教室と同じ扱い」を §4-2-11 に本文化（§10-7 は経緯の記録として解決済みに変更）。 |
| 2026-10-10 | §13-2b に会社名（`companyName`）の編集を追記。rules で `companyName` の変更も請求許可者に限定。 |
| 2026-10-10 | §13-2b に合算請求先メールの入力と「会社宛合算メール作成」（`billingMonths/{月}.companyInvoice` に準備記録）を追記。PDF ボタンはダウンロードだけに。 |
| 2026-10-10 | §13-2b 追加（オーナー要望: 教室ごとの「合算」チェック `billing.excludedClassroomIds`・未保存なら検証用教室を既定除外・合算請求先名の編集・`billing` の書き込みは請求許可者のみ）。 |
| 2026-10-10 | §13 Phase 3 追補（P-11 会社宛の請求: 棟の文書の会社項目と単価の優先順・会社宛合算請求書・全社タブと `listBillingWorkspaces`・請求許可者のフラグ化 第 1 段）。 |
| 2026-10-10 | §12 Phase 2 追補（P-3 会社サイト一覧 `tools/company-sites.json`・hosting target = 会社キー・`hosting:main` 明示・verify/uptime の複数サイト対応／P-4 会社ごとの配信 CI `deploy-company-hosting.yml` と前提検査 `company-deploy-guard.mjs`）。 |
| 2026-10-10 | §11-1 を P-1/P-2（計画 plan-2026-09-18 §3）に合わせて改定: 会社ごとの値は `src/company/profiles/<会社キー>.ts`、env `VITE_COMPANY_KEY` で選択（未登録は fail-closed・ビルド時も検査）、`displayName`=会社名「株式会社アーチ」と `brandName`=「スクールIE」を分離（D-6）、タブ名を `<アプリ名>_<場面>` に確定（D-7）し Phase 2 の宿題を閉じた。 |
| 2026-09-18 | §11 Phase 1 追補（会社レイヤ T1-1〜T1-5 の詳細化: プロファイル・機能スイッチ 2 段解決とコア台帳・役割名辞書の対象一覧・帳票フック 6 項目・画面フック）。§7 の確定値は不変。既定値で出力不変。 |
| 2026-09-18 | regression-reviewer 監査の反映: §11-1 に companyKey と env の一致検査・`index.html` の宿題、§11-2 に会社既定 'on' と段階公開の制約、§11-3 の対象外を追記、§11-4 にヘッダ差替の副作用と対象外、§9 の台帳件数を 12 件に訂正。INV 候補 C1 の採否は Phase 2 着手前にオーナー確定が必要（§10-4）。 |
