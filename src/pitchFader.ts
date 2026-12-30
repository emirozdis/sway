const normalRange = 0.16;
const center = 64;
const travel = (negative: boolean) => negative ? 64 : 63;

// Recheck the live target on every message since the leader or UI can move it.
export function createPitchFader() {
  let previous: number | undefined;
  let range = normalRange;
  let lastPitch: number | undefined;

  return (value: number, bpm: number, tempo: number) => {
    const pitch = tempo / bpm - 1;
    const last = previous;
    previous = value;

    // Beyond normal travel, pick up at the end stop and retain the wider
    // scale on that side until the fader returns to center.
    if (lastPitch === undefined || Math.abs(lastPitch - pitch) > 1e-9) {
      range = Math.max(normalRange, Math.abs(pitch));
      lastPitch = undefined;
    }
    const target = Math.round(center + pitch / range * travel(pitch < 0));
    if (value === last || value === target) return;
    if (last !== target && Math.abs(value - target) > 1) return;

    if ((value - center) * pitch <= 0) range = normalRange;
    lastPitch = (value - center) / travel(value < center) * range;
    return bpm * (1 + lastPitch);
  };
}
