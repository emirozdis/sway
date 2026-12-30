import { stemsAt } from "./tracks";
import { useSandboxScroll, useSandboxState } from "./useSandboxState";
import { toggleScratch } from "./jogWheel";
import { Button } from "./Button";
import { Platter } from "./Platter";
import {LiveLyrics} from "./LyricStrip";
import { SlidingText } from "./SlidingText";
import {
  DeckTitle,
  editNote,
  LibraryNote,
  noteAction,
  NotesToggle,
  TrackNoteEditor,
} from "./TrackNotes";
import { recommendations } from "./recommendations";
import { trackMatcher } from "./search";
import { eqDb } from "./eq";
import { LevelFader } from "./LevelFader";
import { crossGain, gainLabel } from "./mixer";
import { AudioPanel } from "./AudioPanel";
import { Startup } from "./Startup";
import { StudioBrand } from "./StudioBrand";
import { analyzeNow, canAnalyzeNow, deleteTrack, watchAnalysis, watchIdleAnalysis, retryLyrics } from "./library";
import { beatIndex, synchronize } from "./store";
import { importFiles, restoreLibrary } from "./library";
import { tick, meterLevel } from "./audio";
import { useRef, useState, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { motion } from "motion/react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  AudioLines,
  ChevronDown,
  FolderPlus,
  FileAudio,
  Headphones,
  Play,
  Pause,
  Search,
  Repeat,
  Minus,
  Plus,
  Sparkles,
  Pencil,
  Mic2,
  Drum,
  Guitar,
  Piano,
  MapPin,
  Music2,
  ListMusic,
  ListPlus,
  Folder,
  Check,
  ArrowDown,
  ArrowUp,
  X,
  Ellipsis,
  ZoomIn,
  ZoomOut,
  Volume2,
  Magnet,
  Keyboard,
  ArrowRight,
} from "lucide-react";
import {
  toggleSandbox,
  inSandbox,
  toggleSnap,
  toggleMonitor,
  deckPosition,
  padOffset,
  pressPad,
  manualControl,
  useMix,
  set,
  get,
  tracks,
  edit,
  load,
  toast,
  clamp,
  names,
  modes,
} from "./store";
import { MusicBrowser } from "./MusicBrowser";
import { TrackNameEditor } from "./TrackNameEditor";
import type { Track } from "./tracks";
import { usePlaylists } from "./usePlaylists";
import { addTracks, editPosition, type Playlist } from "./playlist";
import { PlaylistDialog, type PlaylistAction } from "./PlaylistDialog";
import { Wave } from "./Wave";
import "./style.css";
import { stemNames } from "./store";

