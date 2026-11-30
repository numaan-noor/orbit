import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type EnquiryStatus = "new" | "contacted" | "quoted" | "in_progress" | "confirmed" | "lost";
export type TravelEnquiry = {
  id: string;
  organisation_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  destination: string;
  departure_date: string;
  return_date: string;
  traveller_count: number;
  budget_amount: number | null;
  currency: string;
  source: string;
  status: EnquiryStatus;
  notes: string;
  created_by: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
};

export type TravelQuotation = {
  id: string;
  organisation_id: string;
  enquiry_id: string;
  quotation_number: string;
  status: "draft" | "sent" | "accepted" | "rejected" | "expired";
  currency: string;
  line_items: { description: string; quantity: number; unit_price: number }[];
  itinerary_days: string[];
  inclusions: string;
  exclusions: string;
  terms: string;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  valid_until: string | null;
  created_by: string;
  created_at: string;
  travel_enquiries: Pick<TravelEnquiry, "customer_name" | "destination" | "departure_date">;
};

export type TravelQuotationFinancial = {
  quotation_id: string;
  quotation_number: string;
  status: "draft" | "sent" | "accepted" | "rejected" | "expired";
  currency: string;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  internal_cost: number;
  profit_amount: number;
  cost_line_items: {
    description: string;
    quantity: number;
    unit_cost: number;
    unit_price: number;
  }[];
  created_at: string;
};

export function useTravelEnquiries(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["travel-enquiries", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("travel_enquiries")
        .select("*")
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelEnquiry[];
    },
  });
}

export function useTravelQuotations(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["travel-quotations", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("travel_quotations")
        .select(
          "id, organisation_id, enquiry_id, quotation_number, status, currency, line_items, itinerary_days, inclusions, exclusions, terms, subtotal, discount_amount, total_amount, valid_until, created_by, created_at, travel_enquiries(customer_name, destination, departure_date)",
        )
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelQuotation[];
    },
  });
}

export function useTravelQuotationFinancials(organisationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["travel-quotation-financials", organisationId],
    enabled: Boolean(organisationId && enabled && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("get_travel_quotation_financials", {
        target_organisation_id: organisationId,
      });
      if (error) throw error;
      return (data ?? []) as unknown as TravelQuotationFinancial[];
    },
  });
}

export type TravelCustomer = {
  id: string;
  organisation_id: string;
  crm_contact_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  passport_number: string | null;
  nationality: string | null;
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type TravelSupplierType =
  "airline" | "hotel" | "transport" | "activity_operator" | "dmc" | "visa_insurance" | "other";

export type TravelSupplier = {
  id: string;
  organisation_id: string;
  name: string;
  supplier_type: TravelSupplierType;
  status: "active" | "inactive";
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  country: string;
  city: string;
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type TravelBookingStatus =
  "pending" | "confirmed" | "in_progress" | "completed" | "cancelled";

export type TravelBooking = {
  id: string;
  organisation_id: string;
  booking_number: string;
  enquiry_id: string | null;
  quotation_id: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_email: string;
  destination: string;
  travel_start_date: string;
  travel_end_date: string;
  traveller_count: number;
  currency: string;
  total_amount: number;
  paid_amount: number;
  status: TravelBookingStatus;
  owner_id: string;
  primary_supplier_id: string | null;
  notes: string;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  travel_suppliers?: Pick<TravelSupplier, "id" | "name" | "supplier_type" | "status"> | null;
  travel_quotations?: Pick<TravelQuotation, "id" | "quotation_number" | "status"> | null;
};

export type TravelBookingSupplier = {
  id: string;
  organisation_id: string;
  booking_id: string;
  supplier_id: string;
  service_description: string;
  confirmation_reference: string;
  status: "requested" | "confirmed" | "cancelled";
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  travel_suppliers?: Pick<
    TravelSupplier,
    "id" | "name" | "supplier_type" | "status" | "contact_email"
  > | null;
};

export type TravelPaymentMethod = "bank_transfer" | "card" | "upi" | "cash" | "cheque" | "other";
export type TravelPaymentStatus = "pending" | "recorded" | "refunded" | "failed";

export type TravelBookingPayment = {
  id: string;
  organisation_id: string;
  booking_id: string;
  amount: number;
  currency: string;
  payment_method: TravelPaymentMethod;
  status: TravelPaymentStatus;
  reference: string;
  paid_at: string;
  notes: string;
  created_by: string;
  created_at: string;
};

export type TravelDashboardSummary = {
  enquiries_in_period: number;
  enquiries_new_total: number;
  enquiries_confirmed_total: number;
  enquiries_total: number;
  quotations_sent_in_period: number;
  quotations_accepted_count: number;
  quotations_accepted_value: number;
  bookings_active: number;
  bookings_value_in_period: number;
  payments_collected_in_period: number;
  active_suppliers: number;
  total_customers: number;
  enquiry_status_breakdown: {
    new: number;
    quoted: number;
    in_progress: number;
    confirmed: number;
  };
  admin_financials: {
    quotation_internal_cost: number;
    quotation_projected_profit: number;
  } | null;
};

export type TravelAuditEvent = {
  id: string;
  event_type: string;
  subject_type: string;
  subject_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export function useTravelCustomers(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["travel-customers", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("travel_customers")
        .select("*")
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelCustomer[];
    },
  });
}

export function useTravelSuppliers(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["travel-suppliers", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("travel_suppliers")
        .select("*")
        .eq("organisation_id", organisationId)
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as TravelSupplier[];
    },
  });
}

