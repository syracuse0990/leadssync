import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { ImagePlus } from 'lucide-react'
import { baseKeymap } from 'prosemirror-commands'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import 'prosemirror-view/style/prosemirror.css'
import { clipboardFiles, maxFiles, mediaType } from '../attachments'
import type { TaskInput } from '../types'
import {
  descriptionDoc,
  imageSlice,
  itemKey,
  readDescription,
  type Item,
  type Placement,
} from './description'
import { imageBlock } from './imageBlock'

export interface DescriptionHandle {
  remove: (item: Item) => Placement | undefined
  restore: (item: Item) => void
}

interface Props {
  ref: Ref<DescriptionHandle>
  initial: TaskInput
  items: Item[]
  demo: boolean
  add: (files: File[] | FileList, inline: boolean) => Item[]
  preview: (key: string) => void
  onChange: (value: ReturnType<typeof readDescription>) => void
}

const newline: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText('\n').scrollIntoView())
  return true
}

// Each image separates two paragraphs. Removing it also joins their text.
function adjacentImage(direction: -1 | 1, action: 'move' | 'delete'): Command {
  return (state, dispatch) => {
    const { $from, empty } = state.selection
    if (!empty || !$from.parent.isTextblock) return false
    if ($from.parentOffset !== (direction < 0 ? 0 : $from.parent.content.size)) return false
    const other = $from.pos + direction * 3
    if (other < 1 || other >= state.doc.content.size) return false
    const tr = state.tr
    if (action === 'move') tr.setSelection(TextSelection.create(state.doc, other))
    else closeHistory(tr.delete(Math.min($from.pos, other), Math.max($from.pos, other)))
    dispatch?.(tr.scrollIntoView())
    return true
  }
}

function insertFiles(view: EditorView, items: Item[], position?: number) {
  const images = items.filter((item) => mediaType(item.mimeType) === 'image')
  if (!images.length) return
  const tr = closeHistory(view.state.tr)
  if (position != null) {
    const pos = Math.min(position, tr.doc.content.size)
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos)))
  }
  tr.replaceSelection(imageSlice(images))
  view.dispatch(tr.scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  view.focus()
}

// The main editor keeps its last caret when a note has focus. A second
// screenshot pasted there belongs directly after the image being discussed.
function afterImage(view: EditorView, target: EventTarget | null) {
  if (!(target instanceof Element)) return
  const next = target.closest('.te-image-block')?.nextElementSibling
  if (next) return view.posAtDOM(next, 0)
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
        let placement: Placement | undefined
        view.state.doc.forEach((node, pos) => {
          if (!node.isTextblock && itemKey(node.attrs.item) === itemKey(item)) {
            placement = {
              position: pos - 1,
              concern: node.attrs.concern,
              expectedOutput: node.attrs.expectedOutput,
            }
          }
        })
        if (placement)
          view.dispatch(closeHistory(view.state.tr.delete(placement.position, placement.position + 3)))
        return placement
      },
      restore(item) {
        const view = editor.current!
        if (!item.placement) return
        let pos = Math.min(view.state.doc.content.size, item.placement.position)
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
            Backspace: adjacentImage(-1, 'delete'),
            Delete: adjacentImage(1, 'delete'),
            ArrowLeft: adjacentImage(-1, 'move'),
            ArrowRight: adjacentImage(1, 'move'),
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
        class: state.doc.content.size === 2 ? 'te-empty' : '',
      }),
      nodeViews: {
        image: (node, editor, getPos) =>
          imageBlock(node, editor, getPos, demo, (item) => latest.current.preview(itemKey(item))),
      },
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
          if (files.length)
            insertFiles(view, latest.current.add(files, true), afterImage(view, event.target))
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
          const position =
            afterImage(view, event.target) ??
            view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
          insertFiles(view, latest.current.add(data.files, true), position)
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
