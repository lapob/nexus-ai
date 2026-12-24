/**
 * @module tests/window-preview
 * @description Anteprima di una finestra: solo l'app chiesta, motivi chiari quando non si può, niente percorsi né numeri di finestra.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWindowPreview } = require('../src/infrastructure/windows/window-preview');
const { parseLook } = require('../src/infrastructure/windows/window-probe');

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
