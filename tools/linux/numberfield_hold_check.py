# SPDX-License-Identifier: Apache-2.0
"""Check projected NumberField input against the pre-dispatch and callback logs."""

import argparse
from dataclasses import dataclass
from itertools import groupby
import json
from pathlib import Path
import re


def require(condition, message):
    if not condition:
        raise ValueError(message)


@dataclass(frozen=True)
class Edge:
    us: int
    kind: str
    value: int
    active: bool
    generation: int
    sibling: bool
    increase: bool | None = None
    replayed: bool | None = None


def read_edges(capture):
    raw = (capture / "winit.log").read_text().splitlines()
    events = iter(line for line in raw if line.startswith(("Focused(", "KeyboardInput ")))
    edges = []
    for line in (capture / "hold.tsv").read_text().splitlines():
        us, kind, value, active, generation, sibling, *detail = line.split("\t")
        # Original sibling and Wayland receipts predate per-edge replay details.
        require(len(detail) in (0, 2) and all(flag in ("true", "false") for flag in (active, sibling, *detail)),
                "invalid binding flags")
        require(not (detail and sibling == detail[0] == "true"), "two simultaneous focus owners")
        if kind == "key":
            match = re.fullmatch(
                r"KeyboardInput .*physical_key: Code\((Space|Enter)\), .*state: (Pressed|Released), "
                r"repeat: (true|false), .*is_synthetic: (true|false) .*", next(events, ""))
            require(match, "unrelated or missing keyboard event")
            key, action, repeat, synthetic = match.groups()
            action = "down" if action == "Pressed" else "up"
            if synthetic == "true":
                action = "synthetic-" + action
            elif repeat == "true":
                require(action == "down", "unexpected repeating key release")
                action = "repeat"
            kind = key.lower() + "/" + action
        elif kind in ("active", "inactive"):
            expected = "Focused(true)" if kind == "active" else "Focused(false)"
            require(next(events, "").startswith(expected), "mismatched winit focus event")
        else:
            require(kind in ("change", "occluded", "exposed"), "unknown edge")
        edge = Edge(int(us), kind, int(value), active == "true", int(generation), sibling == "true",
                    *(flag == "true" for flag in detail))
        if edges:
            prev = edges[-1]
            require(prev.us <= edge.us, "reversed time")
            cancel = kind == "inactive" or kind.endswith(("/up", "/synthetic-up"))
            require(edge.generation == prev.generation + int(cancel), "wrong cancellation generation")
        edges.append(edge)
    require(next(events, None) is None, "extra winit event")
    return edges


