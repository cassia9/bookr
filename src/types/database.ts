export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
export type UserRole = 'admin' | 'member'
export type StoreClosureCategory = 'public_holiday' | 'staff_trip' | 'maintenance' | 'emergency' | 'other'
export type NotificationType =
  | 'booking_received'
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'booking_rescheduled'
  | 'reminder'
  | 'test'
  | 'post_session_review'
  | 'post_session_tips'

export interface Database {
  public: {
    Tables: {
      stores: {
        Row: {
          id: string
          name: string
          address: string | null
          phone: string | null
          open_time: string
          close_time: string
          default_buffer_minutes: number
          logo_url: string | null
          liff_id: string | null
          line_login_channel_id: string | null
          booking_confirmation_mode: 'manual' | 'auto'
          booking_enabled: boolean
          same_day_booking_lead_minutes: 15 | 30 | 60 | 120
          store_code: string | null
          booking_slug: string | null
          timezone: string
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['stores']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['stores']['Insert']>
      }
      platform_admins: {
        Row: {
          user_id: string
          email: string
          full_name: string
          active: boolean
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['platform_admins']['Row'], 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['platform_admins']['Insert']>
      }
      store_provisioning: {
        Row: {
          id: string
          store_id: string
          status: 'invited' | 'setup' | 'ready' | 'suspended'
          first_admin_email: string
          created_by: string
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['store_provisioning']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['store_provisioning']['Insert']>
      }
      platform_audit_logs: {
        Row: {
          id: string
          actor_user_id: string | null
          action: string
          store_id: string | null
          metadata: Json
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['platform_audit_logs']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['platform_audit_logs']['Insert']>
      }
      users: {
        Row: {
          membership_id: string
          id: string
          email: string
          full_name: string
          role: UserRole
          practitioner_id: string | null
          store_id: string
          created_at: string
          invited_by: string | null
          invited_at: string | null
          deleted_at: string | null
          store_name?: string
        }
        Insert: Omit<Database['public']['Tables']['users']['Row'], 'membership_id' | 'id' | 'created_at' | 'store_name'>
        Update: Partial<Database['public']['Tables']['users']['Insert']>
      }
      practitioners: {
        Row: {
          id: string
          full_name: string
          title: string | null
          phone: string | null
          color: string
          store_id: string
          active: boolean
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['practitioners']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['practitioners']['Insert']>
      }
      practitioner_weekly_schedules: {
        Row: {
          id: string
          store_id: string
          practitioner_id: string
          weekday: number
          is_working: boolean
          start_time: string | null
          end_time: string | null
          created_at: string
          updated_at: string
          updated_by: string | null
        }
        Insert: never
        Update: never
      }
      practitioner_blocks: {
        Row: {
          id: string
          practitioner_id: string
          store_id: string
          start_time: string
          end_time: string
          reason: string | null
          created_at: string
          legacy_leave_id: string | null
        }
        Insert: never
        Update: never
      }
      clients: {
        Row: {
          id: string
          full_name: string
          phone: string
          email: string | null
          gender: 'male' | 'female' | 'unknown'
          line_user_id: string | null
          notes: string | null
          store_id: string
          created_at: string
          updated_at: string | null
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['clients']['Row'], 'id' | 'created_at' | 'updated_at' | 'deleted_at'>
        Update: Partial<Database['public']['Tables']['clients']['Insert']>
      }
      services: {
        Row: {
          id: string
          name: string
          description: string | null
          duration_minutes: number
          price: number
          active: boolean
          category_id: string | null
          store_id: string
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['services']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['services']['Insert']>
      }
      service_categories: {
        Row: {
          id: string
          store_id: string
          name: string
          sort_order: number
          active: boolean
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['service_categories']['Row'], 'id' | 'created_at' | 'updated_at' | 'deleted_at'>
          & { id?: string; deleted_at?: string | null }
        Update: Partial<Database['public']['Tables']['service_categories']['Insert']>
      }
      bookings: {
        Row: {
          id: string
          client_id: string
          practitioner_id: string
          service_id: string
          start_time: string
          end_time: string
          status: BookingStatus
          notes: string | null
          recurrence_series_id: string | null
          recurrence_occurrence_index: number | null
          store_id: string
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['bookings']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['bookings']['Insert']>
      }
      store_closures: {
        Row: {
          id: string
          store_id: string
          start_date: string
          end_date: string
          starts_at: string
          ends_at: string
          all_day: boolean
          category: StoreClosureCategory
          public_label: string
          internal_note: string | null
          created_by: string | null
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: never
        Update: never
      }
      booking_recurrence_series: {
        Row: {
          id: string
          store_id: string
          client_id: string
          practitioner_id: string
          service_id: string
          interval_weeks: number
          occurrence_count: number
          first_start_time: string
          last_start_time: string
          idempotency_key: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['booking_recurrence_series']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['booking_recurrence_series']['Insert']>
      }
      voucher_products: {
        Row: {
          id: string
          store_id: string
          name: string
          description: string | null
          selling_price: number
          validity_days: number | null
          active: boolean
          created_by: string | null
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['voucher_products']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['voucher_products']['Insert']>
      }
      voucher_product_items: {
        Row: {
          id: string
          store_id: string
          voucher_product_id: string
          service_id: string
          quantity: number
          created_at: string
        }
        Insert: Omit<Database['public']['Tables']['voucher_product_items']['Row'], 'id' | 'created_at'>
        Update: Partial<Database['public']['Tables']['voucher_product_items']['Insert']>
      }
      line_welcome_offers: {
        Row: {
          id: string
          store_id: string
          name: string
          offer_type: 'coupon' | 'experience'
          title: string
          description: string | null
          discount_type: 'percent' | 'fixed' | 'free_service'
          discount_value: number
          service_id: string | null
          validity_days: number
          starts_on: string | null
          ends_on: string | null
          active: boolean
          send_on_follow: boolean
          delivery_mode: 'follow' | 'tag'
          created_by: string | null
          created_at: string
          updated_at: string
          deleted_at: string | null
        }
        Insert: Omit<Database['public']['Tables']['line_welcome_offers']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['line_welcome_offers']['Insert']>
      }
      line_offer_grants: {
        Row: {
          id: string
          store_id: string
          offer_id: string
          client_id: string | null
          identity_id: string | null
          provider_account_id: string
          provider_user_id: string
          claim_code: string
          status: 'available' | 'redeemed' | 'expired' | 'revoked'
          issued_at: string
          expires_on: string
          redeemed_at: string | null
          redeemed_by: string | null
          redemption_note: string | null
          created_at: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['line_offer_grants']['Row'], 'id' | 'created_at' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['line_offer_grants']['Insert']>
      }
      client_vouchers: {
        Row: {
          id: string
          store_id: string
          client_id: string
          voucher_product_id: string | null
          sale_number: string
          product_name_snapshot: string
          product_description_snapshot: string | null
          paid_amount: number
          payment_method: 'cash' | 'transfer' | 'card' | 'other'
          purchased_on: string
          expires_on: string | null
          notes: string | null
          status: 'active' | 'voided'
          source: 'sale' | 'opening_balance'
          imported_at: string | null
          imported_by: string | null
          import_notes: string | null
          created_by: string | null
          voided_by: string | null
          voided_at: string | null
          void_reason: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      client_voucher_items: {
        Row: {
          id: string
          store_id: string
          client_voucher_id: string
          service_id: string
          service_name_snapshot: string
          total_quantity: number
          adjustment_quantity: number
          reserved_quantity: number
          used_quantity: number
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      voucher_redemptions: {
        Row: {
          id: string
          store_id: string
          booking_id: string
          client_voucher_item_id: string
          status: 'reserved' | 'redeemed' | 'released'
          reserved_at: string
          redeemed_at: string | null
          released_at: string | null
          recognized_amount: number | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      voucher_ledger: {
        Row: {
          id: string
          store_id: string
          client_voucher_item_id: string
          redemption_id: string | null
          booking_id: string | null
          action: 'issued' | 'opening_usage' | 'reserved' | 'released' | 'redeemed' | 'restored' | 'adjusted' | 'voided'
          quantity: number
          available_after: number
          reserved_after: number
          used_after: number
          reason: string | null
          actor_user_id: string | null
          created_at: string
        }
        Insert: never
        Update: never
      }
      notification_settings: {
        Row: {
          id: string
          store_id: string
          booking_confirmed_enabled: boolean
          booking_received_enabled: boolean
          booking_cancelled_enabled: boolean
          booking_rescheduled_enabled: boolean
          reminder_enabled: boolean
          reminder_minutes_before: number
          post_session_review_enabled: boolean
          post_session_tips_enabled: boolean
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['notification_settings']['Row'], 'id' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['notification_settings']['Insert']>
      }
      notification_templates: {
        Row: {
          id: string
          store_id: string
          type: NotificationType
          content: string
          updated_at: string
        }
        Insert: Omit<Database['public']['Tables']['notification_templates']['Row'], 'id' | 'updated_at'>
        Update: Partial<Database['public']['Tables']['notification_templates']['Insert']>
      }
      pending_invitations: {
        Row: {
          id: string
          store_id: string
          email: string
          role: UserRole
          token: string
          created_by: string
          created_at: string
          expires_at: string
          accepted_at: string | null
          accepted_user_id: string | null
          processing_at: string | null
          email_sending_at: string | null
          email_sent_at: string | null
          email_send_attempts: number
          email_last_error: string | null
        }
        Insert: {
          id?: string
          store_id: string
          email: string
          role?: UserRole
          token?: string
          created_by: string
          created_at?: string
          expires_at?: string
          accepted_at?: string | null
          accepted_user_id?: string | null
          processing_at?: string | null
          email_sending_at?: string | null
          email_sent_at?: string | null
          email_send_attempts?: number
          email_last_error?: string | null
        }
        Update: Partial<Database['public']['Tables']['pending_invitations']['Insert']>
      }
      customer_channel_identities: {
        Row: {
          id: string
          store_id: string
          client_id: string
          channel: 'line' | 'messenger' | 'instagram'
          provider_account_id: string
          provider_user_id: string
          display_name: string | null
          avatar_url: string | null
          verified_at: string
          last_seen_at: string
          created_at: string
          updated_at: string
          deleted_at: string | null
          friend_status: 'unknown' | 'friend' | 'not_friend'
          friend_status_updated_at: string | null
          notifications_reachable: boolean | null
        }
        Insert: {
          id?: string
          store_id: string
          client_id: string
          channel: 'line' | 'messenger' | 'instagram'
          provider_account_id: string
          provider_user_id: string
          display_name?: string | null
          avatar_url?: string | null
          verified_at?: string
          last_seen_at?: string
          created_at?: string
          updated_at?: string
          deleted_at?: string | null
          friend_status?: 'unknown' | 'friend' | 'not_friend'
          friend_status_updated_at?: string | null
          notifications_reachable?: boolean | null
        }
        Update: Partial<Database['public']['Tables']['customer_channel_identities']['Insert']>
      }
      store_channel_connections: {
        Row: {
          id: string
          store_id: string
          channel: 'line' | 'messenger' | 'instagram'
          provider_id: string | null
          provider_name: string | null
          official_account_name: string | null
          official_account_basic_id: string | null
          login_channel_id: string
          liff_id: string
          connection_version: number
          status: 'active' | 'disconnected'
          connected_at: string
          disconnected_at: string | null
          created_by: string | null
          disconnected_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          store_id: string
          channel: 'line' | 'messenger' | 'instagram'
          provider_id?: string | null
          provider_name?: string | null
          official_account_name?: string | null
          official_account_basic_id?: string | null
          login_channel_id: string
          liff_id: string
          connection_version?: number
          status?: 'active' | 'disconnected'
          connected_at?: string
          disconnected_at?: string | null
          created_by?: string | null
          disconnected_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Database['public']['Tables']['store_channel_connections']['Insert']>
      }
      line_notification_outbox: {
        Row: {
          id: string
          store_id: string
          connection_id: string
          booking_id: string | null
          client_id: string
          identity_id: string
          event_type: NotificationType
          idempotency_key: string
          payload_snapshot: Json
          status: 'pending' | 'processing' | 'retry' | 'sent' | 'skipped' | 'dead'
          available_at: string
          attempt_count: number
          max_attempts: number
          locked_at: string | null
          sent_at: string | null
          skipped_at: string | null
          error_code: string | null
          http_status: number | null
          line_request_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      line_rich_menu_sets: {
        Row: {
          id: string
          store_id: string
          name: string
          status: 'draft' | 'publishing' | 'published' | 'failed'
          draft_config: Json
          active_publication_id: string | null
          last_error_code: string | null
          last_error_message: string | null
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: never
        Update: never
      }
      line_rich_menu_publications: {
        Row: {
          id: string
          set_id: string
          store_id: string
          version_number: number
          status: 'queued' | 'publishing' | 'published' | 'failed' | 'superseded'
          config_snapshot: Json
          line_resource_map: Json
          error_code: string | null
          error_message: string | null
          requested_by: string | null
          requested_at: string
          published_at: string | null
          finished_at: string | null
        }
        Insert: never
        Update: never
      }
      line_rich_menu_daily_metrics: {
        Row: {
          id: string
          store_id: string
          publication_id: string
          metric_date: string
          page_key: string | null
          area_key: string | null
          impressions: number
          clicks: number
          unique_users: number | null
          synced_at: string
        }
        Insert: never
        Update: never
      }
    }
    Views: {
      client_stats: {
        Row: {
          id: string
          store_id: string
          full_name: string
          phone: string
          email: string | null
          notes: string | null
          created_at: string
          updated_at: string | null
          booking_count: number
          completed_count: number
          cancelled_count: number
          total_spent: number
          avg_spent: number
          first_booking_at: string | null
          last_booking_at: string | null
          upcoming_count: number
          gender: 'male' | 'female' | 'unknown'
        }
      }
    }
    Functions: {
      list_my_store_memberships: {
        Args: Record<string, never>
        Returns: Array<{
          membership_id: string
          store_id: string
          store_name: string
          role: UserRole
          full_name: string
          practitioner_id: string | null
        }>
      }
      get_current_user_profile: {
        Args: Record<string, never>
        Returns: Array<{
          membership_id: string
          id: string
          email: string
          full_name: string
          role: UserRole
          practitioner_id: string | null
          store_id: string
          store_name: string
          created_at: string
          invited_by: string | null
          invited_at: string | null
          updated_at: string | null
          deleted_at: string | null
        }>
      }
      set_active_store: {
        Args: { p_store_id: string }
        Returns: Array<{
          membership_id: string
          id: string
          email: string
          full_name: string
          role: UserRole
          practitioner_id: string | null
          store_id: string
          store_name: string
          created_at: string
          invited_by: string | null
          invited_at: string | null
          updated_at: string | null
          deleted_at: string | null
        }>
      }
      complete_member_invitation_membership: {
        Args: { p_invitation_id: string; p_user_id: string; p_full_name: string }
        Returns: Array<{
          membership_id: string
          user_id: string
          email: string
          full_name: string
          role: UserRole
          store_id: string
        }>
      }
      is_platform_admin: {
        Args: Record<string, never>
        Returns: boolean
      }
      platform_list_stores: {
        Args: Record<string, never>
        Returns: Array<{
          id: string
          name: string
          store_code: string
          booking_enabled: boolean
          created_at: string
          provisioning_status: string
          first_admin_email: string | null
          admin_count: number
          pending_invitation_count: number
        }>
      }
      platform_create_store: {
        Args: {
          p_name: string
          p_admin_email: string
          p_admin_name: string
          p_address?: string | null
          p_phone?: string | null
        }
        Returns: {
          store_id: string
          store_name: string
          store_code: string
          invitation_token: string
          invitation_expires_at: string
        }
      }
      platform_get_store_overview: {
        Args: { p_store_id: string }
        Returns: Json
      }
      preview_practitioner_schedule_conflicts: {
        Args: { p_practitioner_id: string; p_schedule: Json }
        Returns: Json
      }
      save_practitioner_weekly_schedule: {
        Args: { p_practitioner_id: string; p_schedule: Json }
        Returns: Json
      }
      preview_practitioner_leave_conflicts: {
        Args: { p_practitioner_id: string; p_start_date: string; p_end_date: string }
        Returns: Json
      }
      preview_practitioner_leave_window_conflicts: {
        Args: {
          p_practitioner_id: string
          p_start_date: string
          p_start_time: string
          p_end_date: string
          p_end_time: string
        }
        Returns: Json
      }
      save_practitioner_leave: {
        Args: {
          p_practitioner_id: string
          p_start_date: string
          p_end_date: string
          p_reason?: string | null
        }
        Returns: Json
      }
      save_practitioner_leave_window: {
        Args: {
          p_practitioner_id: string
          p_start_date: string
          p_start_time: string
          p_end_date: string
          p_end_time: string
          p_reason?: string | null
        }
        Returns: Json
      }
      delete_practitioner_leave: {
        Args: { p_block_id: string }
        Returns: Json
      }
      validate_invitation_token: {
        Args: { p_token: string }
        Returns: Array<{
          valid: boolean
          store_id: string
          email: string
          role: UserRole
          message: string
        }>
      }
      search_clients: {
        Args: { p_query: string; p_store_id?: string; p_limit?: number }
        Returns: Array<{ id: string; full_name: string; phone: string; email: string | null }>
      }
      save_store_closure: {
        Args: {
          p_closure_id: string | null
          p_start_date: string
          p_end_date: string
          p_category: StoreClosureCategory
          p_public_label?: string
          p_internal_note?: string | null
        }
        Returns: Json
      }
      save_store_closure_window: {
        Args: {
          p_closure_id: string | null
          p_start_date: string
          p_start_time: string
          p_end_date: string
          p_end_time: string
          p_all_day: boolean
          p_category: StoreClosureCategory
          p_public_label?: string
          p_internal_note?: string | null
        }
        Returns: Json
      }
      preview_store_closure_window_conflicts: {
        Args: {
          p_start_date: string
          p_start_time: string
          p_end_date: string
          p_end_time: string
          p_all_day: boolean
        }
        Returns: Json
      }
      archive_store_closure: {
        Args: { p_closure_id: string }
        Returns: Json
      }
      get_public_store_closures: {
        Args: { p_store_id: string; p_start_date: string; p_end_date: string }
        Returns: Array<{
          start_date: string
          end_date: string
          public_label: string
        }>
      }
      get_public_store_closure_windows: {
        Args: { p_store_id: string; p_start_date: string; p_end_date: string }
        Returns: Array<{
          id: string
          start_date: string
          end_date: string
          starts_at: string
          ends_at: string
          all_day: boolean
          public_label: string
        }>
      }
      get_client_bookings: {
        Args: { p_client_id: string; p_limit?: number }
        Returns: Array<{
          id: string
          start_time: string
          end_time: string
          status: BookingStatus
          price: number
          notes: string | null
          practitioner_name: string
          service_name: string
          service_duration: number
        }>
      }
      manage_store_line_connection: {
        Args: {
          p_action: 'connect' | 'disconnect'
          p_provider_id?: string | null
          p_provider_name?: string | null
          p_official_account_name?: string | null
          p_official_account_basic_id?: string | null
          p_line_login_channel_id?: string | null
          p_liff_id?: string | null
        }
        Returns: Json
      }
      get_store_line_messaging_status: {
        Args: Record<string, never>
        Returns: Array<{
          connection_id: string
          provider_id: string
          messaging_channel_id: string
          bot_basic_id: string | null
          bot_display_name: string
          status: 'active' | 'disconnected' | 'error'
          verified_at: string
          webhook_path: string
        }>
      }
      save_voucher_product: {
        Args: {
          p_product_id: string | null
          p_name: string
          p_description: string | null
          p_selling_price: number
          p_validity_days: number | null
          p_active: boolean
          p_items: Json
        }
        Returns: Json
      }
      archive_voucher_product: {
        Args: { p_product_id: string }
        Returns: Json
      }
      save_line_welcome_offer: {
        Args: {
          p_offer_id: string | null
          p_name: string
          p_offer_type: 'coupon' | 'experience'
          p_title: string
          p_description: string | null
          p_discount_type: 'percent' | 'fixed' | 'free_service'
          p_discount_value: number
          p_service_id: string | null
          p_validity_days: number
          p_starts_on: string | null
          p_ends_on: string | null
          p_active: boolean
          p_send_on_follow: boolean
        }
        Returns: Json
      }
      archive_line_welcome_offer: {
        Args: { p_offer_id: string }
        Returns: Json
      }
      redeem_line_offer: {
        Args: { p_grant_id: string; p_redemption_note?: string | null }
        Returns: Json
      }
      sell_voucher_product: {
        Args: {
          p_product_id: string
          p_client_id: string
          p_purchased_on?: string
          p_paid_amount?: number | null
          p_payment_method?: 'cash' | 'transfer' | 'card' | 'other'
          p_notes?: string | null
        }
        Returns: Json
      }
      void_client_voucher: {
        Args: { p_client_voucher_id: string; p_reason: string }
        Returns: Json
      }
      adjust_client_voucher_item: {
        Args: {
          p_client_voucher_item_id: string
          p_quantity_delta: number
          p_reason: string
        }
        Returns: Json
      }
      import_client_voucher_opening_balance: {
        Args: {
          p_product_id: string
          p_client_id: string
          p_purchased_on: string
          p_expires_on: string | null
          p_paid_amount: number
          p_import_notes: string
          p_items: Json
        }
        Returns: Json
      }
      set_booking_voucher: {
        Args: {
          p_booking_id: string
          p_use_voucher: boolean
          p_client_voucher_item_id?: string | null
        }
        Returns: Json
      }
      reopen_completed_booking: {
        Args: { p_booking_id: string }
        Returns: Json
      }
      upsert_booking_with_voucher: {
        Args: {
          p_booking_id: string | null
          p_client_id: string
          p_practitioner_id: string
          p_service_id: string
          p_start_time: string
          p_end_time: string
          p_buffer_minutes?: number
          p_notes?: string | null
          p_store_id?: string
          p_price?: number | null
          p_voucher_mode?: 'auto' | 'specific' | 'none'
          p_client_voucher_item_id?: string | null
        }
        Returns: Json
      }
      upsert_booking_with_voucher_admin_override: {
        Args: {
          p_booking_id: string | null
          p_client_id: string
          p_practitioner_id: string
          p_service_id: string
          p_start_time: string
          p_end_time: string
          p_buffer_minutes?: number
          p_notes?: string | null
          p_store_id?: string
          p_price?: number | null
          p_voucher_mode?: 'auto' | 'specific' | 'none'
          p_client_voucher_item_id?: string | null
          p_override_reason: string
        }
        Returns: Json
      }
      create_recurring_bookings_with_voucher: {
        Args: {
          p_client_id: string
          p_practitioner_id: string
          p_service_id: string
          p_start_time: string
          p_end_time: string
          p_interval_weeks: number
          p_occurrence_count: number
          p_idempotency_key: string
          p_buffer_minutes?: number
          p_notes?: string | null
          p_store_id?: string
          p_price?: number | null
          p_voucher_mode?: 'auto' | 'specific' | 'none'
          p_client_voucher_item_id?: string | null
        }
        Returns: Json
      }
      create_recurring_bookings_with_voucher_admin_override: {
        Args: {
          p_client_id: string
          p_practitioner_id: string
          p_service_id: string
          p_start_time: string
          p_end_time: string
          p_interval_weeks: number
          p_occurrence_count: number
          p_idempotency_key: string
          p_buffer_minutes?: number
          p_notes?: string | null
          p_store_id?: string
          p_price?: number | null
          p_voucher_mode?: 'auto' | 'specific' | 'none'
          p_client_voucher_item_id?: string | null
          p_override_reason: string
        }
        Returns: Json
      }
      cancel_booking_scope: {
        Args: { p_booking_id: string; p_scope?: 'single' | 'future' }
        Returns: Json
      }
      save_line_rich_menu_draft: {
        Args: { p_name: string; p_config: Json }
        Returns: Json
      }
      queue_line_rich_menu_publication: {
        Args: { p_set_id: string }
        Returns: Json
      }
    }
  }
}

// Convenience types for use in components
export type Store = Database['public']['Tables']['stores']['Row']
export type User = Database['public']['Tables']['users']['Row']
export type Practitioner = Database['public']['Tables']['practitioners']['Row']
export type Client = Database['public']['Tables']['clients']['Row']
export type StoreChannelConnection = Database['public']['Tables']['store_channel_connections']['Row']
export type LineRichMenuSet = Database['public']['Tables']['line_rich_menu_sets']['Row']
export type LineRichMenuPublication = Database['public']['Tables']['line_rich_menu_publications']['Row']
export type LineRichMenuDailyMetric = Database['public']['Tables']['line_rich_menu_daily_metrics']['Row']
export type Service = Database['public']['Tables']['services']['Row']
export type Booking = Database['public']['Tables']['bookings']['Row']
export type StoreClosure = Database['public']['Tables']['store_closures']['Row']
export type VoucherProduct = Database['public']['Tables']['voucher_products']['Row']
export type VoucherProductItem = Database['public']['Tables']['voucher_product_items']['Row']
export type LineWelcomeOffer = Database['public']['Tables']['line_welcome_offers']['Row']
export type LineOfferGrant = Database['public']['Tables']['line_offer_grants']['Row']
export type ClientVoucher = Database['public']['Tables']['client_vouchers']['Row']
export type ClientVoucherItem = Database['public']['Tables']['client_voucher_items']['Row']
export type VoucherRedemption = Database['public']['Tables']['voucher_redemptions']['Row']
export type VoucherLedgerEntry = Database['public']['Tables']['voucher_ledger']['Row']

export type BookingWithRelations = Booking & {
  client: Client
  practitioner: Practitioner
  service: Service
}
export type ClientStat = Database['public']['Views']['client_stats']['Row']
