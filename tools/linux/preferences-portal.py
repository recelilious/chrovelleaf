#!/usr/bin/env python3
"""Exercise asynchronous settings on a disposable session bus."""

import argparse
import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import time

from dbus_next import Message, MessageType, Variant
from dbus_next.aio import MessageBus
from dbus_next.constants import RequestNameReply
from dbus_next.service import ServiceInterface, method, signal


NAMESPACE = "org.freedesktop.appearance"
SETTINGS = "org.freedesktop.portal.Settings"
PORTAL_PATH = "/org/freedesktop/portal/desktop"


class Settings(ServiceInterface):
    def __init__(self):
        super().__init__(SETTINGS)
        self.values = {"color-scheme": 2, "reduced-motion": 0}
        self.reads = []

    @method()
    def Read(self, namespace: "s", key: "s") -> "v":
        self.reads.append({"namespace": namespace, "key": key, "value": self.values[key]})
        return Variant("v", Variant("u", self.values[key]))

    def reject_missing_setting(self, message):
        if (message.message_type == MessageType.METHOD_CALL
                and message.path == PORTAL_PATH
                and message.interface == SETTINGS and message.member == "Read"
                and message.signature == "ss"):
            namespace, key = message.body
            if namespace != NAMESPACE or key not in self.values:
                return Message.new_error(message, "org.freedesktop.portal.Error.NotFound", "Setting unavailable")
        return None

    @signal()
    def SettingChanged(self, namespace: "s", key: "s", value: "v") -> "ssv":
        return [namespace, key, value]

    def change(self, key, value):
        self.values[key] = value
        self.SettingChanged(NAMESPACE, key, Variant("u", value))


async def expect(client, scheme, motion):
    expected = f"SystemPreferences {{ color_scheme: {scheme}, reduced_motion: {motion}, forced_colors: None }}"
    while line := await asyncio.wait_for(client.stdout.readline(), 5):
        if line.decode().strip() == expected:
            print(expected)
            return
    raise AssertionError(f"client exited before delivering {expected}")


