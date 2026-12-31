#!/usr/bin/env python3
"""Packt extension/ als dist/seitenzoom-<version>.xpi."""
import json
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parent
source = root / "extension"
version = json.loads((source / "manifest.json").read_text(encoding="utf-8"))["version"]
target = root / "dist" / f"seitenzoom-{version}.xpi"
target.parent.mkdir(exist_ok=True)

with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
    for file in sorted(source.rglob("*")):
        if file.is_file():
            archive.write(file, file.relative_to(source).as_posix())
print(target)
