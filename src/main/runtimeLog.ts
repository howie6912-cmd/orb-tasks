import { app } from 'electron'
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function reportRuntimeEvent(event: string, detail: string): void {
  const line = `${new Date().toISOString()} [${event}] ${detail}`
  console.error(line)
  try {
    const directory = app.getPath('userData')
    mkdirSync(directory, { recursive: true })
    const file = join(directory, 'runtime.log')
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) >= 128 * 1024) {
      writeFileSync(file, `${line}\n`, 'utf8')
    } else {
      appendFileSync(file, `${line}\n`, 'utf8')
    }
  } catch {
    // 控制台仍保留诊断，日志写入失败不会影响窗口恢复。
  }
}
