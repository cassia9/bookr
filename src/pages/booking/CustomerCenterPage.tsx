import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { format, isAfter, parseISO } from 'date-fns'
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Gift,
  History,
  Leaf,
  MapPin,
  ShieldCheck,
  TicketCheck,
  TicketPercent,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import Button from '../../components/ui/Button'
import Select from '../../components/ui/Select'
import Spinner from '../../components/ui/Spinner'
import { cn } from '../../lib/cn'
import {
  loadCustomerCenter,
  type CustomerCenterBooking,
  type CustomerCenterLoadResult,
  type CustomerCenterOffer,
  type CustomerCenterVoucher,
} from '../../lib/customer-center-api'
import {
  publicLanguageOptions,
  usePublicI18n,
  type PublicLocale,
  type PublicMessageKey,
} from '../../lib/public-i18n'

type PublicI18n = ReturnType<typeof usePublicI18n>

const statusClassName = {
  pending: 'bg-[#F4E9D8] text-[#8A6737]',
  confirmed: 'bg-[#E8F7CB] text-[#56811D]',
  completed: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-rose-50 text-rose-500',
  no_show: 'bg-slate-100 text-slate-500',
} satisfies Record<CustomerCenterBooking['status'], string>

const statusMessageKey = {
  pending: 'center.status.pending',
  confirmed: 'center.status.confirmed',
  completed: 'center.status.completed',
  cancelled: 'center.status.cancelled',
  no_show: 'center.status.noShow',
} satisfies Record<CustomerCenterBooking['status'], PublicMessageKey>

const unavailableMessageKey = {
  invalid: 'center.unavailable.invalid',
  not_found: 'center.unavailable.notFound',
  not_configured: 'center.unavailable.notConfigured',
  line: 'center.unavailable.line',
  expired: 'center.unavailable.expired',
  data: 'center.unavailable.data',
} satisfies Record<Extract<CustomerCenterLoadResult, { kind: 'unavailable' }>['reason'], PublicMessageKey>

function bookingPath(storeId: string, locale: PublicLocale) {
  return `/book/${storeId}?lang=${locale}`
}

type CustomerCenterTabKey = 'bookings' | 'vouchers' | 'offers'

function CustomerCenterTab({
  active,
  count,
  icon: Icon,
  label,
  onClick,
}: {
  active: boolean
  count?: number
  icon: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'min-w-0 flex-1 flex-col gap-1 rounded-xl px-1.5 py-2 text-[11px] font-semibold leading-none sm:gap-1.5 sm:text-xs',
        active
          ? 'bg-black text-white shadow-[0_6px_16px_rgba(15,23,42,0.16)] hover:bg-black'
          : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800',
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      <span className="flex min-w-0 max-w-full items-center justify-center gap-1 whitespace-nowrap">
        <span className="min-w-0 truncate">{label}</span>
        {count && count > 0 ? (
          <span className={cn(
            'inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
            active ? 'bg-[#A5D463] text-[#25420F]' : 'bg-[#E4F3CF] text-[#5C8F28]',
          )}>
            {count}
          </span>
        ) : null}
      </span>
    </Button>
  )
}

function datePattern(locale: PublicLocale, includeYear = false) {
  if (locale === 'en') return includeYear ? 'MMM d, yyyy (EEE) HH:mm' : 'MMM d (EEE) HH:mm'
  if (locale === 'ja') return includeYear ? 'yyyy年M月d日（EEE）HH:mm' : 'M月d日（EEE）HH:mm'
  return includeYear ? 'yyyy 年 M 月 d 日（EEE）HH:mm' : 'M 月 d 日（EEE）HH:mm'
}

function dateTime(value: string, i18n: PublicI18n) {
  return format(parseISO(value), datePattern(i18n.locale), { locale: i18n.dateLocale })
}

