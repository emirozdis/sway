import type { Track } from "./tracks";

type Song = Pick<Track, "id" | "identity" | "key" | "bpm">;
type Reference = { track?: Song; tempo: number };
const maxTempoChange = 0.05;
const picksPerDeck = 3;

function camelot(key: string) {
  const match = /^(1[0-2]|[1-9])([AB])$/.exec(key.trim().toUpperCase());
  return match && { position: Number(match[1]), mode: match[2] };
}

export function recommendations(
  library: readonly Song[],
  decks: readonly Reference[],
  played: ReadonlySet<string>,
) {
  const picks = new Map<number, string>();
  const loaded = new Set(decks.map(({ track }) => track?.identity));
  decks.forEach(({ track, tempo }, index) => {
    const key = track && camelot(track.key);
    if (!key || !Number.isFinite(tempo) || tempo <= 0) return;

    const candidates = [];
    for (const song of library) {
      if (!song || loaded.has(song.identity) || played.has(song.identity))
        continue;
      const change = Math.abs(tempo - song.bpm) / song.bpm;
      if (!(song.bpm > 0 && change <= maxTempoChange)) continue;
      const other = camelot(song.key);
      if (!other) continue;
      const distance = Math.abs(key.position - other.position);
      const sameMode = key.mode === other.mode;
      // Same key, relative major/minor, or a neighbor around the wheel.
      if (distance && !(sameMode && (distance === 1 || distance === 11)))
        continue;
      candidates.push({ id: song.id, change, exact: !distance && sameMode });
    }
    candidates.sort(
      (a, b) => a.change - b.change || Number(b.exact) - Number(a.exact),
    );
    for (const { id } of candidates.slice(0, picksPerDeck)) {
      const label = String.fromCharCode(65 + index);
      picks.set(id, picks.has(id) ? picks.get(id) + "+" + label : label);
    }
  });
  return picks;
}
