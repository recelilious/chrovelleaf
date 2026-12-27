// SPDX-License-Identifier: Apache-2.0
#include <windows.h>
#include <UIAutomation.h>
#include <wrl/client.h>

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <tuple>
#include <utility>

using Microsoft::WRL::ComPtr;

struct ReplacedElement {};

void require(bool ok, const char* what) {
    if (!ok) throw std::runtime_error(what);
}

void check(HRESULT status, const char* what) {
    if (status == UIA_E_ELEMENTNOTAVAILABLE) throw ReplacedElement{};
    if (FAILED(status)) {
        std::fprintf(stderr, "%s: 0x%08lx\n", what, static_cast<unsigned long>(status));
        throw std::runtime_error(what);
    }
}

template<class F>
void wait_for(const char* label, F predicate) {
    const auto deadline = GetTickCount64() + 8000;
    do {
        try {
            if (predicate()) {
                std::puts(label);
                return;
            }
        } catch (const ReplacedElement&) {
            // The popup or a virtual row changed between two provider queries.
        }
        Sleep(60);
    } while (GetTickCount64() < deadline);
    throw std::runtime_error(label);
}

std::wstring text(IUIAutomationElement* node, PROPERTYID property) {
    VARIANT value{};
    check(node->GetCurrentPropertyValue(property, &value), "query UIA text");
    std::wstring result = value.vt == VT_BSTR && value.bstrVal ? value.bstrVal : L"";
    VariantClear(&value);
    return result;
}

int number(IUIAutomationElement* node, PROPERTYID property) {
    VARIANT value{};
    check(node->GetCurrentPropertyValue(property, &value), "query UIA number");
    const int result = value.vt == VT_I4 ? value.lVal : -1;
    VariantClear(&value);
    return result;
}

bool flag(IUIAutomationElement* node, PROPERTYID property) {
    VARIANT value{};
    check(node->GetCurrentPropertyValue(property, &value), "query UIA flag");
    const bool result = value.vt == VT_BOOL && value.boolVal == VARIANT_TRUE;
    VariantClear(&value);
    return result;
}

template<class T>
ComPtr<T> pattern(IUIAutomationElement* node, PATTERNID id) {
    ComPtr<T> result;
    check(node->GetCurrentPatternAs(id, IID_PPV_ARGS(&result)), "get UIA pattern");
    require(result.Get(), "UIA pattern unavailable");
    return result;
}

struct WindowSearch {
    DWORD pid;
    HWND handle = nullptr;
};

BOOL CALLBACK pick_window(HWND window, LPARAM arg) {
    auto& search = *reinterpret_cast<WindowSearch*>(arg);
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (pid != search.pid || !IsWindowVisible(window)) return TRUE;
    wchar_t title[96]{};
    GetWindowTextW(window, title, 96);
    if (std::wstring_view(title) != L"Chrovelleaf table and tree views") return TRUE;
    search.handle = window;
    return FALSE;
}

struct Fixture {
    IUIAutomation* automation;
    std::filesystem::path command;
    ComPtr<IUIAutomationElement> window;

    ComPtr<IUIAutomationElement> find(const wchar_t* name, int type, std::wstring_view role = {}) const {
        VARIANT value{};
        value.vt = VT_BSTR;
        value.bstrVal = SysAllocString(name);
        require(value.bstrVal, "allocate query name");
        ComPtr<IUIAutomationCondition> condition;
        const auto status = automation->CreatePropertyCondition(UIA_NamePropertyId, value, &condition);
        VariantClear(&value);
        check(status, "create UIA name condition");
        ComPtr<IUIAutomationElementArray> matches;
        check(window->FindAll(TreeScope_Descendants, condition.Get(), &matches), "search fixture subtree");
        int count = 0;
        check(matches->get_Length(&count), "count matching UIA elements");
        ComPtr<IUIAutomationElement> found;
        for (int i = 0; i < count; ++i) {
            ComPtr<IUIAutomationElement> node;
            check(matches->GetElement(i, &node), "read matching UIA element");
            if (number(node.Get(), UIA_ControlTypePropertyId) == type
                && (role.empty() || text(node.Get(), UIA_AriaRolePropertyId) == role)) {
                require(!found.Get(), "fixture has two matches for the same name and control type");
                found = std::move(node);
            }
        }
        return found;
    }

    ComPtr<IUIAutomationElement> node(const wchar_t* name, int type, std::wstring_view role = {}) const {
        auto target = find(name, type, role);
        if (!target.Get()) std::fwprintf(stderr, L"Missing UIA node %ls, control type %d\n", name, type);
        require(target.Get(), "expected named UIA element");
        return target;
    }

