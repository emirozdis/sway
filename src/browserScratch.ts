import source from "./scratch.worklet.js?raw";
import { toast } from "./store";

let moduleReady: Promise<void> | undefined;
async function register(context: AudioContext) {
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  );
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function browserScratch(context: AudioContext, destination: AudioNode) {
  let node: AudioWorkletNode | undefined;
  let request: AbortController | undefined;
  let target: number | undefined;
  let unavailable = false;
  async function load(url?: string) {
    request?.abort();
    node?.port.postMessage({ channels: null });
    target = undefined;
    unavailable = false;
    if (!url) return;
    request = new AbortController();
    const { signal } = request;
    try {
      await (moduleReady ??= register(context));
      if (signal.aborted) return;
      const response = await fetch(url, { signal });
      const buffer = await context.decodeAudioData(
        await response.arrayBuffer(),
      );
      if (signal.aborted) return;
      if (!node) {
        node = new AudioWorkletNode(context, "sway-scratch", {
          numberOfInputs: 0,
          outputChannelCount: [2],
        });
        node.connect(destination);
      }
      const channels = Array.from(
        { length: Math.min(2, buffer.numberOfChannels) },
        (_, c) => buffer.getChannelData(c).slice(),
      );
      node.port.postMessage(
        { channels, start: target, target },
        channels.map((c) => c.buffer),
      );
    } catch (error) {
      if (signal.aborted) return;
      unavailable = true;
      console.warn("Scratch audio unavailable", error);
    }
  }
  function move(time?: number) {
    if (time === target) return;
    const start = target === undefined ? time : undefined;
    if (start !== undefined) {
      void context.resume();
      if (unavailable) toast("Scratch audio unavailable · Scrubbing silently");
    }
    target = time;
    node?.port.postMessage({ start, target });
  }
  return { load, move };
}
