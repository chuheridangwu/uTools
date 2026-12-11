#!/bin/bash
# 双击启动本地助手（macOS）。首次使用前请确认已安装 Node 与 ffmpeg。
cd "$(dirname "$0")/.." || exit 1
echo "视频工具箱 · 本地助手"
echo "关闭此窗口即可停止。"
echo
exec node helper/server.mjs
