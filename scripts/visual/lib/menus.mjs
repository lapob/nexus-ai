/**
 * @module scripts/visual/lib/menus
 * @description Ogni menu, elenco e finestra della web app, aperto davvero in ogni misura di finestra (anche bassa e
 * stretta): deve stare intero nella finestra, con nessuno sopra, e la sua ultima voce deve essere raggiungibile.
 * Nessuna immagine di riferimento: sono misure, quindi non dipendono da caratteri o tema.
 */

export const MENU_WIDTHS = [[1920, 1080], [1440, 900], [1280, 620], [1024, 768], [1024, 545], [800, 560], [700, 500], [600, 900], [430, 932], [390, 844], [360, 560], [844, 390]];

/** Come si apre ogni superficie; `false` se in quella misura il comando non c'è (es. barra laterale chiusa). */
const click = (selector, index = 0) => async (page) => {
  const target = page.locator(`${selector}:visible`).nth(index);
  if (!(await target.count())) return false;
  // Finestra stretta: la barra laterale sta fuori dallo schermo finché non la si apre.
  const box = await target.boundingBox();
  if (box && (box.x < 0 || box.x >= page.viewportSize().width)) { await page.keyboard.press('Control+b'); await page.waitForTimeout(500); }
  await target.click({ timeout: 3_000 });
  return true;
};
const keys = (...sequence) => async (page) => { for (const key of sequence) { await page.keyboard.press(key); await page.waitForTimeout(250); } return true; };

const MENUS = [
  { id: 'modalita', selector: '.context-menu[data-align="end"]', open: async (page) => click('.context-chip', await page.locator('.context-chip:visible').count() - 1)(page) },
  { id: 'progetto', selector: '.context-menu', open: click('.context-chip') },
  { id: 'comandi-rapidi', selector: '.slash-menu', open: async (page) => { await page.locator('.composer textarea').fill('/'); return true; } },
  { id: 'profilo', selector: '.profile-menu', open: click('.profile-button') },
  { id: 'opzioni-chat', selector: '.row-menu', open: click('.row-more') },
  { id: 'comandi', selector: '.palette', open: keys('Control+k') },
  { id: 'scorciatoie', selector: '.sheet', open: keys('Control+.') },
  { id: 'impostazioni', selector: '.settings-sheet', open: keys('Control+,') },
  { id: 'scelta-nelle-impostazioni', selector: '.select-panel', open: async (page) => { await keys('Control+,')(page); await page.waitForTimeout(500); return click('.settings-sheet .select-trigger')(page); } }
];

/** Eseguita nella pagina: che cosa non va nel riquadro aperto. */
function inspect(selector) {
  const menu = [...document.querySelectorAll(selector)].at(-1);
  if (!menu) return ['non si è aperto'];
  const problems = [];
  const box = menu.getBoundingClientRect();
  const out = { sopra: -box.top, sinistra: -box.left, destra: box.right - innerWidth, sotto: box.bottom - innerHeight };
  for (const [side, amount] of Object.entries(out)) if (amount > 1) problems.push(`esce ${side} di ${Math.round(amount)} px`);
  if (box.height < 60 || box.width < 120) problems.push(`troppo piccolo: ${Math.round(box.width)}×${Math.round(box.height)}`);
  const inset = 14;
  for (const [x, y] of [[box.left + inset, box.top + inset], [box.right - inset, box.top + inset], [box.left + inset, box.bottom - inset], [box.right - inset, box.bottom - inset]]) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && !menu.contains(hit) && !hit.contains(menu)) { problems.push(`coperto da ${hit.tagName.toLowerCase()}.${String(hit.className?.baseVal ?? hit.className).split(' ')[0]}`); break; }
    if (hit && hit.contains(menu) && hit !== menu) { problems.push('tagliato da un contenitore'); break; }
  }
  if (menu.scrollWidth > menu.clientWidth + 2) problems.push(`scorre di lato di ${menu.scrollWidth - menu.clientWidth} px`);
  const items = [...menu.querySelectorAll('button:not(:disabled), a[href], [role="option"], [role^="menuitem"]')].filter((item) => item.getClientRects().length);
  const last = items.at(-1);
  if (last) {
    last.scrollIntoView({ block: 'nearest' });
    const place = last.getBoundingClientRect();
    const hit = document.elementFromPoint(place.left + place.width / 2, place.top + Math.min(place.height, 40) / 2);
    if (!hit || !(last.contains(hit) || hit.contains(last) && menu.contains(hit))) problems.push(`ultima voce irraggiungibile («${(last.textContent || last.getAttribute('aria-label') || '').trim().slice(0, 30)}»)`);
  }
  return problems;
}

/** Prova tutti i menu; chiama `report(nome, problemi, png)` per ognuno. */
export async function checkMenus({ newPage, states, matches, report }) {
  const jobs = [];
  for (const [state, value] of Object.entries(states)) for (const size of MENU_WIDTHS) jobs.push({ state, value, size });
  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { state, value, size: [width, height] } = job;
      const wanted = MENUS.filter((menu) => matches(`menu-${menu.id}-${state}-${width}x${height}`));
      if (!wanted.length) continue;
      const { context, page, errors } = await newPage({ width, height, state: value });
      try {
        for (const menu of wanted) {
          const name = `menu-${menu.id}-${state}-${width}x${height}`;
          let problems = [];
          try {
            if (await menu.open(page) === false) continue;
            await page.waitForSelector(menu.selector, { timeout: 5_000 });
            await page.waitForTimeout(650);
            problems = await page.evaluate(inspect, menu.selector);
          } catch (error) { problems = [error.message.split('\n')[0]]; }
          problems.push(...errors.splice(0).map((error) => `errore pagina: ${error}`));
          await report(name, problems, problems.length ? await page.screenshot() : undefined);
          // Si riparte da una pagina pulita: niente resti del menu precedente.
          for (let step = 0; step < 3; step += 1) await page.keyboard.press('Escape');
          await page.locator('.composer textarea').fill('', { timeout: 2_000 }).catch(() => {});
          await page.waitForTimeout(300);
        }
      } finally { await context.close(); }
    }
  };
  await Promise.all(Array.from({ length: 5 }, work));
}
