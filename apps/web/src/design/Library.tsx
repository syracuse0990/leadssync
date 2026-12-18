import { useState, type FormEvent } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpDown,
  Check,
  Clock3,
  Copy,
  Ellipsis,
  FilePlus2,
  FileSliders,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react'
import { formatDistanceToNowStrict, isThisMinute } from 'date-fns'
import { Modal, Popover, useLocalState } from '../ui'
import { errorMessage } from '../workspace'
import type { FileInfo, LibraryProps, StudioProject, Template } from './types'
import './library.css'

type Item = FileInfo | StudioProject
type Dialog =
  | { kind: 'project'; starter?: Template }
  | { kind: 'file'; starter: Template }
  | { kind: 'rename' | 'archive' | 'restore'; item: Item }
type View = 'All' | 'Starred' | 'Archive'
const tabs = { All: FolderOpen, Starred: Star, Archive } satisfies Record<View, unknown>
const starters = [
  ['blank', 'Blank canvas'],
  ['mobile', 'Mobile app'],
  ['dashboard', 'Dashboard'],
  ['landing', 'Landing page'],
] as const

function file(item: Item): item is FileInfo {
  return 'designProjectId' in item
}

function Folder({ color }: { color?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 44 38" className="ds-lib-folder" style={{ color }}>
      <path fill="currentColor" d="M2 6a4 4 0 014-4h9c4 0 5 5 9 5h14a4 4 0 014 4v20H2z" />
      <rect fill="#fff" opacity=".9" x="6" y="10" width="32" height="19" rx="2" />
      <path
        fill="currentColor"
        d="M1 17a4 4 0 014-4h34a4 4 0 014 4l-2 15a4 4 0 01-4 4H7a4 4 0 01-4-4z"
      />
      <path
        fill="#fff"
        opacity=".27"
        d="M1 17a4 4 0 014-4h34a4 4 0 014 4l-2 15a4 4 0 01-4 4H7a4 4 0 01-4-4z"
      />
    </svg>
  )
}

// The same miniatures appear in the first-run gallery and the file chooser.
function Starter({ template }: { template: Template }) {
  return (
    <span aria-hidden="true" className={'ds-lib-art ds-lib-' + template}>
      {template === 'blank' ? (
        <Plus />
      ) : template === 'landing' ? (
        <span className="ds-lib-travel">
          Explore
          <br />
          the valley
        </span>
      ) : template === 'mobile' ? (
        <svg viewBox="0 0 190 100">
          <rect x="53" y="8" width="84" height="133" rx="12" fill="#16182e" />
          <text x="63" y="28" fontWeight="600" fontSize="9" fill="white">
            Activity
          </text>
          <circle cx="122" cy="25" r="5" fill="#b6abff" />
          <circle cx="95" cy="62" r="22" strokeWidth="5" stroke="#373954" fill="none" />
          <circle
            cx="95"
            cy="62"
            r="22"
            strokeWidth="5"
            stroke="#93f4bc"
            strokeLinecap="round"
            strokeDasharray="116 138"
            transform="rotate(-90 95 62)"
            fill="none"
          />
          <circle
            cx="95"
            cy="62"
            r="15"
            strokeWidth="4"
            stroke="#b6abff"
            strokeLinecap="round"
            strokeDasharray="58 94"
            transform="rotate(-90 95 62)"
            fill="none"
          />
          <rect x="63" y="92" width="64" height="25" rx="5" fill="#343450" />
        </svg>
      ) : (
        <svg viewBox="0 0 190 100">
          <rect x="12" y="11" width="166" height="105" rx="6" fill="white" />
          <rect x="20" y="20" width="9" height="9" rx="2" fill="#6858e3" />
          <path d="M46 11V100" stroke="#ecedf7" />
          {[19, 14, 16, 12].map((width, i) => (
            <rect
              key={i}
              x="20"
              y={37 + i * 9}
              width={width}
              height="3"
              rx="1.5"
              fill={i ? '#dde1ec' : '#978df2'}
            />
          ))}
          <text x="55" y="28" fontSize="8" fontWeight="650" fill="#292641">
            Overview
          </text>
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              x={55 + i * 39}
              y="36"
              width="35"
              height="15"
              rx="3"
              fill={['#e4deff', '#def6f4', '#ffe9d9'][i]}
            />
          ))}
          {[12, 19, 15, 24, 20, 30, 29, 26, 36, 33, 38, 28].map((height, i) => (
            <rect
              key={i}
              x={56 + i * 9.5}
              y={94 - height}
              width="6"
              height={height}
              rx="1.7"
              fill={i % 3 ? '#7368e5' : '#b1a6fb'}
            />
          ))}
        </svg>
      )}
    </span>
  )
}

