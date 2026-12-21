/**
 * ffmpeg.wasm 核心加载器(供本地媒体浏览器、视频工具箱共用)
 *
 *  - 核心约 31MB,首次使用才从 CDN 下载,之后写入 Cache Storage,可离线复用;
 *  - 单线程版本,不需要 COOP/COEP(不启用 SharedArrayBuffer);
 *  - 模块内只保留一个 FFmpeg 实例,多个任务串行复用,避免重复初始化 WebAssembly。
 */
import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { formatSize } from '@/utils/common'

export type FFmpegInstance = FFmpeg

const CORE_VERSION = '0.12.10'
const CORE_BASES = [
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
]
const CORE_CACHE = 'utools-ffmpeg-core-v1'
const CORE_APPROX = 31 * 1024 * 1024

export interface FFmpegLoadOptions {
  /** 下载 / 初始化阶段的文字提示 */
  onDetail?: (detail: string) => void
  onLog?: (message: string) => void
  onProgress?: (progress: number) => void
}

let ffmpegRef: FFmpeg | null = null
let ffmpegPromise: Promise<FFmpeg> | null = null
let generation = 0

/** 从 Cache Storage 取已经下载过的核心 */
async function cacheGet(url: string): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null
    const cache = await caches.open(CORE_CACHE)
    const hit = await cache.match(url)
    return hit ? await hit.blob() : null
  } catch {
    return null
  }
}

async function cachePut(url: string, blob: Blob) {
  try {
    if (typeof caches === 'undefined') return
    const cache = await caches.open(CORE_CACHE)
    await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } }))
  } catch {
    /* 隐私模式 / 配额不足时忽略,下次重新下载 */
  }
}

/** 带进度下载一个核心文件 */
async function fetchBlob(
  url: string,
  type: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<Blob> {
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length') ?? 0)
  if (!res.body) {
    const blob = await res.blob()
    onProgress(blob.size, blob.size)
    return blob
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      loaded += value.length
      onProgress(loaded, total)
    }
  }
  return new Blob(chunks as unknown as BlobPart[], { type })
}

/** 依次尝试 CDN,成功返回 Blob URL;已缓存则直接复用 */
async function loadCoreAsset(
  file: 'ffmpeg-core.js' | 'ffmpeg-core.wasm',
  type: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<string> {
  let lastError: unknown = null
  for (const base of CORE_BASES) {
    const url = `${base}/${file}`
    let blob = await cacheGet(url)
    if (blob) {
      onProgress(blob.size, blob.size)
    } else {
      try {
        blob = await fetchBlob(url, type, onProgress)
        await cachePut(url, blob)
      } catch (err) {
        lastError = err
        continue
      }
    }
    return URL.createObjectURL(blob)
  }
  throw new Error(`解码核心下载失败${lastError ? `:${(lastError as Error).message}` : ''}`)
}

/** 创建 / 复用 ffmpeg 实例 */
export async function loadFFmpeg(options: FFmpegLoadOptions = {}): Promise<FFmpeg> {
  if (ffmpegRef) return ffmpegRef
  if (ffmpegPromise) return ffmpegPromise

  const currentGeneration = generation
  ffmpegPromise = (async () => {
    try {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg')
      const ff = new FFmpeg()

      if (options.onLog) {
        const onLog = options.onLog
        ff.on('log', ({ message }) => onLog(message))
      }
      if (options.onProgress) {
        const onProgress = options.onProgress
        ff.on('progress', ({ progress }) => onProgress(progress))
      }

      let loadedBytes = 0
      const report = (loaded: number, total: number) => {
        loadedBytes = Math.max(loadedBytes, loaded)
        const totalText = total > 0 ? formatSize(total) : `约 ${formatSize(CORE_APPROX)}`
        options.onDetail?.(`解码核心 ${formatSize(loadedBytes)} / ${totalText}`)
      }

      options.onDetail?.('正在下载 ffmpeg-core.js…')
      const coreURL = await loadCoreAsset('ffmpeg-core.js', 'text/javascript', report)

      options.onDetail?.('正在下载 ffmpeg-core.wasm…')
      const wasmURL = await loadCoreAsset('ffmpeg-core.wasm', 'application/wasm', report)

      options.onDetail?.('正在初始化 WebAssembly…')
      await ff.load({ coreURL, wasmURL })

      // 加载期间被取消(页面切换 / 用户关闭):丢弃这次创建的实例
      if (currentGeneration !== generation) {
        try {
          ff.terminate()
        } catch {
          /* 已终止 */
        }
        throw new Error('已取消')
      }

      ffmpegRef = ff
      return ff
    } catch (err) {
      if (currentGeneration === generation) ffmpegPromise = null
      throw err
    }
  })()

  return ffmpegPromise
}

/** 获取当前已加载的实例(可能尚未加载) */
export function getFFmpeg(): FFmpeg | null {
  return ffmpegRef
}

/** 终止并释放当前实例;加载中的任务也会在完成后被丢弃 */
export function terminateFFmpeg() {
  generation++
  const ff = ffmpegRef
  ffmpegRef = null
  ffmpegPromise = null
  if (ff) {
    try {
      ff.terminate()
    } catch {
      /* 已终止 */
    }
  }
}