def check_case(rows, edges, receipt):
    key, case = rows[0]["key"], rows[0]["case"]
    phases = [r["phase"] for r in rows]
    holds = phases.count("holding")
    retained = receipt.get("retain_stepper", False)
    owner = "increase" if retained else "before"
    start = "retained" if retained else "sibling"
    expected = ["reset", "stepper", "down", start]
    if case != "early":
        require(holds > 0, "missing held observation")
        expected += ["holding"] * holds
    if case == "deactivate":
        expected += ["minimize", "inactive", "still-inactive", "restore", "active", "still-active"]
    expected += ["up", "released", "settled"]
    if case == "deactivate":
        expected += ["refocus", "fresh-down", "fresh-up", "fresh"]
    require(phases == expected, "invalid hold phases")
    by_name = {r["phase"]: r for r in rows}
    state = {name: row["state"] for name, row in by_name.items()}

    def segment(first, last):
        return edges[by_name[first]["before"]["edges"]:by_name[last]["after"]["edges"]]

    def key_edge(name, action):
        result = [e for e in segment(name, name) if "/" in e.kind]
        # Auto-repeat can reach winit between the driver's request and the
        # real key-up. Only repeats of that same held key may precede release.
        require(result and result[-1].kind == f"{key}/{action}", f"wrong {name} key")
        require(all(action == "up" and e.kind == key + "/repeat" for e in result[:-1]),
                "unrelated keyboard input at edge")
        require(result[-1].active, "key sent to inactive fixture")
        return result[-1]

    def quiet(first, last):
        require(by_name[last]["before"]["ms"] - by_name[first]["after"]["ms"] >= 500,
                f"short observation after {first}")
        require(state[last]["changes"] == [] and state[last]["value"] == state[first]["value"],
                f"repeat continued after {first}")

    down = key_edge("down", "down")
    require(down.value == 3 and state["stepper"]["focus"] == "increase", "wrong initial stepper")
    require(state[start]["focus"] == owner and state[start]["changes"] == [5],
            "missing initial step or wrong focus owner")
    end = "minimize" if case == "deactivate" else "up"
    held = segment("down", end)
    changes = [e for e in held if e.kind == "change"]
    require(changes and [e.value for e in changes] == list(range(5, 5 + 2 * len(changes), 2)),
            "incorrect callback sequence")
    require(all(e.active and e.generation == down.generation for e in changes), "change after cancellation")
    require(all(e.sibling == (not retained) for e in changes[1:]), "wrong repeat focus owner")
    require(all(e.kind in (key + "/repeat", "change", "occluded", "exposed")
                for e in segment(start, "holding" if holds else start)), "interrupted hold")
    value = changes[-1].value
    require(value < 15, "fixture saturated")
    if case == "early":
        require(value == 5 and key_edge("up", "up").us - down.us < 400_000, "missed early release")
    else:
        require(len(changes) >= 2 and state["holding"]["value"] >= 7, "no repeat before interruption")
        require(changes[1].us - changes[0].us >= 399_000, "repeat fired before the 400 ms timer")

    interval = segment("reset", phases[-1])
    require(all(e.kind.startswith(key + "/") for e in interval if "/" in e.kind), "unrelated activation key")
    keys = [e.kind.split("/")[1] for e in interval if "/" in e.kind and not e.kind.endswith("/repeat")]
    focus = [e.kind for e in interval if e.kind in ("active", "inactive")]
    require(focus == (["inactive", "active"] if case == "deactivate" else []), "unexpected focus sequence")
    reason = "release"
    if case != "deactivate":
        require(keys == ["down", "up"], "extra activation edges")
        require(key_edge("up", "up").value == value, "wrong value on release")
    else:
        hidden = segment("minimize", "minimize")
        restored = segment("restore", "restore")
        require(any(e.kind == "inactive" and not e.active and e.value == value for e in hidden),
                "missing real deactivation")
        require(any(e.kind == "active" and e.active and e.value == value for e in restored),
                "missing reactivation")
        cancel = next(e for e in held if e.kind == "inactive" or e.kind.endswith(("/up", "/synthetic-up")))
        require(cancel in hidden and cancel.kind in ("inactive", key + "/synthetic-up"),
                "contaminated deactivation")
        expected = ["down"] + (["synthetic-up"] if cancel.kind != "inactive" else [])
        # The driver has not yet requested key-up. A retained X11 case must
        # reproduce both the inventory and the ordinary non-repeating press.
        replay = [e.kind.split("/")[1] for e in segment("restore", "still-active")
                  if "/" in e.kind and not e.kind.endswith("/repeat")]
        require(replay in ([], ["synthetic-down"], ["synthetic-down", "down"]),
                "unexpected release or press on restore")
        expected += replay
        ups = [e for e in segment("up", "settled") if e.kind == key + "/up"]
        require(len(ups) <= 1, "duplicate key-up")
        if retained:
            require(not any(e.sibling for e in interval), "unexpected sibling focus")
            if receipt["protocol"] == "x11":
                require(replay == ["synthetic-down", "down"] and len(ups) == 1,
                        "missing X11 key replay or release")
                require(all(e.active and e.value == value and e.increase and e.replayed
                            for e in segment("restore", "still-active") if "/" in e.kind),
                        "replay outside focused Increase or missing replay binding")
                fresh = key_edge("fresh-down", "down")
                require(all(e.increase and e.replayed is False for e in (down, ups[0], fresh)),
                        "wrong target or stale replay binding on a real key edge")
        expected += ["up"] * len(ups) + ["down", "up"]
        require(keys == expected, "wrong held-key sequence")
        require(cancel.value == value, "unstable value at cancellation")
        reason = cancel.kind
        quiet("inactive", "still-inactive")
        quiet("active", "still-active")
        require(state["active"]["focus"] == state["still-active"]["focus"] == owner,
                "focus owner was not restored")
        require(all(state[p]["value"] == value for p in ("inactive", "active", "released", "refocus")),
                "repeat restarted across activation")
        require(state["refocus"]["focus"] == "increase", "stepper unavailable after restore")
        require(key_edge("fresh-down", "down").value == value and key_edge("fresh-up", "up").value == value + 2,
                "fresh press failed")
        require(state["fresh"]["changes"] == [value + 2] and state["fresh"]["value"] == value + 2,
                "fresh press did not commit exactly once")
        require(state["minimize"]["minimized"] and not state["restore"]["minimized"], "wrong projection state")
        if receipt["protocol"] == "x11":
            peer = receipt["peer"]
            require(peer and peer["xid"] != receipt["xid"] and state["minimize"]["x11"]["focus"] == peer["xid"],
                    "peer did not receive X focus")
            require(state["restore"]["x11"]["focus"] == receipt["xid"], "wrong restored X focus")
    require(state["released"]["value"] == value and state["settled"]["focus"] == owner, "wrong release state")
    quiet("released", "settled")
    callbacks = [e.value for e in interval if e.kind == "change"]
    drained = [v for r in rows if r["phase"] not in ("sibling", "stepper", "refocus", "reset")
               for v in r["state"].get("changes", [])]
    require(callbacks == drained == [e.value for e in changes] + ([value + 2] if case == "deactivate" else []),
            "unexpected callback or stale value")
    return {"key": key, "case": case, "stop": reason, "value": value, "callbacks": callbacks,
            "events": [e.kind for e in interval if e.kind not in ("change", key + "/repeat")]}


