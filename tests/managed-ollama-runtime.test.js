const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const {
  ManagedOllamaRuntime,
  assertRuntimeAdmission,
  claimBootStart,
  coreRuntimeBaseUrl,
  detectedGpuLibrary,
  managedRuntimeSecurityUsage,
  parseExcludedTcpPortRanges,
  readSavedAiPause,
  selectManagedRuntimePort
} = require('../src/ai/managed-ollama-runtime');

test('il profilo permissivo richiede sviluppo locale esplicito e non mutabile', () => {
  assert.equal(managedRuntimeSecurityUsage(), 'distribution');
  assert.equal(managedRuntimeSecurityUsage({ isPackaged: false }), 'development');
  assert.equal(managedRuntimeSecurityUsage({ isPackaged: false, serverMode: true }), 'distribution');
  assert.equal(managedRuntimeSecurityUsage({ isPackaged: true }), 'distribution');
  const runtime = new ManagedOllamaRuntime();
  assert.equal(runtime.securityUsage, 'distribution');
  assert.equal(Reflect.set(runtime, 'securityUsage', 'development'), false);
  assert.throws(() => new ManagedOllamaRuntime({ securityUsage: 'other' }), TypeError);
});

test('un listener sano ma non posseduto non supera ammissione o recupero', async () => {
  let healthCalls = 0;
  const runtime = new ManagedOllamaRuntime({ enabled: true, logger: { warn() {} } });
  runtime.health = async () => { healthCalls++; return true; };
  assert.equal((await runtime.start()).reason, 'port-in-use');
  assert.equal((await runtime.ensureHealthy()).available, false);
  assert.ok(healthCalls > 0);
  await assert.rejects(assertRuntimeAdmission(runtime, { provider: 'ollama', requireDistribution: true }),
    error => error.code === 'AI_PROVIDER_UNAVAILABLE');
});

test('il gate strict blocca il processo; sviluppo locale resta utilizzabile ma non pubblico', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-admission-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  for (const securityUsage of ['distribution', 'development']) {
    let spawns = 0; let audits = 0;
    const runtime = new ManagedOllamaRuntime({ enabled: true, securityUsage,
      executablePath: executable, userDataPath: root, logger: { warn() {}, error() {}, info() {} },
      runtimeSecurityCheck(_path, options) {
        audits++;
        if (options.usage !== 'development') throw Object.assign(new Error('finding'), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
        return { blockingFindings: 1 };
      },
      spawnProcess(_executable, _args, options) {
        assert.equal(options.env.OLLAMA_NO_CLOUD, '1');
        spawns++; return new EventEmitter();
      }, terminateProcess() {}
    });
    runtime.health = async () => spawns > 0;
    const result = await runtime.start();
    assert.equal(result.available, securityUsage === 'development');
    assert.equal(spawns, securityUsage === 'development' ? 1 : 0);
    assert.equal(audits, 1);
    await assert.rejects(assertRuntimeAdmission(runtime, { provider: 'ollama', requireDistribution: true }),
      error => error.code === 'AI_PROVIDER_UNAVAILABLE');
    if (securityUsage === 'development') await assertRuntimeAdmission(runtime, { provider: 'ollama' });
    runtime.shutdown();
  }
});

