import type { Task } from '../../../shared/types'

const DAY_SELECTOR = '.calendar--week .day[data-date]'
const TASK_SELECTOR = ':scope > .task[data-task-id]'
const DRAG_SCALE = 1.2
const TARGET_BEFORE = 'is-drop-before'
const TARGET_AFTER = 'is-drop-after'
const TARGET_SETTLE = 'is-drop-settle'
const DRAG_ORIGIN = 'is-drag-origin'

interface DropTarget {
  day: HTMLElement
  date: string
  /** 插入到当天未完成任务列表中的位置 */
  index: number
  /** 让位并缩小的对象卡；null 表示落在空白区域 */
  card: HTMLElement | null
}

interface CardMetric {
  element: HTMLElement
  top: number
  height: number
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
  const measured = source.getBoundingClientRect()
  // 悬浮态会放大卡片，用布局尺寸作为拖拽卡片的基准，避免 1.1 倍被重复计算。
  const originWidth = source.offsetWidth || measured.width
  const originHeight = source.offsetHeight || measured.height
  const origin = {
    left: measured.left + (measured.width - originWidth) / 2,
    top: measured.top + (measured.height - originHeight) / 2,
    width: originWidth,
    height: originHeight
  }
  const offsetX = pointer.clientX - origin.left
  const offsetY = pointer.clientY - origin.top
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let ghost: HTMLElement | null = null
  let placeholder = source
  let dropTarget: DropTarget | null = null
  let targetCard: HTMLElement | null = null
  let targetSide: 'before' | 'after' = 'before'
  let emptyCueList: HTMLElement | null = null
  let wobble = 1
  let wobbleTarget = 1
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
  // 落点命中使用拖拽开始时缓存的卡片位置。落点让位靠 margin 过渡撑开，
  // 如果每帧再读回 offsetTop，会把过渡中的中间值当成真实位置，导致落点来回跳。
  const metrics = new WeakMap<HTMLElement, CardMetric[]>()
  let targetFrame = 0

  function clearEmptyCue(): void {
    emptyCueList?.classList.remove('is-drop-empty')
    emptyCueList = null
  }

  function updateEmptyCue(list: HTMLElement | null): void {
    if (emptyCueList === list) return
    clearEmptyCue()
    emptyCueList = list
    emptyCueList?.classList.add('is-drop-empty')
  }

  function clearTargetCard(): void {
    if (!targetCard) return
    targetCard.classList.remove(TARGET_BEFORE, TARGET_AFTER)
    targetCard.style.removeProperty('--drop-space')
    targetCard = null
  }

  function clearDropVisuals(): void {
    dropTarget?.day.classList.remove('is-drop-target')
    dropTarget = null
    clearTargetCard()
    clearEmptyCue()
  }

  function applyTargetCard(card: HTMLElement | null, side: 'before' | 'after'): void {
    if (card === targetCard && side === targetSide) {
      wobbleTarget = card ? 0 : 1
      return
    }
    clearTargetCard()
    targetCard = card
    targetSide = side
    if (card) {
      card.classList.add(side === 'before' ? TARGET_BEFORE : TARGET_AFTER)
      const gap = Math.round(Math.max(22, Math.min(64, origin.height * 0.6)))
      card.style.setProperty('--drop-space', `${gap}px`)
    }
    wobbleTarget = card ? 0 : 1
  }

  function listMetrics(list: HTMLElement): CardMetric[] {
    const cached = metrics.get(list)
    if (cached) return cached
    const next = Array.from(list.querySelectorAll<HTMLElement>(TASK_SELECTOR))
      .filter((element) => element !== source)
      .map((element) => ({
        element,
        top: element.offsetTop - list.offsetTop,
        height: element.offsetHeight
      }))
    metrics.set(list, next)
    return next
  }

