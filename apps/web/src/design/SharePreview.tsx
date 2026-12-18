import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { Modal } from '../ui'
import type { PreviewLink } from '../routes'
import { previewURL } from './mirror'
import './mirror.css'

export default function SharePreview({
  file,
  demo,
  preview,
  close,
  stop,
  problem,
}: {
  file: string
  demo: boolean
  preview: PreviewLink
  close: () => void
  stop?: () => void
  problem?: string
}) {
  const url = previewURL(file, demo, preview)
  const [msg, tell] = useState('')
  return (
    <Modal title={preview.mode === 'mirror' ? 'Mirror on phone' : 'Preview app'} onClose={close}>
      <div className="ds-share-preview">
        {!demo && (
          <div className="ds-share-code">
            <QRCodeSVG
              value={url}
              size={178}
              marginSize={3}
              level="M"
              title="Open preview on your phone"
            />
          </div>
        )}
        <p>
          {demo
            ? 'Demo files stay in this browser. Open a second tab to test the preview. Sign in and create a workspace file for a phone QR code.'
            : 'Scan with your phone camera and sign in. Only teammates who already have file access can open the preview.'}
        </p>
        {preview.mode === 'mirror' ? (
          <p>
            Follow switches screens as you select frames or navigate in Present. Pause it to explore
            independently.
          </p>
        ) : (
          <p>Preview inputs are temporary. Reload to reset the app.</p>
        )}
        <input
          value={url}
          aria-label="Preview link"
          readOnly
          onFocus={(e) => e.currentTarget.select()}
        />
        <div>
          <button
            className="secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(url)
                .then(() => tell('Link copied.'))
                .catch(() => tell('Select the link above to copy it.'))
            }
          >
            <Copy size={15} /> Copy link
          </button>
          <a className="primary" target="_blank" rel="noopener noreferrer" href={url}>
            Open preview <ExternalLink size={14} />
          </a>
        </div>
        {stop && (
          <button className="ds-stop-follow" onClick={stop}>
            Stop broadcasting
          </button>
        )}
        {(problem || msg) && <small role="status">{problem || msg}</small>}
      </div>
    </Modal>
  )
}
