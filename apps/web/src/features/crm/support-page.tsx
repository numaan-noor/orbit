import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Plus, TicketCheck } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { useCrmMembershipRole, useCrmTable } from "@/features/crm/crm-queries";
import { supabase } from "@/lib/supabase";
import { RecordAttachments } from "@/features/crm/record-attachments";

type Ticket = {
  id: string;
  ticket_number: number;
  subject: string;
  description: string;
  status: string;
  priority: string;
  category: string;
  due_at: string | null;
  first_response_at: string | null;
  resolved_at: string | null;
  resolution: string;
  created_at: string;
  created_by: string;
  contact_id: string | null;
  assigned_team_id: string | null;
  crm_contacts: {
    first_name: string;
    last_name: string;
    email: string | null;
    opted_out?: boolean;
    communication_preference?: string;
  } | null;
};
type ContactOption = { id: string; first_name: string; last_name: string; email: string | null };
type TeamOption = { id: string; name: string };
type TicketCategory = { id: string; name: string; is_active: boolean };
type Comment = {
  id: string;
  body: string;
  is_internal: boolean;
  created_at: string;
  author_id: string;
};
type TicketResponse = {
  id: string;
  body: string;
  status: "queued" | "sent" | "failed" | "not_sent" | "unknown";
  provider_name: string | null;
  delivery_error: string | null;
  created_at: string;
  sent_at: string | null;
};
type TicketHistory = {
  id: number;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: string;
};
const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm";
const statuses = ["open", "in_progress", "waiting_customer", "escalated", "resolved", "closed"];
const labelStatus = (value: string) =>
  value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const elapsedLabel = (start: string, end: string) => {
  const totalMinutes = Math.max(
    0,
    Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000),
  );
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

