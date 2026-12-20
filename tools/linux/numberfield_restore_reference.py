# SPDX-License-Identifier: Apache-2.0
"""Project Chromium restore observations onto the native comparison fields."""

import argparse
import hashlib
import json
from pathlib import Path


# Reference capture from #546, verified by compare-numberfield-windows-focus.mjs.
# Keep timestamps, HWNDs, process IDs and generated DOM IDs out of the fixture.
DIGESTS = {
    "light": "aa3416f38beb88e088c6ff7d4827af1c00aecaeefa0eaafcb435f42475c7df74",
    "dark": "7306a95667ff00c6435597d35c9c4d42406b00c29fe32839876dbcc871fb2802",
}
REFERENCE = Path(__file__).with_name("numberfield-restore.json")
FIELDS = ("focus", "ring", "border", "draft", "changes")


def project(directory, theme, pinned=False):
    raw = (directory / ("chromium-" + theme) / "rows.json").read_bytes()
    if pinned and hashlib.sha256(raw).hexdigest() != DIGESTS[theme]:
        raise ValueError(f"Unrecognized {theme} reference capture")
    rows = []
    for sample in json.loads(raw.decode("utf-8-sig")):
        state = sample["state"]
        if not all(event["trusted"] for event in state["browserFocusEvents"]):
            raise ValueError("Reference includes untrusted events")
        rows.append({"phase": sample["phase"], "input": sample["input"],
                     "state": {name: state[name] for name in FIELDS}})
    if len(rows) != 37:
        raise ValueError("Incomplete browser restoration comparison")
    return rows


def load(source, theme):
    expected = json.loads(REFERENCE.read_text(encoding="utf-8"))[theme]
    if source.is_dir():
        observed = project(source, theme)
        if observed != expected:
            raise ValueError(f"{theme} browser observations differ from the pinned fixture")
    elif source.resolve(strict=True) != REFERENCE.resolve(strict=True):
        raise ValueError("Expected the checked-in reference or a browser capture directory")
    return expected


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--write-pinned", action="store_true", help="regenerate from the original #546 capture")
    args = parser.parse_args()
    if args.write_pinned:
        parts = []
        for theme in DIGESTS:
            rows = project(args.directory, theme, pinned=True)
            parts.append(f'  "{theme}": [\n    ' + ",\n    ".join(map(json.dumps, rows)) + "\n  ]")
        REFERENCE.write_text("{\n" + ",\n".join(parts) + "\n}\n", encoding="utf-8", newline="\n")
    for theme in DIGESTS:
        print(theme, len(load(args.directory, theme)), "Chromium restore observations")
