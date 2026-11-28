import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useCrmDashboardSummary: vi.fn(),
  useCrmEmployeePerformance: vi.fn(),
  useCrmLeads: vi.fn(),
  useCrmMembershipRole: vi.fn(),
  useCrmPipelines: vi.fn(),
  useCrmRecentActivities: vi.fn(),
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

import CrmDashboard from "@/features/crm/crm-dashboard";

describe("CRM dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("orbit-crm-dashboard-widgets:org-a", '["recent-activity"]');
    mocks.useCrmDashboardSummary.mockReturnValue({
      data: {
        leads: { total: 0, new: 0, qualified: 0, converted: 0, conversion_rate: 0, sources: [] },
        opportunities: {
          total: 0,
          open: 0,
          won: 0,
          lost: 0,
          pipeline: [],
          won_revenue: [],
          stages: [],
        },
        activities: { due_today: 0, overdue: 0, upcoming_meetings: 0 },
        teams: [],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmEmployeePerformance.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmLeads.mockReturnValue({
      data: { rows: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmMembershipRole.mockReturnValue({
      data: "crm_admin",
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmPipelines.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmRecentActivities.mockReturnValue({
      data: [
        {
          id: "activity-1",
          subject: "Quarterly planning call",
          activity_type: "call",
          starts_at: "2026-11-26T10:00:00Z",
          due_at: null,
          created_at: "2026-11-25T12:00:00Z",
          completed_at: null,
          crm_leads: [],
          crm_contacts: [{ first_name: "Asha", last_name: "Khan" }],
          crm_accounts: [],
          crm_opportunities: [],
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.useCrmSalesTrends.mockReturnValue({
      data: { average_sales_cycle_days: null, revenue_trends: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  it("shows logged customer interactions with their related contact", () => {
    render(
      <MemoryRouter>
        <CrmDashboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Recent customer activity" })).toBeInTheDocument();
    expect(screen.getByText("Quarterly planning call")).toBeInTheDocument();
    expect(screen.getByText(/Asha Khan/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute(
      "href",
      "/app/crm/calendar",
    );
  });
});
