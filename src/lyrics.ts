import { openDB } from "idb";
import type { Track } from "./tracks";

export type Word = { start: number; end: number; text: string; confidence?: number };
export type Line = { time: number; text: string; words?: Word[] };
export type Lyrics = {
  lines: Line[];
  status: string;
  expires: number;
  source?: number;
};
type RecordHit = {
  trackName: string;
  artistName: string;
  duration: number;
  syncedLyrics?: string;
  instrumental: boolean;
  id: number;
};

export function parseLrc(raw: string, len: number) {
  const offset =
    Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] ?? 0) / 1000;
  const lines: Line[] = [];
  for (const row of raw.split(/\r?\n/)) {
    const tags = /\[(\d+):([0-5]\d(?:\.\d+)?)\]/g;
    const text = row
      .replace(tags, "")
      .replace(/<\d+:\d+(?:\.\d+)?>/g, "")
      .trim();
    const wordTags = [...row.matchAll(/<(\d+):([0-5]\d(?:\.\d+)?)>/g)];
    const words: Word[] = [];
    for (let j = 0; j + 1 < wordTags.length; j++) {
      const a = wordTags[j], b = wordTags[j + 1];
      const start = Math.max(0, +a[1] * 60 + +a[2] - offset);
      const end = Math.min(len, +b[1] * 60 + +b[2] - offset);
      const text = row.slice(a.index! + a[0].length, b.index).trim();
      if (text && end > start) words.push({ start, end, text });
    }
    for (const [, m, s] of row.matchAll(tags)) {
      const time = Math.max(
        0,
        Math.round((+m * 60 + +s - offset) * 1000) / 1000,
      );
      if (time < len) lines.push({ time, text, ...(words.length && { words }) });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}
const clean = (s: string) =>
  s
    .replace(
      /\s*[(\[](?:official\s+)?(?:music video|video|audio|lyrics?|lyric video|visualizer|feat\.?\s+[^)\]]+)[)\]]/gi,
      "",
    )
    .trim();
const norm = (s: string) =>
  clean(s)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
export function queryFor(t: Pick<Track, "title" | "artist">) {
  let title = clean(t.title),
    artist = t.artist.replace(/\s+- Topic$/i, "").trim();
  const parts = title.split(/\s+[-–—]\s+/);
  if (parts.length > 1 && (!artist || norm(parts[0]) === norm(artist))) {
    artist = parts.shift()!;
    title = parts.join(" - ");
  }
  artist = artist.split(/\s+(?:ft\.?|feat\.?)\s+|,\s+/i)[0];
  return { title, artist };
}
export function matchLyrics(
  rows: RecordHit[],
  title: string,
  artist: string,
  len: number,
): Lyrics {
  const eligible = rows
    .filter(
      (r) =>
        norm(r.trackName) === norm(title) &&
        (!artist ||
          norm(r.artistName) === norm(artist) ||
          norm(queryFor({ artist: r.artistName, title }).artist) ===
            norm(artist)) &&
        Math.abs(r.duration - len) <= 2,
    )
    .sort((a, b) => Math.abs(a.duration - len) - Math.abs(b.duration - len));
  const ambiguous =
    !artist && new Set(eligible.map((r) => norm(r.artistName))).size > 1;
  if (!ambiguous)
    for (const row of eligible) {
      const lines = parseLrc(row.syncedLyrics || "", len);
      if (lines.some((l) => l.text))
        return { lines, status: "LRCLIB", source: row.id, expires: 0 };
    }
  return {
    lines: [],
    status: ambiguous
      ? "Ambiguous recording"
      : eligible[0]?.instrumental
        ? "Instrumental"
        : "No synced lyrics",
    expires: Date.now() + 86400000,
  };
}
export function lyricFrame(lines: Line[], at: number) {
  let lo = 0,
    hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= at) lo = mid + 1;
    else hi = mid;
  }
  const current = lines[lo - 1];
  while (lo < lines.length && !lines[lo].text) lo++;
  return {
    current: current && at - current.time < 12 ? current.text : "",
    next: lines[lo],
  };
}

// Timestamps are always in original track time, even with vocals muted or
// playback tempo changed. The upcoming countdown is converted to wall time.
export function wordFrame(words: Word[], at: number) {
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= at) lo = mid + 1;
    else hi = mid;
  }
  const previous = words[lo - 1];
  const current = previous && at < previous.end ? previous : undefined;
  return { current, next: words[lo], index: lo,
    progress: current ? (at - current.start) / (current.end - current.start) : 0 };
}

type Job = { run: () => Promise<void>; urgent: boolean };
const pending = new Map<Track, Job>(),
  ready = new Map<Track, Job>();
let storage: Promise<import("idb").IDBPDatabase | undefined> | undefined;
let busy = false;
async function drain() {
  if (busy) return;
  busy = true;
  while (ready.size) {
    const jobs = [...ready.entries()];
    const [key, job] = jobs.find(([, j]) => j.urgent) ?? jobs[0];
    await job.run();
    pending.delete(key);
    ready.delete(key);
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
  busy = false;
}
export function lookup(
  t: Track,
  refresh: () => void,
  urgent = false,
  force = false,
) {
  const existing = pending.get(t);
  if (existing) {
    existing.urgent ||= urgent;
    return;
  }
  if (
    !force &&
    t.lyrics &&
    (!t.lyrics.expires || t.lyrics.expires > Date.now())
  )
    return;
  const { title, artist } = queryFor(t);
  const job = {
    urgent,
    run: async () => {
      try {
        const params = new URLSearchParams({ track_name: title });
        if (artist) params.set("artist_name", artist);
        const res = await fetch("https://lrclib.net/api/search?" + params, {
          signal: AbortSignal.timeout(8000),
          referrerPolicy: "no-referrer",
          headers: {
            "Lrclib-Client": "Sway Studio v1.0 (http://127.0.0.1:4175/)",
          },
        });
        if (res.status === 429)
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              1000 *
                Math.min(120, Number(res.headers.get("Retry-After")) || 30),
            ),
          );
        if (!res.ok) throw Error(String(res.status));
        t.lyrics = matchLyrics(await res.json(), title, artist, t.len);
        await (await storage)?.put("results", t.lyrics, key).catch(() => {});
      } catch {
        if (!t.lyrics?.lines.length)
          t.lyrics = {
            lines: [],
            status: "Lyrics offline",
            expires: Date.now() + 30000,
          };
      } finally {
        t.fetchingLyrics = false;
        refresh();
      }
    },
  };
  const key = JSON.stringify([t.hash || t.identity, title, artist, t.len]);
  t.fetchingLyrics = true;
  pending.set(t, job);
  void (async () => {
    storage ??= Promise.resolve()
      .then(() =>
        openDB("sway.lyrics", 1, {
          upgrade(db) {
            db.createObjectStore("results");
          },
        }),
      )
      .catch(() => undefined);
    const saved = force
      ? undefined
      : await (await storage)?.get("results", key).catch(() => undefined);
    if (saved && (!saved.expires || saved.expires > Date.now())) {
      t.lyrics = saved;
      t.fetchingLyrics = false;
      pending.delete(t);
      refresh();
      return;
    }
    ready.set(t, job);
    void drain();
  })();
}