    bool focused(const wchar_t* name, int type) const {
        ComPtr<IUIAutomationElement> current;
        return SUCCEEDED(automation->GetFocusedElement(&current)) && current.Get()
            && number(current.Get(), UIA_ControlTypePropertyId) == type
            && text(current.Get(), UIA_NamePropertyId) == name;
    }

    ComPtr<IUIAutomationElement> parent(IUIAutomationElement* child) const {
        ComPtr<IUIAutomationTreeWalker> walker;
        check(automation->get_RawViewWalker(&walker), "get raw UIA tree walker");
        ComPtr<IUIAutomationElement> result;
        check(walker->GetParentElement(child, &result), "get UIA parent");
        require(result.Get(), "UIA parent unavailable");
        return result;
    }

    void send(const char* input) const {
        auto pending = command;
        pending += L".new";
        std::ofstream stream(pending);
        require(static_cast<bool>(stream << input), "write directed fixture input");
        stream.close();
        std::filesystem::rename(pending, command);
        wait_for(input, [&] { return !std::filesystem::exists(command); });
    }
};

ExpandCollapseState expanded(IUIAutomationElement* node) {
    auto expand = pattern<IUIAutomationExpandCollapsePattern>(node, UIA_ExpandCollapsePatternId);
    ExpandCollapseState state{};
    check(expand->get_CurrentExpandCollapseState(&state), "read expanded state");
    return state;
}

bool selected(IUIAutomationElement* node) {
    auto select = pattern<IUIAutomationSelectionItemPattern>(node, UIA_SelectionItemPatternId);
    BOOL state = FALSE;
    check(select->get_CurrentIsSelected(&state), "read row selection");
    return state != FALSE;
}

bool aria(IUIAutomationElement* node, const wchar_t* property) {
    const std::wstring properties = L";" + text(node, UIA_AriaPropertiesPropertyId) + L";";
    return properties.find(L";" + std::wstring(property) + L";") != std::wstring::npos;
}

void verify_columns(Fixture& app, bool extended, bool foreground);

