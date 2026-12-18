import { Fragment, Schema, Slice, type Node } from 'prosemirror-model'
import { mediaType } from '../attachments'
import type { Attachment, DescriptionImage, TaskInput } from '../types'

export type Notes = Pick<DescriptionImage, 'concern' | 'expectedOutput'>
export type Placement = Notes & { position: number }

export type Item = Attachment & {
  file?: File
  inlineOnly?: boolean
  removed?: boolean
  placement?: Placement
  localId?: string
}

// Editor keys stay stable across upload retries, even after the server assigns an ID.
export const itemKey = (item: Item) => item.localId ?? item.id

export function savedImages(images: DescriptionImage[], items: Item[]) {
  return images.flatMap((image) => {
    const item = items.find((i) => itemKey(i) === image.attachmentId)
    return item && !item.file && mediaType(item.mimeType) === 'image'
      ? [{ ...image, attachmentId: item.id }]
      : []
  })
}

// Always leave an editable paragraph on both sides of every image, including
// adjacent images. Only explicit line breaks count towards text offsets.
export const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph (image paragraph)*' },
    paragraph: {
      content: 'text*',
      whitespace: 'pre',
      toDOM: () => ['div', { class: 'te-general-text' }, 0],
      parseDOM: [{ tag: 'div.te-general-text' }],
    },
    text: {},
    image: {
      atom: true,
      selectable: false,
      attrs: { item: {}, concern: { default: '' }, expectedOutput: { default: '' } },
      toDOM: () => ['img', { alt: 'Attached image' }],
    },
  },
})

const paragraph = (text = '') => schema.nodes.paragraph.create(null, text ? schema.text(text) : null)

function imageNode(item: Item, notes: Notes = {}) {
  return schema.nodes.image.create({
    item,
    concern: notes.concern,
    expectedOutput: notes.expectedOutput,
  })
}

export function imageSlice(items: Item[]) {
  const nodes = [paragraph()]
  for (const item of items) nodes.push(imageNode(item, item.placement), paragraph())
  // Open edges merge with the text on either side of the caret.
  return new Slice(Fragment.fromArray(nodes), 1, 1)
}

export function descriptionDoc(
  { description, descriptionImages }: Pick<TaskInput, 'description' | 'descriptionImages'>,
  items: Item[],
) {
  const nodes: Node[] = []
  let start = 0
  for (const image of descriptionImages ?? []) {
    const { attachmentId, offset } = image
    const item = items.find((i) => itemKey(i) === attachmentId)
    if (!item || mediaType(item.mimeType) !== 'image' || offset < start || offset > description.length)
      continue
    nodes.push(paragraph(description.slice(start, offset)), imageNode(item, image))
    start = offset
  }
  nodes.push(paragraph(description.slice(start)))
  return schema.topNodeType.create(null, nodes)
}

export function readDescription(doc: Node) {
  let description = ''
  const descriptionImages: DescriptionImage[] = []
  doc.forEach((node) => {
    if (node.isTextblock) description += node.textContent
    else
      descriptionImages.push({
        attachmentId: itemKey(node.attrs.item),
        offset: description.length,
        concern: node.attrs.concern,
        expectedOutput: node.attrs.expectedOutput,
      })
  })
  return { description, descriptionImages }
}
