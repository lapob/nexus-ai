import { readdir, stat } from "node:fs/promises";
import path from "node:path";

const clientRoot = path.resolve("dist/client");

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolute));
    else files.push({ absolute, relative: path.relative(clientRoot, absolute).replaceAll("\\", "/"), bytes: (await stat(absolute)).size });
  }
  return files;
}

const files = await walk(clientRoot);
const sum = (predicate) => files.filter(predicate).reduce((total, file) => total + file.bytes, 0);
const find = (relative) => files.find((file) => file.relative === relative)?.bytes ?? 0;
const kib = (bytes) => Math.round(bytes / 102.4) / 10;

// ai-assets/ è la build della web app AI (ai.nexusnxs.com), copiata da sync-ai-shell e mai caricata dal sito:
// ha un budget proprio, separato da quello di una navigazione sul sito.
const site = (file) => !file.relative.startsWith("ai-assets/");
const ai = (file) => file.relative.startsWith("ai-assets/");
const aiEntry = files.filter((file) => ai(file) && /^ai-assets\/start-[A-Za-z0-9_-]+\.js$/.test(file.relative));
// Chi arriva ne scarica una sola: il tetto vale per la più pesante.
const isLanguage = (file) => /^ai-assets\/lang-[\w-]+\.js$/.test(file.relative);
const heaviestLanguage = Math.max(0, ...files.filter(isLanguage).map((file) => file.bytes));
const heaviestSiteLanguage = Math.max(0, ...files.filter((file) => /^assets\/lang-[\w-]+\.json$/.test(file.relative)).map((file) => file.bytes));
const isPage = (file) => /^assets\/page-[\w-]+\.js$/.test(file.relative);
const heaviestPage = Math.max(0, ...files.filter(isPage).map((file) => file.bytes));
const checks = [
  // Ciò che scarica davvero una visita: avvio, blocco comune e la pagina più pesante.
  { label: "JavaScript di una pagina", actual: sum((file) => /^assets\/(?:entry-client|shared)-[\w-]+\.js$/.test(file.relative)) + heaviestPage, maximum: 320 * 1024 },
  { label: "JavaScript del sito", actual: sum((file) => site(file) && file.relative.endsWith(".js")), maximum: 400 * 1024 },
  // 338 KiB dal 2/1/2027: ogni testo passa dal dizionario della lingua scelta.
  { label: "AI: modulo d'ingresso", actual: aiEntry.length === 1 ? aiEntry[0].bytes : 0, maximum: 338 * 1024 },
  // 530 KiB dal 13/12/2026: progetti sincronizzati, spazio Codice e set completo di icone, tutti su richiesta
  // (il modulo d'ingresso, che decide la velocità del primo disegno, è sceso e resta sotto il proprio tetto).
  // 550 KiB dal 13/12/2026 (sera): Cerca a popup, Nexo, palette e impostazioni a sezioni, tutti moduli su richiesta.
  // 585 KiB dal 22/12/2026: React 19.3 aggiunge 29 KiB e la libreria di animazioni 15 circa 20, caricati dopo l'avvio.
  // In cambio il modulo d'ingresso è sceso da 350 a 335 KiB e il suo tetto passa da 380 a 350.
  // 605 KiB dal 22/12/2026 (sera): Lavagna infinita, 20 KiB scaricati solo aprendola. Il tetto d'ingresso scende da 350 a 340.
  // 615 KiB dal 25/12/2026: mappa dei rami e cartelle nei progetti, 6 KiB scaricati solo aprendole. Il tetto d'ingresso scende da 340 a 332.
  // 640 KiB dal 25/12/2026 (sera): traduzione dei documenti e confronto dei rami, 23 KiB scaricati solo aprendoli.
  // 695 KiB dal 31/12/2026: file Excel, Word e CSV creati nel browser; arrivano solo quando se ne chiede uno.
  // 655 KiB dal 25/12/2026 (notte): documenti a due lingue e unione dei rami, 13 KiB scaricati solo usandoli. Il tetto d'ingresso resta 332.
  // 705 KiB dal 2/1/2027: interfaccia e risposte nella lingua del dispositivo; i testi delle lingue si contano a parte. Il tetto d'ingresso resta 338.
  { label: "AI: JavaScript totale", actual: sum((file) => ai(file) && file.relative.endsWith(".js") && !isLanguage(file)), maximum: 705 * 1024 },
  { label: "AI: una lingua", actual: heaviestLanguage, maximum: 110 * 1024 },
  { label: "Sito: una lingua", actual: heaviestSiteLanguage, maximum: 90 * 1024 },
  // nexus-operational.css appartiene alla pagina statica di fallback e non
  // viene caricato insieme al bundle applicativo: sommarli falserebbe il peso
  // di una singola navigazione reale.
  // 86 KiB dal 29/12/2026: tolte le regole mai usate e la libreria di stili; prima il tetto era 100.
  { label: "CSS applicazione", actual: sum((file) => site(file) && file.relative.endsWith(".css") && file.relative !== "nexus-operational.css"), maximum: 86 * 1024 },
  { label: "CSS fallback operativo", actual: find("nexus-operational.css"), maximum: 12 * 1024 },
  { label: "Font condiviso Geist", actual: find("fonts/geist-latin.woff2"), maximum: 50 * 1024 },
  ...["home", "conversation", "code", "search"].map((view) => ({ label: `Foto dell'app: ${view}`, actual: find(`products/desktop-${view}.webp`), maximum: 190 * 1024 })),
  { label: "Icona prodotto", actual: find("nexus-icon.png"), maximum: 240 * 1024 },
  { label: "Anteprima social", actual: find("og.png"), maximum: 1280 * 1024 },
];

const failures = [];
for (const check of checks) {
  const state = check.actual > 0 && check.actual <= check.maximum ? "OK" : "FAIL";
  console.log(`${state} ${check.label}: ${kib(check.actual)} KiB / ${kib(check.maximum)} KiB`);
  if (state === "FAIL") failures.push(check.label);
}

if (failures.length > 0) {
  console.error(`Budget prestazioni superato: ${failures.join(", ")}`);
  process.exitCode = 1;
}
