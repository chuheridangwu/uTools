<script setup lang="ts">
/**
 * 视频工具箱
 *
 *  - 格式转码:任意常见视频 → MP4(H.264/AAC),支持「快速转封装」与「重新编码」
 *  - 片段拼接:多段视频合成一个,可自动统一分辨率/帧率,无音轨片段补静音
 *  - 格式对比:体积 / 清晰度 / 兼容性速查,转码时同步给出预估体积
 *
 * 解码核心:ffmpeg.wasm(@ffmpeg/ffmpeg + @ffmpeg/core)。
 *  - 核心约 31MB,首次使用才下载,之后写入 Cache Storage,可离线复用;
 *  - 单线程版本,不需要 COOP/COEP(不启用 SharedArrayBuffer);
 *  - 纯本地处理,文件不上传;大文件(>500MB)在浏览器里很可能内存不足。
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowDown, ArrowUp, Connection, Delete, Download, FolderOpened, VideoCamera, VideoPlay } from '@element-plus/icons-vue'
import ToolPage from '@/components/ToolPage.vue'
import TaskProgress from '@/components/TaskProgress.vue'
import { baseName, downloadBlob, formatSize } from '@/utils/common'
import { useTaskProgress } from '@/utils/taskProgress'
import {
  HelperAuthError,
  cancelLocalJob,
  clearHelperToken,
  createLocalJob,
  detectLocalEngine,
  fetchLocalResult,
  getHelperToken,
  pingLocalEngine,
  revealLocalFile,
  runLocalJob,
  setHelperToken,
  uploadLocalInput,
  uploadLocalInputs,
  waitForLocalJob,
} from '@/utils/localVideoEngine'
import type { LocalEngineHealth, LocalJob } from '@/utils/localVideoEngine'

type FFmpegInstance = import('@ffmpeg/ffmpeg').FFmpeg

/* ====================================================================== *
 * 通用状态
 * ====================================================================== */
type TabKey = 'transcode' | 'concat' | 'guide'
const activeTab = ref<TabKey>('transcode')

const task = useTaskProgress('视频处理中')
const busy = ref(false)
const busyKind = ref<'transcode' | 'concat' | ''>('')
const progress = ref(0)
const stage = ref('')
const errorMsg = ref('')
let cancelRequested = false

const outputUrl = ref('')
const outputBlob = ref<Blob | null>(null)
const outputName = ref('')
const outputPath = ref('')
const outputSize = ref(0)

/* 本地引擎（A 方案） */
type LocalEngineState = 'checking' | 'ready' | 'need-token' | 'offline'
const localEngine = ref<LocalEngineState>('checking')
const localHealth = ref<LocalEngineHealth | null>(null)
const helperDialog = ref(false)
const helperToken = ref('')
const helperTesting = ref(false)
const activeJobId = ref('')
let localAbort: AbortController | null = null

const useLocalEngine = computed(() => localEngine.value === 'ready')

function resetOutput() {
  if (outputUrl.value) URL.revokeObjectURL(outputUrl.value)
  outputUrl.value = ''
  outputBlob.value = null
  outputName.value = ''
  outputPath.value = ''
  outputSize.value = 0
}

function setOutput(blob: Blob, name: string) {
  resetOutput()
  outputBlob.value = blob
  outputName.value = name
  outputUrl.value = URL.createObjectURL(blob)
}

function saveOutput() {
  if (outputBlob.value && outputName.value) downloadBlob(outputBlob.value, outputName.value)
  else if (outputPath.value) void openOutputFolder()
}

async function openOutputFolder() {
  if (!outputPath.value) return
  try {
    await revealLocalFile(outputPath.value)
  } catch (err) {
    ElMessage.error((err as Error).message || '无法打开输出目录')
  }
}

/* ------------------------------------------------------------------ *
 * 本地引擎连接状态
 * ------------------------------------------------------------------ */
async function checkLocalEngine(notify = false) {
  localEngine.value = 'checking'
  const health = await detectLocalEngine()
  localHealth.value = health
  if (!health) {
    localEngine.value = 'offline'
    if (notify) ElMessage.warning('未检测到本地引擎，请先运行 npm run helper')
    return
  }
  if (!health.ffmpeg || !health.ffprobe) {
    localEngine.value = 'offline'
    if (notify) ElMessage.warning('本地引擎缺少 ffmpeg / ffprobe，请检查安装')
    return
  }
  if (!getHelperToken()) {
    localEngine.value = 'need-token'
    return
  }
  const ok = await pingLocalEngine()
  localEngine.value = ok ? 'ready' : 'need-token'
}

function openHelperDialog() {
  helperToken.value = getHelperToken()
  helperDialog.value = true
}

async function connectHelper() {
  helperTesting.value = true
  try {
    setHelperToken(helperToken.value)
    const health = await detectLocalEngine()
    localHealth.value = health
    if (!health) {
      localEngine.value = 'offline'
      ElMessage.error('没有检测到本地引擎，请先运行 npm run helper')
      return
    }
    const ok = await pingLocalEngine()
    if (ok) {
      localEngine.value = 'ready'
      helperDialog.value = false
      ElMessage.success('本地引擎已连接')
    } else {
      localEngine.value = 'need-token'
      ElMessage.error('令牌不正确，请查看助手启动时打印的令牌')
    }
  } finally {
    helperTesting.value = false
  }
}

function disconnectHelper() {
  clearHelperToken()
  helperToken.value = ''
  localEngine.value = 'need-token'
  ElMessage.info('已断开本地引擎，将使用浏览器内解码')
}

function handleLocalError(err: unknown) {
  if (cancelRequested) return
  if (err instanceof HelperAuthError) {
    localEngine.value = 'need-token'
    helperToken.value = getHelperToken()
    helperDialog.value = true
    errorMsg.value = '本地引擎需要配对令牌'
  } else {
    errorMsg.value = (err as Error)?.message || '本地处理失败'
  }
  if (errorMsg.value) ElMessage.error(errorMsg.value)
}

/** 本地任务完成后：小文件取回预览，大文件只给路径，避免把 2GB 读进浏览器 */
async function applyLocalResult(job: LocalJob) {
  const result = job.result
  if (!result) throw new Error('本地引擎没有返回结果')
  progress.value = 100
  outputName.value = result.name
  outputPath.value = result.path
  outputSize.value = result.size
  if (result.size <= 150 * 1024 * 1024) {
    const blob = await fetchLocalResult(job.id)
    outputBlob.value = blob
    if (outputUrl.value) URL.revokeObjectURL(outputUrl.value)
    outputUrl.value = URL.createObjectURL(blob)
  }
  if (job.kind === 'transcode' && job.probe) {
    sourceMeta.value = {
      duration: job.probe.duration || sourceMeta.value?.duration || 0,
      width: job.probe.width || sourceMeta.value?.width || 0,
      height: job.probe.height || sourceMeta.value?.height || 0,
    }
    sourceInfo.value = [
      job.probe.videoCodec || '未知编码',
      job.probe.width && job.probe.height ? `${job.probe.width}×${job.probe.height}` : '',
      job.probe.fps ? `${job.probe.fps.toFixed(2)} fps` : '',
      job.probe.hasAudio ? `音频 ${job.probe.audioCodec || '未知'}` : '无音轨',
    ]
      .filter(Boolean)
      .join(' · ')
  }
}

/* ====================================================================== *
 * ffmpeg.wasm 核心:懒加载 + CDN + Cache Storage
 * ====================================================================== */
