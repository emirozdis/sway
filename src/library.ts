import {lookup} from "./lyrics";
import { idleAnalysisClock, nextIdleTrack } from "./idleAnalysis";
import { bandMeter, type Bands } from "./bands.mjs";
import { openDB } from "idb";
import { parseBlob } from "music-metadata";
import { audioDigest, copyRecording, LibraryCopyError } from "./libraryCopy";
import type { Download } from "./catalog";
import { set, get, toast, load, unloadTrack, withAnalysis, type Deck } from "./store";
import { trackNameFields, tracks, wave, type Analysis, type AnalysisSummary, type RecordData, type TrackName, type Track } from "./tracks";
export { tracks } from "./tracks";
const fallback =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#282828"/><circle cx="50" cy="50" r="46" fill="#111" stroke="#555"/><circle cx="50" cy="50" r="33" stroke="#333" fill="none"/><circle cx="50" cy="50" r="18" fill="#777"/><circle cx="50" cy="50" r="4"/></svg>',
  );
const db = openDB("sway.audio", 1, {
  upgrade(d) {
    d.createObjectStore("tracks", { autoIncrement: true }).createIndex(
      "identity",
      "identity",
      { unique: true },
    );
  },
});
type Decoded = { hash: string; len: number; bands: Bands; peaks: Uint8Array };
// Merge only the changed fields so analysis and note edits can finish in either order.
async function updateRecord(track: Track, changes: () => Partial<RecordData>) {
  const { id } = track;
  const tx = (await db).transaction("tracks", "readwrite");
  try {
    const row: RecordData | undefined = await tx.store.get(id + 1);
    if (!row || tracks[id] !== track || row.identity !== track.identity) return false;
    await tx.store.put({ ...row, ...changes() }, id + 1);
  } finally {
    // A failed request can also reject the transaction's completion promise.
    await tx.done;
  }
  return tracks[id] === track;
}
function saveMetadata(id: number) {
  const t = tracks[id];
  return updateRecord(t, () => {
    const { audioHash, summary, bpm, key, energy, estimated, len, bands } = t;
    return { audioHash, summary, bpm, key, energy, estimated, len, bands, peaks: wave[id] };
  });
}
async function saveTrackFields(
  track: Track,
  fields: Partial<Pick<Track, "note" | "title" | "artist" | "originalName">>,
) {
  if (!(await updateRecord(track, () => fields)))
    throw new Error("Track no longer in library");
  Object.assign(track, fields);
}

export async function saveTrackName(track: Track, draft: TrackName) {
  await saveTrackFields(track, trackNameFields(track, draft));
  refresh();
}