test('la libreria della scheda video si ricorda per versione e, se non vede più la scheda, si cercano tutte', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-gpu-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  const rocm = 'msg="inference compute" id=0 library=ROCm compute=gfx1201 libdirs=ollama,rocm_v7_1 driver=0.0\n';
  assert.equal(detectedGpuLibrary(rocm), 'rocm_v7_1');
  assert.equal(detectedGpuLibrary('msg="inference compute" id=cpu library=cpu libdirs=ollama\n'), '');
  let version = '1.0.0'; let visible = true; const asked = [];
  const boot = async () => {
    let live = false;
    const runtime = new ManagedOllamaRuntime({ enabled: true, executablePath: executable, userDataPath: root,
      logger: { warn() {}, error() {}, info() {} }, runtimeSecurityCheck: () => ({ version }),
      spawnProcess(_executable, _args, options) {
        const pinned = options.env.OLLAMA_LLM_LIBRARY || '';
        asked.push(pinned); live = true;
        assert.equal(options.env.LLAMA_ARG_FIT_TARGET, '1536', 'margine misurato: niente ricerca dell’incastro a ogni avvio');
        assert.equal(options.env.LLAMA_ARG_SPEC_TYPE, 'ngram-simple', 'ciò che si ripete si anticipa: più veloce a parità di risposta');
        fs.writeSync(options.stdio[2], visible || !pinned ? rocm : 'msg="inference compute" id=cpu library=cpu\n');
        return new EventEmitter();
      }, terminateProcess() { live = false; } });
    runtime.health = async () => live;
    const result = await runtime.start();
    runtime.shutdown();
    return result.available;
  };
  assert.equal(await boot(), true);
  assert.equal(await boot(), true);
  assert.deepEqual(asked, ['', 'rocm_v7_1'], 'dal secondo avvio salta la ricerca');
  visible = false;
  assert.equal(await boot(), true);
  assert.deepEqual(asked.slice(2), ['rocm_v7_1', ''], 'scheda non vista: riparte con la ricerca completa');
  visible = true; version = '1.1.0';
  await boot();
  assert.equal(asked.at(-1), '', 'versione nuova: ricerca completa');
});

test('runtime esterno solo privato e risultato unavailable non ignorabile', async () => {
  const external = new ManagedOllamaRuntime({ enabled: false });
  external.health = async () => true;
  await assertRuntimeAdmission(external, { provider: 'ollama' });
  await assert.rejects(assertRuntimeAdmission(external, { provider: 'ollama', requireDistribution: true }),
    error => error.code === 'AI_PROVIDER_UNAVAILABLE');
  await assert.rejects(assertRuntimeAdmission(null, { provider: 'ollama', requireDistribution: true }),
    error => error.code === 'AI_PROVIDER_UNAVAILABLE');
  await assert.rejects(assertRuntimeAdmission({ enabled: true, ensureHealthy: async () => ({ available: false }) }, { provider: 'ollama' }),
    error => error.code === 'AI_PROVIDER_UNAVAILABLE');
  await assertRuntimeAdmission(null, { provider: 'nexus-service', requireDistribution: true });
});

test('uscita durante health e readiness non conserva una ammissione già revocata', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-health-race-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama'); fs.writeFileSync(executable, 'fixture');
  for (const duringStartup of [true, false]) {
    const child = new EventEmitter();
    const runtime = new ManagedOllamaRuntime({ enabled: true, executablePath: executable, userDataPath: root,
      runtimeSecurityCheck: () => ({ blockingFindings: 0 }), spawnProcess: () => child,
      terminateProcess() {}, logger: { warn() {}, info() {}, error() {} }
    });
    runtime.health = async () => {
      if (!runtime.process) return false;
      if (duringStartup) child.emit('exit', 1, null);
      return true;
    };
    assert.equal((await runtime.start()).available, !duringStartup);
    if (!duringStartup) {
      runtime.health = async () => { child.emit('exit', 1, null); return true; };
      await assert.rejects(assertRuntimeAdmission(runtime, { provider: 'ollama', requireDistribution: true }),
        error => error.code === 'AI_PROVIDER_UNAVAILABLE');
    }
    assert.equal(runtime.hasAdmittedProcess(), false);
    runtime.shutdown();
  }
});

