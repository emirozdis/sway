import { Button } from "./Button";
import { LevelFader } from "./LevelFader";
import { PartyMixControl, RescanDevices } from "./PartyMixControl";
import { Fragment, useRef, useState } from "react";
import {
  useMix,
  set,
  edit,
  toast,
  resetPlayedSongs,
  setAutoAnalyzeWhenIdle,
} from "./store";
import { OutputSelectors } from "./OutputSelectors";
import { route } from "./outputs";
import { meterLevel } from "./audio";
import { SlidersHorizontal } from "lucide-react";
export function AudioPanel() {
  const dialog = useRef<HTMLDialogElement>(null);
  const { liveMix, playedThisSession, controller, output, cueId, head, blend, decks, autoAnalyzeWhenIdle, recording, recordingBusy } = useMix();
  const [opened, show] = useState(false);
  const playedCount = playedThisSession.size;
  return (
    <>
      <Button
        className="audio-open"
        title={controller || output || "Preferences"}
        aria-label="Audio preferences"
        onClick={() => {
          show(true);
          dialog.current?.showModal();
          if (window.studio && !liveMix) void route();
        }}
      >
        <SlidersHorizontal size={15} />
        {recording
          ? "REC"
          : controller
            ? "USB"
            : window.studio && !output
              ? "No output"
              : "Audio"}
      </Button>
      <dialog className="audio-panel" aria-label="Preferences" ref={dialog} onClose={() => show(false)}>
        <div>
          <strong>Preferences</strong>
          <Button onClick={() => dialog.current?.close()}>Close</Button>
        </div>
        <div className="played-setting">
          <span>
            <strong aria-live="polite">
              {playedCount} {playedCount === 1 ? "song" : "songs"} played {liveMix ? "in Sandbox" : "this session"}
            </strong>
            <small>Reset to include played songs in recommendations again.</small>
          </span>
          <Button disabled={!playedCount} onClick={resetPlayedSongs}>
            Reset played songs
          </Button>
        </div>
        {!window.studio ? (
          <p>
            Open the desktop app for native playback, analysis and USB control.
          </p>
        ) : (
          <>
            {liveMix ? (
              <p>Sandbox · Only your headphones hear these changes. Exit sandbox to change devices or recording.</p>
            ) : <div>
              <PartyMixControl />
              <RescanDevices />
            </div>}
            {opened && !liveMix && <OutputSelectors />}
            <label>
              Headphone level
              <LevelFader
                label="Headphone level"
                disabled={!cueId}
                value={head * 100}
                onChange={(value) => set({ head: value / 100 })}
              />
            </label>
            <label>
              {liveMix ? "Cue / sandbox" : "Cue / master"}
              <input
                type="range"
                disabled={!cueId}
                min={0}
                max={1}
                step={0.01}
                value={blend}
                onChange={(e) => set({ blend: +e.target.value })}
              />
            </label>
            {decks.map((d, i) => (
              <Fragment key={i}>
                <label>
                  Deck {"AB"[i]} FX
                  <select
                    value={d.effect}
                    disabled={d.id < 0}
                    onChange={(e) => edit(i, { effect: +e.target.value })}
                  >
                    {["Off", "Low pass", "High pass", "Drive", "Echo"].map(
                      (v, k) => <option key={k} value={k}>{v}</option>,
                    )}
                  </select>
                </label>
                {d.effect !== 0 && (
                  <label>
                    Deck {"AB"[i]} FX amount
                    <LevelFader
                      label={"Deck " + "AB"[i] + " FX amount"}
                      value={d.effectAmount}
                      format={(gain) => (gain * 100).toFixed(1) + "% wet"}
                      onChange={(effectAmount) => edit(i, { effectAmount })}
                    />
                  </label>
                )}
              </Fragment>
            ))}
            <label>
              Master peak / RMS{" "}
              <output>
                {[false, true]
                  .map((r) =>
                    meterLevel(2, r)
                      ? (20 * Math.log10(meterLevel(2, r))).toFixed(1)
                      : "−∞",
                  )
                  .join(" / ")}{" "}
                dBFS
              </output>
            </label>
            <section className="idle-analysis-setting" aria-label="Analysis settings">
              <label>
                <span>
                  <strong>Auto analyze when idle</strong>
                  <small>Analyze unprocessed tracks after 1 minute without activity or playback. A running analysis finishes before the queue pauses.</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Auto analyze when idle"
                  disabled={!!liveMix}
                  checked={autoAnalyzeWhenIdle}
                  onChange={(e) => setAutoAnalyzeWhenIdle(e.target.checked)}
                />
              </label>
            </section>
            <div>
              <Button
                disabled={!!liveMix || recordingBusy}
                onClick={async () => {
                  set({ recordingBusy: true });
                  try {
                    set({ recording: await window.studio!.record() });
                  } catch {
                    set({ recording: false });
                    toast("Recording failed");
                  } finally {
                    set({ recordingBusy: false });
                  }
                }}
              >
                {recording ? "Stop recording" : "Record WAV"}
              </Button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
