import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const releaseDir = join(root, 'release')

if (!existsSync(releaseDir)) {
  console.error('找不到 release/ 目录，请先运行 npm run dist。')
  process.exit(1)
}

const installers = readdirSync(releaseDir)
  .filter((name) => /^desktop-calendar-todo-setup-.*\.exe$/i.test(name))
  .map((name) => {
    const fullPath = join(releaseDir, name)
    return { fullPath, name, mtime: statSync(fullPath).mtimeMs }
  })
  .sort((a, b) => b.mtime - a.mtime)

if (installers.length === 0) {
  console.error('release/ 里没有找到安装包，请先运行 npm run dist。')
  process.exit(1)
}

/**
 * 不能直接执行 release/ 里的安装包：本机工作区目录带有特殊权限策略，
 * NSIS 会中途中止，且进度窗口会一直停在“正在安装”。
 * 所以先复制到系统临时目录，再从那里启动。
 */
const safeDir = join(tmpdir(), 'desktop-calendar-todo-installer')
mkdirSync(safeDir, { recursive: true })

const source = installers[0]
const target = join(safeDir, source.name)
copyFileSync(source.fullPath, target)

console.log(`已复制安装包到: ${target}`)
console.log('正在启动安装程序...')

const child = spawn(target, [], {
  cwd: safeDir,
  detached: true,
  stdio: 'ignore'
})
child.unref()
