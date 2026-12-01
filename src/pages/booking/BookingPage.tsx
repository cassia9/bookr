import { useState, useEffect, useCallback, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { format, addDays, addMonths, isSameDay, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, CheckCircle, User, Clock,
         CalendarDays, Phone, MessageSquare, MapPin, AlertCircle, UserPlus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/cn'
import { getPublicStoreClosures, type PublicStoreClosure } from '@/lib/store-closures-api'
import {
  getCurrentLineIdToken,
  initializeLineBooking,
  requestLineFriendship,
  type LineBookingStatus,
  type LineFriendStatus,
} from '@/lib/line/liff'
import Input from '@/components/ui/Input'
import FormField from '@/components/ui/FormField'
import Button from '@/components/ui/Button'
import Textarea from '@/components/ui/Textarea'
import Select from '@/components/ui/Select'
import type { Service, Practitioner } from '@/types/database'
import {
  publicLanguageOptions,
  usePublicI18n,
  type PublicLocale,
  type PublicMessageKey,
} from '@/lib/public-i18n'

type PublicI18n = ReturnType<typeof usePublicI18n>

// ── Types ──────────────────────────────────────────────────────────────

interface SlotItem {
  slot_time:          string
  practitioner_id:    string
  practitioner_name:  string
  practitioner_color: string
}

interface StoreInfo {
  name:                     string
  phone:                    string | null
  address:                  string | null
  open_time:                string
  close_time:               string
  logo_url:                 string | null
  liff_id:                  string | null
  booking_enabled:          boolean
  booking_confirmation_mode: string
}

type PublicService = Pick<
  Service,
  'id' | 'name' | 'description' | 'duration_minutes' | 'price' | 'category_id'
>

interface PublicServiceCategory {
  id: string
  name: string
  sort_order: number
}

type PublicPractitioner = Pick<Practitioner, 'id' | 'full_name' | 'title' | 'color'>

interface PublicBookingCatalog {
  store: StoreInfo
  categories: PublicServiceCategory[]
  services: PublicService[]
  practitioners: PublicPractitioner[]
}

type ServiceSort = 'recommended' | 'duration_asc' | 'duration_desc' | 'price_asc' | 'price_desc'

interface BookingDraft {
  service:            PublicService | null
  practitionerChoice: PublicPractitioner | null
  date:               string
  slot:               SlotItem | null
  name:               string
  phone:              string
  notes:              string
}

interface BookingResult {
  ok: boolean
  error?: string
  code?: string
  id?: string
  status?: string
}

async function getFunctionErrorResult(error: unknown): Promise<BookingResult | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response)) return null

  try {
    return await context.clone().json() as BookingResult
  } catch {
    return null
  }
}

function bookingErrorMessage(code: string | undefined, t: PublicI18n['t']) {
  if (code === 'CONFLICT') return t('booking.error.conflict')
  if (code === 'STORE_CLOSED') return t('booking.error.storeClosed')
  if (code === 'BOOKING_TOO_SOON') return t('booking.error.tooSoon')
  if (code === 'PHONE_LINK_CONFLICT') return t('booking.error.phoneConflict')
  if (code === 'PHONE_ALREADY_REGISTERED') return t('booking.error.phoneRegistered')
  if (code === 'LINE_TOKEN_REJECTED' || code === 'INVALID_LINE_TOKEN') {
    return t('booking.error.lineExpired')
  }
  if (code === 'LINE_VERIFY_UNAVAILABLE') return t('booking.error.lineUnavailable')
  if (code === 'LINE_NOT_CONFIGURED' || code === 'LINE_CHANNEL_NOT_CONFIGURED') {
    return t('booking.error.lineNotConfigured')
  }
  return t('booking.error.failed')
}

