/// <reference types="vite/client" />

/** Vero nella build desktop (renderer-dist), falso nella web app pubblica (web-dist). */
declare const __DESKTOP_UI__: boolean;

declare module 'virtual:dictionaries' {
  export const dictionaries: Record<string, () => Promise<{ default: import('./locale').Dictionary }>>;
}
