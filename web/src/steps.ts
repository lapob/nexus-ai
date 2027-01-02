/**
 * @module web/src/steps
 * @description Traccia di ciò che è successo davvero prima della risposta: ricerche con i siti che arrivano, pensiero, passaggi.
 */
import { lang } from './locale.ts';
export interface TrailSite { title: string; url: string; read?: boolean }
export type TrailItem =
  | { kind: 'step'; label: string }
  | { kind: 'search'; queries: string[]; sites: TrailSite[] }
  | { kind: 'thought'; text: string; from: number; ms?: number };
export type TrailEvent =
  | { type: 'step'; label: string }
  | { type: 'thought'; text: string }
  | { type: 'research'; stage: 'search' | 'sources' | 'read'; queries?: string[]; sources?: Array<{ title?: string; url: string }>; url?: string };

const MAX_ITEMS = 16;
const MAX_SITES = 12;
const MAX_THOUGHT = 12_000;
const clean = (text: string) => text.replace(/[….\s]+$/u, '').toLocaleLowerCase('it');
const page = (url: string) => url.replace(/#.*$/u, '');

/** Un pensiero finisce quando comincia altro: da lì si sa quanto è durato. */
export function settleTrail(trail: TrailItem[] = [], now = Date.now()): TrailItem[] {
  return trail.some((item) => item.kind === 'thought' && item.ms === undefined)
    ? trail.map((item) => (item.kind === 'thought' && item.ms === undefined ? { ...item, ms: Math.max(0, now - item.from) } : item))
    : trail;
}

function addStep(trail: TrailItem[], label: string, now: number): TrailItem[] {
  const text = String(label || '').trim();
  if (!text) return trail;
  const last = trail.at(-1);
  if (last?.kind === 'step' && clean(text).startsWith(clean(last.label))) return [...trail.slice(0, -1), { kind: 'step', label: text }];
  if (trail.some((item) => item.kind === 'step' && clean(item.label).startsWith(clean(text)))) return trail;
  return [...settleTrail(trail, now), { kind: 'step' as const, label: text }].slice(-MAX_ITEMS);
}

export function growTrail(trail: TrailItem[] = [], event: TrailEvent, now = Date.now()): TrailItem[] {
  if (event.type === 'step') return addStep(trail, event.label, now);
  if (event.type === 'thought') {
    const text = event.text.trim().slice(0, MAX_THOUGHT);
    if (!text) return trail;
    const last = trail.at(-1);
    return last?.kind === 'thought' && last.ms === undefined ? [...trail.slice(0, -1), { ...last, text }] : [...trail, { kind: 'thought' as const, text, from: now }].slice(-MAX_ITEMS);
  }
  if (event.stage === 'search') return [...settleTrail(trail, now), { kind: 'search' as const, queries: (event.queries ?? []).slice(0, 4), sites: [] }].slice(-MAX_ITEMS);
  const at = trail.findLastIndex((item) => item.kind === 'search');
  const search = trail[at];
  if (search?.kind !== 'search') return trail;
  const known = new Set(search.sites.map((site) => page(site.url)));
  const sites = event.stage === 'read'
    ? search.sites.map((site) => (page(site.url) === page(event.url ?? '') ? { ...site, read: true } : site))
    : [...search.sites, ...(event.sources ?? []).filter((site) => !known.has(page(site.url)) && known.add(page(site.url))).map((site) => ({ title: site.title ?? '', url: site.url }))].slice(0, MAX_SITES);
  return trail.with(at, { ...search, sites });
}

export const siteHost = (url: string) => { try { return new URL(url).hostname.replace(/^www\./u, ''); } catch { return ''; } };

/** «12 secondi», «1 minuto e 5 secondi», come si dice in ogni lingua. */
export function spokenTime(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000)), minutes = Math.floor(total / 60), seconds = total % 60;
  const part = (value: number, unit: 'minute' | 'second') => (value ? new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(value) : '');
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format([part(minutes, 'minute'), part(seconds, 'second')].filter(Boolean));
}

/** Che cosa è successo, a cose fatte: «Ho letto 4 pagine e ragionato per 12 secondi». */
export function trailSummary(trail: TrailItem[]): string {
  const sites = trail.flatMap((item) => (item.kind === 'search' ? item.sites : []));
  const read = sites.filter((site) => site.read).length;
  const thought = trail.reduce((sum, item) => sum + (item.kind === 'thought' ? item.ms ?? 0 : 0), 0);
  const steps = trail.filter((item) => item.kind === 'step').length;
  const time = trail.some((item) => item.kind === 'thought') ? spokenTime(thought) : '';
  if (read === 1) return time ? `Ho letto una pagina e ragionato per ${time}` : 'Ho letto una pagina';
  if (read) return time ? `Ho letto ${read} pagine e ragionato per ${time}` : `Ho letto ${read} pagine`;
  if (trail.some((item) => item.kind === 'search')) return time ? `Ho cercato sul web e ragionato per ${time}` : 'Ho cercato sul web';
  if (time) return `Ho ragionato per ${time}`;
  return steps === 1 ? '1 passaggio' : `${steps} passaggi`;
}

/** Il pensiero arriva con segni di impaginazione: qui serve solo il testo. */
export const thoughtLines = (text: string) => text.replace(/\*\*|__|`/gu, '').split(/\n+/u).map((line) => line.replace(/^\s*(?:[*•-]|#+)\s*/u, '').trim()).filter(Boolean);