/**
 * @module infrastructure/electron/quick-bar-preload
 * @description Ponte minimo della barra rapida: invio del testo (con le sole scelte «allega lo schermo» e «usa la selezione») e chiusura.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexusQuickBar', Object.freeze({
  submit: (text, options = {}) => ipcRenderer.send('nexus:quick-bar-submit', String(text || '').slice(0, 4000), { screen: options?.screen === true, selection: options?.selection === true }),
  close: () => ipcRenderer.send('nexus:quick-bar-close'),
  onShow: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, payload) => listener({ preview: String(payload?.preview || '').slice(0, 400), length: Number(payload?.length) || 0, missing: payload?.missing === true });
    ipcRenderer.on('nexus:quick-bar-show', handler);
    return () => ipcRenderer.removeListener('nexus:quick-bar-show', handler);
  }
}));
