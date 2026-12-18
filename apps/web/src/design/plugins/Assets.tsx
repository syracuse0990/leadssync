import { lazy, Suspense } from 'react'
import type { PluginProps } from './context'
import { Photos, Lorem } from './assets/Content'
import Background from './assets/Background'
import { Illustrations, Mockups } from './assets/Artwork'
import './assets/panel.css'

const Icons = lazy(() => import('./assets/Icons'))

export default function Assets(props: PluginProps) {
  const Panel = {
    icons: Icons,
    lorem: Lorem,
    photos: Photos,
    background: Background,
    illustrations: Illustrations,
    mockups: Mockups,
  }[props.tool]
  return (
    <div className="dsa">
      <Suspense fallback={<p role="status">Loading icons…</p>}>{Panel && <Panel {...props} />}</Suspense>
    </div>
  )
}