test('runtime vivo ma lento: nessun kill al primo controllo mancato; bloccato davvero: riavvio dopo le conferme', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-slow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama'); fs.writeFileSync(executable, 'fixture');
  const warnings = [];
  let spawns = 0;
  let terminations = 0;
  let stdio = null;
  // Porta libera: sulla workstation l'Ollama vero del server risponde sulla 11435 predefinita.
  const freePort = await new Promise((resolve) => { const probe = require('node:net').createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
  const runtime = new ManagedOllamaRuntime({ enabled: true, executablePath: executable, userDataPath: root, port: freePort,
    confirmDelayMs: 0, runtimeSecurityCheck: () => ({ blockingFindings: 0 }),
    spawnProcess: (_command, _args, options) => { spawns += 1; stdio = options.stdio; const child = new EventEmitter(); child.exitCode = null; child.signalCode = null; return child; },
    terminateProcess() { terminations += 1; }, logger: { warn: (message) => warnings.push(message), info() {}, error() {} }
  });
  let answers = [false, true];
  runtime.health = async () => (runtime.process ? answers.shift() ?? true : false);
  assert.equal((await runtime.start()).available, true);
  assert.equal(spawns, 1);
  // Il registro di Ollama va su file locale, non più scartato.
  assert.equal(typeof stdio[2], 'number');
  assert.match(fs.readFileSync(path.join(root, 'logs', 'ollama-runtime.log'), 'utf8'), /avvio runtime NexusNXS/);

  answers = [false, false, true];
  assert.equal((await runtime.ensureHealthy()).available, true);
  assert.equal(terminations, 0, 'un rallentamento non uccide il runtime');
  assert.ok(warnings.includes('Runtime AI lento ma attivo: nessun riavvio.'));

  answers = Array(8).fill(false);
  const concurrent = await Promise.all([runtime.ensureHealthy(), runtime.ensureHealthy()]);
  assert.equal(terminations, 1, 'bloccato davvero: un solo riavvio coordinato');
  assert.ok(warnings.includes('Runtime AI bloccato dopo conferme ripetute.'));
  assert.ok(concurrent.some((result) => result.recovered === true || result.reason === 'restart-cooldown'));
  // Il pannello salute conta rallentamenti e blocchi delle ultime 24 ore; i vecchi eventi escono dal conteggio.
  runtime.recordHealthEvent('slow', Date.now() - 2 * 86_400_000);
  const report = await runtime.healthReport({ timeoutMs: 50 });
  assert.equal(report.last24h.slow, 1);
  assert.equal(report.last24h.blocked, 1);
  assert.equal(report.last24h.recovered + report.last24h.recoveryFailed, 1);
  assert.equal(report.reachable, false, 'nessun Ollama reale nel test: VRAM non disponibile, senza errori');
  assert.deepEqual(report.models, []);
  runtime.shutdown();
});

test('il launcher riusa la porta effettiva del Core anche con PID grande e riserve Windows', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/start-electron.js'), 'utf8');
  const setup = source.slice(0, source.indexOf('const CHROMIUM_WIDGETHOST_NOISE'));
  const pid = 2345;
  const select = value => selectManagedRuntimePort(value, { platform: 'win32', runProcess: () => ({ status: 0, stdout: ' 14345 14350\n' }) });
  const actual = vm.runInNewContext(`${setup}; coreRuntimeBaseUrl;`, {
    __dirname: path.join(__dirname, '../scripts'), process: { argv: ['node', 'start'], env: {} },
    require: name => name.endsWith('process-lock') ? { isLockHolderAlive: () => true, readLock: () => ({ pid }) }
      : name.endsWith('managed-ollama-runtime') ? { selectManagedRuntimePort: select } : require(name)
  });
  assert.equal(actual, 'http://127.0.0.1:14351');
});

test('la UI desktop riusa il runtime del Core vivo, mai il proprio PID o un lock orfano', () => {
  const selectPort = (pid) => 12_000 + (pid % 8_000);
  const alive = new Set([2112]);
  const options = { isAlive: (pid) => alive.has(pid), selectPort, selfPid: 4242 };
  assert.equal(coreRuntimeBaseUrl({ pid: 2112 }, options), 'http://127.0.0.1:14112');
  assert.equal(coreRuntimeBaseUrl({ pid: 9999 }, options), '');
  assert.equal(coreRuntimeBaseUrl({ pid: 4242 }, { ...options, isAlive: () => true }), '');
  assert.equal(coreRuntimeBaseUrl(null, options), '');
  assert.equal(coreRuntimeBaseUrl({ pid: '2112; rm' }, options), '');
  const bootstrap = fs.readFileSync(path.join(__dirname, '../src/application/bootstrap.js'), 'utf8');
  assert.match(bootstrap, /coreRuntimeUrl \? \{ \.\.\.env, NEXUS_OLLAMA_BASE_URL: coreRuntimeUrl, NEXUS_OLLAMA_ALLOW_LAN: '0' \}/);
  assert.match(bootstrap, /runtimeEndpointLocked: [^\n]*runtimeEnvironment\.NEXUS_OLLAMA_BASE_URL/);
});

