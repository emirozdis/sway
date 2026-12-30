import type { Track } from "./tracks";

function normalize(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/ø/g, "o")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Allow one insertion, deletion, substitution or adjacent swap in long words.
function closeWord(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return closeWord(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

type SearchTrack = Pick<
  Track,
  | "title"
  | "artist"
  | "folder"
  | "identity"
  | "key"
  | "bpm"
  | "download"
  | "summary"
  | "analysis"
>;

export function trackMatcher(query: string) {
  const terms = normalize(query).split(" ").filter(Boolean);
  return (track: SearchTrack) => {
    if (!terms.length) return true;
    const filename = track.identity.startsWith("yt:")
      ? ""
      : track.identity
          .replace(/\|\d+\|\d+$/, "")
          .split("/")
          .pop();
    const fields = [
      track.title,
      track.artist,
      filename,
      track.folder,
      track.download?.genre,
      track.key,
      track.analysis?.musical ?? track.summary?.musical,
      track.bpm ? track.bpm + " bpm" : "",
    ]
      .filter(Boolean)
      .map((value) => normalize(value!));
    const text = fields.join(" ");
    const compact = fields.map((field) => field.replaceAll(" ", "")).join(" ");
    return terms.every(
      (term) =>
        text.includes(term) ||
        compact.includes(term) ||
        (term.length >= 5 &&
          /^\p{L}+$/u.test(term) &&
          text.split(" ").some((word) => closeWord(term, word))),
    );
  };
}
