import { create } from 'zustand'
import { getAuth, getDeviceId } from '../api/auth'
import {
  freeAudioUrl,
  heartbeatListeningSession,
  releaseListeningSession,
  startListeningSession,
} from '../api/gcores'
import { request } from '../api/client'
import { SKIP_SECONDS } from '../lib/format'

export interface Track {
  radioId: string
  title: string
  cover: string
  duration: number
  mediaType: string
  /** 同一 media 的音频文件名，免费节目直接拼 CDN 地址 */
  audioFile?: string | null
  /** hls = 机核 FM 的 m3u8 分片流，需要用 hls.js 播放 */
  playback?: 'file' | 'hls'
  /** 发布时间（epoch 毫秒）。机核 FM 用它当「开播时刻」做墙钟伪直播 */
  publishedAt?: number
  djs?: string[]
  category?: string
  /** 时间轴挂在 media 上 */
  mediaId?: string | null
  likes?: number
  comments?: number
}

export type RepeatMode = 'off' | 'all' | 'one'

// ---------- 机核 FM 伪直播 ----------
// FM 不是真直播，是「超长 HLS VOD + 墙钟偏移」：把发布时间当开播时刻，
// 用当前墙钟时间减去它、对总时长取模，得到「此刻该播到哪」。
// 对齐官网 gc-Main 的 ei:({duration,nowMs,startedAtMs}) => (nowMs-startedAtMs)/1e3 % seconds。

/** playback==='hls' 与接口的 is-fm 一一对应（见 api/gcores.ts toRadioItem） */
export function isFmTrack(track: Track | null | undefined): boolean {
  return Boolean(track && track.playback === 'hls')
}

/** FM 此刻的直播位置（秒）。缺发布时间 / 时长时退回 0（从头播）。 */
export function fmLivePosition(track: Track): number {
  if (!isFmTrack(track)) return 0
  const startedAt = track.publishedAt ?? 0
  const dur = track.duration
  if (!startedAt || !Number.isFinite(dur) || dur <= 0) return 0
  const elapsed = (Date.now() - startedAt) / 1000
  if (elapsed < 0) return 0 // 还没开播
  return elapsed % dur
}

// ---------- 本机点赞（接口没有点赞写入，先只存本地） ----------
const LIKES_KEY = 'gcores.likes.v1'
function readLikes(): Record<string, true> {
  try {
    return JSON.parse(localStorage.getItem(LIKES_KEY) || '{}') as Record<string, true>
  } catch {
    return {}
  }
}
function writeLikes(v: Record<string, true>) {
  try {
    localStorage.setItem(LIKES_KEY, JSON.stringify(v))
  } catch {
    /* 隐私模式忽略 */
  }
}

// ---------- 上次播放的记忆（刷新/重开页面后接着放） ----------
const LAST_KEY = 'gcores.last-player.v1'
/** 一个进度：节目 + 秒数 */
interface LastPlay {
  track: Track
  position: number
}
/** 唯一进度快照：只有音频归属匹配时才会被 captureProgress 更新 */
let lastSnapshot: LastPlay | null = null
/** 当前 <audio> 里实际挂载的是哪一期节目；null = 没有可信的音频归属 */
let activeAudioRadioId: string | null = null
/** 每次切歌/停止递增，过期的异步加载结果据此丢弃 */
let transitionSeq = 0
/** 恢复后尚未加载音频的起始位置；加载成功后清空 */
let pendingStartPosition: number | null = null
/** 等待 loadedmetadata / 设置起始位置期间屏蔽进度捕获 */
let positioningAudio = false
let restoreTimer: number | null = null
let restoreScheduled = false

function captureProgress() {
  if (positioningAudio) return
  const cur = usePlayer.getState().current
  if (!cur || activeAudioRadioId !== cur.radioId) return
  const el = audio
  if (!el || el.error) return
  const t = el.currentTime
  if (!Number.isFinite(t) || t < 0) return
  lastSnapshot = { track: cur, position: t }
}

