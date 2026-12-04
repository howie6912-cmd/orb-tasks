import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  CSSProperties,
  JSX,
  KeyboardEvent as ReactKeyboardEvent
} from 'react'
import type { Task } from '../../../shared/types'
import { CloseIcon, CopyIcon, MinusIcon, MoreIcon, ScissorsIcon } from './icons'

/**
 * 任务卡右下角的柔光环形菜单。
 * 视觉与弹簧错峰参考 LeiBox `soft-action-wheel`，改成 3 项、锚定卡片的尺寸。
 * 菜单渲染到 body，避免被 `.day__tasks` / `.day` 的 overflow 裁掉。
 */
interface TaskActionWheelProps {
  task: Task
  open: boolean
  hidden?: boolean
  onToggle: () => void
  onClose: () => void
  onCopy: () => void
  onCut: () => void
  onRemove: () => void
  onCancel: () => void
}

interface WheelItem {
  key: string
  label: string
  angle: number
  className?: string
  icon: JSX.Element
  action: () => void
}

const RADIUS = 46
const PANEL_INSET = 22

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

export function TaskActionWheel({
  task,
  open,
  hidden = false,
  onToggle,
  onClose,
  onCopy,
  onCut,
  onRemove,
  onCancel
}: TaskActionWheelProps): JSX.Element {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const menuId = useId()
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setAnchor(null)
      return
    }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    setAnchor({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (triggerRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      onClose()
    }
    const handleViewportChange = (): void => onClose()
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('scroll', handleViewportChange, true)
    window.addEventListener('resize', handleViewportChange)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('scroll', handleViewportChange, true)
      window.removeEventListener('resize', handleViewportChange)
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open || !anchor) return
    // 先测好位置再聚焦，避免焦点滚动把卡片带出格子。
    const frame = requestAnimationFrame(() => {
      itemRefs.current[0]?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open, anchor])

  const closeAndFocus = useCallback(() => {
    onClose()
    triggerRef.current?.focus({ preventScroll: true })
  }, [onClose])

  const run = (action: () => void): void => {
    onClose()
    action()
    if (triggerRef.current?.isConnected) {
      triggerRef.current.focus({ preventScroll: true })
    }
  }

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAndFocus()
      return
    }
    if (event.key === 'Tab') {
      onClose()
      return
    }
    const byDirection: Record<string, number> = {
      ArrowLeft: 0,
      ArrowUp: 1,
      ArrowRight: 2,
      ArrowDown: 3
    }
    let next = byDirection[event.key]
    if (next === undefined && event.key === 'Home') next = 0
    else if (next === undefined && event.key === 'End') next = 3
    else if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    itemRefs.current[next]?.focus({ preventScroll: true })
  }

  const items: WheelItem[] = [
    {
      key: 'copy',
      label: '复制',
      angle: 180,
      icon: <CopyIcon size={13} />,
      action: onCopy
    },
    {
      key: 'cut',
      label: '剪切',
      angle: 270,
      icon: <ScissorsIcon size={13} />,
      action: onCut
    },
    {
      key: 'remove',
      label: '移除',
      angle: 0,
      className: 'task-wheel__item--remove',
      icon: <MinusIcon />,
      action: onRemove
    },
    {
      key: 'cancel',
      label: '取消',
      angle: 90,
      icon: <CloseIcon size={12} />,
      action: onCancel
    }
  ]

  let positions: Array<{ x: number; y: number }> = []
  if (open && anchor) {
    const panel = document.querySelector<HTMLElement>('.panel')
    const panelRect = panel?.getBoundingClientRect()
    const minX = (panelRect?.left ?? 0) + PANEL_INSET
    const maxX = (panelRect?.right ?? window.innerWidth) - PANEL_INSET
    const minY = (panelRect?.top ?? 0) + PANEL_INSET
    const maxY = (panelRect?.bottom ?? window.innerHeight) - PANEL_INSET
    positions = items.map((item) => {
      const radians = (item.angle * Math.PI) / 180
      return {
        x: clamp(anchor.x + Math.cos(radians) * RADIUS, minX, maxX),
        y: clamp(anchor.y + Math.sin(radians) * RADIUS, minY, maxY)
      }
    })
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`task__wheel-trigger${open ? ' is-open' : ''}${
          hidden ? ' is-muted' : ''
        }`}
        title="复制、剪切或移除"
        aria-label={`操作「${task.text}」`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        tabIndex={hidden ? -1 : 0}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          if (open) itemRefs.current[0]?.focus({ preventScroll: true })
          else onToggle()
        }}
      >
        <MoreIcon size={12} />
      </button>
      {open && anchor && positions.length > 0
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              className="task-wheel"
              role="menu"
              aria-label="任务操作"
              onKeyDown={handleMenuKeyDown}
            >
              {items.map((item, index) => (
                <button
                  key={item.key}
                  ref={(element) => {
                    itemRefs.current[index] = element
                  }}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={`task-wheel__item${item.className ? ` ${item.className}` : ''}`}
                  style={
                    {
                      left: positions[index].x,
                      top: positions[index].y,
                      '--wheel-delay': `${index * 18}ms`
                    } as CSSProperties
                  }
                  title={`${item.label}任务卡`}
                  onClick={() => run(item.action)}
                >
                  {item.icon}
                  <span className="task-wheel__label">{item.label}</span>
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  )
}
