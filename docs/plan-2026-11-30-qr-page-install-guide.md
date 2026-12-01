# QR で開くページを「ホーム画面に追加」へ誘導する(2026-11-30・オーナー指示)

> 実装係向け: 作業ごとにテスト先行(superpowers:test-driven-development)。実装は dev-fix、レビューは regression-reviewer 1 人。

**目的**: 講師日程共有(配布用コマ表 `BoardShareScreen`)と保護者QR(`/p/{token}` `ParentPortalPage`)はスマホで開く前提。
初回に「ホーム画面に追加すると次から 1 タップ」の帯を出し、アイコンから開くとアプリ風の全画面になるようにする。
QR を読み直さなくてよくするのが狙い。

## 採った案と見送った案(オーナー選択 = 案 1)

| 案 | 内容 | 判断 |
|---|---|---|
| 1 | 案内の帯＋manifest(全画面・Android は追加ボタン)。Service Worker は入れない | **採用** |
| 2 | 案内の帯だけ(manifest なし) | 見送り(Android の 1 タップ追加が使えない) |
| 3 | Service Worker を復活させオフライン対応 | 見送り(廃止理由=更新が届かない事故を再び抱える。日程は常に最新が要る) |

## 守ること(anti-goal)

- **Service Worker を登録しない。** `src/main.tsx` 冒頭の「残存 SW の登録解除＋CacheStorage 掃除」は消さない・薄めない。
- 教室アプリ本体(`/`)には manifest を付けない(対象は 2 ページだけ)。
- 保護者ページの API・トークン検証・日程計算、共有ページのデータ・並びには触れない(見た目に帯が 1 つ増えるだけ)。
- `/p/{token}` の経路判定 `extractParentPortalToken` の「前後固定」は緩めない(下の末尾スラッシュは別関数で正規化する)。
- 機能フラグは付けない(公開ページは教室を知る前に描画される・帯は閉じられる・データに触れない)。

## 設計

### manifest(トークンごとのアイコン)

- ホーム画面のアイコンは URL の合言葉(トークン)を覚える必要がある。Firebase Hosting は静的なので、
  **manifest の URL にトークンを含め、`start_url: "."` の相対解決でトークン付き URL にする**。
  - `public/parent-portal.webmanifest` … name「保護者ページ」/ short_name「保護者ページ」
  - `public/board-share.webmanifest` … name「講師日程」/ short_name「講師日程」
  - 共通: `start_url: "."`, `scope` はそのページだけ(保護者 `/p/`・共有 `/board-share/`。教室アプリ本体・講習の提出 QR `/s/` は範囲の外・オーナー指示「メイン画面などは PWA にしたくない」), `display: "standalone"`, `lang: "ja"`, icons = `/pwa-192x192.png`, `/pwa-512x512.png`(絶対パス)、
    theme_color / background_color は各ページの色に合わせる。`id` は書かない(既定 = start_url → トークンごとに別アプリ。兄弟 2 人なら 2 アイコン)。
- `firebase.json` の rewrites(`**` より前)に追加:
  - `/p/*/manifest.webmanifest` → `/parent-portal.webmanifest`
  - `/board-share/*/manifest.webmanifest` → `/board-share.webmanifest`
  - `/board-share/**` → `/share.html`(index.html 経由だと共有ページの CSS が無く崩れるため)。
  - 共有 QR の `/share.html?token=…` は scope の外なので、share.html で開いたときだけ `history.replaceState` で `/board-share/{token}/` へ付け替える(`resolveBoardShareCanonicalPath`)。
  - `/board-share/**` と `/p/**` は既に no-store。静的 2 ファイルにも no-store ヘッダを付ける。
- ページ側は実行時に `<link rel="manifest" href="/p/{token}/manifest.webmanifest">`(共有は `/board-share/{encodeURIComponent(token)}/manifest.webmanifest`)を head に差し込む。
  アンマウント時に外す。
