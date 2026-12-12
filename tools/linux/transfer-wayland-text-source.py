#!/usr/bin/env python3
"""Offer synthetic UTF-8 text and local paths from an independent GTK Wayland client."""

import os
from pathlib import Path
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_foreign("cairo")
from gi.repository import Gdk, Gtk


UTF8 = "text/plain;charset=utf-8"
PLAIN = "text/plain"
FILES = "text/uri-list"
PAYLOAD = "Wayland 文 🧪 e\u0301\r\nnext\nlast\r".encode()
NAMES = ("Sample 文.txt", "Second.txt")
TITLE = "Chrovelleaf UTF-8 Wayland Source"
WIDTH, ROW_HEIGHT = 280, 44
ROWS = {
    "plain": ("#ffb519", (PLAIN,), "COPY"),
    "utf8": ("#fa3463", (UTF8,), "COPY"),
    "empty": ("#62b72e", (PLAIN,), "COPY"),
    "mixed": ("#654be0", (UTF8, PLAIN, FILES), "COPY"),
    "files": ("#39bfee", (FILES,), "COPY"),
    "decline": ("#cc7785", (UTF8,), "COPY"),
    "move": ("#947a4b", (UTF8,), "MOVE"),
}


def send(_widget, _context, data, _info, _time, name, payloads):
    mime = data.get_target().name()
    payload = payloads[mime]
    data.set(data.get_target(), 8, payload)
    print(f"gtk-data:{name}:{mime}:{payload.hex()}", flush=True)


def draw(widget, context, color, name):
    context.set_source_rgb(*(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)))
    context.paint()
    context.set_source_rgb(0, 0, 0)
    context.move_to(14, widget.get_allocated_height() / 2 + 5)
    context.show_text(f"Drag {name}")
    return False


def failed(_widget, _context, reason, name):
    print(f"gtk-fail:{name}:{reason.value_nick}", flush=True)
    return False


def main():
    root = Path(sys.argv[1]).resolve(strict=True)
    first, second = (root / name for name in NAMES)
    uris = ("# private fixture", first.as_uri(), second.as_uri(), first.as_uri(), "file://foreign/ignored", "")
    window = Gtk.Window(title=TITLE)
    window.set_default_size(WIDTH, len(ROWS) * ROW_HEIGHT)
    window.set_decorated(False)
    column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    window.add(column)
    for name, (color, mimes, action) in ROWS.items():
        row = Gtk.EventBox()
        swatch = Gtk.DrawingArea()
        swatch.set_size_request(WIDTH, ROW_HEIGHT)
        swatch.connect("draw", draw, color, name)
        row.add(swatch)
        payloads = {mime: PAYLOAD for mime in mimes}
        if FILES in mimes:
            payloads[FILES] = "\r\n".join(uris).encode()
        if name == "mixed":
            payloads[PLAIN] = b"the unselected representation"
        if name == "empty":
            payloads[PLAIN] = b""
        if name == "decline":
            payloads[UTF8] = b"decline this sample"
        row.drag_source_set(Gdk.ModifierType.BUTTON1_MASK,
                            [Gtk.TargetEntry.new(mime, 0, i) for i, mime in enumerate(mimes)],
                            getattr(Gdk.DragAction, action))
        row.connect("drag-begin", lambda _, _context, name=name: print(f"gtk-begin:{name}", flush=True))
        row.connect("drag-end", lambda _, _context, name=name: print(f"gtk-end:{name}", flush=True))
        row.connect("drag-failed", failed, name)
        row.connect("drag-data-get", send, name, payloads)
        column.pack_start(row, False, False, 0)
    window.connect("destroy", Gtk.main_quit)
    window.show_all()
    wayland = Gdk.Display.get_default()
    assert wayland.__gtype__.name == "GdkWaylandDisplay", wayland.__gtype__.name
    print(f"gtk-source-ready:{os.getpid()}:{wayland.get_name()}", flush=True)
    Gtk.main()


if __name__ == "__main__":
    main()
