export type Playlist = { source: string; name: string; ids: number[] };

export function createPlaylist(name: string, ids: number[] = []): Playlist {
  return { source: "local:" + crypto.randomUUID(), name: name.trim(), ids };
}

export function addTracks(entry: Playlist, ids: number[]): Playlist {
  const existing = new Set(entry.ids);
  const additions = [...new Set(ids)].filter(id => !existing.has(id));
  return additions.length ? { ...entry, ids: [...entry.ids, ...additions] } : entry;
}

// Edit by position so repeated recordings in imported sets stay independent.
export function editPosition(entry: Playlist, index: number, target?: number): Playlist {
  if (index < 0 || index >= entry.ids.length) return entry;
  if (target !== undefined && (target < 0 || target >= entry.ids.length)) return entry;
  const ids = entry.ids.slice();
  const [id] = ids.splice(index, 1);
  if (target !== undefined) ids.splice(target, 0, id);
  return { ...entry, ids };
}
