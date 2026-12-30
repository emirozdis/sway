const runtime = require("./runtime.cjs");
const { bandMeter } = require("./src/bands.mjs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const fs = require("node:fs");
const { mkdir, writeFile, readFile, rename, rm } = fs.promises;
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { DatabaseSync } = require("node:sqlite");
const { createHash } = require("node:crypto");
const audio = require("./native/engine.node");
const root =
  process.env.SWAY_TEST_CACHE || runtime.cache;
fs.mkdirSync(root, { recursive: true });
const db = new DatabaseSync(join(root, "library.sqlite"));
db.exec(
  "CREATE TABLE IF NOT EXISTS analysis(hash TEXT PRIMARY KEY, report TEXT)",
);
function directory(hash) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("Invalid track");
  return join(root, hash);
}
const jobs = new Map();
function once(key, fn) {
  if (!jobs.has(key))
    jobs.set(
      key,
      fn().finally(() => jobs.delete(key)),
    );
  return jobs.get(key);
}
// A missing decode during rehearsal belongs only to that rehearsal. Keep
// temporary files separate even when a live library job has the same hash.
let sandboxFiles;
async function discardSandbox() {
  audio("discardSandbox");
  const retired = sandboxFiles;
  sandboxFiles = undefined;
  if (!retired) return;
  await Promise.all([...retired.values()].map(async dir => {
    await jobs.get("decode" + dir)?.catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }));
}
async function prepare(data, sandbox = false) {
  const hash = createHash("sha256").update(data).digest("hex");
  let dir = directory(hash);
  if (sandbox) {
    if (!sandboxFiles) throw Error("Sandbox closed");
    if (!fs.statSync(join(dir, "main.pcm"), { throwIfNoEntry: false })?.size) {
      dir = sandboxFiles.get(hash) ?? fs.mkdtempSync(join(tmpdir(), "sway-preview-"));
      sandboxFiles.set(hash, dir);
    }
  }
  await once("decode" + dir, async () => {
    if (!sandbox) await mkdir(dir, { recursive: true });
    const raw = join(dir, "main.pcm");
    if (!fs.statSync(raw, { throwIfNoEntry: false })?.size) {
      const file = join(dir, "source");
      await writeFile(file, data);
      try {
        await run("ffmpeg", [
          "-nostdin",
          "-v",
          "error",
          "-y",
          "-i",
          file,
          "-map",
          "0:a:0",
          "-ac",
          "2",
          "-ar",
          "44100",
          "-f",
          "s16le",
          raw + ".tmp",
        ]);
        await rename(raw + ".tmp", raw);
      } finally {
        await rm(file, { force: true });
      }
    }
  });
  const raw = join(dir, "main.pcm");
  const len = fs.statSync(raw).size / 176400;
  if (!len) throw Error("Empty decoded file");
  const peaks = new Uint8Array(Math.ceil(len * 125));
  const { bands, measure } = bandMeter(peaks.length);
  const file = await fs.promises.open(raw, "r");
  let cursor = 0;
  try {
    for await (const chunk of file.createReadStream({
      highWaterMark: 262144,
    })) {
      for (let i = 0; i < chunk.length; i += 4) {
        const j = Math.floor((cursor++ * 125) / 44100);
        measure(j, chunk.readInt16LE(i) / 32768, 0);
        measure(j, chunk.readInt16LE(i + 2) / 32768, 1);
        peaks[j] = Math.max(
          peaks[j],
          Math.round(
            (Math.max(
              Math.abs(chunk.readInt16LE(i)),
              Math.abs(chunk.readInt16LE(i + 2)),
            ) *
              100) /
              32768,
          ),
        );
      }
    }
  } finally {
    await file.close();
  }
  return { hash, len, peaks, bands };
}
const { inspect } = require("./analysis-cache.cjs");
function readReport(hash) {
  const row = db.prepare("SELECT report FROM analysis WHERE hash=?").get(hash);
  let report;
  try {
    if (row) report = JSON.parse(row.report);
  } catch {}
  return report;
}
// Library display is independent of playback readiness and stem files.
function analysisSummary(hash) {
  const report = readReport(hash);
  if (!report) return null;
  const { bpm, key, energy, musical, strength, lufs, points } = report;
  return { bpm, key, energy, musical, strength, lufs, points: points ?? [] };
}
function cached(hash) {
  const dir = directory(hash);
  let report = readReport(hash);
  const partial = db
    .prepare("SELECT report FROM partial WHERE hash=?")
    .get(hash);
  if (partial) {
    try {
      report = JSON.parse(partial.report);
    } catch {}
  }
  return { report, missing: inspect(dir, report) };
}
function restoreAudio(hash) {
  const main = join(directory(hash), "main.pcm");
  if (!fs.statSync(main, { throwIfNoEntry: false })?.size) return null;
  const { report, missing } = cached(hash);
  return {
    stemsReady: !missing.includes("stems"),
    analysis: missing.length ? undefined : report,
  };
}
function complete(hash) {
  return !cached(hash).missing.length;
}
const { runWorker } = require("./analysis-worker.cjs");
const { createQueue } = require("./analysis-queue.cjs");
let decks = [];
const previews = new Map(),
  generations = new Map();