test('sceglie una porta runtime fuori dagli intervalli riservati da Windows', () => {
  const netsh = `\nProtocol tcp Port Exclusion Ranges\n\nStart Port    End Port\n----------    --------\n     12813       12912\n     12913       13012\n     50000       50059     *\n`;
  assert.deepEqual(parseExcludedTcpPortRanges(netsh), [[12813, 12912], [12913, 13012], [50000, 50059]]);
  const port = selectManagedRuntimePort(872, {
    platform: 'win32',
    runProcess() { return { status: 0, stdout: netsh }; }
  });
  assert.equal(port, 13013);
});

test('shutdown termina soltanto il runtime Ollama posseduto e ne vieta il riavvio', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-managed-runtime-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'resources', 'ollama', process.platform === 'win32' ? 'windows-x64' : `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'ollama.exe' : 'ollama');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'runtime');
  const child = new EventEmitter();
  child.pid = 4242;
  let spawns = 0;
  let taskkillCalls = 0;
  let fallbackKills = 0;
  let runtime;
  child.kill = (signal) => {
    assert.equal(runtime.process, child);
    assert.equal(signal, 'SIGKILL');
    fallbackKills += 1;
    return true;
  };
  runtime = new ManagedOllamaRuntime({
    enabled: true,
    resourcesPath: path.join(root, 'resources'),
    userDataPath: path.join(root, 'data'),
    platform: 'win32',
    logger: { info() {}, warn() {}, error() {} },
    runtimeSecurityCheck() { return { version: 'test', blockingFindings: 0 }; },
    spawnProcess() { spawns += 1; return child; },
    runTaskkill(command, args) {
      assert.equal(command, 'taskkill.exe');
      assert.deepEqual(args, ['/pid', '4242', '/t', '/f']);
      assert.equal(runtime.process, child);
      taskkillCalls += 1;
      return { status: 1 };
    }
  });
  let healthChecks = 0;
  runtime.health = async () => ++healthChecks > 1;

  assert.equal((await runtime.start()).available, true);
  await assertRuntimeAdmission(runtime, { provider: 'ollama', requireDistribution: true });
  assert.equal(spawns, 1);
  assert.equal(runtime.shutdown(), true);
  assert.equal(taskkillCalls, 1);
  assert.equal(fallbackKills, 1);
  assert.equal(runtime.shutdown(), false);
  assert.equal((await runtime.ensureHealthy()).reason, 'runtime-stopped');
  assert.equal((await runtime.start()).reason, 'runtime-stopped');
  assert.equal(spawns, 1);
});

test('non avvia un runtime che non supera il gate di sicurezza', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-managed-runtime-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'resources', 'ollama', process.platform === 'win32' ? 'windows-x64' : `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'ollama.exe' : 'ollama');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'runtime');
  let spawns = 0;
  const runtime = new ManagedOllamaRuntime({
    enabled: true,
    resourcesPath: path.join(root, 'resources'),
    userDataPath: path.join(root, 'data'),
    logger: { info() {}, warn() {}, error() {} },
    runtimeSecurityCheck() { throw Object.assign(new Error('vulnerabile'), { code: 'OLLAMA_RUNTIME_VULNERABLE' }); },
    spawnProcess() { spawns += 1; throw new Error('non deve partire'); }
  });
  runtime.health = async () => false;

  assert.deepEqual(await runtime.start(), {
    managed: true, available: false, baseUrl: runtime.baseUrl, reason: 'runtime-security-blocked'
  });
  assert.equal(spawns, 0);
});

test('shutdown non termina un servizio Ollama esterno non posseduto', async () => {
  let terminations = 0;
  const runtime = new ManagedOllamaRuntime({
    enabled: false,
    resourcesPath: '',
    userDataPath: '',
    terminateProcess() { terminations += 1; }
  });
  runtime.health = async () => true;

  assert.deepEqual(await runtime.start(), { managed: false, available: true, baseUrl: runtime.baseUrl });
  assert.equal(runtime.shutdown(), false);
  assert.equal(terminations, 0);
});

