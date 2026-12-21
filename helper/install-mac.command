#!/bin/bash
# 双击安装：让本地助手登录后在后台自动启动（macOS）。只需执行一次。
cd "$(dirname "$0")/.." || exit 1
echo "本地助手 · 安装登录自启"
echo
node helper/install.mjs
echo
read -n 1 -s -r -p "按任意键关闭窗口…"
