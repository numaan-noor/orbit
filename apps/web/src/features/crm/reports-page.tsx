import { useMemo, useState } from "react";
import { ChartNoAxesCombined, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import {
  useCrmDashboardSummary,
  useCrmCustomerRetention,
  useCrmCampaignMetrics,
  useCrmEmployeePerformance,
  useCrmMembershipRole,
  useCrmOperationalMetrics,
  useCrmSalesTrends,
} from "@/features/crm/crm-queries";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { supabase } from "@/lib/supabase";

const dateKey = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
const initialRange = () => {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 29);
  return { start: dateKey(start), end: dateKey(end) };
};
const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;

export default function ReportsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const { user } = useAuth();
  const orgId = activeOrganisation?.id;
  const role = useCrmMembershipRole(orgId, user?.id);
  const [range, setRange] = useState(initialRange);
  const [trendInterval, setTrendInterval] = useState<"month" | "quarter">("month");
  const [errorText, setErrorText] = useState("");
  const summary = useCrmDashboardSummary(orgId, range.start, range.end);
  const isOrgAdmin = memberships.some(
    (member) => member.organisation_id === orgId && ["owner", "admin"].includes(member.role),
  );
  const canView =
    isOrgAdmin ||
    [
      "crm_admin",
      "sales_manager",
      "sales_representative",
      "marketing_manager",
      "read_only",
    ].includes(role.data ?? "");
  const canExport =
    isOrgAdmin ||
    ["crm_admin", "sales_manager", "sales_representative", "marketing_manager"].includes(
      role.data ?? "",
    );
  const trends = useCrmSalesTrends(orgId, range.start, range.end, trendInterval, canView);
  const retention = useCrmCustomerRetention(orgId, range.start, range.end, canView);
  const operations = useCrmOperationalMetrics(orgId, range.start, range.end, canView);
  const employeePerformance = useCrmEmployeePerformance(orgId, range.start, range.end, canView);
  const canViewCampaigns =
    isOrgAdmin || ["crm_admin", "marketing_manager"].includes(role.data ?? "");
  const campaigns = useCrmCampaignMetrics(orgId, canViewCampaigns);
  const stageRows = summary.data?.opportunities.stages ?? [];
  const sourceRows = summary.data?.leads.sources ?? [];
  const maxSource = Math.max(1, ...sourceRows.map((row) => row.count));
  const maxStage = Math.max(1, ...stageRows.map((row) => row.amount));
  const rows = useMemo(() => {
    const report = summary.data;
    if (!report) return [] as [string, string | number, string | number][];
    return [
      ["Leads created", report.leads.total, "count"],
      ["New leads", report.leads.new, "count"],
      ["Qualified leads", report.leads.qualified, "count"],
      ["Converted leads", report.leads.converted, "count"],
      ["Lead conversion rate", report.leads.conversion_rate, "%"],
      ["Opportunities created", report.opportunities.total, "count"],
      ["Opportunities won", report.opportunities.won, "count"],
      ["Opportunities lost", report.opportunities.lost, "count"],
      ["Activities due today", report.activities.due_today, "count"],
      ["Overdue activities", report.activities.overdue, "count"],
      ["Upcoming meetings", report.activities.upcoming_meetings, "count"],
      ["Customers with orders", retention.data?.customers_in_range ?? 0, "customers"],
      ["Returning customers", retention.data?.returning_customers ?? 0, "customers"],
      ["New customers", retention.data?.new_customers ?? 0, "customers"],
      ["Customer retention rate", retention.data?.retention_rate ?? 0, "%"],
      ["Sales orders", retention.data?.order_count ?? 0, "orders"],
      ...(retention.data?.order_value_by_currency.map(
        (item) =>
          [`Sales order value (${item.currency})`, item.amount, "amount"] as [
            string,
            number,
            string,
          ],
      ) ?? []),
      ["Activities logged", operations.data?.activities.total ?? 0, "activities"],
      ["Tasks created", operations.data?.tasks.total ?? 0, "tasks"],
      ["Tasks completed", operations.data?.tasks.completed ?? 0, "tasks"],
      ["Task completion rate", operations.data?.tasks.completion_rate ?? 0, "%"],
      ["Overdue open tasks", operations.data?.tasks.overdue_open ?? 0, "tasks"],
      ["Support tickets created", operations.data?.tickets.total ?? 0, "tickets"],
      ...(operations.data?.deal_aging.map(
        (item) =>
          [
            `Open deals aged ${item.bucket} (${item.currency})`,
            item.opportunity_count,
            "deals",
          ] as [string, number, string],
      ) ?? []),
      [
        "Average sales cycle (days)",
        trends.data?.average_sales_cycle_days ?? "No closed deals",
        "days",
      ],
      ...(trends.data?.revenue_trends.map(
        (item) =>
          [`Won revenue ${item.period} (${item.currency})`, item.revenue, "amount"] as [
            string,
            number,
            string,
          ],
      ) ?? []),
      ...report.opportunities.pipeline.map(
        (item) =>
          [`Open pipeline (${item.currency})`, item.amount, "amount"] as [string, number, string],
      ),
      ...report.opportunities.pipeline.map(
        (item) =>
          [`Weighted forecast (${item.currency})`, item.weighted, "amount"] as [
            string,
            number,
            string,
          ],
      ),
      ...report.opportunities.won_revenue.map(
        (item) =>
          [`Won revenue (${item.currency})`, item.amount, "amount"] as [string, number, string],
      ),
      ...report.teams.flatMap((team) => [
        [`${team.name} team members`, team.member_count, "people"] as [string, number, string],
        [`${team.name} leads created`, team.lead_count, "count"] as [string, number, string],
        [`${team.name} opportunities created`, team.opportunity_count, "count"] as [
          string,
          number,
          string,
        ],
        ...team.open_pipeline.map(
          (item) =>
            [`${team.name} open pipeline (${item.currency})`, item.amount, "amount"] as [
              string,
              number,
              string,
            ],
        ),
      ]),
      ...(employeePerformance.data?.flatMap((employee) => [
        [`${employee.name} leads created`, employee.leads_created, "leads"] as [
          string,
          number,
          string,
        ],
        [`${employee.name} leads converted`, employee.leads_converted, "leads"] as [
          string,
          number,
          string,
        ],
        [
          `${employee.name} opportunities created`,
          employee.opportunities_created,
          "opportunities",
        ] as [string, number, string],
        [`${employee.name} opportunities won`, employee.opportunities_won, "opportunities"] as [
          string,
          number,
          string,
        ],
        ...Object.entries(employee.won_revenue).map(
          ([currency, amount]) =>
            [`${employee.name} won revenue (${currency})`, Number(amount), "amount"] as [
              string,
              number,
              string,
            ],
        ),
      ]) ?? []),
    ] as [string, string | number, string | number][];
  }, [summary.data, trends.data, retention.data, operations.data, employeePerformance.data]);
  function updateRange(key: "start" | "end", value: string) {
    setRange((previous) => ({ ...previous, [key]: value }));
  }
  function exportCsv() {
    if (!canExport || !summary.data || !supabase) return;
    if (new Date(`${range.end}T00:00:00`) < new Date(`${range.start}T00:00:00`)) {
      setErrorText("The end date must be on or after the start date.");
      return;
    }
    const csv = [
      ["ORBIT CRM report", activeOrganisation?.name ?? "", `${range.start} to ${range.end}`],
      ["Metric", "Value", "Unit"],
      ...rows,
      ["Lead source", "Leads", ""],
      ...sourceRows.map((source) => [source.source || "Unspecified", source.count, "count"]),
      ["Pipeline stage", "Pipeline", "Currency"],
      ...stageRows.map((stage) => [stage.name, stage.amount, stage.currency ?? ""]),
      ["Won revenue trend", "Period", "Currency", "Revenue", "Deals won"],
      ...(trends.data?.revenue_trends.map((item) => [
        "",
        item.period,
        item.currency,
        item.revenue,
        item.deals_won,
      ]) ?? []),
      ["Customer retention", "Customers", "Returning", "New", "Rate", "Orders"],
      retention.data
        ? [
            "Linked customers",
            retention.data.customers_in_range,
            retention.data.returning_customers,
            retention.data.new_customers,
            `${retention.data.retention_rate}%`,
            retention.data.order_count,
          ]
        : ["Linked customers", 0, 0, 0, "0%", 0],
      ["Sales order value", "Currency", "Amount"],
      ...(retention.data?.order_value_by_currency.map((item) => ["", item.currency, item.amount]) ??
        []),
      ["Activity type", "Count"],
      ...(operations.data?.activities.by_type.map((item) => [item.type, item.count]) ?? []),
      ["Task completion", "Tasks", "Completed", "Completion rate", "Overdue open"],
      operations.data
        ? [
            "Tasks",
            operations.data.tasks.total,
            operations.data.tasks.completed,
            `${operations.data.tasks.completion_rate}%`,
            operations.data.tasks.overdue_open,
          ]
        : ["Tasks", 0, 0, "0%", 0],
      ["Ticket status", "Count"],
      ...(operations.data?.tickets.by_status.map((item) => [item.status, item.count]) ?? []),
      ["Ticket category", "Count"],
      ...(operations.data?.tickets.by_category.map((item) => [item.category, item.count]) ?? []),
      ["Open deal aging", "Age", "Currency", "Deals", "Pipeline value", "Weighted value"],
      ...(operations.data?.deal_aging.map((item) => [
        "",
        item.bucket,
        item.currency,
        item.opportunity_count,
        item.amount,
        item.weighted_amount,
      ]) ?? []),
      [
        "Campaign lifetime performance",
        "Leads",
        "Converted",
        "Opportunities",
        "Revenue",
        "Currency",
        "ROI %",
      ],
      ...(campaigns.data?.map((item) => [
        item.name,
        item.leads_generated,
        item.leads_converted,
        item.opportunities_generated,
        item.revenue_generated,
        item.currency,
        item.roi_percent ?? "Not available",
      ]) ?? []),
      [
        "Employee performance",
        "Employee",
        "Leads",
        "Converted",
        "Opportunities created",
        "Won",
        "Won revenue",
        "Currency",
      ],
      ...(employeePerformance.data?.flatMap((employee) => {
        const currencyValues = Object.entries(employee.won_revenue);
        return currencyValues.length
          ? currencyValues.map(([currency, amount]) => [
              "",
              employee.name,
              employee.leads_created,
              employee.leads_converted,
              employee.opportunities_created,
              employee.opportunities_won,
              amount,
              currency,
            ])
          : [
              [
                "",
                employee.name,
                employee.leads_created,
                employee.leads_converted,
                employee.opportunities_created,
                employee.opportunities_won,
                0,
                "",
              ],
            ];
      }) ?? []),
    ]
      .map((line) => line.map(csvCell).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `orbit-crm-report-${range.start}-${range.end}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setErrorText("");
  }
  const formatByCurrency = (amount: number, currency: string | null) =>
    currency
      ? new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency,
          maximumFractionDigits: 0,
        }).format(amount)
      : String(amount);
  if (!supabase)
    return (
      <ErrorState
        title="Supabase is not configured"
        message="Configure the public Supabase URL and anon key to load CRM reports."
      />
    );
  if (
    summary.isLoading ||
    role.isLoading ||
    (canView && (trends.isLoading || retention.isLoading || operations.isLoading)) ||
    (canView && employeePerformance.isLoading) ||
    (canViewCampaigns && campaigns.isLoading)
  )
    return <LoadingState label="Loading CRM reports" />;
  if (!canView)
    return (
      <ErrorState
        title="Reports access required"
        message="Your CRM role does not include permission to view reports. Ask an organisation administrator to update your CRM role."
      />
    );
  if (
    summary.error ||
    trends.error ||
    retention.error ||
    operations.error ||
    employeePerformance.error ||
    campaigns.error
  )
    return (
      <ErrorState
        title="Reports could not be loaded"
        message={
          (
            summary.error ??
            trends.error ??
            retention.error ??
            operations.error ??
            employeePerformance.error ??
            campaigns.error
          )?.message ?? "Try again."
        }
        onRetry={() => {
          void summary.refetch();
          void trends.refetch();
          void retention.refetch();
          void operations.refetch();
          void employeePerformance.refetch();
          if (canViewCampaigns) void campaigns.refetch();
        }}
      />
    );
  const report = summary.data;
  if (!report)
    return (
      <ErrorState
        title="Reports are unavailable"
        message="No report data was returned for this date range."
      />
    );
  const cards = [
    {
      label: "Leads created",
      value: String(report.leads.total),
      detail: `${report.leads.new} new · ${report.leads.qualified} qualified`,
    },
    {
      label: "Lead conversion",
      value: `${report.leads.conversion_rate}%`,
      detail: `${report.leads.converted} converted in range`,
    },
    {
      label: "Won deals",
      value: String(report.opportunities.won),
      detail: `${report.opportunities.lost} lost in range`,
    },
    {
      label: "Activities",
      value: String(report.activities.due_today),
      detail: `${report.activities.overdue} overdue · ${report.activities.upcoming_meetings} meetings upcoming`,
    },
    {
      label: "Customer retention",
      value: `${retention.data?.retention_rate ?? 0}%`,
      detail: `${retention.data?.returning_customers ?? 0} returning of ${retention.data?.customers_in_range ?? 0} linked customers`,
    },
    {
      label: "Average sales cycle",
      value:
        trends.data?.average_sales_cycle_days == null
          ? "—"
          : `${trends.data.average_sales_cycle_days} days`,
      detail:
        trends.data?.average_sales_cycle_days == null
          ? "No closed deals in range"
          : "Creation to first won stage",
    },
    {
      label: "Task completion",
      value: `${operations.data?.tasks.completion_rate ?? 0}%`,
      detail: `${operations.data?.tasks.completed ?? 0} of ${operations.data?.tasks.total ?? 0} tasks completed in range`,
    },
    {
      label: "Support tickets",
      value: String(operations.data?.tickets.total ?? 0),
      detail: `${operations.data?.tickets.average_first_response_minutes ?? "—"} min average first response`,
    },
  ];
  return (
    <main className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-violet-700">
            ORBIT CRM
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
            Reports & analytics
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-500">
            Live sales, lead and activity summaries from{" "}
            {activeOrganisation?.name ?? "your organisation"}. Results respect your CRM record
            access.
          </p>
        </div>
        <div className="flex gap-2">
          {canExport && (
            <Button variant="outline" onClick={exportCsv}>
              <Download className="mr-2 size-4" />
              Export CSV
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              void Promise.all([
                summary.refetch(),
                trends.refetch(),
                retention.refetch(),
                operations.refetch(),
                employeePerformance.refetch(),
                ...(canViewCampaigns ? [campaigns.refetch()] : []),
              ]);
            }}
          >
            <RefreshCw className="mr-2 size-4" />
            Refresh
          </Button>
        </div>
      </header>
      <section className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Start date
          <input
            aria-label="Report start date"
            type="date"
            value={range.start}
            max={range.end}
            onChange={(event) => updateRange("start", event.target.value)}
            className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          End date
          <input
            aria-label="Report end date"
            type="date"
            value={range.end}
            min={range.start}
            onChange={(event) => updateRange("end", event.target.value)}
            className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-900"
          />
        </label>
        <p className="pb-2 text-xs text-slate-500">
          Choose up to 367 days. Opportunity pipeline shows current open value; wins and losses
          follow the selected dates.
        </p>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Revenue trend interval
          <select
            aria-label="Revenue trend interval"
            value={trendInterval}
            onChange={(event) => setTrendInterval(event.target.value as "month" | "quarter")}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
          >
            <option value="month">Monthly</option>
            <option value="quarter">Quarterly</option>
          </select>
        </label>
      </section>
      {errorText && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errorText}
        </p>
      )}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-6">
        {cards.map((card) => (
          <article key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{card.label}</p>
            <p className="mt-3 text-3xl font-semibold text-slate-900">{card.value}</p>
            <p className="mt-2 text-xs text-slate-500">{card.detail}</p>
          </article>
        ))}
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b p-5">
          <h2 className="font-semibold">Salesperson performance</h2>
          <p className="mt-1 text-xs text-slate-500">
            Leads, conversions, and won revenue for {range.start} through {range.end}. Your role
            determines whose records are included.
          </p>
        </div>
        {employeePerformance.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Leads</th>
                  <th className="px-5 py-3">Converted</th>
                  <th className="px-5 py-3">Opportunities</th>
                  <th className="px-5 py-3">Won</th>
                  <th className="px-5 py-3">Won revenue by currency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employeePerformance.data.map((employee) => (
                  <tr key={employee.user_id}>
                    <th scope="row" className="px-5 py-3 font-medium">
                      {employee.name}
                    </th>
                    <td className="px-5 py-3">{employee.leads_created}</td>
                    <td className="px-5 py-3">{employee.leads_converted}</td>
                    <td className="px-5 py-3">{employee.opportunities_created}</td>
                    <td className="px-5 py-3">{employee.opportunities_won}</td>
                    <td className="px-5 py-3">
                      {Object.entries(employee.won_revenue).length
                        ? Object.entries(employee.won_revenue)
                            .map(([currency, amount]) => formatByCurrency(Number(amount), currency))
                            .join(" · ")
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-5 text-sm text-slate-500">
            No employee sales activity is available for this date range.
          </p>
        )}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-5">
          <h2 className="font-semibold">Customer retention</h2>
          <p className="mt-1 text-xs text-slate-500">
            Customers with a non-cancelled sales order in this period. Accounts are grouped as
            customers before contacts; unlinked orders are excluded.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          {[
            { label: "Customers", value: retention.data?.customers_in_range ?? 0 },
            { label: "Returning", value: retention.data?.returning_customers ?? 0 },
            { label: "New", value: retention.data?.new_customers ?? 0 },
            { label: "Orders", value: retention.data?.order_count ?? 0 },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">{item.label}</p>
              <p className="mt-2 text-xl font-semibold">{item.value}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between rounded-xl bg-violet-50 p-4">
          <span className="text-sm font-medium text-violet-900">Returning customer rate</span>
          <span className="text-2xl font-semibold text-violet-900">
            {retention.data?.retention_rate ?? 0}%
          </span>
        </div>
        {!!retention.data?.order_value_by_currency.length && (
          <div className="mt-4 flex flex-wrap gap-2">
            {retention.data.order_value_by_currency.map((item) => (
              <span
                key={item.currency}
                className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
              >
                {item.currency} orders {formatByCurrency(item.amount, item.currency)}
              </span>
            ))}
          </div>
        )}
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Activities and task completion</h2>
          <p className="mt-1 text-xs text-slate-500">
            Activity records created during the selected period, limited by your record access.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ["Activities logged", operations.data?.activities.total ?? 0],
              ["Tasks", operations.data?.tasks.total ?? 0],
              ["Completed", operations.data?.tasks.completed ?? 0],
              ["Overdue open", operations.data?.tasks.overdue_open ?? 0],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-lg font-semibold">{value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 space-y-2">
            {operations.data?.activities.by_type.map((item) => (
              <div key={item.type} className="flex justify-between text-sm">
                <span className="capitalize text-slate-600">{item.type.replaceAll("_", " ")}</span>
                <span className="font-medium tabular-nums">{item.count}</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Average completion time: {operations.data?.tasks.average_completion_hours ?? "—"} hours
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Support cases</h2>
          <p className="mt-1 text-xs text-slate-500">
            Tickets opened during the selected period, limited by your case access.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ["Tickets", operations.data?.tickets.total ?? 0],
              [
                "Average first response",
                `${operations.data?.tickets.average_first_response_minutes ?? "—"} min`,
              ],
              [
                "Average resolution",
                `${operations.data?.tickets.average_resolution_hours ?? "—"} hours`,
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-lg font-semibold">{value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {[
              operations.data?.tickets.by_status ?? [],
              operations.data?.tickets.by_category ?? [],
            ].map((items, index) => (
              <div key={index}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {index === 0 ? "By status" : "By category"}
                </h3>
                {items.map((item) => {
                  const label = "status" in item ? item.status : item.category;
                  return (
                    <div key={label} className="flex justify-between py-1 text-sm">
                      <span>{String(label).replaceAll("_", " ")}</span>
                      <span>{item.count}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Open deal aging</h2>
        <p className="mt-1 text-xs text-slate-500">
          Current open opportunities grouped by days since creation. Values respect your opportunity
          access and stay separate by currency.
        </p>
        {operations.data?.deal_aging.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-3 pr-4">Deal age</th>
                  <th className="py-3 pr-4">Currency</th>
                  <th className="py-3 pr-4">Open deals</th>
                  <th className="py-3 pr-4">Pipeline value</th>
                  <th className="py-3">Weighted value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {operations.data.deal_aging.map((item) => (
                  <tr key={`${item.bucket}-${item.currency}`}>
                    <th scope="row" className="py-3 pr-4 font-medium">
                      {item.bucket}
                    </th>
                    <td className="py-3 pr-4">{item.currency}</td>
                    <td className="py-3 pr-4">{item.opportunity_count}</td>
                    <td className="py-3 pr-4">{formatByCurrency(item.amount, item.currency)}</td>
                    <td className="py-3">
                      {formatByCurrency(item.weighted_amount, item.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
            No open opportunities are available in your reporting scope.
          </p>
        )}
      </section>
      {canViewCampaigns && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Campaign performance</h2>
          <p className="mt-1 text-xs text-slate-500">
            Lifecycle totals from lead attribution, converted opportunities and recorded campaign
            spend. These figures are not filtered by the selected report dates.
          </p>
          {campaigns.data?.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="py-3 pr-3">Campaign</th>
                    <th className="py-3 pr-3">Leads</th>
                    <th className="py-3 pr-3">Converted</th>
                    <th className="py-3 pr-3">Opportunities</th>
                    <th className="py-3 pr-3">Spend</th>
                    <th className="py-3 pr-3">Revenue</th>
                    <th className="py-3">ROI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.data.map((item) => (
                    <tr key={item.id}>
                      <th className="py-3 pr-3 font-medium">{item.name}</th>
                      <td className="py-3 pr-3">{item.leads_generated}</td>
                      <td className="py-3 pr-3">{item.leads_converted}</td>
                      <td className="py-3 pr-3">{item.opportunities_generated}</td>
                      <td className="py-3 pr-3">
                        {formatByCurrency(item.actual_spend, item.currency)}
                      </td>
                      <td className="py-3 pr-3">
                        {formatByCurrency(item.revenue_generated, item.currency)}
                      </td>
                      <td className="py-3">
                        {item.roi_percent == null ? "—" : `${item.roi_percent.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              No campaigns have been created for this organisation.
            </p>
          )}
        </section>
      )}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-5">
          <h2 className="font-semibold">Won revenue trend</h2>
          <p className="mt-1 text-xs text-slate-500">
            First-time wins by {trendInterval}, grouped by currency.
          </p>
        </div>
        {trends.data?.revenue_trends.length ? (
          <div className="space-y-5">
            {[...new Set(trends.data.revenue_trends.map((item) => item.currency))].map(
              (currency) => {
                const points = trends.data!.revenue_trends.filter(
                  (item) => item.currency === currency,
                );
                const maxRevenue = Math.max(1, ...points.map((item) => item.revenue));
                return (
                  <div key={currency}>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {currency}
                    </h3>
                    <div className="space-y-2">
                      {points.map((point) => (
                        <div
                          key={`${currency}-${point.period}`}
                          className="grid grid-cols-[100px_1fr_auto] items-center gap-3 text-sm"
                        >
                          <span className="text-slate-600">{point.period}</span>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-violet-500"
                              style={{
                                width: `${Math.max(2, (point.revenue / maxRevenue) * 100)}%`,
                              }}
                            />
                          </div>
                          <span className="whitespace-nowrap text-xs tabular-nums text-slate-600">
                            {formatByCurrency(point.revenue, currency)} · {point.deals_won} deals
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              },
            )}
          </div>
        ) : (
          <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">
            No won deals were recorded in this date range.
          </p>
        )}
      </section>
      <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-5 flex items-center gap-2">
            <ChartNoAxesCombined className="size-5 text-violet-600" />
            <div>
              <h2 className="font-semibold">Lead acquisition sources</h2>
              <p className="text-xs text-slate-500">Leads created within the selected period</p>
            </div>
          </div>
          {sourceRows.length ? (
            <div className="space-y-4">
              {sourceRows.map((source) => (
                <div key={source.source}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{source.source || "Unspecified"}</span>
                    <span className="font-medium tabular-nums">{source.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-violet-500"
                      style={{ width: `${Math.max(2, (source.count / maxSource) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">
              No leads were created in this date range.
            </p>
          )}
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-5">
            <h2 className="font-semibold">Open pipeline by stage</h2>
            <p className="text-xs text-slate-500">
              Current deal amounts, grouped by pipeline and currency
            </p>
          </div>
          {stageRows.length ? (
            <div className="space-y-4">
              {stageRows.map((stage) => (
                <div key={`${stage.pipeline}-${stage.name}-${stage.currency}`}>
                  <div className="mb-1 flex justify-between gap-3 text-sm">
                    <span className="truncate">
                      {stage.pipeline} · {stage.name}{" "}
                      <span className="text-xs text-slate-400">({stage.count})</span>
                    </span>
                    <span className="whitespace-nowrap font-medium tabular-nums">
                      {formatByCurrency(stage.amount, stage.currency)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-indigo-500"
                      style={{
                        width: `${stage.amount ? Math.max(2, (stage.amount / maxStage) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">
              No pipeline stages are configured.
            </p>
          )}
        </article>
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b p-5">
          <h2 className="font-semibold">Report totals</h2>
          <p className="mt-1 text-xs text-slate-500">
            Date range: {range.start} to {range.end}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Metric</th>
                <th className="px-5 py-3">Value</th>
                <th className="px-5 py-3">Unit</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(([metric, value, unit]) => (
                <tr key={metric}>
                  <td className="px-5 py-3 font-medium">{metric}</td>
                  <td className="px-5 py-3 tabular-nums">{value}</td>
                  <td className="px-5 py-3 text-slate-500">{unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-slate-400">
        Reports are calculated from persisted CRM records. Revenue amounts stay grouped by currency
        and are not combined across currencies.
      </p>
    </main>
  );
}
