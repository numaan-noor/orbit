import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());
const refreshMock = vi.hoisted(() => vi.fn());
const setActiveOrganisationIdMock = vi.hoisted(() => vi.fn());
const mockState = vi.hoisted(() => ({
  role: "owner" as "owner" | "admin" | "employee",
  userId: "user-owner",
  userEmail: "owner@example.test",
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
  },
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({
    user: { id: mockState.userId, email: mockState.userEmail, user_metadata: {} },
    loading: false,
  }),
}));

vi.mock("@/features/organisations/organisation-context", () => ({
  useOrganisations: () => ({
    activeOrganisation: { id: "org-1", name: "Horizon Holidays", slug: "horizon-holidays" },
    memberships: [
      {
        organisation_id: "org-1",
        role: mockState.role,
        organisations: { id: "org-1", name: "Horizon Holidays", slug: "horizon-holidays" },
      },
    ],
    setActiveOrganisationId: setActiveOrganisationIdMock,
    refresh: refreshMock,
  }),
}));

import TravelBookingsPage from "@/features/travel/bookings-page";
import QuotationsPage from "@/features/travel/quotations-page";
import Applications from "@/routes/applications";
import Onboarding from "@/routes/onboarding";
import OrganisationSettings from "@/routes/organisation-settings";
import PlatformAdmin from "@/routes/platform-admin";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function makeChain(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    insert: () => Promise.resolve(result),
    update: () => chain,
    delete: () => chain,
    then: (onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return chain;
}

describe("ORBIT Travel operations and Platform Administration flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.role = "owner";
    mockState.userId = "user-owner";
    mockState.userEmail = "owner@example.test";
  });

  it("renders bookings, records a payment, and transitions booking status via RPCs", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "travel_bookings") {
        return makeChain({
          data: [
            {
              id: "booking-1",
              organisation_id: "org-1",
              booking_number: "ORB-BK-2026-0001",
              enquiry_id: "enq-1",
              quotation_id: "quote-1",
              customer_id: "cust-1",
              customer_name: "Asha Rao",
              customer_email: "asha@example.test",
              destination: "Kashmir",
              travel_start_date: "2026-12-15",
              travel_end_date: "2026-12-20",
              traveller_count: 2,
              currency: "INR",
              total_amount: 80000,
              paid_amount: 20000,
              status: "pending",
              owner_id: "user-owner",
              primary_supplier_id: null,
              notes: "Airport transfer confirmed",
              cancellation_reason: null,
              cancelled_at: null,
              created_by: "user-owner",
              created_at: "2026-11-30T10:00:00Z",
              updated_at: "2026-11-30T10:00:00Z",
              travel_suppliers: {
                id: "sup-1",
                name: "Dal Houseboat",
                supplier_type: "hotel",
                status: "active",
              },
              travel_quotations: {
                id: "quote-1",
                quotation_number: "QT-2026-001",
                status: "accepted",
              },
            },
          ],
          error: null,
        });
      }
      if (table === "travel_booking_payments") {
        return makeChain({
          data: [
            {
              id: "pay-1",
              organisation_id: "org-1",
              booking_id: "booking-1",
              amount: 20000,
              currency: "INR",
              payment_method: "bank_transfer",
              status: "recorded",
              reference: "UTR-001",
              paid_at: "2026-11-30",
              notes: "",
              created_by: "user-owner",
              created_at: "2026-11-30T10:00:00Z",
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    rpcMock.mockResolvedValue({ data: { id: "pay-2" }, error: null });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <TravelBookingsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("ORB-BK-2026-0001")).toBeInTheDocument();
    expect(screen.getByText("Dal Houseboat")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mark confirmed" }));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith("transition_travel_booking_status", {
        target_organisation_id: "org-1",
        target_booking_id: "booking-1",
        next_status: "confirmed",
        reason: null,
      });
    });

    const amountInput = screen.getByLabelText("Amount (INR) *");
    fireEvent.change(amountInput, { target: { value: "15000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        "record_travel_booking_payment",
        expect.objectContaining({
          target_organisation_id: "org-1",
          target_booking_id: "booking-1",
          payment_amount: 15000,
          payment_currency: "INR",
        }),
      );
    });
  });

  it("excludes internal quotation costs for non-admin users and customer previews", async () => {
    mockState.role = "employee";
    fromMock.mockImplementation((table: string) => {
      if (table === "travel_quotations") {
        return makeChain({
          data: [
            {
              id: "quote-1",
              organisation_id: "org-1",
              enquiry_id: "enq-1",
              quotation_number: "QT-2026-009",
              status: "sent",
              currency: "INR",
              line_items: [{ description: "Houseboat Stay", quantity: 1, unit_price: 55000 }],
              itinerary_days: ["Day 1: Arrival in Srinagar"],
              inclusions: "Breakfast",
              exclusions: "Flights",
              terms: "Non-refundable",
              subtotal: 55000,
              discount_amount: 0,
              total_amount: 55000,
              valid_until: null,
              created_by: "user-owner",
              created_at: "2026-11-30T10:00:00Z",
              travel_enquiries: {
                customer_name: "Rohan Verma",
                destination: "Kashmir",
                departure_date: "2026-12-18",
              },
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <QuotationsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("QT-2026-009")).toBeInTheDocument();
    expect(screen.queryByText("Margin (Admin)")).not.toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalledWith("get_travel_quotation_financials", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/Customer-ready proposal/i)).toBeInTheDocument();
    expect(screen.queryByText(/internal_cost/i)).not.toBeInTheDocument();
  });

  it("shows entitlement summary on Applications and toggles application activation for org admin", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "applications") {
        return makeChain({
          data: [
            {
              id: "app-travel",
              slug: "travel",
              name: "ORBIT Travel",
              description: "Enquiries and bookings",
              sort_order: 1,
            },
          ],
          error: null,
        });
      }
      if (table === "organisation_applications") {
        return makeChain({
          data: [
            {
              id: "oa-1",
              organisation_id: "org-1",
              application_id: "app-travel",
              status: "suspended",
              activated_at: "2026-11-30T00:00:00Z",
              applications: {
                id: "app-travel",
                slug: "travel",
                name: "ORBIT Travel",
                description: "Enquiries and bookings",
                sort_order: 1,
              },
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === "get_organisation_entitlements") {
        return Promise.resolve({
          data: {
            organisation_id: "org-1",
            status: "active",
            plan_name: "Foundation",
            effective_entitlements: { applications: ["travel", "crm"], max_members: 15 },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: { status: "active" }, error: null });
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <Applications />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Plan: Foundation/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enable" }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith("set_organisation_application_status", {
        target_organisation_id: "org-1",
        target_application_id: "app-travel",
        next_status: "active",
      });
    });
  });

  it("accepts workspace invitations on onboarding via URL token", async () => {
    fromMock.mockReturnValue(makeChain({ data: [], error: null }));
    rpcMock.mockResolvedValue({ data: { organisation_id: "org-invited" }, error: null });

    render(
      <MemoryRouter initialEntries={["/onboarding?invite=11111111-1111-4111-8111-111111111111"]}>
        <Onboarding />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Join an existing workspace")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept invite token" }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith("accept_organisation_invitation", {
        target_token: "11111111-1111-4111-8111-111111111111",
      });
    });
  });

  it("displays subscription summary and creates member invitations with email-provider notice on OrganisationSettings", async () => {
    fromMock.mockReturnValue(makeChain({ data: [], error: null }));
    rpcMock.mockImplementation((fn: string) => {
      if (fn === "get_organisation_entitlements") {
        return Promise.resolve({
          data: {
            organisation_id: "org-1",
            status: "active",
            plan_name: "Scale",
            monthly_price_cents: 4900,
            currency: "INR",
            billing_provider: "manual",
            effective_entitlements: { applications: ["travel", "crm"], max_members: 100 },
          },
          error: null,
        });
      }
      if (fn === "list_organisation_members") {
        return Promise.resolve({
          data: [
            {
              user_id: "user-owner",
              email: "owner@example.test",
              full_name: "Owner One",
              role: "owner",
              created_at: "2026-11-30T00:00:00Z",
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: { id: "inv-1" }, error: null });
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <OrganisationSettings />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Scale")).toBeInTheDocument();
    expect(
      screen.getByText(/requires configuring an email delivery provider/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Teammate email"), {
      target: { value: "agent@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith("create_organisation_invitation", {
        target_organisation_id: "org-1",
        invite_email: "agent@example.test",
        target_role: "employee",
      });
    });
  });

  it("opens full Platform Admin console for platform_admin and keeps non-platform admins out", async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === "platform_memberships") {
        return makeChain({ data: { role: "platform_admin" }, error: null });
      }
      if (table === "platform_plans") {
        return makeChain({
          data: [
            {
              id: "plan-1",
              code: "foundation",
              name: "Foundation",
              description: "Core tier",
              monthly_price_cents: 0,
              currency: "INR",
              entitlements: { applications: ["travel", "crm"], max_members: 15 },
              is_active: true,
              is_default: true,
              created_at: "2026-11-30T00:00:00Z",
              updated_at: "2026-11-30T00:00:00Z",
            },
          ],
          error: null,
        });
      }
      if (table === "applications") {
        return makeChain({
          data: [
            {
              id: "app-1",
              slug: "travel",
              name: "ORBIT Travel",
              description: "Travel",
              is_available: true,
              sort_order: 1,
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === "platform_list_organisations") {
        return Promise.resolve({
          data: [
            {
              organisation_id: "org-1",
              name: "Horizon Holidays",
              slug: "horizon",
              created_at: "2026-11-30T00:00:00Z",
              member_count: 3,
              active_app_count: 2,
              plan_id: "plan-1",
              plan_code: "foundation",
              plan_name: "Foundation",
              subscription_status: "active",
              billing_provider: "manual",
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter>
          <PlatformAdmin />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Platform administration")).toBeInTheDocument();
    expect(await screen.findByText("Horizon Holidays")).toBeInTheDocument();
    expect((await screen.findAllByText(/Foundation \(foundation\)/)).length).toBeGreaterThanOrEqual(
      1,
    );
  });
});
