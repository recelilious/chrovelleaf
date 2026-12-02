import unittest

from smoke import RENDERED, SOFTWARE, slint_diagnostics


class SlintDiagnosticsTest(unittest.TestCase):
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
