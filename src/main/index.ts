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

if (process.platform === 'win32') {
  // 透明置顶小窗长时间闲置后会被 Chromium 判为遮挡，canvas 的 rAF 循环随之停住，
  // 表现为鼠标放上去猫咪不再动。禁用原生遮挡判定，让悬浮球始终保持可见状态。
  const disabledFeatures = app.commandLine.getSwitchValue('disable-features')
  app.commandLine.appendSwitch(
    'disable-features',
    [disabledFeatures, 'CalculateNativeWinOcclusion'].filter(Boolean).join(',')
  )
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
}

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
