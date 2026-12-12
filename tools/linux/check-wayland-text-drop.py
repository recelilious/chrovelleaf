#!/usr/bin/env python3
"""Drive and replay native GTK-to-Slint Wayland text and file drops."""

import argparse
from contextlib import ExitStack
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import runpy
import subprocess
import sys
import tempfile
import time


HERE = Path(__file__).resolve().parent
PLAIN = "text/plain"
UTF8 = "text/plain;charset=utf-8"
FILES = "text/uri-list"
PAYLOAD = "Wayland 文 🧪 e\u0301\r\nnext\nlast\r".encode()
NAMES = ("Sample 文.txt", "Second.txt")
TITLES = {"source": "Chrovelleaf UTF-8 Wayland Source", "typed": "Chrovelleaf Wayland Drop Target",
          "files": "Chrovelleaf Wayland File Drop"}
CLIENT = {"source": (280, 308), "typed": (340, 155), "files": (330, 190)}
POSITIONS = {"left": (60, 60), "inner": (84, 66), "right": (210, 70), "margin": (60, 12)}
ROWS = ("plain", "utf8", "empty", "mixed", "files", "decline", "move")


@dataclass(frozen=True)
class Case:
    name: str
    source: str
    route: tuple
    target: str = "enabled"
    mime: str | None = None
    zone: int = 0
    terminal: str = "cancelled"


FILE_CASES = (
    Case("plain-rejected", "plain", ("left",)),
    Case("utf8-rejected", "utf8", ("left",)),
    Case("empty-rejected", "empty", ("left",)),
    Case("uri-copy", "files", ("left", "inner"), mime=FILES, terminal="finished"),
)
TYPED_CASES = (
    Case("plain-cross", "plain", ("left", "inner", "right"), mime=PLAIN, zone=1, terminal="finished"),
    Case("utf8-copy", "utf8", ("left", "inner"), mime=UTF8, terminal="finished"),
    Case("empty-copy", "empty", ("left",), mime=PLAIN, terminal="finished"),
    Case("mixed-text", "mixed", ("left",), mime=UTF8, terminal="finished"),
    Case("mixed-files", "mixed", ("left", "right"), mime=FILES, zone=1, terminal="finished"),
    Case("leave-cancel", "plain", ("left", "inner", "source")),
    Case("outside-reject", "utf8", ("left", "margin")),
    Case("move-reject", "move", ("left",)),
    Case("host-reject", "decline", ("left",), mime=UTF8, terminal="declined"),
    Case("disabled-reject", "plain", ("left", "right"), target="disabled"),
)


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def lines(path):
    return path.read_text(encoding="utf-8", errors="replace").splitlines() if path.exists() else []


def wait(label, attempt, seconds=8):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if value := attempt():
            return value
        time.sleep(.04)
    raise RuntimeError(f"Timed out waiting for {label}")


