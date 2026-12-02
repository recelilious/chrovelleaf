"""Run a numeric fixture on one of the real WSLg display protocols."""

import argparse
import os
from pathlib import Path
import subprocess
import sys


def run(command, env, log):
    with log.open("w", encoding="utf-8") as output:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              text=True, encoding="utf-8", errors="replace", env=env) as child:
            assert child.stdout is not None
            for line in child.stdout:
                print(line, end="", flush=True)
                output.write(line)
            if code := child.wait():
                raise subprocess.CalledProcessError(code, command)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    executable = str(args.executable.resolve(strict=True))
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, TMPDIR=str(output), LC_ALL="C.UTF-8", SLINT_SCALE_FACTOR="1")
    extra = ["--frameless"] if args.protocol == "wayland" else []
    run([sys.executable, "-B", str(root / "linux/smoke.py"), args.protocol, "--", executable, *extra],
        env, output / "protocol.txt")

    env.pop("WAYLAND_SOCKET", None)
    env.pop("DISPLAY" if args.protocol == "wayland" else "WAYLAND_DISPLAY", None)
    run([executable, "--capture", str(output), *extra], env, output / "fixture.txt")


if __name__ == "__main__":
    main()