export async function saveTrackNote(track: Track, text: string) {
  await saveTrackFields(track, { note: text.trim() || undefined });
  set({ noteRevision: get().noteRevision + 1 });
}
function append(
  key: number,
  { file, peaks, cover, ...data }: RecordData,
  decoded?: Decoded,
) {
  const id = key - 1;
  tracks[id] = {
    ...data,
    id,
    url: URL.createObjectURL(file),
    art: cover ? URL.createObjectURL(cover) : fallback,
  };
  const track = tracks[id];
  if (track.summary) applySummary(track, track.summary);
  if (!track.bpm && peaks?.length) track.bpm = estimateTempo(peaks);
  // Share decoding and cache reads. A sandbox load only consumes the
  // result and never schedules analysis, lyric lookups or metadata writes.
  async function readAudio(active?: () => boolean) {
    if (!decoded && track.audioHash && track.bands) {
      const cached = await window.studio!.restoreAudio(track.audioHash);
      if (cached) return { hash: track.audioHash, ...cached };
    }
    if (decoded) return decoded;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (active && !active()) throw new Error("Sandbox closed");
    return window.studio!.prepare(bytes, !!active);
  }
  if (window.studio) track.previewAudio = async (active) => {
    const audio = await readAudio(active);
    if ("peaks" in audio) {
      const { hash, len, bands } = audio;
      return { hash, len, bands };
    }
    const preview = { ...track, ...audio };
    if (audio.analysis) applySummary(preview, audio.analysis);
    return preview;
  };
  let preparing: Promise<void> | undefined;
  function prepareTrack() {
    if (tracks[id] !== track || track.hash || preparing) return preparing;
    track.status = "Decoding";
    preparing = (async () => {
      const meta = await readAudio();
      if (tracks[id] !== track) return;
      track.hash = meta.hash;
      track.status = "";
      if ("peaks" in meta) {
        track.len = meta.len;
        wave[id] = meta.peaks;
        track.bands = meta.bands;
        track.audioHash = meta.hash;
      } else {
        track.stemsReady = meta.stemsReady;
        if (meta.analysis) {
          const needsSummary = !track.summary;
          applyAnalysis(id, meta.analysis);
          if (needsSummary) void saveMetadata(id).catch(console.error);
          return;
        }
      }
      refresh();
    })().catch((e) => {
      console.error(e);
      track.status = "Decode failed";
      refresh();
    }).finally(() => { preparing = undefined; });
    return preparing;
  }
  track.prepareAudio = window.studio ? prepareTrack : undefined;
  let checking: Promise<void> | undefined;
  async function checkTrack() {
    if (window.studio) {
      const loaded = !!track.hash;
      await prepareTrack();
      if (tracks[id] !== track || !track.hash) return;
      lookup(track, refreshLyrics, true);
      if (track.progress) {
        runAnalysisQueue();
        return;
      }
      if (!track.analysis || (loaded && !(await window.studio.complete(track.hash))))
        analyzeTrack(id);
      else void fetchWordLyrics(track);
    } else {
      lookup(track, refreshLyrics, true);
      if (track.bands) return;
      decoder ??= new OfflineAudioContext(1, 1, 44100);
      const result = analyze(await decoder.decodeAudioData(await file.arrayBuffer()));
      if (tracks[id] !== track) return;
      track.bands = result.bands;
      wave[id] = result.peaks;
      refresh();
      await saveMetadata(id);
    }
  }
  track.ensureAnalysis = () => {
    if (tracks[id] !== track || checking) return;
    checking = checkTrack().catch(console.error).finally(() => { checking = undefined; });
  };
  wave[id] = peaks;
  set({ count: get().count + 1 });
  // Restoring a row is passive. With idle analysis enabled, new imports
  // also wait for the idle queue unless explicitly loaded onto a deck.
  if (decoded && !get().autoAnalyzeWhenIdle) track.ensureAnalysis();
  return id;
}
function applySummary(t: Track, a: AnalysisSummary) {
  const { bpm, key, energy, musical, strength, lufs, points } = a;
  t.summary = { bpm, key, energy, musical, strength, lufs, points };
  t.bpm = t.download?.bpm || bpm || t.bpm;
  t.energy = energy ?? t.energy;
  t.key = t.download?.key || key || t.key;
  t.estimated = !bpm;
}

// Run after the read transaction closes, one file at a time. A disk error
// must not prevent restoring playable tracks or their analysis summaries.
async function restoreCopies(rows: { track: Track; file: Blob }[]) {
  let failed = 0;
  for (const { track, file } of rows) {
    if (tracks[track.id] !== track) continue;
    try {
      const hash = await copyRecording(track, file, true);
      if (!track.audioHash && tracks[track.id] === track) {
        track.audioHash = hash;
        await updateRecord(track, () => ({ audioHash: hash }));
      }
    } catch (error) {
      console.error(track.title, error);
      failed++;
    }
  }
  if (failed) toast(`Could not copy ${failed} tracks to Documents/Music/Sway Library. Check permissions and free space.`);
}

async function migrateSummaries(rows: { track: Track; file: Blob }[]) {
  for (const { track, file } of rows) {
    try {
      if (tracks[track.id] !== track || track.analysis || track.progress) continue;
      const hash = track.audioHash ?? await audioDigest(await file.arrayBuffer());
      const summary = await window.studio!.analysisSummary(hash);
      if (tracks[track.id] !== track || track.analysis || track.progress) continue;
      track.audioHash = hash;
      if (summary) {
        applySummary(track, summary);
        set({ revision: get().revision + 1 });
      } else track.summary = null;
      await saveMetadata(track.id);
    } catch (error) {
      console.error(error);
    }
  }
}

