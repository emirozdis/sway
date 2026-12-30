export type BeatMark = { time: number; downbeat: boolean; measured: boolean; bar?: number };

// Use the same source-clock grid as beat matching, not a separate display BPM.
export function beatMarkers(beats: number[] | undefined, bars: number[] | undefined,
  bpm: number, from: number, to: number, length: number): BeatMark[] {
  const start = Math.max(0, from), end = Math.min(to, length);
  if (end < start) return [];
  if (beats?.length) {
    const downbeats = new Map((bars ?? []).map((time, i) => [time, i + 1]));
    return beats.filter(time => time >= start && time <= end).map(time => ({
      time, downbeat: downbeats.has(time), measured: true, bar: downbeats.get(time),
    }));
  }
  if (!Number.isFinite(bpm) || bpm <= 0) return [];
  const step = 60 / bpm, result: BeatMark[] = [];
  for (let i = Math.ceil(start / step); i * step <= end; i++) {
    result.push({ time: i * step, downbeat: i % 4 === 0, measured: false, bar: i % 4 === 0 ? i / 4 + 1 : undefined });
  }
  return result;
}
