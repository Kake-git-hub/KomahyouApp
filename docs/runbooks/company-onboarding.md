# Runbook: 2 社目(新しい会社 = workspace)の受け入れ手順

> 計画 `docs/plan-2026-09-18-second-company-onboarding.md` §4 の当日手順をコマンド付きで固定したもの(P-8・2026-10-10)。
> 前提の仕組みは P-1〜P-7 と P-11 で実装済み(spec `docs/spec-multi-tenant.md` §11-1・§12・§13)。
> **所要時間の目安**: 会社の作成と配信は Actions 1 回で約 2 分(会社側のデータ準備を除く)。**先に staging で同じキーを使って 1 周してから本番**(§2)。
> 2026-12-12 に検証環境で架空の会社 `demo` を作る予行を 1 回で通した(§10 の記録)。
>
> ⚠️ 本番 Firestore への書き込みは、この手順で**新設する workspace とその中の教室に限る**(CLAUDE.md 本番データ保護ルールの
> 例外手順・**オーナー立会い**)。既存運営会社 `main` の文書・既存教室には一切触れない。

---

## 0. 決めること(オーナー・記入欄)

| 項目 | 記入 | 規則・参考 |
|---|---|---|
| 会社キー(workspaceKey) | `________` | 英小文字と数字・3〜16 文字(D-2)。`main` と登録済みキーは不可。URL・Storage パス・プロファイル名に同じ文字列を使う |
| 会社名 | `________` | 棟の文書 `companyName`(請求画面・合算請求書の宛名の既定) |
| ブランド名 | `________` | 棟の文書 `brandName`(任意) |
| 請求先(名・メール) | `________` / `________` | 棟の文書 `billing.recipientName` / `billing.recipientEmail`(Actions では入れない。あとで請求画面の「この会社」タブで直す) |
| 標準単価(円/生徒) | `________` | 棟の文書 `billing.standardUnitPrice`(教室の `studentUnitPrice` で上書き可・既定 300。Actions では入れない) |
| Hosting サイト名 | `komahyou-<会社キー>` | D-3 確定(`komahyou-<会社キー>.web.app`)。staging は `komahyou-<会社キー>-staging`。ワークフローが自動で作る |

---

## 1. 前提チェック(Claude)

```bash
git fetch origin && git status -sb            # main が origin/main に追随
node tools/provision-workspace.mjs --project komahyouapp-staging --workspace <会社キー> \
  --company-name "<会社名>" --developers-from main --dry-run   # 引数の検査だけ(書き込みなし)
npm run test:unit                              # 会社サイト一覧・プロファイル・配信ガードのテストが緑
```

---

## 2. staging で予行(Claude・Actions 1 回)

- 先に §4(リポジトリ側の登録)を作業ブランチで済ませる。**新しい会社の登録を載せた作業ブランチから実行できる**(main へ入れる前に試せる)。
- Actions → 「Deploy Company Hosting」を `company_key = <会社キー>`・`target_project = komahyouapp-staging`・
  `setup = create-company-and-deploy` で 1 回流す。会社の文書・開発者の登録・Hosting サイトの作成・ビルド・配信・ライブ検証まで行う。
- `tools/company-sites.json` には staging のサイトだけ書けばよい(`monitor: false`・§4)。
- 詰まった箇所はこの runbook に反映してから本番へ(P-9 予行演習の記録欄 §10)。

---

## 3. 本番: 会社の文書・開発者・サイトを作って配信する(Claude・オーナー立会い)

**先に §4(リポジトリ側の登録)を main へ入れておく**(ワークフローの前提検査が登録を見るため)。

### 主経路: Actions
Actions → 「Deploy Company Hosting」を次の入力で 1 回流す。

| 入力 | 値 |
|---|---|
| `company_key` | `<会社キー>` |
| `target_project` | `komahyouapp-prod` |
| `setup` | `create-company-and-deploy` |
| `company_name` | `<会社名>`(既定は「仮社名」なので**必ず入れる**。会社の文書の `companyName` = 合算請求書の宛名の既定になる) |
| `confirm` | `<会社キー>`(本番は必須) |

