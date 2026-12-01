import { useCallback, useEffect, useState } from 'react'
import {
  buildInstallManifestHref,
  detectInstallPlatform,
  installGuideDismissKey,
  resolveInstallGuideMode,
  type InstallGuideKind,
  type InstallGuideMode,
} from '../../utils/installGuide'

// QR で開くページの「ホーム画面に追加」の帯(docs/plan-2026-11-30-qr-page-install-guide.md・案 1)。
// - manifest を head に差し込む(アンマウントで外す)。enabled=false(読み込み中・無効なトークン)のあいだは差し込まない
//   (開けない URL をホーム画面に置かせない)。
// - beforeinstallprompt は preventDefault して保持し、帯の「追加する」で出す。appinstalled で隠す。
// - ★Service Worker は登録しない(src/main.tsx 冒頭の登録解除・キャッシュ掃除はそのまま)。

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function readStandalone(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true
  } catch {
    // matchMedia が使えない環境は下の判定だけ。
  }
  return Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
}

function readDismissed(kind: InstallGuideKind): boolean {
  try {
    return window.localStorage.getItem(installGuideDismissKey(kind)) === '1'
  } catch {
    return false
  }
}

function writeDismissed(kind: InstallGuideKind) {
  try {
    window.localStorage.setItem(installGuideDismissKey(kind), '1')
  } catch {
    // localStorage が使えない(プライベートブラウズ等)ときは、この表示のあいだだけ閉じる。
  }
}

export function useInstallGuide(kind: InstallGuideKind, token: string, enabled: boolean) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(() => (typeof window === 'undefined' ? true : readDismissed(kind)))
  const [installed, setInstalled] = useState(false)
  const [isStandalone] = useState(readStandalone)

  useEffect(() => {
    if (!enabled || !token || typeof document === 'undefined') return
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = buildInstallManifestHref(kind, token)
    link.setAttribute('data-install-guide', kind)
    document.head.appendChild(link)
    return () => {
      link.remove()
    }
  }, [enabled, kind, token])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const handleInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  const platform = typeof navigator === 'undefined'
    ? 'other'
    : detectInstallPlatform(navigator.userAgent, { maxTouchPoints: navigator.maxTouchPoints })

  const mode: InstallGuideMode = !enabled || installed
    ? 'hidden'
    : resolveInstallGuideMode({ platform, isStandalone, dismissed, hasInstallPrompt: Boolean(installPrompt) })

  const dismiss = useCallback(() => {
    setDismissed(true)
    writeDismissed(kind)
  }, [kind])

  const promptInstall = useCallback(async () => {
    const event = installPrompt
    if (!event) return
    // beforeinstallprompt の prompt() は 1 回しか使えない。押したら手放す。
    setInstallPrompt(null)
    try {
      await event.prompt()
      const choice = await event.userChoice
      if (choice?.outcome === 'accepted') setInstalled(true)
    } catch {
      // 出せなかったときは何もしない(手順の帯に戻る)。
    }
  }, [installPrompt])

  return { mode, dismiss, promptInstall }
}