def check_wayland(wire, rows):
    def section(start, finish):
        return wire[start:finish].decode(errors="replace")

    before = {row["phase"]: row["before"]["wire"] for row in rows}
    after = {row["phase"]: row["after"]["wire"] for row in rows}
    code = 57 if rows[0]["key"] == "space" else 28
    for phase, value in [("down", 1), ("up", 0), ("fresh-down", 1), ("fresh-up", 0)]:
        if phase not in before or (phase == "up" and "minimize" in before):
            continue
        text = section(before[phase], after[phase])
        require(re.search(rf"wl_keyboard[#@]\d+\.key\(\d+,\s*\d+,\s*{code},\s*{value}\)", text),
                f"missing Wayland {phase} edge")
    if "minimize" in before:
        def objects(phase, operation):
            text = section(before[phase], after[phase])
            return set(re.findall(rf"(wl_keyboard[#@]\d+)\.{operation}\(\d+,\s*(wl_surface[#@]\d+)", text))
        require(objects("minimize", "leave") & objects("restore", "enter"),
                "missing Wayland leave and enter on the same keyboard and surface")


def check_driver(rows, actions, hwnd):
    """Tie the recorded observations to actual input-helper replies."""
    expected = []
    for row in rows:
        phase = row["phase"]
        if phase in ("minimize", "restore"):
            response = row["state"].copy()
            raised = response.pop("raised", None)
            response.pop("x11", None)
            expected.append((phase, {"hwnd": hwnd}, response))
            if raised is not None:
                expected.append(("focus", {"hwnd": raised}, raised))
        elif phase in ("down", "up", "fresh-down", "fresh-up"):
            expected.append((row["key"], {"source": hwnd, "down": phase.endswith("down")}, row["state"]))
    require([a["operation"] for a in actions[:2]] == ["focus", "describe"]
            and int(actions[0]["reply"]) == hwnd and json.loads(actions[1]["reply"])["hwnd"] == hwnd,
            "wrong initial projected fixture")
    actual = [(a["operation"], a["request"], json.loads(a["reply"])) for a in actions[2:]]
    require(actual == expected, "RAIL operations differ from observed key and window edges")


