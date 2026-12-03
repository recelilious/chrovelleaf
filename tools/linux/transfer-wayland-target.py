#!/usr/bin/env python3
"""Independent GTK Wayland recipient for the outgoing transfer fixture."""

import json
import os
import signal

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk


TEXT = "text/plain;charset=utf-8"
URI_LIST = "text/uri-list"
TITLE = "Chrovelleaf Wayland Drag Target"
COLORS = ((0x42, 0xbc, 0x66), (0x39, 0x79, 0xea), (0xb8, 0x37, 0x39))
WIDTH = 330
HEIGHT = 104


def emit(event, **fields):
    print(json.dumps({"event": event, **fields}, ensure_ascii=False), flush=True)


class Target:
    def __init__(self):
        self.window = Gtk.Window(title=TITLE)
        self.window.set_decorated(False)
        self.window.set_resizable(False)
        self.window.set_default_size(WIDTH, HEIGHT)
        self.area = Gtk.DrawingArea()
        self.area.set_size_request(WIDTH, HEIGHT)
        self.area.connect("draw", self.draw)
        self.window.add(self.area)

        self.hover = None
        self.drop = None
        targets = [Gtk.TargetEntry.new(TEXT, 0, 1), Gtk.TargetEntry.new(URI_LIST, 0, 2)]
        self.window.drag_dest_set(Gtk.DestDefaults(0), targets, Gdk.DragAction.COPY | Gdk.DragAction.MOVE)
        self.window.connect("drag-motion", self.motion)
        self.window.connect("drag-leave", self.leave)
        self.window.connect("drag-drop", self.dropped)
        self.window.connect("drag-data-received", self.received)
        self.window.connect("destroy", self.destroyed)
        self.window.show_all()
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR1, self.close)
        emit("ready", pid=os.getpid(), surface=self.window.get_display().get_name())

    @staticmethod
    def draw(widget, context):
        width = widget.get_allocated_width() / 3
        for index, color in enumerate(COLORS):
            context.set_source_rgb(*(channel / 255 for channel in color))
            context.rectangle(index * width, 0, width, widget.get_allocated_height())
            context.fill()
        return False

    def zone(self, x):
        return ("copy", "move", "reject")[min(2, int(x // (self.window.get_allocated_width() / 3)))]

    def motion(self, _, context, x, _y, time):
        zone = self.zone(x)
        media = sorted(atom.name() for atom in context.list_targets())
        action = {"copy": Gdk.DragAction.COPY, "move": Gdk.DragAction.MOVE}.get(zone, Gdk.DragAction(0))
        if not {TEXT, URI_LIST}.issubset(media) or not context.get_actions() & action:
            action = Gdk.DragAction(0)
        Gdk.drag_status(context, action, time)
        if self.hover != zone:
            self.hover = zone
            emit("hover", zone=zone, media=media, allowed=int(context.get_actions()), action=int(action))
        return True

    def leave(self, *_):
        emit("leave", zone=self.hover)
        self.hover = None

    def dropped(self, widget, context, x, _y, time):
        zone = self.zone(x)
        action = {"copy": Gdk.DragAction.COPY, "move": Gdk.DragAction.MOVE}.get(zone)
        if action is None or context.get_selected_action() != action:
            Gtk.drag_finish(context, False, False, time)
            emit("drop-rejected", zone=zone)
            return True
        self.drop = {"zone": zone, "time": time, "payload": {}}
        emit("drop", zone=zone)
        widget.drag_get_data(context, Gdk.Atom.intern(TEXT, False), time)
        return True

    def received(self, widget, context, _x, _y, selection, info, _time):
        if self.drop is None:
            return
        data = selection.get_data()
        if data is None or selection.get_length() < 0:
            Gtk.drag_finish(context, False, False, self.drop["time"])
            self.drop = None
            emit("data-failed", info=info)
            return
        key = TEXT if info == 1 else URI_LIST
        self.drop["payload"][key] = data.decode("utf-8")
        if info == 1:
            widget.drag_get_data(context, Gdk.Atom.intern(URI_LIST, False), self.drop["time"])
            return
        emit("delivery", zone=self.drop["zone"], payload=self.drop["payload"])
        Gtk.drag_finish(context, True, False, self.drop["time"])
        self.drop = None

    def destroyed(self, _window):
        emit("destroyed")

    def close(self):
        self.window.destroy()
        return GLib.SOURCE_REMOVE


if __name__ == "__main__":
    target = Target()
    Gtk.main()
