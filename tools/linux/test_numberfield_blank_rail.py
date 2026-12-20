# SPDX-License-Identifier: Apache-2.0
"""Exercise the blank-surface guard without sending operating system input."""

from pathlib import Path
import runpy
import unittest
from unittest.mock import Mock


driver_code = runpy.run_path(str(Path(__file__).with_name("check-numberfield-wslg-input.py")))
guarded_press = driver_code["guarded_blank_press"]


def move(x, y):
    return f"CursorMoved {{ position: PhysicalPosition {{ x: {x}, y: {y} }} }} Pointer"


class ProjectedBlankTest(unittest.TestCase):
    def test_only_passes_the_projected_screen_point(self):
        driver = Mock()
        guarded_press(driver, 7, [-200, 435], [move(26, 18), move(620, 260)], (620, 260))
        driver.send.assert_called_once_with("numeric-press", hwnd=7, x=-200, y=435)

    def test_rejects_blank_region_boundaries_and_the_last_tab_sentinel(self):
        for point in [(520, 240), (304, 211), (680, 230), (300, 250), (620, 355)]:
            with self.subTest(point=point):
                driver = Mock()
                with self.assertRaises(RuntimeError):
                    guarded_press(driver, 7, [722, 338], [move(*point)], point)
                driver.send.assert_not_called()

    def test_never_presses_on_interrupted_or_displaced_motion(self):
        for last in [
                move(620, 260), move(115, 81), move(-1, -1), "CursorMoved (invalid)", "Focused(false) Keyboard",
                "CursorLeft { device_id: DeviceId(2) } Pointer", "MouseInput { state: Pressed } Pointer"]:
            with self.subTest(last=last):
                driver = Mock()
                with self.assertRaises(RuntimeError):
                    guarded_press(driver, 7, [722, 338], [move(580, 225), last], (580, 225))
                driver.send.assert_not_called()

    def test_missing_motion_does_not_press(self):
        driver = Mock()
        with self.assertRaises(RuntimeError):
            guarded_press(driver, 7, [722, 338], [], (580, 225))
        driver.send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
