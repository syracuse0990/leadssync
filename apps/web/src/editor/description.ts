import { Schema, type Node } from 'prosemirror-model'
import { mediaType } from '../attachments'
import type { Attachment, DescriptionImage, TaskInput } from '../types'

export type Item = Attachment & {
  file?: File
  inlineOnly?: boolean
  removed?: boolean
  position?: number
  localId?: string
}

// Editor keys stay stable across upload retries, even after the server assigns an ID.
export const itemKey = (item: Item) => item.localId ?? item.id

export function savedImages(images: DescriptionImage[], items: Item[]) {
  return images.flatMap(({ attachmentId, offset }) => {
    const item = items.find((i) => itemKey(i) === attachmentId)
    return item && !item.file && mediaType(item.mimeType) === 'image'
      ? [{ attachmentId: item.id, offset }]
      : []
  })
}

// This is a plain-text document with atomic image nodes. No HTML, URLs or
// binary data from the clipboard are part of the serialized description.
export const schema = new Schema({
  nodes: {
    doc: { content: 'inline*', whitespace: 'pre' },
    text: { group: 'inline' },
    image: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { item: {} },
      toDOM: () => ['img', { alt: 'Attached image' }],
    },
  },
})

export const imageNode = (item: Item) => schema.nodes.image.create({ item })

export function descriptionDoc(
  { description, descriptionImages }: Pick<TaskInput, 'description' | 'descriptionImages'>,
  items: Item[],
) {
  const nodes: Node[] = []
  let start = 0
  for (const { attachmentId, offset } of descriptionImages ?? []) {
    const item = items.find((i) => itemKey(i) === attachmentId)
    if (!item || mediaType(item.mimeType) !== 'image' || offset < start || offset > description.length)
      continue
    if (offset > start) nodes.push(schema.text(description.slice(start, offset)))
    nodes.push(imageNode(item))
    start = offset
  }
  if (start < description.length) nodes.push(schema.text(description.slice(start)))
  return schema.topNodeType.create(null, nodes)
}

export function readDescription(doc: Node) {
  let description = ''
  const descriptionImages: DescriptionImage[] = []
  doc.forEach((node) => {
    if (node.isText) description += node.text
    else descriptionImages.push({ attachmentId: itemKey(node.attrs.item), offset: description.length })
  })
  return { description, descriptionImages }
}
