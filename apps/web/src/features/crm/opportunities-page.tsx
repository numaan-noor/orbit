import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Handshake, Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import {
  useCrmMembershipRole,
  useCrmOpportunities,
  useCrmOrganisationPreferences,
  useCrmPipelines,
  useCrmTable,
  type CrmOpportunity,
} from "@/features/crm/crm-queries";
import { supabase } from "@/lib/supabase";
import { RecordAttachments } from "@/features/crm/record-attachments";
import {
  CustomFieldsEditor,
  normalizeCustomFieldValues,
  useCrmCustomFields,
  type CustomFieldValues,
} from "@/features/crm/custom-fields";

type AccountOption = {
  id: string;
  name: string;
  territory_id?: string | null;
  assigned_team_id?: string | null;
};
type ContactOption = {
  id: string;
  first_name: string;
  last_name: string;
  account_id: string | null;
  territory_id?: string | null;
  assigned_team_id?: string | null;
};
type OpportunityForm = {
  title: string;
  description: string;
  amount: string;
  currency: string;
  expected_close_date: string;
  stage_id: string;
  account_id: string;
  contact_id: string;
  source: string;
  competitor: string;
  next_action: string;
  loss_reason: string;
  assigned_team_id: string;
  territory_id: string;
};
type StageDraft = {
  id?: string;
  name: string;
  probability: number;
  outcome: "open" | "won" | "lost";
  required_fields: string[];
};
type LossReason = { id: string; label: string; is_active: boolean };
const stageRequiredFields = [
  ["expected_close_date", "Expected close date"],
  ["account_id", "Account"],
  ["contact_id", "Contact"],
  ["source", "Lead source"],
  ["description", "Description"],
  ["assigned_team_id", "Assigned team"],
  ["territory_id", "Sales territory"],
  ["owner_id", "Opportunity owner"],
] as const;
type ProductOption = {
  id: string;
  name: string;
  sku: string | null;
  unit_price: number;
  currency: string;
  tax_rate: number;
  discount_eligible: boolean;
};
type DealLine = {
  product_id: string;
  sku: string | null;
  name: string;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  discount_percent: string | number;
  tax_rate: string | number;
  line_total: number;
};
type DealLineDraft = {
  product_id: string;
  quantity: string;
  unit_price: string;
  discount_percent: string;
  tax_rate: string;
};
const emptyForm: OpportunityForm = {
  title: "",
  description: "",
  amount: "",
  currency: "INR",
  expected_close_date: "",
  stage_id: "",
  account_id: "",
  contact_id: "",
  source: "",
  competitor: "",
  next_action: "",
  loss_reason: "",
  assigned_team_id: "",
  territory_id: "",
};
const fieldClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

