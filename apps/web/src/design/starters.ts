import { layer, sheet } from './scene'
import type { Kind, Layer, Scene, Template } from './types'

// Starters consist of regular editable layers and optional prototype links.
export function starter(template: Template): Scene {
  const page = sheet(0)
  const layers: Layer[] = []
  let parent = '',
    left = 0
  const add = (
    name: string,
    kind: Kind,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    extra: Partial<Layer> = {},
  ) => {
    const item = layer(
      kind,
      page.id,
      { x: left + x, y, w, h },
      { name, fill, parent, order: layers.length, ...extra },
    )
    layers.push(item)
    return item
  }
  const frame = (name: string, x: number, w: number, h: number, fill: string) => {
    left = x
    parent = ''
    const f = add(name, 'frame', 0, 0, w, h, fill)
    parent = f.id
    return f
  }
  const text = (
    str: string,
    x: number,
    y: number,
    w: number,
    size: number,
    color: string,
    bold = 500,
    align: Layer['align'] = 'left',
  ) => add(str, 'text', x, y, w, Math.ceil(size * 1.3), color, { text: str, size, bold, align })
  const rect = (name: string, x: number, y: number, w: number, h: number, color: string, radius = 12) =>
    add(name, 'rect', x, y, w, h, color, { radius })
  const white = '#ffffff',
    navy = '#16182e',
    ice = '#b7bad2',
    mint = '#93f4bc',
    lilac = '#b6abff',
    gray = '#656d85',
    purple = '#6456df'
  if (template === 'mobile') {
    const home = frame('Activity', 0, 390, 844, navy)
    text('9:41', 28, 18, 60, 14, white, 650)
    text('•••   ▰', 296, 16, 68, 15, white, 600, 'right')
    text('MONDAY, 12 MAY', 26, 78, 220, 12, ice, 620)
    text('Activity', 24, 100, 252, 35, white, 710)
    add('Profile', 'ellipse', 316, 94, 46, 46, lilac)
    text('AJ', 316, 106, 46, 16, navy, 700, 'center')
    for (const [r, fill] of [
      [105, mint],
      [82, lilac],
    ] as const)
      add('Activity ring', 'ellipse', 195 - r, 296 - r, 2 * r, 2 * r, '', { stroke: fill, weight: 15 })
    text('8,450', 95, 265, 200, 34, white, 710, 'center')
    text('steps', 115, 309, 160, 15, ice, 500, 'center')
    for (const [i, label] of ['Calories', 'Distance', 'Active'].entries()) {
      const x = 25 + i * 116
      rect(label + ' card', x, 444, 108, 96, '#282944', 18)
      text(label, x, 465, 108, 13, ice, 510, 'center')
      text(['420 kcal', '6.4 km', '52 min'][i], x, 493, 108, 18, white, 640, 'center')
    }
    text('This week', 26, 576, 230, 19, white, 640)
    ;[42, 54, 70, 32, 48, 69, 51].forEach((h, i) => {
      rect('Daily steps', 39 + i * 48, 689 - h, 24, h, i === 2 ? mint : '#49486a', 7)
      text('MTWTFSS'[i], 36 + i * 48, 697, 30, 12, ice, 600, 'center')
    })
    const action = rect('Details button', 26, 748, 338, 56, mint, 28)
    const label = text('View workout  →', 26, 765, 338, 17, navy, 680, 'center')
    const detail = frame('Workout', 490, 390, 844, navy)
    action.link = label.link = detail.id
    text('←  Activity', 26, 62, 170, 16, mint, 620).link = home.id
    text('Morning run', 24, 124, 342, 36, white, 700)
    text('Monday, 12 May    •    7:30 AM', 26, 181, 325, 16, ice)
    rect('Distance card', 24, 246, 342, 208, '#282944', 22)
    text('Distance', 48, 280, 270, 16, lilac, 520)
    text('6.4 km', 44, 314, 300, 60, white, 700)
    text('52 minutes     ·     420 kcal', 48, 405, 270, 16, ice)
    text('Pace per kilometre', 26, 500, 324, 18, white, 620)
    ;[68, 94, 125, 105, 112, 82].forEach((h, i) =>
      rect('Pace', 30 + i * 57, 684 - h, 42, h, i === 2 ? mint : lilac, 9),
    )
    rect('Back button', 26, 748, 338, 56, mint, 28).link = home.id
    text('Done', 26, 765, 338, 17, navy, 680, 'center').link = home.id
  }
  if (template === 'dashboard') {
    frame('Analytics • Desktop', 0, 1200, 800, '#f5f6fb')
    rect('Navigation', 0, 0, 222, 800, white, 0)
    rect('Brand mark', 24, 31, 30, 30, purple, 10)
    text('Orbit', 67, 30, 130, 24, navy, 730)
    text('WORKSPACE', 28, 114, 165, 12, gray, 650)
    rect('Active navigation', 14, 151, 194, 44, '#efedff')
    ;['Overview', 'Customers', 'Transactions', 'Reports', 'Settings'].forEach((t, i) =>
      text(t, 32, 163 + i * 52, 164, 16, i ? gray : purple, 580),
    )
    text('Overview', 260, 43, 600, 34, navy, 700)
    text('Monitor your store performance.', 260, 94, 650, 16, gray)
    rect('Date picker', 966, 54, 190, 44, white, 10)
    text('Last 30 days    ⌄', 966, 67, 190, 15, navy, 550, 'center')
    for (const [i, title] of ['Total revenue', 'Orders', 'Conversion rate'].entries()) {
      const x = 260 + i * 306
      rect('Metric tile', x, 158, 284, 154, white, 18)
      text(title, x + 24, 182, 210, 16, gray)
      text(['$84,125', '1,964', '5.28%'][i], x + 24, 218, 238, 34, navy, 690)
      text(['↗  18.5%', '↗  12.5%', '↗  2.8%'][i], x + 24, 273, 218, 14, '#0b8660', 600)
    }
    rect('Chart panel', 260, 340, 896, 412, white, 18)
    text('Revenue', 292, 372, 390, 22, navy, 670)
    text('2026', 1026, 374, 94, 16, purple, 630, 'right')
    for (let i = 0; i < 5; i++) {
      text('$' + (20 - i * 5) + 'k', 292, 434 + i * 59, 66, 12, gray)
      rect('Gridline', 344, 441 + i * 59, 774, 1, '#eeeff5', 0)
    }
    ;[90, 148, 114, 174, 120, 91, 129, 187, 168, 207, 165, 225].forEach((h, i) => {
      const x = 357 + i * 64
      rect('Revenue', x, 677 - h, 38, h, i === 11 ? purple : '#bdb6ff', 6)
      text(
        ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i],
        x - 5,
        695,
        48,
        13,
        gray,
        520,
        'center',
      )
    })
  }
  if (template === 'landing') {
    frame('Travel guide', 0, 1280, 800, '#387166')
    add('Mountain landscape', 'image', 0, 0, 1280, 800, '', { image: 'valley' })
    rect('Tint', 0, 0, 1280, 800, '#091e2d', 0).opacity = 40
    text('Evergreen.', 72, 50, 330, 28, white, 770)
    text('Destinations        Stories        About', 650, 60, 390, 17, white, 560, 'right')
    rect('Menu button', 1074, 44, 132, 48, white, 24)
    text('Plan a trip', 1074, 57, 132, 17, navy, 610, 'center')
    text('FIELD GUIDE   /   01', 76, 234, 560, 16, white, 670)
    text('Explore the valley', 69, 281, 1150, 93, white, 730)
    text('A collection of trails, quiet hideaways and local stories.', 76, 427, 960, 24, white, 460)
    rect('Explore button', 76, 519, 228, 62, white, 31)
    text('Start exploring    →', 76, 538, 228, 19, '#183833', 620, 'center')
    text('01   —   04', 76, 713, 310, 20, white, 570)
  }
  return { pages: [page], layers, notes: [] }
}
