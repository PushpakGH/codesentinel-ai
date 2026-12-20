import importlib.metadata
import json
import sys
from pathlib import Path

packages = json.loads(Path("/input/checks/pins.json").read_text())
for name, expected in packages.items():
    actual = importlib.metadata.version(name)
    if actual != expected:
        sys.exit(f"Environment mismatch for {name}, expected {expected} but found {actual}")
