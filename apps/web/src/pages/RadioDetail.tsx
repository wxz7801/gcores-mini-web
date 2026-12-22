import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getAuth, subscribeAuth } from '../api/auth'
import {
  fetchRadioDetail,
  fetchComments,
  fetchSimilarRadios,
  fetchBookmarks,
  createBookmark,
  deleteBookmark,
  type Timeline,
  type RadioDetail,
} from '../api/gcores'
import { CoverImage } from '../components/CoverImage'
import { PageHeader } from '../components/AppShell'
import { Button, IconButton } from '../components/Button'
import { Icon } from '../components/Icon'
import { coverUrl, formatTime, relativeDate, cn } from '../lib/format'
import { useTimelines } from '../hooks/useTimelines'
import { useWideLandscape } from '../hooks/useLayout'
import { usePlayer } from '../store/player'
import { toTrack } from '../components/RadioRow'

type Tab = 'timeline' | 'intro' | 'comments'

/** 评论一次拉多少条。接口上限 100（page[size] 超过就 400）；一次 30 条，不够再点「加载更多」 */
const COMMENT_PAGE_SIZE = 30

export function RadioDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const nav = useNavigate()
  const wide = useWideLandscape()
  const [tabState, setTab] = useState<Tab>('intro')
  const tab = tabState

  const q = useQuery({
    queryKey: ['radio', id],
    queryFn: () => fetchRadioDetail(id),
    enabled: Boolean(id),
    staleTime: 5 * 60 * 1000,
  })

  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const playTrack = usePlayer((s) => s.playTrack)
  const toggle = usePlayer((s) => s.toggle)
  const seek = usePlayer((s) => s.seek)

  const detail = q.data
  const isCurrent = current?.radioId === detail?.id
  // FM 是按墙钟循环的伪直播连续流，没有「按章节跳转」的意义，详情页不显示时间轴
  const isFm = Boolean(detail?.isFm)

  // 从别的节目（停在时间轴页签）切到 FM 时，把页签拉回简介，避免渲染出时间轴
  useEffect(() => {
    if (isFm && tabState === 'timeline') setTab('intro')
  }, [isFm, tabState])


  // 时间轴单独按 mediaId 取：详情接口的 include 不稳定，media 路由最可靠
  const tl = useTimelines(detail?.id)
  const timelines: Timeline[] = tl.data?.length ? tl.data : (detail?.timelines ?? [])
  // 一旦拿到章节就默认落在「时间轴」页签（机核自制节目基本都有）
  const [autoTabbed, setAutoTabbed] = useState(false)
  useEffect(() => {
    if (autoTabbed || !timelines.length || isFm) return
    setAutoTabbed(true)
    setTab('timeline')
  }, [autoTabbed, timelines.length, isFm])

  // 收藏状态：从「我的收藏」里找这一期（收藏接口没有按资源查询的入口）
  const qc = useQueryClient()
  const [loggedIn, setLoggedIn] = useState(Boolean(getAuth()))
  useEffect(() => subscribeAuth((a) => setLoggedIn(Boolean(a))), [])
  const bookmarks = useQuery({
    queryKey: ['bookmarks', 'radios', 60],
    queryFn: () => fetchBookmarks({ limit: 60 }),
    enabled: loggedIn,
    staleTime: 60 * 1000,
  })
  const myBookmark = bookmarks.data?.entries.find((b) => b.targetId === id)
  const toggleBookmark = useMutation({
    mutationFn: async () => {
      if (myBookmark) await deleteBookmark(myBookmark.bookmarkId)
      else await createBookmark(id)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bookmarks'] }),
  })

  const onPlay = () => {
    if (!detail) return
    if (isCurrent) {
      toggle()
      return
    }
    void playTrack(toTrackFromDetail(detail))
  }

  return (
    // 整页定高、不滚：头部 / 节目信息 / 页签固定，只有页签下面那块内容自己滚。
    // page-fill 让外层 main 关掉自身滚动（见 index.css），否则会出现「外层 + 时间轴」两层滚动。
    <div className="page-fill flex h-full min-h-0 flex-col">
      <PageHeader sticky={false} className="shrink-0">
        <div className="flex items-center gap-2 px-2 py-2">
          <IconButton label="返回" onClick={() => nav(-1)}>
            <Icon name="arrow_back" size={24} />
          </IconButton>
          <div className="min-w-0 flex-1 text-center text-[15px] font-medium text-on-surface-variant">
            <span className="block truncate">节目详情</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!loggedIn) {
                nav('/login')
                return
              }
              toggleBookmark.mutate()
            }}
            disabled={toggleBookmark.isPending}
            aria-label={myBookmark ? '取消收藏' : '收藏'}
            aria-pressed={Boolean(myBookmark)}
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              myBookmark
                ? 'text-primary hover:bg-primary/[0.08] active:bg-primary/[0.1]'
                : 'text-on-surface hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
            )}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill={myBookmark ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M6 4h12a1 1 0 011 1v15l-7-4.5L5 20V5a1 1 0 011-1z" />
            </svg>
          </button>
        </div>
      </PageHeader>

      {q.isLoading && <SkeletonDetail />}
      {q.error && (
        <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center">
          <div className="text-[15px] text-on-surface-variant">加载失败，请稍后重试</div>
          <Button variant="outlined" className="mt-4" onClick={() => void q.refetch()}>
            重试
          </Button>
        </div>
      )}

      {detail && (
        <>
          {/* 头图区：横屏时左侧舞台已承担大封面，右侧只放信息与主操作；竖屏保留一张封面 */}
          <div className={cn('shrink-0', wide ? 'px-8 pt-8 pb-2' : 'px-4 pt-3')}>
            <div className={cn('mx-auto w-full', wide ? 'max-w-[1080px]' : 'max-w-[760px]')}>
              <div className="flex gap-3">
                {!wide && (
                  <CoverImage
                    src={coverUrl(detail.cover, 400)}
                    eager
                    className="h-[112px] w-[112px] shrink-0 rounded-2xl object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h1
                    className={cn(
                      'line-clamp-3 font-semibold text-on-surface',
                      wide ? 'text-[26px] leading-tight' : 'text-[20px] leading-snug',
                    )}
                  >
                    {detail.title}
                  </h1>
                  <div
                    className={cn(
                      'flex flex-wrap items-center gap-x-2 gap-y-1 text-on-surface-variant',
                      wide ? 'mt-2 text-[14px]' : 'mt-1.5 text-[13px]',
                    )}
                  >
                    <span>{detail.djs.map((d) => d.nickname).join(' · ') || '机核'}</span>
                    <span>·</span>
                    <span>{relativeDate(detail.publishedAt)}</span>
                    <span>·</span>
                    <span>{formatTime(detail.duration)}</span>
                  </div>
                  <div className={cn('flex flex-wrap items-center gap-1.5', wide ? 'mt-3' : 'mt-2')}>
                    {detail.isRequirePrivilege && (
                      <span className="rounded-md bg-timeline-container px-1.5 py-0.5 text-[12px] leading-none font-bold text-on-timeline-container">
                        GPASS
                      </span>
                    )}
                    {detail.categories[0] && (
                      <span className="rounded-md border border-outline-variant px-1.5 py-0.5 text-[12px] leading-none text-on-surface-variant">
                        {detail.categories[0].name}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* 大播放钮：首屏主任务，拇指最易触达 */}
              <Button size="lg" className={cn('w-full text-[17px]', wide ? 'mt-6' : 'mt-4')} onClick={onPlay}>
                <Icon name={isCurrent && playing ? 'pause' : 'play_arrow'} size={24} />
                {isCurrent && playing ? '暂停' : isCurrent ? '继续播放' : '立即收听'}
              </Button>
            </div>
          </div>

          {/* Tab：时间轴 / 简介 / 评论（统一 48px 页签栏） */}
          <div className="mt-3 flex shrink-0 border-b border-outline-variant bg-surface-container-low px-2">
            {(
              [
                ...(!isFm && timelines.length ? [{ id: 'timeline' as Tab, label: '时间轴' }] : []),
                { id: 'intro' as Tab, label: '简介' },
                { id: 'comments' as Tab, label: `评论 ${detail.comments || ''}` },
              ]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  'relative flex min-h-[48px] flex-1 items-center justify-center rounded-t-xl text-[15px] font-medium transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
                  tab === t.id
                    ? 'text-primary'
                    : 'text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
                )}
              >
                {t.label.trim()}
                {tab === t.id && <span className="absolute inset-x-5 -bottom-px h-[3px] rounded-t-full bg-primary" />}
              </button>
            ))}
          </div>

          {tab === 'timeline' && !isFm && (
            <TimelineList timelines={timelines} onJump={(sec) => (isCurrent ? seek(sec) : onPlay())} />
          )}
          {tab === 'intro' && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 lg:landscape:pb-24">
              <div className={cn('mx-auto w-full', wide ? 'max-w-[1080px]' : 'max-w-[760px]')}>
                <Intro detail={detail} />
                <MoreLikeThis radioId={detail.id} />
              </div>
            </div>
          )}
          {tab === 'comments' && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 lg:landscape:pb-24">
              <div className={cn('mx-auto w-full', wide ? 'max-w-[1080px]' : 'max-w-[760px]')}>
                <Comments radioId={detail.id} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function toTrackFromDetail(d: RadioDetail) {
  return toTrack({
    id: d.id,
    title: d.title,
    desc: d.desc,
    cover: d.cover,
    thumb: '',
    duration: d.duration,
    publishedAt: d.publishedAt,
    likes: d.likes,
    comments: d.comments,
    plays: d.plays,
    isFree: d.isFree,
    isRequirePrivilege: d.isRequirePrivilege,
    playbackType: d.isFm ? 'hls' : 'file',
    isFm: d.isFm,
    isImported: false,
    isProtectedAudio: d.isProtectedAudio,
    mediaId: d.mediaId ?? null,
    audioFile: d.audioFile ?? null,
    categories: d.categories,
    djs: d.djs,
  })
}

function SkeletonDetail() {
  return (
    <div className="animate-pulse px-4 pt-2">
      <div className="flex gap-3">
        <div className="h-[104px] w-[104px] rounded-xl bg-surface-container-highest" />
        <div className="flex-1 space-y-2 pt-1">
          <div className="h-4 w-4/5 rounded bg-surface-container-highest" />
          <div className="h-4 w-3/5 rounded bg-surface-container-highest" />
          <div className="h-3 w-2/5 rounded bg-surface-container-highest" />
        </div>
      </div>
      <div className="mt-4 h-12 rounded-full bg-surface-container-highest" />
      <div className="mt-6 space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-surface-container-highest" />
        ))}
      </div>
    </div>
  )
}

