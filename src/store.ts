import { create } from "zustand";
import { stemsAt, tracks as library, type Track } from "./tracks";
import { idleAnalysisClock } from "./idleAnalysis";
export { wave } from "./tracks";
// Deck views can temporarily resolve a decoded preview without changing
// the library objects that own metadata, analysis jobs and persistence.
export let tracks = library;
export const modes = ["Hot Cues", "Stems", "Remix Points"] as const;
export const names = Array.from({ length: 8 }, (_, i) => "Cue " + (i + 1));
export const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x));
function prepareDeckTrack(id: number) {
  const t = tracks[id];
  if (tracks === library) return t?.ensureAnalysis?.();
  if (!t || t.hash || !t.previewAudio) return;
  const session = tracks;
  const active = () => session === tracks;
  const loadPreview = t.previewAudio;
  // Other loads of the same track share this pending preview.
  const preview: Track = { ...t, previewAudio: undefined, status: "Loading preview" };
  session[id] = preview;
  void loadPreview(active).then((audio) => {
    if (!active()) return;
    Object.assign(preview, audio, { status: "" });
    const decks = get().decks.map((d) => {
      if (d.id !== id) return d;
      return preview.analysis ? withAnalysis(d, preview, t.bpm) : { ...d };
    });
    set({ decks });
  }).catch(() => {
    if (!active()) return;
    preview.previewAudio = loadPreview;
    preview.status = "Preview unavailable";
    toast("Unable to preview " + t.title);
  });
}
function deck(id: number) {
  prepareDeckTrack(id);
  const t = tracks[id];
  const phrases = t?.analysis?.phrases ?? [];
  return {
    id,
    time: 0,
    seekEvent: 0,
    play: false,
    cueHeld: false,
    jogging: false,
    tempo: t?.bpm ?? 0,
    sync: false,
    volume: 80,
    gain: 1,
    sample: -1,
    sampleEvent: 0,
    effect: 0,
    effectAmount: 100,
    vinyl: false,
    bend: 0,
    eq: [50, 50],
    monitor: false,
    loop: 8,
    start: -1,
    pad: -1,
    secondPage: false,
    mode: "Hot Cues" as (typeof modes)[number],
    muted: [false, false, false, false],
    editing: false,
    phrases,
    cues: [
      0,
      -1,
      -1,
      -1,
      ...Array.from(
        { length: 8 },
        (_, i) => t?.analysis?.points[i]?.time ?? -1,
      ),
    ],
  };
}
export type Deck = ReturnType<typeof deck>;
function readSwitch(key: string, fallback: boolean) {
  try {
    const value = localStorage.getItem(key);
    return fallback ? value !== "off" : value === "on";
  } catch {
    return fallback;
  }
}
function saveSwitch(key: string, enabled: boolean) {
  if (get().liveMix) return;
  try { localStorage.setItem(key, enabled ? "on" : "off"); }
  catch { /* Session only */ }
}
export function savePartyMixEnabled(enabled: boolean) {
  set({ partyMixEnabled: enabled });
  saveSwitch("sway.partyMix", enabled);
}
export function setAutoAnalyzeWhenIdle(enabled: boolean) {
  idleAnalysisClock.activity();
  set({ autoAnalyzeWhenIdle: enabled });
  saveSwitch("sway.autoAnalyzeWhenIdle", enabled);
}
export function toggleSnap() {
  const snap = !get().snap;
  set({ snap });
  saveSwitch("sway.snap", snap);
}
export function toggleNotes() {
  const showNotes = !get().showNotes;
  set({ showNotes });
  saveSwitch("sway.showNotes", showNotes);
}
export function beatPosition(
  seconds: number,
  bpm: number,
  limit: number,
  grid?: number[],
) {
  if (!get().snap || !bpm) return clamp(seconds, Math.max(0, limit));
  if (grid?.length) {
    const candidates = grid.filter((t) => t <= limit);
    return candidates.length
      ? candidates.reduce((a, b) =>
          Math.abs(seconds - a) <= Math.abs(seconds - b) ? a : b,
        )
      : 0;
  }
  const beat = 60 / bpm;
  return (
    clamp(Math.round(seconds / beat), Math.floor(limit / beat + 1e-9)) * beat
  );
}
export function deckPosition(d: Deck, seconds = d.time, loopBeats = 0) {
  const track = tracks[d.id];
  const reserve = track.bpm && loopBeats ? (loopBeats * 60) / track.bpm : 0.01;
  return beatPosition(
    seconds,
    track.bpm,
    track.len - reserve,
    track.analysis?.beats,
  );
}
// Only these fields belong to a performance. Device state, recording
// and background library work continue independently of the sandbox.
function initialMix() {
  return {
    snap: readSwitch("sway.snap", true),
    showNotes: readSwitch("sway.showNotes", true),
    decks: [deck(-1), deck(-1)],
    playedThisSession: new Set<string>(),
    xf: 50,
    source: 0,
    zoom: 20,
    master: 82,
    head: 0.5,
    blend: 0,
  };
}
export type PerformanceMix = ReturnType<typeof initialMix>;
const initial = initialMix();
export const useMix = create(() => ({
  ...initial,
  liveMix: null as PerformanceMix | null,
  autoAnalyzeWhenIdle: readSwitch("sway.autoAnalyzeWhenIdle", false),
  editingNoteId: null as number | null,
  recording: false,
  recordingBusy: false,
  count: 0,
  busy: "Opening library",
  notice: "",
  output: "",
  devices: [] as import("./outputs").StereoPair[],
  selection: { master: "auto", cue: "auto" },
  masterId: "",
  cueId: "",
  outputError: "",
  routing: false,
  controller: "",
  partyMixEnabled: readSwitch("sway.partyMix", true),
  midiPending: false,
  midiError: "",
  revision: 0,
  lyricRevision: 0,
  noteRevision: 0,
}));
export const get = useMix.getState,
  set = useMix.setState;
