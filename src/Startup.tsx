import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Library, Speaker } from "lucide-react";
import { Button } from "./Button";
import { OutputFields, useOutputSelection } from "./OutputSelectors";
import { PartyMixControl, RescanDevices } from "./PartyMixControl";
import { StudioBrand } from "./StudioBrand";
import { connect } from "./partyMix";
import { useMix } from "./store";

function SoundWave() {
  return (
    <svg
      className="launch-wave"
      viewBox="0 0 560 180"
      fill="none"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${30 + i * 3.6} C145 ${250 - i * 4}, 230 ${-142 + i * 7}, 374 ${90 + i * 1.6} S540 ${40 + i * 4}, 590 60`}
        />
      ))}
    </svg>
  );
}

function LibraryStatus() {
  const busy = useMix((s) => s.busy);
  const count = useMix((s) => s.count);
  return (
    <div className="launch-library" role="status">
      <Library size={15} />
      {busy ||
        (count
          ? `${count.toLocaleString()} ${count === 1 ? "track" : "tracks"} in library`
          : "Library ready")}
    </div>
  );
}

function Setup({ enter }: { enter: () => void }) {
  const selection = useOutputSelection();
  const { message, canApply, apply, dirty } = selection;
  const hasOutput = useMix((s) => !!s.masterId);
  const desktop = !!window.studio;
  return (
    <form
      className="launch-controls"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!desktop) return enter();
        if (!canApply) return;
        if ((!dirty && hasOutput) || (await apply())) enter();
      }}
    >
      {desktop ? (
        <>
          <div className="launch-controls-title">
            <h2>Audio setup</h2>
            <RescanDevices />
          </div>
          <OutputFields selection={selection} preview />
          <PartyMixControl />
          {message && <p role="alert">{message}</p>}
        </>
      ) : (
        <>
          <h2>Browser playback</h2>
          <div className="launch-device">
            <Speaker size={18} /> System output
          </div>
          <p>
            Open Sway on desktop to select separate master and headphone outputs
            or connect a Party Mix.
          </p>
        </>
      )}
      <Button
        className="launch-enter"
        disabled={desktop && !canApply}
        type="submit"
      >
        Enter studio <ArrowRight size={18} />
      </Button>
      {message && (!hasOutput || dirty || !canApply) && (
        <Button type="button" className="launch-skip" onClick={enter}>
          {hasOutput ? "Keep current outputs" : "Continue without audio"}
        </Button>
      )}
    </form>
  );
}

export function Startup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus();
    void connect();
    return () => element.close();
  }, []);
  if (!open) return null;
  const enter = () => dialog.current?.close();
  return (
    <dialog
      id="startup"
      ref={dialog}
      className="launch-art"
      aria-labelledby="welcome"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target === event.currentTarget)
          event.currentTarget.querySelector("form")?.requestSubmit();
      }}
      onClose={() => setOpen(false)}
    >
      <div className="launch-intro">
        <StudioBrand />
        <h1 id="welcome">Welcome</h1>
        <SoundWave />
        <LibraryStatus />
      </div>
      <Setup enter={enter} />
    </dialog>
  );
}
