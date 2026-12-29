<script setup lang="ts">
/**
 * 局域网文件直传
 * 参考找Tab「局域网文件共享」的做法:
 *  - 打开页面自动分配一个不重复的随机动物昵称,并加入在线设备大厅
 *  - 点「连接」向对方发起邀请 → 对方接受/拒绝(拒绝时发起端收到提示)
 *  - 接受后进入双面板:双方都可以发送(点击或拖入)与接收文件,另附文本互传
 *
 * 实现方式:在线名单与配对信令走公共 MQTT(WebSocket)通道;文件与文本本体走
 * WebRTC DataChannel 设备直连,不经过任何服务器中转。另有「6 位配对码」模式:
 * 双方在公共通道的同一个 6 位数字房间里握手,适合不想出现在大厅时使用。
 *
 * 屏幕共享(只看):建连时预置 video / audio sendrecv transceiver,共享方用
 * getDisplayMedia 采集屏幕后 replaceTrack 发送,接收方 ontrack 后挂到 <video>;
 * 开始/停止状态通过 DataChannel 的 screen 消息通知。浏览器无系统级键鼠注入能力,
 * 远程操作需要本机原生助手,暂不提供。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import QRCode from 'qrcode'
import {
  Cellphone,
  Close,
  CopyDocument,
  Delete,
  DocumentCopy,
  Download,
  FullScreen,
  MagicStick,
  Monitor,
  Mute,
  Position,
  Promotion,
  Refresh,
  Share,
  UploadFilled,
} from '@element-plus/icons-vue'
import ToolPage from '@/components/ToolPage.vue'
import { copyText, formatSize, readClipboardText } from '@/utils/common'

/* ------------------------------ 类型 ------------------------------ */
interface Peer {
  id: string
  name: string
  platform: string
  lastSeen: number
  /** 本次页面会话标识：旧页面刷新时的迟到的 bye 不会误删新会话 */
  sid?: string
}

interface QueueFile {
  id: string
  name: string
  size: number
  sent: number
  done: boolean
}

interface IncomingFile {
  id: string
  name: string
  size: number
  mime: string
  received: number
  parts: Blob[]
  url: string
}

type Mode = 'lobby' | 'manual'

/* ------------------------------ 身份 ------------------------------ */
const COLORS = ['灰色', '橙色', '蓝色', '绿色', '粉色', '紫色', '白色', '金色', '银色', '红色', '青色', '黑色']
const ANIMALS = ['松鼠', '刺猬', '小鹿', '兔子', '考拉', '海豚', '熊猫', '狐狸', '乌龟', '猫头鹰', '河马', '小猫', '柴犬', '水獭', '小熊']
const IDENTITY_KEY = 'utools-lanx-identity-v1'
const MODE_KEY = 'utools-lanx-mode-v1'
const ROOM_KEY = 'utools-lanx-room-v1'

function readSession(key: string): string {
  try { return sessionStorage.getItem(key) ?? '' } catch { return '' }
}
function writeSession(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch { /* 隐私模式等禁用存储时忽略 */ }
}

interface SavedIdentity { id: string; name: string }
function loadIdentity(): SavedIdentity | null {
  try {
    const parsed = JSON.parse(readSession(IDENTITY_KEY)) as Partial<SavedIdentity>
    if (typeof parsed?.id === 'string' && parsed.id.length >= 6) {
      return { id: parsed.id.slice(0, 24), name: typeof parsed.name === 'string' ? parsed.name : '' }
    }
  } catch { /* 忽略损坏的缓存 */ }
  return null
}
const savedIdentity = loadIdentity()
// 刷新页面后沿用同一身份：对端列表里不会残留旧条目，也仍能认得出是本机
const myId = savedIdentity?.id || (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)
/** 每次加载页面都不同，用于区分同一身份的新旧 MQTT 连接（例如刷新前的页面） */
const mySessionId = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 10)
const myName = ref(savedIdentity?.name || '')
const platform = platformLabel()

function persistIdentity() {
  writeSession(IDENTITY_KEY, JSON.stringify({ id: myId, name: myName.value } satisfies SavedIdentity))
}

function platformLabel(): string {
  const ua = navigator.userAgent
  const os = /iPhone|iPad/i.test(ua) ? 'iPhone' : /Android/i.test(ua) ? 'Android' : /Mac/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : /Linux/i.test(ua) ? 'Linux' : '设备'
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '浏览器'
  return `${os} ${br}`
}

function randomName(): string {
  const c = COLORS[Math.floor(Math.random() * COLORS.length)]
  const a = ANIMALS[Math.floor(Math.random() * ANIMALS.length)]
  return c + a
}

function uniquifyName(base: string): string {
  const taken = new Set([...peers.value.map((p) => p.name)])
  if (!taken.has(base)) return base
  for (let i = 2; i < 100; i++) if (!taken.has(base + i)) return base + i
  return base
}

/* ------------------------------ 状态 ------------------------------ */
const mode = ref<Mode>(readSession(MODE_KEY) === 'manual' ? 'manual' : 'lobby')
const lobbyState = ref<'connecting' | 'ok' | 'error'>('connecting')
const peers = ref<Peer[]>([])

/** 本页网址二维码:手机扫码直接打开 */
const pageUrl = ref(window.location.origin + window.location.pathname)
const pageQr = ref('')
const connected = ref(false)
const peerName = ref('')
const busy = ref(false)

/** 邀请(发起端发出后等待响应) */
const awaitingPeer = ref<Peer | null>(null)
const incomingInvite = ref<Peer | null>(null)

/** 已接受、正在协商(区分「等待接受」与「建立直连」) */
const negotiating = ref(false)

const pc = ref<RTCPeerConnection | null>(null)
const channel = ref<RTCDataChannel | null>(null)
const statusText = ref('')
const debugNote = ref('')

/** 连接代次：每次 teardown / 重新建连都会自增，旧连接/旧协商的异步回调据此失效 */
let connEpoch = 0
/** 当前对端设备 id（用于挂断通知、旧会话信令过滤） */
let connectedPeerId = ''

/** 发送/接收 */
const sendQueue = ref<QueueFile[]>([])
const incomingFiles = ref<IncomingFile[]>([])
const fileInputEl = ref<HTMLInputElement>()
const dragOver = ref(false)

/** 文本互传 */
const myText = ref('')
const receivedTexts = ref<string[]>([])
const textAreaEl = ref<HTMLTextAreaElement>()

/** 速度显示 */
const speedText = ref('')
let speedWindow = 0
let speedTimer: number | null = null

const CHUNK_SIZE = 64 * 1024
const BUFFER_HIGH = 4 * 1024 * 1024
const BUFFER_LOW = 2 * 1024 * 1024

const urls = new Set<string>()

/* --------------------------- MQTT(在线名单 + 信令) --------------------------- */
const LOBBY_TOPIC = 'utools/lanx/lobby/v1'
const sigTopicOf = (id: string) => `utools/lanx/sig/v1/${id}`
let mqttClient: {
  publish: (topic: string, payload: string, opts?: { qos?: 0 | 1 | 2 }) => void
  subscribe: (topic: string | string[], opts?: { qos?: 0 | 1 | 2 }) => void
  unsubscribe?: (topic: string | string[], cb?: () => void) => void
  end: (force?: boolean) => void
} | null = null
let presenceTimer: number | null = null
let pruneTimer: number | null = null
let hiReplyTimer: number | null = null
let unmounted = false

/** 信令重发:公共 MQTT 是尽力投递,跨网络/重连时消息会丢,靠重发兜底 */
let inviteTimer: number | null = null
let inviteTimeoutTimer: number | null = null
let acceptTimer: number | null = null
let offerTimer: number | null = null
let lastOffer: RTCSessionDescriptionInit | null = null
let lastAnswer: RTCSessionDescriptionInit | null = null
const pendingIce: RTCIceCandidateInit[] = []
/** 刚拒绝过的设备,短时间内不再弹窗(避免重发的邀请反复打扰) */
const rejectedAt = new Map<string, number>()
/** 正在弹窗询问的邀请方 id：对方重发邀请时忽略，不能自动 reject */
let inviteDialogFrom = ''

function stopTimer(timer: number | null): null {
  if (timer) window.clearInterval(timer)
  return null
}

function stopSignalTimers() {
  inviteTimer = stopTimer(inviteTimer)
  inviteTimeoutTimer = stopTimer(inviteTimeoutTimer)
  acceptTimer = stopTimer(acceptTimer)
  offerTimer = stopTimer(offerTimer)
}

/** 协商超时看门狗:卡在 ICE 时给出可操作提示 */
let negotiateTimer: number | null = null

function startNegotiateWatchdog() {
  stopNegotiateWatchdog()
  negotiateTimer = window.setTimeout(() => {
    negotiateTimer = null
    if (!connected.value) {
      if (mode.value === 'manual') resetPairing()
      else teardown()
      awaitingPeer.value = null
      incomingInvite.value = null
      statusText.value = mode.value === 'manual'
        ? '直连超时:当前网络可能无法穿透 NAT,建议同一 WiFi 或换一个网络重试'
        : '直连超时:当前网络可能无法穿透 NAT,建议同一 WiFi 或改用「配对码」'
      ElMessage.warning('直连超时,可能是跨网络 NAT 限制')
    }
  }, 20000)
}

function stopNegotiateWatchdog() {
  if (negotiateTimer) {
    window.clearTimeout(negotiateTimer)
    negotiateTimer = null
  }
}