test('usa un eseguibile verificato alternativo per i loader GPU sensibili al percorso', () => {
  const explicit = path.join(os.tmpdir(), 'NexusNXS-Runtime', 'ollama.exe');
  const runtime = new ManagedOllamaRuntime({
    enabled: false,
    resourcesPath: path.join(os.tmpdir(), '[AI]', 'vendor'),
    executablePath: explicit,
    userDataPath: os.tmpdir()
  });
  assert.equal(runtime.executablePath, path.resolve(explicit));
  assert.equal(runtime.securityExecutablePath, path.resolve(explicit));
});

test('taskkill riuscito chiude l albero posseduto senza inviare un secondo segnale', () => {
  let fallbackKills = 0;
  let runtime;
  const child = {
    pid: 4243,
    kill() {
      fallbackKills += 1;
      return true;
    }
  };
  runtime = new ManagedOllamaRuntime({
    enabled: true,
    resourcesPath: '',
    userDataPath: '',
    platform: 'win32',
    runTaskkill(command, args) {
      assert.equal(command, 'taskkill.exe');
      assert.deepEqual(args, ['/pid', '4243', '/t', '/f']);
      assert.equal(runtime.process, child);
      return { status: 0 };
    }
  });
  runtime.process = child;
  runtime.ownedProcess = true;

  assert.equal(runtime.shutdown(), true);
  assert.equal(fallbackKills, 0);
  assert.equal(runtime.process, null);
  assert.equal(runtime.ownedProcess, false);
});

 test('pending asynchronous admission is single-flight, cancellable and cannot spawn after stop', async t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'nexus-pending-admission-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const executable=path.join(root,'ollama.exe');fs.writeFileSync(executable,'fixture');
  let finish,signal,audits=0,spawns=0;
  const runtime=new ManagedOllamaRuntime({enabled:true,executablePath:executable,userDataPath:root,
   runtimeSecurityCheck:async(_,options)=>{audits++;signal=options.signal;await new Promise(r=>finish=r)},
   spawnProcess:()=>{spawns++;return new EventEmitter()},terminateProcess(){}});
  runtime.health=async()=>spawns>0;
  const starting=runtime.start();while(!finish)await new Promise(r=>setImmediate(r));
  const concurrent=runtime.ensureHealthy();assert.equal(spawns,0);assert.equal(runtime.stop(),true);assert.equal(signal.aborted,true);
  finish();assert.equal((await starting).available,false);assert.equal((await concurrent).available,false);
  assert.equal(audits,1);assert.equal(spawns,0);runtime.shutdown();
 });

test('spegnere durante un controllo non è un guasto: nessun recupero e nessun avviso', async () => {
  const runtime = new ManagedOllamaRuntime({ enabled: true, pauseStatePath: '' });
  const events = [];
  let starts = 0, answer;
  runtime.recordHealthEvent = (kind) => events.push(kind);
  runtime.start = async () => { starts += 1; return { available: false }; };
  runtime.stop = () => { runtime.process = null; };
  runtime.savePause = () => {};
  runtime.hasAdmittedProcess = () => Boolean(runtime.process);
  runtime.process = { pid: 1 };
  runtime.health = () => new Promise((resolve) => { answer = resolve; });
  const checking = runtime.ensureHealthy();
  while (!answer) await new Promise((resolve) => setImmediate(resolve));
  runtime.pause();
  answer(false);
  assert.equal((await checking).reason, 'runtime-paused');
  assert.equal(starts, 0);
  assert.deepEqual(events, []);
  runtime.dispose?.();
});

