const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("birlikteMasaustu", {
  kaynaklar: () => ipcRenderer.invoke("kaynaklar"),
  sec: (id, sesli) => ipcRenderer.invoke("sec", id, sesli),
});
