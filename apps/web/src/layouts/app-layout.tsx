import { useState } from "react";
import {
  BriefcaseBusiness,
  ContactRound,
  Handshake,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Plane,
  Settings2,
  TicketCheck,
  UserCog,
  Megaphone,
  PackageSearch,
  PackageCheck,
  ChartNoAxesCombined,
  CalendarDays,
  CalendarCheck2,
  Building2,
  Search,
  Braces,
  FileText,
  Users,
  UsersRound,
  Workflow,
  Mail,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { ErrorState, LoadingState } from "@/components/page-state";
import { OrbitMark } from "@/components/orbit-mark";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { NotificationsMenu } from "@/features/crm/notifications-menu";
import { cn } from "@/lib/utils";
import { ROUTES } from "@orbit/shared";

const workspaceNav = [
  { to: ROUTES.dashboard, label: "Overview", icon: LayoutDashboard, end: true },
  { to: ROUTES.applications, label: "Applications", icon: Settings2, end: true },
];
const travelNav = [
  { to: ROUTES.travel, label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: ROUTES.travelEnquiries, label: "Enquiries", icon: LayoutDashboard, end: true },
  { to: ROUTES.travelQuotations, label: "Quotations", icon: Plane, end: true },
  { to: ROUTES.travelBookings, label: "Bookings", icon: CalendarCheck2, end: true },
  { to: ROUTES.travelCustomers, label: "Customers", icon: Users, end: true },
  { to: ROUTES.travelSuppliers, label: "Suppliers", icon: Building2, end: true },
];
const crmNav = [
  { to: ROUTES.crm, label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: ROUTES.crmLeads, label: "Leads", icon: ContactRound, end: true },
  { to: ROUTES.crmContacts, label: "Contacts", icon: UsersRound, end: true },
  { to: ROUTES.crmAccounts, label: "Accounts", icon: BriefcaseBusiness, end: true },
  { to: ROUTES.crmOpportunities, label: "Opportunities", icon: Handshake, end: true },
  { to: ROUTES.crmActivities, label: "Activities", icon: ListTodo, end: true },
  { to: ROUTES.crmEmailTemplates, label: "Email templates", icon: Mail, end: true },
  { to: ROUTES.crmSettings, label: "CRM settings", icon: SlidersHorizontal, end: true },
  { to: ROUTES.crmCalendar, label: "Calendar", icon: CalendarDays, end: true },
  { to: ROUTES.crmSupport, label: "Support cases", icon: TicketCheck, end: true },
  { to: ROUTES.crmTeam, label: "Team & roles", icon: UserCog, end: true },
  { to: ROUTES.crmCampaigns, label: "Campaigns", icon: Megaphone, end: true },
  { to: ROUTES.crmProducts, label: "Products & services", icon: PackageSearch, end: true },
  { to: ROUTES.crmQuotes, label: "Quotes & proposals", icon: FileText, end: true },
  { to: ROUTES.crmOrders, label: "Sales orders", icon: PackageCheck, end: true },
  { to: ROUTES.crmReports, label: "Reports & analytics", icon: ChartNoAxesCombined, end: true },
  { to: ROUTES.crmCustomFields, label: "Custom fields", icon: Braces, end: true },
  { to: ROUTES.crmAutomation, label: "Automation", icon: Workflow, end: true },
];

function navigationClass(active: boolean, selected = false) {
  return cn(
    "mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm transition-colors",
    selected
      ? "bg-[#a58ade] font-semibold text-[#1d1533]"
      : active
        ? "bg-[#303448] text-white"
        : "text-slate-300 hover:bg-white/5 hover:text-white",
  );
}

export function AppLayout() {
  const { signOut, user } = useAuth();
  const { memberships, activeOrganisation, setActiveOrganisationId, loading, error, refresh } =
    useOrganisations();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const location = useLocation();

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

  const isTravelRoute =
    location.pathname === ROUTES.travel || location.pathname.startsWith(`${ROUTES.travel}/`);
  const isCrmRoute =
    location.pathname === ROUTES.crm || location.pathname.startsWith(`${ROUTES.crm}/`);
  const pageTitle =
    location.pathname === ROUTES.travelQuotationNew
      ? "Quotation builder"
      : location.pathname === ROUTES.travel
        ? "Dashboard"
        : location.pathname === ROUTES.travelEnquiries
          ? "Enquiries"
          : location.pathname === ROUTES.travelBookings
            ? "Bookings"
            : location.pathname === ROUTES.travelCustomers
              ? "Customers"
              : location.pathname === ROUTES.travelSuppliers
                ? "Suppliers"
                : location.pathname.startsWith(ROUTES.travelQuotations)
                  ? "Quotations"
                  : location.pathname === ROUTES.crm
                    ? "CRM Dashboard"
                    : location.pathname === ROUTES.crmLeads
                      ? "Leads"
                      : location.pathname === ROUTES.crmContacts
                        ? "Contacts"
                        : location.pathname === ROUTES.crmAccounts
                          ? "Accounts"
                          : location.pathname === ROUTES.crmOpportunities
                            ? "Opportunities"
                            : location.pathname === ROUTES.crmActivities
                              ? "Activities"
                              : location.pathname === ROUTES.crmCalendar
                                ? "Calendar"
                                : location.pathname === ROUTES.crmSupport
                                  ? "Support cases"
                                  : location.pathname === ROUTES.crmTeam
                                    ? "Team & roles"
                                    : location.pathname === ROUTES.crmCampaigns
                                      ? "Campaigns"
                                      : location.pathname === ROUTES.crmProducts
                                        ? "Products & services"
                                        : location.pathname === ROUTES.crmQuotes
                                          ? "Quotes & proposals"
                                          : location.pathname === ROUTES.crmOrders
                                            ? "Sales orders"
                                            : location.pathname === ROUTES.crmReports
                                              ? "Reports & analytics"
                                              : location.pathname === ROUTES.crmSearch
                                                ? "Global search"
                                                : location.pathname === ROUTES.crmCustomFields
                                                  ? "Custom fields"
                                                  : location.pathname === ROUTES.crmAutomation
                                                    ? "Workflow automation"
                                                    : location.pathname === ROUTES.crmEmailTemplates
                                                      ? "Email templates"
                                                      : location.pathname === ROUTES.crmSettings
                                                        ? "CRM settings"
                                                        : location.pathname === ROUTES.applications
                                                          ? "Applications"
                                                          : location.pathname ===
                                                              ROUTES.organisationSettings
                                                            ? "Organisation"
                                                            : "Overview";

  return (
    <div className="min-h-screen bg-background text-foreground">
      {mobileOpen && (
        <button
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={cn(
          "print-hide fixed inset-y-0 left-0 z-40 flex w-[238px] flex-col bg-ink text-slate-300 transition-transform duration-200 lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[86px] items-center px-7">
          <Link to={ROUTES.dashboard} className="flex items-center gap-2.5 text-white">
            <OrbitMark className="size-8" />
            <span className="text-[25px] font-semibold tracking-[.15em]">ORBIT</span>
          </Link>
          <button
            className="ml-auto flex h-10 w-10 items-center justify-center lg:hidden"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="px-4">
          <label className="sr-only" htmlFor="organisation-switcher">
            Switch organisation
          </label>
          <div className="mb-7 flex min-h-16 items-center gap-3 rounded-lg border border-[#363c50] bg-[#232a3d] px-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#e8e0fb] text-sm font-semibold text-[#665092]">
              {activeOrganisation.name.slice(0, 2).toUpperCase()}
            </span>
            <select
              id="organisation-switcher"
              aria-label="Switch organisation"
              className="min-w-0 flex-1 appearance-none bg-transparent text-sm font-medium text-white outline-none"
              value={activeOrganisation.id}
              onChange={(event) => {
                setActiveOrganisationId(event.target.value);
                setMobileOpen(false);
              }}
            >
              {memberships.map(({ organisation_id, organisations }) => (
                <option className="text-ink" value={organisation_id} key={organisation_id}>
                  {organisations.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          <nav aria-label="Workspace navigation" className="px-4">
            <p className="mb-3 px-3 text-xs font-medium tracking-widest text-slate-400">
              WORKSPACE
            </p>
            {workspaceNav.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => navigationClass(isActive)}
              >
                <Icon className="size-[18px]" aria-hidden /> {label}
              </NavLink>
            ))}
          </nav>

          <div className="mx-6 my-5 border-t border-[#32384a]" />
          <nav aria-label="ORBIT CRM" className="px-4">
            <div className="mb-3 flex items-center gap-2 px-3 text-xs font-medium tracking-widest text-slate-400">
              <BriefcaseBusiness className="size-3.5 text-[#c9b8ff]" aria-hidden /> ORBIT CRM
            </div>
            {crmNav.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => navigationClass(isActive, isActive)}
              >
                <Icon className="size-[18px]" aria-hidden /> {label}
              </NavLink>
            ))}
          </nav>

          <div className="mx-6 my-6 border-t border-[#32384a]" />
          <nav aria-label="ORBIT Travel" className="px-4">
            <div className="mb-3 flex items-center gap-2 px-3 text-xs font-medium tracking-widest text-slate-400">
              <Plane className="size-3.5 text-[#c9b8ff]" aria-hidden /> ORBIT TRAVEL
            </div>
            {travelNav.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => navigationClass(isActive, isActive)}
              >
                <Icon className="size-[18px]" aria-hidden /> {label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-auto px-4 pb-4">
          <div className="mb-4 rounded-lg border border-[#3b3e58] bg-[#252b40] p-4">
            <span className="mb-2 flex items-center gap-2 text-sm font-medium text-white">
              <span className="size-2 rounded-full bg-[#b8a4ff]" /> Built for your next chapter
            </span>
            <p className="text-xs leading-5 text-slate-300">One workspace. More possibilities.</p>
            <Link
              to={ROUTES.applications}
              onClick={() => setMobileOpen(false)}
              className="mt-3 inline-flex min-h-9 items-center gap-2 text-xs font-medium text-[#d0bfff]"
            >
              Explore applications <span aria-hidden>→</span>
            </Link>
          </div>
          <NavLink
            to={ROUTES.organisationSettings}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) => navigationClass(isActive)}
          >
            <Settings2 className="size-[18px]" aria-hidden /> Organisation settings
          </NavLink>
        </div>

        <div className="border-t border-[#32384a] px-4 py-3">
          {signOutError && (
            <p role="alert" className="px-2 pb-2 text-xs text-red-200">
              {signOutError}
            </p>
          )}
          <div className="flex items-center gap-3 px-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#cfc5b7] text-xs font-semibold text-[#38322c]">
              {(user?.email?.[0] ?? "O").toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-white">{user?.email}</span>
              <span className="block pt-0.5 text-xs capitalize text-slate-400">
                {
                  memberships.find(
                    ({ organisation_id }) => organisation_id === activeOrganisation.id,
                  )?.role
                }
              </span>
            </span>
            <button
              className="flex size-10 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Sign out"
              onClick={() =>
                void signOut().catch((cause: unknown) =>
                  setSignOutError(cause instanceof Error ? cause.message : "Could not sign out."),
                )
              }
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 lg:ml-[238px]">
        <header className="print-hide flex h-[72px] items-center justify-between gap-4 border-b border-[#e6e8ef] bg-white px-5 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <button
              className="flex size-10 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="size-5" aria-hidden />
            </button>
            <span className="hidden text-slate-500 sm:inline">
              {isTravelRoute ? "ORBIT Travel" : isCrmRoute ? "ORBIT CRM" : "Workspace"}
            </span>
            <span className="hidden text-slate-400 sm:inline" aria-hidden>
              ›
            </span>
            <span className="truncate font-medium">{pageTitle}</span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <Link
              to={ROUTES.crmSearch}
              aria-label="Search CRM"
              className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm text-slate-600 hover:border-violet-300 hover:text-violet-700"
            >
              <Search className="size-4" aria-hidden />
              <span className="hidden sm:inline">Search CRM</span>
            </Link>
            <NotificationsMenu />
            <span className="hidden items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 sm:flex">
              <span className="size-1.5 rounded-full bg-emerald-600" /> Workspace active
            </span>
            <span className="hidden h-7 border-l border-slate-200 sm:block" />
            <span className="max-w-40 truncate text-xs text-slate-500 sm:text-sm">
              {activeOrganisation.name}
            </span>
          </div>
        </header>
        <main className="min-h-[calc(100vh-72px)] min-w-0 p-5 lg:px-8 lg:py-7 xl:px-9">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
