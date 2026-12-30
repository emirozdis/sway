import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";

type TrackEditProps = {
  title: string;
  icon: ReactNode;
  changed: boolean;
  saveLabel: string;
  save: () => Promise<void>;
  close: () => void;
  children: ReactNode;
};

export function TrackEditDialog({
  title, icon, changed, saveLabel, save, close, children,
}: TrackEditProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit() {
    if (saving || !changed) return;
    setSaving(true);
    try {
      await save();
      dialog.current?.close();
    } catch {
      setFailed(true);
      setSaving(false);
      dialog.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="library-dialog track-edit"
      aria-label={title}
      onCancel={event => {
        if (saving) event.preventDefault();
      }}
      onClose={close}
    >
      <form onSubmit={event => {
        event.preventDefault();
        void submit();
      }}>
        <h2 className="dialog-heading">{icon} {title}</h2>
        <fieldset disabled={saving}>{children}</fieldset>
        {failed && <p role="alert">Couldn’t save changes. Check library storage and try again.</p>}
        <footer>
          <Button type="button" disabled={saving} onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !changed}>
            {saving ? "Saving…" : saveLabel}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
