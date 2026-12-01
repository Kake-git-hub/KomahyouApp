// @vitest-environment jsdom
// useInstallGuide の動き(manifest の差し込み/外し・beforeinstallprompt・appinstalled・閉じる記録)。
// @testing-library は無いので react-dom/client の createRoot と act で描画する。
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useInstallGuide } from './useInstallGuide'
import type { InstallGuideKind } from '../../utils/installGuide'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Api = ReturnType<typeof useInstallGuide>
const holder: { api: Api | null } = { api: null }
let root: Root | null = null
let container: HTMLDivElement | null = null

function Probe(props: { kind: InstallGuideKind; token: string; enabled: boolean }) {
  const value = useInstallGuide(props.kind, props.token, props.enabled)
  useEffect(() => {
    holder.api = value
  })
  return null
}

function mount(props: { kind?: InstallGuideKind; token?: string; enabled: boolean }) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(<Probe kind={props.kind ?? 'parent-portal'} token={props.token ?? 'tok1'} enabled={props.enabled} />)
  })
}

const cur = () => holder.api as Api
const manifestLinks = () => Array.from(document.head.querySelectorAll('link[rel="manifest"]'))

function setUserAgent(value: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value, configurable: true })
}

const DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

beforeEach(() => {
  setUserAgent(DESKTOP_UA)
  window.localStorage.clear()
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.restoreAllMocks()
  document.head.innerHTML = ''
})

describe('useInstallGuide', () => {
  it('enabled=false では manifest を差し込まない', () => {
    mount({ enabled: false })
    expect(manifestLinks()).toHaveLength(0)
    expect(cur().mode).toBe('hidden')
  })

  it('enabled=true で差し込み、href が正しく、アンマウントで外れる', () => {
    mount({ enabled: true, kind: 'board-share', token: 'a b' })
    expect(manifestLinks()).toHaveLength(1)
    expect(manifestLinks()[0]!.getAttribute('href')).toBe('/board-share/a%20b/manifest.webmanifest')
    act(() => root!.unmount())
    expect(manifestLinks()).toHaveLength(0)
    root = createRoot(container!)
  })

  it('beforeinstallprompt で prompt-button・appinstalled で hidden', () => {
    mount({ enabled: true })
    const event = new Event('beforeinstallprompt', { cancelable: true })
    act(() => {
      window.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(cur().mode).toBe('prompt-button')
    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(cur().mode).toBe('hidden')
  })

  it('dismiss で hidden になり localStorage に記録する', () => {
    mount({ enabled: true })
    act(() => {
      window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }))
    })
    expect(cur().mode).toBe('prompt-button')
    act(() => cur().dismiss())
    expect(cur().mode).toBe('hidden')
    expect(window.localStorage.getItem('install-guide-dismissed:parent-portal')).toBe('1')
  })

  it('localStorage が例外を投げても落ちず、閉じられる', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    mount({ enabled: true })
    act(() => {
      window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }))
    })
    expect(cur().mode).toBe('prompt-button')
    expect(() => act(() => cur().dismiss())).not.toThrow()
    expect(cur().mode).toBe('hidden')
  })
})
