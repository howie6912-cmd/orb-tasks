export function animatePanelOpening(panel: HTMLElement): () => void {
  let current: Animation | null = null
  const unsubscribe = window.api.onPanelOpening(({ id, x, y }) => {
    current?.cancel()
    current = null
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void window.api.showPreparedPanel(id).catch(console.error)
      return
    }

    const rect = panel.getBoundingClientRect()
    const anchorX = Math.min(Math.max(x - rect.left, 0), rect.width)
    const anchorY = Math.min(Math.max(y - rect.top, 0), rect.height)
    const shiftX = Math.min(Math.max(x - rect.left - anchorX, -56), 56)
    const shiftY = Math.min(Math.max(y - rect.top - anchorY, -30), 30)
    panel.style.transformOrigin = `${anchorX}px ${anchorY}px`
    const animation = panel.animate(
      [
        { opacity: 0, transform: `translate(${shiftX}px, ${shiftY}px) scale(.075, .11)` },
        { opacity: 1, offset: 0.57 },
        { opacity: 1, transform: 'none' }
      ],
      { duration: 350, easing: 'cubic-bezier(.2,.76,.22,1)', fill: 'backwards' }
    )
    animation.pause()
    animation.currentTime = 0
    current = animation
    void window.api
      .showPreparedPanel(id)
      .then((shown) => {
        if (current !== animation) return
        if (shown) animation.play()
        else animation.cancel()
      })
      .catch((error) => {
        animation.cancel()
        console.error('[panel] 展开失败:', error)
      })
  })

  return () => {
    unsubscribe()
    current?.cancel()
    current = null
  }
}
