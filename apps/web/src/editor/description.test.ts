import { expect, test } from 'vitest'
import { descriptionDoc, readDescription, savedImages, type Item } from './description'

const first = { id: 'one', mimeType: 'image/webp', name: 'page.webp', size: 200 }
const second = { ...first, id: 'two' }

test('preserves spaces, newlines and adjacent images across UTF-16 boundaries', () => {
  const fields = {
    description: ' 📷\n<b>text</b> ',
    descriptionImages: [
      { attachmentId: second.id, offset: 3 },
      { attachmentId: first.id, offset: 3 },
    ],
  }
  const doc = descriptionDoc(fields, [first, second])
  expect(doc.child(0).text).toBe(' 📷')
  expect(doc.child(1).attrs.item).toBe(second)
  expect(doc.child(2).attrs.item).toBe(first)
  expect(readDescription(doc)).toEqual(fields)
})

test('supports an image-only description and ignores missing or unsafe attachment references', () => {
  const unsafe = { ...second, mimeType: 'image/svg+xml' }
  const descriptionImages = ['missing', first.id, unsafe.id].map((attachmentId) => ({
    attachmentId,
    offset: 0,
  }))
  const doc = descriptionDoc({ description: '', descriptionImages }, [first, unsafe])
  expect(readDescription(doc)).toEqual({ description: '', descriptionImages: [descriptionImages[1]] })
})

test('maps draft keys to uploaded IDs in document order and omits files still pending', () => {
  const items: Item[] = [
    { ...first, localId: 'old-key' },
    { ...second, file: new File(['pending'], 'new.webp') },
  ]
  const images = [
    { attachmentId: 'two', offset: 0 },
    { attachmentId: 'old-key', offset: 1 },
  ]
  expect(savedImages(images, items)).toEqual([{ attachmentId: 'one', offset: 1 }])
  expect(savedImages(images, [items[0], { ...second, id: 'saved', localId: 'two' }])).toEqual([
    { attachmentId: 'saved', offset: 0 },
    { attachmentId: 'one', offset: 1 },
  ])
})
