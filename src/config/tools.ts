/**
 * 工具注册表(单一数据源)
 *
 * 新增工具步骤:
 *  1. 在 src/views/ 下创建页面组件,文件名为短横线 key 的 PascalCase 形式
 *     (例如 json-viewer → src/views/JsonViewer.vue,懒加载由 router 自动 import.meta.glob 完成)
 *  2. 在下方 TOOLS 数组里追加一条 ToolMeta
 *  3. 完成 —— 首页卡片/侧边栏/命令面板/路由全部自动生效
 */
import type { ToolCategory, ToolMeta } from '@/types/tool'

/** 分类定义,顺序即侧边栏展示顺序 */
export const CATEGORIES: ToolCategory[] = [
  { key: 'dev', label: '开发工具', icon: 'Monitor', desc: 'JSON、代码、正则、API 等开发常用' },
  { key: 'text', label: '文本工具', icon: 'EditPen', desc: '编辑、对比、翻译与写作' },
  { key: 'image', label: '图片工具', icon: 'Picture', desc: '转换、压缩、水印与二维码' },
  { key: 'video', label: '视频工具', icon: 'VideoCamera', desc: '转码、拼接与格式对比' },
  { key: 'data', label: '数据文件', icon: 'Files', desc: 'CSV 等数据文件查看与转换' },
  { key: 'lan', label: '局域网', icon: 'Wifi', desc: '同网设备直连互传文件与文本' },
]

