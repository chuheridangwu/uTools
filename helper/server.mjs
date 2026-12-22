#!/usr/bin/env node
/**
 * 视频工具箱 · 本地助手（A 方案）
 *
 * 作用：让浏览器页面通过 http://127.0.0.1:47821 调用本机 ffmpeg。
 *  - 纯本机处理，文件不经过互联网；
 *  - 只监听 127.0.0.1，所有 /api 请求都要令牌；
 *  - 不依赖任何 npm 包，Node 18+ 直接运行。
 *
 * 启动：
 *   node helper/server.mjs
 *   npm run helper
 *
 * 可选环境变量：
 *   PORT=47821
 *   HELPER_TOKEN=<固定令牌>           不设置则自动生成并存到 ~/.utools-video-helper/token
 *   FFMPEG_PATH=/opt/homebrew/bin/ffmpeg
 *   FFPROBE_PATH=/opt/homebrew/bin/ffprobe
 *   OUTPUT_DIR=~/Downloads            成品保存目录
 */
import http from 'node:http'
import { execFile, spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { copyFile, mkdtemp, rename, rm } from 'node:fs/promises'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'

const VERSION = '1.2.0'
const PORT = Number(process.env.PORT || 47821)
const CONFIG_DIR = join(homedir(), '.utools-video-helper')
const OUTPUT_DIR = process.env.OUTPUT_DIR
  ? process.env.OUTPUT_DIR.replace(/^~(?=$|\/|\\)/, homedir())
  : join(homedir(), 'Downloads')
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD || 16 * 1024 * 1024 * 1024) // 16GB

const VIDEO_EXT = new Set([
  '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.flv', '.wmv',
  '.ts', '.m2ts', '.rmvb', '.3gp', '.ogv', '.mpeg', '.mpg',
])

/* ------------------------------------------------------------------ *
 * 令牌
 * ------------------------------------------------------------------ */
function loadToken() {
  if (process.env.HELPER_TOKEN) return process.env.HELPER_TOKEN.trim()
  const file = join(CONFIG_DIR, 'token')
  try {
    mkdirSync(CONFIG_DIR, { recursive: true })
    if (existsSync(file)) return readFileSync(file, 'utf8').trim()
    const token = randomBytes(18).toString('base64url')
    writeFileSync(file, token, { mode: 0o600 })
    return token
  } catch {
    return randomBytes(18).toString('base64url')
  }
}
function readTokenFromDisk() {
  const file = join(CONFIG_DIR, 'token')
  try {
    return existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  } catch {
    return ''
  }
}

const TOKEN = loadToken()
const TOKEN_BUF = Buffer.from(TOKEN)
try {
  mkdirSync(OUTPUT_DIR, { recursive: true })
} catch (err) {
  console.warn(`无法创建输出目录 ${OUTPUT_DIR}：${err.message}`)
}

/* ------------------------------------------------------------------ *
 * ffmpeg / ffprobe 定位
 * ------------------------------------------------------------------ */
function resolveBin(name, envKey, candidates) {
  if (process.env[envKey]) return process.env[envKey]
  for (const candidate of candidates) {
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (existsSync(candidate)) return candidate
    }
  }
  return process.platform === 'win32' ? `${name}.exe` : name
}

const FFMPEG = resolveBin('ffmpeg', 'FFMPEG_PATH', [
  '/opt/homebrew/bin/ffmpeg',
  '/usr/local/bin/ffmpeg',
  '/usr/bin/ffmpeg',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
])
const FFPROBE = resolveBin('ffprobe', 'FFPROBE_PATH', [
  '/opt/homebrew/bin/ffprobe',
  '/usr/local/bin/ffprobe',
  '/usr/bin/ffprobe',
  'C:\\ffmpeg\\bin\\ffprobe.exe',
  'C:\\Program Files\\ffmpeg\\bin\\ffprobe.exe',
])

/* ------------------------------------------------------------------ *
 * 工具函数
 * ------------------------------------------------------------------ */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function probeBin(bin, args) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

async function checkBins() {
  const ff = await probeBin(FFMPEG, ['-version'])
  const fp = await probeBin(FFPROBE, ['-version'])
  return {
    ffmpeg: !ff.err,
    ffprobe: !fp.err,
    ffmpegPath: FFMPEG,
    ffprobePath: FFPROBE,
    ffmpegVersion: (ff.stdout || ff.stderr).split('\n')[0].trim(),
  }
}
const BIN_STATUS = await checkBins()

