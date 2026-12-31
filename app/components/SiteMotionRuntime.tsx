"use client";

import { useEffect } from "react";
import { chapterChoreo } from "./particle-drift";
import { attachCosmicScene, documentTop, type MotionTier } from "./cosmic-scene";
import { attachPageFeel } from "./page-feel";
import { qaTime } from "./nexus-core";

type RuntimeNavigator = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

// A reload must never freeze and then jump to the previous position once the page
// has loaded: the narrative restarts from its opening (anchors still work natively).
if (typeof window !== "undefined" && "scrollRestoration" in window.history) window.history.scrollRestoration = "manual";

const MOTION_TIER_CLASSES =["nxs-motion-lite", "nxs-motion-balanced", "nxs-motion-ultra"];
// Reading blocks of the home narrative: their words enter and leave with the scroll.
const CHOREO_SELECTOR = ".narrative-copy,.capabilities__head,.capabilities__tabs,.capabilities__panel,.narrative-app-copy,.app-card-visual,.presence-copy,.presence-grid,.one-nexus-copy,.nexus-stage,.footer-callout,.footer-links,.footer-bottom";
// Blocks that move as one piece (their children own hover transforms).
const CHOREO_SELF = ".capabilities__tabs,.capabilities__panel,.app-card-visual,.nexus-stage,.footer-links,.footer-callout,.presence-grid";
const CHOREO_SCOPE = CHOREO_SELECTOR.split(",").map(selector => `:has(${selector})`).join(",");

function resolveMotionTier(runtime: RuntimeNavigator): MotionTier {
  const cores = runtime.hardwareConcurrency ?? 8;
  const memory = runtime.deviceMemory ?? 8;
  const connection = runtime.connection;
  const slowConnection = /^(slow-)?2g$|^3g$/.test(connection?.effectiveType ?? "");

  if (connection?.saveData === true || slowConnection || cores <= 4 || memory <= 4) return "lite";
  if (cores >= 12 && memory >= 8) return "ultra";
  return "balanced";
}

const REVEAL_SELECTOR = [
  ".reveal",
  ".product-hero",
  ".trust-hero",
  ".download-hero",
  ".status-hero",
  ".legal-hero",
  ".product-facts > div",
  ".feature-grid > article",
  ".control-grid > article",
  ".release-list > article",
  ".service-list > div",
  ".verify-guide",
  ".report-band",
  ".release-notes > article",
  ".uptime-panel",
  ".footer-links > div",
].join(",");

const AMBIENT_SELECTOR = [
  ".hero",
  ".app-grid",
  ".presence-system",
  ".trust-seal",
  "[data-nexus-presence]",
].join(",");

const IMMEDIATE_REVEAL_SELECTOR = [
  ".product-hero",
  ".trust-hero",
  ".download-hero",
  ".status-hero",
  ".legal-hero",
].join(",");

