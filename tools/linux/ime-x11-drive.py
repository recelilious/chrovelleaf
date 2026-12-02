import ctypes as api
from pathlib import Path
import json
import os
import sys
import subprocess
import time

from smoke import mapped_x11_window

output = Path(sys.argv[1])
client_pid = int(sys.argv[2])
WIN = api.c_ulong
PTR = api.c_void_p
I = api.c_int
X = api.CDLL("libX11.so.6")


def binding(library, name, result, *args):
    fn = getattr(library, name)
    fn.restype = result
    fn.argtypes = args
    return fn


open_display = binding(X, "XOpenDisplay", PTR, api.c_char_p)
set_focus = binding(X, "XSetInputFocus", I, PTR, WIN, I, api.c_ulong)
get_focus = binding(X, "XGetInputFocus", I, PTR, api.POINTER(WIN), api.POINTER(I))
sync = binding(X, "XSync", I, PTR, I)
display = open_display(None)
assert display


def find():
    mapped = mapped_x11_window(os.environ, client_pid)
    if mapped:
        return int(mapped.split()[0], 16)


def wait(what):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        result = what()
        if result:
            return result
        time.sleep(.03)
    raise RuntimeError(f"Timeout waiting for {what}")


def state():
    try:
        return json.loads(output.with_suffix(".state").read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def ime():
    lines = output.with_suffix(".events.jsonl").read_text().splitlines()
    return [json.loads(line)["ime"] for line in lines if '"ime":' in line]


def press(name, window):
    focus, revert = WIN(), I()
    assert get_focus(display, api.byref(focus), api.byref(revert))
    assert focus.value == window, (focus.value, window)
    subprocess.run(["xdotool", "key", "--window", str(window), name], check=True)


wait(state)
window = wait(find)
print(f"Owned X11 fixture window: {window:#x}", flush=True)
prior_focus, prior_revert = WIN(), I()
assert get_focus(display, api.byref(prior_focus), api.byref(prior_revert))
try:
    set_focus(display, window, 1, 0)
    sync(display, 0)
    wait(lambda: state().get("focused") and "Enabled" in ime())
    for attempt in range(3):
        if state().get("open"):
            break
        press("Down", window)
        time.sleep(.35)
    wait(lambda: state().get("highlight") == "granite")
    press("n", window)
    wait(lambda: any('Preedit("ni"' in event for event in ime()))
    assert state()["value"] == "" and state()["open"] and state()["highlight"] == "granite"
    previous_events = len(ime())
    press("Escape", window)
    wait(lambda: any('Preedit("", None)' in event for event in ime()[previous_events:]))
    assert state()["value"] == "" and state()["open"] and state()["highlight"] == "granite"
    press("n", window)
    wait(lambda: sum('Preedit("ni"' in event for event in ime()) == 2)
    press("Return", window)
    wait(lambda: state().get("value") == "你好")
    assert any('Commit("你好")' in event for event in ime())
    assert state()["eventCount"] == 1 and state()["open"] and state()["focused"]
    assert state()["selections"] == 0 and state()["accepts"] == 0
    print(json.dumps({"events": ime(), "state": state()}, ensure_ascii=False))
except Exception:
    print(json.dumps({"events": ime(), "state": state()}, ensure_ascii=False))
    raise
finally:
    focus, revert = WIN(), I()
    if get_focus(display, api.byref(focus), api.byref(revert)) and focus.value == window:
        set_focus(display, prior_focus, prior_revert, 0)
        sync(display, 0)
