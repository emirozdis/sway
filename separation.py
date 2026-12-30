"""Chunked HTDemucs with the same padding, shift and overlap as apply_model."""

from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import os
import json
from runtime import HOME
import random
import sys

import numpy as np
import torch
from demucs.apply import TensorChunk
from demucs.utils import center_trim

NAMES = ("vocals", "drums", "bass", "other")
RATE = 44100
PROFILE = HOME / ".cache/stem-device-955717e8-v1.json"


@lru_cache(maxsize=1)
def separator():
    from demucs.pretrained import get_model

    bag = get_model("htdemucs")
    (model,) = bag.models
    assert model.samplerate == RATE and model.audio_channels == 2
    return Accelerator(model.eval())


class Accelerator:
    def __init__(self, model):
        self.model = model
        self.device = "cpu"
        requested = os.getenv("SWAY_STEM_DEVICE", "auto")
        if requested not in ("cpu", "mps", "coreml", "auto"):
            raise ValueError("Unknown SWAY_STEM_DEVICE")
        if requested == "auto" and PROFILE.is_file():
            try:
                profile = json.loads(PROFILE.read_text())
                if profile["torch"] == torch.__version__:
                    requested = profile["device"]
            except (OSError, KeyError, ValueError, TypeError):
                pass
        self.core = None
        if requested == "coreml":
            try:
                from coreml_stems import predictor

                self.core = predictor(model)
                self.device = "coreml"
                return
            except Exception as exc:
                print(f"Core ML unavailable: {exc}", file=sys.stderr)
        if requested != "cpu" and torch.backends.mps.is_available():
            try:
                model.to("mps")
                self.device = "mps"
            except (RuntimeError, NotImplementedError) as exc:
                self.fallback(exc)

    def fallback(self, exc):
        print(f"Stem acceleration failed, retrying on CPU: {exc}", file=sys.stderr)
        self.core = None
        self.model.cpu()
        self.device = "cpu"

    @torch.inference_mode()
    def predict(self, chunk):
        length = chunk.length
        padded = chunk.padded(self.model.valid_length(length))
        try:
            out = (
                self.core(padded)
                if self.core
                else self.model(padded.to(self.device)).cpu()
            )
            if not torch.isfinite(out).all():
                raise RuntimeError("Non-finite HTDemucs output")
        except (RuntimeError, NotImplementedError, ValueError) as exc:
            if self.device == "cpu":
                raise
            self.fallback(exc)
            return self.predict(chunk)
        return center_trim(out, length)[0]


def merge(ranges, start, end):
    """Return disjoint half-open ranges, including only immutable samples."""
    result = []
    for a, b in sorted([*ranges, (start, end)]):
        if result and a <= result[-1][1]:
            result[-1] = (result[-1][0], max(result[-1][1], b))
        elif a < b:
            result.append((a, b))
    return result


class Separation:
    def __init__(self, folder, audio, engine=None):
        self.folder = folder
        self.engine = engine or separator()
        model = self.engine.model
        self.order = [model.sources.index(name) for name in NAMES]
        wav = torch.from_numpy(audio.T.copy())
        mono = wav.mean(0)
        self.mean, self.std = mono.mean(), mono.std()
        if not torch.isfinite(self.std) or self.std <= 0:
            raise ValueError("Cannot normalize silent or phase-cancelled audio")
        wav.sub_(self.mean).div_(self.std)
        self.frames = len(audio)
        pad = RATE // 2
        offset = random.randint(0, pad)
        self.shift = pad - offset
        self.mix = TensorChunk(
            torch.nn.functional.pad(wav[None], (pad, pad)),
            offset,
            self.frames + self.shift,
        )
        self.width = int(model.segment * RATE)
        self.stride = int(0.75 * self.width)
        self.overlap = self.width - self.stride
        self.todo = set(range(0, self.mix.length, self.stride))
        self.total = len(self.todo)
        self.ranges = []
        weight = torch.cat(
            (
                torch.arange(1, self.width // 2 + 1),
                torch.arange(self.width - self.width // 2, 0, -1),
            )
        )
        self.weight = (weight / weight.max()).numpy()
        # The sparse scratch mapping is also the native mixer's preview.
        # A frame is published once, after all contributing windows have arrived.
        self.data = np.memmap(
            folder / "preview.f32", dtype="<f4", mode="w+", shape=(self.frames, 4, 2)
        )
        self.peak = np.zeros(4, dtype=np.float32)

    def choose(self, positions):
        for position in positions:
            frame = max(0, min(self.frames - 1, round(position * RATE))) + self.shift
            base = frame // self.stride * self.stride
            for start in (
                base,
                base - self.stride,
                base + self.stride,
                base + 2 * self.stride,
            ):
                if start in self.todo and start + self.width > frame:
                    return start
        return min(self.todo)

    def add(self, start, output):
        first = max(0, self.shift - start)
        a = start + first - self.shift
        b = start + output.shape[-1] - self.shift
        values = output[self.order, :, first:].permute(2, 0, 1).numpy()
        weights = self.weight[first : output.shape[-1]]
        # The first and last overlap may still need a neighboring window.
        left, right = start - self.stride, start + self.stride
        left_end = min(b, max(a, start + self.overlap - self.shift))
        right_start = min(b, right - self.shift)
        target = self.data[a:b]
        np.add(target, values * weights[:, None, None], out=target)
        lo = left_end if left in self.todo else a
        hi = right_start if right in self.todo else b
        if hi <= lo:
            return
        denom = weights.copy()
        if left >= 0 and left_end > a:
            denom[: left_end - a] += self.weight[
                self.stride + first : self.stride + first + left_end - a
            ]
        if b > right_start:
            denom[right_start - a :] += self.weight[: b - right_start]
        part = self.data[lo:hi]
        part /= denom[lo - a : hi - a, None, None]
        part *= float(self.std)
        part += float(self.mean)
        self.peak = np.maximum(self.peak, np.abs(part).max(axis=(0, 2)))
        self.ranges = merge(self.ranges, lo, hi)

    def step(self, positions):
        count = 2 if self.engine.device == "cpu" else 1
        batch = []
        for _ in range(min(count, len(self.todo))):
            start = self.choose(positions)
            self.todo.remove(start)
            batch.append(start)
        # Keep the other window pending until its result is actually added.
        self.todo.update(batch)
        chunks = [TensorChunk(self.mix, i, self.width) for i in batch]
        if len(batch) > 1:
            with ThreadPoolExecutor(2) as pool:
                outputs = list(pool.map(self.engine.predict, chunks))
        else:
            outputs = [self.engine.predict(chunks[0])]
        for start, out in zip(batch, outputs):
            self.todo.remove(start)
            self.add(start, out)
        if not self.todo:
            self.finish()
        return dict(
            device=self.engine.device,
            ranges=self.ranges,
            fraction=1 - len(self.todo) / self.total,
            done=not self.todo,
        )

    def finish(self):
        assert self.ranges == [(0, self.frames)]
        # Match Demucs' per-source prevent_clip rescaling before PCM16 export.
        scale = np.maximum(1, self.peak * np.float32(1.01))
        files = [
            np.memmap(
                self.folder / f"{i}.pcm", mode="w+", dtype="<i2", shape=(self.frames, 2)
            )
            for i in range(4)
        ]
        for start in range(0, self.frames, RATE * 8):
            region = slice(start, start + RATE * 8)
            pcm = np.rint(self.data[region] / scale[None, :, None] * 32768)
            for index, dest in enumerate(files):
                dest[region] = pcm[:, index].clip(-32768, 32767)
