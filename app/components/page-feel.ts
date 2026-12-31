/** Come la pagina risponde alla mano: la rotella scivola, ciò che si tocca si sporge appena verso il puntatore. */

type Spring = { value: number; velocity: number };

/** Molla smorzata, soluzione esatta: stesso movimento a 60 e a 240 Hz, qualunque sia il ritardo di un fotogramma. */
export function settle(spring: Spring, target: number, pace: number, seconds: number) {
  const offset = spring.value - target, push = spring.velocity + pace * offset, fade = Math.exp(-pace * seconds);
  spring.value = target + (offset + push * seconds) * fade;
  spring.velocity = (spring.velocity - pace * push * seconds) * fade;
  return spring;
}

/** Uno scatto di rotella, non un trackpad: quello scivola già da sé. */
export function isWheelNotch(event: Pick<WheelEvent, "deltaMode" | "deltaX" | "deltaY">) {
  return event.deltaX === 0 && (event.deltaMode !== 0 || Math.abs(event.deltaY) >= 50);
}

const LEANS = ".app-card-visual__screen,.device-frame,.feature-grid article,.control-grid article,.presence-grid article,.primary-button,.release-download,.feed-button";
const NAV = ".nxs-desktop-header nav";
const GLIDE = 13, LEAN = 15, LINE = 40;

const step = (now: number, last: number) => Math.min(.05, Math.max(.001, (now - last) / 1000));

function scrollsInside(target: EventTarget | null, down: boolean) {
  for (let node = target instanceof Element ? target : null; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
    if (down ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return true;
  }
  return false;
}

function glideWheel(calm: () => boolean) {
  const travel: Spring = { value: 0, velocity: 0 };
  let frame = 0, last = 0, target = 0, written = -1;
  const rest = () => { cancelAnimationFrame(frame); frame = 0; travel.velocity = 0; };
  const move = (now: number) => {
    // Qualcun altro ha spostato la pagina (tastiera, barra, un collegamento interno): comanda lui.
    if (Math.abs(window.scrollY - written) > 2) { rest(); return; }
    settle(travel, target, GLIDE, step(now, last));
    last = now;
    const done = Math.abs(target - travel.value) < .4 && Math.abs(travel.velocity) < 8;
    window.scrollTo({ top: done ? target : travel.value, behavior: "instant" });
    written = window.scrollY;
    frame = 0;
    if (done) travel.velocity = 0; else frame = requestAnimationFrame(move);
  };
  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.shiftKey || calm() || !isWheelNotch(event)) return;
    if (document.body.classList.contains("menu-open") || document.querySelector("dialog[open]") || scrollsInside(event.target, event.deltaY > 0)) return;
    const height = window.innerHeight, end = document.documentElement.scrollHeight - height;
    const delta = event.deltaY * (event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? height : 1);
    if (!frame) { travel.value = target = written = window.scrollY; last = performance.now(); }
    // Chi cambia verso riparte da dov'è, senza smaltire la strada già chiesta.
    else if ((target - travel.value) * delta < 0) { target = travel.value; travel.velocity *= .3; }
    const next = Math.min(end, Math.max(0, target + delta));
    if (next === target && !frame) return;
    event.preventDefault();
    target = next;
    if (!frame) frame = requestAnimationFrame(move);
  };
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("pointerdown", rest, { passive: true });
  window.addEventListener("keydown", rest);
  return () => {
    rest();
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("pointerdown", rest);
    window.removeEventListener("keydown", rest);
  };
}

type Leaning = { x: Spring; y: Spring; lift: Spring; toX: number; toY: number; toLift: number };

