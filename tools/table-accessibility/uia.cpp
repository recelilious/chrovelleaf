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
#include <utility>

using Microsoft::WRL::ComPtr;

void require(bool ok, const char* what) {
    if (!ok) throw std::runtime_error(what);
}

void check(HRESULT status, const char* what) {
    if (FAILED(status)) {
        std::fprintf(stderr, "%s: 0x%08lx\n", what, static_cast<unsigned long>(status));
        throw std::runtime_error(what);
    }
}

template<class F>
void wait_for(const char* label, F predicate) {
    const auto deadline = GetTickCount64() + 8000;
    do {
        if (predicate()) {
            std::puts(label);
            return;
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

void verify(Fixture& app, DWORD pid, bool extended) {
    wait_for("attached to the native Inventory table", [&] {
        WindowSearch search{pid};
        EnumWindows(pick_window, reinterpret_cast<LPARAM>(&search));
        app.window.Reset();
        return search.handle && SUCCEEDED(app.automation->ElementFromHandle(search.handle, &app.window))
            && app.window.Get() && app.find(L"Inventory", UIA_TableControlTypeId).Get();
    });
    app.node(L"Folders", UIA_TreeControlTypeId);
    const int tree_item = extended ? UIA_TreeItemControlTypeId : UIA_ListItemControlTypeId;
    const int row = extended ? UIA_DataItemControlTypeId : UIA_ListItemControlTypeId;
    const int header = extended ? UIA_DataItemControlTypeId : UIA_ButtonControlTypeId;
    const std::wstring_view row_role = extended ? L"row" : L"";
    const auto inventory = app.node(L"Inventory", UIA_TableControlTypeId);
    require(aria(inventory.Get(), L"rowcount=10") == extended, "table row count includes header and footer");
    require(aria(inventory.Get(), L"colcount=4") == extended, "table data column count");
    require(!flag(inventory.Get(), UIA_IsGridPatternAvailablePropertyId)
        && !flag(inventory.Get(), UIA_IsTablePatternAvailablePropertyId), "table metadata does not provide lookup patterns");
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
    for (const auto& [sort, help] : {std::pair{L"sort=ascending", L"Ascending"},
                                    std::pair{L"sort=descending", L"Descending"}}) {
        check(pattern<IUIAutomationInvokePattern>(app.node(L"Name", header).Get(),
              UIA_InvokePatternId)->Invoke(), "activate Name sort through UIA");
        wait_for("committed sort updated header metadata", [&] {
            const auto name = app.node(L"Name", header);
            return text(name.Get(), UIA_FullDescriptionPropertyId) == help && (!extended || aria(name.Get(), sort));
        });
    }
    require(!extended || aria(app.node(L"Hotel", row, row_role).Get(), L"rowindex=2"), "descending sort reindexes Hotel");
    app.send("table-tail");
    wait_for("scrolling exposes footer and drops the previous first row", [&] {
        return app.find(L"Summary", row, row_role).Get() && !app.find(L"Hotel", row, row_role).Get();
    });
    require(!extended || aria(app.node(L"Summary", row, row_role).Get(), L"rowindex=10"), "footer logical row");
}

int wmain(int argc, wchar_t** argv) {
    if (argc != 4 || (std::wstring_view(argv[2]) != L"stock" && std::wstring_view(argv[2]) != L"extended")) {
        std::fputs("usage: uia.exe <pid> <stock|extended> <fixture command file>\n", stderr);
        return 2;
    }
    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 2;
    int status = 0;
    try {
        ComPtr<IUIAutomation> uia;
        check(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&uia)),
              "start UI Automation");
        Fixture app{uia.Get(), argv[3], {}};
        verify(app, std::stoul(argv[1]), std::wstring_view(argv[2]) == L"extended");
    } catch (const std::exception& error) {
        std::fprintf(stderr, "UIA table and tree probe: %s\n", error.what());
        status = 1;
    }
    CoUninitialize();
    return status;
}
