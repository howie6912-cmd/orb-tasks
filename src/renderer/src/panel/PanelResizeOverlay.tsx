import { useEffect, useRef, useState } from 'react'
import type {
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent
} from 'react'
import type { PanelBounds, PanelMetrics } from '../../../shared/types'
import { CheckIcon } from './icons'

/**
 * 面板尺寸调整层。交互参考 LeiBox 的 bounding-box-resize
 * （设计参考：Azlen, https://x.com/azlenelza/status/2106600214593462393/video/1）：
 * 八个控制点悬停时变成方向箭头，拖动时跟随显示尺寸胶囊，松开后短暂保留，尺寸也可直接输入。
 * 原组件是固定画布的演示，这里接入真实的 BrowserWindow 尺寸（经 IPC 交给主进程 clamp）。
 */

type HandleKey = 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se'
type Axis = 'width' | 'height'

interface HandleMeta {
  key: HandleKey
  x: number
  y: number
  cursor: string
  label: string
}

const HANDLES: HandleMeta[] = [
  { key: 'nw', x: 0, y: 0, cursor: 'nwse-resize', label: '调整左上角' },
  { key: 'n', x: 0.5, y: 0, cursor: 'ns-resize', label: '调整上边' },
  { key: 'ne', x: 1, y: 0, cursor: 'nesw-resize', label: '调整右上角' },
  { key: 'w', x: 0, y: 0.5, cursor: 'ew-resize', label: '调整左边' },
  { key: 'e', x: 1, y: 0.5, cursor: 'ew-resize', label: '调整右边' },
  { key: 'sw', x: 0, y: 1, cursor: 'nesw-resize', label: '调整左下角' },
  { key: 's', x: 0.5, y: 1, cursor: 'ns-resize', label: '调整下边' },
  { key: 'se', x: 1, y: 1, cursor: 'nwse-resize', label: '调整右下角' }
]

const HANDLE_MAP = new Map(HANDLES.map((item) => [item.key, item]))

/** #root 的 12px 透明内边距：尺寸胶囊显示的是选中框本身，所以要扣掉。 */
const FRAME_PADDING = 12

const SQUARE_POINTS: Array<[number, number]> = [
  [-5, 0],
  [-5, -5],
  [-2.5, -5],
  [2.5, -5],
  [5, -5],
  [5, 0],
  [5, 5],
  [2.5, 5],
  [-2.5, 5],
  [-5, 5]
]

const ARROW_POINTS: Array<[number, number]> = [
  [-11, 0],
  [-4, -7],
  [-4, -3],
  [4, -3],
  [4, -7],
  [11, 0],
  [4, 7],
  [4, 3],
  [-4, 3],
  [-4, 7]
]

const ANGLES: Record<HandleKey, number> = {
  nw: 45,
  n: 90,
  ne: -45,
  w: 0,
  e: 0,
  sw: -45,
  s: 90,
  se: 45
}

const SQUARE_STRING = SQUARE_POINTS.map(([x, y]) => `${x},${y}`).join(' ')

function frameSize(axis: Axis, bounds: PanelBounds): number {
  const value = axis === 'width' ? bounds.width : bounds.height
  return Math.max(0, Math.round(value - FRAME_PADDING * 2))
}

function workAreaLimits(metrics: PanelMetrics): {
  left: number
  top: number
  right: number
  bottom: number
} {
  const { workArea, edgeMargin } = metrics
  return {
    left: workArea.x + edgeMargin,
    top: workArea.y + edgeMargin,
    right: workArea.x + workArea.width - edgeMargin,
    bottom: workArea.y + workArea.height - edgeMargin
  }
}

function resizeBounds(
  key: HandleKey,
  start: PanelBounds,
  dx: number,
  dy: number,
  metrics: PanelMetrics
): PanelBounds {
  const limits = workAreaLimits(metrics)
  let { x, y, width, height } = start

  if (key.includes('e')) {
    width = Math.round(
      Math.min(Math.max(start.width + dx, metrics.minWidth), limits.right - start.x)
    )
  } else if (key.includes('w')) {
    const fixedRight = start.x + start.width
    width = Math.round(
      Math.min(Math.max(start.width - dx, metrics.minWidth), fixedRight - limits.left)
    )
    x = fixedRight - width
  }

  if (key.includes('s')) {
    height = Math.round(
      Math.min(Math.max(start.height + dy, metrics.minHeight), limits.bottom - start.y)
    )
  } else if (key.includes('n')) {
    const fixedBottom = start.y + start.height
    height = Math.round(
      Math.min(Math.max(start.height - dy, metrics.minHeight), fixedBottom - limits.top)
    )
    y = fixedBottom - height
  }

  return { x, y, width, height }
}

