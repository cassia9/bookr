import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  Gift,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  TicketCheck,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../../lib/auth'
import {
  archiveLineWelcomeOffer,
  getLineOfferGrants,
  getLineWelcomeOffers,
  redeemLineOffer,
  saveLineWelcomeOffer,
  type LineOfferGrantWithRelations,
  type LineWelcomeOfferWithService,
} from '../../lib/line-offers-api'
import { supabase } from '../../lib/supabase'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ConfirmModal from '../../components/ui/ConfirmModal'
import FormField from '../../components/ui/FormField'
import IconButton from '../../components/ui/IconButton'
import Input from '../../components/ui/Input'
import Modal from '../../components/ui/Modal'
import SearchInput from '../../components/ui/SearchInput'
import Select from '../../components/ui/Select'
import Spinner from '../../components/ui/Spinner'
import Textarea from '../../components/ui/Textarea'
import Toggle from '../../components/ui/Toggle'
import { toast } from '../../components/ui/Snackbar'
import { cn } from '../../lib/cn'
import type { LineWelcomeOffer, Service } from '../../types/database'
import TicketTypeSegment from '../../components/tickets/TicketTypeSegment'

type OfferType = LineWelcomeOffer['offer_type']
type DiscountType = LineWelcomeOffer['discount_type']

interface OfferForm {
  name: string
  offerType: OfferType
  title: string
  description: string
  discountType: DiscountType
  discountValue: string
  serviceId: string
  validityDays: string
  startsOn: string
  endsOn: string
  active: boolean
  sendOnFollow: boolean
  deliveryMode: 'follow' | 'tag'
}
const today = () => new Date().toLocaleDateString('en-CA')
const MAX_VALIDITY_DAYS = 3650

function blankForm(): OfferForm {
  return {
    name: '',
    offerType: 'coupon',
    title: '',
    description: '',
    discountType: 'percent',
    discountValue: '10',
    serviceId: '',
    validityDays: '30',
    startsOn: today(),
    endsOn: '',
    active: true,
    sendOnFollow: true,
    deliveryMode: 'follow',
  }
}

function formFromOffer(offer: LineWelcomeOfferWithService | null): OfferForm {
  if (!offer) return blankForm()
  return {
    name: offer.name,
    offerType: offer.offer_type,
    title: offer.title,
    description: offer.description ?? '',
    discountType: offer.discount_type,
    discountValue: String(offer.discount_value),
    serviceId: offer.service_id ?? '',
    validityDays: String(offer.validity_days),
    startsOn: offer.starts_on ?? '',
    endsOn: offer.ends_on ?? '',
    active: offer.active,
    sendOnFollow: offer.send_on_follow,
    deliveryMode: offer.delivery_mode ?? (offer.send_on_follow ? 'follow' : 'tag'),
  }
}

function errorMessage(error: unknown) {
  const raw = error instanceof Error ? error.message : '操作失敗'
  const messages: Record<string, string> = {
    DUPLICATE_NAME: '同一店家已有相同的方案名稱',
    INVALID_INPUT: '請確認券種、折扣、效期（1–3650 天）與日期設定',
    INVALID_SERVICE: '指定的體驗課程不存在或不屬於目前店家',
    FORBIDDEN: '目前帳號沒有此操作權限',
    NOT_FOUND: '找不到這筆資料，請重新整理',
    ALREADY_REDEEMED: '此券已經核銷或失效',
    EXPIRED: '此券已過期，無法核銷',
  }
  return messages[raw] ?? raw
}

function offerLabel(offer: LineWelcomeOfferWithService) {
  if (offer.offer_type === 'experience') return `體驗券 · ${offer.services?.name ?? '核銷時由店家安排'}`
  return offer.discount_type === 'percent'
    ? `折扣券 · ${offer.discount_value}% off`
    : `折扣券 · 折 NT$ ${offer.discount_value.toLocaleString('zh-TW')}`
}

