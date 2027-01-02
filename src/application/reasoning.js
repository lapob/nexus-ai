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
/** Chi ascolta è un bambino: l'età è scritta nella domanda. */
const FOR_CHILD = /\b(?:figli[oa]|bambin[oaie]|nipot[ei]|alunn[oaie])\b[^.?!]{0,40}\b(\d{1,2})\s+anni\b/iu;
/** «Senza scuse», «niente horror»: ciò che non deve esserci. */
const EXCLUDES = /(?<![\p{L}])(?:senza|niente|nessun[oa]?)\s+(?!(?:di|che|problem\p{L}*|dubbio|altro|fretta|pensieri)(?![\p{L}]))(\p{L}{3,}(?:\s+(?:di|e|né|o)\s+\p{L}{3,})?)/iu;
/** Un messaggio da mandare a qualcuno: serve il testo pronto, non una scelta di testi. */
const TO_SEND = /\b(?:(?:devo|vorrei|voglio|dovrei)\s+(?:dire|scrivere|rispondere|comunicare|avvisare)\b|(?:scrivi|scrivimi|prepara|preparami|riscrivi)\b[^.?!]{0,40}\b(?:messaggio|mail|email|sms|biglietto|risposta))/iu;
const SEVERAL = /\b(?:version[ei]|alternativ[ae]|opzion[ei]|varianti|esempi|idee)\b/iu;
const TITLES = /\b(?:film|serie|libr[oi]|romanz[oi]|canzon[ei])\b/iu;
const SUGGESTS = /\b(?:consigli\p{L}*|suggeris\p{L}*|cosa (?:guardo|guardiamo|leggo))(?![\p{L}])/iu;
const ASKS_MORE = /\b(?:approfond\w*|dettagliat\w*|complet\w*|esaustiv\w*|guida|passo\s+passo|elenca|confronta|analizza|spiega\s+bene|crea|scrivi|modifica|elimina|installa|esegui|progetta|implementa|debug|correggi)\b/iu;

/** Una foto di parole: si legge, non si descrive. Vale per quaderni, biglietti, lavagne e scontrini, senza doverlo chiedere. */
const READS_PAGE = 'C’è un’immagine. Se mostra soprattutto testo, scritto a mano o stampato, e la richiesta non chiede altro, trascrivilo tutto nell’ordine della pagina: stessi titoli, elenchi, a capo, numeri, date e simboli. Comincia dal testo, senza premesse e senza commenti finali. Non correggere, non riassumere, non completare: dove una parola non si legge scrivi [?], dove sei incerto aggiungi (?). Se invece la richiesta fa una domanda precisa, rispondi a quella usando ciò che si vede.';

function conversationalGuidance(question, history = [], { picture = false } = {}) {
  const text = String(question || '').trim();
  const started = (Array.isArray(history) ? history : []).some((turn) => turn?.role === 'assistant' && String(turn.content || '').trim());
  const signals = picture ? [READS_PAGE] : [];
  if (started && CONFIRMS.test(text)) signals.push('È una conferma breve: vale per l’ultima proposta concreta della conversazione, senza chiedere di ripetere e senza andare oltre quella proposta.');
  else if (started && CORRECTS.test(text)) signals.push('È una correzione: vale la nuova formulazione; conserva il resto e rispondi sul cambiamento, senza ricominciare da zero.');
  if (started && PERSISTS.test(text)) signals.push('È un problema persistente: la soluzione di prima non è bastata. Niente scuse: cambia strada, parti dalla causa e di’ come verificarlo.');
  const age = Number(FOR_CHILD.exec(text)?.[1] || 99);
  if (age <= 12) signals.push(`La spiegazione è per chi ha ${age} anni: poche frasi corte, parole di tutti i giorni, un paragone con qualcosa che conosce già. Nessun termine scientifico e nessun nome di scienziato.`);
  const excluded = EXCLUDES.exec(text)?.[1];
  if (excluded && text.length <= 400) signals.push(`Ha escluso «${excluded}»: non deve comparire in nessuna forma, nemmeno come frase di cortesia.`);
  if (TO_SEND.test(text) && !SEVERAL.test(text)) signals.push('Serve un testo da mandare: scrivine uno solo, pronto da copiare. Niente opzioni, titoli o commenti.');
  if (TITLES.test(text) && SUGGESTS.test(text)) signals.push('Consiglia al massimo tre titoli, solo quelli di cui conosci con certezza trama e autore. Scrivi il titolo originale; quello italiano soltanto se ne sei certo.');
  if (EXPLORES.test(text)) signals.push('Chiede proposte: poche, concrete e ad alto impatto, ognuna con il suo compromesso.');
  if (!picture && !(signals.length && started) && !EXPLORES.test(text) && text && text.length <= 180 && !ASKS_MORE.test(text) && !text.includes('```')) {
    signals.push('Messaggio breve: rispondi subito, lungo quanto serve alla domanda e non di più. Niente titoli, conclusioni, emoji o elenchi, salvo che un confronto li renda più chiari.');
  }
  return [...signals, RESPECT].join('\n');
}

// #endregion

module.exports = { conversationalGuidance };