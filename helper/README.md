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

最省事：安装为登录自启，以后无需打开终端（浏览器不能直接执行本机命令，所以需要一次性安装）：

```bash
# 在项目根目录运行一次
npm run helper:install

# 也可以直接双击
# macOS:   helper/install-mac.command
# Windows: helper\install-windows.bat
```

安装后助手会立即在后台启动，并在以后登录时自动运行。如果之前已经手动运行着 `npm run helper`，安装脚本会自动停掉它并切换为后台服务，不会重复占用端口。其他命令：

```bash
npm run helper:status      # 查看是否在线、自启是否已安装、配对令牌
npm run helper:uninstall   # 取消登录自启
# 取消自启也可双击：macOS helper/uninstall-mac.command，Windows helper\uninstall-windows.bat

# 也可以前台临时运行（适合调试，关闭终端即停止）
npm run helper
# 或直接运行
node helper/server.mjs
```

- macOS 使用 `~/Library/LaunchAgents/com.utools.video-helper.plist`，日志在 `~/.utools-video-helper/helper.log`。
- Linux 使用 systemd 用户服务 `~/.config/systemd/user/utools-video-helper.service`。
- Windows 把启动脚本写入当前用户的「启动」文件夹。如果助手已在后台运行，`npm run helper` 会提示「已在运行」并给出配对令牌，不会重复启动。

启动后终端会打印：

```
地址：http://127.0.0.1:47821
输出目录：/Users/you/Downloads
ffmpeg：/opt/homebrew/bin/ffmpeg
配对令牌：xxxxxxxxxxxxxxxxxxxxxxxx
```

打开站点的「视频工具箱」或「本地媒体浏览器」，点「连接本地引擎」，把令牌粘贴进去即可。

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
  "preview": true            // 可选：本地媒体浏览器预览用，结果留在临时目录供流式播放，不写入 OUTPUT_DIR
}
```

预览任务（`preview: true`）的成品只保留在任务临时目录 `utools-video-<任务 id>/output.mp4`（系统临时目录，macOS 通常在 `/var/folders/.../T/`，Windows 在 `%TEMP%`）供播放器流式播放，不会写入 `OUTPUT_DIR`；`GET /api/jobs/:id/stream` 会返回带任务专属 key 的相对地址，支持 HTTP Range 以便拖动进度条；任务完成后的 `DELETE /api/jobs/:id` 会连同临时成品一起清理（12 小时过期也会自动清理）。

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
