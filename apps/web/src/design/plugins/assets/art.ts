import { layer, branch, bounds, uid, locked, center, frameAt } from '../../scene'
import type { Layer, Scene } from '../../types'
import type { Point } from '../../engine'
import type { PluginProps } from '../context'

export function placement(props: PluginProps) {
  const target = props.picked.find(
    (item) => item.kind === 'frame' && !item.hidden && !item.source && !locked(props.rows, item),
  )
  const spot = target ? center(target) : props.center
  const parent = target ?? frameAt(props.rows, spot)
  return { spot, parent }
}

export const stories = ['Deep work', 'Lift off', 'Inbox zero', 'Secure access'] as const
export type Story = (typeof stories)[number]
export const devices = ['Phone', 'Laptop', 'Browser'] as const
export type Device = (typeof devices)[number]

const white = '#ffffff',
  ink = '#282547',
  sun = '#ffb933',
  rose = '#ff7d63',
  skin = '#f9b895'

export function illustration(name: Story, color: string, wash: boolean, page: string, point: Point) {
  const root = layer(
    'group',
    page,
    { x: Math.round(point.x - 200), y: Math.round(point.y - 160), w: 400, h: 320 },
    { name },
  )
  const layers = [root]
  const draw = (
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    options: Partial<Layer> = {},
  ) => {
    layers.push(
      layer(
        'rect',
        page,
        { x: root.x + x, y: root.y + y, w, h },
        { parent: root.id, name, fill, order: layers.length, ...options },
      ),
    )
  }
  const oval = (name: string, x: number, y: number, w: number, h: number, fill: string, opacity = 100) =>
    draw(name, x, y, w, h, fill, { kind: 'ellipse', opacity })
  const star = (x: number, y: number, r: number, fill: string) =>
    draw('Spark', x, y, r, r, fill, { path: 'M12 0Q12 11 24 12Q12 13 12 24Q11 13 0 12Q11 11 12 0Z' })
  const tick = (x: number, y: number, d: number) => {
    oval('Status', x, y, d, d, color)
    draw('Check', x, y, d, d, '', { path: 'M6 12L10 16L18 8', stroke: white, weight: 2.5 })
  }
  if (wash)
    draw('Backdrop', 0, 0, 400, 320, color, {
      opacity: 10,
      path: 'M1 15Q-1 6 6 6C13 6 10 1 17 1C24 1 24 12 22 17C20 24 15 21 10 23Q2 24 1 15Z',
    })
  oval('Ground', 43, 276, 314, 18, ink, 8)
  if (name === 'Deep work') {
    draw('Window', 231, 55, 103, 125, white, { radius: 10 })
    draw('View', 236, 60, 93, 115, color, { opacity: 18, radius: 7 })
    oval('Sun', 280, 72, 34, 34, sun)
    draw('Hills', 236, 99, 93, 76, color, { path: 'M0 18L9 3L16 12L19 9L24 16V24H0Z', opacity: 58 })
    draw('Mullion', 278, 55, 6, 125, white)
    draw('Transom', 231, 111, 103, 6, white)
    draw('Chair', 60, 160, 115, 119, ink, { radius: 31 })
    draw('Hair', 97, 54, 101, 130, ink, { path: 'M1 22Q5 16 4 9C4 0 12 -1 17 2C25 5 17 15 22 23Z' })
    oval('Bun', 89, 51, 43, 39, ink)
    draw('Shirt', 86, 139, 149, 126, color, { path: 'M1 24C2 10 5 2 11 1Q21-2 23 24Z' })
    draw('Neck', 137, 109, 36, 52, skin, { radius: 18 })
    oval('Face', 133, 69, 57, 66, skin)
    oval('Ear', 124, 90, 21, 21, skin)
    draw('Fringe', 124, 57, 64, 39, ink, { path: 'M1 24L2 10Q11 -9 24 10L15 8Q10 18 1 24Z' })
    oval('Eye', 174, 94, 4, 6, ink)
    draw('Smile', 169, 107, 14, 10, '', { path: 'M3 6Q10 22 21 10', stroke: ink, weight: 2.7 })
    draw('Sleeve', 100, 180, 87, 71, white, { opacity: 23, radius: 33 })
    draw('Arm', 117, 220, 115, 30, skin, { radius: 15 })
    draw('Desk', 38, 256, 324, 24, ink, { radius: 8 })
    draw('Laptop stand', 125, 246, 150, 11, white, { radius: 6 })
    draw('Laptop', 175, 176, 118, 78, ink, { path: 'M0 24L4 2Q4 0 6 0H23Q24 0 24 2L20 24Z' })
    oval('Badge', 228, 207, 15, 15, white, 82)
    draw('Cup', 301, 213, 34, 43, sun, { radius: 8 })
    draw('Handle', 324, 224, 22, 20, '', { stroke: sun, weight: 6, radius: 8 })
    star(56, 113, 31, sun)
    star(201, 25, 23, rose)
  } else if (name === 'Lift off') {
    draw('Vapor trail', 70, 128, 150, 145, color, {
      opacity: 20,
      path: 'M0 22Q10 8 21 0L24 4Q18 15 9 24Z',
    })
    draw('Fire', 102, 159, 100, 103, sun, { path: 'M22 0Q6 1 0 24Q21 18 24 2Z' })
    draw('Flame core', 132, 161, 72, 72, rose, { path: 'M22 0Q6 1 0 24Q21 18 24 2Z' })
    draw('Top fin', 112, 100, 103, 58, color, { path: 'M0 24Q11 -8 24 4L17 24Z' })
    draw('Lower fin', 209, 138, 68, 114, color, { path: 'M0 24Q30 16 22 0L1 8Z' })
    draw('Booster', 160, 157, 71, 25, ink, { angle: 45, radius: 5 })
    draw('Hull', 162, 27, 165, 181, white, {
      path: 'M0 16Q5 0 24 0Q24 17 8 24Z',
      stroke: color,
      weight: 0.65,
    })
    draw('Nose', 262, 27, 65, 72, rose, { path: 'M0 4Q12 0 24 0Q24 12 20 24Z' })
    oval('Porthole rim', 216, 94, 57, 57, ink)
    oval('Window', 223, 101, 43, 43, color)
    oval('Reflection', 230, 106, 13, 13, white, 70)
    oval('Cloud', 39, 246, 110, 37, white)
    oval('Cloud', 54, 224, 54, 54, white)
    oval('Cloud', 244, 251, 95, 32, white)
    oval('Cloud', 276, 233, 46, 45, white)
    star(103, 36, 49, sun)
    star(57, 128, 23, rose)
    star(320, 175, 42, color)
  } else if (name === 'Inbox zero') {
    draw('Envelope', 75, 50, 250, 221, color, { path: 'M0 9L11 0Q12 -1 13 0L24 9V23H0Z' })
    draw('Inside', 75, 131, 250, 132, ink, { radius: 6 })
    draw('Letter', 111, 37, 178, 193, white, { radius: 13, shadow: true })
    draw('Heading', 138, 70, 59, 11, color, { radius: 6 })
    for (let i = 0; i < 4; i++)
      draw('Copy', 138, 103 + 20 * i, i === 3 ? 64 : 120, 6, ink, { radius: 4, opacity: 20 })
    draw('Flap', 75, 133, 250, 134, color, { path: 'M0 0L12 12L24 0V23Q24 24 23 24H1Q0 24 0 23Z' })
    draw('Fold', 75, 198, 250, 69, white, { opacity: 20, path: 'M0 24L12 0L24 24Z' })
    oval('Ring', 241, 170, 103, 103, white)
    tick(248, 177, 89)
    star(63, 41, 33, sun)
    star(315, 77, 43, rose)
    star(29, 150, 26, color)
  } else {
    draw('Shield', 71, 22, 258, 259, color, { path: 'M1 5L12 0L23 5Q23 20 12 24Q1 20 1 5Z' })
    draw('Highlight', 77, 22, 128, 259, white, { path: 'M1 5L23 0V24Q1 19 1 5Z', opacity: 19 })
    draw('Shackle', 157, 78, 86, 101, '', { radius: 42, stroke: ink, weight: 16 })
    draw('Lock', 135, 118, 130, 94, white, { radius: 16, shadow: true })
    oval('Keyhole', 184, 141, 32, 32, ink)
    draw('Key', 193, 160, 14, 32, ink, { radius: 5 })
    oval('Ring', 247, 185, 89, 89, white)
    tick(254, 192, 75)
    star(38, 68, 36, sun)
    star(322, 46, 40, rose)
    star(56, 192, 45, color)
  }
  return layers
}

