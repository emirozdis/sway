"""Analysis worker. All time values refer to the decoded master."""

from pathlib import Path
from runtime import HOME
import json, os, sys

root = HOME
cache = root / ".cache"
sys.path.insert(0, str(root / ".build/swaydeps"))
os.environ.update(
    XDG_CACHE_HOME=str(cache),
    HF_HOME=str(cache / "hf"),
    TORCH_HOME=str(cache / "torch"),
    MPLCONFIGDIR=str(cache / "mpl"),
    MPLBACKEND="Agg",
    HF_HUB_OFFLINE="1",
    OMP_NUM_THREADS="4",
)
import numpy as np
import soundfile as sf

R = 44100


def rms(x):
    return np.sqrt(np.mean(np.square(x), axis=-1))


def envelope(x):
    return rms(np.pad(x, (0, -len(x) % R)).reshape(-1, R))


def norm(x):
    return np.clip(x / max(0.001, np.percentile(x, 95)), 0, 1)


def key(x):
    if rms(x) < 0.0001:
        return dict(keyUnavailable=True)
    # Avoid instantiating every algorithm to generate essentia.standard docs.
    from essentia import _essentia

    extractor = _essentia.Algorithm("KeyExtractor")
    extractor.__configure__(profileType="edma", sampleRate=float(R))
    note, scale, strength = extractor.__compute__(np.ascontiguousarray(x))
    pc = (
        dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)[note[0]]
        + note.count("#")
        - note.count("b")
    )
    major = scale == "major"
    code = str((7 * pc + (7 if major else 4)) % 12 + 1) + ("B" if major else "A")
    return dict(key=code, musical=note + " " + scale, strength=round(strength, 3))


def progress(percent, stage):
    print(f"SWAY {percent} {stage}", file=sys.stderr, flush=True)


def master(folder):
    path = folder / "master.wav"
    if path.exists():
        audio, rate = sf.read(path, dtype="float32", always_2d=True)
        assert rate == R and audio.shape[1] == 2
        return audio
    pcm = np.memmap(folder.parent / "main.pcm", dtype="<i2", mode="r")
    return pcm.reshape(-1, 2).astype("float32") / 32768


def basics(audio):
    import pyloudnorm

    loud = pyloudnorm.Meter(R).integrated_loudness(audio)
    if not np.isfinite(loud):
        raise ValueError("No measurable loudness")
    return dict(lufs=round(loud, 1), **key(audio.mean(axis=1)))


def checkpoint(folder, result):
    temp = folder / "report.tmp"
    temp.write_text(json.dumps(result, allow_nan=False))
    temp.replace(folder / "report.json")


