<script setup lang="ts">
/**
 * JSON 生成器(测试数据工厂)
 * 流程:定义 N 条记录 + 每条记录 M 个字段(字段类型可选) → 生成数组 JSON。
 * 支持类型:string / uuid / 数字区间 / 布尔 / 邮箱 / 姓名 / 手机(零长度可选)等。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { v4 as uuidv4 } from 'uuid'
import ToolPage from '@/components/ToolPage.vue'
import { copyText, downloadText } from '@/utils/common'

/** 单个字段定义 */
interface FieldSpec {
  key: string
  type:
    | 'string'
    | 'uuid'
    | 'int'
    | 'float'
    | 'bool'
    | 'email'
    | 'name'
    | 'phone'
    | 'date'
    | 'ip'
    | 'arrayTokens'
  min: number
  max: number
  /** string 类型的候选池,逗号分隔 */
  strsText: string
}

const lastNames = ['张', '王', '李', '赵', '刘', '陈', '杨', '黄', '周', '吴']
const firstNames = ['伟', '芳', '娜', '敏', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超']

const records = ref(20)
const seed = ref('')
const exportFormat = ref<'json' | 'csv' | 'sql'>('json')
const fields = ref<FieldSpec[]>([
  { key: 'id', type: 'uuid', min: 0, max: 0, strsText: '' },
  { key: 'name', type: 'name', min: 0, max: 0, strsText: '' },
  { key: 'email', type: 'email', min: 0, max: 0, strsText: '' },
  { key: 'age', type: 'int', min: 18, max: 60, strsText: '' },
  { key: 'vip', type: 'bool', min: 0, max: 0, strsText: '' },
])

/** 区间随机整数 */
function hashSeed(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}

function randomFor(recordIndex: number, fieldIndex: number, itemIndex = 0): () => number {
  if (!seed.value.trim()) return Math.random
  let state = (hashSeed(seed.value) ^ Math.imul(recordIndex + 1, 0x9e3779b1) ^ Math.imul(fieldIndex + 1, 0x85ebca6b) ^ Math.imul(itemIndex + 1, 0xc2b2ae35)) >>> 0
  return () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(min: number, max: number, random: () => number): number {
  return Math.floor(random() * (max - min + 1)) + min
}

/** 区间随机浮点(保留 2 位) */
function randFloat(min: number, max: number, random: () => number): number {
  return Math.round((random() * (max - min) + min) * 100) / 100
}

/** 按字段类型产出单个值 */
function makeValue(f: FieldSpec, recordIndex: number, fieldIndex: number): unknown {
  const random = randomFor(recordIndex, fieldIndex)
  switch (f.type) {
    case 'string': {
      const pool = f.strsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean)
      return pool.length ? pool[randInt(0, pool.length - 1, random)] : ''
    }
    case 'uuid':
      if (!seed.value.trim()) return uuidv4()
      return `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (c) => {
        const r = Math.floor(random() * 16)
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })
    case 'int':
      return randInt(f.min, Math.max(f.min, f.max), random)
    case 'float':
      return randFloat(f.min, Math.max(f.min, f.max), random)
    case 'bool':
      return random() < 0.5
    case 'email':
      return `${['tom', 'amy', 'jack', 'lucy'][randInt(0, 3, random)]}${randInt(1, 999, random)}@example.com`
    case 'name':
      return `${lastNames[randInt(0, lastNames.length - 1, random)]}${firstNames[randInt(0, firstNames.length - 1, random)]}`
    case 'phone':
      return `138${String(randInt(10000000, 99999999, random))}`
    case 'date':
      return new Date((seed.value.trim() ? Date.UTC(2025, 0, 1) : Date.now()) - randInt(0, 3650, random) * 86400000).toISOString().slice(0, 10)
    case 'ip': {
      return `${randInt(1, 255, random)}.${randInt(0, 255, random)}.${randInt(0, 255, random)}.${randInt(1, 254, random)}`
    }
    case 'arrayTokens':
      return Array.from({ length: randInt(3, 6, random) }, (_, index) => randomFor(recordIndex, fieldIndex, index)().toString(36).slice(2, 8))
  }
}

/** 生成结果数组 */
const generated = computed(() => {
  const n = Math.max(1, Math.min(5000, records.value))
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < n; i++) {
    const row: Record<string, unknown> = {}
    for (let fieldIndex = 0; fieldIndex < fields.value.length; fieldIndex++) {
      const f = fields.value[fieldIndex]
      row[f.key.trim() || `field${fieldIndex + 1}`] = makeValue(f, i, fieldIndex)
    }
    out.push(row)
  }
  return out
})

/** 格式化后的 JSON */
const pretty = computed(() => JSON.stringify(generated.value, null, 2))

function addField() {
  fields.value.push({
    key: `field${fields.value.length + 1}`,
    type: 'string',
    min: 0,
    max: 0,
    strsText: '选项A,选项B,选项C',
  })
}

function removeField(idx: number) {
  fields.value.splice(idx, 1)
}

async function copyIt() {
  await copyText(pretty.value) && ElMessage.success('已复制 JSON')
}
function downloadIt() {
  if (exportFormat.value === 'csv') {
    const rows = generated.value
    const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    const quote = (value: unknown) => `"${String(value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value).replace(/"/g, '""')}"`
    downloadText([keys.map(quote).join(','), ...rows.map((row) => keys.map((key) => quote(row[key])).join(','))].join('\r\n'), 'mock-data.csv', 'text/csv;charset=utf-8')
  } else if (exportFormat.value === 'sql') {
    const rows = generated.value
    const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    const quoteId = (key: string) => `\`${key.replace(/`/g, '``')}\``
    const sqlValue = (value: unknown) => value == null ? 'NULL' : typeof value === 'number' || typeof value === 'boolean' ? String(value) : `'${String(typeof value === 'object' ? JSON.stringify(value) : value).replace(/'/g, "''")}'`
    const sql = rows.map((row) => `INSERT INTO \`mock_data\` (${keys.map(quoteId).join(', ')}) VALUES (${keys.map((key) => sqlValue(row[key])).join(', ')});`).join('\n')
    downloadText(sql, 'mock-data.sql', 'application/sql;charset=utf-8')
  } else downloadText(pretty.value, 'mock-data.json', 'application/json')
}
</script>

