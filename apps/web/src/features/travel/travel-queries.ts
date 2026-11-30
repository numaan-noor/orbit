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
