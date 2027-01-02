import { defineConfig } from "@playwright/test";
import fs from "node:fs";

const localBrowser = process.env.NEXUS_PLAYWRIGHT_EXECUTABLE;
const launchOptions = localBrowser && fs.existsSync(localBrowser)
  ? { executablePath: localBrowser }
  : undefined;

// Cross-browser: Chromium always; Firefox and WebKit (Safari's engine) whenever their builds are installed
// (run-playwright.mjs detects them in the workstation cache). CI keeps its Chromium-only install.
const engines = ["chromium", ...String(process.env.NEXUS_E2E_EXTRA_ENGINES || "").split(",").filter((name) => name === "firefox" || name === "webkit")];

export default defineConfig({
  // Firefox and WebKit run the same motion-heavy pages noticeably slower on this machine: double budget, same checks.
  projects: engines.map((name) => ({ name, ...(name === "chromium" ? {} : { timeout: 60_000 }), use: { browserName: name, ...(name === "chromium" ? { launchOptions } : {}) } })),
  testDir: "./tests/e2e",
  outputDir: "./outputs/playwright",
  fullyParallel: false,
  workers: process.env.CI ? 2 : 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_500 },
  reporter: [
    ["line"],
    ["html", { outputFolder: "outputs/playwright-report", open: "never" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:41793",
    viewport: { width: 1280, height: 800 },
    colorScheme: "dark",
    locale: "it-IT",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 41793",
    url: "http://127.0.0.1:41793/",
    reuseExistingServer: false,
    // Cold start of the production server on this workstation can exceed a minute; the tests keep their own budgets.
    timeout: 120_000,
  },
});