function leanToPointer(calm: () => boolean) {
  const moving = new Map<HTMLElement, Leaning>();
  let over: HTMLElement | null = null, frame = 0, last = 0;
  const still = (): Spring => ({ value: 0, velocity: 0 });
  const clear = (element: HTMLElement) => { for (const name of ["--lean-x", "--lean-y", "--lift"]) element.style.removeProperty(name); element.removeAttribute("data-lean"); };
  const move = (now: number) => {
    const seconds = step(now, last);
    last = now;
    let busy = false;
    for (const [element, lean] of moving) {
      const parts = [["--lean-x", lean.x, lean.toX], ["--lean-y", lean.y, lean.toY], ["--lift", lean.lift, lean.toLift]] as const;
      let quiet = true;
      for (const [name, spring, target] of parts) {
        settle(spring, target, LEAN, seconds);
        if (Math.abs(spring.value - target) < .002 && Math.abs(spring.velocity) < .02) { spring.value = target; spring.velocity = 0; } else quiet = false;
        element.style.setProperty(name, spring.value.toFixed(4));
      }
      if (!quiet) busy = true;
      else if (!lean.toLift) { clear(element); moving.delete(element); }
    }
    frame = busy ? requestAnimationFrame(move) : 0;
  };
  const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(move); } };
  const leave = () => {
    const lean = over && moving.get(over);
    if (lean) { lean.toX = lean.toY = lean.toLift = 0; wake(); }
    over = null;
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" || calm()) return;
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>(LEANS) : null;
    if (element !== over) { leave(); over = element; }
    if (!element) return;
    let lean = moving.get(element);
    if (!lean) { lean = { x: still(), y: still(), lift: still(), toX: 0, toY: 0, toLift: 1 }; moving.set(element, lean); element.setAttribute("data-lean", ""); }
    const box = element.getBoundingClientRect();
    const share = (value: number, start: number, size: number) => Math.min(1, Math.max(-1, (value - start) / Math.max(1, size) * 2 - 1));
    lean.toX = share(event.clientX, box.left, box.width);
    lean.toY = share(event.clientY, box.top, box.height);
    lean.toLift = 1;
    wake();
  };
  document.addEventListener("pointermove", onMove, { passive: true });
  // La pagina scorre sotto un puntatore fermo: cambia ciò che ha sotto.
  document.addEventListener("pointerover", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  window.addEventListener("blur", leave);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerover", onMove);
    document.documentElement.removeEventListener("pointerleave", leave);
    window.removeEventListener("blur", leave);
    for (const element of moving.keys()) clear(element);
  };
}

/** Un solo segno sotto il menu: scivola da una voce all'altra e torna alla pagina in cui si è. */
function followNav() {
  const nav = document.querySelector<HTMLElement>(NAV);
  if (!nav) return () => {};
  const point = (link: Element | null) => {
    if (link instanceof HTMLElement) {
      nav.style.setProperty("--mark-x", `${link.offsetLeft}px`);
      nav.style.setProperty("--mark-w", String(link.offsetWidth / 100));
      // Comparendo nasce già al suo posto: scivola solo da una voce all'altra.
      if (!nav.hasAttribute("data-mark")) void nav.offsetWidth;
    }
    nav.toggleAttribute("data-mark", link instanceof HTMLElement);
  };
  const home = () => point(nav.querySelector('a[aria-current="page"]'));
  const toLink = (event: Event) => { const link = event.target instanceof Element ? event.target.closest("a") : null; if (link) point(link); };
  home();
  nav.addEventListener("pointerover", toLink);
  nav.addEventListener("focusin", toLink);
  nav.addEventListener("pointerleave", home);
  nav.addEventListener("focusout", home);
  window.addEventListener("resize", home);
  void document.fonts?.ready.then(home);
  return () => {
    nav.removeEventListener("pointerover", toLink);
    nav.removeEventListener("focusin", toLink);
    nav.removeEventListener("pointerleave", home);
    nav.removeEventListener("focusout", home);
    window.removeEventListener("resize", home);
    nav.removeAttribute("data-mark");
  };
}

export function attachPageFeel(calm: () => boolean) {
  const stops = [followNav()];
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) stops.push(glideWheel(calm), leanToPointer(calm));
  return () => stops.forEach((stop) => stop());
}