function persistNow() {
  if (!lastSnapshot) return
  try {
    const data: LastPlay = { track: lastSnapshot.track, position: Math.round(lastSnapshot.position) }
    localStorage.setItem(LAST_KEY, JSON.stringify(data))
  } catch {
    /* 隐私模式 / 配额满，忽略 */
  }
}

function readLast(): LastPlay | null {
  try {
    const raw = localStorage.getItem(LAST_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<LastPlay> | null
    const track = data?.track
    if (!track || typeof track !== 'object') return null
    if (typeof track.radioId !== 'string' || !track.radioId) return null
    if (typeof track.mediaType !== 'string' || !track.mediaType) return null
    const pos = data?.position
    if (typeof pos !== 'number' || !Number.isFinite(pos) || pos < 0) return null
    let position = pos
    if (typeof track.duration === 'number' && Number.isFinite(track.duration) && track.duration > 0) {
      position = Math.min(position, track.duration)
    }
    return { track, position }
  } catch {
    return null
  }
}

/** 起始位置规则：非法值按 0；限制在 [0, duration)；距结尾不足 3 秒归一为 0 */
function normalizeStartPosition(requested: number, track: Track): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) return 0
  const dur = track.duration
  if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
    if (requested >= dur - 3) return 0
    return Math.min(requested, dur)
  }
  return requested
}

function waitForMetadata(el: HTMLAudioElement, seq: number): Promise<void> {
  if (el.readyState >= 1) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      el.removeEventListener('loadedmetadata', onReady)
      el.removeEventListener('error', onError)
      el.removeEventListener('abort', onAbort)
    }
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      if (seq !== transitionSeq) {
        resolve()
        return
      }
      reject(new Error('音频加载失败'))
    }
    const onAbort = () => {
      // 替换 src 时旧加载会派发 abort；当前请求继续等新源的 loadedmetadata / error
      if (seq === transitionSeq) return
      cleanup()
      reject(new DOMException('aborted', 'AbortError'))
    }
    el.addEventListener('loadedmetadata', onReady)
    el.addEventListener('error', onError)
    el.addEventListener('abort', onAbort)
  })
}

/**
 * 等元数据就绪后把 <audio> 放到起始位置，并把归一后的值同步回 Zustand / 快照 / 存储。
 * 返回实际生效的位置；请求已过期时返回 null。
 */
async function seekToStart(
  el: HTMLAudioElement,
  requested: number,
  track: Track,
  seq: number,
): Promise<number | null> {
  positioningAudio = true
  try {
    let target = normalizeStartPosition(requested, track)
    const commit = () => {
      pendingStartPosition = target
      lastSnapshot = { track, position: target }
      usePlayer.setState({ position: target })
      persistNow()
    }
    if (target !== requested) commit()
    while (el.readyState < 1) {
      if (seq !== transitionSeq) return null
      await waitForMetadata(el, seq)
      if (seq !== transitionSeq) return null
    }
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : track.duration
    if (target > 0 && typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
      if (target >= dur - 3) {
        target = 0
        commit()
      } else if (target >= dur) {
        target = Math.max(0, dur - 0.1)
        commit()
      }
    }
    if (target > 0) el.currentTime = target
    else if (el.currentTime !== 0) el.currentTime = 0
    const actual = Number.isFinite(el.currentTime) && el.currentTime >= 0 ? el.currentTime : target
    pendingStartPosition = actual
    lastSnapshot = { track, position: actual }
    usePlayer.setState({ position: actual })
    persistNow()
    return actual
  } finally {
    if (seq === transitionSeq) positioningAudio = false
  }
}

/**
 * 恢复上次的节目与进度，但**不自动播放**（浏览器禁止无手势播放）。
 * 只恢复 UI 状态与待播放起点；音频在用户首次点播放时才加载。
 */
