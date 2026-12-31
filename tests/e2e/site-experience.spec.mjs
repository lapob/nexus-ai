import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test('opening artwork remains pinned during reversible 3D scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const scene = page.locator('.astral-hero__scene');
  await expect(scene).toHaveCSS('position', 'sticky');
  const initial = await scene.boundingBox();
  for (const y of [180, 300, 180, 0]) {
    await page.evaluate(y => scrollTo(0, y), y);
    await page.waitForTimeout(150);
    const current = await scene.boundingBox();
    expect(Math.abs(current.y - initial.y)).toBeLessThan(2);
    if (y === 300) await page.screenshot({ path: 'qa-artifacts/hero-sticky-desktop.png' });
  }
});

test('hero entry stays separate from the introduction throughout scrolling', async ({ page }) => {
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    for (const y of [0, 200, 400, 600, 800, 1000, 600, 200]) {
      await page.evaluate(y => scrollTo(0, y), y);
      await page.waitForTimeout(100);
      // I due riquadri si toccano: mezzo pixel copre l'arrotondamento dei decimali di Firefox.
      expect(await page.evaluate(() => document.querySelector('.hero-entry .primary-button').getBoundingClientRect().bottom - document.querySelector('.hero-intro').getBoundingClientRect().top)).toBeLessThan(.5);
    }
    await expect(page.locator('.hero-entry').getByRole('link', { name: 'Crea la tua AI' })).toHaveCount(1);
  }
});

/** The test browser has no graphics card: these pages are told there is one, to see the full motion. */
const withGraphicsCard = (context, renderer = "Test graphics card") => context.addInitScript((renderer) => {
  for (const kind of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
    if (!kind) continue;
    const read = kind.prototype.getParameter;
    kind.prototype.getParameter = function (name) { return name === 37446 || name === this.RENDERER ? renderer : read.call(this, name); };
  }
}, renderer);

const publicRoutes = ["/", "/desktop", "/downloads", "/security", "/status", "/privacy", "/terms", "/novita", "/misure"];
const responsiveRoutes = [...publicRoutes, "/maintenance", "/percorso-che-non-esiste"];

test("fast scroll reversals retain one field and recover the current chapter",async({page})=>{
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    const canvas=page.locator('.nxs-cosmic-field');
    await expect(canvas).toHaveCount(1);
    await page.evaluate(()=>{window.__originalField=document.querySelector('.nxs-cosmic-field')});
    for(const ratio of [.85,.1,.6,0,.4]){
      await page.evaluate(r=>scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*r,behavior:'instant'}),ratio);
      await page.waitForTimeout(80);
    }
    await expect.poll(()=>canvas.evaluate(el=>Math.abs(Number(el.dataset.sceneProgress)-Number(el.dataset.sceneTarget)))).toBeLessThan(.12);
    expect(await page.evaluate(()=>window.__originalField===document.querySelector('.nxs-cosmic-field'))).toBe(true);
    await expect(canvas).toHaveCount(1);
  }
});

test("no veil or blur sits behind the words, on desktop and mobile", async ({page}) => {
  for(const width of [1440,390]) {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    await page.locator('#vision').scrollIntoViewIfNeeded();
    await expect(page.locator('#vision')).toHaveClass(/nxs-in-view/);
    await page.waitForTimeout(2000);
    const veils=await page.evaluate(()=>[...document.querySelectorAll('main *, body > div')].flatMap(el=>[null,'::before','::after'].flatMap(part=>{
      const style=getComputedStyle(el,part);
      const blurred=(style.backdropFilter||style.webkitBackdropFilter||'none')!=='none';
      const shaded=part && el.matches('h1,h2,p,.narrative-app-copy,.presence-copy,.one-nexus-copy') && style.content!=='none' && style.backgroundImage!=='none';
      return blurred||shaded ? [`${el.tagName}.${el.className}${part||''}`] : [];
    })));
    expect(veils).toEqual([]);
    await expect(page.locator('#site-content')).toHaveCSS('mix-blend-mode','normal');
    await page.screenshot({path:`outputs/reading-${width}.png`});
    if(width===390) {
      const reserved=await page.locator('#vision').evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom));
      // Spazio per la forma di particelle, senza lasciare mezzo schermo vuoto sotto il testo.
      expect(reserved).toBeGreaterThan(150);
      expect(reserved).toBeLessThan(260);
    }
  }
});

