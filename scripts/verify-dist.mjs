#!/usr/bin/env node
/**
 * 构建产物自检(零依赖)。
 *
 * 由 `npm run verify` 在 `npm run build` 之后调用,只读 dist/,不启动服务:
 *  - 入口 HTML / manifest / sw.js 是否存在且关键标记正确;
 *  - manifest 引用的图标是否真的产出;
 *  - Service Worker 是否仍残留未替换的 __BUILD_ID__(会让更新检测失效);
 *  - assets 下是否真的有 js / css 产物。
 *
 * 目的:发版前的最后一道机械检查,比人肉点开站点更早发现「构建了一半」。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = process.cwd()
const dist = resolve(root, 'dist')
const failures = []
const passes = []

/** 注册一项检查;抛错即视为失败 */
function check(name, run) {
  try {
    const detail = run()
    passes.push(detail ? `${name} · ${detail}` : name)
  } catch (err) {
    failures.push(`${name} · ${err instanceof Error ? err.message : String(err)}`)
  }
}

function read(rel) {
  const file = join(dist, rel)
  if (!existsSync(file)) throw new Error(`缺少 ${rel}`)
  return readFileSync(file, 'utf8')
}

check('入口 dist/index.html', () => {
  const html = read('index.html')
  if (!html.includes('id="app"')) throw new Error('缺少 #app 挂载点')
  if (!/\/assets\/[^"']+\.js/.test(html)) throw new Error('没有引用 /assets 下的 js')
  if (html.includes('/src/main.ts')) throw new Error('仍引用开发入口 /src/main.ts')
  return '入口与资源引用正常'
})

check('清单 dist/manifest.webmanifest', () => {
  const raw = read('manifest.webmanifest')
  let json
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error('不是合法 JSON')
  }
  for (const field of ['name', 'short_name', 'start_url', 'display']) {
    if (!json[field]) throw new Error(`缺少字段 ${field}`)
  }
  if (!Array.isArray(json.icons) || json.icons.length < 2) throw new Error('icons 少于 2 个')
  for (const icon of json.icons) {
    const rel = String(icon.src || '').replace(/^\//, '')
    if (!rel || !existsSync(join(dist, rel))) throw new Error(`图标不存在: ${icon.src}`)
  }
  return `${json.icons.length} 个图标`
})

check('Service Worker dist/sw.js', () => {
  const sw = read('sw.js')
  if (!/const VERSION = 'utools-[^']+'/.test(sw)) throw new Error('VERSION 不是 utools-<buildId> 形式')
  if (/const VERSION = 'utools-__BUILD_ID__'/.test(sw)) throw new Error('VERSION 仍是 __BUILD_ID__ 占位符')
  if (!sw.includes('SKIP_WAITING')) throw new Error('缺少 SKIP_WAITING 更新逻辑')
  return '版本戳与更新消息正常'
})

check('构建资源 dist/assets', () => {
  const dir = join(dist, 'assets')
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error('缺少 assets 目录')
  const files = readdirSync(dir)
  const js = files.filter((f) => f.endsWith('.js'))
  const css = files.filter((f) => f.endsWith('.css'))
  if (js.length < 10) throw new Error(`js 产物只有 ${js.length} 个,疑似构建不完整`)
  if (css.length < 1) throw new Error('没有 css 产物')
  return `${js.length} 个 js / ${css.length} 个 css`
})

check('图标 dist/icons', () => {
  const dir = join(dist, 'icons')
  if (!existsSync(dir)) throw new Error('缺少 icons 目录')
  const pngs = readdirSync(dir).filter((f) => f.endsWith('.png'))
  if (pngs.length < 2) throw new Error('PWA 图标未生成')
  return `${pngs.length} 个 png`
})

for (const line of passes) console.log(`  ✓ ${line}`)
for (const line of failures) console.error(`  ✗ ${line}`)

if (failures.length) {
  console.error(`\n构建产物自检失败:${failures.length} 项`)
  process.exit(1)
}
console.log(`\n构建产物自检通过(${passes.length} 项)`)
