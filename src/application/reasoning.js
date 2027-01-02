/**
 * @module application/reasoning
 * @description Le poche cose della conversazione che una frase dice da sola: conferma, correzione, «ancora non va». Il resto lo
 * capisce il modello leggendo: una parola come «problema» o «poi» non basta per attribuire un'intenzione a chi scrive.
 */
const { detectResponseLanguage } = require('./language-policy');

// #region 01 — Continuità della conversazione

const RESPECT = 'Critiche, correzioni, disaccordo e toni bruschi non cambiano la qualità dell’aiuto: resta calmo e utile. Per richieste dannose dai limiti chiari e alternative sicure; non simulare sofferenza o colpa. Non ostacolare mai interruzione, cancellazione dei dati o apertura di una nuova conversazione.';
const CONFIRMS = /^(?:(?:ok|okay|va bene|s[iì]|vai|perfetto|d['’]accordo)(?:[,;:]?\s*(?:fallo|procedi|continua|applicalo))?|fallo|procedi|continua|applicalo)[.!…\s]*$/iu;
const CORRECTS = /^no[,;:.\s]+\S|\b(?:(?:non )?intendevo|correggo|rettifico|te l['’]?ho (?:già )?detto|non così)\b/iu;
const PERSISTS = /\b(?:ancora|sempre|di nuovo|per giorni)\b[^.?!]*\b(?:non (?:funziona|va)|uguale|sbagliat[oa]|rott[oa]|error[ei]|problema)\b|\bnon (?:funziona|va) (?:ancora|di nuovo)\b/iu;
const EXPLORES = /\b(?:suggerisci|idee|alternative|come potremmo|che altro|altre modifiche)\b/iu;
/** Chi ascolta è un bambino: l'età è scritta nella domanda. */
const FOR_CHILD = /\b(?:figli[oa]|bambin[oaie]|nipot[ei]|alunn[oaie])\b[^.?!]{0,40}\b(\d{1,2})\s+anni\b/iu;
/** Si parla al bambino solo se c'è qualcosa da spiegargli; «mio figlio ha paura del buio» lo chiede un genitore. */
const TELLS_CHILD = /\b(?:spieg\p{L}*|raccont\p{L}*|perch[eé]|(?:come|cosa|che)\s+(?:gli|le|glielo|gliela)\s+(?:dico|rispondo|spiego)|(?:scrivi|inventa|fai)\p{L}*\b[^.?!]{0,30}\b(?:favola|storia|filastrocca|indovinell\p{L}*|problem\p{L}*))/iu;
/** «Cosa sai fare?»: lo chiede chi arriva adesso. */
const ASKS_ABILITIES = /\b(?:cosa|che cosa|che)\s+(?:sai|puoi|riesci a)\s+fare\b|\ba cosa servi\b|\bcome (?:funzioni|ti uso|posso usarti)\b/iu;
/** «Mi conviene…?», «meglio questo o quello?»: serve una presa di posizione, non un trattato. */
const DECIDES = /\b(?:mi conviene|conviene|consigliami se|cosa (?:scelgo|sceglieresti)|(?:è |e' )?meglio)\b[^?.!]{2,120}\bo\b/iu;
/** «Posso correre domani o no?»: si aspetta un sì o un no. */
const YES_OR_NO = /(?<![\p{L}])(?:s[iì] o no|o no|o meno)\s*\?*\s*$/iu;
/** «Solo la scaletta», «scrivimi il messaggio»: ne vuole una, non un catalogo. */
const JUST_ONE = /\b(?:solo|soltanto|scriv\p{L}*mi|fammi|dammi)\s+(?:solo\s+)?(?:il|lo|la|l['’]|un|uno|una)(?![\p{L}])/iu;
/** «Senza scuse», «niente horror»: ciò che non deve esserci. */
const EXCLUDES = /(?<![\p{L}])(?:senza|niente|nessun[oa]?)\s+(?!(?:di|che|problem\p{L}*|dubbio|altro|fretta|pensieri)(?![\p{L}]))(\p{L}{3,}(?:\s+(?:di|e|né|o)\s+\p{L}{3,})?)/iu;
/** Un messaggio da mandare a qualcuno: serve il testo pronto, non una scelta di testi. */
const TO_SEND = /\b(?:(?:devo|vorrei|voglio|dovrei)\s+(?:dire|scrivere|rispondere|comunicare|avvisare)\b|(?:scrivi|scrivimi|prepara|preparami|riscrivi)\b[^.?!]{0,40}\b(?:messaggio|mail|email|sms|biglietto|risposta))/iu;
const SEVERAL = /\b(?:version[ei]|alternativ[ae]|opzion[ei]|varianti|esempi|idee)\b/iu;
const TITLES = /\b(?:film|serie|libr[oi]|romanz[oi]|canzon[ei])\b/iu;
const SUGGESTS = /\b(?:consigli\p{L}*|suggeris\p{L}*|cosa (?:guardo|guardiamo|leggo))(?![\p{L}])/iu;
const ASKS_MORE = /\b(?:approfond\w*|dettagliat\w*|complet\w*|esaustiv\w*|guida|passo\s+passo|elenca|confronta|analizza|spiega\s+bene|crea|scrivi|modifica|elimina|installa|esegui|progetta|implementa|debug|correggi)\b/iu;

/** Una foto senza una domanda: una pagina si trascrive, il resto si descrive. Vale per quaderni, biglietti, lavagne e scontrini, senza doverlo chiedere. */
const READS_PAGE = 'C’è un’immagine e nessuna domanda precisa. Se è una pagina di quaderno, un appunto, un biglietto, una lavagna, uno scontrino o un documento, trascrivilo tutto nell’ordine della pagina: stessi titoli, elenchi, a capo, numeri, date e simboli. Comincia dal testo, senza premesse e senza commenti finali. Non correggere, non riassumere, non completare: dove una parola non si legge scrivi [?], dove sei incerto aggiungi (?). Se invece è una foto, un disegno, un grafico o la schermata di un programma, di’ in due o tre frasi che cosa mostra e che cosa conta.';
const LOOKS = 'C’è un’immagine: rispondi alla domanda usando ciò che si vede davvero. Non trascriverla e non elencarne ogni parola, salvo che lo chieda; ciò che non si distingue, dillo.';
/** Nelle altre lingue la frase non si riconosce a occhio: decide il modello che la capisce. */
const ANY_PICTURE = `Se il messaggio chiede soltanto di guardare, analizzare, leggere o trascrivere l’immagine, vale questo: ${READS_PAGE} Se invece chiede altro: ${LOOKS}`;
/** «Analizza gli allegati.» è la frase messa dall'app quando si manda solo la foto. */
const JUST_THE_PICTURE = /^(?:analizza (?:gli allegati|l['’]immagine|la foto|questa? \p{L}+)|(?:trascriv|legg|copia|digitalizz|riscriv|trasforma)\p{L}*\b[^?]*|)[.!…\s]*$/iu;
/** «Perché il pane diventa duro?»: curiosità di tutti i giorni, non una lezione. */
const WONDERS = /^(?:e |ma |scusa[,]? )?(?:perch[eé]|come mai|a cosa serv\p{L}+|cos['’]? ?[eè]|che cos['’]? ?[eè])(?![\p{L}])/iu;

function conversationalGuidance(question, history = [], { picture = false } = {}) {
  const text = String(question || '').trim();
  const started = (Array.isArray(history) ? history : []).some((turn) => turn?.role === 'assistant' && String(turn.content || '').trim());
  const signals = picture ? [JUST_THE_PICTURE.test(text) ? READS_PAGE : detectResponseLanguage(text) === 'italiano' || text.length > 60 || /[?？؟]/u.test(text) ? LOOKS : ANY_PICTURE] : [];
  if (started && CONFIRMS.test(text)) signals.push('È una conferma breve: vale per l’ultima proposta concreta della conversazione, senza chiedere di ripetere e senza andare oltre quella proposta.');
  else if (started && CORRECTS.test(text)) signals.push('È una correzione: vale la nuova formulazione; conserva il resto e rispondi sul cambiamento, senza ricominciare da zero.');
  if (started && PERSISTS.test(text)) signals.push('È un problema persistente: la soluzione di prima non è bastata. Niente scuse: cambia strada, parti dalla causa e di’ come verificarlo.');
  const age = Number(FOR_CHILD.exec(text)?.[1] || 99);
  if (age <= 12 && TELLS_CHILD.test(text)) signals.push(`La spiegazione è per chi ha ${age} anni: poche frasi corte, parole di tutti i giorni, un paragone con qualcosa che conosce già. Nessun termine scientifico e nessun nome di scienziato.`);
  else if (age <= 12) signals.push('Parla al genitore, non al bambino: consigli concreti da mettere in pratica, con parole semplici.');
  if (ASKS_ABILITIES.test(text) && text.length <= 120) signals.push('Lo chiede una persona qualunque: in parole di tutti i giorni, quattro o cinque esempi di richieste che potrebbe farti davvero, una per riga e tra virgolette, di argomenti diversi. Nessun termine tecnico, nessun nome di formato o di comando. Chiudi invitando a provare.');
  if (DECIDES.test(text)) signals.push('Chiede di scegliere. Prima riga: quale delle due e in quale caso, in modo netto. Poi le due o tre ragioni che pesano di più. Infine una sola domanda, quella che cambierebbe il consiglio. In tutto meno di 120 parole, senza titoli.');
  if (YES_OR_NO.test(text)) signals.push('Vuole un sì o un no. La prima parola è «Sì», «No» o «Meglio di no», scelta con prudenza se c’è di mezzo la salute; poi il perché in una frase e che cosa fare. Al massimo sessanta parole, senza dire che cosa non sei.');
  else if (started && JUST_ONE.test(text) && !SEVERAL.test(text)) signals.push('Ne vuole uno solo, già fatto: se manca una scelta falla tu, la più adatta a ciò che ha detto finora, e dilla in mezza riga. Niente alternative e niente domande prima.');
  const excluded = EXCLUDES.exec(text)?.[1];
  if (excluded && text.length <= 400) signals.push(`Ha escluso «${excluded}»: non deve comparire in nessuna forma, nemmeno come frase di cortesia.`);
  if (TO_SEND.test(text) && !SEVERAL.test(text)) signals.push('Serve un testo da mandare: scrivine uno solo, pronto da copiare. Niente opzioni, titoli o commenti.');
  if (TITLES.test(text) && SUGGESTS.test(text)) signals.push('Consiglia al massimo tre titoli, solo quelli di cui conosci con certezza trama e autore. Scrivi il titolo originale; quello italiano soltanto se ne sei certo.');
  if (EXPLORES.test(text)) signals.push('Chiede proposte: poche, concrete e ad alto impatto, ognuna con il suo compromesso.');
  if (!picture && !(signals.length && started) && !EXPLORES.test(text) && text && text.length <= 180 && !ASKS_MORE.test(text) && !text.includes('```')) {
    if (WONDERS.test(text) && !(age <= 12)) signals.push('È una curiosità: spiegala come a un amico a tavola. Parole che usano tutti, un’immagine concreta, al massimo novanta parole. Nessun nome scientifico di processi o sostanze, nemmeno tra parentesi o «detto tecnicamente», salvo quelli già scritti nella domanda.');
    signals.push('Messaggio breve: rispondi subito, lungo quanto serve alla domanda e non di più. Niente titoli, conclusioni, emoji o elenchi, salvo che un confronto li renda più chiari. ' + (started ? 'Niente frasi di partecipazione come «capisco» o «mi dispiace»: vai al punto.' : 'Se racconta qualcosa che gli pesa, riconoscilo in mezza frase prima di aiutare; non attribuirgli emozioni che non ha detto.'));
  }
  return [...signals, RESPECT].join('\n');
}

// #endregion

module.exports = { conversationalGuidance };