import { useNavigate } from 'react-router-dom'
import { usePlayer, isFmTrack } from '../store/player'
import { CoverImage } from './CoverImage'
import { formatTime } from '../lib/format'
import { Icon } from './Icon'
import { IconButton } from './Button'

/**
 * 竖屏底部迷你播放条（压在 navigation bar 上方）。
 *
 * 三个独立操作，互不嵌套：
 * - 封面 + 标题/进度：打开全屏播放页；
 * - 播放/暂停：48px filled icon button；
 * - 下一首：48px standard icon button。
 * 没有当前节目时显示一条可点击的空状态（回发现页选节目），不再是一条死占位。
 */
export function PlayerBar() {
  const nav = useNavigate()
  const current = usePlayer((s) => s.current)
  const playing = usePlayer((s) => s.playing)
  const position = usePlayer((s) => s.position)
  const duration = usePlayer((s) => s.duration)
  const loading = usePlayer((s) => s.loading)
  const toggle = usePlayer((s) => s.toggle)
  const next = usePlayer((s) => s.next)
  const setExpanded = usePlayer((s) => s.setExpanded)

  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0
  const fm = isFmTrack(current)

  if (!current) {
    return (
      <div className="relative flex h-[var(--player-bar-height)] w-full shrink-0 items-stretch border-t border-outline-variant bg-surface-container-high">
        <button
          type="button"
          onClick={() => nav('/')}
          className="flex h-full w-full items-center justify-center gap-1.5 px-4 text-[14px] text-on-surface-variant transition-colors hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          选择一期节目开始收听
          <Icon name="chevron_right" size={18} />
        </button>
      </div>
    )
  }

  return (
    <div
      onClick={() => setExpanded(true)}
      className="relative h-[var(--player-bar-height)] w-full shrink-0 border-t border-outline-variant bg-surface-container-high"
    >
      {/* 顶部细进度：只作为状态指示；FM 伪直播没有进度概念，直接铺满一条 primary */}
      <span className="absolute inset-x-0 top-0 h-[3px] bg-surface-variant">
        <span className="block h-full bg-primary" style={{ width: fm ? '100%' : `${pct}%` }} />
      </span>
      {loading && (
        <span className="absolute inset-x-0 top-0 flex justify-center">
          <span className="rounded-b-md bg-surface-container-highest px-2 py-0.5 text-[11px] leading-4 text-on-surface-variant">
            缓冲中…
          </span>
        </span>
      )}

      <span className="mx-auto flex h-full w-full max-w-[1440px] items-center gap-1.5 pr-2 2xl:max-w-[1600px]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(true)
          }}
          aria-label={`打开正在播放：${current.title}`}
          className="flex h-full min-w-0 flex-1 items-center gap-3 px-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          <CoverImage src={current.cover} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] leading-5 font-medium text-on-surface">{current.title}</span>
            <span className="mt-1 block truncate text-[13px] leading-4 text-on-surface-variant">
              {fm ? '直播中 · 机核FM' : `${formatTime(position)} / ${formatTime(duration || current.duration)}`}
            </span>
          </span>
        </button>

        <IconButton
          label={playing ? '暂停' : '播放'}
          variant="filled"
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
        >
          {playing ? <Icon name="pause" size={24} /> : <Icon name="play_arrow" size={24} />}
        </IconButton>
        <IconButton
          label="下一个"
          onClick={(e) => {
            e.stopPropagation()
            next()
          }}
        >
          <Icon name="skip_next" size={26} />
        </IconButton>
      </span>
    </div>
  )
}
