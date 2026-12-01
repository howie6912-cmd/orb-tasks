import { useRef } from 'react'
import type { MutableRefObject } from 'react'

/**
 * 中文输入法回车保护：
 * - 选字期间的回车交给输入法，不触发提交；
 * - 选字结束后的 500ms 内回车仍然拦截，避免误发送。
 */
export function useImeInput(): {
  composing: MutableRefObject<boolean>
  compositionHandlers: {
    onCompositionStart: () => void
    onCompositionEnd: () => void
  }
  shouldIgnoreEnter: (event: { nativeEvent: KeyboardEvent }) => 'composing' | 'recent' | null
} {
  const composing = useRef(false)
  const compositionEndedAt = useRef(0)

  return {
    composing,
    compositionHandlers: {
      onCompositionStart: () => {
        composing.current = true
      },
      onCompositionEnd: () => {
        composing.current = false
        compositionEndedAt.current = performance.now()
      }
    },
    shouldIgnoreEnter: (event) => {
      if (event.nativeEvent.isComposing || composing.current) return 'composing'
      if (performance.now() - compositionEndedAt.current < 500) return 'recent'
      return null
    }
  }
}
