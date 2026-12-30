import { RefreshCw, Usb } from "lucide-react";
import { Button } from "./Button";
import { enablePartyMix, rescanDevices } from "./partyMix";
import { useMix } from "./store";

export function RescanDevices() {
  const busy = useMix((s) => s.routing || s.midiPending);
  return (
    <Button
      type="button"
      className="rescan-devices"
      onClick={rescanDevices}
      disabled={busy}
      aria-label="Rescan devices"
      title="Rescan audio outputs and Party Mix"
    >
      <RefreshCw size={14} />
      {busy ? "Scanning" : "Rescan"}
    </Button>
  );
}

export function PartyMixControl() {
  const enabled = useMix((s) => s.partyMixEnabled);
  const controller = useMix((s) => s.controller);
  const error = useMix((s) => s.midiError);
  const pending = useMix((s) => s.midiPending);
  const status = !enabled
    ? "MIDI off"
    : error ||
      (controller ? "Connected" : pending ? "Connecting…" : "Waiting for USB");
  return (
    <label
      className="party-mix"
      title={controller || "Original Numark Party Mix MIDI controller"}
    >
      <Usb size={17} />
      <span>Party Mix</span>
      <small role="status" data-connected={!!controller && !error}>
        {status}
      </small>
      <input
        type="checkbox"
        role="switch"
        aria-label="Party Mix MIDI"
        checked={enabled}
        onChange={(e) => void enablePartyMix(e.target.checked)}
      />
    </label>
  );
}