- このワークフローが、会社の文書(`workspaces/<会社キー>`)を作る → `main` の開発者を写して登録する → Hosting サイトを作る → 配信 → ライブ検証、まで行う。
- 入力欄にメール・UID は書かない(公開リポジトリ。開発者は `main` から写す)。請求先・標準単価・ブランド名はワークフローでは入れない
  (標準単価は既定 300・あとで請求画面の「この会社」タブで直す)。
- **既存キーは拒否**(会社の文書が既にあれば中止)・**本番は `confirm` 必須**・書き込み先ガードあり(spec §6-2)。

### 途中で失敗したとき
- 会社の文書だけできて止まった場合、もう一度 `create-company-and-deploy` を流すと「既に存在」で止まる。
  検証環境なら Firebase コンソールで `workspaces/<会社キー>` を消して流し直す。**本番の削除は Claude は行わない**(オーナーが行う)。
- サイトの作成だけ失敗した場合は、Firebase コンソール → Hosting →「別のサイトを追加」で作り、`setup=deploy-only` で流す。

### 別の方法: PC から手で流す(従来のコマンド)
```bash
# gcloud がオーナーアカウントで認証済みであること(gcloud auth print-access-token が通る)
node tools/provision-workspace.mjs \
  --project komahyouapp-prod --workspace <会社キー> \
  --company-name "<会社名>" --brand-name "<ブランド名>" \
  --billing-recipient "<請求先名>" --billing-email <請求先メール> --unit-price <標準単価> \
  --developers-from main \
  --confirm <会社キー>
```
(開発者を指定して作る場合は `--developers-from main` の代わりに `--developer-uid` / `--developer-email` / `--developer-name`。)
このあと Hosting サイトの作成(Firebase コンソール → Hosting →「別のサイトを追加」。`deploy-only` はサイトを作らない)と配信(`setup=deploy-only`)が要る。

- 作られるのは `workspaces/<会社キー>`(会社の文書)と、`main` から写した開発者の `workspaces/<会社キー>/members/<UID>` だけ。
  開発者の `billingAllowed` は**写し元の値を写す**(写し元が `true` のときだけ `true`。`--developer-uid` で指定して作ったときは `true`)。Actions の主経路も同じ。
- 確認: ツールが最後に GET で照合した `companyName` / `standardUnitPrice` が記入欄と一致する。

---

## 4. リポジトリ側の登録(Claude・1 ブランチ・CI 緑 → main マージ)

**§3 より前に行う**(ワークフローの前提検査がプロファイル・サイト一覧・target の登録を見るため)。検証環境だけの会社は、作業ブランチのまま §2 を流せる。

1. **プロファイル(P-1)**: `src/company/profiles/<会社キー>.ts` を `profiles/main.ts` を写して作る
   (`companyKey: '<会社キー>'`・`displayName: '<会社名>'`・`brandName: '<ブランド名>'`・呼称・フックは既定のまま)。
   `src/company/profiles/index.ts` に `<会社キー>: <会社キー>CompanyProfile,` を 1 行足す。
   続けて `firebase/firestore.rules` の `isRegisteredMember` に `|| hasWorkspaceMembership('<会社キー>')` を 1 行足す
   （足し忘れると、その会社の室長が講習の提出と講師日程共有を使えない。`src/company/memberRuleCoverage.test.ts` が赤にする）。
   ルールは「Deploy Company Hosting」では出ない。§3 より前に、本番は main マージで動く「Deploy Firestore rules」の緑を確かめ、
   検証環境だけの会社は同じブランチで「Deploy to Staging」を流す。
2. **会社サイト一覧(P-3)**: `tools/company-sites.json` の `companies` に 1 要素
   (`companyKey`・`label`・`hosting."komahyouapp-prod" = { siteId: "komahyou-<会社キー>", url: "https://komahyou-<会社キー>.web.app" }`・
   staging も同様)。**検証環境だけの会社**は staging のサイトだけ書けばよい(`monitor: false`)。
   **本番に出す会社**は本番のサイトも書き `monitor: true`。