const priority = (hash) => (decks.includes(hash) ? 1 : 0);
const separate = createQueue(priority),
  details = createQueue(priority),
  transcribe = createQueue(priority);
db.exec(
  "CREATE TABLE IF NOT EXISTS partial(hash TEXT PRIMARY KEY, report TEXT)",
);

function positions(hash) {
  if (!decks.includes(hash)) return [];
  const state = audio("state");
  return decks.flatMap((h, i) =>
    h === hash ? [state.readDoubleLE(8 * i)] : [],
  );
}

function publish(dir, temp) {
  const bytes = fs.statSync(join(dir, "main.pcm")).size;
  const names = ["0.pcm", "1.pcm", "2.pcm", "3.pcm"];
  for (const name of names)
    if (!bytes || fs.statSync(join(temp, name)).size !== bytes)
      throw Error("Incomplete stem cache");
  // No IPC can observe the intermediate renames. A crash leaves a repair flag.
  const marker = join(dir, "publishing");
  fs.writeFileSync(marker, "");
  for (const name of names) fs.renameSync(join(temp, name), join(dir, name));
  fs.unlinkSync(marker);
}

async function renderStems(hash, temp, update, preview) {
  const dir = directory(hash);
  update(10, "Separating stems");
  try {
    for (;;) {
      const result = await separate(hash, () =>
        runWorker(temp, update, "step", positions(hash)),
      );
      if (result.done) break;
      const ranges = result.ranges;
      if (preview)
        previews.set(hash, { path: join(temp, "preview.f32"), ranges });
      update(
        10 + Math.floor(result.fraction * 52),
        "Separating stems · " + result.device.toUpperCase(),
        preview ? { ranges } : {},
      );
    }
    publish(dir, temp);
    generations.set(hash, 1 + (generations.get(hash) || 0));
  } finally {
    previews.delete(hash);
  }
  update(62, "Stems ready", { stemsReady: true, ranges: [] });
  await rm(join(temp, "preview.f32"), { force: true });
}

