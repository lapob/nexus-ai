/**
 * @module ai/ollama-runtime-security
 * @description Gate fail-closed per firma, versione e vulnerabilità del runtime Ollama locale.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFile } = require('node:child_process');
const { hashFile } = require('./native-runtime-inventory');

// #region 01 — Regole, parsing e identità del runtime

const BLOCKING_SEVERITIES = new Set(['critical', 'high']);
const DEVELOPMENT_MINIMUM_VERSION = '0.32.3';

function runtimeSecurityError(message, code, details = {}) {
  return Object.assign(new Error(message), { code, details });
}

function parseOllamaVersion(output) {
  return String(output || '').match(/(?:client|ollama) version(?: is)?\s+v?([0-9]+(?:\.[0-9]+){2}(?:[-+][0-9A-Za-z.-]+)?)/i)?.[1] || '';
}

function compareVersions(left, right) {
  const parse = (value) => String(value || '').split(/[.+-]/, 3).map((part) => Number(part) || 0);
  const a = parse(left); const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

function isLoopbackHost(value) {
  return ['127.0.0.1', 'localhost', '::1'].includes(String(value || '').trim().toLowerCase());
}

function blockingFindings(payload) {
  return (Array.isArray(payload?.matches) ? payload.matches : [])
    .map((match) => ({
      id: String(match?.vulnerability?.id || ''),
      severity: String(match?.vulnerability?.severity || ''),
      package: String(match?.artifact?.name || ''),
      version: String(match?.artifact?.version || '')
    }))
    .filter((finding) => BLOCKING_SEVERITIES.has(finding.severity.toLowerCase()));
}

// #endregion

// #region 01b — Eccezioni revisionate (strette e fail-closed)

const REVIEWED_EXCEPTIONS_PATH = path.join(__dirname, '..', '..', 'config', 'ollama-reviewed-exceptions.json');
const MAX_EXCEPTION_DAYS = 30;
/** Rischio accettato per iscritto dal proprietario, valido solo con il runtime in ascolto su loopback. */
const OWNER_LOOPBACK_BASIS = 'owner-accepted-loopback';

/**
 * Carica le eccezioni revisionate dal sorgente. Un file assente lascia il gate
 * invariato; un file presente ma malformato rifiuta il runtime, perché una
 * policy illeggibile non deve trasformarsi in "nessun controllo".
 */
function loadReviewedExceptions(filePath = REVIEWED_EXCEPTIONS_PATH) {
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf8'); }
  catch (error) { if (error?.code === 'ENOENT') return []; throw runtimeSecurityError('Eccezioni runtime illeggibili.', 'OLLAMA_EXCEPTIONS_INVALID'); }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw runtimeSecurityError('Eccezioni runtime non valide.', 'OLLAMA_EXCEPTIONS_INVALID'); }
  if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.exceptions)) throw runtimeSecurityError('Schema eccezioni runtime non valido.', 'OLLAMA_EXCEPTIONS_INVALID');
  return parsed.exceptions.map((entry) => {
    const reviewed = Date.parse(`${entry?.reviewedAt}T00:00:00Z`);
    const expires = Date.parse(`${entry?.expiresAt}T23:59:59Z`);
    const owner = entry?.basis === OWNER_LOOPBACK_BASIS;
    const approved = Date.parse(`${entry?.ownerApprovedAt}T00:00:00Z`);
    const common = /^[A-Z]+-\d{4}-\d+$/.test(String(entry?.advisory || ''))
      && entry.severity === 'high'
      && /^[a-z0-9./-]+$/.test(String(entry.module || ''))
      && /^[a-f0-9]{64}$/.test(String(entry.runtimeSha256 || ''))
      && Number.isFinite(reviewed) && Number.isFinite(expires) && expires > reviewed
      && expires - reviewed <= (MAX_EXCEPTION_DAYS + 1) * 86_400_000
      && String(entry.evidence || '').trim().length >= 40;
    // Eccezione ordinaria: il pacchetto vulnerabile deve risultare assente dal binario.
    const reviewedUnreachable = !owner
      && /^v?\d+\.\d+\.\d+/.test(String(entry.moduleVersion || ''))
      && Array.isArray(entry.vulnerablePackages) && entry.vulnerablePackages.length > 0
      && entry.vulnerablePackages.every((name) => typeof name === 'string' && name.startsWith(`${entry.module}/`));
    // Rischio accettato dal proprietario: codice presente, ma solo runtime in ascolto su loopback,
    // approvazione datata non anteriore alla revisione e stessa scadenza massima di 30 giorni.
    const ownerAccepted = owner
      && /^(v|go)?\d+\.\d+\.\d+/.test(String(entry.moduleVersion || ''))
      && Number.isFinite(approved) && approved <= reviewed
      && String(entry.ownerApproval || '').trim().length >= 20;
    const valid = common && (reviewedUnreachable || ownerAccepted);
    if (!valid) throw runtimeSecurityError(`Eccezione runtime non valida: ${entry?.advisory || 'sconosciuta'}.`, 'OLLAMA_EXCEPTIONS_INVALID');
    return Object.freeze({ ...entry, reviewedMs: reviewed, expiresMs: expires });
  });
}

