import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "./Button";
import { saveTrackName } from "./library";
import { TrackEditDialog } from "./TrackEditDialog";
import type { Track } from "./tracks";

export function TrackNameEditor({ track, close }: { track: Track; close: () => void }) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const original = track.originalName;
  const changed = title.trim() !== track.title || artist.trim() !== track.artist;
  const empty = !title.trim();

  return (
    <TrackEditDialog
      title="Edit track info"
      icon={<Pencil size={16} />}
      changed={changed && !empty}
      saveLabel="Save changes"
      save={() => saveTrackName(track, { title, artist })}
      close={close}
    >
      <label>
        Title
        <input
          required
          aria-invalid={empty}
          value={title}
          onChange={event => setTitle(event.target.value)}
          onFocus={event => event.target.select()}
        />
      </label>
      {empty && <p role="alert">Enter a track title.</p>}
      <label>
        Artist
        <input
          value={artist}
          onChange={event => setArtist(event.target.value)}
        />
      </label>
      <p>Changes apply to this track everywhere in Sway.</p>
      {original && (
        <Button
          type="button"
          disabled={title === original.title && artist === original.artist}
          onClick={() => {
            setTitle(original.title);
            setArtist(original.artist);
          }}
        >
          Restore original
        </Button>
      )}
    </TrackEditDialog>
  );
}
