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
