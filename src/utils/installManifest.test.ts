import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// QR で開くページの「ホーム画面に追加」(docs/plan-2026-11-30-qr-page-install-guide.md・案 1)。
// manifest 2 つ・firebase.json の rewrites / headers・「Service Worker を登録しない」を字面で固定する。

const repoRoot = resolve(__dirname, '../..')
const publicDir = resolve(repoRoot, 'public')

type Manifest = {
  name?: string
  short_name?: string
  start_url?: string
  scope?: string
  display?: string
  lang?: string
  id?: string
  theme_color?: string
  background_color?: string
  icons?: Array<{ src: string; sizes: string; type?: string }>
}

type HostingEntry = {
  target?: string
  headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>
  rewrites: Array<{ source: string; destination?: string; function?: unknown }>
}

function readManifest(fileName: string): Manifest {
  return JSON.parse(readFileSync(resolve(publicDir, fileName), 'utf-8')) as Manifest
}

const MANIFESTS = [
  { fileName: 'parent-portal.webmanifest', name: '保護者ページ', rewriteSource: '/p/*/manifest.webmanifest', scope: '/p/', manifestUrl: 'https://example.test/p/TOKEN/manifest.webmanifest' },
  { fileName: 'board-share.webmanifest', name: '講師日程', rewriteSource: '/board-share/*/manifest.webmanifest', scope: '/board-share/', manifestUrl: 'https://example.test/board-share/TOKEN/manifest.webmanifest' },
] as const

describe.each(MANIFESTS)('public/$fileName', ({ fileName, name, scope, manifestUrl }) => {
  it('ファイルがあり JSON として読める', () => {
    expect(existsSync(resolve(publicDir, fileName))).toBe(true)
    expect(() => readManifest(fileName)).not.toThrow()
  })

  it('名前・全画面・日本語', () => {
    const manifest = readManifest(fileName)
    expect(manifest.name).toBe(name)
    expect(manifest.short_name).toBe(name)
    expect(manifest.display).toBe('standalone')
    expect(manifest.lang).toBe('ja')
    expect(manifest.theme_color).toMatch(/^#[0-9a-fA-F]{6}$/u)
    expect(manifest.background_color).toMatch(/^#[0-9a-fA-F]{6}$/u)
  })

  it('start_url は "."(manifest の URL からの相対でトークン付きの URL になる)・scope はそのページだけ・id は書かない(トークンごとに別アイコン)', () => {
    const manifest = readManifest(fileName)
    expect(manifest.start_url).toBe('.')
    expect(manifest.scope).toBe(scope)
    expect(manifest).not.toHaveProperty('id')
  })

  it('start_url を manifest の URL で解決した先が scope の中にある(範囲の外だとアイコンが効かない)', () => {
    const manifest = readManifest(fileName)
    const resolved = new URL(manifest.start_url ?? '', manifestUrl)
    const scopeUrl = new URL(manifest.scope ?? '', manifestUrl)
    expect(resolved.origin).toBe(scopeUrl.origin)
    expect(resolved.pathname.startsWith(scopeUrl.pathname)).toBe(true)
    expect(scopeUrl.pathname).not.toBe('/')
  })

  it('アイコンは絶対パスの 192 / 512 で、public に実在する', () => {
    const icons = readManifest(fileName).icons ?? []
    expect(icons.map((icon) => icon.src)).toEqual(['/pwa-192x192.png', '/pwa-512x512.png'])
    expect(icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512'])
    for (const icon of icons) expect(existsSync(resolve(publicDir, icon.src.slice(1))), icon.src).toBe(true)
  })
})

const hostingEntries = (() => {
  const raw = JSON.parse(readFileSync(resolve(repoRoot, 'firebase.json'), 'utf-8')) as { hosting: HostingEntry | HostingEntry[] }
  return Array.isArray(raw.hosting) ? raw.hosting : [raw.hosting]
})()

describe.each(hostingEntries.map((entry) => [entry.target ?? '(single)', entry] as const))('firebase.json hosting[%s] の manifest 配信', (_target, hosting) => {
  const indexOfSource = (source: string) => hosting.rewrites.findIndex((entry) => entry.source === source)
  const catchAllIndex = indexOfSource('**')

  it.each(MANIFESTS)('$rewriteSource は /$fileName へ rewrite され、catch-all(**) より前・宛先ファイルが public にある', ({ fileName, rewriteSource }) => {
    const index = indexOfSource(rewriteSource)
    expect(index).toBeGreaterThan(-1)
    expect(catchAllIndex).toBeGreaterThan(-1)
    expect(index).toBeLessThan(catchAllIndex)
    expect(hosting.rewrites[index]?.destination).toBe(`/${fileName}`)
    expect(existsSync(resolve(publicDir, fileName))).toBe(true)
  })

  // ホーム画面のアイコンから開く URL は /board-share/{token}/。index.html(main.tsx)では共有ページの CSS(App.css)が無く
  // 教室アプリ用の幅(min-width 1280px)が当たって崩れるので、QR と同じ share.html で開く。manifest の rewrite より後・** より前。
  it('/board-share/** は /share.html へ rewrite(manifest の rewrite より後・catch-all より前)', () => {
    const index = indexOfSource('/board-share/**')
    expect(index).toBeGreaterThan(-1)
    expect(hosting.rewrites[index]?.destination).toBe('/share.html')
    expect(index).toBeGreaterThan(indexOfSource('/board-share/*/manifest.webmanifest'))
    expect(index).toBeLessThan(catchAllIndex)
  })

  it.each(MANIFESTS)('/$fileName は no-store', ({ fileName }) => {
    const value = hosting.headers
      .find((entry) => entry.source === `/${fileName}`)?.headers
      .find((header) => header.key === 'Cache-Control')?.value
    expect(value).toContain('no-store')
  })
})

function listSourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const fullPath = join(dir, name)
    if (statSync(fullPath).isDirectory()) files.push(...listSourceFiles(fullPath))
    else if (/\.(ts|tsx|js|jsx|mjs)$/u.test(name) && !/\.test\.(ts|tsx)$/u.test(name)) files.push(fullPath)
  }
  return files
}

describe('Service Worker は登録しない(案 1・オフライン対応は見送り)', () => {
  it('src のどこにも serviceWorker.register が無い', () => {
    const offenders = listSourceFiles(resolve(repoRoot, 'src'))
      .filter((file) => /serviceWorker\s*\.\s*register\s*\(/u.test(readFileSync(file, 'utf-8')))
    expect(offenders).toEqual([])
  })

  it('main.tsx 冒頭の「残っている Service Worker の登録解除と CacheStorage の掃除」は残っている', () => {
    const mainSource = readFileSync(resolve(repoRoot, 'src/main.tsx'), 'utf-8')
    expect(mainSource).toContain('navigator.serviceWorker.getRegistrations()')
    expect(mainSource).toContain('registration.unregister()')
    expect(mainSource).toContain('caches.delete(key)')
  })

  it('教室アプリ本体(index.html)と share.html には manifest を書かない(ページが実行時に差し込む)', () => {
    for (const html of ['index.html', 'share.html']) {
      expect(readFileSync(resolve(repoRoot, html), 'utf-8'), html).not.toMatch(/rel=["']manifest["']/u)
    }
  })
})
