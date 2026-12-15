# SPDX-License-Identifier: Apache-2.0
"""Check stock clipped discovery and perform the ActionBar's removed-origin sequence."""

import argparse
import importlib.util
import json
from pathlib import Path
import tempfile
import time


path = Path(__file__).with_name("capture-orca.py")
spec = importlib.util.spec_from_file_location("capture", path)
capture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture)
common = capture.common


class EdgeReplay(capture.Replay):
    def observed_locus(self):
        phase = self.phase
        start = self.markers[phase]
        frame = {"window": self.window_path, "bus": self.bus, "pid": self.pid}

        def latest():
            trace = common.read_trace(self.output / "orca-focus.jsonl")
            return next((record for record in reversed(trace)
                         if record["phase"] == phase and record["ms"] >= start), None)
        try:
            observation = common.wait_for(latest, f"Orca observation in {phase}", timeout=0.8)
        except RuntimeError:
            return None
        if observation["scope"] == "fixture":
            assert observation["frame"] == frame, observation
        return observation

    def inspect(self, state=None):
        result = self.checkpoint(state)
        result["orca"] = self.observed_locus()
        result["origin"] = capture.describe(capture.node_of(self.host, capture.modal.SELECT))
        result["items"] = capture.describe(capture.node_of(self.host, "Items"))
        return result

    def before_exit(self, opened):
        return {}

    def fallback_target(self):
        items = capture.node_of(self.host, "Items")
        return items if items and common.focused(items) else None

    def fallback_locus(self, target):
        return self.locus(target.get_name())

    def verify_fallback_locus(self, removed):
        assert removed["orca"]["path"] == removed["fallbackProvider"]["path"], removed

    def clip_at_late(self, start_phase, sample_phase):
        self.mark(start_phase)
        state = self.command("clip")
        if not self.browser:
            def late():
                current = self.command("snapshot")
                return current if current["presented"] and not current["shown"] and (
                    current["exitMs"] >= 150 * capture.SLOWDOWN) else None
            state = common.wait_for(late, "150 ms of active native exit")
        self.mark(sample_phase)
        return self.inspect(state)

    def run(self):
        origin, held, action, initial = self.open_copy()
        opened = self.inspect()
        assert opened["active"] and opened["orca"]["scope"] == "fixture"
        additional = self.before_exit(opened)
        if self.args.remove_origin:
            self.command("remove-origin")
            common.wait_for(lambda: not capture.node_of(self.host, capture.modal.SELECT),
                            "the origin to disappear before dismissal")
            assert common.focused(held), "Removing the origin moved provider focus from Copy"

        clipped = self.clip_at_late("clip-start", "clipped")
        assert clipped["active"]
        stock = self.args.profile == "stock"
        if stock:
            assert clipped["copy"] is None and clipped["clear"] is None, "Unexpected stock clipped discovery"
        else:
            assert clipped["copy"]["path"] == opened["copy"]["path"]
            assert "focused" in clipped["copy"]["states"]
            assert "visible" in clipped["copy"]["states"]
            assert "showing" not in clipped["copy"]["states"]
            if not self.browser:
                assert clipped["copy"]["bounds"]["y"] >= 282, clipped["copy"]
            assert clipped["orca"] and clipped["orca"]["scope"] == "fixture", clipped
        before = clipped["app"]["copies"]
        result = capture.invoke(held, action)
        if not stock:
            assert result is True, result
            common.wait_for(lambda: self.command("snapshot")["copies"] == before + 1, "the held Copy callback")
        self.mark("held-after")
        time.sleep(0.25)
        after = self.inspect(self.command("snapshot"))
        assert after["app"]["presented"] and after["active"]
        assert after["app"]["copies"] - before == int(not stock), "Unexpected held callback count"
        if not stock:
            assert after["copy"], "Fresh provider inspection did not find Copy after the held callback"
            assert after["copy"]["path"] == opened["copy"]["path"], after
            assert "focused" in after["copy"]["states"], after
            assert after["orca"] and after["orca"]["scope"] == "fixture", after

        self.mark("removed")
        self.command("finish")

        def gone():
            state = self.command("snapshot")
            return state if not state["presented"] and not self.copy() else None
        common.wait_for(gone, "the removed ActionBar")
        target = None
        if self.args.remove_origin and not self.browser:
            common.wait_for(lambda: self.command("snapshot")["collection"], "focus restored to the Items list")
            target = common.wait_for(self.fallback_target, "fresh AT-SPI focus in Items")
        elif not self.args.remove_origin:
            common.wait_for(lambda: common.focused(origin), "provider focus restored to Select one")
        else:
            common.wait_for(lambda: self.command("snapshot")["active"] == "BODY", "Chromium's body fallback")
        self.mark("restored")
        if not self.args.remove_origin:
            self.locus(capture.modal.SELECT)
        elif not self.browser:
            self.fallback_locus(target)
        else:
            time.sleep(0.3)
        removed = self.inspect(self.command("snapshot"))
        assert removed["active"] and not removed["copy"] and not removed["clear"] and not removed["count"]
        assert removed["orca"], "Expected a current Orca observation after removal"
        if self.args.remove_origin:
            assert not removed["origin"]
            if not self.browser:
                assert removed["items"]["path"] == opened["items"]["path"], removed
                removed["fallbackProvider"] = capture.describe(self.fallback_target())
                assert removed["fallbackProvider"] and removed["fallbackProvider"]["path"] == target.path, removed
                self.verify_fallback_locus(removed)
                assert removed["app"]["restoreCollection"] == 1, removed
                assert removed["app"]["restoreOrigin"] == 0, removed
        elif not self.browser:
            assert removed["orca"]["path"] == removed["origin"]["path"], removed
            assert removed["app"]["restoreOrigin"] == 1, removed
        stale = capture.invoke(held, action)
        time.sleep(0.25)
        after_stale = self.command("snapshot")
        assert after_stale["copies"] == after["app"]["copies"], "A stale request reached Copy"
        receipt = {"profile": self.args.profile, "protocol": self.args.protocol, "removedOrigin": self.args.remove_origin,
                   "scope": {"window": self.window_path, "bus": self.bus, "pid": self.pid},
                   "phases": self.markers, "firstOrcaCopy": initial,
                   "opened": opened, "clipped": clipped, "heldAction": result, "afterInvoke": after,
                   "removed": removed, "staleAction": stale, "afterStale": after_stale, **additional}
        (self.output / "edge.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
        self.command("quit")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("profile", choices=("browser", "stock", "extended-reader"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--executable", type=Path)
    parser.add_argument("--remove-origin", action="store_true")
    parser.set_defaults(directed_focus=False)
    args = parser.parse_args()
    if (args.profile == "browser") == bool(args.executable):
        parser.error("Supply an executable only for a native profile.")
    if args.profile == "extended-reader" and not args.remove_origin:
        parser.error("Use --remove-origin for this extended replay.")
    with tempfile.TemporaryDirectory(prefix="bar-orca-edge-", dir="/tmp") as runtime:
        capture.run(args, Path(runtime), EdgeReplay)


if __name__ == "__main__":
    main()
