<script setup lang="ts">
/**
 * 二维码工具(生成 + 解析)
 * 生成:本地绘制二维码到 canvas,对齐草料(cli.im)常用参数——
 *   码制(QR)、容错率 L/M/Q/H、尺寸、码边距(个色块)、前景/背景色、中心 Logo 与大小;
 *   支持 PNG / SVG / 批量 ZIP 导出。
 * 解析:jsQR 本地解码图片中的二维码,不上传。
 * 全部在浏览器本地完成。
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { UploadFile } from 'element-plus'
import { ElMessage } from 'element-plus'
import { CopyDocument, Delete, Picture } from '@element-plus/icons-vue'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import ToolPage from '@/components/ToolPage.vue'
import { copyText, downloadBlob } from '@/utils/common'
import { loadImage } from '@/utils/image'
import { buildZipAsync, type ZipEntry } from '@/utils/zip'

type Level = 'L' | 'M' | 'Q' | 'H'

const tab = ref<'generate' | 'decode'>('generate')

/* ------------------------------ 生成 ------------------------------ */
const text = ref('https://example.com')
const size = ref(400)
const sizePreset = ref<number | 'custom'>(400)
const margin = ref(3) // 单位:色块(模块)
const level = ref<Level>('H')
const fg = ref('#111111')
const bg = ref('#ffffff')

/** 中心图片(dataURL 用于预览,Image 用于绘制) */
const logoUrl = ref('')
const logoImg = shallowRef<HTMLImageElement | null>(null)
const logoPercent = ref(22)
const generated = ref(false)
const generationError = ref('')

const canvasRef = ref<HTMLCanvasElement | null>(null)
const fileRef = ref<HTMLInputElement | null>(null)
let renderSequence = 0
let renderTimer = 0

const levelLabel: Record<Level, string> = {
  L: 'L 7%',
  M: 'M 15%',
  Q: 'Q 25%',
  H: 'H 30%',
}

/** 常用内容模板:文本/网址/电话/短信/邮件/WiFi/vCard/位置/日程 */
const TPL: Record<string, string> = {
  text: '在这里输入任意文本',
  url: 'https://example.com',
  tel: 'tel:13800138000',
  sms: 'SMSTO:13800138000:你好',
  mailto: 'mailto:someone@example.com?subject=主题&body=邮件内容',
  wifi: 'WIFI:T:WPA;S:WiFi名称;P:密码;;',
  vcard: 'BEGIN:VCARD\nVERSION:3.0\nN:张;三;;;\nFN:张三\nTEL:13800138000\nEMAIL:someone@example.com\nEND:VCARD',
  location: 'geo:31.2304,121.4737',
  event: 'BEGIN:VEVENT\nSUMMARY:活动名称\nDTSTART:20270101T090000\nDTEND:20270101T170000\nLOCATION:活动地点\nEND:VEVENT',
}
const tplKind = ref('url')

function applyTpl(kind: string) {
  tplKind.value = kind
  if (TPL[kind]) text.value = TPL[kind]
}

function onPresetChange(v: number | 'custom') {
  if (typeof v === 'number') size.value = v
}

/** 圆角矩形路径(兼容不支持 ctx.roundRect 的浏览器) */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

/** 在二维码中心绘制图片(白色圆角底板 + 等比缩放 + 圆角裁切) */
function drawLogo(c: HTMLCanvasElement) {
  const img = logoImg.value
  if (!img || !img.width || !img.height) return
  const ctx = c.getContext('2d')
  if (!ctx) return

  const W = c.width
  const box = Math.max(8, Math.round((W * logoPercent.value) / 100))
  const pad = Math.max(3, Math.round(box * 0.12))
  const x = Math.round((W - box) / 2)
  const y = Math.round((W - box) / 2)
  const bgPad = Math.round(box * 0.18)

  ctx.save()
  // 底板,保证二维码模块与图片之间有清晰间隔
  ctx.fillStyle = bg.value
  roundRect(ctx, x - pad, y - pad, box + pad * 2, box + pad * 2, bgPad)
  ctx.fill()

  // 等比缩放,避免图片变形
  const ratio = Math.min(box / img.width, box / img.height)
  const dw = Math.max(1, Math.round(img.width * ratio))
  const dh = Math.max(1, Math.round(img.height * ratio))
  const dx = Math.round(x + (box - dw) / 2)
  const dy = Math.round(y + (box - dh) / 2)

  roundRect(ctx, dx, dy, dw, dh, Math.round(Math.min(dw, dh) * 0.14))
  ctx.clip()
  ctx.drawImage(img, dx, dy, dw, dh)
  ctx.restore()
}