  function markDropTarget(clientX: number, clientY: number): void {
    const point = document.elementFromPoint(clientX, clientY)
    const day = point?.closest<HTMLElement>(DAY_SELECTOR) ?? null
    if (!day) {
      clearDropVisuals()
      wobbleTarget = 1
      return
    }
    if (dropTarget?.day !== day) {
      dropTarget?.day.classList.remove('is-drop-target')
      day.classList.add('is-drop-target')
      dropTarget = { day, date: day.dataset.date ?? '', index: 0, card: null }
    }

    const list = day.querySelector<HTMLElement>('.day__tasks')
    const cards = list ? listMetrics(list) : []
    const insideList = Boolean(
      list && point && (point === list || list.contains(point))
    )
    const overDone = Boolean(point?.closest('.done-pack'))
    const overComposer = Boolean(point?.closest('.composer'))

    let index = cards.length
    let card: HTMLElement | null = null
    let side: 'before' | 'after' = 'before'
    let emptyCue = false

    if (list && insideList && !overDone && !overComposer) {
      const listRect = list.getBoundingClientRect()
      const pointerY = clientY - listRect.top + list.scrollTop
      let hovered: CardMetric | null = null
      for (const metric of cards) {
        if (pointerY >= metric.top && pointerY <= metric.top + metric.height) {
          hovered = metric
          break
        }
      }

      if (hovered) {
        const after = pointerY > hovered.top + hovered.height / 2
        index = cards.indexOf(hovered) + (after ? 1 : 0)
        card = hovered.element
        side = after ? 'after' : 'before'
      } else {
        // 指针在卡片之间的空隙：按卡片中线找最近的插入位。
        let before: CardMetric | null = null
        for (const metric of cards) {
          if (pointerY < metric.top + metric.height / 2) {
            before = metric
            break
          }
        }
        if (before) {
          index = cards.indexOf(before)
          card = before.element
          side = 'before'
        } else if (cards.length > 0) {
          card = cards[cards.length - 1].element
          side = 'after'
        } else {
          emptyCue = true
        }
      }
    }

    dropTarget.index = index
    dropTarget.card = card
    applyTargetCard(card, side)
    updateEmptyCue(emptyCue ? list : null)
  }

  /** pointermove 可能远高于刷新率，落点计算合并到每帧一次。 */
  function scheduleDropTarget(): void {
    if (targetFrame) return
    targetFrame = requestAnimationFrame(() => {
      targetFrame = 0
      markDropTarget(clientX, clientY)
    })
  }

  function captureTops(lists: Iterable<HTMLElement>): Map<HTMLElement, number> {
    const tops = new Map<HTMLElement, number>()
    for (const list of lists) {
      for (const element of list.querySelectorAll<HTMLElement>(TASK_SELECTOR)) {
        if (element === source) continue
        tops.set(element, element.getBoundingClientRect().top)
      }
    }
    return tops
  }

