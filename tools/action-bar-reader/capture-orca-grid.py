# SPDX-License-Identifier: Apache-2.0
"""Compare the same collection-hosted ActionBar with list and grid providers."""

import argparse
import importlib.util
from pathlib import Path
import tempfile


edge_path = Path(__file__).with_name("capture-orca-edge.py")
spec = importlib.util.spec_from_file_location("edge_capture", edge_path)
edge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edge)
capture, common = edge.capture, edge.common
Atspi = capture.Atspi


class GridReplay(edge.EdgeReplay):
    def selection(self):
        items = capture.node_of(self.host, "Items")
        assert items, "The fixture's collection is absent"
        is_list = self.args.topology == "list"
        expected = Atspi.Role.LIST_BOX if is_list else Atspi.Role.TABLE
        assert items.get_role() == expected, common.state(items)
        role = Atspi.Role.LIST_ITEM if is_list else Atspi.Role.TABLE_ROW
        row = next((node for node in capture.atspi.descendants(items) if node.get_role() == role), None)
        assert row is not None, "The fixture's first realized row is absent"
        cell = next((node for node in capture.atspi.descendants(row)
                     if node.get_role() == Atspi.Role.TABLE_CELL), None)
        assert is_list == (cell is None), "The row/cell structure differs from the pinned profile"
        checkbox = next((node for node in capture.atspi.descendants(cell or row)
                         if node.get_role() == Atspi.Role.CHECK_BOX), None)
        assert checkbox and checkbox.get_name().endswith("Item 1"), "The first named selection checkbox is absent"
        interfaces = items.get_interfaces()
        members = None
        if "Selection" in interfaces:
            count = items.get_n_selected_children()
            members = [items.get_selected_child(index) for index in range(count)]
            assert count >= 0 and all(member is not None for member in members), "Invalid Selection member query"
            members = [member.path for member in members]
        return {"containerPath": items.path, "interfaces": interfaces,
                "row": capture.describe(row), "cell": capture.describe(cell),
                "checkbox": capture.describe(checkbox), "selectedProviderPaths": members}

    def inspect(self, state=None):
        result = super().inspect(state)
        result["selection"] = self.selection()
        return result

    def clip_at_late(self, start_phase, sample_phase):
        clipped = super().clip_at_late(start_phase, sample_phase)
        selection = clipped["selection"]
        assert "selected" not in selection["row"]["states"], selection
        assert "checked" not in selection["checkbox"]["states"], selection
        return clipped

    def before_exit(self, opened):
        selection = opened["selection"]
        assert "selected" in selection["row"]["states"], selection
        assert "checked" in selection["checkbox"]["states"], selection
        copy = opened["copy"]
        clipped = self.clip_at_late("first-clip-start", "first-clipped")
        assert clipped["active"] and clipped["copy"]["path"] == copy["path"], clipped
        assert "focused" in clipped["copy"]["states"] and "showing" not in clipped["copy"]["states"], clipped
        assert clipped["orca"] and clipped["orca"]["scope"] == "fixture", clipped

        self.mark("reverse")
        self.command("reverse")
        def at_rest():
            after = capture.describe(self.copy())
            return after and "showing" in after["states"] and abs(after["bounds"]["y"] - copy["bounds"]["y"]) <= 2
        common.wait_for(at_rest, "Copy returned to its shown position")
        self.mark("reversed")
        reversed_bar = self.inspect(self.command("snapshot"))
        assert reversed_bar["active"] and reversed_bar["copy"]["path"] == copy["path"], reversed_bar
        assert "focused" in reversed_bar["copy"]["states"] and "showing" in reversed_bar["copy"]["states"], reversed_bar
        assert reversed_bar["orca"] and reversed_bar["orca"]["scope"] == "fixture", reversed_bar
        assert "selected" in reversed_bar["selection"]["row"]["states"], reversed_bar
        assert "checked" in reversed_bar["selection"]["checkbox"]["states"], reversed_bar
        return {"topology": self.args.topology, "firstClipped": clipped, "reversed": reversed_bar}

    def fallback_target(self):
        items = capture.node_of(self.host, "Items")
        if not items:
            return None
        focused = [node for node in capture.atspi.descendants(items) if common.focused(node)]
        assert len(focused) <= 1, f"Ambiguous provider focus inside Items: {[node.get_name() for node in focused]}"
        return next(iter(focused), None)

    def fallback_locus(self, target):
        return self.locus()

    def verify_fallback_locus(self, removed):
        assert removed["orca"]["scope"] == "fixture", removed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("topology", choices=("browser", "list", "grid"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--executable", type=Path)
    parser.add_argument("--remove-origin", action="store_true")
    parser.set_defaults(directed_focus=False)
    args = parser.parse_args()
    args.profile = "browser" if args.topology == "browser" else "extended-reader"
    if (args.profile == "browser") == bool(args.executable):
        parser.error("Supply the executable from the matching prepared archive for each native profile.")
    with tempfile.TemporaryDirectory(prefix="bar-orca-grid-", dir="/tmp") as runtime:
        capture.run(args, Path(runtime), GridReplay, ("object:state-changed:selected", "object:state-changed:checked"))


if __name__ == "__main__":
    main()
