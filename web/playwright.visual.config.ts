// Screenshot comparison of the web editor (npm run visual): visual/*.visual.ts against the pictures in
// visual/baseline/<platform>. Text is drawn differently on each system, so only the Linux pictures of the CI are
// committed; on Windows and macOS each developer keeps local ones (see "Screenshot comparison" in CONTRIBUTING.md).
import { defineConfig } from "@playwright/test";
import e2e from "./playwright.config";

export default defineConfig({
  ...e2e,
  testDir: "visual",
  testMatch: "*.visual.ts",
  outputDir: "test-results/visual",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,          // each test runs a server and a browser of its own
  retries: 0,                               // a picture that differs only sometimes has to be fixed, not repeated
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report/visual" }]] : "list",
  snapshotPathTemplate: "visual/baseline/{platform}/{arg}{ext}",
  // The same browser on the same system draws the same pixels: stricter than the defaults, so that a slightly
  // different grey is noticed too
  expect: { toHaveScreenshot: { threshold: 0.02, maxDiffPixels: 20 } },
  use: { ...e2e.use, viewport: { width: 1280, height: 1000 }, timezoneId: "UTC", trace: "off", actionTimeout: 10_000 },
});
