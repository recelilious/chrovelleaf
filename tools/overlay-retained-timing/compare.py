#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Verify a complete WSLg software timing matrix and replay its pixel endpoints."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import statistics

WARM_UP, MEASURED, FRAMES, POLL_MS = 2, 9, 24, 10
RED, WHITE = (255, 0, 0, 255), (255, 255, 255, 255)


class InvalidReceipt(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise InvalidReceipt(reason)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_projection(data, protocol, executable_sha):
    require(data["protocol"] == protocol, "projection protocol mismatch")
    require(data["executable"]["sha256"] == executable_sha, "projection executable mismatch")
    completion = data["completion"]
    require(completion == {"mode": "require-exit", "verified_exit_code": 0}, "client exit unverified")
    renderer = data["evidence"]["renderer"]
    require(renderer == "Slint: Build config: release; Backend: software", "expected release software renderer")
    frame = data["evidence"]["frame"]
    require(re.search(r"average frames per second: [1-9][0-9]*\b", frame), "missing live frame report")

    window = data["evidence"]["window"]
    connection = data["evidence"]["connection"]
    socket = data["display"]["connected_socket"]
    projected_socket = Path(data["display"]["projected_socket"])
    require(projected_socket.is_relative_to("/mnt/wslg"), "socket is outside WSLg")
    require(f'sun_path="{socket}"' in connection and connection.endswith("= 0"), "missing socket connection")
    if protocol == "wayland":
        require(data["server"] == "WSLg" and data["display"]["variable"] == "WAYLAND_DISPLAY",
                "expected projected Wayland")
        require(Path(socket).name == projected_socket.name == Path(data["display"]["value"]).name,
                "unexpected Wayland socket")
        require(all(term in window for term in ("configured xdg_toplevel", "wl_shm", "compositor frame callback")),
                "missing projected Wayland frame callback")
    else:
        require(data["server"] == "WSLg XWayland" and data["display"]["variable"] == "DISPLAY",
                "expected projected XWayland")
        display = re.fullmatch(r":(\d+)(?:\.\d+)?", data["display"]["value"])
        require(display and socket.endswith(f"/.X11-unix/X{display[1]}") and Path(socket).name == projected_socket.name,
                "unexpected XWayland socket")
        require(f"_NET_WM_PID={data['client_pid']}" in window and "IsViewable" in window,
                "missing projected viewable XWayland window")


def timing_rows(path):
    return [line.split()[1:] for line in path.read_text(encoding="utf-8", errors="replace").splitlines()
            if line.startswith("retained ")]


def measure(rows, scale):
    stream = iter(rows)

    def take(tag, fields):
        row = next(stream, [])
        require(len(row) == fields + 1 and row[0] == tag, f"expected {tag} row, got {row}")
        return row[1:]

    width, height = 640 * scale, 440 * scale
    config = tuple(map(int, take("config", 8)))
    require(config == (1, scale, width, height, WARM_UP, MEASURED, FRAMES, POLL_MS),
            "wrong scale or workload")
    trial_results = []
    previous_trial_end = 0
    marker = None
    for trial in range(WARM_UP + MEASURED):
        index, dispatched, returned, x, y, base_start, base_end, *baseline = map(int, take("trial", 11))
        require(index == trial, "unordered or duplicate trial")
        require(previous_trial_end < base_start < base_end <= dispatched < returned, "invalid trial timestamps")
        require(tuple(baseline) == RED, "settled red marker missing")
        require(0 < x < width - 1 and 0 < y < height - 1, "marker outside framebuffer")
        if marker is None:
            marker = x, y
        require(marker == (x, y), "marker moved between trials")

        previous_end = dispatched
        sample_cost = {}
        sample_size = None
        for kind in ("black", "white"):
            num, pass_name, start, end, draw_width, draw_height = take("capture", 6)
            start, end, draw_width, draw_height = map(int, (start, end, draw_width, draw_height))
            require(int(num) == trial and kind == pass_name, "invalid black/white pass order")
            require(previous_end <= start < end <= returned, "sampler must run inside Escape dispatch")
            require(120 * scale <= draw_width <= width and 36 * scale <= draw_height <= height,
                    "sampler crop cannot contain the marker")
            if sample_size is None:
                sample_size = draw_width, draw_height
            require(sample_size == (draw_width, draw_height), "sampler crop differs between passes")
            sample_cost[kind] = end - start
            previous_end = end

        frames = []
        previous_end, green = returned, 0
        for frame in range(FRAMES):
            num, seq, start, end, *pixel = map(int, take("frame", 8))
            require((num, seq) == (trial, frame), "unordered or duplicate frame")
            require(previous_end <= start < end, "invalid frame timestamps")
            require(all(0 <= channel <= 255 for channel in pixel) and pixel[3] == 255, "invalid RGBA pixel")
            require(pixel[1] >= green, "marker fade went backward")
            frames.append((start, end, tuple(pixel)))
            previous_end, green = end, pixel[1]
        previous_trial_end = previous_end

        require(frames[0][2] == RED, "first exit snapshot lost retained child")
        require(all(frame[2] == WHITE for frame in frames[-2:]), "settled final background missing")
        first_rgba = next(frame for frame in frames if frame[2] != RED)
        first_green = next(frame for frame in frames if frame[2][1] > RED[1])
        threshold = next(frame for frame in frames if frame[2][1] > 10)
        require(first_rgba[2][0] > first_rgba[2][1], "first changed pixel skipped intermediate marker paint")
        for endpoint in (first_green, threshold):
            r, g, b, _ = endpoint[2]
            require(0 < g < r and abs(g - b) <= 1, "first changed pixel skipped intermediate marker paint")
        sampler_total = sum(sample_cost.values())
        trial_results.append({
            "trial": trial,
            "escapeUs": returned - dispatched,
            "samplerBlackUs": sample_cost["black"],
            "samplerWhiteUs": sample_cost["white"],
            "samplerTotalUs": sampler_total,
            "dispatchOutsideSamplerUs": returned - dispatched - sampler_total,
            "firstRgbaChangeUs": first_rgba[1] - dispatched,
            "firstGreenRiseUs": first_green[1] - dispatched,
            "greenAbove10Us": threshold[1] - dispatched,
            "firstRgbaChange": first_rgba[2],
            "firstGreenRiseRgba": first_green[2],
            "greenAbove10Rgba": threshold[2],
            "snapshotUs": [end - start for start, end, _ in frames],
            "sampleSpacingUs": [b[1] - a[1] for a, b in zip(frames, frames[1:])],
        })
    require(int(take("complete", 1)[0]) == WARM_UP + MEASURED and next(stream, None) is None,
            "missing or extra timing results")
    return marker, trial_results


def describe(values):
    return {"min": min(values), "median": statistics.median(values), "max": max(values)}


def summarize(trials):
    trials = trials[WARM_UP:]
    scalars = ("escapeUs", "samplerBlackUs", "samplerWhiteUs", "samplerTotalUs", "dispatchOutsideSamplerUs",
               "firstRgbaChangeUs", "firstGreenRiseUs", "greenAbove10Us")
    result = {key: describe([trial[key] for trial in trials]) for key in scalars}
    for key in ("snapshotUs", "sampleSpacingUs"):
        result[key] = describe([value for trial in trials for value in trial[key]])
    return result


def reject_bad_receipts(rows, data, protocol, scale, executable):
    def reject(expected, operation):
        try:
            operation()
        except InvalidReceipt as error:
            require(expected in str(error), f"negative case failed for an unexpected reason: {error}")
            return str(error)
        raise InvalidReceipt(f"accepted modified evidence: {expected}")

    output = {}
    first_frame = next(i for i, row in enumerate(rows) if row[0] == "frame")
    output["missingFrame"] = reject("unordered or duplicate frame",
                                   lambda: measure(rows[:first_frame] + rows[first_frame + 1:], scale))
    output["duplicateTrial"] = reject("expected capture row", lambda: measure(rows[:2] + [rows[1]] + rows[2:], scale))
    output["wrongScale"] = reject("wrong scale or workload", lambda: measure(rows, 3 - scale))
    backdated = [row.copy() for row in rows]
    backdated[first_frame][4] = str(int(backdated[first_frame][3]) - 1)
    output["backdatedFrame"] = reject("invalid frame timestamps", lambda: measure(backdated, scale))
    instant = [row.copy() for row in rows]
    for row in instant:
        if row[0] == "frame" and int(row[6]) != 0:
            row[-4:] = map(str, WHITE)
    output["lostIntermediatePaint"] = reject("skipped intermediate marker", lambda: measure(instant, scale))
    other = "x11" if protocol == "wayland" else "wayland"
    output["wrongProtocol"] = reject("protocol mismatch",
                                    lambda: check_projection({**data, "protocol": other}, protocol, executable))
    output["wrongBinary"] = reject("executable mismatch", lambda: check_projection(data, protocol, "0" * 64))
    broken_exit = {**data, "completion": {"mode": "require-exit", "verified_exit_code": 101}}
    output["failedExit"] = reject("exit unverified", lambda: check_projection(broken_exit, protocol, executable))
    no_software = {**data, "evidence": {**data["evidence"], "renderer": "Slint: Build config: debug; Backend: software"}}
    output["debugBuild"] = reject("release software renderer", lambda: check_projection(no_software, protocol, executable))
    no_frame = {**data, "evidence": {**data["evidence"], "frame": ""}}
    output["missingLiveFrame"] = reject("missing live frame", lambda: check_projection(no_frame, protocol, executable))
    no_connection = {**data, "evidence": {**data["evidence"], "connection": ""}}
    output["missingConnection"] = reject("missing socket", lambda: check_projection(no_connection, protocol, executable))
    return output


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="directory with wayland-1, wayland-2, x11-1 and x11-2 receipts")
    parser.add_argument("archive", type=Path, help="archive.json from staging")
    parser.add_argument("wayland", type=Path, help="actual Wayland executable")
    parser.add_argument("x11", type=Path, help="actual XWayland executable")
    parser.add_argument("--negatives", action="store_true", help="verify rejection of altered saved receipts")
    args = parser.parse_args()
    archive = read_json(args.archive)
    require(re.fullmatch("[0-9a-f]{40}", archive["sourceRevision"]), "invalid stock source revision")
    require(re.fullmatch("[0-9a-f]{64}", archive["sha256"]), "invalid stock archive digest")
    summary = {"sourceRevision": archive["sourceRevision"], "archiveSha256": archive["sha256"], "runs": []}
    reference = None
    for protocol, binary in (("wayland", args.wayland), ("x11", args.x11)):
        executable = digest(binary)
        for scale in (1, 2):
            directory = args.output / f"{protocol}-{scale}"
            data = read_json(directory / f"{protocol}.receipt.json")
            check_projection(data, protocol, executable)
            rows = timing_rows(directory / f"{protocol}.log")
            marker, trials = measure(rows, scale)
            logical = tuple(p / scale for p in marker)
            if reference is None:
                reference = logical
            require(all(abs(a - b) <= 1 for a, b in zip(logical, reference)), "unaligned marker across runs")
            run = {"protocol": protocol, "scale": scale, "executableSha256": executable,
                   "marker": marker, "warmup": WARM_UP, "count": MEASURED,
                   "microseconds": summarize(trials), "trials": trials}
            if args.negatives:
                run["negativeCases"] = reject_bad_receipts(rows, data, protocol, scale, executable)
            summary["runs"].append(run)
            print(f"PASS {protocol} {scale}x: {MEASURED} timed trials and {len(run.get('negativeCases', {}))} negatives")
    (args.output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