3. **Hosting target(P-3)**: `.firebaserc` の `targets."komahyouapp-prod".hosting` と `"komahyouapp-staging".hosting` のうち、
   **手順 2 でサイトを書いたプロジェクトだけ**に `"<会社キー>": ["<siteId>"]`(サイト一覧と食い違うと `company-sites.test.mjs` が赤)。`firebase.json` の `hosting` 配列に **`main` の要素を複製して `target` だけ `<会社キー>`** に。
4. **会社既定の機能スイッチ(任意)**: 会社全体で ON/OFF したい機能があれば `src/utils/companyFeatureDefaults.ts` の
   `COMPANY_FEATURE_DEFAULTS` に行を足し `npm --prefix functions run sync-shared` で生成物を更新(無ければ基本スコープのとおり)。
5. `npm run lint && npm run test:unit && npm run build` → CI 緑 → main マージ(既存運営会社のビルド出力は不変。`profile.test.ts` /
   `company-sites.test.mjs` / `company-deploy-guard.test.mjs` が固定)。

---

## 5. Hosting サイトと secret(オーナーの作業は不要になった・2026-12-12)

1. Hosting サイトはワークフローが自動で作る(`komahyou-<会社キー>`・staging は `komahyou-<会社キー>-staging`)。Firebase コンソールでの作成は要らない。
2. 会社ごとの secret は**任意**。あれば優先して使い、無ければ既存の `FIREBASE_WEB_ENV` / `STAGING_FIREBASE_WEB_ENV` から会社用の設定
   (`VITE_FIREBASE_WORKSPACE_KEY`・`VITE_COMPANY_KEY` を会社キーに変えたもの)を作る。
   - あえて置くなら `FIREBASE_WEB_ENV_<会社キー>`(本番)/ `STAGING_FIREBASE_WEB_ENV_<会社キー>`(staging)。
   - サービスアカウント(`RE_FIREBASE_SERVICE_ACCOUNT` / `STAGING_FIREBASE_SERVICE_ACCOUNT`)は既存のものを使う。
3. 設定の中身の検査はワークフローが行う(`tools/company-deploy-guard.mjs`: workspace キー・会社キー・projectId の一致、`local` でない)。

---

## 6. 配信(2 回目以降・Claude: Actions → 「Deploy Company Hosting」→ Run workflow)

- 初回は §3(`create-company-and-deploy`)で配信まで済んでいる。**アプリの更新を会社のサイトへ出す 2 回目以降**は `setup = deploy-only`。
- 入力: `company_key = <会社キー>`・`target_project = komahyouapp-prod`(予行は `komahyouapp-staging`)。
- 緑なら `https://komahyou-<会社キー>.web.app/version.json` が本番 `komahyouapp-prod.web.app/version.json` と同じ版(会社版は空 = コア版)。
- 赤の見方: 前提検査(プロファイル未登録・サイト一覧未登録・target 無し・設定の食い違い)はログの箇条書きを直す。
  `is the current active version` は既に同じ内容が配信済み(成功扱い)。

---

## 7. 教室・室長を作る(オーナー・2 社目のサイトで)

1. `https://komahyou-<会社キー>.web.app` を開き、オーナー(developer)でログイン(ログイン前のタブ名「コマ表アプリ」)。
2. 開発者画面 → 教室を追加(自動 ID)→ 室長会員を発行(会社側には室長会員だけ・developer は作らない D-8)。
   **教室ごとに室長の名前とメールアドレスが要る**。
3. 開発用教室は会社ごとに 1 つ作る(オーナー決定 2026-12-14・12/12 の「全社でひとつ」は取り消し)。作り方と台帳への登録は §8。

### 7-2. デモ室長つきの教室を Actions から足す(2026-12-13)

室長の名前やメールがまだ決まっていないときは、デモ用の室長を付けて教室だけ先に作り、あとで本番の室長へ差し替える。

