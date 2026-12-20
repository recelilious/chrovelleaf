# SPDX-License-Identifier: Apache-2.0
"""Capture the public Button and Orca in a fresh Fedora accessibility session."""

import argparse
from contextlib import ExitStack, contextmanager
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

import speechd

LINUX = Path(__file__).resolve().parents[1] / "linux"
sys.path.insert(0, str(LINUX))
import atspi
from atspi import Atspi, GLib
from smoke import executable_identity, mapped_x11_window, session, slint_diagnostics, wayland_toplevel_frame

ROOT = LINUX.parents[1]
INTERVALS = "cancel:400,sustain:2400,repeat-a:1700,repeat-b:1700"


def millis():
    return time.time_ns() // 1_000_000


def append(stream, data):
    print(json.dumps(data), file=stream, flush=True)


def read_trace(path):
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True) if path.is_file() else []
    return [json.loads(line) for line in lines if line.endswith("\n")]


def wait_for(probe, label, timeout=12):
    deadline = time.monotonic() + timeout
    context = GLib.MainContext.default()
    while time.monotonic() < deadline:
        while context.pending():
            context.iteration(False)
        if result := probe():
            return result
        time.sleep(0.015)
    raise RuntimeError(f"Timed out waiting for {label}")


@contextmanager
def command(argv, env, stdout, stderr=None):
    with stdout.open("xb") as output, ExitStack() as stack:
        errors = stack.enter_context(stderr.open("xb")) if stderr else subprocess.STDOUT
        child = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=output, stderr=errors,
                                 env=env, cwd=ROOT, start_new_session=True)
        try:
            yield child
        finally:
            if child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(4)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                    child.wait()


@contextmanager
def speech_session(runtime, output, env, *, startup_timeout=30):
    conf = runtime / "speech"
    conf.mkdir()
    (conf / "modules").mkdir()
    shutil.copyfile("/etc/speech-dispatcher/modules/espeak-ng.conf", conf / "modules/espeak-ng.conf")
    alsa = runtime / "alsa.conf"
    alsa.write_text("pcm.!default { type null }\n", encoding="utf-8")
    env.update(ALSA_CONFIG_PATH=str(alsa), PULSE_SERVER=f"unix:{runtime}/disabled-pulse",
               PIPEWIRE_REMOTE=str(runtime / "disabled-pipewire"))
    (conf / "speechd.conf").write_text(
        'AddModule "espeak-ng" "sd_espeak-ng" "espeak-ng.conf"\nDefaultModule "espeak-ng"\nDefaultVolume -100\nAudioOutputMethod "alsa"\nAudioALSADevice "default"\n',
        encoding="utf-8",
    )
    socket = runtime / "speech.sock"
    env["SPEECHD_ADDRESS"] = f"unix_socket:{socket}"
    env["CHROVELLEAF_READER_SPEECH"] = str(output / "speech.jsonl")
    args = ["speech-dispatcher", "-s", "-t", "0", "-C", str(conf), "-S", str(socket),
            "-P", str(runtime / "speech.pid"), "-L", str(output), "-l", "2"]
    with command(args, env, output / "speech-service.log") as daemon:
        def ready():
            if (status := daemon.poll()) is not None:
                raise RuntimeError(f"Speech Dispatcher exited with status {status}")
            return socket.is_socket()

        wait_for(ready, "the private Speech Dispatcher socket", startup_timeout)
        probe = speechd.SSIPClient("chrovelleaf-check", address=env["SPEECHD_ADDRESS"], autospawn=False)
        try:
            modules = probe.list_output_modules()
            if "espeak-ng" not in modules or set(modules) - {"espeak-ng", "espeak-ng-fallback", "dummy"}:
                raise RuntimeError(f"Unexpected Speech Dispatcher modules: {modules}")
        finally:
            probe.close()
        yield


def subjects(label):
    for app in atspi.descendants(Atspi.get_desktop(0)):
        if app.get_role() == Atspi.Role.BUTTON and app.get_name() == label:
            return app
    return None


def state(node):
    node.clear_cache()
    return atspi.describe(node)


