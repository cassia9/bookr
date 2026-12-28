/**
 * 新增 / 編輯預約 Modal — 共用元件
 * 可從行事曆、客戶管理等多處開啟
 * 使用 upsert_booking RPC 做衝突檢查 + 原子寫入
 */
import { useCallback, useState, useEffect, useMemo, useRef } from 'react'
import { addWeeks, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { AlertTriangle, CalendarClock, Clock, Timer, DollarSign, Repeat2, TicketCheck } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import Textarea from '../ui/Textarea'
import Select from '../ui/Select'
import ClientCombobox from '../ui/ClientCombobox'
import DatePicker from '../ui/DatePicker'
import TimePicker from '../ui/TimePicker'
import Toggle from '../ui/Toggle'
import Input from '../ui/Input'
import { toast } from '../ui/Snackbar'
import { parseIntegerInput } from '../../lib/numeric-input'
import type { Practitioner, Client, Service } from '../../types/database'
import {
  getEligibleClientVoucherItems,
  type EligibleVoucherItem,
} from '../../lib/vouchers-api'
import { getPublicStoreClosures, type PublicStoreClosure } from '../../lib/store-closures-api'

/** 取得當下最近的下一個 15 分鐘時段，上限 23:45 */
// eslint-disable-next-line react-refresh/only-export-components
export function nearestSlot(): string {
  const now = new Date()
  const h = now.getHours()
  const m = now.getMinutes()
  const nextM = Math.ceil((m + 1) / 15) * 15
  if (h === 23 && nextM >= 60) return '23:45'
  const slotH = nextM >= 60 ? Math.min(h + 1, 23) : Math.min(h, 23)
  const slotM = nextM >= 60 ? 0 : nextM
  if (slotH === 23 && slotM > 45) return '23:45'
  return `${String(slotH).padStart(2, '0')}:${String(slotM).padStart(2, '0')}`
}

/** 編輯模式傳入的現有預約資料 */
export interface InitialBooking {
  id: string
  client_id: string
  practitioner_id: string
  service_id: string
  start_time: string    // ISO string
  notes: string | null
  buffer_minutes?: number
  price?: number
}

interface Props {
  storeId: string
  open: boolean
  onClose: () => void
  onSaved: () => void
  practitioners: Practitioner[]
  clients: Client[]
  services: Service[]
  onRefreshClients: () => void
  /** 'create'（預設）或 'edit'（更新現有預約） */
  mode?: 'create' | 'edit'
  /** 編輯模式：帶入現有預約資料 */
  initialBooking?: InitialBooking
  /** 預填客戶（從客戶管理頁開啟時帶入） */
  initialClientId?: string
  /** 預填從業人員（從甘特圖格子點擊時帶入） */
  initialPractitionerId?: string
  /** 預填日期，格式 'yyyy-MM-dd' */
  initialDate?: string
  /** 預填時間，格式 'HH:mm' */
  initialTime?: string
  /** 預設緩衝時間（來自店家設定） */
  defaultBufferMinutes?: number
}

interface BookingConflict {
  start_time: string
  end_time: string
  buffer_minutes: number
  client_name: string
  service_name: string
}

interface BookingMutationResult {
  ok: boolean
  error?: string
  id?: string
  conflict?: BookingConflict
  occurrence_index?: number
  occurrence_start?: string
  affected_count?: number
}

type RecurrenceEndMode = 'count' | 'until'
type OverrideContext = 'store_closure' | 'practitioner_unavailable'

function recurrenceCount(
  startDate: string,
  intervalWeeks: number,
  endMode: RecurrenceEndMode,
  count: number,
  untilDate: string,
) {
  if (endMode === 'count') return count
  if (!startDate || !untilDate) return 0
  const start = new Date(`${startDate}T12:00:00`)
  const until = new Date(`${untilDate}T12:00:00`)
  return Math.floor(differenceInCalendarDays(until, start) / (intervalWeeks * 7)) + 1
}

export default function NewBookingModal({
  storeId,
  open, onClose, onSaved,
  practitioners, clients, services, onRefreshClients,
  mode = 'create', initialBooking,
  initialClientId, initialPractitionerId, initialDate, initialTime,
  defaultBufferMinutes = 30,
}: Props) {
  const makeEmpty = useCallback(() => {
    if (mode === 'edit' && initialBooking) {
      return {
        client_id:       initialBooking.client_id,
        practitioner_id: initialBooking.practitioner_id,
        service_id:      initialBooking.service_id,
        date:            format(parseISO(initialBooking.start_time), 'yyyy-MM-dd'),
        time:            format(parseISO(initialBooking.start_time), 'HH:mm'),
        notes:           initialBooking.notes ?? '',
        buffer_minutes:  initialBooking.buffer_minutes ?? defaultBufferMinutes,
        price:           initialBooking.price === undefined ? '' : String(initialBooking.price),
      }
    }
    return {
      client_id:       initialClientId ?? '',
      practitioner_id: initialPractitionerId ?? '',
      service_id:      '',
      date:            initialDate ?? format(new Date(), 'yyyy-MM-dd'),
      time:            initialTime ?? nearestSlot(),
      notes:           '',
      buffer_minutes:  defaultBufferMinutes,
      price:           '',   // 空白 = 自動帶入服務定價
    }
  }, [
    defaultBufferMinutes,
    initialBooking,
    initialClientId,
    initialDate,
    initialPractitionerId,
    initialTime,
    mode,
  ])

  const [form,   setForm]   = useState(makeEmpty)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [voucherChoice, setVoucherChoice] = useState<'auto' | 'none' | string>('auto')
  const [currentVoucherItemId, setCurrentVoucherItemId] = useState<string | null>(null)
  const [voucherOptions, setVoucherOptions] = useState<EligibleVoucherItem[]>([])
  const [vouchersLoading, setVouchersLoading] = useState(false)
  const [repeatEnabled, setRepeatEnabled] = useState(false)
  const [repeatIntervalWeeks, setRepeatIntervalWeeks] = useState(1)
  const [repeatEndMode, setRepeatEndMode] = useState<RecurrenceEndMode>('count')
  const [repeatCount, setRepeatCount] = useState(4)
  const [repeatUntilDate, setRepeatUntilDate] = useState('')
  const [storeClosures, setStoreClosures] = useState<PublicStoreClosure[]>([])
  const [overrideContext, setOverrideContext] = useState<OverrideContext | null>(null)
  const [overrideReason, setOverrideReason] = useState('')
  const [overrideReasonError, setOverrideReasonError] = useState('')
  const recurrenceIdempotencyKey = useRef(crypto.randomUUID())

  // Reset when opened
  useEffect(() => {
    let active = true
    if (open) queueMicrotask(() => {
      if (!active) return
      setForm(makeEmpty())
      setErrors({})
      setVoucherChoice(mode === 'edit' ? 'none' : 'auto')
      setCurrentVoucherItemId(null)
      setVoucherOptions([])
      setRepeatEnabled(false)
      setRepeatIntervalWeeks(1)
      setRepeatEndMode('count')
      setRepeatCount(4)
      setRepeatUntilDate('')
      setOverrideContext(null)
      setOverrideReason('')
      setOverrideReasonError('')
      recurrenceIdempotencyKey.current = crypto.randomUUID()
    })
    return () => { active = false }
  }, [open, makeEmpty, mode])

  // 編輯既有預約時，先讀取目前實際套用的商品券，避免表單預設值把原本關聯靜默改掉。
  useEffect(() => {
    let active = true
    if (!open || mode !== 'edit' || !initialBooking) return () => { active = false }

    void supabase
      .from('voucher_redemptions')
      .select('id, client_voucher_item_id, status, created_at')
      .eq('booking_id', initialBooking.id)
      .in('status', ['reserved', 'redeemed'])
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (!active || error) return
        const current = [...(data ?? [])]
          .sort((a, b) => {
            const statusRank = (status: string) => status === 'redeemed' ? 2 : 1
            const rankDiff = statusRank(b.status) - statusRank(a.status)
            if (rankDiff !== 0) return rankDiff
            const createdDiff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            return createdDiff !== 0 ? createdDiff : String(b.id).localeCompare(String(a.id))
          })[0]
        const itemId = current?.client_voucher_item_id ?? null
        setCurrentVoucherItemId(itemId)
        setVoucherChoice(itemId ?? 'none')
      })

    return () => { active = false }
  }, [initialBooking, mode, open])

  const selectedService = services.find(s => s.id === form.service_id)
  const selectedVoucher = voucherOptions.find(option => option.itemId === voucherChoice) ?? null
  const activeVoucher = voucherChoice === 'auto' ? voucherOptions[0] ?? null : selectedVoucher
  const voucherUnitAmount = activeVoucher?.estimatedUnitAmount ?? null
  const effectiveRepeatCount = useMemo(() => recurrenceCount(
    form.date,
    repeatIntervalWeeks,
    repeatEndMode,
    repeatCount,
    repeatUntilDate,
  ), [form.date, repeatCount, repeatEndMode, repeatIntervalWeeks, repeatUntilDate])
  const repeatLastDate = repeatEnabled && effectiveRepeatCount >= 1 && form.date
    ? format(
      addWeeks(
        new Date(`${form.date}T12:00:00`),
        repeatIntervalWeeks * (effectiveRepeatCount - 1),
      ),
      'yyyy/MM/dd',
    )
    : ''
  const closureRangeEnd = repeatLastDate ? repeatLastDate.replaceAll('/', '-') : form.date
  const overlappingStoreClosures = useMemo(() => {
    if (!form.date || !form.time || !selectedService) return []
    const firstStart = new Date(`${form.date}T${form.time}`)
    const occurrenceCount = repeatEnabled && mode === 'create' ? effectiveRepeatCount : 1
    if (Number.isNaN(firstStart.getTime()) || occurrenceCount < 1) return []

    return storeClosures.filter(closure => {
      const closureStart = new Date(closure.starts_at)
      const closureEnd = new Date(closure.ends_at)
      return Array.from({ length: occurrenceCount }, (_, index) => {
        const start = addWeeks(firstStart, repeatIntervalWeeks * index)
        const end = new Date(start.getTime() + selectedService.duration_minutes * 60_000)
        return closureStart < end && closureEnd > start
      }).some(Boolean)
    })
  }, [
    effectiveRepeatCount,
    form.date,
    form.time,
    mode,
    repeatEnabled,
    repeatIntervalWeeks,
    selectedService,
    storeClosures,
  ])

  useEffect(() => {
    let active = true
    if (!open || !form.client_id || !form.service_id || !form.date) return () => { active = false }

    void getEligibleClientVoucherItems(form.client_id, form.service_id, form.date)
      .then(options => {
        if (!active) return
        setVoucherOptions(options)
        setVoucherChoice(current => {
          if (mode === 'edit') {
            if (currentVoucherItemId && options.some(option => option.itemId === currentVoucherItemId)) {
              return currentVoucherItemId
            }
            return currentVoucherItemId ? 'none' : current
          }
          return current !== 'auto' && current !== 'none' && !options.some(option => option.itemId === current)
            ? 'auto'
            : current
        })
      })
      .catch(() => {
        if (active) setVoucherOptions([])
      })
      .finally(() => {
        if (active) setVouchersLoading(false)
      })

    return () => { active = false }
  }, [currentVoucherItemId, open, form.client_id, form.service_id, form.date, mode])

  useEffect(() => {
    let active = true
    if (!open || !form.date) return () => { active = false }
    void getPublicStoreClosures(storeId, form.date, closureRangeEnd || form.date)
      .then(closures => {
        if (active) setStoreClosures(closures)
      })
      .catch(() => {
        if (active) setStoreClosures([])
      })
    return () => { active = false }
  }, [closureRangeEnd, form.date, open, storeId])

  function resetVoucherChoice() {
    setVoucherChoice('auto')
    setVoucherOptions([])
    setVouchersLoading(true)
  }

  function chooseService(serviceId: string) {
    const previousService = services.find(service => service.id === form.service_id)
    const nextService = services.find(service => service.id === serviceId)
    setForm(current => ({
      ...current,
      service_id: serviceId,
      price: current.price === '' || current.price === String(previousService?.price ?? '')
        ? String(nextService?.price ?? '')
        : current.price,
    }))
    setErrors(current => ({ ...current, service_id: '' }))
    resetVoucherChoice()
  }

  /** Combobox 呼叫：建立新客戶，回傳新 client_id */
  async function handleCreateClient(name: string, phone: string, gender: 'male' | 'female' | 'unknown'): Promise<string | null> {
    if (!storeId) {
      toast.error('無法確認店家資料', '請重新整理後再試')
      return null
    }
    const { data, error } = await supabase.from('clients').insert({
      full_name: name,
      phone:     phone || null,
      gender,
      store_id:  storeId,
    }).select().single()
    if (error) { toast.error('新增客戶失敗', error.message); return null }
    onRefreshClients()
    toast.success('已新增客戶', name)
    return data.id
  }

  // End time preview
  let endTimePreview = ''
  if (selectedService && form.time) {
    try {
      const base = new Date(`2000-01-01T${form.time}`)
      endTimePreview = format(new Date(base.getTime() + selectedService.duration_minutes * 60000), 'HH:mm')
    } catch { /* ignore */ }
  }

  // Buffer end time preview
  let bufferEndPreview = ''
  if (endTimePreview && form.buffer_minutes > 0) {
    try {
      const base = new Date(`2000-01-01T${endTimePreview}`)
      bufferEndPreview = format(new Date(base.getTime() + form.buffer_minutes * 60000), 'HH:mm')
    } catch { /* ignore */ }
  }

  function validate() {
    const e: Record<string, string> = {}
    if (!form.client_id)       e.client_id       = '請選擇客戶'
    if (!form.practitioner_id) e.practitioner_id = '請選擇從業人員'
    if (!form.service_id)      e.service_id      = '請選擇課程'
    if (!form.date)            e.date            = '請選擇日期'
    if (!form.time)            e.time            = '請選擇時間'
    const price = voucherUnitAmount !== null
      ? voucherUnitAmount
      : form.price === '' ? null : parseIntegerInput(form.price)
    if (form.price !== '' && (price === null || price > 999999)) {
      e.price = '實收金額必須是 0–999,999 之間的整數'
    }
    if (repeatEnabled && mode === 'create') {
      if (effectiveRepeatCount < 2) e.recurrence = '循環預約至少需要 2 堂'
      if (effectiveRepeatCount > 52) e.recurrence = '循環預約最多 52 堂'
      if (repeatEndMode === 'until' && !repeatUntilDate) e.recurrence = '請選擇結束日期'
      if (repeatLastDate && differenceInCalendarDays(
        new Date(repeatLastDate.replaceAll('/', '-') + 'T12:00:00'),
        new Date(`${form.date}T12:00:00`),
      ) > 365) e.recurrence = '循環期間最長為 12 個月'
      if (voucherChoice !== 'auto' && voucherChoice !== 'none'
        && selectedVoucher && selectedVoucher.availableQuantity < effectiveRepeatCount) {
        e.recurrence = `指定商品券僅剩 ${selectedVoucher.availableQuantity} 堂，不足以支付整個系列`
      }
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function persistBooking(adminOverrideReason?: string) {
    if (!storeId) {
      toast.error('無法確認店家資料', '請重新整理後再試')
      return
    }
    setSaving(true)

    const price = voucherUnitAmount !== null
      ? voucherUnitAmount
      : form.price === '' ? null : parseIntegerInput(form.price)

    const start = new Date(`${form.date}T${form.time}`)
    const end   = new Date(start.getTime() + (selectedService?.duration_minutes ?? 60) * 60000)

    const voucherMode = voucherChoice === 'auto' || voucherChoice === 'none'
      ? voucherChoice
      : 'specific'
    let mutation
    if (repeatEnabled && mode === 'create') {
      const recurringArgs = {
        p_client_id:       form.client_id,
        p_practitioner_id: form.practitioner_id,
        p_service_id:      form.service_id,
        p_start_time:      start.toISOString(),
        p_end_time:        end.toISOString(),
        p_interval_weeks:  repeatIntervalWeeks,
        p_occurrence_count: effectiveRepeatCount,
        p_idempotency_key: recurrenceIdempotencyKey.current,
        p_buffer_minutes:  form.buffer_minutes,
        p_notes:           form.notes.trim() || null,
        p_store_id:        storeId,
        p_price:           price,
        p_voucher_mode:    voucherMode,
        p_client_voucher_item_id: voucherMode === 'specific' ? voucherChoice : null,
      }
      mutation = adminOverrideReason
        ? supabase.rpc('create_recurring_bookings_with_voucher_admin_override', {
          ...recurringArgs,
          p_override_reason: adminOverrideReason,
        })
        : supabase.rpc('create_recurring_bookings_with_voucher', recurringArgs)
    } else {
      const bookingArgs = {
        p_booking_id:      mode === 'edit' ? initialBooking!.id : null,
        p_client_id:       form.client_id,
        p_practitioner_id: form.practitioner_id,
        p_service_id:      form.service_id,
        p_start_time:      start.toISOString(),
        p_end_time:        end.toISOString(),
        p_buffer_minutes:  form.buffer_minutes,
        p_notes:           form.notes.trim() || null,
        p_store_id:        storeId,
        p_price:           price,
        p_voucher_mode:    voucherMode,
        p_client_voucher_item_id: voucherMode === 'specific' ? voucherChoice : null,
      }
      mutation = adminOverrideReason
        ? supabase.rpc('upsert_booking_with_voucher_admin_override', {
          ...bookingArgs,
          p_override_reason: adminOverrideReason,
        })
        : supabase.rpc('upsert_booking_with_voucher', bookingArgs)
    }
    const { data, error } = await mutation

    setSaving(false)

    if (error) {
      if (error.message.includes('STORE_CLOSED')) {
        setOverrideContext('store_closure')
        setOverrideReasonError('')
        return
      }
      const message = error.message.includes('VOUCHER_NO_LONGER_ELIGIBLE')
        ? '原本套用的商品券已失效，請重新選擇或改為不使用商品券'
        : error.message.includes('VOUCHER_NOT_ELIGIBLE_OR_NO_BALANCE')
          ? '商品券已過期、餘額不足或不適用此課程，請重新選擇'
        : error.message
      toast.error('操作失敗', message)
      return
    }

    const result = data as unknown as BookingMutationResult

    if (!result.ok) {
      if (result.error === 'PRACTITIONER_UNAVAILABLE_REQUIRES_OVERRIDE') {
        setOverrideContext('practitioner_unavailable')
        setOverrideReasonError('')
      } else if (result.error === 'PRACTITIONER_BLOCKED') {
        const occurrence = result.occurrence_start
          ? `（第 ${result.occurrence_index} 堂，${format(new Date(result.occurrence_start), 'M/d HH:mm')}）`
          : ''
        toast.error('從業人員不可預約', `該時段已被設定為封鎖時段，請更換時間或人員${occurrence}`)
      } else if (result.error === 'TIME_CONFLICT' && result.conflict) {
        const c = result.conflict
        const cStart = format(new Date(c.start_time), 'HH:mm')
        const cEnd   = format(new Date(c.end_time),   'HH:mm')
        const bufMsg = c.buffer_minutes > 0 ? `（含 ${c.buffer_minutes} 分鐘緩衝）` : ''
        const occurrence = result.occurrence_start
          ? ` · 第 ${result.occurrence_index} 堂 ${format(new Date(result.occurrence_start), 'M/d')}`
          : ''
        toast.error('時間衝突', `${c.client_name} · ${c.service_name} ${cStart}–${cEnd}${bufMsg}${occurrence}`)
      } else if (result.error === 'VOUCHER_NOT_ELIGIBLE_OR_NO_BALANCE') {
        toast.error('商品券堂數不足', `第 ${result.occurrence_index ?? '—'} 堂無法使用指定商品券，系列尚未建立`)
      } else if (result.error === 'INVALID_OVERRIDE_REASON') {
        setOverrideReasonError('請輸入 1–500 字的特殊安排原因')
      } else if (result.error === 'FORBIDDEN') {
        toast.error('沒有特殊預約權限', '只有同店管理員可以覆寫店休或老師不可用時段')
      } else {
        toast.error('操作失敗', result.error ?? '未知錯誤')
      }
      return
    }

    const label = mode === 'edit'
      ? '預約已更新'
      : repeatEnabled
        ? `已建立 ${effectiveRepeatCount} 堂循環預約`
        : '預約已建立'
    toast.success(label, `${format(start, 'M/d HH:mm')} · ${selectedService?.name ?? ''}`)
    setOverrideContext(null)
    setOverrideReason('')
    setOverrideReasonError('')
    onSaved()
  }

  function handleSave() {
    if (!validate()) { toast.warning('請填寫必要欄位'); return }
    if (overlappingStoreClosures.length > 0) {
      setOverrideContext('store_closure')
      setOverrideReasonError('')
      return
    }
    void persistBooking()
  }

  function handleOverrideConfirm() {
    const reason = overrideReason.trim()
    if (!reason || reason.length > 500) {
      setOverrideReasonError('請輸入 1–500 字的特殊安排原因')
      return
    }
    setOverrideReasonError('')
    void persistBooking(reason)
  }

  // 鎖定客戶（編輯模式 or 從客戶頁帶入）
  const lockedClientId = mode === 'edit' ? initialBooking?.client_id : initialClientId

  const modalTitle  = mode === 'edit' ? '編輯預約' : '新增預約'
  const submitLabel = mode === 'edit' ? '儲存變更' : '建立預約'

  return (
    <Modal open={open} onClose={onClose} title={modalTitle} size="lg">
      <div className="space-y-4">

        {/* Client — Combobox */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">客戶 *</label>
          <ClientCombobox
            clients={clients}
            value={form.client_id}
            onChange={v => {
              setForm(f => ({ ...f, client_id: v }))
              setErrors(er => ({ ...er, client_id: '' }))
              resetVoucherChoice()
            }}
            onCreateClient={handleCreateClient}
            error={!!errors.client_id}
            locked={!!lockedClientId}
          />
          {errors.client_id && <p className="text-xs text-red-500 mt-1">{errors.client_id}</p>}
        </div>

        {/* Practitioner + Service */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">從業人員 *</label>
            <Select
              value={form.practitioner_id}
              onChange={v => { setForm(f => ({ ...f, practitioner_id: v })); setErrors(er => ({ ...er, practitioner_id: '' })) }}
              placeholder="選擇人員"
              error={!!errors.practitioner_id}
              options={practitioners.map(p => ({
                value: p.id,
                // 後台預約只需要辨識老師；職稱／敘述保留給客戶預約頁顯示。
                label: p.full_name,
                color: p.color,
              }))}
            />
            {errors.practitioner_id && <p className="text-xs text-red-500 mt-1">{errors.practitioner_id}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">課程 *</label>
            <Select
              value={form.service_id}
              onChange={chooseService}
              placeholder="選擇課程"
              error={!!errors.service_id}
              options={services.map(s => ({
                value: s.id,
                label: `${s.name}｜${s.duration_minutes}min`,
              }))}
            />
            {errors.service_id && <p className="text-xs text-red-500 mt-1">{errors.service_id}</p>}
          </div>
        </div>

        {/* Date + Time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">日期 *</label>
            <DatePicker
              value={form.date}
              onChange={v => {
                setForm(f => ({ ...f, date: v }))
                setErrors(er => ({ ...er, date: '' }))
                resetVoucherChoice()
              }}
              error={!!errors.date}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">時間 *</label>
            <TimePicker
              value={form.time}
              onChange={v => { setForm(f => ({ ...f, time: v })); setErrors(er => ({ ...er, time: '' })) }}
              error={!!errors.time}
              startHour={0}
              endHour={23}
            />
          </div>
        </div>

        {overlappingStoreClosures.length > 0 && (
          <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-semibold">店休期間的特殊預約</p>
              <p className="mt-0.5 text-xs leading-5 text-amber-700">
                {overlappingStoreClosures.map(closure => (
                  `${closure.public_label}（${closure.start_date}${closure.end_date === closure.start_date ? '' : `–${closure.end_date}`} · ${closure.all_day ? '整日' : `${format(new Date(closure.starts_at), 'HH:mm')}–${format(new Date(closure.ends_at), 'HH:mm')}`}）`
                )).join('、')}
                。管理員仍可建立特殊預約；送出後會留下稽核紀錄。
              </p>
            </div>
          </div>
        )}

        {mode === 'create' && (
          <div className="rounded-3xl border border-[#DDECC8] bg-[#F1F7E8]/70 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Repeat2 size={18} className="mt-0.5 shrink-0 text-[#78A83B]" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">重複預約</p>
                  <p className="mt-0.5 text-xs leading-5 text-slate-500">
                    適合固定每週或隔週上課；任一堂衝突時整組都不會建立。
                  </p>
                </div>
              </div>
              <Toggle
                checked={repeatEnabled}
                onChange={checked => {
                  setRepeatEnabled(checked)
                  setErrors(current => ({ ...current, recurrence: '' }))
                }}
                ariaLabel="重複預約"
              />
            </div>

            {repeatEnabled && (
              <div className="mt-4 space-y-3 border-t border-[#DDECC8] pt-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">重複頻率</label>
                  <Select
                    value={String(repeatIntervalWeeks)}
                    onChange={value => {
                      setRepeatIntervalWeeks(Number(value))
                      setErrors(current => ({ ...current, recurrence: '' }))
                    }}
                    options={[1, 2, 3, 4].map(weeks => ({
                      value: String(weeks),
                      label: weeks === 1 ? '每週' : `每 ${weeks} 週`,
                    }))}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-600">結束方式</label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={repeatEndMode === 'count' ? 'primary' : 'secondary'}
                      onClick={() => setRepeatEndMode('count')}
                    >
                      指定堂數
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={repeatEndMode === 'until' ? 'primary' : 'secondary'}
                      onClick={() => {
                        setRepeatEndMode('until')
                        if (!repeatUntilDate && form.date) {
                          setRepeatUntilDate(format(
                            addWeeks(new Date(`${form.date}T12:00:00`), repeatIntervalWeeks * 3),
                            'yyyy-MM-dd',
                          ))
                        }
                      }}
                    >
                      指定日期
                    </Button>
                  </div>
                </div>

                {repeatEndMode === 'count' ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">總堂數</label>
                    <Input
                      type="number"
                      min={2}
                      max={52}
                      value={repeatCount}
                      onChange={event => {
                        setRepeatCount(Number(event.target.value))
                        setErrors(current => ({ ...current, recurrence: '' }))
                      }}
                      suffix={<span className="text-xs">堂</span>}
                      error={!!errors.recurrence}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">重複至</label>
                    <DatePicker
                      value={repeatUntilDate}
                      onChange={value => {
                        setRepeatUntilDate(value)
                        setErrors(current => ({ ...current, recurrence: '' }))
                      }}
                      error={!!errors.recurrence}
                    />
                  </div>
                )}

                {errors.recurrence ? (
                  <p className="text-xs font-medium text-red-500">{errors.recurrence}</p>
                ) : effectiveRepeatCount >= 2 && repeatLastDate ? (
                  <div className="flex items-start gap-2 rounded-2xl bg-white/80 px-3 py-2.5 text-xs text-[#648F2F]">
                    <CalendarClock size={14} className="mt-0.5 shrink-0" />
                    <p>
                      共 <span className="font-semibold">{effectiveRepeatCount} 堂</span>，
                      最後一堂為 <span className="font-semibold">{repeatLastDate}</span>，
                      時間皆為 <span className="font-semibold">{form.time || '尚未選擇'}</span>。
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}

        {/* End time + buffer preview */}
        {endTimePreview && (
          <div className="flex items-center gap-2 px-3 py-2 bg-[#F1F7E8] rounded-2xl text-xs text-[#648F2F]">
            <Clock size={13} strokeWidth={1.5} />
            結束時間：<span className="font-semibold">{endTimePreview}</span>
            <span className="text-[#8EAC6E]">（{selectedService?.duration_minutes} 分鐘）</span>
            {bufferEndPreview && (
              <>
                <span className="text-[#B9CCA1] mx-1">·</span>
                <Timer size={12} strokeWidth={1.5} className="text-slate-400" />
                <span className="text-slate-500">緩衝至 <span className="font-semibold text-slate-600">{bufferEndPreview}</span></span>
              </>
            )}
          </div>
        )}

        {/* Buffer minutes stepper */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
              <Timer size={14} strokeWidth={1.5} className="text-slate-400" />
              緩衝時間
            </label>
            {defaultBufferMinutes > 0 && (
              <span className="text-xs text-slate-400">預設：{defaultBufferMinutes} 分鐘</span>
            )}
          </div>
          <div className="flex items-center gap-3 px-3 py-2.5 bg-slate-50 rounded-2xl border border-slate-100">
            <button
              type="button"
              onClick={() => setForm(f => ({ ...f, buffer_minutes: Math.max(0, f.buffer_minutes - 10) }))}
              disabled={form.buffer_minutes <= 0}
              className="w-8 h-8 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition text-base font-medium bg-white shadow-sm"
            >
              −
            </button>
            <div className="flex-1 text-center">
              <span className="text-lg font-semibold text-slate-900">{form.buffer_minutes}</span>
              <span className="text-xs text-slate-400 ml-1">分鐘</span>
            </div>
            <button
              type="button"
              onClick={() => setForm(f => ({ ...f, buffer_minutes: f.buffer_minutes + 10 }))}
              className="w-8 h-8 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-white transition text-base font-medium bg-white shadow-sm"
            >
              +
            </button>
          </div>
        </div>

        {/* Price */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
              <DollarSign size={14} strokeWidth={1.5} className="text-slate-400" />
              實收金額
              {voucherUnitAmount !== null && (
                <span className="ml-1.5 font-normal text-lime-700">
                  （商品券分攤 NT$ {voucherUnitAmount.toLocaleString()}／堂）
                </span>
              )}
            </label>
            {selectedService
              && voucherUnitAmount === null
              && form.price !== String(selectedService.price) && (
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, price: String(selectedService.price) }))}
                className="text-xs text-[#78A83B] hover:text-[#648F2F] transition"
              >
                還原定價 NT${selectedService.price.toLocaleString()}
              </button>
            )}
          </div>
          <Input
            type="text"
            inputMode="numeric"
            value={voucherUnitAmount !== null ? String(voucherUnitAmount) : form.price}
            disabled={voucherUnitAmount !== null}
            onChange={e => {
              setForm(f => ({ ...f, price: e.target.value }))
              setErrors(current => ({ ...current, price: '' }))
            }}
            placeholder={selectedService ? String(selectedService.price) : '0'}
            prefix={<span className="text-xs font-semibold">NT$</span>}
            suffix={voucherUnitAmount === 0 || (voucherUnitAmount === null && form.price === '0')
              ? <span className="text-xs font-medium text-amber-500">免費</span>
              : undefined}
            error={Boolean(errors.price)}
          />
          {errors.price && <p className="mt-1.5 text-xs text-red-500">{errors.price}</p>}
          {voucherUnitAmount !== null && activeVoucher && (
            <p className="mt-1.5 pl-1 text-xs leading-5 text-lime-800">
              商品券實收 NT$ {activeVoucher.paidAmount.toLocaleString()} ÷ {activeVoucher.totalQuantity} 堂；
              完課時正式核銷，最後一堂會補上零頭。
            </p>
          )}
        </div>

        {/* 商品券 */}
        <div className="rounded-3xl border border-lime-200 bg-lime-50/60 p-4">
          <div className="mb-3 flex items-start gap-2">
            <TicketCheck size={17} className="mt-0.5 shrink-0 text-lime-700" />
            <div>
              <p className="text-sm font-semibold text-slate-800">本次商品券</p>
              <p className="mt-0.5 text-xs leading-5 text-slate-500">只會列出適用此客戶、課程與預約日期的可用商品券。</p>
            </div>
          </div>
          <Select
            value={voucherChoice}
            onChange={setVoucherChoice}
            disabled={!form.client_id || !form.service_id || !form.date || vouchersLoading}
            placeholder={vouchersLoading ? '正在查詢可用商品券…' : '選擇商品券使用方式'}
            options={[
              {
                value: 'auto',
                label: voucherOptions.length
                  ? '自動使用最早到期商品券（推薦）'
                  : '自動使用（目前沒有適用商品券）',
              },
              { value: 'none', label: '此次不使用商品券' },
              ...voucherOptions.map(option => ({
                value: option.itemId,
                label: `${option.productName} · 可用 ${option.availableQuantity} 堂 · ${option.expiresOn ? `${option.expiresOn} 到期` : '永久有效'}`,
              })),
            ]}
          />
          {voucherChoice === 'auto' && voucherOptions[0] && (
            <p className="mt-2 text-xs font-medium text-lime-800">
              {repeatEnabled && mode === 'create'
                ? '將依到期日優先使用所有可用商品券；不足的堂數會採單堂計價。'
                : `預計使用 ${voucherOptions[0].productName}，預約後剩餘 ${voucherOptions[0].availableQuantity - 1} 堂`}
            </p>
          )}
          {selectedVoucher && (
            <p className="mt-2 text-xs font-medium text-lime-800">
              已指定 {selectedVoucher.productName}，預約後剩餘{' '}
              {selectedVoucher.availableQuantity - (repeatEnabled && mode === 'create' ? effectiveRepeatCount : 1)} 堂
            </p>
          )}
          {voucherChoice === 'none' && (
            <p className="mt-2 text-xs font-medium text-slate-500">此次保留原本單次課程價格，不扣商品券。</p>
          )}
        </div>

        {/* 備註 */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">備注</label>
          <Textarea
            value={form.notes}
            onChange={event => setForm(current => ({ ...current, notes: event.target.value }))}
            rows={2}
            placeholder="選填"
          />
        </div>

        <div className="flex gap-3 pt-1">
          <Button variant="secondary" className="flex-1" onClick={onClose}>取消</Button>
          <Button className="flex-1" loading={saving} onClick={handleSave}>{submitLabel}</Button>
        </div>

        <Modal
          open={overrideContext !== null}
          onClose={() => {
            if (saving) return
            setOverrideContext(null)
            setOverrideReason('')
            setOverrideReasonError('')
          }}
          title={overrideContext === 'store_closure' ? '確認店休日特殊預約' : '確認老師不可用時段特殊預約'}
          size="sm"
          footer={(
            <div className="flex gap-3">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={saving}
                onClick={() => {
                  setOverrideContext(null)
                  setOverrideReason('')
                  setOverrideReasonError('')
                }}
              >
                取消
              </Button>
              <Button className="flex-1" loading={saving} onClick={handleOverrideConfirm}>
                確認特殊預約
              </Button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
              {overrideContext === 'store_closure'
                ? '客戶端不開放這個店休日。確認後仍會建立預約。'
                : '這個時間不在老師班表內，或與老師休假重疊。確認後仍會建立預約。'}
              原因會保存在稽核紀錄中。
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="booking-override-reason">
                特殊安排原因 *
              </label>
              <Textarea
                id="booking-override-reason"
                value={overrideReason}
                onChange={event => {
                  setOverrideReason(event.target.value)
                  if (overrideReasonError) setOverrideReasonError('')
                }}
                rows={4}
                maxLength={500}
                error={Boolean(overrideReasonError)}
                placeholder="例如：熟客臨時安排，已與老師確認"
                autoFocus
              />
              <div className="mt-1.5 flex items-start justify-between gap-3 text-xs">
                <span className={overrideReasonError ? 'text-red-600' : 'text-slate-500'}>
                  {overrideReasonError || '僅同店管理員可執行，並會留下操作紀錄。'}
                </span>
                <span className="shrink-0 text-slate-400">{overrideReason.length}/500</span>
              </div>
            </div>
          </div>
        </Modal>
      </div>
    </Modal>
  )
}