function BookingCard({ booking, i18n }: { booking: CustomerCenterBooking; i18n: PublicI18n }) {
  const { t } = i18n
  return (
    <article className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={cn('inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold', statusClassName[booking.status])}>
            {t(statusMessageKey[booking.status])}
          </span>
          <h3 className="mt-3 truncate text-lg font-semibold text-slate-900">{booking.service.name}</h3>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F1F7E7] text-[#6F9D2D]">
          <CalendarDays size={19} />
        </div>
      </div>
      <div className="mt-4 space-y-2.5 text-sm text-slate-600">
        <p className="flex items-center gap-2"><Clock3 size={15} className="text-slate-400" /> {dateTime(booking.startTime, i18n)}</p>
        <p className="flex items-center gap-2"><UserRound size={15} className="text-slate-400" /> {booking.practitioner.name}</p>
      </div>
      {booking.voucher && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-[#F7FAF1] px-3.5 py-3 text-xs font-medium text-[#64852E]">
          <TicketCheck size={15} />
          {booking.voucher.status === 'redeemed' ? t('center.voucher.redeemed') : t('center.voucher.reserved')}
          {' '}「{booking.voucher.productName}」 {t('common.lessons', { count: 1 })}
        </div>
      )}
    </article>
  )
}

function VoucherCard({ voucher, i18n }: { voucher: CustomerCenterVoucher; i18n: PublicI18n }) {
  const { t, dateLocale, locale } = i18n
  const expired = Boolean(voucher.expiresOn && voucher.expiresOn < new Date().toLocaleDateString('en-CA'))
  const unavailable = voucher.status === 'voided' || expired
  const available = voucher.items.reduce((sum, item) => sum + item.availableQuantity, 0)

  return (
    <article className={cn(
      'relative overflow-hidden rounded-[28px] border p-5 shadow-sm',
      unavailable ? 'border-slate-200 bg-slate-50' : 'border-[#D9E9BD] bg-[#F7FAF1]',
    )}>
      <div className="absolute -left-3 top-[92px] h-6 w-6 rounded-full bg-slate-50" />
      <div className="absolute -right-3 top-[92px] h-6 w-6 rounded-full bg-slate-50" />
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.18em] text-slate-400">BOOKR PASS</p>
          <h3 className="mt-1.5 text-lg font-semibold text-slate-900">{voucher.productName}</h3>
          <p className="mt-1 font-mono text-sm font-semibold text-[#64852E]">
            {unavailable
              ? (voucher.status === 'voided' ? t('center.voucher.voided') : t('center.voucher.expired'))
              : t('center.voucher.available', { count: available })}
          </p>
        </div>
        <Gift size={22} className={unavailable ? 'text-slate-300' : 'text-[#75A438]'} />
      </div>

      <div className="my-4 border-t border-dashed border-slate-300" />

      <div className="space-y-3">
        {voucher.items.map(item => {
          const used = Math.max(0, item.totalQuantity - item.availableQuantity - item.reservedQuantity)
          return (
            <div key={item.id}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-slate-600">{item.serviceName}</span>
                <span className="shrink-0 font-mono font-semibold text-slate-800">
                  {t('common.lessons', { count: `${item.availableQuantity} / ${item.totalQuantity}` })}
                </span>
              </div>
              <div className="flex gap-1" aria-label={t('center.voucher.progress', { used, reserved: item.reservedQuantity })}>
                {Array.from({ length: item.totalQuantity }, (_, index) => (
                  <span
                    key={index}
                    className={cn(
                      'h-1.5 flex-1 rounded-full',
                      index < used
                        ? 'bg-slate-300'
                        : index < used + item.reservedQuantity
                          ? 'bg-[#D8BE87]'
                          : 'bg-[#83B842]',
                    )}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex justify-between border-t border-slate-200 pt-3 text-xs text-slate-400">
        <span>{t('center.voucher.purchaseDate', {
          date: format(parseISO(voucher.purchasedOn), locale === 'en' ? 'MMM d, yyyy' : 'yyyy/MM/dd', { locale: dateLocale }),
        })}</span>
        <span>{voucher.expiresOn
          ? t('center.voucher.expires', {
              date: format(parseISO(voucher.expiresOn), locale === 'en' ? 'MMM d, yyyy' : 'yyyy/MM/dd', { locale: dateLocale }),
            })
          : t('center.voucher.neverExpires')}</span>
      </div>
    </article>
  )
}

function OfferCard({ offer, i18n }: { offer: CustomerCenterOffer; i18n: PublicI18n }) {
  const { t, dateLocale, locale } = i18n
  const expired = offer.status === 'expired' || offer.expiresOn < new Date().toLocaleDateString('en-CA')
  const unavailable = offer.status === 'redeemed' || expired
  const valueLabel = offer.offerType === 'experience'
    ? t('center.offer.experience')
    : offer.discountType === 'percent'
      ? t('center.offer.percent', { value: offer.discountValue })
      : t('center.offer.fixed', { value: offer.discountValue.toLocaleString(locale === 'en' ? 'en-US' : 'zh-TW') })

  return (
    <article className={cn(
      'relative overflow-hidden rounded-[28px] border p-5 shadow-sm',
      unavailable ? 'border-slate-200 bg-slate-50' : 'border-[#D9E9BD] bg-[#F7FAF1]',
    )}>
      <div className="absolute -left-3 top-[86px] h-6 w-6 rounded-full bg-slate-50" />
      <div className="absolute -right-3 top-[86px] h-6 w-6 rounded-full bg-slate-50" />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold tracking-[0.18em] text-slate-400">LINE WELCOME</p>
          <h3 className="mt-1.5 text-lg font-semibold text-slate-900">{offer.title}</h3>
          <p className={cn('mt-1 font-mono text-sm font-semibold', unavailable ? 'text-slate-400' : 'text-[#64852E]')}>
            {unavailable
              ? offer.status === 'redeemed' ? t('center.offer.redeemed') : t('center.offer.expired')
              : valueLabel}
          </p>
        </div>
        <TicketPercent size={22} className={unavailable ? 'text-slate-300' : 'text-[#75A438]'} />
      </div>
      {offer.description && <p className="mt-4 text-sm leading-6 text-slate-600">{offer.description}</p>}
      <div className="my-4 border-t border-dashed border-slate-300" />
      <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
        <span className="font-mono">{t('center.offer.code', { code: offer.claimCode })}</span>
        <span>{t('center.offer.expires', { date: format(parseISO(offer.expiresOn), locale === 'en' ? 'MMM d, yyyy' : 'yyyy/MM/dd', { locale: dateLocale }) })}</span>
      </div>
    </article>
  )
}

function MessageState({
  result,
  storeId,
  i18n,
}: {
  result: Exclude<CustomerCenterLoadResult, { kind: 'ready' }>
  storeId: string
  i18n: PublicI18n
}) {
  const navigate = useNavigate()
  const { locale, setLocale, t } = i18n
  const isOutside = result.kind === 'outside_line'
  const isUnlinked = result.kind === 'unlinked'
  const title = isUnlinked
    ? t('center.unlinked.title')
    : isOutside
      ? t('center.outside.title')
      : t('center.unavailable.title')
  const message = isOutside
    ? t('center.outside.message')
    : isUnlinked
      ? t('center.unlinked.message')
      : t(unavailableMessageKey[result.reason])

  function handleLater() {
    if (window.history.length > 1) window.history.back()
    else navigate(bookingPath(storeId, locale), { replace: true })
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[#F7F8F5] px-6 py-20">
      <div className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] w-36">
        <Select
          value={locale}
          onChange={value => value && setLocale(value as PublicLocale)}
          options={publicLanguageOptions}
          placeholder={t('language.label')}
          ariaLabel={t('language.label')}
        />
      </div>
      <div className="w-full max-w-sm rounded-[32px] border border-slate-200 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-3xl bg-[#EFF6E3] text-[#6F9D2D]">
          {isUnlinked ? <UserRound size={25} /> : <ShieldCheck size={25} />}
        </div>
        <h1 className="mt-5 text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">{message}</p>
        {isUnlinked && (
          <>
            <div className="mt-4 rounded-2xl bg-[#F7FAF1] px-4 py-3 text-left text-xs leading-5 text-[#64852E]">
              <span className="font-semibold">LINE</span>
              <span className="ml-2">{t('center.unlinked.help')}</span>
            </div>
            <Link to={bookingPath(storeId, locale)} className="mt-5 block">
              <Button className="w-full">{t('center.unlinked.bind')} <ChevronRight size={16} /></Button>
            </Link>
            <Button variant="secondary" className="mt-2 w-full" onClick={handleLater}>
              {t('center.unlinked.later')}
            </Button>
          </>
        )}
      </div>
    </main>
  )
}

export default function CustomerCenterPage() {
  const { storeId = '' } = useParams<{ storeId: string }>()
  const i18n = usePublicI18n()
  const { locale, setLocale, t } = i18n
  const [result, setResult] = useState<CustomerCenterLoadResult | null>(null)
  const [activeTab, setActiveTab] = useState<'bookings' | 'vouchers' | 'offers'>('bookings')

  useEffect(() => {
    let active = true
    void loadCustomerCenter(storeId).then(next => {
      if (active) setResult(next)
    })
    return () => { active = false }
  }, [storeId])

  const { upcoming, history } = useMemo(() => {
    const bookings = result?.kind === 'ready' ? result.data.bookings : []
    const now = new Date()
    return {
      upcoming: bookings.filter(booking => (
        isAfter(parseISO(booking.startTime), now)
        && !['completed', 'cancelled', 'no_show'].includes(booking.status)
      )).sort((a, b) => a.startTime.localeCompare(b.startTime)),
      history: bookings.filter(booking => (
        !isAfter(parseISO(booking.startTime), now)
        || ['completed', 'cancelled', 'no_show'].includes(booking.status)
      )).sort((a, b) => b.startTime.localeCompare(a.startTime)),
    }
  }, [result])

  if (!result) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F7F8F5] px-6 text-center">
        <Spinner size="lg" />
        <p className="text-sm text-slate-500">{t('center.loading')}</p>
      </div>
    )
  }
  if (result.kind !== 'ready') return <MessageState result={result} storeId={storeId} i18n={i18n} />

  const vouchers = result.data.vouchers
  const offers = result.data.offers
  // 客戶中心的稱呼必須來自已驗證的 LINE 個人資料。
  // result.data.client.name 是店家後台可編輯的內部客戶名稱，不應直接顯示給客戶。
  const customerDisplayName = result.session.displayName.trim()
  const activeVoucherCount = vouchers.filter(voucher => (
    voucher.status === 'active'
    && (!voucher.expiresOn || voucher.expiresOn >= new Date().toLocaleDateString('en-CA'))
    && voucher.items.some(item => item.availableQuantity > 0)
  )).length
  const activeOfferCount = offers.filter(offer => offer.status === 'available' && offer.expiresOn >= new Date().toLocaleDateString('en-CA')).length

  return (
    <div className="min-h-screen bg-[#F7F8F5] pb-10 text-slate-900">
      <header className="bg-[#1F211C] px-5 pb-8 pt-[max(24px,env(safe-area-inset-top))] text-white">
        <div className="mx-auto max-w-lg">
          <div className="mb-4 ml-auto w-36">
            <Select
              value={locale}
              onChange={value => value && setLocale(value as PublicLocale)}
              options={publicLanguageOptions}
              placeholder={t('language.label')}
              ariaLabel={t('language.label')}
            />
          </div>
          <div className="flex items-center justify-between">
            <div className="flex min-w-0 items-center gap-3">
              {result.data.store.logoUrl ? (
                <img src={result.data.store.logoUrl} alt="" className="h-11 w-11 rounded-2xl object-cover" />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10"><Leaf size={21} /></div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs text-white/55">{result.data.store.name}</p>
                <h1 className="truncate text-xl font-semibold">{t('center.greeting', { name: customerDisplayName })}</h1>
              </div>
            </div>
            {result.session.pictureUrl && (
              <img src={result.session.pictureUrl} alt={t('center.lineAvatar')} className="h-10 w-10 rounded-full border-2 border-white/20 object-cover" />
            )}
          </div>
          <p className="mt-5 text-sm leading-6 text-white/60">{t('center.summary')}</p>
          {result.data.store.address && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-white/45"><MapPin size={13} /> {result.data.store.address}</p>
          )}
        </div>
      </header>

      <main className="mx-auto -mt-4 max-w-lg px-4">
        <div
          role="tablist"
          aria-label={t('center.navigation')}
          className="grid grid-cols-3 gap-1 rounded-[20px] border border-slate-200 bg-white/95 p-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.08)] backdrop-blur"
        >
          {([
            { key: 'bookings', icon: CalendarDays, label: t('center.bookings') },
            { key: 'vouchers', icon: TicketPercent, label: t('center.vouchers'), count: activeVoucherCount },
            { key: 'offers', icon: Gift, label: t('center.offers'), count: activeOfferCount },
          ] as Array<{ key: CustomerCenterTabKey; icon: LucideIcon; label: string; count?: number }>).map(tab => (
            <CustomerCenterTab
              key={tab.key}
              active={activeTab === tab.key}
              count={tab.count}
              icon={tab.icon}
              label={tab.label}
              onClick={() => setActiveTab(tab.key)}
            />
          ))}
        </div>

        {activeTab === 'bookings' ? (
          <div className="mt-6 space-y-7">
            <section>
              <div className="mb-3 flex items-center justify-between px-1">
                <h2 className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 size={16} className="text-[#75A438]" /> {t('center.upcoming')}</h2>
                <span className="font-mono text-xs text-slate-400">{t('common.items', { count: upcoming.length })}</span>
              </div>
              <div className="space-y-3">
                {upcoming.length
                  ? upcoming.map(booking => <BookingCard key={booking.id} booking={booking} i18n={i18n} />)
                  : <div className="rounded-[28px] border border-dashed border-slate-300 bg-white/60 px-5 py-10 text-center text-sm text-slate-400">{t('center.upcomingEmpty')}</div>}
              </div>
            </section>

            {history.length > 0 && (
              <section>
                <div className="mb-3 flex items-center gap-2 px-1 text-sm font-semibold text-slate-500"><History size={16} /> {t('center.history')}</div>
                <div className="space-y-3">{history.map(booking => <BookingCard key={booking.id} booking={booking} i18n={i18n} />)}</div>
              </section>
            )}
          </div>
        ) : activeTab === 'vouchers' ? (
          <section className="mt-6">
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><TicketPercent size={16} className="text-[#75A438]" /> {t('center.balance')}</h2>
              <span className="font-mono text-xs text-slate-400">{t('common.vouchers', { count: vouchers.length })}</span>
            </div>
            <div className="space-y-3">
              {vouchers.length
                ? vouchers.map(voucher => <VoucherCard key={voucher.id} voucher={voucher} i18n={i18n} />)
                : <div className="rounded-[28px] border border-dashed border-slate-300 bg-white/60 px-5 py-10 text-center text-sm text-slate-400">{t('center.voucherEmpty')}</div>}
            </div>
          </section>
        ) : (
          <section className="mt-6">
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><Gift size={16} className="text-[#75A438]" /> {t('center.offers')}</h2>
              <span className="font-mono text-xs text-slate-400">{t('common.items', { count: offers.length })}</span>
            </div>
            <div className="space-y-3">
              {offers.length
                ? offers.map(offer => <OfferCard key={offer.id} offer={offer} i18n={i18n} />)
                : <div className="rounded-[28px] border border-dashed border-slate-300 bg-white/60 px-5 py-10 text-center text-sm text-slate-400">{t('center.offerEmpty')}</div>}
            </div>
          </section>
        )}

        <Link to={bookingPath(result.data.store.id, locale)} className="mt-7 block">
          <Button className="w-full py-3.5">{t('center.bookNext')} <ChevronRight size={17} /></Button>
        </Link>
        <p className="mt-3 text-center text-[11px] text-slate-400">{t('center.readOnly')}</p>
      </main>
    </div>
  )
}