type LibraryDialogProps = {
  dialog: Dialog
  controls: LibraryProps
  project?: StudioProject
  change: (next?: Dialog) => void
}

function LibraryDialog({ dialog, controls, project, change }: LibraryDialogProps) {
  const { data, library, busy } = controls
  const [problem, fail] = useState('')
  const [saving, save] = useState(false)
  const [template, pick] = useState<Template>(('starter' in dialog && dialog.starter) || 'blank')
  const [link, setLink] = useState('')
  const active = library.projects.filter((p) => !p.archived)
  const item = 'item' in dialog ? dialog.item : undefined
  const subject = item && file(item) ? 'file' : 'project'
  const action = {
    project: 'Create project',
    file: 'Create file',
    rename: 'Save changes',
    archive: 'Archive ' + subject,
    restore: 'Restore ' + subject,
  }[dialog.kind]
  const title = {
    project: 'New design project',
    file: 'New design file',
    rename: 'Rename ' + subject,
    archive: action,
    restore: action,
  }[dialog.kind]
  const locked = saving || busy
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (locked) return
    const form = new FormData(e.currentTarget)
    const name = String(form.get('name') ?? item?.name ?? '').trim()
    if (!name) return fail('Enter a name to continue.')
    fail('')
    save(true)
    try {
      if (dialog.kind === 'project') {
        await controls.createProject(name, link || null)
        // When starting with a template, keep that choice through project creation.
        if (dialog.starter) return change({ kind: 'file', starter: dialog.starter })
      } else if (dialog.kind === 'file') {
        const target = project ?? active.find((p) => p.id === form.get('destination'))
        if (!target || target.archived) throw Error('Choose an active design project.')
        await controls.createFile(target, name, template)
      } else {
        const archived = dialog.kind === 'archive'
        if (file(dialog.item)) await controls.changeFile(dialog.item, name, archived)
        else await controls.changeProject(dialog.item, name, archived)
      }
      change()
    } catch (reason) {
      fail(errorMessage(reason))
    } finally {
      save(false)
    }
  }
  return (
    <Modal title={title} wide={dialog.kind === 'file'} onClose={() => !locked && change()}>
      <form className="stack ds-lib-form" onSubmit={submit}>
        {dialog.kind === 'project' && dialog.starter && (
          <p>Choose a home for your new file. You’ll name the file next.</p>
        )}
        {dialog.kind === 'archive' || dialog.kind === 'restore' ? (
          <p>
            {dialog.kind === 'archive' ? 'Archive' : 'Restore'} <strong>{dialog.item.name}</strong> for
            everyone with access?
            {dialog.kind === 'archive' &&
              (file(dialog.item)
                ? ' You can restore it from the Archive tab.'
                : ' The files inside will be unavailable until the project is restored.')}
          </p>
        ) : (
          <label>
            {dialog.kind === 'file' || (item && file(item)) ? 'File name' : 'Project name'}
            <input
              data-focus
              name="name"
              required
              maxLength={100}
              defaultValue={item?.name}
              placeholder={dialog.kind === 'file' ? 'e.g. Checkout screens' : 'e.g. Customer portal'}
            />
          </label>
        )}
        {dialog.kind === 'project' && (
          <label>
            Link to project
            <select
              aria-label="Link to project"
              aria-describedby="ds-access"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            >
              <option value="">No link · Entire workspace</option>
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <small id="ds-access">
              {link
                ? 'Only people with access to the linked project can view and edit these files.'
                : 'Everyone in this workspace can view and edit these files.'}
            </small>
          </label>
        )}
        {dialog.kind === 'file' && (
          <>
            {project ? (
              <small>Saving in {project.name}</small>
            ) : (
              <label>
                Design project
                <select
                  name="destination"
                  required
                  defaultValue={active.length === 1 ? active[0].id : ''}
                >
                  <option value="" disabled>
                    Choose a design project
                  </option>
                  {active.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <fieldset>
              <legend>Start with</legend>
              <div className="ds-lib-starters">
                {starters.map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="radio"
                      name="starter"
                      checked={key === template}
                      onChange={() => pick(key)}
                    />
                    <Starter template={key} />
                    {label}
                    {key === template && <Check size={16} />}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <footer>
          <button className="secondary" type="button" disabled={locked} onClick={() => change()}>
            Cancel
          </button>
          <button className="primary" disabled={locked}>
            {saving ? 'Saving…' : action}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

type Actions = {
  busy: boolean
  stars: string[]
  star: (id: string) => void
  show: (dialog: Dialog) => void
  duplicate: (item: FileInfo) => void
}

function ItemActions({ item, actions }: { item: Item; actions: Actions }) {
  const starred = actions.stars.includes(item.id)
  const label = (starred ? 'Unstar ' : 'Star ') + item.name
  return (
    <div className="ds-lib-actions">
      <button
        type="button"
        className="icon-btn"
        aria-pressed={starred}
        title={label}
        aria-label={label}
        onClick={() => actions.star(item.id)}
      >
        <Star size={16} fill={starred ? 'currentColor' : 'none'} />
      </button>
      <Popover label={'Actions for ' + item.name} trigger={<Ellipsis size={18} />}>
        {(close) => (
          <>
            <button
              disabled={actions.busy}
              onClick={() => {
                close()
                actions.show({ kind: 'rename', item })
              }}
            >
              <Pencil />
              Rename
            </button>
            {file(item) && (
              <button
                disabled={actions.busy}
                onClick={() => {
                  close()
                  actions.duplicate(item)
                }}
              >
                <Copy />
                Duplicate
              </button>
            )}
            <hr />
            <button
              disabled={actions.busy}
              onClick={() => {
                close()
                actions.show({ kind: 'archive', item })
              }}
            >
              <Archive />
              Archive
            </button>
          </>
        )}
      </Popover>
    </div>
  )
}

function Tile({
  item,
  info,
  color,
  actions,
  open,
}: {
  item: Item
  info: string
  color?: string
  actions: Actions
  open: () => void
}) {
  const date = new Date(item.updatedAt)
  const updated = isThisMinute(date) ? 'Just now' : formatDistanceToNowStrict(date, { addSuffix: true })
  return (
    <article className={file(item) ? 'ds-lib-file' : 'ds-lib-project'}>
      {file(item) ? (
        <div className="ds-lib-cover" aria-hidden="true">
          {item.thumbnail ? (
            <img loading="lazy" src={item.thumbnail} alt="" />
          ) : (
            <FileSliders size={24} />
          )}
        </div>
      ) : (
        <Folder color={color} />
      )}
      <button
        className="ds-lib-open"
        title={item.name}
        aria-label={(item.archived ? 'Restore ' : 'Open ') + item.name}
        onClick={item.archived ? () => actions.show({ kind: 'restore', item }) : open}
      >
        {item.name}
      </button>
      <small title={info}>{info}</small>
      <time dateTime={item.updatedAt} title={date.toLocaleString()}>
        {updated}
      </time>
      {item.archived ? (
        <span className="ds-lib-restore">
          <ArchiveRestore size={15} />
          Restore
        </span>
      ) : (
        <ItemActions item={item} actions={actions} />
      )}
    </article>
  )
}

function Browse({
  controls,
  project,
  actions,
  preference,
}: {
  controls: LibraryProps
  project?: StudioProject
  actions: Actions
  preference: string
}) {
  const { library, data, openProject, openFile, busy } = controls
  const [view, setView] = useState<View>('All')
  const [query, search] = useState('')
  const [sort, order] = useState('recent')
  const [rows, list] = useLocalState(preference + '.list', false)
  const term = query.trim().toLowerCase()
  const byId = new Map(library.projects.map((p) => [p.id, p]))
  const linked = new Map(data.projects.map((p) => [p.id, p]))
  const files = library.files.filter((f) =>
    project ? project.id === f.designProjectId : byId.get(f.designProjectId)?.archived === false,
  )
  const projects = project ? [] : library.projects
  const canCreate = !!project || projects.some((p) => !p.archived)
  const isArchive = view === 'Archive'
  const empty = !projects.length && !files.length
  const start = (starter: Template) => actions.show({ kind: canCreate ? 'file' : 'project', starter })
  function linkLabel(p: StudioProject) {
    if (p.linkedProjectRemoved) return 'Owner only · linked project deleted'
    if (!p.projectId) return 'Entire workspace'
    return linked.get(p.projectId)?.name ?? 'Linked project'
  }
  function matches(item: Item) {
    if (isArchive !== item.archived || (view === 'Starred' && !actions.stars.includes(item.id)))
      return false
    if (!term) return true
    return [
      item.name,
      ...(file(item) ? [item.updatedBy, byId.get(item.designProjectId)?.name] : [linkLabel(item)]),
    ].some((field) => field?.toLowerCase().includes(term))
  }
  function compare(a: Item, b: Item) {
    if (sort === 'name')
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  }
  const folders = projects.filter(matches).sort((a, b) => {
    if (!isArchive && sort === 'recent') {
      const priority = Number(actions.stars.includes(b.id)) - Number(actions.stars.includes(a.id))
      if (priority) return priority
    }
    return compare(a, b)
  })
  const visible = files.filter(matches).sort(compare)
  const gallery = view === 'All' && !term && !visible.length
  const showFiles = !project && view === 'All' && !term && sort === 'recent'
  const newProject = (
    <button
      className={canCreate ? 'secondary' : 'primary'}
      aria-label="New design project"
      disabled={busy}
      onClick={() => actions.show({ kind: 'project' })}
    >
      <FolderPlus /> New project
    </button>
  )
  if (controls.projectId && (!project || project.archived)) {
    return (
      <div className="ds-lib-empty">
        <FolderOpen size={28} />
        <h2>{project ? 'This project is archived' : 'Design project unavailable'}</h2>
        {project && (
          <button className="secondary" onClick={() => actions.show({ kind: 'restore', item: project })}>
            Restore project
          </button>
        )}
        <button className="text-link" onClick={() => openProject()}>
          All projects
        </button>
      </div>
    )
  }

  return (
    <>
      <header className="ds-lib-head">
        {project && (
          <button
            title="All projects"
            aria-label="All projects"
            className="icon-btn"
            onClick={() => openProject()}
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <div className="ds-lib-name">
          <h1 title={project?.name}>{project?.name ?? 'Design'}</h1>
          {project && <small>{linkLabel(project)}</small>}
        </div>
        {project && <ItemActions item={project} actions={actions} />}
        <div className="ds-lib-create">
          {!project && newProject}
          {canCreate && (
            <button className="primary" disabled={busy} onClick={() => start('blank')}>
              <FilePlus2 /> New file
            </button>
          )}
        </div>
      </header>
      {!empty && (
        <div className="ds-lib-tools">
          <nav aria-label="Design library">
            {(Object.keys(tabs) as View[]).map((key) => {
              const Icon = tabs[key]
              return (
                <button
                  key={key}
                  aria-pressed={key === view}
                  onClick={() => {
                    setView(key)
                    search('')
                  }}
                >
                  <Icon size={15} />
                  {key === 'All' ? (project ? 'Files' : 'All designs') : key}
                </button>
              )
            })}
          </nav>
          <div>
            <label className="search-box">
              <Search size={15} />
              <input
                type="search"
                aria-label="Search designs"
                placeholder={project ? 'Search files' : 'Search projects and files'}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label className="ds-lib-sort" title="Sort designs">
              <ArrowUpDown size={15} />
              <select aria-label="Sort designs" value={sort} onChange={(e) => order(e.target.value)}>
                <option value="recent">Last edited</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
            <button
              className="icon-btn"
              aria-label={rows ? 'Grid view' : 'List view'}
              title={rows ? 'Grid view' : 'List view'}
              onClick={() => list(!rows)}
            >
              {rows ? <LayoutGrid size={17} /> : <List size={18} />}
            </button>
          </div>
        </div>
      )}
      {gallery && (
        <section className="ds-lib-gallery">
          <h2>Start a file</h2>
          <div className="ds-lib-starters">
            {starters.map(([key, label]) => (
              <button type="button" key={key} disabled={busy} onClick={() => start(key)}>
                <Starter template={key} />
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      {folders.length > 0 && (
        <section>
          <h2>
            <FolderOpen /> Projects <span>{folders.length}</span>
          </h2>
          <div className="ds-lib-grid" data-list={rows}>
            {folders.map((p) => {
              const count = library.files.filter((f) => f.designProjectId === p.id && !f.archived).length
              return (
                <Tile
                  key={p.id}
                  item={p}
                  actions={actions}
                  info={count + (count === 1 ? ' file' : ' files') + ' · ' + linkLabel(p)}
                  color={linked.get(p.projectId ?? '')?.color}
                  open={() => openProject(p.id)}
                />
              )
            })}
          </div>
        </section>
      )}
      {visible.length > 0 && (
        <section>
          <h2>
            {showFiles ? (
              <>
                <Clock3 /> Recently edited
              </>
            ) : (
              <>
                <FileSliders /> Files
              </>
            )}{' '}
            <span>{visible.length}</span>
          </h2>
          <div className="ds-lib-grid" data-list={rows}>
            {visible.map((f) => (
              <Tile
                key={f.id}
                item={f}
                actions={actions}
                info={[!project && byId.get(f.designProjectId)?.name, f.updatedBy]
                  .filter(Boolean)
                  .join(' · ')}
                open={() => openFile(f.id)}
              />
            ))}
          </div>
        </section>
      )}
      {!folders.length && !visible.length && (!gallery || !canCreate) && (
        <div className="ds-lib-empty" role="status">
          {term ? (
            <>
              <Search size={24} />
              <h2>No matching designs</h2>
              <button className="text-link" onClick={() => search('')}>
                Clear search
              </button>
            </>
          ) : isArchive ? (
            <>
              <Archive size={24} />
              <h2>Archive is empty</h2>
              <p>Archived {project ? 'files' : 'projects and files'} can be restored here.</p>
            </>
          ) : view === 'Starred' ? (
            <>
              <Star size={24} />
              <h2>No stars yet</h2>
              <p>Star {project ? 'files' : 'projects or files'} to keep them handy on this device.</p>
            </>
          ) : (
            <>
              <Folder />
              <h2>Keep your designs together</h2>
              <p>
                Create a design project for your team or link one to an existing project to share its
                access.
              </p>
              <button
                className="text-link"
                disabled={busy}
                onClick={() => actions.show({ kind: 'project' })}
              >
                <Plus size={15} /> Create a design project
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}

export default function Library(controls: LibraryProps) {
  const { data, projectId, library } = controls
  const preference = 'leadssync.design.' + data.workspace.id + '.' + data.user.id
  const [stars, setStars] = useLocalState<string[]>(preference + '.stars', [])
  const [dialog, change] = useState<Dialog>()
  const [problem, fail] = useState('')
  const project = library.projects.find((p) => p.id === projectId)
  const actions: Actions = {
    busy: controls.busy,
    stars,
    star: (id) =>
      setStars((items) => (items.includes(id) ? items.filter((i) => i !== id) : [...items, id])),
    show: (next) => {
      fail('')
      change(next)
    },
    duplicate: (item) => {
      fail('')
      void controls.duplicateFile(item).catch((reason) => fail(errorMessage(reason)))
    },
  }
  return (
    <div className="ds-lib section-area">
      {problem && (
        <div className="ds-lib-error" role="alert">
          {problem}
          <button className="icon-btn" aria-label="Dismiss" onClick={() => fail('')}>
            <X size={15} />
          </button>
        </div>
      )}
      <Browse
        key={projectId}
        controls={controls}
        project={project}
        actions={actions}
        preference={preference}
      />
      {dialog && (
        <LibraryDialog
          key={dialog.kind}
          dialog={dialog}
          project={project}
          controls={controls}
          change={change}
        />
      )}
    </div>
  )
}
