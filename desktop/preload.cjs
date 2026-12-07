// Gives the Aero website (and only it) the address and pairing token of the engine running on
// this PC, so the page can connect without the user copying anything.
const { contextBridge, ipcRenderer } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--aero-site-origin='));
const siteOrigin = arg ? arg.slice('--aero-site-origin='.length) : '';

if (siteOrigin && window.location.origin === siteOrigin) {
  const cfg = ipcRenderer.sendSync('aero:config');
  if (cfg) contextBridge.exposeInMainWorld('aeroDesktop', Object.freeze(cfg));
}
