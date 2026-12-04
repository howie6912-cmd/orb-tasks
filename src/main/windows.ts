import { app, BrowserWindow, screen } from 'electron'
import type { Display, Rectangle, WebContents } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import type { AppSummary, BallAppearance, BallDragResult, DockEdge, PanelBounds, PanelMetrics } from '../shared/types'
import type { TodoStore } from './store'
import { reportRuntimeEvent } from './runtimeLog'

const BALL_SIZE = 76
/** 贴边展开时窗口与屏幕边缘的距离 */
const BALL_MARGIN = 0
/** 贴边收起时，留给小猫探出半边脸的窗口宽度 */
const BALL_PEEK = 36
const DOCK_THRESHOLD = 56
const PANEL_GAP = 12
const PANEL_EDGE_MARGIN = 8
const PANEL_DEFAULT_WIDTH = 1180
const PANEL_DEFAULT_HEIGHT = 820
const PANEL_MIN_WIDTH = 860
const PANEL_MIN_HEIGHT = 620
const PANEL_PREPARE_TIMEOUT = 260
const BALL_UNRESPONSIVE_TIMEOUT = 4000
const BALL_RECOVERY_WINDOW = 30_000
const BALL_MAX_RECOVERIES = 3

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

// Electron 的窗口定位接口会拒绝 Math.round 产生的负零。
const roundCoordinate = (value: number): number => Math.round(value) + 0

export class WindowManager {
  private ball: BrowserWindow | null = null
  private ballReady = false
  private ballRecoveryTimer: NodeJS.Timeout | null = null
  private ballRecoveryWindowStart = 0
  private ballRecoveryCount = 0
  private panel: BrowserWindow | null = null
  private panelReady = false
  private panelRequested = false
  private panelVisible = false
  private panelOpeningId = 0
  private panelRevealTimer: NodeJS.Timeout | null = null
  private docked: DockEdge | null = null
  private dockDisplayId: number | null = null
  private collapsed = false
  private hovered = false
  private ballPressClosesPanel: boolean | null = null
  private ballPressTimer: NodeJS.Timeout | null = null
  private dragging = false
  private dragTimer: NodeJS.Timeout | null = null
  private dragOffset = { x: 0, y: 0 }
  private quitting = false
  private collapseTimer: NodeJS.Timeout | null = null
  private animationTimer: NodeJS.Timeout | null = null
  private panelSaveTimer: NodeJS.Timeout | null = null

  constructor(private readonly store: TodoStore) {
    this.docked = store.getSettings().dockedEdge
    this.collapsed = this.docked !== null
  }

  createBall(): void {
    if (this.ball || this.quitting) return
    const ball = new BrowserWindow({
      width: BALL_SIZE,
      height: BALL_SIZE,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      // macOS 上即使窗口不可聚焦，第一次点击也要直接落到渲染层，避免点一下只激活应用。
      acceptFirstMouse: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      title: '桌面待办日历',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    })
    this.ball = ball
    this.ballReady = false
    ball.setAlwaysOnTop(true, 'floating')
    this.applyPlatformWindowOptions(ball)
    this.hardenWindow(ball)
    this.enableDevShortcut(ball)
    ball.once('ready-to-show', () => {
      this.applyInitialBallPosition()
      // 渲染进程被恢复/重建时不会补发 pointerenter；按当前光标位置恢复 hover，
      // 否则悬浮球落在鼠标下面却一直停在待机或休眠状态。
      this.hovered = this.isCursorOverBall()
      this.ballReady = true
      if (this.hovered && this.collapsed) this.expandBall(true)
      ball.showInactive()
      if (this.panelRequested) this.openPanel()
      else this.sendBallAppearance()
    })

    ball.on('close', (event) => {
      if (this.quitting) return
      event.preventDefault()
      this.hidePanel()
    })

    let unresponsiveTimer: NodeJS.Timeout | null = null
    const cancelUnresponsiveTimer = (): void => {
      if (unresponsiveTimer) clearTimeout(unresponsiveTimer)
      unresponsiveTimer = null
    }
    const restoreBall = (reason: string): void => {
      if (this.quitting || ball.isDestroyed()) return
      reportRuntimeEvent('ball-recovery', reason)
      ball.destroy()
    }
    ball.webContents.on('render-process-gone', (_event, details) => {
      restoreBall(`renderer: ${details.reason} (${details.exitCode})`)
    })
    ball.on('unresponsive', () => {
      if (unresponsiveTimer) return
      unresponsiveTimer = setTimeout(() => restoreBall('renderer: unresponsive'), BALL_UNRESPONSIVE_TIMEOUT)
    })
    ball.on('responsive', cancelUnresponsiveTimer)
    ball.on('closed', () => {
      cancelUnresponsiveTimer()
      this.ball = null
      this.ballReady = false
      this.ballPressClosesPanel = null
      this.dragging = false
      this.hovered = false
      this.clearBallPressTimer()
      this.clearDragTimer()
      this.cancelCollapse()
      this.cancelBallAnimation()
      this.scheduleBallRecovery()
    })

    void loadRenderer(ball, 'ball').catch((error: Error) => restoreBall(`load: ${error.message}`))
  }

