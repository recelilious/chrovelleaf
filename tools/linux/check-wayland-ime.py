#!/usr/bin/env python3
"""Exercise native IME through a private Sway compositor and a controlled protocol peer."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

from smoke import stop_client, wayland_toplevel_frame


@contextmanager
def launch(command, env, logs, name):
    with (logs / f"{name}.log").open("wb") as stdout, (logs / f"{name}.wire").open("wb") as stderr:
        process = subprocess.Popen(
            command, env=env, stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
            start_new_session=True,
        )
        try:
            yield process
        finally:
            if process.poll() is None:
                stop_client(process)


def until(description, observe, *processes):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        for process in processes:
            if process.poll() is not None:
                raise RuntimeError(f"{Path(process.args[0]).name} exited {process.returncode} before {description}")
        if result := observe():
            return result
        time.sleep(0.025)
    raise RuntimeError(f"timed out waiting for {description}")


def records(path):
    return [json.loads(line) for line in path.read_text().splitlines(keepends=True)
            if line.endswith("\n") and line.startswith("{")]


def command_peer(runtime, command):
    staging = runtime / "next"
    staging.write_text(command + "\n")
    staging.replace(runtime / "command")


def keymap(runtime):
    source = runtime / "keymap.xkb"
    source.write_text("""
xkb_keymap {
    xkb_keycodes { include "evdev+aliases(qwerty)" };
    xkb_types { include "complete" };
    xkb_compatibility { include "complete" };
    xkb_symbols { include "pc+us+inet(evdev)" };
    xkb_geometry { include "pc(pc105)" };
};
""")
    subprocess.run(["xkbcomp", "-w", "0", "-xkb", source, runtime / "keymap"], check=True)
    with (runtime / "keymap").open("ab") as compiled:
        compiled.write(b"\0")


def check_state(state, value, edits):
    expected = {"value": value, "edits": edits, "actions": 0, "focused": True}
    if any(state[key] != wanted for key, wanted in expected.items()):
        raise RuntimeError(f"expected {expected}, observed {state}")


def check_field(field, args, env, runtime, peer, sway):
    peer_log = args.logs / "peer.log"
    client_log = args.logs / f"{field}.log"
    wire = args.logs / f"{field}.wire"
    stop = runtime / f"{field}-stop"
    peer_offset = len(peer_log.read_text())

    def peer_lines():
        return peer_log.read_text()[peer_offset:]

    with launch([args.client, field, stop], env, args.logs, field) as client:
        processes = (client, peer, sway)
        until("input-method-v2 activation", lambda: re.search(r"^active true serial ", peer_lines(), re.M),
              *processes)
        until("winit window focus", lambda: any(row.get("windowFocused") for row in records(client_log)),
              *processes)
        initial = until("focused native editor", lambda: next(
            (row for row in records(client_log) if row.get("focused")), None), *processes)
        check_state(initial, "", 0)
        frame = until("Sway's frame callback for the Wayland toplevel", lambda:
                      wayland_toplevel_frame(wire.read_text(errors="replace"), require_callback=True),
                      *processes)
        cursor_pattern = r"text_input_v3[@#]\d+\.set_cursor_rectangle\((-?\d+), (-?\d+), (\d+), (\d+)\)"
        popup_pattern = r"^popup rectangle (-?\d+) (-?\d+) (\d+) (\d+)$"
        first_cursor = until("a positive-height text-input-v3 cursor rectangle", lambda: next(
            (rect for rect in re.findall(cursor_pattern, wire.read_text(errors="replace"))
             if int(rect[3]) > 0), None), *processes)
        popup = until("the input-method-v2 popup rectangle", lambda: next(
            (rect for rect in re.findall(popup_pattern, peer_lines(), re.M)
             if int(rect[3]) > 0), None), *processes)

        for step, event, value, edits in (
            ("preedit", 'Preedit("ni",', "", 0),
            ("cancel", 'Preedit("",', "", 0),
            ("preedit-commit", 'Preedit("hao",', "", 0),
            ("commit", 'Commit("你好")', "你好", 1),
        ):
            before = len(records(client_log))
            command_peer(runtime, step)
            received = until(f"winit {step} on {field}", lambda: next(
                (row for row in records(client_log)[before:] if row.get("ime", "").startswith(event)),
                None), *processes)
            processed = until(f"the client state after {step}", lambda: next(
                (row for row in records(client_log)[before:]
                 if row.get("processed", -1) >= received["sequence"]), None), *processes)
            check_state(processed, value, edits)
            print(f"{field}: {step}: {received['ime']}; value={value!r}, edits={edits}, actions=0, focused",
                  flush=True)

        final_cursor = until("cursor rectangle after the committed text", lambda: next(
            (rect for rect in reversed(re.findall(cursor_pattern,
                wire.read_text(errors="replace").partition('.commit_string("你好")')[2]))
             if int(rect[3]) > 0 and int(rect[0]) > int(first_cursor[0])), None), *processes)
        if not re.search(r'\.bind\([^\n]*"zwp_text_input_manager_v3"', wire.read_text(errors="replace")):
            raise RuntimeError("the fixture did not bind the compositor's text-input-v3 global")
        stop.with_suffix(".blur").touch()
        until("input-method-v2 deactivation on editor blur",
              lambda: re.search(r"^active false serial ", peer_lines(), re.M), *processes)
        disabled = until("winit IME disabled", lambda: next(
            (row for row in records(client_log) if row.get("ime") == "Disabled"), None), *processes)
        # The selection-only ComboBox restores its selected label on blur.
        blurred_value = "" if field == "combo" else "你好"
        final_state = until("editor focus loss and final value", lambda: next(
            (row for row in reversed(records(client_log))
             if row.get("processed", -1) >= disabled["sequence"]
             and row.get("focused") is False and row.get("value") == blurred_value),
            None), *processes)
        if final_state["edits"] != 1 or final_state["actions"]:
            raise RuntimeError(f"unexpected editor events on blur: {final_state}")
        print(f"{field}: editor blur disabled IME; value={blurred_value!r}, edits=1, actions=0",
              flush=True)
        stop.touch()
        if client.wait(timeout=5):
            raise RuntimeError(f"{field} did not exit cleanly")
        print(f"{field}: {frame}; cursor rectangle {first_cursor} -> {final_cursor}; IM popup rectangle {popup}; exit 0",
              flush=True)


def run(args):
    env = os.environ.copy()
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "SWAYSOCK", "I3SOCK",
                "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS"):
        env.pop(key, None)
    with tempfile.TemporaryDirectory(prefix="cl-ime-", dir="/tmp") as directory:
        runtime = Path(directory)
        env.update(XDG_RUNTIME_DIR=directory, LC_ALL="C.UTF-8", SLINT_SCALE_FACTOR="1",
                   WLR_BACKENDS="headless", WLR_RENDERER="pixman",
                   WLR_HEADLESS_OUTPUTS="1", WLR_LIBINPUT_NO_DEVICES="1")
        config = runtime / "sway.conf"
        config.write_text('xwayland disable\n'
                          'default_border none\n'
                          'for_window [title="Chrovelleaf Wayland IME"] floating enable\n')
        keymap(runtime)
        sway_env = {**env, "LD_LIBRARY_PATH": str(args.sway.parent.parent / "lib64")}
        with launch([args.sway, "-d", "-c", config], sway_env, args.logs, "sway") as sway:
            socket = until("the private Wayland socket", lambda: next(
                (entry for entry in runtime.glob("wayland-*") if entry.is_socket()), None), sway)
            env.update(WAYLAND_DISPLAY=str(socket), WAYLAND_DEBUG="client")
            with launch([args.peer, runtime], env, args.logs, "peer") as peer:
                until("the controlled input method and private virtual keyboard",
                      lambda: "peer ready" in (args.logs / "peer.log").read_text(), peer, sway)
                print("Controlled input-method-v2 peer on private Sway with headless/Pixman", flush=True)
                for field in ("combo", "search"):
                    check_field(field, args, env, runtime, peer, sway)
                command_peer(runtime, "stop")
                if peer.wait(timeout=5):
                    raise RuntimeError("controlled input method did not exit cleanly")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sway", type=Path, required=True)
    parser.add_argument("--client", type=Path, required=True)
    parser.add_argument("--peer", type=Path, required=True)
    parser.add_argument("--logs", type=Path, required=True)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    args = parser.parse_args()
    try:
        if args.parent_mount is None:
            if os.geteuid() == 0:
                raise RuntimeError("run the fixture as an ordinary Fedora user")
            paths = {name: getattr(args, name).resolve() for name in ("sway", "client", "peer", "logs")}
            if any(path.is_relative_to("/tmp") for path in paths.values()):
                raise RuntimeError("keep executable and artifact paths outside the private /tmp mount")
            paths["logs"].mkdir(mode=0o700, parents=True, exist_ok=False)
            os.execvp("bwrap", [
                "bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
                "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--",
                sys.executable, "-B", str(Path(__file__).resolve()),
                "--parent-mount", os.readlink("/proc/self/ns/mnt"),
                *(value for name, path in paths.items() for value in (f"--{name}", str(path))),
            ])
        if args.parent_mount == os.readlink("/proc/self/ns/mnt") or not Path("/tmp").is_mount():
            raise RuntimeError("the probe requires a private mount namespace")
        run(args)
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"FAIL: {error}. Evidence directory: {args.logs}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
