import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, formatRatio, levelOf, readTimeline, recordProbe, slotOf, UPTIME_DAYS } from '../app/lib/uptime-history.ts';

/** Tiny in-memory stand-in for the D1 subset the module uses. */
function fakeDb() {
  const rows = new Map();
  const calls = [];
  return {
    rows, calls,
    prepare(sql) {
      return { bind(...values) {
        return {
          async run() {
            calls.push(sql);
            if (sql.startsWith('INSERT OR REPLACE')) rows.set(`${values[0]}#${values[1]}`, { day: values[0], slot: values[1], ok: values[2] });
            if (sql.startsWith('DELETE')) for (const [key, row] of rows) if (row.day < values[0]) rows.delete(key);
          },
          async all() {
            const days = new Map();
            for (const row of rows.values()) if (row.day >= values[0]) {
              const entry = days.get(row.day) ?? { day: row.day, ok: 0, total: 0 };
              entry.ok += row.ok; entry.total += 1; days.set(row.day, entry);
            }
            return { results: [...days.values()] };
          },
        };
      } };
    },
  };
}

test('slots are 5-minute buckets of the UTC day', () => {
  assert.equal(slotOf(new Date('2026-11-17T00:00:00Z')), 0);
  assert.equal(slotOf(new Date('2026-11-17T00:04:59Z')), 0);
  assert.equal(slotOf(new Date('2026-11-17T12:05:00Z')), 145);
  assert.equal(slotOf(new Date('2026-11-17T23:59:59Z')), 287);
});

test('levels never round an outage up to fully operational', () => {
  assert.equal(levelOf(0, 0), 'none');
  assert.equal(levelOf(288, 288), 'ok');
  assert.equal(levelOf(287, 288), 'ok');
  assert.equal(levelOf(280, 288), 'warn');
  assert.equal(levelOf(200, 288), 'down');
  assert.equal(formatRatio(0.99999), '99,99%');
  assert.equal(formatRatio(1), '100,00%');
});

test('timeline always has 90 days ending today, and ratio only counts measured slots', () => {
  const now = new Date('2026-11-17T10:00:00Z');
  const empty = buildTimeline([], now);
  assert.equal(empty.days.length, UPTIME_DAYS);
  assert.equal(empty.days.at(-1).day, '2026-11-17');
  assert.equal(empty.days[0].day, '2026-08-20');
  assert.equal(empty.ratio, null);
  assert.equal(empty.measuredDays, 0);
  const timeline = buildTimeline([{ day: '2026-11-16', ok: 288, total: 288 }, { day: '2026-11-17', ok: 100, total: 120 }, { day: '2025-01-01', ok: 1, total: 1 }], now);
  assert.equal(timeline.measuredDays, 2);
  assert.equal(timeline.ratio, 388 / 408);
  assert.equal(timeline.days.at(-1).level, 'down');
  assert.equal(timeline.days.at(-2).level, 'ok');
});

test('recording is idempotent per slot, expires old rows and reads back as a timeline', async () => {
  const db = fakeDb();
  await recordProbe(db, new Date('2026-08-01T08:00:00Z'), true);
  await recordProbe(db, new Date('2026-11-17T10:01:00Z'), false);
  await recordProbe(db, new Date('2026-11-17T10:03:00Z'), true); // same slot: last result wins
  await recordProbe(db, new Date('2026-11-17T10:06:00Z'), true);
  assert.ok(db.calls.some((sql) => sql.startsWith('CREATE TABLE IF NOT EXISTS uptime_probe')));
  const timeline = await readTimeline(db, new Date('2026-11-17T12:00:00Z'));
  assert.equal(timeline.days.at(-1).total, 2);
  assert.equal(timeline.days.at(-1).ok, 2);
  assert.equal(timeline.measuredDays, 1); // the August row is outside the 90-day window
  await recordProbe(db, new Date('2026-11-18T00:00:00Z'), true); // first slot of the day prunes > 95 days
  assert.ok(![...db.rows.values()].some((row) => row.day === '2026-08-01'));
});

test('a missing table or database error yields null, not a broken status page', async () => {
  const broken = { prepare() { return { bind() { return { run: async () => { throw new Error('no such table'); }, all: async () => { throw new Error('no such table'); } }; } }; } };
  assert.equal(await readTimeline(broken, new Date()), null);
});
