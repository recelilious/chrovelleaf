#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Change real Fedora portal settings in a disposable profile and inspect WSLg indicator paint."""

import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import sys
import tempfile
import threading
import time

from smoke import mapped_x11_window, query, session, wayland_toplevel_frame


DESKTOP = "org.freedesktop.portal.Desktop"
SETTINGS = "org.freedesktop.portal.Settings"
PORTAL = "/org/freedesktop/portal/desktop"
GNOME = "org.gnome.desktop.interface"
APPEARANCE = "org.freedesktop.appearance"
ANIMATIONS = "enable-animations"
SCHEME = "color-scheme"
PROFILE = "user-db:chrovelleaf_portal_test\n"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args):
    return subprocess.check_output(args, text=True, timeout=10).strip()


def read_setting(namespace, key):
    return run("gdbus", "call", "--session", "--timeout", "6", "--dest", DESKTOP,
               "--object-path", PORTAL, "--method", f"{SETTINGS}.Read", namespace, key)


def set_setting(name, value):
    run("gsettings", "set", GNOME, name, value)


@contextmanager
def process(*args, stderr, env=None, stdin=None, log):
    with stderr.open("w") as errors, log.open("w") as output:
        with subprocess.Popen(args, env=env, stdin=stdin, stdout=subprocess.PIPE,
                              stderr=errors, text=True, bufsize=1) as child:
            lines = queue.Queue()

            def drain():
                for line in child.stdout:
                    output.write(line)
                    output.flush()
                    lines.put((line.strip(), time.monotonic_ns()))
                lines.put(None)

            reader = threading.Thread(target=drain, daemon=True)
            reader.start()
            try:
                yield child, lines
            finally:
                if child.poll() is None:
                    child.terminate()
                child.wait(timeout=6)
                reader.join(timeout=2)


def observe(lines, predicate, timeout):
    deadline = time.monotonic() + timeout
    observed = []
    while time.monotonic() < deadline:
        try:
            entry = lines.get(timeout=max(0, deadline - time.monotonic()))
        except queue.Empty:
            break
        if entry is None:
            raise RuntimeError(f"Observed process closed its output: {observed!r}")
        if predicate(entry[0]):
            return entry, observed
        observed.append(entry[0])
    return None, observed


def expect(lines, predicate, description, timeout=8):
    entry, observed = observe(lines, predicate, timeout)
    require(entry is not None, f"Expected {description}, observed {observed!r}")
    return entry


def reject(lines, predicate, duration):
    entry, _ = observe(lines, predicate, duration)
    require(entry is None, f"Unexpected during negative test: {entry}")


def service_identity(bus_name, executable):
    result = run("gdbus", "call", "--session", "--dest", "org.freedesktop.DBus",
                 "--object-path", "/org/freedesktop/DBus", "--method",
                 "org.freedesktop.DBus.GetConnectionUnixProcessID", bus_name)
    match = re.fullmatch(r"\(uint32 (\d+),\)", result)
    require(match, f"{bus_name} was not activated: {result}")
    path = Path(f"/proc/{match[1]}/exe").resolve(strict=True)
    require(path == Path("/usr/libexec") / executable, f"Unexpected daemon for {bus_name}: {path}")
    return {"busName": bus_name, "pid": int(match[1]), "executable": str(path)}


def frame_regions(path, dark):
    header = b"P6\n300 80\n255\n"
    data = path.read_bytes()
    require(data.startswith(header) and len(data) == len(header) + 300 * 80 * 3,
            f"Unexpected snapshot size: {path}")
    data = data[len(header):]
    expected = b"\x20" * 3 if dark else b"\xff" * 3
    require(data[:3] == expected, f"Unexpected theme canvas in {path}")
    hashes = []
    for x, y, width, height in ((10, 24, 208, 29), (248, 22, 32, 32)):
        start = (y * 300 + x) * 3
        pixels = b"".join(data[start + row * 900:start + row * 900 + width * 3] for row in range(height))
        require(pixels != expected * (width * height), f"Missing indicator paint in {path}, x={x}")
        hashes.append(hashlib.sha256(pixels).hexdigest())
    return hashes


