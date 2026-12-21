#!/usr/bin/env node
/**
 * 本地助手 · 一键启动 / 登录自启管理
 *
 * 用法：
 *   npm run helper:install     安装并立即启动（macOS LaunchAgent / Linux systemd user / Windows 启动文件夹）
 *   npm run helper:uninstall   取消自启并停止由服务启动的助手
 *   npm run helper:status      查看助手是否在线、自启是否已安装
 *
 * 不依赖任何 npm 包，Node 18+ 直接运行。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawn } from 'node:child_process'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const SERVER = join(HERE, 'server.mjs')
const NODE = process.execPath
const CONFIG_DIR = join(homedir(), '.utools-video-helper')
const TOKEN_FILE = join(CONFIG_DIR, 'token')
const PID_FILE = join(CONFIG_DIR, 'helper.pid')
const LOG_FILE = join(CONFIG_DIR, 'helper.log')
const ERROR_LOG_FILE = join(CONFIG_DIR, 'helper.error.log')
const HEALTH_URL = 'http://127.0.0.1:47821/api/health'
const LABEL = 'com.utools.video-helper'
const SERVICE_NAME = 'utools-video-helper.service'
const IS_WIN = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'
const IS_LINUX = process.platform === 'linux'

const action = process.argv.includes('--uninstall')
  ? 'uninstall'
  : process.argv.includes('--status')
    ? 'status'
    : 'install'

function pathEnv() {
  if (IS_WIN) return process.env.PATH || ''
  const parts = [dirname(NODE), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
  return [...new Set(parts.filter(Boolean))].join(':')
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function readToken() {
  try {
    return readFileSync(TOKEN_FILE, 'utf8').trim()
  } catch {
    return ''
  }
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

async function checkHealth(timeoutMs = 1200) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(HEALTH_URL, { signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json()
    return data?.ok && data?.app === 'utools-video-helper' ? data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function waitHealthy(timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const health = await checkHealth(800)
    if (health) return health
    await sleep(250)
  }
  return null
}

function ensureConfigDir() {
  mkdirSync(CONFIG_DIR, { recursive: true })
}

function runQuiet(command, args) {
  try {
    execFileSync(command, args, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function runCapture(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function findPortPid() {
  const out = runCapture('lsof', ['-nP', '-tiTCP:47821', '-sTCP:LISTEN'])
  const pid = Number(out.split(/\s+/).find(Boolean))
  return Number.isFinite(pid) && pid > 0 ? pid : 0
}

function processCwd(pid) {
  const out = runCapture('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])
  const line = out.split('\n').find((item) => item.startsWith('n'))
  return line ? resolve(line.slice(1)) : ''
}

/** 如果端口被本仓库手动启动的助手占用，停掉它以便交给登录自启服务接管 */
async function stopManualHelper() {
  if (!(await checkHealth(600))) return true
  const pid = findPortPid()
  if (!pid) return false
  const cmd = runCapture('ps', ['-p', String(pid), '-o', 'command='])
  const cwd = processCwd(pid)
  const isOurHelper = /server\.mjs/.test(cmd) && (cmd.includes(SERVER) || cwd === ROOT)
  if (!isOurHelper) return false
  console.log(`检测到手动启动的本地助手（PID ${pid}），正在切换为后台自启…`)
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    /* ignore */
  }
  for (let i = 0; i < 20; i++) {
    await sleep(150)
    if (!(await checkHealth(400))) return true
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    /* ignore */
  }
  for (let i = 0; i < 10; i++) {
    await sleep(150)
    if (!(await checkHealth(400))) return true
  }
  return false
}

/* ------------------------------------------------------------------ *
 * macOS LaunchAgent
 * ------------------------------------------------------------------ */
function macPlistPath() {
  return join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`)
}

function macPlistContent() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(NODE)}</string>
    <string>${xmlEscape(SERVER)}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xmlEscape(pathEnv())}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xmlEscape(LOG_FILE)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(ERROR_LOG_FILE)}</string>
</dict>
</plist>
`
}

