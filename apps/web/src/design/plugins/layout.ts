import type { Layer } from '../types'
import type { Point } from '../engine'
import { layer } from '../scene'

export interface Drawing {
  name: string
  height: number
  background: string
  layers: Array<
    Pick<Layer, 'kind' | 'x' | 'y' | 'w' | 'h' | 'fill' | 'name'> &
      Partial<
        Pick<
          Layer,
          'size' | 'bold' | 'radius' | 'text' | 'align' | 'stroke' | 'weight' | 'opacity' | 'font'
        >
      >
  >
}
export function compose(d: Drawing, width: number, page: string, center: Point, rows: Layer[]) {
  const frames = rows.filter((l) => l.kind === 'frame' && !l.parent && !l.hidden)
  const x = frames.length
    ? Math.max(...frames.map((l) => l.x + l.w)) + 96
    : Math.round(center.x - width / 2)
  const y = frames.length ? frames[0].y : Math.round(center.y - d.height / 2)
  const root = layer(
    'frame',
    page,
    { x, y, w: width, h: d.height },
    { fill: d.background, name: d.name },
  )
  return [
    root,
    ...d.layers.map(({ kind, x: dx, y: dy, w, h, ...props }, i) =>
      layer(kind, page, { x: x + dx, y: y + dy, w, h }, { ...props, parent: root.id, order: i + 1 }),
    ),
  ]
}
export const templates = ['Sign in', 'Dashboard', 'Product listing', 'Profile', 'Landing page'] as const
export function wireframe(
  template: string,
  title: string,
  width: number,
  action: string,
  count: number,
): Drawing {
  const mobile = width < 600
  const pad = mobile ? 24 : 48
  const content = width - pad * 2
  const ink = '#292F3D',
    muted = '#626B7B',
    bg = '#EDF0F4',
    line = '#D6DAE2'
  const layers: Drawing['layers'] = []
  const rect = (name: string, x: number, y: number, w: number, h: number, fill = bg, radius = 9) =>
    layers.push({ name, kind: 'rect', x, y, w, h, fill, radius })
  const text = (
    label: string,
    x: number,
    y: number,
    w: number,
    size = 15,
    bold = 500,
    fill = ink,
    center = false,
    h = 32,
  ) =>
    layers.push({
      name: label,
      text: label,
      kind: 'text',
      x,
      y,
      w,
      h,
      fill,
      size,
      bold,
      align: center ? 'center' : 'left',
    })
  const dot = (name: string, x: number, y: number, r: number, fill = bg) =>
    layers.push({ name, kind: 'ellipse', x, y, w: r, h: r, fill })
  const button = (x: number, y: number, w: number) => {
    rect('Action', x, y, w, 48, ink)
    text(action, x + 8, y + 14, w - 16, 15, 600, '#FFFFFF', true)
  }
  const blocks = (x: number, y: number, w: number) => {
    rect('Text line', x, y, w, 10, line, 4)
    rect('Text line', x, y + 21, Math.round(w * 0.72), 10, bg, 4)
  }
  const cols = mobile ? 2 : width < 1050 ? 3 : 4
  const size = Math.floor((content - (cols - 1) * 16) / cols)
  let height = mobile ? 844 : 860
  rect('Brand mark', pad, 24, 30, 30, ink, 8)
  text('Studio', pad + 40, 27, 120, 18, 680)
  if (!mobile) text('Home        Explore        About', width - pad - 290, 29, 250, 14, 540, muted)
  dot('User menu', width - pad - 32, 23, 32, line)
  rect('Divider', 0, 76, width, 1, line, 0)
  if (template === 'Sign in') {
    const w = Math.min(380, content),
      x = Math.round((width - w) / 2)
    text(title, x, 155, w, 30, 680, ink, true, 76)
    text('Enter your details to continue.', x, 244, w, 14, 460, muted, true)
    for (const [i, label] of ['Email address', 'Password'].entries()) {
      const y = 316 + i * 102
      text(label, x, y, w, 14, 560)
      rect(label + ' field', x, y + 28, w, 48)
    }
    text('Forgot password?', x, 504, w, 14, 550, muted)
    button(x, 560, w)
    text('Create an account', x, 640, w, 14, 560, ink, true)
  } else if (template === 'Profile') {
    dot('Avatar', pad, 115, 72, line)
    text(title, pad + 90, 123, content - 90, 22, 680, ink, false, 60)
    blocks(pad, 220, content)
    for (let i = 0; i < count; i++) {
      const y = 290 + i * 68
      dot('Setting icon', pad, y, 32)
      text(
        ['Account details', 'Notifications', 'Preferences', 'Security', 'Appearance', 'Language'][i] ||
          'Setting ' + (i + 1),
        pad + 50,
        y + 8,
        content - 80,
      )
      text('›', width - pad - 12, y + 3, 12, 22)
      rect('Divider', pad, y + 48, content, 1, line, 0)
    }
    button(pad, 310 + count * 68, Math.min(340, content))
    height = Math.max(height, 420 + count * 68)
  } else if (template === 'Landing page') {
    const w = mobile ? content : Math.floor(content * 0.49)
    text(title, pad, 146, w, mobile ? 35 : 44, 700, ink, false, 124)
    blocks(pad, 280, w - 12)
    button(pad, 352, 202)
    rect(
      'Hero image',
      mobile ? pad : width - pad - w,
      mobile ? 444 : 128,
      w,
      mobile ? 192 : 302,
      line,
      16,
    )
    const y = mobile ? 678 : 514
    for (let i = 0; i < count; i++) {
      const x = pad + (i % cols) * (size + 16),
        top = y + Math.floor(i / cols) * 144
      dot('Feature icon', x, top, 36)
      text('Feature ' + (i + 1), x, top + 47, size, 15, 640)
      blocks(x, top + 81, size - 8)
    }
    height = Math.max(height, y + Math.ceil(count / cols) * 144 + 40)
  } else {
    text(title, pad, 112, content, 28, 690, ink, false, 72)
    if (template === 'Dashboard') {
      const n = mobile ? 2 : 3,
        w = Math.floor((content - 16 * (n - 1)) / n)
      for (let i = 0; i < n; i++) {
        const x = pad + i * (w + 16)
        rect('Metric card', x, 192, w, 100)
        text(['Visitors', 'Revenue', 'Orders'][i], x + 15, 210, w - 30, 14, 490, muted)
        text(['8,024', '$2,460', '159'][i], x + 15, 240, w - 30, 22, 660)
      }
      rect('Chart panel', pad, 312, content, 188, bg)
      const bw = (content - 44) / 12
      for (let i = 0; i < 12; i++) {
        const h = 32 + ((i * 73) % 110)
        rect('Bar', pad + 22 + i * bw, 480 - h, bw * 0.6, h, i === 11 ? ink : '#B0B8C5', 4)
      }
      for (let i = 0; i < count; i++) {
        const y = 530 + 64 * i
        dot('Avatar', pad, y, 36)
        blocks(pad + 48, y + 2, content - 166)
        rect('Status', width - pad - 82, y + 3, 82, 28)
      }
      button(pad, 544 + 64 * count, Math.min(260, content))
      height = Math.max(height, 650 + 64 * count)
    } else {
      rect('Search field', pad, 190, content, 44)
      text('Search products', pad + 16, 203, content - 32, 14, 440, muted)
      const step = Math.min(210, size) + 96
      for (let i = 0; i < count; i++) {
        const x = pad + (i % cols) * (size + 16),
          top = 270 + Math.floor(i / cols) * step
        rect('Product image', x, top, size, step - 96)
        text('Product ' + (i + 1), x, top + step - 81, size, 16, 620)
        text('$' + (24 + 12 * i) + '.00', x, top + step - 53, size, 14, 480, muted)
      }
      const y = 280 + Math.ceil(count / cols) * step
      button(pad, y, Math.min(280, content))
      height = Math.max(height, y + 108)
    }
  }
  return { name: title, height, background: '#FFFFFF', layers }
}
