import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.112.3"
import {
  createLineWebhookHandler,
  type LineWebhookEventInput,
  type LineWebhookRecordResult,
} from "../_shared/line-webhook-handler.ts"
import { sendLinePushMessage } from "../_shared/line-messaging.ts"

function parseSecretKey() {
  const namedKeys = Deno.env.get("SUPABASE_SECRET_KEYS")
  if (namedKeys) {
    try {
      const parsed = JSON.parse(namedKeys) as Record<string, unknown>
      const defaultKey = parsed.default
      if (typeof defaultKey === "string" && defaultKey) return defaultKey
    } catch {
      // 繼續嘗試本地及舊版相容環境變數。
    }
  }

  return Deno.env.get("SUPABASE_SECRET_KEY")
    || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || null
}

const supabaseUrl = Deno.env.get("SUPABASE_URL")
const supabaseSecretKey = parseSecretKey()

if (!supabaseUrl || !supabaseSecretKey) {
  console.error("LINE Webhook server configuration is incomplete")
  throw new Error("SERVER_CONFIG_ERROR")
}

const adminClient = createClient(supabaseUrl, supabaseSecretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function retryKeyForWebhookEvent(eventId: string) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(eventId),
  ))
  digest[6] = (digest[6] & 0x0f) | 0x40
  digest[8] = (digest[8] & 0x3f) | 0x80
  const hex = Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const handler = createLineWebhookHandler({
  getConfig: async connectionId => {
    const { data, error } = await adminClient.rpc("get_line_webhook_config", {
      p_connection_id: connectionId,
    })

    if (error) {
      console.error("LINE Webhook config lookup failed", error.code || "UNKNOWN_DATABASE_ERROR")
      return null
    }

    const config = Array.isArray(data) ? data[0] : null
    if (!config) return null

    return {
      storeId: config.store_id,
      connectionId: config.connection_id,
      channelSecret: config.channel_secret,
      loginChannelId: config.login_channel_id,
      channelAccessToken: config.channel_access_token,
    }
  },
  recordEvent: async event => {
    const { data, error } = await adminClient.rpc("record_line_webhook_event", {
      p_connection_id: event.connectionId,
      p_webhook_event_id: event.webhookEventId,
      p_event_type: event.eventType,
      p_provider_user_id: event.providerUserId,
    })

    if (error) {
      console.error(
        "LINE Webhook event persistence failed",
        error.code || "UNKNOWN_DATABASE_ERROR",
      )
      throw new Error("WEBHOOK_PROCESSING_FAILED")
    }

    const result = data && typeof data === "object" ? data as Record<string, unknown> : {}
    const welcomeGrants = Array.isArray(result.welcome_grants)
      ? result.welcome_grants.map(value => {
        if (!value || typeof value !== "object") return null
        const grant = value as Record<string, unknown>
        if (
          typeof grant.title !== "string"
          || typeof grant.claimCode !== "string"
          || typeof grant.expiresOn !== "string"
        ) return null
        return {
          title: grant.title,
          description: typeof grant.description === "string" ? grant.description : null,
          claimCode: grant.claimCode,
          expiresOn: grant.expiresOn,
        }
      }).filter((value): value is NonNullable<typeof value> => value !== null)
      : []

    return { welcomeGrants } satisfies LineWebhookRecordResult
  },
  sendWelcomeOffers: async (config, event: LineWebhookEventInput, grants) => {
    const lines = ["歡迎加入！這是為你準備的新好友禮："]
    for (const grant of grants.slice(0, 5)) {
      lines.push(`${grant.title}\n券碼：${grant.claimCode}\n有效期限：${grant.expiresOn}`)
      if (grant.description) lines.push(`說明：${grant.description}`)
    }

    await sendLinePushMessage({
      channelAccessToken: config.channelAccessToken,
      to: event.providerUserId,
      message: lines.join("\n\n"),
      retryKey: await retryKeyForWebhookEvent(event.webhookEventId),
    })
  },
})

serve(handler)
