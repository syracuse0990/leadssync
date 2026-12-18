import { useState } from 'react'
import { ArrowRight, ArrowRightLeft, Check } from 'lucide-react'
import type { PluginProps } from './context'
import { ancestors, layer, locked } from '../scene'
import type { Layer } from '../types'
import { contrast, readable, replace, styleOf } from './style-utils'
import { Preview } from './Preview'
import './styles.css'

function Color({ title, value, set }: { title: string; value: string; set: (s: string) => void }) {
  return (
    <label className="dsp-field">
      {title}
      <span className="dsp-color">
        <input type="color" value={value} onChange={(e) => set(e.target.value)} />
        <input
          key={value}
          aria-label={title + ' hex'}
          defaultValue={value.toUpperCase()}
          maxLength={7}
          onBlur={(e) => {
            const v = e.target.value.trim().replace('#', '')
            if (/^[a-f0-9]{6}$/i.test(v)) set('#' + v)
            else e.target.value = value.toUpperCase()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </span>
    </label>
  )
}

function Contrast(props: PluginProps) {
  const { picked, scene, page, rows, apply, close } = props
  const l = picked[0]
  const [a, setA] = useState(l?.fill || '#656283')
  const [b, setB] = useState(
    picked[1]?.fill ||
      (l && ancestors(rows, l).find((p) => p.fill)?.fill) ||
      scene.pages.find((p) => p.id === page)?.background ||
      '#ffffff',
  )
  const score = contrast(a, b)
  const target = readable(a, b)
  const canApply = l && !locked(rows, l) && !l.source
  return (
    <div className="dsp-columns">
      <div className="dsp-stack">
        <div className="dsp-line">
          <Color title="Foreground" value={a} set={setA} />
          <button
            style={{ marginTop: 22 }}
            className="icon-btn"
            title="Swap colors"
            onClick={() => {
              setA(b)
              setB(a)
            }}
          >
            <ArrowRightLeft size={16} />
          </button>
          <Color title="Background" value={b} set={setB} />
        </div>
        <div className="dsp-sample" style={{ color: a, background: b }}>
          <strong>Design for everyone.</strong>
          <p>Keep the text easy to read, even at small sizes.</p>
        </div>
        <small className="dsp-muted">
          WCAG contrast for two solid colors. Opacity, images and blends are excluded.
        </small>
      </div>
      <div className="dsp-stack">
        <strong className="dsp-score">
          {(Math.floor(score * 100) / 100).toFixed(2)}
          <small> ∶ 1</small>
        </strong>
        {(
          [
            ['Regular text · AA', 4.5],
            ['Large text & graphics · AA', 3],
            ['Regular text · AAA', 7],
            ['Large text · AAA', 4.5],
          ] as const
        ).map(([name, n]) => (
          <div key={name} className="dsp-grade">
            {name}
            <span data-pass={score >= n}>
              {score >= n ? 'Pass' : 'Fail'} · {n}∶1
            </span>
          </div>
        ))}
        {score < 4.5 && (
          <button className="secondary" onClick={() => setA(target)}>
            Improve contrast to {target.toUpperCase()}
          </button>
        )}
        {canApply ? (
          <button
            className="primary"
            onClick={() => {
              apply((s) => {
                const row = s.layers.find((t) => t.id === l.id)!
                if (row.kind === 'line' || row.kind === 'arrow' || (row.path && !row.fill))
                  row.stroke = a
                else row.fill = a
              })
              close()
            }}
          >
            Apply foreground to layer
          </button>
        ) : (
          <small className="dsp-muted">Select a layer to apply the foreground directly.</small>
        )}
      </div>
    </div>
  )
}

function Flow({ picked, rows, page, insert }: PluginProps) {
  const targets = rows
    .filter(
      (l) =>
        !l.hidden &&
        l.kind !== 'arrow' &&
        l.kind !== 'line' &&
        !ancestors(rows, l).some((a) => a.hidden),
    )
    .sort((a, b) => Number(b.kind === 'frame') - Number(a.kind === 'frame'))
  const start = targets.find((l) => l.id === picked[0]?.id) || targets[0]
  const [a, from] = useState(start?.id)
  const [b, to] = useState(
    targets.find((l) => l.id === picked[1]?.id)?.id || targets.find((l) => l !== start)?.id || '',
  )
  const [stroke, color] = useState('#635bdf')
  const [weight, size] = useState(2)
  if (targets.length < 2)
    return <p className="dsp-empty">Draw two screens or shapes on the same page, then open Autoflow.</p>
  const options = targets.map((l) => (
    <option key={l.id} value={l.id}>
      {l.name} · {Math.round(l.x)}, {Math.round(l.y)}
    </option>
  ))
  return (
    <div className="dsp-stack">
      <div className="dsp-wire" style={{ color: stroke }}>
        <i>A</i>
        <ArrowRight size={42} strokeWidth={weight} />
        <i>B</i>
      </div>
      <div className="dsp-columns">
        <label className="dsp-field">
          From
          <select value={a} onChange={(e) => from(e.target.value)}>
            {options}
          </select>
        </label>
        <label className="dsp-field">
          To
          <select value={b} onChange={(e) => to(e.target.value)}>
            {options}
          </select>
        </label>
      </div>
      <div className="dsp-columns">
        <Color title="Arrow color" value={stroke} set={color} />
        <label className="dsp-field">
          Thickness · {weight} px
          <input type="range" value={weight} min={1} max={7} onChange={(e) => size(+e.target.value)} />
        </label>
      </div>
      <p className="dsp-muted">
        This arrow follows the layers when they move. Use Prototype to make the interaction clickable.
      </p>
      <div className="dsp-actions">
        <button
          className="secondary"
          onClick={() => {
            from(b)
            to(a)
          }}
        >
          Reverse
        </button>
        <button
          className="primary"
          disabled={a === b}
          onClick={() =>
            insert([
              layer(
                'arrow',
                page,
                { x: 0, y: 0, w: 100, h: 1 },
                { fromId: a, toId: b, stroke, weight, name: 'Flow arrow' },
              ),
            ])
          }
        >
          Connect layers
        </button>
      </div>
    </div>
  )
}

function Styler({ scene, page, picked, rows, apply, close }: PluginProps) {
  const list = scene.layers.filter((l) => l.styleName)
  const styles = Array.from(new Map(list.map((l) => [l.styleName, l])).values())
  const colors = [
    ...new Set(
      rows
        .flatMap((l) => [l.fill, l.stroke, l.overlay ?? ''])
        .filter(Boolean)
        .map((v) => v.toLowerCase()),
    ),
  ]
  const [old, select] = useState(colors[0] || '#ffffff'),
    [next, change] = useState('#6761ee')
  const [name, rename] = useState(picked[0]?.styleName || '')
  const ids = picked.filter((l) => !locked(rows, l) && !l.source).map((l) => l.id)
  const source = picked[0]
  function update(existing?: Layer) {
    const label = existing?.styleName ?? name.trim()
    const values = { ...styleOf(existing ?? source), styleName: label }
    apply((s) => {
      for (const row of s.layers)
        if (
          (ids.includes(row.id) || (!existing && row.styleName === label)) &&
          !row.source &&
          !locked(s.layers, row)
        )
          Object.assign(row, values)
    })
    close()
  }
  return (
    <div className="dsp-columns">
      <div className="dsp-stack">
        <b>File styles</b>
        {styles.map((l) => (
          <button
            key={l.styleName}
            className="dsp-style"
            disabled={!ids.length}
            onClick={() => update(l)}
          >
            <i style={{ background: l.fill || l.stroke }} />
            {l.styleName}
            <span className="spacer" />
            Apply
          </button>
        ))}
        {source && ids.length === 1 && ids[0] === source.id ? (
          <>
            <label className="dsp-field">
              Style name
              <input
                value={name}
                onChange={(e) => rename(e.target.value)}
                maxLength={60}
                placeholder="Primary button"
              />
            </label>
            <button className="secondary" onClick={() => update()} disabled={!name.trim()}>
              {styles.some((l) => l.styleName === name.trim())
                ? 'Update matching layers'
                : 'Save selection as style'}
            </button>
            {source.styleName && (
              <button
                onClick={() => {
                  apply((s) => {
                    s.layers.find((l) => l.id === source.id)!.styleName = ''
                  })
                  close()
                }}
              >
                Detach style
              </button>
            )}
          </>
        ) : null}
        <small className="dsp-muted">
          Save one layer’s appearance as a named style. Update it here to change all unlocked layers
          using that style in this file.
        </small>
      </div>
      <div className="dsp-stack">
        <b>Page colors</b>
        {colors.length ? (
          <>
            <div className="dsp-swatches">
              {colors.map((c) => (
                <button
                  aria-label={c}
                  title={c}
                  onClick={() => select(c)}
                  key={c}
                  aria-pressed={old === c}
                  style={{ background: c }}
                />
              ))}
            </div>
            <Color title={'Replace ' + old.toUpperCase() + ' with'} value={next} set={change} />
            <button
              className="primary"
              disabled={old === next}
              onClick={() => {
                apply((s) =>
                  replace(
                    s.layers.filter((l) => l.page === page),
                    old,
                    next,
                  ),
                )
                close()
              }}
            >
              Replace on this page
            </button>
            <p className="dsp-muted">Updates matching fills, strokes and overlays on unlocked layers.</p>
          </>
        ) : (
          <p className="dsp-muted">Draw a layer to start a palette.</p>
        )}
      </div>
    </div>
  )
}
const presets = [
  ['Porcelain', '#ffffff', '#d4d8e7', 14, true],
  ['Indigo', '#5753d7', '', 10, false],
  ['Apricot', '#ffc399', '#dd8254', 24, false],
  ['Ink', '#1c2233', '', 8, true],
  ['Mint', '#caf5e8', '#74d7bc', 16, false],
  ['Outline', '', '#5151be', 10, false],
] as const
function Effects({ tool, picked, scene, rows, apply, images, close }: PluginProps) {
  const items = picked.filter((l) => !locked(rows, l) && !l.source)
  const l = items[0]
  const [x, sx] = useState(l?.skewX ?? -12),
    [y, sy] = useState(l?.skewY ?? 0)
  const [color, fill] = useState(l?.overlay || '#675cfa'),
    [opacity, tint] = useState(l?.tint ?? 40)
  const [preset, set] = useState(0)
  const [name, bg, border, radius, shadow] = presets[preset]
  const empty = !items.length
  const ids = items.map((i) => i.id)
  const patch = (row: Layer, reset = false): Partial<Layer> => {
    if (tool === 'overlay') return { overlay: reset ? '' : color, tint: reset ? 0 : opacity }
    if (tool === 'skew') return { skewX: reset ? 0 : x, skewY: reset ? 0 : y }
    const line = row.kind === 'line' || row.kind === 'arrow' || (row.path && !row.fill)
    if (line) return { stroke: bg || border, weight: 2, shadow }
    if (row.kind === 'text') return { fill: bg || border, bold: 620 }
    return { fill: bg, stroke: border, weight: 1, radius, shadow, opacity: 100 }
  }
  function save(reset = false) {
    apply((s) => {
      for (const row of s.layers) if (ids.includes(row.id)) Object.assign(row, patch(row, reset))
    })
    close()
  }
  const all = scene.layers.map((row) => (ids.includes(row.id) ? { ...row, ...patch(row) } : row))
  const degenerate = Math.abs(1 - Math.tan((x * Math.PI) / 180) * Math.tan((y * Math.PI) / 180)) < 0.025
  return (
    <div className="dsp-columns">
      {empty ? (
        <div className="dsp-stage">Select an unlocked layer to preview this effect.</div>
      ) : (
        <Preview layers={all} images={images} ids={ids} />
      )}
      <div className="dsp-stack">
        {tool === 'skew' ? (
          <>
            <label className="dsp-field">
              Horizontal · {x}°
              <input type="range" value={x} onChange={(e) => sx(+e.target.value)} min={-60} max={60} />
            </label>
            <label className="dsp-field">
              Vertical · {y}°
              <input type="range" value={y} onChange={(e) => sy(+e.target.value)} min={-60} max={60} />
            </label>
            {degenerate && (
              <p className="dsp-error">Choose a different angle to keep the layer visible.</p>
            )}
          </>
        ) : tool === 'overlay' ? (
          <>
            <Color title="Overlay color" value={color} set={fill} />
            <label className="dsp-field">
              Strength · {opacity}%
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => tint(+e.target.value)}
              />
            </label>
          </>
        ) : (
          <div className="dsp-presets">
            {presets.map(([key, c, d, r, s], i) => (
              <button key={key} onClick={() => set(i)} aria-pressed={name === key}>
                <i
                  style={{
                    background: c,
                    border: '1px solid ' + (d || 'transparent'),
                    borderRadius: r,
                    boxShadow: s ? '0 4px 10px #181e4126' : 'none',
                  }}
                />
                {key}
                {i === preset && <Check size={12} />}
              </button>
            ))}
          </div>
        )}
        <p className="dsp-muted">
          {items.length
            ? items.length +
              ' unlocked layer' +
              (items.length === 1 ? '' : 's') +
              ' selected. Changes can be undone.'
            : 'Select a layer on the canvas and reopen this tool.'}
        </p>
        <div className="dsp-actions">
          {tool !== 'presets' && (
            <button className="secondary" disabled={empty} onClick={() => save(true)}>
              Reset
            </button>
          )}
          <button
            className="primary"
            disabled={empty || (tool === 'skew' && degenerate)}
            onClick={() => save()}
          >
            Apply {tool === 'presets' ? 'style' : tool}
          </button>
        </div>
      </div>
    </div>
  )
}
export default function Styles(p: PluginProps) {
  const Panel =
    p.tool === 'flow' ? Flow : p.tool === 'styler' ? Styler : p.tool === 'contrast' ? Contrast : Effects
  return (
    <div className="dsp-pad">
      <Panel {...p} />
    </div>
  )
}
