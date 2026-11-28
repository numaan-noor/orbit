import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Search, UserRoundCheck } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmLeads, type CrmLead, type LeadStatus } from "@/features/crm/crm-queries";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { ErrorState, LoadingState } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { downloadCsv, parseCsv } from "@/features/crm/csv";
import { RecordAttachments } from "@/features/crm/record-attachments";
import {
  CustomFieldsEditor,
  normalizeCustomFieldValues,
  useCrmCustomFields,
  type CustomFieldValues,
} from "@/features/crm/custom-fields";

type LeadStatusOption = {
  status_key: string;
  label: string;
  position: number;
  is_system: boolean;
  is_active: boolean;
};
type LeadForm = {
  first_name: string;
  last_name: string;
  company: string;
  job_title: string;
  industry: string;
  company_size: string;
  country: string;
  state: string;
  city: string;
  email: string;
  phone: string;
  source: string;
  campaign_id: string;
  assigned_team_id: string;
  territory_id: string;
  status: LeadStatus;
  rating: "low" | "medium" | "high";
  estimated_value: string;
  expected_conversion_date: string;
  notes: string;
};
type LeadAssignmentHistory = {
  id: number;
  assignment_type: "employee" | "team";
  previous_assignee_id: string | null;
  new_assignee_id: string | null;
  changed_by: string | null;
  changed_at: string;
};
type LeadActivity = {
  id: string;
  activity_type: string;
  subject: string;
  body: string;
  starts_at: string | null;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
};
const blankLead: LeadForm = {
  first_name: "",
  last_name: "",
  company: "",
  job_title: "",
  industry: "",
  company_size: "",
  country: "",
  state: "",
  city: "",
  email: "",
  phone: "",
  source: "Other",
  campaign_id: "",
  assigned_team_id: "",
  territory_id: "",
  status: "new",
  rating: "medium",
  estimated_value: "",
  expected_conversion_date: "",
  notes: "",
};
const inputClass =
  "h-10 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";
function exportCsv(rows: CrmLead[]) {
  const columns: (keyof CrmLead)[] = [
    "first_name",
    "last_name",
    "company",
    "job_title",
    "email",
    "phone",
    "source",
    "status",
    "rating",
    "score",
    "estimated_value",
    "currency",
    "created_at",
  ];
  downloadCsv(
    "orbit-crm-leads.csv",
    columns,
    rows.map((row) => columns.map((column) => row[column])),
  );
}

