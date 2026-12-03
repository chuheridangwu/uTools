<script setup lang="ts">
/**
 * 代码生成器
 * 输入 JSON 样例 → 生成 TypeScript 接口 / Vue3 组件 / Python 类 / SQL 建表 / Markdown 表格。
 * 推断规则:typeof 类型递归嵌套,数组取第一个元素的结构。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import ToolPage from '@/components/ToolPage.vue'
import { copyText, downloadText } from '@/utils/common'

type Target = 'ts' | 'vue' | 'python' | 'sql' | 'markdown' | 'json-schema'

const input = ref('')

/** 填入 JSON 示例数据 */
function fillSample() {
  input.value = '{\n  "name": "tom",\n  "age": 18,\n  "vip": true,\n  "tags": ["a", "b"],\n  "profile": { "city": "上海" }\n}'
}
const target = ref<Target>('ts')
const rootName = ref('Item')
const output = ref('')
const sqlDialect = ref<'sqlite' | 'mysql' | 'postgres'>('sqlite')

/** 驼峰转换:key.fmt → KeyFmt */
function pascal(s: string): string {
  return s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('') || 'Field'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeTypeName(value: string): string {
  const name = pascal(value)
  return /^\d/.test(name) ? `T${name}` : name || 'Root'
}

function propertyName(value: string): string {
  return /^[$A-Z_a-z][$\w]*$/.test(value) ? value : JSON.stringify(value)
}

function primitiveType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'unknown[]'
  if (typeof value === 'object') return 'Record<string, unknown>'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return typeof value
  return 'unknown'
}

/** 合并同一数组中的所有对象样本,避免只看第一个元素而漏字段/误判可选字段。 */
function genInterfaces(name: string, samples: unknown[], out: string[], seen = new Set<string>()): void {
  const objects = samples.filter(isRecord)
  if (!objects.length || seen.has(name)) return
  seen.add(name)
  const keys = [...new Set(objects.flatMap((obj) => Object.keys(obj)))]
  const props: string[] = []
  for (const key of keys) {
    const values = objects.filter((obj) => Object.prototype.hasOwnProperty.call(obj, key)).map((obj) => obj[key])
    const childName = safeTypeName(`${name}_${key}`)
    const type = inferTsType(values, childName, out, seen)
    props.push(`  /** 字段: ${key} */\n  ${propertyName(key)}${values.length < objects.length ? '?' : ''}: ${type}`)
  }
  out.push(`export interface ${name} {\n${props.join('\n')}\n}`)
}

function inferTsType(values: unknown[], childName: string, out: string[], seen: Set<string>): string {
  const types = new Set<string>()
  const objectSamples: unknown[] = []
  for (const value of values) {
    if (isRecord(value)) {
      objectSamples.push(value)
      types.add(childName)
    } else if (Array.isArray(value)) {
      const elements = value
      if (!elements.length) {
        types.add('unknown[]')
        continue
      }
      const elementType = inferTsType(elements, `${childName}Item`, out, seen)
      types.add(`Array<${elementType}>`)
    } else types.add(primitiveType(value))
  }
  if (objectSamples.length) genInterfaces(childName, objectSamples, out, seen)
  return [...types].sort().join(' | ') || 'unknown'
}

function genTs(samples: unknown[], rootIsArray: boolean): string {
  const out: string[] = []
  const name = safeTypeName(rootName.value)
  genInterfaces(name, samples, out)
  if (rootIsArray) out.push(`export type ${name}List = ${name}[]`)
  return out.join('\n\n')
}

function genVue(samples: unknown[]): string {
  const obj = Object.assign({}, ...samples.filter(isRecord))
  const typeDefs: string[] = []
  const rowProps = Object.keys(obj).map((key) => {
    const values = samples.filter(isRecord).filter((sample) => key in sample).map((sample) => sample[key])
    const type = inferTsType(values, safeTypeName(`Row_${key}`), typeDefs, new Set())
    return `  ${propertyName(key)}${values.length < samples.length ? '?' : ''}: ${type}`
  })
  const cols = Object.keys(obj)
    .map((k) => `  { prop: ${JSON.stringify(k)}, label: ${JSON.stringify(k)} },`)
    .join('\n')
  return `<!-- 由 uTools 代码生成器输出,基于 el-table 快速展示对象数组 -->
<script setup lang="ts">
import { ref } from 'vue'

interface Row {
${rowProps.join('\n')}
}

${typeDefs.join('\n\n')}

/** 表格数据示例 */
const rows = ref<Row[]>([])

/** 列定义 */
const columns = [
${cols}
]
<\/script>

<template>
  <el-table :data="rows" border stripe>
    <el-table-column
      v-for="c in columns"
      :key="c.prop"
      :prop="c.prop"
      :label="c.label"
    />
  </el-table>
</template>
`
}

