import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const executable = process.platform === 'win32' ? 'electron.exe' : 'electron'
const overrideFile = join(root, '.local', 'electron-dist-path.txt')

/**
 * 允许本机通过 .local/electron-dist-path.txt 指定一份外部 Electron 运行时。
 * 典型场景：项目所在路径的权限策略导致 node_modules 里的 electron.exe 无法启动。
 * 文件不存在时完全按常规流程运行，不影响其他电脑。
 */
if (!process.env.ELECTRON_OVERRIDE_DIST_PATH && existsSync(overrideFile)) {
  const distPath = readFileSync(overrideFile, 'utf-8').trim()
  if (distPath && existsSync(join(distPath, executable))) {
    process.env.ELECTRON_OVERRIDE_DIST_PATH = distPath
    process.env.ELECTRON_EXEC_PATH = join(distPath, executable)
    console.log(`[electron-run] 使用外部 Electron 运行时: ${distPath}`)
  } else {
    console.warn(
      `[electron-run] 忽略无效的 Electron 路径配置: ${distPath || '(空)'}`
    )
  }
}

const electronViteBin = join(
  root,
  'node_modules',
  'electron-vite',
  'bin',
  'electron-vite.js'
)

const child = spawn(process.execPath, [electronViteBin, ...process.argv.slice(2)], {
  cwd: root,
  env: process.env,
  stdio: 'inherit'
})

child.on('error', (error) => {
  console.error('[electron-run] 启动 electron-vite 失败:', error)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 0)
})
