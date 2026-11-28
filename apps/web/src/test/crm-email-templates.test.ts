import { describe, expect, it } from "vitest";
import {
  renderCrmEmailTemplate,
  unsupportedCrmEmailTemplateVariables,
} from "@/features/crm/email-templates";

describe("CRM email template variables", () => {
  it("renders supported variables and safely blanks missing values", () => {
    expect(
      renderCrmEmailTemplate("Hello {{ first_name }} {{last_name}}", { first_name: "Asha" }),
    ).toBe("Hello Asha ");
  });

  it("reports unknown and malformed variable names", () => {
    expect(unsupportedCrmEmailTemplateVariables("{{first_name}} {{unknown}} {{bad-name}}")).toEqual(
      ["unknown", "bad-name"],
    );
  });
});