function restoreLast() {
  if (usePlayer.getState().current) return
  const last = readLast()
  if (!last) return
  const track = last.track
  const fm = isFmTrack(track)
  const start = fm ? fmLivePosition(track) : normalizeStartPosition(last.position, track)
  activeAudioRadioId = null
  lastSnapshot = { track, position: fm ? 0 : start }
  pendingStartPosition = fm ? null : start
  usePlayer.setState({
    current: track,
    position: start,
    duration: track.duration,
    playing: false,
    loading: false,
    error: null,
  })
  if (!fm && start !== last.position) persistNow()
  setMediaSession(track)
}

/** 进度每 5 秒落盘一次，别在 timeupdate 里逐帧写 localStorage */
let persistTimer: number | null = null
function schedulePersist() {
  if (persistTimer !== null) return
  persistTimer = window.setTimeout(() => {
    persistTimer = null
    persistNow()
  }, 5000)
}

/** 恢复只尝试一次，且要晚于路由与登录态初始化 */
export function restoreLastSession() {
  if (restoreScheduled || restoreTimer !== null) return
  restoreScheduled = true
  restoreTimer = window.setTimeout(() => {
    restoreTimer = null
    restoreLast()
  }, 300)
}

interface PlayerState {
  queue: Track[]
  index: number
  current: Track | null
  playing: boolean
  position: number
  duration: number
  loading: boolean
  error: string | null
  rate: number
  volume: number
  repeat: RepeatMode
  expanded: boolean
  sessionId: string | null
  tracked: boolean
  /**
   * 用户自己攒的「播放队列」（首页卡片 + / 队列页），和正在播的来源列表分开存。
   * null = 当前没有自定义队列，next/prev 仍然走来源列表。
   */
  customQueue: Track[] | null
  /** 接上自定义队列并从第一首开始播；之后 next/prev 都在这条队列里走 */
  playCustomQueue: (tracks: Track[]) => void
  setQueue: (tracks: Track[], startIndex?: number) => void
  playTrack: (track: Track, queue?: Track[], startPosition?: number) => Promise<boolean>
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (sec: number) => void
  skip: (delta: number) => void
  setRate: (rate: number) => void
  /** 倍速循环：0.75 → 1 → 1.25 → 1.5 → 2 → 0.75 */
  cycleRate: () => void
  /** 本地收藏（机核接口没有点赞写入，这里只在本机记忆） */
  likes: Record<string, true>
  liked: (radioId: string) => boolean
  toggleLike: (radioId: string) => void
  setVolume: (v: number) => void
  cycleRepeat: () => void
  setExpanded: (v: boolean) => void
  stop: () => void
}

// 单例 audio 元素：页面切换时播放不中断
let audio: HTMLAudioElement | null = null
let heartbeatTimer: number | null = null
/** 机核 FM 走 HLS：Chrome 内核需要 hls.js，Safari 原生支持 m3u8 */
let hls: { destroy: () => void; attachMedia: (el: HTMLMediaElement) => void; loadSource: (url: string) => void } | null =
  null
let releaseSession = { id: null as string | null, tracked: false }

function getAudio(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio()
    audio.preload = 'auto'
    audio.crossOrigin = null
    // 必须挂到 DOM：游离的 Audio 在部分浏览器里会被回收或无法参与播放策略
    audio.id = 'gcores-audio'
    audio.setAttribute('playsinline', '')
    audio.style.display = 'none'
    document.body.appendChild(audio)
  }
  // 每次取用时确保仍在 DOM 里：SPA 里路由切换 / 热更新可能把它摘掉
  if (!audio.isConnected) document.body.appendChild(audio)
  return audio
}

