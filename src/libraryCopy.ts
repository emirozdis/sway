import { audioName } from "./audioFile.ts";
import type { RecordData } from "./tracks";

export async function audioDigest(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export class LibraryCopyError extends Error {}

type Recording = Pick<RecordData, "identity" | "title" | "artist" | "download" | "audioHash">;

export async function copyRecording(track: Recording, file: Blob, restoring = false) {
  const hash = track.audioHash ?? await audioDigest(await file.arrayBuffer());
  const headers = {
    "Content-Type": "application/octet-stream",
    "X-Sway-Hash": hash,
    "X-Sway-Size": String(file.size),
    "X-Sway-Name": encodeURIComponent(audioName(track)),
  };
  const send = (body?: Blob) => fetch("/sway-library", { method: "POST", headers, body });
  if (restoring) {
    const check = await send();
    if (check.ok) return hash;
    if (check.status !== 404) throw new LibraryCopyError("Could not check the Sway Library folder");
  }
  const result = await send(file);
  if (!result.ok) throw new LibraryCopyError("Could not save audio to Documents/Music/Sway Library");
  return hash;
}
