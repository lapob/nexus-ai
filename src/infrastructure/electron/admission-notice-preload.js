/**
 * @module infrastructure/electron/admission-notice-preload
 * @description Ponte minimo della scheda di ammissione: riceve nome e numero, invia soltanto sì o no.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexusAdmission', Object.freeze({
  decide: (id, allow) => ipcRenderer.send('nexus:admission-decide', { id: String(id), allow: allow === true }),
  onRequest: (listener) => {
    if (typeof listener === 'function') ipcRenderer.on('nexus:admission-request', (_event, value) => listener({ id: String(value?.id || ''), name: String(value?.name || ''), code: String(value?.code || '') }));
  }
}));
