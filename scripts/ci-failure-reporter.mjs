/**
 * @module scripts/ci-failure-reporter
 * @description Su GitHub Actions trasforma ogni test fallito in un'annotazione: nome, file e motivo si leggono senza aprire il registro.
 */
const escape = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export default async function* annotateFailures(events) {
  for await (const { type, data } of events) {
    // Il contenitore fallisce insieme al suo test: basta il test vero.
    if (type !== 'test:fail' || data.details?.error?.failureType === 'subtestsFailed') continue;
    const cause = data.details?.error?.cause ?? data.details?.error;
    const file = data.file ? String(data.file).replace(/\\/g, '/').replace(/^.*\/(?=tests\/)/, '') : 'tests';
    yield `::error file=${file},line=${data.line ?? 1}::${escape(`${data.name}: ${cause?.message ?? 'fallito'}${cause?.cause?.code ? ` (${cause.cause.code})` : ''}`.slice(0, 900))}\n`;
  }
}