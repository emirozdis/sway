"""Optional FP32 kernels for the CPU Harmonix ensemble."""
import ctypes
from pathlib import Path
import torch


def kernels():
    fn = ctypes.CDLL(str(Path(__file__).with_name("native") / "attention.dylib")).sway_attention
    fn.argtypes = [ctypes.c_void_p] * 4 + [ctypes.c_int64] * 4
    fn.restype = None

    def run(a, b, bias, dilation):
        a, b = a.contiguous(), b.contiguous()
        h = b.shape[2] if b.ndim == 5 else 1
        out = b.new_empty((*b.shape[:-1], 5 if h == 1 else 25)) if bias is not None else torch.empty_like(b)
        fn(a.data_ptr(), b.data_ptr(), bias.data_ptr() if bias is not None else None,
           out.data_ptr(), b.shape[0]*2, h, b.shape[-2], dilation)
        return out
    return run


def install(model):
    from allin1.models.dinat import NeighborhoodAttention1d, NeighborhoodAttention2d
    from natten.functional import natten1dav, natten1dqkrpb, natten2dav, natten2dqkrpb
    try:
        run = kernels()
    except OSError:
        return

    # NATTEN's FP32 reduction can differ across builds. Check the installed
    # kernels before replacing them and leave them in place if they differ.
    with torch.no_grad():
        rng = torch.Generator(device="cpu").manual_seed(101)
        for dims, qk, av in [
            ((13,), natten1dqkrpb, natten1dav),
            ((11, 13), natten2dqkrpb, natten2dav),
        ]:
            shape = (1, 2, *dims, 12)
            q, k, v = (torch.randn(shape, generator=rng) for _ in range(3))
            bias = torch.randn((2,) + (9,) * len(dims), generator=rng)
            ref = qk(q, k, bias, 5, 2)
            weights = ref.softmax(-1)
            if (not torch.equal(run(q, k, bias, 2), ref)
                    or not torch.equal(run(weights, v, None, 2), av(weights, v, 5, 2))):
                return

    def wrap(original, spatial, scores):
        def forward(a, b, *args):
            k, d = args[-2:]
            bias = args[0] if scores else None
            shape = b.shape
            if (torch.is_grad_enabled() or k != 5 or not isinstance(d, int) or d < 1
                    or b.ndim != (5 if spatial else 4) or shape[1] != 2 or shape[-1] != 12
                    or min(shape[2:-1]) < 5*d
                    or a.shape != (*shape[:-1], 12 if scores else (25 if spatial else 5))
                    or (scores and (bias is None or not bias.is_contiguous()
                                    or bias.shape != ((2, 9, 9) if spatial else (2, 9))))
                    or any(t.device.type != "cpu" or t.dtype != torch.float32
                           for t in (a,b,bias) if t is not None)):
                return original(a, b, *args)
            return run(a, b, bias, d)
        return forward

    for fold in model.models:
        for layer in fold.modules():
            if isinstance(layer, (NeighborhoodAttention1d, NeighborhoodAttention2d)):
                spatial = isinstance(layer, NeighborhoodAttention2d)
                layer.nattendqkrpb = wrap(layer.nattendqkrpb, spatial, True)
                layer.nattendav = wrap(layer.nattendav, spatial, False)
