<script setup lang="ts">
/**
 * App 根组件 —— 布局骨架
 * 结构:左侧边栏(可收起) + 顶部栏 + 主内容区 + 底部状态栏
 * 命令面板(Ctrl/⌘ + K)在此统一挂载。
 */
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Menu, Moon, Sunny, Search, HomeFilled, Monitor, ArrowLeft, Close } from '@element-plus/icons-vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { useAppStore } from '@/stores/app'
import { useDesktopStore } from '@/stores/desktop'
import { useSyncStore } from '@/stores/sync'
import { TOOL_MAP, TOOLS } from '@/config/tools'
import { STORAGE_ERROR_EVENT } from '@/utils/common'
import { pwaUpdateAvailable, applyPwaUpdate } from '@/utils/pwa'
import DesktopHome from '@/components/desktop/DesktopHome.vue'
import AppErrorBoundary from '@/components/AppErrorBoundary.vue'

/** 工具总数(供状态栏展示) */
const TOOLS_COUNT = TOOLS.length

const appStore = useAppStore()
const desktop = useDesktopStore()
const sync = useSyncStore()
const route = useRoute()
const router = useRouter()

/** 当前路由对应的工具元信息(首页时为 undefined) */
const currentTool = computed(() => TOOL_MAP.get(String(route.name ?? '')))

/**
 * 桌面模式下的「整页二级页」:路由命中真实路径(/json-viewer、/app/svg-editor 等)
 * 时以独立页面渲染(对齐找Tab 的 /json-format),脱离桌面视图;浏览器返回即回原页面。
 */
const isDesktopPage = computed(() =>
  desktop.mode === 'desktop' && route.name !== 'home' && route.matched.length > 0,
)

/** 返回按钮:有历史来路就 history.back(能回到商店等来源页),直达深链接则回桌面 */
function goBack() {
  const st = window.history.state as { back?: string } | null
  if (st?.back) router.back()
  else router.push('/')
}

/** 侧边栏收起状态(纯 UI,不持久化) */
const collapsed = ref(false)

/**
 * 窄屏(≤768px)时侧边栏改为抽屉:
 * 顶部菜单按钮打开,点击遮罩 / 切换路由后自动关闭。
 */
const MOBILE_BREAKPOINT = 768
const isMobile = ref(window.innerWidth <= MOBILE_BREAKPOINT)
const mobileSidebar = ref(false)
function onResize() {
  isMobile.value = window.innerWidth <= MOBILE_BREAKPOINT
  if (!isMobile.value) mobileSidebar.value = false
}
function toggleSidebar() {
  if (isMobile.value) {
    mobileSidebar.value = !mobileSidebar.value
    // 抽屉里必须展示完整导航,不受桌面端「收起」状态影响
    if (mobileSidebar.value) collapsed.value = false
    return
  }
  collapsed.value = !collapsed.value
}
watch(() => route.fullPath, () => { mobileSidebar.value = false })

/** PWA 新版本提示:本次会话选择「稍后」后不再打扰 */
const pwaDismissed = ref(false)

/** 命令面板显隐 */
const paletteVisible = ref(false)

/** 全局快捷键:Ctrl/⌘ + K 打开命令面板 */
function onKeydown(e: KeyboardEvent) {
  // 桌面模式下 Ctrl/⌘+K 由 DesktopHome 接管(聚焦桌面搜索框)
  if (desktop.mode === 'desktop') return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteVisible.value = true
  }
}

/** 本地存储写入失败提示(30 秒内只提示一次,避免连续写入刷屏) */
let lastStorageWarn = 0
function onStorageError() {
  const now = Date.now()
  if (now - lastStorageWarn < 30000) return
  lastStorageWarn = now
  ElMessage.warning('本地存储空间已满,最近的改动可能没有保存。请到「设置 → 本地数据」清理或先导出备份。')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
  window.addEventListener(STORAGE_ERROR_EVENT, onStorageError)
  // 首次进入时与用户偏好同步 <html>.dark 类名(Element Plus 暗色变量依赖)
  document.documentElement.classList.toggle('dark', appStore.dark)
  // 云同步会话恢复(未配置 Supabase 时内部直接降级为纯本地)
  void sync.init()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
  window.removeEventListener(STORAGE_ERROR_EVENT, onStorageError)
})
</script>