  private scheduleBallRecovery(): void {
    if (this.quitting || this.ballRecoveryTimer) return
    const now = Date.now()
    if (now - this.ballRecoveryWindowStart >= BALL_RECOVERY_WINDOW) {
      this.ballRecoveryWindowStart = now
      this.ballRecoveryCount = 0
    }
    if (this.ballRecoveryCount >= BALL_MAX_RECOVERIES) {
      reportRuntimeEvent('ball-recovery', '连续恢复失败，可通过托盘重新打开日历')
      return
    }
    this.ballRecoveryCount += 1
    this.ballRecoveryTimer = setTimeout(() => {
      this.ballRecoveryTimer = null
      try {
        this.createBall()
      } catch (error) {
        reportRuntimeEvent('ball-recovery', String(error))
        this.scheduleBallRecovery()
      }
    }, 400 * this.ballRecoveryCount)
  }

  private ensurePanel(): BrowserWindow {
    if (this.panel && !this.panel.isDestroyed()) return this.panel

    const saved = this.store.getSettings().panelSize
    const workArea = this.ballWorkArea()
    const maxWidth = workArea.width - PANEL_EDGE_MARGIN * 2
    const maxHeight = workArea.height - PANEL_EDGE_MARGIN * 2
    const minWidth = Math.min(PANEL_MIN_WIDTH, maxWidth)
    const minHeight = Math.min(PANEL_MIN_HEIGHT, maxHeight)
    const width = clamp(
      saved?.width ?? PANEL_DEFAULT_WIDTH,
      minWidth,
      maxWidth
    )
    const height = clamp(
      saved?.height ?? PANEL_DEFAULT_HEIGHT,
      minHeight,
      maxHeight
    )

    const panel = new BrowserWindow({
      width,
      height,
      minWidth,
      minHeight,
      show: false,
      frame: false,
      transparent: true,
      resizable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      title: '桌面待办日历',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false
      }
    })
    this.panel = panel
    this.panelReady = false
    panel.setAlwaysOnTop(true, 'floating')
    this.applyPlatformWindowOptions(panel)
    this.hardenWindow(panel)
    this.enableDevShortcut(panel)
    panel.once('ready-to-show', () => {
      this.panelReady = true
      if (this.panelRequested) this.displayPanel()
    })

    panel.on('blur', () => {
      if (this.panel?.webContents.isDevToolsOpened()) return
      this.hidePanel()
    })

    panel.on('focus', () => this.ball?.moveTop())

    panel.on('resize', () => {
      if (this.panelSaveTimer) clearTimeout(this.panelSaveTimer)
      this.panelSaveTimer = setTimeout(() => {
        this.panelSaveTimer = null
        this.savePanelSize()
      }, 300)
    })

    panel.on('close', (event) => {
      if (this.quitting) return
      event.preventDefault()
      this.hidePanel()
    })

    panel.on('closed', () => {
      this.cancelPanelReveal()
      if (this.panelSaveTimer) clearTimeout(this.panelSaveTimer)
      this.panelSaveTimer = null
      this.panel = null
      this.panelReady = false
      this.panelRequested = false
      this.panelVisible = false
      this.sendBallAppearance()
      if (!this.quitting && this.docked && !this.hovered) this.scheduleCollapse(320)
    })

