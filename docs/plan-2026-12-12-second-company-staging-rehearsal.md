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

### Task 3: 文書・台帳・確認リスト・レビューで出た小さな直し(予行の結果を反映)

**Files:** `package.json`(scripts の 1 行だけ), `tools/provision-workspace.mjs`(末尾の案内文だけ), `docs/runbooks/company-onboarding.md`,
`docs/spec-multi-tenant.md`, `docs/plan-2026-09-18-second-company-onboarding.md`, `src/utils/developmentStatusLedger.ts`,
`src/utils/verificationChecklist.ts`(+ 追随するテスト), `CHANGELOG.md`

**予行の結果(事実・このとおり書く)**: 2026-12-12、検証環境(`komahyouapp-staging`)で架空の会社 `demo`(会社名「仮社名」)を作った。
Actions「Deploy Company Hosting」を作業ブランチから `company_key=demo`・`target_project=komahyouapp-staging`・`setup=create-company-and-deploy` で 1 回実行し、
約 2 分・1 回で緑(run 48921610230)。中身: 会社の文書 `workspaces/demo` を作成 → `main` の開発者 1 人を写して登録 → Hosting サイト
`komahyou-demo-staging` を自動で作成 → 会社用の設定を `STAGING_FIREBASE_WEB_ENV` から作ってビルド → 配信 → ライブ検証 OK
(`https://komahyou-demo-staging.web.app`・版 1.5.749)。詰まった箇所はなし。まだ済んでいないのは、オーナーがそのサイトで開発者としてログインし、
教室を 2 つ追加すること(手順書 §7)と、本番(社名が決まってから)。本番のサービスアカウントに Firestore への書き込みと Hosting サイトの作成の
権限があるかは、本番で初めて分かる(検証環境では両方通った)。

**要件**

1. **`package.json`**: `emulators:firebase` の `--only auth,firestore,hosting` を `--only auth,firestore,hosting:main` に直す
   (`firebase.json` の hosting に `demo` を足したので、本番プロジェクトで `hosting` 全部を起動すると「Deploy target demo not configured」で止まる。
   `hosting:main` なら起動することを主セッションが確認済み)。version は触らない。
2. **`tools/provision-workspace.mjs`**: 実行後に出す「次の手順(runbook §4): … Hosting サイト作成 → secret 登録 → Deploy Company Hosting。」の案内文を、
   今の流れ(リポジトリ側の登録 → Actions「Deploy Company Hosting」。サイトの作成と secret の登録は不要)に合わせて直す。ロジックは触らない。
3. **`docs/runbooks/company-onboarding.md`** を今の流れに書き直す(章立ては保ち、次を反映):
   - §0 記入欄: 「開発用教室の名前」「オーナーの Firebase Auth UID」の行を消す(開発者は `main` から写す・開発用教室は作らない)。
   - §1 前提チェック: `--dry-run` の例を `--developers-from main` に。
   - §2 予行: 「Actions → Deploy Company Hosting を `setup=create-company-and-deploy`・`target_project=komahyouapp-staging` で 1 回」。新しい会社の登録
     (§4)を載せた作業ブランチから実行できる(main へ入れる前に試せる)。
   - §3 本番の会社作成: 主経路は Actions(`setup=create-company-and-deploy`・`target_project=komahyouapp-prod`・`confirm=<会社キー>`)。
     このワークフローが 会社の文書 → `main` の開発者を写す → Hosting サイトを作る → 配信 → ライブ検証 まで行う。入力欄にメール・UID は書かない
     (公開リポジトリ)。請求先・標準単価・ブランド名はワークフローでは入れない(標準単価は既定 300・あとで請求画面の「この会社」タブで直す)。
     PC から手で流す従来のコマンドは「別の方法」として残す。
     途中で失敗したとき: 会社の文書だけできて止まった場合、もう一度 `create-company-and-deploy` を流すと「既に存在」で止まる。
     検証環境なら Firebase コンソールで `workspaces/<会社キー>` を消して流し直す。サイトの作成だけ失敗した場合は Firebase コンソール →
     Hosting →「別のサイトを追加」で作り、`setup=deploy-only` で流す。本番の削除は Claude は行わない。
   - §4 リポジトリ側の登録: 順番を §3 より前に行うことを明記(ワークフローの前提検査が登録を見るため)。検証環境だけの会社は
     `tools/company-sites.json` に staging のサイトだけ書けばよい(`monitor: false`)。本番に出す会社は本番のサイトも書き `monitor: true`。
   - §5 Hosting サイトと secret: 「オーナーの作業は不要になった(2026-12-12)」。サイトはワークフローが作る。会社ごとの secret は任意
     (あれば優先・無ければ既存の `FIREBASE_WEB_ENV` / `STAGING_FIREBASE_WEB_ENV` から会社用の設定を作る)。
   - §6 配信: 2 回目以降(アプリの更新を会社のサイトへ出す)は `setup=deploy-only`。
   - §7: 開発用教室を作る手順 3 を消す。「教室を追加」には教室ごとに室長の名前とメールアドレスが要ることを書く。
   - §8 開発用教室の台帳登録: 「既定では行わない(オーナー決定 2026-12-12: 開発用教室は全社でひとつ = `main` の開発用教室)。会社専用の検証用教室が
     必要になったときだけ、この手順で足す」と冒頭に書き、手順は残す。
   - §10: 予行演習の記録の表に上の結果を 1 行(2026-12-12・約 2 分・詰まりなし。残り = オーナーの教室追加)。
     仕上げのチェックに「保護者 QR・講習 QR・盤面の共有リンクが会社のサイトの住所で開くこと」を 1 行足す(未確認の項目として)。
   - ロールバック節・請求許可者の第 2 段の節は内容を変えない。
