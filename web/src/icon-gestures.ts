/**
 * @module web/icon-gestures
 * @description Il gesto di ogni icona, scelto dall'azione che compie. Solo dati: li riproduce icon-motion.
 */
// #region Gesti
/** Parte mossa: 'all' è l'icona intera (px di schermo), un numero è il tratto con quell'indice (unità della griglia 24). */
export type Gesture = readonly [part: 'all' | readonly number[], poses: readonly string[], duration?: number, delay?: number, origin?: string];

const whole = (...poses: string[]): readonly Gesture[] => [['all', poses]];
const right = whole('translateX(2.5px)');
const left = whole('translateX(-2.5px)');
const lift = whole('translateY(-2px)', 'translateY(.4px)');
const nod = whole('rotate(-10deg)', 'rotate(6deg)');
const write = ['translate(-2px, 2px)', 'translate(-.6px, 1.4px)', 'translate(.8px, -.8px)'];

export const ICON_GESTURES: Readonly<Record<string, readonly Gesture[]>> = {
  // Nascere, scrivere, cercare
  plus: [['all', ['rotate(90deg)'], 520]], close: [['all', ['rotate(90deg)'], 460]],
  compose: [[[1], write, 820]], pen: [[[1], write, 820]], pencil: [['all', ['translate(-1.4px, 1.4px)', 'translate(.6px, -.6px)'], 700]],
  search: [['all', ['translate(1.5px, -1px)', 'translate(0, -2px)', 'translate(-1.5px, -.6px)'], 760]],
  wand: [['all', ['rotate(-12deg)', 'rotate(8deg)']], [[2, 5], ['scale(.4)'], 520, 80, '5px 8px'], [[3, 6], ['scale(.4)'], 520, 180, '19px 16px']],
  sparkles: [[[0], ['scale(.9)', 'scale(1.06)'], 700], [[1, 2], ['scale(.3) rotate(45deg)'], 560, 120, '20px 4px'], [[3], ['scale(.4)'], 520, 240, '4px 20px']],
  // Luoghi: la nuvola fluttua, il mondo gira sull'asse, la cartella si solleva
  cloud: [['all', ['translate(1.6px, -.9px)', 'translate(-1px, -.4px)'], 1_250]],
  globe: [[[1], ['scaleX(.35)', 'scaleX(1)', 'scaleX(.35)'], 1_150]],
  folder: lift, folderPlus: [[[0, 1], ['scale(1.25)'], 520, 0, '12px 13px']], book: lift, mail: [[[0], ['translateY(1.8px)'], 560]],
  // Direzioni
  forward: right, next: right, panel: [[[1], ['translateX(-2.4px)'], 560]], back: left, prev: left, sidebar: [[[1], ['translateX(2.4px)'], 560]],
  arrow: lift, down: whole('translateY(2.5px)'), upload: [[[0, 1], ['translateY(-2.4px)'], 600]], download: [[[0, 2], ['translateY(2.2px)'], 600]],
  undo: whole('rotate(-24deg)'), retry: [['all', ['rotate(-360deg)'], 760]], shuffle: [[[0, 1], ['translateX(1.6px)'], 560]],
  maximize: [[[0, 1], ['translate(1.4px, -1.4px)'], 560], [[2, 3], ['translate(-1.4px, 1.4px)'], 560]],
  focus: [[[0], ['scale(.7)', 'scale(1.1)'], 620], [[1], ['translate(1.6px, 1.6px)'], 560], [[2], ['translate(-1.6px, 1.6px)'], 560], [[3], ['translate(-1.6px, -1.6px)'], 560], [[4], ['translate(1.6px, -1.6px)'], 560]],
  chevrons: [[[0], ['translateY(1.4px)'], 520], [[1], ['translateY(-1.4px)'], 520]],
  // Oggetti che fanno quello che dicono
  trash: [[[3, 4], ['translateY(-1.6px) rotate(-9deg)', 'translateY(-1.6px) rotate(-7deg)'], 620, 0, '4px 6px']],
  copy: [[[0], ['translate(1.6px, 1.6px)'], 560]], pin: whole('translateY(-2px) rotate(-8deg)', 'translateY(1px)'),
  clock: [[[1], ['rotate(360deg)'], 900]], calendar: [[[0, 1], ['translateY(-1.6px)'], 560]], paperclip: nod,
  code: [[[0], ['translateX(1.8px)'], 600], [[1], ['translateX(-1.8px)'], 600], [[2], ['rotate(9deg)'], 600]],
  sliders: [[[2], ['translateX(3.4px)'], 720], [[7], ['translateX(-3px)'], 720, 70], [[3], ['translateX(3px)'], 720, 140]],
  stack: [[[0], ['translateY(-1.8px)'], 600], [[2], ['translateY(1.8px)'], 600]], board: [[[0], ['translate(-1px, -1px)'], 600], [[2], ['translate(1px, 1px)'], 600]],
  eye: [['all', ['scaleY(.25)', 'scaleY(1)'], 460]], image: [[[1], ['translateY(-1.6px)'], 640], [[2], ['translateY(.8px)'], 640]],
  mic: [[[2], ['translateY(-1.6px)', 'translateY(.5px)'], 640]], speaker: [[[1], ['translateX(1.4px)'], 520], [[2], ['translateX(1.8px)'], 520, 90]],
  more: [[[2], ['translateY(-2.4px)'], 460], [[0], ['translateY(-2.4px)'], 460, 80], [[1], ['translateY(-2.4px)'], 460, 160]],
  menu: [[[0], ['translateX(1.6px)'], 460], [[1], ['translateX(1.6px)'], 460, 60], [[2], ['translateX(1.6px)'], 460, 120]],
  bulb: nod, palette: whole('rotate(22deg)'), bolt: whole('translate(-.6px, 1.4px) scale(.94)', 'translateY(-1px) scale(1.06)'),
  thumbUp: whole('translateY(-1.6px) rotate(-12deg)'), thumbDown: whole('translateY(1.6px) rotate(-12deg)'), quiz: nod
};
/** Ogni altra icona: un respiro appena percettibile. */
export const DEFAULT_GESTURE = whole('scale(1.09)');
/** Segni di stato, non azioni: restano fermi. */
export const STILL = new Set(['chevron', 'grip', 'minus', 'check', 'stop']);
// #endregion

// #region Fotogrammi
const EASE = 'cubic-bezier(.45, 0, .2, 1)';

/** Un giro completo finisce dov'è cominciato: solo in quel caso l'ultima posa resta quella raggiunta. */
export function framesFor(poses: readonly string[], origin?: string): Keyframe[] {
  const turn = poses.length === 1 && /^rotate\(-?(90|360)deg\)$/u.test(poses[0]);
  return ['none', ...poses, ...(turn ? [] : ['none'])].map((transform) => ({ transform, easing: EASE, ...(origin ? { transformOrigin: origin } : {}) }));
}
// #endregion
