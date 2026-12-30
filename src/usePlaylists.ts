import { useState } from "react";
import { toast } from "./store";
import type { Playlist } from "./playlist";
export type { Playlist } from "./playlist";

const key = "sway.playlists";
function readPlaylists(): Playlist[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return data.filter(
      (p: Playlist) =>
        typeof p?.name === "string" &&
        typeof p.source === "string" &&
        Array.isArray(p.ids) &&
        p.ids.every(Number.isSafeInteger),
    );
  } catch {
    return [];
  }
}

export function usePlaylists() {
  const [playlists, setPlaylists] = useState(readPlaylists);
  function update(next: Playlist[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setPlaylists(next);
      return true;
    } catch {
      toast("Could not save playlists. Check storage permissions.");
      return false;
    }
  }
  function savePlaylist(entry: Playlist) {
    return update([entry, ...playlists]);
  }
  function editPlaylist(entry: Playlist) {
    return update(
      playlists.map((p) => (p.source === entry.source ? entry : p)),
    );
  }
  function removePlaylist(entry: Playlist) {
    return (
      confirm(
        "Remove “" +
          entry.name +
          "” from Sway? Your tracks will stay in the library.",
      ) && update(playlists.filter((p) => p.source !== entry.source))
    );
  }
  return { playlists, savePlaylist, editPlaylist, removePlaylist };
}