async function joinLobby() {
  if (unmounted) return
  myName.value = myName.value || uniquifyName(randomName())
  persistIdentity()
  // 复用已有连接，避免重复创建 MQTT 客户端导致订阅/心跳泄漏
  if (mqttClient) return
  lobbyState.value = 'connecting'
  try {
    const mqttMod = await import('mqtt')
    if (unmounted || mqttClient) return
    const client = mqttMod.default.connect('wss://broker.emqx.io:8084/mqtt', {
      clientId: 'utools-lanx-' + myId,
      keepalive: 30,
      reconnectPeriod: 4000,
      connectTimeout: 8000,
    })
    mqttClient = client as unknown as typeof mqttClient
    client.on('connect', () => {
      if (unmounted) return
      lobbyState.value = 'ok'
      client.subscribe([LOBBY_TOPIC, sigTopicOf(myId)], { qos: 1 })
      // 断线重连后补订阅当前配对角色的房间
      if (roomJoinedCode.value) client.subscribe(roomTopicOf(roomJoinedCode.value), { qos: 1 })
      void announce()
      // 手动模式下刷新页面后自动回到上次所在房间
      if (mode.value === 'manual' && !roomJoinedCode.value) {
        const savedRoom = readSession(ROOM_KEY)
        if (/^\d{6}$/.test(savedRoom)) void joinRoom(savedRoom)
      }
    })
    client.on('reconnect', () => { if (lobbyState.value === 'ok') lobbyState.value = 'connecting' })
    client.on('close', () => { if (lobbyState.value === 'ok') lobbyState.value = 'connecting' })
    client.on('message', (topic, payload) => {
      if (unmounted) return
      let msg: SignalMsg
      try { msg = JSON.parse(payload.toString()) as SignalMsg } catch { return }
      if (topic.startsWith(ROOM_PREFIX)) { void handleRoomSignal(msg); return }
      void handleSignal(msg)
    })
    client.on('error', () => {
      if (lobbyState.value !== 'ok') lobbyState.value = 'error'
    })
    await new Promise<void>((resolve) => {
      client.once('connect', () => resolve())
      setTimeout(() => resolve(), 8000)
    })
    if (unmounted || !mqttClient) return
    if ((lobbyState.value as string) !== 'ok') lobbyState.value = 'error'
    if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null }
    if (pruneTimer) { clearInterval(pruneTimer); pruneTimer = null }
    presenceTimer = window.setInterval(() => void announce(), 2500)
    pruneTimer = window.setInterval(prunePeers, 4000)
  } catch {
    lobbyState.value = 'error'
  }
}

async function announce() {
  if (!mqttClient || lobbyState.value !== 'ok') return
  mqttClient.publish(
    LOBBY_TOPIC,
    JSON.stringify({ t: 'hi', id: myId, sid: mySessionId, name: myName.value, platform, ts: Date.now() }),
  )
}

/** 发现新设备后尽快回一条心跳，让对方不用等下一次 2.5s 广播就能看到本机 */
function scheduleHiReply() {
  if (hiReplyTimer) return
  hiReplyTimer = window.setTimeout(() => {
    hiReplyTimer = null
    void announce()
  }, 250)
}

function prunePeers() {
  const now = Date.now()
  peers.value = peers.value.filter((p) => now - p.lastSeen < 7000)
}

function leaveLobby() {
  try { mqttClient?.publish(LOBBY_TOPIC, JSON.stringify({ t: 'bye', id: myId, sid: mySessionId })) } catch { /* noop */ }
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null }
  if (pruneTimer) { clearInterval(pruneTimer); pruneTimer = null }
  hiReplyTimer = stopTimer(hiReplyTimer)
  const client = mqttClient
  mqttClient = null
  if (client) {
    // 先移除监听再结束，避免卸载后旧客户端的回调继续改写状态
    try { (client as unknown as { removeAllListeners?: () => void }).removeAllListeners?.() } catch { /* noop */ }
    try { client.end() } catch { /* noop */ }
  }
}

function sig(to: string | null, msg: Record<string, unknown>) {
  const payload = JSON.stringify({ ...msg, from: myId, fromName: myName.value, platform, sid: mySessionId, to })
  // 信令用 QoS 1,至少送达一次;重复消息由各分支自行去重
  mqttClient?.publish(to ? sigTopicOf(to) : LOBBY_TOPIC, payload, { qos: 1 })
}

interface SignalMsg { t: string; from: string; fromName: string; platform: string; sid?: string; to?: string; id?: string; name?: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }

async function handleSignal(msg: SignalMsg) {
  if (msg.t === 'hi') {
    if (msg.id === myId) return
    const sid = msg.sid || ''
    const list = [...peers.value]
    const exist = list.find((p) => p.id === msg.id)
    if (exist) {
      exist.lastSeen = Date.now()
      const sidChanged = !!sid && !!exist.sid && exist.sid !== sid
      if (sid) exist.sid = sid
      if (msg.platform) exist.platform = msg.platform
      // 同一设备换了页面会话(刷新/重开)：旧连接肯定已经不可用，清理后等用户重连
      if (sidChanged && (connected.value || negotiating.value) && connectedPeerId === msg.id) {
        handleRemoteDisconnect('对方已刷新或重连，请重新连接')
      }
    } else {
      // 重名不重复:自动加序号
      const key = msg.name || msg.id || '设备'
      const name = uniquifyName(key)
      list.push({ id: msg.id || key, name, platform: msg.platform || '', lastSeen: Date.now(), sid })
      scheduleHiReply()
    }
    peers.value = list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    return
  }
  if (msg.t === 'bye') {
    const exist = peers.value.find((p) => p.id === msg.id)
    // 旧页面会话迟到的 bye 不能把新页面从名单里删掉
    if (exist && msg.sid && exist.sid && msg.sid !== exist.sid) return
    peers.value = peers.value.filter((p) => p.id !== msg.id)
    return
  }
  if (msg.to !== myId) return // 只处理点名给本端的信令

  // 同一设备旧页面会话迟到的信令：忽略，避免干扰新连接
  if (msg.from && msg.sid) {
    const known = peers.value.find((p) => p.id === msg.from)
    if (known?.sid && known.sid !== msg.sid) return
  }

  // 正在用 6 位配对码时,忽略大厅里的邀请,避免弹窗打断
  if (msg.t === 'invite' && mode.value === 'manual') {
    sig(msg.from, { t: 'reject' })
    return
  }

  if (msg.t === 'hangup') {
    if (msg.from !== connectedPeerId) return
    handleRemoteDisconnect()
    return
  }

  if (msg.t === 'invite') {
    const fromId = msg.from || msg.id || ''
    // 本端还停留在「已连接」但对端通道其实已关闭(例如对方刚断开又马上重连)：先清掉旧连接，才能接受新邀请
    if (connected.value && !isConnectionAlive()) {
      clearConnectionState()
      statusText.value = '未连接'
    }
    // 正在弹窗询问同一个邀请方：对方重发的邀请直接忽略，绝不能自动 reject
    if (inviteDialogFrom && inviteDialogFrom === fromId) return
    // 刚拒绝过的设备:直接回 reject,避免重发的邀请反复弹窗
    const rejectedTs = rejectedAt.get(fromId)
    if (rejectedTs && Date.now() - rejectedTs < 15000) {
      sig(fromId, { t: 'reject' })
      return
    }
    // 重发的邀请:同一台设备已接受/已弹窗确认过,重发 accept 即可,不能误判为新邀请并拒绝
    if (fromId && (incomingInvite.value?.id === fromId || (awaitingPeer.value?.id === fromId && !!pc.value))) {
      sig(fromId, { t: 'accept' })
      return
    }
    if (connected.value || busy.value || incomingInvite.value) {
      sig(fromId, { t: 'reject' })
      return
    }
    busy.value = true
    inviteDialogFrom = fromId
    try {
      await ElMessageBox.confirm(
        `${msg.fromName || '对方'}(${msg.platform || '未知设备'})请求与你建立直连传输,是否接受?`,
        '连接请求',
        { confirmButtonText: '接受', cancelButtonText: '拒绝', type: 'info', distinguishCancelAndClose: true },
      )
      const inviterName = msg.fromName || '对方'
      connectedPeerId = fromId
      peerName.value = inviterName
      incomingInvite.value = { id: fromId, name: inviterName, platform: msg.platform || '未知设备', lastSeen: Date.now() }
      negotiating.value = true
      statusText.value = `正在与 ${inviterName} 建立直连…`
      sig(fromId, { t: 'accept' })
      preparePeerConnection(false) // 接收方:等待 offer
      startNegotiateWatchdog()
      // 重复发送 accept,直到收到 offer / 连接建立,避免 accept 丢包导致双方互等
      acceptTimer = window.setInterval(() => {
        if (!incomingInvite.value || connected.value || pc.value?.currentRemoteDescription) {
          acceptTimer = stopTimer(acceptTimer)
          return
        }
        sig(fromId, { t: 'accept' })
      }, 3000)
    } catch (action) {
      if (action === 'cancel') {
        rejectedAt.set(fromId, Date.now())
        sig(fromId, { t: 'reject' })
        ElMessage.info('已拒绝连接')
      }
      // close 什么都不做
    } finally {
      if (inviteDialogFrom === fromId) inviteDialogFrom = ''
      busy.value = false
    }
    return
  }

  if (msg.t === 'accept' && awaitingPeer.value) {
    // 对方接受了:发起端创建 offer(重复 accept 直接忽略,避免重建连接)
    inviteTimer = stopTimer(inviteTimer)
    inviteTimeoutTimer = stopTimer(inviteTimeoutTimer)
    if (pc.value) return
    const target = awaitingPeer.value.id
    peerName.value = awaitingPeer.value.name
    connectedPeerId = target
    negotiating.value = true
    statusText.value = `正在与 ${peerName.value} 建立直连…`
    preparePeerConnection(true)
    const p = pc.value!
    const epoch = connEpoch
    try {
      const offer = await p.createOffer()
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      await p.setLocalDescription(offer)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      // 等候选收集完成再发,让 SDP 自带 candidate,不依赖单独的 ICE 信令是否送达
      await waitIceGather(p, 2500)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      lastOffer = p.localDescription
      sig(target, { t: 'offer', sdp: lastOffer })
      startNegotiateWatchdog()
      // offer 也重发:answer 丢失时还有机会恢复
      offerTimer = window.setInterval(() => {
        if (!lastOffer || connected.value) {
          offerTimer = stopTimer(offerTimer)
          return
        }
        sig(target, { t: 'offer', sdp: lastOffer })
      }, 4000)
    } catch { /* 协商失败交给看门狗或用户重试 */ }
    return
  }

  if (msg.t === 'reject' && awaitingPeer.value) {
    const name = awaitingPeer.value.name
    ElMessage.warning(`${name} 拒绝了连接`)
    statusText.value = `${name} 拒绝了连接`
    awaitingPeer.value = null
    stopSignalTimers()
    teardown()
    return
  }

  if (msg.t === 'offer' && msg.sdp) {
    const p = pc.value
    if (!p) return
    acceptTimer = stopTimer(acceptTimer)
    // 重发的 offer:已有 answer 就直接重发 answer,避免重复 setRemoteDescription 报错
    if (p.currentRemoteDescription && lastAnswer) {
      sig(msg.from, { t: 'answer', sdp: lastAnswer })
      return
    }
    const epoch = connEpoch
    try {
      await p.setRemoteDescription(msg.sdp)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      enableBidirectionalMedia(p)
      await flushPendingIce(p)
      const answer = await p.createAnswer()
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      await p.setLocalDescription(answer)
      // 同样等候选收集完成,answer 自带 candidate
      await waitIceGather(p, 2500)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      lastAnswer = p.localDescription
      sig(msg.from, { t: 'answer', sdp: lastAnswer })
    } catch { /* 等对方重发 offer */ }
    return
  }

  if (msg.t === 'answer' && msg.sdp) {
    const p = pc.value
    if (!p || p.signalingState !== 'have-local-offer') return
    const epoch = connEpoch
    try {
      await p.setRemoteDescription(msg.sdp)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      await flushPendingIce(p)
      offerTimer = stopTimer(offerTimer)
    } catch { /* 忽略过期/重复的 answer */ }
    return
  }

  if (msg.t === 'ice' && msg.candidate) {
    if (connectedPeerId && msg.from !== connectedPeerId) return
    const p = pc.value
    // 远端描述还没设好时先缓存,设好后再补加,避免候选被丢掉导致连不上
    if (!p || !p.remoteDescription) {
      pendingIce.push(msg.candidate)
      return
    }
    try { await p.addIceCandidate(msg.candidate) } catch { /* 忽略乱序候选 */ }
  }
}

