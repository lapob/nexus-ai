const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  RemoteSessionGateway,
  parseDeviceIdentityEnrollment,
  verifyDevicePublicKeySignature
} = require('../src/remote/remote-session-gateway');
const { isVerifiedDeviceIdentity } = require('../src/security/device-identity');
const { verifyReceiptDigest } = require('../src/security/action-receipt');

async function freePort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function deviceKey() {
  const keys = crypto.generateKeyPairSync('ed25519');
  return {
    keys,
    enrollment: {
      algorithm: 'ed25519',
      publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
    }
  };
}

async function pairConsole(baseUrl, gateway, identity = null, name = 'Console verificata') {
  const pairing = gateway.createPairingCode({ scope: 'console' });
  const response = await fetch(`${baseUrl}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${baseUrl}/console` },
    body: JSON.stringify({
      code: pairing.code,
      scope: 'console',
      deviceName: name,
      ...(identity ? { deviceIdentity: identity.enrollment } : {})
    })
  });
  assert.equal(response.status, 201);
  return { ...(await response.json()), key: identity?.keys || null };
}

async function proof(baseUrl, paired, purpose, key = paired.key) {
  const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
  const response = await fetch(`${baseUrl}/api/device/challenge`, {
    method: 'POST', headers, body: JSON.stringify({ purpose })
  });
  assert.equal(response.status, 201);
  const challenge = await response.json();
  return {
    challenge,
    deviceProof: {
      challengeId: challenge.challengeId,
      signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), key.privateKey).toString('base64url')
    }
  };
}

function gatewayFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-remote-device-'));
  let planIdentity = null;
  let executeIdentity = null;
  let sequence = 0;
  const gateway = new RemoteSessionGateway({
    statePath: path.join(root, 'remote-access.json'),
    conversationStore: { list: () => [], save: (record) => record },
    logger: { info() {}, warn() {} },
    onActionPlan: async ({ instruction, deviceIdentity }) => {
      planIdentity = deviceIdentity;
      sequence += 1;
      return {
        message: instruction,
        proposal: { id: `ticket-${sequence}`, summary: 'Verifica', preview: 'operazione', expiresAt: Date.now() + 60_000 }
      };
    },
    onActionExecute: async ({ deviceIdentity }) => {
      executeIdentity = deviceIdentity;
      return { message: 'Operazione completata.' };
    },
    powerExecutor: async () => ({ message: 'Operazione pianificata.' })
  });
  return {
    root,
    gateway,
    identities: () => ({ planIdentity, executeIdentity })
  };
}