export async function restoreLibrary() {
  const rows: { track: Track; file: Blob }[] = [];
  try {
    const database = await db;
    let cursor = await database.transaction("tracks").store.openCursor();
    while (cursor) {
      const row: RecordData = cursor.value;
      const id = append(Number(cursor.primaryKey), row);
      rows.push({ track: tracks[id], file: row.file });
      cursor = await cursor.continue();
    }
  } catch {
    toast("Could not open the audio library. Check storage permissions.");
  } finally {
    set({ busy: "" });
  }
  void restoreCopies(rows);
  if (window.studio) {
    const legacy = rows.filter(({ track }) => track.summary === undefined);
    void migrateSummaries(legacy.sort((a, b) => Number(!!b.track.audioHash) - Number(!!a.track.audioHash)));
  }
}
// Compare onset strength at candidate beat intervals on a 125 Hz envelope.
function estimateTempo(peaks: Uint8Array) {
  const onset = new Float32Array(Math.min(peaks.length, 125 * 150));
  for (let i = 3; i < onset.length; i++)
    onset[i] = Math.max(0, peaks[i] - peaks[i - 3]);
  let bpm = 0,
    best = 0;
  for (let n = 75; n <= 180; n++) {
    let score = 0;
    for (let k = 1; k <= 4; k++) {
      const lag = Math.round((k * 7500) / n);
      for (let i = lag; i < onset.length; i++)
        score += (onset[i] * onset[i - lag]) / k;
    }
    if (score > best) {
      bpm = n;
      best = score;
    }
  }
  return bpm;
}
export function analyze(buffer: AudioBuffer) {
  const samples = buffer.getChannelData(0),
    step = buffer.sampleRate / 125;
  const peaks = new Uint8Array(Math.ceil(samples.length / step));
  const { bands, measure } = bandMeter(peaks.length);
  const right =
    buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : samples;
  let power = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.max(Math.abs(samples[i]), Math.abs(right[i])),
      j = Math.floor(i / step);
    peaks[j] = Math.max(peaks[j], Math.min(100, Math.round(a * 100)));
    measure(j, samples[i], 0);
    measure(j, right[i], 1);
    power += a * a;
  }
  const bpm = estimateTempo(peaks);
  return {
    peaks,
    bands,
    bpm,
    energy: Math.min(10, Math.ceil(Math.sqrt(power / samples.length) * 40)),
  };
}
let decoder: OfflineAudioContext;
export async function addAudio(file: File, download?: Download) {
  const identity = download
    ? "yt:" + download.source
    : [file.webkitRelativePath || file.name, file.size, file.lastModified].join(
        "|",
      );
  const existing = tracks.find((t) => t?.identity === identity);
  if (existing) return existing.id;
  const tags = (await parseBlob(file, { duration: false }).catch(() => null))
    ?.common;
  if (download && tags) {
    download = {
      ...download,
      title: tags.title || download.title,
      artist: tags.artist || download.artist,
      genre: tags.genres?.[0] || download.genre,
      album: tags.album,
      year: tags.year,
    };
  }
  decoder ??= new OfflineAudioContext(1, 1, 44100);
  const bytes = await file.arrayBuffer();
  const audio = new Blob([bytes], { type: file.type });
  const decoded = await window.studio?.prepare(new Uint8Array(bytes));
  const audioHash = decoded?.hash ?? await audioDigest(bytes);
  const buffer = decoded ? undefined : await decoder.decodeAudioData(bytes);
  const { peaks, bands, bpm, energy } = decoded
    ? { bands: decoded.bands, peaks: decoded.peaks, bpm: estimateTempo(decoded.peaks), energy: 0 }
    : analyze(buffer!);
  const pic = tags?.picture?.[0];
  const tagged = download?.bpm || tags?.bpm;
  const row: RecordData = {
    identity,
    download,
    file: audio,
    audioHash,
    peaks,
    bands,
    energy,
    len: decoded?.len ?? buffer!.duration,
    folder: download
      ? "YouTube"
      : file.webkitRelativePath.split("/").slice(0, -1).join("/") || "Files",
    title: download?.title || tags?.title || file.name.replace(/\.[^.]+$/, ""),
    artist: download?.artist || tags?.artist || "",
    key: download?.key || tags?.key || "",
    bpm: tagged && tagged >= 40 && tagged <= 300 ? tagged : bpm,
    estimated: !tagged,
    cover: pic
      ? new Blob([new Uint8Array(pic.data)], { type: pic.format })
      : undefined,
  };
  await copyRecording(row, audio);
  const key = await (await db).add("tracks", row);
  const id = append(Number(key), row, decoded);
  if (!window.studio) lookup(tracks[id], refreshLyrics);
  return id;
}
export async function importFiles(input: FileList, deck?: string) {
  if (get().busy || get().liveMix) return;
  const files = Array.from(input).filter((f) =>
    /\.(mp3|flac|wav|m4a|ogg|opus|aac|aiff?|webm|mp4)$/i.test(f.name),
  );
  let chosen: number | undefined;
  let copyFailure = false;
  let failed = 0,
    first = get().count;
  for (const [i, f] of files.entries()) {
    set({ busy: "Importing " + (i + 1) + " / " + files.length });
    try {
      const id = await addAudio(f);
      chosen ??= id;
    } catch (e) {
      if (e instanceof LibraryCopyError) copyFailure = true;
      console.warn(f.name, e);
      failed++;
    }
  }
  set({ busy: "" });
  if (chosen !== undefined && deck !== undefined) load(Number(deck), chosen);
  else if (first === 0 && chosen !== undefined && get().decks[0].id < 0)
    load(0, chosen);
  const added = get().count - first;
  toast(
    files.length
      ? added +
          " added · " +
          failed +
          " failed · " +
          (files.length - failed - added) +
          " duplicates" +
          (copyFailure ? " · Check permissions and free space in Documents/Music/Sway Library" : "")
      : "No supported audio files found",
  );
}