/** 把浏览器的原始报错翻译成用户能看懂的话 */
function humanizeError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : ''
  const raw = err instanceof Error ? err.message : String(err ?? '')
  if (name === 'NotAllowedError') return '浏览器拦截了自动播放，请再点一次播放'
  if (name === 'NotSupportedError' || /no supported source/i.test(raw)) {
    return '这期节目的音频源已失效（可能是第三方播客下架了）'
  }
  if (name === 'AbortError') return '播放被中断，请重试'
  if (/Failed to fetch|NetworkError/i.test(raw)) return '网络错误，请检查连接后重试'
  return raw || '播放失败'
}

function destroyHls() {
  if (hls) {
    try {
      hls.destroy()
    } catch {
      /* ignore */
    }
    hls = null
  }
}

/** 挂载 HLS 流。hls.js 体积不小，所以按需动态加载，不进首屏包。
 *  startPosition：FM 伪直播的起播位置（秒），让 hls.js 直接从对应分片开始拉。 */
async function attachHls(
  el: HTMLAudioElement,
  url: string,
  startPosition: number,
  seq: number,
): Promise<boolean> {
  if (seq !== transitionSeq) return false
  // Safari / iOS 原生支持 m3u8，交给浏览器自己处理；起播位置在元数据就绪后补一次 seek
  if (el.canPlayType('application/vnd.apple.mpegurl')) {
    destroyHls()
    el.src = url
    if (startPosition > 0) {
      const seekOnce = () => {
        el.currentTime = startPosition
      }
      if (el.readyState >= 1) seekOnce()
      else el.addEventListener('loadedmetadata', seekOnce, { once: true })
    }
    return true
  }
  const { default: Hls } = await import('hls.js')
  if (seq !== transitionSeq) return false
  if (!Hls.isSupported()) throw new Error('当前浏览器不支持 HLS 播放')
  destroyHls()
  const instance = new Hls({ enableWorker: true, lowLatencyMode: false, startPosition })
  instance.loadSource(url)
  instance.attachMedia(el)
  hls = instance as unknown as typeof hls
  return true
}

interface AudioLoadResult {
  sessionId: string | null
  tracked: boolean
}

/** 把某期节目挂到 audio 元素上（不播放）。过期请求返回 null 并释放自己新建的资源。 */
async function loadAudio(
  track: Track,
  rate: number,
  volume: number,
  seq: number,
): Promise<AudioLoadResult | null> {
  let session: { id: string | null; tracked: boolean; trackedRaw: boolean; interval: number } | null = null
  try {
    let url: string
    if (track.mediaType === 'protected_audio') {
      if (!getAuth()) throw new Error('这期节目需要登录机核账号')
      const res = await startListeningSession(track.radioId, getDeviceId())
      const id = res.sessionId ?? null
      const tracked = res.tracked && Boolean(res.sessionId)
      if (seq !== transitionSeq) {
        releaseSessionAsync(id, tracked)
        return null
      }
      session = { id, tracked, trackedRaw: res.tracked, interval: res.heartbeatInterval }
      url = res.url
    } else {
      url = await resolveFreeUrl(track)
      if (seq !== transitionSeq) return null
    }
    if (seq !== transitionSeq) {
      if (session) releaseSessionAsync(session.id, session.tracked)
      return null
    }
    const el = getAudio()
    if (track.playback === 'hls') {
      const attached = await attachHls(el, url, fmLivePosition(track), seq)
      if (!attached) {
        if (session) releaseSessionAsync(session.id, session.tracked)
        return null
      }
    } else {
      destroyHls()
      el.src = url
    }
    if (seq !== transitionSeq) {
      if (session) releaseSessionAsync(session.id, session.tracked)
      return null
    }
    if (session) {
      releaseSession = { id: session.id, tracked: session.tracked }
      if (session.id && session.tracked) startHeartbeat(session.id, session.interval)
    } else {
      releaseSession = { id: null, tracked: false }
    }
    activeAudioRadioId = track.radioId
    // FM 是墙钟伪直播：倍速一旦不为 1 就会和「此刻该播到哪」脱节，锁死 1（对齐官网）
    el.playbackRate = isFmTrack(track) ? 1 : rate
    el.volume = volume
    return { sessionId: session?.id ?? null, tracked: session?.trackedRaw ?? false }
  } catch (err) {
    if (session) releaseSessionAsync(session.id, session.tracked)
    throw err
  }
}