const CORE_VERSION = '0.12.10'
const CORE_BASES = [
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
]
const CORE_CACHE = 'utools-ffmpeg-core-v1'
const CORE_APPROX = 31 * 1024 * 1024

const ffmpegRef = shallowRef<FFmpegInstance | null>(null)
let ffmpegPromise: Promise<FFmpegInstance> | null = null
const coreState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const coreDetail = ref('')
const logTail = ref('')

/** 从 Cache Storage 取已经下载过的核心 */
async function cacheGet(url: string): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null
    const cache = await caches.open(CORE_CACHE)
    const hit = await cache.match(url)
    return hit ? await hit.blob() : null
  } catch {
    return null
  }
}

async function cachePut(url: string, blob: Blob) {
  try {
    if (typeof caches === 'undefined') return
    const cache = await caches.open(CORE_CACHE)
    await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } }))
  } catch {
    /* 隐私模式 / 配额不足时忽略,下次重新下载 */
  }
}

/** 带进度下载一个核心文件 */
async function fetchBlob(
  url: string,
  type: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<Blob> {
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length') ?? 0)
  if (!res.body) {
    const blob = await res.blob()
    onProgress(blob.size, blob.size)
    return blob
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      loaded += value.length
      onProgress(loaded, total)
    }
  }
  return new Blob(chunks as unknown as BlobPart[], { type })
}

/** 依次尝试 CDN,成功返回 Blob URL;已缓存则直接复用 */
async function loadCoreAsset(
  file: 'ffmpeg-core.js' | 'ffmpeg-core.wasm',
  type: string,
  onProgress: (loaded: number, total: number) => void,
): Promise<string> {
  let lastError: unknown = null
  for (const base of CORE_BASES) {
    const url = `${base}/${file}`
    let blob = await cacheGet(url)
    if (blob) {
      onProgress(blob.size, blob.size)
    } else {
      try {
        blob = await fetchBlob(url, type, onProgress)
        await cachePut(url, blob)
      } catch (err) {
        lastError = err
        continue
      }
    }
    return URL.createObjectURL(blob)
  }
  throw new Error(`解码核心下载失败${lastError ? `:${(lastError as Error).message}` : ''}`)
}

/** 创建 / 复用 ffmpeg 实例 */
async function ensureFFmpeg(): Promise<FFmpegInstance> {
  if (ffmpegRef.value) return ffmpegRef.value
  if (ffmpegPromise) return ffmpegPromise

  ffmpegPromise = (async () => {
    coreState.value = 'loading'
    coreDetail.value = '正在加载 ffmpeg 模块…'
    task.begin('准备视频解码核心', true)
    try {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg')
      const ff = new FFmpeg()

      ff.on('log', ({ message }) => pushLog(message))
      ff.on('progress', ({ progress: p }) => {
        if (busyKind.value !== 'transcode' && busyKind.value !== 'concat') return
        const pct = Math.max(0, Math.min(99, Math.round((Number.isFinite(p) ? p : 0) * 100)))
        progress.value = Math.max(progress.value, pct)
        task.update(progress.value, 100, stage.value)
      })

      let loadedBytes = 0
      const report = (loaded: number, total: number) => {
        loadedBytes = Math.max(loadedBytes, loaded)
        const totalText = total > 0 ? formatSize(total) : `约 ${formatSize(CORE_APPROX)}`
        coreDetail.value = `解码核心 ${formatSize(loadedBytes)} / ${totalText}`
        task.setDetail(coreDetail.value)
      }

      coreDetail.value = '正在下载 ffmpeg-core.js…'
      task.setDetail(coreDetail.value)
      const coreURL = await loadCoreAsset('ffmpeg-core.js', 'text/javascript', report)

      coreDetail.value = '正在下载 ffmpeg-core.wasm…'
      task.setDetail(coreDetail.value)
      const wasmURL = await loadCoreAsset('ffmpeg-core.wasm', 'application/wasm', report)

      coreDetail.value = '正在初始化 WebAssembly…'
      task.setDetail(coreDetail.value)
      await ff.load({ coreURL, wasmURL })

      if (cancelRequested) {
        try {
          ff.terminate()
        } catch {
          /* ignore */
        }
        throw new Error('已取消')
      }

      ffmpegRef.value = ff
      coreState.value = 'ready'
      coreDetail.value = '解码核心已就绪'
      task.finish()
      return ff
    } catch (err) {
      coreState.value = 'error'
      ffmpegPromise = null
      task.finish()
      throw err
    }
  })()

  return ffmpegPromise
}

async function cancelWork() {
  cancelRequested = true
  if (activeJobId.value) {
    await cancelLocalJob(activeJobId.value)
    activeJobId.value = ''
  }
  localAbort?.abort()
  localAbort = null
  const ff = ffmpegRef.value
  if (ff) {
    try {
      ff.terminate()
    } catch {
      /* 已终止 */
    }
  }
  ffmpegRef.value = null
  ffmpegPromise = null
  coreState.value = 'idle'
  busy.value = false
  busyKind.value = ''
  stage.value = '已取消'
  task.finish()
}

function cleanupFS(ff: FFmpegInstance, names: string[]) {
  for (const name of names) {
    void ff.deleteFile(name).catch(() => undefined)
  }
}

async function readOutput(ff: FFmpegInstance, name = 'output.mp4'): Promise<Blob> {
  const data = await ff.readFile(name)
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return new Blob([bytes as unknown as BlobPart], { type: 'video/mp4' })
}

/* ====================================================================== *
 * 媒体信息探测(ffmpeg 日志)与浏览器 metadata
 * ====================================================================== */
interface ProbeInfo {
  duration: number
  width: number
  height: number
  fps: number
  videoCodec: string
  audioCodec: string
  hasAudio: boolean
}

function parseDuration(text: string): number {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0
}

/** ffmpeg 日志会分很多行推送,单独留一份环形缓冲给探测用 */
const lastLogChunks: string[] = []
function pushLog(message: string) {
  logTail.value = message
  lastLogChunks.push(message)
  if (lastLogChunks.length > 400) lastLogChunks.shift()
}

function clearLog() {
  lastLogChunks.length = 0
  logTail.value = ''
}

async function probeFile(ff: FFmpegInstance, name: string): Promise<ProbeInfo> {
  // -i 不接输出文件时 ffmpeg 返回非 0,但会把元信息写进日志
  clearLog()
  await ff.exec(['-i', name]).catch(() => 0)
  const text = lastLogChunks.join('\n')
  const duration = parseDuration(text)
  const vline = text.split('\n').find((l) => l.includes('Video:')) ?? ''
  const vm = /Video:\s*([A-Za-z0-9_]+).*?(\d{2,5})x(\d{2,5})/.exec(vline)
  const amin = /Audio:\s*([A-Za-z0-9_]+)/.exec(text)
  const fm = /,\s*([\d.]+)\s*fps/.exec(vline)
  return {
    duration,
    width: vm ? Number(vm[2]) : 0,
    height: vm ? Number(vm[3]) : 0,
    fps: fm ? Number(fm[1]) : 0,
    videoCodec: vm ? vm[1] : '',
    audioCodec: amin ? amin[1] : '',
    hasAudio: Boolean(amin),
  }
}


/** 用 <video> 快速读时长/分辨率(能原生播放的格式才有) */
function readBrowserMeta(file: File): Promise<{ duration: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let done = false
    const finish = (value: { duration: number; width: number; height: number } | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), 4000)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => {
      finish({
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
      })
    }
    video.onerror = () => finish(null)
    video.src = url
  })
}

