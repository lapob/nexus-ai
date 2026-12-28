/**
 * @module ai/meaning-models
 * @description I modelli che trasformano una frase in significato. Ognuno ha la sua scala: la stessa somiglianza vuol dire
 * «c'entra» per uno e «non c'entra» per un altro, quindi le soglie viaggiano con il modello.
 */

/**
 * Misurato il 28/12/2026 su 40 ricordi, 80 domande girate in altro modo e 30 estranee, in italiano: al primo colpo Harrier
 * trova 61 ricordi su 80, Qwen3 Embedding 46, con lo stesso peso e lo stesso tempo. Le soglie lasciano passare gli stessi estranei.
 * `memory`: ricordi personali; `talk`: discorsi passati, ridotti a `dimensions` numeri; `search`: cronologia, senza istruzione.
 */
const QWEN = Object.freeze({ dimensions: 256, memory: 0.33, talk: 0.45, search: 0.5 });
const HARRIER = Object.freeze({ dimensions: 512, memory: 0.515, talk: 0.65, search: 0.605 });
const PREFERRED = 'harrier-embedding:0.6b';

const meaningScale = (model) => (/harrier/i.test(String(model || '')) ? HARRIER : QWEN);

/** Il migliore installato, altrimenti quello già in uso, altrimenti il primo che c'è. */
function preferredMeaningModel(models = [], current = null) {
  const able = models.filter((model) => model.capabilities?.embeddings);
  return (able.find((model) => model.id === PREFERRED) || able.find((model) => model.id === current) || able[0])?.id || null;
}

module.exports = { PREFERRED, meaningScale, preferredMeaningModel };
