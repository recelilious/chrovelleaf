#!/usr/bin/env python3
"""Check a built Slint winit/software client on the WSLg display sockets."""

import argparse
from contextlib import suppress
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time


WSLG = Path("/mnt/wslg")
SOFTWARE = re.compile(r"^Slint: Build config: \w+; Backend: software$", re.MULTILINE)
RENDERED = re.compile(r"^average frames per second: .+$", re.MULTILINE)
RENDERED_FRAME = re.compile(r"^average frames per second: [1-9]\d*\b[^\n]*$", re.MULTILINE)


def slint_diagnostics(log):
    # Wayland traces can interrupt fragments of a Slint line on the same stderr.
    return re.sub(r"\[\s*(?:\d+:){0,2}\d+\.\d+\] [^\r\n]*(?:\r?\n|$)", "", log)


def client_environment(protocol, env):
    env = env.copy()
    env.update(LC_ALL="C.UTF-8", SLINT_BACKEND="winit-software",
               SLINT_DEBUG_PERFORMANCE="refresh_lazy,console")
    env.pop("WAYLAND_SOCKET", None)
    env.pop("WAYLAND_DEBUG", None)

    if protocol == "wayland":
        env.pop("DISPLAY", None)
        env["WAYLAND_DEBUG"] = "client"
    else:
        env.pop("WAYLAND_DISPLAY", None)
    return env


def session(protocol):
    env = client_environment(protocol, os.environ)
    if protocol == "wayland":
        display = Path(env["WAYLAND_DISPLAY"])
        if not display.is_absolute():
            display = Path(env["XDG_RUNTIME_DIR"]) / display
        endpoint = display
    else:
        number = re.fullmatch(r":(\d+)(?:\.\d+)?", env["DISPLAY"])
        if not number:
            raise ValueError("DISPLAY must name a local X11 socket, such as :0")
        endpoint = Path("/tmp/.X11-unix") / ("X" + number[1])

    projected = endpoint.resolve()
    if not projected.is_relative_to(WSLG) or not projected.is_socket():
        raise ValueError(f"{endpoint} does not resolve to a WSLg socket")
    return env, endpoint, projected


def query(env, *command, timeout=2):
    result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=timeout)
    return result.stdout if result.returncode == 0 else ""


def mapped_x11_window(env, pid):
    tree = query(env, "xwininfo", "-root", "-tree")
    for window in re.findall(r"^\s+(0x[0-9a-f]+)\s", tree, re.MULTILINE):
        owner = query(env, "xprop", "-id", window, "_NET_WM_PID").strip()
        if owner != f"_NET_WM_PID(CARDINAL) = {pid}":
            continue
        info = query(env, "xwininfo", "-id", window)
        if "Map State: IsViewable" in info:
            return f"{window} _NET_WM_PID={pid} Map State: IsViewable"
    return None


def wayland_toplevel_frame(log, require_callback=False):
    surfaces = {}
    toplevels = set()
    configured = set()
    shm_buffers = set()
    attached = {}
    pending_callbacks = {}
    committed_callbacks = {}

    for line in log.splitlines():
        if match := re.search(r"\.get_xdg_surface\(new id (xdg_surface[@#]\d+), (wl_surface[@#]\d+)\)", line):
            surfaces[match[1]] = match[2]
        elif match := re.search(r"(xdg_surface[@#]\d+)\.get_toplevel\(", line):
            toplevels.add(match[1])
        elif match := re.search(r"(xdg_surface[@#]\d+)\.ack_configure\(", line):
            if match[1] in toplevels and match[1] in surfaces:
                configured.add(surfaces[match[1]])
        elif match := re.search(r"wl_shm_pool[@#]\d+\.create_buffer\(new id (wl_buffer[@#]\d+)", line):
            shm_buffers.add(match[1])
        elif match := re.search(r"(wl_surface[@#]\d+)\.attach\(([^,]+),", line):
            attached.pop(match[1], None)
            if match[2] in shm_buffers:
                attached[match[1]] = match[2]
        elif match := re.search(r"(wl_surface[@#]\d+)\.frame\(new id (wl_callback[@#]\d+)\)", line):
            pending_callbacks.setdefault(match[1], []).append(match[2])
        elif match := re.search(r"(wl_surface[@#]\d+)\.commit\(", line):
            surface = match[1]
            callbacks = pending_callbacks.pop(surface, ())
            buffer = attached.pop(surface, None)
            if surface in configured and buffer:
                evidence = f"configured xdg_toplevel {surface} committed wl_shm buffer {buffer}"
                if not require_callback:
                    return evidence
                for callback in callbacks:
                    committed_callbacks[callback] = evidence
        elif match := re.search(r"(wl_callback[@#]\d+)\.done\(", line):
            if match[1] in committed_callbacks:
                return f"{committed_callbacks[match[1]]}; compositor frame callback {match[1]} done"
    return None


