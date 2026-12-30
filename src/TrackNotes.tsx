import { memo, useState } from "react";
import { StickyNote } from "lucide-react";
import { Button } from "./Button";
import { TrackEditDialog } from "./TrackEditDialog";
import { saveTrackNote } from "./library";
import { SlidingText } from "./SlidingText";
import { inSandbox, set, toggleNotes, tracks, useMix } from "./store";
import type { Track } from "./tracks";
import "./trackNotes.css";

export function NotesToggle() {
  const visible = useMix((s) => s.showNotes);
  return (
    <Button
      className="header-toggle"
      aria-pressed={visible}
      title={visible ? "Hide track notes" : "Show track notes"}
      onClick={toggleNotes}
    >
      <StickyNote size={14} /> Notes
    </Button>
  );
}

export function noteAction(track: Track) {
  return track.note ? "Edit note" : "Add note";
}

export function editNote(track: Track) {
  set({ editingNoteId: track.id });
}

export function LibraryNote({ track }: { track: Track }) {
  const sandbox = useMix(inSandbox);
  return (
    <Button
      disabled={sandbox}
      className="library-note"
      aria-label={"Edit note for " + track.title}
      title={track.note}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={() => editNote(track)}
    >
      <StickyNote size={13} />
    </Button>
  );
}

export const DeckTitle = memo(function DeckTitle({
  track,
  deck,
}: {
  track: Track;
  deck: string;
}) {
  const visible = useMix((s) => s.showNotes);
  useMix((s) => s.noteRevision);
  useMix((s) => s.revision);
  const preview = visible && track.note;
  const action = noteAction(track);
  const sandbox = useMix(inSandbox);
  return (
    <>
      <h2>
        <SlidingText auto>
          {preview && track.artist
            ? track.title + " · " + track.artist
            : track.title}
        </SlidingText>
      </h2>
      <p className="deck-byline">
        {!preview && <SlidingText auto>{track.artist}</SlidingText>}
        <Button
          disabled={sandbox}
          className="deck-note"
          aria-label={action + " on deck " + deck}
          aria-description={preview || undefined}
          title={preview || action}
          data-preview={preview ? "" : undefined}
          onClick={() => editNote(track)}
        >
          <StickyNote size={13} />
          {preview && (
            <SlidingText auto>{preview.replace(/\n+/g, " · ")}</SlidingText>
          )}
        </Button>
      </p>
    </>
  );
});

export function TrackNoteEditor() {
  const id = useMix((s) => s.editingNoteId);
  const track = id === null ? undefined : tracks[id];
  return track ? <NoteDialog key={track.id} track={track} /> : null;
}

function NoteDialog({ track }: { track: Track }) {
  const [draft, setDraft] = useState(track.note ?? "");
  return (
    <TrackEditDialog
      title={noteAction(track)}
      icon={<StickyNote size={16} />}
      changed={draft.trim() !== (track.note ?? "")}
      saveLabel={track.note && !draft.trim() ? "Remove note" : "Save note"}
      save={() => saveTrackNote(track, draft)}
      close={() => set({ editingNoteId: null })}
    >
      <p>{[track.title, track.artist].filter(Boolean).join(" · ")}</p>
      <textarea
        aria-label="Track note"
        placeholder="Mix in at bar 17, loop the last 8 beats…"
        rows={4}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
    </TrackEditDialog>
  );
}
