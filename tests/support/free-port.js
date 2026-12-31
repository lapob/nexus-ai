const net = require('node:net');

const FIRST = 20_000, BLOCK = 100, BLOCKS = 100;
let base = 0, next = 0;

const hold = (port) => new Promise((resolve) => {
  const probe = net.createServer().once('error', () => resolve(null));
  probe.listen(port, '127.0.0.1', () => resolve(probe));
});

/**
 * Una porta libera, fuori da quelle che il sistema assegna da sé alle connessioni in uscita. Ogni file di prova si riserva
 * cento porte, tenendo occupata la prima finché vive, e le usa in fila: due file insieme non pescano mai la stessa.
 */
async function freePort() {
  while (!base) {
    const candidate = FIRST + Math.floor(Math.random() * BLOCKS) * BLOCK, guard = await hold(candidate);
    if (!guard) continue;
    if (base) { guard.close(); break; }
    guard.unref();
    base = candidate;
  }
  for (;;) {
    const port = base + 1 + (next++ % (BLOCK - 1)), probe = await hold(port);
    if (!probe) continue;
    await new Promise((resolve) => probe.close(resolve));
    return port;
  }
}

module.exports = { freePort };
