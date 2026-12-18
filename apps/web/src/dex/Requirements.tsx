import { useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ClipboardList,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { FileList, FilePicker } from './Files'
import { ExpectedTimeline, RequestPlan } from './ExpectedTimeline'
import { displayDate, priorities, schedule } from './planning'
import { pendingApproval } from './workflow'
import type { DexAction, DexState, Priority, Requirement, Send, Stakeholder } from './types'

interface Props {
  state: DexState
  send: Send
  moduleId: string
  demo: boolean
  busy: boolean
  onDesign: () => void
}
type Edit = { kind: 'stakeholder'; row?: Stakeholder } | { kind: 'requirement'; row?: Requirement }
const types = { stakeholder: 'Stakeholder', department: 'Department', person: 'Person' }
const order = { high: 0, normal: 1, low: 2 }

// Submitting an untouched scope edit would revoke the current public review.
function unchanged(edit: Edit, action: DexAction) {
  if (edit.kind === 'stakeholder' && edit.row && action.action === 'stakeholder') {
    const row = edit.row
    return (
      action.name === row.name &&
      action.kind === row.kind &&
      action.contact === row.contact &&
      action.need === row.need
    )
  }
  if (edit.kind === 'requirement' && edit.row && action.action === 'requirement') {
    const row = edit.row
    return (
      action.title === row.title &&
      action.stakeholderId === row.stakeholderId &&
      action.neededBy === row.neededBy &&
      action.priority === (row.priority ?? 'normal') &&
      action.details === row.details &&
      action.evidence === row.evidence &&
      row.files.length === action.fileIds.length &&
      row.files.every((file, i) => file.id === action.fileIds[i])
    )
  }
  return false
}

function Entry({
  state,
  send,
  moduleId,
  demo,
  busy,
  edit,
  close,
}: Omit<Props, 'onDesign'> & { edit: Edit; close: () => void }) {
  const [uploading, setUploading] = useState(false)
  const [files, setFiles] = useState(edit.kind === 'requirement' ? (edit.row?.files ?? []) : [])
  const [neededBy, setNeededBy] = useState(edit.kind === 'requirement' ? (edit.row?.neededBy ?? '') : '')
  const release = state.timeline?.targetDate
  const [error, report] = useState('')
  const [removing, confirm] = useState(false)
  const locked = busy || uploading
  const dismiss = () => {
    if (!locked) close()
  }
  const title = (removing ? 'Remove ' : edit.row ? 'Edit ' : 'Add ') + edit.kind
  const inUse =
    edit.kind === 'stakeholder' && state.requirements.some((r) => r.stakeholderId === edit.row?.id)
  async function save(action: DexAction) {
    if (locked) return
    if (unchanged(edit, action)) return close()
    report('')
    try {
      await send(action)
      close()
    } catch (e) {
      report(errorMessage(e))
    }
  }
  return (
    <Modal wide title={title} onClose={dismiss}>
      <form
        className="stack dx-form dx-request"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const value = (name: string) => String(form.get(name) ?? '').trim()
          const id = edit.row?.id
          if (removing && id)
            void save({
              action: edit.kind === 'requirement' ? 'removeRequirement' : 'removeStakeholder',
              id,
            })
          else if (edit.kind === 'stakeholder')
            void save({
              action: edit.kind,
              id,
              kind: value('kind') as Stakeholder['kind'],
              name: value('name'),
              contact: value('contact'),
              need: value('need'),
            })
          else
            void save({
              action: edit.kind,
              id,
              title: value('title'),
              stakeholderId: value('stakeholderId'),
              priority: value('priority') as Priority,
              neededBy: neededBy || undefined,
              details: value('details'),
              evidence: value('evidence'),
              fileIds: files.map((f) => f.id),
            })
        }}
      >
        {removing ? (
          <p>
            Remove this {edit.kind} and any attached evidence from the module? This cannot be undone.
          </p>
        ) : edit.kind === 'stakeholder' ? (
          <>
            <label>
              Type
              <select name="kind" defaultValue={edit.row?.kind}>
                {Object.entries(types).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Name
              <input
                required
                data-focus
                name="name"
                defaultValue={edit.row?.name}
                maxLength={120}
                placeholder="e.g. Finance team"
              />
            </label>
            <label>
              Contact
              <input
                name="contact"
                defaultValue={edit.row?.contact}
                placeholder="Email, phone or point of contact"
                maxLength={250}
              />
            </label>
            <label>
              What do they need?
              <textarea
                name="need"
                rows={4}
                defaultValue={edit.row?.need}
                maxLength={2000}
                placeholder="Describe the problem or desired outcome."
              />
            </label>
            {inUse && <small>Reassign this stakeholder’s requirements before removing them.</small>}
          </>
        ) : (
          <>
            <label>
              Requirement title
              <input
                data-focus
                required
                name="title"
                defaultValue={edit.row?.title}
                maxLength={160}
                placeholder="e.g. Let customers reset their password"
              />
            </label>
            <div className="dx-request-fields">
              <label>
                Requested by
                <select name="stakeholderId" required defaultValue={edit.row?.stakeholderId}>
                  {state.stakeholders.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {types[s.kind]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select name="priority" defaultValue={edit.row?.priority ?? 'normal'}>
                  {Object.entries(priorities).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Needed by
                <input
                  type="date"
                  min="0001-01-01"
                  max="9999-12-31"
                  value={neededBy}
                  onChange={(e) => setNeededBy(e.target.value)}
                />
              </label>
            </div>
            {release && neededBy && neededBy < release && (
              <p role="status" className="dx-notice">
                This request is needed before the target release on {displayDate(release)}.
              </p>
            )}
            <label>
              Details and acceptance criteria
              <textarea
                name="details"
                rows={3}
                defaultValue={edit.row?.details}
                maxLength={8000}
                placeholder="What should happen? How will you know it works?"
              />
            </label>
            <label>
              Evidence notes
              <textarea
                name="evidence"
                rows={2}
                defaultValue={edit.row?.evidence}
                maxLength={8000}
                placeholder="Record the source, interview date, examples or supporting links."
              />
            </label>
            <FilePicker
              files={files}
              onChange={setFiles}
              moduleId={moduleId}
              purpose="evidence"
              busy={busy}
              demo={demo}
              onUploading={setUploading}
            />
            <small>
              Evidence is private to the project. Reviewers only see files attached to a UI revision.
            </small>
          </>
        )}
        {state.stage === 'review' && (
          <p className="dx-notice">
            Saving changes will close the current review. Publish a new UI revision to request approval
            again.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          {edit.row && !removing && (
            <button
              className="icon-btn error"
              type="button"
              disabled={locked || inUse}
              onClick={() => confirm(true)}
              aria-label={'Remove ' + edit.kind}
              title={'Remove ' + edit.kind}
            >
              <Trash2 size={16} />
            </button>
          )}
          <span className="spacer" />
          <button className="secondary" type="button" disabled={locked} onClick={dismiss}>
            Cancel
          </button>
          <button className={'primary' + (removing ? ' danger' : '')} disabled={locked}>
            {removing ? 'Remove' : 'Save ' + edit.kind}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export function Requirements({ state, send, busy, moduleId, demo, onDesign }: Props) {
  const [edit, open] = useState<Edit>()
  const [query, search] = useState('')
  const [conflictsOnly, filterConflicts] = useState(false)
  const list = useRef<HTMLElement>(null)
  const [sort, reorder] = useState('original')
  const { requirements, stakeholders } = state
  const [folded, fold] = useState(() => window.matchMedia('(max-width: 770px)').matches)
  const expanded = !requirements.length || !folded
  const unlocked = pendingApproval(state.stage)
  const { release, conflicts } = schedule(state)
  const restricted = conflictsOnly && conflicts.length > 0 && conflicts.length < requirements.length
  const names = new Map(stakeholders.map((s) => [s.id, s.name]))
  const filter = requirements.length > 1 ? query.trim().toLowerCase() : ''
  const rows = requirements
    .map((row, index) => ({ row, index, name: names.get(row.stakeholderId) }))
    .filter(({ row }) => !restricted || conflicts.includes(row))
    .filter(
      ({ row, name }) =>
        !filter ||
        [
          row.title,
          name,
          row.details,
          row.evidence,
          row.priority ?? 'normal',
          row.neededBy,
          ...row.files.map((f) => f.name),
        ].some((text) => text?.toLowerCase().includes(filter)),
    )
  if (sort === 'date') rows.sort((a, b) => (a.row.neededBy ?? 'z').localeCompare(b.row.neededBy ?? 'z'))
  if (sort === 'priority')
    rows.sort((a, b) => order[a.row.priority ?? 'normal'] - order[b.row.priority ?? 'normal'])
  return (
    <>
      <div className="dx-row dx-heading">
        <div>
          <h2>Requirements</h2>
          <p>
            {unlocked
              ? 'Capture what people need, when they need it and how to verify it.'
              : 'The approved requirements and supporting evidence are read-only.'}
          </p>
        </div>
        <div className="dx-actions">
          {unlocked && stakeholders.length > 0 && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                search('')
                filterConflicts(false)
                open({ kind: 'requirement' })
              }}
            >
              <Plus /> Add requirement
            </button>
          )}
          {requirements.length > 0 && (
            <button className="secondary" onClick={onDesign}>
              Open UI &amp; flow <ArrowRight />
            </button>
          )}
        </div>
      </div>
      <ExpectedTimeline
        state={state}
        send={send}
        busy={busy}
        showConflicts={() => {
          search('')
          filterConflicts(conflicts.length < requirements.length)
          list.current?.focus({ preventScroll: true })
          list.current?.scrollIntoView({ block: 'start' })
        }}
      />
      <div className="dx-req-grid">
        <section className="dx-box">
          <h3>
            {requirements.length > 0 ? (
              <button
                type="button"
                className="dx-fold"
                aria-expanded={expanded}
                onClick={() => fold(!folded)}
              >
                <Users /> Stakeholders <span>{stakeholders.length}</span>
                <ChevronDown size={15} />
              </button>
            ) : (
              <>
                <Users /> Stakeholders <span>{stakeholders.length}</span>
              </>
            )}
          </h3>
          {expanded && (
            <>
              {stakeholders.map((row) => (
                <article key={row.id}>
                  <div className="dx-row">
                    <strong>{row.name}</strong>
                    {unlocked && (
                      <button
                        className="icon-btn"
                        aria-label={'Edit ' + row.name}
                        onClick={() => open({ kind: 'stakeholder', row })}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                  </div>
                  <small>
                    {types[row.kind]}
                    {row.contact && ' · ' + row.contact}
                  </small>
                  {row.need && <p>{row.need}</p>}
                </article>
              ))}
              {!stakeholders.length && (
                <p>Add a stakeholder, department or person who requested the module.</p>
              )}
              {unlocked && (
                <button
                  className={(stakeholders.length ? 'secondary' : 'primary') + ' dx-more'}
                  disabled={busy}
                  onClick={() => open({ kind: 'stakeholder' })}
                >
                  <Plus /> Add stakeholder
                </button>
              )}
            </>
          )}
        </section>
        <section className="dx-box" ref={list} tabIndex={-1} aria-label="Requirement list">
          <div className="dx-requests-head">
            <h3>
              <ClipboardList /> Requirements <span>{requirements.length}</span>
            </h3>
            {requirements.length > 1 && (
              <div className="dx-find">
                <label>
                  <Search size={14} />
                  <input
                    type="search"
                    value={query}
                    aria-label="Search requirements"
                    placeholder="Find a request or person"
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Sort requirements"
                  value={sort}
                  onChange={(e) => reorder(e.target.value)}
                >
                  <option value="original">Request order</option>
                  <option value="priority">Priority first</option>
                  <option value="date">Needed first</option>
                </select>
              </div>
            )}
          </div>
          {restricted && (
            <p className="dx-plan-warning">
              Before release · {conflicts.length} of {requirements.length}
              <button className="text-link" onClick={() => filterConflicts(false)}>
                Show all
              </button>
            </p>
          )}
          {!requirements.length && (
            <div className="dx-empty">
              <ClipboardList />
              <h3>No requirements yet</h3>
              <p>
                {stakeholders.length
                  ? 'Add the first request, its acceptance criteria and any evidence.'
                  : 'Start by adding the person or department this module will serve.'}
              </p>
            </div>
          )}
          {!rows.length && filter && (
            <div className="dx-empty" role="status">
              <p>No matching requests.</p>
              <button className="text-link" onClick={() => search('')}>
                Clear search
              </button>
            </div>
          )}
          {rows.map(({ row, index, name }) => (
            <article key={row.id}>
              <div className="dx-row">
                <div>
                  <small>
                    Request {index + 1} · {name}
                  </small>
                  <h4>{row.title}</h4>
                </div>
                {unlocked && (
                  <button
                    className="icon-btn"
                    aria-label={'Edit ' + row.title}
                    onClick={() => open({ kind: 'requirement', row })}
                  >
                    <Pencil size={15} />
                  </button>
                )}
              </div>
              <RequestPlan row={row} release={release} />
              {row.details && <p>{row.details}</p>}
              {(row.evidence || row.files.length > 0) && (
                <div className="dx-evidence">
                  <strong>Evidence</strong>
                  {row.evidence && <p>{row.evidence}</p>}
                  <FileList files={row.files} demo={demo} />
                </div>
              )}
            </article>
          ))}
        </section>
      </div>
      {edit && (
        <Entry
          edit={edit}
          state={state}
          moduleId={moduleId}
          send={send}
          demo={demo}
          busy={busy}
          close={() => open(undefined)}
        />
      )}
    </>
  )
}