test('l enrollment accetta SPKI Ed25519/P-256 e rifiuta algoritmi non previsti', () => {
  const elliptic = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const enrollment = parseDeviceIdentityEnrollment({
    algorithm: 'ecdsa-p256-sha256',
    publicKey: elliptic.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  }, 1234);
  const payload = Buffer.from('test-only-device-proof');
  const derSignature = crypto.sign('sha256', payload, elliptic.privateKey).toString('base64url');
  const p1363Signature = crypto.sign('sha256', payload, { key: elliptic.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  assert.equal(enrollment.algorithm, 'ecdsa-p256-sha256');
  assert.equal(enrollment.enrolledAt, 1234);
  assert.equal(verifyDevicePublicKeySignature(enrollment, payload, derSignature), true);
  assert.equal(verifyDevicePublicKeySignature(enrollment, payload, p1363Signature), true);

  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => parseDeviceIdentityEnrollment({
    publicKey: rsa.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  }), (error) => error.code === 'DEVICE_IDENTITY_ALGORITHM_UNSUPPORTED');
});

test('il call path applicativo inoltra l identita opaca e richiede il livello forte solo quando enrolled', () => {
  const source = fs.readFileSync(require.resolve('../src/application/register-ipc'), 'utf8');
  assert.match(source, /actionRuntime\.propose\(directPlan, \{ subjectId: device\?\.id, deviceIdentity \}\)/);
  assert.match(source, /actionRuntime\.propose\(plan, \{ subjectId: device\?\.id, deviceIdentity \}\)/);
  assert.match(source, /requireVerifiedIdentity: Boolean\(deviceIdentity\)/);
});

test('un device enrolled usa challenge monouso e ticket legato alla stessa chiave', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const paired = await pairConsole(baseUrl, gateway, deviceKey());
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };

    assert.equal(paired.identity.enrolled, true);
    assert.match(paired.identity.keyId, /^[a-f0-9]{64}$/);
    const capabilities = await (await fetch(`${baseUrl}/api/capabilities`, { headers })).json();
    assert.equal(capabilities.deviceIdentity.mode, 'signed-challenge-v1');
    assert.equal(capabilities.deviceIdentity.requiredForSensitiveActions, true);
    assert.equal(capabilities.actionReceipts.contents, 'metadata-only');

    const invalid = await proof(baseUrl, paired, 'action-plan');
    invalid.deviceProof.signature = crypto.randomBytes(64).toString('base64url');
    const rejected = await fetch(`${baseUrl}/api/actions/plan`, {
      method: 'POST', headers,
      body: JSON.stringify({ instruction: 'Non eseguire', deviceProof: invalid.deviceProof })
    });
    assert.equal(rejected.status, 401);
    assert.equal((await rejected.json()).code, 'DEVICE_SIGNATURE_INVALID');
    assert.equal(fixture.identities().planIdentity, null);

    const signedPlan = await proof(baseUrl, paired, 'action-plan');
    const plannedResponse = await fetch(`${baseUrl}/api/actions/plan`, {
      method: 'POST', headers,
      body: JSON.stringify({ instruction: 'Esegui i controlli', deviceProof: signedPlan.deviceProof })
    });
    assert.equal(plannedResponse.status, 200);
    const planned = await plannedResponse.json();
    assert.equal(isVerifiedDeviceIdentity(fixture.identities().planIdentity), true);

    const replay = await fetch(`${baseUrl}/api/actions/plan`, {
      method: 'POST', headers,
      body: JSON.stringify({ instruction: 'Replay', deviceProof: signedPlan.deviceProof })
    });
    assert.equal(replay.status, 401);
    assert.equal((await replay.json()).code, 'DEVICE_CHALLENGE_INVALID');

    const signedExecute = await proof(baseUrl, paired, 'action-execute');
    const executed = await fetch(`${baseUrl}/api/actions/execute`, {
      method: 'POST', headers,
      body: JSON.stringify({ ticketId: planned.proposal.id, approved: true, deviceProof: signedExecute.deviceProof })
    });
    assert.equal(executed.status, 200);
    assert.equal(isVerifiedDeviceIdentity(fixture.identities().executeIdentity), true);
    assert.equal(fixture.identities().executeIdentity.subjectId, fixture.identities().planIdentity.subjectId);

    const persisted = fs.readFileSync(path.join(root, 'remote-access.json'), 'utf8');
    assert.match(persisted, /"algorithm": "ed25519"/);
    assert.doesNotMatch(persisted, /privateKey|BEGIN PRIVATE KEY/);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('la chiave di un altro device non puo consumare il ticket firmato', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const owner = await pairConsole(baseUrl, gateway, deviceKey(), 'Owner');
    const intruder = await pairConsole(baseUrl, gateway, deviceKey(), 'Altro device');
    const ownerHeaders = { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' };
    const intruderHeaders = { Authorization: `Bearer ${intruder.token}`, 'Content-Type': 'application/json' };
    const planProof = await proof(baseUrl, owner, 'action-plan');
    const planned = await (await fetch(`${baseUrl}/api/actions/plan`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ instruction: 'Operazione owner', deviceProof: planProof.deviceProof })
    })).json();
    const executeProof = await proof(baseUrl, intruder, 'action-execute');
    const response = await fetch(`${baseUrl}/api/actions/execute`, {
      method: 'POST', headers: intruderHeaders,
      body: JSON.stringify({ ticketId: planned.proposal.id, approved: true, deviceProof: executeProof.deviceProof })
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'ACTION_TICKET_IDENTITY_MISMATCH');
    assert.equal(fixture.identities().executeIdentity, null);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('power restituisce una ricevuta metadata-only verificabile', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const paired = await pairConsole(baseUrl, gateway, deviceKey());
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
    const planProof = await proof(baseUrl, paired, 'power-plan');
    const planned = await (await fetch(`${baseUrl}/api/system/power/plan`, {
      method: 'POST', headers,
      body: JSON.stringify({ action: 'restart', deviceProof: planProof.deviceProof })
    })).json();
    const executeProof = await proof(baseUrl, paired, 'power-execute');
    const response = await fetch(`${baseUrl}/api/system/power/execute`, {
      method: 'POST', headers,
      body: JSON.stringify({ ticketId: planned.proposal.id, approved: true, deviceProof: executeProof.deviceProof })
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(verifyReceiptDigest(result.receipt), true);
    assert.equal(result.receipt.subject.kind, 'verified-device');
    const serialized = JSON.stringify(result.receipt);
    assert.equal(serialized.includes(paired.device.id), false);
    assert.equal(serialized.includes(paired.identity.keyId), false);
    assert.equal(serialized.includes('restart'), false);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('lo spegnimento si annulla solo dal dispositivo che lo ha confermato e solo entro il conto alla rovescia', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  let aborts = 0;
  gateway.powerExecutor = async () => ({ message: 'Spegnimento programmato tra 15 secondi.', delaySeconds: 15 });
  gateway.powerAbortExecutor = async () => { aborts += 1; return {}; };
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const owner = await pairConsole(baseUrl, gateway, deviceKey(), 'Owner');
    const other = await pairConsole(baseUrl, gateway, deviceKey(), 'Altro');
    const ownerHeaders = { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' };
    const otherHeaders = { Authorization: `Bearer ${other.token}`, 'Content-Type': 'application/json' };
    const abort = async (paired, headers) => fetch(`${baseUrl}/api/system/power/abort`, {
      method: 'POST', headers, body: JSON.stringify({ deviceProof: (await proof(baseUrl, paired, 'power-abort')).deviceProof })
    });
    assert.equal((await abort(owner, ownerHeaders)).status, 409, 'nessuno spegnimento in corso');
    const planned = await (await fetch(`${baseUrl}/api/system/power/plan`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ action: 'shutdown', deviceProof: (await proof(baseUrl, owner, 'power-plan')).deviceProof })
    })).json();
    const executed = await (await fetch(`${baseUrl}/api/system/power/execute`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ ticketId: planned.proposal.id, approved: true, deviceProof: (await proof(baseUrl, owner, 'power-execute')).deviceProof })
    })).json();
    assert.equal(executed.delaySeconds, 15);
    assert.equal((await abort(other, otherHeaders)).status, 409, 'un altro dispositivo non annulla');
    const response = await abort(owner, ownerHeaders);
    assert.equal(response.status, 200);
    assert.match((await response.json()).message, /resta acceso/);
    assert.equal(aborts, 1);
    assert.equal((await abort(owner, ownerHeaders)).status, 409, 'annullato una volta sola');
    const unsigned = await fetch(`${baseUrl}/api/system/power/abort`, { method: 'POST', headers: ownerHeaders, body: '{}' });
    assert.notEqual(unsigned.status, 200, 'senza firma del dispositivo non si annulla');
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('revoca da Control: firmata, un altro dispositivo o se stesso, mai senza firma', async () => {
  const { root, gateway } = gatewayFixture();
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const owner = await pairConsole(baseUrl, gateway, deviceKey(), 'Telefono');
    const old = await pairConsole(baseUrl, gateway, deviceKey(), 'Emulatore');
    const headers = { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' };
    const revoke = async (deviceId, signed = true) => fetch(`${baseUrl}/api/security/devices/revoke`, {
      method: 'POST', headers,
      body: JSON.stringify({ deviceId, ...(signed ? { deviceProof: (await proof(baseUrl, owner, 'device-revoke')).deviceProof } : {}) })
    });
    assert.notEqual((await revoke(old.device.id, false)).status, 200, 'senza firma non si revoca');
    assert.equal(gateway.state.devices.length, 2);
    assert.equal((await revoke('sconosciuto')).status, 404);
    const response = await revoke(old.device.id);
    assert.equal(response.status, 200);
    const summary = await response.json();
    assert.equal(summary.self, false);
    assert.deepEqual(summary.devices.map((entry) => entry.name), ['Telefono']);
    assert.equal(gateway.state.devices.some((entry) => entry.id === old.device.id), false);
    assert.equal((await fetch(`${baseUrl}/api/system/telemetry`, { headers: { Authorization: `Bearer ${old.token}` } })).status, 401);
    const self = await revoke(owner.device.id);
    assert.equal(self.status, 200);
    assert.equal((await self.json()).self, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(gateway.state.devices.length, 0, 'scollegato anche se stesso');
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('un dispositivo revocato da un altro non si riassocia da solo; scollegare se stessi resta reversibile', async () => {
  const { root, gateway } = gatewayFixture();
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const ownerKey = deviceKey(), lostKey = deviceKey();
    const owner = await pairConsole(baseUrl, gateway, ownerKey, 'Telefono');
    const bootstrap = (key) => fetch(`${baseUrl}/api/console/bootstrap`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-User-Login': 'owner@example.test' },
      body: JSON.stringify({ deviceName: 'Orologio', deviceIdentity: key.enrollment })
    });
    const revoke = async (deviceId, by = owner) => fetch(`${baseUrl}/api/security/devices/revoke`, {
      method: 'POST', headers: { Authorization: `Bearer ${by.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, deviceProof: (await proof(baseUrl, by, 'device-revoke')).deviceProof })
    });
    const first = await (await bootstrap(lostKey)).json();
    assert.equal((await revoke(first.device.id)).status, 200);
    const refused = await bootstrap(lostKey);
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).code, 'DEVICE_REVOKED');
    await bootstrap(lostKey);
    assert.equal(gateway.securityEvents.events.filter((event) => event.type === 'console.bootstrap.revoked').length, 1, 'una riga sola nel registro');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'remote-access.json'), 'utf8')).blockedKeys.length, 1, 'il blocco resta dopo un riavvio');
    await pairConsole(baseUrl, gateway, lostKey, 'Orologio');
    assert.equal(gateway.state.blockedKeys.length, 0, 'il codice del proprietario riammette il dispositivo');
    assert.equal((await revoke(owner.device.id)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await bootstrap(ownerKey)).status, 201, 'chi si è scollegato da sé può tornare');
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('stessa chiave associata di nuovo: la voce vecchia sparisce solo dopo la firma del nuovo accesso', async () => {
  const { root, gateway } = gatewayFixture();
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const key = deviceKey();
    const before = await pairConsole(baseUrl, gateway, key, 'Telefono');
    const other = await pairConsole(baseUrl, gateway, deviceKey(), 'Tablet');
    const again = await pairConsole(baseUrl, gateway, key, 'Telefono');
    assert.equal(gateway.state.devices.length, 3, 'l’associazione da sola non cancella nulla');
    const headers = { Authorization: `Bearer ${again.token}`, 'Content-Type': 'application/json' };
    const unsigned = await fetch(`${baseUrl}/api/device/confirm`, { method: 'POST', headers, body: '{}' });
    assert.notEqual(unsigned.status, 200);
    assert.equal(gateway.state.devices.length, 3, 'senza firma resta tutto');
    const confirmed = await fetch(`${baseUrl}/api/device/confirm`, {
      method: 'POST', headers, body: JSON.stringify({ deviceProof: (await proof(baseUrl, again, 'device-confirm')).deviceProof })
    });
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json()).replaced, 1);
    assert.deepEqual(gateway.state.devices.map((entry) => entry.id).sort(), [other.device.id, again.device.id].sort());
    assert.equal((await fetch(`${baseUrl}/api/system/telemetry`, { headers: { Authorization: `Bearer ${before.token}` } })).status, 401);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('spegni quando l’AI ha finito: aspetta, si annulla senza shutdown /a, poi parte solo con l’AI ferma', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  let executed = 0, aborts = 0, busy = true;
  const noted = [];
  gateway.powerExecutor = async () => { executed += 1; return { message: 'Spegnimento programmato tra 15 secondi.', delaySeconds: 15 }; };
  gateway.powerAbortExecutor = async () => { aborts += 1; return {}; };
  gateway.aiBusyProvider = () => busy;
  gateway.idlePowerPollMs = 20;
  let localAbort = false;
  gateway.powerLedger = {
    noteRequested: (action) => noted.push(action), noteAborted: () => noted.push('aborted'),
    entries: () => [{ offAt: 1, onAt: 2, offlineMs: 1, cause: 'other' }],
    availability: () => ({ percent: 97.5, since: 1, windowMs: 2, offlineMs: 1, days: 30 }),
    consumeLocalAbort: () => { const value = localAbort; localAbort = false; return value; }
  };
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const owner = await pairConsole(baseUrl, gateway, deviceKey(), 'Owner');
    const headers = { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' };
    const plan = async () => (await (await fetch(`${baseUrl}/api/system/power/plan`, {
      method: 'POST', headers, body: JSON.stringify({ action: 'shutdown', deviceProof: (await proof(baseUrl, owner, 'power-plan')).deviceProof })
    })).json()).proposal.id;
    const execute = async (ticketId) => fetch(`${baseUrl}/api/system/power/execute`, {
      method: 'POST', headers,
      body: JSON.stringify({ ticketId, approved: true, whenIdle: true, deviceProof: (await proof(baseUrl, owner, 'power-execute')).deviceProof })
    });
    const waiting = await (await execute(await plan())).json();
    assert.equal(waiting.waiting, true);
    assert.equal(executed, 0, 'con l’AI al lavoro non si spegne');
    assert.equal(gateway.powerState().pending.mode, 'idle');
    assert.equal(gateway.powerState().history.length, 1);
    assert.equal((await execute(await plan())).status, 409, 'un secondo spegnimento non si sovrappone');
    const aborted = await fetch(`${baseUrl}/api/system/power/abort`, {
      method: 'POST', headers, body: JSON.stringify({ deviceProof: (await proof(baseUrl, owner, 'power-abort')).deviceProof })
    });
    assert.equal(aborted.status, 200);
    assert.equal(aborts, 0, 'in attesa non serve shutdown /a');
    assert.equal(gateway.powerState().pending, null);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(executed, 0, 'annullato: non parte più');

    await execute(await plan());
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(executed, 0);
    busy = false;
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(executed, 1, 'l’AI ha finito: parte il conto alla rovescia');
    assert.equal(gateway.powerState().pending.mode, 'countdown');
    assert.deepEqual(noted, ['aborted', 'shutdown']);
    assert.equal(gateway.powerState().availability.percent, 97.5, 'disponibilità del mese in telemetria');

    // «Annulla» premuto sull'avviso del PC: il server chiude il conto alla rovescia anche per Control.
    localAbort = true;
    await new Promise((resolve) => setTimeout(resolve, 700));
    assert.equal(gateway.powerState().pending, null, 'annullato dal PC');
    assert.deepEqual(noted, ['aborted', 'shutdown', 'aborted']);
    assert.equal(aborts, 0, 'shutdown /a lo esegue l’avviso sul PC, non il server');
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('spegnimento a tempo: durata firmata nel piano, annullabile da ogni dispositivo Console, mai a sorpresa', async () => {
  const { root, gateway } = gatewayFixture();
  const executed = [];
  let aborts = 0;
  gateway.powerExecutor = async (action, seconds) => { executed.push([action, seconds]); return { delaySeconds: seconds }; };
  gateway.powerAbortExecutor = async () => { aborts += 1; return {}; };
  gateway.timerPowerPollMs = 15;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 90));
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const watch = await pairConsole(baseUrl, gateway, deviceKey(), 'Orologio'), phone = await pairConsole(baseUrl, gateway, deviceKey(), 'Telefono'),
      tablet = await pairConsole(baseUrl, gateway, deviceKey(), 'Tablet'), third = await pairConsole(baseUrl, gateway, deviceKey(), 'Terzo');
    const send = async (who, step, body = {}) => fetch(`${baseUrl}/api/system/power/${step}`, {
      method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, deviceProof: (await proof(baseUrl, who, `power-${step}`)).deviceProof })
    });
    const schedule = async (who, afterMinutes) => {
      const { proposal } = await (await send(who, 'plan', { action: 'shutdown', afterMinutes })).json();
      return send(who, 'execute', { ticketId: proposal.id, approved: true });
    };
    for (const wrong of [4, 721, 10.5, '30', -5]) assert.equal((await send(tablet, 'plan', { action: 'shutdown', afterMinutes: wrong })).status, 400, String(wrong));
    const answer = await (await schedule(watch, 30)).json();
    assert.equal(answer.waiting, true);
    assert.ok(Math.abs(answer.waitUntil - Date.now() - 30 * 60_000) < 5_000);
    assert.deepEqual([gateway.powerState().pending.mode, gateway.powerState().pending.until], ['timer', answer.waitUntil]);
    await settle();
    assert.deepEqual(executed, [], 'prima dell’ultimo minuto non parte nulla');
    // Una scelta nuova prende il posto del timer; il telefono ferma quello dell'orologio.
    assert.equal((await schedule(watch, 60)).status, 200);
    assert.equal((await send(phone, 'abort')).status, 200);
    assert.equal(aborts, 0);
    assert.equal(gateway.powerState().pending, null);

    await schedule(phone, 15);
    gateway.pendingPower.until = Date.now() + 40_000;
    await settle();
    assert.equal(executed.length, 1);
    assert.ok(executed[0][1] >= 38 && executed[0][1] <= 40, 'Windows conta i secondi che mancano');
    assert.equal(gateway.powerState().pending.mode, 'countdown');
    assert.equal((await send(watch, 'abort')).status, 200);
    assert.equal(aborts, 1, 'nell’ultimo minuto si ferma Windows');

    // PC rimasto in sospensione oltre l'ora scelta.
    await schedule(third, 15);
    gateway.pendingPower.until = Date.now() - 10 * 60_000;
    await settle();
    assert.equal(executed.length, 1, 'al risveglio non si spegne');
    assert.equal(gateway.pendingPower, null);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('la migrazione legacy conserva i controlli precedenti senza fingere una identita verificata', async () => {
  const fixture = gatewayFixture();
  const { root, gateway } = fixture;
  try {
    const port = await freePort();
    await gateway.configure({ enabled: true, port });
    const baseUrl = `http://127.0.0.1:${port}`;
    const paired = await pairConsole(baseUrl, gateway);
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
    const capabilities = await (await fetch(`${baseUrl}/api/capabilities`, { headers })).json();
    assert.equal(capabilities.deviceIdentity.mode, 'legacy-token-bound');
    assert.equal(capabilities.deviceIdentity.upgradeRecommended, true);
    assert.equal((await fetch(`${baseUrl}/api/device/challenge`, {
      method: 'POST', headers, body: JSON.stringify({ purpose: 'action-plan' })
    })).status, 428);
    const planned = await (await fetch(`${baseUrl}/api/actions/plan`, {
      method: 'POST', headers, body: JSON.stringify({ instruction: 'Compatibilita legacy' })
    })).json();
    assert.equal(isVerifiedDeviceIdentity(fixture.identities().planIdentity), false);
    assert.equal((await fetch(`${baseUrl}/api/actions/execute`, {
      method: 'POST', headers, body: JSON.stringify({ ticketId: planned.proposal.id, approved: false })
    })).status, 400);
    const executed = await fetch(`${baseUrl}/api/actions/execute`, {
      method: 'POST', headers, body: JSON.stringify({ ticketId: planned.proposal.id, approved: true })
    });
    assert.equal(executed.status, 200);
    assert.equal(fixture.identities().executeIdentity, null);
  } finally {
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function pausedUpload(url, token, payload, headers = {}) {
  let request;
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
  const result = new Promise((resolve) => {
    request = http.request(url, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json', 'Content-Length': bytes.length, ...headers }
    }, (response) => {
      response.resume();
      response.once('end', () => resolve({ status: response.statusCode }));
    });
    request.once('error', () => resolve({ disconnected: true }));
    request.setTimeout(5000, () => request.destroy());
    request.write(bytes.subarray(0, 1));
  });
  return { result, finish: () => request.end(bytes.subarray(1)), destroy: () => request.destroy() };
}

for (const operation of ['action', 'power']) {
  test(`la revoca blocca una richiesta legacy ${operation} ancora in ricezione`, async () => {
    const { root, gateway } = gatewayFixture();
    let executions = 0;
    let upload;
    try {
      gateway.onActionExecute = async () => { executions += 1; return {}; };
      gateway.powerExecutor = async () => { executions += 1; return {}; };
      await gateway.configure({ enabled: true, port: await freePort() });
      const base = `http://127.0.0.1:${gateway.state.port}`;
      const paired = await pairConsole(base, gateway);
      const route = operation === 'action' ? '/api/actions' : '/api/system/power';
      const planned = await (await fetch(`${base}${route}/plan`, {
        method: 'POST', headers: { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(operation === 'action' ? { instruction: 'Controllo simulato' } : { action: 'restart' })
      })).json();
      const originalBody = gateway.body.bind(gateway);
      let entered;
      const receiving = new Promise(resolve => { entered = resolve; });
      gateway.body = (request) => {
        if (request.url === `${route}/execute`) entered();
        return originalBody(request);
      };
      upload = pausedUpload(`${base}${route}/execute`, paired.token, { ticketId: planned.proposal.id, approved: true });
      await receiving;
      gateway.revokeDevice(paired.device.id);
      upload.finish();
      const outcome = await upload.result;
      assert.ok(outcome.disconnected || outcome.status === 401, JSON.stringify(outcome));
      assert.equal(executions, 0);
    } finally { upload?.destroy(); await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
  });
}

test('la revoca durante upload vocale firmato impedisce la trascrizione', async () => {
  const { root, gateway } = gatewayFixture();
  let upload;
  let transcriptions = 0;
  try {
    gateway.voiceTranscriber = async () => { transcriptions += 1; return { text: 'simulato' }; };
    await gateway.configure({ enabled: true, port: await freePort() });
    const base = `http://127.0.0.1:${gateway.state.port}`;
    const paired = await pairConsole(base, gateway, deviceKey());
    const signed = await proof(base, paired, 'voice-transcribe');
    const audio = Buffer.alloc(8044);
    audio.write('RIFF'); audio.writeUInt32LE(8036, 4); audio.write('WAVEfmt ', 8);
    audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
    audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
    audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
    audio.write('data', 36); audio.writeUInt32LE(8000, 40);
    let entered;
    const receiving = new Promise(resolve => { entered = resolve; });
    const original = gateway.rawBody.bind(gateway);
    gateway.rawBody = (request, limit) => { entered(); return original(request, limit); };
    upload = pausedUpload(`${base}/api/voice/transcribe`, paired.token, audio, {
      'Content-Type': 'audio/wav', 'X-Nexus-Device-Challenge': signed.deviceProof.challengeId,
      'X-Nexus-Device-Signature': signed.deviceProof.signature
    });
    await receiving;
    gateway.revokeDevice(paired.device.id);
    upload.finish();
    const outcome = await upload.result;
    assert.ok(outcome.disconnected || outcome.status === 401);
    assert.equal(transcriptions, 0);
  } finally { upload?.destroy(); await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

for (const boundary of ['proof', 'presence', 'planning']) {
  test(`la revoca durante attesa ${boundary} non avvia operazioni o ricrea ticket`, async () => {
    const { root, gateway } = gatewayFixture();
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    let entered;
    const arrived = new Promise(resolve => { entered = resolve; });
    let executions = 0;
    try {
      gateway.onActionExecute = async () => { executions += 1; return {}; };
      gateway.presenceStatusProvider = async () => ({ available: true, nucleusVisible: false, allowedActions: ['show-nucleus'] });
      gateway.presenceActionExecutor = async () => { executions += 1; };
      await gateway.configure({ enabled: true, port: await freePort() });
      const base = `http://127.0.0.1:${gateway.state.port}`;
      const paired = await pairConsole(base, gateway, boundary === 'proof' ? deviceKey() : null);
      const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
      const route = boundary === 'presence' ? '/api/presence' : '/api/actions';
      let payload = { instruction: 'Piano simulato' };
      let purpose = 'action-plan';
      if (boundary === 'presence') {
        const plan = await (await fetch(`${base}${route}/plan`, { method: 'POST', headers,
          body: JSON.stringify({ action: 'show-nucleus' }) })).json();
        payload = { ticketId: plan.proposal.id, approved: true };
        gateway.presenceStatusProvider = async () => { entered(); await waiting;
          return { available: true, nucleusVisible: false, allowedActions: ['show-nucleus'] }; };
      } else if (boundary === 'proof') {
        payload.deviceProof = (await proof(base, paired, purpose)).deviceProof;
        const original = gateway.deviceChallenges.verify.bind(gateway.deviceChallenges);
        gateway.deviceChallenges.verify = async input => { const identity = await original(input);
          entered(); await waiting; return identity; };
      } else {
        gateway.onActionPlan = async () => { entered(); await waiting;
          return { proposal: { id: 'late-ticket', expiresAt: Date.now() + 60000 } }; };
      }
      const pending = fetch(`${base}${route}/${boundary === 'presence' ? 'execute' : 'plan'}`, {
        method: 'POST', headers, body: JSON.stringify(payload)
      }).then(response => ({ status: response.status }), () => ({ disconnected: true }));
      await arrived;
      gateway.revokeDevice(paired.device.id);
      release();
      const outcome = await pending;
      await new Promise(setImmediate);
      assert.ok(outcome.disconnected || outcome.status === 401, JSON.stringify(outcome));
      assert.equal(executions, 0);
      assert.equal(gateway.privateActionTickets.size, 0);
      assert.equal(gateway.presenceTickets.size, 0);
    } finally { release(); await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
  });
}

test('una rotazione valida conserva la richiesta in ricezione e il device non revocato', async () => {
  const { root, gateway } = gatewayFixture();
  let upload;
  try {
    await gateway.configure({ enabled: true, port: await freePort() });
    const base = `http://127.0.0.1:${gateway.state.port}`;
    const paired = await pairConsole(base, gateway);
    let entered;
    const receiving = new Promise(resolve => { entered = resolve; });
    const original = gateway.body.bind(gateway);
    gateway.body = (request) => { entered(); return original(request); };
    upload = pausedUpload(`${base}/api/actions/plan`, paired.token, { instruction: 'Rotazione valida' });
    await receiving;
    gateway.rotateDeviceToken(gateway.state.devices.find(device => device.id === paired.device.id));
    upload.finish();
    assert.equal((await upload.result).status, 200);
    assert.equal(gateway.privateActionTickets.size, 1);
    await new Promise(setImmediate);
    assert.equal(gateway.activeDeviceRequests.size, 0);
  } finally { upload?.destroy(); await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('una revoca dopo effetto presenza conserva la ricevuta finale locale', async () => {
  const { root, gateway } = gatewayFixture();
  let applied = false;
  let paired;
  try {
    gateway.presenceStatusProvider = async () => {
      if (applied) gateway.revokeDevice(paired.device.id);
      return { available: true, nucleusVisible: applied, allowedActions: ['show-nucleus'] };
    };
    gateway.presenceActionExecutor = async () => { applied = true; };
    await gateway.configure({ enabled: true, port: await freePort() });
    const base = `http://127.0.0.1:${gateway.state.port}`;
    paired = await pairConsole(base, gateway);
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
    const plan = await (await fetch(`${base}/api/presence/plan`, { method: 'POST', headers,
      body: JSON.stringify({ action: 'show-nucleus' }) })).json();
    await fetch(`${base}/api/presence/execute`, { method: 'POST', headers,
      body: JSON.stringify({ ticketId: plan.proposal.id, approved: true }) }).catch(() => null);
    await new Promise(setImmediate);
    assert.equal(applied, true);
    const lines = fs.readFileSync(gateway.remoteReceiptPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].outcome, 'completed');
    assert.equal(lines[0].tool, 'desktop_presence');
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('la finestra di un\'app si guarda solo con la firma del dispositivo e il registro non dice quale', async () => {
  const { root, gateway } = gatewayFixture();
  const asked = [];
  try {
    gateway.previewExecutor = async (id, small) => { asked.push([id, small]); return { ok: true, width: 1, height: 1, jpeg: '/9j/AAAA' }; };
    gateway.publicPort = await freePort();
    await gateway.configure({ enabled: true, port: await freePort() });
    const base = `http://127.0.0.1:${gateway.state.port}`;
    const paired = await pairConsole(base, gateway, deviceKey());
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
    const ask = async (origin, body) => fetch(`${origin}/api/presence/preview`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.notEqual((await ask(base, { applicationId: 'chrome' })).status, 200);
    const wrong = await proof(base, paired, 'clipboard');
    assert.notEqual((await ask(base, { applicationId: 'chrome', deviceProof: wrong.deviceProof })).status, 200);
    assert.deepEqual(asked, []);
    for (const small of [false, true]) {
      const { deviceProof } = await proof(base, paired, 'window-preview');
      const response = await ask(base, { applicationId: 'chrome', small, deviceProof });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).ok, true);
    }
    assert.deepEqual(asked, [['chrome', false], ['chrome', true]]);
    const logged = gateway.securityEvents.list ? gateway.securityEvents.list().filter((event) => event.type === 'window.preview') : [];
    assert.ok(logged.length <= 1);
    assert.doesNotMatch(JSON.stringify(logged), /chrome/);
    assert.equal((await ask(`http://127.0.0.1:${gateway.publicPort}`, { applicationId: 'chrome' })).status, 404);
  } finally { await gateway.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('l\'accesso ospite nasce firmato, comanda solo la musica e finisce con il dispositivo che lo ha creato', async () => {
  const { root, gateway } = gatewayFixture();
  const before = process.env.NEXUS_PUBLIC_URL;
  process.env.NEXUS_PUBLIC_URL = 'https://ai.example.com';
  const played = [];
  try {
    gateway.mediaExecutor = async (command) => { played.push(command); return { available: true, volume: 30, muted: false, outputs: [{ id: '1', name: 'Cuffie private' }], playing: null }; };
    gateway.publicPort = await freePort();
    await gateway.configure({ enabled: true, port: await freePort() });
    const base = `http://127.0.0.1:${gateway.state.port}`, open = `http://127.0.0.1:${gateway.publicPort}`;
    const paired = await pairConsole(base, gateway, deviceKey());
    const headers = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' };
    const pass = async (body) => fetch(`${base}/api/system/music-pass`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.notEqual((await pass({ op: 'create', minutes: 60 })).status, 201);
    const created = await pass({ op: 'create', minutes: 60, deviceProof: (await proof(base, paired, 'music-pass')).deviceProof });
    assert.equal(created.status, 201);
    const { link, qr, until } = await created.json();
    assert.match(link, /^https:\/\/ai\.example\.com\/musica#[\w-]{43}$/);
    assert.ok(qr.length > 20 && until > Date.now());
    const token = link.split('#')[1];
    const guest = async (body, key = token, path = '/api/musica') => fetch(`${open}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    const page = await fetch(`${open}/musica`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'nonce-/);
    assert.equal((await fetch(`${open}/api/system/music-pass`, { headers })).status, 404);

    const seen = await (await guest({ op: 'volume', value: 30 })).json();
    assert.equal(seen.volume, 30);
    assert.doesNotMatch(JSON.stringify(seen), /Cuffie/);
    assert.equal((await guest({ op: 'output', value: '1' })).status, 400);
    assert.equal((await guest({ op: 'status' }, 'x'.repeat(43))).status, 404);
    // Il codice dell'ospite non vale per nessun'altra porta.
    for (const path of ['/api/system/telemetry', '/api/media', '/api/presence/status', '/api/clipboard']) assert.ok((await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } })).status >= 400, path);
    assert.deepEqual(played, [{ op: 'volume', value: 30 }]);

    const status = await (await fetch(`${base}/api/system/music-pass`, { headers })).json();
    assert.equal(status.active, true);
    assert.equal('link' in status, false);
    await gateway.revokeDevice(paired.device.id);
    assert.equal((await guest({ op: 'status' })).status, 404);
  } finally {
    if (before === undefined) delete process.env.NEXUS_PUBLIC_URL; else process.env.NEXUS_PUBLIC_URL = before;
    await gateway.stop(); fs.rmSync(root, { recursive: true, force: true });
  }
});