let timer: number;
export function toast(notice: string) {
  clearTimeout(timer);
  set({ notice });
  timer = window.setTimeout(() => set({ notice: "" }), 2200);
}
export const inSandbox = (s: ReturnType<typeof get>) => !!s.liveMix;

export function resetPlayedSongs() {
  set({ playedThisSession: new Set<string>() });
}

export function toggleSandbox() {
  const s = get();
  if (s.liveMix) {
    tracks = library;
    set({ ...s.liveMix, liveMix: null });
    return toast("Back to live mix");
  }
  if (!window.studio?.discardSandbox)
    return toast("Sandbox requires the desktop audio engine");
  if (!s.masterId || !s.cueId || s.masterId === s.cueId)
    return toast("Choose separate master and headphone outputs in Audio");
  if (s.routing || s.busy || s.recordingBusy ||
      s.decks.some(d => d.cueHeld || d.jogging || d.bend || (d.id >= 0 && !tracks[d.id]?.hash)))
    return toast("Finish loading and release the wheel or cue button first");
  const liveMix = Object.fromEntries(
    Object.keys(initial).map(key => [key, s[key as keyof PerformanceMix]]),
  ) as PerformanceMix;
  tracks = library.slice();
  set({
    liveMix,
    decks: structuredClone(s.decks).map(d => ({ ...d, monitor: false })),
    playedThisSession: new Set(s.playedThisSession),
    blend: 1,
  });
  toast("Sandbox · Headphones only · Master continues live");
}

export function withAnalysis(d: Deck, track: Track, previousBpm: number) {
  const a = track.analysis!;
  return {
    ...d,
    phrases: a.phrases,
    tempo: d.sync ? d.tempo : (previousBpm ? d.tempo / previousBpm : 1) * track.bpm,
    cues: [
      ...d.cues.slice(0, 4),
      ...Array.from({ length: 8 }, (_, k) => a.points[k]?.time ?? -1),
    ],
  };
}

export function edit(i: number, p: Partial<Deck>) {
  const decks = get().decks.slice();
  if (
    decks[i].id < 0 &&
    p.id === undefined &&
    !("vinyl" in p || "volume" in p || "gain" in p || "eq" in p || "monitor" in p)
  )
    return;
  const d = decks[i],
    leader = decks[1 - i],
    sync = p.sync ?? d.sync;
  if (
    p.play &&
    !d.play &&
    (get().snap || sync) &&
    leader.play &&
    !leader.jogging &&
    leader.tempo > 0 &&
    tracks[leader.id]?.bpm &&
    tracks[d.id]?.bpm
  ) {
    p = {
      ...p,
      ...(sync && { tempo: leader.tempo }),
      time: alignedTime({ ...d, ...p }, leader),
    };
  }
  decks[i] = {
    ...decks[i],
    ...p,
    seekEvent: decks[i].seekEvent + Number(p.time !== undefined),
  };
  if (
    p.id === undefined &&
    p.tempo !== undefined &&
    p.tempo > 0 &&
    leader.sync &&
    leader.tempo !== p.tempo
  )
    decks[1 - i] = { ...decks[1 - i], tempo: p.tempo };
  const played = get().playedThisSession;
  const started = p.play && !d.play && tracks[decks[i].id];
  set({
    decks,
    playedThisSession: started && !played.has(started.identity)
      ? new Set(played).add(started.identity)
      : played,
  });
}
export function toggleMonitor(i: number) {
  const { cueId, decks } = get();
  if (!cueId) return toast("Select a headphone output in Audio");
  edit(i, { monitor: !decks[i].monitor });
}
export function manualControl(xf: number) {
  set({ xf });
}
export function padOffset(d: Deck) {
  return d.mode === "Remix Points" ? (d.secondPage ? 8 : 4) : 0;
}

