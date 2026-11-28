import { useMemo, useState } from "react";
import {
  ArrowRight,
  BriefcaseBusiness,
  ContactRound,
  Handshake,
  Plus,
  TrendingUp,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import {
  useCrmDashboardSummary,
  useCrmEmployeePerformance,
  useCrmLeads,
  useCrmMembershipRole,
  useCrmPipelines,
  useCrmRecentActivities,
  useCrmSalesTrends,
} from "@/features/crm/crm-queries";
import { ROUTES } from "@orbit/shared";

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const defaultWidgets = [
  "metric-total-leads",
  "metric-new-leads",
  "metric-open-opportunities",
  "metric-pipeline-value",
  "metric-weighted-forecast",
  "metric-won-revenue",
  "metric-average-deal-size",
  "metric-average-sales-cycle",
  "metric-qualified-leads",
  "metric-tasks-due-today",
  "metric-upcoming-meetings",
  "employee-performance",
  "team-performance",
  "pipeline-distribution",
  "recent-leads",
  "recent-activity",
];
const widgetLabels: Record<string, string> = {
  "metric-total-leads": "Leads in period",
  "metric-new-leads": "New leads",
  "metric-open-opportunities": "Open opportunities",
  "metric-pipeline-value": "Pipeline value",
  "metric-weighted-forecast": "Weighted forecast",
  "metric-won-revenue": "Won revenue",
  "metric-average-deal-size": "Average deal size",
  "metric-average-sales-cycle": "Average sales cycle",
  "metric-qualified-leads": "Qualified leads",
  "metric-tasks-due-today": "Tasks due today",
  "metric-upcoming-meetings": "Upcoming meetings",
  "employee-performance": "Employee performance",
  "team-performance": "Team performance",
  "pipeline-distribution": "Pipeline distribution",
  "recent-leads": "Recently added leads",
  "recent-activity": "Recent customer activity",
};

export default function CrmDashboard() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const role = useCrmMembershipRole(activeOrganisation?.id, user?.id);
  const organisationRole = memberships.find(
    (membership) => membership.organisation_id === activeOrganisation?.id,
  )?.role;
  const canViewEmployeePerformance =
    ["owner", "admin"].includes(organisationRole ?? "") ||
    [
      "crm_admin",
      "sales_manager",
      "sales_representative",
      "marketing_manager",
      "read_only",
    ].includes(role.data ?? "");
  const [period, setPeriod] = useState("month");
  const [customStart, setCustomStart] = useState(() =>
    dateKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
  );
  const [customEnd, setCustomEnd] = useState(() => dateKey(new Date()));
  const [, setWidgetPrefsVersion] = useState(0);
  const leads = useCrmLeads(activeOrganisation?.id, "", "all");
  const recentActivities = useCrmRecentActivities(activeOrganisation?.id);
  const pipelines = useCrmPipelines(activeOrganisation?.id);
  const pipeline = pipelines.data?.find((entry) => entry.is_default) ?? pipelines.data?.[0];
  const start = useMemo(() => {
    const date = new Date();
    if (period === "custom") return new Date(`${customStart}T00:00:00`);
    if (period === "quarter") date.setMonth(Math.floor(date.getMonth() / 3) * 3, 1);
    else if (period === "year") date.setMonth(0, 1);
    else date.setDate(1);
    date.setHours(0, 0, 0, 0);
    return date;
  }, [period, customStart]);
  const end = new Date();
  const rangeStart = period === "custom" ? customStart : dateKey(start);
  const rangeEnd = period === "custom" ? customEnd : dateKey(end);
  const summary = useCrmDashboardSummary(activeOrganisation?.id, rangeStart, rangeEnd);
  const employees = useCrmEmployeePerformance(
    activeOrganisation?.id,
    rangeStart,
    rangeEnd,
    canViewEmployeePerformance,
  );
  const salesTrends = useCrmSalesTrends(
    activeOrganisation?.id,
    rangeStart,
    rangeEnd,
    "month",
    canViewEmployeePerformance,
  );
  const dashboardStorageKey = `orbit-crm-dashboard-widgets:${activeOrganisation?.id ?? "none"}`;
  const visibleWidgets = (() => {
    const saved = window.localStorage.getItem(dashboardStorageKey);
    if (!saved) return defaultWidgets;
    try {
      const value: unknown = JSON.parse(saved);
      return Array.isArray(value)
        ? value.filter((id): id is string => typeof id === "string" && defaultWidgets.includes(id))
        : defaultWidgets;
    } catch {
      return defaultWidgets;
    }
  })();
  const toggleWidget = (widgetId: string) => {
    const next = visibleWidgets.includes(widgetId)
      ? visibleWidgets.filter((id) => id !== widgetId)
      : [...visibleWidgets, widgetId];
    window.localStorage.setItem(dashboardStorageKey, JSON.stringify(next));
    setWidgetPrefsVersion((version) => version + 1);
  };
  if (
    leads.isLoading ||
    recentActivities.isLoading ||
    pipelines.isLoading ||
    summary.isLoading ||
    role.isLoading ||
    employees.isLoading ||
    salesTrends.isLoading
  )
    return <LoadingState label="Loading CRM dashboard" />;
  if (
    leads.error ||
    recentActivities.error ||
    pipelines.error ||
    summary.error ||
    role.error ||
    employees.error ||
    salesTrends.error
  )
    return (
      <ErrorState
        title="CRM dashboard could not be loaded"
        message={
          (
            leads.error ??
            recentActivities.error ??
            pipelines.error ??
            summary.error ??
            role.error ??
            employees.error ??
            salesTrends.error
          )?.message
        }
        onRetry={() => {
          void leads.refetch();
          void recentActivities.refetch();
          void pipelines.refetch();
          void summary.refetch();
          void employees.refetch();
          void salesTrends.refetch();
          void role.refetch();
        }}
      />
    );
  const leadRows = leads.data?.rows ?? [];
  const stats = summary.data;
  const stages = pipeline?.crm_pipeline_stages ?? [];
  const wonByCurrency = new Map<string, { revenue: number; deals: number }>();
  for (const point of salesTrends.data?.revenue_trends ?? []) {
    const totals = wonByCurrency.get(point.currency) ?? { revenue: 0, deals: 0 };
    totals.revenue += point.revenue;
    totals.deals += point.deals_won;
    wonByCurrency.set(point.currency, totals);
  }
  const averageDealSize = [...wonByCurrency].map(([currency, totals]) => ({
    currency,
    amount: totals.deals ? totals.revenue / totals.deals : 0,
  }));
  const currencyTotal = (values: { currency: string; amount: number }[]) =>
    values
      .map(({ currency, amount }) =>
        new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency,
          maximumFractionDigits: 0,
        }).format(amount),
      )
      .join(" · ") || "₹0";
  const metrics = [
    {
      title: "Total leads",
      value: String(stats?.leads.total ?? 0),
      detail: `Created ${rangeStart} through ${rangeEnd}`,
      icon: ContactRound,
    },
    {
      title: "New leads",
      value: String(stats?.leads.new ?? 0),
      detail: "Created during selected period",
      icon: Plus,
    },
    {
      title: "Open opportunities",
      value: String(stats?.opportunities.open ?? 0),
      detail: "Across all configured pipelines",
      icon: Handshake,
    },
    {
      title: "Pipeline value",
      value: currencyTotal(
        (stats?.opportunities.pipeline ?? []).map((item) => ({
          currency: item.currency,
          amount: item.amount,
        })),
      ),
      detail: "Open value by currency · all records",
      icon: BriefcaseBusiness,
    },
    {
      title: "Weighted forecast",
      value: currencyTotal(
        (stats?.opportunities.pipeline ?? []).map((item) => ({
          currency: item.currency,
          amount: item.weighted,
        })),
      ),
      detail: "Stage probability × deal value",
      icon: TrendingUp,
    },
    {
      title: "Won revenue",
      value: currencyTotal(stats?.opportunities.won_revenue ?? []),
      detail: `${stats?.opportunities.won ?? 0} deals won during selected period`,
      icon: TrendingUp,
    },
    {
      title: "Average deal size",
      value: averageDealSize.length ? currencyTotal(averageDealSize) : "—",
      detail: "Average first-time win by currency",
      icon: BriefcaseBusiness,
    },
    {
      title: "Average sales cycle",
      value:
        salesTrends.data?.average_sales_cycle_days == null
          ? "—"
          : `${salesTrends.data.average_sales_cycle_days} days`,
      detail: "Creation to first won stage",
      icon: Handshake,
    },
    {
      title: "Qualified leads",
      value: String(stats?.leads.qualified ?? 0),
      detail: `${stats?.leads.conversion_rate ?? 0}% lead conversion`,
      icon: ContactRound,
    },
    {
      title: "Tasks due today",
      value: String(stats?.activities.due_today ?? 0),
      detail: `${stats?.activities.overdue ?? 0} overdue`,
      icon: Plus,
    },
    {
      title: "Upcoming meetings",
      value: String(stats?.activities.upcoming_meetings ?? 0),
      detail: "Next seven days",
      icon: Handshake,
    },
  ];
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-violet-700">ORBIT CRM</p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">Sales overview</h1>
          <p className="mt-2 text-sm text-slate-600">
            Live leads and pipeline for {activeOrganisation?.name}.
          </p>
        </div>
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="crm-period">
            Dashboard date range
          </label>
          <select
            id="crm-period"
            className="h-10 rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          >
            <option value="month">This month</option>
            <option value="quarter">This quarter</option>
            <option value="year">This year</option>
            <option value="custom">Custom range</option>
          </select>
          {period === "custom" && (
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="crm-range-start">
                Start date
              </label>
              <input
                id="crm-range-start"
                aria-label="Start date"
                type="date"
                className="h-10 rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm"
                value={customStart}
                max={customEnd}
                onChange={(event) => setCustomStart(event.target.value)}
              />
              <span aria-hidden className="text-slate-400">
                to
              </span>
              <label className="sr-only" htmlFor="crm-range-end">
                End date
              </label>
              <input
                id="crm-range-end"
                aria-label="End date"
                type="date"
                className="h-10 rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm"
                value={customEnd}
                min={customStart}
                max={dateKey(new Date())}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </div>
          )}
          <details className="relative">
            <summary className="flex h-10 cursor-pointer list-none items-center rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm font-medium">
              Widgets
            </summary>
            <div className="absolute right-0 z-20 mt-2 max-h-96 w-64 overflow-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
              <p className="mb-2 text-xs text-slate-500">Choose what appears on this dashboard.</p>
              {defaultWidgets.map((widgetId) => (
                <label
                  key={widgetId}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={visibleWidgets.includes(widgetId)}
                    onChange={() => toggleWidget(widgetId)}
                  />
                  {widgetLabels[widgetId]}
                </label>
              ))}
            </div>
          </details>
          <Link
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white"
            to={ROUTES.crmLeads}
          >
            <Plus className="size-4" /> Add lead
          </Link>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map(
          ({ title, value, detail, icon: Icon }) =>
            visibleWidgets.includes(`metric-${title.toLowerCase().replaceAll(" ", "-")}`) && (
              <Card key={title} className="rounded-xl border-[#e6e8ef] p-5">
                <CardContent className="flex items-start justify-between gap-4 p-0 text-foreground">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-500">{title}</p>
                    <p className="mt-2 truncate text-2xl font-semibold">{value}</p>
                    <p className="mt-1 text-xs text-slate-500">{detail}</p>
                  </div>
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f0ebfc] text-[#8060c4]">
                    <Icon className="size-5" aria-hidden />
                  </span>
                </CardContent>
              </Card>
            ),
        )}
      </div>
      {visibleWidgets.includes("team-performance") && (
        <Card className="mt-6 rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="p-0">
            <div className="mb-4">
              <h2 className="font-semibold">Team performance</h2>
              <p className="mt-1 text-sm text-slate-500">
                Assigned leads and open pipeline for teams you can access.
              </p>
            </div>
            {stats?.teams.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                  <thead className="border-b text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="py-3 pr-4">Team</th>
                      <th className="py-3 pr-4">Members</th>
                      <th className="py-3 pr-4">Leads created</th>
                      <th className="py-3 pr-4">Deals created</th>
                      <th className="py-3">Open pipeline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.teams.map((team) => (
                      <tr key={team.id}>
                        <th scope="row" className="py-3 pr-4 font-medium">
                          {team.name}
                        </th>
                        <td className="py-3 pr-4 tabular-nums">{team.member_count}</td>
                        <td className="py-3 pr-4 tabular-nums">{team.lead_count}</td>
                        <td className="py-3 pr-4 tabular-nums">{team.opportunity_count}</td>
                        <td className="py-3 tabular-nums">{currencyTotal(team.open_pipeline)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
                No team assignments are available for this organisation or reporting period.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      {canViewEmployeePerformance && visibleWidgets.includes("employee-performance") && (
        <Card className="mt-6 rounded-xl border-[#e6e8ef] p-5">
          <CardContent className="p-0">
            <div className="mb-4">
              <h2 className="font-semibold">Employee performance</h2>
              <p className="mt-1 text-sm text-slate-500">
                Sales activity and closed revenue for {rangeStart} through {rangeEnd}.
              </p>
            </div>
            {employees.data?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="py-3 pr-4">Employee</th>
                      <th className="py-3 pr-4">Leads</th>
                      <th className="py-3 pr-4">Converted</th>
                      <th className="py-3 pr-4">Deals created</th>
                      <th className="py-3 pr-4">Deals won</th>
                      <th className="py-3">Won revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employees.data.map((employee) => (
                      <tr key={employee.user_id}>
                        <th scope="row" className="py-3 pr-4 font-medium">
                          {employee.name}
                        </th>
                        <td className="py-3 pr-4 tabular-nums">{employee.leads_created}</td>
                        <td className="py-3 pr-4 tabular-nums">{employee.leads_converted}</td>
                        <td className="py-3 pr-4 tabular-nums">{employee.opportunities_created}</td>
                        <td className="py-3 pr-4 tabular-nums">{employee.opportunities_won}</td>
                        <td className="py-3">
                          {currencyTotal(
                            Object.entries(employee.won_revenue).map(([currency, amount]) => ({
                              currency,
                              amount: Number(amount),
                            })),
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
                No employee sales activity is available for this range.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <div className="mt-6 grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        {visibleWidgets.includes("pipeline-distribution") && (
          <Card className="rounded-xl border-[#e6e8ef] p-5">
            <CardContent className="p-0">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Pipeline distribution</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Opportunity count and value by stage
                  </p>
                </div>
                <Link className="text-sm font-medium text-violet-700" to={ROUTES.crmOpportunities}>
                  Open pipeline <ArrowRight className="inline size-4" />
                </Link>
              </div>
              {stages.length ? (
                <div className="space-y-4">
                  {stages.map((stage) => {
                    const stageStats =
                      stats?.opportunities.stages.filter(
                        (item) => item.pipeline === pipeline?.name && item.name === stage.name,
                      ) ?? [];
                    const count = stageStats.reduce((sum, item) => sum + Number(item.count), 0);
                    const amount = stageStats.map((item) => ({
                      currency: item.currency ?? "INR",
                      amount: Number(item.amount),
                    }));
                    const max = Math.max(
                      1,
                      ...(stats?.opportunities.stages
                        .filter((item) => item.pipeline === pipeline?.name)
                        .map((item) => Number(item.count)) ?? []),
                    );
                    return (
                      <div
                        key={stage.id}
                        className="grid grid-cols-[125px_1fr_auto] items-center gap-3 text-sm"
                      >
                        <span className="truncate text-slate-600">{stage.name}</span>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-[#9a80d2]"
                            style={{
                              width: `${Math.max(count ? 5 : 0, (count / max) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="text-xs text-slate-500">
                          {count} · {currencyTotal(amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No pipeline stages configured.</p>
              )}
            </CardContent>
          </Card>
        )}
        {visibleWidgets.includes("recent-leads") && (
          <Card className="rounded-xl border-[#e6e8ef] p-5">
            <CardContent className="p-0">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Recently added leads</h2>
                  <p className="mt-1 text-sm text-slate-500">Latest customer prospects</p>
                </div>
                <Link className="text-sm font-medium text-violet-700" to={ROUTES.crmLeads}>
                  All leads
                </Link>
              </div>
              {leadRows.length ? (
                <div className="divide-y divide-slate-100">
                  {leadRows.slice(0, 6).map((lead) => (
                    <div className="flex items-center justify-between gap-3 py-3" key={lead.id}>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {lead.first_name} {lead.last_name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {lead.company || lead.email || "No company"}
                        </p>
                      </div>
                      <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs text-violet-800">
                        {lead.status}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center">
                  <p className="text-sm text-slate-500">
                    No leads yet. Add a prospect to start your pipeline.
                  </p>
                  <Link
                    to={ROUTES.crmLeads}
                    className="mt-3 inline-flex items-center text-sm font-medium text-violet-700"
                  >
                    Create a lead <ArrowRight className="ml-2 size-4" />
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        )}
        {visibleWidgets.includes("recent-activity") && (
          <Card className="rounded-xl border-[#e6e8ef] p-5">
            <CardContent className="p-0">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Recent customer activity</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Latest logged interactions across accessible CRM records
                  </p>
                </div>
                <Link className="text-sm font-medium text-violet-700" to={ROUTES.crmCalendar}>
                  Calendar
                </Link>
              </div>
              {recentActivities.data?.length ? (
                <ol className="divide-y divide-slate-100">
                  {recentActivities.data.map((activity) => {
                    const lead = activity.crm_leads[0];
                    const contact = activity.crm_contacts[0];
                    const account = activity.crm_accounts[0];
                    const opportunity = activity.crm_opportunities[0];
                    const related = lead
                      ? `${lead.first_name} ${lead.last_name}`
                      : contact
                        ? `${contact.first_name} ${contact.last_name}`
                        : (account?.name ?? opportunity?.title);
                    const activityDate =
                      activity.starts_at ?? activity.due_at ?? activity.created_at;
                    return (
                      <li key={activity.id} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{activity.subject}</p>
                          <p className="mt-1 truncate text-xs text-slate-500">
                            <span className="capitalize">
                              {activity.activity_type.replaceAll("_", " ")}
                            </span>
                            {related ? ` · ${related}` : " · CRM activity"}
                          </p>
                        </div>
                        <time className="shrink-0 text-xs text-slate-500" dateTime={activityDate}>
                          {new Intl.DateTimeFormat("en-IN", {
                            month: "short",
                            day: "numeric",
                          }).format(new Date(activityDate))}
                        </time>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <div className="py-8 text-center">
                  <p className="text-sm text-slate-500">
                    No customer interactions have been logged yet.
                  </p>
                  <Link
                    to={ROUTES.crmCalendar}
                    className="mt-3 inline-flex items-center text-sm font-medium text-violet-700"
                  >
                    Record an activity <ArrowRight className="ml-2 size-4" />
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
