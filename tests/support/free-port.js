const net = require('node:net');

/**
 * Una porta libera fuori da quelle che il sistema assegna da sé alle connessioni in uscita: con molte prove insieme
 * una porta appena liberata può essere già di un altro.
 */
async function freePort() {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 10_000);
    const free = await new Promise((resolve) => {
      const probe = net.createServer().once('error', () => resolve(false));
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
}

module.exports = { freePort };