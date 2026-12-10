"""Regression tests for smoke evidence that can be checked without a display."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
from subprocess import TimeoutExpired
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
from unittest.mock import Mock, patch

from isolated import wait_for_server
from smoke import (
    RENDERED, RENDERED_FRAME, SOFTWARE, client_environment, main, slint_diagnostics, smoke,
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



class PrivateServerReadinessTests(unittest.TestCase):
    def test_xvfb_can_answer_after_a_timed_out_first_query(self):
        server, endpoint = Mock(), Mock()
        server.poll.return_value = None
        endpoint.is_socket.return_value = True
        info = "X.Org version: 21.1.17\n"
        with TemporaryDirectory() as directory, patch("isolated.query", side_effect=[
            TimeoutExpired("xdpyinfo", 2), info,
        ]) as query:
            result = wait_for_server("x11", server, endpoint, Path(directory) / "server.log", {})
            self.assertEqual(result, "X.Org Xvfb 21.1.17")
            self.assertEqual((Path(directory) / "xdpyinfo.log").read_text(), info)
            self.assertEqual(query.call_count, 2)

    def test_unanswered_xvfb_queries_stop_at_the_original_deadline(self):
        server, endpoint = Mock(), Mock()
        server.poll.return_value = None
        endpoint.is_socket.return_value = True
        with patch("isolated.time.monotonic", side_effect=[0, 0, 9.75, 10]), \
                patch("isolated.time.sleep"), \
                patch("isolated.query", side_effect=TimeoutExpired("xdpyinfo", 2)) as query:
            with self.assertRaisesRegex(RuntimeError, "timed out waiting for a private display server"):
                wait_for_server("x11", server, endpoint, Path("server.log"), {})
            self.assertEqual([call.kwargs["timeout"] for call in query.call_args_list], [2, 0.25])

    def test_xwayland_and_exited_servers_still_fail(self):
        server, endpoint = Mock(), Mock()
        endpoint.is_socket.return_value = True
        with TemporaryDirectory() as directory:
            log = Path(directory) / "server.log"
            server.poll.return_value = None
            with patch("isolated.query", return_value="X.Org version: 21.1\n  XWAYLAND  (opcode: 156)\n"):
                with self.assertRaisesRegex(RuntimeError, "expected standalone X.Org"):
                    wait_for_server("x11", server, endpoint, log, {})
            server.poll.return_value = 1
            with self.assertRaisesRegex(RuntimeError, "display server exited with status 1"):
                wait_for_server("x11", server, endpoint, log, {})


class SmokeReceiptTests(unittest.TestCase):
    def test_live_frame_and_exit_are_independent_cli_options(self):
        for flags in ([], ["--require-live-frame"], ["--require-exit"], ["--require-live-frame", "--require-exit"]):
            with self.subTest(flags=flags), TemporaryDirectory() as directory:
                logs = str(Path(directory) / "logs")
                argv = ["smoke.py", *flags, "--logs", logs, "wayland", "--", "client"]
                with patch("sys.argv", argv), patch("smoke.shutil.which", return_value="/usr/bin/strace"), \
                        patch("smoke.session", return_value=({}, Path("/test"), None)), patch("smoke.smoke") as probe:
                    self.assertEqual(main(), 0)
                probe.assert_called_once()
                self.assertEqual(probe.call_args.kwargs["require_live_frame"], "--require-live-frame" in flags)
                self.assertEqual(probe.call_args.kwargs["require_exit"], "--require-exit" in flags)

    def probe(self, logs, status, *, require_exit, record_receipt=True):
        endpoint = logs / "wayland-0"
        env = {"WAYLAND_DISPLAY": "wayland-0"}
        image = {"path": "/actual-native-client", "sha256": "abcd"}
        client = Mock(pid=123, poll=Mock(side_effect=[None, status]))
        connection = f'connect(3, {{sa_family=AF_UNIX, sun_path="{endpoint}"}}, 25) = 0\n'

        def spawn(command, *, stdout, **kwargs):
            trace = Path(command[command.index("-o") + 1])
            trace.with_name(f"{trace.name}.{client.pid}").write_text(connection)
            stdout.write((WAYLAND_COMMIT + "Slint: Build config: debug; Backend: software\n"
                          "average frames per second: 1 details from last frame\n"
                          f"fixture: exit status {status}\n").encode())
            stdout.flush()
            return client

        with patch("smoke.subprocess.Popen", side_effect=spawn), patch("smoke.stop_client"), \
                patch("smoke.executable_identity", return_value=image) as identity, \
                patch("smoke.time.sleep"), redirect_stdout(StringIO()):
            smoke("wayland", ["env", "native-client"], 15, logs, env, endpoint, "WSLg",
                  require_exit=require_exit, record_receipt=record_receipt)
            if record_receipt:
                identity.assert_called_once_with(client.pid)
            else:
                identity.assert_not_called()

    def test_receipt_records_traced_image_and_verified_exit(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            self.probe(logs, 0, require_exit=True)
            receipt = json.loads((logs / "wayland.receipt.json").read_text())
            self.assertEqual(receipt["executable"], {"path": "/actual-native-client", "sha256": "abcd"})
            self.assertEqual(receipt["completion"], {"mode": "require-exit", "verified_exit_code": 0})
            self.assertEqual(receipt["display"], {
                "variable": "WAYLAND_DISPLAY", "value": "wayland-0",
                "connected_socket": str(logs / "wayland-0"),
                "projected_socket": str(logs / "wayland-0"),
            })
            self.assertIn("committed wl_shm buffer", receipt["evidence"]["window"])
            self.assertIn("average frames per second: 1", receipt["evidence"]["frame"])
            self.assertTrue(all((logs / name).is_file() for name in receipt["logs"].values()))

    def test_frame_only_receipt_does_not_attest_exit(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            self.probe(logs, 0, require_exit=False)
            receipt = json.loads((logs / "wayland.receipt.json").read_text())
            self.assertEqual(receipt["completion"], {"mode": "frame-only", "verified_exit_code": None})

    def test_failed_exit_leaves_raw_logs_without_a_receipt(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            with self.assertRaisesRegex(RuntimeError, "after rendering.*status 7"):
                self.probe(logs, 7, require_exit=True)
            self.assertFalse((logs / "wayland.receipt.json").exists())
            self.assertTrue((logs / "wayland.connect.123").exists())
            self.assertTrue((logs / "wayland.log").exists())

    def test_legacy_call_does_not_inspect_the_executable_or_write_a_receipt(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            self.probe(logs, 0, require_exit=False, record_receipt=False)
            self.assertFalse((logs / "wayland.receipt.json").exists())

    def test_callable_failed_reuse_preserves_successful_receipt_and_logs(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            self.probe(logs, 0, require_exit=True)
            before = {path.name: path.read_bytes() for path in logs.iterdir()}
            with self.assertRaisesRegex(FileExistsError, "cannot reuse wayland receipt artifacts"):
                self.probe(logs, 7, require_exit=True)
            after = {path.name: path.read_bytes() for path in logs.iterdir()}
            self.assertEqual(before, after)

    def test_receipt_mode_rejects_each_kind_of_preexisting_artifact_before_launch(self):
        for name in ("wayland.log", "wayland.connect", "wayland.connect.77",
                     "wayland.receipt.json", "wayland.receipt.tmp"):
            with self.subTest(name=name), TemporaryDirectory() as directory:
                logs = Path(directory)
                artifact = logs / name
                artifact.write_bytes(b"previous evidence\n")
                with patch("smoke.subprocess.Popen") as launch:
                    with self.assertRaises(FileExistsError):
                        smoke("wayland", ["false"], 15, logs, {}, logs / "wayland-0", "WSLg",
                              record_receipt=True)
                launch.assert_not_called()
                self.assertEqual(list(logs.iterdir()), [artifact])
                self.assertEqual(artifact.read_bytes(), b"previous evidence\n")

    def test_concurrent_receipt_runs_cannot_both_launch_after_an_empty_precheck(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            barrier = Barrier(2)
            original_iterdir = Path.iterdir

            def read_before_either_attempt_opens(path):
                entries = tuple(original_iterdir(path))
                barrier.wait(timeout=5)
                return iter(entries)

            def attempt(_):
                with self.assertRaises((FileExistsError, RuntimeError)) as failure:
                    smoke("wayland", ["false"], 15, logs, {}, logs / "wayland-0", "WSLg",
                          record_receipt=True)
                return type(failure.exception)

            with patch.object(Path, "iterdir", read_before_either_attempt_opens), \
                    patch("smoke.subprocess.Popen", side_effect=RuntimeError("launch attempted")) as launch, \
                    ThreadPoolExecutor(max_workers=2) as pool:
                failures = list(pool.map(attempt, range(2)))
            self.assertCountEqual(failures, [FileExistsError, RuntimeError])
            launch.assert_called_once()

    def test_legacy_call_reuses_its_raw_logs(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            self.probe(logs, 0, require_exit=False, record_receipt=False)
            before = (logs / "wayland.log").read_bytes()
            with self.assertRaisesRegex(RuntimeError, "after rendering.*status 7"):
                self.probe(logs, 7, require_exit=True, record_receipt=False)
            self.assertNotEqual((logs / "wayland.log").read_bytes(), before)
            self.assertFalse((logs / "wayland.receipt.json").exists())

    def test_existing_log_directory_is_rejected_before_session_or_writes(self):
        with TemporaryDirectory() as directory:
            logs = Path(directory)
            receipt = logs / "wayland.receipt.json"
            receipt.write_text("existing receipt")
            with patch("sys.argv", ["smoke.py", "--logs", directory, "wayland", "--", "false"]), \
                    patch("smoke.shutil.which", return_value="/usr/bin/strace"), \
                    patch("smoke.session") as session, redirect_stderr(StringIO()):
                with self.assertRaises(SystemExit) as failure:
                    main()
            self.assertEqual(failure.exception.code, 2)
            session.assert_not_called()
            self.assertEqual(receipt.read_text(), "existing receipt")


if __name__ == "__main__":
    unittest.main()
