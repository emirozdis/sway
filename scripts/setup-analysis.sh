#!/bin/bash
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
home="${SWAY_HOME:-$scripts/../..}"
mkdir -p "$home"
cd "$home"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export UV_CACHE_DIR="$PWD/.cache/uv"
export HF_HOME="$PWD/.cache/hf"
export TORCH_HOME="$PWD/.cache/torch"
export MPLCONFIGDIR="$PWD/.cache/mpl"
export CXXFLAGS="-Wno-invalid-specialization ${CXXFLAGS:-}"
export HF_HUB_DISABLE_XET=1

if [[ ! -x .venv/bin/python ]]; then
  uv venv --python 3.10 .venv
fi
python="$PWD/.venv/bin/python"
export PATH="$PWD/.venv/bin:$PATH"
uv pip install --python "$python" 'setuptools==75.9.1' wheel 'cython<3' numpy==1.26.4 \
  torch==2.5.1 torchaudio==2.5.1 'cmake<4' ninja packaging scipy mido \
  librosa==0.11.0 demucs==4.0.1 hydra-core 'huggingface-hub<1' matplotlib soundfile
uv pip install --python "$python" --no-build-isolation --no-deps natten==0.15.1 \
  'git+https://github.com/CPJKU/madmom.git@27f032e8947204902c675e5e341a3faf5dc86dae'

# Sway passes stem arrays directly to the spectrogram processor.
mkdir -p .build
source_dir=$(mktemp -d "$PWD/.build/allin1.XXXXXX")
trap 'rm -rf "$source_dir"' EXIT
git clone --quiet https://github.com/mir-aidj/all-in-one.git "$source_dir"
git -C "$source_dir" checkout --quiet 18e78903c0365147a2c5d4e5e57ebf88cb7d800e
git -C "$source_dir" apply --unidiff-zero "$scripts/allin1.patch"
uv pip install --python "$python" --no-deps --reinstall "$source_dir"
if [ ! -f .build/swaydeps/essentia/__init__.py ] || [ ! -d .build/swaydeps/pyloudnorm ]; then
 uv pip install --cache-dir .cache/uv --target .build/swaydeps --python .venv/bin/python --no-deps essentia==2.1b6.dev1389 pyloudnorm==0.2.0
fi
if [ ! -d .build/wordlyrics/faster_whisper ]; then
 uv pip install --cache-dir .cache/uv --target .build/wordlyrics --python .venv/bin/python 'faster-whisper==1.2.1'
fi

# Download weights once so the analysis worker can operate offline.
"$python" - <<'PYTHON'
from demucs.pretrained import get_model
from allin1.models import load_pretrained_model
get_model("htdemucs")
load_pretrained_model("harmonix-all", device="cpu")
PYTHON
