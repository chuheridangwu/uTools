/**
 * pdf.js 单例加载器(PdfToolkit / PdfToImage 共用)
 *
 * 两个注意点(踩过的坑,见交接文档第 7 节):
 *  1. worker 必须用 `?worker&url` + `GlobalWorkerOptions.workerSrc`,不能自己
 *     `new Worker` + `workerPort`:后者首个 GetDocRequest 可能在 worker 就绪前发出而丢失,
 *     表现为「第一次选文件没反应,再选一次才行」。
 *  2. pdf.js 6 在 Safari 18.x 等环境需要主线程垫片,先 installPdfPolyfills() 再解析。
 *
 * 返回 Promise 并缓存,避免两个页面各自初始化一份 worker / 重复下载 chunk。
 */
let pdfjs: typeof import('pdfjs-dist') | null = null
let loading: Promise<typeof import('pdfjs-dist')> | null = null

export function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  if (pdfjs) return Promise.resolve(pdfjs)
  if (loading) return loading
  loading = (async () => {
    const [{ installPdfPolyfills }, lib] = await Promise.all([
      import('./pdfPolyfills'),
      import('pdfjs-dist'),
    ])
    installPdfPolyfills()
    try {
      // 自带垫片的 worker 入口(Safari 18.x 里官方 worker 一启动就会挂)
      const customWorkerUrl = (await import('../pdfWorker.ts?worker&url')).default
      lib.GlobalWorkerOptions.workerSrc = customWorkerUrl
    } catch (e) {
      // 极端环境(如被 CSP 拦截)退回官方 workerSrc;垫片已在主线程,假 worker 路径也能工作
      console.warn('[pdf] 自定义 worker 不可用,退回官方 worker:', e)
      const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      lib.GlobalWorkerOptions.workerSrc = workerUrl.default
    }
    pdfjs = lib
    return lib
  })()
  // 初始化失败时清掉缓存,允许用户重试
  loading.catch(() => { loading = null })
  return loading
}
