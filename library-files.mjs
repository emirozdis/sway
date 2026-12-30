import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, lstat, mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, parse } from "node:path";
import { pipeline } from "node:stream/promises";

export const libraryFolder = join(homedir(), "Documents", "Music", "Sway Library");

// The renderer supplies a display name only. Never accept a directory or
// expose arbitrary file reads through the local music server.
export async function libraryFile(req, res, folder = libraryFolder) {
  try {
    const hash = req.headers["x-sway-hash"];
    const size = Number(req.headers["x-sway-size"]);
    const name = decodeURIComponent(req.headers["x-sway-name"] || "");
    if (
      !/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(size) || size <= 0 ||
      !/^[^./\\:\p{Cc}][^/\\:\p{Cc}]*\.(mp3|flac|wav|m4a|ogg|opus|aac|aiff?|webm|mp4)$/iu.test(name) ||
      Buffer.byteLength(name) > 230
    ) return res.writeHead(400).end();

    const { name: title, ext } = parse(name);
    const path = join(folder, title + " [" + hash.slice(0, 16) + "]" + ext);
    const existing = await lstat(path).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (existing) {
      const matches = existing.isFile() && existing.size === size;
      return res.writeHead(matches ? 204 : 409).end();
    }
    // Empty requests check for an existing copy without sending the song.
    if (req.headers["content-length"] === "0") return res.writeHead(404).end();

    res.writeHead(await publish(req, folder, path, size, hash)).end();
  } catch (error) {
    console.error("Sway library copy failed", error);
    res.writeHead(500).end();
  }
}

async function publish(req, folder, path, size, hash) {
  await mkdir(folder, { recursive: true });
  const temporary = join(folder, "." + randomUUID() + ".tmp");
  try {
    const digest = createHash("sha256");
    const output = createWriteStream(temporary, { flags: "wx", mode: 0o600 });
    req.on("data", chunk => digest.update(chunk));
    await pipeline(req, output);
    if (output.bytesWritten !== size || digest.digest("hex") !== hash)
      return 400;

    // Publish a complete file without replacing a concurrent import.
    try {
      await link(temporary, path);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const other = await lstat(path);
      return other.isFile() && other.size === size ? 204 : 409;
    }
    return 201;
  } finally {
    await rm(temporary, { force: true });
  }
}
