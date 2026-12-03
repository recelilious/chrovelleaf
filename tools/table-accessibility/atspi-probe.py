#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Exercise stock and extended table and tree semantics on a private AT-SPI bus."""

import argparse
import json
from pathlib import Path
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "linux"))
import atspi


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def exercise(process, command, extended, columns_only):
    desktop = atspi.Atspi.get_desktop(0)
    tree_role = "tree-item" if extended else "list-item"
    row_role = "table-row" if extended else "list-item"
    header_role = "column-header" if extended else "button"
    command_role = "menu-item" if extended else "list-item"

    apps = [desktop.get_child_at_index(i) for i in range(desktop.get_child_count())]
    application, = [app for app in apps if app and app.get_process_id() == process.pid]
    # Read current provider state and children after the virtualized delegates change.
    application.set_cache_mask(atspi.Atspi.Cache.NONE)
    unavailable = set()

    def live_children(owner):
        for index in range(owner.get_child_count()):
            try:
                child = owner.get_child_at_index(index)
                if child:
                    yield child, child.get_role().value_nick
            except atspi.GLib.Error as error:
                if not error.message.startswith("Unknown object "):
                    raise
                if error.message not in unavailable:
                    unavailable.add(error.message)
                    print(f"Unresolved AT-SPI child of {owner.get_role().value_nick} "
                          f"{owner.get_name()!r} at index {index}: {error.message}", flush=True)

    def walk(node):
        yield node
        for child, _ in live_children(node):
            yield from walk(child)

    def tree():
        return list(walk(application))

    def find(name, role):
        nodes = [node for node in tree()
                 if node.get_role().value_nick == role and node.get_name() == name]
        check(len(nodes) <= 1, f"Duplicate {role} named {name}")
        return nodes[0] if nodes else None

    def state(name, role, present=(), absent=()):
        node = find(name, role)
        if node is None:
            return False
        states = set(atspi.describe(node)["states"])
        return set(present) <= states and not set(absent) & states

    def attrs(name, role):
        node = find(name, role)
        return node.get_attributes() if node else {}

    def projected_cell(table, row, column):
        for owner, role in live_children(table):
            if role != "table-row" or owner.get_attributes().get("rowindex") != str(row):
                continue
            for candidate, role in live_children(owner):
                if role not in ("table-cell", "row-header", "column-header"):
                    continue
                coordinates = candidate.get_attributes()
                if (coordinates.get("rowindex"), coordinates.get("colindex")) == (str(row), str(column)):
                    return candidate
        return None

    def verify_focused_projection(table, row, column, name, parent):
        def matches_projection():
            cell = projected_cell(table, row, column)
            if not cell or cell.get_name() != name:
                return False
            owner = cell.get_parent()
            if not owner or owner.get_name() != parent or owner.get_attributes().get("rowindex") != str(row):
                return False
            focused = [node for node in walk(table)
                       if node.get_state_set().contains(atspi.Atspi.StateType.FOCUSED)]
            return focused == [cell]

        wait(f"AT-SPI focused cell {name} in {parent} at row {row}, column {column}", matches_projection)

    def wait(label, test):
        deadline = time.monotonic() + 8
        error = None
        while time.monotonic() < deadline:
            check(process.poll() is None, f"Client exited during {label}")
            try:
                if test():
                    print(label, flush=True)
                    return
            except atspi.GLib.Error as current:
                error = current
            time.sleep(0.07)
        try:
            nodes = [atspi.describe(node) for node in tree()]
            context = [node for node in nodes if node["role"] == "frame" or "focused" in node["states"]]
        except atspi.GLib.Error as snapshot_error:
            context = str(snapshot_error)
        raise RuntimeError(f"{label}: {context}") from error

    def send(input_text):
        temp = command.with_suffix(".new")
        temp.write_text(input_text, encoding="utf-8")
        temp.replace(command)
        wait(f"dispatched directed input {input_text}", lambda: not command.exists())

    def click(name, role):
        node = find(name, role)
        check(node is not None and node.get_n_actions() == 1, f"Expected click action on {name}")
        check(node.do_action(0), f"Failed clicking {name} through AT-SPI")

    def expansion(name, value):
        if extended:
            return state(name, tree_role, ("expandable", "expanded") if value else ("expandable",),
                         () if value else ("expanded",))
        description = find(name, tree_role).get_description()
        return state(name, tree_role, absent=("expandable", "expanded")) and (
            description == ("Expanded" if value else "Collapsed")
        )

    def verify_column_actions():
        def choose(label):
            click("Name", header_role)
            wait(f"Name exposes the {label} command", lambda: find(label, command_role))
            click(label, command_role)

        for sort in ("ascending", "descending"):
            choose("Sort " + sort.capitalize())
            wait(f"native sort {sort} updates committed metadata", lambda:
                 find("Name", header_role).get_description() == sort.capitalize()
                 and (not extended or attrs("Name", header_role).get("sort") == sort))
        if extended:
            check(attrs("Hotel", row_role).get("rowindex") == "2", "descending sort reindexes Hotel")
        click("Name", header_role)
        wait("Name exposes all commands", lambda: find("Sort Ascending", command_role))
        send("end")

        def active_resize():
            return find("Resize column", command_role) and (
                columns_only or state("Resize column", command_role, ("focused",))
            )

        wait("Resize column is the active command", active_resize)
        send("remove-sort-options")
        wait("Resize column survives removal of the sort commands", lambda:
             not find("Sort Ascending", command_role) and active_resize())
        send("restore-sort-options")
        wait("Resize column survives restoration of the sort commands", lambda:
             find("Sort Ascending", command_role) and active_resize())
        click("Resize column", command_role)
        range_name = "Resize column Name"
        wait("native provider exposes the resize range", lambda:
             find(range_name, "slider") and (columns_only or state(range_name, "slider", ("focused",))))
        range_node = find(range_name, "slider")
        check(range_node.get_minimum_value() == 96 and range_node.get_maximum_value() == 220
              and range_node.get_current_value() == 144, "AT-SPI range exposes the current width and bounds")
        send("tighten-column-bounds")
        wait("AT-SPI range reflects tightened live bounds", lambda:
             range_node.get_minimum_value() == 146 and range_node.get_maximum_value() == 150
             and range_node.get_current_value() == 146)
        check(range_node.set_current_value(149), "send AT-SPI range adjustment")
        wait("AT-SPI range stops at the tightened maximum", lambda: range_node.get_current_value() == 150)
        send("widen-column-bounds")
        wait("AT-SPI range reflects widened live bounds", lambda:
             range_node.get_minimum_value() == 96 and range_node.get_maximum_value() == 220)
        check(range_node.set_current_value(200), "send AT-SPI range adjustment after widening")
        wait("AT-SPI range resumes its ten-pixel step", lambda: range_node.get_current_value() == 160)
        send("escape")
        wait("Escape closes the native range", lambda: not find(range_name, "slider"))
        choose("Resize column")
        wait("a new session exposes the committed width", lambda:
             find(range_name, "slider") and find(range_name, "slider").get_current_value() == 160)
        send("escape")
        send("table-tail")
        wait("scrolling exposes footer and drops the previous first row", lambda:
             find("Summary", row_role) and not find("Hotel", row_role))
        if extended:
            check(attrs("Summary", row_role).get("rowindex") == "10", "footer logical row")
            blank = projected_cell(inventory, 10, 4)
            check(blank and not blank.get_name() and "focusable" not in atspi.describe(blank)["states"],
                  "blank footer cell appears in the projection outside keyboard traversal")

    folders = find("Folders", "tree")
    inventory = find("Inventory", "table")
    check(folders and inventory, "expected the public tree and table containers")
    check(("rowcount" in inventory.get_attributes()) == extended, "table count platform support")
    interfaces = {name.rsplit(".", 1)[-1] for name in inventory.get_interfaces()}
    check(not interfaces & {"Table", "Selection"}, "table metadata omits Table and Selection interfaces")
    if extended:
        check(inventory.get_attributes()["rowcount"] == "10"
              and inventory.get_attributes()["colcount"] == "4", "logical table counts")
        header = find("Name", header_role)
        cell = find("10 units", "table-cell")
        check(header and cell, "actual column-header and grid cell roles")
        check(header.get_attributes()["colindex"] == "1"
              and header.get_attributes()["rowindex"] == "1", "header coordinates")
        check(header.get_parent().get_role().value_nick == "table-row"
              and header.get_parent().get_attributes()["rowindex"] == "1", "header belongs to header row")
        check(cell.get_parent().get_name() == "Alpha"
              and cell.get_parent().get_role().value_nick == "table-row", "cell belongs to its table row")
        check(cell.get_attributes()["rowindex"] == "2"
              and cell.get_attributes()["colindex"] == "2", "data coordinates")
        check(find("Alpha", "row-header"), "row label cell role")

    if columns_only:
        verify_column_actions()
        return

    send("focus-tree")
    wait("tree delegates focus to Documents", lambda: state("Documents", tree_role, ("focused",)))
    check(expansion("Documents", False) and ("level" in attrs("Documents", tree_role)) == extended,
          "collapsed Documents and expected level support")
    click("Expand Documents", "button")
    wait("native expander publishes Reports", lambda:
         find("Reports", tree_role) and expansion("Documents", True))
    click("Expand Reports", "button")
    wait("native expander publishes Year 2026", lambda:
         find("Year 2026", tree_role) and expansion("Reports", True))
    if extended:
        levels = [attrs(name, tree_role).get("level") for name in ("Documents", "Reports", "Year 2026")]
        check(levels == ["1", "2", "3"], f"Tree levels: {levels}")
    check(state("Year 2026", tree_role, absent=("expandable", "expanded")), "leaf has no expandable state")
    send("down")
    wait("keyboard focus moves without selecting", lambda:
         state("Year 2026", tree_role, ("focused",), ("selected",)))
    click("Year 2026", "check-box")
    wait("native checkbox selects Year 2026", lambda: state("Year 2026", tree_role, ("selected",)))
    send("left")
    wait("parent navigation preserves child selection", lambda:
         state("Reports", tree_role, ("focused",)) and state("Year 2026", tree_role, ("selected",)))
    send("down")
    wait("selected descendant has focus before native collapse", lambda:
         state("Year 2026", tree_role, ("focused", "selected")))
    click("Collapse Reports", "button")
    wait("native collapse hides descendants and keeps parent focus", lambda:
         not find("Year 2026", tree_role) and expansion("Reports", False)
         and state("Reports", tree_role, ("focused",)))
    click("Expand Reports", "button")
    wait("reopening restores child selection", lambda: state("Year 2026", tree_role, ("selected",)))
    if extended:
        selected_node = find("Year 2026", tree_role)
        root = selected_node.get_parent()
        check(root.get_name() == "Folders", "selection container for the projected tree item")
        check(atspi.Atspi.Selection.deselect_selected_child(root, 0), "AT-SPI Selection clears Year 2026")
        wait("direct selection removal updates the tree item",
             lambda: state("Year 2026", tree_role, absent=("selected",)))
        index = find("Year 2026", tree_role).get_index_in_parent()
        check(atspi.Atspi.Selection.select_child(root, index), "AT-SPI Selection selects Year 2026")
        wait("direct selection works when tree selection is empty",
             lambda: state("Year 2026", tree_role, ("selected",)))
    check(state("Archive", tree_role, absent=("enabled", "sensitive")), "Archive is disabled")
    disabled = find("Expand Archive", "button")
    check(disabled is not None, "disabled branch has an expander")
    if disabled.get_n_actions():
        try:
            disabled.do_action(0)
        except atspi.GLib.Error:
            pass
    check(expansion("Archive", False) and not find("Archived notes", tree_role),
          "disabled native action did not expand Archive")

    send("focus-table")
    wait("table delegates focus to first row", lambda: state("Alpha", row_role, ("focused",)))
    click("Alpha", "check-box")
    wait("native checkbox selects Alpha", lambda: state("Alpha", row_role, ("selected",)))
    send("down")
    wait("table keyboard skips disabled Bravo without transferring selection", lambda:
         state("Charlie", row_role, ("focused",), ("selected",)) and state("Alpha", row_role, ("selected",)))
    data_role = "table-cell" if extended else "label"
    send("home")
    wait("Alpha starts with row focus", lambda: state("Alpha", row_role, ("focused",)))
    send("right")
    wait("a horizontal move focuses Alpha's cell instead of its row", lambda:
         state("Alpha", "row-header" if extended else data_role, ("focused",))
         and state("Alpha", row_role, ("selected",), ("focused",)))
    send("right")
    wait("the next horizontal move focuses Alpha's quantity", lambda: state("10 units", data_role, ("focused",)))
    if extended:
        verify_focused_projection(inventory, 2, 2, "10 units", "Alpha")
        check(projected_cell(inventory, 1, 1).get_name() == "Name", "coordinate lookup includes the header")
        check(not projected_cell(inventory, 10, 2), "coordinate lookup omits the unrealized footer")
    send("up")
    wait("vertical movement reaches the Quantity header", lambda: state("Quantity", header_role, ("focused",)))
    send("down")
    wait("moving down preserves the column", lambda: state("10 units", data_role, ("focused",)))
    send("down")
    wait("vertical movement skips Bravo in the same column", lambda: state("30 units", data_role, ("focused",)))
    send("f2")
    wait("F2 moves native focus into the editor", lambda: state("Quantity", "entry", ("focused",)))
    send("escape")
    wait("canceling the editor restores the cell", lambda: state("30 units", data_role, ("focused",)))
    send("f2")
    wait("the same cell can open its editor again", lambda: state("Quantity", "entry", ("focused",)))
    send("enter")
    wait("committing the editor restores the cell", lambda: state("30 units", data_role, ("focused",)))
    send("end")
    wait("End scrolls to and focuses the last row in the same column", lambda: state("80 units", data_role, ("focused",)))
    if extended:
        verify_focused_projection(inventory, 9, 2, "80 units", "Hotel")
    send("home")
    wait("Home restores the first row in the current column", lambda: state("10 units", data_role, ("focused",)))
    send("move-first-row")
    wait("the focused cell follows its row key through a replacement model", lambda:
         state("10 units", data_role, ("focused",))
         and (not extended or attrs("10 units", data_role).get("rowindex") == "8"))
    if extended:
        verify_focused_projection(inventory, 8, 2, "10 units", "Alpha")
    send("restore-first-row")
    wait("returning the row restores its first logical position", lambda:
         state("10 units", data_role, ("focused",))
         and (not extended or attrs("10 units", data_role).get("rowindex") == "2"))
    for expected_column, expected_row_name in (("1", "10 units"), ("2", "Alpha")):
        send("swap-first-columns")
        wait("the focused cell follows its column key through reordering", lambda:
             state("10 units", data_role, ("focused",))
             and (not extended or attrs("10 units", data_role).get("colindex") == expected_column))
        if extended:
            verify_focused_projection(inventory, 2, int(expected_column), "10 units", expected_row_name)
    if extended:
        check(projected_cell(inventory, 4, 2).grab_focus(), "request native focus on Charlie's quantity cell")
        wait("native grab-focus reaches the requested body cell", lambda: state("30 units", data_role, ("focused",)))
        verify_focused_projection(inventory, 4, 2, "30 units", "Charlie")
        check(projected_cell(inventory, 2, 2).grab_focus(), "request native focus on Alpha's quantity cell")
        wait("returning native focus reaches Alpha's quantity", lambda: state("10 units", data_role, ("focused",)))
        verify_focused_projection(inventory, 2, 2, "10 units", "Alpha")
    for key in ("tab", "backtab"):
        send(key)
        wait("the table releases native focus on Tab and Backtab", lambda:
             any(node.get_role().value_nick == tree_role and "focused" in atspi.describe(node)["states"]
                 for node in walk(folders)))
        send("focus-table")
        wait("table entry restores the logical cell", lambda: state("10 units", data_role, ("focused",)))
    send("left")
    wait("the first left arrow focuses Alpha's row-header cell", lambda:
         state("Alpha", "row-header" if extended else data_role, ("focused",)))
    send("left")
    wait("moving left out of the first data cell returns to row focus", lambda: state("Alpha", row_role, ("focused",)))
    send("rtl")
    send("left")
    send("left")
    wait("RTL left arrow enters and moves through the row in model order", lambda: state("10 units", data_role, ("focused",)))
    send("right")
    send("right")
    wait("RTL right arrow exits the first data cell to row focus", lambda: state("Alpha", row_role, ("focused",)))
    send("ltr")
    verify_column_actions()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("stock", "extended"))
    parser.add_argument("protocol", choices=("wayland", "x11"))
    parser.add_argument("client")
    parser.add_argument("--columns-only", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="chrovelleaf-table-atspi-") as directory:
        runtime = Path(directory)
        command = runtime / "command"
        args.client = [args.client, "--accessibility", str(command)]
        args.activate = None
        args.expected = runtime / "expected.json"
        args.expected.write_text(json.dumps([
            {"name": "Inventory", "role": "table", "count": 1},
            {"name": "Folders", "role": "tree", "count": 1},
        ]), encoding="utf-8")
        atspi.verify(args, runtime, lambda process, _nodes, _expected:
                     exercise(process, command, args.mode == "extended", args.columns_only))
