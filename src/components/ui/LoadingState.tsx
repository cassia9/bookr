import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import Spinner from './Spinner'

interface LoadingStateProps {
  label?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

/** 全站共用的載入狀態，避免頁面各自手刻不同 spinner。 */
export default function LoadingState({ label = '載入中…', size = 'md', className }: LoadingStateProps) {
  return (
    <div className={cn('flex items-center justify-center gap-2 text-sm text-slate-400', className)} role="status" aria-live="polite">
      <Spinner size={size} tone="accent" />
      <span>{label}</span>
    </div>
  )
}

export function InlineLoading({ label = '載入中…', className }: Omit<LoadingStateProps, 'size'>) {
  return <LoadingState label={label} size="sm" className={cn('justify-start', className)} />
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('rounded-2xl bg-slate-100/80 animate-pulse', className)} />
}