/** Giorni prima della scadenza in cui Control avvisa: abbastanza per cercare e installare un runtime corretto. */
const EXCEPTION_WARNING_DAYS = 7;

/**
 * Stato delle eccezioni revisionate per il pannello salute: solo conteggi e date, mai advisory o binari.
 * "expiring" = la prima scade entro EXCEPTION_WARNING_DAYS; "expired" = una è già scaduta e il gate
 * bloccherà il runtime al prossimo controllo; "invalid" = file di policy illeggibile.
 */
function reviewedExceptionStatus({ filePath = REVIEWED_EXCEPTIONS_PATH, now = Date.now(), warningDays = EXCEPTION_WARNING_DAYS } = {}) {
  let exceptions;
  try { exceptions = loadReviewedExceptions(filePath); }
  catch { return Object.freeze({ state: 'invalid', active: 0, expired: 0, nextExpiresAt: null, daysLeft: null }); }
  const active = exceptions.filter((entry) => now <= entry.expiresMs);
  const expired = exceptions.length - active.length;
  const nextExpiresAt = active.length ? Math.min(...active.map((entry) => entry.expiresMs)) : null;
  const daysLeft = nextExpiresAt === null ? null : Math.max(0, Math.floor((nextExpiresAt - now) / 86_400_000));
  const state = expired ? 'expired' : !active.length ? 'none' : daysLeft < warningDays ? 'expiring' : 'ok';
  return Object.freeze({ state, active: active.length, expired, nextExpiresAt, daysLeft });
}

const normalizeModuleVersion = (value) => String(value || '').replace(/^v/, '');

/** Eccezioni candidate per un finding: stesso advisory, modulo, versione e binario, non scadute. */
function applicableExceptions(finding, exceptions, { sha256, now }) {
  return exceptions.filter((entry) => (entry.advisory === finding.id || (entry.aliases || []).includes(finding.id))
    && finding.severity.toLowerCase() === 'high'
    && entry.module === finding.package
    && normalizeModuleVersion(entry.moduleVersion) === normalizeModuleVersion(finding.version)
    && entry.runtimeSha256 === sha256
    && now <= entry.expiresMs);
}

/** Simboli Go del pacchetto: "pkg." oppure "pkg/" (sottopacchetti) nel binario. */
function packageLinked(binary, packageName) {
  return binary.includes(`${packageName}.`) || binary.includes(`${packageName}/`);
}