def validate_overlay_timeline(signals, events, reads):
    motion_reads = [read["value"] for read in reads if read["key"] == "reduced-motion"]
    assert len(motion_reads) >= 2 and (motion_reads[0], motion_reads[-1]) == (0, 0)
    bus = iter(signals)
    ui = iter(events)
    measurements = []

    def next_signal(step, reduced):
        record = next(bus, None)
        assert record and (record["step"], record["themeReduced"]) == (step, reduced), (
            f"expected portal signal {step}={reduced}, got {record}"
        )
        assert record["signalUs"] >= record["requestUs"]
        return record

    def next_ui(event, kind=None, step=None):
        record = next(ui, None)
        assert record and (record["event"], record.get("kind"), record.get("step")) == (event, kind, step), (
            f"expected overlay UI event {(event, kind, step)}, got {record}"
        )
        return record

    def next_delivery(kind, step, reduced):
        delivery = next_ui("delivery", kind, step)
        assert delivery["uiThread"]
        assert delivery["themeReduced"] is reduced
        if step != "initial":
            signal = next_signal(step, reduced)
            elapsed = delivery["deliveredUs"] - signal["signalUs"]
            assert elapsed >= 0, "UI callback preceded the D-Bus signal"
            measurements.append({**delivery, "signalToUiUs": elapsed})
        return delivery

    def check_focus(paint, kind, opened):
        assert not paint["outsideFocus"]
        assert paint["childFocus"] is (opened and kind != 2)
        assert paint["originFocus"] is (not opened or kind == 2)

    next_delivery(0, "initial", False)
    for kind in range(3):
        phases = ("delay", "entry", "exit") if kind == 0 else ("entry", "exit")
        for phase in phases:
            opened = phase != "exit"
            endpoint = 1.0 if opened else 0.0
            for override in (True, False):
                step = f"override-{phase}" if override else phase
                before = next_ui("paint", kind, f"{step}-before")
                delivery = next_delivery(kind, step, True)
                first = next_ui("paint", kind, f"{step}-first")
                assert before["sampledUs"] <= delivery["deliveredUs"] <= first["sampledUs"]
                measurements[-1]["uiToFirstSampleUs"] = first["sampledUs"] - delivery["deliveredUs"]
                if phase == "delay":
                    assert before["opacity"] == delivery["before"] == before["redPixels"] == 0
                    assert 0 < delivery["transitionMs"] < 160
                else:
                    assert before["redPixels"] > 0
                    assert 0 < before["opacity"] < 1 and 0.02 < delivery["before"] < 0.99
                if override:
                    assert delivery["after"] != endpoint
                    continues = next_ui("paint", kind, f"{step}-continues")
                    assert (continues["opacity"] - delivery["after"]) * (1 if opened else -1) >= 0.0499
                else:
                    assert delivery["after"] == first["opacity"] == endpoint
                    assert (first["redPixels"] > 0) is opened, f"{step} first paint red-pixel mismatch"
                    if phase == "delay":
                        assert before["cornerRed"] > first["cornerRed"]
                        assert abs(before["y"] - first["y"] - 20) < 0.1
                    if not opened:
                        assert first["cornerRed"] == 128
                end = next_ui("paint", kind, f"{step}-end")
                assert end["opacity"] == endpoint
                check_focus(end, kind, opened)
                clear = next_delivery(kind, "clear", False)
                stable = next_ui("paint", kind, f"{step}-clear")
                assert end["sampledUs"] <= clear["deliveredUs"] <= stable["sampledUs"]
                assert clear["before"] == clear["after"] == stable["opacity"] == endpoint
                for field in ("redPixels", "cornerRed", "y", "restored"):
                    assert stable[field] == end[field], f"{step} clear changed {field}"
                check_focus(stable, kind, opened)

    next_delivery(2, "before-drop", True)
    next_signal("while-dropped", False)
    dropped = next_ui("dropped")
    assert dropped["themeReduced"] is True and dropped["callback"] is False
    next_delivery(2, "initial", False)
    for kind in range(3):
        local = next_ui("paint", kind, "local-after-resubscribe")
        assert local["opacity"] == 1 and local["redPixels"] > 0
        check_focus(local, kind, True)
    assert next(bus, None) is None and next(ui, None) is None, "unexpected trailing portal evidence"
    return measurements


def write_overlay_timeline(protocol, output, signals, reads):
    client_log = output / "client" / f"{protocol}.log"
    events = [json.loads(line) for line in client_log.read_text().splitlines()
              if line.startswith('{"event":')]
    measurements = validate_overlay_timeline(signals, events, reads)
    (output / "timeline.json").write_text(
        json.dumps({"protocol": protocol, "reads": reads, "signals": signals, "measurements": measurements,
                    "events": events}, indent=2) + "\n", encoding="utf-8",
    )


async def run_overlay(binary, protocol, output, env, settings):
    output.mkdir()
    signals = []
    completed = asyncio.get_running_loop().create_future()

    async def receive(reader, writer):
        try:
            with (output / "signals.jsonl").open("x", encoding="utf-8") as log:
                while line := await reader.readline():
                    step, value, requested_us = line.decode().split()
                    assert value in ("0", "1")
                    value = int(value)
                    assert value != settings.values["reduced-motion"], "request repeats the portal setting"
                    signal_us = time.time_ns() // 1000
                    settings.change("reduced-motion", value)
                    event = {"step": step, "themeReduced": bool(value), "requestUs": int(requested_us),
                             "signalUs": signal_us}
                    signals.append(event)
                    print(json.dumps(event), file=log, flush=True)
        except Exception as error:
            completed.set_exception(error)
        else:
            completed.set_result(None)
        finally:
            writer.close()
            await writer.wait_closed()

    with tempfile.TemporaryDirectory(prefix="chrovelleaf-portal-") as directory:
        endpoint = str(Path(directory) / "overlay")
        env = {**env, "CHROVELLEAF_OVERLAY_PORTAL_SOCKET": endpoint, "SLINT_SCALE_FACTOR": "1"}
        runner = Path(__file__).with_name("smoke.py")
        client_args = ["--portal", "--frameless"] if protocol == "wayland" else ["--portal"]
        async with await asyncio.start_unix_server(receive, endpoint):
            smoke = await asyncio.create_subprocess_exec(
                sys.executable, "-B", runner, "--require-exit", "--require-live-frame",
                "--timeout", "32", "--logs", output / "client", protocol, "--", binary,
                *client_args, env=env,
            )
            try:
                status = await asyncio.wait_for(smoke.wait(), 35)
                if status != 0:
                    raise RuntimeError(f"projected overlay smoke exited with status {status}")
                await asyncio.wait_for(completed, 2)
            finally:
                if smoke.returncode is None:
                    smoke.terminate()
                    await smoke.wait()
    write_overlay_timeline(protocol, output, signals, settings.reads)


