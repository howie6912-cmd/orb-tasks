import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, PointerEvent as ReactPointerEvent } from 'react'
import { BotAvatar } from 'bot-avatars'
import { fromDateKey, todayKey } from '../../../shared/date'
import type { AppSummary, BallAppearance } from '../../../shared/types'

const DRAG_THRESHOLD = 4
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const STATE_LABELS = { default: '待命', working: '工作中', sleeping: '休眠' }
const SLEEP_POSE = { roll: 0 }

interface Press {
  pointerId: number
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  moved: boolean
}

function startDragIfMoved(press: Press, screenX: number, screenY: number): void {
  if (press.moved || Math.hypot(screenX - press.startX, screenY - press.startY) < DRAG_THRESHOLD) return
  press.moved = true
  window.api.ball.dragStart(press.offsetX, press.offsetY)
}

export function BallApp(): JSX.Element {
  const [summary, setSummary] = useState<AppSummary>(() => ({
    today: todayKey(),
    openToday: 0
  }))
  const [appearance, setAppearance] = useState<BallAppearance>({ state: 'default' })
  const [dragging, setDragging] = useState(false)
  const pressRef = useRef<Press | null>(null)
  const lastHandledAt = useRef(0)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    let active = true

    const refresh = async (): Promise<void> => {
      try {
        const next = await window.api.getSummary()
        if (active) setSummary(next)
      } catch (error) {
        console.error('[ball] 获取摘要失败:', error)
      }
    }

    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
    }, 60_000)
    const unsubscribe = window.api.onDataChanged((next) => {
      if (active) setSummary(next)
    })

    return () => {
      active = false
      window.clearInterval(timer)
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    let active = true
    let receivedUpdate = false
    const unsubscribe = window.api.ball.onAppearanceChanged((next) => {
      receivedUpdate = true
      setAppearance(next)
    })
    void window.api.ball.getAppearance().then((next) => {
      if (active && !receivedUpdate) setAppearance(next)
    }).catch((error) => {
      console.error('[ball] 获取外观状态失败:', error)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const finishPress = useCallback((pointerId?: number, released = false): void => {
    const press = pressRef.current
    if (!press || (pointerId !== undefined && press.pointerId !== pointerId)) return
    pressRef.current = null
    lastHandledAt.current = performance.now()
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    setDragging(false)
    if (press.moved) {
      if (released) window.api.ball.dragMove()
      void window.api.ball.dragEnd().catch((error) => console.error('[ball] 结束拖动失败:', error))
    } else {
      window.api.ball.pressEnd(released)
    }
  }, [])

  useEffect(() => {
    const release = (event: PointerEvent): void => {
      const press = pressRef.current
      if (press?.pointerId !== event.pointerId) {
        // Windows 偶尔会吞掉下压事件（例如刚从面板焦点切回来），
        // 但松开事件仍会到达；此时把这次松开当作一次点击，避免第一次点击失效。
        if (
          event.button === 0 &&
          performance.now() - lastHandledAt.current > 500 &&
          event.target instanceof Element &&
          event.target.closest('.ball')
        ) {
          window.api.ball.pressStart()
          window.api.ball.pressEnd(true)
        }
        return
      }
      startDragIfMoved(press, event.screenX, event.screenY)
      finishPress(event.pointerId, true)
    }
    const cancel = (): void => finishPress()
    window.addEventListener('pointerup', release)
    window.addEventListener('pagehide', cancel)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pagehide', cancel)
      cancel()
    }
  }, [finishPress])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    finishPress()
    pressRef.current = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      offsetX: event.clientX,
      offsetY: event.clientY,
      moved: false
    }
    setDragging(true)
    window.api.ball.pressStart()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    let press = pressRef.current
    if (!press) {
      // 下压事件丢失时，用第一个带按键的移动恢复一次按压，保证还能拖拽。
      if (!event.isPrimary || event.buttons !== 1) return
      press = {
        pointerId: event.pointerId,
        startX: event.screenX,
        startY: event.screenY,
        offsetX: event.clientX,
        offsetY: event.clientY,
        moved: false
      }
      pressRef.current = press
      setDragging(true)
      window.api.ball.pressStart()
    }
    if (press.pointerId !== event.pointerId) return
    if (event.buttons === 0) {
      finishPress(event.pointerId)
      return
    }
    startDragIfMoved(press, event.screenX, event.screenY)
    if (!press.moved) return
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      window.api.ball.dragMove()
    })
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    finishPress(event.pointerId)
  }

  const date = fromDateKey(summary.today)
  const weekday = WEEKDAYS[date.getDay()]
  const count = summary.openToday
  const sleeping = appearance.state === 'sleeping'
  const state = !sleeping && dragging ? 'working' : appearance.state
  const label =
    `今日 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${weekday}` +
    (count > 0 ? `，${count} 项待办未完成` : '，没有待办')

  return (
    <div className="ball-root">
      <div
        className={`ball${dragging ? ' is-dragging' : ''}`}
        data-state={state}
        data-edge={sleeping ? appearance.edge : undefined}
        role="button"
        aria-label={`猫咪${STATE_LABELS[state]}，${label}`}
        title={`${label} · 点击打开日历`}
        onPointerEnter={() => window.api.ball.hover(true)}
        onPointerLeave={() => window.api.ball.hover(false)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
      >
        <div className="ball__art" aria-hidden="true">
          <div className="ball__avatar">
            <BotAvatar
              type="cat"
              shading="fabric"
              face="eyes"
              state={state}
              size={62}
              interactive={false}
              jumpEvery={0}
              paused={sleeping}
              pose={sleeping ? SLEEP_POSE : undefined}
            />
          </div>
        </div>
        {!sleeping && count > 0 && (
          <span className="ball__badge" aria-hidden="true">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </div>
    </div>
  )
}
