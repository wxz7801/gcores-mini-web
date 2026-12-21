import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { fetchAlbumRadios, fetchHistory, fetchRadios, fetchRadiosByIds, type RadioListItem } from '../api/gcores'
import { usePlayer } from '../store/player'
import { toTrack } from '../components/RadioRow'
import { formatTime, coverUrl } from '../lib/format'
import { CoverImage } from '../components/CoverImage'
import { RadioCard, RadioGrid } from '../components/RadioCard'
import { getAuth } from '../api/auth'
import { FmSection } from '../components/FmSection'
import { FmLiveButton } from '../components/FmLiveButton'
import { SeriesTile } from '../components/SeriesTile'
import { RECORDER_SEASON_IDS } from '../api/series'
import { Chip, ChipRail, PageHeader, SectionTitle } from '../components/AppShell'
import { SHOW_FM_LIST } from '../lib/config'
import { Icon } from '../components/Icon'
import { Button, IconButton } from '../components/Button'

type Tab = 'latest' | 'gcores' | 'imported' | 'gpass' | 'fm'

const TABS: { id: Tab; label: string }[] = [
  { id: 'latest', label: '最新' },
  { id: 'gcores', label: '机核' },
  { id: 'imported', label: '入驻' },
  { id: 'gpass', label: 'GPASS' },
  // show_fm_list=false 时「历史FM」页签不出现（Cloudflare 运行时变量 / 根 .env，见 lib/config.ts）。
  // 顶部「机核FM」直播按钮不受这个开关影响，永远显示、只播最新一期。
  ...(SHOW_FM_LIST ? [{ id: 'fm' as const, label: '历史FM' }] : []),
]

/** GPASS 会员专享：接口不支持按权限过滤（filter[is-free] → 400），只能在客户端分流，所以要更深的翻页 */
function isGpass(r: RadioListItem) {
  return !r.isFree || r.isRequirePrivilege
}

/**
 * 录音笔（1100 期）只在 GPASS 那一栏摘出网格，收成 SeriesTile 一张卡——否则会员节目那一栏只剩录音笔。
 * 「最新 / 机核 / 入驻」照常逐期展示，不做合集：那是一本流水账，混进一个合集反而看不出更新时间线。
 *
 * 摘除判定要两路都看：
 * 1. 栏目是「录音笔」：列表里个别条目 category 直接挂了这个分类；
 * 2. 归属某一张录音笔年份专辑：首页渲染时拉一次 `/albums?filter[display-type]=album`，
 *    把四张专辑下的 radio id 收进一个集合（4 次请求，10 分钟缓存）。
 *    接口不支持 `filter[category]` / `filter[album]`（400 Filter not allowed），只能这样筛。
 */
const RECORDER_CATEGORY = '录音笔'
const isRecorderCategory = (r: RadioListItem) => r.categories.some((c) => c.name === RECORDER_CATEGORY)

/**
 * 四张年份专辑里**最新那批**的 radio id（每张取首页 100 条，共 4 个请求）。
 * 「最新 / 入驻」两栏只显示第一屏，所以摘掉最近这批就够了——没必要为 1100 期做 44 次请求。
 */
function useRecorderIds(enabled: boolean, limit = 100) {
  return useQuery({
    queryKey: ['recorder-ids', limit],
    enabled,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const byAlbum = await Promise.all(
        RECORDER_SEASON_IDS.map((id) =>
          fetchAlbumRadios(id, 0, limit)
            .then((p) => p.items.map((r) => r.id))
            .catch(() => [] as string[]),
        ),
      )
      return new Set(byAlbum.flat())
    },
  })
}

/**
 * 首页 = 电台（参考 gcores.com/radios）：
 * 顶部「最新 / 机核 FM」两个页签 + 网格卡片，只放电台内容，
 * 不放栏目、不放推荐位——那些交给各自的页签。
 */
