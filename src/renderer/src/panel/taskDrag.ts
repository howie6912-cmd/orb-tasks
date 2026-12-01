import type { Task } from '../../../shared/types'

const DAY_SELECTOR = '.calendar--week .day[data-date]'
const TASK_SELECTOR = ':scope > .task[data-task-id]'

interface DropTarget {
  day: HTMLElement
  date: string
  /** 插入到当天未完成任务列表中的位置 */
  index: number
}

export function findWeekTask(id: string): HTMLElement | null {
  return document.querySelector(`.calendar--week [data-task-id="${CSS.escape(id)}"]`)
}

export function startTaskDrag(
  pointer: PointerEvent,
  source: HTMLElement,
  task: Task,
  moveTask: (task: Task, date: string, index?: number) => Promise<boolean>
): () => void {
  const origin = source.getBoundingClientRect()
  const offsetX = pointer.clientX - origin.left
  const offsetY = pointer.clientY - origin.top
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let ghost: HTMLElement | null = null
  let placeholder = source
  let dropTarget: DropTarget | null = null
  let dropBefore: HTMLElement | null = null
  let dropAfter: HTMLElement | null = null
  let dropEmptyList: HTMLElement | null = null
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

  function clearDropMarkers(): void {
    dropBefore?.classList.remove('is-drop-before')
    dropAfter?.classList.remove('is-drop-after')
    dropEmptyList?.classList.remove('is-drop-empty')
    dropBefore = null
    dropAfter = null
    dropEmptyList = null
  }

  function markDropTarget(event: PointerEvent): void {
    const day =
      document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>(DAY_SELECTOR) ?? null
    if (!day) {
      dropTarget?.day.classList.remove('is-drop-target')
      dropTarget = null
      clearDropMarkers()
      return
    }
    if (dropTarget?.day !== day) {
      dropTarget?.day.classList.remove('is-drop-target')
      day.classList.add('is-drop-target')
      dropTarget = { day, date: day.dataset.date ?? '', index: 0 }
    }

    const list = day.querySelector<HTMLElement>('.day__tasks')
    const others = list
      ? Array.from(list.querySelectorAll<HTMLElement>(TASK_SELECTOR)).filter(
          (element) => element !== source
        )
      : []

    let index = others.length
    let before: HTMLElement | null = null
    for (let i = 0; i < others.length; i += 1) {
      const rect = others[i].getBoundingClientRect()
      if (event.clientY < rect.top + rect.height / 2) {
        index = i
        before = others[i]
        break
      }
    }
    dropTarget.index = index

    if (before !== dropBefore) {
      dropBefore?.classList.remove('is-drop-before')
      dropBefore = before
      dropBefore?.classList.add('is-drop-before')
    }

    const after = !before && others.length > 0 ? others[others.length - 1] : null
    if (after !== dropAfter) {
      dropAfter?.classList.remove('is-drop-after')
      dropAfter = after
      dropAfter?.classList.add('is-drop-after')
    }

    const emptyList = !before && others.length === 0 ? list : null
    if (emptyList !== dropEmptyList) {
      dropEmptyList?.classList.remove('is-drop-empty')
      dropEmptyList = emptyList
      dropEmptyList?.classList.add('is-drop-empty')
    }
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
    dropTarget?.day.classList.remove('is-drop-target')
    clearDropMarkers()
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
    markDropTarget(event)
  }

  async function onUp(event: PointerEvent): Promise<void> {
    if (event.pointerId !== pointer.pointerId) return
    if (!ghost) {
      cleanup()
      return
    }
    markDropTarget(event)
    const target = dropTarget
    stopTracking()
    const moved = target ? await moveTask(task, target.date, target.index) : false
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