def verify_identity(directory, receipt, executable_sha, archive_sha):
    root = directory / "capture"
    for source, expected in (("executable", executable_sha), ("archive", archive_sha)):
        require(re.fullmatch("[a-f0-9]{64}", expected) and receipt[source]["sha256"] == expected,
                "unexpected " + source)
    pid = receipt["client_pid"]
    protocol = receipt["protocol"]
    socket = {"wayland": "/mnt/wslg/runtime-dir/wayland-0", "x11": "/mnt/wslg/.X11-unix/X0"}[protocol]
    require(receipt["socket"] == socket, "unexpected WSLg endpoint")
    trace = (directory / "socket.connect").read_text()
    require(re.search(rf"^{pid}\s+connect\(.*{re.escape(socket.split('/')[-1])}\".* = 0$", trace, re.M),
            "missing successful client connection")
    handle = (root / "protocol.txt").read_text().strip()
    require(handle == ("wayland" if protocol == "wayland" else "x11 " + receipt["xid"]), "wrong client handle")
    if protocol == "x11":
        require(receipt["xwayland"] and (root / "xwayland-window.txt").read_text().strip().endswith(f"= {pid}"),
                "wrong XWayland client")


def verify(directory, executable_sha, archive_sha, retain_stepper=False):
    root = directory / "capture"
    receipt = json.loads((root / "protocol-input.json").read_text())
    require(receipt["completed"] and receipt["exit_code"] == 0 and receipt["held_stepper"], "incomplete capture")
    require(not receipt["projected_only"], "lone projection is diagnostic only")
    require(receipt.get("retain_stepper", False) is retain_stepper, "wrong focus scenario")
    verify_identity(directory, receipt, executable_sha, archive_sha)
    protocol = receipt["protocol"]
    wire = (root / "native-wire.log").read_bytes()
    edges = read_edges(root)
    rows = json.loads((root / "rows.json").read_text())
    require(len(rows) == receipt["frames"], "missing observations")
    actions = [json.loads(line) for line in (root / "rail-actions.jsonl").read_text().splitlines()]
    check_driver(rows, actions, receipt["projected_hwnd"])
    previous = {"edges": 0, "wire": 0, "ms": 0, "line": 0}
    for row in rows:
        for mark in (row["before"], row["after"]):
            require(all(mark[k] >= previous[k] for k in previous), "out-of-order observation")
            require(mark["edges"] <= len(edges) and mark["wire"] <= len(wire), "capture is truncated")
            previous = mark
        if row["phase"] in ("down", "up", "fresh-down", "fresh-up", "minimize", "restore"):
            state = row["state"]
            hwnd = receipt["projected_hwnd"]
            require(state["hwnd"] == hwnd and hwnd > 0, "wrong projected target")
            if row["phase"] == "minimize":
                require(state["foreground"] != hwnd, "minimized projection still foreground")
            else:
                require(state.get("raised", state["foreground"]) == hwnd, "fixture lost foreground")
            if row["phase"] not in ("minimize", "restore"):
                require(state["down"] == row["phase"].endswith("down"), "wrong key edge")
    results = []
    for (key, case), group in groupby(rows, lambda row: (row["key"], row["case"])):
        samples = list(group)
        if protocol == "wayland":
            check_wayland(wire, samples)
        results.append(check_case(samples, edges, receipt))
    cases = ("deactivate",) if retain_stepper else ("early", "late", "deactivate")
    require([(r["key"], r["case"]) for r in results] ==
            [(k, c) for k in ("space", "enter") for c in cases],
            "missing or duplicated activation case")
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("executable_sha")
    parser.add_argument("archive_sha")
    parser.add_argument("--retain-stepper", action="store_true")
    args = parser.parse_args()
    print(json.dumps(verify(args.directory, args.executable_sha, args.archive_sha, args.retain_stepper), indent=2))
