import { useState } from 'react'
import { ExternalLink, ImagePlus, Plus, Search, Shuffle } from 'lucide-react'
import { layer, locked } from '../../scene'
import { fontFamily } from '../../render'
import type { Layer } from '../../types'
import type { PluginProps } from '../context'
import { lorem, limits, type Unit } from './lorem'
import { placement } from './art'

// Keep the text box tall enough for the canvas line height, including words
// that wrap onto multiple lines in very narrow selections.
function height(text: string, item: Layer) {
  const context = document.createElement('canvas').getContext('2d')!
  context.font = item.bold + ' ' + item.size + 'px ' + fontFamily(item.font)
  let count = 0
  for (const paragraph of text.split('\n')) {
    count++
    let line = ''
    for (const word of paragraph.split(/(\s+)/)) {
      if (line && context.measureText(line + word).width > item.w) {
        count++
        line = word.trimStart()
      } else line += word
      if (line.length > 1 && context.measureText(line).width > item.w) {
        let chunk = ''
        for (const char of line) {
          if (chunk && context.measureText(chunk + char).width > item.w) {
            count++
            chunk = ''
          }
          chunk += char
        }
        line = chunk
      }
    }
  }
  return Math.max(item.h, Math.ceil(count * item.size * 1.25))
}

export function Lorem(props: PluginProps) {
  const [unit, choose] = useState<Unit>('Words')
  const [count, change] = useState('32')
  const [variation, vary] = useState(0)
  const content = lorem(unit, +count, variation)
  const valid = Number.isInteger(+count) && +count >= 1 && +count <= limits[unit]
  const targets = props.picked.filter(
    (row) => row.kind === 'text' && !row.source && !locked(props.rows, row),
  )
  function replace() {
    props.apply((scene) => {
      for (const target of targets) {
        const item = scene.layers.find((l) => l.id === target.id)
        if (item && !locked(scene.layers, item)) {
          item.text = content
          item.h = height(content, item)
        }
      }
    })
    props.close()
  }
  function add() {
    const { spot, parent } = placement(props)
    const w = Math.max(50, Math.min(420, (parent?.w ?? 460) - 40))
    const item = layer(
      'text',
      props.page,
      { x: Math.round(spot.x - w / 2), y: 0, w, h: 1 },
      { parent: parent?.id ?? '', name: 'Lorem ipsum', size: 16, text: content },
    )
    item.h = height(content, item)
    item.y = Math.round(spot.y - item.h / 2)
    props.insert([item])
  }
  return (
    <>
      <div className="dsa-row">
        <label>
          Generate
          <input
            type="number"
            min="1"
            max={limits[unit]}
            value={count}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <select
          aria-label="Text length unit"
          value={unit}
          onChange={(e) => {
            const value = e.target.value as Unit
            choose(value)
            change(String({ Words: 32, Sentences: 3, Paragraphs: 2 }[value]))
          }}
        >
          {Object.keys(limits).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
        <span className="spacer" />
        <button type="button" className="secondary" onClick={() => vary((n) => n + 5)}>
          <Shuffle />
          Shuffle
        </button>
      </div>
      {!valid && <span role="alert">Choose a whole number from 1 to {limits[unit]}.</span>}
      <div className="dsa-copy">{content}</div>
      <div className="dsa-footer">
        <span className="dsa-muted">
          {content.trim().split(/\s+/).length} words · {content.length} characters
        </span>
        <span className="spacer" />
        <button
          type="button"
          className={targets.length ? 'secondary' : 'primary'}
          disabled={!valid}
          onClick={add}
        >
          <Plus />
          Insert text
        </button>
        {!!targets.length && (
          <button type="button" className="primary" disabled={!valid} onClick={replace}>
            Replace {targets.length} text layer{targets.length !== 1 ? 's' : ''}
          </button>
        )}
      </div>
    </>
  )
}

const photos = Array.from({ length: 7 }, (_, i) => ({
  name: 'Portrait ' + (i + 1),
  url: '/people/' + i + '.webp',
}))
const samples = [{ name: 'Mountain valley', url: '/valley.webp' }, ...photos]

export function Photos({ place }: PluginProps) {
  const [query, search] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const term = encodeURIComponent(query.trim())
  const resources = [
    { name: 'Unsplash', url: 'https://unsplash.com/s/photos/' + (term || 'business') },
    { name: 'Freepik', url: 'https://www.freepik.com/search?type=photo&query=' + (term || 'business') },
  ]
  async function choose(input: File | (typeof samples)[number]) {
    if (busy) return
    wait(true)
    report('')
    try {
      let file: File
      if (input instanceof File) file = input
      else {
        const response = await fetch(input.url)
        if (!response.ok) throw Error('Could not open the sample image.')
        file = new File([await response.blob()], input.name + '.webp', { type: 'image/webp' })
      }
      if (!/^image\/(webp|png|jpeg|gif)$/.test(file.type) || file.size > 10485760)
        throw Error('Choose a PNG, JPEG, WebP or GIF up to 10 MB.')
      await place(file)
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not add this image.')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="dsa-row">
        <label className="dsa-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            aria-label="Search for photos"
            placeholder="Search for photos, e.g. business"
            maxLength={150}
          />
        </label>
        {resources.map(({ name, url }) => (
          <a className="secondary" key={name} href={url} target="_blank" rel="noopener noreferrer">
            {name}
            <ExternalLink size={14} />
          </a>
        ))}
      </div>
      <p className="dsa-muted">
        Open a search on either site. Download a photo you can use, then import it here.
      </p>
      <label
        className="dsa-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const file = e.dataTransfer.files[0]
          if (file) void choose(file)
        }}
      >
        <ImagePlus size={24} />
        <strong>{busy ? 'Adding image…' : 'Drop a photo or browse files'}</strong>
        <span>PNG, JPEG, WebP or GIF · Up to 10 MB</span>
        <input
          type="file"
          disabled={busy}
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            if (file) void choose(file)
            e.currentTarget.value = ''
          }}
          aria-label="Import photo"
        />
      </label>
      {error && <span role="alert">{error}</span>}
      <strong>Sample images</strong>
      <div className="dsa-photos">
        {samples.map((photo) => (
          <button
            key={photo.url}
            type="button"
            onClick={() => void choose(photo)}
            title={'Insert ' + photo.name}
            disabled={busy}
          >
            <img src={photo.url} alt={photo.name} />
          </button>
        ))}
      </div>
      <small>
        Portraits from{' '}
        <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">
          Unsplash
        </a>
      </small>
    </>
  )
}