/** 根据当前参数生成预览;用序号忽略并发时已过期的绘制结果 */
async function generate() {
  const c = canvasRef.value
  if (!c) return
  const sequence = ++renderSequence
  const value = text.value.trim()
  if (!value) {
    generated.value = false
    generationError.value = ''
    return
  }
  generationError.value = ''
  try {
    const preview = document.createElement('canvas')
    await QRCode.toCanvas(preview, value, {
      width: size.value,
      margin: margin.value,
      errorCorrectionLevel: logoImg.value ? 'H' : level.value,
      color: { dark: fg.value, light: bg.value },
    })
    if (sequence !== renderSequence) return
    if (!c.getContext('2d')) throw new Error('浏览器无法创建 Canvas 绘图上下文')
    c.width = preview.width
    c.height = preview.height
    c.getContext('2d')?.drawImage(preview, 0, 0)
    drawLogo(c)
    generated.value = true
  } catch (e) {
    if (sequence !== renderSequence) return
    generated.value = false
    generationError.value = `生成失败：${(e as Error).message}`
  }
}

function scheduleGenerate() {
  renderSequence++
  window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(() => void generate(), 80)
}

watch([text, size, margin, level, fg, bg, logoPercent, logoImg], scheduleGenerate)

/** 选择中心图片 */
function pickLogo() {
  fileRef.value?.click()
}

function onLogoChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    ElMessage.warning('请选择图片文件')
    return
  }
  if (file.size > 8 * 1024 * 1024) {
    ElMessage.warning('图片请小于 8MB')
    return
  }
  const reader = new FileReader()
  reader.onerror = () => ElMessage.error('图片读取失败')
  reader.onload = () => {
    const url = String(reader.result ?? '')
    const img = new Image()
    img.onload = () => {
      logoUrl.value = url
      logoImg.value = img
      if (level.value === 'L' || level.value === 'M') level.value = 'H'
      ElMessage.success('已添加中心图片，预览已更新')
    }
    img.onerror = () => ElMessage.error('图片解析失败,请换一张试试')
    img.src = url
  }
  reader.readAsDataURL(file)
}

function removeLogo() {
  logoUrl.value = ''
  logoImg.value = null
  void generate()
}

/** 下载 PNG(始终按当前设置重新生成,避免导出旧图) */
async function downloadPng() {
  if (!text.value.trim()) {
    ElMessage.warning('请先输入二维码内容')
    return
  }
  await generate()
  const c = canvasRef.value
  if (!c || !generated.value) return
  c.toBlob((b) => {
    if (b) downloadBlob(b, `qrcode-${Date.now()}.png`)
  }, 'image/png')
}

/** 下载 SVG(矢量,适合印刷;支持将中心图片嵌入 SVG) */
async function downloadSvg() {
  const value = text.value.trim()
  if (!value) {
    ElMessage.warning('请先输入二维码内容')
    return
  }
  try {
    let svg = await QRCode.toString(value, {
      type: 'svg',
      width: size.value,
      margin: margin.value,
      errorCorrectionLevel: logoImg.value ? 'H' : level.value,
      color: { dark: fg.value, light: bg.value },
    })
    if (logoUrl.value) {
      const viewBox = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/i)
      if (viewBox) {
        const width = Number(viewBox[1])
        const height = Number(viewBox[2])
        const box = Math.min(width, height) * (logoPercent.value / 100)
        const pad = box * 0.14
        const x = (width - box) / 2
        const y = (height - box) / 2
        const radius = box * 0.16
        const overlay = `<rect x="${x - pad}" y="${y - pad}" width="${box + pad * 2}" height="${box + pad * 2}" rx="${radius}" fill="${bg.value}"/><image href="${logoUrl.value}" x="${x}" y="${y}" width="${box}" height="${box}" preserveAspectRatio="xMidYMid meet"/>`
        svg = svg.replace('</svg>', `${overlay}</svg>`)
      }
    }
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `qrcode-${Date.now()}.svg`)
  } catch (e) {
    ElMessage.error(`导出失败: ${(e as Error).message}`)
  }
}

