import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { App } from './App'

const SharedTask = lazy(() => import('./sharing/SharedTask'))
const share = /^\/s\/([^/]+)\/?$/.exec(location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {share ? (
      <Suspense fallback={<div className="splash">Opening shared task…</div>}>
        <SharedTask token={share[1]} />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