void verify_cells(Fixture& app, IUIAutomationElement* inventory, bool extended) {
    const int row = extended ? UIA_DataItemControlTypeId : UIA_ListItemControlTypeId;
    const int cell = extended ? UIA_DataItemControlTypeId : UIA_TextControlTypeId;
    const int header = extended ? UIA_DataItemControlTypeId : UIA_ButtonControlTypeId;
    auto verify_at = [&](int r, int c, const wchar_t* name, const wchar_t* role) {
        auto grid = pattern<IUIAutomationGridPattern>(inventory, UIA_GridPatternId);
        int rows = 0, columns = 0;
        check(grid->get_CurrentRowCount(&rows), "read Grid.RowCount");
        check(grid->get_CurrentColumnCount(&columns), "read Grid.ColumnCount");
        require(rows == 10 && columns == 4, "Grid counts include logical rows and data columns");
        ComPtr<IUIAutomationElement> result;
        check(grid->GetItem(r, c, &result), "Grid.GetItem returns realized cell");
        require(result.Get() && text(result.Get(), UIA_NamePropertyId) == name
            && text(result.Get(), UIA_AriaRolePropertyId) == role, "Grid.GetItem returns the requested role and value");
        auto item = pattern<IUIAutomationGridItemPattern>(result.Get(), UIA_GridItemPatternId);
        int actual_row = -1, actual_column = -1, rs = 0, cs = 0;
        ComPtr<IUIAutomationElement> owner;
        check(item->get_CurrentRow(&actual_row), "read GridItem.Row");
        check(item->get_CurrentColumn(&actual_column), "read GridItem.Column");
        check(item->get_CurrentRowSpan(&rs), "read GridItem.RowSpan");
        check(item->get_CurrentColumnSpan(&cs), "read GridItem.ColumnSpan");
        check(item->get_CurrentContainingGrid(&owner), "read GridItem.ContainingGrid");
        BOOL equal = FALSE;
        check(app.automation->CompareElements(owner.Get(), inventory, &equal), "compare containing table identity");
        require(equal && r == actual_row && c == actual_column && rs == 1 && cs == 1,
                "GridItem coordinates, spans and containing table");
        return result;
    };

    app.send("home");
    wait_for("Alpha starts with row focus", [&] {
        return flag(app.node(L"Alpha", row, extended ? L"row" : L"").Get(), UIA_HasKeyboardFocusPropertyId);
    });
    app.send("right");
    wait_for("a horizontal move focuses Alpha's cell instead of its row", [&] {
        return flag(app.node(L"Alpha", cell, extended ? L"rowheader" : L"").Get(), UIA_HasKeyboardFocusPropertyId);
    });
    app.send("right");
    wait_for("the next horizontal move focuses Alpha's quantity", [&] { return app.focused(L"10 units", cell); });
    if (extended) {
        verify_at(0, 0, L"Name", L"columnheader");
        const auto alpha = verify_at(1, 1, L"10 units", L"gridcell");
        ComPtr<IUIAutomationElement> focused;
        BOOL equal = FALSE;
        check(app.automation->GetFocusedElement(&focused), "read native focused cell");
        check(app.automation->CompareElements(alpha.Get(), focused.Get(), &equal), "compare cell identity with Grid.GetItem");
        require(equal, "cell focus and Grid.GetItem return the same provider");
        auto grid = pattern<IUIAutomationGridPattern>(inventory, UIA_GridPatternId);
        ComPtr<IUIAutomationElement> invalid;
        require(FAILED(grid->GetItem(-1, 1, &invalid)) && !invalid.Get(), "negative grid coordinates return no cell");
        require((FAILED(grid->GetItem(9, 1, &invalid)) || !invalid.Get()) && !invalid.Get(),
                "unrealized grid coordinate returns no cell");
    }
    app.send("up");
    wait_for("vertical movement reaches the Quantity header", [&] { return app.focused(L"Quantity", header); });
    app.send("down");
    wait_for("moving down preserves the column", [&] { return app.focused(L"10 units", cell); });
    app.send("down");
    wait_for("vertical movement skips Bravo in the same column", [&] { return app.focused(L"30 units", cell); });
    app.send("f2");
    wait_for("F2 moves native focus into the editor", [&] {
        return app.focused(L"Quantity", UIA_EditControlTypeId);
    });
    app.send("escape");
    wait_for("canceling the editor restores the cell", [&] { return app.focused(L"30 units", cell); });
    app.send("f2");
    wait_for("the same cell can open its editor again", [&] { return app.focused(L"Quantity", UIA_EditControlTypeId); });
    app.send("enter");
    wait_for("committing the editor restores the cell", [&] { return app.focused(L"30 units", cell); });
    app.send("end");
    wait_for("End scrolls to and focuses the last row in the same column", [&] { return app.focused(L"80 units", cell); });
    app.send("home");
    wait_for("Home restores the first row in the current column", [&] { return app.focused(L"10 units", cell); });
    app.send("move-first-row");
    wait_for("the focused cell follows its row key through a replacement model", [&] { return app.focused(L"10 units", cell); });
    if (extended) verify_at(7, 1, L"10 units", L"gridcell");
    app.send("restore-first-row");
    wait_for("returning the row restores its first logical position", [&] { return app.focused(L"10 units", cell); });
    app.send("swap-first-columns");
    wait_for("the focused cell follows its column key through reordering", [&] { return app.focused(L"10 units", cell); });
    if (extended) verify_at(1, 0, L"10 units", L"gridcell");
    app.send("swap-first-columns");
    wait_for("restoring column order keeps Quantity focused", [&] { return app.focused(L"10 units", cell); });
    if (extended) {
        const auto charlie = verify_at(3, 1, L"30 units", L"gridcell");
        check(charlie->SetFocus(), "request native focus on the Charlie quantity cell");
        wait_for("native SetFocus reaches the requested body cell", [&] { return app.focused(L"30 units", cell); });
        check(verify_at(1, 1, L"10 units", L"gridcell")->SetFocus(), "return native focus to Alpha's quantity");
        wait_for("returning native focus reaches Alpha's quantity", [&] { return app.focused(L"10 units", cell); });
    }
    for (const char* key : {"tab", "backtab"}) {
        app.send(key);
        wait_for("the table releases native focus on Tab and Backtab", [&] {
            ComPtr<IUIAutomationElement> focused;
            check(app.automation->GetFocusedElement(&focused), "get focus after tabbing");
            return focused.Get() && number(focused.Get(), UIA_ControlTypePropertyId)
                == (extended ? UIA_TreeItemControlTypeId : UIA_ListItemControlTypeId)
                && text(app.parent(focused.Get()).Get(), UIA_NamePropertyId) == L"Folders";
        });
        app.send("focus-table");
        wait_for("table entry restores the logical cell", [&] { return app.focused(L"10 units", cell); });
    }
    app.send("left");
    wait_for("the first left arrow focuses Alpha's row-header cell", [&] {
        return flag(app.node(L"Alpha", cell, extended ? L"rowheader" : L"").Get(), UIA_HasKeyboardFocusPropertyId);
    });
    app.send("left");
    wait_for("moving left out of the first data cell returns to row focus", [&] {
        return flag(app.node(L"Alpha", row, extended ? L"row" : L"").Get(), UIA_HasKeyboardFocusPropertyId);
    });
    app.send("rtl");
    app.send("left");
    app.send("left");
    wait_for("RTL left arrow enters and moves through the row in model order", [&] { return app.focused(L"10 units", cell); });
    app.send("right");
    app.send("right");
    wait_for("RTL right arrow exits the first data cell to row focus", [&] {
        return flag(app.node(L"Alpha", row, extended ? L"row" : L"").Get(), UIA_HasKeyboardFocusPropertyId);
    });
    app.send("ltr");
}