function runChecked(runProcess, command, args, options, errorCode, description) {
  const result = runProcess(command, args, options);
  if (result?.error || result?.status !== 0) {
    throw runtimeSecurityError(`${description} non riuscita.`, errorCode, {
      status: result?.status ?? null,
      error: result?.error?.message || '',
      stderr: String(result?.stderr || '').slice(0, 1_000)
    });
  }
  return result;
}

function authenticodeOperation(executablePath) {
  const command = [
    "$ErrorActionPreference = 'Stop';",
    'Import-Module Microsoft.PowerShell.Security -ErrorAction Stop;',
    '$signature = Get-AuthenticodeSignature -LiteralPath $env:NEXUS_OLLAMA_AUDIT_TARGET;',
    '[pscustomobject]@{ Status = [string]$signature.Status; Signer = [string]$signature.SignerCertificate.Subject } | ConvertTo-Json -Compress'
  ].join(' ');
  // Node eredita il PSModulePath di PowerShell 7 quando viene avviato da pwsh.
  // Windows PowerShell 5.1 può quindi tentare di caricare per errore i moduli
  // binari di PowerShell 7 e restituire un JSON vuoto con exit code 0. Forziamo
  // esclusivamente i percorsi modulo compatibili con powershell.exe.
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const windowsPowerShellModules = [
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'Documents', 'WindowsPowerShell', 'Modules'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'WindowsPowerShell', 'Modules'),
    path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules')
  ].filter(Boolean).join(path.delimiter);
  return { command: 'powershell.exe', args: [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command
  ], options: {
    encoding: 'utf8', windowsHide: true, timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    env: {
      ...process.env,
      PSModulePath: windowsPowerShellModules,
      NEXUS_OLLAMA_AUDIT_TARGET: executablePath
    }
  }, errorCode: 'OLLAMA_SIGNATURE_CHECK_FAILED', description: 'Verifica firma Ollama', stage: 'signature' };
}

function parseAuthenticode(result) {
  let signature;
  try { signature = JSON.parse(String(result.stdout || '').trim()); }
  catch { throw runtimeSecurityError('Risposta firma Ollama non valida.', 'OLLAMA_SIGNATURE_CHECK_FAILED'); }
  if (signature.Status !== 'Valid' || !/\bOllama Inc\b/i.test(signature.Signer || '')) {
    throw runtimeSecurityError('Il runtime Ollama non ha una firma ufficiale valida.', 'OLLAMA_SIGNATURE_INVALID', signature);
  }
  return { status: signature.Status, signer: signature.Signer };
}

// #endregion

// #region 02 — Audit fail-closed e API pubblica