function clearHeartbeat() {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function releaseSessionAsync(id: string | null, tracked: boolean) {
  if (!id || !tracked) return
  void releaseListeningSession(id).catch(() => {
    /* 释放失败不影响本地播放 */
  })
}

function releaseCurrentSession() {
  clearHeartbeat()
  const { id, tracked } = releaseSession
  releaseSession = { id: null, tracked: false }
  releaseSessionAsync(id, tracked)
}

function startHeartbeat(sessionId: string, intervalSec: number) {
  clearHeartbeat()
  heartbeatTimer = window.setInterval(async () => {
    try {
      const res = await heartbeatListeningSession(sessionId)
      if (releaseSession.id !== sessionId) return
      if (!res.tracked) {
        // 会话失效：停止并提示
        clearHeartbeat()
        usePlayer.setState({ playing: false, error: '会员收听会话已失效，请重新播放' })
        getAudio().pause()
      }
    } catch {
      /* 网络抖动时忽略，下个周期重试 */
    }
  }, intervalSec * 1000)
}

/** 免费节目需要先查 media.audio，详情接口里已带上，这里兜底查一次 */
async function resolveFreeUrl(track: Track): Promise<string> {
  if (track.audioFile) return freeAudioUrl(track.audioFile)
  // 机核 FM 的 media.audio 直接是 .m3u8 绝对地址（playback-type: hls），不能拼 alioss 前缀
  if (track.playback === 'hls') {
    const doc = await request<{
      data: { relationships?: Record<string, { data?: { id: string } | { id: string }[] | null }> }
    }>(`/radios/${track.radioId}`, { params: { include: 'media' } })
    const mediaRef = doc.data.relationships?.media?.data
    const mid = Array.isArray(mediaRef) ? mediaRef[0]?.id : mediaRef?.id
    if (!mid) throw new Error('这期 FM 没有音频流')
    const res = await request<{ data: { attributes: { audio?: string } } }>(`/medias/${mid}`)
    const src = res.data.attributes.audio
    if (!src) throw new Error('这期 FM 没有音频流')
    return src
  }
  const doc = await request<{
    data: { relationships?: Record<string, { data?: { id: string } | { id: string }[] | null }> }
  }>(`/radios/${track.radioId}`, { params: { include: 'media' } })
  const mediaId = doc.data.relationships?.media?.data
  const id = Array.isArray(mediaId) ? mediaId[0]?.id : mediaId?.id
  if (!id) throw new Error('这期节目没有音频')
  const res = await request<{ data: { attributes: { audio?: string } } }>(`/medias/${id}`)
  const file = res.data.attributes.audio
  if (!file) throw new Error('这期节目没有音频')
  return freeAudioUrl(file)
}

function setMediaSession(track: Track) {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.djs?.join(' · ') ?? '机核 GCORES',
      album: track.category ?? '机核播客',
      artwork: [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }],
    })
  } catch {
    /* 部分浏览器不支持 MediaMetadata */
  }
  // FM 伪直播不允许快进快退（对齐官网 canSeek:false）：把外部控制栏的 seek 键摘掉；
  // 普通节目则注册 ±SKIP_SECONDS。按曲目切换，避免上一首的 handler 残留。
  try {
    if (isFmTrack(track)) {
      navigator.mediaSession.setActionHandler('seekbackward', null)
      navigator.mediaSession.setActionHandler('seekforward', null)
    } else {
      navigator.mediaSession.setActionHandler('seekbackward', () => usePlayer.getState().skip(-SKIP_SECONDS))
      navigator.mediaSession.setActionHandler('seekforward', () => usePlayer.getState().skip(SKIP_SECONDS))
    }
  } catch {
    /* 部分浏览器不支持这两个 action */
  }
}

