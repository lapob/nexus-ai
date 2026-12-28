const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TalkArchive } = require('../src/infrastructure/storage/talk-archive');
const { asksAboutTalk, namedTime } = require('../src/application/talk-when');
const { createAssistantDays } = require('../src/remote/assistant-days');

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 28, 15).getTime();

function opened(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-talk-')), archive = new TalkArchive({ filePath: path.join(root, 'talk.sqlite3') });
  t.after(() => { archive.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return archive;
}

function shelf() {
  const records = new Map();
  return { records, list: () => [...records.values()], get: (id) => records.get(id) || null, save: (record) => { records.set(record.id, record); return record; }, remove: (id) => records.delete(id) };
}

test('i giorni nominati diventano intervalli veri, mai nel futuro', () => {
  const day = (month, date) => new Date(2026, month, date).getTime();
  assert.deepEqual(namedTime('Che cosa ci siamo detti ieri?', NOW), { from: day(11, 27), to: day(11, 28) });
  assert.deepEqual(namedTime('di cosa parlavamo l’altro ieri', NOW), { from: day(11, 26), to: day(11, 27) });
  assert.deepEqual(namedTime('martedì', NOW), { from: day(11, 22), to: day(11, 23) });
  assert.deepEqual(namedTime('lunedì', NOW), { from: day(11, 21), to: day(11, 22) }, 'oggi è lunedì: si intende quello scorso');
  assert.deepEqual(namedTime('tre giorni fa', NOW), { from: day(11, 25), to: day(11, 26) });
  assert.deepEqual(namedTime('il 3 marzo', NOW), { from: day(2, 3), to: day(2, 4) });
  assert.deepEqual(namedTime('ad agosto', NOW), { from: day(7, 1), to: day(8, 1) });
  assert.equal(namedTime('oggi', NOW).to, NOW);
  assert.equal(namedTime('Raccontami una storia', NOW), null);
  assert.equal(asksAboutTalk('Ti ricordi cosa ti avevo detto?'), true);
  assert.equal(asksAboutTalk('Che tempo fa domani?'), false);
});

test('l’archivio ritrova per parole, per significato e per data', (t) => {
  const archive = opened(t), axis = (index) => Array.from({ length: 256 }, (_, at) => (at === index ? 1 : 0));
  const trip = archive.add('Il prossimo viaggio lo faccio in Islanda ad agosto', 'Bella scelta.', NOW - 200 * DAY);
  const boiler = archive.add('La caldaia fa un rumore strano', 'Va cambiata la pompa.', NOW - 90 * DAY);
  for (let index = 0; index < 60; index += 1) archive.add(`Come si pota un ulivo numero ${index}?`, 'Con calma.', NOW - 30 * DAY + index);
  assert.deepEqual(archive.recall('Parliamo della caldaia').map((row) => row.id), [boiler]);
  assert.deepEqual(archive.recall('viaggi in islanda').map((row) => row.id), [trip]);
  assert.deepEqual(archive.recall('Raccontami una barzelletta'), []);
  archive.setVector(trip, axis(1), 'm'); archive.setVector(boiler, axis(2), 'm');
  assert.deepEqual(archive.recall('Dove andavo in vacanza?', { vector: axis(1), model: 'm' }).map((row) => row.id), [trip]);
  assert.deepEqual(archive.recall('Dove andavo in vacanza?', { vector: axis(9), model: 'm' }), [], 'un significato lontano non conta');
  assert.deepEqual(archive.recall('caldaia', { before: boiler }), [], 'ciò che il modello ha già davanti non si ripete');
  assert.deepEqual(archive.recall('caldaia', { from: NOW - 100 * DAY, to: NOW }).map((row) => row.id), [boiler]);
  assert.equal(archive.period(0, NOW, { limit: 5 }).length, 5);
  assert.equal(archive.missing('m', 100).length, 60);
  assert.equal(archive.missing('altro', 100).length, 62, 'con un modello nuovo si rifanno tutti');
});

test('dimenticare è preciso: tutte le parole, e mai mesi di discorsi per un malinteso', (t) => {
  const archive = opened(t);
  archive.add('Il gatto Romeo ha mangiato', 'Bene.'); archive.add('Il gatto dorme', 'Sogna.');
  assert.deepEqual(archive.forget('gatto Romeo'), { removed: 1, many: 0 });
  assert.deepEqual(archive.recall('Romeo'), []);
  assert.equal(archive.count(), 1);
  for (let index = 0; index < 50; index += 1) archive.add(`Lavoro del giorno ${index}`, 'Va bene.');
  assert.deepEqual(archive.forget('lavoro'), { removed: 0, many: 50 });
  assert.deepEqual(archive.forget('" OR * NEAR('), { removed: 0, many: 0 }, 'le parole non diventano comandi');
  assert.equal(archive.count(), 51);
});

test('il discorso non finisce: finestra stabile, ricordi lontani, giornate già salvate comprese', async (t) => {
  const archive = opened(t), store = shelf();
  let at = NOW - 40 * DAY;
  store.save({ id: 'nexus-2026-11-18', createdAt: at, turns: [{ role: 'user', content: 'Mia sorella si sposa a Polignano', createdAt: at }, { role: 'assistant', content: 'Auguri.', createdAt: at }] });
  const seen = [], days = createAssistantDays({ store, archive, now: () => at, embed: { model: () => 'm', texts: async (texts) => { seen.push(texts.length); return { model: 'm', vectors: texts.map(() => Array(256).fill(1)) }; } } });
  assert.equal(archive.count(), 1, 'le giornate di prima entrano una volta sola');
  let resets = 0, first = '';
  for (let index = 0; index < 400; index += 1) {
    at += 3_600_000;
    days.said(`Domanda ${index} ${'parola '.repeat(30)}`, `Risposta ${index} ${'frase '.repeat(30)}`);
    const head = days.recent()[0].content;
    if (head !== first) { first = head; resets += 1; }
  }
  const size = days.recent().reduce((sum, turn) => sum + turn.content.length, 0);
  assert.ok(size > 15_000 && size <= 36_500, `finestra ${size}`);
  assert.ok(resets < 12, `l’inizio del discorso cambia di rado: ${resets}`);
  assert.equal(archive.count(), 401);
  assert.match(days.recall('Dove si sposa mia sorella?'), /Polignano/);
  assert.match(days.recall('Di cosa parlavamo ieri?'), /rispondi da qui/);
  assert.match(days.told()[0].content, /^\[[^\]]+\]\nDomanda/);
  assert.match(days.recall('Di cosa abbiamo parlato il 3 gennaio?'), /non c’è nulla/);
  await days.index();
  assert.equal(archive.missing('m').length, 0);
  assert.ok(seen.every((count) => count <= 16));
  at += 1_000;
  days.afresh();
  assert.deepEqual(days.recent(), []);
  assert.match(days.recall('Dove si sposa mia sorella?'), /Polignano/, 'da capo non vuol dire dimenticare');
  assert.equal(days.forget('Polignano').removed, 1);
  assert.equal(days.recall('Dove si sposa mia sorella?'), '');
});

test('cancellare la conversazione di un giorno svuota anche l’archivio di quel giorno', (t) => {
  const archive = opened(t), store = shelf();
  let at = NOW - DAY;
  const days = createAssistantDays({ store, archive, now: () => at });
  days.said('Ieri ho corso', 'Bravo.');
  at = NOW;
  days.said('Oggi riposo', 'Giusto.');
  assert.equal(days.removed('nexus-2026-12-27'), 1);
  assert.equal(days.removed('altra'), 0);
  assert.deepEqual(days.recent().map((turn) => turn.content), ['Oggi riposo', 'Giusto.']);
});