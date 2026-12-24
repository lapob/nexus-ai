/**
 * @module remote/music-pass
 * @description Accesso ospite a tempo: un solo collegamento, creato dal proprietario in Control, che permette musica e
 * volume e nient'altro. Vive in memoria: scade da solo, si toglie quando si vuole e decade se il server riparte.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PAGE_PATH = '/musica';
const API_PATH = '/api/musica';
const DURATIONS = Object.freeze([60, 240, 720]);
const OPERATIONS = new Set(['status', 'toggle', 'next', 'previous', 'volume', 'mute']);
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PAGE = fs.readFileSync(path.join(__dirname, 'music-page.html'), 'utf8');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
const failure = (message, code, status = 400) => Object.assign(new Error(message), { code, status });

function createMusicPass({ now = Date.now } = {}) {
  let pass = null;
  const live = () => {
    if (pass && pass.until <= now()) pass = null;
    return pass;
  };

  return {
    /** Un collegamento nuovo prende il posto del precedente, che smette subito di valere. */
    create({ minutes, deviceId }) {
      if (!DURATIONS.includes(minutes)) throw failure('Durata non valida.', 'MUSIC_PASS_INVALID');
      const token = crypto.randomBytes(32).toString('base64url');
      pass = { hash: digest(token), until: now() + minutes * 60_000, deviceId: String(deviceId || ''), usedAt: 0 };
      return { token, until: pass.until };
    },
    /** Restituisce la scadenza se il codice è quello in vigore; `first` segna il primo uso. */
    open(token) {
      const current = live();
      if (!current || !TOKEN.test(String(token || '')) || !crypto.timingSafeEqual(current.hash, digest(token))) return null;
      const first = !current.usedAt;
      current.usedAt = now();
      return { until: current.until, first, valid: () => live() === current };
    },
    revoke(deviceId) {
      if (!live() || (deviceId !== undefined && pass.deviceId !== String(deviceId))) return false;
      pass = null;
      return true;
    },
    status() {
      const current = live();
      return current ? { active: true, until: current.until, usedAt: current.usedAt } : { active: false };
    }
  };
}

/** Solo i comandi dell'ospite, con il valore che serve; uscite audio e copertine restano al proprietario. */
function guestCommand(body) {
  const op = String(body?.op || 'status');
  if (!OPERATIONS.has(op)) throw failure('Comando non consentito.', 'MUSIC_COMMAND_INVALID');
  return op === 'volume' || op === 'mute' ? { op, value: body.value } : { op };
}

/** Ciò che l'ospite vede: brano e volume. Nessun nome di dispositivo o di uscita audio. */
function guestState(state, until) {
  const playing = state?.playing;
  return {
    available: state?.available === true, volume: Number(state?.volume) || 0, muted: state?.muted === true, until,
    playing: playing ? { title: playing.title, artist: playing.artist, active: playing.active, next: playing.next, previous: playing.previous } : null
  };
}

/** Quadratini del codice QR, una riga per stringa: il telefono li disegna senza librerie. */
function qrRows(text) {
  const { modules } = require('qrcode').create(text, { errorCorrectionLevel: 'M' });
  return Array.from({ length: modules.size }, (_, row) => Array.from({ length: modules.size }, (_, column) => (modules.get(row, column) ? '1' : '0')).join(''));
}

module.exports = { createMusicPass, guestCommand, guestState, qrRows, PAGE, PAGE_PATH, API_PATH, DURATIONS };
