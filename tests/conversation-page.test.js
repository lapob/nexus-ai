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
