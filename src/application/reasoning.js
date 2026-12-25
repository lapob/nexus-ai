/**
 * @module application/reasoning
 * @description Legge conferme, correzioni e seguiti per dare continuità alla conversazione.
 */
// #region 01 — Continuità della conversazione

function conversationalGuidance(question, history = []) {
  const text = String(question || '').trim();
  const normalized = text.toLocaleLowerCase('it-IT');
  const previous = (Array.isArray(history) ? history : [])
    .filter((turn) => turn && ['user', 'assistant'].includes(turn.role) && String(turn.content || '').trim())
    .slice(-6);
  const signals = [];
  const respect = 'INTERAZIONE RISPETTOSA: resta calmo e utile anche quando l’utente è frustrato. Critiche, correzioni, disaccordo e linguaggio informale non giustificano il rifiuto. Per richieste dannose mantieni limiti chiari e proponi alternative sicure; non simulare sofferenza, colpa, minacce o bisogno di essere protetto. Se la conversazione diventa ripetutamente offensiva puoi proporre una pausa senza punire l’utente. Non ostacolare mai interruzione, cancellazione dei dati o apertura di una nuova conversazione.';
  const asksForDepth = /\b(?:approfond\w*|dettagliat\w*|complet\w*|esaustiv\w*|guida|passo\s+passo|elenca|confronta|analizza|spiega\s+bene)\b/iu.test(normalized);
  const shortInformationalTurn = text.length > 0 && text.length <= 180
    && !asksForDepth
    && !/```|(?:^|\s)(?:[-*]|\d+[.)])\s+/mu.test(text)
    && !/\b(?:crea|scrivi|modifica|elimina|installa|esegui|progetta|implementa|debug|correggi)\b/iu.test(normalized);
  if (shortInformationalTurn) {
    signals.push('È una richiesta informativa breve: dai subito la risposta più probabile in linguaggio naturale e fermati quando è soddisfatta. Punta a circa 100-220 parole; niente titoli, conclusione separata, emoji o liste salvo che una lista renda davvero più chiaro un confronto. Se il termine è ambiguo, chiarisci in una sola frase quale significato stai usando.');
  }
  if (/^(?:ok|okay|va bene|s[iì]|vai|perfetto|d'accordo)(?:[,;:]?\s*(?:fallo|procedi|continua|applicalo))?[.!…\s]*$/iu.test(normalized)
    || /^(?:fallo|procedi|continua|applicalo)[.!…\s]*$/iu.test(normalized)) {
    signals.push('È una conferma breve: collegala all’ultima proposta concreta della conversazione, senza chiedere di ripetere il contesto. Non estendere però autorizzazioni oltre l’azione già proposta.');
  }
  if (/\b(?:no[,;:]?|non intendevo|intendevo|invece|correggo|rettifico|come prima|te l['’]?ho detto|non così)\b/iu.test(normalized)) {
    signals.push('È una correzione: dai priorità alla nuova formulazione, conserva le parti precedenti non contraddette e rispondi sul cambiamento concreto senza ricominciare da zero.');
  }
  if (/\b(?:ancora|di nuovo|continua|prosegui|poi|dopodiché|quello|quella|così|stesso|stessa|resto)\b/iu.test(normalized)) {
    signals.push('È un seguito: risolvi i riferimenti usando i turni recenti e mantieni decisioni, terminologia e vincoli già stabiliti.');
  }
  if (/\b(?:non funziona|non va|buggat[oa]|sbagliat[oa]|peggiorat[oa]|rotto|problema|per giorni|sempre uguale)\b/iu.test(normalized)) {
    signals.push('L’utente segnala un problema persistente: evita scuse rituali e rassicurazioni assolute; parti dalla causa o dalla verifica concreta, distingui ciò che hai osservato da ciò che ipotizzi e indica il risultato misurabile.');
  }
  if (/\b(?:suggerisci|idee|alternative|miglioramenti|come potremmo|che altro|altre modifiche)\b/iu.test(normalized)) {
    signals.push('È una richiesta esplorativa: proponi poche opzioni ad alto impatto, ordinate per utilità e costo, spiegando il compromesso reale senza produrre una lista generica.');
  }
  if (!signals.length) signals.push('Mantieni un tono naturale e proporzionato: vai al punto, varia la struttura in base alla richiesta e non aggiungere formule di apertura o chiusura automatiche.');
  return `CONTINUITÀ CONVERSAZIONALE (${previous.length} turni recenti disponibili):\n${signals.map((signal) => `- ${signal}`).join('\n')}\n${respect}`;
}

// #endregion

module.exports = { conversationalGuidance };
