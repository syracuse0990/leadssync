import { useState } from 'react'
import { ArrowRight, ClipboardList, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { Modal } from '../ui'
import { errorMessage } from '../workspace'
import { FileList, FilePicker } from './Files'
import { pendingApproval } from './workflow'
import type { DexAction, DexState, Requirement, Send, Stakeholder } from './types'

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
        className="stack dx-form"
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
              Details and acceptance criteria
              <textarea
                name="details"
                rows={4}
                defaultValue={edit.row?.details}
                maxLength={8000}
                placeholder="What should happen? How will you know it works?"
              />
            </label>
            <label>
              Evidence notes
              <textarea
                name="evidence"
                rows={3}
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
  const { requirements, stakeholders } = state
  const unlocked = pendingApproval(state.stage)
  return (
    <>
      <div className="dx-row dx-heading">
        <div>
          <h2>Requirements</h2>
          <p>
            {unlocked
              ? 'Record who needs this module, then document each request and its source.'
              : 'The approved scope is locked. You can still read the original evidence.'}
          </p>
        </div>
        <div className="dx-actions">
          {unlocked && (
            <button
              className="primary"
              disabled={!stakeholders.length || busy}
              onClick={() => open({ kind: 'requirement' })}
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
      <div className="dx-req-grid">
        <section className="dx-box">
          <div className="dx-row">
            <h3>
              <Users /> Stakeholders <span>{stakeholders.length}</span>
            </h3>
          </div>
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
              className="secondary dx-more"
              disabled={busy}
              onClick={() => open({ kind: 'stakeholder' })}
            >
              <Plus /> Add stakeholder
            </button>
          )}
        </section>
        <section className="dx-box">
          <h3>
            <ClipboardList /> Requirements <span>{requirements.length}</span>
          </h3>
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
          {requirements.map((row, index) => (
            <article key={row.id}>
              <div className="dx-row">
                <div>
                  <small>
                    Request {index + 1} · {stakeholders.find((s) => s.id === row.stakeholderId)?.name}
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
