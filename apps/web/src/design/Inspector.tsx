import { useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  ChevronRight,
  Component,
  Download,
  Frame,
  Layers,
  Lock,
  Minus,
  Plus,
  Smartphone,
  Tablet,
  Monitor,
  Play,
  Type,
} from 'lucide-react'
import type { Layer, Scene, Tool, Apply } from './types'
import { bounds, clamp, container, locked, move, resizeTo, roots } from './scene'
import { fontNames } from './render'

export const presets = [
  ['Phone', 390, 844, Smartphone],
  ['Tablet', 820, 1180, Tablet],
  ['Desktop', 1440, 1024, Monitor],
  ['Laptop', 1280, 800, Monitor],
] as const
type Props = {
  scene: Scene
  page: string
  ids: string[]
  apply: Apply
  tool: Tool
  preset: (name: string, w: number, h: number) => void
  command: (cmd: string) => void
  download: (scale: number) => void
  present: () => void
}

function Num({
  label,
  value,
  onChange,
  min = -500000,
  max = 500000,
  disabled = false,
}: {
  label: string
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
  disabled?: boolean
}) {
  const shown = Math.round(value * 100) / 100
  return (
    <label className="ds-field">
      <span>{label}</span>
      <input
        type="number"
        aria-label={label}
        key={shown}
        defaultValue={shown}
        min={min}
        max={max}
        disabled={disabled}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = String(shown)
            e.currentTarget.blur()
          }
        }}
        onBlur={(e) => {
          const n = e.currentTarget.valueAsNumber
          const next = Number.isFinite(n) ? clamp(n, min, max) : shown
          e.currentTarget.value = String(next)
          if (next !== shown) onChange(next)
        }}
      />
    </label>
  )
}

function Color({
  label,
  value,
  change,
  optional = true,
}: {
  label: string
  value: string
  change: (value: string) => void
  optional?: boolean
}) {
  const [draft, preview] = useState<string>()
  return (
    <div className="ds-color">
      <span>{label}</span>
      {value ? (
        <div className="ds-swatch">
          <input
            type="color"
            aria-label={label + ' color'}
            value={draft ?? value}
            onInput={(e) => preview(e.currentTarget.value)}
            ref={(el) => {
              if (el)
                el.onchange = () => {
                  preview(undefined)
                  change(el.value)
                }
            }}
          />
          <input
            type="text"
            aria-label={label + ' hex'}
            key={value}
            defaultValue={value.slice(1).toUpperCase()}
            maxLength={7}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const hex = e.currentTarget.value.trim().replace('#', '')
              if (/^[a-f0-9]{6}$/i.test(hex)) change('#' + hex)
              else e.currentTarget.value = value.slice(1).toUpperCase()
            }}
          />
        </div>
      ) : (
        <span className="spacer" />
      )}
      {optional && (
        <button
          type="button"
          className="icon-btn"
          aria-label={(value ? 'Remove ' : 'Add ') + label.toLowerCase()}
          onClick={() => change(value ? '' : label === 'Fill' ? '#dadde6' : '#252639')}
        >
          {value ? <Minus size={15} /> : <Plus size={15} />}
        </button>
      )}
    </div>
  )
}
const alignments = [
  ['Align left', AlignStartVertical],
  ['Center horizontally', AlignCenterVertical],
  ['Align right', AlignEndVertical],
  ['Align top', AlignStartHorizontal],
  ['Center vertically', AlignCenterHorizontal],
  ['Align bottom', AlignEndHorizontal],
] as const

