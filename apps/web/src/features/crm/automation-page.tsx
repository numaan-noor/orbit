import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, CircleAlert, Clock3, Plus, Power, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Trigger =
  | "lead.created"
  | "lead.status_changed"
  | "lead.assigned"
  | "opportunity.created"
  | "opportunity.stage_changed"
  | "opportunity.won"
  | "opportunity.lost"
  | "task.overdue"
  | "quote.accepted"
  | "ticket.created"
  | "ticket.status_changed";
type Condition = { field: string; operator: string; value: string };
type Action = {
  type: string;
  value: string;
  subject: string;
  body: string;
  user_id: string;
  team_id: string;
  stage_id: string;
  due_in_days: string;
};
type Rule = {
  id: string;
  name: string;
  trigger_event: Trigger;
  conditions: Condition[];
  actions: Action[];
  is_active: boolean;
  created_at: string;
};
type Run = {
  id: string;
  rule_id: string;
  trigger_event: string;
  subject_type: string;
  subject_id: string;
  status: string;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
};
type Member = { user_id: string; role: string };
type Team = { id: string; name: string };
type Stage = { id: string; name: string };

const triggers: { value: Trigger; label: string }[] = [
  { value: "lead.created", label: "Lead created" },
  { value: "lead.status_changed", label: "Lead status changed" },
  { value: "lead.assigned", label: "Lead assigned" },
  { value: "opportunity.created", label: "Opportunity created" },
  { value: "opportunity.stage_changed", label: "Opportunity stage changed" },
  { value: "opportunity.won", label: "Opportunity won" },
  { value: "opportunity.lost", label: "Opportunity lost" },
  { value: "task.overdue", label: "Task overdue" },
  { value: "quote.accepted", label: "Quote accepted" },
  { value: "ticket.created", label: "Support ticket created" },
  { value: "ticket.status_changed", label: "Support ticket status changed" },
];
const actionTypes = [
  "assign_employee",
  "assign_team",
  "update_status",
  "update_stage",
  "create_task",
  "create_reminder",
  "add_tag",
  "send_notification",
  "record_activity",
];
const inputClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const newAction = (): Action => ({
  type: "create_task",
  value: "",
  subject: "",
  body: "",
  user_id: "",
  team_id: "",
  stage_id: "",
  due_in_days: "1",
});
const conditionFieldsFor = (event: Trigger) =>
  event.startsWith("lead.")
    ? ["source", "status", "amount", "owner_id", "assigned_team_id", "industry", "custom_fields"]
    : event.startsWith("opportunity.")
      ? [
          "source",
          "amount",
          "stage_id",
          "owner_id",
          "assigned_team_id",
          "industry",
          "custom_fields",
        ]
      : event.startsWith("ticket.")
        ? ["status", "owner_id"]
        : event === "quote.accepted"
          ? ["status", "amount", "stage_id", "owner_id"]
          : ["owner_id"];
type LeadStatusOption = { status_key: string; label: string };
const defaultLeadStatusOptions: LeadStatusOption[] = [
  { status_key: "new", label: "New" },
  { status_key: "contacted", label: "Contacted" },
  { status_key: "qualified", label: "Qualified" },
  { status_key: "converted", label: "Converted" },
  { status_key: "disqualified", label: "Disqualified" },
];
const statusOptions = (event: Trigger, leadStatuses: LeadStatusOption[]): LeadStatusOption[] =>
  event.startsWith("ticket.")
    ? [
        { status_key: "open", label: "open" },
        { status_key: "in_progress", label: "in_progress" },
        { status_key: "waiting_customer", label: "waiting_customer" },
        { status_key: "escalated", label: "escalated" },
        { status_key: "resolved", label: "resolved" },
        { status_key: "closed", label: "closed" },
      ]
    : event === "quote.accepted"
      ? [{ status_key: "accepted", label: "accepted" }]
      : leadStatuses.length
        ? leadStatuses
        : defaultLeadStatusOptions;
const actionsFor = (event: Trigger) =>
  event.startsWith("lead.")
    ? actionTypes
    : event.startsWith("opportunity.")
      ? [
          "assign_employee",
          "assign_team",
          "update_stage",
          "create_task",
          "create_reminder",
          "send_notification",
          "record_activity",
        ]
      : event.startsWith("ticket.")
        ? [
            "assign_employee",
            "update_status",
            "create_task",
            "create_reminder",
            "send_notification",
            "record_activity",
          ]
        : ["create_task", "create_reminder", "send_notification", "record_activity"];

