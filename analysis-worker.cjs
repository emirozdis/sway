const runtime = require("./runtime.cjs");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { join } = require("node:path");

// One resident model per lane. Only the separator yields at chunk boundaries.
const workers = new Map();
function stopWorker() {
  for (const worker of workers.values()) worker.close();
}

function start(lane) {
  const child = spawn(
    runtime.python,
    [join(__dirname, "analyze.py"), "--worker"],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let active,
    idle,
    diagnostic = "";
  const handles = [child, child.stdin, child.stderr];
  function close(error = new Error("Analysis stopped")) {
    clearTimeout(idle);
    if (workers.get(lane) === api) workers.delete(lane);
    active?.reject(error);
    active = undefined;
    if (child.exitCode === null && !child.killed) child.kill();
  }

  function run(folder, update, stage, positions) {
    if (active) throw new Error("Analysis worker is busy");
    clearTimeout(idle);
    handles.forEach((h) => h.ref());
    diagnostic = "";
    return new Promise((resolve, reject) => {
      active = { resolve, reject, update };
      child.stdin.write(JSON.stringify({ folder, stage, positions }) + "\n");
    });
  }
  const api = { close, run };
  child.on("error", close);
  child.stdin.on("error", close);
  child.on("close", (code, signal) =>
    close(
      new Error(
        "Analysis worker exited (" + (signal || code) + ") " + diagnostic,
      ),
    ),
  );
  createInterface({ input: child.stderr }).on("line", (line) => {
    if (!active) return;
    try {
      const message = /^SWAY_(ERROR|DONE) (.*)$/.exec(line);
      if (message) {
        const value = JSON.parse(message[2]);
        if (message[1] === "ERROR") active.reject(new Error(value));
        else active.resolve(value);
        active = undefined;
        idle = setTimeout(close, 60000);
        idle.unref();
        handles.forEach((h) => h.unref());
        return;
      }
      if (
        line.startsWith("Stem acceleration failed") ||
        line.startsWith("Core ML unavailable")
      )
        console.warn(line);
      const marker = /^SWAY (\d+) (.+)$/.exec(line);
      if (marker) active.update(Number(marker[1]), marker[2]);
      else diagnostic = (diagnostic + "\n" + line).slice(-1500);
    } catch (error) {
      close(error);
    }
  });
  return api;
}
function runWorker(folder, update, stage = "full", positions = []) {
  const lane = stage === "step" ? "separator" : "details";
  if (!workers.has(lane)) workers.set(lane, start(lane));
  return workers.get(lane).run(folder, update, stage, positions);
}
module.exports = { runWorker, stopWorker };
