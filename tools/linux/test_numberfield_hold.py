# SPDX-License-Identifier: Apache-2.0
import unittest

from numberfield_hold_check import Edge, check_case, check_driver, check_wayland


def hold(retained=False):
    rows = []
    edges = []

    def observe(name, focus="before", value=3, changes=(), *, event=None, **flags):
        start = len(edges)
        if event:
            edges.extend(event)
        ms = 520 * len(rows)
        rows.append({"phase": name, "key": "space", "case": "deactivate",
                     "before": {"ms": ms, "edges": start}, "after": {"ms": ms + 15, "edges": len(edges)},
                     "state": {"focus": focus, "value": value, "changes": list(changes), **flags}})

    observe("reset")
    observe("stepper", "increase")
    observe("down", event=[Edge(0, "space/down", 3, True, 0, False, True, False),
                           Edge(2000, "change", 5, True, 0, False)])
    owner = "increase" if retained else "before"
    observe("retained" if retained else "sibling", owner, 5, [5])
    observe("holding", owner, 7, [7] if retained else [5, 7],
            event=[Edge(403000, "change", 7, True, 0, not retained)])
    observe("minimize", minimized=True, x11={"focus": "0x2"},
            event=[Edge(420000, "inactive", 7, False, 1, not retained)])
    observe("inactive", "other", 7)
    observe("still-inactive", "other", 7)
    restore = [Edge(1020000, "active", 7, True, 1, False)]
    if retained:
        restore.append(Edge(1021000, "space/synthetic-down", 7, True, 1, False, True, True))
    observe("restore", minimized=False, x11={"focus": "0x1"}, event=restore)
    observe("active", owner, 7)
    observe("still-active", owner, 7,
            event=[Edge(1420000, "space/down", 7, True, 1, False, True, True)] if retained else [])
    observe("up", event=[Edge(1600000, "space/up", 7, True, 2, False, True, False)] if retained else [])
    observe("released", owner, 7)
    observe("settled", owner, 7)
    observe("refocus", "increase", 7)
    generation = 2 if retained else 1
    observe("fresh-down", event=[Edge(2240000, "space/down", 7, True, generation, False, True, False)])
    observe("fresh-up", event=[Edge(2300000, "change", 9, True, generation, False),
                               Edge(2340000, "space/up", 9, True, generation + 1, False)])
    observe("fresh", "increase", 9, [9])
    if retained:
        return rows, edges, {"protocol": "x11", "retain_stepper": True, "peer": {"xid": "0x2"}, "xid": "0x1"}
    return rows, edges, {"protocol": "wayland"}


