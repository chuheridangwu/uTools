#!/bin/bash
# 按需启动本地助手（macOS）。不会安装开机自启，仅在你双击时运行一次。
# 推荐直接双击同目录的「本地助手.app」，不会打开终端窗口。
exec "$(dirname "$0")/本地助手.app/Contents/MacOS/start"
