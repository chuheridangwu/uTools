<script setup lang="ts">
/**
 * 桌面模式的应用窗口:毛玻璃全屏浮层,顶部标题栏 + 关闭按钮,
 * 内容按 appKey 懒加载:
 *  - kind=tool → 站内工具视图(import.meta.glob 与 router 同源)
 *  - kind=app  → 统一应用目录(CATALOG_MAP)注册的组件
 */
import { computed, defineAsyncComponent, nextTick, ref, watch, type Component } from 'vue'
import { Close, FullScreen, ScaleToOriginal } from '@element-plus/icons-vue'
import { useDesktopStore } from '@/stores/desktop'
import { CATALOG_MAP } from '@/config/appCatalog'
import { TOOL_MAP } from '@/config/tools'
import { storage } from '@/utils/common'
import AppErrorBoundary from '@/components/AppErrorBoundary.vue'

const props = defineProps<{ visible: boolean; appKey: string }>()
const emit = defineEmits<{ close: [] }>()

const desktop = useDesktopStore()
const item = computed(() => desktop.items.find((i) => i.key === props.appKey))

const kind = computed(() => item.value?.kind ?? (CATALOG_MAP.get(props.appKey)?.kind ?? 'tool'))
const title = computed(() => item.value?.name ?? TOOL_MAP.get(props.appKey)?.name ?? CATALOG_MAP.get(props.appKey)?.name ?? '')

const viewModules = import.meta.glob('../../views/*.vue')

/* 异步组件缓存:按 key 建一次 defineAsyncComponent */
const cache = new Map<string, Component>()
const resolved = computed<Component | null>(() => {
  if (!props.visible || !props.appKey) return null
  const ck = kind.value + ':' + props.appKey
  if (!cache.has(ck)) {
    if (kind.value === 'app') {
      const meta = CATALOG_MAP.get(props.appKey)
      if (!meta) return null
      cache.set(ck, defineAsyncComponent(meta.comp as () => Promise<Component>))
    } else {
      const pascal = props.appKey.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
      const loader = viewModules[`../../views/${pascal}.vue`]
      if (!loader) return null
      cache.set(ck, defineAsyncComponent(loader as () => Promise<Component>))
    }
  }
  return cache.get(ck) ?? null
})

/* 切换 key 时短暂显示加载态 */
const loading = ref(false)

/**
 * 最大化状态按应用记忆(仅本机):
 * 双击标题栏 / 点击绿灯或右上角按钮切换,下次打开同一应用恢复上次状态。
 */
const maxMap = storage.get<Record<string, boolean>>('win-max', {})
const maximized = ref(false)

function toggleMax() {
  if (!props.appKey) return
  const next = !maximized.value
  maximized.value = next
  if (next) maxMap[props.appKey] = true
  else delete maxMap[props.appKey]
  storage.set('win-max', { ...maxMap })
}

function onBarDblClick(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('button, .win-dot')) return
  toggleMax()
}

const winBody = ref<HTMLElement>()

watch(() => [props.visible, props.appKey] as const, async ([v, key]) => {
  if (!v) return
  maximized.value = !!maxMap[key]
  loading.value = true
  // 切换应用时把内容滚动位置归零,避免停在上一页的底部
  await nextTick()
  if (winBody.value) winBody.value.scrollTop = 0
  await new Promise((r) => setTimeout(r, 120))
  loading.value = false
}, { immediate: true })
</script>

<template>
  <teleport to="body">
    <transition name="win">
      <div v-if="visible" class="win-overlay" :class="{ max: maximized }" @click.self="emit('close')">
        <div class="win glass-win" :class="{ max: maximized }">
          <div class="win-bar" @dblclick="onBarDblClick">
            <span class="win-dot red" title="关闭" @click="emit('close')" />
            <span class="win-dot yellow" aria-hidden="true" />
            <span
              class="win-dot green"
              :title="maximized ? '还原窗口' : '最大化窗口'"
              @click="toggleMax"
            />
            <span class="win-title">{{ title }}</span>
            <el-button
              text
              circle
              size="small"
              :title="maximized ? '还原窗口' : '最大化窗口'"
              @click="toggleMax"
            >
              <el-icon>
                <ScaleToOriginal v-if="maximized" />
                <FullScreen v-else />
              </el-icon>
            </el-button>
            <el-button text circle size="small" title="关闭" @click="emit('close')">
              <el-icon><Close /></el-icon>
            </el-button>
          </div>
          <div ref="winBody" class="win-body">
            <div v-if="loading" class="win-loading">加载中…</div>
            <!-- 应用崩溃时只替换窗口内容,标题栏与关闭按钮仍可用 -->
            <AppErrorBoundary v-else-if="resolved" :title="title" compact :reset-key="appKey">
              <component :is="resolved" />
              <template #actions>
                <el-button size="small" @click="emit('close')">关闭窗口</el-button>
              </template>
            </AppErrorBoundary>
            <div v-else class="win-loading">应用不存在</div>
          </div>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<style scoped>
.win-overlay {
  position: fixed;
  inset: 0;
  z-index: 1500;
  background: rgb(0 0 0 / 45%);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4vh 4vw;
}
.win-overlay.max { padding: 0; }
.win {
  width: 100%;
  max-width: 1100px;
  height: 100%;
  max-height: 88vh;
  border-radius: 18px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  box-shadow: 0 24px 80px rgb(0 0 0 / 40%);
}
/* 最大化:铺满视口,去掉圆角与边距 */
.win.max {
  max-width: none;
  max-height: none;
  border-radius: 0;
}
.glass-win {
  border: 1px solid var(--card-border);
}
.win.max.glass-win { border: none; }
.win-bar {
  height: 42px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  border-bottom: 1px solid var(--card-border);
  background: var(--el-bg-color);
  user-select: none;
}
.win-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
}
.win-dot.red { background: #ff5f57; cursor: pointer; }
.win-dot.yellow { background: #febc2e; }
.win-dot.green { background: #28c840; cursor: pointer; }
.win-title {
  margin-left: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.win-title + .el-button {
  margin-left: auto;
}
.win-body {
  flex: 1;
  overflow: auto;
  padding: 16px 18px;
  min-height: 0;
  overscroll-behavior: contain;
}
.win-loading {
  display: grid;
  place-items: center;
  height: 100%;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

/* 窄屏:窗口直接全屏,省掉遮罩留白,内容区缩小内边距 */
@media (max-width: 640px) {
  .win-overlay { padding: 0; }
  .win {
    max-width: none;
    max-height: none;
    border-radius: 0;
  }
  .win.glass-win { border: none; }
  .win-bar { gap: 6px; padding: 0 10px; }
  .win-body { padding: 12px; }
  .win-dot.yellow { display: none; }
}

.win-enter-active,
.win-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.win-enter-from,
.win-leave-to {
  opacity: 0;
  transform: scale(0.97);
}
</style>
