import { useEffect, useRef, useState } from 'react'
import { useDeepSeek } from '../useDeepSeek'
import { errorMessage } from '../../../workspace'
import type { Layer } from '../../types'
import { END, parseMotion, renderTime, type Keyframe, type Clip } from './timeline'

type Props = {
  layer: Layer
  clip: Clip
  fileId: string
  disabled: boolean
  accept: (keys: Keyframe[]) => void
}

function Proposal({ clip, layer, keys }: { clip: Clip; layer: Layer; keys: Keyframe[] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    const preview = { ...clip, tracks: new Map(clip.tracks).set(layer.id, keys) }
    const started = performance.now()
    let id = 0
    function tick(now: number) {
      renderTime(ctx, preview, (((now - started) % clip.duration) / clip.duration) * END)
      id = requestAnimationFrame(tick)
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) renderTime(ctx, preview, END / 2)
    else id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [clip, layer, keys])
  const scale = Math.min(500 / clip.box.w, 220 / clip.box.h)
  return (
    <div className="ds-motion-proposal">
      <canvas
        ref={canvas}
        aria-label="AI motion preview"
        width={Math.max(1, Math.round(clip.box.w * scale))}
        height={Math.max(1, Math.round(clip.box.h * scale))}
      />
    </div>
  )
}

export function MotionAssistant({ layer, clip, fileId, disabled, accept }: Props) {
  const ai = useDeepSeek(fileId)
  const [prompt, type] = useState('')
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [draft, preview] = useState<{ signature: string; keys: Keyframe[] }>()
  // The component is keyed by file and layer. A remote edit to this same
  // layer or its timing also invalidates the result, including in-flight work.
  const signature = JSON.stringify([layer, clip.duration])
  const stale = draft && draft.signature !== signature
  async function generate() {
    if (!ai.ready || pending || disabled || !prompt.trim()) return
    wait(true)
    preview(undefined)
    fail('')
    try {
      const result = await ai.draft<{ keys: unknown }>('motion', {
        prompt: prompt.trim(),
      })
      const keys = parseMotion(JSON.stringify(result?.keys))
      if (keys.length < 2 || keys.length > 12 || keys[0].at !== 0 || keys.at(-1)?.at !== END)
        throw Error('No usable keyframes were returned. Try a more specific prompt.')
      preview({ signature, keys })
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="ds-motion-ai">
      {draft && !stale ? (
        <>
          <Proposal clip={clip} layer={layer} keys={draft.keys} />
          <p>Apply these {draft.keys.length} keyframes to replace this layer’s motion.</p>
          <div className="ds-motion-line">
            <button type="button" className="secondary" onClick={() => preview(undefined)}>
              Discard
            </button>
            <button
              type="button"
              className="primary"
              disabled={disabled}
              onClick={() => accept(draft.keys)}
            >
              Apply keyframes
            </button>
          </div>
        </>
      ) : (
        <>
          <textarea
            rows={3}
            disabled={disabled || pending}
            value={prompt}
            onChange={(e) => type(e.target.value)}
            placeholder="Slide up 60 px, bounce once, then settle."
            maxLength={2000}
            aria-label="Motion prompt"
          />
          <p role="status">
            {ai.notice ||
              'Only your prompt goes to DeepSeek Flash. Leave out private data. Usage charges may apply.'}
          </p>
          <div className="ds-motion-line">
            <button
              type="button"
              className="primary"
              disabled={!ai.ready || !prompt.trim() || pending || disabled}
              onClick={generate}
            >
              {pending ? 'Generating…' : 'Generate'}
            </button>
          </div>
        </>
      )}
      {(error || stale) && (
        <div role="alert">
          {error || 'The layer or duration changed. Generate again for this version.'}
        </div>
      )}
    </div>
  )
}