export function mockup(
  scene: Scene,
  source: Layer | undefined,
  page: string,
  point: Point,
  device: Device,
  light: boolean,
  background: string,
) {
  const phone = device === 'Phone',
    laptop = device === 'Laptop'
  const w = source?.w ?? (phone ? 390 : 1280),
    h = source?.h ?? (phone ? 844 : 800)
  const unit = Math.max(0.1, Math.min(w, h) / (phone ? 390 : 800))
  const px = (n: number) => Math.max(1, Math.round(n * unit))
  const side = px(phone ? 18 : laptop ? 24 : 2)
  const top = px(phone ? 46 : laptop ? 36 : 58),
    bottom = px(phone ? 35 : laptop ? 27 : 2)
  const padX = px(phone ? 85 : laptop ? 225 : 80),
    padY = px(phone ? 72 : 96)
  const width = w + 2 * side + 2 * padX,
    height = h + top + bottom + 2 * padY
  const extent = bounds(scene.layers.filter((l) => l.page === page && !l.parent))
  const x = source ? Math.ceil(extent.x + extent.w + 100) : Math.round(point.x - width / 2)
  const y = source ? source.y : Math.round(point.y - height / 2)
  const frame = layer(
    'frame',
    page,
    { x, y, w: width, h: height },
    { name: device + ' mockup', fill: background },
  )
  const layers = [frame]
  const shell = light ? '#ffffff' : '#20212a',
    rim = light ? '#d5d7e1' : '#48505a'
  const draw = (
    name: string,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    fill: string,
    radius: number,
    props: Partial<Layer> = {},
  ) => {
    layers.push(
      layer(
        'rect',
        page,
        { x: x + padX + sx, y: y + padY + sy, w: sw, h: sh },
        { order: layers.length, name, parent: frame.id, fill, radius, ...props },
      ),
    )
  }
  draw('Body', 0, 0, w + 2 * side, h + top + bottom, shell, px(phone ? 64 : 22), {
    stroke: rim,
    weight: px(3),
    shadow: true,
  })
  if (phone || laptop) {
    draw('Camera', side + w / 2 - px(6), top / 2 - px(6), px(12), px(12), rim, px(6))
    if (phone) {
      draw('Earpiece', side + w / 2 - px(40), px(20), px(22), px(6), rim, px(3))
      draw('Home indicator', side + w / 2 - px(63), top + h + px(16), px(126), px(6), rim, px(3))
      draw('Power', w + 2 * side, top + px(134), px(5), px(80), rim, px(3))
    } else {
      draw(
        'Keyboard',
        -px(140),
        top + h + bottom - px(4),
        w + 2 * side + px(280),
        px(32),
        '#aaafbf',
        px(18),
        { shadow: true },
      )
      draw(
        'Lid notch',
        side + w / 2 - px(118),
        top + h + bottom - px(3),
        px(236),
        px(11),
        '#737988',
        px(5),
      )
    }
  } else {
    for (const [i, dot] of [rose, sun, '#42c892'].entries())
      draw('Window control', px(21 + 23 * i), px(22), px(14), px(14), dot, px(7))
    draw('Address bar', w * 0.25, px(13), w / 2, px(32), rim, px(8), { opacity: 67 })
  }
  const screen = layer(
    'frame',
    page,
    { x: x + padX + side, y: y + padY + top, w, h },
    { name: 'Screen', parent: frame.id, radius: phone ? px(25) : 0, order: layers.length },
  )
  layers.push(screen)
  if (source) {
    const byId = new Map([source, ...branch(scene.layers, source.id)].map((l) => [l.id, uid()]))
    for (const row of scene.layers) {
      const id = byId.get(row.id)
      if (id)
        layers.push({
          ...row,
          id,
          order: layers.length,
          component: false,
          parent: byId.get(row.parent) ?? screen.id,
          x: screen.x + row.x - source.x,
          y: screen.y + row.y - source.y,
        })
    }
  }
  return layers
}
