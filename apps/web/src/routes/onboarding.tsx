import { BriefcaseBusiness, Check, MailCheck, Plane } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

function makeSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

const steps = ["Organisation", "Application", "Ready to launch"];

type PendingInviteRow = {
  id: string;
  organisation_id: string;
  email: string;
  role: string;
  invite_token: string;
  expires_at: string;
};

export default function Onboarding() {
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [inviteTokenInput, setInviteTokenInput] = useState(searchParams.get("invite") ?? "");
  const [pendingInvites, setPendingInvites] = useState<PendingInviteRow[]>([]);
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const { memberships, setActiveOrganisationId, refresh } = useOrganisations();
  const navigate = useNavigate();

  useEffect(() => {
    const queryInvite = searchParams.get("invite") ?? "";
    if (queryInvite) setInviteTokenInput(queryInvite);
  }, [searchParams]);

  useEffect(() => {
    if (!supabase || typeof supabase.from !== "function") return;
    let active = true;
    async function loadPendingInvites() {
      if (!supabase || typeof supabase.from !== "function") return;
      try {
        const result = await supabase
          .from("organisation_invitations")
          .select("id, organisation_id, email, role, invite_token, expires_at")
          .eq("status", "pending")
          .order("created_at", { ascending: false });
        if (active && Array.isArray(result?.data)) {
          setPendingInvites(result.data as PendingInviteRow[]);
        }
      } catch {
        // Ignore when invitation lookup is unavailable in minimal mocks.
      }
    }
    void loadPendingInvites();
    return () => {
      active = false;
    };
  }, []);

  async function acceptInviteToken(token: string) {
    setError(null);
    const cleanToken = token.trim();
    if (!cleanToken) {
      setError(
        "Enter a valid invitation token or use the invitation link from your administrator.",
      );
      return;
    }
    if (!supabase) {
      setError(
        "Supabase is not configured. Add the project URL and public anon key to apps/web/.env.local.",
      );
      return;
    }
    setAcceptingInvite(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("accept_organisation_invitation", {
        target_token: cleanToken,
      });
      if (rpcError) throw rpcError;
      const membership = data as unknown as { organisation_id?: string };
      if (membership?.organisation_id) {
        setActiveOrganisationId(membership.organisation_id);
      }
      await refresh();
      navigate(ROUTES.dashboard, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to accept invitation.");
    } finally {
      setAcceptingInvite(false);
    }
  }

  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    setError(null);
    if (!supabase) {
      setError(
        "Supabase is not configured. Add the project URL and public anon key to apps/web/.env.local.",
      );
      return;
    }
    setSubmitting(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("create_organisation", {
        organisation_name: name.trim(),
        organisation_slug: slug,
      });
      if (rpcError) throw rpcError;
      const created = data as unknown as { id: string };
      setActiveOrganisationId(created.id);
      await refresh();
      navigate(ROUTES.dashboard, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create your workspace.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl px-5 py-9 sm:px-8 lg:py-12">
      <div className="mb-8 text-center">
        <span className="text-xs font-semibold tracking-widest text-violet-700">
          WELCOME TO YOUR NEXT CHAPTER
        </span>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Let’s make ORBIT yours.</h1>
        <p className="mt-3 text-sm text-slate-600">
          A few simple details. A whole new way to work.
        </p>
        {memberships.length > 0 && (
          <p className="mt-2 text-xs text-slate-500">
            Create an additional organisation in your account.
          </p>
        )}
      </div>

      {(inviteTokenInput || pendingInvites.length > 0) && (
        <Card className="mb-6 rounded-xl border-[#dfd7f1] bg-[#f8f5ff] shadow-sm">
          <CardContent className="space-y-4 p-6 text-foreground">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#efebf8] text-[#7860db]">
                <MailCheck className="size-5" aria-hidden />
              </span>
              <div>
                <h2 className="text-base font-semibold">Join an existing workspace</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Accept a pending workspace invitation issued to your email address.
                </p>
              </div>
            </div>

            {pendingInvites.length > 0 && (
              <div className="space-y-2">
                {pendingInvites.map((invite) => (
                  <div
                    key={invite.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e4dff2] bg-white px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">
                        Role: <span className="capitalize">{invite.role}</span> ({invite.email})
                      </p>
                      <p className="text-xs text-slate-500">
                        Expires {invite.expires_at.slice(0, 10)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      disabled={acceptingInvite}
                      onClick={() => acceptInviteToken(invite.invite_token)}
                    >
                      {acceptingInvite ? "Joining…" : "Accept invitation"}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                aria-label="Invitation token"
                value={inviteTokenInput}
                onChange={(event) => setInviteTokenInput(event.target.value)}
                placeholder="Paste invitation token"
                className="min-h-11 flex-1 rounded-lg border border-[#dcd6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
              />
              <Button
                type="button"
                variant="outline"
                disabled={acceptingInvite || !inviteTokenInput.trim()}
                onClick={() => acceptInviteToken(inviteTokenInput)}
              >
                {acceptingInvite ? "Accepting…" : "Accept invite token"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <ol aria-label="Workspace setup steps" className="mb-8 flex justify-center gap-2 sm:gap-4">
        {steps.map((label, index) => {
          const number = index + 1;
          const active = number === step;
          const complete = number < step;
          return (
            <li key={label} className="flex min-h-11 items-center gap-2 text-sm">
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-medium ${active || complete ? "bg-violet-600 text-white" : "bg-slate-200 text-slate-600"}`}
              >
                {complete ? <Check className="size-4" aria-hidden /> : number}
              </span>
              <span
                className={
                  active
                    ? "hidden font-semibold text-violet-700 sm:inline"
                    : "hidden text-slate-500 sm:inline"
                }
              >
                {label}
              </span>
              {index < steps.length - 1 && (
                <span className="ml-1 hidden h-px w-5 bg-slate-300 sm:block" aria-hidden />
              )}
            </li>
          );
        })}
      </ol>

      <Card className="rounded-xl border-[#e6e8ef] p-6 sm:p-9">
        <CardContent className="p-0">
          <form onSubmit={finish}>
            <h2 className="text-xl font-semibold">
              {["Your organisation", "Included applications", "Your workspace is ready"][step - 1]}
            </h2>
            <p className="mb-7 mt-2 text-sm text-slate-600">
              {
                [
                  "The place where your business comes together.",
                  "Your workspace starts with ORBIT Travel and ORBIT CRM enabled.",
                  "Review the details, then open your workspace.",
                ][step - 1]
              }
            </p>

            {step === 1 && (
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="space-y-2 text-sm font-medium text-slate-700 sm:col-span-2">
                  Organisation name
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    autoComplete="organization"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (!slugEdited) setSlug(makeSlug(event.target.value));
                    }}
                    placeholder="e.g. Valley Vista Travels"
                    className="h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                  />
                </label>
                <label className="space-y-2 text-sm font-medium text-slate-700 sm:col-span-2">
                  Workspace URL
                  <span className="flex h-11 items-center rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm">
                    <span className="text-slate-400">orbit.app/</span>
                    <input
                      required
                      minLength={2}
                      maxLength={60}
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      value={slug}
                      aria-label="Workspace URL name"
                      onChange={(event) => {
                        setSlugEdited(true);
                        setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                      }}
                      className="min-w-0 flex-1 bg-transparent outline-none"
                    />
                  </span>
                  <span className="block text-xs font-normal text-slate-500">
                    Lowercase letters, numbers and single hyphens.
                  </span>
                </label>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-start gap-4 rounded-xl border-2 border-violet-500 bg-violet-50 p-5">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-violet-200 text-violet-800">
                    <Plane className="size-6" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">ORBIT Travel</h3>
                    <p className="mt-1 text-sm leading-6 text-slate-600">
                      Manage enquiries, itineraries and travel quotations.
                    </p>
                    <p className="mt-2 text-xs font-medium text-violet-800">Included · Active</p>
                  </div>
                  <Check className="size-5 shrink-0 text-violet-700" aria-hidden />
                </div>
                <div className="flex items-start gap-4 rounded-xl border-2 border-violet-500 bg-violet-50 p-5">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-violet-200 text-violet-800">
                    <BriefcaseBusiness className="size-6" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">ORBIT CRM</h3>
                    <p className="mt-1 text-sm leading-6 text-slate-600">
                      Manage leads, accounts, pipelines, quotes, orders and support.
                    </p>
                    <p className="mt-2 text-xs font-medium text-violet-800">Included · Active</p>
                  </div>
                  <Check className="size-5 shrink-0 text-violet-700" aria-hidden />
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4 rounded-xl bg-slate-50 p-6 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Organisation</span>
                  <span className="font-medium">{name}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Workspace URL</span>
                  <span className="font-medium">orbit.app/{slug}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Applications</span>
                  <span className="font-medium">ORBIT Travel, ORBIT CRM</span>
                </div>
                <p className="border-t border-slate-200 pt-4 leading-6 text-slate-600">
                  You’ll be the owner of this private workspace. Both applications are enabled when
                  the workspace is created.
                </p>
              </div>
            )}

            {error && (
              <p role="alert" className="mt-5 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-8 flex justify-between border-t border-slate-100 pt-6">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  step > 1
                    ? setStep(step - 1)
                    : navigate(memberships.length > 0 ? ROUTES.dashboard : ROUTES.home)
                }
              >
                Back
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating workspace…" : step === 3 ? "Open workspace" : "Continue"}
                {step === 3 && <span aria-hidden>→</span>}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
