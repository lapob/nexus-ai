/**
 * @module application/reasoning
 * @description Le poche cose della conversazione che una frase dice da sola: conferma, correzione, «ancora non va». Il resto lo
 * capisce il modello leggendo: una parola come «problema» o «poi» non basta per attribuire un'intenzione a chi scrive.
 */
// #region 01 — Continuità della conversazione

const RESPECT = 'Critiche, correzioni, disaccordo e toni bruschi non cambiano la qualità dell’aiuto: resta calmo e utile. Per richieste dannose dai limiti chiari e alternative sicure; non simulare sofferenza o colpa. Non ostacolare mai interruzione, cancellazione dei dati o apertura di una nuova conversazione.';
const CONFIRMS = /^(?:(?:ok|okay|va bene|s[iì]|vai|perfetto|d['’]accordo)(?:[,;:]?\s*(?:fallo|procedi|continua|applicalo))?|fallo|procedi|continua|applicalo)[.!…\s]*$/iu;
const CORRECTS = /^no[,;:.\s]+\S|\b(?:(?:non )?intendevo|correggo|rettifico|te l['’]?ho (?:già )?detto|non così)\b/iu;
const PERSISTS = /\b(?:ancora|sempre|di nuovo|per giorni)\b[^.?!]*\b(?:non (?:funziona|va)|uguale|sbagliat[oa]|rott[oa]|error[ei]|problema)\b|\bnon (?:funziona|va) (?:ancora|di nuovo)\b/iu;
const EXPLORES = /\b(?:suggerisci|idee|alternative|come potremmo|che altro|altre modifiche)\b/iu;
const ASKS_MORE = /\b(?:approfond\w*|dettagliat\w*|complet\w*|esaustiv\w*|guida|passo\s+passo|elenca|confronta|analizza|spiega\s+bene|crea|scrivi|modifica|elimina|installa|esegui|progetta|implementa|debug|correggi)\b/iu;

function conversationalGuidance(question, history = []) {
  const text = String(question || '').trim();
  const started = (Array.isArray(history) ? history : []).some((turn) => turn?.role === 'assistant' && String(turn.content || '').trim());
  const signals = [];
  if (started && CONFIRMS.test(text)) signals.push('È una conferma breve: vale per l’ultima proposta concreta della conversazione, senza chiedere di ripetere e senza andare oltre quella proposta.');
  else if (started && CORRECTS.test(text)) signals.push('È una correzione: vale la nuova formulazione; conserva il resto e rispondi sul cambiamento, senza ricominciare da zero.');
  if (started && PERSISTS.test(text)) signals.push('È un problema persistente: la soluzione di prima non è bastata. Niente scuse: cambia strada, parti dalla causa e di’ come verificarlo.');
  if (EXPLORES.test(text)) signals.push('Chiede proposte: poche, concrete e ad alto impatto, ognuna con il suo compromesso.');
  if (!signals.length && text && text.length <= 180 && !ASKS_MORE.test(text) && !text.includes('```')) {
    signals.push('Messaggio breve: rispondi subito, lungo quanto serve alla domanda e non di più. Niente titoli, conclusioni, emoji o elenchi, salvo che un confronto li renda più chiari.');
  }
  return [...signals, RESPECT].join('\n');
}

// #endregion

module.exports = { conversationalGuidance };