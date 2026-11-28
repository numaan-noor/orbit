import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type LeadStatus = string;
export type CrmLead = {
  id: string;
  organisation_id: string;
  first_name: string;
  last_name: string;
  company: string | null;
  job_title: string | null;
  industry: string | null;
  company_size: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  source: string;
  campaign_id: string | null;
  status: LeadStatus;
  rating: "low" | "medium" | "high";
  score: number;
  estimated_value: number | null;
  currency: string;
  expected_conversion_date: string | null;
  owner_id: string | null;
  assigned_team_id: string | null;
  territory_id: string | null;
  created_by: string;
  notes: string;
  custom_fields: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};
export type CrmPipelineStage = {
  id: string;
  name: string;
  position: number;
  probability: number;
  is_won: boolean;
  is_lost: boolean;
  required_fields: string[];
};
export type CrmPipeline = {
  id: string;
  name: string;
  is_default: boolean;
  crm_pipeline_stages: CrmPipelineStage[];
};
export type CrmOpportunity = {
  id: string;
  organisation_id: string;
  pipeline_id: string;
  stage_id: string;
  account_id: string | null;
  contact_id: string | null;
  title: string;
  amount: number;
  currency: string;
  expected_close_date: string | null;
  owner_id: string | null;
  assigned_team_id: string | null;
  territory_id: string | null;
  source: string | null;
  description: string;
  competitor: string | null;
  next_action: string | null;
  loss_reason: string | null;
  created_at: string;
  updated_at: string;
  crm_accounts: { name: string } | null;
  crm_contacts: { first_name: string; last_name: string } | null;
};
export type CrmDashboardSummary = {
  leads: {
    total: number;
    new: number;
    qualified: number;
    converted: number;
    conversion_rate: number;
    sources: { source: string; count: number }[];
  };
  opportunities: {
    total: number;
    open: number;
    won: number;
    lost: number;
    pipeline: { currency: string; amount: number; weighted: number }[];
    won_revenue: { currency: string; amount: number }[];
    stages: {
      name: string;
      pipeline: string;
      count: number;
      amount: number;
      currency: string | null;
    }[];
  };
  activities: { due_today: number; overdue: number; upcoming_meetings: number };
  teams: {
    id: string;
    name: string;
    member_count: number;
    lead_count: number;
    opportunity_count: number;
    open_pipeline: { currency: string; amount: number }[];
  }[];
};

export type CrmEmployeePerformance = {
  user_id: string;
  name: string;
  leads_created: number;
  leads_converted: number;
  opportunities_created: number;
  opportunities_won: number;
  won_revenue: Record<string, number>;
};
export type CrmSalesTrends = {
  average_sales_cycle_days: number | null;
  revenue_trends: { period: string; currency: string; revenue: number; deals_won: number }[];
};
export type CrmCustomerRetention = {
  customers_in_range: number;
  returning_customers: number;
  new_customers: number;
  retention_rate: number;
  order_count: number;
  order_value_by_currency: { currency: string; amount: number }[];
};
export type CrmRecentActivity = {
  id: string;
  subject: string;
  activity_type: string;
  starts_at: string | null;
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
  crm_leads: { first_name: string; last_name: string }[];
  crm_contacts: { first_name: string; last_name: string }[];
  crm_accounts: { name: string }[];
  crm_opportunities: { title: string }[];
};
export type CrmOperationalMetrics = {
  activities: { total: number; by_type: { type: string; count: number }[] };
  tasks: {
    total: number;
    completed: number;
    completion_rate: number;
    overdue_open: number;
    average_completion_hours: number | null;
  };
  tickets: {
    total: number;
    by_status: { status: string; count: number }[];
    by_category: { category: string; count: number }[];
    average_first_response_minutes: number | null;
    average_resolution_hours: number | null;
  };
  deal_aging: {
    bucket: string;
    currency: string;
    opportunity_count: number;
    amount: number;
    weighted_amount: number;
  }[];
};
export type CrmCampaignMetric = {
  id: string;
  name: string;
  campaign_type: string;
  currency: string;
  budget: number;
  actual_spend: number;
  status: string;
  leads_generated: number;
  leads_converted: number;
  opportunities_generated: number;
  revenue_generated: number;
  roi_percent: number | null;
};
export type CrmOrganisationPreferences = {
  organisation_id: string;
  default_currency: string;
  currencies: string[];
  quote_number_prefix: string;
  order_number_prefix: string;
  number_padding: number;
};

