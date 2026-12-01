import { join } from 'node:path'
import { app, Menu, Tray, nativeImage } from 'electron'
import type { MenuItemConstructorOptions, NativeImage } from 'electron'
import trayIconPath from '../../resources/tray.png?asset'
import type { WindowManager } from './windows'

function createTrayIcon(): NativeImage {
  if (process.platform !== 'darwin') {
    return nativeImage.createFromPath(trayIconPath).resize({ width: 16, height: 16 })
  }
  // macOS 菜单栏用模板图：只保留 alpha，系统会随浅色 / 深色菜单栏自动反色。
  // 文件通过 extraResources 放在 asar 外，避免打包后 nativeImage 读不到真实文件。
  const directory = app.isPackaged
    ? join(process.resourcesPath, 'tray')
    : join(app.getAppPath(), 'resources')
  const icon = nativeImage.createFromPath(join(directory, 'trayTemplate.png'))
  const retina = nativeImage.createFromPath(join(directory, 'trayTemplate@2x.png'))
  if (!retina.isEmpty()) {
    icon.addRepresentation({ scaleFactor: 2, buffer: retina.toPNG() })
  }
  icon.setTemplateImage(true)
  return icon
}

export function createTray(windowManager: WindowManager): Tray {
  const tray = new Tray(createTrayIcon())
  tray.setToolTip('桌面待办日历')

  const buildMenu = (): Menu => {
    const autoLaunch = app.getLoginItemSettings().openAtLogin
    const template: MenuItemConstructorOptions[] = [
      {
        label: '打开日历',
        click: () => windowManager.openPanelFromTray()
      },
      { type: 'separator' },
      {
        label: app.isPackaged ? '开机自启' : '开机自启（打包后可用）',
        type: 'checkbox',
        checked: autoLaunch,
        enabled: app.isPackaged,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked })
          if (process.platform !== 'darwin') tray.setContextMenu(buildMenu())
        }
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit()
      }
    ]
    return Menu.buildFromTemplate(template)
  }

  tray.on('click', () => windowManager.openPanelFromTray())
  if (process.platform === 'darwin') {
    // 菜单栏惯例：左键直接打开面板，右键才弹菜单，对应 Windows 托盘的左 / 右键。
    tray.on('right-click', () => tray.popUpContextMenu(buildMenu()))
  } else {
    tray.setContextMenu(buildMenu())
  }
  return tray
}