function refreshLyrics() {
  set({ lyricRevision: get().lyricRevision + 1 });
}
export function retryLyrics(id: number) {
  if (!tracks[id]) return;
  lookup(tracks[id], refreshLyrics, true, true);
  if (tracks[id].analysis) void fetchWordLyrics(tracks[id], true);
  refreshLyrics();
}
async function fetchWordLyrics(t: Track, force = false) {
  if (!window.studio?.wordLyrics || !t.hash || t.fetchingWordLyrics || (!force && t.wordLyrics !== undefined)) return;
  t.fetchingWordLyrics = true;
  t.wordLyricsError = false;
  refreshLyrics();
  try {
    t.wordLyrics = await window.studio.wordLyrics(t.hash, force);
  } catch (error) {
    console.warn("Word lyrics:", error);
    t.wordLyricsError = true;
  } finally {
    t.fetchingWordLyrics = false;
    if (tracks[t.id] === t) refreshLyrics();
  }
}
function refresh() {
  set({ revision: get().revision + 1, decks: get().decks.slice() });
}
type AnalysisJob = { id: number; force: boolean };
const pendingAnalysis: AnalysisJob[] = [];
const runningAnalysis = new Set<number>();

export async function deleteTrack(id: number) {
  if (get().liveMix) return;
  const track = tracks[id];
  if (!track || !confirm(`Delete “${track.title}” from the Sway library?`))
    return;
  try {
    await (await db).delete("tracks", id + 1);
  } catch (error) {
    console.error(error);
    toast("Could not delete " + track.title);
    return;
  }
  if (tracks[id] !== track) return;
  const queued = pendingAnalysis.findIndex((job) => job.id === id);
  if (queued >= 0) pendingAnalysis.splice(queued, 1);
  delete tracks[id];
  delete wave[id];
  unloadTrack(id);
  set({ count: get().count - 1, revision: get().revision + 1 });
  URL.revokeObjectURL(track.url);
  if (track.art.startsWith("blob:")) URL.revokeObjectURL(track.art);
  toast(track.title + " deleted from the library");
}

export function watchIdleAnalysis() {
  if (!window.studio) return;
  idleAnalysisClock.activity();
  const activity = () => idleAnalysisClock.activity();
  const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "dragover", "focus"];
  for (const event of events) window.addEventListener(event, activity, { capture: true, passive: true });
  const timer = window.setInterval(() => {
    const s = get();
    const busy = !!s.liveMix || !!s.busy || s.recording || s.recordingBusy ||
      s.decks.some(d => d.play || d.jogging);
    if (!idleAnalysisClock.ready(s.autoAnalyzeWhenIdle, busy) || runningAnalysis.size || pendingAnalysis.length) return;
    const next = nextIdleTrack(tracks);
    if (next) analyzeTrack(next.id);
  }, 1000);
  return () => {
    window.clearInterval(timer);
    for (const event of events) window.removeEventListener(event, activity, true);
  };
}

