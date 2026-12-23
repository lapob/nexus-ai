/**
 * @module tests/web-menu-placement
 * @description I menu della casella del messaggio si aprono dove c'è spazio e non superano mai il bordo della finestra.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/menu-placement.ts');

test('menu: nella home scende se ci sta, altrimenti sale dove ha più spazio', async () => {
  const { menuRoom } = await load();
  const bounds = { top: 50, bottom: 900 };
  assert.equal(menuRoom({ top: 300, bottom: 400 }, bounds, 300, true).side, 'down');
  assert.equal(menuRoom({ top: 600, bottom: 700 }, bounds, 300, true).side, 'up');
  // In conversazione la casella è in basso: di norma si sale.
  assert.equal(menuRoom({ top: 780, bottom: 880 }, bounds, 300, false).side, 'up');
});

test('menu: a ogni altezza della finestra resta dentro i bordi', async () => {
  const { menuRoom } = await load();
  for (let height = 480; height <= 1600; height += 20) {
    for (const prefersDown of [true, false]) {
      for (let top = 160; top + 100 < height; top += 20) {
        const anchor = { top, bottom: top + 100 };
        const room = menuRoom(anchor, { top: 40, bottom: height }, 420, prefersDown);
        const free = room.side === 'down' ? height - anchor.bottom - 20 : anchor.top - 40 - 20;
        assert.ok(room.maxHeight <= Math.max(112, free), `${height}/${top}: ${room.side} ${room.maxHeight} > ${free}`);
        const other = room.side === 'down' ? anchor.top - 60 : height - anchor.bottom - 20;
        assert.ok(free >= 420 || free >= other, 'sceglie il lato con più spazio');
      }
    }
  }
});
