import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Attachment,
  ModuleSettings,
  Comment,
  CustomColumn,
  Project,
  ProjectModule,
  Snapshot,
  Task,
  TaskInput,
} from './types'
import {
  commentImageError,
  maxFiles,
  putDemoFile,
  removeDemoFile,
  uploadComment,
  uploadFile,
} from './attachments'
import { descendants } from './hierarchy'
import { validateColumnValue } from './columns/validation'
import { ApiError, currentWorkspace, request } from './api'
import { demoId, demoKey, generalModule, readDemo } from './demo'
import { maxModules, moduleSlug, projectSlug } from './modules/slugs'
import { capitalizeModuleName } from './modules/names'
import { applyOrder, importStars, persistOrder, pinnedFirst, type OrderChange } from './modules/order'

export const rank = (task: Task) => task.rank ?? task.number

export function insertionRank(column: Task[], before?: string) {
  const i = before ? column.findIndex((t) => t.id === before) : column.length
  if (!column.length) return 1
  if (i === 0) return rank(column[0]) - 1
  if (i < 0 || i === column.length) return rank(column[column.length - 1]) + 1
  return (rank(column[i - 1]) + rank(column[i])) / 2
}

function removeTasks(data: Snapshot, ids: Set<string>) {
  for (const task of data.tasks) {
    if (ids.has(task.id)) {
      for (const file of task.attachments ?? []) void removeDemoFile(file.id).catch(() => {})
    } else if (task.parentId && ids.has(task.parentId)) {
      task.parentId = null
      task.version++
    }
  }
  for (const comment of data.comments) {
    if (!ids.has(comment.taskId)) continue
    for (const file of comment.attachments ?? []) void removeDemoFile(file.id).catch(() => {})
  }
  data.tasks = data.tasks.filter((t) => !ids.has(t.id))
  data.comments = data.comments.filter((t) => !ids.has(t.taskId))
  data.activities = data.activities.filter((t) => !ids.has(t.taskId))
}

export function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Something went wrong. Try again.'
}

