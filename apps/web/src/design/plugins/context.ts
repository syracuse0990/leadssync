import type { Apply, Scene, Layer } from '../types'
import type { Images } from '../render'
import type { Point } from '../engine'

export interface PluginProps {
  tool: string
  scene: Scene
  page: string
  picked: Layer[]
  rows: Layer[]
  images: Images
  apply: Apply
  insert: (layers: Layer[], ids?: string[]) => void
  place: (file: File) => Promise<void>
  close: () => void
  notify: (text: string) => void
  onGenerating?: (busy: boolean) => void
  center: Point
  demo: boolean
  fileId: string
}
