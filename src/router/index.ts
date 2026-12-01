/**
 * 路由配置
 * 采用 import.meta.glob 懒加载所有工具视图;路由表本体由 src/config/tools.ts
 * 的注册表自动生成,新增工具无需改这里。
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { TOOLS, TOOL_MAP } from '@/config/tools'
import { CATALOG_MAP, FULLSCREEN_APPS } from '@/config/appCatalog'
import Home from '../views/Home.vue'

/** kebab-case 工具 key → PascalCase 视图文件名,如 json-viewer → JsonViewer */
function toPascal(key: string): string {
  return key.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
}

/** 一次性收集所有工具视图组件(懒加载,构建时按文件分包) */
const viewModules = import.meta.glob('../views/*.vue')

/** 生成每个工具的路由记录 */
const toolRoutes: RouteRecordRaw[] = TOOLS.map((t) => ({
  path: t.path,
  name: t.key,
  component: viewModules['../views/' + toPascal(t.key) + '.vue'],
  meta: { title: t.name, icon: t.icon, category: t.category, desc: t.desc },
}))

/**
 * 整页打开、但没有路由的桌面应用(FULLSCREEN_APPS 里 kind=app 的那几个,
 * 如 SVG 编辑器 / 画板)挂在 /app/<key> 下,桌面模式点击时以独立路径打开。
 */
const appViewModules = import.meta.glob('../views/apps/*.vue')
const appRoutes: RouteRecordRaw[] = [...FULLSCREEN_APPS]
  .filter((k) => CATALOG_MAP.has(k) && !TOOL_MAP.has(k))
  .map((key) => ({
    path: `/app/${key}`,
    name: key,
    component: appViewModules[`../views/apps/${toPascal(key)}.vue`],
    meta: { title: CATALOG_MAP.get(key)?.name ?? key },
  }))

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', name: 'home', component: Home, meta: { title: '首页' } }, ...toolRoutes, ...appRoutes],
  scrollBehavior: () => ({ top: 0 }),
})

const SITE_TITLE = 'uTools 在线工具箱'
/** chunk 自动重载标记:防止部署更新后旧标签页反复刷新 */
const CHUNK_RELOAD_KEY = 'utools_chunk_reloaded'

/** 动态标题:工具页 / 应用页不再统一显示站点名 */
router.afterEach((to) => {
  const title = typeof to.meta?.title === 'string' ? to.meta.title : ''
  document.title = title && title !== '首页' ? `${title} · ${SITE_TITLE}` : SITE_TITLE
  // 本次导航成功即清除重载标记,让下一次部署后的 chunk 失效仍能自动恢复
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY)
  } catch {
    /* 隐私模式忽略 */
  }
})

/**
 * 懒加载 chunk 在发版后失效(旧标签页仍引用旧 hash 文件)时,自动刷新一次。
 * 只处理「动态 import 失败」,其余错误交给全局 errorHandler。
 */
router.onError((err, to) => {
  const msg = String((err as Error)?.message ?? err)
  if (!/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) return
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return
    sessionStorage.setItem(CHUNK_RELOAD_KEY, '1')
  } catch {
    return
  }
  const target = to?.fullPath || window.location.pathname + window.location.search
  window.location.assign(target)
})

export default router
