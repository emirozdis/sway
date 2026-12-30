import { useLayoutEffect, useState } from "react";
import { inSandbox, useMix } from "./store";

// View preferences, selection and search can change while rehearsing.
// Keep the live value until a sandbox edit and discard that edit on exit.
export function useSandboxState<T>(initial: T) {
  const sandbox = useMix(inSandbox);
  const [live, setLive] = useState(initial);
  const [draft, setDraft] = useState<{ value: T }>();
  useLayoutEffect(() => {
    if (!sandbox) setDraft(undefined);
  }, [sandbox]);
  return [
    sandbox && draft ? draft.value : live,
    (value: T) => sandbox ? setDraft({ value }) : setLive(value),
  ] as const;
}

export function useSandboxScroll() {
  useLayoutEffect(() => {
    let positions: [string, number][] = [];
    return useMix.subscribe((s, previous) => {
      if (!previous.liveMix && s.liveMix) {
        positions = ["aside", ".track-grid"].map(selector => [
          selector, document.querySelector(selector)?.scrollTop ?? 0,
        ]);
      }
      if (previous.liveMix && !s.liveMix) {
        requestAnimationFrame(() => {
          if (useMix.getState().liveMix) return;
          for (const [selector, top] of positions) {
            const el = document.querySelector(selector);
            if (el) el.scrollTop = top;
          }
        });
      }
    });
  }, []);
}
