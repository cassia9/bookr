import type { ReactNode, ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'
import Spinner from './Spinner'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
type Size = 'sm' | 'md'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  children: ReactNode
}

export default function Button({
  variant = 'primary', size = 'md', loading, children, className, disabled, ...props
}: Props) {
  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium rounded-2xl transition-all active:scale-95',
        'disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100',
        size === 'sm' && 'px-3 py-1.5 text-xs',
        size === 'md' && 'px-4 py-2.5 text-sm',
        variant === 'primary' && 'bg-black text-white hover:bg-[#78A83B] active:bg-[#648F2F] shadow-[0_10px_24px_-16px_rgba(0,0,0,0.55)] hover:shadow-[0_14px_30px_-18px_rgba(120,168,59,0.42)]',
        variant === 'secondary' && 'bg-slate-100 text-slate-700 hover:bg-[#F1F7E8] hover:text-[#648F2F] hover:border-[#DDECC8] border border-slate-200 shadow-sm',
        variant === 'danger' && 'bg-red-500 text-white hover:bg-red-600 shadow-md shadow-red-500/20',
        variant === 'ghost' && 'text-slate-500 hover:bg-slate-100',
        className,
      )}
      {...props}
    >
      {loading && <Spinner size="sm" tone={variant === 'primary' || variant === 'danger' ? 'inverse' : 'current'} />}
      {children}
    </button>
  )
}
