"use client";

import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n/locale";

export function ProductImageZoom({ children, src, label }: { children: ReactNode; src: string; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState(false);
  // Safari does not focus a clicked button, so the dialog would hand focus back to <body>: return it explicitly.
  const close = () => { setOpened(false); trigger.current?.focus({ preventScroll: true }); };
  return <>
    <button ref={trigger} type="button" className="product-image-open" aria-label={t("Ingrandisci: {0}", t(label))} onClick={() => setOpened(true)}>{children}</button>
    {opened && createPortal(<dialog ref={element => { dialog.current = element; if (element && !element.open) element.showModal(); }} onClose={close} className="product-image-dialog" aria-label={label}>
      <button type="button" className="product-image-close" onClick={() => dialog.current?.close()}>Chiudi</button>
      {/* Native image preserves the actual capture at its full resolution. */}
      <img src={src} alt={label} />
    </dialog>, document.body)}
  </>;
}
