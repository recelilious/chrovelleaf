#!/usr/bin/env python3
"""Run the action assertions and capture rendered pixels on one WSLg protocol."""

import argparse
from pathlib import Path
import re
import subprocess
import time

from smoke import SOFTWARE, mapped_x11_window, query, session, stop_client, wayland_toplevel_frame


def capture(protocol, scheme, destination, executable, collection=False):
    env, endpoint, projected = session(protocol)
    env["SLINT_SCALE_FACTOR"] = "1" if collection else "2"
    if protocol == "x11":
        assert re.search(r"^\s+XWAYLAND\s+\(opcode:", query(env, "xdpyinfo", "-queryExtensions"), re.MULTILINE)
    destination.mkdir(parents=True, exist_ok=True)
    stdout_path = destination / "stdout.log"
    stderr_path = destination / "stderr.log"
    connections = destination / "connections"
    window = None
    flags = ["--collection-lifecycle"] if collection else ["--verify", scheme]
    success = "verified collection ActionBar lifecycle" if collection else "verified action callbacks"
    with stdout_path.open("wb") as stdout, stderr_path.open("wb") as stderr:
        client = subprocess.Popen(
            ["strace", "-D", "-f", "-qq", "-s", "256", "-e", "trace=connect", "-o", str(connections),
             "--", str(executable), *flags, str(destination)],
            env=env, stdout=stdout, stderr=stderr, start_new_session=True,
        )
        deadline = time.monotonic() + 30
        try:
            if protocol == "x11":
                while client.poll() is None and time.monotonic() < deadline and not window:
                    window = mapped_x11_window(env, client.pid)
                    if not window:
                        time.sleep(0.04)
            status = client.wait(timeout=max(0.1, deadline - time.monotonic()))
        finally:
            if client.poll() is None:
                stop_client(client)
    if status != 0:
        raise RuntimeError(f"{protocol}/{scheme} exited with status {status}; see {stderr_path}")
    log = stderr_path.read_text(errors="replace")
    stdout = stdout_path.read_text(errors="replace")
    if protocol == "wayland":
        window = wayland_toplevel_frame(log)
        log = re.sub(r"\[\s*\d+\.\d+\] [^\n]*\n", "", log)
    renderer = SOFTWARE.search(log + "\n" + stdout)
    paths = "|".join(re.escape(str(path)) for path in {endpoint, projected})
    trace = re.search(rf'sun_path="({paths})".*\)\s+= 0$', connections.read_text(errors="replace"), re.MULTILINE)
    if not window or not renderer or not trace or success not in stdout:
        raise RuntimeError(f"Missing protocol, window, renderer or behavior evidence for {protocol}/{scheme}")
    print(f"PASS {protocol}/{scheme}: {trace[1]}; {window}; {renderer[0]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path)
    parser.add_argument("executable", type=Path)
    parser.add_argument("--collection-lifecycle", action="store_true")
    args = parser.parse_args()
    if args.collection_lifecycle:
        capture(args.protocol, "collection", args.output, args.executable, collection=True)
    else:
        for scheme in ("light", "dark"):
            capture(args.protocol, scheme, args.output / scheme, args.executable)


if __name__ == "__main__":
    main()
