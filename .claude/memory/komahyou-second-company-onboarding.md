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
- ~~開発用教室は全社でひとつ~~ → **2026-12-14 オーナー決定で取り消し。開発用教室は会社ごとに 1 つ**(c002 は教室 ID `UzeM5oUdGKRB4IuGrcTS`・検証環境の demo は `8sn3WBVIGyfhsZLS6uZW`・台帳 `developmentClassroomRegistry` に登録・v1.5.754)。作り方は runbook §8(add-demo-classrooms で作る→台帳へ登録→main→Functions→会社のサイトを deploy-only)。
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

## 教室の追加(2026-12-13・v1.5.753)

- オーナー指示「デモ用アカウントも作って教室を 2 つ追加して。あとで差し替えられるように」。教室名は「スクールIE 船橋芝山校」「スクールIE 布佐校」。
- 道具 `tools/provision-classrooms.mjs`(既存の会社へデモ室長つきの教室を足す・main は拒否・作成のみ・同じ名前は飛ばす・UID/メール/パスワードは出力しない)。
  Actions「Deploy Company Hosting」の `setup=add-demo-classrooms`・`classroom_names`(半角カンマ区切り)・本番は `confirm`。
- デモ用アカウント: メールは `demo-<会社キー>-<16進8桁>@example.com`(実在しない宛先)、パスワードはランダムで誰も知らない。
  オーナーは開発者として教室を開けるので、デモ用アカウントでログインする必要はない。
- 室長が決まったら: 教室カードで名前・メールを書き換える(室長は再設定メールでパスワードを設定)か、「差し替え先 UID」で差し替える(前のアカウントは自動で消える)。runbook §7-2。
- 新しい教室の初期データは `src/utils/emptyClassroomPayload.ts` が正本で、道具は写し `tools/empty-classroom-payload.json` を使う(門番テストあり)。
- 先に検証環境の demo へ同じ名前で流して緑を確認してから本番へ流した。main へ入れてから main の ref で流す(作業ブランチで流すと未マージのコードが会社のサイトへ出る)。

## 2026-12-14(v1.5.754)

- オーナーが c002 の 2 教室を開発者で開いて保存できたと報告。自動バックアップは c002 でも 15 分ごとに出来ている(読み取りで確認)。
- 開発者画面の「Blaze 無料枠の目安」は全社で削除。
- 室長としてのテストログイン: 教室カードで室長メールをオーナーが受け取れる別アドレス(Gmail の +別名 など)へ書き換え→ログイン画面の再設定メールでパスワードを決める。
- Claude が書き込んでよい教室は今も main の開発用教室だけ(c002 の開発用教室を書き込み可にするかは未決定)。

## デモデータの投入(2026-12-14・v1.5.755)

- オーナー指示「2 教室に 生徒1…・講師1… で生徒 30 人・講師 15 人、テンプレも適当に作って今週から保存」。
- 道具 `tools/seed-demo-classroom.mjs`(データ作りは `src/utils/demoClassroomSeed.ts`・アプリのテンプレ保存の関数を呼ぶ)。Actions「Deploy Company Hosting」の `setup=seed-demo-data`(入力 `classroom_names`・`dry_run`・`overwrite`・本番は `confirm`)。
- 書き方: SA の鍵でデモ室長のカスタムトークンを作ってサインイン → アプリと同じ保存の関数 `saveClassroomSnapshot` を 1 回呼ぶ(Firestore へ直接書かない・版数照合つき)。
- 止まる条件: main/室長がデモ用でない(会員文書と Auth の両方を見る)/生徒か講師が 3 人以上で overwrite なし/本番で confirm 違い。全教室の点検が通ってから書く。
- 流し方の順: 検証環境 demo → main へマージ → 本番を dry_run=true → 本番。本番は必ず main の ref で流す。
- 12/15 の在籍生徒数の記録にデモの 30 人 × 2 教室が入る(請求から外すかはオーナー判断待ち)。
- テンプレ保存の写しが盤面(ScheduleBoardScreen の buildTemplateDiffSavePlan)と道具の 2 つになった(配線テストが見張る)。中期的には純関数へ切り出して両方から呼ぶのが望ましい。