export function watchAnalysis() {
  return window.studio?.onAnalysisProgress?.((progress) => {
    for (const id of runningAnalysis) {
      const t = tracks[id];
      if (!t?.progress || t.hash !== progress.hash) continue;
      t.progress = progress;
      if (progress.ranges) t.stemRanges = progress.ranges;
      if (progress.stemsReady !== undefined) t.stemsReady = progress.stemsReady;
      if (progress.basic?.key && !t.download?.key) t.key = progress.basic.key;
      t.status = "Analyzing " + progress.percent + "%";
    }
    set({ revision: get().revision + 1 });
  });
}

function analyzeTrack(id: number, priority = false) {
  const t = tracks[id];
  if (!t || !window.studio || runningAnalysis.has(id)) return;
  lookup(t, refreshLyrics, priority || (get().liveMix ?? get()).decks.some(d => d.id === id), priority && !!t.analysis);
  const queued = pendingAnalysis.findIndex((job) => job.id === id);
  if (queued >= 0 && !priority) return;
  const job = queued >= 0
    ? pendingAnalysis.splice(queued, 1)[0]
    : { id, force: priority };
  if (priority) {
    pendingAnalysis.unshift(job);
    void t.prepareAudio?.();
  } else {
    pendingAnalysis.push(job);
  }
  t.progress = { hash: t.hash ?? "", percent: 0, stage: "Queued" };
  t.status = "Queued";
  if (priority && runningAnalysis.size) toast(t.title + " is next for analysis");
  refresh();
  void runAnalysisQueue();
}

export function analyzeNow(id: number) {
  analyzeTrack(id, true);
}

export function canAnalyzeNow(id: number) {
  return !!window.studio && !runningAnalysis.has(id);
}

function runAnalysisQueue() {
  // Pipeline two library jobs. Reserve extra capacity for both decks, even
  // when the first track is still waiting for its full structure report.
  while (pendingAnalysis.length) {
    const loaded = pendingAnalysis.findIndex(job => (get().liveMix ?? get()).decks.some(d => d.id === job.id));
    if (runningAnalysis.size >= (loaded < 0 ? 2 : 4)) break;
    const [job] = pendingAnalysis.splice(Math.max(0, loaded), 1);
    const track = tracks[job.id];
    if (!track) continue;
    runningAnalysis.add(job.id);
    void runJob(job, track);
  }
}

async function runJob(job: AnalysisJob, track: Track) {
  try {
    await track.prepareAudio?.();
    if (tracks[job.id] === track && track.hash)
      await performAnalysis(job.id, track.hash, job.force && !!track.analysis);
  } finally {
    track.progress = undefined;
    runningAnalysis.delete(job.id);
    if (tracks[job.id] === track) refresh();
    runAnalysisQueue();
  }
}

async function performAnalysis(id: number, hash: string, force: boolean) {
  const t = tracks[id];
  t.progress = { hash, percent: 1, stage: "Preparing analysis" };
  t.status = "Analyzing 1%";
  refresh();
  try {
    const a = await window.studio!.analyze(hash, force);
    if (tracks[id] !== t) return;
    applyAnalysis(id, a);
    void saveMetadata(id).catch(console.error);
  } catch (e) {
    console.error(e);
    if (tracks[id] !== t) return;
    t.progress = undefined;
    t.stemRanges = undefined;
    t.status = "Analysis failed";
    refresh();
    toast(t.title + " · Analysis failed, retry from track menu");
  }
}

function applyAnalysis(id: number, a: Analysis) {
  const t = tracks[id];
  const previous = t.bpm;
  t.analysis = a;
  t.stemsReady = true;
  t.stemRanges = undefined;
  t.status = "";
  void fetchWordLyrics(t);
  applySummary(t, a);
  const { revision, decks, liveMix } = get();
  const update = (d: Deck) => d.id === id ? withAnalysis(d, t, previous) : d;
  set({
    revision: revision + 1,
    decks: decks.map(update),
    liveMix: liveMix && { ...liveMix, decks: liveMix.decks.map(update) },
  });
}
