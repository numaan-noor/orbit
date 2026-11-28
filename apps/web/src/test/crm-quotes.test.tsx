import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QuoteInternalNotes } from "@/features/crm/quotes-page";

describe("CRM quotation print notes", () => {
  it("shows internal notes on screen while marking them for exclusion from printed PDFs", () => {
    render(<QuoteInternalNotes notes="Do not exceed the approved discount." />);

    const notes = screen.getByRole("region", { name: "Internal quote notes" });
    expect(notes).toHaveClass("print-hide");
    expect(screen.getByText("Do not exceed the approved discount.")).toBeInTheDocument();
  });

  it("omits the internal notes section when the quote has no notes", () => {
    const { container } = render(<QuoteInternalNotes notes="" />);
    expect(container).toBeEmptyDOMElement();
  });
});
