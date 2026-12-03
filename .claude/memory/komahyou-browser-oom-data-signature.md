---
name: komahyou-browser-oom-data-signature
description: ブラウザの Out of Memory 報告(2026-12-03)・原因は未保存判定の署名が教室データ全体の JSON 文字列だったこと・v1.5.741 で短い要約に置き換え・メモリの測り方
metadata:
  node_type: memory
  type: project
---

2026-12-03、利用者から「最近メモリを食いすぎてブラウザが Out of Memory の画面になる」と報告(LINE の写真)。

**原因(計測で確定)**: 未保存判定の署名(`dataSignature`・`cleanSignature`・`boardStateSignaturePart`)が、教室データ全体を
`JSON.stringify` した文字列そのものだった。日大前校の形(JSON 約 9MB)で 1 本 15〜17MB、useMemo / useState / ref と古い描画の
クロージャに常時 7 本残り、常駐ヒープ 155MB のうち 114MB。盤面を変える・週を送るたびに作り直して約 90MB のごみ、週送りを続けると
GC が走るまで 1GB 超。データが増えるほど悪化する(年末に向けて増えた)。

**修正(v1.5.741)**: 署名を `長さ.53bit ハッシュ×2` の短い要約にした(`src/utils/dataSignatureDigest.ts`・比較にしか使わない・INV-02 の
等価関係は不変)。講師日程共有の公開署名も同じ。計測: 常駐 155→42MB、週送りの山 約 1,000→150MB、生徒日程表タブを開いた後 265→77MB。

**Why:** 署名は「等しいか」しか見ないのに全文を持っていた。**How to apply:** 比較用の署名・キャッシュの鍵に教室データ全体の文字列を
持たせない(要約にする)。App.tsx に `JSON.stringify` で全文の署名を戻さない(配線テストが見張る)。

**残っていること**: stringify 自体は盤面を変えるたびに走る(1 回 15MB のごみ・約 160ms＋要約 40ms)。週ごとのキャッシュで減らせるが、
配列をその場で書き換える所があると判定が壊れるので今回は見送り。落ちた PC でそのとき何をしていたかは未確認(本番の操作痕跡の読み取りは
この環境の権限で止められた)。再発したら、教室・操作・PC のメモリ量を聞く。

**測り方**: `node tools/ui-patrol.mjs --out <スクラッチ> --prepare-only` で伏せ字の種データを作り、`tools/ui-patrol/devServer.mjs`・
`driver.mjs` の `launchPatrolBrowser`・`seedAndOpen` で開いて、CDP の `HeapProfiler.collectGarbage` → `Runtime.getHeapUsage`(常駐)と
60ms おきの `Runtime.getHeapUsage`(山)を読む。内訳は `HeapProfiler.takeHeapSnapshot` を落として種類別・大きな文字列の持ち主を集計する。
`performance.memory` は丸められるので使わない。既存の `?memlog=1`(src/utils/memoryDiagnostics.ts)は本番の実機で増え方を見る用。
