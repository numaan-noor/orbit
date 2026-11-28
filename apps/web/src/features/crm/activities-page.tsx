import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import {
  useCrmActivityCounts,
  useCrmLeads,
  useCrmMembershipRole,
  useCrmOpportunities,
  useCrmPagedActivities,
  useCrmTable,
} from "@/features/crm/crm-queries";
import { supabase } from "@/lib/supabase";

type Activity = {
  id: string;
  activity_type: string;
  subject: string;
  body: string;
  due_at: string | null;
  completed_at: string | null;
  priority: string;
  recurrence_frequency: "none" | "daily" | "weekly" | "monthly";
  recurrence_end_at: string | null;
  recurrence_index: number;
  lead_id: string | null;
  assigned_to: string | null;
  created_by: string;
  created_at: string;
};
const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
export default function ActivitiesPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const [page, setPage] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const [highlightedId, setHighlightedId] = useState("");
  const recordParam = searchParams.get("record");
  const activities = useCrmPagedActivities<Activity>(activeOrganisation?.id, page);
  const counts = useCrmActivityCounts(activeOrganisation?.id);
  const leads = useCrmLeads(activeOrganisation?.id, "", "all");
  const contacts = useCrmTable<{
    id: string;
    first_name: string;
    last_name: string;
    email: string | null;
  }>("crm_contacts", activeOrganisation?.id);
  const accounts = useCrmTable<{ id: string; name: string }>(
    "crm_accounts",
    activeOrganisation?.id,
  );
  const opportunities = useCrmOpportunities(activeOrganisation?.id);
  const crmRole = useCrmMembershipRole(activeOrganisation?.id, user?.id);
  const isOrgAdmin = memberships.some(
    (item) =>
      item.organisation_id === activeOrganisation?.id && ["owner", "admin"].includes(item.role),
  );
  const canCreateActivities =
    isOrgAdmin ||
    ["crm_admin", "sales_manager", "sales_representative", "support_agent"].includes(
      crmRole.data ?? "",
    );
  const canAssign = isOrgAdmin || ["crm_admin", "sales_manager"].includes(crmRole.data ?? "");
  const members = useQuery({
    queryKey: ["crm-task-assignees", activeOrganisation?.id],
    enabled: Boolean(activeOrganisation?.id && canAssign && supabase),
    queryFn: async () => {
      if (!supabase || !activeOrganisation) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_memberships")
        .select("user_id")
        .eq("organisation_id", activeOrganisation.id)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as { user_id: string }[];
    },
  });
  const client = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [leadId, setLeadId] = useState("");
  const [relatedType, setRelatedType] = useState<"lead" | "contact" | "account" | "opportunity">(
    "lead",
  );
  const [assigneeId, setAssigneeId] = useState("");
  const [priority, setPriority] = useState("normal");
  const [recurrenceFrequency, setRecurrenceFrequency] =
    useState<Activity["recurrence_frequency"]>("none");
  const [recurrenceEndAt, setRecurrenceEndAt] = useState("");
  const [errorText, setErrorText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!recordParam) return;
    setHighlightedId(recordParam);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("record");
        return next;
      },
      { replace: true },
    );
  }, [recordParam, setSearchParams]);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !user) return;
    setErrorText("");
    setBusy(true);
    const related = {
      lead_id: null as string | null,
      contact_id: null as string | null,
      account_id: null as string | null,
      opportunity_id: null as string | null,
    };
    if (relatedType === "lead") related.lead_id = leadId;
    if (relatedType === "contact") related.contact_id = leadId;
    if (relatedType === "account") related.account_id = leadId;
    if (relatedType === "opportunity") related.opportunity_id = leadId;
    const { error } = await supabase.from("crm_activities").insert({
      organisation_id: activeOrganisation.id,
      activity_type: "task",
      subject: subject.trim(),
      body: body.trim(),
      due_at: dueAt ? new Date(dueAt).toISOString() : null,
      priority,
      recurrence_frequency: recurrenceFrequency,
      recurrence_end_at:
        recurrenceFrequency !== "none" && recurrenceEndAt
          ? new Date(recurrenceEndAt).toISOString()
          : null,
      ...related,
      assigned_to: canAssign ? assigneeId || user.id : user.id,
      created_by: user.id,
    });
    if (error) setErrorText(error.message);
    else {
      setSubject("");
      setBody("");
      setDueAt("");
      setLeadId("");
      setRecurrenceFrequency("none");
      setRecurrenceEndAt("");
      setFormOpen(false);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["crm_activities", activeOrganisation.id] }),
        client.invalidateQueries({ queryKey: ["crm-activity-counts", activeOrganisation.id] }),
      ]);
    }
    setBusy(false);
  }
  async function complete(activity: Activity) {
    if (!supabase || !activeOrganisation) return;
    const { error } = await supabase
      .from("crm_activities")
      .update({ completed_at: new Date().toISOString() })
      .eq("id", activity.id)
      .eq("organisation_id", activeOrganisation.id);
    if (error) setErrorText(error.message);
    else {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["crm_activities", activeOrganisation.id] }),
        client.invalidateQueries({ queryKey: ["crm-activity-counts", activeOrganisation.id] }),
      ]);
    }
  }
  if (
    activities.isLoading ||
    counts.isLoading ||
    leads.isLoading ||
    contacts.isLoading ||
    accounts.isLoading ||
    opportunities.isLoading ||
    crmRole.isLoading ||
    members.isLoading
  )
    return <LoadingState label="Loading CRM activities" />;
  if (
    activities.error ||
    counts.error ||
    leads.error ||
    contacts.error ||
    accounts.error ||
    opportunities.error ||
    crmRole.error ||
    members.error
  )
    return (
      <ErrorState
        title="Activities could not be loaded"
        message={
          (
            activities.error ??
            counts.error ??
            leads.error ??
            contacts.error ??
            accounts.error ??
            opportunities.error ??
            crmRole.error ??
            members.error
          )?.message
        }
        onRetry={() => {
          void activities.refetch();
          void counts.refetch();
          void leads.refetch();
          void contacts.refetch();
          void accounts.refetch();
          void opportunities.refetch();
          void crmRole.refetch();
          void members.refetch();
        }}
      />
    );
  const rows = activities.data?.rows ?? [];
  const totalCount = activities.data?.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / 25));
  const openCount = counts.data?.open ?? 0;
  const dueToday = counts.data?.dueToday ?? 0;
  const overdue = counts.data?.overdue ?? 0;
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Tasks & activities</h1>
          <p className="mt-2 text-sm text-slate-600">
            Plan and record follow-ups linked to your leads.
          </p>
        </div>
        {canCreateActivities && (
          <Button
            onClick={() => {
              setErrorText("");
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" /> New task
          </Button>
        )}
      </div>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Open tasks", value: openCount },
          { label: "Due today", value: dueToday },
          { label: "Overdue", value: overdue },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold">{item.value}</p>
          </div>
        ))}
      </div>
      {errorText && !formOpen && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-5">
          <h2 className="font-semibold">Activity history</h2>
          <p className="mt-1 text-sm text-slate-500">{totalCount} records · 25 per page</p>
        </div>
        {rows.length ? (
          <div className="divide-y divide-slate-100">
            {rows.map((activity) => (
              <div
                key={activity.id}
                className={`flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5 ${highlightedId === activity.id ? "bg-violet-50" : ""}`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`mt-1 grid size-7 shrink-0 place-items-center rounded-full ${activity.completed_at ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700"}`}
                  >
                    {activity.completed_at ? (
                      <Check className="size-4" />
                    ) : (
                      <span className="size-2 rounded-full bg-current" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`font-medium ${activity.completed_at ? "text-slate-500 line-through" : ""}`}
                    >
                      {activity.subject}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Assigned to{" "}
                      {activity.assigned_to === user?.id
                        ? "you"
                        : (activity.assigned_to?.slice(0, 8) ?? "nobody")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Task · {activity.priority} priority{" "}
                      {activity.recurrence_frequency !== "none" &&
                        ` · Repeats ${activity.recurrence_frequency}`}{" "}
                      {activity.due_at
                        ? `· Due ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(activity.due_at))}`
                        : " · No due date"}
                    </p>
                    {activity.body && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                        {activity.body}
                      </p>
                    )}
                  </div>
                </div>
                {!activity.completed_at &&
                  (isOrgAdmin ||
                    ["crm_admin", "sales_manager"].includes(crmRole.data ?? "") ||
                    activity.assigned_to === user?.id ||
                    activity.created_by === user?.id) && (
                    <Button variant="outline" onClick={() => void complete(activity)}>
                      <Check className="size-4" /> Complete
                    </Button>
                  )}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-12 text-center">
            <p className="font-medium">No activities recorded</p>
            <p className="mt-1 text-sm text-slate-500">
              {canCreateActivities
                ? "Create a follow-up and link it to a lead, contact, account or opportunity."
                : "No activities are available to your account."}
            </p>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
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
        open={formOpen}
        onClose={() => setFormOpen(false)}
        labelledBy="activity-form-title"
        className="max-w-xl"
      >
        <form onSubmit={(e) => void create(e)}>
          <h2 id="activity-form-title" className="text-xl font-semibold">
            Create follow-up task
          </h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">
            Assign follow-ups and link them to any CRM record you can access.
          </p>
          <div className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">
              Task title
              <input
                required
                minLength={1}
                maxLength={180}
                className={field}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Related record type
              <select
                required
                className={field}
                value={relatedType}
                onChange={(e) => {
                  setRelatedType(e.target.value as typeof relatedType);
                  setLeadId("");
                }}
              >
                <option value="lead">Lead</option>
                <option value="contact">Contact</option>
                <option value="account">Account</option>
                <option value="opportunity">Opportunity</option>
              </select>
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Related {relatedType}
              <select
                required
                className={field}
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
              >
                <option value="">Choose a {relatedType}</option>
                {relatedType === "lead" &&
                  leads.data?.rows.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.first_name} {lead.last_name}
                      {lead.company ? ` · ${lead.company}` : ""}
                    </option>
                  ))}
                {relatedType === "contact" &&
                  contacts.data?.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.first_name} {contact.last_name}
                      {contact.email ? ` · ${contact.email}` : ""}
                    </option>
                  ))}
                {relatedType === "account" &&
                  accounts.data?.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                {relatedType === "opportunity" &&
                  opportunities.data?.map((deal) => (
                    <option key={deal.id} value={deal.id}>
                      {deal.title}
                    </option>
                  ))}
              </select>
            </label>
            {canAssign && (
              <label className="block space-y-1.5 text-sm font-medium">
                Assign to employee
                <select
                  className={field}
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                >
                  <option value="">Assign to me</option>
                  {members.data?.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.user_id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">
                Due date and time
                <input
                  type="datetime-local"
                  required={recurrenceFrequency !== "none"}
                  className={field}
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                Repeat
                <select
                  className={field}
                  value={recurrenceFrequency}
                  onChange={(e) =>
                    setRecurrenceFrequency(e.target.value as Activity["recurrence_frequency"])
                  }
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </label>
              {recurrenceFrequency !== "none" && (
                <label className="space-y-1.5 text-sm font-medium">
                  Repeat until (optional)
                  <input
                    type="datetime-local"
                    className={field}
                    value={recurrenceEndAt}
                    onChange={(e) => setRecurrenceEndAt(e.target.value)}
                  />
                </label>
              )}
              <label className="space-y-1.5 text-sm font-medium">
                Priority
                <select
                  className={field}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1.5 text-sm font-medium">
              Notes
              <textarea
                maxLength={10000}
                className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy}>{busy ? "Saving…" : "Create task"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