/* ====================================================================== *
 * 格式对比数据
 * ====================================================================== */
const FORMAT_ROWS = [
  { key: 'h264', name: 'MP4 · H.264 / AAC', size: '1.0×（基准）', clarity: '高', compat: '★★★★★', use: '分享 / 通用 / 网页', note: '浏览器全支持，本工具输出格式' },
  { key: 'h265', name: 'MP4 · H.265 / HEVC', size: '0.5–0.7×', clarity: '同码率更清晰', compat: '★★★☆☆', use: '手机录制 / 存储', note: '需硬件解码，旧设备可能打不开' },
  { key: 'av1', name: 'MP4 / WebM · AV1', size: '0.5–0.7×（比 H.265 再小 20–30%）', clarity: '高', compat: '★★★☆☆', use: '长期归档 / 网页', note: '编码慢，新浏览器才支持' },
  { key: 'vp9', name: 'WebM · VP9', size: '≈ H.265', clarity: '高', compat: '★★★★☆', use: '网页内嵌', note: '网页兼容好，剪辑软件支持差' },
  { key: 'mkv', name: 'MKV（容器）', size: '取决于内部编码', clarity: '可无损', compat: '★★☆☆☆', use: '多音轨 / 字幕 / 归档', note: '浏览器不能直接播放' },
  { key: 'mov', name: 'MOV · ProRes', size: '10–30×', clarity: '极高', compat: '★★☆☆☆', use: '剪辑中间格式', note: '仅苹果生态友好，不适合分发' },
  { key: 'avi', name: 'AVI · DivX / Xvid', size: '1.5–2×', clarity: '中低', compat: '★★☆☆☆', use: '老设备 / 老资源', note: '已淘汰，建议转 MP4' },
  { key: 'flv', name: 'FLV · H.264', size: '≈ 1.0×', clarity: '中高', compat: '★☆☆☆☆', use: '直播遗留', note: '可无损转封装为 MP4' },
  { key: 'wmv', name: 'WMV / VC-1', size: '1.2–1.5×', clarity: '中低', compat: '★☆☆☆☆', use: 'Windows 旧资源', note: '已淘汰，需重新编码' },
  { key: 'ts', name: 'TS / M2TS', size: '1.05–1.15×', clarity: '高', compat: '★★★☆☆', use: '录制 / 广电', note: '分片开销，H.264 可直接转封装' },
  { key: 'rmvb', name: 'RMVB', size: '小', clarity: '低', compat: '★☆☆☆☆', use: '老资源', note: '已淘汰，需重新编码' },
  { key: '3gp', name: '3GP', size: '很小', clarity: '低', compat: '★★☆☆☆', use: '老手机 / 彩信', note: '分辨率低，适合怀旧' },
]

const BITRATE_ROWS = [
  { res: '480p（854×480）', low: '0.5–0.8', mid: '1.0–1.5', high: '1.8–2.5' },
  { res: '720p（1280×720）', low: '0.8–1.5', mid: '2.0–3.0', high: '3.5–5.0' },
  { res: '1080p（1920×1080）', low: '1.5–2.5', mid: '4.0–6.0', high: '7.0–10.0' },
  { res: '1440p', low: '3.0–5.0', mid: '8.0–12.0', high: '14.0–18.0' },
  { res: '4K（3840×2160）', low: '6.0–10.0', mid: '15.0–25.0', high: '30.0–45.0' },
]

/* ====================================================================== *
 * 一、转码为 MP4
 * ====================================================================== */
const sourceFile = ref<File | null>(null)
const sourceMeta = ref<{ duration: number; width: number; height: number } | null>(null)
const sourceInfo = ref('')
const outMode = ref<'copy' | 'encode'>('encode')
const resolution = ref<'source' | '1080' | '720' | '480'>('source')
const quality = ref<'high' | 'balanced' | 'small'>('balanced')
const audioMode = ref<'aac' | 'copy' | 'none'>('aac')
const transcodeInput = ref<HTMLInputElement>()

const CRF: Record<typeof quality.value, string> = { high: '20', balanced: '23', small: '28' }

/** 按目标高度与质量档位给一个粗略码率(Mbps),只用于预估体积 */
function estimateMbps(height: number, q: 'high' | 'balanced' | 'small'): number {
  const idx = q === 'high' ? 0 : q === 'balanced' ? 1 : 2
  const tiers: Array<[number, [number, number, number]]> = [
    [360, [0.6, 0.35, 0.18]],
    [500, [1.2, 0.7, 0.4]],
    [800, [4.0, 2.5, 1.2]],
    [1200, [8.0, 5.0, 2.5]],
    [1600, [16, 10, 5]],
    [2200, [35, 20, 10]],
    [99999, [55, 32, 16]],
  ]
  const row = tiers.find(([max]) => height <= max) ?? tiers[tiers.length - 1]
  return row[1][idx]
}

const effectiveHeight = computed(() => {
  if (resolution.value !== 'source') return Number(resolution.value)
  return sourceMeta.value?.height || 0
})

const estimatedBytes = computed(() => {
  if (!sourceFile.value) return 0
  if (outMode.value === 'copy') return Math.round(sourceFile.value.size * 1.02)
  const duration = sourceMeta.value?.duration || 0
  if (!duration || !effectiveHeight.value) return 0
  const videoMbps = estimateMbps(effectiveHeight.value, quality.value)
  const audioMbps = audioMode.value === 'none' ? 0 : 0.128
  return Math.round(((videoMbps + audioMbps) * 1_000_000 * duration) / 8)
})

const savingsText = computed(() => {
  if (!sourceFile.value || !estimatedBytes.value) return ''
  const diff = sourceFile.value.size - estimatedBytes.value
  const pct = Math.round((diff / sourceFile.value.size) * 100)
  if (diff >= 0) return `预计缩小 ${formatSize(diff)}（${pct}%）`
  return `预计增大 ${formatSize(-diff)}（${-pct}%）`
})

function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name)
  return m ? m[1].toLowerCase() : 'bin'
}

function pickTranscode() {
  transcodeInput.value?.click()
}

async function onTranscodeFile(file: File) {
  if (busy.value) {
    ElMessage.warning('正在处理中，请先等待或取消')
    return
  }
  sourceFile.value = file
  sourceInfo.value = ''
  sourceMeta.value = null
  resetOutput()
  errorMsg.value = ''
  progress.value = 0
  stage.value = ''
  sourceMeta.value = await readBrowserMeta(file)
}

function onTranscodeInput(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void onTranscodeFile(file)
}

function onTranscodeDrop(e: DragEvent) {
  e.preventDefault()
  const file = e.dataTransfer?.files?.[0]
  if (file) void onTranscodeFile(file)
}

function buildVideoFilter(info: ProbeInfo): string[] {
  if (resolution.value === 'source') return []
  const target = Number(resolution.value)
  // 只缩小不放大:源高度已经小于目标时保持原样
  if (info.height && info.height <= target) return []
  return ['-vf', `scale=-2:${target}`]
}

/* ------------------------------------------------------------------ *
 * 一（本地引擎）:转码为 MP4
 * ------------------------------------------------------------------ */