export default function AutomationPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const role = useCrmMembershipRole(orgId, user?.id);
  const cache = useQueryClient();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<Trigger>("lead.created");
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [actions, setActions] = useState<Action[]>([newAction()]);
  const [formOpen, setFormOpen] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const canManage =
    role.data === "crm_admin" ||
    memberships.some((m) => m.organisation_id === orgId && ["owner", "admin"].includes(m.role));
  const rules = useQuery({
    queryKey: ["crm-automation-rules", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_automation_rules")
        .select("*")
        .eq("organisation_id", orgId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Rule[];
    },
  });
  const history = useQuery({
    queryKey: ["crm-automation-runs", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_automation_runs")
        .select("*")
        .eq("organisation_id", orgId)
        .order("started_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Run[];
    },
  });
  const members = useQuery({
    queryKey: ["crm-automation-members", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_memberships")
        .select("user_id,role")
        .eq("organisation_id", orgId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as Member[];
    },
  });
  const teams = useQuery({
    queryKey: ["crm-automation-teams", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_teams")
        .select("id,name")
        .eq("organisation_id", orgId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Team[];
    },
  });
  const stages = useQuery({
    queryKey: ["crm-automation-stages", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_pipeline_stages")
        .select("id,name")
        .eq("organisation_id", orgId)
        .order("position");
      if (error) throw error;
      return (data ?? []) as Stage[];
    },
  });
  const leadStatuses = useQuery({
    queryKey: ["crm-lead-statuses", orgId],
    enabled: Boolean(orgId && supabase && canManage),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_lead_statuses")
        .select("status_key,label")
        .eq("organisation_id", orgId)
        .eq("is_active", true)
        .order("position");
      if (error) throw error;
      return (data ?? []) as LeadStatusOption[];
    },
  });

  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ["crm-automation-rules", orgId] }),
      cache.invalidateQueries({ queryKey: ["crm-automation-runs", orgId] }),
    ]);
  }
  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    if (!actions.length) {
      setErrorText("Add at least one action.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const cleanActions = actions.map((action) => ({
      type: action.type,
      ...(action.value && { value: action.value.trim() }),
      ...(action.subject && { subject: action.subject.trim() }),
      ...(action.body && { body: action.body.trim() }),
      ...(action.user_id && { user_id: action.user_id }),
      ...(action.team_id && { team_id: action.team_id }),
      ...(action.stage_id && { stage_id: action.stage_id }),
      ...(action.due_in_days && { due_in_days: Number(action.due_in_days) }),
    }));
    const { error } = await supabase.from("crm_automation_rules").insert({
      organisation_id: orgId,
      name: name.trim(),
      trigger_event: trigger,
      conditions: conditions
        .filter((c) => c.field && c.value.trim())
        .map((c) => ({ ...c, value: c.value.trim() })),
      actions: cleanActions,
      created_by: user.id,
    });
    if (error) setErrorText(error.message);
    else {
      setFormOpen(false);
      setName("");
      setConditions([]);
      setActions([newAction()]);
      await refresh();
    }
    setSaving(false);
  }
  async function updateRule(rule: Rule, patch: Partial<Rule>) {
    if (!supabase || !orgId) return;
    const { error } = await supabase
      .from("crm_automation_rules")
      .update(patch)
      .eq("organisation_id", orgId)
      .eq("id", rule.id);
    if (error) setErrorText(error.message);
    else await refresh();
  }
  async function processOverdue() {
    if (!supabase || !orgId) return;
    setProcessing(true);
    setErrorText("");
    const { data, error } = await supabase.rpc("crm_process_overdue_automations", {
      target_organisation_id: orgId,
    });
    if (error) setErrorText(error.message);
    else {
      setErrorText(`Checked ${data ?? 0} overdue task(s).`);
      await refresh();
    }
    setProcessing(false);
  }

  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure Supabase to manage CRM automation rules."
      />
    );
  if (rules.isLoading || history.isLoading || role.isLoading)
    return <LoadingState label="Loading CRM automation" />;
  if (rules.error || history.error)
    return (
      <ErrorState
        title="Automation could not be loaded"
        message={rules.error?.message ?? history.error?.message ?? "Unknown error"}
        onRetry={() => {
          void rules.refetch();
          void history.refetch();
        }}
      />
    );
  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
            ORBIT CRM SETTINGS
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Workflow automation</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-500">
            Run tenant-scoped rules when CRM records change. Failed actions are recorded without
            blocking the original save.
          </p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <Button variant="outline" disabled={processing} onClick={() => void processOverdue()}>
              <Clock3 className="mr-2 size-4" />
              {processing ? "Processing…" : "Process overdue tasks"}
            </Button>
          )}
          {canManage && (
            <Button
              onClick={() => {
                setErrorText("");
                setFormOpen(!formOpen);
              }}
            >
              <Plus className="mr-2 size-4" />
              New rule
            </Button>
          )}
        </div>
      </header>
      {!canManage && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Only organisation administrators and CRM administrators can manage automation.
        </p>
      )}
      {errorText && (
        <p role="status" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errorText}
        </p>
      )}
      {formOpen && canManage && (
        <form
          onSubmit={(event) => void saveRule(event)}
          className="space-y-5 rounded-2xl border border-violet-200 bg-white p-5 shadow-sm"
        >
          <h2 className="font-semibold">Configure rule</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Rule name
              <input
                required
                minLength={2}
                maxLength={100}
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Follow up new Kashmir leads"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              When
              <select
                className={inputClass}
                value={trigger}
                onChange={(e) => {
                  const next = e.target.value as Trigger;
                  setTrigger(next);
                  const fields = conditionFieldsFor(next);
                  setConditions(
                    conditions.filter((c) =>
                      fields.includes(
                        c.field.startsWith("custom_fields.") ? "custom_fields" : c.field,
                      ),
                    ),
                  );
                  const supported = actionsFor(next);
                  setActions(
                    actions.map((action) =>
                      supported.includes(action.type)
                        ? action
                        : {
                            ...newAction(),
                            type: supported.includes("create_task") ? "create_task" : supported[0],
                          },
                    ),
                  );
                }}
              >
                {triggers.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Conditions <span className="font-normal text-slate-500">(all must match)</span>
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setConditions([
                    ...conditions,
                    {
                      field: conditionFieldsFor(trigger)[0] ?? "status",
                      operator: "equals",
                      value: "",
                    },
                  ])
                }
              >
                <Plus className="mr-1 size-3" />
                Add condition
              </Button>
            </div>
            {conditions.map((condition, i) => {
              const field = condition.field.startsWith("custom_fields.")
                ? "custom_fields"
                : condition.field;
              const change = (patch: Partial<Condition>) =>
                setConditions(conditions.map((c, index) => (index === i ? { ...c, ...patch } : c)));
              return (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <select
                    aria-label="Condition field"
                    className={inputClass}
                    value={field}
                    onChange={(e) =>
                      change({
                        field:
                          e.target.value === "custom_fields" ? "custom_fields." : e.target.value,
                      })
                    }
                  >
                    {conditionFieldsFor(trigger).map((item) => (
                      <option key={item} value={item}>
                        {item === "custom_fields" ? "Custom field" : item.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Condition operator"
                    className={inputClass}
                    value={condition.operator}
                    onChange={(e) => change({ operator: e.target.value })}
                  >
                    {["equals", "not_equals", "contains", "greater_than", "less_than"].map((op) => (
                      <option key={op}>{op}</option>
                    ))}
                  </select>
                  <div className="grid gap-2">
                    {field === "custom_fields" && (
                      <input
                        required
                        aria-label="Custom field key"
                        className={inputClass}
                        value={condition.field.slice("custom_fields.".length)}
                        onChange={(e) =>
                          change({
                            field: `custom_fields.${e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9_]/g, "")
                              .slice(0, 40)}`,
                          })
                        }
                        placeholder="Field key"
                      />
                    )}
                    {condition.field === "stage_id" ? (
                      <select
                        required
                        aria-label="Condition value"
                        className={inputClass}
                        value={condition.value}
                        onChange={(e) => change({ value: e.target.value })}
                      >
                        <option value="">Choose stage</option>
                        {(stages.data ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : condition.field === "owner_id" ? (
                      <select
                        required
                        aria-label="Condition value"
                        className={inputClass}
                        value={condition.value}
                        onChange={(e) => change({ value: e.target.value })}
                      >
                        <option value="">Choose employee</option>
                        {(members.data ?? []).map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.user_id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    ) : condition.field === "assigned_team_id" ? (
                      <select
                        required
                        aria-label="Condition value"
                        className={inputClass}
                        value={condition.value}
                        onChange={(e) => change({ value: e.target.value })}
                      >
                        <option value="">Choose team</option>
                        {(teams.data ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    ) : condition.field === "status" ? (
                      <select
                        required
                        aria-label="Condition value"
                        className={inputClass}
                        value={condition.value}
                        onChange={(e) => change({ value: e.target.value })}
                      >
                        <option value="">Choose status</option>
                        {statusOptions(trigger, leadStatuses.data ?? defaultLeadStatusOptions).map(
                          (status) => (
                            <option key={status.status_key} value={status.status_key}>
                              {status.label}
                            </option>
                          ),
                        )}
                      </select>
                    ) : (
                      <input
                        required
                        aria-label="Condition value"
                        type={condition.field === "amount" ? "number" : "text"}
                        className={inputClass}
                        value={condition.value}
                        onChange={(e) => change({ value: e.target.value })}
                        placeholder={condition.field === "amount" ? "Deal value" : "Value"}
                      />
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Remove condition"
                    onClick={() => setConditions(conditions.filter((_, index) => index !== i))}
                  >
                    ×
                  </Button>
                </div>
              );
            })}
          </section>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Actions</h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActions([...actions, newAction()])}
              >
                <Plus className="mr-1 size-3" />
                Add action
              </Button>
            </div>
            {actions.map((action, i) => (
              <div
                key={i}
                className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2"
              >
                <label className="grid gap-1 text-sm font-medium">
                  Action
                  <select
                    className={inputClass}
                    value={action.type}
                    onChange={(e) =>
                      setActions(
                        actions.map((a, index) =>
                          index === i ? { ...a, type: e.target.value } : a,
                        ),
                      )
                    }
                  >
                    {actionsFor(trigger).map((type) => (
                      <option key={type} value={type}>
                        {type.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                {action.type === "assign_employee" || action.type === "send_notification" ? (
                  <label className="grid gap-1 text-sm font-medium">
                    Employee
                    <select
                      required={action.type === "assign_employee"}
                      className={inputClass}
                      value={action.user_id}
                      onChange={(e) =>
                        setActions(
                          actions.map((a, index) =>
                            index === i ? { ...a, user_id: e.target.value } : a,
                          ),
                        )
                      }
                    >
                      <option value="">
                        {action.type === "send_notification"
                          ? "Use record owner"
                          : "Choose employee"}
                      </option>
                      {(members.data ?? []).map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.user_id} · {m.role}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {action.type === "assign_team" && (
                  <label className="grid gap-1 text-sm font-medium">
                    Team
                    <select
                      required
                      className={inputClass}
                      value={action.team_id}
                      onChange={(e) =>
                        setActions(
                          actions.map((a, index) =>
                            index === i ? { ...a, team_id: e.target.value } : a,
                          ),
                        )
                      }
                    >
                      <option value="">Choose team</option>
                      {(teams.data ?? []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {action.type === "update_stage" && (
                  <label className="grid gap-1 text-sm font-medium">
                    New stage
                    <select
                      required
                      className={inputClass}
                      value={action.stage_id}
                      onChange={(e) =>
                        setActions(
                          actions.map((a, index) =>
                            index === i ? { ...a, stage_id: e.target.value } : a,
                          ),
                        )
                      }
                    >
                      <option value="">Choose stage</option>
                      {(stages.data ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {["update_status", "add_tag"].includes(action.type) && (
                  <label className="grid gap-1 text-sm font-medium">
                    Value
                    {action.type === "update_status" ? (
                      <select
                        required
                        className={inputClass}
                        value={action.value}
                        onChange={(e) =>
                          setActions(
                            actions.map((a, index) =>
                              index === i ? { ...a, value: e.target.value } : a,
                            ),
                          )
                        }
                      >
                        <option value="">Choose status</option>
                        {statusOptions(trigger, leadStatuses.data ?? defaultLeadStatusOptions).map(
                          (status) => (
                            <option key={status.status_key} value={status.status_key}>
                              {status.label}
                            </option>
                          ),
                        )}
                      </select>
                    ) : (
                      <input
                        required
                        className={inputClass}
                        value={action.value}
                        onChange={(e) =>
                          setActions(
                            actions.map((a, index) =>
                              index === i ? { ...a, value: e.target.value } : a,
                            ),
                          )
                        }
                        placeholder="priority"
                      />
                    )}
                  </label>
                )}
                {[
                  "create_task",
                  "create_reminder",
                  "record_activity",
                  "send_notification",
                ].includes(action.type) && (
                  <>
                    <label className="grid gap-1 text-sm font-medium">
                      Subject
                      <input
                        required
                        maxLength={180}
                        className={inputClass}
                        value={action.subject}
                        onChange={(e) =>
                          setActions(
                            actions.map((a, index) =>
                              index === i ? { ...a, subject: e.target.value } : a,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">
                      Details
                      <input
                        maxLength={1000}
                        className={inputClass}
                        value={action.body}
                        onChange={(e) =>
                          setActions(
                            actions.map((a, index) =>
                              index === i ? { ...a, body: e.target.value } : a,
                            ),
                          )
                        }
                      />
                    </label>
                  </>
                )}
                {["create_task", "create_reminder"].includes(action.type) && (
                  <label className="grid gap-1 text-sm font-medium">
                    Due in days
                    <input
                      type="number"
                      min="0"
                      max="365"
                      className={inputClass}
                      value={action.due_in_days}
                      onChange={(e) =>
                        setActions(
                          actions.map((a, index) =>
                            index === i ? { ...a, due_in_days: e.target.value } : a,
                          ),
                        )
                      }
                    />
                  </label>
                )}
                <div className="flex items-end justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={actions.length === 1}
                    onClick={() => setActions(actions.filter((_, index) => index !== i))}
                  >
                    Remove action
                  </Button>
                </div>
              </div>
            ))}
          </section>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save rule"}</Button>
          </div>
        </form>
      )}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <header className="flex items-center gap-3 border-b p-5">
          <Workflow className="size-5 text-violet-700" />
          <div>
            <h2 className="font-semibold">Rules</h2>
            <p className="text-xs text-slate-500">
              {canManage
                ? `${rules.data?.length ?? 0} configured`
                : "Administrator access required"}
            </p>
          </div>
        </header>
        {rules.data?.length ? (
          <div className="divide-y">
            {rules.data.map((rule) => (
              <article key={rule.id} className="flex flex-wrap items-center gap-4 p-4">
                <span
                  className={`grid size-10 place-items-center rounded-xl ${rule.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                >
                  <Activity className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-medium">{rule.name}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {triggers.find((t) => t.value === rule.trigger_event)?.label} ·{" "}
                    {rule.conditions.length} condition(s) · {rule.actions.length} action(s)
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs ${rule.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}
                >
                  {rule.is_active ? "Active" : "Paused"}
                </span>
                {canManage && (
                  <Button
                    variant="outline"
                    aria-label={`${rule.is_active ? "Deactivate" : "Activate"} ${rule.name}`}
                    onClick={() => void updateRule(rule, { is_active: !rule.is_active })}
                  >
                    <Power className="mr-2 size-4" />
                    {rule.is_active ? "Pause" : "Activate"}
                  </Button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-slate-500">
            {canManage
              ? "No rules yet. Add a rule to automate repetitive CRM work."
              : "Rule configuration is restricted to CRM administrators."}
          </p>
        )}
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <header className="border-b p-5">
          <h2 className="font-semibold">Execution history</h2>
          <p className="mt-1 text-xs text-slate-500">Latest 100 attempts for this organisation</p>
        </header>
        {history.data?.length ? (
          <div className="divide-y">
            {history.data.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center gap-3 p-4">
                <span
                  className={`grid size-9 place-items-center rounded-lg ${run.status === "succeeded" ? "bg-emerald-50 text-emerald-700" : run.status === "failed" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}
                >
                  {run.status === "failed" ? (
                    <CircleAlert className="size-4" />
                  ) : (
                    <Activity className="size-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {rules.data?.find((r) => r.id === run.rule_id)?.name ?? "Automation rule"}{" "}
                    <span className="font-normal text-slate-500">· {run.trigger_event}</span>
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {run.error_message ?? `${run.subject_type} · ${run.subject_id}`}
                  </p>
                </div>
                <time className="text-xs text-slate-500" dateTime={run.started_at}>
                  {new Date(run.started_at).toLocaleString()}
                </time>
                <span className="text-xs capitalize text-slate-600">{run.status}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-slate-500">
            {canManage
              ? "Executions will appear here when a matching CRM record changes."
              : "Automation history is restricted to CRM administrators."}
          </p>
        )}
      </section>
      <p className="rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-600">
        Record-change triggers run in the database. Overdue tasks are checked when a CRM manager
        selects “Process overdue tasks”; schedule this RPC from a trusted Supabase scheduler to run
        it automatically.
      </p>
    </main>
  );
}
