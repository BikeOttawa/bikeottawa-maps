import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

// Back from OSM's sign-in in this window (see osmAuth.ts): only then is its code loaded.
try {
  if (sessionStorage.getItem('osm-auth-answer') !== null) import('./osmAuth').then((m) => m.resumeSignIn())
} catch {
  // No storage, no sign-in to finish.
}

// A new version of the site takes over as soon as its service worker is installed (vite.config.ts).
// A page not yet used reloads to it; one in use keeps going and gets it on its next load.
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let used = false
  const use = () => {
    used = true
  }
  for (const type of ['pointerdown', 'keydown', 'wheel'])
    window.addEventListener(type, use, { once: true, capture: true })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!used) window.location.reload()
  })
}

// A page open across a new version asks for its lazy parts in vain: they are gone from the server.
// Load the new version instead, the URL keeps the view; once a minute at most, should one be missing.
window.addEventListener('vite:preloadError', () => {
  try {
    const last = Number(sessionStorage.getItem('reloaded-for-update') ?? 0)
    if (Date.now() - last < 60_000) return
    sessionStorage.setItem('reloaded-for-update', String(Date.now()))
  } catch {
    return
  }
  window.location.reload()
})

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
