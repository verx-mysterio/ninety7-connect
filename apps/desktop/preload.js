const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ninety7Desktop", {
  isNativeDesktop: true,
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke("desktop:get-config"),
  setServerUrl: (url) => ipcRenderer.invoke("desktop:set-server-url", url),
  retryLoad: () => ipcRenderer.invoke("desktop:retry-load"),
});
