import type { Task } from '../../../shared/types'

export function findWeekTask(id: string): HTMLElement | null {
  return document.querySelector(`.calendar--week [data-task-id="${CSS.escape(id)}"]`)
}

export function startTaskDrag(
  pointer: PointerEvent,
  source: HTMLElement,
  task: Task,
  moveTask: (task: Task, date: string) => Promise<boolean>
): () => void {
  const origin = source.getBoundingClientRect()
  const offsetX = pointer.clientX - origin.left
  const offsetY = pointer.clientY - origin.top
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let ghost: HTMLElement | null = null
  let placeholder = source
  let dropDay: HTMLElement | null = null
  let frame = 0
  let settling: Animation | null = null
  let cancelled = false
  let clientX = pointer.clientX
  let clientY = pointer.clientY
  let x = origin.left
  let y = origin.top
  let tiltX = 0
  let tiltY = 0
  let prevTime = 0

  function markDropDay(event: PointerEvent): void {
    const day = document.elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('.calendar--week .day[data-date]') ?? null
    if (day === dropDay) return
    dropDay?.classList.remove('is-drop-target')
    dropDay = day
    if (day?.dataset.date !== task.date) day?.classList.add('is-drop-target')
  }

  function render(time: number): void {
    if (!ghost) return
    const advance = prevTime ? Math.min((time - prevTime) / (1000 / 60), 3) : 1
    prevTime = time
    const follow = reducedMotion ? 1 : 1 - 0.52 ** advance
    const dx = (clientX - offsetX - x) * follow
    const dy = (clientY - offsetY - y) * follow
    x += dx
    y += dy
    if (!reducedMotion) {
      tiltX += (Math.max(-16, Math.min(16, -dy * 0.55)) - tiltX) * follow
      tiltY += (Math.max(-16, Math.min(16, dx * 0.55)) - tiltY) * follow
    }
    ghost.style.transform = `translate3d(${x}px, ${y}px, 0) perspective(800px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`
    frame = requestAnimationFrame(render)
  }

  function stopTracking(): void {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey, true)
    source.removeEventListener('lostpointercapture', onLostCapture)
    cancelAnimationFrame(frame)
    dropDay?.classList.remove('is-drop-target')
    if (source.hasPointerCapture(pointer.pointerId)) source.releasePointerCapture(pointer.pointerId)
  }

  function cleanup(): void {
    if (cancelled) return
    cancelled = true
    stopTracking()
    window.removeEventListener('blur', cleanup)
    settling?.cancel()
    placeholder.classList.remove('is-drag-source')
    ghost?.remove()
  }

  function onMove(event: PointerEvent): void {
    if (event.pointerId !== pointer.pointerId) return
    if (!source.isConnected) {
      cleanup()
      return
    }
    if (!ghost) {
      if (Math.hypot(event.clientX - pointer.clientX, event.clientY - pointer.clientY) < 5) return
      ghost = source.cloneNode(true) as HTMLElement
      ghost.classList.add('task--floating')
      ghost.removeAttribute('data-task-id')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.inert = true
      ghost.style.width = `${origin.width}px`
      ghost.style.transform = `translate3d(${origin.left}px, ${origin.top}px, 0)`
      document.body.append(ghost)
      source.classList.add('is-drag-source')
      source.setPointerCapture(pointer.pointerId)
      frame = requestAnimationFrame(render)
    }
    clientX = event.clientX
    clientY = event.clientY
    markDropDay(event)
  }

  async function onUp(event: PointerEvent): Promise<void> {
    if (event.pointerId !== pointer.pointerId) return
    if (!ghost) {
      cleanup()
      return
    }
    markDropDay(event)
    const date = dropDay?.dataset.date
    stopTracking()
    const moved = date && date !== task.date ? await moveTask(task, date) : false
    if (cancelled) return
    const destination = moved ? findWeekTask(task.id) : source
    if (!destination || !destination.isConnected) {
      cleanup()
      return
    }
    if (moved) destination.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (reducedMotion) {
      cleanup()
      return
    }
    source.classList.remove('is-drag-source')
    placeholder = destination
    placeholder.classList.add('is-drag-source')
    const rect = destination.getBoundingClientRect()
    settling = ghost.animate(
      [
        { transform: ghost.style.transform, width: ghost.style.width },
        { transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`, width: `${rect.width}px` }
      ],
      { duration: 260, easing: 'cubic-bezier(.24, 1.26, .42, 1)', fill: 'forwards' }
    )
    void settling.finished.then(cleanup, cleanup)
  }

  function onCancel(event: PointerEvent): void {
    if (event.pointerId === pointer.pointerId) cleanup()
  }

  function onLostCapture(event: PointerEvent): void {
    if (event.target === source) onCancel(event)
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && ghost) {
      event.preventDefault()
      event.stopImmediatePropagation()
      cleanup()
    }
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('blur', cleanup)
  source.addEventListener('lostpointercapture', onLostCapture)
  return cleanup
}
