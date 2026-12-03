// SPDX-License-Identifier: Apache-2.0

void print_json_string(std::wstring_view text) {
    std::putchar('"');
    for (wchar_t ch : text) {
        if (ch == L'\\' || ch == L'"') std::printf("\\%c", static_cast<int>(ch));
        else if (ch < 32 || ch > 126) std::printf("\\u%04x", static_cast<unsigned>(ch));
        else std::putchar(static_cast<int>(ch));
    }
    std::putchar('"');
}

void print_runtime_id(IUIAutomationElement* element) {
    SAFEARRAY* id = nullptr;
    check(element->GetRuntimeId(&id), "read reader target runtime ID");
    require(id != nullptr, "the reader target has no runtime ID");
    long start = 0;
    long end = 0;
    check(SafeArrayGetLBound(id, 1, &start), "read start of runtime ID");
    check(SafeArrayGetUBound(id, 1, &end), "read end of runtime ID");
    std::putchar('[');
    for (long i = start; i <= end; ++i) {
        long part = 0;
        check(SafeArrayGetElement(id, &i, &part), "read runtime ID entry");
        std::printf(i == start ? "%ld" : ",%ld", part);
    }
    std::putchar(']');
    SafeArrayDestroy(id);
}

ComPtr<IUIAutomationElement> reader_control(IUIAutomation* uia, IUIAutomationElement* root,
    const wchar_t* name, long control_type) {
    auto label = text_condition(uia, UIA_NamePropertyId, name);
    if (control_type == UIA_EditControlTypeId) {
        // Chromium includes the nonbreaking space before the required marker in the UIA name.
        const auto required_label = std::wstring(name) + L"\u00a0";
        const auto marked = text_condition(uia, UIA_NamePropertyId, required_label.c_str());
        ComPtr<IUIAutomationCondition> labels;
        check(uia->CreateOrCondition(label.Get(), marked.Get(), &labels), "query required-label variants");
        label = std::move(labels);
    }
    VARIANT type{};
    type.vt = VT_I4;
    type.lVal = control_type;
    ComPtr<IUIAutomationCondition> role;
    ComPtr<IUIAutomationCondition> conditions;
    check(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, type, &role), "query reader control type");
    check(uia->CreateAndCondition(label.Get(), role.Get(), &conditions), "query reader control");
    ComPtr<IUIAutomationElement> control;
    check(root->FindFirst(TreeScope_Descendants, conditions.Get(), &control), "find reader control");
    if (!control) {
        ComPtr<IUIAutomationElementArray> matches;
        check(root->FindAll(TreeScope_Descendants, label.Get(), &matches), "inspect reader control roles");
        int count = 0;
        check(matches->get_Length(&count), "count reader labels");
        std::fprintf(stderr, "%ls expected role %ld; exposed", name, control_type);
        for (int i = 0; i < count; ++i) {
            ComPtr<IUIAutomationElement> match;
            check(matches->GetElement(i, &match), "read reader label");
            std::fprintf(stderr, " %ld", get_int(match.Get(), UIA_ControlTypePropertyId));
        }
        std::fputc('\n', stderr);
        throw std::runtime_error("the reader fixture control is absent");
    }
    return control;
}

void print_reader_field(IUIAutomationElement* field) {
    BOOL required = FALSE;
    check(field->get_CurrentIsRequiredForForm(&required), "read UIA form required");
    VARIANT valid{};
    check(field->GetCurrentPropertyValueEx(UIA_IsDataValidForFormPropertyId, TRUE, &valid), "read UIA form validity");
    std::printf("{\"required\":%s,\"valid\":%s,\"value\":", required ? "true" : "false",
        valid.vt != VT_BOOL ? "null" : valid.boolVal == VARIANT_FALSE ? "false" : "true");
    VariantClear(&valid);
    print_json_string(get_text(field, UIA_ValueValuePropertyId));
    std::printf(",\"description\":");
    print_json_string(get_text(field, UIA_FullDescriptionPropertyId));
    std::printf(",\"helpText\":");
    print_json_string(get_text(field, UIA_HelpTextPropertyId));
    std::printf(",\"describedBy\":");
    print_json_string(form_relationship(field));
    std::printf(",\"runtimeId\":");
    print_runtime_id(field);
    std::putchar('}');
}

void form_reader_probe(IUIAutomation* uia, HWND handle, const wchar_t* focus) {
    require(handle && IsWindow(handle) && GetForegroundWindow() == handle, "the Form reader fixture must be foreground");
    ComPtr<IUIAutomationElement> window;
    check(uia->ElementFromHandle(handle, &window), "get Form reader window");
    if (focus) {
        const std::wstring_view name(focus);
        const bool field = name == L"Title" || name == L"Notes";
        require(field || name == L"Submit" || name == L"Reset", "unknown Form reader target");
        const auto target = reader_control(uia, window.Get(), focus, field ? UIA_EditControlTypeId : UIA_ButtonControlTypeId);
        check(target->SetFocus(), "focus Form reader control");
        return;
    }
    const auto title = reader_control(uia, window.Get(), L"Title", UIA_EditControlTypeId);
    const auto notes = reader_control(uia, window.Get(), L"Notes", UIA_EditControlTypeId);
    const auto query = reader_control(uia, window.Get(), L"Search term", UIA_EditControlTypeId);
    ComPtr<IUIAutomationElement> focused;
    check(uia->GetFocusedElement(&focused), "read Form focused element");
    require(focused.Get() != nullptr, "the Form reader fixture has no focused control");
    std::printf("{\"focus\":");
    print_json_string(get_text(focused.Get(), UIA_NamePropertyId));
    std::printf(",\"focusRuntimeId\":");
    print_runtime_id(focused.Get());
    std::printf(",\"title\":");
    print_reader_field(title.Get());
    std::printf(",\"notes\":");
    print_reader_field(notes.Get());
    std::printf(",\"query\":");
    print_reader_field(query.Get());
    std::puts("}");
}
