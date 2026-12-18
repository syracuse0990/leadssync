import type { Node } from 'prosemirror-model'
import type { EditorView, NodeView } from 'prosemirror-view'
import { getDemoFile } from '../attachments'
import { itemKey, type Item, type Notes } from './description'

function noteField(name: string, placeholder: string) {
  const label = document.createElement('label')
  label.textContent = name
  const input = document.createElement('textarea')
  input.setAttribute('aria-label', name)
  input.rows = 2
  input.maxLength = 2000
  input.placeholder = placeholder
  label.append(input)
  return { label, input }
}

// Keep the native textareas mounted while their values change. Each input
// updates just its own node, so typing elsewhere cannot shift its notes.
export function imageBlock(
  node: Node,
  view: EditorView,
  getPos: () => number | undefined,
  demo: boolean,
  preview: (item: Item) => void,
): NodeView {
  const item: Item = node.attrs.item
  const dom = document.createElement('div')
  dom.className = 'te-image-block'
  dom.contentEditable = 'false'
  dom.setAttribute('role', 'group')
  dom.setAttribute('aria-label', item.name)
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'te-image-preview'
  button.title = 'View full image'
  button.setAttribute('aria-label', 'Enlarge ' + item.name)
  button.addEventListener('click', () => preview(item))
  const image = document.createElement('img')
  image.alt = item.name
  image.draggable = false
  button.append(image)

  const notes = document.createElement('div')
  notes.className = 'te-image-notes'
  const fields = {
    concern: noteField('Concern', 'What’s the issue?'),
    expectedOutput: noteField('Expected Output', 'What should happen?'),
  }
  for (const key of Object.keys(fields) as (keyof Notes)[]) {
    const { label, input } = fields[key]
    input.value = node.attrs[key]
    input.addEventListener('input', () => {
      const pos = getPos()
      if (pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, key, input.value))
    })
    notes.append(label)
  }
  dom.append(button, notes)

  let active = true
  let url = ''
  if (demo || item.file) {
    const source = item.file ? Promise.resolve(item.file) : getDemoFile(item.id)
    void source
      .then((file) => {
        if (!active || !file) return
        url = URL.createObjectURL(file)
        image.src = url
      })
      .catch(() => {
        button.title = 'Image unavailable'
      })
  } else {
    image.src = '/api/attachments/' + encodeURIComponent(item.id)
  }

  return {
    dom,
    update(next) {
      if (next.type !== node.type || itemKey(next.attrs.item) !== itemKey(item)) return false
      for (const key of Object.keys(fields) as (keyof Notes)[]) {
        const { input } = fields[key]
        if (input.value !== next.attrs[key]) input.value = next.attrs[key]
      }
      return true
    },
    // Text selection, shortcuts and clipboard actions inside a note belong
    // to its textarea. Leave file pastes and drops to the image editor.
    stopEvent(event) {
      if (event.type === 'paste' && (event as ClipboardEvent).clipboardData?.files.length) return false
      if (event.type === 'drop' && (event as DragEvent).dataTransfer?.files.length) return false
      return true
    },
    ignoreMutation: () => true,
    destroy() {
      active = false
      if (url) URL.revokeObjectURL(url)
    },
  }
}
