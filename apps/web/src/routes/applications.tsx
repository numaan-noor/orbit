import { ArrowRight, Boxes, BriefcaseBusiness, Plane } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import {
  useApplicationCatalogue,
  useOrganisationApplications,
} from "@/features/applications/application-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { ROUTES } from "@orbit/shared";

export default function Applications() {
  const { activeOrganisation } = useOrganisations();
  const catalog = useApplicationCatalogue();
  const active = useOrganisationApplications(activeOrganisation?.id);

  if (catalog.isLoading || active.isLoading) return <LoadingState label="Loading applications" />;
  if (catalog.error || active.error)
    return (
      <ErrorState
        title="Applications could not be loaded"
        message={(catalog.error ?? active.error)?.message}
        onRetry={() => {
          void catalog.refetch();
          void active.refetch();
        }}
      />
    );

  const activeIds = new Set(active.data?.map((entry) => entry.application_id));

  return (
    <div className="mx-auto max-w-6xl">
      <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">
        YOUR BUSINESS, CONNECTED
      </p>
      <h1 className="text-[28px] font-semibold">A world of possibilities.</h1>
      <p className="mb-8 mt-2 text-sm text-slate-600">
        Purpose-built applications. One familiar workspace.
      </p>
      {catalog.data?.length ? (
        <div className="grid gap-6 md:grid-cols-2">
          {catalog.data.map((app) => {
            const enabled = activeIds.has(app.id);
            const isTravel = app.slug === "travel";
            const isCrm = app.slug === "crm";
            const Icon = isTravel ? Plane : isCrm ? BriefcaseBusiness : Boxes;
            const href = isTravel ? ROUTES.travel : isCrm ? ROUTES.crm : undefined;
            return (
              <Card key={app.id} className="rounded-xl border-[#e6e8ef]">
                <CardHeader className="flex flex-row items-start justify-between gap-3 p-6 pb-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-violet-700">
                      {app.category}
                    </p>
                    <CardTitle className="mt-2">{app.name}</CardTitle>
                  </div>
                  <span
                    className={
                      enabled
                        ? "rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
                        : "rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"
                    }
                  >
                    {enabled ? "Active" : "Available"}
                  </span>
                </CardHeader>
                <CardContent className="p-6 pt-4">
                  <span className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                    <Icon className="size-8" aria-hidden />
                  </span>
                  <p className="min-h-12 text-sm leading-6 text-slate-600">{app.description}</p>
                  {enabled && href ? (
                    <Link
                      to={href}
                      className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-violet-700"
                    >
                      Open application <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  ) : (
                    <span className="mt-5 inline-flex min-h-11 items-center text-sm text-slate-500">
                      Activation is managed by your organisation administrator.
                    </span>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="rounded-xl border-dashed border-[#d8d5e5] p-8 text-center">
          <CardContent className="p-0 text-sm text-muted-foreground">
            <Boxes className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
            There are no applications available in the catalogue yet.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
