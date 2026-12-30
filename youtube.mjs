import { File, Picture, PictureType } from "node-taglib-sharp";
import { existsSync } from "node:fs";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runYtDlp } from "./yt-dlp.mjs";

const video = /^[A-Za-z0-9_-]{11}$/;
function target(q) {
  if (!q || q.length > 300) throw Error("Enter a title or YouTube link.");
  if (!/^https?:/i.test(q)) return "ytsearch12:" + q;
  const url = new URL(q);
  if (!/^(?:(?:www|music|m)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname))
    throw Error("Use a YouTube video link.");
  const id = url.searchParams.get("v") || url.pathname.split("/").pop();
  if (!video.test(id)) throw Error("Use a single video link.");
  return "https://www.youtube.com/watch?v=" + id;
}
async function yt(args, signal) {
  const flags = [
    "--ignore-config",
    "--no-playlist",
    "--no-progress",
    "--socket-timeout",
    "15",
    "--retries",
    "2",
    ...args,
  ];
  try {
    const result = await runYtDlp(flags, signal);
    return result.stdout;
  } catch (e) {
    if (e.code === "ENOENT")
      throw Error("Install yt-dlp and FFmpeg to use YouTube Music.");
    if (e.stderr == null) throw e;
    const detail = e.stderr.trim().split("\n").pop();
    if (/HTTP Error 403\b/i.test(detail || "") && args.includes("-x")) {
      throw Error(
        "YouTube refused this audio download (HTTP 403). Update yt-dlp and retry. If it still fails, try another upload of the track.",
      );
    }
    throw Error(
      detail?.slice(0, 240) || "YouTube request failed. Check your connection.",
    );
  }
}
export async function search(query, signal) {
  const result = await yt(
    ["--flat-playlist", "-j", "--", target(query.trim())],
    signal,
  );
  return result
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((v) => video.test(v.id) && !v.is_live)
    .map((v) => ({
      source: v.id,
      title: v.track || v.title || v.id,
      description: v.description?.slice(0, 600),
      artist: artistOf(v),
      len: Math.round(v.duration || 0),
      art: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg",
      genre: v.genre || "",
      key: "",
      bpm: 0,
    }));
}
function artistOf(v) {
  return (
    v.artist ||
    v.artists?.join(", ") ||
    (v.channel || v.uploader || "").replace(/ - Topic$/, "")
  );
}

// Write tags without transcoding the audio a second time.
export function tagRecording(path, cover, id, info, edits = {}) {
  const file = File.createFromPath(path);
  try {
    const { tag } = file;
    const override = (field) =>
      typeof edits?.[field] === "string" && edits[field].trim();
    tag.title = override("title") || info.track || info.title || id;
    const artist = override("artist") || artistOf(info);
    if (artist) tag.performers = [artist];
    const genre = override("genre") || info.genre;
    if (genre) tag.genres = [genre];
    if (info.album) tag.album = info.album;
    if (info.album_artist) tag.albumArtists = [info.album_artist];
    if (info.release_year) tag.year = Number(info.release_year);
    if (info.track_number) tag.track = Number(info.track_number);
    if (edits?.bpm >= 60 && edits.bpm <= 220)
      tag.beatsPerMinute = Math.round(edits.bpm);
    if (override("key")) tag.initialKey = edits.key;
    tag.comment = "https://www.youtube.com/watch?v=" + id;
    if (existsSync(cover)) {
      const picture = Picture.fromPath(cover);
      picture.type = PictureType.FrontCover;
      tag.pictures = [picture];
    }
    file.save();
  } finally {
    file.dispose();
  }
}

export async function download(id, format, signal, edits) {
  if (!video.test(id) || !Number.isInteger(format) || format < 0 || format > 3)
    throw Error("Invalid track or format");
  const ext = ["mp3", "mp3", "m4a", "wav"][format];
  const dir = await mkdtemp(join(tmpdir(), "sway-"));
  try {
    const metadata = await yt(
      [
        "--no-simulate",
        "--print",
        "after_move:%(.{title,track,artist,artists,channel,uploader,album,album_artist,release_year,track_number,genre})j",
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "--match-filter",
        "!is_live & duration <= 3600",
        "--max-filesize",
        "300M",
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        ext,
        "--audio-quality",
        ["320K", "192K", "256K", "0"][format],
        "-o",
        join(dir, "track.%(ext)s"),
        "--",
        "https://www.youtube.com/watch?v=" + id,
      ],
      signal,
    );
    const path = join(dir, "track." + ext);
    if (!metadata.trim() || !existsSync(path)) {
      throw Error(
        "No audio available. Choose a non-live video up to one hour.",
      );
    }
    tagRecording(path, join(dir, "track.jpg"), id, JSON.parse(metadata), edits);
    return await readFile(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
