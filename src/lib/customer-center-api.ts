import { supabase } from './supabase'
import {
  getCurrentLineIdToken,
  initializeLineBooking,
  type LineBookingSession,
} from './line/liff'

export type CustomerBookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'

export interface CustomerCenterBooking {
  id: string
  startTime: string
  endTime: string
  status: CustomerBookingStatus
  service: {
    id: string
    name: string
    durationMinutes: number
  }
  practitioner: {
    id: string
    name: string
  }
  voucher: null | {
    status: 'reserved' | 'redeemed'
    productName: string
    serviceName: string
  }
}

export interface CustomerCenterVoucherItem {
  id: string
  serviceId: string
  serviceName: string
  totalQuantity: number
  availableQuantity: number
  reservedQuantity: number
  usedQuantity: number
}

export interface CustomerCenterVoucher {
  id: string
  saleNumber: string
  productName: string
  description: string | null
  purchasedOn: string
  expiresOn: string | null
  status: 'active' | 'voided'
  items: CustomerCenterVoucherItem[]
}

export interface CustomerCenterOffer {
  id: string
  title: string
  description: string | null
  offerType: 'coupon' | 'experience'
  discountType: 'percent' | 'fixed' | 'free_service'
  discountValue: number
  serviceId: string | null
  claimCode: string
  expiresOn: string
  status: 'available' | 'redeemed' | 'expired'
}

export interface CustomerCenterData {
  ok: true
  store: {
    id: string
    name: string
    logoUrl: string | null
    address: string | null
    phone: string | null
    timezone: string
  }
  client: { id: string; name: string }
  bookings: CustomerCenterBooking[]
  vouchers: CustomerCenterVoucher[]
  offers: CustomerCenterOffer[]
}

interface FunctionErrorData {
  ok?: false
  code?: string
  error?: string
}

interface PublicBookingCatalog {
  store?: {
    name?: string | null
    liff_id?: string | null
    booking_enabled?: boolean | null
  } | null
}

export type CustomerCenterLoadResult =
  | { kind: 'ready'; data: CustomerCenterData; session: LineBookingSession }
  | { kind: 'outside_line'; storeName: string }
  | { kind: 'unlinked'; storeName: string }
  | { kind: 'unavailable'; reason: 'invalid' | 'not_found' | 'not_configured' | 'line' | 'expired' | 'data' }

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const localDemoStoreId = '00000000-0000-0000-0000-000000000001'

function localDateTime(daysFromToday: number, hour: number, minute = 0) {
  const value = new Date()
  value.setDate(value.getDate() + daysFromToday)
  value.setHours(hour, minute, 0, 0)
  return value.toISOString()
}

function localDate(daysFromToday: number) {
  const value = new Date()
  value.setDate(value.getDate() + daysFromToday)
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('-')
}