export function useCrmMembershipRole(
  organisationId: string | undefined,
  userId: string | undefined,
) {
  return useQuery({
    queryKey: ["crm-membership-role", organisationId, userId],
    enabled: Boolean(organisationId && userId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId || !userId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_membership_roles")
        .select("role")
        .eq("organisation_id", organisationId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return (data?.role ?? "sales_representative") as
        | "crm_admin"
        | "sales_manager"
        | "sales_representative"
        | "marketing_manager"
        | "support_agent"
        | "read_only";
    },
  });
}

export function useCrmDashboardSummary(
  organisationId: string | undefined,
  start: string,
  end: string,
) {
  return useQuery({
    queryKey: ["crm-dashboard-summary", organisationId, start, end],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_dashboard_summary", {
        target_organisation_id: organisationId,
        range_start: start,
        range_end: end,
      });
      if (error) throw error;
      return data as unknown as CrmDashboardSummary;
    },
  });
}

export function useCrmEmployeePerformance(
  organisationId: string | undefined,
  start: string,
  end: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["crm-employee-performance", organisationId, start, end],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_employee_performance", {
        target_organisation_id: organisationId,
        range_start: start,
        range_end: end,
      });
      if (error) throw error;
      return (data as { employees: CrmEmployeePerformance[] }).employees;
    },
  });
}

export function useCrmSalesTrends(
  organisationId: string | undefined,
  start: string,
  end: string,
  bucketSize: "month" | "quarter",
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["crm-sales-trends", organisationId, start, end, bucketSize],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_sales_trends", {
        target_organisation_id: organisationId,
        range_start: start,
        range_end: end,
        bucket_size: bucketSize,
      });
      if (error) throw error;
      return data as CrmSalesTrends;
    },
  });
}

export function useCrmCustomerRetention(
  organisationId: string | undefined,
  start: string,
  end: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["crm-customer-retention", organisationId, start, end],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_customer_retention", {
        target_organisation_id: organisationId,
        range_start: start,
        range_end: end,
      });
      if (error) throw error;
      return data as CrmCustomerRetention;
    },
  });
}

export function useCrmRecentActivities(organisationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["crm-recent-activities", organisationId],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_activities")
        .select(
          "id,subject,activity_type,starts_at,due_at,created_at,completed_at,crm_leads(first_name,last_name),crm_contacts(first_name,last_name),crm_accounts(name),crm_opportunities(title)",
        )
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return (data ?? []) as CrmRecentActivity[];
    },
  });
}

export function useCrmOperationalMetrics(
  organisationId: string | undefined,
  start: string,
  end: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["crm-operational-metrics", organisationId, start, end],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_operational_metrics", {
        target_organisation_id: organisationId,
        range_start: start,
        range_end: end,
      });
      if (error) throw error;
      return data as CrmOperationalMetrics;
    },
  });
}

export function useCrmCampaignMetrics(organisationId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["crm-campaign-metrics", organisationId],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_campaign_metrics", {
        target_organisation_id: organisationId,
      });
      if (error) throw error;
      return (data ?? []) as CrmCampaignMetric[];
    },
  });
}

export function useCrmOrganisationPreferences(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["crm-organisation-preferences", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_organisation_preferences")
        .select(
          "organisation_id,default_currency,currencies,quote_number_prefix,order_number_prefix,number_padding",
        )
        .eq("organisation_id", organisationId)
        .single();
      if (error) throw error;
      return data as CrmOrganisationPreferences;
    },
  });
}

