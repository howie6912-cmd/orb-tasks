import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

interface AutoGrowOptions {
  /**
   * caret：让列表跟随光标滚动，用于新增任务。
   * card：只在不顶掉卡片顶部的前提下滚动，用于双击编辑已有卡片。
   */
  anchor?: 'caret' | 'card'
  /** 输入框挂载时也要执行一次增高；编辑态由 false 变 true 时触发 */
  active?: boolean
}

/**
 * 输入框随内容增高，并让所在的任务列表跟随光标滚动，
 * 长文本超过格子高度时仍能看到正在输入的最后几行。
 */
export function useAutoGrowTextarea(
  value: string,
  { anchor = 'caret', active = true }: AutoGrowOptions = {}
): RefObject<HTMLTextAreaElement | null> {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    if (!active) return
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`

    const container = element.closest<HTMLElement>('.day__tasks')
    if (!container) return
    if (anchor === 'caret') {
      const atEnd = element.selectionStart >= element.value.length
      if (!atEnd) return
    }

    requestAnimationFrame(() => {
      if (!element.isConnected) return
      const boxRect = container.getBoundingClientRect()
      if (anchor === 'card') {
        const card = element.closest<HTMLElement>('.task')
        if (!card) return
        const cardRect = card.getBoundingClientRect()
        const overflow = cardRect.bottom - boxRect.bottom
        if (overflow <= 0) return
        // 最多滚到卡片顶部贴住列表顶部，避免为了看底部把整张卡顶出格子。
        const allowance = Math.max(0, cardRect.top - boxRect.top)
        const scroll = Math.min(overflow, allowance)
        if (scroll > 0) container.scrollTop += scroll
        return
      }
      const textRect = element.getBoundingClientRect()
      const overflow = textRect.bottom - boxRect.bottom
      if (overflow > 0) container.scrollTop += overflow
    })
  }, [value, anchor, active])

  return ref
}
