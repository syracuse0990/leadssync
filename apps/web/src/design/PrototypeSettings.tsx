import { useState } from 'react'
import { Play, Smartphone, Unlink } from 'lucide-react'
import { devices, type Device, type Layer, type Apply, type Sheet } from './types'
import { ancestors, clamp } from './scene'

const deviceNames: Record<Device, string> = {
  none: 'No frame',
  phone: 'Phone',
  tablet: 'Tablet',
  laptop: 'Laptop',
  browser: 'Browser',
}
function Milliseconds({
  value,
  onChange,
  delay = false,
}: {
  value: number
  onChange: (n: number) => void
  delay?: boolean
}) {
  const [draft, set] = useState<string>()
  const min = delay ? 100 : 50,
    max = delay ? 60000 : 3000
  return (
    <label>
      {delay ? 'Delay (ms)' : 'Duration (ms)'}
      <input
        type="number"
        step={50}
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={() => {
          if (draft && Number.isFinite(+draft)) onChange(clamp(Math.round(+draft), min, max))
          set(undefined)
        }}
      />
    </label>
  )
}
type Props = {
  rows: Layer[]
  current: Sheet
  row?: Layer
  readonly: boolean
  patch: (l: Partial<Layer>) => void
  apply: Apply
  present: () => void
  mirror: () => void
}
export function PrototypeSettings({
  rows,
  current,
  row,
  readonly,
  patch,
  apply,
  present,
  mirror,
}: Props) {
  const frames = rows.filter((l) => l.kind === 'frame' && !l.parent && !l.hidden)
  const parent = row && (ancestors(rows, row).at(-1) ?? row)
  const update = (props: Partial<Sheet>) =>
    apply((s) => {
      const p = s.pages.find((p) => p.id === current.id)
      if (p) Object.assign(p, props)
    })
  const nav = row?.interaction ?? 'navigate'
  const needsTarget = nav === 'navigate' || nav === 'overlay'
  const destinations = frames.filter((f) => f.id !== parent?.id || row?.link === f.id)
  const options = (list: Layer[]) =>
    list.map((l) => (
      <option key={l.id} value={l.id}>
        {l.name}
      </option>
    ))
  const active = !!row && (!needsTarget || !!row.link)
  return (
    <>
      <section className="ds-proto-settings">
        <h3>Interaction</h3>
        {!row ? (
          <p>Select a layer, then drag its blue handle to a destination frame.</p>
        ) : readonly ? (
          <p>Unlock the layer to edit its interactions.</p>
        ) : (
          <>
            {needsTarget && (
              <label>
                {nav === 'overlay' ? 'Open overlay' : 'Navigate to'}
                <select
                  aria-label={nav === 'overlay' ? 'Open overlay' : 'Navigate to'}
                  value={row.link}
                  onChange={(e) => patch({ link: e.target.value })}
                >
                  <option value="">None</option>
                  {options(destinations)}
                </select>
              </label>
            )}
            <label>
              Action
              <select
                aria-label="Action"
                value={nav}
                onChange={(e) => {
                  const v = e.target.value as Layer['interaction']
                  patch({ interaction: v, ...(v === 'back' || v === 'close' ? { link: '' } : {}) })
                }}
              >
                <option value="navigate">Navigate to</option>
                <option value="back">Go back</option>
                <option value="overlay">Open overlay</option>
                <option value="close">Close overlay</option>
              </select>
            </label>
            <label>
              Trigger
              <select
                value={row.trigger || 'click'}
                onChange={(e) => patch({ trigger: e.target.value as Layer['trigger'] })}
              >
                <option value="click">Click or tap</option>
                <option value="hover">Hover</option>
                <option value="delay">After delay</option>
              </select>
            </label>
            {row.trigger === 'delay' && (
              <Milliseconds
                key={'d' + row.id}
                value={row.delayMs ?? 1000}
                delay
                onChange={(delayMs) => patch({ delayMs })}
              />
            )}
            <label>
              Transition
              <select
                value={row.transition || 'instant'}
                onChange={(e) => patch({ transition: e.target.value as Layer['transition'] })}
              >
                <option value="instant">Instant</option>
                <option value="dissolve">Dissolve</option>
                <option value="slide">Slide</option>
                <option value="push">Push</option>
              </select>
            </label>
            {row.transition && row.transition !== 'instant' && (
              <Milliseconds
                key={'t' + row.id}
                value={row.transitionMs ?? 300}
                onChange={(transitionMs) => patch({ transitionMs })}
              />
            )}
            {active ? (
              <button
                className="ds-clear-proto"
                onClick={() =>
                  patch({
                    link: '',
                    trigger: 'click',
                    interaction: 'navigate',
                    transition: 'instant',
                    delayMs: 1000,
                    transitionMs: 300,
                  })
                }
              >
                <Unlink size={13} /> Remove interaction
              </button>
            ) : (
              <p>
                {destinations.length
                  ? 'Drag the blue handle on the canvas or choose a destination.'
                  : 'Add a second frame on this page to connect screens.'}
              </p>
            )}
          </>
        )}
      </section>
      <section className="ds-proto-settings">
        <h3>Presentation</h3>
        <label>
          Starting frame
          <select
            value={current.startFrame || ''}
            onChange={(e) => update({ startFrame: e.target.value })}
          >
            <option value="">Selection or first frame</option>
            {options(frames)}
          </select>
        </label>
        <label>
          Device
          <select
            value={current.device || 'none'}
            onChange={(e) => update({ device: e.target.value as Device })}
          >
            {devices.map((d) => (
              <option key={d} value={d}>
                {deviceNames[d]}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={!frames.length} onClick={present}>
          <Play /> Preview prototype
        </button>
        <button className="secondary" disabled={!frames.length} onClick={mirror}>
          <Smartphone /> Phone preview
        </button>
      </section>
    </>
  )
}
