<script setup lang="ts">
/**
 * 长任务进度浮层:固定右下角,不遮挡操作。
 * 与 `src/utils/taskProgress.ts` 的 useTaskProgress 配合:
 *   <TaskProgress v-bind="task.state" />
 */
withDefaults(
  defineProps<{
    visible?: boolean
    percent?: number
    label?: string
    detail?: string
    indeterminate?: boolean
  }>(),
  { visible: false, percent: 0, label: '处理中…', detail: '', indeterminate: false },
)
</script>

<template>
  <transition name="task-fade">
    <div v-if="visible" class="task-progress" role="status" aria-live="polite">
      <div class="tp-head">
        <span class="tp-label">{{ label }}</span>
        <span class="tp-pct">{{ indeterminate ? '' : `${Math.round(percent)}%` }}</span>
      </div>
      <el-progress
        :percentage="Math.round(percent)"
        :indeterminate="indeterminate"
        :show-text="false"
        :stroke-width="7"
      />
      <div v-if="detail" class="tp-detail" :title="detail">{{ detail }}</div>
    </div>
  </transition>
</template>

<style scoped>
.task-progress {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 2200;
  width: min(304px, calc(100vw - 36px));
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color-overlay, #fff);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
}
.tp-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 12px;
}
.tp-label {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.tp-pct {
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.tp-detail {
  margin-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.task-fade-enter-active,
.task-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.task-fade-enter-from,
.task-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
</style>
