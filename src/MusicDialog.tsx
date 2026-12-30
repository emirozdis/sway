import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Search, X, Download as Arrow, Check, Music2 } from "lucide-react";
import { Button } from "./Button";
import { SlidingText } from "./SlidingText";
import type { Item } from "./catalog";
import type { Track } from "./tracks";
import "./music.css";

export const musicTitle = "YouTube Music";

export async function request(data: object, signal: AbortSignal) {
  if (location.protocol === "file:")
    throw Error(
      "Start Sway with npm start or npm run desktop for music access.",
    );
  const response = await fetch("/sway-youtube", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (!response.ok)
    throw Error(
      (await response.text()).slice(0, 250) ||
        "Restart Sway with npm start for music access.",
    );
  return response;
}
export function MusicIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#ea3039" />
      <circle cx="12" cy="12" r="8" fill="none" stroke="white" />
      <path fill="white" d="M10 8L16 12L10 16Z" />
    </svg>
  );
}
export const duration = (n: number) =>
  !n ? "" : Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");

export function MusicDialog({
  close,
  children,
}: {
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="yt"
      aria-label={musicTitle}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="yt-head">
        <MusicIcon />
        <strong>{musicTitle}</strong>
        <span>Download only audio you have permission to save.</span>
        <Button aria-label="Close browser" onClick={close}>
          <X size={17} />
        </Button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

export type MusicRow = { item: Item; local?: Track };
export function MusicResults({
  query,
  search,
  lookup,
  placeholder,
  clear,
  filter,
  choose,
  tabs,
  rows,
  current,
  pick,
  empty,
  pending,
  looking,
}: {
  query: string;
  search: (q: string) => void;
  lookup: () => void;
  placeholder: string;
  clear: () => void;
  filter: string;
  choose: (f: string) => void;
  tabs: string[];
  rows: MusicRow[];
  current?: MusicRow;
  pick: (row: MusicRow) => void;
  empty: string;
  pending: boolean;
  looking: boolean;
}) {
  return (
    <div className="yt-results">
      <form
        className="yt-search"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup();
        }}
      >
        <Search size={17} />
        <input
          autoFocus
          disabled={!!pending}
          placeholder={placeholder}
          aria-label={placeholder}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {query && (
          <Button
            disabled={!!pending}
            type="button"
            aria-label="Clear search"
            onClick={clear}
          >
            <X size={14} />
          </Button>
        )}
        <Button type="submit" disabled={!!pending || looking}>
          Search
        </Button>
      </form>
      <div className="yt-tabs">
        {tabs.map((f) => (
          <Button
            key={f}
            disabled={!!pending}
            aria-pressed={filter === f}
            onClick={() => {
              choose(f);
            }}
          >
            {f}
          </Button>
        ))}
        <span>
          {rows.length} {rows.length === 1 ? "track" : "tracks"}
        </span>
      </div>
      <div className="yt-list">
        {rows.map((row) => {
          const { item, local } = row,
            t = local ?? item;
          return (
            <Button
              key={item.source}
              disabled={!!pending}
              aria-pressed={row === current}
              onClick={() => {
                pick(row);
              }}
            >
              {item.art ? (
                <img loading="lazy" src={item.art} alt="" />
              ) : (
                <Music2 />
              )}
              <div>
                <strong>
                  <SlidingText>{t.title}</SlidingText>
                </strong>
                <span>
                  <SlidingText>
                    {[t.artist, local?.download?.genre ?? item.genre]
                      .filter(Boolean)
                      .join(" · ")}
                  </SlidingText>
                </span>
              </div>
              <span>{t.bpm ? t.bpm + " BPM" : ""}</span>
              <b>{t.key}</b>
              <span>{duration(t.len)}</span>
              {local ? (
                <Check size={16} aria-label="Downloaded" />
              ) : (
                <Arrow size={15} aria-label="Available" />
              )}
            </Button>
          );
        })}
        {!rows.length && <div className="yt-empty">{empty}</div>}
      </div>
    </div>
  );
}
