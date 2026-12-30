import { Button } from "./Button";
import { SlidingText } from "./SlidingText";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { Download as Arrow, ArrowRight } from "lucide-react";
import {
  type Item,
  formats,
  keys,
  validDownload,
  type Download,
} from "./catalog";
import {
  tracks,
  addAudio,
  analyzeNow,
  canAnalyzeNow,
  deleteTrack,
} from "./library";
import { load, get, toast, useMix } from "./store";
import {
  MusicDialog,
  MusicResults,
  duration,
  request,
  MusicIcon,
  musicTitle,
} from "./MusicDialog";

type BrowserProps = {
  disabled: boolean;
  reveal: (id: number) => void;
};

export function MusicBrowser({ disabled, reveal }: BrowserProps) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useState<Download | null>(null);

  return (
    <>
      <Button
        disabled={disabled}
        className="yt-launch"
        onClick={() => setOpen(true)}
      >
        <MusicIcon />
        {musicTitle}
        {pending && <small>Saving…</small>}
      </Button>
      {(open || pending) && (
        <MusicSession
          open={open}
          close={() => setOpen(false)}
          reveal={(id) => {
            setOpen(false);
            reveal(id);
          }}
          pending={pending}
          start={start}
        />
      )}
    </>
  );
}

function MusicSession({
  open,
  close,
  reveal,
  pending,
  start,
}: {
  open: boolean;
  close: () => void;
  reveal: BrowserProps["reveal"];
  pending: Download | null;
  start: (download: Download | null) => void;
}) {
  useMix((s) => s.revision);

  const [query, search] = useState(""),
    [filter, choose] = useState("All"),
    [selected, pick] = useState(""),
    [error, warn] = useState("");
  const [drafts, save] = useState<Record<string, Download>>({});

  const [catalog, results] = useState<Item[]>([]);
  const [looking, wait] = useState(false);
  const [saving, saveAudio] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  async function lookup() {
    if (!query.trim() || pending) return;
    job.current?.abort();
    const controller = (job.current = new AbortController());
    wait(true);
    warn("");
    pick("");
    choose("All");
    results([]);
    try {
      const r = await request({ query }, controller.signal);
      results(await r.json());
    } catch (e) {
      if (!controller.signal.aborted) warn(String(e));
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const complete = useEffectEvent((id: number) => {
    if (!open) {
      toast(tracks[id].title + " added to the library");
      return;
    }
    if (get().decks[0].id < 0) load(0, id);
    reveal(id);
  });
  const failed = useEffectEvent((message: string) => {
    if (open) warn(message);
    else toast(message);
  });
  useEffect(() => {
    if (!pending) return;
    const controller = (job.current = new AbortController());
    const d = pending;
    async function download() {
      try {
        const format = formats.indexOf(d.format);
        const original = catalog.find((item) => item.source === d.source);
        const edits = {
          title: d.title !== original?.title ? d.title : undefined,
          artist: d.artist !== original?.artist ? d.artist : undefined,
          genre: d.genre !== original?.genre ? d.genre : undefined,
          bpm: d.bpm,
          key: d.key,
        };
        const r = await request(
          { id: d.source, format, edits },
          controller.signal,
        );
        const file = new File(
          [await r.blob()],
          d.source + "." + ["mp3", "mp3", "m4a", "wav"][format],
          {
            type: ["audio/mpeg", "audio/mpeg", "audio/mp4", "audio/wav"][
              format
            ],
          },
        );
        if (controller.signal.aborted) return;
        saveAudio(true);
        const id = await addAudio(file, d);
        complete(id);
      } catch (e) {
        if (!controller.signal.aborted) failed(String(e));
      } finally {
        if (!controller.signal.aborted) {
          start(null);
          saveAudio(false);
        }
      }
    }
    void download();
    return () => controller.abort();
  }, [pending]);
  if (!open) return null;
  const downloads = tracks.flatMap((t) =>
    t.download ? [{ ...t.download, art: t.art, len: Math.round(t.len) }] : [],
  );
  const rows = (filter === "Downloaded" ? downloads : catalog)
    .map((item) => ({
      item,
      local: tracks.find((t) => t?.download?.source === item.source),
    }))
    .filter(
      ({ local }) => filter === "All" || (filter === "Downloaded") === !!local,
    );
  const current = rows.find((r) => r.item.source === selected) ?? rows[0];
  function details({ item, local }: typeof current) {
    const d = local?.download ??
      drafts[item.source] ?? { ...item, format: formats[0] };
    const update = (patch: Partial<Download>) =>
      save({ ...drafts, [item.source]: { ...d, ...patch } });
    const mb =
      (item.len * [320, 192, 256, 1411.2][formats.indexOf(d.format)]) / 8000;
    return (
      <form
        className="yt-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (local) return reveal(local.id);
          if (!pending && validDownload(d)) {
            warn("");
            pick(item.source);
            start({
              source: item.source,
              title: d.title.trim(),
              artist: d.artist.trim(),
              genre: d.genre.trim(),
              key: d.key,
              bpm: d.bpm,
              format: d.format,
            });
          }
        }}
      >
        <div className="yt-summary">
          <img src={item.art} alt="" />
          <div>
            <small>{local ? "IN LIBRARY" : "REVIEW DOWNLOAD"}</small>
            <strong>
              <SlidingText auto>{item.title}</SlidingText>
            </strong>
            <span>
              <SlidingText auto>
                {[
                  item.artist,
                  local?.download?.album,
                  local?.download?.year,
                  duration(item.len),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </SlidingText>
            </span>
          </div>
        </div>
        <fieldset disabled={!!local || !!pending}>
          {(["title", "artist", "genre"] as const).map((field) => (
            <label key={field}>
              {field === "title"
                ? "Track title"
                : field === "artist"
                  ? "Artist"
                  : "Genre"}
              <input
                required={field === "title"}
                maxLength={field === "genre" ? 22 : 64}
                value={d[field]}
                onChange={(e) => update({ [field]: e.target.value })}
              />
            </label>
          ))}
          <div className="yt-pair">
            <label>
              BPM
              <input
                type="number"
                min="60"
                max="220"
                step="0.01"
                placeholder="Detect"
                value={d.bpm || ""}
                onChange={(e) => update({ bpm: e.target.valueAsNumber })}
              />
            </label>
            <label>
              Key
              <select
                value={d.key}
                onChange={(e) => update({ key: e.target.value })}
              >
                <option value="">Unknown</option>
                {keys.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Audio format
            <select
              value={d.format}
              onChange={(e) => update({ format: e.target.value })}
            >
              {formats.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        </fieldset>
        {local && (
          <div className="yt-pair">
            {canAnalyzeNow(local.id) && (
              <Button type="button" onClick={() => analyzeNow(local.id)}>
                Analyze now
              </Button>
            )}
            <Button type="button" onClick={() => void deleteTrack(local.id)}>
              Delete
            </Button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {pending ? (
          <Button
            type="button"
            className="yt-progress"
            disabled={saving}
            onClick={(event) => {
              event.preventDefault();
              job.current?.abort();
              start(null);
            }}
          >
            {saving ? "Analyzing audio…" : "Downloading · Cancel"}
          </Button>
        ) : (
          <Button
            type="submit"
            className="yt-submit"
            disabled={!local && !validDownload(d)}
          >
            {local ? (
              <>
                Show in library <ArrowRight size={15} />
              </>
            ) : (
              <>
                <Arrow size={16} />
                Download {mb > 0 ? "· ~" + mb.toFixed(1) + " MB" : ""}
              </>
            )}
          </Button>
        )}
      </form>
    );
  }
  return (
    <MusicDialog close={close}>
      <div className="yt-body">
        <MusicResults
          query={query}
          search={search}
          lookup={lookup}
          placeholder="Search YouTube or paste a video link"
          clear={() => {
            search("");
            results([]);
            warn("");
            choose("All");
            job.current?.abort();
            wait(false);
          }}
          filter={filter}
          choose={(f) => {
            choose(f);
            warn("");
          }}
          tabs={["All", "Not downloaded", "Downloaded"]}
          rows={rows}
          current={current}
          pick={({ item }) => {
            pick(item.source);
            warn("");
          }}
          pending={!!pending}
          looking={looking}
          empty={
            error ||
            (looking
              ? "Searching YouTube…"
              : !catalog.length
                ? "Search by title, artist or video URL"
                : "No matching tracks")
          }
        />
        {current ? (
          details(current)
        ) : (
          <div className="yt-empty">Select a track to review its details</div>
        )}
      </div>
    </MusicDialog>
  );
}
