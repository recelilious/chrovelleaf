#!/usr/bin/env python3
"""Exercise asynchronous settings on a disposable session bus."""

import argparse
import asyncio
import os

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

    @method()
    def Read(self, namespace: "s", key: "s") -> "v":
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


async def main(binary):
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
        portal.add_message_handler(settings.reject_missing_setting)
        portal.export(PORTAL_PATH, settings)
        if await portal.request_name("org.freedesktop.portal.Desktop") != RequestNameReply.PRIMARY_OWNER:
            raise RuntimeError("Could not own the portal name on the private D-Bus")
        env = {**os.environ, "DBUS_SESSION_BUS_ADDRESS": address, "SLINT_BACKEND": "winit-software"}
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
    asyncio.run(main(parser.parse_args().binary))
