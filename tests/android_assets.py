"""Compare the assets in the Android package with the checked-in game."""
import hashlib
import sys
import zipfile
from pathlib import Path

game = Path(__file__).resolve().parents[1] / "Game"
with zipfile.ZipFile(sys.argv[1]) as apk:
    files = sorted(path for path in game.rglob("*") if path.is_file())
    for path in files:
        name = "assets/" + path.relative_to(game).as_posix()
        if hashlib.sha256(apk.read(name)).digest() != hashlib.sha256(path.read_bytes()).digest():
            sys.exit(f"Packaged game file differs: {name}")
    print(f"Verified {len(files)} Android game assets")