interface ResizeHandleProps {
  meta: HandleMeta
  active: boolean
  dragging: boolean
  onPointerDown: (key: HandleKey, event: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerEnter: (key: HandleKey) => void
  onPointerLeave: (key: HandleKey) => void
}

function ResizeHandle({
  meta,
  active,
  dragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerEnter,
  onPointerLeave
}: ResizeHandleProps): JSX.Element {
  const polygonRef = useRef<SVGPolygonElement>(null)
  const morphRef = useRef(0)
  const targetRef = useRef(0)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    targetRef.current = active ? 1 : 0
    if (frameRef.current !== null) return

    const tick = (): void => {
      frameRef.current = null
      const target = targetRef.current
      const current = morphRef.current
      const next =
        Math.abs(target - current) < 0.002 ? target : current + (target - current) * 0.28
      morphRef.current = next

      const polygon = polygonRef.current
      if (polygon) {
        const angle = (ANGLES[meta.key] * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const points = SQUARE_POINTS.map((point, index) => {
          const arrow = ARROW_POINTS[index]
          const arrowX = arrow[0] * cos - arrow[1] * sin
          const arrowY = arrow[0] * sin + arrow[1] * cos
          const x = point[0] + (arrowX - point[0]) * next
          const y = point[1] + (arrowY - point[1]) * next
          return `${x.toFixed(2)},${y.toFixed(2)}`
        }).join(' ')
        polygon.setAttribute('points', points)
      }

      if (next !== target) frameRef.current = window.requestAnimationFrame(tick)
    }

    frameRef.current = window.requestAnimationFrame(tick)
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    }
  }, [active, meta.key])

  return (
    <button
      type="button"
      className="panel-resize__handle"
      data-handle={meta.key}
      data-dragging={dragging}
      style={{ left: `${meta.x * 100}%`, top: `${meta.y * 100}%`, cursor: meta.cursor }}
      aria-label={meta.label}
      title={meta.label}
      onPointerDown={(event) => onPointerDown(meta.key, event)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onPointerEnter={() => onPointerEnter(meta.key)}
      onPointerLeave={() => onPointerLeave(meta.key)}
    >
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <polygon ref={polygonRef} className="panel-resize__glyph" points={SQUARE_STRING} />
      </svg>
    </button>
  )
}

interface PanelResizeOverlayProps {
  onExit: () => void
}

