export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      nexgigs_account_deletions: {
        Row: {
          erase_problems: string[]
          last_postponed_at: string | null
          open_items: Json | null
          postponed_count: number
          request_note: string | null
          requested_by: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          erase_problems?: string[]
          last_postponed_at?: string | null
          open_items?: Json | null
          postponed_count?: number
          request_note?: string | null
          requested_by?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          erase_problems?: string[]
          last_postponed_at?: string | null
          open_items?: Json | null
          postponed_count?: number
          request_note?: string | null
          requested_by?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      nexgigs_ai_calls: {
        Row: {
          created_at: string
          feature: string
          id: string
          input_tokens: number
          model: string
          outcome: string
          output_tokens: number
        }
        Insert: {
          created_at?: string
          feature: string
          id?: string
          input_tokens: number
          model: string
          outcome: string
          output_tokens: number
        }
        Update: {
          created_at?: string
          feature?: string
          id?: string
          input_tokens?: number
          model?: string
          outcome?: string
          output_tokens?: number
        }
        Relationships: []
      }
      nexgigs_ai_usage: {
        Row: {
          feature: string
          id: string
          used_at: string
          user_id: string
        }
        Insert: {
          feature: string
          id?: string
          used_at?: string
          user_id: string
        }
        Update: {
          feature?: string
          id?: string
          used_at?: string
          user_id?: string
        }
        Relationships: []
      }
      nexgigs_applications: {
        Row: {
          bid_amount: number | null
          created_at: string | null
          estimated_completion: string | null
          gigger_id: string | null
          id: string
          job_id: string | null
          message: string | null
          status: string | null
        }
        Insert: {
          bid_amount?: number | null
          created_at?: string | null
          estimated_completion?: string | null
          gigger_id?: string | null
          id?: string
          job_id?: string | null
          message?: string | null
          status?: string | null
        }
        Update: {
          bid_amount?: number | null
          created_at?: string | null
          estimated_completion?: string | null
          gigger_id?: string | null
          id?: string
          job_id?: string | null
          message?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_applications_gigger_id_fkey"
            columns: ["gigger_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_applications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_audit_log: {
        Row: {
          action: string
          created_at: string | null
          id: string
          metadata: Json | null
          resource_id: string | null
          resource_type: string | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string | null
          id?: string
          metadata?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          id?: string
          metadata?: Json | null
          resource_id?: string | null
          resource_type?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_audit_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_beta_testers: {
        Row: {
          created_at: string
          device_type: string
          email: string
          id: string
          invited: boolean | null
          invited_at: string | null
          notes: string | null
        }
        Insert: {
          created_at?: string
          device_type?: string
          email: string
          id?: string
          invited?: boolean | null
          invited_at?: string | null
          notes?: string | null
        }
        Update: {
          created_at?: string
          device_type?: string
          email?: string
          id?: string
          invited?: boolean | null
          invited_at?: string | null
          notes?: string | null
        }
        Relationships: []
      }
      nexgigs_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      nexgigs_businesses: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          business_type: string
          city: string | null
          created_at: string
          description: string | null
          hiring_categories: string[] | null
          id: string
          logo_url: string | null
          name: string
          owner_user_id: string
          rejection_reason: string | null
          slug: string
          state: string | null
          status: string
          team_size: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          business_type?: string
          city?: string | null
          created_at?: string
          description?: string | null
          hiring_categories?: string[] | null
          id?: string
          logo_url?: string | null
          name: string
          owner_user_id: string
          rejection_reason?: string | null
          slug: string
          state?: string | null
          status?: string
          team_size?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          business_type?: string
          city?: string | null
          created_at?: string
          description?: string | null
          hiring_categories?: string[] | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_user_id?: string
          rejection_reason?: string | null
          slug?: string
          state?: string | null
          status?: string
          team_size?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      nexgigs_city_centres: {
        Row: {
          kind: string
          label: string
          latitude: number
          longitude: number
          place_key: string
          state: string | null
        }
        Insert: {
          kind: string
          label: string
          latitude: number
          longitude: number
          place_key: string
          state?: string | null
        }
        Update: {
          kind?: string
          label?: string
          latitude?: number
          longitude?: number
          place_key?: string
          state?: string | null
        }
        Relationships: []
      }
      nexgigs_contact_exchanges: {
        Row: {
          approved_at: string | null
          created_at: string | null
          expires_at: string | null
          id: string
          job_id: string | null
          order_id: string | null
          requester_email: string | null
          requester_id: string | null
          requester_phone: string | null
          requester_social: string | null
          share_email: boolean | null
          share_phone: boolean | null
          share_social: boolean | null
          status: string | null
          target_email: string | null
          target_id: string | null
          target_phone: string | null
          target_social: string | null
        }
        Insert: {
          approved_at?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          job_id?: string | null
          order_id?: string | null
          requester_email?: string | null
          requester_id?: string | null
          requester_phone?: string | null
          requester_social?: string | null
          share_email?: boolean | null
          share_phone?: boolean | null
          share_social?: boolean | null
          status?: string | null
          target_email?: string | null
          target_id?: string | null
          target_phone?: string | null
          target_social?: string | null
        }
        Update: {
          approved_at?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          job_id?: string | null
          order_id?: string | null
          requester_email?: string | null
          requester_id?: string | null
          requester_phone?: string | null
          requester_social?: string | null
          share_email?: boolean | null
          share_phone?: boolean | null
          share_social?: boolean | null
          status?: string | null
          target_email?: string | null
          target_id?: string | null
          target_phone?: string | null
          target_social?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_contact_exchanges_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_contact_exchanges_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_contact_exchanges_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_contact_exchanges_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_conversations: {
        Row: {
          created_at: string | null
          id: string
          job_id: string | null
          last_message_at: string | null
          last_message_preview: string | null
          participant_1_id: string | null
          participant_1_unread: number | null
          participant_2_id: string | null
          participant_2_unread: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          job_id?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          participant_1_id?: string | null
          participant_1_unread?: number | null
          participant_2_id?: string | null
          participant_2_unread?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          job_id?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          participant_1_id?: string | null
          participant_1_unread?: number | null
          participant_2_id?: string | null
          participant_2_unread?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_conversations_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_conversations_participant_1_id_fkey"
            columns: ["participant_1_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_conversations_participant_2_id_fkey"
            columns: ["participant_2_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_credits: {
        Row: {
          amount: number
          created_at: string
          description: string | null
          id: string
          type: string
          user_id: string
          xp_spent: number | null
        }
        Insert: {
          amount?: number
          created_at?: string
          description?: string | null
          id?: string
          type: string
          user_id: string
          xp_spent?: number | null
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string | null
          id?: string
          type?: string
          user_id?: string
          xp_spent?: number | null
        }
        Relationships: []
      }
      nexgigs_email_log: {
        Row: {
          created_at: string | null
          email_to: string
          error: string | null
          id: string
          status: string | null
          subject: string
          template: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          email_to: string
          error?: string | null
          id?: string
          status?: string | null
          subject: string
          template?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          email_to?: string
          error?: string | null
          id?: string
          status?: string | null
          subject?: string
          template?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_email_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_favorites: {
        Row: {
          created_at: string | null
          id: string
          item_id: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          item_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          item_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_favorites_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_follows: {
        Row: {
          created_at: string | null
          follower_id: string | null
          following_id: string | null
          id: string
        }
        Insert: {
          created_at?: string | null
          follower_id?: string | null
          following_id?: string | null
          id?: string
        }
        Update: {
          created_at?: string | null
          follower_id?: string | null
          following_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_follows_following_id_fkey"
            columns: ["following_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_demand_alerts: {
        Row: {
          category: string
          sent_at: string
          user_id: string
        }
        Insert: {
          category: string
          sent_at?: string
          user_id: string
        }
        Update: {
          category?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      nexgigs_earnings_goals: {
        Row: {
          daily: number
          monthly: number
          updated_at: string
          user_id: string
          weekly: number
        }
        Insert: {
          daily: number
          monthly: number
          updated_at?: string
          user_id: string
          weekly: number
        }
        Update: {
          daily?: number
          monthly?: number
          updated_at?: string
          user_id?: string
          weekly?: number
        }
        Relationships: []
      }
      nexgigs_founder_badges: {
        Row: {
          created_at: string
          founder_number: number
          user_id: string
        }
        Insert: {
          created_at?: string
          founder_number: number
          user_id: string
        }
        Update: {
          created_at?: string
          founder_number?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_founder_badges_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_feature_requests: {
        Row: {
          business_name: string
          consented_at: string
          contact_name: string
          contact_pref: string | null
          created_at: string
          email: string | null
          id: string
          in_launch_area: boolean
          link: string | null
          note: string | null
          phone: string | null
          signup_source: string | null
          what_they_do: string
          zip_code: string
        }
        Insert: {
          business_name: string
          consented_at: string
          contact_name: string
          contact_pref?: string | null
          created_at?: string
          email?: string | null
          id?: string
          in_launch_area: boolean
          link?: string | null
          note?: string | null
          phone?: string | null
          signup_source?: string | null
          what_they_do: string
          zip_code: string
        }
        Update: {
          business_name?: string
          consented_at?: string
          contact_name?: string
          contact_pref?: string | null
          created_at?: string
          email?: string | null
          id?: string
          in_launch_area?: boolean
          link?: string | null
          note?: string | null
          phone?: string | null
          signup_source?: string | null
          what_they_do?: string
          zip_code?: string
        }
        Relationships: []
      }
      nexgigs_founders: {
        Row: {
          business_name: string | null
          consented_at: string
          created_at: string
          device: string
          email: string
          first_name: string
          id: string
          in_launch_area: boolean
          instagram: string | null
          linked_at: string | null
          manage_token: string
          offers: string
          perk_plan: string | null
          perk_plan_chosen_at: string | null
          perk_plan_switched_at: string | null
          play_added_at: string | null
          play_email: string | null
          referral_code: string
          referred_by: string | null
          signup_source: string | null
          unsubscribed_at: string | null
          user_id: string | null
          zip_code: string
        }
        Insert: {
          business_name?: string | null
          consented_at: string
          created_at?: string
          device: string
          email: string
          first_name: string
          id?: string
          in_launch_area: boolean
          instagram?: string | null
          linked_at?: string | null
          manage_token?: string
          offers: string
          perk_plan?: string | null
          perk_plan_chosen_at?: string | null
          perk_plan_switched_at?: string | null
          play_added_at?: string | null
          play_email?: string | null
          referral_code: string
          referred_by?: string | null
          signup_source?: string | null
          unsubscribed_at?: string | null
          user_id?: string | null
          zip_code: string
        }
        Update: {
          business_name?: string | null
          consented_at?: string
          created_at?: string
          device?: string
          email?: string
          first_name?: string
          id?: string
          in_launch_area?: boolean
          instagram?: string | null
          linked_at?: string | null
          manage_token?: string
          offers?: string
          perk_plan?: string | null
          perk_plan_chosen_at?: string | null
          perk_plan_switched_at?: string | null
          play_added_at?: string | null
          play_email?: string | null
          referral_code?: string
          referred_by?: string | null
          signup_source?: string | null
          unsubscribed_at?: string | null
          user_id?: string | null
          zip_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_founders_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "nexgigs_founders"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_ghost_counts: {
        Row: {
          ghosts_last_90_days: number | null
          is_on_wall: boolean | null
          last_updated: string | null
          total_ghosts: number | null
          user_id: string
          wall_added_at: string | null
        }
        Insert: {
          ghosts_last_90_days?: number | null
          is_on_wall?: boolean | null
          last_updated?: string | null
          total_ghosts?: number | null
          user_id: string
          wall_added_at?: string | null
        }
        Update: {
          ghosts_last_90_days?: number | null
          is_on_wall?: boolean | null
          last_updated?: string | null
          total_ghosts?: number | null
          user_id?: string
          wall_added_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_ghost_counts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_ghost_reports: {
        Row: {
          created_at: string | null
          description: string | null
          ghost_type: string
          id: string
          job_id: string | null
          reported_id: string | null
          reporter_id: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          ghost_type: string
          id?: string
          job_id?: string | null
          reported_id?: string | null
          reporter_id?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          ghost_type?: string
          id?: string
          job_id?: string | null
          reported_id?: string | null
          reporter_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_ghost_reports_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_ghost_reports_reported_id_fkey"
            columns: ["reported_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_ghost_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_guild_members: {
        Row: {
          guild_id: string | null
          id: string
          joined_at: string | null
          role: string | null
          user_id: string | null
        }
        Insert: {
          guild_id?: string | null
          id?: string
          joined_at?: string | null
          role?: string | null
          user_id?: string | null
        }
        Update: {
          guild_id?: string | null
          id?: string
          joined_at?: string | null
          role?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_guild_members_guild_id_fkey"
            columns: ["guild_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_guilds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_guild_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_guilds: {
        Row: {
          average_rating: number | null
          categories: string[] | null
          city: string | null
          created_at: string | null
          description: string | null
          id: string
          leader_id: string | null
          logo_url: string | null
          name: string
          state: string | null
          total_gigs_completed: number | null
          total_members: number | null
        }
        Insert: {
          average_rating?: number | null
          categories?: string[] | null
          city?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          leader_id?: string | null
          logo_url?: string | null
          name: string
          state?: string | null
          total_gigs_completed?: number | null
          total_members?: number | null
        }
        Update: {
          average_rating?: number | null
          categories?: string[] | null
          city?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          leader_id?: string | null
          logo_url?: string | null
          name?: string
          state?: string | null
          total_gigs_completed?: number | null
          total_members?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_guilds_leader_id_fkey"
            columns: ["leader_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_hired_jobs: {
        Row: {
          application_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          charge_id: string | null
          checkout_expires_at: string | null
          checkout_session_id: string | null
          confirm_by: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          done_at: string | null
          gigger_commission_rate: number | null
          gigger_payout_cents: number | null
          hirer_total_cents: number | null
          paid_at: string | null
          payout_transfer_id: string | null
          platform_fee_cents: number | null
          poster_fee_rate: number | null
          problem_note: string | null
          problem_reported_at: string | null
          refund_id: string | null
          claimed_at: string | null
          status_before: string | null
          money_attempts: number
          agreed_price: number
          completed_at: string | null
          created_at: string | null
          escrow_amount: number | null
          escrow_payment_intent_id: string | null
          gigger_id: string | null
          gigger_location_lat: number | null
          gigger_location_lng: number | null
          gigger_location_updated_at: string | null
          id: string
          job_id: string | null
          job_timer_paused_at: string | null
          job_timer_started_at: string | null
          location_sharing_active: boolean | null
          payment_released_at: string | null
          poster_id: string | null
          started_at: string | null
          status: string | null
          total_tracked_hours: number | null
        }
        Insert: {
          application_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          charge_id?: string | null
          checkout_expires_at?: string | null
          checkout_session_id?: string | null
          confirm_by?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          done_at?: string | null
          gigger_commission_rate?: number | null
          gigger_payout_cents?: number | null
          hirer_total_cents?: number | null
          paid_at?: string | null
          payout_transfer_id?: string | null
          platform_fee_cents?: number | null
          poster_fee_rate?: number | null
          problem_note?: string | null
          problem_reported_at?: string | null
          refund_id?: string | null
          claimed_at?: string | null
          status_before?: string | null
          money_attempts?: number
          agreed_price: number
          completed_at?: string | null
          created_at?: string | null
          escrow_amount?: number | null
          escrow_payment_intent_id?: string | null
          gigger_id?: string | null
          gigger_location_lat?: number | null
          gigger_location_lng?: number | null
          gigger_location_updated_at?: string | null
          id?: string
          job_id?: string | null
          job_timer_paused_at?: string | null
          job_timer_started_at?: string | null
          location_sharing_active?: boolean | null
          payment_released_at?: string | null
          poster_id?: string | null
          started_at?: string | null
          status?: string | null
          total_tracked_hours?: number | null
        }
        Update: {
          application_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          charge_id?: string | null
          checkout_expires_at?: string | null
          checkout_session_id?: string | null
          confirm_by?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          done_at?: string | null
          gigger_commission_rate?: number | null
          gigger_payout_cents?: number | null
          hirer_total_cents?: number | null
          paid_at?: string | null
          payout_transfer_id?: string | null
          platform_fee_cents?: number | null
          poster_fee_rate?: number | null
          problem_note?: string | null
          problem_reported_at?: string | null
          refund_id?: string | null
          claimed_at?: string | null
          status_before?: string | null
          money_attempts?: number
          agreed_price?: number
          completed_at?: string | null
          created_at?: string | null
          escrow_amount?: number | null
          escrow_payment_intent_id?: string | null
          gigger_id?: string | null
          gigger_location_lat?: number | null
          gigger_location_lng?: number | null
          gigger_location_updated_at?: string | null
          id?: string
          job_id?: string | null
          job_timer_paused_at?: string | null
          job_timer_started_at?: string | null
          location_sharing_active?: boolean | null
          payment_released_at?: string | null
          poster_id?: string | null
          started_at?: string | null
          status?: string | null
          total_tracked_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_hired_jobs_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_hired_jobs_gigger_id_fkey"
            columns: ["gigger_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_hired_jobs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_hired_jobs_poster_id_fkey"
            columns: ["poster_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_insurance_policies: {
        Row: {
          active_from: string
          active_until: string
          coverage_amount: number
          created_at: string | null
          id: string
          job_id: string | null
          policy_number: string | null
          policy_type: string
          premium_paid: number
          provider: string | null
          status: string | null
          user_id: string | null
        }
        Insert: {
          active_from: string
          active_until: string
          coverage_amount: number
          created_at?: string | null
          id?: string
          job_id?: string | null
          policy_number?: string | null
          policy_type: string
          premium_paid: number
          provider?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          active_from?: string
          active_until?: string
          coverage_amount?: number
          created_at?: string | null
          id?: string
          job_id?: string | null
          policy_number?: string | null
          policy_type?: string
          premium_paid?: number
          provider?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_insurance_policies_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_insurance_policies_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_job_alerts: {
        Row: {
          alert_name: string
          categories: string[] | null
          city: string | null
          created_at: string | null
          duration_types: string[] | null
          id: string
          is_active: boolean | null
          keywords: string | null
          last_triggered: string | null
          max_pay: number | null
          min_pay: number | null
          radius_miles: number | null
          user_id: string | null
        }
        Insert: {
          alert_name: string
          categories?: string[] | null
          city?: string | null
          created_at?: string | null
          duration_types?: string[] | null
          id?: string
          is_active?: boolean | null
          keywords?: string | null
          last_triggered?: string | null
          max_pay?: number | null
          min_pay?: number | null
          radius_miles?: number | null
          user_id?: string | null
        }
        Update: {
          alert_name?: string
          categories?: string[] | null
          city?: string | null
          created_at?: string | null
          duration_types?: string[] | null
          id?: string
          is_active?: boolean | null
          keywords?: string | null
          last_triggered?: string | null
          max_pay?: number | null
          min_pay?: number | null
          radius_miles?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_job_alerts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_job_check_ins: {
        Row: {
          check_in_type: string
          created_at: string | null
          hired_job_id: string | null
          id: string
          latitude: number | null
          longitude: number | null
          note: string | null
          user_id: string | null
        }
        Insert: {
          check_in_type: string
          created_at?: string | null
          hired_job_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          note?: string | null
          user_id?: string | null
        }
        Update: {
          check_in_type?: string
          created_at?: string | null
          hired_job_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          note?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_job_check_ins_hired_job_id_fkey"
            columns: ["hired_job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_job_check_ins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_job_schedules: {
        Row: {
          created_at: string | null
          gigger_confirmed: boolean | null
          gigger_id: string | null
          google_calendar_event_id: string | null
          hired_job_id: string | null
          id: string
          job_id: string | null
          notes: string | null
          poster_confirmed: boolean | null
          poster_id: string | null
          reminder_1h_sent: boolean | null
          reminder_24h_sent: boolean | null
          scheduled_date: string
          scheduled_time_end: string | null
          scheduled_time_start: string
          status: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          gigger_confirmed?: boolean | null
          gigger_id?: string | null
          google_calendar_event_id?: string | null
          hired_job_id?: string | null
          id?: string
          job_id?: string | null
          notes?: string | null
          poster_confirmed?: boolean | null
          poster_id?: string | null
          reminder_1h_sent?: boolean | null
          reminder_24h_sent?: boolean | null
          scheduled_date: string
          scheduled_time_end?: string | null
          scheduled_time_start: string
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          gigger_confirmed?: boolean | null
          gigger_id?: string | null
          google_calendar_event_id?: string | null
          hired_job_id?: string | null
          id?: string
          job_id?: string | null
          notes?: string | null
          poster_confirmed?: boolean | null
          poster_id?: string | null
          reminder_1h_sent?: boolean | null
          reminder_24h_sent?: boolean | null
          scheduled_date?: string
          scheduled_time_end?: string | null
          scheduled_time_start?: string
          status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_job_schedules_gigger_id_fkey"
            columns: ["gigger_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_job_schedules_hired_job_id_fkey"
            columns: ["hired_job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_job_schedules_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_job_schedules_poster_id_fkey"
            columns: ["poster_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_job_views: {
        Row: {
          created_at: string | null
          duration_seconds: number | null
          id: string
          job_id: string | null
          viewer_id: string | null
          viewer_ip: string | null
        }
        Insert: {
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          job_id?: string | null
          viewer_id?: string | null
          viewer_ip?: string | null
        }
        Update: {
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          job_id?: string | null
          viewer_id?: string | null
          viewer_ip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_job_views_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_job_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_jobs: {
        Row: {
          address: string | null
          applications_count: number | null
          category: string
          city: string
          created_at: string | null
          description: string
          duration_type: string
          end_date: string | null
          estimated_hours: number | null
          hourly_rate: number | null
          id: string
          is_remote: boolean | null
          is_team_job: boolean | null
          is_urgent: boolean | null
          job_type: string
          latitude: number | null
          longitude: number | null
          milestone_count: number | null
          neighborhood: string | null
          poster_id: string | null
          price: number | null
          price_max: number | null
          price_min: number | null
          requires_background_check: boolean | null
          requires_license: boolean | null
          saves_count: number | null
          start_date: string | null
          state: string
          status: string | null
          subcategory: string | null
          team_size_needed: number | null
          title: string
          unique_views: number | null
          updated_at: string | null
          urgent_boost_expires_at: string | null
          verification_required: string | null
          views_count: number | null
          zip_code: string
        }
        Insert: {
          address?: string | null
          applications_count?: number | null
          category: string
          city: string
          created_at?: string | null
          description: string
          duration_type: string
          end_date?: string | null
          estimated_hours?: number | null
          hourly_rate?: number | null
          id?: string
          is_remote?: boolean | null
          is_team_job?: boolean | null
          is_urgent?: boolean | null
          job_type: string
          latitude?: number | null
          longitude?: number | null
          milestone_count?: number | null
          neighborhood?: string | null
          poster_id?: string | null
          price?: number | null
          price_max?: number | null
          price_min?: number | null
          requires_background_check?: boolean | null
          requires_license?: boolean | null
          saves_count?: number | null
          start_date?: string | null
          state: string
          status?: string | null
          subcategory?: string | null
          team_size_needed?: number | null
          title: string
          unique_views?: number | null
          updated_at?: string | null
          urgent_boost_expires_at?: string | null
          verification_required?: string | null
          views_count?: number | null
          zip_code: string
        }
        Update: {
          address?: string | null
          applications_count?: number | null
          category?: string
          city?: string
          created_at?: string | null
          description?: string
          duration_type?: string
          end_date?: string | null
          estimated_hours?: number | null
          hourly_rate?: number | null
          id?: string
          is_remote?: boolean | null
          is_team_job?: boolean | null
          is_urgent?: boolean | null
          job_type?: string
          latitude?: number | null
          longitude?: number | null
          milestone_count?: number | null
          neighborhood?: string | null
          poster_id?: string | null
          price?: number | null
          price_max?: number | null
          price_min?: number | null
          requires_background_check?: boolean | null
          requires_license?: boolean | null
          saves_count?: number | null
          start_date?: string | null
          state?: string
          status?: string | null
          subcategory?: string | null
          team_size_needed?: number | null
          title?: string
          unique_views?: number | null
          updated_at?: string | null
          urgent_boost_expires_at?: string | null
          verification_required?: string | null
          views_count?: number | null
          zip_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_jobs_poster_id_fkey"
            columns: ["poster_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_messages: {
        Row: {
          content: string
          conversation_id: string | null
          created_at: string | null
          id: string
          is_hire_proposal: boolean | null
          is_read: boolean | null
          proposal_job_details: Json | null
          sender_id: string | null
        }
        Insert: {
          content: string
          conversation_id?: string | null
          created_at?: string | null
          id?: string
          is_hire_proposal?: boolean | null
          is_read?: boolean | null
          proposal_job_details?: Json | null
          sender_id?: string | null
        }
        Update: {
          content?: string
          conversation_id?: string | null
          created_at?: string | null
          id?: string
          is_hire_proposal?: boolean | null
          is_read?: boolean | null
          proposal_job_details?: Json | null
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_milestones: {
        Row: {
          amount: number | null
          approved_at: string | null
          completed_at: string | null
          created_at: string | null
          description: string | null
          id: string
          job_id: string | null
          milestone_number: number
          percentage: number
          photo_proof_urls: string[] | null
          status: string | null
          title: string
        }
        Insert: {
          amount?: number | null
          approved_at?: string | null
          completed_at?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          job_id?: string | null
          milestone_number: number
          percentage: number
          photo_proof_urls?: string[] | null
          status?: string | null
          title: string
        }
        Update: {
          amount?: number | null
          approved_at?: string | null
          completed_at?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          job_id?: string | null
          milestone_number?: number
          percentage?: number
          photo_proof_urls?: string[] | null
          status?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_milestones_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_notifications: {
        Row: {
          action_url: string | null
          body: string | null
          created_at: string | null
          id: string
          is_read: boolean | null
          link: string | null
          message: string | null
          metadata: Json | null
          title: string
          type: string
          user_id: string | null
        }
        Insert: {
          action_url?: string | null
          body?: string | null
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          link?: string | null
          message?: string | null
          metadata?: Json | null
          title: string
          type: string
          user_id?: string | null
        }
        Update: {
          action_url?: string | null
          body?: string | null
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          link?: string | null
          message?: string | null
          metadata?: Json | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_portfolio: {
        Row: {
          before_url: string | null
          category: string | null
          created_at: string | null
          description: string | null
          id: string
          is_verified: boolean | null
          job_id: string | null
          media_type: string
          media_url: string
          poster_verified_at: string | null
          title: string | null
          user_id: string | null
        }
        Insert: {
          before_url?: string | null
          category?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_verified?: boolean | null
          job_id?: string | null
          media_type: string
          media_url: string
          poster_verified_at?: string | null
          title?: string | null
          user_id?: string | null
        }
        Update: {
          before_url?: string | null
          category?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_verified?: boolean | null
          job_id?: string | null
          media_type?: string
          media_url?: string
          poster_verified_at?: string | null
          title?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_portfolio_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_profiles: {
        Row: {
          avatar_url: string | null
          background_checked: boolean | null
          banner_url: string | null
          bio: string | null
          business_banner_url: string | null
          business_description: string | null
          business_logo_url: string | null
          business_name: string | null
          business_type: string | null
          business_verified: boolean | null
          business_website: string | null
          checkr_candidate_id: string | null
          checkr_completed_at: string | null
          checkr_report_id: string | null
          checkr_status: string | null
          city: string
          contact_email_public: string | null
          contact_phone: string | null
          contact_social: string | null
          created_at: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          first_name: string
          followers_count: number | null
          following_count: number | null
          hiring_categories: string[] | null
          id: string
          identity_verified: boolean | null
          is_admin: boolean | null
          is_business: boolean | null
          is_gigger: boolean | null
          is_poster: boolean | null
          languages: string[] | null
          last_initial: string
          latitude: number | null
          longitude: number | null
          neighborhood: string | null
          onboarding_checklist_dismissed: boolean | null
          onboarding_tour_completed: boolean | null
          onboarding_welcomed: boolean | null
          persona_inquiry_id: string | null
          persona_verified_at: string | null
          share_email_enabled: boolean | null
          share_phone_enabled: boolean | null
          share_social_enabled: boolean | null
          state: string
          stripe_connect_account_id: string | null
          stripe_customer_id: string | null
          team_size: string | null
          verification_tier: string | null
          zip_code: string
          suspended_at: string | null
          suspension_reason: string | null
          shop_closed_at: string | null
          shop_closed_for_deletion: boolean
          deletion_requested_at: string | null
          deletion_scheduled_for: string | null
          erased_at: string | null
        }
        Insert: {
          avatar_url?: string | null
          background_checked?: boolean | null
          banner_url?: string | null
          bio?: string | null
          business_banner_url?: string | null
          business_description?: string | null
          business_logo_url?: string | null
          business_name?: string | null
          business_type?: string | null
          business_verified?: boolean | null
          business_website?: string | null
          checkr_candidate_id?: string | null
          checkr_completed_at?: string | null
          checkr_report_id?: string | null
          checkr_status?: string | null
          city: string
          contact_email_public?: string | null
          contact_phone?: string | null
          contact_social?: string | null
          created_at?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name: string
          followers_count?: number | null
          following_count?: number | null
          hiring_categories?: string[] | null
          id: string
          identity_verified?: boolean | null
          is_admin?: boolean | null
          is_business?: boolean | null
          is_gigger?: boolean | null
          is_poster?: boolean | null
          languages?: string[] | null
          last_initial: string
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          onboarding_checklist_dismissed?: boolean | null
          onboarding_tour_completed?: boolean | null
          onboarding_welcomed?: boolean | null
          persona_inquiry_id?: string | null
          persona_verified_at?: string | null
          share_email_enabled?: boolean | null
          share_phone_enabled?: boolean | null
          share_social_enabled?: boolean | null
          state: string
          stripe_connect_account_id?: string | null
          stripe_customer_id?: string | null
          team_size?: string | null
          verification_tier?: string | null
          zip_code: string
          suspended_at?: string | null
          suspension_reason?: string | null
          shop_closed_at?: string | null
          shop_closed_for_deletion?: boolean
          deletion_requested_at?: string | null
          deletion_scheduled_for?: string | null
          erased_at?: string | null
        }
        Update: {
          avatar_url?: string | null
          background_checked?: boolean | null
          banner_url?: string | null
          bio?: string | null
          business_banner_url?: string | null
          business_description?: string | null
          business_logo_url?: string | null
          business_name?: string | null
          business_type?: string | null
          business_verified?: boolean | null
          business_website?: string | null
          checkr_candidate_id?: string | null
          checkr_completed_at?: string | null
          checkr_report_id?: string | null
          checkr_status?: string | null
          city?: string
          contact_email_public?: string | null
          contact_phone?: string | null
          contact_social?: string | null
          created_at?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name?: string
          followers_count?: number | null
          following_count?: number | null
          hiring_categories?: string[] | null
          id?: string
          identity_verified?: boolean | null
          is_admin?: boolean | null
          is_business?: boolean | null
          is_gigger?: boolean | null
          is_poster?: boolean | null
          languages?: string[] | null
          last_initial?: string
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          onboarding_checklist_dismissed?: boolean | null
          onboarding_tour_completed?: boolean | null
          onboarding_welcomed?: boolean | null
          persona_inquiry_id?: string | null
          persona_verified_at?: string | null
          share_email_enabled?: boolean | null
          share_phone_enabled?: boolean | null
          share_social_enabled?: boolean | null
          state?: string
          stripe_connect_account_id?: string | null
          stripe_customer_id?: string | null
          team_size?: string | null
          verification_tier?: string | null
          zip_code?: string
          suspended_at?: string | null
          suspension_reason?: string | null
          shop_closed_at?: string | null
          shop_closed_for_deletion?: boolean
          deletion_requested_at?: string | null
          deletion_scheduled_for?: string | null
          erased_at?: string | null
        }
        Relationships: []
      }
      nexgigs_push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          endpoint: string
          id: string
          p256dh_key: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth_key: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh_key: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh_key?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      nexgigs_rate_limits: {
        Row: {
          hits: number
          key: string
          window_start: string
        }
        Insert: {
          hits?: number
          key: string
          window_start?: string
        }
        Update: {
          hits?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      nexgigs_ratings: {
        Row: {
          communication_score: number | null
          created_at: string | null
          id: string
          job_id: string | null
          overall_score: number | null
          punctuality_score: number | null
          quality_score: number | null
          ratee_id: string | null
          rater_id: string | null
          rater_type: string
          review_text: string | null
          visible_at: string | null
          would_hire_again: boolean | null
        }
        Insert: {
          communication_score?: number | null
          created_at?: string | null
          id?: string
          job_id?: string | null
          overall_score?: number | null
          punctuality_score?: number | null
          quality_score?: number | null
          ratee_id?: string | null
          rater_id?: string | null
          rater_type: string
          review_text?: string | null
          visible_at?: string | null
          would_hire_again?: boolean | null
        }
        Update: {
          communication_score?: number | null
          created_at?: string | null
          id?: string
          job_id?: string | null
          overall_score?: number | null
          punctuality_score?: number | null
          quality_score?: number | null
          ratee_id?: string | null
          rater_id?: string | null
          rater_type?: string
          review_text?: string | null
          visible_at?: string | null
          would_hire_again?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_ratings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_ratings_ratee_id_fkey"
            columns: ["ratee_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_ratings_rater_id_fkey"
            columns: ["rater_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_reports: {
        Row: {
          created_at: string
          details: string | null
          evidence: Json
          id: string
          reason: string
          reported_user_id: string | null
          reporter_id: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string
          target_type: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          evidence?: Json
          id?: string
          reason: string
          reported_user_id?: string | null
          reporter_id: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          details?: string | null
          evidence?: Json
          id?: string
          reason?: string
          reported_user_id?: string | null
          reporter_id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      nexgigs_saved_jobs: {
        Row: {
          created_at: string | null
          id: string
          job_id: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          job_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          job_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_saved_jobs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_saved_jobs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_seller_pickup_spots: {
        Row: {
          city: string
          instructions: string | null
          line1: string
          line2: string | null
          postal_code: string
          seller_id: string
          state: string
          updated_at: string
        }
        Insert: {
          city: string
          instructions?: string | null
          line1: string
          line2?: string | null
          postal_code: string
          seller_id: string
          state: string
          updated_at?: string
        }
        Update: {
          city?: string
          instructions?: string | null
          line1?: string
          line2?: string | null
          postal_code?: string
          seller_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_seller_pickup_spots_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_items: {
        Row: {
          ai_review_score: number | null
          ai_reviewed: boolean | null
          availability: Json | null
          basic_description: string | null
          business_id: string | null
          category: string
          certifications: string[] | null
          condition: string | null
          created_at: string | null
          custom_refund_text: string | null
          delivery_fee_cents: number
          delivery_radius_miles: number | null
          description: string | null
          equipment_provided: boolean | null
          group_max_size: number | null
          id: string
          image_url: string | null
          image_urls: string[] | null
          is_active: boolean | null
          item_type: string | null
          listing_type: string | null
          local_delivery_enabled: boolean
          location_type: string | null
          media_urls: string[] | null
          meetup_city: string | null
          meetup_enabled: boolean | null
          meetup_latitude: number | null
          meetup_location: string | null
          meetup_longitude: number | null
          pickup_enabled: boolean
          premium_description: string | null
          price: number
          price_basic: number | null
          price_premium: number | null
          price_standard: number | null
          price_weekly: number | null
          recurring_interval: string | null
          refund_policy: string | null
          seller_id: string | null
          seller_kind: string
          session_duration_minutes: number | null
          session_format: string | null
          shipping_enabled: boolean
          shipping_fee_cents: number
          shipping_price: number | null
          shipping_type: string | null
          standard_description: string | null
          stock_count: number | null
          stock_quantity: number | null
          subcategory: string | null
          subjects: string[] | null
          title: string
          total_sold: number | null
        }
        Insert: {
          ai_review_score?: number | null
          ai_reviewed?: boolean | null
          availability?: Json | null
          basic_description?: string | null
          business_id?: string | null
          category: string
          certifications?: string[] | null
          condition?: string | null
          created_at?: string | null
          custom_refund_text?: string | null
          delivery_fee_cents?: number
          delivery_radius_miles?: number | null
          description?: string | null
          equipment_provided?: boolean | null
          group_max_size?: number | null
          id?: string
          image_url?: string | null
          image_urls?: string[] | null
          is_active?: boolean | null
          item_type?: string | null
          listing_type?: string | null
          local_delivery_enabled?: boolean
          location_type?: string | null
          media_urls?: string[] | null
          meetup_city?: string | null
          meetup_enabled?: boolean | null
          meetup_latitude?: number | null
          meetup_location?: string | null
          meetup_longitude?: number | null
          pickup_enabled?: boolean
          premium_description?: string | null
          price: number
          price_basic?: number | null
          price_premium?: number | null
          price_standard?: number | null
          price_weekly?: number | null
          recurring_interval?: string | null
          refund_policy?: string | null
          seller_id?: string | null
          seller_kind?: string
          session_duration_minutes?: number | null
          session_format?: string | null
          shipping_enabled?: boolean
          shipping_fee_cents?: number
          shipping_price?: number | null
          shipping_type?: string | null
          standard_description?: string | null
          stock_count?: number | null
          stock_quantity?: number | null
          subcategory?: string | null
          subjects?: string[] | null
          title: string
          total_sold?: number | null
        }
        Update: {
          ai_review_score?: number | null
          ai_reviewed?: boolean | null
          availability?: Json | null
          basic_description?: string | null
          business_id?: string | null
          category?: string
          certifications?: string[] | null
          condition?: string | null
          created_at?: string | null
          custom_refund_text?: string | null
          delivery_fee_cents?: number
          delivery_radius_miles?: number | null
          description?: string | null
          equipment_provided?: boolean | null
          group_max_size?: number | null
          id?: string
          image_url?: string | null
          image_urls?: string[] | null
          is_active?: boolean | null
          item_type?: string | null
          listing_type?: string | null
          local_delivery_enabled?: boolean
          location_type?: string | null
          media_urls?: string[] | null
          meetup_city?: string | null
          meetup_enabled?: boolean | null
          meetup_latitude?: number | null
          meetup_location?: string | null
          meetup_longitude?: number | null
          pickup_enabled?: boolean
          premium_description?: string | null
          price?: number
          price_basic?: number | null
          price_premium?: number | null
          price_standard?: number | null
          price_weekly?: number | null
          recurring_interval?: string | null
          refund_policy?: string | null
          seller_id?: string | null
          seller_kind?: string
          session_duration_minutes?: number | null
          session_format?: string | null
          shipping_enabled?: boolean
          shipping_fee_cents?: number
          shipping_price?: number | null
          shipping_type?: string | null
          standard_description?: string | null
          stock_count?: number | null
          stock_quantity?: number | null
          subcategory?: string | null
          subjects?: string[] | null
          title?: string
          total_sold?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_items_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_order_addresses: {
        Row: {
          city: string
          created_at: string
          line1: string
          line2: string | null
          order_id: string
          postal_code: string
          recipient_name: string
          state: string
        }
        Insert: {
          city: string
          created_at?: string
          line1: string
          line2?: string | null
          order_id: string
          postal_code: string
          recipient_name: string
          state: string
        }
        Update: {
          city?: string
          created_at?: string
          line1?: string
          line2?: string | null
          order_id?: string
          postal_code?: string
          recipient_name?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_order_addresses_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_order_events: {
        Row: {
          actor: string
          created_at: string
          detail: Json
          event: string
          from_status: string | null
          id: number
          order_id: string
          stripe_event_id: string | null
          to_status: string | null
        }
        Insert: {
          actor: string
          created_at?: string
          detail?: Json
          event: string
          from_status?: string | null
          id?: never
          order_id: string
          stripe_event_id?: string | null
          to_status?: string | null
        }
        Update: {
          actor?: string
          created_at?: string
          detail?: Json
          event?: string
          from_status?: string | null
          id?: never
          order_id?: string
          stripe_event_id?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_order_lines: {
        Row: {
          id: string
          item_id: string | null
          line_total_cents: number
          listing_type: string
          order_id: string
          quantity: number
          stock_taken: number
          stock_tracked: boolean
          tier: string | null
          title: string
          unit_price_cents: number
        }
        Insert: {
          id?: string
          item_id?: string | null
          line_total_cents: number
          listing_type: string
          order_id: string
          quantity: number
          stock_taken?: number
          stock_tracked?: boolean
          tier?: string | null
          title: string
          unit_price_cents: number
        }
        Update: {
          id?: string
          item_id?: string | null
          line_total_cents?: number
          listing_type?: string
          order_id?: string
          quantity?: number
          stock_taken?: number
          stock_tracked?: boolean
          tier?: string | null
          title?: string
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_order_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_order_refunds: {
        Row: {
          actor: string
          amount_cents: number
          cancels_order: boolean
          created_at: string
          failure_reason: string | null
          id: string
          idempotency_key: string
          order_id: string
          reason: string | null
          requested_by: string
          status: string
          stripe_refund_id: string | null
          updated_at: string
        }
        Insert: {
          actor: string
          amount_cents: number
          cancels_order?: boolean
          created_at?: string
          failure_reason?: string | null
          id?: string
          idempotency_key: string
          order_id: string
          reason?: string | null
          requested_by: string
          status?: string
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Update: {
          actor?: string
          amount_cents?: number
          cancels_order?: boolean
          created_at?: string
          failure_reason?: string | null
          id?: string
          idempotency_key?: string
          order_id?: string
          reason?: string | null
          requested_by?: string
          status?: string
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_order_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_order_refunds_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_order_reviews: {
        Row: {
          buyer_id: string
          comment: string | null
          created_at: string
          order_id: string
          rating: number
          seller_id: string
          updated_at: string
        }
        Insert: {
          buyer_id: string
          comment?: string | null
          created_at?: string
          order_id: string
          rating: number
          seller_id: string
          updated_at?: string
        }
        Update: {
          buyer_id?: string
          comment?: string | null
          created_at?: string
          order_id?: string
          rating?: number
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_order_reviews_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_order_reviews_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_order_reviews_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_orders: {
        Row: {
          buyer_id: string
          checkout_expires_at: string
          created_at: string
          currency: string
          delivery_cents: number
          discount_cents: number
          dispute_status: string
          fee_bps: number
          fulfillment_method: string
          fulfilled_at: string | null
          fulfillment_status: string
          id: string
          idempotency_key: string
          needs_review: boolean
          paid_at: string | null
          payment_status: string
          platform_fee_cents: number
          refunded_cents: number
          seller_id: string
          shipping_cents: number
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          subtotal_cents: number
          tax_cents: number
          total_cents: number
          updated_at: string
        }
        Insert: {
          buyer_id: string
          checkout_expires_at?: string
          created_at?: string
          currency?: string
          delivery_cents?: number
          discount_cents?: number
          dispute_status?: string
          fee_bps: number
          fulfillment_method: string
          fulfilled_at?: string | null
          fulfillment_status?: string
          id?: string
          idempotency_key: string
          needs_review?: boolean
          paid_at?: string | null
          payment_status?: string
          platform_fee_cents: number
          refunded_cents?: number
          seller_id: string
          shipping_cents?: number
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal_cents: number
          tax_cents?: number
          total_cents: number
          updated_at?: string
        }
        Update: {
          buyer_id?: string
          checkout_expires_at?: string
          created_at?: string
          currency?: string
          delivery_cents?: number
          discount_cents?: number
          dispute_status?: string
          fee_bps?: number
          fulfillment_method?: string
          fulfilled_at?: string | null
          fulfillment_status?: string
          id?: string
          idempotency_key?: string
          needs_review?: boolean
          paid_at?: string | null
          payment_status?: string
          platform_fee_cents?: number
          refunded_cents?: number
          seller_id?: string
          shipping_cents?: number
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          subtotal_cents?: number
          tax_cents?: number
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_orders_buyer_id_fkey1"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_orders_seller_id_fkey1"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_orders_legacy: {
        Row: {
          amount: number
          buyer_confirmed: boolean | null
          buyer_id: string | null
          created_at: string | null
          delivery_type: string | null
          dispute_reason: string | null
          id: string
          item_id: string | null
          meetup_location: string | null
          meetup_scheduled_at: string | null
          platform_fee: number
          seller_confirmed: boolean | null
          seller_id: string | null
          seller_payout: number
          status: string | null
          stripe_payment_intent_id: string | null
          tracking_number: string | null
        }
        Insert: {
          amount: number
          buyer_confirmed?: boolean | null
          buyer_id?: string | null
          created_at?: string | null
          delivery_type?: string | null
          dispute_reason?: string | null
          id?: string
          item_id?: string | null
          meetup_location?: string | null
          meetup_scheduled_at?: string | null
          platform_fee: number
          seller_confirmed?: boolean | null
          seller_id?: string | null
          seller_payout: number
          status?: string | null
          stripe_payment_intent_id?: string | null
          tracking_number?: string | null
        }
        Update: {
          amount?: number
          buyer_confirmed?: boolean | null
          buyer_id?: string | null
          created_at?: string | null
          delivery_type?: string | null
          dispute_reason?: string | null
          id?: string
          item_id?: string | null
          meetup_location?: string | null
          meetup_scheduled_at?: string | null
          platform_fee?: number
          seller_confirmed?: boolean | null
          seller_id?: string | null
          seller_payout?: number
          status?: string | null
          stripe_payment_intent_id?: string | null
          tracking_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_orders_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_orders_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_orders_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_reviews: {
        Row: {
          buyer_id: string | null
          created_at: string | null
          id: string
          item_id: string | null
          rating: number | null
          review_text: string | null
        }
        Insert: {
          buyer_id?: string | null
          created_at?: string | null
          id?: string
          item_id?: string | null
          rating?: number | null
          review_text?: string | null
        }
        Update: {
          buyer_id?: string | null
          created_at?: string | null
          id?: string
          item_id?: string | null
          rating?: number | null
          review_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_reviews_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_shop_reviews_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_items"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_shop_stripe_events: {
        Row: {
          id: string
          order_id: string
          outcome: string
          processed_at: string
          type: string
        }
        Insert: {
          id: string
          order_id: string
          outcome: string
          processed_at?: string
          type: string
        }
        Update: {
          id?: string
          order_id?: string
          outcome?: string
          processed_at?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_shop_stripe_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_shop_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_skills: {
        Row: {
          category: string
          certification_name: string | null
          created_at: string | null
          experience_years: number | null
          id: string
          is_certified: boolean | null
          is_licensed: boolean | null
          license_number: string | null
          license_verified: boolean | null
          skill_name: string
          user_id: string | null
        }
        Insert: {
          category: string
          certification_name?: string | null
          created_at?: string | null
          experience_years?: number | null
          id?: string
          is_certified?: boolean | null
          is_licensed?: boolean | null
          license_number?: string | null
          license_verified?: boolean | null
          skill_name: string
          user_id?: string | null
        }
        Update: {
          category?: string
          certification_name?: string | null
          created_at?: string | null
          experience_years?: number | null
          id?: string
          is_certified?: boolean | null
          is_licensed?: boolean | null
          license_number?: string | null
          license_verified?: boolean | null
          skill_name?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_skills_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_storefront_slug_history: {
        Row: {
          created_at: string
          id: string
          old_slug: string
          storefront_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          old_slug: string
          storefront_id: string
        }
        Update: {
          created_at?: string
          id?: string
          old_slug?: string
          storefront_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_storefront_slug_history_storefront_id_fkey"
            columns: ["storefront_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_storefronts"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_storefronts: {
        Row: {
          about_html: string | null
          accent_color: string | null
          ai_drafted_at: string | null
          brand_color: string
          business_id: string | null
          created_at: string
          faqs: Json | null
          hero_image_url: string | null
          how_it_works: Json | null
          id: string
          industry: string
          logo_kind: string
          logo_value: string | null
          photo_gallery: string[] | null
          published_at: string | null
          sections: Json
          service_areas: string[] | null
          slug: string
          social_links: Json | null
          status: string
          tagline: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          about_html?: string | null
          accent_color?: string | null
          ai_drafted_at?: string | null
          brand_color?: string
          business_id?: string | null
          created_at?: string
          faqs?: Json | null
          hero_image_url?: string | null
          how_it_works?: Json | null
          id?: string
          industry?: string
          logo_kind?: string
          logo_value?: string | null
          photo_gallery?: string[] | null
          published_at?: string | null
          sections?: Json
          service_areas?: string[] | null
          slug: string
          social_links?: Json | null
          status?: string
          tagline?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          about_html?: string | null
          accent_color?: string | null
          ai_drafted_at?: string | null
          brand_color?: string
          business_id?: string | null
          created_at?: string
          faqs?: Json | null
          hero_image_url?: string | null
          how_it_works?: Json | null
          id?: string
          industry?: string
          logo_kind?: string
          logo_value?: string | null
          photo_gallery?: string[] | null
          published_at?: string | null
          sections?: Json
          service_areas?: string[] | null
          slug?: string
          social_links?: Json | null
          status?: string
          tagline?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_storefronts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string | null
          current_period_end: string | null
          founder_perk: boolean
          grace_ends_at: string | null
          id: string
          next_tier: string | null
          plan_synced_at: string | null
          price_monthly: number | null
          status: string | null
          stripe_status: string | null
          stripe_subscription_id: string | null
          tier: string
          user_id: string | null
        }
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string | null
          current_period_end?: string | null
          founder_perk?: boolean
          grace_ends_at?: string | null
          id?: string
          next_tier?: string | null
          plan_synced_at?: string | null
          price_monthly?: number | null
          status?: string | null
          stripe_status?: string | null
          stripe_subscription_id?: string | null
          tier: string
          user_id?: string | null
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string | null
          current_period_end?: string | null
          founder_perk?: boolean
          grace_ends_at?: string | null
          id?: string
          next_tier?: string | null
          plan_synced_at?: string | null
          price_monthly?: number | null
          status?: string | null
          stripe_status?: string | null
          stripe_subscription_id?: string | null
          tier?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_support_tickets: {
        Row: {
          admin_response: string | null
          category: string
          created_at: string
          description: string
          id: string
          priority: string
          responded_at: string | null
          status: string
          subject: string
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_response?: string | null
          category?: string
          created_at?: string
          description: string
          id?: string
          priority?: string
          responded_at?: string | null
          status?: string
          subject: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_response?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          priority?: string
          responded_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      nexgigs_testimonials: {
        Row: {
          member_id: string
          quote: string
          rating: number
          reviewed_at: string | null
          reviewed_by: string | null
          role: string
          show_photo: boolean
          status: string
          submitted_at: string
          version: number
        }
        Insert: {
          member_id: string
          quote: string
          rating: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          role: string
          show_photo?: boolean
          status?: string
          submitted_at?: string
          version?: number
        }
        Update: {
          member_id?: string
          quote?: string
          rating?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          role?: string
          show_photo?: boolean
          status?: string
          submitted_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_testimonials_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_testimonials_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_talent_pool: {
        Row: {
          business_user_id: string
          created_at: string
          gigger_id: string
          id: string
          note: string | null
          tags: string[] | null
        }
        Insert: {
          business_user_id: string
          created_at?: string
          gigger_id: string
          id?: string
          note?: string | null
          tags?: string[] | null
        }
        Update: {
          business_user_id?: string
          created_at?: string
          gigger_id?: string
          id?: string
          note?: string | null
          tags?: string[] | null
        }
        Relationships: []
      }
      nexgigs_team_pay_splits: {
        Row: {
          agreed_at: string | null
          id: string
          job_id: string | null
          member_id: string | null
          percentage: number
          status: string | null
        }
        Insert: {
          agreed_at?: string | null
          id?: string
          job_id?: string | null
          member_id?: string | null
          percentage: number
          status?: string | null
        }
        Update: {
          agreed_at?: string | null
          id?: string
          job_id?: string | null
          member_id?: string | null
          percentage?: number
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_team_pay_splits_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_team_pay_splits_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_tutor_profiles: {
        Row: {
          average_rating: number | null
          created_at: string | null
          group_rate: number | null
          hourly_rate: number | null
          id: string
          intro_video_url: string | null
          is_active: boolean | null
          max_group_size: number | null
          session_formats: string[] | null
          subjects: string[] | null
          teaching_style: string | null
          total_sessions: number | null
          user_id: string | null
        }
        Insert: {
          average_rating?: number | null
          created_at?: string | null
          group_rate?: number | null
          hourly_rate?: number | null
          id?: string
          intro_video_url?: string | null
          is_active?: boolean | null
          max_group_size?: number | null
          session_formats?: string[] | null
          subjects?: string[] | null
          teaching_style?: string | null
          total_sessions?: number | null
          user_id?: string | null
        }
        Update: {
          average_rating?: number | null
          created_at?: string | null
          group_rate?: number | null
          hourly_rate?: number | null
          id?: string
          intro_video_url?: string | null
          is_active?: boolean | null
          max_group_size?: number | null
          session_formats?: string[] | null
          subjects?: string[] | null
          teaching_style?: string | null
          total_sessions?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_tutor_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_user_ratings: {
        Row: {
          average_rating: number | null
          badge_tier: string | null
          five_star_count: number | null
          last_updated: string | null
          one_star_count: number | null
          total_ratings: number | null
          user_id: string
          would_hire_again_percentage: number | null
        }
        Insert: {
          average_rating?: number | null
          badge_tier?: string | null
          five_star_count?: number | null
          last_updated?: string | null
          one_star_count?: number | null
          total_ratings?: number | null
          user_id: string
          would_hire_again_percentage?: number | null
        }
        Update: {
          average_rating?: number | null
          badge_tier?: string | null
          five_star_count?: number | null
          last_updated?: string | null
          one_star_count?: number | null
          total_ratings?: number | null
          user_id?: string
          would_hire_again_percentage?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_user_ratings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_user_xp: {
        Row: {
          current_level: number | null
          gigs_completed: number | null
          jobs_posted: number | null
          last_gig_date: string | null
          last_updated: string | null
          level_title: string | null
          streak_days: number | null
          total_earned: number | null
          total_xp: number | null
          user_id: string
          xp_to_next_level: number | null
        }
        Insert: {
          current_level?: number | null
          gigs_completed?: number | null
          jobs_posted?: number | null
          last_gig_date?: string | null
          last_updated?: string | null
          level_title?: string | null
          streak_days?: number | null
          total_earned?: number | null
          total_xp?: number | null
          user_id: string
          xp_to_next_level?: number | null
        }
        Update: {
          current_level?: number | null
          gigs_completed?: number | null
          jobs_posted?: number | null
          last_gig_date?: string | null
          last_updated?: string | null
          level_title?: string | null
          streak_days?: number | null
          total_earned?: number | null
          total_xp?: number | null
          user_id?: string
          xp_to_next_level?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_user_xp_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_wristband_events: {
        Row: {
          created_at: string | null
          event_type: string
          id: string
          job_id: string | null
          latitude: number | null
          longitude: number | null
          user_id: string | null
          wristband_id: string
        }
        Insert: {
          created_at?: string | null
          event_type: string
          id?: string
          job_id?: string | null
          latitude?: number | null
          longitude?: number | null
          user_id?: string | null
          wristband_id: string
        }
        Update: {
          created_at?: string | null
          event_type?: string
          id?: string
          job_id?: string | null
          latitude?: number | null
          longitude?: number | null
          user_id?: string | null
          wristband_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_wristband_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_hired_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexgigs_wristband_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexgigs_xp: {
        Row: {
          action_type: string
          created_at: string | null
          description: string | null
          id: string
          job_id: string | null
          user_id: string | null
          xp_amount: number
        }
        Insert: {
          action_type: string
          created_at?: string | null
          description?: string | null
          id?: string
          job_id?: string | null
          user_id?: string | null
          xp_amount: number
        }
        Update: {
          action_type?: string
          created_at?: string | null
          description?: string | null
          id?: string
          job_id?: string | null
          user_id?: string | null
          xp_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "nexgigs_xp_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "nexgigs_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_user_post_job: { Args: { user_id_input: string }; Returns: boolean }
      check_ai_usage: {
        Args: { p_feature: string; p_limit: number; p_user_id: string }
        Returns: boolean
      }
      decrement_applications: {
        Args: { job_id_input: string }
        Returns: undefined
      }
      get_poster_service_fee: {
        Args: { user_id_input: string }
        Returns: number
      }
      get_user_commission_rate: {
        Args: { user_id_input: string }
        Returns: number
      }
      increment_applications: {
        Args: { job_id_input: string }
        Returns: undefined
      }
      increment_views: { Args: { job_id_input: string }; Returns: undefined }
      nexgigs_find_place: {
        Args: { p_prefer_state?: string; p_query: string }
        Returns: {
          label: string
          latitude: number
          longitude: number
        }[]
      }
      nexgigs_is_privileged_request: { Args: never; Returns: boolean }
      nexgigs_is_us_state: { Args: { p_state: string }; Returns: boolean }
      nexgigs_miles: {
        Args: { p_lat1: number; p_lat2: number; p_lng1: number; p_lng2: number }
        Returns: number
      }
      nexgigs_my_jobs_private: {
        Args: never
        Returns: {
          address: string
          id: string
          latitude: number
          longitude: number
          zip_code: string
        }[]
      }
      nexgigs_my_profile: {
        Args: never
        Returns: {
            avatar_url: string | null
            background_checked: boolean | null
            bio: string | null
            business_description: string | null
            business_logo_url: string | null
            business_name: string | null
            business_type: string | null
            business_verified: boolean | null
            business_website: string | null
            checkr_candidate_id: string | null
            checkr_completed_at: string | null
            checkr_report_id: string | null
            checkr_status: string | null
            city: string
            contact_email_public: string | null
            contact_phone: string | null
            contact_social: string | null
            created_at: string | null
            emergency_contact_name: string | null
            emergency_contact_phone: string | null
            first_name: string
            followers_count: number | null
            following_count: number | null
            hiring_categories: string[] | null
            id: string
            identity_verified: boolean | null
            is_admin: boolean | null
            is_business: boolean | null
            is_gigger: boolean | null
            is_poster: boolean | null
            languages: string[] | null
            last_initial: string
            latitude: number | null
            longitude: number | null
            neighborhood: string | null
            onboarding_checklist_dismissed: boolean | null
            onboarding_tour_completed: boolean | null
            onboarding_welcomed: boolean | null
            shop_closed_at: string | null
            deletion_requested_at: string | null
            deletion_scheduled_for: string | null
            erased_at: string | null
            persona_inquiry_id: string | null
            persona_verified_at: string | null
            share_email_enabled: boolean | null
            share_phone_enabled: boolean | null
            share_social_enabled: boolean | null
            state: string
            stripe_connect_account_id: string | null
            stripe_customer_id: string | null
            team_size: string | null
            verification_tier: string | null
            zip_code: string
        }[]
        SetofOptions: {
          from: "*"
          to: "nexgigs_profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      nexgigs_place_key: {
        Args: { p_city: string; p_state: string }
        Returns: string
      }
      nexgigs_rate_limit_hit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      nexgigs_resolve_storefront_slug: {
        Args: { p_slug: string }
        Returns: string
      }
      nexgigs_search_shop_nearby: {
        Args: {
          p_fulfillment?: string
          p_latitude: number
          p_limit?: number
          p_listing_type?: string
          p_longitude: number
          p_radius_miles: number
          p_search?: string
        }
        Returns: Json
      }
      nexgigs_seller_has_pickup_spot: {
        Args: { p_seller_id: string }
        Returns: boolean
      }
      nexgigs_shop_order_apply_stripe_event: {
        Args: {
          p_action: string
          p_amount_cents?: number
          p_currency?: string
          p_dispute_status?: string
          p_event_id: string
          p_event_type: string
          p_order_id?: string
          p_payment_intent_id?: string
          p_refunded_cents?: number
          p_session_id?: string
        }
        Returns: Json
      }
      nexgigs_shop_order_attach_checkout: {
        Args: { p_order_id: string; p_session_id: string }
        Returns: boolean
      }
      nexgigs_shop_order_cancel_unstarted: {
        Args: { p_order_id: string; p_reason: string }
        Returns: boolean
      }
      nexgigs_shop_order_create: {
        Args: {
          p_address?: Json
          p_buyer_id: string
          p_fee_bps: number
          p_fulfillment_method: string
          p_idempotency_key: string
          p_lines: Json
          p_seller_id: string
        }
        Returns: Json
      }
      nexgigs_shop_order_mark_fulfilled: {
        Args: { p_order_id: string }
        Returns: Json
      }
      nexgigs_shop_order_pickup_spot: {
        Args: { p_order_id: string }
        Returns: Json
      }
      nexgigs_shop_order_refund_request: {
        Args: {
          p_actor: string
          p_actor_id: string
          p_amount_cents: number | null
          p_cancel: boolean
          p_idempotency_key: string
          p_order_id: string
          p_reason: string | null
        }
        Returns: Json
      }
      nexgigs_shop_order_refund_result: {
        Args: {
          p_failure_reason: string | null
          p_refund_id: string
          p_status: string
          p_stripe_refund_id: string | null
        }
        Returns: Json
      }
      nexgigs_shop_order_refund_failed: {
        Args: {
          p_reason: string | null
          p_refund_id: string | null
          p_stripe_refund_id: string | null
        }
        Returns: Json
      }
      nexgigs_my_testimonial: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      nexgigs_testimonial_remove: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      nexgigs_testimonial_submit: {
        Args: { p_quote: string; p_rating: number; p_role: string; p_show_photo: boolean }
        Returns: Json
      }
      nexgigs_testimonials_admin: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      nexgigs_testimonials_public: {
        Args: { p_limit?: number }
        Returns: Json
      }
      nexgigs_shop_order_review_submit: {
        Args: { p_comment: string | null; p_order_id: string; p_rating: number }
        Returns: Json
      }
      nexgigs_shop_order_conversation: {
        Args: { p_order_id: string }
        Returns: Json
      }
      nexgigs_shop_reviews: {
        Args: { p_item_id?: string | null; p_limit?: number; p_seller_id?: string | null }
        Returns: Json
      }
      nexgigs_block_member: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      nexgigs_unblock_member: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      nexgigs_has_block_with: {
        Args: { p_other: string }
        Returns: boolean
      }
      nexgigs_is_suspended: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      nexgigs_shop_is_closed: {
        Args: { p_seller_id: string }
        Returns: boolean
      }
      nexgigs_set_shop_closed: {
        Args: { p_closed: boolean }
        Returns: string | null
      }
      nexgigs_my_deletion_blockers: {
        Args: never
        Returns: Json
      }
      nexgigs_deletion_blockers: {
        Args: { p_user_id: string }
        Returns: Json
      }
      nexgigs_request_account_deletion: {
        Args: never
        Returns: string
      }
      nexgigs_cancel_account_deletion: {
        Args: never
        Returns: boolean
      }
      nexgigs_accounts_due_for_erasure: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      nexgigs_erase_account: {
        Args: { p_user_id: string }
        Returns: Json
      }
      nexgigs_start_account_deletion: {
        Args: { p_user_id: string; p_by: string | null; p_note: string | null }
        Returns: string
      }
      nexgigs_stop_account_deletion: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      nexgigs_note_deletion_postponed: {
        Args: { p_user_id: string; p_open_items: Json }
        Returns: undefined
      }
      nexgigs_note_erase_problems: {
        Args: { p_user_id: string; p_problems: string[] }
        Returns: undefined
      }
      nexgigs_founder_numbers: {
        Args: never
        Returns: {
          founder_id: string
          founder_number: number
        }[]
      }
      nexgigs_link_founders: {
        Args: { p_user_id?: string }
        Returns: number
      }
      nexgigs_gig_start_hire: {
        Args: {
          p_poster_id: string
          p_application_id: string
          p_price_cents: number
          p_hirer_total_cents: number
          p_gigger_payout_cents: number
          p_platform_fee_cents: number
          p_poster_fee_rate: number
          p_gigger_commission_rate: number
          p_expires_at: string
          p_supersede_session?: string | null
        }
        Returns: Json
      }
      nexgigs_gig_set_checkout_session: {
        Args: { p_hired_job_id: string; p_session_id: string }
        Returns: boolean
      }
      nexgigs_gig_cancel_unstarted: {
        Args: { p_hired_job_id: string; p_reason: string }
        Returns: undefined
      }
      nexgigs_gig_apply_stripe_event: {
        Args: {
          p_event_id: string
          p_event_type: string
          p_action: string
          p_hired_job_id: string | null
          p_session_id: string | null
          p_payment_intent_id: string | null
          p_charge_id: string | null
          p_amount_cents: number | null
        }
        Returns: Json
      }
      nexgigs_gig_mark_done: {
        Args: { p_hired_job_id: string }
        Returns: Json
      }
      nexgigs_gig_report_problem: {
        Args: { p_hired_job_id: string; p_note: string }
        Returns: Json
      }
      nexgigs_gig_claim_release: {
        Args: { p_hired_job_id: string; p_by: string; p_actor: string | null }
        Returns: Json
      }
      nexgigs_gig_finish_release: {
        Args: { p_hired_job_id: string; p_transfer_id: string; p_by: string }
        Returns: undefined
      }
      nexgigs_gig_claim_cancel: {
        Args: { p_hired_job_id: string; p_by: string; p_actor: string }
        Returns: Json
      }
      nexgigs_gig_finish_cancel: {
        Args: { p_hired_job_id: string; p_refund_id: string; p_actor: string; p_reason: string }
        Returns: undefined
      }
      nexgigs_gig_unclaim: {
        Args: { p_hired_job_id: string }
        Returns: undefined
      }
      nexgigs_gig_submit_rating: {
        Args: {
          p_hired_job_id: string
          p_quality: number
          p_punctuality: number
          p_communication: number
          p_would_hire_again: boolean
          p_review: string
        }
        Returns: Json
      }
      nexgigs_gig_close_stale_checkouts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      nexgigs_xp_catch_up: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      nexgigs_gig_reveal_due_ratings: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      nexgigs_admin_link_founder: {
        Args: { p_founder_id: string; p_user_id: string }
        Returns: number
      }
      nexgigs_admin_find_member: {
        Args: { p_email: string }
        Returns: {
          id: string
          email: string
          first_name: string
          last_initial: string
          deletion_scheduled_for: string | null
          erased_at: string | null
          suspended: boolean
          blockers: Json
        }[]
      }
      nexgigs_admin_deletion_queue: {
        Args: never
        Returns: {
          id: string
          email: string | null
          first_name: string
          last_initial: string
          state: string
          requested_at: string | null
          scheduled_for: string | null
          erased_at: string | null
          requested_by: string | null
          requested_by_name: string | null
          request_note: string | null
          postponed_count: number
          open_items: Json | null
          erase_problems: string[]
          blockers: Json
        }[]
      }
      nexgigs_report_submit: {
        Args: { p_target_type: string; p_target_id: string; p_reason: string; p_details: string | null }
        Returns: Json
      }
      nexgigs_open_conversation: {
        Args: { p_other_user_id: string }
        Returns: string
      }
      nexgigs_mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      nexgigs_shop_release_stale_holds: {
        Args: { p_item_id: string }
        Returns: number
      }
      nexgigs_ai_claim: {
        Args: { p_feature: string; p_limit: number; p_user_id: string }
        Returns: {
          claim_id: string | null
          outcome: string
          used: number
        }[]
      }
      nexgigs_demand_claim: {
        Args: { p_categories: string[]; p_user_id: string }
        Returns: string[]
      }
      nexgigs_demand_due: {
        Args: never
        Returns: {
          category: string
          gigs: number
          user_id: string
        }[]
      }
      record_ai_usage: {
        Args: { p_feature: string; p_user_id: string }
        Returns: undefined
      }
      toggle_favorite_item: {
        Args: { item_input: string; user_input: string }
        Returns: boolean
      }
      toggle_follow: {
        Args: { follower_input: string; following_input: string }
        Returns: boolean
      }
      toggle_save_job: {
        Args: { job_id_input: string; user_id_input: string }
        Returns: boolean
      }
      track_unique_view: {
        Args: { job_id_input: string; viewer_id_input: string }
        Returns: boolean
      }
      update_view_duration: {
        Args: {
          job_id_input: string
          seconds_input: number
          viewer_id_input: string
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
