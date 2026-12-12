# 計画: 2 社目の受け入れ — 検証環境で架空の会社を通す(2026-12-12)

> **上位計画**: `docs/plan-2026-09-18-second-company-onboarding.md`(P-9 予行演習)。**手順書**: `docs/runbooks/company-onboarding.md`。
> **仕様の正本**: `docs/spec-multi-tenant.md` §4-2・§6-2・§7-14・§12。
> **台帳**: `src/utils/developmentStatusLedger.ts` の `second-company-onboarding`。

## 目的

検証環境(staging・`komahyouapp-staging`)に架空の会社 `demo`(会社名「仮社名」)を作り、その会社のサイトを配信して、
オーナーが開発者画面から教室を追加できる所まで進める。本番は社名が決まってから(会社キーは後から変えられないため)。

## オーナーの決定(2026-12-12)

| # | 決定 |
|---|---|
| 1 | 本番の会社は社名が決まるまで作らない。今回は検証環境だけ |
| 2 | 新しい会社の開発者は、今の会社(`main`)の開発者と同じ人。公開リポジトリなのでメールや UID をワークフローの入力欄・ログに出さない |
| 3 | 教室(まず 2 教室)はオーナーが新しい会社のサイトの開発者画面で作る |
| 4 | 開発用教室は会社ごとに作らない。今の開発用教室(`main` の中)を全社共通の確認場所にする。新しい会社には開発用教室を登録しない(§4-2-8 の「未登録の会社」= 先行機能 OFF)。他社の教室データを開発用教室へ写す道は作らない(会社の壁) |

## Global Constraints(全タスク共通・厳守)

- 既存運営会社 `main` のビルド出力・URL・配信経路・データを変えない。`deploy-firebase-hosting.yml`・`deploy-staging.yml` は触らない。
- `tools/provision-workspace.mjs` の安全ガード(新設する会社以外へ書けない・create-only・`main` と既存キーの拒否・本番は `--confirm`)を薄めない。
  足してよいのは「写し元の会社の会員一覧を **GET で読むだけ**」の許可 1 つ。
- 公開リポジトリ: メールアドレス・UID・実名をコード・テスト・文書・**標準出力/エラー出力**に出さない(テストの値は `dev-uid-1`・`a@example.com` のような作り物)。
- テスト先行(落ちるのを見てから実装)。`package.json` の version は書き換えない。worktree は作らない。PR は作らない。
- `CHANGELOG.md` の `## 未リリース` に 1 行ずつ追記する。
- 完了前に `npm run lint && npm run test:unit` を通す(タスク 2 は `npm run build` も)。

---

### Task 1: 会社作成ツールに「既存の会社の開発者を写す」入口を足す

**Files:** `tools/provision-workspace.mjs`, `tools/provision-workspace.test.mjs`, `CHANGELOG.md`

**要件**

1. 新しい引数 `--developers-from <会社キー>`(例 `main`)。`--developer-uid` / `--developer-email` / `--developer-name` と同時指定はエラー。
   どちらも無いのもエラー(従来の `--developer-uid`＋`--developer-email` の入口はそのまま残す)。
   `--developers-from` の値は「`main` か命名規則(英小文字と数字 3〜16 文字)に合うキー」で、`--workspace` と同じ値は拒否。
2. 動き: 書き込みの前に `workspaces/<写し元>/members` を GET(`pageSize=300`・`nextPageToken` があれば続きも読む)し、
   `role == 'developer'` の会員だけを選ぶ。0 人なら何も書かずに中止。UID が `UID_PATTERN` に合わない会員が 1 人でも居たら中止。
3. 作る会員文書(純関数 `buildCopiedDeveloperMemberDocs(sourceMemberDocuments, nowIso)` に切り出してテストで形を固定):
   `displayName`(写し元の値・無ければ空文字)・`email`(小文字化)・`role: 'developer'`・`assignedClassroomId: null`・
   `billingAllowed`(写し元が `true` のときだけ `true`・それ以外は `false`)・`updatedAt`。写し元のほかの項目は写さない。
4. 書き込み順: 棟の文書(従来どおり・既存なら中止)→ 開発者の会員文書を 1 人ずつ(create-only)。
5. ガード `assertRequestAllowed`: `developersFrom` が渡されたときだけ、`GET <base>/workspaces/<写し元>/members`(クエリ付き可・
   会員の個別文書やほかのパスは不可)を許す。書き込み先は従来どおり `workspaces/<新キー>` と `workspaces/<新キー>/members/<uid>` だけで、
   `<uid>` は「従来の `--developer-uid`」か「写し元から選んだ UID の集合」に含まれるものだけ。写し元への PATCH は必ず拒否。
6. 出力に個人情報を出さない: `--developers-from` のときの計画表示は `developer : <写し元> の開発者を写す` とし、
   実行後は「開発者 N 人を登録」と人数だけ出す。HTTP エラー文にも会員の UID を含む URL を出さない(`members/<伏せ字>` に置き換える)。
   `--dry-run` は従来どおり何も読まず書かない。
7. アクセストークン: 環境変数 `FIRESTORE_ACCESS_TOKEN` があればそれを使い、無ければ従来どおり `gcloud auth print-access-token`。
8. ファイル冒頭のコメントと `USAGE` を更新。