function probe(file) {
  return new Promise((resolve, reject) => {
    execFile(
      FFPROBE,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
      { timeout: 120000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(new Error(`无法读取视频信息：${err.message}`))
        try {
          resolve(JSON.parse(String(stdout)))
        } catch (e) {
          reject(new Error(`ffprobe 输出解析失败：${e.message}`))
        }
      },
    )
  })
}

function rateOf(text) {
  if (!text) return 0
  const [a, b] = String(text).split('/').map(Number)
  if (!Number.isFinite(a)) return 0
  if (!b) return a
  return b ? a / b : 0
}

function probeInfo(json) {
  const streams = Array.isArray(json.streams) ? json.streams : []
  const video = streams.find((s) => s.codec_type === 'video')
  const audio = streams.find((s) => s.codec_type === 'audio')
  return {
    duration: Number(json.format?.duration || 0),
    width: video?.width || 0,
    height: video?.height || 0,
    fps: rateOf(video?.avg_frame_rate || video?.r_frame_rate),
    videoCodec: video?.codec_name || '',
    audioCodec: audio?.codec_name || '',
    hasAudio: Boolean(audio),
  }
}

function safeExt(name) {
  const ext = extname(String(name || '')).toLowerCase()
  return VIDEO_EXT.has(ext) ? ext : '.bin'
}

function safeBase(name) {
  return basename(String(name || 'video'), extname(String(name || ''))).replace(/[\\/:*?"<>|]/g, '_')
}

function uniquePath(dir, name) {
  const ext = extname(name)
  const base = basename(name, ext)
  let target = join(dir, name)
  let i = 1
  while (existsSync(target)) target = join(dir, `${base} (${i++})${ext}`)
  return target
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readJson(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch (e) {
        reject(new Error(`JSON 解析失败：${e.message}`))
      }
    })
    req.on('error', reject)
  })
}

function tokenOk(req) {
  const given = req.headers['x-helper-token']
  if (typeof given !== 'string') return false
  const buf = Buffer.from(given)
  return buf.length === TOKEN_BUF.length && timingSafeEqual(buf, TOKEN_BUF)
}

function keyOk(given, expected) {
  if (!given || !expected) return false
  const a = Buffer.from(String(given))
  const b = Buffer.from(String(expected))
  return a.length === b.length && timingSafeEqual(a, b)
}

/* ------------------------------------------------------------------ *
 * 任务
 * ------------------------------------------------------------------ */
const jobs = new Map()

function createJob(kind, options) {
  const id = randomUUID()
  const dir = join(tmpdir(), `utools-video-${id}`)
  mkdirSync(dir, { recursive: true })
  const job = {
    id, kind, options: options || {}, dir,
    state: 'created', progress: 0, message: '准备中…',
    error: '', result: null, child: null, canceled: false,
    streamKey: randomBytes(18).toString('base64url'),
    inputs: [], createdAt: Date.now(),
  }
  jobs.set(id, job)
  return job
}

function cleanupJob(job, removeResult = false) {
  rm(job.dir, { recursive: true, force: true }).catch(() => {})
  if (removeResult && job.result?.path) rm(job.result.path, { force: true }).catch(() => {})
}

function publicJob(job) {
  return {
    id: job.id,
    kind: job.kind,
    state: job.state,
    progress: job.progress,
    message: job.message,
    error: job.error,
    result: job.result,
    streamPath: job.result?.path ? `/api/jobs/${job.id}/stream?key=${job.streamKey}` : undefined,
    probe: job.probe || null,
  }
}

function finishJob(job, error) {
  if (error) {
    job.state = 'error'
    job.error = error
    job.message = error
  } else {
    job.state = 'done'
    job.progress = 100
    job.message = '完成'
  }
  job.child = null
  const preview = Boolean(job.options?.preview)
  // 预览任务的结果留在 job.dir 供播放器取回，等 DELETE / 过期时再清理
  if (error || !preview) cleanupJob(job)
  const timer = setTimeout(() => {
    const current = jobs.get(job.id)
    if (current && current.state !== 'running' && current.state !== 'uploading') {
      if (preview) cleanupJob(job)
      jobs.delete(job.id)
    }
  }, preview ? 12 * 60 * 60 * 1000 : 60 * 60 * 1000)
  timer.unref?.()
}

/**
 * 运行 ffmpeg，解析 -progress pipe:1 的 out_time_us 更新百分比。
 */