export function pressPad(i: number, j: number) {
  const d = get().decks[i];
  if (d.id < 0) return;
  if (d.mode === "Stems") {
    edit(i, { muted: d.muted.map((v, n) => (n === j ? !v : v)) });
    return;
  }
  const k = padOffset(d) + j;
  if (d.editing || d.cues[k] < 0) {
    const cues = d.cues.slice();
    cues[k] = deckPosition(d);
    edit(i, { cues, editing: false });
    return true;
  }
  edit(i, { pad: k, time: d.cues[k], start: -1 });
}

export function load(i: number, id: number) {
  if (!tracks[id]) return;
  const s = get();
  if (
    !s.liveMix && s.decks[i].play &&
    !confirm("Replace the playing track on deck " + "AB"[i] + "?")
  )
    return;
  const old = s.decks[i];
  edit(i, {
    ...deck(id),
    vinyl: old.vinyl,
    mode: old.mode === "Stems" && !stemsAt(tracks[id], 0) ? "Hot Cues" : old.mode,
    volume: old.volume,
    gain: old.gain,
    eq: old.eq,
    monitor: old.monitor,
  });
  toast(tracks[id].title + " loaded on " + "AB"[i]);
}
export function unloadTrack(id: number) {
  const { decks } = get();
  const patch: Partial<ReturnType<typeof get>> = {};
  if (decks.some((d) => d.id === id))
    patch.decks = decks.map((d) =>
      d.id === id
        ? {
            ...deck(-1),
            vinyl: d.vinyl,
            mode: d.mode === "Stems" ? "Hot Cues" : d.mode,
            volume: d.volume,
            gain: d.gain,
            eq: d.eq,
            monitor: d.monitor,
          }
        : d,
    );
  set(patch);
}
export const stemNames = ["Vocals", "Drums", "Bass", "Music"] as const;
function beatInterval(id: number, time: number) {
  const t = tracks[id],
    beats = t.analysis?.beats;
  const fallback = 60 / t.bpm;
  if (!beats || beats.length < 2)
    return { index: time / fallback, duration: fallback };
  const next = beats.findIndex((x) => x > time);
  const i = next < 0 ? beats.length - 2 : Math.max(0, next - 1);
  const duration = beats[i + 1] - beats[i] || fallback;
  return { index: i + (time - beats[i]) / duration, duration };
}
export function beatIndex(id: number, time: number) {
  const a = tracks[id].analysis;
  return (
    beatInterval(id, time).index - Math.max(0, a?.beats.indexOf(a.bars[0]) ?? 0)
  );
}
export function alignedTime(d: Deck, leader: Deck) {
  const t = tracks[d.id],
    beats = t.analysis?.beats;
  const current = beatInterval(d.id, d.time).index;
  const reference = beatInterval(leader.id, leader.time).index;
  let index = reference + Math.round(current - reference);
  // Invert the local grid even when the closest match crosses a beat boundary.
  function seconds(x: number) {
    if (!beats || beats.length < 2) return (x * 60) / t.bpm;
    const i = clamp(Math.floor(x), beats.length - 2);
    return beats[i] + (x - i) * (beats[i + 1] - beats[i]);
  }
  const lower = d.start >= 0 && d.time >= d.start ? d.start : 0;
  if (seconds(index) < lower) index++;
  if (seconds(index) >= t.len) index--;
  return Math.max(lower, clamp(seconds(index), t.len));
}
export function launchBeat(d: Deck, previous: Deck, leader: Deck) {
  return !previous.play &&
    d.play &&
    leader.play &&
    !leader.jogging &&
    (get().snap || d.sync) &&
    d.tempo &&
    leader.tempo &&
    tracks[d.id]?.bpm &&
    tracks[leader.id]?.bpm
    ? beatInterval(d.id, d.time).duration
    : 0;
}
export function synchronize(i: number) {
  const d = get().decks[i],
    leader = get().decks[1 - i];
  if (!d.tempo || !leader.tempo) return;
  if (d.sync) return edit(i, { sync: false });
  edit(1 - i, { sync: false });
  edit(i, {
    sync: true,
    tempo: leader.tempo,
    time: alignedTime(d, leader),
    start: -1,
  });
}
