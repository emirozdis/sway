import { useEffect, useRef } from "react";
import { tracks, useMix } from "./store";
import {
  grabWheel,
  releaseWheel,
  revolution,
  seekWheel,
  turnWheel,
} from "./jogWheel";
export function Platter({ i }: { i: number }) {
  const d = useMix((s) => s.decks[i]);
  const track = tracks[d.id];
  const drag = useRef<{
    id: number;
    angle: number | null;
    x: number;
    linear: boolean;
  } | null>(null);
  useEffect(() => {
    const cancel = () => release();
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [i, d.id]);
  function angle(e: React.PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2;
    const y = e.clientY - r.top - r.height / 2;
    return Math.hypot(x, y) < r.width * 0.18 ? null : Math.atan2(y, x);
  }
  function release(e?: React.PointerEvent<HTMLDivElement>) {
    const grip = drag.current;
    if (!grip || (e && grip.id !== e.pointerId)) return;
    drag.current = null;
    releaseWheel(i);
  }
  return (
    <div
      className="platter"
      data-gripped={d.jogging || undefined}
      data-vinyl={d.vinyl || undefined}
      role="slider"
      tabIndex={0}
      aria-label={"Jog deck " + "AB"[i]}
      aria-valuemin={0}
      aria-valuemax={track.len}
      aria-valuenow={Number(d.time.toFixed(2))}
      aria-valuetext={d.time.toFixed(2) + " seconds"}
      title={
        d.vinyl
          ? "Hold to stop · turn to scratch · release to resume"
          : "Turn to nudge playback or seek while paused"
      }
      onPointerDown={(e) => {
        if (e.button !== 0 || drag.current || d.jogging) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const start = angle(e);
        drag.current = {
          id: e.pointerId,
          angle: start,
          linear: start === null,
          x: e.clientX,
        };
        grabWheel(i);
      }}
      onPointerMove={(e) => {
        const grip = drag.current;
        if (!grip || grip.id !== e.pointerId) return;
        if (grip.linear) {
          const dx = e.clientX - grip.x;
          grip.x = e.clientX;
          turnWheel(
            i,
            (dx * revolution) / (Math.PI * e.currentTarget.offsetWidth),
          );
          return;
        }
        const previous = grip.angle;
        grip.angle = angle(e);
        if (previous === null || grip.angle === null) return;
        const delta = grip.angle - previous;
        // Take the shorter arc when crossing the +/- pi boundary.
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
        if (turn) turnWheel(i, (turn * revolution) / (2 * Math.PI));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        const step = e.shiftKey && track.bpm ? 60 / track.bpm : 0.05;
        const delta = {
          ArrowRight: step,
          ArrowUp: step,
          ArrowLeft: -step,
          ArrowDown: -step,
          Home: -track.len,
          End: track.len,
        }[e.key];
        if (delta === undefined) return;
        e.preventDefault();
        seekWheel(i, delta);
      }}
    >
      <div
        className="vinyl"
        style={{ transform: `rotate(${d.time / revolution}turn)` }}
      >
        <img src={track.art} alt="" draggable={false} />
      </div>
    </div>
  );
}