test("all public and operational pages render without horizontal overflow or oversized headings", async ({ page }) => {
  for (const route of responsiveRoutes) {
    const response = await page.goto(route, { waitUntil: "load" });
    expect(response, `${route} must return a document`).not.toBeNull();
    if (route === "/percorso-che-non-esiste") expect(response.status()).toBe(404);
    else expect(response.status(), `${route} must render`).toBeLessThan(400);

    const layout = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      h1Sizes: [...document.querySelectorAll("h1")].map((heading) => Number.parseFloat(getComputedStyle(heading).fontSize)),
      h2Sizes: [...document.querySelectorAll("h2")].map((heading) => Number.parseFloat(getComputedStyle(heading).fontSize)),
    }));

    expect(layout.scrollWidth, `${route} must not overflow horizontally`).toBeLessThanOrEqual(layout.clientWidth + 1);
    expect(Math.max(0, ...layout.h1Sizes), `${route} h1 must stay compact`).toBeLessThanOrEqual(80);
    expect(Math.max(0, ...layout.h2Sizes), `${route} h2 must stay compact`).toBeLessThanOrEqual(64);
    await page.waitForTimeout(75);
  }
});

test("the homepage loads real product captures without CSP or runtime errors", async ({ page }) => {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator(".app-card-visual").first().scrollIntoViewIfNeeded();
  // The PC client uses its real capture; the shared field flows behind it as a bridge current.
  await expect(page.locator("a[href='/android']")).toHaveCount(0);
  await expect(page.locator(".app-card-visual.desktop img")).toHaveCount(1);
  await expect(page.locator(".app-card[data-cosmic-form='laptop']")).toHaveCount(1);
  // Lazy captures: Firefox and WebKit start loading closer to the viewport than Chromium, so wait for the decode.
  await expect.poll(() => page.locator(".app-card-visual img").evaluateAll((images) =>
    images.every((image) => image.complete && image.naturalWidth > 0 && image.naturalHeight > 0)), { timeout: 7_500 }).toBe(true);
  expect(errors).toEqual([]);
});

test("real PC captures use precise hover targets", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/", { waitUntil: "load" });

  const showcase = page.locator(".one-nexus");
  await showcase.scrollIntoViewIfNeeded();
  const desktopFrame = showcase.locator(".product-mockup--real.desktop .device-frame");
  await expect(desktopFrame.locator("canvas")).toHaveCount(0);
  await expect(desktopFrame.locator("img")).toHaveAttribute("src", "/products/desktop-home.webp");
  const frameBox = await desktopFrame.boundingBox();
  expect(frameBox).not.toBeNull();

  await page.mouse.move(4, 4);
  await page.waitForTimeout(520);
  expect(await desktopFrame.evaluate((frame) => new DOMMatrix(getComputedStyle(frame).transform).m42)).toBeCloseTo(0, 1);

  await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + frameBox.height / 2);
  await page.waitForTimeout(520);
  expect(await desktopFrame.evaluate((frame) => new DOMMatrix(getComputedStyle(frame).transform).m42)).toBeLessThan(-3);

  const desktopCardScreen = page.locator(".app-card-visual.desktop .app-card-visual__screen");
  // Finish scrolling before measuring a hover target; smooth page scroll can move it after hover.
  await desktopCardScreen.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const cardScreenBox = await desktopCardScreen.boundingBox();
  expect(cardScreenBox).not.toBeNull();
  await page.mouse.move(cardScreenBox.x - 8, cardScreenBox.y + cardScreenBox.height / 2);
  await page.waitForTimeout(460);
  expect(await desktopCardScreen.evaluate((screen) => new DOMMatrix(getComputedStyle(screen).transform).m42)).toBeCloseTo(0, 1);
  await desktopCardScreen.hover();
  await page.waitForTimeout(460);
  // Under a loaded machine a late layout shift can move the card from under the pointer: re-hover while polling.
  await expect.poll(async () => {
    await desktopCardScreen.hover();
    return desktopCardScreen.evaluate((screen) => new DOMMatrix(getComputedStyle(screen).transform).m42);
  }).toBeLessThan(-3);
});

test("the PC image follows its copy without a retired mobile frame gap", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    const gap = await page.locator(".narrative-apps .app-card").evaluate(card => {
      const copy = card.querySelector(".narrative-app-copy").getBoundingClientRect();
      const image = card.querySelector(".app-card-visual__screen").getBoundingClientRect();
      return image.top - copy.bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(16);
    expect(gap).toBeLessThanOrEqual(40);
  }
});

test("core routes pass automated WCAG A/AA checks", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const route of publicRoutes) {
    await page.goto(route, { waitUntil: "load" });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations, `${route}: ${results.violations.map((violation) => violation.id).join(", ")}`).toEqual([]);
  }
});

