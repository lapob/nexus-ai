/**
 * @module web/conversation-page
 * @description Esporta una conversazione come pagina HTML autonoma nello stile NexusNXS: si apre
 * offline in qualsiasi browser e si condivide come un file. Nessun invio in rete, nessuno script:
 * il testo è sempre esportato come testo (escape completo), con una CSP che blocca tutto il resto.
 */

type PageMessage = { role: string; content: string; error?: unknown };

// #region 01 — Testo sicuro

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);

/** Markdown essenziale: blocchi di codice, titoli, elenchi, grassetto e codice in linea. Mai HTML grezzo. */
function renderText(source: string) {
  const blocks = source.replace(/\r\n/g, '\n').split(/(```[^\n]*\n[\s\S]*?```)/g);
  return blocks.map((block) => {
    const fence = block.match(/^```([^\n]*)\n([\s\S]*?)```$/);
    if (fence) return `<pre><code>${escapeHtml(fence[2].replace(/\n$/, ''))}</code></pre>`;
    return block.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean).map((paragraph) => {
      const inline = (text: string) => escapeHtml(text)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      const heading = paragraph.match(/^(#{1,3})\s+(.+)$/);
      if (heading) return `<h${heading[1].length + 2}>${inline(heading[2])}</h${heading[1].length + 2}>`;
      const lines = paragraph.split('\n');
      if (lines.every((line) => /^\s*(?:[-*]|\d+\.)\s+/.test(line))) {
        const ordered = /^\s*\d+\./.test(lines[0]);
        const items = lines.map((line) => `<li>${inline(line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ''))}</li>`).join('');
        return ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
      }
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    }).join('');
  }).join('');
}

// #endregion

// #region 02 — Pagina ed esportazione

const STYLE = `
:root{color-scheme:dark;--ink:#05090b;--ice:#e6f4f4;--mist:#8fa9aa;--cyan:#6ddedb;--edge:rgba(109,222,219,.16)}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(120% 80% at 50% -10%,#0d2426 0%,#061012 45%,var(--ink) 100%) fixed;color:var(--ice);
font:16px/1.65 "Geist","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:760px;margin:0 auto;padding:56px 22px 80px}
header{display:flex;align-items:center;gap:14px;margin-bottom:36px}
.core{width:34px;height:34px;border-radius:50%;flex:none;background:radial-gradient(circle,#c9fffd 0 18%,var(--cyan) 30%,rgba(109,222,219,.15) 62%,transparent 70%);box-shadow:0 0 28px rgba(109,222,219,.45)}
h1{font-size:24px;line-height:1.25;margin:0;font-weight:600;letter-spacing:-.01em}
.meta{color:var(--mist);font-size:13px;margin-top:2px}
article{margin:0 0 18px;padding:16px 20px;border:1px solid var(--edge);border-radius:20px;background:linear-gradient(180deg,rgba(18,40,42,.72),rgba(8,20,22,.72))}
article.user{background:linear-gradient(180deg,rgba(14,52,54,.6),rgba(7,30,32,.6));margin-left:12%}
.who{font-size:12px;color:var(--cyan);letter-spacing:.04em;margin-bottom:6px}
p,ul,ol{margin:.45em 0}h3,h4,h5{margin:.9em 0 .3em;font-weight:600}
code{font-family:"Geist Mono",ui-monospace,Consolas,monospace;font-size:.9em;background:rgba(109,222,219,.08);padding:.1em .35em;border-radius:6px}
pre{background:#030708;border:1px solid var(--edge);border-radius:14px;padding:14px 16px;overflow:auto}
pre code{background:none;padding:0}
footer{color:var(--mist);font-size:12px;text-align:center;margin-top:40px}
@media (max-width:560px){main{padding:32px 14px 56px}article.user{margin-left:0}}
@media print{body{background:#fff;color:#111}article{background:none;border-color:#ccc}.who{color:#055}}
`;

/** Pagina completa e autonoma; nessuna risorsa esterna, nessuno script. */
export function conversationPage(conversation: { title: string; messages: PageMessage[] }, exportedAt = new Date()) {
  const title = escapeHtml(conversation.title || 'Conversazione');
  const when = escapeHtml(exportedAt.toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' }));
  const turns = conversation.messages.filter((message) => message.content && !message.error).map((message) => {
    const user = message.role === 'user';
    return `<article class="${user ? 'user' : 'assistant'}"><div class="who">${user ? 'Tu' : 'NexusNXS'}</div>${renderText(message.content)}</article>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="referrer" content="no-referrer">
<title>${title} · NexusNXS</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header><div class="core" aria-hidden="true"></div><div><h1>${title}</h1><div class="meta">Conversazione con NexusNXS · esportata il ${when}</div></div></header>
${turns}
<footer>Pagina creata da NexusNXS sul tuo dispositivo. Nessun dato è stato inviato in rete.</footer>
</main>
</body>
</html>
`;
}

/** Scarica la pagina: resta sul dispositivo, da condividere come file quando vuoi. */
export function exportConversationPage(conversation: { title: string; messages: PageMessage[] }) {
  const url = URL.createObjectURL(new Blob([conversationPage(conversation)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${conversation.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'conversazione'}.html`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

// #endregion

/** Scarica la conversazione come Markdown: resta sul dispositivo, nessun invio in rete. */
export function exportConversationMarkdown(conversation: { title: string; messages: Array<{ role: string; content?: string; error?: unknown }> }) {
  const body = conversation.messages.filter((message) => message.content && !message.error)
    .map((message) => `## ${message.role === 'user' ? 'Tu' : 'NexusNXS'}\n\n${message.content}`).join('\n\n');
  const url = URL.createObjectURL(new Blob([`# ${conversation.title}\n\n${body}\n`], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${conversation.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'conversazione'}.md`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
