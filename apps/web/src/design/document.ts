import init, { LoroDoc, LoroMap, UndoManager } from 'loro-crdt/web/loro_wasm.js'
import wasmUrl from 'loro-crdt/web/loro_wasm_bg.wasm?url'
import { initEngine } from './engine'
import { sanitize, sheet } from './scene'
import type { Scene, Edit } from './types'

let ready: Promise<unknown> | undefined
export function startStudio() {
  ready ??= Promise.all([init({ module_or_path: wasmUrl }), initEngine()])
  return ready
}
const from64 = (value: string) => Uint8Array.from(atob(value), (s) => s.charCodeAt(0))
function to64(data: Uint8Array) {
  let value = ''
  for (let i = 0; i < data.length; i += 8192) value += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(value)
}

const collections = ['layers', 'pages', 'notes'] as const
// A nested CRDT map for each object lets simultaneous edits to independent
// properties merge. Only final gesture deltas are committed, never pointer moves.
function write(doc: LoroDoc, after: Scene, before?: Scene) {
  let modified = false
  for (const name of collections) {
    const map = doc.getMap(name)
    const past = new Map<string, Record<string, unknown>>()
    for (const row of before?.[name] ?? []) past.set(row.id, row)
    for (const row of after[name]) {
      const old = name === 'pages' && !map.get(row.id) ? undefined : past.get(row.id)
      past.delete(row.id)
      const changed = Object.entries(row).filter(([key, v]) => old?.[key] !== v)
      if (!changed.length) continue
      modified = true
      const entry = old ? (map.get(row.id) as LoroMap) : map.setContainer(row.id, new LoroMap())
      for (const [key, value] of changed) entry.set(key, value)
    }
    for (const id of past.keys()) {
      map.delete(id)
      modified = true
    }
  }
  if (modified) doc.commit()
  return modified
}
export class ArtDocument {
  private doc: LoroDoc
  private history: UndoManager
  scene: Scene
  constructor(input: string | Scene) {
    if (typeof input === 'string') {
      this.doc = LoroDoc.fromSnapshot(from64(input))
      this.scene = this.read()
    } else {
      this.doc = new LoroDoc()
      this.scene = sanitize(input)
      write(this.doc, this.scene)
    }
    this.history = new UndoManager(this.doc, { mergeInterval: 0, maxUndoSteps: 100 })
  }
  private read() {
    const entries = collections.map((name) => {
      const json = this.doc.getMap(name).toJSON()
      const rows = Object.entries(json).map(([key, v]) => {
        if (!v || typeof v !== 'object' || !('id' in v) || v.id !== key)
          throw Error('Invalid design data.')
        return v
      })
      // Two peers can each delete a different penultimate page. Project one
      // shared blank page in that case and persist it on the next edit.
      if (name === 'pages' && !rows.length)
        rows.push({ ...sheet(0), id: '00000000-0000-4000-8000-000000000000' })
      return [name, rows]
    })
    return sanitize(Object.fromEntries(entries) as Scene)
  }
  get canUndo() {
    return this.history.canUndo()
  }
  get canRedo() {
    return this.history.canRedo()
  }
  edit(edit: Edit) {
    const next = structuredClone(this.scene)
    edit(next)
    sanitize(next)
    if (!write(this.doc, next, this.scene)) return false
    this.scene = next
    return true
  }
  undo(redo = false) {
    if (redo ? !this.history.canRedo() : !this.history.canUndo()) return false
    if (redo) this.history.redo()
    else this.history.undo()
    this.scene = this.read()
    return true
  }
  merge(remote: string) {
    this.doc.import(from64(remote))
    this.scene = this.read()
  }
  snapshot() {
    return to64(this.doc.export({ mode: 'snapshot' }))
  }
}
