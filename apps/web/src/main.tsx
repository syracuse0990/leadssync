import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { App } from './App'

const SharedTask = lazy(() => import('./sharing/SharedTask'))
const PublicReview = lazy(() => import('./dex/PublicReview'))
const review = /^\/s\/ui\/([0-9a-f]{64})\/?$/.exec(location.pathname)
const share = /^\/s\/([^/]+)\/?$/.exec(location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {share || review ? (
      <Suspense fallback={<div className="splash">Opening shared task…</div>}>
        {review ? <PublicReview token={review[1]} /> : <SharedTask token={share![1]} />}
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
