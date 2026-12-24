# Sito più essenziale, desktop 0.3.72 (24 dicembre 2026)

- Tolte le etichette sopra i titoli della home, della pagina PC e di quella sulla sicurezza: ripetevano il titolo. Restano dove danno un'informazione (Stato, Download, prestazioni). Intermezzi lasciati a 72 svh: a 60 la figura non faceva in tempo a formarsi e non si poteva afferrare.
- Dietro i testi una sfumatura al posto della sfocatura dello sfondo: niente ricalcolo mentre le particelle si muovono.
- `release:promote` accetta anche l'AI in pausa voluta (503 con `{"status":"paused"}` attraverso la versione giusta del bordo): prima serviva accendere il modello. Un 503 qualsiasi blocca ancora.
- Intestazione, su PC e telefono: il velo copre davvero ciò che scorre sotto; prima «Scopri cosa può fare» si mescolava alle voci del menu.
- Misurato su telefono simulato (CPU ×4): 60 fotogrammi al secondo scorrendo la home, come prima.

# Controllo firme npm: secondo tentativo (24 dicembre 2026)

- `verify:security` ripete una volta, dopo 20 secondi, la verifica delle firme se la prima non riesce; un errore vero fallisce due volte e blocca comunque. Stessa regola già in uso nel progetto AI.

# Desktop 0.3.71 sul sito: agente, icona leggera, finestra isolata (24 dicembre 2026)

- Tre novità pubbliche (agente, risposte precise, attacchi simulati), foto rifatte sulla 0.3.71, app sul bordo allineata.
- `nexus-mark.webp` (5 KB) al posto di `nexus-icon.png` (218 KB) nelle pagine; il PNG resta per scheda del browser, installazione e lettori esterni.
- `Cross-Origin-Opener-Policy: same-origin` su ai.nexusnxs.com.

# Desktop 0.3.70 sul sito: menu sempre interi (24 dicembre 2026)

- Novità pubblica sui menu, foto rifatte sulla 0.3.70, app sul bordo allineata.

# Chat in PDF e desktop 0.3.69 (23 dicembre 2026)

- Novità pubblica sul PDF, foto rifatte sulla 0.3.69, app sul bordo allineata.
- Tolti gli stili della vecchia cornice e della vecchia presenza nella pagina Stato, che nessuna pagina usava.

# Ricerca compatta, foto vere della 0.3.67 e un solo allineamento (23 dicembre 2026)

- Ricerca (`CommandPalette.tsx`): il suo `<footer>` ereditava le regole del piè di pagina e allungava il pannello fino in fondo allo schermo. Ora è alta quanto il contenuto (363 px, al massimo mezzo schermo), a gruppi, su due colonne all'inizio, e si apre anche dal menu del telefono.
- Foto dell'app: quattro WebP a doppia densità in `public/products`, scattate da `npm run photos` (`.AI/scripts/capture-product-photos.js`: app vera, profilo temporaneo, chat dimostrative). **A ogni versione: `release:sync`, poi `photos`**; `tests/product-photos.test.mjs` fallisce se la versione fotografata non è quella pubblicata.
- Pagina PC: galleria con conversazione, codice e ricerca. Tolti i numeri 01/02/03 decorativi e la finta barra del browser.
- Spazi: tutte le sezioni partono dalla stessa colonna, vuoti ridotti, testi minimi a 12 px, piè di pagina a due colonne sul telefono.
- Release sincronizzata con v0.3.67-preview.1.

# Desktop 0.3.61, Orbita e carattere unico (22 dicembre 2026)

- Shell AI sincronizzata con desktop 0.3.61 (nuova navigazione Orbita, icone animate, colori in oklab).
- Carattere del sito: Geist al posto di Inter (`/fonts/geist-latin.woff2`, variabile CSS `--font-sans`), lo stesso di app e Control.
- Telefono in orizzontale: il pulsante principale è intero nella prima schermata (`app/narrative.css`).
- Novità: «Orbita, la nuova navigazione», «Risposte più rapide, server più leggero», «A misura di ogni schermo».
- Release sincronizzata con v0.3.61-preview.1.

# Desktop 0.3.59, voce ZONOS3-Mini ed Electron 45 (22 dicembre 2026)

- Shell AI sincronizzata con desktop 0.3.59 (React 19.3, pdfjs-dist 6.5).
- Novità: «Una voce nuova, più naturale» e «App desktop con motore aggiornato». Le funzioni di Control restano fuori dal sito.
- Release sincronizzata con v0.3.59-preview.1.

# Desktop 0.3.58, ricerca sul web aggiornata (20 dicembre 2026)

- Shell AI sincronizzata con desktop 0.3.58 (generatore immagini solo FLUX.2 klein, avvisi di terze parti con Gemma 4).
- Novità: «Ricerca sul web aggiornata» (SearXNG di dicembre 2026, provato con ricerche reali; se manca, la risposta lo dice e usa Wikipedia).
- Release sincronizzata con v0.3.58-preview.1; test del sito verdi (60/60).

# Desktop 0.3.57, immagini con FLUX.2 klein e fonti in diretta (20 dicembre 2026)

- Shell AI sincronizzata con desktop 0.3.57: fonti mostrate mentre la risposta si scrive, comando /fonti, azioni delle risposte in un modulo caricato al bisogno.
- Novità: «Immagini in pochi secondi» (FLUX.2 [klein] 4B, 7–12 s a 1024²) e «Fonti in diretta e /fonti».
- Release sincronizzata con v0.3.57-preview.1.

# Desktop 0.3.56, ricerca web dal vivo e prova di ripristino (20 dicembre 2026)

- Shell AI sincronizzata con desktop 0.3.56: interruttore «Cerca sul web» nel menu della modalità, fasi di ricerca visibili, suggerimenti con categorie «Immagina» e «Cerca» scelti per ora del giorno.
- Novità: «Ricerca sul web dal vivo» e «Il backup viene messo alla prova» (prova di ripristino mensile in cartella separata).
- Release sincronizzata con v0.3.56-preview.1; test del sito verdi.

# Desktop 0.3.55, smoother AI shell on Safari and iPhone (20 December 2026)

- `release:sync` to `v0.3.55-preview.1`, AI shell synchronized: lighter core on touch devices (2× density cap, ~2.5 Mpx), Nexo glow without per-frame SVG filters, image-in-progress indicator centred on Safari.

# Desktop 0.3.54, news on the weekly encrypted backup (20 December 2026)

- `release:sync` to `v0.3.54-preview.1`, AI shell synchronized.
- News entry "Backup cifrato ogni settimana": the server keeps a weekly encrypted, verified copy of conversations, memory and settings on a separate disk. Owner-only features (model downloads from Control, AI start history) are not on the public site.

# Desktop 0.3.53, news on faster AI start (20 December 2026)

- `release:sync` to `v0.3.53-preview.1`: Windows metadata verified.
- AI shell synchronized: 49 assets.
- News entry "Il motore AI si accende prima": a Grype scan of the identical binary is reused for a few hours; signature, version and fingerprint are still checked at every start. Owner-only features (model space, automatic cleanup of test models in Control) are not on the public site.
# Desktop 0.3.52, news on Gemma 4 and automatic updates (20 December 2026)

- `release:sync` to `v0.3.52-preview.1`: Windows metadata verified.
- AI shell synchronized: 49 assets.
- Two news entries:
  - "Nuovo modello: NexusNXS Apex", Gemma 4 26B-A4B QAT, Apache 2.0. Now the server's main model, measured on the AI side: 68 vs 13 tokens/s, agent test 39/39.
  - "L’app desktop si aggiorna da sola": installs when the app is idle.
- npm test 60/60.
# Honest "paused" state and 0 skipped tests — release 0218935c (17 December 2026)

- `/api/status` exposes `paused`, read from the 503 `{status:"paused"}` of the AI readyz. That happens when the owner switches off only the AI engine from Control 1.46.0.
- The home shows "NexusNXS AI è in pausa" (dimmed cyan dot); /status shows the AI row as "In pausa" and the tunnel as "Raggiungibile".
- News entry "Stato “in pausa” onesto".
- Test `tests/status-paused.test.mjs` (separate file because of the 10 s status cache).
- The frozen-frame test also runs on Firefox and WebKit: within 0.1% of pixels, measured at 0.000%.
- Checks:
  - npm test 59/59; qa:visual 24/24;
  - e2e **120 passed, 0 skipped** (Chromium, Firefox, WebKit, 7.1 min);
  - release `0218935c` verified on 15 routes; live `/api/status` `{online:true, paused:false}`.
- First attempt: 2 WebKit tests timed out on `page.goto` while the PC was busy with a 30 GB download. Run on their own they passed 6/6 (3 repeats each), and the full release passed with nothing changed.
# Site CSS cleanup: 98.4 → about 95.5 KiB, pixel-identical — 16 December 2026

- Measured with postcss:
  - 0 classes that are never referenced;
  - but **91 declarations never applied**: the same selector and property were redefined later in the same @media/@layer context, so the last one always wins. Almost all in `globals.css` (compact blocks overridden by later rewrites).
- Removed only when overridden for *every* selector of the rule. Kept `!important` and fallbacks within the same rule.
- Also removed: 9 variables never read (`--coral`, `--font-cormorant`, `--paper`, `--violet`, `--surface-2`, `--brand`, `--brand-2`, `--error`, `--nxs-mist`) and the unused `@keyframes nxs-cue-flow`.
- Second pass: 0 overridden declarations, 0 orphans.
- Checked:
  - `npm test` 58/58 (CSS 95.6/100 KiB after the declarations; the variables come on top of that);
  - `qa:visual` 24/24 with no differences.

# Consistent icons, smooth Nexo in the AI shell — 16 December 2026

- Icons:
  - the dead `strokeWidth` props (1.25–1.7, overridden by the global 2 px rule) were removed from 6 files, along with `stroke-width:1.4` on `.trust-seal`;
  - large icons (feature-grid, control-grid, trust-seal at 34 px) now use 2.5 px, the same visual weight as the small ones.
- AI shell synced (.AI dd53e9f: Nexo with physical springs), entry `index-DywUpRKC.js`.
- Release 61a0d4de (status chip, readable feed, private services removed) promoted before this cycle and verified live:
  - `/status` has no private services;
  - the feed is `application/xml` for browsers and Atom for readers;
  - `feed.css` returns 200.
- Checked: `npm test` 58/58 (CSS 98.4/100); `qa:visual` 24/24.
- Release **63556fd3** promoted:
  - e2e 118 passed;
  - 2 skipped: the pixel-identical canvas test is Chromium-only by design (Firefox/WebKit anti-aliasing);
  - npm audit OK; 15 routes verified on nexusnxs.com;
  - ai.nexusnxs.com serves `index-DywUpRKC.js` (server restarted: ready in 57 s, readyz 200).

# Home status, readable feed, private services out of /status — 16 December 2026

