// SPDX-License-Identifier: Apache-2.0

void verify_listview_grid_roles(IUIAutomation* uia, DWORD pid, bool extended) {
    const auto window = wait_for_tree(uia, pid, L"Collection Grid Semantics", L"Items");
    const auto grid = named(uia, window.Get(), UIA_NamePropertyId, L"Items");
    const auto row = named(uia, grid.Get(), UIA_AriaRolePropertyId, extended ? L"row" : L"option", 3);
    const auto cell = named(uia, grid.Get(), UIA_NamePropertyId, L"Select First First", extended ? 1 : 0);
    require(get_int(grid.Get(), UIA_ControlTypePropertyId)
        == (extended ? UIA_DataGridControlTypeId : UIA_ListControlTypeId), "ListView container type");
    const auto grid_role = get_text(grid.Get(), UIA_AriaRolePropertyId);
    const auto row_role = get_text(row.Get(), UIA_AriaRolePropertyId);
    const auto cell_role = cell ? get_text(cell.Get(), UIA_AriaRolePropertyId) : L"";
    require(grid_role == (extended ? L"grid" : L"listbox"), "ListView ARIA role");
    require(cell_role == (extended ? L"gridcell" : L""), "ListView cell ARIA role");
    std::printf("UIA AriaRole container=%ls row=%ls cell=%ls\n",
                grid_role.c_str(), row_role.c_str(), cell_role.c_str());
}

void change_listview_grid_selection(IUIAutomation2* uia, DWORD pid, const wchar_t* name, std::wstring_view operation) {
    require(operation == L"add" || operation == L"remove", "use add or remove for the row selection operation");
    // Isolate the provider's selection behavior from the client's optional focus request.
    check(uia->put_AutoSetFocus(FALSE), "disable automatic focus for selection");
    const auto window = wait_for_tree(uia, pid, L"Collection Grid Semantics", L"Items");
    const auto grid = named(uia, window.Get(), UIA_NamePropertyId, L"Items");
    const auto label = text_condition(uia, UIA_NamePropertyId, name);
    const auto role = text_condition(uia, UIA_AriaRolePropertyId, L"row");
    ComPtr<IUIAutomationCondition> query;
    check(uia->CreateAndCondition(label.Get(), role.Get(), &query), "identify the named ListView row");
    ComPtr<IUIAutomationElement> row;
    check(grid->FindFirst(TreeScope_Descendants, query.Get(), &row), "find the ListView selection row");
    require(row.Get() != nullptr, "missing ListView selection row");
    require(get_int(row.Get(), UIA_ControlTypePropertyId) == UIA_DataItemControlTypeId, "ListView selection row type");
    ComPtr<IUIAutomationSelectionItemPattern> selection;
    check(row->GetCurrentPatternAs(UIA_SelectionItemPatternId, IID_PPV_ARGS(&selection)), "get UIA row selection pattern");
    require(selection.Get() != nullptr, "missing ListView row selection pattern");
    if (operation == L"add") {
        check(selection->AddToSelection(), "add the ListView row to selection");
    } else {
        check(selection->RemoveFromSelection(), "remove the ListView row from selection");
    }
}