function* auditRuntimeSteps(executablePath, {
  platform = process.platform,
  requireSignature = platform === 'win32',
  usage = 'distribution',
  host = '',
  minimumVersion = DEVELOPMENT_MINIMUM_VERSION,
  scannerExecutable = process.env.NEXUS_GRYPE_EXECUTABLE || 'grype',
  reviewedExceptions = undefined,
  scanMemo = null,
  now = Date.now()
} = {}) {
  let executable = path.resolve(String(executablePath || ''));
  if (!fs.existsSync(executable) || !fs.statSync(executable).isFile()) {
    throw runtimeSecurityError('Runtime Ollama non disponibile.', 'OLLAMA_RUNTIME_MISSING', { executable });
  }
  // External scanners may not traverse Windows junctions used by worktrees.
  // Audit, execute and hash the same resolved file, without bypassing the gate.
  executable = fs.realpathSync.native(executable);
  const initialHash = yield { kind: 'sha256', executable, stage: 'identity' };
  const signature = requireSignature
    ? parseAuthenticode(yield authenticodeOperation(executable))
    : { status: 'NotRequired', signer: '' };
  const versionResult = yield { command: executable, args: ['--version'], options: {
    encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, OLLAMA_HOST: '127.0.0.1:1' }
  }, errorCode: 'OLLAMA_VERSION_CHECK_FAILED', description: 'Lettura versione Ollama', stage: 'version' };
  const version = parseOllamaVersion(`${versionResult.stdout || ''}\n${versionResult.stderr || ''}`);
  if (!version) throw runtimeSecurityError('Versione Ollama non verificabile.', 'OLLAMA_VERSION_INVALID');
  if (compareVersions(version, minimumVersion) < 0) {
    throw runtimeSecurityError(
      `Ollama ${version} è precedente alla versione minima consentita ${minimumVersion}.`,
      'OLLAMA_VERSION_UNSUPPORTED', { executable, version, minimumVersion }
    );
  }

  // Accensione rapida: una scansione completa dello stesso identico binario (SHA-256 appena ricalcolato), fatta da
  // questo processo da meno di `scanMemo.ttlMs`, vale ancora. Firma, versione, eccezioni e identità finale si
  // ricontrollano comunque; la memoria non tocca mai il disco, quindi nessun file può fingere una scansione.
  const remembered = scanMemo?.get(initialHash) || null;
  let scan;
  if (remembered) scan = { matches: remembered };
  else {
    const scanResult = yield { command: scannerExecutable, args: [
      `file:${executable}`, '--scope', 'all-layers', '-o', 'json'
    ], options: {
      // Grype's first database-backed scan can be slow on the portable SSD.
      // Keep the fail-closed gate, but allow enough time for a real result.
      encoding: 'utf8', windowsHide: true, timeout: 300_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GRYPE_CHECK_FOR_APP_UPDATE: 'false' }
    }, errorCode: 'OLLAMA_SECURITY_SCAN_FAILED', description: 'Scansione Grype Ollama', stage: 'vulnerabilities' };
    try { scan = JSON.parse(String(scanResult.stdout || '')); }
    catch { throw runtimeSecurityError('Risposta Grype non valida.', 'OLLAMA_SECURITY_SCAN_FAILED'); }
  }
  const severities = new Set(['unknown', 'negligible', 'low', 'medium', 'high', 'critical']);
  if (!Array.isArray(scan?.matches) || !scan.matches.every(match =>
    typeof match?.vulnerability?.id === 'string' && match.vulnerability.id.trim()
    && typeof match.vulnerability.severity === 'string' && severities.has(match.vulnerability.severity.toLowerCase())
    && typeof match?.artifact?.name === 'string' && match.artifact.name.trim())) {
    throw runtimeSecurityError('Risposta Grype incompleta o non valida.', 'OLLAMA_SECURITY_SCAN_FAILED');
  }
  let blocking = blockingFindings(scan);
  const sha256 = yield { kind: 'sha256', executable, stage: 'identity-final' };
  if (sha256 !== initialHash) throw runtimeSecurityError('Il runtime è cambiato durante la verifica.', 'OLLAMA_RUNTIME_CHANGED');
  if (!remembered) scanMemo?.set(sha256, scan.matches);
  // Un finding High è esonerato solo se un'eccezione revisionata e non scaduta
  // copre esattamente advisory, modulo, versione e binario, e se nessun
  // pacchetto vulnerabile dichiarato risulta compilato. Critical non è mai esonerabile.
  const exceptions = blocking.length ? (reviewedExceptions === undefined ? loadReviewedExceptions() : reviewedExceptions) : [];
  const waived = [];
  if (blocking.length && exceptions.length) {
    // Le eccezioni del proprietario valgono solo se il runtime ascolta su loopback.
    const loopback = isLoopbackHost(host);
    const candidates = blocking.map((finding) => ({ finding, entries: applicableExceptions(finding, exceptions, { sha256, now })
      .filter((entry) => entry.basis !== OWNER_LOOPBACK_BASIS || loopback) }));
    const needles = [...new Set(candidates.flatMap(({ entries }) => entries.flatMap((entry) => entry.vulnerablePackages || [])))];
    const linked = needles.length ? yield { kind: 'symbols', executable, needles, stage: 'reachability' } : {};
    blocking = blocking.filter((finding, index) => {
      const entry = candidates[index].entries.find((item) => item.basis === OWNER_LOOPBACK_BASIS
        || item.vulnerablePackages.every((name) => linked[name] === false));
      if (!entry) return true;
      waived.push(Object.freeze({ ...finding, expiresAt: entry.expiresAt, basis: entry.basis || 'reviewed-unreachable', vulnerablePackages: entry.vulnerablePackages || [] }));
      return false;
    });
  }
  const developmentLoopback = usage === 'development' && isLoopbackHost(host);
  if (blocking.length && !developmentLoopback) {
    throw runtimeSecurityError(
      `Runtime Ollama ${version} bloccato: ${blocking.length} segnalazioni High/Critical rilevate.`,
      'OLLAMA_RUNTIME_VULNERABLE',
      { executable, version, sha256, signature, findings: blocking.slice(0, 25) }
    );
  }
  const warnings = Object.freeze([
    ...(blocking.length ? [Object.freeze({
      code: 'OLLAMA_MODULE_FINDINGS_LOOPBACK_ONLY',
      message: `${blocking.length} finding High/Critical a granularità modulo: runtime consentito soltanto in sviluppo loopback.`,
      findings: Object.freeze(blocking.slice(0, 25))
    })] : []),
    ...(waived.length ? [Object.freeze({
      code: 'OLLAMA_REVIEWED_EXCEPTION',
      message: waived.some((item) => item.basis === OWNER_LOOPBACK_BASIS)
        ? `${waived.length} finding High esonerati: rischio accettato dal proprietario, runtime solo su loopback, a scadenza.`
        : `${waived.length} finding High esonerati da eccezione revisionata: pacchetto vulnerabile assente dal binario.`,
      findings: Object.freeze(waived)
    })] : [])
  ]);
  return Object.freeze({ executable, version, minimumVersion, sha256, signature, blockingFindings: blocking.length, waivedFindings: waived.length, scanReused: Boolean(remembered), warnings });
}

