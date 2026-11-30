import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stateMocks = vi.hoisted(() => ({
  membershipRole: "owner" as "owner" | "employee",
  crmRole: { data: "crm_admin", isLoading: false, error: null as Error | null, refetch: vi.fn() },
  preferences: {
    data: {
      default_currency: "INR",
      currencies: ["INR", "USD"],
      quote_number_prefix: "CRM-Q-",
      order_number_prefix: "CRM-SO-",
      number_padding: 6,
    } as Record<string, unknown> | null,
    isLoading: false,
    isError: false,
    error: null as Error | null,
    refetch: vi.fn(),
  },
  tables: {
    data: [] as unknown[],
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
  },
  opportunities: {
    data: [] as unknown[],
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
  },
  tableResponses: {} as Record<string, { data: unknown; error: { message: string } | null }>,
  selectCalls: [] as { table: string; columns: string }[],
  rpcMock: vi.fn(),
  invokeMock: vi.fn(),
  upsertMock: vi.fn(),
}));

function buildTableChain(table: string) {
  const result = () => stateMocks.tableResponses[table] ?? { data: [], error: null };
  const chain: Record<string, unknown> = {
    select: (columns = "*") => {
      stateMocks.selectCalls.push({ table, columns });
      return chain;
    },
    eq: () => chain,
    neq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve(result()),
    upsert: (...args: unknown[]) => stateMocks.upsertMock(...args),
    then: (onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) =>
      Promise.resolve(result()).then(onFulfilled, onRejected),
  };
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => buildTableChain(table),
    rpc: (...args: unknown[]) => stateMocks.rpcMock(...args),
    functions: {
      invoke: (...args: unknown[]) => stateMocks.invokeMock(...args),
    },
  },
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-a" } }),
}));

vi.mock("@/features/organisations/organisation-context", () => ({
  useOrganisations: () => ({
    activeOrganisation: { id: "org-a", name: "Organisation A" },
    memberships: [{ organisation_id: "org-a", role: stateMocks.membershipRole }],
  }),
}));

vi.mock("@/features/crm/crm-queries", () => ({
  useCrmMembershipRole: () => stateMocks.crmRole,
  useCrmOrganisationPreferences: () => stateMocks.preferences,
  useCrmTable: () => stateMocks.tables,
  useCrmOpportunities: () => stateMocks.opportunities,
}));

vi.mock("@/features/crm/record-attachments", () => ({
  RecordAttachments: () => null,
}));

import AutomationPage from "@/features/crm/automation-page";
import SalesOrdersPage from "@/features/crm/orders-page";
import QuotationsPage from "@/features/crm/quotes-page";
import CrmSettingsPage from "@/features/crm/settings-page";
import SupportPage from "@/features/crm/support-page";
import {
  useTravelQuotationFinancials,
  useTravelQuotations,
} from "@/features/travel/travel-queries";

