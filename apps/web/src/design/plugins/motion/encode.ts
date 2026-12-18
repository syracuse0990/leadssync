import { END, renderTime, type Clip } from './timeline'
import { animatedSvg } from './svg'
import type { Box } from '../../engine'

export type Format = 'mp4' | 'gif' | 'svg'
export function outputSize(box: Box, format: Format) {
  const limit = format === 'gif' ? 640 : format === 'mp4' ? 1280 : 1920
  const scale = Math.min(1, limit / Math.max(box.w, box.h))
  const pixels = (n: number) =>
    format === 'mp4' ? Math.max(2, Math.round((n * scale) / 2) * 2) : Math.max(1, Math.round(n * scale))
  return { width: pixels(box.w), height: pixels(box.h) }
}
export async function encodeMotion(
  clip: Clip,
  format: Format,
  signal: AbortSignal,
  progress: (pct: number) => void,
) {
  const { width, height } = outputSize(clip.box, format)
  if (!clip.tracks.size) throw Error('Animate a layer with a preset or add a keyframe first.')
  if (clip.visible.some((l) => l.kind === 'image' && !clip.images.has(l.image)))
    throw Error('An image is still loading. Try exporting again when it appears.')
  signal.throwIfAborted()
  if (format === 'svg') return animatedSvg(clip, width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: format === 'gif' })!
  const duration = clip.duration / 1000
  const count = Math.max(2, Math.round(duration * (format === 'gif' ? 12 : 24)))
  const step = duration / count
  const visit = async (i: number) => {
    signal.throwIfAborted()
    renderTime(ctx, clip, (i * END) / (count - 1))
    progress(Math.floor((100 * (i + 1)) / count))
    if (i % 3 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  try {
    if (format === 'gif') {
      const { GIFEncoder, quantize, applyPalette } = await import('gifenc')
      const encoder = GIFEncoder()
      for (let i = 0; i < count; i++) {
        await visit(i)
        const { data } = ctx.getImageData(0, 0, width, height)
        const palette = quantize(data, 256, { format: 'rgb444' })
        // GIF delays are centiseconds. Round absolute timestamps to avoid drift.
        const delay = 10 * (Math.round((i + 1) * step * 100) - Math.round(i * step * 100))
        encoder.writeFrame(applyPalette(data, palette, 'rgb444'), width, height, {
          palette,
          delay,
          repeat: 0,
        })
      }
      encoder.finish()
      return new Blob([encoder.bytes()], { type: 'image/gif' })
    }
    const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo, QUALITY_HIGH } =
      await import('mediabunny')
    if (
      !(await canEncodeVideo('avc', {
        width,
        height,
        quality: QUALITY_HIGH,
        frameRate: count / duration,
      }))
    )
      throw Error('MP4 needs an H.264 encoder. Try Chrome or Edge over HTTPS, or choose GIF or SVG.')
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    })
    const source = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_HIGH })
    output.addVideoTrack(source, { frameRate: count / duration })
    await output.start()
    try {
      for (let i = 0; i < count; i++) {
        await visit(i)
        await source.add(i * step, step)
      }
      await output.finalize()
      if (!output.target.buffer?.byteLength) throw Error('The MP4 encoder produced an empty file.')
      return new Blob([output.target.buffer], { type: 'video/mp4' })
    } catch (error) {
      if (output.state === 'started') await output.cancel().catch(() => {})
      throw error
    }
  } finally {
    canvas.width = 0
  }
}
