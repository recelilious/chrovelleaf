#!/usr/bin/env python3
"""Exercise real XDND negotiation with a scoped X11 source and target."""

import argparse
from pathlib import Path
import subprocess
import time

from Xlib import X, Xatom, display, error, protocol
from smoke import session


def wait_for(description, check):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        result = check()
        if result is not None and result is not False:
            return result
        time.sleep(.04)
    raise RuntimeError("Timed out waiting for " + description)


def target_of(connection, pid):
    atom = connection.intern_atom("_NET_WM_PID")
    windows = [connection.screen().root]
    while windows:
        window = windows.pop()
        try:
            windows.extend(window.query_tree().children)
            property_value = window.get_full_property(atom, Xatom.CARDINAL)
            if property_value and property_value.value.tolist() == [pid]:
                if window.get_wm_name() == "Chrovelleaf Transfer Destination":
                    return window
        except error.BadWindow:
            pass
    return None


class Source:
    def __init__(self, connection, target, directory):
        self.connection = connection
        self.target = target
        self.atom = connection.intern_atom
        self.wire = b"".join(
            (directory / name).as_uri().encode("ascii") + b"\r\n"
            for name in ["Sample 文.txt", "Second.txt"]
        )
        root = connection.screen().root
        self.window = root.create_window(5, 5, 140, 55, 0, X.CopyFromParent, X.InputOutput)
        self.window.set_wm_name("Chrovelleaf XDND Fixture")
        self.window.map()
        self.window.set_selection_owner(self.atom("XdndSelection"), X.CurrentTime)
        connection.sync()

    def send(self, name, *values):
        data = [self.window.id, *values]
        data.extend([0] * (5 - len(data)))
        self.target.send_event(protocol.event.ClientMessage(
            window=self.target, client_type=self.atom(name), data=(32, data)
        ))
        self.connection.flush()

    def wait_message(self, name):
        wanted = self.atom(name)

        def poll():
            while self.connection.pending_events():
                event = self.connection.next_event()
                if event.type == X.SelectionRequest:
                    self.send_selection(event)
                elif event.type == X.ClientMessage and event.client_type == wanted:
                    return event.data[1][1]
            return None

        return wait_for(name, poll)

    def enter(self, mime):
        self.send("XdndEnter", 5 << 24, self.atom(mime))
        self.send("XdndPosition", 0, (30 << 16) | 40, X.CurrentTime, self.atom("XdndActionCopy"))
        return self.wait_message("XdndStatus")

    def serve_selection(self):
        # The target sends status before it receives the converted selection.
        while self.connection.pending_events():
            event = self.connection.next_event()
            if event.type == X.SelectionRequest:
                self.send_selection(event)

    def send_selection(self, event):
        event.requestor.change_property(event.property, event.target, 8, self.wire)
        event.requestor.send_event(protocol.event.SelectionNotify(
            time=event.time, requestor=event.requestor, selection=event.selection,
            target=event.target, property=event.property
        ))
        self.connection.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    env, _, _ = session("x11")
    args.output.mkdir(parents=True, exist_ok=True)
    env["TRANSFER_FIXTURE_DIR"] = str(args.output.resolve())
    logfile = args.output / "xdnd.log"

    def lines():
        return logfile.read_text().splitlines()

    with logfile.open("w", encoding="utf-8") as log:
        destination = subprocess.Popen([args.executable], env=env, stdout=log, stderr=log)
        connection = display.Display(env["DISPLAY"])
        try:
            target = wait_for("XWayland destination", lambda: target_of(connection, destination.pid))
            fixture = wait_for("fixture directory", lambda: next(
                (line.removeprefix("fixtures:") for line in lines() if line.startswith("fixtures:")), None))
            source = Source(connection, target, Path(fixture))
            assert source.enter("text/plain") & 1 == 0
            assert "winit-hover-path" not in lines()

            def hover(count):
                source.serve_selection()
                return lines().count("winit-hover-path") >= count

            assert source.enter("text/uri-list") & 1
            wait_for("native winit hover", lambda: hover(2))
            source.send("XdndLeave")
            wait_for("native winit cancellation", lambda: "winit-cancel-path" in lines())
            assert "winit-drop-path" not in lines()
            assert source.enter("text/uri-list") & 1
            wait_for("second native winit hover", lambda: hover(4))
            source.send("XdndDrop", 0, X.CurrentTime)
            assert source.wait_message("XdndFinished") & 1
            expected = {"drop:0:Copy:Path=Sample 文.txt,Path=Second.txt",
                        "drop:0:Copy:Path=Second.txt,Path=Sample 文.txt"}
            wait_for("both paths in the same XDND drop", lambda: bool(expected.intersection(lines())))
            print("XWayland XDND rejected text/plain, canceled URI list, and delivered two paths.")
        finally:
            connection.close()
            destination.terminate()
            destination.wait(timeout=5)


if __name__ == "__main__":
    main()
