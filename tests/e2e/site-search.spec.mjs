import { expect, test } from "@playwright/test";

const dialog = (page) => page.getByRole("dialog", { name: "Cerca nel sito" });

test("la ricerca resta compatta e si usa tutta da tastiera", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "load" });
  await page.locator(".nxs-palette-trigger").click();
  const field = page.getByRole("combobox", { name: "Cerca nel sito" });
  await expect(field).toBeFocused();
  // Il pannello è alto quanto il contenuto: mai più fino in fondo allo schermo.
  expect((await dialog(page).boundingBox()).height).toBeLessThan(460);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { selected: true })).toContainText("Download");
  await field.fill("protezione");
  await expect(page.getByRole("option").first()).toContainText("Sicurezza");
  await field.fill("qwertyuiop");
  await expect(dialog(page).getByRole("status")).toHaveText("Nessun risultato");
  await page.keyboard.press("ArrowDown");
  await field.fill("protezione");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/security$/);
});

test("un tocco prima che la pagina sia attiva non va perso", async ({ page }) => {
  await page.route((url) => /\/assets\/.*\.js$/.test(url.pathname), async (route) => {
    await new Promise((done) => setTimeout(done, 1000));
    await route.continue().catch(() => {});
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "commit" });
  await page.locator(".nxs-palette-trigger").click();
  await expect(page.getByRole("combobox", { name: "Cerca nel sito" })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/security", { waitUntil: "commit" });
  const toggle = page.locator("body > button[aria-expanded]");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});

test("un tocco nell'istante in cui la pagina si attiva apre la ricerca", async ({ page }) => {
  // Il clic parte appena finisce la raccolta dei primi tocchi: l'attimo in cui poteva perdersi.
  await page.addInitScript(() => {
    let tap;
    Object.defineProperty(window, "nxsEarlyTap", { get: () => tap, set: (value) => {
      const stop = value.stop;
      tap = value;
      value.stop = () => { stop(); queueMicrotask(() => document.querySelector(".nxs-palette-trigger").click()); };
    } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "load" });
  await expect(page.getByRole("combobox", { name: "Cerca nel sito" })).toBeFocused();
});

test("dal menu del telefono la ricerca si apre, resta nello schermo e restituisce il fuoco", async ({ page }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/", { waitUntil: "load" });
    await page.getByRole("button", { name: "Apri navigazione" }).click();
    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await page.getByRole("combobox", { name: "Cerca nel sito" }).fill("voce");
    const box = await dialog(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    // Nessuna riga più larga del pannello.
    expect(await page.locator(".nxs-palette__list").evaluate((list) => list.scrollWidth - list.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Chiudi la ricerca" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Apri navigazione" })).toBeFocused();
  }
});
