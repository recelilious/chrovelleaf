# SPDX-License-Identifier: Apache-2.0
"""Optional Orca locus and muted Speech Dispatcher observations for ListView."""

import importlib.util
import json
from pathlib import Path
import sys


class TabReader:
    def __init__(self, stack, runtime, env, output):
        probes = Path(__file__).resolve().parents[1] / "button-orca-pending"
        spec = importlib.util.spec_from_file_location("orca_capture", probes / "capture.py")
        self.common = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.common)
        self.output = output.resolve()
        self.output.mkdir()
        self.stack = stack
        self.script = probes / "orca-speech.py"
        self.marker = runtime / "focus-target.json"
        self.times = {}
        self.env = dict(env, XDG_CONFIG_HOME=str(runtime / "config"), XDG_CACHE_HOME=str(runtime / "cache"),
                        XDG_DATA_HOME=str(runtime / "data"), XDG_STATE_HOME=str(runtime / "state"),
                        TMPDIR=str(runtime), NO_AT_BRIDGE="0", CHROVELLEAF_READER_FOCUS_TARGET=str(self.marker))
        for key in ("GTK_MODULES", "GNOME_ACCESSIBILITY", "SPEECHD_CMD", "DBUS_STARTER_BUS_TYPE", "WAYLAND_DEBUG"):
            self.env.pop(key, None)
        # Keep Speech Dispatcher's high-volume voice discovery logs off mounted drives.
        service = runtime / "speech-logs"
        service.mkdir()
        stack.enter_context(self.common.speech_session(runtime, service, self.env, startup_timeout=120))
        self.env["CHROVELLEAF_READER_SPEECH"] = str(self.output / "speech.jsonl")

    def mark(self, phase):
        staging = self.marker.with_suffix(".next")
        staging.write_text(json.dumps({"phase": phase, **self.frame}), encoding="utf-8")
        staging.replace(self.marker)
        self.times[phase] = self.common.millis()

    def start(self, grid, pid):
        frame = grid
        while frame and frame.get_role() != self.common.Atspi.Role.FRAME:
            frame = frame.get_parent()
        if frame is None or frame.get_process_id() != pid:
            raise RuntimeError("No fixture-owned frame for the reader")
        self.frame = {"window": frame.path, "pid": pid, "bus": frame.app.bus_name}
        self.mark("start")
        self.process = self.stack.enter_context(self.common.command(
            [sys.executable, str(self.script)], self.env, self.output / "orca.log"))

        def ready():
            if self.process.poll() is not None:
                raise RuntimeError("Orca stopped during startup")
            # Orca can submit its greeting before the event loop starts tracking focus.
            return (self.common.read_trace(self.output / "orca-focus.jsonl")
                    and any(s["code"] == 225 for s in self.common.read_trace(self.output / "speech.jsonl")))

        self.common.wait_for(ready, "Orca locus tracking and private speech startup", 45)

    def report(self):
        if self.process.poll() is not None:
            raise RuntimeError("Orca stopped during traversal")
        self.mark("end")
        return {"frame": self.frame, "times": self.times,
                "focus": self.common.read_trace(self.output / "orca-focus.jsonl"),
                "speech": self.common.read_trace(self.output / "speech.jsonl")}
