import { ArrowRight, Boxes, BriefcaseBusiness, Plane, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisationApplications } from "@/features/applications/application-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { ROUTES } from "@orbit/shared";

export default function Dashboard() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const {
    data: apps,
    isLoading,
    error,
    refetch,
  } = useOrganisationApplications(activeOrganisation?.id);
  const role = memberships.find(
    ({ organisations }) => organisations.id === activeOrganisation?.id,
  )?.role;
  const displayName =
    typeof user?.user_metadata.full_name === "string"
      ? user.user_metadata.full_name.split(" ")[0]
      : user?.email?.split("@")[0];

  if (isLoading) return <LoadingState label="Loading your applications" />;
  if (error)
    return (
      <ErrorState
        title="Applications could not be loaded"
        message={error.message}
        onRetry={() => void refetch()}
      />
    );

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 flex items-center gap-2 text-xs font-medium tracking-wide text-slate-500">
            <span className="size-1.5 rounded-full bg-[#9473dd]" /> YOUR BUSINESS, AT A GLANCE
          </p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">
            Welcome{displayName ? `, ${displayName}` : ""}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Your business applications and workspace access.
          </p>
        </div>
        <Link
          to={ROUTES.applications}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#e3e5ec] bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          Browse applications <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="p-0 text-foreground">
            <p className="text-sm text-slate-500">Workspace</p>
            <p className="mt-3 truncate text-xl font-semibold">{activeOrganisation?.name}</p>
            <p className="mt-2 text-xs text-slate-500">{activeOrganisation?.slug}</p>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="p-0 text-foreground">
            <p className="text-sm text-slate-500">Active applications</p>
            <p className="mt-3 text-[29px] font-semibold tracking-[-1px]">{apps?.length ?? 0}</p>
            <p className="mt-2 text-xs text-slate-500">Available in this workspace</p>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-[#e6e8ef] p-5 sm:col-span-2">
          <CardContent className="flex h-full items-center gap-4 p-0 text-foreground">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-[#eaf7f0] text-[#378564]">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm text-slate-500">Your workspace access</p>
              <p className="mt-1 font-semibold capitalize">{role ?? "Member"}</p>
              <p className="mt-1 text-xs text-slate-500">
                Organisation membership governs access to business data.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="apps-heading">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 id="apps-heading" className="text-lg font-semibold">
              Your applications
            </h2>
            <p className="mt-1 text-sm text-slate-500">One workspace. Connected possibilities.</p>
          </div>
        </div>
        {apps?.length ? (
          <div className="grid gap-5 md:grid-cols-2">
            {apps.map(({ id, status, applications: app }) => {
              const isTravel = app.slug === "travel";
              const isCrm = app.slug === "crm";
              const href = isTravel ? ROUTES.travel : isCrm ? ROUTES.crm : ROUTES.applications;
              const Icon = isTravel ? Plane : isCrm ? BriefcaseBusiness : Boxes;
              return (
                <Card key={id} className="rounded-xl border-[#e6e8ef]">
                  <CardHeader className="flex flex-row items-center gap-4 p-6 pb-3">
                    <span className="grid size-14 place-items-center rounded-xl bg-violet-100 text-violet-700">
                      <Icon className="size-7" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base">{app.name}</CardTitle>
                      <p className="mt-1 text-sm text-slate-500">{app.category}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium capitalize text-emerald-800">
                      {status}
                    </span>
                  </CardHeader>
                  <CardContent className="p-6 pt-0">
                    <p className="min-h-10 text-sm leading-6 text-slate-600">{app.description}</p>
                    <Link
                      to={href}
                      className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-violet-700 hover:text-violet-900"
                    >
                      Open application <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card className="rounded-xl border-dashed border-[#d8d5e5] p-8 text-center">
            <CardContent className="p-0 text-muted-foreground">
              <Boxes className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
              <p className="font-medium text-foreground">No applications are active yet</p>
              <p className="mt-2 text-sm">
                Browse the catalogue to see what’s available for your workspace.
              </p>
              <Link
                to={ROUTES.applications}
                className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-violet-700"
              >
                Browse applications <ArrowRight className="ml-2 size-4" aria-hidden />
              </Link>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