// Legge il binario già verificato per hash e restituisce, per ogni pacchetto,
// se i suoi simboli Go sono presenti. latin1 preserva ogni byte come carattere.
function linkedPackages(buffer, needles) {
  const binary = buffer.toString('latin1');
  return Object.fromEntries(needles.map((name) => [name, packageLinked(binary, name)]));
}

function auditOllamaRuntime(executablePath, options = {}) {
  const steps = auditRuntimeSteps(executablePath, options); let next = steps.next();
  while (!next.done) {
    const op = next.value;
    const result = op.kind === 'sha256' ? crypto.createHash('sha256').update(fs.readFileSync(op.executable)).digest('hex')
      : op.kind === 'symbols' ? (options.readBinary ? linkedPackages(options.readBinary(op.executable), op.needles) : linkedPackages(fs.readFileSync(op.executable), op.needles))
      : runChecked(options.runProcess || spawnSync, op.command, op.args, op.options, op.errorCode, op.description);
    next = steps.next(result);
  }
  return next.value;
}

// Un controllo che scade per il tempo non ha detto "no": con il PC sotto carico pesante (rendering, giochi) la
// firma o la scansione possono non finire nei margini normali. Si ripete una sola volta con margine ×4; un
// esito negativo resta un blocco e nessun runtime viene ammesso senza aver superato ogni passo.
const LOAD_RETRY_FACTOR = 4;

function timedOut(result, signal) {
  const error = result?.error;
  return Boolean(error) && !signal?.aborted && error.name !== 'AbortError'
    && (error.killed === true || error.code === 'ETIMEDOUT') && Boolean(error.signal || error.code === 'ETIMEDOUT');
}

