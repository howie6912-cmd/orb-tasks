import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDateKey, todayKey } from '../shared/date'
import type { AppSettings, AppSummary, Task, TaskPatch } from '../shared/types'

const DATA_VERSION = 2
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
      const tasks = Array.isArray(raw.tasks)
        ? raw.tasks.filter((task): task is Task => this.isTask(task))
        : []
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
      typeof task.createdAt === 'number' &&
      typeof task.updatedAt === 'number'
    )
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
      .sort((a, b) => a.createdAt - b.createdAt)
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
      task.date = patch.date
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
