const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  start: () => ipcRenderer.send('studio:start'),
  saveVideo: bytes => ipcRenderer.invoke('studio:save-video', bytes)
});
