const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('idealDesktop', {
  isElectron: true,
  signInWithGoogle: () => ipcRenderer.invoke('ideal:google-signin'),
});
