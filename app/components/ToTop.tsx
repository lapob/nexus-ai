"use client";

import { useEffect, useRef } from "react";

/** «Torna in cima», lo stesso delle app: compare quando si risale e in fondo, così non copre ciò che si legge, e porta attorno quanta pagina è già passata. */
export function ToTop() {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = button.current;
    if (!element) return;
    let frame = 0;
    let road = 1;
    let last = window.scrollY;
    let rising = false;
    const measure = () => { road = Math.max(1, document.documentElement.scrollHeight - window.innerHeight); later(); };
    const read = () => {
      frame = 0;
      const now = window.scrollY;
      // Qualche pixel di gioco: il dito che si assesta non la fa lampeggiare.
      if (Math.abs(now - last) > 6) { rising = now < last; last = now; }
      element.dataset.shown = String((rising && now > window.innerHeight * .55) || (now > road - 24 && road > window.innerHeight * .55));
      element.style.setProperty("--passed", Math.min(1, window.scrollY / road).toFixed(3));
    };
    const later = () => { frame ||= requestAnimationFrame(read); };
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    measure();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", measure);
    };
  }, []);

  const rise = () => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!calm) button.current?.querySelector(".nxs-to-top__arrow")?.animate({ transform: ["translateY(0)", "translateY(-50%)"] }, { duration: 460, easing: "cubic-bezier(.2,0,0,1)" });
    window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    if (document.activeElement === button.current) document.getElementById("site-content")?.focus({ preventScroll: true });
  };

  const arrow = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 7-7 7 7M12 19V5" /></svg>;
  return (
    <button ref={button} type="button" className="nxs-to-top" data-shown="false" aria-label="Torna in cima" onClick={rise}>
      <svg className="nxs-to-top__ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" pathLength="1" /></svg>
      <span className="nxs-to-top__window"><span className="nxs-to-top__arrow">{arrow}{arrow}</span></span>
    </button>
  );
}