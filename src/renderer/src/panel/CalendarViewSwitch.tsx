import { useRef } from 'react'
import type { JSX, PointerEvent } from 'react'

interface CalendarViewSwitchProps {
  isMonth: boolean
  onChange: (isMonth: boolean) => void
}

export function CalendarViewSwitch({ isMonth, onChange }: CalendarViewSwitchProps): JSX.Element {
  const drag = useRef<{ pointerId: number; x: number; moved: boolean } | null>(null)
  const skipClick = useRef(false)

  const resetDrag = (button: HTMLButtonElement): void => {
    drag.current = null
    button.style.removeProperty('--switch-progress')
    delete button.dataset.dragging
  }

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (!event.isPrimary || event.button !== 0) return
    skipClick.current = false
    drag.current = { pointerId: event.pointerId, x: event.clientX, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>): void => {
    const press = drag.current
    if (press?.pointerId !== event.pointerId) return
    if (!press.moved && Math.abs(event.clientX - press.x) < 4) return
    press.moved = true
    const button = event.currentTarget
    const { left, width } = button.getBoundingClientRect()
    const progress = Math.max(0, Math.min(1, (event.clientX - left - width / 4) / (width / 2)))
    button.dataset.dragging = ''
    button.style.setProperty('--switch-progress', String(progress))
  }

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>): void => {
    const press = drag.current
    if (press?.pointerId !== event.pointerId) return
    const button = event.currentTarget
    resetDrag(button)
    if (press.moved) {
      const { left, width } = button.getBoundingClientRect()
      skipClick.current = true
      onChange(event.clientX >= left + width / 2)
    }
  }

  const handlePointerCancel = (event: PointerEvent<HTMLButtonElement>): void => {
    if (drag.current?.pointerId === event.pointerId) resetDrag(event.currentTarget)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-label="月视图"
      aria-checked={isMonth}
      aria-description="关闭为周，开启为月"
      className="view-switch"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onClick={(event) => {
        if (event.detail === 0 || !skipClick.current) onChange(!isMonth)
        skipClick.current = false
      }}
    >
      <span className="view-switch__thumb" aria-hidden="true" />
      <span className="view-switch__label" aria-hidden="true">
        <PixelCalendarIcon isMonth={false} /> 周
      </span>
      <span className="view-switch__label" aria-hidden="true">
        <PixelCalendarIcon isMonth /> 月
      </span>
    </button>
  )
}

function PixelCalendarIcon({ isMonth }: { isMonth: boolean }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" shapeRendering="crispEdges">
      <path d="M3 1h2v2h4V1h2v2h2v10H1V3h2V1ZM2 6v6h10V6H2Z" fillRule="evenodd" />
      <path d={isMonth ? 'M3 7h2v2H3zm3 0h2v2H6zm3 0h2v2H9zm-6 3h2v1H3zm3 0h2v1H6zm3 0h2v1H9z' : 'M3 8h2v2H3zm3 0h2v2H6zm3 0h2v2H9z'} />
    </svg>
  )
}
