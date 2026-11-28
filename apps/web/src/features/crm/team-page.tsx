import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPinned, Plus, ShieldCheck, Trash2, UserPlus, UsersRound } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useCrmMembershipRole } from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

type Member = { user_id: string; role: "owner" | "admin" | "employee"; created_at: string };
type CrmRole =
  | "crm_admin"
  | "sales_manager"
  | "sales_representative"
  | "marketing_manager"
  | "support_agent"
  | "read_only";
type RoleRow = { user_id: string; role: CrmRole };
type Team = {
  id: string;
  organisation_id: string;
  name: string;
  description: string;
  leader_id: string | null;
};
type TeamMember = { team_id: string; user_id: string };
type Territory = {
  id: string;
  team_id: string;
  name: string;
  description: string;
  priority: number;
  criteria: Record<string, string[]>;
  is_active: boolean;
};
const territoryCriteria = [
  ["countries", "Countries"],
  ["states", "States or regions"],
  ["cities", "Cities"],
  ["industries", "Industries"],
  ["company_sizes", "Company sizes"],
] as const;
const roles: { value: CrmRole; label: string; detail: string }[] = [
  {
    value: "crm_admin",
    label: "CRM administrator",
    detail: "Full CRM access and role management.",
  },
  {
    value: "sales_manager",
    label: "Sales manager",
    detail: "Team sales records, pipelines and reports.",
  },
  {
    value: "sales_representative",
    label: "Sales representative",
    detail: "Owned sales records, leads and activities.",
  },
  {
    value: "marketing_manager",
    label: "Marketing manager",
    detail: "Leads, contacts and campaign management.",
  },
  {
    value: "support_agent",
    label: "Support agent",
    detail: "Customer cases, contacts and internal notes.",
  },
  { value: "read_only", label: "Read only", detail: "View CRM records and reports." },
];
export default function TeamPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const client = useQueryClient();
  const [errorText, setErrorText] = useState("");
  const [teamName, setTeamName] = useState("");
  const [teamDescription, setTeamDescription] = useState("");
  const [territoryName, setTerritoryName] = useState("");
  const [territoryDescription, setTerritoryDescription] = useState("");
  const [territoryTeam, setTerritoryTeam] = useState("");
  const [territoryPriority, setTerritoryPriority] = useState("100");
  const [criteriaDraft, setCriteriaDraft] = useState<Record<string, string>>({});
  const [selectedMembers, setSelectedMembers] = useState<Record<string, string>>({});
  const currentRole = useCrmMembershipRole(orgId, user?.id);
  const members = useQuery({
    queryKey: ["crm-team-members", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("organisation_memberships")
        .select("user_id,role,created_at")
        .eq("organisation_id", orgId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as Member[];
    },
  });
  const crmRoles = useQuery({
    queryKey: ["crm-team-roles", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_membership_roles")
        .select("user_id,role")
        .eq("organisation_id", orgId);
      if (error) throw error;
      return (data ?? []) as RoleRow[];
    },
  });
  const teams = useQuery({
    queryKey: ["crm-teams", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_teams")
        .select("id,organisation_id,name,description,leader_id")
        .eq("organisation_id", orgId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Team[];
    },
  });
  const teamMembers = useQuery({
    queryKey: ["crm-team-memberships", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_team_members")
        .select("team_id,user_id")
        .eq("organisation_id", orgId);
      if (error) throw error;
      return (data ?? []) as TeamMember[];
    },
  });
  const territories = useQuery({
    queryKey: ["crm-territories", orgId],
    enabled: Boolean(orgId && supabase),
    queryFn: async () => {
      if (!supabase || !orgId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_territories")
        .select("id,team_id,name,description,priority,criteria,is_active")
        .eq("organisation_id", orgId)
        .order("priority", { ascending: false })
        .order("name");
      if (error) throw error;
      return (data ?? []) as Territory[];
    },
  });
  const canManage =
    ["crm_admin", "sales_manager"].includes(currentRole.data ?? "") ||
    memberships.some((m) => m.organisation_id === orgId && ["owner", "admin"].includes(m.role));
  async function setRole(member: Member, role: CrmRole) {
    if (!supabase || !orgId || member.user_id === user?.id) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_membership_roles")
      .update({ role })
      .eq("organisation_id", orgId)
      .eq("user_id", member.user_id);
    if (error) setErrorText(`Could not change CRM role: ${error.message}`);
    else await client.invalidateQueries({ queryKey: ["crm-team-roles", orgId] });
  }
  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user) return;
    setErrorText("");
    const { error } = await supabase.from("crm_teams").insert({
      organisation_id: orgId,
      name: teamName.trim(),
      description: teamDescription.trim(),
      created_by: user.id,
    });
    if (error) {
      setErrorText(`Could not create team: ${error.message}`);
      return;
    }
    setTeamName("");
    setTeamDescription("");
    await client.invalidateQueries({ queryKey: ["crm-teams", orgId] });
  }
  async function createTerritory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !orgId || !user || !territoryTeam) return;
    setErrorText("");
    const criteria = Object.fromEntries(
      territoryCriteria.flatMap(([key]) => {
        const values = (criteriaDraft[key] ?? "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean);
        const unique = [
          ...new Map(values.map((value) => [value.toLocaleLowerCase(), value])).values(),
        ];
        return unique.length ? [[key, unique]] : [];
      }),
    );
    if (!Object.keys(criteria).length) {
      setErrorText("Add at least one matching value to create a territory rule.");
      return;
    }
    const priority = Number(territoryPriority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 1000) {
      setErrorText("Priority must be a whole number from 0 to 1000.");
      return;
    }
    const { error } = await supabase.from("crm_territories").insert({
      organisation_id: orgId,
      team_id: territoryTeam,
      name: territoryName.trim(),
      description: territoryDescription.trim(),
      priority,
      criteria,
      created_by: user.id,
    });
    if (error) {
      setErrorText(`Could not create territory: ${error.message}`);
      return;
    }
    setTerritoryName("");
    setTerritoryDescription("");
    setTerritoryTeam("");
    setTerritoryPriority("100");
    setCriteriaDraft({});
    await client.invalidateQueries({ queryKey: ["crm-territories", orgId] });
  }
  async function setTerritoryActive(territory: Territory, is_active: boolean) {
    if (!supabase || !orgId) return;
    const { error } = await supabase
      .from("crm_territories")
      .update({ is_active })
      .eq("organisation_id", orgId)
      .eq("id", territory.id);
    if (error) setErrorText(`Could not update territory: ${error.message}`);
    else await client.invalidateQueries({ queryKey: ["crm-territories", orgId] });
  }
  async function deleteTerritory(territory: Territory) {
    if (
      !supabase ||
      !orgId ||
      !window.confirm(
        `Delete ${territory.name}? Assigned records will keep their team and lose this territory label.`,
      )
    )
      return;
    const { error } = await supabase
      .from("crm_territories")
      .delete()
      .eq("organisation_id", orgId)
      .eq("id", territory.id);
    if (error) setErrorText(`Could not delete territory: ${error.message}`);
    else await client.invalidateQueries({ queryKey: ["crm-territories", orgId] });
  }
  async function addMember(team: Team) {
    const userId = selectedMembers[team.id];
    if (!supabase || !orgId || !user || !userId) return;
    setErrorText("");
    const { error } = await supabase
      .from("crm_team_members")
      .insert({ organisation_id: orgId, team_id: team.id, user_id: userId, added_by: user.id });
    if (error) setErrorText(`Could not add team member: ${error.message}`);
    else await client.invalidateQueries({ queryKey: ["crm-team-memberships", orgId] });
  }
  async function removeMember(team: Team, userId: string) {
    if (!supabase || !orgId) return;
    const { error } = await supabase
      .from("crm_team_members")
      .delete()
      .eq("organisation_id", orgId)
      .eq("team_id", team.id)
      .eq("user_id", userId);
    if (error) setErrorText(`Could not remove team member: ${error.message}`);
    else await client.invalidateQueries({ queryKey: ["crm-team-memberships", orgId] });
  }
  async function deleteTeam(team: Team) {
    if (!supabase || !orgId || !window.confirm(`Delete ${team.name} and its team memberships?`))
      return;
    const { error } = await supabase
      .from("crm_teams")
      .delete()
      .eq("organisation_id", orgId)
      .eq("id", team.id);
    if (error) setErrorText(`Could not delete team: ${error.message}`);
    else {
      await client.invalidateQueries({ queryKey: ["crm-teams", orgId] });
      await client.invalidateQueries({ queryKey: ["crm-team-memberships", orgId] });
    }
  }
  if (
    members.isLoading ||
    crmRoles.isLoading ||
    currentRole.isLoading ||
    teams.isLoading ||
    teamMembers.isLoading ||
    territories.isLoading
  )
    return <LoadingState label="Loading CRM team" />;
  if (
    members.error ||
    crmRoles.error ||
    currentRole.error ||
    teams.error ||
    teamMembers.error ||
    territories.error
  )
    return (
      <ErrorState
        title="CRM team could not be loaded"
        message={
          (
            members.error ??
            crmRoles.error ??
            currentRole.error ??
            teams.error ??
            teamMembers.error ??
            territories.error
          )?.message
        }
        onRetry={() => {
          void members.refetch();
          void crmRoles.refetch();
          void currentRole.refetch();
          void teams.refetch();
          void teamMembers.refetch();
          void territories.refetch();
        }}
      />
    );
  const roleByUser = new Map((crmRoles.data ?? []).map((item) => [item.user_id, item.role]));
  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-6">
        <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
        <h1 className="text-[28px] font-semibold">Team & roles</h1>
        <p className="mt-2 text-sm text-slate-600">
          Control each member’s CRM access for {activeOrganisation?.name}.
        </p>
      </header>
      {!canManage && (
        <div
          role="status"
          className="mb-5 flex gap-3 rounded-xl border border-violet-100 bg-violet-50 p-4 text-sm text-violet-900"
        >
          <ShieldCheck className="size-5 shrink-0" />
          <p>
            Only an organisation administrator, CRM administrator or sales manager can manage teams.
            Your current CRM role is{" "}
            <strong>
              {roles.find((item) => item.value === currentRole.data)?.label ?? currentRole.data}
            </strong>
            .
          </p>
        </div>
      )}
      {errorText && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {errorText}
        </p>
      )}
      <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-3 border-b border-slate-100 p-5">
          <UsersRound className="size-5 text-violet-700" />
          <div>
            <h2 className="font-semibold">Sales teams</h2>
            <p className="mt-1 text-sm text-slate-500">
              Group organisation members into teams. Membership is restricted to this organisation.
            </p>
          </div>
        </div>
        {canManage && (
          <form
            onSubmit={(event) => void createTeam(event)}
            className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-[1fr_2fr_auto]"
          >
            <input
              required
              minLength={2}
              maxLength={100}
              aria-label="Team name"
              placeholder="Team name"
              value={teamName}
              onChange={(event) => setTeamName(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 px-3 text-sm"
            />
            <input
              maxLength={1000}
              aria-label="Team description"
              placeholder="What this team handles (optional)"
              value={teamDescription}
              onChange={(event) => setTeamDescription(event.target.value)}
              className="h-10 rounded-lg border border-slate-200 px-3 text-sm"
            />
            <button className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white hover:bg-violet-800">
              <Plus className="size-4" />
              Create team
            </button>
          </form>
        )}
        <div className="divide-y divide-slate-100">
          {(teams.data ?? []).map((team) => {
            const ids = (teamMembers.data ?? [])
              .filter((item) => item.team_id === team.id)
              .map((item) => item.user_id);
            const available = (members.data ?? []).filter(
              (member) => !ids.includes(member.user_id),
            );
            return (
              <div key={team.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium">{team.name}</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {team.description || "No description"} · {ids.length}{" "}
                      {ids.length === 1 ? "member" : "members"}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void deleteTeam(team)}
                      aria-label={`Delete ${team.name}`}
                      className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {ids.map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-2 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-xs text-slate-700"
                    >
                      {id}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => void removeMember(team, id)}
                          aria-label={`Remove ${id} from ${team.name}`}
                          className="rounded-full p-1 hover:bg-white"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {!ids.length && (
                    <span className="text-xs text-slate-400">No members assigned.</span>
                  )}
                </div>
                {canManage && available.length > 0 && (
                  <div className="mt-4 flex max-w-lg gap-2">
                    <select
                      aria-label={`Select member for ${team.name}`}
                      value={selectedMembers[team.id] ?? ""}
                      onChange={(event) =>
                        setSelectedMembers((current) => ({
                          ...current,
                          [team.id]: event.target.value,
                        }))
                      }
                      className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    >
                      <option value="">Add an organisation member…</option>
                      {available.map((member) => (
                        <option key={member.user_id} value={member.user_id}>
                          {member.user_id}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void addMember(team)}
                      disabled={!selectedMembers[team.id]}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm disabled:opacity-50"
                    >
                      <UserPlus className="size-4" />
                      Add
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {!teams.data?.length && (
            <p className="p-8 text-center text-sm text-slate-500">
              No teams yet. Create a team to group your sales staff.
            </p>
          )}
        </div>
      </section>
      <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-3 border-b border-slate-100 p-5">
          <MapPinned className="size-5 text-violet-700" />
          <div>
            <h2 className="font-semibold">Sales territories</h2>
            <p className="mt-1 text-sm text-slate-500">
              Active rules route matching leads and accounts to a team. Higher priority rules win.
            </p>
          </div>
        </div>
        {canManage && teams.data?.length ? (
          <form
            onSubmit={(event) => void createTerritory(event)}
            className="space-y-4 border-b border-slate-100 p-5"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Territory name
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={territoryName}
                  onChange={(event) => setTerritoryName(event.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3"
                />
              </label>
              <label className="text-sm font-medium">
                Assigned team
                <select
                  required
                  value={territoryTeam}
                  onChange={(event) => setTerritoryTeam(event.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3"
                >
                  <option value="">Select a team</option>
                  {teams.data.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Priority <span className="font-normal text-slate-500">(0–1000)</span>
                <input
                  required
                  type="number"
                  min="0"
                  max="1000"
                  step="1"
                  value={territoryPriority}
                  onChange={(event) => setTerritoryPriority(event.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3"
                />
              </label>
              <label className="text-sm font-medium">
                Description
                <input
                  maxLength={1000}
                  value={territoryDescription}
                  onChange={(event) => setTerritoryDescription(event.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3"
                />
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {territoryCriteria.map(([key, label]) => (
                <label key={key} className="text-sm font-medium">
                  {label}
                  <input
                    value={criteriaDraft[key] ?? ""}
                    onChange={(event) =>
                      setCriteriaDraft((current) => ({ ...current, [key]: event.target.value }))
                    }
                    placeholder="Comma-separated values"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                A record must match every criterion group you fill in. Separate alternatives with
                commas.
              </p>
              <button className="inline-flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white hover:bg-violet-800">
                <Plus className="size-4" />
                Create territory rule
              </button>
            </div>
          </form>
        ) : canManage ? (
          <p className="border-b border-slate-100 p-5 text-sm text-slate-500">
            Create a sales team before adding a territory.
          </p>
        ) : null}
        <div className="divide-y divide-slate-100">
          {(territories.data ?? []).map((territory) => {
            const team = teams.data?.find((item) => item.id === territory.team_id);
            const rules = Object.entries(territory.criteria).flatMap(([key, values]) =>
              values.map(
                (value) =>
                  `${territoryCriteria.find(([criteriaKey]) => criteriaKey === key)?.[1] ?? key}: ${value}`,
              ),
            );
            return (
              <article
                key={territory.id}
                className="flex flex-wrap items-start justify-between gap-4 p-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{territory.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${territory.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                    >
                      {territory.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    Routes to {team?.name ?? "team unavailable"} · Priority {territory.priority}
                    {territory.description ? ` · ${territory.description}` : ""}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {rules.map((rule) => (
                      <span
                        key={rule}
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600"
                      >
                        {rule}
                      </span>
                    ))}
                  </div>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void setTerritoryActive(territory, !territory.is_active)}
                      className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium"
                    >
                      {territory.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteTerritory(territory)}
                      aria-label={`Delete ${territory.name}`}
                      className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
          {!territories.data?.length && (
            <p className="p-8 text-center text-sm text-slate-500">No territories are configured.</p>
          )}
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-3 border-b border-slate-100 p-5">
          <UsersRound className="size-5 text-violet-700" />
          <div>
            <h2 className="font-semibold">Organisation members</h2>
            <p className="mt-1 text-sm text-slate-500">
              Role updates are enforced by PostgreSQL row-level security.
            </p>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {(members.data ?? []).map((member) => {
            const role = roleByUser.get(member.user_id) ?? "sales_representative";
            const roleInfo = roles.find((item) => item.value === role)!;
            const isSelf = member.user_id === user?.id;
            return (
              <div
                key={member.user_id}
                className="flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {member.user_id}
                    {isSelf && (
                      <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs text-violet-700">
                        You
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Organisation access: {member.role} · Joined{" "}
                    {new Date(member.created_at).toLocaleDateString("en-IN")}
                  </p>
                  {canManage && <p className="mt-1 text-xs text-slate-500">{roleInfo.detail}</p>}
                </div>
                {canManage ? (
                  <label className="min-w-56 text-xs font-medium text-slate-600">
                    CRM role
                    <select
                      aria-label={`CRM role for ${member.user_id}`}
                      disabled={isSelf || ["owner", "admin"].includes(member.role)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-100"
                      value={role}
                      onChange={(event) => void setRole(member, event.target.value as CrmRole)}
                    >
                      {roles.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="rounded-full bg-slate-100 px-3 py-1.5 text-sm">
                    {roleInfo.label}
                  </span>
                )}
              </div>
            );
          })}
          {!members.data?.length && (
            <p className="p-10 text-center text-sm text-slate-500">
              No organisation members found.
            </p>
          )}
        </div>
      </section>
      {canManage && (
        <p className="mt-4 text-xs text-slate-500">
          Organisation owners and admins retain full CRM access regardless of their CRM role.
          Administrators can manage roles for employees; your own role and organisation
          administrators are locked here.
        </p>
      )}
    </div>
  );
}
