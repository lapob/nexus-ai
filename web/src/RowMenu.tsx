/**
 * @module web/RowMenu
 * @description Menu «…» di una conversazione nella barra laterale, come in Claude: Fissa, Rinomina, Elimina (con
 * conferma nello stesso menu). Sta sopra tutto (portale su <body>, posizione fissa vicino al pulsante, si apre verso
 * l'alto se sotto manca spazio); Esc o clic fuori chiudono, frecce su/giù tra le voci. Caricato al primo uso.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'framer-motion';
import { useBackLayer } from './back-stack';
import { Icon } from './Icon';
import { MENU } from './motion';

const WIDTH = 200;
const HEIGHT = 150;

export interface RowMenuProps {
  anchor: HTMLElement;
  title: string;
  pinned: boolean;
  disabled: boolean;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onClose: (refocus: boolean) => void;
}

export default function RowMenu({ anchor, title, pinned, disabled, onPin, onRename, onDelete, onClose }: RowMenuProps) {
  const root = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  useBackLayer(true, () => onClose(true));
  const box = anchor.getBoundingClientRect();
  const up = box.bottom + HEIGHT + 12 > window.innerHeight;
  const left = Math.max(8, Math.min(box.right - WIDTH, window.innerWidth - WIDTH - 8));
  const top = up ? Math.max(8, box.top - HEIGHT - 4) : box.bottom + 4;

  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !anchor.contains(event.target as Node)) onClose(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); onClose(true); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    };
    // La lista che scorre o la finestra che cambia spostano il pulsante: il menu si chiude invece di restare sospeso.
    const drop = () => onClose(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', drop);
    anchor.closest('.conversation-list')?.addEventListener('scroll', drop, { passive: true });
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', drop);
      anchor.closest('.conversation-list')?.removeEventListener('scroll', drop);
    };
  }, [anchor, onClose]);

  return createPortal(
    <m.div ref={root} {...MENU} className="row-menu" role="menu" aria-label={`Opzioni per ${title}`} data-up={up} style={{ left, top, width: WIDTH }}>
      <button type="button" role="menuitem" onClick={() => { onPin(); onClose(true); }}>
        <Icon name="pin" size={16} />{pinned ? 'Rimuovi dalle fissate' : 'Fissa in cima'}
      </button>
      <button type="button" role="menuitem" disabled={disabled} onClick={() => { onClose(false); onRename(); }}>
        <Icon name="pencil" size={16} />Rinomina
      </button>
      <span className="row-menu-rule" aria-hidden="true" />
      <button type="button" role="menuitem" className="row-menu-danger" data-confirm={confirm} disabled={disabled}
        onClick={() => { if (!confirm) { setConfirm(true); return; } onClose(false); onDelete(); }}>
        <Icon name={confirm ? 'check' : 'trash'} size={16} />{confirm ? 'Conferma eliminazione' : 'Elimina'}
      </button>
    </m.div>,
    document.body
  );
}
