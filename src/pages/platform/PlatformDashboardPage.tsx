import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Building2, Clipboard, Eye, LockKeyhole, Plus, ShieldCheck, Sparkles, UsersRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import FormField from '@/components/ui/FormField'
import Modal from '@/components/ui/Modal'
import Badge from '@/components/ui/Badge'
import Alert from '@/components/ui/Alert'
import Spinner from '@/components/ui/Spinner'
import { toast } from '@/components/ui/Snackbar'

interface PlatformStore {
  id: string
  name: string
  store_code: string
  booking_enabled: boolean
  created_at: string
  provisioning_status: 'invited' | 'setup' | 'ready' | 'suspended' | string
  first_admin_email: string | null
  admin_count: number
  pending_invitation_count: number
}

interface ProvisionedStore {
  store_id: string
  store_name: string
  store_code: string
  invitation_token: string
  invitation_expires_at: string
}

interface StoreOverview {
  store: {
    id: string
    name: string
    store_code: string
    booking_enabled: boolean
    created_at: string
  }
  counts: {
    admins: number
    members: number
    practitioners: number
    services: number
    clients: number
    bookings: number
  }
  provisioning: {
    status: string
    first_admin_email: string
    updated_at: string
  } | null
}

interface StoreForm {
  name: string
  adminName: string
  adminEmail: string
  address: string
  phone: string
}

