// Use a monotonic clock: changing the system clock must not trigger analysis.
export const IDLE_ANALYSIS_DELAY = 60_000;

export function createIdleClock(now = () => performance.now()) {
  let lastActive = now();
  return {
    activity() { lastActive = now(); },
    ready(enabled: boolean, busy: boolean) {
      if (!enabled || busy) {
        lastActive = now();
        return false;
      }
      return now() - lastActive >= IDLE_ANALYSIS_DELAY;
    },
  };
}

export const idleAnalysisClock = createIdleClock();

type Candidate = {
  id: number;
  summary?: unknown;
  analysis?: unknown;
  progress?: unknown;
  status?: string;
};

// A saved summary identifies a previously analyzed track. Leave cache
// verification/repair for deck loading, as before.
export function nextIdleTrack(tracks: (Candidate | undefined)[]) {
  return tracks.find(t => t && !t.summary && !t.analysis && !t.progress && !t.status);
}
