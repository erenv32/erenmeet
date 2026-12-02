const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("birlikteMasaustu", {
  kaynaklar: () => ipcRenderer.invoke("kaynaklar"),
  sec: (id, sesli) => ipcRenderer.invoke("sec", id, sesli),
  // Bas-Konuş: global tuş (uygulama arka plandayken de çalışır).
  basKonusAyarla: (ayar) => ipcRenderer.invoke("bas:ayarla", ayar),
  basKonusTusAta: () => ipcRenderer.invoke("bas:tusAta"),
  basKonusDinle: (cb) => ipcRenderer.on("bas:durum", (_e, basili) => cb(!!basili)),
});
