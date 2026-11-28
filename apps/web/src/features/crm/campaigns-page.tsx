import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Campaign = {
  id: string;
  name: string;
  campaign_type: string;
  description: string;
  start_date: string | null;
  end_date: string | null;
  budget: number;
  actual_spend: number;
  currency: string;
  target_audience: string;
  source: string;
  status: string;
  leads_generated: number;
  leads_converted: number;
  opportunities_generated: number;
  revenue_generated: number;
  roi_percent: number | null;
};
type FormValue = {
  name: string;
  campaign_type: string;
  description: string;
  start_date: string;
  end_date: string;
  budget: string;
  actual_spend: string;
  currency: string;
  target_audience: string;
  source: string;
  status: string;
};
const blank: FormValue = {
  name: "",
  campaign_type: "other",
  description: "",
  start_date: "",
  end_date: "",
  budget: "0",
  actual_spend: "0",
  currency: "INR",
  target_audience: "",
  source: "",
  status: "draft",
};
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const types = ["email", "event", "webinar", "advertising", "social", "referral", "other"];
const statuses = ["draft", "active", "paused", "completed"];
const title = (text: string) =>
  text.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function CampaignsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const client = useQueryClient();
  const role = useCrmMembershipRole(orgId, user?.id);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<FormValue>(blank);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const canView =
    role.data === "crm_admin" ||
    role.data === "marketing_manager" ||
    memberships.some(
      (item) => item.organisation_id === orgId && ["owner", "admin"].includes(item.role),
    );
  const campaigns = useQuery({
    queryKey: ["crm-campaign-metrics", orgId],
    enabled: Boolean(orgId && canView && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("crm_campaign_metrics", {
        target_organisation_id: orgId,
      });
      if (error) throw error;
      return (data ?? []) as Campaign[];
    },
  });
  const canManage = canView;
  const rows = useMemo(
    () =>
      (campaigns.data ?? []).filter(
        (campaign) =>
          (statusFilter === "all" || campaign.status === statusFilter) &&
          (!search.trim() ||
            `${campaign.name} ${campaign.source} ${campaign.campaign_type}`
              .toLowerCase()
              .includes(search.trim().toLowerCase())),
      ),
    [campaigns.data, search, statusFilter],
  );
  function begin(campaign?: Campaign) {
    setErrorText("");
    setEditing(campaign?.id ?? null);
    setForm(
      campaign
        ? {
            name: campaign.name,
            campaign_type: campaign.campaign_type,
            description: campaign.description,
            start_date: campaign.start_date ?? "",
            end_date: campaign.end_date ?? "",
            budget: String(campaign.budget),
            actual_spend: String(campaign.actual_spend),
            currency: campaign.currency,
            target_audience: campaign.target_audience,
            source: campaign.source,
            status: campaign.status,
          }
        : blank,
    );
    setOpen(true);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    const budget = Number(form.budget);
    const actualSpend = Number(form.actual_spend);
    if (
      !Number.isFinite(budget) ||
      budget < 0 ||
      !Number.isFinite(actualSpend) ||
      actualSpend < 0
    ) {
      setErrorText("Budget and actual spend must be zero or more.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const payload = {
      name: form.name.trim(),
      campaign_type: form.campaign_type,
      description: form.description.trim(),
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      budget,
      actual_spend: actualSpend,
      currency: form.currency.trim().toUpperCase(),
      target_audience: form.target_audience.trim(),
      source: form.source.trim(),
      status: form.status,
    };
    const result = editing
      ? await supabase
          .from("crm_campaigns")
          .update(payload)
          .eq("organisation_id", orgId)
          .eq("id", editing)
      : await supabase
          .from("crm_campaigns")
          .insert({ ...payload, organisation_id: orgId, created_by: user.id });
    if (result.error) setErrorText(result.error.message);
    else {
      setOpen(false);
      await client.invalidateQueries({ queryKey: ["crm-campaign-metrics", orgId] });
    }
    setSaving(false);
  }
  async function changeStatus(campaign: Campaign, status: string) {
    if (!supabase || !orgId) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_campaigns")
      .update({ status })
      .eq("organisation_id", orgId)
      .eq("id", campaign.id);
    if (error) setErrorText(error.message);
    else await client.invalidateQueries({ queryKey: ["crm-campaign-metrics", orgId] });
  }
  if (campaigns.isLoading || role.isLoading)
    return <LoadingState label="Loading campaign performance" />;
  if (campaigns.error || role.error)
    return (
      <ErrorState
        title="Campaigns could not be loaded"
        message={(campaigns.error ?? role.error)?.message}
        onRetry={() => {
          void campaigns.refetch();
          void role.refetch();
        }}
      />
    );
  const list = campaigns.data ?? [];
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(Number(amount));
  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Campaigns</h1>
          <p className="mt-2 text-sm text-slate-600">
            Measure campaign spend, lead conversion, pipeline and attributed revenue.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => begin()}>
            <Plus className="size-4" /> New campaign
          </Button>
        )}
      </header>
      {!canView && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-violet-100 bg-violet-50 p-4 text-sm text-violet-900"
        >
          Campaign reporting is available to marketing managers and CRM administrators.
        </div>
      )}
      {errorText && !open && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Campaigns", value: list.length },
          {
            label: "Active campaigns",
            value: list.filter((item) => item.status === "active").length,
          },
          {
            label: "Attributed leads",
            value: list.reduce((sum, item) => sum + Number(item.leads_generated), 0),
          },
        ].map((metric) => (
          <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold">{metric.value.toLocaleString("en-IN")}</p>
          </article>
        ))}
      </div>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-semibold">Campaign performance</h2>
            <p className="mt-1 text-sm text-slate-500">
              Metrics are calculated from persisted leads and converted opportunities.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <span className="sr-only">Search campaigns</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${field} pl-9 sm:w-56`}
                placeholder="Search campaigns"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Filter campaigns by status</span>
              <select
                className={field}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {title(status)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    "Campaign",
                    "Status",
                    "Budget / spend",
                    "Leads",
                    "Converted",
                    "Opportunities",
                    "Revenue",
                    "ROI",
                  ].map((label) => (
                    <th key={label} className="px-4 py-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((campaign) => (
                  <tr key={campaign.id} className="hover:bg-slate-50">
                    <td className="max-w-72 px-4 py-4">
                      <button
                        className="text-left font-medium text-violet-800 hover:underline"
                        onClick={() => canManage && begin(campaign)}
                      >
                        {campaign.name}
                      </button>
                      <p className="mt-1 text-xs text-slate-500">
                        {title(campaign.campaign_type)}
                        {campaign.source ? ` · ${campaign.source}` : ""}
                        {campaign.start_date ? ` · ${campaign.start_date}` : ""}
                      </p>
                      {campaign.description && (
                        <p className="mt-1 truncate text-xs text-slate-500">
                          {campaign.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {canManage ? (
                        <select
                          aria-label={`Status for ${campaign.name}`}
                          className="h-9 rounded-md border border-slate-200 bg-white px-2"
                          value={campaign.status}
                          onChange={(e) => void changeStatus(campaign, e.target.value)}
                        >
                          {statuses.map((status) => (
                            <option key={status}>{status}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                          {title(campaign.status)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span className="whitespace-nowrap">
                        {money(Number(campaign.budget), campaign.currency)}
                      </span>
                      <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                        Spent {money(Number(campaign.actual_spend), campaign.currency)}
                      </p>
                    </td>
                    <td className="px-4 py-4">{campaign.leads_generated}</td>
                    <td className="px-4 py-4">{campaign.leads_converted}</td>
                    <td className="px-4 py-4">{campaign.opportunities_generated}</td>
                    <td className="px-4 py-4">
                      {money(Number(campaign.revenue_generated), campaign.currency)}
                    </td>
                    <td className="px-4 py-4">
                      {campaign.roi_percent === null
                        ? "—"
                        : `${Number(campaign.roi_percent).toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <Megaphone className="mx-auto mb-3 size-8 text-violet-700" />
            <p className="font-medium">
              {list.length ? "No campaigns match these filters" : "No campaigns yet"}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {canManage
                ? "Create a campaign to track lead acquisition and revenue."
                : "Campaign access is available to marketing and CRM administrators."}
            </p>
            {canManage && !list.length && (
              <Button className="mt-4" onClick={() => begin()}>
                Create first campaign
              </Button>
            )}
          </div>
        )}
      </section>
      <ModalDialog open={open} onClose={() => setOpen(false)} labelledBy="campaign-form-title">
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <h2 id="campaign-form-title" className="text-xl font-semibold">
            {editing ? "Edit campaign" : "Create campaign"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium sm:col-span-2">
              Name
              <input
                required
                minLength={2}
                maxLength={160}
                className={`${field} mt-1`}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Campaign type
              <select
                className={`${field} mt-1`}
                value={form.campaign_type}
                onChange={(e) => setForm({ ...form, campaign_type: e.target.value })}
              >
                {types.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Status
              <select
                className={`${field} mt-1`}
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {statuses.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Start date
              <input
                type="date"
                className={`${field} mt-1`}
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              End date
              <input
                type="date"
                className={`${field} mt-1`}
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Budget
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={`${field} mt-1`}
                value={form.budget}
                onChange={(e) => setForm({ ...form, budget: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Actual spend
              <input
                required
                type="number"
                min="0"
                step="0.01"
                className={`${field} mt-1`}
                value={form.actual_spend}
                onChange={(e) => setForm({ ...form, actual_spend: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Currency
              <input
                required
                pattern="[A-Za-z]{3}"
                maxLength={3}
                className={`${field} mt-1`}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
              />
            </label>
            <label className="text-sm font-medium">
              Source
              <input
                maxLength={100}
                className={`${field} mt-1`}
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Target audience
              <input
                maxLength={1000}
                className={`${field} mt-1`}
                value={form.target_audience}
                onChange={(e) => setForm({ ...form, target_audience: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Description
              <textarea
                maxLength={10000}
                className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save campaign"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
