# HANDOVER 交接文档 · uTools 在线工具箱

> 最后更新:**2026-12-28** · 代码基线见 `git log -1` · `type-check` 0 错误 · `verify` 通过（本次改动尚未提交；工作区另有此前遗留的 `helper/本地助手.app/Contents/Info.plist` 修改与 `out1.pdf` 删除）。
> **接手请先读第 0 节与第 5 节**,历史细节按需查第 8 节。

---

## 0. 30 秒速览

- **这是什么**:Vue 3 + TypeScript + Vite + Element Plus,「找Tab(https://www.zhaotab.com/)」风格的桌面化在线工具箱。
- **两个形态**:有路由的「工具」(`config/tools.ts`,32 个)与无路由的「桌面应用」(`config/desktopApps.ts`,82 条注册、**2 条排除** → 80 个)。其中 **16 个「整页应用」**(`appCatalog.ts` 的 `FULLSCREEN_APPS`:漫画阅读器、本地媒体、JSON 生成器/查看器、长图拼接、Markdown 编辑器、文本对比、CSV 查看器、SVG 编辑器、HTML 编辑器、画板、四象限笔记、PDF 转图片、Office 文档预览、PDF 工具箱、证件照制作)点击后**换独立路径打开**(`router.push`,工具用自身 path、桌面应用挂 `/app/<key>`),浏览器返回/页内返回按钮回到来源页(对齐找Tab 的 /json-format 模型);其余以浮层 `AppWindow` 打开。
- **统一目录**:`config/appCatalog.ts` 把两者合并成 `CATALOG`(**112 条**),商店、桌面、搜索、命令面板全部只认这一份。
- **默认首页是桌面模式**:壁纸 + 系统栏 + 时钟 + 中央拼音搜索 + 圆角图标网格 + Dock + 右键菜单。商店 / 设置 / 添加 App 是**整页**,靠 `?p=store|settings|add-app` 深链接切换;整页应用(FULLSCREEN_APPS 16 个)以独立路径二级页打开(见第 8 节 2026-11-12)。
- **没有后端 → 已部分改变(2026-11-13)**:云同步 P1 上线——Supabase 登录(邮箱魔法链接,当日 `0311f8e` 由验证码改来)+ 通用 `app_state` 表(kv 整包同步),离线优先,localStorage 仍是运行时数据源;首批同步 desktop-state / todo / sticky-notes / expense(见 `syncScopes.ts`);未配置 env 或未登录时完全等价纯本地模式。导出/导入 JSON 备份保留。**✅ 2026-12-01 已修复 todo / sticky-notes / expense 不推送的问题**,策略为「本地优先 + 补推」,详见第 6 节 C。
- **不做**:游戏中心、3D 魔方、电台随身听、公众号排版;商店分类「游戏」「阅读」也不做(见 `EXCLUDED_KEYS`)。

---

## 1. 硬性约定(每次改动都必须做,不要等用户提醒)

1. `npm run type-check` → **0 错误**;
2. `npm run build` → **必须跑**,`vue-tsc` 不做模板 codegen,模板编译崩溃只在 build 阶段暴露;要发版时跑 `npm run verify`(build + dist 产物自检);
3. `git add` → `git commit -m "<中文一句话>"`(`feat: …` / `fix: …` / `docs: …`)→ `git push origin main`;
4. **汇报 commit hash**(用户明确要求每次显式给出)。

其他长期约定:
- **不要**装 fswatch / watchexec / launchd 之类的自动提交机制(用户 2026-10-29 明确拒绝)。
- **不要**自作主张接重型库、第三方服务或 ML 模型;这类项先问用户(第 6 节 B 类)。
- **改依赖后若 Cloudflare 报 `npm ci ... lock file`**:用 npm 10 重新生成 lock(`npx -y npm@10.9.2 install --package-lock-only`),再 `npx -y npm@10.9.2 ci --dry-run` 验证;不要删 lock 或用 `npm install` 绕过。详见第 7 节第 29 条。
- 「手机在线收听有声书」需求**已放弃**,不要重提。

推送相关(本机网络常抖动):
```bash
# 优先直推;超时/HTTP2 报错时重试,必要时显式 HTTP/1.1
for i in 1 2 3 4 5 6; do
  git -c http.version=HTTP/1.1 push origin main && break
  sleep 8
done
git rev-parse HEAD origin/main   # 两者相等才算推送成功
```
> 本机 Clash 代理 `127.0.0.1:7897` **经常没有监听**,此时 `git -c http.proxy=…` 会直接失败,直推 + 重试才是可用路径。**永远不要把 proxy 写进 git config**。

---

## 2. 快速开始

```bash
npm install
npm run dev        # http://localhost:5199(端口固定,server.host: true)
npm run build      # type-check + 生产构建
npm run type-check # 仅 vue-tsc --noEmit
npm run verify     # build + dist 产物自检(入口 / manifest / sw.js / 图标 / assets)
npm run preview    # 预览产物(曾用 npx vite preview --port 5188)
```

页面入口:`/`(桌面) · `/?p=store` · `/?p=settings` · `/?p=add-app` · `/?add=<网址>&name=<标题>`(书签小工具)。

---

## 3. 当前状态(实测事实,2026-11-26 复核)

### 3.1 数量与分类

| 指标 | 数值 |
| --- | --- |
| `CATALOG` 总数 | **112** |
| 桌面应用 / 路由工具 | 80 / 32(注册表 82 条,排除电台随身听、公众号排版) |
| 默认桌面图标 | 15 个(`DEFAULT_DESKTOP_IDS`,其余在商店「添加」;2026-11-12 由 34 个改为用户指定的 15 项) |
| 默认 Dock | 4 个系统入口(首页 / 添加 App / 应用商店 / 设置)+ 4 个固定应用(`DEFAULT_DOCK_IDS`) |
| 整页应用(`FULLSCREEN_APPS`) | 16 个 |
| 商店卡片 | 112 张 |

分类计数(浏览器实测,与 README 一致):
`全部 112 · 效率工具 21 · 开发工具 29 · 设计资源 13 · 生活实用 24 · 文本工具 3 · 图片工具 13 · 视频工具 1 · 数据文件 7 · 局域网 1`
排除项泄漏 **0**。

### 3.2 构建 / 校验

- `npm run type-check` → 0 错误。
- `npm run build` → 通过(EXIT=0)。

**分包现状(2026-11-11 Element Plus 按需引入后,commit `8984563`)**:

| chunk | 大小(2026-11-26 构建) | 是否首屏加载 |
| --- | --- | --- |
| `index`(业务代码 + 按需 UI) | 520KB | ✅ |
| `vendor-core`(vue/router/pinia/pinyin-pro) | 421KB | ✅ |
| `_commonjsHelpers` | 755B | ✅ |
| `index.css`(按需样式 + base) | 98KB | ✅ |
| `vendor-markdown`(marked / 按需 highlight.js) | 197KB | 懒加载 |
| `heic2any` | 1.35MB | 懒加载 |
| `ImageToPdf`(含 jsPDF) | 392KB | 懒加载 |
| `CronParser`(cron-parser + cronstrue) | 300KB | 懒加载 |
| `mqtt` | 338KB | 懒加载 |
| `PdfToolkit` | 549KB | 懒加载 |
| `OfficeViewer` | 529KB | 懒加载 |
| `pdf`(pdf.js 主线程库) | 451KB | 懒加载 |
| `SqlFormatter` | 297KB | 懒加载 |

> 首屏 JS 由旧策略的 **3.4MB → 1.5MB → 0.9MB**。`index.html` 只 preload `index` / `vendor-core` / `_commonjsHelpers` + 1 个 CSS(2026-11-26 复测首屏 JS 0.94MB = 520 + 421KB + 755B;入口 chunk 随功能增加从 486KB 涨到 520KB)。旧 `manualChunks` 把所有 node_modules 塞进单个 `vendor`,导致 jspdf / mqtt / papaparse 这些只被懒加载视图使用的库也被首屏预加载。**新增第三方库时不要再回到「统一 vendor」写法**。
>
> Element Plus 已改为按需引入(`unplugin-vue-components` + `unplugin-element-plus`),不再有 `vendor-ui`;`manualChunks` 必须保留 `onlyExplicitManualChunks: true`,否则入口会静态引用手动 chunk 里的 CJS helper,把 `vendor-markdown` 拖进首屏(踩过一次)。2026-12-01 起 highlight.js 改为 `src/utils/highlight.ts` 按需注册常用语言,`vendor-markdown` 1.03MB → 197KB。
>
> **2026-12-01 最新一次构建复核**:`index` 528.82KB(gzip 171.30KB)、`vendor-core` 419.39KB(gzip 184.76KB),首屏仍约 0.95MB;`OfficeViewer` 因 `xlsx → exceljs` 由 529KB 涨到 **1,134.65KB**(gzip 329.33KB,懒加载,只在打开 Office 预览时下载);`PdfToolkit` 549.64KB、`pdf` 450.84KB、`ImageToPdf` 392.29KB,均为懒加载。
>
> **2026-12-11 构建**:`index` 530.39KB(gzip 171.86KB)、`VideoToolkit` 40.26KB(gzip 14.17KB,懒加载,含本地引擎客户端);其余 chunk 与上表基本一致,`npm run verify` 5 项通过。

### 3.3 最近一次交付

**2026-12-29 局域网文件直传:断线重连与刷新后设备可见性修复**(`src/views/LanTransfer.vue`):
- **身份持久化**:`sessionStorage` 保存 `{ id, name }`(`utools-lanx-identity-v1`),刷新页面沿用同一设备 id;每次加载另生成页面级 `sid`,所有 `hi`/`bye`/定向信令/房间消息都带 `sid`,用于识别对端刷新、丢弃旧页面迟到的消息。
- **在线大厅**:`hi` 携带 `sid`,发现未知设备 `scheduleHiReply()` 250ms 防抖立即回应;MQTT 重连不再清空设备列表;`bye` 仅在 `sid` 匹配时生效;同 id 换 `sid`(对方刷新)且正在连接时立即清理旧连接并提示;主动断开先发 `hangup` 让对端马上复位。
- **连接生命周期**:新增 `connEpoch` / `connectedPeerId` / `isCurrentPc()` / `isConnectionAlive()` / `clearConnectionState()` / `handleRemoteDisconnect()`;`teardown()` 先自增代次、置空并摘除 channel/PC 事件处理器再关闭,异步协商(accept / offer / answer / 房间信令)在 `await` 后校验代次;邀请弹窗等待期间忽略同一邀请方的 4s 重发(修复慢接受被自动拒绝)。
- **6 位配对码房间**:`ROOM_KEY`/`MODE_KEY` 写入 `sessionStorage`,刷新后自动回到房间重连;主动断开/离开向房间发 `bye`,对端立即回初始界面;对方意外掉线保留房间等对方重新加入;`join` 的 `offer` 早到时可补全对端昵称;修复对端每 2.5s 重发 `join` 时重置本端房间定时器导致无法重发 offer 的问题。
- **脱离页面**:`onBeforeUnmount` 发带 `sid` 的 `bye`、关 MQTT 并清理定时器。
- **验证**:Headless Chrome 双页 E2E:慢接受(5.2s 后接受)仍成功;大厅连续多轮「断开后立即重连」(A/B 两侧交替)全部成功;大厅已连接时刷新任一端,对端列表仍显示原设备名且清理连接状态,刷新端重新连接成功(约 2s);空闲刷新后约 3s 互相可见;6 位配对码全新会话、已连接后切到手动模式、连接→断开双方回初始→重新加入、连接后刷新 A/B 自动回房间重连(约 4–6s)全部成功;控制台无报错。`npm run type-check` 0 错误、`npm run verify` 通过。

**2026-12-28 局域网文件直传支持屏幕共享(只看模式)**(`src/views/LanTransfer.vue`):
- 复用传输用的 `RTCPeerConnection`:发起方建连时预置 `video` / `audio` `sendrecv` transceiver,接收方在 `setRemoteDescription` 后调用 `enableBidirectionalMedia()` 把单向改为双向(在线大厅与 6 位配对码两条路径都改),因此双方都能共享、不必重新协商 SDP。
- 共享方点「共享屏幕」→ `getDisplayMedia({ video: 30fps, audio: true })`(不支持/拒绝 audio 时回退仅视频)→ `videoSender.replaceTrack(track)`、`contentHint = 'detail'`,有音轨时再 `audioSender.replaceTrack(audioTrack)`;停止/占用结束/断开时 `replaceTrack(null)` 并 `track.stop()`。开始/停止通过 DataChannel `{ t: 'screen', action: 'start' | 'stop', audio }` 通知对方(仅 `replaceTrack(null)` 后远端 `track.muted` 不一定及时更新);对端 `track` 的 `unmute`/`ended` 作为兜底。
- 接收方把远端轨挂到 `<video autoplay playsinline>`:仅当对方确实带声音共享时才把音轨放进 `MediaStream`(否则「静音音轨 + `muted=false`」也会触发浏览器自动播放拦截,纯视频共享本应静默自动播放);带声音被拦截时显示「点击播放画面与声音」遮罩;支持静音/取消静音、全屏;双向同时共享时并排两个画面,本端显示静音预览。断开/通道关闭/离开页面时 `resetScreenShare()` 停止本地采集并清空远端状态。
- 非安全上下文或手机浏览器没有 `getDisplayMedia` 时:共享按钮禁用并提示需要桌面浏览器 + HTTPS/localhost,但仍能观看对方画面。UI 明确标注「只看模式 · 对方只能看到画面,不能操作你的电脑」;远程操作需本机原生助手,不在本次范围。
- 工具元数据(`config/tools.ts` 的 `lan-transfer` 描述/关键词)与 README 联网说明、已知限制同步更新。
- **验证**:Headless Chrome 双页端到端(6 位配对码 + 在线大厅邀请/接受两条路径;无头 Chrome 拿不到 macOS 真实屏幕源,用 `canvas.captureStream` + 振荡器音轨注入 `getDisplayMedia` 验证整条链路):纯视频共享自动播放且无「含声音」/遮罩、带声音共享收到 `video:live + audio:live` 且出现遮罩并可点击恢复、静音切换、停止后双方清理、反向共享、双向同时共享、屏幕共享后文件/文本互传仍正常、断开连接后屏幕轨 `ended`;另验证无 `getDisplayMedia` 的页面按钮禁用+提示且仍能观看对方共享。真实 `getDisplayMedia` 选屏弹窗与系统屏幕录制权限需在真实桌面 Chrome 手动确认。`npm run type-check` 0 错误、`npm run verify` 通过(`LanTransfer` chunk 32.87KB / gzip 11.97KB,index 530.76KB)。

**2026-12-22 本地媒体浏览器转码成品改存下载目录**:
- `LocalMedia.vue` 走本机助手转码时不再传 `preview: true`，成品直接保存到系统下载目录（`OUTPUT_DIR`，命名 `<原名>-mp4.mp4`，重名自动加编号），播放仍通过 `/api/jobs/:id/stream` 从下载目录流式读取；播放器提示「已保存到下载目录：文件名」，弹窗说明同步更新。
- 助手端保留 `preview` 兼容能力但媒体浏览器不再使用；非 `preview` 任务的元数据保留时间从 1 小时延长到 12 小时，避免长片播放 / 拖动进度条期间 stream 地址失效；任务临时目录仍在上传 / 转码结束后清理，已保存到 `OUTPUT_DIR` 的成品不受取消、关闭助手或过期清理影响。
- 清理了此前测试残留在系统临时目录的两个 `utools-video-*` 目录（约 1.7GB）；浏览器内 wasm 回退 / M3U8 转码结果仍只保留在内存中（不写磁盘）。`npm run type-check`、`npm run verify` 通过。

**2026-12-22 本地助手支持一键关闭**:
- `helper/server.mjs` 新增需令牌的 `POST /api/shutdown`(版本 1.2.0)：先返回成功，再结束运行中的 ffmpeg 子进程、同步清理任务临时目录并关闭监听退出；不会删除 `OUTPUT_DIR` 已保存的成品。
- 视频工具箱与本地媒体浏览器弹窗新增「关闭助手」按钮(处理任务中禁用，媒体浏览器关闭前会停止播放并清理流缓存)；关闭后页面状态回到「浏览器内解码」，令牌保留，下次双击启动器无需重新配对。
- 文档补充关闭方式(页面按钮 / `Ctrl+C` / `pkill -f helper/server.mjs`)；`npm run type-check`、`npm run verify` 通过。

**2026-12-21 本地媒体浏览器接入本地引擎 + 助手按需点击启动**:
- **大文件转码**:`LocalMedia.vue` 增加本地引擎检测 / 配对 / 断开(复用 `utools_local_video_token`)；已连接时 RMVB / FLV / AVI 优先走本机 ffmpeg,上传与转码显示进度,结果通过新增的 `GET /api/jobs/:id/stream?key=...`(Range / 206、HEAD)直接给 `<video>` 播放,不读入浏览器内存;结果缓存分 `blob` / `stream` 两种,流缓存按 LRU 淘汰并在重选文件夹 / 卸载 / 断开时 `DELETE` 清理任务。未连接或 401 时 ≤500MB 回退 wasm,>500MB 按「未检测 / 待配对」提示;M3U8 仍只走 wasm。
- **预览结果位置**:`preview: true` 的转码成品留在系统临时目录 `utools-video-<任务 id>/output.mp4`(macOS 通常在 `/var/folders/.../T/`,Windows 在 `%TEMP%`),**不会写入下载目录**;不提供下载成品入口,「下载」按钮仍下载原文件。重选文件夹 / 离开页面 / 缓存淘汰 / `DELETE` / 12 小时过期自动清理。
- **按需点击启动(不做开机自启)**:新增 `helper/本地助手.app`(macOS 双击后无终端后台启动、复制令牌到剪贴板并发系统通知;相对路径定位仓库,可拖到程序坞)、`helper/start-mac.command` 与 `helper/start-windows.bat`(Windows 后台启动并复制令牌)。用户明确不需要登录自启,已移除 `install.mjs` / LaunchAgent / systemd / 启动文件夹相关脚本与 npm 命令;`npm run helper` 仍在助手已运行时提示「已在运行」并打印磁盘令牌。
- **验证**(macOS + ffmpeg 9.0.1):真实 RMVB(rv20 + real_144)实测 preview 任务流式播放 / Range / 清理,Headless Chrome 端到端播放与缩略图正常、`OUTPUT_DIR` 保持为空;双击启动器实测后台起服、令牌进剪贴板、重复点击不产生重复进程、不写任何开机自启项;`npm run type-check` 0 错误、`npm run verify` 通过。

**2026-12-11 视频工具箱增加「本地引擎」(A 方案,大文件)**(`helper/server.mjs` / `src/utils/localVideoEngine.ts` / `views/VideoToolkit.vue`):
- **背景**:wasm 版 `writeFile` / `readFile` 会把整个视频读进内存,2GB 级文件不可行。新增零依赖 Node 助手,浏览器通过 `http://127.0.0.1:47821` 与它通信,由助手 `spawn` 本机 `ffmpeg` / `ffprobe` 落盘处理;页面不直接执行命令。
- **任务式 API**:`POST /api/jobs` 建任务 → `PUT /api/jobs/:id/files/:index` 逐个上传 → `POST /api/jobs/:id/run` → `GET /api/jobs/:id` 轮询(解析 ffmpeg `-progress pipe:1 -nostats` 的 `out_time_us`)→ 成品写入系统下载目录(`OUTPUT_DIR` 可改)。支持 `DELETE /api/jobs/:id` 取消(结束 ffmpeg 并清理临时文件)、`GET .../result` 小文件预览、`POST /api/reveal` 打开所在文件夹。
- **安全**:只监听 `127.0.0.1`;除 `/api/health` 外全部要求 `x-helper-token`(自动生成到 `~/.utools-video-helper/token`,可用 `HELPER_TOKEN` 覆盖);校验 `Host`;`/api/reveal` 限定在 `OUTPUT_DIR` 内。
- **前端**:启动时探测 `/api/health` + `/api/ping`,顶部状态条显示「已连接 / 待配对 / 浏览器内解码」;令牌存 localStorage,弹窗可重新检测 / 断开;本地可用时转码与拼接自动走助手,401 时提示重新配对;结果 ≤150MB 才取回浏览器预览,大文件只显示路径并提供「打开所在文件夹」。未启动助手自动回退原 wasm 流程。
- **脚本与文档**:新增 `npm run helper`;`helper/start-mac.command`、`helper/start-windows.bat` 双击启动;`helper/README.md` 记录环境变量、接口与安全边界。Windows 通过 `FFMPEG_PATH` / PATH 查找,Mac 额外写死 Homebrew 与常见路径(Finder 启动不继承 shell PATH)。
- **验证**(macOS + ffmpeg 9.0.1):curl 与浏览器实测 health、401(缺 / 错令牌)、转码(640×360 → 720p,输出 h264+aac)、2 段不同分辨率拼接(640×360 + 320×240 → 4s 640×360)、运行中取消(23% 时 DELETE 后进程消失、任务 404)、`/api/reveal` 越界拒绝;页面实测本地转码 / 拼接、错误令牌 → 待配对、杀助手后回退 wasm 仍可转码,控制台无 JS 异常;`type-check` 0 错误、`build` / `verify` 通过(VideoToolkit chunk 40.26KB / gzip 14.17KB)。
- **限制**:助手没有任务队列,同时跑多个大任务会争用 CPU / 磁盘;`copy` 快速转封装仍受源编码能否被 MP4 承载限制;助手需单独安装 / 启动,未启动时大文件仍受 wasm 500MB 限制。

**2026-12-03 二维码工具对标增强**(`src/views/QrcodeTool.vue` / `src/config/tools.ts`):
- 对标草料二维码、QRCode Monkey、Canva 的公开功能说明;现有工具已覆盖静态码、Logo、颜色、PNG/SVG 与单图解析,补齐更适合纯本地工具箱的批量生成与常见编码模板。
- 生成预览改为内容 / 尺寸 / 边距 / 容错率 / 配色 / Logo 参数变化后自动刷新,移除「生成二维码」按钮;预览异步绘制增加过期结果保护并做轻微防抖。
- 新增「批量生成」:每行一条内容,一次最多 100 条 / 单条最多 2000 字符,按生成页的配色、边距、容错率与 Logo 设置输出 PNG,用 `buildZipAsync()` 打包;ZIP 另含 UTF-8 BOM 的 CSV 内容清单。全程本机处理,不上传。
- 新增 vCard 名片、geo 位置、VEVENT 日程模板;SVG 导出现在会内嵌已上传的中心 Logo;颜色对比度低于 4.5:1 时显示扫码风险提示。目录短描述、关键词与功能说明同步更新。
- 对标差距/范围:码点与定位眼造型、背景设计/标签模板、Logo 图库和打印排版尚未支持;当前解析为上传单张图片,没有相机实时扫码 / 多图批量解码。动态码、扫码统计和在线管理需要后端或第三方服务,不适用于当前「纯前端本地优先」范围。
- 校验:`npm run type-check` 0 错误、`npm run build` 通过;仍需在真实浏览器中用手机扫码抽查不同配色、Logo、SVG 和批量 ZIP 内容,构建本身不代表扫描兼容性已实测。

**2026-12-03 三个开发工具增强**(`src/views/JsonViewer.vue` / `JsonGenerator.vue` / `CodeGenerator.vue`):
- **JSON 查看器**:新增 JSONPath 查询面板,支持 `$`、`.key`、`['key']`、`[index]`、`[*]` 核心子集,结果最多 200 条并显示完整路径;不支持递归下降与过滤器,输入非法时给出中文错误。链接 `href` 增加属性级转义(`escAttr`),防止 JSON 字符串里的引号跳出属性上下文。
- **JSON 生成器**:支持可选「随机种子」,同一种子 + 同一条数可完全复现数据(含 UUID);导出格式扩展为 **JSON / CSV / SQL**,CSV 标准引号转义,SQL 逐行 `INSERT`。
- **代码生成器**:输入从「单个对象」扩展为「对象或对象数组」,合并所有样本字段推断嵌套 / 联合 / 可选字段(`?`);新增 **JSON Schema**(draft 2020-12)目标与 **SQLite / MySQL / PostgreSQL** 方言选择。
- **校验中修复**:SQL 建表在样例自带 `id` 字段时会额外再生成一列自增 `id`,导致重复列名;现改为样例已有 `id`(大小写不敏感)时不再注入自增列。
- **实测**(dev server + 浏览器真实操作):JSONPath 索引 / 通配 / 缺失路径 / 非法路径四种情况正确;注入 `https://x/"><img onerror=…>` 的链接不会生成 `<img>`、无 XSS;种子 `abc` 两次生成结果完全一致、换种子或清空后不同、种子 UUID 仍符合 v4 格式;CSV 下载 21 行(表头 + 20 条)、SQL 20 条 `INSERT`;代码生成器 TypeScript 合并字段与可选标记、JSON Schema 的 `required` / `additionalProperties`、三方言建表语句均正确,控制台 0 error。

**2026-12-02 同类问题审计修复**:
- `utils/pdfjs.ts`:PdfToolkit / PdfToImage 的 pdf.js 初始化合并为单例,统一 `pdfWorker.ts?worker&url` + `workerSrc`,避免再次出现「首次请求丢失」类问题。
- 预览 objectURL 修复:ImageConverter / ImageBatchProcess 不再在模板里调用 `createObjectURL`(原来每次 render 都新建且不回收,导致图片反复重载与内存增长),改为条目自带 `thumbUrl`,增删/转换/卸载时 revoke;ExifViewer / ColorTool / SettingsPage 壁纸 / ImageCrop 兜底导出同样补 revoke。
- `TextToSpeech` 卸载时 `speechSynthesis.cancel()` 并清空 `onvoiceschanged`,关闭应用后不再继续朗读。
- `HtmlEditor` 预览沙箱去掉 `allow-same-origin`(scripts + same-origin 等于没有沙箱),改为 `sandbox="allow-scripts"`,示例预览实测正常。

**2026-12-01 最近三批**(细节见第 8 节 `e868bba` / `c63b8eb` / `4d36d40`):
- **PDF 转图片「第一次选文件没反应」修复**:`PdfToImage.vue` 原来自己 `new Worker` + `GlobalWorkerOptions.workerPort`,首个 `GetDocRequest` 在 worker 就绪前发出会丢,必须再选一次才生效;改为与 `PdfToolkit` 一致的 `pdfWorker.ts?worker&url` + `workerSrc`,并在解析阶段显示「正在解析 PDF…」。CDP 实测首次选择 216ms 出 3 页。
- **`4d36d40` 本地长任务统一进度**:`utils/taskProgress.ts` + `components/TaskProgress.vue` 右下角浮层;`utils/zip.ts` 新增 `buildZipAsync()`;接入图片转换/压缩/批量处理、GIF、图片转 PDF、PDF 工具箱、PDF 转图片、长图拼接、CSV、在线解压。CDP 实测 20MB / 40 文件 ZIP 解压 + 重打包,`unzip -t` 校验通过;10 个页面 0 console error。
- **`c63b8eb` vue-router 5 + 上传进度**:`vue-router ^5.6.0`,仍用集中式路由表;`utils/upload.ts` 的 `sendWithProgress()`(XHR 上传进度 + `AbortSignal`),API 测试器 multipart 上传显示百分比,JSON / 文本仍走 fetch。6MB 限速上传采样 2%→99%,中途取消正常。
- **`e868bba` ExcelJS / 改名 / pinia 4**:`xlsx → exceljs`(放弃 `.xls`),OfficeViewer chunk 529KB → 1.13MB(懒加载);两组同名应用改名;pinia 4.1.0。

**稳定性 / PWA / 搜索 / 文件哈希**(2026-12-01,本轮):
- 路由 `afterEach` 动态设置 `document.title`(工具页不再统一显示站点名);`router.onError` 对发版后懒加载 chunk 404 自动刷新一次,`sessionStorage` 标记防循环。
- `main.ts` 增加 Vue 全局 `errorHandler` 与 `unhandledrejection` 日志;`storage.set` 写入失败时派发 `utools:storage-error`,App.vue 统一提示「存储已满」。
- PWA:`public/manifest.webmanifest` + `public/sw.js`(生产环境注册,入口 `src/utils/pwa.ts`),导航网络优先、带 hash 资源缓存优先;图标由 `scripts/gen-icons.mjs` 生成(零依赖)。已实测断网 reload 仍可打开桌面。新版本默认等待,右下角提示「发现新版本 / 立即刷新」,用户确认后 `SKIP_WAITING` + 自动刷新;已实测「旧 SW 控制 → 构建新版本 → 出现提示 → 点击刷新 → 缓存切换」全链路。
- 窄屏:桌面首页 ≤720px 收紧顶栏 / 搜索 / 网格、Dock 隐藏滚动条;应用窗口 ≤640px 全屏;商店 / 添加 / 设置内页搜索框换行、卡片单列;经典模式侧边栏 ≤768px 变抽屉。390×844 视口实测无横向溢出,抽屉开合、返回按钮与标题不重叠。
- 应用窗口:双击标题栏 / 绿灯 / 右上角按钮最大化,按应用记住状态(`utools_win-max`);切换应用时重置内容滚动位置。
- 搜索:新增 `scoreCatalog` / `searchCatalogRanked`,桌面搜索 ↑↓/Enter/Esc + 最近 6 条搜索历史,商店搜索保持相关度排序。
- 哈希生成器新增文件摘要(4MB 分块 + 进度条,MD5/SHA-1/256/512),已用 `hello` 文件实测摘要与标准值一致。
- 性能:`highlight.js` 改为按需语言,`vendor-markdown` 1.03MB → 197KB(gzip 329KB → 59KB)。
- 校验:`type-check` 0 错误、`build` 通过、商店 / 桌面 / 哈希页无 console error。

**云同步三 scope 修复**(2026-12-01,方案 1「本地优先 + 补推」):待办 / 便签 / 记账改走 `storage.set`;未登录也持久化待推队列;登录后 `afterLogin()` 先补推本地再拉云端;`pullAll` 对待推行、从未同步的本地用户数据跳过覆盖并补推;采用云端后记录 `updated_at`;`push` 成功后才写本地同步时间。esbuild + 假 Supabase 的 7 个场景全部通过;真实账号端到端登录仍待复验。详见第 6 节 C。

**文档与注册表对齐现状**(`47f9a8a`,2026-11-26):README 按实测重写;`RELEASE_BATCHES` 补登记 `office-viewer` / `pdf-toolkit` / `id-photo`(此前漏了 4.1 第 3 步,商店「最新上架」39 → 42 条,前三位变为 证件照制作 / PDF 工具箱 / Office 文档预览);`tools.ts` 同步翻译(双引擎)与图片批量处理(ZIP / 重命名)的描述、工具总数注释 27 → 31;`package.json` 的 `engines.node` 由 `>=18.0.0` 改为 Vite 7 实际要求的 `^20.19.0 || >=22.12.0`。
- 实测:catalog 脚本(esbuild 打包 `appCatalog.ts` + stub `.vue`)核对 111 条无重复 key,`HOT_LIST` / `LOGIN_REQUIRED` / `RELEASE_BATCHES` 的 key 全部存在;`vite preview` + headless Chrome `--dump-dom` 渲染商店:分类计数与 README 一致、三个分区为 42 / 20 / 111、新描述已生效;`type-check` 0 错误、`build` 通过。
- 同一轮核实出云同步 P1 的缺陷,已于 2026-12-01 按「本地优先 + 补推」修复:见第 6 节 C。

**现有工具补强**(`812171a`,2026-11-25;本条为 2026-11-26 据提交信息补记,未重新实测):API 测试器(Body 四类型 / 认证注入 / 请求历史 / cURL 导入)、翻译工具(LibreTranslate → MyMemory 双引擎 + 分段 + 历史)、图片批量处理(命名规则 + ZIP 打包)、Office 预览(导出 CSV / JSON)、PDF 工具箱(压缩 / 加密新标签页)。细节见第 8 节 2026-11-25。

**证件照制作**(`views/IdPhoto.vue`,零新增依赖):四边中位色背景建模 + 连通域抠图、擦除/恢复画笔 + 撤销、纯色/渐变/透明换底、一寸二寸护照签证等 15 种标准尺寸 + 自定义 mm/DPI、5/6/7 寸相纸排版打印;整页应用 `/id-photo`。详见第 8 节 2026-11-19 条目。

**PDF 转图片**(`views/apps/PdfToImage.vue` + `utils/zip.ts`,pdfjs-dist 懒加载):多页每页一张、页码范围、PNG/JPG×1x/2x/3x、ZIP 打包、竖向/横向长图拼接;整页应用 `/app/pdf-to-image`。详见第 8 节 2026-11-13 条目。

**云同步 P1:Supabase 登录 + 通用同步引擎**(登录方式当日先做邮箱验证码,`0311f8e` 改为邮箱魔法链接;`services/supabase.ts` + `config/syncScopes.ts` + `stores/sync.ts`,设置页账户管理三态 UI),离线优先、LWW 合并、软删除墓碑、离线队列;首批同步 4 个键。详见第 8 节 2026-11-13 条目。

**整页应用改为换路径打开(对齐找Tab 二级页模型)**:12 个 `FULLSCREEN_APPS`(当时 12 个,现为 16 个)点击后 `router.push` 到独立路径(工具用 path、无路由桌面应用新增 `/app/<key>` 路由),`App.vue` 桌面模式下命中路径时渲染独立二级页(左上角浮动返回按钮,有历史来路走 `history.back`,直达深链接回桌面),浏览器返回回到来源页(商店/桌面);浮层窗口的全屏形态代码已删除。详见第 8 节 2026-11-12 条目。

**商店打开应用后「返回」回到商店,对齐找Tab 行为**(见第 8 节 2026-11-12 条目):`StorePage.openNow` 不再关闭商店、`panel` 改 `push` 留历史栈、Esc 先关应用窗口。

**JSON 查看器对齐 json.cn/jsononline**(`04c14e7`,`src/views/JsonViewer.vue` 重写,删除不再使用的 `src/components/JsonTreeNode.vue`),零新增依赖。
- **布局**:左侧输入框(带行号、等宽对齐)+ 中间可拖动分隔条(22%–78%)+ 右侧格式化结果(带行号),整体高度 `clamp(420px, 66vh, 760px)`,与参考站比例一致(默认 41.67% / 58.33%)。
- **结果区左上角工具条**(用户明确要求的「多个功能」):压缩 / 转XML / 显示行号 / 清空 / 保存 / 复制 / 折叠 / 示例 / 保留转义(勾选框)/ 全屏,按钮图标用 Element Plus 图标,`title` 悬停提示,激活态换色。
- **语法着色**(逐值核对参考站计算样式):键 `#92278f`、字符串 `#3ab54a`、数字 `#25aae2`、布尔 `#f98280`、null `#f1592a`、链接 `#61d2d6`,统一 `font-weight:700`、14px / 行高 22px。
- **折叠**:对象/数组前有方框图标(展开红色减号、折叠蓝色加号),折叠后显示 `Object{...}` / `Array[n]`;「折叠」按钮可一键折叠/展开全部。
- **键值可编辑**:键与值都是 `contenteditable`,编辑后 350ms 防抖把 DOM 文本还原成 JSON 回写到左侧输入框(与参考站行为一致)。
- **链接与图片预览**(用户明确要求):字符串里的 `http(s)` 自动变链接;图片扩展名(`png/jpg/jpeg/gif/webp/svg/bmp/avif/ico`)或 `data:image/` 的地址点击弹出 260px 小图卡片(内含「打开原图」),点空白处或 Esc 关闭。
- **其它功能**:压缩(单行紧凑,可切回)、转 XML(`<?xml version…?>` + `<root>` + 2 空格缩进,数组用 `<item>`)、保存(下载 `format.<时间戳>.json`)、复制(先展开全部再复制)、示例、全屏(`position:fixed` 覆盖视口,Esc 退出)、保留转义(默认开,等价于把 `\u003e` / `\n` 保持字面量)、XML 输入自动转 JSON、错误信息红字显示、超大整数(≥16 位)用占位符保护不丢精度。
- **实测**(dev server + 真实 DOM 操作):
  - 着色:`getComputedStyle` 六类 token 颜色与参考站完全一致;
  - 大整数:示例里 `305667554401374209 / 103248655202358790 / 123456789012345679` 原样显示(未变成 `…200`);
  - 折叠:单节点折叠后 `Object{...}` 可见、body `display:none`;一键折叠 5/5、再点展开 0/5;
  - 行号:输入 13 行、输出 31 行,两侧行高均 22px,首行偏移 10px 对齐,滚动时 `translateY(-scrollTop)` 同步;
  - 压缩 → 1 行;转 XML → 正确头与根节点;保存的文件用 Python `json.loads` 校验通过(4 空格缩进、无首尾空行);复制提示成功;
  - 图片预览:点击图片链接弹出 260×221 卡片,图片 `naturalWidth=400` 正常加载,点击别处自动关闭;
  - 编辑同步:改一个字符串值后左侧文本变成 `{\n    "a": 1,\n    ...`,无多余空行;
  - 错误:`{ "a": 1, }` → 红字 `SyntaxError: Expected double-quoted property name…`,修正后立即恢复;
  - 深色模式:`html.dark` 下容器 `#171c23`、行号槽 `#1f252d`;全屏 `position:fixed` 覆盖 1537×1227,Esc 退出;
  - `type-check` 0 错误、`build` 通过(`JsonViewer` 14.02KB / gzip 5.50KB,CSS 6.36KB)。
- **踩坑**:结果区是 `innerHTML` 动态生成的,拿不到 Vue scoped 的 `data-v` 属性 → 所有 token 样式必须写成 `.jv-target :deep(.jv-key)` 之类,否则颜色完全不生效(首轮实测颜色全是继承色)。

上一次:`9c1d309`:**长图拼接完整实现「布局拼图」功能**(135 布局 / 比例 / 边框 / 水印 / 导出)。
- **左栏**:135 个布局模板(按图片数 2–16 分组,缩略图用 CSS Grid span 还原格子形状),外加「竖向长图 / 横向长图」两种特殊布局(保留原有长图拼接能力,长图模式下加图会自动增行)。
- **中栏**:工具栏(文字 / 箭头 / 方框 / 圆圈 / 随机 / 清除)+ 画布。单元格支持点击上传、拖入整块区域、拖动平移(按溢出量归一化)、方向键微调(Shift 加速)、Delete 清空、双击复位;叠加元素可拖动、可删除、文字可直接编辑。
- **右栏**:画布比例 14 个预设(1:1、16:9、9:16、16:10、4:3、3:4、2:3 6寸、3:2 6寸横、5:7 7寸、7:5 7寸横、4:5 8寸、5:4 8寸横、210:297 A4、297:210 A4横)+ 自定义比例;边框(上右下左分别设)、间距、圆角、背景色、背景图;水印(文字 / 字号 / 透明度 / 旋转 / 稀疏-中等-密集 / 平铺或 5 个单点位置);导出质量(高清 JPG / 标准 JPG / 无损 PNG)、复制到剪贴板、下载。
- **几何一致性**:预览与导出共用同一套「设计坐标」函数(`DESIGN_BASE = 460`,与参考站同基准),`computeRects` 复刻 CSS Grid「行优先 + 稀疏」自动排布(模板全是 span-only),`coverRect` 做 cover 裁剪 + 平移,`roundRectPath` 做圆角,`drawWatermark` 画黑色半透明文字(alpha = 透明度)。预览用绝对定位单元格而非 CSS Grid,避免与导出算法分歧。
- **导出尺寸**:长边固定 2400(标准 JPG 1600),按比例算另一边 —— 与参考站实测一致(1:1 导出 2400×2400)。
- **实测**(dev server + 真实 DOM 操作):
  - 135 个布局**逐一点击**校验:单元格数量 = 标题数字、两两无重叠、无越界,**135/135 通过**;
  - 布局/比例/样式:16:9 → 512×288、边框 20/25/30/35 + 间距 30 + 圆角 24 的格子位置与 `borderRadius` 正确、自定义 3:1 → 512×171;
  - 交互:拖入 2 张图后按 cover 铺满(239×239 显示、超出居中裁切)、拖动 40px → 图片偏移 40px、方向键 3px、双击复位、随机不报错、切布局按索引保留图片、背景图生效、重置设置恢复默认;
  - 导出像素(用 `sips` 转 PNG + 纯 Python zlib 解码校验):4 格 1:1 → **2400×2400**、边框纯白、两格渐变色与间隙位置正确;16 格 16:9 → **2400×1350**,16 个色块中心像素全部匹配、边框与横纵间隙纯白;PNG 提示 `尺寸 2400 × 1350 px`、标准 JPG `1600 × 900 px`;叠加文字进导出(99.6% 白底 + 0.33% 红字)。
  - `type-check` 0 错误、`build` 通过(`ImageStitch` 32.34KB / gzip 11.21KB,CSS 9.94KB)。
- **说明**:参考站的水印是**黑色**文字(透明度即 alpha),本实现一致;工具栏「随机」实现为**打乱已填图片的槽位**(不是随机换布局)。

上一次:`36d2112`:**长图拼接改为「好拼」风格三栏布局**(仅界面,功能与旧版一致)。
- 界面参考 `img.ops-coffee.com/photo/`(好拼):左栏「拼图设置」(拼接方向 / 选择图片)+「图片顺序」列表,中栏画布工具条 + 预览区,右栏「样式调整」(间距 / 限宽 / 对齐 / 背景色)与「导出设置」(下载长图)。
- 设计令牌照抄好拼:主色 `#0052cc`、激活底色 `#e9f2ff`、画布底 `#f4f5f7`、面板 `#fff`、边框 `#dfe1e6`、文字 `#172b4d` / `#42526e` / `#6b7f99`、工具条 `#f8f9fa` + `#dee2e6` 圆角 12;深色模式用 `html.dark .st-app` 映射另一套变量。
- 功能项一个没少:竖向 / 横向、间距 0–100、竖向限宽 240–3000、横向对齐、背景色、多选上传、**拖拽导入**、上移 / 下移 / 单张移除 / 清空、实时预览(显示 `宽 × 高 px`)、导出 PNG。
- 顺手修掉两个旧问题:① 缩略图原来复用 `it.img.src`,而 `loadImage()` 在 `onload` 里已 `revokeObjectURL`,新建 `<img>` 加载会失败 → 改为每张单独 `URL.createObjectURL(f)` 并在移除 / 清空 / 卸载时释放;② 旧 `watch([items.value, …])` 拿的是数组快照,`items.value = []` 之后失去响应 → 改为显式 `render()` + 只对设置项 `watch`。
- 加载改为**串行** `await`,保证拼接顺序 = 用户选择顺序(旧实现 `forEach(async …)` 会按解码完成先后乱序)。
- 实测(dev server + 真实 DOM 操作,3 张 300×200 / 200×300 / 400×150 的图):竖向默认 400×1037、横向 745×150、间距改 30 → 785×150、背景改黑后间隙像素 `#000000`、上移后首像素由红变绿且顺序变 B/A/C、移除第 3 张 → 463×200、清空后画布隐藏 + 占位出现 + 下载禁用;`type-check` 0 错误、`build` 通过(`ImageStitch` 7.86KB / gzip 3.29KB)。
- 踩坑:scoped 样式里写 `:global(html.dark) .st-app` 会被编译成裸 `html.dark{…}`,把 `.st-app` 丢掉、等于给 `<html>` 设背景和边框 → 必须写成 `html.dark .st-app`(与 `DesktopHome.vue` 的 `html.dark .ctx` 一致)。

上一次:`b44ba7d`:**默认桌面清单按用户指定调整 + 二维码生成/解析合并**。
- 默认桌面(`config/appCatalog.ts` 的 `DEFAULT_DESKTOP_IDS`)改为用户指定的 15 项与顺序:本地媒体浏览器、局域网文件直传、JSON 查看器、颜色工具、便签墙、二维码生成、时间戳转换、翻译工具、IP 归属地查询、待办清单、URL 参数解析、编码解码、配色方案、JSON 生成器、本地漫画阅读器(均以 `CATALOG_MAP.has()` 过滤,键名逐个核对存在且唯一)。
  - 注意:只影响首次打开/重置布局;已有本地状态(`utools_desktop-state`)不会被覆盖,老用户可在「设置 → 重置布局」拿到新默认。
- **二维码生成 + 解析合并为一个应用**(`src/views/QrcodeTool.vue`,路由 `/qrcode-tool`,名称仍为「二维码生成」,内含「生成二维码 / 解析二维码」两个 tab):
  - 删除独立应用 `qr-decode`(`tools.ts` 条目 + `src/views/QrDecode.vue`),目录总数 108 → **107**(79 桌面 + **28** 路由),图片工具 12 → 11;
  - 生成参数对齐草料 `cli.im/text/other`:内容类型模板(文本/网址/电话/短信/邮件/WiFi)、码制(仅 QR,界面上标注汉信码/PDF417/Data Matrix 不支持)、容错率(L 7% / M 15% / Q 25% / H 30%)、尺寸(300/400/600/自定义 128–1024)、码边距(0–10 个色块,直接作为 `qrcode` 的 `margin`)、前景/背景色、中心图片与大小(有图自动 H 级);
  - 下载新增 **SVG**(矢量,不含中心图片,会提示),PNG 仍按当前设置重新生成后导出;
  - 解析沿用 jsQR + 3 级放大重试,新增「打开链接」(仅 http/https 时可用);
  - 依赖未新增:仍只用 `qrcode` 与 `jsqr`(原本就有的懒加载依赖)。
- 校验:`type-check` 0 错误、`build` 通过(`QrcodeTool` 159.64KB / gzip 58.02KB,含 jsqr+qrcode);dev server 下 `/qrcode-tool` 返回 200、模板与 `appCatalog` 模块均正常编译,默认清单顺序已从编译产物核对。
- 说明:用户提供的参数截图本机无法读取(模型不支持图片输入),参数以 `cli.im/text/other` 页面上可见的项为准;若截图还有额外参数需要补,告知即可。

上一次:`fd313bd`:**修复 CI 构建失败(vue-tsc 模板类型误判)**。详见第 8 节。
- 现象:GitHub 推送后 Cloudflare Pages 构建失败,`vue-tsc --noEmit` 在 `src/views/apps/TotpAuth.vue` 第 242/247/250/253/256/263/266/274 行报 `TS2339: Property 'value' does not exist on type '{ visible, label, issuer, secret, digits, period, algo, uri }'`;本地同样命令却 0 错误。
- 定位过程:
  - 先确认不是我们的代码逻辑问题:本地/干净克隆 `1d0e68c` 均通过;远程 main 已被新提交 `1725481 重置package-lock.json` 覆盖(由另一侧推送),该提交把 `element-plus` 从 2.14.7 提到 **2.14.8**、`vue` 3.5.44→3.5.45、`vue-tsc`/`@vue/language-core` 3.3.13→3.3.14。
  - 在 `/tmp` 干净克隆 `1725481` + `npm ci` 后**稳定复现**全部 8 个错误;把 `vue-tsc` 退回 3.3.13 仍报错,排除 vue-tsc 版本。
  - 用最小用例二分:`el-dialog` + `el-form-item` + `<el-input placeholder="otpauth://totp/...?secret=...">` 三者组合才触发;把 placeholder 换成不含 `://` 的字符串即消失。结论:**vue-tsc 3.3.14 处理模板里含 `://` 的静态属性值时,会把它当类型解析,连带把同一节点的 `v-model` 目标误判为 ref**,报 `Property 'value' does not exist`。这是上游类型解析缺陷,不是业务 bug。
- 修复(commit `fd313bd`):`TotpAuth.vue` 把该 placeholder 提为常量 `URI_PLACEHOLDER` 并用 `:placeholder="URI_PLACEHOLDER"` 绑定,保留原提示文案;附注释说明原因,防止以后改回内联写法。
- 验证:本地 `type-check` 0 错误、`build` 通过;干净克隆 `fd313bd` + `npm ci` 后 `npm run build` 通过(等价 CI 环境)。
- 遗留风险:仓库里还有 6 处 `placeholder` 含 `://`(`AddAppPage.vue` ×2、`QrcodeTool.vue`、`ApiTester.vue`、`UrlParser.vue`、`WebSocketTest.vue`),当前不触发报错,但若以后被包进 `el-dialog` / `el-form-item` 或上游类型再收紧,可能复现同样问题。

上一次:`eabe8ca`:**局域网直传手动配对码改为 6 位数字房间**。详见下方。
- 移除整条「复制粘贴 SDP 配对码」链路(`packCode` / `unpackCode`、配对码二维码、邀请码 / 应答码输入框与对应 CSS)。
- 新流程:任一方点「随机生成并加入」得到 6 位数字(100000–999999,`crypto.getRandomValues`),另一方输入同一数字点「加入房间」;双方在公共 MQTT 主题 `utools/lanx/room/v1/<6 位码>` 内交换 `join` / `offer` / `answer` / `ice`,文件仍走 WebRTC DataChannel。
- 角色自动判定:比较双方 `myId` 字典序,小的一方发 `offer`,避免 glare;**不需要区分谁是发起方**。
- 可靠性:房间内每 2.5 秒重发 `join`,未收到 answer 时重发 offer、未连上时重发 answer;发 SDP 前 `waitIceGather(p, 2500)` 让 SDP 自带候选;`roomOffering` / `roomAnswering` 防止并发重复协商。
- 生命周期:`startNegotiateWatchdog` 超时与 `iceConnectionState=failed` 都会 `resetPairing()`(退订房间、停定时器、关 PC)并展示原因;`disconnect()` 统一 `leaveRoom()`;MQTT 重连时自动补订阅当前房间;大厅邀请在配对模式下自动 reject,避免弹窗打断。
- **能力变化**:该模式依赖公共 MQTT(与在线大厅同一条通道),不再具备「信令不可达时离线兜底」的能力;页面文案与 `config/tools.ts` 描述已同步改写。
- 已知限制:6 位码只有约 100 万组合,且房间主题在公共 broker 上可被猜测/碰撞;房间只容纳一对设备,第三个加入者会被忽略。不要在配对码模式下给陌生人传敏感文件。
- 实测:Node 脚本验证房间主题双向收发正常(`broker.emqx.io` 会回显自身消息,页面用 `from === myId` 过滤);`type-check` 0 错误、`build` 通过(`LanTransfer` 24.59KB / gzip 9.11KB)。真实 P2P 连通性仍需真机验证。

上一次:`7a0619e`:**局域网直传「接受后无反馈」定位与修复**(信令正常、ICE 候选为 0)。详见第 8 节。
- 商店:最近打开横条、搜索分组(最近打开 / 最匹配 / 相关结果)+ 结果统计、网格↔列表(`storeView` 持久化)。
- 桌面:搜索框聚焦且为空 → 「最近打开」分组;输入关键词 → 「搜索结果」分组;点命中即打开并 `pushRecent`(去重前移,上限 12)。
- 实测:商店切换视图后刷新仍为列表;最近打开 2 条;搜「图片」→ 最匹配 12 + 相关 14 = 「26 个结果 · 2 组」;桌面聚焦 → 「最近打开 2」,输入「端口」→ 「搜索结果 1」,打开窗口后 `recentIds` 顺序正确维护。

---

## 4. 架构与文件地图

```

> Node 版本:`^20.19.0 || >=22.12.0`(Vite 7 的要求;`package.json` 的 `engines` 已于 `47f9a8a` 对齐,此前写的 `>=18.0.0` 偏旧)。
src/
  main.ts / App.vue              # 入口;三选一渲染:桌面模式的整页二级页(<router-view> + 返回按钮)/ DesktopHome / 经典列表(侧边栏 + 卡片)
  config/
    tools.ts                     # 32 个「有路由的工具」注册表
    desktopApps.ts               # 82 条「浮层应用」注册表(2 条被排除)
    appCatalog.ts                # ★ 唯一目录源:CATALOG / CATALOG_MAP / STORE_CATEGORIES /
                                 #   DEFAULT_DESKTOP_IDS / RELEASE_BATCHES / searchCatalog
    wallpapers.ts                # 6 组渐变 + 5 张内联 SVG 壁纸(无外链)
    collageLayouts.ts            # 长图拼接的 135 个布局模板
    syncScopes.ts                # ★ 云同步范围声明:新应用接入同步只加一行
  stores/
    app.ts                       # 深色模式 + 工具收藏(localStorage 前缀 utools_)
    desktop.ts                   # ★ 桌面状态 v2:单键 utools_desktop-state
    sync.ts                      # 云同步引擎(邮箱魔法链接登录 / LWW 拉取 / 防抖推送 / 离线队列)
  components/desktop/
    DesktopHome.vue              # 桌面:壁纸/系统栏/时钟/搜索/图标网格/Dock/右键菜单
    StorePage.vue                # 应用商店整页(分类 + 搜索分组 + 最近 + 视图切换)
    SettingsPage.vue             # 设置整页(外观/隐藏应用/布局/备份)
    AddAppPage.vue               # 手动添加网站
    AppWindow.vue                # 浮层窗口(teleport to body)
    AppIcon.vue                  # 统一图标:favicon → emoji → EP 图标 → 首字
  components/AppErrorBoundary.vue # ★ 组件级错误边界(渲染/生命周期/事件异常 → 重试)
  router/index.ts                # import.meta.glob 动态路由 + ?p= query 深链接
  services/supabase.ts           # Supabase 客户端(动态加载;未配置 env 返回 null)
  utils/zip.ts                   # 纯前端 ZIP 打包 / 读取(在线解压 / PDF 转图片 / PDF 工具箱 / 批量处理共用;长任务用 buildZipAsync)
  utils/pdfjs.ts                 # ★ pdf.js 单例加载(垫片 + ?worker&url/workerSrc),PdfToolkit / PdfToImage 共用
  utils/upload.ts                # XHR 上传进度 sendWithProgress(仅 multipart 文件上传,支持 AbortSignal)
  utils/taskProgress.ts          # ★ 本地长任务进度状态 useTaskProgress(begin / update / setDetail / finish)
  components/TaskProgress.vue    # ★ 右下角进度浮层(确定 / 不确定进度),配合 useTaskProgress 使用
  utils/pwa.ts                   # Service Worker 注册 + 「发现新版本 / 立即刷新」
  styles/desktop-pages.css       # 整页共用样式(--zt-* 变量,亮/暗两套)
  views/apps/*.vue               # 桌面应用视图
  views/*.vue                    # 32 个路由工具视图 + Home
scripts/verify-dist.mjs          # npm run verify 的 dist 自检(入口 / manifest / sw.js / 资源)
scripts/gen-icons.mjs            # PWA 图标生成(零依赖)
```

关键设计(改动前必读):
- **目录是静态的,状态只存「用户选了哪些 key」**。所以新增应用后,老用户刷新就能在商店看到,不会出现一次性快照永不过期的问题。
- **懒加载视图外面统一包 `AppErrorBoundary`**:新增整页 / 浮层入口时不要再裸放 `<router-view>` 或 `<component :is>`,否则一个组件崩溃会连带整站白屏。
- **目录三态**:已添加 `desktopIds` / 已隐藏 `hiddenIds`(可恢复)/ 未添加(仅商店可见)。
- **`items` 由目录实时派生**,不要在 store 里缓存应用元数据。
- 深链接与路径:整页应用用真实路径(工具 path / 桌面应用 `/app/<key>`,见 `router/index.ts`),面板用 `?p=` query;**不要 `window.history.replaceState`**。

### 4.1 新增一个应用的 SOP(照做即可)

1. 写视图(纯前端优先,不引新依赖):桌面应用 `src/views/apps/YourApp.vue`;路由工具 `src/views/YourTool.vue`(文件名 = key 的 PascalCase,路由由 `router/index.ts` 的 `import.meta.glob` 自动生成);
2. 注册:桌面应用在 `config/desktopApps.ts` 追加条目(`key/name/short/desc/icon/accent/category/comp`);路由工具在 `config/tools.ts` 的 `TOOLS` 追加 `ToolMeta`(带 `isNew: true`),需要整页打开的再加入 `appCatalog.ts` 的 `FULLSCREEN_APPS`;
3. `config/appCatalog.ts` 的 `RELEASE_BATCHES` **追加一批 key 数组(路由工具与桌面应用都要)**——漏了这步 `releasedAt` 为 0,「最新上架」看不到(`office-viewer` / `pdf-toolkit` / `id-photo` 三个路由工具就漏过,`47f9a8a` 才补上);
4. 若用新分类,同时扩展 `desktopApps.ts` 的 `category` 联合类型**和** `appCatalog.ts` 的 `APP_CATEGORY_MAP`;
5. `npm run type-check` → `npm run build` → 浏览器实测(打开商店 → 找到卡片 → 打开 → 真实操作一遍);
6. commit + push,并同步本文件第 3 节的数量与第 8 节时间线。

---

## 5. 已完成功能清单

**桌面(默认首页)**:壁纸(渐变 / 内联 SVG)、顶部系统栏、时钟、中央搜索(拼音,`pinyin-pro`)、圆角图标网格、分页、底部 Dock(4 个系统入口 + 用户固定应用)、右键菜单、双击空白隐藏图标、图标尺寸 / 风格 / 玻璃质感 / 显示标签等偏好、聚焦显示「最近打开」。

**应用商店(整页)**:112 个应用、9 个分类计数、最新上架 / 最受欢迎 / 全部应用、拼音与别名搜索、搜索分组与结果统计、最近打开横条、网格 / 列表切换(持久化)、「添加 / 已添加」与「打开」、手动添加任意网站。

**设置(整页)**:外观与壁纸、隐藏应用管理(可恢复)、桌面布局与交互偏好、自定义站点、本地数据用量、导出 / 导入 JSON 备份。

**窗口**:应用以浮层窗口打开,可最大化(双击标题栏 / 绿灯 / 右上角按钮,按应用记忆状态)、可关闭,加载态占位;路由工具与桌面应用共用 `AppIcon`。工作区 / 画布 / 阅读类应用(见 `appCatalog.ts` 的 `FULLSCREEN_APPS`,共 16 个)以**独立路径二级页**打开:桌面模式下 `App.vue` 命中路径即渲染 `<router-view>` 全屏页(左上角浮动返回),浏览器返回回来源页;其余应用保持 1100px 圆角浮层。

**112 个应用**:覆盖效率 / 开发 / 设计 / 生活 / 文本 / 图片(含 PDF 转图片、证件照制作)/ 视频(转码、拼接、格式对比,可选本机 ffmpeg 助手处理 GB 级文件)/ 数据文件(含 Office 文档预览、PDF 工具箱)/ 局域网九类。

> **长图拼接(`/image-stitch`)已升级为完整「布局拼图」**:135 个布局模板 + 14 种画布比例 + 边框/间距/圆角/背景/水印 + 高清 JPG/PNG 导出 + 剪贴板,同时保留竖向/横向长图模式。详见 3.3。
>
> **JSON 查看器(`/json-viewer`)已对齐 json.cn/jsononline**:双栏 + 行号 + 可拖动分隔条,结果区工具条(压缩/转XML/行号/清空/保存/复制/折叠/示例/保留转义/全屏)、语法着色、折叠、键值直接编辑、网址自动变链接、**图片地址点击看小图**。详见 3.3。

---

## 6. 未完成项

### A. 以前的主线:按找Tab 补齐应用 —— ✅ 已结束
P5-1~P5-4 共 20 个应用全部完成。找Tab 非游戏应用已基本覆盖。

### B. 曾待拍板的应用 —— ❌ 用户已明确「都不需要做」(2026-11-12)
> **不要再提议、不要开工。** 保留清单只为解释历史讨论,不代表待办。
>
> 例外(以用户后续指令为准,均已完成):**真云同步** → 2026-11-13 Supabase P1;**PDF 套件** → `pdf-toolkit`、**图片去背景** → `id-photo`(均 2026-11-19)。详见第 8 节。

| 项 | 当初的评估 |
| --- | --- |
| 图片去背景 | 需 ML 模型或第三方 API,体积 / 隐私成本高 |
| PDF 裁剪 | 可引入 `pdf-lib` 纯前端做,约 +150KB |
| 随机图片 | 需外链图源,稳定性不可控 |
| 浏览器插件 | 目前只有书签小工具(`?add=`) |
| 真云同步 | 与「数据只存本机」的约定冲突 |

已完成(勿重复开发):`whois-lookup`(RDAP 直连)、`unzip-tool`(原生 DecompressionStream,零依赖)、`svg-editor`(零依赖矢量编辑),见第 8 节。

### C. 工程债(可延后)
- ~~大 chunk 警告~~ ✅ 已优化(2026-11-11,`663740f`):改为按需分包,首屏 JS 3.4MB → 1.5MB;`vendor-markdown` / `heic2any` / `ImageToPdf` / `CronParser` / `mqtt` 等只在用到时加载。
- ~~Element Plus 全量引入~~ ✅ 已完成(2026-11-11,`8984563`):按需引入 + `onlyExplicitManualChunks`,首屏 1.5MB → 0.9MB,`vendor-ui` 消失,详见第 8 节。
- ~~仍 >1MB 的 `vendor-markdown`~~ ✅ 2026-12-01 已降到 197KB(`src/utils/highlight.ts` 按需注册语言);现在只剩 `heic2any`(1.35MB,仅打开 HEIC 相关应用时加载)与 pdf worker(约 1.1MB,仅 PDF 页面加载),暂不处理。
- ~~`package.json` 里的 `jimp` 残留~~ ✅ 已于 2026-11-25 移除(`82de697`,连同 0 引用的 `lodash-es` 与 `@types/lodash-es`)。
- `LanTransfer.vue` 的**真实 WebRTC 连通性仍未人工验证**:内置 Review 浏览器没有可用 WebRTC(`localDescription` 无 candidate,ICE 恒 `new`),自动化只测过 UI / 信令流程。**需在真 Chrome + 手机验证,不要误判为代码 bug**。2026-11-12 起「手动配对」已改为 6 位数字房间,其信令同样只做过 MQTT 层面的收发验证。
- ~~云同步 P1 缺陷~~ ✅ **2026-12-01 已修复,策略:本地优先 + 补推**:
  - `TodoList.vue` / `StickyNotes.vue` / `ExpenseTracker.vue` 全部改走 `utils/common.ts` 的 `storage.set`(键名 `todo` / `stickynotes` / `expense`,封装自动加 `utools_` 前缀),写入后派发 `utools:ls-mutated`。
  - 未登录也监听写入并持久化 `sync-pending`;登录 / 会话恢复走 `afterLogin()`:先 `supplementLocalScopes()` + `flushPending()` 补推本地,再 `pullAll()` 拉云端。
  - `pullAll()` 的判定顺序:① scope 在待推队列 → 跳过云端覆盖;② 本地有内容但从未同步(`sync-local-times` 无记录)且 `preferLocalOnFirstSync` → 入队补推;③ 其余按 `updated_at` LWW;采用云端后立即 `markLocalTime(remote.updated_at)`,避免下次启动把云端数据当成本地新数据再推回去。
  - `push()` 成功后才写 `markLocalTime`;推送失败保持「未同步」状态,待推队列不丢。
  - `desktop-state` 不启用本地优先(保持新设备云端优先),避免默认布局覆盖云端;空数组 / 空对象视为「无内容」,同样让云端数据落下。
  - 验证方式:esbuild 打包 `stores/sync.ts` + 假 localStorage / 假 Supabase,覆盖 7 个场景(本地补推、空本地采用云端、云端无行、未登录改动、云端更新、本地较新、desktop-state 云端优先)全部通过。**仍未用真实 Supabase 账号做过端到端登录验证**,下次有账号时补一次。
- **Excel 解析已从 SheetJS `xlsx@0.18.5` 换成 `exceljs@4.4.0`**(2026-12-01):消除「原型污染 / ReDoS、npm 无修复」的 high 告警;`.xlsx / .xlsm` 正常,旧版 `.xls` 不再支持并提示另存。代价是 OfficeViewer 懒加载 chunk 529KB → 1134KB(gzip 172KB → 329KB),只在打开该页时加载。`zip.ts` 只处理 xlsx 内部的 ZIP 媒体,不依赖解析库。
- **长任务进度已覆盖主要文件处理,仍有三处可补(非缺陷,按需再做)**:OfficeViewer 导出超大工作表 CSV / JSON(同步双层循环)、IdPhoto 自动抠图(同步像素循环,已有 `v-loading`)、JsonViewer / JsonGenerator 超大 JSON 解析。这三处只能做「先让出一帧 + 不确定进度条」,没有真实百分比;单图类(九宫格、水印、裁剪)实测很快,不接。
- 依赖大版本升级:pinia 2.3.1 → **4.1.0 已完成**(2026-12-01);**vue-router 4.6.5 → 5.6.0 已完成**(2026-12-01,v5 只是把 `unplugin-vue-router` 并入核心,运行时无破坏性变更,peer 要求的 vue ≥3.5.34 / vite ≥7.3.0 / pinia ≥4.0.2 都已满足);**TypeScript 7 仍未做**(原生 Go 编译器,`typescript@7` 只暴露 `./unstable/*` API,`vue-tsc@3.3` 依赖的经典 JS API 尚不兼容,升级后 `type-check` 很可能直接不可用,需等 vue-tsc 官方适配)。
- 全仓库另有 7 处模板 `placeholder` 含 `://`(`AddAppPage.vue` ×2、`QrcodeTool.vue`、`ApiTester.vue` ×2、`UrlParser.vue`、`WebSocketTest.vue`),当前不报错;若再出现 `fd313bd` 那类 TS2339,改成 `:placeholder="常量"` 即可。
- 目录里的**两组同名应用已改名**(2026-12-01,用户确认):`text-counter`「文本统计」→ **字数统计**(路由工具,文本工具);`text-stats`「文本统计」→ **文本分析**(桌面应用,效率工具);`color-tool`「颜色工具」→ **颜色取色与对比度**(路由工具,图片工具);`color-toolkit`「颜色工具」→ **配色助手**(桌面应用,设计资源)。只改显示名与页面标题,key / 路由 / 桌面图标不动。

---

## 7. 踩坑清单(按「下次最容易再踩」排序)

1. **必须跑 `npm run build`**,只跑 type-check 会漏掉模板 codegen 崩溃。批量定位:`node -e` 调 `@vue/compiler-sfc` 的 `compileTemplate()` 扫 `src/views/apps/*.vue`。
2. **`v-if` 与 `<template v-else>` 之间不能夹任何元素**(连 `<input hidden>` 也不行),否则 codegen 报 `Cannot read properties of undefined (reading 'type')` / `Codegen node is missing`。修法:把中间元素移到 `v-if` 之前;中间只留 HTML 注释是安全的。已修 `ImageToBase64`、`NineGridCut`、`ImageCrop`(这个坑已经踩过三次)。
3. **新增应用必须改两处 + 追加 `RELEASE_BATCHES`**(见 4.1)。`CATALOG` 由注册表派生,**不要另建目录**。
4. **`category` 是字面量联合类型**。用 `数据文件`/`图片工具`/`文本工具`/`局域网` 时,`desktopApps.ts` 的联合类型与 `appCatalog.ts` 的 `APP_CATEGORY_MAP` **都要加**。
5. **Vue 3 响应式**:push 进 `ref([])` 的 raw 对象后续赋值不触发更新(表现为永远「压缩中」)→ 必须取回响应式代理再改;computed 读模块级 `let` 变量不建立依赖 → 改 `ref`。已修 `ImageCompress.vue`、`ImageCrop.vue`。
6. **`teleport to="body"` 拿不到 `.desktop` 上的 CSS 变量**:右键菜单 `.ctx` 必须在自身定义 `--fg` / `--glass-bg` / `--shadow` 并在 `html.dark` 覆盖。
7. **深链接与路径约定(2026-11-12 起更新)**:整页应用(见 `FULLSCREEN_APPS`)现在有**真实路径**——路由工具用 `tools.ts` 的 path,无路由的桌面应用挂 `/app/<key>`(`router/index.ts` 生成),点击即 `router.push`,浏览器返回回原页面(对齐找Tab 的 /json-format 模型);商店/设置等面板仍用 `?p=` query + `router.push` 留历史栈;书签小工具 `?add=` 收敛地址与「直达路径浮层收敛到 /」仍用 `replace`。不要用 `window.history.replaceState`。
8. **`AppIcon.vue` 外链 favicon 会失效**:用 `imgFailed` + `watch(iconUrl)` 回退到 emoji → EP 图标 → 首字;`AddAppPage` 会 `new Image()` 预检 URL。
9. **图标名要验**:注册表里写的是字符串名,新增前 `node -e "...'X' in require('@element-plus/icons-vue')"`(`headphones` 不存在 → `Headset`;没有 `Left` → 用 `ArrowLeft`)。
10. **`el-radio-group` 的 `@change` 显式标注类型**:模板内联 `(v) => …` 会让参数隐式 `any` 过不了 type-check → 抽成 `(v: string | number | boolean)` 的命名函数。
11. **`el-select allow-create` 的自定义值要归一化**(字节换算里 `MB`/`MiB`/`M` 都得认),否则显示对、算出 NaN。
12. **CURL 格式化**:多行 curl 的 JSON body 必须压成单行;`fetch()` 的 JSON body 用 `JSON.stringify(对象)`,别二次 stringify。
13. **本地 HTML 预览 iframe 沙箱**:只给 `allow-scripts` 会让 frame 变不透明来源,父页面 `contentWindow.document` 抛 `SecurityError`;本地编辑器用 `allow-scripts allow-same-origin`。
14. **选文件的 `input.files` 必须快照成数组再清空 `input.value`**,否则 Blink 会连带清空 FileList(表现为「选了文件夹什么都没显示」)。已在 `LocalMedia.vue`、`ImageStitch.vue`(`onFileChange` 里 `Array.from(input.files)` 再 `input.value = ''`)各踩一次。
15. **排序一律用 `naturalCompare`**(`localeCompare` 加 `{numeric:true}`),不要直接 `localeCompare`,否则 `10 - …` 会排在 `1 - …` 前面。
16. **依赖 API 事实**:cron-parser v5 只有 `CronExpressionParser.parse` 且 `next()` 要 `.toDate()`;cronstrue 用 `cronstrue/i18n` + `zh_CN`;marked v18 的 renderer 收到 token 对象;gifenc `writeFrame(Uint8Array, w, h, {palette, delay})`;exifr 去掉 `ifd0: true`。
17. **自动化验证假象**:后台标签页里 `<transition>` 的 leave 收不到 `transitionend`,`.win-overlay` 会残留 `win-leave-active` 且 `opacity:0` —— 不是 bug,判关闭请看 class / opacity 或直接 reload,别去改 `AppWindow.vue`。
18. **Code Mode 的 `browser.evaluate` 里没有 `setTimeout`**:延时必须在**页面脚本内部**声明 `const sleep = ms => new Promise(r => setTimeout(r, ms))`;导航(`location.href` / `reload`)必须单独一次 eval;`input.focus()` 对已聚焦元素不再触发 `focus`,验证下拉用 `dispatchEvent(new FocusEvent('focus'))`。
19. **headless Chrome 截图会挂死**:`--user-data-dir=<新目录>` + `--no-proxy-server` 组合会卡十几分钟;可靠写法是不带这两个参数、`localhost:<port>`、`--virtual-time-budget=6000`,并用 `subprocess.run(..., timeout=75)` 兜底。**macOS 没有 `timeout` 命令**。
20. **运行时校验目录时 esbuild 遇到 `.vue` 动态 import 会报 `No loader is configured for ".vue"`**:加 stub 插件,或直接正则抽注册表 `name:`;Pinia 运行时测试要把 `pinia`/`vue`/`vue-demi` 标 external。
21. **`manualChunks` 不要把全部 `node_modules` 归到一个 `vendor`**:只被懒加载视图使用的重库(jsPDF、mqtt、papaparse、cron-parser)会被塞进首屏 chunk 一起预加载。正确做法:只为首屏必需的运行时(vue / vue-router / pinia / pinyin-pro)建 `vendor-core`,其余 `return undefined` 让 Rollup 跟随按需 chunk;改完看 `dist/index.html` 的 preload 列表验证。
22. **scoped 样式里深色覆盖不要写 `:global(html.dark) .xxx`**:Vue 会把它编译成裸 `html.dark{…}`,把后面的选择器整个丢掉 —— 等于直接给 `<html>` 元素设背景/边框,污染全局。正确写法是 `html.dark .xxx`(编译成 `html.dark .xxx[data-v-x]`),参考 `DesktopHome.vue` 的 `html.dark .ctx`。验证方法:`grep -o "html\.dark[^{]*{" dist/assets/xxx.css` 看 `.xxx` 是否还在。
23. **`innerHTML` 动态生成的节点拿不到 scoped 的 `data-v` 属性**:样式全部失效、只剩继承色(表现为「语法高亮不生效」)。必须写成 `.父容器 :deep(.子元素)`;`::before` / `::after` 也一样要放进 `:deep()` 里。已在 `JsonViewer.vue` 踩过。
24. **`v-if` / `v-else-if` 切换出来的元素,在同一个 tick 里 `ref` 还是 `null`**:解析完立刻 `renderTarget()` 会拿到旧 DOM 或 null(表现为「点了示例结果区是空的」)。要 `void nextTick(renderTarget)`。
25. **接入云同步的键必须经 `utils/common.ts` 的 `storage.set` 写入**:直接 `localStorage.setItem` 不会派发 `utools:ls-mutated`,`stores/sync.ts` 收不到变更、永远不会推送(待办 / 便签 / 记账曾因此不推送,2026-12-01 已全部改走 `storage.set`)。`storage.set` 会自动加 `utools_` 前缀,所以传给它的键名不要再带前缀。
26. **长任务进度浮层必须在阻塞计算前让出一帧**:`task.begin()` 后若立刻进入同步 `for` 循环 / `canvas.toBlob()` / 大数组 `map`,Vue 的 DOM 更新还没渲染,进度条要等任务结束才出现。正确写法是 `begin()` → `await new Promise(r => requestAnimationFrame(r))` → 再计算。已在 `CsvViewer`、`ImageStitch` 导出里处理。
27. **多文件 ZIP 打包一律用 `buildZipAsync()`**:同步 `buildZip()` 在大文件上会占满主线程,按钮 loading / 进度浮层都不会动(假死)。`buildZipAsync()` 逐条目让出并回报进度;只在确实不需要进度的小数据场景保留同步版。
28. **`TaskProgress` 固定 `z-index: 2200`**:页面自建全屏遮罩时不要把 z-index 设得比它高,否则进度被盖住(如 `PdfToolkit` 的 `busy-mask` 用 2000)。同一页面同时用两种遮罩时,优先合并成一个。
29. **`package-lock.json` 要按 Cloudflare 的 npm 10 生成**:本地 npm 11 生成的 lock 可能把 dev 版 `unplugin@2.3.11` 提升到顶层、prod 版 `3.7.0` 嵌套;Cloudflare 的 `npm ci`(npm 10)会报 `Missing: unplugin@3.7.0 from lock file`。修法:`npx -y npm@10.9.2 install --package-lock-only`,再 `npx -y npm@10.9.2 ci --dry-run` 验证。2026-12-01 因 vue-router 5 引入 `unplugin@3.7.0` 踩过一次。
30. **pdf.js 的 worker 只用 `pdfWorker.ts?worker&url` + `GlobalWorkerOptions.workerSrc`,不要自己 `new Worker` + `workerPort`**:后者首个 `GetDocRequest` 可能赶在 worker 就绪前发出而丢失,表现是「第一次选文件没反应,再选一次就能用」,且解析阶段没有 `numPages`,进度条所在的设置区还没渲染,用户完全看不到反馈。`PdfToolkit` 与 `PdfToImage` 均已在 2026-12-01 统一为 `workerSrc`,并抽到 `utils/pdfjs.ts`。
31. **禁止在模板表达式里 `URL.createObjectURL()`**:模板每次重渲染都会执行,`<img :src="objUrlOf(item.blob)">` 会不断产生新地址且旧地址永不回收,表现为图片闪烁、内存持续上涨。2026-12-02 已修 `ImageConverter` / `ImageBatchProcess`,正确做法是条目创建时算一次 `thumbUrl`,`remove/clear/onBeforeUnmount` 时 `revokeObjectURL`。
32. **`iframe` 的 `sandbox` 不要同时给 `allow-scripts` 与 `allow-same-origin`**:同源 + 可执行脚本时,iframe 内代码能直接读写父页面 DOM / `localStorage`(Supabase 会话也在里面),等于没有沙箱。`HtmlEditor` 已改为只给 `allow-scripts`。

---

## 8. 历史时间线(压缩版,查旧 commit 时用)

### 早期(2026-10-29 ~ 11-09)· 纯工具站
- 27 个路由工具 + Home/Sidebar/CommandPalette;`utils/common.ts`、`utils/image.ts` 成型。
- 本地媒体浏览器(`LocalMedia.vue`,HEIC 走 `heic2any` 动态加载)、本地漫画阅读器(`LocalManga.vue`,`webkitdirectory` + `naturalCompare`)、局域网直传(`LanTransfer.vue`,MQTT 信令 + WebRTC DataChannel,并新增 `lan`「局域网」分类)。
- 移除过:便签、书签管理、程序员计算器,以及旧的「最近使用」特性(现在的「最近打开」是 11-11 新做的,不要混淆)。
- 起草并否决了 fswatch + launchd 自动提交方案;**如发现 `~/Library/LaunchAgents/` 有残留 plist 应删除**。

### 2026-11-10 上午 · 按旧节奏扩应用
- `e947574`:修两处模板问题(九宫格切图、图片转 Base64 的 `v-if`/`v-else` 夹 `<input hidden>`),提交此前未提交的 5 个应用。
- `2783321`:节拍器、URL 参数解析、JWT 解析、文本行处理、SVG 图案生成器。

### 2026-11-10 起 · 主线转向「完整模仿找Tab」
- 范围约定见第 0 节与 README;游戏与阅读类整体排除。
- `e5648b3` P0:统一目录 + 状态 v2 + 壁纸预设。
- `8c03f48` P1:桌面模式设为默认首页(壁纸/系统栏/时钟/搜索/网格/Dock/右键菜单),新增 `AppIcon.vue`。
- `d95f732` P2–P4:商店 / 添加 App / 设置三个整页,删除旧 drawer;`?p=` 深链接;书签小工具;修 `teleport` 的 CSS 变量问题。
- P5-1 `d785ccc`:字节换算、ASCII 码表、HTTP 状态码、CURL 格式化、JSON/CSV 转换。
- P5-2 `118e7b2`:图片压缩、图片裁切、随机头像、印章生成器、代码美化截图(修了 raw 对象不响应、computed 读 `let` 两个响应式坑)。
- P5-3 `8d00ff1`:浏览器环境检测、WebSocket 测试、HTML 编辑器、四象限笔记、防休眠(Wake Lock 被拒 → 音频回退)。
- P5-4 `a229bc0`:IMEI 校验生成(卢恩算法)、手速测试、字帖生成器、算术题生成器、端口速查。
- 文档 `e63c1f3` + README 重写 `c3012b2`(桌面形态 / 105 应用 / 8 类计数,与实测一致)。
- `42898e2` + `d43fae7`:B 类选定项——最近打开 / 搜索分组 / 网格列表切换(详见 3.3)。
- `e5fcab1`:交接文档重写为速览式结构(第 0 节速览 / 4.1 新增应用 SOP / 20 条踩坑)。
- `663740f` + 文档:分包改为按需加载,首屏 JS 3.4MB → 1.5MB(详见 3.2);已实测桌面、商店 106 卡、图片转 PDF、哈希生成器(SHA-256 校验)、Cron 解析均正常且重库仅在打开时加载。

### 2026-11-11 · Whois 查询(B 类用户选定)
- `whois-lookup`「Whois 查询」(`src/views/apps/WhoisLookup.vue`,开发工具,图标 `Aim`):通过 `https://rdap.org/{domain|ip}/<查询值>` 自动路由到对应注册局,解析注册商 / 滥用邮箱 / 域名状态(中英映射)/ 注册与到期时间 / 剩余天数 / DNS / DNSSEC,保留原始 JSON 可复制,最近查询落本地(`utools_whois-recent-v1`);15s 超时与 404 / 429 / CORS 失败均有明确提示,并提供「在新标签页查看原始 RDAP」兜底。
- 实测:example.com(注册商 RESERVED-IANA、到期 2027-08-13、剩余 275 天、Cloudflare NS、DNSSEC 已签名、3 条状态中文)、不存在的域名(404 文案正确)、`8.8.8.8`(IP 网络 `NET-8-8-8-0-2` + 滥用邮箱)、`https://www.GitHub.com/foo?x=1`(归一化为 `github.com`)、非法输入格式提示。
- 已知限制:`.cn` 等少数后缀没有 RDAP,或注册局未开放 CORS,此时只能走「原始 RDAP」链接;查不到历史 Whois 与隐私字段。

### 2026-11-11 · 在线解压(零依赖)
- `unzip-tool`「在线解压」(`src/views/apps/UnzipTool.vue`,数据文件,图标 `Box`):纯前端解析 ZIP 中央目录,支持 store(0) 与 deflate(8);
  - 解压走浏览器原生 `DecompressionStream('deflate-raw')`,**不引入 fflate / JSZip 等任何依赖**;
  - 导出用内置「不压缩 ZIP 打包」实现(CRC32 + UTF-8 标志),把多个文件一次性交给浏览器,避免逐个下载被拦截;
  - 文件名编码:先严格 UTF-8,失败再 GBK(解决 macOS `zip` 写 UTF-8 却不置 0x800 标志导致的乱码);
  - 支持文本 / 图片预览、文件名筛选、单文件下载;加密包、ZIP64、rar / 7z 给出明确不支持提示。
- 实测(用 `zip` 生成含中文名、目录、store 与 deflate 混合的测试包):6 项全部识别、`中文.txt` 名称正确、5 个文件解压成功;文本预览与 1×1 PNG 预览正常;单文件下载 18 字节正确;导出 ZIP 经 Python `zipfile.testzip()` 校验通过,6 个条目 CRC 与内容字节完全一致;加密包提示「加密压缩包暂不支持」。

### 2026-11-11 · SVG 编辑器(零依赖,B 类自选)
- `svg-editor`「SVG 编辑器」(`src/views/apps/SvgEditor.vue`,设计资源,图标 `Edit`,commit `47876e0`):轻量矢量编辑,**不引入 fabric / konva 等任何图形库**,画布 960×640,直接渲染原生 `<svg>` 并绑指针事件。
  - 图形:矩形(含圆角)、椭圆、直线、文字;选中工具后在画布拖拽即绘制,点击不拖则给默认尺寸。
  - 交互:选择工具下拖动移动、选中框四角手柄缩放(文字按高度自动换算字号);图层列表支持选中 / 显隐 / 上移下移 / 复制 / 删除。
  - 样式:填充 / 描边色(可选「无」)、线宽、透明度、圆角、字号、加粗。
  - 历史:80 步撤销 / 重做(`Cmd/Ctrl+Z`、`Shift+Cmd+Z`);快捷键 V/R/O/L/T 切工具、Delete 删除、Esc 取消选中。
  - 导出:SVG 源码(含 `viewBox`)、2 倍 PNG(canvas 绘制)、复制源码;画布背景 透明 / 白 / 深,缩放 50%–200%。
  - 全部数据只在页面内存,刷新即清空,不上传服务器。
- 实测:商店卡片 108 张且能找到并打开 `SVG 编辑器`;矩形 / 椭圆 / 直线 / 文字四种图形均绘制成功(图层名依次出现);拖动 `100,100 → 150,150`,撤销回到 `100,100`、重做回到 `150,150`;四角缩放手柄 `120×90 → 220×180`;文字改为「你好 SVG」、加粗 `font-weight=700`、透明度 `0.4`;显隐切换、删除与撤销恢复均正常;清空走确认框,撤销可完整恢复 4 个图形;Delete 键删除选中图形生效;缩放滑块 90% 时画布宽度 864px;导出 `drawing.svg`(417 字节,含 rect / ellipse / line 合法标记)与 `drawing_2x.png`(1920×1280,66549 字节);控制台无报错。
- 开发中修正:`Circle` 图标在 `@element-plus/icons-vue` 中不存在(椭圆改用 `Aim`);`setPointerCapture` 包裹 try/catch,避免合成指针事件抛 `NotFoundError`;模板内联箭头回调改为具名处理函数;画布外套 `.canvas-wrap` 滚动容器,缩放按像素设宽。
- 已知限制:无贝塞尔路径、无渐变、无文字换行;不支持导入已有 SVG 二次编辑。

### 2026-11-11 · Element Plus 按需引入(工程优化)
- 背景:全量 `app.use(ElementPlus)` + `dist/index.css` 让首屏无条件加载 1.07MB `vendor-ui`;99 个文件从 `element-plus` 根包导入 `ElMessage`,无法靠改模板解决。
- 方案:`vite.config.ts` 引入 `unplugin-vue-components`(配 `ElementPlusResolver({ importStyle: 'css' })`,处理 `<el-*>` 与 `v-loading`)和 `unplugin-element-plus`(把 `import { ElMessage } from 'element-plus'` 自动改写为按组件导入 + 样式,99 个文件零改动)。
- `main.ts` 移除全量注册与全量 CSS,仅保留暗色变量;语言包迁移到 `App.vue`:
  ```html
  <el-config-provider :locale="zhCn"> ... </el-config-provider>
  ```
- 分包修正:`manualChunks` 不再强制 `vendor-ui`;同时补 `onlyExplicitManualChunks: true`。
  - 踩坑 1:只把 element-plus 设为 `undefined` 时,`vendor-ui` 仍是 1.07MB 且被首屏 preload。
  - 踩坑 2:再把 marked / highlight.js 也设为 `undefined` 后,两者被合并进入口,`index` 变成 1.03MB(更糟)。
  - 最终:保留 `vendor-markdown` 显式 chunk + `onlyExplicitManualChunks: true`,CJS 互操作 helper 不再被塞进该 chunk,首屏只 preload 入口 / `vendor-core` / 755B helper。
- 类型影响:自动生成的 `src/types/components.d.ts` 让 `el-*` 组件有了真实类型,暴露 6 处历史问题并已修复:
  - `ApiTester.vue` `pickColor` 返回 `danger/warning/primary/success/info`;
  - `CpsTest.vue`、`ImageCrop.vue`、`SvgEditor.vue` 的 radio / checkbox 回调补 `undefined` 与 `CheckboxValueType` 兼容;
  - `CodeGenerator.vue` 的 `:placeholder='{...}'` 改为普通字符串属性。
- 实测构建:`type-check` 0 错误、`build` 通过;首屏 chunk = `index` 486KB + `vendor-core` 419KB + `_commonjsHelpers` 755B + CSS 95KB(gzip 16KB);`vendor-markdown` 不再出现在 `index.html` 的 preload;预览页桌面、设置页(`.zt-page` / 卡片 / 导航)渲染正常,控制台无报错;`el-button` / `el-slider` 计算样式为 Element Plus 默认样式(24px 高、6px 轨道),说明按需样式已生效。
- 已知限制:首次打开某个应用时会额外请求该应用的 CSS(按需),弱网下可能出现极短的无样式瞬间;如果以后发现样式缺失,优先检查 resolver 是否覆盖了对应组件 / 指令。

### 2026-11-11 · 二维码生成:中心图片 + 手动生成(功能增强)
- `src/views/QrcodeTool.vue`(路由工具 `qrcode-tool`,`/qrcode-tool`,图片工具):
  - 新增中心图片:选择本地图片(限 `image/*`、≤8MB),以 dataURL 预览缩略图,`logoPercent` 控制图片占二维码宽度的 10%–35%;
  - 绘制方式:先用 `QRCode.toCanvas` 生成二维码,再在中心画「白色圆角底板」,将图片等比缩放后用 `arcTo` 圆角路径裁切绘制,保证不变形、不糊边;
  - 新增「生成二维码」按钮:点击才生成/刷新;首次进入自动生成一次;上传图片或移除图片时若已生成会自动刷新;修改其它设置后需手动点按钮;
  - 有中心图片时自动把容错等级提升到 `H`(L/M 时),避免遮挡导致识别失败;
  - 「下载 PNG」始终按当前设置重新生成后再导出(避免改动设置后导出旧图,内容为空时直接提示);「重置」恢复默认参数并重新生成;未生成时预览区显示占位文案。
- 校验:`npm run type-check` 0 错误、`npm run build` 通过;`QrcodeTool` 产物 6.92KB(gzip 3.01KB),按需 CSS 1.06KB。
- 已知限制:中心图片不支持在线裁剪 / 透明背景处理;图片过大时仅提示不自动压缩;生成仍依赖 `qrcode` 包的默认纠错与颜色参数。

### 2026-11-11 · 局域网直传:跨网信令可靠性(问题修复)
- 背景:用户反馈在非局域网下能看到对方、邀请也能弹出,但对方点「接受」后发起方收不到;实现里发现/信令走公共 MQTT(`broker.emqx.io`),文件走 WebRTC,`newPeer()` 只配置了 Google / Cloudflare 两个 STUN,**没有 TURN**。
- 原因判断:公共 MQTT 原先用默认 QoS 0,消息可能丢;重连窗口内发布的消息也会丢;且没有任何重发机制,accept 一丢双方就互等。
- 修复(`src/views/LanTransfer.vue`,commit `0f0f56a`):
  - 信令发布 / 订阅改为 QoS 1;
  - 邀请每 4 秒重发,直到收到 accept / reject;接受方每 3 秒重发 accept,直到收到 offer;offer 每 4 秒重发,直到收到 answer;
  - 重复邀请按「同设备重发」处理直接回 accept,不再误判为忙碌拒绝;15 秒内拒绝过的设备直接回 reject,避免反复弹窗;
  - ICE 候选在远端描述未就绪时缓存,`setRemoteDescription` 后 `flushPendingIce` 补加;
  - `connectTo` 先 `teardown()` 清理上次失败残留;`onopen` / `onclose` / `teardown` 统一清理定时器;
  - `iceConnectionState === 'failed'` 时提示「当前网络可能需要 TURN 中继,建议同一 WiFi 或手动配对」。
- 页面说明改为如实描述:在线名单是公共 MQTT 大厅(全球可见,并非真正局域网发现);跨网络无 TURN 时对称 NAT / 公司网络可能连不上,同一 WiFi 最稳。
- 校验:`type-check` 0 错误、`build` 通过(`LanTransfer` 24.01KB,gzip 9.08KB)。
- 仍未做:TURN 中继(需要第三方服务 / 自建服务器,按约定先问用户);真正的局域网 mDNS 发现。

### 2026-11-11 · 局域网直传:接受后无反馈的定位与修复(问题修复)
- 用户复测后仍反馈「接收方点确认,发送方收不到」。这次不再猜信令,直接用两个标签页读组件内部状态:
  - 双方 `signalingState` 都是 `stable`,本地 / 远端 SDP 均存在 → accept 与 offer/answer **都已送达**;
  - 但两份 SDP 里 `a=candidate` 都是 **0**,`addIceCandidate` 调用数也是 **0**,`iceConnectionState` 一直 `new` → 真正的卡点是 **ICE 候选没交换/没应用**;
  - 发起方 UI 只在 `channel.onopen` 清 `awaitingPeer`,所以「ICE 失败」被显示成「还在等对方接受」——这就是用户看到的「收不到接受」。
- 修复(`src/views/LanTransfer.vue`,commit `cb8159f`,后续补充 `4b15d30` / `7a0619e`):
  - 大厅模式在 `setLocalDescription` 后 `await waitIceGather(p, 2500)` 再发 offer / answer,让 SDP 自带候选;`waitIceGather` 增加超时参数(默认仍是 4000,手动配对模式不变);
  - 新增 `negotiating` 状态:接受后发起方文案从「正在等待 X 接受…」切换为「正在与 X 建立直连… (ice/conn)」,接收方显示同样面板;
  - 新增 20 秒协商看门狗 `startNegotiateWatchdog`:超时 `teardown()`、清 `awaitingPeer` / `incomingInvite`,双端展示常驻错误条「直连超时:当前网络可能无法穿透 NAT,建议同一 WiFi 或改用「手动配对码」」;
  - 失败提示条条件从「文案含拒绝」放宽为「未连接、非等待/协商、且 has 文案」,避免超时提示随面板消失;
  - `iceConnectionState === 'failed'` 时立即结束协商、清状态并展示错误条(不必等 20 秒);错误条限定 `mode === 'lobby'`,避免手动配对模式的「正在生成邀请码 / 等待应答码」被当成错误。
- 实测:接受后双端立即切到「正在建立直连… (new/new)」,20 秒后双端出现超时错误条且可重新发起;`npm run type-check` 0 错误,`build` 通过(24.81KB / gzip 9.29KB)。
- 验证限制:该自动化浏览器里连纯 host(不配 STUN)的 `RTCPeerConnection` 都采集不到候选(`complete` 但 0 个),所以本环境无法验证真实 P2P 连通性;跨网最终能否打通仍取决于双方 NAT,无 TURN 时对称 NAT / 公司网络必然失败。

### 2026-11-12 · 局域网直传:手动配对码改为 6 位数字房间(功能变更)
- 用户要求:「保持现状(TURN 不做),手动配对码改成随机 6 位数字,发起方和接收方输入同一个数字加入对方房间」。
- 删除:`packCode` / `unpackCode`(SDP 压缩编解码)、配对码二维码 `manualMyQr`、邀请码 / 应答码文本框与 `.code-row` / `.code-qr` / `.code-main` / `.code-actions` / `.choose` 样式。
- 新增房间协议(`src/views/LanTransfer.vue`,commit `eabe8ca`):
  - 房间主题 `utools/lanx/room/v1/<6 位码>`,与大厅共用同一个 MQTT 连接;消息 `{ t: 'join' | 'offer' | 'answer' | 'ice', from, fromName, platform, sdp?, candidate? }`;
  - `joinRoom()` 订阅房间并广播 `join`;`joinRandomRoom()` 用 `crypto.getRandomValues` 生成 100000–999999 后直接加入;
  - 角色:收到 `join` 后比较 `myId < msg.from`,小的一方 `prepareRoomPeer(true)` 并发 offer,另一方 `prepareRoomPeer(false)` 等 offer;双方都无需选择「我是发起方 / 接收方」;
  - 幂等与重发:每 2.5 秒重发 `join`;offerer 未收到 answer 时重发 offer,answerer 重发 answer;重复 offer 直接回发已生成的 answer;`roomOffering` / `roomAnswering` 防止并发协商;
  - 候选:发 offer / answer 前 `waitIceGather(p, 2500)`,同时继续用房间主题 trickle,远端描述未就绪时进 `pendingIce` 缓存;
  - 清理:`leaveRoom()` 停定时器 + 退订房间;`resetPairing()` = `leaveRoom()` + 必要时 `disconnect()`;`disconnect()` 现在统一先 `leaveRoom()`,避免断开后仍在旧房间发包;`switchMode()` / `onclose` 都改调 `resetPairing()`;
  - 重连:MQTT `connect` 回调里补订阅当前房间;
  - 互不干扰:配对模式收到大厅邀请直接回 `reject`,不弹窗。
- 行为变化(已同步到页面文案与 `config/tools.ts`):配对码依赖公共 MQTT,断网时不再能像旧「复制粘贴 SDP」那样离线兜底。
- 已知限制:6 位码空间约 100 万,公共 broker 上可被猜测/碰撞;房间只保留第一对设备,后来者被忽略;不适合给陌生人传敏感文件。
- 验证:Node + `mqtt` 脚本对随机房间主题做双客户端收发,双方都收到 `AAAA1111` 与 `BBBB2222`(自身回显由 `from === myId` 过滤);`type-check` 0 错误、`build` 通过(`LanTransfer` 24.59KB / gzip 9.11KB)。真实 WebRTC 连通性仍受环境限制无法在本机验证。

### 2026-11-12 · 修复 CI 构建失败(vue-tsc 对含 :// 的 placeholder 误判)
- 背景:推送后 Cloudflare Pages 构建失败,报 `src/views/apps/TotpAuth.vue` 8 处 `TS2339: Property 'value' does not exist on type '{...dialog...}'`;本地 `npm run type-check` 却是 0 错误。
- 定位:
  - 排查版本差异发现远程 main 已被新提交 `1725481 重置package-lock.json`(另一侧推送)覆盖,把 `element-plus` 2.14.7→**2.14.8**、`vue` 3.5.44→3.5.45、`vue-tsc`/`@vue/language-core` 3.3.13→3.3.14;本地 `node_modules` 已随之更新,但本地构建仍过(存在提升/缓存差异)。
  - `/tmp` 干净克隆 `1725481` + `npm ci` 复现 8 个错误;`vue-tsc@3.3.13` 仍报错 → 非 vue-tsc 单版本问题。
  - 最小用例二分到组合条件:`el-dialog` + `el-form-item` + `<el-input placeholder="otpauth://totp/...?secret=...">`;placeholder 换成不含 `://` 的字符串即消失(`https://example.com`、`x://y` 同样触发,`x:y`、`x/` 不触发)。
  - 结论:vue-tsc 在模板中对含 `://` 的静态属性值做了类似类型解析的处理,连带把同节点 `v-model` 目标误判为需要 `.value`,属上游解析缺陷。
- 修复 `fd313bd`:`TotpAuth.vue` 的该 placeholder 提为 `URI_PLACEHOLDER` 常量 + `:placeholder` 绑定,并加注释说明;不改文案。
- 验证:本地 type-check/build 通过;干净克隆 `fd313bd` + `npm ci` 的 `npm run build` 通过(等价 CI)。已推送,远程 `origin/main` = `fd313bd`。
- 备注:全仓库另有 6 处 `placeholder` 含 `://`,当前不报错;若后续出现同类报错,按同样方式改为绑定表达式即可。

### 2026-11-12 · 默认桌面清单调整 + 二维码生成/解析合并(功能变更)
- 默认桌面按用户指定改为 15 项:`local-media`、`lan-transfer`、`json-viewer`、`color-tool`、`sticky-notes`、`qrcode-tool`、`timestamp`、`translator`、`ip-lookup`、`todo-list`、`url-parser`、`encode-decode`、`palette-generator`、`json-generator`、`local-manga`(commit `b44ba7d`)。
  - 仅改 `DEFAULT_DESKTOP_IDS`;已存在 `utools_desktop-state` 的用户不受影响,设置页「重置布局」可套用新默认。
  - 逐键核对:15 个 key 在 `tools.ts` / `desktopApps.ts` 中各存在且唯一。
- 二维码合并:删除 `qr-decode` 路由与 `src/views/QrDecode.vue`,把解析并入 `QrcodeTool.vue` 的第二个 tab;目录 108 → 107(79 + 28),图片工具 12 → 11;README / HANDOVER 计数同步。
- 生成参数对齐 `cli.im/text/other`:内容模板(文本/网址/电话/短信/邮件/WiFi)、码制(仅 QR + 不支持说明)、容错率显示 7%/15%/25%/30%、尺寸预设 300/400/600/自定义、边距按「色块」0–10、前景/背景色、Logo 与大小;新增 SVG 导出(不含 Logo,有提示),PNG 仍按当前设置重生成。
- 解析保留 jsQR 三级放大重试,新增「打开链接」(仅 http/https)。
- 校验:`type-check` 0 错误、`build` 通过(`QrcodeTool` 159.64KB / gzip 58.02KB);dev server `/qrcode-tool` 200,模板与默认清单模块编译正常,顺序已从产物核对。
- 限制:参数截图无法读取(模型不支持图片输入),以参考页可见参数为准;若截图有额外项,后续再补。

### 2026-11-12 · 商店打开应用后「返回」回到商店而非首页(对齐找Tab,行为修复)
- 用户要求:「在桌面的 UI 样式上跟找Tab 保持一致——打开商店、在商店中打开某个应用,返回时不应直接到首页(找Tab 不是这样)」。
- 找Tab 实测(`/store?in=zhaotab`):商店是真实路由进历史栈,应用以浮层打开在当前页面之上,底下页面不被关闭;关闭应用回到进来的页面。
- 修复(`StorePage.vue` / `DesktopHome.vue`):
  1. `openNow()` 删掉 `emit('close')`——商店里点「打开」后商店保持在底下,`AppWindow`(teleport to body,z-index 1500 > `.zt-page` 60)盖在商店上;关闭应用窗口即回到商店,不再直接退到桌面首页;
  2. `panel` 同步从 `router.replace` 改为 `router.push`——每次进出商店/设置/添加都进历史栈,浏览器后退 `/?p=store` → `/`、前进可回来,与找Tab 一致(旧代码注释声称「前进/后退也能切换」但 replace 下并不成立);
  3. Esc 键改为**先关应用窗口**(早退),再按才关面板——避免商店被从打开的应用底下抽走。
- 实测(dev server + 真实 DOM):商店打开「白噪音混音台」→ `.win-overlay` 与 `.zt-page` 同时存在;关红点 → 窗口 opacity 0、商店仍在(h1=应用商店);浏览器后退 → `/` 桌面、前进 → `/?p=store` 商店;商店「返回桌面」→ 桌面、再浏览器后退 → 回商店;Esc 派发 KeyboardEvent 验证:第一次关窗口、第二次退面板到 `/`。
- 注意:后台标签页里 `<transition>` enter/leave 都收不到 transitionend,窗口实际状态要看 `opacity` 与 class,不要误判(踩坑 17)。

### 2026-11-16 · PDF 转图片 Safari 18.x 兼容修复(问题修复)
- 用户反馈:Safari 18.6 打开 PDF 转图片提示「解析失败」,Safari 27 正常。
- 原因:pdfjs-dist 6.5.438 使用了 2026 年才全量落地的新 JS 内置方法 **`Map.prototype.getOrInsert(Computed)`**(产物 worker 约 20 处、主线程若干处),该方法 Safari **26.2+** 才支持(Chrome 145 / Firefox 144 同期);Safari 18.x 执行到解析逻辑直接 TypeError,被 catch 后显示解析失败。`Promise.try` 与 `Uint8Array.fromBase64` 只要求 Safari 18.2+,18.6 本身有,但一并防御性补齐。
- 修复:
  1. 新增 `src/utils/pdfPolyfills.ts`:按 TC39 提案语义补齐 Map/WeakMap 的 getOrInsert(Computed)、Promise.try、Uint8Array.fromBase64/toBase64/fromHex/toHex,原生支持时零开销;
  2. 新增 `src/pdfWorker.ts`:worker 入口 = 先装垫片再副作用导入官方 `pdf.worker.min.mjs`(**垫片必须装进 worker**,否则 Safari 18 里 worker 一启动就挂);
  3. `PdfToImage.vue` 的 `loadPdfjs()`:主线程装垫片 + `GlobalWorkerOptions.workerPort = new Worker(new URL('../../pdfWorker.ts', import.meta.url), { type: 'module' })`,创建失败时退回官方 `?url` workerSrc(垫片在主线程,假 worker 路径同样可用);
  4. `vite.config.ts` 新增 `worker: { format: 'es' }`(worker 内含动态 import 代码分割,iife 不支持);`env.d.ts` 补 `pdfjs-dist/build/pdf.worker.min.mjs` 模块声明。
- 实测(dev + 内置浏览器):注入 3 页 PDF → 3 页渲染(1224×1584)+ 竖向长图 1224×4752 全对、0 报错,worker 走新入口;首屏 preload 仍 3 个 JS,pdfWorker chunk 1.58KB 与 pdf 库 chunk 均懒加载;type-check 0 错误、build 通过。
- 限制说明:本机无 Safari,「Safari 18.6 可用」基于补丁覆盖的 API 清单(官方 polyfill 同款做法),待用户真机复测。

### 2026-11-13 · PDF 转图片(功能新增,含多页长图拼接)
- 用户需求:「增加 PDF 转图片功能,多页 PDF 转成多张图片,并可选择把图片拼接成一张长图(横向或竖向)」。
- 新依赖:`pdfjs-dist@6.5.438`(Mozilla 官方,懒加载);worker 用 `pdfjs-dist/build/pdf.worker.min.mjs?url`(Vite `?url`)。首屏 preload 仍只有 3 个 JS,pdf 相关全部按需 chunk。
- 新文件:`src/views/apps/PdfToImage.vue`(路由 `/app/pdf-to-image`,已加入 `FULLSCREEN_APPS` 整页打开);`src/utils/zip.ts`(把「在线解压」的纯前端 store ZIP 打包抽出共享,新增 `downloadBlob`)。
- 功能:拖拽/点选 PDF → 自动全页转换;页码范围表达式(`1-3,5`,支持开区间);PNG/JPG + JPG 质量滑块;清晰度 1x/2x/3x;每页缩略图网格(220px 缩略图防内存暴涨)+ 逐张下载 + 全部打包 ZIP;**拼接长图**:竖向(等宽纵堆)/ 横向(等高横堆),用已生成的 blob 逐页 `createImageBitmap` 重绘(同一时间只有一张位图在内存),拼接前检查 canvas 上限(单边 32767 / 面积 2.68 亿像素),超出明确提示;换拼接模式即时重拼。
- 修真实 bug:初次实现把 `rangeText` 清空放在 `loadPdf` 里,「按当前设置重新转换」会丢页码范围 → 拆出 `isNew` 参数,仅新文件清空;长图预览高度原写死 400px(用户反馈「明明可以全屏的高度」)→ 改为 `max(320px, calc(100vh - 300px))` 跟随视口,预览区内部滚动。
- 注册:`desktopApps.ts` 新条目(图片工具 11 → 12,目录 107 → 108)、`RELEASE_BATCHES` 追加。
- 实测(dev server + 内置浏览器,手工构造的 3 页 PDF):3 页全部渲染(2x = 1224×1584,Letter 612×792@2x);范围 2-3 → 只出第 2/3 页;竖拼 1224×3168、横拼 2448×1584、JPG+1x 时 612×792 / 1224×792 全对;ZIP 经 Python `zipfile.testzip()` 无损、中文文件名正确、PNG 签名与尺寸核对通过;控制台 0 报错;`type-check` 0 错误、`build` 通过。
- 限制:加密 PDF 不支持(PasswordException 明确提示);扫描版导出的就是页面原样(无 OCR);超大拼接超 canvas 上限时需降倍率/减页。
- 顺带修复(用户反馈「长图拼接打开下面是空白,没达到全屏」):整页打开后 `ImageStitch.vue` 的 `.st-app` 与 `JsonViewer.vue` 的主容器仍是旧浮层时代的 `clamp(..., 760px)` 绝对上限,高屏下下方留白 → 统一改为 `clamp(460px, calc(100vh - 170px), 1600px)` 填满视口(标题区约 150px)。`LocalMedia` / `SvgEditor` 本来就是 vh 相对值,无需改。

### 2026-11-13 · 云同步 P1:Supabase 登录 + 通用同步引擎(功能新增)
- 背景:用户决定放弃「数据只存本机、真云同步不做」的旧约定,改用 Supabase 免费版做数据存储与多端同步;已建表 `app_state`(通用 kv:scope + jsonb data + schema_version + updated_at + deleted 墓碑,RLS 只允许读写自己的行,已实测匿名写被 42501 拒绝)、登录方式定为邮箱验证码(OTP)。
- 新文件:
  - `src/services/supabase.ts`:客户端单例,`import('@supabase/supabase-js')` 动态加载独立 chunk(dist-BBfR8bLZ 226KB,不进首屏 preload);未配置 env 时返回 null;
  - `src/config/syncScopes.ts`:★扩展点,声明参与同步的键(scope ↔ lsKey ↔ 展示名)与 `preferLocalOnFirstSync`(仅 todo / sticky-notes / expense 为 true),首批 4 个:desktop-state / todo / sticky-notes / expense;新应用接入只加一行;
  - `src/stores/sync.ts`:同步引擎(otp 登录、全量拉取 LWW 合并、防抖 2s 推送、软删除墓碑、离线队列 sync-pending 持久化 + online 补推、last-sync 记录)。
- 改动:`utils/common.ts` 的 `storage.set` 派发 `utools:ls-mutated` 事件(sync 引擎按声明表过滤入队,应用代码零改动);`App.vue` 启动时 `sync.init()`;`SettingsPage.vue` 账户管理区改为三态(未配置 → 纯本地说明 / 未登录 → 验证码登录 / 已登录 → 账户+同步状态+立即同步+退出),数据管理区新增云同步状态卡。
- **踩坑:用户 .env 里值带了引号**(`VITE_SUPABASE_URL='https://…'`),Vite 原样注入导致 createClient 收到带引号字符串;已修正为无引号并加注释。判断注入是否正确要看产物里 `createClient("https://…","sb_…")` 的实参。
- 实测:type-check 0 错误、build 通过;REST 直连验证:匿名读 app_state 返回 `[]`(RLS 生效)、匿名写 42501 拒绝、OTP 接口联通(无效邮箱 400、有效格式返回 `{}`);产物核对 signInWithOtp / verifyOtp / onAuthStateChange / 离线补推 / 待推队列 / env 内联全部在位。注意:内置 Review 浏览器已从会话移除,本轮改为「Vite 模块转换 + 产物字符串核对 + REST 直连」验证,登录后的真实多端同步需用户真机验证。
- 已知限制:首批只同步 4 个键;TOTP 等敏感数据按约定不同步;免费项目 7 天无活跃会暂停(数据保留);首次登录云端有数据而本地为空时直接采用云端,两侧都有且冲突时 LWW(云端新则覆盖本地)——更细的合并向导留待 P2。
- 同日 `0311f8e`:登录改为**邮箱魔法链接**——设置页输入邮箱「发送登录链接」,在同一浏览器点击邮件里的链接后自动登录;验证码输入界面移除(`sync.ts` 的 `verifyCode` 保留但已无调用)。本条 2026-11-26 补记。

### 2026-11-12 · 整页应用改为换路径打开(对齐找Tab /json-format 模型,需求更正)
- 用户澄清:「全屏」的本意是**换一个独立路径**(如找Tab 首页点 JSON 格式化 → `zhaotab.com/json-format`),而不是浮层放大;且不想专门去点关闭按钮。
- 找Tab 实测:`/json-format` 是纯工具内容页,页内无返回按钮,返回靠浏览器历史。
- 实现:
  1. `appCatalog.ts`:`FULLSCREEN_APPS` 语义改为「整页路由打开」,新增 `pagePathOf(key)`(路由工具 → tools.ts 的 path;无路由桌面应用 → `/app/<key>`;非清单 → null);
  2. `router/index.ts`:给 4 个无路由的整页应用(svg-editor / html-editor / drawing-board / quadrant-notes)生成 `/app/<key>` 路由(懒加载,`../views/apps/*.vue` glob);
  3. `App.vue`:桌面模式下 `isDesktopPage`(route.matched 非空且 name≠home)时渲染 `.dt-page` 全屏二级页 + 左上角浮动返回按钮(有历史来路走 `router.back()` 能回商店等来源页,直达深链接 `router.push('/')` 回桌面);
  4. `DesktopHome.vue`:`openKey()` 命中 `pagePathOf` 即 `router.push(path)`(仍先 `add` + `pushRecent`);深链接 watcher 对整页应用**不再拦截**直达路径;
  5. `AppWindow.vue`:删除上一轮的 `fs-overlay` / `win-full` 全屏浮层形态(已被路径页取代,避免死代码)。
- 行为矩阵:桌面图标 / 搜索 / 商店「打开」 / Dock 打开整页应用 → 换路径页;其余应用仍浮层;从商店打开整页应用后浏览器返回 → `/?p=store` 商店自动恢复(panel 是 query 派生);深链接直达 `/local-manga` 直接渲染页面。
- 实测(dev server):长图拼接 → `/image-stitch`(页面渲染、返回按钮在、桌面视图卸载)、浏览器返回 → `/` 桌面;商店打开 JSON 生成器 → `/json-generator`、返回 → `/?p=store` 商店;SVG 编辑器 → `/app/svg-editor`、页内返回 → 桌面;直达 `/local-manga` → 页面渲染、返回按钮 → `/`;时间戳转换(非清单)仍浮层窗口、URL 不变;`type-check` 0 错误、`build` 通过。
- 注意:后台标签页里路由跳转后的 DOM 查询可能读到旧帧(点击后另起一次 evaluate 再断言),搜索命中面板同理;Vue 响应式更新需等下一次事件循环。

### 2026-11-12 · 工作区类应用改为全屏窗口打开(界面调整,已被路径页取代)
- 用户要求:首页保持现状;二级页面里「全屏显示更美好」的应用(点名本地漫画阅读器、JSON 生成器、长图拼接)全屏打开。
- 实现:`appCatalog.ts` 新增 `FULLSCREEN_APPS`(12 个,在浮层清单基础上扩展了同类工作区应用),`AppWindow.vue` 命中时渲染 `fs-overlay`(padding 0)+ `win-full`(max-width/max-height 取消、height 100%、圆角 0),并 `:deep(.tool-page){max-width:none}` 放开 1200px 限宽;**保留 win-body 内边距**(views/apps 下的桌面应用根容器只有 4px 2px padding,归零会贴边)。其余应用仍为 1100px 圆角浮层。
- 全屏清单:local-manga、local-media、json-generator、json-viewer、image-stitch、markdown-editor、diff-tool、csv-viewer、svg-editor、html-editor、drawing-board、quadrant-notes。
- 实测(dev server):本地漫画阅读器(搜索打开)与长图拼接(商店打开)窗口 offsetWidth/Height = 视口(1936×1265)、radius 0、`tool-page` maxWidth none、商店保持打开在底下;科学计算器(非清单)仍 920×616 / radius 18 / 浮层 padding 28px 40px;Esc 先关全屏窗口、再按退面板到 `/`。
- 注意:后台标签页 transition 不结束,`getBoundingClientRect` 会卡在 scale(0.97),判断尺寸用 `offsetWidth/offsetHeight`(踩坑 17 的补充)。

### 2026-11-12 · 范围收缩:B 类应用全部放弃(决策,非代码变更)
- 用户明确:「B类的这些都不需要做了」→ PDF 裁剪 / 图片去背景 / 随机图片 / 浏览器插件 / 真云同步 全部不做,第 6 节 B 已改为「不要再提议」。
- 同时更正遗留表述:第 9 节原写「是否接 TURN 需拍板」,实际早已决定保持现状(不接 TURN,跨网失败走现有提示 + 6 位配对码)。
- 无源码改动,仅 `HANDOVER.md`。

### 2026-11-12 · 长图拼接改为「好拼」风格三栏布局(界面重构)
- 参考 `img.ops-coffee.com/photo/`(好拼)重做 `src/views/ImageStitch.vue` 的界面:左栏设置 + 图片顺序、中栏画布工具条 + 预览、右栏样式与导出;设计令牌(主色 `#0052cc`、`#e9f2ff` 激活态、`#f4f5f7` 画布底、`#dfe1e6` 边框)直接对齐该站,深色模式另做映射。
- **功能保持一致**,未增删能力;顺带修 3 个旧缺陷:缩略图复用已被 `revokeObjectURL` 的 URL(必然加载失败)、`watch(items.value)` 快照导致清空后不重绘、`forEach(async …)` 导致拼接顺序随解码完成时间乱序(改串行 await)。
- 新增拖拽导入(整块区域可拖入),`URL.createObjectURL` 在移除 / 清空 / 卸载时释放。
- 实测:竖向 400×1037 / 横向 745×150 / 间距 30 → 785×150 / 背景色进像素 / 上移换序 / 移除 → 463×200 / 清空复位,均符合预期;`type-check` 0 错误、`build` 通过。
- 踩坑记入第 7 节第 22 条(`:global(html.dark)` 会丢选择器)。

### 2026-11-12 · 长图拼接完整实现布局拼图功能(`9c1d309`)
- 用户要求「完全实现这个网站的功能,左侧布局、右侧比例等等都要有」,于是从「界面像」推进到「功能齐」:新增 135 个布局模板、14 个画布比例 + 自定义、边框(上右下左)/间距/圆角、背景色/背景图、水印、导出质量、复制到剪贴板、叠加元素(文字/箭头/方框/圆圈)。
- 新文件:`src/config/collageLayouts.ts`(布局数据,`id:cols:rows:cells` 编码 + 分组索引 + `stitchLayout()`)、`src/utils/collage.ts`(设计坐标几何 + 导出渲染,零依赖)。
- 保留「竖向长图 / 横向长图」作为特殊布局,原长图拼接能力不丢;长图模式下追加图片会自动增行。
- 修真实 bug:`onFileChange` 先取 `input.files` 再 `input.value = ''` —— FileList 是活引用,清空后长度归零,图片永远加载不进来;改为 `Array.from` 快照(与第 7 节第 14 条同一个坑)。
- 健壮性:`setPointerCapture` 包 try/catch(合成事件无活动指针会抛);剪贴板写入加 4s 超时兜底(无用户手势时 Promise 会一直挂起)。
- 校验:135 布局逐个点开验重叠/越界/数量全通过;导出像素用 `sips` 转 PNG + 纯 Python zlib 解码核对(4 格 2400×2400、16 格 2400×1350、色块位置全对);`type-check` 0 错误、`build` 通过。

### 2026-11-12 · JSON 查看器对齐 json.cn(`04c14e7`)
- 用户要求「样式和功能跟 json.cn/jsononline 保持一致」,并点名两处:① 解析结果左上角要有多个功能按钮;② 选中图片地址要显示小图。
- 先抓取参考站 HTML / CSS / JS(`json-format.js` 的 `JSONFormat`、`jf1.js` 的工具条逻辑)确认事实:token 颜色 `#92278f/#3ab54a/#25aae2/#f98280/#f1592a/#61D2D6`、4 空格缩进、折叠摘要 `Object{...}`/`Array[n]`、工具条 9 个按钮 + 保留转义勾选框 + 全屏、编辑结果区会回写左侧输入框、URL 包 `<a class="json_link">`。
- 重写 `JsonViewer.vue`:双栏 + 可拖动分隔条 + 双侧行号、工具条、语法着色、折叠/展开全部、键值 `contenteditable`、压缩/转 XML/保存/复制/示例/全屏/保留转义、XML 自动转 JSON、大整数保护、错误定位。
- **图片小图预览是用户要的增强**(参考站本身没有):图片地址点击弹 260px 卡片,含「打开原图」,点空白/Esc 关闭。
- 删除 `src/components/JsonTreeNode.vue`(旧的递归树组件已无引用,`components.d.ts` 自动同步)。
- 踩坑记入第 7 节第 23、24 条(`innerHTML` 需要 `:deep()`;`v-if` 切换后要等 `nextTick`)。
- 校验:着色/折叠/行号/压缩/XML/保存/复制/图片预览/编辑回写/错误/深色/全屏全部实测通过;`type-check` 0 错误、`build` 通过。

### 2026-11-19 · 新增「PDF 工具箱」(`pdf-toolkit`)
- 用户本轮明确要求做「PDF 全功能套件」(已覆盖此前 2026-11-12「B 类 PDF 裁剪不做」的结论,以最新指令为准)。
- 新文件 `src/views/PdfToolkit.vue`,四个标签页:①合并多 PDF(可上移/下移排序,按列表顺序拼接);②页面整理(缩略图网格,勾选保留/旋转 ±90°/排序/删除,可导出整理后单文件或按页拆分 ZIP);③水印 + 页码(文字水印平铺/居中、透明度/旋转/间距;页码 6 个位置、4 种格式、起始页号);④本地阅读器(翻页/页码跳转/缩放/适应宽度)。
- 技术:`pdf-lib`(新增依赖)负责文档重写与绘制,`pdfjs-dist` 负责解析/缩略图/阅读渲染,多文件导出复用 `utils/zip.ts` 的 `buildZip`。水印/页码用 canvas 把中文画成 PNG 再 `embedPng`,因此无需嵌入中文字体。
- 两个关键实现点:
  1. **worker 用 `?worker&url` + `GlobalWorkerOptions.workerSrc`**(而非手动 `new Worker` + `workerPort`)。实测后者在部分场景会出现 worker 只回 `ready`、后续 `GetDocRequest` 无响应而卡死;`workerSrc` 由 pdf.js 自行创建 worker,dev / 生产均稳定。
  2. **`PDFDocumentProxy` 必须存 `shallowRef`(或普通变量),不能用 `ref`**:Vue 的深层响应式代理会让 pdf.js 访问私有字段 `#pagesNumber` 时抛「Cannot read private member」。
- 注册:`tools.ts` 追加 `ToolMeta`(category data),`appCatalog.ts` 的 `FULLSCREEN_APPS` 加入 `pdf-toolkit`(缩略图网格 + 阅读器需整页)。
- 校验:dev 与 `vite preview`(生产构建)双环境实测:3 文件合并 9 页、页面整理导出 4 页、按页拆分 4 个 PDF 的 ZIP、水印+页码输出 3 页有效 PDF、阅读器翻页/缩放/适应宽度均正常,控制台无错误;`type-check` 0 错误、`build` 通过。
- 后续修复 `9f55051`(同日):点「选择 PDF」无反应 —— `<el-button>` 渲染成 `<button>` 后,放在 `<label>` 内时 label 不会把点击转发给隐藏的 file input;改为按钮 `@click` 主动调用对应 input 的 `click()`,四个标签页各用独立 ref。

### 2026-11-19 · 新增「证件照制作」(`id-photo`,一键去背景 / 换底色 / 标准尺寸)
- 用户本轮要求「一键去背景、换底色、证件照尺寸(一寸/二寸/签证照)」,已覆盖此前 2026-11-12「B 类图片去背景不做」的结论,以最新指令为准。
- 新文件 `src/views/IdPhoto.vue`(零新增依赖,单页 19KB / gzip 约 6KB),四段式流程:去背景 → 换底色 → 选尺寸 → 导出/排版。
- **抠图算法(纯本地、可离线)**:先取图片四边像素各通道的**中位数**建立背景色模型(用中位数而非均值,避免肩膀/头发压到底边时把主体算进背景),再从「与模型相近的边框像素」出发做 4 邻域 BFS,只接受颜色接近模型的像素。
  - 踩坑:最初用「相邻像素颜色差 ≤ 容差」做区域生长,会沿抗锯齿边缘一路爬进主体(合成测试中 99.8% 像素被当成背景);改成「全局背景模型 + 阈值」后正常。
  - 提供容差(4–60)与边缘羽化(0–4px,对 alpha 做盒式模糊只柔化边界)。
- 复杂背景/误删用**擦除 / 恢复画笔**手动修整(沿上一位置补间,避免快速移动断点),支持最多 8 步撤销;预览支持拖动平移、滚轮/按钮缩放、复位、参考线(中线 + 眼睛线 + 头部椭圆)。
- 底色:白/蓝/红/浅蓝/灰预设 + 任意取色,支持纯色 / 渐变 / 透明(PNG);透明导出 JPG 时自动填白。
- 尺寸:一寸 25×35、小/大一寸、二寸 35×49、小/大二寸、护照、港澳通行证、驾驶证、社保卡、美签 51×51、日签/韩签/申根 45×45,以及自定义 mm;DPI 300/350/600,实时换算输出像素。
- 排版打印:按 5/6/7 寸相纸自动计算行列铺满,加裁剪虚线,导出 JPG。
- 两个实现点:
  1. **`setPointerCapture` 必须包 try/catch**:合成 `PointerEvent`(或某些触控笔)的 `pointerId` 不是活动指针时会抛异常,直接中断 `pointerdown` 后续逻辑导致画笔完全无效(自动化测试即栽在这里,真实鼠标不受影响)。
  2. 工作图最长边限制 2000px(输出最大约 600px 足够),2000×1500 去背景实测约 0.2s。
- 注册:`tools.ts` 追加 `ToolMeta`(category image,icon Camera,isNew),`appCatalog.ts` 的 `FULLSCREEN_APPS` 加入 `id-photo`(预览取景 + 画笔需整页)。
- 校验(dev server,合成人像 600×800 / 4000×3000):透明导出四角 alpha=0、头部/身体 alpha=255;白底 JPG 角落 `#ffffff`;蓝底角落 `#428eda`;画笔擦除 → alpha 0、撤销 → 255、恢复 → 255;一寸 295×413、二寸 413×579、护照 390×567、美签 602×602、日签 531×531;6 寸排版 1200×1800;首页搜索「证件照 / 去背景 / zhengjianzhao / zjz / 一寸」均能命中;控制台无错误;`type-check` 0 错误、`build` 通过。

### 2026-11-25 · 依赖清理:卸载 jimp/lodash-es,审计 30 high → 1(`82de697`)
- `jimp` 代码中 **0 处 import**(历史遗留),却经 `zod` 传递链拖入 **30 个 high 漏洞告警**、占 node_modules 3.3MB → 直接卸载;`lodash-es` 同样 0 引用(element-plus 自行捆绑,不需要显式声明),连同 `@types/lodash-es` 一起移除。
- `npm audit --omit=dev` 30 high → **1 high**:只剩 `xlsx`(SheetJS 0.18.5)的原型污染 + ReDoS,**官方无修复版**。OfficeViewer 仍在用它解析 xlsx(本地解析用户自己的文件,风险可控);中期可评估换 `exceljs`,但要改 OfficeViewer 的读写逻辑并回归测试。
- 小版本升级:vue 3.5.46、vue-router 4.6.5、marked 18.3.0、cronstrue 3.50.0、sql-formatter 15.10.0、cron-parser 5.10.6、@supabase/supabase-js 2.119.2。**pinia 4 / vue-router 5 / Type{Script 7 是大版本,有破坏性,未动**。
- lock 用 npm 10.9.2 `install --package-lock-only` 重新生成(`unplugin` 缺项补齐),npm 10.9.2 与 npm 11.19 的 `ci --dry-run` 均通过。
- 回归实测:OfficeViewer 用 SheetJS 现场生成真 xlsx(中文+数字 3×2)解析正常;时间戳 / Cron 解析 / Markdown 编辑器 / JSON 生成器 / UUID 生成器(批量 10 条) / 哈希工具全部渲染正常、控制台 0 错误;`type-check` 0 错误、`build` 通过。
- 注意:`npm uninstall` 不会自动补齐 lock 里 devDependencies 的缺失项(如 `unplugin`),删完依赖后要跑一次 `npx npm@10.9.2 install --package-lock-only` 再校验 `ci`。


### 2026-11-23 · 修复局域网「文本互传」手机端点输入框 / 粘贴无反应(`5aabbbe`)
- 现象:安卓手机上点文本互传输入框没反应、长按也出不来粘贴菜单;用户确认剪贴板里有文字。
- 排查结论:**代码里没有拦截粘贴**——`el-input` 计算样式 `user-select:auto`、无 `pointer-events:none`、无全局 `touchstart/contextmenu` 处理器、输入框未被任何元素遮挡(`elementFromPoint` 命中输入框本身)。真正原因分两层:
  1. **非安全上下文**:局域网 `http://192.168.x.x` 下浏览器不暴露 `navigator.clipboard`,网页无法一键读剪贴板,只能靠系统长按菜单;部分安卓浏览器/WebView 在 HTTP 页面对剪贴板有额外限制。
  2. **移动端布局**:`body { overflow:hidden }` + `.dt-page` 内部 `overflow-y:auto` 的嵌套滚动容器,安卓 WebView 下点输入框可能不聚焦/软键盘不弹。
- 修复:
  1. 文本输入从 `<el-input type="textarea">` 换成**原生 `<textarea>`**(去掉包装层,点击/长按目标就是输入框本身),字号 16px(避免 iOS 聚焦放大),显式 `user-select:text` + `-webkit-touch-callout:default` + `touch-action:manipulation`。
  2. 移动端(≤768px)工具页改由 **body 滚动**:`body:has(.dt-page){overflow-y:auto}` + `#app{height:auto}` + `.dt-page{height:auto;overflow:visible}`;用 `:has()` 限定只影响整页工具,不影响桌面首页。
  3. 新增 `readClipboardText()`(`utils/common.ts`)与「粘贴」按钮:安全上下文直接读剪贴板;HTTP 下提示「长按输入框选择粘贴」并聚焦。
  4. 聚焦后延迟 300ms `scrollIntoView({block:'center'})`,避免输入框被软键盘挡住。
  5. 输入框按内容自动增高(1~5 行),Enter 发送 / Shift+Enter 换行。
- 校验(dev server):iframe 390px 宽下媒体查询生效(body `overflow-y:auto`、`.dt-page` `overflow:visible`);textarea 字号 16px、聚焦成功、4 行内容高度 44→114px;「粘贴」按钮 stub 剪贴板后正确填入并聚焦,失败路径弹出提示;`type-check` 0 错误、`build` 通过。

### 2026-11-17 ~ 11-18 · Office 文档预览(`2729e6a` / `da0dbc6` / `b262db3`;2026-11-26 据提交信息补记)
- 新增路由工具 `office-viewer`「Office 文档预览」(`src/views/OfficeViewer.vue`,数据文件):本地预览 Word(.docx)与 Excel(.xls/.xlsx)/ CSV,不上传。
- `da0dbc6`:提取 WPS「图片嵌入单元格」——解析私有 `ETCellImageData` 流,新增零依赖 ZIP 读取器;`b262db3`:嵌入单元格图片按 DISPIMG 公式映射回填原位,并加入 `FULLSCREEN_APPS`。
- 同期 `b66046e`(2026-11-17):用 npm 10 重新生成 `package-lock.json`,修复线上 `npm ci` 报 unplugin 版本不同步。

### 2026-11-25 · 现有工具补强(`812171a`;2026-11-26 据提交信息补记,未重新实测)
- **API 测试器**:Body 四类型(JSON / 纯文本 / form-urlencoded / multipart 文件上传);Bearer / Basic 认证快捷注入;请求历史(本地 20 条,点击回填);cURL 导入(`-X/-H/-d/--data-raw/-u/-F`,自动推断 method);JSON 响应格式化 / 原始视图切换,发送头回显(认证打码)。
- **翻译工具**:双引擎自动降级 LibreTranslate(质量优)→ MyMemory(兜底);>490 字符按句切分逐段翻译后拼接;翻译历史 30 条可回填;swap 支持在自动检测下工作。
- **图片批量处理**:命名规则(保留原名 / 前缀+序号 / 日期+序号 / 纯序号,可设起始号);打包 ZIP(复用 `buildZip`)或逐个下载;每行显示输出文件名,新增删除单行 / 清空全部。
- **Office 预览**:当前工作表一键导出 CSV(UTF-8 BOM,Excel 中文不乱码)/ JSON,切换工作表后导出内容跟随。
- **PDF 工具箱**新增「压缩 / 加密」标签页:压缩为逐页重采样重建,可选 96/120/150/200 DPI、JPEG 质量、灰度化(提交信息记录:6 页噪声样本 2.18 MB → 485 KB,省 78%,灰度再省 18%);加密为 AES-256-GCM + PBKDF2(15 万轮)把 PDF 打包成 `.enc`,解密需回本工具,`.enc` 上传自动切到解密模式。
- 遗留:该提交只同步了 `pdf-toolkit` 的注册表描述,翻译与批量处理的描述到 `47f9a8a` 才补上;本条之前没有写入时间线。

### 2026-11-26 · README 重写 + 注册表补登记 + 云同步缺陷核实(`47f9a8a` 及其后的文档提交)
- README 此前停在「107 个应用 / 无后端 / 默认桌面 34 个 / jimp 分包」的旧说法,已按实测重写:111 个应用的分类表、16 个整页应用及路径、云同步说明、联网工具清单、目录结构、新增应用 SOP。
- 注册表补登记与描述同步见 3.3;云同步缺陷与新的待拍板项见第 6 节 C;4.1 的 SOP 此前只覆盖桌面应用,这次补上了路由工具这条分支。
- 同时更正文档里「云同步 = 邮箱验证码登录」的旧表述:自 `0311f8e` 起实际是邮箱魔法链接(第 0 节、3.3 与第 8 节 11-13 条目)。

---

### 2026-12-01 · 稳定性 / PWA / 搜索排序 / 文件哈希(功能与工程优化)

- **错误兜底**:`router.afterEach` 动态标题;`router.onError` 捕获 chunk 404 自动刷新(防循环);`main.ts` 全局 errorHandler + unhandledrejection;`storage.set` 失败派发 `utools:storage-error` 并在 App.vue 提示。
- **PWA**:manifest + 手写 Service Worker(仅生产注册),图标脚本 `scripts/gen-icons.mjs`;断网 reload 实测可打开。
- **搜索**:`scoreCatalog` / `searchCatalogRanked`;桌面 ↑↓/Enter/Esc、搜索历史 6 条;商店搜索保持相关度排序。
- **哈希**:文件摘要(4MB 分块、进度条、MD5/SHA-1/256/512),实测 `hello` 标准值一致。
- **性能**:highlight.js 按需语言,`vendor-markdown` 1.03MB → 197KB。

### 2026-12-01 · 云同步三 scope 修复(方案 1:本地优先 + 补推)

- 三个应用改走 `storage.set`;`syncScopes.ts` 增加 `preferLocalOnFirstSync`,仅 todo / sticky-notes / expense 为 true。
- 未登录也监听写入并入队(`sync-pending` 持久化);登录走 `afterLogin()`:`supplementLocalScopes()` → `flushPending()` → `pullAll()`。
- `pullAll` 新判定:待推 scope 跳过覆盖;本地有内容但无同步时间且属于用户数据 → 补推;采用云端后 `markLocalTime(row.updated_at)`;`push` 成功后才记本地时间。
- 验证:esbuild 打包 + 假 localStorage / 假 Supabase,7 个场景全过;真实 Supabase 登录待复验。

### 2026-12-01 · PWA 更新提示 / 窄屏适配 / 窗口最大化(第二批体验优化)

- **PWA 更新提示**:新增 `src/utils/pwa.ts`;新 SW 安装后等待,检测到 `waiting` 时由 App.vue 弹出「发现新版本 / 立即刷新」,确认后 `postMessage({ type: 'SKIP_WAITING' })` → `controllerchange` → reload;`public/sw.js` 增加 message 处理。页面重新可见时最多每 10 分钟 `reg.update()` 一次。实测旧 SW 控制下重新构建 → 出现提示 → 点击 → 缓存版本切换。
- **窄屏**:`DesktopHome.vue` ≤720px 收紧顶栏(按钮只留图标)、时钟隐藏日期、搜索下移、图标网格 minmax 84px、Dock 隐藏滚动条;`AppWindow.vue` ≤640px 全屏、内容内边距 12px;`desktop-pages.css` ≤720px 搜索框换行、卡片单列、墙纸两列;经典模式侧边栏 ≤768px 变抽屉(遮罩 + 切路由自动关闭),`.tool-page` 移动端缩小边距、`.dt-page` 预留返回按钮高度。
- **窗口交互**:`AppWindow.vue` 双击标题栏 / 绿灯 / 右上角按钮最大化,按应用持久化(`utools_win-max`),切换应用时重置内容滚动;`.win-body` 加 `overscroll-behavior: contain`。
- **验证**:CDP 模拟 390×844 实测首页(4 列、无横向溢出)、商店(单列、搜索框 354px)、应用窗口(390×844 全屏)、经典抽屉(隐藏 -264 → 打开 none,导航可见)、`/json-viewer` 返回按钮与标题不重叠;桌面 1000×700 网格 8 列不变;`type-check` / `build` 通过,无 console error。

### 2026-12-01 · 组件级错误边界 + `npm run verify`(工程健壮性)

- **错误边界**:新增 `src/components/AppErrorBoundary.vue`,用 `onErrorCaptured` 捕获子树渲染 / 生命周期 / 事件异常,就地显示错误信息与「重试」(浮层应用额外提供「关闭窗口」);`reset-key` 在路由 / appKey 变化时自动复位。App.vue 的两处 `router-view`、AppWindow 的内容区都已包裹,单个应用崩溃不再白屏整站。返回 `false` 阻止冒泡,避免与 `main.ts` 全局 `errorHandler` 重复记录。
- **产物自检**:新增 `scripts/verify-dist.mjs`(零依赖)与 `npm run verify` = `build` + 检查 `dist/index.html`(挂载点 / 资源引用 / 无 `/src/main.ts`)、`manifest.webmanifest`(字段 / 图标文件存在)、`sw.js`(版本戳已替换、含 `SKIP_WAITING`)、`assets`(js ≥ 10、css ≥ 1)、`icons`(≥ 2 个 png)。顺手修掉一个误判:sw.js 注释里仍会出现 `__BUILD_ID__` 字样,检查只认 `VERSION = 'utools-__BUILD_ID__'`。
- **验证**:临时探针页(构建后已删除)在 dev 下渲染抛错 → 出现「「探针应用」加载出错」+ 原始错误信息 + 重试按钮;点重试后子树恢复;桌面首页 15 个图标、待办清单浮层(6 个可交互节点)、`/json-viewer` 整页均无错误边界误伤;`npm run verify` 5 项全过,无 console error(仅探针有意抛出的一条)。

### 2026-12-01 · ExcelJS 替换 SheetJS / 同名应用改名 / pinia 4(用户拍板项)

- **`xlsx@0.18.5` → `exceljs@4.4.0`**:`OfficeViewer.vue` 改为 `new ExcelJS.Workbook()` + `wb.xlsx.load(arrayBuffer)`(类型声明写的是 Node `Buffer`,用 `Parameters<…>` 显式转换,运行时 JSZip 接受 ArrayBuffer);自建取值器 `valueText()` 覆盖数字 / 布尔 / 日期(本地 `YYYY-MM-DD[ HH:mm]`)/ 富文本 / 超链接 / 公式缓存结果 / 错误值;合并单元格从 `sheet.model.merges` 解析(表格保留 rowspan/colspan,CSV / JSON 导出时被覆盖格输出空串,不再重复标题);CSV 按标准转义,JSON 首行表头 + 自动去重。DISPIMG 检测仍读公式对象,嵌入图片仍走 `readZip`。
- **`.xls` 明确不支持**:新增 `xls` kind,选中 / 拖入时提示「97-2003 二进制格式,请另存为 .xlsx」;`.xlsx / .xlsm` 正常。`tools.ts` 的 short / desc / README 已知限制同步。
- **代价**:OfficeViewer chunk 529KB → 1134KB(gzip 172KB → 329KB),属于该页懒加载,不影响首屏;`npm audit` 的 high 清零。
- **改名**:`text-counter` → 字数统计、`text-stats` → 文本分析、`color-tool` → 颜色取色与对比度、`color-toolkit` → 配色助手;同步改页面标题与 README 分类清单,key / 路由 / 桌面图标不变。
- **pinia 2.3.1 → 4.1.0**:`createPinia` / `defineStore` 用法无需改动;`type-check` 0 错误,桌面首页、商店搜索、浮层窗口、明暗主题持久化回归正常。
- **验证**:用 ExcelJS 生成 7 行 × 5 列测试表(中文、逗号 / 引号、日期、`C2*10` 公式及缓存结果 30/50、A5:B5 合并、多行文本、富文本、浮动图片、双工作表),CDP 上传后表格 / 合并 / 日期 / 公式缓存值 / 工作表切换 / 图片画廊(1×1 已加载)全部正确;CSV 为 BOM + 标准转义且合并标题不重复,JSON 5 行且合并格为空;`.xls` 提示正确;搜索「文本」出现「文本分析」、搜索「配色」出现「配色助手」、搜索「颜色」出现「颜色取色与对比度」;主题切换后刷新仍保持;全程 0 console error。

### 2026-12-01 · vue-router 5 升级 + 文件上传进度(用户拍板)

- **vue-router 4.6.5 → 5.6.0**:v5.0 是官方自称的「boring release」,核心变化是把 `unplugin-vue-router` 合并进主包(新增的 `unplugin` / `chokidar` / `tinyglobby` 等只用于构建期),运行时无破坏性变更,唯一例外是 iife 构建不再带 `@vue/devtools-api`(本站用 ESM 打包,无影响)。peer 要求 `vue ≥3.5.34` / `vite ≥7.3.0` / `pinia ≥4.0.2`,仓库当前 3.5.46 / 7.3.8 / 4.1.0 全部满足。路由表仍由 `tools.ts` 自动生成,不启用文件路由;`createWebHistory`、`scrollBehavior`、`afterEach` 动态标题、`?p=` query 面板、`/app/<key>` 全部原样工作。
- **路由回归**:`type-check` 0 错误、`npm run verify` 5 项通过;浏览器实测桌面首页 15 个图标、`/json-viewer` 标题、`.dt-back` 回首页、`history.back()` 回工具页、`/app/svg-editor`、`/?p=store` 应用商店、`/timestamp` 深链接、经典模式侧栏 34 个导航项 + logo 回首页 + 浏览器返回、切回桌面模式,全程 0 console error。
- **上传进度**:新增 `src/utils/upload.ts` 的 `sendWithProgress()`(XHR `upload.onprogress`,返回结构对齐 fetch:status / headers / body / timeMs,支持 `AbortSignal`)。API 测试器的 multipart 文件上传改走它,URL 行下方显示「已发送 / 总大小 + 百分比」进度条,发送完提示「文件已发送,等待响应…」,取消按钮走 `xhr.abort()`;JSON / 文本等非文件请求仍用 fetch,不显示进度条。multipart 的 `Content-Type: boundary` 由浏览器生成,不要手动设置。
- **验证**:CDP 把上传限速到 1MB/s,上传 6MB 文件采样到 2%→99% 的平滑进度(41 个采样点),服务端实收 6,291,658 字节(6MB + multipart 开销),响应 200 OK;中途取消显示「请求已取消」;GET 小请求正常且无进度条;0 console error。

### 2026-12-01 · 本地长任务统一进度

- **通用能力**:新增 `src/utils/taskProgress.ts`(`useTaskProgress`:begin / update / setDetail / finish)与 `src/components/TaskProgress.vue`(右下角浮层,支持确定 / 不确定进度、百分比与明细),固定浮层不遮挡操作;`src/utils/zip.ts` 新增 `buildZipAsync()`,逐条目让出主线程并回报进度,原同步 `buildZip()` 保留给无需进度的场景。
- **接入范围**:图片格式转换(读取 / 全部转换 / 全部下载)、图片压缩(多图聚合百分比)、图片批量处理、GIF 制作(绘制 + 编码两阶段)、图片转 PDF(逐张)、PDF 工具箱(合并 / 逐页缩略图 / 拆分 / 水印页码 / 压缩)、PDF 转图片(读取 + 打包)、长图拼图(导出大图,不确定进度)、CSV 查看器(>1MB 解析,不确定进度)、在线解压(解压已有进度;打包导出改为逐文件进度)、图片 / PDF 打包 ZIP 全部改为异步让出。
- **设计取舍**:单张、一闪而过的操作不弹进度(如图片格式转换仅在多张时显示);本地解析类(Office 查看器)沿用原有 `v-loading` 文案;菜单元数据不变,仅补充 README 技术要点与本文件。
- **验证**:`type-check` 0 错误、`npm run build` 与 `npm run verify`(5 项)通过;CDP 实测 20MB / 40 文件 ZIP 完整解压,重新打包显示「正在打包 40%」,导出 ZIP 经 `unzip -t` 校验无错误;10 个相关页面逐一打开 0 console error,图片压缩 / 在线解压浮层窗口正常挂载。

### 2026-12-03 · JSON 查看器 / JSON 生成器 / 代码生成器增强

- **JSON 查看器**:工具条新增「$.path」JSONPath 面板;解析器支持 `$`、`.key`、`['key']`、`[index]`、`[*]`,拒绝 `..` 递归与过滤器;结果最多 200 条,显示 `$.a[0]` 形式的完整路径,非法输入显示中文错误。`renderValue` 的链接 `href` 改用 `escAttr()` 额外转义引号,避免 JSON 字符串注入 HTML 属性。
- **JSON 生成器**:新增可选「随机种子」,用 FNV 哈希 + 每字段/每条独立 PRNG,保证同种子同条数结果可复现(含 v4 格式 UUID,日期基准固定为 2025-01-01);导出格式可选 JSON / CSV / SQL,CSV 用标准双引号转义,SQL 逐行 `INSERT`。
- **代码生成器**:输入支持对象或对象数组;TypeScript / Vue / Python 会合并数组所有元素的字段,缺失字段标记可选,数字/字符串等混合类型输出联合类型;新增 JSON Schema(draft 2020-12)目标;SQL 目标新增 SQLite / MySQL / PostgreSQL 方言(自增主键、标识符引号、数值类型随方言变化)。
- **修复**:SQL 建表在样例自带 `id` 时原来会再注入一列自增 `id`,生成重复列名;现检测到已有 `id`(大小写不敏感)就跳过注入。
- **验证**:`type-check` 0 错误、`build` 通过;dev server 浏览器实测 JSONPath 的索引 / 通配 / 缺失 / 非法路径、URL 引号注入不产生 DOM、种子复现与跨格式 UUID 一致、CSV / SQL 下载内容正确(21 行 CSV、20 条 INSERT)、TS 合并字段与可选标记、JSON Schema `required` / `additionalProperties`、三方言建表语句,控制台 0 error。

### 2026-12-11 · 视频工具箱(转码 / 拼接 / 格式对比 + 本地引擎)

- **新增独立工具页** `views/VideoToolkit.vue`(路由 `/video-toolkit`,分类「视频工具」,`isNew`):三个 Tab —— ①任意常见格式转 MP4(H.264 + AAC),支持「快速转封装 `-c copy`」与「重新编码 `libx264 CRF`」,可选分辨率 / 质量档位 / 音频处理,并给出按码率估算的输出体积与格式对比表;②多段视频按顺序拼接,参数一致时走 concat demuxer 不重编码,否则用 `concat` filter 统一分辨率(等比缩放 + 补边)、帧率、SAR,缺音轨的片段用 `anullsrc` 补静音;③格式 / 码率速查表(容器 ≠ 编码)。
- **依赖与体积**:引入 `@ffmpeg/ffmpeg@0.12.15`;`@ffmpeg/core` 因 wasm 约 31MB 超过 Cloudflare Pages 单文件 25MiB 上限,**不打包进 dist**,运行时优先从 jsDelivr、失败降级 unpkg 下载 ESM 核心,写入 Cache Storage(`utools-ffmpeg-core-v1`)复用;单线程核心不需要 `SharedArrayBuffer` / COOP-COEP。
- **Vite 适配**:`optimizeDeps.exclude: ['@ffmpeg/ffmpeg']`,否则预构建会把 worker 路径改写成 `/node_modules/.vite/deps/worker.js` 而 404;构建产物中 worker 正常输出为 `dist/assets/worker-*.js`。
- **进度**:接入 `useTaskProgress()`,核心下载按字节、转码 / 拼接按 ffmpeg `progress` 事件推进;取消时 `terminate()` 并清空实例,下一次操作重新加载(核心已缓存,秒开)。
- **验证**:`type-check` 0 错误、`build` 通过;dev 与 `vite preview`(生产产物)均实测:MP4 重新编码、FLV 快速转封装、AVI(mpeg4+mp3)重新编码、2 段同参数快速拼接、2 段不同分辨率自动重编码、含无音轨片段的补静音拼接,输出均可播放且时长 / 分辨率正确,控制台 0 error;商店分类实测「全部 112 · … · 视频工具 1」。
- **已知限制**:纯前端单线程,大文件(>500MB)可能内存不足,界面已有提示;`-c copy` 仅适用于源编码能被 MP4 承载的情况(界面注明)。
- **本地引擎(A 方案,2026-12-11 补充)**:新增 `helper/server.mjs`(零依赖 Node,监听 `127.0.0.1:47821`)与 `src/utils/localVideoEngine.ts`。页面探测 `/api/health` 并用 `x-helper-token` 调 `/api/ping`;本地可用时转码 / 拼接改为「建任务 → 上传 → run → 轮询 → 成品落盘」,由助手调用系统 ffmpeg,绕开 wasm 的整块内存读写,目标支持 GB 级文件;成品保存到系统下载目录(≤150MB 才取回预览),支持取消与「打开所在文件夹」。令牌自动生成到 `~/.utools-video-helper/token`(可用 `HELPER_TOKEN` 覆盖),`/api/reveal` 只允许输出目录内文件,Host 头校验降低 DNS rebinding 风险。新增 `npm run helper`、mac / Windows 双击启动脚本与 `helper/README.md`;未启动助手时自动回退原 wasm 模式。
- **本地引擎实测**(macOS + ffmpeg 9.0.1):缺 / 错令牌 401、640×360 → 720p 转码、640×360 + 320×240 拼接 4s、运行到 23% 时 DELETE 取消且 ffmpeg 进程消失、`/api/reveal` 越界拒绝;浏览器实测本地转码 / 拼接、错误令牌提示待配对、杀助手后 wasm 回退转码正常;`type-check` 0 错误、`build` / `verify` 通过。

### 2026-12-21 · 本地媒体浏览器支持 RMVB

- **RMVB 播放**:`LocalMedia.vue` 的 `VIDEO_EXTS` 加入 `rmvb`;由于浏览器无法直接解码 RealVideo,点击 RMVB 时用 ffmpeg.wasm 在本地重新编码为 MP4(H.264 / AAC,`veryfast` + CRF 23 + `+faststart`)再交给 `<video>` 播放,播放器内显示核心下载 / 转码进度与 ffmpeg 错误尾部;单文件上限沿用 500MB(超出提示用视频工具箱本地引擎或本地播放器)。
- **缩略图与缓存**:RMVB 的缩略图无法用 `<video>` 直接截帧,首次转码播放成功后从转码结果补截;转码结果按路径做 LRU 缓存(最多 3 个 / 约 800MB),播放列表内来回切换不必重复转码;切换文件 / 关闭播放器 / 重选文件夹会取消进行中的转码并释放 Worker 与 Object URL。播放器「下载」改为始终下载原始文件,避免把转码后的 MP4 存成 `.rmvb`。
- **公共加载器**:把 ffmpeg.wasm 的 CDN 下载 + Cache Storage + 实例管理抽到 `src/utils/ffmpegCore.ts`,视频工具箱与本地媒体浏览器共用同一份核心缓存;取消加载 / 转码时统一 `terminateFFmpeg()`,避免遗留 Worker。
- **验证**:`type-check` 0 错误、`npm run build` 通过;同步更新工具元数据、README 外部请求说明。

### 2026-12-21 · 本地媒体浏览器补充 FLV / AVI / M3U8

- **FLV / AVI**:加入转码播放集合(与 RMVB 共用同一套 ffmpeg.wasm → MP4 流程),播放器进度文案、错误信息与下载原文件行为同步按格式显示。
- **M3U8(本地 HLS)**:新增 `src/utils/localHls.ts`。从所选文件夹的全部文件中按相对路径解析 m3u8 引用的切片 / 密钥(`EXT-X-KEY`)/ 初始化分片(`EXT-X-MAP`),支持 `../`、URL 编码、主播放列表自动取第一个本地变体;把引用改写为扁平文件名后写入 ffmpeg 虚拟文件系统,由 HLS demuxer(`-allowed_extensions ALL -protocol_whitelist file,crypto,data`)转码为 MP4。找不到本地切片、引用网络地址、循环引用或切片总大小超过 500MB 时给出明确提示并中止;切片文件不再作为媒体卡片显示,但会保留在 `allFiles` 索引中供 m3u8 使用。
- **验证**:`type-check` 0 错误、`npm run build` 通过;Node 直接导入 `localHls.ts` 验证了普通媒体列表、主播放列表跳转、密钥与中文/编码文件名、`../` 相对路径、缺失切片报错;同步更新工具元数据与 README。

### 2026-12-21 · 本地媒体浏览器接入本地引擎（大文件 RMVB / FLV / AVI）

- **背景**:wasm 版受 500MB 上限限制且整块读入内存;把「本地媒体浏览器」接入已有 `helper/server.mjs`(本机 ffmpeg),大文件不再报超过 500MB。
- **助手端**:`helper/server.mjs` 升到 `1.1.0`;转码选项新增 `preview: true`,结果只留在任务临时目录供预览,不写入 `OUTPUT_DIR`;`publicJob` 在结果可用时返回 `streamPath`(任务专属随机 `streamKey`);新增 `GET / HEAD /api/jobs/:id/stream?key=...`,支持 HTTP Range / 206 供 `<video>` 直接流式播放和拖动,结果可直接来自 `preview` 任务;`DELETE` 任务无论完成与否都会清理任务目录(普通任务成品在 `OUTPUT_DIR` 不受影响);预览任务过期清理延长到 12 小时;`localVideoEngine.ts` 的 `uploadLocalInput` 改用 XHR 并支持 `onProgress` 回调,新增 `resolveLocalStreamUrl()`。
- **前端**:`LocalMedia.vue` 增加本地引擎检测 / 配对 / 断开状态与弹窗(与视频工具箱共用 `utools_local_video_token`)。引擎已连接且播放 RMVB / FLV / AVI 时优先走本机助手:上传(显示进度)→ 轮询本机 ffmpeg 转码进度 → 直接把 `streamPath` 交给 `<video>` 播放(不下载成品到下载目录,也不把结果读入浏览器内存);转码结果缓存改为 `blob` / `stream` 两种条目,流缓存按 LRU 淘汰、切换文件夹 / 卸载时 `DELETE` 清理任务,首次播放成功后用跨域流截帧补缩略图。本地引擎不可用或 401 时,≤500MB 回退到 wasm 并重新配对;超过 500MB 且未连接时按「未检测 / 待配对」给出对应提示。M3U8 因需多切片暂只走 wasm。
- **验证**(macOS + ffmpeg 9.0.1):生成真实 RMVB(rv20 + real_144)实测 preview 任务:上传 → 转码 → `streamPath` 完整 200 / Range 206 / HEAD 200、错误 key 404、`DELETE` 后任务与流 404、`OUTPUT_DIR` 无产物、普通非 preview 任务仍保存到 `OUTPUT_DIR`。Headless Chrome 打开 `/local-media` 实测:配对令牌后顶部显示「本地引擎已连接」,注入 60KB RMVB → 上传转码 → `<video>` 加载 (readyState 4 / 2s / 320×240) 并播放、首次成功后用跨域流补出缩略图、关闭后再次点击命中流缓存直接播放、`OUTPUT_DIR` 保持为空、控制台 0 error。`npm run type-check` 0 错误、`npm run verify` 通过(同步更新 `helper/README.md`、README 与工具元数据)。

### 2026-12-21 · 本地助手一键启动 / 登录自启（无需每次打开终端）

- **背景**:用户反馈每次手动开终端找 `npm run helper` 太麻烦，并询问转码后的视频放在哪里。
- **转码结果位置**:本地媒体浏览器走本机助手时使用 `preview: true`，成品只在系统临时目录 `utools-video-<任务 id>/output.mp4`(macOS 通常在 `/var/folders/.../T/`，Windows 在 `%TEMP%`)供 `<video>` 流式播放，不写入 `OUTPUT_DIR` / 下载目录；重选文件夹、离开页面、缓存淘汰、`DELETE` 或 12 小时过期自动清理。「下载」按钮仍下载原始文件。
- **一键启动 / 自启**:新增 `helper/install.mjs`（零依赖 Node）与脚本 `npm run helper:install` / `helper:uninstall` / `helper:status`。macOS 安装到 `~/Library/LaunchAgents/com.utools.video-helper.plist`（RunAtLoad + KeepAlive，日志 `~/.utools-video-helper/helper.log`），Linux 安装 systemd 用户服务，Windows 写入当前用户「启动」文件夹 vbs；安装后立即后台启动，若之前手动运行同仓库的 `npm run helper` 会先停掉再交给服务接管。新增双击脚本 `helper/install-mac.command`、`helper/uninstall-mac.command`、`helper/install-windows.bat`、`helper/uninstall-windows.bat`。
- **重复启动处理**:`helper/server.mjs` 监听端口报 `EADDRINUSE` 时先探测 47821 上的既有助手，若是本助手则打印「已在运行」和磁盘令牌并正常退出；两个页面的「连接本地引擎」弹窗步骤同步更新为推荐一次性安装自启，并标注预览临时目录。
- **验证**(macOS + ffmpeg 9.0.1):`helper:uninstall` 停掉 LaunchAgent 且 plist 删除；全新 `helper:install` 约 0.9 秒上线、`status` 显示在线 v1.1.0 / 自启已安装 / 令牌；助手运行中再执行 `npm run helper` 只提示「已在运行」且无重复进程；手动后台启动助手后再 `helper:install` 约 4 秒切换为 LaunchAgent；`node --check`、`npm run type-check` 0 错误、`npm run verify` 通过。

### 2026-12-21 · 本地助手改为按需点击启动（撤销登录自启）

- **用户反馈**:不需要开机自启，只需要在需要时直接点击启动。已卸载本机 LaunchAgent 并删除 plist，确认端口 47821 不再监听。
- **点击启动器**:移除 `helper/install.mjs`、`install-mac.command`、`uninstall-mac.command`、`install-windows.bat`、`uninstall-windows.bat` 及 `helper:install|uninstall|status` npm 命令，不再写 LaunchAgent / systemd / 启动文件夹。新增 macOS 小应用 `helper/本地助手.app`：双击后若助手未运行则在后台启动（日志 `~/.utools-video-helper/helper.log`），把令牌复制到剪贴板并发系统通知，不打开终端、不注册自启；已运行时只刷新通知/令牌。`helper/start-mac.command` 改为调用该应用，`helper/start-windows.bat` 改为 PowerShell 隐藏后台启动并复制令牌。保留 `npm run helper` 前台调试与「已在运行」提示。
- **文档与界面**:两个页面的「连接本地引擎」弹窗、README、`helper/README.md` 均改为说明「需要时双击 `helper/本地助手.app` / `start-windows.bat`，不会开机自启，令牌自动复制到剪贴板」。
- **验证**:`open helper/本地助手.app` 实测后台起服（约 1 秒内在线），剪贴板为当前令牌；重复点击不产生第二个进程；确认 `~/Library/LaunchAgents/com.utools.video-helper.plist` 不存在、`launchctl` 无服务、`~/Library/LaunchAgents` 无新增项；在本机桌面创建指向该 app 的符号链接 `~/Desktop/本地助手.app` 并实测点击启动；再执行 `npm run helper` 只提示「已在运行」；`plutil` / `bash -n`、`npm run type-check` 0 错误、`npm run verify` 通过。

---

## 9. 下次接手推荐动作

1. 核基线:`npm run type-check`、`npm run build`,`git status -sb` 应为空,`git rev-parse HEAD origin/main` 应相等。
2. **B 类应用多数已被用户否决**(2026-11-12):PDF 裁剪 / 随机图片 / 浏览器插件 / 真云同步 —— **不要再提**。其中 **PDF 套件(2026-11-19 `pdf-toolkit`)与 图片去背景/证件照(2026-11-19 `id-photo`)已被用户点名要求并完成**,不算在否决范围内。后续可推进的只剩 C 类工程债与用户新提出的需求。C 类里**需要用户参与或拍板**的有:① LanTransfer 真实跨网人工验证(大厅 + 6 位配对码两种模式,需真机);② TypeScript 7 升级(2026-12-01 已完成 `xlsx → exceljs`、同名应用改名、pinia 4、vue-router 5;TS 7 需等 `vue-tsc` 支持原生 API)。TURN 中继已于更早明确「保持现状」,不再讨论。
3. 若继续加应用,严格按 **4.1 的 6 步 SOP**,每批做完就 commit + push,并回来更新本文件第 3 节数量与第 8 节时间线。
4. 任何「要不要接第三方服务 / 重型库」的取舍,**先问用户再动手**。
5. **新增 / 改动耗时文件操作时,顺手接进度**:能拿到「已完成 / 总数」就用 `useTaskProgress()` + `<TaskProgress v-bind="task.state" />` 按条数推进;拿不到就先 `await requestAnimationFrame` 让出一帧,再用不确定进度;多文件 ZIP 用 `buildZipAsync()`;真正上传服务器才用 `utils/upload.ts` 的 `sendWithProgress()`。单张 / 瞬时操作不要弹,避免打扰。
6. **建议的优先顺序**(2026-12-01):云同步真实账号端到端复验(需用户提供测试账号 / 已登录会话)→ PWA 更新提示 / 窄屏适配 / 窗口最大化 / 错误边界 / 长任务进度 + `npm run verify` 已交付,建议在真机(iOS Safari / Android)再人工点一遍 → LanTransfer 真机验证需用户配合 → 大版本升级仅剩 TypeScript 7(等 `vue-tsc` 支持 TS 7 原生 API 后再排期)。没有新需求时不要自行开新应用。
