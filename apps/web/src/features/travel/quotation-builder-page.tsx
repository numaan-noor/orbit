import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, FileText, Plus, Printer, Trash2 } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/page-state";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { useTravelEnquiries } from "@/features/travel/travel-queries";
import { formatInr, formatTravelDate } from "@/features/travel/travel-ui";
import { supabase } from "@/lib/supabase";
import { ROUTES } from "@orbit/shared";

type QuoteItem = { description: string; quantity: number; unit_cost: number; unit_price: number };
const emptyItem = (): QuoteItem => ({ description: "", quantity: 1, unit_cost: 0, unit_price: 0 });
const inputClass =
  "h-11 w-full rounded-lg border border-[#e1e4ec] bg-white px-3 text-sm text-slate-800 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

export default function QuotationBuilderPage() {
  const { activeOrganisation } = useOrganisations();
  const { data: enquiries, isLoading, error, refetch } = useTravelEnquiries(activeOrganisation?.id);
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [enquiryId, setEnquiryId] = useState(searchParams.get("enquiry") ?? "");
  const [items, setItems] = useState<QuoteItem[]>([emptyItem()]);
  const [days, setDays] = useState<string[]>([]);
  const [discount, setDiscount] = useState(0);
  const [validUntil, setValidUntil] = useState("");
  const [inclusions, setInclusions] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [terms, setTerms] = useState("");
  const [preview, setPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = searchParams.get("enquiry");
    if (fromUrl) setEnquiryId(fromUrl);
  }, [searchParams]);

  const enquiry = enquiries?.find((entry) => entry.id === enquiryId);
  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
    [items],
  );
  const internalCost = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity * item.unit_cost, 0),
    [items],
  );
  const total = Math.max(0, subtotal - discount);
  const profit = total - internalCost;

  function updateItem(index: number, patch: Partial<QuoteItem>) {
    setItems((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    );
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    if (!supabase || !activeOrganisation || !enquiry) {
      setSubmitError("Choose an enquiry from your workspace before saving.");
      return;
    }
    const lineItems = items.map((item) => ({
      description: item.description.trim(),
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
      unit_price: Number(item.unit_price),
    }));
    if (lineItems.some((item) => !item.description || item.quantity <= 0)) {
      setSubmitError("Every pricing row needs a description and a quantity greater than zero.");
      return;
    }
    if (discount < 0 || discount > subtotal) {
      setSubmitError("Discount must be between zero and the subtotal.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: rpcError } = await supabase.rpc("create_travel_quotation", {
        target_enquiry_id: enquiry.id,
        quotation_items: lineItems,
        quotation_days: days.map((day) => day.trim()).filter(Boolean),
        discount,
        valid_through: validUntil || null,
        quotation_inclusions: inclusions.trim(),
        quotation_exclusions: exclusions.trim(),
        quotation_terms: terms.trim(),
      });
      if (rpcError) throw rpcError;
      await queryClient.invalidateQueries({
        queryKey: ["travel-quotations", activeOrganisation.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-enquiries", activeOrganisation.id],
      });
      navigate(ROUTES.travelQuotations, { replace: true });
    } catch (cause) {
      setSubmitError(
        cause instanceof Error ? cause.message : "Unable to save the quotation draft.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (isLoading) return <LoadingState label="Loading enquiries" />;
  if (error)
    return (
      <ErrorState
        title="Enquiries could not be loaded"
        message={error.message}
        onRetry={() => void refetch()}
      />
    );

  if (!enquiries?.length) {
    return (
      <div className="mx-auto max-w-3xl">
        <Link
          to={ROUTES.travelQuotations}
          className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm text-slate-500"
        >
          <ArrowLeft className="size-4" aria-hidden /> All quotations
        </Link>
        <Card className="rounded-xl border-dashed border-[#d8d5e5] p-10 text-center">
          <CardContent className="p-0 text-muted-foreground">
            <FileText className="mx-auto mb-4 size-8 text-violet-700" aria-hidden />
            <p className="font-medium text-foreground">Add an enquiry first</p>
            <p className="mt-2 text-sm">A quotation belongs to an enquiry in your organisation.</p>
            <Link
              to={`${ROUTES.travelEnquiries}?create=1`}
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-violet-700"
            >
              Create an enquiry <ArrowRight className="ml-2 size-4" aria-hidden />
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (preview && enquiry) {
    return (
      <div className="mx-auto max-w-5xl">
        <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setPreview(false)}
            className="inline-flex min-h-10 items-center gap-2 text-sm text-slate-600"
          >
            <ArrowLeft className="size-4" aria-hidden /> Back to editor
          </button>
          <Button type="button" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden /> Print / save PDF
          </Button>
        </div>
        <article className="print-document rounded-xl border border-slate-200 bg-white p-6 sm:p-12">
          <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-8">
            <div>
              <div className="flex items-center gap-2.5 text-ink">
                <span className="grid size-8 place-items-center rounded-full border-2 border-current">
                  <span className="size-4 rounded-full border border-current" />
                </span>
                <span className="text-xl font-semibold tracking-[.15em]">ORBIT</span>
              </div>
              <h2 className="mt-5 text-xl font-semibold">{activeOrganisation?.name}</h2>
            </div>
            <div className="text-sm text-slate-600">
              <p className="font-semibold text-slate-900">TRAVEL QUOTATION · DRAFT</p>
              <p className="mt-2">A quotation number will be assigned when saved.</p>
              <p className="mt-2">Prepared for {enquiry.customer_name}</p>
            </div>
          </div>
          <h2 className="mt-8 text-2xl font-semibold">{enquiry.destination}</h2>
          <p className="mt-2 text-sm text-slate-600">
            {formatTravelDate(enquiry.departure_date)} – {formatTravelDate(enquiry.return_date)} ·{" "}
            {enquiry.traveller_count} travellers · {days.length} itinerary days
          </p>
          {days.length > 0 && (
            <>
              <h3 className="mb-4 mt-8 font-semibold">Your itinerary</h3>
              {days.filter(Boolean).map((day, index) => (
                <div
                  key={`${day}-${index}`}
                  className="mb-3 flex gap-4 border-b border-slate-100 pb-3 text-sm"
                >
                  <span className="font-medium text-violet-700">Day {index + 1}</span>
                  <span>{day}</span>
                </div>
              ))}
            </>
          )}
          <h3 className="mb-4 mt-8 font-semibold">Trip investment</h3>
          {items
            .filter((item) => item.description.trim())
            .map((item, index) => (
              <div
                className="flex justify-between gap-4 py-2 text-sm"
                key={`${item.description}-${index}`}
              >
                <span>
                  {item.description} · {item.quantity}
                </span>
                <span>{formatInr(item.quantity * item.unit_price)}</span>
              </div>
            ))}
          <div className="flex justify-between border-t border-slate-100 py-3 text-sm">
            <span>Subtotal</span>
            <span>{formatInr(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between py-2 text-sm">
              <span>Discount</span>
              <span>−{formatInr(discount)}</span>
            </div>
          )}
          <div className="mt-3 flex justify-between rounded-lg bg-violet-50 p-5 font-semibold">
            <span>Total quotation</span>
            <span className="text-violet-800">{formatInr(total)}</span>
          </div>
          {validUntil && (
            <p className="mt-5 text-sm text-slate-600">
              Valid through {formatTravelDate(validUntil)}.
            </p>
          )}
          {inclusions && (
            <>
              <h3 className="mb-2 mt-8 font-semibold">Inclusions</h3>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{inclusions}</p>
            </>
          )}
          {exclusions && (
            <>
              <h3 className="mb-2 mt-6 font-semibold">Exclusions</h3>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{exclusions}</p>
            </>
          )}
          {terms && (
            <>
              <h3 className="mb-2 mt-6 font-semibold">Terms and conditions</h3>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{terms}</p>
            </>
          )}
          <p className="mt-6 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900 print:bg-white print:p-0">
            Tax is not configured for this organisation. Applicable tax treatment must be reviewed
            before sending. This is a draft quotation, not a booking confirmation.
          </p>
        </article>
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto max-w-6xl">
      <Link
        to={ROUTES.travelQuotations}
        className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm text-slate-500"
      >
        <ArrowLeft className="size-4" aria-hidden /> All quotations
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight">
              {enquiry?.destination ?? "New quotation"}
            </h1>
            <span className="rounded-md bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800">
              Draft
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            {enquiry
              ? `For ${enquiry.customer_name} · Build a journey worth taking.`
              : "Choose an enquiry and add trip details."}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setSubmitError(null);
            setPreview(true);
          }}
          disabled={!enquiry}
        >
          Preview quotation
        </Button>
      </div>

      <form
        className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]"
        onSubmit={saveDraft}
      >
        <div className="space-y-6">
          <section className="rounded-xl border border-[#e6e8ef] bg-white">
            <div className="border-b border-[#eff0f5] px-6 py-5">
              <h2 className="font-semibold">Customer & trip details</h2>
              <p className="mt-1 text-sm text-slate-500">The essentials for a perfect itinerary.</p>
            </div>
            <div className="grid gap-5 p-6 sm:grid-cols-2">
              <label className="space-y-2 text-sm font-medium text-slate-700 sm:col-span-2">
                Customer enquiry
                <select
                  required
                  className={inputClass}
                  value={enquiryId}
                  onChange={(event) => setEnquiryId(event.target.value)}
                >
                  <option value="">Select an enquiry</option>
                  {enquiries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.customer_name} · {entry.destination}
                    </option>
                  ))}
                </select>
              </label>
              {enquiry && (
                <>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">CUSTOMER</p>
                    <p className="mt-1 font-medium">{enquiry.customer_name}</p>
                    <p className="mt-1 text-xs text-slate-500">{enquiry.customer_email}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">TRAVEL DETAILS</p>
                    <p className="mt-1 font-medium">
                      {formatTravelDate(enquiry.departure_date)} –{" "}
                      {formatTravelDate(enquiry.return_date)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {enquiry.traveller_count} travellers
                    </p>
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-[#e6e8ef] bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-[#eff0f5] px-6 py-5">
              <div>
                <h2 className="font-semibold">Day-by-day itinerary</h2>
                <p className="mt-1 text-sm text-slate-500">Add the outline for this journey.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDays((current) => [...current, ""])}
              >
                <Plus className="size-4" aria-hidden /> Add day
              </Button>
            </div>
            <div className="space-y-3 p-6">
              {days.length ? (
                days.map((day, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <span className="w-12 shrink-0 text-xs font-medium text-violet-700">
                      DAY {index + 1}
                    </span>
                    <input
                      aria-label={`Day ${index + 1} itinerary`}
                      maxLength={180}
                      className={inputClass}
                      value={day}
                      onChange={(event) =>
                        setDays((current) =>
                          current.map((value, itemIndex) =>
                            itemIndex === index ? event.target.value : value,
                          ),
                        )
                      }
                      placeholder="Describe this day’s plans"
                    />
                    <button
                      type="button"
                      aria-label={`Remove day ${index + 1}`}
                      className="flex size-10 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() =>
                        setDays((current) => current.filter((_, itemIndex) => itemIndex !== index))
                      }
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">No itinerary days added yet.</p>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-[#e6e8ef] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eff0f5] px-6 py-5">
              <div>
                <h2 className="font-semibold">Pricing</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Track your internal cost and customer price separately.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setItems((current) => [...current, emptyItem()])}
              >
                <Plus className="size-4" aria-hidden /> Add item
              </Button>
            </div>
            <div className="overflow-x-auto p-5">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th className="pb-3 font-medium">Description</th>
                    <th className="w-20 pb-3 font-medium">Qty</th>
                    <th className="w-32 pb-3 font-medium">Unit cost · internal</th>
                    <th className="w-32 pb-3 font-medium">Selling rate</th>
                    <th className="pb-3 text-right font-medium">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={index}>
                      <td className="py-1.5 pr-2">
                        <input
                          aria-label={`Item ${index + 1} description`}
                          required
                          maxLength={180}
                          className={inputClass}
                          value={item.description}
                          onChange={(event) =>
                            updateItem(index, { description: event.target.value })
                          }
                          placeholder="e.g. Hotel accommodation"
                        />
                      </td>
                      <td className="pr-2">
                        <input
                          aria-label={`Item ${index + 1} quantity`}
                          required
                          type="number"
                          min="0.01"
                          max="9999"
                          step="0.01"
                          className={inputClass}
                          value={item.quantity}
                          onChange={(event) =>
                            updateItem(index, { quantity: Number(event.target.value) })
                          }
                        />
                      </td>
                      <td className="pr-2">
                        <input
                          aria-label={`Item ${index + 1} unit cost`}
                          required
                          type="number"
                          min="0"
                          max="100000000"
                          step="0.01"
                          className={inputClass}
                          value={item.unit_cost}
                          onChange={(event) =>
                            updateItem(index, { unit_cost: Number(event.target.value) })
                          }
                        />
                      </td>
                      <td className="pr-2">
                        <input
                          aria-label={`Item ${index + 1} selling rate`}
                          required
                          type="number"
                          min="0"
                          max="100000000"
                          step="0.01"
                          className={inputClass}
                          value={item.unit_price}
                          onChange={(event) =>
                            updateItem(index, { unit_price: Number(event.target.value) })
                          }
                        />
                      </td>
                      <td className="whitespace-nowrap pl-2 text-right font-medium">
                        {formatInr(item.quantity * item.unit_price)}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((current) =>
                              current.filter((_, itemIndex) => itemIndex !== index),
                            )
                          }
                          aria-label={`Remove item ${index + 1}`}
                          className="flex size-10 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-[#e6e8ef] bg-white">
            <div className="border-b border-[#eff0f5] px-6 py-5">
              <h2 className="font-semibold">Inclusions & terms</h2>
              <p className="mt-1 text-sm text-slate-500">
                These notes appear in the customer-facing preview.
              </p>
            </div>
            <div className="grid gap-5 p-6">
              <label className="space-y-2 text-sm font-medium text-slate-700">
                Inclusions
                <textarea
                  className={`${inputClass} min-h-24 py-3`}
                  maxLength={5000}
                  value={inclusions}
                  onChange={(event) => setInclusions(event.target.value)}
                />
              </label>
              <label className="space-y-2 text-sm font-medium text-slate-700">
                Exclusions
                <textarea
                  className={`${inputClass} min-h-24 py-3`}
                  maxLength={5000}
                  value={exclusions}
                  onChange={(event) => setExclusions(event.target.value)}
                />
              </label>
              <label className="space-y-2 text-sm font-medium text-slate-700">
                Terms and conditions
                <textarea
                  className={`${inputClass} min-h-24 py-3`}
                  maxLength={5000}
                  value={terms}
                  onChange={(event) => setTerms(event.target.value)}
                />
              </label>
              <label className="space-y-2 text-sm font-medium text-slate-700">
                Quotation valid through <span className="font-normal text-slate-400">Optional</span>
                <input
                  className={inputClass}
                  type="date"
                  min={today}
                  value={validUntil}
                  onChange={(event) => setValidUntil(event.target.value)}
                />
              </label>
            </div>
          </section>
          {submitError && (
            <p role="alert" className="text-sm text-destructive">
              {submitError}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={submitting || !enquiry}>
              {submitting ? "Saving draft…" : "Save draft"}
            </Button>
          </div>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-6">
          <section className="rounded-xl border border-[#e6e8ef] bg-white">
            <div className="border-b border-[#eff0f5] px-6 py-5">
              <h2 className="font-semibold">Quotation summary</h2>
            </div>
            <div className="space-y-5 p-6 text-sm">
              <div>
                <p className="text-xs text-slate-500">PREPARED FOR</p>
                <p className="mt-2 font-semibold">
                  {enquiry?.customer_name ?? "Select an enquiry"}
                </p>
                <p className="mt-1 text-slate-500">
                  {enquiry
                    ? `${enquiry.traveller_count} travellers · ${days.filter(Boolean).length} itinerary days`
                    : "Customer details come from the selected enquiry."}
                </p>
              </div>
              <div className="space-y-4 border-t border-slate-100 pt-5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Selling subtotal</span>
                  <span>{formatInr(subtotal)}</span>
                </div>
                <label className="block space-y-2 text-sm font-medium text-slate-700">
                  Discount (INR)
                  <input
                    type="number"
                    min="0"
                    max={subtotal}
                    step="0.01"
                    value={discount}
                    onChange={(event) =>
                      setDiscount(Math.min(subtotal, Math.max(0, Number(event.target.value))))
                    }
                    className={inputClass}
                  />
                </label>
                <div className="flex justify-between">
                  <span className="text-slate-500">Internal cost</span>
                  <span>{formatInr(internalCost)}</span>
                </div>
              </div>
              <div className="space-y-2 border-t border-slate-200 pt-5">
                <div className="flex justify-between text-lg font-semibold">
                  <span>Total</span>
                  <span className="text-violet-700">{formatInr(total)}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Estimated margin</span>
                  <span>{formatInr(profit)}</span>
                </div>
              </div>
              <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                Tax is not configured for this organisation. Review applicable tax treatment before
                sending.
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={!enquiry}
                onClick={() => {
                  setSubmitError(null);
                  setPreview(true);
                }}
              >
                Preview quotation <ArrowRight className="size-4" aria-hidden />
              </Button>
            </div>
          </section>
          <p className="px-2 text-xs leading-5 text-slate-500">
            Drafts are saved to this organisation’s database. Internal costing stays private to
            workspace members and is omitted from the customer preview.
          </p>
        </aside>
      </form>
    </div>
  );
}
