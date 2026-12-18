import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Plus } from 'lucide-react'
import { edgeSample, keyColor, toHex } from './cutout'
import type { PluginProps } from '../context'

type Stroke = { restore: boolean; size: number; points: [number, number][] }
// Store normalized strokes so a small preview and the final PNG use the same mask.
function refine(data: ImageData, original: ImageData, strokes: Stroke[]) {
  if (!strokes.length) return
  const mask = document.createElement('canvas')
  const w = (mask.width = data.width),
    h = (mask.height = data.height)
  const ctx = mask.getContext('2d')!
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const stroke of strokes) {
    ctx.strokeStyle = stroke.restore ? 'white' : 'black'
    ctx.lineWidth = Math.max(1, (Math.min(w, h) * stroke.size) / 100)
    ctx.beginPath()
    const [x, y] = stroke.points[0]
    // A pointer tap can have no path length. Draw the first dab explicitly.
    ctx.fillStyle = ctx.strokeStyle
    ctx.arc(x * w, y * h, ctx.lineWidth / 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(x * w, y * h)
    for (const [u, v] of stroke.points) ctx.lineTo(u * w, v * h)
    ctx.stroke()
  }
  const pixels = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < pixels.length; i += 4)
    if (pixels[i]) {
      const coverage = pixels[i] / 255
      data.data[i] = data.data[i] * (1 - coverage) + original.data[i] * (pixels[i - 3] / 255) * coverage
    }
}

function sample(img: HTMLImageElement, preview = false) {
  const canvas = document.createElement('canvas')
  const w = img.naturalWidth,
    h = img.naturalHeight
  const factor = Math.min(1, (preview ? 640 : 4096) / Math.max(w, h), Math.sqrt(4000000 / (w * h)))
  canvas.width = Math.max(1, Math.floor(w * factor))
  canvas.height = Math.max(1, Math.floor(h * factor))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return { canvas, ctx, data: ctx.getImageData(0, 0, canvas.width, canvas.height) }
}

