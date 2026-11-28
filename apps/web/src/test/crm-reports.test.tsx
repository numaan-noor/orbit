import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useCrmDashboardSummary: vi.fn(),
  useCrmCustomerRetention: vi.fn(),
  useCrmOperationalMetrics: vi.fn(),
  useCrmCampaignMetrics: vi.fn(),
  useCrmEmployeePerformance: vi.fn(),
  useCrmMembershipRole: vi.fn(),
  useCrmSalesTrends: vi.fn(),
}));

vi.mock("@/features/crm/crm-queries", () => mocks);
vi.mock("@/features/auth/auth-context", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@/features/organisations/organisation-context", () => ({
  useOrganisations: () => ({
    activeOrganisation: { id: "org-a", name: "Organisation A" },
    memberships: [{ organisation_id: "org-a", role: "owner" }],
  }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import ReportsPage from "@/features/crm/reports-page";

const summary = {
  leads: { total: 2, new: 1, qualified: 1, converted: 0, conversion_rate: 0, sources: [] },
  opportunities: { total: 1, open: 1, won: 0, lost: 0, pipeline: [], won_revenue: [], stages: [] },
  activities: { due_today: 0, overdue: 0, upcoming_meetings: 0 },
  teams: [],
};
const trends = {
  average_sales_cycle_days: 18.5,
  revenue_trends: [{ period: "2026-11-01", currency: "INR", revenue: 12000, deals_won: 2 }],
};
const retention = {
  customers_in_range: 2,
  returning_customers: 1,
  new_customers: 1,
  retention_rate: 50,
  order_count: 2,
  order_value_by_currency: [{ currency: "INR", amount: 32000 }],
};

describe("CRM reports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useCrmDashboardSummary.mockReturnValue({
      data: summary,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmMembershipRole.mockReturnValue({
      data: "crm_admin",
      isLoading: false,
      error: null,
    });
    mocks.useCrmSalesTrends.mockReturnValue({
      data: trends,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmCustomerRetention.mockReturnValue({
      data: retention,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmOperationalMetrics.mockReturnValue({
      data: {
        activities: {
          total: 3,
          by_type: [
            { type: "call", count: 2 },
            { type: "task", count: 1 },
          ],
        },
        tasks: {
          total: 2,
          completed: 1,
          completion_rate: 50,
          overdue_open: 1,
          average_completion_hours: 5.5,
        },
        tickets: {
          total: 2,
          by_status: [
            { status: "open", count: 1 },
            { status: "resolved", count: 1 },
          ],
          by_category: [{ category: "billing", count: 2 }],
          average_first_response_minutes: 12,
          average_resolution_hours: 3.5,
        },
        deal_aging: [
          {
            bucket: "0-30 days",
            currency: "INR",
            opportunity_count: 2,
            amount: 42000,
            weighted_amount: 8400,
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmCampaignMetrics.mockReturnValue({
      data: [
        {
          id: "campaign-a",
          name: "Winter launch",
          campaign_type: "email",
          currency: "INR",
          budget: 10000,
          actual_spend: 8000,
          status: "completed",
          leads_generated: 12,
          leads_converted: 3,
          opportunities_generated: 2,
          revenue_generated: 25000,
          roi_percent: 212.5,
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmEmployeePerformance.mockReturnValue({
      data: [
        {
          user_id: "user-a",
          name: "Asha Khan",
          leads_created: 8,
          leads_converted: 3,
          opportunities_created: 4,
          opportunities_won: 2,
          won_revenue: { INR: 24000 },
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it("shows revenue trends and sales-cycle metrics, and requests quarterly data when selected", async () => {
    render(<ReportsPage />);

    expect(screen.getByRole("heading", { name: "Won revenue trend" })).toBeInTheDocument();
    expect(screen.getByText("18.5 days")).toBeInTheDocument();
    expect(screen.getByText(/12,000/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Customer retention" })).toBeInTheDocument();
    expect(screen.getAllByText("50%")).toHaveLength(3);
    expect(screen.getByText(/32,000/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Activities and task completion" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Support cases" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Campaign performance" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Open deal aging" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Salesperson performance" })).toBeInTheDocument();
    expect(screen.getByText("Winter launch")).toBeInTheDocument();
    expect(screen.getByText("Asha Khan")).toBeInTheDocument();
    expect(screen.getByText("0-30 days")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Revenue trend interval" }), {
      target: { value: "quarter" },
    });
    await waitFor(() =>
      expect(mocks.useCrmSalesTrends).toHaveBeenLastCalledWith(
        "org-a",
        expect.any(String),
        expect.any(String),
        "quarter",
        true,
      ),
    );
  });
});
