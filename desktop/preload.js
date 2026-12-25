const { contextBridge, ipcRenderer } = require('electron');

/** What the page may ask of the app. Matches DesktopApp in reach/src/lib/device.ts. */
contextBridge.exposeInMainWorld('sparkDesktop', {
  badge: (n) => ipcRenderer.send('badge', n),
  alerts: (on) => ipcRenderer.invoke('alerts', on),
  onOpen: (open) => {
    const listen = (_e, url) => open(url);
    ipcRenderer.on('open', listen);
    return () => ipcRenderer.removeListener('open', listen);
  },
});
