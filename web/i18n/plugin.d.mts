import type { Plugin } from 'vite';

export function languages(): string[];
export function dictionary(code: string): { ui: Record<string, string>; server: Record<string, string> };
export function wrapTexts(code: string, file: string, places: Map<string, number>): string | null;
export default function translations(): Plugin;
