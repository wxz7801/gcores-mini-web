import { Link } from 'react-router-dom'
import { CoverImage } from './CoverImage'
import type { RadioListItem } from '../api/gcores'
import { coverUrl, formatTime, relativeDate, cn, plural } from '../lib/format'
import { usePlayer } from '../store/player'
import { toTrack } from './RadioRow'
import { useState } from 'react'
import { useQueueStore } from '../store/queue'
import { QueueMenu } from './QueueMenu'
import { Icon } from './Icon'

/**
 * M3 节目卡：封面 / 元信息 / 标题 / 队列操作是四个可识别区域。
 * - 封面与标题分别是指向 /radio/:id 的独立链接；
 * - 封面上的播放按钮只负责播放/暂停，常驻且命中区 48px；
 * - 元信息行的队列按钮只打开 QueueMenu，命中区 48px；
 * 不再用嵌套 button + role=button 叠层来区分三种动作。
 */
export function RadioCard({
  radio,
  queue,
  showDj = true,
}: {
  radio: RadioListItem
  queue?: RadioListItem[]
  showDj?: boolean
}) {
  const currentId = usePlayer((s) => s.current?.radioId)
  const playing = usePlayer((s) => s.playing)
  const playTrack = usePlayer((s) => s.playTrack)
  const toggle = usePlayer((s) => s.toggle)
  const queuedIds = useQueueStore((s) => s.ids)
  const [menuOpen, setMenuOpen] = useState(false)

  const isCurrent = currentId === radio.id
  const isPlaying = isCurrent && playing
  const queued = queuedIds.includes(radio.id)
  const channel = radio.categories[0]?.name ?? (radio.isFm ? '机核 FM' : '机核播客')

  const onPlay = () => {
    if (isCurrent) {
      toggle()
      return
    }
    void playTrack(toTrack(radio), (queue ?? []).map((r) => toTrack(r)))
  }

  return (
    <article
      className={cn(
        'group relative flex flex-col rounded-2xl bg-surface-container-low p-2',
        menuOpen && 'z-30',
      )}
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-surface-container">
        <CoverImage src={coverUrl(radio.thumb || radio.cover, 480, 270)} className="h-full w-full object-cover" />

        {/* 封面整块进入详情：独立链接，不和播放/队列按钮嵌套 */}
        <Link
          to={`/radio/${radio.id}`}
          tabIndex={-1}
          aria-label={radio.title}
          className="absolute inset-0 z-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          <span className="sr-only">{radio.title}</span>
        </Link>

        {/* 时长角标（左上） */}
        <span className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-[var(--m3-scrim)] px-1.5 py-0.5 text-[11px] leading-none text-white sm:text-[12px]">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="6.5" cy="18" r="2.5" />
            <circle cx="16.5" cy="16" r="2.5" />
          </svg>
          {formatTime(radio.duration)}
        </span>

        {/* 播放量角标（右上，无播放量时隐藏） */}
        {radio.plays > 0 && (
          <span className="pointer-events-none absolute top-1.5 right-1.5 hidden items-center gap-1 rounded-md bg-[var(--m3-scrim)] px-1.5 py-0.5 text-[12px] leading-none text-white sm:flex">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M7 4l14 8-14 8z" />
            </svg>
            {plural(radio.plays)}
          </span>
        )}

        {/* 主播放操作：常驻 48px，不依赖 hover */}
        <button
          type="button"
          onClick={onPlay}
          aria-label={isPlaying ? '暂停' : '播放'}
          className={cn(
            'absolute top-1/2 left-1/2 z-10 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-colors',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
            isCurrent
              ? 'bg-primary text-on-primary hover:brightness-110 active:brightness-95'
              : 'bg-[var(--m3-media-overlay)] text-white outline-1 outline-white/40 hover:bg-[var(--m3-scrim)] active:bg-[var(--m3-scrim)]',
          )}
        >
          <Icon name={isPlaying ? 'pause' : 'play_arrow'} size={24} />
        </button>

        {radio.isRequirePrivilege && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md bg-timeline-container px-1.5 py-0.5 text-[11px] leading-none font-bold text-on-timeline-container sm:text-[12px]">
            GPASS
          </span>
        )}
      </div>

      <div className="mt-2 flex min-h-0 flex-1 flex-col">
        {/* 元信息 + 队列操作：队列按钮是独立 48px 区域 */}
        <div className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-none">
            {radio.isFm ? (
              <span className="truncate text-primary">机核 FM</span>
            ) : (
              <span className="truncate text-primary">{channel}</span>
            )}
            <span className="hidden shrink-0 text-[13px] text-tertiary sm:inline">更新</span>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={queued ? '已在队列中' : '加入播放队列'}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              queued
                ? 'text-primary'
                : 'text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
            )}
          >
            <Icon name={queued ? 'check' : 'playlist_play'} size={22} />
          </button>
        </div>

        {/* 标题：两行截断 + 固定最小高度，滚动时卡片高度不跳 */}
        <Link
          to={`/radio/${radio.id}`}
          className="mt-0.5 block min-h-[2.8em] text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-[16px]"
        >
          <h3 className="line-clamp-2 leading-[1.4] text-on-surface">{radio.title}</h3>
        </Link>

        <div className="mt-1.5 hidden items-center justify-between text-[13px] text-on-surface-variant sm:flex">
          <span className="flex min-w-0 items-center gap-1.5">
            {showDj && radio.djs[0] && (
              <>
                {radio.djs[0].avatar ? (
                  <CoverImage src={coverUrl(radio.djs[0].avatar, 40)} className="h-5 w-5 rounded-full object-cover" />
                ) : (
                  <span className="h-5 w-5 rounded-full bg-surface-container-highest" />
                )}
                <span className="truncate">{radio.djs[0].nickname}</span>
              </>
            )}
            <span className="shrink-0">{relativeDate(radio.publishedAt)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="flex items-center gap-0.5">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M4 18V9M12 18V4M20 18v-6" strokeLinecap="round" />
              </svg>
              {plural(radio.likes)}
            </span>
            <span className="flex items-center gap-0.5">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M21 12a8 8 0 0 1-11.4 7.2L4 20l1-4.6A8 8 0 1 1 21 12z" />
              </svg>
              {plural(radio.comments)}
            </span>
          </span>
        </div>
      </div>

      {menuOpen && <QueueMenu track={toTrack(radio)} onClose={() => setMenuOpen(false)} />}
    </article>
  )
}

/** 自适应网格：竖屏 2 列（一屏能看到 4~6 期），>640px 2 列，>900px 3 列，>1400px 4 列 */
export function RadioGrid({
  items,
  queue,
  className,
}: {
  items: RadioListItem[]
  queue?: RadioListItem[]
  className?: string
}) {
  return (
    <div className={cn('grid grid-cols-2 gap-x-3 gap-y-5 px-4 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-3 2xl:grid-cols-4', className)}>
      {items.map((r) => (
        <RadioCard key={r.id} radio={r} queue={queue ?? items} />
      ))}
    </div>
  )
}