/** 把播放状态同步给系统媒体控制（车机外部控制栏 / 锁屏 / 通知栏）。
 *  必须跟着音频元素的真实状态走：规范规定页面一旦声明 playing，浏览器就不再
 *  从元素推断状态——只在开播时写一次的话，外部控制栏会永远停在「播放中」。 */
function syncPlaybackState() {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.playbackState = getAudio().paused ? 'paused' : 'playing'
}

function bindMediaSessionActions() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  ms.setActionHandler('play', () => void usePlayer.getState().toggle())
  ms.setActionHandler('pause', () => void usePlayer.getState().toggle())
  // seekbackward / seekforward 按曲目在 setMediaSession 里注册（FM 摘掉、普通节目 ±SKIP_SECONDS）
  ms.setActionHandler('previoustrack', () => usePlayer.getState().prev())
  ms.setActionHandler('nexttrack', () => usePlayer.getState().next())
}

let bound = false

export const usePlayer = create<PlayerState>((set, get) => {
  if (!bound) {
    bound = true
    const el = getAudio()
    el.addEventListener('timeupdate', () => {
      const cur = get().current
      if (!cur || activeAudioRadioId !== cur.radioId || positioningAudio || el.error) return
      const t = el.currentTime
      if (!Number.isFinite(t) || t < 0) return
      set({ position: t })
      lastSnapshot = { track: cur, position: t }
      schedulePersist()
    })
    el.addEventListener('durationchange', () => {
      const cur = get().current
      if (cur && activeAudioRadioId === cur.radioId && Number.isFinite(el.duration)) set({ duration: el.duration })
    })
    el.addEventListener('play', () => {
      const cur = get().current
      if (!cur || activeAudioRadioId !== cur.radioId) return
      set({ playing: true })
      syncPlaybackState()
    })
    el.addEventListener('pause', () => {
      const cur = get().current
      if (cur && activeAudioRadioId === cur.radioId) {
        set({ playing: false })
        syncPlaybackState()
      }
      captureProgress()
      persistNow()
    })
    el.addEventListener('waiting', () => {
      const cur = get().current
      if (cur && activeAudioRadioId === cur.radioId) set({ loading: true })
    })
    el.addEventListener('playing', () => {
      const cur = get().current
      if (cur && activeAudioRadioId === cur.radioId) set({ loading: false })
    })
    el.addEventListener('seeked', () => {
      captureProgress()
      persistNow()
    })
    el.addEventListener('ended', () => {
      const cur = get().current
      if (!cur || activeAudioRadioId !== cur.radioId) return
      // FM 是无限循环的伪直播：播到结尾就按墙钟重新加入，而不是切下一首
      if (isFmTrack(cur)) {
        el.currentTime = fmLivePosition(cur)
        void el.play()
        return
      }
      const { repeat } = get()
      if (repeat === 'one') {
        el.currentTime = 0
        void el.play()
        return
      }
      get().next()
    })
    el.addEventListener('error', () => {
      const cur = get().current
      if (!cur || activeAudioRadioId !== cur.radioId) return
      // 保留最后可信进度，下一次点播放重新加载时从该位置继续，而不是回退到 0
      const pos = lastSnapshot && lastSnapshot.track.radioId === cur.radioId ? lastSnapshot.position : get().position
      if (Number.isFinite(pos) && pos >= 0) pendingStartPosition = pos
      persistNow()
      activeAudioRadioId = null
      set({ error: '音频加载失败', loading: false, playing: false })
    })
    bindMediaSessionActions()
  }

  return {
    queue: [],
    index: -1,
    current: null,
    playing: false,
    position: 0,
    duration: 0,
    loading: false,
    error: null,
    rate: 1,
    volume: 1,
    repeat: 'off',
    expanded: false,
    sessionId: null,
    tracked: false,
    customQueue: null,

    playCustomQueue(tracks) {
      if (!tracks.length) return
      set({ customQueue: tracks })
      void get().playTrack(tracks[0], tracks)
    },

    setQueue(tracks, startIndex) {
      set({ queue: tracks, index: startIndex ?? get().index })
    },

    async playTrack(track, nextQueue, startPosition = 0) {
      const seq = ++transitionSeq
      // 先保存旧曲目的真实进度，再拆掉旧音频
      captureProgress()
      persistNow()
      pendingStartPosition = null
      positioningAudio = false
      activeAudioRadioId = null
      const el = getAudio()
      el.pause()
      clearHeartbeat()
      destroyHls()
      releaseCurrentSession()

      const queue = nextQueue ?? get().queue
      const idx = queue.findIndex((t) => t.radioId === track.radioId)
      const fm = isFmTrack(track)
      const start = fm ? 0 : normalizeStartPosition(startPosition, track)
      pendingStartPosition = start

      set({
        queue,
        index: idx >= 0 ? idx : 0,
        current: track,
        loading: true,
        error: null,
        playing: false,
        position: fm ? fmLivePosition(track) : start,
        duration: track.duration,
      })

      try {
        const loaded = await loadAudio(track, get().rate, get().volume, seq)
        if (!loaded || seq !== transitionSeq) return false
        set({ sessionId: loaded.sessionId, tracked: loaded.tracked })
        // 新音频已成功挂载，才原子替换快照，避免加载中刷新写入「新曲目 + 旧进度」
        lastSnapshot = { track, position: start }
        persistNow()
        if (seq !== transitionSeq) return false
        if (!fm) {
          const positioned = await seekToStart(el, start, track, seq)
          if (positioned === null || seq !== transitionSeq) return false
        }
        if (seq !== transitionSeq) return false
        await el.play()
        if (seq !== transitionSeq) return false
        setMediaSession(track)
        syncPlaybackState()
        pendingStartPosition = null
        const actual = Number.isFinite(el.currentTime) && el.currentTime >= 0 ? el.currentTime : 0
        lastSnapshot = { track, position: actual }
        set({ loading: false, playing: !el.paused, position: actual })
        persistNow()
        return true
      } catch (err) {
        if (seq !== transitionSeq) return false
        set({ error: humanizeError(err), loading: false, playing: false })
        return false
      }
    },

    toggle() {
      const cur = get().current
      if (!cur) return
      if (activeAudioRadioId !== cur.radioId) {
        void get().playTrack(cur, get().queue, pendingStartPosition ?? 0)
        return
      }
      const el = getAudio()
      if (el.paused) {
        // FM 暂停后再播＝重新加入直播：按墙钟重算位置，而不是从暂停处继续（对齐官网）
        if (isFmTrack(cur)) el.currentTime = fmLivePosition(cur)
        void el.play()
      } else el.pause()
    },

    next() {
      const cur = get().current
      // FM 是连续直播流，没有「下一首」：重新加入直播即可
      if (cur && isFmTrack(cur)) {
        const el = getAudio()
        el.currentTime = fmLivePosition(cur)
        if (el.paused) void el.play()
        return
      }
      const custom = get().customQueue
      if (custom && custom.length > (get().queue === custom ? 0 : 0)) {
        const cur = get().current
        const at = cur ? custom.findIndex((t) => t.radioId === cur.radioId) : -1
        const target = custom[at + 1] ?? (get().repeat === 'off' ? null : custom[0])
        if (!target) {
          set({ playing: false })
          return
        }
        set({ queue: custom, index: custom.indexOf(target) })
        void get().playTrack(target, custom)
        return
      }
      const { queue, index, repeat } = get()
      if (!queue.length) return
      let nextIndex = index + 1
      if (nextIndex >= queue.length) {
        if (repeat === 'off') {
          set({ playing: false })
          return
        }
        nextIndex = 0
      }
      void get().playTrack(queue[nextIndex], queue)
    },

    prev() {
      const { queue, index } = get()
      const el = getAudio()
      const cur = get().current
      // FM 是连续直播流，没有「上一首」：重新加入直播即可
      if (cur && isFmTrack(cur)) {
        el.currentTime = fmLivePosition(cur)
        if (el.paused) void el.play()
        return
      }
      // 超过 3 秒先回到开头，符合常见播客习惯
      if (el.currentTime > 3) {
        el.currentTime = 0
        return
      }
      if (!queue.length) return
      const prevIndex = index <= 0 ? queue.length - 1 : index - 1
      void get().playTrack(queue[prevIndex], queue)
    },

    seek(sec) {
      // FM 伪直播禁止拖动（对齐官网 canSeek:false）
      if (isFmTrack(get().current)) return
      const el = getAudio()
      if (!Number.isFinite(el.duration)) return
      el.currentTime = Math.min(Math.max(sec, 0), el.duration)
      set({ position: el.currentTime })
      captureProgress()
      persistNow()
    },

    skip(delta) {
      if (isFmTrack(get().current)) return
      const el = getAudio()
      get().seek(el.currentTime + delta)
    },

    setRate(rate) {
      // FM 锁 1 倍速，防止和墙钟脱节
      if (isFmTrack(get().current)) return
      getAudio().playbackRate = rate
      set({ rate })
    },

    cycleRate() {
      if (isFmTrack(get().current)) return
      const order = [0.75, 1, 1.25, 1.5, 2]
      const next = order[(order.indexOf(get().rate) + 1) % order.length] ?? 1
      getAudio().playbackRate = next
      set({ rate: next })
    },

    likes: readLikes(),

    liked(radioId) {
      return Boolean(get().likes[radioId])
    },

    toggleLike(radioId) {
      const likes = { ...get().likes }
      if (likes[radioId]) delete likes[radioId]
      else likes[radioId] = true
      set({ likes })
      writeLikes(likes)
    },

    setVolume(v) {
      getAudio().volume = v
      set({ volume: v })
    },

    cycleRepeat() {
      const order: RepeatMode[] = ['off', 'all', 'one']
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] })
    },

    setExpanded(expanded) {
      set({ expanded })
    },

    stop() {
      transitionSeq++
      if (persistTimer !== null) {
        window.clearTimeout(persistTimer)
        persistTimer = null
      }
      pendingStartPosition = null
      activeAudioRadioId = null
      positioningAudio = false
      lastSnapshot = null
      try {
        localStorage.removeItem(LAST_KEY)
      } catch {
        /* ignore */
      }
      destroyHls()
      const el = getAudio()
      el.pause()
      el.removeAttribute('src')
      releaseCurrentSession()
      set({ playing: false, current: null, loading: false, error: null, position: 0, sessionId: null, tracked: false })
    },
  }
})

/** 页面卸载前尽量归还收听会话时长 */
window.addEventListener('pagehide', () => {
  captureProgress()
  persistNow()
  clearHeartbeat()
  const { id, tracked } = releaseSession
  releaseSession = { id: null, tracked: false }
  if (id && tracked) {
    void releaseListeningSession(id).catch(() => {})
  }
})

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return
  activeAudioRadioId = null
  positioningAudio = false
  const state = usePlayer.getState()
  if (!state.current) return
  const pos =
    lastSnapshot && lastSnapshot.track.radioId === state.current.radioId ? lastSnapshot.position : state.position
  if (Number.isFinite(pos) && pos >= 0) pendingStartPosition = pos
})

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return
  captureProgress()
  persistNow()
})

document.addEventListener('freeze', () => {
  captureProgress()
  persistNow()
})