export function DiscoverPage() {
  const nav = useNavigate()
  // 默认停在「机核」：只显示机核自有电台（官网把入驻播客单独一列，混在一起会把自制节目冲掉）
  const [tab, setTab] = useState<Tab>('gcores')

  const q = useInfiniteQuery({
    queryKey: ['radios', 'feed', tab],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchRadios({ offset: pageParam, limit: 24 }),
    // 服务端不支持按栏目过滤（filter[category] → 400 Filter not allowed），
    // 所以单页多取一些，再在客户端分流；三个页签共用同一份 page 0 缓存
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0)
      if (last.items.length < 24) return undefined
      if (loaded >= 24 * 40) return undefined // 站点共 3 万条，软上限
      return loaded
    },
    staleTime: 2 * 60 * 1000,
  })

  const gp = useInfiniteQuery({
    queryKey: ['radios', 'feed', 'gpass'],
    enabled: tab === 'gpass',
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchRadios({ offset: pageParam, limit: 60 }),
    getNextPageParam: (_last, pages) => {
      const items = pages.flatMap((p) => p.items)
      const hits = items.filter(isGpass).length
      // 要么攒够 36 期会员节目，要么翻完 3000 期还没凑够（一般 2~3 页就有）
      if (hits >= 36) return undefined
      if (items.length >= 3000) return undefined
      return items.length
    },
    staleTime: 5 * 60 * 1000,
  })

  const isGpassTab = tab === 'gpass'
  // 只有 GPASS 那栏需要把录音笔收成合集，其他三栏保持逐期
  const recorderIds = useRecorderIds(isGpassTab)
  const isRecorder = (r: RadioListItem) => isRecorderCategory(r) || Boolean(recorderIds.data?.has(r.id))

  const gpAll = gp.data?.pages.flatMap((p) => p.items) ?? []
  const gpItems = useMemo(
    () => gpAll.filter((r) => isGpass(r) && !isRecorder(r)).slice(0, 60),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gpAll, recorderIds.data],
  )

  const all: RadioListItem[] = q.data?.pages.flatMap((p) => p.items) ?? []
  // 隐藏历史FM 时，信息流里的 FM 节目也一并摘掉，不然「最新」里还会漏出来
  const visible = useMemo(() => (SHOW_FM_LIST ? all : all.filter((r) => !r.isFm)), [all])
  const items = useMemo(() => {
    if (tab === 'fm' || tab === 'gpass') return []
    if (tab === 'latest') return visible
    if (tab === 'gcores') return visible.filter((r) => !r.isImported)
    return visible.filter((r) => r.isImported)
  }, [visible, tab])


  return (
    <div className="pb-6">
      <PageHeader>
        <div className="flex items-center gap-2 px-4 pt-3 pb-1">
          <h1 className="shrink-0 text-[24px] leading-8 font-semibold tracking-[-0.01em] text-on-surface">播客</h1>
          <FmLiveButton />
          <div className="flex-1" />
          <IconButton label="搜索节目" onClick={() => nav('/search')}>
            <Icon name="search" size={22} />
          </IconButton>
          <IconButton label="播放队列" onClick={() => nav('/queue')}>
            <Icon name="queue_music" size={22} />
          </IconButton>
        </div>

        <ChipRail className="pb-2">
          {TABS.map((t) => (
            <Chip key={t.id} active={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </Chip>
          ))}
        </ChipRail>
      </PageHeader>

      {/* 接着听是首页第一优先级：有历史记录时排在内容流最前面 */}
      <ResumeRail />


      {!getAuth() && (
        <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl bg-surface-container-high px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-timeline-container text-on-timeline-container">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z" />
            </svg>
          </span>
          <button type="button" onClick={() => nav('/login')} className="min-h-[48px] flex-1 text-left">
            <div className="text-[15px] text-on-surface">登录后收听 GPASS 会员节目</div>
            <div className="mt-0.5 text-[13px] text-on-surface-variant">扫码登录 · 进度与收藏自动同步</div>
          </button>
          <span className="text-outline">›</span>
        </div>
      )}

      {tab === 'fm' ? (
        <div className="mt-3">
          <FmSection />
        </div>
      ) : tab === 'gpass' ? (
        <>
          {/* 录音笔收成一张方格，排在会员节目网格最前面 */}
          {/* 摘除集合没到之前先不渲染，否则录音笔会先闪出来再消失 */}
          {!recorderIds.isLoading && (
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-5 px-4 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-3 2xl:grid-cols-4">
              <SeriesTile className="col-span-2 lg:col-span-1" />
              {gpItems.map((r) => (
                <RadioCard key={r.id} radio={r} queue={gpItems} />
              ))}
            </div>
          )}
          {!getAuth() && (
            <div className="mx-4 mt-5 flex items-center gap-3 rounded-2xl bg-surface-container-high px-3 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-timeline-container text-on-timeline-container">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z" />
                </svg>
              </span>
              <div className="flex-1 text-[14px] leading-relaxed text-on-surface-variant">
                会员节目只能试听；扫码登录已经有 GPASS 的账号后可以整段收听。
              </div>
              <Button size="md" onClick={() => nav('/login')} className="shrink-0">
                登录
              </Button>
            </div>
          )}
          {gp.isLoading && <Hint text="正在挑会员节目…" />}
          {gp.isError && <Hint text="会员节目加载失败，请稍后重试" />}
          {!gp.isLoading && !gp.isError && gpItems.length === 0 && <Hint text="没找到会员节目" />}
          {gp.hasNextPage && (
            <Button
              variant="outlined"
              onClick={() => void gp.fetchNextPage()}
              className="mx-auto mt-6 mb-2 flex"
            >
              {gp.isFetchingNextPage ? '正在翻找更多会员节目…' : '加载更多'}
            </Button>
          )}
          {!gp.hasNextPage && gpItems.length > 0 && (
            <div className="py-8 text-center text-[13px] text-on-surface-variant">已经到底了 · 共 {gpItems.length} 期会员节目</div>
          )}
        </>
      ) : (
        <div className="mt-1">
          <RadioGrid items={items} queue={visible} />
        </div>
      )}

      {/* GPASS 页签有自己的加载更多 / 到底提示，这里只服务 最新 / 机核 / 入驻 */}
      {!isGpassTab && tab !== 'fm' && q.isLoading && <SkeletonGrid />}
      {!isGpassTab && tab !== 'fm' && q.isError && (
        <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center">
          <div className="text-[15px] text-on-surface-variant">节目加载失败，请稍后重试</div>
          <Button variant="outlined" className="mt-4" onClick={() => void q.refetch()}>
            重试
          </Button>
        </div>
      )}
      {!isGpassTab && tab !== 'fm' && q.hasNextPage && (
        <Button
          variant="outlined"
          onClick={() => void q.fetchNextPage()}
          className="mx-auto mt-6 mb-2 flex"
        >
          {q.isFetchingNextPage ? '加载中…' : '加载更多'}
        </Button>
      )}

      {!isGpassTab && tab !== 'fm' && !q.hasNextPage && items.length > 0 && (
        <div className="py-8 text-center text-[13px] text-on-surface-variant">已经到底了 · 共 {items.length} 期</div>
      )}
      {!isGpassTab && tab !== 'fm' && !q.isLoading && !q.isError && items.length === 0 && (
        <Hint text={tab === 'imported' ? '这一页还没加载到入驻播客，拉一下「加载更多」' : '暂无节目'} />
      )}
    </div>
  )
}


