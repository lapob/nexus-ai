/**
 * @module infrastructure/windows/energy-report
 * @description Riepilogo dei consumi della postazione in una pagina da aprire o stampare. Dichiara il metodo e ciò che manca:
 * un periodo senza watt registrati resta vuoto, non viene ricostruito.
 */
const decimal = (value, digits) => value.toLocaleString('it-IT', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const span = (minutes) => (minutes ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min` : '');
const clock = (at) => (at ? new Date(at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
const title = (key) => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day || 1).toLocaleDateString('it-IT', day ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } : { month: 'long', year: 'numeric' }); };

function energyReport({ auto, monitorW, otherW, offW, since, days, months }, now = Date.now()) {
  const priced = (row) => (wh) => decimal(wh / 1000 * row.cents / 100, 2);
  const range = (row, text) => `da ${text(row.lowWh)} a ${text(row.highWh)}`;
  const kwh = (wh) => decimal(wh / 1000, 2);
  // Ore accese prima del registro: solo il minimo e il massimo possibili, mai un valore unico.
  const parts = ({ parts: part, off }) => [part.cpu, part.gpu, part.board + part.loss, part.monitors, part.other, off];
  const cells = (row, money = priced(row)) => (row.missMin > 0
    ? `<td>${range(row, kwh)}</td><td>${decimal(row.cents / 100, 3)}</td><td>${range(row, money)}</td>${'<td></td>'.repeat(6)}<td>${row.wh > 0 ? 'in parte registrato' : 'non registrato'}</td>`
    : row.wh > 0
    ? `<td>${kwh(row.wh)}</td><td>${decimal(row.cents / 100, 3)}</td><td>${money(row.wh)}</td>${parts(row).map((wh) => `<td>${money(wh)}</td>`).join('')}<td>${row.measuredPercent}%</td>`
    : '<td></td>'.repeat(10));
  const head = (extra) => `<tr><th></th><th>Acceso</th>${extra}<th>kWh</th><th>€ al kWh</th><th>Costo €</th><th>Processore €</th><th>Scheda grafica €</th><th>Scheda madre e alimentatore €</th><th>Monitor €</th><th>Altro €</th><th>PC spento €</th><th>Misurato</th></tr>`;
  const uses = months.filter((row) => row.wh > 0 && !row.missMin);
  const started = since ? new Date(since).toLocaleDateString('it-IT', { dateStyle: 'long' }) : 'oggi';
  return `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Consumi della postazione</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#12282a;margin:32px auto;padding:0 20px;max-width:1180px}h1{font-size:26px;margin:0}h2{font-size:17px;margin:32px 0 8px}p{max-width:72ch}.wide{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:6px 10px;text-align:right;border-bottom:1px solid #d5e2e2;white-space:nowrap}th{white-space:normal;vertical-align:bottom;font-weight:600;color:#3d5d5f}th:first-child,td:first-child{text-align:left}tr{break-inside:avoid}@media print{body{margin:0;font-size:11px}}</style>
<h1>Consumi della postazione</h1>
<p>Creato il ${new Date(now).toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' })}. ${auto
    ? 'Prezzo stimato per ogni mese: media della borsa elettrica (energy-charts.info, SMARD.de, CC BY 4.0) più trasporto, oneri e imposte secondo ARERA. Quello del contratto può essere diverso.'
    : 'Prezzo scelto a mano, uguale per tutti i mesi.'}</p>
<p>Gli orari di accensione vengono dal registro di Windows. I consumi sono registrati dal ${started}: per le ore prima ci sono il minimo (PC sempre a riposo) e il massimo (sempre sotto sforzo), perché il consumo vero non è noto. Processore e scheda grafica sono letti dai loro sensori: «Misurato» dice quanta parte del totale viene da lì.</p>
<p>Il resto è una stima: scheda madre, memoria, dischi e USB 35 W; perdite dell'alimentatore 10%; ogni monitor ${monitorW} W a piena luminosità; altri apparecchi ${otherW} W; a PC spento ${offW} W.</p>
<p>Non sostituisce la lettura del contatore: serve a capire quanta parte dei consumi può venire dalla postazione.</p>
<h2>Mesi</h2><div class="wide"><table>${head('')}${[...months].reverse().map((row) => `<tr><td>${title(row.key)}</td><td>${span(row.onMin)}</td>${cells(row)}</tr>`).join('')}</table></div>
${uses.length ? `<h2>Per uso</h2><div class="wide"><table><tr><th></th><th>AI €</th><th>Giochi e grafica €</th><th>Tutto il resto €</th></tr>${[...uses].reverse().map((row) => `<tr><td>${title(row.key)}</td>${[row.ai, row.graphics, row.rest + row.off].map((wh) => `<td>${priced(row)(wh)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
<h2>Giorni</h2><div class="wide"><table>${head('<th>Dalle</th><th>Alle</th>')}${[...days].reverse().map((row) => `<tr><td>${title(row.key)}</td><td>${span(row.onMin) || 'spento'}</td><td>${clock(row.from)}</td><td>${clock(row.to)}</td>${cells(row)}</tr>`).join('')}</table></div></html>`;
}

module.exports = { energyReport };
