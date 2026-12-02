#!/usr/bin/env python3
"""Send real XDND URI-list offers from a GTK3 process to the XWayland example."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
import time

from smoke import session


def sender(directory):
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gdk, Gtk

    window = Gtk.Window(title="Chrovelleaf XDND Fixture")
    window.set_default_size(225, 100)
    surface = Gtk.EventBox()
    surface.add(Gtk.Label(label="Drag the fixture files"))
    window.add(surface)
    surface.drag_source_set(
        Gdk.ModifierType.BUTTON1_MASK, [Gtk.TargetEntry.new("text/uri-list", 0, 0)],
        Gdk.DragAction.COPY,
    )
    uris = [(directory / name).as_uri() for name in ["Sample 文.txt", "Second.txt"]]
    surface.connect("drag-data-get", lambda _, __, selection, *args: selection.set_uris(uris))
    window.connect("destroy", Gtk.main_quit)
    window.show_all()
    Gtk.main()


def wait_for(description, check):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.1)
    raise RuntimeError("Timed out waiting for " + description)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    env, _, _ = session("x11")
    env["GDK_BACKEND"] = "x11"
    args.output.mkdir(parents=True, exist_ok=True)
    env["TRANSFER_FIXTURE_DIR"] = str(args.output.resolve())
    logfile = args.output / "xdnd.log"

    def input_x11(*args):
        return subprocess.run(["xdotool", *args], env=env, text=True, capture_output=True, timeout=3)

    def find_window(title):
        return input_x11("search", "--onlyvisible", "--name", "^" + title + "$").stdout.split()

    def lines():
        return logfile.read_text().splitlines()

    with logfile.open("w", encoding="utf-8") as log:
        destination = subprocess.Popen([args.executable], env=env, text=True, stdout=log, stderr=log)
        source = None
        try:
            target = wait_for("XWayland destination", lambda: find_window("Chrovelleaf Transfer Destination"))[0]
            fixture = wait_for("fixture directory", lambda: next(
                (line.removeprefix("fixtures:") for line in lines() if line.startswith("fixtures:")), None))
            source = subprocess.Popen([sys.executable, __file__, "--source", fixture], env=env, stdout=log, stderr=log)
            origin = wait_for("XWayland source", lambda: find_window("Chrovelleaf XDND Fixture"))[0]
            input_x11("windowmove", target, "220", "210")
            input_x11("windowmove", origin, "940", "210")
            input_x11("windowactivate", origin)
            input_x11("mousemove", "--window", origin, "40", "42", "mousedown", "1")
            try:
                input_x11("mousemove", "--window", origin, "80", "55")
                time.sleep(.2)
                input_x11("mousemove", "--window", target, "80", "70")
                wait_for("native winit hover", lambda: "winit-hover-path" in lines())
            finally:
                input_x11("mouseup", "1")
            expected = {"drop:0:Copy:Path=Sample 文.txt,Path=Second.txt",
                        "drop:0:Copy:Path=Second.txt,Path=Sample 文.txt"}
            wait_for("both paths in the same XDND drop", lambda: expected.intersection(lines()))
            print("XWayland XDND path negotiation and two-file delivery passed.")
        finally:
            for process in [source, destination]:
                if process is not None and process.poll() is None:
                    process.terminate()
                    process.wait(timeout=5)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--source":
        sender(Path(sys.argv[2]))
    else:
        main()
