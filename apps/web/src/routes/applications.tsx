import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BriefcaseBusiness, Plane, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import {
  useApplicationCatalogue,
  useOrganisationApplications,
} from "@/features/applications/application-queries";
import { useOrganisationEntitlements } from "@/features/applications/platform-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

const appLaunchPath: Record<string, string> = {
  travel: ROUTES.travel,
  crm: ROUTES.crm,
};

export default function Applications() {
  const { activeOrganisation, memberships } = useOrganisations();
  const queryClient = useQueryClient();

  const catalogue = useApplicationCatalogue();
  const orgApps = useOrganisationApplications(activeOrganisation?.id);
  const entitlements = useOrganisationEntitlements(activeOrganisation?.id);

  const [togglingAppId, setTogglingAppId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const activeRole =
    memberships.find((item) => item.organisation_id === activeOrganisation?.id)?.role ?? "";
  const isOrgAdmin = activeRole === "owner" || activeRole === "admin";

  if (catalogue.isLoading || orgApps.isLoading)
    return <LoadingState label="Loading applications" />;
  const error = catalogue.error ?? orgApps.error;
  if (error) {
    return (
      <ErrorState
        title="Applications could not be loaded"
        message={error.message}
        onRetry={() => {
          void catalogue.refetch();
          void orgApps.refetch();
          void entitlements.refetch();
        }}
      />
    );
  }

  const orgStatusById = new Map(
    (orgApps.data ?? []).map((item) => [item.application_id, item.status]),
  );

  const allowedApps = Array.isArray(entitlements.data?.effective_entitlements?.applications)
    ? (entitlements.data?.effective_entitlements?.applications as string[])
    : [];

  async function handleToggleApplication(
    applicationId: string,
    name: string,
    currentStatus?: string,
  ) {
    if (!supabase || !activeOrganisation) return;
    setFeedback(null);
    const nextStatus = currentStatus === "active" ? "suspended" : "active";
    setTogglingAppId(applicationId);
    try {
      const { error: rpcError } = await supabase.rpc("set_organisation_application_status", {
        target_organisation_id: activeOrganisation.id,
        target_application_id: applicationId,
        next_status: nextStatus,
      });
      if (rpcError) throw rpcError;
      await queryClient.invalidateQueries({
        queryKey: ["organisation-applications", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["organisation-entitlements", activeOrganisation.id],
      });
      setFeedback({
        kind: "success",
        text: `${name} is now ${nextStatus} for ${activeOrganisation.name}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update application status.",
      });
    } finally {
      setTogglingAppId(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <p className="mb-2 text-xs font-medium tracking-wide text-slate-500">CATALOGUE</p>
        <h1 className="text-[28px] font-semibold tracking-[-.8px]">Applications</h1>
        <p className="mt-2 text-sm text-slate-600">
          Manage applications enabled for {activeOrganisation?.name ?? "this workspace"} against
          your active subscription entitlements.
        </p>
      </div>

      {entitlements.data ? (
        <section
          aria-label="Subscription plan summary"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e6e8ef] bg-white p-5"
        >
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#efebf8] text-[#7860db]">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Plan: {entitlements.data.plan_name ?? "Unassigned"} (
                <span className="capitalize">{entitlements.data.status}</span>)
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Max workspace seats:{" "}
                {String(entitlements.data.effective_entitlements?.max_members ?? "—")} · Entitled
                apps: {allowedApps.length ? allowedApps.join(", ").toUpperCase() : "None"}
              </p>
            </div>
          </div>
          <Link
            to={ROUTES.organisationSettings}
            className="text-sm font-medium text-[#7860db] hover:underline"
          >
            View plan & workspace settings
          </Link>
        </section>
      ) : null}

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

      <div className="grid gap-4 md:grid-cols-2">
        {(catalogue.data ?? []).map((app) => {
          const status = orgStatusById.get(app.id);
          const Icon = app.slug === "crm" ? BriefcaseBusiness : Plane;
          const entitled = !allowedApps.length || allowedApps.includes(app.slug);
          return (
            <Card key={app.id} className="rounded-xl border-[#e6e8ef]">
              <CardContent className="flex h-full flex-col justify-between p-6 text-foreground">
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span
                      className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                        status === "active"
                          ? "bg-emerald-50 text-emerald-800"
                          : status === "suspended"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {status ?? "Not enabled"}
                    </span>
                  </div>
                  <h2 className="mt-4 text-lg font-semibold">{app.name}</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{app.description}</p>
                  {!entitled ? (
                    <p className="mt-2 text-xs text-amber-700">
                      Not included in the current plan entitlements.
                    </p>
                  ) : null}
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  {status === "active" ? (
                    <Link
                      to={appLaunchPath[app.slug] ?? ROUTES.dashboard}
                      className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-violet-700"
                    >
                      Open {app.name} <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-500">
                      {status === "suspended" ? "Suspended for workspace" : "Available to enable"}
                    </span>
                  )}

                  {isOrgAdmin ? (
                    <button
                      type="button"
                      disabled={togglingAppId === app.id}
                      onClick={() => handleToggleApplication(app.id, app.name, status)}
                      className={`min-h-10 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                        status === "active"
                          ? "border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                          : "bg-[#7860db] text-white hover:bg-[#6a52cf]"
                      } disabled:opacity-60`}
                    >
                      {togglingAppId === app.id
                        ? "Updating…"
                        : status === "active"
                          ? "Suspend"
                          : "Enable"}
                    </button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
