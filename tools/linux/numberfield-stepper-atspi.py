#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Sample a live NumberField using the external AT-SPI client."""

import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import tempfile
import time

import atspi
import smoke


SIBLING = "After provider amount"
MODAL_BUTTON = "Close provider modal"


def projected_focus():
    # Reuse the RAIL foreground helper that scopes Windows focus to a newly launched fixture.
    path = Path(__file__).resolve().parents[1] / "modal-provider-isolation" / "check-atspi.py"
    spec = importlib.util.spec_from_file_location("provider_rail", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.projected_focus()


def request_path(directory, sequence, command):
    path = directory / f"{sequence}.request"
    path.write_text(command, encoding="utf-8")
    path.rename(path.with_suffix(".command"))
    return path.with_suffix(".state")


def attempt(action):
    try:
        return action()
    except atspi.GLib.Error as error:
        return {"error": error.message, "domain": error.domain, "code": error.code}


def describe(node):
    state = atspi.describe(node)
    state["actions"] = attempt(lambda: [node.get_action_name(index) for index in range(node.get_n_actions())])
    return state


def collect(args, report, process, initial, activate_window, display):
    process_id = process.pid
    report.update(pid=process_id, executable=smoke.executable_identity(process_id))
    deadline = time.monotonic() + 10
    while not activate_window("Chrovelleaf number stepper provider"):
        if time.monotonic() > deadline or process.poll() is not None:
            raise RuntimeError("The projected NumberField fixture could not be focused")
        time.sleep(0.06)
    application = next(node for node in initial if node.get_role() == atspi.Atspi.Role.APPLICATION)

    def node(name, optional=False):
        matches = [node for node in atspi.descendants(application) if node.get_name() == name]
        if optional and not matches:
            return None
        if len(matches) != 1:
            raise RuntimeError(f"Expected exactly one AT-SPI node for {name!r}, found {len(matches)}")
        return matches[0]

    sequence = 0

    def request(command):
        nonlocal sequence
        sequence += 1
        answer = request_path(args.output, sequence, command)
        deadline = time.monotonic() + 5
        while not answer.exists():
            if time.monotonic() > deadline or process.poll() is not None:
                raise RuntimeError(f"No fixture response for {command}")
            time.sleep(0.02)
        owner, value, changes, disabled, editor = answer.read_text(encoding="utf-8").rstrip().split("\t")
        return {"owner": owner, "value": int(value), "changes": int(changes),
                "disabled": disabled == "true", "editorFocused": editor == "true"}

    def observe(phase, action=None):
        internal = request("sample")
        samples = []
        for delay in [0.10, 0.15]:
            time.sleep(delay)
            selected = node(stepper_name)
            other = node(SIBLING)
            samples.append({"stepper": describe(selected), "sibling": describe(other),
                            "focusedElements": focused_owners()})
        report["rows"].append({"slot": slot, "path": path, "phase": phase, "internal": internal,
                               "providerSamples": samples, "attempt": action})

    def focused_owners():
        return [item.get_name() for item in atspi.descendants(application)
                if item.get_state_set().contains(atspi.Atspi.StateType.FOCUSED)]

    def observe_modal(name):
        internal = request("sample")
        target = node(name, optional=True)
        return {"internal": internal, "focusedOwners": focused_owners(),
                "closeExposed": node(MODAL_BUTTON, optional=True) is not None,
                "backgroundEnabled": target.get_state_set().contains(atspi.Atspi.StateType.ENABLED)
                if target is not None else None}

    if args.protocol == "x11":
        window = smoke.mapped_x11_window(display, process.pid)
        if not window:
            raise RuntimeError("No viewable XWayland window belongs to the fixture PID")
        report["window"] = window

    for slot, stepper_name in [("increment", "Increase Provider amount"), ("decrement", "Decrease Provider amount")]:
        for path in ["retain", "depart"]:
            request("reset")
            observe("enabled", attempt(node(SIBLING).grab_focus))
            held = node(stepper_name)
            observe("focus-request", attempt(held.grab_focus))
            observe("focused-by-action", attempt(lambda: held.do_action(0)))
            request("reset")
            observe("focused")
            request("disable")
            observe("disabled")
            fresh = node(stepper_name)
            observe("disabled-action", {
                "held": attempt(lambda: held.do_action(0)),
                "fresh": attempt(lambda: fresh.do_action(0) if fresh.get_n_actions() > 0 else "unavailable"),
            })
            if path == "depart":
                observe("departed", attempt(node(SIBLING).grab_focus))
            request("enable")
            observe("reenabled")
            if path == "retain":
                current = node(stepper_name)
                observe("activated", attempt(lambda: current.do_action(0)))

    request("reset")
    node(SIBLING).grab_focus()
    stepper_name = "Increase Provider amount"
    held = node(stepper_name)
    request("open-modal")
    close = node(MODAL_BUTTON)
    report["modal"] = modal = {"opened": observe_modal(stepper_name)}
    modal["focusAttempt"] = attempt(held.grab_focus)
    modal["afterFocus"] = observe_modal(stepper_name)
    modal["actionAttempt"] = attempt(lambda: held.do_action(0))
    modal["afterAction"] = observe_modal(stepper_name)
    modal["closeAttempt"] = attempt(lambda: close.do_action(0))
    deadline = time.monotonic() + 5
    while node(MODAL_BUTTON, optional=True) is not None or focused_owners() != [SIBLING]:
        if time.monotonic() > deadline or process.poll() is not None:
            raise RuntimeError("Modal did not close and restore the sibling's focus")
        time.sleep(0.03)
    modal["closed"] = observe_modal(stepper_name)
    request("quit")
    report["exit"] = process.wait(timeout=5)
    if report["exit"] != 0:
        raise RuntimeError(f"Fixture exited with status {report['exit']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("profile", choices=["stock", "extended"])
    parser.add_argument("fixture", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    if args.protocol == "wayland":
        os.environ["WAYLAND_DISPLAY"] = "/mnt/wslg/runtime-dir/wayland-0"
        os.environ.setdefault("XDG_RUNTIME_DIR", str(args.output))
        os.environ["WAYLAND_DEBUG"] = "client"
    os.environ["SLINT_SCALE_FACTOR"] = "1"
    os.environ["SLINT_DEBUG_PERFORMANCE"] = "refresh_lazy,console"
    display, endpoint, projected = smoke.session(args.protocol)
    if args.protocol == "x11" and not smoke.xwayland_extension(smoke.query(display, "xdpyinfo", "-queryExtensions")):
        raise RuntimeError("The X server did not advertise XWAYLAND")
    activate_window = projected_focus()
    report = {"provider": "AT-SPI", "profile": args.profile, "protocol": args.protocol,
              "projectedSocket": str(projected), "rows": []}
    wire = args.output / "client.log"
    trace = args.output / "connect.log"
    args.activate = None
    args.client = ["strace", "-D", "-ff", "-qq", "-s", "256", "-e", "trace=connect",
                   "-o", str(trace), "--", "/bin/sh", "-c", 'log=$1; shift; exec "$@" >"$log" 2>&1',
                   "stepper-probe", str(wire), str(args.fixture.resolve(strict=True)),
                   "--stepper-provider", str(args.output), "--frameless"]
    if args.profile == "stock":
        args.client.append("--guard-modal-background")
    try:
        with tempfile.TemporaryDirectory(prefix="numberfield-stepper-atspi-") as temp:
            runtime = Path(temp)
            args.expected = runtime / "expected.json"
            args.expected.write_text(json.dumps([{"name": name, "count": 1} for name in
                ["Increase Provider amount", "Decrease Provider amount", SIBLING]]), encoding="utf-8")
            atspi.verify(args, runtime, inspect=lambda process, nodes, _: collect(
                args, report, process, nodes, activate_window, display))
        logfile = wire.read_text(errors="replace")
        diagnostics = smoke.slint_diagnostics(logfile) if args.protocol == "wayland" else logfile
        renderer = smoke.SOFTWARE.search(diagnostics)
        frame = smoke.RENDERED_FRAME.search(diagnostics)
        trace_file = trace.with_suffix(trace.suffix + f".{report['pid']}")
        socket_path = "|".join(re.escape(str(candidate)) for candidate in {endpoint, projected})
        connection = re.search(r'connect\(.*sa_family=AF_UNIX, sun_path="(' + socket_path +
            r')".*\)\s+= 0$', trace_file.read_text(errors="replace"), re.MULTILINE)
        if args.protocol == "wayland":
            report["window"] = smoke.wayland_toplevel_frame(logfile, require_callback=True)
        if not all((renderer, frame, connection, report.get("window"))):
            raise RuntimeError("Missing projected socket, drawable window or software frame evidence")
        report.update(renderer=renderer[0], frame=frame[0], connectedSocket=connection[1],
                      clientLog=wire.name, connectionLog=trace_file.name)
    finally:
        (args.output / "provider.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