**テスト(先に書く)**: 引数の検査(同時指定・どちらも無し・写し元=新キー)／`buildCopiedDeveloperMemberDocs`(developer だけ選ぶ・
`billingAllowed` の写し方・余分な項目を写さない・不正 UID で例外)／ガード(写し元の会員一覧 GET は可・個別文書 GET は不可・
写し元への PATCH は不可・集合に無い UID への書き込みは不可・`developersFrom` 無しでは写し元 GET も不可)／出力に UID・メールが出ない。

---

### Task 2: 会社サイトの配信を「オーナーの手作業なし」で通す

**Files:** `tools/company-deploy-guard.mjs`(+test), `tools/company-sites.mjs`(+test), `tools/company-sites.json`, `.firebaserc`, `firebase.json`,
`src/company/profiles/demo.ts`, `src/company/profiles/index.ts`, `.github/workflows/deploy-company-hosting.yml`, `CHANGELOG.md`

**要件**

1. **ビルド用の設定を会社ごとの secret なしで作る**: `tools/company-deploy-guard.mjs` に純関数
   `deriveCompanyEnvText(baseEnvText, companyKey)` を足す。既存の会社(`main`)用の `.env` 形式テキストから
   `VITE_FIREBASE_WORKSPACE_KEY` と `VITE_COMPANY_KEY` の行を取り除き、末尾に両方 `=<会社キー>` で足す(ほかの行は順序も中身もそのまま)。
   CLI: `node tools/company-deploy-guard.mjs --derive-env --company <キー> --base-env-file <入力> --out <出力>`。
   会社キーが命名規則に合わない・`main` のときは失敗。
2. **検証環境だけの会社を登録できるようにする**: `validateCompanySites` の「本番のサイトが必須」を
   「サイトが 1 つ以上・`monitor: true` の会社は本番のサイトが必須」に直す(既存の検査はほかは不変)。
3. **架空の会社 `demo` を登録**: `src/company/profiles/demo.ts`(`main.ts` を写し `companyKey: 'demo'`・`displayName: '仮社名'`・
   `brandName: ''`・ほかは既定)と `profiles/index.ts` の 1 行。`tools/company-sites.json` に
   `{ companyKey: 'demo', label: '仮社名(検証環境の予行用・架空の会社)', hosting: { 'komahyouapp-staging': { siteId: 'komahyou-demo-staging', url: 'https://komahyou-demo-staging.web.app' } }, monitor: false }`。
   `.firebaserc` の `komahyouapp-staging` に target `demo`。`firebase.json` の `hosting` に `main` の要素を複製して `target` だけ `demo`。
   (本番 `--only hosting:main` は firebase-tools が target の絞り込みを先に行うので、本番に `demo` の target が無くても影響しない。)
4. **ワークフロー `deploy-company-hosting.yml`**(手動のみ・既存の入力はそのまま):
   - 入力を足す: `setup`(choice: `deploy-only`〔既定〕/ `create-company-and-deploy`)・`company_name`(既定 `仮社名`)・
     `confirm`(本番で会社を作るときに会社キーをもう一度入れる・既定は空)。
   - ビルド用の設定: 会社ごとの secret(`FIREBASE_WEB_ENV_<キー>` / `STAGING_FIREBASE_WEB_ENV_<キー>`)があればそれを使い、
     無ければ既存の `FIREBASE_WEB_ENV` / `STAGING_FIREBASE_WEB_ENV` から要件 1 の道具で作る。どちらの場合も従来の
     `--env-file` 検査を通す。secret の中身はログに出さない。
   - `setup = create-company-and-deploy` のときだけ、ビルドの前に次を行う(サービスアカウントの鍵を書いたあと):
     (a) `gcloud auth activate-service-account --key-file` → `FIRESTORE_ACCESS_TOKEN=$(gcloud auth print-access-token)` を**その step の中だけ**で使い、
     `node tools/provision-workspace.mjs --project "$TARGET_PROJECT" --workspace "$COMPANY_KEY" --company-name "$COMPANY_NAME" --developers-from main`
     (本番のときだけ `--confirm "$CONFIRM"` を足す)。
     (b) Hosting サイトが無ければ作る: `tools/company-sites.json` から siteId を引き、`npx --yes firebase-tools hosting:sites:get <siteId> --project …` が
     失敗したら `hosting:sites:create <siteId> --project …`。作れなかったら「Firebase コンソール → Hosting → 別のサイトを追加 で
     `<siteId>` を作ってから `deploy-only` でやり直す」と出して失敗させる。
   - 入力値は必ず `env:` 経由でシェルへ渡す(`${{ inputs.* }}` を `run:` に直接埋め込まない)。
   - 冒頭コメントを新しい動きに合わせて更新。

**テスト(先に書く)**: `deriveCompanyEnvText`(2 行の置き換え・無いときは追記・ほかの行は不変・`main`/規則違反で例外・作った結果が
`collectGuardErrors` の env 検査を通る)／`validateCompanySites`(検証環境だけの会社は可・サイト 0 は不可・`monitor: true` で本番なしは不可)／
既存の `company-sites.test.mjs`・`profile.test.ts`・`company-deploy-guard.test.mjs` が `demo` を含めて緑(`main` の出力不変の検査はそのまま)。

---

### Task 3: 文書・台帳・確認リスト(予行の結果が出てから)

**Files:** `docs/runbooks/company-onboarding.md`, `docs/spec-multi-tenant.md`, `docs/plan-2026-09-18-second-company-onboarding.md`,
`src/utils/developmentStatusLedger.ts`, `src/utils/verificationChecklist.ts`(+test), `CHANGELOG.md`

主セッションが予行の結果(所要時間・詰まった所)を渡す。内容は dispatch で指定する。
