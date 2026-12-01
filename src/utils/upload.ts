/**
 * 带上传进度的请求(XHR)
 *
 * fetch 不暴露上传进度,只有 XMLHttpRequest 的 `upload.onprogress` 能拿到
 * 已发送字节数。这里封装成 Promise,接口返回结构与 fetch 路径保持接近,
 * 方便「文件上传」类功能在 fetch 与 XHR 之间切换。
 *
 * 仅用于需要上传文件 / 大 body 的请求;普通小请求继续用 fetch。
 */

export interface UploadProgress {
  /** 已发送字节数 */
  loaded: number
  /** 总字节数;浏览器拿不到时是 0 */
  total: number
  /** 0-100,total 未知时为 0(调用方可显示不确定进度条) */
  percent: number
}

export interface UploadResult {
  status: number
  statusText: string
  /** 响应头(键名小写,与 fetch 的 Headers 行为一致) */
  headers: Record<string, string>
  body: string
  timeMs: number
}

export interface UploadOptions {
  url: string
  method: string
  headers?: Record<string, string>
  body: XMLHttpRequestBodyInit
  signal?: AbortSignal
  onProgress?: (p: UploadProgress) => void
}

/** 解析 getAllResponseHeaders();同名头(如 set-cookie)合并 */
function parseHeaders(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i <= 0) continue
    const key = line.slice(0, i).trim().toLowerCase()
    const value = line.slice(i + 1).trim()
    out[key] = out[key] ? `${out[key]}, ${value}` : value
  }
  return out
}

/**
 * 发送请求并回调上传进度;网络错误 / 取消 / 超时都会 reject。
 * 注意:multipart 的 Content-Type(含 boundary)由浏览器自动生成,不要手动设置。
 */
export function sendWithProgress(opts: UploadOptions): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const t0 = performance.now()
    let settled = false

    const cleanup = () => {
      opts.signal?.removeEventListener('abort', onAbort)
    }
    const fail = (e: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(e)
    }

    function onAbort() {
      xhr.abort()
    }

    xhr.open(opts.method, opts.url, true)
    for (const [k, v] of Object.entries(opts.headers ?? {})) {
      try {
        xhr.setRequestHeader(k, v)
      } catch {
        /* 非法请求头(如被浏览器禁用的名字)忽略,交给服务端报错 */
      }
    }

    xhr.upload.onprogress = (e) => {
      if (!opts.onProgress) return
      const total = e.lengthComputable ? e.total : 0
      opts.onProgress({
        loaded: e.loaded,
        total,
        percent: total ? Math.min(100, Math.round((e.loaded / total) * 100)) : 0,
      })
    }

    xhr.onload = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        status: xhr.status,
        statusText: xhr.statusText,
        headers: parseHeaders(xhr.getAllResponseHeaders()),
        body: xhr.responseText ?? '',
        timeMs: Math.round(performance.now() - t0),
      })
    }
    xhr.onerror = () => fail(new TypeError('网络错误(CORS 或网络不可达)'))
    xhr.ontimeout = () => fail(new Error('请求超时'))
    xhr.onabort = () => fail(new DOMException('请求已取消', 'AbortError'))

    if (opts.signal) {
      if (opts.signal.aborted) {
        fail(new DOMException('请求已取消', 'AbortError'))
        return
      }
      opts.signal.addEventListener('abort', onAbort, { once: true })
    }

    xhr.send(opts.body)
  })
}
