/**
 * @module remote/csp-report
 * @description Rapporti di violazione CSP della web app pubblica (report-uri e Reporting API). Il corpo arriva da
 * browser sconosciuti: si tengono solo direttiva, origine bloccata e percorso della pagina, mai query, frammenti o
 * campioni di codice. Le estensioni del browser, che violano la CSP di ogni sito, vengono scartate come rumore.
 */

// #region Contratto

/** Percorso unico dichiarato nella CSP del gateway e dell'edge. */
const CSP_REPORT_PATH = '/api/csp-report';
const MAX_REPORT_BYTES = 16 * 1024;
const MAX_REPORTS_PER_REQUEST = 3;
/** Schemi delle estensioni: le loro iniezioni non dicono nulla sulla sicurezza di NexusNXS. */
const EXTENSION_SCHEMES = /^(?:chrome|moz|safari|safari-web|ms-browser|edge)-extension:/i;
const KEYWORDS = new Set(['inline', 'eval', 'wasm-eval', 'data', 'blob', 'self', 'trusted-types-policy', 'trusted-types-sink']);

/** Direttive accettate nel report-uri / Reporting-Endpoints delle risposte HTML. */
function cspReportDirectives() {
  return `report-uri ${CSP_REPORT_PATH}; report-to csp`;
}

// #endregion

// #region Pulizia

function clean(value, length) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, length);
}

/** Origine (schema://host[:porta]) o parola chiave del browser; null per le estensioni o i valori illeggibili. */
function blockedSource(value) {
  const raw = clean(value, 400);
  if (!raw) return 'sconosciuta';
  if (EXTENSION_SCHEMES.test(raw)) return null;
  if (KEYWORDS.has(raw.toLowerCase())) return raw.toLowerCase();
  try {
    const url = new URL(raw);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return url.protocol.replace(/:$/, '');
    return url.origin;
  } catch { return 'non valida'; }
}

/** Solo il percorso della pagina: niente query (potrebbe contenere testo dell'utente) né frammento. */
function documentPath(value) {
  try { return clean(new URL(clean(value, 600)).pathname, 80) || '/'; } catch { return '/'; }
}

function directive(value) {
  const name = clean(value, 60).toLowerCase().split(/\s+/)[0];
  return /^[a-z-]{3,40}$/.test(name) ? name : 'sconosciuta';
}

// #endregion

// #region Parsing

/**
 * Converte il corpo (application/csp-report oppure application/reports+json) in rapporti ripuliti.
 * Corpo troppo grande, JSON non valido o forma inattesa: nessun rapporto, mai un'eccezione.
 */
function parseCspReports(body) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
  if (!text || Buffer.byteLength(text) > MAX_REPORT_BYTES) return [];
  let payload;
  try { payload = JSON.parse(text); } catch { return []; }
  const entries = Array.isArray(payload)
    ? payload.filter((item) => item?.type === 'csp-violation').map((item) => ({
      directive: item.body?.effectiveDirective || item.body?.violatedDirective,
      blocked: item.body?.blockedURL ?? item.body?.blockedURI,
      document: item.body?.documentURL || item.url,
      disposition: item.body?.disposition
    }))
    : payload?.['csp-report'] ? [{
      directive: payload['csp-report']['effective-directive'] || payload['csp-report']['violated-directive'],
      blocked: payload['csp-report']['blocked-uri'],
      document: payload['csp-report']['document-uri'],
      disposition: payload['csp-report'].disposition
    }] : [];
  const reports = [];
  for (const entry of entries) {
    const blocked = blockedSource(entry.blocked);
    if (blocked === null) continue;
    reports.push(Object.freeze({
      directive: directive(entry.directive),
      blocked,
      document: documentPath(entry.document),
      enforced: String(entry.disposition || 'enforce').toLowerCase() !== 'report'
    }));
    if (reports.length >= MAX_REPORTS_PER_REQUEST) break;
  }
  return reports;
}

/** Riga del registro di sicurezza: breve, senza dati del visitatore. */
function cspReportDetail(report) {
  return `${report.directive} · ${report.blocked} · ${report.document}${report.enforced ? '' : ' · solo rapporto'}`;
}

// #endregion

module.exports = { CSP_REPORT_PATH, MAX_REPORT_BYTES, cspReportDirectives, parseCspReports, cspReportDetail };
