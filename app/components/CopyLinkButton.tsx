"use client";

import { useEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { t } from "../../i18n/locale";

/** Copia il collegamento diretto a una sezione della pagina; conferma solo a schermo e per gli screen reader. */
export function CopyLinkButton({ anchor, title }: { anchor: string; title: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}#${anchor}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { window.location.hash = anchor; }
  };

  return <button type="button" className="copy-link" onClick={copy} aria-label={t("Copia il link a «{0}»", t(title))}>
    {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
    <span aria-live="polite">{copied ? "Link copiato" : ""}</span>
  </button>;
}