- 起動 URL は `/p/{token}/`・`/board-share/{token}/`(末尾スラッシュ付き)になる。
  - 共有: `main.tsx` の既存正規表現が末尾スラッシュを許すのでそのまま開く。
  - 保護者: `src/utils/parentPortalRoute.ts` に `resolveParentPortalLaunchRedirect(pathname)`(`/p/{token}/` ちょうどのときだけ `/p/{token}` を返す・他は null)を足し、
    `main.tsx` がトークン抽出の前に `history.replaceState` で付け替える(再読み込みしない)。`/p/{token}/extra` は従来どおり拾わない。

### 案内の帯

- 純関数 `src/utils/installGuide.ts`:
  - `detectInstallPlatform(userAgent, { maxTouchPoints })` → `'ios' | 'android' | 'other'`(iPadOS の Mac 偽装 = Macintosh かつ maxTouchPoints>1 は ios)
  - `resolveInstallGuideMode({ platform, isStandalone, dismissed, hasInstallPrompt })` →
    `'hidden'`(全画面で開いている/閉じた/スマホ・タブレット以外で追加ボタンも無い) / `'prompt-button'`(beforeinstallprompt を受け取った) /
    `'ios-steps'` / `'android-steps'`
  - `buildInstallManifestHref(kind, token)`、`installGuideDismissKey(kind)`(localStorage キー `install-guide-dismissed:{kind}`・トークンは入れない)
- フック `useInstallGuide(kind, token)`: manifest の差し込み、`beforeinstallprompt` の捕捉(preventDefault して保持)、`appinstalled` で隠す、
  standalone 判定(`matchMedia('(display-mode: standalone)')` / `navigator.standalone`)、閉じた記録(localStorage・try/catch)。
- 部品 `src/components/common/InstallGuideBanner.tsx`(画面下に固定・safe-area 対応・印刷時は出さない):
  - prompt-button: 「ホーム画面に追加すると、次から QR を読まずに開けます」＋［追加する］［閉じる］
  - ios-steps: 「① 共有ボタン(□に↑)を押す → ②『ホーム画面に追加』を選ぶ」＋［閉じる］
  - android-steps: 「① 右上のメニュー(︙)を押す → ②『ホーム画面に追加』を選ぶ」＋［閉じる］
  - 文言は内部語(PWA・インストール・manifest)を使わない。
- `ParentPortalPage` はトークンが有効で日程が出た状態のときだけ帯を出す(無効・失効の画面では出さない。開けない URL をホーム画面に置かせない)。
  `BoardShareScreen` も共有データを読めたときだけ出す。帯が共有ページのフッターや保護者ページの送信ボタンを隠さないこと。

## 懸案(オーナーへ報告済み/報告する)

- 保護者QRを再発行すると古いアイコンは開けなくなる(QR と同じ)。
- Android のアイコン作成では、Chrome がアイコンのもとになる URL(合言葉入り)を Google のサーバーへ送る(Chrome の仕組み)。
- アイコン名は全員同じ(兄弟 2 人なら同名が 2 つ。iPhone は追加時に名前を変えられる)。

## 作業

1. テスト(先に書いて落とす): `installGuide.test.ts`(機種判定・表示の決定・manifest の URL・閉じた記録のキー)、
   `parentPortalRoute.test.ts` へ起動 URL の正規化、manifest 2 ファイルと `firebase.json` rewrites(`**` より前・宛先ファイルが public に在る)と
   「src に `serviceWorker.register` が無い」を字面で固定するテスト。
2. 実装(上の設計)。
3. 仕様: `docs/spec-parent-portal.md` に §0-9、`docs/spec-schedule-pdf.md` に §O を足す(この計画の「設計」「守ること」「懸案」を写す)。
4. 確認リスト: `src/utils/verificationChecklist.ts` に 3 項目(iPhone で保護者QR / Android で保護者QR / 講師日程共有)を足し、
   版は v1.5.711 据え置き(確認中の版へ足すだけ・上げると書きかけの下書きが消える)。`CHANGELOG.md` の `## 未リリース` に 1 行。
5. `npm run lint` / `npx vitest run` / `npm run build`。build 後 `dist/` に webmanifest 2 つが出ること。
