"""Run discovered unittest modules individually, including non-package tests/."""
import os
from pathlib import Path
import subprocess
import sys

# A simple discovery command exits zero when it finds no tests. Inspect the
# TestResult too, so an empty suite or an entirely skipped file fails closed.
runner = """
import sys, unittest
suite = unittest.defaultTestLoader.discover(sys.argv[1], pattern=sys.argv[2])
result = unittest.TextTestRunner(verbosity=2).run(suite)
if result.testsRun <= len(result.skipped):
    raise SystemExit("No active tests in " + sys.argv[2])
raise SystemExit(0 if result.wasSuccessful() else 1)
"""
for name in sys.argv[1:]:
    path = Path(name)
    subprocess.run([sys.executable, "-c", runner, str(path.parent), path.name],
                   env={**os.environ, "PYTHONPATH": "/work"}, check=True)
