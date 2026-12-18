import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import { layer } from '../../scene'
import catalog from '../../generated/icons.json'
import type { PluginProps } from '../context'
import { placement } from './art'

const paths: Record<string, string> = catalog.icons
const aliases: Record<string, string> = catalog.aliases
const featured =
  'house search menu user heart star settings bell mail check plus x circle-check pencil trash-2 upload download share-2 folder file-text arrow-left arrow-right chevron-down external-link calendar image camera video music play map-pin shopping-bag'.split(
    ' ',
  )
const names = [
  ...new Set([...featured.map((name) => aliases[name] ?? name), ...Object.keys(paths).sort()]),
]
const pageSize = 32
function match(query: string) {
  if (!query.trim()) return names
  const normalize = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '')
  const term = normalize(query)
  const candidates = [...names, ...Object.keys(aliases)].filter((name) => normalize(name).includes(term))
  const rank = (name: string) =>
    normalize(name) === term ? 0 : normalize(name).startsWith(term) ? 1 : 2
  candidates.sort((a, b) => rank(a) - rank(b) || a.length - b.length)
  return [...new Set(candidates.map((name) => aliases[name] ?? name))]
}

export default function Icons(props: PluginProps) {
  const [query, search] = useState('')
  const [size, resize] = useState(24)
  const [weight, stroke] = useState(2)
  const [color, tint] = useState('#22243d')
  const [picked, pick] = useState('')
  const [offset, skip] = useState(0)
  const names = useMemo(() => match(query), [query])
  const results = names.slice(offset, offset + pageSize)
  const selected = results.includes(picked) ? picked : results[0]
  const icon = (name: string, scale: number) => (
    <svg
      width={scale}
      height={scale}
      viewBox="0 0 24 24"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={weight}
      fill="none"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
  function add(name: string) {
    const { spot: center, parent } = placement(props)
    props.insert([
      layer(
        'rect',
        props.page,
        { x: Math.round(center.x - size / 2), y: Math.round(center.y - size / 2), w: size, h: size },
        {
          parent: parent?.id ?? '',
          path: paths[name],
          name: 'Icon · ' + name,
          stroke: color,
          weight,
          fill: '',
        },
      ),
    ])
  }
  return (
    <>
      <div className="dsa-row">
        <label className="dsa-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              skip(0)
              pick('')
            }}
            aria-label="Search icons"
            placeholder="Search icons, e.g. home, mail or arrow"
          />
        </label>
        <span className="dsa-muted">{names.length.toLocaleString()} icons</span>
      </div>
      <div className="dsa-icons">
        {results.map((name) => (
          <button
            type="button"
            key={name}
            title={name}
            aria-label={name}
            aria-pressed={selected === name}
            onClick={() => pick(name)}
            onDoubleClick={() => add(name)}
          >
            {icon(name, 22)}
            <span>{name}</span>
          </button>
        ))}
      </div>
      {!results.length && <p className="dsa-empty">No matching icons. Try a shorter name.</p>}
      <div className="dsa-row">
        <details>
          <summary>Lucide · License</summary>
          <pre>{catalog.license}</pre>
        </details>
        <span className="spacer" />
        {!!results.length && (
          <span className="dsa-muted">
            {offset + 1}–{offset + results.length} of {names.length}
          </span>
        )}
        <button
          type="button"
          aria-label="Previous icons"
          className="icon-btn"
          disabled={!offset}
          onClick={() => skip(offset - pageSize)}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          type="button"
          aria-label="Next icons"
          className="icon-btn"
          disabled={offset + pageSize >= names.length}
          onClick={() => skip(offset + pageSize)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <div className="dsa-footer">
        <label>
          Size
          <select value={size} onChange={(e) => resize(+e.target.value)}>
            {[16, 20, 24, 32, 48, 64, 96, 128].map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </label>
        <label>
          Stroke
          <select value={weight} onChange={(e) => stroke(+e.target.value)}>
            {[1, 1.5, 2, 2.5, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Color
          <input type="color" value={color} onChange={(e) => tint(e.target.value)} />
        </label>
        <span className="spacer" />
        <button className="primary" disabled={!selected} type="button" onClick={() => add(selected)}>
          <Plus />
          Insert icon
        </button>
      </div>
    </>
  )
}
