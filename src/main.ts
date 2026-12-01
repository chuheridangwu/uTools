import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './styles/index.css'
import './styles/desktop-pages.css'
import App from './App.vue'
import router from './router'

const app = createApp(App)

/**
 * 全局兜底:组件内未捕获的渲染 / 生命周期错误至少留痕,避免整页白屏后无从排查。
 * 业务错误仍应在各自组件内 try/catch 并给用户提示。
 */
app.config.errorHandler = (err, _instance, info) => {
  console.error(`[vue] ${info}`, err)
}

window.addEventListener('unhandledrejection', (e) => {
  console.error('[promise] unhandled rejection', e.reason)
})

app.use(createPinia())
app.use(router)
// Element Plus 已改为按需引入(见 vite.config.ts),语言包由 App.vue 的 el-config-provider 提供

app.mount('#app')

/**
 * PWA:仅生产环境注册 Service Worker。
 * 开发环境不注册,避免本地调试被缓存干扰;更新策略为「下一次访问生效」(见 public/sw.js)。
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[pwa] service worker 注册失败:', err)
    })
  })
}
