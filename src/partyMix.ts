import { stemsAt } from "./tracks";
import { encoderTurn, toggleScratch } from "./jogWheel";
// Original Party Mix wire protocol. Reference: Mixxx Numark-Party-Mix.midi.xml.
import {
  get,
  set,
  edit,
  load,
  tracks,
  manualControl,
  toggleMonitor,
  useMix,
  savePartyMixEnabled,
  padOffset,
  pressPad,
  synchronize,
  toast,
  clamp,
} from "./store";
import { route } from "./outputs";
import { idleAnalysisClock } from "./idleAnalysis";
import { meterLevel } from "./audio";
import { createPartyLights, lightInterval } from "./partyLights";
import { createPitchFader } from "./pitchFader";
import { centeredMidi } from "./mixer";
// The hardware rotates through four mode notes. Each press advances Sway once.
const modeNotes = [0, 11, 14, 24];
const modeLights = { "Hot Cues": 0, "Remix Points": 11, Stems: 14 };
const monitorNote = 0x1b;
const partyLightCCs = [64, 66, 67];
const createPitchFaders = () => [createPitchFader(), createPitchFader()];
let pitchFaders = createPitchFaders();
let partyLights = createPartyLights();
function sendPartyLights(port: MIDIOutput, values: number[]) {
  partyLightCCs.forEach((cc, i) => port.send([176, cc, values[i]]));
}
// A quick note-off identifies a momentary button. A latched button sends
// its first note-off on the next press, then alternates on and off.
const releaseWindowMs = 300;
const monitorButtons = new Map<number, "momentary" | "latched" | number>();

function monitorInput(i: number, press: boolean, time: number) {
  const button = monitorButtons.get(i);
  if (press) {
    if (button === undefined) monitorButtons.set(i, time);
    else if (typeof button === "number") monitorButtons.set(i, "momentary");
  } else if (typeof button === "number") {
    monitorButtons.set(i, time - button < releaseWindowMs ? "momentary" : "latched");
  }
  if (press || monitorButtons.get(i) === "latched") {
    toggleMonitor(i);
    if (get().cueId) return; // Store feedback already updated the LED.
  }
  monitorLight(i, true);
}

let input: MIDIInput | undefined, output: MIDIOutput | undefined;
const leds = new Map<number, boolean>();
function light(ch: number, n: number, on: boolean, force = false) {
  if (!output || output.state !== "connected") return;
  const key = ch * 128 + n;
  if (!force && leds.get(key) === on) return;
  output.send([(on ? 144 : 128) + ch, n, on ? 127 : 0]);
  leds.set(key, on);
}
function monitorLight(i: number, force = false) {
  const { cueId, decks } = get();
  light(i, monitorNote, !!cueId && decks[i].monitor, force);
}
function feedback() {
  get().decks.forEach((d, i) => {
    light(i, 0, d.play);
    light(i, 1, d.id >= 0 && !d.play);
    light(i, 2, d.sync);
    light(i, 7, d.vinyl);
    monitorLight(i);
    for (const note of modeNotes)
      light(i + 4, note, note === modeLights[d.mode]);
    for (let j = 0; j < 4; j++) {
      const on = d.id >= 0 &&
        (d.mode === "Stems" ? !d.muted[j] : d.cues[padOffset(d) + j] >= 0);
      light(i + 4, 20 + j, on);
    }
  });
}
function browse(step: number) {
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(".track-grid .item"),
  );
  const current = rows.findIndex((r) => r.classList.contains("selected"));
  const row = rows[clamp(current < 0 ? 0 : current + step, rows.length - 1)];
  row?.click();
  row?.scrollIntoView({ block: "nearest" });
}
export function midi(data: Uint8Array, time = performance.now()) {
  // Ignore MIDI clock/active sensing and other system messages.
  if (data[0] >= 0x80 && data[0] < 0xf0) idleAnalysisClock.activity();
  const [status, n, v] = data,
    ch = status & 15,
    i = ch & 1,
    type = status & 240;
  const press = type === 144 && v > 0,
    delta = v > 63 ? v - 128 : v,
    f = v / 127;
  const s = get(),
    d = s.decks[i],
    t = tracks[d.id];
  if (status === 191) {
    if (n === 8) manualControl(100 * centeredMidi(v));
    if (n === 10) set({ master: 100 * f });
    if (n === 12) set({ head: f });
    if (n === 13) set({ blend: centeredMidi(v) });
    if (n === 0) browse(Math.sign(delta));
    return;
  }
  if (status === 159 && press) {
    if (n === 0) {
      const row = document.querySelector<HTMLElement>(".track-grid .selected");
      if (row) row.focus();
      else browse(0);
    }
    if (n === 2 || n === 3) {
      const selected =
        document.querySelector<HTMLElement>(".track-grid .selected") ??
        document.querySelector<HTMLElement>(".track-grid .item");
      if (selected) load(n - 2, Number(selected.dataset?.trackId ?? selected.id.slice(6)));
    }
    return;
  }
  if (ch === 4 || ch === 5) {
    if (!press || !t) return;
    if (modeNotes.includes(n)) {
      const mode = d.mode === "Hot Cues" ? "Remix Points"
        : d.mode === "Remix Points" && stemsAt(t, d.time) ? "Stems" : "Hot Cues";
      // Refresh even the unchanged LEDs if the device advanced its own bank.
      for (const note of modeNotes) leds.delete(ch * 128 + note);
      edit(i, { mode, editing: false, secondPage: false });
      toast("AB"[i] + " · " + mode);
      return;
    }
    if (n >= 20 && n <= 23) pressPad(i, n - 20);
    return;
  }
  if (ch > 1) return;
  if (type === 176) {
    if (n === 23) edit(i, { gain: 2 * centeredMidi(v) });
    if (n === 28) edit(i, { volume: 100 * f });
    if (n === 24 || n === 25) {
      const eq = d.eq.slice();
      eq[n === 24 ? 0 : 1] = 100 * centeredMidi(v);
      edit(i, { eq });
    }
    if (n === 9 && t?.bpm && d.tempo) {
      const tempo = pitchFaders[i](v, t.bpm, d.tempo);
      if (tempo !== undefined) edit(i, { tempo, sync: false });
    }
    if (n === 6 && t && delta) encoderTurn(i, delta);
    return;
  }
  if (type !== 144 && type !== 128) return;
  if (n === 7 && press) {
    toggleScratch(i);
  }
  if (n === monitorNote) {
    monitorInput(i, press, time);
    return;
  }
  if (!t) return;
  if (n === 0 && press) {
    edit(i, { cueHeld: false, play: d.cueHeld || !d.play });
  }
  if (n === 2 && press) synchronize(i);
  if (n === 1) {
    const time = d.cues[Math.max(0, d.pad)];
    if (press) {
      edit(i, { cueHeld: !d.play, play: !d.play, time, start: -1 });
    } else if (d.cueHeld) {
      edit(i, { cueHeld: false, play: false, time });
    }
  }
}

