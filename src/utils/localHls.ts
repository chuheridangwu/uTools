/**
 * 本地 HLS(m3u8) 播放列表整理工具
 *
 * 浏览器无法把 m3u8 里的相对路径映射到本地选择的文件,这里先解析播放列表,
 * 把引用的本地切片 / 密钥 / 初始化分片找出来,并改写为简单的扁平文件名,
 * 方便写进 ffmpeg.wasm 的虚拟文件系统后交给 HLS demuxer 处理。
 */

export interface LocalHlsAsset {
  /** 写入 ffmpeg 虚拟文件系统时使用的扁平文件名 */
  name: string
  file: File
}

export interface LocalHlsBundle {
  /** 改写后的 m3u8 文本 */
  playlist: string
  assets: LocalHlsAsset[]
  /** 所有引用的本地文件总大小(字节) */
  totalSize: number
}

interface HlsState {
  assets: LocalHlsAsset[]
  assetByFile: Map<File, LocalHlsAsset>
  totalSize: number
  counter: number
}

function normalizeExt(path: string, fallback: string): string {
  const match = /\.([A-Za-z0-9]{1,6})$/.exec(path)
  return match ? `.${match[1].toLowerCase()}` : fallback
}

function resolveLocalFile(
  uri: string,
  playlistPath: string,
  fileIndex: Map<string, File>,
  lowerIndex: Map<string, File>,
): { path: string; file: File } {
  const raw = uri.trim()
  if (!raw) throw new Error('M3U8 中存在空的文件引用')
  if (/^(https?:)?\/\//i.test(raw) || /^data:/i.test(raw)) {
    throw new Error(`M3U8 引用了网络地址（${raw}），当前仅支持与播放列表一起选择的本地切片`)
  }

  const stripped = raw.split(/[?#]/)[0].replace(/\\/g, '/')
  let decoded = stripped
  try {
    decoded = decodeURIComponent(stripped)
  } catch {
    /* 文件名里本身带 % 时保留原样再试一次 */
  }

  const baseParts = playlistPath.split('/').slice(0, -1)
  const rootName = playlistPath.includes('/') ? playlistPath.split('/')[0] : ''

  for (const candidate of [stripped, decoded]) {
    const parts: string[] = []
    if (candidate.startsWith('/')) {
      if (rootName) parts.push(rootName)
      for (const seg of candidate.split('/')) {
        if (!seg || seg === '.') continue
        if (seg === '..') parts.pop()
        else parts.push(seg)
      }
    } else {
      parts.push(...baseParts)
      for (const seg of candidate.split('/')) {
        if (!seg || seg === '.') continue
        if (seg === '..') parts.pop()
        else parts.push(seg)
      }
    }
    const resolved = parts.join('/')
    const file = fileIndex.get(resolved) ?? lowerIndex.get(resolved.toLowerCase())
    if (file) return { path: resolved, file }
  }

  throw new Error(`M3U8 引用的本地文件不存在：${raw}（请确认切片与播放列表一起被选中）`)
}

function assetNameFor(
  uri: string,
  playlistPath: string,
  fallbackExt: string,
  state: HlsState,
  fileIndex: Map<string, File>,
  lowerIndex: Map<string, File>,
): string {
  const { path, file } = resolveLocalFile(uri, playlistPath, fileIndex, lowerIndex)
  const existing = state.assetByFile.get(file)
  if (existing) return existing.name
  const ext = normalizeExt(path, fallbackExt)
  const asset: LocalHlsAsset = { name: `asset_${state.counter++}${ext}`, file }
  state.assetByFile.set(file, asset)
  state.assets.push(asset)
  state.totalSize += file.size
  return asset.name
}

async function rewritePlaylist(
  text: string,
  playlistPath: string,
  state: HlsState,
  fileIndex: Map<string, File>,
  lowerIndex: Map<string, File>,
  visited: Set<string>,
): Promise<string> {
  if (visited.has(playlistPath)) throw new Error('M3U8 播放列表存在循环引用')
  visited.add(playlistPath)

  const clean = text.replace(/^\uFEFF/, '')
  const lines = clean.split(/\r?\n/)

  // 主播放列表:取第一个本地可用的清晰度变体,递归解析它的媒体列表
  if (lines.some((line) => line.trim().startsWith('#EXT-X-STREAM-INF'))) {
    let variantUri = ''
    let expectVariant = false
    for (const line of lines) {
      const t = line.trim()
      if (t.startsWith('#EXT-X-STREAM-INF')) {
        expectVariant = true
        continue
      }
      if (expectVariant && t && !t.startsWith('#')) {
        variantUri = t
        break
      }
    }
    if (!variantUri) throw new Error('M3U8 主播放列表缺少可用的子播放列表')
    const resolved = resolveLocalFile(variantUri, playlistPath, fileIndex, lowerIndex)
    const variantText = await resolved.file.text()
    return rewritePlaylist(variantText, resolved.path, state, fileIndex, lowerIndex, visited)
  }

  const out: string[] = []
  for (const rawLine of lines) {
    const t = rawLine.trim()
    if (!t) {
      out.push('')
      continue
    }
    if (t.startsWith('#')) {
      if (/^#EXT-X-(?:KEY|SESSION-KEY|MAP):/i.test(t)) {
        out.push(
          t.replace(/URI="([^"]+)"/gi, (_match, uri: string) => {
            const name = assetNameFor(uri, playlistPath, '.bin', state, fileIndex, lowerIndex)
            return `URI="${name}"`
          }),
        )
      } else {
        out.push(rawLine)
      }
      continue
    }
    out.push(assetNameFor(t, playlistPath, '.ts', state, fileIndex, lowerIndex))
  }
  return out.join('\n')
}

/**
 * 解析 m3u8 文件并收集本地引用。
 * @param playlistFile 当前选中的 m3u8 文件
 * @param playlistPath 该文件在所选文件夹内的相对路径
 * @param fileIndex 文件夹内全部文件（相对路径 → File）
 */
export async function prepareLocalHls(
  playlistFile: File,
  playlistPath: string,
  fileIndex: Map<string, File>,
): Promise<LocalHlsBundle> {
  const lowerIndex = new Map<string, File>()
  for (const [path, file] of fileIndex) lowerIndex.set(path.toLowerCase(), file)

  const state: HlsState = {
    assets: [],
    assetByFile: new Map(),
    totalSize: 0,
    counter: 0,
  }
  const text = await playlistFile.text()
  const playlist = await rewritePlaylist(text, playlistPath, state, fileIndex, lowerIndex, new Set())
  if (!state.assets.length) throw new Error('M3U8 中没有找到本地视频切片')
  return { playlist, assets: state.assets, totalSize: state.totalSize }
}
