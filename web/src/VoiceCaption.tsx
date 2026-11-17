/**
 * @module web/VoiceCaption
 * @description Sottotitoli sotto il nucleo mentre NexusNXS parla: la frase in corso, con le parole che si accendono
 * man mano e un alone che segue l'intensità della voce. Aggiornamento per fotogramma senza render di React.
 */
import { useEffect, useRef } from 'react';
import { captionAt, type Sentence } from './caption';

export interface CaptionSource {
  sentences: Sentence[];
  /** Durata totale della voce, nota quando la sintesi è completa. */
  audioSeconds: number | null;
  elapsed: () => number;
  level: () => number;
}

export function VoiceCaption({ source }: { source: { current: CaptionSource | null } }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    let shown = -1;
    let words: Array<{ node: HTMLSpanElement; end: number }> = [];
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const current = source.current;
      const caption = current ? captionAt(current.sentences, current.elapsed(), current.audioSeconds) : null;
      if (!caption) { element.dataset.visible = 'false'; return; }
      if (caption.index !== shown) {
        shown = caption.index;
        element.replaceChildren();
        words = [];
        let offset = 0;
        for (const part of caption.text.split(/(\s+)/)) {
          if (/^\s+$/.test(part) || !part) { element.append(part); offset += part.length; continue; }
          const node = document.createElement('span');
          node.textContent = part;
          element.append(node);
          offset += part.length;
          words.push({ node, end: offset });
        }
        element.dataset.visible = 'true';
        element.animate?.([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,0,0,1)' });
      }
      // Una parola si accende quando la sua prima metà è stata pronunciata.
      for (const word of words) word.node.dataset.spoken = String(caption.spoken >= word.end - (word.node.textContent?.length ?? 0) / 2);
      element.style.setProperty('--voice', current!.level().toFixed(3));
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [source]);
  // Nascosto ai lettori di schermo: il testo completo è già nella risposta.
  return <p ref={ref} className="voice-caption" aria-hidden="true" data-visible="false" />;
}