async function startTranscodeLocal(file: File) {
  busy.value = true
  busyKind.value = 'transcode'
  cancelRequested = false
  errorMsg.value = ''
  resetOutput()
  progress.value = 0
  stage.value = '连接本地引擎…'
  task.begin('正在转码为 MP4（本地 ffmpeg）', true)

  localAbort = new AbortController()
  const signal = localAbort.signal
  try {
    const id = await createLocalJob(
      {
        kind: 'transcode',
        transcode: {
          mode: outMode.value,
          resolution: resolution.value,
          quality: quality.value,
          audio: audioMode.value,
        },
      },
      signal,
    )
    activeJobId.value = id

    stage.value = '把文件交给本机 ffmpeg…'
    task.setDetail(stage.value)
    await uploadLocalInput(id, 0, file, signal)

    stage.value = outMode.value === 'copy' ? '正在转封装…' : '正在重新编码（较慢）…'
    task.setDetail(stage.value)
    await runLocalJob(id, signal)

    const job = await waitForLocalJob(
      id,
      (next) => {
        progress.value = next.progress
        if (next.message) stage.value = next.message
        task.update(next.progress, 100, next.message || stage.value)
      },
      signal,
    )
    await applyLocalResult(job)
    if (job.result && job.result.size > 150 * 1024 * 1024) {
      ElMessage.success(`已保存到 ${job.result.path}`)
    } else {
      ElMessage.success(`本地转码完成：${formatSize(job.result?.size || 0)}`)
    }
  } catch (err) {
    handleLocalError(err)
  } finally {
    activeJobId.value = ''
    localAbort = null
    busy.value = false
    busyKind.value = ''
    task.finish()
    if (!cancelRequested) stage.value = errorMsg.value ? '转码失败' : '完成'
  }
}

async function startTranscode() {
  const file = sourceFile.value
  if (!file) {
    ElMessage.warning('请先选择一个视频文件')
    return
  }
  if (busy.value) return
  if (localEngine.value === 'checking') await checkLocalEngine()
  if (useLocalEngine.value) {
    await startTranscodeLocal(file)
    return
  }
  if (file.size > 500 * 1024 * 1024) {
    ElMessage.error('文件超过 500MB，浏览器内解码容易内存不足。请先运行 npm run helper 并连接本地引擎。')
    return
  }

  busy.value = true
  busyKind.value = 'transcode'
  cancelRequested = false
  errorMsg.value = ''
  resetOutput()
  progress.value = 0
  stage.value = '准备解码核心…'
  task.begin('正在转码为 MP4', true)

  const inputName = `input.${extOf(file.name)}`
  let ff: FFmpegInstance | null = null
  try {
    ff = await ensureFFmpeg()
    if (cancelRequested) return

    stage.value = '写入源文件…'
    task.setDetail(stage.value)
    await ff.writeFile(inputName, new Uint8Array(await file.arrayBuffer()))

    stage.value = '读取视频信息…'
    task.setDetail(stage.value)
    const info = await probeFile(ff, inputName)
    if (info.duration) {
      sourceMeta.value = {
        duration: info.duration,
        width: info.width || sourceMeta.value?.width || 0,
        height: info.height || sourceMeta.value?.height || 0,
      }
    }
    sourceInfo.value = [
      info.videoCodec || '未知编码',
      info.width && info.height ? `${info.width}×${info.height}` : '',
      info.fps ? `${info.fps.toFixed(2)} fps` : '',
      info.hasAudio ? `音频 ${info.audioCodec || '未知'}` : '无音轨',
    ]
      .filter(Boolean)
      .join(' · ')

    const args: string[] = ['-i', inputName]
    if (outMode.value === 'copy') {
      args.push('-c', 'copy')
      if (audioMode.value === 'none' || !info.hasAudio) args.push('-an')
    } else {
      args.push(...buildVideoFilter(info))
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', CRF[quality.value], '-pix_fmt', 'yuv420p')
      if (audioMode.value === 'none' || !info.hasAudio) {
        args.push('-an')
      } else if (audioMode.value === 'copy') {
        args.push('-c:a', 'copy')
      } else {
        args.push('-c:a', 'aac', '-b:a', '128k')
      }
    }
    args.push('-movflags', '+faststart', 'output.mp4')

    stage.value = outMode.value === 'copy' ? '正在转封装…' : '正在重新编码（较慢）…'
    task.setDetail(stage.value)
    clearLog()
    const code = await ff.exec(args)
    if (cancelRequested) return

    if (code !== 0) {
      if (outMode.value === 'copy') {
        throw new Error('快速转封装失败：源文件的编码无法直接装进 MP4，请改用「重新编码」')
      }
      throw new Error(`转码失败（ffmpeg 返回 ${code}）${logTail.value ? `：${logTail.value}` : ''}`)
    }

    const blob = await readOutput(ff)
    setOutput(blob, `${baseName(file.name)}-mp4.mp4`)
    progress.value = 100
    task.update(100, 100, '完成')
    ElMessage.success(`已转码完成：${formatSize(blob.size)}`)
  } catch (err) {
    if (!cancelRequested) {
      errorMsg.value = (err as Error).message || '转码失败'
      ElMessage.error(errorMsg.value)
    }
  } finally {
    if (ff) cleanupFS(ff, [inputName, 'output.mp4'])
    busy.value = false
    busyKind.value = ''
    task.finish()
    if (!cancelRequested) stage.value = errorMsg.value ? '转码失败' : '完成'
  }
}

/* ====================================================================== *
 * 二、多段视频拼接
 * ====================================================================== */
interface ConcatItem {
  id: number
  file: File
  name: string
  size: number
  duration: number
  width: number
  height: number
  fps: number
  videoCodec: string
  audioCodec: string
  hasAudio: boolean
}

const concatItems = ref<ConcatItem[]>([])
const concatMode = ref<'auto' | 'reencode'>('auto')
const concatTarget = ref<'first' | '1080' | '720' | '480'>('first')
const concatQuality = ref<'high' | 'balanced' | 'small'>('balanced')
const concatInput = ref<HTMLInputElement>()
let concatSeq = 0

const concatTotalSize = computed(() => concatItems.value.reduce((n, it) => n + it.size, 0))
const concatTotalDuration = computed(() => concatItems.value.reduce((n, it) => n + it.duration, 0))

function pickConcat() {
  concatInput.value?.click()
}

async function addConcatFiles(files: File[]) {
  if (busy.value) {
    ElMessage.warning('正在处理中，请先等待或取消')
    return
  }
  for (const file of files) {
    if (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|mkv|avi|flv|wmv|ts|m2ts|rmvb|3gp|ogv)$/i.test(file.name)) {
      continue
    }
    const item: ConcatItem = {
      id: ++concatSeq,
      file,
      name: file.name,
      size: file.size,
      duration: 0,
      width: 0,
      height: 0,
      fps: 0,
      videoCodec: '',
      audioCodec: '',
      hasAudio: false,
    }
    concatItems.value.push(item)
    const meta = await readBrowserMeta(file)
    if (meta) {
      item.duration = meta.duration
      item.width = meta.width
      item.height = meta.height
    }
    resetOutput()
  }
}

function onConcatInput(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) void addConcatFiles(files)
}

function onConcatDrop(e: DragEvent) {
  e.preventDefault()
  const files = Array.from(e.dataTransfer?.files ?? [])
  void addConcatFiles(files)
}

function moveConcat(index: number, dir: -1 | 1) {
  const j = index + dir
  if (j < 0 || j >= concatItems.value.length) return
  const list = concatItems.value
  ;[list[index], list[j]] = [list[j], list[index]]
  resetOutput()
}

function removeConcat(index: number) {
  concatItems.value.splice(index, 1)
  resetOutput()
}

function even(n: number): number {
  return n - (n % 2)
}

