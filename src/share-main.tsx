import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BoardShareScreen } from './components/board-share/BoardShareScreen'
import { resolveBoardShareCanonicalPath } from './utils/installGuide'
import './App.css'

function extractShareToken() {
  const queryToken = new URLSearchParams(window.location.search).get('token')?.trim()
  if (queryToken) return queryToken

  const legacyQueryToken = new URLSearchParams(window.location.search).get('boardShare')?.trim()
  if (legacyQueryToken) return legacyQueryToken

  const hashMatch = window.location.hash.match(/^#\/?board-share\/([^/?#]+)/)
  if (hashMatch?.[1]) return decodeURIComponent(hashMatch[1]).trim()

  const pathMatch = window.location.pathname.match(/^\/board-share\/([^/]+)\/?$/)
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]).trim()

  return ''
}

const shareToken = extractShareToken()

// ホーム画面アイコンの範囲(manifest の scope /board-share/)の中へアドレスだけ付け替える(再読み込みしない)。
try {
  const canonicalPath = resolveBoardShareCanonicalPath(window.location.pathname, shareToken)
  if (canonicalPath) window.history.replaceState(window.history.state, '', canonicalPath)
} catch {
  // 付け替えられなくても共有ページは開く。
}

function ShareEntry() {
  const token = shareToken
  if (!token) {
    return <div className="board-share-shell"><div className="board-share-message">配布用URLが正しくありません。</div></div>
  }
  return <BoardShareScreen token={token} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ShareEntry />
  </StrictMode>,
)