import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  Circle,
  Component,
  Copy,
  Diamond,
  Ellipsis,
  Eye,
  EyeOff,
  File,
  Frame,
  Group,
  Image,
  Layers3,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  Plus,
  Scan,
  Search,
  Square,
  Trash2,
  Type,
} from 'lucide-react'
import { Modal, Popover } from '../ui'
import {
  center,
  children,
  container,
  duplicate,
  inside,
  locked,
  move,
  orderBy,
  sheet,
  uid,
} from './scene'
import type { Apply, Layer, Scene, Sheet } from './types'
import './layers.css'

interface Props {
  scene: Scene
  page: string
  ids: string[]
  apply: Apply
  select: (ids: string[]) => void
  goPage: (id: string) => void
  instance: (source: Layer) => void
  focus: (ids: string[]) => void
}

const icons = {
  frame: Frame,
  group: Group,
  rect: Square,
  ellipse: Circle,
  text: Type,
  image: Image,
  line: Minus,
  arrow: ArrowUpRight,
}

function Rename({
  value,
  label,
  finish,
}: {
  value: string
  label: string
  finish: (name: string) => void
}) {
  const closed = useRef(false)
  function commit(text: string) {
    if (closed.current) return
    closed.current = true
    finish(text.trim() || value)
  }
  return (
    <input
      autoFocus
      aria-label={label}
      className="ds-ly-input"
      maxLength={120}
      defaultValue={value}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault()
          commit(e.key === 'Enter' ? e.currentTarget.value : value)
        }
      }}
    />
  )
}

