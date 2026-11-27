import { platform } from './platform';
import { imageBlob, saveImage } from './imagine';
import { activeConversation, getState, setState, uid, updateConversation, type Message } from './store';

type Image = NonNullable<Message['image']>;

/**
 * Intensità di una modifica: rifà la stessa modifica dalla stessa sorgente con forza diversa e la affianca
 * all'originale (Leggera · Media · Forte). Su richiesta, non automatica: ogni prova conta come un'immagine.
 * Modulo a parte, caricato al primo tocco: resta fuori dal modulo d'ingresso.
 */
export async function intensify(messageId: string, strength: number, controller: { current: AbortController | null }, notify: (text: string) => void) {
  const conversation = activeConversation();
  const image = conversation?.messages.find((message) => message.id === messageId)?.image;
  if (!conversation || !image || image.kind !== 'edit' || !image.source || !image.base || getState().generating || !platform.generateImage) return;
  const patch = (update: (image: Image) => Image) => updateConversation(conversation.id, (item) => ({
    ...item, messages: item.messages.map((message) => message.id === messageId && message.image ? { ...message, image: update(message.image) } : message)
  }));
  const existing = strength ? image.alternatives?.find((item) => item.strength === strength) : null;
  // 0 = "Media": torna alla modifica consegnata per prima. Un'intensità già pronta si mostra senza ridisegnarla.
  if (!strength || existing?.status === 'done') { patch((current) => ({ ...current, selected: existing?.id })); return; }
  const source = await imageBlob(image.source);
  if (!source) { notify('L’immagine di partenza non è più disponibile su questo dispositivo.'); return; }
  const alternative = { id: uid(), strength, status: 'generating' as const };
  const startedAt = Date.now();
  patch((current) => ({ ...current, alternatives: [...(current.alternatives ?? []).filter((item) => item.strength !== strength), alternative] }));
  const abort = new AbortController();
  controller.current = abort;
  setState((state) => ({ ...state, generating: true, phase: strength < 0.75 ? 'Provo una modifica più leggera…' : 'Provo una modifica più forte…' }), { durable: false });
  try {
    const result = await platform.generateImage(image.prompt, image.size, abort.signal, { mode: 'edit', image: source, base: image.base, strength });
    await saveImage(alternative.id, result.blob);
    const seconds = (Date.now() - startedAt) / 1000;
    patch((current) => ({ ...current, selected: alternative.id,
      alternatives: (current.alternatives ?? []).map((item) => item.id === alternative.id ? { ...item, status: 'done', seconds } : item) }));
  } catch (error) {
    patch((current) => ({ ...current, alternatives: (current.alternatives ?? []).map((item) => item.id === alternative.id ? { ...item, status: 'error' } : item) }));
    if (!abort.signal.aborted) notify(String((error as Error)?.message || 'Modifica non riuscita.'));
  } finally {
    if (controller.current === abort) controller.current = null;
    setState((state) => ({ ...state, generating: false, phase: '' }));
  }
}
