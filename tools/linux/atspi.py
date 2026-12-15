#!/usr/bin/env python3
"""Inspect one native client through an isolated Linux accessibility bus."""

import argparse
from collections import Counter
from contextlib import contextmanager
import json
import os
from pathlib import Path
import select
import shutil
import subprocess
import tempfile
import time
from xml.etree import ElementTree

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, Gio, GLib


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def descendants(node):
    yield node
    for index in range(node.get_child_count()):
        child = node.get_child_at_index(index)
        if child is not None:
            yield from descendants(child)


def describe(node):
    states = sorted(state.value_nick for state in node.get_state_set().get_states())
    return {"role": node.get_role().value_nick, "name": node.get_name(), "states": states}


def assert_tree(process, expected):
    deadline = time.monotonic() + 12
    latest = []
    first_match = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Client exited early with {process.returncode}")
        desktop = Atspi.get_desktop(0)
        for index in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(index)
            if app is None or app.get_process_id() != process.pid:
                continue
            nodes = list(descendants(app))
            latest = [describe(node) for node in nodes]
            if all(sum(matches(node, rule) for node in latest) == rule["count"] for rule in expected):
                if first_match == latest:
                    positives = [node for node in latest if node["name"]]
                    print(json.dumps({"pid": process.pid, "named": positives,
                                      "roles": dict(Counter(node["role"] for node in latest)),
                                      "assertions": expected}, ensure_ascii=False))
                    return nodes
                first_match = latest
            else:
                first_match = None
        time.sleep(0.1)
    raise RuntimeError(f"Expected fixture accessibility tree was not observed: {latest!r}")


def matches(node, rule):
    return (all(node[key] == rule[key] for key in ("role", "name") if key in rule)
            and all(state in node["states"] for state in rule.get("requiredStates", []))
            and all(state not in node["states"] for state in rule.get("absentStates", [])))


def verify(args, runtime, inspect=None):
    expected = json.loads(args.expected.read_text(encoding="utf-8"))
    after = getattr(args, "after", None)
    if after is not None:
        post_action = json.loads(after.read_text(encoding="utf-8"))
        if not isinstance(post_action, list) or not post_action:
            raise ValueError("Expected at least one post-action accessibility rule")
    elif args.activate:
        post_action = expected + [{"name": args.result, "role": "label", "count": 1}]
    client_env = dict(os.environ, SLINT_BACKEND="winit-software", LC_ALL="C.UTF-8")
    if args.protocol == "wayland":
        socket = Path(client_env["WAYLAND_DISPLAY"])
        client_env["WAYLAND_DISPLAY"] = str(Path(client_env["XDG_RUNTIME_DIR"]) / socket)
        client_env.pop("DISPLAY", None)
    else:
        if not client_env.get("DISPLAY"):
            raise RuntimeError("X11 requires DISPLAY")
        client_env.pop("WAYLAND_DISPLAY", None)

    with accessibility_session(runtime, client_env) as client_env:
        process = subprocess.Popen(args.client, env=client_env)
        try:
            nodes = assert_tree(process, expected)
            if inspect is not None:
                inspect(process, nodes, expected)
            if args.activate:
                button, = [node for node in nodes if node.get_name() == args.activate
                           and node.get_role() == Atspi.Role.BUTTON]
                if button.get_n_actions() != 1 or not button.do_action(0):
                    raise RuntimeError("The expected Button action could not be invoked")
                assert_tree(process, post_action)
        finally:
            stop(process)


@contextmanager
def accessibility_session(runtime, client_env):
    # Activate bus services with no display, a private runtime directory and in-memory settings.
    address = "unix:path=" + str(runtime / "session.sock")
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "AT_SPI_BUS_ADDRESS", "DBUS_STARTER_ADDRESS"):
        os.environ.pop(key, None)
    os.environ.update(DBUS_SESSION_BUS_ADDRESS=address, XDG_RUNTIME_DIR=str(runtime),
                      GSETTINGS_BACKEND="memory", LC_ALL="C.UTF-8")
    services = runtime / "services"
    services.mkdir()
    shutil.copy("/usr/share/dbus-1/services/org.a11y.Bus.service", services)
    config = ElementTree.Element("busconfig")
    ElementTree.SubElement(config, "type").text = "session"
    ElementTree.SubElement(config, "listen").text = address
    ElementTree.SubElement(config, "servicedir").text = str(services)
    policy = ElementTree.SubElement(config, "policy", context="default")
    for attribute in ["own", "send_destination", "receive_sender"]:
        ElementTree.SubElement(policy, "allow", {attribute: "*"})
    config_path = runtime / "session.conf"
    ElementTree.ElementTree(config).write(config_path, encoding="utf-8")
    daemon = subprocess.Popen(["dbus-daemon", "--config-file=" + str(config_path),
                               "--nofork", "--print-address=1"], stdout=subprocess.PIPE, text=True)
    try:
        if not select.select([daemon.stdout], [], [], 5)[0] or not daemon.stdout.readline().startswith(address):
            raise RuntimeError("The private session bus did not start")
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        def call(interface, method, params):
            return bus.call_sync("org.a11y.Bus", "/org/a11y/bus", interface, method, params,
                                 None, Gio.DBusCallFlags.NONE, 5000, None)
        call("org.freedesktop.DBus.Properties", "Set",
             GLib.Variant("(ssv)", ("org.a11y.Status", "IsEnabled", GLib.Variant("b", True))))
        atspi_address, = call("org.a11y.Bus", "GetAddress", None).unpack()
        os.environ["AT_SPI_BUS_ADDRESS"] = atspi_address
        client_env.update(DBUS_SESSION_BUS_ADDRESS=address, AT_SPI_BUS_ADDRESS=atspi_address,
                          XDG_RUNTIME_DIR=str(runtime), GSETTINGS_BACKEND="memory")
        Atspi.init()
        try:
            yield client_env
        finally:
            Atspi.exit()
    finally:
        stop(daemon)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--activate", help="invoke the single action of this named button")
    result = parser.add_mutually_exclusive_group()
    result.add_argument("--result", help="additional text label expected after the accessibility action")
    result.add_argument("--after", type=Path, help="complete set of rules for the tree after the action")
    parser.add_argument("protocol", choices=["wayland", "x11"])
    parser.add_argument("expected", type=Path)
    parser.add_argument("client", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.client[:1] == ["--"]:
        args.client.pop(0)
    if not args.client:
        parser.error("provide a native executable and any arguments")
    if bool(args.activate) != bool(args.result or args.after):
        parser.error("--activate requires one of --result or --after, and vice versa")
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-atspi-") as temp:
        verify(args, Path(temp))
