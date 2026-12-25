import { cn } from '../../lib/cn'

type Size = 'sm' | 'md' | 'lg'
type Tone = 'accent' | 'current' | 'inverse'

const SIZE_CLS: Record<Size, string> = {
  sm: 'w-4 h-4 border-2',
  md: 'w-6 h-6 border-2',
  lg: 'w-8 h-8 border-[3px]',
}

interface Props {
  size?: Size
  tone?: Tone
  className?: string
}

const TONE_CLS: Record<Tone, string> = {
  accent: 'border-[#DDECC8] border-t-[#78A83B]',
  current: 'border-current/25 border-t-current',
  inverse: 'border-white/35 border-t-white',
}

export default function Spinner({ size = 'md', tone = 'accent', className }: Props) {
  return (
    <div className={cn(
      'rounded-full animate-spin',
      TONE_CLS[tone],
      SIZE_CLS[size],
      className,
    )} />
  )
}

/** 整頁居中的 loading 狀態 */
export function PageSpinner() {
  return (
    <div className="flex justify-center py-16" role="status" aria-label="載入中">
      <Spinner size="md" tone="accent" />
    </div>
  )
}