void verify_headers(Fixture& app, IUIAutomationElement* inventory, bool extended) {
    require(flag(inventory, UIA_IsGridPatternAvailablePropertyId) == extended
        && flag(inventory, UIA_IsTablePatternAvailablePropertyId) == extended,
        "Grid and Table availability");
    if (!extended) return;
    auto grid = pattern<IUIAutomationGridPattern>(inventory, UIA_GridPatternId);
    auto table = pattern<IUIAutomationTablePattern>(inventory, UIA_TablePatternId);
    RowOrColumnMajor order{};
    check(table->get_CurrentRowOrColumnMajor(&order), "read table traversal order");
    require(order == RowOrColumnMajor_RowMajor, "table must be row-major");
    auto at = [&](int r, int c) {
        ComPtr<IUIAutomationElement> item;
        check(grid->GetItem(r, c, &item), "get realized cell");
        require(item.Get(), "expected a realized cell");
        return item;
    };
    auto length = [](IUIAutomationElementArray* array) {
        int size = 0;
        if (array) check(array->get_Length(&size), "read header count");
        return size;
    };
    auto same = [&](IUIAutomationElementArray* headers, int index, IUIAutomationElement* expected) {
        ComPtr<IUIAutomationElement> actual;
        require(headers && index < length(headers), "missing table header");
        check(headers->GetElement(index, &actual), "read header element");
        BOOL equal = FALSE;
        check(app.automation->CompareElements(expected, actual.Get(), &equal), "compare header identity");
        require(equal, "header must be the same provider as Grid.GetItem");
    };
    const auto alpha = at(1, 0), quantity = at(0, 1), value = at(1, 1);
    require(text(alpha.Get(), UIA_NamePropertyId) == L"Alpha"
        && text(quantity.Get(), UIA_NamePropertyId) == L"Quantity"
        && text(value.Get(), UIA_NamePropertyId) == L"10 units", "header probe coordinates");
    ComPtr<IUIAutomationElementArray> rows, columns;
    check(table->GetCurrentRowHeaders(&rows), "read row headers");
    check(table->GetCurrentColumnHeaders(&columns), "read column headers");
    require(length(columns.Get()) == 4, "expected four column headers");
    for (int c = 0; c < 4; ++c) same(columns.Get(), c, at(0, c).Get());
    same(rows.Get(), 0, alpha.Get());
    auto cell = pattern<IUIAutomationTableItemPattern>(value.Get(), UIA_TableItemPatternId);
    check(cell->GetCurrentRowHeaderItems(&rows), "read quantity cell row header");
    check(cell->GetCurrentColumnHeaderItems(&columns), "read quantity cell column header");
    require(length(rows.Get()) == 1 && length(columns.Get()) == 1, "unrelated cell headers");
    same(rows.Get(), 0, alpha.Get());
    same(columns.Get(), 0, quantity.Get());
    auto header = pattern<IUIAutomationTableItemPattern>(quantity.Get(), UIA_TableItemPatternId);
    check(header->GetCurrentColumnHeaderItems(&columns), "query the column header itself");
    require(length(columns.Get()) == 0, "self-referential column header");
    header = pattern<IUIAutomationTableItemPattern>(alpha.Get(), UIA_TableItemPatternId);
    check(header->GetCurrentRowHeaderItems(&rows), "query the row header itself");
    require(length(rows.Get()) == 0, "self-referential row header");
    ComPtr<IUIAutomationElement> unavailable;
    grid->GetItem(9, 1, &unavailable);
    require(!unavailable.Get(), "header lookup realized an offscreen cell");
    std::puts("Table and TableItem returned matching realized Grid providers");
}

