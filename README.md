# uTools 在线工具箱

基于 **Vue 3 + TypeScript + Vite + Element Plus** 的免费在线工具站,采用「找Tab」式桌面形态:壁纸桌面 + 圆角图标网格 + 系统 Dock + 应用商店。内置 **112 个应用**(32 个路由工具 + 80 个桌面应用),覆盖开发、效率、设计、生活、图片、视频、文本、数据文件、局域网九类。

数据默认只保存在浏览器本地(localStorage),除[下文列出的联网工具](#联网工具与隐私)外,所有处理都在浏览器内完成;可选接入 Supabase 做多端云同步。

> 项目没有单独的计划文件:**交接说明、未完成项与下一步计划统一维护在 [HANDOVER.md](./HANDOVER.md)**(第 0 节速览、第 6 节未完成项、第 9 节下次接手推荐动作)。

## 快速开始

```bash
npm install
npm run dev        # 开发服务器 http://localhost:5199(已开启局域网访问)
npm run build      # 类型检查 + 生产构建,产物在 dist/
npm run type-check # 仅类型检查(vue-tsc --noEmit)
npm run verify     # build + 产物自检(入口 / manifest / sw.js / 图标 / 资源)
npm run preview    # 本地预览构建产物
npm run helper     # 可选:前台启动视频工具箱/媒体浏览器的本地 ffmpeg 助手(处理大文件)
```

> 不想开终端时,需要时直接双击 `helper/本地助手.app`(macOS)或 `helper/start-windows.bat`(Windows)即可按需在后台启动;不会开机自启,启动后会把配对令牌复制到剪贴板。

Node 版本要求 `^20.19.0 || >=22.12.0`(Vite 7 的要求)。项目没有自动化测试,改动后的校验方式是 `type-check` + `build`,再到浏览器里实际操作一遍;发版前建议直接跑 `npm run verify`。

## 功能总览

### 桌面形态

- **桌面(默认首页)**:壁纸(11 组内置:6 组渐变 + 5 张内联 SVG,也可上传自定义)、顶部系统栏、时钟、中央拼音搜索(↑↓ 选择 / Enter 打开 / Esc 清空,保留最近 6 条搜索)、圆角图标网格、底部 Dock、右键菜单、双击空白隐藏图标;图标大小 / 风格 / 玻璃质感 / 标签等偏好可调。应用窗口支持双击标题栏 / 绿灯 / 右上角按钮最大化,按应用记住状态并复位内容滚动。默认桌面放 15 个应用,其余从商店「添加」。
- **应用商店**(`/?p=store`):全部应用按 9 个分类浏览,分「最新上架 / 最受欢迎 / 全部应用」三个分区;支持拼音全拼、首字母与别名搜索,结果按「最近打开 / 最匹配 / 相关结果」分组;网格 / 列表视图切换(持久化)。
- **设置**(`/?p=settings`):壁纸、首页形态、图标风格与大小、外观与交互、Dock、隐藏应用管理(可恢复)、云同步账户、JSON 备份导出 / 导入、本地数据用量、重置布局。
- **添加 App**(`/?p=add-app`):手动添加任意网站(自定义图标 / 地址)。页面里提供一段书签小工具代码,在任意网页点一下即带着网址跳回本站添加(`/?add=<网址>&name=<标题>`)。
- **两种打开方式**:工作区 / 画布 / 阅读类的 16 个应用以独立路径整页打开(左上角浮动返回按钮,浏览器后退回到来源页);其余应用在可拖动的圆角浮层窗口中打开。
- **经典列表模式**:在「设置 → 首页形态 → 经典列表」可切回侧边栏 + 卡片的传统布局,只列 32 个路由工具。
- **快捷键**:`Ctrl/⌘ + K` 在桌面模式下聚焦搜索框,在经典列表模式下打开命令面板。
- 支持深色模式。

整页打开的 16 个应用及其路径:

| 应用 | 路径 | 应用 | 路径 |
| --- | --- | --- | --- |
| JSON 查看器 | `/json-viewer` | 本地媒体浏览器 | `/local-media` |
| JSON 生成器 | `/json-generator` | 本地漫画阅读器 | `/local-manga` |
| 长图拼接 | `/image-stitch` | Office 文档预览 | `/office-viewer` |
| Markdown 编辑器 | `/markdown-editor` | PDF 工具箱 | `/pdf-toolkit` |
| 文本对比 | `/diff-tool` | 证件照制作 | `/id-photo` |
| CSV 查看器 | `/csv-viewer` | PDF 转图片 | `/app/pdf-to-image` |
| SVG 编辑器 | `/app/svg-editor` | HTML 编辑器 | `/app/html-editor` |
| 画板 | `/app/drawing-board` | 四象限笔记 | `/app/quadrant-notes` |

### 应用目录(112 个)

「路由工具 / 桌面应用」指该分类中两类应用的数量。

| 分类 | 数量 | 路由工具 / 桌面应用 | 应用 |
| --- | --- | --- | --- |
| 效率工具 | 21 | 0 / 21 | 智能剪贴板、两步验证码、世界时钟、番茄钟、待办清单、科学计算器、密码生成器、秒表与计时器、金额大写转换、文本分析、表情符号、日历、文字转语音、罗马数字转换、日期计算器、习惯打卡、文本行处理、字节换算、四象限笔记、防休眠、算术题生成器 |
| 开发工具 | 29 | 12 / 17 | JSON 查看器、JSON 生成器、代码生成器、时间戳转换、文本对比、SQL 格式化、Cron 解析、正则测试器、UUID 生成器、编码解码、哈希生成器、API 测试器、Nginx 配置生成器、进制转换器、摩斯密码、IP 归属地查询、密码强度检测、文本加密、URL 参数解析、JWT 解析、ASCII 码表、HTTP 状态码查询、CURL 格式化、浏览器环境检测、WebSocket 在线测试、HTML 编辑器、IMEI 校验与生成、端口速查、Whois 查询 |
| 设计资源 | 13 | 0 / 13 | CSS 渐变生成器、阴影 / 圆角生成器、配色方案、配色助手、图片转字符画、九宫格切图、图片转 Base64、SVG 图案生成器、随机头像生成、印章生成器、代码美化截图、字帖生成器、SVG 编辑器 |
| 生活实用 | 24 | 0 / 24 | 白噪音混音台、网络测速、乐器体验馆、单位换算、呼吸训练、记账本、打字练习、画板、随机转盘、便签墙、纪念日倒计时、健康计算器、屏幕与键盘检测、汇率换算、天气查询、一言卡片、身份证解析、摸鱼日历、贷款计算器、随机工具、AA 分账、生物钟、节拍器、手速测试 |
| 文本工具 | 3 | 3 / 0 | 字数统计、Markdown 编辑器、翻译工具 |
| 图片工具 | 13 | 10 / 3 | 图片格式转换、图片批量处理、图片水印、长图拼接、图片转 PDF、GIF 制作、EXIF 查看、颜色取色与对比度、二维码生成、证件照制作、图片压缩、图片裁切、PDF 转图片 |
| 视频工具 | 1 | 1 / 0 | 视频工具箱(转码为 MP4、多段拼接、格式体积与清晰度对比) |
| 数据文件 | 7 | 5 / 2 | 本地媒体浏览器、本地漫画阅读器、CSV 查看器、Office 文档预览、PDF 工具箱、JSON / CSV 转换、在线解压 |
| 局域网 | 1 | 1 / 0 | 局域网文件直传 |

### 云同步(可选)

不配置 Supabase 时,站点完全等价于纯本地模式。配置后可在「设置 → 账户管理 → 登录 · 云同步」输入邮箱并「发送登录链接」,在同一浏览器里点击邮件中的链接(魔法链接)即自动登录,不需要密码和验证码:

1. 复制 `.env.example` 为 `.env`,填入 Supabase 项目的 URL 与 anon key(值不要加引号;`.env` 不入库,线上在 Cloudflare Pages 的环境变量里配置同名变量)。
2. Supabase 项目需要有 `app_state` 表(开启 RLS,每个用户只能读写自己的行),并在 Authentication 里启用邮箱登录(Magic Link)。建表 SQL 没有入库,字段以 `src/stores/sync.ts` 的 `AppStateRow` 为准:`scope`、`data`(jsonb)、`schema_version`、`updated_at`、`deleted`。

同步行为:

- localStorage 始终是运行时数据源,云端只做备份与多端同步。登录 / 启动时全量拉取;本地写入后防抖 2 秒推送;离线时的待推队列落在本机,联网后补推。未登录时的改动也会记入待推队列,登录后先补推本地再拉云端。
- 同一范围内冲突时按 `updated_at`「最后写入胜」,不做逐条合并;拉取时跳过带删除标记的行。
- 待办 / 便签 / 记账采用「本地优先」:本地有内容但从未同步过时,登录后先把本地补推到云端,不会被云端旧数据覆盖;云端确实更新时才按 LWW 覆盖本地。桌面布局仍保持新设备云端优先,避免默认布局覆盖云端。
- 首批同步 4 个范围,在 `src/config/syncScopes.ts` 里声明(新应用接入加一行即可):桌面布局与偏好、待办清单、便签墙、记账本。两步验证码等敏感数据不同步。

### 联网工具与隐私

绝大多数工具离线可用。会访问第三方的只有下面这些,其中天气、IP 归属地、汇率、测速、翻译在商店里带「需联网」徽标,其余在界面内有明确提示:

| 工具 | 访问的服务 | 说明 |
| --- | --- | --- |
| 翻译工具 | LibreTranslate 公开镜像(`translate.disroot.org`、`libretranslate.com`)→ MyMemory | 前者失败自动降级到后者;超过 490 字符按句分段发送 |
| 天气查询 | `open-meteo.com` | 城市搜索与天气预报 |
| IP 归属地查询 | `ipwho.is` | 查询本机或指定 IP |
| 汇率换算 | `open.er-api.com` | 汇率 |
| 网络测速 | `speed.cloudflare.com` | 上下行测速 |
| 一言卡片 | `v1.hitokoto.cn` | 获取一句话 |
| Whois 查询 | `rdap.org` | 域名 / IP 注册信息 |
| 局域网文件直传 | `broker.emqx.io`(MQTT 信令)+ Google / Cloudflare STUN | 只交换信令与在线名单,文件、文本、屏幕共享画面都走 WebRTC 点对点,不经服务器中转 |
| 视频工具箱、本地媒体浏览器 | `cdn.jsdelivr.net` → `unpkg.com` | 首次使用下载约 31MB 的 ffmpeg 解码核心,之后缓存在本机;视频文件本身不上传。本地媒体浏览器仅在播放 RMVB / FLV / AVI / M3U8 时下载同一核心并本地转码,其他格式与照片不经外部请求。视频工具箱与本地媒体浏览器可选的本机助手通过 `127.0.0.1:47821` 调用系统 ffmpeg,同样不上传;两者的转码成品都保存到系统下载目录 |
| API 测试器、WebSocket 在线测试 | 用户指定的地址 | 默认分别是 `httpbin.org`、`ws.postman-echo.com` |
| EXIF 查看 | 高德地图、Google 地图 | 仅在点击「高德地图打开 / Google Maps」链接时跳转 |
| 云同步 | Supabase | 仅在配置并登录后 |

另有几处间接的外部请求:Markdown 编辑器导出的 HTML 文件引用 `cdn.jsdelivr.net` 上的代码高亮样式(只影响导出文件),工具栏「图片」按钮插入的示例地址指向 `picsum.photos`(预览时才加载);添加自定义网站时若填写了图标地址,浏览器会向该地址请求图标。

### 视频工具箱的大文件模式(可选)

浏览器内解码受内存限制,建议用于 **≤500MB** 的文件。处理更大的视频时,可在本机启动零依赖的 Node 助手,由它调用系统 ffmpeg:

```bash
brew install ffmpeg     # macOS;Windows 请下载静态版并把 bin 加入 PATH
npm run helper          # 或直接 node helper/server.mjs
```

终端会打印监听地址 `http://127.0.0.1:47821` 和配对令牌。打开「视频工具箱 → 连接本地引擎」或「本地媒体浏览器 → 连接本地引擎」粘贴令牌即可。文件只通过 loopback 在本机流转,不经过互联网;视频工具箱的成品保存到系统下载目录(可用 `OUTPUT_DIR` 修改),大文件结果不会回传到浏览器;本地媒体浏览器的大文件(RMVB / FLV / AVI)转码成品同样保存到系统下载目录(命名如 `影片-rmvb.mp4`,可用 `OUTPUT_DIR` 修改),播放时从该文件流式读取;系统临时目录只在上传与转码过程中暂存输入与中间文件,任务取消 / 关闭助手时自动清理。未启动助手时页面会自动回退到浏览器内解码,功能不受影响(本地媒体浏览器仍受 500MB 上限限制,wasm 结果只保留在浏览器内存中,不写入磁盘)。

不想开终端时,需要时直接双击 `helper/本地助手.app`(macOS,也可双击 `helper/start-mac.command`;Windows 双击 `helper\start-windows.bat`)即可在后台按需启动,不会安装开机自启,启动后会把配对令牌复制到剪贴板。浏览器出于安全限制不能直接执行本机命令,所以需要点击这个本机启动器。用完后在「视频工具箱」或「本地媒体浏览器」的本地引擎弹窗里点「关闭助手」,或在终端按 `Ctrl+C` / `pkill -f helper/server.mjs` 即可结束后台进程。接口、安全说明与跨平台启动脚本见 `helper/README.md`。

## 技术要点

- **统一目录**:`src/config/appCatalog.ts` 把 `tools.ts`(有路由的「工具」,`kind = tool`)与 `desktopApps.ts`(桌面「应用」,`kind = app`)合并成 `CATALOG`。商店、桌面、搜索只认这一份,不要另建目录。同文件里的 `RELEASE_BATCHES` 决定「最新上架」排序,`HOT_LIST` 决定「最受欢迎」,`LOGIN_REQUIRED` 是商店卡片「需联网」徽标的名单,`EXCLUDED_KEYS` 是明确不做、不进目录的应用。
- **目录是静态的,状态只存「用户选了哪些 key」**:桌面状态在 Pinia store `src/stores/desktop.ts`,单键 `utools_desktop-state`(带版本号与 v1 迁移),应用分「已添加 / 已隐藏(可恢复)/ 未添加(仅商店可见)」三态。新增应用后老用户刷新即可在商店看到。
- **路由**:`vue-router 5`(v5 把 `unplugin-vue-router` 并入核心,本站仍用集中式路由表,不启用文件路由)。`src/router/index.ts` 由 `tools.ts` 自动生成,视图用 `import.meta.glob` 懒加载;整页打开且没有路由的桌面应用挂在 `/app/<key>`;商店 / 设置 / 添加 App 是整页面板,用 `?p=` query 切换。
- **本地存储**:`src/utils/common.ts` 的 `storage` 封装统一加 `utools_` 前缀,并在写入后派发 `utools:ls-mutated` 事件供云同步引擎监听。
- **Element Plus 按需引入**:`unplugin-vue-components` + `unplugin-element-plus`,模板里的 `<el-*>` 与 `ElMessage` 自动按组件引入样式。
- **分包**:首屏只加载 `vendor-core`(vue / vue-router / pinia / pinyin-pro)与入口 chunk(合计约 0.94MB,gzip 约 0.35MB);`marked` / `highlight.js`(`vendor-markdown`)、`heic2any`、pdf.js、`mqtt` 等重库都跟随各自的懒加载页面。`vite.config.ts` 里的 `onlyExplicitManualChunks: true` 必须保留,否则 1MB 的 `vendor-markdown` 会被拖回首屏。highlight.js 已改为 `src/utils/highlight.ts` 按需注册常用语言,`vendor-markdown` 从 1.03MB 降到约 197KB。
- **PWA / 离线**:`public/manifest.webmanifest` + 手写 `public/sw.js`,仅生产环境注册(`src/utils/pwa.ts`)。导航请求网络优先、失败回退缓存的 `index.html`;`/assets/` 下带 hash 的资源缓存优先。新版本 Service Worker 默认等待,页面右下角提示「发现新版本 / 立即刷新」,确认后才跳过等待并自动刷新;发版后旧标签页引用已删除的 chunk 时,`router.onError` 还会兜底刷新一次(`sessionStorage` 防循环)。
- **窄屏适配**:桌面首页(≤720px 收成图标网格、顶部按钮只留图标、Dock 可横向滑动)、应用窗口(≤640px 直接全屏)、商店 / 添加 / 设置内页(搜索框换行、卡片单列)、经典模式侧边栏(≤768px 变抽屉,顶栏菜单按钮开合、切路由自动收起)。
- **错误边界**:`src/components/AppErrorBoundary.vue` 用 `onErrorCaptured` 兜住路由视图与浮层应用的渲染 / 生命周期 / 事件异常,显示「重试」(浮层里另有「关闭窗口」),避免单个应用崩溃导致整页白屏;`main.ts` 的全局 `errorHandler` 只负责边界之外的兜底日志。
- **搜索**:`searchCatalogRanked` 按「名称精确 > 前缀 > 包含 > 拼音/别名 > 简介」评分排序;桌面搜索支持 ↑↓ 选择、Enter 打开、Esc 清空,并记录最近 6 条搜索历史(仅本机)。
- **文件摘要**:哈希生成器支持任意文件,按 4MB 分块计算 MD5 / SHA-1 / SHA-256 / SHA-512,不整文件进内存、不上传。
- **上传进度**:需要真正把文件发到服务器的功能走 `src/utils/upload.ts` 的 `sendWithProgress()`(XHR `upload.onprogress`),支持进度回调与 `AbortSignal` 取消;API 测试器的 multipart 文件上传会在地址栏下方显示「已发送 / 总大小 + 百分比」,JSON / 文本请求仍用 fetch。
- **本地长任务进度**:文件在浏览器内处理(读取、转换、逐页重采样、GIF 编码、ZIP 打包等)可能耗时数秒,统一用 `src/utils/taskProgress.ts` 的 `useTaskProgress()` 配合 `src/components/TaskProgress.vue` 右下角浮层显示进度;已知条目数时按「已完成 / 总数」推进百分比,单次重活(如导出大图)用不确定进度条。ZIP 打包的 `buildZipAsync()` 会逐条目让出主线程,避免界面假死。
- **PDF**:`pdfjs-dist` 负责解析与渲染(worker 入口 `src/pdfWorker.ts` 先装 `utils/pdfPolyfills.ts` 的垫片以兼容 Safari 18.x),`pdf-lib` 负责 PDF 工具箱的文档重写。
- **视频**:`@ffmpeg/ffmpeg` 在 Web Worker 里运行单线程 ffmpeg.wasm;解码核心(`@ffmpeg/core` 的 ESM js / wasm,约 31MB)不打进 dist(Cloudflare Pages 单文件上限 25MiB),运行时从 jsDelivr(失败降级 unpkg)下载并写入 Cache Storage `utools-ffmpeg-core-v1`,第二次使用直接命中缓存;`vite.config.ts` 的 `optimizeDeps.exclude: ['@ffmpeg/ffmpeg']` 必须保留,否则 dev 下 worker 路径会 404。

## 目录结构

```
uTools/
├── index.html
├── vite.config.ts / tsconfig.json / package.json
├── .env.example               # Supabase 两个变量(复制为 .env,.env 不入库)
├── helper/                    # 视频工具箱本地助手(零依赖 Node + 系统 ffmpeg,可选)
├── README.md                  # 本文件:使用与架构
├── HANDOVER.md                # 交接说明:速览 / 未完成项 / 踩坑清单 / 时间线
└── src/
    ├── main.ts / App.vue      # 入口;App.vue 按模式渲染:整页二级页 / 桌面 / 经典列表
    ├── router/index.ts        # 由 tools.ts 生成路由 + /app/<key> 整页应用路由
    ├── config/
    │   ├── tools.ts           # 32 个路由工具注册表
    │   ├── desktopApps.ts     # 82 条桌面应用注册表(2 条被排除)
    │   ├── appCatalog.ts      # 统一目录:合并两套注册表
    │   ├── wallpapers.ts      # 壁纸预设
    │   ├── collageLayouts.ts  # 长图拼接的 135 个布局模板
    │   └── syncScopes.ts      # 云同步范围声明
    ├── stores/
    │   ├── desktop.ts         # 桌面状态
    │   ├── app.ts             # 深色模式 + 工具收藏
    │   └── sync.ts            # 云同步引擎
    ├── services/supabase.ts   # Supabase 客户端(动态加载,未配置时返回 null)
    ├── components/
    │   ├── ToolPage.vue       # 路由工具页通用外壳
    │   ├── Sidebar.vue / ToolCard.vue / CommandPalette.vue   # 经典列表模式
    │   └── desktop/           # DesktopHome / StorePage / SettingsPage / AddAppPage / AppWindow / AppIcon
    ├── utils/                 # common(存储 / 下载 / 复制)/ image / collage / zip / pdfPolyfills
    ├── pdfWorker.ts           # pdf.js worker 入口
    ├── styles/                # index.css / desktop-pages.css
    ├── types/                 # tool.ts / components.d.ts(自动生成)
    └── views/
        ├── Home.vue + 32 个路由工具视图
        └── apps/              # 82 个桌面应用视图
```

## 新增一个应用

1. 写视图。路由工具放 `src/views/YourTool.vue`,并在 `config/tools.ts` 追加一条 `ToolMeta`(路由自动生成);桌面应用放 `src/views/apps/YourApp.vue`,并在 `config/desktopApps.ts` 注册。纯前端优先,不轻易引入新依赖。
2. 在 `config/appCatalog.ts` 里补元数据:`RELEASE_BATCHES` 追加一批(漏了就不会出现在「最新上架」);需要整页打开的加入 `FULLSCREEN_APPS`;用了新分类的,要同时扩展 `desktopApps.ts` 的 `category` 联合类型和 `appCatalog.ts` 的 `APP_CATEGORY_MAP`。
3. `npm run type-check` → `npm run build`(`build` 必须跑,模板编译问题只在构建阶段暴露)→ 在浏览器里从商店找到卡片、打开并实际操作一遍。
4. 提交,并同步 `HANDOVER.md` 第 3 节的数量与第 8 节的时间线。

更细的约定与踩坑清单见 [HANDOVER.md](./HANDOVER.md) 第 1、4、7 节。

## 部署

`npm run build` 产出纯静态文件(`dist/`),可部署到任意静态托管。当前线上部署在 Cloudflare Pages,推送 GitHub 仓库 `chuheridangwu/uTools` 的 `main` 分支后自动构建;要启用云同步,在 Pages 项目的环境变量里配置 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。

## 已知限制

- **云同步采用「本地优先」首次合并**:同一账号在两台设备上各自离线编辑同一范围后,后登录的一端会以本地数据为准补推,可能覆盖另一端较新的云端数据;不做逐条合并。需要更细的冲突处理时可再加「覆盖前快照 / 冲突向导」。
- **局域网文件直传**的在线名单来自公共 MQTT 大厅(全球可见,不是真正的局域网发现);没有 TURN 中继,跨网络或对称 NAT 下可能连不上;6 位配对码可被猜测,不要用来给陌生人传敏感文件。
- **局域网文件直传的屏幕共享**只支持「观看」:共享方需用桌面浏览器并通过 HTTPS 或 localhost 打开(浏览器 `getDisplayMedia` 要求安全上下文,手机浏览器无法发起共享,但可以观看);每次共享都要手动选择并确认系统弹窗;共享系统声音取决于浏览器与操作系统(Chrome 较完整,macOS 限制较多);带声音的共享若被浏览器拦截自动播放,接收端会出现「点击播放画面与声音」遮罩。远程操作鼠标键盘需要本机原生助手,网页端不提供。
- **证件照制作**的去背景基于纯色背景建模,复杂背景需要用擦除 / 恢复画笔手动修整。
- **Excel 预览**已改用 `exceljs` 解析 `.xlsx / .xlsm`,不再支持旧版二进制 `.xls`(页内会提示另存为 `.xlsx`);解析在浏览器本地完成,文件不上传。代价是该页懒加载 chunk 约为 1.1MB(gzip 约 330KB),只在打开 Office 预览时加载。
