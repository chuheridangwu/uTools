#!/bin/bash
# 双击取消：取消本地助手的登录自启（macOS）。
cd "$(dirname "$0")/.." || exit 1
echo "本地助手 · 取消登录自启"
echo
node helper/install.mjs --uninstall
echo
read -n 1 -s -r -p "按任意键关闭窗口…"
