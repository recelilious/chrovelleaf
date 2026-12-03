// SPDX-License-Identifier: Apache-2.0

template<typename Predicate>
void wait_for_form(Predicate ready, const char* message) {
    const auto end = GetTickCount64() + 5000;
    do {
        if (ready()) return;
        Sleep(40);
    } while (GetTickCount64() < end);
    throw std::runtime_error(message);
}

std::wstring form_relationship(IUIAutomationElement* element) {
    ComPtr<IUIAutomationElementArray> targets;
    check(element->get_CurrentDescribedBy(&targets), "read UIA DescribedBy");
    if (!targets) return L"";
    int count = 0;
    check(targets->get_Length(&count), "count relationship targets");
    if (!count) return L"";
    require(count == 1, "expected one description relationship");
    ComPtr<IUIAutomationElement> target;
    check(targets->GetElement(0, &target), "read description target");
    return get_text(target.Get(), UIA_NamePropertyId);
}

void verify_form_validation(IUIAutomation* uia, DWORD pid, bool extended) {
    const auto window = wait_for_tree(uia, pid, L"Chrovelleaf form validation", L"Submit");
    const auto find = [&](const wchar_t* name) { return named(uia, window.Get(), UIA_NamePropertyId, name); };
    const auto present = [&](const wchar_t* name) {
        auto condition = text_condition(uia, UIA_NamePropertyId, name);
        ComPtr<IUIAutomationElement> item;
        check(window->FindFirst(TreeScope_Descendants, condition.Get(), &item), "check form result");
        return item.Get() != nullptr;
    };
    const auto invoke = [&](const wchar_t* name) {
        ComPtr<IUIAutomationInvokePattern> pattern;
        check(find(name)->GetCurrentPatternAs(UIA_InvokePatternId, IID_PPV_ARGS(&pattern)), "get button action");
        require(pattern.Get() != nullptr, "missing invoke pattern");
        check(pattern->Invoke(), "invoke form action");
    };
    const auto focused = [](IUIAutomationElement* field) {
        BOOL value = FALSE;
        check(field->get_CurrentHasKeyboardFocus(&value), "read field focus");
        return value != FALSE;
    };
    const auto edit = [](IUIAutomationElement* field, const wchar_t* value) {
        ComPtr<IUIAutomationValuePattern> pattern;
        check(field->GetCurrentPatternAs(UIA_ValuePatternId, IID_PPV_ARGS(&pattern)), "get editor value pattern");
        require(pattern.Get() != nullptr, "missing editor value pattern");
        BSTR text = SysAllocString(value);
        require(text != nullptr, "allocate editor value");
        const auto status = pattern->SetValue(text);
        SysFreeString(text);
        check(status, "edit the focused field through UIA");
    };
    const auto validate = [&](IUIAutomationElement* field, bool required, bool invalid, const wchar_t* message) {
        BOOL native_required = FALSE;
        check(field->get_CurrentIsRequiredForForm(&native_required), "read UIA form requirement");
        VARIANT validity{};
        check(field->GetCurrentPropertyValueEx(UIA_IsDataValidForFormPropertyId, TRUE, &validity), "read provider form validity");
        const bool reported = validity.vt == VT_BOOL;
        const bool native_invalid = reported && validity.boolVal == VARIANT_FALSE;
        VariantClear(&validity);
        const auto description = get_text(field, UIA_FullDescriptionPropertyId);
        const auto target = form_relationship(field);
        if (extended) {
            return (native_required != FALSE) == required && reported && native_invalid == invalid
                && description == message && target == message;
        }
        const auto expected = std::wstring(required ? (invalid ? L"Required. Invalid. " : L"Required. ") : L"") + message;
        return native_required == FALSE && !reported && description == expected && target.empty();
    };

    const auto title = find(L"Title");
    const auto notes = find(L"Notes");
    const auto search = find(L"Search term");
    BOOL required = FALSE, valid = FALSE;
    check(title->get_CurrentIsRequiredForForm(&required), "read title requirement");
    check(title->get_CurrentIsDataValidForForm(&valid), "read title validity");
    std::printf("title initial required=%d valid=%d description=\"%ls\" target=\"%ls\"\n",
        required, valid, get_text(title.Get(), UIA_FullDescriptionPropertyId).c_str(), form_relationship(title.Get()).c_str());
    require(validate(title.Get(), true, false, L"Shown in your library."), "initial title semantics");
    require(validate(notes.Get(), true, false, L"Shared with your team."), "initial notes semantics");
    require(validate(search.Get(), false, false, L"Search by place."), "optional search relationship");

    invoke(L"Submit");
    wait_for_form([&] { return present(L"Blocked: title") && focused(title.Get())
        && validate(title.Get(), true, true, L"Enter a title.")
        && validate(notes.Get(), true, true, L"Enter notes."); }, "first failure, all errors and focus");
    std::puts("empty submit focused Title and exposed both errors");

    edit(title.Get(), L"Atlas");
    require(validate(title.Get(), true, true, L"Enter a title."), "error remains during correction");
    check(notes->SetFocus(), "commit title correction by moving focus");
    wait_for_form([&] { return validate(title.Get(), true, false, L"Shown in your library."); }, "restore title help");
    invoke(L"Submit");
    wait_for_form([&] { return present(L"Blocked: notes") && focused(notes.Get()); }, "focus second eligible field");
    edit(notes.Get(), L"Routes");
    check(title->SetFocus(), "commit notes correction by moving focus");
    wait_for_form([&] { return validate(notes.Get(), true, false, L"Shared with your team."); }, "restore notes help");
    invoke(L"Submit");
    wait_for_form([&] { return present(L"Submitted"); }, "submit valid form");

    invoke(L"Reject title");
    wait_for_form([&] { return validate(title.Get(), true, true, L"Already assigned."); }, "show server error");
    check(title->SetFocus(), "focus server-rejected title");
    wait_for_form([&] { return focused(title.Get()); }, "title focus");
    edit(title.Get(), L"Atlas revised");
    check(notes->SetFocus(), "commit host correction by moving focus");
    wait_for_form([&] { return validate(title.Get(), true, false, L"Shown in your library."); }, "clear server error");
    invoke(L"Reject title");
    wait_for_form([&] { return validate(title.Get(), true, true, L"Already assigned."); }, "reapply server error");
    invoke(L"Reset");
    wait_for_form([&] { return present(L"Reset complete")
        && validate(title.Get(), true, false, L"Shown in your library.")
        && validate(notes.Get(), true, false, L"Shared with your team."); }, "reset form validation");
    invoke(L"ARIA mode");
    invoke(L"Submit");
    wait_for_form([&] { return present(L"Submitted"); }, "submit empty ARIA form");
    require(validate(title.Get(), true, false, L"Shown in your library."), "ARIA submission preserved help");
    invoke(L"Reject title");
    wait_for_form([&] { return validate(title.Get(), true, true, L"Already assigned."); }, "ARIA mode exposes controlled error");
    std::puts("UIA native, ARIA, relationship, correction and reset assertions passed");
}
