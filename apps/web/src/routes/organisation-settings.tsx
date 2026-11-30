import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, MailPlus, ShieldCheck, Trash2, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import {
  useOrganisationAuditLog,
  useOrganisationEntitlements,
  useOrganisationInvitations,
  useOrganisationMembers,
} from "@/features/applications/platform-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

function makeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export default function OrganisationSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { activeOrganisation, memberships, refresh } = useOrganisations();
  const membership = memberships.find(
    ({ organisation_id }) => organisation_id === activeOrganisation?.id,
  );
  const canManage = membership?.role === "owner" || membership?.role === "admin";
  const isOwner = membership?.role === "owner";

  const entitlementsQuery = useOrganisationEntitlements(activeOrganisation?.id);
  const membersQuery = useOrganisationMembers(activeOrganisation?.id, canManage);
  const invitationsQuery = useOrganisationInvitations(activeOrganisation?.id, canManage);
  const auditQuery = useOrganisationAuditLog(activeOrganisation?.id, canManage);

  const [name, setName] = useState(activeOrganisation?.name ?? "");
  const [slug, setSlug] = useState(activeOrganisation?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"employee" | "admin" | "owner">("employee");
  const [inviting, setInviting] = useState(false);
  const [adminFeedback, setAdminFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  useEffect(() => {
    setName(activeOrganisation?.name ?? "");
    setSlug(activeOrganisation?.slug ?? "");
    setSlugEdited(false);
  }, [activeOrganisation]);

  async function invalidateOrgAdminQueries() {
    if (!activeOrganisation) return;
    await queryClient.invalidateQueries({
      queryKey: ["organisation-members", activeOrganisation.id],
    });
    await queryClient.invalidateQueries({
      queryKey: ["organisation-invitations", activeOrganisation.id],
    });
    await queryClient.invalidateQueries({
      queryKey: ["organisation-audit-log", activeOrganisation.id],
    });
    await queryClient.invalidateQueries({
      queryKey: ["organisation-entitlements", activeOrganisation.id],
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (!supabase || !activeOrganisation) {
      setError("Supabase is not configured.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.rpc("update_organisation_details", {
        target_organisation_id: activeOrganisation.id,
        organisation_name: name.trim(),
        organisation_slug: slug,
      });
      if (updateError) throw updateError;
      await refresh();
      await invalidateOrgAdminQueries();
      setSuccess("Organisation details updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save organisation details.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !activeOrganisation) return;
    setAdminFeedback(null);
    if (!inviteEmail.trim()) {
      setAdminFeedback({ kind: "error", text: "Enter an email address to invite." });
      return;
    }
    setInviting(true);
    try {
      const { error: rpcError } = await supabase.rpc("create_organisation_invitation", {
        target_organisation_id: activeOrganisation.id,
        invite_email: inviteEmail.trim(),
        target_role: inviteRole,
      });
      if (rpcError) throw rpcError;
      setInviteEmail("");
      await invalidateOrgAdminQueries();
      setAdminFeedback({
        kind: "success",
        text: "Invitation created. Share the invite link below with your teammate.",
      });
    } catch (cause) {
      setAdminFeedback({
        kind: "error",
        text: cause instanceof Error ? cause.message : "Could not create invitation.",
      });
    } finally {
      setInviting(false);
    }
  }

  async function handleRevokeInvite(invitationId: string) {
    if (!supabase || !activeOrganisation) return;
    setAdminFeedback(null);
    const { error: rpcError } = await supabase.rpc("revoke_organisation_invitation", {
      target_organisation_id: activeOrganisation.id,
      target_invitation_id: invitationId,
    });
    if (rpcError) {
      setAdminFeedback({ kind: "error", text: rpcError.message });
      return;
    }
    await invalidateOrgAdminQueries();
    setAdminFeedback({ kind: "success", text: "Invitation revoked." });
  }

  async function handleMemberRoleChange(
    memberUserId: string,
    nextRole: "owner" | "admin" | "employee",
  ) {
    if (!supabase || !activeOrganisation) return;
    setAdminFeedback(null);
    const { error: rpcError } = await supabase.rpc("update_organisation_member_role", {
      target_organisation_id: activeOrganisation.id,
      target_user_id: memberUserId,
      next_role: nextRole,
    });
    if (rpcError) {
      setAdminFeedback({ kind: "error", text: rpcError.message });
      return;
    }
    await refresh();
    await invalidateOrgAdminQueries();
    setAdminFeedback({ kind: "success", text: `Updated member role to ${nextRole}.` });
  }

  async function handleRemoveMember(memberUserId: string, email: string) {
    if (!supabase || !activeOrganisation) return;
    setAdminFeedback(null);
    const { error: rpcError } = await supabase.rpc("remove_organisation_member", {
      target_organisation_id: activeOrganisation.id,
      target_user_id: memberUserId,
    });
    if (rpcError) {
      setAdminFeedback({ kind: "error", text: rpcError.message });
      return;
    }
    await invalidateOrgAdminQueries();
    setAdminFeedback({ kind: "success", text: `Removed ${email} from the workspace.` });
  }

  async function copyInviteLink(token: string) {
    const inviteUrl = `${window.location.origin}/onboarding?invite=${token}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken((curr) => (curr === token ? null : curr)), 2000);
    } catch {
      setAdminFeedback({
        kind: "success",
        text: `Invite link: /onboarding?invite=${token}`,
      });
    }
  }

  const ent = entitlementsQuery.data;
  const effectiveApps = Array.isArray(ent?.effective_entitlements?.applications)
    ? (ent?.effective_entitlements?.applications as string[])
    : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">WORKSPACE SETTINGS</p>
      <h1 className="text-[28px] font-semibold">Organisation</h1>
      <p className="mb-7 mt-2 text-sm text-slate-600">
        Manage your organisation profile and workspace identity.
      </p>
      <Card className="rounded-xl border-[#e6e8ef]">
        <CardHeader className="p-6 pb-3">
          <CardTitle>Organisation profile</CardTitle>
          <p className="text-sm text-slate-500">
            Changes are visible to everyone in this workspace.
          </p>
        </CardHeader>
        <CardContent className="p-6 pt-2">
          <form className="space-y-5" onSubmit={save}>
            <label className="block space-y-2 text-sm font-medium text-slate-700">
              Organisation name
              <input
                className="h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:bg-slate-50"
                minLength={2}
                maxLength={120}
                required
                disabled={!canManage}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(makeSlug(event.target.value));
                }}
              />
            </label>
            <label className="block space-y-2 text-sm font-medium text-slate-700">
              Workspace URL
              <span className="flex h-11 items-center rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm">
                <span className="text-slate-400">orbit.app/</span>
                <input
                  className="min-w-0 flex-1 bg-transparent outline-none disabled:text-slate-500"
                  minLength={2}
                  maxLength={60}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                  disabled={!canManage}
                  value={slug}
                  aria-label="Workspace URL name"
                  onChange={(event) => {
                    setSlugEdited(true);
                    setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                  }}
                />
              </span>
              <span className="block text-xs font-normal text-slate-500">
                Lowercase letters, numbers and single hyphens.
              </span>
            </label>
            <div className="rounded-lg bg-slate-50 p-4 text-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Your access
              </p>
              <p className="mt-1 capitalize font-medium text-slate-800">
                {membership?.role ?? "Member"}
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="text-sm text-emerald-700">
                {success}
              </p>
            )}
            {canManage ? (
              <Button
                type="submit"
                disabled={
                  submitting ||
                  (name === activeOrganisation?.name && slug === activeOrganisation?.slug)
                }
              >
                {submitting ? "Saving…" : "Save changes"}
              </Button>
            ) : (
              <p className="text-sm text-slate-500">
                Ask an organisation administrator to edit these details.
              </p>
            )}
          </form>
        </CardContent>
      </Card>

      <Card className="rounded-xl border-[#e6e8ef]">
        <CardHeader className="p-6 pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="size-5 text-[#7860db]" aria-hidden /> Plan & entitlements
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-6 pt-2 text-sm">
          {entitlementsQuery.isLoading ? (
            <p className="text-slate-500">Loading subscription entitlements…</p>
          ) : entitlementsQuery.error ? (
            <p role="alert" className="text-destructive">
              {entitlementsQuery.error.message}
            </p>
          ) : ent ? (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-[#fafbfe] p-3.5">
                  <p className="text-xs text-slate-500">Active plan</p>
                  <p className="mt-1 font-semibold text-slate-900">
                    {ent.plan_name ?? "Unassigned"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {ent.monthly_price_cents !== undefined
                      ? `${ent.currency ?? "INR"} ${(ent.monthly_price_cents / 100).toFixed(0)}/month`
                      : "Plan metadata unavailable"}
                  </p>
                </div>
                <div className="rounded-lg bg-[#fafbfe] p-3.5">
                  <p className="text-xs text-slate-500">Subscription status</p>
                  <p className="mt-1 font-semibold capitalize text-slate-900">{ent.status}</p>
                  <p className="text-xs text-slate-500">
                    Billing: {ent.billing_provider ?? "manual"}
                  </p>
                </div>
                <div className="rounded-lg bg-[#fafbfe] p-3.5">
                  <p className="text-xs text-slate-500">Effective limits</p>
                  <p className="mt-1 font-semibold text-slate-900">
                    Up to {String(ent.effective_entitlements?.max_members ?? "—")} members
                  </p>
                  <p className="text-xs text-slate-500">
                    Apps: {effectiveApps.length ? effectiveApps.join(", ").toUpperCase() : "None"}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Plan entitlements are enforced server-side. Automated card/checkout billing is not
                connected; platform administrators assign plans and overrides out-of-band.
              </p>
            </>
          ) : null}
        </CardContent>
      </Card>

      {canManage ? (
        <>
          <Card className="rounded-xl border-[#e6e8ef]">
            <CardHeader className="p-6 pb-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Users className="size-5 text-[#7860db]" aria-hidden /> Members & invitations
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5 p-6 pt-2">
              {adminFeedback ? (
                <div
                  role={adminFeedback.kind === "error" ? "alert" : "status"}
                  className={`rounded-lg border px-4 py-3 text-sm ${
                    adminFeedback.kind === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : "border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  {adminFeedback.text}
                </div>
              ) : null}

              <form
                onSubmit={handleInviteSubmit}
                className="space-y-3 rounded-lg border border-[#eff0f5] bg-[#fafbfe] p-4"
              >
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <MailPlus className="size-4 text-[#7860db]" aria-hidden /> Invite teammate
                </p>
                <p className="text-xs text-slate-500">
                  Outbound invitation email dispatch requires configuring an email delivery
                  provider. Generated invites include a shareable `/onboarding?invite=…` link below.
                </p>
                <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto]">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="colleague@agency.com"
                    aria-label="Teammate email"
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                  <select
                    aria-label="Invitation role"
                    value={inviteRole}
                    onChange={(event) =>
                      setInviteRole(event.target.value as "employee" | "admin" | "owner")
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-sm outline-none focus:border-[#7860db]"
                  >
                    <option value="employee">Employee</option>
                    <option value="admin">Admin</option>
                    {isOwner ? <option value="owner">Owner</option> : null}
                  </select>
                  <Button type="submit" disabled={inviting}>
                    {inviting ? "Creating…" : "Create invite"}
                  </Button>
                </div>
              </form>

              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-900">Workspace members</h3>
                {membersQuery.isLoading ? (
                  <p className="text-sm text-slate-500">Loading members…</p>
                ) : membersQuery.error ? (
                  <p role="alert" className="text-sm text-destructive">
                    {membersQuery.error.message}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#eff0f5]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#fafbfe] text-xs text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Member</th>
                          <th className="px-4 py-2.5 font-medium">Organisation role</th>
                          <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(membersQuery.data ?? []).map((member) => {
                          const isSelf = member.user_id === user?.id;
                          return (
                            <tr key={member.user_id} className="border-t border-[#eff0f5]">
                              <td className="px-4 py-3">
                                <p className="font-medium text-slate-900">
                                  {member.full_name || member.email}
                                  {isSelf ? " (you)" : ""}
                                </p>
                                <p className="text-xs text-slate-500">{member.email}</p>
                              </td>
                              <td className="px-4 py-3">
                                <select
                                  aria-label={`Role for ${member.email}`}
                                  disabled={member.role === "owner" && !isOwner}
                                  value={member.role}
                                  onChange={(event) =>
                                    handleMemberRoleChange(
                                      member.user_id,
                                      event.target.value as "owner" | "admin" | "employee",
                                    )
                                  }
                                  className="min-h-9 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-xs font-medium capitalize"
                                >
                                  <option value="employee">Employee</option>
                                  <option value="admin">Admin</option>
                                  {isOwner || member.role === "owner" ? (
                                    <option value="owner">Owner</option>
                                  ) : null}
                                </select>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  disabled={isSelf || (member.role === "owner" && !isOwner)}
                                  onClick={() => handleRemoveMember(member.user_id, member.email)}
                                  aria-label={`Remove ${member.email}`}
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e4e6ee] px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                                >
                                  <Trash2 className="size-3.5" aria-hidden /> Remove
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {(invitationsQuery.data ?? []).length > 0 ? (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-slate-900">Invitations</h3>
                  <div className="space-y-2">
                    {(invitationsQuery.data ?? []).map((inv) => (
                      <div
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#eff0f5] px-4 py-3 text-xs"
                      >
                        <div>
                          <p className="font-medium text-slate-900">
                            {inv.email} · <span className="capitalize">{inv.role}</span>
                          </p>
                          <p className="text-slate-500">
                            Status: <span className="capitalize">{inv.status}</span> · Expires{" "}
                            {inv.expires_at.slice(0, 10)}
                          </p>
                        </div>
                        {inv.status === "pending" ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => copyInviteLink(inv.invite_token)}
                              className="inline-flex min-h-8 items-center gap-1 rounded border border-[#e4e6ee] px-2.5 font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="size-3" aria-hidden />
                              {copiedToken === inv.invite_token ? "Copied link" : "Copy link"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="min-h-8 rounded border border-rose-200 bg-rose-50 px-2.5 font-medium text-rose-700"
                            >
                              Revoke
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="rounded-xl border-[#e6e8ef]">
            <CardHeader className="p-6 pb-3">
              <CardTitle className="text-lg">Workspace audit trail</CardTitle>
            </CardHeader>
            <CardContent className="p-6 pt-2">
              {auditQuery.isLoading ? (
                <p className="text-sm text-slate-500">Loading workspace audit trail…</p>
              ) : auditQuery.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {auditQuery.error.message}
                </p>
              ) : (auditQuery.data ?? []).length ? (
                <ul className="space-y-2 text-xs">
                  {(auditQuery.data ?? []).slice(0, 15).map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#fafbfe] px-3 py-2"
                    >
                      <span className="font-medium text-slate-800">
                        {entry.event_type} ({entry.subject_type})
                      </span>
                      <span className="text-slate-500">
                        {new Date(entry.created_at).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No workspace audit events recorded yet.</p>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
