#!/usr/bin/env python3
"""Replay the audited two-client Wayland drop captures without opening a display."""

import argparse
import json
from pathlib import Path
import re
import runpy


ROOT = Path(__file__).resolve().parent
driver = runpy.run_path(str(ROOT / "check-wayland-text-drop.py"))
digest, lines, matrix, assert_case = (driver[name] for name in ("digest", "lines", "matrix", "assert_case"))


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def archive(root):
    audited = read(root / "archive-audit.json")
    assert re.fullmatch(r"[\da-f]{40}", audited["sourceRevision"])
    assert digest(root / audited["archive"]) == audited["sha256"]
    return {"revision": audited["sourceRevision"], "archive_sha256": audited["sha256"],
            "binary_sha256": digest(root / "chrovelleaf-transfer")}


def selection(records, pair):
    start, end = pair
    assert 0 <= start < end <= len(records), pair
    return records[start:end]


def compare(root, package, endpoint, stage):
    directory = root / f"{endpoint}-{stage}"
    path = directory / "run.json"
    receipt = read(path)
    assert receipt["endpoint"] == endpoint and receipt["stage"] == stage
    assert receipt["binary_sha256"] == package["binary_sha256"]
    assert receipt["source_script_sha256"] == digest(ROOT / "transfer-wayland-text-source.py")
    if "server" in receipt:
        server = receipt["server"]
        assert server["kind"] == endpoint and server["version"], server
        if endpoint == "weston":
            assert server["socket"].startswith("/tmp/") and server["socket"].endswith("/wayland-typed")
            assert server["compositor_pid"] > 0 and "X.Org Xvfb " in server["xorg"]
        else:
            assert server["socket"].startswith("/mnt/wslg/")
    if not receipt["completed"]:
        assert endpoint == "wslg" and receipt["error"], receipt
    else:
        assert "server" in receipt and receipt["source"]["pid"] > 0
        assert list(receipt["targets"]) == (["enabled", "disabled"] if stage == "candidate" else ["enabled"])
    if "source" in receipt:
        source = lines(directory / "source.log")
        assert sum(line.startswith(f"gtk-source-ready:{receipt['source']['pid']}:") for line in source) == 1
        assert any("wl_registry" in line and "wl_data_device_manager" in line for line in source)
    for mode, target in receipt["targets"].items():
        assert target["pid"] > 0 and target["sha256"] == package["binary_sha256"]
        target_lines = lines(directory / f"target-{mode}.log")
        ready = f"wayland-typed-ready:{target['pid']}" if stage == "candidate" else "wayland-recipient-ready"
        assert target_lines.count(ready) == 1
        assert any("wl_registry" in line and "wl_data_device_manager" in line for line in target_lines)
        if "source" in receipt:
            assert receipt["source"]["pid"] != target["pid"]
            if endpoint == "wslg" and (receipt["completed"] or ("hwnd" in receipt["source"] and "hwnd" in target)):
                assert receipt["source"]["hwnd"] != target["hwnd"]
    expected = matrix(stage)
    actual = receipt["cases"]
    assert [row["name"] for row in actual] == [case.name for case in expected[:len(actual)]]
    if receipt["completed"]:
        assert len(expected) == len(actual), path
    last_source_line = 0
    last_target_line = {}
    for case, row in zip(expected, actual):
        assert row["target"] == case.target
        assert row["source_lines"][0] >= last_source_line
        assert row["target_lines"][0] >= last_target_line.get(case.target, 0)
        source_lines = selection(source, row["source_lines"])
        target_lines = selection(lines(directory / f"target-{case.target}.log"), row["target_lines"])
        checked = assert_case(case, stage, source_lines, target_lines)
        assert checked == {key: row[key] for key in checked}, (stage, endpoint, case.name)
        last_source_line = row["source_lines"][1]
        last_target_line[case.target] = row["target_lines"][1]
    return {"completed": receipt["completed"], "cases": len(actual), "receipt_sha256": digest(path),
            "server": receipt.get("server"), "error": receipt.get("error")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    before, after = archive(args.baseline), archive(args.candidate)
    assert before["revision"] != after["revision"] and before["binary_sha256"] != after["binary_sha256"]
    stages = [(args.baseline, before, "baseline"), (args.candidate, after, "candidate"),
              (args.candidate, after, "legacy")]
    weston = {stage: compare(root, package, "weston", stage) for root, package, stage in stages}
    wslg = {stage: compare(root, package, "wslg", stage) for root, package, stage in stages[:2]}
    if wslg["baseline"]["completed"] and wslg["candidate"]["completed"] or (args.candidate / "wslg-legacy/run.json").is_file():
        wslg["legacy"] = compare(args.candidate, after, "wslg", "legacy")
    print(json.dumps({"baseline": before, "candidate": after, "weston": weston, "wslg": wslg}, indent=2))


if __name__ == "__main__":
    main()
