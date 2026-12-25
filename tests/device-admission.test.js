/**
 * @module tests/device-admission
 * @description Ammissione dei dispositivi Control vista da chi attacca: stare nella rete privata, conoscere l'app o copiare
 * una chiave pubblica non basta mai; serve la chiave hardware e il sì del proprietario.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');
const { DeviceAdmission, readAdmissionRequest, writeAdmissionDecision } = require('../src/remote/device-admission');

const OWNER = 'owner@example.test';
const makeKey = () => {
  const keys = crypto.generateKeyPairSync('ed25519');
  return { keys, enrollment: { algorithm: 'ed25519', publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') } };
};
const sign = (key, challenge) => ({ challengeId: challenge.challengeId, signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), key.keys.privateKey).toString('base64url') });

async function fixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-admission-'));
  const gateway = new RemoteSessionGateway({ statePath: path.join(root, 'remote-access.json'), admissionDirectory: path.join(root, 'runtime'), requireDeviceKeys: true,
    conversationStore: { list: () => [], save: (record) => record }, logger: { info() {}, warn() {} } });
  const probe = http.createServer(); await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address(); await new Promise((resolve) => probe.close(resolve));
  try {
    await gateway.configure({ enabled: true, port });
    const base = `http://127.0.0.1:${port}`;
    const ask = async (key, { proof, login = OWNER, name = 'Telefono', headers = {} } = {}) => {
      const response = await fetch(`${base}/api/console/bootstrap`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-User-Login': login, ...headers },
        body: JSON.stringify({ deviceName: name, deviceIdentity: key.enrollment, ...(proof ? { deviceProof: proof } : {}) }) });
      return { status: response.status, body: await response.json() };
    };
    /** Come fa l'app: chiede la sfida, la firma e ripete. */
    const enter = async (key, options = {}) => { const first = await ask(key, options); return first.body.challenge ? ask(key, { ...options, proof: sign(key, first.body.challenge) }) : first; };
    const approve = () => writeAdmissionDecision(path.join(root, 'runtime'), readAdmissionRequest(path.join(root, 'runtime')).id, true);
    await run({ root, runtime: path.join(root, 'runtime'), gateway, base, ask, enter, approve });
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
}

test('nella rete privata non basta: senza il sì del proprietario nessuna credenziale', () => fixture(async ({ gateway, runtime, ask, enter, approve }) => {
  const key = makeKey();
  const first = await ask(key);
  assert.equal(first.status, 202);
  assert.equal(first.body.status, 'proof-required');
  assert.equal(readAdmissionRequest(runtime), null, 'senza firma il PC non mostra nulla: nessuno può disturbare');
  const waiting = await enter(key);
  assert.equal(waiting.status, 202);
  assert.equal(waiting.body.status, 'approval-required');
  assert.equal(waiting.body.token, undefined);
  assert.equal(gateway.state.devices.length, 0);
  const shown = readAdmissionRequest(runtime);
  assert.deepEqual([shown.name, shown.code], ['Telefono', waiting.body.code], 'stesso numero sul PC e sul telefono');
  approve();
  const admitted = await enter(key);
  assert.equal(admitted.status, 201);
  assert.ok(admitted.body.token);
  assert.equal(readAdmissionRequest(runtime), null);
  const again = await enter(key);
  assert.equal(again.status, 201, 'la stessa chiave rientra da sola, firmando');
  assert.equal(gateway.state.devices.length, 1, 'senza doppioni');
}));

test('firma falsa, sfida riusata o chiave pubblica copiata: respinte', () => fixture(async ({ gateway, ask, enter, approve }) => {
  const owner = makeKey(), thief = makeKey();
  await enter(owner); approve(); assert.equal((await enter(owner)).status, 201);
  // La chiave pubblica non è segreta: chi la copia non può firmare.
  const copied = await ask({ ...thief, enrollment: owner.enrollment });
  const forged = await ask({ enrollment: owner.enrollment }, { proof: sign(thief, copied.body.challenge) });
  assert.equal(forged.status, 401);
  const challenge = (await ask(owner)).body.challenge;
  const proof = sign(owner, challenge);
  assert.equal((await ask(owner, { proof })).status, 201);
  assert.equal((await ask(owner, { proof })).status, 401, 'una firma vale una volta');
  const other = (await ask(thief)).body.challenge;
  assert.equal((await ask(owner, { proof: sign(owner, other) })).status, 401, 'la sfida di un altro non vale');
  assert.equal(gateway.state.devices.length, 1);
}));