test("the mobile navigation is icon-only, fullscreen and keyboard safe at every supported width", async ({ browser }) => {
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 900, height: 768 },
  ]) {
    const context = await browser.newContext({ viewport, colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const toggle = page.getByRole("button", { name: "Apri navigazione" });
    await expect(toggle).toBeVisible();
    expect((await toggle.textContent())?.trim()).toBe("");
    const toggleBox = await toggle.boundingBox();
    expect(toggleBox?.width).toBeGreaterThanOrEqual(44);
    expect(toggleBox?.height).toBeGreaterThanOrEqual(44);

    await toggle.click();
    const navigation = page.getByRole("navigation", { name: "Navigazione principale" });
    await expect(navigation).toBeVisible();
    await navigation.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    await expect(page.getByRole("button", { name: "Chiudi navigazione" })).toHaveAttribute("aria-expanded", "true");

    const state = await page.evaluate(() => {
      const nav = document.getElementById("main-navigation");
      const content = document.getElementById("site-content");
      const rect = nav?.getBoundingClientRect();
      return {
        bodyOverflow: getComputedStyle(document.body).overflow,
        inert: content?.hasAttribute("inert"),
        hidden: content?.getAttribute("aria-hidden"),
        rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        linkSizes: [...(nav?.querySelectorAll("a") ?? [])].map((link) => Number.parseFloat(getComputedStyle(link).fontSize)),
      };
    });

    expect(state.bodyOverflow).toBe("hidden");
    expect(state.inert).toBe(true);
    expect(state.hidden).toBe("true");
    expect(state.rect?.x).toBeCloseTo(0, 0);
    expect(state.rect?.y).toBeCloseTo(0, 0);
    expect(state.rect?.width).toBeCloseTo(viewport.width, 0);
    expect(state.rect?.height).toBeCloseTo(viewport.height, 0);
    expect(Math.max(...state.linkSizes)).toBeLessThanOrEqual(38);
    const linkLayout = await navigation.locator("a").first().evaluate((link) => ({
      columns: getComputedStyle(link).gridTemplateColumns.split(" ").filter(Boolean).length,
      icon: getComputedStyle(link.querySelector(".nxs-nav__icon")).display,
      wraps: link.scrollHeight > link.clientHeight + 1,
    }));
    expect(linkLayout.columns).toBe(3);
    // La ricerca è raggiungibile anche dal telefono.
    await expect(navigation.getByRole("button", { name: "Cerca", exact: true })).toBeVisible();
    expect(linkLayout.icon).toBe("grid");
    expect(linkLayout.wraps).toBe(false);

    await page.keyboard.press("Escape");
    await expect(navigation).toBeHidden();
    await expect(page.getByRole("button", { name: "Apri navigazione" })).toBeFocused();
    await context.close();
  }
});

test("desktop navigation stays stable while scrolling and adapts to zoom", async ({ browser }) => {
  for (const width of [1920, 1536, 1280, 960]) {
    const context = await browser.newContext({viewport:{width,height:900}, colorScheme:"dark"});
    const page = await context.newPage();
    await page.goto("/desktop");
    const header = page.locator(".nxs-desktop-header");
    await expect(header).toBeVisible();
    await expect(page.locator(".nxs-menu-toggle")).toBeHidden();
    await expect(page.locator("#main-navigation")).toBeHidden();
    const box = await header.boundingBox();
    expect(box.x).toBe(0);
    expect(box.width).toBeLessThanOrEqual(width);
    await expect(header.getByRole("link", {name:"PC",exact:true})).toHaveAttribute("aria-current","page");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    expect(await header.boundingBox()).toEqual(box);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.setViewportSize({width:390,height:844});
    await expect(header).toBeHidden();
    await page.locator(".nxs-menu-toggle").click();
    await expect(page.locator("#site-content")).toHaveAttribute("inert","");
    await page.setViewportSize({width:1280,height:900});
    await expect(page.locator("#site-content")).not.toHaveAttribute("inert","");
    await context.close();
  }
});

test("product pages use real accessible app captures without hydration flashes", async ({ page }) => {
  for (const product of [
    { route: "/desktop", image: "desktop-home.webp", alt: /schermata principale.*PC/i },
  ]) {
    await page.goto(product.route, { waitUntil: "domcontentloaded" });
    const hero = page.locator(".product-hero");
    const image = page.locator(`img[src*="${product.image}"]`).first();
    await expect(hero).toBeVisible();
    await expect(image).toHaveAttribute("alt", product.alt);
    await page.waitForTimeout(120);
    expect(Number.parseFloat(await hero.evaluate((element) => getComputedStyle(element).opacity))).toBe(1);
  }
});