async function installMac() {
  ensureConfigDir()
  const plistPath = macPlistPath()
  mkdirSync(dirname(plistPath), { recursive: true })
  writeFileSync(plistPath, macPlistContent())

  const uid = typeof process.getuid === 'function' ? process.getuid() : 0
  const domain = `gui/${uid}`
  // 先卸载旧服务（如果存在），再加载新 plist，确保路径/Node 位置变化后也能生效
  runQuiet('launchctl', ['bootout', `${domain}/${LABEL}`])

  // 等待旧服务真正退出；如果端口被手动启动的助手占用，先停掉它交给后台服务接管
  let stillRunning = false
  for (let i = 0; i < 15; i++) {
    await sleep(200)
    if (!(await checkHealth(500))) break
    if (i === 14) stillRunning = true
  }
  if (stillRunning) {
    const stopped = await stopManualHelper()
    if (!stopped) {
      console.error('端口 47821 被其他程序占用，无法立即启动本地助手；已写入自启配置，下次登录生效。')
      process.exitCode = 1
      return { loadedNow: false }
    }
  }

  const bootstrapped = runQuiet('launchctl', ['bootstrap', domain, plistPath])
  if (!bootstrapped) runQuiet('launchctl', ['load', '-w', plistPath])
  const health = await waitHealthy(15000)
  if (!health) {
    console.error('已写入自启配置，但助手暂未启动成功。')
    console.error(`可查看日志：${ERROR_LOG_FILE}`)
    process.exitCode = 1
    return { loadedNow: false }
  }
  return { loadedNow: true }
}

async function uninstallMac() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0
  runQuiet('launchctl', ['bootout', `gui/${uid}/${LABEL}`])
  const plistPath = macPlistPath()
  if (existsSync(plistPath)) rmSync(plistPath, { force: true })
  // launchctl bootout 是异步的，稍等端口释放再判断是否还有手动启动的助手
  let stillRunning = false
  for (let i = 0; i < 20; i++) {
    await sleep(150)
    if (!(await checkHealth(400))) break
    if (i === 19) stillRunning = true
  }
  if (stillRunning) {
    console.log('已取消自启；检测到仍有手动启动的助手在运行，请关闭对应终端窗口。')
  }
}

function statusMac() {
  return { installed: existsSync(macPlistPath()), detail: macPlistPath() }
}

/* ------------------------------------------------------------------ *
 * Linux systemd user service
 * ------------------------------------------------------------------ */
function linuxUnitPath() {
  return join(homedir(), '.config', 'systemd', 'user', SERVICE_NAME)
}

function linuxUnitContent() {
  return `[Unit]
Description=uTools Video Helper (local ffmpeg)

[Service]
Type=simple
WorkingDirectory=${ROOT}
Environment=PATH=${pathEnv()}
ExecStart=${JSON.stringify(NODE)} ${JSON.stringify(SERVER)}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`
}

async function installLinux() {
  ensureConfigDir()
  const unitPath = linuxUnitPath()
  mkdirSync(dirname(unitPath), { recursive: true })
  writeFileSync(unitPath, linuxUnitContent())
  runQuiet('systemctl', ['--user', 'daemon-reload'])
  runQuiet('systemctl', ['--user', 'enable', '--now', SERVICE_NAME])
  const health = await waitHealthy(12000)
  if (!health) {
    console.error('已写入 systemd 用户服务，但助手暂未启动成功。')
    console.error('可查看状态：systemctl --user status utools-video-helper.service')
    process.exitCode = 1
    return { loadedNow: false }
  }
  return { loadedNow: true }
}

async function uninstallLinux() {
  runQuiet('systemctl', ['--user', 'disable', '--now', SERVICE_NAME])
  const unitPath = linuxUnitPath()
  if (existsSync(unitPath)) rmSync(unitPath, { force: true })
  runQuiet('systemctl', ['--user', 'daemon-reload'])
}

function statusLinux() {
  return { installed: existsSync(linuxUnitPath()), detail: linuxUnitPath() }
}

/* ------------------------------------------------------------------ *
 * Windows 启动文件夹
 * ------------------------------------------------------------------ */
