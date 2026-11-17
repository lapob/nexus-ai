import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// CI installs Chromium in Playwright's default cache. Keep the portable local
// cache only on the workstation, and honor an explicitly configured cache.
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
  || (!process.env.CI ? path.resolve(root, "..", ".toolchains", "playwright") : undefined);
const cli = path.join(root, "node_modules", "@playwright", "test", "cli.js");
// Firefox and WebKit join the gate when installed (e.g. `npx playwright install firefox webkit`).
const installed = browsers && fs.existsSync(browsers) ? fs.readdirSync(browsers) : [];
const extra = process.env.NEXUS_E2E_EXTRA_ENGINES
  ?? ["firefox", "webkit"].filter((engine) => installed.some((entry) => entry.startsWith(`${engine}-`))).join(",");
if (extra) console.log(`Playwright engines: chromium,${extra}`);
const result = spawnSync(process.execPath, [cli, "test", ...process.argv.slice(2)], {
  cwd: root,
  env: { ...process.env, NEXUS_E2E_EXTRA_ENGINES: extra, ...(browsers ? { PLAYWRIGHT_BROWSERS_PATH: browsers } : {}) },
  stdio: "inherit",
  windowsHide: true,
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