function Select({
  label,
  items,
  choose,
  value,
  cls = "",
}: {
  label: ReactNode;
  items: string[];
  choose: (v: string) => void;
  value?: string;
  cls?: string;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={cls === "more" ? "Track actions" : undefined}
        className={"select " + cls}
      >
        {label}
        <ChevronDown size={13} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" sideOffset={6}>
          {items.map((x) => (
            <Menu.Item key={x} onSelect={() => choose(x)}>
              {x}
              {x === value && <Check size={14} />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
function KeyBadge({ value }: { value: string }) {
  if (!value) return null;
  return (
    <span className="key-badge" data-key={parseInt(value, 10)}>
      {value}
    </span>
  );
}

function BeatLane({ i }: { i: number }) {
  const deck = useMix((s) => s.decks[i]);
  if (!tracks[deck.id]?.bpm)
    return (
      <div className="beat-lane">
        <b>{"AB"[i]}</b>
      </div>
    );
  // Track time already accounts for pitch changes in tick().
  const phase = ((beatIndex(deck.id, deck.time) % 4) + 4) % 4;
  const pattern = "beats-" + i;
  return (
    <div className="beat-lane">
      <b>{"AB"[i]}</b>
      <svg
        viewBox="-180 0 360 12"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={pattern}
            patternUnits="userSpaceOnUse"
            width="160"
            height="12"
            x={-phase * 40 - 8}
          >
            <rect y="2" width="16" height="8" rx="1.5" fill="currentColor" />
            <path
              d="M44 3h8v6h-8z M84 3h8v6h-8z M124 3h8v6h-8z"
              fill="currentColor"
              opacity=".8"
            />
            <path
              d="M28 5v2 M68 5v2 M108 5v2 M148 5v2"
              stroke="#777"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <rect x="-180" width="360" height="12" fill={`url(#${pattern})`} />
      </svg>
      <b>{Math.floor(phase) + 1}</b>
    </div>
  );
}

function Top() {
  const sandbox = useMix(inSandbox);
  const snap = useMix((s) => s.snap);
  const master = useMix((s) => s.master);
  return (
    <header>
      <div className="flex items-center gap-4">
        <StudioBrand />
        <NotesToggle />
        {window.studio && (
          <Button
            className="header-toggle sandbox"
            aria-label="Sandbox"
            aria-pressed={sandbox}
            title={sandbox
              ? "Discard rehearsal and return to the live decks"
              : "Rehearse both decks in headphones while the master keeps playing"}
            onClick={(event) => {
              if (event.detail) event.currentTarget.blur();
              toggleSandbox();
            }}
          >
            <Headphones size={14} />
            {sandbox ? "Exit sandbox" : "Sandbox"}
          </Button>
        )}
      </div>
      <div
        className="beat-tracker"
        role="group"
        aria-label="Deck beats, wide marks indicate beat one"
      >
        <BeatLane i={0} />
        <BeatLane i={1} />
      </div>
      <div className="flex items-center gap-3">
        <Button
          className="header-toggle snap"
          aria-label="Snap to beat"
          aria-pressed={snap}
          aria-keyshortcuts="S"
          title={
            snap
              ? "Snap on · Align beats on launch without changing BPM · S to disable"
              : "Snap off · Press S to align beats on launch without changing BPM"
          }
          onClick={toggleSnap}
        >
          <Magnet size={14} /> Snap
        </Button>
        <Button
          title="Keyboard shortcuts"
          onClick={() =>
            toast("Space · Deck A     / · Deck B     ⌘ K · Search")
          }
        >
          <Keyboard size={17} />
        </Button>

        <AudioPanel />
        {sandbox ? <Headphones size={16} /> : <Volume2 size={16} />}
        <LevelFader
          label={sandbox ? "Sandbox volume" : "Master volume"}
          value={master}
          onChange={(master) => set({ master })}
        />
      </div>
    </header>
  );
}
function Timeline() {
  const zoom = useMix((s) => s.zoom);
  return (
    <section className="timeline">
      {[0, 1].map((i) => (
        <div className={"lane d" + i} key={i}>
          <b>{"AB"[i]}</b>
          <Wave i={i} />
          <LiveLyrics i={i} />
        </div>
      ))}
      <div className="zoom">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            disabled={zoom === (v ? 4 : 32)}
            title={v ? "Zoom in" : "Zoom out"}
            onClick={() =>
              set({ zoom: clamp(zoom * (v ? 0.5 : 2) - 4, 28) + 4 })
            }
          >
            {v ? <ZoomIn /> : <ZoomOut />}
          </button>
        ))}
      </div>
    </section>
  );
}
function time(n: number) {
  return (
    Math.floor(n / 60) +
    ":" +
    String(Math.floor(n % 60)).padStart(2, "0") +
    "." +
    (Math.floor(n * 10) % 10)
  );
}
function DeckPanel({ i }: { i: number }) {
  const d = useMix((s) => s.decks[i]),
    t = tracks[d.id],
    letter = "AB"[i];
  const sandbox = useMix(inSandbox);
  const [elapsed, flip] = useSandboxState(false);
  useMix((s) => s.output);
  useMix((s) => s.decks[1 - i].tempo);
  useMix((s) => s.revision);
  const stems = d.mode === "Stems";
  const offset = padOffset(d);
  const p = (patch: Partial<typeof d>) => edit(i, patch);
  if (!t)
    return (
      <section
        className={"deck vacant d" + i}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData("track");
          if (id) load(i, +id);
        }}
      >
        <b>{letter}</b>
        <strong>Drop a track here</strong>
        {!sandbox && <Button
          onClick={() => {
            const picker = document.getElementById("audio-files")!;
            picker.dataset.deck = String(i);
            picker.click();
          }}
        >
          Choose audio
        </Button>}
      </section>
    );
  const pitch = t.bpm ? 100 * (d.tempo / t.bpm - 1) : 0;
  return (
    <section
      className={"deck d" + i}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("track");
        if (id) load(i, +id);
      }}
    >
      <div className="pitch">
        <b>{letter}</b>
        <strong>{d.tempo ? d.tempo.toFixed(2) : "N/A"}</strong>
        <small>
          {pitch >= 0 ? "+" : ""}
          {pitch.toFixed(1)}%
        </small>
        <input
          disabled={!t.bpm}
          aria-label={"Pitch " + letter}
          type="range"
          min="-16"
          max="16"
          step=".01"
          value={pitch}
          onDoubleClick={() => p({ tempo: t.bpm, sync: false })}
          onChange={(e) =>
            p({
              tempo: t.bpm * (1 + Number(e.target.value) / 100),
              sync: false,
            })
          }
        />
      </div>
      <div className="controls">
        <div className="track">
          <Platter key={d.id} i={i} />
          <div className="info">
            <DeckTitle track={t} deck={letter} />
            <div className="deck-meta">
              <SlidingText auto>
                {t.bpm
                  ? (t.estimated ? "≈" : "") + t.bpm + " BPM"
                  : t.status || "BPM unavailable"}
              </SlidingText>
              <KeyBadge value={t.key} />
              {t.analysis?.musical && (
                <SlidingText auto>{t.analysis.musical}</SlidingText>
              )}
            </div>
          </div>
          <div className="end">
            <Button className="clock" onClick={() => flip(!elapsed)}>
              {elapsed ? "" : "−"}
              {time(elapsed ? d.time : t.len - d.time)}
            </Button>
            <div className="wheel-modes">
              <Button
                aria-label={"Scratch " + letter}
                aria-pressed={d.vinyl}
                title={d.vinyl ? "Scratch on · turn off for pitch bend" : "Enable vinyl scratching"}
                className={d.vinyl ? "active" : ""}
                onClick={() => toggleScratch(i)}
              >
                SCRATCH
              </Button>
              <Button
                disabled={!d.tempo || !get().decks[1 - i].tempo}
                className={d.sync ? "active" : ""}
                onClick={() => synchronize(i)}
              >
                SYNC
              </Button>
            </div>
          </div>
        </div>
        <Wave small i={i} />
        <div
          className="padModes"
          role="group"
          aria-label={"Pad mode " + letter}
        >
          {modes.map((mode, j) => {
            const Icon = [Sparkles, AudioLines, MapPin][j];
            return (
              <button
                key={mode}
                disabled={j === 1 && !stemsAt(t, d.time)}
                title={
                  j === 1 && !stemsAt(t, d.time)
                    ? "Requires separated audio"
                    : j === 2
                      ? "Press again for more points"
                      : undefined
                }
                aria-pressed={mode === d.mode}
                onClick={() => {
                  p({
                    mode,
                    editing: false,
                    secondPage: mode === "Remix Points" && offset === 4,
                  });
                }}
              >
                <Icon size={14} />
                <SlidingText auto>
                  {j === 1 && t.stemRanges?.length && !stemsAt(t, d.time) ? "Buffering" : mode + (j === 2 && offset === 8 ? " 2" : "")}
                </SlidingText>
              </button>
            );
          })}
          <Button
            disabled={stems}
            aria-pressed={d.editing}
            title={
              stems
                ? "Stem mute controls"
                : d.editing
                  ? "Cancel editing"
                  : "Set a pad at the playhead"
            }
            onClick={() => p({ editing: !d.editing })}
          >
            <Pencil size={14} />
          </Button>
        </div>
        <div className="pads" data-stems={stems}>
          {(stems
            ? stemNames
            : Array.from({ length: 4 }, (_, j) =>
                offset
                  ? (t.analysis?.points[offset - 4 + j]?.label ??
                    "Point " + (offset - 3 + j))
                  : names[j],
              )
          ).map((name, j) => {
            const Icon = [Mic2, Drum, Guitar, Piano][j],
              k = offset + j;
            const label = stems
              ? d.muted[j]
                ? "Muted"
                : "On"
              : d.editing
                ? "Set here"
                : d.cues[k] < 0
                  ? "Set here"
                  : time(d.cues[k]);
            return (
              <button
                key={name}
                title={
                  offset && t.analysis?.points[offset - 4 + j]
                    ? `Beat ${t.analysis.points[offset - 4 + j].beat} · Score ${Math.round(100 * t.analysis.points[offset - 4 + j].confidence)}%`
                    : stems
                      ? (d.muted[j] ? "Unmute " : "Mute ") + name
                      : d.editing
                        ? "Set at playhead"
                        : "Jump to " + label
                }
                aria-pressed={stems ? !d.muted[j] : undefined}
                className={stems && d.muted[j] ? "muted" : ""}
                onClick={() => {
                  if (pressPad(i, j)) toast(name + " set at " + time(d.time));
                }}
              >
                <span>
                  {stems ? <Icon size={15} /> : <b>{"ABCD"[j]}</b>}
                  <SlidingText auto>{name}</SlidingText>
                </span>
                <small><SlidingText auto>{label}</SlidingText></small>
              </button>
            );
          })}
        </div>
        <div className="transport">
          <div className="loop">
            <button
              disabled={d.loop <= 1}
              onClick={() => p({ loop: d.loop / 2 })}
            >
              <Minus />
            </button>
            <Select
              label={<SlidingText auto>{d.loop + " beats"}</SlidingText>}
              items={[1, 2, 4, 8, 16, 32].map((x) => x + " beats")}
              choose={(x) => p({ loop: parseInt(x) })}
            />
            <button
              disabled={d.loop >= 32}
              onClick={() => p({ loop: d.loop * 2 })}
            >
              <Plus />
            </button>
            <button
              disabled={!t.bpm}
              aria-label={"Loop " + letter}
              className={d.start >= 0 ? "active" : ""}
              onClick={() => {
                if (d.start >= 0) return p({ start: -1 });
                const start = deckPosition(d, d.time, d.loop);
                p({ start, time: start });
              }}
            >
              <Repeat />
            </button>
          </div>

          <button
            onClick={() =>
              p({ play: false, time: d.cues[d.pad < 0 ? 0 : d.pad], start: -1 })
            }
          >
            CUE
          </button>
          <button
            className={d.play ? "playing" : ""}
            aria-label={(d.play ? "Pause " : "Play ") + letter}
            onClick={() => p({ play: !d.play })}
          >
            {d.play ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
function Channel({ i }: { i: number }) {
  useMix((s) => s.revision);
  const cueId = useMix((s) => s.cueId);
  const d = useMix((s) => s.decks[i]);
  return (
    <div className={"channel d" + i}>
      <strong>{"AB"[i]}</strong>
      {(window.studio && stemsAt(tracks[d.id], d.time)
        ? ["VOCALS", "INST"]
        : ["TREBLE", "BASS"]).map((key, j) => {
        const label = key === "INST" ? "INSTRUMENTAL" : key;
        const value = d.eq[j];
        function update(v: number) {
          const eq = d.eq.slice();
          eq[j] = clamp(v, 100);
          edit(i, { eq });
        }
        return (
          <div className="knob" key={j}>
            <small>{key}</small>
            <button
              role="slider"
              aria-label={label + " " + "AB"[i]}
              aria-valuetext={eqDb(value).toFixed(1) + " dB"}
              aria-valuenow={value}
              title={
                label +
                " " +
                eqDb(value).toFixed(1) + " dB" +
                " · drag vertically, double-click to reset"
              }
              style={
                { "--angle": (value - 50) * 2.7 + "deg" } as React.CSSProperties
              }
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.dataset.initial = String(e.clientY + value);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  update(Number(e.currentTarget.dataset.initial) - e.clientY);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp") update(value + 2);
                if (e.key === "ArrowDown") update(value - 2);
              }}
              onDoubleClick={() => update(50)}
            />
          </div>
        );
      })}
      <LevelFader
        label={"Volume " + "AB"[i]}
        value={d.volume}
        onChange={(volume) => edit(i, { volume })}
      />
      <button
        disabled={!cueId}
        title={
          cueId ? "Cue to headphones" : "Select a headphone output in Audio"
        }
        aria-label={"Monitor " + "AB"[i]}
        aria-pressed={d.monitor}
        className={d.monitor ? "active" : ""}
        onClick={() => toggleMonitor(i)}
      >
        <Headphones size={15} />
      </button>
    </div>
  );
}
function Mixer() {
  const xf = useMix((s) => s.xf);
  const balance = ["A", "B"]
    .map((name, i) => name + " " + gainLabel(crossGain(xf, i)))
    .join(" · ");
  return (
    <section className="mixer">
      <div className="channels">
        <Channel i={0} />
        <div className="meters">
          <AudioLines size={17} />
          <div>
            {(window.studio ? [0, 2, 1] : [0, 1]).map((i) => (
              <Meter i={i} key={i} />
            ))}
          </div>
        </div>
        <Channel i={1} />
      </div>
      <div className="cross">
        A
        <input
          aria-label="Crossfader"
          aria-valuetext={balance}
          title={balance + " · double-click to center"}
          type="range"
          value={xf}
          onChange={(e) => manualControl(+e.target.value)}
          onDoubleClick={() => manualControl(50)}
        />
        B
      </div>
    </section>
  );
}
const meterSegments = Array.from({ length: 24 }, (_, index) => index);
function Meter({ i }: { i: number }) {
  useMix((s) => i === 2 && s.liveMix ? s.liveMix.decks : s.decks);
  const level = Math.min(100, meterLevel(i) * 100);
  const lit = Math.round((level / 100) * meterSegments.length);

  return (
    <div
      className="meter"
      role="meter"
      aria-label={i === 2 ? "Master level" : `Deck ${"AB"[i]} level`}
      aria-valuemin={0}
      aria-valuemax={meterSegments.length}
      aria-valuenow={lit}
    >
      {meterSegments.map((index) => (
        <span key={index} data-lit={index < lit} />
      ))}
    </div>
  );
}
const recommended = Symbol("Recommended");
function Library() {
  const sandbox = useMix(inSandbox);
  useSandboxScroll();
  useMix((s) => s.noteRevision);
  const showNotes = useMix((s) => s.showNotes);
  useMix((s) => s.lyricRevision);
  useMix((s) => s.revision);
  const count = useMix((s) => s.count);
  const busy = useMix((s) => s.busy);
  const active = get().decks.map(d => tracks[d.id]).find(t => t?.progress?.percent)
    ?? tracks.find(t => t?.progress?.percent);
  const queued = tracks.filter((t) => t.progress?.percent === 0).length;
  const folders = [...new Set(tracks.flatMap((t) => [t.folder]))];
  const { playlists, savePlaylist, editPlaylist, removePlaylist } = usePlaylists();
  const [action, setAction] = useState<PlaylistAction | null>(null);
  const [editingTrack, editTrack] = useState<Track | null>(null);
  const [folder, show] = useSandboxState<string | typeof recommended | { source: string } | null>(null),
    [query, filter] = useSandboxState(""),
    [selected, select] = useSandboxState(-1),
    [sort, order] = useSandboxState("Title"),
    [asc, reverse] = useSandboxState(true);
  const source = useMix((s) => s.source),
    a = useMix((s) => s.decks[0].id),
    b = useMix((s) => s.decks[1].id);
  const tempoA = useMix((s) => s.decks[0].tempo);
  const tempoB = useMix((s) => s.decks[1].tempo);
  const played = useMix((s) => s.playedThisSession);
  const picks = recommendations(tracks, [
    { track: tracks[a], tempo: tempoA },
    { track: tracks[b], tempo: tempoB },
  ], played);
  const list = typeof folder === "string" && !folders.includes(folder) ? null : folder;
  const playlist = list && typeof list === "object"
    ? playlists.find(entry => entry.source === list.source)
    : undefined;

  function openPlaylist(entry: Playlist) {
    if (!savePlaylist(entry)) return false;
    filter("");
    show({ source: entry.source });
    return true;
  }
  function addToPlaylist(entry: Playlist, ids: number[]) {
    const next = addTracks(entry, ids);
    if (next === entry) {
      toast("Already in “" + entry.name + "”");
      return true;
    }
    if (!editPlaylist(next)) return false;
    toast("Added to “" + entry.name + "”");
    return true;
  }
  const listTitle = list === recommended ? "Recommended" : typeof list === "string" ? list : playlist?.name ?? "All tracks";
  const inList = (name: typeof folder, t: (typeof tracks)[number]) =>
    name === recommended ? picks.has(t.id) : name === null || name === t.folder;
  const matchesQuery = trackMatcher(query);
  const matches = query.trim() ? tracks.filter(matchesQuery) : tracks;
  const positions = playlist?.ids.flatMap((id, index) =>
    tracks[id] && matchesQuery(tracks[id]) ? [index] : []
  ) ?? [];
  const rows = playlist
    ? positions.map(index => tracks[playlist.ids[index]])
    : matches.filter((t) => inList(list, t));
  function value(t: (typeof tracks)[number]) {
    return (
      {
        Title: t.title,
        Artist: t.artist,
        BPM: t.bpm,
        Key: t.key,
        Energy: t.energy,
        Duration: t.len,
        Folder: t.folder,
      } as Record<string, string | number>
    )[sort];
  }
  if (!playlist) rows.sort(
    (x, y) =>
      String(value(x)).localeCompare(String(value(y)), undefined, {
        numeric: true,
      }) * (asc ? 1 : -1),
  );
  return (
    <section className="library">
      <aside>
        <label>
          <Search size={16} />
          <input
            id="search"
            aria-label="Search tracks"
            placeholder="Search tracks, artists"
            onKeyDown={(e) => {
              if (e.key === "Escape") filter("");
            }}
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          {query ? (
            <Button aria-label="Clear track search" onClick={() => filter("")}>
              <X size={14} />
            </Button>
          ) : (
            <small>⌘ K</small>
          )}
        </label>
        {[true, false].map((folder) => (
          <input
            hidden
            key={String(folder)}
            type="file"
            id={folder ? "audio-folder" : "audio-files"}
            multiple
            disabled={sandbox || !!busy}
            {...(folder
              ? { webkitdirectory: "" }
              : { accept: "audio/*,.flac,.m4a,.opus" })}
            onChange={(e) => {
              if (e.target.files)
                void importFiles(e.target.files, e.target.dataset.deck);
              delete e.target.dataset.deck;
              e.target.value = "";
              show(null);
              filter("");
            }}
          />
        ))}
        <Button
          disabled={sandbox || !!busy}
          onClick={() => document.getElementById("audio-folder")?.click()}
        >
          <FolderPlus />
          Import folder
        </Button>
        <Button
          disabled={sandbox || !!busy}
          onClick={() => {
            const picker = document.getElementById("audio-files")!;
            delete picker.dataset.deck;
            picker.click();
          }}
        >
          <FileAudio />
          Add files
        </Button>
        <MusicBrowser
          disabled={sandbox || !!busy}
          reveal={(id) => {
            show(null);
            filter("");
            select(id);
            requestAnimationFrame(() =>
              document
                .getElementById("track-" + id)
                ?.scrollIntoView({ block: "nearest" }),
            );
          }}
        />
        <Button
          className={list === recommended ? "chosen" : ""}
          title="Unplayed tracks that match the key and tempo of A or B"
          onClick={() => show(recommended)}
        >
          <Sparkles />
          <SlidingText>Recommended</SlidingText>
          <small>{picks.size}</small>
        </Button>
        <Button disabled={sandbox} className="new-playlist" onClick={() => setAction({ kind: "create" })}>
          <ListPlus />
          New playlist
        </Button>
        {playlists.map(entry => (
          <Button
            key={entry.source}
            className={entry === playlist ? "chosen" : ""}
            onClick={() => show({ source: entry.source })}
            onDragOver={e => {
              if (sandbox || !e.dataTransfer.types.includes("track")) return;
              e.preventDefault();
              e.currentTarget.classList.add("drop-target");
            }}
            onDragLeave={e => e.currentTarget.classList.remove("drop-target")}
            onDrop={e => {
              e.currentTarget.classList.remove("drop-target");
              const data = e.dataTransfer.getData("track");
              if (!sandbox && data && tracks[Number(data)]) addToPlaylist(entry, [Number(data)]);
            }}
          >
            <ListMusic />
            <SlidingText>{entry.name}</SlidingText>
            <small>{entry.ids.filter(id => tracks[id]).length}</small>
          </Button>
        ))}
        {[null, ...folders].map((name) => (
          <Button
            className={name === list ? "chosen" : ""}
            key={name === null ? "all" : "folder:" + name}
            onClick={() => show(name)}
          >
            {name === null ? <Music2 /> : <Folder />}
            <SlidingText>{name ?? "All tracks"}</SlidingText>
            <small>{tracks.filter((t) => inList(name, t)).length}</small>
          </Button>
        ))}
      </aside>
      {editingTrack && (
        <TrackNameEditor track={editingTrack} close={() => editTrack(null)} />
      )}
      {action && (
        <PlaylistDialog
          action={action}
          playlists={playlists}
          close={() => setAction(null)}
          add={addToPlaylist}
          save={entry => action.kind === "rename" ? editPlaylist(entry) : openPlaylist(entry)}
        />
      )}
      <div className="browser-pane">
        <div className="library-bar">
          <strong><SlidingText auto>{busy || listTitle}</SlidingText></strong>
          <span>
            {rows.length} {rows.length === 1 ? "track" : "tracks"}
          </span>
          {query.trim() && rows.length > 0 && matches.length > rows.length && (
            <Button onClick={() => show(null)}>Show all {matches.length} matches</Button>
          )}
          {active?.progress && (
            <div className="analysis-progress" title={active.title}>
              <div><SlidingText auto>{`Analyzing · ${active.title}`}</SlidingText></div>
              <div><SlidingText auto>{active.progress.stage}</SlidingText></div>
              <progress
                aria-label={`Analyzing ${active.title}`}
                max={100}
                value={active.progress.percent}
              />
              <b>{active.progress.percent}%</b>
              {queued > 0 && <small>{queued} queued</small>}
            </div>
          )}
          {playlist ? !sandbox && <>
            <Button disabled={!count} onClick={() => setAction({ kind: "add", playlist })}>
              <Plus size={14} /> Add tracks
            </Button>
            <Button onClick={() => setAction({ kind: "rename", playlist })}>Rename</Button>
            <Button onClick={() => {
              if (removePlaylist(playlist)) show(null);
            }}>Remove playlist</Button>
          </> : <>
          <Select
            label={"Sort by " + sort}
            items={[
              "Title",
              "Artist",
              "BPM",
              "Key",
              "Energy",
              "Folder",
              "Duration",
            ]}
            value={sort}
            choose={(field) => {
              order(field);
              reverse(field !== "Duration");
            }}
          />
          <Button
            aria-label={asc ? "Sort descending" : "Sort ascending"}
            onClick={() => reverse(!asc)}
          >
            {asc ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
          </Button>
          </>}
        </div>
        <div className="track-grid" key={listTitle + ":" + query + ":" + sort + asc}>
          {rows.map((t, index) => (
            <div
              data-track-id={t.id}
              id={playlist ? undefined : "track-" + t.id}
              key={playlist ? positions[index] + "-" + t.id : t.id}
              tabIndex={0}
              className={"item " + (selected === t.id ? "selected" : "")}
              draggable
              onDragStart={(e) => e.dataTransfer.setData("track", String(t.id))}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === "Enter")
                  load(a < 0 ? 0 : b < 0 ? 1 : 1 - source, t.id);
              }}
              onDoubleClick={() =>
                load(a < 0 ? 0 : b < 0 ? 1 : 1 - source, t.id)
              }
              onClick={() => select(t.id)}
            >
              <div className="cover">
                <img src={t.art} draggable={false} alt="" />
                {showNotes && t.note && <LibraryNote track={t} />}
                {picks.has(t.id) && (
                  <b className="match-badge" title={`Matches deck ${picks.get(t.id)} by key and tempo`}>
                    <Sparkles size={10} /> {picks.get(t.id)}
                  </b>
                )}
                {(t.id === a || t.id === b) && (
                  <b>{a === b ? "A+B" : t.id === a ? "A" : "B"}</b>
                )}
              </div>
              <div className="track-copy">
                <strong><SlidingText>{t.title}</SlidingText></strong>
                <span><SlidingText>{t.artist}</SlidingText></span>
                <div
                  className="track-stats"
                  title={
                    t.summary
                      ? [
                          t.summary.musical,
                          t.summary.strength != null
                            ? "Key strength " + t.summary.strength
                            : "",
                          t.summary.lufs != null ? t.summary.lufs + " LUFS" : "",
                          ...t.summary.points.map(
                            (p) => p.label + " " + time(p.time),
                          ),
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : t.status
                  }
                >
                  <KeyBadge value={t.key} />
                  {t.estimated ? "≈" : ""}
                  {t.bpm ? t.bpm + " BPM" : "BPM unavailable"}
                  <span
                    className="energy"
                    title={
                      t.energy ? `Energy ${t.energy}/10` : "Energy pending"
                    }
                    aria-label={
                      t.energy ? `Energy ${t.energy}/10` : "Energy pending"
                    }
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <i
                        key={n}
                        className={n <= Math.ceil(t.energy / 2) ? "lit" : ""}
                      />
                    ))}
                  </span>
                </div>
              </div>
              <div className="track-duration">
                <strong>{time(t.len).split(".")[0]}</strong>
                <span title={[t.progress?.stage ?? t.status, t.fetchingLyrics ? "Finding synced lyrics" : t.lyrics?.status, t.fetchingWordLyrics ? "Analyzing vocal words" : t.wordLyricsError ? "Word timing unavailable" : t.wordLyrics?.length ? "Word timing ready" : undefined].filter(Boolean).join(" · ")}>
                  <SlidingText>{t.progress?.percent
                    ? `AI · ${t.progress.percent}%`
                    : t.status || (t.fetchingWordLyrics && "Word lyrics…") || (t.fetchingLyrics && "Lyrics…") ||
                      (t.id === a || t.id === b ? "On deck" : t.folder)}</SlidingText>
                </span>
              </div>
              <Select
                label={<Ellipsis size={18} />}
                cls="more"
                items={["Load to A", "Load to B", ...(sandbox ? [] : [
                  "Edit track info",
                  noteAction(t),
                  ...(!t.fetchingLyrics && !t.fetchingWordLyrics ? ["Refresh lyrics"] : []),
                  ...(canAnalyzeNow(t.id) ? ["Analyze now"] : []),
                  "Add to playlist",
                  ...(playlist ? [
                    ...(!query.trim() && index > 0 ? ["Move up"] : []),
                    ...(!query.trim() && index + 1 < rows.length ? ["Move down"] : []),
                    "Remove from playlist",
                  ] : ["Delete"]),
                ])]}
                choose={(action) => {
                  if (action === "Add to playlist") setAction({ kind: "pick", track: t });
                  else if (playlist && action === "Remove from playlist")
                    editPlaylist(editPosition(playlist, positions[index]));
                  else if (playlist && (action === "Move up" || action === "Move down")) {
                    const target = index + (action === "Move up" ? -1 : 1);
                    editPlaylist(editPosition(playlist, positions[index], positions[target]));
                  }
                  else if (action === "Delete") void deleteTrack(t.id);
                  else if (action === "Edit track info") editTrack(t);
                  else if (action === noteAction(t)) editNote(t);
                  else if (action === "Analyze now") analyzeNow(t.id);
                  else if (action === "Refresh lyrics") retryLyrics(t.id);
                  else load(action === "Load to A" ? 0 : 1, t.id);
                }}
              />
            </div>
          ))}
        </div>
        {playlist && !query.trim() && count > 0 && !rows.length ? (
          <div className="empty">
            Use Add tracks or drag a track onto the playlist in the sidebar.
          </div>
        ) : !count ? (
          <div className="empty">
            {busy ||
              "Import a music folder or add audio files to start mixing."}
          </div>
        ) : (
          !rows.length && (
            <div className="empty">
              {list === recommended && !picks.size
                ? a < 0 && b < 0
                  ? "Load a deck to see recommendations."
                  : "No unplayed tracks match the current tempo and key."
                : !matches.length ? "No tracks found"
                : list === recommended ? "No recommendations match your search" : playlist ? "No matches in this playlist" : "No matches in this folder"}{" "}
              <Button
                onClick={() => {
                  if (!matches.length) filter("");
                  show(null);
                }}
              >
                {matches.length && query.trim() ? "Search all tracks" : "View all tracks"} <ArrowRight size={14} />
              </Button>
            </div>
          )
        )}
      </div>
    </section>
  );
}
function App() {
  const sandbox = useMix(inSandbox);
  const notice = useMix((s) => s.notice);
  useEffect(() => {
    const stopProgress = watchAnalysis();
    const stopIdle = watchIdleAnalysis();
    void restoreLibrary();
    const fit = () => {
      const zoom = Math.min(1, window.innerWidth / 1000);
      document.documentElement.style.setProperty("--scale", String(zoom));
    };
    fit();
    window.addEventListener("resize", fit);
    let frame = requestAnimationFrame(advance);
    function advance(now: number) {
      tick();
      frame = requestAnimationFrame(advance);
    }
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        e.code === "KeyS" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.repeat &&
        !(
          e.target instanceof Element &&
          e.target.closest("input, textarea, select, [contenteditable]")
        ) &&
        !document.querySelector("[role=menu]")
      ) {
        toggleSnap();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        document.getElementById("search")?.focus();
        return;
      }
      if (
        e.target instanceof HTMLInputElement ||
        document.querySelector("[role=menu]")
      )
        return;
      if (e.code === "Space" || e.code === "Slash") {
        if (e.target instanceof HTMLButtonElement && e.code === "Space") return;
        e.preventDefault();
        const i = e.code === "Space" ? 0 : 1;
        edit(i, { play: !get().decks[i].play });
      }
    }
    window.addEventListener("keydown", keys);
    return () => {
      stopProgress?.();
      stopIdle?.();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  return (
    <main data-sandbox={sandbox || undefined}>
      <Top />
      <Timeline />
      <div className="console">
        <DeckPanel i={0} />
        <Mixer />
        <DeckPanel i={1} />
      </div>
      <Library />
      <TrackNoteEditor />
      {notice && (
        <motion.div
          role="status"
          className="toast"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {notice}
        </motion.div>
      )}
    </main>
  );
}
if (
  navigator.userAgent.includes("Electron") &&
  navigator.platform.includes("Mac")
)
  document.body.classList.add("mac");
createRoot(document.getElementById("root")!).render(<>
  <Startup />
  <App />
</>);
