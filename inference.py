"""Keep the CPU ensemble resident between jobs."""

from functools import lru_cache
import numpy as np
import torch


@lru_cache(maxsize=1)
def ensemble():
    from allin1.models import load_pretrained_model
    from attention import install

    model = load_pretrained_model("harmonix-all", device="cpu")
    install(model)
    return model


@torch.inference_mode()
def structure(path, stems, progress):
    from allin1.helpers import run_inference
    from allin1.spectrogram import Signal, spectrogram_processor

    processor = spectrogram_processor()
    # All-In-One expects bass, drums, other, vocals in this order.
    spec = np.stack(
        [
            processor(Signal(stems[i], sample_rate=44100, num_channels=1))
            for i in (2, 1, 3, 0)
        ]
    )
    model = ensemble()
    hooks = []
    try:
        for i, fold in enumerate(model.models):

            def starting(*_, index=i):
                progress(
                    65 + 3 * index,
                    f"BPM, beats & phrases ({index+1}/{len(model.models)})",
                )

            hooks.append(fold.register_forward_pre_hook(starting))
        result = run_inference(path, spec, model, "cpu", False, False)
        return dict(
            beats=result.beats,
            downbeats=result.downbeats,
            bpm=result.bpm,
            segments=[dict(start=s.start, label=s.label) for s in result.segments],
        )
    finally:
        for hook in hooks:
            hook.remove()
