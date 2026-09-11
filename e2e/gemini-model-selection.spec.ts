import { test, expect } from "@playwright/test";

test("new Gemini options are selectable without changing the default", async ({ page }) => {
  await page.route("**/api/prewarm-tts", (route) => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/live-token", (route) => route.fulfill({ json: { token: "test-only" } }));
  await page.goto("/");
  await page.getByTestId("build-timestamp").click();
  const selector = page.getByTestId("roast-model-select");
  await expect(selector).toHaveValue("gemini-3.6-flash");
  await expect(selector.locator('option[value="gemini-3.8-flash"]')).toHaveCount(0);
  for (const model of ["gemini-3.7-flash", "gemini-3.5-flash-lite"]) {
    await selector.selectOption(model);
    await expect(selector).toHaveValue(model);
  }
});
