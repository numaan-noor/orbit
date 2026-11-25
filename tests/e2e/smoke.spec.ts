import { expect, test } from "@playwright/test";

test("landing page renders and platform admin stays closed", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One world");
  await page.goto("/platform-admin");
  await expect(page.getByRole("heading", { name: "Restricted" })).toBeVisible();
});