function Pages({ scene, page, apply, goPage }: Pick<Props, 'scene' | 'page' | 'apply' | 'goPage'>) {
  const [collapsed, collapse] = useState(false)
  const [editing, edit] = useState('')
  const [remove, confirm] = useState('')
  const current = useRef<HTMLDivElement>(null)
  const target = scene.pages.find((p) => p.id === remove)
  const layers = scene.layers.filter((l) => l.page === remove)
  const mains = new Set(layers.filter((l) => l.component).map((l) => l.id))
  const inUse = target && scene.layers.some((l) => l.page !== target.id && mains.has(l.source))
  const full = scene.pages.length >= 50
  useLayoutEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [page, collapsed])

  function add(original?: Sheet) {
    const ids = new Set(scene.pages.map((p) => p.name))
    const order = (scene.pages.at(-1)?.order ?? -1) + 1
    const next = original
      ? { ...original, id: uid(), order, name: original.name + ' copy' }
      : sheet(order)
    if (ids.has(next.name)) {
      let i = 2
      const base = next.name
      while (ids.has(next.name)) next.name = base + ' ' + i++
    }
    apply((draft) => {
      draft.pages.push(next)
      if (original) {
        const rows = draft.layers.filter((l) => l.page === original.id)
        const top = children(rows)
        const copies = duplicate(draft, top, 0, next.id)
        if (original.startFrame)
          next.startFrame = copies[top.findIndex((l) => l.id === original.startFrame)] ?? ''
      }
    })
    collapse(false)
    goPage(next.id)
  }

  function deletePage(row: Sheet) {
    const next = scene.pages.find((p) => p.id !== row.id)
    if (!next || inUse) return
    apply((draft) => {
      draft.pages = draft.pages.filter((p) => p.id !== row.id)
      draft.layers = draft.layers.filter((l) => l.page !== row.id)
      draft.notes = draft.notes.filter((n) => n.page !== row.id)
    })
    if (row.id === page) goPage(next.id)
    confirm('')
  }

  function movePage(id: string, offset: number) {
    apply((draft) => {
      const index = draft.pages.findIndex((p) => p.id === id)
      if (index < 0 || !draft.pages[index + offset]) return
      const [moved] = draft.pages.splice(index, 1)
      draft.pages.splice(index + offset, 0, moved)
      draft.pages.forEach((p, i) => {
        p.order = i
      })
    })
  }

  return (
    <section className="ds-ly-pages" aria-label="Design pages">
      <div className="ds-ly-heading">
        <button aria-expanded={!collapsed} onClick={() => collapse(!collapsed)}>
          <ChevronDown size={14} />
          Pages
        </button>
        <button
          className="icon-btn"
          disabled={full}
          onClick={() => add()}
          aria-label="Add page"
          title={full ? 'This file has 50 pages' : 'Add page'}
        >
          <Plus size={16} />
        </button>
      </div>
      {!collapsed && (
        <div className="ds-ly-sheets">
          {scene.pages.map((p, index) => (
            <div
              className="ds-ly-sheet"
              key={p.id}
              ref={p.id === page ? current : undefined}
              data-current={p.id === page}
            >
              <File size={14} />
              {editing === p.id ? (
                <Rename
                  label="Page name"
                  value={p.name}
                  finish={(name) => {
                    if (name !== p.name)
                      apply((draft) => {
                        const item = draft.pages.find((q) => q.id === p.id)
                        if (item) item.name = name
                      })
                    edit('')
                  }}
                />
              ) : (
                <button
                  className="ds-ly-name"
                  aria-label={'Select page ' + p.name}
                  aria-current={page === p.id ? 'page' : undefined}
                  title={p.name}
                  onClick={() => goPage(p.id)}
                  onDoubleClick={() => edit(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') {
                      e.preventDefault()
                      edit(p.id)
                    }
                  }}
                >
                  {p.name}
                </button>
              )}
              <Popover
                label={'Page options for ' + p.name}
                width={178}
                align="left"
                trigger={<Ellipsis size={15} />}
              >
                {(close) => (
                  <>
                    <button
                      onClick={() => {
                        close()
                        edit(p.id)
                      }}
                    >
                      <Pencil />
                      Rename page
                    </button>
                    <button
                      disabled={
                        full ||
                        scene.layers.length + scene.layers.filter((l) => l.page === p.id).length > 2500
                      }
                      onClick={() => {
                        close()
                        add(p)
                      }}
                    >
                      <Copy />
                      Duplicate page
                    </button>
                    <button
                      disabled={index === 0}
                      onClick={() => {
                        close()
                        movePage(p.id, -1)
                      }}
                    >
                      <ArrowUp /> Move page up
                    </button>
                    <button
                      disabled={index === scene.pages.length - 1}
                      onClick={() => {
                        close()
                        movePage(p.id, 1)
                      }}
                    >
                      <ArrowDown /> Move page down
                    </button>
                    <hr />
                    <button
                      disabled={scene.pages.length === 1}
                      onClick={() => {
                        close()
                        confirm(p.id)
                      }}
                    >
                      <Trash2 />
                      Delete page
                    </button>
                  </>
                )}
              </Popover>
            </div>
          ))}
        </div>
      )}
      {target && (
        <Modal title="Delete page" onClose={() => confirm('')}>
          <div className="stack">
            {inUse ? (
              <p>
                Other pages use components from <strong>{target.name}</strong>. Remove or detach those
                instances before deleting this page.
              </p>
            ) : (
              <p>
                Delete <strong>{target.name}</strong> and all its layers and comments?
              </p>
            )}
            <footer>
              <button className="secondary" onClick={() => confirm('')}>
                {inUse ? 'Close' : 'Cancel'}
              </button>
              {!inUse && (
                <button
                  className="primary danger"
                  disabled={scene.pages.length === 1}
                  onClick={() => deletePage(target)}
                >
                  Delete page
                </button>
              )}
            </footer>
          </div>
        </Modal>
      )}
    </section>
  )
}

type Destination = { target: string; position: 'above' | 'below' | 'inside' }

// Reject cyclic scene trees and recursive component instances, including instances
// that point to another component with an indirect reference back into the branch.
function canMove(rows: Layer[], item: Layer, parent: Layer | undefined) {
  if (!parent) return true
  if (parent.source || !container(parent) || locked(rows, parent) || parent.page !== item.page)
    return false
  const edges = new Map<string, string[]>()
  for (const row of rows) {
    if (!edges.has(row.parent)) edges.set(row.parent, [])
    edges.get(row.parent)!.push(row.id)
    if (row.source) edges.set(row.id, [row.source])
  }
  const queue = [item.id]
  const seen = new Set<string>()
  for (const id of queue) {
    if (id === parent.id) return false
    if (seen.has(id)) continue
    seen.add(id)
    for (const next of edges.get(id) ?? []) queue.push(next)
  }
  return true
}

