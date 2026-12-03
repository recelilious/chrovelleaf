#!/usr/bin/env python3
"""Drag with XTEST from a real winit window to a separate native XDND peer."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from Xlib import X, XK, Xatom, display, protocol
from Xlib.ext import xtest
from isolated import server_command, wait_for_server
from smoke import client_environment, session, stop_client


TEXT = "Chrovelleaf XDND 文"
NAMES = ["Sample 文.txt", "Second #100% 文.txt"]
MEDIA = {"UTF8_STRING", "text/plain", "text/plain;charset=utf-8", "text/uri-list"}


def emit(name, **fields):
    print(json.dumps({"event": name, **fields}, ensure_ascii=False), flush=True)


def wait_for(label, read):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if (value := read()) is not None:
            return value
        time.sleep(0.025)
    raise RuntimeError(f"Timed out waiting for {label}")


def place(window, x, y):
    window.configure(x=x, y=y, stack_mode=X.Above)


def center(root, window, x, y):
    point = root.translate_coords(window, x, y)
    return (point.x, point.y)


class Peer:
    def __init__(self):
        self.connection = display.Display()
        self.atom = self.connection.intern_atom
        self.name = self.connection.get_atom_name
        root = self.connection.screen().root
        self.windows = {}
        self.offers = {}
        self.endpoints = []
        self.deferred = {}
        self.selection = self.atom("XdndSelection")
        self.property = self.atom("_CHROVELLEAF_PEER_VALUE")
        self.pair_property = self.atom("_CHROVELLEAF_PEER_PAIR")
        for zone, y, color in (("accept", 160, 0x378460), ("reject", 330, 0x92392f)):
            window = root.create_window(
                470, y, 195, 105, 0, X.CopyFromParent, X.InputOutput,
                background_pixel=color, override_redirect=1,
            )
            window.change_property(self.atom("XdndAware"), Xatom.ATOM, 32, [5])
            window.set_wm_name(f"Chrovelleaf X11 XDND {zone}")
            window.map()
            self.windows[zone] = window
        self.connection.sync()
        emit("ready", pid=os.getpid(), windows={zone: win.id for zone, win in self.windows.items()})

    def reply(self, source, name, values):
        source.send_event(protocol.event.ClientMessage(
            window=source, client_type=self.atom(name), data=(32, values),
        ))
        self.connection.flush()

    def message(self, event):
        window = event.window
        xid, flags, position, timestamp, action = event.data[1]
        kind = self.name(event.client_type)
        zone = next(zone for zone, candidate in self.windows.items() if candidate == window)
        source = self.connection.create_resource_object("window", xid)
        if kind == "XdndEnter":
            offered = [position, timestamp, action]
            if flags & 1:
                offered = source.get_full_property(self.atom("XdndTypeList"), Xatom.ATOM).value
            operations = source.get_full_property(self.atom("XdndActionList"), Xatom.ATOM).value
            assert self.connection.get_selection_owner(self.selection).id == xid
            if xid not in self.endpoints:
                self.endpoints.append(xid)
            self.offers[window.id] = {"source": source, "zone": zone}
            emit("enter", zone=zone, source=xid, recipient=window.id, version=flags >> 24,
                 media=sorted(self.name(atom) for atom in offered if atom),
                 operations=[self.name(atom) for atom in operations])
            if zone == "accept" and self.deferred.get(xid, False):
                self.deferred[xid] = False
                emit("stale-status", zone=zone, source=xid)
                self.reply(source, "XdndStatus", [window.id, 0, 0, 0, 0])
        elif kind == "XdndLeave":
            assert self.offers.pop(window.id)["source"] == source
            emit("leave", zone=zone, source=xid)
        elif kind == "XdndPosition":
            offer = self.offers[window.id]
            assert offer["source"] == source
            deferred = zone == "accept" and len(self.endpoints) == 3 and not offer.get("position_seen")
            # Delay the first answer for the third gesture until the same window is entered
            # again. A reply from the old position must not apply to the new visit.
            if deferred and xid not in self.deferred:
                self.deferred[xid] = True
            else:
                deferred = False
            offer["position_seen"] = True
            accepted = zone == "accept" and not deferred
            reply = self.atom("XdndActionCopy") if accepted else 0
            emit("position", zone=zone, source=xid, requested=self.name(action),
                 accepted=self.name(reply) if reply else None,
                 point=[position >> 16, position & 0xffff], timestamp=timestamp, deferred=deferred)
            if not deferred:
                self.reply(source, "XdndStatus", [window.id, int(accepted), 0, 0, reply])
        elif kind == "XdndDrop":
            offer = self.offers[window.id]
            assert offer["source"] == source and zone == "accept" and position
            offer["timestamp"] = position
            offer["targets_to_read"] = iter(("TARGETS", "TIMESTAMP", "UTF8_STRING", "text/uri-list", "MULTIPLE", "DELETE"))
            offer["values"] = {}
            emit("drop", zone=zone, source=xid)
            self.convert(window, offer)

    def convert(self, window, offer):
        if name := next(offer["targets_to_read"], None):
            if name == "MULTIPLE":
                window.change_property(self.property, self.atom("ATOM_PAIR"), 32,
                                       [self.atom("text/plain"), self.pair_property, self.atom("DELETE"),
                                        self.atom("_CHROVELLEAF_PEER_MISSING")])
            window.convert_selection(self.selection, self.atom(name), self.property, offer["timestamp"])
            self.connection.flush()
            return
        source = offer["source"]
        emit("delivery", source=source.id, zone=offer["zone"], **offer["values"])
        self.reply(source, "XdndFinished", [window.id, 1, self.atom("XdndActionCopy"), 0, 0])
        del self.offers[window.id]

    def received(self, event):
        window = event.requestor
        offer = self.offers[window.id]
        kind = self.name(event.target)
        if kind == "DELETE":
            assert event.property == X.NONE
            offer["values"]["delete"] = "refused"
        else:
            assert event.property == self.property
            data = window.get_full_property(self.property, X.AnyPropertyType)
            if kind == "TARGETS":
                assert data.property_type == Xatom.ATOM
                offer["values"]["targets"] = sorted(self.name(atom) for atom in data.value)
            elif kind == "TIMESTAMP":
                assert data.property_type == Xatom.INTEGER
                offer["values"]["timestamp"] = int(data.value[0])
            elif kind == "MULTIPLE":
                assert data.property_type == self.atom("ATOM_PAIR") and data.value[2] == X.NONE
                text = window.get_full_property(self.pair_property, self.atom("text/plain"))
                offer["values"]["multiple_text"] = text.value.decode("utf-8")
                window.delete_property(self.pair_property)
            else:
                assert data.property_type == event.target
                offer["values"][kind] = data.value.decode("utf-8")
            window.delete_property(self.property)
        self.convert(window, offer)

    def run(self):
        while True:
            event = self.connection.next_event()
            if event.type == X.ClientMessage:
                self.message(event)
            elif event.type == X.SelectionNotify:
                self.received(event)


def run_check(args, env, socket, projected=None, server_pid=None):
    output = args.output.resolve()
    env.update(TRANSFER_FIXTURE_DIR=str(output), SLINT_SCALE_FACTOR="1")
    connection = display.Display(env["DISPLAY"])
    root = connection.screen().root
    extensions = connection.list_extensions()
    assert connection.has_extension("XTEST")
    assert ("XWAYLAND" in extensions) == (args.server == "wslg"), extensions
    display_info = subprocess.check_output(["xdpyinfo", "-display", env["DISPLAY"]], text=True)
    (output / "server.txt").write_text(display_info)
    with args.executable.open("rb") as executable:
        receipt = {
            "server": args.server, "display": env["DISPLAY"], "socket": str(socket) if socket else None,
            "projected_socket": str(projected) if projected else None, "root": root.id,
            "server_pid": server_pid,
            "binary_sha256": hashlib.file_digest(executable, "sha256").hexdigest(),
        }
    source_log = output / "source.log"
    peer_log = output / "peer.jsonl"
    children = []

    def source_lines():
        return source_log.read_text().splitlines()

    def peer_events():
        lines = peer_log.read_text().splitlines(keepends=True)
        return [json.loads(line) for line in lines if line.endswith("\n")]

    def event_after(offset, kind, zone=None):
        return wait_for(f"peer {kind} {zone or ''}", lambda: next(
            (row for row in peer_events()[offset:] if row["event"] == kind and
             (zone is None or row.get("zone") == zone)), None))

    def source_line(prefix):
        return wait_for(prefix, lambda: next((line.removeprefix(prefix)
                                             for line in source_lines() if line.startswith(prefix)), None))

    def move(point):
        xtest.fake_input(connection, X.MotionNotify, x=point[0], y=point[1])
        connection.sync()
        observed = root.query_pointer()
        assert (observed.root_x, observed.root_y) == point, (point, observed)

    def button(event):
        xtest.fake_input(connection, event, detail=1)
        connection.sync()

    def escape():
        key = connection.keysym_to_keycode(XK.string_to_keysym("Escape"))
        xtest.fake_input(connection, X.KeyPress, detail=key)
        xtest.fake_input(connection, X.KeyRelease, detail=key)
        connection.sync()

    try:
        with source_log.open("w") as log, peer_log.open("w") as peer_output, (output / "peer.stderr").open("w") as errors:
            source = subprocess.Popen([str(args.executable.resolve()), "--x11-drag-source"],
                                      env=env, stdout=log, stderr=log)
            children.append(source)
            peer = subprocess.Popen([sys.executable, "-B", __file__, "--peer"], env=env,
                                    stdout=peer_output, stderr=errors)
            children.append(peer)
        source_ready = source_line("xdnd-ready:")
        source_fields = dict(part.split("=") for part in source_ready.split(":"))
        assert int(source_fields["pid"]) == source.pid
        fixtures = Path(source_line("xdnd-fixtures:"))
        source_window = connection.create_resource_object("window", int(source_fields["xid"]))
        wait_for("mapped winit window", lambda: True if source_window.get_attributes().map_state == X.IsViewable else None)
        window_pid = source_window.get_full_property(connection.intern_atom("_NET_WM_PID"), Xatom.CARDINAL)
        assert window_pid is not None and list(window_pid.value) == [source.pid]
        peer_ready = event_after(0, "ready")
        assert peer_ready["pid"] == peer.pid != source.pid
        wins = {zone: connection.create_resource_object("window", xid) for zone, xid in peer_ready["windows"].items()}
        assert source_window.id not in peer_ready["windows"].values()
        assert all(win.get_attributes().map_state == X.IsViewable for win in wins.values())
        place(source_window, 100, 150)
        for zone, y in (("accept", 160), ("reject", 330)):
            place(wins[zone], 470, y)
        source_window.set_input_focus(X.RevertToParent, X.CurrentTime)
        connection.sync()
        points = {zone: center(root, win, 75, 45) for zone, win in wins.items()}
        points["outside"] = (380, 480)
        start = center(root, source_window, 45, 34)
        threshold = center(root, source_window, 62, 34)
        selection = connection.intern_atom("XdndSelection")
        primary = connection.get_selection_owner(Xatom.PRIMARY)
        clipboard = connection.get_selection_owner(connection.intern_atom("CLIPBOARD"))
        endpoints = []
        outcomes = []

        def begin():
            previous = source_lines().count("xdnd-start")
            move(start)
            button(X.ButtonPress)
            move(threshold)
            wait_for("drag initiation", lambda: True if source_lines().count("xdnd-start") == previous + 1 else None)
            holder = connection.get_selection_owner(selection)
            assert holder and holder.id != source_window.id and holder.id not in endpoints
            endpoints.append(holder.id)

        def enter(zone, deferred=False):
            offset = len(peer_events())
            move(points[zone])
            entered = event_after(offset, "enter", zone)
            position = event_after(offset, "position", zone)
            assert entered["source"] == endpoints[-1] == position["source"]
            assert entered["version"] == 5 and set(entered["media"]) == MEDIA
            assert entered["operations"] == ["XdndActionMove", "XdndActionCopy", "XdndActionLink"]
            assert position["requested"] == "XdndActionMove"
            assert position["deferred"] == deferred
            assert position["accepted"] == ("XdndActionCopy" if zone == "accept" and not deferred else None)
            assert position["point"] == list(points[zone]) and position["timestamp"] != X.CurrentTime
            return offset

        def finish(expected):
            button(X.ButtonRelease)
            outcomes.append("xdnd-result:" + expected)
            wait_for(expected, lambda: True if sum(row.startswith("xdnd-result:") for row in source_lines())
                     >= len(outcomes) else None)
            assert [row for row in source_lines() if row.startswith("xdnd-result:")] == outcomes
            assert connection.get_selection_owner(selection) == X.NONE
            assert connection.get_selection_owner(Xatom.PRIMARY) == primary
            assert connection.get_selection_owner(connection.intern_atom("CLIPBOARD")) == clipboard

        begin()
        offset = enter("accept")
        finish("Dropped(Copy)")
        delivery = event_after(offset, "delivery", "accept")
        position = event_after(offset, "position", "accept")
        assert delivery["timestamp"] == position["timestamp"]
        assert set(delivery["targets"]) == MEDIA | {"TARGETS", "TIMESTAMP", "MULTIPLE"}
        assert delivery["UTF8_STRING"] == delivery["multiple_text"] == TEXT and delivery["delete"] == "refused"
        assert delivery["text/uri-list"] == "".join((fixtures / name).as_uri() + "\r\n" for name in NAMES)
        assert all((fixtures / name).is_file() for name in NAMES)

        begin()
        offset = enter("reject")
        finish("Rejected")
        event_after(offset, "leave", "reject")

        begin()
        accept = enter("accept", deferred=True)
        reject = enter("reject")
        event_after(accept, "leave", "accept")
        reentry = enter("accept")
        event_after(reentry, "stale-status", "accept")
        event_after(reject, "leave", "reject")
        finish("Dropped(Copy)")
        event_after(reentry, "delivery", "accept")

        begin()
        offset = enter("accept")
        move(points["outside"])
        event_after(offset, "leave", "accept")
        finish("Left")

        begin()
        offset = enter("accept")
        escape()
        event_after(offset, "leave", "accept")
        finish("Cancelled")

        begin()
        offset = enter("accept")
        finish("Dropped(Copy)")
        repeated = event_after(offset, "delivery", "accept")
        assert repeated["UTF8_STRING"] == TEXT and repeated["text/uri-list"] == delivery["text/uri-list"]

        seen = peer_events()
        for expected_event in ("drop", "delivery"):
            assert [row["source"] for row in seen if row["event"] == expected_event] == [
                endpoints[0], endpoints[2], endpoints[-1],
            ]
        receipt.update(source_pid=source.pid, source_window=source_window.id, peer_pid=peer.pid,
                       peer_windows=peer_ready["windows"], endpoints=endpoints, outcomes=outcomes)
        (output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
        print(f"Native XDND {args.server} passed: Copy, rejection, leave/re-entry, Escape and a new Copy.")
    finally:
        button(X.ButtonRelease)
        connection.close()
        for child in children:
            child.terminate()
            try:
                child.wait(timeout=4)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=4)


def main():
    if sys.argv[1:] == ["--peer"]:
        Peer().run()
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("server", choices=("xvfb", "wslg"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output = args.output.resolve()
    if args.server == "wslg":
        args.output.mkdir(parents=True, exist_ok=False)
        run_check(args, *session("x11"))
        return
    scope = os.readlink("/proc/self/ns/mnt")
    if args.parent_mount is None:
        if args.output.is_relative_to("/tmp") or args.executable.resolve().is_relative_to("/tmp"):
            parser.error("put the executable and logs outside the private /tmp mount")
        os.execvp("bwrap", [
            "bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
            "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
            "--perms", "1777", "--dir", "/tmp/.X11-unix", "--",
            sys.executable, "-B", str(Path(__file__).resolve()), "--parent-mount", scope, *sys.argv[1:],
        ])
    if scope == args.parent_mount or not Path("/tmp").is_mount():
        raise RuntimeError("Xvfb requires a private /tmp and display socket")
    args.output.mkdir(parents=True, exist_ok=False)
    env = os.environ.copy()
    env.pop("DBUS_SESSION_BUS_ADDRESS", None)
    env.pop("AT_SPI_BUS_ADDRESS", None)
    with tempfile.TemporaryDirectory(prefix="cl-xdnd-", dir="/tmp") as directory:
        env["XDG_RUNTIME_DIR"] = directory
        socket, command = server_command("x11", env, Path(directory))
        logfile = args.output / "xvfb.log"
        with logfile.open("wb") as log:
            server = subprocess.Popen(command, env=env, stdout=log, stderr=log, start_new_session=True)
            try:
                identity = wait_for_server("x11", server, socket, logfile, env)
                print(f"Server: {identity}", flush=True)
                run_check(args, client_environment("x11", env), socket, server_pid=server.pid)
            finally:
                stop_client(server)


if __name__ == "__main__":
    main()