export default function OpportunitiesPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const pipelines = useCrmPipelines(activeOrganisation?.id);
  const [selectedPipeline, setSelectedPipeline] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get("record");
  const pipeline =
    pipelines.data?.find((item) => item.id === selectedPipeline) ??
    pipelines.data?.find((item) => item.is_default) ??
    pipelines.data?.[0];
  const opportunities = useCrmOpportunities(activeOrganisation?.id, pipeline?.id);
  const accounts = useCrmTable<AccountOption>("crm_accounts", activeOrganisation?.id);
  const contacts = useCrmTable<ContactOption>("crm_contacts", activeOrganisation?.id);
  const customFields = useCrmCustomFields(activeOrganisation?.id, "opportunity");
  const membershipRole = useCrmMembershipRole(activeOrganisation?.id, user?.id);
  const preferences = useCrmOrganisationPreferences(activeOrganisation?.id);
  const canAssignTeam =
    membershipRole.data === "crm_admin" ||
    membershipRole.data === "sales_manager" ||
    membershipRole.data === "marketing_manager" ||
    memberships.some(
      (item) =>
        item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
    );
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
  const canViewProducts =
    membershipRole.data === "crm_admin" ||
    membershipRole.data === "sales_manager" ||
    membershipRole.data === "sales_representative" ||
    membershipRole.data === "read_only" ||
    memberships.some(
      (item) =>
        item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
    );
  const canEditOpportunities =
    membershipRole.data === "crm_admin" ||
    membershipRole.data === "sales_manager" ||
    membershipRole.data === "sales_representative" ||
    memberships.some(
      (item) =>
        item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
    );
  const products = useQuery({
    queryKey: ["crm-products", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && canViewProducts && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_products")
        .select("id,name,sku,unit_price,currency,tax_rate,discount_eligible")
        .eq("organisation_id", activeOrganisation.id)
        .eq("status", "active")
        .order("name")
        .limit(500);
      if (error) throw error;
      return (data ?? []) as ProductOption[];
    },
  });
  const queryClient = useQueryClient();
  const [errorText, setErrorText] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<OpportunityForm>(emptyForm);
  const [customValues, setCustomValues] = useState<CustomFieldValues>({});
  const [managerOpen, setManagerOpen] = useState(false);
  const [pipelineName, setPipelineName] = useState("");
  const [stageDrafts, setStageDrafts] = useState<StageDraft[]>([]);
  const [newPipelineName, setNewPipelineName] = useState("");
  const [managerError, setManagerError] = useState("");
  const [managerSaving, setManagerSaving] = useState(false);
  const [detailOpportunity, setDetailOpportunity] = useState<CrmOpportunity | null>(null);
  const [detailNotes, setDetailNotes] = useState({
    competitor: "",
    next_action: "",
    loss_reason: "",
  });
  const [detailSaving, setDetailSaving] = useState(false);
  const [lineDrafts, setLineDrafts] = useState<DealLineDraft[]>([]);
  const [lineSaving, setLineSaving] = useState(false);
  const canManagePipeline =
    membershipRole.data === "crm_admin" ||
    membershipRole.data === "sales_manager" ||
    memberships.some(
      (item) =>
        item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
    );
  const lossReasons = useQuery({
    queryKey: ["crm-loss-reasons", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_loss_reasons")
        .select("id,label,is_active")
        .eq("organisation_id", activeOrganisation.id)
        .order("label");
      if (error) throw error;
      return (data ?? []) as LossReason[];
    },
  });
  const [lossReasonDraft, setLossReasonDraft] = useState("");
  async function createLossReason(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !user) return;
    setManagerError("");
    setManagerSaving(true);
    const { error } = await supabase.from("crm_loss_reasons").insert({
      organisation_id: activeOrganisation.id,
      label: lossReasonDraft.trim(),
      created_by: user.id,
    });
    if (error) setManagerError(error.message);
    else {
      setLossReasonDraft("");
      await queryClient.invalidateQueries({
        queryKey: ["crm-loss-reasons", activeOrganisation.id],
      });
    }
    setManagerSaving(false);
  }
  async function setLossReasonActive(reason: LossReason, is_active: boolean) {
    if (!supabase || !activeOrganisation) return;
    setManagerError("");
    const { error } = await supabase
      .from("crm_loss_reasons")
      .update({ is_active })
      .eq("organisation_id", activeOrganisation.id)
      .eq("id", reason.id);
    if (error) setManagerError(error.message);
    else
      await queryClient.invalidateQueries({
        queryKey: ["crm-loss-reasons", activeOrganisation.id],
      });
  }
  async function move(opportunityId: string, stageId: string) {
    if (!supabase || !activeOrganisation) return;
    const { error } = await supabase
      .from("crm_opportunities")
      .update({ stage_id: stageId })
      .eq("id", opportunityId)
      .eq("organisation_id", activeOrganisation.id);
    if (error) setErrorText(error.message);
    else {
      setErrorText("");
      await queryClient.invalidateQueries({ queryKey: ["crm-opportunities"] });
    }
  }
  function openCreate() {
    setErrorText("");
    setCustomValues({});
    setForm({
      ...emptyForm,
      currency: preferences.data?.default_currency ?? "INR",
      stage_id: pipeline?.crm_pipeline_stages[0]?.id ?? "",
    });
    setCreateOpen(true);
  }
  async function createOpportunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !user || !pipeline) {
      setErrorText("Select an available pipeline before creating an opportunity.");
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      setErrorText("Enter a valid deal amount of zero or more.");
      return;
    }
    const values: Record<string, string> = {
      title: form.title,
      amount: form.amount,
      currency: form.currency,
      expected_close_date: form.expected_close_date,
      account_id: form.account_id,
      contact_id: form.contact_id,
      source: form.source,
      competitor: form.competitor,
      next_action: form.next_action,
      loss_reason: form.loss_reason,
      description: form.description,
      assigned_team_id: form.assigned_team_id,
      territory_id: form.territory_id,
      owner_id: user.id,
    };
    const missingRequired = requiredFields.filter((field) => !values[field]?.trim());
    if (missingRequired.length) {
      setErrorText(
        `Complete the fields required by this stage: ${missingRequired.map((field) => stageRequiredFields.find(([key]) => key === field)?.[1] ?? field).join(", ")}.`,
      );
      return;
    }
    setSaving(true);
    setErrorText("");
    const { error } = await supabase.from("crm_opportunities").insert({
      organisation_id: activeOrganisation.id,
      pipeline_id: pipeline.id,
      stage_id: form.stage_id,
      title: form.title.trim(),
      description: form.description.trim(),
      amount,
      currency: form.currency.trim().toUpperCase(),
      expected_close_date: form.expected_close_date || null,
      account_id: form.account_id || null,
      contact_id: form.contact_id || null,
      source: form.source.trim() || null,
      competitor: form.competitor.trim() || null,
      next_action: form.next_action.trim() || null,
      loss_reason: form.loss_reason.trim() || null,
      owner_id: user.id,
      assigned_team_id: form.assigned_team_id || null,
      territory_id: form.territory_id || null,
      created_by: user.id,
      custom_fields: normalizeCustomFieldValues(customFields.data ?? [], customValues),
    });
    if (error) setErrorText(error.message);
    else {
      setCreateOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["crm-opportunities", activeOrganisation.id],
      });
    }
    setSaving(false);
  }
  function openPipelineManager() {
    setManagerError("");
    setNewPipelineName("");
    setPipelineName(pipeline?.name ?? "");
    setStageDrafts(
      (pipeline?.crm_pipeline_stages ?? []).map((stage) => ({
        id: stage.id,
        name: stage.name,
        probability: stage.probability,
        outcome: stage.is_won ? "won" : stage.is_lost ? "lost" : "open",
        required_fields: stage.required_fields ?? [],
      })),
    );
    setManagerOpen(true);
  }
  async function createPipeline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation) return;
    setManagerSaving(true);
    setManagerError("");
    const { data, error } = await supabase.rpc("create_crm_pipeline", {
      target_organisation_id: activeOrganisation.id,
      pipeline_name: newPipelineName.trim(),
    });
    if (error) setManagerError(error.message);
    else {
      await queryClient.invalidateQueries({ queryKey: ["crm-pipelines", activeOrganisation.id] });
      setSelectedPipeline(data as string);
      setNewPipelineName("");
      setManagerError("");
    }
    setManagerSaving(false);
  }
  async function savePipeline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !pipeline) return;
    if (stageDrafts.length < 2 || stageDrafts.length > 12) {
      setManagerError("Pipelines need 2 to 12 stages.");
      return;
    }
    if (
      stageDrafts.filter((stage) => stage.outcome === "won").length !== 1 ||
      stageDrafts.filter((stage) => stage.outcome === "lost").length !== 1
    ) {
      setManagerError("Choose exactly one won stage and one lost stage.");
      return;
    }
    setManagerSaving(true);
    setManagerError("");
    const { error } = await supabase.rpc("save_crm_pipeline_configuration", {
      target_organisation_id: activeOrganisation.id,
      target_pipeline_id: pipeline.id,
      pipeline_name: pipelineName.trim(),
      stage_config: stageDrafts.map((stage) => ({
        ...(stage.id ? { id: stage.id } : {}),
        name: stage.name.trim(),
        probability: Number(stage.probability),
        is_won: stage.outcome === "won",
        is_lost: stage.outcome === "lost",
        required_fields: stage.required_fields,
      })),
    });
    if (error) setManagerError(error.message);
    else {
      setManagerOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["crm-pipelines", activeOrganisation.id] });
    }
    setManagerSaving(false);
  }
  const dealLines = useQuery({
    queryKey: ["crm-opportunity-products", activeOrganisation?.id, detailOpportunity?.id],
    enabled: Boolean(activeOrganisation?.id && detailOpportunity?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation || !detailOpportunity)
        throw new Error("Select an opportunity first.");
      const { data, error } = await supabase
        .from("crm_opportunity_products")
        .select(
          "id,product_id,sku,name,description,quantity,unit_price,discount_percent,tax_rate,line_total",
        )
        .eq("organisation_id", activeOrganisation.id)
        .eq("opportunity_id", detailOpportunity.id)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as DealLine[];
    },
  });
  const stageHistory = useQuery({
    queryKey: ["crm-opportunity-stage-history", activeOrganisation?.id, detailOpportunity?.id],
    enabled: Boolean(activeOrganisation?.id && detailOpportunity?.id && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation || !detailOpportunity)
        throw new Error("Select an opportunity first.");
      const { data, error } = await supabase
        .from("crm_opportunity_stage_history")
        .select("id,from_stage_id,to_stage_id,changed_by,changed_at")
        .eq("organisation_id", activeOrganisation.id)
        .eq("opportunity_id", detailOpportunity.id)
        .order("changed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        from_stage_id: string | null;
        to_stage_id: string;
        changed_by: string | null;
        changed_at: string;
      }[];
    },
  });
  useEffect(() => {
    if (dealLines.data)
      setLineDrafts(
        dealLines.data.map((line) => ({
          product_id: line.product_id,
          quantity: String(line.quantity),
          unit_price: String(line.unit_price),
          discount_percent: String(line.discount_percent),
          tax_rate: String(line.tax_rate),
        })),
      );
  }, [detailOpportunity?.id, dealLines.data]);
  const openDetails = useCallback((deal: CrmOpportunity) => {
    setErrorText("");
    setDetailOpportunity(deal);
    setDetailNotes({
      competitor: deal.competitor ?? "",
      next_action: deal.next_action ?? "",
      loss_reason: deal.loss_reason ?? "",
    });
    setLineDrafts([]);
  }, []);

  useEffect(() => {
    if (!recordParam || !supabase || !activeOrganisation?.id) return;
    let active = true;
    const match = opportunities.data?.find((item) => item.id === recordParam);
    const openRecord = (deal: CrmOpportunity) => {
      if (!active) return;
      if (deal.pipeline_id) setSelectedPipeline(deal.pipeline_id);
      openDetails(deal);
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
      .from("crm_opportunities")
      .select("*,crm_accounts(name),crm_contacts(first_name,last_name)")
      .eq("organisation_id", activeOrganisation.id)
      .eq("id", recordParam)
      .maybeSingle()
      .then(({ data }) => {
        if (data) openRecord(data as unknown as CrmOpportunity);
      });
    return () => {
      active = false;
    };
  }, [recordParam, opportunities.data, activeOrganisation?.id, openDetails, setSearchParams]);
  async function saveDealNotes() {
    if (!supabase || !activeOrganisation || !detailOpportunity) return;
    const currentStage = pipelines.data
      ?.flatMap((item) => item.crm_pipeline_stages)
      .find((stage) => stage.id === detailOpportunity.stage_id);
    if (currentStage?.is_lost && !detailNotes.loss_reason.trim()) {
      setErrorText("Add a loss reason before saving a lost opportunity.");
      return;
    }
    setDetailSaving(true);
    setErrorText("");
    const { error } = await supabase
      .from("crm_opportunities")
      .update({
        competitor: detailNotes.competitor.trim() || null,
        next_action: detailNotes.next_action.trim() || null,
        loss_reason: detailNotes.loss_reason.trim() || null,
      })
      .eq("organisation_id", activeOrganisation.id)
      .eq("id", detailOpportunity.id);
    if (error) setErrorText(error.message);
    else {
      setDetailOpportunity({ ...detailOpportunity, ...detailNotes });
      await queryClient.invalidateQueries({
        queryKey: ["crm-opportunities", activeOrganisation.id],
      });
    }
    setDetailSaving(false);
  }
  async function saveDealProducts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !detailOpportunity) return;
    if (!lineDrafts.length && !dealLines.data?.length) {
      setErrorText("Add a product before replacing the manually entered deal amount.");
      return;
    }
    setLineSaving(true);
    setErrorText("");
    const { data, error } = await supabase.rpc("save_crm_opportunity_products", {
      target_organisation_id: activeOrganisation.id,
      target_opportunity_id: detailOpportunity.id,
      line_items: lineDrafts.map((line) => ({
        product_id: line.product_id,
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
        discount_percent: Number(line.discount_percent || 0),
        tax_rate: Number(line.tax_rate),
      })),
    });
    if (error) setErrorText(error.message);
    else {
      setDetailOpportunity({ ...detailOpportunity, amount: Number(data) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["crm-opportunities", activeOrganisation.id] }),
        queryClient.invalidateQueries({
          queryKey: ["crm-opportunity-products", activeOrganisation.id, detailOpportunity.id],
        }),
      ]);
      await opportunities.refetch();
    }
    setLineSaving(false);
  }
  if (
    pipelines.isLoading ||
    opportunities.isLoading ||
    accounts.isLoading ||
    contacts.isLoading ||
    membershipRole.isLoading ||
    customFields.isLoading ||
    lossReasons.isLoading ||
    teams.isLoading ||
    territories.isLoading
  )
    return <LoadingState label="Loading sales pipeline" />;
  if (
    pipelines.error ||
    opportunities.error ||
    accounts.error ||
    contacts.error ||
    membershipRole.error ||
    customFields.error ||
    lossReasons.error ||
    teams.error ||
    territories.error
  )
    return (
      <ErrorState
        title="Pipeline could not be loaded"
        message={
          (
            pipelines.error ??
            opportunities.error ??
            accounts.error ??
            contacts.error ??
            membershipRole.error ??
            customFields.error ??
            lossReasons.error ??
            teams.error ??
            territories.error
          )?.message
        }
        onRetry={() => {
          void pipelines.refetch();
          void opportunities.refetch();
          void accounts.refetch();
          void contacts.refetch();
          void membershipRole.refetch();
          void lossReasons.refetch();
          void teams.refetch();
        }}
      />
    );
  const stages = pipeline?.crm_pipeline_stages ?? [];
  const requiredFields = stages.find((stage) => stage.id === form.stage_id)?.required_fields ?? [];
  const rows = opportunities.data ?? [];
  const canSaveDealProducts =
    canViewProducts &&
    canEditOpportunities &&
    !products.error &&
    (lineDrafts.length > 0 || Boolean(dealLines.data?.length));
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  const previewTotal = lineDrafts.reduce((sum, line) => {
    const subtotal = Number(line.quantity || 0) * Number(line.unit_price || 0);
    return (
      sum +
      subtotal *
        (1 - Number(line.discount_percent || 0) / 100) *
        (1 + Number(line.tax_rate || 0) / 100)
    );
  }, 0);
  return (
    <div className="mx-auto max-w-[1500px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Sales opportunities</h1>
          <p className="mt-2 text-sm text-slate-600">
            Move a card between stages to record the deal progress.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canManagePipeline && (
            <Button variant="outline" onClick={openPipelineManager}>
              Manage pipelines
            </Button>
          )}
          <label className="text-sm font-medium">
            Pipeline
            <select
              aria-label="Select pipeline"
              className="ml-2 h-10 rounded-lg border border-slate-200 bg-white px-3"
              value={pipeline?.id ?? ""}
              onChange={(e) => setSelectedPipeline(e.target.value)}
            >
              {pipelines.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={openCreate}>
            <Plus className="size-4" /> New opportunity
          </Button>
        </div>
      </div>
      {errorText && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      {stages.length ? (
        <div className="flex min-h-[calc(100vh-240px)] gap-4 overflow-x-auto pb-4">
          {stages.map((stage) => {
            const deals = rows.filter((deal) => deal.stage_id === stage.id);
            const total = deals.reduce((sum, deal) => sum + Number(deal.amount), 0);
            const currency = deals[0]?.currency ?? "INR";
            return (
              <section
                key={stage.id}
                aria-label={`${stage.name} stage`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragId) {
                    void move(dragId, stage.id);
                    setDragId(null);
                  }
                }}
                className="flex w-[285px] min-w-[285px] flex-col rounded-xl bg-[#eef0f6] p-3"
              >
                <header className="mb-3 flex items-start justify-between gap-2 px-1">
                  <div>
                    <h2 className="text-sm font-semibold">{stage.name}</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {deals.length} deals · {stage.probability}%
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-600">
                    {money(total, currency)}
                  </span>
                </header>
                <div className="space-y-3">
                  {deals.map((deal) => (
                    <article
                      key={deal.id}
                      draggable
                      onDragStart={() => setDragId(deal.id)}
                      onDragEnd={() => setDragId(null)}
                      className={`cursor-grab rounded-lg border border-slate-200 bg-white p-4 shadow-sm active:cursor-grabbing ${dragId === deal.id ? "opacity-50" : ""}`}
                    >
                      <p className="font-medium text-slate-900">{deal.title}</p>
                      <p className="mt-1 text-lg font-semibold">
                        {money(Number(deal.amount), deal.currency)}
                      </p>
                      <p className="mt-2 text-xs text-slate-600">
                        {deal.crm_accounts?.name ?? "No account"}
                      </p>
                      <p className="text-xs text-slate-500">
                        {deal.crm_contacts
                          ? `${deal.crm_contacts.first_name} ${deal.crm_contacts.last_name}`
                          : "No contact"}
                      </p>
                      {(deal.assigned_team_id || deal.territory_id) && (
                        <p className="mt-2 text-xs font-medium text-violet-700">
                          {teams.data?.find((team) => team.id === deal.assigned_team_id)?.name ??
                            "Assigned team"}
                          {deal.territory_id &&
                            ` · ${territories.data?.find((territory) => territory.id === deal.territory_id)?.name ?? "Territory"}`}
                        </p>
                      )}
                      <button
                        type="button"
                        className="mt-3 rounded-md px-2 py-1 text-xs font-medium text-violet-700 hover:bg-violet-50"
                        onClick={() => openDetails(deal)}
                      >
                        Details & products
                      </button>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          {deal.expected_close_date
                            ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(
                                new Date(`${deal.expected_close_date}T00:00:00`),
                              )
                            : "No close date"}
                        </span>
                        <label>
                          <span className="sr-only">Move {deal.title} to stage</span>
                          <select
                            className="max-w-28 rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                            value={deal.stage_id}
                            onChange={(e) => void move(deal.id, e.target.value)}
                          >
                            {stages.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </article>
                  ))}
                </div>
                {!deals.length && (
                  <div className="rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
                    Drop an opportunity here
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Handshake className="mx-auto mb-3 size-8 text-violet-700" />
          <p className="font-medium">No pipeline stages configured</p>
          <p className="mt-1 text-sm text-slate-500">
            Ask an organisation administrator to create a pipeline.
          </p>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Showing the first 500 opportunities. Stage changes are saved to the database and recorded in
        deal history.
      </p>
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        labelledBy="new-opportunity-title"
      >
        <form onSubmit={(event) => void createOpportunity(event)}>
          <h2 id="new-opportunity-title" className="text-xl font-semibold">
            New opportunity
          </h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">
            Created in {pipeline?.name} for {activeOrganisation?.name}.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Deal title
              <input
                required
                minLength={2}
                maxLength={180}
                className={fieldClass}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Deal amount
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={fieldClass}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Currency
              <input
                required
                pattern="[A-Za-z]{3}"
                title="Enter a three-letter currency code, such as INR or USD."
                maxLength={3}
                className={fieldClass}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Pipeline stage
              <select
                required
                className={fieldClass}
                value={form.stage_id}
                onChange={(e) => setForm({ ...form, stage_id: e.target.value })}
              >
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name} · {stage.probability}%
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Expected close date
              <input
                type="date"
                required={requiredFields.includes("expected_close_date")}
                className={fieldClass}
                value={form.expected_close_date}
                onChange={(e) => setForm({ ...form, expected_close_date: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Sales territory
              <select
                required={requiredFields.includes("territory_id")}
                disabled={!canAssignTeam || Boolean(form.territory_id)}
                className={fieldClass}
                value={form.territory_id}
                onChange={(e) => {
                  const territory = territories.data?.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    territory_id: e.target.value,
                    assigned_team_id: territory?.team_id ?? "",
                  });
                }}
              >
                <option value="">Use linked account or automatic routing</option>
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
                required={requiredFields.includes("assigned_team_id")}
                disabled={!canAssignTeam}
                className={fieldClass}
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
              Account
              <select
                required={requiredFields.includes("account_id")}
                className={fieldClass}
                value={form.account_id}
                onChange={(e) => {
                  const account = accounts.data?.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    account_id: e.target.value,
                    territory_id: account?.territory_id ?? "",
                    assigned_team_id: account?.assigned_team_id ?? "",
                  });
                }}
              >
                <option value="">No account</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Contact
              <select
                required={requiredFields.includes("contact_id")}
                className={fieldClass}
                value={form.contact_id}
                onChange={(e) => {
                  const contact = contacts.data?.find((item) => item.id === e.target.value);
                  setForm({
                    ...form,
                    contact_id: e.target.value,
                    account_id: contact?.account_id ?? form.account_id,
                    territory_id: contact?.territory_id ?? form.territory_id,
                    assigned_team_id: contact?.assigned_team_id ?? form.assigned_team_id,
                  });
                }}
              >
                <option value="">No contact</option>
                {contacts.data?.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.first_name} {contact.last_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Lead source
              <input
                required={requiredFields.includes("source")}
                maxLength={100}
                className={fieldClass}
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Description
              <textarea
                required={requiredFields.includes("description")}
                maxLength={10000}
                className="min-h-24 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Competitor
              <input
                maxLength={180}
                className={fieldClass}
                value={form.competitor}
                onChange={(e) => setForm({ ...form, competitor: e.target.value })}
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Next action
              <input
                maxLength={500}
                className={fieldClass}
                value={form.next_action}
                onChange={(e) => setForm({ ...form, next_action: e.target.value })}
              />
            </label>
            {stages.find((stage) => stage.id === form.stage_id)?.is_lost && (
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                Loss reason
                <input
                  required
                  list="crm-loss-reason-suggestions"
                  maxLength={1000}
                  className={fieldClass}
                  value={form.loss_reason}
                  onChange={(e) => setForm({ ...form, loss_reason: e.target.value })}
                />
                <datalist id="crm-loss-reason-suggestions">
                  {lossReasons.data
                    ?.filter((reason) => reason.is_active)
                    .map((reason) => (
                      <option key={reason.id} value={reason.label} />
                    ))}
                </datalist>
              </label>
            )}
            <CustomFieldsEditor
              fields={customFields.data ?? []}
              values={customValues}
              onChange={setCustomValues}
            />
          </div>
          {errorText && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving || !stages.length}>
              {saving ? "Saving…" : "Create opportunity"}
            </Button>
          </div>
        </form>
      </ModalDialog>
      <ModalDialog
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        labelledBy="pipeline-manager-title"
        className="max-w-3xl"
      >
        <div>
          <div className="flex items-start justify-between">
            <div>
              <h2 id="pipeline-manager-title" className="text-xl font-semibold">
                Manage pipelines
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Configure stages for {activeOrganisation?.name}.
              </p>
            </div>
            <Button variant="outline" onClick={() => setManagerOpen(false)}>
              Close
            </Button>
          </div>
          {managerError && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {managerError}
            </p>
          )}
          <form onSubmit={(event) => void savePipeline(event)} className="mt-5 space-y-4">
            <label className="block text-sm font-medium">
              Pipeline name
              <input
                required
                maxLength={100}
                className={`${fieldClass} mt-1`}
                value={pipelineName}
                onChange={(event) => setPipelineName(event.target.value)}
              />
            </label>
            <div className="space-y-2">
              {stageDrafts.map((stage, index) => (
                <div
                  key={stage.id ?? `new-${index}`}
                  className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_120px_140px_auto]"
                >
                  <label className="text-xs font-medium text-slate-600">
                    Stage name
                    <input
                      required
                      maxLength={80}
                      className={`${fieldClass} mt-1`}
                      value={stage.name}
                      onChange={(event) =>
                        setStageDrafts((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, name: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Probability
                    <input
                      required
                      type="number"
                      min="0"
                      max="100"
                      className={`${fieldClass} mt-1`}
                      value={stage.probability}
                      onChange={(event) =>
                        setStageDrafts((prev) =>
                          prev.map((item, i) =>
                            i === index
                              ? { ...item, probability: Number(event.target.value) }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-xs font-medium text-slate-600">
                    Outcome
                    <select
                      className={`${fieldClass} mt-1`}
                      value={stage.outcome}
                      onChange={(event) =>
                        setStageDrafts((prev) =>
                          prev.map((item, i) =>
                            i === index
                              ? { ...item, outcome: event.target.value as StageDraft["outcome"] }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="open">Open</option>
                      <option value="won">Won</option>
                      <option value="lost">Lost</option>
                    </select>
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Remove ${stage.name}`}
                    onClick={() => setStageDrafts((prev) => prev.filter((_, i) => i !== index))}
                  >
                    Remove
                  </Button>
                  <fieldset className="sm:col-span-3">
                    <legend className="text-xs font-medium text-slate-600">
                      Required fields when entering this stage
                    </legend>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                      {stageRequiredFields.map(([field, label]) => (
                        <label
                          key={field}
                          className="flex items-center gap-2 text-xs text-slate-600"
                        >
                          <input
                            type="checkbox"
                            checked={stage.required_fields.includes(field)}
                            onChange={(event) =>
                              setStageDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        required_fields: event.target.checked
                                          ? [...item.required_fields, field]
                                          : item.required_fields.filter((value) => value !== field),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={stageDrafts.length >= 12}
                onClick={() =>
                  setStageDrafts((prev) => [
                    ...prev,
                    { name: "New stage", probability: 25, outcome: "open", required_fields: [] },
                  ])
                }
              >
                Add stage
              </Button>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setStageDrafts(
                      (pipeline?.crm_pipeline_stages ?? []).map((stage) => ({
                        id: stage.id,
                        name: stage.name,
                        probability: stage.probability,
                        outcome: stage.is_won ? "won" : stage.is_lost ? "lost" : "open",
                        required_fields: stage.required_fields ?? [],
                      })),
                    )
                  }
                >
                  Reset changes
                </Button>
                <Button disabled={managerSaving}>
                  {managerSaving ? "Saving…" : "Save pipeline"}
                </Button>
              </div>
            </div>
          </form>
          <form
            onSubmit={(event) => void createPipeline(event)}
            className="mt-6 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-5"
          >
            <label className="min-w-56 flex-1 text-sm font-medium">
              Create another pipeline
              <input
                required
                maxLength={100}
                className={`${fieldClass} mt-1`}
                value={newPipelineName}
                onChange={(event) => setNewPipelineName(event.target.value)}
              />
            </label>
            <Button variant="outline" disabled={managerSaving}>
              {managerSaving ? "Creating…" : "Create pipeline"}
            </Button>
          </form>
          <section className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="font-semibold">Deal loss reasons</h3>
            <p className="mt-1 text-sm text-slate-500">
              Add reusable reasons for lost deals. Sales staff can still enter a specific detail.
            </p>
            <form onSubmit={(event) => void createLossReason(event)} className="mt-3 flex gap-2">
              <label className="sr-only" htmlFor="crm-loss-reason-new">
                New loss reason
              </label>
              <input
                id="crm-loss-reason-new"
                required
                minLength={2}
                maxLength={80}
                className={fieldClass}
                placeholder="For example, budget constraints"
                value={lossReasonDraft}
                onChange={(event) => setLossReasonDraft(event.target.value)}
              />
              <Button disabled={managerSaving || !canManagePipeline}>Add reason</Button>
            </form>
            <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {(lossReasons.data ?? []).map((reason) => (
                <li
                  key={reason.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className={reason.is_active ? "" : "text-slate-400 line-through"}>
                    {reason.label}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!canManagePipeline}
                    onClick={() => void setLossReasonActive(reason, !reason.is_active)}
                  >
                    {reason.is_active ? "Deactivate" : "Restore"}
                  </Button>
                </li>
              ))}
              {!lossReasons.data?.length && (
                <li className="px-3 py-3 text-sm text-slate-500">No custom loss reasons yet.</li>
              )}
            </ul>
          </section>
        </div>
      </ModalDialog>
      <ModalDialog
        open={Boolean(detailOpportunity)}
        onClose={() => setDetailOpportunity(null)}
        labelledBy="deal-details-title"
        className="max-w-3xl"
      >
        {detailOpportunity && (
          <form onSubmit={(event) => void saveDealProducts(event)}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="deal-details-title" className="text-xl font-semibold">
                  {detailOpportunity.title}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Deal details and product pricing · {detailOpportunity.currency}
                </p>
              </div>
              <Button type="button" variant="outline" onClick={() => setDetailOpportunity(null)}>
                Close
              </Button>
            </div>
            <section className="mt-5 rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold">Deal intelligence</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium text-slate-600">
                  Competitor
                  <input
                    maxLength={180}
                    className={fieldClass}
                    disabled={!canEditOpportunities}
                    value={detailNotes.competitor}
                    onChange={(event) =>
                      setDetailNotes({ ...detailNotes, competitor: event.target.value })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600">
                  Next action
                  <input
                    maxLength={500}
                    className={fieldClass}
                    disabled={!canEditOpportunities}
                    value={detailNotes.next_action}
                    onChange={(event) =>
                      setDetailNotes({ ...detailNotes, next_action: event.target.value })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">
                  Loss reason
                  {pipelines.data
                    ?.flatMap((item) => item.crm_pipeline_stages)
                    .find((stage) => stage.id === detailOpportunity.stage_id)?.is_lost && (
                    <span className="ml-1 text-rose-600">Required for a lost deal</span>
                  )}
                  <input
                    list="crm-loss-reason-suggestions"
                    maxLength={1000}
                    className={fieldClass}
                    disabled={!canEditOpportunities}
                    value={detailNotes.loss_reason}
                    onChange={(event) =>
                      setDetailNotes({ ...detailNotes, loss_reason: event.target.value })
                    }
                  />
                  <datalist id="crm-loss-reason-suggestions">
                    {lossReasons.data
                      ?.filter((reason) => reason.is_active)
                      .map((reason) => (
                        <option key={reason.id} value={reason.label} />
                      ))}
                  </datalist>
                </label>
              </div>
              {canEditOpportunities && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3"
                  disabled={detailSaving}
                  onClick={() => void saveDealNotes()}
                >
                  {detailSaving ? "Saving…" : "Save deal details"}
                </Button>
              )}
            </section>
            {dealLines.isLoading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading deal items…</p>
            ) : dealLines.error ? (
              <p role="alert" className="mt-4 text-sm text-red-700">
                Could not load deal items: {dealLines.error.message}
              </p>
            ) : (
              <>
                <div className="mt-5 space-y-3">
                  {lineDrafts.map((line, index) => {
                    const product = products.data?.find((item) => item.id === line.product_id);
                    return (
                      <div
                        key={`${line.product_id}-${index}`}
                        className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(160px,1fr)_90px_110px_100px_100px_auto]"
                      >
                        <label className="text-xs font-medium text-slate-600">
                          Product / service
                          <select
                            required
                            className={`${fieldClass} mt-1`}
                            value={line.product_id}
                            onChange={(event) => {
                              const selected = products.data?.find(
                                (item) => item.id === event.target.value,
                              );
                              setLineDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        product_id: event.target.value,
                                        unit_price: String(selected?.unit_price ?? 0),
                                        tax_rate: String(selected?.tax_rate ?? 0),
                                        discount_percent: "0",
                                      }
                                    : item,
                                ),
                              );
                            }}
                          >
                            <option value="">Select item</option>
                            {products.data
                              ?.filter((item) => item.currency === detailOpportunity.currency)
                              .map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                  {item.sku ? ` · ${item.sku}` : ""}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Quantity
                          <input
                            required
                            type="number"
                            min="0.001"
                            step="0.001"
                            className={`${fieldClass} mt-1`}
                            value={line.quantity}
                            onChange={(event) =>
                              setLineDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, quantity: event.target.value } : item,
                                ),
                              )
                            }
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Unit price
                          <input
                            required
                            type="number"
                            min="0"
                            step="0.01"
                            className={`${fieldClass} mt-1`}
                            value={line.unit_price}
                            onChange={(event) =>
                              setLineDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, unit_price: event.target.value } : item,
                                ),
                              )
                            }
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Discount %
                          <input
                            required
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            disabled={product?.discount_eligible === false}
                            className={`${fieldClass} mt-1`}
                            value={line.discount_percent}
                            onChange={(event) =>
                              setLineDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index
                                    ? { ...item, discount_percent: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          Tax %
                          <input
                            required
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            className={`${fieldClass} mt-1`}
                            value={line.tax_rate}
                            onChange={(event) =>
                              setLineDrafts((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, tax_rate: event.target.value } : item,
                                ),
                              )
                            }
                          />
                        </label>
                        <Button
                          type="button"
                          variant="outline"
                          aria-label="Remove line item"
                          onClick={() =>
                            setLineDrafts((prev) => prev.filter((_, i) => i !== index))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!canViewProducts || !canEditOpportunities || Boolean(products.error)}
                    onClick={() =>
                      setLineDrafts((prev) => [
                        ...prev,
                        {
                          product_id: "",
                          quantity: "1",
                          unit_price: "0",
                          discount_percent: "0",
                          tax_rate: "0",
                        },
                      ])
                    }
                  >
                    Add product
                  </Button>
                  <div className="text-right text-sm">
                    <p className="text-slate-500">
                      Current deal amount:{" "}
                      {money(Number(detailOpportunity.amount), detailOpportunity.currency)}
                    </p>
                    <p className="mt-1 font-semibold text-slate-900">
                      Line item total: {money(previewTotal, detailOpportunity.currency)}
                    </p>
                    {!lineDrafts.length && !dealLines.data?.length && (
                      <p className="mt-1 text-xs text-slate-500">
                        Add at least one item before changing the deal amount.
                      </p>
                    )}
                    {products.error && (
                      <p className="mt-1 text-xs text-red-700">
                        Product catalogue access failed: {products.error.message}
                      </p>
                    )}
                  </div>
                </div>
                <section className="mt-5 rounded-xl border border-slate-200 p-4">
                  <h3 className="font-semibold">Stage history</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Recorded pipeline transitions for this opportunity.
                  </p>
                  {stageHistory.isLoading ? (
                    <p className="mt-3 text-sm text-slate-500">Loading stage history…</p>
                  ) : stageHistory.error ? (
                    <p role="alert" className="mt-3 text-sm text-rose-700">
                      Could not load stage history: {stageHistory.error.message}{" "}
                      <button
                        type="button"
                        className="ml-2 underline"
                        onClick={() => void stageHistory.refetch()}
                      >
                        Retry
                      </button>
                    </p>
                  ) : stageHistory.data?.length ? (
                    <ol className="mt-3 divide-y divide-slate-100">
                      {stageHistory.data.map((entry) => {
                        const stages =
                          pipelines.data?.flatMap((item) => item.crm_pipeline_stages) ?? [];
                        const nameFor = (id: string | null) =>
                          id
                            ? (stages.find((stage) => stage.id === id)?.name ?? id.slice(0, 8))
                            : "Created";
                        return (
                          <li
                            key={entry.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                          >
                            <span>
                              {nameFor(entry.from_stage_id)} <span aria-label="moved to">→</span>{" "}
                              <span className="font-medium">{nameFor(entry.to_stage_id)}</span>
                            </span>
                            <time className="text-xs text-slate-500">
                              {new Intl.DateTimeFormat("en-IN", {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }).format(new Date(entry.changed_at))}
                            </time>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <p className="mt-3 text-sm text-slate-500">
                      No stage transitions recorded yet.
                    </p>
                  )}
                </section>
                {activeOrganisation && (
                  <RecordAttachments
                    organisationId={activeOrganisation.id}
                    recordType="opportunity"
                    recordId={detailOpportunity.id}
                  />
                )}
                {errorText && (
                  <p role="alert" className="mt-4 text-sm text-red-700">
                    {errorText}
                  </p>
                )}
                <div className="mt-6 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDetailOpportunity(null)}
                  >
                    Cancel
                  </Button>
                  <Button disabled={lineSaving || dealLines.isLoading || !canSaveDealProducts}>
                    {lineSaving ? "Saving…" : "Save products & update deal total"}
                  </Button>
                </div>
              </>
            )}
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
