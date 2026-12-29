/**
 * @module application/spoken-sum
 * @description «Parto alle sette e un quarto e ci metto tre ore e cinquanta: a che ora arrivo?» Il modello imposta il conto, il
 * calcolo lo fa il programma: la risposta è esatta e arriva subito, senza un lungo ragionamento in silenzio.
 */

const SUM_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['passaggi', 'tipo', 'conto', 'frase'],
  properties: {
    // Prima i passaggi: la risposta segue l'ordine dei campi.
    passaggi: { type: 'string', maxLength: 220 },
    tipo: { type: 'string', enum: ['numero', 'ora', 'durata', 'nessuno'] },
    conto: { type: 'string', maxLength: 120 },
    frase: { type: 'string', maxLength: 120 }
  }
});

function sumMessages(question) {
  return [
    { role: 'system', content: [
      'Trasformi un problema detto a voce in un solo conto da calcolare; il risultato non lo calcoli tu.',
      'passaggi: in poche parole, che cosa si conosce e come ci si arriva (se serve un’incognita, risolvi l’equazione).',
      'tipo: numero; ora solo se la risposta è un orario dell’orologio, non una durata; durata se chiede quanto tempo passa fra due orari; nessuno se mancano dati o non è un problema da calcolare con i numeri detti.',
      'conto: una sola espressione con numeri, + - * / e parentesi, col punto per i decimali. Per gli orari scrivi HH:MM e le durate in minuti, per esempio 21:20+135; per una durata sottrai i due orari, per esempio 18:40-9:15.',
      'frase: la risposta come la diresti a voce, breve, con una sola X al posto di tutto il risultato (anche di un orario intero) e l’unità scritta per esteso, per esempio «Ti restano X euro.» oppure «Arrivi alle X.» oppure «Passano X.»',
      'Esempio: «Paolo ha 4 anni più di Sara e insieme ne hanno 30. Quanti anni ha Sara?» → passaggi «x + x + 4 = 30, quindi x = (30 - 4) / 2», tipo numero, conto «(30-4)/2», frase «Sara ha X anni.»'
    ].join('\n') },
    { role: 'user', content: String(question).slice(0, 600) }
  ];
}

/** Somme, prodotti e parentesi, e nient'altro: ciò che non torna vale NaN. */
function calculate(expression) {
  const tokens = String(expression).replace(/(\d{1,2}):(\d{2})/g, (_, hours, minutes) => String(Number(hours) * 60 + Number(minutes))).match(/\d+(?:\.\d+)?|[+\-*/()]|\S/g) || [];
  let at = 0;
  const atom = () => {
    const token = tokens[at++];
    if (token === '-') return -atom();
    if (token === '(') { const inside = sum(); return tokens[at++] === ')' ? inside : NaN; }
    return /^\d/.test(token || '') ? Number(token) : NaN;
  };
  const product = () => { let value = atom(); while (tokens[at] === '*' || tokens[at] === '/') value = tokens[at++] === '*' ? value * atom() : value / atom(); return value; };
  function sum() { let value = product(); while (tokens[at] === '+' || tokens[at] === '-') value = tokens[at++] === '+' ? value + product() : value - product(); return value; }
  const value = sum();
  return at === tokens.length ? value : NaN;
}

const clock = (value) => { const minutes = ((Math.round(value) % 1_440) + 1_440) % 1_440; return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; };

const span = (value) => { const hours = Math.floor(value / 60), minutes = Math.round(value % 60); return [hours ? `${hours} ${hours === 1 ? 'ora' : 'ore'}` : '', minutes || !hours ? `${minutes} ${minutes === 1 ? 'minuto' : 'minuti'}` : ''].filter(Boolean).join(' e '); };

/** La frase col risultato al suo posto; vuota se il conto non è sicuro, e allora si ragiona come sempre. */
function sumAnswer({ tipo, conto = '', frase: said = '' } = {}) {
  const times = (conto.match(/\d:\d\d/g) || []).length, lasts = times === 2 && /^[^-]*-[^-]*$/.test(conto);
  const frase = said.replace(/\bX(?::[X\d]+)+/g, 'X').replace(lasts ? /\bX(?: ore?)?(?: e X)?(?: minuti)?(?![\p{L}])/u : /$^/, 'X');
  if (tipo === 'nessuno' || (String(frase).match(/\bX\b/g) || []).length !== 1) return '';
  const value = calculate(conto);
  if (lasts) return Number.isFinite(value) ? frase.replace(/\bX\b/, span((value + 1_440) % 1_440)) : '';
  if (!Number.isFinite(value) || value < 0 || !/[+\-*/]/.test(conto)) return '';
  if (tipo === 'ora' && times) return frase.replace(/\bX\b/, clock(value));
  if (times) return '';
  const cents = Math.round(value * 100);
  if (/\bX euro\b/.test(frase) && cents % 100) return frase.replace(/\bX euro\b/, cents < 100 ? `${cents} centesimi` : `${Math.floor(cents / 100)} euro e ${String(cents % 100).padStart(2, '0')}`);
  return frase.replace(/\bX\b/, String(cents / 100).replace('.', ','));
}

module.exports = { SUM_SCHEMA, calculate, sumAnswer, sumMessages };