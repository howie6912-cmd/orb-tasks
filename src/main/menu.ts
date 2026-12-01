import { Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'

/**
 * macOS 下输入框的 Cmd+C / Cmd+V / Cmd+Z 依赖应用菜单里的 Edit 角色，
 * 没有菜单时这些快捷键在 Electron 里会失效。
 * Windows 保持原样，不额外挂菜单。
 */
export function setupApplicationMenu(): void {
  if (process.platform !== 'darwin') return
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
