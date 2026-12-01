/** 一条待办任务，按日期归档 */
export interface Task {
  id: string
  /** 归属日期，格式 YYYY-MM-DD（本地日期，不做时区换算） */
  date: string
  text: string
  done: boolean
  /** 同一天内的排序位置，越小越靠前 */
  order: number
  createdAt: number
  updatedAt: number
}

/** 更新任务时允许变动的字段 */
export interface TaskPatch {
  text?: string
  done?: boolean
  date?: string
}

export type DockEdge = 'left' | 'right'

export type BallAppearance =
  | { state: 'default' | 'working' }
  | { state: 'sleeping'; edge: DockEdge }

export interface BallDragResult {
  docked: DockEdge | null
}

export interface PanelOpening {
  id: number
  x: number
  y: number
}

export interface AppSettings {
  /** 悬浮球上次完整显示时左上角坐标（DIP） */
  ballPosition: { x: number; y: number } | null
  /** 悬浮球贴边的方向；null 表示未贴边 */
  dockedEdge: DockEdge | null
  /** 日历面板上次的尺寸（含透明外边距） */
  panelSize: { width: number; height: number } | null
}

export interface AppSummary {
  today: string
  /** 今日未完成任务数 */
  openToday: number
}

export interface PanelBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface PanelMetrics {
  bounds: PanelBounds
  minWidth: number
  minHeight: number
  /** 面板窗口与显示器工作区之间保留的最小边距 */
  edgeMargin: number
  workArea: PanelBounds
}

export interface RendererApi {
  listTasks(start: string, end: string): Promise<Task[]>
  addTask(date: string, text: string): Promise<Task | null>
  updateTask(id: string, patch: TaskPatch): Promise<Task | null>
  /** 把任务放到某天的指定位置（按未完成任务顺序），返回受影响日期的任务 */
  arrangeTask(id: string, date: string, index?: number): Promise<Task[] | null>
  deleteTask(id: string): Promise<void>
  getSummary(): Promise<AppSummary>
  closePanel(): void
  onPanelOpening(callback: (opening: PanelOpening) => void): () => void
  showPreparedPanel(id: number): Promise<boolean>
  onDataChanged(callback: (summary: AppSummary) => void): () => void
  panel: {
    getMetrics(): Promise<PanelMetrics | null>
    setBounds(bounds: PanelBounds): void
  }
  ball: {
    getAppearance(): Promise<BallAppearance>
    onAppearanceChanged(callback: (appearance: BallAppearance) => void): () => void
    pressStart(): void
    pressEnd(released: boolean): void
    dragStart(offsetX: number, offsetY: number): void
    dragMove(): void
    dragEnd(): Promise<BallDragResult>
    hover(inside: boolean): void
  }
}
