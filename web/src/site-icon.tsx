/**
 * @module web/site-icon
 * @description Il logo di un sito accanto alla sua fonte. Arriva dal server insieme alla ricerca, si rimpicciolisce una volta sola e
 * resta su questo dispositivo; finché manca c'è l'iniziale del nome.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'nxs.site-icons', SIDE = 40, MAX = 160;
const listeners = new Set<() => void>();
let icons: Record<string, string> | null = null;
const urls = new Map<string, string>();

const all = () => icons ??= (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string>; } catch { return {}; } })();
const plain = (host: string) => host.replace(/^www\./, '');

function blobOf(data: string): Blob | null {
  const match = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(data);
  return match ? new Blob([Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0))], { type: match[1] }) : null;
}

/** Il logo ricevuto diventa una piccola immagine sicura, disegnata qui. */
export function keepSiteIcon(host: string, data: string): void {
  const name = plain(host), blob = blobOf(data);
  if (!blob || all()[name]) return;
  const url = URL.createObjectURL(blob), image = new Image();
  image.onerror = () => URL.revokeObjectURL(url);
  image.onload = () => {
    URL.revokeObjectURL(url);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIDE;
    const width = image.naturalWidth || SIDE, height = image.naturalHeight || SIDE, fit = SIDE / Math.max(width, height);
    canvas.getContext('2d')?.drawImage(image, (SIDE - width * fit) / 2, (SIDE - height * fit) / 2, width * fit, height * fit);
    icons = Object.fromEntries([...Object.entries(all()).slice(1 - MAX), [name, canvas.toDataURL('image/webp', .9)]]);
    try { localStorage.setItem(KEY, JSON.stringify(icons)); } catch { /* resta per questa visita */ }
    for (const listener of listeners) listener();
  };
  image.src = url;
}

function shown(name: string): string {
  const kept = urls.get(name);
  if (kept) return kept;
  const data = all()[name], blob = data ? blobOf(data) : null;
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  urls.set(name, url);
  return url;
}

export function SiteIcon({ host }: { host: string }) {
  const name = plain(host);
  const url = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => shown(name));
  return <span className="site-icon" aria-hidden="true">{url ? <img src={url} alt="" width={16} height={16} draggable={false} /> : name[0]?.toUpperCase()}</span>;
}