def focused(node):
    return "focused" in state(node)["states"]


def progress(button):
    nodes = []
    for node in atspi.descendants(button):
        if node.get_role() == Atspi.Role.PROGRESS_BAR:
            info = state(node)
            if "showing" in info["states"] or "visible" in info["states"]:
                nodes.append(info)
    return nodes


def observe(button, locator, stdout, output):
    snapshots = {}
    targets = [
        ("initial", None, 0),
        ("early-cancel", ("pending-on", "cancel"), 220),
        ("early-cleared", ("pending-off", "cancel"), 150),
        ("sustained-hidden", ("pending-on", "sustain"), 830),
        ("sustained-visible", ("pending-on", "sustain"), 1160),
        ("progress-edit", ("rename", "during-progress"), 115),
        ("progress-restored", ("rename", "restore-progress"), 115),
        ("sustained-cleared", ("pending-off", "sustain"), 230),
        ("completion-edit", ("rename", "near-completion"), 200),
        ("idle-edit", ("rename", "idle"), 160),
    ]

    def sample(label):
        snapshots[label] = {"ms": millis(), "button": state(button), "path": locator,
                            "progress": progress(button)}

    sample("initial")
    actions = [button.get_action_iface().get_action_name(i) for i in range(button.get_n_actions())]
    start = next((index for index, name in enumerate(actions) if name.lower() in ("click", "press")), None)
    if start is None or not button.do_action(start):
        raise RuntimeError(f"The focused Button's default action was rejected: {actions}")

    def advance():
        rows = read_trace(stdout)
        for label, boundary, delay in targets:
            if label in snapshots:
                continue
            for record in rows:
                if (record["event"], record["interval"]) == boundary and millis() >= record["ms"] + delay:
                    try:
                        sample(label)
                    except GLib.Error:
                        # Chromium can remove the previous accessibility subtree during a snapshot.
                        return False
                    break
        if rows and rows[-1]["event"] == "done":
            if len(snapshots) != len(targets):
                raise RuntimeError(f"Missing accessibility snapshots: {set(label for label, _, _ in targets) - snapshots.keys()}")
            (output / "tree.json").write_text(json.dumps(snapshots, indent=2))
            return True
        return False

    wait_for(advance, "the complete pending and rename sequence", 28)


def track_provider(app, context, extra_events=()):
    owner = app.app.bus_name

    def record(event):
        source = event.source
        if source.app is not None and source.app.bus_name == owner:
            append(context, {"ms": millis(), "type": event.type, "path": source.path,
                             "detail": event.detail1, "detail2": event.detail2, "payload": str(event.any_data)})

    listener = Atspi.EventListener.new(record)
    for event in ("object:announcement", "object:property-change:accessible-name",
                  "object:state-changed:focused", "object:state-changed:enabled",
                  "object:state-changed:sensitive", "object:children-changed", "object:text-changed", *extra_events):
        if not listener.register(event):
            raise RuntimeError(f"Could not subscribe to {event}")
    return listener


def endpoint(output, protocol, trace, endpoint_path, projected, app_pid, env, log):
    def verify():
        payload = trace.read_text(errors="replace") if trace.exists() else ""
        paths = {str(endpoint_path), str(projected)}
        socket = next((line for line in payload.splitlines() if re.match(rf"^{app_pid}\s+", line)
                       and line.endswith(" = 0") and any(f'sun_path="{path}"' in line for path in paths)), None)
        if not socket:
            return None
        if protocol == "wayland":
            evidence = wayland_toplevel_frame(log.read_text(errors="replace"))
        else:
            evidence = mapped_x11_window(env, app_pid)
        return {"window": evidence, "connect": socket, "projectedSocket": str(projected),
                "pid": app_pid} if evidence else None
    receipt = wait_for(verify, "the projected WSLg window")
    receipt["executable"] = executable_identity(app_pid)
    (output / "display.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")


