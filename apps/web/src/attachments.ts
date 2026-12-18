import { ApiError } from './api'
import type { Attachment, Comment, TaskInput } from './types'

export const maxFiles = 12
export const maxBytes = 25 * 1024 * 1024
export const maxCommentImages = 6

export function commentImageError(images: File[]) {
  if (images.length > maxCommentImages) return 'Attach up to 6 images per comment.'
  if (images.some((file) => mediaType(file.type) !== 'image'))
    return 'Choose PNG, JPEG, GIF, WebP or AVIF images.'
  if (images.some((file) => !file.size)) return 'Empty images cannot be uploaded.'
  if (images.reduce((size, file) => size + file.size, 0) > maxBytes)
    return 'Choose images totaling 25 MB or less.'
  if (
    images.some(
      (file) =>
        !file.name.trim() || /[\\/]/.test(file.name) || new TextEncoder().encode(file.name).length > 255,
    )
  )
    return 'Choose a shorter filename without slashes.'
  return ''
}

// On text-only surfaces, separate the paragraphs on either side of a
// screenshot. Insert from the end to keep the original offsets valid.
export function descriptionSummary({
  description,
  descriptionImages,
}: Pick<TaskInput, 'description' | 'descriptionImages'>) {
  if (!descriptionImages?.length) return description
  return descriptionImages
    .reduceRight((text, { offset }) => text.slice(0, offset) + ' ' + text.slice(offset), description)
    .replace(/\s+/g, ' ')
    .trim()
}

export function clipboardFiles(data: DataTransfer) {
  return data.files.length
    ? [...data.files]
    : Array.from(data.items).flatMap((i) => (i.kind === 'file' ? (i.getAsFile() ?? []) : []))
}

export function mediaType(mime: string) {
  if (/^image\/(png|jpeg|gif|webp|avif)$/i.test(mime)) return 'image'
  if (/^video\/(mp4|webm|ogg|quicktime)$/i.test(mime)) return 'video'
  if (/^audio\/(mpeg|wav|ogg|webm|mp4|flac|x-wav)$/i.test(mime)) return 'audio'
}

export function fileSize(size: number) {
  if (size < 1024) return size + ' B'
  if (size < 1024 * 1024) return Math.ceil(size / 1024) + ' KB'
  return (size / (1024 * 1024)).toFixed(1) + ' MB'
}

async function upload<T>(path: string, body: File | FormData): Promise<T> {
  const headers = new Headers({ 'X-LeadsSync': '1' })
  // For FormData the browser must supply the multipart boundary.
  if (body instanceof File) headers.set('Content-Type', body.type || 'application/octet-stream')
  const response = await fetch('/api/tasks/' + path, {
    method: 'POST',
    headers,
    body,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ApiError(error?.error ?? 'Could not upload this file. Please try again.', response.status)
  }
  return response.json()
}

export function uploadFile(taskId: string, file: File) {
  const params = new URLSearchParams({ name: file.name })
  return upload<Attachment>(taskId + '/attachments?' + params, file)
}

export function uploadComment(taskId: string, text: string, images: File[]) {
  const data = new FormData()
  if (text) data.append('text', text)
  for (const image of images) data.append('images', image)
  return upload<Comment>(taskId + '/comment-images', data)
}

// Demo tasks only keep metadata in localStorage. Store the binary locally without base64 expansion.
function demoFiles<T>(action: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('leadssync-demo', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('attachments')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('attachments', mode)
        tx.onabort = () => reject(tx.error ?? Error('Browser file storage is unavailable.'))
        const result = action(tx.objectStore('attachments'))
        tx.oncomplete = () => resolve(result.result)
      } catch (reason) {
        reject(reason)
      } finally {
        db.close()
      }
    }
  })
}

export const putDemoFile = (id: string, file: File) =>
  demoFiles((store) => store.put(file, id), 'readwrite')
export const getDemoFile = (id: string) =>
  demoFiles<File | undefined>((store) => store.get(id), 'readonly')
export const removeDemoFile = (id: string) => demoFiles((store) => store.delete(id), 'readwrite')
