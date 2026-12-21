import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { fetchAlbumDetail, fetchAlbumRadios, fetchAlbums, type AlbumItem } from '../api/gcores'
import { CoverImage } from '../components/CoverImage'
import { coverUrl, cn } from '../lib/format'
import { usePlayer } from '../store/player'
import { toTrack, RadioRow } from '../components/RadioRow'
import { PageHeader } from '../components/AppShell'
import { Button, IconButton } from '../components/Button'
import { Icon } from '../components/Icon'

function ListHint({ text }: { text: string }) {
  return (
    <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center text-[15px] text-on-surface-variant">
      {text}
    </div>
  )
}

/**
 * 有声书：竖屏一行 2 个、横屏一行 4~6 个，方形封面网格；
 * 封面按 1:1 方图展示（API 里 album.cover 实际是 1000×1000 方图）。
 */
export function AudiobooksPage() {
  const nav = useNavigate()
  const q = useInfiniteQuery({
    queryKey: ['albums', 'audiobook', 'all'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchAlbums('audiobook', pageParam, 24),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0)
      return last.items.length >= 24 ? loaded : undefined
    },
  })
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const total = q.data?.pages[0]?.total ?? 0

  return (
    <div className="pb-6">
      <PageHeader>
        <div className="px-4 pt-3 pb-3">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.01em] text-on-surface">有声书</h1>
          <p className="mt-1 text-[14px] text-on-surface-variant">GPASS 会员专享 · 共 {total || '—'} 部</p>
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 pt-4 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {items.map((a) => (
          <AlbumTile key={a.id} album={a} onOpen={() => nav(`/album/${a.id}`)} />
        ))}
      </div>

      {q.hasNextPage && (
        <Button variant="outlined" onClick={() => void q.fetchNextPage()} className="mx-auto mt-8 flex">
          {q.isFetchingNextPage ? '加载中…' : '加载更多'}
        </Button>
      )}
      {q.isLoading && <ListHint text="加载中…" />}
      {q.isError && (
        <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center">
          <div className="text-[15px] text-on-surface-variant">加载失败，请稍后重试</div>
          <Button variant="outlined" className="mt-4" onClick={() => void q.refetch()}>
            重试
          </Button>
        </div>
      )}
      {!q.isLoading && !q.isError && !items.length && <ListHint text="还没有有声书" />}
    </div>
  )
}

export function AlbumTile({ album, onOpen }: { album: AlbumItem; onOpen: () => void }) {
  // 方形封面 + 标题 + 权限/价格信息都在图下方，保持基线对齐，不把关键文字压在封面上。
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex flex-col rounded-2xl bg-surface-container-low p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-surface-container">
        <CoverImage src={coverUrl(album.cover, 360, 360)} className="h-full w-full object-cover" />
      </div>
      <div className="mt-2 line-clamp-2 min-h-[2.8em] text-[14px] leading-[1.4] text-on-surface sm:text-[15px]">
        {album.title}
      </div>
      <div className="mt-1 truncate text-[12px] text-on-surface-variant sm:text-[13px]">
        {album.isRequirePrivilege ? '会员专享' : album.isFree ? '免费' : `${album.credit} 积分`}
        {album.count ? ` · ${album.count} ${album.itemsLabel}` : ''}
      </div>
    </button>
  )
}

