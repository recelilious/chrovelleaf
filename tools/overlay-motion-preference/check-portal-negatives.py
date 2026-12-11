#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Check that the portal verifier rejects omissions from an actual client timeline."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import runpy


def drop_case(signals, events):
    kind, step = 1, "override-exit"
    start = next(i for i, event in enumerate(events)
                 if (event.get("kind"), event.get("step")) == (kind, f"{step}-before"))
    end = next(i for i, event in enumerate(events[start:], start)
               if (event.get("kind"), event.get("step")) == (kind, f"{step}-clear"))
    # The portal emits one reduction and one clear per case before the drop test.
    first_signal = sum(event["event"] == "delivery" and event["step"] != "initial"
                       for event in events[:start])
    assert [row["step"] for row in signals[first_signal:first_signal + 2]] == [step, "clear"]
    return signals[:first_signal] + signals[first_signal + 2:], events[:start] + events[end + 1:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("timeline", type=Path, help="timeline.json from the projected overlay runner")
    args = parser.parse_args()
    timeline = json.loads(args.timeline.read_text(encoding="utf-8"))
    module = Path(__file__).resolve().parents[1] / "linux" / "preferences-portal.py"
    validate = runpy.run_path(str(module))["validate_overlay_timeline"]
    signals, events, reads = (timeline[key] for key in ("signals", "events", "reads"))
    validate(signals, events, reads)

    def reject(label, mutated_signals, mutated_events, expected):
        try:
            validate(mutated_signals, mutated_events, reads)
        except AssertionError as error:
            if expected not in str(error):
                raise AssertionError(f"{label} failed for an unexpected reason: {error}") from error
            print(f"PASS {timeline['protocol']} rejects {label}: {error}")
        else:
            raise AssertionError(f"accepted incomplete {label}")

    case_signals, case_events = drop_case(signals, events)
    reject("omitted Popover override exit", case_signals, case_events, "override-exit-before")
    no_resubscribe = [event for event in events
                      if (event.get("event"), event.get("kind"), event.get("step"))
                      != ("delivery", 2, "initial")]
    reject("omitted resubscription snapshot", signals, no_resubscribe, "('delivery', 2, 'initial')")
    no_clear = signals.copy()
    no_clear.pop(next(i for i, signal in enumerate(no_clear) if signal["step"] == "clear"))
    reject("omitted clear signal", no_clear, events, "expected portal signal clear=False")
    corrupted = deepcopy(events)
    first_exit = next(event for event in corrupted
                      if (event.get("kind"), event.get("step")) == (2, "exit-first"))
    first_exit["redPixels"] = 1
    reject("retained Tooltip pixels after exit", signals, corrupted, "exit first paint")


if __name__ == "__main__":
    main()
