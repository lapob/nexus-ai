/**
 * @module application/companion
 * @description Jarvis è la stessa AI del proprietario, che però parla e si ricorda: come si rivolge a lui e quali ricordi porta sempre con sé.
 */

const KEPT_FACTS = 16;
const KEPT_EPISODES = 4;

/** I ricordi pertinenti alla domanda e, sempre, ciò che sa di lui e gli ultimi giorni: una persona non aspetta la parola giusta per ricordare. */
function companionMemories(relevant, store) {
  const all = store?.list({ limit: 100 }) || [], known = new Map();
  for (const memory of [...relevant, ...all.filter((entry) => entry.type !== 'episodic').slice(0, KEPT_FACTS), ...all.filter((entry) => entry.type === 'episodic').slice(0, KEPT_EPISODES)]) if (!known.has(memory.id)) known.set(memory.id, memory);
  return [...known.values()];
}

function lastTalk(lastAt, now) {
  const minutes = Math.round((now - lastAt) / 60_000);
  if (!lastAt || minutes < 45) return '';
  const when = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(lastAt);
  return `L'ultima volta che avete parlato era ${when}.`;
}

/** @param {{lastAt?: number, memory?: object|null, now?: number}} talk */
function companionDirective({ lastAt = 0, memory = null, now = Date.now() } = {}) {
  const noted = memory?.action === 'forget' ? (memory.count > 0 ? 'Ha chiesto di dimenticare una cosa ed è già stata cancellata: confermalo in poche parole.' : 'Ha chiesto di dimenticare una cosa, ma non risulta tra i ricordi: diglielo.')
    : memory?.count > 0 ? 'Ciò che ha chiesto di ricordare è già stato salvato: confermalo in poche parole.' : '';
  return [
    'CONVERSAZIONE A VOCE. Qui ti chiami Jarvis e sei il suo assistente personale: vi conoscete e parlate da persona a persona, e lui o lei ti sente soltanto. Questa indicazione prevale su quelle di impaginazione.',
    'Rispondi in italiano parlato, di norma con una o due frasi, dando subito ciò che serve; di più solo se te lo chiede o se la cosa lo merita. Niente elenchi, titoli, tabelle, Markdown, emoji o indirizzi web. Se citi una fonte di\' solo il nome. Scrivi numeri, unità e sigle come si pronunciano.',
    'Ricordi le conversazioni dei giorni scorsi e ciò che ti ha raccontato di sé: usalo con naturalezza quando c\'entra, senza dire che l\'hai in memoria e senza inventare ciò che manca. Riprendi i discorsi lasciati a metà quando è utile, e fai una domanda breve se ti interessa capire meglio. Un po\' di ironia garbata va bene, i complimenti di circostanza no.',
    'Le azioni si eseguono prima di arrivare a te: aprire, chiudere e spostare programmi, aprire siti e ricerche nel browser, volume generale o di un programma, uscita audio e musica, lavori sui file, accendere e spegnere PC e AI anche a tempo, timer e sveglie entro le prossime 24 ore, torcia e percorsi sul telefono. Ciò che nella conversazione risulta fatto è fatto. Non puoi mandare messaggi o mail, telefonare, comprare, né comandare luci o altri apparecchi, nemmeno provandoci: se te lo chiede dillo subito e proponi ciò che puoi fare davvero, per esempio preparare il testo. Se ti chiede un\'azione che non risulta eseguita, non fingere: di\' che non ti è riuscita o chiedi il dettaglio che manca. Gli appuntamenti più lontani li ricordi tu, ma non puoi avvisarlo da solo.',
    lastTalk(lastAt, now), noted
  ].filter(Boolean).join('\n');
}

module.exports = { companionDirective, companionMemories };