export function useTravelBookings(organisationId: string | undefined) {
  return useQuery({
    queryKey: ["travel-bookings", organisationId],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("travel_bookings")
        .select(
          "*, travel_suppliers(id, name, supplier_type, status), travel_quotations(id, quotation_number, status)",
        )
        .eq("organisation_id", organisationId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelBooking[];
    },
  });
}

export function useTravelBookingSuppliers(
  organisationId: string | undefined,
  bookingId: string | undefined,
) {
  return useQuery({
    queryKey: ["travel-booking-suppliers", organisationId, bookingId],
    enabled: Boolean(organisationId && bookingId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId || !bookingId) {
        throw new Error("Supabase is not configured.");
      }
      const { data, error } = await supabase
        .from("travel_booking_suppliers")
        .select("*, travel_suppliers(id, name, supplier_type, status, contact_email)")
        .eq("organisation_id", organisationId)
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelBookingSupplier[];
    },
  });
}

export function useTravelBookingPayments(
  organisationId: string | undefined,
  bookingId: string | undefined,
) {
  return useQuery({
    queryKey: ["travel-booking-payments", organisationId, bookingId],
    enabled: Boolean(organisationId && bookingId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId || !bookingId) {
        throw new Error("Supabase is not configured.");
      }
      const { data, error } = await supabase
        .from("travel_booking_payments")
        .select("*")
        .eq("organisation_id", organisationId)
        .eq("booking_id", bookingId)
        .order("paid_at", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as TravelBookingPayment[];
    },
  });
}

export function useTravelBookingAuditHistory(
  organisationId: string | undefined,
  bookingId: string | undefined,
) {
  return useQuery({
    queryKey: ["travel-booking-audit", organisationId, bookingId],
    enabled: Boolean(organisationId && bookingId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId || !bookingId) {
        throw new Error("Supabase is not configured.");
      }
      const { data, error } = await supabase
        .from("audit_log")
        .select("id, event_type, subject_type, subject_id, details, created_at")
        .eq("organisation_id", organisationId)
        .in("subject_type", ["travel_booking", "travel_booking_payment", "travel_booking_supplier"])
        .order("created_at", { ascending: false })
        .limit(40);
      if (error) throw error;
      return ((data ?? []) as unknown as TravelAuditEvent[]).filter(
        (item) =>
          item.subject_id === bookingId ||
          (typeof item.details?.booking_id === "string" && item.details.booking_id === bookingId),
      );
    },
  });
}

export function useTravelDashboardSummary(
  organisationId: string | undefined,
  periodKind: "month" | "year",
) {
  return useQuery({
    queryKey: ["travel-dashboard-summary", organisationId, periodKind],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase.rpc("get_travel_dashboard_summary", {
        target_organisation_id: organisationId,
        period_kind: periodKind,
      });
      if (error) throw error;
      return data as unknown as TravelDashboardSummary;
    },
  });
}
