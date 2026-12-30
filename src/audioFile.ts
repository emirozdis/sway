import type { Track } from "./tracks";

export function fileTitle(title: string) {
  return (
    Array.from(
      title
        .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
      .slice(0, 55)
      .join("")
      .replace(/^[. ]+|[. ]+$/g, "") || "Sway"
  );
}

export function audioName(t: Pick<Track, "title" | "artist" | "identity" | "download">) {
  const ext = t.download
    ? ({ MP3: "mp3", AAC: "m4a", WAV: "wav" } as Record<string, string>)[
        t.download.format.split(" ")[0]
      ]
    : t.identity.match(/\.([a-z0-9]{2,5})\|\d+\|-?\d+$/i)?.[1];
  return (
    fileTitle([t.artist, t.title].filter(Boolean).join(" - ")) +
    "." +
    (ext || "audio")
  );
}