function genPython(samples: unknown[]): string {
  const objects = samples.filter(isRecord)
  const keys = [...new Set(objects.flatMap((obj) => Object.keys(obj)))]
  const required = keys.filter((key) => objects.every((obj) => key in obj))
  const optional = keys.filter((key) => !required.includes(key))
  const lines: string[] = [`@dataclass`, `class ${safeTypeName(rootName.value)}:`, `    """自动生成数据模型"""`]
  for (const key of [...required, ...optional]) {
    const values = objects.filter((obj) => key in obj).map((obj) => obj[key])
    const types = new Set(values.map((value) => {
      if (Array.isArray(value)) return `list[${genPythonTypeTag(value)}]`
      if (isRecord(value)) return 'dict[str, Any]'
      if (value === null) return 'None'
      return ({ string: 'str', number: 'float', boolean: 'bool' } as Record<string, string>)[typeof value] ?? 'Any'
    }))
    if (optional.includes(key)) types.add('None')
    const defaultValue = values.some((value) => value === null) ? ' = None' : ''
    lines.push(`    ${pythonIdentifier(key)}: ${[...types].sort().join(' | ') || 'Any'}${defaultValue}`)
  }
  return 'from dataclasses import dataclass\nfrom typing import Any\n\n' + lines.join('\n')
}

const PYTHON_KEYWORDS = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '))
function pythonIdentifier(value: string): string {
  let name = value.replace(/[^A-Za-z0-9_]/g, '_') || 'field'
  if (/^\d/.test(name)) name = `_${name}`
  if (PYTHON_KEYWORDS.has(name)) name += '_'
  return name
}

function genPythonTypeTag(values: unknown[]): string {
  if (!values.length) return 'Any'
  const tags = new Set(values.map((v) => {
    if (Array.isArray(v)) return `list[${genPythonTypeTag(v)}]`
    if (isRecord(v)) return 'dict[str, Any]'
    if (v === null) return 'None'
    return ({ string: 'str', number: 'float', boolean: 'bool' } as Record<string, string>)[typeof v] ?? 'Any'
  }))
  return [...tags].sort().join(' | ')
}

function genSql(samples: unknown[]): string {
  const objects = samples.filter(isRecord)
  const obj = Object.assign({}, ...objects)
  const quote = sqlDialect.value === 'mysql'
    ? (name: string) => `\`${name.replace(/`/g, '``')}\``
    : (name: string) => `"${name.replace(/"/g, '""')}"`
  const table = quote(`${pythonIdentifier(rootName.value).toLowerCase()}s`)
  const idColumn = sqlDialect.value === 'mysql'
    ? `  ${quote('id')} INT AUTO_INCREMENT PRIMARY KEY`
    : sqlDialect.value === 'postgres'
      ? `  ${quote('id')} SERIAL PRIMARY KEY`
      : `  ${quote('id')} INTEGER PRIMARY KEY AUTOINCREMENT`
  const hasIdColumn = Object.keys(obj).some((key) => key.toLowerCase() === 'id')
  const cols: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    const values = objects.filter((record) => k in record).map((record) => record[k]).filter((value) => value !== null)
    const kinds = new Set(values.map((value) => Array.isArray(value) || isRecord(value) ? 'object' : typeof value))
    let t = 'TEXT'
    if (kinds.size === 1 && kinds.has('number')) {
      const nums = values.filter((value): value is number => typeof value === 'number')
      t = nums.some((value) => !Number.isInteger(value)) ? (sqlDialect.value === 'sqlite' ? 'REAL' : 'DOUBLE PRECISION') : (sqlDialect.value === 'postgres' ? 'BIGINT' : 'INTEGER')
    }
    else if (typeof v === 'boolean') t = 'BOOLEAN'
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) t = 'DATE'
    if (kinds.size > 1 || kinds.has('object')) t = 'TEXT'
    cols.push(`  ${quote(k)} ${t}`)
  }
  return [
    `-- 自动生成的建表语句`,
    `CREATE TABLE ${table} (`,
    hasIdColumn ? '' : idColumn + (cols.length ? ',' : ''),
    cols.join(',\n'),
    `);`,
  ].filter(Boolean).join('\n')
}

function schemaType(values: unknown[]): Record<string, unknown> {
  const types = new Set<string>()
  for (const value of values) {
    if (value === null) types.add('null')
    else if (Array.isArray(value)) types.add('array')
    else if (isRecord(value)) types.add('object')
    else types.add(typeof value === 'number' ? 'number' : typeof value)
  }
  if (types.size !== 1) return { anyOf: [...types].sort().map((type) => schemaTypeFor(type, values)) }
  return schemaTypeFor([...types][0] ?? 'null', values)
}

