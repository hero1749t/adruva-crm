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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      activity_logs: {
        Row: {
          action: string
          created_at: string | null
          entity: string
          entity_id: string
          id: string
          metadata: Json | null
          user_id: string | null
        }
        Insert: {
          action: string
          created_at?: string | null
          entity: string
          entity_id: string
          id?: string
          metadata?: Json | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          entity?: string
          entity_id?: string
          id?: string
          metadata?: Json | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_logs: {
        Row: {
          actions_executed: Json
          created_at: string
          error_message: string | null
          id: string
          rule_id: string
          status: string
          trigger_entity_id: string
          trigger_event: string
        }
        Insert: {
          actions_executed?: Json
          created_at?: string
          error_message?: string | null
          id?: string
          rule_id: string
          status?: string
          trigger_entity_id: string
          trigger_event: string
        }
        Update: {
          actions_executed?: Json
          created_at?: string
          error_message?: string | null
          id?: string
          rule_id?: string
          status?: string
          trigger_entity_id?: string
          trigger_event?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_logs_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "automation_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_rules: {
        Row: {
          actions: Json
          created_at: string
          created_by: string | null
          description: string | null
          execution_count: number
          id: string
          is_active: boolean
          last_executed_at: string | null
          name: string
          trigger_conditions: Json
          trigger_event: string
          updated_at: string
        }
        Insert: {
          actions?: Json
          created_at?: string
          created_by?: string | null
          description?: string | null
          execution_count?: number
          id?: string
          is_active?: boolean
          last_executed_at?: string | null
          name: string
          trigger_conditions?: Json
          trigger_event: string
          updated_at?: string
        }
        Update: {
          actions?: Json
          created_at?: string
          created_by?: string | null
          description?: string | null
          execution_count?: number
          id?: string
          is_active?: boolean
          last_executed_at?: string | null
          name?: string
          trigger_conditions?: Json
          trigger_event?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          assigned_manager: string | null
          billing_status: Database["public"]["Enums"]["billing_status"] | null
          business_type: string | null
          client_name: string
          company_name: string | null
          contract_end_date: string | null
          created_at: string | null
          email: string
          handoff_dossier: Json | null
          id: string
          lead_id: string | null
          monthly_payment: number | null
          phone: string | null
          plan: string | null
          source: string | null
          source_lead_id: string | null
          services: string[] | null
          start_date: string | null
          status: Database["public"]["Enums"]["client_status"] | null
          updated_at: string | null
        }
        Insert: {
          assigned_manager?: string | null
          billing_status?: Database["public"]["Enums"]["billing_status"] | null
          business_type?: string | null
          client_name: string
          company_name?: string | null
          contract_end_date?: string | null
          created_at?: string | null
          email: string
          handoff_dossier?: Json | null
          id?: string
          lead_id?: string | null
          monthly_payment?: number | null
          phone?: string | null
          plan?: string | null
          source?: string | null
          source_lead_id?: string | null
          services?: string[] | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["client_status"] | null
          updated_at?: string | null
        }
        Update: {
          assigned_manager?: string | null
          billing_status?: Database["public"]["Enums"]["billing_status"] | null
          business_type?: string | null
          client_name?: string
          company_name?: string | null
          contract_end_date?: string | null
          created_at?: string | null
          email?: string
          handoff_dossier?: Json | null
          id?: string
          lead_id?: string | null
          monthly_payment?: number | null
          phone?: string | null
          plan?: string | null
          source?: string | null
          source_lead_id?: string | null
          services?: string[] | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["client_status"] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_assigned_manager_fkey"
            columns: ["assigned_manager"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clients_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      communication_logs: {
        Row: {
          content: string
          created_at: string
          created_by: string | null
          direction: string
          duration_minutes: number | null
          entity_id: string
          entity_type: string
          id: string
          subject: string | null
          type: string
        }
        Insert: {
          content: string
          created_at?: string
          created_by?: string | null
          direction?: string
          duration_minutes?: number | null
          entity_id: string
          entity_type: string
          id?: string
          subject?: string | null
          type: string
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string | null
          direction?: string
          duration_minutes?: number | null
          entity_id?: string
          entity_type?: string
          id?: string
          subject?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_documents: {
        Row: {
          category: string
          client_id: string | null
          created_at: string
          drive_download_link: string | null
          drive_file_id: string | null
          drive_folder_id: string | null
          drive_folder_path: string | null
          drive_web_view_link: string | null
          entity_id: string | null
          entity_name: string | null
          entity_type: string
          file_name: string
          file_size: number | null
          filter_tags: string[]
          id: string
          invoice_id: string | null
          lead_id: string | null
          mime_type: string
          original_file_name: string
          storage_path: string
          storage_provider: string
          task_id: string | null
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          category?: string
          client_id?: string | null
          created_at?: string
          drive_download_link?: string | null
          drive_file_id?: string | null
          drive_folder_id?: string | null
          drive_folder_path?: string | null
          drive_web_view_link?: string | null
          entity_id?: string | null
          entity_name?: string | null
          entity_type: string
          file_name: string
          file_size?: number | null
          filter_tags?: string[]
          id?: string
          invoice_id?: string | null
          lead_id?: string | null
          mime_type?: string
          original_file_name: string
          storage_path: string
          storage_provider?: string
          task_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          category?: string
          client_id?: string | null
          created_at?: string
          drive_download_link?: string | null
          drive_file_id?: string | null
          drive_folder_id?: string | null
          drive_folder_path?: string | null
          drive_web_view_link?: string | null
          entity_id?: string | null
          entity_name?: string | null
          entity_type?: string
          file_name?: string
          file_size?: number | null
          filter_tags?: string[]
          id?: string
          invoice_id?: string | null
          lead_id?: string | null
          mime_type?: string
          original_file_name?: string
          storage_path?: string
          storage_provider?: string
          task_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_documents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_documents_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_documents_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_documents_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      drive_folder_cache: {
        Row: {
          created_at: string
          drive_folder_id: string
          drive_folder_url: string | null
          folder_path: string
          id: string
          root_folder_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          drive_folder_id: string
          drive_folder_url?: string | null
          folder_path: string
          id?: string
          root_folder_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          drive_folder_id?: string
          drive_folder_url?: string | null
          folder_path?: string
          id?: string
          root_folder_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      client_service_template_assignments: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          assignment_name: string | null
          client_id: string
          id: string
          is_active: boolean
          service_template_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          assignment_name?: string | null
          client_id: string
          id?: string
          is_active?: boolean
          service_template_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          assignment_name?: string | null
          client_id?: string
          id?: string
          is_active?: boolean
          service_template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_service_template_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_service_template_assignments_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_service_template_assignments_service_template_id_fkey"
            columns: ["service_template_id"]
            isOneToOne: false
            referencedRelation: "service_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_field_definitions: {
        Row: {
          created_at: string
          created_by: string | null
          entity_type: string
          field_key: string
          field_type: string
          id: string
          is_required: boolean
          is_visible: boolean
          label: string
          options: Json | null
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          entity_type: string
          field_key: string
          field_type?: string
          id?: string
          is_required?: boolean
          is_visible?: boolean
          label: string
          options?: Json | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entity_type?: string
          field_key?: string
          field_type?: string
          id?: string
          is_required?: boolean
          is_visible?: boolean
          label?: string
          options?: Json | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_field_definitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_field_values: {
        Row: {
          created_at: string
          entity_id: string
          entity_type: string
          field_definition_id: string
          id: string
          updated_at: string
          value: Json | null
        }
        Insert: {
          created_at?: string
          entity_id: string
          entity_type: string
          field_definition_id: string
          id?: string
          updated_at?: string
          value?: Json | null
        }
        Update: {
          created_at?: string
          entity_id?: string
          entity_type?: string
          field_definition_id?: string
          id?: string
          updated_at?: string
          value?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_field_values_field_definition_id_fkey"
            columns: ["field_definition_id"]
            isOneToOne: false
            referencedRelation: "custom_field_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_departments: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          sort_index: number
          updated_at: string
        }
        Insert: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          sort_index?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          sort_index?: number
          updated_at?: string
        }
        Relationships: []
      }
      crm_sub_departments: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          department_id: string
          description: string | null
          id: string
          name: string
          sort_index: number
          updated_at: string
        }
        Insert: {
          code?: string
          created_at?: string
          created_by?: string | null
          department_id: string
          description?: string | null
          id?: string
          name: string
          sort_index?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          department_id?: string
          description?: string | null
          id?: string
          name?: string
          sort_index?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_sub_departments_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "crm_departments"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_roles: {
        Row: {
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          is_system: boolean
          name: string
          permissions: Json
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          is_system?: boolean
          name: string
          permissions?: Json
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          is_system?: boolean
          name?: string
          permissions?: Json
          updated_at?: string | null
        }
        Relationships: []
      }
      integrations: {
        Row: {
          api_key_encrypted: string | null
          config: Json
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          provider: string
          updated_at: string
        }
        Insert: {
          api_key_encrypted?: string | null
          config?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          provider: string
          updated_at?: string
        }
        Update: {
          api_key_encrypted?: string | null
          config?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount: number
          billing_period_end: string | null
          billing_period_start: string | null
          client_id: string
          created_at: string
          created_by: string | null
          due_date: string
          id: string
          invoice_number: string
          installment_type: string
          last_payment_date: string | null
          next_payment_date: string | null
          notes: string | null
          paid_date: string | null
          payment_status: string
          status: Database["public"]["Enums"]["invoice_status"]
          tax_amount: number
          total_amount: number
          updated_at: string
        }
        Insert: {
          amount?: number
          billing_period_end?: string | null
          billing_period_start?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          due_date: string
          id?: string
          invoice_number: string
          installment_type?: string
          last_payment_date?: string | null
          next_payment_date?: string | null
          notes?: string | null
          paid_date?: string | null
          payment_status?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          tax_amount?: number
          total_amount?: number
          updated_at?: string
        }
        Update: {
          amount?: number
          billing_period_end?: string | null
          billing_period_start?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          due_date?: string
          id?: string
          invoice_number?: string
          installment_type?: string
          last_payment_date?: string | null
          next_payment_date?: string | null
          notes?: string | null
          paid_date?: string | null
          payment_status?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          tax_amount?: number
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_activities: {
        Row: {
          content: string
          created_at: string | null
          created_by: string | null
          id: string
          lead_id: string
          metadata: Json | null
          type: string
        }
        Insert: {
          content: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          lead_id: string
          metadata?: Json | null
          type: string
        }
        Update: {
          content?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          lead_id?: string
          metadata?: Json | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_activities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_attachments: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          lead_id: string
          mime_type: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          lead_id: string
          mime_type?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          lead_id?: string
          mime_type?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_attachments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_contact_history: {
        Row: {
          change_reason: string | null
          changed_at: string
          changed_by: string | null
          field_name: string
          id: string
          lead_id: string
          new_value: string | null
          old_value: string | null
          revision_number: number
        }
        Insert: {
          change_reason?: string | null
          changed_at?: string
          changed_by?: string | null
          field_name: string
          id?: string
          lead_id: string
          new_value?: string | null
          old_value?: string | null
          revision_number?: number
        }
        Update: {
          change_reason?: string | null
          changed_at?: string
          changed_by?: string | null
          field_name?: string
          id?: string
          lead_id?: string
          new_value?: string | null
          old_value?: string | null
          revision_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "lead_contact_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_contact_history_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          assigned_at: string | null
          assigned_to: string | null
          budget: Database["public"]["Enums"]["lead_budget"] | null
          business_type: string | null
          company_logo_url: string | null
          company_name: string | null
          contact_change_reason: string | null
          contacted_at: string | null
          converted_client_id: string | null
          created_at: string | null
          directory_links: Json
          email: string
          email_change_count: number
          email_verified: boolean
          email_verified_at: string | null
          email_verified_by: string | null
          facebook_url: string | null
          followup_notes: string | null
          id: string
          instagram_url: string | null
          is_deleted: boolean | null
          linkedin_url: string | null
          meeting_at: string | null
          meeting_notes: string | null
          moved_to_meeting: boolean
          moved_to_meeting_at: string | null
          name: string
          next_followup_at: string | null
          notes: string | null
          observations: string | null
          phone: string
          phone_change_count: number
          phone_verified: boolean
          phone_verified_at: string | null
          phone_verified_by: string | null
          primary_offer: string | null
          priority_tier: string | null
          public_trigger: string | null
          rejected_at: string | null
          rejected_by: string | null
          rejection_notes: string | null
          rejection_reasons: string[] | null
          responded_at: string | null
          sales_reviewed: boolean
          sales_reviewed_at: string | null
          scorecard_budget: number | null
          scorecard_buyer: number | null
          scorecard_competitive: number | null
          scorecard_fit: number | null
          scorecard_needs_owner_approval: boolean
          scorecard_pain: number | null
          scorecard_timeline: number | null
          scorecard_total: number | null
          search_vector: unknown
          service_interest: string[] | null
          source: string | null
          source_url: string | null
          sql_gate_authority: boolean | null
          sql_gate_budget: boolean | null
          sql_gate_fit: boolean | null
          sql_gate_pain: boolean | null
          sql_gate_timeline: boolean | null
          stage_sla_deadline_at: string | null
          status: Database["public"]["Enums"]["lead_status"]
          sub_status: string
          updated_at: string | null
          website_url: string | null
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          assigned_at?: string | null
          assigned_to?: string | null
          budget?: Database["public"]["Enums"]["lead_budget"] | null
          business_type?: string | null
          company_logo_url?: string | null
          company_name?: string | null
          contact_change_reason?: string | null
          contacted_at?: string | null
          converted_client_id?: string | null
          created_at?: string | null
          directory_links?: Json
          email: string
          email_change_count?: number
          email_verified?: boolean
          email_verified_at?: string | null
          email_verified_by?: string | null
          facebook_url?: string | null
          followup_notes?: string | null
          id?: string
          instagram_url?: string | null
          is_deleted?: boolean | null
          linkedin_url?: string | null
          meeting_at?: string | null
          meeting_notes?: string | null
          moved_to_meeting?: boolean
          moved_to_meeting_at?: string | null
          name: string
          next_followup_at?: string | null
          notes?: string | null
          observations?: string | null
          phone: string
          phone_change_count?: number
          phone_verified?: boolean
          phone_verified_at?: string | null
          phone_verified_by?: string | null
          primary_offer?: string | null
          priority_tier?: string | null
          public_trigger?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_notes?: string | null
          rejection_reasons?: string[] | null
          responded_at?: string | null
          sales_reviewed?: boolean
          sales_reviewed_at?: string | null
          scorecard_budget?: number | null
          scorecard_buyer?: number | null
          scorecard_competitive?: number | null
          scorecard_fit?: number | null
          scorecard_needs_owner_approval?: boolean
          scorecard_pain?: number | null
          scorecard_timeline?: number | null
          scorecard_total?: number | null
          search_vector?: unknown
          service_interest?: string[] | null
          source?: string | null
          source_url?: string | null
          sql_gate_authority?: boolean | null
          sql_gate_budget?: boolean | null
          sql_gate_fit?: boolean | null
          sql_gate_pain?: boolean | null
          sql_gate_timeline?: boolean | null
          stage_sla_deadline_at?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          sub_status?: string
          updated_at?: string | null
          website_url?: string | null
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          assigned_at?: string | null
          assigned_to?: string | null
          budget?: Database["public"]["Enums"]["lead_budget"] | null
          business_type?: string | null
          company_logo_url?: string | null
          company_name?: string | null
          contact_change_reason?: string | null
          contacted_at?: string | null
          converted_client_id?: string | null
          created_at?: string | null
          directory_links?: Json
          email?: string
          email_change_count?: number
          email_verified?: boolean
          email_verified_at?: string | null
          email_verified_by?: string | null
          facebook_url?: string | null
          followup_notes?: string | null
          id?: string
          instagram_url?: string | null
          is_deleted?: boolean | null
          linkedin_url?: string | null
          meeting_at?: string | null
          meeting_notes?: string | null
          moved_to_meeting?: boolean
          moved_to_meeting_at?: string | null
          name?: string
          next_followup_at?: string | null
          notes?: string | null
          observations?: string | null
          phone?: string
          phone_change_count?: number
          phone_verified?: boolean
          phone_verified_at?: string | null
          phone_verified_by?: string | null
          primary_offer?: string | null
          priority_tier?: string | null
          public_trigger?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_notes?: string | null
          rejection_reasons?: string[] | null
          responded_at?: string | null
          sales_reviewed?: boolean
          sales_reviewed_at?: string | null
          scorecard_budget?: number | null
          scorecard_buyer?: number | null
          scorecard_competitive?: number | null
          scorecard_fit?: number | null
          scorecard_needs_owner_approval?: boolean
          scorecard_pain?: number | null
          scorecard_timeline?: number | null
          scorecard_total?: number | null
          search_vector?: unknown
          service_interest?: string[] | null
          source?: string | null
          source_url?: string | null
          sql_gate_authority?: boolean | null
          sql_gate_budget?: boolean | null
          sql_gate_fit?: boolean | null
          sql_gate_pain?: boolean | null
          sql_gate_timeline?: boolean | null
          stage_sla_deadline_at?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          sub_status?: string
          updated_at?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          due_today: boolean
          due_tomorrow: boolean
          id: string
          overdue: boolean
          updated_at: string
          user_id: string
          whatsapp_assignments: boolean
          whatsapp_documents: boolean
          whatsapp_enabled: boolean
        }
        Insert: {
          created_at?: string
          due_today?: boolean
          due_tomorrow?: boolean
          id?: string
          overdue?: boolean
          updated_at?: string
          user_id: string
          whatsapp_assignments?: boolean
          whatsapp_documents?: boolean
          whatsapp_enabled?: boolean
        }
        Update: {
          created_at?: string
          due_today?: boolean
          due_tomorrow?: boolean
          id?: string
          overdue?: boolean
          updated_at?: string
          user_id?: string
          whatsapp_assignments?: boolean
          whatsapp_documents?: boolean
          whatsapp_enabled?: boolean
        }
        Relationships: []
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          is_read: boolean
          message: string
          notification_date: string
          task_id: string | null
          title: string
          type: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_read?: boolean
          message: string
          notification_date?: string
          task_id?: string | null
          title: string
          type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string
          notification_date?: string
          task_id?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_checklist_items: {
        Row: {
          client_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string | null
          description: string | null
          id: string
          is_completed: boolean | null
          sort_order: number | null
          template_id: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          client_id: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_completed?: boolean | null
          sort_order?: number | null
          template_id?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          is_completed?: boolean | null
          sort_order?: number | null
          template_id?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_checklist_items_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_checklist_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "onboarding_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_templates: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          is_active: boolean | null
          sort_order: number | null
          title: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          sort_order?: number | null
          title: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          sort_order?: number | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          can_view_unassigned: boolean | null
          created_at: string | null
          custom_role_id: string | null
          department_id: string | null
          employee_id: string | null
          id: string
          locked_until: string | null
          login_attempts: number | null
          name: string
          role: Database["public"]["Enums"]["user_role"]
          status: Database["public"]["Enums"]["user_status"]
          sub_department_id: string | null
          updated_at: string | null
          whatsapp_number: string | null
          whatsapp_opt_in: boolean
        }
        Insert: {
          can_view_unassigned?: boolean | null
          created_at?: string | null
          custom_role_id?: string | null
          department_id?: string | null
          employee_id?: string | null
          id: string
          locked_until?: string | null
          login_attempts?: number | null
          name: string
          role?: Database["public"]["Enums"]["user_role"]
          status?: Database["public"]["Enums"]["user_status"]
          sub_department_id?: string | null
          updated_at?: string | null
          whatsapp_number?: string | null
          whatsapp_opt_in?: boolean
        }
        Update: {
          can_view_unassigned?: boolean | null
          created_at?: string | null
          custom_role_id?: string | null
          department_id?: string | null
          employee_id?: string | null
          id?: string
          locked_until?: string | null
          login_attempts?: number | null
          name?: string
          role?: Database["public"]["Enums"]["user_role"]
          status?: Database["public"]["Enums"]["user_status"]
          sub_department_id?: string | null
          updated_at?: string | null
          whatsapp_number?: string | null
          whatsapp_opt_in?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profiles_custom_role_id_fkey"
            columns: ["custom_role_id"]
            isOneToOne: false
            referencedRelation: "custom_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "crm_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_sub_department_id_fkey"
            columns: ["sub_department_id"]
            isOneToOne: false
            referencedRelation: "crm_sub_departments"
            referencedColumns: ["id"]
          },
        ]
      }
      recurring_task_templates: {
        Row: {
          assigned_to: string | null
          created_at: string | null
          deadline_offset_days: number | null
          id: string
          is_active: boolean | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          schedule_day: number
          schedule_type: string
          title: string
          updated_at: string | null
        }
        Insert: {
          assigned_to?: string | null
          created_at?: string | null
          deadline_offset_days?: number | null
          id?: string
          is_active?: boolean | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          schedule_day: number
          schedule_type: string
          title: string
          updated_at?: string | null
        }
        Update: {
          assigned_to?: string | null
          created_at?: string | null
          deadline_offset_days?: number | null
          id?: string
          is_active?: boolean | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          schedule_day?: number
          schedule_type?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recurring_task_templates_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_template_steps: {
        Row: {
          deadline_offset_days: number | null
          description: string | null
          id: string
          priority: string | null
          sort_order: number
          template_id: string
          title: string
        }
        Insert: {
          deadline_offset_days?: number | null
          description?: string | null
          id?: string
          priority?: string | null
          sort_order?: number
          template_id: string
          title: string
        }
        Update: {
          deadline_offset_days?: number | null
          description?: string | null
          id?: string
          priority?: string | null
          sort_order?: number
          template_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_template_steps_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "service_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      service_templates: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      task_templates: {
        Row: {
          deadline_offset_days: number | null
          id: string
          is_active: boolean | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          sort_order: number | null
          title: string
        }
        Insert: {
          deadline_offset_days?: number | null
          id?: string
          is_active?: boolean | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          sort_order?: number | null
          title: string
        }
        Update: {
          deadline_offset_days?: number | null
          id?: string
          is_active?: boolean | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          sort_order?: number | null
          title?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string | null
          business_name: string | null
          client_id: string | null
          completed_at: string | null
          created_at: string | null
          deadline: string
          gmb_link: string | null
          id: string
          lead_id: string | null
          meta_link: string | null
          notes: string | null
          paused_reason: string | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          service_template_id: string | null
          service_template_name: string | null
          start_date: string | null
          status: Database["public"]["Enums"]["task_status"] | null
          task_title: string
          task_type: string
          updated_at: string | null
          website_link: string | null
        }
        Insert: {
          assigned_to?: string | null
          business_name?: string | null
          client_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          deadline: string
          gmb_link?: string | null
          id?: string
          lead_id?: string | null
          meta_link?: string | null
          notes?: string | null
          paused_reason?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          service_template_id?: string | null
          service_template_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          task_title: string
          task_type?: string
          updated_at?: string | null
          website_link?: string | null
        }
        Update: {
          assigned_to?: string | null
          business_name?: string | null
          client_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          deadline?: string
          gmb_link?: string | null
          id?: string
          lead_id?: string | null
          meta_link?: string | null
          notes?: string | null
          paused_reason?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          service_template_id?: string | null
          service_template_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          task_title?: string
          task_type?: string
          updated_at?: string | null
          website_link?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_permission: {
        Args: { _action: string; _resource: string; _user_id: string }
        Returns: boolean
      }
      get_cron_jobs: { Args: never; Returns: Json }
      get_user_role: {
        Args: { user_id: string }
        Returns: Database["public"]["Enums"]["user_role"]
      }
    }
    Enums: {
      billing_status: "due" | "paid" | "overdue"
      business_type:
        | "restaurant"
        | "clinic"
        | "real_estate"
        | "ecommerce"
        | "education"
        | "gym_fitness"
        | "salon"
        | "local_shop"
        | "corporate"
        | "other"
      client_status: "new" | "active" | "paused" | "completed"
      invoice_status: "draft" | "sent" | "paid" | "overdue" | "cancelled"
      lead_budget: "5k_10k" | "10k_25k" | "25k_50k" | "50k_1l" | "1l_plus"
      lead_source:
        | "website_form"
        | "whatsapp"
        | "facebook_ads"
        | "google_ads"
        | "instagram"
        | "referral"
        | "cold_call"
        | "manual_entry"
      lead_status:
        | "new_lead"
        | "accepted"
        | "contacted"
        | "in_progress"
        | "lead_won"
        | "rejected"
        | "lead_lost"
      task_priority: "urgent" | "high" | "medium" | "low"
      task_status: "pending" | "in_progress" | "completed" | "overdue" | "paused"
      user_role: "owner" | "admin" | "team" | "task_manager"
      user_status: "active" | "inactive"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      billing_status: ["due", "paid", "overdue"],
      business_type: [
        "restaurant",
        "clinic",
        "real_estate",
        "ecommerce",
        "education",
        "gym_fitness",
        "salon",
        "local_shop",
        "corporate",
        "other",
      ],
      client_status: ["new", "active", "paused", "completed"],
      invoice_status: ["draft", "sent", "paid", "overdue", "cancelled"],
      lead_budget: ["5k_10k", "10k_25k", "25k_50k", "50k_1l", "1l_plus"],
      lead_source: [
        "website_form",
        "whatsapp",
        "facebook_ads",
        "google_ads",
        "instagram",
        "referral",
        "cold_call",
        "manual_entry",
      ],
      lead_status: [
        "new_lead",
        "accepted",
        "contacted",
        "in_progress",
        "lead_won",
        "rejected",
        "lead_lost",
      ],
      task_priority: ["urgent", "high", "medium", "low"],
      task_status: ["pending", "in_progress", "completed", "overdue", "paused"],
      user_role: ["owner", "admin", "team", "task_manager"],
      user_status: ["active", "inactive"],
    },
  },
} as const
