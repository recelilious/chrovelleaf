# SPDX-License-Identifier: Apache-2.0
"""Record NVDA's focus and speech submission for a selected fixture window."""

import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
from threading import Lock
import time

import api
from comtypes import COMError
import globalPluginHandler
import UIAHandler
import versionInfo
import wx
from speech import extensions
from synthDriverHandler import getSynth, pre_synthSpeak, synthDoneSpeaking


get_foreground = ctypes.windll.user32.GetForegroundWindow
get_foreground.restype = wintypes.HWND
get_ancestor = ctypes.windll.user32.GetAncestor
get_ancestor.argtypes = [wintypes.HWND, wintypes.UINT]
get_ancestor.restype = wintypes.HWND


class GlobalPlugin(globalPluginHandler.GlobalPlugin):
    def __init__(self):
        super().__init__()
        self.directory = Path(os.environ["CHROVELLEAF_READER_SESSION"])
        self.log = self.directory / "nvda-speech.jsonl"
        self.target = self.directory / "target.json"
        self.last_focus = None
        self.uia_ready = False
        self.record_events = os.environ.get("CHROVELLEAF_READER_FOCUS_EVENTS") == "1"
        self.write_lock = Lock()
        pre_synthSpeak.register(self.on_speech)
        extensions.speechCanceled.register(self.on_cancel)
        synthDoneSpeaking.register(self.on_done)
        self.poll = wx.CallLater(40, self.observe_focus)
        synth = getSynth()
        self.record("ready", "", version=versionInfo.version, synth=synth.name,
                    voice=synth.voice, language=synth.language, volume=synth.volume)

    def terminate(self):
        self.poll.Stop()
        pre_synthSpeak.unregister(self.on_speech)
        extensions.speechCanceled.unregister(self.on_cancel)
        synthDoneSpeaking.unregister(self.on_done)
        super().terminate()

    def fixture(self, focus=None):
        try:
            target = json.loads(self.target.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if focus is None:
            focus = api.getFocusObject()
        if not focus or get_foreground() != target["window"]:
            return None
        root = get_ancestor(getattr(focus, "windowHandle", 0), 2)
        if root == target["window"] or (
                not target.get("strictWindow") and focus.processID == target["process"]):
            return target
        return None

    def record_object_event(self, event, obj):
        if self.record_events:
            try:
                if target := self.fixture(obj):
                    self.record(event, target["phase"], step=target.get("step"), **self.focus_details(obj))
            except COMError:
                pass

    def event_gainFocus(self, obj, nextHandler):
        try:
            self.record_object_event("gain-focus-event", obj)
        finally:
            nextHandler()

    def event_nameChange(self, obj, nextHandler):
        try:
            self.record_object_event("name-change-event", obj)
        finally:
            nextHandler()

    def record(self, event, phase, **fields):
        with self.write_lock, self.log.open("a", encoding="utf-8") as out:
            out.write(json.dumps(dict(event=event, phase=phase, ms=time.time_ns() // 1_000_000, **fields)) + "\n")

    def focus_details(self, focus):
        mro = type(focus).__mro__
        adapter = next((cls.__module__ for cls in mro if cls.__module__.startswith(
            ("NVDAObjects.UIA", "NVDAObjects.IAccessible"))), type(focus).__module__)
        uia = getattr(focus, "UIAElement", None)
        ia2_id = getattr(focus, "IA2UniqueID", None)
        runtime_id = tuple(uia.GetRuntimeId()) if uia else (
            (focus.windowHandle, ia2_id) if ia2_id is not None else None)
        interceptor = focus.treeInterceptor
        return dict(name=focus.name, role=focus.role.name, adapter=adapter, runtimeId=runtime_id,
                    focusMode=interceptor.passThrough if interceptor is not None and
                    hasattr(interceptor, "passThrough") else None)

    def observe_focus(self):
        try:
            handler = UIAHandler.handler
            if (not self.uia_ready and handler and handler.MTAThreadInitEvent.is_set()
                    and not handler.MTAThreadInitException):
                self.uia_ready = True
                self.record("uia-ready", "")
            target = self.fixture()
            if not target:
                if self.last_focus:
                    self.record("focus-left", self.last_focus[0])
                self.last_focus = None
                return
            focus = api.getFocusObject()
            if focus:
                try:
                    details = self.focus_details(focus)
                except COMError:
                    return
                if "step" in target:
                    details["step"] = target["step"]
                if target.get("strictWindow"):
                    details["window"] = target["window"]
                    details["focusRoot"] = get_ancestor(getattr(focus, "windowHandle", 0), 2)
                state = (target["phase"], details)
                if state != self.last_focus:
                    self.last_focus = state
                    self.record("focus", target["phase"], **details)
        finally:
            self.poll.Restart(40)

    def on_speech(self, speechSequence):
        if target := self.fixture():
            text = [part for part in speechSequence if isinstance(part, str) and part.strip()]
            if text:
                details = {}
                if "step" in target:
                    details["step"] = target["step"]
                    try:
                        details["focus"] = self.focus_details(api.getFocusObject())
                    except COMError:
                        details["focus"] = None
                if target.get("strictWindow"):
                    details["window"] = target["window"]
                    details["focusRoot"] = get_ancestor(getattr(api.getFocusObject(), "windowHandle", 0), 2)
                self.record("synth-submit", target["phase"], text=text, **details)

    def on_cancel(self):
        if target := self.fixture():
            self.record("speech-canceled", target["phase"])

    def on_done(self, synth):
        if target := self.fixture():
            self.record("synth-done", target["phase"])
