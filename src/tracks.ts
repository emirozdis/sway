import type { Bands } from "./bands.mjs";
import type { Download } from "./catalog";
export type AnalysisSummary = Pick<Analysis,
  "bpm" | "key" | "energy" | "musical" | "strength" | "lufs" | "points"
>;
export type TrackName = { title: string; artist: string };
export type RecordData = TrackName & {
  audioHash?: string;
  summary?: AnalysisSummary | null;
  file: Blob;
  identity: string;
  note?: string;
  originalName?: TrackName;
  folder: string;
  bpm: number;
  key: string;
  len: number;
  energy: number;
  cover?: Blob;
  peaks: Uint8Array;
  bands?: Bands;
  download?: Download;
  estimated: boolean;
};

export function trackNameFields(
  track: Pick<RecordData, "title" | "artist" | "originalName">,
  draft: TrackName,
) {
  const title = draft.title.trim();
  const artist = draft.artist.trim();
  if (!title) throw new Error("A track title is required");
  const original = track.originalName ?? {
    title: track.title,
    artist: track.artist,
  };
  const restored = title === original.title && artist === original.artist;
  return { title, artist, originalName: restored ? undefined : original };
}

type StemRange = [number, number];
export type AnalysisProgress = {
  hash: string; percent: number; stage: string;
  stemsReady?: boolean;
  ranges?: StemRange[];
  basic?: Pick<Analysis, "key" | "lufs">;
};
export function stemsAt(track: Track | undefined, seconds: number) {
  if (!track) return false;
  if (track.stemsReady ?? !!track.analysis) return true;
  const frame = Math.floor(seconds * 44100);
  return !!track.stemRanges?.some(([start, end]) => start <= frame && frame < end);
}
export type Track = Omit<RecordData, "file" | "cover" | "peaks"> & {
  id: number;
  url: string;
  hash?: string;
  analysis?: Analysis;
  stemsReady?: boolean;
  stemRanges?: StemRange[];
  lyrics?: import("./lyrics").Lyrics;
  fetchingLyrics?: boolean;
  wordLyrics?: import("./lyrics").Word[];
  fetchingWordLyrics?: boolean;
  wordLyricsError?: boolean;
  previewAudio?: (active: () => boolean) => Promise<Partial<Track>>;
  prepareAudio?: () => Promise<void> | undefined;
  ensureAnalysis?: () => void;
  status?: string;
  progress?: AnalysisProgress;
  art: string;
};
export const tracks: Track[] = [];
export const wave: Uint8Array[] = [];
export type Analysis = {
  bpm: number;
  key?: string;
  musical?: string;
  strength?: number;
  lufs: number;
  energy: number;
  curve: number[];
  beats: number[];
  bars: number[];
  phrases: { start: number; label: string }[];
  stemPeaks: number[][];
  points: { label: string; time: number; beat: number; confidence: number }[];
};
export type Settings = { sandbox?: boolean; values: number[]; launch?: number[]; paths: string[] };
declare global {
  interface Window {
    studio?: {
      prepare(
        data: Uint8Array,
        sandbox?: boolean,
      ): Promise<{ hash: string; len: number; bands: Bands; peaks: Uint8Array }>;
      onAnalysisProgress(
        callback: (progress: AnalysisProgress) => void,
      ): () => void;
      analysisSummary(hash: string): Promise<AnalysisSummary | null>;
      restoreAudio(hash: string): Promise<{ analysis?: Analysis; stemsReady?: boolean } | null>;
      complete(hash:string): Promise<boolean>;
      analyze(hash: string, force?: boolean): Promise<Analysis>;
      wordLyrics(hash: string, force?: boolean): Promise<import("./lyrics").Word[]>;
      devices(): Promise<import("./outputs").StereoPair[]>;
      output(master: string, cue: string): Promise<void>;
      configure(packet: Settings): Promise<void>;
      state(sandbox?: boolean): Promise<number[]>;
      discardSandbox(): Promise<void>;
      record(): Promise<boolean>;
    };
  }
}
