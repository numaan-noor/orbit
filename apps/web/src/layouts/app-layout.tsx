import { useState } from "react";
import { ORBIT_BRAND, ROUTES } from "@orbit/shared";
import { LayoutDashboard, LogOut, Plane } from "lucide-react";
import { Link, Navigate, NavLink, Outlet } from "react-router-dom";
import { ErrorState, LoadingState } from "@/components/page-state";
import { OrbitMark } from "@/components/orbit-mark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { cn } from "@/lib/utils";

const nav = [
  { to: ROUTES.dashboard, label: "Applications", icon: LayoutDashboard, end: true },
  { to: ROUTES.travel, label: "ORBIT Travel", icon: Plane, end: false },
];

export function AppLayout() {
  const { signOut, user } = useAuth();
  const { memberships, activeOrganisation, setActiveOrganisationId, loading, error, refresh } =
    useOrganisations();
  const [signOutError, setSignOutError] = useState<string | null>(null);

  if (loading) return <LoadingState label="Loading your workspaces" />;
  if (error)
    return (
      <ErrorState
        title="Could not load workspaces"
        message={error}
        onRetry={() => void refresh()}
      />
    );
  if (memberships.length === 0) return <Navigate to={ROUTES.onboarding} replace />;
  if (!activeOrganisation) return <LoadingState label="Selecting your workspace" />;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col border-b bg-ink text-white md:w-64 md:border-b-0">
        <Link to={ROUTES.dashboard} className="flex h-16 items-center gap-2 px-5">
          <OrbitMark className="size-8 text-white" />
          <span className="font-display text-xl font-bold">{ORBIT_BRAND.name}</span>
        </Link>
        <div className="px-3 pb-4">
          <label
            className="mb-1 block text-xs font-medium uppercase tracking-wide text-white/60"
            htmlFor="organisation-switcher"
          >
            Workspace
          </label>
          <select
            id="organisation-switcher"
            aria-label="Switch organisation"
            className="h-10 w-full rounded-md border border-white/20 bg-white/10 px-2 text-sm text-white"
            value={activeOrganisation.id}
            onChange={(event) => setActiveOrganisationId(event.target.value)}
          >
            {memberships.map(({ organisation_id, organisations }) => (
              <option className="text-ink" value={organisation_id} key={organisation_id}>
                {organisations.name}
              </option>
            ))}
          </select>
          <Link
            className="mt-2 inline-block text-xs text-white/70 underline hover:text-white"
            to={ROUTES.onboarding}
          >
            Create another workspace
          </Link>
        </div>
        <nav
          aria-label="Applications"
          className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-0"
        >
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap hover:bg-white/10",
                  isActive && "bg-white/15 font-medium",
                )
              }
            >
              <Icon className="size-4" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-white/15 p-3">
          <p className="truncate px-2 pb-2 text-xs text-white/65">{user?.email}</p>
          {signOutError && (
            <p role="alert" className="px-2 pb-2 text-xs text-red-200">
              {signOutError}
            </p>
          )}
          <Button
            variant="ghost"
            className="w-full justify-start text-white hover:bg-white/10 hover:text-white"
            onClick={() =>
              void signOut().catch((cause: unknown) =>
                setSignOutError(cause instanceof Error ? cause.message : "Could not sign out."),
              )
            }
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </Button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex h-16 items-center justify-between border-b bg-card px-4 sm:px-8">
          <div>
            <p className="text-xs text-muted-foreground">Workspace</p>
            <p className="font-semibold">{activeOrganisation.name}</p>
          </div>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium capitalize">
            {
              memberships.find(({ organisation_id }) => organisation_id === activeOrganisation.id)
                ?.role
            }
          </span>
        </header>
        <main className="mx-auto max-w-6xl p-4 sm:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
