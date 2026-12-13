---
name: komahyou-second-company-onboarding
description: "2 社目の受け入れ(2026-12-12・v1.5.750)・検証環境に架空の会社 demo(仮社名)を作成済み・会社の作成〜配信は Actions「Deploy Company Hosting」1 回(setup=create-company-and-deploy)・開発者は main から写す・開発用教室は全社でひとつ(オーナー決定)・本番は社名と会社キーが決まってから"
metadata:
  node_type: memory
  type: project
  modified: 2026-12-12T03:20:00.000Z
---

2 社目の受け入れの現在地と、オーナーが 2026-12-12 に決めたこと。正本は `docs/runbooks/company-onboarding.md`(手順)・
`docs/spec-multi-tenant.md` §6-2/§7-14/§12(仕様)・`docs/plan-2026-12-12-second-company-staging-rehearsal.md`(今回の計画)。
現在地は必ず `src/utils/developmentStatusLedger.ts` の `second-company-onboarding` 行で確かめる。

## 本番の会社(2026-12-13)

- オーナー指示で、会社キー `c002`・会社名「仮会社」(社名は後から決める)の会社を本番に作った(v1.5.752・run 49058835587・約 2 分・1 回で緑)。
  サイトは `https://komahyou-c002.web.app`。`main` の開発者 2 人を写した。本番のサービスアカウントで会社の文書も Hosting サイトも作れた。
- 残り: オーナーがそのサイトで教室を 2 つ追加(確認リスト co-1)。会社名が決まったら `src/company/profiles/c002.ts` の `displayName` と
  会社の文書 `workspaces/c002` の `companyName` を直す(後者は本番への書き込みなのでオーナーの許可を得てから)。請求先と標準単価は請求画面で入れる。
- 下の「本番の会社は社名が決まるまで作らない」は 12/13 にオーナーが改めた(会社キーを先に決めて作る)。

## オーナーの決定(2026-12-12)

- **本番の会社は、社名が決まるまで作らない。** 会社キーはサイトの住所と保存場所の名前になり、後から変えられないため。
  今は検証環境の架空の会社 `demo`(会社名「仮社名」)だけ。
- **新しい会社の開発者は、今の会社(`main`)の開発者と同じ人。** 公開リポジトリなので、メールや UID をワークフローの入力欄・ログに出さない。
  → `tools/provision-workspace.mjs --developers-from main`(写すのは表示名・メール・請求フラグだけ。請求フラグは写し元の値)。
- **教室はオーナーが新しい会社のサイトの開発者画面で作る。** 教室ごとに室長の名前とメールが要る。
- **開発用教室は全社でひとつ**(`main` の開発用教室)。新しい会社には登録しない(先行機能と確認リストは出ない)。
  他社の教室データを開発用教室へ写す道は作らない(会社の壁)。旧決定「会社ごとに 1 教室」(2026-09-18)は取り消し。
  会社専用の検証用教室が要るときだけ台帳へ 1 行足す。

## できあがった流れ

1. リポジトリ側の登録(プロファイル・`tools/company-sites.json`・`.firebaserc`・`firebase.json`)。検証環境だけの会社は staging のサイトだけ書く。
2. Actions「Deploy Company Hosting」を `setup=create-company-and-deploy` で 1 回。会社の文書 → 開発者を写す → Hosting サイトを作る →
   配信 → ライブ検証 まで行う。本番は `confirm=<会社キー>` と `company_name` が要る。会社ごとの secret は要らない(既存の設定から作る)。
3. 2 回目以降の配信は `setup=deploy-only`。**main へ入れても会社のサイトは自動では更新されない**(手動で流す)。

## 知っておくこと

- このクラウド環境から `gh api -X POST …/actions/workflows/<id>/dispatches` でワークフローを起動できる(入力は `-f 'inputs[名前]=値'`)。
  既存のワークフローは作業ブランチを `ref` にして起動できるので、main へ入れる前に検証環境で試せる。新しいワークフローファイルは
  main に入るまで起動できない(だから会社の作成は既存のワークフローの入力 `setup` に入れた)。
- 検証環境の予行(2026-12-12): 約 2 分・1 回で緑。検証環境のサービスアカウントは Firestore への書き込みと Hosting サイトの作成ができた。
  **本番のサービスアカウントで同じことができるかは未確認**(本番で初めて分かる。サイトを作れなければコンソールで作って `deploy-only`)。
- `firebase.json` の hosting は会社ごとに 1 要素。`--only hosting` だけで流すと、target の無いプロジェクトで止まる。必ず `hosting:<会社キー>` と書く
  (`npm run emulators:firebase` を `hosting:main` に直した)。
- 会社のサイトでまだ確かめていないもの: 保護者 QR・講習 QR・盤面の共有リンク。`parentPortalApi` の CORS の許可は main の 2 サイトだけ
  (同じサイトからの呼び出しなので通る見込みだが未確認)。
- 途中で失敗して会社の文書だけ残ると、流し直しは「既に存在」で止まる。検証環境はコンソールで消す。本番の削除は Claude は行わない。
