import { useState } from 'react'
import { fromHtml } from './html-layout'
import { compose, type Drawing } from './layout'
import type { PluginProps } from './context'
import { Preview } from './Preview'
import { errorMessage } from '../../workspace'

const example = `<main style="background:#efeffb; padding:42px 24px">
  <section style="padding:28px; background:white; border-radius:18px">
    <small style="color:#6254dc">WORKSPACE</small>
    <h2 style="margin-top:16px">Invite your team</h2>
    <p style="color:#5e667d">Share a project and review new designs together.</p>
    <input placeholder="Email address" />
    <button style="margin-top:18px; width:100%">Send invitation</button>
  </section>
</main>`
export default function Html({ page, rows, center, insert }: PluginProps) {
  const [input, update] = useState('')
  const [result, preview] = useState<Drawing>()
  const [width, size] = useState(390)
  const [error, fail] = useState('')
  function parse(value: string) {
    preview(undefined)
    fail('')
    try {
      preview(fromHtml(value, width))
    } catch (e) {
      fail(errorMessage(e))
    }
  }
  const layers = result ? compose(result, width, page, center, rows) : []
  return (
    <div className="dsp-pad dsp-stack">
      <div className="dsp-columns">
        <div className="dsp-stack">
          <div className="dsp-line">
            <label htmlFor="dsp-markup">
              <b>HTML snippet</b>
            </label>
            <span className="spacer" />
            <button
              className="secondary"
              onClick={() => {
                update(example)
                parse(example)
              }}
            >
              Try example
            </button>
          </div>
          <textarea
            id="dsp-markup"
            value={input}
            placeholder="<section>…</section>"
            spellCheck={false}
            maxLength={50000}
            style={{ font: '12px/1.5 monospace', height: 230, resize: 'vertical' }}
            className="dsp-input"
            onChange={(e) => {
              update(e.target.value)
              preview(undefined)
            }}
          />
          <label className="dsp-field">
            Frame width
            <select
              value={width}
              onChange={(e) => {
                size(+e.target.value)
                preview(undefined)
              }}
            >
              {[390, 820, 1440].map((w) => (
                <option value={w} key={w}>
                  {w} px
                </option>
              ))}
            </select>
          </label>
          <small className="dsp-muted">
            Converts text, boxes and common inline styles locally. Images become placeholders. Scripts,
            stylesheets and remote files are ignored.
          </small>
        </div>
        <div className="dsp-stack">
          {result ? (
            <>
              <Preview layers={layers} />
              <small className="dsp-muted">
                {result.layers.length} editable layers · {width} × {result.height}
              </small>
            </>
          ) : (
            <div className="dsp-stage" style={{ height: '100%' }}>
              Paste HTML or try the example.
            </div>
          )}
        </div>
      </div>
      {error && (
        <div className="dsp-error" role="alert">
          {error}
        </div>
      )}
      <div className="dsp-actions">
        <button className="secondary" disabled={!input.trim()} onClick={() => parse(input)}>
          Preview HTML
        </button>
        <button className="primary" onClick={() => insert(layers)} disabled={!result}>
          Insert layers
        </button>
      </div>
    </div>
  )
}
