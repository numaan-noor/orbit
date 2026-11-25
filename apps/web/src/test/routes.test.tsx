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

  it("explains when Supabase is not configured during sign in", async () => {
    const user = userEvent.setup();
    renderAt("/auth");
    await user.type(await screen.findByLabelText("Email address"), "traveller@example.test");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Supabase is not configured");
  });

  it("shows a not-found state", async () => {
    renderAt("/nope");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