<template>
  <!-- 语言包:按需引入后不再 app.use(ElementPlus),由 ConfigProvider 提供中文 -->
  <el-config-provider :locale="zhCn">
    <!-- 桌面模式:整页二级页(独立路径,对齐找Tab /json-format) -->
    <div v-if="isDesktopPage" class="dt-page">
      <button class="dt-back" title="返回" @click="goBack">
        <el-icon :size="18"><ArrowLeft /></el-icon>
      </button>
      <!-- 单个工具页崩溃时只替换内容区,保留返回按钮 -->
      <AppErrorBoundary :reset-key="route.fullPath">
        <router-view />
      </AppErrorBoundary>
    </div>

    <!-- 桌面模式:全屏桌面导航(找Tab 式) -->
    <DesktopHome v-else-if="desktop.mode === 'desktop'" />

    <!-- 经典模式:侧边栏 + 卡片 -->
    <el-container v-else class="app-shell">
    <!-- 窄屏抽屉遮罩 -->
    <div v-if="isMobile && mobileSidebar" class="sidebar-backdrop" @click="mobileSidebar = false" />
    <!-- 左侧导航 -->
    <Sidebar :collapsed="collapsed" :class="{ 'mobile-open': mobileSidebar }" />

    <el-container direction="vertical" class="app-main-wrap">
      <!-- 顶部栏 -->
      <header class="app-header">
        <el-tooltip content="切换侧边栏 (F10)" placement="bottom">
          <el-button text circle @click="toggleSidebar">
            <el-icon :size="17"><Menu /></el-icon>
          </el-button>
        </el-tooltip>

        <!-- 面包屑 -->
        <el-breadcrumb separator="/" class="crumb">
          <el-breadcrumb-item :to="{ path: '/' }">uTools</el-breadcrumb-item>
          <el-breadcrumb-item v-if="currentTool">
            <span class="crm-cat">{{ currentTool.name }}</span>
          </el-breadcrumb-item>
        </el-breadcrumb>

        <div class="spacing" />

        <!-- 搜索(只读输入框,点击唤起命令面板) -->
        <div class="search-fake" @click="paletteVisible = true">
          <el-icon><Search /></el-icon>
          <span>搜索工具...</span>
          <kbd class="kbd">Ctrl K</kbd>
        </div>

        <!-- 首页 -->
        <el-tooltip content="首页" placement="bottom">
          <el-button text circle @click="router.push('/')">
            <el-icon :size="17"><HomeFilled /></el-icon>
          </el-button>
        </el-tooltip>

        <!-- 明暗切换 -->
        <el-tooltip content="明暗主题" placement="bottom">
          <el-button text circle @click="appStore.toggleDark()">
            <el-icon :size="17"><Moon v-if="!appStore.dark" /><Sunny v-else /></el-icon>
          </el-button>
        </el-tooltip>

        <!-- 桌面模式 -->
        <el-tooltip content="切换到桌面模式" placement="bottom">
          <el-button text circle @click="desktop.setMode('desktop')">
            <el-icon :size="17"><Monitor /></el-icon>
          </el-button>
        </el-tooltip>
      </header>

      <!-- 主内容 -->
      <main class="app-content">
        <AppErrorBoundary :reset-key="route.fullPath">
          <router-view v-slot="{ Component }">
            <transition name="fade" mode="out-in">
              <component :is="Component" />
            </transition>
          </router-view>
        </AppErrorBoundary>
      </main>

      <!-- 底部状态栏 -->
      <footer class="app-footer">
        <span>uTools 在线工具站 · {{  TOOLS_COUNT }} 个工具</span>
        <span class="muted">快捷键:Ctrl/⌘ + K</span>
      </footer>
    </el-container>

    <!-- 命令面板 -->
    <CommandPalette v-model="paletteVisible" />
  </el-container>

    <!-- PWA 新版本提示:只在生产环境且检测到 waiting SW 时出现 -->
    <transition name="pwa">
      <div v-if="pwaUpdateAvailable && !pwaDismissed" class="pwa-update" role="status">
        <span class="pwa-dot" />
        <div class="pwa-text">
          <strong>发现新版本</strong>
          <span>刷新后即可使用最新功能</span>
        </div>
        <button class="pwa-btn" type="button" @click="applyPwaUpdate">立即刷新</button>
        <button class="pwa-close" type="button" title="稍后再说" @click="pwaDismissed = true">
          <el-icon :size="14"><Close /></el-icon>
        </button>
      </div>
    </transition>
  </el-config-provider>
