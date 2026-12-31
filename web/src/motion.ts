/**
 * @module web/motion
 * @description Linguaggio di movimento unico della UI (web e desktop): una sola molla, fogli che
 * emergono come il nucleo che si ricompone, messaggi che si materializzano. Le feature di
 * framer-motion arrivano in un chunk pigro (`loadMotionFeatures`), fuori dal budget d'avvio.
 * La riduzione del movimento passa da MotionConfig (reducedMotion="user") e dal layer CSS `motion`.
 */
import type { Transition } from 'framer-motion';
import { loadChunk } from './chunks';
import { DURATION, EMPHASIZED } from './design-tokens';

// Curve e durate vengono dagli stessi token di NexusNXS Control (config/nexus-design-tokens.json).
const ACCELERATE = [0.4, 0, 1, 1] as const;

/** Molla condivisa: assestamento rapido, nessun rimbalzo visibile. */
export const SPRING: Transition = { type: 'spring', stiffness: 300, damping: 30, mass: 0.85 };

/** Feature di animazione caricate dopo il primo frame (vedi LazyMotion in App). */
export const loadMotionFeatures = loadChunk(() => import('./motion-features').then((module) => module.default));

/** Fogli e dialoghi: salgono leggermente e si assestano; escono accelerando, un poco più brevi. */
export const SHEET = {
  initial: { opacity: 0, y: 22, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 14, scale: 0.985, transition: { duration: DURATION.exit, ease: ACCELERATE } },
  transition: SPRING
};

/** Velo dei fogli: dissolvenza morbida, più lunga in entrata che in uscita. */
export const VEIL = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: DURATION.enter, ease: EMPHASIZED } },
  exit: { opacity: 0, transition: { duration: DURATION.exit, ease: ACCELERATE } }
};

/**
 * Messaggi: la domanda parte dal composer (in basso a destra) con la molla; la risposta si
 * materializza dal nucleo, da sfocata a nitida. Il filtro si rimuove a fine corsa (`none`),
 * così il testo resta nitido e non crea un contesto di composizione permanente.
 */
export const MESSAGE = {
  user: {
    initial: { opacity: 0, x: 18, y: 10, scale: 0.96 },
    animate: { opacity: 1, x: 0, y: 0, scale: 1 },
    transition: { ...SPRING, stiffness: 340, damping: 30 }
  },
  assistant: {
    initial: { opacity: 0, y: 14, scale: 0.985 },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: { duration: 0.56, ease: EMPHASIZED }
  }
};

/** Menu agganciati a un pulsante: nascono da lui e ci rientrano. */
export const MENU = {
  initial: { opacity: 0, y: 6, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 4, scale: 0.98, transition: { duration: DURATION.quick, ease: ACCELERATE } },
  transition: { ...SPRING, stiffness: 380, damping: 32 }
};

/** Pannello documento: scivola dal bordo destro. */
export const SIDE_PANEL = {
  initial: { opacity: 0, x: 36 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 28, transition: { duration: DURATION.exit, ease: ACCELERATE } },
  transition: SPRING
};
