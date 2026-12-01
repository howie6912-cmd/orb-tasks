import { app } from 'electron'
import type { Tray } from 'electron'
import { join } from 'node:path'
import { TodoStore } from './store'
import { createTray } from './tray'
import { setupApplicationMenu } from './menu'
import { WindowManager } from './windows'
import { registerIpc } from './ipc'
import { reportRuntimeEvent } from './runtimeLog'

let tray: Tray | null = null
let windowManager: WindowManager | null = null
let store: TodoStore | null = null

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  process.on('uncaughtExceptionMonitor', (error) => {
    reportRuntimeEvent('main-error', error.stack ?? error.message)
  })

  app.on('second-instance', () => {
    windowManager?.openPanelFromTray()
  })

  app
    .whenReady()
    .then(() => {
      if (process.platform === 'darwin') {
        // 和 Windows 的托盘常驻一致：不占 Dock，只保留菜单栏图标。
        // 打包后 Info.plist 里的 LSUIElement 已经生效，这里主要覆盖开发模式。
        app.dock?.hide()
      }
      setupApplicationMenu()

      store = new TodoStore(join(app.getPath('userData'), 'data.json'))
      windowManager = new WindowManager(store)

      registerIpc(store, windowManager)
      windowManager.createBall()
      tray = createTray(windowManager)

      store.onChanged(() => {
        if (!store || !windowManager) return
        windowManager.broadcastSummary(store.getSummary())
      })
    })
    .catch((error) => {
      reportRuntimeEvent('startup-error', error instanceof Error ? error.stack ?? error.message : String(error))
      app.quit()
    })

  // 常驻托盘：关闭窗口不退出应用
  app.on('window-all-closed', () => {
    // 交给托盘「退出」显式结束
  })

  app.on('before-quit', () => {
    windowManager?.setQuitting()
    tray?.destroy()
    tray = null
  })
}