/** 补加缓存中的 ICE 候选 */
async function flushPendingIce(p: RTCPeerConnection) {
  while (pendingIce.length) {
    const candidate = pendingIce.shift()
    if (!candidate) continue
    try { await p.addIceCandidate(candidate) } catch { /* 过期候选 */ }
  }
}

/** 点击列表中的设备发起连接 */
function connectTo(peer: Peer) {
  if (connected.value || awaitingPeer.value) {
    ElMessage.warning('已有连接在进行中,请先断开')
    return
  }
  // 清掉上一次失败尝试残留的 PeerConnection / 定时器
  teardown()
  pendingIce.length = 0
  lastOffer = null
  lastAnswer = null
  connectedPeerId = peer.id
  awaitingPeer.value = peer
  statusText.value = `正在等待 ${peer.name} 接受…`
  sig(peer.id, { t: 'invite' })
  // 公共 MQTT 会丢消息:每 4 秒重发邀请,直到收到 accept / reject
  inviteTimer = window.setInterval(() => {
    if (!awaitingPeer.value || awaitingPeer.value.id !== peer.id || connected.value) {
      inviteTimer = stopTimer(inviteTimer)
      return
    }
    sig(peer.id, { t: 'invite' })
  }, 4000)
  // 30 秒未响应自动取消（绑定到这一次尝试：清理/新尝试时会被 stopSignalTimers 取消）
  inviteTimeoutTimer = stopTimer(inviteTimeoutTimer)
  inviteTimeoutTimer = window.setTimeout(() => {
    inviteTimeoutTimer = null
    if (awaitingPeer.value?.id === peer.id && !connected.value && !negotiating.value) {
      ElMessage.warning(`${peer.name} 未响应`)
      awaitingPeer.value = null
      connectedPeerId = ''
      stopSignalTimers()
    }
  }, 30000)
}

/* --------------------------- WebRTC --------------------------- */
function newPeer(): RTCPeerConnection {
  const p = new RTCPeerConnection({
    // 局域网直连走主机候选即可;STUN 仅作跨网段兜底,文件数据依然点对点不经服务器
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  })
  const isCurrent = () => p === pc.value
  const note = () => { if (isCurrent()) debugNote.value = `${p.iceConnectionState}/${p.connectionState}` }
  p.onicegatheringstatechange = note
  p.oniceconnectionstatechange = () => {
    if (!isCurrent()) return
    note()
    const st = p.iceConnectionState
    if (st === 'failed') {
      if (connected.value) {
        // 已建立后底层 ICE 彻底失败：按断线处理，允许重新连接
        handleRemoteDisconnect('连接已中断,请重新连接')
        return
      }
      // 跨网络时若双方都在对称 NAT / 公司网络下,没有 TURN 中继就会 failed
      // 立即结束协商,让提示可见并允许重新发起
      stopNegotiateWatchdog()
      negotiating.value = false
      awaitingPeer.value = null
      incomingInvite.value = null
      if (mode.value === 'manual') resetPairing()
      else teardown()
      statusText.value = mode.value === 'manual'
        ? '直连失败:当前网络可能无法穿透 NAT,建议同一 WiFi 或换一个网络重试'
        : '直连失败:当前网络可能需要 TURN 中继,建议同一 WiFi 或改用「配对码」'
      ElMessage.warning('WebRTC 直连失败,当前网络可能无法穿透 NAT')
    }
  }
  p.onconnectionstatechange = () => {
    if (!isCurrent()) return
    note()
    if (p.connectionState === 'failed' && connected.value) {
      handleRemoteDisconnect('连接已中断,请重新连接')
    }
  }
  p.ontrack = (e) => { if (isCurrent()) handleRemoteTrack(e.track) }
  p.onicecandidate = (e) => {
    if (!isCurrent() || !e.candidate) return
    if (mode.value === 'manual') {
      publishRoom({ t: 'ice', candidate: e.candidate })
      return
    }
    const target = awaitingPeer.value ?? incomingInvite.value
    if (target) sig(target.id, { t: 'ice', candidate: e.candidate })
  }
  return p
}

/**
 * @param asOfferer true=发起端(创建 DataChannel + offer);false=接收端(等待 ondatachannel + offer)
 */
function preparePeerConnection(asOfferer: boolean) {
  const p = newPeer()
  pc.value = p
  debugNote.value = `${p.iceConnectionState}/${p.connectionState}`
  if (asOfferer) {
    // 预建音视频收发通道：之后屏幕共享只需 replaceTrack，不用重新协商 SDP
    p.addTransceiver('video', { direction: 'sendrecv' })
    p.addTransceiver('audio', { direction: 'sendrecv' })
    const ch = p.createDataChannel('files', { ordered: true })
    ch.binaryType = 'arraybuffer'
    channel.value = ch
    bindChannel(ch)
  } else {
    p.ondatachannel = (e) => {
      if (p !== pc.value) return
      const ch = e.channel
      ch.binaryType = 'arraybuffer'
      channel.value = ch
      bindChannel(ch)
    }
  }
}

/** 当前 PeerConnection 是否仍是正在使用的那一个（旧连接的异步回调直接忽略） */
function isCurrentPc(p: RTCPeerConnection): boolean {
  return pc.value === p
}

function isConnectionAlive(): boolean {
  const p = pc.value
  const ch = channel.value
  if (!p || !ch || ch.readyState !== 'open') return false
  return p.connectionState !== 'failed' && p.connectionState !== 'closed' && p.connectionState !== 'disconnected'
}

function bindChannel(ch: RTCDataChannel) {
  ch.onopen = () => {
    if (ch !== channel.value) return
    connected.value = true
    negotiating.value = false
    stopNegotiateWatchdog()
    stopSignalTimers()
    stopRoomTimer()
    incomingInvite.value = null
    awaitingPeer.value = null
    statusText.value = peerName.value ? `已连接 · ${peerName.value}` : '已连接 · 可开始传输'
  }
  ch.onclose = () => {
    // 旧连接的 DataChannel 回调不能影响新连接
    if (ch !== channel.value) return
    if (!connected.value) return
    handleRemoteDisconnect()
  }
  ch.onmessage = (e) => {
    if (ch !== channel.value) return
    handleData(e.data)
  }
}

/* --------------------------- 断开 / 清理 --------------------------- */

/** 只清理连接本身与传输中的临时状态（不动大厅列表、房间订阅） */
function clearConnectionState() {
  teardown()
  stopSpeedTimer()
  sending = false
  ackResolvers.clear()
  incomingInvite.value = null
  awaitingPeer.value = null
}

/**
 * 对端断开 / 通道关闭 / 连接彻底失效：清理本端连接并回到可重新连接的状态。
 * 手动模式下保留房间，等待对方重新加入（对方刷新页面会自动回到房间）。
 */
function handleRemoteDisconnect(text = '对方已断开连接', notice = true) {
  const wasConnected = connected.value
  const hadSession = wasConnected || negotiating.value || !!pc.value || !!channel.value
  if (!hadSession) return
  const manual = mode.value === 'manual'
  const code = roomJoinedCode.value
  clearConnectionState()
  if (manual && code) {
    waitRoomPeerRejoin(text)
  } else {
    statusText.value = wasConnected ? text : '未连接'
  }
  if (wasConnected && notice) ElMessage.warning(text)
}

function teardown() {
  connEpoch++
  stopSignalTimers()
  stopNegotiateWatchdog()
  negotiating.value = false
  pendingIce.length = 0
  debugNote.value = ''
  resetScreenShare()
  const ch = channel.value
  const p = pc.value
  // 先摘掉引用和事件处理器，再关闭：旧连接的 onclose/ICE 事件不会污染下一次连接
  channel.value = null
  pc.value = null
  connectedPeerId = ''
  if (ch) {
    ch.onopen = null
    ch.onclose = null
    ch.onmessage = null
    try { ch.close() } catch { /* noop */ }
  }
  if (p) {
    p.onicegatheringstatechange = null
    p.oniceconnectionstatechange = null
    p.onconnectionstatechange = null
    p.ontrack = null
    p.onicecandidate = null
    p.ondatachannel = null
    try { p.close() } catch { /* noop */ }
  }
  connected.value = false
  stopSpeedTimer()
  if (urls.size) {
    urls.forEach((u) => URL.revokeObjectURL(u))
    urls.clear()
  }
}