export function PanelResizeOverlay({ onExit }: PanelResizeOverlayProps): JSX.Element | null {
  const [metrics, setMetrics] = useState<PanelMetrics | null>(null)
  const [bounds, setBounds] = useState<PanelBounds | null>(null)
  const [dragging, setDragging] = useState<HandleKey | null>(null)
  const [hovered, setHovered] = useState<HandleKey | null>(null)
  const [lingering, setLingering] = useState<HandleKey | null>(null)
  const [editing, setEditing] = useState<Axis | null>(null)
  const [draft, setDraft] = useState('')
  const [invalid, setInvalid] = useState(false)

  const lastHandle = useRef<HandleKey>('se')
  const dragRef = useRef<{
    key: HandleKey
    pointerId: number
    startX: number
    startY: number
    start: PanelBounds
  } | null>(null)
  const pendingRef = useRef<PanelBounds | null>(null)
  const frameRef = useRef<number | null>(null)
  const lingerTimer = useRef<number | null>(null)
  const widthInput = useRef<HTMLInputElement>(null)
  const heightInput = useRef<HTMLInputElement>(null)

  const syncMetrics = (): void => {
    void window.api.panel
      .getMetrics()
      .then((next) => {
        if (!next) return
        setMetrics(next)
        setBounds(next.bounds)
      })
      .catch((error) => console.error('[panel] 读取面板尺寸失败:', error))
  }

  useEffect(() => {
    let active = true
    window.api.panel
      .getMetrics()
      .then((next) => {
        if (!active || !next) return
        setMetrics(next)
        setBounds(next.bounds)
      })
      .catch((error) => console.error('[panel] 读取面板尺寸失败:', error))
    return () => {
      active = false
    }
  }, [])

  useEffect(
    () => () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
      if (lingerTimer.current !== null) window.clearTimeout(lingerTimer.current)
    },
    []
  )

  useEffect(() => {
    if (!editing) return
    const input = editing === 'width' ? widthInput.current : heightInput.current
    input?.focus({ preventScroll: true })
    input?.select()
  }, [editing])

  const showLinger = (key: HandleKey, delay = 2400): void => {
    setLingering(key)
    if (lingerTimer.current !== null) window.clearTimeout(lingerTimer.current)
    lingerTimer.current = window.setTimeout(() => {
      lingerTimer.current = null
      setLingering((current) => (current === key ? null : current))
    }, delay)
  }

  const clearLinger = (): void => {
    if (lingerTimer.current !== null) {
      window.clearTimeout(lingerTimer.current)
      lingerTimer.current = null
    }
    setLingering(null)
  }

  const handlePointerDown = (
    key: HandleKey,
    event: ReactPointerEvent<HTMLButtonElement>
  ): void => {
    if (event.button !== 0 || !bounds || !metrics) return
    event.preventDefault()
    event.stopPropagation()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 拖动仍可通过窗口内移动继续；这里只影响移出窗口后的跟随。
    }
    lastHandle.current = key
    dragRef.current = {
      key,
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      start: bounds
    }
    clearLinger()
    setHovered(null)
    setDragging(key)
    setEditing(null)
    setInvalid(false)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current
    if (!drag || event.pointerId !== drag.pointerId || !metrics) return
    const next = resizeBounds(
      drag.key,
      drag.start,
      event.screenX - drag.startX,
      event.screenY - drag.startY,
      metrics
    )
    pendingRef.current = next
    if (frameRef.current !== null) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null
      const pending = pendingRef.current
      if (!pending) return
      setBounds(pending)
      window.api.panel.setBounds(pending)
    })
  }

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>, linger: boolean): void => {
    const drag = dragRef.current
    if (!drag) return
    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(drag.pointerId)
      } catch {
        // 忽略：指针可能已经被系统释放。
      }
    }
    dragRef.current = null
    setDragging(null)
    if (linger) showLinger(drag.key, 1600)
    window.setTimeout(syncMetrics, 80)
  }

  const handlePointerEnter = (key: HandleKey): void => {
    if (dragRef.current) return
    lastHandle.current = key
    setHovered(key)
    if (lingerTimer.current !== null) {
      window.clearTimeout(lingerTimer.current)
      lingerTimer.current = null
    }
    setLingering(null)
  }

  const handlePointerLeave = (key: HandleKey): void => {
    setHovered((current) => (current === key ? null : current))
    if (!dragRef.current && !editing) showLinger(key)
  }

  const maxWindowSize = (axis: Axis): number => {
    if (!bounds || !metrics) return 0
    const limits = workAreaLimits(metrics)
    const handle = lastHandle.current
    return axis === 'width'
      ? handle.includes('w')
        ? bounds.x + bounds.width - limits.left
        : limits.right - bounds.x
      : handle.includes('n')
        ? bounds.y + bounds.height - limits.top
        : limits.bottom - bounds.y
  }

  const startEdit = (axis: Axis): void => {
    if (!bounds) return
    setEditing(axis)
    setDraft(String(frameSize(axis, bounds)))
    setInvalid(false)
  }

  const cancelEdit = (): void => {
    setEditing(null)
    setInvalid(false)
    if (editing === 'width') widthInput.current?.blur()
    else if (editing === 'height') heightInput.current?.blur()
  }

  const commitEdit = (axis: Axis): void => {
    if (!bounds || !metrics) return
    const text = draft.trim()
    const value = Number(text)
    const min = (axis === 'width' ? metrics.minWidth : metrics.minHeight) - FRAME_PADDING * 2
    const max = maxWindowSize(axis) - FRAME_PADDING * 2
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < min || value > max) {
      setInvalid(true)
      return
    }

    const next = { ...bounds }
    const handle = lastHandle.current
    if (axis === 'width') {
      next.width = value + FRAME_PADDING * 2
      next.x = handle.includes('w') ? bounds.x + bounds.width - next.width : bounds.x
    } else {
      next.height = value + FRAME_PADDING * 2
      next.y = handle.includes('n') ? bounds.y + bounds.height - next.height : bounds.y
    }

    setBounds(next)
    setInvalid(false)
    setEditing(null)
    window.api.panel.setBounds(next)
    showLinger(handle, 1600)
    if (axis === 'width') widthInput.current?.blur()
    else heightInput.current?.blur()
    window.setTimeout(syncMetrics, 80)
  }

  const handleInputKeyDown = (
    axis: Axis,
    event: ReactKeyboardEvent<HTMLInputElement>
  ): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitEdit(axis)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancelEdit()
    }
  }

  if (!metrics || !bounds) return null

  const activeHandle = dragging ?? (editing ? lastHandle.current : hovered ?? lingering)
  const activePoint = activeHandle ? HANDLE_MAP.get(activeHandle) : undefined
  const widthVisible = Boolean(
    activeHandle && (activeHandle.includes('e') || activeHandle.includes('w'))
  )
  const heightVisible = Boolean(
    activeHandle && (activeHandle.includes('n') || activeHandle.includes('s'))
  )
  const widthValue = editing === 'width' ? draft : String(frameSize('width', bounds))
  const heightValue = editing === 'height' ? draft : String(frameSize('height', bounds))

  return (
    <div
      className="panel-resize"
      role="group"
      aria-label="调整面板大小"
      onPointerDown={(event) => {
        if (!(event.target instanceof Element)) return
        if (event.target.closest('.panel-resize__handle, .panel-resize__chip')) return
        onExit()
      }}
    >
      <div className="panel-resize__outline" aria-hidden="true" />

      {activeHandle === 'w' || activeHandle === 'e' ? (
        <div className="panel-resize__guide panel-resize__guide--horizontal" aria-hidden="true" />
      ) : null}
      {activeHandle === 'n' || activeHandle === 's' ? (
        <div className="panel-resize__guide panel-resize__guide--vertical" aria-hidden="true" />
      ) : null}

      {HANDLES.map((meta) => (
        <ResizeHandle
          key={meta.key}
          meta={meta}
          active={activeHandle === meta.key}
          dragging={dragging === meta.key}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishDrag(event, true)}
          onPointerCancel={(event) => finishDrag(event, false)}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
        />
      ))}

      <div
        className="panel-resize__chip"
        data-visible={widthVisible}
        data-editing={editing === 'width'}
        data-invalid={invalid && editing === 'width'}
        style={
          activePoint
            ? {
                left:
                  activePoint.x === 0 ? 'calc(0% + 34px)' : 'calc(100% - 34px)',
                top: `${activePoint.y * 100}%`
              }
            : undefined
        }
      >
        <input
          ref={widthInput}
          type="text"
          inputMode="numeric"
          aria-label="面板宽度"
          autoComplete="off"
          spellCheck={false}
          value={widthValue}
          readOnly={editing !== 'width'}
          style={{ width: `${Math.min(5, Math.max(3, widthValue.length))}ch` }}
          onPointerDown={(event) => event.stopPropagation()}
          onFocus={() => {
            if (editing !== 'width') startEdit('width')
          }}
          onBlur={() => {
            if (editing === 'width') cancelEdit()
          }}
          onChange={(event) => {
            setDraft(event.target.value)
            setInvalid(false)
          }}
          onKeyDown={(event) => handleInputKeyDown('width', event)}
        />
        {editing === 'width' ? (
          <button
            type="button"
            className="panel-resize__apply"
            aria-label="应用宽度"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => commitEdit('width')}
          >
            <CheckIcon size={9} />
          </button>
        ) : null}
      </div>

      <div
        className="panel-resize__chip"
        data-visible={heightVisible}
        data-editing={editing === 'height'}
        data-invalid={invalid && editing === 'height'}
        style={
          activePoint
            ? {
                left:
                  activePoint.x === 0
                    ? 'calc(0% + 24px)'
                    : activePoint.x === 1
                      ? 'calc(100% - 24px)'
                      : '50%',
                top:
                  activePoint.y === 0 ? 'calc(0% + 27px)' : 'calc(100% - 27px)'
              }
            : undefined
        }
      >
        <input
          ref={heightInput}
          type="text"
          inputMode="numeric"
          aria-label="面板高度"
          autoComplete="off"
          spellCheck={false}
          value={heightValue}
          readOnly={editing !== 'height'}
          style={{ width: `${Math.min(5, Math.max(3, heightValue.length))}ch` }}
          onPointerDown={(event) => event.stopPropagation()}
          onFocus={() => {
            if (editing !== 'height') startEdit('height')
          }}
          onBlur={() => {
            if (editing === 'height') cancelEdit()
          }}
          onChange={(event) => {
            setDraft(event.target.value)
            setInvalid(false)
          }}
          onKeyDown={(event) => handleInputKeyDown('height', event)}
        />
        {editing === 'height' ? (
          <button
            type="button"
            className="panel-resize__apply"
            aria-label="应用高度"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => commitEdit('height')}
          >
            <CheckIcon size={9} />
          </button>
        ) : null}
      </div>
    </div>
  )
}
