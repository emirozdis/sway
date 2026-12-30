export type Item = {
  source: string;
  title: string;
  description?: string;
  album?: string;
  artist: string;
  genre: string;
  bpm: number;
  key: string;
  len: number;
  art: string;
};
export type Download = Omit<Item, "len" | "art"> & {
  format: string;
  year?: number;
};
export const formats = [
  "MP3 · 320 kbps",
  "MP3 · 192 kbps",
  "AAC · 256 kbps",
  "WAV · 16-bit",
];
export const keys = Array.from({ length: 12 }, (_, i) => [
  i + 1 + "A",
  i + 1 + "B",
]).flat();
export function validDownload(d: Download) {
  return (
    !!d.title.trim() &&
    (!d.bpm || (d.bpm >= 60 && d.bpm <= 220)) &&
    formats.includes(d.format)
  );
}
