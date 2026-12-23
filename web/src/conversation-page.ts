/**
 * @module web/conversation-page
 * @description Esporta una conversazione come pagina HTML autonoma nello stile NexusNXS: si apre
 * offline in qualsiasi browser e si condivide come un file. Nessun invio in rete, nessuno script:
 * il testo è sempre esportato come testo (escape completo), con una CSP che blocca tutto il resto.
 */

import { readableMath } from './math-text.ts';

type PageMessage = { role: string; content: string; error?: unknown; sources?: { title?: string; url?: string }[] };

// #region 01 — Testo sicuro

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);

/** Grassetto, corsivo, codice e link in linea. Il codice si mette da parte prima: dentro non si interpreta nulla. */
function inline(text: string) {
  return text.split(/(`[^`]+`|\$\$[^$]+\$\$|\$[^$\s](?:[^$]*[^$\s])?\$(?!\d)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g).map((part) => {
    if (/^(?:\$|\\[([])/.test(part) && part.length > 2) return escapeHtml(readableMath(part.replace(/^(?:\$\$?|\\[([])|(?:\$\$?|\\[)\]])$/g, '').trim()));
    if (/^`[^`]+`$/.test(part)) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
    return escapeHtml(part)
      .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, (_, label: string, url: string) => (label === url ? url : `${label} (${url})`))
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
  }).join('');
}

