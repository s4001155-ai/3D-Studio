const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  start: () => ipcRenderer.send('studio:start'),
  saveVideo: bytes => ipcRenderer.invoke('studio:save-video', bytes),
  describeCable: description => ipcRenderer.invoke('studio:describe-cable', description),
  describeObject: (description, requestId = 0) => ipcRenderer.invoke('studio:describe-object', description, requestId),
  cancelObjectDescription: (requestId = 0) => ipcRenderer.invoke('studio:cancel-object-description', requestId)
});