void verify(Fixture& app, DWORD pid, bool extended, bool columns_only, bool headers_only) {
    HWND fixture_window = nullptr;
    wait_for("attached to the native Inventory table", [&] {
        WindowSearch search{pid};
        EnumWindows(pick_window, reinterpret_cast<LPARAM>(&search));
        app.window.Reset();
        if (!search.handle || FAILED(app.automation->ElementFromHandle(search.handle, &app.window))
            || !app.window.Get() || !app.find(L"Inventory", UIA_TableControlTypeId).Get()) {
            return false;
        }
        fixture_window = search.handle;
        return true;
    });
    if (columns_only) {
        verify_columns(app, extended, false);
        return;
    }
    const auto inventory = app.node(L"Inventory", UIA_TableControlTypeId);
    verify_headers(app, inventory.Get(), extended);
    if (headers_only) return;
    wait_for("the fixture window has foreground focus", [&] { return GetForegroundWindow() == fixture_window; });
    app.node(L"Folders", UIA_TreeControlTypeId);
    const int tree_item = extended ? UIA_TreeItemControlTypeId : UIA_ListItemControlTypeId;
    const int row = extended ? UIA_DataItemControlTypeId : UIA_ListItemControlTypeId;
    const int header = extended ? UIA_DataItemControlTypeId : UIA_ButtonControlTypeId;
    const std::wstring_view row_role = extended ? L"row" : L"";
    require(aria(inventory.Get(), L"rowcount=10") == extended, "table row count includes header and footer");
    require(aria(inventory.Get(), L"colcount=4") == extended, "table data column count");
    if (extended) {
        const auto name = app.node(L"Name", header);
        const auto header_row = app.parent(name.Get());
        require(text(name.Get(), UIA_AriaRolePropertyId) == L"columnheader"
            && aria(name.Get(), L"colindex=1") && aria(name.Get(), L"rowindex=1"), "column header coordinates");
        require(text(header_row.Get(), UIA_AriaRolePropertyId) == L"row"
            && aria(header_row.Get(), L"rowindex=1"), "column belongs to header row");
        const auto cell = app.node(L"10 units", UIA_DataItemControlTypeId);
        const auto owner = app.parent(cell.Get());
        require(aria(cell.Get(), L"colindex=2") && aria(cell.Get(), L"rowindex=2")
            && text(owner.Get(), UIA_NamePropertyId) == L"Alpha"
            && text(owner.Get(), UIA_AriaRolePropertyId) == L"row", "grid cell belongs to Alpha's row");
        const auto row_header = app.node(L"Alpha", UIA_DataItemControlTypeId, L"rowheader");
        require(aria(row_header.Get(), L"colindex=1"), "row-header cell is in the first data column");
    }
    const auto documents = [&] { return app.node(L"Documents", tree_item); };
    const auto reports = [&] { return app.node(L"Reports", tree_item); };
    const auto year = [&] { return app.node(L"Year 2026", tree_item); };
    app.send("focus-tree");
    wait_for("tree delegates to the active Documents item", [&] { return app.focused(L"Documents", tree_item); });
    require(expanded(documents().Get()) == ExpandCollapseState_Collapsed, "initial Documents state");
    require(number(documents().Get(), UIA_LevelPropertyId) == (extended ? 1 : 0)
        || (!extended && number(documents().Get(), UIA_LevelPropertyId) == -1), "root level");
    check(pattern<IUIAutomationExpandCollapsePattern>(documents().Get(), UIA_ExpandCollapsePatternId)->Expand(),
          "expand Documents through UIA");
    wait_for("Documents expansion publishes Reports", [&] {
        return app.find(L"Reports", tree_item).Get() && expanded(documents().Get()) == ExpandCollapseState_Expanded;
    });
    require((number(reports().Get(), UIA_LevelPropertyId) == 2) == extended, "Reports level two");
    check(pattern<IUIAutomationExpandCollapsePattern>(reports().Get(), UIA_ExpandCollapsePatternId)->Expand(),
          "expand Reports through UIA");
    wait_for("Reports expansion publishes Year 2026", [&] { return app.find(L"Year 2026", tree_item).Get(); });
    auto leaf = year();
    require((number(leaf.Get(), UIA_LevelPropertyId) == 3) == extended, "Year level three");
    if (extended) {
        require(expanded(leaf.Get()) == ExpandCollapseState_LeafNode, "leaf does not report expandable state");
        require(aria(leaf.Get(), L"level=3"), "UIA ARIA level is also one-based");
    } else {
        require(!flag(leaf.Get(), UIA_IsExpandCollapsePatternAvailablePropertyId), "stock leaf has no Expand pattern");
    }
    app.send("down");
    wait_for("tree keyboard moves focus without selecting", [&] {
        return app.focused(L"Year 2026", tree_item) && !selected(year().Get());
    });
    check(pattern<IUIAutomationTogglePattern>(app.node(L"Year 2026", UIA_CheckBoxControlTypeId).Get(),
          UIA_TogglePatternId)->Toggle(), "select Year 2026 through UIA");
    wait_for("checkbox selects Year 2026", [&] { return selected(year().Get()); });
    app.send("left");
    wait_for("Parent navigation keeps Year 2026 selected", [&] {
        return app.focused(L"Reports", tree_item) && selected(year().Get());
    });
    app.send("down");
    wait_for("focus returns to the selected descendant before native collapse", [&] {
        return app.focused(L"Year 2026", tree_item) && selected(year().Get());
    });
    if (extended) {
        check(pattern<IUIAutomationExpandCollapsePattern>(reports().Get(), UIA_ExpandCollapsePatternId)->Collapse(),
              "collapse Reports through UIA");
    } else {
        check(pattern<IUIAutomationInvokePattern>(app.node(L"Collapse Reports", UIA_ButtonControlTypeId).Get(),
              UIA_InvokePatternId)->Invoke(), "invoke stock Collapse Reports button");
    }
    wait_for("collapse hides descendants and leaves focus on Reports", [&] {
        return !app.find(L"Year 2026", tree_item).Get()
            && expanded(reports().Get()) == ExpandCollapseState_Collapsed && app.focused(L"Reports", tree_item);
    });
    check(pattern<IUIAutomationExpandCollapsePattern>(reports().Get(), UIA_ExpandCollapsePatternId)->Expand(),
          "reopen Reports through UIA");
    wait_for("reopening restores Year 2026 selection", [&] {
        auto visible = app.find(L"Year 2026", tree_item);
        return visible.Get() && selected(visible.Get());
    });
    if (extended) {
        const auto selection = pattern<IUIAutomationSelectionItemPattern>(year().Get(), UIA_SelectionItemPatternId);
        check(selection->RemoveFromSelection(), "clear Year 2026 through UIA SelectionItem");
        wait_for("direct selection removal updates the tree item", [&] { return !selected(year().Get()); });
        check(selection->AddToSelection(), "add Year 2026 through UIA SelectionItem");
        wait_for("direct selection works when the tree selection is empty", [&] { return selected(year().Get()); });
    }
    const auto archive = app.node(L"Archive", tree_item);
    BOOL enabled = TRUE;
    check(archive->get_CurrentIsEnabled(&enabled), "read Archive enabled state");
    require(!enabled && expanded(archive.Get()) == ExpandCollapseState_Collapsed, "disabled branch is collapsed");
    auto disabled_expand = pattern<IUIAutomationExpandCollapsePattern>(archive.Get(), UIA_ExpandCollapsePatternId);
    require(disabled_expand->Expand() == UIA_E_ELEMENTNOTENABLED, "UIA rejects disabled expansion");
    require(!app.find(L"Archived notes", tree_item).Get(), "disabled expansion has no projection effect");

    app.send("focus-table");
    wait_for("table delegates focus to the first body row", [&] { return app.focused(L"Alpha", row); });
    check(pattern<IUIAutomationTogglePattern>(app.node(L"Alpha", UIA_CheckBoxControlTypeId).Get(),
          UIA_TogglePatternId)->Toggle(), "select Alpha through UIA");
    app.send("down");
    wait_for("table keyboard skips disabled Bravo and preserves selection", [&] {
        return app.focused(L"Charlie", row) && !selected(app.node(L"Charlie", row, row_role).Get())
            && selected(app.node(L"Alpha", row, row_role).Get());
    });
    if (extended) {
        const auto alpha = [&] { return app.node(L"Alpha", row, row_role); };
        const auto selection = pattern<IUIAutomationSelectionItemPattern>(alpha().Get(), UIA_SelectionItemPatternId);
        check(selection->RemoveFromSelection(), "clear Alpha through UIA SelectionItem");
        wait_for("direct selection removal updates the table row", [&] { return !selected(alpha().Get()); });
        check(selection->AddToSelection(), "add Alpha through UIA SelectionItem");
        wait_for("direct selection works when the table selection is empty", [&] { return selected(alpha().Get()); });
        const auto charlie = [&] { return app.node(L"Charlie", row, row_role); };
        const auto other = pattern<IUIAutomationSelectionItemPattern>(charlie().Get(), UIA_SelectionItemPatternId);
        check(other->AddToSelection(), "add Charlie through UIA SelectionItem");
        wait_for("direct selection leaves other selected rows in place", [&] {
            return selected(charlie().Get()) && selected(alpha().Get());
        });
        check(other->RemoveFromSelection(), "remove Charlie through UIA SelectionItem");
        wait_for("direct removal only affects the addressed row", [&] {
            return !selected(charlie().Get()) && selected(alpha().Get());
        });
    }
    verify_cells(app, inventory.Get(), extended);
    verify_columns(app, extended, true);
}