// ── Main Page ──────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function BookingPage() {
  const { storeId: storeParam } = useParams<{ storeId: string }>()
  const i18n = usePublicI18n()
  const { locale, setLocale, t } = i18n
  const [resolvedStoreId, setResolvedStoreId] = useState<string | null>(
    storeParam && UUID_RE.test(storeParam) ? storeParam : null,
  )

  const [step, setStep] = useState(1)
  const [store, setStore] = useState<StoreInfo | null>(null)
  const [storeErrorKey, setStoreErrorKey] = useState<PublicMessageKey | ''>(
    storeParam ? '' : 'booking.invalidLink',
  )
  const [services, setServices] = useState<PublicService[]>([])
  const [categories, setCategories] = useState<PublicServiceCategory[]>([])
  const [practitioners, setPractitioners] = useState<PublicPractitioner[]>([])
  const [storeClosures, setStoreClosures] = useState<PublicStoreClosure[]>([])
  const [serviceCategoryFilter, setServiceCategoryFilter] = useState('all')
  const [serviceSort, setServiceSort] = useState<ServiceSort>('recommended')

  // LINE LIFF state
  const [lineAvatar, setLineAvatar] = useState<string | null>(null)
  const [lineDisplayName, setLineDisplayName] = useState('')
  const [lineIdToken, setLineIdToken] = useState<string | null>(null)
  const [lineStatus, setLineStatus] = useState<LineBookingStatus>('idle')
  const [lineFriendStatus, setLineFriendStatus] = useState<LineFriendStatus>('unknown')
  const [requestingLineFriend, setRequestingLineFriend] = useState(false)

  const [draft, setDraft] = useState<BookingDraft>({
    service: null, practitionerChoice: null,
    date: '', slot: null,
    name: '', phone: '', notes: '',
  })
  const [confirmedId, setConfirmedId] = useState('')
  const [confirmedStatus, setConfirmedStatus] = useState<'pending' | 'confirmed'>('pending')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [slotNotice, setSlotNotice] = useState('')

  // ── 解析 storeParam（UUID 或 slug）──────────────────────────────────
  useEffect(() => {
    if (storeParam && !UUID_RE.test(storeParam)) {
      supabase.rpc('get_store_by_code', { p_code: storeParam }).then(({ data }) => {
        if (!data) { setStoreErrorKey('booking.notFound'); return }
        setResolvedStoreId(data as string)
      })
    }
  }, [storeParam])

  const initLiff = useCallback(async (liffId: string | null) => {
    if (!liffId) {
      setLineStatus('idle')
      return
    }

    setLineStatus('initializing')
    const session = await initializeLineBooking(liffId)
    setLineStatus(session.status)

    if (session.status !== 'connected') {
      setLineIdToken(null)
      setLineFriendStatus('unknown')
      return
    }

    setLineIdToken(session.idToken)
    setLineAvatar(session.pictureUrl)
    setLineDisplayName(session.displayName)
    setLineFriendStatus(session.friendStatus)
    setDraft(current => ({
      ...current,
      name: current.name || session.displayName,
    }))
  }, [])

  async function handleRequestLineFriendship() {
    setRequestingLineFriend(true)
    const isFriend = await requestLineFriendship()
    setLineFriendStatus(isFriend ? 'friend' : 'not_friend')
    setRequestingLineFriend(false)
  }

  // ── Load store + services + practitioners ──────────────────────────
  useEffect(() => {
    if (!resolvedStoreId) return

    supabase.rpc('get_public_booking_catalog', {
      p_store_id: resolvedStoreId,
    }).then(({ data, error }) => {
      if (error) {
        console.error('載入公開預約資料失敗', error)
        setStoreErrorKey('booking.unavailable')
        return
      }

      const catalog = data as unknown as PublicBookingCatalog | null
      if (!catalog?.store) { setStoreErrorKey('booking.notFound'); return }
      if (!catalog.store.booking_enabled) { setStoreErrorKey('booking.paused'); return }
      setStore(catalog.store)
      setCategories(catalog.categories ?? [])
      setServices(catalog.services ?? [])
      setPractitioners(catalog.practitioners ?? [])

      // 嘗試初始化 LINE LIFF
      initLiff(catalog.store.liff_id)
    })
  }, [resolvedStoreId, initLiff])

  useEffect(() => {
    if (!resolvedStoreId) return
    const startDate = format(new Date(), 'yyyy-MM-dd')
    const endDate = format(addMonths(new Date(), 2), 'yyyy-MM-dd')
    void getPublicStoreClosures(resolvedStoreId, startDate, endDate)
      .then(setStoreClosures)
      .catch(error => console.error('載入店休日失敗', error))
  }, [resolvedStoreId])

  // ── Submit ─────────────────────────────────────────────────────────
  async function handleSubmit() {
    if (!draft.service || !draft.slot || !draft.name.trim() || !draft.phone.trim() || !resolvedStoreId) return
    setSubmitting(true)
    setSubmitError('')

    const startTs = new Date(`${draft.date}T${draft.slot.slot_time}:00`)

    let result: BookingResult | null = null

    if (lineStatus === 'connected') {
      const currentIdToken = getCurrentLineIdToken() || lineIdToken
      if (!currentIdToken) {
        setSubmitting(false)
        setSubmitError(t('booking.error.lineExpired'))
        return
      }

      const { data, error } = await supabase.functions.invoke<BookingResult>('line-booking', {
        body: {
          storeId: resolvedStoreId,
          fullName: draft.name.trim(),
          phone: draft.phone.trim(),
          serviceId: draft.service.id,
          practitionerId: draft.slot.practitioner_id,
          startTime: startTs.toISOString(),
          notes: draft.notes.trim() || null,
          idToken: currentIdToken,
        },
      })

      result = data
      if (error) result = await getFunctionErrorResult(error)
    } else {
      const { data, error } = await supabase.rpc('create_booking_public', {
        p_full_name:          draft.name.trim(),
        p_phone:              draft.phone.trim(),
        p_service_id:         draft.service.id,
        p_practitioner_id:    draft.slot.practitioner_id,
        p_start_time:         startTs.toISOString(),
        p_notes:              draft.notes.trim() || null,
        p_store_id:           resolvedStoreId,
        p_source:             'web',
        p_client_line_id:     null,
        p_client_picture_url: null,
      })

      if (!error) result = data as BookingResult
      else if (error.message.includes('STORE_CLOSED')) result = { ok: false, code: 'STORE_CLOSED' }
    }

    setSubmitting(false)

    if (!result) { setSubmitError(t('booking.error.system')); return }

    if (!result.ok) {
      const errorCode = result.code || result.error
      if (errorCode === 'BOOKING_TOO_SOON') {
        setDraft(current => ({ ...current, slot: null }))
        setSlotNotice(bookingErrorMessage(errorCode, t))
        setStep(4)
        return
      }
      setSubmitError(bookingErrorMessage(errorCode, t))
      return
    }

    setConfirmedId(result.id ?? '')
    setConfirmedStatus((result.status ?? 'pending') as 'pending' | 'confirmed')
    setStep(6)
  }

  // ── Error / not found ──────────────────────────────────────────────
  if (storeErrorKey) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center px-6">
        <div className="text-center">
          <AlertCircle size={48} strokeWidth={1.5} className="mx-auto text-slate-300 mb-4" />
          <p className="font-semibold text-slate-700 mb-1">{t(storeErrorKey)}</p>
          <p className="text-sm text-slate-400">{t('booking.linkHelp')}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col">
      {/* Store header */}
      <div className="bg-white pt-safe">
        <div className="h-20 bg-gradient-to-br from-indigo-50 to-violet-50" />
        <div className="max-w-md mx-auto px-4 pb-2 flex items-end gap-3 -mt-10">
          <div className="w-20 h-20 rounded-3xl overflow-hidden shadow-xl ring-4 ring-white shrink-0 relative z-10">
            {store?.logo_url ? (
              <img src={store.logo_url} alt={store.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-indigo-600 flex items-center justify-center text-white font-bold text-3xl">
                {store?.name?.[0] ?? ''}
              </div>
            )}
          </div>
          <div className="pb-1 min-w-0 flex-1">
            <p className="font-bold text-slate-900 text-base leading-snug truncate">
              {store?.name ?? t('common.loading')}
            </p>
            {store?.address && (
              <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5 truncate">
                <MapPin size={10} strokeWidth={1.5} className="shrink-0" />{store.address}
              </p>
            )}
          </div>
        </div>
        <div className="mx-auto flex max-w-md items-center justify-end gap-2 px-4 pb-3">
          <div className="w-36">
            <Select
              value={locale}
              onChange={value => value && setLocale(value as PublicLocale)}
              options={publicLanguageOptions}
              placeholder={t('language.label')}
              ariaLabel={t('language.label')}
            />
          </div>
          {resolvedStoreId && (
            <Link to={`/book/${storeParam || resolvedStoreId}/me?lang=${locale}`}>
              <Button type="button" variant="secondary" size="sm" className="whitespace-nowrap">
                <CalendarDays size={15} /> {t('booking.myBookings')}
              </Button>
            </Link>
          )}
        </div>
        <div className="border-b border-slate-100" />
      </div>

      {/* Step bar */}
      {step < 6 && (
        <div className="bg-white border-b border-slate-100">
          <div className="max-w-md mx-auto px-4 py-3">
            <div className="flex items-center gap-1">
              {([
                'booking.step.service',
                'booking.step.practitioner',
                'booking.step.date',
                'booking.step.time',
                'booking.step.details',
              ] satisfies PublicMessageKey[]).map((labelKey, i) => {
                const s      = i + 1
                const done   = step > s
                const active = step === s
                return (
                  <div key={s} className="flex items-center flex-1 last:flex-none">
                    <div className="flex flex-col items-center">
                      <div className={cn(
                        'w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold transition-all',
                        done   ? 'bg-indigo-600 text-white' :
                        active ? 'bg-indigo-100 text-indigo-700 ring-2 ring-indigo-400' :
                                 'bg-slate-100 text-slate-400',
                      )}>
                        {done ? '✓' : s}
                      </div>
                      <span className={cn(
                        'text-[10px] mt-0.5 font-medium',
                        active ? 'text-indigo-600' : 'text-slate-400',
                      )}>
                        {t(labelKey)}
                      </span>
                    </div>
                    {i < 4 && (
                      <div className={cn(
                        'flex-1 h-0.5 mx-1 mb-4 rounded-full',
                        done ? 'bg-indigo-400' : 'bg-slate-200',
                      )} />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6">
        {step === 1 && (
          <Step1Service
            i18n={i18n}
            services={services}
            categories={categories}
            categoryFilter={serviceCategoryFilter}
            sort={serviceSort}
            onCategoryFilterChange={setServiceCategoryFilter}
            onSortChange={setServiceSort}
            onSelect={svc => { setDraft(d => ({ ...d, service: svc })); setStep(2) }}
          />
        )}
        {step === 2 && (
          <Step2Practitioner
            i18n={i18n}
            practitioners={practitioners}
            selected={draft.practitionerChoice}
            onSelect={p => { setDraft(d => ({ ...d, practitionerChoice: p, slot: null })); setStep(3) }}
            onBack={() => setStep(1)}
          />
        )}
        {step === 3 && (
          <Step3Date
            i18n={i18n}
            closures={storeClosures}
            onSelect={date => {
              setDraft(d => ({ ...d, date, slot: null }))
              setSlotNotice('')
              setStep(4)
            }}
            onBack={() => setStep(2)}
          />
        )}
        {step === 4 && draft.service && draft.date && resolvedStoreId && (
          <Step4Time
            i18n={i18n}
            storeId={resolvedStoreId}
            date={draft.date}
            serviceId={draft.service.id}
            practitionerId={draft.practitionerChoice?.id ?? null}
            selected={draft.slot}
            notice={slotNotice}
            onSelect={slot => {
              setDraft(d => ({ ...d, slot }))
              setSlotNotice('')
              setSubmitError('')
              setStep(5)
            }}
            onBack={() => { setSlotNotice(''); setStep(3) }}
          />
        )}
        {step === 5 && (
          <Step5Info
            i18n={i18n}
            draft={draft}
            lineAvatar={lineAvatar}
            lineStatus={lineStatus}
            lineFriendStatus={lineFriendStatus}
            requestingLineFriend={requestingLineFriend}
            onChange={(k, v) => setDraft(d => ({ ...d, [k]: v }))}
            onSubmit={handleSubmit}
            onRequestLineFriendship={handleRequestLineFriendship}
            onBack={() => setStep(4)}
            submitting={submitting}
            error={submitError}
          />
        )}
        {step === 6 && draft.service && draft.slot && (
          <Step6Success
            i18n={i18n}
            store={store}
            draft={draft}
            confirmedId={confirmedId}
            confirmedStatus={confirmedStatus}
            onRebook={() => {
              setDraft({
                service: null,
                practitionerChoice: null,
                date: '',
                slot: null,
                name: lineStatus === 'connected' ? lineDisplayName : '',
                phone: '',
                notes: '',
              })
              setConfirmedId('')
              setSubmitError('')
              setStep(1)
            }}
          />
        )}
      </div>
    </div>
  )
}

// ── Step 1: 選擇服務 ───────────────────────────────────────────────────

function sortServices(services: PublicService[], sort: ServiceSort, locale: PublicLocale) {
  return [...services].sort((left, right) => {
    let comparison: number

    if (sort === 'duration_asc' || sort === 'duration_desc') {
      comparison = left.duration_minutes - right.duration_minutes
      if (sort === 'duration_desc') comparison *= -1
      if (comparison === 0) comparison = left.price - right.price
    } else if (sort === 'price_asc' || sort === 'price_desc') {
      comparison = left.price - right.price
      if (sort === 'price_desc') comparison *= -1
      if (comparison === 0) comparison = left.duration_minutes - right.duration_minutes
    } else {
      comparison = left.duration_minutes - right.duration_minutes
      if (comparison === 0) comparison = left.price - right.price
    }

    if (comparison !== 0) return comparison
    comparison = left.name.localeCompare(right.name, locale, { numeric: true, sensitivity: 'base' })
    return comparison !== 0 ? comparison : left.id.localeCompare(right.id)
  })
}

function Step1Service({
  i18n,
  services,
  categories,
  categoryFilter,
  sort,
  onCategoryFilterChange,
  onSortChange,
  onSelect,
}: {
  i18n: PublicI18n
  services: PublicService[]
  categories: PublicServiceCategory[]
  categoryFilter: string
  sort: ServiceSort
  onCategoryFilterChange: (categoryId: string) => void
  onSortChange: (sort: ServiceSort) => void
  onSelect: (s: PublicService) => void
}) {
  const { locale, t } = i18n
  const serviceSortOptions = [
    { value: 'recommended', label: t('booking.service.sortRecommended') },
    { value: 'duration_asc', label: t('booking.service.sortDurationAsc') },
    { value: 'duration_desc', label: t('booking.service.sortDurationDesc') },
    { value: 'price_asc', label: t('booking.service.sortPriceAsc') },
    { value: 'price_desc', label: t('booking.service.sortPriceDesc') },
  ]
  const visibleCategories = categories
    .filter(category => services.some(service => service.category_id === category.id))
    .sort((left, right) => (
      left.sort_order - right.sort_order
      || left.name.localeCompare(right.name, locale)
      || left.id.localeCompare(right.id)
    ))
  const hasOtherServices = services.some(service => (
    !service.category_id || !categories.some(category => category.id === service.category_id)
  ))
  const groups = [
    ...visibleCategories.map(category => ({
      id: category.id,
      name: category.name,
      services: services.filter(service => service.category_id === category.id),
    })),
    ...(hasOtherServices ? [{
      id: 'other',
      name: t('booking.service.other'),
      services: services.filter(service => (
        !service.category_id || !categories.some(category => category.id === service.category_id)
      )),
    }] : []),
  ]
  const displayedGroups = (categoryFilter === 'all'
    ? groups
    : groups.filter(group => group.id === categoryFilter))
    .map(group => ({ ...group, services: sortServices(group.services, sort, locale) }))

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-900 mb-1">{t('booking.service.title')}</h2>
      <p className="text-sm text-slate-400 mb-4">{t('booking.service.subtitle')}</p>
      {services.length === 0 ? (
        <div className="text-center py-12 text-slate-400">{t('booking.service.empty')}</div>
      ) : (
        <>
          <div className="-mx-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max gap-2">
              <Button
                type="button"
                size="sm"
                variant={categoryFilter === 'all' ? 'primary' : 'secondary'}
                className="rounded-full"
                onClick={() => onCategoryFilterChange('all')}
              >
                {t('booking.service.all')}
              </Button>
              {groups.map(group => (
                <Button
                  key={group.id}
                  type="button"
                  size="sm"
                  variant={categoryFilter === group.id ? 'primary' : 'secondary'}
                  className="rounded-full"
                  onClick={() => onCategoryFilterChange(group.id)}
                >
                  {group.name}
                </Button>
              ))}
            </div>
          </div>

          <div className="mb-5 mt-2 rounded-2xl border border-slate-100 bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-700">{t('booking.service.sortTitle')}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{t('booking.service.sortHelp')}</p>
              </div>
              <div className="w-40 shrink-0">
                <Select
                  value={sort}
                  onChange={value => {
                    if (value) onSortChange(value as ServiceSort)
                  }}
                  options={serviceSortOptions}
                />
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {displayedGroups.map(group => (
              <section key={group.id}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-700">{group.name}</h3>
                  <span className="text-xs text-slate-400">{t('booking.service.count', { count: group.services.length })}</span>
                </div>
                <div className="space-y-3">
                  {group.services.map(svc => (
                    <Button
                      key={svc.id}
                      type="button"
                      variant="ghost"
                      onClick={() => onSelect(svc)}
                      className="h-auto w-full justify-start rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm hover:border-indigo-300 hover:bg-white hover:shadow-md"
                    >
                      <div className="flex w-full items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">{svc.name}</p>
                          {svc.description && (
                            <p className="mt-0.5 line-clamp-2 text-sm font-normal text-slate-400">
                              {svc.description}
                            </p>
                          )}
                          <div className="mt-2 flex items-center gap-3">
                            <span className="flex items-center gap-1 text-xs font-normal text-slate-500">
                              <Clock size={12} strokeWidth={1.5} /> {t('booking.service.minutes', { count: svc.duration_minutes })}
                            </span>
                            {svc.price > 0 && (
                              <span className="text-xs font-semibold text-indigo-600">
                                NT$ {svc.price.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={18} strokeWidth={1.5} className="shrink-0 text-slate-300" />
                      </div>
                    </Button>
                  ))}
                </div>
              </section>
            ))}

            {displayedGroups.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center text-sm text-slate-400">
                {t('booking.service.categoryEmpty')}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

// ── Step 2: 選擇從業人員 ───────────────────────────────────────────────

function Step2Practitioner({ i18n, practitioners, selected, onSelect, onBack }: {
  i18n: PublicI18n
  practitioners: PublicPractitioner[]
  selected: PublicPractitioner | null
  onSelect: (p: PublicPractitioner | null) => void
  onBack: () => void
}) {
  const { t } = i18n
  return (
    <div>
      <BackButton onClick={onBack} label={t('common.back')} />
      <h2 className="text-lg font-semibold text-slate-900 mb-1">{t('booking.practitioner.title')}</h2>
      <p className="text-sm text-slate-400 mb-5">{t('booking.practitioner.subtitle')}</p>
      <div className="space-y-3">
        <button
          onClick={() => onSelect(null)}
          className={cn(
            'w-full text-left bg-white rounded-2xl border shadow-sm p-4 hover:border-indigo-300 active:scale-[0.98] transition-all',
            selected === null ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-100',
          )}
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center shrink-0">
              <User size={18} strokeWidth={1.5} className="text-slate-400" />
            </div>
            <div>
              <p className="font-semibold text-slate-900">{t('booking.practitioner.any')}</p>
              <p className="text-xs text-slate-400 mt-0.5">{t('booking.practitioner.anyHelp')}</p>
            </div>
          </div>
        </button>

        {practitioners.map(p => (
          <button
            key={p.id}
            onClick={() => onSelect(p)}
            className={cn(
              'w-full text-left bg-white rounded-2xl border shadow-sm p-4 hover:border-indigo-300 active:scale-[0.98] transition-all',
              selected?.id === p.id ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-100',
            )}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold shrink-0"
                style={{ backgroundColor: p.color ?? '#6366f1' }}>
                {p.full_name[0]}
              </div>
              <div>
                <p className="font-semibold text-slate-900">{p.full_name}</p>
                {p.title && (
                  <p className="text-xs text-slate-400 mt-0.5">{p.title}</p>
                )}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Step 3: 選擇日期 ───────────────────────────────────────────────────

function Step3Date({ i18n, closures, onSelect, onBack }: {
  i18n: PublicI18n
  closures: PublicStoreClosure[]
  onSelect: (date: string) => void
  onBack: () => void
}) {
  const { locale, t, dateLocale } = i18n
  const today   = new Date()
  const minDate = today
  const maxDate = addMonths(today, 2)
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() })

  const firstDay = new Date(view.y, view.m, 1)
  const startDow = (firstDay.getDay() + 6) % 7
  const totalDays = new Date(view.y, view.m + 1, 0).getDate()

  const canPrev = !(view.y === today.getFullYear() && view.m === today.getMonth())
  const canNext = new Date(view.y, view.m + 1, 1) <= addMonths(today, 2)

  function closureTimeLabel(closure: PublicStoreClosure) {
    if (closure.all_day) return t('booking.date.allDay')
    return `${format(new Date(closure.starts_at), 'HH:mm')}–${format(new Date(closure.ends_at), 'HH:mm')}`
  }

  return (
    <div>
      <BackButton onClick={onBack} label={t('common.back')} />
      <h2 className="text-lg font-semibold text-slate-900 mb-1">{t('booking.date.title')}</h2>
      <p className="text-sm text-slate-400 mb-5">{t('booking.date.subtitle')}</p>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <div className="flex items-center justify-between mb-4">
          <button onClick={() => setView(v => v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 })}
            disabled={!canPrev}
            className="p-2 rounded-xl hover:bg-slate-100 transition disabled:opacity-30">
            <ChevronLeft size={18} strokeWidth={2} className="text-slate-600" />
          </button>
          <span className="font-semibold text-slate-900">
            {format(
              new Date(view.y, view.m, 1),
              locale === 'en' ? 'MMMM yyyy' : locale === 'ja' ? 'yyyy年M月' : 'yyyy 年 M 月',
              { locale: dateLocale },
            )}
          </span>
          <button onClick={() => setView(v => v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 })}
            disabled={!canNext}
            className="p-2 rounded-xl hover:bg-slate-100 transition disabled:opacity-30">
            <ChevronRight size={18} strokeWidth={2} className="text-slate-600" />
          </button>
        </div>

        <div className="grid grid-cols-7 mb-2">
          {Array.from({ length: 7 }, (_, index) => (
            format(addDays(new Date(2024, 0, 1), index), 'EEEEE', { locale: dateLocale })
          )).map(d => (
            <div key={d} className="text-center text-xs font-medium text-slate-400 py-1">{d}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-y-1">
          {Array.from({ length: startDow }, (_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: totalDays }, (_, i) => {
            const d      = new Date(view.y, view.m, i + 1)
            const dStr   = format(d, 'yyyy-MM-dd')
            const isToday = isSameDay(d, today)
            const dayClosures = closures.filter(item => item.start_date <= dStr && item.end_date >= dStr)
            const fullDayClosure = dayClosures.find(item => item.all_day)
            const partialClosure = dayClosures.find(item => !item.all_day)
            const disabled = (d < minDate && !isToday) || d > maxDate || Boolean(fullDayClosure)
            return (
              <button
                key={i}
                disabled={disabled}
                title={fullDayClosure?.public_label ?? (partialClosure
                  ? `${partialClosure.public_label} ${closureTimeLabel(partialClosure)}`
                  : undefined)}
                onClick={() => onSelect(dStr)}
                className={cn(
                  'relative aspect-square flex items-center justify-center rounded-xl text-sm font-medium transition-all',
                  fullDayClosure ? 'bg-rose-50 text-rose-300 cursor-not-allowed' :
                  disabled  ? 'text-slate-200 cursor-not-allowed' :
                  isToday   ? 'bg-indigo-50 text-indigo-600 font-bold hover:bg-indigo-100' :
                              'text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 active:scale-95',
                )}
              >
                {i + 1}
                {(fullDayClosure || partialClosure) && (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-rose-300" />
                )}
              </button>
            )
          })}
        </div>
        {closures.some(item => (
          item.start_date <= format(new Date(view.y, view.m + 1, 0), 'yyyy-MM-dd')
          && item.end_date >= format(new Date(view.y, view.m, 1), 'yyyy-MM-dd')
        )) && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            {closures
              .filter(item => (
                item.start_date <= format(new Date(view.y, view.m + 1, 0), 'yyyy-MM-dd')
                && item.end_date >= format(new Date(view.y, view.m, 1), 'yyyy-MM-dd')
              ))
              .map(item => (
                <span key={item.id} className="rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600">
                  {item.public_label} · {item.start_date === item.end_date ? item.start_date.slice(5) : `${item.start_date.slice(5)}–${item.end_date.slice(5)}`} · {closureTimeLabel(item)}
                </span>
              ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Step 4: 選擇時段 ───────────────────────────────────────────────────

function SlotGroup({ label, items, selected, onSelect }: {
  label: string
  items: SlotItem[]
  selected: SlotItem | null
  onSelect: (slot: SlotItem) => void
}) {
  if (items.length === 0) return null
  return (
    <div className="mb-5">
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">{label}</p>
      <div className="grid grid-cols-3 gap-2">
        {items.map(slot => (
          <button
            key={`${slot.slot_time}-${slot.practitioner_id}`}
            onClick={() => onSelect(slot)}
            className={cn(
              'py-3.5 rounded-2xl border text-sm font-semibold transition-all active:scale-95',
              selected?.slot_time === slot.slot_time && selected?.practitioner_id === slot.practitioner_id
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-200'
                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-600',
            )}
          >
            <span className="tabular-nums">{slot.slot_time}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Step4Time({ i18n, storeId, date, serviceId, practitionerId, selected, notice, onSelect, onBack }: {
  i18n: PublicI18n
  storeId:          string
  date:             string
  serviceId:        string
  practitionerId:   string | null
  selected:         SlotItem | null
  notice:           string
  onSelect:         (slot: SlotItem) => void
  onBack:           () => void
}) {
  const { locale, t, dateLocale } = i18n
  const [slots, setSlots]     = useState<SlotItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const requestIdRef = useRef(0)

  const loadSlots = useCallback(async (showLoading = true) => {
    const requestId = ++requestIdRef.current
    if (showLoading) {
      setLoading(true)
    }
    setLoadError(false)
    const { data, error } = await supabase.rpc('get_available_slots', {
      p_date:            date,
      p_service_id:      serviceId,
      p_practitioner_id: practitionerId,
      p_store_id:        storeId,
    })

    if (requestId !== requestIdRef.current) return
    if (error) {
      setSlots([])
      setLoadError(true)
      setLoading(false)
      return
    }
    setSlots((data ?? []) as SlotItem[])
    setLoading(false)
  }, [storeId, date, serviceId, practitionerId])

  useEffect(() => {
    const initialLoadTimer = window.setTimeout(() => void loadSlots(), 0)
    return () => {
      window.clearTimeout(initialLoadTimer)
      requestIdRef.current += 1
    }
  }, [loadSlots])

  useEffect(() => {
    const refreshVisibleSlots = () => {
      if (document.visibilityState === 'visible') {
        void loadSlots(false)
      }
    }

    document.addEventListener('visibilitychange', refreshVisibleSlots)
    return () => document.removeEventListener('visibilitychange', refreshVisibleSlots)
  }, [loadSlots])

  const dateLabel = format(
    parseISO(date),
    locale === 'en' ? 'MMM d (EEE)' : 'M月d日（EEE）',
    { locale: dateLocale },
  )

  const morning   = slots.filter(s => parseInt(s.slot_time) < 12)
  const afternoon = slots.filter(s => parseInt(s.slot_time) >= 12 && parseInt(s.slot_time) < 17)
  const evening   = slots.filter(s => parseInt(s.slot_time) >= 17)

  return (
    <div>
      <BackButton onClick={onBack} label={t('common.back')} />
      <h2 className="text-lg font-semibold text-slate-900 mb-1">{t('booking.time.title')}</h2>
      <p className="text-sm text-slate-400 mb-5">{dateLabel}</p>

      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-7 h-7 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : loadError ? (
        <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-8 text-center text-sm text-red-600">
          {t('booking.time.loadError')}
        </div>
      ) : slots.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-slate-100">
          <CalendarDays size={32} strokeWidth={1.5} className="mx-auto mb-3 text-slate-300" />
          <p className="font-medium text-slate-500">{t('booking.time.empty')}</p>
          <p className="text-sm text-slate-400 mt-1">{t('booking.time.emptyHelp')}</p>
          <button onClick={onBack}
            className="mt-4 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-600 text-sm font-medium hover:bg-indigo-100 transition">
            {t('booking.time.backToDate')}
          </button>
        </div>
      ) : (
        <>
          <SlotGroup label={t('booking.time.morning')} items={morning} selected={selected} onSelect={onSelect} />
          <SlotGroup label={t('booking.time.afternoon')} items={afternoon} selected={selected} onSelect={onSelect} />
          <SlotGroup label={t('booking.time.evening')} items={evening} selected={selected} onSelect={onSelect} />
        </>
      )}
    </div>
  )
}

// ── Step 5: 填寫資料 + 確認送出 ───────────────────────────────────────

function Step5Info({
  i18n,
  draft,
  lineAvatar,
  lineStatus,
  lineFriendStatus,
  requestingLineFriend,
  onChange,
  onSubmit,
  onRequestLineFriendship,
  onBack,
  submitting,
  error,
}: {
  i18n: PublicI18n
  draft:       BookingDraft
  lineAvatar:  string | null
  lineStatus:  LineBookingStatus
  lineFriendStatus: LineFriendStatus
  requestingLineFriend: boolean
  onChange:    (k: string, v: string) => void
  onSubmit:    () => void
  onRequestLineFriendship: () => Promise<void>
  onBack:      () => void
  submitting:  boolean
  error:       string
}) {
  const { locale, t, dateLocale } = i18n
  const [nameErr, setNameErr]   = useState(false)
  const [phoneErr, setPhoneErr] = useState(false)

  const canSubmit = draft.name.trim().length > 0 && draft.phone.trim().length >= 8

  const dateLabel = draft.date
    ? format(
        parseISO(draft.date),
        locale === 'en' ? 'MMM d (EEE)' : 'M月d日（EEE）',
        { locale: dateLocale },
      )
    : ''

  function validate() {
    let ok = true
    if (!draft.name.trim()) { setNameErr(true); ok = false }
    if (draft.phone.trim().length < 8) { setPhoneErr(true); ok = false }
    if (ok) onSubmit()
  }

  return (
    <div>
      <BackButton onClick={onBack} label={t('common.back')} />
      <h2 className="text-lg font-semibold text-slate-900 mb-1">{t('booking.details.title')}</h2>
      <p className="text-sm text-slate-400 mb-5">{t('booking.details.subtitle')}</p>

      {/* Summary card */}
      <div className="bg-indigo-50 rounded-2xl p-4 mb-5 space-y-2">
        <div className="flex items-center gap-2 text-sm">
          <div className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-white text-xs font-bold"
            style={{ backgroundColor: draft.slot?.practitioner_color ?? '#6366f1' }}>
            {draft.slot?.practitioner_name?.[0] ?? '?'}
          </div>
          <span className="font-medium text-slate-900">{draft.slot?.practitioner_name}</span>
        </div>
        <p className="text-sm text-indigo-700 font-semibold">{draft.service?.name}</p>
        <p className="text-sm text-slate-600 flex items-center gap-1.5">
          <Clock size={13} strokeWidth={1.5} className="text-indigo-400" />
          {dateLabel} {draft.slot?.slot_time}
          <span className="text-slate-400">（{t('booking.service.minutes', { count: draft.service?.duration_minutes ?? 0 })}）</span>
        </p>
      </div>

      {/* LINE 連結狀態 */}
      {lineStatus === 'connected' && (
        <div className="mb-4 space-y-2">
          <div className="flex items-center gap-3 rounded-2xl border border-green-100 bg-green-50 px-4 py-3">
            {lineAvatar ? (
              <img src={lineAvatar} alt={t('booking.details.lineAvatar')} className="w-10 h-10 rounded-full object-cover" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                <CheckCircle size={18} className="text-green-600" />
              </div>
            )}
            <div>
              <p className="text-xs text-green-700 font-semibold">{t('booking.details.lineConnected')}</p>
              <p className="text-xs text-green-600">{t('booking.details.lineConnectedHelp')}</p>
            </div>
          </div>

          {lineFriendStatus === 'friend' ? (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3">
              <CheckCircle size={16} className="mt-0.5 shrink-0 text-emerald-600" />
              <p className="text-xs leading-5 text-emerald-700">{t('booking.details.lineFriend')}</p>
            </div>
          ) : lineFriendStatus === 'not_friend' ? (
            <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-xs font-semibold text-amber-900">{t('booking.details.lineFriendNeeded')}</p>
                  <p className="mt-0.5 text-xs leading-5 text-amber-700">{t('booking.details.lineFriendNeededHelp')}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={requestingLineFriend}
                onClick={() => void onRequestLineFriendship()}
                className="w-full"
              >
                <UserPlus size={14} />
                {t('booking.details.addLineFriend')}
              </Button>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-slate-500" />
              <p className="text-xs leading-5 text-slate-600">{t('booking.details.lineFriendUnknown')}</p>
            </div>
          )}
        </div>
      )}

      {lineStatus === 'failed' && (
        <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3 mb-4">
          <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs text-amber-800 font-semibold">{t('booking.details.lineUnlinked')}</p>
            <p className="text-xs text-amber-700 mt-0.5">{t('booking.details.lineUnlinkedHelp')}</p>
          </div>
        </div>
      )}

      {/* Form */}
      <div className="space-y-4">
        <FormField label={t('booking.details.name')} required error={nameErr ? t('booking.details.nameError') : ''}>
          <Input
            type="text"
            placeholder={t('booking.details.namePlaceholder')}
            value={draft.name}
            error={nameErr}
            onChange={e => { onChange('name', e.target.value); setNameErr(false) }}
            disabled={submitting}
            prefix={<User size={15} strokeWidth={1.5} />}
            className="h-12 text-base"
          />
        </FormField>

        <FormField label={t('booking.details.phone')} required error={phoneErr ? t('booking.details.phoneError') : ''}>
          <Input
            type="tel"
            placeholder="09xx-xxx-xxx"
            value={draft.phone}
            error={phoneErr}
            onChange={e => { onChange('phone', e.target.value); setPhoneErr(false) }}
            disabled={submitting}
            prefix={<Phone size={15} strokeWidth={1.5} />}
            className="h-12 text-base"
          />
        </FormField>

        <FormField label={t('booking.details.notes')} hint={t('booking.details.optional')}>
          <div className="relative">
            <MessageSquare size={15} strokeWidth={1.5} className="absolute left-3 top-3.5 text-slate-400 pointer-events-none" />
            <Textarea
              value={draft.notes}
              onChange={e => onChange('notes', e.target.value)}
              rows={3}
              placeholder={t('booking.details.notesPlaceholder')}
              disabled={submitting}
              className="pl-9 py-3"
            />
          </div>
        </FormField>

        {error && (
          <div className="px-4 py-3 bg-red-50 rounded-2xl border border-red-200 text-sm text-red-600 flex items-center gap-2">
            <AlertCircle size={15} strokeWidth={1.5} className="shrink-0" />
            {error}
          </div>
        )}

        <Button
          variant="primary"
          className="w-full h-12 text-base"
          disabled={!canSubmit}
          loading={submitting}
          onClick={validate}
        >
          {t('booking.details.submit')}
        </Button>
      </div>
    </div>
  )
}

// ── Step 6: 預約成功 ───────────────────────────────────────────────────

function Step6Success({ i18n, store, draft, confirmedId, confirmedStatus, onRebook }: {
  i18n: PublicI18n
  store:            StoreInfo | null
  draft:            BookingDraft
  confirmedId:      string
  confirmedStatus:  'pending' | 'confirmed'
  onRebook:         () => void
}) {
  const { locale, t, dateLocale } = i18n
  const dateLabel = draft.date
    ? format(
        parseISO(draft.date),
        locale === 'en' ? 'MMM d, yyyy (EEE)' : locale === 'ja' ? 'yyyy年M月d日（EEE）' : 'yyyy 年 M 月 d 日（EEE）',
        { locale: dateLocale },
      )
    : ''

  const isPending = confirmedStatus === 'pending'

  return (
    <div className="flex flex-col items-center">
      <style>{`
        @keyframes pop-in {
          0%   { transform: scale(0);   opacity: 0; }
          70%  { transform: scale(1.15); opacity: 1; }
          100% { transform: scale(1);   opacity: 1; }
        }
        .pop-in { animation: pop-in 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards; }
        @keyframes ripple-out {
          0%   { transform: scale(1); opacity: 0.4; }
          100% { transform: scale(2.5); opacity: 0; }
        }
        .ripple { animation: ripple-out 1.2s ease-out forwards; }
      `}</style>

      <div className="mt-4 mb-6 relative flex items-center justify-center">
        <div className={cn(
          'absolute w-20 h-20 rounded-full ripple',
          isPending ? 'bg-amber-200' : 'bg-green-200',
        )} />
        <div className={cn(
          'w-20 h-20 rounded-full flex items-center justify-center pop-in',
          isPending ? 'bg-amber-100' : 'bg-green-100',
        )}>
          <CheckCircle size={44} strokeWidth={1.5}
            className={isPending ? 'text-amber-500' : 'text-green-500'} />
        </div>
      </div>

      <h2 className="text-xl font-bold text-slate-900 mb-1">{t('booking.success.title')}</h2>

      {/* 狀態說明 */}
      <div className={cn(
        'px-4 py-2 rounded-full text-sm font-medium mb-5',
        isPending ? 'bg-amber-50 text-amber-700' : 'bg-green-50 text-green-700',
      )}>
        {isPending ? t('booking.success.pending') : t('booking.success.confirmed')}
      </div>

      {isPending && (
        <p className="text-xs text-slate-400 text-center mb-4 -mt-2">
          {t('booking.success.pendingHelp')}
        </p>
      )}

      {/* Confirmation card */}
      <div className="w-full bg-white rounded-3xl border border-slate-100 shadow-lg overflow-hidden">
        <div className={cn(
          'px-5 py-4 text-white',
          isPending ? 'bg-amber-500' : 'bg-indigo-600',
        )}>
          <p className="text-xs opacity-70 mb-0.5">{store?.name}</p>
          <p className="font-bold text-lg">{draft.service?.name}</p>
          <p className="text-sm opacity-80 mt-0.5">{t('booking.service.minutes', { count: draft.service?.duration_minutes ?? 0 })}</p>
        </div>

        <div className="px-5 py-4 space-y-3.5">
          <ConfirmRow label={t('booking.success.dateTime')}>
            <p className="text-sm font-semibold text-slate-900">{dateLabel}</p>
            <p className="text-sm text-slate-600">{t('booking.success.startsAt', { time: draft.slot?.slot_time ?? '' })}</p>
          </ConfirmRow>
          <ConfirmRow label={t('booking.success.practitioner')}>
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-bold"
                style={{ backgroundColor: draft.slot?.practitioner_color ?? '#6366f1' }}>
                {draft.slot?.practitioner_name?.[0]}
              </div>
              <span className="text-sm font-semibold text-slate-900">{draft.slot?.practitioner_name}</span>
            </div>
          </ConfirmRow>
          <ConfirmRow label={t('booking.success.customer')}>
            <p className="text-sm font-semibold text-slate-900">{draft.name}</p>
            <p className="text-sm text-slate-500">{draft.phone}</p>
          </ConfirmRow>
          {draft.notes && (
            <ConfirmRow label={t('booking.success.notes')}>
              <p className="text-sm text-slate-600">{draft.notes}</p>
            </ConfirmRow>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100">
          <p className="text-xs text-slate-400 text-center">
            {t('booking.success.number')}<span className="font-mono text-slate-500">{confirmedId.slice(0, 8).toUpperCase()}</span>
          </p>
        </div>
      </div>

      <p className="text-xs text-slate-400 mt-4 text-center">
        {t('booking.success.changeHelp')}
        {store?.phone && (
          <> <a href={`tel:${store.phone}`} className="text-indigo-500 font-medium ml-1">{store.phone}</a></>
        )}
      </p>

      <button
        onClick={onRebook}
        className="mt-5 w-full py-3.5 rounded-2xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50 active:scale-[0.98] transition-all"
      >
        {t('booking.success.rebook')}
      </button>
    </div>
  )
}

// ── Shared ─────────────────────────────────────────────────────────────

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button onClick={onClick}
      className="flex items-center gap-1 text-sm text-slate-400 hover:text-indigo-600 transition-colors mb-5 -ml-1 min-h-[44px]">
      <ChevronLeft size={18} strokeWidth={2} />
      {label}
    </button>
  )
}

function ConfirmRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <p className="text-xs text-slate-400 font-medium w-16 shrink-0 pt-0.5">{label}</p>
      <div className="flex-1">{children}</div>
    </div>
  )
}
