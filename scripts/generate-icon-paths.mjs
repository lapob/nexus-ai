#!/usr/bin/env node
/**
 * Compila le icone Lucide (ISC) usate dall'app in un solo tracciato SVG ciascuna: stessa geometria del set,
 * nessun componente o runtime nel bundle. Cerchi, rettangoli, linee e poligoni diventano comandi di path
 * equivalenti; il tratto lo applica chi disegna. Control, sul telefono e al polso, usa le stesse forme.
 *
 *   npm run icons:generate          rigenera web/src/icon-paths.ts e NexusSymbolPaths.java
 *   npm run icons:generate -- --check   fallisce se i file non sono aggiornati
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons');
const TARGET = path.join(ROOT, 'web', 'src', 'icon-paths.ts');
const CONTROL_TARGET = path.join(ROOT, 'android', 'shared-motion', 'src', 'main', 'java', 'local', 'nexus', 'motion', 'NexusSymbolPaths.java');

/** Nome stabile nell'app → nome del file Lucide. */
export const ICON_MAP = Object.freeze({
  plus: 'plus', user: 'user', more: 'ellipsis', menu: 'menu', command: 'command', arrow: 'arrow-up', stop: 'square', bolt: 'zap',
  sparkles: 'sparkles', search: 'search', trash: 'trash-2', copy: 'copy', check: 'check', retry: 'rotate-ccw', close: 'x',
  sliders: 'sliders-horizontal', classic: 'monitor', mic: 'mic', speaker: 'volume-2', paperclip: 'paperclip', file: 'file',
  image: 'image', sidebar: 'panel-left', down: 'arrow-down', wave: 'audio-lines', thumbUp: 'thumbs-up', thumbDown: 'thumbs-down',
  pin: 'pin', maximize: 'maximize-2', prev: 'chevron-left', next: 'chevron-right', phone: 'smartphone', tablet: 'tablet',
  pencil: 'pencil', download: 'download', branch: 'git-branch', forward: 'chevrons-right', focus: 'focus', keyboard: 'keyboard',
  pen: 'pen-line', book: 'book-open', code: 'code-xml', calendar: 'calendar', chart: 'chart-line', bulb: 'lightbulb',
  shuffle: 'shuffle', slash: 'square-slash', globe: 'globe', translate: 'languages', mail: 'mail', list: 'list', scale: 'scale',
  wand: 'wand-sparkles', quiz: 'circle-help', clock: 'clock', chevron: 'chevron-down', chevrons: 'chevrons-up-down',
  folder: 'folder', folderPlus: 'folder-plus', back: 'arrow-left', panel: 'panel-right', memory: 'bookmark-check', undo: 'undo-2',
  eye: 'eye', upload: 'upload', wrap: 'wrap-text', shield: 'shield-check', alert: 'triangle-alert', chat: 'message-circle',
  compose: 'square-pen', columns: 'columns-2', stack: 'layers', info: 'info', palette: 'palette', grip: 'grip-vertical', board: 'workflow', minus: 'minus', cloud: 'cloud'
});

/** Segno di Control → file Lucide: la stessa famiglia di web e desktop. */
export const CONTROL_MAP = Object.freeze({
  apps: 'layout-grid', dashboard: 'layout-dashboard', system: 'cpu', services: 'layers', bell: 'bell', shield: 'shield-check', warning: 'triangle-alert', ok: 'circle-check',
  power: 'power', energy: 'zap', restart: 'rotate-cw', stop: 'square', 'close-app': 'x', front: 'square-arrow-up', tuck: 'square-arrow-down', 'desk-clear': 'panel-bottom-close', 'desk-back': 'panel-bottom-open',
  search: 'search', look: 'eye', pin: 'pin', tune: 'sliders-horizontal', timer: 'timer', mic: 'mic', voice: 'audio-lines', volume: 'volume-2', people: 'users', person: 'user',
  folder: 'folder', 'folder-open': 'folder-open', note: 'file-text', 'send-file': 'file-up', image: 'image', video: 'clapperboard', code: 'code-xml', terminal: 'square-terminal', chat: 'message-circle',
  browser: 'globe', game: 'gamepad-2', phone: 'smartphone', supremo: 'monitor', network: 'network', update: 'download', backup: 'database', disk: 'hard-drive', gpu: 'gpu', ram: 'memory-stick',
  heat: 'thermometer', load: 'gauge', pulse: 'activity', 'no-network': 'wifi-off', vpn: 'globe-lock', 'server-off': 'server-off', 'pc-off': 'monitor-off', 'phone-far': 'bluetooth-off', claude: 'sparkle', chrome: 'globe', brave: 'shield', vlc: 'circle-play', obs: 'video'
});

