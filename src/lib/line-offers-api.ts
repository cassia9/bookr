import { supabase } from './supabase'
import type { Json, LineOfferGrant, LineWelcomeOffer } from '../types/database'

export interface LineWelcomeOfferWithService extends LineWelcomeOffer {
  services: { id: string; name: string } | null
}
export interface LineOfferGrantWithRelations extends LineOfferGrant {
  line_welcome_offers: {
    title: string
    description: string | null
    offer_type: LineWelcomeOffer['offer_type']
    discount_type: LineWelcomeOffer['discount_type']
    discount_value: number
    service_id: string | null
  } | null
  clients: { id: string; full_name: string; phone: string } | null
}

export interface SaveLineWelcomeOfferInput {
  id?: string
  name: string
  offerType: LineWelcomeOffer['offer_type']
  title: string
  description: string
  discountType: LineWelcomeOffer['discount_type']
  discountValue: number
  serviceId: string | null
  validityDays: number
  startsOn: string | null
  endsOn: string | null
  active: boolean
  sendOnFollow: boolean
}

interface RpcResult {
  ok: boolean
  error?: string
  id?: string
  claim_code?: string
}

function parseRpcResult(value: Json): RpcResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('伺服器回傳格式不正確')
  }
  return value as RpcResult
}

function assertOk(value: Json): RpcResult {
  const result = parseRpcResult(value)
  if (!result.ok) throw new Error(result.error ?? '操作失敗')
  return result
}

export async function getLineWelcomeOffers(): Promise<LineWelcomeOfferWithService[]> {
  const { data, error } = await supabase
    .from('line_welcome_offers')
    .select('*, services (id, name)')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as unknown as LineWelcomeOfferWithService[]
}

export async function getLineOfferGrants(): Promise<LineOfferGrantWithRelations[]> {
  const { data, error } = await supabase
    .from('line_offer_grants')
    .select(`
      *,
      line_welcome_offers (title, description, offer_type, discount_type, discount_value, service_id),
      clients (id, full_name, phone)
    `)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as unknown as LineOfferGrantWithRelations[]
}

export async function saveLineWelcomeOffer(input: SaveLineWelcomeOfferInput): Promise<string> {
  const { data, error } = await supabase.rpc('save_line_welcome_offer', {
    p_offer_id: input.id ?? null,
    p_name: input.name.trim(),
    p_offer_type: input.offerType,
    p_title: input.title.trim(),
    p_description: input.description.trim() || null,
    p_discount_type: input.discountType,
    p_discount_value: input.discountValue,
    p_service_id: input.serviceId,
    p_validity_days: input.validityDays,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn,
    p_active: input.active,
    p_send_on_follow: input.sendOnFollow,
  })

  if (error) throw error
  const result = assertOk(data)
  if (!result.id) throw new Error('新好友禮未建立')
  return result.id
}

export async function archiveLineWelcomeOffer(offerId: string): Promise<void> {
  const { data, error } = await supabase.rpc('archive_line_welcome_offer', {
    p_offer_id: offerId,
  })
  if (error) throw error
  assertOk(data)
}

export async function redeemLineOffer(grantId: string, note: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('redeem_line_offer', {
    p_grant_id: grantId,
    p_redemption_note: note.trim() || null,
  })
  if (error) throw error
  return assertOk(data).claim_code ?? null
}
