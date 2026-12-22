/**
 * @module tests/board
 * @description Lavagna infinita: archivio prudente, collegamenti senza doppioni, zoom fermo sotto il dito, testo per l'AI.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'board-model.ts')).href);
const note = (id, x = 0, y = 0, text = id) => ({ id, kind: 'note', x, y, text });

test('un archivio rotto o vecchio non blocca la lavagna', async () => {
  const { sanitizeBoard, BOARD_LIMITS } = await load();
  assert.deepEqual(sanitizeBoard(null).nodes, []);
  assert.deepEqual(sanitizeBoard({ nodes: 'x' }).nodes, []);
  const board = sanitizeBoard({
    nodes: [note('a'), note('a'), { id: 'b', kind: 'video' }, { id: 'c', kind: 'chat' }, { id: 'd', kind: 'note', x: 'NaN', y: 1e9, text: 'y'.repeat(9_000) }],
    links: [{ from: 'a', to: 'd' }, { from: 'd', to: 'a' }, { from: 'a', to: 'a' }, { from: 'a', to: 'mancante' }, null], view: { x: 5, y: 6, zoom: 99 }
  });
  assert.deepEqual(board.nodes.map((node) => node.id), ['a', 'd']);
  assert.deepEqual([board.nodes[1].x, board.nodes[1].y, board.nodes[1].text.length], [0, 100_000, BOARD_LIMITS.note]);
  assert.deepEqual(board.links, [{ from: 'a', to: 'd' }]);
  assert.equal(board.view.zoom, 2);
});

test('lo zoom tiene fermo il punto sotto il dito e l’inquadratura contiene tutto', async () => {
  const { fitView, zoomAt, NODE_SIZE } = await load();
  const view = { x: 40, y: -20, zoom: 0.8 };
  const next = zoomAt(view, 1.5, 300, 200);
  assert.ok(Math.abs((300 - view.x) / view.zoom - (300 - next.x) / next.zoom) < 1e-9);
  assert.equal(zoomAt(view, 0.001, 0, 0).zoom, 0.25);
  const nodes = [note('a', -900, -400), note('b', 1_500, 900)];
  const fit = fitView(nodes, 1_000, 700);
  for (const node of nodes) {
    assert.ok(node.x * fit.zoom + fit.x >= 0 && (node.x + NODE_SIZE.note.w) * fit.zoom + fit.x <= 1_000);
    assert.ok(node.y * fit.zoom + fit.y >= 0 && (node.y + NODE_SIZE.note.h) * fit.zoom + fit.y <= 700);
  }
});

test('i nodi nuovi non coprono gli altri e togliere un nodo toglie i suoi collegamenti', async () => {
  const { connect, freeSpot, removeNode, NODE_SIZE } = await load();
  const nodes = [];
  for (let index = 0; index < 12; index += 1) nodes.push(note(`n${index}`, ...Object.values(freeSpot(nodes, 'note', 0, 0))));
  for (const a of nodes) for (const b of nodes) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= NODE_SIZE.note.w || Math.abs(a.y - b.y) >= NODE_SIZE.note.h, `${a.id} copre ${b.id}`);
  const links = connect(connect([], 'n0', 'n1'), 'n1', 'n2');
  const after = removeNode({ nodes, links, view: { x: 0, y: 0, zoom: 1 } }, 'n1');
  assert.equal(after.nodes.length, 11);
  assert.deepEqual(after.links, []);
});

test('all’AI arrivano solo i nodi collegati, entro il limite, con gli ultimi messaggi delle chat', async () => {
  const { boardDocument, linkedNodes, BOARD_LIMITS } = await load();
  const nodes = [note('a', 0, 0, 'Prima idea'), { id: 'b', kind: 'chat', x: 0, y: 0, ref: 'c1' }, note('c', 0, 0, 'Fuori')];
  const state = { nodes, links: [{ from: 'a', to: 'b' }], view: { x: 0, y: 0, zoom: 1 } };
  const chosen = linkedNodes(state, 'a');
  assert.deepEqual(chosen.map((node) => node.id), ['a', 'b']);
  assert.equal(linkedNodes(state, null).length, 3);
  const text = boardDocument(chosen, state.links, () => ({ title: 'Viaggio', messages: [{ role: 'user', content: 'x'.repeat(90_000) }, { role: 'assistant', content: 'Ultima risposta' }] }));
  assert.ok(text.length < BOARD_LIMITS.context + 1_000);
  assert.match(text, /Prima idea/); assert.match(text, /Ultima risposta/); assert.match(text, /1\. Nota ↔ 2\. Viaggio/);
  assert.doesNotMatch(text, /Fuori/);
  assert.match(boardDocument([nodes[1]], [], () => null), /non più presente/);
});