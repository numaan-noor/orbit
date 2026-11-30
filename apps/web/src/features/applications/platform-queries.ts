import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type PlatformPlan = {
  id: string;
  code: string;
  name: string;
  description: string;
  monthly_price_cents: number;
  currency: string;
  entitlements: Record<string, unknown>;
  is_active: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
};

export type OrganisationEntitlements = {
  subscription_id?: string;
  organisation_id: string;
  status: string;
  billing_provider?: string;
  current_period_start?: string;
  current_period_end?: string | null;
  entitlement_overrides?: Record<string, unknown>;
  plan_id?: string;
  plan_code?: string;
  plan_name?: string;
  plan_description?: string;
  monthly_price_cents?: number;
  currency?: string;
  plan_entitlements?: Record<string, unknown>;
  effective_entitlements: Record<string, unknown>;
};

export type OrganisationMemberRow = {
  user_id: string;
  email: string;
  full_name: string;
  role: "owner" | "admin" | "employee";
  created_at: string;
};

export type OrganisationInvitationRow = {
  id: string;
  organisation_id: string;
  email: string;
  role: "owner" | "admin" | "employee";
  status: "pending" | "accepted" | "revoked" | "expired";
  invite_token: string;
  invited_by: string | null;
  accepted_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
};

export type AuditLogEntry = {
  id: string;
  organisation_id: string | null;
  organisation_name?: string;
  actor_user_id: string | null;
  event_type: string;
  subject_type: string;
  subject_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export type PlatformOrganisationSummary = {
  organisation_id: string;
  name: string;
  slug: string;
  created_at: string;
  member_count: number;
  active_app_count: number;
  plan_id: string | null;
  plan_code: string | null;
  plan_name: string | null;
  subscription_status: string;
  billing_provider: string;
};

export type PlatformApplication = {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_available: boolean;
  sort_order: number;
};

export function useOrganisationEntitlements(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["organisation-entitlements", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("get_organisation_entitlements", {
        target_organisation_id: organisationId,
      });
      if (error) throw error;
      return data as unknown as OrganisationEntitlements;
    },
  });
}

export function useOrganisationMembers(organisationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["organisation-members", organisationId],
    enabled: Boolean(organisationId && enabled && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("list_organisation_members", {
        target_organisation_id: organisationId,
      });
      if (error) throw error;
      return (data ?? []) as unknown as OrganisationMemberRow[];
    },
  });
}

export function useOrganisationInvitations(organisationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["organisation-invitations", organisationId],
    enabled: Boolean(organisationId && enabled && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_invitations")
        .select("*")
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as OrganisationInvitationRow[];
    },
  });
}

export function useOrganisationAuditLog(organisationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["organisation-audit-log", organisationId],
    enabled: Boolean(organisationId && enabled && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("audit_log")
        .select("*")
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []) as unknown as AuditLogEntry[];
    },
  });
}

export function usePlatformPlans(enabled = true) {
  return useQuery({
    queryKey: ["platform-plans"],
    enabled: Boolean(enabled && supabase),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("platform_plans")
        .select("*")
        .order("monthly_price_cents", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as PlatformPlan[];
    },
  });
}

export function usePlatformOrganisations(enabled = true) {
  return useQuery({
    queryKey: ["platform-organisations"],
    enabled: Boolean(enabled && supabase),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("platform_list_organisations");
      if (error) throw error;
      return (data ?? []) as unknown as PlatformOrganisationSummary[];
    },
  });
}

export function usePlatformApplications(enabled = true) {
  return useQuery({
    queryKey: ["platform-applications"],
    enabled: Boolean(enabled && supabase),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("applications")
        .select("id, slug, name, description, is_available, sort_order")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as PlatformApplication[];
    },
  });
}

export function usePlatformAuditEvents(enabled = true, limit = 60) {
  return useQuery({
    queryKey: ["platform-audit-events", limit],
    enabled: Boolean(enabled && supabase),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("platform_list_audit_events", {
        event_limit: limit,
      });
      if (error) throw error;
      return (data ?? []) as unknown as AuditLogEntry[];
    },
  });
}