/** 时间轴配图：CDN 文件键用 m_lfit 等比缩放到 480×480 内，不裁切；http/斜杠地址原样使用 */
function timelineImageUrl(asset: string): string {
  if (asset.startsWith('http') || asset.startsWith('/')) return asset
  return `https://image.gcores.com/${asset}?x-oss-process=image/resize,limit_1,m_lfit,w_480,h_480/quality,q_90`
}

function TimelineList({ timelines, onJump }: { timelines: Timeline[]; onJump: (sec: number) => void }) {
  const current = usePlayer((s) => s.current)
  const position = usePlayer((s) => s.position)
  // 列表自己滚（而不是滚整页），否则「居中」会把页面标题也顶走
  const boxRef = useRef<HTMLDivElement>(null)
  const [follow, setFollow] = useState(true)
  // 等章节卡排好版再居中：首次进页面时图片还没解码，卡片高度偏小，
  // 算出来的偏移会被夹住，后面高度一涨就停在中途，看起来就是「滚到一半卡住 / 空白」。
  // 所以等两帧 + 图片 load/decode 之后再解除。
  const [painted, setPainted] = useState(false)
  // 用户划走了、当前章节不在可视区里 → 顶出一颗「返回当前播放」
  const [awayFromCurrent, setAwayFromCurrent] = useState(false)
  // 程序滚动（自动居中 / 点按钮回去）期间不判定，避免按钮闪一下
  const programmatic = useRef(false)
  useEffect(() => {
    let done = false
    const finish = () => {
      if (!done) {
        done = true
        setPainted(true)
      }
    }
    const raf1 = window.requestAnimationFrame(() => window.requestAnimationFrame(finish))
    // 图片全部解码完（或 400ms 兜底）再算一次，最多等这么久，不卡住交互
    const imgs = Array.from(boxRef.current?.querySelectorAll('img') ?? [])
    const timer = window.setTimeout(finish, 400)
    Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined)))).then(finish)
    return () => {
      window.cancelAnimationFrame(raf1)
      window.clearTimeout(timer)
    }
  }, [])

  // 找到当前时间点对应的章节
  const activeId = useMemo(() => {
    if (!current) return null
    let active: Timeline | null = null
    for (const t of timelines) {
      if (t.at <= position) active = t
      else break
    }
    return active?.id ?? null
  }, [timelines, position, current])

  // 自动滚到正在播的那一段并垂直居中；once=false 时每次切段都跟，true 表示只居中一次
  const centerOn = (id: string | null, smooth: boolean) => {
    const box = boxRef.current
    if (!box || !id) return
    // scrollIntoView 在元素已可见时可能不滚——这里直接算相对滚动容器的偏移，确定性居中
    const el = box.querySelector<HTMLElement>(`[data-tl="${id}"]`)
    if (!el) return
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - (box.clientHeight - el.offsetHeight) / 2
    try {
      if (smooth) {
        programmatic.current = true
        window.setTimeout(() => {
          programmatic.current = false
        }, 600)
      }
      box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
    } catch {
      box.scrollTop = Math.max(0, top)
    }
    // 跟不上时兜底：内容高度变化会夹住 scrollTo，下一帧直接赋 scrollTop
    if (!smooth) {
      window.requestAnimationFrame(() => {
        const b = boxRef.current
        if (!b) return
        const e2 = b.querySelector<HTMLElement>(`[data-tl="${id}"]`)
        if (!e2) return
        b.scrollTop = Math.max(0, e2.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - (b.clientHeight - e2.offsetHeight) / 2)
      })
    }
  }

  // 进入页面 / 切到时间轴页签：直接居中，不动画（等两帧让章节卡排好版）
  useEffect(() => {
    if (!follow || !activeId || !painted) return
    centerOn(activeId, false)
    const raf = window.requestAnimationFrame(() => centerOn(activeId, false))
    const t = window.setTimeout(() => centerOn(activeId, false), 200)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, painted, activeId])

  // 图片解码完卡片会变高，居中位置随之偏移：只要用户没在手动滚，就再贴合一次当前位置
  useEffect(() => {
    const box = boxRef.current
    if (!box || !follow || !activeId) return
    let timer = 0
    const ro = new ResizeObserver(() => {
      if (programmatic.current) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const el = box.querySelector<HTMLElement>(`[data-tl="${activeId}"]`)
        if (!el) return
        const br = box.getBoundingClientRect()
        const ar = el.getBoundingClientRect()
        const visible = ar.bottom > br.top + 40 && ar.top < br.bottom - 40
        // 用户已经划走（有自己的浏览意图）就不去抢滚动位置
        if (visible) return
        const top = ar.top - br.top + box.scrollTop - (box.clientHeight - el.offsetHeight) / 2
        box.scrollTop = Math.max(0, top)
      }, 120)
    })
    ro.observe(box.firstElementChild ?? box)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, activeId, painted])

  // 播放推进换段：平滑跟随（第一段由上面的「进入页面」负责居中，避免重复滚动）
  const lastCentered = useRef<string | null>(null)
  useEffect(() => {
    if (!follow || !activeId) return
    if (lastCentered.current === activeId) return
    lastCentered.current = activeId
    centerOn(activeId, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, follow])

  if (!timelines.length) return null

  const checkAway = () => {
    const box = boxRef.current
    if (!box || !activeId) {
      setAwayFromCurrent(false)
      return
    }
    const el = box.querySelector<HTMLElement>(`[data-tl="${activeId}"]`)
    if (!el) {
      setAwayFromCurrent(false)
      return
    }
    const br = box.getBoundingClientRect()
    const ar = el.getBoundingClientRect()
    // 章节卡上下各留 40px 余量，半露在外面就算「还在」
    const visible = ar.bottom > br.top + 40 && ar.top < br.bottom - 40
    setAwayFromCurrent(!visible)
  }

  const scrollAuto = (top: number) => {
    programmatic.current = true
    boxRef.current?.scrollTo({ top, behavior: 'smooth' })
    window.setTimeout(() => {
      programmatic.current = false
      checkAway()
    }, 600)
  }

  const backToCurrent = () => {
    const box = boxRef.current
    if (!box || !activeId) return
    setFollow(true)
    const el = box.querySelector<HTMLElement>(`[data-tl="${activeId}"]`)
    if (!el) return
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - (box.clientHeight - el.offsetHeight) / 2
    scrollAuto(Math.max(0, top))
    setAwayFromCurrent(false)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col px-3 pt-2">
      {/* 三列网格：左右两列等宽（1fr），中列自适应——中列因此天然落在整行正中。 */}
      <div className="mb-2 grid min-h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-1">
        <span className="shrink-0 justify-self-start text-[13px] font-medium text-on-surface-variant">时间轴</span>

        {/* 中间：返回当前播放（只在离开跟随、或列表不在当前章节时出现）。
            没出现时这格是空的，网格宽度仍由两侧决定，不会让左右文字跳动 */}
        <div className="flex justify-center">
          {awayFromCurrent && (
            <button
              type="button"
              onClick={backToCurrent}
              className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-secondary-container px-4 text-[14px] font-medium text-on-secondary-container hover:brightness-110 active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              返回当前播放
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setFollow((v) => !v)}
          className={cn(
            'flex h-11 shrink-0 items-center gap-1.5 justify-self-end rounded-full px-3 text-[13px] font-medium transition-colors',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
            follow
              ? 'border border-transparent bg-secondary-container text-on-secondary-container'
              : 'border border-outline text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', follow ? 'bg-primary' : 'bg-outline')} />
          跟随播放
        </button>
      </div>

      <div
        ref={boxRef}
        onScroll={() => {
          if (!programmatic.current) checkAway()
        }}
        className="no-scrollbar relative min-h-0 flex-1 snap-y snap-proximity overflow-y-auto overscroll-contain pb-8 lg:landscape:pb-24"
      >
        {timelines.map((t) => {
          const active = t.id === activeId
          return (
            <button
              key={t.id}
              type="button"
              data-tl={t.id}
              onClick={() => onJump(t.at)}
              className={cn(
                'relative mb-4 flex w-full snap-center flex-col gap-3 rounded-2xl p-3 text-left transition-colors sm:flex-row',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                active
                  ? 'bg-surface-container-high shadow-[var(--m3-elevation-1)]'
                  : 'bg-surface-container-low hover:bg-on-surface/[0.06] active:bg-on-surface/[0.1]',
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-primary"
                />
              )}
              {/* 图：窄屏占满卡片宽度；sm 起当前播放章节放大为最大视觉焦点，非当前章节保持横向媒体图（按原比例显示完整画面，contain，不裁切；圆角只作用于背景和高亮环） */}
              <div
                className={cn(
                  'relative aspect-[16/9] w-full shrink-0 overflow-hidden rounded-xl bg-surface-container-highest',
                  active ? 'sm:w-[min(440px,52%)] xl:w-[440px]' : 'sm:w-[280px] xl:w-[320px]',
                  active && 'ring-2 ring-primary ring-offset-2 ring-offset-surface-container-high',
                )}
              >
                {t.asset ? (
                    'relative aspect-[16/9] min-h-0 w-full shrink-0 rounded-xl bg-surface-container-highest',
                  <img
                    src={timelineImageUrl(t.asset)}
                    alt=""
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[13px] text-outline">
                    无配图
                  </div>
                )}
              </div>

              {/* 右：章节名 + 时间戳 → 正文，末尾箭头提示可点 */}
              <div className="flex min-w-0 flex-1 flex-col justify-center py-0.5">
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      'min-w-0 flex-1 text-[18px] leading-snug font-bold whitespace-pre-line',
                      active ? 'text-primary' : 'text-on-surface',
                    )}
                  >
                    {t.title}
                  </span>
                  <span className="shrink-0 font-mono text-[14px] tabular-nums text-on-surface-variant">
                    {formatTime(t.at)}
                  </span>
                </div>
                {t.content && (
                  <p className="mt-1 text-[15px] leading-[1.6] whitespace-pre-line text-on-surface-variant">
                    {t.content}
                  </p>
                )}
              </div>

              <svg
                className={cn('h-4 w-4 shrink-0 self-end sm:self-center', active ? 'text-primary' : 'text-outline')}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          )
        })}
      </div>

    </div>
  )
}

