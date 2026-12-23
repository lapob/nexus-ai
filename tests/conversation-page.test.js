/**
 * @module tests/conversation-page
 * @description La pagina esportata è autonoma, senza script né risorse esterne, e non esegue mai il testo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/conversation-page.ts');

test('pagina esportata: testo sempre escapato, nessuno script, CSP che blocca tutto', async () => {
  const { conversationPage } = await load();
  const html = conversationPage({
    title: 'Prova <img src=x onerror=alert(1)>',
    messages: [
      { role: 'user', content: 'Ciao <script>alert(1)</script> e **grassetto**' },
      { role: 'assistant', content: '# Titolo\n\n- uno\n- due\n\n```js\nconst a = "<b>";\n```\n\nUsa `npm test`.' },
      { role: 'assistant', content: 'errore', error: true },
      { role: 'assistant', content: '' }
    ]
  }, new Date('2026-12-16T15:00:00Z'));
  // Nessun tag reale: gli attributi pericolosi restano testo dentro &lt;…&gt;.
  assert.doesNotMatch(html, /<script|<img/i);
  assert.match(html, /Prova &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /<strong>grassetto<\/strong>/);
  assert.match(html, /<h3>Titolo<\/h3>/);
  assert.match(html, /<ul><li>uno<\/li><li>due<\/li><\/ul>/);
  assert.match(html, /<pre><code>const a = &quot;&lt;b&gt;&quot;;<\/code><\/pre>/);
  assert.match(html, /<code>npm test<\/code>/);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"/);
  assert.doesNotMatch(html, /https?:\/\//, 'nessuna risorsa o link esterno');
  // Messaggi in errore o vuoti non finiscono nella pagina.
  assert.equal((html.match(/<article /g) || []).length, 2);
});

test('foglio del PDF: tabelle, elenchi annidati, codice interrotto e fonti, sempre come testo', async () => {
  const { conversationSheet } = await load();
  const sheet = conversationSheet({
    title: 'Viaggio <b>',
    messages: [{
      role: 'assistant',
      content: '| Giorno | Costo |\n|:-:|--:|\n| **1** | 15 \\| 20 |\n\n- uno\n  1. dentro\n- [x] fatto\n\n> nota *lieve*\n\nVale $x^2$, costa 20 $ o 30 $. [Guida](https://example.org/a)\n\n```js\nconst a = "<i>";',
      sources: [{ title: 'Fonte <script>', url: 'https://example.org' }, { title: 'senza indirizzo' }]
    }]
  }, new Date('2026-12-23T10:00:00Z'));
  assert.match(sheet, /<h1>Viaggio &lt;b&gt;<\/h1>/);
  assert.match(sheet, /<th class="center">Giorno<\/th><th class="right">Costo<\/th>/);
  assert.match(sheet, /<td class="center"><strong>1<\/strong><\/td><td class="right">15 \| 20<\/td>/);
  assert.match(sheet, /<ul><li>uno<ol><li>dentro<\/li><\/ol><\/li><li class="task">☑ fatto<\/li><\/ul>/);
  assert.match(sheet, /<blockquote><p>nota <em>lieve<\/em><\/p><\/blockquote>/);
  assert.match(sheet, /Vale x², costa 20 \$ o 30 \$\. Guida \(https:\/\/example\.org\/a\)/);
  assert.match(sheet, /<pre><code>const a = &quot;&lt;i&gt;&quot;;<\/code><\/pre>/);
  assert.match(sheet, /<div class="cited">Fonti<ol><li>Fonte &lt;script&gt;<br>https:\/\/example\.org<\/li><\/ol><\/div>/);
  assert.doesNotMatch(sheet, /<script|<a |style=/i);
});
