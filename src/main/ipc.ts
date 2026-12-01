import { ipcMain } from 'electron'
import { isDateKey } from '../shared/date'
import { IPC } from '../shared/ipc'
import type { PanelBounds, TaskPatch } from '../shared/types'
import type { TodoStore } from './store'
import type { WindowManager } from './windows'

function sanitizePatch(value: unknown): TaskPatch {
  if (!value || typeof value !== 'object') return {}
  const raw = value as Record<string, unknown>
  const patch: TaskPatch = {}
  if (typeof raw.text === 'string') patch.text = raw.text
  if (typeof raw.done === 'boolean') patch.done = raw.done
  if (typeof raw.date === 'string' && isDateKey(raw.date)) patch.date = raw.date
  return patch
}

function sanitizeBounds(value: unknown): PanelBounds | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const { x, y, width, height } = raw
  if (![x, y, width, height].every((item) => typeof item === 'number' && Number.isFinite(item))) {
    return null
  }
  return {
    x: x as number,
    y: y as number,
    width: width as number,
    height: height as number
  }
}

export function registerIpc(store: TodoStore, windows: WindowManager): void {
  ipcMain.handle(IPC.tasksList, (_event, start: unknown, end: unknown) => {
    if (typeof start !== 'string' || typeof end !== 'string') return []
    if (!isDateKey(start) || !isDateKey(end)) return []
    return store.listTasks(start, end)
  })

  ipcMain.handle(IPC.tasksAdd, (_event, date: unknown, text: unknown) => {
    if (typeof date !== 'string' || typeof text !== 'string') return null
    return store.addTask(date, text)
  })

  ipcMain.handle(IPC.tasksUpdate, (_event, id: unknown, patch: unknown) => {
    if (typeof id !== 'string') return null
    return store.updateTask(id, sanitizePatch(patch))
  })

  ipcMain.handle(
    IPC.tasksArrange,
    (_event, id: unknown, date: unknown, index: unknown) => {
      if (typeof id !== 'string' || typeof date !== 'string') return null
      if (!isDateKey(date)) return null
      if (
        index !== undefined &&
        (typeof index !== 'number' || !Number.isFinite(index))
      ) {
        return null
      }
      return store.arrangeTask(
        id,
        date,
        typeof index === 'number' ? index : undefined
      )
    }
  )

  ipcMain.handle(IPC.tasksDelete, (_event, id: unknown) => {
    if (typeof id === 'string') store.deleteTask(id)
  })

  ipcMain.handle(IPC.summary, () => store.getSummary())
  ipcMain.handle(IPC.ballAppearance, () => windows.getBallAppearance())

  ipcMain.on(IPC.ballPressStart, (event) => {
    if (windows.isBallSender(event.sender)) windows.beginBallPress()
  })

  ipcMain.on(IPC.ballPressEnd, (event, released: unknown) => {
    if (windows.isBallSender(event.sender) && typeof released === 'boolean') {
      windows.finishBallPress(released)
    }
  })

  ipcMain.on(IPC.ballDragStart, (event, offsetX: unknown, offsetY: unknown) => {
    if (!windows.isBallSender(event.sender)) return
    if (typeof offsetX !== 'number' || typeof offsetY !== 'number') return
    if (!Number.isFinite(offsetX) || !Number.isFinite(offsetY)) return
    windows.startDrag(offsetX, offsetY)
  })

  ipcMain.on(IPC.ballDragMove, (event) => {
    if (windows.isBallSender(event.sender)) windows.dragMove()
  })

  ipcMain.handle(IPC.ballDragEnd, (event) =>
    windows.isBallSender(event.sender) ? windows.endDrag() : { docked: null }
  )

  ipcMain.on(IPC.ballHover, (event, inside: unknown) => {
    if (windows.isBallSender(event.sender) && typeof inside === 'boolean') windows.setHover(inside)
  })

  ipcMain.handle(IPC.panelPrepared, (event, id: unknown) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return false
    return windows.showPreparedPanel(id, event.sender)
  })

  ipcMain.handle(IPC.panelMetrics, (event) =>
    windows.isPanelSender(event.sender) ? windows.getPanelMetrics() : null
  )

  ipcMain.on(IPC.panelSetBounds, (event, bounds: unknown) => {
    if (!windows.isPanelSender(event.sender)) return
    const next = sanitizeBounds(bounds)
    if (next) windows.setPanelBounds(next)
  })

  ipcMain.on(IPC.panelClose, () => {
    windows.closePanel()
  })
}