let access: MIDIAccess | undefined;
let stopFeedback: (() => void) | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;

function matches(port: MIDIPort) {
  return port.state === "connected" &&
    /party\s*mix\b/i.test(port.name ?? "") &&
    !/mix\s*(ii|2|live)\b/i.test(port.name ?? "");
}

function releaseInput(resetDecks: boolean) {
  monitorButtons.clear();
  pitchFaders = createPitchFaders();
  if (!input) return;
  input.onmidimessage = null;
  void input.close?.().catch(console.error);
  input = undefined;
  get().decks.forEach((d, i) => {
    if (d.id < 0 || (!resetDecks && !d.cueHeld && !d.jogging && !d.bend)) return;
    edit(i, {
      ...(resetDecks ? { monitor: false, effect: 0, sample: -1 } : {}),
      ...(d.cueHeld ? { play: false, cueHeld: false } : {}),
      bend: 0,
      jogging: false,
    });
  });
}

async function scan(ports: MIDIAccess) {
  if (!get().partyMixEnabled) return;
  const next = [...ports.inputs.values()].find(matches);
  const out = [...ports.outputs.values()].find(matches);
  if (next === input && out === output) return;
  clearTimeout(retry);
  if (input !== next) {
    releaseInput(!next);
    input = next;
    if (input)
      input.onmidimessage = (e) => {
        if (e.data && !globalThis.document?.getElementById("startup"))
          midi(e.data, e.timeStamp);
      };
  }
  output = out;
  partyLights = createPartyLights();
  leds.clear();
  set({ controller: input?.name ?? "", midiError: "" });
  if (out) {
    try {
      await out.open();
      if (output !== out) return;
      if (ports.sysexEnabled) out.send([240, 0, 1, 63, 56, 72, 247]);
      leds.clear();
      feedback();
    } catch (e) {
      if (output !== out) return;
      console.error(e);
      output = undefined;
      set({ midiError: "LED output unavailable" });
      toast("Party Mix LED output unavailable");
    }
  }
  await route();
  if (next && input === next && !get().cueId && get().selection.cue === "auto")
    retry = setTimeout(() => void route(), 1800);
}

function watch(ports: MIDIAccess) {
  ports.onstatechange = () => void scan(ports).catch(console.error);
  const unsubscribe = useMix.subscribe(feedback);
  let monitorElapsed = 0;
  const timer = setInterval(() => {
    if (!output || output.state !== "connected") return;
    // Recover missed LED writes even while both decks are idle.
    monitorElapsed += lightInterval;
    if (monitorElapsed >= 480) {
      monitorElapsed = 0;
      get().decks.forEach((_, i) => monitorLight(i, true));
    }
    sendPartyLights(
      output,
      partyLights(
        meterLevel(2), meterLevel(2, true),
        meterLevel(0, true, true), meterLevel(1, true, true),
      ),
    );
  }, lightInterval);
  return () => {
    ports.onstatechange = null;
    unsubscribe();
    clearInterval(timer);
    clearTimeout(retry);
  };
}

export async function connect() {
  const { partyMixEnabled, midiPending } = get();
  if (!window.studio || !partyMixEnabled || (midiPending && !access)) return;
  if (!navigator.requestMIDIAccess) {
    set({ midiError: "MIDI unavailable" });
    return;
  }
  set({ midiPending: true, midiError: "" });
  try {
    access ??= await navigator.requestMIDIAccess({ sysex: true })
      .catch(() => navigator.requestMIDIAccess());
    if (!get().partyMixEnabled) return;
    stopFeedback ??= watch(access);
    await scan(access);
  } catch (e) {
    console.error(e);
    set({ midiError: "Check MIDI permissions" });
  } finally {
    set({ midiPending: false });
  }
}

export function enablePartyMix(enabled: boolean) {
  savePartyMixEnabled(enabled);
  if (enabled) return connect();
  stopFeedback?.();
  stopFeedback = undefined;
  releaseInput(false);
  if (output?.state === "connected") sendPartyLights(output, [0, 0, 0]);
  void output?.close?.().catch(console.error);
  output = undefined;
  leds.clear();
  set({ controller: "", midiError: "" });
}

export function rescanDevices() {
  void connect();
  void route(undefined, true);
}
