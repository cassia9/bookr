/**
 * ClientsPage — 客戶管理
 * 路由：/admin/clients
 *
 * 功能：
 * - 客戶列表（搜尋、分頁）
 * - 新增 / 編輯 / 軟刪除客戶
 * - 右側 Drawer 詳情：統計卡片 + 預約歷史
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Users, Plus, Phone, Mail, ChevronRight,
  CalendarDays, TrendingUp, Clock, ChevronDown,
  Check, X, DollarSign, FileText, Pencil, Trash2,
  Gift, TicketCheck,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { zhTW } from 'date-fns/locale/zh-TW'
import { supabase } from '@/lib/supabase'
import type { PostgrestError } from '@supabase/supabase-js'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import FormField from '@/components/ui/FormField'
import Textarea from '@/components/ui/Textarea'
import Select from '@/components/ui/Select'
import Modal from '@/components/ui/Modal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import Drawer from '@/components/ui/Drawer'
import Badge from '@/components/ui/Badge'
import SearchInput from '@/components/ui/SearchInput'
import Pagination from '@/components/ui/Pagination'
import Spinner from '@/components/ui/Spinner'
import { toast } from '@/components/ui/Snackbar'
import IconButton from '@/components/ui/IconButton'
import CustomerChannelIdentities from '@/components/clients/CustomerChannelIdentities'
import VoucherSaleModal from '@/components/vouchers/VoucherSaleModal'
import VoucherManageModal from '@/components/vouchers/VoucherManageModal'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { parseIntegerInput } from '@/lib/numeric-input'
import {
  getAvailableQuantity,
  getClientVouchers,
  getVoucherProducts,
  type ClientVoucherWithItems,
  type VoucherProductWithItems,
  type VoucherSaleWithRelations,
} from '@/lib/vouchers-api'
import type { ClientStat } from '@/types/database'

const PAGE_SIZE = 20

type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'

interface ClientBooking {
  id: string
  client_id: string
  practitioner_id: string
  service_id: string
  start_time: string
  end_time: string
  status: BookingStatus
  price: number
  notes: string | null
  buffer_minutes: number
  practitioner_name: string
  service_name: string
  service_duration: number
  voucher_status?: 'reserved' | 'redeemed' | 'released' | null
}

interface VoucherAdjustmentLog {
  id: string
  service_name: string
  quantity: number
  available_after: number
  reserved_after: number
  used_after: number
  reason: string | null
  actor_label: string
  created_at: string
}

// ── 狀態 Badge 設定 ──────────────────────────────────────────────────────────

const STATUS_CONFIG = {
  pending:   { label: '待確認', variant: 'amber'  as const },
  confirmed: { label: '已確認', variant: 'blue'   as const },
  completed: { label: '已完課', variant: 'green'  as const },
  cancelled: { label: '已取消', variant: 'red'    as const },
  no_show:   { label: '未到場', variant: 'slate'  as const },
}

// ── 格式化工具 ──────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return format(parseISO(iso), 'yyyy/MM/dd', { locale: zhTW })
}
function fmtDateTime(iso: string) {
  return format(parseISO(iso), 'yyyy/MM/dd HH:mm', { locale: zhTW })
}
function fmtMoney(n: number) {
  return `NT$${n.toLocaleString()}`
}

// ── 統計卡片 ────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, icon: Icon, color }: {
  label: string; value: string | number; sub?: string
  icon: React.ElementType; color: string
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-4 flex items-start gap-3">
      <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center shrink-0', color)}>
        <Icon size={16} strokeWidth={1.75} className="text-white" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-slate-400 font-medium">{label}</p>
        <p className="text-base font-bold text-slate-900 leading-tight mt-0.5 break-all">{value}</p>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  )
}

// ── 客戶表單（新增 / 編輯）────────────────────────────────────────────────────

interface ClientFormProps {
  storeId: string
  open: boolean
  onClose: () => void
  onSaved: () => void
  editing?: ClientStat | null
}

function ClientFormModal({ storeId, open, onClose, onSaved, editing }: ClientFormProps) {
  const isEdit = !!editing
  const [form, setForm] = useState({
    full_name: editing?.full_name ?? '',
    phone: editing?.phone ?? '',
    gender: editing?.gender ?? 'unknown' as 'male'|'female'|'unknown',
    notes: editing?.notes ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  function validate() {
    const e: Record<string, string> = {}
    if (!form.full_name.trim())  e.full_name = '請輸入客戶姓名'
    if (!form.phone.trim())      e.phone     = '請輸入電話號碼'
    else if (form.phone.trim().replace(/[-\s]/g, '').length < 6)
                                 e.phone     = '電話號碼至少 6 碼'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleSave() {
    if (!validate()) return
    if (!storeId) {
      toast.error('無法確認店家資料', '請重新整理後再試')
      return
    }
    setSaving(true)

    const payload = {
      full_name: form.full_name.trim(),
      phone:     form.phone.trim(),
      gender:    form.gender,
      notes:     form.notes.trim() || null,
      store_id:  storeId,
    }

    let error: PostgrestError | null

    if (isEdit) {
      ;({ error } = await supabase.from('clients').update(payload).eq('id', editing!.id))
    } else {
      ;({ error } = await supabase.from('clients').insert(payload))
    }

    setSaving(false)

    if (error) {
      if (error.code === '23505') {
        setErrors({ phone: '此電話號碼已有其他客戶使用' })
      } else {
        toast.error(isEdit ? '更新失敗' : '新增失敗', error.message)
      }
      return
    }

    toast.success(isEdit ? '客戶資料已更新' : '客戶已新增')
    onSaved()
  }

  const setField = (field: string, value: string) => {
    setForm(f => ({ ...f, [field]: value } as typeof f))
    setErrors(e => ({ ...e, [field]: '' }))
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? '編輯客戶' : '新增客戶'}
      size="sm"
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>取消</Button>
          <Button className="flex-1" loading={saving} onClick={handleSave}>
            {isEdit ? '儲存變更' : '新增客戶'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <FormField label="姓名" required error={errors.full_name}>
          <Input
            value={form.full_name}
            onChange={e => setField('full_name', e.target.value)}
            placeholder="例：王小美"
            error={!!errors.full_name}
            autoFocus
          />
        </FormField>

        <FormField label="電話" required error={errors.phone}>
          <Input
            value={form.phone}
            onChange={e => setField('phone', e.target.value)}
            placeholder="例：0912345678"
            error={!!errors.phone}
            prefix={<Phone size={14} className="text-slate-400" />}
          />
        </FormField>

        <FormField label="性別">
          <Select
            value={form.gender}
            onChange={v => setField('gender', v)}
            options={[
              { value: 'unknown', label: '未知' },
              { value: 'male',    label: '男' },
              { value: 'female',  label: '女' },
            ]}
          />
        </FormField>

        <FormField label="備注" hint="選填">
          <Textarea
            value={form.notes}
            onChange={e => setField('notes', e.target.value)}
            placeholder="過敏史、偏好、特殊需求…"
            rows={3}
          />
        </FormField>
      </div>
    </Modal>
  )
}

// ── 狀態操作設定 ────────────────────────────────────────────────────────────

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
const STATUS_ACTIONS: Partial<Record<BookingStatus, { label: string; next: BookingStatus; variant: BtnVariant; className?: string }[]>> = {
  pending: [
    { label: '確認預約', next: 'confirmed', variant: 'primary',   className: 'bg-indigo-500 hover:bg-indigo-600 shadow-indigo-200/50' },
    { label: '取消',     next: 'cancelled', variant: 'ghost',     className: 'text-red-500 hover:bg-red-50' },
  ],
  confirmed: [
    { label: '完課',   next: 'completed', variant: 'primary',   className: 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-200/50' },
    { label: '未到場', next: 'no_show',   variant: 'secondary' },
    { label: '取消',   next: 'cancelled', variant: 'ghost',     className: 'text-red-500 hover:bg-red-50' },
  ],
}

// ── 客戶商品券 ───────────────────────────────────────────────────────────────

function ClientVoucherSection({ client, active }: { client: ClientStat; active: boolean }) {
  const { isAdmin } = useAuth()
  const [vouchers, setVouchers] = useState<ClientVoucherWithItems[]>([])
  const [products, setProducts] = useState<VoucherProductWithItems[]>([])
  const [loading, setLoading] = useState(true)
  const [adjustmentLogs, setAdjustmentLogs] = useState<VoucherAdjustmentLog[]>([])
  const [saleOpen, setSaleOpen] = useState(false)
  const [manageVoucher, setManageVoucher] = useState<VoucherSaleWithRelations | null>(null)

  const load = useCallback(async () => {
    try {
      const [voucherData, productData] = await Promise.all([
        getClientVouchers(client.id),
        getVoucherProducts(),
      ])
      setVouchers(voucherData)
      setProducts(productData)

      const itemIds = voucherData.flatMap(voucher => voucher.client_voucher_items.map(item => item.id))
      if (itemIds.length) {
        const { data: ledgerData } = await supabase
          .from('voucher_ledger')
          .select('id, client_voucher_item_id, quantity, available_after, reserved_after, used_after, reason, actor_user_id, created_at')
          .in('client_voucher_item_id', itemIds)
          .eq('action', 'adjusted')
          .order('created_at', { ascending: false })

        const actorIds = [...new Set((ledgerData ?? [])
          .map(entry => entry.actor_user_id)
          .filter((id): id is string => Boolean(id)))]
        const { data: actors } = actorIds.length
          ? await supabase.from('users').select('id, full_name, email').in('id', actorIds)
          : { data: [] as Array<{ id: string; full_name: string; email: string }> }
        const actorMap = new Map((actors ?? []).map(actor => [actor.id, actor.full_name || actor.email]))
        const itemMap = new Map(voucherData.flatMap(voucher => (
          voucher.client_voucher_items.map(item => [item.id, item.service_name_snapshot] as const)
        )))
        setAdjustmentLogs((ledgerData ?? []).map(entry => ({
          id: entry.id,
          service_name: itemMap.get(entry.client_voucher_item_id) ?? '商品券課程',
          quantity: entry.quantity,
          available_after: entry.available_after,
          reserved_after: entry.reserved_after,
          used_after: entry.used_after,
          reason: entry.reason,
          actor_label: actorMap.get(entry.actor_user_id ?? '') ?? '系統管理員',
          created_at: entry.created_at,
        })))
      } else {
        setAdjustmentLogs([])
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '操作失敗'
      toast.error('無法載入客戶商品券', message)
    } finally {
      setLoading(false)
    }
  }, [client.id])

  useEffect(() => {
    if (!active) return
    const frame = window.requestAnimationFrame(() => { void load() })
    return () => window.cancelAnimationFrame(frame)
  }, [active, load])

  const today = new Date().toLocaleDateString('en-CA')
  const usableVouchers = vouchers.filter(voucher => (
    voucher.status === 'active'
    && (!voucher.expires_on || voucher.expires_on >= today)
    && voucher.client_voucher_items.some(item => getAvailableQuantity(item) > 0)
  ))
  const accountingVouchers = vouchers.filter(voucher => voucher.status === 'active')
  const purchasedSessions = accountingVouchers.reduce((sum, voucher) => (
    sum + voucher.client_voucher_items.reduce((itemSum, item) => itemSum + item.total_quantity, 0)
  ), 0)
  const usedSessions = accountingVouchers.reduce((sum, voucher) => (
    sum + voucher.client_voucher_items.reduce((itemSum, item) => itemSum + item.used_quantity, 0)
  ), 0)
  const unusedSessions = Math.max(purchasedSessions - usedSessions, 0)
  const availableSessions = usableVouchers.reduce((sum, voucher) => (
    sum + voucher.client_voucher_items.reduce(
      (itemSum, item) => itemSum + getAvailableQuantity(item),
      0,
    )
  ), 0)
  const activeProducts = products.filter(product => product.active && !product.deleted_at)

  return (
    <div className="rounded-2xl border border-[#DDE8CB] bg-[#F8FAF4] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#668B32]">
            <Gift size={14} /> 商品券
          </p>
          <div className="mt-1 flex items-baseline gap-3 font-mono text-sm font-bold text-slate-900">
            <span>已使用 {usedSessions} 堂</span>
            <span className="text-slate-300">＋</span>
            <span>未使用 {unusedSessions} 堂</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">合計購買 {purchasedSessions} 堂 · 目前可預約 {availableSessions} 堂</p>
        </div>
        <Button
          size="sm"
          onClick={() => setSaleOpen(true)}
          disabled={!activeProducts.length}
        >
          <TicketCheck size={14} /> 登記購買
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-5"><Spinner size="sm" /></div>
      ) : usableVouchers.length ? (
        <div className="mt-4 space-y-2 border-t border-[#DDE8CB] pt-3">
          {usableVouchers.map(voucher => {
            const remaining = voucher.client_voucher_items.reduce(
              (sum, item) => sum + getAvailableQuantity(item),
              0,
            )
            const reserved = voucher.client_voucher_items.reduce(
              (sum, item) => sum + item.reserved_quantity,
              0,
            )
            return (
              <div key={voucher.id} className="rounded-xl bg-white px-3 py-2.5 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-medium text-slate-800">{voucher.product_name_snapshot}</p>
                  <span className="shrink-0 font-mono text-xs font-semibold text-[#668B32]">
                    已用 {voucher.client_voucher_items.reduce((sum, item) => sum + item.used_quantity, 0)} · 未用 {Math.max(
                      voucher.client_voucher_items.reduce((sum, item) => sum + item.total_quantity, 0)
                        - voucher.client_voucher_items.reduce((sum, item) => sum + item.used_quantity, 0),
                      0,
                    )}
                  </span>
                </div>
                <div className="mt-1 flex items-end justify-between gap-2">
                  <p className="text-[11px] text-slate-400">
                    {reserved > 0 ? `${reserved} 堂已預約 · ` : ''}{remaining} 堂目前可預約 · {' '}
                    {voucher.expires_on ? `有效至 ${voucher.expires_on}` : '永久有效'}
                  </p>
                  {isAdmin && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setManageVoucher({
                        ...voucher,
                        clients: { id: client.id, full_name: client.full_name, phone: client.phone },
                      })}
                    >
                      調整堂數
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="mt-4 border-t border-[#DDE8CB] pt-3 text-xs text-slate-400">
          尚無可使用商品券{!activeProducts.length && '，請先到商品券頁建立方案'}
        </p>
      )}

      {adjustmentLogs.length > 0 && (
        <div className="mt-4 border-t border-[#DDE8CB] pt-3">
          <p className="text-xs font-semibold text-slate-600">手動調整紀錄</p>
          <div className="mt-2 space-y-2">
            {adjustmentLogs.map(log => (
              <div key={log.id} className="rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-2 text-[11px] text-slate-600">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">{log.service_name} · {log.reason ?? `調整 ${log.quantity} 堂`}</span>
                  <span className="shrink-0 text-slate-400">{fmtDateTime(log.created_at)}</span>
                </div>
                <p className="mt-1 text-slate-400">
                  操作人：{log.actor_label} · 調整後可用 {log.available_after} 堂 · 已預約 {log.reserved_after} 堂 · 已使用 {log.used_after} 堂
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {saleOpen && (
        <VoucherSaleModal
          open
          initialProduct={null}
          initialClientId={client.id}
          products={products}
          clients={[{ id: client.id, full_name: client.full_name, phone: client.phone }]}
          onClose={() => setSaleOpen(false)}
          onSaved={() => { setSaleOpen(false); void load() }}
        />
      )}
      {manageVoucher && (
        <VoucherManageModal
          open
          sale={manageVoucher}
          onClose={() => setManageVoucher(null)}
          onChanged={() => { setManageVoucher(null); void load() }}
        />
      )}
    </div>
  )
}

// ── 客戶詳情 Drawer ───────────────────────────────────────────────────────────

interface ClientDrawerProps {
  client: ClientStat | null
  open: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onStatsRefresh: () => void
}

function ClientDrawer({ client, open, onClose, onEdit, onDelete, onStatsRefresh }: ClientDrawerProps) {
  const [bookings,    setBookings]    = useState<ClientBooking[]>([])
  const [loading,     setLoading]     = useState(Boolean(client))
  const [expandedId,  setExpandedId]  = useState<string | null>(null)
  // 每筆預約的 local edit state: bookingId → {price, notes}
  const [editMap,     setEditMap]     = useState<Record<string, { price: string; notes: string }>>({})
  const [priceErrors, setPriceErrors] = useState<Record<string, string>>({})
  const [savingId,    setSavingId]    = useState<string | null>(null)
  const [voucherLoadError, setVoucherLoadError] = useState(false)
  // cancel inline confirm
  const [cancelTarget, setCancelTarget] = useState<string | null>(null)
  const notesTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const loadBookings = useCallback(() => {
    if (!client) return
    supabase
      .rpc('get_client_bookings', { p_client_id: client.id })
      .then(async ({ data, error }) => {
        setVoucherLoadError(false)
        if (!error) {
          const list = (data as ClientBooking[]) ?? []
          const bookingIds = list.map(booking => booking.id)
          const redemptionMap = new Map<string, ClientBooking['voucher_status']>()
          if (bookingIds.length) {
            const { data: redemptionRows, error: redemptionError } = await supabase
              .from('voucher_redemptions')
              .select('booking_id, status, created_at')
              .in('booking_id', bookingIds)
              .order('created_at', { ascending: false })
            setVoucherLoadError(Boolean(redemptionError))
            for (const row of redemptionRows ?? []) {
              if (!redemptionMap.has(row.booking_id)) {
                redemptionMap.set(row.booking_id, row.status as ClientBooking['voucher_status'])
              }
            }
          } else {
            setVoucherLoadError(false)
          }
          const enrichedList = list.map(booking => ({
            ...booking,
            voucher_status: redemptionMap.get(booking.id) ?? null,
          }))
          setBookings(enrichedList)
          // 初始化 editMap（不覆蓋用戶正在編輯的）
          setEditMap(prev => {
            const next = { ...prev }
            enrichedList.forEach(b => {
              if (!next[b.id]) {
                next[b.id] = { price: String(b.price), notes: b.notes ?? '' }
              }
            })
            return next
          })
        }
        setLoading(false)
      })
  }, [client])

  useEffect(() => {
    if (!open || !client) return
    loadBookings()
  }, [open, client, loadBookings])

  // 更新預約狀態
  async function updateStatus(bookingId: string, newStatus: BookingStatus) {
    setSavingId(bookingId)
    const { error } = await supabase
      .from('bookings')
      .update({ status: newStatus })
      .eq('id', bookingId)

    if (error) {
      toast.error('更新失敗', error.message)
    } else {
      toast.success('狀態已更新')
      setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, status: newStatus } : b))
      if (newStatus === 'completed' || newStatus === 'cancelled' || newStatus === 'no_show') {
        setExpandedId(null)
        onStatsRefresh()
      }
    }
    setSavingId(null)
    setCancelTarget(null)
  }

  // 更新價格（blur 儲存）
  async function savePrice(bookingId: string) {
    const raw = editMap[bookingId]?.price ?? '0'
    const newPrice = parseIntegerInput(raw)
    if (newPrice === null || newPrice > 999999) {
      setPriceErrors(current => ({
        ...current,
        [bookingId]: '價格必須是 0–999,999 之間的整數',
      }))
      return
    }
    setPriceErrors(current => ({ ...current, [bookingId]: '' }))
    const original = bookings.find(b => b.id === bookingId)?.price ?? 0
    if (newPrice === original) {
      setEditMap(prev => ({ ...prev, [bookingId]: { ...prev[bookingId], price: String(newPrice) } }))
      return
    }

    setSavingId(bookingId)
    const { error } = await supabase
      .from('bookings')
      .update({ price: newPrice })
      .eq('id', bookingId)

    if (error) {
      toast.error('儲存失敗', error.message)
      setEditMap(prev => ({ ...prev, [bookingId]: { ...prev[bookingId], price: String(original) } }))
    } else {
      setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, price: newPrice } : b))
      onStatsRefresh()
    }
    setSavingId(null)
  }

  // 更新備注（debounce 1.5s 自動儲存）
  function handleNotesChange(bookingId: string, value: string) {
    setEditMap(prev => ({ ...prev, [bookingId]: { ...prev[bookingId], notes: value } }))
    clearTimeout(notesTimers.current[bookingId])
    notesTimers.current[bookingId] = setTimeout(async () => {
      const { error } = await supabase
        .from('bookings')
        .update({ notes: value || null })
        .eq('id', bookingId)
      if (!error) {
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, notes: value || null } : b))
      }
    }, 1500)
  }

  if (!client) return null

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={client.full_name}
      subtitle={client.phone}
      width="md"
      headerActions={
        <>
          <IconButton icon={Pencil} label="編輯資料" onClick={onEdit} />
          <IconButton icon={Trash2} label="刪除客戶" variant="danger" onClick={onDelete} />
        </>
      }
    >
      <div className="space-y-6 px-4 py-5 sm:px-6">

        {/* 聯絡資訊 */}
        <div className="space-y-1.5">
          {client.email && (
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <Mail size={13} className="text-slate-400 shrink-0" />
              {client.email}
            </div>
          )}
          {client.notes && (
            <div className="bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5 text-sm text-amber-800 leading-relaxed mt-2">
              {client.notes}
            </div>
          )}
          <p className="text-xs text-slate-400 pt-1">
            客戶建立：{fmtDate(client.created_at)}
          </p>
        </div>

        <CustomerChannelIdentities
          key={client.id}
          clientId={client.id}
          active={open}
        />

        <ClientVoucherSection client={client} active={open} />

        {/* 統計卡片 */}
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">消費統計</p>
          <div className="grid grid-cols-2 gap-2">
            <StatCard
              label="累計預約"
              value={`${client.booking_count} 次`}
              sub={client.completed_count > 0 ? `完課 ${client.completed_count} 次` : undefined}
              icon={CalendarDays}
              color="bg-indigo-500"
            />
            <StatCard
              label="總消費"
              value={fmtMoney(client.total_spent)}
              sub={client.avg_spent > 0 ? `平均 ${fmtMoney(client.avg_spent)}` : undefined}
              icon={TrendingUp}
              color="bg-emerald-500"
            />
            {client.first_booking_at && (
              <StatCard
                label="首次預約"
                value={fmtDate(client.first_booking_at)}
                icon={CalendarDays}
                color="bg-slate-400"
              />
            )}
            {client.last_booking_at && (
              <StatCard
                label="最後預約"
                value={fmtDate(client.last_booking_at)}
                icon={Clock}
                color="bg-slate-400"
              />
            )}
          </div>
        </div>

        {/* 預約歷史 */}
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
            預約紀錄
            {bookings.length > 0 && (
              <span className="ml-1.5 font-normal text-slate-400 normal-case">
                共 {bookings.length} 筆
              </span>
            )}
          </p>

          {loading ? (
            <div className="flex justify-center py-8">
              <Spinner size="sm" />
            </div>
          ) : bookings.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <CalendarDays size={28} className="mx-auto mb-2 text-slate-200" />
              <p className="text-sm">尚無預約紀錄</p>
            </div>
          ) : (
            <div className="space-y-2">
              {bookings.map(b => {
                const cfg       = STATUS_CONFIG[b.status]
                const isExpanded = expandedId === b.id
                const isEditable = b.status === 'pending' || b.status === 'confirmed'
                const actions    = STATUS_ACTIONS[b.status]
                const edit       = editMap[b.id] ?? { price: String(b.price), notes: b.notes ?? '' }
                const isSaving   = savingId === b.id

                return (
                  <div
                    key={b.id}
                    className={cn(
                      'rounded-xl border transition-colors',
                      isExpanded
                        ? 'bg-white border-indigo-200 shadow-sm'
                        : 'bg-slate-50 border-slate-100 hover:border-slate-200',
                    )}
                  >
                    {/* 收合列 — 點擊切換展開 */}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : b.id)}
                      className="w-full text-left px-3.5 py-3 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{b.service_name}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {fmtDateTime(b.start_time)} · {b.practitioner_name}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex flex-col items-end gap-1">
                          <Badge variant={cfg.variant}>{cfg.label}</Badge>
                          {b.voucher_status && (
                            <Badge variant={b.voucher_status === 'redeemed' ? 'green' : b.voucher_status === 'reserved' ? 'indigo' : 'slate'}>
                              {b.voucher_status === 'redeemed' ? '商品券已核銷' : b.voucher_status === 'reserved' ? '商品券已預約' : '商品券已釋放'}
                            </Badge>
                          )}
                          <span className="text-xs font-semibold text-slate-600">
                            {b.price > 0 ? fmtMoney(b.price) : '免費'}
                          </span>
                        </div>
                        <ChevronDown
                          size={14}
                          className={cn(
                            'text-slate-400 transition-transform shrink-0',
                            isExpanded && 'rotate-180',
                          )}
                        />
                      </div>
                    </button>

                    {/* 展開內容 */}
                    {isExpanded && (
                      <div className="border-t border-slate-100 px-3.5 py-3 space-y-3">

                        {/* 服務詳情 */}
                        <p className="text-xs text-slate-500">
                          時長：{b.service_duration} 分鐘
                          {b.buffer_minutes > 0 && ` · 緩衝 ${b.buffer_minutes} 分鐘`}
                        </p>

                        {voucherLoadError && (
                          <p className="text-xs text-amber-600">商品券使用狀態暫時無法載入</p>
                        )}

                        {/* 價格 */}
                        {isEditable ? (
                          <FormField label="價格（NT$）" error={priceErrors[b.id]} disabled={isSaving}>
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={edit.price}
                              prefix={<DollarSign size={14} />}
                              onChange={e => {
                                setEditMap(prev => ({
                                  ...prev,
                                  [b.id]: { ...prev[b.id], price: e.target.value },
                                }))
                                setPriceErrors(current => ({ ...current, [b.id]: '' }))
                              }}
                              onBlur={() => savePrice(b.id)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') e.currentTarget.blur()
                              }}
                              error={Boolean(priceErrors[b.id])}
                              disabled={isSaving}
                            />
                          </FormField>
                        ) : (
                          <div className="flex items-center gap-1.5 text-sm text-slate-700">
                            <DollarSign size={13} className="text-slate-400" />
                            {b.price > 0 ? fmtMoney(b.price) : '免費'}
                          </div>
                        )}

                        {/* 備注 */}
                        {isEditable ? (
                          <FormField label="備注" hint="1.5 秒後自動儲存" disabled={isSaving}>
                            <Textarea
                              value={edit.notes}
                              onChange={e => handleNotesChange(b.id, e.target.value)}
                              disabled={isSaving}
                              rows={2}
                              placeholder="輸入備注…"
                            />
                          </FormField>
                        ) : b.notes ? (
                          <div className="flex gap-1.5 text-xs text-slate-500 italic">
                            <FileText size={12} className="text-slate-300 shrink-0 mt-0.5" />
                            {b.notes}
                          </div>
                        ) : null}

                        {/* 狀態操作按鈕 */}
                        {actions && (
                          <div>
                            {cancelTarget === b.id ? (
                              <div className="bg-red-50 border border-red-200 rounded-2xl px-3 py-2.5">
                                <p className="text-xs text-red-700 mb-2 font-medium">確定要取消這筆預約？</p>
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    className="flex-1"
                                    loading={isSaving}
                                    onClick={() => updateStatus(b.id, 'cancelled')}
                                  >
                                    <Check size={12} /> 確定取消
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    className="flex-1"
                                    onClick={() => setCancelTarget(null)}
                                  >
                                    <X size={12} /> 算了
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {actions.map(action => (
                                  <Button
                                    key={action.next}
                                    size="sm"
                                    variant={action.variant}
                                    className={action.className}
                                    disabled={isSaving}
                                    onClick={() => {
                                      if (action.next === 'cancelled') {
                                        setCancelTarget(b.id)
                                      } else {
                                        updateStatus(b.id, action.next)
                                      }
                                    }}
                                  >
                                    {isSaving ? '…' : action.label}
                                  </Button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

      </div>
    </Drawer>
  )
}

// ── 主頁面 ───────────────────────────────────────────────────────────────────

export default function ClientsPage() {
  const { profile } = useAuth()
  const storeId = profile?.store_id ?? ''
  const [clients,  setClients]  = useState<ClientStat[]>([])
  const [lineProfiles, setLineProfiles] = useState<Record<string, { displayName: string | null; avatarUrl: string | null }>>({})
  const [loading,  setLoading]  = useState(true)
  const [search,   setSearch]   = useState('')
  const [page,     setPage]     = useState(1)

  // Modal / Drawer 狀態
  const [addOpen,       setAddOpen]       = useState(false)
  const [editingClient, setEditingClient] = useState<ClientStat | null>(null)
  const [drawerClient,  setDrawerClient]  = useState<ClientStat | null>(null)
  const [drawerOpen,    setDrawerOpen]    = useState(false)
  const [deleteTarget,  setDeleteTarget]  = useState<ClientStat | null>(null)
  const [deleting,      setDeleting]      = useState(false)

  const loadClients = useCallback(async () => {
    if (!storeId) return
    const [clientsResult, identitiesResult] = await Promise.all([
      supabase
        .from('client_stats')
        .select('*')
        .eq('store_id', storeId)
        .order('created_at', { ascending: false }),
      supabase
        .from('customer_channel_identities')
        .select('client_id, display_name, avatar_url')
        .eq('channel', 'line')
        .is('deleted_at', null),
    ])

    if (clientsResult.error) {
      toast.error('無法載入客戶資料', clientsResult.error.message)
    } else {
      setClients((clientsResult.data as ClientStat[]) ?? [])
    }

    if (!identitiesResult.error) {
      const profiles = Object.fromEntries(
        (identitiesResult.data ?? []).map(identity => [
          identity.client_id,
          {
            displayName: identity.display_name,
            avatarUrl: identity.avatar_url,
          },
        ]),
      )
      setLineProfiles(profiles)
    }
    setLoading(false)
  }, [storeId])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void loadClients() })
    return () => window.cancelAnimationFrame(frame)
  }, [loadClients])

  // 本地搜尋過濾
  const filtered = clients.filter(c => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      c.full_name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.email ?? '').toLowerCase().includes(q)
    )
  })

  // 分頁
  const totalPages  = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const paged       = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  // 全站統計
  const totalSpent    = clients.reduce((s, c) => s + c.total_spent, 0)
  const totalBookings = clients.reduce((s, c) => s + c.completed_count, 0)

  function openDrawer(client: ClientStat) {
    setDrawerClient(client)
    setDrawerOpen(true)
  }

  function handleEdit(client: ClientStat) {
    setEditingClient(client)
    setDrawerOpen(false)
  }

  function handleDelete(client: ClientStat) {
    setDeleteTarget(client)
    setDrawerOpen(false)
  }

  async function confirmDelete() {
    if (!deleteTarget || !storeId || deleting) return
    setDeleting(true)

    const { data: deletedClient, error } = await supabase
      .from('clients')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', deleteTarget.id)
      .eq('store_id', storeId)
      .select('id')
      .maybeSingle()

    if (error) {
      toast.error('刪除失敗', error.message)
      setDeleting(false)
      return
    }

    if (!deletedClient) {
      toast.error('刪除失敗', '找不到可刪除的客戶，請重新整理後再試。')
      setDeleting(false)
      return
    }

    toast.success('客戶已刪除', deleteTarget.full_name)
    setDeleteTarget(null)
    setDrawerOpen(false)
    setDrawerClient(null)
    setDeleting(false)
    await loadClients()
  }

  function handleSaved() {
    setAddOpen(false)
    setEditingClient(null)
    loadClients()
    // 若是編輯已選中的客戶，重新載入 Drawer
    if (drawerClient && editingClient?.id === drawerClient.id) {
      setDrawerOpen(false)
    }
  }

  return (
    <div className="h-full flex flex-col bg-slate-50">

      {/* 頁首 */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-8 sm:py-5">
        <div className="flex items-start justify-between gap-3 sm:items-center">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Users size={20} className="text-slate-600" />
              客戶管理
            </h1>
            <p className="mt-0.5 truncate text-sm text-slate-400">
              共 {clients.length} 位客戶
              {totalBookings > 0 && ` · ${totalBookings} 次完課 · 總消費 ${fmtMoney(totalSpent)}`}
            </p>
          </div>
          <Button className="shrink-0" onClick={() => setAddOpen(true)}>
            <Plus size={15} strokeWidth={2} />
            <span className="hidden sm:inline">新增客戶</span>
            <span className="sm:hidden">新增</span>
          </Button>
        </div>
      </div>

      {/* 搜尋列 */}
      <div className="shrink-0 px-4 py-3 sm:px-8 sm:py-4">
        <div className="max-w-sm sm:max-w-md">
          <SearchInput
            value={search}
            onChange={value => {
              setSearch(value)
              setPage(1)
            }}
            placeholder="搜尋姓名、電話或 Email…"
          />
        </div>
      </div>

      {/* 表格區 */}
      <div className="flex-1 overflow-auto px-4 pb-6 sm:px-8">
        {loading ? (
          <div className="flex items-center justify-center h-48">
            <Spinner size="lg" />
          </div>
        ) : paged.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center">
            <Users size={40} className="mx-auto mb-3 text-slate-200" />
            <p className="text-slate-500 font-medium">
              {search ? `找不到符合「${search}」的客戶` : '尚無客戶資料'}
            </p>
            {!search && (
              <Button className="mt-4" onClick={() => setAddOpen(true)}>
                <Plus size={15} /> 新增第一位客戶
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {paged.map(client => {
                const lineProfile = lineProfiles[client.id]
                return (
                  <button
                    key={client.id}
                    type="button"
                    onClick={() => openDrawer(client)}
                    className={cn(
                      'w-full rounded-[22px] border bg-white p-4 text-left shadow-sm transition active:scale-[0.99]',
                      drawerClient?.id === client.id ? 'border-violet-200 bg-violet-50/40' : 'border-slate-200',
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {lineProfile?.avatarUrl ? (
                        <img
                          src={lineProfile.avatarUrl}
                          alt="LINE 頭像"
                          className="h-11 w-11 shrink-0 rounded-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100">
                          <span className="text-base font-bold text-slate-600">{client.full_name[0]}</span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-bold text-slate-900">{client.full_name}</p>
                          {lineProfile && <Badge variant="green">LINE</Badge>}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-slate-500">
                          <Phone size={12} /> {client.phone}
                        </p>
                        {(lineProfile?.displayName || client.notes) && (
                          <p className="mt-1.5 line-clamp-1 text-xs text-slate-400">
                            {lineProfile?.displayName || client.notes}
                          </p>
                        )}
                      </div>
                      <ChevronRight size={18} className="mt-3 shrink-0 text-slate-300" />
                    </div>

                    <div className="mt-4 grid grid-cols-3 divide-x divide-slate-100 rounded-2xl bg-slate-50 px-2 py-3">
                      <div className="px-2">
                        <p className="font-mono text-base font-bold tabular-nums text-slate-900">{client.booking_count}</p>
                        <p className="text-[10px] text-slate-400">累計預約</p>
                      </div>
                      <div className="px-2">
                        <p className="font-mono text-base font-bold tabular-nums text-emerald-700">{client.completed_count}</p>
                        <p className="text-[10px] text-slate-400">已完課</p>
                      </div>
                      <div className="min-w-0 px-2">
                        <p className="truncate font-mono text-sm font-bold tabular-nums text-slate-900">
                          {client.last_booking_at ? fmtDate(client.last_booking_at).slice(5) : '—'}
                        </p>
                        <p className="text-[10px] text-slate-400">最後預約</p>
                      </div>
                    </div>
                  </button>
                )
              })}

              {totalPages > 1 && (
                <div className="flex justify-center pt-1">
                  <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
                </div>
              )}
            </div>

            <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white md:block">
              <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">姓名</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">電話</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide hidden md:table-cell">Email</th>
                  <th className="text-right px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">預約 / 完課</th>
                  <th className="text-right px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide hidden lg:table-cell">總消費</th>
                  <th className="text-right px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide hidden lg:table-cell">最後預約</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {paged.map((client, i) => {
                  const lineProfile = lineProfiles[client.id]
                  return (
                  <tr
                    key={client.id}
                    onClick={() => openDrawer(client)}
                    className={cn(
                      'group cursor-pointer transition-colors hover:bg-slate-50',
                      i < paged.length - 1 && 'border-b border-slate-50',
                      drawerClient?.id === client.id && 'bg-indigo-50/60',
                    )}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        {/* Avatar */}
                        {lineProfile?.avatarUrl ? (
                          <img
                            src={lineProfile.avatarUrl}
                            alt="LINE 頭像"
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center shrink-0">
                            <span className="text-sm font-semibold text-slate-600">
                              {client.full_name[0]}
                            </span>
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-medium text-slate-900">{client.full_name}</p>
                            {lineProfile && <Badge variant="green">LINE</Badge>}
                          </div>
                          {lineProfile?.displayName ? (
                            <p className="text-xs text-green-600 truncate max-w-[160px]">{lineProfile.displayName}</p>
                          ) : client.notes && (
                            <p className="text-xs text-slate-400 truncate max-w-[160px]">{client.notes}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-sm text-slate-600 font-mono">{client.phone}</span>
                    </td>
                    <td className="px-5 py-3.5 hidden md:table-cell">
                      <span className="text-sm text-slate-500">{client.email ?? '—'}</span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <span className="text-sm font-medium text-slate-900">{client.booking_count}</span>
                      <span className="text-xs text-slate-400 ml-1">/ {client.completed_count}</span>
                    </td>
                    <td className="px-5 py-3.5 text-right hidden lg:table-cell">
                      <span className="text-sm font-semibold text-slate-900">
                        {client.total_spent > 0 ? fmtMoney(client.total_spent) : '—'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right hidden lg:table-cell">
                      <span className="text-sm text-slate-500">
                        {client.last_booking_at ? fmtDate(client.last_booking_at) : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <ChevronRight
                        size={16}
                        className={cn(
                          'text-slate-300 transition-colors',
                          'group-hover:text-slate-500',
                          drawerClient?.id === client.id && 'text-indigo-400',
                        )}
                      />
                    </td>
                  </tr>
                  )
                })}
              </tbody>
              </table>

              {/* 分頁 */}
              {totalPages > 1 && (
                <div className="flex justify-end border-t border-slate-100 px-5 py-3">
                  <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* 新增客戶 Modal */}
      {addOpen && (
        <ClientFormModal
          storeId={storeId}
          open
          onClose={() => setAddOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {/* 編輯客戶 Modal */}
      {editingClient && (
        <ClientFormModal
          storeId={storeId}
          open
          onClose={() => setEditingClient(null)}
          onSaved={handleSaved}
          editing={editingClient}
        />
      )}

      {/* 刪除確認 */}
      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="確認刪除客戶"
        description={
          deleteTarget
            ? deleteTarget.upcoming_count > 0
              ? `${deleteTarget.full_name} 目前有 ${deleteTarget.upcoming_count} 筆未來預約，刪除後預約仍保留但客戶資料將無法恢復。確認刪除？`
              : `刪除後 ${deleteTarget.full_name} 的客戶資料將無法恢復，歷史預約紀錄將保留。`
            : ''
        }
        confirmLabel="確認刪除"
      />

      {/* 客戶詳情 Drawer */}
      <ClientDrawer
        key={drawerClient?.id ?? 'empty-client'}
        client={drawerClient}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onEdit={() => handleEdit(drawerClient!)}
        onDelete={() => handleDelete(drawerClient!)}
        onStatsRefresh={loadClients}
      />

    </div>
  )
}