- Home: `HomeStatus` chip next to the update badge ("NexusNXS AI è online / non risponde").
  - One check shared with the header (`lib/live-status.ts`, reused for 30 s). Refreshes every 60 s and when the tab comes back, never while it is hidden.
  - On mobile the two badges stack, centered, with no overflow.
- `/status`: the "Servizi privati" row has been removed. **Private services never appear in public, not even as a "private" item** (owner's rule). The test checks that the phrase does not appear on the page. The dead `.neutral` styles were removed.
- Feed:
  - the "Segui con un lettore di feed" link (which opened raw XML) is replaced by `FeedButton`, which copies the address for an RSS reader and falls back to opening the feed when the clipboard is unavailable;
  - the feed has `<?xml-stylesheet href="/novita/feed.css">`;
  - the worker serves `application/xml` to browsers (Accept text/html), which then lay it out like the site, and `application/atom+xml` to readers (`Vary: Accept`);
  - verified in the browser: the feed now displays laid out.
- AI shell synced (.AI a01c134, Nexo reads along), entry `index-B0Y2A-wb.js`.
- Checked:
  - `npm test` 58/58 (CSS 98.4/100 KiB);
  - `qa:visual` 20/24, plus 4 differences approved after review (new home badge and feed button).

# Sharp bold icons, AI shell with Nexo reorganized — 16 December 2026

- `features.css`: `svg.lucide` gets `geometricPrecision` and a 2 px non-scaling stroke on every element (the same rule as the app). Odd icon sizes (13/15/17) changed to even ones in 5 files.
- AI shell synced (.AI 1ff9160: Nexo without overlapping motion, `Icon` with a fixed 2 px stroke), 49 assets, entry `index-bEdh7RO2.js`.
- Checked:
  - `npm test` 58/58; CSS 96.2/100, AI entry 349.7/380, AI total 537.7/550;
  - `qa:visual` 23/24 + `updates-desktop` approved after review of the diff (icons only, and the feed link moved by 1 px).
- .AI coordinated restart: ready in 51 s, readyz 200, flag removed.
- Released (c751c40): prepare 0 (e2e 118 passed and 2 skipped on 3 engines, candidate 71d8cb62), promote 0, production `06223b56-764a-48f9-ad2b-4b925b80b080` (15 routes). ai.nexusnxs.com serves `index-bEdh7RO2.js`.

# Direct link for every update, quick search over updates, wrangler 4.175 — 16 December 2026

- `/novita`: every entry has a stable `id` (`updateAnchor` in `site-updates.ts`, the same as the feed id), a title that links to the anchor, a "copy link" button (`CopyLinkButton`, falls back to `location.hash` without clipboard access) and a `:target` highlight.
- Feed: each `<link>` points to the entry's anchor. Ids are unchanged, so feed readers do not show entries again.
- Quick search: it also searches update titles and texts (up to 4 results → `/novita#…`) and closes when the target is on the same page. Footer with key hints, which replaces the dead `.nxs-palette p` rule.
- New update entry: "Un link per ogni novità".
- `ssr-boundary` test: every feed link must point to an anchor that really exists in `/novita`.
- Dependencies: `npm audit` 0 vulnerabilities; wrangler 4.174.0 → 4.175.0 (exact pin; workerd 2026-12-10 verified). React 19.3, TypeScript 7 and ESLint 10 were deliberately not bumped (major or minor versions that need a separate migration and check).
- Checked:
  - `npm test` 58/58; CSS 96.1/100 KiB, client JS 305.2/525;
  - `qa:visual` 22/24 + 2 `/novita` baselines approved after review;
  - browser: anchor from URL, palette "immagini" → 2 updates + "Chiedi".
- React 19.2.9 → 19.3.1 (+ @types 19.3), commit 09213f1:
  - client JS 305.2 → 333.8 KiB (React itself, no duplicates; within the 525 budget);
  - tests 58/58, `qa:visual` 24/24.
- TypeScript 7 tried and rolled back: `tsc` stayed at 5.9.3 and typescript-eslint 8.76 declares TS `<6.1.0`.
- ESLint 10 blocked: eslint-plugin-react 7.37.5 and jsx-a11y 6.10.2 declare at most ESLint 9. Check again at the next cycle.
- Released: prepare 0 (e2e 118 passed and 2 skipped on 3 engines, candidate 65bd8f3a), promote 0, production `fd4787aa-93b1-4279-8007-bb5c78988fbb` (15 routes). Live: feed 200 with 9 entries, all 9 anchors present in `/novita`.

# "Ask NexusNXS" from quick search, Atom feed of updates, cleanup — 16 December 2026

- Quick search: the last result is always "Chiedi a NexusNXS: «…»". It opens `https://ai.nexusnxs.com/#ask=…` (fragment only, never sent to the server; ≤500 characters). The chat prefills the question without sending it (`.AI` 2d90b24). The "no results" branch was removed because it is now unreachable.
- Atom feed `/novita/feed.xml` (`app/lib/updates-feed.ts`, Worker route, `Cache-Control: public, max-age=3600`): one entry per update, unique ids, escaped text. It is linked from `/novita` and from the quick search, and covered by `verify-deployment` and `ssr-boundary` (HEAD/GET/POST + validity).
- New update entry: "Vai ovunque con Ctrl K".
- Cleanup: removed the unused `NEXUSNXS_AI_HEALTH_URL` and the test assertion that only required that text. Source scan: no orphan files, no unused dependencies. `nexus-core.ts` stays an exact copy of `.AI`.
- AI shell synced: entry `index-B0e5_8Z3.js`.
- Checked:
  - `npm test` 58/58;
  - budgets: CSS 95.4/100, AI entry 349.6/380, AI total 537.7/550;
  - `qa:visual` (4 baselines updated: badge text, feed link);
  - browser: palette → `#ask=` link, feed parses as XML with 8 entries, the chat prefills on a fresh load and on a hash change;
  - coordinated restart: ready in 43 s.
- Released (43374ab): prepare 0 (e2e 118 passed and 2 skipped on 3 engines, candidate a7bb9e2a), promote 0 (attempt 1 of 12 failed during propagation, then verified 15 routes), production `0c4fc624-df48-4059-98de-c38b502975fb`. Live: feed 200 `application/atom+xml` with 8 valid entries, link on `/novita`, ai.nexusnxs.com serves `index-B0e5_8Z3.js` (contains `#ask=` + `hashchange`), readyz 200.
- Ignored local leftovers in `.SITE`, not in Git: about 230 old logs in `qa-artifacts/` (12.5 MB), `.qa-artifacts/` (5.7 MB), `artifacts/` (3.3 MB, September), `.next/` and `.vinext/` (empty). With the owner's approval, all of them were moved to the Recycle Bin (234 items, 21.4 MB, 0 errors; none were tracked or referenced by scripts). `qa-artifacts/` now holds only `visual-baselines` and `visual-runs`. Afterwards: `npm test` 58/58, `qa:visual` 24/24.
# New site interfaces: quick search, capability showcase, Updates page; AI shell with semantic search — 16 December 2026

- New:
  - `CommandPalette` ("Cerca", Ctrl/⌘+K or "/"): accent-insensitive filter with synonyms, combobox/listbox ARIA, keyboard-only use, focus returned on close.
  - `CapabilityShowcase` on the home page: WAI-ARIA tabs (Conversa, Ritrova, Crea, Condividi) with a demonstrative preview. 2×2 grid on phones.
  - `/novita` page from `app/lib/site-updates.ts` (timeline by month, tags Nuovo/Migliorato/Sicurezza). A home badge links to the latest update. The page is registered in navigation, sitemap, deployment check, e2e and rendered-HTML routes, and visual regression.
  - `app/features.css` (compact, reduced-motion aware).
- Cleanup: removed 191 CSS declarations that later rules overrode (5.6 KiB) and 2 dead rules (`.brand`, `.android/.console .device-frame`). Visual regression confirmed no unintended change.
- AI shell synced (`sync-ai-shell`, 49 assets, entry `index-CJdSeFfs.js`). It carries semantic search with the server fallback `/api/guest/search/embed`.
- Checked:
  - `npm test` 57/57;
  - budgets: CSS 95.3/100 KiB, client JS 302.4/525, AI entry 349.3/380, AI total 537.4/550;
  - `qa:visual` 24/24 (new baselines for the header search button, home showcase and `/novita`);
  - e2e on 3 engines: 115 passed. The 3 WCAG failures (`label-content-name-mismatch` on the search button) were fixed, and the WCAG checks now pass 6/6.
- Released (fae6fa9): prepare 0 (e2e 118 passed and 2 skipped on 3 engines, candidate 06a988e3), promote 0, production `ad95deaf-6906-407a-821b-43c4d648b377`. Live: `/novita` 200, showcase and badge on the home page, `/novita` in the sitemap, ai.nexusnxs.com serves `index-CJdSeFfs.js`, readyz 200.
- Preview checked by hand: palette filter ("uptime" → Stato), Esc returns focus, tab arrows, no horizontal overflow at 375 px.
# Release hardening + AI shell with core ignition — 12 December 2026

- `scripts/verify-worker-runtime.mjs`: start-up waits up to 90 s by time and restarts the local Workers runtime once on timeout. Every assertion still runs once. Playwright `webServer` timeout is now 120 s. Reason: two of three release attempts earlier today stopped at start-up without any failed test.
- Checked: `verify:runtime` PASS.
- Release 1 (be68bd6): prepare 0, promote 0, e2e 118 passed and 2 skipped on 3 engines, production 64a7285f. It still served the old AI shell, because `sync-ai-shell` is a manual step.
- Release 2 (AI shell f3c24a3 synced, entry `index-DEUasI-l.js`, 35 assets): prepare 0, promote 0, e2e 118 passed and 2 skipped, production fee46cc3. ai.nexusnxs.com serves `index-DEUasI-l.js`.
- Not verified: the ignition effect itself, which only shows during a real streamed answer.
- Next: run `node scripts/sync-ai-shell.mjs` before every release that must carry AI web changes.

# Dependency audit fixes — 12 December 2026 (source only, not deployed)

- Trigger: the weekly dependency audit found 1 critical (`cross-spawn`) and 4 high (`wrangler`, `miniflare`, `ws`, `minimatch`). All of them are dev or build tooling.
- Changes:
  - `npm audit fix` (no `--force`);
  - `wrangler` 4.149.0 → 4.173.1 (exact pin), which also fixes `miniflare` and `ws`;
  - the `@typescript-eslint/typescript-estree` override for `minimatch` 11.0.4 → 11.0.12. The old pin was itself affected by the new minimatch advisories.
- Result: `npm audit` 0/0/0/0; `verify:security` passed (signatures + dependency audit).
- Checked: `npm test` 57/57 (lint, typecheck, build, performance budget) and `cloudflare:dry-run` OK.
- Not run: e2e (`test:e2e`) and release promotion. The production Worker is unchanged; no deploy is needed for a tooling-only change.

# AI shell: images in the chat — 17 November 2026 (published f2d2e7ec)

- `verify:release` passed:
  - the security gate passed with the picomatch build-only exception;
  - e2e 118 passed (2 skipped) on chromium, firefox and webkit;
  - dry-run 806 KiB.
- Promoted: `f2d2e7ec-a800-4e23-8409-d995e1071100`, with the cron still `*/5`.
- Live: the entry is `index-B9tifvOg.js` and `image-generation: available`.
- Public end-to-end: 200 image/png, and `x-nexus-image-prompt` reaches the browser through the Worker.
- When the GPU is busy, the refiner can exceed 25 s. The image is then created from the original text,
  which is the designed fallback.

- `sync-ai-shell`: 27 assets, entry `index-B9tifvOg.js` (AI commit 07c8bde).
- The public chat now creates images. `/immagine …` or a natural request ("genera un'immagine di…") calls
  `/api/guest/images/generate`, with the existing guest quotas unchanged.
- The image is kept only in the browser (IndexedDB).
- Server-side prompt refinement, and ComfyUI at 3.5 s warm.
- Uptime cron verified in D1: the first probes were recorded (2/2 reachable, slots 252–253 on 2026-11-17).
- Release gates: `verify:release` → `release:prepare` → `release:promote`. Results follow.

# 90-day availability history, cross-browser gate, AI shell sync — 17 November 2026 (published 08088443)

- Availability history:
  - a Worker cron `*/5 * * * *` checks NexusNXS AI readiness;
  - it stores only (UTC day, 5-minute slot, reachable yes/no) in a new `uptime_probe` table of the existing D1
    `nexusnxs-update-health`. The table is created lazily and rows older than 95 days are deleted;
  - `/status` shows 90 daily bars (operational ≥ 99.5%, short interruptions ≥ 95%, interruptions, not
    measured) and a percentage that only counts measured slots and is never rounded up;
  - before the first measurement the page still says "Raccolta dati in corso". No simulated percentages, no
    addresses, nothing about the server.
- Cross-browser gate: `test:e2e` also runs Firefox and WebKit whenever their builds are in
  `.toolchains/playwright` (`run-playwright.mjs` detects them; CI stays Chromium-only).
- Fixes the cross-browser gate found:
  - the CSP omits `upgrade-insecure-requests` only on plain-http loopback. WebKit upgraded the local preview's
    assets to https, so it loaded no CSS/JS. Production is unchanged and covered by a test;
  - the image-zoom dialog returns focus to its trigger: Safari does not focus clicked buttons;
  - `.desktop-home-preview` sizes the capture inside the zoom button (the old `> img` selector no longer
    matched).
- Test-only adjustments:
  - Firefox and WebKit load lazy captures later, so the test waits for decode;
  - the frozen-frame scroll uses `instant`;
  - CSP messages emitted while Playwright takes a screenshot are ignored, because Playwright injects a style;
  - the shortcut listener is retried after reload in WebKit;
  - one slow test is marked `slow`;
  - the pixel-identical `?nxs-still` frame is a Chromium baseline contract. Firefox frames differed between
    loads; the cause has not been investigated.
- AI shell synced: entry `index-AylxO5gu.js` (voice captions, focus mode, Ctrl+. shortcuts).
- Dependency gate, owner-approved exception (17 Nov), recorded in `security/audit-exceptions.json`:
  - GHSA-fc5q-39xc-vjpf (ReDoS) affects picomatch ≤ 4.0.7, the latest release, so no fixed version exists. It
    is reached only through vite/tinyglobby at build time;
  - the exception covers only that advisory and `picomatch`, build-only, and expires 2026-12-17. It is void if
    picomatch appears in `dist/server/index.js`, which the gate checks;
  - any other advisory, package or severity still blocks;
  - remove the entry as soon as picomatch ships a fix.

# Shared versioned NexusNXS core on the site — 16 November 2026 (released, 109c26b5)

- Gates and live checks:
  - `verify:release` is green (unit 51/51, e2e 40/40);
  - site visual 20/20 with baselines unchanged;
  - ai.nexusnxs.com serves `index-D11Qiels.js`; the core reports 1.1.0 (WebGPU, worker), Online, 0 console
    errors.

- `app/components/nexus-core.ts` is generated by `scripts/sync-nexus-core.mjs` from `.AI/web/src/nexus-core.ts`
  (1.1.0, version and sha256 in the header; `--check` verifies it).
- `particle-drift.ts` re-exports breath, zoom and bloom from it; the local copies are removed.
- `SiteMotionRuntime` parses `?nxs-qa-time` / `?nxs-still` with the shared `qaTime`.
- New test: integrity of the vendored copy and equality with the canonical module when `.AI` sits next to the
  site.
- `tsconfig`: `allowImportingTsExtensions`, so the Node tests import the module directly.
- The AI app (bcf5fc4) is served by the server as `index-D11Qiels.js`; `sync-ai-shell` follows.

# Edge shell resync, release-safe chunks, dev audit fixed — 16 November 2026 (released, 5dcdb280)

- AI source:
  - a8950a8: neutral copy, guest error filtering, public 404s;
  - 49cfa82: chunks reload once per build when a deploy removed them.
- The server now serves `index-Baqub-eQ.js`.
- `sync-ai-shell` was re-run: 27 assets, previous build removed. Its comment now says "server".
- The minimatch advisory (dev-only, via typescript-eslint) is fixed with an override:
  `@typescript-eslint/typescript-estree` → minimatch 11.0.4. `npm audit` shows 0 findings and lint passes.
- `verify:release` is green:
  - unit 50/50;
  - e2e 40/40;
  - audit and OSV;
  - Cloudflare dry-run.
- Released as 5dcdb280:
  - production deployment verified (13 routes, healthz);
  - ai.nexusnxs.com serves `index-Baqub-eQ.js` with an immutable cache;
  - `/wp-admin` and `/.env` return a neutral 404;
  - the live page is Online with 0 console errors.

# AI web app code-splitting on the edge — 16 November 2026 (released, 856c6536)

- The AI app (`.AI` 0f11de2) now ships CSS inline and its entry module and chunks from `/assets`.
  - CSP: `'strict-dynamic'`.
  - Entry: 360 kB, cached between visits.
  - On demand: Control Center, motion features, panel, update card, select, confirm.
- `sync-ai-shell` copies that build into `public/ai-assets` (old builds removed).
- `worker/index.ts` serves `/assets/<name>` for ai.nexusnxs.com from that copy, with immutable cache; unknown names still go to the PC.
  - Shell and code always match, even when the PC runs another build or is offline.
- The AI CSP on the edge adds `'strict-dynamic'`.
- Performance budget: the site's checks exclude `ai-assets/`; the AI app has its own budgets.
  - Entry < 380 KiB (352.4 KiB).
  - Total JS < 520 KiB (470.4 KiB).
- `ai-assets/` is excluded from ESLint.
- Tests:
  - 50/50, including a new edge-asset test (no path escape, fallback to the PC);
  - e2e 40/40: `ai-startup` now loads the entry and chunks through the real worker with the PC offline.
- PC side:
  - coordinated restart with `maintenance.flag` done (ready in 106 s);
  - gateway serves `index-BvP2i18n.js`;
  - `readyz` returns ready.
- Next: `release:prepare` and `release:promote`.

# Visual regression: `?nxs-qa-time` now repeatable and the default — 16 November 2026 (source only, no deploy)

- Closes the OPEN point below. There were two real-time causes in the script, not in the site:
  - lazy images (`loading="lazy"`, `decoding="async"`) arrived after the
    instant scroll and moved or blacked out the mockup;
  - the browser `scroll` event arrived after the frozen frame, so the scene
    sometimes stayed drawn at scroll 0.
- Fix in `scripts/visual-regression.mjs`:
  - all images are made eager and decoded before scrolling;
  - the scroll dispatches `scroll` immediately and is repeated just before the
    shot;
  - `NXS_VISUAL_DIAG=1` prints the scene state per shot.
- Default is now frozen clock + `?nxs-qa-time`; `--clock-only` is kept for
  diagnosis.
- Measured:
  - qa-time: 5 consecutive runs, 20/20 at 0 px;
  - clock-only: up to 70 px of grain (0.005%).
- Baselines re-approved under the new mode (all 20 change: images loaded, scene
  at the shot position).
- `cloud:check` passes 49/49. No site source changed, so nothing needs
  deploying.

# Visual regression baselines — 15 November 2026 (source only, no deploy)

- `npm run build && npm run qa:visual` serves `dist` locally with the network
  closed. It captures 10 shots × desktop 1440 and phone 390:
  - home hero, vision, interlude, apps, presence, saturn, security;
  - /desktop, /downloads, /security.
- Shots are compared with the approved PNGs in
  `qa-artifacts/visual-baselines/site`. The perceptual YIQ diff tolerates
  ±1 px and fails above 0.2% or 150 px. The HTML report is written to
  `qa-artifacts/visual-runs/site/report.html`.
- Time is deterministic: the Playwright clock is frozen and `Math.random`
  is seeded. Two consecutive runs gave 0.000% on all 20 shots.
- The shared engine lives in `../.AI/scripts/visual`; see
  `.AI/docs/VISUAL-REGRESSION.md`.
- Intentional approval: `npm run qa:visual:approve -- <name | prefix*>`.
- `qa-artifacts/` is excluded locally, so baselines are added with
  `git add -f`. The runs stay untracked.
- Not part of `npm test` or of CI: it needs the sibling `.AI` checkout.
- `?nxs-still` is compatible but not required.

# Release 15 November 2026 — PUBLISHED: production 8b8ce04d, source 171af14

- Owner approved publishing ("Sì, pubblica"). No 0.3.43 site data on
  `website`, so per the coordination rule the site went out on its own:
  release:prepare candidate 411c53a0 from 171af14 (adds Preview 0.3.42 AI
  shell + download data 8cbe5d7, `?nxs-qa-time` bb759c5, visual baselines),
  promote verified 13 routes, navbar, headers and AI health. Live:
  `?nxs-qa-time=2` gives data-qa="ready", arrival 1.000, pixel-identical twice
  (1440 + 390); /downloads links the 0.3.42 setup, GitHub asset HEAD 200.
  Rollback target: a8371d0e. Next: 0.3.43 release data from its own session.
- OPEN (not started, PC shutdown): the visual-regression session measured
  `?nxs-qa-time=4` + frozen Playwright clock as not repeatable on the same
  build: home-apps-desktop 0.72% (mockup image shifts/scales sub-pixel),
  home-vision-desktop 0.337% (a few grains); clock alone is 0.000%. Suspect:
  in still mode a parallax/zoom or the choreo/scene state depends on when the
  instant scroll lands relative to the single frozen frame (no redraw at
  rest). `scripts/visual-regression.mjs` defaults to clock-only; check a fix
  with `--qa-time --update --only=home-apps-desktop`, then the same without
  `--update` several times (must be 0.000%).

# QA time hook alias — 15 November 2026 (source bb759c5, deployed with 8b8ce04d)

- `?nxs-qa-time=<seconds>` is an alias of `?nxs-still=<seconds>` (name agreed
  with the visual-regression session); after the first frozen frame the field
  canvas gets `data-qa="ready"`, `data-arrival="1.000"`. The scene has no
  `Math.random`: seeded LCG 0x4e5853 (field) and java.util.Random 73
  (presence). npm test 49/49, e2e 40/40.
- Shared core: the app engine (`.AI/web/src/core-render.ts`, main 38dd378)
  draws one core in its own canvas with a radial falloff on min(w,h)/2. The
  site's field is a full-viewport sky with its own chapter forms, so the
  exact formula would black out the sky's sides; the site keeps linear
  feathers + radial corner falloff (published a8371d0e). Adopting the
  versioned module is planned after app Preview 0.3.42, when it ships.
- Not released: `website` also carries 8cbe5d7 (Preview 0.3.42 AI shell, other
  session); release only once that commit is cleared for production.

# Accessibility, stable visual-test mode, radial field falloff — 15 November 2026 (PUBLISHED: production a8371d0e, source e3bb8c9)

- release:prepare candidate 4e905a16 from e3bb8c9. The first two promote
  attempts stopped at the AI gate (ai.nexusnxs.com/readyz 503 "warming",
  backend restarting elsewhere); production stayed on 27cd5494. Promoted once
  readyz was "ready": 13 routes, navbar, headers, AI health verified. Live:
  `?nxs-still` passes pixel-identical twice (1440 + 390, 14 stops), axe 0
  violations on 9 routes × desktop/phone × reduced/no-preference. Rollback
  target: 27cd5494.

- Visual-test contract: `?nxs-still[=seconds]` (or `html[data-nxs-still]`) adds
  `html.nxs-still`, renders the seeded field (seed 0x4e5853, presence seed 73)
  with the entrance complete and the clock frozen at the given seconds (0 by
  default), redraws only on scroll/resize, and freezes CSS animations,
  transitions and carets. Two fresh loads give pixel-identical screenshots
  (home, 14 scroll stops incl. half-way dispersed phases, 1440 and 390). New
  e2e test pins it. Fix found on the way: in reduced motion / still mode the
  sparse redraws were counted as strain and shrank the particle budget after
  a few scrolls; the adaptive budget now runs only while animating.
- Field edge: third mask layer, radial falloff toward the corners (like the
  app core), on top of the linear feathers. Dispersed phases checked on
  screenshots: no hard cut at any canvas edge. The shared core module from
  the app session (local_9ac248d4) is not available yet: when it lands, vendor
  it into app/components and replace the local copy (next step).
- Accessibility: axe WCAG 2.2 AA + best-practice on 9 routes × desktop/phone ×
  reduced/no-preference: 0 serious/critical; the only finding (moderate
  `region`, phone brand link outside landmarks) fixed with a `nav` landmark.
  Keyboard walk: every Tab stop has a visible ring and is not hidden under
  the nav (skip link sits above it, z-index 9999). New e2e test: phone axe
  with best-practice. Reduced motion stays the calm narration: composed
  forms, no ambient drift, chapter change only on scroll.
- Gates: npm test 49/49, e2e 40/40. Reload + fast fling, 5 runs, local vs
  live: desktop p95 8.1/4.5 ms (noise band seen before), phone 4x 25.0/24.8
  ms, p99 29.4/29.2, 0 long tasks on both.

# /security and /downloads layout — 15 November 2026 (PUBLISHED: production 27cd5494, source 0ab2d44)

- release:prepare candidate 6acf2db8 from 0ab2d44; promote verified 13
  routes, navbar, headers and ai.nexusnxs.com/healthz. Live computed styles
  match the local build. Rollback target: da27beb0.

- /security data flow (≥821 px): statement and checks now share the first
  row, the flow line closes beneath (before: empty right cell beside the title
  and empty left cell beside the checks). /downloads: "Come verificare" icon
  gets the accent colour and 28 px gap like "Cronologia release" (was glued
  to the title); release card on phones (≤560 px) stacks icon above title, so
  the title uses the full card width (was squeezed into 224 px).
- Screenshots checked at 1440/1000/390. npm test 49/49, e2e 38/38. CSS only.

# Layout polish pass — 15 November 2026 (PUBLISHED: production da27beb0, source f7377f3)

- release:prepare candidate a21a900a (full gate) from f7377f3; promote
  verified 13 routes, navbar, headers and ai.nexusnxs.com/healthz. Live
  check on nexusnxs.com/desktop: 4 columns at 1440, 2x2 at 1000, 1 at 390;
  card title gap 43/30/28 px; footer CTA 248 px right-aligned, full width on
  phone. Rollback target: e5a35b6c.

- Reviewed every route (/, desktop, downloads, security, status, privacy,
  terms, maintenance, 404) at 1440x900 and 390x844 with reduced motion. Light
  and dark OS preferences render the same single cosmic theme (by design:
  `color-scheme: dark`). CSS-only fixes in `app/narrative.css`: footer CTA was
  stretched to 640 px (now auto width ≥248 px, aligned right ≥801 px; full
  width on phones unchanged); product facts on inner pages now align with the
  page column (were 72 px vs 100 px at 1440); feature cards lost the 300 px
  min-height and the 75 px gap above titles (now 28–44 px); four-card grids
  go 2x2 at 801–1179 px instead of leaving an orphan card.
- Gates: npm test 49/49, e2e 38/38. Web vitals (median of 3, cold cache,
  scripted taps/keys/scroll): local build / production e5a35b6c —
  home desktop LCP 84/208 ms, CLS 0.0007/0.0007, INP 16/16 ms; home phone
  (4x CPU) LCP 368/472 ms, CLS 0/0, INP 56/56 ms; /desktop desktop LCP
  120/232 ms, CLS 0.0027/0.0027, INP 16/16; /desktop phone LCP 484/640 ms,
  CLS 0/0, INP 48/48. Phone load has 3 hydration long tasks (~290 ms total at
  4x throttle) on both builds, before any interaction. Reload + fast fling, 5
  runs: desktop 4.2/8.5/17 ms local vs 4.2/4.3/8.3 live, phone 12.6/25.1/33.6
  vs 12.5/24.9/29.2, 0 long tasks on both; the shift vs 14 Nov affects live
  too (machine load from other sessions), runtime JS unchanged.
- Still open (not changed): /security data-flow has an empty left column at
  wide widths; /downloads icons sit above headings. Next step: decide those
  with the owner, or a dedicated layout pass.

# Phone check of production e5a35b6c — 15 November 2026 (Galaxy S25, Chrome 157)

- Measured through Chrome remote debugging over ADB, on nexusnxs.com
  (360x673, DPR 3, tier balanced). Hero: rAF 60.0 fps, p95 16.7 ms, paint
  4.6 ms. Reload + immediate scroll: max arrival speed 0.66/s, no instant
  composition. Real touch swipes (adb input swipe): 61.7 fps, p95 16.8 ms,
  1 frame over 20 ms out of 371, paint 3.5 ms.
- 120 Hz: the display switches to 120 Hz, but Android gives Chrome's
  animations the "normal" frame-rate category, which is 60 Hz on this phone
  (frameRateCategoryRate normal=60, high=90; app vsync 16.67 ms). A nearly
  empty page in the same tab also runs at exactly 60 fps, with 0 frames under
  10 ms. This is a browser/OS policy that a web page cannot override. The
  runtime itself is frame-rate independent: the 120/144 Hz tests are the
  paced-rAF ones on desktop. Battery saver was off.
- 880 particles on the phone is the intended density cap (`fieldCap`:
  balanced 1600 × 0.55 on screens this small), not a stuck adaptive budget:
  the budget starts and stays at the cap. An earlier note here claiming a
  recovery bug was wrong and has been corrected; nothing was changed in code.

# Continuous narrative + jank-free field — 14 November 2026 (PUBLISHED: production e5a35b6c, website 5658eb9)

- release:prepare candidate 9e087e7d (full gate: security, tests 49/49, e2e
  38/38, dry-run); promote verified 13 routes, navbar, headers and
  ai.nexusnxs.com/healthz. Live on nexusnxs.com, reload + fast fling, 3 runs:
  desktop p50/p95/p99 4.2/4.3/8.3 ms, 0 long tasks; mobile emulated 4x
  12.4/20.8/25.2 ms, 0 long tasks. Rollback target: 9b73e8d7.

- Owner request: one continuous, fluid story with no lagging frame. Chapters
  now hand over: sigil → helix → reactor → bridge current → saturn → bridge
  current → torus → closing galaxy above the footer. Screen/copy chapters use
  a soft `stream` of stars instead of an empty sky; the footer has a breathing
  `horizon` galaxy. Between forms the cloud turns as one vortex with depth
  parallax (`vortexFlight`, 0 at both ends so forms land exactly). Story
  anchors are pulled inside the reachable scroll range, so the last form lands
  complete at the very bottom (before, the torus→footer change stalled
  half-way because the footer top is below max scroll).
- Text choreography: reading blocks rise in and drift out with the scroll
  (`chapterChoreo`, reversible, staggered lines, soft blur in transit on
  desktop only). Written inline on the moving elements only; at rest the
  inline style is removed (opacity 1, no transform/filter), so reading blur
  keeps its backdrop. Reduced motion: no choreography (e2e/axe unchanged).
- Jank root causes found with CDP traces (4x CPU, 390x844 DPR 3): per-grain
  arc paths + rgba() strings (~46 ms canvas per frame) and `--nxs-scroll`
  rewritten on <html> every scroll frame (~1 s of style recalc per 4.5 s
  fling, even as a registered non-inherited property; no CSS uses it). Fixes:
  pre-rendered round sprites/fillRect, threads batched in 6 opacity strokes,
  reading halos in viewport coordinates with a cheap reject, typed arrays
  (no per-grain objects), DPR ≤2 and ≤4 MP backing store, density scaled to
  screen area (≈55% on a phone), `--nxs-scroll` published only when scrolling
  rests (140 ms), hero title opacity written on the h1 itself.
- Measured, reload + immediate fast fling to the bottom and back, 5 runs,
  headless Chrome, same machine, baseline = production 2475ed7 / new:
  desktop 1440x900 frame p50/p95/p99 8.4/16.7/20.9 → 4.2/4.3/4.4 ms, >20 ms
  2.3% → 0.1%; mobile emulated (390x844, DPR 3, 4x CPU) p50/p95/p99
  54/92/208 → 12.4/16.8/20.9 ms, long tasks 442 (31.4 s) → 0, canvas paint
  45.8 → 5.9 ms. CONTINUITA method (paint ms hero/during/after): 1440x900
  ~9.7/8.5/7.3 → 2.4/2.0/2.6; 390x844 ~10.2/8.0/4.1 → 1.4/1.4/1.7.
  One frame per run can still reach ~50-60 ms right at reload (first draw).
- Verified: npm test 49/49, e2e 38/38 (app-card form assertion now `stream`).
  Not checked on a physical phone or a real 120/144 Hz display. Next: check
  on a real phone; consider OffscreenCanvas in a worker if a device still
  drops frames.

# Breathing core — 14 November 2026 (PUBLISHED: production 9b73e8d7, website 2475ed7)

- Released from a clean worktree at 2475ed7 (candidate 2ec88a5c: tests
  47/47, e2e 38/38) because another session was editing the shared checkout;
  candidate b5bbe228 from the shared folder was NOT promoted. Live check:
  reload + fast scroll on nexusnxs.com, max arrival speed 1.9/s at 60 Hz and
  1.2/s at 144 Hz. Incident: removing that worktree with --force followed its
  node_modules junction and emptied .SITE/node_modules; restored with npm ci
  (esbuild, wrangler 4.149.0, workerd verified). Never junction node_modules
  into a worktree that will be force-removed.

- Owner request: a softer, less static core that breaks apart and re-forms,
  zooming in and out. The hero sigil and the ringed reactor now breathe on a
  ~13.75 s cycle (`coreBreath`/`breatheCorePoint`/`coreZoom` in
  `particle-drift.ts`, pure functions of ambient time, so identical at
  30/60/120/144 Hz). Cycles alternate a bloom (grains expand on a coherent
  swirling flow, core zooms in ~10%) and a collapse (grains spiral into a
  dense heart, core zooms out); each grain has its own stagger, so the form
  dissolves and re-forms in a wave. C²-continuous: no jumps at cycle edges
  (unit test). Breath fades in over ~3 s after the entrance; reduced motion
  keeps the form composed (e2e). Sigil arms turn a little faster and ripple.
- Performance: grains resting in one chapter compute only that chapter's
  geometry (previously both). Headless 1440x900, same machine, before/after:
  hero 10.08/10.15 ms paint, during scroll 10.64/10.18 ms (p95 frame 29.5/15.5
  ms), after scroll 9.68/9.06 ms; 390x844 after scroll 6.50/6.27 ms.
- The same breath is in the AI app core (`.AI` web/src/core-breath.ts, WGSL +
  Canvas fallback); the edge AI shell was resynced with it.
- Reload + immediate scroll (owner: "la forma si compone all'istante… lag
  devastante"): scrolling past 65% of the viewport set the entrance complete
  in one frame. The entrance is now integrated state: scrolling past 20% makes
  it hurry (speed ramps smoothly, ~1.6 s) and grains fly on their arcs straight
  into the current chapter's form; background stars fade instead of popping.
  Measured max arrival speed after reload + fast scroll (paced rAF): 60 Hz
  57.5/s → 1.8/s, 120 Hz 65.8/s → 1.5/s, 144 Hz 69.9/s → 1.3/s. New e2e.
- Verified: npm test 47/47, e2e 38/38 (breathing + reload/scroll tests). Not
  checked on a physical phone or a real 120/144 Hz display.

# Preview 0.3.40 — 14 November 2026 (PUBLISHED: production bd6996f8, website a14d9fd)

- Windows v0.3.40-preview.1 published and verified on GitHub; public AI shell
  synced from main (integrated window controls are desktop-only; Ctrl+,
  settings, modern live chip and soft touch press reach the web app).
- Gates: npm test 46/46, e2e 36/36; release:prepare candidate bd34cf5d,
  promote verified 13 routes, navbar, headers and ai.nexusnxs.com/healthz.
- Next: physical phone check of the sand interaction and touch press.

# Particle field rebuild — 13 November 2026

- Formation: per-chapter geometry is computed once per frame (no per-grain
  `matches()`/dataset reads); chapter changes no longer morph point to point.
  Grains leave the old form outward along a curved arc with a common gentle
  swirl and land in the next form from outside, in a staggered wave
  (low-discrepancy order), dimming slightly in flight. The page-load entrance
  gathers from beyond the field the same way. Rotation follows a damped
  scroll (pitch 0.62 instead of 1.15) so forms never flatten edge-on.
- Scroll cost: the sticky hero geometry and word halos are sampled only when
  scroll changes (or every 500 ms while settling), not with createRange on
  every frame. Measured headless 1440x900 after scrolling: 10.45 ms paint at
  ~98 fps vs 16.3 ms at ~60 fps on the published build.
- Edges: the canvas feathers out on all four sides (CSS mask) and a fixed
  progressive blur veil softens content at the top, bottom, left and right
  viewport edges (below navigation, above content, pointer-events none).
- Hand interaction: zero-gravity sand (`advanceSand`). Only a moving hand
  pushes; every grain scatters on its own heading plus a sideways wake, glides
  loose (~190 px over 1.5 s for a 350 px/s stroke), rests, then re-gathers in a
  staggered critically damped wave (~4 s), frame-rate independent (tested at
  30/60/120/144 Hz).
- Reload: `history.scrollRestoration = 'manual'` so a reload no longer freezes
  and jumps down to the old position after load.
- Verified: npm test 46/46, e2e 36/36. Not yet verified on a physical phone.


- Live verified: update feed 200/302/404 as designed, manifest signature
  valid, /sandbox/v1 CSP without network, new photos served (103 KB).

- Commit b6dbf8a: download metadata v0.3.37-preview.1 (GitHub assets
  verified), AI shell synced, new worker routes `/updates/preview/*` (signed
  manifest/latest.yml proxied ≤512 KB, installer 302 to the GitHub asset,
  everything else 404/405) and `/sandbox/v1` (HTML preview host, CSP without
  network, frame-ancestors only the AI app). Desktop photos recaptured from
  the current UI (2x supersampled, 256 colours, 68/103 KB).
- Verified: npm test 45/45, e2e 35/35 (new update-feed test included).
- Operation: release:prepare → release:promote → push website → live check
  of /updates/preview/release-manifest.json and /sandbox/v1.

# Preview 0.3.34 download, PC photo frame, entity layout — 8 November 2026 (superseded)

- Download metadata synced to v0.3.34-preview.1 (GitHub release verified:
  installer 113212163 bytes, SHA-256 C13F8435…C0C4).
- /desktop frame: no inner padding/fixed ratio, so the 1090×613 capture is
  shown whole (composer and Control Center visible); "APP PC REALE" moved into
  the frame's top bar instead of covering the send button.
- Product photos recaptured after the app's home fix (entity in its own slot,
  no longer behind the title); 45 / 43 KB.
- Removed the scroll-driven reveal added in the previous release: it doubled
  the site's own motion system and made the home card hover test flaky
  (3/9 failures before, 0/6 after).
- AI shell resynced from AI source c0c476f.
- Local checks: unit 45/45, e2e 34/34, performance budget OK.

# One cosmic theme for the site — 8 November 2026 (PUBLISHED)

Commit 9d0ae68. Gate: unit 45/45, e2e 34/34; candidate a8205e88. Production
version 90096cc2-966d-446a-87c8-ddd2564b9f5d (13 routes, AI readiness verified);
browser check on nexusnxs.com and ai.nexusnxs.com (new app, WebGPU, Online).
This checkpoint edit is uncommitted; nothing pushed.

- Palette: every violet/indigo literal in `app/globals.css` (112) mapped to the
  app's cyan hue (182°) with lightness preserved; final "Tema unico" layer adds
  the app tokens (#020405 ink, #4be7e9 cyan), radial cosmic background, glass
  surfaces with luminous hairline, gradient accent text, cyan primary buttons
  with dark text, dark-glass security/architecture bands (AA contrast),
  scroll-driven reveal (`animation-timeline: view()`, reduced-motion aware)
  and cross-document view transitions.
- Dead CSS removed: 178 rules whose selectors only referenced classes absent
  from app/worker/public markup (≈19 KiB source); app CSS 100.9 → 86.7 KiB
  built (budget 100). Unused `public/products/desktop-core.png` removed.
- Product photos replaced with real captures of the unified desktop UI
  (isolated Electron profile, demonstrative conversation, status pill hidden
  only in the photo because the test profile has no AI engine), quantized
  PNG 50 KB each.
- AI shell resynced (Markdown tables/callouts/formulas, edit-and-resend,
  export, short-window layout).
- Local checks: unit 45/45, e2e 34/34 (incl. WCAG A/AA on core routes and the
  AI startup spec), performance budget OK.

# Single NexusNXS AI web app at the edge — 7 November 2026 (PUBLISHED)

Commit f1613b1. `release:prepare` passed the full gate (45 unit, 34 e2e incl.
WCAG A/AA, security, dry-run); candidate 25d139ec. `release:promote`: production
version b8dc8fae-cce2-4078-b20e-a742d75833b4, 13 routes verified, AI readiness
verified. Browser on https://ai.nexusnxs.com/: new app, WebGPU, Online, live
voice button, no service worker left, zero console errors. Rollback target:
the previous production version (automatic rollback was not needed).

`ai.nexusnxs.com/` now serves the single NexusNXS AI web app (React/WebGPU,
built in the AI source `web/`), identical on the gateway and on this edge. The
classic public shell is retired in the AI source. `sync-ai-shell` now refuses
to run unless the AI web build exists (`PUBLIC_AI_BUILT`). The edge shell adds
`Permissions-Policy: microphone=(self)` for live voice. The service-worker
artifact is now a cleanup worker: it deletes old `nexusnxs-ai-shell-*` caches
and unregisters itself.

Local checks before release: rendered-html 19/19; `ai-startup` e2e rewritten
for the new app, 5/5 at 320/844/1440 (edge CSP, no CSP errors, no horizontal
overflow, axe WCAG 2.1 AA clean, sidebar persistence, Ctrl+K palette, offline
error ends the turn). Planned: commit → `release:prepare` (full
`verify:release` gate + candidate upload) → `release:promote` with automatic
rollback. Not pushed to GitHub from this session.

# Published desktop/web scope — 26 October 2026

Production Worker a37e5c89-3987-485a-8720-bc6a4d0055f5 serves application code
fac96da. Candidate587d06c5 passed the complete release gate:45 unit and39 browser
checks, dependency/signature audit, performance budget and deployment dry-run.
GitHub Security verification40398928016 passed. Previous production5a782d3d
is retained as rollback; this checkpoint changes documentation only.

Public verification confirms13 routes, the Android-to-desktop308 redirect,
HTTP404 for the withdrawn Android screenshot, and current SHA-256 bytes for
both desktop photographs. Main/public AI shells match, readiness is200 and four
live profiles pass settings, touch/voice presentation and CSP checks with a
synthetic microphone denial. Offline draft/attachment/reconnection checks pass.
Native Android AI/iOS source, assets and downloads are retired; Control remains.

The reduced-motion canvas now survives layout/resize/scroll and live system
preference changes without a permanent animation loop. Desktop and mobile
screenshots were inspected, including the corrected PC image spacing. These
checks do not certify human voice quality, every device or commercial readiness.
Windows download remains0.3.33 Preview; no new installer was built or installed.

## Adaptive motion correction — 26 October 2026

A real reduced-motion preview exposed a blank canvas after layout observation.
The backing store now resizes only when physical dimensions change; layout,
scroll and OS preference changes request a single coalesced static repaint.
Preference changes resume/stop animation without rebuilding the particle field.
A browser regression checks actual painted pixels, resize, scrolling and frame
counts, including a live preference change. Three focused browser checks and
45 source tests pass; the complete 39-case release gate follows this revision.

# Desktop and web product scope — 26 October 2026

The public native Android AI/iOS clients are retired by owner decision. The site
now presents Windows and the web, removes the native Android download card and
navigation, and redirects the old Android product URL to the desktop page. The
private Control app is unaffected. Shared Core zoom remains in the canonical AI
shell. Native source/screenshot cleanup is complete, and both current desktop captures
are replaced with inspected Electron screenshots. No new production deployment yet.

Typecheck, lint, build, performance budget, 45 unit and 37 browser checks pass.
Windows captures are from the current isolated Electron UI; conversation content
is a synthetic demonstration. Keep current Worker/rollback until exact-commit CI
and release preparation/promotion pass. Native public APK assets and their three
obsolete Dependabot branches are withdrawn; private Control is retained.

## Routine shell activated and verified — 25 October 2026

Source2b6440e passed CI40224943404 and45unit/36browser release checks,
security, runtime, performance and dry-run. Candidate4c9accc8 was promoted as
Worker5a782d3d-491f-4e63-89d4-7f8e317d94df; rollback6dc3c1f6 is retained.
Fourteen public routes and independent AI readiness pass. Four live HTTPS
profiles, including200percent text and landscape, pass canonical local/public
HTML, Core touch geometry, covered pause, private diagnostics and CSP checks.
The final landscape image was inspected. No model or immutable native download
was promoted. Cold service startup, human voice, physical iOS and production
signing remain separate open gates. Documentation does not change deployed code.

## Routine recovery and covered-scene shell — 25 October 2026

Canonical main shell adds opt-in text-only tab draft recovery, explicit reset,
private count/timing diagnostic download and pause behind open settings dialogs.
Existing Inter, icons, layout and particle scene are reused. No automatic sends
or attachment persistence; default recovery remains disabled. Browser tests
cover reload, clearing, privacy and the first frame without provisional icons.

45 unit checks and nine focused startup/settings/recovery browser checks pass.
The full 36-browser security/runtime/performance release gate, exact-commit CI
and activation remain required before promotion. Retain Worker6dc3c1f6 and its
rollback until then. Native downloads and active model remain unchanged.

## Interactive Core final activation — 25 October 2026

Source539e94f passed CI40218936469 and45unit/35browser release checks,
security, runtime, performance and dry-run. Candidate497cfce7 was promoted
as Worker6dc3c1f6-ee7d-4ff6-b507-f02181e19645; rollbackb26f5c07 is retained.
Fourteen production routes and independent AI health pass. Four actual HTTPS
touch/text profiles pass including200percent text, cancellation, compact
Core face picking, canvas above composer glass and no CSP errors. Local and
public HTML match canonical main9e96545 and readiness is200. The final
landscape image was inspected: the Core is whole above the feathered glass.
No native download or model was promoted. Physical iOS and human voice remain
separate acceptance gates. This documentation does not change deployed code.

## Compact Core glass-layer correction — 25 October 2026

Canonical main9e96545 keeps compact particles and their face hitbox above
composer glass. Eight touch/layout/motion profiles pass actual face-point
picking, canvas layering, cancellation and reversal; canvas never intercepts
input. The preceding interactive shell is already live as Workerb26f5c07.
This final visual correction requires exact-commit CI and a new full candidate
gate before promotion. Public native downloads and model admission are unchanged.

## Interactive Core and daily-use shell candidate — 25 October 2026

Canonical shell synchronized from main68ea818. The Core follows held touch,
shrinks and reveals chat progressively; reversal/cancellation restore full
presentation without ending media. Controls stay clear of the composer.
The same source also adds local appearance settings, stable streamed blocks,
exact code downloads, microphone-loss recovery and private duration-only
interaction observations. Eight actual touch profiles,35 voice unit tests,
four offline formats and four synthetic conversations pass; source suite
1257PASS/2SKIP and28 Samsung native tests pass. Website45unit/cloudcheck pass.
Exact-commit CI and the full release gate precede promotion; preserve current
Workerf4d67bde and rollback. No native release or model promotion is implied.

## Compact voice deployed — 25 October 2026

Code84c64cd passed CI40210622355 and the full45unit/32browser release gate,
including security, runtime, performance and dry-run checks. Candidate
fe37b3b3 was promoted as Workerf4d67bde-b85e-4c25-a2d5-4f8af7a6d5a6.
Fourteen public route/header/navigation checks and independent AI readiness
pass. Both local and public shells match the canonical application source
apart from response nonces. Four actual live viewport/text profiles pass,
including200percent text, compact Core/end-call hitboxes and CSP checks;
microphone access was denied synthetically, not recorded from hardware.
Rollback13478bda remains available. No native release or model promotion.
This documentation does not require re-deploying the unchanged tested code.

## Compact voice shell candidate — 25 October 2026

Canonical shell synchronized from main7c97be0: full/compact voice presentation,
Core-only downward swipe, persistent audio/history, shared end-call symbol,
adaptive compact particle opacity and framing. Main CI passed on exact source;
1249 unit tests/2 skips, eight presentation layouts, four synthetic voice
conversations, four offline formats and27 native tests pass. No model, cloud
setting or published native download changes. Production remains13478bda
until exact-commit site CI, full release gates and candidate promotion pass.

## Adaptive web interface deployed — 25 October 2026

Sourcea426447 passed CI40188964821 and the complete45unit/32browser release
gate, dependency signatures/audit, runtime, performance and dry-run checks.
Candidatea8e29a32 was promoted as Worker13478bda-e9a8-4a01-9396-ed7a761acf2b.
Fourteen public route/header/navigation checks and independent AI readiness
pass. Five actual live settings/CSP/text profiles pass. Rollback959b26aa
remains available. The canonical shell includes adaptive settings, current
activity presentation and attributed image results; image-provider selection
is implemented and corrected on the separate main backend. No native release,
model promotion or full physical voice acceptance is implied.
## Adaptive settings and web photographs — 25 October 2026

Canonical shell synchronized from main5dbd509: responsive tabbed settings,
shared neutral controls/motion, transient voice preferences, one observed
activity step, and explicit attributed Wikimedia photo lookup. Search uses
bounded fixed-host raster previews via local Blob URLs, without widening CSP.
History keeps source links; previews are session-only. No native installer or
model promotion. Main checks pass1218tests/2skips, responsive settings/CSP,
offline/reconnect, late-result cancellation and synthetic browser voice.

Production currently runs Worker959b26aa-3a94-4f33-877f-3b8899d41189 from
site4733274 after its full release gate; rollback1ebc5850 remains available.
This new source still requires exact-commit CI and the full release gate
before candidate promotion. Preserve production until those checks pass.
## Progressive voice candidate — 24 October 2026

Canonical public UI synchronized from main8940d5e: progressive bounded audio,
complete segment playback, cancellation of prefetched clips and explicit
browser echo-cancellation admission. Duplex remains local opt-in pending
physical microphone/speaker validation. Source check and45unit tests pass;
full release gate and exact-commit CI must precede promotion. Preserve the
current Worker1ebc5850 and rollback. No model or native installer change.

## Voice corrections deployed — 24 October 2026

Code9dfe4241f5cc498923bd895a1c1aea58ca418026 passed CI40086306065
and the complete45unit/32browser release gate. Candidate5b8905ff was
verified before promotion as Worker1ebc5850-1bfe-4850-8b01-eb5527ab3007.
Fourteen public route/header/navigation checks and AI readiness pass; five
live settings/text/CSP profiles and isolated offline/reconnection checks pass.
Rollback b7892ef8 remains available. Public HTML contains the language/capture
fixes; duplex remains local opt-in. Human voice acceptance and a model
quality/latency comparison remain open. No native release or model promotion
is implied. This documentation records the deployed code without changing it.

## Voice turn corrections prepared — 24 October 2026

Canonical public UI synchronized from main: preserve detected/selected speech
language for numeric answers; crop waiting silence with pre-roll/tail; reject
overlong speech without truncated commands; suppress late audio after spoken
or Core interruption. Duplex stays local opt-in pending human acceptance.
No model, cloud setting or download target changed. Run the full release
gate, exact-commit CI and candidate/production verification before promotion.
Existing production b7892ef8 and rollback remain available.

## Adaptive settings promoted — 24 October 2026

Website code6fe054da7fd8a6e8e74b1243c040517ec28937ab passed CI40076772235
and the full45unit/32browser release gate. Candidate
1f4e4f0a-96a0-4dbb-9bf5-4c1f1c2a2565 was promoted as production Worker
b7892ef8-3231-41a9-90eb-ffe24e007e44. Fourteen route/header/navigation
checks and independent AI readiness passed. Five live profile/CSP scenarios
and four cached offline/reconnection scenarios passed after deployment.
Rollback3e035638-242d-4dd1-9d7e-dd0ef4d16af7 remains available. This note
records deployment; it does not change the tested UI bundle or certify native
Windows installation, speech quality or commercial readiness.

## Adaptive settings candidate — 24 October 2026

Canonical AI settings shell synchronized from main source: one surface,
compact preference rows, container-based enlarged-text adaptation, native
pickers and the existing shared font/icons. No extra dependency or font added.
Full local release gate passes45unit/32browser tests, including WCAG A/AA
on the open settings dialog and reachable controls at200% text. Current
production remains3e035638 until the candidate passes CI and promotion.
Windows public downloads still reference the existing verified release;
no new Windows installer is implied by this web update.

## Tooling patch promoted — 24 October 2026

Website source 08851f001a20ff3fa73aaa29829991589d5657ca passed the full
local release gate and GitHub verification 40042909190. Candidate
4722ca96-12df-4ed4-aa48-c1fc6cda54cd was promoted as production Worker
3e035638-242d-4dd1-9d7e-dd0ef4d16af7. Fourteen route/header/navigation
checks and independent public AI readiness passed before and after promotion.
Previous production 85384536-25ed-4302-ba33-206914569627 remains available
for rollback. This is web deployment evidence, not desktop/native or
commercial readiness certification. Post-deployment responsive/offline
checks are recorded in the owner operational checkpoint.

Full local release gate passed after the Undici patch: 45 unit tests, 31 browser tests, signatures, audit, runtime, performance and deploy dry-run. Fresh CI and candidate promotion remain pending.

# Undici tooling patch candidate — 24 October 2026

The existing Undici override advances7.30.0 to7.30.1 for the newly updated
EventSource advisory. The matching lock entry is the only dependency changed;
it is development tooling, with no direct application EventSource import.
Registry signatures/attestations and vulnerability audit pass. The complete
Worker/browser release gate and exact-commit CI must pass before promotion.
Existing production85384536 and its verified rollback remain available.

# Production UI and live offline checks — 24 October 2026

Website code8e1206e passes CI40040111018 and the complete release gate:
45unit tests,31browser tests, dependency signatures/audits, Worker runtime,
performance budgets and deployment dry run. Candidate cb8183a4 was verified
before production promotion. Active Worker85384536-25ed-4302-ba33-206914569627
passes14routes/header/navigation checks and independent AI readiness.

Five settings/text/CSP profiles and four real cached offline/reconnect layouts
pass after promotion. The previous Worker remains available for rollback.
This documentation update records deployment of8e1206e, not a new bundle.
The AI backend's later search-query patch awaits its separate runtime repair;
no Windows installer or private Control artifact was published by this release.

# Centered Core and recoverable voice candidate — 24 October 2026

Canonical AI shell synchronized with the current application source. A grid
constraint keeps the idle Core centered while preserving the extended desktop
field. Voice checks recognition availability before acquiring the microphone,
refreshes an unavailable capability on retry and fits above actual controls,
including compact200% text. Settings use shorter headings without broken words.

Application checks pass24 Core layouts, voice availability/recovery and five
settings/CSP profiles; these are separate from site release qualification.
The final site release gate, exact-commit CI, production promotion and live
offline/readiness checks follow this source commit. Existing deployment and
rollback remain unchanged until those operations succeed. Public downloads
still point to immutable Preview0.3.33; no new Windows installer is implied.

# Production promotion verified — 24 October 2026

Codee0dd5e8 passed Security verification CI40031204504 and release:prepare:
45unit tests,31browser tests, dependency signatures/attestations and audit,
local Worker runtime, performance budgets and917.02KiB deployment dry run.
Production Worker ea79602c-059e-44b5-955d-e1efa904703c was promoted and verified
across14routes, navigation/headers and independent AI readiness. Its source
contains main80563cc canonical AI shell and verified Preview0.3.33 downloads.

After promotion the AI settings/header pass five viewport/text scenarios;
cached reload/history/drafts/attachments/font/reconnect pass four live layouts.
The server is ready and one real non-arithmetic Italian chat succeeds. These
are measured smoke checks, not a guarantee for every device or service SLA.
The existing rollback is retained. Production signing, human voice/echo and
commercial readiness remain separate; no Control APK or private data published.
# Web/app alignment and Preview 0.3.33 — 24 October 2026

The canonical AI shell now matches main80563cc: rounded shared offline symbols,
no vacant idle status slot between settings/download, and coherent collapsible
settings cards. The Apache symbol license ships with the shell. Browser checks
cover five profile/text layouts in the AI source and31 complete site scenarios,
including first streamed paint and reload; all pass before final preparation.

Public release metadata0.3.33 is synchronized from the published GitHub manifest
and remote asset digests: Windows0.3.33 and Android6.5.25. Control remains private.
Transitive tooling Zod4.4.3 was replaced with4.6.7 in the existing supported
range; registry signatures/attestations and npm audit pass. No findings ignored.
Source publication, final release:prepare and production promotion follow;
none of these source checks alone certifies deployment or every device.
# Preview 0.3.32 synchronization — 23 October 2026

Canonical public AI shell synchronized from main 890093b. This includes the
current neutral settings, collapsible conversation/voice/device-data sections
and offline installation artifacts. Production promotion is still pending.

The release audit found GHSA-mrhx-c7xc-m3w5 in transitive development dependency
zod4.4.3. Updating within the existing supported range changed only zod to4.6.7;
no advisory suppression or severity change. Registry verification now passes
349 signatures and96 attestations; npm audit reports no known vulnerabilities.
Lint, TypeScript, build/performance budgets and all45 unit tests pass. Full
runtime/browser/deployment gates and metadata sync follow published Preview
asset verification. Source checks alone do not establish deployment readiness.
Local inference/cloud-off policy and existing rollback remain unchanged.
# Offline installation and Vite patch — 21 October 2026

The existing sync now publishes the canonical AI manifest and service worker
alongside its HTML. GET/HEAD installation artifacts remain available at the
edge without forwarding credentials or depending on the inference tunnel.
The worker versions caches by shell content, preserves unrelated caches,
intercepts only root/index navigation and never caches API/readiness data.
Navigation timeout and quota failures retain the current usable shell.

Vite8.2.4 replaces vulnerable8.2.2 within the existing release line. No other
locked dependency version changed. Registry signature/attestation and npm audit
checks pass, followed by 45 unit tests,31 browser tests, local Workers runtime,
performance budgets and deployment dry run (894.06KiB Worker). Four offline
browser scenarios on the current source and four on existing production also
pass; live production still contains the previous settings, as recorded.

On Windows, npm marks three locked optional WASM helper packages extraneous
even after prune and a fresh lockfile install. These are reproducible optional
platform dependencies, not proven abandoned application code. They remain in
the lockfile for other platforms; strict TypeScript unused checks pass. Do not
describe this npm diagnostic as an entirely clean dependency tree.

This is source verification only. Public AI readiness is still503; the latest
checked inference candidate remains blocked by the distribution security gate.
No upload or production promotion occurred. Existing production and rollback
remain unchanged. Cloud inference remains disabled.

# Neutral web settings verified; production still held — 17 October 2026

The next synchronized source adds collapsible conversation, voice/connection
and device-data sections. Native pickers inherit neutral surfaces where the
browser supports base-select; other systems retain their native picker.
Status reads are bounded and discarded after close; voice availability is
distinct from AI readiness. Local JSON export warns about its unencrypted
download, and confirmed deletion calls the existing stream/memory reset.
Five isolated viewport/text checks cover open pickers,200% text, expanded
sections, CSP/keyboard, late status replies and synthetic history export/delete.
The exact shell passes44 unit tests,31 browser checks, real local Workers
runtime, audit/signature gates, budgets and deployment dry run.

No production deployment or upload was performed: public AI readiness remains
503 because the admitted inference runtime is unavailable. The local Vulkan
alternative remains a candidate; source publication must not be described as
service recovery. Existing production and rollback remain unchanged.

Canonical AI settings now reuse the project design tokens for neutral surfaces,
field backgrounds, text, borders and keyboard focus, with inherited Inter,
48px icon actions and18px backdrop blur. The200% text check exposed a heading
collision with Close; wrapping now retains both controls inside the dialog.
Five isolated browser viewport/text scenarios pass with enforced CSP, save/reset
and Escape focus restoration. No user data was used or sent.

Final synchronized shell passes44 unit tests,31 browser tests, actual local
Workers runtime, registry signatures/dependency audit, performance budgets and
deployment dry run. npm ls reports no invalid/extraneous dependencies, and
TypeScript noUnusedLocals/noUnusedParameters passes. Optional packages are
excluded from the separate plain npm audit; the release security gate retains
its full existing policy. No referenced dependency was removed merely for being
older than its newest release.

This is source publication only. Production956fcc2d remains unchanged because
public AI readiness returns503. Recover the admitted runtime first, then prepare
an exact candidate and use the normal promotion gate. Do not bypass readiness
or claim the live settings have already changed.

# Startup verified; production held by AI readiness — 16 October 2026

UI runtime source a240145 and its canonical shell passed44 Node tests and31
browser tests locally. The remote run exposed a timing race in the new reload
fixture: fixed delays could end between two assertions. The fixture now holds
HTML delivery and restoration completion until explicitly released by the test.
All four startup regressions pass with the actual Worker CSP, real local history,
blob images and reduced motion. The checks are retained, without retry masking.

Candidate1ff79830-e06a-4a0b-9325-481ffe563036 was uploaded but never promoted.
Its source is a240145; this later test/documentation revision needs a fresh exact
candidate after readiness recovers. Do not repeat production promotion or assume
the live website contains these fixes. Production remains956fcc2d. Readiness
returns503; health200 alone is insufficient. The existing promotion/readiness
and security gates remain unchanged. No desktop/Android installer update is
needed for these web and monitoring changes. Final source and full release
checks must be read from their current logs/CI before claiming completion.
# Reload and offline-cache regression candidate — 16 October 2026

The canonical root response covers ordinary GET, service-worker cache requests
with wildcard Accept and bodyless HEAD. APIs remain upstream-owned. Startup also
waits for local history restoration, preventing idle controls before a slow
conversation reload. Four browser cases pass under the actual Worker CSP,
including delayed IndexedDB history, image blobs and reduced motion. The prior
candidate passed44 source tests and30 browser tests; an exact new candidate with
31 browser tests is required for this last refinement. Production remains
unchanged until the independent readiness gate passes; it currently returns503.
# Canonical AI startup candidate — 16 October 2026

The public AI root/index navigation uses one canonical UI instead of depending
on the server version for HTML and a separate shell on tunnel failure. The local
server continues to own all API readiness, authentication and inference. The UI
response is no-store and nonce-protected; blob images and audio retain the same
local-source support as the canonical gateway. Readiness failures remain503.

The shell is generated with the existing sync tool. Startup waits for initialized
controls and a bounded local-font/layout settlement before a short reveal,
respecting reduced motion. Three streaming-browser regressions cover narrow,
landscape and desktop layouts; worker tests verify navigation isolation, nonces
and unchanged upstream readiness responses. These are synthetic browser tests.
Production is not promoted at this checkpoint: the independent AI readiness gate
currently returns503 and must not be bypassed. Previous production is preserved.
# Graphic refinement and Preview0.3.31 promoted — 11 October 2026

Website source 168679539afde6ef16f4b282fd4e781b1471c200 passed the full release gate: 43 Node tests, 27 browser tests, actual Workers runtime, 349 package signatures and zero known dependency audit findings. Immutable candidate 59359312-f4f4-4a71-afb0-2b52df281b4b was promoted through the normal release path as production 956fcc2d-ca66-4bb0-a73a-61f62ec72418. Postdeployment checks passed 14 routes, navigation, headers and independent AI health. No rollback was needed; the prior deployment remains available.

Fresh production browser checks at 320, 390, 844 and 1440 px verify the home action on one line, centered text/icon group, vertical alignment and no horizontal overflow or browser exceptions. The old child font rule caused the narrow-screen wrap and was removed rather than adding another override. The canonical offline shell and verified Preview31 download links are included in the same deployment.

The live AI web app also passes isolated graphic checks at 390 and 1440 px: profile controls are 48 px high, and the composer retains its draft across offline/reconnection without overflow or browser exceptions. No message was submitted and no inference was requested. This is a browser viewport test, not a physical Android or acoustic voice test. Desktop Preview31 is published; no desktop installation or active-server/runtime replacement is included. Runtime distribution audit and commercial prerequisites remain open. This documentation update requires no new deployment.
# Graphic refinement and Preview0.3.31 candidate — 11 October 2026

Removed the legacy16px child rule that wrapped the primary home action at320px; its label now inherits the intended14px typography. The browser regression verifies one line, centered complete text/icon group and vertical alignment at seven widths and three scroll positions. release:sync verified GitHub manifest/hash/size for Preview0.3.31; previous releases are preserved.

The edge offline shell was regenerated through the existing tool from the canonical public AI UI. It includes the already-tested profile styling and browser-local history/reset implementation, plus Preview31 links; this is more than a link-only change. No inference runs at the edge, and no active headless-server restart is included. Full source/browser/runtime/security gates and immutable-candidate promotion are required before publication. Physical Android and human voice are not claimed by this review.

# Preview0.3.30 downloads promoted — 11 October 2026

Website source583c7869d5fa55eeb1eb2bb0bcba4890e9f0d895 passed the full release gate:43 Node tests,27 browser tests, actual Workers runtime,349 package signatures and zero known dependency audit findings. Immutable candidatee5994e88-d0d3-4804-b4a6-a2e7d72b6c69 was verified and the normal promotion completed as production6a155bdf-1f0f-43e9-bcab-36bdc8f4c366. Postdeployment14 routes/navigation/headers and independent AI health pass. A fresh /downloads readback returns200 and the verified Windows0.3.30 link; AIready returns200. No rollback was needed. Public Preview30 retains Preview29 for rollback; Android6.5.24 is unchanged. This is a website download update, without desktop installation or active-server/runtime replacement. Human voice, runtime audit and commercial prerequisites remain open.

# Preview0.3.30 download metadata prepared — 11 October 2026

GitHub prerelease v0.3.30-preview.1 is public with eight verified assets. The existing sync tool verified the public manifest, GitHub SHA-256 digests and sizes before updating only app/data/public-release.json. Windows0.3.30 replaces the public download target; Android6.5.24 is unchanged. Previous production version9580fd57 remains active until the standard full release gate and immutable candidate promotion pass. This metadata update does not install the desktop client or update the headless server; its runtime audit remains blocked.

# Production promoted and verified — 10 October 2026

Source website8bd340bc053eb28f9dd3860ae6bd0ce5aaf86328 passed complete CI
38051859828 and the workstation release gate:43 Node tests,27 browser tests,
actual Workers runtime, unchanged budgets and zero known audit findings.
Immutable candidate8b4e1ea9-4b8b-49b4-b3d8-6b90f3d79851 passed14 preview routes.
The standard promotion path published the same build to production as version
9580fd57-7a33-4b0f-bc8c-f44703ff8750. Postdeployment checks passed14 routes,
navigation, headers and the independently verified AI service. No rollback was
needed; the existing automatic rollback path was retained.

Fresh production Chromium checks also pass centered home text/icon groups and
no horizontal overflow at320/390/768/1440/1920px, including three scroll
positions. Real desktop/Android product image zoom is centered and dismissible
at1440x1000,844x390 and390x844; no browser exceptions were observed.

AI readiness recovered to200 automatically after restoration of its existing
scanner. Its managed runtime uses a pre-existing development-loopback policy;
this does not resolve the separate distribution audit, which still reports60
High/Critical module-level findings on both runtime candidates. Reachability
and the appropriate security profile for a public gateway remain open.
No new runtime installation or audit exception was introduced. The503-blocked
notes below describe earlier checkpoints, not current production availability.
Desktop memory/artifact/recipe changes are source-only after Preview29.

# Candidate verified; CI browser cache corrected — 10 October 2026

SSR commit d86517b passed the complete workstation release gate:43 Node tests,
27 browser tests, local Workers runtime, unchanged size budgets and security
audit (349 signatures,96 attestations, zero known vulnerabilities). Immutable
candidate a3af7717-53b5-44ea-ac9f-a388a1989b70 passed14 preview routes.
Source published. CI source passed; browser verification failed before any
test ran because its launcher forced the workstation cache after CI installed
Chromium in the default cache. The launcher now respects explicit cache settings
and uses the default cache in CI. Rerun the actual CI before claiming it passes.
Prepare a new candidate matching this exact revision before promotion.

Production promotion is still blocked by the separate AI readiness503. The
official local runtime0.32.15 and downloaded0.40.2 both fail the existing
distribution gate with60 High/Critical module-level findings. Candidate hash
and official signature were verified; no runtime replacement or audit bypass.
This is separate from the resolved website Braces dependency roots.

# React/Vite SSR dependency remediation — 10 October 2026

Candidate removes both Braces dependency roots and unused RSC tooling while
reusing all existing pages, CSS, Inter, particle physics and product assets.
The Worker still owns AI proxy/offline, maintenance, nonce/CSP and canonical
host redirects. Explicit SSR preserves metadata, security.txt, status, 404,
GET/HEAD, legacy pricing/trailing slash redirects and release output paths.
The internal RSC protocol is no longer emitted; product navigation uses full
links. Dev builds then serves a local preview; no HMR is claimed.

Clean locked install:349 verified signatures,96 attestations, zero known
vulnerabilities. Dependency graph contains no Braces/micromatch/fast-glob or
Vinext/CommonJS chain.43 tests pass; unchanged size budgets pass. Actual local
Workers runtime and Wrangler dry-run pass. Browser review found and corrected
an unnecessary Suspense hydration fallback and lost motion classes; nine
focused repetitions pass, including narrow/wide hydration of seven routes.
Prepatch independent investigation completed. Postpatch independent review
was interrupted before its final report; a separate parent boundary review
completed instead. This is scoped remediation, not a full security audit.

Next: exact clean source commit, complete release gate, immutable candidate
verification, then controlled production promotion with existing rollback.
No deployment has occurred at this checkpoint. Historical notes follow.
# Website source continuity

## Dependency boundary review — 10 October 2026

Independent read-only investigation reproduced the installed Braces overflow
through fast-glob in a fresh local Node process with a nested pattern below
the character limit. No concrete public HTTP-input path was established:
the identified consumers belong to Next lint configuration and Vinext's
build-time CommonJS/configuration loader. Existing built bundles contained
no affected package/plugin identifiers in a textual scan; this is not formal
provenance verification of the deployed artifact.

The official advisory GHSA-vfj7-8cjw-p6xm still lists no patched release.
Registry checks confirm that updating Vinext alone leaves the affected chain.
Inline configuration can reduce one path but does not remove the dependency;
removing the framework would break the current build/runtime contract.
Outcome: blocked, no vulnerability patch applied and no deployment performed.
Do not suppress development findings, fake versions or downgrade the framework
to make the release gate pass. Adopt a compatible corrected release, then rerun
the reproduction, ordinary glob controls and all existing release checks.
The standalone review evidence is retained by Codex Security outside Git;
this scoped investigation does not certify the complete application repository.

## 10 October 2026

Source now references published Windows Preview0.3.29 and unchanged Android6.5.24,
verified against the public GitHub manifest, asset digests and byte counts.
Cloudflare Vite plugin1.63.1, Wrangler4.149.0 and Sharp override0.35.5 replace the
previous tooling versions; the Sharp advisory is removed. The dependency audit
falls from eleven to seven high findings in the remaining Braces chain.
The source gate, build/performance checks and37tests pass with the final lockfile;
registry signatures pass. The release security gate still fails, so production
is unchanged and no deployment bypass is allowed. These are source updates.

Updated 6 October 2026. Source collaboration branch: `website` in `lapob/nexus-ai`. Application/server/Android source uses `main`; these are separate trees.

The public website remains on its previously verified production version. Local source includes links for Windows Preview 0.3.28 and Android 6.5.24. Release metadata was matched against the public GitHub manifest, asset digest, version and byte count. Production promotion remains blocked by the dependency security gate for GHSA-vfj7-8cjw-p6xm in braces. Do not bypass the gate, fabricate a patched version or claim these links are deployed.

The development dependency source-map-js is updated from1.2.1 to the patched1.2.2 for GHSA-68fv-2mgg-jv7q. Source build, performance and37tests pass after this update and the verified0.3.28 metadata; registry signatures pass. The new source commit requires its own remote check. The release security gate still rejects the remaining braces chain. No production version was changed.

Use Node 24 and `npm ci`, then `npm run cloud:check` for source checks. Production additionally requires `npm run verify:security`, the browser/performance checks and the existing prepare/promote pipeline. No Cloudflare credentials are needed for source work. Leave the agent's internet access disabled unless a task requires it; setup needs dependency access.

Before resuming an interrupted operation, inspect Git and previous logs. Keep current production and rollback identifiers in the private workstation checkpoint. Update this public file with actual source checks and commits, excluding tokens, personal information and local data.

## 2026-12-12 — Sito open source AGPL-3.0 e shell AI index-DycIMj_g (in corso)

- LICENSE (AGPL-3.0 ufficiale) e NOTICE; package.json AGPL-3.0-only; footer con codice sorgente; privacy riscritta (titolare, basi giuridiche, conservazione 24 h / 30 giorni, Cloudflare, diritti, Garante) e termini con licenza e contenuti AI. Shell AI sincronizzata da .AI 115dbc3 (impostazioni a richiesta con link legali). npm test 57/57. In corso: verify:release, poi commit, release:prepare e release:promote.
- verify:release superato (exit 0, inclusi e2e e dry-run Cloudflare); privacy controllata nel browser (3 voci di conservazione, footer con sorgente, console pulita). Prossimo: commit, release:prepare, release:promote, verifica live.
- release:prepare fermato da un solo e2e Firefox (ricarica + scorrimento, suite rallentata a 17,9 min); isolato 5/5. Attesa di arrivo portata da 6 a 15 s: il controllo resta sulla fluidità (velocità < 4/s). Ripeto release:prepare.
- Pubblicato 12/12: release:prepare 118/118 e2e + 57/57 unitari (candidata 25658a83), primo promote fermato dal gate di salute AI (runtime Ollama bloccato, risolto in .AI 31a7fac con Ollama 0.40.22), secondo promote riuscito: produzione e5e854c1, 13 percorsi verificati. Dal vivo: chat pubblica ha risposto «ok, pronto.» con index-DycIMj_g; impostazioni con 5 link legali; privacy (Garante, 3 voci di conservazione) e termini (licenza, contenuti AI) online. Nel browser integrato dell'app la registrazione di /sw.js segnala un errore di fetch (nessun service worker attivo, sw.js risponde 200): limite dell'ambiente da riverificare in Chrome reale.
- 12/12: web app index-B43zhwxh (.AI 41566b7: token grafici comuni con Control, colore pericolo unico, formule LaTeX leggibili, nucleo piu discreto in conversazione). release:prepare + promote in corso.
- 12/12 pubblicato: produzione 02140fa3 (candidata b09ee16b, e2e 3 motori OK). Dal vivo: index-B43zhwxh, formula 'c = 3.00 × 10⁸ m/s' resa correttamente, nucleo 0.14, --danger #ff9a91.
- 12/12: web app con telemetria olografica (.AI commit restyle 1). release:prepare + promote in corso.
- 12/12 pubblicato: produzione 39e8ebf8, 13 percorsi verificati. I primi due prepare si erano fermati da soli: timeout del server locale Wrangler, poi processo chiuso a metà e2e, senza test falliti. Il terzo è passato tutto. Dal vivo: index-D-25DHhs con la telemetria del nucleo (Stato, Latenza, Modalità, Ora locale).