function place(scene: Scene, id: string, { target, position }: Destination) {
  const rows = scene.layers
  const item = rows.find((l) => l.id === id)
  const reference = rows.find((l) => l.id === target)
  if (
    !item ||
    locked(rows, item) ||
    target === id ||
    (target && (!reference || reference.page !== item.page))
  )
    return
  const parent = position === 'inside' ? reference : rows.find((l) => l.id === reference?.parent)
  if (!canMove(rows, item, parent)) return
  if (
    parent &&
    parent.id !== item.parent &&
    parent.kind === 'frame' &&
    parent.flow === 'free' &&
    !inside(parent, center(item))
  ) {
    move(
      rows,
      item,
      Math.round(parent.x + (parent.w - item.w) / 2),
      Math.round(parent.y + (parent.h - item.h) / 2),
    )
  }
  item.parent = parent?.id ?? ''
  // The document normalizes ordering to consecutive integers after every edit.
  item.order =
    position === 'inside' || !reference
      ? rows.length + 1
      : reference.order + (position === 'above' ? 0.5 : -0.5)
}

function Assets({ scene, instance }: Pick<Props, 'scene' | 'instance'>) {
  const [filter, search] = useState('')
  const term = filter.trim().toLowerCase()
  const components = scene.layers.filter(
    (l) => l.component && !l.source && l.name.toLowerCase().includes(term),
  )
  return (
    <section className="ds-ly-assets" aria-label="File components">
      <label className="search-box">
        <Search size={14} />
        <input
          type="search"
          placeholder="Find components"
          aria-label="Find components"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {!components.length && (
        <p>
          {term
            ? 'No matching components.'
            : 'Create a component from your selection to reuse it on any page in this file.'}
        </p>
      )}
      {scene.pages.map((sheet) => {
        const rows = components.filter((c) => c.page === sheet.id)
        return (
          rows.length > 0 && (
            <div key={sheet.id}>
              <h3>{sheet.name}</h3>
              {rows.map((c) => (
                <button
                  key={c.id}
                  title={'Insert ' + c.name}
                  aria-label={'Insert ' + c.name}
                  onClick={() => instance(c)}
                >
                  <Component size={16} />
                  <span>{c.name}</span>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          )
        )
      })}
    </section>
  )
}

type Node = { row: Layer; depth: number; muted: boolean; inheritedLock: boolean; index: number }

// Keep search results in their original hierarchy, even under a folded frame.
function layerTree(rows: Layer[], term: string, folded: string[]) {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const groups = new Map<string, Layer[]>()
  const matches = new Set<string>()
  for (const row of rows.toSorted(orderBy).reverse()) {
    if (!groups.has(row.parent)) groups.set(row.parent, [])
    groups.get(row.parent)!.push(row)
    if (term && row.name.toLowerCase().includes(term)) {
      for (
        let current: Layer | undefined = row;
        current && !matches.has(current.id);
        current = byId.get(current.parent)
      ) {
        matches.add(current.id)
      }
    }
  }
  const tree: Node[] = []
  function visit(id: string, depth: number, muted: boolean, inheritedLock: boolean) {
    const children = groups.get(id)
    if (!children) return
    for (const [index, row] of children.entries()) {
      if (term && !matches.has(row.id)) continue
      tree.push({ row, depth, muted: muted || row.hidden, inheritedLock, index })
      if (term || !folded.includes(row.id))
        visit(row.id, depth + 1, muted || row.hidden, inheritedLock || row.locked)
    }
  }
  visit('', 0, false, false)
  return { tree, groups }
}

function LayerTree({ scene, page, ids, apply, select, focus }: Omit<Props, 'instance' | 'goPage'>) {
  const [query, search] = useState('')
  const [folded, fold] = useState<string[]>([])
  const [editing, edit] = useState('')
  const [drag, dragLayer] = useState('')
  const [drop, highlight] = useState<Destination>()
  const active = useRef<HTMLDivElement>(null)
  const term = query.trim().toLowerCase()
  const { tree, groups } = useMemo(
    () =>
      layerTree(
        scene.layers.filter((l) => l.page === page),
        term,
        folded,
      ),
    [scene.layers, page, term, folded],
  )
  const selected = new Set(ids)

  const primary = ids.at(-1)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [primary])
  function change(id: string, patch: Partial<Layer>) {
    apply((draft) => {
      const target = draft.layers.find((l) => l.id === id)
      if (target) Object.assign(target, patch)
    })
  }
  function choose(e: MouseEvent, row: Layer, index: number) {
    const anchor = tree.findIndex((n) => n.row.id === ids[0])
    if (e.shiftKey && anchor >= 0) {
      const range = tree.slice(Math.min(anchor, index), Math.max(anchor, index) + 1).map((n) => n.row.id)
      select(anchor > index ? range.reverse() : range)
    } else if (e.ctrlKey || e.metaKey) {
      select(selected.has(row.id) ? ids.filter((id) => id !== row.id) : [...ids, row.id])
    } else select([row.id])
  }

  function reset() {
    dragLayer('')
    highlight(undefined)
  }
  function reposition(id: string, destination: Destination) {
    apply((draft) => place(draft, id, destination), [id])
    if (destination.position === 'inside') fold((old) => old.filter((p) => p !== destination.target))
    reset()
  }
  function dragOver(e: DragEvent<HTMLDivElement>, node?: Node) {
    if (!drag || node?.row.id === drag) return
    e.preventDefault()
    const b = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - b.top) / b.height
    const allowInside =
      !node ||
      (container(node.row) && !node.row.source && !node.row.locked && ratio > 0.25 && ratio < 0.75)
    const position = allowInside ? 'inside' : ratio < 0.5 ? 'above' : 'below'
    const target = node?.row.id ?? ''
    if (target === drop?.target && position === drop.position) return
    highlight({ target, position })
  }
  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    if (drag && drop) reposition(drag, drop)
    else reset()
  }
  return (
    <section aria-label="Layer tree" className="ds-ly-tree">
      <label className="search-box">
        <Search size={14} />
        <input
          type="search"
          placeholder="Find layers"
          aria-label="Find layers"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="ds-ly-scroll">
        {!tree.length && (
          <p>{term ? 'No matching layers.' : 'Add a frame, shape or text to start this page.'}</p>
        )}
        {tree.map((node, index) => {
          const { row, depth, muted, inheritedLock } = node
          const siblings = groups.get(row.parent)!
          const i = node.index
          const canEdit = !inheritedLock && !row.locked
          const Icon = row.source ? Diamond : row.component ? Component : icons[row.kind]
          const isFolded = !term && folded.includes(row.id)
          const expandable = groups.has(row.id)
          return (
            <div
              key={row.id}
              className="ds-ly-row"
              style={{ paddingLeft: Math.min(58, 4 + depth * 13) }}
              ref={primary === row.id ? active : undefined}
              data-selected={selected.has(row.id)}
              data-muted={muted}
              data-component={row.component || !!row.source}
              data-drop={drop?.target === row.id ? drop.position : undefined}
              draggable={canEdit && editing !== row.id}
              onDragStart={(e) => {
                dragLayer(row.id)
                e.dataTransfer.setData('application/x-leadssync-layer', row.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => dragOver(e, node)}
              onDragEnd={reset}
              onDrop={onDrop}
            >
              {expandable && !term ? (
                <button
                  className="ds-ly-chevron"
                  title={isFolded ? 'Expand' : 'Collapse'}
                  aria-label={(isFolded ? 'Expand ' : 'Collapse ') + row.name}
                  aria-expanded={!isFolded}
                  onClick={() =>
                    fold((old) => (isFolded ? old.filter((id) => id !== row.id) : [...old, row.id]))
                  }
                >
                  <ChevronDown size={12} />
                </button>
              ) : (
                <span className="ds-ly-chevron" />
              )}
              <Icon size={14} />
              {editing === row.id ? (
                <Rename
                  value={row.name}
                  label="Layer name"
                  finish={(name) => {
                    if (canEdit && name !== row.name) change(row.id, { name })
                    edit('')
                  }}
                />
              ) : (
                <>
                  <button
                    className="ds-ly-name"
                    aria-label={'Select ' + row.name}
                    aria-pressed={selected.has(row.id)}
                    title={row.name}
                    onClick={(e) => choose(e, row, index)}
                    onDoubleClick={() => canEdit && edit(row.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'F2' && canEdit) {
                        e.preventDefault()
                        edit(row.id)
                      }
                    }}
                  >
                    {row.name}
                  </button>
                  <div className="ds-ly-tools">
                    <button
                      className="icon-btn"
                      data-keep={row.locked || inheritedLock}
                      disabled={inheritedLock}
                      title={inheritedLock ? 'Parent is locked' : row.locked ? 'Unlock' : 'Lock'}
                      aria-label={(row.locked ? 'Unlock ' : 'Lock ') + row.name}
                      onClick={() => change(row.id, { locked: !row.locked })}
                    >
                      {canEdit ? <LockOpen size={12} /> : <Lock size={12} />}
                    </button>
                    <button
                      className="icon-btn"
                      data-keep={row.hidden}
                      title={row.hidden ? 'Show' : 'Hide'}
                      aria-label={(row.hidden ? 'Show ' : 'Hide ') + row.name}
                      disabled={inheritedLock}
                      onClick={() => change(row.id, { hidden: !row.hidden })}
                    >
                      {row.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                    <Popover
                      label={'Layer options for ' + row.name}
                      trigger={<Ellipsis size={14} />}
                      align="left"
                      width={170}
                    >
                      {(close) => (
                        <>
                          <button
                            disabled={!canEdit}
                            onClick={() => {
                              close()
                              edit(row.id)
                            }}
                          >
                            <Pencil />
                            Rename layer
                          </button>
                          <button
                            onClick={() => {
                              close()
                              select([row.id])
                              focus([row.id])
                            }}
                          >
                            <Scan />
                            Zoom to layer
                          </button>
                          <hr />
                          <button
                            disabled={!canEdit || i === 0}
                            onClick={() => {
                              close()
                              reposition(row.id, { target: siblings[i - 1].id, position: 'above' })
                            }}
                          >
                            <ArrowUp />
                            Move up
                          </button>
                          <button
                            disabled={!canEdit || i === siblings.length - 1}
                            onClick={() => {
                              close()
                              reposition(row.id, { target: siblings[i + 1].id, position: 'below' })
                            }}
                          >
                            <ArrowDown />
                            Move down
                          </button>
                          {row.parent && (
                            <button
                              disabled={!canEdit}
                              onClick={() => {
                                close()
                                reposition(row.id, { target: row.parent, position: 'above' })
                              }}
                            >
                              <ArrowUpLeft />
                              Move out
                            </button>
                          )}
                        </>
                      )}
                    </Popover>
                  </div>
                </>
              )}
            </div>
          )
        })}
        {drag && (
          <div
            className="ds-ly-drop"
            data-drop={drop?.target === '' ? 'inside' : undefined}
            onDragOver={(e) => dragOver(e)}
            onDrop={onDrop}
          >
            Move to page
          </div>
        )}
      </div>
    </section>
  )
}

export default function Layers(props: Props) {
  const [assets, showAssets] = useState(false)
  return (
    <aside className="ds-layers" aria-label="Pages and layers">
      <nav aria-label="Layer panel">
        <button aria-pressed={!assets} onClick={() => showAssets(false)}>
          <Layers3 size={14} />
          Layers
        </button>
        <button aria-pressed={assets} onClick={() => showAssets(true)}>
          <Component size={14} />
          Assets
        </button>
      </nav>
      {assets ? (
        <Assets scene={props.scene} instance={props.instance} />
      ) : (
        <>
          <Pages {...props} />
          <LayerTree key={props.page} {...props} />
        </>
      )}
    </aside>
  )
}