function renderWithQuery(ui: React.ReactElement, initialEntry = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CRM loading, error, empty, success, and delivery states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateMocks.membershipRole = "owner";
    stateMocks.crmRole = { data: "crm_admin", isLoading: false, error: null, refetch: vi.fn() };
    stateMocks.preferences = {
      data: {
        default_currency: "INR",
        currencies: ["INR", "USD"],
        quote_number_prefix: "CRM-Q-",
        order_number_prefix: "CRM-SO-",
        number_padding: 6,
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    stateMocks.tables = { data: [], isLoading: false, error: null, refetch: vi.fn() };
    stateMocks.opportunities = { data: [], isLoading: false, error: null, refetch: vi.fn() };
    stateMocks.tableResponses = {};
    stateMocks.selectCalls = [];
    stateMocks.rpcMock.mockResolvedValue({ data: null, error: null });
    stateMocks.invokeMock.mockResolvedValue({ data: { status: "sent" }, error: null });
    stateMocks.upsertMock.mockResolvedValue({ error: null });
  });

  it("renders loading, error, read-only, validation error, and success states in CrmSettingsPage", async () => {
    stateMocks.preferences = {
      ...stateMocks.preferences,
      isLoading: true,
      data: null,
    };
    const { unmount } = renderWithQuery(<CrmSettingsPage />);
    expect(screen.getByText(/Loading CRM preferences/)).toBeInTheDocument();
    unmount();

    stateMocks.preferences = {
      ...stateMocks.preferences,
      isLoading: false,
      isError: true,
      error: new Error("Permission denied"),
    };
    const errView = renderWithQuery(<CrmSettingsPage />);
    expect(screen.getByText("Could not load CRM preferences")).toBeInTheDocument();
    expect(screen.getByText("Permission denied")).toBeInTheDocument();
    errView.unmount();

    stateMocks.membershipRole = "employee";
    stateMocks.crmRole = { ...stateMocks.crmRole, data: "read_only" };
    stateMocks.preferences = {
      data: {
        default_currency: "INR",
        currencies: ["INR", "USD"],
        quote_number_prefix: "CRM-Q-",
        order_number_prefix: "CRM-SO-",
        number_padding: 6,
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    const readOnlyView = renderWithQuery(<CrmSettingsPage />);
    expect(
      screen.getByText(
        "Only CRM administrators and organisation admins can change these settings.",
      ),
    ).toBeInTheDocument();
    readOnlyView.unmount();

    stateMocks.membershipRole = "owner";
    stateMocks.crmRole = { ...stateMocks.crmRole, data: "crm_admin" };
    renderWithQuery(<CrmSettingsPage />);
    fireEvent.change(screen.getByPlaceholderText("INR, USD, EUR"), {
      target: { value: "EUR" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The default currency must be included in the currency list.",
    );

    fireEvent.change(screen.getByPlaceholderText("INR, USD, EUR"), {
      target: { value: "INR, EUR" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "CRM preferences saved for this organisation.",
    );
    expect(stateMocks.upsertMock).toHaveBeenCalledTimes(1);
  });

  it("renders loading, error, empty, and order history states in SalesOrdersPage", async () => {
    stateMocks.tableResponses = {
      crm_sales_orders: { data: [], error: null },
      crm_quotes: { data: [], error: null },
    };
    const { unmount } = renderWithQuery(<SalesOrdersPage />);
    expect(screen.getByText(/Loading sales orders/)).toBeInTheDocument();
    expect(
      await screen.findByText("No accepted quotations are waiting to become orders."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sales orders created from accepted CRM quotations will appear here."),
    ).toBeInTheDocument();
    unmount();

    stateMocks.tableResponses = {
      crm_sales_orders: { data: null, error: { message: "Orders query failed" } },
      crm_quotes: { data: [], error: null },
    };
    renderWithQuery(<SalesOrdersPage />);
    expect(await screen.findByText("Could not load sales orders")).toBeInTheDocument();
    expect(screen.getByText("Orders query failed")).toBeInTheDocument();
  });

  it("enforces contact opt-out and reports all quotation delivery outcomes", async () => {
    const baseQuote = {
      id: "quote-1",
      quote_number: 12,
      version: 1,
      title: "Kashmir Group Tour",
      status: "draft",
      currency: "INR",
      valid_until: null,
      subtotal: 1000,
      discount_amount: 0,
      tax_amount: 50,
      total_amount: 1050,
      terms: "Net 7",
      internal_notes: "",
      account_id: null,
      contact_id: "contact-1",
      opportunity_id: null,
      created_at: "2026-11-28T10:00:00Z",
      crm_accounts: { name: "Alpine Holidays" },
      crm_contacts: {
        first_name: "Asha",
        last_name: "Rao",
        email: "asha@example.test",
        opted_out: true,
        communication_preference: "email",
      },
    };
    stateMocks.tableResponses = {
      crm_products: { data: [], error: null },
      crm_quotes: { data: [baseQuote], error: null },
      crm_quote_line_items: { data: [], error: null },
      crm_quote_deliveries: { data: [], error: null },
      crm_quote_versions: { data: [], error: null },
    };

    const { unmount } = renderWithQuery(<QuotationsPage />, "/app/crm/quotes?record=quote-1");
    const optedOutButton = await screen.findByRole("button", { name: /Email quotation/i });
    expect(optedOutButton).toBeDisabled();
    expect(optedOutButton).toHaveAttribute("title", "This contact has opted out of email.");
    unmount();
    cleanup();

    stateMocks.tableResponses.crm_quotes = {
      data: [
        {
          ...baseQuote,
          crm_contacts: { ...baseQuote.crm_contacts, opted_out: false },
        },
      ],
      error: null,
    };

    stateMocks.invokeMock
      .mockResolvedValueOnce({ data: { status: "sent" }, error: null })
      .mockResolvedValueOnce({
        data: { status: "not_sent", error: "Configure RESEND_API_KEY" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { status: "failed", error: "Email provider rejected the request (HTTP 422)." },
        error: null,
      })
      .mockResolvedValueOnce({ data: { status: "unknown" }, error: null });

    renderWithQuery(<QuotationsPage />, "/app/crm/quotes?record=quote-1");
    const sendButton = await screen.findByRole("button", { name: /Email quotation/i });
    expect(sendButton).toBeEnabled();

    fireEvent.click(sendButton);
    expect(
      await screen.findByText("Quotation email accepted by the provider for asha@example.test."),
    ).toBeInTheDocument();

    fireEvent.click(sendButton);
    expect(await screen.findByText("Configure RESEND_API_KEY")).toBeInTheDocument();

    fireEvent.click(sendButton);
    expect(
      await screen.findByText("Email provider rejected the request (HTTP 422)."),
    ).toBeInTheDocument();

    fireEvent.click(sendButton);
    expect(
      await screen.findByText(
        "The provider did not confirm delivery. Check its logs before retrying.",
      ),
    ).toBeInTheDocument();
  });

  it("blocks email customer replies in SupportPage when a contact opts out", async () => {
    stateMocks.tableResponses = {
      crm_tickets: {
        data: [
          {
            id: "ticket-1",
            ticket_number: 5,
            subject: "Invoice question",
            description: "Need confirmation",
            status: "open",
            priority: "normal",
            category: "General",
            due_at: null,
            first_response_at: null,
            resolved_at: null,
            resolution: "",
            created_at: "2026-11-28T10:00:00Z",
            created_by: "user-a",
            contact_id: "contact-1",
            assigned_team_id: null,
            crm_contacts: {
              first_name: "Asha",
              last_name: "Rao",
              email: "asha@example.test",
              opted_out: false,
              communication_preference: "phone",
            },
          },
        ],
        error: null,
      },
      crm_ticket_comments: { data: [], error: null },
      crm_ticket_responses: { data: [], error: null },
      crm_ticket_history: { data: [], error: null },
      crm_ticket_categories: { data: [], error: null },
    };

    renderWithQuery(<SupportPage />, "/app/crm/support?record=ticket-1");
    expect(
      await screen.findByText("This contact has opted out of email communication."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Write a reply to the customer"), {
      target: { value: "Hello!" },
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Email customer" })).toBeDisabled();
    });
  });

  it("loads custom lead statuses in AutomationPage and excludes confidential columns from useTravelQuotations", async () => {
    stateMocks.tableResponses = {
      crm_automation_rules: { data: [], error: null },
      crm_automation_runs: { data: [], error: null },
      organisation_memberships: { data: [], error: null },
      crm_teams: { data: [], error: null },
      crm_pipeline_stages: { data: [], error: null },
      crm_lead_statuses: {
        data: [
          { status_key: "new", label: "New" },
          { status_key: "vip_nurturing", label: "VIP Nurturing" },
        ],
        error: null,
      },
      travel_quotations: { data: [], error: null },
    };

    const { unmount } = renderWithQuery(<AutomationPage />);
    fireEvent.click(await screen.findByRole("button", { name: /New rule/i }));
    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "update_status" },
    });
    expect(await screen.findByRole("option", { name: "VIP Nurturing" })).toHaveValue(
      "vip_nurturing",
    );
    unmount();

    function TravelProbe() {
      useTravelQuotations("org-a");
      useTravelQuotationFinancials("org-a", true);
      return null;
    }
    renderWithQuery(<TravelProbe />);
    await waitFor(() => {
      const travelCall = stateMocks.selectCalls.find((c) => c.table === "travel_quotations");
      expect(travelCall).toBeDefined();
      expect(travelCall?.columns).not.toContain("internal_cost");
      expect(travelCall?.columns).not.toContain("profit_amount");
      expect(stateMocks.rpcMock).toHaveBeenCalledWith("get_travel_quotation_financials", {
        target_organisation_id: "org-a",
      });
    });
  });
});
