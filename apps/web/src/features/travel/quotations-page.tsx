import { useMemo, useState } from "react";
import { ArrowRight, FileText, Plus, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { useTravelQuotations } from "@/features/travel/travel-queries";
import { formatInr, formatTravelDate, QuotationStatusBadge } from "@/features/travel/travel-ui";
import { ROUTES } from "@orbit/shared";

export default function QuotationsPage() {
  const { activeOrganisation } = useOrganisations();
  const {
    data: quotations,
    isLoading,
    error,
    refetch,
  } = useTravelQuotations(activeOrganisation?.id);
  const [search, setSearch] = useState("");
  const filtered = useMemo(
    () =>
      (quotations ?? []).filter((quote) =>
        `${quote.quotation_number} ${quote.travel_enquiries.customer_name} ${quote.travel_enquiries.destination}`
          .toLowerCase()
          .includes(search.toLowerCase().trim()),
      ),
    [quotations, search],
  );

  if (isLoading) return <LoadingState label="Loading quotations" />;
  if (error)
    return (
      <ErrorState
        title="Quotations could not be loaded"
        message={error.message}
        onRetry={() => void refetch()}
      />
    );

  const draftCount = quotations?.filter((quote) => quote.status === "draft").length ?? 0;
  const sentCount = quotations?.filter((quote) => quote.status === "sent").length ?? 0;
  const acceptedValue =
    quotations
      ?.filter((quote) => quote.status === "accepted")
      .reduce((sum, quote) => sum + Number(quote.total_amount), 0) ?? 0;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-wide text-slate-500">ORBIT TRAVEL</p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">Quotations</h1>
          <p className="mt-2 text-sm text-slate-600">
            Build transparent trip proposals from your enquiry pipeline.
          </p>
        </div>
        <Link
          to={ROUTES.travelQuotationNew}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-[0_3px_6px_#7860db20] hover:bg-[#6650c1]"
        >
          <Plus className="size-4" aria-hidden /> New quotation
        </Link>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          { title: "Drafts", value: String(draftCount) },
          { title: "Sent", value: String(sentCount) },
          { title: "Accepted value", value: formatInr(acceptedValue) },
        ].map(({ title, value }) => (
          <Card key={title} className="rounded-xl border-[#e6e8ef] p-5">
            <CardContent className="p-0 text-foreground">
              <p className="text-sm text-slate-500">{title}</p>
              <p className="mt-2 truncate text-2xl font-semibold">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <section
        className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white"
        aria-labelledby="quotation-list-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#eff0f5] px-5 py-5 sm:px-6">
          <div>
            <h2 id="quotation-list-heading" className="font-semibold">
              All quotations
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {filtered.length} {filtered.length === 1 ? "quotation" : "quotations"}
            </p>
          </div>
          <label className="relative w-full sm:w-64">
            <span className="sr-only">Search quotations</span>
            <Search
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              className="h-10 w-full rounded-lg border border-[#e3e5ec] bg-white pl-9 pr-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
              placeholder="Search quotations"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  {["Quotation", "Customer", "Trip details", "Total", "Status"].map((heading) => (
                    <th className="px-5 py-3.5 font-medium" key={heading}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((quote) => (
                  <tr key={quote.id} className="border-t border-[#eff0f5] hover:bg-[#fcfbff]">
                    <td className="px-5 py-4 font-medium text-slate-800">
                      {quote.quotation_number}
                    </td>
                    <td className="px-5 py-4">{quote.travel_enquiries.customer_name}</td>
                    <td className="px-5 py-4">
                      <p>{quote.travel_enquiries.destination}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatTravelDate(quote.travel_enquiries.departure_date)}
                      </p>
                    </td>
                    <td className="px-5 py-4 font-medium">
                      {formatInr(Number(quote.total_amount), quote.currency)}
                    </td>
                    <td className="px-5 py-4">
                      <QuotationStatusBadge status={quote.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : quotations?.length ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No quotations match your search.
          </p>
        ) : (
          <div className="p-10 text-center">
            <FileText className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
            <p className="font-medium">No quotations yet</p>
            <p className="mt-2 text-sm text-slate-500">
              Create a quotation from an enquiry. Your cost rows and totals will be saved to this
              workspace.
            </p>
            <Link
              to={ROUTES.travelQuotationNew}
              className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-violet-700"
            >
              Create quotation <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
