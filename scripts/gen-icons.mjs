/**
 * 生成 PWA 图标(零依赖,纯 Node)
 * 用法:node scripts/gen-icons.mjs
 * 产物:public/icons/icon-192.png、icon-512.png、icon-maskable-512.png
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'public/icons')

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePng(size, pixels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  // compression / filter / interlace 均为 0
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1)
    raw[rowStart] = 0 // filter: none
    pixels.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t)
}

/** 圆角矩形背景 + 白色 U 形标志;maskable 版本满幅背景并整体缩小 80% */
function draw(size, { maskable = false } = {}) {
  const pixels = Buffer.alloc(size * size * 4)
  const SS = 3 // 3x3 超采样抗锯齿
  const scale = maskable ? 0.8 : 0.94
  const radius = 0.22

  const insideBg = (x, y) => {
    if (maskable) return true
    const cx = Math.min(Math.max(x, radius), 1 - radius)
    const cy = Math.min(Math.max(y, radius), 1 - radius)
    return Math.hypot(x - cx, y - cy) <= radius + 1e-9
  }

  const insideU = (x, y) => {
    const ux = (x - 0.5) / scale + 0.5
    const uy = (y - 0.5) / scale + 0.5
    if (uy < 0.28 || uy > 0.78) return false
    const stem = (ux >= 0.34 && ux <= 0.44) || (ux >= 0.56 && ux <= 0.66)
    if (uy <= 0.62 && stem) return true
    const dist = Math.hypot(ux - 0.5, uy - 0.62)
    return dist >= 0.06 && dist <= 0.16
  }

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bgHits = 0
      let uHits = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size
          const y = (py + (sy + 0.5) / SS) / size
          if (insideBg(x, y)) bgHits++
          if (insideU(x, y)) uHits++
        }
      }
      const total = SS * SS
      const bgCov = bgHits / total
      const uCov = Math.min(uHits / total, bgCov)
      const t = (px + py) / (2 * (size - 1))
      // 渐变:#4f8cff → #7c5cff
      const r0 = lerp(79, 124, t)
      const g0 = lerp(140, 92, t)
      const b0 = lerp(255, 255, t)
      // 白色 U 覆盖在背景上
      const r = Math.round(r0 * (1 - uCov) + 255 * uCov)
      const g = Math.round(g0 * (1 - uCov) + 255 * uCov)
      const b = Math.round(b0 * (1 - uCov) + 255 * uCov)
      const a = Math.round(255 * Math.max(bgCov, uCov))
      const i = (py * size + px) * 4
      pixels[i] = r
      pixels[i + 1] = g
      pixels[i + 2] = b
      pixels[i + 3] = a
    }
  }
  return encodePng(size, pixels)
}

mkdirSync(OUT, { recursive: true })
writeFileSync(resolve(OUT, 'icon-192.png'), draw(192))
writeFileSync(resolve(OUT, 'icon-512.png'), draw(512))
writeFileSync(resolve(OUT, 'icon-maskable-512.png'), draw(512, { maskable: true }))
console.log('已生成 public/icons/icon-192.png、icon-512.png、icon-maskable-512.png')