test('spegnere il motore da Control lo tiene spento finché non viene riacceso, senza autoriparazioni', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-pause-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  let spawns = 0; let terminated = 0; let alive = false;
  const runtime = new ManagedOllamaRuntime({ enabled: true, securityUsage: 'development',
    executablePath: executable, userDataPath: root, logPath: null, logger: { warn() {}, error() {}, info() {} },
    runtimeSecurityCheck: () => ({ blockingFindings: 0 }),
    spawnProcess() { spawns++; alive = true; return new EventEmitter(); },
    terminateProcess() { terminated++; alive = false; }
  });
  runtime.health = async () => alive;
  assert.equal((await runtime.start()).available, true);
  assert.equal(runtime.pause(), true);
  assert.equal(terminated, 1);
  // Né l'autoriparazione né un nuovo avvio lo riaccendono di nascosto.
  assert.equal((await runtime.ensureHealthy()).reason, 'runtime-paused');
  assert.equal((await runtime.start()).reason, 'runtime-paused');
  assert.equal(spawns, 1);
  await assert.rejects(assertRuntimeAdmission(runtime, { provider: 'ollama' }),
    (error) => error.code === 'AI_PROVIDER_UNAVAILABLE' && /AI è spenta/.test(error.message));
  // Riaccensione: stesso gate di sicurezza, nuovo processo, di nuovo disponibile.
  assert.equal((await runtime.resume()).available, true);
  assert.equal(spawns, 2);
  assert.equal(runtime.paused, false);
  await assertRuntimeAdmission(runtime, { provider: 'ollama' });
  runtime.shutdown();
  assert.equal(new ManagedOllamaRuntime({ enabled: false }).pause(), false, 'an external runtime is never stopped');
});

test('la pausa del proprietario sopravvive al riavvio del server, non a quello del PC', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-pause-saved-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  let spawns = 0;
  const make = (bootTimeMs) => {
    const runtime = new ManagedOllamaRuntime({ enabled: true, securityUsage: 'development', bootTimeMs,
      executablePath: executable, userDataPath: root, logPath: null, logger: { warn() {}, error() {}, info() {} },
      runtimeSecurityCheck: () => ({ blockingFindings: 0 }),
      spawnProcess() { spawns++; return new EventEmitter(); }, terminateProcess() {} });
    runtime.health = async () => spawns > 0;
    return runtime;
  };
  const statePath = path.join(root, 'runtime', 'ai-paused.json');
  const first = make(Date.now() - 60_000);
  assert.equal(first.paused, false);
  first.pause();
  first.shutdown();
  assert.ok(fs.existsSync(statePath), 'the choice is saved next to the machine configuration');
  // Server riavviato (stesso avvio del PC): resta spento e non avvia alcun processo.
  const restarted = make(Date.now() - 60_000);
  assert.equal(restarted.paused, true);
  assert.equal((await restarted.start()).reason, 'runtime-paused');
  assert.equal(spawns, 0);
  // Riacceso da Control: la scelta salvata sparisce.
  assert.equal((await restarted.resume()).available, true);
  assert.equal(fs.existsSync(statePath), false);
  restarted.shutdown();
  // PC riavviato dopo la pausa: l'AI torna accesa e il file viene rimosso.
  make(Date.now() - 60_000).pause();
  const rebooted = make(Date.now() + 1_000);
  assert.equal(rebooted.paused, false);
  assert.equal(fs.existsSync(statePath), false);
  // Un runtime esterno non legge né scrive la pausa.
  assert.equal(new ManagedOllamaRuntime({ enabled: false, userDataPath: root }).paused, false);
});
test('pausa a tempo: si salva con la scadenza, si riaccende da sola e scade anche a server spento', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-pause-timed-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  const runtime = new ManagedOllamaRuntime({ enabled: true, securityUsage: 'development', bootTimeMs: Date.now() - 60_000,
    executablePath: executable, userDataPath: root, logPath: null, logger: { warn() {}, error() {}, info() {} },
    runtimeSecurityCheck: () => ({ blockingFindings: 0 }), spawnProcess() { return new EventEmitter(); }, terminateProcess() {} });
  let ended = 0;
  runtime.onPauseEnd = () => { ended += 1; };
  runtime.pause({ minutes: 60 });
  assert.ok(runtime.pausedUntil > Date.now() + 59 * 60_000);
  const statePath = path.join(root, 'runtime', 'ai-paused.json');
  assert.equal(readSavedAiPause(statePath).until, runtime.pausedUntil);
  // Scadenza anticipata nel test: il timer chiama onPauseEnd.
  runtime.pausedUntil = Date.now() + 5;
  runtime.schedulePauseEnd();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(ended, 1);
  fs.writeFileSync(statePath, JSON.stringify({ pausedAt: new Date().toISOString(), until: Date.now() - 1 }));
  assert.equal(readSavedAiPause(statePath), null, 'expired while the server was off');
  runtime.shutdown();
});