  /** 用位移补间把布局变化接住，避免源卡片抽走或落点让位时整列瞬间跳动。 */
  function animateTops(tops: Map<HTMLElement, number>): void {
    if (reducedMotion) return
    for (const [element, top] of tops) {
      if (!element.isConnected) continue
      const delta = top - element.getBoundingClientRect().top
      if (Math.abs(delta) < 0.5) continue
      element.animate(
        [{ translate: `0 ${delta}px` }, { translate: '0px 0px' }],
        { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      )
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
    const wobbleEase = reducedMotion ? 1 : Math.min(1, 0.2 * advance)
    wobble += (wobbleTarget - wobble) * wobbleEase
    const wobbleAngle = reducedMotion ? 0 : Math.sin(time / 88) * 1.1 * wobble
    ghost.style.transform = `translate3d(${x}px, ${y}px, 0) perspective(800px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) rotate(${wobbleAngle}deg) scale(${DRAG_SCALE})`
    frame = requestAnimationFrame(render)
  }

  function stopTracking(clearVisuals = true): void {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey, true)
    source.removeEventListener('lostpointercapture', onLostCapture)
    cancelAnimationFrame(frame)
    if (targetFrame) {
      cancelAnimationFrame(targetFrame)
      targetFrame = 0
    }
    if (clearVisuals) clearDropVisuals()
    if (source.hasPointerCapture(pointer.pointerId)) source.releasePointerCapture(pointer.pointerId)
  }

  function cleanup(): void {
    if (cancelled) return
    cancelled = true
    stopTracking()
    window.removeEventListener('blur', cleanup)
    document.body.classList.remove('is-task-dragging')
    settling?.cancel()
    source.classList.remove(DRAG_ORIGIN)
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
      ghost.style.transform = `translate3d(${origin.left}px, ${origin.top}px, 0) scale(${DRAG_SCALE})`
      document.body.append(ghost)
      document.body.classList.add('is-task-dragging')
      source.setPointerCapture(pointer.pointerId)
      // 移出布局流后，下面的卡片用补间跟上，避免从中间抽走时整列瞬移。
      const sourceList = source.closest<HTMLElement>('.day__tasks')
      const collapseTops = sourceList ? captureTops([sourceList]) : null
      source.classList.add(DRAG_ORIGIN)
      if (collapseTops) animateTops(collapseTops)
      frame = requestAnimationFrame(render)
    }
    clientX = event.clientX
    clientY = event.clientY
    scheduleDropTarget()
  }

  async function onUp(event: PointerEvent): Promise<void> {
    if (event.pointerId !== pointer.pointerId) return
    if (!ghost) {
      cleanup()
      return
    }
    if (targetFrame) {
      cancelAnimationFrame(targetFrame)
      targetFrame = 0
    }
    // 以松手位置重算一次，避免合并到上一帧的落点。
    markDropTarget(event.clientX, event.clientY)
    const target = dropTarget
    const settleTarget = targetCard
    const originList = source.closest<HTMLElement>('.day__tasks')
    stopTracking(false)
    const moved = target ? await moveTask(task, target.date, target.index) : false
    if (cancelled) return

    const destination = moved ? findWeekTask(task.id) : source
    if (!destination || !destination.isConnected) {
      cleanup()
      return
    }
    if (moved) destination.scrollIntoView({ block: 'nearest', inline: 'nearest' })

    const affected = new Set<HTMLElement>()
    if (originList) affected.add(originList)
    const destinationList = destination.closest<HTMLElement>('.day__tasks')
    if (destinationList) affected.add(destinationList)
    const targetList = settleTarget?.closest<HTMLElement>('.day__tasks')
    if (targetList) affected.add(targetList)
    // 松手时源卡片仍隐藏、落点空隙仍撑开。先记录当前布局，再一次性提交，
    // 避免“空隙先收、源卡片后归位”分成两段跳动。
    const tops = captureTops(affected)

    document.body.classList.add('is-drop-committing')
    source.classList.remove(DRAG_ORIGIN)
    clearDropVisuals()
    placeholder = destination
    placeholder.classList.add('is-drag-source')
    // 读取最终位置，同时强制完成上面的布局提交。
    const rect = destination.getBoundingClientRect()
    animateTops(tops)
    document.body.classList.remove('is-drop-committing')

    if (settleTarget?.isConnected) {
      settleTarget.classList.add(TARGET_SETTLE)
      window.setTimeout(() => settleTarget.classList.remove(TARGET_SETTLE), 420)
    }
    if (reducedMotion) {
      cleanup()
      return
    }
    settling = ghost.animate(
      [
        {
          transform: ghost.style.transform,
          width: ghost.style.width,
          filter: 'brightness(1) saturate(1)'
        },
        {
          transform: `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1.02)`,
          width: `${rect.width}px`,
          filter:
            'brightness(1.03) saturate(0.88) drop-shadow(0 0 12px rgba(255, 255, 255, 0.52))'
        },
        {
          transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
          width: `${rect.width}px`,
          filter: 'brightness(1) saturate(1)'
        }
      ],
      { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }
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
