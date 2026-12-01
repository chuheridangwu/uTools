<script setup lang="ts">
/**
 * 哈希生成器
 * MD5 / SHA-1 / SHA-256 / SHA-512 摘要计算 + HMAC-SHA256 加盐,基于 crypto-js。
 * 额外支持选择任意文件在本地计算摘要(分块读取,不整文件进内存、不上传)。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import CryptoJS from 'crypto-js/core'
import 'crypto-js/lib-typedarrays'
import MD5 from 'crypto-js/md5'
import SHA1 from 'crypto-js/sha1'
import SHA256 from 'crypto-js/sha256'
import SHA512 from 'crypto-js/sha512'
import HmacSHA256 from 'crypto-js/hmac-sha256'
import ToolPage from '@/components/ToolPage.vue'
import { copyText, downloadText, formatSize } from '@/utils/common'

const input = ref('')
const hmacKey = ref('')

const md5 = computed(() => input.value ? MD5(input.value).toString() : '')
const sha1 = computed(() => input.value ? SHA1(input.value).toString() : '')
const sha256 = computed(() => input.value ? SHA256(input.value).toString() : '')
const sha512 = computed(() => input.value ? SHA512(input.value).toString() : '')
const hmac = computed(() => (input.value && hmacKey.value ? HmacSHA256(input.value, hmacKey.value).toString() : ''))

const all = computed(() => [
  { name: 'MD5', value: md5.value },
  { name: 'SHA-1', value: sha1.value },
  { name: 'SHA-256', value: sha256.value },
  { name: 'SHA-512', value: sha512.value },
  ...(hmac.value ? [{ name: 'HMAC-SHA256', value: hmac.value }] : []),
])

function copyAll() {
  copyText(all.value.map((a) => `${a.name}: ${a.value}`).join('\n'))
  ElMessage.success('已复制全部摘要')
}

function downloadAll() {
  downloadText('hashes.txt', all.value.map((a) => `${a.name}: ${a.value}`).join('\n'))
}

/* ------------------------------ 文件摘要 ------------------------------ */
const fileRef = ref<HTMLInputElement>()
const pickedFile = ref<File | null>(null)
const fileHashes = ref<{ name: string; value: string }[]>([])
const fileBusy = ref(false)
const fileProgress = ref(0)

type Hasher = ReturnType<typeof CryptoJS.algo.MD5.create>

function pickFile() {
  fileRef.value?.click()
}

async function onFile(e: Event) {
  const inputEl = e.target as HTMLInputElement
  const f = inputEl.files?.[0] ?? null
  inputEl.value = '' // 先快照再清空,避免 Blink 连带清空 FileList
  if (!f) return
  pickedFile.value = f
  fileHashes.value = []
  fileBusy.value = true
  fileProgress.value = 0
  try {
    const hashers: Record<string, Hasher> = {
      MD5: CryptoJS.algo.MD5.create(),
      'SHA-1': CryptoJS.algo.SHA1.create(),
      'SHA-256': CryptoJS.algo.SHA256.create(),
      'SHA-512': CryptoJS.algo.SHA512.create(),
    }
    const CHUNK = 4 * 1024 * 1024
    for (let offset = 0; offset < f.size; offset += CHUNK) {
      const buf = await f.slice(offset, Math.min(offset + CHUNK, f.size)).arrayBuffer()
      const wordArray = CryptoJS.lib.WordArray.create(buf)
      for (const hasher of Object.values(hashers)) hasher.update(wordArray.clone())
      fileProgress.value = Math.round(Math.min(1, (offset + CHUNK) / f.size) * 100)
      // 让出主线程,大文件时进度条才能刷新
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    fileHashes.value = Object.entries(hashers).map(([name, hasher]) => ({
      name,
      value: hasher.finalize().toString(),
    }))
    ElMessage.success('文件摘要计算完成')
  } catch (err) {
    console.warn('[hash] 读取文件失败:', err)
    ElMessage.error('读取文件失败,请重试')
  } finally {
    fileBusy.value = false
  }
}
</script>

<template>
  <ToolPage>
    <template #title>哈希生成器</template>
    <template #desc>一次输入得到 MD5、SHA-1/256/512 摘要与 HMAC-SHA256,本地计算,不用后端。</template>

    <el-card shadow="never">
      <template #header>
        <div class="head">
          <span>输入</span>
          <div>
            <el-button size="small" @click="copyAll">复制全部</el-button>
            <el-button size="small" @click="downloadAll">导出 TXT</el-button>
          </div>
        </div>
      </template>
      <el-input v-model="input" type="textarea" :rows="4" class="mono" placeholder="粘贴要计算摘要的文本…" />

      <div v-for="h in all" :key="h.name" class="row">
        <span class="hlabel" :class="{ hl: h.name === 'HMAC-SHA256' }">{{ h.name }}</span>
        <code class="mono hval">{{ h.value }}</code>
        <el-button size="small" text type="primary" @click="h.value && copyText(h.value)">复制</el-button>
      </div>
    </el-card>

    <el-card shadow="never" class="mt12">
      <template #header>HMAC 加盐(SHA-256)</template>
      <el-input v-model="hmacKey" size="small" placeholder="输入 HMAC 密钥(可选)" class="mono" style="max-width: 320px" />
    </el-card>

    <el-card shadow="never" class="mt12">
      <template #header>
        <div class="head">
          <span>文件摘要</span>
          <div>
            <el-button size="small" :loading="fileBusy" @click="pickFile">选择文件</el-button>
            <input ref="fileRef" type="file" hidden @change="onFile" />
          </div>
        </div>
      </template>
      <div v-if="pickedFile" class="file-meta">
        <span class="file-name">{{ pickedFile.name }}</span>
        <span class="file-size">{{ formatSize(pickedFile.size) }}</span>
      </div>
      <el-progress v-if="fileBusy" :percentage="fileProgress" :stroke-width="5" class="mt8" />
      <div v-for="h in fileHashes" :key="h.name" class="row">
        <span class="hlabel">{{ h.name }}</span>
        <code class="mono hval">{{ h.value }}</code>
        <el-button size="small" text type="primary" @click="copyText(h.value)">复制</el-button>
      </div>
      <div v-if="!pickedFile" class="hint">
        选择任意文件,在本地计算 MD5 / SHA-1 / SHA-256 / SHA-512;文件不会上传,支持大文件分块读取。
      </div>
      <div v-else-if="!fileBusy && !fileHashes.length" class="hint">没有读到文件内容,请重新选择。</div>
    </el-card>
  </ToolPage>
</template>

<style scoped>
.mt8 { margin-top: 8px; }
.mt12 { margin-top: 12px; }
.head { display: flex; justify-content: space-between; align-items: center; }
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-top: 1px dashed var(--card-border);
}
.hlabel {
  width: 110px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-color-primary);
  flex-shrink: 0;
}
.hval {
  flex: 1;
  font-size: 12.5px;
  word-break: break-all;
  background: var(--el-fill-color-lighter);
  padding: 6px 10px;
  border-radius: 6px;
}
.file-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  margin-bottom: 4px;
}
.file-name { font-weight: 600; word-break: break-all; }
.file-size { color: var(--el-text-color-secondary); }
.hint { font-size: 12.5px; color: var(--el-text-color-secondary); line-height: 1.7; }
</style>