def launch(stack, command, log, env):
    from smoke import stop_client
    out = stack.enter_context(log.open("wb"))
    client = subprocess.Popen(command, env=env, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
    stack.callback(stop_client, client)
    return client


def ready(process, log, marker):
    if process.poll() is not None:
        raise RuntimeError(f"Fixture exited {process.returncode}, see {log}")
    return any(line.startswith(marker) for line in lines(log))


class NestedInput:
    def __init__(self, stack, runtime, proof):
        from Xlib import X, display
        from isolated import server_command, wait_for_server
        env = dict(os.environ, XDG_RUNTIME_DIR=str(runtime), LC_ALL="C.UTF-8")
        for key in ("DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "XAUTHORITY", "AT_SPI_BUS_ADDRESS",
                    "DBUS_SESSION_BUS_ADDRESS", "WAYLAND_DEBUG"):
            env.pop(key, None)
        socket, command = server_command("x11", env, runtime)
        log = proof / "xvfb.log"
        server = launch(stack, command, log, env)
        xorg = wait_for_server("x11", server, socket, log, env)
        compositor_log = proof / "weston.log"
        weston = launch(stack, ["weston", "--no-config", "--backend=x11", "--renderer=pixman",
                                "--socket=wayland-typed", "--width=1580", "--height=980", "--idle-time=0"],
                        compositor_log, env)
        endpoint = runtime / "wayland-typed"
        wait("private Weston", lambda: weston.poll() is None and endpoint.is_socket())
        os.environ.update(DISPLAY=env["DISPLAY"], XAUTHORITY=env["XAUTHORITY"])
        self.x11 = display.Display()
        stack.callback(self.x11.close)
        self.x = X
        self.env = env
        self.clients = dict(env, WAYLAND_DISPLAY="wayland-typed")
        self.clients.pop("DISPLAY", None)
        self.points = {}
        self.server = {"kind": "weston", "socket": str(endpoint), "xorg": xorg,
                       "compositor_pid": weston.pid,
                       "version": subprocess.check_output(["weston", "--version"], text=True).strip(),
                       "input": "private XTEST pointer through Weston X11 backend"}

    def inventory(self):
        return ()

    def register(self, role, _before):
        color = b"\x19\xb5\xff" if role == "source" else b"\x6f\x81\x27"

        def origin():
            screen = self.x11.screen()
            w, h = screen.width_in_pixels, screen.height_in_pixels
            data = screen.root.get_image(0, 0, w, h, self.x.ZPixmap, 0xffffffff).data
            pixels = [(x, y) for y in range(0, h, 4) for x in range(0, w, 4)
                      if data[4 * (y * w + x):4 * (y * w + x) + 3] == color]
            return (min(x for x, _ in pixels), min(y for _, y in pixels)) if len(pixels) > 50 else None

        self.points[role] = wait(f"painted {role} color marker", origin)
        return {"origin": self.points[role]}

    def focus_source(self):
        pass

    def source_origin(self, row):
        return 44, row * 44 + 20

    def move(self, role, x, y):
        left, top = self.points[role]
        subprocess.run(["xdotool", "mousemove", str(left + x), str(top + y)], env=self.env, check=True, timeout=3)

    def press(self, pressed):
        subprocess.run(["xdotool", "mousedown" if pressed else "mouseup", "1"], env=self.env, check=True, timeout=3)


class ProjectedInput:
    def __init__(self, stack, proof):
        from smoke import session
        rail = runpy.run_path(str(HERE / "check-numberfield-wslg-input.py"))["Rail"]
        self.rail = rail(stack, proof)
        self.clients, _endpoint, socket = session("wayland")
        self.windows = {}
        self.projections = stack.enter_context((proof / "rail-candidates.jsonl").open("w", encoding="utf-8"))
        self.server = {"kind": "wslg", "socket": str(socket), "input": "guarded Win32 RAIL mouse input",
                       "version": "\n".join(lines(Path("/mnt/wslg/versions.txt")))}

    def inventory(self):
        return set(self.rail.windows())

    def register(self, role, before):
        previous = None
        # WSLg can decorate a forwarded caption with its graphics mode and distro label.
        title_pattern = re.compile(r"(?:\[WARN:COPY MODE\] )?" + re.escape(TITLES[role]) + r"(?: \([^()\r\n]+\))?")

        def unique():
            nonlocal previous
            windows = self.rail.windows()
            observed = {handle: title for handle, title in windows.items() if "Chrovelleaf" in title}
            if observed != previous:
                print(json.dumps({"role": role, "visible_rail_windows": len(windows),
                                  "fixture_titles": observed}), file=self.projections, flush=True)
                previous = observed
            matches = [handle for handle, title in windows.items()
                       if handle not in before and title_pattern.fullmatch(title)]
            return matches[0] if len(matches) == 1 else None

        hwnd = wait(f"new RAIL window {TITLES[role]}", unique, seconds=20)
        self.windows[role] = hwnd
        raised = json.loads(self.rail.send("raise", hwnd=hwnd))
        return {"hwnd": hwnd, "bounds": raised["unchangedBounds"]}

    def focus_source(self):
        self.rail.send("focus", hwnd=self.windows["source"])

    def source_origin(self, row):
        hwnd = self.windows["source"]
        width, height = CLIENT["source"]
        attempted = []
        for x, row_y in ((44, 20), (44, 34), (96, 34), (146, 34), (196, 34)):
            y = row * 44 + row_y
            hits = [json.loads(self.rail.send("inspect", hwnd=hwnd, x=point, y=y, width=width, height=height))
                    for point in (x, x + 28)]
            if all(hit["hit"] == hwnd for hit in hits):
                return x, y
            attempted.extend(hits)
        raise RuntimeError(f"No unobscured pair of positions on the projected source row: {attempted}")

    def move(self, role, x, y):
        width, height = CLIENT[role]
        point = dict(hwnd=self.windows[role], x=x, y=y, width=width, height=height)
        try:
            self.rail.send("move", **point)
        except RuntimeError as error:
            hit = self.rail.send("inspect", **point)
            raise RuntimeError(f"{error} | inspected projected client point: {hit}") from error

    def press(self, pressed):
        self.rail.send("button", down=pressed, source=self.windows["source"])


def alive_identity(process):
    from smoke import executable_identity
    return {"pid": process.pid, **executable_identity(process.pid)}


def frame_evidence(path):
    from smoke import wayland_toplevel_frame
    return wayland_toplevel_frame("\n".join(lines(path)), require_callback=False)


def matrix(stage):
    return TYPED_CASES if stage == "candidate" else FILE_CASES


def check_uri_payload(payload):
    from urllib.parse import unquote, urlsplit
    uris = payload.decode().splitlines()
    assert len(uris) == 5 and uris[0] == "# private fixture"
    assert uris[1] == uris[3] and uris[4] == "file://foreign/ignored"
    local = [urlsplit(uri) for uri in uris[1:3]]
    assert all(uri.scheme == "file" and not (uri.netloc or uri.query or uri.fragment) for uri in local)
    paths = [PurePosixPath(unquote(uri.path)) for uri in local]
    parent = paths[0].parent
    assert parent.parent == PurePosixPath("/tmp") and parent.name.startswith("cl-input-text-")
    assert paths[1].parent == parent and [path.name for path in paths] == list(NAMES)


def assert_case(case, stage, source, target):
    assert source.count(f"gtk-begin:{case.source}") == 1, (case.name, source)
    wire = r"wl_data_source[@#]\d+\."
    terminal = [match[1] for line in source if (match := re.search(wire + r"(dnd_finished|cancelled)\(", line))]
    actions = [int(match[1]) for line in source if (match := re.search(wire + r"action\((\d+)\)", line))]
    assert sum(bool(re.search(r"wl_data_device[@#]\d+\.start_drag\(", line)) for line in source) == 1, case.name
    performed = sum(bool(re.search(wire + r"dnd_drop_performed\(", line)) for line in source)
    source_data = [line for line in source if line.startswith("gtk-data:")]
    receives = [line for line in target if re.search(r"wl_data_offer[@#]\d+\.receive\(", line)]
    finishes = [line for line in target if re.search(r"wl_data_offer[@#]\d+\.finish\(", line)]
    events = [line for line in target if line.startswith(("wayland-typed-", "wayland-enter:", "wayland-motion:",
                                                          "wayland-exit", "wayland-commit-position:", "wayland-drop:"))]
    if case.mime:
        assert len(source_data) == len(receives) == 1 and f'"{case.mime}"' in receives[0], (case.name, receives)
        offer = re.search(r"(wl_data_offer[@#]\d+)\.receive\(", receives[0])[1]
        destructions = [line for line in target if f"{offer}.destroy()" in line]
        assert len(destructions) == 1, (case.name, destructions)
        destroy = destructions[0]
        receive_index, destroy_index = target.index(receives[0]), target.index(destroy)
        assert any(re.search(r"wl_data_device[@#]\d+\.drop\(", line) for line in target[:receive_index])
        assert destroy_index > receive_index
        prefix = f"gtk-data:{case.source}:{case.mime}:"
        assert source_data[0].startswith(prefix), source_data
        payload = bytes.fromhex(source_data[0].removeprefix(prefix))
        if case.mime == FILES:
            check_uri_payload(payload)
            content = f"Files:{'|'.join(NAMES)}"
        else:
            assert payload == {"empty": b"", "decline": b"decline this sample"}.get(case.source, PAYLOAD), case.name
            content = "Text:" + payload.hex()
        assert performed == 1 and 1 in actions, (case.name, performed, actions)
        if case.terminal == "finished":
            assert terminal == ["dnd_finished"] and len(finishes) == 1, (case.name, terminal, finishes)
            assert f"{offer}.finish()" in finishes[0] and receive_index < target.index(finishes[0]) < destroy_index
            if stage == "candidate":
                commit = f"wayland-typed-drop:{case.zone}:Copy:{content}"
                assert commit in target and receive_index < target.index(commit) < target.index(finishes[0]), case.name
        else:
            assert not finishes and terminal in ([], ["cancelled"]), (case.name, terminal, finishes)
            assert receive_index < target.index(f"wayland-typed-reject:{case.zone}") < destroy_index
    else:
        assert not source_data and not receives and not finishes and performed == 0, case.name
        assert terminal == ["cancelled"], (case.name, terminal)

    if stage != "candidate":
        if case.mime:
            assert len(events) == 5 and events[0].startswith("wayland-enter:") and events[1].startswith("wayland-motion:"), events
            assert events[2].removeprefix("wayland-commit-position:") == events[1].removeprefix("wayland-motion:"), events
            assert events[3:] == [f"wayland-drop:Copy:{'|'.join(NAMES)}", "wayland-exit"], events
        else:
            assert not events, events
    else:
        normalized = []
        last_point = None
        for event in events:
            if match := re.fullmatch(r"wayland-typed-(enter|motion|release):(\d+):([^:]+):(\d+\.\d+),(\d+\.\d+)", event):
                kind, zone, mime, x, y = match.groups()
                x, y = float(x), float(y)
                assert 25 <= y < 115 and (20 <= x < 165 if zone == "0" else 165 <= x < 310), event
                if kind == "release":
                    assert last_point == (zone, mime, x, y), events
                last_point = (zone, mime, x, y)
                normalized.append(f"{kind}:{zone}:{mime}")
            else:
                normalized.append(event.removeprefix("wayland-typed-"))
        first_mime = PLAIN if case.source in ("plain", "empty") else UTF8
        expected = [] if case.source == "move" else [f"enter:0:{first_mime}"]
        if "inner" in case.route:
            expected.append(f"motion:0:{first_mime}")
        if case.zone == 1:
            expected.extend(("exit:0", f"enter:1:{case.mime}"))
        if case.mime:
            expected.append(f"release:{case.zone}:{case.mime}")
            expected.append(f"drop:{case.zone}:Copy:{content}" if case.terminal == "finished" else f"reject:{case.zone}")
        if expected:
            expected.append(f"exit:{case.zone}")
        assert normalized == expected, (case.name, normalized, expected)
    return {"source_terminal": terminal, "source_actions": actions, "receive_count": len(receives),
            "finish_count": len(finishes), "events": events}


def drive_case(driver, case, stage, role, source_log, target_log):
    row = ROWS.index(case.source)
    source_before, target_before = len(lines(source_log)), len(lines(target_log))
    target_events = lambda: lines(target_log)[target_before:]
    source_events = lambda: lines(source_log)[source_before:]
    driver.focus_source()
    x, y = driver.source_origin(row)
    driver.move("source", x, y)
    time.sleep(.16)
    driver.press(True)
    try:
        time.sleep(.12)
        driver.move("source", x + 28, y)
        wait(f"{case.name} GTK drag began", lambda: f"gtk-begin:{case.source}" in source_events())
        hover = (stage == "candidate" and case.source != "move") or case.mime == FILES
        typed = stage == "candidate"
        for step in case.route:
            if step == "source":
                driver.move("source", x, y)
            else:
                driver.move(role, *POSITIONS[step])
            if hover:
                marker = {
                    "left": "wayland-typed-enter:0:" if typed else "wayland-enter:",
                    "inner": "wayland-typed-motion:0:" if typed else "wayland-motion:",
                    "right": "wayland-typed-exit:0" if case.target == "disabled" else "wayland-typed-enter:1:",
                    "margin": "wayland-typed-exit:0",
                    "source": "wayland-typed-exit:0",
                }[step]
                wait(f"{case.name} {step} callback", lambda: any(line.startswith(marker) for line in target_events()))
            else:
                time.sleep(.25)
    finally:
        driver.press(False)
    if case.terminal == "declined":
        wait("the host rejected the decoded text", lambda: "wayland-typed-reject:0" in target_events())
        time.sleep(.45)
    else:
        wait(f"{case.name} GTK drag ended", lambda: f"gtk-end:{case.source}" in source_events())
    # The source terminal event can precede the recipient's final queued callback and flush.
    time.sleep(.15)
    source_after, target_after = source_events(), target_events()
    checked = assert_case(case, stage, source_after, target_after)
    return {"name": case.name, "target": case.target, "source_lines": [source_before, source_before + len(source_after)],
            "target_lines": [target_before, target_before + len(target_after)], **checked}


def run(args, runtime):
    target_role = "typed" if args.stage == "candidate" else "files"
    names = "wayland-typed-ready:" if target_role == "typed" else "wayland-recipient-ready"
    for name in NAMES:
        (runtime / name).write_text("private Wayland fixture\n", encoding="utf-8")
    receipt_path = args.proof / "run.json"
    receipt = {"stage": args.stage, "endpoint": args.endpoint, "binary_sha256": digest(args.executable),
               "source_script_sha256": digest(HERE / "transfer-wayland-text-source.py"),
               "completed": False, "targets": {}, "cases": []}

    def save():
        receipt_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")

    save()
    try:
        with ExitStack() as stack:
            driver = NestedInput(stack, runtime, args.proof) if args.endpoint == "weston" else ProjectedInput(stack, args.proof)
            env = dict(driver.clients, GDK_BACKEND="wayland", SLINT_BACKEND="winit-software", GTK_A11Y="none",
                       NO_AT_BRIDGE="1", WAYLAND_DEBUG="client", SLINT_SCALE_FACTOR="1", LC_ALL="C.UTF-8")
            receipt["server"] = driver.server
            save()
            source_log = args.proof / "source.log"
            targets = ("enabled", "disabled") if args.stage == "candidate" else ("enabled",)
            for mode in targets:
                with ExitStack() as target_stack:
                    before = driver.inventory()
                    target_log = args.proof / f"target-{mode}.log"
                    command = [str(args.executable), "--wayland-drop-target" if target_role == "typed" else "--wayland-file-drop"]
                    if target_role == "typed":
                        command.append("--reject-sample")
                    if mode == "disabled":
                        command.append("--disable-right")
                    target = launch(target_stack, command, target_log, env)
                    wait("Slint Wayland recipient ready", lambda: ready(target, target_log, names), seconds=15)
                    target_identity = receipt["targets"][mode] = alive_identity(target)
                    assert target_identity["sha256"] == receipt["binary_sha256"]
                    windows = [(target_role, before, target_identity, target_log)]
                    if mode == "enabled":
                        before = driver.inventory()
                        source = launch(stack, [sys.executable, "-uB", str(HERE / "transfer-wayland-text-source.py"), str(runtime)],
                                        source_log, env)
                        wait("native GTK Wayland source ready", lambda: ready(source, source_log, f"gtk-source-ready:{source.pid}:"))
                        source_identity = receipt["source"] = alive_identity(source)
                        windows.append(("source", before, source_identity, source_log))
                    projection_errors = []
                    for role, existing, identity, log in windows:
                        try:
                            identity.update(driver.register(role, existing))
                        except RuntimeError as error:
                            projection_errors.append(str(error))
                        finally:
                            identity["frame"] = frame_evidence(log)
                            save()
                    if projection_errors:
                        raise RuntimeError(" | ".join(projection_errors))
                    assert source.pid != target.pid
                    for case in matrix(args.stage):
                        if case.target == mode:
                            receipt["cases"].append(drive_case(driver, case, args.stage, target_role, source_log, target_log))
                            save()
                            print(f"{args.endpoint} {args.stage}: {case.name} passed", flush=True)
        receipt["completed"] = True
        save()
    except BaseException as error:
        receipt["error"] = str(error)
        save()
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("endpoint", choices=("weston", "wslg"))
    parser.add_argument("stage", choices=("baseline", "candidate", "legacy"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("proof", type=Path)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.proof = args.proof.resolve()
    args.executable = args.executable.resolve(strict=True)
    scope = os.readlink("/proc/self/ns/mnt")
    if args.endpoint == "weston" and args.parent_mount is None:
        if args.proof.is_relative_to("/tmp") or args.executable.is_relative_to("/tmp"):
            parser.error("keep the binary and proof outside the private /tmp mount")
        os.execvp("bwrap", ["bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
                            "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
                            "--perms", "1777", "--dir", "/tmp/.X11-unix", "--", sys.executable, "-B", __file__,
                            "--parent-mount", scope, *sys.argv[1:]])
    if args.endpoint == "weston" and (scope == args.parent_mount or not Path("/tmp").is_mount()):
        raise RuntimeError("Weston input requires a private /tmp and X11 display")
    args.proof.mkdir(parents=True, mode=0o700, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="cl-input-text-", dir="/tmp") as runtime:
        run(args, Path(runtime))


if __name__ == "__main__":
    main()