function sanitizePostgrestOrTerm(value: string) {
  return value
    .trim()
    .replace(/[,%()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function useCrmLeads(
  organisationId: string | undefined,
  search: string,
  status: string,
  page = 0,
) {
  return useQuery({
    queryKey: ["crm-leads", organisationId, search, status, page],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      let query = supabase
        .from("crm_leads")
        .select("*", { count: "exact" })
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      const term = sanitizePostgrestOrTerm(search);
      if (term)
        query = query.or(
          `first_name.ilike.%${term}%,last_name.ilike.%${term}%,company.ilike.%${term}%,email.ilike.%${term}%`,
        );
      if (status !== "all") query = query.eq("status", status);
      const { data, error, count } = await query.range(page * 25, page * 25 + 24);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as CrmLead[], count: count ?? 0 };
    },
  });
}

export function useCrmPagedDirectory<T>(
  table: "crm_contacts" | "crm_accounts",
  organisationId: string | undefined,
  search: string,
  page = 0,
  enabled = true,
) {
  return useQuery({
    queryKey: [table, organisationId, "paged", search, page],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      let query = supabase
        .from(table)
        .select(table === "crm_contacts" ? "*,crm_accounts(name)" : "*", { count: "exact" })
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      const term = sanitizePostgrestOrTerm(search);
      if (term) {
        query =
          table === "crm_contacts"
            ? query.or(
                `first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%,job_title.ilike.%${term}%`,
              )
            : query.or(
                `name.ilike.%${term}%,legal_name.ilike.%${term}%,industry.ilike.%${term}%,website.ilike.%${term}%,city.ilike.%${term}%`,
              );
      }
      const { data, error, count } = await query.range(page * 25, page * 25 + 24);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as T[], count: count ?? 0 };
    },
  });
}

export function useCrmPagedActivities<T>(organisationId: string | undefined, page = 0) {
  return useQuery({
    queryKey: ["crm_activities", organisationId, "paged", page],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error, count } = await supabase
        .from("crm_activities")
        .select("*", { count: "exact" })
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false })
        .range(page * 25, page * 25 + 24);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as T[], count: count ?? 0 };
    },
  });
}

export function useCrmActivityCounts(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["crm-activity-counts", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const now = new Date();
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
      const nowIso = now.toISOString();
      const [openRes, dueTodayRes, overdueRes] = await Promise.all([
        supabase
          .from("crm_activities")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", organisationId)
          .is("completed_at", null),
        supabase
          .from("crm_activities")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", organisationId)
          .is("completed_at", null)
          .gte("due_at", dayStart)
          .lt("due_at", dayEnd),
        supabase
          .from("crm_activities")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", organisationId)
          .is("completed_at", null)
          .lt("due_at", nowIso),
      ]);
      if (openRes.error) throw openRes.error;
      if (dueTodayRes.error) throw dueTodayRes.error;
      if (overdueRes.error) throw overdueRes.error;
      return {
        open: openRes.count ?? 0,
        dueToday: dueTodayRes.count ?? 0,
        overdue: overdueRes.count ?? 0,
      };
    },
  });
}

export function useCrmPipelines(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["crm-pipelines", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_pipelines")
        .select(
          "id,name,is_default,crm_pipeline_stages(id,name,position,probability,is_won,is_lost,required_fields)",
        )
        .eq("organisation_id", organisationId)
        .order("is_default", { ascending: false })
        .order("name");
      if (error) throw error;
      return ((data ?? []) as unknown as CrmPipeline[]).map((pipeline) => ({
        ...pipeline,
        crm_pipeline_stages: [...pipeline.crm_pipeline_stages].sort(
          (a, b) => a.position - b.position,
        ),
      }));
    },
  });
}

export function useCrmOpportunities(organisationId: string | undefined, pipelineId?: string) {
  return useQuery({
    queryKey: ["crm-opportunities", organisationId, pipelineId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      let query = supabase
        .from("crm_opportunities")
        .select("*,crm_accounts(name),crm_contacts(first_name,last_name)")
        .eq("organisation_id", organisationId)
        .order("expected_close_date", { ascending: true, nullsFirst: false })
        .limit(500);
      if (pipelineId) query = query.eq("pipeline_id", pipelineId);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as CrmOpportunity[];
    },
  });
}

export function useCrmTable<T>(
  table: "crm_accounts" | "crm_contacts" | "crm_activities",
  organisationId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: [table, organisationId, enabled],
    enabled: Boolean(organisationId && supabase && enabled),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from(table)
        .select(table === "crm_contacts" ? "*,crm_accounts(name)" : "*")
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as T[];
    },
  });
}