test("every mobile navigation destination opens and marks the current page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const destination of [
    { label: "PC", href: "/desktop" },
    { label: "Sicurezza", href: "/security" },
    { label: "Stato", href: "/status" },
    { label: "Download", href: "/downloads" },
  ]) {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Apri navigazione" }).click();
    await page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link", { name: destination.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${destination.href.replace("/", "\\/")}$`));
    await page.getByRole("button", { name: "Apri navigazione" }).click();
    await expect(page.getByRole("link", { name: destination.label, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("the fullscreen overlay remains coherent across breakpoints and honors reduced motion", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 900, height: 768 }, reducedMotion: "reduce", colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Apri navigazione" }).click();

  const transitionSeconds = await page.locator("#main-navigation").evaluate((nav) => getComputedStyle(nav).transitionDuration
    .split(",")
    .map((value) => value.trim().endsWith("ms") ? Number.parseFloat(value) / 1000 : Number.parseFloat(value)));
  expect(Math.max(...transitionSeconds)).toBeLessThanOrEqual(.02);

  const ambientMotionSeconds = await page.locator(".app-orb span, .presence-grid article > i").evaluateAll((elements) => elements.flatMap((element) => getComputedStyle(element).animationDuration
    .split(",")
    .map((value) => value.trim().endsWith("ms") ? Number.parseFloat(value) / 1000 : Number.parseFloat(value))));
  expect(Math.max(0, ...ambientMotionSeconds)).toBeLessThanOrEqual(.02);

  await page.setViewportSize({ width: 1025, height: 768 });
  await expect(page.locator("#main-navigation")).not.toHaveClass(/is-open/);
  await expect(page.locator(".nxs-menu-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".nxs-desktop-header")).toBeVisible();
  await context.close();
});

test("motion quality adapts without exposing hardware details in the interface", async ({ browser }) => {
  for (const profile of [
    { expected: "lite", cores: 2, memory: 2, saveData: true, effectiveType: "2g" },
    { expected: "balanced", cores: 8, memory: 8, saveData: false, effectiveType: "4g" },
    { expected: "ultra", cores: 16, memory: 16, saveData: false, effectiveType: "4g" },
    // A strong processor without a graphics card: the ornaments give way.
    { expected: "lite", cores: 16, memory: 16, saveData: false, effectiveType: "4g", renderer: "Software renderer" },
  ]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
    await withGraphicsCard(context, profile.renderer);
    await context.addInitScript((capability) => {
      Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => capability.cores });
      Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => capability.memory });
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        get: () => ({ saveData: capability.saveData, effectiveType: capability.effectiveType }),
      });
    }, profile);
    const page = await context.newPage();
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator("html")).toHaveClass(new RegExp(`nxs-motion-${profile.expected}`));
    await expect(page.locator("html")).toHaveAttribute("data-motion-tier", profile.expected);
    await expect(page.locator("body")).not.toContainText(/hardwareConcurrency|deviceMemory|motion tier/i);
    await context.close();
  }
});

test("homepage sections reveal on scroll through the shared motion runtime", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark", reducedMotion: "no-preference" });
  await withGraphicsCard(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => 8 });
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => 8 });
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      get: () => ({ saveData: false, effectiveType: "4g" }),
    });
  });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "load" });

  // Each line enters with the scroll and plays back when scrolling up; nothing is ever blurred.
  const line = page.locator(".presence-copy h2");
  const read = () => line.evaluate((element) => { const style = getComputedStyle(element); return { opacity: Number.parseFloat(style.opacity), y: style.transform === "none" ? 0 : new DOMMatrix(style.transform).m42, filter: style.filter }; });
  const place = (share) => line.evaluate((element, share) => scrollTo({ top: element.closest(".presence-copy").getBoundingClientRect().top + scrollY - innerHeight * share, behavior: "instant" }), share);
  await place(1.05);
  await expect.poll(async () => (await read()).opacity).toBeLessThan(.01);
  expect((await read()).y).toBeGreaterThan(20);
  await place(.8);
  await expect.poll(async () => { const { opacity } = await read(); return opacity > .02 && opacity < .98; }).toBe(true);
  expect((await read()).filter).toBe("none");
  await place(.4);
  await expect.poll(read).toEqual({ opacity: 1, y: 0, filter: "none" });
  await place(1.05);
  await expect.poll(async () => (await read()).opacity).toBeLessThan(.01);
  await place(.4);
  await expect.poll(async () => Number.parseFloat(await page.locator("html").evaluate((element) => getComputedStyle(element).getPropertyValue("--nxs-scroll")))).toBeGreaterThan(0);

  const progress = Number.parseFloat(await page.locator("html").evaluate((element) => getComputedStyle(element).getPropertyValue("--nxs-scroll")));
  expect(progress).toBeGreaterThan(0);
  await context.close();
});

test("ambient motion only runs while its surface is near the viewport", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark", reducedMotion: "no-preference" });
  await withGraphicsCard(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => 8 });
    Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => 8 });
  });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "load" });

  const hero = page.locator(".hero");
  await expect(hero).toHaveClass(/nxs-ambient-active/);
  const core = page.locator(".nxs-cosmic-field");
  await expect(core).toHaveAttribute("data-particles", /\d+/);
  // Lettering precedes the field: its entrance is observed as it really advances.
  const drawn = async () => Number(await core.getAttribute("data-draws"));
  await expect.poll(async () => Number(await core.getAttribute("data-arrival"))).toBeGreaterThan(.05);

  const surface = page.locator(".presence-system");

  await expect(surface).not.toHaveClass(/nxs-ambient-active/);

  await surface.scrollIntoViewIfNeeded();
  await expect(hero).not.toHaveClass(/nxs-ambient-active/);
  await page.waitForTimeout(150);
  const before = await drawn();
  await expect.poll(drawn).toBeGreaterThan(before);
  await expect(surface).toHaveClass(/nxs-ambient-active/);
  await context.close();
});

