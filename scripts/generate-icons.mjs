import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const INK = [0x26, 0x22, 0x1d]
const PAPER = [0xff, 0xff, 0xff]
const ACCENT = [0xb4, 0x45, 0x2f]
const SOFT_INK = [0x5a, 0x54, 0x4b]

function crc32(buffer) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      }
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const stride = width * 4 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4)
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const roundedRect = (x, y, width, height, radius) => (px, py) => {
  if (px < x || px > x + width || py < y || py > y + height) return false
  const cx = Math.min(Math.max(px, x + radius), x + width - radius)
  const cy = Math.min(Math.max(py, y + radius), y + height - radius)
  const dx = px - cx
  const dy = py - cy
  return dx * dx + dy * dy <= radius * radius
}

const ellipse = (cx, cy, rx, ry) => (px, py) => {
  const dx = (px - cx) / rx
  const dy = (py - cy) / ry
  return dx * dx + dy * dy <= 1
}

const rect = (x, y, width, height) => (px, py) =>
  px >= x && px <= x + width && py >= y && py <= y + height

/**
 * 逐像素做 4x4 采样，得到抗锯齿的 RGBA 图。
 * layers 按绘制顺序排列（后者覆盖前者）。
 */
function render(size, layers) {
  const samples = 4
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples
          const py = y + (sy + 0.5) / samples
          let sr = 0
          let sg = 0
          let sb = 0
          let sa = 0
          for (const layer of layers) {
            if (!layer.test(px, py)) continue
            const srcA = layer.alpha ?? 1
            const outA = srcA + sa * (1 - srcA)
            if (outA <= 0) continue
            sr = (layer.color[0] * srcA + sr * sa * (1 - srcA)) / outA
            sg = (layer.color[1] * srcA + sg * sa * (1 - srcA)) / outA
            sb = (layer.color[2] * srcA + sb * sa * (1 - srcA)) / outA
            sa = outA
          }
          r += sr * sa
          g += sg * sa
          b += sb * sa
          a += sa
        }
      }
      const total = samples * samples
      const alpha = a / total
      const index = (y * size + x) * 4
      if (alpha > 0) {
        rgba[index] = Math.round(r / a)
        rgba[index + 1] = Math.round(g / a)
        rgba[index + 2] = Math.round(b / a)
      }
      rgba[index + 3] = Math.round(alpha * 255)
    }
  }
  return rgba
}

function appIconLayers() {
  return [
    { test: roundedRect(36, 36, 440, 440, 114), color: INK },
    { test: roundedRect(194, 96, 20, 64, 10), color: PAPER },
    { test: roundedRect(298, 96, 20, 64, 10), color: PAPER },
    { test: roundedRect(116, 132, 280, 252, 28), color: PAPER },
    { test: roundedRect(116, 132, 280, 58, 28), color: ACCENT },
    { test: rect(116, 164, 280, 26), color: ACCENT },
    { test: ellipse(180, 248, 18, 18), color: SOFT_INK, alpha: 0.9 },
    { test: ellipse(256, 248, 18, 18), color: SOFT_INK, alpha: 0.9 },
    { test: ellipse(332, 248, 18, 18), color: SOFT_INK, alpha: 0.9 },
    { test: ellipse(180, 316, 18, 18), color: SOFT_INK, alpha: 0.9 },
    { test: ellipse(256, 316, 18, 18), color: ACCENT },
    { test: ellipse(332, 316, 18, 18), color: SOFT_INK, alpha: 0.9 }
  ]
}

function trayIconLayers() {
  return [
    { test: roundedRect(1.5, 1.5, 29, 29, 8), color: INK },
    { test: roundedRect(8, 9, 16, 15, 3), color: PAPER },
    { test: roundedRect(8, 9, 16, 4.5, 3), color: ACCENT },
    { test: rect(8, 11.5, 16, 2), color: ACCENT },
    { test: roundedRect(12, 6.5, 2.5, 5, 1.25), color: PAPER },
    { test: roundedRect(17.5, 6.5, 2.5, 5, 1.25), color: PAPER }
  ]
}

/** 按 512 设计稿写的图层等比例放大，用于生成 1024 的 macOS / Retina 图标。 */
function scaleLayers(layers, factor) {
  return layers.map((layer) => ({
    ...layer,
    test: (px, py) => layer.test(px / factor, py / factor)
  }))
}

/**
 * macOS 菜单栏模板图：只输出 alpha（黑色像素），系统按浅色 / 深色菜单栏自动反色。
 * erase 图层用于挖空，保证 18pt 下轮廓仍然清楚。
 */
function renderTemplate(size, layers) {
  const samples = 4
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let covered = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples
          const py = y + (sy + 0.5) / samples
          let inside = false
          for (const layer of layers) {
            if (layer.test(px, py)) inside = !layer.erase
          }
          if (inside) covered += 1
        }
      }
      const index = (y * size + x) * 4
      // 模板图只看 alpha，RGB 保持 0 即可。
      rgba[index + 3] = Math.round((covered / (samples * samples)) * 255)
    }
  }
  return rgba
}

function trayTemplateLayers() {
  return [
    // 猫咪耳朵
    { test: roundedRect(4.5, 0.8, 2.6, 3.6, 1.3) },
    { test: roundedRect(10.9, 0.8, 2.6, 3.6, 1.3) },
    // 日历主体
    { test: roundedRect(1.8, 2.8, 14.4, 13.6, 3.4) },
    // 挖空内部，做出日历轮廓
    { erase: true, test: roundedRect(4.4, 6.6, 9.2, 6.4, 1.6) }
  ]
}

mkdirSync(resolve(root, 'build'), { recursive: true })
mkdirSync(resolve(root, 'resources'), { recursive: true })

writeFileSync(
  resolve(root, 'build/icon.png'),
  encodePng(1024, 1024, render(1024, scaleLayers(appIconLayers(), 2)))
)
writeFileSync(
  resolve(root, 'resources/tray.png'),
  encodePng(32, 32, render(32, trayIconLayers()))
)
writeFileSync(
  resolve(root, 'resources/trayTemplate.png'),
  encodePng(18, 18, renderTemplate(18, trayTemplateLayers()))
)
writeFileSync(
  resolve(root, 'resources/trayTemplate@2x.png'),
  encodePng(36, 36, renderTemplate(36, scaleLayers(trayTemplateLayers(), 2)))
)

console.log(
  '图标已生成：build/icon.png, resources/tray.png, resources/trayTemplate.png, resources/trayTemplate@2x.png'
)
