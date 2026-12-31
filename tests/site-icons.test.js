const test = require('node:test');
const assert = require('node:assert/strict');
const { declaredIcons, iconMime, siteIcons } = require('../src/research/site-icons');

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]);

test('il logo dichiarato dalla pagina viene prima, il più adatto a uno schermo nitido', () => {
  const html = '<head><link rel="stylesheet" href="/a.css"><link rel="icon" sizes="16x16" href="/16.png"><link rel="icon" sizes="64x64" href="/64.png?a=1&amp;b=2"><link href="//cdn.example.org/180.png" rel=apple-touch-icon></head>';
  assert.deepEqual(declaredIcons(html, 'https://example.org/'), ['https://example.org/64.png?a=1&b=2', 'https://example.org/16.png']);
  assert.deepEqual(declaredIcons('<link rel="icon" href="http://[">'.repeat(3), 'https://example.org/'), []);
});

test('conta che cosa contiene il file, non che cosa dice il sito', () => {
  assert.equal(iconMime(PNG), 'image/png');
  assert.equal(iconMime(Buffer.from('<?xml version="1.0"?><svg xmlns="x"/>')), 'image/svg+xml');
  assert.equal(iconMime(Buffer.from('<html><script>1</script></html>')), '');
});

test('un logo per sito, senza cercare quelli non ammessi e senza fermarsi per chi non risponde', async () => {
  const asked = [], icons = [];
  const read = async (url, { binary }) => {
    asked.push(url);
    if (url.includes('repubblica')) throw new Error('chiuso');
    return binary ? PNG : '<link rel="icon" href="/logo.png">';
  };
  const sources = ['https://it.wikipedia.org/wiki/A', 'https://it.wikipedia.org/wiki/B', 'https://www.repubblica.it/x', 'https://sconosciuto.example.com/', 'http://127.0.0.1/'].map((url) => ({ url }));
  await siteIcons(sources, { read, onIcon: (host, icon) => icons.push([host, icon.slice(0, 22)]) });
  assert.deepEqual(icons, [['it.wikipedia.org', 'data:image/png;base64,']]);
  assert.equal(asked.some((url) => /sconosciuto|127\.0/.test(url)), false);
  const before = asked.length;
  await siteIcons(sources.slice(0, 2), { read, onIcon: () => {} });
  assert.equal(asked.length, before, 'la seconda volta il logo è già in memoria');
});