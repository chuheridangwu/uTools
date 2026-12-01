<script setup lang="ts">
/**
 * 组件级错误边界。
 *
 * Vue 没有内置的 ErrorBoundary,这里用 `onErrorCaptured` 兜住子树在渲染 /
 * 生命周期 / 事件回调里抛出的异常,展示可重试的提示,而不是让整页白屏。
 *
 * 用法:包在懒加载视图 / 浮层应用外面,并传入 `reset-key`(路由 path 或 appKey),
 * 切换页面时自动复位,避免把上一个页面的错误带到新页面。
 */
import { onErrorCaptured, ref, watch } from 'vue'
import { RefreshRight, WarningFilled } from '@element-plus/icons-vue'

const props = withDefaults(defineProps<{
  /** 出错时的标题(如应用名),留空用通用文案 */
  title?: string
  /** 紧凑模式:用于浮层窗口内部 */
  compact?: boolean
  /** 变化时自动复位,通常传 route.fullPath / appKey */
  resetKey?: string | number
}>(), {
  title: '',
  compact: false,
  resetKey: '',
})

const error = ref<Error | null>(null)
/** 重试计数:作为插槽内容的 key,强制重新挂载 */
const attempt = ref(0)

onErrorCaptured((err, _instance, info) => {
  error.value = err instanceof Error ? err : new Error(String(err))
  console.error(`[error-boundary] ${info}`, err)
  // 已就地处理,不再继续冒泡到全局 errorHandler,避免重复日志
  return false
})

watch(() => props.resetKey, () => {
  if (error.value) error.value = null
})

function retry() {
  error.value = null
  attempt.value++
}
</script>

<template>
  <div v-if="error" class="eb" :class="{ compact }" role="alert" aria-live="assertive">
    <el-icon class="eb-icon" :size="compact ? 26 : 34"><WarningFilled /></el-icon>
    <h3 class="eb-title">{{ title ? `「${title}」加载出错` : '这个页面出了点问题' }}</h3>
    <p class="eb-desc">{{ error.message || '未知错误' }}</p>
    <p class="eb-hint">可以点重试重新加载;若反复出现,请刷新页面或反馈问题。</p>
    <div class="eb-actions">
      <el-button type="primary" size="small" @click="retry">
        <el-icon class="eb-btn-icon"><RefreshRight /></el-icon>
        重试
      </el-button>
      <slot name="actions" :error="error" />
    </div>
  </div>
  <!-- 用 div + key 包一层,重试时强制子树重新挂载 -->
  <div v-else :key="attempt"><slot /></div>
</template>

<style scoped>
.eb {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 220px;
  padding: 32px 24px;
  text-align: center;
  color: var(--el-text-color-primary);
}
.eb.compact { min-height: 180px; padding: 24px 18px; }
.eb-icon { color: #f59e0b; }
.eb-title { margin: 2px 0 0; font-size: 15px; font-weight: 600; }
.eb.compact .eb-title { font-size: 14px; }
.eb-desc {
  max-width: 520px;
  margin: 0;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
  color: var(--el-color-danger);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  word-break: break-word;
}
.eb-hint {
  max-width: 460px;
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.eb-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  margin-top: 4px;
}
.eb-btn-icon { margin-right: 4px; }
</style>