/** Segni che la famiglia non ha, disegnati con le stesse regole: griglia 24, solo tratto. */
const CONTROL_OWN = Object.freeze({
  away: 'M9.6 4.1L10.709 2.472a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v8.2M6.6 5.99L3.709 8.472A2 2 0 0 0 3 10v9a2 2 0 0 0 2 2h14a2 2 0 0 0 1.4 -.57M2.5 2.5l19 19',
  take: 'M9 4.5H7a2 2 0 0 0 -2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-13a2 2 0 0 0 -2 -2h-2M9.5 2.5h5a.5 .5 0 0 1 .5 .5v3a.5 .5 0 0 1 -.5 .5h-5a.5 .5 0 0 1 -.5 -.5v-3a.5 .5 0 0 1 .5 -.5zM12 10.5v6.5M9 14.2l3 3l3 -3',
  give: 'M9 4.5H7a2 2 0 0 0 -2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-13a2 2 0 0 0 -2 -2h-2M9.5 2.5h5a.5 .5 0 0 1 .5 .5v3a.5 .5 0 0 1 -.5 .5h-5a.5 .5 0 0 1 -.5 -.5v-3a.5 .5 0 0 1 .5 -.5zM12 17.2v-6.5M9 13.7l3 -3l3 3'
});

/** Le parti chiuse di un'icona: ricevono un velo tenue del loro colore. Un giro completo vale anche senza Z. */
export const closedPart = (part) => /z\s*$/i.test(part) || /^M[\d.]+ [\d.]+a([\d.]+) ([\d.]+) 0 1 0 [\d.]+ 0a\1 \2 0 1 0 -[\d.]+ 0$/.test(part.trim());

const n = (value) => {
  const text = String(Math.round(Number(value) * 1000) / 1000);
  return text.startsWith('0.') ? text.slice(1) : text.startsWith('-0.') ? `-${text.slice(2)}` : text;
};

