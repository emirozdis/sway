import { clamp, edit, get, tracks, useMix, type Deck } from "./store";

// 33⅓ RPM. The original Party Mix reports relative movement, without touch-up.
export const revolution = 1.8;
const ticksPerTurn = 340;
const timers = [0, 0];

useMix.subscribe((s, old) => {
  if (!!s.liveMix !== !!old.liveMix) timers.forEach(timer => clearTimeout(timer));
});

export function playbackRate(d: Deck, bpm = tracks[d.id]?.bpm) {
  return (bpm ? d.tempo / bpm : 1) * (1 + d.bend);
}

export function releaseWheel(i: number) {
  clearTimeout(timers[i]);
  const d = get().decks[i];
  if (d.jogging) edit(i, { jogging: false, time: d.time });
  else if (d.bend) edit(i, { bend: 0 });
}

export function toggleScratch(i: number) {
  releaseWheel(i);
  edit(i, { vinyl: !get().decks[i].vinyl });
}

export function grabWheel(i: number) {
  const d = get().decks[i];
  if (!d.vinyl || d.jogging) return;
  clearTimeout(timers[i]);
  // Anchor the engine before applying even the first encoder tick.
  edit(i, { jogging: true, time: d.time });
}

export function seekWheel(i: number, delta: number) {
  const d = get().decks[i];
  const time = clamp(d.time + delta, tracks[d.id].len - 0.01);
  if (time !== d.time) edit(i, { time, start: -1, pad: -1 });
}

export function turnWheel(i: number, delta: number) {
  if (!delta) return;
  grabWheel(i);
  const d = get().decks[i];
  clearTimeout(timers[i]);
  if (d.vinyl || !d.play) {
    if (d.bend) edit(i, { bend: 0 });
    seekWheel(i, delta);
    return;
  }
  // A short pitch bend leaves the pitch fader, sync and active loop intact.
  edit(i, { bend: Math.sign(delta) * clamp(Math.abs(delta) * 5, 0.16) });
  timers[i] = window.setTimeout(() => releaseWheel(i), 100);
}

export function encoderTurn(i: number, ticks: number) {
  turnWheel(i, (ticks * revolution) / ticksPerTurn);
  if (get().decks[i].vinyl)
    timers[i] = window.setTimeout(() => releaseWheel(i), 50);
}
