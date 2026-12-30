import { playbackRate } from "./jogWheel";
import { eqGain } from "./eq";
import { channelGain, levelGain, monitorGains, trimGain } from "./mixer";
import { route } from "./outputs";
import * as browser from "./browserAudio";
import {
  get,
  launchBeat,
  set,
  useMix,
  tracks,
  toast,
  type Deck,
  type PerformanceMix,
} from "./store";
import { tracks as library, type Settings, type Track } from "./tracks";
const engine = window.studio;
let meter = Array(8).fill(0),
  serial = 0,
  polling = false,
  reading = false,
  version = 0;
// Seeking one program must never invalidate the native cursor of the other.
const liveSeeks = [0, 0], sandboxSeeks = [0, 0];
export function meterLevel(i: number, rms = false, audience = i === 2) {
  const offset = audience && meter.length === 16 ? 8 : 0;
  return engine ? meter[offset + 2 + i + (rms ? 3 : 0)] : browser.meterLevel(i);
}
export function isAudioBusy() {
  const s = get();
  return !!s.liveMix || s.recording || s.recordingBusy ||
    s.decks.some(d => d.play || d.jogging) ||
    meterLevel(0) > 0.00001 || meterLevel(1) > 0.00001 || meterLevel(2) > 0.00001;
}
function controls(d: Deck, i: number, xf: number, seek: number, t?: Track) {
  const bpm = t?.bpm;
  const grid = t?.analysis?.beats;
  const j = grid?.findIndex((v) => Math.abs(v - d.start) < 0.0001) ?? -1;
  const end =
    j >= 0 && grid?.[j + d.loop] != null
      ? grid[j + d.loop]
      : d.start + (d.loop * 60) / (bpm || 1);
  return [
    +(d.play && !d.jogging),
    d.time,
    seek,
    playbackRate(d, bpm),
    channelGain(d.volume, xf, i),
    trimGain(d.gain),
    +d.monitor,
    eqGain(d.eq[0]),
    levelGain(d.effectAmount / 100),
    eqGain(d.eq[1]),
    d.start,
    Math.min(t?.len ?? 0, end),
    d.muted.reduce((a, m, k) => a + (m ? 1 << k : 0), 0),
    0, // reserved for packet compatibility
    d.jogging ? -1 : 0,
    d.effect,
    d.sample < 0
      ? -1
      : (t?.analysis?.points[d.sample]?.time ??
        (d.cues[d.sample] >= 0 ? d.cues[d.sample] : d.time)),
    d.sampleEvent,
    bpm ? 240 / bpm : 2,
  ];
}
function settings(s: PerformanceMix, sandbox: boolean): Settings {
  const songs = sandbox ? tracks : library;
  const seeks = sandbox ? sandboxSeeks : liveSeeks;
  return {
    sandbox,
    paths: s.decks.map((d) => songs[d.id]?.hash ?? ""),
    values: [
      ...s.decks.flatMap((d, i) => controls(d, i, s.xf, seeks[i], songs[d.id])),
      levelGain(s.master / 100),
      levelGain(s.head),
      ...monitorGains(s.blend),
    ],
  };
}
function failed(e: unknown) {
  console.error(e);
  toast("Audio engine error · Check output and source files");
}
function send(packet: Settings) {
  version++;
  void engine?.configure(packet).catch(failed);
}
if (engine) {
  void route();
  window.navigator?.mediaDevices?.addEventListener(
    "devicechange",
    () => void route(),
  );
  useMix.subscribe((s, old) => {
    if (reading) return;
    if (old.liveMix && !s.liveMix) {
      // The live program never stopped. Do not replay the snapshot or
      // interpret the view change as a seek, a track load or a launch.
      version++;
      if (meter.length === 16) meter = meter.slice(8);
      void engine.discardSandbox().catch(failed);
      return;
    }
    const sandbox = !!s.liveMix;
    if (s.liveMix && old.liveMix && s.revision !== old.revision) {
      // Background analysis can finish while the audience is listening.
      send(settings(s.liveMix, false));
    }
    const seeks = sandbox ? sandboxSeeks : liveSeeks;
    if (
      s.decks === old.decks &&
      s.master === old.master &&
      s.xf === old.xf &&
      s.head === old.head &&
      s.blend === old.blend &&
      s.revision === old.revision
    )
      return;
    s.decks.forEach((d, i) => {
      if (
        d.seekEvent !== old.decks[i].seekEvent ||
        d.time !== old.decks[i].time ||
        d.id !== old.decks[i].id
      )
        seeks[i] = ++serial;
    });
    const packet = settings(s, sandbox);
    packet.launch = s.decks.map((d, i) =>
        launchBeat(d, old.decks[i], s.decks[1 - i]),
      );
    send(packet);
  });
}
function advance(s: PerformanceMix, values: number[], sandbox: boolean) {
  const songs = sandbox ? tracks : library;
  const seeks = sandbox ? sandboxSeeks : liveSeeks;
  let ended = false;
  const decks = s.decks.map((d, i) => {
    const t = songs[d.id];
    if (!d.play || d.jogging || !t?.hash) return d;
    if (values[i] < t.len) return { ...d, time: values[i] };
    ended = true;
    seeks[i] = ++serial;
    return { ...d, time: 0, play: false, start: -1 };
  });
  if (decks.every((d, i) => d === s.decks[i])) return;
  const source = !decks[s.source].play && decks[1 - s.source].play
    ? 1 - s.source : s.source;
  if (ended) send(settings({ ...s, decks }, sandbox));
  return { decks, source };
}

export function tick() {
  if (!engine) return browser.tick();
  if (polling) return;
  polling = true;
  const seq = version;
  const sandbox = !!get().liveMix;
  engine
    .state(sandbox)
    .then((v) => {
      if (seq !== version) return;
      meter = v;
      const s = get();
      const current = advance(s, v, sandbox);
      const live = s.liveMix && advance(s.liveMix, v.slice(8), false);
      if (!current && !live) return;
      reading = true;
      try {
        set({
          ...current,
          ...(live && { liveMix: { ...s.liveMix!, ...live } }),
        });
      } finally {
        reading = false;
      }
    })
    .catch(failed)
    .finally(() => (polling = false));
}