/* ---------------------------- 批量生成 ---------------------------- */
const batchText = ref('https://example.com/page/1\nhttps://example.com/page/2\nhttps://example.com/page/3')
const batchBusy = ref(false)
const batchProgress = ref('')
const batchContents = computed(() => batchText.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG 图片导出失败')), 'image/png')
  })
}

async function downloadBatchZip() {
  const contents = batchContents.value
  if (!contents.length) {
    ElMessage.warning('请至少输入一条内容，每行生成一个二维码')
    return
  }
  if (contents.length > 100) {
    ElMessage.warning('单次最多生成 100 个二维码，请分批处理')
    return
  }
  if (contents.some((value) => value.length > 2000)) {
    ElMessage.warning('单条内容请控制在 2000 个字符以内')
    return
  }

  batchBusy.value = true
  const entries: ZipEntry[] = []
  try {
    const canvas = document.createElement('canvas')
    const outputSize = Math.min(size.value, 512)
    for (let i = 0; i < contents.length; i++) {
      await QRCode.toCanvas(canvas, contents[i], {
        width: outputSize,
        margin: margin.value,
        errorCorrectionLevel: logoImg.value ? 'H' : level.value,
        color: { dark: fg.value, light: bg.value },
      })
      drawLogo(canvas)
      const blob = await canvasToBlob(canvas)
      entries.push({ name: `qrcode-${String(i + 1).padStart(3, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) })
      batchProgress.value = `正在生成二维码 ${i + 1} / ${contents.length}`
      if (i % 3 === 2) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    const csvEscape = (value: string) => `"${value.replace(/"/g, '""')}"`
    const manifest = ['序号,文件名,二维码内容', ...contents.map((value, i) =>
      `${i + 1},${csvEscape(`qrcode-${String(i + 1).padStart(3, '0')}.png`)},${csvEscape(value)}`,
    )].join('\r\n')
    entries.push({ name: '二维码清单.csv', data: new TextEncoder().encode(`\ufeff${manifest}`) })
    batchProgress.value = '正在打包 ZIP…'
    const zip = await buildZipAsync(entries, (done, total) => {
      batchProgress.value = `正在打包 ${done} / ${total}`
    })
    downloadBlob(zip, `qrcodes-${contents.length}-${Date.now()}.zip`)
    ElMessage.success(`已打包 ${contents.length} 个二维码及清单`)
  } catch (e) {
    ElMessage.error(`批量生成失败: ${(e as Error).message}`)
  } finally {
    batchBusy.value = false
    batchProgress.value = ''
  }
}

function reset() {
  text.value = 'https://example.com'
  tplKind.value = 'url'
  sizePreset.value = 400
  size.value = 400
  margin.value = 3
  level.value = 'H'
  fg.value = '#111111'
  bg.value = '#ffffff'
  logoUrl.value = ''
  logoImg.value = null
  logoPercent.value = 22
  void generate()
}

/* ------------------------------ 解析 ------------------------------ */
const decodeCanvasUrl = ref('')
const decodeResult = ref('')
const decodeBusy = ref(false)

/** 依次尝试原始尺寸与放大后的采样,提高小码识别率 */
async function onDecodeFile(f: File) {
  decodeBusy.value = true
  decodeResult.value = ''
  try {
    const img = await loadImage(f)
    const tryAttempt = (scale: number): string | null => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth * scale
      c.height = img.naturalHeight * scale
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, c.width, c.height)
      const data = ctx.getImageData(0, 0, c.width, c.height)
      const code = jsQR(data.data, c.width, c.height)
      decodeCanvasUrl.value = c.toDataURL('image/png')
      return code?.data ?? null
    }
    const hit = tryAttempt(1) ?? tryAttempt(2) ?? tryAttempt(3)
    if (hit) {
      decodeResult.value = hit
      ElMessage.success('解码成功')
    } else {
      ElMessage.warning('未识别出二维码')
    }
  } catch (e) {
    ElMessage.error(`解析失败: ${(e as Error).message}`)
  } finally {
    decodeBusy.value = false
  }
}