test('dopo l accensione del PC il motore resta spento una sola volta; i riavvii seguono l ultima scelta', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-runtime-boot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama');
  fs.writeFileSync(executable, 'fixture');
  const bootTimeMs = Date.now() - 60_000;
  const make = (extra = {}) => new ManagedOllamaRuntime({ enabled: true, securityUsage: 'development', bootTimeMs, pauseAfterBoot: true,
    executablePath: executable, userDataPath: root, logPath: null, logger: { warn() {}, error() {}, info() {} },
    runtimeSecurityCheck: () => ({ blockingFindings: 0 }), spawnProcess() { return new EventEmitter(); }, terminateProcess() {}, ...extra });
  const first = make();
  assert.equal(first.paused, true, 'first server start after boot: AI off');
  assert.equal(first.pauseReason, 'boot');
  first.shutdown();
  const stillOff = make();
  assert.equal(stillOff.paused, true, 'a server restart before the owner turns it on keeps it off');
  assert.equal(stillOff.pauseReason, 'boot', 'Control keeps showing why it is off');
  stillOff.shutdown();
  first.paused = false;
  first.savePause(false);
  first.shutdown();
  const restarted = make();
  assert.equal(restarted.paused, false, 'owner turned it on: a server restart keeps it on');
  restarted.shutdown();
  assert.equal(claimBootStart(path.join(root, 'runtime', 'ai-boot-start.json'), bootTimeMs + 30_000), false);
  assert.equal(claimBootStart(path.join(root, 'runtime', 'ai-boot-start.json'), bootTimeMs + 3_600_000), true, 'a new PC boot');
  const optOut = new ManagedOllamaRuntime({ enabled: true, securityUsage: 'development', bootTimeMs: Date.now(), pauseAfterBoot: false,
    executablePath: executable, userDataPath: fs.mkdtempSync(path.join(root, 'x-')), logPath: null, logger: { warn() {}, error() {}, info() {} } });
  assert.equal(optOut.paused, false);
  optOut.shutdown();
});

test('accensione rapida: la pre-verifica gira solo a motore spento, una alla volta, e riempie la memoria delle scansioni', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-quick-start-'));
  const seen = [];
  let release;
  const runtime = new ManagedOllamaRuntime({
    enabled: true, userDataPath: root, pauseStatePath: path.join(root, 'ai-paused.json'), logger: { info() {}, warn() {} },
    executablePath: path.join(root, 'ollama.exe'),
    runtimeSecurityCheck: (executable, options) => {
      seen.push(options);
      options.scanMemo.set('a'.repeat(64), []);
      return new Promise((resolve) => { release = () => resolve({ version: '0.40.24' }); });
    }
  });
  try {
    assert.equal(runtime.prepareAdmission(), null, 'motore acceso: niente pre-verifica');
    runtime.paused = true;
    const first = runtime.prepareAdmission({ now: 1_000_000 });
    assert.ok(first);
    assert.equal(runtime.prepareAdmission({ now: 1_000_001 }), first, 'una sola pre-verifica alla volta');
    await new Promise((resolve) => setImmediate(resolve));
    release();
    assert.equal(await first, true);
    assert.equal(seen.length, 1);
    assert.ok(seen[0].scanMemo, 'la memoria passa al gate');
    assert.equal(runtime.quickStartReady, true);
    assert.equal(runtime.prepareAdmission(), null, 'scansione fresca: niente da fare');
  } finally { runtime.shutdown(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('un PC che si spegne di colpo e riparte subito è un’altra accensione: il motore resta spento', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-boot-')), marker = path.join(root, 'boot.json');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const now = Date.now(), first = now - 115_000;
  fs.writeFileSync(marker, JSON.stringify({ bootTimeMs: first, claimedAt: first + 20_000 }));
  assert.equal(claimBootStart(marker, first + 96_000), true, 'riacceso 96 secondi dopo');
  assert.equal(claimBootStart(marker, first + 97_000), false, 'il server che riparte non è una nuova accensione');
});
