# SPDX-License-Identifier: Apache-2.0
import json
import unittest

from numberfield_restore_check import (
    check_host, check_restore_motion, check_winit, check_wire, expected_input, hover_control,
)
from numberfield_restore_reference import REFERENCE, load


FOCUS = "Focused(true) Keyboard"
ENTER = "CursorEntered { device_id: DeviceId(2) } Keyboard"


def move(x, y, device=2):
    return (f"CursorMoved {{ device_id: DeviceId({device}), "
            f"position: PhysicalPosition {{ x: {x}, y: {y} }} }} Pointer")


class EditorRestoreTest(unittest.TestCase):
    def test_pinned_restore_and_separate_hover_control(self):
        for theme in ("light", "dark"):
            rows = load(REFERENCE, theme)
            self.assertEqual(len(rows), 37)
            self.assertEqual([r["state"]["ring"] for r in rows if r["phase"].endswith("-restore")],
                             [0, 2, 0, 2])
            controls = hover_control(rows)
            self.assertEqual([r["state"]["ring"] for r in controls], [0, 0, None, 2, 2, 0])
            self.assertEqual(expected_input(controls[-2]), [])
            self.assertEqual(expected_input(controls[-1]), [("Mouse", True), ("Mouse", False)])

    def test_late_wayland_entry_requires_the_same_surface_device_and_position(self):
        lines = [FOCUS, ENTER, move(26, 18)]
        wire = "wl_pointer#9.enter(21, wl_surface#1, 26, 18)"

        def check(events, segment):
            check_restore_motion(events, segment, "keyboard-inside-restore", "wayland", (26, 18), "wl_surface#1")

        check(lines, wire)
        for events, segment in [
                (lines[1:] + lines[:1], wire),
                (lines[:1], wire),
                (lines[:-1], wire),
                (lines[:2] + [move(80, 80)], wire),
                (lines[:2] + [move(26, 18, 3)], wire),
                (lines, wire.replace("surface#1", "surface#2")),
                (lines, "")]:
            with self.assertRaises(ValueError):
                check(events, segment)

    def test_x11_outside_must_exercise_stale_position_without_entry(self):
        def check(events):
            check_restore_motion(events, "", "keyboard-outside-restore", "x11", (115, 81), None)

        check([FOCUS, move(115, 81)])
        for lines in [[FOCUS], [FOCUS, ENTER, move(115, 81)], [move(115, 81), FOCUS],
                      [FOCUS, move(-1, -1)], [FOCUS, move(115, 81), move(100, 90)]]:
            with self.assertRaises(ValueError):
                check(lines)

    def test_rejects_unrelated_input_and_wrong_click_point(self):
        down = "MouseInput { state: Pressed, button: Left } Pointer"
        up = down.replace("Pressed", "Released")
        expected = [("Mouse", True), ("Mouse", False)]
        check_winit([move(115, 81), down, up], "pointer-entry", expected, (115, 81))
        for events in [[move(26, 18), down, up], [down, up], [move(115, 81), down],
                       [move(115, 81), down, up, FOCUS]]:
            with self.assertRaises(ValueError):
                check_winit(events, "pointer-entry", expected, (115, 81))
        with self.assertRaises(ValueError):
            check_winit([FOCUS, down, up], "pointer-restore", [], (115, 81))
        with self.assertRaises(ValueError):
            check_winit([move(115, 81), down, up], "between samples", [], None)

    def test_outside_requires_geometric_exclusion_and_actual_hit(self):
        receipt = {"projected_hwnd": 12, "peer": None}
        for xy, hit, valid in [([22, 40], 44, True), ([22, 40], 12, False), ([125, 40], 44, False)]:
            cursor = {"hwnd": 12, "foreground": 12, "hit": hit, "point": xy, "bounds": [100, 20, 500, 400]}
            row = {"phase": "keyboard-outside-restore", "cursor": cursor}
            actions = [
                {"operation": "restore", "request": {"hwnd": 12}, "reply": '{"hwnd":12,"minimized":false}'},
                {"operation": "cursor", "request": {"hwnd": 12}, "reply": json.dumps(cursor)}]
            if valid:
                check_host(actions, row, receipt, [])
            else:
                with self.assertRaises(ValueError):
                    check_host(actions, row, receipt, [])

    def test_wayland_key_identity_and_order(self):
        edges = expected_input({"phase": "keyboard-outside-tab-out", "input": "SendInput Shift+Tab"})
        wire = "\n".join(f"wl_keyboard#9.key(1, 1, {code}, {state})"
                         for code, state in [(42, 1), (15, 1), (15, 0), (42, 0)])
        check_wire(wire, edges)
        for incomplete in [wire.replace("15, 1", "105, 1"), wire.replace("42, 0", "42, 1"),
                           wire.replace("keyboard#9", "keyboard#8", 1)]:
            with self.assertRaises(ValueError):
                check_wire(incomplete, edges)


if __name__ == "__main__":
    unittest.main()
