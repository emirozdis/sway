import { get, set, toast, useMix } from "./store";
export type StereoPair = {
  id: string;
  device: string;
  label: string;
  offset: number;
  party: boolean;
  isDefault: boolean;
};
export type Choice = { master: string; cue: string };
const key = "sway.outputs.v1";
export function preferences(): Choice {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    if (typeof v?.master === "string" && typeof v?.cue === "string") return v;
  } catch {}
  return { master: "auto", cue: "auto" };
}
export function resolveOutputs(list: StereoPair[], choice: Choice) {
  const find = (id: string) => list.find((x) => x.id === id);
  const master =
    choice.master === "auto"
      ? (list.find((x) => x.party && !x.offset) ??
        list.find((x) => x.isDefault && !x.offset) ??
        list[0])
      : find(choice.master);
  const cue =
    choice.cue === "auto"
      ? list.find((x) => x.party && x.offset === 2 && x.id !== master?.id)
      : find(choice.cue);
  const conflict = !!master && master.id === cue?.id;
  const warning = !master
    ? "Master unavailable. Choose a connected output."
    : conflict
      ? "Master and headphones need different stereo pairs."
      : !cue && !["auto", "off"].includes(choice.cue)
        ? "Headphones disconnected. Cue is off."
        : "";
  return {
    master,
    cue: conflict || !master ? undefined : cue,
    warning,
    conflict,
  };
}
function cueState(cueId: string) {
  const { decks } = get();
  if (cueId || !decks.some((d) => d.monitor)) return { cueId };
  return {
    cueId,
    decks: decks.map((d) => (d.monitor ? { ...d, monitor: false } : d)),
  };
}
// A device-change event must not move a rehearsal to a different pair.
// Rescan after the headphone program has been discarded.
let rescanPending = false;
useMix.subscribe((s, old) => {
  if (old.liveMix && !s.liveMix && rescanPending) {
    rescanPending = false;
    void route();
  }
});
let work = Promise.resolve(false);
export function route(choice?: Choice, force = false) {
  work = work.then(async () => {
    const api = window.studio;
    if (!api) return false;
    if (get().liveMix) {
      if (!choice) {
        rescanPending = true;
        toast("Devices changed · Exit sandbox to rescan outputs");
      }
      return false;
    }
    set({ routing: true, outputError: "" });
    try {
      const devices = await api.devices();
      set({ devices });
      const requested = choice ?? preferences();
      const { master, cue, warning, conflict } = resolveOutputs(
        devices,
        requested,
      );
      if (
        choice &&
        (conflict ||
          !master ||
          (warning && requested.cue !== get().selection.cue))
      ) {
        set({ outputError: warning });
        return false;
      }
      const mainId = master?.id ?? "",
        cueId = cue?.id ?? "";
      const s = get();
      if (force || s.masterId !== mainId || s.cueId !== cueId) {
        await api.output(mainId, cueId);
      }
      set({
        selection: requested,
        masterId: mainId,
        ...cueState(cueId),
        output: master?.label ?? "",
        outputError: warning,
      });
      if (choice)
        try {
          localStorage.setItem(key, JSON.stringify(choice));
        } catch {
          set({ outputError: "Output changed for this session only." });
        }
      return true;
    } catch (error) {
      const message =
        String(error).split("Error: ").pop() || "Audio unavailable";
      set({
        outputError: message,
        ...(message.includes("Audio disconnected")
          ? { output: "", masterId: "", ...cueState("") }
          : {}),
      });
      return false;
    } finally {
      set({ routing: false });
    }
  });
  return work;
}