    const dropPanel = (reason: string): void => {
      if (this.quitting || panel.isDestroyed()) return
      reportRuntimeEvent('panel-error', reason)
      panel.destroy()
    }
    panel.webContents.on('render-process-gone', (_event, details) => {
      dropPanel(`renderer: ${details.reason} (${details.exitCode})`)
    })
    void loadRenderer(panel, 'panel').catch((error: Error) => dropPanel(`load: ${error.message}`))

    return panel
  }

  private applyPlatformWindowOptions(win: BrowserWindow): void {
    if (process.platform !== 'darwin') return
    // macOS 每个 Space / 全屏应用都是独立空间；不跟随的话切走后悬浮球和面板会“消失”。
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
  }

  private hardenWindow(win: BrowserWindow): void {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
  }

  private enableDevShortcut(win: BrowserWindow): void {
    if (app.isPackaged) return
    win.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        win.webContents.toggleDevTools()
      }
    })
  }

  // ---------- 悬浮球定位 ----------

  getBallAppearance(): BallAppearance {
    if (this.collapsed && this.docked) return { state: 'sleeping', edge: this.docked }
    return {
      state: this.hovered || this.ballPressClosesPanel !== null || this.dragging || this.panelRequested || this.panelVisible
        ? 'working'
        : 'default'
    }
  }

  private sendBallAppearance(): void {
    if (this.ball && !this.ball.isDestroyed()) {
      this.ball.webContents.send(IPC.ballAppearanceChanged, this.getBallAppearance())
    }
  }

  isBallSender(sender: WebContents): boolean {
    return Boolean(this.ball && !this.ball.isDestroyed() && this.ball.webContents === sender)
  }

  isPanelSender(sender: WebContents): boolean {
    return Boolean(this.panel && !this.panel.isDestroyed() && this.panel.webContents === sender)
  }

  private panelLayout(panel: BrowserWindow): {
    minWidth: number
    minHeight: number
    workArea: Rectangle
  } {
    const workArea = screen.getDisplayMatching(panel.getBounds()).workArea
    return {
      minWidth: Math.min(PANEL_MIN_WIDTH, workArea.width - PANEL_EDGE_MARGIN * 2),
      minHeight: Math.min(PANEL_MIN_HEIGHT, workArea.height - PANEL_EDGE_MARGIN * 2),
      workArea
    }
  }

  getPanelMetrics(): PanelMetrics | null {
    const panel = this.panel
    if (!panel || panel.isDestroyed()) return null
    const { minWidth, minHeight, workArea } = this.panelLayout(panel)
    return {
      bounds: panel.getBounds(),
      minWidth,
      minHeight,
      edgeMargin: PANEL_EDGE_MARGIN,
      workArea: { ...workArea }
    }
  }

  /** 面板内调整大小：clamp 到当前显示器工作区和最小尺寸，位置始终留在工作区内。 */
  setPanelBounds(bounds: PanelBounds): void {
    const panel = this.panel
    if (!panel || panel.isDestroyed()) return
    const { minWidth, minHeight, workArea } = this.panelLayout(panel)
    const maxWidth = Math.max(minWidth, workArea.width - PANEL_EDGE_MARGIN * 2)
    const maxHeight = Math.max(minHeight, workArea.height - PANEL_EDGE_MARGIN * 2)
    const width = Math.round(clamp(bounds.width, minWidth, maxWidth))
    const height = Math.round(clamp(bounds.height, minHeight, maxHeight))
    const x = Math.round(
      clamp(
        bounds.x,
        workArea.x + PANEL_EDGE_MARGIN,
        workArea.x + workArea.width - width - PANEL_EDGE_MARGIN
      )
    )
    const y = Math.round(
      clamp(
        bounds.y,
        workArea.y + PANEL_EDGE_MARGIN,
        workArea.y + workArea.height - height - PANEL_EDGE_MARGIN
      )
    )
    panel.setMinimumSize(minWidth, minHeight)
    panel.setBounds({ x, y, width, height })
  }

  private ballHitRegion(): Rectangle {
    if (!this.collapsed || !this.docked) return { x: 0, y: 0, width: BALL_SIZE, height: BALL_SIZE }

    // 收起时只保留整条可见边缘作为命中区，避免只命中耳朵图形里的一小块。
    return {
      x: this.docked === 'left' ? BALL_SIZE - BALL_PEEK : 0,
      y: 0,
      width: BALL_PEEK,
      height: BALL_SIZE
    }
  }

  private updateBallInputRegion(): void {
    if (process.platform === 'win32' && this.ball) {
      this.ball.setShape(this.collapsed ? [this.ballHitRegion()] : [])
    }
  }

  private ballWorkArea(): Display['workArea'] {
    if (this.dockDisplayId !== null) {
      const display = screen.getAllDisplays().find(({ id }) => id === this.dockDisplayId)
      if (display) return display.workArea
    }
    const bounds = this.ball?.getBounds()
    if (!bounds) return screen.getPrimaryDisplay().workArea
    return screen.getDisplayMatching(bounds).workArea
  }

  private expandedX(workArea: Display['workArea'], edge: DockEdge): number {
    return edge === 'left'
      ? workArea.x + BALL_MARGIN
      : workArea.x + workArea.width - BALL_SIZE - BALL_MARGIN
  }

  private collapsedX(workArea: Display['workArea'], edge: DockEdge): number {
    return edge === 'left'
      ? workArea.x - (BALL_SIZE - BALL_PEEK)
      : workArea.x + workArea.width - BALL_PEEK
  }

  private applyInitialBallPosition(): void {
    const ball = this.ball
    if (!ball) return
    const settings = this.store.getSettings()
    const saved = settings.ballPosition
    const display = saved
      ? screen.getDisplayNearestPoint({ x: saved.x, y: saved.y })
      : screen.getPrimaryDisplay()
    const workArea = display.workArea

    if (settings.dockedEdge) {
      this.docked = settings.dockedEdge
      this.dockDisplayId = display.id
      this.collapsed = true
      this.updateBallInputRegion()
      const y = clamp(
        saved?.y ?? Math.round(workArea.y + workArea.height * 0.34),
        workArea.y,
        workArea.y + workArea.height - BALL_SIZE
      )
      ball.setPosition(roundCoordinate(this.collapsedX(workArea, this.docked)), roundCoordinate(y))
      this.sendBallAppearance()
      return
    }

    this.docked = null
    this.collapsed = false
    const x = clamp(
      saved?.x ?? workArea.x + workArea.width - BALL_SIZE - 24,
      workArea.x,
      workArea.x + workArea.width - BALL_SIZE
    )
    const y = clamp(
      saved?.y ?? Math.round(workArea.y + workArea.height * 0.34),
      workArea.y,
      workArea.y + workArea.height - BALL_SIZE
    )
    ball.setPosition(roundCoordinate(x), roundCoordinate(y))
    this.sendBallAppearance()
  }

  private cancelBallAnimation(): void {
    if (this.animationTimer) {
      clearInterval(this.animationTimer)
      this.animationTimer = null
    }
  }

  private animateBallTo(targetX: number, targetY: number, onComplete?: () => void): void {
    const ball = this.ball
    if (!ball) return
    this.cancelBallAnimation()
    const from = ball.getBounds()
    const startX = from.x
    const startY = from.y
    if (startX === targetX && startY === targetY) {
      onComplete?.()
      return
    }
    const startedAt = Date.now()

    const timer = setInterval(() => {
      if (!this.ball || this.ball.isDestroyed()) {
        clearInterval(timer)
        return
      }
      const progress = Math.min(1, (Date.now() - startedAt) / 150)
      const eased = 1 - Math.pow(1 - progress, 3)
      this.ball.setPosition(
        roundCoordinate(startX + (targetX - startX) * eased),
        roundCoordinate(startY + (targetY - startY) * eased)
      )
      if (progress >= 1) {
        clearInterval(timer)
        if (this.animationTimer === timer) this.animationTimer = null
        onComplete?.()
      }
    }, 16)
    this.animationTimer = timer
  }

  private expandBall(immediate = false): void {
    if (this.collapsed) {
      this.collapsed = false
      this.updateBallInputRegion()
    }
    this.sendBallAppearance()
    if (!this.ball || !this.docked) return
    const workArea = this.ballWorkArea()
    const bounds = this.ball.getBounds()
    const y = clamp(
      bounds.y,
      workArea.y,
      workArea.y + workArea.height - BALL_SIZE
    )
    const x = this.expandedX(workArea, this.docked)
    if (immediate) {
      this.cancelBallAnimation()
      this.ball.setPosition(roundCoordinate(x), roundCoordinate(y))
    } else {
      this.animateBallTo(x, y)
    }
  }

  private collapseBall(): void {
    if (!this.ball || !this.docked || this.collapsed) return
    if (this.ballPressClosesPanel !== null || this.dragging || this.panelRequested || this.panelVisible || this.hovered) return
    if (this.isCursorOverBall()) {
      this.scheduleCollapse(360)
      return
    }
    const workArea = this.ballWorkArea()
    const bounds = this.ball.getBounds()
    const y = clamp(
      bounds.y,
      workArea.y,
      workArea.y + workArea.height - BALL_SIZE
    )
    this.animateBallTo(this.collapsedX(workArea, this.docked), y, () => {
      this.collapsed = true
      this.updateBallInputRegion()
      this.sendBallAppearance()
    })
  }

  private isCursorOverBall(): boolean {
    if (!this.ball) return false
    const bounds = this.ball.getBounds()
    const point = screen.getCursorScreenPoint()
    const region = this.ballHitRegion()
    const x = point.x - bounds.x
    const y = point.y - bounds.y
    return (
      x >= region.x && x < region.x + region.width &&
      y >= region.y && y < region.y + region.height
    )
  }

  private scheduleCollapse(delay: number): void {
    this.cancelCollapse()
    this.collapseTimer = setTimeout(() => {
      this.collapseTimer = null
      this.collapseBall()
    }, delay)
  }

  private cancelCollapse(): void {
    if (this.collapseTimer) {
      clearTimeout(this.collapseTimer)
      this.collapseTimer = null
    }
  }

  // ---------- 悬浮球交互 ----------

  private clearBallPressTimer(): void {
    if (this.ballPressTimer) {
      clearTimeout(this.ballPressTimer)
      this.ballPressTimer = null
    }
  }

  private clearDragTimer(): void {
    if (this.dragTimer) {
      clearInterval(this.dragTimer)
      this.dragTimer = null
    }
  }

  beginBallPress(): void {
    if (!this.ball || this.quitting) return
    // 用按下时的面板状态决定这次点击意图：面板本来开着就关，本来关着就开。
    this.ballPressClosesPanel = this.panelRequested || this.panelVisible
    this.clearBallPressTimer()
    this.ballPressTimer = setTimeout(() => {
      this.ballPressTimer = null
      if (this.ballPressClosesPanel !== null) this.finishBallPress(false)
    }, 4000)
    this.cancelCollapse()
    this.cancelBallAnimation()
    this.sendBallAppearance()
  }

  finishBallPress(released: boolean): void {
    this.clearBallPressTimer()
    const closesPanel = this.ballPressClosesPanel
    this.ballPressClosesPanel = null
    if (closesPanel === null) return

    this.hovered = this.isCursorOverBall()
    if (!this.collapsed) this.updateBallInputRegion()
    if (released) {
      if (!closesPanel) {
        this.openPanel()
        return
      }
      this.hidePanel()
    }
    if (this.docked && !this.panelRequested && !this.panelVisible) {
      if (this.hovered) {
        this.expandBall()
        return
      }
      this.scheduleCollapse(360)
    }
    this.sendBallAppearance()
  }

  startDrag(offsetX: number, offsetY: number): void {
    if (!this.ball) return
    this.cancelCollapse()
    this.cancelBallAnimation()
    this.clearBallPressTimer()
    this.ballPressClosesPanel = null
    this.dragging = true
    if (this.collapsed) {
      this.collapsed = false
      this.updateBallInputRegion()
    }
    this.dragOffset = { x: offsetX, y: offsetY }
    this.hovered = true
    if (this.panelRequested || this.panelVisible) this.hidePanel()
    this.clearDragTimer()
    this.dragTimer = setInterval(() => this.applyDragPosition(), 16)
    this.applyDragPosition()
    this.sendBallAppearance()
  }

  private applyDragPosition(): void {
    if (!this.dragging || !this.ball) return
    const point = screen.getCursorScreenPoint()
    this.ball.setPosition(
      roundCoordinate(point.x - this.dragOffset.x),
      roundCoordinate(point.y - this.dragOffset.y)
    )
  }

  dragMove(): void {
    this.applyDragPosition()
  }

  endDrag(): BallDragResult {
    if (!this.dragging) return { docked: this.docked }
    this.dragging = false
    this.clearDragTimer()
    this.ballPressClosesPanel = null
    const ball = this.ball
    if (!ball) return { docked: this.docked }
    const bounds = ball.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const workArea = display.workArea
    const nearLeft = bounds.x <= workArea.x + DOCK_THRESHOLD
    const nearRight =
      bounds.x + bounds.width >= workArea.x + workArea.width - DOCK_THRESHOLD

    if (nearLeft || nearRight) {
      this.docked = nearLeft ? 'left' : 'right'
      this.dockDisplayId = display.id
      const y = clamp(
        bounds.y,
        workArea.y,
        workArea.y + workArea.height - BALL_SIZE
      )
      const x = this.expandedX(workArea, this.docked)
      ball.setPosition(roundCoordinate(x), roundCoordinate(y))
      this.store.updateSettings({
        dockedEdge: this.docked,
        ballPosition: { x, y }
      })
    } else {
      this.docked = null
      this.dockDisplayId = null
      const x = clamp(
        bounds.x,
        workArea.x,
        workArea.x + workArea.width - BALL_SIZE
      )
      const y = clamp(
        bounds.y,
        workArea.y,
        workArea.y + workArea.height - BALL_SIZE
      )
      ball.setPosition(roundCoordinate(x), roundCoordinate(y))
      this.store.updateSettings({
        dockedEdge: null,
        ballPosition: { x, y }
      })
    }
    this.hovered = this.isCursorOverBall()
    if (this.docked && !this.hovered) this.scheduleCollapse(600)
    this.sendBallAppearance()
    return { docked: this.docked }
  }

  setHover(inside: boolean): void {
    this.hovered = inside
    if (this.ballPressClosesPanel !== null || this.dragging) return
    if (inside) {
      this.cancelCollapse()
      if (this.docked && !this.dragging && !this.panelVisible) {
        this.expandBall()
        return
      }
    } else if (this.docked && !this.panelRequested && !this.panelVisible) {
      this.scheduleCollapse(360)
    }
    this.sendBallAppearance()
  }

  openPanel(): void {
    if (this.quitting) return
    this.panelRequested = true
    if (!this.ballReady) {
      this.createBall()
      return
    }
    this.cancelCollapse()
    this.expandBall(true)
    if (this.panelVisible) {
      this.panel?.focus()
      this.ball?.moveTop()
      return
    }
    const panel = this.ensurePanel()
    this.positionPanel(panel)
    if (this.panelReady) this.displayPanel()
  }

  private displayPanel(): void {
    const panel = this.panel
    const ball = this.ball
    if (!panel || !ball || !this.panelRequested || this.panelRevealTimer || this.panelVisible) return
    this.positionPanel(panel)
    const panelBounds = panel.getBounds()
    const ballBounds = ball.getBounds()
    const id = ++this.panelOpeningId
    this.panelRevealTimer = setTimeout(() => this.revealPanel(id), PANEL_PREPARE_TIMEOUT)
    panel.webContents.send(IPC.panelOpening, {
      id,
      x: ballBounds.x + ballBounds.width / 2 - panelBounds.x,
      y: ballBounds.y + ballBounds.height / 2 - panelBounds.y
    })
  }

  showPreparedPanel(id: number, sender: WebContents): boolean {
    if (!this.panel || this.panel.isDestroyed() || sender !== this.panel.webContents) return false
    return this.revealPanel(id)
  }

  private revealPanel(id: number): boolean {
    const panel = this.panel
    if (id !== this.panelOpeningId || !this.panelRequested || !panel || panel.isDestroyed()) return false
    if (this.panelVisible) return true
    this.cancelPanelReveal()
    this.panelVisible = true
    // macOS 的菜单栏形态应用默认不会被激活；主动激活后输入框才能拿到键盘焦点。
    if (process.platform === 'darwin') app.focus({ steal: true })
    panel.show()
    panel.focus()
    // 大面板可能与球重叠，保留悬浮球的点击和拖动入口。
    this.ball?.moveTop()
    return true
  }

  private cancelPanelReveal(): void {
    if (this.panelRevealTimer) clearTimeout(this.panelRevealTimer)
    this.panelRevealTimer = null
  }

  hidePanel(): void {
    const wasRequested = this.panelRequested
    this.panelRequested = false
    this.cancelPanelReveal()
    const panel = this.panel
    const wasVisible = this.panelVisible
    this.panelVisible = false
    if (panel?.isVisible()) panel.hide()
    if (wasVisible) this.hovered = this.isCursorOverBall()
    this.ball?.moveTop()
    if (!this.collapsed) this.updateBallInputRegion()
    this.sendBallAppearance()
    if (!panel) return
    if (this.panelSaveTimer) {
      clearTimeout(this.panelSaveTimer)
      this.panelSaveTimer = null
    }
    this.savePanelSize()
    if (wasRequested && this.docked && !this.hovered) this.scheduleCollapse(320)
  }

  closePanel(): void {
    this.hidePanel()
  }

  openPanelFromTray(): void {
    this.openPanel()
  }

  private positionPanel(panel: BrowserWindow): void {
    if (!this.ball) return
    const ballBounds = this.ball.getBounds()
    const workArea = screen.getDisplayMatching(ballBounds).workArea
    const current = panel.getBounds()
    const maxWidth = workArea.width - PANEL_EDGE_MARGIN * 2
    const maxHeight = workArea.height - PANEL_EDGE_MARGIN * 2
    const minWidth = Math.min(PANEL_MIN_WIDTH, maxWidth)
    const minHeight = Math.min(PANEL_MIN_HEIGHT, maxHeight)
    const width = clamp(current.width, minWidth, maxWidth)
    const height = clamp(current.height, minHeight, maxHeight)
    panel.setMinimumSize(minWidth, minHeight)
    const ballCenterX = ballBounds.x + ballBounds.width / 2
    const preferRight = ballCenterX < workArea.x + workArea.width / 2

    let x = preferRight
      ? ballBounds.x + ballBounds.width + PANEL_GAP
      : ballBounds.x - width - PANEL_GAP
    if (x + width > workArea.x + workArea.width - PANEL_EDGE_MARGIN) {
      x = ballBounds.x - width - PANEL_GAP
    }
    if (x < workArea.x + PANEL_EDGE_MARGIN) {
      x = ballBounds.x + ballBounds.width + PANEL_GAP
    }
    x = clamp(
      x,
      workArea.x + PANEL_EDGE_MARGIN,
      workArea.x + workArea.width - width - PANEL_EDGE_MARGIN
    )
    const y = clamp(
      ballBounds.y + ballBounds.height / 2 - height / 2,
      workArea.y + PANEL_EDGE_MARGIN,
      workArea.y + workArea.height - height - PANEL_EDGE_MARGIN
    )
    panel.setBounds({
      x: roundCoordinate(x),
      y: roundCoordinate(y),
      width: Math.round(width),
      height: Math.round(height)
    })
  }

  private savePanelSize(): void {
    const panel = this.panel
    if (!panel || panel.isDestroyed()) return
    const { width, height } = panel.getBounds()
    this.store.updateSettings({ panelSize: { width, height } })
  }

  broadcastSummary(summary: AppSummary): void {
    for (const win of [this.ball, this.panel]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC.dataChanged, summary)
      }
    }
  }

  setQuitting(): void {
    this.quitting = true
    this.cancelPanelReveal()
    if (this.ballRecoveryTimer) clearTimeout(this.ballRecoveryTimer)
    this.ballRecoveryTimer = null
    this.clearBallPressTimer()
    this.clearDragTimer()
    this.cancelCollapse()
    this.cancelBallAnimation()
    if (this.panelSaveTimer) {
      clearTimeout(this.panelSaveTimer)
      this.panelSaveTimer = null
    }
  }
}

function loadRenderer(win: BrowserWindow, page: 'ball' | 'panel'): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    return win.loadURL(`${devUrl}/${page}.html`)
  }
  return win.loadFile(join(__dirname, `../renderer/${page}.html`))
}
