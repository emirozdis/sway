import { browserScratch } from "./browserScratch";
import { playbackRate } from "./jogWheel";
import { eqDb } from "./eq";
import { channelGain, levelGain, trimGain } from "./mixer";
import {
  get,
  launchBeat,
  alignedTime,
  set,
  useMix,
  edit,
  toast,
  tracks,
} from "./store";
let context: AudioContext;
function channel() {
  const player = new Audio();
  player.preservesPitch = true;
  const input = context.createMediaElementSource(player);
  const eq = [4800, 220].map(
    (frequency, i) =>
      new BiquadFilterNode(context, {
        frequency,
        type: (["highshelf", "lowshelf"] as const)[i],
      }),
  );
  const gain = context.createGain(),
    meter = context.createAnalyser();
  meter.fftSize = 1024;
  input
    .connect(eq[0])
    .connect(eq[1])
    .connect(gain)
    .connect(meter)
    .connect(context.destination);
  const scratch = browserScratch(context, eq[0]);
  const samples = new Float32Array(meter.fftSize);
  let current = -1;
  let target = 1,
    lastStep = 0,
    remaining = 0,
    timer = 0;
  // Media elements lack AudioParam ramps. Coalesce rapid slider and MIDI
  // events into one short ramp per channel, independent of UI redraws.
  function advanceRate() {
    timer = 0;
    const now = performance.now();
    const elapsed = now - lastStep;
    const from = player.playbackRate;
    player.playbackRate =
      elapsed >= remaining
        ? target
        : from + ((target - from) * elapsed) / remaining;
    remaining -= elapsed;
    lastStep = now;
    if (remaining > 0) timer = window.setTimeout(advanceRate, 10);
  }
  function setRate(rate: number, immediate: boolean) {
    rate = Math.max(0.25, Math.min(4, rate));
    if (immediate) {
      window.clearTimeout(timer);
      timer = 0;
      target = rate;
      if (player.playbackRate !== rate) player.playbackRate = rate;
    } else if (rate !== target) {
      target = rate;
      remaining = 40;
      if (!timer) {
        lastStep = performance.now();
        timer = window.setTimeout(advanceRate, 10);
      }
    }
  }
  return {
    player,
    gain,
    eq,
    read() {
      meter.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const x of samples) peak = Math.max(peak, Math.abs(x));
      return peak;
    },
    update(
      id: number,
      time: number,
      rate: number,
      playing: boolean,
      volume: number,
      seek: boolean,
      failed: () => void,
      dragging = false,
    ) {
      const changed = current !== id;
      if (changed) {
        player.pause();
        current = id;
        void scratch.load(tracks[id]?.url);
        if (id < 0) {
          setRate(1, true);
          player.removeAttribute("src");
          player.load();
          return;
        }
        player.src = tracks[id].url;
      }
      if (id < 0) return;
      player.onerror = failed;
      if (!playing && !player.paused) player.pause();
      scratch.move(dragging ? time : undefined);
      if (changed || (seek && !dragging)) player.currentTime = time;
      setRate(rate, changed || seek || player.paused);
      if (changed) gain.gain.setValueAtTime(volume, context.currentTime);
      else gain.gain.setTargetAtTime(volume, context.currentTime, 0.006);
      if (playing && player.paused && !player.ended) {
        void context.resume();
        void player.play().catch((e) => {
          if (e.name !== "AbortError" && id === current) failed();
        });
      }
    },
  };
}
type Channel = ReturnType<typeof channel>;
let decks: Channel[] = [];
function init() {
  context ??= new AudioContext({ latencyHint: "interactive" });
}
export function meterLevel(i: number) {
  return decks[i]?.read() ?? 0;
}
let clockUpdate = false;
if (!window.studio)
  useMix.subscribe((s, prev) => {
    if (
      s.decks === prev.decks &&
      s.master === prev.master &&
      s.xf === prev.xf
    )
      return;
    if (!decks.length) {
      if (!s.decks.some((d) => d.id >= 0)) return;
      init();
      decks = [channel(), channel()];
    }
    s.decks.forEach((d, i) => {
      const c = decks[i],
        t = tracks[d.id];
      if (!t) {
        c.update(-1, 0, 1, false, 0, false, () => {});
        return;
      }
      const volume = levelGain(s.master / 100) *
        channelGain(d.volume, s.xf, i) * trimGain(d.gain);
      const leader = s.decks[1 - i];
      const launch = launchBeat(d, prev.decks[i], leader);
      const seek =
        !clockUpdate &&
        (d.time !== prev.decks[i].time ||
          d.seekEvent !== prev.decks[i].seekEvent);
      c.update(
        d.id,
        launch
          ? alignedTime(d, { ...leader, time: decks[1 - i].player.currentTime })
          : d.time,
        playbackRate(d),
        d.play && !d.jogging,
        volume,
        seek,
        () => {
          if (get().decks[i].play) edit(i, { play: false });
          toast("Unable to play " + t.title);
        },
        d.jogging,
      );
      d.eq.forEach((v, k) => {
        if (d.id !== prev.decks[i].id || v !== prev.decks[i].eq[k])
          c.eq[k].gain.setTargetAtTime(eqDb(v), context.currentTime, 0.01);
      });
    });
  });
export function tick() {
  const { decks: state, source } = get();
  clockUpdate = true;
  try {
    if (!state[source].play && state[1 - source].play)
      set({ source: 1 - source });
    state.forEach((d, i) => {
      if (!d.play || d.jogging) return;
      const p = decks[i].player;
      if (p.seeking) return;
      const end = d.start + (d.loop * 60) / tracks[d.id].bpm;
      if (d.start >= 0 && (p.currentTime >= end || p.ended))
        p.currentTime = d.start;
      else if (p.ended) {
        p.currentTime = 0;
        edit(i, { time: 0, play: false, start: -1 });
        return;
      }
      if (p.currentTime !== d.time) edit(i, { time: p.currentTime });
    });
  } finally {
    clockUpdate = false;
  }
}