export default function Inspector({
  scene,
  page,
  ids,
  tool,
  apply,
  preset,
  command,
  download,
  present,
}: Props) {
  const [proto, tab] = useState(false)
  const [scale, choose] = useState(1)
  const rows = scene.layers.filter((l) => l.page === page)
  const selected = roots(rows, ids)
  const current = scene.pages.find((p) => p.id === page)!
  const row = selected[0]
  const single = row && selected.length === 1
  const parent = rows.find((l) => l.id === row?.parent)
  const readonly = selected.some((l) => locked(rows, l))
  const patch = (props: Partial<Layer>) =>
    apply((s) => {
      for (const l of roots(s.layers, ids)) {
        if (locked(s.layers, l)) continue
        if ('x' in props || 'y' in props || 'w' in props || 'h' in props)
          resizeTo(s.layers, l, { ...l, ...props })
        else Object.assign(l, props)
      }
    })
  function align(i: number) {
    apply((s) => {
      const list = roots(s.layers, ids)
      const box = list.length === 1 && parent ? parent : bounds(list)
      for (const l of list) {
        const x = i < 3 ? box.x + ((box.w - l.w) * i) / 2 : l.x
        const y = i >= 3 ? box.y + ((box.h - l.h) * (i - 3)) / 2 : l.y
        move(s.layers, l, x, y)
      }
    })
  }
  return (
    <aside className="ds-inspector" aria-label="Properties">
      <div className="ds-switch">
        <button aria-pressed={!proto} onClick={() => tab(false)}>
          Design
        </button>
        <button aria-pressed={proto} onClick={() => tab(true)}>
          Prototype
        </button>
      </div>
      {proto ? (
        <section>
          <h3>On click</h3>
          {single ? (
            <>
              <p>Choose a frame to open when someone clicks this layer during preview.</p>
              <label>
                Navigate to
                <select
                  disabled={readonly}
                  value={row.link}
                  onChange={(e) => patch({ link: e.target.value })}
                >
                  <option value="">None</option>
                  {rows
                    .filter((l) => l.kind === 'frame' && !l.parent && l.id !== row.id && !l.hidden)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </label>
            </>
          ) : (
            <p>Select a button, text or shape to connect it to another frame on this page.</p>
          )}
          <button className="secondary" onClick={present}>
            <Play /> Preview prototype
          </button>
        </section>
      ) : (
        <>
          {(!row || tool === 'frame') && (
            <>
              {!row && (
                <section>
                  <h3>Page</h3>
                  <Color
                    key={page}
                    label="Canvas"
                    value={current.background}
                    optional={false}
                    change={(value) =>
                      apply((s) => {
                        s.pages.find((p) => p.id === page)!.background = value
                      })
                    }
                  />
                </section>
              )}
              <section>
                <h3>Frame presets</h3>
                {presets.map(([name, w, h, Icon]) => (
                  <button
                    type="button"
                    key={name}
                    className="ds-preset"
                    aria-label={'Insert ' + name + ' frame'}
                    onClick={() => preset(name, w, h)}
                  >
                    <Icon size={15} />
                    {name}
                    <span>
                      {w} × {h}
                    </span>
                    <ChevronRight size={13} />
                  </button>
                ))}
              </section>
            </>
          )}
          {row && (
            <>
              <section>
                <h3>
                  {row.component || row.source ? (
                    <Component />
                  ) : row.kind === 'text' ? (
                    <Type />
                  ) : row.kind === 'frame' ? (
                    <Frame />
                  ) : (
                    <Layers />
                  )}
                  {single
                    ? row.source
                      ? 'Instance'
                      : row.component
                        ? 'Component'
                        : row.kind === 'rect'
                          ? 'Rectangle'
                          : row.kind[0].toUpperCase() + row.kind.slice(1)
                    : selected.length + ' layers'}
                </h3>
                {readonly ? (
                  <p>
                    <Lock size={14} /> Unlock in Layers to edit.
                  </p>
                ) : (
                  single && (
                    <input
                      className="ds-name"
                      aria-label="Layer name"
                      key={row.id + row.name}
                      defaultValue={row.name}
                      maxLength={100}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={(e) => {
                        const name = e.currentTarget.value.trim() || row.name
                        e.currentTarget.value = name
                        patch({ name })
                      }}
                    />
                  )
                )}
                {!readonly && (
                  <div className="ds-align">
                    {alignments.map(([title, Icon], i) => (
                      <button
                        key={title}
                        className="icon-btn"
                        disabled={single && (!parent || parent.flow !== 'free')}
                        aria-label={title}
                        title={title}
                        onClick={() => align(i)}
                      >
                        <Icon size={16} />
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {!readonly && (
                <div key={row.id}>
                  {single && (
                    <section>
                      <h3>Layout</h3>
                      <div className="ds-fields">
                        <Num
                          label="X"
                          value={row.x - (parent?.x ?? 0)}
                          disabled={!!parent && parent.flow !== 'free'}
                          onChange={(x) => patch({ x: x + (parent?.x ?? 0) })}
                        />
                        <Num
                          label="Y"
                          value={row.y - (parent?.y ?? 0)}
                          disabled={!!parent && parent.flow !== 'free'}
                          onChange={(y) => patch({ y: y + (parent?.y ?? 0) })}
                        />
                        <Num
                          label="W"
                          value={row.w}
                          min={1}
                          max={50000}
                          onChange={(w) => patch({ w })}
                        />
                        <Num
                          label="H"
                          value={row.h}
                          min={1}
                          max={50000}
                          onChange={(h) => patch({ h })}
                        />
                        {(!container(row) || row.source) && (
                          <Num
                            label="Angle"
                            value={row.angle}
                            min={-360}
                            max={360}
                            onChange={(angle) => patch({ angle })}
                          />
                        )}
                        {['frame', 'rect', 'image'].includes(row.kind) && !row.source && (
                          <Num
                            label="Radius"
                            value={row.radius}
                            min={0}
                            max={5000}
                            onChange={(radius) => patch({ radius })}
                          />
                        )}
                      </div>
                      {row.kind === 'frame' && !row.source && (
                        <label className="ds-inline">
                          <input
                            type="checkbox"
                            checked={row.clip}
                            onChange={(e) => patch({ clip: e.target.checked })}
                          />
                          Clip content
                        </label>
                      )}
                    </section>
                  )}
                  {single && row.kind === 'text' && !row.source && (
                    <section>
                      <h3>Typography</h3>
                      <textarea
                        aria-label="Text content"
                        key={row.text}
                        defaultValue={row.text}
                        rows={2}
                        maxLength={12000}
                        onBlur={(e) => patch({ text: e.currentTarget.value })}
                      />
                      <select
                        aria-label="Font family"
                        value={row.font}
                        onChange={(e) => patch({ font: e.target.value })}
                      >
                        {fontNames.map((font) => (
                          <option value={font} key={font}>
                            {font.replace(' Variable', '')}
                          </option>
                        ))}
                      </select>
                      <div className="ds-fields">
                        <select
                          aria-label="Font weight"
                          value={row.bold}
                          onChange={(e) => patch({ bold: Number(e.target.value) })}
                        >
                          {[
                            300,
                            400,
                            450,
                            500,
                            600,
                            700,
                            800,
                            900,
                            ...(![300, 400, 450, 500, 600, 700, 800, 900].includes(row.bold)
                              ? [row.bold]
                              : []),
                          ]
                            .sort()
                            .map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                        </select>
                        <Num
                          label="Size"
                          value={row.size}
                          min={1}
                          max={1000}
                          onChange={(size) => patch({ size, h: Math.max(row.h, size * 1.25) })}
                        />
                      </div>
                      <div className="ds-switch">
                        {(
                          [
                            ['left', AlignLeft],
                            ['center', AlignCenter],
                            ['right', AlignRight],
                          ] as const
                        ).map(([value, Icon]) => (
                          <button
                            key={value}
                            title={'Text ' + value}
                            aria-label={'Text ' + value}
                            aria-pressed={row.align === value}
                            onClick={() => patch({ align: value })}
                          >
                            <Icon size={15} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {single && row.kind === 'frame' && !row.source && (
                    <section>
                      <h3>Auto layout</h3>
                      <div className="ds-switch">
                        {(['free', 'row', 'column'] as const).map((flow) => (
                          <button
                            key={flow}
                            aria-pressed={row.flow === flow}
                            onClick={() => patch({ flow })}
                          >
                            {flow[0].toUpperCase() + flow.slice(1)}
                          </button>
                        ))}
                      </div>
                      {row.flow !== 'free' && (
                        <>
                          <div className="ds-fields">
                            <Num
                              label="Gap"
                              min={0}
                              max={5000}
                              value={row.gap}
                              onChange={(gap) => patch({ gap })}
                            />
                            <Num
                              label="Inset"
                              min={0}
                              max={5000}
                              value={row.padding}
                              onChange={(padding) => patch({ padding })}
                            />
                          </div>
                          <select
                            aria-label="Cross axis alignment"
                            value={row.cross}
                            onChange={(e) => patch({ cross: e.target.value as Layer['cross'] })}
                          >
                            <option value="start">Align to start</option>
                            <option value="center">Center</option>
                            <option value="end">Align to end</option>
                          </select>
                        </>
                      )}
                    </section>
                  )}
                  <section>
                    <h3>Appearance</h3>
                    <Num
                      label="Opacity %"
                      value={row.opacity}
                      min={0}
                      max={100}
                      onChange={(opacity) => patch({ opacity })}
                    />
                    {!row.source && (
                      <>
                        {!['line', 'arrow', 'image', 'group'].includes(row.kind) && (
                          <Color
                            label="Fill"
                            value={row.fill}
                            change={(fill) => patch({ fill })}
                            optional={row.kind !== 'text'}
                          />
                        )}
                        {!['text', 'group'].includes(row.kind) && (
                          <>
                            <Color
                              label="Stroke"
                              value={row.stroke}
                              change={(stroke) => patch({ stroke })}
                              optional={!['line', 'arrow'].includes(row.kind)}
                            />
                            {row.stroke && (
                              <Num
                                label="Width"
                                value={row.weight}
                                min={0}
                                max={200}
                                onChange={(weight) => patch({ weight })}
                              />
                            )}
                          </>
                        )}
                        {row.kind !== 'group' && (
                          <label className="ds-inline">
                            <input
                              type="checkbox"
                              checked={row.shadow}
                              onChange={(e) => patch({ shadow: e.target.checked })}
                            />
                            Drop shadow
                          </label>
                        )}
                      </>
                    )}
                  </section>
                  <section className="ds-actions">
                    {!single && <button onClick={() => command('group')}>Group layers</button>}
                    {single && row.kind === 'group' && (
                      <button onClick={() => command('ungroup')}>Ungroup</button>
                    )}
                    {!row.source && !row.component && (
                      <button onClick={() => command('component')}>
                        <Component size={15} /> Create component
                      </button>
                    )}
                    {single && row.component && (
                      <button onClick={() => command('instance')}>Insert instance</button>
                    )}
                    {single && row.source && (
                      <button onClick={() => command('detach')}>Detach instance</button>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
        </>
      )}
      <section>
        <h3>Export</h3>
        <div className="ds-export">
          <select
            aria-label="Export scale"
            value={scale}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
          <button className="secondary" onClick={() => download(scale)}>
            <Download />
            Export PNG
          </button>
        </div>
        <small>{row ? 'Selected layers' : 'All visible layers on this page'}</small>
      </section>
    </aside>
  )
}
