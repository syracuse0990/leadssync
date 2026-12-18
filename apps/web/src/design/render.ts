import type { Box, Point } from './engine'
import type { Layer, Scene, View } from './types'
import { bounds, center, children, clamp, roots } from './scene'
import type { StudioStorage } from './storage'

export type Images = Map<string, HTMLImageElement>
type Ctx = CanvasRenderingContext2D
export const fontNames = [
  'Inter Variable',
  'Arial',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Verdana',
  'Trebuchet MS',
]
export const fontFamily = (font: string) =>
  fontNames.includes(font) ? '"' + font + '", sans-serif' : 'sans-serif'
export function fit(box: Box, w: number, h: number, margin = 72, limit = 2): View {
  const zoom = clamp(
    Math.min(limit, Math.max(20, w - margin * 2) / box.w, Math.max(20, h - margin * 2) / box.h),
    0.01,
    12,
  )
  return { x: w / 2 - center(box).x * zoom, y: h / 2 - center(box).y * zoom, zoom }
}
export function canvasPoint(view: View, p: Point) {
  return { x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }
}
export function world(view: View, p: Point) {
  return { x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom }
}
export function zoomAt(v: View, p: Point, factor: number) {
  const target = world(v, p)
  const zoom = clamp(v.zoom * factor, 0.01, 16)
  return { x: p.x - target.x * zoom, y: p.y - target.y * zoom, zoom }
}
export function paintText(ctx: Ctx, l: Layer) {
  const lineHeight = l.size * 1.25
  ctx.font = l.bold + ' ' + l.size + 'px ' + fontFamily(l.font)
  ctx.textBaseline = 'middle'
  ctx.textAlign = l.align
  ctx.fillStyle = l.fill || 'transparent'
  const x = l.x + (l.align === 'right' ? l.w : l.align === 'center' ? l.w / 2 : 0)
  let y = l.y + lineHeight / 2
  function draw(str: string) {
    if (y <= l.y + l.h + lineHeight * 0.15) ctx.fillText(str, x, y)
    y += lineHeight
  }
  for (const part of l.text.split('\n')) {
    let line = ''
    for (const word of part.split(/(\s+)/)) {
      if (line && ctx.measureText(line + word).width > l.w) {
        draw(line.trimEnd())
        line = word.trimStart()
      } else line += word
      if (line.length > 1 && ctx.measureText(line).width > l.w) {
        let chunk = ''
        for (const c of line) {
          if (chunk && ctx.measureText(chunk + c).width > l.w) {
            draw(chunk)
            chunk = ''
          }
          chunk += c
        }
        line = chunk
      }
    }
    draw(line)
  }
}

function shape(ctx: Ctx, l: Layer, images: Images) {
  if (l.path && l.kind === 'rect') {
    ctx.save()
    ctx.translate(l.x, l.y)
    ctx.scale(l.w / 24, l.h / 24)
    const path = new Path2D(l.path)
    if (l.fill) {
      ctx.fillStyle = l.fill
      ctx.fill(path)
    }
    if (l.stroke && l.weight) {
      ctx.strokeStyle = l.stroke
      ctx.lineWidth = l.weight
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.stroke(path)
    }
    ctx.restore()
    return
  }
  ctx.beginPath()
  if (l.kind === 'ellipse')
    ctx.ellipse(l.x + l.w / 2, l.y + l.h / 2, l.w / 2, l.h / 2, 0, 0, 2 * Math.PI)
  else if (l.kind === 'line' || l.kind === 'arrow') {
    const a = l.flip ? l.y + l.h : l.y,
      b = l.flip ? l.y : l.y + l.h
    ctx.moveTo(l.x, a)
    ctx.lineTo(l.x + l.w, b)
    if (l.kind === 'arrow') {
      const angle = Math.atan2(b - a, l.w),
        len = Math.max(9, 4 * l.weight)
      for (const dir of [-1, 1]) {
        ctx.moveTo(l.x + l.w, b)
        ctx.lineTo(
          l.x + l.w - len * Math.cos(angle + 0.48 * dir),
          b - len * Math.sin(angle + 0.48 * dir),
        )
      }
    }
  } else ctx.roundRect(l.x, l.y, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2))
  ctx.save()
  if (l.shadow) {
    const scale = Math.hypot(ctx.getTransform().a, ctx.getTransform().b)
    ctx.shadowColor = '#11162933'
    ctx.shadowOffsetY = 5 * scale
    ctx.shadowBlur = Math.min(120, 13 * scale)
  }
  if (l.fill && l.kind !== 'text' && l.kind !== 'line' && l.kind !== 'arrow') {
    ctx.fillStyle = l.fill
    ctx.fill()
  }
  if (l.kind === 'image' || l.kind === 'text') {
    ctx.save()
    ctx.clip()
    if (l.kind === 'text') paintText(ctx, l)
    else {
      const img = images.get(l.image)
      if (img) {
        const k = Math.max(l.w / img.naturalWidth, l.h / img.naturalHeight)
        const w = img.naturalWidth * k,
          h = img.naturalHeight * k
        ctx.drawImage(img, l.x + (l.w - w) / 2, l.y + (l.h - h) / 2, w, h)
      } else {
        ctx.fillStyle = '#dae0ed'
        ctx.fillRect(l.x, l.y, l.w, l.h)
      }
    }
    ctx.restore()
  }
  if (l.stroke && l.weight && l.kind !== 'text') {
    ctx.lineWidth = l.weight
    ctx.strokeStyle = l.stroke
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
  ctx.restore()
  if (l.clip) ctx.clip()
}

