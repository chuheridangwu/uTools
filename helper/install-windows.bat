@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 本地助手 · 安装登录自启
echo.
node helper\install.mjs
echo.
pause
