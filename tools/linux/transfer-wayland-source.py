#!/usr/bin/env python3
"""A GTK 3 Wayland client advertising private fixture text and paths."""

from pathlib import Path
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_foreign("cairo")
from gi.repository import Gdk, Gtk


def main():
    path = Path(sys.argv[1]).resolve()
    first, second = (path / "Sample 文.txt", path / "Second.txt")
    uris = ("# private fixture", first.as_uri(), second.as_uri(), first.as_uri(),
            "https://example.test/ignored", "file://foreign/ignored", "")
    cases = [
        ("copy", "#fa3463", "text/uri-list", Gdk.DragAction.COPY),
        ("text", "#ffb519", "text/plain", Gdk.DragAction.COPY),
        ("move", "#654be0", "text/uri-list", Gdk.DragAction.MOVE),
        ("clipboard", "#39bfee", None, None),
    ]
    window = Gtk.Window(title="Chrovelleaf Wayland Source")
    window.set_default_size(300, 220)
    window.set_decorated(False)
    column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    window.add(column)
    for name, color, mime, action in cases:
        row = Gtk.EventBox()
        swatch = Gtk.DrawingArea()
        swatch.connect("draw", draw_source, color, name)
        row.add(swatch)
        if mime is None:
            row.add_events(Gdk.EventMask.BUTTON_RELEASE_MASK)
            row.connect("button-release-event", copy_to_clipboard)
        else:
            row.drag_source_set(Gdk.ModifierType.BUTTON1_MASK,
                                [Gtk.TargetEntry.new(mime, 0, 0)], action)
            row.connect("drag-begin", lambda _, context, name=name: print(f"gtk-begin:{name}", flush=True))
            row.connect("drag-end", lambda _, context, name=name: print(f"gtk-end:{name}", flush=True))
            row.connect("drag-data-get", lambda _, context, data, info, time, name=name:
                        send(data, name, "\r\n".join(uris)))
        column.pack_start(row, True, True, 0)
    window.connect("destroy", Gtk.main_quit)
    window.show_all()
    print("gtk-source-ready", flush=True)
    Gtk.main()


def draw_source(widget, context, color, name):
    context.set_source_rgb(*(int(color[i:i+2], 16) / 255 for i in (1, 3, 5)))
    context.paint()
    context.set_source_rgb(0, 0, 0)
    context.move_to(14, widget.get_allocated_height() / 2 + 5)
    context.show_text("Set fixture clipboard" if name == "clipboard" else f"Drag {name}")
    return False


def send(data, name, uris):
    payload = uris.encode() if name != "text" else b"private plain text"
    data.set(data.get_target(), 8, payload)
    print(f"gtk-data:{name}", flush=True)


def copy_to_clipboard(*_):
    Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).set_text("Private transfer clipboard", -1)
    print("gtk-clipboard-ready", flush=True)
    return False


if __name__ == "__main__":
    main()