function Hint({ text }: { text: string }) {
  return (
    <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center text-[15px] text-on-surface-variant">
      {text}
    </div>
  )
}

function SkeletonGrid() {
  return (
    <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5 px-4 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-3 2xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="animate-pulse rounded-2xl bg-surface-container-low p-2">
          <div className="aspect-video w-full rounded-xl bg-surface-container-highest" />
          <div className="mt-2 h-12 w-full rounded-xl bg-surface-container-highest" />
          <div className="mt-1 h-[2.8em] w-full rounded bg-surface-container-highest" />
        </div>
      ))}
    </div>
  )
}
/**
 * 「接着听」：取收听记录里最近没听完的几条，按 radioId 去重。
 * 只显示进度在 3% ~ 95% 之间的——刚点开和已经听完的没必要占位。
 */
function ResumeRail() {
  const nav = useNavigate()
  const loggedIn = Boolean(getAuth())
  const playTrack = usePlayer((s) => s.playTrack)

  const q = useQuery({
    queryKey: ['history', 'resume'],
    enabled: loggedIn,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const entries = await fetchHistory()
      const merged = new Map<string, { radioId: string; progress: number; timestamp: number }>()
      for (const e of entries) {
        const prev = merged.get(e.radioId)
        if (!prev || e.timestamp > prev.timestamp) {
          merged.set(e.radioId, { radioId: e.radioId, progress: Math.max(prev?.progress ?? 0, e.progress), timestamp: e.timestamp })
        }
      }
      const picked = Array.from(merged.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 12)
      const radios = await fetchRadiosByIds(picked.map((p) => p.radioId))
      const byId = new Map(radios.map((r) => [r.id, r]))
      return picked
        .map((p) => ({ ...p, radio: byId.get(p.radioId) }))
        .filter((p): p is typeof p & { radio: RadioListItem } => Boolean(p.radio))
    },
  })

  const rows = (q.data ?? []).filter((r) => {
    const d = r.radio.duration || 0
    if (d <= 0) return true
    const ratio = r.progress / d
    return ratio > 0.03 && ratio < 0.95
  })
  if (!loggedIn || rows.length === 0) return null

  return (
    <section className="mt-4">
      <div className="px-4">
        <SectionTitle
          title="接着听"
          action={
            <button
              type="button"
              onClick={() => nav('/me')}
              className="min-h-[44px] rounded-full px-2 text-[14px] font-medium text-primary hover:bg-primary/[0.08] active:bg-primary/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              全部记录
            </button>
          }
        />
      </div>
      <div className="no-scrollbar flex touch-pan-x gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1">
        {rows.map((r) => {
          const pct = r.radio.duration > 0 ? Math.min(100, (r.progress / r.radio.duration) * 100) : 0
          return (
            <div key={r.radioId} className="w-[220px] shrink-0 rounded-2xl bg-surface-container-low p-2">
              <button
                type="button"
                onClick={() => {
                  void playTrack(toTrack(r.radio), undefined, r.progress)
                }}
                className="relative block w-full overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                aria-label={`继续播放 ${r.radio.title}`}
              >
                <CoverImage
                  src={coverUrl(r.radio.thumb || r.radio.cover, 440, 248)}
                  className="aspect-video w-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--m3-media-overlay)] text-white">
                    <Icon name="play_arrow" size={24} />
                  </span>
                </span>
                <span className="absolute inset-x-2 bottom-2 h-[3px] overflow-hidden rounded-full bg-[var(--m3-scrim)]">
                  <span className="block h-full bg-primary" style={{ width: `${pct}%` }} />
                </span>
              </button>
              <div className="mt-2 line-clamp-2 min-h-[2.8em] text-[15px] leading-[1.4] text-on-surface">{r.radio.title}</div>
              <div className="mt-1 text-[13px] text-on-surface-variant">听到 {formatTime(r.progress)}</div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
