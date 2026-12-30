"""Fixed-shape HTDemucs real-valued branches. FFT and inverse FFT stay in Torch."""

from runtime import HOME
import sys
import torch

ROOT = HOME
PACKAGE = ROOT / ".cache/htdemucs-955717e8-v1.mlpackage"


def tools():
    # Keep optional converter dependencies out of the analysis environment.
    sys.path.append(str(ROOT / ".build/coreml"))
    import coremltools as ct

    return ct


class Branches(torch.nn.Module):
    """Intercept only the FFT boundaries of a private copy of HTDemucs."""

    def __init__(self, model):
        super().__init__()
        from copy import deepcopy

        if not model.cac or model.crosstransformer.sin_random_shift:
            raise ValueError("Expected fixed HTDemucs complex-as-channels model")
        self.net = deepcopy(model)
        self.net._spec = lambda mix: self.features
        self.net._magnitude = lambda z: z
        self.net._mask = lambda z, mask: mask
        self.net._ispec = self.capture

    def capture(self, mask, length):
        self.mask = mask.flatten(1, 2)
        return 0

    def forward(self, mix, features):
        self.features = features
        waveform = self.net(mix)
        return waveform, self.mask


def predictor(model, compiled=None):
    if compiled is None:
        if not PACKAGE.is_dir():
            raise FileNotFoundError(PACKAGE)
        ct = tools()
        compiled = ct.models.MLModel(str(PACKAGE), compute_units=ct.ComputeUnit.ALL)

    def predict(mix):
        z = model._spec(mix)
        features = model._magnitude(z)
        result = compiled.predict(dict(audio=mix.numpy(), spectrum=features.numpy()))
        wave = torch.from_numpy(result["wave"])
        masks = torch.from_numpy(result["masks"]).unflatten(1, (len(model.sources), -1))
        return wave + model._ispec(model._mask(z, masks), mix.shape[-1])

    return predict


@torch.inference_mode()
def convert():
    import analyze  # initialize workspace model paths before loading weights
    from demucs.pretrained import get_model

    ct = tools()
    (model,) = get_model("htdemucs").eval().models
    frames = int(model.segment * model.samplerate)
    mix = torch.randn((1, 2, frames), generator=torch.Generator().manual_seed(12))
    features = model._magnitude(model._spec(mix))
    torch.backends.mha.set_fastpath_enabled(False)
    wrapper = Branches(model).eval()
    traced = torch.jit.trace(wrapper, (mix, features), check_trace=False)
    compiled = ct.convert(
        traced,
        convert_to="mlprogram",
        inputs=[
            ct.TensorType(name="audio", shape=mix.shape),
            ct.TensorType(name="spectrum", shape=features.shape),
        ],
        outputs=[ct.TensorType(name="wave"), ct.TensorType(name="masks")],
        compute_precision=ct.precision.FLOAT32,
        compute_units=ct.ComputeUnit.ALL,
    )
    run = predictor(model, compiled)
    sample = torch.from_numpy(
        analyze.sf.read(
            ROOT / "Vibe_Ace.wav", dtype="float32", frames=frames, always_2d=True
        )[0].T.copy()
    )
    sample = torch.nn.functional.pad(sample, (0, frames - sample.shape[-1]))
    for test in (mix, sample.expand(2, -1)[None]):
        expected = model(test)
        actual = run(test)
        torch.testing.assert_close(actual, expected, rtol=0.002, atol=0.0002)
    compiled.save(str(PACKAGE))
    print("Validated and saved", PACKAGE)


if __name__ == "__main__":
    convert()