function disconnect(notifyPeer = true) {
  if (notifyPeer && mode.value === 'lobby' && connectedPeerId &&
      (connected.value || negotiating.value || awaitingPeer.value || incomingInvite.value || pc.value || channel.value)) {
    // 主动挂断：让对端立刻清理，而不是等通道关闭事件（避免对方马上又发起邀请时被误拒）
    sig(connectedPeerId, { t: 'hangup' })
  }
  leaveRoom(notifyPeer)
  teardown()
  sendQueue.value = []
  incomingFiles.value = []
  receivedTexts.value = []
  myText.value = ''
  sending = false
  activeRecvId = ''
  pendingFiles.clear()
  ackResolvers.clear()
  pullMap.clear()
  incomingInvite.value = null
  awaitingPeer.value = null
  peerName.value = ''
  statusText.value = '未连接'
}

onBeforeUnmount(() => {
  unmounted = true
  disconnect()
  leaveLobby()
})

/* --------------------------- 传输协议 --------------------------- *
 * 帧序:meta(json) → 若干二进制块(严格串行,一次一个文件)→ done(json)
 * 接收端回执 ack(json) 后发送端传下一个文件。
 * --------------------------------------------------------------- */
interface WireMeta { t: 'meta'; id: string; name: string; size: number; type: string }
interface WireDone { t: 'done'; id: string }
interface WireAck { t: 'ack'; id: string }
interface WireText { t: 'text'; text: string }
interface WireScreen { t: 'screen'; action: 'start' | 'stop'; audio?: boolean }
type WireCtl = WireMeta | WireDone | WireAck | WireText | WireScreen

const pullMap = new Map<string, IncomingFile>()
let activeRecvId = ''

function handleData(data: string | ArrayBuffer | Blob) {
  if (typeof data === 'string') {
    const msg = JSON.parse(data) as WireCtl
    if (msg.t === 'meta') {
      pullMap.set(msg.id, {
        id: msg.id,
        name: msg.name,
        size: msg.size,
        mime: msg.type || 'application/octet-stream',
        received: 0,
        parts: [],
        url: '',
      })
      activeRecvId = msg.id
      incomingFiles.value = [...pullMap.values()]
    } else if (msg.t === 'done') {
      const item = pullMap.get(msg.id)
      if (item) {
        const blob = new Blob(item.parts, { type: item.mime })
        const url = URL.createObjectURL(blob)
        urls.add(url)
        item.url = url
        incomingFiles.value = [...pullMap.values()]
        void channel.value?.send(JSON.stringify({ t: 'ack', id: msg.id }))
      }
      activeRecvId = ''
    } else if (msg.t === 'ack') {
      const resolve = ackResolvers.get(msg.id)
      resolve?.()
      ackResolvers.delete(msg.id)
    } else if (msg.t === 'text') {
      receivedTexts.value = [msg.text, ...receivedTexts.value].slice(0, 50)
    } else if (msg.t === 'screen') {
      handleRemoteScreenSignal(msg)
    }
    return
  }
  if (data instanceof ArrayBuffer && activeRecvId) {
    const item = pullMap.get(activeRecvId)
    if (item) {
      item.parts.push(new Blob([data]))
      item.received += data.byteLength
      speedWindow += data.byteLength
      incomingFiles.value = [...pullMap.values()]
    }
  }
}

/* --------------------------- 发送端 --------------------------- */
function pickFiles() { fileInputEl.value?.click() }

function onFilesPicked(e: Event) {
  const input = e.target as HTMLInputElement
  enqueueFiles(Array.from(input.files ?? []))
  input.value = ''
}

function onDrop(e: DragEvent) {
  dragOver.value = false
  enqueueFiles(Array.from(e.dataTransfer?.files ?? []))
}

function enqueueFiles(picked: File[]) {
  if (!picked.length) return
  for (const file of picked) {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36)
    pendingFiles.set(id, file)
    sendQueue.value = [...sendQueue.value, { id, name: file.name, size: file.size, sent: 0, done: false }]
  }
  void drainQueue()
}

const pendingFiles = new Map<string, File>()
const ackResolvers = new Map<string, () => void>()
let sending = false

async function drainQueue() {
  const ch = channel.value
  if (sending || !ch || ch.readyState !== 'open') return
  sending = true
  startSpeedTimer()
  try {
    for (const q of sendQueue.value) {
      const file = pendingFiles.get(q.id)
      if (q.done || !file) continue
      ch.send(JSON.stringify({ t: 'meta', id: q.id, name: q.name, size: file.size, type: file.type }))
      for (let offset = 0; offset < file.size; offset += CHUNK_SIZE) {
        const slice = file.slice(offset, offset + CHUNK_SIZE)
        const buf = await slice.arrayBuffer()
        ch.send(buf)
        q.sent += buf.byteLength
        speedWindow += buf.byteLength
        await waitDrain(ch)
      }
      ch.send(JSON.stringify({ t: 'done', id: q.id }))
      await waitAck(q.id)
      q.done = true
      sendQueue.value = [...sendQueue.value]
    }
  } catch (err) {
    statusText.value = `传输中断:${(err as Error).message}`
    sending = false
    return
  }
  sending = false
}

/** 背压控制:发送缓冲超过阈值时等缓冲放低再继续,避免内存暴涨 */
function waitDrain(ch: RTCDataChannel): Promise<void> {
  if (ch.bufferedAmount < BUFFER_HIGH) return Promise.resolve()
  return new Promise((resolve) => {
    ch.bufferedAmountLowThreshold = BUFFER_LOW
    const h = () => {
      ch.removeEventListener('bufferedamountlow', h)
      resolve()
    }
    ch.addEventListener('bufferedamountlow', h)
  })
}

async function waitAck(id: string): Promise<void> {
  await new Promise<void>((resolve) => {
    ackResolvers.set(id, resolve)
    // 兜底:15 秒收不到回执则继续,避免整队卡死
    setTimeout(() => {
      if (ackResolvers.has(id)) {
        ackResolvers.delete(id)
        resolve()
      }
    }, 15000)
  })
  const ch = channel.value
  if (ch) await waitDrain(ch)
}

function startSpeedTimer() {
  stopSpeedTimer()
  speedWindow = 0
  speedTimer = window.setInterval(() => {
    const bytes = speedWindow
    speedWindow = 0
    speedText.value = bytes === 0 ? '' : `${formatSize(bytes)}/s`
  }, 1000)
}

function stopSpeedTimer() {
  if (speedTimer) { clearInterval(speedTimer); speedTimer = null }
  speedText.value = ''
}

async function sendText() {
  const ch = channel.value
  const text = myText.value.trim()
  if (!ch || ch.readyState !== 'open' || !text) return
  ch.send(JSON.stringify({ t: 'text', text }))
  myText.value = ''
}

/**
 * 一键粘贴。
 * 安全上下文(HTTPS / localhost)可直接读剪贴板;局域网 HTTP 下浏览器不暴露该 API,
 * 此时聚焦输入框并提示用户长按选择「粘贴」(系统菜单不受页面控制)。
 */
async function pasteIntoText() {
  const text = await readClipboardText()
  if (text === null) {
    ElMessage.warning('当前浏览器不允许网页直接读取剪贴板,请长按输入框选择「粘贴」')
    textAreaEl.value?.focus()
    return
  }
  if (!text) {
    ElMessage.info('剪贴板里没有文字')
    textAreaEl.value?.focus()
    return
  }
  myText.value = text.trim()
  await nextTick()
  autoGrow()
  textAreaEl.value?.focus()
}