def stop_client(client):
    with suppress(ProcessLookupError):
        os.killpg(client.pid, signal.SIGTERM)
    try:
        client.wait(timeout=2)
    except subprocess.TimeoutExpired:
        with suppress(ProcessLookupError):
            os.killpg(client.pid, signal.SIGKILL)
        client.wait()


def xwayland_extension(server_info):
    return re.search(r"^\s+XWAYLAND\s+\(opcode:", server_info, re.MULTILINE) is not None


def executable_identity(pid):
    # Hash the image loaded by the traced PID. An exec wrapper can differ from
    # argv[0], and the binary may have been renamed since launch.
    with Path(f"/proc/{pid}/exe").open("rb") as image:
        return {
            "path": os.readlink(f"/proc/self/fd/{image.fileno()}"),
            "sha256": hashlib.file_digest(image, "sha256").hexdigest(),
        }


def smoke(protocol, command, timeout, logs, env, endpoint, server, *,
          allow_abstract=False, require_exit=False, require_live_frame=False,
          record_receipt=False):
    projected = endpoint.resolve()
    # Abstract X11 sockets are meaningful only in the private network namespace.
    socket_prefix = "@?" if allow_abstract else ""

    trace = logs / f"{protocol}.connect"
    output = logs / f"{protocol}.log"
    receipt_path = logs / f"{protocol}.receipt.json"
    staged_receipt = receipt_path.with_suffix(".tmp")
    if record_receipt:
        names = {trace.name, output.name, receipt_path.name, staged_receipt.name}
        for entry in logs.iterdir():
            if entry.name in names or entry.name.startswith(f"{trace.name}."):
                raise FileExistsError(f"cannot reuse {protocol} receipt artifacts: {entry}")
    socket_pattern = re.compile(
        r'connect\(.*sa_family=AF_UNIX, sun_path=' + socket_prefix + r'"'
        + r'(?P<path>' + "|".join(re.escape(str(path)) for path in {endpoint, projected})
        + r')".*\)\s+= 0$',
        re.MULTILINE,
    )
    frame_pattern = RENDERED_FRAME if require_live_frame else RENDERED
    evidence = socket = renderer = frame = executable = None
    verified_exit = None
    # Exclusive creation claims this protocol even if another run passed the check above.
    with output.open("xb" if record_receipt else "wb") as stream:
        client = subprocess.Popen(
            ["strace", "-D", "-ff", "-qq", "-s", "256", "-e", "trace=connect",
             "-o", str(trace), "--", *command],
            env=env, stdin=subprocess.DEVNULL, stdout=stream, stderr=stream,
            start_new_session=True,
        )
        try:
            client_trace = trace.with_name(f"{trace.name}.{client.pid}")
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if (status := client.poll()) is not None:
                    if require_exit and status == 0 and evidence:
                        verified_exit = status
                        break
                    phase = "after rendering" if evidence else "before rendering was verified"
                    raise RuntimeError(f"client exited {phase} (status {status})")
                if evidence:
                    time.sleep(0.1)
                    continue
                log = output.read_text(errors="replace")
                diagnostics = slint_diagnostics(log) if protocol == "wayland" else log
                renderer = SOFTWARE.search(diagnostics)
                frame = frame_pattern.search(diagnostics)
                if client_trace.exists():
                    socket = socket_pattern.search(client_trace.read_text(errors="replace"))
                if socket and renderer and frame:
                    evidence = (wayland_toplevel_frame(log, require_callback=require_live_frame)
                                if protocol == "wayland"
                                else mapped_x11_window(env, client.pid))
                    if evidence:
                        if record_receipt:
                            executable = executable_identity(client.pid)
                        if not require_exit:
                            break
                time.sleep(0.1)
            else:
                if evidence and require_exit:
                    raise RuntimeError("timed out waiting for the client to exit successfully")
        finally:
            stop_client(client)

    if not evidence:
        missing = [label for label, observed in (
            ("socket connection", socket), ("software renderer", renderer),
            ("frame report", frame), ("drawable window", evidence),
        ) if not observed]
        raise RuntimeError(f"timed out waiting for {', '.join(missing)}")
    final_log = output.read_text(errors="replace")
    if record_receipt:
        display = "WAYLAND_DISPLAY" if protocol == "wayland" else "DISPLAY"
        receipt = {
            "schema_version": 1,
            "completed_at_utc": datetime.now(timezone.utc).isoformat(),
            "protocol": protocol,
            "server": server,
            "client_pid": client.pid,
            "executable": executable,
            "display": {
                "variable": display,
                "value": env[display],
                "connected_socket": socket["path"],
                "projected_socket": str(projected),
            },
            "evidence": {
                "connection": socket.group(0),
                "window": evidence,
                "renderer": renderer.group(0),
                "frame": frame.group(0),
            },
            "completion": {
                "mode": "require-exit" if require_exit else "frame-only",
                "verified_exit_code": verified_exit,
            },
            "logs": {"connection": client_trace.name, "client": output.name},
        }
        staged_receipt.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        staged_receipt.rename(receipt_path)
        print(f"Receipt: {receipt_path}")
    print(f"PASS {protocol}: {server} connect {socket['path']}")
    print(f"  {evidence}")
    print(f"  {renderer[0]}; {frame[0]}")
    for line in final_log.splitlines():
        if line.startswith("fixture: "):
            print(f"  {line}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timeout", type=int, default=15, help="seconds per protocol")
    parser.add_argument("--logs", type=Path, help="new local directory for raw logs and protocol receipts")
    parser.add_argument("--require-exit", action="store_true",
                        help="wait for successful client completion after verifying the window")
    parser.add_argument("--require-live-frame", action="store_true",
                        help="require a positive frame rate and a Wayland top-level frame callback")
    parser.add_argument("protocol", choices=("both", "wayland", "x11"))
    parser.add_argument("client", metavar="CLIENT", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.client[:1] == ["--"]:
        args.client.pop(0)
    if not args.client or args.timeout < 1:
        parser.error("provide an executable and a positive timeout")

    protocols = ("wayland", "x11") if args.protocol == "both" else (args.protocol,)
    required = ["strace"]
    if "x11" in protocols:
        required.extend(("xdpyinfo", "xprop", "xwininfo"))
    missing = [tool for tool in required if not shutil.which(tool)]
    if missing:
        parser.error(f"missing tools: {', '.join(missing)}")

    if args.logs is None:
        logs = Path(tempfile.mkdtemp(prefix="chrovelleaf-wslg-"))
    else:
        try:
            logs = args.logs.resolve()
            logs.mkdir(mode=0o700, parents=True, exist_ok=False)
        except OSError as error:
            parser.error(f"cannot create the new log directory: {error}")
    print(f"Local logs: {logs}", flush=True)
    failed = False
    for protocol in protocols:
        try:
            env, endpoint, _ = session(protocol)
            if protocol == "x11" and not xwayland_extension(query(env, "xdpyinfo", "-queryExtensions")):
                raise RuntimeError("the X server did not advertise XWAYLAND")
            server = "WSLg XWayland" if protocol == "x11" else "WSLg"
            smoke(protocol, args.client, args.timeout, logs, env, endpoint, server,
                  require_exit=args.require_exit, require_live_frame=args.require_live_frame,
                  record_receipt=args.logs is not None)
        except (KeyError, OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
            print(f"FAIL {protocol}: {error}")
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
