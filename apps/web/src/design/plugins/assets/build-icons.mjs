import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { URL } from 'node:url'
import imports from 'lucide-react/dynamicIconImports'

// Flatten Lucide's SVG primitives once. Ship only named paths and attribution
// in the lazy icon catalog, without pulling every React icon into the app shell.
function path([kind, p]) {
  switch (kind) {
    case 'path':
      return p.d.startsWith('m') ? 'M0 0' + p.d : p.d
    case 'polyline':
      return 'M' + p.points
    case 'line':
      return `M${p.x1} ${p.y1}L${p.x2} ${p.y2}`
    case 'circle':
    case 'ellipse': {
      const x = Number(p.cx),
        y = Number(p.cy),
        r = Number(p.r ?? p.rx),
        h = Number(p.r ?? p.ry)
      const arc = `A${r} ${h} 0 1 1 `
      return `M${x - r} ${y}${arc}${x + r} ${y}${arc}${x - r} ${y}Z`
    }
    case 'rect': {
      const x = Number(p.x),
        y = Number(p.y),
        w = Number(p.width),
        h = Number(p.height)
      const rx = Math.min(Number(p.rx ?? p.ry ?? 0), w / 2),
        ry = Math.min(Number(p.ry ?? p.rx ?? 0), h / 2)
      const arc = `A${rx} ${ry} 0 0 1 `
      return `M${x + rx} ${y}H${x + w - rx}${arc}${x + w} ${y + ry}V${y + h - ry}${arc}${x + w - rx} ${y + h}H${x + rx}${arc}${x} ${y + h - ry}V${y + ry}${arc}${x + rx} ${y}Z`
    }
    default:
      throw Error('Unsupported icon primitive ' + kind)
  }
}

const directory = dirname(createRequire(import.meta.url).resolve('lucide-react/package.json'))
const license = readFileSync(join(directory, 'LICENSE'), 'utf8')
const icons = {}
const aliases = {}
const entries = Object.entries(imports)
const data = await Promise.all(entries.map(async ([, load]) => (await load()).__iconData))
for (const [index, { name, size, node }] of data.entries()) {
  const alias = entries[index][0]
  if (alias !== name) aliases[alias] = name
  if (icons[name]) continue
  const d = node.map(path).join('')
  if (size !== 24 || !/^[MmLlHhVvCcSsQqTtAaZz0-9 .,+-]+$/.test(d))
    throw Error('Invalid Lucide icon ' + name)
  icons[name] = d
}
const output = new URL('../../generated/icons.json', import.meta.url)
const json = JSON.stringify({ icons, aliases, license })
if (!existsSync(output) || readFileSync(output, 'utf8') !== json) writeFileSync(output, json)
