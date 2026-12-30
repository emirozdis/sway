const { contextBridge, ipcRenderer } = require("electron");
const api = {};
for (const action of [
  "prepare",
  "complete",
  "analysisSummary",
  "restoreAudio",
  "analyze",
  "wordLyrics",
  "configure",
  "discardSandbox",
  "devices",
  "output",
  "state",
  "record",
])
  api[action] = (...args) => ipcRenderer.invoke("sway:" + action, ...args);
api.onAnalysisProgress = (callback) => {
  const listener = (_, progress) => callback(progress);
  ipcRenderer.on("sway:analysis-progress", listener);
  return () => ipcRenderer.removeListener("sway:analysis-progress", listener);
};
contextBridge.exposeInMainWorld("studio", api);
