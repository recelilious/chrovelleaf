"""Regression tests for smoke evidence that can be checked without a display."""

import unittest

from smoke import (
    RENDERED, RENDERED_FRAME, SOFTWARE, client_environment, slint_diagnostics,
    wayland_toplevel_frame, xwayland_extension,
)


WAYLAND_COMMIT = """
 -> xdg_wm_base#13.get_xdg_surface(new id xdg_surface#27, wl_surface#26)
 -> xdg_surface#27.get_toplevel(new id xdg_toplevel#28)
 -> xdg_surface#27.ack_configure(2)
 -> wl_shm_pool#51.create_buffer(new id wl_buffer#54, 0, 320, 160, 1280, 1)
 -> wl_surface#26.frame(new id wl_callback#20)
 -> wl_surface#26.attach(wl_buffer#54, 0, 0)
 -> wl_surface#26.commit()
"""


class SmokeEvidenceTests(unittest.TestCase):
    def test_protocol_timestamps_do_not_split_renderer_evidence(self):
        for timestamp in ("[  7268.085]", "[06:47:55.270878]"):
            with self.subTest(timestamp=timestamp):
                event = f"{timestamp} wl_registry#20.global(1, \"wl_compositor\", 4)\n"
                log = (
                    event + "Slint: Build config: " + event + "debug" + event
                    + "; Backend: " + event + "software" + event + "\n"
                    + "average frames per second: 28 details from last frame\n"
                )
                diagnostics = slint_diagnostics(log)
                self.assertIsNotNone(SOFTWARE.search(diagnostics))
                self.assertIsNotNone(RENDERED.search(diagnostics))
                self.assertNotIn("wl_registry", diagnostics)

    def test_wayland_frame_callback_matches_the_committed_surface(self):
        pending = WAYLAND_COMMIT + "wl_callback#44.done(33)\n"
        self.assertIsNone(wayland_toplevel_frame(pending, require_callback=True))
        evidence = wayland_toplevel_frame(pending + "wl_callback#20.done(42)\n", require_callback=True)
        self.assertIn("compositor frame callback wl_callback#20 done", evidence)

    def test_buffer_on_a_different_surface_does_not_count(self):
        unrelated = WAYLAND_COMMIT.replace("wl_surface#26.attach", "wl_surface#12.attach")
        self.assertIsNone(wayland_toplevel_frame(unrelated + "wl_callback#20.done(42)\n"))

    def test_wslg_wayland_can_report_a_commit_before_its_callback(self):
        self.assertIn("committed wl_shm buffer", wayland_toplevel_frame(WAYLAND_COMMIT))

    def test_live_frame_report_requires_a_nonzero_count(self):
        self.assertIsNone(RENDERED_FRAME.search("average frames per second: 0 \n"))
        self.assertIsNotNone(RENDERED_FRAME.search("average frames per second: 11 details from last frame\n"))

    def test_x11_servers_are_distinguished_by_the_xwayland_extension(self):
        self.assertTrue(xwayland_extension("    XWAYLAND  (opcode: 151)"))
        self.assertFalse(xwayland_extension("X.Org version: 21.1.26"))

    def test_client_keeps_only_the_chosen_display(self):
        env = {"DISPLAY": ":0", "WAYLAND_DISPLAY": "wayland-0", "WAYLAND_SOCKET": "7"}
        wayland = client_environment("wayland", env)
        self.assertEqual(wayland["WAYLAND_DISPLAY"], "wayland-0")
        self.assertNotIn("DISPLAY", wayland)
        self.assertNotIn("WAYLAND_SOCKET", wayland)
        x11 = client_environment("x11", env)
        self.assertEqual(x11["DISPLAY"], ":0")
        self.assertNotIn("WAYLAND_DISPLAY", x11)
        self.assertNotIn("WAYLAND_SOCKET", x11)


if __name__ == "__main__":
    unittest.main()
