/**
 * 长任务进度(可复用)
 *
 * 文件处理类功能(批量转图、PDF 逐页重采样、GIF 编码、ZIP 打包等)在
 * 主线程里可能要跑几秒到几十秒。这里统一状态形状,配合
 * `src/components/TaskProgress.vue` 右下角浮层显示:
 *  - begin():显示,可先给不确定进度(解析 / 单次编码)
 *  - update(done, total, detail):按条目数推进百分比
 *  - setDetail():只换文字
 *  - finish():隐藏
 */
import { reactive } from 'vue'

export interface TaskProgressState {
  visible: boolean
  /** 0-100 */
  percent: number
  label: string
  detail: string
  /** true 时显示不确定进度条(总数未知) */
  indeterminate: boolean
}

export function useTaskProgress(defaultLabel = '处理中…') {
  const state = reactive<TaskProgressState>({
    visible: false,
    percent: 0,
    label: defaultLabel,
    detail: '',
    indeterminate: false,
  })

  function begin(label = defaultLabel, indeterminate = false) {
    state.label = label
    state.percent = 0
    state.detail = ''
    state.indeterminate = indeterminate
    state.visible = true
  }

  /** 按「已完成 / 总数」推进;total ≤ 0 时退化为不确定进度 */
  function update(done: number, total: number, detail?: string) {
    if (total > 0) {
      state.indeterminate = false
      state.percent = Math.max(0, Math.min(100, Math.round((done / total) * 100)))
    } else {
      state.indeterminate = true
      state.percent = 0
    }
    if (detail !== undefined) state.detail = detail
  }

  function setDetail(detail: string) {
    state.detail = detail
  }

  function finish() {
    state.visible = false
  }

  return { state, begin, update, setDetail, finish }
}
