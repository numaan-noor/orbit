import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Layers, ShieldAlert, ShieldCheck } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import {
  type PlatformPlan,
  usePlatformApplications,
  usePlatformAuditEvents,
  usePlatformOrganisations,
  usePlatformPlans,
} from "@/features/applications/platform-queries";
import { supabase } from "@/lib/supabase";

type AccessState = "checking" | "allowed" | "denied" | "unavailable";

type PlanFormState = {
  code: string;
  name: string;
  description: string;
  monthly_price_cents: string;
  currency: string;
  entitlementsJson: string;
  is_active: boolean;
  is_default: boolean;
};

const EMPTY_PLAN_FORM: PlanFormState = {
  code: "",
  name: "",
  description: "",
  monthly_price_cents: "0",
  currency: "INR",
  entitlementsJson: JSON.stringify(
    {
      applications: ["travel", "crm"],
      max_members: 25,
      travel_bookings: true,
      travel_suppliers: true,
      crm_automation: true,
      custom_fields: true,
    },
    null,
    2,
  ),
  is_active: true,
  is_default: false,
};

export default function PlatformAdmin() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const [access, setAccess] = useState<AccessState>("checking");
  const [planForm, setPlanForm] = useState<PlanFormState>(EMPTY_PLAN_FORM);
  const [savingPlan, setSavingPlan] = useState(false);

  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [assignPlanId, setAssignPlanId] = useState("");
  const [assignStatus, setAssignStatus] = useState("active");
  const [assignProvider, setAssignProvider] = useState("manual");
  const [assignOverridesJson, setAssignOverridesJson] = useState("{}");
  const [assigning, setAssigning] = useState(false);

  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  useEffect(() => {
    let current = true;
    if (loading) return;
    if (!user || !supabase) {
      setAccess("denied");
      return;
    }
    void supabase
      .from("platform_memberships")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        setAccess(error ? "unavailable" : data?.role === "platform_admin" ? "allowed" : "denied");
      });
    return () => {
      current = false;
    };
  }, [user, loading]);

  const isAllowed = access === "allowed";
  const plansQuery = usePlatformPlans(isAllowed);
  const orgsQuery = usePlatformOrganisations(isAllowed);
  const appsQuery = usePlatformApplications(isAllowed);
  const auditQuery = usePlatformAuditEvents(isAllowed);

  if (access === "checking")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16" role="status">
        Checking access…
      </section>
    );
  if (access === "unavailable")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16">
        <h1 className="text-2xl font-bold">Access could not be verified</h1>
        <p className="mt-2 text-muted-foreground">
          The platform membership check failed. Try again after confirming the Supabase project is
          configured.
        </p>
      </section>
    );
  if (access !== "allowed")
    return (
      <section className="mx-auto max-w-2xl px-4 py-16">
        <ShieldAlert className="size-8 text-destructive" aria-hidden />
        <h1 className="mt-3 text-3xl font-bold">Restricted</h1>
        <p className="mt-2 text-muted-foreground">
          Platform administration is for authorised ORBIT staff only.
        </p>
      </section>
    );

  async function invalidatePlatformQueries() {
    await queryClient.invalidateQueries({ queryKey: ["platform-plans"] });
    await queryClient.invalidateQueries({ queryKey: ["platform-organisations"] });
    await queryClient.invalidateQueries({ queryKey: ["platform-applications"] });
    await queryClient.invalidateQueries({ queryKey: ["platform-audit-events"] });
    await queryClient.invalidateQueries({ queryKey: ["application-catalogue"] });
  }

  function loadPlanIntoForm(plan: PlatformPlan) {
    setPlanForm({
      code: plan.code,
      name: plan.name,
      description: plan.description,
      monthly_price_cents: String(plan.monthly_price_cents),
      currency: plan.currency,
      entitlementsJson: JSON.stringify(plan.entitlements, null, 2),
      is_active: plan.is_active,
      is_default: plan.is_default,
    });
  }

  async function handleSavePlan(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setFeedback(null);
    let parsedEntitlements: Record<string, unknown>;
    try {
      parsedEntitlements = JSON.parse(planForm.entitlementsJson) as Record<string, unknown>;
    } catch {
      setFeedback({ kind: "error", text: "Plan entitlements must be valid JSON." });
      return;
    }

    setSavingPlan(true);
    try {
      const { error: rpcError } = await supabase.rpc("platform_upsert_plan", {
        plan_code: planForm.code.trim().toLowerCase(),
        plan_name: planForm.name.trim(),
        plan_description: planForm.description.trim(),
        price_cents: Number(planForm.monthly_price_cents) || 0,
        plan_currency: planForm.currency.trim().toUpperCase(),
        plan_entitlements: parsedEntitlements,
        active: planForm.is_active,
        default_plan: planForm.is_default,
      });
      if (rpcError) throw rpcError;
      await invalidatePlatformQueries();
      setFeedback({ kind: "success", text: `Saved plan ${planForm.name}.` });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not save platform plan.",
      });
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleAssignSubscription(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !selectedOrgId || !assignPlanId) {
      setFeedback({ kind: "error", text: "Choose both an organisation and a plan." });
      return;
    }
    setFeedback(null);
    let parsedOverrides: Record<string, unknown>;
    try {
      parsedOverrides = JSON.parse(assignOverridesJson) as Record<string, unknown>;
    } catch {
      setFeedback({ kind: "error", text: "Entitlement overrides must be valid JSON." });
      return;
    }
    setAssigning(true);
    try {
      const { error: rpcError } = await supabase.rpc("platform_assign_organisation_subscription", {
        target_organisation_id: selectedOrgId,
        target_plan_id: assignPlanId,
        next_status: assignStatus,
        overrides: parsedOverrides,
        provider: assignProvider,
      });
      if (rpcError) throw rpcError;
      await invalidatePlatformQueries();
      setFeedback({ kind: "success", text: "Updated organisation subscription & entitlements." });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update subscription.",
      });
    } finally {
      setAssigning(false);
    }
  }

  async function handleToggleAppAvailability(appId: string, name: string, current: boolean) {
    if (!supabase) return;
    setFeedback(null);
    const { error: rpcError } = await supabase.rpc("platform_set_application_availability", {
      target_application_id: appId,
      available: !current,
    });
    if (rpcError) {
      setFeedback({ kind: "error", text: rpcError.message });
      return;
    }
    await invalidatePlatformQueries();
    setFeedback({
      kind: "success",
      text: `${name} catalogue availability set to ${!current ? "available" : "hidden"}.`,
    });
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-8 text-primary" aria-hidden />
          <div>
            <p className="text-sm font-medium text-primary">ORBIT operations</p>
            <h1 className="text-3xl font-bold">Platform administration</h1>
          </div>
        </div>
        <div className="rounded-xl border bg-card px-4 py-3 text-xs text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{user?.email}</span> · Platform
          roles (`platform_memberships`) remain strictly isolated from tenant roles.
        </div>
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-xl border bg-card p-6 lg:col-span-7">
          <h2 className="text-lg font-semibold">Organisations & subscriptions</h2>
          {orgsQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading organisations…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Organisation</th>
                    <th className="py-2 pr-3 font-medium">Seats / Apps</th>
                    <th className="py-2 pr-3 font-medium">Plan</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(orgsQuery.data ?? []).map((org) => (
                    <tr
                      key={org.organisation_id}
                      onClick={() => {
                        setSelectedOrgId(org.organisation_id);
                        if (org.plan_id) setAssignPlanId(org.plan_id);
                        if (org.subscription_status !== "none") {
                          setAssignStatus(org.subscription_status);
                        }
                        if (org.billing_provider) setAssignProvider(org.billing_provider);
                      }}
                      className={`cursor-pointer border-b last:border-0 ${
                        selectedOrgId === org.organisation_id
                          ? "bg-violet-50/70"
                          : "hover:bg-muted/40"
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-foreground">{org.name}</p>
                        <p className="text-muted-foreground">{org.slug}</p>
                      </td>
                      <td className="py-2.5 pr-3">
                        {org.member_count} members · {org.active_app_count} active
                      </td>
                      <td className="py-2.5 pr-3">{org.plan_name ?? "None"}</td>
                      <td className="py-2.5 capitalize">{org.subscription_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form
            onSubmit={handleAssignSubscription}
            className="space-y-3 rounded-lg border bg-muted/20 p-4 text-xs"
          >
            <p className="font-semibold text-foreground">Assign subscription & overrides</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span>Organisation</span>
                <select
                  required
                  value={selectedOrgId}
                  onChange={(event) => setSelectedOrgId(event.target.value)}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs"
                >
                  <option value="">Select organisation…</option>
                  {(orgsQuery.data ?? []).map((org) => (
                    <option key={org.organisation_id} value={org.organisation_id}>
                      {org.name} ({org.slug})
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span>Configured plan</span>
                <select
                  required
                  value={assignPlanId}
                  onChange={(event) => setAssignPlanId(event.target.value)}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs"
                >
                  <option value="">Select plan…</option>
                  {(plansQuery.data ?? []).map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} ({plan.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span>Subscription status</span>
                <select
                  value={assignStatus}
                  onChange={(event) => setAssignStatus(event.target.value)}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs"
                >
                  <option value="trialing">Trialing</option>
                  <option value="active">Active</option>
                  <option value="past_due">Past due</option>
                  <option value="suspended">Suspended</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span>Billing source</span>
                <select
                  value={assignProvider}
                  onChange={(event) => setAssignProvider(event.target.value)}
                  className="h-9 rounded-md border bg-background px-2.5 text-xs"
                >
                  <option value="manual">Manual / Operator</option>
                  <option value="external_pending">External payment provider pending</option>
                  <option value="stripe">External processor reference</option>
                </select>
              </label>
            </div>
            <label className="grid gap-1">
              <span>Entitlement overrides (JSON)</span>
              <textarea
                rows={2}
                value={assignOverridesJson}
                onChange={(event) => setAssignOverridesJson(event.target.value)}
                className="rounded-md border bg-background p-2 font-mono text-[11px]"
              />
            </label>
            <button
              type="submit"
              disabled={assigning}
              className="h-9 rounded-md bg-primary px-3 font-medium text-primary-foreground disabled:opacity-60"
            >
              {assigning ? "Updating subscription…" : "Apply subscription"}
            </button>
          </form>
        </section>

        <section className="space-y-4 rounded-xl border bg-card p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Layers className="size-5 text-primary" aria-hidden /> Plans & entitlements
            </h2>
            <button
              type="button"
              onClick={() => setPlanForm(EMPTY_PLAN_FORM)}
              className="rounded border px-2.5 py-1 text-xs font-medium"
            >
              New plan
            </button>
          </div>
          <div className="space-y-2">
            {(plansQuery.data ?? []).map((plan) => (
              <div
                key={plan.id}
                className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-foreground">
                    {plan.name} ({plan.code}) {plan.is_default ? "· Default" : ""}
                  </p>
                  <p className="text-muted-foreground">
                    {plan.currency} {(plan.monthly_price_cents / 100).toFixed(0)}/mo ·{" "}
                    {plan.is_active ? "Active" : "Inactive"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadPlanIntoForm(plan)}
                  className="rounded border px-2.5 py-1 font-medium hover:bg-muted"
                >
                  Edit
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleSavePlan} className="space-y-3 rounded-lg border p-4 text-xs">
            <p className="font-semibold">Create / update plan configuration</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1">
                <span>Code *</span>
                <input
                  required
                  value={planForm.code}
                  onChange={(event) => setPlanForm({ ...planForm, code: event.target.value })}
                  placeholder="growth_tier"
                  className="h-9 rounded-md border px-2.5"
                />
              </label>
              <label className="grid gap-1">
                <span>Display name *</span>
                <input
                  required
                  value={planForm.name}
                  onChange={(event) => setPlanForm({ ...planForm, name: event.target.value })}
                  placeholder="Growth"
                  className="h-9 rounded-md border px-2.5"
                />
              </label>
              <label className="grid gap-1">
                <span>Monthly price (cents)</span>
                <input
                  type="number"
                  min="0"
                  required
                  value={planForm.monthly_price_cents}
                  onChange={(event) =>
                    setPlanForm({ ...planForm, monthly_price_cents: event.target.value })
                  }
                  className="h-9 rounded-md border px-2.5"
                />
              </label>
              <label className="grid gap-1">
                <span>Currency</span>
                <input
                  maxLength={3}
                  required
                  value={planForm.currency}
                  onChange={(event) =>
                    setPlanForm({ ...planForm, currency: event.target.value.toUpperCase() })
                  }
                  className="h-9 rounded-md border px-2.5 uppercase"
                />
              </label>
            </div>
            <label className="grid gap-1">
              <span>Description</span>
              <input
                value={planForm.description}
                onChange={(event) => setPlanForm({ ...planForm, description: event.target.value })}
                className="h-9 rounded-md border px-2.5"
              />
            </label>
            <label className="grid gap-1">
              <span>Entitlements JSON</span>
              <textarea
                rows={4}
                required
                value={planForm.entitlementsJson}
                onChange={(event) =>
                  setPlanForm({ ...planForm, entitlementsJson: event.target.value })
                }
                className="rounded-md border p-2 font-mono text-[11px]"
              />
            </label>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={planForm.is_active}
                  onChange={(event) =>
                    setPlanForm({ ...planForm, is_active: event.target.checked })
                  }
                />
                Active
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={planForm.is_default}
                  onChange={(event) =>
                    setPlanForm({ ...planForm, is_default: event.target.checked })
                  }
                />
                Default signup plan
              </label>
            </div>
            <button
              type="submit"
              disabled={savingPlan}
              className="h-9 rounded-md bg-primary px-3 font-medium text-primary-foreground disabled:opacity-60"
            >
              {savingPlan ? "Saving plan…" : "Save plan"}
            </button>
          </form>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-3 rounded-xl border bg-card p-6 lg:col-span-5">
          <h2 className="text-lg font-semibold">Application catalogue</h2>
          <p className="text-xs text-muted-foreground">
            Control which applications are available across the platform catalogue.
          </p>
          <div className="space-y-2">
            {(appsQuery.data ?? []).map((app) => (
              <div
                key={app.id}
                className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium">{app.name}</p>
                  <p className="text-xs text-muted-foreground">Slug: {app.slug}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleAppAvailability(app.id, app.name, app.is_available)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    app.is_available
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border border-slate-200 bg-slate-100 text-slate-700"
                  }`}
                >
                  {app.is_available ? "Available" : "Hidden"}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3 rounded-xl border bg-card p-6 lg:col-span-7">
          <h2 className="text-lg font-semibold">Platform & cross-tenant audit trail</h2>
          <div className="max-h-80 space-y-2 overflow-y-auto text-xs">
            {(auditQuery.data ?? []).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
              >
                <div>
                  <span className="font-semibold text-foreground">{item.event_type}</span>
                  <span className="ml-2 text-muted-foreground">
                    {item.organisation_name ?? "Platform"} · {item.subject_type}
                  </span>
                </div>
                <span className="text-muted-foreground">
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </div>
            ))}
            {!(auditQuery.data ?? []).length ? (
              <p className="text-muted-foreground">No audit events recorded yet.</p>
            ) : null}
          </div>
        </section>
      </div>
    </section>
  );
}
