import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDateKey, todayKey } from '../shared/date'
import type { AppSettings, AppSummary, Task, TaskPatch } from '../shared/types'

const DATA_VERSION = 3
const MAX_TEXT_LENGTH = 500

const DEFAULT_SETTINGS: AppSettings = {
  ballPosition: null,
  dockedEdge: null,
  panelSize: null
}

interface PersistedData {
  version: number
  tasks: Task[]
  settings: AppSettings
}

type ChangeListener = () => void

/**
 * 本地 JSON 存储。
 * 数据文件位于 Electron userData 目录，升级 / 重装应用不会主动清空。
 */
export class TodoStore {
  private data: PersistedData
  private listeners = new Set<ChangeListener>()

  constructor(private readonly filePath: string) {
    this.data = this.load()
  }

  private load(): PersistedData {
    try {
      if (!existsSync(this.filePath)) {
        return { version: DATA_VERSION, tasks: [], settings: { ...DEFAULT_SETTINGS } }
      }
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<PersistedData>
      const tasks = this.normalizeTasks(raw.tasks)
      const settings = this.normalizeSettings(raw.settings)
      if (
        (raw.version ?? 1) < 2 &&
        settings.panelSize?.width === 1080 &&
        settings.panelSize.height === 860
      ) {
        settings.panelSize = null
      }
      return {
        version: DATA_VERSION,
        tasks,
        settings
      }
    } catch (error) {
      console.error('[store] 读取数据失败，已备份并重建:', error)
      try {
        if (existsSync(this.filePath)) {
          renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`)
        }
      } catch {
        // 备份失败时忽略，避免启动中断
      }
      return { version: DATA_VERSION, tasks: [], settings: { ...DEFAULT_SETTINGS } }
    }
  }

  private isTask(value: unknown): value is Task {
    if (!value || typeof value !== 'object') return false
    const task = value as Partial<Task>
    return (
      typeof task.id === 'string' &&
      typeof task.text === 'string' &&
      task.text.trim().length > 0 &&
      typeof task.done === 'boolean' &&
      typeof task.date === 'string' &&
      isDateKey(task.date) &&
      (task.order === undefined || typeof task.order === 'number') &&
      typeof task.createdAt === 'number' &&
      typeof task.updatedAt === 'number'
    )
  }

  /**
   * 旧数据没有 order 字段；按日期分组后统一补齐并压实序号。
   * 已有 order 的数据也按它排序，缺失的退回 createdAt。
   */
  private normalizeTasks(value: unknown): Task[] {
    if (!Array.isArray(value)) return []
    const byDate = new Map<string, Task[]>()
    for (const item of value) {
      if (!this.isTask(item)) continue
      const list = byDate.get(item.date)
      if (list) list.push(item)
      else byDate.set(item.date, [item])
    }
    const tasks: Task[] = []
    for (const list of byDate.values()) {
      list.sort(
        (a, b) => this.orderOf(a) - this.orderOf(b) || a.createdAt - b.createdAt
      )
      list.forEach((task, index) => tasks.push({ ...task, order: index }))
    }
    return tasks
  }

  private orderOf(task: Task): number {
    return Number.isFinite(task.order) ? task.order : Number.MAX_SAFE_INTEGER
  }

  private nextOrder(date: string, excludeId?: string): number {
    let max = -1
    for (const task of this.data.tasks) {
      if (task.date !== date || task.id === excludeId) continue
      if (task.order > max) max = task.order
    }
    return max + 1
  }

  private normalizeSettings(value: unknown): AppSettings {
    const settings = (value ?? {}) as Partial<AppSettings>
    const position = settings.ballPosition
    const size = settings.panelSize
    return {
      ballPosition:
        position &&
        Number.isFinite(position.x) &&
        Number.isFinite(position.y)
          ? { x: position.x, y: position.y }
          : null,
      dockedEdge:
        settings.dockedEdge === 'left' || settings.dockedEdge === 'right'
          ? settings.dockedEdge
          : null,
      panelSize:
        size &&
        Number.isFinite(size.width) &&
        Number.isFinite(size.height) &&
        size.width > 0 &&
        size.height > 0
          ? { width: size.width, height: size.height }
          : null
    }
  }

  private persist(): boolean {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmpPath = `${this.filePath}.tmp`
      writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf-8')
      renameSync(tmpPath, this.filePath)
      return true
    } catch (error) {
      console.error('[store] 保存数据失败:', error)
      return false
    }
  }

  private emitChange(): void {
    for (const listener of this.listeners) listener()
  }

  onChanged(listener: ChangeListener): void {
    this.listeners.add(listener)
  }

  getSettings(): AppSettings {
    return {
      ballPosition: this.data.settings.ballPosition
        ? { ...this.data.settings.ballPosition }
        : null,
      dockedEdge: this.data.settings.dockedEdge,
      panelSize: this.data.settings.panelSize
        ? { ...this.data.settings.panelSize }
        : null
    }
  }

  updateSettings(patch: Partial<AppSettings>): void {
    this.data.settings = { ...this.data.settings, ...patch }
    this.persist()
  }

  listTasks(startKey: string, endKey: string): Task[] {
    return this.data.tasks
      .filter((task) => task.date >= startKey && task.date <= endKey)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          this.orderOf(a) - this.orderOf(b) ||
          a.createdAt - b.createdAt
      )
      .map((task) => ({ ...task }))
  }

  addTask(date: string, text: string): Task | null {
    if (!isDateKey(date)) return null
    const trimmed = text.trim().slice(0, MAX_TEXT_LENGTH)
    if (!trimmed) return null
    const now = Date.now()
    const task: Task = {
      id: randomUUID(),
      date,
      text: trimmed,
      done: false,
      order: this.nextOrder(date),
      createdAt: now,
      updatedAt: now
    }
    this.data.tasks.push(task)
    this.persist()
    this.emitChange()
    return { ...task }
  }

  updateTask(id: string, patch: TaskPatch): Task | null {
    const index = this.data.tasks.findIndex((item) => item.id === id)
    if (index === -1) return null

    const previous = this.data.tasks[index]
    const task = { ...previous }
    if (typeof patch.text === 'string') {
      const trimmed = patch.text.trim().slice(0, MAX_TEXT_LENGTH)
      if (!trimmed) return null
      task.text = trimmed
    }
    if (typeof patch.done === 'boolean') {
      task.done = patch.done
    }
    if (typeof patch.date === 'string' && isDateKey(patch.date)) {
      if (patch.date !== previous.date) {
        task.date = patch.date
        task.order = this.nextOrder(task.date, task.id)
      }
    }
    task.updatedAt = Date.now()
    this.data.tasks[index] = task
    if (!this.persist()) {
      this.data.tasks[index] = previous
      return null
    }
    this.emitChange()
    return { ...task }
  }

  /**
   * 把任务放到目标日期的第 index 个“未完成任务”位置；index 省略时追加到末尾。
   * 同一天的顺序调整和跨日期拖动共用这一条路径，返回受影响日期的全部任务。
   */
  arrangeTask(id: string, date: string, index?: number): Task[] | null {
    if (!isDateKey(date)) return null
    const moved = this.data.tasks.find((task) => task.id === id)
    if (!moved) return null

    const sourceDate = moved.date
    const snapshot = new Map<string, Task>()
    for (const task of this.data.tasks) {
      if (task.date === date || task.date === sourceDate) {
        snapshot.set(task.id, { ...task })
      }
    }

    const destination = this.data.tasks
      .filter((task) => task.id !== id && task.date === date)
      .sort(
        (a, b) =>
          this.orderOf(a) - this.orderOf(b) || a.createdAt - b.createdAt
      )
    const active = destination.filter((task) => !task.done)
    const requested =
      typeof index === 'number' && Number.isFinite(index)
        ? Math.trunc(index)
        : active.length
    const insertAt = Math.min(Math.max(requested, 0), active.length)

    let position: number
    if (active.length === 0) {
      // 没有未完成任务时插到最前，和“待办在已完成之上”的视觉顺序一致。
      position = 0
    } else if (insertAt < active.length) {
      position = destination.indexOf(active[insertAt])
    } else {
      position = destination.indexOf(active[active.length - 1]) + 1
    }

    destination.splice(position, 0, moved)
    moved.date = date
    moved.order = position
    moved.updatedAt = Date.now()
    destination.forEach((task, order) => {
      task.order = order
    })

    if (sourceDate !== date) {
      this.data.tasks
        .filter((task) => task.id !== id && task.date === sourceDate)
        .sort(
          (a, b) =>
            this.orderOf(a) - this.orderOf(b) || a.createdAt - b.createdAt
        )
        .forEach((task, order) => {
          task.order = order
        })
    }

    if (!this.persist()) {
      for (const [taskId, before] of snapshot) {
        const task = this.data.tasks.find((item) => item.id === taskId)
        if (!task) continue
        task.date = before.date
        task.order = before.order
        task.updatedAt = before.updatedAt
      }
      return null
    }

    this.emitChange()
    const affected = new Set([date, sourceDate])
    return this.data.tasks
      .filter((task) => affected.has(task.date))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          this.orderOf(a) - this.orderOf(b) ||
          a.createdAt - b.createdAt
      )
      .map((task) => ({ ...task }))
  }

  deleteTask(id: string): void {
    const next = this.data.tasks.filter((task) => task.id !== id)
    if (next.length === this.data.tasks.length) return
    this.data.tasks = next
    this.persist()
    this.emitChange()
  }

  getSummary(): AppSummary {
    const today = todayKey()
    return {
      today,
      openToday: this.data.tasks.filter((task) => task.date === today && !task.done)
        .length
    }
  }
}
