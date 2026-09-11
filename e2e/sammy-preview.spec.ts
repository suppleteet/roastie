import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";

test("Sammy loads real GLB, opens the actual jaw, restores bind pose and fits mobile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/sammy");
  const canvas = page.locator("canvas");
  await expect(canvas).toHaveAttribute("data-sammy-loaded", "true", { timeout: 30_000 });
  await expect.poll(async () => Number(await canvas.getAttribute("data-sammy-jaw"))).toBeLessThan(.001);
  await page.screenshot({ path: ".debug/sammy-browser-bind.png" });
  await page.getByRole("button", { name: "Inspect face", exact: true }).click();
  await page.screenshot({ path: ".debug/sammy-browser-face.png" });
  await page.getByRole("button", { name: "Silent talk cycle" }).click();
  await expect.poll(async () => Number(await canvas.getAttribute("data-sammy-jaw"))).toBeGreaterThan(.08);
  await page.screenshot({ path: ".debug/sammy-browser-talking.png" });
  await page.getByRole("button", { name: "A-pose", exact: true }).click();
  await expect.poll(async () => Number(await canvas.getAttribute("data-sammy-jaw"))).toBeLessThan(.001);
  await page.getByLabel("Wireframe", { exact: true }).check();
  await page.screenshot({ path: ".debug/sammy-browser-wireframe.png" });
  await page.getByLabel("Wireframe", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Full body", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: ".debug/sammy-browser-mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("credentialed voice playback drives Sammy's actual jaw", async ({ page }) => {
  test.skip(process.env.RUN_SAMMY_VOICE_TEST !== "1", "Opt-in: uses one short paid ElevenLabs synthesis, no microphone/camera.");
  await page.goto("/sammy");
  const canvas = page.locator("canvas");
  await expect(canvas).toHaveAttribute("data-sammy-loaded", "true", { timeout: 30_000 });
  await page.getByRole("button", { name: "Inspect face", exact: true }).click();
  const audio = page.waitForResponse(response => response.url().endsWith("/api/tts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Play voice test", exact: true }).click();
  const response = await audio;
  expect(response.ok()).toBe(true);
  await writeFile(".debug/sammy-voice-test.mp3", await response.body());
  await expect(page.getByRole("status")).toContainText("Live playback envelope", { timeout: 20_000 });
  await expect.poll(async () => Number(await canvas.getAttribute("data-sammy-jaw")), { timeout: 15_000 }).toBeGreaterThan(.15);
  await page.screenshot({ path: ".debug/sammy-browser-real-voice.png" });
  // Switching back to bind pose aborts/flushes and must not reopen the jaw.
  await page.getByRole("button", { name: "A-pose", exact: true }).click();
  await expect.poll(async () => Number(await canvas.getAttribute("data-sammy-jaw"))).toBeLessThan(.001);
});
