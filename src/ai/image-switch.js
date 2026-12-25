/**
 * @module ai/image-switch
 * @description Interruttore delle immagini: scelta esplicita del proprietario, altrimenti seguono il motore AI.
 *
 * La scelta vale fino al prossimo avvio del PC (che riparte a riposo) e sopravvive ai riavvii del solo server.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

class ImageSwitch {
  constructor({ filePath = '', follows = () => true, bootTimeMs = Date.now() - os.uptime() * 1000, now = () => Date.now() } = {}) {
    this.filePath = filePath;
    this.follows = follows;
    this.now = now;
    this.choice = null;
    try {
      const saved = filePath ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : null;
      if (typeof saved?.on === 'boolean' && Number(saved.at) >= bootTimeMs) this.choice = saved.on;
    } catch { /* Nessuna scelta salvata. */ }
  }

  get on() { return this.choice === null ? Boolean(this.follows()) : this.choice; }

  /** true o false = scelta esplicita; null = seguono il motore AI. */
  choose(value) {
    this.choice = typeof value === 'boolean' ? value : null;
    if (!this.filePath) return;
    if (this.choice === null) { fs.rmSync(this.filePath, { force: true }); return; }
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify({ on: this.choice, at: this.now() }));
  }
}

module.exports = { ImageSwitch };