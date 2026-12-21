import type { ReactNode, Ref } from 'react'
import { cn } from '../lib/format'
import { useWideLandscape } from '../hooks/useLayout'

/**
 * 应用外壳：
 * - 竖屏（< 900px 或 portrait）：单列，底部 Tab，无禁区
 * - 横屏（≥ 900px 且 landscape）：左侧舞台区（禁区）+ 内容区，导航统一放在底部
 */
export function AppShell({
  stage,
  children,
  footer,
  title,
}: {
  stage?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** 这一页的名字。舞台在没有播放时用它做占位标题（例如「播单」），而不是固定写「有声书」 */
  title?: string
}) {
  const wide = useWideLandscape()

  // 只渲染一套布局：避免同一页面挂载两份（会重复请求、重复上报）
  if (!wide) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface">
        {/* 底部是「迷你播放条 + 主导航」两层常驻堆叠；占位高度由 --bottom-stack-height 统一给出，
            再叠加 safe-area，滚到底最后一张卡/按钮不会被压住 */}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--bottom-stack-height)+env(safe-area-inset-bottom))]">
          {children}
        </main>
        {footer}
      </div>
    )
  }

  // 横屏：左侧舞台已包含全部播放控制，底部不再挂播放条，只留悬浮导航
  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-surface">
      {/* 左侧舞台区：容器本身不接收触摸（pointer-events:none），只有内部播放面板例外 */}
      <aside className="dead-zone shrink-0" style={{ width: 'var(--dead-zone)' }}>
        <StageSlot title={title}>{stage}</StageSlot>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 横屏：内容区限宽居中，超宽屏（>1600px）下网格列不会缩得过小；
            底部占位同样走 --bottom-stack-height（横屏只剩主导航） */}
        <main className="mx-auto min-h-0 w-full max-w-[1440px] flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--bottom-stack-height)+env(safe-area-inset-bottom))] 2xl:max-w-[1600px]">
          {children}
        </main>
      </div>
      {footer}
    </div>
  )
}

/**
 * 舞台槽位：竖屏不渲染舞台（没有左侧栏），横屏才挂。
 * 页面名（title）透传给 Stage，未播放时左侧显示「播单 / 有声书 / 节目」而不是写死的占位。
 */
function StageSlot({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="h-full w-full" data-stage-title={title ?? ''}>
      {children}
    </div>
  )
}

/**
 * 吸顶页头。
 *
 * M3 里「吸顶」靠不透明的 surface 维持层级，不靠磨砂：
 * 滚动的内容会从它底下经过，半透明就会透出花掉的文字。
 * 所以这里是实色 surface-container + 一条 outline-variant 弱分隔线，
 * 边框只画在底部一条——头部的上/左右不再额外叠加描边或阴影。
 */
export function PageHeader({
  children,
  className,
  sticky = true,
  ref,
}: {
  children: ReactNode
  className?: string
  sticky?: boolean
  /** 需要量高度（下面还要贴一条吸顶页签）的页面把 ref 递进来 */
  ref?: Ref<HTMLElement>
}) {
  return (
    <header
      ref={ref}
      className={cn(
        'z-20 bg-surface-container-low pt-[env(safe-area-inset-top)]',
        sticky ? 'sticky top-0' : 'relative',
        'border-b border-outline-variant',
        className,
      )}
    >
      {children}
    </header>
  )
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.01em] text-on-surface">{title}</h2>
      {action}
    </div>
  )
}

export function ChipRail({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'no-scrollbar flex touch-pan-x gap-2 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 py-1',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * 筛选 chip：M3 里 chip 只承载筛选/属性，不是主操作按钮。
 * - 选中：secondary-container 底 + on-secondary-container 字 + 透明描边兜住形状
 * - 未选中：透明底 + outline 描边 + on-surface-variant 字
 */
export function Chip({
  active,
  children,
  onClick,
}: {
  active?: boolean
  children: ReactNode
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border px-4 text-[14px] font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        active
          ? 'border-transparent bg-secondary-container text-on-secondary-container'
          : 'border-outline text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
      )}
    >
      {children}
    </button>
  )
}