def run(args, runtime):
    output = args.output.resolve()
    output.mkdir(parents=True)
    env, point, projected = session(args.protocol)
    if args.protocol == "wayland":
        env["WAYLAND_DISPLAY"] = str(projected)
    env.update(CHROVELLEAF_READER_INTERVALS=INTERVALS, CHROVELLEAF_READER_GAP_MS="1500",
               XDG_CONFIG_HOME=str(runtime / "config"), XDG_CACHE_HOME=str(runtime / "cache"),
               XDG_DATA_HOME=str(runtime / "data"), XDG_STATE_HOME=str(runtime / "state"),
               TMPDIR=str(runtime))
    for key in ("GTK_MODULES", "GNOME_ACCESSIBILITY", "SPEECHD_CMD", "DBUS_STARTER_BUS_TYPE"):
        env.pop(key, None)
    env["NO_AT_BRIDGE"] = "0"
    env["CHROVELLEAF_READER_NAMING"] = args.naming
    label = "Archive samples" if args.naming == "contents" else "Archive command"
    browser = args.phase == "browser"
    (output / "naming.json").write_text(json.dumps(args.naming), encoding="utf-8")
    if browser:
        env.update(CHROVELLEAF_READER_OZONE=args.protocol, DEBUG="pw:browser")
        (runtime / "browser-focus").touch()
        fixture = ["node", "reference/pending-reader.mjs", str(runtime / "browser-profile")]
    else:
        fixture = [str(args.executable.resolve())]

    trace = output / "client.connect"
    stdout, stderr = output / "fixture.jsonl", output / "fixture.log"
    argv = ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(trace), "--", *fixture]
    with atspi.accessibility_session(runtime, env), speech_session(runtime, output, env):
        # Orca and the client use separate process logs. Only the client is traced for display evidence.
        orca_env = dict(env)
        orca_env.pop("WAYLAND_DEBUG", None)
        with (command([sys.executable, str(Path(__file__).with_name("orca-speech.py"))], orca_env,
                      output / "orca.log") as reader,
              command(argv, env, stdout, stderr) as client,
              (output / "provider.jsonl").open("x", encoding="utf-8") as provider):
            def active_subject():
                if (status := client.poll()) is not None:
                    raise RuntimeError(f"The public fixture exited early with status {status}")
                try:
                    return subjects(label)
                except GLib.Error:
                    return None

            button = wait_for(active_subject, "the named Button", 65 if browser else 20)
            app = button.get_application()
            locator = button.path
            listener = track_provider(app, provider)
            if not focused(button):
                button.grab_focus()
            wait_for(lambda: focused(button), "focused Button")
            endpoint(output, args.protocol, trace, point, projected, app.get_process_id(), env, stderr)
            wait_for(lambda: any(label.lower() in re.sub(r"<[^>]+>", "", event["text"]).lower()
                                 for event in read_trace(output / "speech.jsonl")),
                     "Orca's focused Button speech baseline")
            wait_for(lambda: millis() - read_trace(output / "speech.jsonl")[-1]["acceptedMs"] >= 240,
                     "a quiet interval after the focus baseline")
            snapshot = state(button)
            if snapshot["name"] != label or reader.poll() is not None:
                raise RuntimeError("The reader baseline lost the named Button or exited")
            append(provider, {"ms": millis(), "type": "ready", "path": locator, "name": label})
            observe(button, locator, stdout, output)
            if client.wait(12):
                raise RuntimeError("The public fixture did not exit successfully")
            if not browser and "Backend: software" not in slint_diagnostics(stderr.read_text(errors="replace")):
                raise RuntimeError("The native fixture did not report the software renderer")
            del listener


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("phase", choices=("browser", "native"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--executable", type=Path)
    parser.add_argument("--naming", default="contents", choices=("contents", "explicit", "external"))
    args = parser.parse_args()
    if args.phase == "native" and args.naming == "external":
        parser.error("Slint uses the Button's accessible-name input for explicit names")
    if (args.phase == "native") != (args.executable is not None):
        parser.error("only the native phase takes --executable")
    with tempfile.TemporaryDirectory(prefix="cl-orca-", dir="/tmp") as runtime:
        run(args, Path(runtime))


if __name__ == "__main__":
    main()
