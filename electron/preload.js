'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// One narrow door into the main process. The renderer cannot reach Node or the network directly.
contextBridge.exposeInMainWorld('api', {
  invoke: (channel, payload) => ipcRenderer.invoke('invoke', channel, payload),
});