async function auditOllamaRuntimeAsync(executablePath, options = {}) {
  const steps = auditRuntimeSteps(executablePath, options); let next = steps.next();
  const run = options.runProcess || ((command, args, settings) => new Promise(resolve => {
    execFile(command, args, { ...settings, signal: options.signal }, (error, stdout, stderr) => {
      resolve({ status: error ? (Number.isInteger(error.code) ? error.code : -1) : 0, error, stdout, stderr });
    });
  }));
  while (!next.done) {
    options.signal?.throwIfAborted();
    const op = next.value, started = performance.now();
    let result = op.kind === 'sha256' ? await hashFile(op.executable, options.signal)
      : op.kind === 'symbols' ? linkedPackages(options.readBinary ? await options.readBinary(op.executable) : await fs.promises.readFile(op.executable, { signal: options.signal }), op.needles)
      : await run(op.command, op.args, op.options);
    if (op.command && Number.isFinite(op.options?.timeout) && timedOut(result, options.signal)) {
      try { options.onStage?.({ stage: `${op.stage}-slow-retry`, durationMs: Math.round(performance.now() - started) }); } catch { /* solo osservabilità */ }
      options.signal?.throwIfAborted();
      result = await run(op.command, op.args, { ...op.options, timeout: op.options.timeout * LOAD_RETRY_FACTOR });
    }
    options.signal?.throwIfAborted();
    const checked = op.kind === 'sha256' || op.kind === 'symbols' ? result
      : runChecked(() => result, op.command, op.args, op.options, op.errorCode, op.description);
    try { options.onStage?.({ stage: op.stage, durationMs: Math.round(performance.now() - started) }); } catch { /* Observability cannot admit or reject a runtime. */ }
    next = steps.next(checked);
  }
  return next.value;
}

/** Durata massima di una scansione riusabile: poi si riscansiona, anche con il database delle vulnerabilità aggiornato. */
const SCAN_MEMO_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Memoria di processo delle scansioni Grype, per impronta del binario. Solo in RAM: un riavvio del server la svuota
 * e nessun file locale può fingerla. Conserva solo i campi che il gate valuta (advisory, gravità, modulo, versione).
 */
function createScanMemo({ ttlMs = SCAN_MEMO_TTL_MS, now = Date.now } = {}) {
  const entries = new Map();
  return Object.freeze({
    ttlMs,
    get(sha256) {
      const entry = entries.get(String(sha256 || ''));
      if (!entry) return null;
      if (now() - entry.at >= ttlMs) { entries.delete(String(sha256)); return null; }
      return entry.matches;
    },
    set(sha256, matches) {
      if (!/^[a-f0-9]{64}$/.test(String(sha256 || '')) || !Array.isArray(matches)) return;
      entries.clear();
      entries.set(sha256, Object.freeze({
        at: now(),
        matches: Object.freeze(matches.map((match) => Object.freeze({
          vulnerability: Object.freeze({ id: String(match?.vulnerability?.id || ''), severity: String(match?.vulnerability?.severity || '') }),
          artifact: Object.freeze({ name: String(match?.artifact?.name || ''), version: String(match?.artifact?.version || '') })
        })))
      }));
    },
    /** Istante fino a cui l'ultima scansione resta valida (0 se non ce n'è una). */
    freshUntil() {
      let until = 0;
      for (const entry of entries.values()) until = Math.max(until, entry.at + ttlMs);
      return until > now() ? until : 0;
    },
    clear() { entries.clear(); }
  });
}

function assertOllamaRuntimeSecure(executablePath, options) {
  return auditOllamaRuntime(executablePath, options);
}

module.exports = {
  assertOllamaRuntimeSecure,
  auditOllamaRuntime,
  auditOllamaRuntimeAsync,
  blockingFindings,
  compareVersions,
  createScanMemo,
  SCAN_MEMO_TTL_MS,
  isLoopbackHost,
  parseOllamaVersion,
  loadReviewedExceptions,
  packageLinked,
  REVIEWED_EXCEPTIONS_PATH,
  reviewedExceptionStatus,
  EXCEPTION_WARNING_DAYS
};

// #endregion