const EMPTY_FORM: StoreForm = {
  name: '',
  adminName: '',
  adminEmail: '',
  address: '',
  phone: '',
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function statusLabel(status: string) {
  switch (status) {
    case 'invited': return '等待管理員開通'
    case 'setup': return '設定中'
    case 'suspended': return '已停用'
    default: return '可使用'
  }
}

function statusVariant(status: string): 'amber' | 'green' | 'red' | 'slate' {
  switch (status) {
    case 'invited': return 'amber'
    case 'suspended': return 'red'
    case 'ready': return 'green'
    default: return 'slate'
  }
}

function rpcErrorMessage(error: { message?: string } | null, fallback: string) {
  const message = error?.message ?? ''
  if (message.includes('PLATFORM_ADMIN_REQUIRED')) return '目前登入帳號沒有平台管理員權限'
  if (message.includes('STORE_NAME_EXISTS')) return '已有同名店家，請換一個品牌名稱'
  if (message.includes('INVALID_ADMIN_EMAIL')) return '請輸入有效的管理員 Email'
  if (message.includes('INVALID_STORE_NAME')) return '請輸入 1–120 個字的店家名稱'
  return message || fallback
}

export default function PlatformDashboardPage() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [checkingAccess, setCheckingAccess] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [stores, setStores] = useState<PlatformStore[]>([])
  const [loadingStores, setLoadingStores] = useState(false)
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState<StoreForm>(EMPTY_FORM)
  const [creating, setCreating] = useState(false)
  const [createdStore, setCreatedStore] = useState<ProvisionedStore | null>(null)
  const [selectedStore, setSelectedStore] = useState<PlatformStore | null>(null)
  const [overview, setOverview] = useState<StoreOverview | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(false)
  const createFormRef = useRef<HTMLFormElement>(null)

  const loadStores = useCallback(async () => {
    setLoadingStores(true)
    const { data, error } = await supabase.rpc('platform_list_stores')
    setLoadingStores(false)
    if (error) {
      toast.error('無法載入店家', rpcErrorMessage(error, '請稍後再試'))
      return
    }
    setStores((data ?? []) as PlatformStore[])
  }, [])

  useEffect(() => {
    let cancelled = false
    async function checkAccess() {
      const { data, error } = await supabase.rpc('is_platform_admin')
      if (cancelled) return
      if (error) {
        toast.error('平台權限檢查失敗', '請確認資料庫 migration 已套用')
        setAllowed(false)
      } else {
        setAllowed(Boolean(data))
        if (data) void loadStores()
      }
      setCheckingAccess(false)
    }
    void checkAccess()
    return () => { cancelled = true }
  }, [loadStores])

  const filteredStores = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return stores
    return stores.filter(store => (
      store.name.toLowerCase().includes(query)
      || store.store_code.toLowerCase().includes(query)
      || (store.first_admin_email ?? '').toLowerCase().includes(query)
    ))
  }, [search, stores])

  async function handleCreateStore(event: React.FormEvent) {
    event.preventDefault()
    if (!form.name.trim() || !form.adminName.trim() || !form.adminEmail.trim()) {
      toast.error('資料尚未完成', '請填寫店家名稱、管理員姓名與 Email')
      return
    }

    setCreating(true)
    const { data, error } = await supabase.rpc('platform_create_store', {
      p_name: form.name.trim(),
      p_admin_name: form.adminName.trim(),
      p_admin_email: form.adminEmail.trim().toLowerCase(),
      p_address: form.address.trim() || null,
      p_phone: form.phone.trim() || null,
    })
    setCreating(false)

    if (error || !data) {
      toast.error('店家建立失敗', rpcErrorMessage(error, '請檢查資料後再試'))
      return
    }

    setCreatedStore(data as ProvisionedStore)
    setForm(EMPTY_FORM)
    await loadStores()
    toast.success('店家已建立', '第一位管理員邀請連結已產生')
  }

  async function handleOpenSupport(store: PlatformStore) {
    setSelectedStore(store)
    setOverview(null)
    setLoadingOverview(true)
    const { data, error } = await supabase.rpc('platform_get_store_overview', { p_store_id: store.id })
    setLoadingOverview(false)
    if (error) {
      toast.error('無法開啟支援摘要', rpcErrorMessage(error, '請稍後再試'))
      return
    }
    setOverview(data as StoreOverview)
  }

  async function copyInvitationLink() {
    if (!createdStore) return
    const link = `${window.location.origin}/accept-invitation?token=${createdStore.invitation_token}`
    try {
      await navigator.clipboard.writeText(link)
      toast.success('邀請連結已複製', '可直接傳給店家建立者')
    } catch {
      toast.error('複製失敗', '請手動選取並複製邀請連結')
    }
  }

  if (checkingAccess) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50"><Spinner size="lg" /></div>
  }

  if (!allowed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-5">
        <div className="w-full max-w-md rounded-[2rem] border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
            <LockKeyhole size={26} />
          </div>
          <h1 className="mt-5 text-xl font-semibold text-slate-900">沒有平台管理員權限</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            這個入口只提供平台管理員使用。店家管理員仍請從一般後台處理自己的店家資料。
          </p>
          <Button className="mt-6 w-full" onClick={() => navigate('/admin')}>回到店家後台</Button>
          <Button variant="ghost" className="mt-2 w-full" onClick={() => void signOut()}>登出</Button>
          <p className="mt-4 break-all text-xs text-slate-400">目前帳號：{profile?.email ?? '未知'}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-950 text-white shadow-lg shadow-slate-950/15">
              <Sparkles size={21} />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-violet-600">Bookr platform</p>
              <h1 className="text-xl font-semibold tracking-tight">超級後台</h1>
            </div>
            <Badge variant="violet" className="ml-1 hidden sm:inline-flex">平台管理員</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate('/admin')}>
              <ArrowLeft size={15} /> 回店家後台
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void signOut()}>登出</Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-7 px-5 py-8 lg:px-8">
        <section className="relative overflow-hidden rounded-[2rem] bg-slate-950 px-7 py-8 text-white shadow-xl shadow-slate-950/10 lg:px-10">
          <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />
          <div className="relative max-w-2xl">
            <p className="text-sm font-medium text-violet-200">一個地方管理所有品牌</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">讓每個新店家都從正確的起點開始。</h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300">
              建立店家、交付第一位管理員，再用唯讀支援摘要快速定位問題。既有店家資料隔離維持不變。
            </p>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><Building2 className="text-violet-600" size={20} /><p className="mt-5 text-3xl font-semibold">{stores.length}</p><p className="mt-1 text-sm text-slate-500">店家總數</p></div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><UsersRound className="text-amber-600" size={20} /><p className="mt-5 text-3xl font-semibold">{stores.reduce((sum, store) => sum + store.pending_invitation_count, 0)}</p><p className="mt-1 text-sm text-slate-500">待開通管理員邀請</p></div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm"><ShieldCheck className="text-emerald-600" size={20} /><p className="mt-5 text-3xl font-semibold">唯讀</p><p className="mt-1 text-sm text-slate-500">跨店支援模式</p></div>
        </section>

        <section className="rounded-[2rem] border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-slate-100 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Tenant directory</p>
              <h2 className="mt-1 text-lg font-semibold">店家清單</h2>
              <p className="mt-1 text-sm text-slate-500">查看建立狀態，或進入唯讀支援摘要。</p>
            </div>
            <Button onClick={() => { setCreateOpen(true); setCreatedStore(null) }}><Plus size={17} /> 新增店家</Button>
          </div>
          <div className="border-b border-slate-100 p-6">
            <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜尋品牌、店家代碼或管理員 Email" />
          </div>
          {loadingStores ? (
            <div className="flex justify-center py-16"><Spinner size="md" /></div>
          ) : filteredStores.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-slate-500">找不到符合條件的店家。</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredStores.map(store => (
                <div key={store.id} className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-600"><Building2 size={20} /></div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{store.name}</h3><Badge variant={statusVariant(store.provisioning_status)}>{statusLabel(store.provisioning_status)}</Badge></div>
                      <p className="mt-1 text-xs text-slate-400">店家代碼 {store.store_code} · 建立於 {formatDate(store.created_at)}</p>
                      <p className="mt-2 text-sm text-slate-500">管理員 {store.admin_count} 位 · {store.first_admin_email ?? '尚未設定管理員'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 lg:shrink-0"><Button variant="secondary" size="sm" onClick={() => void handleOpenSupport(store)}><Eye size={15} /> 唯讀支援摘要</Button></div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={createdStore ? '店家已建立' : '新增店家'}
        size="lg"
        footer={!createdStore ? (
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button><Button loading={creating} onClick={() => createFormRef.current?.requestSubmit()}>建立店家</Button></div>
        ) : <div className="flex justify-end"><Button onClick={() => setCreateOpen(false)}>完成</Button></div>}
      >
        {createdStore ? (
          <div className="space-y-5">
            <Alert variant="success" title={`${createdStore.store_name} 已加入店家清單`}>
              下一步是把管理員邀請連結交給店家建立者，完成帳號設定。
            </Alert>
            <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-400">店家代碼</p><p className="mt-1 font-semibold">{createdStore.store_code}</p></div><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-400">邀請有效期限</p><p className="mt-1 font-semibold">{formatDate(createdStore.invitation_expires_at)}</p></div></div>
            <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4"><p className="text-xs font-semibold text-violet-700">第一位管理員邀請連結</p><p className="mt-2 break-all text-sm leading-6 text-violet-950">{window.location.origin}/accept-invitation?token={createdStore.invitation_token}</p><Button className="mt-4 w-full sm:w-auto" onClick={() => void copyInvitationLink()}><Clipboard size={15} /> 複製邀請連結</Button></div>
          </div>
        ) : (
          <form ref={createFormRef} onSubmit={event => void handleCreateStore(event)} className="space-y-5">
            <div className="rounded-2xl bg-violet-50 p-4 text-sm leading-6 text-violet-900">建立後會同時產生新的店家、預設通知設定，以及第一位店家管理員的 72 小時邀請。</div>
            <div className="grid gap-4 sm:grid-cols-2"><FormField label="品牌／店家名稱" required><Input value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="例如：時運翡翠" required /></FormField><FormField label="建立者姓名" required><Input value={form.adminName} onChange={event => setForm(current => ({ ...current, adminName: event.target.value }))} placeholder="店家管理員姓名" required /></FormField></div>
            <FormField label="建立者 Email" required hint="會收到邀請連結"><Input type="email" value={form.adminEmail} onChange={event => setForm(current => ({ ...current, adminEmail: event.target.value }))} placeholder="owner@example.com" required /></FormField>
            <div className="grid gap-4 sm:grid-cols-2"><FormField label="店家電話"><Input value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} placeholder="選填" /></FormField><FormField label="店家地址"><Input value={form.address} onChange={event => setForm(current => ({ ...current, address: event.target.value }))} placeholder="選填" /></FormField></div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(selectedStore)} onClose={() => { setSelectedStore(null); setOverview(null) }} title={selectedStore ? `唯讀支援 · ${selectedStore.name}` : '唯讀支援'} size="lg">
        {loadingOverview ? <div className="flex justify-center py-12"><Spinner size="md" /></div> : overview ? <div className="space-y-5"><Alert variant="info" title="唯讀支援模式">這裡只顯示診斷摘要，不會修改店家資料。所有查看動作都已留下稽核紀錄。</Alert><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Object.entries(overview.counts).map(([key, value]) => <div key={key} className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-400">{({ admins: '管理員', members: '成員', practitioners: '老師', services: '課程', clients: '客戶', bookings: '預約' } as Record<string, string>)[key] ?? key}</p><p className="mt-1 text-2xl font-semibold">{value}</p></div>)}</div><div className="rounded-2xl border border-slate-200 p-4"><div className="flex items-center justify-between gap-3"><div><p className="font-semibold">{overview.store.name}</p><p className="mt-1 text-sm text-slate-500">店家代碼 {overview.store.store_code}</p></div><Badge variant={overview.store.booking_enabled ? 'green' : 'red'}>{overview.store.booking_enabled ? '預約服務開啟' : '預約服務關閉'}</Badge></div><p className="mt-4 text-xs text-slate-400">初始化狀態：{overview.provisioning ? statusLabel(overview.provisioning.status) : '一般店家'}{overview.provisioning ? ` · 管理員 ${overview.provisioning.first_admin_email}` : ''}</p></div></div> : <p className="py-10 text-center text-sm text-slate-500">尚未取得支援資料。</p>}
      </Modal>
    </div>
  )
}
