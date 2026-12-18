import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { fit, paint, type Images } from '../../render'
import type { Layer } from '../../types'
import type { PluginProps } from '../context'
import { stories, illustration, mockup, devices, type Device, type Story } from './art'

function Preview({
  layers,
  props,
  large = false,
}: {
  layers: Layer[]
  props: PluginProps
  large?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const images: Images = props.images
    const { x, y, zoom } = fit(layers[0], canvas.width, canvas.height, large ? 8 : 12, 10)
    ctx.save()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.translate(x, y)
    ctx.scale(zoom, zoom)
    paint(ctx, [...props.scene.layers, ...layers], [layers[0]], images)
    ctx.restore()
  })
  return <canvas ref={ref} width={large ? 840 : 480} height={large ? 640 : 360} aria-hidden="true" />
}

export function Illustrations(props: PluginProps) {
  const [selected, set] = useState<Story>('Deep work')
  const [color, tint] = useState('#6554df')
  const [wash, toggle] = useState(true)
  const options = useMemo(
    () =>
      stories.map((name) => ({
        name,
        layers: illustration(name, color, wash, props.page, props.center),
      })),
    [color, wash, props.page, props.center],
  )
  const choice = options.find((opt) => opt.name === selected)!
  return (
    <>
      <div className="dsa-row">
        <label>
          Accent
          <input type="color" value={color} onChange={(e) => tint(e.target.value)} />
        </label>
        <div className="dsa-row">
          {['#6554df', '#e15553', '#3366dd', '#0b8972', '#9455b0'].map((value) => (
            <button
              key={value}
              type="button"
              aria-label={'Use ' + value}
              className="dsa-palette"
              style={{ backgroundColor: value }}
              aria-pressed={value === color}
              onClick={() => tint(value)}
            />
          ))}
        </div>
        <span className="spacer" />
        <label>
          <input type="checkbox" checked={wash} onChange={(e) => toggle(e.target.checked)} />
          Backdrop
        </label>
      </div>
      <div className="dsa-stories">
        {options.map(({ name, layers }) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === selected}
            onClick={() => set(name)}
            onDoubleClick={() => props.insert(layers)}
          >
            <Preview layers={layers} props={props} />
            {name}
          </button>
        ))}
      </div>
      <div className="dsa-footer">
        <span className="dsa-muted">{choice.layers.length - 1} editable shapes in one group</span>
        <span className="spacer" />
        <button type="button" className="primary" onClick={() => props.insert(choice.layers)}>
          <Plus />
          Insert illustration
        </button>
      </div>
    </>
  )
}

export function Mockups(props: PluginProps) {
  const sources = props.rows.filter((l) => !l.hidden && (l.kind === 'image' || l.kind === 'frame'))
  const first =
    sources.find((l) => props.picked.includes(l)) ?? sources.find((l) => !l.parent) ?? sources[0]
  const [target, choose] = useState(first?.id ?? '')
  const source = sources.find((l) => l.id === target)
  const [device, set] = useState<Device>(first && first.w > first.h ? 'Laptop' : 'Phone')
  const [color, tint] = useState('#e7e5fb')
  const [light, toggle] = useState(false)
  const layers = useMemo(
    () => mockup(props.scene, source, props.page, props.center, device, light, color),
    [props.scene, props.page, props.center, source, device, light, color],
  )
  return (
    <>
      <div className="dsa-split">
        <div className="dsa-device">
          <Preview layers={layers} props={props} large />
        </div>
        <div className="dsa-config">
          <label>
            Screen
            <select
              aria-label="Screen"
              value={source?.id ?? ''}
              onChange={(e) => {
                choose(e.target.value)
                const next = sources.find((s) => s.id === e.target.value)
                if (next) set(next.w > next.h ? 'Laptop' : 'Phone')
              }}
            >
              <option value="">Blank screen</option>
              {sources.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Device
            <select aria-label="Device" value={device} onChange={(e) => set(e.target.value as Device)}>
              {devices.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Backdrop
            <input type="color" value={color} onChange={(e) => tint(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={light} onChange={(e) => toggle(e.target.checked)} />
            Light bezel
          </label>
          <span className="dsa-muted">
            {source
              ? 'The device fits your design. Its screen is an editable copy.'
              : 'Add a design inside the new Screen frame or choose an existing frame or image.'}
          </span>
        </div>
      </div>
      <div className="dsa-footer">
        <span className="dsa-muted">
          {Math.round(layers[0].w)} × {Math.round(layers[0].h)} px
        </span>
        <span className="spacer" />
        <button className="primary" type="button" onClick={() => props.insert(layers)}>
          <Plus />
          Insert mockup
        </button>
      </div>
    </>
  )
}
