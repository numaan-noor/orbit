import { useMemo, useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarCheck2,
  CalendarDays,
  Check,
  CreditCard,
  FileText,
  Plane,
  Plus,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import {
  useTravelDashboardSummary,
  useTravelEnquiries,
  useTravelQuotations,
} from "@/features/travel/travel-queries";
import { EnquiryStatusBadge, EnquiryTable, formatInr } from "@/features/travel/travel-ui";
import { ROUTES } from "@orbit/shared";

const statusOrder = ["new", "quoted", "in_progress", "confirmed"] as const;
const statusLabels = ["New", "Quoted", "In progress", "Confirmed"];
const barColors = ["bg-[#a38bdb]", "bg-[#c5afe6]", "bg-[#d9caef]", "bg-[#e4daf3]"];
const emptyEnquiries: NonNullable<ReturnType<typeof useTravelEnquiries>["data"]> = [];
const emptyQuotations: NonNullable<ReturnType<typeof useTravelQuotations>["data"]> = [];

export default function TravelHome() {
  const { activeOrganisation } = useOrganisations();
  const { user } = useAuth();
  const [period, setPeriod] = useState<"month" | "year">("month");
  const enquiriesQuery = useTravelEnquiries(activeOrganisation?.id);
  const quotationsQuery = useTravelQuotations(activeOrganisation?.id);
  const summaryQuery = useTravelDashboardSummary(activeOrganisation?.id, period);

  const enquiries = enquiriesQuery.data ?? emptyEnquiries;
  const quotations = quotationsQuery.data ?? emptyQuotations;
  const summary = summaryQuery.data;
  const filteredEnquiries = useMemo(
    () =>
      enquiries.filter((enquiry) => {
        const createdAt = new Date(enquiry.created_at);
        const now = new Date();
        return period === "year"
          ? createdAt.getFullYear() === now.getFullYear()
          : createdAt.getFullYear() === now.getFullYear() &&
              createdAt.getMonth() === now.getMonth();
      }),
    [enquiries, period],
  );
  const filteredQuotes = useMemo(
    () =>
      quotations.filter((quotation) => {
        const createdAt = new Date(quotation.created_at);
        const now = new Date();
        return period === "year"
          ? createdAt.getFullYear() === now.getFullYear()
          : createdAt.getFullYear() === now.getFullYear() &&
              createdAt.getMonth() === now.getMonth();
      }),
    [quotations, period],
  );
  const statusCounts = statusOrder.map((status) =>
    summary?.enquiry_status_breakdown
      ? Number(summary.enquiry_status_breakdown[status] ?? 0)
      : filteredEnquiries.filter((e) => e.status === status).length,
  );
  const maxStatusCount = Math.max(1, ...statusCounts);
  const newCount =
    summary?.enquiries_new_total ?? enquiries.filter((e) => e.status === "new").length;
  const sentQuotes = filteredQuotes.filter((q) => q.status === "sent");
  const acceptedQuotes = filteredQuotes.filter((q) => q.status === "accepted");
  const confirmedCount =
    summary?.enquiries_confirmed_total ?? enquiries.filter((e) => e.status === "confirmed").length;
  const totalEnquiriesCount = summary?.enquiries_total ?? enquiries.length;
  const periodEnquiriesCount = summary?.enquiries_in_period ?? filteredEnquiries.length;
  const sentQuotesCount = summary?.quotations_sent_in_period ?? sentQuotes.length;
  const acceptedQuotesCount = summary?.quotations_accepted_count ?? acceptedQuotes.length;
  const acceptedQuotesValue =
    summary?.quotations_accepted_value ??
    acceptedQuotes.reduce((sum, quote) => sum + Number(quote.total_amount), 0);
  const periodLabel =
    period === "month"
      ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date())
      : String(new Date().getFullYear());
  const displayName =
    typeof user?.user_metadata.full_name === "string"
      ? user.user_metadata.full_name.split(" ")[0]
      : user?.email?.split("@")[0];

  if (enquiriesQuery.isLoading || quotationsQuery.isLoading)
    return <LoadingState label="Loading your Travel dashboard" />;
  const queryError = enquiriesQuery.error ?? quotationsQuery.error;
  if (queryError)
    return (
      <ErrorState
        title="Travel data could not be loaded"
        message={queryError.message}
        onRetry={() => {
          void enquiriesQuery.refetch();
          void quotationsQuery.refetch();
          void summaryQuery.refetch();
        }}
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
            Good to see you{displayName ? `, ${displayName}` : ""}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Here’s what’s happening with your travel business today.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-[#e3e5ec] bg-white px-3 text-sm text-slate-700">
            <CalendarDays className="size-4 text-slate-500" aria-hidden />
            <span className="sr-only">Dashboard reporting period</span>
            <select
              aria-label="Dashboard reporting period"
              value={period}
              onChange={(event) => setPeriod(event.target.value as "month" | "year")}
              className="bg-transparent outline-none"
            >
              <option value="month">This month</option>
              <option value="year">This year</option>
            </select>
          </label>
          <Link
            to={`${ROUTES.travelEnquiries}?create=1`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-[0_3px_6px_#7860db20] hover:bg-[#6650c1]"
          >
            <Plus className="size-4" aria-hidden /> New enquiry
          </Link>
        </div>
      </div>

      <section
        className="relative mb-6 flex min-h-[164px] items-center justify-between overflow-hidden rounded-xl border border-[#dfd7f1] bg-[#efebf8] p-6 lg:px-7"
        aria-label="Travel workspace introduction"
      >
        <div className="relative z-10 max-w-[72%]">
          <p className="mb-2 text-xs font-semibold tracking-[.12em] text-[#7254aa]">
            LESS ADMIN. MORE ADVENTURE.
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-[#302348]">
            Great journeys start with a little clarity.
          </h2>
          <p className="mt-2 text-sm text-[#655577]">
            Your enquiries, quotations, and next big opportunity. All in one orbit.
          </p>
          <Link
            to={ROUTES.travelQuotationNew}
            className="mt-4 inline-flex min-h-8 items-center gap-2 text-sm font-semibold text-[#6d48aa]"
          >
            Create a quotation <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <div
          className="absolute -right-7 top-[-45px] size-64 rounded-full border border-[#dcd1ef] md:right-8"
          aria-hidden
        >
          <div className="absolute inset-7 rounded-full border border-[#d7c9ee]" />
          <div className="absolute inset-14 rounded-full border border-[#d7c9ee]" />
          <span className="absolute right-10 top-[4.75rem] flex size-20 -rotate-12 items-center justify-center rounded-2xl border border-white bg-[#dfd4f0] shadow-lg shadow-violet-900/5">
            <Plane className="size-10 text-[#8665b9]" />
          </span>
          <span className="absolute bottom-12 left-8 size-4 rounded-full border-4 border-[#efebf8] bg-[#a98acb]" />
        </div>
      </section>

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Total enquiries",
            value: String(periodEnquiriesCount),
            icon: Users,
            sub: `${newCount} new across your pipeline`,
            tone: "bg-[#f0ebfc] text-[#8060c4]",
          },
          {
            label: "Quotations sent",
            value: String(sentQuotesCount),
            icon: FileText,
            sub: "Awaiting a response",
            tone: "bg-[#eaf1fd] text-[#4774ba]",
          },
          {
            label: "Accepted quote value",
            value: formatInr(Number(acceptedQuotesValue)),
            icon: ArrowRight,
            sub: `${acceptedQuotesCount} accepted quotations`,
            tone: "bg-[#eaf7f0] text-[#378564]",
          },
          {
            label: "Enquiry confirmation",
            value: `${totalEnquiriesCount ? Math.round((confirmedCount / totalEnquiriesCount) * 100) : 0}%`,
            icon: Check,
            sub: `${confirmedCount} of ${totalEnquiriesCount} enquiries confirmed`,
            tone: "bg-[#fdf2e6] text-[#a16e36]",
          },
        ].map(({ label, value, icon: Icon, sub, tone }) => (
          <Card key={label} className="rounded-xl border-[#e6e8ef] p-5">
            <CardContent className="p-0 text-foreground">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-600">{label}</span>
                <span className={`flex size-9 items-center justify-center rounded-lg ${tone}`}>
                  <Icon className="size-[18px]" aria-hidden />
                </span>
              </div>
              <p className="mt-3 truncate text-[27px] font-semibold tracking-[-1px]">{value}</p>
              <p className="mt-2 text-xs text-slate-500">{sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Link
          to={ROUTES.travelBookings}
          className="rounded-xl border border-[#e6e8ef] bg-white p-5 transition-colors hover:border-[#d3c6ee]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-slate-600">Active bookings</span>
            <CalendarCheck2 className="size-4 text-[#7860db]" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {summary?.bookings_active ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {formatInr(Number(summary?.bookings_value_in_period ?? 0))} booked this period
          </p>
        </Link>
        <Link
          to={ROUTES.travelBookings}
          className="rounded-xl border border-[#e6e8ef] bg-white p-5 transition-colors hover:border-[#d3c6ee]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-slate-600">Payments collected</span>
            <CreditCard className="size-4 text-emerald-700" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-semibold text-emerald-700">
            {formatInr(Number(summary?.payments_collected_in_period ?? 0))}
          </p>
          <p className="mt-1 text-xs text-slate-500">Recorded receipts in {periodLabel}</p>
        </Link>
        <Link
          to={ROUTES.travelSuppliers}
          className="rounded-xl border border-[#e6e8ef] bg-white p-5 transition-colors hover:border-[#d3c6ee]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-slate-600">Active suppliers</span>
            <Building2 className="size-4 text-[#7860db]" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {summary?.active_suppliers ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">Approved hotels, airlines & DMCs</p>
        </Link>
        <Link
          to={ROUTES.travelCustomers}
          className="rounded-xl border border-[#e6e8ef] bg-white p-5 transition-colors hover:border-[#d3c6ee]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-slate-600">Travel customers</span>
            <Users className="size-4 text-[#7860db]" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {summary?.total_customers ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary?.admin_financials
              ? `Admin margin est. ${formatInr(Number(summary.admin_financials.quotation_projected_profit))}`
              : "Traveller profiles in workspace"}
          </p>
        </Link>
      </div>

      <div className="mb-6 grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[1fr_310px]">
        <section className="min-w-0 rounded-xl border border-[#e6e8ef] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eff0f5] px-6 py-5">
            <div>
              <h2 className="font-semibold">Enquiry overview</h2>
              <p className="mt-1 text-sm text-slate-500">
                A clear picture of your pipeline · {periodLabel}
              </p>
            </div>
            <span className="text-xs text-slate-500">{periodLabel}</span>
          </div>
          <div className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-5 text-xs text-slate-500">
              {statusLabels.map((label, index) => (
                <span key={label} className="flex items-center gap-2">
                  <span className={`size-2 rounded-sm ${barColors[index]}`} />
                  {label}
                </span>
              ))}
            </div>
            {filteredEnquiries.length ? (
              <>
                <div
                  className="flex h-[164px] items-end justify-around gap-4 border-b border-slate-200 px-3"
                  role="img"
                  aria-label={statusLabels
                    .map((label, index) => `${statusCounts[index]} ${label.toLowerCase()}`)
                    .join(", ")}
                >
                  {statusLabels.map((label, index) => (
                    <div
                      key={label}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                    >
                      <span className="text-xs font-medium text-slate-500">
                        {statusCounts[index]}
                      </span>
                      <div
                        className={`w-full max-w-18 rounded-t-md ${barColors[index]}`}
                        style={{
                          height: `${Math.max(5, (statusCounts[index] / maxStatusCount) * 110)}px`,
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex justify-around gap-2 px-3 text-xs text-slate-500">
                  {statusLabels.map((label) => (
                    <span className="flex-1 text-center" key={label}>
                      {label}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex h-[164px] flex-col items-center justify-center text-center">
                <Users className="mb-3 size-7 text-violet-700" aria-hidden />
                <p className="text-sm font-medium">No enquiries in this period</p>
                <Link
                  to={`${ROUTES.travelEnquiries}?create=1`}
                  className="mt-2 text-sm font-semibold text-violet-700"
                >
                  Add your first request
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#e6e8ef] bg-white">
          <div className="border-b border-[#eff0f5] px-6 py-5">
            <h2 className="font-semibold">Needs your attention</h2>
            <p className="mt-1 text-sm text-slate-500">New traveller requests</p>
          </div>
          <div className="p-5">
            {enquiries.filter((e) => e.status === "new").slice(0, 4).length ? (
              enquiries
                .filter((e) => e.status === "new")
                .slice(0, 4)
                .map((enquiry) => (
                  <div
                    key={enquiry.id}
                    className="flex items-center gap-3 border-b border-slate-100 py-3 last:border-0"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-50 text-xs font-semibold text-violet-800">
                      {enquiry.customer_name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => part[0])
                        .join("")
                        .toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{enquiry.customer_name}</p>
                      <p className="truncate text-xs text-slate-500">{enquiry.destination}</p>
                    </div>
                    <EnquiryStatusBadge status={enquiry.status} />
                  </div>
                ))
            ) : (
              <div className="flex min-h-32 flex-col items-center justify-center text-center">
                <Check className="mb-3 size-6 text-emerald-600" aria-hidden />
                <p className="text-sm font-medium">Nothing needs your attention</p>
                <p className="mt-1 text-xs text-slate-500">New enquiries will appear here.</p>
              </div>
            )}
            <Link
              to={ROUTES.travelEnquiries}
              className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-violet-700"
            >
              View enquiries <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eff0f5] px-6 py-5">
          <div>
            <h2 className="font-semibold">Recent enquiries</h2>
            <p className="mt-1 text-sm text-slate-500">Your latest traveller requests</p>
          </div>
          <Link
            to={ROUTES.travelEnquiries}
            className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-violet-700"
          >
            View all <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        {enquiries.length ? (
          <EnquiryTable enquiries={enquiries.slice(0, 5)} compact />
        ) : (
          <div className="p-10 text-center">
            <Users className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
            <p className="font-medium">Your recent enquiries will appear here</p>
            <p className="mt-2 text-sm text-slate-500">
              Create an enquiry to start filling your Travel workspace with real data.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