function runFFmpeg(job, args, totalDuration, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    job.child = child
    const errLines = []
    let pending = ''

    child.stdout.on('data', (chunk) => {
      pending += chunk.toString()
      let idx
      while ((idx = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, idx).trim()
        pending = pending.slice(idx + 1)
        const m = /^(out_time_us|out_time_ms)=(\d+)$/.exec(line)
        if (!m) continue
        const us = Number(m[2])
        if (totalDuration > 0) {
          const pct = Math.max(0, Math.min(99, Math.round((us / 1e6 / totalDuration) * 100)))
          job.progress = pct
          job.message = `正在处理 ${pct}%`
        }
      }
    })

    child.stderr.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n')) {
        if (line.trim()) errLines.push(line)
      }
      if (errLines.length > 80) errLines.splice(0, errLines.length - 80)
    })

    child.on('error', (err) => {
      reject(new Error(`无法启动 ffmpeg：${err.message}`))
    })

    child.on('close', (code) => {
      job.child = null
      if (job.canceled) {
        reject(new Error('已取消'))
        return
      }
      if (code === 0 && existsSync(output)) {
        resolve()
        return
      }
      const tail = errLines.slice(-6).join('\n')
      reject(new Error(`ffmpeg 退出码 ${code}${tail ? `：\n${tail}` : ''}`))
    })
  })
}

function transcodeArgs(input, output, options, info) {
  const args = ['-i', input]
  if (options.mode === 'copy') {
    args.push('-c', 'copy')
    if (options.audio === 'none' || !info.hasAudio) args.push('-an')
  } else {
    const target = options.resolution && options.resolution !== 'source' ? Number(options.resolution) : 0
    if (target && info.height > target) args.push('-vf', `scale=-2:${target}`)
    const crf = { high: '20', balanced: '23', small: '28' }[options.quality] || '23'
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-pix_fmt', 'yuv420p')
    if (options.audio === 'none' || !info.hasAudio) args.push('-an')
    else if (options.audio === 'copy') args.push('-c:a', 'copy')
    else args.push('-c:a', 'aac', '-b:a', '128k')
  }
  args.push('-movflags', '+faststart', output)
  return args
}

function even(n) {
  return Math.max(2, n - (n % 2))
}

function concatPlan(items, options) {
  const first = items[0]
  const target = options.target || 'first'
  let w = 1920
  let h = 1080
  if (target === 'first' && first.width && first.height) {
    w = even(first.width)
    h = even(first.height)
  } else if (target !== 'first') {
    const map = { 1080: [1920, 1080], 720: [1280, 720], 480: [854, 480] }
    const pair = map[target] || map[1080]
    w = pair[0]
    h = pair[1]
  }
  const fps = first.fps && first.fps >= 1 && first.fps <= 120 ? Number(first.fps.toFixed(3)) : 30

  const same = items.every(
    (it) =>
      it.videoCodec === first.videoCodec &&
      it.width === first.width &&
      it.height === first.height &&
      Math.abs(it.fps - first.fps) < 0.01 &&
      it.hasAudio === first.hasAudio &&
      it.audioCodec === first.audioCodec,
  )

  const parts = []
  items.forEach((it, i) => {
    parts.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,` +
        `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
    )
    if (it.hasAudio) {
      parts.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`)
    } else {
      parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${Math.max(0.1, it.duration || 1).toFixed(3)}[a${i}]`)
    }
  })
  parts.push(`${items.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${items.length}:v=1:a=1[outv][outa]`)
  return { same, w, h, fps, filter: parts.join(';') }
}

