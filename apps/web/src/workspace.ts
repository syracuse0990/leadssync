import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project, Snapshot, Task, TaskInput } from './types'
import { ApiError, currentWorkspace, request } from './api'
import { demoId, demoKey, readDemo } from './demo'

export const rank = (task: Task) => task.rank ?? task.number

export function insertionRank(column: Task[], before?: string) {
  const i = before ? column.findIndex((t) => t.id === before) : column.length
  if (!column.length) return 1
  if (i === 0) return rank(column[0]) - 1
  if (i < 0 || i === column.length) return rank(column[column.length - 1]) + 1
  return (rank(column[i - 1]) + rank(column[i])) / 2
}

function removeTasks(data: Snapshot, ids: Set<string>) {
  data.tasks = data.tasks.filter((t) => !ids.has(t.id))
  data.comments = data.comments.filter((t) => !ids.has(t.taskId))
  data.activities = data.activities.filter((t) => !ids.has(t.taskId))
}

export function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Something went wrong. Try again.'
}

export function useWorkspace() {
  const [data, setData] = useState<Snapshot>()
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

  async function mutate<T>(server: () => Promise<T>, local: (s: Snapshot) => T) {
    try {
      if (demo) {
        const next = readDemo()
        const result = local(next)
        localStorage.setItem(demoKey, JSON.stringify(next))
        apply(next)
        return result
      }
      const result = await server()
      await refresh()
      return result
    } catch (error) {
      if (error instanceof ApiError && [401, 404, 409].includes(error.status)) await refresh()
      notify(errorMessage(error))
      throw error
    }
  }
  async function saveProject(input: Omit<Project, 'id' | 'statuses'>, id?: string) {
    return mutate(
      () => request<Project>(id ? 'projects/' + id : 'projects', id ? 'PUT' : 'POST', input),
      (s) => {
        if (s.projects.some((p) => p.id !== id && p.key === input.key))
          throw Error('This project key is already in use.')
        const project = { ...input, id: id ?? crypto.randomUUID() }
        if (id) s.projects = s.projects.map((p) => (p.id === id ? { ...p, ...project } : p))
        else s.projects.push(project)
        return project
      },
    )
  }
  async function deleteProject(id: string) {
    await mutate(
      () => request('projects/' + id, 'DELETE'),
      (s) => {
        s.projects = s.projects.filter((p) => p.id !== id)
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
        const now = new Date().toISOString()
        const nextNumber =
          1 + Math.max(0, ...s.tasks.filter((t) => t.projectId === input.projectId).map((t) => t.number))
        const task: Task = {
          ...input,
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
  async function comment(taskId: string, text: string) {
    await mutate(
      () => request('tasks/' + taskId + '/comments', 'POST', { text }),
      (s) => {
        s.comments.push({
          id: crypto.randomUUID(),
          taskId,
          authorId: s.user.id,
          text,
          createdAt: new Date().toISOString(),
        })
      },
    )
  }
  return {
    data,
    problem,
    demo,
    toast,
    refresh,
    notify,
    saveProject,
    deleteProject,
    rename,
    saveTask,
    update,
    destroy,
    comment,
  }
}

export type WorkspaceStore = ReturnType<typeof useWorkspace> & { data: Snapshot }
