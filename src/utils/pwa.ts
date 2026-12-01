/**
 * PWA 注册与「新版本可用」提示。
 *
 * 更新策略(与 public/sw.js 配套):
 *  - 新 Service Worker 安装完成后默认进入 waiting,不会自动接管旧页面;
 *  - 因此旧页面不会突然引用已被删除的 hash chunk;
 *  - 页面发现 waiting 的 SW 时置 `pwaUpdateAvailable`,由 App.vue 弹出提示条;
 *  - 用户点「立即刷新」→ postMessage SKIP_WAITING → controllerchange → reload。
 *
 * 只在生产环境注册;开发环境避免缓存干扰本地调试。
 */
import { ref } from 'vue'

/** 是否有等待激活的新版本(仅本会话有效) */
export const pwaUpdateAvailable = ref(false)

let waitingWorker: ServiceWorker | null = null
let reloading = false
let lastUpdateCheck = 0
/** 两次主动检查更新的最小间隔,避免切标签页时频繁请求 sw.js */
const CHECK_INTERVAL_MS = 10 * 60 * 1000

function reloadOnce() {
  if (reloading) return
  reloading = true
  window.location.reload()
}

/** 用户确认更新:通知等待中的 SW 跳过等待,随后页面自动刷新 */
export function applyPwaUpdate() {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
    // 兜底:个别浏览器不一定触发 controllerchange,2 秒后仍未刷新则强制刷新
    window.setTimeout(reloadOnce, 2000)
    return
  }
  reloadOnce()
}

/** 标记有新版本,并记录等待中的 worker */
function markWaiting(worker: ServiceWorker | null) {
  if (!worker) return
  waitingWorker = worker
  pwaUpdateAvailable.value = true
}

export function setupPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  navigator.serviceWorker.addEventListener('controllerchange', reloadOnce)

  window.addEventListener('load', () => {
    void (async () => {
      try {
        // updateViaCache: 'none' → 每次都绕过 HTTP 缓存检查 sw.js,避免发版后长时间拿不到新版本
        const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })

        // 刷新页面后新版本可能仍处于 waiting
        if (reg.waiting && navigator.serviceWorker.controller) markWaiting(reg.waiting)

        reg.addEventListener('updatefound', () => {
          const next = reg.installing
          if (!next) return
          next.addEventListener('statechange', () => {
            // 已有页面被旧 SW 控制时才提示;首次安装不打扰用户
            if (next.state === 'installed' && navigator.serviceWorker.controller) {
              markWaiting(next)
            }
          })
        })

        // 页面重新可见时轻量检查更新(10 分钟内最多一次)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return
          const now = Date.now()
          if (now - lastUpdateCheck < CHECK_INTERVAL_MS) return
          lastUpdateCheck = now
          void reg.update().catch(() => {})
        })
      } catch (err) {
        console.warn('[pwa] service worker 注册失败:', err)
      }
    })()
  })
}