/** 有声书详情：头部信息 + 章节列表（整本连续播放） */
export function AlbumDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const nav = useNavigate()
  const playTrack = usePlayer((s) => s.playTrack)
  const currentId = usePlayer((s) => s.current?.radioId)
  const playing = usePlayer((s) => s.playing)
  const toggle = usePlayer((s) => s.toggle)

  const info = useQuery({ queryKey: ['album', id], queryFn: () => fetchAlbumDetail(id), enabled: Boolean(id) })
  const chapters = useQuery({
    queryKey: ['album', id, 'chapters'],
    queryFn: () => fetchAlbumRadios(id, 0, 100),
    enabled: Boolean(id),
  })

  const album = info.data
  const items = chapters.data?.items ?? []

  // display-type 不是 audiobook 的 id 落在这里 = 其实是个播单，转到播单详情，避免标题显示「有声书」
  if (album && album.kind === 'playlist') return <Navigate replace to={`/playlist/${album.id}`} />
  // 加载中标题留白，别把页面名「有声书」当成这本书的名字
  const title = album?.title ?? (info.isLoading ? '' : '有声书')
  const anyCurrent = currentId && items.some((r) => r.id === currentId)

  return (
    <div className="pb-6">
      <PageHeader>
        <div className="flex items-center gap-2 px-2 py-2">
          <IconButton label="返回" onClick={() => nav(-1)}>
            <Icon name="arrow_back" size={24} />
          </IconButton>
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-surface-container-high">
            {album?.cover && <CoverImage src={coverUrl(album.cover, 120)} className="h-full w-full object-cover" />}
          </div>
          <h1 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-on-surface">{title || '\u00a0'}</h1>
        </div>
      </PageHeader>

      {/* 头图按 3:4 完整显示不做裁切；封面右侧只放标题和标签，简介整段落在封面下方 */}
      <div className="flex items-start gap-4 px-4 pt-4">
        <div className="w-[112px] shrink-0 overflow-hidden rounded-xl bg-surface-container-high" style={{ aspectRatio: '3 / 4' }}>
          {album?.cover && <CoverImage src={coverUrl(album.cover, 330, 440)} className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="line-clamp-3 text-[19px] leading-snug font-semibold text-on-surface">
            {album?.title ?? (info.isLoading ? <span className="text-outline">加载中…</span> : '有声书')}
          </h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {album?.isRequirePrivilege && (
              <span className="rounded-md bg-timeline-container px-1.5 py-0.5 text-[12px] text-on-timeline-container">GPASS 专享</span>
            )}
            <span className="rounded-md bg-surface-container-highest px-1.5 py-0.5 text-[12px] text-on-surface-variant">{items.length} 章</span>
            {album?.subscriptions ? (
              <span className="rounded-md bg-surface-container-highest px-1.5 py-0.5 text-[12px] text-on-surface-variant">{album.subscriptions} 人订阅</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 简介整段放在封面下面，不再挤在标题右边被裁成 3 行 */}
      {album?.description && (
        <p className="mt-4 px-4 text-[15px] leading-[1.75] whitespace-pre-line break-words text-on-surface-variant">
          {album.description}
        </p>
      )}

      <div className="mt-4 flex gap-2 px-4">
        <Button
          size="lg"
          className="flex-1"
          disabled={!items.length}
          onClick={() => {
            if (anyCurrent) {
              toggle()
              return
            }
            if (items[0]) void playTrack(toTrack(items[0]), items.map((r) => toTrack(r)))
          }}
        >
          <Icon name={anyCurrent && playing ? 'pause' : 'play_arrow'} size={22} />
          {anyCurrent && playing ? '暂停' : '从头听'}
        </Button>
      </div>

      <div className="mt-5 px-2">
        {items.map((r, i) => (
          <div
            key={r.id}
            className={cn(
              'flex items-center rounded-xl',
              r.id === currentId && 'bg-primary-container',
            )}
          >
            <span className="w-8 shrink-0 text-center text-[13px] text-outline">
              {r.id === currentId ? <span className="text-primary">▶</span> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <RadioRow radio={r} queue={items} />
            </div>
          </div>
        ))}
      </div>

      {chapters.isLoading && <ListHint text="加载中…" />}
      {chapters.isError && (
        <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center">
          <div className="text-[15px] text-on-surface-variant">章节加载失败，请稍后重试</div>
          <Button variant="outlined" className="mt-4" onClick={() => void chapters.refetch()}>
            重试
          </Button>
        </div>
      )}
      {!chapters.isLoading && !chapters.isError && !items.length && <ListHint text="这本书还没有章节" />}
    </div>
  )
}
