import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { IPC } from '../shared/ipc'
import type { RendererApi } from '../shared/types'

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: RendererApi = {
  listTasks: (start, end) => ipcRenderer.invoke(IPC.tasksList, start, end),
  addTask: (date, text) => ipcRenderer.invoke(IPC.tasksAdd, date, text),
  updateTask: (id, patch) => ipcRenderer.invoke(IPC.tasksUpdate, id, patch),
  arrangeTask: (id, date, index) => ipcRenderer.invoke(IPC.tasksArrange, id, date, index),
  deleteTask: (id) => ipcRenderer.invoke(IPC.tasksDelete, id),
  getSummary: () => ipcRenderer.invoke(IPC.summary),
  closePanel: () => ipcRenderer.send(IPC.panelClose),
  onPanelOpening: (callback) => subscribe(IPC.panelOpening, callback),
  showPreparedPanel: (id) => ipcRenderer.invoke(IPC.panelPrepared, id),
  onDataChanged: (callback) => subscribe(IPC.dataChanged, callback),
  panel: {
    getMetrics: () => ipcRenderer.invoke(IPC.panelMetrics),
    setBounds: (bounds) => ipcRenderer.send(IPC.panelSetBounds, bounds)
  },
  ball: {
    getAppearance: () => ipcRenderer.invoke(IPC.ballAppearance),
    onAppearanceChanged: (callback) => subscribe(IPC.ballAppearanceChanged, callback),
    pressStart: () => ipcRenderer.send(IPC.ballPressStart),
    pressEnd: (released) => ipcRenderer.send(IPC.ballPressEnd, released),
    dragStart: (offsetX, offsetY) =>
      ipcRenderer.send(IPC.ballDragStart, offsetX, offsetY),
    dragMove: () => ipcRenderer.send(IPC.ballDragMove),
    dragEnd: () => ipcRenderer.invoke(IPC.ballDragEnd),
    hover: (inside) => ipcRenderer.send(IPC.ballHover, inside)
  }
}

contextBridge.exposeInMainWorld('api', api)