/** 详情页底部：同栏目/相似节目，保证没有时间轴时页面也不空 */
function MoreLikeThis({ radioId }: { radioId: string }) {
  const nav = useNavigate()
  const q = useQuery({
    queryKey: ['similar', radioId],
    queryFn: () => fetchSimilarRadios(radioId, 8),
    staleTime: 5 * 60_000,
  })
  const items = q.data ?? []
  if (!items.length) return null
  return (
    <div className="mt-8 border-t border-outline-variant px-4 pt-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[18px] leading-6 font-semibold text-on-surface">更多节目</h2>
      </div>
      <div className="grid grid-cols-1 gap-1">
        {items.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => nav(`/radio/${r.id}`)}
            className="flex min-h-[88px] w-full items-center gap-4 rounded-2xl px-3 py-3 text-left hover:bg-on-surface/[0.06] active:bg-on-surface/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <CoverImage src={coverUrl(r.cover || r.thumb, 240)} className="h-16 w-24 shrink-0 rounded-xl object-cover" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-[16px] leading-snug text-on-surface">{r.title}</span>
              <span className="mt-1 block truncate text-[13px] text-on-surface-variant">
                {r.djs?.map((d) => d.nickname).join(' · ')}
                {r.categories[0] ? ` · ${r.categories[0].name}` : ''}
                {r.duration ? ` · ${formatTime(r.duration)}` : ''}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Intro({ detail }: { detail: RadioDetail }) {
  return (
    <div className="px-4 pt-4">
      <p className="text-[15px] leading-[1.6] whitespace-pre-wrap break-words text-on-surface">{detail.desc}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {detail.djs.map((d) => (
          <span
            key={d.id}
            className="flex items-center gap-2 rounded-full bg-surface-container-low py-1 pr-3 pl-1 text-[13px] text-on-surface-variant"
          >
            {d.avatar && (
              <CoverImage src={coverUrl(d.avatar, 80)} className="h-5 w-5 rounded-full object-cover" />
            )}
            {d.nickname}
          </span>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-on-surface-variant">
        <span>播放 {detail.plays.toLocaleString('zh-CN')}</span>
        <span>喜欢 {detail.likes}</span>
        <span>评论 {detail.comments}</span>
      </div>
    </div>
  )
}

function Comments({ radioId }: { radioId: string }) {
  // 接口只支持 offset 分页（没有游标），用 useInfiniteQuery 一页页往后翻
  const q = useInfiniteQuery({
    queryKey: ['comments', radioId],
    queryFn: ({ pageParam }) => fetchComments(radioId, pageParam, COMMENT_PAGE_SIZE),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      // 翻到底了（返回不满一页），或者已经够 total 条了，就不再请求
      const loaded = all.reduce((n, p) => n + p.items.length, 0)
      if (last.items.length < COMMENT_PAGE_SIZE) return undefined
      if (last.total > 0 && loaded >= last.total) return undefined
      return loaded
    },
    staleTime: 2 * 60 * 1000,
  })

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const total = q.data?.pages.at(-1)?.total ?? 0

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  if (q.isLoading) return <div className="px-4 py-12 text-center text-[15px] text-on-surface-variant">加载评论…</div>
  if (q.isError) return <div className="px-4 py-12 text-center text-[15px] text-on-surface-variant">评论加载失败，稍后再试</div>
  if (!items.length) return <div className="px-4 py-12 text-center text-[15px] text-on-surface-variant">还没有评论</div>

  const hasMore = Boolean(q.hasNextPage)

  return (
    <div className="px-4 pt-4">
      {/* 顶部只说明「已经加载了多少」；total 把回复也算进去了，对不上列表条数，所以叫「约」 */}
      <div className="pb-2 text-[13px] text-on-surface-variant">
        已加载 {items.length} 条{total > 0 ? ` · 共约 ${total} 条` : ''}
      </div>

      <div className="divide-y divide-outline-variant">
        {items.map((c) => {
          const showAll = expanded.has(c.id)
          // 默认折叠到 2 条，避免一条长楼把整屏占满
          const shown = showAll ? c.replies : c.replies.slice(0, 2)
          const hidden = c.replies.length - shown.length
          return (
            <div key={c.id} className="flex gap-2.5 py-3">
              {c.user.avatar ? (
                <CoverImage src={coverUrl(c.user.avatar, 80)} className="h-9 w-9 shrink-0 rounded-full object-cover" />
              ) : (
                <div className="h-9 w-9 shrink-0 rounded-full bg-surface-container-highest" />
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="truncate text-on-surface">{c.user.nickname}</span>
                  {c.fromAuthor && (
                    <span className="shrink-0 rounded-md bg-secondary-container px-1.5 py-px text-[11px] text-on-secondary-container">
                      作者
                    </span>
                  )}
                  <span className="shrink-0 text-on-surface-variant">{relativeDate(c.createdAt)}</span>
                </div>

                <p className="mt-1 text-[15px] leading-[1.6] break-words text-on-surface">{c.content}</p>

                <div className="mt-1.5 flex items-center gap-4 text-[13px] text-on-surface-variant">
                  {/* 纯数字的信息（👍 4）没有文字锚点，用 outline 色在深色下几乎看不见，
                      这里跟正文同级的次要文字色 */}
                  {c.likes > 0 && <span>👍 {c.likes}</span>}
                  {c.replyCount > 0 && <span>{c.replyCount} 条回复</span>}
                </div>

                {shown.length > 0 && (
                  <div className="mt-2 space-y-2 border-l-2 border-outline-variant pl-3">
                    {shown.map((r) => (
                      // 嵌套的 flex：头部的「昵称 · 时间：」和其它内容分开，
                      // 回复本身多以中文开头，不能靠空白或省略号来分隔
                      <div
                        key={r.id}
                        className="text-[14px] leading-relaxed break-words text-on-surface-variant"
                      >
                        <span className="text-on-surface">{r.user.nickname}</span>
                        {r.fromAuthor && <span className="ml-1 text-[11px] text-primary">作者</span>}
                        {/* 「A ▸ B」用箭头表达回复关系，不再写「回复」两个字。
                            两侧空格用 {' '} 显式给出：JSX 会把行首空白折叠掉，
                            之前那个看着像空格的缝其实是两侧都没空格、整段被当成一个词排的 */}
                        {r.replyToName && (
                          <span className="text-outline">
                            {' ▸ '}
                            {r.replyToName}
                            {r.replyToGuess && <span className="text-outline/70">（可能）</span>}
                            {' '}
                          </span>
                        )}
                        {/* · 前面的空格靠「▸ 昵称」那段的尾随空格 + JSX 换行折叠共同给出，
                            这里不能再自带前导空格，否则会叠成「霸王 · 」的双空格 */}
                        <span className="text-outline">· {relativeDate(r.createdAt)}：</span>
                        <span>{r.content}</span>
                      </div>
                    ))}
                    {(hidden > 0 || (showAll && c.replies.length > 2)) && (
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        className="inline-flex min-h-[44px] items-center rounded-md px-2 text-[13px] font-medium text-primary hover:bg-primary/[0.08] active:bg-primary/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {hidden > 0 ? `展开其余 ${hidden} 条回复` : '收起'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="py-5 text-center">
        {hasMore ? (
          <Button variant="outlined" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? '加载中…' : '加载更多评论'}
          </Button>
        ) : (
          <span className="text-[13px] text-outline">已经到底了</span>
        )}
      </div>
    </div>
  )
}
