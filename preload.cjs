const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', { start: () => ipcRenderer.send('studio:start') });