test('ingresso pubblico, intermediari e richieste senza account privato: come se non esistesse', () => fixture(async ({ ask }) => {
  const key = makeKey();
  for (const options of [{ login: '' }, { headers: { 'CF-Connecting-IP': '203.0.113.9' } }, { headers: { 'CDN-Loop': 'cloudflare' } }, { headers: { Origin: 'https://male.example' } }]) {
    assert.ok([403, 404].includes((await ask(key, options)).status), JSON.stringify(options));
  }
}));

test('un altro account della rete privata si approva solo dal PC', () => fixture(async ({ gateway, base, enter, approve }) => {
  const owner = makeKey(), guest = makeKey();
  await enter(owner); approve();
  const { body } = await enter(owner);
  const headers = { Authorization: `Bearer ${body.token}`, 'Content-Type': 'application/json' };
  const decide = async (allow, signed = true) => {
    const summary = await (await fetch(`${base}/api/security/summary`, { headers })).json();
    const challenge = await (await fetch(`${base}/api/device/challenge`, { method: 'POST', headers, body: JSON.stringify({ purpose: 'device-admit' }) })).json();
    return fetch(`${base}/api/security/devices/admit`, { method: 'POST', headers, body: JSON.stringify({ id: summary.admissions[0].id, allow, ...(signed ? { deviceProof: sign(owner, challenge) } : {}) }) });
  };
  await enter(guest, { login: 'altro@example.test', name: 'Sconosciuto' });
  const remote = await decide(true);
  assert.equal(remote.status, 409);
  assert.equal((await remote.json()).code, 'ADMISSION_PC_ONLY');
  assert.equal((await decide(false)).status, 200);
  const refused = await enter(guest, { login: 'altro@example.test' });
  assert.equal(refused.body.code, 'DEVICE_REFUSED');
  // Un secondo telefono del proprietario: approvato dal primo, ma solo con la sua firma.
  const watch = makeKey();
  await enter(watch, { name: 'Orologio' });
  assert.equal((await decide(true, false)).status, 401);
  assert.equal((await enter(watch)).status, 202);
  assert.equal((await decide(true)).status, 200);
  assert.equal((await enter(watch, { name: 'Orologio' })).status, 201);
  assert.equal(gateway.state.devices.length, 2);
}));

test('raffica di richieste: il proprietario non viene sommerso e i suoi dispositivi restano', () => fixture(async ({ gateway, enter, approve }) => {
  const owner = makeKey();
  await enter(owner); approve(); await enter(owner);
  const answers = [];
  for (let index = 0; index < 24; index += 1) answers.push((await enter(makeKey(), { name: `Intruso ${index}` })).status);
  assert.equal(answers.filter((status) => status === 202).length, 3, 'al massimo tre in attesa');
  assert.ok(answers.slice(3).every((status) => status === 429));
  assert.equal(gateway.state.devices.length, 1, 'prima ventuno richieste avrebbero espulso il telefono vero');
}));

test('un token senza chiave protetta, o fermo da un mese, non apre nulla', () => fixture(async ({ gateway, base, enter, approve }) => {
  const code = gateway.createPairingCode({ scope: 'console' }).code;
  const pair = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, scope: 'console', deviceName: 'Vecchio' }) });
  assert.equal(pair.status, 400);
  const owner = makeKey();
  await enter(owner); approve();
  const { body } = await enter(owner);
  const read = async () => (await fetch(`${base}/api/security/summary`, { headers: { Authorization: `Bearer ${body.token}` } })).status;
  assert.equal(await read(), 200);
  gateway.state.devices[0].lastSeenAt = Date.now() - 31 * 86_400_000;
  assert.equal(await read(), 401);
  assert.equal((await enter(owner)).status, 201, 'con la chiave si rientra senza una nuova approvazione');
  gateway.state.devices[0].identity = undefined;
  assert.equal((await fetch(`${base}/api/security/devices/${gateway.state.devices[0].id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${body.token}` } })).status, 401);
}));

test('le richieste scadono, si consumano una volta e un file rovinato non ammette nessuno', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-admission-unit-'));
  try {
    let now = 1_000;
    const admission = new DeviceAdmission({ directory: root, now: () => now });
    const entry = admission.request({ keyId: 'a', name: 'Uno' });
    fs.writeFileSync(path.join(root, 'device-admission-decision.json'), '{rotto');
    assert.equal(admission.outcome('a'), '');
    writeAdmissionDecision(root, 'id-inventato-che-non-esiste', true);
    assert.equal(admission.outcome('a'), '');
    writeAdmissionDecision(root, entry.id, true);
    assert.equal(admission.outcome('a'), 'allowed');
    assert.equal(admission.outcome('a'), '', 'una sola volta');
    const late = admission.request({ keyId: 'b', name: 'Due' });
    now += 4 * 60_000;
    assert.equal(admission.decide(late.id, true), 'missing');
    assert.equal(readAdmissionRequest(root, now), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
