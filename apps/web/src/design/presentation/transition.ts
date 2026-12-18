import type { Action } from './player'

export function reducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Capture only the visible pixels before a navigation. The mounted screen
// already handles scrolling, motion and live edits throughout the transition.
export function snapshot(canvas: HTMLCanvasElement | null, action: Action) {
  if (!canvas || !action.transition || action.transition === 'instant' || reducedMotion()) return
  const image = document.createElement('canvas')
  image.width = canvas.width
  image.height = canvas.height
  image.getContext('2d')!.drawImage(canvas, 0, 0)
  return { image, action }
}

export function animate(
  screen: HTMLElement,
  current: HTMLElement,
  overlay: HTMLElement | null,
  change: NonNullable<ReturnType<typeof snapshot>>,
) {
  const { image, action } = change
  const options: KeyframeAnimationOptions = {
    duration: Math.min(3000, Math.max(0, action.transitionMs ?? 300)),
    easing: 'cubic-bezier(.23,.74,.19,1)',
  }
  const dissolve = action.transition === 'dissolve'
  if (overlay) {
    const a = overlay.animate(
      dissolve
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: 'translateY(14%)' },
            { opacity: 1, transform: 'none' },
          ],
      options,
    )
    return () => a.cancel()
  }
  const direction = action.interaction === 'back' ? -1 : 1
  image.className = 'dspv-frozen'
  if (dissolve) image.style.zIndex = '1'
  image.setAttribute('aria-hidden', 'true')
  screen.prepend(image)
  let slide: Animation | undefined
  const end = { transform: 'translateX(0)' }
  if (!dissolve)
    slide = current.animate([{ transform: 'translateX(' + direction * 100 + '%)' }, end], options)
  const previous = image.animate(
    dissolve
      ? [{ opacity: 1 }, { opacity: 0 }]
      : action.transition === 'push'
        ? [end, { transform: 'translateX(' + -direction * 100 + '%)' }]
        : [{ opacity: 1 }, { opacity: 0.6 }],
    options,
  )
  previous.onfinish = () => image.remove()
  return () => {
    slide?.cancel()
    previous.cancel()
    image.remove()
  }
}
