@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 本地助手 · 取消登录自启
echo.
node helper\install.mjs --uninstall
echo.
pause
