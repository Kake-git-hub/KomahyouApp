// 「ホーム画面に追加」の帯(docs/plan-2026-11-30-qr-page-install-guide.md)。
// 描画は react-dom/server の静的レンダリングで、ページへの配線(日程・共有データが出たときだけ・下を隠さない)は字面で固定する
// (描画テスト環境が無いのでソース走査・作法は BusyOverlay.test.tsx と同じ)。

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { InstallGuideBanner } from './InstallGuideBanner'

const noop = () => {}
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('InstallGuideBanner', () => {
  it('hidden なら何も描画しない', () => {
    expect(renderToStaticMarkup(<InstallGuideBanner mode="hidden" placement="fixed" onAdd={noop} onDismiss={noop} />)).toBe('')
  })

  it('prompt-button は「追加する」と「閉じる」', () => {
    const html = renderToStaticMarkup(<InstallGuideBanner mode="prompt-button" placement="fixed" onAdd={noop} onDismiss={noop} />)
    expect(html).toContain('ホーム画面に追加すると、次から QR を読まずに開けます')
    expect(html).toContain('>追加する<')
    expect(html).toContain('>閉じる<')
    expect(html).toContain('install-guide-banner-fixed')
  })

  it('ios-steps / android-steps は手順と「閉じる」だけ(「追加する」は出さない)', () => {
    const ios = renderToStaticMarkup(<InstallGuideBanner mode="ios-steps" placement="inline" onAdd={noop} onDismiss={noop} />)
    expect(ios).toContain('共有ボタン(□に↑)')
    expect(ios).toContain('>閉じる<')
    expect(ios).not.toContain('>追加する<')
    expect(ios).toContain('install-guide-banner-inline')
    const android = renderToStaticMarkup(<InstallGuideBanner mode="android-steps" placement="inline" onAdd={noop} onDismiss={noop} />)
    expect(android).toContain('右上のメニュー(︙)')
    expect(android).not.toContain('>追加する<')
  })

  it('印刷時は出さない・画面の下に固定するときは safe-area を足す・送信の画面(z-index 50)より下', () => {
    const html = renderToStaticMarkup(<InstallGuideBanner mode="ios-steps" placement="fixed" onAdd={noop} onDismiss={noop} />)
    expect(html).toMatch(/@media print \{ \.install-guide-banner \{ display: none !important; \} \}/u)
    expect(html).toContain('env(safe-area-inset-bottom')
    expect(html).toMatch(/install-guide-banner-fixed \{[^}]*z-index: 40;/u)
  })
})

describe('ページへの配線', () => {
  const parentPortal = read('../parent-portal/ParentPortalPage.tsx')
  const boardShare = read('../board-share/BoardShareScreen.tsx')
  const main = read('../../main.tsx')

  it('保護者ページは日程が出た状態(ready)のときだけ帯と manifest を出し、帯が出ているあいだは下に余白を足す', () => {
    expect(parentPortal).toContain("useInstallGuide('parent-portal', token, loadState.status === 'ready')")
    expect(parentPortal).toContain('placement="fixed"')
    expect(parentPortal).toContain("pp-has-install-guide")
    expect(parentPortal).toMatch(/\.pp-container\.pp-has-install-guide \{ padding-bottom: calc\(\d+px/u)
  })

  it('講師日程共有は共有データを読めたときだけ帯と manifest を出し、フッターの上の段に並べる(重ねない)', () => {
    expect(boardShare).toContain("useInstallGuide('board-share', token, payload !== null && !message)")
    expect(boardShare).toContain('placement="inline"')
    expect(boardShare.indexOf('<InstallGuideBanner')).toBeGreaterThan(boardShare.indexOf('</main>'))
    expect(boardShare.indexOf('<InstallGuideBanner')).toBeLessThan(boardShare.indexOf('<footer className="board-share-footer">'))
  })

  it('main.tsx はトークン抽出の前に /p/{token}/ を /p/{token} へ付け替える(再読み込みしない)', () => {
    const redirectIndex = main.indexOf('resolveParentPortalLaunchRedirect(window.location.pathname)')
    expect(redirectIndex).toBeGreaterThan(-1)
    expect(redirectIndex).toBeLessThan(main.indexOf('const parentPortalToken = extractParentPortalToken('))
    expect(main).toContain('window.history.replaceState(')
  })
})

describe('share-main.tsx の配線', () => {
  it('トークン抽出のあと描画の前に、resolveBoardShareCanonicalPath で replaceState する(try/catch)', () => {
    const source = read('../../share-main.tsx')
    expect(source).toContain('resolveBoardShareCanonicalPath')
    expect(source).toContain('history.replaceState')
    expect(source.indexOf('resolveBoardShareCanonicalPath(')).toBeLessThan(source.indexOf('createRoot('))
    expect(source).toMatch(/try\s*\{[\s\S]*replaceState[\s\S]*\}\s*catch/u)
  })
})
