import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck2, Plus, Search } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { useOrganisations } from "@/features/organisations/organisation-context";
import { ErrorState, LoadingState } from "@/components/page-state";
import { ModalDialog } from "@/components/ui/dialog";
import {
  BookingStatusBadge,
  formatInr,
  formatSupplierType,
  formatTravelDate,
  PaymentStatusBadge,
} from "@/features/travel/travel-ui";
import {
  type TravelBooking,
  type TravelBookingStatus,
  type TravelPaymentMethod,
  type TravelPaymentStatus,
  useTravelBookingAuditHistory,
  useTravelBookingPayments,
  useTravelBookings,
  useTravelBookingSuppliers,
  useTravelCustomers,
  useTravelEnquiries,
  useTravelQuotations,
  useTravelSuppliers,
} from "@/features/travel/travel-queries";
import { supabase } from "@/lib/supabase";

const NEXT_BOOKING_STATUSES: Record<TravelBookingStatus, TravelBookingStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["in_progress", "completed", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const PAYMENT_METHODS: { value: TravelPaymentMethod; label: string }[] = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "upi", label: "UPI" },
  { value: "cash", label: "Cash" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

type CreateBookingFormState = {
  enquiry_id: string;
  quotation_id: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  destination: string;
  travel_start_date: string;
  travel_end_date: string;
  traveller_count: string;
  currency: string;
  total_amount: string;
  primary_supplier_id: string;
  notes: string;
};

const EMPTY_BOOKING_FORM: CreateBookingFormState = {
  enquiry_id: "",
  quotation_id: "",
  customer_id: "",
  customer_name: "",
  customer_email: "",
  customer_phone: "",
  destination: "",
  travel_start_date: "",
  travel_end_date: "",
  traveller_count: "2",
  currency: "INR",
  total_amount: "0",
  primary_supplier_id: "",
  notes: "",
};

/** Operational booking management: booking creation, enforced lifecycle transitions, suppliers & payment ledger. */
export function TravelBookingsPage() {
  const { user } = useAuth();
  const { activeOrganisation: currentOrg } = useOrganisations();
  const queryClient = useQueryClient();

  const { data: bookings, isLoading, error, refetch } = useTravelBookings(currentOrg?.id);
  const { data: enquiries } = useTravelEnquiries(currentOrg?.id);
  const { data: quotations } = useTravelQuotations(currentOrg?.id);
  const { data: customers } = useTravelCustomers(currentOrg?.id);
  const { data: suppliers } = useTravelSuppliers(currentOrg?.id);

  const [statusFilter, setStatusFilter] = useState<"all" | TravelBookingStatus>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateBookingFormState>(EMPTY_BOOKING_FORM);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [cancelReason, setCancelReason] = useState("");
  const [transitioning, setTransitioning] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  );

  const [paymentForm, setPaymentForm] = useState({
    amount: "",
    payment_method: "bank_transfer" as TravelPaymentMethod,
    status: "recorded" as "recorded" | "pending",
    reference: "",
    paid_at: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [savingPayment, setSavingPayment] = useState(false);

  const [allocationForm, setAllocationForm] = useState({
    supplier_id: "",
    service_description: "",
    confirmation_reference: "",
    status: "requested" as "requested" | "confirmed" | "cancelled",
  });
  const [savingAllocation, setSavingAllocation] = useState(false);

  const filteredBookings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (bookings ?? []).filter((booking) => {
      const matchesStatus = statusFilter === "all" || booking.status === statusFilter;
      const matchesQuery =
        !q ||
        booking.booking_number.toLowerCase().includes(q) ||
        booking.customer_name.toLowerCase().includes(q) ||
        booking.customer_email.toLowerCase().includes(q) ||
        booking.destination.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [bookings, query, statusFilter]);

  const selectedBooking: TravelBooking | null = useMemo(() => {
    if (!filteredBookings.length) return null;
    if (selectedId) {
      const found = filteredBookings.find((item) => item.id === selectedId);
      if (found) return found;
    }
    return filteredBookings[0] ?? null;
  }, [filteredBookings, selectedId]);

  const activeSuppliers = useMemo(
    () => (suppliers ?? []).filter((supplier) => supplier.status === "active"),
    [suppliers],
  );

  const { data: payments, isLoading: paymentsLoading } = useTravelBookingPayments(
    currentOrg?.id,
    selectedBooking?.id,
  );
  const { data: allocatedSuppliers, isLoading: allocationsLoading } = useTravelBookingSuppliers(
    currentOrg?.id,
    selectedBooking?.id,
  );
  const { data: auditHistory } = useTravelBookingAuditHistory(currentOrg?.id, selectedBooking?.id);

  if (isLoading) return <LoadingState label="Loading travel bookings" />;
  if (error) {
    return (
      <ErrorState
        title="Could not load travel bookings"
        message={error.message}
        onRetry={() => refetch()}
      />
    );
  }

  function applyQuotationPreset(quotationId: string) {
    const quote = (quotations ?? []).find((item) => item.id === quotationId);
    if (!quote) {
      setCreateForm((prev) => ({ ...prev, quotation_id: quotationId }));
      return;
    }
    const linkedEnquiry = (enquiries ?? []).find((enq) => enq.id === quote.enquiry_id);
    setCreateForm((prev) => ({
      ...prev,
      quotation_id: quote.id,
      enquiry_id: quote.enquiry_id,
      customer_name: linkedEnquiry?.customer_name ?? quote.travel_enquiries.customer_name,
      customer_email: linkedEnquiry?.customer_email ?? prev.customer_email,
      customer_phone: linkedEnquiry?.customer_phone ?? prev.customer_phone,
      destination: linkedEnquiry?.destination ?? quote.travel_enquiries.destination,
      travel_start_date: linkedEnquiry?.departure_date ?? quote.travel_enquiries.departure_date,
      travel_end_date: linkedEnquiry?.return_date ?? prev.travel_end_date,
      traveller_count: String(linkedEnquiry?.traveller_count ?? prev.traveller_count),
      currency: quote.currency,
      total_amount: String(quote.total_amount),
    }));
  }

  function applyEnquiryPreset(enquiryId: string) {
    const enq = (enquiries ?? []).find((item) => item.id === enquiryId);
    if (!enq) {
      setCreateForm((prev) => ({ ...prev, enquiry_id: enquiryId }));
      return;
    }
    setCreateForm((prev) => ({
      ...prev,
      enquiry_id: enq.id,
      customer_name: enq.customer_name,
      customer_email: enq.customer_email,
      customer_phone: enq.customer_phone ?? "",
      destination: enq.destination,
      travel_start_date: enq.departure_date,
      travel_end_date: enq.return_date,
      traveller_count: String(enq.traveller_count),
      currency: enq.currency,
    }));
  }

  function applyCustomerPreset(customerId: string) {
    const cust = (customers ?? []).find((item) => item.id === customerId);
    if (!cust) {
      setCreateForm((prev) => ({ ...prev, customer_id: customerId }));
      return;
    }
    setCreateForm((prev) => ({
      ...prev,
      customer_id: cust.id,
      customer_name: cust.full_name,
      customer_email: cust.email,
      customer_phone: cust.phone ?? "",
    }));
  }

  async function invalidateBookingCaches(bookingId?: string) {
    if (!currentOrg) return;
    await queryClient.invalidateQueries({ queryKey: ["travel-bookings", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-quotations", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-enquiries", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-customers", currentOrg.id] });
    await queryClient.invalidateQueries({ queryKey: ["travel-dashboard-summary", currentOrg.id] });
    if (bookingId) {
      await queryClient.invalidateQueries({
        queryKey: ["travel-booking-payments", currentOrg.id, bookingId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-booking-suppliers", currentOrg.id, bookingId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["travel-booking-audit", currentOrg.id, bookingId],
      });
    }
  }

  async function handleCreateBooking(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !currentOrg) return;
    setCreateError(null);

    if (
      !createForm.customer_id &&
      (!createForm.customer_name.trim() || !createForm.customer_email.trim())
    ) {
      setCreateError("Select an existing customer or enter a customer name and email.");
      return;
    }
    if (
      !createForm.destination.trim() ||
      !createForm.travel_start_date ||
      !createForm.travel_end_date
    ) {
      setCreateError("Destination and travel start/end dates are required.");
      return;
    }
    if (createForm.travel_end_date < createForm.travel_start_date) {
      setCreateError("Travel end date cannot be earlier than start date.");
      return;
    }
    const totalAmount = Number(createForm.total_amount);
    if (!Number.isFinite(totalAmount) || totalAmount < 0) {
      setCreateError("Total amount must be zero or greater.");
      return;
    }

    setCreating(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("create_travel_booking", {
        target_organisation_id: currentOrg.id,
        target_enquiry_id: createForm.enquiry_id || null,
        target_quotation_id: createForm.quotation_id || null,
        target_customer_id: createForm.customer_id || null,
        customer_name: createForm.customer_name.trim() || null,
        customer_email: createForm.customer_email.trim() || null,
        customer_phone: createForm.customer_phone.trim() || null,
        booking_destination: createForm.destination.trim(),
        start_date: createForm.travel_start_date,
        end_date: createForm.travel_end_date,
        travellers: Number(createForm.traveller_count) || 1,
        booking_currency: createForm.currency.trim() || "INR",
        booking_total: totalAmount,
        primary_supplier: createForm.primary_supplier_id || null,
        booking_notes: createForm.notes.trim(),
      });
      if (rpcError) throw rpcError;
      const created = data as unknown as TravelBooking | null;
      await invalidateBookingCaches(created?.id);
      if (created?.id) setSelectedId(created.id);
      setCreateForm(EMPTY_BOOKING_FORM);
      setCreateOpen(false);
      setFeedback({
        kind: "success",
        text: `Created booking ${created?.booking_number ?? ""}`.trim(),
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create booking.");
    } finally {
      setCreating(false);
    }
  }

  async function handleStatusTransition(nextStatus: TravelBookingStatus) {
    if (!supabase || !currentOrg || !selectedBooking) return;
    if (nextStatus === "cancelled" && !cancelReason.trim()) {
      setFeedback({
        kind: "error",
        text: "Provide a brief cancellation reason before cancelling a booking.",
      });
      return;
    }
    setTransitioning(true);
    setFeedback(null);
    try {
      const { error: rpcError } = await supabase.rpc("transition_travel_booking_status", {
        target_organisation_id: currentOrg.id,
        target_booking_id: selectedBooking.id,
        next_status: nextStatus,
        reason: nextStatus === "cancelled" ? cancelReason.trim() : null,
      });
      if (rpcError) throw rpcError;
      setCancelReason("");
      await invalidateBookingCaches(selectedBooking.id);
      setFeedback({
        kind: "success",
        text: `Booking ${selectedBooking.booking_number} transitioned to ${nextStatus.replace("_", " ")}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update booking status.",
      });
    } finally {
      setTransitioning(false);
    }
  }

  async function handleRecordPayment(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !currentOrg || !selectedBooking) return;
    setFeedback(null);
    const amount = Number(paymentForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ kind: "error", text: "Payment amount must be greater than zero." });
      return;
    }
    setSavingPayment(true);
    try {
      const { error: rpcError } = await supabase.rpc("record_travel_booking_payment", {
        target_organisation_id: currentOrg.id,
        target_booking_id: selectedBooking.id,
        payment_amount: amount,
        payment_currency: selectedBooking.currency,
        method: paymentForm.payment_method,
        payment_status: paymentForm.status,
        payment_reference: paymentForm.reference.trim(),
        payment_date: paymentForm.paid_at,
        payment_notes: paymentForm.notes.trim(),
      });
      if (rpcError) throw rpcError;
      setPaymentForm((prev) => ({
        ...prev,
        amount: "",
        reference: "",
        notes: "",
      }));
      await invalidateBookingCaches(selectedBooking.id);
      setFeedback({
        kind: "success",
        text: `Payment recorded against ${selectedBooking.booking_number}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not record payment.",
      });
    } finally {
      setSavingPayment(false);
    }
  }

  async function handlePaymentStatusUpdate(paymentId: string, nextStatus: TravelPaymentStatus) {
    if (!supabase || !currentOrg || !selectedBooking) return;
    setFeedback(null);
    const { error: rpcError } = await supabase.rpc("update_travel_payment_status", {
      target_organisation_id: currentOrg.id,
      target_payment_id: paymentId,
      next_status: nextStatus,
    });
    if (rpcError) {
      setFeedback({ kind: "error", text: rpcError.message });
      return;
    }
    await invalidateBookingCaches(selectedBooking.id);
    setFeedback({ kind: "success", text: `Payment marked ${nextStatus}.` });
  }

  async function handleAddSupplierAllocation(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !currentOrg || !user || !selectedBooking) return;
    setFeedback(null);
    if (!allocationForm.supplier_id || !allocationForm.service_description.trim()) {
      setFeedback({
        kind: "error",
        text: "Select an active supplier and describe the allocated service.",
      });
      return;
    }
    setSavingAllocation(true);
    try {
      const { error: insertError } = await supabase.from("travel_booking_suppliers").insert({
        organisation_id: currentOrg.id,
        booking_id: selectedBooking.id,
        supplier_id: allocationForm.supplier_id,
        service_description: allocationForm.service_description.trim(),
        confirmation_reference: allocationForm.confirmation_reference.trim(),
        status: allocationForm.status,
        created_by: user.id,
      });
      if (insertError) throw insertError;
      setAllocationForm({
        supplier_id: "",
        service_description: "",
        confirmation_reference: "",
        status: "requested",
      });
      await invalidateBookingCaches(selectedBooking.id);
      setFeedback({ kind: "success", text: "Supplier allocated to booking." });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not assign supplier.",
      });
    } finally {
      setSavingAllocation(false);
    }
  }

  async function handleAllocationStatusUpdate(
    allocationId: string,
    nextStatus: "requested" | "confirmed" | "cancelled",
  ) {
    if (!supabase || !currentOrg || !selectedBooking) return;
    const { error: updateError } = await supabase
      .from("travel_booking_suppliers")
      .update({ status: nextStatus })
      .eq("id", allocationId)
      .eq("organisation_id", currentOrg.id);
    if (updateError) {
      setFeedback({ kind: "error", text: updateError.message });
      return;
    }
    await invalidateBookingCaches(selectedBooking.id);
  }

  const totalBookValue = (bookings ?? [])
    .filter((item) => item.status !== "cancelled")
    .reduce((sum, item) => sum + Number(item.total_amount), 0);
  const totalCollected = (bookings ?? [])
    .filter((item) => item.status !== "cancelled")
    .reduce((sum, item) => sum + Number(item.paid_amount), 0);
  const activeCount = (bookings ?? []).filter((item) =>
    ["pending", "confirmed", "in_progress"].includes(item.status),
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Travel bookings</h2>
          <p className="text-sm text-slate-500">
            Track confirmed trips, enforced status workflows, supplier allocations, and payments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setCreateForm(EMPTY_BOOKING_FORM);
            setCreateOpen(true);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#7860db] px-4 text-sm font-medium text-white shadow-sm hover:bg-[#6a52cf]"
        >
          <Plus className="size-4" aria-hidden /> New booking
        </button>
      </div>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-[#e6e8ef] bg-white p-5">
          <p className="text-sm text-slate-500">Active trips</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{activeCount}</p>
        </div>
        <div className="rounded-xl border border-[#e6e8ef] bg-white p-5">
          <p className="text-sm text-slate-500">Booked value (excl. cancelled)</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{formatInr(totalBookValue)}</p>
        </div>
        <div className="rounded-xl border border-[#e6e8ef] bg-white p-5">
          <p className="text-sm text-slate-500">Payments recorded</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700">
            {formatInr(totalCollected)}
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#e6e8ef] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eceef4] px-5 py-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              ["all", "pending", "confirmed", "in_progress", "completed", "cancelled"] as const
            ).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`min-h-9 rounded-lg px-3 text-xs font-medium capitalize transition-colors ${
                  statusFilter === status
                    ? "bg-[#efebf8] text-[#6d54d4]"
                    : "text-slate-500 hover:bg-slate-50"
                }`}
              >
                {status === "in_progress" ? "In progress" : status}
              </button>
            ))}
          </div>
          <label className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search booking, customer, trip"
              aria-label="Search travel bookings"
              className="min-h-11 w-full rounded-lg border border-[#e4e6ee] bg-[#fafbfe] pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#7860db]"
            />
          </label>
        </div>

        {filteredBookings.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-[#fafbfe] text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Booking</th>
                  <th className="px-5 py-3.5 font-medium">Customer</th>
                  <th className="px-5 py-3.5 font-medium">Destination & dates</th>
                  <th className="px-5 py-3.5 font-medium">Paid / Total</th>
                  <th className="px-5 py-3.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((booking) => {
                  const isSelected = selectedBooking?.id === booking.id;
                  return (
                    <tr
                      key={booking.id}
                      onClick={() => setSelectedId(booking.id)}
                      className={`cursor-pointer border-t border-[#eff0f5] transition-colors ${
                        isSelected ? "bg-[#f8f5ff]" : "hover:bg-[#fcfbff]"
                      }`}
                    >
                      <td className="px-5 py-3.5 font-medium text-slate-900">
                        <p>{booking.booking_number}</p>
                        {booking.travel_quotations?.quotation_number ? (
                          <p className="text-xs text-slate-500">
                            {booking.travel_quotations.quotation_number}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-800">{booking.customer_name}</p>
                        <p className="text-xs text-slate-500">{booking.customer_email}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-slate-800">{booking.destination}</p>
                        <p className="text-xs text-slate-500">
                          {formatTravelDate(booking.travel_start_date)} –{" "}
                          {formatTravelDate(booking.travel_end_date)} · {booking.traveller_count}{" "}
                          travellers
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">
                          {formatInr(Number(booking.paid_amount), booking.currency)} /{" "}
                          {formatInr(Number(booking.total_amount), booking.currency)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <BookingStatusBadge status={booking.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : bookings?.length ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No bookings match your search or status filter.
          </p>
        ) : (
          <div className="p-10 text-center">
            <CalendarCheck2 className="mx-auto mb-3 size-8 text-violet-700" aria-hidden />
            <p className="font-medium text-slate-900">No bookings recorded yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Convert a quotation or create a booking directly to manage suppliers and payments.
            </p>
          </div>
        )}
      </section>

      {selectedBooking ? (
        <section aria-label="Selected booking details" className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-5 rounded-xl border border-[#e6e8ef] bg-white p-5 lg:col-span-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Booking dossier
                </p>
                <h3 className="text-lg font-semibold text-slate-900">
                  {selectedBooking.booking_number} · {selectedBooking.destination}
                </h3>
                <p className="text-sm text-slate-500">
                  {selectedBooking.customer_name} ({selectedBooking.customer_email})
                </p>
              </div>
              <BookingStatusBadge status={selectedBooking.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#fafbfe] p-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Total fare</p>
                <p className="font-semibold text-slate-900">
                  {formatInr(Number(selectedBooking.total_amount), selectedBooking.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Paid so far</p>
                <p className="font-semibold text-emerald-700">
                  {formatInr(Number(selectedBooking.paid_amount), selectedBooking.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Balance due</p>
                <p className="font-semibold text-slate-900">
                  {formatInr(
                    Math.max(
                      0,
                      Number(selectedBooking.total_amount) - Number(selectedBooking.paid_amount),
                    ),
                    selectedBooking.currency,
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Primary supplier</p>
                <p className="font-medium text-slate-800">
                  {selectedBooking.travel_suppliers?.name ?? "None assigned"}
                </p>
              </div>
            </div>

            {selectedBooking.notes ? (
              <p className="text-sm text-slate-600">{selectedBooking.notes}</p>
            ) : null}

            {selectedBooking.cancellation_reason ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                Cancellation reason: {selectedBooking.cancellation_reason}
              </div>
            ) : null}

            {NEXT_BOOKING_STATUSES[selectedBooking.status].length ? (
              <div className="space-y-3 border-t border-[#eff0f5] pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Workflow transitions
                </p>
                {NEXT_BOOKING_STATUSES[selectedBooking.status].includes("cancelled") ? (
                  <input
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    placeholder="Cancellation reason (required if cancelling)"
                    aria-label="Cancellation reason"
                    className="min-h-10 w-full rounded-lg border border-[#e4e6ee] px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {NEXT_BOOKING_STATUSES[selectedBooking.status].map((next) => (
                    <button
                      key={next}
                      type="button"
                      disabled={transitioning}
                      onClick={() => handleStatusTransition(next)}
                      className={`min-h-10 rounded-lg px-3.5 text-xs font-medium capitalize ${
                        next === "cancelled"
                          ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : "bg-[#7860db] text-white hover:bg-[#6a52cf]"
                      } disabled:opacity-60`}
                    >
                      Mark {next.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-2 border-t border-[#eff0f5] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Audit history
              </p>
              {auditHistory?.length ? (
                <ul className="space-y-2 text-xs text-slate-600">
                  {auditHistory.slice(0, 6).map((item) => (
                    <li key={item.id} className="rounded-lg bg-[#fafbfe] px-3 py-2">
                      <span className="font-medium text-slate-800">{item.event_type}</span> ·{" "}
                      {formatTravelDate(item.created_at.slice(0, 10))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">No audit entries yet for this booking.</p>
              )}
            </div>
          </div>

          <div className="space-y-5 lg:col-span-7">
            <div className="space-y-4 rounded-xl border border-[#e6e8ef] bg-white p-5">
              <h4 className="text-base font-semibold text-slate-900">Payment ledger</h4>
              <form
                onSubmit={handleRecordPayment}
                className="grid gap-3 rounded-lg border border-[#eff0f5] bg-[#fafbfe] p-4 sm:grid-cols-3"
              >
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">
                    Amount ({selectedBooking.currency}) *
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={paymentForm.amount}
                    onChange={(event) =>
                      setPaymentForm({ ...paymentForm, amount: event.target.value })
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Method</span>
                  <select
                    value={paymentForm.payment_method}
                    onChange={(event) =>
                      setPaymentForm({
                        ...paymentForm,
                        payment_method: event.target.value as TravelPaymentMethod,
                      })
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-sm outline-none focus:border-[#7860db]"
                  >
                    {PAYMENT_METHODS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Status</span>
                  <select
                    value={paymentForm.status}
                    onChange={(event) =>
                      setPaymentForm({
                        ...paymentForm,
                        status: event.target.value as "recorded" | "pending",
                      })
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-sm outline-none focus:border-[#7860db]"
                  >
                    <option value="recorded">Recorded</option>
                    <option value="pending">Pending</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Reference</span>
                  <input
                    value={paymentForm.reference}
                    onChange={(event) =>
                      setPaymentForm({ ...paymentForm, reference: event.target.value })
                    }
                    placeholder="UTR / Txn ID"
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Payment date</span>
                  <input
                    type="date"
                    required
                    value={paymentForm.paid_at}
                    onChange={(event) =>
                      setPaymentForm({ ...paymentForm, paid_at: event.target.value })
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={savingPayment || selectedBooking.status === "cancelled"}
                    className="min-h-10 w-full rounded-lg bg-[#7860db] px-3 text-xs font-medium text-white hover:bg-[#6a52cf] disabled:opacity-50"
                  >
                    {savingPayment ? "Recording…" : "Record payment"}
                  </button>
                </div>
              </form>

              {paymentsLoading ? (
                <p className="text-sm text-slate-500">Loading payment ledger…</p>
              ) : payments?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fafbfe] text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 font-medium">Date</th>
                        <th className="px-3 py-2.5 font-medium">Method & ref</th>
                        <th className="px-3 py-2.5 font-medium">Amount</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((payment) => (
                        <tr key={payment.id} className="border-t border-[#eff0f5]">
                          <td className="px-3 py-2.5 text-slate-600">
                            {formatTravelDate(payment.paid_at)}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-medium capitalize text-slate-800">
                              {payment.payment_method.replace("_", " ")}
                            </span>
                            {payment.reference ? (
                              <span className="block font-mono text-[11px] text-slate-500">
                                {payment.reference}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {formatInr(Number(payment.amount), payment.currency)}
                          </td>
                          <td className="px-3 py-2.5">
                            <PaymentStatusBadge status={payment.status} />
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {payment.status === "pending" ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handlePaymentStatusUpdate(payment.id, "recorded")}
                                  className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 font-medium text-emerald-800"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePaymentStatusUpdate(payment.id, "failed")}
                                  className="rounded border border-rose-200 bg-rose-50 px-2 py-1 font-medium text-rose-800"
                                >
                                  Mark failed
                                </button>
                              </div>
                            ) : payment.status === "recorded" ? (
                              <button
                                type="button"
                                onClick={() => handlePaymentStatusUpdate(payment.id, "refunded")}
                                className="rounded border border-[#e4e6ee] px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Refund
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No payments recorded yet for this booking.</p>
              )}
            </div>

            <div className="space-y-4 rounded-xl border border-[#e6e8ef] bg-white p-5">
              <h4 className="text-base font-semibold text-slate-900">Supplier allocations</h4>
              <form
                onSubmit={handleAddSupplierAllocation}
                className="grid gap-3 rounded-lg border border-[#eff0f5] bg-[#fafbfe] p-4 sm:grid-cols-3"
              >
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Active supplier *</span>
                  <select
                    value={allocationForm.supplier_id}
                    onChange={(event) =>
                      setAllocationForm({ ...allocationForm, supplier_id: event.target.value })
                    }
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-2.5 text-sm outline-none focus:border-[#7860db]"
                  >
                    <option value="">Select supplier…</option>
                    {activeSuppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name} ({formatSupplierType(supplier.supplier_type)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium text-slate-600">Service *</span>
                  <input
                    value={allocationForm.service_description}
                    onChange={(event) =>
                      setAllocationForm({
                        ...allocationForm,
                        service_description: event.target.value,
                      })
                    }
                    placeholder="e.g. 4 nights Deluxe Suite"
                    className="min-h-10 rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                </label>
                <div className="flex items-end gap-2">
                  <input
                    value={allocationForm.confirmation_reference}
                    onChange={(event) =>
                      setAllocationForm({
                        ...allocationForm,
                        confirmation_reference: event.target.value,
                      })
                    }
                    placeholder="Voucher / ref"
                    aria-label="Supplier confirmation reference"
                    className="min-h-10 w-full rounded-lg border border-[#e4e6ee] bg-white px-3 text-sm outline-none focus:border-[#7860db]"
                  />
                  <button
                    type="submit"
                    disabled={savingAllocation}
                    className="min-h-10 shrink-0 rounded-lg bg-[#7860db] px-3 text-xs font-medium text-white hover:bg-[#6a52cf] disabled:opacity-50"
                  >
                    {savingAllocation ? "Assigning…" : "Assign"}
                  </button>
                </div>
              </form>

              {allocationsLoading ? (
                <p className="text-sm text-slate-500">Loading supplier allocations…</p>
              ) : allocatedSuppliers?.length ? (
                <div className="space-y-2">
                  {allocatedSuppliers.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#eff0f5] px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {item.travel_suppliers?.name ?? "Supplier"} · {item.service_description}
                        </p>
                        <p className="text-slate-500">
                          Ref: {item.confirmation_reference || "Pending voucher"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-1 font-medium capitalize text-slate-700">
                          {item.status}
                        </span>
                        {item.status === "requested" ? (
                          <button
                            type="button"
                            onClick={() => handleAllocationStatusUpdate(item.id, "confirmed")}
                            className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800"
                          >
                            Confirm
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No supplier services assigned yet.</p>
              )}
            </div>
          </div>
        </section>
      ) : null}

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        labelledBy="create-booking-dialog-title"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="create-booking-dialog-title" className="text-xl font-semibold text-slate-900">
              Create travel booking
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Link an enquiry or quotation or create a direct booking with server validation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            className="min-h-10 rounded-lg px-3 text-sm font-medium text-slate-500 hover:bg-slate-100"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleCreateBooking} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">From quotation (optional)</span>
            <select
              value={createForm.quotation_id}
              onChange={(event) => applyQuotationPreset(event.target.value)}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              <option value="">None / direct booking</option>
              {(quotations ?? [])
                .filter((item) => item.status !== "rejected" && item.status !== "expired")
                .map((quote) => (
                  <option key={quote.id} value={quote.id}>
                    {quote.quotation_number} — {quote.travel_enquiries.customer_name} (
                    {formatInr(Number(quote.total_amount), quote.currency)})
                  </option>
                ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">From enquiry (optional)</span>
            <select
              value={createForm.enquiry_id}
              onChange={(event) => applyEnquiryPreset(event.target.value)}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              <option value="">None</option>
              {(enquiries ?? []).map((enq) => (
                <option key={enq.id} value={enq.id}>
                  {enq.customer_name} — {enq.destination}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Existing customer (optional)</span>
            <select
              value={createForm.customer_id}
              onChange={(event) => applyCustomerPreset(event.target.value)}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              <option value="">Create / match customer from details below</option>
              {(customers ?? []).map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.full_name} ({customer.email})
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Customer name *</span>
            <input
              required={!createForm.customer_id}
              value={createForm.customer_name}
              onChange={(event) =>
                setCreateForm({ ...createForm, customer_name: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Customer email *</span>
            <input
              type="email"
              required={!createForm.customer_id}
              value={createForm.customer_email}
              onChange={(event) =>
                setCreateForm({ ...createForm, customer_email: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Destination *</span>
            <input
              required
              value={createForm.destination}
              onChange={(event) =>
                setCreateForm({ ...createForm, destination: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Primary supplier (optional)</span>
            <select
              value={createForm.primary_supplier_id}
              onChange={(event) =>
                setCreateForm({ ...createForm, primary_supplier_id: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            >
              <option value="">None yet</option>
              {activeSuppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Start date *</span>
            <input
              type="date"
              required
              value={createForm.travel_start_date}
              onChange={(event) =>
                setCreateForm({ ...createForm, travel_start_date: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">End date *</span>
            <input
              type="date"
              required
              value={createForm.travel_end_date}
              onChange={(event) =>
                setCreateForm({ ...createForm, travel_end_date: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-slate-700">Travellers</span>
            <input
              type="number"
              min="1"
              required
              value={createForm.traveller_count}
              onChange={(event) =>
                setCreateForm({ ...createForm, traveller_count: event.target.value })
              }
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">Currency</span>
              <input
                maxLength={3}
                value={createForm.currency}
                onChange={(event) =>
                  setCreateForm({ ...createForm, currency: event.target.value.toUpperCase() })
                }
                className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 uppercase outline-none focus:border-[#7860db]"
              />
            </label>
            <label className="col-span-2 grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">Total amount *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={createForm.total_amount}
                onChange={(event) =>
                  setCreateForm({ ...createForm, total_amount: event.target.value })
                }
                className="min-h-11 rounded-lg border border-[#e4e6ee] px-3 outline-none focus:border-[#7860db]"
              />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Booking notes</span>
            <textarea
              rows={2}
              value={createForm.notes}
              onChange={(event) => setCreateForm({ ...createForm, notes: event.target.value })}
              className="rounded-lg border border-[#e4e6ee] p-3 outline-none focus:border-[#7860db]"
            />
          </label>

          {createError ? (
            <p role="alert" className="text-sm text-rose-700 sm:col-span-2">
              {createError}
            </p>
          ) : null}

          <div className="flex justify-end gap-3 pt-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-11 rounded-lg border border-[#e4e6ee] px-4 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-11 rounded-lg bg-[#7860db] px-5 text-sm font-medium text-white hover:bg-[#6a52cf] disabled:opacity-60"
            >
              {creating ? "Creating…" : "Create booking"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export default TravelBookingsPage;