function OfferModal({
  open,
  offer,
  services,
  onClose,
  onSaved,
}: {
  open: boolean
  offer: LineWelcomeOfferWithService | null
  services: Array<Pick<Service, 'id' | 'name'>>
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<OfferForm>(() => formFromOffer(offer))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function update<K extends keyof OfferForm>(key: K, value: OfferForm[K]) {
    setForm(current => ({ ...current, [key]: value }))
    setError('')
  }

  async function save() {
    const value = Number(form.discountValue)
    const validityDays = Number(form.validityDays)
    if (!form.name.trim() || !form.title.trim() || !Number.isInteger(value) || value < 0) {
      setError('請填寫方案名稱、顯示標題、折扣值與有效天數')
      return
    }
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > MAX_VALIDITY_DAYS) {
      setError(`有效天數需介於 1 至 ${MAX_VALIDITY_DAYS} 天`)
      return
    }
    setSaving(true)
    try {
      await saveLineWelcomeOffer({
        id: offer?.id,
        name: form.name,
        offerType: form.offerType,
        title: form.title,
        description: form.description,
        discountType: form.offerType === 'experience' ? 'free_service' : form.discountType,
        discountValue: form.offerType === 'experience' ? 0 : value,
        serviceId: form.serviceId || null,
        validityDays,
        startsOn: form.startsOn || null,
        endsOn: form.endsOn || null,
        active: form.active,
        sendOnFollow: form.deliveryMode === 'follow',
      })
      toast.success(offer ? '新好友禮已更新' : '新好友禮已建立')
      onSaved()
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={offer ? '編輯新好友禮' : '新增新好友禮'}
      size="lg"
      footer={(
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>取消</Button>
          <Button className="flex-1" loading={saving} onClick={() => void save()}>儲存方案</Button>
        </div>
      )}
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="內部方案名稱" required>
            <Input value={form.name} onChange={event => update('name', event.target.value)} placeholder="例：LINE 新好友 9 折" />
          </FormField>
          <FormField label="券種" required>
            <Select
              value={form.offerType}
              onChange={value => update('offerType', value as OfferType)}
              options={[{ value: 'coupon', label: '優惠券' }, { value: 'experience', label: '免費體驗券' }]}
            />
          </FormField>
        </div>

        <FormField label="客戶看到的標題" required>
          <Input value={form.title} onChange={event => update('title', event.target.value)} placeholder="例：首次加入 LINE 享 9 折" />
        </FormField>
        <FormField label="使用說明" hint="選填">
          <Textarea value={form.description} onChange={event => update('description', event.target.value)} placeholder="說明使用條件、適用時段或注意事項" />
        </FormField>

        {form.offerType === 'experience' ? (
          <FormField label="可兌換課程" hint="選填；留白代表核銷時由店家安排課程">
            <Select
              value={form.serviceId}
              onChange={value => update('serviceId', value)}
              options={services.map(service => ({ value: service.id, label: service.name }))}
              placeholder="不指定課程（核銷時由店家安排）"
            />
          </FormField>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="折扣方式" required>
              <Select
                value={form.discountType}
                onChange={value => update('discountType', value as DiscountType)}
                options={[{ value: 'percent', label: '百分比折扣' }, { value: 'fixed', label: '固定折抵金額' }]}
              />
            </FormField>
            <FormField label={form.discountType === 'percent' ? '折扣百分比' : '折抵金額'} required>
              <Input type="number" min="1" value={form.discountValue} onChange={event => update('discountValue', event.target.value)} suffix={<span className="text-xs">{form.discountType === 'percent' ? '%' : 'NT$'}</span>} />
            </FormField>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="有效天數" hint={`1–${MAX_VALIDITY_DAYS} 天`} required>
            <Input type="number" min="1" max={String(MAX_VALIDITY_DAYS)} value={form.validityDays} onChange={event => update('validityDays', event.target.value)} suffix={<span className="text-xs">天</span>} />
          </FormField>
          <FormField label="開始發放日">
            <Input type="date" value={form.startsOn} onChange={event => update('startsOn', event.target.value)} />
          </FormField>
          <FormField label="停止發放日" hint="選填">
            <Input type="date" value={form.endsOn} onChange={event => update('endsOn', event.target.value)} />
          </FormField>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-[#FAFAF7] p-4">
          <p className="text-sm font-medium text-slate-800">發放方式</p>
          <p className="mt-1 text-xs text-slate-400">先選擇觸發來源，標籤發送會在標籤行銷功能完成後啟用。</p>
          <Select
            value={form.deliveryMode}
            onChange={value => update('deliveryMode', value as OfferForm['deliveryMode'])}
            options={[
              { value: 'follow', label: '新加入好友（立即發放）' },
              { value: 'tag', label: '貼標籤發送（即將支援）' },
            ]}
            placeholder="選擇發放方式"
            className="mt-3"
          />
        </div>
        {error && <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</p>}
      </div>
    </Modal>
  )
}

function GrantStatus({ grant }: { grant: LineOfferGrantWithRelations }) {
  if (grant.status === 'redeemed') return <Badge variant="indigo">已核銷</Badge>
  if (grant.status === 'expired') return <Badge variant="amber">已過期</Badge>
  if (grant.status === 'revoked') return <Badge variant="slate">已撤銷</Badge>
  return <Badge variant="green">可使用</Badge>
}

export default function LineOffersPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useState<'offers' | 'grants'>('offers')
  const [offers, setOffers] = useState<LineWelcomeOfferWithService[]>([])
  const [grants, setGrants] = useState<LineOfferGrantWithRelations[]>([])
  const [services, setServices] = useState<Array<Pick<Service, 'id' | 'name'>>>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<LineWelcomeOfferWithService | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<LineWelcomeOfferWithService | null>(null)
  const [redeemTarget, setRedeemTarget] = useState<LineOfferGrantWithRelations | null>(null)
  const [redeemNote, setRedeemNote] = useState('')
  const [redeeming, setRedeeming] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [updatingOfferId, setUpdatingOfferId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [offerRows, grantRows, serviceResult] = await Promise.all([
        getLineWelcomeOffers(),
        getLineOfferGrants(),
        supabase.from('services').select('id, name').eq('active', true).is('deleted_at', null).order('name'),
      ])
      if (serviceResult.error) throw serviceResult.error
      setOffers(offerRows)
      setGrants(grantRows)
      setServices((serviceResult.data ?? []) as Array<Pick<Service, 'id' | 'name'>>)
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  // 載入資料是此頁唯一的外部同步來源。
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load() }, [load])

  async function toggleOffer(offer: LineWelcomeOfferWithService, active: boolean) {
    if (!isAdmin || updatingOfferId) return
    const previousOffers = offers
    setUpdatingOfferId(offer.id)
    setOffers(current => current.map(row => row.id === offer.id ? { ...row, active } : row))
    try {
      await saveLineWelcomeOffer({
        id: offer.id,
        name: offer.name,
        offerType: offer.offer_type,
        title: offer.title,
        description: offer.description ?? '',
        discountType: offer.discount_type,
        discountValue: offer.discount_value,
        serviceId: offer.service_id,
        validityDays: offer.validity_days,
        startsOn: offer.starts_on,
        endsOn: offer.ends_on,
        active,
        sendOnFollow: offer.delivery_mode === 'follow' || (offer.delivery_mode === undefined && offer.send_on_follow),
      })
      toast.success(active ? '體驗券方案已啟用' : '體驗券方案已停用')
    } catch (error) {
      setOffers(previousOffers)
      toast.error('無法更新方案狀態', errorMessage(error))
    } finally {
      setUpdatingOfferId(null)
    }
  }

  const filteredOffers = useMemo(() => offers.filter(offer => (
    offer.name.toLowerCase().includes(search.toLowerCase())
      || offer.title.toLowerCase().includes(search.toLowerCase())
      || offer.services?.name.toLowerCase().includes(search.toLowerCase())
  )), [offers, search])
  const filteredGrants = useMemo(() => grants.filter(grant => (
    grant.claim_code.toLowerCase().includes(search.toLowerCase())
      || grant.clients?.full_name.toLowerCase().includes(search.toLowerCase())
      || grant.clients?.phone.includes(search)
      || grant.line_welcome_offers?.title.toLowerCase().includes(search.toLowerCase())
  )), [grants, search])

  async function archive() {
    if (!archiveTarget) return
    setArchiving(true)
    try {
      await archiveLineWelcomeOffer(archiveTarget.id)
      toast.success('新好友禮已封存')
      setArchiveTarget(null)
      await load()
    } catch (error) {
      toast.error('無法封存方案', errorMessage(error))
    } finally {
      setArchiving(false)
    }
  }

  async function redeem() {
    if (!redeemTarget) return
    setRedeeming(true)
    try {
      await redeemLineOffer(redeemTarget.id, redeemNote)
      toast.success('券碼已核銷')
      setRedeemTarget(null)
      setRedeemNote('')
      await load()
    } catch (error) {
      toast.error('無法核銷券碼', errorMessage(error))
    } finally {
      setRedeeming(false)
    }
  }

  return (
    <div className="min-h-full bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-5 py-5 lg:px-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-2"><TicketTypeSegment active="experiences" /></div>
            <div className="mb-1 flex items-center gap-2 text-xs font-medium tracking-wide text-[#6F9D2D]"><Gift size={14} /> 票券管理 · 體驗優惠券</div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">體驗優惠券</h1>
            <p className="mt-1 text-sm text-slate-500">新好友加入官方帳號後，自動取得專屬券碼；到店時由店家核銷。</p>
          </div>
          {isAdmin && <Button onClick={() => { setEditing(null); setModalOpen(true) }}><Plus size={15} /> 新增方案</Button>}
        </div>
      </header>

      <main className="space-y-5 p-5 lg:p-8">
        <section className="grid gap-3 md:grid-cols-3">
          {[
            { label: '啟用方案', value: offers.filter(offer => offer.active).length, icon: Gift },
            { label: '已發放券碼', value: grants.length, icon: Link2 },
            { label: '待核銷', value: grants.filter(grant => grant.status === 'available').length, icon: TicketCheck },
          ].map(stat => (
            <div key={stat.label} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between"><p className="text-xs font-medium text-slate-400">{stat.label}</p><stat.icon size={17} className="text-[#75A438]" /></div>
              <p className="mt-3 font-mono text-2xl font-semibold tracking-tight text-slate-900">{loadError ? '—' : stat.value}</p>
            </div>
          ))}
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
            <div className="flex rounded-2xl bg-slate-100 p-1">
              <Button variant="ghost" size="sm" className={cn(tab === 'offers' && 'bg-white text-slate-900 shadow-sm hover:bg-white')} onClick={() => { setTab('offers'); setSearch('') }}><Gift size={14} /> 方案管理</Button>
              <Button variant="ghost" size="sm" className={cn(tab === 'grants' && 'bg-white text-slate-900 shadow-sm hover:bg-white')} onClick={() => { setTab('grants'); setSearch('') }}><TicketCheck size={14} /> 發放與核銷</Button>
            </div>
            <SearchInput value={search} onChange={setSearch} placeholder={tab === 'offers' ? '搜尋方案名稱…' : '搜尋客戶、電話或券碼…'} className="w-full md:w-80" />
          </div>

          {loadError ? (
            <div className="flex min-h-80 flex-col items-center justify-center px-6 text-center"><p className="text-sm font-semibold text-slate-800">新好友禮資料載入失敗</p><p className="mt-1 text-xs text-slate-500">{loadError}</p><Button className="mt-4" size="sm" onClick={() => void load()}><RefreshCw size={14} /> 重新載入</Button></div>
          ) : loading ? <div className="flex min-h-80 items-center justify-center"><Spinner size="lg" /></div> : tab === 'offers' ? (
            filteredOffers.length ? (
              <div className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredOffers.map(offer => (
                  <article key={offer.id} className="relative overflow-hidden rounded-3xl border border-slate-200 bg-[#FAFAF7] p-5">
                    <div className="flex items-start justify-between gap-3"><div><p className="text-[11px] font-semibold tracking-[0.16em] text-slate-400">LINE WELCOME</p><h2 className="mt-2 text-lg font-semibold text-slate-900">{offer.title}</h2><p className="mt-1 text-sm text-slate-500">{offer.description || '未填寫使用說明'}</p></div>{isAdmin ? <div className="flex shrink-0 flex-col items-end gap-1"><Toggle checked={offer.active} disabled={updatingOfferId !== null} onChange={value => void toggleOffer(offer, value)} ariaLabel={`${offer.title}啟用方案`} /><span className={cn('text-xs font-medium', offer.active ? 'text-emerald-600' : 'text-slate-400')}>{offer.active ? '啟用中' : '已停用'}</span></div> : <Badge variant={offer.active ? 'green' : 'slate'}>{offer.active ? '啟用中' : '已停用'}</Badge>}</div>
                    <div className="my-4 border-t border-dashed border-slate-300" />
                    <p className="text-sm font-medium text-[#64852E]">{offerLabel(offer)}</p>
                    {offer.offer_type === 'experience' && <p className="mt-1 text-xs text-slate-400">使用期限：發放後 {offer.validity_days} 天 · {offer.service_id ? '套用指定課程' : '核銷時由店家安排課程'}</p>}
                    <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-xs text-slate-400"><span>{offer.delivery_mode === 'tag' ? '貼標籤發送' : '新加入好友自動發放'}</span><span>{offer.starts_on ?? '立即'}{offer.ends_on ? ` ～ ${offer.ends_on}` : ''}</span></div>
                    {isAdmin && <div className="mt-4 flex justify-end gap-1"><IconButton icon={Pencil} label="編輯方案" onClick={() => { setEditing(offer); setModalOpen(true) }} /><IconButton icon={Trash2} label="封存方案" variant="danger" onClick={() => setArchiveTarget(offer)} /></div>}
                  </article>
                ))}
              </div>
            ) : <div className="flex min-h-80 flex-col items-center justify-center px-6 text-center"><Gift size={30} className="text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">{search ? '找不到符合的方案' : '還沒有新好友禮方案'}</p>{isAdmin && !search && <Button className="mt-4" size="sm" onClick={() => { setEditing(null); setModalOpen(true) }}><Plus size={14} /> 建立第一個方案</Button>}</div>
          ) : (
            filteredGrants.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px]"><thead className="border-b border-slate-200 bg-slate-50"><tr>{['客戶', '優惠內容', '券碼', '效期', '狀態', '操作'].map(label => <th key={label} className="px-5 py-3 text-left text-xs font-medium text-slate-500">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filteredGrants.map(grant => <tr key={grant.id} className="hover:bg-slate-50"><td className="px-5 py-4"><div className="flex items-center gap-2"><UserRound size={15} className="text-slate-400" /><div><p className="text-sm font-medium text-slate-800">{grant.clients?.full_name ?? '尚未綁定客戶'}</p><p className="text-xs text-slate-400">{grant.clients?.phone ?? `LINE ${grant.provider_user_id.slice(0, 8)}…`}</p></div></div></td><td className="px-5 py-4 text-sm text-slate-700">{grant.line_welcome_offers?.title ?? '方案已封存'}</td><td className="px-5 py-4 font-mono text-sm font-semibold text-slate-800">{grant.claim_code}</td><td className="px-5 py-4 text-sm text-slate-500"><span className="inline-flex items-center gap-1"><CalendarDays size={14} /> {grant.expires_on}</span></td><td className="px-5 py-4"><GrantStatus grant={grant} /></td><td className="px-5 py-4">{grant.status === 'available' && <Button size="sm" onClick={() => { setRedeemTarget(grant); setRedeemNote('') }}><CheckCircle2 size={14} /> 手動核銷</Button>}</td></tr>)}</tbody></table></div> : <div className="flex min-h-80 flex-col items-center justify-center px-6 text-center"><TicketCheck size={30} className="text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">{search ? '找不到符合的券碼' : '目前還沒有發放紀錄'}</p></div>
          )}
        </section>
      </main>

      <OfferModal key={`${editing?.id ?? 'new-offer'}-${modalOpen ? 'open' : 'closed'}`} open={modalOpen} offer={editing} services={services} onClose={() => setModalOpen(false)} onSaved={() => { setModalOpen(false); void load() }} />
      <ConfirmModal open={Boolean(archiveTarget)} onClose={() => setArchiveTarget(null)} onConfirm={() => void archive()} loading={archiving} title="封存新好友禮" description={`封存「${archiveTarget?.title ?? ''}」後，不會再發給新的 LINE 好友。既有券碼仍可照常核銷。`} confirmLabel="確認封存" />
      <Modal open={Boolean(redeemTarget)} onClose={() => setRedeemTarget(null)} title="手動核銷券碼" footer={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => setRedeemTarget(null)}>取消</Button><Button className="flex-1" loading={redeeming} onClick={() => void redeem()}>確認核銷</Button></div>}>
        <div className="space-y-4"><div className="rounded-3xl bg-[#F7FAF1] p-4"><p className="text-xs font-medium text-[#64852E]">{redeemTarget?.line_welcome_offers?.title}</p><p className="mt-2 font-mono text-xl font-semibold tracking-wide text-slate-900">{redeemTarget?.claim_code}</p><p className="mt-1 text-xs text-slate-500">客戶：{redeemTarget?.clients?.full_name ?? '尚未綁定客戶'}</p></div><FormField label="核銷備註" hint="選填"><Textarea value={redeemNote} onChange={event => setRedeemNote(event.target.value)} placeholder="例：現場已確認身分並完成兌換" /></FormField></div>
      </Modal>
    </div>
  )
}