export function paint(
  ctx: Ctx,
  layers: Layer[],
  list: Layer[],
  images: Images,
  skip?: string,
  transform?: (ctx: CanvasRenderingContext2D, layer: Layer) => void,
) {
  const groups = new Map<string, Layer[]>()
  const byId = new Map(layers.map((l) => [l.id, l]))
  for (const l of layers) {
    if (!groups.has(l.parent)) groups.set(l.parent, [])
    groups.get(l.parent)!.push(l)
  }
  let budget = 15000
  function render(l: Layer, depth: number) {
    if (l.hidden || l.id === skip || depth > 32 || --budget < 0) return
    ctx.save()
    transform?.(ctx, l)
    ctx.globalAlpha *= clamp(l.opacity / 100, 0, 1)
    const c = center(l)
    if (l.angle) {
      ctx.translate(c.x, c.y)
      ctx.rotate((l.angle * Math.PI) / 180)
      ctx.translate(-c.x, -c.y)
    }
    if (l.skewX || l.skewY) {
      ctx.translate(c.x, c.y)
      ctx.transform(
        1,
        Math.tan(((l.skewY || 0) * Math.PI) / 180),
        Math.tan(((l.skewX || 0) * Math.PI) / 180),
        1,
        0,
        0,
      )
      ctx.translate(-c.x, -c.y)
    }
    const main = byId.get(l.source)
    if (main?.component && !main.source) {
      ctx.translate(l.x, l.y)
      ctx.scale(l.w / main.w, l.h / main.h)
      ctx.translate(-main.x, -main.y)
      render(main, depth + 1)
    } else {
      shape(ctx, l, images)
      groups.get(l.id)?.forEach((child) => render(child, depth + 1))
      if (l.overlay && l.tint) {
        ctx.save()
        ctx.globalAlpha *= l.tint / 100
        ctx.fillStyle = l.overlay
        ctx.strokeStyle = l.overlay
        if (l.kind === 'text' || l.path || l.kind === 'line' || l.kind === 'arrow') {
          shape(
            ctx,
            { ...l, fill: l.fill ? l.overlay : '', stroke: l.stroke ? l.overlay : '', shadow: false },
            images,
          )
        } else {
          ctx.beginPath()
          if (l.kind === 'ellipse') ctx.ellipse(c.x, c.y, l.w / 2, l.h / 2, 0, 0, Math.PI * 2)
          else ctx.roundRect(l.x, l.y, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2))
          ctx.fill()
        }
        ctx.restore()
      }
    }
    ctx.restore()
  }
  list.forEach((l) => render(l, 0))
}

export async function fetchImages(
  scene: Scene,
  storage: StudioStorage,
  project: string,
  images: Images,
) {
  const ids = [...new Set(scene.layers.map((l) => l.image).filter((id) => id && !images.has(id)))]
  await Promise.all(
    ids.map(async (id) => {
      images.set(id, await storage.image(project, id))
    }),
  )
}

export function preview(scene: Scene, images: Images) {
  const cvs = document.createElement('canvas')
  cvs.width = 420
  cvs.height = 264
  const ctx = cvs.getContext('2d')!
  const page =
    scene.pages.find((p) => scene.layers.some((l) => l.page === p.id && !l.hidden)) ?? scene.pages[0]
  const top = children(scene.layers.filter((l) => l.page === page.id && !l.hidden))
  ctx.fillStyle = page.background
  ctx.fillRect(0, 0, cvs.width, cvs.height)
  if (top.length) {
    const v = fit(bounds(top), cvs.width, cvs.height, 15, 2)
    ctx.translate(v.x, v.y)
    ctx.scale(v.zoom, v.zoom)
    paint(ctx, scene.layers, top, images)
  }
  for (const quality of [0.76, 0.54, 0.32, 0.16]) {
    const url = cvs.toDataURL('image/jpeg', quality)
    if (url.length < 49152) return url
  }
  return ''
}

export async function exportPng(
  scene: Scene,
  page: string,
  ids: string[],
  images: Images,
  scale: number,
) {
  const rows = scene.layers.filter((l) => l.page === page)
  const top = (ids.length ? roots(rows, ids) : children(rows)).filter((l) => !l.hidden)
  if (!top.length) throw Error('Choose a visible layer to export.')
  const b = bounds(top)
  if (b.w * scale > 12000 || b.h * scale > 12000 || b.w * b.h * scale * scale > 32000000)
    throw Error('Try a smaller scale or export one frame.')
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(b.w * scale)
  canvas.height = Math.ceil(b.h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.translate(-b.x, -b.y)
  paint(ctx, scene.layers, top, images)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('Unable to export this design.')))),
  )
}
