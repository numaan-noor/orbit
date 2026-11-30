import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { routes } from "@/app/router";
import { Providers } from "@/app/providers";
import userEvent from "@testing-library/user-event";

const renderAt = (path: string) =>
  render(
    <Providers>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </Providers>,
  );

describe("routes", () => {
  it("renders the landing page", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("One world");
  });

  it("keeps platform administration closed", async () => {
    renderAt("/platform-admin");
    expect(await screen.findByRole("heading", { name: "Restricted" })).toBeInTheDocument();
  });

  it("protects the application routes when no user session exists", async () => {
    renderAt("/app");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM routes when no user session exists", async () => {
    renderAt("/app/crm/leads");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM support and team administration routes", async () => {
    renderAt("/app/crm/support");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    renderAt("/app/crm/team");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM campaign reporting", async () => {
    renderAt("/app/crm/campaigns");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM product catalogue", async () => {
    renderAt("/app/crm/products");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM quotations", async () => {
    renderAt("/app/crm/quotes");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM sales orders", async () => {
    renderAt("/app/crm/orders");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM reporting", async () => {
    renderAt("/app/crm/reports");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects the CRM calendar", async () => {
    renderAt("/app/crm/calendar");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects global CRM search", async () => {
    renderAt("/app/crm/search");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM custom field settings", async () => {
    renderAt("/app/crm/custom-fields");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects CRM workflow automation settings", async () => {
    renderAt("/app/crm/automation");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects ORBIT Travel bookings", async () => {
    renderAt("/app/travel/bookings");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects ORBIT Travel customers", async () => {
    renderAt("/app/travel/customers");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects ORBIT Travel suppliers", async () => {
    renderAt("/app/travel/suppliers");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects workspace applications catalogue", async () => {
    renderAt("/app/applications");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("protects workspace organisation settings", async () => {
    renderAt("/app/organisation");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("explains when Supabase is not configured during sign in", async () => {
    const user = userEvent.setup();
    renderAt("/auth");
    await user.type(await screen.findByLabelText("Work email"), "traveller@example.test");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Supabase is not configured");
  });

  it("shows a not-found state", async () => {
    renderAt("/nope");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
