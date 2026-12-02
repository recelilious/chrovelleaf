#!/usr/bin/env python3
"""Run the complete packaged Button fixtures on a single WSLg protocol."""

import argparse
from pathlib import Path
import re
import subprocess
import time

from smoke import SOFTWARE, mapped_x11_window, query, session, stop_client, wayland_toplevel_frame


def capture(protocol, phase, output, executable):
    env, endpoint, projected = session(protocol)
    env["SLINT_SCALE_FACTOR"] = "2"
    if protocol == "x11":
        extensions = query(env, "xdpyinfo", "-queryExtensions")
        if not re.search(r"^\s+XWAYLAND\s+\(opcode:", extensions, re.MULTILINE):
            raise RuntimeError("the X server did not advertise XWAYLAND")

    prefix = output / f"{protocol}-{phase}"
    log_path = prefix.with_suffix(".log")
    stdout_path = prefix.with_suffix(".jsonl")
    capture_args = [str(executable), f"--button-{phase}"]
    socket_trace = prefix.with_suffix(".connect")
    with stdout_path.open("wb") as stdout, log_path.open("wb") as stderr:
        client = subprocess.Popen(
            ["strace", "-D", "-qq", "-s", "256", "-e", "trace=connect",
             "-o", str(socket_trace), "--", *capture_args],
            env=env, stdout=stdout, stderr=stderr, start_new_session=True,
        )
        window = None
        try:
            deadline = time.monotonic() + 120
            if protocol == "x11":
                while client.poll() is None and time.monotonic() < deadline and not window:
                    window = mapped_x11_window(env, client.pid)
                    if not window:
                        time.sleep(0.1)
            result = client.wait(timeout=max(0.1, deadline - time.monotonic()))
        finally:
            if client.poll() is None:
                stop_client(client)

    if result != 0:
        raise RuntimeError(f"{protocol}/{phase} exited with status {result}; see {log_path}")
    log = log_path.read_text(errors="replace")
    rendered = stdout_path.read_text(errors="replace")
    if protocol == "wayland":
        window = wayland_toplevel_frame(log)
        # Wayland's protocol logger can interrupt Slint's fragmented stderr writes.
        log = re.sub(r"\[\s*\d+\.\d+\] [^\n]*\n", "", log)
    if not window:
        raise RuntimeError(f"{protocol}/{phase} produced no drawable-window evidence; see {log_path}")
    renderer = SOFTWARE.search(log + "\n" + rendered)
    if not renderer:
        raise RuntimeError(f"{protocol}/{phase} did not report the software renderer; see {log_path}")
    trace = socket_trace.read_text(errors="replace")
    paths = "|".join(re.escape(str(path)) for path in {endpoint, projected})
    connected = re.search(rf'sun_path="({paths})".*\)\s+= 0$', trace, re.MULTILINE)
    if not connected:
        raise RuntimeError(f"{protocol}/{phase} did not connect to {projected}; see {socket_trace}")
    # Keep the comparison records separate from Slint's performance diagnostics.
    stdout_path.write_text("\n".join(line for line in rendered.splitlines() if line.startswith("{")) + "\n")
    print(f"PASS {protocol}/{phase}: {connected[1]}; {window}; {renderer[0]}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("output", type=Path)
    parser.add_argument("executable", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for phase in ("trace", "matrix"):
        capture(args.protocol, phase, args.output, args.executable)


if __name__ == "__main__":
    main()
