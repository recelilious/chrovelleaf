// SPDX-License-Identifier: Apache-2.0

#include <filesystem>
#include <fstream>
#include <vector>

std::string picker_feedback_utf8(const std::wstring& text) {
    if (text.empty()) return {};
    const auto size = WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr);
    require(size > 0, "measure UTF-8 UIA value");
    std::string value(size, '\0');
    require(WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), value.data(), size, nullptr, nullptr) == size,
        "encode UTF-8 UIA value");
    return value;
}

void activate_picker_window(HWND window) {
    if (GetForegroundWindow() == window) return;
    SetForegroundWindow(window);
    if (GetForegroundWindow() == window) return;
    require(SetWindowPos(window, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE),
        "expose picker surface for activation");
    POINT saved{};
    POINT blank{12, 12};
    const bool located = GetCursorPos(&saved) && ClientToScreen(window, &blank) && WindowFromPoint(blank) == window;
    bool clicked = false;
    if (located && SetCursorPos(blank.x, blank.y)) {
        if (WindowFromPoint(blank) == window) {
            INPUT click[2]{};
            click[0].type = click[1].type = INPUT_MOUSE;
            click[0].mi.dwFlags = MOUSEEVENTF_LEFTDOWN;
            click[1].mi.dwFlags = MOUSEEVENTF_LEFTUP;
            clicked = SendInput(2, click, sizeof(INPUT)) == 2;
            const auto until = GetTickCount64() + 500;
            while (clicked && GetForegroundWindow() != window && GetTickCount64() < until) Sleep(10);
        }
        SetCursorPos(saved.x, saved.y);
    }
    SetWindowPos(window, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
    require(clicked, "activate picker by clicking its verified blank client area");
    wait_for_form([&] { return GetForegroundWindow() == window; }, "picker did not become foreground");
}

void probe_picker_clock_feedback(IUIAutomation* uia, DWORD pid, const std::filesystem::path& directory, std::wstring_view profile) {
    const bool range = profile.find(L".range.") != std::wstring_view::npos;
    const bool french = profile.starts_with(L"fr-FR.");
    const auto labels = range
        ? (french ? std::vector{L"Heure de d\u00e9but", L"Heure de fin"} : std::vector{L"Start time", L"End time"})
        : (french ? std::vector{L"Heure"} : std::vector{L"Time"});
    const auto window = wait_for_tree(uia, pid, L"Picker clock viewport", L"Probe ready");
    FixtureWindow surface{pid, L"Picker clock viewport"};
    EnumWindows(select_window, reinterpret_cast<LPARAM>(&surface));
    require(surface.handle != nullptr, "locate picker window for focus probe");
    activate_picker_window(surface.handle);
    std::ofstream focus_report(directory / "focus.tsv", std::ios::binary);
    const auto find = [&](const std::wstring& name) {
        auto condition = text_condition(uia, UIA_NamePropertyId, name.c_str());
        ComPtr<IUIAutomationElement> item;
        check(window->FindFirst(TreeScope_Descendants, condition.Get(), &item), "query picker clock");
        return item;
    };
    std::ofstream report(directory / "uia.tsv", std::ios::binary);
    require(report.good(), "open UIA output");
    for (const auto step : {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}) {
        { std::ofstream request(directory / "request"); request << step; }
        const auto label = L"Probe phase " + std::to_wstring(step);
        wait_for_form([&] { return find(label).Get() != nullptr; }, "picker provider phase did not update");
        ComPtr<IUIAutomationElement> current;
        check(uia->GetFocusedElement(&current), "read provider focus");
        int current_pid = 0;
        if (current) check(current->get_CurrentProcessId(&current_pid), "read focus owner process");
        focus_report << step << '\t' << (GetForegroundWindow() == surface.handle) << '\t'
            << (current_pid == static_cast<int>(pid) ? picker_feedback_utf8(get_text(current.Get(), UIA_NamePropertyId)) : "") << '\n';
        for (const auto clock : labels) {
            for (const auto part : {L"Hour", L"Minute", L"Second"}) {
                const auto name = std::wstring(clock) + L", " + part;
                const auto segment = find(name);
                if (step == 11) {
                    require(!segment, "a popup segment remained after Escape");
                    continue;
                }
                require(segment.Get() != nullptr, "popup segment missing from UIA");
                auto description = get_text(segment.Get(), UIA_FullDescriptionPropertyId);
                if (description.empty()) description = get_text(segment.Get(), UIA_HelpTextPropertyId);
                const auto target = form_relationship(segment.Get());
                VARIANT validity{};
                BOOL focused = FALSE;
                check(segment->get_CurrentHasKeyboardFocus(&focused), "read spinner focus");
                check(segment->GetCurrentPropertyValueEx(UIA_IsDataValidForFormPropertyId, TRUE, &validity), "read spinner validity");
                const auto valid = validity.vt != VT_BOOL ? "unsupported" : validity.boolVal == VARIANT_FALSE ? "invalid" : "valid";
                VariantClear(&validity);
                BOOL offscreen = TRUE;
                if (!description.empty()) {
                    const auto message = find(description);
                    if (message) check(message->get_CurrentIsOffscreen(&offscreen), "read error visibility");
                }
                report << step << '\t' << picker_feedback_utf8(name) << '\t' << get_int(segment.Get(), UIA_ControlTypePropertyId)
                    << '\t' << static_cast<bool>(focused) << '\t' << valid << '\t' << picker_feedback_utf8(description)
                    << '\t' << picker_feedback_utf8(target) << '\t' << (!description.empty() && find(description))
                    << '\t' << !offscreen << '\n';
            }
        }
    }
    require(report.good() && focus_report.good(), "write UIA output");
}
