@echo off
chcp 65001 >nul
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node 18+ 并加入 PATH。
  pause
  exit /b 1
)
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:47821/api/health' -TimeoutSec 1; if ($r.Content -match 'utools-video-helper') { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  echo 本地助手已在运行。
) else (
  powershell -NoProfile -Command "Start-Process -FilePath 'node' -ArgumentList 'helper\server.mjs' -WorkingDirectory (Get-Location) -WindowStyle Hidden"
  echo 本地助手已在后台启动。
)
if exist "%USERPROFILE%\.utools-video-helper\token" (
  set /p TOKEN=<"%USERPROFILE%\.utools-video-helper\token"
  echo %TOKEN%| clip
  echo 配对令牌已复制到剪贴板。
)
timeout /t 3 >nul