export default function LeadsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const admin = memberships.some(
    (item) =>
      item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<CrmLead | null>(null);
  const [open, setOpen] = useState(false);
  const [statusManagerOpen, setStatusManagerOpen] = useState(false);
  const [newStatusLabel, setNewStatusLabel] = useState("");
  const [statusManagerError, setStatusManagerError] = useState("");
  const [form, setForm] = useState<LeadForm>(blankLead);
  const [customValues, setCustomValues] = useState<CustomFieldValues>({});
  const [errorText, setErrorText] = useState("");
  const [busy, setBusy] = useState(false);
  const [convertLead, setConvertLead] = useState<CrmLead | null>(null);
  const [dealTitle, setDealTitle] = useState("");
  const [dealValue, setDealValue] = useState("");
  const [closeDate, setCloseDate] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssigneeId, setBulkAssigneeId] = useState("");
  const [bulkTeamId, setBulkTeamId] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get("record");
  const queryClient = useQueryClient();
  const query = useCrmLeads(activeOrganisation?.id, search, status, page);
  const customFields = useCrmCustomFields(activeOrganisation?.id, "lead");
  const crmRole = useCrmMembershipRole(activeOrganisation?.id, user?.id);
  const canManageStatuses = admin || ["crm_admin", "sales_manager"].includes(crmRole.data ?? "");
  const leadStatusesQuery = useQuery({
    queryKey: ["crm-lead-statuses", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_lead_statuses")
        .select("status_key,label,position,is_system,is_active")
        .eq("organisation_id", activeOrganisation.id)
        .order("position");
      if (error) throw error;
      return (data ?? []) as LeadStatusOption[];
    },
  });
  const canAssignTeam =
    admin || ["crm_admin", "sales_manager", "marketing_manager"].includes(crmRole.data ?? "");
  const teams = useQuery({
    queryKey: ["crm-teams", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_teams")
        .select("id,name")
        .eq("organisation_id", activeOrganisation.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const employees = useQuery({
    queryKey: ["crm-lead-assignees", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && canAssignTeam && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_memberships")
        .select("user_id,role")
        .eq("organisation_id", activeOrganisation.id)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as { user_id: string; role: string }[];
    },
  });
  const assignmentHistory = useQuery({
    queryKey: ["crm-lead-assignment-history", activeOrganisation?.id, editing?.id],
    enabled: Boolean(open && activeOrganisation?.id && editing?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation || !editing)
        throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_lead_assignment_history")
        .select("*")
        .eq("organisation_id", activeOrganisation.id)
        .eq("lead_id", editing.id)
        .order("changed_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as LeadAssignmentHistory[];
    },
  });
  const leadActivities = useQuery({
    queryKey: ["crm-lead-activities", activeOrganisation?.id, editing?.id],
    enabled: Boolean(open && activeOrganisation?.id && editing?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation || !editing)
        throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_activities")
        .select("id,activity_type,subject,body,starts_at,due_at,completed_at,created_at")
        .eq("organisation_id", activeOrganisation.id)
        .eq("lead_id", editing.id)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as LeadActivity[];
    },
  });
  const territories = useQuery({
    queryKey: ["crm-territories", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_territories")
        .select("id,name,team_id,priority")
        .eq("organisation_id", activeOrganisation.id)
        .eq("is_active", true)
        .order("priority", { ascending: false })
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string; team_id: string; priority: number }[];
    },
  });
  const canAttributeCampaign =
    admin || crmRole.data === "crm_admin" || crmRole.data === "marketing_manager";
  const campaigns = useQuery({
    queryKey: ["crm-campaign-options", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && canAttributeCampaign && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_campaigns")
        .select("id,name")
        .eq("organisation_id", activeOrganisation.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const rows = useMemo(() => query.data?.rows ?? [], [query.data?.rows]);
  const leadStatuses = leadStatusesQuery.data ?? [];
  const activeLeadStatuses = leadStatuses.filter((item) => item.is_active);
  const pageCount = useMemo(
    () => Math.max(1, Math.ceil((query.data?.count ?? 0) / 25)),
    [query.data?.count],
  );

  async function importCsv(file?: File) {
    setImportMessage("");
    if (!file || !supabase || !activeOrganisation || !user) return;
    try {
      if (file.size > 5_000_000) throw new Error("Choose a CSV smaller than 5 MB.");
      const records = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (records.length < 2) throw new Error("The CSV has no lead rows.");
      const headers = records[0].map((header) => header.trim().toLowerCase());
      if (!headers.includes("first_name") || !headers.includes("last_name"))
        throw new Error("CSV headers must include first_name and last_name.");
      if (new Set(headers).size !== headers.length || headers.some((header) => !header))
        throw new Error("CSV headers must be non-empty and unique.");
      if (records.length > 501) throw new Error("Import a maximum of 500 leads per file.");
      const allowedHeaders = new Set([
        "first_name",
        "last_name",
        "company",
        "job_title",
        "email",
        "phone",
        "alternate_phone",
        "website",
        "industry",
        "company_size",
        "country",
        "state",
        "city",
        "address",
        "source",
        "campaign",
        "campaign_id",
        "status",
        "rating",
        "score",
        "estimated_value",
        "currency",
        "expected_conversion_date",
        "tags",
        "notes",
        ...(customFields.data ?? [])
          .filter((field) => field.is_active)
          .map((field) => `custom__${field.field_key}`),
      ]);
      const unsupportedHeader = headers.find((header) => !allowedHeaders.has(header));
      if (unsupportedHeader) throw new Error(`Unsupported CSV column: ${unsupportedHeader}.`);
      const rows = records.slice(1).map((cells, index) => {
        if (cells.length > headers.length)
          throw new Error(`Row ${index + 2} has more values than the header.`);
        return Object.fromEntries(
          headers.map((header, column) => [header, (cells[column] ?? "").trim()]),
        );
      });
      const seenEmails = new Set<string>();
      const payload = rows.map((row) => {
        const email = (row.email ?? "").toLowerCase();
        if (email && seenEmails.has(email)) throw new Error(`Duplicate email in file: ${email}`);
        if (email) seenEmails.add(email);
        if (!row.first_name || !row.last_name)
          throw new Error("Every row needs first_name and last_name.");
        const value = row.estimated_value ? Number(row.estimated_value) : null;
        if (value !== null && (!Number.isFinite(value) || value < 0))
          throw new Error(`Invalid estimated_value for ${row.first_name} ${row.last_name}.`);
        const nextStatus: LeadStatus = row.status || "new";
        if (
          !activeLeadStatuses.some((item) => item.status_key === nextStatus) ||
          nextStatus === "converted"
        ) {
          throw new Error(
            `Invalid or inactive lead status "${nextStatus}" for ${row.first_name} ${row.last_name}.`,
          );
        }
        const customValues: CustomFieldValues = {};
        for (const field of customFields.data ?? []) {
          const csvValue = row[`custom__${field.field_key}`];
          if ((csvValue === undefined || csvValue === "") && field.is_required)
            throw new Error(
              `CSV needs a value in column custom__${field.field_key} (${field.label}).`,
            );
          if (csvValue === undefined || csvValue === "") continue;
          if (field.field_type === "number") {
            const number = Number(csvValue);
            if (!Number.isFinite(number))
              throw new Error(
                `Invalid ${field.label} value for ${row.first_name} ${row.last_name}.`,
              );
            customValues[field.field_key] = number;
          } else if (field.field_type === "boolean") {
            if (!["true", "false", "yes", "no"].includes(csvValue.toLowerCase()))
              throw new Error(`${field.label} must be true or false in the CSV.`);
            customValues[field.field_key] = ["true", "yes"].includes(csvValue.toLowerCase());
          } else {
            if (field.field_type === "select" && !field.options.includes(csvValue))
              throw new Error(`${field.label} must match one of its configured options.`);
            customValues[field.field_key] = csvValue;
          }
        }
        return {
          organisation_id: activeOrganisation.id,
          created_by: user.id,
          owner_id: user.id,
          first_name: row.first_name,
          last_name: row.last_name,
          company: row.company || null,
          job_title: row.job_title || null,
          email: email || null,
          phone: row.phone || null,
          alternate_phone: row.alternate_phone || null,
          website: row.website || null,
          industry: row.industry || null,
          company_size: row.company_size || null,
          country: row.country || null,
          state: row.state || null,
          city: row.city || null,
          address: row.address || null,
          source: row.source || "Other",
          campaign: row.campaign || null,
          campaign_id: row.campaign_id || null,
          status: nextStatus,
          rating: ["low", "medium", "high"].includes(row.rating) ? row.rating : "medium",
          score: Math.max(0, Math.min(100, Number(row.score) || 0)),
          estimated_value: value,
          currency: (row.currency || "INR").toUpperCase(),
          expected_conversion_date: row.expected_conversion_date || null,
          tags: row.tags
            ? row.tags
                .split("|")
                .map((tag) => tag.trim())
                .filter(Boolean)
            : [],
          notes: row.notes || "",
          custom_fields: customValues,
        };
      });
      const importedEmails = payload
        .map((lead) => lead.email)
        .filter((email): email is string => typeof email === "string");
      if (importedEmails.length) {
        const { data, error } = await supabase
          .from("crm_leads")
          .select("email")
          .eq("organisation_id", activeOrganisation.id)
          .in("email", importedEmails);
        if (error) throw error;
        const duplicates = [
          ...new Set((data ?? []).map((lead) => lead.email?.toLowerCase()).filter(Boolean)),
        ];
        if (duplicates.length)
          throw new Error(`Lead email already exists: ${duplicates.join(", ")}`);
      }
      const { error } = await supabase.from("crm_leads").insert(payload);
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ["crm-leads", activeOrganisation.id] });
      setImportMessage(`${payload.length} leads imported successfully.`);
    } catch (cause) {
      setImportMessage(cause instanceof Error ? cause.message : "The CSV could not be imported.");
    }
  }
  async function bulkUpdateStatus(nextStatus: LeadStatus) {
    if (!supabase || !activeOrganisation || !selectedIds.length) return;
    const { error } = await supabase
      .from("crm_leads")
      .update({ status: nextStatus })
      .eq("organisation_id", activeOrganisation.id)
      .in("id", selectedIds);
    if (error) setImportMessage(error.message);
    else {
      setImportMessage(`${selectedIds.length} selected leads updated.`);
      setSelectedIds([]);
      await queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
    }
  }

  async function bulkAssign(patch: { owner_id?: string | null; assigned_team_id?: string | null }) {
    if (!supabase || !activeOrganisation || !selectedIds.length) return;
    const { error } = await supabase
      .from("crm_leads")
      .update(patch)
      .eq("organisation_id", activeOrganisation.id)
      .in("id", selectedIds);
    if (error) setImportMessage(error.message);
    else {
      setImportMessage(selectedIds.length + " selected leads assigned.");
      setSelectedIds([]);
      setBulkAssigneeId("");
      setBulkTeamId("");
      await queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
    }
  }

  async function addLeadStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !user || !canManageStatuses) return;
    setStatusManagerError("");
    const label = newStatusLabel.trim();
    const statusKey = label
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);
    if (!statusKey) {
      setStatusManagerError("Use a status name with at least one English letter or number.");
      return;
    }
    const position = Math.max(-1, ...leadStatuses.map((item) => item.position)) + 1;
    if (position > 999) {
      setStatusManagerError("This organisation has reached the maximum number of lead statuses.");
      return;
    }
    const { error } = await supabase.from("crm_lead_statuses").insert({
      organisation_id: activeOrganisation.id,
      status_key: statusKey,
      label,
      position,
      created_by: user.id,
    });
    if (error) setStatusManagerError(error.message);
    else {
      setNewStatusLabel("");
      await queryClient.invalidateQueries({
        queryKey: ["crm-lead-statuses", activeOrganisation.id],
      });
    }
  }

  async function toggleLeadStatus(item: LeadStatusOption) {
    if (!supabase || !activeOrganisation || !canManageStatuses || item.is_system) return;
    setStatusManagerError("");
    const { error } = await supabase
      .from("crm_lead_statuses")
      .update({ is_active: !item.is_active })
      .eq("organisation_id", activeOrganisation.id)
      .eq("status_key", item.status_key);
    if (error) setStatusManagerError(error.message);
    else
      await queryClient.invalidateQueries({
        queryKey: ["crm-lead-statuses", activeOrganisation.id],
      });
  }

  function beginCreate() {
    setEditing(null);
    setForm(blankLead);
    setCustomValues({});
    setErrorText("");
    setOpen(true);
  }
  const beginEdit = useCallback((lead: CrmLead) => {
    setEditing(lead);
    setCustomValues(lead.custom_fields ?? {});
    setForm({
      first_name: lead.first_name,
      last_name: lead.last_name,
      company: lead.company ?? "",
      job_title: lead.job_title ?? "",
      industry: lead.industry ?? "",
      company_size: lead.company_size ?? "",
      country: lead.country ?? "",
      state: lead.state ?? "",
      city: lead.city ?? "",
      email: lead.email ?? "",
      phone: lead.phone ?? "",
      source: lead.source,
      campaign_id: lead.campaign_id ?? "",
      assigned_team_id: lead.assigned_team_id ?? "",
      territory_id: lead.territory_id ?? "",
      status: lead.status,
      rating: lead.rating,
      estimated_value: lead.estimated_value === null ? "" : String(lead.estimated_value),
      expected_conversion_date: lead.expected_conversion_date ?? "",
      notes: lead.notes,
    });
    setErrorText("");
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!recordParam || !supabase || !activeOrganisation?.id) return;
    let active = true;
    const match = rows.find((item) => item.id === recordParam);
    const openRecord = (lead: CrmLead) => {
      if (!active) return;
      beginEdit(lead);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("record");
          return next;
        },
        { replace: true },
      );
    };
    if (match) {
      openRecord(match);
      return () => {
        active = false;
      };
    }
    void supabase
      .from("crm_leads")
      .select("*")
      .eq("organisation_id", activeOrganisation.id)
      .eq("id", recordParam)
      .maybeSingle()
      .then(({ data }) => {
        if (data) openRecord(data as unknown as CrmLead);
      });
    return () => {
      active = false;
    };
  }, [recordParam, rows, activeOrganisation?.id, beginEdit, setSearchParams]);
  async function saveLead(event: FormEvent) {
    event.preventDefault();
    setErrorText("");
    if (!supabase || !activeOrganisation || !user) {
      setErrorText("Connect ORBIT to Supabase to save CRM records.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        organisation_id: activeOrganisation.id,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        company: form.company.trim() || null,
        job_title: form.job_title.trim() || null,
        industry: form.industry.trim() || null,
        company_size: form.company_size.trim() || null,
        country: form.country.trim() || null,
        state: form.state.trim() || null,
        city: form.city.trim() || null,
        email: form.email.trim().toLowerCase() || null,
        phone: form.phone.trim() || null,
        source: form.source.trim() || "Other",
        campaign_id: form.campaign_id || null,
        assigned_team_id: form.assigned_team_id || null,
        territory_id: form.territory_id || null,
        status: form.status,
        rating: form.rating,
        estimated_value: form.estimated_value ? Number(form.estimated_value) : null,
        expected_conversion_date: form.expected_conversion_date || null,
        notes: form.notes.trim(),
        custom_fields: normalizeCustomFieldValues(
          customFields.data ?? [],
          customValues,
          editing?.custom_fields ?? {},
        ),
      };
      const result = editing
        ? await supabase
            .from("crm_leads")
            .update(payload)
            .eq("id", editing.id)
            .eq("organisation_id", activeOrganisation.id)
        : await supabase
            .from("crm_leads")
            .insert({ ...payload, created_by: user.id, owner_id: user.id });
      if (result.error) throw result.error;
      await queryClient.invalidateQueries({ queryKey: ["crm-leads", activeOrganisation.id] });
      setOpen(false);
    } catch (cause) {
      setErrorText(cause instanceof Error ? cause.message : "The lead could not be saved.");
    } finally {
      setBusy(false);
    }
  }
  async function updateStatus(lead: CrmLead, nextStatus: LeadStatus) {
    if (!supabase || !activeOrganisation) return;
    const { error } = await supabase
      .from("crm_leads")
      .update({ status: nextStatus })
      .eq("id", lead.id)
      .eq("organisation_id", activeOrganisation.id);
    if (error) setErrorText(error.message);
    else await queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
  }
  async function deleteLead(lead: CrmLead) {
    if (
      !supabase ||
      !activeOrganisation ||
      !window.confirm(`Delete lead ${lead.first_name} ${lead.last_name}?`)
    )
      return;
    const { error } = await supabase
      .from("crm_leads")
      .delete()
      .eq("id", lead.id)
      .eq("organisation_id", activeOrganisation.id);
    if (error) setErrorText(error.message);
    else await queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
  }
  async function convert(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !convertLead) return;
    setErrorText("");
    setBusy(true);
    const { error } = await supabase.rpc("crm_convert_lead", {
      target_lead_id: convertLead.id,
      account_name: convertLead.company ?? "",
      opportunity_title: dealTitle.trim(),
      opportunity_amount: Number(dealValue || 0),
      opportunity_currency: convertLead.currency,
      opportunity_close_date: closeDate || null,
    });
    if (error) setErrorText(error.message);
    else {
      setConvertLead(null);
      await queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
      await queryClient.invalidateQueries({ queryKey: ["crm-opportunities"] });
      await queryClient.invalidateQueries({ queryKey: ["crm_accounts"] });
      await queryClient.invalidateQueries({ queryKey: ["crm-account-options"] });
      await queryClient.invalidateQueries({ queryKey: ["crm_contacts"] });
    }
    setBusy(false);
  }

  if (
    query.isLoading ||
    customFields.isLoading ||
    teams.isLoading ||
    territories.isLoading ||
    leadStatusesQuery.isLoading ||
    (canAssignTeam && employees.isLoading)
  )
    return <LoadingState label="Loading CRM leads" />;
  if (customFields.error)
    return (
      <ErrorState
        title="Custom fields could not be loaded"
        message={customFields.error.message}
        onRetry={() => void customFields.refetch()}
      />
    );
  if (teams.error)
    return (
      <ErrorState
        title="CRM teams could not be loaded"
        message={teams.error.message}
        onRetry={() => void teams.refetch()}
      />
    );
  if (territories.error)
    return (
      <ErrorState
        title="Sales territories could not be loaded"
        message={territories.error.message}
        onRetry={() => void territories.refetch()}
      />
    );
  if (leadStatusesQuery.error)
    return (
      <ErrorState
        title="Lead statuses could not be loaded"
        message={leadStatusesQuery.error.message}
        onRetry={() => void leadStatusesQuery.refetch()}
      />
    );
  if (employees.error && canAssignTeam)
    return (
      <ErrorState
        title="Lead assignees could not be loaded"
        message={employees.error.message}
        onRetry={() => void employees.refetch()}
      />
    );
  if (query.error)
    return (
      <ErrorState
        title="Leads could not be loaded"
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    );
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">Leads</h1>
          <p className="mt-2 text-sm text-slate-600">
            Find, qualify and convert potential customers.
          </p>
        </div>
        <div className="flex gap-2">
          {canManageStatuses && (
            <Button
              variant="outline"
              onClick={() => {
                setStatusManagerError("");
                setStatusManagerOpen(true);
              }}
            >
              Manage statuses
            </Button>
          )}
          <label
            htmlFor="leads-csv-import"
            className="inline-flex min-h-10 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Import CSV
          </label>
          <input
            id="leads-csv-import"
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => {
              void importCsv(event.target.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
          <Button variant="outline" onClick={() => exportCsv(rows)}>
            <Download className="size-4" aria-hidden /> Export page
          </Button>
          <Button onClick={beginCreate}>
            <Plus className="size-4" aria-hidden /> New lead
          </Button>
        </div>
      </div>
      {errorText && !open && !convertLead && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      {importMessage && (
        <p role="status" className="mb-4 rounded-lg bg-slate-100 p-3 text-sm text-slate-700">
          {importMessage}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#eff0f5] p-5">
          <div>
            <h2 className="font-semibold">Lead pipeline</h2>
            <p className="mt-1 text-sm text-slate-500">
              {query.data?.count ?? 0} records · 25 per page
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search leads</span>
              <Search
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                className={`${inputClass} pl-9 sm:w-64`}
                placeholder="Search name, company, email"
                value={search}
                onChange={(e) => {
                  setPage(0);
                  setSearch(e.target.value);
                }}
              />
            </label>
            <label>
              <span className="sr-only">Filter leads by status</span>
              <select
                className={inputClass}
                value={status}
                onChange={(e) => {
                  setPage(0);
                  setStatus(e.target.value);
                }}
              >
                <option value="all">All statuses</option>
                {leadStatuses.map((item) => (
                  <option key={item.status_key} value={item.status_key}>
                    {item.label}
                    {!item.is_active ? " (inactive)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-violet-100 bg-violet-50 px-5 py-3">
            <span className="text-sm font-medium text-violet-900">
              {selectedIds.length} selected
            </span>
            <label className="sr-only" htmlFor="bulk-lead-status">
              Update selected lead status
            </label>
            <select
              id="bulk-lead-status"
              className="h-9 rounded-md border border-violet-200 bg-white px-2 text-sm"
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) void bulkUpdateStatus(event.target.value as LeadStatus);
                event.currentTarget.value = "";
              }}
            >
              <option value="">Set status…</option>
              {activeLeadStatuses
                .filter((item) => item.status_key !== "converted")
                .map((item) => (
                  <option value={item.status_key} key={item.status_key}>
                    {item.label}
                  </option>
                ))}
            </select>
            {canAssignTeam && (
              <>
                <label className="sr-only" htmlFor="bulk-lead-assignee">
                  Assign selected leads to an employee
                </label>
                <select
                  id="bulk-lead-assignee"
                  className="h-9 max-w-56 rounded-md border border-violet-200 bg-white px-2 text-sm"
                  value={bulkAssigneeId}
                  onChange={(event) => setBulkAssigneeId(event.target.value)}
                >
                  <option value="">Choose employee</option>
                  <option value="__unassigned">Unassign employee</option>
                  {(employees.data ?? []).map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.user_id.slice(0, 8)} · {member.role}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!bulkAssigneeId}
                  onClick={() =>
                    void bulkAssign({
                      owner_id: bulkAssigneeId === "__unassigned" ? null : bulkAssigneeId,
                    })
                  }
                >
                  Assign employee
                </Button>
                <label className="sr-only" htmlFor="bulk-lead-team">
                  Assign selected leads to a team
                </label>
                <select
                  id="bulk-lead-team"
                  className="h-9 max-w-56 rounded-md border border-violet-200 bg-white px-2 text-sm"
                  value={bulkTeamId}
                  onChange={(event) => setBulkTeamId(event.target.value)}
                >
                  <option value="">Choose team</option>
                  <option value="__unassigned">Unassign team</option>
                  {(teams.data ?? []).map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!bulkTeamId}
                  onClick={() =>
                    void bulkAssign({
                      assigned_team_id: bulkTeamId === "__unassigned" ? null : bulkTeamId,
                    })
                  }
                >
                  Assign team
                </Button>
              </>
            )}
            <button className="text-sm text-slate-600 underline" onClick={() => setSelectedIds([])}>
              Clear selection
            </button>
          </div>
        )}
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      aria-label="Select all visible leads"
                      type="checkbox"
                      checked={
                        rows.length > 0 && rows.every((lead) => selectedIds.includes(lead.id))
                      }
                      onChange={(event) =>
                        setSelectedIds(
                          event.target.checked
                            ? Array.from(new Set([...selectedIds, ...rows.map((lead) => lead.id)]))
                            : selectedIds.filter((id) => !rows.some((lead) => lead.id === id)),
                        )
                      }
                    />
                  </th>
                  {["Lead", "Company", "Source", "Team", "Value", "Status", "Added", "Actions"].map(
                    (heading) => (
                      <th key={heading} className="px-4 py-3 font-medium">
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((lead) => (
                  <tr key={lead.id} className="border-t border-[#eff0f5] hover:bg-[#fcfbff]">
                    <td className="px-4 py-3.5">
                      <input
                        aria-label={`Select ${lead.first_name} ${lead.last_name}`}
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        onChange={(event) =>
                          setSelectedIds((current) =>
                            event.target.checked
                              ? [...current, lead.id]
                              : current.filter((id) => id !== lead.id),
                          )
                        }
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium">
                        {lead.first_name} {lead.last_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {lead.email ?? lead.phone ?? "No contact details"}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      {lead.company ?? "—"}
                      {lead.job_title && <p className="text-xs text-slate-500">{lead.job_title}</p>}
                    </td>
                    <td className="px-4 py-3.5">{lead.source}</td>
                    <td className="px-4 py-3.5">
                      {teams.data?.find((team) => team.id === lead.assigned_team_id)?.name ?? "—"}
                      {lead.territory_id && (
                        <p className="text-xs text-slate-500">
                          {
                            territories.data?.find(
                              (territory) => territory.id === lead.territory_id,
                            )?.name
                          }
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {lead.estimated_value === null
                        ? "—"
                        : new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: lead.currency,
                            maximumFractionDigits: 0,
                          }).format(lead.estimated_value)}
                    </td>
                    <td className="px-4 py-3.5">
                      <select
                        aria-label={`Status for ${lead.first_name} ${lead.last_name}`}
                        className="rounded-full border-0 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800"
                        value={lead.status}
                        onChange={(e) => void updateStatus(lead, e.target.value as LeadStatus)}
                      >
                        {leadStatuses
                          .filter((item) => item.is_active || item.status_key === lead.status)
                          .map((item) => (
                            <option key={item.status_key} value={item.status_key}>
                              {item.label}
                              {!item.is_active ? " (inactive)" : ""}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="px-4 py-3.5 text-slate-500">
                      {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(
                        new Date(lead.created_at),
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1">
                        <button
                          className="rounded-md px-2 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50"
                          onClick={() => beginEdit(lead)}
                        >
                          Edit
                        </button>
                        {lead.status !== "converted" && lead.status !== "disqualified" && (
                          <button
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            onClick={() => {
                              setConvertLead(lead);
                              setDealTitle(
                                `${lead.company || `${lead.first_name} ${lead.last_name}`} opportunity`,
                              );
                              setDealValue(String(lead.estimated_value ?? ""));
                              setErrorText("");
                            }}
                          >
                            <UserRoundCheck className="size-3.5" />
                            Convert
                          </button>
                        )}
                        {admin && (
                          <button
                            className="rounded-md px-2 py-1.5 text-xs text-red-700 hover:bg-red-50"
                            onClick={() => void deleteLead(lead)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <ContactRoundIcon />
            <p className="font-medium">No leads found</p>
            <p className="mt-1 text-sm text-slate-500">
              Create a lead or adjust the search and filters.
            </p>
            <Button className="mt-4" onClick={beginCreate}>
              <Plus className="size-4" /> Create lead
            </Button>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-[#eff0f5] px-5 py-3 text-sm">
          <span className="text-slate-500">
            Page {page + 1} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </section>
      <ModalDialog
        open={statusManagerOpen}
        onClose={() => setStatusManagerOpen(false)}
        labelledBy="lead-status-manager-title"
        className="max-w-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="lead-status-manager-title" className="text-xl font-semibold">
              Lead statuses
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Add organisation-specific statuses. System lifecycle statuses stay protected.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => setStatusManagerOpen(false)}>
            Close
          </Button>
        </div>
        <form onSubmit={(event) => void addLeadStatus(event)} className="mt-5 flex gap-2">
          <input
            required
            minLength={2}
            maxLength={60}
            className={inputClass}
            placeholder="e.g. Nurturing"
            value={newStatusLabel}
            onChange={(event) => setNewStatusLabel(event.target.value)}
          />
          <Button type="submit">Add status</Button>
        </form>
        {statusManagerError && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {statusManagerError}
          </p>
        )}
        <ul className="mt-4 divide-y divide-slate-100">
          {leadStatuses.map((item) => (
            <li key={item.status_key} className="flex items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">
                  {item.label}
                  {item.is_system && (
                    <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs text-violet-800">
                      System
                    </span>
                  )}
                  {!item.is_active && <span className="ml-2 text-xs text-slate-500">Inactive</span>}
                </p>
                <p className="mt-1 text-xs text-slate-500">{item.status_key}</p>
              </div>
              {!item.is_system && (
                <Button type="button" variant="outline" onClick={() => void toggleLeadStatus(item)}>
                  {item.is_active ? "Deactivate" : "Reactivate"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </ModalDialog>
      <ModalDialog open={open} onClose={() => setOpen(false)} labelledBy="lead-form-dialog-title">
        <form onSubmit={(e) => void saveLead(e)}>
          <h2 id="lead-form-dialog-title" className="text-xl font-semibold">
            {editing ? "Edit lead" : "Create lead"}
          </h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">Saved in {activeOrganisation?.name}.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["first_name", "First name"],
                ["last_name", "Last name"],
                ["company", "Company"],
                ["job_title", "Job title"],
                ["industry", "Industry"],
                ["company_size", "Company size"],
                ["country", "Country"],
                ["state", "State or region"],
                ["city", "City"],
                ["email", "Email"],
                ["phone", "Phone"],
                ["source", "Lead source"],
                ["estimated_value", "Estimated value"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1.5 text-sm font-medium">
                {label}
                <input
                  required={key === "first_name" || key === "last_name"}
                  type={key === "email" ? "email" : key === "estimated_value" ? "number" : "text"}
                  min={key === "estimated_value" ? "0" : undefined}
                  step={key === "estimated_value" ? "0.01" : undefined}
                  className={inputClass}
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                />
              </label>
            ))}
            {canAttributeCampaign && (
              <label className="space-y-1.5 text-sm font-medium">
                Campaign attribution
                <select
                  className={inputClass}
                  value={form.campaign_id}
                  onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}
                >
                  <option value="">No campaign</option>
                  {campaigns.data?.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>
                      {campaign.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="space-y-1.5 text-sm font-medium">
              Sales territory
              <select
                className={inputClass}
                disabled={!canAssignTeam}
                value={form.territory_id}
                onChange={(e) => {
                  const territory = territories.data?.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    territory_id: e.target.value,
                    assigned_team_id: territory?.team_id ?? form.assigned_team_id,
                  });
                }}
              >
                <option value="">Use automatic routing</option>
                {territories.data?.map((territory) => (
                  <option key={territory.id} value={territory.id}>
                    {territory.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Assigned team
              <select
                className={inputClass}
                disabled={!canAssignTeam || Boolean(form.territory_id)}
                value={form.assigned_team_id}
                onChange={(e) => setForm({ ...form, assigned_team_id: e.target.value })}
              >
                <option value="">No team</option>
                {teams.data?.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Status
              <select
                className={inputClass}
                disabled={form.status === "converted"}
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as LeadStatus })}
              >
                {leadStatuses
                  .filter((item) => item.is_active || item.status_key === form.status)
                  .map((item) => (
                    <option key={item.status_key} value={item.status_key}>
                      {item.label}
                      {!item.is_active ? " (inactive)" : ""}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Rating
              <select
                className={inputClass}
                value={form.rating}
                onChange={(e) => setForm({ ...form, rating: e.target.value as LeadForm["rating"] })}
              >
                <option>low</option>
                <option>medium</option>
                <option>high</option>
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Expected conversion date
              <input
                type="date"
                className={inputClass}
                value={form.expected_conversion_date}
                onChange={(e) => setForm({ ...form, expected_conversion_date: e.target.value })}
              />
            </label>
            <CustomFieldsEditor
              fields={customFields.data ?? []}
              values={customValues}
              onChange={setCustomValues}
            />
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Notes
              <textarea
                className="min-h-24 w-full rounded-lg border border-[#e1e4ec] p-3 text-sm"
                maxLength={10000}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>
          </div>
          {editing && (
            <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="font-semibold">Activity timeline</h3>
              <p className="mt-1 text-xs text-slate-500">
                Recent calls, meetings, tasks and notes linked to this lead.
              </p>
              {leadActivities.isLoading ? (
                <p className="mt-3 text-sm text-slate-500">Loading activities…</p>
              ) : leadActivities.error ? (
                <p role="alert" className="mt-3 text-sm text-rose-700">
                  Could not load activities: {leadActivities.error.message}{" "}
                  <button
                    type="button"
                    className="ml-2 underline"
                    onClick={() => void leadActivities.refetch()}
                  >
                    Retry
                  </button>
                </p>
              ) : leadActivities.data?.length ? (
                <ol className="mt-3 divide-y divide-slate-100">
                  {leadActivities.data.map((activity) => (
                    <li key={activity.id} className="py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          {activity.subject}
                          <span className="ml-2 text-xs font-normal capitalize text-violet-700">
                            {activity.activity_type.replaceAll("_", " ")}
                          </span>
                        </span>
                        <time className="text-xs text-slate-500">
                          {new Intl.DateTimeFormat("en-IN", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(
                            new Date(activity.starts_at ?? activity.due_at ?? activity.created_at),
                          )}
                        </time>
                      </div>
                      {activity.body && (
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                          {activity.body}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-400">
                        {activity.completed_at ? "Completed" : "Open"}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-slate-500">No activities recorded for this lead.</p>
              )}
            </section>
          )}
          {editing && (
            <section className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="font-semibold">Assignment history</h3>
              <p className="mt-1 text-xs text-slate-500">
                Recent employee and team changes on this lead.
              </p>
              {assignmentHistory.isLoading ? (
                <p className="mt-3 text-sm text-slate-500">Loading assignment history…</p>
              ) : assignmentHistory.error ? (
                <p role="alert" className="mt-3 text-sm text-rose-700">
                  Could not load history: {assignmentHistory.error.message}
                </p>
              ) : assignmentHistory.data?.length ? (
                <ol className="mt-3 divide-y divide-slate-200">
                  {assignmentHistory.data.map((item) => {
                    const labelFor = (id: string | null) =>
                      !id
                        ? "Unassigned"
                        : item.assignment_type === "team"
                          ? (teams.data?.find((team) => team.id === id)?.name ?? id.slice(0, 8))
                          : (employees.data
                              ?.find((employee) => employee.user_id === id)
                              ?.user_id.slice(0, 8) ?? id.slice(0, 8));
                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                      >
                        <span>
                          <span className="font-medium capitalize">{item.assignment_type}</span>:{" "}
                          {labelFor(item.previous_assignee_id)}{" "}
                          <span aria-label="changed to">→</span> {labelFor(item.new_assignee_id)}
                        </span>
                        <time className="text-xs text-slate-500">
                          {new Intl.DateTimeFormat("en-IN", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(item.changed_at))}
                        </time>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-slate-500">No assignment changes recorded.</p>
              )}
            </section>
          )}
          {editing && activeOrganisation && (
            <RecordAttachments
              organisationId={activeOrganisation.id}
              recordType="lead"
              recordId={editing.id}
            />
          )}
          {errorText && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy}>
              {busy ? "Saving…" : editing ? "Save changes" : "Create lead"}
            </Button>
          </div>
        </form>
      </ModalDialog>
      <ModalDialog
        open={Boolean(convertLead)}
        onClose={() => setConvertLead(null)}
        labelledBy="convert-lead-dialog-title"
        className="max-w-lg"
      >
        <form onSubmit={(e) => void convert(e)}>
          <h2 id="convert-lead-dialog-title" className="text-xl font-semibold">
            Convert lead
          </h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">
            Creates a contact, optional company account and a new sales opportunity. This cannot be
            undone.
          </p>
          <label className="mb-4 block space-y-1.5 text-sm font-medium">
            Opportunity title
            <input
              required
              minLength={2}
              className={inputClass}
              value={dealTitle}
              onChange={(e) => setDealTitle(e.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              Amount
              <input
                type="number"
                min="0"
                step="0.01"
                className={inputClass}
                value={dealValue}
                onChange={(e) => setDealValue(e.target.value)}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Expected close
              <input
                type="date"
                className={inputClass}
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConvertLead(null)}>
              Cancel
            </Button>
            <Button disabled={busy}>{busy ? "Converting…" : "Convert lead"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

function ContactRoundIcon() {
  return (
    <div className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-violet-50 text-violet-700">
      <UserRoundCheck className="size-6" aria-hidden />
    </div>
  );
}
