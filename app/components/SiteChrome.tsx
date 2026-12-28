"use client";
import { ProductPhoto, photographedVersion, type ProductView } from "./ProductPhoto";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Activity, ArrowDownToLine, ArrowUpRight, BrainCircuit, House, Monitor, Search, ShieldCheck, Sparkles } from "lucide-react";
import Image from "./SiteImage";
import { CommandPalette } from "./CommandPalette";
import { replayEarlyTap, stopEarlyTap } from "../lib/early-tap";
import { liveStatus } from "../lib/live-status";

import { PRIMARY_NAV_ITEMS } from "../lib/site-navigation";
import { HardNavigationLink } from "./HardNavigationLink";

export function SiteHeader({ pathname = "/" }: { pathname?: string }) {
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [chromeAwake, setChromeAwake] = useState(true);

  const toggleRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useLayoutEffect(stopEarlyTap, []);
  useEffect(replayEarlyTap, []);

  useEffect(() => {
    let active = true;

    // In pausa il server risponde: la rete è raggiungibile, è solo il motore AI a essere spento.
    void liveStatus().then((value) => { if (active) setOnline(value !== "offline"); });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 960px)");
    const closeOnDesktop = () => { if (desktop.matches) { setOpen(false); setNavigating(false); } };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("menu-open", open);
    return () => document.body.classList.remove("menu-open");
  }, [open]);

  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setChromeAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!open) setChromeAwake(false);
      }, 4_200);
    };
    const events: Array<keyof WindowEventMap> = ["pointermove", "pointerdown", "keydown", "scroll"];
    events.forEach((event) => window.addEventListener(event, wake, { passive: true }));
    wake();
    return () => {
      window.clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, wake));
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const background = [
      document.querySelector<HTMLElement>(".skip-link"),
      document.getElementById("site-content"),
      document.querySelector<HTMLElement>(".nexus-connectivity"),
    ].filter(Boolean) as HTMLElement[];

    background.forEach((element) => {
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    });

    return () => background.forEach((element) => {
      element.removeAttribute("inert");
      element.removeAttribute("aria-hidden");
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const nav = navRef.current;
    const brand = document.querySelector<HTMLElement>(".nxs-floating-brand");
    const links = Array.from(nav?.querySelectorAll<HTMLElement>("a, button") ?? []);
    const initialFocus = nav?.querySelector<HTMLElement>('[aria-current="page"]') ?? links[0];
    const focusFrame = requestAnimationFrame(() => initialFocus?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNavigating(false);
        setOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [brand, toggleRef.current, ...links].filter(Boolean) as HTMLElement[];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    // Android: the Back gesture closes the full-screen menu instead of leaving the site.
    const Watcher = (window as unknown as { CloseWatcher?: new () => EventTarget & { destroy(): void } }).CloseWatcher;
    const watcher = Watcher && window.matchMedia("(any-pointer: coarse)").matches ? new Watcher() : null;
    watcher?.addEventListener("close", () => { setNavigating(false); setOpen(false); });
    return () => {
      watcher?.destroy();
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const navigationItems = [
    { href: "/", label: "Home" },
    { href: "https://ai.nexusnxs.com", label: "NexusNXS AI" },
    ...PRIMARY_NAV_ITEMS,
    { href: "/downloads", label: "Download" },
  ] as const;
  const iconByHref = {
    "/": House,
    "https://ai.nexusnxs.com": BrainCircuit,
    "/desktop": Monitor,
    "/security": ShieldCheck,
    "/status": Activity,
    "/novita": Sparkles,
    "/downloads": ArrowDownToLine,
  } as const;
  // Prima si chiude il menu, che tiene inerte la pagina; poi si apre la ricerca, che alla chiusura torna al pulsante.
  const searchFromMenu = () => { toggleRef.current?.focus(); setOpen(false); requestAnimationFrame(() => window.dispatchEvent(new Event("nexus:palette"))); };
  const networkLabel = online === null ? "" : online ? "NexusNXS risponde" : "NexusNXS non risponde";

  return <>
    <header className="nxs-desktop-header">
      <HardNavigationLink className="nxs-desktop-brand" href="/" aria-label="NexusNXS, homepage">
        <Image src="/nexus-mark.webp?v=4" alt="" width={28} height={28} priority unoptimized />NexusNXS
      </HardNavigationLink>
      <nav aria-label="Navigazione desktop">
        {navigationItems.filter(({href}) => href !== "/").map(({href, label}) => <HardNavigationLink href={href} key={href} aria-current={pathname === href ? "page" : undefined}>{label}</HardNavigationLink>)}
      </nav>
      <button type="button" className="nxs-palette-trigger" onClick={() => window.dispatchEvent(new Event("nexus:palette"))} aria-keyshortcuts="Control+K">
        <Search size={14} aria-hidden="true" />Cerca <kbd>Ctrl K</kbd>
      </button>
    </header>
    <CommandPalette />
    {/* Landmark for the phone brand link (fixed child: the wrapper takes no space). */}
    <nav aria-label="Homepage">
      <HardNavigationLink className="nxs-floating-brand" data-awake={open || chromeAwake} href="/" aria-label="NexusNXS, homepage" onClick={() => open && setNavigating(true)}>
        <Image className="nxs-brand__icon" src="/nexus-mark.webp?v=4" alt="" width={48} height={48} priority unoptimized />
      </HardNavigationLink>
    </nav>
    <button
      ref={toggleRef}
      className="nxs-menu-toggle"
      data-awake={open || chromeAwake}
      type="button"
      onClick={() => {
        setNavigating(false);
        setOpen((current) => !current);
      }}
      aria-expanded={open}
      aria-controls="main-navigation"
      aria-label={open ? "Chiudi navigazione" : "Apri navigazione"}
    >
      <span className="nxs-menu-glyph" aria-hidden="true"><i /><i /><i /></span>
    </button>
    <nav
    ref={navRef}
    id="main-navigation"
    className={`nxs-nav${open ? " is-open" : ""}${navigating ? " is-navigating" : ""}`}
    aria-label="Navigazione principale"
    aria-busy={navigating}
  >
    <div className="nxs-nav__links">
      {navigationItems.map(({ href, label }) => {
        const Icon = iconByHref[href];
        return <HardNavigationLink
          className={href === "/downloads" ? "nxs-nav__link nxs-nav__link--download" : "nxs-nav__link"}
          key={href}
          href={href}
          onClick={() => setNavigating(true)}
          aria-current={pathname === href ? "page" : undefined}
        >
          <span className="nxs-nav__icon" aria-hidden="true"><Icon size={18} /></span>
          <span className="nxs-nav__label">{label}</span>
          <span className="nxs-nav__arrow" aria-hidden="true">↗</span>
        </HardNavigationLink>;
      })}
      <button type="button" className="nxs-nav__link nxs-nav__search" onClick={searchFromMenu}>
        <span className="nxs-nav__icon" aria-hidden="true"><Search size={18} /></span>
        <span className="nxs-nav__label">Cerca</span>
      </button>
    </div>
    <span className="nxs-nav__progress" aria-hidden="true"><i /></span>
    <div className="nxs-nav__footer">
      <span className={online === false ? "nxs-nav__status is-offline" : "nxs-nav__status"} role="img" aria-label={navigating ? "Apertura pagina" : networkLabel}><i aria-hidden="true" /></span>
      <span>AI privata, protetta e connessa</span>
    </div>
    </nav>
  </>;
}

export function SiteFooter({ ctaHref = "https://github.com/lapob/nexus-ai", ctaLabel = "Crea la tua AI" }: { ctaHref?: string; ctaLabel?: string } = {}) {
  return <footer className="premium-footer" data-cosmic-scene="center" data-cosmic-form="horizon">
    <div className="footer-callout"><h2>Un solo NexusNXS.<br /><em>Ovunque tu sia.</em></h2><HardNavigationLink className="primary-button" href={ctaHref}>{ctaLabel} <ArrowUpRight size={16} /></HardNavigationLink></div>
    <div className="footer-links"><div><strong>Prodotti</strong><HardNavigationLink href="https://ai.nexusnxs.com">NexusNXS AI</HardNavigationLink><HardNavigationLink href="/desktop">NexusNXS per PC</HardNavigationLink><HardNavigationLink href="/downloads">Download verificati</HardNavigationLink><HardNavigationLink href="/novita">Novità</HardNavigationLink></div><div><strong>Fiducia</strong><HardNavigationLink href="/security">Trust Center</HardNavigationLink><HardNavigationLink href="/status">Stato servizi</HardNavigationLink><HardNavigationLink href="/misure">Misure</HardNavigationLink><a href="mailto:security@nexusnxs.com">Segnala una vulnerabilità</a></div><div><strong>Informazioni</strong><HardNavigationLink href="/privacy">Privacy</HardNavigationLink><HardNavigationLink href="/terms">Termini d’uso</HardNavigationLink><a href="https://github.com/lapob/nexus-ai" rel="noopener noreferrer">Codice sorgente · AGPL-3.0</a><a href="mailto:hello@nexusnxs.com">Contatti</a></div></div>
    <div className="footer-bottom"><span>© 2026 NexusNXS, software libero AGPL-3.0</span><span>Prima la privacy. Fatto in Italia</span></div>
  </footer>;
}

export function ProductMockup({ view = "home" }: { view?: ProductView }) {
  return <figure className="product-mockup product-mockup--real desktop">
    <div className="mockup-glow" aria-hidden="true" />
    <div className="device-frame"><ProductPhoto view={view} /></div>
    <figcaption>Foto vera dell’app, versione {photographedVersion}</figcaption>
  </figure>;
}
