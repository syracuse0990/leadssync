import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import type { Drawing } from './layout'
import { clamp } from '../scene'

// Parse into plain data. Only newly created, inert layout elements and text
// enter the measurement tree. Never pass the input to innerHTML or a frame.
type Node = DefaultTreeAdapterMap['childNode']
const skip = new Set(
  'script style link iframe noscript object embed template meta base audio video source svg math head canvas'.split(
    ' ',
  ),
)
const allowed =
  /^(?:display|box-sizing|flex(?:-direction|-wrap|-grow|-shrink|-basis)?|justify-content|align-(?:items|self|content)|grid-template-columns|gap|column-gap|row-gap|padding(?:-top|-bottom|-right|-left)?|margin(?:-top|-bottom|-right|-left)?|(?:min-|max-)?(?:width|height)|color|background(?:-color)?|border(?:-color|-width|-style|-radius)?|text-align|font-weight|font-size|line-height|letter-spacing|white-space)$/
function applyStyle(el: HTMLElement, css: string) {
  for (const rule of css.split(';')) {
    const [key, value, ...rest] = rule.split(':').map((s) => s.trim())
    if (
      !allowed.test(key) ||
      !value ||
      rest.length ||
      value.length > 128 ||
      !/^[A-Za-z0-9 .#,%()+-]+$/.test(value)
    )
      continue
    // Only numeric rgb colors and small, fixed repeat grids may contain functions.
    if (
      /[()]/.test(value) &&
      !/^rgba?\([\d.,% ]+\)$/i.test(value) &&
      !(key === 'grid-template-columns' && /^repeat\([1-8],\s*1fr\)$/.test(value))
    )
      continue
    if (/\d{6,}|(?:^|\d)e[+-]?\d/i.test(value)) continue
    el.style.setProperty(key, value)
  }
}
function hex(value: string) {
  const parts = value.match(/[\d.]+/g)
  if (!parts || parts.length < 3 || parts[3] === '0') return ''
  return (
    '#' +
    parts
      .slice(0, 3)
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')
  )
}
export function fromHtml(input: string, width: number): Drawing {
  if (!input.trim() || input.length > 50000) throw Error('Paste up to 50,000 characters of HTML.')
  const parsed = parseFragment(input)
  const host = document.createElement('div')
  host.style.cssText =
    'position:fixed;top:0;left:0;opacity:0;pointer-events:none;contain:layout style paint;z-index:-1;height:0;overflow:hidden;'
  host.inert = true
  const shadow = host.attachShadow({ mode: 'closed' })
  const root = document.createElement('div')
  root.style.cssText =
    'all:initial;display:flow-root;background:white;font:16px/1.25 "Inter Variable",Arial;color:#20233a;overflow-wrap:anywhere;width:' +
    width +
    'px'
  shadow.append(root)
  let count = 0
  const elements: Array<{ node: HTMLElement; name: string; text?: string }> = []
  function append(parent: HTMLElement, n: Node, depth: number) {
    if (++count > 650 || depth > 24)
      throw Error('Try a smaller HTML section with fewer nested elements.')
    if (n.nodeName === '#text' && 'value' in n) {
      const content = n.value.replace(/\s+/g, ' ')
      if (!content.trim()) {
        parent.append(' ')
        return
      }
      const span = document.createElement('span')
      span.textContent = content
      parent.append(span)
      elements.push({ node: span, name: content.trim().slice(0, 60), text: content.trim() })
      return
    }
    if (!('tagName' in n) || skip.has(n.tagName)) return
    const tag = n.tagName
    const at = (key: string) => n.attrs.find((a) => a.name === key)?.value || ''
    const block = document.createElement('div')
    const heading = /^h[1-6]$/.test(tag)
    block.style.cssText = 'box-sizing:border-box;min-width:0;max-width:4096px;max-height:8000px'
    if (heading)
      applyStyle(
        block,
        'font-weight:700;font-size:' +
          [32, 26, 21, 18, 16, 14][Number(tag[1]) - 1] +
          'px;margin:0 0 14px',
      )
    if (tag === 'p') applyStyle(block, 'margin:0 0 12px')
    if (['label', 'span', 'small', 'i', 'b', 'strong', 'a', 'em'].includes(tag))
      block.style.display = 'inline'
    if (tag === 'small') block.style.fontSize = '13px'
    if (['strong', 'b'].includes(tag)) block.style.fontWeight = '700'
    if (tag === 'a') block.style.color = '#4f46e5'
    if (tag === 'br') block.style.height = '12px'
    if (tag === 'hr') applyStyle(block, 'height:1px;background:#dce0ea;margin:12px 0')
    if (tag === 'img')
      applyStyle(
        block,
        'width:100%;height:180px;background:#e6ebf1;color:#536179;text-align:center;padding:12px',
      )
    if (tag === 'button')
      applyStyle(
        block,
        'display:inline-block;padding:12px 18px;background:#564cde;color:#fff;border-radius:8px;text-align:center;font-weight:600',
      )
    if (['input', 'textarea'].includes(tag))
      applyStyle(block, 'padding:12px;border:1px solid #d5d8e4;border-radius:7px;color:#74788c')
    for (const dim of ['width', 'height'])
      if (/^\d{1,4}$/.test(at(dim))) block.style.setProperty(dim, at(dim) + 'px')
    applyStyle(block, at('style'))
    parent.append(block)
    elements.push({ node: block, name: (at('aria-label') || at('id') || tag).slice(0, 60) })
    if (tag === 'img' || tag === 'input') {
      const label = tag === 'img' ? at('alt') || 'Image' : at('placeholder')
      if (label) {
        const span = document.createElement('span')
        span.textContent = label
        block.append(span)
        elements.push({ node: span, name: label.slice(0, 60), text: label })
      }
    } else for (const c of n.childNodes) append(block, c, depth + 1)
  }
  for (const n of parsed.childNodes) append(root, n, 0)
  document.body.append(host)
  try {
    const start = root.getBoundingClientRect()
    const layers: Drawing['layers'] = []
    let height = Math.max(100, Math.round(start.height))
    for (const { node, name, text } of elements) {
      const r = node.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const x = Math.round(r.left - start.left),
        y = Math.round(r.top - start.top)
      if (x >= width || r.right <= start.left) continue
      const w = Math.max(1, Math.min(width - x, Math.ceil(r.width))),
        h = Math.max(1, Math.ceil(r.height))
      height = Math.max(height, y + h)
      if (height > 8000 || layers.length > 320)
        throw Error('Try a shorter section under 8,000 px and 320 layers.')
      const style = getComputedStyle(node)
      if (text) {
        const fill = hex(style.color)
        if (!fill) continue
        const size = clamp(Math.round(parseFloat(style.fontSize)), 1, 240)
        const box = node.parentElement!.getBoundingClientRect()
        const multiline = node.getClientRects().length > 1
        const tx = multiline ? Math.max(0, Math.round(r.left - start.left)) : x
        layers.push({
          kind: 'text',
          x: tx,
          y,
          w: Math.max(1, Math.min(width - tx, Math.ceil(multiline ? Math.max(w, box.width) : w + 3))),
          h: Math.max(h + 3, Math.ceil(size * 1.32)),
          name,
          text: text.slice(0, 10000),
          size,
          bold: Number(style.fontWeight) || 400,
          fill,
        })
      } else {
        const fill = hex(style.backgroundColor),
          weight = clamp(parseFloat(style.borderTopWidth) || 0, 0, 60)
        if (!fill && !weight) continue
        layers.push({
          kind: 'rect',
          name,
          x,
          y,
          w,
          h,
          fill,
          weight,
          stroke: weight ? hex(style.borderTopColor) : '',
          radius: Math.min(w / 2, h / 2, parseFloat(style.borderTopLeftRadius) || 0),
        })
      }
    }
    if (!layers.length) throw Error('No visible layers. Try a heading, paragraph or button.')
    return { name: 'HTML import', background: '#FFFFFF', height, layers }
  } finally {
    host.remove()
  }
}
