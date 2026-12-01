import { spawn, spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 默认使用国内镜像；已在环境变量里指定时以环境变量为准。
process.env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/'
process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||=
  'https://npmmirror.com/mirrors/electron-builder-binaries/'

if (process.platform !== 'darwin') {
  console.error('[package-mac] macOS 安装包必须在 macOS 上构建（dmg、签名、公证都依赖 Apple 工具链）。')
  console.error('             请在 Mac 上执行 npm run dist:mac，或使用 GitHub Actions 的 macos runner。')
  process.exit(1)
}

function findDeveloperIdIdentity() {
  const result = spawnSync(
    'security',
    ['find-identity', '-v', '-p', 'codesigning'],
    { encoding: 'utf8' }
  )
  return /Developer ID Application/.test(result.stdout ?? '')
}

const hasNotarizeCredentials = Boolean(
  (process.env.APPLE_ID &&
    process.env.APPLE_APP_SPECIFIC_PASSWORD &&
    process.env.APPLE_TEAM_ID) ||
    (process.env.APPLE_API_KEY &&
      process.env.APPLE_API_KEY_ID &&
      process.env.APPLE_API_ISSUER)
)
const hasSigningCredentials = Boolean(process.env.CSC_LINK || process.env.CSC_NAME)
const hasDeveloperId = findDeveloperIdIdentity()

const args = ['--mac', '--publish', 'never', ...process.argv.slice(2)]

if (!hasNotarizeCredentials) {
  console.warn(
    '[package-mac] 未检测到 Apple 公证凭据（APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID，或 App Store Connect API Key）。'
  )
  console.warn('[package-mac] 本次产出未公证的 dmg：其他 Mac 首次打开需要在“系统设置 → 隐私与安全性”里允许。')
}

if (!hasSigningCredentials && !hasDeveloperId) {
  // Apple Silicon 上的可执行文件至少要有一个 ad-hoc 签名才能启动；
  // 没有证书时显式 ad-hoc 签名，否则 electron-builder 会跳过签名，包在 M 系列 Mac 上直接打不开。
  args.push('-c.mac.identity=-', '-c.mac.hardenedRuntime=false')
  console.warn(
    '[package-mac] 未找到 Developer ID Application 证书，本次使用 ad-hoc 签名（只能本机绕过 Gatekeeper，不能公证）。'
  )
}

const cli = resolve(root, 'node_modules', 'electron-builder', 'cli.js')
const child = spawn(process.execPath, [cli, ...args], {
  cwd: root,
  env: process.env,
  stdio: 'inherit'
})

child.on('error', (error) => {
  console.error('[package-mac] 启动 electron-builder 失败:', error)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 0)
})
