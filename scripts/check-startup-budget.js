/**
 * @module scripts/check-startup-budget
 * @description Budget di avvio della UI unica desktop (renderer-dist): un solo bundle JS contenuto, nessuna libreria 3D, nessuna origine esterna, nucleo WebGPU con fallback Canvas.
 */
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Lettura della build
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'renderer-dist', 'assets');
if (!fs.existsSync(dist)) throw new Error('renderer-dist assente: esegui prima npm run build:renderer.');
const files = fs.readdirSync(dist).map((name) => ({ name, bytes: fs.statSync(path.join(dist, name)).size }));
const scripts = files.filter((file) => file.name.endsWith('.js'));
const entry = scripts.find((file) => /^start-.*\.js$/.test(file.name));
const html = fs.readFileSync(path.join(root, 'renderer-dist', 'index.html'), 'utf8');
const source = entry ? fs.readFileSync(path.join(dist, entry.name), 'utf8') : '';
// #endregion

// #region 02 — Regole
const LIMIT = 385 * 1024;
// Pannelli aperti di rado (es. Centro di controllo) possono stare in chunk pigri: non entrano
// nell'avvio purché l'HTML carichi un solo script, senza modulepreload, e restino piccoli.
const LAZY_LIMIT = 80 * 1024;
/** I testi di una lingua: le scritture indiane occupano tre byte a lettera, e se ne scarica una sola, compressa a un quinto. */
const LANGUAGE_LIMIT = 110 * 1024;
const failures = [];
if (!entry || entry.bytes > LIMIT) failures.push(`bundle oltre ${LIMIT / 1024} KiB (${entry?.bytes || 0} byte)`);
const htmlScripts = html.match(/<script\b[^>]*\bsrc=/gi) || [];
if (htmlScripts.length !== 1) failures.push(`l'avvio deve caricare un solo script, trovati ${htmlScripts.length}`);
if (/modulepreload/i.test(html)) failures.push('chunk pigri precaricati nell HTML');
for (const chunk of scripts.filter((file) => file !== entry)) {
  const limit = /^lang-/.test(chunk.name) ? LANGUAGE_LIMIT : LAZY_LIMIT;
  if (chunk.bytes > limit) failures.push(`chunk pigro ${chunk.name} oltre ${limit / 1024} KiB`);
}
const allSource = scripts.map((file) => fs.readFileSync(path.join(dist, file.name), 'utf8')).join('\n');
if (/three\.module|WebGLRenderer|@react-three/.test(allSource)) failures.push('una libreria 3D è rientrata nel bundle');
// Il motore del nucleo sta in un file solo, usato dal worker e dal ripiego nella pagina: mai duplicato nell'avvio.
const engines = scripts.filter((file) => /^core-worker-.*\.js$/.test(file.name));
const engine = engines.length === 1 ? fs.readFileSync(path.join(dist, engines[0].name), 'utf8') : '';
if (!/navigator\.gpu|requestAdapter/.test(engine) || !/getContext\(['"`]2d/.test(engine)) failures.push('nucleo WebGPU o fallback Canvas mancanti');
if (engine && !source.includes(engines[0].name)) failures.push('l avvio non richiama il motore del nucleo');
if (/requestAdapter/.test(source)) failures.push('motore del nucleo duplicato nel bundle d avvio');
if (/<(?:script|link)[^>]+(?:src|href)=["']https?:/i.test(html)) failures.push('l HTML carica risorse da origini esterne');
if (failures.length) {
  console.error(`Startup budget non rispettato:\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`Startup budget verificato: bundle ${entry.bytes} byte, nessuna libreria 3D o origine esterna, WebGPU con fallback.`);
}
// #endregion