void verify_columns(Fixture& app, bool extended, bool foreground) {
    const int header = extended ? UIA_DataItemControlTypeId : UIA_ButtonControlTypeId;
    const int row = extended ? UIA_DataItemControlTypeId : UIA_ListItemControlTypeId;
    const std::wstring_view row_role = extended ? L"row" : L"";
    const auto name = [&] { return app.node(L"Name", header); };
    const auto command_type = extended ? UIA_MenuItemControlTypeId : UIA_ListItemControlTypeId;
    const auto open = [&] {
        check(pattern<IUIAutomationExpandCollapsePattern>(name().Get(), UIA_ExpandCollapsePatternId)->Expand(),
              "open the Name menu through UIA");
    };
    const auto invoke = [&](const wchar_t* command) {
        wait_for("the Name menu exposes and invokes its command", [&] {
            const auto item = app.find(command, command_type);
            if (!item.Get()) return false;
            check(pattern<IUIAutomationInvokePattern>(item.Get(), UIA_InvokePatternId)->Invoke(),
                  "invoke the column menu command");
            return true;
        });
    };
    const auto choose = [&](const wchar_t* command) {
        open();
        invoke(command);
    };
    for (const auto& [sort, help, command] : {
            std::tuple{L"sort=ascending", L"Ascending", L"Sort Ascending"},
            std::tuple{L"sort=descending", L"Descending", L"Sort Descending"}}) {
        choose(command);
        wait_for("committed sort updated header metadata", [&] {
            const auto current = name();
            return text(current.Get(), UIA_FullDescriptionPropertyId) == help && (!extended || aria(current.Get(), sort));
        });
    }
    require(!extended || aria(app.node(L"Hotel", row, row_role).Get(), L"rowindex=2"), "descending sort reindexes Hotel");
    open();
    wait_for("the Name menu exposes all commands", [&] { return app.find(L"Sort Ascending", command_type).Get(); });
    app.send("end");
    const auto active_resize = [&] {
        return app.find(L"Resize column", command_type).Get()
            && (!foreground || app.focused(L"Resize column", command_type));
    };
    wait_for("Resize column is the active command", active_resize);
    app.send("remove-sort-options");
    wait_for("Resize column survives removal of the sort commands", [&] {
        return !app.find(L"Sort Ascending", command_type).Get() && active_resize();
    });
    app.send("restore-sort-options");
    wait_for("Resize column survives restoration of the sort commands", [&] {
        return app.find(L"Sort Ascending", command_type).Get() && active_resize();
    });
    invoke(L"Resize column");
    wait_for("native provider exposes the resize range", [&] {
        return app.find(L"Resize column Name", UIA_SliderControlTypeId).Get()
            && (!foreground || app.focused(L"Resize column Name", UIA_SliderControlTypeId));
    });
    const auto resize = app.node(L"Resize column Name", UIA_SliderControlTypeId);
    auto range = pattern<IUIAutomationRangeValuePattern>(resize.Get(), UIA_RangeValuePatternId);
    double min = 0, max = 0, width = 0;
    check(range->get_CurrentMinimum(&min), "get column minimum");
    check(range->get_CurrentMaximum(&max), "get column maximum");
    check(range->get_CurrentValue(&width), "get column width");
    require(min == 96 && max == 220 && width == 144, "native range exposes the host bounds and starting width");
    app.send("tighten-column-bounds");
    wait_for("UIA range reflects tightened live bounds", [&] {
        return SUCCEEDED(range->get_CurrentMinimum(&min)) && SUCCEEDED(range->get_CurrentMaximum(&max))
            && SUCCEEDED(range->get_CurrentValue(&width)) && min == 146 && max == 150 && width == 146;
    });
    check(range->SetValue(149), "send UIA range adjustment");
    wait_for("UIA range stops at the tightened maximum", [&] {
        return SUCCEEDED(range->get_CurrentValue(&width)) && width == 150;
    });
    app.send("widen-column-bounds");
    wait_for("UIA range reflects widened live bounds", [&] {
        return SUCCEEDED(range->get_CurrentMinimum(&min)) && SUCCEEDED(range->get_CurrentMaximum(&max))
            && min == 96 && max == 220;
    });
    check(range->SetValue(200), "send UIA range adjustment after widening");
    wait_for("UIA range resumes its ten-pixel step", [&] {
        return SUCCEEDED(range->get_CurrentValue(&width)) && width == 160;
    });
    app.send("escape");
    wait_for("Escape closes the native range", [&] { return !app.find(L"Resize column Name", UIA_SliderControlTypeId).Get(); });
    choose(L"Resize column");
    wait_for("a new session exposes the committed width", [&] {
        auto node = app.find(L"Resize column Name", UIA_SliderControlTypeId);
        return node.Get() && SUCCEEDED(pattern<IUIAutomationRangeValuePattern>(node.Get(), UIA_RangeValuePatternId)
            ->get_CurrentValue(&width)) && width == 160;
    });
    app.send("escape");
    app.send("table-tail");
    wait_for("scrolling exposes footer and drops the previous first row", [&] {
        return app.find(L"Summary", row, row_role).Get() && !app.find(L"Hotel", row, row_role).Get();
    });
    require(!extended || aria(app.node(L"Summary", row, row_role).Get(), L"rowindex=10"), "footer logical row");
    if (extended) {
        auto inventory = app.node(L"Inventory", UIA_TableControlTypeId);
        auto grid = pattern<IUIAutomationGridPattern>(inventory.Get(), UIA_GridPatternId);
        ComPtr<IUIAutomationElement> blank;
        check(grid->GetItem(9, 3, &blank), "look up an empty footer cell after scrolling");
        require(blank.Get() && text(blank.Get(), UIA_NamePropertyId).empty()
            && aria(blank.Get(), L"rowindex=10") && aria(blank.Get(), L"colindex=4")
            && !flag(blank.Get(), UIA_IsKeyboardFocusablePropertyId), "blank footer cell exists outside keyboard traversal");
    }
}

