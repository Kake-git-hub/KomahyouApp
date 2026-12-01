import { describe, expect, it } from 'vitest'
import {
  INSTALL_GUIDE_MESSAGES,
  buildInstallManifestHref,
  detectInstallPlatform,
  installGuideDismissKey,
  resolveBoardShareCanonicalPath,
  resolveInstallGuideMode,
} from './installGuide'

// QR で開くページ(保護者QR・講師日程共有)を「ホーム画面に追加」へ誘導する帯(docs/plan-2026-11-30-qr-page-install-guide.md)。
// Service Worker は使わない(案 1)。ここでは純関数だけを固定する。

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  ipadLegacy: 'Mozilla/5.0 (iPad; CPU OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
  // iPadOS 13 以降の Safari は Mac を名乗る(タッチ点の数で見分ける)。
  ipadOsDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
}

describe('detectInstallPlatform', () => {
  it('iPhone / iPad は ios', () => {
    expect(detectInstallPlatform(UA.iphone, { maxTouchPoints: 5 })).toBe('ios')
    expect(detectInstallPlatform(UA.ipadLegacy, { maxTouchPoints: 5 })).toBe('ios')
  })

  it('Mac を名乗る iPadOS(タッチ点が 2 以上)は ios、本物の Mac(タッチ点 0)は other', () => {
    expect(detectInstallPlatform(UA.ipadOsDesktopMode, { maxTouchPoints: 5 })).toBe('ios')
    expect(detectInstallPlatform(UA.mac, { maxTouchPoints: 0 })).toBe('other')
    expect(detectInstallPlatform(UA.mac, { maxTouchPoints: 1 })).toBe('other')
  })

  it('Android は android、Windows などは other', () => {
    expect(detectInstallPlatform(UA.android, { maxTouchPoints: 5 })).toBe('android')
    expect(detectInstallPlatform(UA.windows, { maxTouchPoints: 0 })).toBe('other')
  })

  it('空・未定義の userAgent は other(落ちない)', () => {
    expect(detectInstallPlatform('', { maxTouchPoints: 0 })).toBe('other')
    expect(detectInstallPlatform(undefined as unknown as string, {})).toBe('other')
  })
})

describe('resolveInstallGuideMode', () => {
  const base = { platform: 'ios' as const, isStandalone: false, dismissed: false, hasInstallPrompt: false }

  it('ホーム画面のアイコンから開いている(全画面)なら出さない', () => {
    expect(resolveInstallGuideMode({ ...base, isStandalone: true })).toBe('hidden')
    expect(resolveInstallGuideMode({ ...base, platform: 'android', isStandalone: true, hasInstallPrompt: true })).toBe('hidden')
  })

  it('一度閉じたら出さない', () => {
    expect(resolveInstallGuideMode({ ...base, dismissed: true })).toBe('hidden')
    expect(resolveInstallGuideMode({ ...base, platform: 'android', dismissed: true, hasInstallPrompt: true })).toBe('hidden')
  })

  it('ブラウザが追加ボタンを用意した(beforeinstallprompt)ときは「追加する」ボタン', () => {
    expect(resolveInstallGuideMode({ ...base, platform: 'android', hasInstallPrompt: true })).toBe('prompt-button')
    expect(resolveInstallGuideMode({ ...base, platform: 'other', hasInstallPrompt: true })).toBe('prompt-button')
  })

  it('追加ボタンが無いときは機種ごとの手順。スマホ・タブレット以外は出さない', () => {
    expect(resolveInstallGuideMode(base)).toBe('ios-steps')
    expect(resolveInstallGuideMode({ ...base, platform: 'android' })).toBe('android-steps')
    expect(resolveInstallGuideMode({ ...base, platform: 'other' })).toBe('hidden')
  })
})

describe('buildInstallManifestHref', () => {
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz01_-45'

  it('保護者ページは /p/{token}/manifest.webmanifest(start_url "." でトークン付きの起動 URL になる)', () => {
    expect(buildInstallManifestHref('parent-portal', token)).toBe(`/p/${token}/manifest.webmanifest`)
  })

  it('講師日程共有は /board-share/{token}/manifest.webmanifest(トークンは URL エンコード)', () => {
    expect(buildInstallManifestHref('board-share', 'abc123')).toBe('/board-share/abc123/manifest.webmanifest')
    expect(buildInstallManifestHref('board-share', 'a/b c')).toBe('/board-share/a%2Fb%20c/manifest.webmanifest')
  })
})

describe('installGuideDismissKey', () => {
  it('ページの種類ごと・トークンは含めない', () => {
    expect(installGuideDismissKey('parent-portal')).toBe('install-guide-dismissed:parent-portal')
    expect(installGuideDismissKey('board-share')).toBe('install-guide-dismissed:board-share')
  })
})

describe('INSTALL_GUIDE_MESSAGES', () => {
  it('3 つの出し方それぞれに文がある', () => {
    expect(INSTALL_GUIDE_MESSAGES['prompt-button']).toContain('ホーム画面に追加')
    expect(INSTALL_GUIDE_MESSAGES['ios-steps']).toContain('ホーム画面に追加')
    expect(INSTALL_GUIDE_MESSAGES['android-steps']).toContain('ホーム画面に追加')
  })

  it('内部語(PWA・インストール・manifest)を使わない', () => {
    for (const text of Object.values(INSTALL_GUIDE_MESSAGES)) {
      expect(text).not.toMatch(/PWA|インストール|manifest|マニフェスト/iu)
    }
  })
})

describe('resolveBoardShareCanonicalPath(共有 QR の /share.html?token=… をアイコンの範囲 /board-share/ の中へ付け替える)', () => {
  it('/share.html ちょうどで token があるときだけ /board-share/{token}/ を返す', () => {
    expect(resolveBoardShareCanonicalPath('/share.html', 'abc123')).toBe('/board-share/abc123/')
  })

  it('token は encodeURIComponent する', () => {
    expect(resolveBoardShareCanonicalPath('/share.html', 'a b/c')).toBe('/board-share/a%20b%2Fc/')
  })

  it('token が空なら null', () => {
    expect(resolveBoardShareCanonicalPath('/share.html', '')).toBeNull()
  })

  it('他の経路(/board-share/...・/・/share.html/x・開発サーバー)は null', () => {
    expect(resolveBoardShareCanonicalPath('/board-share/abc/', 'abc')).toBeNull()
    expect(resolveBoardShareCanonicalPath('/', 'abc')).toBeNull()
    expect(resolveBoardShareCanonicalPath('/index.html', 'abc')).toBeNull()
    expect(resolveBoardShareCanonicalPath('/share.html/x', 'abc')).toBeNull()
  })
})