async function executeJob(job) {
  const options = job.options || {}

  if (!BIN_STATUS.ffmpeg || !BIN_STATUS.ffprobe) {
    throw new Error('未找到 ffmpeg / ffprobe，请先安装并确保它们在 PATH 中（或设置 FFMPEG_PATH / FFPROBE_PATH）')
  }

  if (job.kind === 'transcode') {
    const input = job.inputs[0]
    if (!input) throw new Error('没有收到源文件')

    job.message = '正在读取视频信息…'
    const info = probeInfo(await probe(input.path))
    job.probe = info

    const target = options.resolution && options.resolution !== 'source' ? Number(options.resolution) : 0
    const scaledHeight = target && info.height > target ? target : info.height
    const duration = info.duration
    const output = join(job.dir, 'output.mp4')
    job.message = options.mode === 'copy' ? '正在转封装…' : '正在重新编码…'

    await runFFmpeg(job, transcodeArgs(input.path, output, options, info), duration, output)

    if (options.preview) {
      // 媒体浏览器预览：结果留在任务目录，不写入下载目录
      job.result = { path: output, name: `${safeBase(input.name)}.mp4`, size: statSync(output).size, scaledHeight }
      return
    }

    const name = `${safeBase(input.name)}-mp4.mp4`
    const finalPath = uniquePath(OUTPUT_DIR, name)
    try {
      await rename(output, finalPath)
    } catch {
      await copyFile(output, finalPath)
    }
    job.result = { path: finalPath, name: basename(finalPath), size: statSync(finalPath).size, scaledHeight }
    return
  }

  if (job.kind === 'concat') {
    if (job.inputs.length < 2) throw new Error('至少需要 2 个片段')
    job.message = '正在读取片段信息…'
    const items = []
    for (const input of job.inputs) {
      const info = probeInfo(await probe(input.path))
      items.push({ ...input, ...info })
    }

    const plan = concatPlan(items, options)
    const output = join(job.dir, 'output.mp4')
    const duration = items.reduce((n, it) => n + (it.duration || 0), 0)

    if (options.mode !== 'reencode' && plan.same) {
      job.message = '尝试快速拼接（不重编码）…'
      const listText = items.map((it) => `file '${it.path.replace(/'/g, "'\\''")}'`).join('\n')
      const listPath = join(job.dir, 'list.txt')
      writeFileSync(listPath, listText)
      try {
        await runFFmpeg(
          job,
          ['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', output],
          duration,
          output,
        )
      } catch (err) {
        if (job.canceled) throw err
        job.message = '快速拼接失败，改为统一重编码…'
        job.progress = 0
        await runFFmpeg(
          job,
          [
            ...items.flatMap((it) => ['-i', it.path]),
            '-filter_complex', plan.filter,
            '-map', '[outv]', '-map', '[outa]',
            '-c:v', 'libx264', '-preset', 'veryfast',
            '-crf', { high: '20', balanced: '23', small: '28' }[options.quality] || '23',
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k',
            '-movflags', '+faststart', output,
          ],
          duration,
          output,
        )
      }
    } else {
      job.message = '正在统一分辨率并重新编码…'
      await runFFmpeg(
        job,
        [
          ...items.flatMap((it) => ['-i', it.path]),
          '-filter_complex', plan.filter,
          '-map', '[outv]', '-map', '[outa]',
          '-c:v', 'libx264', '-preset', 'veryfast',
          '-crf', { high: '20', balanced: '23', small: '28' }[options.quality] || '23',
          '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k',
          '-movflags', '+faststart', output,
        ],
        duration,
        output,
      )
    }

    const name = `拼接-${items.length}段.mp4`
    const finalPath = uniquePath(OUTPUT_DIR, name)
    try {
      await rename(output, finalPath)
    } catch {
      await copyFile(output, finalPath)
    }
    job.result = { path: finalPath, name: basename(finalPath), size: statSync(finalPath).size, width: plan.w, height: plan.h }
    return
  }

  throw new Error(`未知任务类型：${job.kind}`)
}

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */
function hostAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase()
  return host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}` || host === `[::1]:${PORT}`
}

/** 支持 Range 的 MP4 文件流，供媒体浏览器直接播放本地助手的结果 */
function serveFileRange(req, res, filePath, name) {
  const total = statSync(filePath).size
  let start = 0
  let end = total - 1
  let status = 200
  const range = req.headers.range
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
    if (!m || (m[1] === '' && m[2] === '')) {
      res.writeHead(416, { 'content-range': `bytes */${total}` })
      res.end()
      return
    }
    if (m[1] === '') {
      const suffix = Number(m[2])
      start = Math.max(0, total - suffix)
    } else {
      start = Number(m[1])
      if (m[2] !== '') end = Math.min(total - 1, Number(m[2]))
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
      res.writeHead(416, { 'content-range': `bytes */${total}` })
      res.end()
      return
    }
    status = 206
  }
  const headers = {
    'content-type': 'video/mp4',
    'content-length': Math.max(0, end - start + 1),
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name || 'video.mp4')}`,
  }
  if (status === 206) headers['content-range'] = `bytes ${start}-${end}/${total}`
  res.writeHead(status, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(filePath, { start, end })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

function applyCors(req, res) {
  const origin = req.headers.origin
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type,x-helper-token,x-file-name')
  res.setHeader('Access-Control-Max-Age', '600')
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
  }
}

