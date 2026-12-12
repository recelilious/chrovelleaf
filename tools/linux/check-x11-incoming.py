#!/usr/bin/env python3
"""Compare archived stock and typed Slint consumers using a separate native X11 peer."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.parse import unquote_to_bytes

from Xlib import X, Xatom, display, error, protocol

from isolated import server_command, wait_for_server
from smoke import client_environment, query, session, stop_client, xwayland_extension

URI = "text/uri-list"
UTF8 = "text/plain;charset=utf-8"
UTF8_STRING = "UTF8_STRING"
PLAIN = "text/plain"
COPY = "XdndActionCopy"
MOVE = "XdndActionMove"
TEXT = "文 🧪 e\u0301\r\nsecond\n"
LIMIT = 256 * 1024


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def archive_identity(path):
    with tarfile.open(path, "r:gz") as archive:
        [member] = [item for item in archive.getmembers() if item.name.endswith("/.cargo_vcs_info.json")]
        with archive.extractfile(member) as metadata:
            revision = json.load(metadata)["git"]["sha1"]
    return {"sha256": sha256(path), "revision": revision}


def until(condition, name, timeout=8):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = condition()
        if value:
            return value
        time.sleep(.012)
    raise AssertionError(f"Timed out waiting for {name}")


def owned_window(connection, pid, title):
    root = connection.screen().root
    windows = [root]
    while windows:
        window = windows.pop()
        try:
            windows.extend(window.query_tree().children)
            properties = window.get_full_property(connection.intern_atom("_NET_WM_PID"), Xatom.CARDINAL)
            if properties and list(properties.value) == [pid] and window.get_wm_name() == title:
                if window.get_attributes().map_state == X.IsViewable:
                    return window
        except error.BadWindow:
            continue
    return None


def exists(window):
    try:
        window.get_attributes()
        return True
    except error.BadWindow:
        return False


class Peer:
    def __init__(self, connection, host, direct=False):
        self.connection = connection
        self.host = host
        self.root = connection.screen().root
        self.atom = connection.intern_atom
        self.window = self.root.create_window(
            8, 8, 104, 45, 0, X.CopyFromParent, X.InputOutput, event_mask=X.PropertyChangeMask
        )
        self.window.set_wm_name("Independent XDND fixture")
        self.window.change_property(self.atom("_NET_WM_PID"), Xatom.CARDINAL, 32, [os.getpid()])
        self.window.map()
        self.proxy_property = host.get_full_property(self.atom("XdndProxy"), Xatom.WINDOW)
        self.recipient = host
        if self.proxy_property and not direct:
            [proxy] = self.proxy_property.value
            self.recipient = connection.create_resource_object("window", proxy)
            validation = self.recipient.get_full_property(self.atom("XdndProxy"), Xatom.WINDOW)
            assert list(validation.value) == [proxy]
        awareness = self.recipient.get_full_property(self.atom("XdndAware"), Xatom.ATOM)
        self.version = awareness.value[0]
        self.requests = []
        self.messages = []
        self.positions = []
        self.chunk_state = None
        self.wire = b""
        self.mode = "direct"
        self.connection.sync()

    def timestamp(self):
        marker = self.atom("_CHROVELLEAF_PEER_TIME")
        self.window.change_property(marker, Xatom.CARDINAL, 32, [1])
        self.connection.flush()

        def read():
            while self.connection.pending_events():
                event = self.connection.next_event()
                if event.type == X.PropertyNotify and event.window.id == self.window.id and event.atom == marker:
                    return event.time
            return None

        return until(read, "server timestamp")

    def owner(self, selection):
        owner = self.connection.get_selection_owner(self.atom(selection))
        return owner if isinstance(owner, int) else owner.id

    def send(self, message, *fields):
        self.recipient.send_event(protocol.event.ClientMessage(
            window=self.host, client_type=self.atom(message),
            data=(32, [self.window.id, *fields, *([0] * (4 - len(fields)))]),
        ))
        self.connection.flush()

    def begin(self, types, wire, mode, version=5):
        assert version <= self.version or self.recipient.id != self.host.id
        self.requests.clear()
        self.messages.clear()
        self.positions.clear()
        self.chunk_state = None
        self.wire = wire
        self.mode = mode
        self.version_used = version
        self.started = self.timestamp()
        self.window.set_selection_owner(self.atom("XdndSelection"), self.started)
        assert self.owner("XdndSelection") == self.window.id
        atoms = [self.atom(name) for name in types]
        flags = version << 24
        if len(atoms) > 3:
            flags |= 1
            self.window.change_property(self.atom("XdndTypeList"), Xatom.ATOM, 32, atoms)
        self.send("XdndEnter", flags, *atoms[:3])

    def position(self, client, action=COPY):
        root = self.root.translate_coords(self.host, *client)
        packed = (root.x & 0xffff) << 16 | (root.y & 0xffff)
        self.positions.append({"root": [root.x, root.y], "clientPhysical": client, "action": action})
        self.send("XdndPosition", 0, packed, self.started, self.atom(action))
        return self.wait_message("XdndStatus")

    def geometry(self):
        origin = self.root.translate_coords(self.host, 0, 0)
        rect = self.host.get_geometry()
        return {"origin": [origin.x, origin.y], "size": [rect.width, rect.height]}

    def release(self, duplicate=False):
        dropped = self.timestamp()
        self.send("XdndDrop", 0, dropped)
        if duplicate:
            self.send("XdndDrop", 0, dropped)
        return dropped

    def wait_message(self, name, timeout=8):
        return until(lambda: self.pump(name), name, timeout)

    def pump(self, wanted=None):
        while self.connection.pending_events():
            event = self.connection.next_event()
            if event.type == X.SelectionRequest:
                self.serve(event)
            elif event.type == X.PropertyNotify and event.state == X.PropertyDelete and self.chunk_state:
                request, chunks = self.chunk_state
                if event.window.id == request.requestor.id and event.atom == request.property:
                    chunk = next(chunks, None)
                    if chunk is not None:
                        request.requestor.change_property(request.property, request.target, 8, chunk)
                        self.connection.flush()
                    if chunk in (None, b""):
                        self.chunk_state = None
            elif event.type == X.ClientMessage and event.window.id == self.window.id:
                name = self.connection.get_atom_name(event.client_type)
                values = list(event.data[1])
                assert values[0] == self.host.id, (name, values, self.host.id)
                self.messages.append({"message": name, "data": values})
                if name == wanted:
                    return values
        return None

    def serve(self, event):
        assert event.owner.id == self.window.id and event.selection == self.atom("XdndSelection")
        self.requests.append({"target": self.connection.get_atom_name(event.target),
                              "requestor": event.requestor.id, "timestamp": event.time})
        if self.mode == "no-reply":
            return
        property_out = event.property
        if self.mode == "absent":
            property_out = X.NONE
        elif self.mode in ("incr", "incr-stall", "incr-over", "incr-header-over", "incr-short"):
            event.requestor.change_attributes(event_mask=X.PropertyChangeMask)
            announced = LIMIT + 1 if self.mode == "incr-header-over" else len(self.wire)
            event.requestor.change_property(event.property, self.atom("INCR"), 32, [announced])
            if self.mode == "incr-header-over":
                chunks = ()
            elif self.mode == "incr-short":
                chunks = (self.wire[:-1], b"")
            elif self.mode == "incr-stall":
                chunks = (self.wire,)
            elif self.mode == "incr-over":
                chunks = (b"x" * 131072, b"x" * 131072, b"x")
            else:
                chunks = (*[self.wire[offset:offset + 60000] for offset in range(0, len(self.wire), 60000)], b"")
            self.chunk_state = (event, iter(chunks))
        else:
            kind = self.atom("STRING") if self.mode == "wrong-type" else event.target
            if self.mode == "wrong-format":
                event.requestor.change_property(event.property, kind, 16, [97])
            else:
                event.requestor.change_property(event.property, kind, 8, self.wire[:60000])
                for offset in range(60000, len(self.wire), 60000):
                    event.requestor.change_property(
                        event.property, kind, 8, self.wire[offset:offset + 60000], X.PropModeAppend
                    )
        event.requestor.send_event(protocol.event.SelectionNotify(
            time=event.time, requestor=event.requestor, selection=event.selection,
            target=event.target, property=property_out,
        ))
        self.connection.flush()

    def quiet(self):
        deadline = time.monotonic() + .09
        while (remaining := deadline - time.monotonic()) > 0:
            self.pump()
            select.select([self.connection.fileno()], [], [], min(.012, remaining))

    def release_owner(self):
        assert self.owner("XdndSelection") == self.window.id
        self.window.destroy()
        self.connection.sync()
        assert self.owner("XdndSelection") == X.NONE


def await_geometry(peer):
    previous = peer.geometry()
    since = time.monotonic()

    def stable():
        nonlocal previous, since
        current = peer.geometry()
        if current != previous:
            previous = current
            since = time.monotonic()
        return time.monotonic() - since >= .30

    until(stable, "stable destination X11 geometry")


def typed_case(peer, lines, name, types, wire=b"", *, expected=None, representation=None,
               points=((35, 42),), accepts=None, action=COPY, mode="direct", finish=False,
               cancel=False, version=5, duplicate=False, gate=None, callback=False):
    initial = len(lines())
    peer.begin(types, wire, mode, version)
    statuses = [peer.position(point, action) for point in points]
    flags = [bool(status[1] & 1) for status in statuses]
    assert flags == (accepts if accepts is not None else [True] * len(points)), {
        "case": name, "statuses": statuses, "positions": peer.positions, "host": peer.host.id,
        "receiver": peer.recipient.id, "geometry": peer.geometry(), "trace": lines()[initial:],
    }
    for value, accepted in zip(statuses, flags):
        assert value[4] == (peer.atom(COPY) if accepted else X.NONE)
    if gate:
        until(lambda: gate(lines()[initial:]), name)
    if cancel:
        peer.send("XdndLeave")
    completed = None
    elapsed_ms = None
    if finish:
        start = time.monotonic()
        timestamp = peer.release(duplicate)
        completed = peer.wait_message("XdndFinished")
        elapsed_ms = round((time.monotonic() - start) * 1000)
        accepted = expected is not None and version == 5
        assert completed[1:] == [int(accepted), peer.atom(COPY) if accepted else 0, 0, 0], (name, completed)
        if representation:
            assert len(peer.requests) == 1
            [request] = peer.requests
            assert request["target"] == representation and request["timestamp"] == timestamp
            assert request["requestor"] not in [peer.host.id, peer.recipient.id, peer.window.id]
            assert not exists(peer.connection.create_resource_object("window", request["requestor"]))
    peer.quiet()
    assert len([message for message in peer.messages if message["message"] == "XdndFinished"]) == int(finish)
    if not representation:
        assert peer.requests == [], (name, peer.requests)
    trace = lines()[initial:]
    assert not [line for line in trace if line.startswith("x11-stock:")], (name, trace)
    commits = [line for line in trace if line.startswith("x11-typed-drop:")]
    releases = [line for line in trace if line.startswith("x11-typed-release:")]
    assert commits == ([] if expected is None else [expected]), (name, [line[:180] for line in commits])
    assert len(releases) == int(callback or expected is not None), (name, releases)
    for release in releases:
        assert release.split(":")[3] == ",".join(map(str, points[-1])), (name, release)
    if mode in ("no-reply", "incr-stall"):
        assert 4900 <= elapsed_ms < 6500, (name, elapsed_ms)
    return {"case": name, "types": types, "positions": peer.positions.copy(), "version": version, "statuses": statuses,
            "finished": completed, "requests": peer.requests.copy(), "elapsedMs": elapsed_ms,
            "events": [line if len(line) < 2048 else {
                "prefix": line[:35], "characters": len(line), "sha256": hashlib.sha256(line.encode()).hexdigest(),
            } for line in trace]}


def text_drop(data, zone=0):
    return f"x11-typed-drop:{zone}:Copy:Text:" + data.hex()


def typed_matrix(peer, lines, files, variant, scale):
    if variant == "disabled":
        return [typed_case(peer, lines, "disabled-right", [URI], files, points=((180, 42),),
                           accepts=[False], finish=True)]
    if variant == "changed":
        return [typed_case(peer, lines, "enabled-at-status-disabled-at-release", [URI], files,
                           points=((180, 42),), finish=True,
                           gate=lambda trace: "x11-typed-disabled:1" in trace)]
    if scale == 2:
        result = typed_case(peer, lines, "scale-2-release-right", [UTF8], TEXT.encode(),
                            points=((360, 84),), representation=UTF8, finish=True,
                            expected=text_drop(TEXT.encode(), zone=1))
        assert result["events"][-2] == "x11-typed-release:1:Utf8Text:360,84:180.00,42.00"
        return [result]

    path_bytes = [unquote_to_bytes(path[7:]) for path in files.split(b"\r\n") if path.startswith(b"file://")]
    path_result = "x11-typed-drop:1:Copy:Files:" + "|".join(path.hex() for path in path_bytes[:2])
    data = TEXT.encode()
    results = []

    def case(name, types, wire=b"", **options):
        results.append(typed_case(peer, lines, name, types, wire, **options))

    for mime, value in ((UTF8, data), (UTF8_STRING, b""), (PLAIN, b" ")):
        case(mime, [mime], value, expected=text_drop(value), representation=mime, finish=True, duplicate=True)
    case("mixed-move-across-zones", [UTF8, URI, PLAIN, UTF8_STRING], files,
         points=((35, 42), (50, 46), (180, 42)), expected=path_result, representation=URI, finish=True)
    assert [line.split(":")[0] for line in results[-1]["events"]] == [
        "x11-typed-enter", "x11-typed-move", "x11-typed-leave", "x11-typed-enter",
        "x11-typed-release", "x11-typed-drop",
    ], results[-1]
    case("mixed-choose-text", [URI, PLAIN], data, expected=text_drop(data), representation=PLAIN, finish=True)
    case("files-only", [URI], files, points=((180, 42),), expected=path_result, representation=URI, finish=True)
    case("leave", [PLAIN], cancel=True)
    assert results[-1]["events"][-1] == "x11-typed-leave:0"
    case("outside-window-clients", [PLAIN], points=((35, 42), (-2, 18)), accepts=[True, False], finish=True)
    case("move-action", [PLAIN], action=MOVE, accepts=[False], finish=True)
    case("oversized-type-list", [PLAIN, *[f"application/x-cl-fixture-{i}" for i in range(64)]],
         accepts=[False], finish=True)
    case("unsupported-protocol", [PLAIN], version=3, accepts=[False], cancel=True)
    case("v4", [PLAIN], data, expected=text_drop(data), representation=PLAIN, finish=True, version=4)
    case("browser-like-invalid-utf8", [PLAIN, UTF8_STRING], b"\xf0\x9f", representation=UTF8_STRING, finish=True)
    case("only-non-local-uri", [URI], b"file://remote/private\r\n",
         points=((180, 42),), representation=URI, finish=True)
    for malformed in ("absent", "wrong-type", "wrong-format"):
        case(malformed, [PLAIN], data, mode=malformed, representation=PLAIN, finish=True)
    case("host-rejects-valid-value", [PLAIN], b"decline this sample", representation=PLAIN, finish=True, callback=True)
    case("exact-direct-limit", [PLAIN], b"a" * LIMIT, representation=PLAIN, finish=True, expected=text_drop(b"a" * LIMIT))
    case("direct-overflow", [PLAIN], b"a" * (LIMIT + 1), representation=PLAIN, finish=True)
    large = b"x" * 59999 + "🧪".encode() + b"z" * (LIMIT - 60003)
    case("incr-exact-limit-and-split-codepoint", [UTF8], large, mode="incr", representation=UTF8,
         finish=True, expected=text_drop(large))
    for mode in ("incr-over", "incr-header-over", "incr-short", "incr-stall", "no-reply"):
        case(mode, [UTF8], data, mode=mode, representation=UTF8, finish=True)
    case("after-timeout", [UTF8], data, representation=UTF8, finish=True, expected=text_drop(data))
    return results


def stock_matrix(peer, lines, files, opt_in):
    prefix = "x11-stock:" if opt_in else "winit-"
    hover = prefix + ("hover" if opt_in else "hover-path")
    cancel = prefix + ("cancel" if opt_in else "cancel-path")
    drop = prefix + ("drop" if opt_in else "drop-path")
    results = []
    for mime in (UTF8, UTF8_STRING, PLAIN, URI, URI):
        start = len(lines())
        peer.begin([mime], files, "direct")
        status = peer.position((40, 50))
        finished = None
        assert bool(status[1] & 1) == (mime == URI)
        if mime == URI:
            def native(expected):
                def observed():
                    peer.pump()
                    return lines()[start:].count(expected) if lines()[start:].count(expected) == 2 else None
                return observed

            until(native(hover), "two stock path events")
            if any(result["mime"] == URI for result in results):
                peer.release()
                finished = peer.wait_message("XdndFinished")
                assert finished[1] & 1
                until(native(drop), "two stock drop events")
            else:
                peer.send("XdndLeave")
                until(lambda: cancel in lines()[start:], "stock cancellation")
        else:
            peer.send("XdndLeave")
        peer.quiet()
        trace = lines()[start:]
        assert not any(line.startswith("x11-typed-") for line in trace)
        if finished and not opt_in:
            assert "drop:0:Copy:Path=Sample 文.txt,Path=Second.txt" in trace, trace
        assert len([message for message in peer.messages if message["message"] == "XdndFinished"]) == int(bool(finished))
        results.append({"mime": mime, "status": status, "finish": finished, "events": trace,
                        "requests": peer.requests.copy(), "positions": peer.positions.copy()})
    return results


def close_client(connection, windows, client, peer):
    timestamp = peer.timestamp()
    for window in windows:
        window.send_event(protocol.event.ClientMessage(
            window=window, client_type=connection.intern_atom("WM_PROTOCOLS"),
            data=(32, [connection.intern_atom("WM_DELETE_WINDOW"), timestamp, 0, 0, 0]),
        ))
    connection.flush()
    assert client.wait(timeout=8) == 0
    assert not any(exists(window) for window in windows)
    if peer.recipient.id != peer.host.id:
        assert not exists(peer.recipient)
    peer.release_owner()


def exercise(env, out, binary, label, files, variant="default", scale=1):
    args = [] if label == "stock" else ["--x11-drop-target"]
    if variant == "disabled":
        args += ["--disable-right"]
    if variant == "changed":
        args += ["--disable-right-after-enter"]
    title = "Chrovelleaf Transfer Destination" if not args else "Chrovelleaf X11 Drop Target"
    logfile = out / f"{label}.log"
    with logfile.open("w", encoding="utf-8") as log:
        connection = display.Display(env["DISPLAY"])
        source = None
        client = subprocess.Popen([binary, *args],
                                  env={**env, "TRANSFER_FIXTURE_DIR": str(out), "SLINT_SCALE_FACTOR": str(scale)},
                                  stdout=log, stderr=log, start_new_session=True)
        try:
            host = until(lambda: owned_window(connection, client.pid, title), title)
            windows = [host]
            if not args:
                title = "Chrovelleaf Transfer Source"
                windows.insert(0, until(lambda: owned_window(connection, client.pid, title), title))

            def lines():
                return logfile.read_text().splitlines()

            if args:
                until(lambda: any(line == f"x11-typed-ready:{client.pid}:{host.id}" for line in lines()), "typed registration")
            source = Peer(connection, host)
            assert source.host.id != source.window.id and client.pid != os.getpid()
            assert (source.recipient.id != host.id) == bool(args)
            assert source.owner("XdndSelection") == X.NONE, "another client is using the drag selection"
            await_geometry(source)
            clip = source.owner("CLIPBOARD")
            primary = source.owner("PRIMARY")
            if args:
                results = typed_matrix(source, lines, files, variant, scale)
                if label == "candidate":
                    proxy = source.recipient
                    source.recipient = host
                    results.append({"legacyDirect": stock_matrix(source, lines, files, True)})
                    source.recipient = proxy
            else:
                results = stock_matrix(source, lines, files, False)
            close_client(connection, windows, client, source)
            assert source.owner("CLIPBOARD") == clip and source.owner("PRIMARY") == primary
            return {"binarySha256": sha256(binary),
                    "targetPid": client.pid, "sourcePid": os.getpid(), "sourceXid": source.window.id,
                    "hostXid": host.id, "physicalReceiverXid": source.recipient.id,
                    "windowScale": scale, "cases": results, "clientExited": client.returncode,
                    "requestorsDestroyed": True, "sourceSelectionClear": True, "hostAndProxyDestroyed": True,
                    "primaryAndClipboardUnchanged": True}
        finally:
            connection.close()
            if client.poll() is None:
                stop_client(client)


def compare(args, env, server, endpoint, socket, server_pid=None):
    info = query(env, "xdpyinfo", "-queryExtensions")
    assert info and xwayland_extension(info) == (server == "WSLg XWayland")
    (args.output / "xdpyinfo.log").write_text(info)
    version = next(line.strip() for line in info.splitlines() if "X.Org version:" in line)
    with tempfile.TemporaryDirectory(prefix="cl-xdnd-receive-assets-") as fixtures:
        folder = Path(fixtures)
        files = [folder / name for name in ["Sample 文.txt", "Second.txt"]]
        for name in files:
            name.write_text("Disposable XDND selection fixture.\n")
        wire = ("\r\n".join(path.as_uri() for path in files) + "\r\n").encode()
        receipt = {
            "server": server, "vendorVersion": version, "serverPid": server_pid,
            "endpoint": str(endpoint), "socket": str(socket), "display": env["DISPLAY"],
            "archives": {
                "stock": archive_identity(args.stock_archive),
                "candidate": archive_identity(args.candidate_archive),
            },
            "stock": exercise(env, args.output, args.stock, "stock", wire),
            "candidate": exercise(env, args.output, args.candidate, "candidate", wire),
            "disabled": exercise(env, args.output, args.candidate, "disabled", wire, variant="disabled"),
            "changed": exercise(env, args.output, args.candidate, "changed", wire, variant="changed"),
            "scale2": exercise(env, args.output, args.candidate, "scale2", wire, scale=2),
        }
        for name in files:
            assert name.read_text() == "Disposable XDND selection fixture.\n"
    assert not folder.exists()
    receipt["temporaryFilesRemoved"] = True
    (args.output / "comparison.json").write_text(json.dumps(receipt, indent=2, ensure_ascii=False) + "\n")
    print(f"{server}: stock, typed, disabled, changed, scale 2 and native cleanup verified", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-mount", help=argparse.SUPPRESS)
    parser.add_argument("server", choices=("xvfb", "wslg"))
    parser.add_argument("stock", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("stock_archive", type=Path)
    parser.add_argument("candidate_archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    paths = (args.stock, args.candidate, args.stock_archive, args.candidate_archive, args.output)
    if any(not path.is_absolute() or path.is_relative_to("/tmp") for path in paths):
        parser.error("use absolute paths outside /tmp")
    if args.server == "wslg":
        args.output.mkdir(parents=True, exist_ok=False)
        env, endpoint, socket = session("x11")
        compare(args, env, "WSLg XWayland", endpoint, socket)
        return

    scope = os.readlink("/proc/self/ns/mnt")
    if args.parent_mount is None:
        os.execvp("bwrap", [
            "bwrap", "--unshare-user", "--unshare-net", "--unshare-pid", "--die-with-parent",
            "--bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--perms", "1777", "--tmpfs", "/tmp",
            "--perms", "1777", "--dir", "/tmp/.X11-unix", "--",
            sys.executable, "-B", str(Path(__file__).resolve()), "--parent-mount", scope, *sys.argv[1:],
        ])
    if scope == args.parent_mount or not Path("/tmp").is_mount():
        raise RuntimeError("Xvfb requires a private /tmp")
    args.output.mkdir(parents=True, exist_ok=False)
    env = {key: value for key, value in os.environ.items()
           if key not in ("DBUS_SESSION_BUS_ADDRESS", "AT_SPI_BUS_ADDRESS")}
    with tempfile.TemporaryDirectory(prefix="cl-xdnd-receive-", dir="/tmp") as directory:
        env["XDG_RUNTIME_DIR"] = directory
        socket, command = server_command("x11", env, Path(directory))
        os.environ["XAUTHORITY"] = env["XAUTHORITY"]
        logfile = args.output / "xvfb.log"
        with logfile.open("wb") as log:
            process = subprocess.Popen(command, env=env, stdout=log, stderr=log, start_new_session=True)
            try:
                identity = wait_for_server("x11", process, socket, logfile, env)
                compare(args, client_environment("x11", env), identity, socket, socket, process.pid)
            finally:
                stop_client(process)


if __name__ == "__main__":
    main()