- **入口**: GitHub → Actions →「Deploy Company Hosting」→ Run workflow
  - `company_key` = 会社キー(既に作ってある会社。無ければ失敗する)
  - `target_project` = `komahyouapp-staging` か `komahyouapp-prod`
  - `setup` = `add-demo-classrooms`
  - `classroom_names` = 教室名をカンマ区切り(例 `スクールIE 船橋芝山校,スクールIE 布佐校`・10 件まで)
  - `confirm` = 本番のときだけ会社キーをもう一度
  - 中身は `tools/provision-classrooms.mjs`(手元からは `node tools/provision-classrooms.mjs --project … --workspace <会社キー> --classroom-name <教室名> … [--confirm <会社キー>] [--dry-run]`)。そのあとの配信は deploy-only と同じ。
- **作られるもの(教室 1 つごと)**:
  - Firebase Authentication のデモ用アカウント(メール `demo-<会社キー>-<16進 8 桁>@example.com`・表示名 `デモ室長(<教室名>)`)。
    **パスワードは道具が乱数で作り、どこにも出さない(誰も知らない)**。
  - `workspaces/<会社キー>/members/<uid>`(室長会員)・`classrooms/<新ID>`(教室)・`classroomSnapshots/<新ID>`(空の教室データ = `tools/empty-classroom-payload.json`)。
    3 文書は 1 回でまとめて作り、失敗したら今作ったデモ用アカウントを消す。
  - 同じ名前の教室が既にあれば、その教室は作らずに飛ばす(流し直しても二重にならない)。
  - Actions のログに出るのは教室名・教室 ID・作った/飛ばしただけ(UID・メール・パスワードは出さない)。
- **あとで本番の室長へ差し替える**(会社のサイトの開発者画面 → 教室カード):
  - 名前とメールを書き換えて、そのデモ用アカウントを室長がそのまま使う場合: 教室カードで名前・メールを書き換えて保存する。
    パスワードは誰も知らないので、室長がログイン画面でメールを入れて「パスワードリセットまたはパスワード変更」を押し、届いた再設定メールで自分で設定する。
  - 室長が別のアカウント(既にある UID)を使う場合: 教室カードの「差し替え先 UID」に UID を入れて「この UID に差し替え」。
    UID を差し替えると、前のデモ用アカウントは自動で消える(手で消す必要はない)。
- **SA の権限**: Actions の SA(`RE_FIREBASE_SERVICE_ACCOUNT` / `STAGING_FIREBASE_SERVICE_ACCOUNT`)に、Firestore の書き込みに加えて
  Firebase Authentication のユーザー作成・削除の権限が要る(Firebase Admin SDK 用の SA なら既定で持つ)。403 で止まったら IAM を確認する。

### 7-3. デモ教室へデモデータを入れる(2026-12-14)

7-2 で作ったデモ教室に、見本の生徒・講師・通常授業テンプレを入れる。

- **入口**: GitHub → Actions →「Deploy Company Hosting」→ Run workflow
  - `company_key` = 会社キー / `target_project` = staging か本番
  - `setup` = `seed-demo-data`
  - `classroom_names` = 教室名をカンマ区切り(教室一覧の名前と完全に一致・10 件まで)
  - `confirm` = 本番のときだけ会社キーをもう一度
  - `overwrite` = 生徒か講師が既に 3 人以上いる教室を置き換えるときだけ ON(既定 OFF)
  - `dry_run` = 確かめるだけのとき ON(既定 OFF)。教室・室長の会員文書・今の人数を読み、全教室ぶんのデモデータを作り、室長としてサインインして Auth 側のメールまで確かめる。
    **保存の callable だけ呼ばない**(教室データは変わらない)。サインインはするので、デモ室長アカウントの「最後のログイン」は更新される。本番で流す前に 1 回 ON で流すと、止まる理由を書く前に見つけられる。
  - 先に staging(会社 `demo`)で流して画面を見てから本番で流す。そのあとの配信は deploy-only と同じ(データには影響しない)。
  - **月曜以降に流す**(入塾日・テンプレの開始日・盤面の週は「実行した日の週の月曜」で決まる。週の途中で流すとその週の月曜〜前日の授業も並ぶ)。
  - 手元からは `TZ=Asia/Tokyo node tools/seed-demo-classroom.mjs --project <staging|prod> --workspace <会社キー> --classroom-name <教室名> … --env-file <Web 設定> --service-account-file <SA の JSON> [--confirm <会社キー>] [--overwrite] [--dry-run]`。
