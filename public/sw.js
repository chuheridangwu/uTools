/* eslint-disable no-restricted-globals */
/**
 * uTools 离线缓存(手写,零依赖)
 * 策略:
 *  - 导航请求:网络优先,失败回退缓存的 index.html(发版后能拿到新入口)
 *  - /assets/ 下的带 hash 静态资源:缓存优先(内容不变,可长期复用)
 *  - 其他同源请求:不拦截(避免误缓存 API / 用户数据)
 * 更新:构建时由 vite.config.ts 把 __BUILD_ID__ 替换为本次构建 id,
 *      新 SW 安装后默认等待,所有旧标签页关闭后由 activate 清理旧缓存;
 *      不会无条件 skipWaiting(避免旧页面引用已被删除的旧 hash chunk),
 *      仅当用户点击页面提示的「立即刷新」后,才通过 postMessage 跳过等待。
 */
const VERSION = 'utools-__BUILD_ID__'
const SHELL_CACHE = `${VERSION}-shell`
const ASSET_CACHE = `${VERSION}-assets`

const SHELL = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch((err) => console.warn('[sw] 预缓存失败:', err)),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('utools-') && key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  // 页面提示「发现新版本」后,用户点击立即刷新会发来该消息:
  // 激活新 SW → 页面 controllerchange → reload。只在用户确认后执行,避免旧页面引用旧 chunk。
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // 入口导航:网络优先,离线时回退缓存入口
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            void caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy))
          }
          return res
        })
        .catch(() => caches.match('/index.html').then((hit) => hit || Response.error())),
    )
    return
  }

  // 带 hash 的构建产物:缓存优先
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              void caches.open(ASSET_CACHE).then((cache) => cache.put(req, copy))
            }
            return res
          }),
      ),
    )
  }
})
