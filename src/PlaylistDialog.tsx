import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ListMusic, X } from "lucide-react";
import { Button } from "./Button";
import { SlidingText } from "./SlidingText";
import { createPlaylist, type Playlist } from "./playlist";
import { trackMatcher } from "./search";
import { tracks, type Track } from "./tracks";
import "./playlists.css";

export type PlaylistAction =
  | { kind: "create" }
  | { kind: "rename"; playlist: Playlist }
  | { kind: "add"; playlist: Playlist }
  | { kind: "pick"; track: Track };

const titles = {
  create: "New playlist",
  rename: "Rename playlist",
  add: "Add tracks",
  pick: "Add to playlist",
};

function TrackPicker({
  selected,
  toggle,
  existing,
}: {
  selected: Set<number>;
  toggle: (id: number) => void;
  existing: number[];
}) {
  const [query, search] = useState("");
  const included = new Set(existing);
  const matches = trackMatcher(query);
  const available = tracks.filter((t) => !included.has(t.id) && matches(t));
  return (
    <>
      <input
        aria-label="Search library"
        placeholder="Search library by title, artist or folder"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="playlist-options">
        {available.map((t) => (
          <label key={t.id}>
            <input
              type="checkbox"
              checked={selected.has(t.id)}
              onChange={() => toggle(t.id)}
            />
            <img src={t.art} width={32} height={32} loading="lazy" alt="" />
            <span>
              <SlidingText>{t.title}</SlidingText>
              <small>
                <SlidingText>
                  {[t.artist, t.folder].filter(Boolean).join(" · ")}
                </SlidingText>
              </small>
            </span>
          </label>
        ))}
        {!available.length && (
          <p>
            {query.trim()
              ? "No matching tracks to add."
              : "All library tracks are in this playlist."}
          </p>
        )}
      </div>
    </>
  );
}

export function PlaylistDialog({
  action,
  playlists,
  close,
  save,
  add,
}: {
  action: PlaylistAction;
  playlists: Playlist[];
  close: () => void;
  save: (entry: Playlist) => boolean;
  add: (entry: Playlist, ids: number[]) => boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, rename] = useState(
    action.kind === "rename" ? action.playlist.name : "",
  );
  const [selected, select] = useState(new Set<number>());
  const [error, setError] = useState("");
  const picking = action.kind === "pick";
  const adding = action.kind === "add";
  const title = titles[action.kind];
  const duplicate = playlists.some(
    (p) =>
      p.name.toLowerCase() === name.trim().toLowerCase() &&
      (action.kind !== "rename" || p.source !== action.playlist.source),
  );

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const input = dialog.querySelector("input");
    input?.focus();
    if (action.kind === "rename") input?.select();
    return () => dialog.close();
  }, [action]);

  function finish(saved: boolean) {
    if (saved) close();
    else setError("Could not save playlists. Check storage permissions.");
  }

  const addLabel =
    selected.size === 0
      ? "Add tracks"
      : selected.size === 1
        ? "Add 1 track"
        : `Add ${selected.size} tracks`;
  const submitLabel = {
    create: "Create playlist",
    rename: "Save changes",
    add: addLabel,
    pick: "Create and add",
  }[action.kind];

  return createPortal(
    <dialog
      ref={ref}
      className="library-dialog playlist-dialog"
      aria-label={title}
      onCancel={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const ids = picking
            ? [action.track.id]
            : [...selected].filter((id) => tracks[id]);
          if (adding) return finish(add(action.playlist, ids));
          if (!name.trim() || duplicate) return;
          finish(
            save(
              action.kind === "rename"
                ? { ...action.playlist, name: name.trim() }
                : createPlaylist(name, ids),
            ),
          );
        }}
      >
        <div className="dialog-heading playlist-heading">
          <ListMusic size={19} />
          <strong>{title}</strong>
          <Button type="button" aria-label="Close" onClick={close}>
            <X size={16} />
          </Button>
        </div>
        {picking && (
          <>
            <SlidingText>
              {[action.track.artist, action.track.title]
                .filter(Boolean)
                .join(" – ")}
            </SlidingText>
            {!!playlists.length && (
              <div className="playlist-options">
                {playlists.map((entry) => {
                  const included = entry.ids.includes(action.track.id);
                  return (
                    <Button
                      type="button"
                      key={entry.source}
                      disabled={included}
                      onClick={() => finish(add(entry, [action.track.id]))}
                    >
                      <ListMusic size={16} />
                      <SlidingText>{entry.name}</SlidingText>
                      {included && (
                        <Check size={16} aria-label="Already added" />
                      )}
                    </Button>
                  );
                })}
              </div>
            )}
          </>
        )}
        {adding ? (
          <SlidingText>{action.playlist.name}</SlidingText>
        ) : (
          <label>
            {picking ? "New playlist" : "Playlist name"}
            <input
              placeholder="Playlist name"
              value={name}
              onChange={(e) => rename(e.target.value)}
              maxLength={120}
              required
            />
          </label>
        )}
        {(adding || action.kind === "create") && tracks.some(Boolean) && (
          <TrackPicker
            existing={adding ? action.playlist.ids : []}
            selected={selected}
            toggle={(id) =>
              select((previous) => {
                const next = new Set(previous);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        )}
        {(duplicate || error) && (
          <p role="alert">
            {duplicate ? "A playlist already has this name." : error}
          </p>
        )}
        <footer>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={adding ? !selected.size : !name.trim() || duplicate}
          >
            {submitLabel}
          </Button>
        </footer>
      </form>
    </dialog>,
    document.body,
  );
}
