/** @module remote/pdf-extraction-worker Isolated PDF text extraction with bounded decoded allocations; limits arrive from the caller's profile. */
const Module = require('node:module');
const { parentPort, workerData } = require('node:worker_threads');
const { installPdfAllocationBudget } = require('../security/pdf-allocation-budget');
// Compatibile con il vecchio formato (solo Buffer): valgono i limiti dell'ospite.
const input = Buffer.isBuffer(workerData) || workerData instanceof Uint8Array ? { bytes: workerData } : workerData;
const maxChars = Number(input.maxChars) || 120_000;
const maxPages = Number.isInteger(input.maxPages) ? input.maxPages : 80;

// pdf.js serve solo per il testo: niente libreria grafica nativa accanto a file non fidati.
const loadModule = Module._load;
Module._load = function (request, ...rest) {
  if (request === '@napi-rs/canvas') throw new Error('Grafica non disponibile nel lettore PDF.');
  return Reflect.apply(loadModule, this, [request, ...rest]);
};
for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
// La decompressione nativa alloca fuori dal budget: senza, pdf.js usa la propria, che viene contata.
delete globalThis.DecompressionStream;
for (const level of ['log', 'warn']) console[level] = () => {};

const consumed = installPdfAllocationBudget(Number(input.budgetBytes) || 64 * 1024 * 1024);
const limit = () => Object.assign(new Error('PDF resource limit exceeded.'), { code: 'PDF_RESOURCE_LIMIT' });

(async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: new Uint8Array(input.bytes), useSystemFonts: false, disableFontFace: true, useWasm: false, stopAtErrors: false, verbosity: 0 }).promise;
  const pages = maxPages > 0 ? Math.min(pdf.numPages, maxPages) : pdf.numPages;
  const output = [];
  let outputCharacters = 0;
  for (let number = 1; number <= pages; number += 1) {
    let text = '';
    try {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      let lastY;
      for (const item of items) {
        if (typeof item.str !== 'string') continue;
        outputCharacters += item.str.length + 1;
        if (outputCharacters > maxChars) throw limit();
        text += lastY === undefined || lastY === item.transform[5] ? item.str : `\n${item.str}`;
        lastY = item.transform[5];
      }
      page.cleanup();
    } catch (error) {
      if (error.code === 'PDF_RESOURCE_LIMIT') throw error;
      // Una pagina rovinata non fa perdere le altre.
      text = '';
    }
    // pdf.js può assorbire l'errore del budget: mai restituire un successo parziale.
    if (consumed().exceeded) throw limit();
    output.push(text);
  }
  if (consumed().exceeded) throw limit();
  parentPort.postMessage({ text: output.map((text) => `\n\n${text}`).join('').slice(0, maxChars) });
})().catch((error) => parentPort.postMessage({ error: error.code === 'PDF_RESOURCE_LIMIT' || consumed().exceeded ? 'PDF_RESOURCE_LIMIT' : 'PDF_INVALID' }));
