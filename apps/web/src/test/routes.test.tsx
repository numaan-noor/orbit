import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { routes } from "@/app/router";

const renderAt = (path: string) =>
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);

describe("routes", () => {
  it("renders the landing page", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("One world");
  });

  it("keeps platform administration closed", async () => {
    renderAt("/platform-admin");
    expect(await screen.findByRole("heading", { name: "Restricted" })).toBeInTheDocument();
  });

  it("shows a not-found state", async () => {
    renderAt("/nope");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
