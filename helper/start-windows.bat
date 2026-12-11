@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 视频工具箱 · 本地助手
echo 关闭此窗口即可停止。
echo.
node helper\server.mjs
pause
