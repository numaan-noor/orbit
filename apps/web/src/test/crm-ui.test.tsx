import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@orbit/shared";

const rpcMock = vi.hoisted(() => vi.fn());
const refreshMock = vi.hoisted(() => vi.fn());
const setActiveOrganisationIdMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: rpcMock,
  },
}));

vi.mock("@/features/organisations/organisation-context", () => ({
  useOrganisations: () => ({
    activeOrganisation: { id: "org-a", name: "Organisation A" },
    memberships: [],
    setActiveOrganisationId: setActiveOrganisationIdMock,
    refresh: refreshMock,
  }),
}));

import { ModalDialog } from "@/components/ui/dialog";
import CrmSearchPage from "@/features/crm/search-page";
import Onboarding from "@/routes/onboarding";

describe("CRM UI components and navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders ModalDialog accessibly and closes on Escape or backdrop click", () => {
    const onClose = vi.fn();
    render(
      <ModalDialog open onClose={onClose} labelledBy="dialog-heading">
        <h2 id="dialog-heading">Edit lead</h2>
        <button type="button">Save</button>
      </ModalDialog>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "dialog-heading");

    fireEvent.mouseDown(screen.getByText("Edit lead"));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("presents both ORBIT Travel and ORBIT CRM during onboarding", () => {
    render(
      <MemoryRouter>
        <Onboarding />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("e.g. Valley Vista Travels"), {
      target: { value: "Valley Vista" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByText("ORBIT Travel")).toBeInTheDocument();
    expect(screen.getByText("ORBIT CRM")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("ORBIT Travel, ORBIT CRM")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open workspace/i })).toBeInTheDocument();
  });

  it("links global search results directly to their record query parameters", async () => {
    rpcMock.mockResolvedValue({
      data: [
        {
          entity_type: "lead",
          record_id: "lead-42",
          title: "Asha Rao",
          detail: "asha@example.com",
          status: "new",
          created_at: "2026-11-28T10:00:00Z",
          relevance: 0.9,
        },
        {
          entity_type: "ticket",
          record_id: "ticket-9",
          title: "Visa delay",
          detail: "Priority follow-up",
          status: "open",
          created_at: "2026-11-28T10:00:00Z",
          relevance: 0.8,
        },
      ],
      error: null,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/app/crm/search?q=Asha"]}>
          <CrmSearchPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const leadTitle = await screen.findByText("Asha Rao");
    expect(leadTitle.closest("a")).toHaveAttribute("href", `${ROUTES.crmLeads}?record=lead-42`);

    const ticketTitle = await screen.findByText("Visa delay");
    expect(ticketTitle.closest("a")).toHaveAttribute(
      "href",
      `${ROUTES.crmSupport}?record=ticket-9`,
    );
  });
});