const NUMBER = /^[\s,]*(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i;

/**
 * Un tracciato autonomo può iniziare con `m` relativo (vale come assoluto); unito ad altri lo diventerebbe davvero
 * relativo al punto precedente. Qui diventa `M` assoluto e le coppie implicite che seguono restano `l` relative.
 */
export function absoluteStart(d) {
  const text = String(d).trim();
  if (!text.startsWith('m')) return text;
  let rest = text.slice(1);
  const x = NUMBER.exec(rest); rest = rest.slice(x[0].length);
  const y = NUMBER.exec(rest); rest = rest.slice(y[0].length);
  return `M${x[1]} ${y[1]}${NUMBER.test(rest) ? `l${rest.replace(/^[\s,]+/, '')}` : rest}`;
}

/** Un elemento SVG di Lucide → comandi di path con la stessa forma. */
export function elementToPath(tag, a) {
  switch (tag) {
    case 'path': return absoluteStart(a.d);
    case 'line': return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
    case 'polyline':
    case 'polygon': {
      const p = String(a.points).trim().split(/[\s,]+/).map(Number);
      let d = `M${n(p[0])} ${n(p[1])}`;
      for (let i = 2; i < p.length; i += 2) d += `L${n(p[i])} ${n(p[i + 1])}`;
      return tag === 'polygon' ? `${d}Z` : d;
    }
    case 'circle': {
      const { cx, cy, r } = { cx: +a.cx, cy: +a.cy, r: +a.r };
      return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
    }
    case 'ellipse': {
      const { cx, cy, rx, ry } = { cx: +a.cx, cy: +a.cy, rx: +a.rx, ry: +a.ry };
      return `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0`;
    }
    case 'rect': {
      const x = +(a.x || 0), y = +(a.y || 0), w = +a.width, h = +a.height;
      const rx = Math.min(+(a.rx ?? a.ry ?? 0), w / 2), ry = Math.min(+(a.ry ?? a.rx ?? 0), h / 2);
      if (!rx || !ry) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
      const arc = (dx, dy) => `a${n(rx)} ${n(ry)} 0 0 1 ${n(dx)} ${n(dy)}`;
      return `M${n(x + rx)} ${n(y)}h${n(w - 2 * rx)}${arc(rx, ry)}v${n(h - 2 * ry)}${arc(-rx, ry)}h${n(-(w - 2 * rx))}${arc(-rx, -ry)}v${n(-(h - 2 * ry))}${arc(rx, -ry)}Z`;
    }
    default: throw new Error(`Elemento SVG non gestito: ${tag}`);
  }
}

/** Geometria di un'icona; i nomi storici (alias come trash-2 → trash) si seguono fino al file vero. */
async function iconNodes(file, depth = 0) {
  const target = path.join(SOURCE, `${file}.mjs`);
  if (depth > 3 || !fs.existsSync(target)) return null;
  const module = await import(pathToFileURL(target).href).catch(() => null);
  if (Array.isArray(module?.__iconData?.node)) return module.__iconData.node;
  const alias = /from '\.\/([a-z0-9-]+)\.mjs'/.exec(fs.readFileSync(target, 'utf8'))?.[1];
  return alias ? iconNodes(alias, depth + 1) : null;
}

async function iconPath(file) {
  const nodes = await iconNodes(file);
  if (!Array.isArray(nodes)) throw new Error(`Icona Lucide mancante: ${file}`);
  return nodes.map(([tag, attributes]) => elementToPath(tag, attributes)).join('');
}

const lucideVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'lucide-react', 'package.json'), 'utf8')).version;

export async function buildControlSource() {
  const icons = { ...CONTROL_OWN };
  for (const [name, file] of Object.entries(CONTROL_MAP)) icons[name] = await iconPath(file);
  const names = Object.keys(icons).sort(), cases = (pick) => names.map((name) => [name, pick(icons[name])]).filter(([, d]) => d).map(([name, d]) => `            case "${name}": return "${d}";`).join('\n');
  return `// GENERATO da scripts/generate-icon-paths.mjs: icone Lucide ${lucideVersion()} (ISC, © Lucide Contributors), licenza inclusa in Control. Non modificare a mano.
package local.nexus.motion;

public final class NexusSymbolPaths {
    private NexusSymbolPaths() {}

    /** Tratti su griglia 24. */
    public static String path(String name) {
        switch (name) {
${cases((d) => d)}
            default: return path("apps");
        }
    }

    /** Le sole parti chiuse, per il velo di colore sotto i tratti; vuoto se non ce ne sono. */
    public static String body(String name) {
        switch (name) {
${cases((d) => d.split(/(?=M)/).filter(closedPart).join(''))}
            default: return "";
        }
    }
}
`;
}

export async function buildIconSource() {
  const lines = [];
  for (const [name, file] of Object.entries(ICON_MAP)) {
    lines.push(`  ${name}: '${await iconPath(file)}',`);
  }
  return `/**
 * @module web/icon-paths
 * @description GENERATO da scripts/generate-icon-paths.mjs: icone Lucide ${lucideVersion()} (ISC, © Lucide Contributors),
 * un tracciato per icona. Non modificare a mano: aggiorna ICON_MAP nello script e rigenera.
 */
export const ICON_PATHS = {
${lines.join('\n')}
} as const;
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [target, next] of [[TARGET, await buildIconSource()], [CONTROL_TARGET, await buildControlSource()]]) {
    const name = path.relative(ROOT, target);
    if (process.argv.includes('--check')) {
      if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== next) { console.error(`${name} non è aggiornato: npm run icons:generate`); process.exit(1); }
    } else fs.writeFileSync(target, next);
  }
  console.log(`Icone aggiornate: ${Object.keys(ICON_MAP).length} per web e desktop, ${Object.keys(CONTROL_MAP).length + Object.keys(CONTROL_OWN).length} per Control.`);
}