function concatCanvas(first: ConcatItem): { w: number; h: number } {
  if (concatTarget.value === 'first' && first.width && first.height) {
    return { w: even(first.width), h: even(first.height) }
  }
  const map: Record<'1080' | '720' | '480', { w: number; h: number }> = {
    '1080': { w: 1920, h: 1080 },
    '720': { w: 1280, h: 720 },
    '480': { w: 854, h: 480 },
  }
  if (concatTarget.value === 'first') return { w: 1920, h: 1080 }
  return map[concatTarget.value]
}

function buildConcatFilter(items: ConcatItem[], w: number, h: number, fps: number): string {
  const parts: string[] = []
  items.forEach((it, i) => {
    parts.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,` +
        `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
    )
    if (it.hasAudio) {
      parts.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`)
    } else {
      parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${Math.max(0.1, it.duration || 1).toFixed(3)}[a${i}]`)
    }
  })
  const inputs = items.map((_, i) => `[v${i}][a${i}]`).join('')
  parts.push(`${inputs}concat=n=${items.length}:v=1:a=1[outv][outa]`)
  return parts.join(';')
}

/* ------------------------------------------------------------------ *
 * 二（本地引擎）:多段拼接
 * ------------------------------------------------------------------ */
async function startConcatLocal(items: ConcatItem[]) {
  busy.value = true
  busyKind.value = 'concat'
  cancelRequested = false
  errorMsg.value = ''
  resetOutput()
  progress.value = 0
  stage.value = '连接本地引擎…'
  task.begin('正在拼接视频（本地 ffmpeg）', true)

  localAbort = new AbortController()
  const signal = localAbort.signal
  try {
    const id = await createLocalJob(
      {
        kind: 'concat',
        concat: {
          mode: concatMode.value,
          target: concatTarget.value,
          quality: concatQuality.value,
        },
      },
      signal,
    )
    activeJobId.value = id

    stage.value = '把片段交给本机 ffmpeg…'
    task.setDetail(stage.value)
    await uploadLocalInputs(
      id,
      items.map((it) => it.file),
      (index, total) => {
        stage.value = `上传片段 ${Math.min(index + 1, total)} / ${total}…`
        task.setDetail(stage.value)
      },
      signal,
    )

    stage.value = '正在读取片段信息…'
    task.setDetail(stage.value)
    await runLocalJob(id, signal)

    const job = await waitForLocalJob(
      id,
      (next) => {
        progress.value = next.progress
        if (next.message) stage.value = next.message
        task.update(next.progress, 100, next.message || stage.value)
      },
      signal,
    )
    await applyLocalResult(job)
    if (job.result && job.result.size > 150 * 1024 * 1024) {
      ElMessage.success(`已保存到 ${job.result.path}`)
    } else {
      ElMessage.success(`已拼接 ${items.length} 段：${formatSize(job.result?.size || 0)}`)
    }
  } catch (err) {
    handleLocalError(err)
  } finally {
    activeJobId.value = ''
    localAbort = null
    busy.value = false
    busyKind.value = ''
    task.finish()
    if (!cancelRequested) stage.value = errorMsg.value ? '拼接失败' : '完成'
  }
}

async function startConcat() {
  if (concatItems.value.length < 2) {
    ElMessage.warning('至少选择 2 个视频片段才能拼接')
    return
  }
  if (busy.value) return
  if (localEngine.value === 'checking') await checkLocalEngine()
  if (useLocalEngine.value) {
    await startConcatLocal(concatItems.value.slice())
    return
  }
  const totalSize = concatItems.value.reduce((sum, it) => sum + it.file.size, 0)
  if (totalSize > 500 * 1024 * 1024) {
    ElMessage.error('片段总大小超过 500MB，浏览器内解码容易内存不足。请先运行 npm run helper 并连接本地引擎。')
    return
  }

  busy.value = true
  busyKind.value = 'concat'
  cancelRequested = false
  errorMsg.value = ''
  resetOutput()
  progress.value = 0
  stage.value = '准备解码核心…'
  task.begin('正在拼接视频', true)

  const items = concatItems.value.slice()
  const names = items.map((it, i) => `in${i}.${extOf(it.name)}`)
  let ff: FFmpegInstance | null = null
  try {
    ff = await ensureFFmpeg()
    if (cancelRequested) return

    for (let i = 0; i < items.length; i++) {
      stage.value = `写入片段 ${i + 1} / ${items.length}…`
      task.setDetail(stage.value)
      await ff.writeFile(names[i], new Uint8Array(await items[i].file.arrayBuffer()))
    }

    stage.value = '读取片段信息…'
    task.setDetail(stage.value)
    for (const it of items) {
      const idx = items.indexOf(it)
      const info = await probeFile(ff, names[idx])
      it.duration = info.duration || it.duration
      it.width = info.width || it.width
      it.height = info.height || it.height
      it.fps = info.fps || it.fps
      it.videoCodec = info.videoCodec
      it.audioCodec = info.audioCodec
      it.hasAudio = info.hasAudio
    }

    const first = items[0]
    const target = concatCanvas(first)
    const fps = first.fps && first.fps >= 1 && first.fps <= 120 ? Number(first.fps.toFixed(3)) : 30
    const same = items.every(
      (it) =>
        it.videoCodec === first.videoCodec &&
        it.width === first.width &&
        it.height === first.height &&
        Math.abs(it.fps - first.fps) < 0.01 &&
        it.hasAudio === first.hasAudio &&
        it.audioCodec === first.audioCodec,
    )

    let usedCopy = false
    if (concatMode.value === 'auto' && same) {
      stage.value = '尝试快速拼接（不重编码）…'
      task.setDetail(stage.value)
      const listText = items.map((_, i) => `file '${names[i]}'`).join('\n')
      await ff.writeFile('list.txt', new TextEncoder().encode(listText))
      clearLog()
      const code = await ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', '-movflags', '+faststart', 'output.mp4'])
      cleanupFS(ff, ['list.txt'])
      if (cancelRequested) return
      usedCopy = code === 0
      if (!usedCopy) {
        ElMessage.info('片段参数不完全一致，已自动改为统一重编码')
      }
    }

    if (!usedCopy) {
      stage.value = '正在统一分辨率并重新编码（较慢）…'
      task.setDetail(stage.value)
      const filter = buildConcatFilter(items, target.w, target.h, fps)
      const args: string[] = []
      items.forEach((_, i) => args.push('-i', names[i]))
      args.push(
        '-filter_complex', filter,
        '-map', '[outv]', '-map', '[outa]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', CRF[concatQuality.value], '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-movflags', '+faststart',
        'output.mp4',
      )
      clearLog()
      const code = await ff.exec(args)
      if (cancelRequested) return
      if (code !== 0) throw new Error(`拼接失败（ffmpeg 返回 ${code}）${logTail.value ? `：${logTail.value}` : ''}`)
    }

    const blob = await readOutput(ff)
    setOutput(blob, `拼接-${items.length}段.mp4`)
    progress.value = 100
    task.update(100, 100, '完成')
    ElMessage.success(`已拼接 ${items.length} 段，输出 ${formatSize(blob.size)}`)
  } catch (err) {
    if (!cancelRequested) {
      errorMsg.value = (err as Error).message || '拼接失败'
      ElMessage.error(errorMsg.value)
    }
  } finally {
    if (ff) cleanupFS(ff, [...names, 'list.txt', 'output.mp4'])
    busy.value = false
    busyKind.value = ''
    task.finish()
    if (!cancelRequested) stage.value = errorMsg.value ? '拼接失败' : '完成'
  }
}

