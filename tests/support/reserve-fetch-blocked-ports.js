/**
 * @module tests/support/reserve-fetch-blocked-ports
 * @description Impedisce che un server di test riceva una porta che fetch rifiuta.
 *
 * Lo standard Fetch blocca alcune porte anche su localhost ("bad port"). Se
 * l'intervallo dinamico di Windows parte da 1024 invece che da 49152, listen(0)
 * può assegnarne una e il test fallisce a caso. Caricato con --require prima di
 * ogni file di test, questo modulo le occupa sul loopback: il sistema operativo
 * non può più assegnarle. Una porta già occupata da altri è comunque esclusa.
 */
const net = require('node:net');

// Porte bloccate da fetch sopra 1023: le uniche raggiungibili da listen(0).
const FETCH_BLOCKED_EPHEMERAL_PORTS = Object.freeze([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000,
  6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080
]);

for (const port of FETCH_BLOCKED_EPHEMERAL_PORTS) {
  for (const host of ['127.0.0.1', '::1']) {
    const holder = net.createServer();
    holder.on('error', () => { /* Già occupata o IPv6 assente: resta comunque non assegnabile. */ });
    // Con un indirizzo IP letterale il bind è sincrono: la porta è presa prima del primo test.
    holder.listen({ port, host, exclusive: true });
    holder.unref();
  }
}
