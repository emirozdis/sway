import { lyricFrame, wordFrame } from "./lyrics";
import { SlidingText } from "./SlidingText";
import { tracks, useMix } from "./store";
import "./lyrics.css";

export function LiveLyrics({ i }: { i: number }) {
  const d = useMix((s) => s.decks[i]);
  return tracks[d.id] ? (
    <LyricStrip i={i} id={d.id} at={d.time} rate={d.tempo / tracks[d.id].bpm || 1} />
  ) : null;
}

export function LyricStrip({ i, id, at, rate }: { i: number; id: number; at: number; rate: number }) {
  useMix((s) => s.lyricRevision);
  useMix((s) => s.revision);
  const t = tracks[id], l = t.lyrics;
  const words = t.wordLyrics?.length ? t.wordLyrics : (l?.lines.flatMap(line => line.words ?? []) ?? []);
  const speed = Number.isFinite(rate) && rate > 0 ? rate : 1;
  if (words.length) {
    const { current, next, index, progress } = wordFrame(words, at);
    // Leave the last few words visible for context, but never highlight one
    // after its measured end. Show the incoming words even in a long break.
    const past = words.slice(Math.max(0, index - (current ? 4 : 3)), index - (current ? 1 : 0));
    const future = words.slice(index, index + 6);
    return (
      <div className={"lyric-strip word-strip d" + i} aria-label={"Word lyrics " + "AB"[i]}
        title={t.wordLyrics?.length ? "Vocal stem · AI word timing (estimated)" : "LRCLIB · word timestamps"}>
        <strong>{"AB"[i]}</strong>
        <div className="word-past">{past.map((word, j) => <span key={j}>{word.text}</span>)}</div>
        <span className={"word-now" + (current ? " active" : "")}>
          {current ? current.text : "· · ·"}
          {current && <span className="word-progress" style={{ width: `${progress * 100}%` }} />}
        </span>
        <small title="Time until next word at current tempo">{next ? `+${((next.start - at) / speed).toFixed(2)}s` : "END"}</small>
        <div className="word-future">{future.map((word, j) => <span key={j} className={j === 0 ? "next-word" : ""} title={`Starts at ${word.start.toFixed(2)}s`}>{word.text}</span>)}</div>
      </div>
    );
  }
  const { current, next } = lyricFrame(l?.lines ?? [], at);
  const status = t.fetchingWordLyrics ? "Analyzing vocal words…"
    : t.wordLyricsError ? "Word timing unavailable"
    : t.wordLyrics?.length === 0 ? "No recognized words"
    : t.fetchingLyrics ? "Finding synced lyrics…" : (l?.status ?? "Preparing lyrics…");
  const wait = next ? (next.time - at) / speed : 0;
  return (
    <div className={"lyric-strip line-strip d" + i} aria-label={"Lyrics " + "AB"[i]} title={status}>
      <strong>{"AB"[i]}</strong>
      <SlidingText auto>{current || (l?.lines.length ? "♪" : status)}</SlidingText>
      {next && <><small>+{wait.toFixed(1)}s</small><SlidingText auto>{next.text}</SlidingText></>}
      {l?.lines.length ? <span className="line-status" title={status}>{t.fetchingWordLyrics ? "WORD ANALYSIS…" : "LINE SYNC"}</span> : null}
    </div>
  );
}
