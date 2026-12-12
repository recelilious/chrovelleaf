#!/usr/bin/env python3
"""GTK 3 X11 drag source for the native XDND consumer comparison."""

import os
from pathlib import Path
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gtk

FIXTURE_NAMES = ("Sample 文.txt", "Second.txt")
UNICODE = "GTK 文 🧪 e\u0301\r\nsecond\n".encode()
SOURCE_TITLE = "Chrovelleaf external GTK X11 source"
CASES = (
    ("unicode", ("text/plain;charset=utf-8",)),
    ("empty", ("text/plain",)),
    ("mixed", ("text/plain;charset=utf-8", "text/uri-list")),
)


def main():
    fixture = Path(sys.argv[1]).resolve(strict=True)
    uris = ("\r\n".join((fixture / name).as_uri() for name in FIXTURE_NAMES) + "\r\n").encode()
    window = Gtk.Window(title=SOURCE_TITLE)
    window.connect("destroy", lambda _: Gtk.main_quit())
    window.set_decorated(False)
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    window.add(box)

    def supply(_widget, _context, selection, _info, _timestamp, kind):
        target = selection.get_target()
        mime = target.name()
        if mime == "text/uri-list":
            data = uris
        else:
            data = b"" if kind == "empty" else UNICODE
        selection.set(target, 8, data)
        print("data", kind, mime, data.hex(), flush=True)

    def drag_end(_widget, context, kind):
        print("end", kind, int(context.get_selected_action()), flush=True)

    def drag_failed(_widget, _context, error, kind):
        print("failed", kind, error.value_nick, flush=True)
        return False

    for kind, mimes in CASES:
        row = Gtk.EventBox()
        row.add(Gtk.Label(label=kind))
        row.set_size_request(220, 44)
        targets = [Gtk.TargetEntry.new(mime, 0, index) for index, mime in enumerate(mimes)]
        row.drag_source_set(Gdk.ModifierType.BUTTON1_MASK, targets, Gdk.DragAction.COPY)
        row.connect("drag-data-get", supply, kind)
        row.connect("drag-end", drag_end, kind)
        row.connect("drag-begin", lambda _, _context, k=kind: print("begin", k, flush=True))
        row.connect("drag-failed", drag_failed, kind)
        box.pack_start(row, False, False, 0)

    window.show_all()
    assert Gdk.Display.get_default().__gtype__.name == "GdkX11Display"
    print("ready", os.getpid(), flush=True)
    Gtk.main()


if __name__ == "__main__":
    main()
