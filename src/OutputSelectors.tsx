import { useState } from "react";
import { Headphones, Speaker } from "lucide-react";
import { Button } from "./Button";
import { SlidingText, SlidingSelect } from "./SlidingText";
import { useMix } from "./store";
import { resolveOutputs, route, type Choice } from "./outputs";

export function useOutputSelection() {
  const selection = useMix((s) => s.selection);
  const devices = useMix((s) => s.devices);
  const routing = useMix((s) => s.routing);
  const outputError = useMix((s) => s.outputError);
  const [draft, change] = useState<Choice>();
  const [attempt, setAttempt] = useState<Choice>();
  const choice = draft ?? selection;
  const resolved = resolveOutputs(devices, choice);
  const dirty =
    choice.master !== selection.master || choice.cue !== selection.cue;
  // Validation follows the draft. Only show an engine error for the
  // selection that was actually sent to the device.
  const error = !dirty || attempt === choice ? outputError : "";
  return {
    choice,
    change,
    devices,
    routing,
    resolved,
    dirty,
    message: error || (dirty ? resolved.warning : ""),
    canApply: !routing && !!resolved.master && !resolved.conflict,
    apply: () => {
      setAttempt(choice);
      return route(choice);
    },
  };
}

export function OutputFields({
  selection,
  preview = false,
}: {
  selection: ReturnType<typeof useOutputSelection>;
  preview?: boolean;
}) {
  const { choice, change, devices, routing, resolved } = selection;
  const masterId = useMix((s) => s.masterId);
  const cueId = useMix((s) => s.cueId);
  return (["master", "cue"] as const).map((k) => {
    const isMaster = k === "master";
    const title = isMaster ? "Master output" : "Headphones";
    const Icon = isMaster ? Speaker : Headphones;
    const value = choice[k];
    const selected = devices.find((x) => x.id === value);
    const missing = !["off", "auto"].includes(value) && !selected;
    const active = preview
      ? resolved[k]
      : devices.find((x) => x.id === (isMaster ? masterId : cueId));
    const target = active?.label ?? (isMaster ? "Unavailable" : "Off");
    const caption = selected
      ? selected.label +
        (selected.isDefault && !selected.offset ? " (system)" : "")
      : missing
        ? "Disconnected"
        : value === "auto"
          ? preview
            ? "Auto · " + target
            : "Automatic"
          : "Off";
    return (
      <label key={k}>
        <span>
          {preview && <Icon size={16} />}
          {title}
        </span>
        <SlidingSelect caption={caption}>
          <select
            aria-label={title}
            disabled={routing}
            value={value}
            onChange={(e) => change({ ...choice, [k]: e.target.value })}
          >
            <option value="auto">Automatic</option>
            {!isMaster && <option value="off">Off</option>}
            {missing && (
              <option value={value} disabled>
                Disconnected
              </option>
            )}
            {devices.map((x) => (
              <option value={x.id} key={x.id}>
                {x.label}
                {x.isDefault && !x.offset ? " (system)" : ""}
              </option>
            ))}
          </select>
        </SlidingSelect>
        {!preview && (
          <small>
            <SlidingText auto>{target}</SlidingText>
          </small>
        )}
      </label>
    );
  });
}

export function OutputSelectors() {
  const selection = useOutputSelection();
  const { change, routing, message, dirty, canApply, apply } = selection;
  return (
    <section className="output-selectors">
      <OutputFields selection={selection} />
      {message && <p role="status">{message}</p>}
      {dirty && (
        <div>
          <Button disabled={routing} onClick={() => change(undefined)}>
            Cancel
          </Button>
          <Button
            disabled={!canApply}
            onClick={async () => {
              if (await apply()) change(undefined);
            }}
          >
            Apply outputs
          </Button>
        </div>
      )}
    </section>
  );
}