function analyze(hash, force = false, notify = () => {}) {
  const dir = directory(hash);
  const cache = cached(hash);
  if (!force && !cache.missing.length) return cache.report;
  return once("analysis" + hash, async () => {
    const temp = await fs.promises.mkdtemp(join(dir, "job-"));
    const missing = force ? inspect(dir, null).concat("stems") : cache.missing;
    const report = force ? {} : cache.report || {};
    const savePartial = (data) =>
      db
        .prepare("INSERT OR REPLACE INTO partial VALUES (?,?)")
        .run(hash, JSON.stringify(data));
    let last = 0;
    const update = (percent, stage, extra = {}) => {
      last = Math.max(last, percent);
      notify({ hash, percent: last, stage, ...extra });
    };
    try {
      const ready = !cache.missing.includes("stems");
      update(1, "Preparing audio", { stemsReady: ready });
      const tasks = [];
      if (missing.includes("key") || missing.includes("loudness")) {
        update(3, "Key & loudness");
        tasks.push(
          details(hash, async () => {
            const basic = await runWorker(temp, update, "basics");
            Object.assign(report, basic);
            if (!force) savePartial(report);
            update(
              last,
              last >= 10 && last < 62
                ? "Separating stems"
                : "Key & loudness ready",
              { basic },
            );
          }),
        );
      }
      if (missing.includes("stems"))
        tasks.push(renderStems(hash, temp, update, !ready));
      // Keep the scratch directory alive until both lanes release it.
      const failure = (await Promise.allSettled(tasks)).find(
        (r) => r.status === "rejected",
      );
      if (failure) throw failure.reason;
      const remaining = missing.filter(
        (k) => !["stems", "key", "loudness"].includes(k),
      );
      let result = report;
      if (remaining.length) {
        update(63, "Waiting for detailed analysis");
        await writeFile(
          join(temp, "repair.json"),
          JSON.stringify({ report, missing: remaining }),
        );
        await details(hash, () => runWorker(temp, update));
        result = JSON.parse(await readFile(join(temp, "report.json"), "utf8"));
      }
      update(99, "Saving analysis");
      db.prepare("INSERT OR REPLACE INTO analysis VALUES (?,?)").run(
        hash,
        JSON.stringify(result),
      );
      db.prepare("DELETE FROM partial WHERE hash=?").run(hash);
      return result;
    } catch (error) {
      if (!force && fs.existsSync(join(temp, "report.json"))) {
        try {
          savePartial(
            JSON.parse(await readFile(join(temp, "report.json"), "utf8")),
          );
        } catch {}
      }
      update(last, "Analysis failed", { ranges: [] });
      throw error;
    } finally {
      await rm(temp, { force: true, recursive: true });
    }
  });
}
// Keep word timing separate from the existing analysis report so old caches
// can be upgraded using their saved vocal stem, without separating audio again.
async function wordLyrics(hash, force = false) {
  const dir = directory(hash);
  const file = join(dir, "word-lyrics-v1.json");
  if (!force) {
    try {
      const saved = JSON.parse(await readFile(file, "utf8"));
      if (saved.version === 1 && Array.isArray(saved.words)) return saved.words;
    } catch {}
  }
  return once("wordLyrics" + hash, () => {
    return transcribe(hash, async () => {
      const vocal = join(dir, "0.pcm");
      if (!fs.statSync(vocal, { throwIfNoEntry: false })?.size)
        throw Error("Vocal stem unavailable");
      const { stdout } = await run(
        runtime.python,
        [join(__dirname, "word-lyrics.py"), vocal],
        { maxBuffer: 8 * 1024 * 1024, timeout: 30 * 60 * 1000 },
      );
      const result = JSON.parse(stdout);
      if (result.version !== 1 || !Array.isArray(result.words))
        throw Error("Invalid word timing");
      await writeFile(file + ".tmp", JSON.stringify(result));
      await rename(file + ".tmp", file);
      return result.words;
    });
  });
}
function packet(values, n) {
  if (
    values.length !== n ||
    !values.every((x) => Number.isFinite(x) && Math.abs(x) < 1e9)
  )
    throw Error("Invalid controls");
  return Buffer.from(Float64Array.from(values).buffer);
}
function readMeters(command) {
  const b = audio(command);
  return Array.from({ length: 8 }, (_, i) => b.readDoubleLE(i * 8));
}
function state(sandbox = false) {
  const live = readMeters("state");
  return sandbox ? [...readMeters("sandboxState"), ...live] : live;
}
function configure({ values, paths, launch = [0, 0], sandbox = false }) {
  if (sandbox) sandboxFiles ??= new Map();
  const dirs = paths.map(h =>
    h ? (sandbox && sandboxFiles.get(h)) || directory(h) : "",
  );
  const active = paths.map((h) => previews.get(h));
  const info = paths.flatMap((h, i) => {
    const ranges = active[i]?.ranges || [];
    return [generations.get(h) || 0, ranges.length, ...ranges.flat()];
  });
  audio(
    sandbox ? "sandbox" : "set",
    Buffer.concat([packet(values, 42), packet(launch, 2)]),
    dirs[0],
    dirs[1],
    active[0]?.path || "",
    active[1]?.path || "",
    packet(info, info.length),
  );
  if (!sandbox) decks = paths.slice();
}
function wav(path) {
  const file = fs.openSync(path, "w");
  let bytes = 0;
  fs.writeSync(file, Buffer.alloc(44));
  return {
    append(b) {
      if (bytes + b.length > 4294967200) throw Error("WAV size limit reached");
      fs.writeSync(file, b);
      bytes += b.length;
    },
    close() {
      const header = Buffer.alloc(44);
      header.write("RIFF");
      header.writeUInt32LE(bytes + 36, 4);
      header.write("WAVEfmt ", 8);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(2, 22);
      header.writeUInt32LE(44100, 24);
      header.writeUInt32LE(176400, 28);
      header.writeUInt16LE(4, 32);
      header.writeUInt16LE(16, 34);
      header.write("data", 36);
      header.writeUInt32LE(bytes, 40);
      fs.writeSync(file, header, 0, 44, 0);
      fs.closeSync(file);
    },
  };
}
module.exports = {
  wordLyrics,
  analysisSummary,
  complete,
  restoreAudio,
  prepare,
  analyze,
  configure,
  discardSandbox,
  state,
  audio,
  wav,
  directory,
};