const FENCE = /^\s*```/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.+)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));

/** Elenco con i suoi sottoelenchi: comanda il rientro. */
function renderList(lines: string[]): string {
  const base = Math.min(...lines.map((line) => line.match(ITEM)?.[1].length ?? Infinity));
  const items: { text: string; nested: string[] }[] = [];
  let ordered = false, start = 1;
  for (const line of lines) {
    const item = line.match(ITEM);
    if (item && item[1].length < base + 2) {
      if (!items.length) { ordered = /\d/.test(item[2]); start = Number.parseInt(item[2], 10) || 1; }
      items.push({ text: item[3], nested: [] });
    } else if (items.length) items[items.length - 1].nested.push(line);
  }
  const body = items.map(({ text, nested }) => {
    const rest = nested.filter((line) => line.trim());
    const box = text.match(/^\[([ xX])\]\s+(.*)$/);
    const label = box ? `${box[1] === ' ' ? '☐' : '☑'} ${inline(box[2])}` : inline(text);
    const first = rest.findIndex((line) => ITEM.test(line));
    const more = rest.slice(0, first < 0 ? undefined : first).map((line) => `<br>${inline(line.trim())}`).join('');
    return `<li${box ? ' class="task"' : ''}>${label}${more}${first < 0 ? '' : renderList(rest.slice(first))}</li>`;
  }).join('');
  return ordered ? `<ol${start > 1 ? ` start="${start}"` : ''}>${body}</ol>` : `<ul>${body}</ul>`;
}

/** Markdown delle risposte: codice, titoli, tabelle, elenchi annidati, citazioni. Mai HTML grezzo. */
function renderText(source: string) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let at = 0;
  const table = (index: number) => lines[index].includes('|') && index + 1 < lines.length && TABLE_RULE.test(lines[index + 1]);
  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) { at++; continue; }
    if (FENCE.test(line)) {
      // Una risposta interrotta può lasciare il blocco aperto: vale fino in fondo.
      let end = at + 1;
      while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end++;
      out.push(`<pre><code>${escapeHtml(lines.slice(at + 1, end).join('\n'))}</code></pre>`);
      at = end + 1;
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) { const level = Math.min(6, heading[1].length + 2); out.push(`<h${level}>${inline(heading[2])}</h${level}>`); at++; continue; }
    if (RULE.test(line)) { out.push('<hr>'); at++; continue; }
    if (table(at)) {
      const align = cells(lines[at + 1]).map((cell) => (/^:-+:$/.test(cell) ? 'center' : /-:$/.test(cell) ? 'right' : ''));
      const row = (values: string[], tag: string) => `<tr>${align.map((side, index) => `<${tag}${side ? ` class="${side}"` : ''}>${inline(values[index] ?? '')}</${tag}>`).join('')}</tr>`;
      const head = row(cells(line), 'th');
      const rows: string[] = [];
      for (at += 2; at < lines.length && lines[at].includes('|') && lines[at].trim(); at++) rows.push(row(cells(lines[at]), 'td'));
      out.push(`<table><thead>${head}</thead><tbody>${rows.join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      for (; at < lines.length && /^\s*>/.test(lines[at]); at++) quote.push(lines[at].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${renderText(quote.join('\n'))}</blockquote>`);
      continue;
    }
    if (ITEM.test(line)) {
      const list: string[] = [];
      for (; at < lines.length; at++) {
        const next = lines[at];
        // Una riga vuota tra due voci non spezza l'elenco.
        if (!next.trim() ? !(at + 1 < lines.length && (ITEM.test(lines[at + 1]) || /^\s{2,}\S/.test(lines[at + 1]))) : !ITEM.test(next) && !/^\s{2,}\S/.test(next)) break;
        list.push(next);
      }
      out.push(renderList(list));
      continue;
    }
    const paragraph: string[] = [];
    for (; at < lines.length && lines[at].trim() && !(paragraph.length && (FENCE.test(lines[at]) || HEADING.test(lines[at]) || RULE.test(lines[at]) || ITEM.test(lines[at]) || /^\s*>/.test(lines[at]) || table(at))); at++) paragraph.push(inline(lines[at].trim()));
    out.push(`<p>${paragraph.join('<br>')}</p>`);
  }
  return out.join('');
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
table{border-collapse:collapse;width:100%;margin:.8em 0;font-size:14px}th,td{padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--edge)}th{color:var(--cyan);font-weight:600}.right{text-align:right}.center{text-align:center}
blockquote{margin:.8em 0;padding:.1em 0 .1em 16px;border-left:2px solid var(--cyan);color:var(--mist)}hr{border:0;border-top:1px solid var(--edge);margin:1.4em 0}
.task{list-style:none;margin-left:-1.35em}
.cited{margin-top:12px;font-size:13px;color:var(--mist);overflow-wrap:anywhere}
footer{color:var(--mist);font-size:12px;text-align:center;margin-top:40px}
@media (max-width:560px){main{padding:32px 14px 56px}article.user{margin-left:0}}
@media print{body{background:#fff;color:#111}article{background:none;border-color:#ccc}.who{color:#055}}
`;

/** Turni della conversazione, uguali nella pagina e nel PDF; i messaggi vuoti o in errore restano fuori. */
function conversationTurns(messages: PageMessage[]) {
  return messages.filter((message) => message.content && !message.error).map((message) => {
    const user = message.role === 'user';
    const sources = (message.sources ?? []).filter((source) => source.url);
    const list = sources.length ? `<div class="cited">Fonti<ol>${sources.map((source) => `<li>${escapeHtml(source.title || source.url || '')}${source.title ? `<br>${escapeHtml(source.url ?? '')}` : ''}</li>`).join('')}</ol></div>` : '';
    return `<article class="${user ? 'user' : 'assistant'}"><div class="who">${user ? 'Tu' : 'NexusNXS'}</div>${renderText(message.content)}${list}</article>`;
  }).join('\n');
}

/** Pagina completa e autonoma; nessuna risorsa esterna, nessuno script. */
export function conversationPage(conversation: { title: string; messages: PageMessage[] }, exportedAt = new Date()) {
  const title = escapeHtml(conversation.title || 'Conversazione');
  const when = escapeHtml(exportedAt.toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' }));
  const turns = conversationTurns(conversation.messages);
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

const fileName = (title: string) => title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'conversazione';

/** Scarica la pagina: resta sul dispositivo, da condividere come file quando vuoi. */
export function exportConversationPage(conversation: { title: string; messages: PageMessage[] }) {
  const url = URL.createObjectURL(new Blob([conversationPage(conversation)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName(conversation.title)}.html`;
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
  link.download = `${fileName(conversation.title)}.md`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

// #region 03 — PDF

/** Contenuto del foglio: intestazione e turni. Lo stile da stampa sta in print.css, valido solo sulla carta. */
export function conversationSheet(conversation: { title: string; messages: PageMessage[] }, exportedAt = new Date()) {
  const when = escapeHtml(exportedAt.toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' }));
  return `<header><i class="sheet-core"></i><div><h1>${escapeHtml(conversation.title || 'Conversazione')}</h1><p>Conversazione con NexusNXS, ${when}</p></div></header>${conversationTurns(conversation.messages)}`;
}

export type PdfOutcome = 'saved' | 'cancelled' | 'dialog' | 'unavailable';

/**
 * Impagina la conversazione in un foglio visibile solo in stampa. L'app per PC salva il file PDF da sé;
 * nel browser si apre la finestra di stampa, dove si sceglie «Salva come PDF». Il testo non lascia il dispositivo.
 */
export async function exportConversationPdf(conversation: { title: string; messages: PageMessage[] }, save?: (name: string) => Promise<{ status: string }>): Promise<PdfOutcome> {
  if (!save && typeof window.print !== 'function') return 'unavailable';
  document.querySelector('.print-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.className = 'print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  sheet.append(...new DOMParser().parseFromString(conversationSheet(conversation), 'text/html').body.childNodes);
  document.body.append(sheet);
  const root = document.documentElement, title = document.title;
  root.dataset.printing = 'true';
  const done = () => { sheet.remove(); delete root.dataset.printing; document.title = title; };
  if (save) {
    try { return (await save(fileName(conversation.title))).status === 'saved' ? 'saved' : 'cancelled'; } finally { done(); }
  }
  // Il titolo della pagina diventa il nome proposto per il file.
  document.title = fileName(conversation.title);
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  return 'dialog';
}

// #endregion