export function useWorkspace() {
  const [data, setData] = useState<Snapshot>()
  const [pendingOrder, setPendingOrder] = useState<OrderChange>()
  const [problem, setProblem] = useState('')
  const [toast, setToast] = useState('')
  const seq = useRef(0)
  const last = useRef<Snapshot>(undefined)
  const notify = useCallback((text: string) => setToast(text), [])
  const demo = data?.workspace.id === demoId
  const apply = useCallback((workspace: Snapshot) => {
    last.current = workspace
    setData(workspace)
    setProblem('')
  }, [])

  const refresh = useCallback(
    async (initial = false) => {
      const ticket = ++seq.current
      try {
        const workspace = await currentWorkspace()
        if (ticket !== seq.current) return
        if (
          workspace &&
          workspace.user.id !== last.current?.user.id &&
          workspace.user.role !== 'super_admin'
        ) {
          await importStars(workspace).catch(() => notify('Could not transfer all saved stars.'))
          if (ticket !== seq.current) return
        }
        if (!workspace && last.current && last.current.workspace.id !== demoId) {
          notify('Session ended. Sign in again to continue.')
        }
        apply(workspace ?? readDemo())
      } catch (error) {
        if (ticket !== seq.current) return
        if (initial && !last.current) apply(readDemo())
        setProblem(errorMessage(error))
      }
    },
    [apply, notify],
  )

  useEffect(() => {
    void refresh(true)
  }, [refresh])
  useEffect(() => {
    const watch = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const storage = (e: StorageEvent) => {
      if (e.key === demoKey && demo) apply(readDemo())
    }
    document.addEventListener('visibilitychange', watch)
    window.addEventListener('storage', storage)
    const interval = demo ? undefined : setInterval(watch, 20000)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', watch)
      window.removeEventListener('storage', storage)
    }
  }, [demo, refresh, apply])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3400)
    return () => clearTimeout(timer)
  }, [toast])

  function commitDemo<T>(local: (s: Snapshot) => T) {
    const next = readDemo()
    const result = local(next)
    localStorage.setItem(demoKey, JSON.stringify(next))
    apply(next)
    return result
  }
  async function mutate<T>(server: () => Promise<T>, local: (s: Snapshot) => T) {
    try {
      if (demo) return commitDemo(local)
      const result = await server()
      await refresh()
      return result
    } catch (error) {
      if (error instanceof ApiError && [401, 404, 409].includes(error.status)) await refresh()
      notify(errorMessage(error))
      throw error
    }
  }
  async function saveProject(
    input: Pick<Project, 'name' | 'key' | 'description' | 'color' | 'views'>,
    id?: string,
  ) {
    return mutate(
      () => request<Project>(id ? 'projects/' + id : 'projects', id ? 'PUT' : 'POST', input),
      (s) => {
        if (s.projects.some((p) => p.id !== id && p.key === input.key))
          throw Error('This project key is already in use.')
        const current = s.projects.find((p) => p.id === id)
        const projectId = id ?? crypto.randomUUID()
        const project = {
          ...current,
          ...input,
          id: projectId,
          slug: projectSlug(s.projects, input.name, current),
          modules: current?.modules ?? [generalModule(projectId)],
        }
        if (id) s.projects = s.projects.map((p) => (p.id === id ? project : p))
        else s.projects.push(project)
        return project
      },
    )
  }
  async function saveModule(projectId: string, name: string, settings: ModuleSettings, id?: string) {
    const url = 'projects/' + projectId + '/modules'
    name = capitalizeModuleName(name.trim())
    if (!name || [...name].length > 80) throw Error('Enter a module name of up to 80 characters.')
    return mutate(
      () =>
        request<ProjectModule>(id ? url + '/' + id : url, id ? 'PUT' : 'POST', { name, ...settings }),
      (s) => {
        const project = s.projects.find((p) => p.id === projectId)
        const current = project?.modules.find((m) => m.id === id)
        if (!project || (id && !current)) throw Error('This module is no longer available.')
        if (!id && project.modules.length >= maxModules)
          throw Error('This project has reached its module limit.')
        const module = {
          ...settings,
          id: id ?? crypto.randomUUID(),
          name,
          slug: moduleSlug(project, name, current),
        }
        if (id) project.modules = project.modules.map((m) => (m.id === id ? module : m))
        else project.modules.push(module)
        return module
      },
    )
  }
  async function deleteModule(projectId: string, id: string) {
    await mutate(
      () => request('projects/' + projectId + '/modules/' + id, 'DELETE'),
      (s) => {
        const project = s.projects.find((p) => p.id === projectId)
        if (!project || project.modules.length < 2)
          throw Error('Keep at least one module in the project.')
        if (s.tasks.some((t) => t.moduleId === id))
          throw Error('Move all tasks before deleting this module.')
        project.modules = project.modules.filter((m) => m.id !== id)
      },
    )
  }
  async function deleteProject(id: string) {
    await mutate(
      () => request('projects/' + id, 'DELETE'),
      (s) => {
        s.projects = s.projects.filter((p) => p.id !== id)
        s.starredProjects = s.starredProjects.filter((star) => star !== id)
        removeTasks(s, new Set(s.tasks.filter((t) => t.projectId === id).map((t) => t.id)))
      },
    )
  }
  async function rename(name: string) {
    await mutate(
      () => request('workspace', 'PATCH', { name }),
      (s) => {
        s.workspace.name = name
      },
    )
  }
  async function saveColumn(projectId: string, fields: Omit<CustomColumn, 'id'>, id?: string) {
    const url = 'projects/' + projectId + '/columns'
    return mutate(
      () => request<CustomColumn>(id ? url + '/' + id : url, id ? 'PUT' : 'POST', fields),
      (s) => {
        const project = s.projects.find((p) => p.id === projectId)!
        const column = { ...fields, id: id ?? crypto.randomUUID() }
        const columns = project.columns ?? []
        if (!id && columns.length >= 30) throw Error('Use up to 30 custom columns per project.')
        if (columns.some((c) => c.id !== id && c.name.toLowerCase() === column.name.toLowerCase()))
          throw Error('This column name is already in use.')
        for (const task of s.tasks) {
          const value = task.customValues?.[column.id]
          if (task.projectId === projectId && value && validateColumnValue(column, value))
            throw Error('Some saved values do not fit this column. Update those tasks first.')
        }
        project.columns = id ? columns.map((c) => (c.id === id ? column : c)) : [...columns, column]
        return column
      },
    )
  }
  async function deleteColumn(projectId: string, id: string) {
    await mutate(
      () => request('projects/' + projectId + '/columns/' + id, 'DELETE'),
      (s) => {
        const project = s.projects.find((p) => p.id === projectId)!
        project.columns = project.columns?.filter((c) => c.id !== id)
        for (const t of s.tasks)
          if (t.projectId === projectId && t.customValues && Object.hasOwn(t.customValues, id)) {
            delete t.customValues[id]
            t.version++
          }
      },
    )
  }
  async function addAttachment(taskId: string, file: File): Promise<Attachment> {
    if (!demo) return uploadFile(taskId, file)
    const meta = { id: crypto.randomUUID(), name: file.name, size: file.size, mimeType: file.type }
    await putDemoFile(meta.id, file)
    try {
      return commitDemo((s) => {
        const task = s.tasks.find((t) => t.id === taskId)
        if (!task) throw Error('This task was deleted.')
        if ((task.attachments?.length ?? 0) >= maxFiles)
          throw Error('This task already has 12 attachments.')
        task.attachments = [...(task.attachments ?? []), meta]
        return meta
      })
    } catch (reason) {
      await removeDemoFile(meta.id)
      throw reason
    }
  }
  async function deleteAttachment(taskId: string, id: string) {
    if (!demo) return request('attachments/' + id, 'DELETE')
    commitDemo((s) => {
      const task = s.tasks.find((t) => t.id === taskId)
      if (!task) return
      task.attachments = task.attachments?.filter((file) => file.id !== id)
      if (task.descriptionImages?.some((image) => image.attachmentId === id)) {
        task.descriptionImages = task.descriptionImages.filter((image) => image.attachmentId !== id)
        task.version++
        task.updatedAt = new Date().toISOString()
      }
    })
    await removeDemoFile(id)
  }
  async function saveTask(input: TaskInput, original?: Task) {
    const body = original
      ? { ...input, rank: input.rank ?? original.rank, version: original.version }
      : input
    return mutate(
      () => request<Task>(original ? 'tasks/' + original.id : 'tasks', original ? 'PUT' : 'POST', body),
      (s) => {
        const before = original && s.tasks.find((t) => t.id === original.id)
        if (original && before?.version !== original.version)
          throw Error('This task changed. Reopen it to see the latest version.')
        if (
          input.parentId &&
          (!s.tasks.some(
            (t) =>
              t.projectId === input.projectId &&
              t.moduleId === input.moduleId &&
              t.id === input.parentId,
          ) ||
            (before && descendants(s.tasks, before.id).has(input.parentId)))
        )
          throw Error('Choose another parent task in this module.')
        const project = s.projects.find((p) => p.id === input.projectId)
        if (!project?.modules.some((m) => m.id === input.moduleId))
          throw Error('Choose a module in this project.')
        for (const column of project.columns ?? []) {
          const required = column.required && (!before || !!before.customValues?.[column.id])
          const error = validateColumnValue(column, input.customValues?.[column.id] ?? '', required)
          if (error) throw Error(column.name + ' — ' + error)
        }
        const now = new Date().toISOString()
        if (before && before.moduleId !== input.moduleId) {
          const branch = descendants(s.tasks, before.id)
          for (const child of s.tasks) {
            if (child.id === before.id || !branch.has(child.id)) continue
            child.moduleId = input.moduleId
            child.version++
            child.updatedAt = now
          }
        }
        const nextNumber =
          1 + Math.max(0, ...s.tasks.filter((t) => t.projectId === input.projectId).map((t) => t.number))
        const task: Task = {
          ...input,
          createdBy: before?.createdBy ?? s.user.id,
          attachments: before?.attachments ?? [],
          rank: input.rank ?? before?.rank ?? before?.number ?? nextNumber,
          id: before?.id ?? crypto.randomUUID(),
          number: before?.number ?? nextNumber,
          version: (before?.version ?? 0) + 1,
          createdAt: before?.createdAt ?? now,
          updatedAt: now,
        }
        s.tasks = before ? s.tasks.map((t) => (t.id === task.id ? task : t)) : [...s.tasks, task]
        s.activities.push({
          id: crypto.randomUUID(),
          taskId: task.id,
          authorId: s.user.id,
          text: before ? 'updated this task' : 'created this task',
          createdAt: now,
        })
        return task
      },
    )
  }
  async function update(task: Task, patch: Partial<TaskInput>) {
    await saveTask({ ...task, ...patch }, task)
  }
  async function destroy(id: string) {
    await mutate(
      () => request('tasks/' + id, 'DELETE'),
      (s) => removeTasks(s, new Set([id])),
    )
  }
  async function comment(taskId: string, text: string, images: File[] = []) {
    text = text.trim()
    if (!text && !images.length) throw Error('Write a comment or add an image.')
    if ([...text].length > 4000) throw Error('Use up to 4,000 characters per comment.')
    const issue = commentImageError(images)
    if (issue) throw Error(issue)
    const attachments: Attachment[] = []
    try {
      if (demo) {
        for (const file of images) {
          // Demo uploads skip server validation. Only store images the browser can decode.
          const bitmap = await createImageBitmap(file).catch(() => {
            throw Error('Could not read ' + file.name + '. Choose another image.')
          })
          bitmap.close()
          const id = crypto.randomUUID()
          await putDemoFile(id, file)
          attachments.push({ id, name: file.name, size: file.size, mimeType: file.type })
        }
      }
      await mutate(
        () =>
          images.length
            ? uploadComment(taskId, text, images)
            : request<Comment>('tasks/' + taskId + '/comments', 'POST', { text }),
        (s) => {
          if (!s.tasks.some((task) => task.id === taskId)) throw Error('This task was deleted.')
          const entry = {
            id: crypto.randomUUID(),
            taskId,
            authorId: s.user.id,
            text,
            attachments,
            createdAt: new Date().toISOString(),
          }
          s.comments.push(entry)
          return entry
        },
      )
    } catch (error) {
      await Promise.allSettled(attachments.map((file) => removeDemoFile(file.id)))
      throw error
    }
  }
  async function changeOrder(change: OrderChange) {
    if (pendingOrder) return
    setPendingOrder(change)
    try {
      await mutate(
        () => persistOrder(change),
        (s) => {
          const next = applyOrder(s, change)
          if (!next) throw Error('The list changed. Refresh and try again.')
          Object.assign(s, next)
        },
      )
    } catch {
      // mutate displays the error. Clearing the preview restores the saved order.
    } finally {
      setPendingOrder(undefined)
    }
  }
  const display = useMemo(() => {
    if (!data) return
    const next = pendingOrder ? (applyOrder(data, pendingOrder) ?? data) : data
    return { ...next, projects: pinnedFirst(next.projects, next.starredProjects) }
  }, [data, pendingOrder])
  return {
    data: display,
    changeOrder,
    ordering: !!pendingOrder,
    problem,
    demo,
    toast,
    refresh,
    notify,
    saveProject,
    deleteProject,
    saveModule,
    deleteModule,
    rename,
    saveColumn,
    deleteColumn,
    addAttachment,
    deleteAttachment,
    saveTask,
    update,
    destroy,
    comment,
  }
}

export type WorkspaceStore = ReturnType<typeof useWorkspace> & { data: Snapshot }
