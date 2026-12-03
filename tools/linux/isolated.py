#!/usr/bin/env python3
"""Run a Slint smoke client on a fresh Fedora Weston or Xvfb server."""

import argparse
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time

from smoke import client_environment, query, smoke, xwayland_extension
from smoke import stop_client as stop_process_group


def server_command(protocol, env, runtime):
    if protocol == "wayland":
        env["WAYLAND_DISPLAY"] = "chrovelleaf"
        return runtime / env["WAYLAND_DISPLAY"], [
            "weston", "--no-config", "--backend=headless", "--renderer=pixman",
            "--socket=chrovelleaf", "--width=1920", "--height=1440",
            "--scale=1", "--refresh-rate=60000", "--idle-time=0",
        ]

    # Every invocation has its own /tmp and network namespace, including X11's
    # lock file, pathname socket and abstract socket.
    env["DISPLAY"] = ":93"
    authority = runtime / "Xauthority"
    authority.touch(mode=0o600)
    env["XAUTHORITY"] = str(authority)
    subprocess.run(
        ["xauth", "-f", str(authority), "source", "-"], env=env, check=True,
        input=f"add :93 MIT-MAGIC-COOKIE-1 {secrets.token_hex(16)}\n", text=True,
    )
    return Path("/tmp/.X11-unix/X93"), [
        "Xvfb", ":93", "-screen", "0", "1920x1440x24", "-dpi", "96",
        "-fakescreenfps", "60", "-nolisten", "tcp", "-noreset", "-auth", str(authority),
    ]


def wait_for_server(protocol, server, endpoint, log_path, env):
    deadline = time.monotonic() + 10
    while (remaining := deadline - time.monotonic()) > 0:
        if (status := server.poll()) is not None:
            raise RuntimeError(f"display server exited with status {status}")
        if endpoint.is_socket():
            if protocol == "x11":
                try:
                    info = query(env, "xdpyinfo", "-queryExtensions", timeout=min(2, remaining))
                except subprocess.TimeoutExpired:
                    # Xvfb can create its socket before it can answer a client.
                    info = ""
                if info:
                    (log_path.parent / "xdpyinfo.log").write_text(info)
                    version = re.search(r"^X\.Org version:\s*(\S+)", info, re.MULTILINE)
                    if not version or xwayland_extension(info):
                        raise RuntimeError("expected standalone X.Org with no XWAYLAND extension")
                    return f"X.Org Xvfb {version[1]}"
            else:
                log = log_path.read_text(errors="replace")
                version = re.search(r"\bweston (\d+\.\d+\.\d+)", log)
                if (version and "headless-backend.so" in log and "Using Pixman renderer" in log
                        and "Output 'headless' enabled" in log):
                    return f"Weston {version[1]} headless/Pixman"
        time.sleep(0.05)
    raise RuntimeError("timed out waiting for a private display server")


def run(args):
    env = os.environ.copy()
    for variable in (
        "DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "WAYLAND_DEBUG",
        "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS",
    ):
        env.pop(variable, None)
    with tempfile.TemporaryDirectory(prefix="clsv-", dir="/tmp") as directory:
        runtime = Path(directory)
        env.update(XDG_RUNTIME_DIR=directory, LC_ALL="C.UTF-8")
        endpoint, command = server_command(args.protocol, env, runtime)
        log_path = args.logs / "server.log"
        with log_path.open("wb") as log:
            server = subprocess.Popen(
                command, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                start_new_session=True,
            )
            try:
                identity = wait_for_server(args.protocol, server, endpoint, log_path, env)
                print(f"Server: {identity} (1920x1440 virtual output)", flush=True)
                client_env = client_environment(args.protocol, env)
                client_env["SLINT_DEBUG_PERFORMANCE"] = "refresh_full_speed,console"
                smoke(
                    args.protocol, args.client, args.timeout, args.logs,
                    client_env, endpoint, identity,
                    allow_abstract=args.protocol == "x11", require_exit=args.require_exit,
                    require_live_frame=True, record_receipt=args.record_receipt,
                )
                if server.poll() is not None:
                    raise RuntimeError("the display server stopped during the smoke")
            finally:
                stop_process_group(server)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--logs", type=Path, required=True, help="new log directory outside /tmp")
    parser.add_argument("--timeout", type=int, default=15, help="client timeout in seconds")
    parser.add_argument("--require-exit", action="store_true", help="require a clean client exit after rendering")
    parser.add_argument("--record-receipt", action="store_true", help="record the traced client and rendered frame")
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client", metavar="CLIENT", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.client[:1] == ["--"]:
        args.client.pop(0)
    if not args.client or args.timeout < 1:
        parser.error("provide an executable and a positive timeout")

    try:
        if args.parent_mount is None:
            args.logs = args.logs.resolve()
            if args.logs.is_relative_to("/tmp"):
                raise ValueError("put logs outside the private /tmp mount")
            needed = ["bwrap", "strace"]
            needed.extend(("Xvfb", "xauth", "xdpyinfo", "xprop", "xwininfo")
                          if args.protocol == "x11" else ("weston",))
            missing = [name for name in needed if not shutil.which(name)]
            if missing:
                raise RuntimeError(f"missing tools: {', '.join(missing)}")
            args.logs.mkdir(parents=True, mode=0o700, exist_ok=False)
            print(f"Local logs: {args.logs}", flush=True)
            scope = os.readlink("/proc/self/ns/mnt")
            os.execvp("bwrap", [
                "bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
                "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
                "--perms", "1777", "--dir", "/tmp/.X11-unix", "--",
                sys.executable, "-B", str(Path(__file__).resolve()), "--parent-mount", scope,
                *sys.argv[1:],
            ])
        if os.readlink("/proc/self/ns/mnt") == args.parent_mount or not Path("/tmp").is_mount():
            raise RuntimeError("the display server requires a private /tmp mount")
        run(args)
    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as error:
        print(f"FAIL {args.protocol}: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