def analyze(folder):
    repair = folder / "repair.json"
    plan = json.loads(repair.read_text()) if repair.exists() else {}
    missing = set(
        plan.get(
            "missing",
            [
                "key",
                "loudness",
                "stems",
                "rhythm",
                "phrases",
                "energy",
                "points",
                "waveforms",
            ],
        )
    )
    result = plan.get("report") or {}
    audio = master(folder)
    if missing & {"key", "loudness"}:
        progress(3, "Key & loudness")
        result.update(basics(audio))
        checkpoint(folder, result)
    if missing <= {"key", "loudness"}:
        if not missing:
            checkpoint(folder, result)
        return
    x = audio.mean(axis=1)
    loud = result["lufs"]
    stem_dir = folder.parent
    if "stems" in missing:
        from separation import Separation

        stem_dir = folder
        progress(10, "Separating stems")
        job = Separation(folder, audio)
        while job.todo:
            info = job.step([])
            progress(10 + int(52 * info["fraction"]), "Separating stems")
        del job
    del audio
    stems = [
        np.memmap(stem_dir / f"{i}.pcm", dtype="<i2", mode="r").reshape(-1, 2)
        for i in range(4)
    ]
    if missing & {"rhythm", "phrases"}:
        from inference import structure

        progress(63, "BPM, beats & phrases")
        ai = structure(folder / "master.wav", stems, progress)
        result.update(
            beats=ai["beats"],
            bars=ai["downbeats"],
            bpm=ai["bpm"],
            phrases=[
                dict(start=s["start"], label=s["label"].title()) for s in ai["segments"]
            ],
        )
        checkpoint(folder, result)
        progress(89, "Beat grid ready")
    else:
        ai = dict(
            beats=result["beats"],
            downbeats=result["bars"],
            bpm=result["bpm"],
            segments=result["phrases"],
        )
    curves, peaks = [], []
    for i, raw in enumerate(stems):
        progress(90 + i, "Stem waveforms")
        stem = raw.astype("float32") / 32768
        curves.append(envelope(stem.mean(axis=1)))
        if "waveforms" in missing:
            peaks.append(
                np.minimum(
                    100,
                    np.maximum.reduceat(
                        abs(stem).max(axis=1),
                        np.arange(0, len(stem), R / 125).astype(int),
                    )
                    * 100,
                )
                .astype(int)
                .tolist()
            )
    if peaks:
        result["stemPeaks"] = peaks
        checkpoint(folder, result)
    if not missing.intersection({"energy", "points", "rhythm", "phrases", "stems"}):
        return
    import scipy.signal as signal

    progress(94, "Energy")
    vocal, drum, bass, other = curves
    highs = envelope(
        signal.sosfilt(signal.butter(2, 5000, "highpass", fs=R, output="sos"), x)
    )
    kick = envelope(
        signal.sosfilt(signal.butter(2, [45, 150], "bandpass", fs=R, output="sos"), x)
    )
    power = envelope(x)
    e = (
        0.28 * norm(power)
        + 0.18 * norm(bass)
        + 0.19 * norm(drum)
        + 0.12 * norm(kick)
        + 0.10 * norm(highs)
        + 0.06 * norm(vocal)
        + 0.07 * norm(other)
    )
    energy = int(
        np.clip(
            np.round(
                1 + 9 * (0.55 * np.mean(e) + 0.45 * np.clip((loud + 28) / 22, 0, 1))
            ),
            1,
            10,
        )
    )
    beats = np.array(ai["beats"])
    bars = np.array(ai["downbeats"])
    bpm = ai["bpm"]
    if len(beats) > 16:
        lag = beats[16:] - beats[:-16]
        bpm = round(960 / np.median(lag), 2)
    progress(96, "Remix points")
    pts = []

    def point(label, t, score):
        if not len(beats):
            return
        j = int(abs(beats - t).argmin())
        pts.append(
            dict(
                label=label,
                time=float(beats[j]),
                beat=j + 1,
                confidence=round(float(np.clip(score, 0, 1)), 2),
            )
        )

    if len(bars) > 2:
        idx = np.minimum(bars.astype(int), len(e) - 1)
        clean = (norm(drum)[idx] + 1 - norm(vocal)[idx]) / 2
        n = max(1, len(idx) // 4)
        for label, k in [
            ("Mix In", clean[:n].argmax()),
            ("Mix Out", len(idx) - n + clean[-n:].argmax()),
        ]:
            point(label, bars[k], clean[k])
        change = np.array(
            [e[j : j + 3].mean() - e[max(0, j - 3) : j].mean() if j else 0 for j in idx]
        )
        k = change.argmax()
        if change[k] > 0.12:
            point("Drop", bars[k], change[k] * 2)
            if k >= 4 and e[idx[k - 4]] < e[idx[k - 1]]:
                point("Build", bars[k - 4], change[k] * 2)
        k = change.argmin()
        if change[k] < -0.12:
            point("Break", bars[k], -change[k] * 2)
        if vocal.max() > 0.005:
            j = np.argmax(vocal > vocal.max() * 0.23)
            point("Vocal In", j, norm(vocal)[j])
        if len(idx) > 8:
            scores = [
                clean[i] * (1 - abs(e[idx[i : i + 4]] - e[idx[i + 4 : i + 8]]).mean())
                for i in range(len(idx) - 8)
            ]
            point("Loop", bars[np.argmax(scores)], max(scores))
        point("Exit", bars[-2], clean[-2])
    phrases = [dict(start=s["start"], label=s["label"].title()) for s in ai["segments"]]
    result.update(
        energy=energy,
        curve=e.round(3).tolist(),
        points=pts,
        beats=beats.tolist(),
        bars=bars.tolist(),
        phrases=phrases,
        bpm=float(bpm or 0),
    )
    checkpoint(folder, result)


def dispatch(request, jobs):
    folder = Path(request["folder"]).resolve()
    stage = request["stage"]
    if stage == "step":
        from separation import Separation

        try:
            if folder not in jobs:
                jobs[folder] = Separation(folder, master(folder))
            info = jobs[folder].step(request["positions"])
            if info["done"]:
                del jobs[folder]
            return info
        except Exception:
            jobs.pop(folder, None)
            raise
    if stage == "basics":
        return basics(master(folder))
    analyze(folder)


if __name__ == "__main__":
    if sys.argv[1] == "--worker":
        jobs = {}
        for line in sys.stdin:
            try:
                result = dispatch(json.loads(line), jobs)
                print(
                    "SWAY_DONE",
                    json.dumps(result, allow_nan=False),
                    file=sys.stderr,
                    flush=True,
                )
            except Exception as exc:
                print("SWAY_ERROR", json.dumps(str(exc)), file=sys.stderr, flush=True)
    else:
        analyze(Path(sys.argv[1]).resolve())
