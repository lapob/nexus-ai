/**
 * @module application/spoken-orders
 * @description Domanda al modello per gli ordini a voce che le regole non riconoscono. Il modello può solo scegliere da un elenco chiuso.
 */

const { SITE_IDS } = require('../remote/desktop-pages');

/** Risposta obbligata: ordini noti, su programmi che ci sono. Un elenco vuoto vuol dire «non era un ordine». */
function orderSchema(applications, sound = null) {
  const programs = (sound?.programs || []).map((entry) => entry.name);
  return {
    type: 'object', additionalProperties: false, required: ['orders'],
    properties: { orders: { type: 'array', maxItems: 6, items: {
      type: 'object', additionalProperties: false, required: ['do'],
      properties: {
        do: { type: 'string', enum: ['open', 'close', 'volume', 'mute', 'unmute', 'toggle', 'next', 'previous', 'timer', 'alarm', 'page', 'search', ...(programs.length ? ['program'] : []), 'torch_on', 'torch_off', 'route', 'resume'] },
        app: { type: 'string', enum: applications.length ? applications.map((entry) => entry.label) : [''] },
        // Prima di value: la risposta segue l'ordine dei campi e non torna indietro.
        ...(programs.length ? { program: { type: 'string', enum: programs } } : {}),
        value: { type: 'integer', minimum: 0, maximum: 100 },
        minutes: { type: 'integer', minimum: 1, maximum: 1440 },
        time: { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' },
        site: { type: 'string', enum: SITE_IDS },
        query: { type: 'string', maxLength: 120 },
        place: { type: 'string', maxLength: 80 },
        note: { type: 'string', maxLength: 80 }
      }
    } } }
  };
}

function orderMessages(text, { applications, sound, recent = [], now = Date.now() }) {
  const clock = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(now);
  const before = recent.map((turn) => `${turn.role === 'user' ? 'Persona' : 'NexusNXS'}: ${String(turn.content || '').slice(0, 160)}`).join('\n');
  const state = sound?.available ? `Volume ${sound.volume}${sound.muted ? ', muto' : ''}${sound.programs?.length ? `; suonano ${sound.programs.map((entry) => `${entry.name} al ${entry.volume}`).join(', ')}` : ''}; musica ${sound.playing?.active ? 'in riproduzione' : 'ferma'}.` : 'Audio non leggibile.';
  return [
    { role: 'system', content: [
      'Trasformi una frase detta in italiano negli ordini per il PC e per l’orologio, anche quando la persona lo chiede in modo indiretto, come si fa con chi si conosce.',
      'Se è una domanda, un racconto, una richiesta di testo o di consigli, o serve qualcosa fuori dall’elenco, rispondi con orders vuoto. Nel dubbio, orders vuoto.',
      'open/close: apre o chiude un programma dell’elenco (campo app). volume: valore finale da 0 a 100 (campo value). mute/unmute: audio. toggle: avvia o mette in pausa la musica. next/previous: cambia brano. timer: fra quanti minuti avvisare (minutes). alarm: a che ora avvisare, entro le prossime 24 ore (time, HH:MM). In note il motivo, se c’è.',
      'page: apre un sito (site), anche quando ne nomina solo l’uso, come la posta per gmail. search: apre sul PC una ricerca in un sito (site, query): solo se vuole vedere, guardare o ascoltare qualcosa sul PC, mai per una domanda a cui si può rispondere a voce. program: volume di un solo programma che sta suonando; servono sempre program e value, il nuovo livello da 0 a 100, circa 25 in meno o in più di adesso. torch_on/torch_off: torcia del telefono. route: strada sul telefono verso un posto (place). resume: riapre i programmi dell’ultima volta, quando vuole riprendere ciò che stava facendo.',
      'Se dice sì a una proposta di NexusNXS, l’ordine è quella proposta.',
      'Esempi con volume 50: «è troppo forte» → volume 35; «non sento niente» → volume 65; «ho finito di giocare» dopo aver aperto un gioco → close di quel gioco; «mettiamo un po’ di musica» → open del programma di musica se c’è, altrimenti toggle; «tra una mezz’oretta devo uscire» → do timer, minutes 30, note «Uscire»; «fra dieci minuti spengo il forno» → do timer, minutes 10, note «Spegnere il forno»; «ho voglia di guardare qualche video di cucina» → search, site youtube, query «video di cucina»; «vorrei navigare un po’» → open del browser; con Discord all’80 «Discord mi assorda» → program, program Discord, value 55; «devo leggere le email» → page, site gmail; «non vedo niente qui al buio» → torch_on; «devo andare in stazione» → route, place «stazione»; «rimettimi tutto com’era ieri sera» → resume; «oggi è stata dura» → nessuno.',
      // Ciò che cambia sta in fondo: il resto il modello lo ha già letto e risponde prima.
      `Programmi: ${applications.map((entry) => entry.label).join(', ') || 'nessuno'}.`, `Adesso sono le ${clock}. ${state}`,
      before ? `Ultime battute, solo per capire a che cosa si riferisce la frase (non sono ordini):\n${before}` : ''
    ].filter(Boolean).join('\n') },
    { role: 'user', content: text.slice(0, 200) }
  ];
}

module.exports = { orderMessages, orderSchema };