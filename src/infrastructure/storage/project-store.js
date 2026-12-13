/**
 * @module infrastructure/storage/project-store
 * @description Progetti (come in Claude) salvati sul server: nome, istruzioni, file di testo e chat che ne fanno
 * parte. Li usano l'app desktop (su disco, via IPC) e la web app collegata (sul tuo server, via gateway): gli
 * stessi progetti su ogni dispositivo autorizzato. Limiti rigidi su numero e dimensioni, nessun file binario.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { closeDatabase, configureDatabase } = require('./sqlite-durability');

const PROJECT_LIMITS = Object.freeze({ projects: 48, files: 20, fileChars: 200_000, totalChars: 600_000, instructions: 4_000, name: 60, conversations: 400 });
const ID = /^[A-Za-z0-9_-]{1,128}$/;

// #region 01 — Normalizzazione

/** Valida e ritaglia un progetto in ingresso; lancia per id o forma non validi. */
function normalizeProject(value = {}) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !ID.test(value.id)) throw new TypeError('Progetto non valido.');
  let total = 0;
  const files = [];
  for (const file of Array.isArray(value.files) ? value.files.slice(0, PROJECT_LIMITS.files) : []) {
    if (!file || typeof file.id !== 'string' || !ID.test(file.id) || typeof file.text !== 'string') continue;
    const text = file.text.replace(/\u0000/g, '').slice(0, PROJECT_LIMITS.fileChars);
    if (!text.trim() || total + text.length > PROJECT_LIMITS.totalChars) continue;
    total += text.length;
    files.push({ id: file.id, name: String(file.name || 'file').slice(0, 120), size: Math.max(0, Number(file.size) || text.length), text });
  }
  const conversations = [...new Set((Array.isArray(value.conversations) ? value.conversations : []).filter((id) => typeof id === 'string' && ID.test(id)))].slice(0, PROJECT_LIMITS.conversations);
  return {
    id: value.id,
    name: String(value.name || '').replace(/\s+/g, ' ').trim().slice(0, PROJECT_LIMITS.name) || 'Nuovo progetto',
    instructions: String(value.instructions || '').slice(0, PROJECT_LIMITS.instructions),
    files,
    conversations,
    createdAt: Number(value.createdAt) || Date.now(),
    updatedAt: Number(value.updatedAt) || Date.now()
  };
}

// #endregion
// #region 02 — Archivio

class ProjectStore {
  constructor({ filePath }) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const database = new DatabaseSync(filePath);
    try {
      configureDatabase(database, { foreignKeys: true });
      this.database = database;
      this.migrate();
    } catch (error) {
      try { database.close(); } catch { /* conserva l'errore di apertura originale */ }
      throw error;
    }
  }

  migrate() {
    const version = Number(this.database.prepare('PRAGMA user_version').get().user_version || 0);
    if (version < 1) {
      this.database.exec(`BEGIN;
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS projects_updated ON projects(updated_at DESC);
        PRAGMA user_version=1;
      COMMIT;`);
    }
  }

  list() {
    return this.database.prepare('SELECT payload FROM projects ORDER BY updated_at DESC LIMIT ?').all(PROJECT_LIMITS.projects).flatMap((row) => {
      // Una riga danneggiata non rende illeggibili gli altri progetti.
      try { return [normalizeProject(JSON.parse(row.payload))]; } catch { return []; }
    });
  }

  /** Salva (o aggiorna) un progetto. Una versione più vecchia di quella salvata non sovrascrive. */
  save(value) {
    const project = normalizeProject(value);
    const current = this.database.prepare('SELECT updated_at FROM projects WHERE id=?').get(project.id);
    if (current && Number(current.updated_at) > project.updatedAt) return { saved: false, project: this.get(project.id) };
    if (!current && this.database.prepare('SELECT COUNT(*) AS count FROM projects').get().count >= PROJECT_LIMITS.projects) {
      throw Object.assign(new Error(`Al massimo ${PROJECT_LIMITS.projects} progetti.`), { code: 'PROJECT_LIMIT' });
    }
    this.database.prepare(`INSERT INTO projects(id, updated_at, payload) VALUES(?,?,?)
      ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at, payload=excluded.payload`).run(project.id, project.updatedAt, JSON.stringify(project));
    return { saved: true, project };
  }

  get(id) {
    const row = this.database.prepare('SELECT payload FROM projects WHERE id=?').get(String(id).slice(0, 128));
    try { return row ? normalizeProject(JSON.parse(row.payload)) : null; } catch { return null; }
  }

  remove(id) {
    return this.database.prepare('DELETE FROM projects WHERE id=?').run(String(id).slice(0, 128)).changes > 0;
  }

  close() { closeDatabase(this.database); }
}

// #endregion

module.exports = { ProjectStore, normalizeProject, PROJECT_LIMITS };
