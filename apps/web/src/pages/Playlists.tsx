import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { fetchAlbums, fetchAlbumDetail, fetchAlbumRadios } from '../api/gcores'
import { CoverImage } from '../components/CoverImage'
import { coverUrl, cn, formatTime } from '../lib/format'
import { RadioRow, toTrack } from '../components/RadioRow'
import { usePlayer } from '../store/player'
import { useQueueStore } from '../store/queue'
import { AlbumTile } from './Audiobooks'
import { PageHeader, SectionTitle } from '../components/AppShell'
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
 * 播单（gcores.com/albums 的「播单」）：和有声书同一套 albums 接口，
 * 只是 filter[display-type]=album。
 */
/** 播单列表：只列 display-type ≠ audiobook 的合集（接口按 36 条分页，混装时要过滤后再凑够一页） */
export function PlaylistsPage() {
  const nav = useNavigate()
  const q = useInfiniteQuery({
    queryKey: ['albums', 'album', 'all'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchAlbums('album', pageParam, 36),
    getNextPageParam: (last, pages) => {
      if (last.items.length < 36) return undefined
      return pages.reduce((n, p) => n + p.items.length, 0)
    },
  })
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((a) => a.kind === 'playlist')
  const total = q.data?.pages[0]?.total ?? 0

  return (
    <div className="pb-6">
      <PageHeader>
        <div className="px-4 pt-3 pb-3">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.01em] text-on-surface">播单</h1>
          <p className="mt-1 text-[14px] text-on-surface-variant">
            DJ 和玩家整理的节目合集{total ? ` · 共 ${total} 张` : ''}
          </p>
        </div>
      </PageHeader>

      <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-4 pt-4 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-5 xl:grid-cols-6">
        {items.map((a) => (
          <AlbumTile key={a.id} album={a} onOpen={() => nav(`/playlist/${a.id}`)} />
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
      {!q.isLoading && !q.isError && !items.length && <ListHint text="还没有播单" />}
    </div>
  )
}

/**
 * 播单详情（多媒体头 + 节目列表）：
 * - 吸顶头部：返回 + 封面/标题摘要；
 * - 主操作单一高对比「全部播放」，次级「全部加入队列」；
 * - 期数来自 /published-radios 的 meta.record-count（专辑本身的 chapters-count 对合集是 0）。
 */
export function PlaylistDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const nav = useNavigate()
  const info = useQuery({ queryKey: ['album', id], queryFn: () => fetchAlbumDetail(id), enabled: Boolean(id) })
  const items = useQuery({
    queryKey: ['album', id, 'radios'],
    queryFn: () => fetchAlbumRadios(id, 0, 100),
    enabled: Boolean(id),
  })
  const playTrack = usePlayer((s) => s.playTrack)
  const addAll = useQueueStore((s) => s.addId)
  const album = info.data
  const list = items.data?.items ?? []
  const [started, setStarted] = useState(false)
  // 反过来：从播单入口点进来但其实是本有声书 → 交给有声书详情
  if (album && album.kind === 'audiobook') return <Navigate replace to={`/album/${album.id}`} />
  const total = items.data?.total || list.length

  // 总时长：已加载到的节目累加（100 期以内是准确的）
  const totalSec = list.reduce((n, r) => n + (r.duration || 0), 0)
  const badge = album?.isRequirePrivilege ? 'GPASS 专享' : album?.isFree ? '免费' : album?.credit ? `${album.credit} 积分` : ''
  const title = album?.title ?? (info.isLoading ? '加载中…' : '播单不存在')

  return (
    <div className="pb-8">
      <PageHeader>
        <div className="flex items-center gap-2 px-2 py-2">
          <IconButton label="返回" onClick={() => nav(-1)}>
            <Icon name="arrow_back" size={24} />
          </IconButton>
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-surface-container-high">
            {album?.cover && <CoverImage src={coverUrl(album.cover, 120)} className="h-full w-full object-cover" />}
          </div>
          <h1 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-on-surface">{title}</h1>
        </div>
      </PageHeader>

      {/* 多媒体头 */}
      <section className="px-4 pt-4">
        <div className="flex items-start gap-4">
          <div
            className="w-[40%] max-w-[180px] shrink-0 overflow-hidden rounded-xl bg-surface-container-high"
            style={{ aspectRatio: '1 / 1' }}
          >
            {album?.cover && <CoverImage src={coverUrl(album.cover, 420, 420)} className="h-full w-full object-cover" />}
          </div>
          <div className="min-w-0 flex-1 pt-1">
            <h1 className="line-clamp-3 text-[20px] leading-snug font-semibold text-on-surface">
              {album ? (
                album.title
              ) : info.isLoading ? (
                <span className="text-outline">加载中…</span>
              ) : (
                '播单不存在'
              )}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px]">
              {badge && (
                <span
                  className={cn(
                    'rounded-md px-1.5 py-0.5',
                    album?.isRequirePrivilege
                      ? 'bg-timeline-container text-on-timeline-container'
                      : 'bg-surface-container-high text-on-surface-variant',
                  )}
                >
                  {badge}
                </span>
              )}
              <span className="rounded-md bg-surface-container-highest px-1.5 py-0.5 text-on-surface-variant">{total} 期</span>
              {totalSec > 0 && <span className="text-on-surface-variant">{formatTime(totalSec)}</span>}
            </div>
          </div>
        </div>

        {/* 简介给全文：段落和换行照原样保留 */}
        {album?.description && (
          <p className="mt-4 text-[15px] leading-[1.75] whitespace-pre-line break-words text-on-surface-variant">
            {album.description}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <Button
            size="lg"
            className="flex-1"
            disabled={!list.length}
            onClick={() => {
              if (!list.length) return
              void playTrack(toTrack(list[0]), list.map((r) => toTrack(r)))
              setStarted(true)
            }}
          >
            <Icon name="play_arrow" size={22} />
            {started ? '从头播放' : '全部播放'}
          </Button>
          <Button
            size="lg"
            variant="tonal"
            disabled={!list.length}
            onClick={() => list.forEach((r) => addAll(toTrack(r)))}
            aria-label="全部加入播放队列"
          >
            <Icon name="playlist_play" size={22} />
            全部加入队列
          </Button>
        </div>
      </section>

      {list.length > 0 && (
        <>
          <div className="mt-6 px-4">
            <SectionTitle
              title="节目"
              action={<span className="text-[14px] text-on-surface-variant">{total} 期</span>}
            />
          </div>

          <div className="px-2">
            {list.map((r, i) => (
              <div key={r.id} className="flex items-center rounded-xl">
                <span className="w-7 shrink-0 text-center font-mono text-[13px] text-outline">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <RadioRow radio={r} queue={list} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {items.isLoading && <ListHint text="加载中…" />}
      {items.isError && (
        <div className="mx-4 mt-4 rounded-2xl bg-surface-container-low px-4 py-10 text-center">
          <div className="text-[15px] text-on-surface-variant">节目加载失败，请稍后重试</div>
          <Button variant="outlined" className="mt-4" onClick={() => void items.refetch()}>
            重试
          </Button>
        </div>
      )}
      {!items.isLoading && !items.isError && !list.length && <ListHint text="这个播单还没有节目" />}
    </div>
  )
}