- **入るもの(教室 1 つごと・中身は毎回同じ)**:
  - 生徒 30 人(`生徒1`〜`生徒30`・小4〜高2・1〜2 科目)と講師 15 人(`講師1`〜`講師15`・担当科目つき)。入塾日は実行した週の月曜。
  - 通常授業テンプレ(開始日 = 実行した週の月曜・1 週に机 29・生徒の授業 45 コマ・3〜5 限)。盤面には今週以降の週に授業が並ぶ(先週は空)。
  - 教室の休み・机の数・連絡事項などの設定と室長の情報は元の教室データから引き継ぐ。**元の生徒・講師・テンプレ・特別講習・自動割振ルールは置き換わる**。
- **止まるとき(何も書かない)**: 会社キー `main`、教室名が無い/2 つある、室長の会員文書が無い、教室の室長が `demo-<会社キー>-…@example.com` のデモ室長でない
  (会員文書と **Auth 側(サインインしたアカウントのメールと UID)の両方**で確かめる)、中身のある教室で `overwrite` OFF、デモデータを作れない、本番で `confirm` 違い。
  複数の教室を指定したときは、**全部の点検(会員文書・人数・全教室ぶんのデモデータ作り・全教室の室長のサインインと Auth 側の確認)が通ってから**書き始める。
  書き始めた後に 2 つ目以降の教室で失敗したときは、エラー文に「保存した教室: N 件」が出る(先の教室は保存済み・流し直すときは `overwrite` が要る)。
- **版数の照合**: 読んだ教室データの版数を送る(版数の無い教室は 0)。読んでから保存するまでに室長が画面で保存していると `STALE_SNAPSHOT` で止まる(画面の保存を上書きしない)。
- **書き方**: 教室のデモ室長としてログインした扱い(SA の鍵でカスタムトークンを作る)で、アプリの保存と同じ `saveClassroomSnapshot` を 1 回呼ぶ。書いたあと読み直して人数とテンプレの数を確かめる。
  ログに出るのは教室名・教室 ID・人数だけ(UID・メール・トークンは出さない)。
- **SA の権限**: Firestore の読み取り(会社の教室・室長会員・教室データだけ読む)と、カスタムトークンの署名に使う秘密鍵(SA の JSON に入っている)。Firestore へ直接は書かない。
- **注意**: 毎月 15 日の在籍生徒数の記録には、この 30 人も数えられる(デモ教室を請求に含めるかは別に決める)。デモ室長アカウントの「最後のログイン」も更新される。
- **注意(`overwrite` で中身のある教室を置き換えるとき)**: 置き換わるのは教室データ(1 つの保存)だけ。教室データの外に残るもの
  (講習の提出 `lectureSubmissions`、保護者 QR のトークン、生徒授業台帳・操作ログなど)は消えず、**生徒 ID は `s001` から振り直すので、
  前の生徒の提出や QR が新しい同じ ID の生徒に付いて見える**。本番の室長が実データを入れ始めた教室では使わない(その前提でデモ室長の確認がある)。
- **見送り(この道具ではしない)**: 教室の休校曜日はテンプレの割り振りで見ない(授業は月〜金の 3〜5 限に置く。平日に休校曜日を設定した教室では、流したあと画面で確かめる)。

---

## 8. 開発用教室を作って台帳へ登録する(主セッション/オーナー + Claude・P-6)

**会社ごとに 1 つ作る**(オーナー決定 2026-12-14・2026-12-12 の「全社でひとつ」は取り消し・spec-multi-tenant §7-14)。
既存運営会社 `main` の開発用教室と同じく、その会社の開発者画面から開けて、確認リスト・先行機能・他教室バックアップの読み込みが使える。
教室はその会社の workspace の中に作るので、会社をまたいでデータが混ざることはない(判定は (会社キー, 教室 ID) の完全一致・spec §4-2)。