export default function Background({ picked, rows, images, place }: PluginProps) {
  const choices = rows.filter((l) => l.kind === 'image' && !l.source && !l.hidden && images.has(l.image))
  const [id, setId] = useState(choices.find((l) => picked.includes(l))?.id ?? choices[0]?.id)
  const [file, setFile] = useState<HTMLImageElement>()
  const image = file ?? images.get(choices.find((l) => l.id === id)?.image ?? '')
  const [tone, select] = useState('')
  const [color, tint] = useState('#ffffff')
  const [edges, limit] = useState(true)
  const [amount, tune] = useState(38)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [count, measure] = useState(0)
  const [compare, toggle] = useState(false)
  const [mode, tool] = useState('Sample')
  const [size, resize] = useState(10)
  const [strokes, draw] = useState<Stroke[]>([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const original = useRef<ImageData | null>(null)

  useEffect(() => {
    if (!image || !canvas.current) return
    const { data } = sample(image, true)
    original.current = new ImageData(data.data.slice(), data.width, data.height)
    const pickedColor = tone || edgeSample(data)
    tint(pickedColor)
    const removed = keyColor(data, pickedColor, amount, edges)
    refine(data, original.current, strokes)
    measure(removed + strokes.length)
    const out = canvas.current
    out.width = data.width
    out.height = data.height
    out.style.setProperty('--dsa-ratio', String(data.width / data.height))
    out.getContext('2d')!.putImageData(compare ? original.current : data, 0, 0)
  }, [image, tone, edges, amount, compare, strokes])

  async function open(input: File) {
    report('')
    if (!/^image\/(webp|png|jpeg)$/.test(input.type) || input.size > 10485760)
      return report('Choose a PNG, JPEG or WebP image up to 10 MB.')
    wait(true)
    const url = URL.createObjectURL(input)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      setFile(img)
      draw([])
      select('')
      toggle(false)
    } catch {
      report('The photo could not be opened. Try another image.')
    } finally {
      wait(false)
      URL.revokeObjectURL(url)
    }
  }

  async function save() {
    if (!image || busy) return
    wait(true)
    report('')
    try {
      const { data, canvas, ctx } = sample(image)
      const input = strokes.length ? ctx.getImageData(0, 0, data.width, data.height) : null
      if (!keyColor(data, color, amount, edges) && !input)
        throw Error('No background pixels found. Try another color or tolerance.')
      if (input) refine(data, input, strokes)
      if (!data.data.some((v, i) => i % 4 === 3 && v > 0))
        throw Error('The entire image is transparent. Restore the subject or reduce tolerance.')
      ctx.putImageData(data, 0, 0)
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!png || png.size > 10485760) throw Error('This PNG exceeds 10 MB. Use a smaller image.')
      await place(new File([png], 'Cutout.png', { type: 'image/png' }))
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not insert this cutout.')
    } finally {
      wait(false)
    }
  }

  return (
    <>
      <div className="dsa-row">
        {choices.length > 0 && (
          <select
            aria-label="Image layer"
            disabled={busy}
            value={file ? '' : id}
            onChange={(e) => {
              setId(e.target.value)
              draw([])
              setFile(undefined)
              select('')
              report('')
              toggle(false)
            }}
          >
            {file && (
              <option value="" disabled>
                Local image
              </option>
            )}
            {choices.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        <label className="secondary dsa-file">
          <ImagePlus />
          Choose photo
          <input
            type="file"
            disabled={busy}
            aria-label="Choose photo"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              if (f) void open(f)
              e.currentTarget.value = ''
            }}
          />
        </label>
      </div>
      {!image ? (
        <div className="dsa-empty">
          Select an image layer or choose a photo. Solid backgrounds work best.
        </div>
      ) : (
        <div className="dsa-split">
          <div className="dsa-config">
            <div className="dsa-checkers">
              <canvas
                aria-label="Cutout preview"
                ref={canvas}
                style={{ touchAction: mode === 'Sample' ? 'auto' : 'none' }}
                onPointerDown={(e) => {
                  if (mode === 'Sample' || busy || compare || !e.isPrimary || e.button !== 0) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  const rect = e.currentTarget.getBoundingClientRect()
                  draw((previous) => [
                    ...previous,
                    {
                      restore: mode === 'Restore',
                      size,
                      points: [
                        [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height],
                      ],
                    },
                  ])
                }}
                onPointerMove={(e) => {
                  if (
                    !e.currentTarget.hasPointerCapture(e.pointerId) ||
                    !e.isPrimary ||
                    mode === 'Sample' ||
                    compare
                  )
                    return
                  const rect = e.currentTarget.getBoundingClientRect()
                  const xy: [number, number] = [
                    (e.clientX - rect.left) / rect.width,
                    (e.clientY - rect.top) / rect.height,
                  ]
                  draw((previous) => {
                    const last = previous.at(-1)
                    return last
                      ? [...previous.slice(0, -1), { ...last, points: [...last.points, xy] }]
                      : previous
                  })
                }}
                onClick={(e) => {
                  if (mode !== 'Sample') return
                  const rect = e.currentTarget.getBoundingClientRect(),
                    source = original.current
                  if (!source) return
                  const x = Math.min(
                    source.width - 1,
                    Math.floor(((e.clientX - rect.x) * source.width) / rect.width),
                  )
                  const y = Math.min(
                    source.height - 1,
                    Math.floor(((e.clientY - rect.y) * source.height) / rect.height),
                  )
                  const i = 4 * (y * source.width + x)
                  if (source.data[i + 3])
                    select(toHex([source.data[i], source.data[i + 1], source.data[i + 2]]))
                }}
              />
            </div>
            <div className="dsa-row">
              {['Sample', 'Erase', 'Restore'].map((name) => (
                <button
                  type="button"
                  className="dsa-brush"
                  key={name}
                  aria-pressed={mode === name}
                  onClick={() => {
                    tool(name)
                    toggle(false)
                  }}
                >
                  {name}
                </button>
              ))}
              <button
                type="button"
                className="text-link"
                disabled={!strokes.length}
                onClick={() => draw((s) => s.slice(0, -1))}
              >
                Undo
              </button>
            </div>
          </div>
          <div className="dsa-config">
            <strong>Background color</strong>
            {mode === 'Sample' ? (
              <p className="dsa-muted">
                Click the preview to sample a color. Use the brushes for fine details.
              </p>
            ) : (
              <label>
                Brush size
                <span className="spacer" />
                {size}%
                <input
                  aria-label="Brush size"
                  type="range"
                  min={1}
                  max={35}
                  value={size}
                  onChange={(e) => resize(+e.target.value)}
                />
              </label>
            )}
            <div className="dsa-row">
              <input
                type="color"
                value={color}
                aria-label="Background color"
                onChange={(e) => select(e.target.value)}
              />
              <span>{color}</span>
              <button type="button" className="text-link" onClick={() => select('')}>
                Auto
              </button>
            </div>
            <label>
              Tolerance
              <span className="spacer" />
              {amount}
              <input
                type="range"
                min={0}
                max={240}
                value={amount}
                onChange={(e) => tune(+e.target.value)}
              />
            </label>
            <label>
              <input type="checkbox" checked={edges} onChange={(e) => limit(e.target.checked)} />
              From edges only
            </label>
            <label>
              <input type="checkbox" checked={compare} onChange={(e) => toggle(e.target.checked)} />
              Show original
            </label>
            {!count && <small>Increase tolerance or choose a different color to remove pixels.</small>}
          </div>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      <div className="dsa-footer">
        <span className="dsa-muted">Processed locally · New PNG layer, up to 4 MP</span>
        <span className="spacer" />
        <button className="primary" type="button" onClick={save} disabled={!image || busy || !count}>
          <Plus />
          Insert cutout
        </button>
      </div>
    </>
  )
}
