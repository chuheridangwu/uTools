/**
 * 通用工具函数:复制 / 下载 / 存储 / 格式化
 * 所有页面共用,避免重复实现。
 */

/** 复制文本到剪贴板,失败时回退到隐藏 textarea 方案(兼容 http 环境) */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

/**
 * 读取剪贴板文本。
 *  - HTTPS / localhost(安全上下文):用 `navigator.clipboard.readText()`,需用户手势触发;
 *  - 普通 HTTP(如局域网 http://192.168.x.x):浏览器不暴露 Clipboard API,返回 null,
 *    调用方应提示用户「长按输入框 → 粘贴」。
 * 返回 null 表示「读不到」(无权限 / 非安全上下文 / 用户拒绝),空字符串表示剪贴板为空。
 */
export async function readClipboardText(): Promise<string | null> {
  try {
    if (navigator.clipboard?.readText) {
      return (await navigator.clipboard.readText()) ?? ''
    }
  } catch {
    /* 权限被拒或浏览器限制,继续尝试旧接口 */
  }
  // 旧接口:部分浏览器(尤其桌面 Safari)在用户手势内仍允许
  try {
    const ta = document.createElement('textarea')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    const ok = document.execCommand('paste')
    const value = ta.value
    document.body.removeChild(ta)
    return ok ? value : null
  } catch {
    return null
  }
}

/** 通过 Blob + a[download] 保存文件(浏览器本地导出统一入口;也支持直接传普通文本) */
export function downloadBlob(blob: Blob | string, filename: string): void {
  const target = typeof blob === 'string' ? new Blob([blob], { type: 'text/plain;charset=utf-8' }) : blob
  const url = URL.createObjectURL(target)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  // 释放对象 URL,避免内存泄漏
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 按文本内容保存为文件 */
export function downloadText(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename)
}

/** localStorage 写入失败(配额满 / 隐私模式)时派发的事件,由 App.vue 统一提示 */
export const STORAGE_ERROR_EVENT = 'utools:storage-error'

/** 本地存储封装:JSON 序列化 + 异常兜底(Key 前缀 utools_ 集中管理) */
export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem('utools_' + key)
      if (raw === null) return fallback
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  },
  set(key: string, value: unknown): void {
    try {
      localStorage.setItem('utools_' + key, JSON.stringify(value))
      // 通知云同步引擎该键已变更(sync store 按声明表过滤入队)
      window.dispatchEvent(new CustomEvent('utools:ls-mutated', { detail: 'utools_' + key }))
    } catch (e) {
      // 存储已满 / 隐私模式 / 被浏览器拒绝:不能静默丢数据,交给界面提示
      console.warn('[storage] 写入失败:', key, e)
      try {
        window.dispatchEvent(new CustomEvent(STORAGE_ERROR_EVENT, { detail: key }))
      } catch {
        /* ignore */
      }
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem('utools_' + key)
    } catch {
      /* ignore */
    }
  },
}

/** 文件大小格式化:自动选取 B/KB/MB/GB */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes)) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** formatSize 的别名(部分视图以 formatBytes 命名调用) */
export const formatBytes = formatSize

/** 从 File 对象取出纯文件名(不含扩展名),用于拼装导出文件名 */
export function baseName(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(0, i) : name
}

/** 数字补零 */
export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 把任意坐标/文本安全的数字字符串转为数字,失败返回 null */
export function toNumber(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