4. **`docs/spec-multi-tenant.md`**: §7 の表 7-14 を「**全社でひとつ**(`main` の開発用教室を共通の確認場所にする・オーナー決定 2026-12-12)。
   新しい会社には登録しない(§4-2-8 の未登録の扱い)。他社の教室データを開発用教室へ写す道は作らない(§1-3)。会社専用の検証用教室が要るときだけ台帳へ足す」
   に直す(旧決定「会社ごとに 1 教室(2026-09-16/18)」を取り消し線か括弧で残す)。§4-2 の不変条件(会社ごとに高々 1 件)は変えない。
   §6-2 に「実行の入口は Actions の Deploy Company Hosting(`setup=create-company-and-deploy`)。開発者は `--developers-from main` で写す」を 1〜2 行。
   §12-1 の「会社を足す手順」の古い文(コンソールでサイトを作る・両プロジェクトに target)を今の流れに直す。変更履歴に 2026-12-12 の 1 行。
5. **`docs/plan-2026-09-18-second-company-onboarding.md`**: D-4 の回答の下に「**2026-12-12 改定**: 開発用教室は全社でひとつ(…)」を 2〜3 行追記。
   P-9 の行に「2026-12-12 に検証環境で実施(`docs/plan-2026-12-12-second-company-staging-rehearsal.md`)」を追記。ほかは触らない。
6. **`src/utils/developmentStatusLedger.ts`** の `second-company-onboarding` 行を更新(題名はそのまま。`summary`・`nextAction` は平易な短い文・社内記号なし。
   既存のテストが長さと記号を検査する。`updatedOn: '2026-12-12'`):
   - `summary`: 検証環境に架空の会社(仮社名)を作り、その会社のサイトを出した。本番は社名が決まってから作る。
   - `nextAction`: オーナーが検証環境の新しい会社のサイトで、教室を 2 つ追加する。
   - `notes`: 経緯(2026-12-12 の予行の結果・サイトの住所・ワークフロー名と入力・開発者は main から写す・開発用教室は全社でひとつに改定・
     残り = オーナーの教室追加/本番(社名と会社キーが決まってから・`confirm` 必須)/P-0/請求許可者の第 2 段)。
   - `references` に `docs/plan-2026-12-12-second-company-staging-rehearsal.md` を足す。
7. **`src/utils/verificationChecklist.ts`**: 項目を 1 つ足す(ファイル冒頭と既存項目の書き方・上限〔操作 3 手順まで・確認 3 つまで・各行の字数〕に従う。
   版の扱いは CLAUDE.md とファイル内コメントの規則どおり: 次にデプロイされる版 = `package.json` の version の patch +1 へ `VERIFICATION_CHECKLIST_VERSION` を上げ、
   版コメントを 1 段足し、追随するテストを直す)。項目の中身:
   - id `co-1`・area は既存の分類に合うもの(無ければ「複数会社」)・title「検証環境の新しい会社のサイトで教室を追加する」
   - 操作: ① `https://komahyou-demo-staging.web.app` を開き、検証環境の開発者のアカウントでログインする ② 開発者画面で教室を 2 つ追加する(室長の名前とメールを入れる)
     ③ 追加した教室を開き、何か 1 つ入力して保存する
   - 確認: 教室の一覧に追加した 2 教室だけが出る(今の検証環境の教室は出ない)／保存が成功する／タブ名が「コマ表アプリ_教室名」になる
8. **`CHANGELOG.md`** の `## 未リリース` に追記(docs / fix を分けて 1〜2 行)。

**テスト**: 台帳と確認リストの既存テストを緑に保つ(確認リストは版・項目数などを固定するテストがあるので先に直して落ちるのを見る)。
`npm run lint && npm run test:unit` を通す。
