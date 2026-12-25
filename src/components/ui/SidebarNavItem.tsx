import { NavLink } from 'react-router-dom'
import type { ElementType } from 'react'
import { cn } from '../../lib/cn'

interface Props {
  to: string
  icon: ElementType
  label: string
  onClick?: () => void
}

/**
 * SidebarNavItem — 側欄導覽項目
 *
 * 樣式：B · 左側光條
 *   Active  — 2.5px accent 左邊框 + accent-lightest → transparent 漸層背景 + accent-hover 文字
 *   Hover   — accent 背景 + accent-hover 文字
 *   Default — 透明背景 + slate-500 文字
 *   Focus   — accent focus ring（僅鍵盤觸發）
 */
export default function SidebarNavItem({ to, icon: Icon, label, onClick }: Props) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) => cn(
        'flex items-center gap-3 py-2.5 pr-3 text-sm font-medium transition-colors rounded-r-lg',
        'outline-none focus-visible:ring-2 focus-visible:ring-[#78A83B] focus-visible:ring-inset',
        isActive
          ? [
              'border-l-[2.5px] border-[#78A83B] pl-[9.5px]',
              'bg-gradient-to-r from-[#F1F7E8] to-transparent',
              'text-[#648F2F]',
            ]
          : [
              'border-l-[2.5px] border-transparent pl-[9.5px]',
              'text-slate-500',
              'hover:bg-[#F1F7E8] hover:text-[#648F2F]',
            ],
      )}
    >
      {({ isActive }) => (
        <>
          <Icon
            size={17}
            strokeWidth={1.75}
            className={cn(
              'shrink-0 transition-colors',
              isActive ? 'text-[#78A83B]' : 'text-slate-400 group-hover:text-[#78A83B]',
            )}
          />
          {label}
        </>
      )}
    </NavLink>
  )
}