function winStartupScript() {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'utools-video-helper.vbs')
}

function vbsQuote(value) {
  return `"${String(value).replace(/"/g, '""')}"`
}

function winStartupContent() {
  return `Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = ${vbsQuote(ROOT)}
shell.Run ${vbsQuote(`${vbsQuote(NODE)} ${vbsQuote(SERVER)}`)}, 0, False
`
}

async function installWindows() {
  ensureConfigDir()
  const startupFile = winStartupScript()
  mkdirSync(dirname(startupFile), { recursive: true })
  writeFileSync(startupFile, winStartupContent(), 'utf8')
  if (await checkHealth()) return { loadedNow: false, alreadyRunning: true }

  const child = spawn(NODE, [SERVER], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
  if (child.pid) writeFileSync(PID_FILE, String(child.pid))
  const health = await waitHealthy(12000)
  if (!health) {
    console.error('已写入开机启动脚本，但助手暂未启动成功。')
    console.error(`可查看日志：${ERROR_LOG_FILE}`)
    process.exitCode = 1
    return { loadedNow: false }
  }
  return { loadedNow: true }
}

async function uninstallWindows() {
  const startupFile = winStartupScript()
  if (existsSync(startupFile)) rmSync(startupFile, { force: true })
  try {
    const pid = Number(readFileSync(PID_FILE, 'utf8').trim())
    if (pid > 0) runQuiet('taskkill', ['/PID', String(pid), '/T', '/F'])
  } catch {
    /* 没有记录 PID，忽略 */
  }
  if (existsSync(PID_FILE)) rmSync(PID_FILE, { force: true })
}

function statusWindows() {
  return { installed: existsSync(winStartupScript()), detail: winStartupScript() }
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */
async function main() {
  const platformName = IS_MAC ? 'macOS' : IS_WIN ? 'Windows' : IS_LINUX ? 'Linux' : process.platform

  if (action === 'status') {
    const health = await checkHealth()
    const svc = IS_MAC ? statusMac() : IS_WIN ? statusWindows() : IS_LINUX ? statusLinux() : { installed: false, detail: '' }
    const token = readToken()
    console.log(`平台：${platformName}`)
    console.log(`助手状态：${health ? `在线 v${health.version}（ffmpeg: ${health.ffmpeg ? '正常' : '缺失'} / ffprobe: ${health.ffprobe ? '正常' : '缺失'}）` : '未运行'}`)
    console.log(`开机自启：${svc.installed ? `已安装（${svc.detail}）` : '未安装'}`)
    if (token) console.log(`配对令牌：${token}`)
    return
  }

  if (action === 'uninstall') {
    if (IS_MAC) await uninstallMac()
    else if (IS_WIN) await uninstallWindows()
    else if (IS_LINUX) await uninstallLinux()
    else {
      console.error(`暂不支持当前平台：${process.platform}`)
      process.exitCode = 1
      return
    }
    console.log('已取消本地助手的登录自启。')
    return
  }

  if (!IS_MAC && !IS_WIN && !IS_LINUX) {
    console.error(`暂不支持当前平台：${process.platform}，请直接运行 npm run helper`)
    process.exitCode = 1
    return
  }

  let result = { loadedNow: true }
  if (IS_MAC) result = await installMac()
  else if (IS_WIN) result = await installWindows()
  else result = await installLinux()

  const token = readToken()
  if (result.loadedNow) {
    console.log(`本地助手已安装为登录自启并在后台运行（${platformName}）。`)
  } else if (result.alreadyRunning) {
    console.log(`本地助手已在后台运行（${platformName}），登录自启已安装。`)
  } else {
    if (token) console.log(`配对令牌：${token}`)
    return
  }
  console.log('以后无需打开终端，登录后会自动启动；页面刷新即可自动检测到本地引擎。')
  if (IS_MAC || IS_LINUX) console.log(`运行日志：${LOG_FILE}`)
  if (token) console.log(`配对令牌：${token}`)
}

main().catch((err) => {
  console.error(err?.message || String(err))
  process.exitCode = 1
})