/** 输入框按内容自动增高(1~5 行) */
function autoGrow() {
  const el = textAreaEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 140)}px`
}

/**
 * 聚焦后把输入框滚到可视区中间。
 * 安卓上软键盘弹出后布局视口不会立即变化,输入框常被键盘挡住,
 * 延迟一帧再滚动可以等浏览器完成视口调整。
 */
function onTextFocus() {
  window.setTimeout(() => {
    textAreaEl.value?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, 300)
}

const overallProgress = computed(() => {
  const total = sendQueue.value.reduce((s, q) => s + q.size, 0)
  const sent = sendQueue.value.reduce((s, q) => s + q.sent, 0)
  return total === 0 ? 0 : Math.round((sent / total) * 100)
})

/* --------------------------- 6 位配对码房间 --------------------------- */
/* 双方在公共 MQTT 的同一个 6 位数字房间里握手;文件仍然走 WebRTC 点对点。
 * 角色由 myId 字典序决定(ID 小的一方发 offer),避免双方同时 offer 的 glare。 */
const ROOM_PREFIX = 'utools/lanx/room/v1/'
const roomTopicOf = (code: string) => ROOM_PREFIX + code

const roomCode = ref('')
const roomJoinedCode = ref('')
const roomPeerId = ref('')
/** 房间内对端设备的页面会话标识，用于识别对方刷新/重开 */
let roomPeerSid = ''
let roomTimer: number | null = null
let roomOfferer = false
let roomOffering = false
let roomAnswering = false
let lastRoomOffer: RTCSessionDescriptionInit | null = null
let lastRoomAnswer: RTCSessionDescriptionInit | null = null

function randomRoomCode(): string {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return String(100000 + (buf[0] % 900000))
}

function onRoomCodeInput(v: string) {
  roomCode.value = v.replace(/\D/g, '').slice(0, 6)
}

function stopRoomTimer() {
  if (roomTimer) {
    window.clearInterval(roomTimer)
    roomTimer = null
  }
}

function publishRoom(msg: Record<string, unknown>) {
  if (!mqttClient || !roomJoinedCode.value) return
  mqttClient.publish(
    roomTopicOf(roomJoinedCode.value),
    JSON.stringify({ ...msg, from: myId, fromName: myName.value, platform, sid: mySessionId }),
    { qos: 1 },
  )
}

/** 房间内定期广播 join + 重发 offer/answer，断线重连和丢包时靠它恢复 */
function startRoomLoop() {
  stopRoomTimer()
  roomTimer = window.setInterval(() => {
    if (connected.value) {
      stopRoomTimer()
      return
    }
    publishRoom({ t: 'join', id: myId, name: myName.value, platform })
    if (roomOfferer && lastRoomOffer && !lastRoomAnswer) publishRoom({ t: 'offer', sdp: lastRoomOffer })
    if (!roomOfferer && lastRoomAnswer) publishRoom({ t: 'answer', sdp: lastRoomAnswer })
  }, 2500)
}

/** 生成并加入一个新房间 */
function joinRandomRoom() {
  roomCode.value = randomRoomCode()
  void joinRoom(roomCode.value)
}

async function joinRoom(code?: string) {
  const target = (code ?? roomCode.value).trim()
  if (!/^\d{6}$/.test(target)) {
    ElMessage.warning('请输入 6 位数字配对码')
    return
  }
  if (!mqttClient || lobbyState.value !== 'ok') {
    ElMessage.warning('公共信令通道未连接,配对码暂时不可用,请检查网络后重试')
    return
  }
  resetPairing()
  myName.value = myName.value || uniquifyName(randomName())
  persistIdentity()
  roomCode.value = target
  roomJoinedCode.value = target
  // 记住本次会话加入的房间：刷新页面后自动回到房间继续配对
  writeSession(ROOM_KEY, target)
  roomPeerId.value = ''
  roomPeerSid = ''
  roomOfferer = false
  lastRoomOffer = null
  lastRoomAnswer = null
  peerName.value = '对方'
  negotiating.value = true
  statusText.value = `已加入房间 ${target},等待对方输入同一号码…`
  try { mqttClient.subscribe(roomTopicOf(target), { qos: 1 }) } catch { /* noop */ }
  publishRoom({ t: 'join', id: myId, name: myName.value, platform })
  startNegotiateWatchdog()
  startRoomLoop()
}

async function sendRoomOffer() {
  const p = pc.value
  if (!p) return
  if (p.currentLocalDescription) {
    if (lastRoomOffer && !lastRoomAnswer) publishRoom({ t: 'offer', sdp: lastRoomOffer })
    return
  }
  if (roomOffering) return
  roomOffering = true
  const epoch = connEpoch
  try {
    const offer = await p.createOffer()
    if (!isCurrentPc(p) || epoch !== connEpoch) return
    await p.setLocalDescription(offer)
    if (!isCurrentPc(p) || epoch !== connEpoch) return
    await waitIceGather(p, 2500)
    if (!isCurrentPc(p) || epoch !== connEpoch) return
    lastRoomOffer = p.localDescription
    publishRoom({ t: 'offer', sdp: lastRoomOffer })
  } catch { /* 等下一轮重发 */ } finally {
    if (epoch === connEpoch) roomOffering = false
  }
}

/** 手动模式下对端意外掉线（刷新/断网）：保留房间，等对方重新加入后自动重建连接 */
function waitRoomPeerRejoin(text = '对方已断开连接') {
  const code = roomJoinedCode.value
  if (!code) return
  stopRoomTimer()
  pendingIce.length = 0
  roomPeerId.value = ''
  roomPeerSid = ''
  roomOfferer = false
  roomOffering = false
  roomAnswering = false
  lastRoomOffer = null
  lastRoomAnswer = null
  peerName.value = '对方'
  negotiating.value = true
  statusText.value = `${text},正在等待对方重新加入房间 ${code}…`
  publishRoom({ t: 'join', id: myId, name: myName.value, platform })
  startRoomLoop()
}

async function handleRoomSignal(msg: SignalMsg) {
  if (msg.from === myId || !roomJoinedCode.value) return

  if (msg.t === 'bye') {
    // 对方主动断开/离开房间：回到初始界面，不再空等
    if (roomPeerId.value && msg.from !== roomPeerId.value) return
    const had = connected.value || negotiating.value || !!pc.value || !!channel.value
    resetPairing(false)
    if (had) {
      statusText.value = '对方已断开连接'
      ElMessage.warning('对方已断开连接')
    }
    return
  }

  // 同一设备换了页面会话（刷新/重开）：清掉旧连接，等它的 join 重新握手
  if (roomPeerId.value && roomPeerId.value === msg.from && roomPeerSid && msg.sid && msg.sid !== roomPeerSid) {
    if (msg.t !== 'join') return
    teardown()
    roomOfferer = false
    roomOffering = false
    roomAnswering = false
    lastRoomOffer = null
    lastRoomAnswer = null
    pendingIce.length = 0
    roomPeerId.value = ''
    roomPeerSid = ''
  }

  if (msg.t === 'join') {
    // 房间只容纳一对设备;已有对手时忽略后来者
    if (roomPeerId.value && roomPeerId.value !== msg.from && (connected.value || negotiating.value || pc.value)) return
    if (!roomPeerId.value) {
      roomPeerId.value = msg.from
      roomPeerSid = msg.sid || ''
      connectedPeerId = msg.from
      if (msg.fromName) peerName.value = msg.fromName
    } else if (msg.sid) {
      roomPeerSid = msg.sid
    }
    if (myId < msg.from) {
      // 本端负责 offer
      if (!pc.value) {
        roomOfferer = true
        prepareRoomPeer(true)
        void sendRoomOffer()
      }
    } else if (!pc.value) {
      roomOfferer = false
      prepareRoomPeer(false)
    }
    if (!connected.value) {
      statusText.value = `房间 ${roomJoinedCode.value} · 正在与 ${peerName.value} 建立直连…`
      // 注意：对方每 2.5s 重发 join，不能每次都重建定时器，否则本端计时器会被永久饿死
      if (!roomTimer) startRoomLoop()
    }
    return
  }

  if (msg.t === 'offer' && msg.sdp) {
    if (!pc.value) {
      roomOfferer = false
      prepareRoomPeer(false)
    }
    // offer 可能早于对方的 join 到达：从 offer 里补上对端信息，状态栏/已连接栏才能显示昵称
    if (!roomPeerId.value && msg.from) {
      roomPeerId.value = msg.from
      roomPeerSid = msg.sid || ''
      connectedPeerId = msg.from
    }
    if (msg.fromName && (!peerName.value || peerName.value === '对方')) peerName.value = msg.fromName
    const p = pc.value
    if (!p) return
    // 重发的 offer:answer 已生成就直接回发,不再重复设置远端描述
    if (p.currentRemoteDescription && lastRoomAnswer) {
      publishRoom({ t: 'answer', sdp: lastRoomAnswer })
      return
    }
    if (roomAnswering) return
    roomAnswering = true
    const epoch = connEpoch
    try {
      await p.setRemoteDescription(msg.sdp)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      enableBidirectionalMedia(p)
      await flushPendingIce(p)
      const answer = await p.createAnswer()
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      await p.setLocalDescription(answer)
      await waitIceGather(p, 2500)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      lastRoomAnswer = p.localDescription
      publishRoom({ t: 'answer', sdp: lastRoomAnswer })
      statusText.value = `房间 ${roomJoinedCode.value} · 正在与 ${peerName.value} 建立直连…`
    } catch { /* offer 不完整时等重发 */ } finally {
      if (epoch === connEpoch) roomAnswering = false
    }
    return
  }

  if (msg.t === 'answer' && msg.sdp) {
    const p = pc.value
    if (!p || p.currentRemoteDescription) return
    const epoch = connEpoch
    try {
      await p.setRemoteDescription(msg.sdp)
      if (!isCurrentPc(p) || epoch !== connEpoch) return
      await flushPendingIce(p)
    } catch { /* 等重发 */ }
    return
  }

  if (msg.t === 'ice' && msg.candidate) {
    const p = pc.value
    if (!p || !p.remoteDescription) {
      pendingIce.push(msg.candidate)
      return
    }
    try { await p.addIceCandidate(msg.candidate) } catch { /* 乱序候选 */ }
  }
}

function prepareRoomPeer(asOfferer: boolean) {
  const p = newPeer()
  pc.value = p
  debugNote.value = `${p.iceConnectionState}/${p.connectionState}`
  if (asOfferer) {
    p.addTransceiver('video', { direction: 'sendrecv' })
    p.addTransceiver('audio', { direction: 'sendrecv' })
    const ch = p.createDataChannel('files', { ordered: true })
    ch.binaryType = 'arraybuffer'
    channel.value = ch
    bindChannel(ch)
  } else {
    p.ondatachannel = (e) => {
      if (p !== pc.value) return
      const ch = e.channel
      ch.binaryType = 'arraybuffer'
      channel.value = ch
      bindChannel(ch)
    }
  }
}

async function waitIceGather(p: RTCPeerConnection, timeout = 4000): Promise<void> {
  if (p.iceGatheringState === 'complete') return
  await new Promise<void>((resolve) => {
    const done = () => resolve()
    p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') done() })
    setTimeout(done, timeout)
  })
}

/* --------------------------- 屏幕共享(只看) --------------------------- *
 * 复用文件传输的 RTCPeerConnection：建连时预置 video / audio sendrecv transceiver，
 * 共享时只 replaceTrack 本端屏幕轨，停止时 replaceTrack(null)，无需重新协商。
 * 开始 / 停止状态用 DataChannel 的 screen 消息通知对方（replaceTrack(null) 后
 * 远端 track.muted 不一定及时变化，不能只靠它判断）。
 * 纯网页只能“看”：远程操作鼠标键盘需要本机原生代理，暂不提供。
 * --------------------------------------------------------------------- */
const screenShareSupported = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
const sharingSelf = ref(false)
const screenBusy = ref(false)
const remoteSharing = ref(false)
const remoteHasAudio = ref(false)
const remoteMuted = ref(false)
const remoteNeedClick = ref(false)
const localStream = ref<MediaStream | null>(null)
const remoteStream = ref<MediaStream | null>(null)
const localVideoEl = ref<HTMLVideoElement>()
const remoteVideoEl = ref<HTMLVideoElement>()
let remoteVideoTrack: MediaStreamTrack | null = null
let remoteAudioTrack: MediaStreamTrack | null = null

/** 接收端把 offer 创建的单向 transceiver 改成双向，这样双方都能共享屏幕 */
function enableBidirectionalMedia(p: RTCPeerConnection) {
  for (const tr of p.getTransceivers()) {
    try { tr.direction = 'sendrecv' } catch { /* 已停止的 transceiver 忽略 */ }
  }
}

function findMediaSender(kind: 'video' | 'audio'): RTCRtpSender | null {
  const p = pc.value
  if (!p) return null
  return p.getTransceivers().find((t) => t.receiver.track?.kind === kind)?.sender ?? null
}

function sendScreenSignal(action: 'start' | 'stop', audio = false) {
  const ch = channel.value
  if (ch && ch.readyState === 'open') {
    ch.send(JSON.stringify({ t: 'screen', action, audio } satisfies WireScreen))
  }
}

function handleRemoteScreenSignal(msg: WireScreen) {
  if (msg.action === 'start') {
    remoteSharing.value = true
    remoteHasAudio.value = !!msg.audio
    remoteNeedClick.value = false
    rebuildRemoteStream()
    ElMessage.info(`${peerName.value || '对方'} 开始共享屏幕`)
  } else if (msg.action === 'stop') {
    remoteSharing.value = false
    remoteHasAudio.value = false
    remoteNeedClick.value = false
    rebuildRemoteStream()
    ElMessage.info(`${peerName.value || '对方'} 已停止屏幕共享`)
  }
}

function handleRemoteTrack(track: MediaStreamTrack) {
  if (track.kind === 'video') {
    remoteVideoTrack = track
    const onUnmute = () => {
      // 兜底：没收到 screen start 消息时，远端画面真正到达也算开始共享
      if (track === remoteVideoTrack && track.readyState === 'live' && !track.muted) remoteSharing.value = true
    }
    const onEnded = () => {
      if (track !== remoteVideoTrack) return
      remoteSharing.value = false
      rebuildRemoteStream()
    }
    track.addEventListener('unmute', onUnmute)
    track.addEventListener('ended', onEnded)
    rebuildRemoteStream()
    if (track.readyState === 'live' && !track.muted) remoteSharing.value = true
    return
  }
  if (track.kind === 'audio') {
    remoteAudioTrack = track
    const sync = () => {
      if (track !== remoteAudioTrack) return
      if (track.readyState === 'live' && !track.muted && !remoteHasAudio.value) {
        remoteHasAudio.value = true
        rebuildRemoteStream()
      }
    }
    track.addEventListener('unmute', sync)
    track.addEventListener('ended', () => {
      if (track !== remoteAudioTrack) return
      remoteHasAudio.value = false
      rebuildRemoteStream()
    })
    rebuildRemoteStream()
    sync()
  }
}

function rebuildRemoteStream() {
  const tracks: MediaStreamTrack[] = []
  if (remoteVideoTrack && remoteVideoTrack.readyState === 'live') tracks.push(remoteVideoTrack)
  // 只有对方确实在共享系统声音时才把音轨挂进 <video>：
  // 否则元素带一条静音音轨也算“有声音”，会触发浏览器自动播放拦截。
  if (remoteHasAudio.value && remoteAudioTrack && remoteAudioTrack.readyState === 'live') tracks.push(remoteAudioTrack)
  if (remoteStream.value && tracks.length && remoteStream.value.getTracks().length === tracks.length && tracks.every((t, i) => remoteStream.value!.getTracks()[i] === t)) return
  remoteStream.value = tracks.length ? new MediaStream(tracks) : null
}

async function attachRemoteVideo() {
  await nextTick()
  const el = remoteVideoEl.value
  const stream = remoteStream.value
  if (!el || !stream || !remoteSharing.value) return
  if (el.srcObject !== stream) el.srcObject = stream
  el.muted = remoteMuted.value
  try {
    await el.play()
    remoteNeedClick.value = false
  } catch {
    // 浏览器拦截了带声音的自动播放，显示「点击播放」遮罩
    remoteNeedClick.value = true
  }
}

function attachLocalVideo() {
  const el = localVideoEl.value
  const stream = localStream.value
  if (!el || !stream) return
  if (el.srcObject !== stream) el.srcObject = stream
  el.muted = true
  void el.play().catch(() => { /* 静音预览允许自动播放 */ })
}

async function resumeRemotePlay() {
  remoteNeedClick.value = false
  await attachRemoteVideo()
}

function toggleRemoteFullscreen() {
  const el = remoteVideoEl.value
  if (!el) return
  if (document.fullscreenElement) {
    void document.exitFullscreen?.()
  } else if (typeof el.requestFullscreen === 'function') {
    void el.requestFullscreen().catch(() => { /* 用户拒绝或浏览器不支持 */ })
  }
}

async function captureScreenStream(): Promise<MediaStream> {
  const video: MediaTrackConstraints = { frameRate: { ideal: 30, max: 30 } }
  try {
    return await navigator.mediaDevices.getDisplayMedia({ video, audio: true })
  } catch (err) {
    const name = (err as DOMException)?.name
    if (name === 'NotAllowedError' || name === 'AbortError') throw err
    // 部分浏览器（如旧版 Safari）不接受 audio 选项，退回仅视频
    return navigator.mediaDevices.getDisplayMedia({ video })
  }
}

function onLocalScreenEnded() {
  stopScreenShare(true)
}

async function startScreenShare() {
  if (!screenShareSupported) {
    ElMessage.warning('当前页面环境不支持屏幕共享，需使用桌面浏览器并通过 HTTPS 或 localhost 访问')
    return
  }
  if (sharingSelf.value || screenBusy.value) return
  const p = pc.value
  const ch = channel.value
  if (!connected.value || !p || ch?.readyState !== 'open') {
    ElMessage.warning('尚未与对方建立连接，无法共享屏幕')
    return
  }
  const videoSender = findMediaSender('video')
  const audioSender = findMediaSender('audio')
  if (!videoSender) {
    ElMessage.error('当前连接不支持屏幕共享，请断开后重新连接')
    return
  }
  screenBusy.value = true
  let stream: MediaStream | null = null
  try {
    stream = await captureScreenStream()
    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) throw new Error('没有获取到屏幕画面')
    videoTrack.contentHint = 'detail'
    await videoSender.replaceTrack(videoTrack)
    const audioTrack = stream.getAudioTracks()[0] ?? null
    let audioSent = false
    if (audioTrack && audioSender) {
      try {
        await audioSender.replaceTrack(audioTrack)
        audioSent = true
      } catch {
        audioTrack.stop()
      }
    } else if (audioTrack) {
      audioTrack.stop()
    }
    localStream.value = stream
    sharingSelf.value = true
    videoTrack.addEventListener('ended', onLocalScreenEnded)
    sendScreenSignal('start', audioSent)
    ElMessage.success('已开始共享屏幕，对方只能观看')
  } catch (err) {
    if (stream) {
      stream.getVideoTracks().forEach((t) => { t.removeEventListener('ended', onLocalScreenEnded); t.stop() })
      stream.getAudioTracks().forEach((t) => t.stop())
    }
    void videoSender.replaceTrack(null).catch(() => { /* 连接可能已断开 */ })
    void audioSender?.replaceTrack(null).catch(() => { /* 连接可能已断开 */ })
    const name = (err as DOMException)?.name
    if (name !== 'NotAllowedError' && name !== 'AbortError') {
      const message = name === 'NotReadableError'
        ? '无法读取屏幕画面，请检查系统的屏幕录制权限'
        : (err as Error)?.message || '未知错误'
      ElMessage.error(`屏幕共享失败：${message}`)
    }
  } finally {
    screenBusy.value = false
  }
}

function stopScreenShare(notifyPeer = true) {
  const stream = localStream.value
  const wasSharing = sharingSelf.value || !!stream
  if (!wasSharing) return
  const videoSender = findMediaSender('video')
  const audioSender = findMediaSender('audio')
  void videoSender?.replaceTrack(null).catch(() => { /* 连接可能已断开 */ })
  void audioSender?.replaceTrack(null).catch(() => { /* 连接可能已断开 */ })
  if (stream) {
    stream.getVideoTracks().forEach((t) => { t.removeEventListener('ended', onLocalScreenEnded); t.stop() })
    stream.getAudioTracks().forEach((t) => t.stop())
  }
  localStream.value = null
  sharingSelf.value = false
  if (notifyPeer) {
    sendScreenSignal('stop')
    ElMessage.info('已停止共享屏幕')
  }
}

function resetRemoteScreen() {
  remoteSharing.value = false
  remoteHasAudio.value = false
  remoteNeedClick.value = false
  remoteMuted.value = false
  remoteVideoTrack = null
  remoteAudioTrack = null
  remoteStream.value = null
  const el = remoteVideoEl.value
  if (el) {
    el.srcObject = null
    try { el.pause() } catch { /* noop */ }
  }
}

/** 断开 / 清理连接时调用：停止本地采集并清空远端共享状态 */
function resetScreenShare() {
  stopScreenShare(false)
  resetRemoteScreen()
}

watch(remoteSharing, (on) => {
  if (on) void attachRemoteVideo()
  else remoteNeedClick.value = false
})
watch(remoteStream, () => {
  if (remoteSharing.value) void attachRemoteVideo()
})
watch(localStream, () => {
  void nextTick(attachLocalVideo)
})
watch(remoteMuted, (muted) => {
  if (remoteVideoEl.value) remoteVideoEl.value.muted = muted
})

/** 离开房间(不关闭已有的 PeerConnection) */
function leaveRoom(notifyPeer = true) {
  stopRoomTimer()
  if (notifyPeer && roomJoinedCode.value && roomPeerId.value) {
    // 让仍在房间里的对端立刻知道本端离开，不用等通道关闭或超时
    publishRoom({ t: 'bye' })
  }
  roomOffering = false
  roomAnswering = false
  if (roomJoinedCode.value && mqttClient) {
    try { mqttClient.unsubscribe?.(roomTopicOf(roomJoinedCode.value)) } catch { /* noop */ }
  }
  roomJoinedCode.value = ''
  roomPeerId.value = ''
  roomPeerSid = ''
  roomOfferer = false
  lastRoomOffer = null
  lastRoomAnswer = null
  writeSession(ROOM_KEY, '')
}

function resetPairing(notifyPeer = true) {
  leaveRoom(notifyPeer)
  pendingIce.length = 0
  if (pc.value || channel.value) disconnect(false)
  else {
    negotiating.value = false
    statusText.value = '未连接'
  }
}

function switchMode(m: Mode) {
  disconnect()
  resetPairing()
  mode.value = m
  writeSession(MODE_KEY, m)
  if (m === 'lobby' && !mqttClient) void joinLobby()
}

/** 本页网址二维码 */
async function renderQr(text: string, opts?: { width?: number; ec?: 'L' | 'M' }): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      width: opts?.width ?? 400,
      margin: 2,
      errorCorrectionLevel: opts?.ec ?? 'M',
    })
  } catch {
    return ''
  }
}

onMounted(() => {
  // 两种模式都依赖公共 MQTT 信令：在线名单 / 配对码房间
  void joinLobby()
  void renderQr(pageUrl.value, { width: 400, ec: 'M' }).then((qr) => { pageQr.value = qr })
})

</script>

<template>
  <ToolPage>
    <template #title>局域网文件直传</template>
    <template #desc>
      两台设备打开本页即可互传文件(手机 ↔ 电脑),文件与文本通过 WebRTC 直连,不经服务器中转。
      在线名单来自公共 MQTT 大厅(全球可见);跨网络能否直连取决于双方 NAT,没有 TURN 中继时部分网络会失败,同一 WiFi 最稳。
    </template>

    <!-- 手动模式切换入口 -->
    <div class="mode-row">
      <el-radio-group v-model="mode" size="small" @update:model-value="(m: unknown) => switchMode(m as Mode)">
        <el-radio-button value="lobby">在线设备(推荐)</el-radio-button>
        <el-radio-button value="manual">6 位配对码</el-radio-button>
      </el-radio-group>
    </div>

    <!-- ────────────── 在线设备大厅 ────────────── -->
    <template v-if="mode === 'lobby'">
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">附近设备</span>
          <span class="head-hint">
            <template v-if="lobbyState === 'connecting'">正在连接设备大厅…</template>
            <template v-else-if="lobbyState === 'error'">公共大厅不可达;6 位配对码也依赖同一信令通道,请检查网络</template>
            <template v-else>当前在线设备 {{ peers.length + 1 }} 台(等一会儿别人的名字就会出现)</template>
          </span>
        </div>

        <div class="net-note">
          <b>关于「局域网」:</b>在线名单走公共 MQTT 通道(全球可见),不是真正的局域网发现;文件走 WebRTC 点对点。
          跨网络时若双方处于对称 NAT / 公司网络,没有 TURN 中继可能连不上,同一 WiFi 最稳定。
        </div>

        <!-- 本页网址二维码:手机扫码直接打开 -->
        <div class="qr-row">
          <img v-if="pageQr" :src="pageQr" class="qr-img" alt="本页网址二维码" />
          <div class="qr-main">
            <div class="qr-title">手机扫码打开本页</div>
            <div class="qr-url" :title="pageUrl">{{ pageUrl }}</div>
            <div class="qr-actions">
              <el-button size="small" :icon="CopyDocument" @click="copyText(pageUrl)">复制网址</el-button>
              <span class="hint">同一 WiFi 下扫码即可加入;本地开发时二维码指向 localhost</span>
            </div>
          </div>
        </div>

        <!-- 本机 -->
        <div class="device self">
          <el-icon :size="22"><Monitor /></el-icon>
          <div class="d-meta">
            <div class="d-name">{{ myName || '正在分配昵称…' }}</div>
            <div class="d-sub">本机 · {{ platform }}</div>
          </div>
          <span class="d-online">在线</span>
        </div>

        <!-- 其他设备 -->
        <div v-for="p in peers" :key="p.id" class="device">
          <el-icon :size="22"><Cellphone /></el-icon>
          <div class="d-meta">
            <div class="d-name">{{ p.name }}</div>
            <div class="d-sub">{{ p.platform }}</div>
          </div>
          <el-button
            type="primary"
            size="small"
            :icon="Position"
            :disabled="connected || !!incomingInvite || (!!awaitingPeer && awaitingPeer.id !== p.id)"
            @click="connectTo(p)"
          >
            连接
          </el-button>
        </div>
        <div v-if="lobbyState === 'ok' && !peers.length" class="empty-hint">
          其他设备还没有出现,在同一 WiFi(或任意可上网网络)下用其他设备打开本页即可看到。
        </div>
      </div>

      <!-- 发起端:等待对方接受 -->
      <div v-if="awaitingPeer && !connected && !negotiating" class="panel pending">
        <el-icon class="spin"><Refresh /></el-icon>
        <span>正在等待 {{ awaitingPeer.name }} 接受…</span>
        <el-button size="small" text @click="() => { awaitingPeer = null; disconnect() }">取消</el-button>
      </div>

      <!-- 对方已接受:正在建立直连(双方都会显示) -->
      <div v-if="!connected && negotiating" class="panel pending">
        <el-icon class="spin"><Refresh /></el-icon>
        <span>{{ statusText || '正在建立直连…' }}{{ debugNote ? ` (${debugNote})` : '' }}</span>
        <span class="hint">若长时间停留在此状态,说明当前网络无法穿透 NAT,可改用「6 位配对码」或换到同一 WiFi</span>
      </div>
    </template>

    <!-- ────────────── 6 位配对码(双方输入同一号码) ────────────── -->
    <template v-if="mode === 'manual' && !connected">
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">6 位配对码</span>
          <span class="head-hint">双方输入同一个数字即可配对,不用加好友</span>
        </div>

        <div class="room-row">
          <el-input
            :model-value="roomCode"
            class="room-code-input"
            maxlength="6"
            inputmode="numeric"
            placeholder="000000"
            @input="onRoomCodeInput"
            @keyup.enter="joinRoom()"
          />
          <el-button type="primary" :icon="MagicStick" @click="joinRandomRoom">随机生成并加入</el-button>
          <el-button :icon="Position" @click="joinRoom()">加入房间</el-button>
        </div>

        <div class="hint top-gap">
          发起方点「随机生成并加入」,把 6 位数字告诉对方;对方输入同一个数字点「加入房间」,连接自动建立。
          号码相当于房间名,请确认对方身份后再传文件;配对依赖公共信令通道,完全断网时不可用。
        </div>

        <div v-if="roomJoinedCode && !connected" class="panel pending top-gap">
          <el-icon class="spin"><Refresh /></el-icon>
          <span>{{ statusText }}{{ debugNote ? ` (${debugNote})` : '' }}</span>
          <el-button size="small" text :icon="CopyDocument" @click="copyText(roomJoinedCode)">复制号码</el-button>
          <el-button size="small" text @click="resetPairing()">取消</el-button>
        </div>

        <div v-else class="status-row">
          <span class="status-text">{{ statusText }}{{ debugNote ? ' | ' + debugNote : '' }}</span>
          <el-button size="small" text :icon="Refresh" @click="resetPairing()">重置</el-button>
        </div>
      </div>
    </template>

    <!-- ────────────── 已连接:双面板 ────────────── -->
    <template v-if="connected">
      <div class="connected-bar">
        <span class="ok-dot" />
        <span class="tag-ok">已连接 {{ peerName }}</span>
        <span v-if="speedText" class="speed">{{ speedText }}</span>
        <el-button size="small" text :icon="Delete" @click="disconnect()">断开</el-button>
      </div>

      <!-- 屏幕共享(只看) -->
      <div class="panel screen-panel">
        <div class="panel-head screen-head">
          <el-icon><Monitor /></el-icon>
          <span class="panel-title">屏幕共享</span>
          <span class="head-hint">只看模式 · 对方只能看到画面，不能操作你的电脑</span>
          <div class="screen-acts">
            <el-button
              v-if="!sharingSelf"
              type="primary"
              size="small"
              :icon="Monitor"
              :loading="screenBusy"
              :disabled="!screenShareSupported || screenBusy"
              @click="startScreenShare"
            >
              共享屏幕
            </el-button>
            <el-button v-else type="danger" size="small" plain :icon="Close" @click="stopScreenShare()">
              停止共享
            </el-button>
          </div>
        </div>

        <div v-if="!screenShareSupported" class="screen-tip">
          当前页面环境不支持发起屏幕共享：需要桌面版 Chrome / Edge / Firefox / Safari，并通过 HTTPS 或 localhost 访问。你仍然可以观看对方共享的画面。
        </div>
        <div v-if="!remoteSharing && !sharingSelf" class="screen-empty">
          <el-icon :size="30"><Monitor /></el-icon>
          <div class="screen-empty-title">还没有人共享屏幕</div>
          <div class="hint">点右上角「共享屏幕」把你的屏幕画面发给对方；对方只能观看，不能远程操作。</div>
        </div>

        <div v-if="remoteSharing || sharingSelf" class="screen-stage" :class="{ dual: remoteSharing && sharingSelf }">
          <div v-if="remoteSharing" class="screen-tile">
            <div class="screen-tag">
              <span class="screen-live" />
              {{ peerName || '对方' }} 的屏幕
              <span v-if="remoteHasAudio" class="screen-audio">含声音</span>
            </div>
            <video
              ref="remoteVideoEl"
              class="screen-video"
              autoplay
              playsinline
              @click="resumeRemotePlay"
            />
            <div v-if="remoteNeedClick" class="screen-mask">
              <el-button type="primary" round @click="resumeRemotePlay">点击播放画面与声音</el-button>
            </div>
            <div class="screen-toolbar">
              <el-button v-if="remoteHasAudio" size="small" :icon="Mute" @click="remoteMuted = !remoteMuted">
                {{ remoteMuted ? '取消静音' : '静音' }}
              </el-button>
              <el-button size="small" :icon="FullScreen" @click="toggleRemoteFullscreen">全屏</el-button>
            </div>
          </div>
          <div v-if="sharingSelf" class="screen-tile self">
            <div class="screen-tag">
              <span class="screen-live" />
              我的屏幕（对方可见）
            </div>
            <video ref="localVideoEl" class="screen-video" autoplay playsinline muted />
          </div>
        </div>
      </div>

      <div class="transfer-grid">
        <!-- 发送面板 -->
        <div
          class="panel drop"
          :class="{ over: dragOver }"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="onDrop"
          @click="pickFiles"
        >
          <div class="panel-head">
            <el-icon><Share /></el-icon>
            <span class="panel-title">发送</span>
          </div>
          <input ref="fileInputEl" type="file" multiple hidden @change="onFilesPicked" />
          <div class="drop-area">
            <el-icon :size="30"><UploadFilled /></el-icon>
            <div class="drop-main">点击选择或拖入文件</div>
            <div class="drop-sub">可多选,不限类型和大小</div>
          </div>
          <el-progress
            v-if="sendQueue.length && overallProgress < 100"
            class="top-gap"
            :percentage="overallProgress"
            :stroke-width="10"
          />
          <div v-if="sendQueue.length" class="queue">
            <div v-for="q in sendQueue" :key="q.id" class="row-item">
              <div class="q-meta">
                <span class="q-name" :title="q.name">{{ q.name }}</span>
                <span class="q-sub">{{ formatSize(q.size) }} · {{ q.done ? '已完成' : Math.round((q.sent / Math.max(1, q.size)) * 100) + '%' }}</span>
              </div>
              <el-progress
                :percentage="q.done ? 100 : Math.round((q.sent / Math.max(1, q.size)) * 100)"
                :stroke-width="6"
                :show-text="false"
                :status="q.done ? 'success' : undefined"
              />
            </div>
          </div>
        </div>

        <!-- 接收面板 -->
        <div class="panel">
          <div class="panel-head">
            <el-icon><Download /></el-icon>
            <span class="panel-title">接收</span>
          </div>
          <div v-if="!incomingFiles.length" class="drop-area quiet">
            <el-icon :size="30"><Download /></el-icon>
            <div class="drop-sub">{{ '对方发来的文件会出现在这里' }}</div>
          </div>
          <div v-else class="queue">
            <div v-for="f in incomingFiles" :key="f.id" class="row-item">
              <div class="q-meta">
                <span class="q-name" :title="f.name">{{ f.name }}</span>
                <span class="q-sub">{{ formatSize(f.size) }}</span>
              </div>
              <a v-if="f.url" :href="f.url" :download="f.name" @click.stop>
                <el-button size="small" type="success" :icon="Download">保存</el-button>
              </a>
              <el-progress
                v-else
                :percentage="Math.round((f.received / Math.max(1, f.size)) * 100)"
                :stroke-width="6"
                :show-text="false"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- 文本互传 -->
      <div class="panel">
        <div class="panel-head">
          <el-icon><Promotion /></el-icon>
          <span class="panel-title">文本互传</span>
        </div>
        <div class="text-row">
          <!-- 用原生 textarea:不套 el-input 包装层,手机上点击/长按粘贴的目标就是输入框本身 -->
          <textarea
            ref="textAreaEl"
            v-model="myText"
            class="text-input"
            rows="1"
            placeholder="输入要发送的文本或链接"
            enterkeyhint="send"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            @input="autoGrow"
            @focus="onTextFocus"
            @keydown.enter.exact.prevent="sendText"
          />
          <div class="text-acts">
            <el-button :icon="DocumentCopy" @click="pasteIntoText">粘贴</el-button>
            <el-button type="primary" :icon="Position" @click="sendText">发送</el-button>
          </div>
        </div>
        <div class="hint text-hint">
          手机端长按输入框可直接粘贴;桌面端 Enter 发送,Shift + Enter 换行。
        </div>
        <div v-if="receivedTexts.length" class="queue">
          <div v-for="(t, i) in receivedTexts" :key="i" class="text-item">
            <span class="t-body">{{ t }}</span>
            <el-button size="small" text :icon="CopyDocument" @click="copyText(t)">复制</el-button>
          </div>
        </div>
      </div>
    </template>

    <!-- 连接失败 / 超时提示条(仅大厅模式:手动模式的状态文案在面板内展示) -->
    <div v-if="mode === 'lobby' && statusText && !connected && !negotiating && !awaitingPeer" class="error-bar">
      <el-icon><Close /></el-icon>
      <span>{{ statusText }}</span>
      <el-button size="small" text @click="statusText = ''">知道了</el-button>
    </div>
  </ToolPage>
</template>

<style scoped>
.mode-row {
  margin-bottom: 12px;
}
.panel {
  margin-top: 0;
  border: 1px solid var(--card-border);
  border-radius: var(--radius-md);
  background: var(--el-bg-color);
  padding: 16px;
  margin-bottom: 14px;
}
.panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.panel-title {
  font-size: 14px;
  font-weight: 600;
}
.head-hint {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.net-note {
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--el-color-warning);
  border-radius: 6px;
  padding: 8px 12px;
  margin-bottom: 12px;
}
.net-note b { color: var(--el-text-color-primary); }
.device {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--card-border);
  border-radius: 10px;
  margin-bottom: 10px;
  color: var(--el-text-color-regular);
}
.qr-row {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 10px 14px;
  border: 1px dashed color-mix(in srgb, var(--el-color-primary) 40%, var(--card-border));
  border-radius: 10px;
  margin-bottom: 12px;
  background: color-mix(in srgb, var(--el-color-primary) 4%, var(--el-bg-color));
}
.qr-img {
  width: 88px;
  height: 88px;
  border-radius: 8px;
  flex: none;
  background: #fff;
  padding: 4px;
}
.qr-main {
  flex: 1;
  min-width: 0;
}
.qr-title {
  font-size: 14px;
  font-weight: 600;
}
.qr-url {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qr-actions {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.device.self {
  background: color-mix(in srgb, var(--el-color-primary) 6%, var(--el-bg-color));
  border-color: color-mix(in srgb, var(--el-color-primary) 25%, var(--card-border));
}
.d-meta {
  flex: 1;
  min-width: 0;
}
.d-name {
  font-size: 14px;
  font-weight: 600;
}
.d-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.d-online {
  font-size: 12px;
  color: #22c55e;
}
.d-online::before {
  content: '● ';
}
.empty-hint {
  padding: 10px 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pending {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.spin {
  animation: rotating 1.2s linear infinite;
}
@keyframes rotating {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.connected-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  font-size: 13px;
}
.ok-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #22c55e;
  display: inline-block;
  flex: none;
}
.tag-ok {
  padding: 2px 10px;
  border-radius: 12px;
  background: color-mix(in srgb, #22c55e 12%, transparent);
  color: #16a34a;
  font-size: 12px;
}
.speed {
  color: var(--el-color-primary);
  font-size: 12px;
}

.screen-panel .screen-head {
  flex-wrap: wrap;
  row-gap: 8px;
}
.screen-head .head-hint {
  margin-left: 0;
}
.screen-acts {
  margin-left: auto;
  display: flex;
  gap: 8px;
  flex: none;
}
.screen-tip {
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--el-color-warning);
  border-radius: 6px;
  padding: 8px 12px;
  margin-bottom: 10px;
}
.screen-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 150px;
  padding: 18px;
  border: 1px dashed var(--card-border);
  border-radius: 10px;
  color: var(--el-text-color-placeholder);
  text-align: center;
}
.screen-empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.screen-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.screen-stage.dual {
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
}
.screen-tile {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  background: #0b0d12;
  border: 1px solid var(--card-border);
}
.screen-tile.self {
  border-color: color-mix(in srgb, var(--el-color-primary) 45%, var(--card-border));
}
.screen-video {
  display: block;
  width: 100%;
  max-height: 62vh;
  aspect-ratio: 16 / 9;
  object-fit: contain;
  background: #0b0d12;
  cursor: pointer;
}
.screen-tile.self .screen-video {
  cursor: default;
}
.screen-tag {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 20px);
  padding: 3px 9px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.58);
  color: #fff;
  font-size: 12px;
  line-height: 1.4;
  pointer-events: none;
}
.screen-live {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
  flex: none;
}
.screen-audio {
  padding: 0 5px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.2);
}
.screen-toolbar {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.screen-mask {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.35);
}

.transfer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
  margin-bottom: 14px;
}
.panel.drop {
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}
.panel.drop.over {
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color));
}
.drop-area {
  min-height: 220px;
  border: 1px dashed var(--el-color-primary);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--el-color-primary);
  padding: 20px;
}
.drop-area.quiet {
  border-style: dashed;
  color: var(--el-text-color-placeholder);
}
.drop-main {
  font-size: 14px;
  font-weight: 600;
}
.drop-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.queue {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.row-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.q-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
}
.q-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.q-sub {
  flex: none;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.text-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
/* 原生 textarea:16px 避免 iOS 聚焦放大;显式允许选中/长按菜单,并禁用 Android 双击缩放干扰 */
.text-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  min-height: 40px;
  max-height: 140px;
  padding: 9px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
  font-family: inherit;
  font-size: 16px;
  line-height: 1.5;
  resize: none;
  outline: none;
  overflow-y: auto;
  -webkit-appearance: none;
  appearance: none;
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
  touch-action: manipulation;
}
.text-input::placeholder {
  color: var(--el-text-color-placeholder);
}
.text-input:focus {
  border-color: var(--el-color-primary);
}
.text-acts {
  display: flex;
  gap: 8px;
  flex: none;
}
.text-hint {
  margin-top: 8px;
}
@media (max-width: 560px) {
  .text-row {
    flex-direction: column;
    align-items: stretch;
  }
  .text-acts {
    justify-content: flex-end;
  }
}
.text-item {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: center;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-size: 13px;
}
.t-body {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-row {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.room-code-input {
  width: 170px;
}
.room-code-input :deep(input) {
  font-size: 22px;
  letter-spacing: 8px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.btn-row {
  display: flex;
  gap: 10px;
}
.top-gap {
  margin-top: 12px;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.status-row {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.status-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.debug-note {
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}
.error-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--el-color-danger-light-7, #fde2e2);
  border-radius: 8px;
  font-size: 13px;
  color: var(--el-color-danger);
}
</style>
