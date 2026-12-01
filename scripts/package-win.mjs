import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 默认使用国内镜像；已在环境变量里指定时以环境变量为准。
process.env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/'
process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||=
  'https://npmmirror.com/mirrors/electron-builder-binaries/'

const cli = resolve(root, 'node_modules', 'electron-builder', 'cli.js')
const args = process.argv.slice(2)
const child = spawn(
  process.execPath,
  [cli, '--win', ...args],
  { cwd: root, env: process.env, stdio: 'inherit' }
)

child.on('error', (error) => {
  console.error('[package-win] 启动 electron-builder 失败:', error)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  if ((code ?? 0) === 0 && !args.includes('--dir')) {
    exportInstaller()
  }
  process.exit(code ?? 0)
})

/**
 * 本机工作区权限会让 NSIS 安装器从 release/ 直接运行时静默中止，
 * 所以构建成功后自动复制一份到用户下载目录，供直接安装。
 */
function exportInstaller() {
  try {
    const version = JSON.parse(
      readFileSync(join(root, 'package.json'), 'utf-8')
    ).version
    const source = join(
      root,
      'release',
      `desktop-calendar-todo-setup-${version}.exe`
    )
    if (!existsSync(source)) return
    const targetDirectory = join(homedir(), 'Downloads', '桌面待办日历安装包')
    mkdirSync(targetDirectory, { recursive: true })
    const target = join(targetDirectory, basename(source))
    copyFileSync(source, target)
    console.log(`\n安装包已复制到安全路径: ${target}`)
    console.log('请从这个副本运行安装，不要直接运行 release 目录里的 exe。')
  } catch (error) {
    console.warn('[package-win] 复制安装包到下载目录失败:', error)
  }
}
