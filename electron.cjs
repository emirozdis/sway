const { app, BrowserWindow } = require("electron");
const { ipcMain, dialog, session } = require("electron");
// Finder launches have a minimal PATH and the app bundle is read-only.
process.env.PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin"].join(":");
if (app.isPackaged) process.env.SWAY_HOME = app.getPath("userData");
const { audio, state, configure, discardSandbox, prepare, complete, analysisSummary, restoreAudio, analyze, wordLyrics, wav } = require("./backend.cjs");
const origin = "http://127.0.0.1:4175";
let writer, timer, recordError;
function finish() {
  clearInterval(timer);
  if (writer) {
    const out = writer;
    writer = null;
    try {
      out.append(audio("finish"));
    } finally {
      out.close();
    }
  }
}
async function save(defaultPath) {
  const { filePath } = await dialog.showSaveDialog({
    defaultPath,
    filters: [{ name: "Wave audio", extensions: ["wav"] }],
  });
  return filePath;
}
const actions = {
  prepare,
  complete,
  analysisSummary,
  restoreAudio,
  wordLyrics,
  analyze: (hash, force) =>
    analyze(hash, force, (progress) => {
      for (const win of BrowserWindow.getAllWindows()) {
        const page = win.webContents;
        if (!page.isDestroyed() && page.getURL() === origin + "/")
          page.send("sway:analysis-progress", progress);
      }
    }),
  configure,
  devices: () => audio("devices"),
  output: (master, cue) =>
    master ? audio("start", master, cue) : audio("stop"),
  state,
  discardSandbox,
  async record() {
    if (recordError) {
      const error = recordError;
      recordError = null;
      throw error;
    }
    if (writer) {
      finish();
      return false;
    }
    const path = await save("Sway Recording.wav");
    if (!path) return false;
    writer = wav(path);
    audio("record");
    timer = setInterval(() => {
      try {
        writer.append(audio("drain"));
      } catch (e) {
        recordError = e;
        try {
          finish();
        } catch {}
      }
    }, 200);
    return true;
  },
};
for (const [name, action] of Object.entries(actions))
  ipcMain.handle("sway:" + name, (e, ...args) => {
    if (e.senderFrame.url !== origin + "/")
      throw Error("Invalid studio origin");
    return action(...args);
  });
app.on("before-quit", () => {
  try {
    finish();
  } finally {
    audio("stop");
  }
});

function openStudio() {
  const allowed = (w, p) =>
    ["midi", "midiSysex"].includes(p) && w?.getURL() === origin + "/";
  session.defaultSession.setPermissionCheckHandler(allowed);
  session.defaultSession.setPermissionRequestHandler((w, p, cb) =>
    cb(allowed(w, p)),
  );

  const win = new BrowserWindow({
    width: 1480,
    webPreferences: {
      preload: require.resolve("./preload.cjs"),
      backgroundThrottling: false,
    },
    height: 960,
    minWidth: 1024,
    minHeight: 720,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    backgroundColor: "#090909",
  });
  const clearPreview = () => void discardSandbox().catch(console.error);
  win.webContents.on("did-start-loading", clearPreview);
  win.webContents.on("render-process-gone", clearPreview);
  win.on("closed", clearPreview);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(url)) {
      void require("electron").shell.openExternal(url).catch(console.error);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadURL("http://127.0.0.1:4175");
}
app
  .whenReady()
  .then(async () =>
    (await import("./server.mjs")).serve(4175).once("listening", openStudio),
  );
app.on("window-all-closed", () => app.quit());
app.on("before-quit", require("./analysis-worker.cjs").stopWorker);