class HeldStepperTest(unittest.TestCase):
    def test_retained_stepper_needs_a_replay_and_a_fresh_step(self):
        self.assertEqual(check_case(*hold(True))["callbacks"], [5, 7, 9])
        for edit in [
            lambda r, e: r[3]["state"].update(focus="before"),
            lambda r, e: r[9]["state"].update(focus="editor"),
            lambda r, e: r[10]["state"].update(focus="before"),
            lambda r, e: e.__setitem__(5, Edge(1021000, "occluded", 7, True, 1, False)),
            lambda r, e: e.__setitem__(6, Edge(1420000, "space/repeat", 7, True, 1, False)),
            lambda r, e: e.__setitem__(6, Edge(1420000, "space/down", 7, True, 1, True)),
            lambda r, e: e.__setitem__(6, Edge(1420000, "space/down", 7, True, 1, False, False, True)),
            lambda r, e: e.__setitem__(6, Edge(1420000, "space/down", 7, True, 1, False, True, False)),
            lambda r, e: e.__setitem__(6, Edge(1420000, "space/down", 7, True, 1, False)),
            lambda r, e: e.__setitem__(8, Edge(2240000, "space/down", 7, True, 2, False, True, True)),
            lambda r, e: e.__setitem__(7, Edge(1600000, "occluded", 7, True, 1, False)),
            lambda r, e: r[10]["state"].update(value=9, changes=[9]),
            lambda r, e: r[-1]["state"].update(value=7, changes=[]),
        ]:
            rows, edges, receipt = hold(True)
            edit(rows, edges)
            with self.assertRaises(ValueError):
                check_case(rows, edges, receipt)

    def test_focus_loss_without_keyup_and_fresh_press(self):
        result = check_case(*hold())
        self.assertEqual(result["stop"], "inactive")
        self.assertEqual(result["callbacks"], [5, 7, 9])

    def test_rejects_wrong_owner_stale_input_and_missing_evidence(self):
        for edit in [
            lambda r, e: r[3]["state"].update(focus="increase"),
            lambda r, e: r[4]["state"].update(value=5),
            lambda r, e: e.__setitem__(2, Edge(403000, "change", 7, True, 0, False)),
            lambda r, e: e.__setitem__(2, Edge(4000, "change", 7, True, 0, True)),
            lambda r, e: e.__setitem__(3, Edge(420000, "occluded", 7, True, 0, True)),
            lambda r, e: r[7]["state"].update(changes=[9]),
            lambda r, e: r[10]["before"].update(ms=r[9]["after"]["ms"] + 60),
            lambda r, e: r[10]["state"].update(value=9),
            lambda r, e: r[12]["state"].update(value=5),
            lambda r, e: r[-1]["state"].update(changes=[]),
            lambda r, e: r.pop(15),
        ]:
            rows, edges, receipt = hold()
            edit(rows, edges)
            with self.assertRaises(ValueError):
                check_case(rows, edges, receipt)

    def test_only_a_same_key_synthetic_release_can_precede_focus_loss(self):
        for kind in ("space/synthetic-up", "enter/synthetic-up", "space/up", "enter/up"):
            rows, edges, receipt = hold()
            edges.insert(3, Edge(415000, kind, 7, True, 1, True))
            rows[5]["after"]["edges"] += 1
            for row in rows[6:]:
                for mark in ("before", "after"):
                    row[mark]["edges"] += 1
            if kind == "space/synthetic-up":
                self.assertEqual(check_case(rows, edges, receipt)["stop"], kind)
            else:
                with self.assertRaises(ValueError):
                    check_case(rows, edges, receipt)

    def test_an_unrelated_rail_release_cannot_confirm_the_observation(self):
        rows = [{"phase": "up", "key": "space", "state": {"down": False}}]
        actions = [{"operation": "focus", "reply": "42"},
                   {"operation": "describe", "reply": '{"hwnd":42}'},
                   {"operation": "space", "request": {"source": 42, "down": False}, "reply": '{"down":false}'}]
        check_driver(rows, actions, 42)
        actions[-1]["operation"] = "enter"
        with self.assertRaises(ValueError):
            check_driver(rows, actions, 42)

    def test_wayland_surface_and_key_identity(self):
        rows, wire = [], b""
        for phase, message in [
            ("down", "key(1, 1, 57, 1)"), ("minimize", "leave(2, wl_surface#3)"),
            ("restore", "enter(3, wl_surface#3, array[0])"),
            ("fresh-down", "key(4, 2, 57, 1)"), ("fresh-up", "key(5, 3, 57, 0)"),
        ]:
            start = len(wire)
            wire += f"wl_keyboard#2.{message}\n".encode()
            rows.append({"phase": phase, "key": "space", "before": {"wire": start}, "after": {"wire": len(wire)}})
        check_wayland(wire, rows)
        for damaged in [wire.replace(b"57, 0", b"28, 0"), wire.replace(b"surface#3", b"surface#4", 1),
                        wire.replace(b"keyboard#2.enter", b"keyboard#8.enter")]:
            with self.assertRaises(ValueError):
                check_wayland(damaged, rows)


if __name__ == "__main__":
    unittest.main()
