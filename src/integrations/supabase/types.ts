export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      audit_events: {
        Row: {
          action: string;
          actor: string | null;
          at: string;
          data: Json;
          detail: string;
          id: string;
          reservation_id: string | null;
        };
        Insert: {
          action: string;
          actor?: string | null;
          at?: string;
          data?: Json;
          detail?: string;
          id?: string;
          reservation_id?: string | null;
        };
        Update: {
          action?: string;
          actor?: string | null;
          at?: string;
          data?: Json;
          detail?: string;
          id?: string;
          reservation_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_events_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_settings: {
        Row: {
          check_in_time: string;
          check_out_time: string;
          contact_email: string;
          contact_phone: string;
          hold_minutes: number;
          id: boolean;
          service_fee_minor: number;
          tax_percent: number;
          updated_at: string;
        };
        Insert: {
          check_in_time?: string;
          check_out_time?: string;
          contact_email?: string;
          contact_phone?: string;
          hold_minutes?: number;
          id?: boolean;
          service_fee_minor?: number;
          tax_percent?: number;
          updated_at?: string;
        };
        Update: {
          check_in_time?: string;
          check_out_time?: string;
          contact_email?: string;
          contact_phone?: string;
          hold_minutes?: number;
          id?: boolean;
          service_fee_minor?: number;
          tax_percent?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      contact_messages: {
        Row: {
          client_request_id: string | null;
          created_at: string;
          email: string;
          id: string;
          message: string;
          name: string;
          phone: string;
          status: string;
          subject: string;
          updated_at: string;
        };
        Insert: {
          client_request_id?: string | null;
          created_at?: string;
          email: string;
          id?: string;
          message: string;
          name: string;
          phone?: string;
          status?: string;
          subject: string;
          updated_at?: string;
        };
        Update: {
          client_request_id?: string | null;
          created_at?: string;
          email?: string;
          id?: string;
          message?: string;
          name?: string;
          phone?: string;
          status?: string;
          subject?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      email_outbox: {
        Row: {
          attempts: number;
          created_at: string;
          dedupe_key: string;
          id: string;
          kind: string;
          last_error: string;
          next_attempt_at: string;
          payload: Json;
          provider_message_id: string | null;
          reservation_id: string | null;
          sent_at: string | null;
          status: string;
          to_email: string;
        };
        Insert: {
          attempts?: number;
          created_at?: string;
          dedupe_key: string;
          id?: string;
          kind: string;
          last_error?: string;
          next_attempt_at?: string;
          payload?: Json;
          provider_message_id?: string | null;
          reservation_id?: string | null;
          sent_at?: string | null;
          status?: string;
          to_email: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          dedupe_key?: string;
          id?: string;
          kind?: string;
          last_error?: string;
          next_attempt_at?: string;
          payload?: Json;
          provider_message_id?: string | null;
          reservation_id?: string | null;
          sent_at?: string | null;
          status?: string;
          to_email?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_outbox_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      faqs: {
        Row: {
          answer: Json;
          created_at: string;
          id: string;
          question: Json;
          sort_order: number;
          status: string;
          updated_at: string;
        };
        Insert: {
          answer?: Json;
          created_at?: string;
          id?: string;
          question?: Json;
          sort_order?: number;
          status?: string;
          updated_at?: string;
        };
        Update: {
          answer?: Json;
          created_at?: string;
          id?: string;
          question?: Json;
          sort_order?: number;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      gallery_items: {
        Row: {
          alt: string;
          caption: Json;
          category: string;
          created_at: string;
          id: string;
          is_placeholder: boolean;
          sort_order: number;
          type: string;
          updated_at: string;
          url: string;
          visible: boolean;
        };
        Insert: {
          alt?: string;
          caption?: Json;
          category?: string;
          created_at?: string;
          id?: string;
          is_placeholder?: boolean;
          sort_order?: number;
          type?: string;
          updated_at?: string;
          url: string;
          visible?: boolean;
        };
        Update: {
          alt?: string;
          caption?: Json;
          category?: string;
          created_at?: string;
          id?: string;
          is_placeholder?: boolean;
          sort_order?: number;
          type?: string;
          updated_at?: string;
          url?: string;
          visible?: boolean;
        };
        Relationships: [];
      };
      inventory_blocks: {
        Row: {
          created_at: string;
          created_by: string | null;
          end_date: string;
          id: string;
          reason: string;
          room_id: string;
          start_date: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          end_date: string;
          id?: string;
          reason?: string;
          room_id: string;
          start_date: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          end_date?: string;
          id?: string;
          reason?: string;
          room_id?: string;
          start_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_blocks_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "physical_rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_settings: {
        Row: {
          enabled: boolean;
          id: boolean;
          reply_to: string;
          send_cancelled: boolean;
          send_confirmed: boolean;
          send_dates_changed: boolean;
          send_rejected: boolean;
          send_request_received: boolean;
          sender_name: string;
          staff_alert_email: string;
          updated_at: string;
        };
        Insert: {
          enabled?: boolean;
          id?: boolean;
          reply_to?: string;
          send_cancelled?: boolean;
          send_confirmed?: boolean;
          send_dates_changed?: boolean;
          send_rejected?: boolean;
          send_request_received?: boolean;
          sender_name?: string;
          staff_alert_email?: string;
          updated_at?: string;
        };
        Update: {
          enabled?: boolean;
          id?: boolean;
          reply_to?: string;
          send_cancelled?: boolean;
          send_confirmed?: boolean;
          send_dates_changed?: boolean;
          send_rejected?: boolean;
          send_request_received?: boolean;
          sender_name?: string;
          staff_alert_email?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount_minor: number;
          base_amount_minor: number;
          created_at: string;
          currency: string;
          exchange_rate: number;
          external_reference: string | null;
          id: string;
          kind: string;
          method: string;
          note: string;
          original_payment_id: string | null;
          recorded_by: string | null;
          reservation_id: string;
          status: string;
        };
        Insert: {
          amount_minor: number;
          base_amount_minor: number;
          created_at?: string;
          currency: string;
          exchange_rate: number;
          external_reference?: string | null;
          id?: string;
          kind: string;
          method?: string;
          note?: string;
          original_payment_id?: string | null;
          recorded_by?: string | null;
          reservation_id: string;
          status: string;
        };
        Update: {
          amount_minor?: number;
          base_amount_minor?: number;
          created_at?: string;
          currency?: string;
          exchange_rate?: number;
          external_reference?: string | null;
          id?: string;
          kind?: string;
          method?: string;
          note?: string;
          original_payment_id?: string | null;
          recorded_by?: string | null;
          reservation_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payments_original_payment_id_fkey";
            columns: ["original_payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      physical_rooms: {
        Row: {
          active: boolean;
          category_id: string;
          created_at: string;
          id: string;
          label: string;
          notes: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          category_id: string;
          created_at?: string;
          id?: string;
          label?: string;
          notes?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          category_id?: string;
          created_at?: string;
          id?: string;
          label?: string;
          notes?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "physical_rooms_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "room_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string;
          country: string;
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          phone: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string;
          country?: string;
          created_at?: string;
          email?: string;
          full_name?: string;
          id: string;
          phone?: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string;
          country?: string;
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          phone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      rate_plans: {
        Row: {
          active: boolean;
          cancellation: string;
          category_id: string;
          created_at: string;
          deposit_percent: number;
          id: string;
          max_nights: number;
          min_nights: number;
          name: Json;
          nightly_rate_minor: number;
          payment: string;
          seasonal_rates: Json;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          cancellation?: string;
          category_id: string;
          created_at?: string;
          deposit_percent?: number;
          id?: string;
          max_nights?: number;
          min_nights?: number;
          name?: Json;
          nightly_rate_minor?: number;
          payment?: string;
          seasonal_rates?: Json;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          cancellation?: string;
          category_id?: string;
          created_at?: string;
          deposit_percent?: number;
          id?: string;
          max_nights?: number;
          min_nights?: number;
          name?: Json;
          nightly_rate_minor?: number;
          payment?: string;
          seasonal_rates?: Json;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rate_plans_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "room_categories";
            referencedColumns: ["id"];
          },
        ];
      };
      request_rate_limits: {
        Row: {
          bucket: string;
          hits: number;
          window_start: string;
        };
        Insert: {
          bucket: string;
          hits?: number;
          window_start: string;
        };
        Update: {
          bucket?: string;
          hits?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      reservations: {
        Row: {
          adults: number;
          assigned_to: string | null;
          category_id: string;
          check_in: string;
          check_out: string;
          children: number;
          client_request_id: string | null;
          created_at: string;
          guest_arrival_time: string;
          guest_country: string;
          guest_email: string;
          guest_name: string;
          guest_phone: string;
          guest_requests: string;
          guest_user_id: string | null;
          id: string;
          nights: number;
          notes: string;
          price: Json;
          rate_plan_id: string;
          rate_plan_snapshot: Json;
          reference: string;
          room_id: string | null;
          rooms: number;
          source: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          adults: number;
          assigned_to?: string | null;
          category_id: string;
          check_in: string;
          check_out: string;
          children?: number;
          client_request_id?: string | null;
          created_at?: string;
          guest_arrival_time?: string;
          guest_country?: string;
          guest_email: string;
          guest_name: string;
          guest_phone?: string;
          guest_requests?: string;
          guest_user_id?: string | null;
          id?: string;
          nights: number;
          notes?: string;
          price: Json;
          rate_plan_id: string;
          rate_plan_snapshot: Json;
          reference: string;
          room_id?: string | null;
          rooms: number;
          source?: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          adults?: number;
          assigned_to?: string | null;
          category_id?: string;
          check_in?: string;
          check_out?: string;
          children?: number;
          client_request_id?: string | null;
          created_at?: string;
          guest_arrival_time?: string;
          guest_country?: string;
          guest_email?: string;
          guest_name?: string;
          guest_phone?: string;
          guest_requests?: string;
          guest_user_id?: string | null;
          id?: string;
          nights?: number;
          notes?: string;
          price?: Json;
          rate_plan_id?: string;
          rate_plan_snapshot?: Json;
          reference?: string;
          room_id?: string | null;
          rooms?: number;
          source?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "room_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_rate_plan_id_fkey";
            columns: ["rate_plan_id"];
            isOneToOne: false;
            referencedRelation: "rate_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "physical_rooms";
            referencedColumns: ["id"];
          },
        ];
      };
      room_categories: {
        Row: {
          active: boolean;
          amenities: string[];
          beds: string;
          created_at: string;
          description: Json;
          id: string;
          max_occupancy: number;
          name: Json;
          photos: string[];
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          amenities?: string[];
          beds?: string;
          created_at?: string;
          description?: Json;
          id?: string;
          max_occupancy?: number;
          name?: Json;
          photos?: string[];
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          amenities?: string[];
          beds?: string;
          created_at?: string;
          description?: Json;
          id?: string;
          max_occupancy?: number;
          name?: Json;
          photos?: string[];
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      site_content: {
        Row: {
          body: Json;
          created_at: string;
          id: string;
          key: string;
          sort_order: number;
          status: string;
          title: Json;
          updated_at: string;
        };
        Insert: {
          body?: Json;
          created_at?: string;
          id?: string;
          key: string;
          sort_order?: number;
          status?: string;
          title?: Json;
          updated_at?: string;
        };
        Update: {
          body?: Json;
          created_at?: string;
          id?: string;
          key?: string;
          sort_order?: number;
          status?: string;
          title?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      site_settings: {
        Row: {
          cancellation_policy: Json;
          children_enabled: boolean;
          contact_address: string;
          contact_map_url: string;
          deposit_percent: number;
          display_rates: Json;
          id: boolean;
          max_occupancy_per_room: number;
          updated_at: string;
        };
        Insert: {
          cancellation_policy?: Json;
          children_enabled?: boolean;
          contact_address?: string;
          contact_map_url?: string;
          deposit_percent?: number;
          display_rates?: Json;
          id?: boolean;
          max_occupancy_per_room?: number;
          updated_at?: string;
        };
        Update: {
          cancellation_policy?: Json;
          children_enabled?: boolean;
          contact_address?: string;
          contact_map_url?: string;
          deposit_percent?: number;
          display_rates?: Json;
          id?: boolean;
          max_occupancy_per_room?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      staff_invitations: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          email: string;
          invited_by: string | null;
          role: Database["public"]["Enums"]["app_role"];
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          email: string;
          invited_by?: string | null;
          role: Database["public"]["Enums"]["app_role"];
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          email?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
        };
        Relationships: [];
      };
      used_captcha_tokens: {
        Row: {
          token_hash: string;
          used_at: string;
        };
        Insert: {
          token_hash: string;
          used_at?: string;
        };
        Update: {
          token_hash?: string;
          used_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          granted_by: string | null;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      apply_staff_invitation: {
        Args: { _email: string; _user_id: string };
        Returns: undefined;
      };
      consume_rate_limit: {
        Args: { p_bucket: string; p_limit: number; p_window_seconds: number };
        Returns: boolean;
      };
      create_public_reservation: {
        Args: { p: Json };
        Returns: {
          out_created: boolean;
          out_reference: string;
        }[];
      };
      guest_cancel_reservation: {
        Args: { p_email: string; p_reference: string };
        Returns: string;
      };
      reschedule_reservation: {
        Args: {
          p_actor: string;
          p_check_in: string;
          p_check_out: string;
          p_id: string;
          p_price: Json;
        };
        Returns: string;
      };
      reservation_transition_allowed: {
        Args: { _from: string; _to: string };
        Returns: boolean;
      };
    };
    Enums: {
      app_role: "admin" | "staff";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "staff"],
    },
  },
} as const;