async def main(binary, action_bar=None, overlay=None, output=None):
    bus = await asyncio.create_subprocess_exec(
        "dbus-daemon", "--session", "--nofork", "--print-address=1",
        stdout=asyncio.subprocess.PIPE,
    )
    try:
        address = (await asyncio.wait_for(bus.stdout.readline(), 5)).decode().strip()
        if not address.startswith("unix:"):
            raise RuntimeError("The private D-Bus did not provide a Unix address")
        portal = await MessageBus(bus_address=address).connect()
        settings = Settings()
        if action_bar:
            settings.values["reduced-motion"] = 1
        portal.add_message_handler(settings.reject_missing_setting)
        portal.export(PORTAL_PATH, settings)
        if await portal.request_name("org.freedesktop.portal.Desktop") != RequestNameReply.PRIMARY_OWNER:
            raise RuntimeError("Could not own the portal name on the private D-Bus")
        env = {**os.environ, "DBUS_SESSION_BUS_ADDRESS": address, "SLINT_BACKEND": "winit-software"}
        if overlay:
            try:
                await run_overlay(binary, overlay, output, env, settings)
            finally:
                portal.disconnect()
            return
        if action_bar:
            env["ACTIONBAR_SYSTEM_MOTION"] = "reduce"
            script = Path(__file__).with_name("capture-actions.py")
            client = await asyncio.create_subprocess_exec(
                sys.executable, "-B", script, action_bar, output, binary, "--collection-lifecycle", env=env,
            )
            try:
                assert await asyncio.wait_for(client.wait(), 35) == 0
            finally:
                if client.returncode is None:
                    client.terminate()
                    await client.wait()
                portal.disconnect()
            return
        client = await asyncio.create_subprocess_exec(
            binary, "--smoke", env=env, stdout=asyncio.subprocess.PIPE,
        )
        try:
            await expect(client, "Some(Light)", "None")
            settings.change("color-scheme", 1)
            await expect(client, "Some(Dark)", "None")
            settings.change("reduced-motion", 1)
            await expect(client, "Some(Dark)", "Some(true)")
            settings.change("reduced-motion", 0)
            await expect(client, "Some(Dark)", "None")
            assert await asyncio.wait_for(client.wait(), 5) == 0
        finally:
            if client.returncode is None:
                client.terminate()
                await client.wait()
            portal.disconnect()
    finally:
        if bus.returncode is None:
            bus.terminate()
            await bus.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", help="path to the native-preferences example binary")
    fixtures = parser.add_mutually_exclusive_group()
    fixtures.add_argument("--action-bar", choices=("wayland", "x11"), help="capture the action fixture with reduced motion")
    fixtures.add_argument("--overlay", choices=("wayland", "x11"), help="verify interrupted overlay motion")
    parser.add_argument("--output", type=Path, help="output directory for the selected fixture")
    args = parser.parse_args()
    if bool(args.action_bar or args.overlay) != bool(args.output):
        parser.error("--output must accompany --action-bar or --overlay")
    asyncio.run(main(args.binary, args.action_bar, args.overlay, args.output))
