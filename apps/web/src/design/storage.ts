import { request, ApiError } from '../api'
import { getDemoFile, putDemoFile, removeDemoFile } from '../attachments'
import { uid } from './scene'
import type { Catalog, FileInfo, StudioFile, StudioProject } from './types'

const key = 'leadssync.design.demo'
function demoIndex(): Catalog {
  return JSON.parse(localStorage.getItem(key) ?? '{"projects":[],"files":[]}')
}
const now = () => new Date().toISOString()
const missing = () => new ApiError('This design is no longer available.', 404)
const stale = () => new ApiError('This design has changed. Refresh to see the latest version.', 409)

function checkName(name: string) {
  if (!name.trim() || [...name].length > 100) throw Error('Use a name of up to 100 characters.')
  return name.trim()
}

// Demo metadata is local and binaries are kept in IndexedDB. A revision-specific
// key prevents a racing save from replacing the snapshot the index points to.
async function record(info: FileInfo, content: string, previous?: FileInfo) {
  const token = 'design.' + uid()
  await putDemoFile(token, new File([content], 'design'))
  try {
    const data = demoIndex()
    const parent = data.projects.find((p) => p.id === info.designProjectId)
    if (!parent || parent.archived) throw missing()
    const old = data.files.find((f) => f.id === info.id) as (FileInfo & { token: string }) | undefined
    if (previous && old?.version !== previous.version) throw stale()
    data.files = [{ ...info, token } as FileInfo, ...data.files.filter((f) => f.id !== info.id)]
    parent.updatedAt = info.updatedAt
    localStorage.setItem(key, JSON.stringify(data))
    if (old?.token?.startsWith('design.')) void removeDemoFile(old.token).catch(() => {})
    return info
  } catch (e) {
    void removeDemoFile(token).catch(() => {})
    throw e
  }
}

export class StudioStorage {
  readonly demo: boolean
  private author: string
  constructor(demo: boolean, author: string) {
    this.demo = demo
    this.author = author
  }
  async catalog(): Promise<Catalog> {
    return this.demo ? demoIndex() : request('design')
  }
  async project(name: string, projectId: string | null) {
    const body = { name: checkName(name), projectId }
    if (!this.demo) return request<StudioProject>('design/projects', 'POST', body)
    const data = demoIndex()
    const project: StudioProject = {
      ...body,
      id: uid(),
      archived: false,
      updatedAt: now(),
      linkedProjectRemoved: false,
    }
    data.projects.unshift(project)
    localStorage.setItem(key, JSON.stringify(data))
    return project
  }
  async editProject(project: StudioProject, name: string, archived: boolean) {
    const body = { name: checkName(name), archived }
    if (!this.demo) return request<StudioProject>('design/projects/' + project.id, 'PATCH', body)
    const data = demoIndex()
    const item = data.projects.find((p) => p.id === project.id)
    if (!item) throw missing()
    Object.assign(item, body, { updatedAt: now() })
    localStorage.setItem(key, JSON.stringify(data))
    return item
  }
  async file(id: string, since?: number): Promise<StudioFile | null> {
    if (!this.demo) {
      const value = await request<StudioFile | { unchanged: true }>(
        'design/files/' + id + (since === undefined ? '' : '?since=' + since),
      )
      return 'unchanged' in value ? null : value
    }
    const data = demoIndex()
    const info = data.files.find((f) => f.id === id) as (FileInfo & { token: string }) | undefined
    if (!info || data.projects.find((p) => p.id === info.designProjectId)?.archived) throw missing()
    if (info.version === since) return null
    const value = await getDemoFile(info.token)
    if (!value) throw missing()
    return { ...info, content: await value.text() }
  }
  async create(designProjectId: string, name: string, content: string, thumbnail: string) {
    const body = { name: checkName(name), designProjectId, content, thumbnail }
    if (!this.demo) return request<StudioFile>('design/files', 'POST', body)
    return record(
      {
        id: uid(),
        name: body.name,
        version: 1,
        updatedAt: now(),
        updatedBy: this.author,
        designProjectId,
        thumbnail,
        archived: false,
      },
      content,
    )
  }
  async save(info: FileInfo, content: string, thumbnail: string) {
    if (content.length > 4194304)
      throw Error('File history is full. Export your work and start another file.')
    const { id, version } = info
    if (!this.demo)
      return request<FileInfo>('design/files/' + id, 'PUT', { content, thumbnail, version })
    const latest = demoIndex().files.find((f) => f.id === id)
    if (!latest || latest.archived) throw missing()
    return record(
      { ...latest, thumbnail, version: version + 1, updatedAt: now(), updatedBy: this.author },
      content,
      info,
    )
  }
  async editFile(info: FileInfo, name: string, archived: boolean) {
    const body = { name: checkName(name), archived, version: info.version }
    if (!this.demo) return request<FileInfo>('design/files/' + info.id, 'PATCH', body)
    const data = demoIndex()
    const item = data.files.find((f) => f.id === info.id)
    if (!item) throw missing()
    if (item.version !== info.version) throw stale()
    Object.assign(item, body, { version: info.version + 1, updatedAt: now(), updatedBy: this.author })
    localStorage.setItem(key, JSON.stringify(data))
    return item
  }
  async upload(project: string, file: File) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 10485760)
      throw Error('Choose a PNG, JPEG, WebP or GIF up to 10 MB.')
    if (this.demo) {
      const id = uid()
      await putDemoFile('studio.' + project + '.' + id, file)
      return id
    }
    const result = await fetch(
      '/api/design/projects/' + project + '/images?name=' + encodeURIComponent(file.name),
      {
        method: 'POST',
        headers: { 'X-LeadsSync': '1', 'Content-Type': file.type },
        body: file,
      },
    )
    const value = await result.json().catch(() => null)
    if (!result.ok || !value?.id) throw Error(value?.error || 'Unable to upload this image.')
    return String(value.id)
  }
  async image(project: string, id: string) {
    const img = new Image()
    let objectUrl = ''
    if (id === 'valley') img.src = '/valley.webp'
    else if (this.demo) {
      const file = await getDemoFile('studio.' + project + '.' + id)
      if (!file) throw missing()
      objectUrl = URL.createObjectURL(file)
      img.src = objectUrl
    } else img.src = '/api/design/projects/' + project + '/images/' + id
    try {
      await img.decode()
      return img
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }
}
