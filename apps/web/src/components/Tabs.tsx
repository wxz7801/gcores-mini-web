import { NavLink } from 'react-router-dom'
import { cn } from '../lib/format'
import { useWideLandscape } from '../hooks/useLayout'
import { Icon } from './Icon'
import type { SymbolName } from '../lib/symbols'

/** 导航条目：发现 · 播单 · 有声书 · 我的（栏目已由播单替代） */
const items: { to: string; label: string; icon: SymbolName }[] = [
  { to: '/', label: '发现', icon: 'home' },
  { to: '/playlists', label: '播单', icon: 'playlist_play' },
  { to: '/audiobooks', label: '有声书', icon: 'auto_stories' },
  { to: '/me', label: '我的', icon: 'person' },
]

/**
 * M3 navigation dock：
 * - 四个等宽、固定可见的触控目标，图标 / active indicator / 文字垂直排列；
 * - 容器是悬浮 dock：surface-container-high + outline-variant 边框 + 圆角 + 阴影；
 * - active indicator 是 secondary-container 的 pill，未选中用 on-surface-variant；
 * - 导航高度 64px（竖屏 safe-area 由 dock 外边距承担），focus / pressed 都有 state layer。
 */
export function FloatingNav() {
  const wide = useWideLandscape()

  const nav = (
    <nav
      aria-label="主导航"
      className={cn(
        'z-40 flex h-[var(--nav-bar-height)] items-stretch overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-high shadow-xl',
        wide
          ? 'pointer-events-auto w-full max-w-[640px] px-2'
          : 'relative mx-3 mb-[env(safe-area-inset-bottom)] w-[calc(100%_-_1.5rem)] px-1.5',
      )}
    >
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.to === '/'}
          className={(s) =>
            cn(
              'group flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[12px] leading-none font-medium transition-colors duration-150',
              'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
              s.isActive
                ? 'text-on-surface'
                : 'text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
            )
          }
        >
          {(s) => (
            <>
              <span
                className={cn(
                  'flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-150',
                  s.isActive ? 'bg-secondary-container text-on-secondary-container' : 'bg-transparent',
                )}
              >
                <Icon name={it.icon} size={24} />
              </span>
              <span className="leading-none">{it.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )

  // 横屏：导航以整个 viewport 为基准居中（不按 --dead-zone 右侧内容区居中）
  if (wide) {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center">
        {nav}
      </div>
    )
  }

  return nav
}