</template>

<script lang="ts">
export default { name: 'AppShell' }
</script>

<style scoped>
.app-shell {
  height: 100%;
}

/* 桌面模式整页二级页:吃满视口滚动,左上角浮动返回(样式对齐商店页 zt-back) */
.dt-page {
  height: 100%;
  overflow-y: auto;
  background: var(--el-bg-color-page, #f5f7fa);
}
.dt-back {
  position: fixed;
  top: 14px;
  left: 16px;
  z-index: 100;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 1px solid var(--card-border);
  border-radius: 10px;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  cursor: pointer;
  box-shadow: 0 2px 10px rgb(0 0 0 / 8%);
}
.dt-back:hover {
  color: var(--brand, #409eff);
}
html.dark .dt-page {
  background: var(--el-bg-color-page);
}

/* 移动端:工具页改由 body 滚动(见 styles/index.css 说明) */
@media (max-width: 768px) {
  .dt-page {
    height: auto;
    min-height: 100vh;
    overflow: visible;
  }
}

.app-main-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
}

.app-header {
  height: 52px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--card-border);
  flex: none;
}

.crm-cat {
  color: var(--el-text-color-primary);
}

/* 假搜索框:纯样式触发命令面板 */
.search-fake {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 260px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--card-border);
  border-radius: 8px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  cursor: pointer;
  background: var(--el-fill-color-light);
  transition: border-color 0.2s;
}
.search-fake:hover {
  border-color: var(--brand);
}
.kbd {
  margin-left: auto;
  padding: 1px 6px;
  border: 1px solid var(--card-border);
  border-radius: 4px;
  font-size: 11px;
  background: var(--el-fill-color);
}

.app-content {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
}

.app-footer {
  height: 30px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  border-top: 1px solid var(--card-border);
  background: var(--el-bg-color);
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* PWA 更新提示:右下角浮动,不遮挡 Dock / 内容;窄屏时贴底通栏 */
.pwa-update {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 4000;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 24px);
  padding: 11px 12px;
  border: 1px solid var(--card-border);
  border-radius: 14px;
  background: var(--el-bg-color);
  box-shadow: 0 12px 40px rgb(0 0 0 / 20%);
  font-size: 12px;
  color: var(--el-text-color-primary);
}
.pwa-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 4px rgb(34 197 94 / 18%);
}
.pwa-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.pwa-text strong { font-size: 13px; }
.pwa-text span { color: var(--el-text-color-secondary); font-size: 11px; }
.pwa-btn {
  flex: none;
  margin-left: 4px;
  padding: 7px 13px;
  border: none;
  border-radius: 9px;
  background: var(--brand, #6366f1);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.pwa-btn:hover { filter: brightness(1.08); }
.pwa-close {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
.pwa-close:hover { background: var(--el-fill-color-light); color: var(--el-text-color-primary); }
.pwa-enter-active, .pwa-leave-active { transition: opacity 0.2s, transform 0.2s; }
.pwa-enter-from, .pwa-leave-to { opacity: 0; transform: translateY(10px); }

/* 经典模式窄屏:侧边栏变抽屉,菜单按钮负责开合 */
.sidebar-backdrop {
  position: fixed;
  inset: 0;
  z-index: 119;
  background: rgb(0 0 0 / 42%);
  backdrop-filter: blur(2px);
}
@media (max-width: 768px) {
  .search-fake { display: none; }
  .app-header { gap: 6px; padding: 0 10px; }
  .app-footer { padding: 0 10px; }
  .app-footer span:last-child { display: none; }
  .app-shell :deep(.sidebar) {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 120;
    width: min(264px, 84vw);
    height: auto;
    transform: translateX(-100%);
    transition: transform 0.22s ease;
    box-shadow: 0 0 40px rgb(0 0 0 / 28%);
  }
  .app-shell :deep(.sidebar.collapsed) { width: min(264px, 84vw); }
  .app-shell :deep(.sidebar.mobile-open) { transform: none; }
  /* 浮动返回按钮会压住工具页标题,窄屏时给它留出高度 */
  .dt-page { padding-top: 52px; }
  .pwa-update {
    left: 12px;
    right: 12px;
    bottom: 76px; /* 让开桌面模式底部的 Dock */
    justify-content: center;
  }
}
@media (max-width: 520px) {
  .crumb { display: none; }
  .pwa-text span { display: none; }
}
</style>
