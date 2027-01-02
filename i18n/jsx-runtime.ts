import * as react from "react/jsx-runtime";
import { t, translating } from "./locale";

/** Il sito disegna con questo: ogni testo e ogni etichetta passano dal dizionario, senza doverlo scrivere pagina per pagina. */
type Draw = typeof react.jsx;
const LABELS = ["aria-label", "title", "alt", "placeholder", "content"] as const;
const say = (value: unknown): unknown => typeof value === "string" ? t(value) : Array.isArray(value) ? value.map(say) : value;

const translated = (draw: Draw): Draw => (type, props, key) => {
  if (!translating() || (typeof type !== "string" && type !== react.Fragment)) return draw(type, props, key);
  const next = { ...(props as Record<string, unknown>) };
  if ("children" in next && type !== "code") next.children = say(next.children);
  for (const label of LABELS) if (typeof next[label] === "string") next[label] = t(next[label]);
  return draw(type, next, key);
};

export const Fragment = react.Fragment;
export const jsx = translated(react.jsx);
export const jsxs = translated(react.jsxs);
export type { JSX } from "react/jsx-runtime";
