/**
 * @module tests/window-preview
 * @description Anteprima di una finestra: solo l'app chiesta, motivi chiari quando non si può, niente percorsi né numeri di finestra.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { clearDesk, createWindowPreview, moveApplication, pairApplications, placesOf, refillDesk, tuckApplication, tuckedOf } = require('../src/infrastructure/windows/window-preview');
const { parseLook, parseMove, parseScan, parseSettled } = require('../src/infrastructure/windows/window-probe');

const scan = {
  processes: new Map([[1, { id: 1, file: 'c:\\chrome.exe' }], [2, { id: 2, file: 'c:\\altro.exe' }], [3, { id: 3, file: 'c:\\windowsterminal.exe' }]]),
  windows: [{ window: '11', process: 1, console: false }, { window: '22', process: 2, console: false }, { window: '33', process: 3, console: true }]
};

function bench(look = { width: 4, height: 3, jpeg: '/9j/AAAA' }) {
  const asked = [];
  const probe = { scan: async () => scan, look: async (windows) => { asked.push(windows); return look; } };
  const preview = createWindowPreview({ probe, now: () => 5, special: { claude: ({ id }) => id === 2 }, installed: (id) => (id === 'pc-abc' ? ['22'] : []) });
  return { asked, preview };
}

test('guarda soltanto le finestre dell\'app chiesta', async () => {
  const { asked, preview } = bench();
  assert.deepEqual(await preview({ id: 'chrome' }), { ok: true, width: 4, height: 3, jpeg: '/9j/AAAA', at: 5 });
  await preview({ id: 'claude' });
  await preview({ id: 'pc-abc' });
  await preview({ id: 'server-console' });
  assert.deepEqual(asked, [['11'], ['22'], ['22'], ['33']]);
});

test('un\'app chiusa o sconosciuta non fa partire nessuna cattura', async () => {
  const { asked, preview } = bench();
  assert.deepEqual(await preview({ id: 'pc-ignota' }), { ok: false, reason: 'closed' });
  await assert.rejects(preview({ id: '..\\cmd' }), { status: 400 });
  assert.deepEqual(asked, []);
});

test('motivi leggibili quando l\'immagine non c\'è', async () => {
  assert.deepEqual(await bench({ reason: 'minimized' }).preview({ id: 'chrome' }), { ok: false, reason: 'minimized' });
  assert.deepEqual(await bench({ reason: 'strano' }).preview({ id: 'chrome' }), { ok: false, reason: 'hidden' });
  assert.deepEqual(parseLook('N\tbusy\r\n'), { reason: 'busy' });
  assert.deepEqual(parseLook('J\t10\t20\t/9j/AAAA\n'), { width: 10, height: 20, jpeg: '/9j/AAAA' });
  assert.deepEqual(parseLook('J\t10\t20\t<script>'), { reason: 'hidden' });
});

test('la finestra si sposta sul monitor accanto e lo stato dice dove sta ogni app', async () => {
  const special = { claude: ({ id }) => id === 2 };
  const placed = { ...scan, monitors: 2, windows: [{ window: '12', process: 1, monitor: 1 }, { ...scan.windows[0], monitor: 0 }, { ...scan.windows[1], monitor: 0 }] };
  assert.deepEqual(placesOf(['chrome', 'claude', 'notepad'], placed, { special }), { chrome: 1, claude: 0 }, 'vale la finestra più vicina a chi guarda');
  assert.deepEqual(placesOf(['chrome'], { ...placed, monitors: 1 }, { special }), {});
  const asked = [];
  const probe = (answer) => ({ scan: async () => placed, move: async (windows) => { asked.push(windows); return answer; } });
  assert.equal(await moveApplication('claude', { probe: probe({ monitor: 1 }), special }), 1);
  await assert.rejects(moveApplication('chrome', { probe: probe({ reason: 'denied' }), special }), { code: 'DESKTOP_APP_MOVE_FAILED', reason: 'denied' });
  await assert.rejects(moveApplication('notepad', { probe: probe({ monitor: 1 }), special }), { reason: 'closed' });
  assert.deepEqual(asked, [['22'], ['12', '11']], 'chiusa: nessun comando parte');
  assert.deepEqual(parseMove('M\t1\r\n'), { monitor: 1 });
  assert.deepEqual(parseMove('N\tbusy\n'), { reason: 'busy' });
  assert.deepEqual(parseMove(''), { reason: 'denied' });
  const read = parseScan('P\t5\t30\t\tC:\\a.exe\nW\t1\t5\t0\t1\nW\t2\t5\t0\t-1\nS\t2\nF\t5\t0');
  assert.equal(read.monitors, 2);
  assert.deepEqual(read.windows.map(({ monitor }) => monitor), [1, undefined]);
  assert.equal(read.active, -1, 'un osservatore di prima non lo dice');
  assert.equal(parseScan('S\t2\nF\t5\t0\t1').active, 1);
});

test('un\'app si riduce a icona, e lo è solo se sulla scrivania non resta nulla', async () => {
  const special = { claude: ({ id }) => id === 2 }, asked = [];
  const probe = (answer) => ({ scan: async () => scan, tuck: async (windows) => { asked.push(windows); return answer; } });
  await tuckApplication('chrome', { probe: probe({ monitor: 1 }), special });
  await assert.rejects(tuckApplication('claude', { probe: probe({ reason: 'busy' }), special }), { code: 'DESKTOP_APP_TUCK_FAILED', reason: 'busy' });
  await assert.rejects(tuckApplication('notepad', { probe: probe({ monitor: 1 }), special }), { reason: 'closed' });
  assert.deepEqual(asked, [['11'], ['22']], 'chiusa: nessun comando parte');
  const read = parseScan('P\t5\t30\t\tC:\\chrome.exe\nP\t6\t30\t\tC:\\vlc.exe\nP\t7\t30\t\tC:\\code.exe\nW\t1\t5\t0\t0\t1\nW\t2\t5\t0\t0\t2\nW\t3\t6\t0\t0\t1\nW\t4\t6\t0\t0\t0\nW\t5\t7\t0\t0\t0\nS\t1\nF\t7\t0');
  assert.deepEqual(tuckedOf(['chrome', 'vlc', 'vscode', 'notepad'], read, { special: {} }), ['chrome']);
});

test('la scrivania si libera: tornano su solo le finestre scese insieme', async () => {
  const windows = [{ window: '1' }, { window: '2', iconic: true }, { window: '3', fixed: true }, { window: '4' }, { window: '5' }], asked = [];
  const probe = (answer) => ({ scan: async () => ({ windows }), sweep: async (list) => { asked.push(list); return answer; }, unsweep: async (list) => { asked.push(list); return answer; } });
  assert.deepEqual(await clearDesk({ probe: probe(['5', '1']) }), ['1', '5'], 'chi non è scesa non si riporta su, e l’ordine resta quello della scrivania');
  await assert.rejects(clearDesk({ probe: probe([]) }), { code: 'DESKTOP_CLEAR_FAILED' });
  assert.deepEqual(await refillDesk(['1', '5'], { probe: probe(['5', '1']) }), ['5', '1']);
  await assert.rejects(refillDesk([], { probe: probe(['1']) }), { code: 'DESKTOP_REFILL_FAILED' });
  assert.deepEqual(asked, [['1', '4', '5'], ['1', '4', '5'], ['1', '5']]);
  assert.deepEqual([parseSettled('D\t12\t-3\tx\r\n'), parseSettled('D\n'), parseSettled('')], [['12', '-3'], [], []]);
});

test('due app si affiancano quando hanno entrambe una finestra, la prima a sinistra', async () => {
  const special = { claude: ({ id }) => id === 2 };
  const asked = [];
  let scans = 0;
  const probe = (answer, late = 0) => ({ scan: async () => ((scans += 1) <= late ? { ...scan, windows: scan.windows.slice(0, 1) } : scan), pair: async (...windows) => { asked.push(windows); return answer; } });
  assert.equal(await pairApplications('claude', 'chrome', { probe: probe({ monitor: 0 }, 2), special, pauseMs: 1 }), 0, 'aspetta la finestra che sta arrivando');
  assert.deepEqual(asked, [[['11'], ['22']]]);
  await assert.rejects(pairApplications('notepad', 'chrome', { probe: probe({ monitor: 0 }), special, waitMs: 5, pauseMs: 1 }), { code: 'DESKTOP_APP_PAIR_FAILED', reason: 'closed' });
  await assert.rejects(pairApplications('claude', 'chrome', { probe: probe({ reason: 'denied' }), special }), { reason: 'denied' });
  assert.equal(asked.length, 2, 'senza una delle due finestre nessun comando parte');
});