/** 全部工具注册(共 31 个) */
export const TOOLS: ToolMeta[] = [
  // ────────────────────────── 开发工具 ──────────────────────────
  {
    key: 'json-viewer', path: '/json-viewer', name: 'JSON 查看器', icon: 'DataBoard',
    category: 'dev', accent: '#6366f1',
    short: '格式化 / 折叠 / 键值编辑 / 转 XML', keywords: ['json', '格式化', '压缩', '校验', 'tree', '折叠', '转xml'],
    desc: '完整对齐 json.cn:左侧输入带行号、右侧格式化结果可折叠与直接编辑键值,网址自动变链接、图片地址点击可预览小图,支持压缩、转 XML、JSONPath 查询、保存与复制。',
  },
  {
    key: 'json-generator', path: '/json-generator', name: 'JSON 生成器', icon: 'MagicStick',
    category: 'dev', accent: '#8b5cf6', isNew: true,
    short: '按字段模板批量生成模拟数据', keywords: ['json', 'mock', '假数据', '生成', '模拟'],
    desc: '自定义字段模板(姓名/邮箱/UUID/数字区间等),支持固定随机种子复现,按条数生成并导出 JSON / CSV / SQL。',
  },
  {
    key: 'code-generator', path: '/code-generator', name: '代码生成器', icon: 'Document',
    category: 'dev', accent: '#06b6d4',
    short: 'JSON → TS / Vue / Python / SQL / MD', keywords: ['typescript', 'interface', 'python', 'sql', '代码生成', '模板'],
    desc: '输入单个对象或对象数组样例,合并推断嵌套/联合/可选字段,生成 TypeScript / Vue3 / Python / SQL / Markdown / JSON Schema。',
  },
  {
    key: 'timestamp', path: '/timestamp', name: '时间戳转换', icon: 'Timer',
    category: 'dev', accent: '#0ea5e9',
    short: '秒/毫秒时间戳与日期互转', keywords: ['时间戳', 'timestamp', '日期', 'utc', 'now'],
    desc: '时间戳与日期时间互转,实时显示当前秒/毫秒戳,支持本地时间与 UTC 双视图及换算历史。',
  },
  {
    key: 'diff-tool', path: '/diff-tool', name: '文本对比', icon: 'DocumentCopy',
    category: 'dev', accent: '#f59e0b',
    short: '并排/合并视图逐行对比差异', keywords: ['diff', '对比', '差异', '文本比较'],
    desc: '粘贴两段文本,以并排或合并视图逐行高亮新增/删除/变更内容,并统计差异行数。',
  },
  {
    key: 'sql-formatter', path: '/sql-formatter', name: 'SQL 格式化', icon: 'Coin',
    category: 'dev', accent: '#10b981',
    short: '多方言 SQL 美化与压缩', keywords: ['sql', '格式化', '美化', 'mysql', 'postgres'],
    desc: '对 SQL 语句进行缩进排版与关键字大小写标准化,支持 MySQL / PostgreSQL / SQLite / TSQL 等方言。',
  },
  {
    key: 'cron-parser', path: '/cron-parser', name: 'Cron 解析', icon: 'Clock',
    category: 'dev', accent: '#ec4899',
    short: '中文释义 + 未来执行时间推演', keywords: ['cron', '定时', '表达式', 'crontab'],
    desc: '解析 Cron 表达式,给出中文人类可读描述,并推演未来若干次执行时间；内置常用模板。',
  },
  {
    key: 'regex-tester', path: '/regex-tester', name: '正则测试器', icon: 'Search',
    category: 'dev', accent: '#f43f5e',
    short: '实时匹配、分组与高亮预览', keywords: ['regex', '正则', 'regexp', '匹配'],
    desc: '输入正则与样本文本,实时展示匹配结果、编号分组与原文高亮,支持多标志位与正则速查表。',
  },
  {
    key: 'uuid-generator', path: '/uuid-generator', name: 'UUID 生成器', icon: 'Fingerprint',
    category: 'dev', accent: '#a855f7',
    short: '批量生成 UUID v4,多种格式', keywords: ['uuid', 'guid', 'id', '随机'],
    desc: '批量生成 UUID v4,支持大写、去连字符等格式选项,一键复制或导出为文本文件。',
  },
  {
    key: 'encode-decode', path: '/encode-decode', name: '编码解码', icon: 'Switch',
    category: 'dev', accent: '#14b8a6',
    short: 'Base64 / URL / Hex / Unicode', keywords: ['base64', 'url', 'hex', 'unicode', '编码', '解码', 'escape'],
    desc: '文本与 Base64(UTF-8 安全)、URL、十六进制、Unicode 转义之间互相转换,即时双向预览。',
  },
  {
    key: 'hash-generator', path: '/hash-generator', name: '哈希生成器', icon: 'Key',
    category: 'dev', accent: '#06b6d4',
    short: 'MD5 / SHA 系列 / HMAC', keywords: ['hash', 'md5', 'sha1', 'sha256', 'sha512', 'hmac', '摘要'],
    desc: '计算文本的 MD5、SHA-1/256/512 摘要,支持 HMAC-SHA256 加盐,结果一键复制。',
  },
  {
    key: 'api-tester', path: '/api-tester', name: 'API 测试器', icon: 'Connection',
    category: 'dev', accent: '#3b82f6',
    short: '轻量 HTTP 调试台(Time/Status)', keywords: ['http', '接口', 'api', 'postman', '测试'],
    desc: '浏览器内直接发送 GET/POST 等请求,自定义请求头与 Body,查看状态码、耗时与响应体;multipart 文件上传显示实时进度。',
  },

  // ────────────────────────── 文本工具 ──────────────────────────
  {
    key: 'text-counter', path: '/text-counter', name: '字数统计', icon: 'Notebook',
    category: 'text', accent: '#10b981',
    short: '字数/词数/行数/UTF-8 字节数', keywords: ['字数', '统计', '文本', 'counter', '字符'],
    desc: '统计字符、中英文词数、行数、段落数与 UTF-8 字节数,附常用文本清理操作。',
  },
  {
    key: 'markdown-editor', path: '/markdown-editor', name: 'Markdown 编辑器', icon: 'EditPen',
    category: 'text', accent: '#8b5cf6',
    short: '左侧编写右侧实时预览', keywords: ['markdown', 'md', '编辑器', '预览'],
    desc: 'Markdown 实时渲染编辑器,带工具栏与代码高亮,可导出 .md 或完整 HTML 文件。',
  },
  {
    key: 'translator', path: '/translator', name: '翻译工具', icon: 'ChatLineSquare',
    category: 'text', accent: '#0ea5e9',
    short: '多语言互译(LibreTranslate → MyMemory)',
    keywords: ['翻译', 'translate', 'english', '中英', 'libretranslate', 'mymemory'],
    desc: '双引擎多语言互译:LibreTranslate 优先、失败自动降级 MyMemory;支持 13 种语言、语种自动检测与语向互换,长文本自动分段翻译,本地保留最近 30 条翻译历史可回填。',
  },

  // ────────────────────────── 图片工具 ──────────────────────────
  {
    key: 'image-converter', path: '/image-converter', name: '图片格式转换', icon: 'Picture',
    category: 'image', accent: '#6366f1',
    short: 'PNG / JPEG / WebP 互转 + 缩放', keywords: ['图片', '转换', 'png', 'jpg', 'webp', '格式'],
    desc: '浏览器本地完成 PNG / JPEG / WebP 互转,可调质量与目标尺寸,支持批量导出。',
  },
  {
    key: 'image-batch-process', path: '/image-batch-process', name: '图片批量处理', icon: 'PictureFilled',
    category: 'image', accent: '#8b5cf6', isNew: true,
    short: '统一缩放/压缩/改格式,打包 ZIP 或逐个下载',
    keywords: ['批量', '压缩', '缩放', 'resize', '处理', 'zip', '重命名'],
    desc: '对一批图片统一执行比例缩放、质量压缩与格式转换,逐个预览体积收益;可按保留原名 / 前缀+序号 / 日期+序号 / 纯序号重命名(可设起始序号),一键打包 ZIP 或逐个下载。',
  },
  {
    key: 'image-watermark', path: '/image-watermark', name: '图片水印', icon: 'Brush',
    category: 'image', accent: '#0ea5e9',
    short: '文字水印:位置/旋转/平铺', keywords: ['水印', 'watermark', '版权', 'logo'],
    desc: '为图片叠加文字水印,支持九宫格定位、透明度、旋转与全局平铺两种模式,导出当日实时预览。',
  },
  {
    key: 'image-stitch', path: '/image-stitch', name: '长图拼接', icon: 'Plus',
    category: 'image', accent: '#f59e0b',
    short: '135 种布局拼图 + 横向/纵向长图',
    keywords: ['拼接', '长图', '拼图', '布局', 'collage', 'stitch', '合并', '水印'],
    desc: '135 个布局模板与横向/纵向长图模式,任意画布比例,可调边框、间距、圆角、背景色/背景图与水印,导出高清 JPG 或无损 PNG。',
  },
  {
    key: 'image-to-pdf', path: '/image-to-pdf', name: '图片转 PDF', icon: 'Document',
    category: 'image', accent: '#ef4444',
    short: '多图按序合成 PDF 文件', keywords: ['pdf', '图片转pdf', '文档'],
    desc: '将若干图片按顺序合成为多页 PDF,自动适配页面尺寸,支持质量与背景设置。',
  },
  {
    key: 'gif-maker', path: '/gif-maker', name: 'GIF 制作', icon: 'VideoPlay',
    category: 'image', accent: '#ec4899',
    short: '多张图片合成动图', keywords: ['gif', '动图', '帧', '动画'],
    desc: '把多张图片按帧顺序合成 GIF 动图,可调帧率与尺寸,使用 gifenc 引擎本地编码。',
  },
  {
    key: 'exif-viewer', path: '/exif-viewer', name: 'EXIF 查看', icon: 'InfoFilled',
    category: 'image', accent: '#14b8a6',
    short: '读取照片拍摄参数与 GPS', keywords: ['exif', '照片', '相机', 'gps', '元数据'],
    desc: '读取 JPG/HEIC 照片中的 EXIF 元数据:相机型号、曝光时间、ISO、焦距与 GPS 经纬度等。',
  },
  {
    key: 'color-tool', path: '/color-tool', name: '颜色取色与对比度', icon: 'SoldOut',
    category: 'image', accent: '#a855f7',
    short: '取色 / 换算 / 深浅梯度 / 对比度', keywords: ['颜色', '取色', 'color', 'hex', 'rgb', 'hsl'],
    desc: '系统吸管或图片取色,展示 HEX/RGB/HSL/CMYK 换算与深浅色阶,并校验 WCAG 文本对比度。',
  },
  {
    key: 'qrcode-tool', path: '/qrcode-tool', name: '二维码生成', icon: 'PictureRounded',
    category: 'image', accent: '#06b6d4',
    short: '批量生成 / 美化 / 解析二维码,导出 PNG/SVG/ZIP',
    keywords: ['二维码', 'qrcode', '生成', '解析', '解码', '扫描', '批量', '名片', 'wifi', 'qr', '二维码图片'],
    desc: '本地生成、解析与批量打包二维码;支持网址、文本、电话、短信、邮件、WiFi、名片、位置与日程模板,可设置容错率、尺寸、边距、配色和中心 Logo,导出 PNG/SVG/ZIP。',
  },
  {
    key: 'id-photo', path: '/id-photo', name: '证件照制作', icon: 'Camera',
    category: 'image', accent: '#2563eb', isNew: true,
    short: '一键去背景 / 换底色 / 一寸二寸签证照',
    keywords: ['证件照', '一寸', '二寸', '签证照', '去背景', '抠图', '换底色', '白底', '蓝底', '红底', 'idphoto', 'portrait'],
    desc: '上传照片后一键识别纯色背景并去除,可换白/蓝/红等底色,按一寸、二寸、护照、签证等标准尺寸裁剪,支持自定义 mm 与 DPI,还能排版到 5/6/7 寸相纸批量打印;全部本地处理,照片不上传。',
  },

  // ────────────────────────── 视频工具 ──────────────────────────
  {
    key: 'video-toolkit', path: '/video-toolkit', name: '视频工具箱', icon: 'VideoCamera',
    category: 'video', accent: '#0ea5e9', isNew: true,
    short: '转码为 MP4 / 多段拼接 / 格式体积对比',
    keywords: ['视频', '转码', 'mp4', 'avi', 'flv', 'mkv', '拼接', '合并', '压缩', '格式', 'ffmpeg', 'video'],
    desc: '纯浏览器本地视频处理:任意常见格式转码为 MP4(H.264/AAC),支持快速转封装与重新编码;多段视频按顺序拼接,自动统一分辨率/帧率;并给出 MP4 / HEVC / AV1 / AVI / FLV 等格式的体积与清晰度对比。首次使用下载约 31MB 解码核心,文件不上传。',
  },

  // ────────────────────────── 数据文件 ──────────────────────────
  {
    key: 'local-media', path: '/local-media', name: '本地媒体浏览器', icon: 'FolderOpened',
    category: 'data', accent: '#0ea5e9', isNew: true,
    short: '浏览本地照片与视频(含 HEIC / RMVB / M3U8)', keywords: ['本地', '照片', '视频', 'heic', 'rmvb', 'flv', 'avi', 'm3u8', 'hls', '转码', '本地引擎', '相册', 'photo', 'video'],
    desc: '选择本地文件夹,在浏览器内(不上传)浏览照片与视频:自动缩略图、面包屑导航、搜索筛选,支持 JPEG/PNG/WebP/HEIC/HEIF 照片与连续视频播放;RMVB / FLV / AVI / M3U8 会在本地转码为 MP4 后播放,大文件可接入本机 ffmpeg 助手转码。',
  },
  {
    key: 'lan-transfer', path: '/lan-transfer', name: '局域网文件直传', icon: 'Connection',
    category: 'lan', accent: '#8b5cf6', isNew: true,
    short: '同网直传或 6 位配对码互传文件、共享屏幕', keywords: ['局域网', '传输', '互传', '直连', '配对码', 'webrtc', 'airdrop', '快传', '面对面', '屏幕共享', '投屏', 'screen'],
    desc: '同一 WiFi 下打开页面即出现在线设备清单(随机动物昵称),点连接对方接受后直连互传文件与文本,连上后还可共享屏幕(只看模式,对方无法操作你的电脑);另提供 6 位数字配对码,双方输入同一号码即可在任意网络配对;WebRTC 点对点不经服务器中转,支持拖拽、进度与速度显示。',
  },
  {
    key: 'local-manga', path: '/local-manga', name: '本地漫画阅读器', icon: 'Reading',
    category: 'data', accent: '#f43f5e', isNew: true,
    short: '按话翻阅本地漫画图片', keywords: ['漫画', '阅读器', 'manga', '本地', '翻页', '章节'],
    desc: '选择包含「话」子文件夹的根目录,纵向连续翻阅图片;左右按钮或键盘 ←/→ 切换上一话/下一话,支持 jpg/png/gif/webp/avif/heic 等,文件不上传。',
  },
  {
    key: 'csv-viewer', path: '/csv-viewer', name: 'CSV 查看器', icon: 'Grid',
    category: 'data', accent: '#10b981',
    short: '表格化查看/搜索/导出 JSON', keywords: ['csv', '表格', 'excel', '数据'],
    desc: '上传或粘贴 CSV,自动分隔并生成可搜索、分页的表格视图,支持导出 JSON 或 CSV。',
  },
  {
    key: 'office-viewer', path: '/office-viewer', name: 'Office 文档预览', icon: 'Document',
    category: 'data', accent: '#185abd', isNew: true,
    short: '本地预览 Word(.docx)与 Excel(.xlsx)/CSV', keywords: ['word', 'doc', 'docx', 'xls', 'xlsx', 'excel', 'office', '文档', '预览', '在线查看', '嵌入图片'],
    desc: '在浏览器本地解析并预览 Office 文件,不上传:Word 按原始排版渲染(分页/表格/图片),Excel 多工作表切换表格化展示,WPS「图片嵌入单元格」自动回填到对应位置(点击放大);.doc / .xls 为 97-2003 二进制格式,请另存为 .docx / .xlsx。',
  },
  {
    key: 'pdf-toolkit', path: '/pdf-toolkit', name: 'PDF 工具箱', icon: 'Files', category: 'data', accent: '#ef4444', isNew: true,
    short: '合并 / 整理拆分 / 水印页码 / 压缩 / 加密 / 阅读', keywords: ['pdf', '合并', '拆分', '水印', '页码', '压缩', '加密', '解密', '阅读', '旋转', '删除页', '排序', '工具'],
    desc: '纯本地 PDF 处理套件:多文件合并、页面勾选/旋转/排序/删除后导出、按页拆分 ZIP、文字水印与页码、逐页重采样压缩(可灰度)、AES-256 加密 .enc 包(自留密码)、内置阅读器;文件不上传。',
  },
]

/** 所有工具快捷映射,key → meta */
export const TOOL_MAP: Map<string, ToolMeta> = new Map(TOOLS.map((t) => [t.key, t]))

/**
 * 检索命令面板与首页搜索用的统一入口:
 * 依次按 name / short / keywords / 分类做大小写不敏感的包含匹配。
 */
export function searchTools(query: string): ToolMeta[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return TOOLS.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      t.short.toLowerCase().includes(q) ||
      t.keywords.some((k) => k.toLowerCase().includes(q)) ||
      (CATEGORIES.find((c) => c.key === t.category)?.label ?? '').includes(q),
  )
}
