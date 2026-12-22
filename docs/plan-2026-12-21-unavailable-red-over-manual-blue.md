# 計画: 出席不可（✖）のコマの赤を手入力の青より優先する（2026-12-21）

## 背景
- 日大前校の依頼「講師が日程表で ✖ にしている曜日に授業が入っていても、名前が赤になる所とならない所がある。必ず赤にしてほしい」。
- 調査結果: 赤の判定（`ScheduleBoardScreen.tsx` の `displayCells` が付ける `teacherUnavailableWarning`、生徒は `warningUnavailableHighlight`）は正しく動いている。
  ただし手入力（手置き・QR）の講師名・生徒名には `MANUAL_ORIGIN_CLASS`（`sa-manual-origin`）が付き、`App.css` で「文字色は青が勝つ」ため赤が見えない（spec-template-conflict-v2 §5・§9-9）。
- 本番 12/21 時点: 日大前で ✖ のコマに講師が入っている机 85 件中 83 件が青で隠れていた（今日以降で生徒ありは 9 件・すべて青）。
- オーナー決定（2026-12-21）: 案 1「✖ の赤を青より優先」。講師・生徒の両方。仕様は §5 に例外として追記済み。

## 方針
- 赤の条件は変えない。変えるのは「青字のクラスを付けるか」だけ。
- 純関数 `shouldShowManualOriginColor` を `placementOrigin.ts` に置き、`BoardGrid.tsx` の講師名・生徒名の 2 か所から呼ぶ（判定の分散を防ぐ）。
  - 有効（フラグ）かつ手入力のときだけ青。ただし ✖ の警告（講師＝`teacherUnavailableWarning`、生徒＝`warningUnavailableHighlight && warning`）が出ているときは青を付けない。
  - 「講師なし」の赤・メモの警告は従来どおり（青が勝つ）。範囲を広げない。
    - （2026-12-22 改定: 日大前校の追加依頼で「講師なし」の生徒名も赤が勝つように広げた。生徒名は赤の判定 hasNameWarning をそのまま青の抑止に渡す。正本は spec §5）
- CSS は触らない（コメントの「青が勝つ」に例外を一言足すだけ）。

## 作業
1. テスト先行: `placementOrigin.test.ts` に `shouldShowManualOriginColor` のテスト（✖ で青なし／✖ でない手入力は青／テンプレは青なし／フラグ OFF は青なし）。
   BoardGrid の配線は既存の source-scan 方式のテストがあればそれに倣って固定する。
2. 実装（上の方針どおり）。
3. 確認リストに 1 項目（盤面・講師と生徒）。版は据え置き（`introducedIn: 'v1.5.769'`）。
4. `CHANGELOG.md` の `## 未リリース` に 1 行。
5. lint / unit / build。盤面の表示を変えるので `tools/ui-patrol.mjs` も回す。