export default function SupportPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const client = useQueryClient();
  const contacts = useCrmTable<ContactOption>("crm_contacts", orgId);
  const crmRole = useCrmMembershipRole(orgId, user?.id);
  const membershipRole = memberships.find(
    (membership) => membership.organisation_id === orgId,
  )?.role;
  const canAssignAnyTeam =
    ["owner", "admin"].includes(membershipRole ?? "") ||
    ["crm_admin", "sales_manager"].includes(crmRole.data ?? "");
  const canManageCategories =
    ["owner", "admin"].includes(membershipRole ?? "") || crmRole.data === "crm_admin";
  const categories = useQuery({
    queryKey: ["crm-ticket-categories", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_ticket_categories")
        .select("id,name,is_active")
        .eq("organisation_id", orgId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as TicketCategory[];
    },
  });
  const teams = useQuery({
    queryKey: ["crm-support-teams", orgId, user?.id, canAssignAnyTeam],
    enabled: Boolean(orgId && user?.id && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !user?.id) throw new Error("Supabase is not configured.");
      if (canAssignAnyTeam) {
        const { data, error } = await supabase
          .from("crm_teams")
          .select("id,name")
          .eq("organisation_id", orgId)
          .order("name");
        if (error) throw error;
        return (data ?? []) as TeamOption[];
      }
      const { data: memberships, error: membershipError } = await supabase
        .from("crm_team_members")
        .select("team_id")
        .eq("organisation_id", orgId)
        .eq("user_id", user.id);
      if (membershipError) throw membershipError;
      const teamIds = (memberships ?? []).map((membership) => membership.team_id);
      if (!teamIds.length) return [];
      const { data, error } = await supabase
        .from("crm_teams")
        .select("id,name")
        .eq("organisation_id", orgId)
        .in("id", teamIds)
        .order("name");
      if (error) throw error;
      return (data ?? []) as TeamOption[];
    },
  });
  const [selectedId, setSelectedId] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get("record");
  useEffect(() => {
    if (!recordParam) return;
    setSelectedId(recordParam);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("record");
        return next;
      },
      { replace: true },
    );
  }, [recordParam, setSearchParams]);
  const [createOpen, setCreateOpen] = useState(false);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [contactId, setContactId] = useState("");
  const [assignedTeamId, setAssignedTeamId] = useState("");
  const [priority, setPriority] = useState("normal");
  const [category, setCategory] = useState("General");
  const [dueAt, setDueAt] = useState("");
  const [comment, setComment] = useState("");
  const [responseDraft, setResponseDraft] = useState("");
  const [responseMessage, setResponseMessage] = useState("");
  const [sendingResponse, setSendingResponse] = useState(false);
  const [resolution, setResolution] = useState("");
  const [errorText, setErrorText] = useState("");
  const [busy, setBusy] = useState(false);
  const tickets = useQuery({
    queryKey: ["crm-tickets", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_tickets")
        .select("*,crm_contacts(first_name,last_name,email,opted_out,communication_preference)")
        .eq("organisation_id", orgId)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as unknown as Ticket[];
    },
  });
  const current = tickets.data?.find((ticket) => ticket.id === selectedId);
  useEffect(() => {
    if (current) {
      setResolution(current.resolution ?? "");
    }
  }, [current]);
  const comments = useQuery({
    queryKey: ["crm-ticket-comments", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_ticket_comments")
        .select("*")
        .eq("organisation_id", orgId)
        .eq("ticket_id", selectedId)
        .order("created_at");
      if (error) throw error;
      return ((data ?? []) as Comment[]).filter((item) => item.is_internal);
    },
  });
  const responses = useQuery({
    queryKey: ["crm-ticket-responses", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_ticket_responses")
        .select("id,body,status,provider_name,delivery_error,created_at,sent_at")
        .eq("organisation_id", orgId)
        .eq("ticket_id", selectedId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as TicketResponse[];
    },
  });
  const history = useQuery({
    queryKey: ["crm-ticket-history", orgId, selectedId],
    enabled: Boolean(orgId && selectedId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId || !selectedId) return [];
      const { data, error } = await supabase
        .from("crm_ticket_history")
        .select("id,field_name,old_value,new_value,changed_at")
        .eq("organisation_id", orgId)
        .eq("ticket_id", selectedId)
        .order("changed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as TicketHistory[];
    },
  });
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    setBusy(true);
    setErrorText("");
    const { data, error } = await supabase
      .from("crm_tickets")
      .insert({
        organisation_id: orgId,
        subject: subject.trim(),
        description: description.trim(),
        contact_id: contactId || null,
        priority,
        category: category.trim(),
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
        created_by: user.id,
        assigned_to: user.id,
        assigned_team_id: assignedTeamId || null,
      })
      .select("id")
      .single();
    if (error) setErrorText(error.message);
    else {
      setSubject("");
      setDescription("");
      setContactId("");
      setDueAt("");
      setCategory("General");
      setAssignedTeamId("");
      setCreateOpen(false);
      await client.invalidateQueries({ queryKey: ["crm-tickets", orgId] });
      if (data?.id) setSelectedId(data.id);
    }
    setBusy(false);
  }
  async function updateTicket(
    patch: Partial<Pick<Ticket, "status" | "resolution" | "assigned_team_id" | "category">>,
  ) {
    if (!supabase || !orgId || !current) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_tickets")
      .update(patch)
      .eq("organisation_id", orgId)
      .eq("id", current.id);
    if (error) setErrorText(error.message);
    else {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["crm-tickets", orgId] }),
        client.invalidateQueries({ queryKey: ["crm-ticket-history", orgId, current.id] }),
      ]);
    }
  }
  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user || !canManageCategories) return;
    setCategoryError("");
    const name = newCategoryName.trim();
    if (!name) return;
    const { error } = await supabase
      .from("crm_ticket_categories")
      .insert({ organisation_id: orgId, name, created_by: user.id });
    if (error) setCategoryError(error.message);
    else {
      setNewCategoryName("");
      await client.invalidateQueries({ queryKey: ["crm-ticket-categories", orgId] });
    }
  }
  async function setCategoryActive(item: TicketCategory) {
    if (!supabase || !orgId || !canManageCategories) return;
    setCategoryError("");
    const { error } = await supabase
      .from("crm_ticket_categories")
      .update({ is_active: !item.is_active })
      .eq("organisation_id", orgId)
      .eq("id", item.id);
    if (error) setCategoryError(error.message);
    else await client.invalidateQueries({ queryKey: ["crm-ticket-categories", orgId] });
  }
  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !current || !user) return;
    setBusy(true);
    setErrorText("");
    const { error } = await supabase.from("crm_ticket_comments").insert({
      organisation_id: orgId,
      ticket_id: current.id,
      author_id: user.id,
      body: comment.trim(),
      is_internal: true,
    });
    if (error) setErrorText(error.message);
    else {
      setComment("");
      await client.invalidateQueries({ queryKey: ["crm-ticket-comments", orgId, current.id] });
    }
    setBusy(false);
  }
  async function sendCustomerResponse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !current || !user || !responseDraft.trim()) return;
    setSendingResponse(true);
    setResponseMessage("");
    const { data, error } = await supabase.functions.invoke("crm-ticket-response", {
      body: {
        organisationId: orgId,
        ticketId: current.id,
        body: responseDraft.trim(),
        idempotencyKey: crypto.randomUUID(),
      },
    });
    if (error) {
      setResponseMessage(`Reply status could not be confirmed: ${error.message}`);
    } else if (data?.status === "sent") {
      setResponseDraft("");
      setResponseMessage("Email accepted by the provider. Delivery may take a little time.");
    } else if (data?.status === "not_sent") {
      setResponseMessage(data.error ?? "Reply was not sent. Email delivery is not configured.");
    } else if (data?.status === "failed") {
      setResponseMessage(data.error ?? "The email provider rejected this reply.");
    } else {
      setResponseMessage(
        data?.error ?? "The provider did not confirm this reply. Check its logs before retrying.",
      );
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["crm-ticket-responses", orgId, current.id] }),
      client.invalidateQueries({ queryKey: ["crm-ticket-comments", orgId, current.id] }),
      client.invalidateQueries({ queryKey: ["crm-tickets", orgId] }),
    ]);
    setSendingResponse(false);
  }
  if (
    tickets.isLoading ||
    contacts.isLoading ||
    teams.isLoading ||
    crmRole.isLoading ||
    categories.isLoading
  )
    return <LoadingState label="Loading support cases" />;
  if (tickets.error || contacts.error || teams.error || crmRole.error || categories.error)
    return (
      <ErrorState
        title="Support cases could not be loaded"
        message={
          (tickets.error ?? contacts.error ?? teams.error ?? crmRole.error ?? categories.error)
            ?.message
        }
        onRetry={() => {
          void tickets.refetch();
          void contacts.refetch();
          void teams.refetch();
          void crmRole.refetch();
          void categories.refetch();
        }}
      />
    );
  const rows = tickets.data ?? [];
  const canReply = Boolean(
    user &&
    (membershipRole === "owner" ||
      membershipRole === "admin" ||
      ["crm_admin", "sales_manager", "support_agent"].includes(crmRole.data ?? "") ||
      current?.created_by === user.id),
  );
  const contactBlocksEmail = Boolean(
    current?.crm_contacts?.opted_out ||
    ["none", "phone"].includes(current?.crm_contacts?.communication_preference ?? ""),
  );
  const activeCount = rows.filter(
    (ticket) => !["resolved", "closed"].includes(ticket.status),
  ).length;
  const urgentCount = rows.filter(
    (ticket) => ticket.priority === "urgent" && !["resolved", "closed"].includes(ticket.status),
  ).length;
  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold">Support cases</h1>
          <p className="mt-2 text-sm text-slate-600">
            Track customer requests, ownership and resolution progress.
          </p>
        </div>
        <div className="flex gap-2">
          {canManageCategories && (
            <Button
              variant="outline"
              onClick={() => {
                setCategoryError("");
                setCategoryManagerOpen(true);
              }}
            >
              Manage categories
            </Button>
          )}
          <Button
            onClick={() => {
              setErrorText("");
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" /> New case
          </Button>
        </div>
      </header>
      {errorText && !createOpen && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        {[
          { label: "All cases", value: rows.length },
          { label: "Active", value: activeCount },
          { label: "Urgent active", value: urgentCount },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold">{item.value}</p>
          </div>
        ))}
      </div>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
          <div className="divide-y divide-slate-100">
            {rows.length ? (
              rows.map((ticket) => (
                <button
                  key={ticket.id}
                  onClick={() => {
                    setSelectedId(ticket.id);
                    setResolution(ticket.resolution);
                  }}
                  className={`block w-full p-4 text-left hover:bg-slate-50 ${selectedId === ticket.id ? "bg-violet-50" : ""}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-violet-700">
                        CASE-{ticket.ticket_number}
                      </p>
                      <p className="mt-1 truncate font-medium">{ticket.subject}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {ticket.crm_contacts
                          ? `${ticket.crm_contacts.first_name} ${ticket.crm_contacts.last_name}`
                          : "No contact linked"}{" "}
                        ·{" "}
                        {teams.data?.find((team) => team.id === ticket.assigned_team_id)?.name ??
                          "Unassigned team"}{" "}
                        · {new Date(ticket.created_at).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                        {labelStatus(ticket.status)}
                      </span>
                      <p
                        className={`mt-2 text-xs font-medium ${ticket.priority === "urgent" ? "text-red-700" : "text-slate-500"}`}
                      >
                        {labelStatus(ticket.priority)}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            ) : (
              <div className="p-12 text-center">
                <TicketCheck className="mx-auto mb-3 size-8 text-violet-700" />
                <p className="font-medium">No support cases yet</p>
                <p className="mt-1 text-sm text-slate-500">
                  Create a case to start tracking customer support.
                </p>
              </div>
            )}
          </div>
          <aside className="border-t border-slate-200 p-5 lg:border-l lg:border-t-0">
            {current ? (
              <>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-violet-700">
                      CASE-{current.ticket_number}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold">{current.subject}</h2>
                  </div>
                  <MessageSquare className="size-5 text-violet-700" />
                </div>
                <p className="whitespace-pre-wrap text-sm text-slate-600">
                  {current.description || "No description provided."}
                </p>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Customer</dt>
                    <dd>
                      {current.crm_contacts
                        ? `${current.crm_contacts.first_name} ${current.crm_contacts.last_name}`
                        : "Unlinked"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Category</dt>
                    <dd>
                      <select
                        aria-label="Case category"
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
                        value={current.category}
                        onChange={(e) => void updateTicket({ category: e.target.value })}
                      >
                        {!categories.data?.some(
                          (item) => item.is_active && item.name === current.category,
                        ) && (
                          <option value={current.category}>{current.category} (inactive)</option>
                        )}
                        {categories.data
                          ?.filter((item) => item.is_active)
                          .map((item) => (
                            <option key={item.id} value={item.name}>
                              {item.name}
                            </option>
                          ))}
                      </select>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Due</dt>
                    <dd>
                      {current.due_at
                        ? new Date(current.due_at).toLocaleString("en-IN")
                        : "No due date"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Priority</dt>
                    <dd>{labelStatus(current.priority)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">First response</dt>
                    <dd>
                      {current.first_response_at
                        ? new Date(current.first_response_at).toLocaleString("en-IN")
                        : "Awaiting customer response"}
                    </dd>
                    {current.first_response_at && (
                      <dd className="text-xs text-slate-500">
                        After {elapsedLabel(current.created_at, current.first_response_at)}
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Resolution time</dt>
                    <dd>
                      {current.resolved_at
                        ? elapsedLabel(current.created_at, current.resolved_at)
                        : "Not resolved"}
                    </dd>
                  </div>
                </dl>
                <label className="mt-4 block text-sm font-medium">
                  Assigned team
                  <select
                    className={`${input} mt-1`}
                    value={current.assigned_team_id ?? ""}
                    onChange={(e) =>
                      void updateTicket({ assigned_team_id: e.target.value || null })
                    }
                  >
                    <option value="">No team</option>
                    {teams.data?.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-4 block text-sm font-medium">
                  Status
                  <select
                    className={`${input} mt-1`}
                    value={current.status}
                    onChange={(e) => void updateTicket({ status: e.target.value })}
                  >
                    {statuses.map((status) => (
                      <option value={status} key={status}>
                        {labelStatus(status)}
                      </option>
                    ))}
                  </select>
                </label>
                {["resolved", "closed"].includes(current.status) && (
                  <label className="mt-3 block text-sm font-medium">
                    Resolution
                    <textarea
                      maxLength={10000}
                      className="mt-1 min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                    />
                    <Button
                      className="mt-2"
                      variant="outline"
                      onClick={() => void updateTicket({ resolution })}
                    >
                      Save resolution
                    </Button>
                  </label>
                )}
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <h3 className="font-semibold">Case history</h3>
                  {history.isLoading ? (
                    <p className="py-3 text-sm text-slate-500">Loading case history…</p>
                  ) : history.error ? (
                    <p role="alert" className="py-3 text-sm text-red-700">
                      Could not load case history: {history.error.message}
                    </p>
                  ) : history.data?.length ? (
                    <ol className="my-3 max-h-36 space-y-2 overflow-auto">
                      {history.data.map((item) => {
                        const names: Record<string, string> = {
                          status: "Status",
                          assigned_to: "Assigned employee",
                          assigned_team_id: "Assigned team",
                        };
                        const displayValue = (value: string | null) => {
                          if (!value) return "Unassigned";
                          if (item.field_name === "status") return labelStatus(value);
                          if (item.field_name === "assigned_team_id")
                            return (
                              teams.data?.find((team) => team.id === value)?.name ?? "Team updated"
                            );
                          return "Employee updated";
                        };
                        return (
                          <li key={item.id} className="rounded-lg bg-slate-50 p-3">
                            <p className="text-sm font-medium">
                              {names[item.field_name] ?? labelStatus(item.field_name)} changed
                            </p>
                            <p className="mt-1 text-xs text-slate-600">
                              {displayValue(item.old_value)} → {displayValue(item.new_value)}
                            </p>
                            <time className="mt-1 block text-xs text-slate-500">
                              {new Date(item.changed_at).toLocaleString("en-IN")}
                            </time>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <p className="my-3 text-sm text-slate-500">No changes recorded yet.</p>
                  )}
                </div>
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <h3 className="font-semibold">Customer replies</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Replies are emailed to the linked contact. They appear in the customer timeline
                    only after the provider accepts them.
                  </p>
                  {responses.isLoading ? (
                    <p className="py-3 text-sm text-slate-500">Loading reply history…</p>
                  ) : responses.error ? (
                    <p role="alert" className="py-3 text-sm text-red-700">
                      Could not load reply history: {responses.error.message}
                    </p>
                  ) : (
                    <div className="my-3 max-h-36 space-y-2 overflow-auto">
                      {responses.data?.map((item) => (
                        <article key={item.id} className="rounded-lg bg-slate-50 p-3">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium">{labelStatus(item.status)}</span>
                            <time>{new Date(item.created_at).toLocaleString("en-IN")}</time>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                            {item.body}
                          </p>
                          {item.delivery_error && (
                            <p className="mt-1 text-xs text-amber-800">{item.delivery_error}</p>
                          )}
                        </article>
                      ))}
                      {!responses.data?.length && (
                        <p className="text-sm text-slate-500">No customer replies yet.</p>
                      )}
                    </div>
                  )}
                  {canReply && (
                    <form onSubmit={(e) => void sendCustomerResponse(e)} className="space-y-2">
                      <textarea
                        required
                        maxLength={10000}
                        className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                        placeholder="Write a reply to the customer"
                        value={responseDraft}
                        onChange={(e) => setResponseDraft(e.target.value)}
                      />
                      {responseMessage && (
                        <p role="status" className="text-xs text-slate-600">
                          {responseMessage}
                        </p>
                      )}
                      <Button
                        disabled={
                          sendingResponse ||
                          !current.crm_contacts?.email ||
                          contactBlocksEmail ||
                          !responseDraft.trim()
                        }
                      >
                        {sendingResponse ? "Sending…" : "Email customer"}
                      </Button>
                      {!current.crm_contacts?.email ? (
                        <p className="text-xs text-amber-800">
                          Link a contact with an email address to reply.
                        </p>
                      ) : (
                        contactBlocksEmail && (
                          <p className="text-xs text-amber-800">
                            This contact has opted out of email communication.
                          </p>
                        )
                      )}
                    </form>
                  )}
                </div>
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <h3 className="font-semibold">Internal notes</h3>
                  {comments.isLoading ? (
                    <p className="py-3 text-sm text-slate-500">Loading notes…</p>
                  ) : comments.error ? (
                    <p role="alert" className="py-3 text-sm text-red-700">
                      Could not load notes: {comments.error.message}
                    </p>
                  ) : (
                    <div className="my-3 max-h-48 space-y-2 overflow-auto">
                      {comments.data?.map((item) => (
                        <article key={item.id} className="rounded-lg bg-slate-50 p-3">
                          <p className="whitespace-pre-wrap text-sm">{item.body}</p>
                          <time className="mt-1 block text-xs text-slate-500">
                            {new Date(item.created_at).toLocaleString("en-IN")}
                          </time>
                        </article>
                      ))}
                      {!comments.data?.length && (
                        <p className="text-sm text-slate-500">No notes yet.</p>
                      )}
                    </div>
                  )}
                  <form onSubmit={(e) => void addComment(e)} className="space-y-2">
                    <textarea
                      required
                      maxLength={10000}
                      className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm"
                      placeholder="Add an internal note"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                    />
                    <Button disabled={busy}>{busy ? "Saving…" : "Add internal note"}</Button>
                  </form>
                </div>
                <RecordAttachments
                  organisationId={orgId!}
                  recordType="ticket"
                  recordId={current.id}
                />
              </>
            ) : (
              <div className="grid min-h-80 place-items-center text-center">
                <div>
                  <TicketCheck className="mx-auto mb-3 size-8 text-slate-300" />
                  <p className="font-medium">Select a case</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Case details and internal notes appear here.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </div>
      </section>
      <ModalDialog
        open={categoryManagerOpen}
        onClose={() => setCategoryManagerOpen(false)}
        labelledBy="ticket-categories-title"
        className="max-w-lg"
      >
        <section>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="ticket-categories-title" className="text-xl font-semibold">
                Ticket categories
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Manage the categories available to this organisation.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => setCategoryManagerOpen(false)}>
              Close
            </Button>
          </div>
          <form onSubmit={(e) => void saveCategory(e)} className="mt-5 flex gap-2">
            <input
              required
              maxLength={80}
              className={input}
              placeholder="New category name"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
            />
            <Button type="submit">Add</Button>
          </form>
          {categoryError && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {categoryError}
            </p>
          )}
          <ul className="mt-4 divide-y divide-slate-100">
            {categories.data?.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                <span className="text-sm font-medium">
                  {item.name}
                  {!item.is_active && <span className="ml-2 text-xs text-slate-500">Inactive</span>}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void setCategoryActive(item)}
                >
                  {item.is_active ? "Deactivate" : "Reactivate"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </ModalDialog>
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        labelledBy="new-case-title"
        className="max-w-xl"
      >
        <form onSubmit={(e) => void create(e)} className="space-y-4">
          <h2 id="new-case-title" className="text-xl font-semibold">
            Create support case
          </h2>
          <label className="block text-sm font-medium">
            Subject
            <input
              required
              minLength={3}
              maxLength={180}
              className={`${input} mt-1`}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Description
            <textarea
              maxLength={20000}
              className="mt-1 min-h-24 w-full rounded-lg border border-slate-200 p-3 text-sm"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Customer contact
              <select
                className={`${input} mt-1`}
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
              >
                <option value="">No linked contact</option>
                {contacts.data?.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.first_name} {contact.last_name}
                    {contact.email ? ` · ${contact.email}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Priority
              <select
                className={`${input} mt-1`}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                {["low", "normal", "high", "urgent"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Category
              <select
                required
                className={`${input} mt-1`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {categories.data
                  ?.filter((item) => item.is_active)
                  .map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Assigned team
              <select
                className={`${input} mt-1`}
                value={assignedTeamId}
                onChange={(e) => setAssignedTeamId(e.target.value)}
              >
                <option value="">No team</option>
                {teams.data?.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Due date
              <input
                type="datetime-local"
                className={`${input} mt-1`}
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </label>
          </div>
          {errorText && (
            <p role="alert" className="text-sm text-red-700">
              {errorText}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy}>{busy ? "Creating…" : "Create case"}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
