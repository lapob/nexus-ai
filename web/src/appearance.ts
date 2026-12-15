/**
 * @module web/appearance
 * @description Aspetto dell'interfaccia scelto su questo dispositivo: colore d'accento, movimento, dimensione del testo
 * densità e presenza di Nexo. Si applica come attributi su <html> prima del primo disegno (nessun lampo) e resta in localStorage;
 * se l'archiviazione non è disponibile vale per la sola sessione. Non viaggia mai verso il server.
 */

export type Accent = 'cyan' | 'violet' | 'aurora' | 'solar';
export type MotionLevel = 'auto' | 'full' | 'reduced';
export type TextSize = 'small' | 'normal' | 'large';
export type Density = 'comfortable' | 'compact';
/** Nexo, il compagno animato: visibile o nascosto su questo dispositivo. */
export type CompanionVisibility = 'on' | 'off';
/** Prestazioni: «auto» sceglie dal dispositivo (core, memoria, risparmio dati, batteria), «max» sempre piena, «saver» risparmio. */
export type PowerLevel = 'auto' | 'max' | 'saver';
export interface Appearance { accent: Accent; motion: MotionLevel; text: TextSize; density: Density; companion: CompanionVisibility; power: PowerLevel }

export const APPEARANCE_KEY = 'nxs.appearance';
export const DEFAULT_APPEARANCE: Appearance = { accent: 'cyan', motion: 'auto', text: 'normal', density: 'comfortable', companion: 'on', power: 'auto' };
export const ACCENTS: ReadonlyArray<{ id: Accent; label: string; color: string }> = [
  { id: 'cyan', label: 'Ciano', color: '#4be7e9' },
  { id: 'violet', label: 'Nebulosa', color: '#a99bff' },
  { id: 'aurora', label: 'Aurora', color: '#6ff0b0' },
  { id: 'solar', label: 'Solare', color: '#ffc46b' }
];
const VALID: { [K in keyof Appearance]: ReadonlyArray<Appearance[K]> } = {
  accent: ['cyan', 'violet', 'aurora', 'solar'], motion: ['auto', 'full', 'reduced'], text: ['small', 'normal', 'large'], density: ['comfortable', 'compact'], companion: ['on', 'off'], power: ['auto', 'max', 'saver']
};

/** Legge e convalida: valori sconosciuti o archivio rotto tornano ai predefiniti, campo per campo. */
export function readAppearance(storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): Appearance {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(storage?.getItem(APPEARANCE_KEY) || '{}') ?? {}; } catch { raw = {}; }
  const out = { ...DEFAULT_APPEARANCE };
  for (const key of Object.keys(VALID) as Array<keyof Appearance>) {
    const value = raw[key];
    if ((VALID[key] as readonly unknown[]).includes(value)) (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

export function applyAppearance(value: Appearance, root: HTMLElement | null = globalThis.document?.documentElement ?? null) {
  if (!root) return;
  root.dataset.accent = value.accent;
  root.dataset.motion = value.motion;
  root.dataset.text = value.text;
  root.dataset.density = value.density;
  root.dataset.power = value.power;
}

type Listener = (value: Appearance) => void;
const listeners = new Set<Listener>();
let current: Appearance = readAppearance();

export function getAppearance() { return current; }
export function onAppearance(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function setAppearance(patch: Partial<Appearance>) {
  current = { ...current, ...patch };
  try { globalThis.localStorage?.setItem(APPEARANCE_KEY, JSON.stringify(current)); } catch { /* solo per la sessione */ }
  // Il colore d'accento sfuma via CSS (--cyan è una proprietà registrata): nessuna cattura dello schermo.
  applyAppearance(current);
  for (const listener of listeners) listener(current);
}

/** Movimento effettivo: «auto» segue il sistema operativo. */
export function motionReduced(value = current) {
  return value.motion === 'reduced' || (value.motion === 'auto' && Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
}
