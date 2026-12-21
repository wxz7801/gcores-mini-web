import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../lib/format'

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text'
export type ButtonSize = 'md' | 'lg'

const focus =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-40'

const variants: Record<ButtonVariant, string> = {
  filled: 'bg-primary text-on-primary hover:brightness-110 active:brightness-95',
  tonal: 'bg-secondary-container text-on-secondary-container hover:brightness-110 active:brightness-95',
  outlined: 'border border-outline text-on-surface hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
  text: 'text-primary hover:bg-primary/[0.08] active:bg-primary/[0.1]',
}

const sizes: Record<ButtonSize, string> = {
  md: 'min-h-12 px-5 text-[15px]',
  lg: 'min-h-14 px-6 text-[16px]',
}

/** M3 pill button：跨页面复用的主/次操作。 */
export function Button({
  variant = 'filled',
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition-colors',
        focus,
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

const iconVariants: Record<ButtonVariant | 'standard', string> = {
  standard: 'text-on-surface-variant hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
  filled: 'bg-primary text-on-primary hover:brightness-110 active:brightness-95',
  tonal: 'bg-secondary-container text-on-secondary-container hover:brightness-110 active:brightness-95',
  outlined: 'border border-outline text-on-surface hover:bg-on-surface/[0.08] active:bg-on-surface/[0.1]',
  text: 'text-primary hover:bg-primary/[0.08] active:bg-primary/[0.1]',
}

const iconSizes: Record<ButtonSize, string> = {
  md: 'h-12 w-12',
  lg: 'h-14 w-14',
}

/** M3 图标按钮：48px（md）/ 56px（lg）明确命中盒，不依赖伪元素热区。 */
export function IconButton({
  label,
  variant = 'standard',
  size = 'md',
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  variant?: ButtonVariant | 'standard'
  size?: ButtonSize
}) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-colors',
        focus,
        iconVariants[variant],
        iconSizes[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
