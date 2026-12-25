const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { hashFile } = require('../src/ai/file-hash');

const syntheticServer = `
const http = require('node:http');
http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + process.env.LLAMA_API_KEY) {
    res.writeHead(401); res.end(); return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({data:[{id: process.env.TEST_MODEL}]}));
}).listen(Number(process.env.TEST_PORT), '127.0.0.1');
`;

test('il supervisore non lancia un runtime senza il canale IPC del proprietario', async () => {
  const supervisor = require.resolve('../src/ai/native-runtime-supervisor');
  const child = spawn(process.execPath, [supervisor, process.execPath, '-e', 'process.exit(99)'], {
    windowsHide: true, stdio: 'ignore', env: { ...process.env, LLAMA_API_KEY: 'x'.repeat(32) }
  });
  const [code] = await once(child, 'close'); assert.equal(code, 1);
});

test('Electron usa utilityProcess e un port proprietario senza richiedere RunAsNode', () => {
  const vm = require('node:vm'), { createRequire } = require('node:module');
  const file = require.resolve('../src/ai/native-runtime-supervisor'), localRequire = createRequire(file);
  const worker = new EventEmitter(); worker.pid = 123; worker.kill = () => true;
  let forkOptions, ownerMessage, transferred, ownerClosed = false;
  worker.postMessage = (message, ports) => { ownerMessage = message; transferred = ports; };
  const port1 = { close() { ownerClosed = true; } }, port2 = {};
  const fakeElectron = { utilityProcess: { fork(_file, _args, options) { forkOptions = options; return worker; } },
    MessageChannelMain: class { constructor() { this.port1 = port1; this.port2 = port2; } } };
  const module = { exports: {} };
  const fakeRequire = name => name === 'electron' ? fakeElectron : name === 'node:child_process'
    ? { spawn() { throw new Error('Electron executable must not be relaunched as Node.'); } } : localRequire(name);
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module, __filename: file, require: fakeRequire,
    process: { versions: { electron: '43' }, platform: 'win32', type: 'browser' } });
  const child = module.exports.spawnSupervisedProcess(process.execPath, [], {
    env: { PATH: 'fixture', LLAMA_API_KEY: 'x'.repeat(32), GITHUB_TOKEN: 'fixture-not-a-real-token', ELECTRON_RUN_AS_NODE: '1' }
  });
  assert.equal(forkOptions.env.ELECTRON_RUN_AS_NODE, undefined); assert.equal(forkOptions.env.GITHUB_TOKEN, undefined);
  assert.equal(forkOptions.env.LLAMA_API_KEY, 'x'.repeat(32)); assert.equal(forkOptions.stdio, 'ignore');
  assert.equal(ownerMessage.type, 'native-runtime-owner'); assert.equal(transferred[0], port2);
  worker.emit('spawn'); assert.equal(child.pid, 123);
  assert.equal(module.exports.terminateSupervisedProcess(child), true); assert.equal(ownerClosed, true);
  worker.emit('exit', 0); assert.equal(child.exitCode, 0); assert.equal(child.connected, false);
  assert.equal(require('../package.json').build.electronFuses.runAsNode, false);
});

test('il crash reale del proprietario chiude anche il listener del runtime supervisionato', { timeout: 15000 }, async t => {
  const reservation = net.createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const supervisor = require.resolve('../src/ai/native-runtime-supervisor');
  // Il limite indipendente evita di lasciare un server di test se la regressione ricompare.
  const serverCode = syntheticServer.replace('process.env.TEST_MODEL', "'fixture-9b'")
    .replace('Number(process.env.TEST_PORT)', String(port)) + '\nsetTimeout(()=>process.exit(0),8000);';
  const parentCode = `
    const { spawnSupervisedProcess } = require(${JSON.stringify(supervisor)});
    const child = spawnSupervisedProcess(process.execPath, ['-e', ${JSON.stringify(serverCode)}], {
      env: {...process.env, LLAMA_API_KEY: 'x'.repeat(32)}
    });
    child.once('spawn',()=>console.log('spawned'));
    child.once('close',()=>process.exit(0));
    setInterval(()=>{},1000);
  `;
  const parent = spawn(process.execPath, ['-e', parentCode], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => { if (parent.exitCode == null && parent.signalCode == null) parent.kill('SIGKILL'); });
  await once(parent.stdout, 'data');
  const endpoint = `http://127.0.0.1:${port}/v1/models`;
  const reachable = async () => {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(250), headers: { Authorization: 'Bearer ' + 'x'.repeat(32) } });
      await response.body?.cancel(); return response.ok;
    } catch { return false; }
  };
  const readyDeadline = Date.now() + 4000;
  while (!await reachable() && Date.now() < readyDeadline) await delay(25);
  assert.equal(await reachable(), true);
  const exited = once(parent, 'close'); parent.kill('SIGKILL'); await exited;
  const stopDeadline = Date.now() + 3000;
  while (await reachable() && Date.now() < stopDeadline) await delay(25);
  assert.equal(await reachable(), false, 'La perdita del proprietario deve chiudere il figlio, senza aspettare il timer di sicurezza.');
});

test('hash completo multi-blocco rileva anche l’ultimo byte e rispetta abort', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-hash-')), file = path.join(root, 'large.bin');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bytes = Buffer.alloc(8 * 1024 * 1024 + 127, 0xa5);
  fs.writeFileSync(file, bytes);
  const expected = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(await hashFile(file), expected);
  bytes[bytes.length - 1] ^= 1; fs.writeFileSync(file, bytes);
  assert.notEqual(await hashFile(file), expected);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(hashFile(file, controller.signal), { name: 'AbortError' });
});