/** on-change 统一包装(模板内不便写泛型注解) */
const onUploadChange = (f: UploadFile) => void onDecodeFile(f.raw as File)

const decodeIsUrl = computed(() => /^https?:\/\//i.test(decodeResult.value.trim()))

function hexLuminance(hex: string): number {
  const normalized = hex.replace('#', '')
  if (!/^[\da-f]{6}$/i.test(normalized)) return 0
  const channels = [0, 2, 4].map((i) => parseInt(normalized.slice(i, i + 2), 16) / 255)
  const linear = channels.map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

const lowContrast = computed(() => {
  const light = Math.max(hexLuminance(fg.value), hexLuminance(bg.value))
  const dark = Math.min(hexLuminance(fg.value), hexLuminance(bg.value))
  return (light + 0.05) / (dark + 0.05) < 4.5
})

function copyResult() {
  if (!decodeResult.value) return
  copyText(decodeResult.value)
  ElMessage.success('已复制')
}

function openResult() {
  const url = decodeResult.value.trim()
  if (!/^https?:\/\//i.test(url)) {
    ElMessage.warning('结果不是可打开的网址')
    return
  }
  window.open(url, '_blank', 'noopener')
}

onMounted(() => {
  void generate()
})

onBeforeUnmount(() => window.clearTimeout(renderTimer))
</script>

<template>
  <ToolPage>
    <template #title>二维码生成</template>
    <template #desc>
      本地生成、批量打包与解析二维码;支持常见内容模板、颜色 / Logo 美化及 PNG / SVG / ZIP 导出,图片不上传。
    </template>

    <el-tabs v-model="tab" class="qr-tabs">
      <el-tab-pane label="生成二维码" name="generate">
        <el-row :gutter="16">
          <el-col :span="10" :xs="24" :sm="10">
            <el-card shadow="never">
              <template #header>参数</template>
              <div class="form">
                <div class="lab">内容类型</div>
                <el-radio-group v-model="tplKind" size="small" @change="(v: unknown) => applyTpl(String(v))">
                  <el-radio-button value="text">文本</el-radio-button>
                  <el-radio-button value="url">网址</el-radio-button>
                  <el-radio-button value="tel">电话</el-radio-button>
                  <el-radio-button value="sms">短信</el-radio-button>
                  <el-radio-button value="mailto">邮件</el-radio-button>
                  <el-radio-button value="wifi">WiFi</el-radio-button>
                  <el-radio-button value="vcard">名片</el-radio-button>
                  <el-radio-button value="location">位置</el-radio-button>
                  <el-radio-button value="event">日程</el-radio-button>
                </el-radio-group>

                <div class="lab">内容(链接 / 文本)</div>
                <el-input v-model="text" type="textarea" :rows="5" placeholder="https://example.com" />

                <div class="lab">码制</div>
                <div class="inrow">
                  <el-tag size="small" type="info">QR Code</el-tag>
                  <span class="hint-inline">汉信码 / PDF417 / Data Matrix 暂不支持</span>
                </div>

                <div class="lab">容错率</div>
                <el-radio-group v-model="level" size="small">
                  <el-radio-button v-for="(label, key) in levelLabel" :key="key" :value="key">
                    {{ label }}
                  </el-radio-button>
                </el-radio-group>

                <div class="lab">尺寸</div>
                <el-radio-group
                  v-model="sizePreset"
                  size="small"
                  @change="(v: unknown) => onPresetChange(v as number | 'custom')"
                >
                  <el-radio-button :value="300">300</el-radio-button>
                  <el-radio-button :value="400">400</el-radio-button>
                  <el-radio-button :value="600">600</el-radio-button>
                  <el-radio-button value="custom">自定义</el-radio-button>
                </el-radio-group>
                <template v-if="sizePreset === 'custom'">
                  <div class="lab">宽度 {{ size }} px</div>
                  <el-slider v-model="size" :min="128" :max="1024" size="small" />
                </template>
                <div class="hint">导出为正方形,高度与宽度一致。</div>

                <div class="lab">码边距 {{ margin }} 个色块</div>
                <el-slider v-model="margin" :min="0" :max="10" :step="1" size="small" />

                <div class="lab">前景 / 背景颜色</div>
                <div class="inrow">
                  <el-color-picker v-model="fg" size="small" />
                  <el-color-picker v-model="bg" size="small" />
                  <el-button size="small" text @click="() => { fg = '#111111'; bg = '#ffffff' }">黑白</el-button>
                </div>
                <el-alert
                  v-if="lowContrast"
                  class="contrast-alert"
                  type="warning"
                  :closable="false"
                  title="前景与背景对比度偏低，部分扫码器可能无法识别；建议使用深色码点和浅色背景。"
                />

                <div class="lab">中心图片(可选)</div>
                <div class="inrow">
                  <el-button size="small" :icon="Picture" @click="pickLogo">上传图片</el-button>
                  <img v-if="logoUrl" :src="logoUrl" class="logo-thumb" alt="中心图片" />
                  <el-button v-if="logoUrl" size="small" :icon="Delete" text @click="removeLogo">
                    移除
                  </el-button>
                  <span v-else class="none-tag">未上传</span>
                </div>
                <input ref="fileRef" type="file" accept="image/*" hidden @change="onLogoChange" />
                <template v-if="logoUrl">
                  <div class="lab">图片大小 {{ logoPercent }}%</div>
                  <el-slider v-model="logoPercent" :min="10" :max="35" :step="1" size="small" />
                  <div class="hint">中间有图片时会自动使用 H 级容错,建议不要超过 30%。</div>
                </template>

                <div class="acts">
                  <el-button size="small" :disabled="!generated" @click="downloadPng">下载 PNG</el-button>
                  <el-button size="small" :disabled="!text.trim()" @click="downloadSvg">下载 SVG</el-button>
                  <el-button size="small" text @click="reset">重置</el-button>
                </div>
                <div class="hint">预览会随内容和参数自动更新；带 Logo 的 SVG 也会嵌入中心图片。</div>
              </div>
            </el-card>
          </el-col>

          <el-col :span="14" :xs="24" :sm="14">
            <el-card shadow="never">
              <template #header>预览</template>
              <div class="stage">
                <canvas ref="canvasRef" :class="{ off: !generated }"></canvas>
                <div v-if="!generated" class="placeholder">{{ generationError || '输入内容后自动生成预览' }}</div>
              </div>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>

      <el-tab-pane label="批量生成" name="batch">
        <el-row :gutter="16">
          <el-col :span="14" :xs="24" :sm="14">
            <el-card shadow="never">
              <template #header>批量内容</template>
              <div class="batch-form">
                <div class="hint">每行一条内容，将按当前二维码配色、边距、容错率和 Logo 设置生成 PNG，并打包下载。完全在本机处理，不会上传。</div>
                <el-input
                  v-model="batchText"
                  type="textarea"
                  :rows="14"
                  placeholder="每行输入一条网址或文本"
                />
                <div class="batch-footer">
                  <span>{{ batchContents.length }} / 100 条</span>
                  <span v-if="batchProgress" class="batch-progress">{{ batchProgress }}</span>
                </div>
                <el-button type="primary" :loading="batchBusy" @click="downloadBatchZip">
                  生成并下载 ZIP
                </el-button>
              </div>
            </el-card>
          </el-col>
          <el-col :span="10" :xs="24" :sm="10">
            <el-card shadow="never">
              <template #header>批量设置</template>
              <div class="batch-settings">
                <div class="setting-row"><span>导出尺寸</span><span>{{ Math.min(size, 512) }} × {{ Math.min(size, 512) }} px</span></div>
                <div class="setting-row"><span>容错率</span><span>{{ logoUrl ? 'H（添加 Logo）' : level }}</span></div>
                <div class="setting-row"><span>文件格式</span><span>PNG，ZIP 打包</span></div>
                <div class="setting-row"><span>文件命名</span><span>qrcode-001.png</span></div>
                <el-alert
                  v-if="lowContrast"
                  class="contrast-alert"
                  type="warning"
                  :closable="false"
                  title="当前配色对比度偏低，建议先调整配色。"
                />
                <div class="hint">Logo 及其他样式请在「生成二维码」页设置；批量生成会复用这些参数。ZIP 含每条内容对应的 PNG 与 CSV 清单。单次最多 100 条，每条内容最多 2000 字符。</div>
              </div>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>

      <el-tab-pane label="解析二维码" name="decode">
        <el-card shadow="never" v-loading="decodeBusy">
          <template #header>上传图片</template>
          <el-upload
            drag
            :auto-upload="false"
            :show-file-list="false"
            accept="image/*"
            :on-change="onUploadChange"
          >
            <div class="drop">拖入含二维码的图片,或点击选择</div>
          </el-upload>
        </el-card>

        <el-row v-if="decodeResult || decodeCanvasUrl" :gutter="16" class="mt12">
          <el-col :span="10" :xs="24" :sm="10">
            <el-card shadow="never" :body-style="{ padding: '6px' }">
              <template #header>扫描图</template>
              <img v-if="decodeCanvasUrl" :src="decodeCanvasUrl" class="scan" alt="扫描结果" />
            </el-card>
          </el-col>
          <el-col :span="14" :xs="24" :sm="14">
            <el-card shadow="never">
              <template #header>
                <div class="head">
                  <span>解析结果</span>
                  <div class="inrow">
                    <el-button size="small" :disabled="!decodeIsUrl" @click="openResult">打开链接</el-button>
                    <el-button size="small" type="primary" :icon="CopyDocument" :disabled="!decodeResult" @click="copyResult">
                      复制
                    </el-button>
                  </div>
                </div>
              </template>
              <el-input v-if="decodeResult" type="textarea" :rows="8" :model-value="decodeResult" readonly />
              <el-empty v-else description="尚无结果" />
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>
    </el-tabs>
  </ToolPage>
</template>

<style scoped>
.qr-tabs {
  margin-top: -6px;
}
.form { display: flex; flex-direction: column; }
.lab { font-size: 12px; color: var(--el-text-color-secondary); margin: 10px 0 4px; }
.inrow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.logo-thumb {
  width: 34px; height: 34px; object-fit: cover; border-radius: 8px;
  border: 1px solid var(--el-border-color); background: #fff;
}
.none-tag { font-size: 12px; color: var(--el-text-color-placeholder); }
.hint { font-size: 11px; color: var(--el-text-color-placeholder); line-height: 1.6; margin-top: 4px; }
.hint-inline { font-size: 11px; color: var(--el-text-color-placeholder); }
.contrast-alert { margin-top: 8px; }
.batch-form { display: flex; flex-direction: column; gap: 12px; }
.batch-footer { display: flex; justify-content: space-between; color: var(--el-text-color-secondary); font-size: 12px; }
.batch-progress { color: var(--el-color-primary); }
.batch-settings { display: flex; flex-direction: column; gap: 12px; }
.setting-row { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
.setting-row span:first-child { color: var(--el-text-color-secondary); }
.acts { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
.stage {
  position: relative; display: flex; align-items: center; justify-content: center;
  min-height: 360px; padding: 12px; overflow: auto;
  background: var(--el-fill-color-lighter); border-radius: 8px;
}
.stage canvas { max-width: 100%; height: auto; border-radius: 6px; }
.stage canvas.off { display: none; }
.placeholder { font-size: 12px; color: var(--el-text-color-placeholder); }
.mt12 { margin-top: 12px; }
.drop { padding: 28px 0; color: var(--el-text-color-secondary); font-size: 13px; }
.head { display: flex; justify-content: space-between; align-items: center; }
.scan { width: 100%; border-radius: 6px; }
</style>