1. **教室を作る**: Actions →「Deploy Company Hosting」を `setup=add-demo-classrooms`・`classroom_names=開発用教室` で流す(§7-2・本番は `confirm` に会社キー)。
   ログに出た**教室 ID** を控える(デモ室長つき・中身は空)。
2. **台帳へ登録する**(Claude): `src/utils/developmentClassroomRegistry.ts` の `DEVELOPMENT_CLASSROOM_REGISTRY` に 1 行:
   `{ workspaceKey: '<会社キー>', classroomId: '<教室 ID>', kind: 'development', label: '<会社名>の開発用教室' },`
   → `npm --prefix functions run sync-shared` で生成物 `functions/src/generated/developmentClassroomRegistry.ts` も更新してコミット
   (パリティテスト `functions/src/developmentClassroomRegistry.parity.test.ts` が緑)。台帳のテスト
   (`src/utils/developmentClassroomRegistry.test.ts`)にその会社の行を足す。`kind: 'development'` は会社ごとに 1 件まで(テストが検出)。
3. **main マージ** → `functions/**` が変わるので「Deploy Cloud Functions」が自動で走る(緑を確認)。
   サーバー側(確認リストの結果の読み取り・他教室バックアップの読み込み・開発用教室限定の保存実験など)はこれで効く。
4. **会社のサイトを再配信する**: main へ入れても会社のサイトは自動で更新されない。Actions →「Deploy Company Hosting」を
   `setup=deploy-only`(会社キー・プロジェクトを指定)で流し、`https://komahyou-<会社キー>.web.app/version.json` が本番と同じ版になったのを確かめる。
   画面側(確認リストのパネル・先行機能)はこれで効く。
5. **確かめる**: 会社のサイトに開発者でログイン → 開発者画面の教室一覧に「開発用教室」が出る → 開くと確認リストが出る。

- 登録済み: `c002`(本番)= `UzeM5oUdGKRB4IuGrcTS`・`demo`(検証環境)= `8sn3WBVIGyfhsZLS6uZW`(2026-12-14)。
- `main` の判定結果は変わらない(パリティテスト・台帳テスト)。

---

- **注意**: 開発用教室の室長は、同じ会社の全教室のバックアップを開発用教室へ読み込める。開発用教室の室長を差し替えるときは、その人に会社の全教室を見せてよいかを確かめる(デモ用アカウントのままなら誰もログインできない)。

## 9. 初期データの取込(室長 + Claude・P-7)

1. 会社へ雛形 `docs/runbooks/company-onboarding-template.xlsx` を渡す(再生成: `node tools/build-company-onboarding-template.mjs`)。
   **1 教室 1 ファイル**。シート: マネージャー / 講師 / 生徒 / 通常授業テンプレ(任意) / 教室データ / 説明。列名は基本データ画面の
   取込と同一(`tools/build-company-onboarding-template.test.mjs` が同期を検査)。
2. **個人情報の受け渡し**: メール本文・通常添付で送らせない。**パスワード付き zip(パスワードは電話か別メール)** か、会社の共有ドライブの
   **期限付きリンク**。受け取ったファイルはスクラッチ領域に置き、リポジトリ・Issue・ログへ出さない(CLAUDE.md)。取込後は削除。
3. 各教室で 基本データ → 「取込」で雛形を読み込む → 通常授業テンプレ反映 → 保存。
4. 15 分ごとの自動バックアップが workspace 単位で出ることを読み取りで確認: Storage `workspace-auto-backups/<会社キー>/15min/`（旧形式は `{時点}.json` 1 本、
   教室別形式〔`docs/spec-save-restore.md` §10・設定 `WORKSPACE_AUTO_BACKUP_LAYOUT`〕は `{時点}/` の下に教室ごとの `.json.gz` と `index.json`）と
   Firestore `workspaces/<会社キー>/workspaceAutoBackupSummaries/`（要約の `layout`・`missingClassroomIds` が空）。

