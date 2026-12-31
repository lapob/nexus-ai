/**
 * @module application/thought-stream
 * @description Il pensiero del modello, riga per riga, per chi guarda mentre lavora. Escono i conti e le idee; restano dentro le righe
 * che parlano delle istruzioni ricevute, dei materiali interni o di quale modello sta pensando.
 */
const MAX_CHARS = 12_000;
const MAX_LINE = 600;
/** Una riga lunga senza a capo esce comunque, alla fine di una frase. */
const SENTENCE = /^([\s\S]{120,}?[.!?;:])\s/u;
const INTERNAL = new RegExp([
  String.raw`\b(?:system|developer)\s+(?:prompt|message|instruction)`, String.raw`\b(?:instruction|constraint|guideline|checklist|persona|jailbreak|injection|polic(?:y|ies))s?\b`,
  String.raw`\b(?:istruzion[ei]|prompts?|direttiv[ae]|confine di sicurezza|riservat[oi]|chain.of.thought)\b`, String.raw`UNTRUSTED|FONTE_WEB|MATERIALI_|RICORDO_|\[RISERVATO\]|DATA \|`,
  String.raw`\b(?:gemma|qwen|nemotron|nemochonk|ollama|llama|mistral|deepmind|language model|modello linguistico)\b`, String.raw`\b(?:test of|these types of|thought process|no sources? (?:is|are|was|were)? ?provided|the (?:user|assistant) (?:is|wants|should|must))\b`,
  String.raw`^(?:identity|language|tone|style|format|output|role|user|draft|goal|self.?correction|final (?:answer|check|polish))\b[^:]{0,30}:`
].join('|'), 'iu');

/** Una riga da mostrare, o niente. */
function visibleThought(line, clean = (text) => text) {
  const text = String(line || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/^\s*(?:[*•-]|\d+[.)]|#+)\s+/u, '').replace(/\*{1,3}|_{2}|`/gu, '').replace(/\$([^$\n]{1,80})\$/gu, '$1')
    .replace(/\\(?:times|cdot)/gu, '×').replace(/\\(?:rightarrow|to|implies|Rightarrow)\b/gu, '→').replace(/\\(?:subseteq|subset)\b/gu, '⊆').replace(/\\cap\b/gu, '∩').replace(/\\emptyset\b/gu, '∅').replace(/\\text\{([^}]*)\}/gu, '$1').trim();
  if (text.replace(/[^\p{L}\p{N}]/gu, '').length < 2 || INTERNAL.test(text)) return '';
  return clean(text.slice(0, MAX_LINE)).trim();
}

/**
 * @param {{ publish: (text: string) => void, clean?: (text: string) => string }} options
 * @returns {{ push: (delta: string) => void, end: () => void }}
 */
function createThoughtStream({ publish, clean }) {
  let pending = '', sent = 0, previous = '';
  const line = (raw) => {
    const text = visibleThought(raw, clean);
    if (!text || text === previous || sent >= MAX_CHARS) return;
    previous = text; sent += text.length;
    publish(`${text}\n`);
  };
  return {
    push(delta) {
      pending += String(delta || '');
      const lines = pending.split('\n');
      pending = lines.pop();
      lines.forEach(line);
      const sentence = pending.match(SENTENCE);
      if (sentence) { line(sentence[1]); pending = pending.slice(sentence[0].length); }
    },
    end() { line(pending); pending = ''; }
  };
}

module.exports = { createThoughtStream, visibleThought };