def exercise(client, lines, signals, output, verify_display):
    events = []

    def record(**event):
        events.append({"runnerMs": int(time.monotonic() * 1000), **event})
        (output / "stages.json").write_text(json.dumps(events, indent=2) + "\n")

    def request(command):
        client.stdin.write(command + "\n")
        client.stdin.flush()

    def response(prefix):
        return expect(lines, lambda line: line.startswith(prefix), prefix)[0]

    def snapshot(scheme, reduced):
        motion = "reduced" if reduced else "unknown"
        dark = str(scheme == "dark").lower()
        record(callback=response(f"snapshot {scheme} {motion} {dark} {str(reduced).lower()} ui-thread "))

    def is_signal(line, name):
        return "SettingChanged" in line and f"'{name}'" in line

    def change(key, value, namespace, read_value):
        set_setting(key, value)
        signal, observed = expect(signals, lambda line: is_signal(line, key) and f"'{namespace}'" in line
                                  and f"<{read_value}>" in line, f"{namespace}:{key}={read_value}")
        reading = read_setting(namespace, key)
        require(read_value in reading, f"Portal Read did not match the signal: {reading}")
        record(setting=key, written=value, signal=signal, portalRead=reading)
        return observed

    def captures(stage, dark, reduced, moving):
        pixels = []
        for index, delay in enumerate((0, 0.137, 0.313)):
            time.sleep(delay)
            tag = f"{stage}-{index}"
            request(f"sample {tag}")
            line = response(f"sample {tag} ")
            _, _, rendered_dark, rendered_reduced, active, timestamp = line.split()
            expected = [str(value).lower() for value in (dark, reduced, moving)]
            require([rendered_dark, rendered_reduced, active] == expected, f"Wrong renderer state: {line}")
            pixels.append(frame_regions(output / f"{tag}.ppm", dark))
            record(sample=tag, nativeMs=int(timestamp), dark=dark, reduced=reduced, active=active,
                   barSha256=pixels[-1][0], circleSha256=pixels[-1][1])
        for hashes in zip(*pixels):
            require((len(set(hashes)) > 1) == moving, f"Unexpected indicator paint changes in {stage}")

    def mode(name):
        request(f"mode {name}")
        record(policy=response(f"mode {name}"))

    snapshot("light", False)
    record(display=verify_display())
    captures("default-initial", False, False, True)
    change(SCHEME, "prefer-dark", APPEARANCE, "uint32 1")
    snapshot("dark", False)
    change(ANIMATIONS, "false", GNOME, "false")
    snapshot("dark", True)
    captures("default-reduced", True, True, True)
    change(ANIMATIONS, "true", GNOME, "true")
    snapshot("dark", False)
    change(SCHEME, "prefer-light", APPEARANCE, "uint32 2")
    snapshot("light", False)
    captures("default-restored", False, False, True)

    mode("follow")
    captures("bound-initial", False, False, True)
    request("hold")
    response("held")
    signaled = change(ANIMATIONS, "false", GNOME, "false")
    released, observed = expect(lines, lambda line: line.startswith(("released", "snapshot ")), "UI released")
    require(released == "released" and signaled < observed, "Expected a portal signal before UI-thread delivery")
    record(negative="Portal signal observed before releasing the UI thread", releaseAfterSignalMs=(observed - signaled) // 1000000)
    snapshot("light", True)
    captures("bound-reduced", False, True, False)
    mode("moving")
    captures("explicit-moving", False, True, True)
    mode("stationary")
    captures("explicit-stationary-reduced", False, True, False)
    change(ANIMATIONS, "true", GNOME, "true")
    snapshot("light", False)
    captures("explicit-stationary-restored", False, False, False)

    set_setting(ANIMATIONS, "true")
    reject(signals, lambda line: is_signal(line, ANIMATIONS), 0.4)
    reject(lines, lambda line: line.startswith("snapshot "), 0.4)
    record(negative="Same-value write produced no motion signal or callback")
    mode("follow")
    request("drop")
    response("dropped")
    change(ANIMATIONS, "false", GNOME, "false")
    reject(lines, lambda line: line.startswith("snapshot "), 0.5)
    captures("bound-disconnected", False, False, True)
    record(negative="The dropped watcher missed the verified portal signal")
    request("subscribe")
    response("subscribed")
    snapshot("light", True)
    captures("bound-resubscribed", False, True, False)
    change(ANIMATIONS, "true", GNOME, "true")
    snapshot("light", False)
    captures("bound-restored", False, False, True)
    request("quit")
    require(client.wait(timeout=8) == 0, "The WSLg client did not exit cleanly")
    record(exitCode=client.returncode)


def isolated(args):
    profile = Path(os.environ["DCONF_PROFILE"])
    config = Path(os.environ["XDG_CONFIG_HOME"])
    require(profile.parent == config.parent and profile.parent.name.startswith("chrovelleaf-indicator-portal-")
            and profile.read_text() == PROFILE,
            "The fixture requires its disposable dconf profile")
    set_setting(SCHEME, "prefer-light")
    set_setting(ANIMATIONS, "true")
    initial = [read_setting(APPEARANCE, SCHEME), read_setting(GNOME, ANIMATIONS)]
    require("uint32 2" in initial[0] and "true" in initial[1], f"Unexpected initial Settings.Read: {initial}")
    with args.executable.open("rb") as executable:
        digest = hashlib.file_digest(executable, "sha256").hexdigest()
    metadata = {
        "protocol": args.protocol, "endpoint": args.endpoint, "renderer": "winit/software",
        "executable": str(args.executable), "binarySha256": digest,
        "initialRead": initial, "packages": run("rpm", "-q", "xdg-desktop-portal", "xdg-desktop-portal-gtk", "dconf").splitlines(),
        "services": [service_identity(DESKTOP, "xdg-desktop-portal"),
                     service_identity("org.freedesktop.impl.portal.desktop.gtk", "xdg-desktop-portal-gtk"),
                     service_identity("ca.desrt.dconf", "dconf-service")],
    }
    (args.output / "environment.json").write_text(json.dumps(metadata, indent=2) + "\n")

    client_env = dict(os.environ, SLINT_BACKEND="winit-software", SLINT_SCALE_FACTOR="1")
    client_env.pop("XAUTHORITY", None)
    if args.protocol == "wayland":
        client_env.pop("DISPLAY", None)
        client_env.update(WAYLAND_DISPLAY=args.endpoint, WAYLAND_DEBUG="client")
    else:
        client_env.pop("WAYLAND_DISPLAY", None)
        client_env["DISPLAY"] = args.display
        if args.xauthority:
            client_env["XAUTHORITY"] = args.xauthority
        require("XWAYLAND" in query(client_env, "xdpyinfo", "-queryExtensions"), "Client display is not XWayland")

    monitor = ("stdbuf", "-oL", "gdbus", "monitor", "--session", "--dest", DESKTOP, "--object-path", PORTAL)
    with process(*monitor, log=args.output / "signals.log", stderr=args.output / "monitor.err") as (_, signals):
        expect(signals, lambda line: "is owned by" in line, "portal monitor ready")
        client_log = args.output / "client.stderr.log"
        with process(str(args.executable), str(args.output), env=client_env, stdin=subprocess.PIPE,
                     log=args.output / "client.stdout.log", stderr=client_log) as (client, lines):
            def verify_display():
                deadline = time.monotonic() + 6
                while time.monotonic() < deadline and client.poll() is None:
                    evidence = (wayland_toplevel_frame(client_log.read_text(errors="replace"))
                                if args.protocol == "wayland" else mapped_x11_window(client_env, client.pid))
                    if evidence:
                        return evidence
                    time.sleep(0.1)
                raise RuntimeError("No projected WSLg toplevel was observed")

            exercise(client, lines, signals, args.output, verify_display)


def detach_documents_mount(runtime):
    # The installed Documents portal may leave a disconnected FUSE mount after the private bus exits.
    documents = str(runtime / "doc")
    mounts = Path("/proc/self/mountinfo").read_text().splitlines()
    if any(line.split(" - ", 1)[0].split()[4] == documents for line in mounts):
        subprocess.run(["fusermount3", "-uz", documents], check=True, timeout=6)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--endpoint", help=argparse.SUPPRESS)
    parser.add_argument("--display", help=argparse.SUPPRESS)
    parser.add_argument("--xauthority", help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.executable = args.executable.resolve(strict=True)
    if args.endpoint:
        isolated(args)
        return
    args.output.mkdir()
    client_env, endpoint, _ = session(args.protocol)
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-indicator-portal-", dir="/tmp") as directory:
        base = Path(directory)
        config = base / "config"
        portals = config / "xdg-desktop-portal"
        portals.mkdir(parents=True)
        (portals / "portals.conf").write_text("[preferred]\ndefault=gtk\n")
        profile = base / "dconf-profile"
        profile.write_text(PROFILE)
        env = dict(os.environ, XDG_CONFIG_HOME=str(config), XDG_CURRENT_DESKTOP="GNOME", GDK_BACKEND="x11",
                   GSETTINGS_BACKEND="dconf", DCONF_PROFILE=str(profile))
        for key in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR"):
            path = base / key
            path.mkdir(mode=0o700)
            env[key] = str(path)
        for key in ("DBUS_SESSION_BUS_ADDRESS", "DBUS_STARTER_ADDRESS", "DBUS_STARTER_BUS_TYPE",
                    "WAYLAND_SOCKET", "WAYLAND_DISPLAY", "AT_SPI_BUS_ADDRESS"):
            env.pop(key, None)
        command = ["xvfb-run", "-a", "dbus-run-session", "--", sys.executable, "-B", __file__,
                   args.protocol, str(args.executable), str(args.output), "--endpoint", str(endpoint)]
        if args.protocol == "x11":
            command.extend(("--display", client_env["DISPLAY"]))
            if client_env.get("XAUTHORITY"):
                command.extend(("--xauthority", client_env["XAUTHORITY"]))
        try:
            with (args.output / "session.log").open("w") as log:
                result = subprocess.run(command, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=80)
            require(result.returncode == 0, f"Private portal session failed. See {args.output / 'session.log'}")
        finally:
            detach_documents_mount(Path(env["XDG_RUNTIME_DIR"]))
    print(f"Verified Fedora GTK portal delivery and indicator paint on WSLg {args.protocol}: {args.output}")


if __name__ == "__main__":
    main()
