// SPDX-License-Identifier: Apache-2.0

void verify_selection_rows(IUIAutomation* uia, DWORD pid, bool extended) {
    const wchar_t* checkbox_name = L"Notification channels for this account";
    const wchar_t* radio_name = L"Delivery frequency for grouped summaries";
    const auto window = wait_for_tree(uia, pid, L"Chrovelleaf selection rows", checkbox_name);
    const auto checkbox_group = named(uia, window.Get(), UIA_NamePropertyId, checkbox_name);
    const auto radio_group = named(uia, window.Get(), UIA_NamePropertyId, radio_name);
    const auto checkbox_description = get_text(checkbox_group.Get(), UIA_FullDescriptionPropertyId);
    const auto radio_description = get_text(radio_group.Get(), UIA_FullDescriptionPropertyId);
    require(get_int(checkbox_group.Get(), UIA_ControlTypePropertyId) == UIA_GroupControlTypeId, "checkbox group role");
    require(get_int(radio_group.Get(), UIA_ControlTypePropertyId) == UIA_GroupControlTypeId, "radio group role");
    require(checkbox_description == L"Required. Choose channels that work on all of your devices.",
        "required checkbox group description");
    require(radio_description == L"Invalid. Pick an available schedule before continuing.",
        "invalid radio group description");

    const auto checkbox = named(uia, checkbox_group.Get(), UIA_NamePropertyId, L"Send notifications by email");
    const auto disabled = named(uia, checkbox_group.Get(), UIA_NamePropertyId, L"Send text messages");
    const auto daily = named(uia, radio_group.Get(), UIA_NamePropertyId, L"Send the daily email summary");
    const auto weekly = named(uia, radio_group.Get(), UIA_NamePropertyId, L"Send the weekly email summary");
    require(get_text(checkbox.Get(), UIA_FullDescriptionPropertyId) ==
        L"Uses the address in your profile. Choose channels that work on all of your devices.",
        "option and inherited descriptions");
    require(get_text(daily.Get(), UIA_FullDescriptionPropertyId).find(
        L"One message arrives each morning. Pick an available schedule before continuing.") != std::wstring::npos,
        "radio option and group error");
    BOOL enabled = TRUE;
    check(disabled->get_CurrentIsEnabled(&enabled), "read disabled checkbox option");
    require(!enabled, "disabled checkbox option is enabled");

    ComPtr<IUIAutomationTogglePattern> toggle;
    ComPtr<IUIAutomationSelectionItemPattern> first;
    ComPtr<IUIAutomationSelectionItemPattern> second;
    check(checkbox->GetCurrentPatternAs(UIA_TogglePatternId, IID_PPV_ARGS(&toggle)), "checkbox toggle pattern");
    check(daily->GetCurrentPatternAs(UIA_SelectionItemPatternId, IID_PPV_ARGS(&first)), "daily radio selection pattern");
    check(weekly->GetCurrentPatternAs(UIA_SelectionItemPatternId, IID_PPV_ARGS(&second)), "weekly radio selection pattern");
    require(toggle.Get() && first.Get() && second.Get(), "missing selection patterns");
    ToggleState state = ToggleState_Off;
    BOOL daily_selected = FALSE, weekly_selected = TRUE;
    const auto values = [&] {
        check(toggle->get_CurrentToggleState(&state), "read checkbox state");
        check(first->get_CurrentIsSelected(&daily_selected), "read daily selection");
        check(second->get_CurrentIsSelected(&weekly_selected), "read weekly selection");
    };
    values();
    require(state == ToggleState_On && daily_selected && !weekly_selected, "initial selected values");
    check(toggle->Toggle(), "toggle the selected checkbox");
    check(second->Select(), "select the weekly radio");
    for (int attempt = 0; attempt < 50; ++attempt) {
        values();
        if (state == ToggleState_Off && !daily_selected && weekly_selected) break;
        Sleep(40);
    }
    require(state == ToggleState_Off && !daily_selected && weekly_selected, "selected values after UIA actions");
    std::printf("%s UIA checkbox group: %ls\nradio group: %ls\noption help and initial/updated selection passed\n",
        extended ? "extended" : "stock", checkbox_description.c_str(), radio_description.c_str());
}
