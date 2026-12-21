import { Gift, TicketPercent } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import Button from '../ui/Button'
import { cn } from '../../lib/cn'

export type TicketSection = 'products' | 'experiences'

export default function TicketTypeSegment({ active }: { active: TicketSection }) {
  const navigate = useNavigate()

  return (
    <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-100 p-1" aria-label="票券種類">
      <Button
        variant="ghost"
        size="sm"
        className={cn(active === 'products' && 'bg-white text-slate-900 shadow-sm hover:bg-white')}
        onClick={() => navigate('/admin/vouchers')}
      >
        <Gift size={14} /> 商品券
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={cn(active === 'experiences' && 'bg-white text-slate-900 shadow-sm hover:bg-white')}
        onClick={() => navigate('/admin/line-offers')}
      >
        <TicketPercent size={14} /> 體驗優惠券
      </Button>
    </div>
  )
}
