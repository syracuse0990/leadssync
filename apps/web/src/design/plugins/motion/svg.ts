import { center, clamp } from '../../scene'
import { paint } from '../../render'
import type { Layer } from '../../types'
import { END, base, type Clip, type Keyframe } from './timeline'

const color = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : 'none')
// These cubic Beziers have linear x and the same y as the canvas easing functions.
const splines = {
  linear: '0 0 1 1',
  in: '0.333333 0 0.666667 0.333333',
  out: '0.333333 0.666667 0.666667 1',
  smooth: '0.333333 0 0.666667 1',
}

function animate(layer: Layer, keys: Keyframe[], duration: number, shape: string) {
  if (!keys.length) return shape
  const frames = [...keys]
  if (frames[0].at > 0) frames.unshift(base(0, frames[0]))
  if (frames[frames.length - 1].at < END) frames.push(base(END, frames[frames.length - 1]))
  const times = frames.map((k) => k.at / END).join(';')
  const curves = frames
    .slice(1)
    .map((k) => splines[k.ease])
    .join(';')
  const attributes = `keyTimes="${times}" calcMode="spline" keySplines="${curves}" dur="${duration}ms" repeatCount="indefinite"`
  const transform = (type: string, values: string) =>
    `<animateTransform attributeName="transform" type="${type}" ${attributes} values="${values}"/>`
  const point = center(layer)
  const translate = transform(
    'translate',
    frames.map((k) => `${point.x + k.x} ${point.y + k.y}`).join(';'),
  )
  const rotate = transform('rotate', frames.map((k) => k.angle).join(';'))
  const scale = transform('scale', frames.map((k) => k.scale / 100).join(';'))
  const alpha = `<animate attributeName="opacity" ${attributes} values="${frames.map((k) => k.opacity / 100).join(';')}"/>`
  return `<g>${alpha}${translate}<g>${rotate}<g>${scale}<g transform="translate(${-point.x} ${-point.y})">${shape}</g></g></g></g>`
}