/* ====================================================================== *
 * 生命周期
 * ====================================================================== */
onMounted(() => {
  void checkLocalEngine()
})

onBeforeUnmount(() => {
  resetOutput()
  localAbort?.abort()
  if (activeJobId.value) void cancelLocalJob(activeJobId.value)
  const ff = ffmpegRef.value
  if (ff) {
    try {
      ff.terminate()
    } catch {
      /* ignore */
    }
  }
})
</script>

<template>
  <ToolPage>
    <template #title>视频工具箱</template>
    <template #desc>
      纯浏览器本地处理视频:转码为 MP4、多段拼接,并给出各格式的体积与清晰度对比。首次使用需下载约 31MB
      的 ffmpeg 解码核心(之后会缓存),文件不会上传。
    </template>

    <div class="engine-bar" :class="`engine-${localEngine}`">
      <el-icon class="engine-icon"><Connection /></el-icon>
      <div class="flex1 min0">
        <div class="engine-title">
          <b v-if="localEngine === 'ready'">本地引擎已连接</b>
          <b v-else-if="localEngine === 'need-token'">本地引擎待配对</b>
          <b v-else-if="localEngine === 'checking'">正在检测本地引擎…</b>
          <b v-else>浏览器内解码模式</b>
          <el-tag v-if="localEngine === 'ready'" size="small" type="success" effect="plain">本机 ffmpeg</el-tag>
          <el-tag v-else-if="localEngine === 'offline'" size="small" effect="plain">≤ 500MB</el-tag>
        </div>
        <div class="muted small engine-desc">
          <template v-if="localEngine === 'ready'">
            文件只在本机流转，成品保存到系统下载目录；适合 500MB ~ 数 GB 的视频。
          </template>
          <template v-else-if="localEngine === 'need-token'">
            检测到本地助手，粘贴启动时打印的配对令牌即可启用。
          </template>
          <template v-else-if="localEngine === 'checking'">正在连接 127.0.0.1:47821…</template>
          <template v-else>
            未检测到本地助手。大文件请运行 <code>npm run helper</code>，或继续使用浏览器内解码（≤ 500MB）。
          </template>
        </div>
      </div>
      <el-button size="small" @click="openHelperDialog">
        {{ localEngine === 'ready' ? '本地引擎设置' : '连接本地引擎' }}
      </el-button>
    </div>

    <el-tabs v-model="activeTab" class="vt-tabs">
      <!-- ============================ 转码 ============================ -->
      <el-tab-pane name="transcode">
        <template #label>
          <span class="tab-label"><el-icon><VideoPlay /></el-icon>转码为 MP4</span>
        </template>

        <div class="vt-grid">
          <el-card shadow="never" class="vt-card">
            <template #header><b>源视频</b></template>
            <input ref="transcodeInput" type="file" accept="video/*,.mkv,.avi,.flv,.wmv,.ts,.m2ts,.rmvb,.3gp,.ogv" hidden @change="onTranscodeInput" />
            <div class="drop" role="button" tabindex="0" aria-label="选择或拖入视频文件" @click="pickTranscode" @dragover.prevent @drop="onTranscodeDrop" @keydown.enter.prevent="pickTranscode">
              <el-icon :size="34"><VideoCamera /></el-icon>
              <p>点击选择视频,或把文件拖到页面</p>
              <span>支持 MP4 / MOV / WebM / MKV / AVI / FLV / WMV / TS / RMVB / 3GP 等</span>
            </div>

            <div v-if="sourceFile" class="file-row">
              <el-icon class="file-icon"><VideoPlay /></el-icon>
              <div class="flex1">
                <div class="file-name" :title="sourceFile.name">{{ sourceFile.name }}</div>
                <div class="muted small">
                  {{ formatSize(sourceFile.size) }}
                  <template v-if="sourceMeta"> · {{ sourceMeta.width }}×{{ sourceMeta.height }} · {{ sourceMeta.duration.toFixed(1) }}s</template>
                  <template v-if="sourceInfo"> · {{ sourceInfo }}</template>
                </div>
              </div>
            </div>

            <el-alert v-if="!sourceFile" class="mt12" type="info" :closable="false">
              首次转码会下载 ffmpeg 解码核心（约 31MB），请保持网络畅通；下载完成后会缓存到本机。
            </el-alert>
          </el-card>

          <el-card shadow="never" class="vt-card">
            <template #header><b>输出设置</b></template>
            <div class="form-row">
              <span class="label">转换方式</span>
              <el-radio-group v-model="outMode" size="small">
                <el-radio-button value="encode">重新编码</el-radio-button>
                <el-radio-button value="copy">快速转封装</el-radio-button>
              </el-radio-group>
            </div>
            <p class="hint">
              快速转封装只换容器、不重编码，适合 FLV / TS / MKV 里的 H.264；AVI / WMV / RMVB 请用重新编码。
            </p>

            <div v-if="outMode === 'encode'" class="form-row">
              <span class="label">分辨率</span>
              <el-select v-model="resolution" size="small" style="width: 150px">
                <el-option value="source" label="保持原始" />
                <el-option value="1080" label="1080p" />
                <el-option value="720" label="720p" />
                <el-option value="480" label="480p" />
              </el-select>
            </div>

            <div v-if="outMode === 'encode'" class="form-row">
              <span class="label">质量 / 体积</span>
              <el-radio-group v-model="quality" size="small">
                <el-radio-button value="high">高质量</el-radio-button>
                <el-radio-button value="balanced">均衡</el-radio-button>
                <el-radio-button value="small">小体积</el-radio-button>
              </el-radio-group>
            </div>

            <div class="form-row">
              <span class="label">音频</span>
              <el-radio-group v-model="audioMode" size="small">
                <el-radio-button value="aac">AAC 128k</el-radio-button>
                <el-radio-button value="copy">原样复制</el-radio-button>
                <el-radio-button value="none">移除音轨</el-radio-button>
              </el-radio-group>
            </div>
            <p class="hint">输出统一为 MP4（H.264 + AAC），兼容性最好；原样复制仅建议源音频已是 AAC。</p>
          </el-card>
        </div>

        <el-card shadow="never" class="vt-card mt12">
          <div class="estimate">
            <div>
              <div class="muted small">源文件</div>
              <b>{{ sourceFile ? formatSize(sourceFile.size) : '—' }}</b>
            </div>
            <div>
              <div class="muted small">预计输出</div>
              <b>{{ estimatedBytes ? formatSize(estimatedBytes) : '读取时长后估算' }}</b>
            </div>
            <div>
              <div class="muted small">体积变化</div>
              <b>{{ savingsText || '—' }}</b>
            </div>
            <div class="estimate-actions">
              <el-button v-if="!busy" type="primary" :icon="VideoPlay" :disabled="!sourceFile" @click="startTranscode">
                {{ useLocalEngine ? '开始转码（本地 ffmpeg）' : '开始转码' }}
              </el-button>
              <el-button v-else type="danger" plain @click="cancelWork">取消</el-button>
              <el-button v-if="outputBlob" :icon="Download" @click="saveOutput">下载 MP4</el-button>
              <el-button v-if="outputPath" :icon="FolderOpened" @click="openOutputFolder">打开所在文件夹</el-button>
            </div>
          </div>

          <div v-if="busy || stage || errorMsg" class="status">
            <el-progress :percentage="progress" :stroke-width="6" :status="errorMsg ? 'exception' : progress >= 100 ? 'success' : ''" />
            <div class="status-text" :class="{ err: errorMsg }">{{ errorMsg || stage }}</div>
            <div v-if="busy" class="muted small">
              {{ useLocalEngine ? '本地 ffmpeg 正在处理，可随时取消。' : '大文件在浏览器里会比较慢，可随时取消。' }}
            </div>
          </div>

          <div v-if="outputPath" class="result-path">
            <span class="muted small">已保存（{{ formatSize(outputSize) }}）</span>
            <span class="mono">{{ outputPath }}</span>
          </div>

          <video v-if="outputUrl" class="preview" :src="outputUrl" controls playsinline />
        </el-card>

        <el-card shadow="never" class="vt-card mt12">
          <template #header>
            <div class="head">
              <b>转码时的格式对比</b>
              <span class="muted small">体积按同清晰度估算，实际取决于编码、码率与画面复杂度</span>
            </div>
          </template>
          <div class="table-wrap">
            <table class="fmt-table">
              <thead>
                <tr><th>格式 / 编码</th><th>同清晰度体积</th><th>清晰度</th><th>兼容性</th><th>适合场景</th><th>说明</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in FORMAT_ROWS" :key="r.key" :class="{ picked: r.key === 'h264' }">
                  <td class="mono">{{ r.name }}</td>
                  <td>{{ r.size }}</td>
                  <td>{{ r.clarity }}</td>
                  <td>{{ r.compat }}</td>
                  <td>{{ r.use }}</td>
                  <td class="muted">{{ r.note }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </el-card>
      </el-tab-pane>

      <!-- ============================ 拼接 ============================ -->
      <el-tab-pane name="concat">
        <template #label>
          <span class="tab-label"><el-icon><VideoCamera /></el-icon>视频拼接</span>
        </template>

        <el-card shadow="never" class="vt-card">
          <template #header>
            <div class="head">
              <b>片段列表</b>
              <span class="muted small">{{ concatItems.length }} 段 · 共 {{ formatSize(concatTotalSize) }}<template v-if="concatTotalDuration"> · {{ concatTotalDuration.toFixed(1) }}s</template></span>
            </div>
          </template>

          <input ref="concatInput" type="file" accept="video/*,.mkv,.avi,.flv,.wmv,.ts,.m2ts,.rmvb,.3gp,.ogv" multiple hidden @change="onConcatInput" />
          <div class="drop" role="button" tabindex="0" aria-label="选择或拖入多个视频片段" @click="pickConcat" @dragover.prevent @drop="onConcatDrop" @keydown.enter.prevent="pickConcat">
            <el-icon :size="34"><VideoCamera /></el-icon>
            <p>点击选择多个片段，或拖入文件</p>
            <span>按列表顺序拼接；不同分辨率 / 帧率会自动统一并补边</span>
          </div>

          <div v-if="concatItems.length" class="concat-list">
            <div v-for="(it, i) in concatItems" :key="it.id" class="concat-row">
              <span class="idx">{{ i + 1 }}</span>
              <div class="flex1 min0">
                <div class="file-name" :title="it.name">{{ it.name }}</div>
                <div class="muted small">
                  {{ formatSize(it.size) }}
                  <template v-if="it.duration"> · {{ it.duration.toFixed(1) }}s</template>
                  <template v-if="it.width && it.height"> · {{ it.width }}×{{ it.height }}</template>
                </div>
              </div>
              <el-button size="small" text :icon="ArrowUp" :disabled="i === 0" @click="moveConcat(i, -1)" />
              <el-button size="small" text :icon="ArrowDown" :disabled="i === concatItems.length - 1" @click="moveConcat(i, 1)" />
              <el-button size="small" text type="danger" :icon="Delete" @click="removeConcat(i)" />
            </div>
          </div>
        </el-card>

        <el-card shadow="never" class="vt-card mt12">
          <template #header><b>拼接设置</b></template>
          <div class="form-row">
            <span class="label">拼接方式</span>
            <el-radio-group v-model="concatMode" size="small">
              <el-radio-button value="auto">自动（优先不重编码）</el-radio-button>
              <el-radio-button value="reencode">统一重编码</el-radio-button>
            </el-radio-group>
          </div>
          <p class="hint">片段编码 / 分辨率一致时可直接拼接，几秒完成；否则会自动重新编码，速度较慢。</p>

          <template v-if="concatMode === 'reencode'">
            <div class="form-row">
              <span class="label">画面尺寸</span>
              <el-select v-model="concatTarget" size="small" style="width: 170px">
                <el-option value="first" label="以第一段为准" />
                <el-option value="1080" label="1920×1080" />
                <el-option value="720" label="1280×720" />
                <el-option value="480" label="854×480" />
              </el-select>
            </div>
            <div class="form-row">
              <span class="label">质量 / 体积</span>
              <el-radio-group v-model="concatQuality" size="small">
                <el-radio-button value="high">高质量</el-radio-button>
                <el-radio-button value="balanced">均衡</el-radio-button>
                <el-radio-button value="small">小体积</el-radio-button>
              </el-radio-group>
            </div>
          </template>

          <div class="concat-actions">
            <el-button v-if="!busy" type="primary" :icon="VideoCamera" :disabled="concatItems.length < 2" @click="startConcat">
              {{ useLocalEngine ? '开始拼接（本地 ffmpeg）' : '开始拼接' }}
            </el-button>
            <el-button v-else type="danger" plain @click="cancelWork">取消</el-button>
            <el-button v-if="outputBlob" :icon="Download" @click="saveOutput">下载 MP4</el-button>
            <el-button v-if="outputPath" :icon="FolderOpened" @click="openOutputFolder">打开所在文件夹</el-button>
          </div>

          <div v-if="busy || stage || errorMsg" class="status">
            <el-progress :percentage="progress" :stroke-width="6" :status="errorMsg ? 'exception' : progress >= 100 ? 'success' : ''" />
            <div class="status-text" :class="{ err: errorMsg }">{{ errorMsg || stage }}</div>
          </div>

          <div v-if="outputPath" class="result-path">
            <span class="muted small">已保存（{{ formatSize(outputSize) }}）</span>
            <span class="mono">{{ outputPath }}</span>
          </div>

          <video v-if="outputUrl" class="preview" :src="outputUrl" controls playsinline />
        </el-card>
      </el-tab-pane>

      <!-- ============================ 指南 ============================ -->
      <el-tab-pane name="guide">
        <template #label>
          <span class="tab-label"><el-icon><VideoCamera /></el-icon>格式对比</span>
        </template>

        <el-card shadow="never" class="vt-card">
          <template #header><b>容器 ≠ 编码</b></template>
          <p class="guide-p">
            文件大小和清晰度主要由<strong>编码、码率、分辨率</strong>决定，不是 MP4 / MKV / AVI 这些“盒子”决定的。
            同一个 H.264 视频装进 MP4 或 MKV，体积几乎一样；TS 因为分片和纠错会多 5–10% 开销。
          </p>
          <div class="table-wrap">
            <table class="fmt-table">
              <thead>
                <tr><th>格式 / 编码</th><th>同清晰度体积</th><th>清晰度</th><th>兼容性</th><th>适合场景</th><th>说明</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in FORMAT_ROWS" :key="r.key"><td class="mono">{{ r.name }}</td><td>{{ r.size }}</td><td>{{ r.clarity }}</td><td>{{ r.compat }}</td><td>{{ r.use }}</td><td class="muted">{{ r.note }}</td></tr>
              </tbody>
            </table>
          </div>
        </el-card>

        <el-card shadow="never" class="vt-card mt12">
          <template #header><b>H.264 常见码率与体积参考</b></template>
          <div class="table-wrap">
            <table class="fmt-table">
              <thead><tr><th>分辨率</th><th>小体积（Mbps）</th><th>均衡（Mbps）</th><th>高质量（Mbps）</th><th>1 小时均衡约</th></tr></thead>
              <tbody>
                <tr v-for="r in BITRATE_ROWS" :key="r.res">
                  <td>{{ r.res }}</td><td>{{ r.low }}</td><td>{{ r.mid }}</td><td>{{ r.high }}</td>
                  <td>{{ ((Number(r.mid.split('–')[0]) + Number(r.mid.split('–')[1])) / 2 * 3600 / 8).toFixed(1) }} GB</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="hint mt12">快速换算：1 Mbps 持续 1 小时 ≈ 0.45 GB。表中是 H.264 的经验值，H.265 / AV1 在同清晰度下可再省 30–50%。</p>
        </el-card>

        <el-card shadow="never" class="vt-card mt12">
          <template #header><b>怎么选</b></template>
          <ul class="tips">
            <li><b>要谁都能播</b>：MP4 + H.264 + AAC（本工具输出）。</li>
            <li><b>自己存、设备都新</b>：H.265 / AV1，同清晰度体积约为 H.264 的 50–70%。</li>
            <li><b>要剪辑</b>：ProRes 或高码率 H.264，体积大但解码轻松、画质余量足。</li>
            <li><b>AVI / WMV / RMVB</b>：老编码，没有保留价值，直接重新编码成 MP4。</li>
            <li><b>FLV / TS / MKV 里的 H.264</b>：优先“快速转封装”，无损且几秒完成。</li>
          </ul>
        </el-card>
      </el-tab-pane>
    </el-tabs>

    <TaskProgress v-bind="task.state" />

    <el-dialog v-model="helperDialog" title="连接本地引擎" width="560px">
      <div class="helper-help">
        <p>
          本地引擎是一个零依赖的 Node 小程序，用你电脑上的 <b>ffmpeg</b> 处理视频，
          文件不经过互联网，适合 500MB 以上的大文件。
        </p>
        <ol>
          <li>安装 <b>Node 18+</b> 和 <b>ffmpeg</b>（macOS：<code>brew install ffmpeg</code>；Windows：下载静态版并加入 PATH）。</li>
          <li>在本项目目录运行 <code>npm run helper</code>，或直接运行 <code>node helper/server.mjs</code>。</li>
          <li>把终端打印的「配对令牌」粘贴到下面，点「连接」。</li>
        </ol>
        <el-input
          v-model="helperToken"
          placeholder="粘贴配对令牌"
          show-password
          clearable
          @keydown.enter="connectHelper"
        />
        <p v-if="localHealth" class="muted small">
          已检测到助手 v{{ localHealth.version }} ·
          {{ localHealth.ffmpeg && localHealth.ffprobe ? 'ffmpeg / ffprobe 正常' : '缺少 ffmpeg 或 ffprobe' }}
        </p>
        <p v-else class="muted small">还没有检测到助手，请确认它正在运行。</p>
        <p class="muted small">成品会保存到系统下载目录（可用 <code>OUTPUT_DIR</code> 环境变量修改）。</p>
      </div>
      <template #footer>
        <el-button @click="checkLocalEngine(true)">重新检测</el-button>
        <el-button v-if="getHelperToken()" type="danger" plain @click="disconnectHelper">断开</el-button>
        <el-button type="primary" :loading="helperTesting" @click="connectHelper">连接</el-button>
      </template>
    </el-dialog>
  </ToolPage>
</template>

<style scoped>
.engine-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  margin-bottom: 12px;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-md);
  background: var(--el-fill-color-lighter);
}
.engine-bar.engine-ready {
  border-color: var(--el-color-success-light-5);
  background: var(--el-color-success-light-9);
}
.engine-bar.engine-need-token {
  border-color: var(--el-color-warning-light-5);
  background: var(--el-color-warning-light-9);
}
.engine-icon {
  font-size: 20px;
  color: var(--el-text-color-secondary);
  flex: none;
}
.engine-ready .engine-icon {
  color: var(--el-color-success);
}
.engine-need-token .engine-icon {
  color: var(--el-color-warning);
}
.engine-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.engine-desc {
  margin-top: 2px;
  line-height: 1.5;
}
.engine-desc code,
.helper-help code {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--el-fill-color);
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
}
.helper-help p {
  margin: 8px 0;
  line-height: 1.7;
  font-size: 13px;
}
.helper-help ol {
  margin: 8px 0 14px;
  padding-left: 20px;
  line-height: 1.9;
  font-size: 13px;
}
.result-path {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
  font-size: 12px;
  word-break: break-all;
}
.vt-tabs {
  --el-tabs-header-height: 42px;
}
.tab-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.vt-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(280px, 1fr);
  gap: 14px;
  align-items: start;
}
.vt-card {
  border-radius: var(--radius-md);
}
.vt-card :deep(.el-card__header) {
  padding: 12px 16px;
}
.vt-card :deep(.el-card__body) {
  padding: 14px 16px;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 26px 16px;
  border: 1px dashed var(--card-border);
  border-radius: 10px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  text-align: center;
  transition: border-color 0.15s, background 0.15s;
}
.drop:hover {
  border-color: var(--brand);
  background: var(--el-fill-color-lighter);
}
.drop p {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.drop span {
  font-size: 12px;
}
.file-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  padding: 10px;
  border: 1px solid var(--card-border);
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
}
.file-icon {
  color: var(--brand);
  font-size: 20px;
  flex: none;
}
.file-name {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flex1 { flex: 1; min-width: 0; }
.min0 { min-width: 0; }
.small { font-size: 12px; }
.muted { color: var(--el-text-color-secondary); }
.mono { font-family: var(--el-font-family-mono, ui-monospace, monospace); }

.form-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.form-row .label {
  width: 76px;
  flex: none;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint {
  margin: 2px 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.mt12 { margin-top: 12px; }

.estimate {
  display: flex;
  align-items: center;
  gap: 28px;
  flex-wrap: wrap;
}
.estimate > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.estimate b {
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.estimate-actions {
  margin-left: auto;
  flex-direction: row !important;
  gap: 8px;
}

.status {
  margin-top: 14px;
}
.status-text {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.status-text.err {
  color: var(--el-color-danger);
}
.preview {
  margin-top: 14px;
  width: 100%;
  max-height: 420px;
  background: #000;
  border-radius: 8px;
}

.table-wrap {
  overflow-x: auto;
}
.fmt-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
.fmt-table th,
.fmt-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}
.fmt-table th {
  color: var(--el-text-color-secondary);
  font-weight: 600;
  background: var(--el-fill-color-lighter);
}
.fmt-table tbody tr:last-child td {
  border-bottom: none;
}
.fmt-table tr.picked td {
  background: color-mix(in srgb, var(--brand) 9%, transparent);
}
.fmt-table tr.picked td:first-child {
  box-shadow: inset 3px 0 0 var(--brand);
}

.concat-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}
.concat-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--card-border);
  border-radius: 9px;
}
.idx {
  width: 22px;
  height: 22px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: var(--el-fill-color);
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.concat-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.guide-p {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.7;
}
.tips {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.9;
}

@media (max-width: 860px) {
  .vt-grid {
    grid-template-columns: 1fr;
  }
  .estimate-actions {
    margin-left: 0;
  }
}
</style>
