#!/usr/bin/env python3
"""Drag with XTEST from a real winit window to a separate native XDND peer."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

from Xlib import X, XK, Xatom, display, error, protocol
from Xlib.ext import xtest
from isolated import server_command, wait_for_server
from smoke import client_environment, session, stop_client


TEXT = "Chrovelleaf XDND 文"
NAMES = ["Sample 文.txt", "Second #100% 文.txt"]
MEDIA = {"UTF8_STRING", "text/plain", "text/plain;charset=utf-8", "text/uri-list"}
MODES = ("standard", "move", "link-proxy", "destroy-target", "status-timeout", "finish-timeout", "rail-cancel",
         "file-manager")
SOURCE_TITLE = "Chrovelleaf Native Drag Source"


def title(role):
    return SOURCE_TITLE if role == "source" else f"Chrovelleaf X11 XDND {role}"


def emit(name, **fields):
    print(json.dumps({"event": name, **fields}, ensure_ascii=False), flush=True)


def wait_for(label, read, seconds=6):
    deadline = time.monotonic() + seconds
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


def file_manager_window(connection, root, manager, directory, executable):
    wm_clients = root.get_full_property(connection.intern_atom("_NET_CLIENT_LIST"), Xatom.WINDOW)
    windows = [(window, 0) for window in root.query_tree().children]
    if wm_clients is not None:
        windows.extend((connection.create_resource_object("window", int(xid)), 0) for xid in wm_clients.value)
    seen = set()
    while windows:
        window, depth = windows.pop()
        if window.id in seen:
            continue
        seen.add(window.id)
        try:
            pid = window.get_full_property(connection.intern_atom("_NET_WM_PID"), Xatom.CARDINAL)
            if pid is not None:
                owner = int(pid.value[0])
                if (os.getpgid(owner) == manager.pid and
                        Path(f"/proc/{owner}/exe").resolve(strict=True) == executable):
                    title = window.get_full_property(connection.intern_atom("_NET_WM_NAME"),
                                                     connection.intern_atom("UTF8_STRING"))
                    label = title.value.decode() if title is not None else (window.get_wm_name() or "")
                    if directory.name in label and window.get_attributes().map_state == X.IsViewable:
                        return window, owner
            if depth < 3:
                windows.extend((child, depth + 1) for child in window.query_tree().children)
        except (OSError, error.BadWindow):
            pass
    return None


def relocate_manager_services(manager_root, data_home):
    services = Path(data_home) / "dbus-1/services"
    services.mkdir(parents=True)
    for name in ("org.xfce.Xfconf.service", "org.freedesktop.thumbnails.Thumbnailer1.service"):
        package_service = manager_root / "usr/share/dbus-1/services" / name
        if package_service.is_file():
            lines = package_service.read_text().splitlines()
            isolated = [f"Exec={manager_root}/{line.removeprefix('Exec=/')}"
                        if line.startswith("Exec=/") else line for line in lines]
            (services / name).write_text("\n".join(isolated) + "\n")


class Peer:
    def __init__(self, mode, projected):
        self.connection = display.Display()
        self.atom = self.connection.intern_atom
        self.name = self.connection.get_atom_name
        root = self.connection.screen().root
        self.root = root
        self.mode = mode
        self.action = {"move": "Move", "link-proxy": "Link"}.get(mode, "Copy")
        self.proxy = None
        self.windows = {}
        self.offers = {}
        self.endpoints = []
        self.deferred = {}
        self.selection = self.atom("XdndSelection")
        self.property = self.atom("_CHROVELLEAF_PEER_VALUE")
        self.pair_property = self.atom("_CHROVELLEAF_PEER_PAIR")
        zones = [("accept", 160, 0x378460), ("reject", 330, 0x92392f)]
        if projected:
            zones.append(("outside", 500, 0x525252))
        for zone, y, color in zones:
            width = {"accept": 180, "reject": 315, "outside": 380}[zone] if projected else 195
            window = root.create_window(
                470, y, width, 105, 0, X.CopyFromParent, X.InputOutput,
                background_pixel=color, override_redirect=int(not projected),
            )
            route = window
            if zone == "accept" and mode == "link-proxy":
                proxy = root.create_window(0, 0, 1, 1, 0, 0, X.InputOnly)
                prop = self.atom("XdndProxy")
                window.change_property(prop, Xatom.WINDOW, 32, [proxy.id])
                proxy.change_property(prop, Xatom.WINDOW, 32, [proxy.id])
                self.proxy = route = proxy
            if zone != "outside":
                route.change_property(self.atom("XdndAware"), Xatom.ATOM, 32, [5])
            window.set_wm_name(title(zone))
            route_name = self.atom("_NET_WM_NAME")
            window.change_property(route_name, self.atom("UTF8_STRING"), 8, title(zone).encode())
            window.set_wm_class("chrovelleaf-xdnd-peer", "ChrovelleafX11")
            window.change_property(self.atom("_NET_WM_PID"), Xatom.CARDINAL, 32, [os.getpid()])
            window.map()
            self.windows[zone] = window
        self.connection.sync()
        emit("ready", pid=os.getpid(), windows={zone: win.id for zone, win in self.windows.items()},
             proxy=self.proxy.id if self.proxy else None)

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
            first_position = not offer.get("position_seen")
            deferred = self.mode == "standard" and zone == "accept" and len(self.endpoints) == 3 and first_position
            # Delay the first answer for the third gesture until the same window is entered
            # again. A reply from the old position must not apply to the new visit.
            if deferred and xid not in self.deferred:
                self.deferred[xid] = True
            else:
                deferred = False
            offer["position_seen"] = True
            accepted = zone == "accept" and not deferred and self.mode != "status-timeout"
            reply = self.atom("XdndAction" + self.action) if accepted else 0
            emit("position", zone=zone, source=xid, requested=self.name(action),
                 accepted=self.name(reply) if reply else None,
                 point=[position >> 16, position & 0xffff], timestamp=timestamp, deferred=deferred)
            if not deferred and self.mode != "status-timeout":
                self.reply(source, "XdndStatus", [window.id, int(accepted), 0, 0, reply])
            if zone == "accept" and first_position:
                if self.mode == "destroy-target":
                    del self.offers[window.id]
                    window.destroy()
                    self.connection.sync()
                    emit("target-destroyed", zone=zone, recipient=window.id)
                if self.mode == "move":
                    self.destroy_requestor(timestamp, zone)
        elif kind == "XdndDrop":
            offer = self.offers[window.id]
            assert offer["source"] == source and zone == "accept" and position
            offer["timestamp"] = position
            offer["targets_to_read"] = iter(("TARGETS", "TIMESTAMP", "UTF8_STRING", "text/uri-list", "MULTIPLE", "DELETE"))
            offer["values"] = {}
            emit("drop", zone=zone, source=xid)
            self.convert(window, offer)

    def destroy_requestor(self, timestamp, zone):
        window = self.root.create_window(0, 0, 1, 1, 0, 0, X.InputOnly)
        window.convert_selection(self.selection, self.atom("TARGETS"), self.property, timestamp)
        window.destroy()
        self.connection.sync()
        emit("requestor-destroyed", zone=zone, requestor=window.id)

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
        emit("delivery", source=source.id, zone=offer["zone"], action=self.action, **offer["values"])
        if self.mode != "finish-timeout":
            self.reply(source, "XdndFinished", [window.id, 1, self.atom("XdndAction" + self.action), 0, 0])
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
            "server": args.server, "mode": args.mode, "display": env["DISPLAY"], "socket": str(socket),
            "projected_socket": str(projected) if projected else None, "root": root.id,
            "input": "XWarpPointer and XTEST with guarded Win32 RAIL focus" if projected else "XTEST",
            "server_pid": server_pid,
            "binary_sha256": hashlib.file_digest(executable, "sha256").hexdigest(),
        }
    source_log = output / "source.log"
    peer_log = output / "peer.jsonl"
    children = []
    manager = None
    manager_sandbox = None
    manager_destination = None
    manager_action = args.file_manager_action
    modifiers = []
    pressed = False
    rail_handle = None
    if projected:
        powershell = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
        helper = Path(__file__).resolve().with_name("xdnd-rail-input.ps1")
        helper_path = subprocess.check_output(["wslpath", "-w", helper], text=True).strip()

        def rail(operation, *arguments):
            return subprocess.check_output(
                [powershell, "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
                 "-ExecutionPolicy", "Bypass", "-File", helper_path, "-Operation", operation, *arguments],
                text=True, timeout=8,
            ).splitlines()

        baseline = set(rail("list", "-Title", SOURCE_TITLE))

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

    def move(role, x, y):
        window = wins[role]
        if projected:
            window.warp_pointer(x, y)
            connection.sync()

            def reached():
                observed = window.query_pointer()
                if abs(observed.win_x - x) <= 3 and abs(observed.win_y - y) <= 3:
                    return observed.root_x, observed.root_y
                return None

            return wait_for(f"projected pointer in {role} at ({x}, {y})", reached)
        point = center(root, window, x, y)
        xtest.fake_input(connection, X.MotionNotify, x=point[0], y=point[1])
        connection.sync()
        observed = root.query_pointer()
        assert (observed.root_x, observed.root_y) == point, (point, observed)
        return point

    def button(event):
        nonlocal pressed
        xtest.fake_input(connection, event, detail=1)
        connection.sync()
        pressed = event == X.ButtonPress

    def escape():
        source_window.set_input_focus(X.RevertToParent, X.CurrentTime)
        assert connection.get_input_focus().focus == source_window
        if rail_handle is not None:
            receipt["escape_input"] = rail("escape", "-Window", rail_handle)
            return
        key = connection.keysym_to_keycode(XK.string_to_keysym("Escape"))
        xtest.fake_input(connection, X.KeyPress, detail=key)
        try:
            connection.sync()
        finally:
            xtest.fake_input(connection, X.KeyRelease, detail=key)
            connection.sync()
        receipt["escape_attempts"] = 1

    try:
        if args.mode == "file-manager" and manager_action != "Copy":
            manager_sandbox = tempfile.TemporaryDirectory(prefix="chrovelleaf-thunar-327-",
                                                         dir=args.file_manager_destination_root)
            env["TRANSFER_FIXTURE_DIR"] = manager_sandbox.name
        with source_log.open("w") as log:
            source_flags = {"move": ["--move-fixtures"], "link-proxy": ["--prefer-link"],
                            "file-manager": {"Copy": ["--prefer-copy"], "Move": [],
                                             "Link": ["--prefer-link"]}[manager_action]}.get(args.mode, [])
            source = subprocess.Popen([str(args.executable.resolve()), "--x11-drag-source", *source_flags],
                                      env=env, stdout=log, stderr=log)
            children.append(source)
        source_pid, source_xid = source_line("xdnd-ready:").split(":")
        assert int(source_pid.removeprefix("pid=")) == source.pid
        if projected:
            def unique_projection():
                new = set(rail("list", "-Title", SOURCE_TITLE)) - baseline
                if len(new) == 1:
                    return new.pop()
                return None

            rail_handle = wait_for("unique source RAIL projection", unique_projection)
            receipt["source_rail_hwnd"] = rail_handle
        fixtures = Path(source_line("xdnd-fixtures:"))
        if manager_sandbox is not None:
            assert fixtures.resolve().is_relative_to(manager_sandbox.name), fixtures
        source_window = connection.create_resource_object("window", int(source_xid.removeprefix("xid=")))
        wait_for("mapped winit window", lambda: True if source_window.get_attributes().map_state == X.IsViewable else None)
        window_pid = source_window.get_full_property(connection.intern_atom("_NET_WM_PID"), Xatom.CARDINAL)
        assert window_pid is not None and list(window_pid.value) == [source.pid]
        if args.mode == "file-manager":
            executable = Path(shutil.which(args.file_manager) or args.file_manager).resolve(strict=True)
            manager_destination = tempfile.TemporaryDirectory(
                prefix="chrovelleaf-thunar-target-",
                dir=manager_sandbox.name if manager_sandbox else args.file_manager_destination_root)
            destination = Path(manager_destination.name)
            manager_env = dict(env, GDK_BACKEND="x11", GIO_USE_VFS="local", NO_AT_BRIDGE="1")
            if args.file_manager_root is not None:
                manager_root = args.file_manager_root.resolve(strict=True)
                manager_env["LD_LIBRARY_PATH"] = str(manager_root / "usr/lib64")
                manager_env["XDG_DATA_DIRS"] = f"{manager_root / 'usr/share'}:/usr/local/share:/usr/share"
            for key in ("XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME"):
                directory = output / key.lower()
                directory.mkdir()
                manager_env[key] = str(directory)
            if args.file_manager_root is not None:
                relocate_manager_services(manager_root, manager_env["XDG_DATA_HOME"])
            with (output / "file-manager.log").open("w") as log:
                manager = subprocess.Popen(["dbus-run-session", "--", str(executable), str(destination)],
                                           env=manager_env, stdout=log, stderr=log, start_new_session=True)
            window, owner = wait_for("the independent X11 file manager window", lambda:
                                     file_manager_window(connection, root, manager, destination, executable),
                                     seconds=25)
            peer_ready = {"pid": owner, "windows": {"accept": window.id}, "proxy": None}
            receipt["file_manager"] = {"executable": executable.name, "wm_class": window.get_wm_class(),
                                       "source_device": fixtures.stat().st_dev,
                                       "destination_device": destination.stat().st_dev}
            identity = {"pid": owner, "window": window.id, "executable": executable.name,
                        "wm_class": window.get_wm_class()}
            (output / "file-manager-identity.json").write_text(json.dumps(identity) + "\n")
        else:
            with peer_log.open("w") as peer_output, (output / "peer.stderr").open("w") as errors:
                peer = subprocess.Popen([sys.executable, "-B", __file__, "--peer", args.mode, args.server], env=env,
                                        stdout=peer_output, stderr=errors)
                children.append(peer)
            peer_ready = event_after(0, "ready")
            assert peer_ready["pid"] == peer.pid
        assert peer_ready["pid"] != source.pid
        wins = {zone: connection.create_resource_object("window", xid) for zone, xid in peer_ready["windows"].items()}
        assert source_window.id not in peer_ready["windows"].values()
        assert all(win.get_attributes().map_state == X.IsViewable for win in wins.values())
        wins["source"] = source_window
        place(source_window, 100, 150)
        place(wins["accept"], 470, 160)
        if "reject" in wins:
            place(wins["reject"], 470, 330)
        if "outside" in wins:
            place(wins["outside"], 100, 330)
        else:
            wins["outside"] = root
        source_window.set_input_focus(X.RevertToParent, X.CurrentTime)
        connection.sync()
        selection = connection.intern_atom("XdndSelection")
        primary = connection.get_selection_owner(Xatom.PRIMARY)
        clipboard = connection.get_selection_owner(connection.intern_atom("CLIPBOARD"))
        endpoints = []
        outcomes = []
        cleanup = []
        requested = "Link" if args.mode == "link-proxy" else "Move"
        accepted = {"move": "Move", "link-proxy": "Link", "status-timeout": None}.get(args.mode, "Copy")

        def begin():
            previous = source_lines().count("xdnd-start")
            if rail_handle is not None:
                rail("focus", "-Window", rail_handle)
                source_window.set_input_focus(X.RevertToParent, X.CurrentTime)
                if args.file_manager_rail_pointer:
                    area = source_window.get_geometry()
                    point = rail("point", "-Window", rail_handle, "-X", "45", "-Y", "34",
                                 "-Width", str(area.width), "-Height", str(area.height))
                    receipt.setdefault("source_pointer", []).extend(point)
                    emit("source-pointer", observation=point)
            move("source", 45, 34)
            button(X.ButtonPress)
            wait_for("pressed primary button at the source", lambda:
                     True if root.query_pointer().mask & X.Button1Mask else None)
            if projected:
                time.sleep(.06)
            move("source", 62, 34)
            wait_for("drag initiation", lambda: True if source_lines().count("xdnd-start") == previous + 1 else None)
            holder = connection.get_selection_owner(selection)
            assert holder and holder.id != source_window.id and holder.id not in endpoints
            endpoints.append(holder.id)

        def enter(zone, deferred=False):
            offset = len(peer_events())
            point = move(zone, 75, 45)
            entered = event_after(offset, "enter", zone)
            position = event_after(offset, "position", zone)
            assert entered["source"] == endpoints[-1] == position["source"]
            assert entered["version"] == 5 and set(entered["media"]) == MEDIA
            other = "Move" if requested == "Link" else "Link"
            assert entered["operations"] == ["XdndAction" + requested, "XdndActionCopy", "XdndAction" + other]
            assert position["requested"] == "XdndAction" + requested
            assert position["deferred"] == deferred
            expected = "XdndAction" + accepted if accepted and zone == "accept" and not deferred else None
            assert position["accepted"] == expected
            assert position["point"] == list(point) and position["timestamp"] != X.CurrentTime
            return offset

        def finish(expected):
            if pressed:
                button(X.ButtonRelease)
            outcomes.append("xdnd-result:" + expected)
            wait_for(expected, lambda: True if sum(row.startswith("xdnd-result:") for row in source_lines())
                     >= len(outcomes) else None)
            observed = [row for row in source_lines() if row.startswith("xdnd-result:")]
            assert observed == outcomes, (observed, outcomes)
            assert connection.get_selection_owner(selection) == X.NONE
            assert connection.get_selection_owner(Xatom.PRIMARY) == primary
            assert connection.get_selection_owner(connection.intern_atom("CLIPBOARD")) == clipboard
            wait_for("released primary button", lambda: True if not root.query_pointer().mask & X.Button1Mask else None)
            cleanup.append({"primary_button_released": True, "xdnd_selection_released": True,
                            "clipboard_and_primary_unchanged": True})

        def verify_delivery(offset, operation):
            delivery = event_after(offset, "delivery", "accept")
            position = event_after(offset, "position", "accept")
            assert delivery["action"] == operation
            assert delivery["timestamp"] == position["timestamp"]
            assert set(delivery["targets"]) == MEDIA | {"TARGETS", "TIMESTAMP", "MULTIPLE"}
            assert delivery["UTF8_STRING"] == delivery["multiple_text"] == TEXT and delivery["delete"] == "refused"
            assert delivery["text/uri-list"] == "".join((fixtures / name).as_uri() + "\r\n" for name in NAMES)
            return delivery

        def save_receipt():
            receipt.update(source_pid=source.pid, source_window=source_window.id, peer_pid=peer_ready["pid"],
                           peer_windows=peer_ready["windows"], proxy=peer_ready["proxy"], endpoints=endpoints,
                           outcomes=outcomes, cleanup=cleanup)
            (output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")

        if args.mode == "file-manager":
            expected = {name: (fixtures / name).read_bytes() for name in NAMES}

            def file_identity(path):
                info = path.lstat()
                return {"device": info.st_dev, "inode": info.st_ino, "uid": info.st_uid}

            def originals():
                return {name: file_identity(fixtures / name) for name in NAMES}

            def arrived():
                try:
                    if all((destination / name).read_bytes() == data for name, data in expected.items()):
                        return True
                except FileNotFoundError:
                    return None

            target = wins["accept"]
            geometry = target.get_geometry()
            aware = target.get_full_property(connection.intern_atom("XdndAware"), Xatom.ATOM)
            x, y = geometry.width * 3 // 4, geometry.height * 2 // 3
            key_names = {"Copy": (), "Move": ("Shift_L",), "Link": ("Control_L", "Shift_L")}[manager_action]
            mask_bits = X.ShiftMask | X.ControlMask
            action_mask = {"Copy": 0, "Move": X.ShiftMask, "Link": mask_bits}[manager_action]
            first_sources = originals()
            records = []
            if manager_action != "Copy":
                assert (fixtures.stat().st_dev == destination.stat().st_dev and
                        all(row["device"] == destination.stat().st_dev for row in first_sources.values()))

            def gesture(cancel):
                begin()
                for name in key_names:
                    key = connection.keysym_to_keycode(XK.string_to_keysym(name))
                    assert key
                    modifiers.append(key)
                    xtest.fake_input(connection, X.KeyPress, detail=key)
                connection.sync()
                # The first motion requests the URI list. A second position lets Thunar accept it.
                points = [move("accept", x - 18, y)]
                time.sleep(.25)
                points.append(move("accept", x, y))
                time.sleep(.2)
                mask = root.query_pointer().mask
                if manager_action != "Copy":
                    emit("manager-position", action=manager_action, cancel=cancel, points=points, state=mask)
                assert (mask & (X.Button1Mask | mask_bits)) == (X.Button1Mask | action_mask), mask
                if cancel:
                    escape()
                    wait_for("Escape cancellation with button still held", lambda:
                             True if "xdnd-result:Cancelled" in source_lines() else None)
                    assert root.query_pointer().mask & X.Button1Mask
                finish("Cancelled" if cancel else f"Dropped({manager_action})")
                while modifiers:
                    xtest.fake_input(connection, X.KeyRelease, detail=modifiers.pop())
                connection.sync()
                final_mask = root.query_pointer().mask
                assert final_mask & mask_bits == 0, final_mask
                records.append({"cancel": cancel, "points": points, "before_mask": mask,
                                "after_mask": final_mask})
                return points

            if manager_action != "Copy":
                gesture(cancel=True)
                assert not list(destination.iterdir()) and originals() == first_sources
                assert all((fixtures / name).read_bytes() == data for name, data in expected.items())
            points = gesture(cancel=False)
            wait_for("exact bytes at the destination", arrived, seconds=12)
            assert set(item.name for item in destination.iterdir()) == set(NAMES)
            final_destinations = {name: file_identity(destination / name) for name in NAMES}
            links = {}
            if manager_action == "Move":
                assert all(not (fixtures / name).exists() and not (fixtures / name).is_symlink() for name in NAMES)
            else:
                assert originals() == first_sources
                assert all((fixtures / name).read_bytes() == data for name, data in expected.items())
            for name in NAMES:
                item = destination / name
                assert item.is_symlink() == (manager_action == "Link")
                if manager_action == "Link":
                    assert item.resolve(strict=True) == (fixtures / name).resolve(strict=True)
                    links[name] = os.readlink(item)
            retained = output / ("copied-files" if manager_action == "Copy" else "destination-bytes")
            retained.mkdir()
            for name in NAMES:
                shutil.copyfile(destination / name, retained / name)
            receipt["file_manager"].update(points=points, xdnd_version=int(aware.value[0]) if aware else None,
                                           requested=manager_action)
            hashes = {name: hashlib.sha256((retained / name).read_bytes()).hexdigest() for name in NAMES}
            if manager_action == "Copy":
                receipt["file_manager"]["copied_sha256"] = hashes
            else:
                receipt["file_manager"].update(gestures=records, modifiers=key_names, destination_sha256=hashes,
                                               source_sha256={name: hashlib.sha256(data).hexdigest()
                                                              for name, data in expected.items()},
                                               source_before=first_sources, destination_after=final_destinations,
                                               source_after=None if manager_action == "Move" else originals(),
                                               link_targets=links, cancelled_files_unchanged=True)
            save_receipt()
            print(f"Native XDND {args.server}: Thunar confirmed {manager_action} for both files.")
            return

        if args.mode == "rail-cancel":
            begin()
            offset = enter("accept")
            escape()
            event_after(offset, "leave", "accept")
            finish("Cancelled")
            begin()
            offset = enter("accept")
            finish("Dropped(Copy)")
            verify_delivery(offset, "Copy")
            save_receipt()
            print("Projected native Escape and a subsequent Copy passed.")
            return

        if args.mode != "standard":
            begin()
            started = time.monotonic()
            offset = enter("accept")
            if args.mode == "destroy-target":
                destroyed = event_after(offset, "target-destroyed", "accept")
                assert destroyed["recipient"] == wins["accept"].id
                finish("Left")
            elif args.mode == "status-timeout":
                assert source_line("xdnd-result:") == "TimedOut"
                receipt["timeout_seconds"] = time.monotonic() - started
                assert 0.9 <= receipt["timeout_seconds"] < 4
                finish("TimedOut")
            elif args.mode == "finish-timeout":
                started = time.monotonic()
                finish("TimedOut")
                receipt["timeout_seconds"] = time.monotonic() - started
                assert 4.8 <= receipt["timeout_seconds"] < 6
                verify_delivery(offset, "Copy")
            elif args.mode == "move":
                destroyed = event_after(offset, "requestor-destroyed", "accept")
                assert destroyed["requestor"] != wins["accept"].id
                assert all((fixtures / name).is_file() for name in NAMES)
                finish("Dropped(Move)")
                verify_delivery(offset, "Move")
                assert source_lines().count("xdnd-host-move:2") == 1
                assert all(not (fixtures / name).exists() and
                           (fixtures / "moved-after-confirmation" / name).is_file() for name in NAMES)
            else:
                entered = event_after(offset, "enter", "accept")
                assert entered["recipient"] == wins["accept"].id != peer_ready["proxy"]
                assert wins["accept"].get_full_property(connection.intern_atom("XdndAware"), Xatom.ATOM) is None
                finish("Dropped(Link)")
                verify_delivery(offset, "Link")
                assert all((fixtures / name).is_file() for name in NAMES)
            delivery_count = 1 if args.mode in ("move", "link-proxy", "finish-timeout") else 0
            assert sum(event["event"] == "delivery" for event in peer_events()) == delivery_count
            save_receipt()
            print(f"Native XDND {args.server} {args.mode}: {outcomes[0]}.")
            return

        begin()
        offset = enter("accept")
        finish("Dropped(Copy)")
        delivery = verify_delivery(offset, "Copy")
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
        outside_point = (75, 45) if projected else (380, 480)
        move("outside", *outside_point)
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
        save_receipt()
        print(f"Native XDND {args.server} passed: Copy, rejection, leave/re-entry, Escape and a new Copy.")
    finally:
        try:
            if pressed:
                button(X.ButtonRelease)
            while modifiers:
                xtest.fake_input(connection, X.KeyRelease, detail=modifiers.pop())
            connection.sync()
        finally:
            connection.close()
            if manager is not None:
                stop_client(manager)
            if manager_destination is not None:
                manager_destination.cleanup()
            for child in children:
                child.terminate()
                try:
                    child.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait(timeout=4)
            if manager_sandbox is not None:
                manager_sandbox.cleanup()


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--peer":
        Peer(sys.argv[2], sys.argv[3] == "wslg").run()
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("--mode", choices=MODES, default="standard")
    parser.add_argument("--file-manager", default="thunar", help="X11 file manager executable for file-manager mode")
    parser.add_argument("--file-manager-action", choices=("Copy", "Move", "Link"), default="Copy",
                        help="operation to verify in file-manager mode")
    parser.add_argument("--file-manager-rail-pointer", action="store_true",
                        help="place the Win32 cursor on the measured WSLg projection before the XTEST press")
    parser.add_argument("--file-manager-root", type=Path, help="optional private directory containing the manager's RPMs after extraction")
    parser.add_argument("--file-manager-destination-root", type=Path, default=Path("/tmp"),
                        help="parent for the disposable destination (and source for Move or Link)")
    parser.add_argument("server", choices=("xvfb", "wslg"))
    parser.add_argument("executable", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.file_manager_action != "Copy" and args.mode != "file-manager":
        parser.error("--file-manager-action requires file-manager mode")
    if args.file_manager_rail_pointer and (args.mode != "file-manager" or args.server != "wslg"):
        parser.error("--file-manager-rail-pointer requires WSLg file-manager mode and the desktop guard")
    if args.server == "xvfb" and args.mode == "rail-cancel":
        parser.error("rail-cancel requires projected WSLg and the desktop guard")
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
        os.environ["XAUTHORITY"] = env["XAUTHORITY"]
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