// Keep geometry in vectors. Embed text and photos once, so viewing an export
// requires neither LeadsSync access nor the fonts installed in the editor.
export function animatedSvg(clip: Clip, w: number, h: number) {
  const { box: b, images } = clip
  const byId = new Map(clip.layers.map((l) => [l.id, l]))
  const children = new Map<string, Layer[]>()
  for (const row of clip.layers) {
    if (!children.has(row.parent)) children.set(row.parent, [])
    children.get(row.parent)!.push(row)
  }
  let count = 0,
    pixels = 0,
    length = 0
  const over = () => Error('This SVG is too large. Choose a smaller frame or export MP4.')
  const defs: string[] = []
  function raster(l: Layer) {
    const canvas = document.createElement('canvas')
    const scale = Math.min(2, 1920 / Math.max(l.w, l.h))
    canvas.width = Math.ceil(l.w * scale)
    canvas.height = Math.ceil(l.h * scale)
    pixels += canvas.width * canvas.height
    if (pixels > 24000000) throw over()
    const ctx = canvas.getContext('2d')!
    ctx.scale(canvas.width / l.w, canvas.height / l.h)
    ctx.translate(-l.x, -l.y)
    const copy = { ...l, angle: 0, skewX: 0, skewY: 0, opacity: 100, shadow: false, clip: false }
    paint(ctx, [copy], [copy], images)
    const encoded = canvas.toDataURL('image/png')
    canvas.width = 0
    return `<image x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" preserveAspectRatio="none" href="${encoded}"/>`
  }
  function draw(l: Layer, depth = 0): string {
    if (l.hidden || depth > 32) return ''
    if (++count > 15000) throw over()
    const index = count
    const c = center(l)
    const main = byId.get(l.source)
    let artwork: string
    if (main?.component && !main.source) {
      artwork = `<g transform="translate(${l.x} ${l.y}) scale(${l.w / main.w} ${l.h / main.h}) translate(${-main.x} ${-main.y})">${draw(main, depth + 1)}</g>`
    } else {
      const rx = Math.min(l.w / 2, l.h / 2, l.radius)
      const rect = `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="${rx}"/>`
      let outline = rect
      if (l.kind === 'ellipse')
        outline = `<ellipse cx="${c.x}" cy="${c.y}" rx="${l.w / 2}" ry="${l.h / 2}"/>`
      if (l.path && l.kind === 'rect' && /^[MmLlHhVvCcSsQqTtAaZz0-9.,\sEe+-]+$/.test(l.path)) {
        outline = `<path transform="translate(${l.x} ${l.y}) scale(${l.w / 24} ${l.h / 24})" d="${l.path}"/>`
      }
      const line = l.kind === 'line' || l.kind === 'arrow'
      if (line) {
        const start = l.flip ? l.y + l.h : l.y,
          end = l.flip ? l.y : l.y + l.h
        const x = l.x + l.w
        let d = `M${l.x} ${start}L${x} ${end}`
        if (l.kind === 'arrow') {
          const angle = Math.atan2(end - start, l.w)
          const length = Math.max(9, 4 * l.weight)
          for (const dir of [-1, 1])
            d += `M${x} ${end}L${x - length * Math.cos(angle + 0.48 * dir)} ${end - length * Math.sin(angle + 0.48 * dir)}`
        }
        outline = `<path d="${d}"/>`
      }
      artwork =
        l.kind === 'image' || l.kind === 'text'
          ? raster(l)
          : `<g fill="${line ? 'none' : color(l.fill)}" stroke="${color(l.stroke)}" stroke-width="${l.weight}" stroke-linecap="round" stroke-linejoin="round">${outline}</g>`
      if (l.shadow) artwork = `<g filter="url(#shadow)">${artwork}</g>`
      length += artwork.length
      if (length > 24000000) throw over()
      let descendants =
        children
          .get(l.id)
          ?.map((child) => draw(child, depth + 1))
          .join('') ?? ''
      if (descendants && l.clip) {
        defs.push(`<clipPath id="clip${index}">${outline}</clipPath>`)
        descendants = `<g clip-path="url(#clip${index})">${descendants}</g>`
      }
      artwork += descendants
      if (l.overlay && l.tint && l.kind !== 'text' && l.kind !== 'image') {
        const fill = line || (l.path && !l.fill) ? 'none' : color(l.overlay)
        const stroke = (line || l.path) && l.stroke ? color(l.overlay) : 'none'
        const overlay = `<g opacity="${clamp(l.tint / 100, 0, 1)}" fill="${fill}" stroke="${stroke}" stroke-width="${l.weight}" stroke-linecap="round" stroke-linejoin="round">${outline}</g>`
        length += overlay.length
        artwork += overlay
      }
    }
    const kx = Math.tan(((l.skewX || 0) * Math.PI) / 180),
      ky = Math.tan(((l.skewY || 0) * Math.PI) / 180)
    const transform = `translate(${c.x} ${c.y}) rotate(${l.angle}) matrix(1 ${ky} ${kx} 1 0 0) translate(${-c.x} ${-c.y})`
    const shape = `<g transform="${transform}" opacity="${clamp(l.opacity / 100, 0, 1)}">${artwork}</g>`
    const output = animate(l, clip.tracks.get(l.id) ?? [], clip.duration, shape)
    length += output.length - artwork.length
    if (length > 24000000) throw over()
    return output
  }
  const body = clip.roots.map((l) => draw(l)).join('')
  const filter =
    '<filter id="shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="5" stdDeviation="6.5" flood-color="#111629" flood-opacity="0.2"/></filter>'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${w}" height="${h}"><defs>${filter}${defs.join('')}</defs><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${color(clip.background)}"/>${body}</svg>`
  return new Blob([svg], { type: 'image/svg+xml' })
}
