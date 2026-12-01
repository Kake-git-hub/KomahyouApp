// QR で開くページ(保護者QR `/p/{token}`・講師日程共有)を「ホーム画面に追加」へ誘導する帯の純関数
// (docs/plan-2026-11-30-qr-page-install-guide.md・spec-parent-portal §0-9・spec-schedule-pdf §O)。
//
// ★Service Worker は使わない(案 1)。manifest をトークン入りの URL で差し込み、start_url "." の相対解決で
//   ホーム画面のアイコンがトークン付きの URL を覚えるようにする。教室アプリ本体(/)には manifest を付けない。
// ★文言に内部語(PWA・インストール・manifest)を使わない(テストで固定)。

export type InstallGuideKind = 'parent-portal' | 'board-share'
export type InstallPlatform = 'ios' | 'android' | 'other'
export type InstallGuideMode = 'hidden' | 'prompt-button' | 'ios-steps' | 'android-steps'

/**
 * 端末の種類。iPadOS 13 以降の Safari は Mac を名乗るので、Macintosh かつタッチ点が 2 以上なら iPad(ios)とみなす。
 */
export function detectInstallPlatform(userAgent: string, options: { maxTouchPoints?: number }): InstallPlatform {
  const ua = typeof userAgent === 'string' ? userAgent : ''
  if (/iPhone|iPad|iPod/u.test(ua)) return 'ios'
  if (/Macintosh/u.test(ua) && (options?.maxTouchPoints ?? 0) > 1) return 'ios'
  if (/Android/u.test(ua)) return 'android'
  return 'other'
}

/**
 * 帯の出し方。全画面(ホーム画面のアイコン)で開いている・一度閉じたときは出さない。
 * ブラウザが追加ボタンを用意した(beforeinstallprompt を受け取った)ときはボタン、無ければ機種ごとの手順。
 * スマホ・タブレット以外で追加ボタンも無いときは出さない。
 */
export function resolveInstallGuideMode(input: {
  platform: InstallPlatform
  isStandalone: boolean
  dismissed: boolean
  hasInstallPrompt: boolean
}): InstallGuideMode {
  if (input.isStandalone || input.dismissed) return 'hidden'
  if (input.hasInstallPrompt) return 'prompt-button'
  if (input.platform === 'ios') return 'ios-steps'
  if (input.platform === 'android') return 'android-steps'
  return 'hidden'
}

/**
 * ページが head に差し込む manifest の URL。firebase.json の rewrites が静的な
 * public/parent-portal.webmanifest・public/board-share.webmanifest へ回す。
 * start_url "." がこの URL からの相対で `/p/{token}/`・`/board-share/{token}/` になる。
 */
export function buildInstallManifestHref(kind: InstallGuideKind, token: string): string {
  if (kind === 'parent-portal') return `/p/${token}/manifest.webmanifest`
  return `/board-share/${encodeURIComponent(token)}/manifest.webmanifest`
}

/**
 * 共有 QR の URL は `/share.html?token=…` で、ホーム画面アイコンの範囲(scope `/board-share/`)の外。
 * share.html で開いたときだけ、アドレスを範囲の中の `/board-share/{token}/` へ付け替える(history.replaceState・再読み込みなし)。
 * 本番は `/board-share/**` が share.html へ rewrite 済みなので、付け替え後に再読み込みしても同じページが開く。
 * それ以外(/board-share/...・/・開発サーバーのハッシュ経路など)は null。
 */
export function resolveBoardShareCanonicalPath(pathname: string, token: string): string | null {
  if (pathname !== '/share.html' || !token) return null
  return `/board-share/${encodeURIComponent(token)}/`
}

/** 「閉じた」を覚える localStorage のキー。ページの種類ごと(トークンは入れない)。 */
export function installGuideDismissKey(kind: InstallGuideKind): string {
  return `install-guide-dismissed:${kind}`
}

export const INSTALL_GUIDE_MESSAGES: Readonly<Record<Exclude<InstallGuideMode, 'hidden'>, string>> = {
  'prompt-button': 'ホーム画面に追加すると、次から QR を読まずに開けます',
  'ios-steps': '① 共有ボタン(□に↑)を押す → ②「ホーム画面に追加」を選ぶ',
  'android-steps': '① 右上のメニュー(︙)を押す → ②「ホーム画面に追加」を選ぶ',
}

export const INSTALL_GUIDE_ADD_LABEL = '追加する'
export const INSTALL_GUIDE_CLOSE_LABEL = '閉じる'
/** 手順の帯の頭に添える一言(ボタンの帯と同じ狙いを伝える)。 */
export const INSTALL_GUIDE_STEPS_LEAD = 'ホーム画面に追加すると、次から QR を読まずに開けます'