export function SiteMotionRuntime() {
  useEffect(() => {
    const root = document.documentElement;
    const runtime = navigator as RuntimeNavigator;
    const tier = resolveMotionTier(runtime);
    const revealTargets = Array.from(document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR));
    const ambientTargets = Array.from(document.querySelectorAll<HTMLElement>(AMBIENT_SELECTOR));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Visual regression: ?nxs-still[=seconds] / ?nxs-qa-time=<seconds> (or html[data-nxs-still])
    // renders one fixed, deterministic state: seeded field, entrance complete, clock frozen,
    // CSS motion off; the canvas gets data-qa="ready" once that frame is painted.
    // Same hook, same parsing as the AI app (shared core `qaTime`).
    const datasetStill = root.dataset.nxsStill;
    const qa = qaTime(window.location.search) ?? (datasetStill != null ? qaTime(`?nxs-still=${encodeURIComponent(datasetStill)}`) ?? 0 : null);
    const still = qa != null;
    if (still) root.classList.add("nxs-still");
    const calm = () => still || reducedMotion.matches;
    let scrollFrame = 0;
    let revealFrame = 0;
    const routeName = window.location.pathname.replace(/^\/+|\/+$/g, "") || "home";
    const quietPage = routeName !== "home";
    let maxScroll = 1;
    let scrollProgress = 0;
    let scrollPublish = 0;
    const choreoBlocks = quietPage ? [] : Array.from(document.querySelectorAll<HTMLElement>(CHOREO_SELECTOR)).map(element => {
      // Blocks with their own hover transforms move as one piece; copy blocks stagger their lines.
      const targets = (element.matches(CHOREO_SELF) ? [element] : Array.from(element.children) as HTMLElement[])
        .map((target, index) => ({ target, order: Math.min(index, 4), state: "" }));
      return { element, targets, top: 0, bottom: 0 };
    });
    // Words enter and leave with the scroll itself (reversible, no timers). Where the browser
    // can tie an animation to the scroll, narrative.css does it on the compositor, in the very
    // frame the page moves; this is the same choreography for the others. Only opacity and
    // transform: a blur changing every frame stalled the graphics card at each new block.
    const nativeChoreo = typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()") && CSS.supports("animation-range: cover");
    const updateChoreo = () => {
      if (!choreoBlocks.length || nativeChoreo) return;
      const active = !calm();
      const y = window.scrollY, h = window.innerHeight;
      for (const block of choreoBlocks) {
        // Far away blocks are settled (hidden below or gone above): one write, then skipped.
        const { enter, leave } = active ? chapterChoreo(block.top - y, block.bottom - y, h, block.top - maxScroll) : { enter: 1, leave: 0 };
        for (const item of block.targets) {
          const a = Math.min(1, Math.max(0, enter * 1.5 - item.order * .12));
          const b = Math.min(1, Math.max(0, leave * 1.5 - item.order * .12));
          let state = "";
          if (a < 1 || b > 0) {
            const opacity = Math.min(a, 1 - b);
            state = `${opacity.toFixed(3)}|translate3d(0,${((1 - a) * 46 - b * 38).toFixed(1)}px,0) scale(${(1 - (1 - a) * .025 - b * .02).toFixed(4)})`;
          }
          if (state === item.state) continue;
          item.state = state;
          const [opacity = "", transform = ""] = state ? state.split("|") : [];
          item.target.style.opacity = opacity;
          item.target.style.transform = transform;
        }
      }
    };
    const measure = () => {
      maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      for (const block of choreoBlocks) { block.top = documentTop(block.element); block.bottom = block.top + block.element.offsetHeight; }
      updateChoreo();
    };

    root.classList.remove("nxs-motion-ready", "nxs-motion-preparing", ...MOTION_TIER_CLASSES);
    root.classList.add("nxs-motion-preparing", `nxs-motion-${tier}`);
    root.dataset.motionTier = tier;
    root.dataset.nexusRoute = routeName;
    const scene = attachCosmicScene({ root, tier, still: qa, calm, quietPage });
    // Soft optical edges on all four sides: content melts into the frame, never cut.
    const edgeVeil = document.createElement("div");
    edgeVeil.className = "nxs-edge-veil";
    edgeVeil.setAttribute("aria-hidden", "true");
    for (const side of ["top", "bottom", "left", "right"]) {
      const band = document.createElement("span");
      band.dataset.edge = side;
      edgeVeil.append(band);
    }
    document.body.append(edgeVeil);
    measure();
    // Images and fonts can change the reading lanes without resizing the window.
    const layoutObserver = new ResizeObserver(measure);
    const content = document.getElementById("site-content");
    if (content) layoutObserver.observe(content);

    const syncVisibility = () => {
      root.toggleAttribute("data-motion-paused", document.hidden);
      scene.resume();
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    reducedMotion.addEventListener("change", syncVisibility);
    const syncChoreo = () => updateChoreo();
    reducedMotion.addEventListener("change", syncChoreo);

    const ambientObserver = typeof IntersectionObserver === "function" && !calm() && tier !== "lite"
      ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle("nxs-ambient-active", entry.isIntersecting);
        }
      }, { rootMargin: "80px 0px", threshold: 0.01 })
      : null;
    ambientTargets.forEach((target) => {
      if (ambientObserver) ambientObserver.observe(target);
      else target.classList.toggle("nxs-ambient-active", !calm() && tier !== "lite");
    });

    const showTarget = (target: HTMLElement) => {
      target.classList.add("nxs-in-view");
    };
    const revealObserver = typeof IntersectionObserver === "function" && !calm()
      ? new IntersectionObserver((entries, observer) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          showTarget(entry.target as HTMLElement);
          observer.unobserve(entry.target);
        }
      }, { rootMargin: "96px 0px -7%", threshold: 0.04 })
      : null;
    const initiallyVisible: HTMLElement[] = [];
    revealTargets.forEach((target) => {
      // Home chapters already enter with the scroll, line by line: no second, timed entrance on top.
      if (!revealObserver || target.matches(IMMEDIATE_REVEAL_SELECTOR) || (!quietPage && target.matches(`${CHOREO_SELECTOR},${CHOREO_SCOPE},.footer-links > div`))) {
        showTarget(target);
        return;
      }
      const entersInitialViewport = target.getBoundingClientRect().top <= window.innerHeight * 1.02;
      if (entersInitialViewport && !target.matches(".app-card")) {
        showTarget(target);
        return;
      }
      target.classList.add("nxs-motion-candidate");
      if (entersInitialViewport) initiallyVisible.push(target);
      else revealObserver.observe(target);
    });

    // Commit the hidden starting state before transitions are enabled. This
    // prevents the first hydration frame from animating content backwards.
    void root.offsetWidth;
    root.classList.remove("nxs-motion-preparing");
    root.classList.add("nxs-motion-ready");
    if (initiallyVisible.length > 0) {
      revealFrame = requestAnimationFrame(() => initiallyVisible.forEach(showTarget));
    }

    const heroTitle = document.querySelector<HTMLElement>(".astral-hero .hero-product-name");
    let heroTitleOpacity = "";
    const updateScroll = () => {
      scrollFrame = 0;
      // Cached range (refreshed by layout observation): no forced layout per scroll frame.
      scrollProgress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      // Measured: rewriting a custom property on the root every frame restyled the whole
      // document (~1 s of style work per 4.5 s fling on a 4x-throttled phone). The field
      // reads the JS value; the public --nxs-scroll is published once scrolling rests.
      clearTimeout(scrollPublish);
      scrollPublish = window.setTimeout(() => root.style.setProperty("--nxs-scroll", scrollProgress.toFixed(4)), 140);
      // The wordmark dissolves with scroll.
      // Keep the particles alive; only the opening labels dissolve.
      if (heroTitle && !nativeChoreo) {
        const progress = Math.min(1, Math.max(0, (window.scrollY / Math.max(1, window.innerHeight) - .08) / .42));
        const opacity = (1 - progress * progress * (3 - 2 * progress)).toFixed(3);
        if (opacity !== heroTitleOpacity) { heroTitleOpacity = opacity; heroTitle.style.opacity = opacity === "1.000" ? "" : opacity; }
      }
      updateChoreo();
      scene.repaint();
    };
    const onScroll = () => {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll);
    };
    updateScroll();
    const detachFeel = attachPageFeel(calm);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("resize", measure, { passive: true });

    return () => {
      detachFeel();
      scene.detach();
      revealObserver?.disconnect();
      layoutObserver.disconnect();
      ambientObserver?.disconnect();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(scrollPublish);
      cancelAnimationFrame(revealFrame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("resize", measure);
      revealTargets.forEach((target) => target.classList.remove("nxs-motion-candidate", "nxs-in-view"));
      ambientTargets.forEach((target) => target.classList.remove("nxs-ambient-active"));
      root.classList.remove("nxs-still");
      document.removeEventListener("visibilitychange", syncVisibility);
      reducedMotion.removeEventListener("change", syncVisibility);
      reducedMotion.removeEventListener("change", syncChoreo);
      for (const { targets } of choreoBlocks) for (const { target } of targets) { target.style.opacity = ""; target.style.transform = ""; }
      if (heroTitle) heroTitle.style.opacity = "";
      root.removeAttribute("data-motion-paused");
      root.classList.remove("nxs-motion-ready", "nxs-motion-preparing", ...MOTION_TIER_CLASSES);
      delete root.dataset.motionTier;
      delete root.dataset.nexusRoute;
      root.style.removeProperty("--nxs-scroll");
      edgeVeil.remove();
    };
  }, []);

  return null;
}
