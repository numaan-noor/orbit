import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, Check, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import {
  renderCrmEmailTemplate,
  type CrmEmailTemplateValues,
} from "@/features/crm/email-templates";
import {
  useCrmLeads,
  useCrmMembershipRole,
  useCrmOpportunities,
  useCrmTable,
} from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Activity = {
  id: string;
  activity_type: string;
  subject: string;
  body: string;
  starts_at: string | null;
  due_at: string | null;
  completed_at: string | null;
  priority: string;
  lead_id: string | null;
  contact_id: string | null;
  account_id: string | null;
  opportunity_id: string | null;
  created_at: string;
};
type View = "month" | "week" | "day";
type Entity = {
  id: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  email?: string | null;
  company?: string | null;
  job_title?: string | null;
  crm_accounts?: { name: string } | null;
};
type EmailTemplate = { id: string; name: string; subject: string; body: string };
type ActivityTypeOption = {
  type_key: string;
  label: string;
  position: number;
  is_system: boolean;
  is_active: boolean;
};
const key = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const startOfWeek = (date: Date) => {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - result.getDay());
  return result;
};
const plusDays = (date: Date, count: number) => {
  const result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
};
const localDateTime = (date: Date) =>
  `${key(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";

export default function CalendarPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const organisationId = activeOrganisation?.id;
  const cache = useQueryClient();
  const [cursor, setCursor] = useState(() => new Date());
  const [view, setView] = useState<View>("month");
  const [typeFilter, setTypeFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [activityType, setActivityType] = useState("meeting");
  const [startsAt, setStartsAt] = useState(() => localDateTime(new Date()));
  const [priority, setPriority] = useState("normal");
  const [linkKind, setLinkKind] = useState("lead");
  const [linkedId, setLinkedId] = useState("");
  const [emailTemplateId, setEmailTemplateId] = useState("");
  const [errorText, setErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const [newTypeLabel, setNewTypeLabel] = useState("");
  const [typeManagerError, setTypeManagerError] = useState("");
  const crmRole = useCrmMembershipRole(organisationId, user?.id);
  const isOrgAdmin = memberships.some(
    (item) => item.organisation_id === organisationId && ["owner", "admin"].includes(item.role),
  );
  const canManageActivityTypes =
    isOrgAdmin || ["crm_admin", "sales_manager"].includes(crmRole.data ?? "");
  const leads = useCrmLeads(organisationId, "", "all");
  const contacts = useCrmTable<Entity>("crm_contacts", organisationId);
  const accounts = useCrmTable<Entity>("crm_accounts", organisationId);
  const opportunities = useCrmOpportunities(organisationId);
  const emailTemplates = useQuery({
    queryKey: ["crm-email-templates-active", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_email_templates")
        .select("id,name,subject,body")
        .eq("organisation_id", organisationId)
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []) as EmailTemplate[];
    },
  });
  const activityTypesQuery = useQuery({
    queryKey: ["crm-activity-types", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_activity_types")
        .select("type_key,label,position,is_system,is_active")
        .eq("organisation_id", organisationId)
        .order("position");
      if (error) throw error;
      return (data ?? []) as ActivityTypeOption[];
    },
  });
  const spanStart = useMemo(
    () =>
      view === "month"
        ? startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1))
        : view === "week"
          ? startOfWeek(cursor)
          : new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()),
    [cursor, view],
  );
  const spanEnd = useMemo(
    () =>
      view === "month"
        ? plusDays(startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0)), 7)
        : plusDays(spanStart, view === "week" ? 7 : 1),
    [cursor, spanStart, view],
  );
  const activities = useQuery({
    queryKey: ["crm-calendar", organisationId, key(spanStart), key(spanEnd)],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const start = spanStart.toISOString(),
        end = spanEnd.toISOString();
      const [byStart, byDue] = await Promise.all([
        supabase
          .from("crm_activities")
          .select(
            "id,activity_type,subject,body,starts_at,due_at,completed_at,priority,lead_id,contact_id,account_id,opportunity_id,created_at",
          )
          .eq("organisation_id", organisationId)
          .gte("starts_at", start)
          .lt("starts_at", end)
          .order("starts_at")
          .limit(500),
        supabase
          .from("crm_activities")
          .select(
            "id,activity_type,subject,body,starts_at,due_at,completed_at,priority,lead_id,contact_id,account_id,opportunity_id,created_at",
          )
          .eq("organisation_id", organisationId)
          .gte("due_at", start)
          .lt("due_at", end)
          .order("due_at")
          .limit(500),
      ]);
      if (byStart.error) throw byStart.error;
      if (byDue.error) throw byDue.error;
      return [
        ...new Map(
          [...(byStart.data ?? []), ...(byDue.data ?? [])].map((activity) => [
            activity.id,
            activity as Activity,
          ]),
        ).values(),
      ];
    },
  });
  const daySlots = useMemo(
    () =>
      view === "month"
        ? Array.from(
            { length: Math.round((spanEnd.getTime() - spanStart.getTime()) / 86400000) },
            (_, index) => plusDays(spanStart, index),
          )
        : view === "week"
          ? Array.from({ length: 7 }, (_, index) => plusDays(spanStart, index))
          : [spanStart],
    [spanEnd, spanStart, view],
  );
  const visibleActivities = (activities.data ?? []).filter(
    (activity) => typeFilter === "all" || activity.activity_type === typeFilter,
  );
  const activityTypes = activityTypesQuery.data ?? [];
  const activeActivityTypes = activityTypes.filter((activityType) => activityType.is_active);
  const activityTypeLabel = (typeKey: string) =>
    activityTypes.find((activityType) => activityType.type_key === typeKey)?.label ?? typeKey;
  const entityChoices: Entity[] =
    linkKind === "lead"
      ? (leads.data?.rows ?? []).map((lead) => ({
          id: lead.id,
          name: `${lead.first_name} ${lead.last_name}`,
          first_name: lead.first_name,
          last_name: lead.last_name,
          email: lead.email,
          company: lead.company,
          job_title: lead.job_title,
        }))
      : linkKind === "contact"
        ? (contacts.data ?? [])
        : linkKind === "account"
          ? (accounts.data ?? [])
          : (opportunities.data ?? []).map((item) => ({ id: item.id, name: item.title }));
  function fillEmailTemplate(templateId: string, recordId = linkedId) {
    setEmailTemplateId(templateId);
    const template = emailTemplates.data?.find((item) => item.id === templateId);
    const entity = entityChoices.find((item) => item.id === recordId);
    if (!template) return;
    const values: CrmEmailTemplateValues = {
      first_name: entity?.first_name,
      last_name: entity?.last_name,
      email: entity?.email,
      company:
        entity?.company ??
        entity?.crm_accounts?.name ??
        (linkKind === "account" ? entity?.name : null),
      job_title: entity?.job_title,
      account_name: entity?.crm_accounts?.name ?? (linkKind === "account" ? entity?.name : null),
    };
    setSubject(renderCrmEmailTemplate(template.subject, values));
    setBody(renderCrmEmailTemplate(template.body, values));
  }
  const titleForDay = (date: Date) =>
    new Intl.DateTimeFormat(
      "en-IN",
      view === "day"
        ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
        : { weekday: "short", day: "numeric", month: "short" },
    ).format(date);
  function move(amount: number) {
    if (view === "month") setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + amount, 1));
    else setCursor(plusDays(cursor, amount * (view === "week" ? 7 : 1)));
  }
  function startCreate(date = cursor) {
    const selected = new Date(date);
    selected.setHours(10, 0, 0, 0);
    setStartsAt(localDateTime(selected));
    setSubject("");
    setBody("");
    setActivityType("meeting");
    setLinkKind("lead");
    setLinkedId("");
    setEmailTemplateId("");
    setPriority("normal");
    setErrorText("");
    setFormOpen(true);
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !organisationId || !user) return;
    if (!linkedId) {
      setErrorText("Choose a related CRM record for this calendar activity.");
      return;
    }
    setSaving(true);
    setErrorText("");
    const linked = {
      lead_id: null as string | null,
      contact_id: null as string | null,
      account_id: null as string | null,
      opportunity_id: null as string | null,
    };
    if (linkKind === "lead") linked.lead_id = linkedId;
    else if (linkKind === "contact") linked.contact_id = linkedId;
    else if (linkKind === "account") linked.account_id = linkedId;
    else linked.opportunity_id = linkedId;
    const timestamp = startsAt ? new Date(startsAt).toISOString() : null;
    const { error } = await supabase.from("crm_activities").insert({
      organisation_id: organisationId,
      activity_type: activityType,
      subject: subject.trim(),
      body: body.trim(),
      starts_at: activityType === "task" ? null : timestamp,
      due_at: timestamp,
      priority,
      assigned_to: user.id,
      created_by: user.id,
      ...linked,
    });
    if (error) setErrorText(error.message);
    else {
      setFormOpen(false);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["crm-calendar", organisationId] }),
        cache.invalidateQueries({ queryKey: ["crm_activities", organisationId] }),
      ]);
    }
    setSaving(false);
  }
  async function addActivityType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !organisationId || !user || !canManageActivityTypes) return;
    setTypeManagerError("");
    const label = newTypeLabel.trim();
    const typeKey = label
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);
    if (!typeKey) {
      setTypeManagerError("Use a type name with at least one English letter or number.");
      return;
    }
    const position =
      Math.max(-1, ...activityTypes.map((activityType) => activityType.position)) + 1;
    if (position > 999) {
      setTypeManagerError("This organisation has reached the maximum number of activity types.");
      return;
    }
    const { error } = await supabase.from("crm_activity_types").insert({
      organisation_id: organisationId,
      type_key: typeKey,
      label,
      position,
      created_by: user.id,
    });
    if (error) setTypeManagerError(error.message);
    else {
      setNewTypeLabel("");
      await cache.invalidateQueries({ queryKey: ["crm-activity-types", organisationId] });
    }
  }
  async function toggleActivityType(activityType: ActivityTypeOption) {
    if (!supabase || !organisationId || !canManageActivityTypes || activityType.is_system) return;
    setTypeManagerError("");
    const { error } = await supabase
      .from("crm_activity_types")
      .update({ is_active: !activityType.is_active })
      .eq("organisation_id", organisationId)
      .eq("type_key", activityType.type_key);
    if (error) setTypeManagerError(error.message);
    else await cache.invalidateQueries({ queryKey: ["crm-activity-types", organisationId] });
  }
  async function complete(activity: Activity) {
    if (!supabase || !organisationId) return;
    const { error } = await supabase
      .from("crm_activities")
      .update({ completed_at: new Date().toISOString() })
      .eq("organisation_id", organisationId)
      .eq("id", activity.id);
    if (error) setErrorText(error.message);
    else await cache.invalidateQueries({ queryKey: ["crm-calendar", organisationId] });
  }
  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure Supabase to load the organisation calendar."
      />
    );
  if (
    activities.isLoading ||
    leads.isLoading ||
    contacts.isLoading ||
    accounts.isLoading ||
    opportunities.isLoading ||
    emailTemplates.isLoading ||
    activityTypesQuery.isLoading ||
    crmRole.isLoading
  )
    return <LoadingState label="Loading CRM calendar" />;
  if (
    activities.error ||
    leads.error ||
    contacts.error ||
    accounts.error ||
    opportunities.error ||
    emailTemplates.error ||
    activityTypesQuery.error
  )
    return (
      <ErrorState
        title="Calendar could not be loaded"
        message={
          (
            activities.error ??
            leads.error ??
            contacts.error ??
            accounts.error ??
            opportunities.error ??
            emailTemplates.error ??
            activityTypesQuery.error
          )?.message
        }
        onRetry={() => {
          void activities.refetch();
          void leads.refetch();
          void contacts.refetch();
          void accounts.refetch();
          void opportunities.refetch();
          void emailTemplates.refetch();
          void activityTypesQuery.refetch();
        }}
      />
    );
  const rangeTitle =
    view === "month"
      ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(cursor)
      : view === "week"
        ? `${titleForDay(spanStart)} – ${titleForDay(plusDays(spanEnd, -1))}`
        : titleForDay(cursor);
  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
            ORBIT CRM
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-2 text-sm text-slate-500">
            Meetings, calls, tasks and follow-ups in your CRM workspace.
          </p>
        </div>
        <div className="flex gap-2">
          {canManageActivityTypes && (
            <Button
              variant="outline"
              onClick={() => {
                setTypeManagerError("");
                setTypeManagerOpen(true);
              }}
            >
              Manage activity types
            </Button>
          )}
          <Button onClick={() => startCreate(cursor)}>
            <Plus className="mr-2 size-4" />
            New activity
          </Button>
        </div>
      </header>
      {errorText && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errorText}
        </p>
      )}
      <ModalDialog
        open={typeManagerOpen}
        onClose={() => setTypeManagerOpen(false)}
        labelledBy="activity-type-manager-title"
        className="max-w-lg"
      >
        <section>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="activity-type-manager-title" className="text-xl font-semibold">
                Activity types
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Add types for this organisation. System types stay protected for CRM workflows.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => setTypeManagerOpen(false)}>
              Close
            </Button>
          </div>
          <form onSubmit={(event) => void addActivityType(event)} className="mt-5 flex gap-2">
            <input
              required
              minLength={2}
              maxLength={60}
              className={field}
              placeholder="e.g. Site inspection"
              value={newTypeLabel}
              onChange={(event) => setNewTypeLabel(event.target.value)}
            />
            <Button type="submit">Add type</Button>
          </form>
          {typeManagerError && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {typeManagerError}
            </p>
          )}
          <ul className="mt-4 divide-y divide-slate-100">
            {activityTypes.map((activityTypeOption) => (
              <li
                key={activityTypeOption.type_key}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-medium">
                    {activityTypeOption.label}
                    {activityTypeOption.is_system && (
                      <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs text-violet-800">
                        System
                      </span>
                    )}
                    {!activityTypeOption.is_active && (
                      <span className="ml-2 text-xs text-slate-500">Inactive</span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{activityTypeOption.type_key}</p>
                </div>
                {!activityTypeOption.is_system && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void toggleActivityType(activityTypeOption)}
                  >
                    {activityTypeOption.is_active ? "Deactivate" : "Reactivate"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </ModalDialog>
      {formOpen && (
        <form
          onSubmit={(event) => void create(event)}
          className="grid gap-3 rounded-2xl border border-violet-200 bg-violet-50/40 p-5 md:grid-cols-2"
        >
          <label className="grid gap-1 text-xs font-medium">
            Subject
            <input
              required
              maxLength={180}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              className={field}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Type
            <select
              className={field}
              value={activityType}
              onChange={(event) => setActivityType(event.target.value)}
            >
              {activeActivityTypes.map((type) => (
                <option key={type.type_key} value={type.type_key}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          {activityType === "email" && (
            <>
              <label className="grid gap-1 text-xs font-medium md:col-span-2">
                Email template
                <select
                  className={field}
                  value={emailTemplateId}
                  disabled={!linkedId}
                  onChange={(event) => fillEmailTemplate(event.target.value)}
                >
                  <option value="">Write without a template</option>
                  {emailTemplates.data?.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
                <span className="font-normal text-slate-500">
                  Choose the related record first. This creates an email log only; no message is
                  sent.
                </span>
              </label>
              {emailTemplateId && (
                <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900 md:col-span-2">
                  Template content is filled into the subject and notes. Saving records an email
                  activity; delivery is not configured.
                </p>
              )}
            </>
          )}
          <label className="grid gap-1 text-xs font-medium">
            Date and time
            <input
              required
              type="datetime-local"
              className={field}
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Priority
            <select
              className={field}
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              {["low", "normal", "high", "urgent"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Related record type
            <select
              className={field}
              value={linkKind}
              onChange={(event) => {
                setLinkKind(event.target.value);
                setLinkedId("");
                setEmailTemplateId("");
                setSubject("");
                setBody("");
              }}
            >
              {["lead", "contact", "account", "opportunity"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Related record
            <select
              required
              className={field}
              value={linkedId}
              onChange={(event) => {
                const recordId = event.target.value;
                setLinkedId(recordId);
                if (emailTemplateId) fillEmailTemplate(emailTemplateId, recordId);
              }}
            >
              <option value="">Select a {linkKind}</option>
              {entityChoices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name ?? `${item.first_name ?? ""} ${item.last_name ?? ""}`}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium md:col-span-2">
            Notes
            <textarea
              maxLength={10000}
              rows={3}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className="rounded-lg border border-slate-200 p-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving}>{saving ? "Saving…" : "Save activity"}</Button>
          </div>
        </form>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2">
          <Button variant="outline" aria-label="Previous period" onClick={() => move(-1)}>
            <ArrowLeft className="size-4" />
          </Button>
          <Button variant="outline" onClick={() => setCursor(new Date())}>
            Today
          </Button>
          <Button variant="outline" aria-label="Next period" onClick={() => move(1)}>
            <ArrowRight className="size-4" />
          </Button>
          <h2 className="ml-2 min-w-40 font-semibold">{rangeTitle}</h2>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Filter activities by type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className={field + " w-36"}
          >
            <option value="all">All activity types</option>
            {activityTypes.map((type) => (
              <option key={type.type_key} value={type.type_key}>
                {type.label}
                {!type.is_active ? " (inactive)" : ""}
              </option>
            ))}
          </select>
          <div className="flex rounded-lg bg-slate-100 p-1">
            {(["day", "week", "month"] as View[]).map((option) => (
              <button
                key={option}
                onClick={() => setView(option)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${view === option ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      </div>
      {view === "month" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid grid-cols-7 border-b bg-slate-50">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="p-3 text-center text-xs font-semibold text-slate-500">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {daySlots.map((day) => {
              const items = visibleActivities.filter(
                (activity) =>
                  key(new Date(activity.starts_at ?? activity.due_at ?? activity.created_at)) ===
                  key(day),
              );
              const outside = day.getMonth() !== cursor.getMonth();
              return (
                <div
                  key={key(day)}
                  className={`min-h-32 border-b border-r p-2 ${outside ? "bg-slate-50/70" : "bg-white"}`}
                >
                  <button
                    onClick={() => {
                      setCursor(day);
                      setView("day");
                    }}
                    className={`mb-1 grid size-7 place-items-center rounded-full text-xs ${key(day) === key(new Date()) ? "bg-violet-600 font-semibold text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    {day.getDate()}
                  </button>
                  <button
                    aria-label={`Add activity on ${key(day)}`}
                    onClick={() => startCreate(day)}
                    className="float-right rounded p-1 text-slate-400 hover:bg-violet-50 hover:text-violet-700"
                  >
                    <Plus className="size-3.5" />
                  </button>
                  <div className="space-y-1">
                    {items.slice(0, 3).map((item) => (
                      <button
                        key={item.id}
                        onClick={() => {
                          setCursor(day);
                          setView("day");
                        }}
                        className={`block w-full truncate rounded px-1.5 py-1 text-left text-[11px] ${item.completed_at ? "bg-emerald-50 text-emerald-800" : "bg-violet-50 text-violet-900"}`}
                      >
                        {item.subject}
                      </button>
                    ))}
                    {items.length > 3 && (
                      <p className="px-1 text-[10px] text-slate-400">+{items.length - 3} more</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`grid gap-3 ${view === "week" ? "md:grid-cols-7" : "grid-cols-1"}`}>
          {daySlots.map((day) => (
            <article
              key={key(day)}
              className="min-h-56 overflow-hidden rounded-2xl border border-slate-200 bg-white"
            >
              <header className="flex items-center justify-between border-b bg-slate-50 px-4 py-3">
                <button
                  className="text-sm font-semibold hover:text-violet-700"
                  onClick={() => {
                    setCursor(day);
                    setView("day");
                  }}
                >
                  {titleForDay(day)}
                </button>
                <button
                  aria-label={`Add activity on ${key(day)}`}
                  onClick={() => startCreate(day)}
                  className="rounded p-1 text-slate-500 hover:bg-violet-100"
                >
                  <Plus className="size-4" />
                </button>
              </header>
              <div className="space-y-2 p-3">
                {visibleActivities
                  .filter(
                    (activity) =>
                      key(
                        new Date(activity.starts_at ?? activity.due_at ?? activity.created_at),
                      ) === key(day),
                  )
                  .map((activity) => (
                    <div key={activity.id} className="rounded-lg border border-slate-100 p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-violet-700">
                        {activityTypeLabel(activity.activity_type)}
                        {activity.starts_at &&
                          ` · ${new Intl.DateTimeFormat("en-IN", { timeStyle: "short" }).format(new Date(activity.starts_at))}`}
                      </p>
                      <p className="mt-1 text-sm font-medium">{activity.subject}</p>
                      {activity.body && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{activity.body}</p>
                      )}
                      {!activity.completed_at && (
                        <button
                          onClick={() => void complete(activity)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-emerald-700"
                        >
                          <Check className="size-3.5" />
                          Mark complete
                        </button>
                      )}
                    </div>
                  ))}
                {visibleActivities.every(
                  (activity) =>
                    key(new Date(activity.starts_at ?? activity.due_at ?? activity.created_at)) !==
                    key(day),
                ) && (
                  <p className="py-5 text-center text-xs text-slate-400">No scheduled activities</p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="flex items-center gap-2 text-xs text-slate-400">
        <CalendarDays className="size-4" />
        Events are filtered by your CRM permissions and organisation access.
      </p>
    </section>
  );
}
