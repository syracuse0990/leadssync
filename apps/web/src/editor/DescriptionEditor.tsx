import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { ImagePlus } from 'lucide-react'
import { baseKeymap } from 'prosemirror-commands'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { Fragment, Slice } from 'prosemirror-model'
import { EditorState, type Command } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import 'prosemirror-view/style/prosemirror.css'
import { clipboardFiles, getDemoFile, maxFiles, mediaType } from '../attachments'
import type { TaskInput } from '../types'
import { descriptionDoc, imageNode, itemKey, readDescription, type Item } from './description'

export interface DescriptionHandle {
  remove: (item: Item) => number | undefined
  restore: (item: Item) => void
}

interface Props {
  ref: Ref<DescriptionHandle>
  initial: TaskInput
  items: Item[]
  demo: boolean
  add: (files: File[] | FileList, inline: boolean) => Item[]
  onChange: (value: ReturnType<typeof readDescription>) => void
}

const newline: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText('\n').scrollIntoView())
  return true
}

function imageView(item: Item, demo: boolean) {
  const dom = document.createElement('img')
  dom.alt = item.name
  dom.className = 'te-inline-image'
  let active = true
  let url = ''
  if (demo || item.file) {
    const source = item.file ? Promise.resolve(item.file) : getDemoFile(item.id)
    void source
      .then((file) => {
        if (!active || !file) return
        url = URL.createObjectURL(file)
        dom.src = url
      })
      .catch(() => {
        dom.title = 'Image unavailable'
      })
  } else {
    dom.src = '/api/attachments/' + encodeURIComponent(item.id)
  }
  return {
    dom,
    destroy() {
      active = false
      if (url) URL.revokeObjectURL(url)
    },
  }
}

function insertFiles(view: EditorView, items: Item[], position?: number) {
  const images = items.filter((item) => mediaType(item.mimeType) === 'image').map(imageNode)
  if (!images.length) return
  const slice = new Slice(Fragment.fromArray(images), 0, 0)
  const tr = closeHistory(view.state.tr)
  if (position == null) tr.replaceSelection(slice)
  else tr.replace(position, position, slice)
  view.dispatch(tr.scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  view.focus()
}

export function DescriptionEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const editor = useRef<EditorView | null>(null)
  const latest = useRef(props)
  const [message, setMessage] = useState('')

  useLayoutEffect(() => {
    latest.current = props
  })

  useImperativeHandle(
    props.ref,
    () => ({
      remove(item) {
        const view = editor.current!
        let position: number | undefined
        view.state.doc.forEach((node, pos) => {
          if (!node.isText && itemKey(node.attrs.item) === itemKey(item)) position = pos
        })
        if (position !== undefined)
          view.dispatch(closeHistory(view.state.tr.delete(position, position + 1)))
        return position
      },
      restore(item) {
        const view = editor.current!
        if (item.position == null) return
        let pos = Math.min(view.state.doc.content.size, item.position)
        // Text may have changed while the file was marked for removal.
        if (
          /[\uDC00-\uDFFF]/.test(
            view.state.doc.textBetween(pos, Math.min(pos + 1, view.state.doc.content.size)),
          )
        )
          pos++
        insertFiles(view, [item], pos)
      },
    }),
    [],
  )

  // One editor per task dialog. React renders (including upload progress) must
  // leave the editor's selection, composition and undo history intact.
  useLayoutEffect(() => {
    const { initial, items, demo } = latest.current
    const view = new EditorView(host.current!, {
      state: EditorState.create({
        doc: descriptionDoc(initial, items),
        plugins: [
          history(),
          keymap({
            Enter: newline,
            'Shift-Enter': newline,
            'Mod-z': undo,
            'Mod-y': redo,
            'Shift-Mod-z': redo,
          }),
          keymap(baseKeymap),
        ],
      }),
      attributes: (state) => ({
        role: 'textbox',
        'aria-label': 'Description',
        'aria-multiline': 'true',
        'aria-placeholder': 'Add a description or paste an image…',
        class: state.doc.content.size ? '' : 'te-empty',
      }),
      nodeViews: { image: (node) => imageView(node.attrs.item, demo) },
      handleDOMEvents: {
        // Leave dialog dismissal and form submission to the task form.
        keydown(_view, event) {
          return (
            !event.isComposing &&
            (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey)))
          )
        },
        paste(view, event) {
          const data = event.clipboardData
          if (!data) return false
          event.preventDefault()
          event.stopPropagation()
          const files = clipboardFiles(data)
          if (files.length) insertFiles(view, latest.current.add(files, true))
          else {
            const text = data.getData('text/plain').replace(/\r\n?/g, '\n')
            if (text) view.dispatch(view.state.tr.insertText(text).scrollIntoView())
          }
          return true
        },
        drop(view, event) {
          const data = event.dataTransfer
          if (!data?.files.length) return false
          event.preventDefault()
          event.stopPropagation()
          const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
          insertFiles(view, latest.current.add(data.files, true), target?.pos)
          return true
        },
      },
      dispatchTransaction(transaction) {
        if (transaction.docChanged) {
          const value = readDescription(transaction.doc)
          if (value.description.length > 10000) {
            setMessage('Use up to 10,000 characters for the description.')
            return
          }
          const ids = new Set(value.descriptionImages.map((image) => image.attachmentId))
          for (const item of latest.current.items) if (!item.inlineOnly) ids.add(itemKey(item))
          if (ids.size > maxFiles) {
            setMessage('Attach up to 12 files per task.')
            return
          }
          setMessage('')
          latest.current.onChange(value)
        }
        view.updateState(view.state.apply(transaction))
      },
    })
    editor.current = view
    return () => {
      view.destroy()
      editor.current = null
    }
  }, [])

  return (
    <section className="te-description">
      <div className="te-description-heading">
        <h2>Description</h2>
        <button type="button" onClick={() => picker.current?.click()}>
          <ImagePlus size={15} /> Insert image
        </button>
        <input
          type="file"
          hidden
          multiple
          aria-label="Choose images for description"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          ref={picker}
          onChange={(event) => {
            if (event.target.files?.length)
              insertFiles(editor.current!, props.add(event.target.files, true))
            event.target.value = ''
          }}
        />
      </div>
      <div ref={host} />
      {message && (
        <p role="alert" className="te-error">
          {message}
        </p>
      )}
    </section>
  )
}
