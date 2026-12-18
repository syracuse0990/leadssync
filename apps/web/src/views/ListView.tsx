import { useRef, useState, type DragEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CornerDownRight,
  Ellipsis,
  GripVertical,
  ListPlus,
  Paperclip,
  Pencil,
  Plus,
  Undo2,
  X,
} from 'lucide-react'
import { ColumnCell, ColumnModal } from '../columns'
import { descendants, groupedRows } from '../hierarchy'
import type { CustomColumn, Task, TaskInput } from '../types'
import { Popover, useLocalState } from '../ui'
import { projectStatuses, statusFor } from '../workflow'
import type { WorkspaceStore } from '../workspace'
import type { ViewProps } from './common'
import { ListCells } from './ListCells'
import './list.css'

interface Props extends ViewProps {
  allTasks?: Task[]
  add?: (values: Partial<TaskInput>) => void
  saveColumn?: WorkspaceStore['saveColumn']
  deleteColumn?: WorkspaceStore['deleteColumn']
  notify?: WorkspaceStore['notify']
}
type DropTarget = { parentId: string } | { status: string }

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]
}

export function ListView({
  tasks,
  allTasks = tasks,
  project,
  members,
  onOpen,
  onUpdate,
  add,
  saveColumn,
  deleteColumn,
  notify,
}: Props) {
  const statuses = projectStatuses(project)
  const columns = project.columns ?? []
  const [modal, setModal] = useState<CustomColumn | 'new'>()
  const [folded, fold] = useLocalState<string[]>('list.groups.' + project.id, [])
  const [collapsed, collapse] = useLocalState<string[]>('list.subtasks.' + project.id, [])
  const [moving, drag] = useState<Task>()
  const [target, hover] = useState<DropTarget>()
  const [pending, setPending] = useState<string[]>([])
  const [marked, mark] = useState<string[]>([])
  const [batch, setBatch] = useState(false)
  const [highlight, setHighlight] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const index = new Map(allTasks.map((t) => [t.id, t]))
  const blocked = moving ? descendants(allTasks, moving.id) : new Set<string>()
  const filtering = tasks.length !== allTasks.length
  const groups = groupedRows(tasks, new Set(filtering ? [] : collapsed))
  const closed = filtering ? [] : folded
  const allClosed = statuses.every((s) => closed.includes(s.id))
  const selection = new Set(marked)
  const selected = tasks.filter((t) => selection.has(t.id))
  const options = {
    people: new Map(members.map((m) => [m.id, m])),
    statuses: statuses.map((s) => ({ id: s.id, label: s.name })),
    assignees: [{ id: '', label: 'Unassigned' }, ...members.map((m) => ({ id: m.id, label: m.name }))],
  }

  function openStatus(id: string) {
    if (folded.includes(id)) fold((old) => old.filter((s) => s !== id))
  }
  function create(status: string, parentId?: string) {
    openStatus(status)
    if (parentId) collapse((old) => old.filter((id) => id !== parentId))
    add?.({ status, parentId: parentId ?? null })
  }
  async function update(task: Task, patch: Partial<TaskInput>) {
    setPending((ids) => [...ids, task.id])
    try {
      await onUpdate(task, patch)
      if (patch.status) openStatus(patch.status)
      if (patch.parentId) collapse((ids) => ids.filter((id) => id !== patch.parentId))
      if (patch.parentId === null) openStatus(patch.status ?? task.status)
    } finally {
      setPending((ids) => ids.filter((id) => id !== task.id))
    }
  }
  function edit(task: Task, patch: Partial<TaskInput>) {
    // Workspace displays the error. The row remains at its last saved value.
    void update(task, patch).catch(() => {})
  }
  async function applySelection(patch: Partial<TaskInput>) {
    setBatch(true)
    try {
      for (const task of selected) {
        await update(task, patch)
        mark((ids) => ids.filter((id) => id !== task.id))
      }
    } catch {
      // Keep the unprocessed rows selected for a retry.
    } finally {
      setBatch(false)
    }
  }
  function stop() {
    drag(undefined)
    hover(undefined)
  }
  function dropZone(to: DropTarget) {
    const valid = moving && (!('parentId' in to) || !blocked.has(to.parentId))
    return {
      onDragOver(e: DragEvent) {
        if (!valid) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        hover(to)
      },
      onDragLeave(e: DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hover(undefined)
      },
      onDrop(e: DragEvent) {
        if (!moving) return
        e.preventDefault()
        stop()
        if (!valid) return
        if ('parentId' in to) {
          if (to.parentId !== moving.parentId) edit(moving, { parentId: to.parentId })
        } else if (moving.parentId || moving.status !== to.status)
          edit(moving, { parentId: null, status: to.status })
      },
    }
  }

  function selectGroup(ids: string[], checked: boolean) {
    const change = new Set(ids)
    mark((old) => (checked ? [...new Set([...old, ...ids])] : old.filter((id) => !change.has(id))))
  }
  async function save(fields: Omit<CustomColumn, 'id'>) {
    if (!saveColumn || !modal) return
    const column = await saveColumn(project.id, fields, modal === 'new' ? undefined : modal.id)
    setHighlight(column.id)
    if (modal === 'new') {
      if (allClosed) openStatus(statuses[0].id)
      requestAnimationFrame(() =>
        list.current?.querySelectorAll('.lt-scroll').forEach((el) => {
          el.scrollLeft = el.scrollWidth
        }),
      )
    }
    notify?.(modal === 'new' ? 'Column added' : 'Column updated')
  }
  const activeColumn = modal === 'new' ? undefined : modal
  return (
    <section className="pv lt" aria-label="Task list">
      <div className="lt-toolbar">
        <div className="lt-heading">
          <h2>Task table</h2>
          {columns.length > 0 ? (
            <Popover
              label="Manage custom columns"
              align="left"
              className="lt-manage"
              trigger={
                <>
                  {columns.length} custom {columns.length === 1 ? 'column' : 'columns'}{' '}
                  <ChevronDown size={12} />
                </>
              }
            >
              {(close) => (
                <>
                  <small>Edit column</small>
                  {columns.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        close()
                        setModal(c)
                      }}
                    >
                      <Pencil />
                      <span className="pv-ellipsis">{c.name}</span>
                    </button>
                  ))}
                </>
              )}
            </Popover>
          ) : (
            <span>0 custom columns</span>
          )}
          <p>
            {moving
              ? 'Drop on a task to nest it, or on a status header to make it a top-level task.'
              : 'Drag a task onto another task to make it a subtask.'}
          </p>
        </div>
        {!filtering && (
          <button
            className="icon-btn"
            title={allClosed ? 'Expand all groups' : 'Collapse all groups'}
            onClick={() => fold(allClosed ? [] : statuses.map((s) => s.id))}
          >
            {allClosed ? <ChevronsUpDown size={17} /> : <ChevronsDownUp size={17} />}
          </button>
        )}
        <button className="lt-new" onClick={() => setModal('new')}>
          <Plus size={16} /> Add column
        </button>
      </div>
      {!!selected.length && (
        <div className="lt-batch">
          <strong>{selected.length} selected</strong>
          <select
            aria-label="Set status for selected tasks"
            value=""
            disabled={batch}
            onChange={(e) => void applySelection({ status: e.target.value })}
          >
            <option value="" disabled>
              Set status
            </option>
            {options.statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Assign selected tasks"
            value="choose"
            disabled={batch}
            onChange={(e) => void applySelection({ assigneeId: e.target.value || null })}
          >
            <option value="choose" disabled>
              Assign to
            </option>
            {options.assignees.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            disabled={batch}
            aria-label="Clear selection"
            onClick={() => mark([])}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div className="lt-groups" ref={list}>
        {statuses.map((status) => {
          const group = groups.get(status.id)
          const rows = group?.rows ?? []
          const ids = rows.map((r) => r.task.id)
          const picked = ids.filter((id) => selection.has(id)).length
          const isClosed = closed.includes(status.id)
          const active = target && 'status' in target && target.status === status.id
          const addTask = () => create(status.id)
          return (
            <section key={status.id} className="lt-group" aria-label={status.name}>
              <header
                className={'lt-bar' + (active ? ' lt-target' : '')}
                {...dropZone({ status: status.id })}
              >
                <i style={{ background: status.color }} />
                <button
                  className="lt-summary"
                  aria-expanded={!isClosed}
                  onClick={() => fold((old) => toggle(old, status.id))}
                  disabled={filtering}
                >
                  {isClosed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                  <i style={{ background: status.color }} />
                  <span className="pv-ellipsis">{status.name}</span>
                  <small>{group?.total ?? 0}</small>
                </button>
                <button className="icon-btn" title={'Add task to ' + status.name} onClick={addTask}>
                  <Plus size={17} />
                </button>
              </header>
              {!isClosed && (
                <>
                  <div className="lt-scroll">
                    <table
                      aria-label={status.name + ' tasks'}
                      style={{
                        minWidth:
                          'calc(clamp(945px, 340px + 61cqw, 1250px) + ' + columns.length * 170 + 'px)',
                      }}
                    >
                      <thead>
                        <tr>
                          <th className="lt-lead">
                            <div>
                              <input
                                type="checkbox"
                                aria-label={'Select all visible in ' + status.name}
                                disabled={!ids.length || batch}
                                checked={!!ids.length && picked === ids.length}
                                ref={(el) => {
                                  if (el) el.indeterminate = !!picked && picked < ids.length
                                }}
                                onChange={(e) => selectGroup(ids, e.target.checked)}
                              />
                              <span className="lt-number">#</span> Task
                            </div>
                          </th>
                          <th>Status</th>
                          <th>Assignee</th>
                          <th>Priority</th>
                          <th>Due date</th>
                          <th>Created by</th>
                          {columns.map((c) => (
                            <th key={c.id} className={highlight === c.id ? 'lt-highlight' : ''}>
                              <button
                                className="lt-column"
                                title={'Edit ' + c.name}
                                aria-label={'Edit column ' + c.name}
                                onClick={() => setModal(c)}
                              >
                                <span className="pv-ellipsis">{c.name}</span>
                                {c.required && <b>*</b>}
                                <Pencil size={12} />
                              </button>
                            </th>
                          ))}
                          <th className="lt-end">
                            <button
                              title="Add custom column"
                              className="icon-btn"
                              onClick={() => setModal('new')}
                            >
                              <Plus size={16} />
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(({ task, depth, childCount }) => {
                          const busy = pending.includes(task.id) || batch
                          const foldedChildren = !filtering && collapsed.includes(task.id)
                          const drop = target && 'parentId' in target && target.parentId === task.id
                          const parent = task.parentId ? index.get(task.parentId) : undefined
                          return (
                            <tr
                              key={task.id}
                              data-task={task.id}
                              data-depth={depth}
                              data-parent={task.parentId ?? undefined}
                              aria-busy={busy}
                              className={
                                drop
                                  ? 'lt-target'
                                  : moving?.id === task.id
                                    ? 'lt-moving'
                                    : selection.has(task.id)
                                      ? 'lt-marked'
                                      : ''
                              }
                              {...dropZone({ parentId: task.id })}
                              draggable={!busy}
                              onDragStart={(e) => {
                                if (busy || (e.target as HTMLElement).closest('input,select,a')) {
                                  e.preventDefault()
                                  return
                                }
                                e.dataTransfer.effectAllowed = 'move'
                                e.dataTransfer.setData('text/plain', task.title)
                                drag(task)
                              }}
                              onDragEnd={stop}
                            >
                              <td className="lt-lead">
                                <div>
                                  <input
                                    type="checkbox"
                                    aria-label={'Select ' + task.title}
                                    disabled={busy}
                                    checked={selection.has(task.id)}
                                    onChange={() => mark((old) => toggle(old, task.id))}
                                  />
                                  <span className="lt-number" title={project.key + '-' + task.number}>
                                    {task.number}
                                  </span>
                                  <span
                                    className="lt-indent"
                                    style={{ paddingLeft: Math.min(5, depth) * 15 }}
                                  >
                                    {depth > 0 && <CornerDownRight size={14} />}
                                    {childCount > 0 ? (
                                      <button
                                        className="lt-toggle"
                                        disabled={filtering}
                                        aria-expanded={!foldedChildren}
                                        aria-label={'Subtasks of ' + task.title}
                                        onClick={() => collapse((old) => toggle(old, task.id))}
                                      >
                                        {foldedChildren ? (
                                          <ChevronRight size={16} />
                                        ) : (
                                          <ChevronDown size={16} />
                                        )}
                                      </button>
                                    ) : (
                                      <span className="lt-grip" title="Drag onto another task">
                                        <GripVertical size={15} />
                                      </span>
                                    )}
                                  </span>
                                  <button
                                    className="lt-title"
                                    aria-label={'Open ' + task.title}
                                    onClick={() => onOpen(task)}
                                    title={parent ? 'Subtask of ' + parent.title : task.title}
                                  >
                                    {parent && !depth && <small>↳ {parent.title}</small>}
                                    <span>{task.title}</span>
                                  </button>
                                  {childCount > 0 && (
                                    <small title={childCount + ' subtasks'}>{childCount}</small>
                                  )}
                                  {!!task.attachments?.length && (
                                    <span className="lt-count" title="Attachments">
                                      <Paperclip size={12} />
                                      {task.attachments.length}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <ListCells
                                task={task}
                                busy={busy}
                                options={options}
                                status={statusFor(project, task.status)}
                                edit={(patch) => edit(task, patch)}
                              />
                              {columns.map((c) => (
                                <td key={c.id} className="lt-custom">
                                  <button
                                    className="lt-mobile-column"
                                    title={'Edit column ' + c.name}
                                    onClick={() => setModal(c)}
                                  >
                                    {c.name}
                                    {c.required ? ' *' : ''}
                                    <Pencil size={11} />
                                  </button>
                                  <ColumnCell
                                    column={c}
                                    value={task.customValues?.[c.id] ?? ''}
                                    taskTitle={task.title}
                                    disabled={busy}
                                    onSave={(value) =>
                                      update(task, {
                                        customValues: { ...task.customValues, [c.id]: value },
                                      })
                                    }
                                  />
                                </td>
                              ))}
                              <td className="lt-end">
                                <Popover
                                  label={'Actions for ' + task.title}
                                  trigger={<Ellipsis size={17} />}
                                  width={220}
                                >
                                  {(close) => (
                                    <>
                                      <button
                                        onClick={() => {
                                          close()
                                          onOpen(task)
                                        }}
                                      >
                                        <Pencil /> Edit task
                                      </button>
                                      <button
                                        onClick={() => {
                                          close()
                                          create(status.id, task.id)
                                        }}
                                      >
                                        <ListPlus /> Add subtask
                                      </button>
                                      {parent && (
                                        <button
                                          disabled={busy}
                                          onClick={() => {
                                            close()
                                            edit(task, { parentId: null })
                                          }}
                                        >
                                          <Undo2 /> Make top-level task
                                        </button>
                                      )}
                                    </>
                                  )}
                                </Popover>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <button
                    className="lt-create"
                    aria-label={'Create task in ' + status.name}
                    onClick={addTask}
                  >
                    <Plus size={15} />
                    Create task
                  </button>
                </>
              )}
            </section>
          )
        })}
      </div>
      {modal && (
        <ColumnModal
          column={activeColumn}
          onSave={save}
          existingNames={columns.filter((c) => c.id !== activeColumn?.id).map((c) => c.name)}
          onDelete={
            activeColumn && deleteColumn
              ? async () => {
                  await deleteColumn(project.id, activeColumn.id)
                  notify?.('Column deleted')
                }
              : undefined
          }
          onClose={() => setModal(undefined)}
        />
      )}
    </section>
  )
}