/** 僅供本機驗收客戶中心，不連線 LINE 或寫入任何環境的資料庫。 */
function loadLocalDemoCustomerCenter(): CustomerCenterLoadResult {
  return {
    kind: 'ready',
    session: {
      status: 'connected',
      idToken: 'local-demo-token',
      displayName: '林沐晴',
      pictureUrl: null,
      friendStatus: 'friend',
    },
    data: {
      ok: true,
      store: {
        id: localDemoStoreId,
        name: 'WELLE+ 悅乙全域修復',
        logoUrl: null,
        address: '台北市信義區松仁路 100 號',
        phone: '02-2720-0000',
        timezone: 'Asia/Taipei',
      },
      client: { id: 'local-demo-client', name: '沐晴' },
      bookings: [
        {
          id: 'local-demo-upcoming-confirmed',
          startTime: localDateTime(3, 14),
          endTime: localDateTime(3, 15, 30),
          status: 'confirmed',
          service: { id: 'service-advanced', name: '進階修復課程 90 分鐘', durationMinutes: 90 },
          practitioner: { id: 'practitioner-kaku', name: 'Kaku 老師' },
          voucher: { status: 'reserved', productName: '身體修復五堂券', serviceName: '進階修復課程 90 分鐘' },
        },
        {
          id: 'local-demo-upcoming-pending',
          startTime: localDateTime(12, 10, 30),
          endTime: localDateTime(12, 11, 30),
          status: 'pending',
          service: { id: 'service-basic', name: '基礎修復 60 分鐘', durationMinutes: 60 },
          practitioner: { id: 'practitioner-cassia', name: 'Cassia 老師' },
          voucher: null,
        },
        {
          id: 'local-demo-history-completed',
          startTime: localDateTime(-16, 11),
          endTime: localDateTime(-16, 12),
          status: 'completed',
          service: { id: 'service-basic', name: '基礎修復 60 分鐘', durationMinutes: 60 },
          practitioner: { id: 'practitioner-cassia', name: 'Cassia 老師' },
          voucher: { status: 'redeemed', productName: '身體修復五堂券', serviceName: '基礎修復 60 分鐘' },
        },
        {
          id: 'local-demo-history-cancelled',
          startTime: localDateTime(-43, 16),
          endTime: localDateTime(-43, 17, 30),
          status: 'cancelled',
          service: { id: 'service-advanced', name: '進階修復課程 90 分鐘', durationMinutes: 90 },
          practitioner: { id: 'practitioner-kaku', name: 'Kaku 老師' },
          voucher: null,
        },
        {
          id: 'local-demo-history-no-show',
          startTime: localDateTime(-72, 19),
          endTime: localDateTime(-72, 20),
          status: 'no_show',
          service: { id: 'service-basic', name: '基礎修復 60 分鐘', durationMinutes: 60 },
          practitioner: { id: 'practitioner-cassia', name: 'Cassia 老師' },
          voucher: null,
        },
      ],
      vouchers: [
        {
          id: 'local-demo-voucher-active',
          saleNumber: 'LOCAL-2026-001',
          productName: '身體修復五堂券',
          description: '可用於基礎與進階修復課程',
          purchasedOn: localDate(-50),
          expiresOn: localDate(130),
          status: 'active',
          items: [
            {
              id: 'local-demo-voucher-item-basic',
              serviceId: 'service-basic',
              serviceName: '基礎修復 60 分鐘',
              totalQuantity: 3,
              availableQuantity: 1,
              reservedQuantity: 0,
              usedQuantity: 2,
            },
            {
              id: 'local-demo-voucher-item-advanced',
              serviceId: 'service-advanced',
              serviceName: '進階修復課程 90 分鐘',
              totalQuantity: 2,
              availableQuantity: 1,
              reservedQuantity: 1,
              usedQuantity: 0,
            },
          ],
        },
        {
          id: 'local-demo-voucher-expired',
          saleNumber: 'LOCAL-2025-008',
          productName: '體驗課程券',
          description: null,
          purchasedOn: localDate(-180),
          expiresOn: localDate(-20),
          status: 'active',
          items: [
            {
              id: 'local-demo-voucher-item-expired',
              serviceId: 'service-basic',
              serviceName: '基礎修復 60 分鐘',
              totalQuantity: 1,
              availableQuantity: 0,
              reservedQuantity: 0,
              usedQuantity: 1,
            },
          ],
        },
      ],
      offers: [
        {
          id: 'local-demo-offer-1',
          title: 'LINE 新好友 9 折體驗',
          description: '首次預約基礎修復課程可使用，請於到店時出示券碼。',
          offerType: 'coupon',
          discountType: 'percent',
          discountValue: 10,
          serviceId: 'service-basic',
          claimCode: 'BOOKR-DEMO2026',
          expiresOn: localDate(24),
          status: 'available',
        },
      ],
    },
  }
}

async function functionErrorData(error: unknown): Promise<FunctionErrorData | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response)) return null
  try {
    return await context.clone().json() as FunctionErrorData
  } catch {
    return null
  }
}

export async function loadCustomerCenter(storeId: string): Promise<CustomerCenterLoadResult> {
  if (!storeId) {
    return { kind: 'unavailable', reason: 'invalid' }
  }

  const resolvedStoreId = uuidPattern.test(storeId)
    ? storeId
    : await supabase.rpc('get_store_by_code', { p_code: storeId }).then(({ data, error }) => (
        !error && typeof data === 'string' && uuidPattern.test(data) ? data : null
      ))

  if (!resolvedStoreId) {
    return { kind: 'unavailable', reason: 'not_found' }
  }

  if (import.meta.env.DEV && resolvedStoreId === localDemoStoreId) {
    return loadLocalDemoCustomerCenter()
  }

  // stores 已撤銷 anon 直接 SELECT；公開端必須使用白名單 RPC 取得必要欄位。
  const { data: catalog, error: catalogError } = await supabase.rpc<PublicBookingCatalog>(
    'get_public_booking_catalog',
    { p_store_id: resolvedStoreId },
  )
  const store = catalog?.store ?? null

  if (catalogError || !store || !store.booking_enabled) {
    return { kind: 'unavailable', reason: 'not_found' }
  }
  if (!store.liff_id) {
    return { kind: 'unavailable', reason: 'not_configured' }
  }

  const session = await initializeLineBooking(store.liff_id)
  if (session.status === 'idle') {
    return { kind: 'outside_line', storeName: store.name }
  }
  if (session.status !== 'connected') {
    return { kind: 'unavailable', reason: 'line' }
  }

  const idToken = getCurrentLineIdToken() || session.idToken
  const { data, error } = await supabase.functions.invoke<CustomerCenterData>(
    'line-customer-center',
    { body: { storeId: resolvedStoreId, idToken } },
  )

  if (error || !data?.ok) {
    const detail = await functionErrorData(error)
    if (detail?.code === 'IDENTITY_NOT_FOUND') {
      return { kind: 'unlinked', storeName: store.name }
    }
    if (detail?.code === 'LINE_TOKEN_REJECTED') {
      return { kind: 'unavailable', reason: 'expired' }
    }
    return { kind: 'unavailable', reason: 'data' }
  }

  return { kind: 'ready', data, session }
}
