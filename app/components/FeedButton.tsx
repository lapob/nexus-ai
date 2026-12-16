"use client";

import { useEffect, useState } from "react";
import { Check, Rss } from "lucide-react";

/**
 * Il feed serve a un lettore RSS, non al browser: il pulsante copia l'indirizzo da incollare nel lettore.
 * Se gli appunti non sono disponibili apre il feed, che il browser mostra impaginato (feed.css).
 */
export function FeedButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const url = `${window.location.origin}${path}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { window.location.assign(path); }
  };

  return <button type="button" className="feed-button" data-copied={copied || undefined} onClick={copy}>
    {copied ? <Check size={16} aria-hidden="true" /> : <Rss size={16} aria-hidden="true" />}
    <span aria-live="polite">{copied ? "Copiato: incollalo nel tuo lettore RSS" : "Copia il link del feed RSS"}</span>
  </button>;
}