function schemaTypeFor(type: string, values: unknown[]): Record<string, unknown> {
  if (type === 'object') {
    const records = values.filter(isRecord)
    const keys = [...new Set(records.flatMap((record) => Object.keys(record)))]
    const properties: Record<string, unknown> = {}
    for (const key of keys) {
      const present = records.filter((record) => Object.prototype.hasOwnProperty.call(record, key)).map((record) => record[key])
      properties[key] = schemaType(present)
    }
    return { type: 'object', properties, ...(keys.length ? { required: keys.filter((key) => records.every((record) => key in record)) } : {}), additionalProperties: false }
  }
  if (type === 'array') {
    const items = values.filter(Array.isArray).flatMap((value) => value as unknown[])
    return { type: 'array', items: items.length ? schemaType(items) : {} }
  }
  return { type }
}

function genJsonSchema(samples: unknown[], rootIsArray: boolean): string {
  const schema = rootIsArray ? { type: 'array', items: schemaType(samples) } : schemaType(samples)
  return JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...schema, title: rootName.value }, null, 2)
}

function genMarkdown(obj: Record<string, unknown>): string {
  const rows = Object.entries(obj).map(
    ([k, v]) => `| \`${k.replace(/\|/g, '\\|')}\` | ${typeof v} | ${String(JSON.stringify(v)).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').slice(0, 40)} |`,
  )
  return [`| 字段 | 类型 | 示例值 |`, `| --- | --- | --- |`, ...rows].join('\n')
}

function generate() {
  try {
    const parsed: unknown = JSON.parse(input.value)
    const rootIsArray = Array.isArray(parsed)
    const samples = Array.isArray(parsed) ? parsed : [parsed]
    const records = samples.filter(isRecord)
    if (!records.length) {
      ElMessage.warning('请输入对象或对象数组样例')
      return
    }
    const obj = Object.assign({}, ...records)
    switch (target.value) {
      case 'ts':
        output.value = genTs(records, rootIsArray)
        break
      case 'vue':
        output.value = genVue(records)
        break
      case 'python':
        output.value = genPython(records)
        break
      case 'sql':
        output.value = genSql(records)
        break
      case 'markdown':
        output.value = genMarkdown(obj)
        break
      case 'json-schema':
        output.value = genJsonSchema(records, rootIsArray)
        break
    }
    ElMessage.success('生成完成')
  } catch (e) {
    ElMessage.error(`JSON 解析失败: ${(e as Error).message}`)
  }
}
</script>

<template>
  <ToolPage>
    <template #title>代码生成器</template>
    <template #desc>从单个对象或对象数组样例推断 TypeScript / Vue3 / Python / SQL / Markdown / JSON Schema;会合并数组元素字段并标注可选字段。</template>

    <el-row :gutter="16">
      <el-col :span="11">
        <el-card shadow="never">
          <template #header>输入样例 JSON</template>
          <el-input v-model="rootName" size="small" style="width: 140px" class="mb8" placeholder="根名">
            <template #prepend>类型名</template>
          </el-input>
          <el-input
            v-model="input"
            type="textarea"
            :rows="16"
            class="mono"
            placeholder='{"name":"tom","age":18,"tags":["a"]}'
          />
          <div class="mt8">
            <el-button size="small" @click="() => (input = '')">清空</el-button>
            <el-button size="small" @click="fillSample">示例</el-button>
          </div>
        </el-card>
      </el-col>
      <el-col :span="13">
        <el-card shadow="never">
          <template #header>
            <div class="head-row">
              <el-radio-group v-model="target" size="small">
                <el-radio-button value="ts">TypeScript</el-radio-button>
                <el-radio-button value="vue">Vue3</el-radio-button>
                <el-radio-button value="python">Python</el-radio-button>
                <el-radio-button value="sql">SQL</el-radio-button>
                <el-radio-button value="markdown">Markdown</el-radio-button>
                <el-radio-button value="json-schema">JSON Schema</el-radio-button>
              </el-radio-group>
              <el-select v-if="target === 'sql'" v-model="sqlDialect" size="small" style="width: 120px; margin-left: 8px">
                <el-option value="sqlite" label="SQLite" />
                <el-option value="mysql" label="MySQL" />
                <el-option value="postgres" label="PostgreSQL" />
              </el-select>
              <div>
                <el-button size="small" type="primary" @click="generate">生成</el-button>
                <el-button size="small" @click="copyText(output)">复制</el-button>
              </div>
            </div>
          </template>
          <div class="output-box mono" style="min-height: 320px; max-height: 460px">{{ output || '点击「生成」后这里显示结果' }}</div>
        </el-card>
      </el-col>
    </el-row>
  </ToolPage>
</template>

<style scoped>
.head-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.mb8 {
  margin-bottom: 8px;
}
</style>
