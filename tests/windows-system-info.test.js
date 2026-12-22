const test = require('node:test');
const assert = require('node:assert/strict');
const { createWindowsSystemInfo, parseStatus, parseDetails, runPowerShell, STATUS_SCRIPT, DETAILS_SCRIPT } = require('../src/remote/windows-system-info');

test('l\'inventario si aggiorna in secondo piano: solo la prima lettura attende Windows', async () => {
  let clock = 1_000;
  let release = null;
  const runs = [];
  const run = (script) => {
    runs.push(script);
    if (script !== STATUS_SCRIPT) return Promise.resolve({ board: { Model: 'Scheda' } });
    const size = runs.filter((item) => item === STATUS_SCRIPT).length;
    if (size === 1) return Promise.resolve({ gpus: { Name: 'Prima' } });
    return new Promise((resolve, reject) => { release = { resolve, reject }; });
  };
  const info = createWindowsSystemInfo({ run, platform: 'win32', now: () => clock });
  const first = await info.read();
  assert.equal(first.gpus[0].name, 'Prima');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await info.read()).hardware.board.model, 'Scheda');
  assert.equal(runs.length, 2, 'nessuna nuova lettura entro la scadenza');
  clock += 61_000;
  assert.equal((await info.read()).gpus[0].name, 'Prima', 'il valore precedente resta mentre il nuovo si prepara');
  await info.read();
  assert.equal(runs.length, 3, 'una sola lettura alla volta');
  release.reject(new Error('WMI fermo'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await info.read()).gpus[0].name, 'Prima', 'un errore non cancella l\'ultimo valore buono');
  assert.equal(runs.length, 3, 'e non si riprova a ogni secondo');
});

test('i dati assenti restano null e i testi sono limitati', () => {
  const status = parseStatus({ gpus: null, disks: [{ Name: 'SSD\u0000 veloce', Temperature: 0, Wear: null, Hours: '' }], commit: {} });
  assert.deepEqual(status.gpus, []);
  assert.equal(status.physicalDisks[0].name, 'SSD veloce');
  assert.equal(status.physicalDisks[0].temperatureCelsius, null);
  assert.equal(status.physicalDisks[0].wearPercent, null);
  assert.equal(status.physicalDisks[0].powerOnHours, null);
  assert.equal(parseStatus({ disks: { Wear: 0 } }).physicalDisks[0].wearPercent, 0, 'zero usura è un dato vero');
  assert.equal(status.commit, null);
  const details = parseDetails({ ram: { Bytes: 17179869184, Speed: 6000, Type: 34 }, security: { Firewall: null, SecureBoot: 1, Restart: false } });
  assert.deepEqual(details.memoryModules, [{ bytes: 17179869184, speed: 6000, type: 'DDR5', maker: '', part: '' }]);
  assert.equal(details.security.firewall, null);
  assert.equal(details.security.secureBoot, true);
  assert.equal(details.security.restartPending, false);
  assert.doesNotMatch(STATUS_SCRIPT + DETAILS_SCRIPT, /SerialNumber|RegisteredUser|UserName/, 'nessun numero di serie o nome utente');
});

test('gli script girano davvero su Windows', { skip: process.platform !== 'win32' }, async () => {
  const [status, details] = await Promise.all([runPowerShell(STATUS_SCRIPT).then(parseStatus), runPowerShell(DETAILS_SCRIPT).then(parseDetails)]);
  assert.ok(status.windows.caption.length > 0);
  assert.ok(status.storage.some((volume) => volume.totalBytes > 0));
  assert.ok(details.cpu.threads > 0);
});
