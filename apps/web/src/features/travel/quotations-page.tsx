import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CalendarCheck2, Eye, FileText, Plus, Printer, Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { ModalDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import {
  type TravelQuotation,
  useTravelEnquiries,
  useTravelQuotationFinancials,
  useTravelQuotations,
  useTravelSuppliers,
} from "@/features/travel/travel-queries";
import { formatInr, formatTravelDate, QuotationStatusBadge } from "@/features/travel/travel-ui";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

export default function QuotationsPage() {
  const { activeOrganisation, memberships } = useOrganisations();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const activeRole =
    memberships.find((item) => item.organisation_id === activeOrganisation?.id)?.role ?? "";
  const isOrgAdmin = activeRole === "owner" || activeRole === "admin";

  const {
    data: quotations,
    isLoading,
    error,
    refetch,
  } = useTravelQuotations(activeOrganisation?.id);
  const { data: enquiries } = useTravelEnquiries(activeOrganisation?.id);
  const { data: suppliers } = useTravelSuppliers(activeOrganisation?.id);
  const { data: financials } = useTravelQuotationFinancials(activeOrganisation?.id, isOrgAdmin);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "draft" | "sent" | "accepted" | "rejected" | "expired"
  >("all");
  const [previewQuote, setPreviewQuote] = useState<TravelQuotation | null>(null);
  const [convertQuote, setConvertQuote] = useState<TravelQuotation | null>(null);
  const [convertSupplierId, setConvertSupplierId] = useState("");
  const [convertEndDate, setConvertEndDate] = useState("");
  const [convertNotes, setConvertNotes] = useState("");
  const [converting, setConverting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const financialByQuoteId = useMemo(
    () => new Map((financials ?? []).map((item) => [item.quotation_id, item])),
    [financials],
  );

  const filtered = useMemo(
    () =>
      (quotations ?? []).filter((quote) => {
        const matchesStatus = statusFilter === "all" || quote.status === statusFilter;
        const matchesSearch =
          `${quote.quotation_number} ${quote.travel_enquiries.customer_name} ${quote.travel_enquiries.destination}`
            .toLowerCase()
            .includes(search.toLowerCase().trim());
        return matchesStatus && matchesSearch;
      }),
    [quotations, search, statusFilter],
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

  async function handleStatusTransition(
    quote: TravelQuotation,
    nextStatus: "sent" | "accepted" | "rejected",
  ) {
    if (!supabase || !activeOrganisation) return;
    setFeedback(null);
    setUpdatingId(quote.id);
    try {
      const { error: rpcError } = await supabase.rpc("update_travel_quotation_status", {
        target_organisation_id: activeOrganisation.id,
        target_quotation_id: quote.id,
        next_status: nextStatus,
      });
      if (rpcError) throw rpcError;
      await queryClient.invalidateQueries({
        queryKey: ["travel-quotations", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-quotation-financials", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-dashboard-summary", activeOrganisation.id],
      });
      setFeedback({
        kind: "success",
        text: `Quotation ${quote.quotation_number} marked ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update quotation status.",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  function openConvertModal(quote: TravelQuotation) {
    const linkedEnquiry = (enquiries ?? []).find((enq) => enq.id === quote.enquiry_id);
    setConvertQuote(quote);
    setConvertSupplierId("");
    setConvertEndDate(linkedEnquiry?.return_date ?? quote.travel_enquiries.departure_date);
    setConvertNotes("");
  }

  async function handleConvertToBooking(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !activeOrganisation || !convertQuote) return;
    setFeedback(null);
    setConverting(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("create_travel_booking", {
        target_organisation_id: activeOrganisation.id,
        target_enquiry_id: convertQuote.enquiry_id,
        target_quotation_id: convertQuote.id,
        end_date: convertEndDate || null,
        primary_supplier: convertSupplierId || null,
        booking_notes: convertNotes.trim(),
      });
      if (rpcError) throw rpcError;
      await queryClient.invalidateQueries({
        queryKey: ["travel-bookings", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-quotations", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-enquiries", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-customers", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-dashboard-summary", activeOrganisation.id],
      });
      const created = data as unknown as { booking_number?: string } | null;
      setConvertQuote(null);
      setFeedback({
        kind: "success",
        text: `Converted ${convertQuote.quotation_number} to booking ${created?.booking_number ?? ""}.`,
      });
      navigate(ROUTES.travelBookings);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not create booking from quotation.",
      });
    } finally {
      setConverting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium tracking-wide text-slate-500">ORBIT TRAVEL</p>
          <h1 className="text-[28px] font-semibold tracking-[-.8px]">Quotations</h1>
          <p className="mt-2 text-sm text-slate-600">
            Build transparent trip proposals from your enquiry pipeline and convert accepted quotes
            into bookings.
          </p>
        </div>
        <Link
          to={ROUTES.travelQuotationNew}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-[0_3px_6px_#7860db20] hover:bg-[#6650c1]"
        >
          <Plus className="size-4" aria-hidden /> New quotation
        </Link>
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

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
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "draft", "sent", "accepted", "rejected", "expired"] as const).map(
              (status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`min-h-9 rounded-lg px-2.5 text-xs font-medium capitalize ${
                    statusFilter === status
                      ? "bg-[#efebf8] text-[#6d54d4]"
                      : "text-slate-500 hover:bg-slate-50"
                  }`}
                >
                  {status}
                </button>
              ),
            )}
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
        </div>
        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  {[
                    "Quotation",
                    "Customer",
                    "Trip details",
                    "Total",
                    ...(isOrgAdmin ? ["Margin (Admin)"] : []),
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <th className="px-5 py-3.5 font-medium" key={heading}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((quote) => {
                  const adminFinancial = isOrgAdmin ? financialByQuoteId.get(quote.id) : undefined;
                  return (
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
                      {isOrgAdmin ? (
                        <td className="px-5 py-4 text-xs">
                          {adminFinancial ? (
                            <div>
                              <span className="font-medium text-emerald-700">
                                {formatInr(
                                  Number(adminFinancial.profit_amount),
                                  adminFinancial.currency,
                                )}
                              </span>
                              <span className="block text-slate-500">
                                Cost:{" "}
                                {formatInr(
                                  Number(adminFinancial.internal_cost),
                                  adminFinancial.currency,
                                )}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-5 py-4">
                        <QuotationStatusBadge status={quote.status} />
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewQuote(quote)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[#e4e6ee] px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="size-3.5" aria-hidden /> Preview
                          </button>
                          {quote.status === "draft" ? (
                            <button
                              type="button"
                              disabled={updatingId === quote.id}
                              onClick={() => handleStatusTransition(quote, "sent")}
                              className="min-h-8 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-800"
                            >
                              Mark sent
                            </button>
                          ) : null}
                          {quote.status === "draft" || quote.status === "sent" ? (
                            <button
                              type="button"
                              disabled={updatingId === quote.id}
                              onClick={() => handleStatusTransition(quote, "accepted")}
                              className="min-h-8 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800"
                            >
                              Accept
                            </button>
                          ) : null}
                          {quote.status === "draft" || quote.status === "sent" ? (
                            <button
                              type="button"
                              disabled={updatingId === quote.id}
                              onClick={() => handleStatusTransition(quote, "rejected")}
                              className="min-h-8 rounded-md border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-800"
                            >
                              Reject
                            </button>
                          ) : null}
                          {quote.status !== "rejected" && quote.status !== "expired" ? (
                            <button
                              type="button"
                              onClick={() => openConvertModal(quote)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-md bg-[#7860db] px-2.5 text-xs font-medium text-white hover:bg-[#6a52cf]"
                            >
                              <CalendarCheck2 className="size-3.5" aria-hidden /> Book
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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

      <ModalDialog
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        labelledBy="customer-quote-preview-title"
      >
        {previewQuote ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-[#eff0f5] pb-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Customer-ready proposal (internal costing excluded)
                </p>
                <h2
                  id="customer-quote-preview-title"
                  className="text-xl font-semibold text-slate-900"
                >
                  {previewQuote.quotation_number} · {previewQuote.travel_enquiries.destination}
                </h2>
                <p className="text-sm text-slate-500">
                  Prepared for {previewQuote.travel_enquiries.customer_name} · Departure{" "}
                  {formatTravelDate(previewQuote.travel_enquiries.departure_date)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#e4e6ee] px-3 text-xs font-medium text-slate-700"
                >
                  <Printer className="size-3.5" aria-hidden /> Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewQuote(null)}
                  className="min-h-9 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#fafbfe] text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Qty</th>
                    <th className="px-3 py-2 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {previewQuote.line_items.map((item, idx) => (
                    <tr key={`${item.description}-${idx}`} className="border-t border-[#eff0f5]">
                      <td className="px-3 py-2">{item.description}</td>
                      <td className="px-3 py-2">{item.quantity}</td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatInr(item.quantity * item.unit_price, previewQuote.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 border-t border-[#eff0f5] pt-3 text-sm">
              <p className="text-slate-600">
                Subtotal: {formatInr(Number(previewQuote.subtotal), previewQuote.currency)}
              </p>
              {Number(previewQuote.discount_amount) > 0 ? (
                <p className="text-slate-600">
                  Discount: -
                  {formatInr(Number(previewQuote.discount_amount), previewQuote.currency)}
                </p>
              ) : null}
              <p className="text-base font-semibold text-slate-900">
                Total: {formatInr(Number(previewQuote.total_amount), previewQuote.currency)}
              </p>
            </div>

            {previewQuote.itinerary_days.length ? (
              <div className="rounded-lg bg-[#fafbfe] p-3 text-xs text-slate-600">
                <p className="mb-1.5 font-semibold text-slate-800">Itinerary highlights</p>
                <ol className="list-decimal space-y-1 pl-4">
                  {previewQuote.itinerary_days.map((day, idx) => (
                    <li key={idx}>{day}</li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalDialog>

      <ModalDialog
        open={Boolean(convertQuote)}
        onClose={() => setConvertQuote(null)}
        labelledBy="convert-quote-booking-title"
      >
        {convertQuote ? (
          <form onSubmit={handleConvertToBooking} className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="convert-quote-booking-title"
                  className="text-xl font-semibold text-slate-900"
                >
                  Convert quotation to booking
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {convertQuote.quotation_number} · {convertQuote.travel_enquiries.customer_name} (
                  {formatInr(Number(convertQuote.total_amount), convertQuote.currency)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertQuote(null)}
                className="min-h-9 rounded-lg px-3 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-slate-700">Travel return date</span>
                <input
                  type="date"
                  value={convertEndDate}
                  onChange={(event) => setConvertEndDate(event.target.value)}
                  className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
                />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-slate-700">Primary supplier (optional)</span>
                <select
                  value={convertSupplierId}
                  onChange={(event) => setConvertSupplierId(event.target.value)}
                  className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
                >
                  <option value="">Assign later</option>
                  {(suppliers ?? [])
                    .filter((item) => item.status === "active")
                    .map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm sm:col-span-2">
                <span className="font-medium text-slate-700">Operational notes</span>
                <textarea
                  rows={2}
                  value={convertNotes}
                  onChange={(event) => setConvertNotes(event.target.value)}
                  className="rounded-lg border border-[#e4e6ee] p-3 outline-none focus:border-[#7860db]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConvertQuote(null)}
                className="min-h-11 rounded-lg border border-[#e4e6ee] px-4 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={converting}
                className="min-h-11 rounded-lg bg-[#7860db] px-5 text-sm font-medium text-white hover:bg-[#6a52cf] disabled:opacity-60"
              >
                {converting ? "Creating booking…" : "Confirm & create booking"}
              </button>
            </div>
          </form>
        ) : null}
      </ModalDialog>
    </div>
  );
}
