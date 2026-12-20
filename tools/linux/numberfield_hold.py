# SPDX-License-Identifier: Apache-2.0
"""Hold a stepper key through item transfer or projected window deactivation."""

import json
import os
import time


def x11_peer(stack, rail, wait_for):
    # A minimized Windows projection alone need not change the X server's
    # keyboard owner. Offer another owned X11 toplevel as the recipient.
    from Xlib import X, Xatom, display

    server = display.Display()
    stack.callback(server.close)
    screen = server.screen()
    peer = screen.root.create_window(0, 0, 240, 96, 0, screen.root_depth, X.InputOutput,
                                     X.CopyFromParent, background_pixel=screen.white_pixel)
    title = f"Chrovelleaf stepper focus peer {os.getpid()}"
    peer.set_wm_name(title)
    peer.set_wm_class("chrovelleaf-peer", "Chrovelleaf")
    peer.change_property(server.intern_atom("_NET_WM_PID"), Xatom.CARDINAL, 32, [os.getpid()])
    peer.map()
    server.sync()
    hwnd = wait_for(lambda: next((hwnd for hwnd, name in rail.windows().items()
                                  if name.removeprefix("[WARN:COPY MODE] ").startswith(title)), None),
                    "the projected X11 focus peer")
    return {"hwnd": hwnd, "xid": hex(peer.id), "pid": os.getpid()}


def x11_state(xid):
    from Xlib import X, display

    connection = display.Display()
    try:
        focus = connection.get_input_focus().focus
        client = connection.create_resource_object("window", int(xid, 16))
        states = client.get_full_property(connection.intern_atom("_NET_WM_STATE"), X.AnyPropertyType)
        return {"focus": hex(getattr(focus, "id", focus)), "mapped": client.get_attributes().map_state,
                "states": [connection.get_atom_name(atom) for atom in states.value] if states else []}
    finally:
        connection.close()


def drive_holds(rail, window, request, rows, lines, expect, wire, peer, projected_only, xid, retain_stepper):
    start = time.monotonic_ns()

    def mark():
        return {"line": len(lines()), "wire": wire.stat().st_size,
                "edges": len(wire.with_name("hold.tsv").read_text().splitlines()),
                "ms": (time.monotonic_ns() - start) // 1_000_000}

    def observe(phase, action):
        before = mark()
        state = action()
        rows.append({"case": case, "key": key, "phase": phase, "before": before, "after": mark(), "state": state})
        return state

    def sample(phase, command="inactive"):
        # "inactive" is a non-rendering query, valid even while minimized.
        # Both it and "sample" drain the fixture's pending callback queue.
        return observe(phase, lambda: request(command))

    def edge(down, phase, require_delivery=True):
        def send():
            first = len(lines())
            reply = json.loads(rail.send(key, source=window, down=down))
            if require_delivery:
                state = "Pressed" if down else "Released"
                expect(rf"KeyboardInput .*physical_key: Code\({key.title()}\).*state: {state}, repeat: false, "
                       rf".*is_synthetic: false .*", first)
            return reply
        observe(phase, send)

    def activation(active):
        def change():
            first = len(lines())
            state = json.loads(rail.send("restore" if active else "minimize", hwnd=window))
            # RAIL can briefly report the restored projection as foreground,
            # then switch back to the peer before the X focus settles.
            if active and peer:
                time.sleep(.18)
            if active and (peer or state["foreground"] != window):
                state["raised"] = int(rail.send("focus", hwnd=window))
            if not active and peer and state["foreground"] != peer["hwnd"]:
                state["raised"] = int(rail.send("focus", hwnd=peer["hwnd"]))
            if not projected_only:
                expect(rf"Focused\({str(active).lower()}\) .*", first)
            if xid:
                state["x11"] = x11_state(xid)
            return state
        observe("restore" if active else "minimize", change)

    expect(r"Focused\(true\) .*")
    activation_only = projected_only or retain_stepper
    for key in (("space",) if projected_only else ("space", "enter")):
        for case in (("deactivate",) if activation_only else ("early", "late", "deactivate")):
            sample("reset", "reset-keyboard")
            sample("stepper", "setup-stepper")
            held = True
            try:
                edge(True, "down")
                if retain_stepper:
                    sample("retained")
                else:
                    sample("sibling", "host-before")
                if case != "early":
                    # Wait for an actual repeat before interruption. The field is bounded
                    # at 15 so a fixed long sleep could accidentally exhaust it.
                    deadline = time.monotonic() + 1.2
                    while sample("holding")["value"] < 7:
                        if time.monotonic() > deadline:
                            raise RuntimeError(f"No {key} repeat before interruption")
                if case == "deactivate":
                    activation(False)
                    sample("inactive")
                    time.sleep(.56)
                    sample("still-inactive")
                    activation(True)
                    sample("active")
                    time.sleep(.52)
                    sample("still-active", "sample")
                # On deactivation the backend can release the key before the driver.
                edge(False, "up", require_delivery=case != "deactivate")
                held = False
                sample("released")
                time.sleep(.52)
                sample("settled", "sample")
                if case == "deactivate" and not projected_only:
                    # Do not repair a lost focus owner in the retained case.
                    sample("refocus", "inactive" if retain_stepper else "setup-stepper")
                    held = True
                    edge(True, "fresh-down")
                    edge(False, "fresh-up")
                    held = False
                    time.sleep(.52)
                    sample("fresh", "sample")
            finally:
                if held:
                    rail.send(key, source=window, down=False)