const server = http.createServer(async (req, res) => {
  applyCors(req, res)

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  if (!hostAllowed(req)) {
    sendJson(res, 403, { ok: false, error: 'host not allowed' })
    return
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  const path = url.pathname

  try {
    if (req.method === 'GET' && path === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        app: 'utools-video-helper',
        version: VERSION,
        ffmpeg: BIN_STATUS.ffmpeg,
        ffprobe: BIN_STATUS.ffprobe,
        authRequired: true,
      })
      return
    }

    if (!path.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'not found' })
      return
    }

    // 媒体浏览器用 <video> 直接播放预览结果：视频元素无法附带自定义请求头，改用任务专属随机 key
    const streamMatch = /^\/api\/jobs\/([a-f0-9-]{36})\/stream$/.exec(path)
    if (streamMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      const job = jobs.get(streamMatch[1])
      const key = url.searchParams.get('key') || ''
      if (!job || !keyOk(key, job.streamKey)) {
        sendJson(res, 404, { ok: false, error: '播放地址无效' })
        return
      }
      const filePath = job.result?.path
      if (!filePath || !existsSync(filePath)) {
        sendJson(res, 404, { ok: false, error: '结果不存在' })
        return
      }
      serveFileRange(req, res, filePath, job.result.name)
      return
    }

    if (!tokenOk(req)) {
      sendJson(res, 401, { ok: false, error: '需要配对令牌' })
      return
    }

    if (req.method === 'GET' && path === '/api/ping') {
      sendJson(res, 200, { ok: true, version: VERSION })
      return
    }

    if (req.method === 'POST' && path === '/api/shutdown') {
      sendJson(res, 200, { ok: true })
      res.once('finish', () => setTimeout(shutdownHelper, 20))
      return
    }

    if (req.method === 'POST' && path === '/api/reveal') {
      const body = await readJson(req)
      const target = String(body.path || '')
      const rel = relative(OUTPUT_DIR, target)
      const inside = Boolean(target) && !rel.startsWith('..') && !isAbsolute(rel)
      if (!inside || !existsSync(target)) {
        sendJson(res, 400, { ok: false, error: '只能打开输出目录内的文件' })
        return
      }
      if (process.platform === 'darwin') spawn('open', ['-R', target], { detached: true, stdio: 'ignore' }).unref()
      else if (process.platform === 'win32') spawn('explorer.exe', [`/select,${target}`], { detached: true, stdio: 'ignore' }).unref()
      else spawn('xdg-open', [dirname(target)], { detached: true, stdio: 'ignore' }).unref()
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'POST' && path === '/api/jobs') {
      const body = await readJson(req)
      const kind = body.kind === 'concat' ? 'concat' : 'transcode'
      const job = createJob(kind, kind === 'transcode' ? body.transcode : body.concat)
      sendJson(res, 200, { ok: true, id: job.id })
      return
    }

    const fileMatch = /^\/api\/jobs\/([a-f0-9-]{36})\/files\/(\d+)$/.exec(path)
    if (fileMatch && req.method === 'PUT') {
      const job = jobs.get(fileMatch[1])
      if (!job) {
        sendJson(res, 404, { ok: false, error: '任务不存在' })
        return
      }
      if (job.state === 'running') {
        sendJson(res, 409, { ok: false, error: '任务已开始' })
        return
      }
      const index = Number(fileMatch[2])
      if (index < 0 || index > 15 || job.inputs[index]) {
        sendJson(res, 400, { ok: false, error: '文件序号非法' })
        return
      }
      const declared = Number(req.headers['content-length'] || 0)
      if (declared > MAX_UPLOAD) {
        sendJson(res, 413, { ok: false, error: '文件过大' })
        return
      }
      const name = String(url.searchParams.get('name') || `input${index}`)
      const target = join(job.dir, `in${index}${safeExt(name)}`)
      await pipeline(req, createWriteStream(target))
      job.inputs[index] = { path: target, name, size: statSync(target).size }
      job.state = 'uploading'
      sendJson(res, 200, { ok: true, size: job.inputs[index].size })
      return
    }

    const actionMatch = /^\/api\/jobs\/([a-f0-9-]{36})(?:\/(run|result))?$/.exec(path)
    if (!actionMatch) {
      sendJson(res, 404, { ok: false, error: 'not found' })
      return
    }
    const job = jobs.get(actionMatch[1])
    if (!job) {
      sendJson(res, 404, { ok: false, error: '任务不存在' })
      return
    }
    const action = actionMatch[2] || ''

    if (req.method === 'GET' && action === '') {
      sendJson(res, 200, publicJob(job))
      return
    }

    if (req.method === 'POST' && action === 'run') {
      if (job.state === 'running') {
        sendJson(res, 409, { ok: false, error: '任务正在运行' })
        return
      }
      job.state = 'running'
      job.progress = 0
      job.message = '开始处理…'
      job.error = ''
      executeJob(job)
        .then(() => finishJob(job))
        .catch((err) => {
          if (job.canceled) {
            job.state = 'canceled'
            job.message = '已取消'
            job.error = ''
            cleanupJob(job)
            job.child = null
          } else {
            finishJob(job, err.message || String(err))
          }
        })
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'DELETE' && action === '') {
      if (job.state === 'done' || job.state === 'error') {
        // 预览任务的成品在任务目录里，需要一并清理；普通任务的成品已保存到输出目录不受影响
        cleanupJob(job)
        jobs.delete(job.id)
        sendJson(res, 200, { ok: true })
        return
      }
      job.canceled = true
      if (job.child) {
        try {
          job.child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
      }
      job.state = 'canceled'
      job.message = '已取消'
      cleanupJob(job)
      jobs.delete(job.id)
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'GET' && action === 'result') {
      if (!job.result?.path || !existsSync(job.result.path)) {
        sendJson(res, 404, { ok: false, error: '结果不存在' })
        return
      }
      res.writeHead(200, {
        'content-type': 'video/mp4',
        'content-length': statSync(job.result.path).size,
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(job.result.name)}`,
      })
      createReadStream(job.result.path).pipe(res)
      return
    }

    sendJson(res, 405, { ok: false, error: 'method not allowed' })
  } catch (err) {
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: err?.message || String(err) })
    else res.end()
  }
})

let shuttingDown = false
function shutdownHelper() {
  if (shuttingDown) return
  shuttingDown = true
  clearInterval(sweep)
  for (const job of jobs.values()) {
    if (job.child) {
      try {
        job.child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
    }
    try {
      rmSync(job.dir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
  jobs.clear()
  server.close(() => process.exit(0))
  server.closeAllConnections?.()
  setTimeout(() => process.exit(0), 1500).unref()
}

// 清理过期任务（普通任务 2 小时，媒体浏览器预览任务 12 小时）
const sweep = setInterval(() => {
  const now = Date.now()
  const cutoff = now - 2 * 60 * 60 * 1000
  const previewCutoff = now - 12 * 60 * 60 * 1000
  for (const job of jobs.values()) {
    if (job.state === 'running' || job.state === 'uploading') continue
    const limit = job.options?.preview ? previewCutoff : cutoff
    if (job.createdAt < limit) {
      cleanupJob(job)
      jobs.delete(job.id)
    }
  }
}, 10 * 60 * 1000)
sweep.unref()

server.listen(PORT, '127.0.0.1', () => {
  const line = '─'.repeat(56)
  console.log(line)
  console.log('  视频工具箱 · 本地助手已启动')
  console.log(`  地址：http://127.0.0.1:${PORT}`)
  console.log(`  输出目录：${OUTPUT_DIR}`)
  console.log(`  ffmpeg：${BIN_STATUS.ffmpeg ? BIN_STATUS.ffmpegPath : '未找到（请设置 FFMPEG_PATH）'}`)
  console.log(`  ffprobe：${BIN_STATUS.ffprobe ? BIN_STATUS.ffprobePath : '未找到（请设置 FFPROBE_PATH）'}`)
  console.log('')
  console.log(`  配对令牌：${TOKEN}`)
  console.log('  把上面的令牌粘贴到网页「视频工具箱 → 本地引擎」里。')
  console.log(line)
  if (!BIN_STATUS.ffmpeg || !BIN_STATUS.ffprobe) {
    console.warn('  ⚠ 没有找到 ffmpeg / ffprobe，转码会失败。')
  }
})

server.on('error', async (err) => {
  if (err?.code === 'EADDRINUSE') {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`)
      const health = await res.json()
      if (health?.ok && health?.app === 'utools-video-helper') {
        console.log('本地助手已在运行，无需重复启动。')
        console.log(`配对令牌：${readTokenFromDisk() || TOKEN}`)
        process.exit(0)
        return
      }
    } catch {
      /* 端口被其他程序占用，继续按普通错误处理 */
    }
  }
  console.error(`启动失败：${err.message}`)
  process.exit(1)
})
