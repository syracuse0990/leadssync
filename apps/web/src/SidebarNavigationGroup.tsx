import type { ReactNode } from 'react'
import { ChevronDown, LayoutGridPlus } from 'lucide-react'
import { useLocalState } from './ui'
import './sidebar-navigation.css'

interface Props {
  userId: string
  activeLabel: string
  children: ReactNode
}

export function SidebarNavigationGroup({ userId, activeLabel, children }: Props) {
  const [expanded, setExpanded] = useLocalState('leadssync.sidebar.workspace.expanded.' + userId, false)
  const label =
    (expanded ? 'Collapse' : 'Expand') +
    ' workspace navigation' +
    (activeLabel ? ', current page: ' + activeLabel : '')
  const current = !expanded && activeLabel
  return (
    <div className="workspace-group" data-sidebar-navigation-group>
      <button
        type="button"
        id="workspace-navigation-toggle"
        data-testid="workspace-navigation-toggle"
        className={'workspace-toggle' + (current ? ' selected' : '')}
        title={label}
        aria-label={label}
        aria-expanded={expanded}
        aria-controls="workspace-navigation-links"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="workspace-tile">
          <LayoutGridPlus size={20} />
        </span>
        <span className="workspace-caption">
          Workspace
          <small>{current || 'Tools, reports & settings'}</small>
        </span>
        <ChevronDown className="workspace-chevron" size={14} />
      </button>
      <div
        id="workspace-navigation-links"
        role="group"
        aria-label="Workspace navigation"
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="side-nav">{children}</div>
      </div>
    </div>
  )
}