<template>
  <ToolPage>
    <template #title>JSON 生成器</template>
    <template #desc>自定义字段模板批量生成测试数据;支持固定随机种子复现结果,并导出 JSON / CSV / SQL。</template>

    <el-card shadow="never">
      <template #header>
        <div class="head-row">
          <span>字段模板</span>
          <div>
            <el-input-number v-model="records" :min="1" :max="5000" size="small" style="width: 120px" />
            <span class="muted" style="margin-left: 6px">条</span>
            <el-input v-model="seed" size="small" placeholder="随机种子(可选)" style="width: 150px; margin-left: 8px" />
            <el-button size="small" type="primary" class="ml8" @click="addField">+ 加字段</el-button>
          </div>
        </div>
      </template>

      <!-- 字段行 -->
      <div class="field-rows">
        <div v-for="(f, i) in fields" :key="i" class="field-row">
          <el-input v-model="f.key" placeholder="字段名" size="small" style="width: 160px" />
          <el-select v-model="f.type" size="small" style="width: 130px">
            <el-option value="string" label="字符串(候选)" />
            <el-option value="uuid" label="UUID" />
            <el-option value="int" label="整数(区间)" />
            <el-option value="float" label="浮点(区间)" />
            <el-option value="bool" label="布尔" />
            <el-option value="email" label="邮箱" />
            <el-option value="name" label="中文姓名" />
            <el-option value="phone" label="手机号" />
            <el-option value="date" label="日期(近10年)" />
            <el-option value="ip" label="IPv4" />
            <el-option value="arrayTokens" label="字符串数组" />
          </el-select>
          <template v-if="f.type === 'int' || f.type === 'float'">
            <span class="muted">min</span>
            <el-input-number v-model="f.min" size="small" style="width: 90px" />
            <span class="muted">max</span>
            <el-input-number v-model="f.max" size="small" style="width: 90px" />
          </template>
          <template v-if="f.type === 'string'">
            <el-input
              v-model="f.strsText"
              placeholder="候选用英文逗号分隔,如 A,B,C"
              size="small"
              class="flex1"
            />
          </template>
          <el-button size="small" type="danger" text @click="removeField(i)">删除</el-button>
        </div>
      </div>
    </el-card>

    <el-card shadow="never" class="mt16">
      <template #header>
        <div class="head-row">
          <span>生成结果({{ generated.length }} 条)</span>
          <div>
            <el-button size="small" type="primary" @click="copyIt">复制</el-button>
            <el-select v-model="exportFormat" size="small" style="width: 100px; margin-right: 8px">
              <el-option value="json" label="JSON" />
              <el-option value="csv" label="CSV" />
              <el-option value="sql" label="SQL" />
            </el-select>
            <el-button size="small" @click="downloadIt">下载 .{{ exportFormat }}</el-button>
          </div>
        </div>
      </template>
      <div class="output-box mono" style="max-height: 380px">{{ pretty }}</div>
    </el-card>
  </ToolPage>
</template>

<style scoped>
.head-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.ml8 {
  margin-left: 12px;
}
.field-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.flex1 {
  flex: 1;
  min-width: 160px;
}
</style>
