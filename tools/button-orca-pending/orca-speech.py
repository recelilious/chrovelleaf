# SPDX-License-Identifier: Apache-2.0
"""Run the installed Orca with a receipt for accepted Speech Dispatcher submissions."""

from contextvars import ContextVar
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
import time

import speechd
from orca import event_manager

output = Path(os.environ["CHROVELLEAF_READER_SPEECH"])
speak = speechd.SSIPClient.speak
enqueue = event_manager.EventManager._enqueue_object_event
process_event = event_manager.EventManager._process_object_event
recent_events = {}
trigger = ContextVar("speech_trigger", default=None)
focus_target = os.environ.get("CHROVELLEAF_READER_FOCUS_TARGET")
last_focus = None


def observe_locus():
    global last_focus
    try:
        target = json.loads(Path(focus_target).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return True
    focus = focus_manager.get_manager().get_locus_of_focus()
    try:
        if focus is None or focus.app is None or focus.app.bus_name != target["bus"]:
            state = {"phase": target["phase"], "scope": "outside"}
        else:
            ancestor = focus
            for _ in range(32):
                if ancestor is None or ancestor.path == target["window"]:
                    break
                ancestor = ancestor.get_parent()
            pid = focus.get_process_id()
            inside_frame = ancestor is not None and ancestor.path == target["window"] and pid == target["pid"]
            state = {"phase": target["phase"], "scope": "fixture" if inside_frame else "same-app",
                     "path": focus.path, "name": focus.get_name(), "role": focus.get_role().value_nick}
            if inside_frame:
                state["frame"] = {"bus": focus.app.bus_name, "window": ancestor.path, "pid": pid}
    except GLib.Error as error:
        state = {"phase": target["phase"], "scope": "unavailable",
                 "path": focus.path if focus else None, "error": error.message}
    if state != last_focus:
        with output.with_name("orca-focus.jsonl").open("a", encoding="utf-8") as trace:
            print(json.dumps(dict(ms=time.time_ns() // 1_000_000, **state)), file=trace)
        last_focus = state
    return True


def event_received(manager, event):
    if len(recent_events) >= 1024:
        recent_events.pop(next(iter(recent_events)))
    recent_events[id(event)] = (event, time.time_ns() // 1_000_000)
    return enqueue(manager, event)


def event_processed(manager, event):
    receipt = recent_events.pop(id(event), None)
    source = event.source
    context = {"type": event.type, "payload": str(event.any_data),
               "sourcePath": source.path if source is not None else None,
               "receivedMs": receipt[1] if receipt and receipt[0] is event else None,
               "processedMs": time.time_ns() // 1_000_000}
    if focus_target:
        context["sourceBus"] = source.app.bus_name if source is not None and source.app is not None else None
    token = trigger.set(context)
    try:
        return process_event(manager, event)
    finally:
        trigger.reset(token)


def observe(client, text, *args, **kwargs):
    sent = time.time_ns() // 1_000_000
    receipt = speak(client, text, *args, **kwargs)
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    with output.open("a", encoding="utf-8") as trace:
        print(json.dumps({"ms": sent, "acceptedMs": time.time_ns() // 1_000_000,
                          "code": receipt[0], "text": text, "message": receipt[2],
                          "trigger": trigger.get()}), file=trace)
    return receipt


event_manager.EventManager._enqueue_object_event = event_received
event_manager.EventManager._process_object_event = event_processed
manager = event_manager.get_manager()
if manager._active or manager._script_listener_counts:
    raise RuntimeError("Orca registered its listener before the private probe")
manager._listener = event_manager.Atspi.EventListener.new(manager._enqueue_object_event)
speechd.SSIPClient.speak = observe
if focus_target:
    from gi.repository import GLib
    from orca import focus_manager
    GLib.timeout_add(40, observe_locus)
sys.argv[0] = shutil.which("orca")
runpy.run_path(sys.argv[0], run_name="__main__")
