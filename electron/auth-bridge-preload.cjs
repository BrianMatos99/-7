const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('idealAuthBridge', {
  complete: (payload) => ipcRenderer.send('ideal:google-auth-complete', payload),
  fail: (message) => ipcRenderer.send('ideal:google-auth-fail', message),
});
