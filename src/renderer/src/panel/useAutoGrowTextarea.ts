import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

/**
 * 输入框随内容增高，并让所在的任务列表跟随光标滚动，
 * 长文本超过格子高度时仍能看到正在输入的最后几行。
 */
export function useAutoGrowTextarea(value: string): RefObject<HTMLTextAreaElement | null> {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`

    const atEnd = element.selectionStart >= element.value.length
    if (!atEnd) return
    const container = element.closest<HTMLElement>('.day__tasks')
    if (!container) return
    requestAnimationFrame(() => {
      if (!element.isConnected) return
      const textRect = element.getBoundingClientRect()
      const boxRect = container.getBoundingClientRect()
      const overflow = textRect.bottom - boxRect.bottom
      if (overflow > 0) container.scrollTop += overflow
    })
  }, [value])

  return ref
}