---

## 10. 仕上げ(Claude / オーナー)

- [ ] 外形監視: `tools/company-sites.json` に `monitor: true` で載せたので次回の Uptime Check が会社サイトも確認する(Actions 緑)。
- [ ] 請求: Actions の経路で作った会社は、請求先 = 会社名・請求先メール = 空・標準単価 = 300 で始まる。開発者画面 → 請求(`/billing`)→「この会社」タブで
  請求先と標準単価を直してから、会社名・請求先・標準単価が出る/「全社」タブに 2 社が並ぶことを確認する。
  2 社目の請求担当がオーナー以外になるときは、その人の developer 会員に `billingAllowed: true`(Firebase コンソール)。
- [ ] 確認リスト(開発用教室の確認リストパネル)を 2 社目のサイトで 1 周・「質問・要望」の通知先を確認(オーナー)。
- [ ] 会社へ URL・室長アカウント・QR の使い方(`docs/user-manual.md`)を渡す。ハードリロード(Ctrl+Shift+R)の案内。
- [ ] 保護者 QR・講習 QR・盤面の共有リンクが会社のサイトの住所で開くこと(未確認)。
- [ ] 台帳 `src/utils/developmentStatusLedger.ts` の行を更新。

### P-9 予行演習の記録(staging・架空の会社 `demo`)

| 日付 | 所要時間 | 詰まった箇所 → runbook の修正 |
|---|---|---|
| 2026-12-12(Actions run 48921610230・版 1.5.749) | 約 2 分・1 回で緑 | 詰まりなし。残り = オーナーが会社のサイト(`https://komahyou-demo-staging.web.app`)で開発者としてログインし教室を 2 つ追加すること(§7)。本番は社名が決まってから(本番のサービスアカウントに Firestore 書き込みと Hosting サイト作成の権限があるかは本番で初めて分かる) |

### 本番の導入の記録

| 日付 | 会社 | 結果 |
|---|---|---|
| 2026-12-13(Actions run 49058835587・版 1.5.751) | `c002`(会社名は仮の「仮会社」) | 約 2 分・1 回で緑。会社の文書・開発者 2 人(`main` から写した)・サイト `komahyou-c002`(`https://komahyou-c002.web.app`)。本番のサービスアカウントで会社とサイトを作れた。登録(§4)を載せた作業ブランチから流し、緑を見てから main へ入れた。残り = 教室の追加(§7)・会社名の確定・請求先と単価(§10) |

---

## ロールバック

- 手順 6 まででやめる: サイトを未公開のまま残せばよい(配信していなければ利用者はいない)。
- 手順 3 で作った workspace を消す: spec §7-15(二重確認・書き出しを先に)。Firebase コンソールで `workspaces/<会社キー>` 配下を
  削除(Claude は本番の削除をしない)。既存 `main` は一切触っていないので、アーチ側への影響はゼロ。
- リポジトリ側の登録(手順 4・8)は revert で戻せる(`main` のビルド出力は登録の有無で変わらない)。

---

## 請求許可者の第 2 段(メール固定の撤去・§2-A 影響 3 承認済み・別 push)

1. オーナーが `main` と 2 社目の**自分の会員文書**に `billingAllowed: true` を立てる(Firebase コンソール)。
   `--developers-from main` で作った会社の開発者は**写し元の値のまま**なので、`main` で立てる前に作った会社には 2 社目の会員文書にも立てる
   (メール固定が残っている間は請求画面が開けてしまい、立て忘れに気づけない。手順 3 の前に 2 社目の会員文書の値を目で見る)。
2. 請求画面(`/billing`)が両サイトで開けることを確認。
3. Claude が `firebase/firestore.rules` の `isBillingDeveloper` のメール 3 件と `src/utils/billing.ts` の `BILLING_ALLOWED_EMAILS` を
   **同じ push** で消す(rules は「Deploy Firestore rules」で反映)。`npm run test:rules` の「メール固定の developer はフラグ無しでも読める」を
   「読めない」に反転させる。