int wmain(int argc, wchar_t** argv) {
    const bool columns_only = argc == 5 && std::wstring_view(argv[4]) == L"--columns-only";
    const bool headers_only = argc == 5 && std::wstring_view(argv[4]) == L"--headers-only";
    if ((argc != 4 && !columns_only && !headers_only) || (std::wstring_view(argv[2]) != L"stock" && std::wstring_view(argv[2]) != L"extended")) {
        std::fputs("usage: uia.exe <pid> <stock|extended> <fixture command file> [--columns-only|--headers-only]\n", stderr);
        return 2;
    }
    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 2;
    int status = 0;
    ComPtr<IUIAutomation> uia;
    try {
        check(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&uia)),
              "start UI Automation");
        Fixture app{uia.Get(), argv[3], {}};
        verify(app, std::stoul(argv[1]), std::wstring_view(argv[2]) == L"extended", columns_only, headers_only);
    } catch (const std::exception& error) {
        std::fprintf(stderr, "UIA table and tree probe: %s\n", error.what());
        ComPtr<IUIAutomationElement> focused;
        if (uia.Get() && SUCCEEDED(uia->GetFocusedElement(&focused)) && focused.Get()) {
            try {
                if (number(focused.Get(), UIA_ProcessIdPropertyId) == std::stoi(argv[1])) {
                    std::fwprintf(stderr, L"Fixture focus: %ls (%ls, %d)\n",
                        text(focused.Get(), UIA_NamePropertyId).c_str(), text(focused.Get(), UIA_AriaRolePropertyId).c_str(),
                        number(focused.Get(), UIA_ControlTypePropertyId));
                } else {
                    std::fputs("Focus was outside the fixture process\n", stderr);
                }
            } catch (...) {
                std::fputs("Focused element changed while reading diagnostics\n", stderr);
            }
        }
        status = 1;
    } catch (const ReplacedElement&) {
        std::fputs("UIA element disappeared outside a bounded provider wait\n", stderr);
        status = 1;
    }
    uia.Reset();
    CoUninitialize();
    return status;
}
