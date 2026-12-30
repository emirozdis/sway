import os
from pathlib import Path

HOME = Path(os.environ.get("SWAY_HOME", Path(__file__).resolve().parents[1]))
