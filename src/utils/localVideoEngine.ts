/**
 * 本地视频引擎（A 方案）客户端
 *
 * 页面通过 http://127.0.0.1:47821 与 `helper/server.mjs` 通信，
 * 由助手调用本机 ffmpeg 处理文件。检测不到助手时调用方应回退到 wasm。
 */
const BASE = 'http://127.0.0.1:47821'
const TOKEN_KEY = 'utools_local_video_token'

export interface LocalEngineHealth {
  ok: boolean
  app: string
  version: string
  ffmpeg: boolean
  ffprobe: boolean
  ffmpegPath?: string
  ffmpegVersion?: string
  authRequired: boolean
}

export interface LocalJobResult {
  path: string
  name: string
  size: number
  width?: number
  height?: number
  scaledHeight?: number
}

export type LocalJobStateName = 'created' | 'uploading' | 'running' | 'done' | 'error' | 'canceled'

export interface LocalJob {
  id: string
  kind: 'transcode' | 'concat'
  state: LocalJobStateName
  progress: number
  message: string
  error?: string
  result?: LocalJobResult
  /** 媒体浏览器播放预览结果用的流地址（相对路径，已带任务专属 key） */
  streamPath?: string
  probe?: {
    duration: number
    width: number
    height: number
    fps: number
    videoCodec: string
    audioCodec: string
    hasAudio: boolean
  }
}

export interface LocalTranscodeOptions {
  mode: 'copy' | 'encode'
  resolution: 'source' | '1080' | '720' | '480'
  quality: 'high' | 'balanced' | 'small'
  audio: 'aac' | 'copy' | 'none'
  /** 仅用于媒体浏览器预览：结果留在临时目录，不保存到下载目录 */
  preview?: boolean
}

export interface LocalConcatOptions {
  mode: 'auto' | 'reencode'
  target: 'first' | '1080' | '720' | '480'
  quality: 'high' | 'balanced' | 'small'
}

/** 助手在线但令牌不对 / 未配对 */
export class HelperAuthError extends Error {
  constructor(message = '本地引擎需要配对令牌') {
    super(message)
    this.name = 'HelperAuthError'
  }
}

export function getHelperToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setHelperToken(token: string) {
  const value = token.trim()
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 隐私模式忽略 */
  }
}

export function clearHelperToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

async function request(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = getHelperToken()
  if (token) headers.set('x-helper-token', token)
  const res = await fetch(BASE + path, { ...init, headers, signal })
  if (res.status === 401) throw new HelperAuthError()
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `本地引擎返回 HTTP ${res.status}`)
  }
  return res
}

/** 检测助手是否存在（不需要令牌） */
export async function detectLocalEngine(timeoutMs = 1500): Promise<LocalEngineHealth | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${BASE}/api/health`, { signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as LocalEngineHealth
    return data?.ok && data?.app === 'utools-video-helper' ? data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 用已保存的令牌验证一次 */
export async function pingLocalEngine(): Promise<boolean> {
  try {
    const res = await request('/api/ping', { cache: 'no-store' })
    return res.ok
  } catch {
    return false
  }
}

export async function createLocalJob(
  payload: { kind: 'transcode'; transcode: LocalTranscodeOptions } | { kind: 'concat'; concat: LocalConcatOptions },
  signal?: AbortSignal,
): Promise<string> {
  const res = await request(
    '/api/jobs',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) },
    signal,
  )
  const data = (await res.json()) as { id: string }
  return data.id
}

export async function uploadLocalInput(
  id: string,
  index: number,
  file: File,
  signal?: AbortSignal,
  onProgress?: (loaded: number, total: number) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `${BASE}/api/jobs/${id}/files/${index}?name=${encodeURIComponent(file.name)}`)
    const token = getHelperToken()
    if (token) xhr.setRequestHeader('x-helper-token', token)
    xhr.setRequestHeader('content-type', 'application/octet-stream')
    xhr.responseType = 'text'

    const cleanup = () => signal?.removeEventListener('abort', onAbort)
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded, event.total || file.size)
    }
    xhr.onerror = () => {
      cleanup()
      reject(new Error('无法上传到本地引擎，请确认助手仍在运行'))
    }
    xhr.onabort = () => {
      cleanup()
      reject(abortError())
    }
    xhr.onload = () => {
      cleanup()
      if (xhr.status === 401) {
        reject(new HelperAuthError())
        return
      }
      let data: { size?: number; error?: string } = {}
      try {
        data = JSON.parse(xhr.responseText || '{}') as { size?: number; error?: string }
      } catch {
        /* ignore */
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(data.error || `本地引擎返回 HTTP ${xhr.status}`))
        return
      }
      resolve(Number(data.size ?? file.size))
    }
    xhr.send(file)
  })
}

export async function runLocalJob(id: string, signal?: AbortSignal): Promise<void> {
  await request(`/api/jobs/${id}/run`, { method: 'POST' }, signal)
}

export async function fetchLocalJob(id: string, signal?: AbortSignal): Promise<LocalJob> {
  const res = await request(`/api/jobs/${id}`, { cache: 'no-store' }, signal)
  return (await res.json()) as LocalJob
}

export async function shutdownLocalEngine(): Promise<void> {
  await request('/api/shutdown', { method: 'POST' })
}

export async function cancelLocalJob(id: string): Promise<void> {
  await request(`/api/jobs/${id}`, { method: 'DELETE' }).catch(() => undefined)
}

export async function fetchLocalResult(id: string, signal?: AbortSignal): Promise<Blob> {
  const res = await request(`/api/jobs/${id}/result`, {}, signal)
  return await res.blob()
}

/** 预览结果的可直接播放地址（视频元素无法携带 token 头，使用任务专属 key） */
export function resolveLocalStreamUrl(job: LocalJob): string {
  if (!job.streamPath) throw new Error('本地引擎没有返回播放地址')
  return BASE + job.streamPath
}

export async function revealLocalFile(path: string): Promise<void> {
  await request('/api/reveal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  })
}

function abortError(): DOMException {
  return new DOMException('已取消', 'AbortError')
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** 轮询任务状态，直到 done / error / canceled */
export async function waitForLocalJob(
  id: string,
  onUpdate: (job: LocalJob) => void,
  signal?: AbortSignal,
): Promise<LocalJob> {
  for (;;) {
    const job = await fetchLocalJob(id, signal)
    onUpdate(job)
    if (job.state === 'done') return job
    if (job.state === 'error') throw new Error(job.error || '本地转码失败')
    if (job.state === 'canceled') throw abortError()
    await wait(400, signal)
  }
}

/** 把 File 数组依次写入任务（按顺序） */
export async function uploadLocalInputs(
  id: string,
  files: File[],
  onProgress?: (index: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  for (let i = 0; i < files.length; i++) {
    onProgress?.(i, files.length)
    await uploadLocalInput(id, i, files[i], signal)
  }
  onProgress?.(files.length, files.length)
}
