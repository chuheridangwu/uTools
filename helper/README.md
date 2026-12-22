# 视频工具箱 · 本地助手

让网页通过 `http://127.0.0.1:47821` 调用**本机 ffmpeg**，用于处理 500MB ~ 数 GB 的视频。
文件只在本机流转，不经过互联网；助手只监听 `127.0.0.1`，所有接口都需要配对令牌。

## 要求

- Node **18+**
- 本机已安装 **ffmpeg** 和 **ffprobe**

macOS：

```bash
brew install ffmpeg
```

Windows：下载 [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) 或 [BtbN](https://github.com/BtbN/FFmpeg-Builds/releases) 的静态版，解压后把 `bin` 目录加入 `PATH`。

## 启动

不会安装开机自启；只在需要时点击启动，用完重启电脑或手动结束进程即可。

### 按需点击启动（推荐，无需终端）

- **macOS**：双击 `helper/本地助手.app`（也可双击 `helper/start-mac.command`）。助手会在后台启动，配对令牌自动复制到剪贴板，右上角弹出通知；再次点击时如果已在运行，只会复制令牌，不会重复启动。
- **Windows**：双击 `helper\start-windows.bat`，助手在后台启动，令牌复制到剪贴板。

> macOS 的「本地助手.app」是仓库里的小启动器，可以拖到程序坞或替身到桌面；移动仓库后需要重新使用仓库内的启动器（应用按相对路径查找 `helper/server.mjs`）。

### 终端启动（调试用，关闭终端即停止）

```bash
npm run helper
# 或直接运行
node helper/server.mjs
```

如果后台已经有一个助手在运行，再次执行 `npm run helper` 会提示「已在运行」并打印配对令牌，不会重复占用端口。日志在 `~/.utools-video-helper/helper.log`（Windows 也可查看启动器所在目录的终端输出）。

启动后终端会打印：

```
地址：http://127.0.0.1:47821
输出目录：/Users/you/Downloads
ffmpeg：/opt/homebrew/bin/ffmpeg
配对令牌：xxxxxxxxxxxxxxxxxxxxxxxx
```

打开站点的「视频工具箱」或「本地媒体浏览器」，点「连接本地引擎」，把令牌粘贴进去即可。

用完关闭：在页面弹窗里点「关闭助手」即可结束后台进程（会清理正在运行的任务与临时目录）；用 `npm run helper` 前台启动时在终端按 `Ctrl+C`；也可以直接结束本机 `helper/server.mjs` 的 node 进程（macOS / Linux：`pkill -f helper/server.mjs`）。

## 可选环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `47821` | 监听端口 |
| `HELPER_TOKEN` | 自动生成 | 固定令牌；不设置时写入 `~/.utools-video-helper/token` |
| `FFMPEG_PATH` | 自动查找 | 例如 `C:\ffmpeg\bin\ffmpeg.exe` |
| `FFPROBE_PATH` | 自动查找 | 一般与 ffmpeg 同目录 |
| `OUTPUT_DIR` | 系统下载目录 | 成品保存位置，支持 `~/` |
| `MAX_UPLOAD` | 16GB | 单个上传大小上限（字节） |

> 网页端固定访问 `127.0.0.1:47821`；修改 `PORT` 后需要在 `src/utils/localVideoEngine.ts` 里同步改地址，普通使用不要改。

示例：

```bash
OUTPUT_DIR=~/Movies/视频转码 npm run helper
```

## 接口

所有 `/api/*`（除 `/api/health`）都要带 `x-helper-token` 请求头。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 助手是否在线、ffmpeg / ffprobe 是否可用 |
| GET | `/api/ping` | 验证令牌 |
| POST | `/api/shutdown` | 关闭本地助手：清理并结束正在运行的任务与临时目录后退出进程 |
| POST | `/api/jobs` | 创建任务：`{kind:"transcode",transcode:{...}}` 或 `{kind:"concat",concat:{...}}` |
| PUT | `/api/jobs/:id/files/:index?name=...` | 上传一个输入文件（原始字节） |
| POST | `/api/jobs/:id/run` | 开始执行 |
| GET | `/api/jobs/:id` | 查询状态 / 进度 / 结果 |
| DELETE | `/api/jobs/:id` | 取消并清理 |
| GET | `/api/jobs/:id/result` | 下载成品（小文件预览用） |
| GET / HEAD | `/api/jobs/:id/stream?key=...` | 预览任务成品的可 Range 流地址（`<video>` 播放用，任务专属随机 key，无需额外请求头） |
| POST | `/api/reveal` | `{path}`，在访达 / 资源管理器中显示成品 |

转码选项：

```json
{
  "mode": "encode",          // encode | copy
  "resolution": "source",    // source | 1080 | 720 | 480
  "quality": "balanced",     // high | balanced | small
  "audio": "aac",            // aac | copy | none
  "preview": true            // 兼容保留：预览模式结果只留在任务临时目录供流式播放，不写入 OUTPUT_DIR；本地媒体浏览器已不再使用
}
```

默认（非 `preview`）任务的转码成品会保存到 `OUTPUT_DIR`（默认系统下载目录，命名如 `影片-rmvb.mp4`，重名自动加 ` (1)`），本地媒体浏览器的大文件播放也走这条路径，通过 `GET /api/jobs/:id/stream` 从下载目录中的成品流式读取（带任务专属 key，支持 HTTP Range 以便拖动进度条），不再把成品留在系统临时目录；取消 / 删除任务或关闭助手不会删除已保存到 `OUTPUT_DIR` 的成品。`preview: true` 仅作为兼容保留：结果留在任务临时目录 `utools-video-<任务 id>/output.mp4`，任务完成后的 `DELETE /api/jobs/:id` 会连同临时成品一起清理（12 小时过期也会自动清理）。

拼接选项：

```json
{
  "mode": "auto",            // auto | reencode
  "target": "first",         // first | 1080 | 720 | 480
  "quality": "balanced"
}
```

## 安全说明

- 只绑定 `127.0.0.1`，并校验 `Host` 头，降低 DNS rebinding 风险。
- 未配对时所有任务接口返回 401。
- `POST /api/reveal` 只允许打开 `OUTPUT_DIR` 内的文件。
- 页面来源通过 `Access-Control-Allow-Origin` 动态反射；真正的权限边界是令牌。
- 如果令牌泄露，重新运行并设置新的 `HELPER_TOKEN` 即可。

## 已知限制

- 没有任务队列:同时提交多个大任务会并行争用 CPU / 磁盘,建议一次只跑一个(网页端同一时间也只允许一个)。
- 取消通过 `SIGKILL` 结束 ffmpeg，临时文件会清理。
- `copy`（快速转封装）只适用于源编码能被 MP4 承载的情况；失败时会提示改用重新编码（拼接会自动回退）。
