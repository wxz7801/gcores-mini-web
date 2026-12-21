import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CoverImage } from './CoverImage'
import type { RadioListItem } from '../api/gcores'
import { coverUrl, formatTime, relativeDate } from '../lib/format'
import { usePlayer, type Track } from '../store/player'
import { useQueueStore } from '../store/queue'
import { cn } from '../lib/format'
import { Icon } from './Icon'
import { IconButton } from './Button'
import { QueueMenu } from './QueueMenu'

export function toTrack(r: RadioListItem, audioFile?: string | null): Track {
  return {
    radioId: r.id,
    title: r.title,
    cover: coverUrl(r.cover, 400),
    duration: r.duration,
    mediaType: r.isProtectedAudio ? 'protected_audio' : 'audio',
    audioFile: audioFile ?? null,
    playback: r.playbackType,
    publishedAt: r.publishedAt,
    djs: r.djs.map((d) => d.nickname),
    category: r.categories[0]?.name,
    mediaId: r.mediaId,
    likes: r.likes,
    comments: r.comments,
  }
}

/**
 * 列表行：封面 + 标题 + 元信息 + 播放 + 队列。
 * 整行导航、播放、队列是三个互不覆盖的可点区域，命中区都 ≥48px；
 * 标题区域 min-w-0 截断，不会挤掉右侧操作。
 */
export function RadioRow({
  radio,
  queue,
  onPlay,
}: {
  radio: RadioListItem
  queue: RadioListItem[]
  onPlay?: () => void
}) {
  const currentId = usePlayer((s) => s.current?.radioId)
  const playing = usePlayer((s) => s.playing)
  const playTrack = usePlayer((s) => s.playTrack)
  const toggle = usePlayer((s) => s.toggle)
  const queued = useQueueStore((s) => s.ids.includes(radio.id))
  const [menuOpen, setMenuOpen] = useState(false)
  const isCurrent = currentId === radio.id
  const isPlaying = isCurrent && playing

  return (
    <div className={cn('relative flex items-center gap-2 px-3 py-1.5', menuOpen && 'z-30')}>
      <Link
        to={`/radio/${radio.id}`}
        tabIndex={-1}
        aria-label={radio.title}
        className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <CoverImage src={coverUrl(radio.cover, 160)} className="h-full w-full object-cover" />
      </Link>

      <Link
        to={`/radio/${radio.id}`}
        className="flex min-h-[48px] min-w-0 flex-1 flex-col justify-center text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span className="line-clamp-2 text-[15px] leading-[1.35] text-on-surface sm:text-[16px]">{radio.title}</span>
        <span className="mt-1 flex items-center gap-1.5 truncate text-[13px] text-on-surface-variant">
          {radio.isRequirePrivilege && (
            <span className="shrink-0 rounded bg-timeline-container px-1 text-[12px] text-on-timeline-container">GPASS</span>
          )}
          <span className="truncate">{radio.categories[0]?.name ?? '播客'}</span>
          <span className="shrink-0">·</span>
          <span className="shrink-0">{formatTime(radio.duration)}</span>
          <span className="hidden shrink-0 sm:inline">·</span>
          <span className="hidden shrink-0 sm:inline">{relativeDate(radio.publishedAt)}</span>
        </span>
      </Link>

      <IconButton
        label={isPlaying ? '暂停' : '播放'}
        variant={isCurrent ? 'filled' : 'outlined'}
        onClick={() => {
          if (isCurrent) {
            toggle()
            onPlay?.()
            return
          }
          void playTrack(toTrack(radio), queue.map((r) => toTrack(r)))
          onPlay?.()
        }}
      >
        <Icon name={isPlaying ? 'pause' : 'play_arrow'} size={22} />
      </IconButton>

      <IconButton
        label={queued ? '已在队列中' : '加入播放队列'}
        variant={queued ? 'tonal' : 'standard'}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
      >
        <Icon name={queued ? 'check' : 'playlist_play'} size={22} />
      </IconButton>

      {menuOpen && <QueueMenu track={toTrack(radio)} onClose={() => setMenuOpen(false)} />}
    </div>
  )
}
