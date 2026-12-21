/**
 * @module infrastructure/electron/power-notice-preload
 * @description Ponte minimo dell'avviso di spegnimento sul PC: riceve azione e scadenza, invia soltanto «Annulla».
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexusPowerNotice', Object.freeze({
  cancel: () => ipcRenderer.send('nexus:power-notice-cancel'),
  onState: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, state) => listener({ action: state?.action === 'restart' ? 'restart' : 'shutdown', until: Number(state?.until) || 0 });
    ipcRenderer.on('nexus:power-notice-state', handler);
    return () => ipcRenderer.removeListener('nexus:power-notice-state', handler);
  }
}));
