import { eqGain } from "./eq";
import { beatMarkers } from "./beatMarkers";
import { useRef, useEffect } from "react";
import { deckPosition, get, useMix, edit, tracks, wave, clamp } from "./store";

export const phraseColors: Record<string, string> = {
  Intro: "#999d99",
  Verse: "#789cbb",
  Chorus: "#db805f",
  Bridge: "#91a682",
  Build: "#d5ac62",
  Drop: "#cd5849",
  Break: "#83a59b",
  Outro: "#999d99",
};

export function Wave({ i, small = false }: { i: number; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  function seek(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect(),
      x = clamp((e.clientX - r.left) / r.width);
    const d = get().decks[i],
      t = tracks[d.id];
    if (!t) return;
    if (e.type === "pointerdown") {
      c.setPointerCapture(e.pointerId);
      c.dataset.time = String(d.time);
    }
    if (!c.hasPointerCapture(e.pointerId)) return;
    edit(i, {
      time: deckPosition(
        d,
        small
          ? x * t.len
          : clamp(
              Number(c.dataset.time) +
                ((x - 0.5) * get().zoom * 240) / (t.bpm || 60),
              t.len - 0.01,
            ),
      ),
      start: -1,
      pad: -1,
    });
  }
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext("2d")!;
    const theme = getComputedStyle(c);
    const color = theme.getPropertyValue(i ? "--b" : "--a").trim();
    const playhead = theme.getPropertyValue("--playhead").trim();
    let w = 0,
      h = 0,
      last = "",
      peakKey = "",
      peaks = new Float32Array(0),
      vocalShare = new Float32Array(0),
      bass = new Float32Array(0),
      treble = new Float32Array(0);
    let previousData: Uint8Array | undefined;
    function draw() {
      if (!w || !h) return;
      const { decks, zoom, revision, lyricRevision } = get(),
        d = decks[i],
        t = tracks[d.id],
        data = wave[d.id];
      if (!t) { ctx.clearRect(0, 0, w, h); last = ""; return; }
      if (data !== previousData) {
        previousData = data;
        last = peakKey = "";
      }
      const key = [
        revision,
        lyricRevision,
        d.eq,
        !!t.bands,
        d.id,
        t.bpm,
        t.analysis?.beats.length,
        d.time,
        d.start,
        d.loop,
        zoom,
        d.mode,
        d.cues,
      ].join();
      if (key === last) return;
      last = key;
      const bar = 240 / (t.bpm || 60),
        span = small ? t.len : zoom * bar,
        from = small ? 0 : d.time - span / 2;
      const pos = (time: number) => ((time - from) * w) / span;
      const height = small ? h - 5 : h - 19;
      const stems = window.studio && t.analysis?.stemPeaks;
      const nextPeakKey = [d.id, span, w, !!t.bands, !!stems].join();
      if (nextPeakKey !== peakKey) {
        peakKey = nextPeakKey;
        // Anchor peak buckets to the track so scrolling only moves their x positions.
        const samplesPerPixel = (span * 125) / w;
        const count = Math.ceil((t.len * w) / span);
        peaks = new Float32Array(count);
        vocalShare = new Float32Array(count);
        bass = new Float32Array(count);
        treble = new Float32Array(count);
        for (let x = 0; x < count; x++) {
          const first = Math.floor(x * samplesPerPixel);
          const end = Math.ceil((x + 1) * samplesPerPixel);
          let peak = 0, vocals = 0, instruments = 0;
          for (let sample = first; sample < end; sample++) {
            if (stems) {
              vocals += stems[0][sample] || 0;
              for (let k = 1; k < stems.length; k++)
                instruments += stems[k][sample] || 0;
            }
            if (t.bands) {
              bass[x] = Math.max(bass[x], t.bands.bass[sample] || 0);
              treble[x] = Math.max(treble[x], t.bands.treble[sample] || 0);
            }
            peak = Math.max(peak, data[sample] || 0);
          }
          vocalShare[x] = vocals / Math.max(1, vocals + instruments);
          peaks[x] = peak / 100;
          // Reserve the unfiltered portion of the envelope for the midrange.
          const sum = bass[x] + treble[x];
          const weight = Math.max(sum, peak, 1);
          bass[x] = t.bands ? bass[x] / weight : 0;
          treble[x] /= weight;
        }
      }
      ctx.clearRect(0, 0, w, h);
      const { phrases } = d;
      const stripY = small ? h - 4 : height;
      ctx.font = "600 11px system-ui";
      phrases.forEach(({ start, label }, j) => {
        const x = pos(start);
        const end = pos(phrases[j + 1]?.start ?? t.len);
        const left = Math.max(0, x + 1);
        const right = Math.min(w, end);
        if (right <= left) return;
        const ink = phraseColors[label] ?? "#888888";
        if (!small) {
          ctx.fillStyle = ink + "10";
          ctx.fillRect(left, 0, right - left, height);
          ctx.fillStyle = ink + "85";
          ctx.fillRect(x, 0, 1, height);
          ctx.fillStyle = ink + "55";
          ctx.fillRect(left, stripY, right - left, 17);
          ctx.fillStyle = "#f2f2ef";
          const width = ctx.measureText(label).width;
          // Keep the playhead clear of the text as the phrase scrolls.
          const center = w / 2;
          const l =
            left < center && right > center && right - center > center - left
              ? center
              : left;
          const r = l < center && right > center ? center : right;
          if (r - l > width + 12)
            ctx.fillText(label, (l + r - width) / 2, h - 6);
        }
        ctx.fillStyle = ink;
        ctx.fillRect(left, stripY, right - left, small ? 3 : 2);
      });
      const marks = small ? [] : beatMarkers(t.analysis?.beats, t.analysis?.bars, t.bpm, from, from + span, t.len);
      for (const mark of marks) {
        ctx.fillStyle = mark.downbeat ? "#ffffff48" : "#ffffff22";
        ctx.fillRect(Math.round(pos(mark.time)), 0, 1, height);
      }
      if (d.start >= 0) {
        ctx.fillStyle = color + "33";
        ctx.fillRect(pos(d.start), 0, (w * d.loop * bar) / 4 / span, height);
      }
      const mid = height * (small ? 0.56 : 0.54),
        scale = height * (small ? 0.48 : 0.52);
      ctx.fillStyle = color + "77";
      ctx.fillRect(0, mid, w, 0.7);
      const origin = pos(0);
      const first = Math.max(0, Math.floor(-origin));
      const end = Math.min(peaks.length, Math.ceil(w - origin));
      // Compress the display range so boosts leave room for transients.
      const upperGain = Math.sqrt(eqGain(d.eq[0]));
      const lowerGain = Math.sqrt(eqGain(d.eq[1]));
      const outer = new Float32Array(Math.max(0, end - first));
      const body = new Float32Array(outer.length);
      const core = new Float32Array(outer.length);
      for (let x = first; x < end; x++) {
        // Estimate stem levels from cached peaks, preserving the spectral colors.
        const level = stems
          ? lowerGain + (upperGain - lowerGain) * vocalShare[x]
          : 1;
        const b = bass[x] * (stems ? level : lowerGain);
        const m = Math.max(0, 1 - bass[x] - treble[x]) * level;
        const total = b + m + treble[x] * (stems ? level : upperGain);
        const height = peaks[x] * total;
        const unit =
          height <= 0.75
            ? peaks[x]
            : (0.75 + 0.17 * Math.tanh((height - 0.75) / 0.25)) / total;
        outer[x - first] = unit * total;
        body[x - first] = unit * (b + m);
        core[x - first] = unit * b;
      }
      function fillWave(layer: Float32Array, fill: string, fadedFill: string) {
        if (first >= end) return;
        const path = new Path2D();
        path.moveTo(origin + first, mid);
        for (let x = first; x < end; x++) {
          path.lineTo(origin + x + 0.5, mid - layer[x - first] * scale);
        }
        path.lineTo(origin + end, mid);
        for (let x = end - 1; x >= first; x--) {
          path.lineTo(origin + x + 0.5, mid + layer[x - first] * scale * 0.95);
        }
        path.closePath();
        ctx.fillStyle = fill;
        if (!small) {
          ctx.fill(path);
          return;
        }
        const boundary = pos(d.time);
        ctx.save();
        ctx.beginPath();
        ctx.rect(boundary, 0, w - boundary, height);
        ctx.clip();
        ctx.fill(path);
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, boundary, height);
        ctx.clip();
        ctx.fillStyle = fadedFill;
        ctx.fill(path);
        ctx.restore();
      }
      fillWave(outer, "#d6dce4", "#d6dce475");
      fillWave(body, "#858c96", "#858c9680");
      fillWave(core, color, color + "80");
      if (t.analysis && !small) {
        ctx.beginPath();
        ctx.strokeStyle = "#e6c180";
        ctx.lineWidth = 1.2;
        t.analysis.curve.forEach((value, j) =>
          ctx.lineTo(pos(j), height - 2 - value * (height - 4)),
        );
        ctx.stroke();
      }
      if (!small && marks.length) {
        // A dedicated ruler sits above the waveform. It remains readable even
        // through loud transients and phrase/energy overlays.
        ctx.fillStyle = "#151515d9";
        ctx.fillRect(0, 0, w, 9);
        for (const mark of marks) {
          const x = Math.round(pos(mark.time));
          ctx.fillStyle = mark.measured ? (mark.downbeat ? color : "#d1d5dc") : "#777b82";
          ctx.fillRect(x, 0, mark.downbeat ? 2 : 1, mark.downbeat ? 9 : 5);
          if (mark.downbeat && mark.bar && !i && w / zoom > 28) {
            ctx.font = "10px system-ui";
            ctx.fillStyle = "#c6cad0";
            ctx.fillText(String(mark.bar), x + 4, 19);
          }
        }
      }
      if (!small) {
        // Word onsets share the waveform clock. At wider zooms show only
        // ticks where labels would collide; the lyric strip always shows text.
        const words = t.wordLyrics?.length ? t.wordLyrics : (t.lyrics?.lines.flatMap(line => line.words ?? []) ?? []);
        let labelEnd = -Infinity;
        ctx.font = "600 10px system-ui";
        for (const word of words) {
          if (word.start < from || word.start > from + span) continue;
          const x = Math.round(pos(word.start));
          ctx.fillStyle = "#efcc8c";
          ctx.fillRect(x, height - 7, 1, 5);
          if (w / span >= 55 && x >= labelEnd + 4 && x + ctx.measureText(word.text).width < w) {
            ctx.fillStyle = "#151515e0";
            const size = ctx.measureText(word.text).width;
            ctx.fillRect(x + 2, height - 19, size + 4, 12);
            ctx.fillStyle = "#efcc8c";
            ctx.fillText(word.text, x + 4, height - 9);
            labelEnd = x + size + 6;
          }
        }
      }
      const offset = d.mode === "Remix Points" ? 4 : 0;
      d.cues.slice(offset, offset + (offset ? 8 : 4)).forEach((v, j) => {
        if (v < 0) return;
        const x = pos(v);
        if (x < 0 || x > w) return;
        ctx.fillStyle = "#e0e4e57a";
        ctx.fillRect(x, 0, 1, height);
        ctx.fillStyle = "#dedede";
        ctx.beginPath();
        ctx.roundRect(x, small ? 0 : 9, small ? 11 : 16, small ? 11 : 15, 2);
        ctx.fill();
        ctx.fillStyle = "#141518";
        ctx.font = small ? "bold 9px system-ui" : "bold 11px system-ui";
        ctx.fillText("ABCDEFGH"[j], x + (small ? 2 : 4), small ? 9 : 21);
      });
      const x = small ? pos(d.time) : w / 2;
      ctx.fillStyle = playhead;
      ctx.fillRect(x - 1, 0, 2, h);
      ctx.beginPath();
      ctx.moveTo(x - 6, 0);
      ctx.lineTo(x + 6, 0);
      ctx.lineTo(x, 7);
      ctx.fill();
    }
    const observer = new ResizeObserver(() => {
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = w * 2;
      c.height = h * 2;
      ctx.scale(2, 2);
      last = "";
      draw();
    });
    observer.observe(c);
    const sub = useMix.subscribe(draw);
    return () => {
      observer.disconnect();
      sub();
    };
  }, [i, small]);
  return (
    <canvas
      aria-label={"Deck " + "AB"[i] + " waveform" + (small ? "" : ", beat ruler and vocal word onsets")}
      title={small ? undefined : "Beat ticks: white · Downbeats: deck color · Vocal word starts: gold · Gray: estimated beat grid"}
      className={small ? "overview" : ""}
      ref={ref}
      onPointerDown={seek}
      onPointerMove={seek}
    />
  );
}