test("astral hero reserves separate space for text at mobile, tablet and desktop sizes", async ({ page }) => {
  for (const width of [320, 390, 768, 900, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator(".hero-product-name")).toBeVisible();
    await page.waitForTimeout(800);
    const intro = await page.locator(".hero-intro").boundingBox();
    const core = await page.locator(".home-neural-core").boundingBox();
    if (width <= 800) expect(core.y + core.height).toBeLessThanOrEqual(intro.y + 1);
    else expect(core.y + core.height).toBeLessThanOrEqual(intro.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.locator(".premium-footer").scrollIntoViewIfNeeded();
    await expect(page.locator(".premium-footer canvas")).toHaveCount(0);
  }
});

test("the homepage routes to the single live AI and local performance metrics never transmit", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/", { waitUntil: "load" });

  const aiLinks = page.getByRole("link", { name: /NexusNXS AI/i });
  await expect(aiLinks.first()).toHaveAttribute("href", "https://ai.nexusnxs.com");
  await expect(page.locator(".core-demo")).toHaveCount(0);
  await expect(page.getByText(/demo resta locale nel browser/i)).toHaveCount(0);

  await page.goto("/status", { waitUntil: "load" });
  const metrics = page.locator(".client-performance");
  await expect(metrics).toBeVisible();
  await expect(metrics).toContainText("Privacy intatta");
  expect(requests.some((url) => /vitals|analytics|telemetry/iu.test(url))).toBe(false);
});

test("reduced motion keeps every reveal target immediately readable", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "load" });

  const targets = page.locator(".reveal");
  await expect(targets.first()).toHaveClass(/nxs-in-view/);
  const states = await targets.evaluateAll((elements) => elements.map((element) => ({
    opacity: Number.parseFloat(getComputedStyle(element).opacity),
    transform: getComputedStyle(element).transform,
  })));
  expect(states.every(({ opacity, transform }) => opacity === 1 && transform === "none")).toBe(true);
  await context.close();
});

test("mobile status and security surfaces stay bounded around the floating controls", async ({ browser, browserName }) => {
  test.slow(browserName !== "chromium", "six fresh contexts with full motion are slower in Firefox and WebKit");
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 592, height: 960 },
  ]) {
    const context = await browser.newContext({ viewport, colorScheme: "dark", reducedMotion: "no-preference" });
    await withGraphicsCard(context);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => 8 });
      Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => 8 });
      Object.defineProperty(navigator, "connection", {
        configurable: true,
        get: () => ({ saveData: false, effectiveType: "4g" }),
      });
    });
    const page = await context.newPage();

    for (const route of ["/security", "/status"]) {
      await page.goto(route, { waitUntil: "load" });
      const geometry = await page.evaluate(() => {
        const brand = document.querySelector(".nxs-floating-brand")?.getBoundingClientRect();
        const menu = document.querySelector(".nxs-menu-toggle")?.getBoundingClientRect();
        const firstSection = document.querySelector(".inner-page > section:first-child")?.getBoundingClientRect();
        const bounded = [...document.querySelectorAll(".trust-seal, .trust-seal span, .service-list > div")]
          .map((element) => element.getBoundingClientRect())
          .every((rect) => rect.left >= -1 && rect.right <= document.documentElement.clientWidth + 1);
        return {
          floatingControls: [brand, menu].every((rect) => rect && rect.top >= 0 && rect.bottom <= innerHeight),
          firstSectionTop: firstSection?.top ?? -1,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          bounded,
        };
      });

      expect(geometry.firstSectionTop, `${route} must begin at the viewport top`).toBeGreaterThanOrEqual(0);
      expect(geometry.floatingControls, `${route} floating controls must remain in the viewport`).toBe(true);
      expect(geometry.scrollWidth, `${route} must not overflow`).toBeLessThanOrEqual(geometry.clientWidth + 1);
      expect(geometry.bounded, `${route} mobile content must remain bounded`).toBe(true);
    }

    await page.goto("/security", { waitUntil: "load" });
    await expect(page.locator("html")).toHaveClass(/nxs-motion-balanced/);
    const seal = page.locator(".trust-seal");
    await expect(seal).toBeVisible();
    await seal.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(seal).toHaveClass(/nxs-ambient-active/);
    const sealMotion = await seal.evaluate((element) => getComputedStyle(element).animationName);
    expect(sealMotion).toContain("nxs-trust-breathe");
    await context.close();
  }
});

test("the product title enters once and plans no longer appear", async ({page}) => {
  await page.setViewportSize({width:1440,height:1000});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const letters=page.locator(".hero-letter");
  await expect(letters).toHaveCount(8);
  await expect.poll(() => letters.evaluateAll(nodes => nodes.every(n => getComputedStyle(n).opacity === "1"))).toBe(true);
  await expect(page.locator('a[href="/pricing"]')).toHaveCount(0);
  await page.goto("/pricing");
  await expect(page).toHaveURL(/\/downloads$/);
});

test("a single background stays continuous on the internal pages", async ({page}) => {
  for (const route of ["/status", "/desktop", "/downloads", "/security"]) {
    await page.goto(route);
    await expect(page.locator('.nxs-cosmic-field')).toHaveCount(1);
    const backgrounds = await page.locator('main.inner-page > section').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).backgroundColor));
    expect(backgrounds.every(color => color === 'rgba(0, 0, 0, 0)'), route).toBe(true);
    await page.mouse.wheel(0, 650);
    await expect(page.locator('.nxs-cosmic-field')).toBeVisible();
  }
});

test("the continuous field moves particles locally without scaling the interface", async ({page}) => {
  await page.goto('/');
  const core = page.locator('.nxs-cosmic-field');
  await expect(core).toHaveAttribute('data-particles', /\d+/);
  const before = await core.boundingBox();
  const scene = page.locator('.astral-interlude').first();
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveCSS('cursor', 'grab');
  await expect(core).toHaveAttribute('data-background-particles', /\d+/);
  const backgroundCount = await core.getAttribute('data-background-particles');
  await page.mouse.move(20,before.height*.5);
  await page.mouse.down();
  await page.mouse.move(45,before.height*.55);
  await expect(page.locator('html')).not.toHaveClass(/nxs-field-dragging/);
  await page.mouse.up();
  await expect(core).toHaveAttribute('data-arrival','1.000',{timeout:15000});
  await page.mouse.move(before.width*.54,before.height*.5);
  await page.mouse.move(before.width*.54+6,before.height*.5+2,{steps:3});
  // Sotto carico (motore AI in avvio sullo stesso PC) i fotogrammi rallentano: si attende la condizione, mai un tempo fisso.
  await expect.poll(async()=>Number(await core.getAttribute('data-max-drift')),{timeout:12000}).toBeGreaterThan(.5);
  expect(await core.boundingBox()).toEqual(before);
  // Il gesto parte solo da un granello: si prova qualche punto della figura, come farebbe una persona.
  const stage = await scene.boundingBox();
  let grabbed = null;
  for (const [x, y] of [.5, .6, .7, .8, .4, .3].flatMap((y) => [.4, .45, .5, .55, .6].map((x) => [x, y]))) {
    await page.mouse.move(stage.x + stage.width * x, stage.y + stage.height * y);
    await page.mouse.down();
    if (await page.evaluate(() => document.documentElement.classList.contains('nxs-field-dragging'))) { grabbed = [x, y]; break; }
    await page.mouse.up();
  }
  expect(grabbed, 'la figura si afferra').not.toBeNull();
  await page.evaluate(() => {
    window.nxsGesturePeak = 0;
    window.nxsGestureSampling = true;
    const sample = () => {
      window.nxsGesturePeak = Math.max(window.nxsGesturePeak, Number(document.querySelector('.nxs-cosmic-field').dataset.maxDrift));
      if (window.nxsGestureSampling) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await expect(page.locator('html')).toHaveClass(/nxs-field-dragging/);
  await page.mouse.move(before.x + before.width * .65, before.y + before.height * .57, {steps:24});
  await expect(page.locator('html')).toHaveClass(/nxs-field-dragging/);
  await page.screenshot({ path: 'outputs/particles-during-stroke.png' });
  await expect.poll(()=>page.evaluate(()=>window.nxsGesturePeak),{timeout:12000}).toBeGreaterThan(3);
  await expect.poll(async()=>(await core.getAttribute('data-rotation')).split(',').some(v => Math.abs(Number(v)) > .01),{timeout:12000}).toBe(true);
  await page.evaluate(()=>{window.nxsGestureSampling=false;});
  await page.mouse.up();
  await expect(page.locator('html')).not.toHaveClass(/nxs-field-dragging/);
  await page.mouse.move(0,0);
  await expect.poll(async () => Number(await core.getAttribute('data-max-drift')), {timeout:12000}).toBeLessThan(1);
  await expect.poll(async () => Math.max(...(await core.getAttribute('data-rotation')).split(',').map(v=>Math.abs(Number(v)))), {timeout:12000}).toBeLessThan(.01);
  expect(await core.boundingBox()).toEqual(before);
  expect(await core.getAttribute('data-background-particles')).toBe(backgroundCount);
  await page.screenshot({ path: 'outputs/particles-settled.png' });
});

test("real desktop image zoom is centered and keyboard dismissible", async ({page}) => {
  for (const viewport of [{width:1440,height:1000},{width:960,height:720},{width:844,height:390},{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    for (const device of ['desktop']) {
      const trigger=page.locator('.app-card-visual.'+device+' .product-image-open');
      await trigger.click();
      const dialog=page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const box=await dialog.boundingBox();
      expect(Math.abs(box.x+box.width/2-viewport.width/2)).toBeLessThan(2);
      expect(Math.abs(box.y+box.height/2-viewport.height/2)).toBeLessThan(2);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});


test("both home actions center the complete text and icon group", async ({page}) => {
  for (const width of [320,360,390,768,960,1440,1920]) {
    await page.setViewportSize({width,height:844});
    await page.goto('/');
    await expect(page.locator('.nxs-cosmic-field')).toHaveAttribute('data-particles', /\d+/);
    await page.evaluate(()=>document.fonts.ready);
    for (const top of [0,200,500]) {
      await page.evaluate(top=>scrollTo({top,behavior:'instant'}),top);
      const result=await page.locator('.hero-actions a').evaluate(el=>{
        const text=el.querySelector('.hero-action-label').getBoundingClientRect(), arrow=el.querySelector('.hero-action-arrow').getBoundingClientRect();
        return {delta:Math.abs((text.left+arrow.right)/2-document.documentElement.clientWidth/2),gap:arrow.left-text.right,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      expect(result.delta, JSON.stringify({width,top,result})).toBeLessThan(2);
      expect(result.gap).toBeGreaterThan(6);
      expect(result.overflow).toBe(false);
      const primary = await page.locator('.hero-entry .primary-button').evaluate(el=>{
        const text=el.querySelector('span').getBoundingClientRect(),icon=el.querySelector('svg').getBoundingClientRect(),button=el.getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(el.querySelector('span'));
        return {text:Math.abs((text.left+icon.right)/2-document.documentElement.clientWidth/2),button:Math.abs(button.x+button.width/2-document.documentElement.clientWidth/2),lines:range.getClientRects().length,verticalAlignment:Math.abs(text.y+text.height/2-icon.y-icon.height/2)};
      });
      expect(primary.text,JSON.stringify({width,top,primary})).toBeLessThan(2);
      expect(primary.button).toBeLessThan(2);
      expect(primary.lines,JSON.stringify({width,top,primary})).toBe(1);
      expect(primary.verticalAlignment).toBeLessThan(2);
    }
  }
});


test("returning to the hero retains the completed form",async({page})=>{
  await page.goto('/');
  const canvas=page.locator('.nxs-cosmic-field');
  await expect(canvas).toHaveAttribute('data-arrival','1.000',{timeout:18000});
  for(const top of [2500,5000]){
    await page.evaluate(top=>scrollTo({top,behavior:'instant'}),top);
    await page.waitForTimeout(400);
    await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
    await expect(canvas).toHaveAttribute('data-scene-progress','0.000');
    await expect(canvas).toHaveAttribute('data-arrival','1.000');
    await page.waitForTimeout(500);
    await expect(canvas).toHaveAttribute('data-arrival','1.000');
  }
});


test("reduced motion preserves painted particles through layout resize scroll and preference changes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "networkidle" });
  const field = page.locator(".nxs-cosmic-field");
  const painted = () => field.evaluate(canvas => {
    const copy = document.createElement("canvas");
    copy.width = canvas.width; copy.height = canvas.height;
    const ink = copy.getContext("2d");
    ink.drawImage(canvas, 0, 0);
    const pixels = ink.getImageData(0, 0, copy.width, copy.height).data;
    let visible = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) visible++;
    return visible;
  });
  await expect.poll(painted).toBeGreaterThan(500);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(painted).toBeGreaterThan(500);
    await page.locator("#apps").evaluate(el => el.scrollIntoView({ behavior: "instant" }));
    await expect.poll(painted).toBeGreaterThan(500);
  }
  await page.waitForTimeout(250);
  const paused = Number(await field.getAttribute("data-draws"));
  await page.waitForTimeout(150);
  expect(Number(await field.getAttribute("data-draws"))).toBe(paused);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(async () => Number(await field.getAttribute("data-draws"))).toBeGreaterThan(paused + 3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(200);
  const settled = Number(await field.getAttribute("data-draws"));
  await page.waitForTimeout(150);
  expect(Number(await field.getAttribute("data-draws"))).toBe(settled);
  expect(await painted()).toBeGreaterThan(500);
});

test("the hero core breathes apart and back together, and stays composed with reduced motion", async ({ page }) => {
  await page.goto("/");
  const field = page.locator(".nxs-cosmic-field");
  await expect(field).toHaveAttribute("data-arrival", "1.000", { timeout: 18000 });
  // A whole breath lasts ~14 s: within one cycle the core loosens and gathers again.
  await expect.poll(async () => Math.abs(Number(await field.getAttribute("data-core-breath"))), { timeout: 20000, intervals: [250] }).toBeGreaterThan(.5);
  const breaths = new Set();
  // Sample past the longest hold (~4.7 s composed) so the global breath must move.
  for (let i = 0; i < 14; i++) { breaths.add(await field.getAttribute("data-core-breath")); await page.waitForTimeout(450); }
  expect(breaths.size).toBeGreaterThan(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  expect(Math.abs(Number(await field.getAttribute("data-core-breath")))).toBe(0);
});

test("reloading and scrolling at once never composes the form in a single frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "load" });
  const field = page.locator(".nxs-cosmic-field");
  await expect(field).toHaveAttribute("data-arrival", /\d/);
  await page.evaluate(() => {
    window.nxsArrivalTrace = [];
    const sample = (t) => { window.nxsArrivalTrace.push([t, Number(document.querySelector(".nxs-cosmic-field").dataset.arrival)]); if (window.nxsArrivalTrace.length < 600) requestAnimationFrame(sample); };
    requestAnimationFrame(sample);
  });
  // Several chapters at once, like a fast wheel right after the reload.
  await page.evaluate(async () => { for (let y = 0; y <= 2600; y += 90) { scrollTo(0, y); await new Promise(r => setTimeout(r, 16)); } });
  // The contract is smoothness (rate checked below), not total duration: a loaded machine may need longer to finish.
  await expect(field).toHaveAttribute("data-arrival", "1.000", { timeout: 15_000 });
  const trace = await page.evaluate(() => window.nxsArrivalTrace);
  let fastest = 0;
  for (let i = 1; i < trace.length; i++) fastest = Math.max(fastest, (trace[i][1] - trace[i - 1][1]) / Math.max(4, trace[i][0] - trace[i - 1][0]) * 1000);
  // Before the fix the entrance jumped to 1 in one frame (~60/s); now it hurries smoothly (≈0.6/s).
  expect(fastest).toBeLessThan(4);
});

test("?nxs-still renders one deterministic, frozen frame for visual tests", async ({ browser, browserName }) => {
  // Runs on every engine. Chromium (where the visual baselines live) must be pixel-identical between loads; Firefox and
  // WebKit may anti-alias canvas edges differently from one load to the next, so there the frame must match within
  // 0.1% of pixels (measured: 0.000% on both): the scene, the frozen clock and the absence of redraws are the same contract.
  const frames = [];
  for (let pass = 0; pass < 2; pass++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(pass ? "/?nxs-qa-time=2" : "/?nxs-still=2", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveClass(/nxs-still/);
    const field = page.locator(".nxs-cosmic-field");
    await expect(field).toHaveAttribute("data-qa", "ready");
    await expect(field).toHaveAttribute("data-arrival", "1.000");
    // Instant: Firefox's smooth scroll keeps emitting scroll frames well past 400 ms.
    await page.evaluate(() => scrollTo({ top: innerHeight * 1.4, behavior: "instant" }));
    await page.waitForTimeout(400);
    const draws = await field.getAttribute("data-draws");
    await page.waitForTimeout(600);
    // At rest nothing redraws: the clock is frozen.
    expect(await field.getAttribute("data-draws")).toBe(draws);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".primary-button")).transitionDuration)).toBe("0s");
    frames.push(await page.evaluate(() => document.querySelector(".nxs-cosmic-field").toDataURL()));
    await context.close();
  }
  if (browserName === "chromium") { expect(frames[0] === frames[1]).toBe(true); return; }
  // Compare the two frames pixel by pixel in a fresh page: share of pixels that differ visibly (> 24 of 255 on any channel).
  const context = await browser.newContext();
  const page = await context.newPage();
  const diff = await page.evaluate(async ([a, b]) => {
    const load = (src) => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = src; });
    const [first, second] = await Promise.all([load(a), load(b)]);
    const read = (image) => { const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height; const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, image.width, image.height).data; };
    const x = read(first); const y = read(second);
    let visible = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]), Math.abs(x[i + 3] - y[i + 3])) > 24) visible += 1;
    return { sameSize: first.width === second.width && first.height === second.height, share: visible / (x.length / 4) };
  }, frames);
  await context.close();
  console.log(`${browserName} still-frame difference: ${(diff.share * 100).toFixed(3)}% of pixels`);
  expect(diff.sameSize).toBe(true);
  expect(diff.share).toBeLessThan(0.001);
});

test("every route passes WCAG 2.2 AA and best-practice checks on a phone, with motion on", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  for (const route of publicRoutes) {
    await page.goto(route, { waitUntil: "load" });
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(results.violations, `${route}: ${results.violations.map((violation) => violation.id).join(", ")}`).toEqual([]);
  }
  await context.close();
});

test("back to top appears on the way down, clears the footer and returns to the start", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const button = page.locator(".nxs-to-top");
    await expect(button).toBeHidden();
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await expect(button).toBeVisible();
    await page.waitForTimeout(700);
    const covered = await page.evaluate(() => {
      const disc = document.querySelector(".nxs-to-top").getBoundingClientRect();
      return [...document.querySelectorAll(".footer-bottom span, .footer-links a")].some((item) => {
        const box = item.getBoundingClientRect();
        return box.left < disc.right && box.right > disc.left && box.top < disc.bottom && box.bottom > disc.top;
      });
    });
    expect(covered).toBe(false);
    await button.click();
    await expect.poll(() => page.evaluate(() => scrollY), { timeout: 8_000 }).toBe(0);
    await expect(button).toBeHidden();
  }
});
