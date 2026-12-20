// SPDX-License-Identifier: Apache-2.0

#include <windows.h>
#include <UIAutomation.h>
#include <wrl/client.h>

#include <cstdio>
#include <initializer_list>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>

using Microsoft::WRL::ComPtr;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

void check(HRESULT result, const char* message) {
    if (FAILED(result)) {
        std::fprintf(stderr, "%s returned 0x%08lx\n", message, static_cast<unsigned long>(result));
        throw std::runtime_error(message);
    }
}

std::wstring get_text(IUIAutomationElement* element, PROPERTYID property) {
    VARIANT value{};
    check(element->GetCurrentPropertyValue(property, &value), "read UIA text property");
    std::wstring text = value.vt == VT_BSTR && value.bstrVal ? value.bstrVal : L"";
    VariantClear(&value);
    return text;
}

long get_int(IUIAutomationElement* element, PROPERTYID property) {
    VARIANT value{};
    check(element->GetCurrentPropertyValue(property, &value), "read UIA integer property");
    const long number = value.vt == VT_I4 ? value.lVal : -1;
    VariantClear(&value);
    return number;
}

ComPtr<IUIAutomationElementArray> search(
    IUIAutomation* uia, IUIAutomationElement* window, PROPERTYID property, VARIANT value
) {
    ComPtr<IUIAutomationCondition> condition;
    check(uia->CreatePropertyCondition(property, value, &condition), "create UIA query");
    ComPtr<IUIAutomationElementArray> results;
    check(window->FindAll(TreeScope_Descendants, condition.Get(), &results), "query UIA descendants");
    return results;
}

ComPtr<IUIAutomationCondition> text_condition(IUIAutomation* uia, PROPERTYID property, const wchar_t* text) {
    VARIANT value{};
    value.vt = VT_BSTR;
    value.bstrVal = SysAllocString(text);
    require(value.bstrVal != nullptr, "allocate UIA query name");
    ComPtr<IUIAutomationCondition> condition;
    const HRESULT status = uia->CreatePropertyCondition(property, value, &condition);
    VariantClear(&value);
    check(status, "create UIA text query");
    return condition;
}

ComPtr<IUIAutomationElement> named(
    IUIAutomation* uia, IUIAutomationElement* window, PROPERTYID property, const wchar_t* name, int count = 1
) {
    const auto condition = text_condition(uia, property, name);
    ComPtr<IUIAutomationElementArray> results;
    check(window->FindAll(TreeScope_Descendants, condition.Get(), &results), "query UIA descendants");
    int length = 0;
    check(results->get_Length(&length), "count UIA descendants");
    if (length != count) std::fprintf(stderr, "%ls exposed %d times, expected %d\n", name, length, count);
    require(length == count, "unexpected UIA node count");
    ComPtr<IUIAutomationElement> item;
    if (count) check(results->GetElement(0, &item), "read UIA descendant");
    return item;
}

struct FixtureWindow {
    DWORD pid;
    std::wstring_view title;
    HWND handle = nullptr;
};

BOOL CALLBACK select_window(HWND window, LPARAM data) {
    auto& fixture = *reinterpret_cast<FixtureWindow*>(data);
    DWORD owner = 0;
    GetWindowThreadProcessId(window, &owner);
    if (owner != fixture.pid || !IsWindowVisible(window)) return TRUE;
    wchar_t title[128]{};
    GetWindowTextW(window, title, 128);
    if (std::wstring_view(title) != fixture.title) return TRUE;
    fixture.handle = window;
    return FALSE;
}

ComPtr<IUIAutomationElement> wait_for_tree(IUIAutomation* uia, DWORD pid,
    std::wstring_view title = L"Chrovelleaf native semantics", const wchar_t* ready_name = L"Ordinary button") {
    const auto positive = text_condition(uia, UIA_NamePropertyId, ready_name);
    const auto deadline = GetTickCount64() + 15000;
    bool found_window = false;
    do {
        FixtureWindow fixture{pid, title};
        EnumWindows(select_window, reinterpret_cast<LPARAM>(&fixture));
        if (fixture.handle) {
            found_window = true;
            // A proxy acquired too early can still point to the default HWND provider.
            ComPtr<IUIAutomationElement> window;
            ComPtr<IUIAutomationElement> ready;
            if (SUCCEEDED(uia->ElementFromHandle(fixture.handle, &window)) && window.Get()
                && SUCCEEDED(window->FindFirst(TreeScope_Descendants, positive.Get(), &ready)) && ready.Get()) {
                return window;
            }
        }
        Sleep(100);
    } while (GetTickCount64() < deadline);
    throw std::runtime_error(found_window
        ? "Timed out waiting for the named control in the fixture UIA tree"
        : "Timed out waiting for the native fixture window");
}

void verify(IUIAutomation* uia, DWORD pid, bool extended) {
    const auto window = wait_for_tree(uia, pid);
    const auto button = named(uia, window.Get(), UIA_NamePropertyId, L"Ordinary button");
    require(get_int(button.Get(), UIA_ControlTypePropertyId) == UIA_ButtonControlTypeId, "ordinary button role");
    named(uia, window.Get(), UIA_NamePropertyId, L"Hidden heading", 0);
    named(uia, window.Get(), UIA_NamePropertyId, L"Skeleton heading", 0);

    VARIANT separator{};
    separator.vt = VT_I4;
    separator.lVal = UIA_SeparatorControlTypeId;
    const auto rules = search(uia, window.Get(), UIA_ControlTypePropertyId, separator);
    int rule_count = 0;
    check(rules->get_Length(&rule_count), "count native separators");
    require(rule_count == (extended ? 2 : 0), "native separator count");
    std::printf("separators=%d\n", rule_count);
    for (const auto& [id, orientation] : {
             std::pair{L"horizontal-rule", OrientationType_Horizontal},
             std::pair{L"vertical-rule", OrientationType_Vertical},
         }) {
        const auto divider = named(uia, window.Get(), UIA_AutomationIdPropertyId, id);
        const auto type = get_int(divider.Get(), UIA_ControlTypePropertyId);
        const auto actual_orientation = get_int(divider.Get(), UIA_OrientationPropertyId);
        if (extended) {
            require(type == UIA_SeparatorControlTypeId, "divider role");
            require(actual_orientation == orientation, "divider orientation");
            require(get_text(divider.Get(), UIA_NamePropertyId).empty(), "divider has no synthetic name");
            BOOL focusable = TRUE;
            check(divider->get_CurrentIsKeyboardFocusable(&focusable), "read divider focusability");
            require(!focusable, "separator must not take focus");
        } else {
            require(type != UIA_SeparatorControlTypeId && actual_orientation == OrientationType_None,
                    "stock divider carries only the test author ID");
        }
        std::printf("%ls type=%ld orientation=%ld\n", id, type, actual_orientation);
    }

    const auto heading = named(uia, window.Get(), UIA_NamePropertyId, L"Semantics heading");
    const auto heading_role = get_text(heading.Get(), UIA_AriaRolePropertyId);
    const auto heading_level = get_int(heading.Get(), UIA_HeadingLevelPropertyId);
    require(get_int(heading.Get(), UIA_ControlTypePropertyId) == UIA_TextControlTypeId, "UIA text control type");
    require((heading_role == L"heading") == extended, "UIA heading role");
    require((heading_level == HeadingLevel4) == extended, "UIA heading level");
    std::printf("heading aria-role=%ls heading-level=%ld\n", heading_role.c_str(), heading_level);

    const auto meter = named(uia, window.Get(), UIA_NamePropertyId, L"Capacity");
    require(get_text(meter.Get(), UIA_AutomationIdPropertyId) == L"capacity-value", "meter author id");
    require(get_int(meter.Get(), UIA_ControlTypePropertyId) == UIA_ProgressBarControlTypeId, "UIA range control type");
    const auto meter_role = get_text(meter.Get(), UIA_AriaRolePropertyId);
    require(meter_role == (extended ? L"meter" : L"progressbar"), "meter aria role");
    ComPtr<IUIAutomationRangeValuePattern> range;
    check(meter->GetCurrentPatternAs(UIA_RangeValuePatternId, IID_PPV_ARGS(&range)), "get UIA range pattern");
    require(range.Get() != nullptr, "missing UIA range pattern");
    double min = 0, max = 0, value = 0;
    BOOL read_only = FALSE;
    check(range->get_CurrentMinimum(&min), "read range minimum");
    check(range->get_CurrentMaximum(&max), "read range maximum");
    check(range->get_CurrentValue(&value), "read range value");
    check(range->get_CurrentIsReadOnly(&read_only), "read range mutability");
    require(min == 10 && max == 90 && value == 42 && read_only, "meter range");
    std::printf("meter aria-role=%ls value=%.0f min=%.0f max=%.0f read-only=%d\n",
        meter_role.c_str(), value, min, max, read_only);

    const auto checkbox = named(uia, window.Get(), UIA_NamePropertyId, L"Apply to all");
    require(get_text(checkbox.Get(), UIA_AutomationIdPropertyId) == L"apply-all", "checkbox author id");
    require(get_int(checkbox.Get(), UIA_ControlTypePropertyId) == UIA_CheckBoxControlTypeId, "checkbox role");
    ComPtr<IUIAutomationTogglePattern> toggle;
    check(checkbox->GetCurrentPatternAs(UIA_TogglePatternId, IID_PPV_ARGS(&toggle)), "get UIA toggle pattern");
    require(toggle.Get() != nullptr, "missing UIA toggle pattern");
    ToggleState state{};
    check(toggle->get_CurrentToggleState(&state), "read initial toggle state");
    require(state == (extended ? ToggleState_Indeterminate : ToggleState_Off), "initial checkbox state");
    std::printf("checkbox initial=%d\n", state);
    for (const auto expected : {ToggleState_On, ToggleState_Off}) {
        check(toggle->Toggle(), "perform native checkbox action");
        for (int attempt = 0; state != expected && attempt < 50; ++attempt) {
            Sleep(40);
            check(toggle->get_CurrentToggleState(&state), "read updated toggle state");
        }
        require(state == expected, "native checkbox action did not update state");
        std::printf("checkbox after action=%d\n", state);
    }
}

#include "disclosure-uia.h"
#include "form-validation-uia.h"
#include "form-reader-uia.h"
#include "form-reader-events.h"
#include "selection-rows-uia.h"
#include "picker-clock-feedback-uia.h"
#include "../collections/listview-grid-uia.h"

int wmain(int argc, wchar_t** argv) {
    const bool picker_feedback = argc == 5 && std::wstring_view(argv[1]) == L"--picker-clock-feedback";
    const bool listview_selection = argc == 5 && std::wstring_view(argv[1]) == L"--listview-grid-selection";
    const bool form_reader = (argc == 3 || argc == 4) && std::wstring_view(argv[1]) == L"--form-reader";
    const bool observe_form = argc == 4 && std::wstring_view(argv[1]) == L"--form-reader-events";
    if (!picker_feedback && !listview_selection && !form_reader && !observe_form && ((argc != 3 && argc != 4)
        || (std::wstring_view(argv[2]) != L"extended" && std::wstring_view(argv[2]) != L"stock")
        || (argc == 4 && std::wstring_view(argv[3]) != L"--disclosure"
            && std::wstring_view(argv[3]) != L"--form-validation"
            && std::wstring_view(argv[3]) != L"--listview-grid-roles"
            && std::wstring_view(argv[3]) != L"--row-provider"))) {
        std::fprintf(stderr, "Usage: uia.exe <fixture PID> <stock|extended> [--disclosure|--form-validation|--listview-grid-roles|--row-provider]\n"
            "       uia.exe --form-reader <foreground HWND> [Title|Notes|Submit|Reset]\n"
            "       uia.exe --form-reader-events <foreground HWND> <stop file>\n"
            "       uia.exe --listview-grid-selection <fixture PID> <row name> <add|remove>\n"
            "       uia.exe --picker-clock-feedback <fixture PID> <directory> <locale.kind.mode>\n");
        return 2;
    }
    check(CoInitializeEx(nullptr, COINIT_MULTITHREADED), "initialize COM");
    int status = 0;
    try {
        ComPtr<IUIAutomation2> uia;
        check(CoCreateInstance(CLSID_CUIAutomation8, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&uia)),
              "initialize UI Automation");
        check(uia->put_ConnectionTimeout(2000), "set UIA connection timeout");
        check(uia->put_TransactionTimeout(2000), "set UIA transaction timeout");
        if (picker_feedback) {
            probe_picker_clock_feedback(uia.Get(), std::stoul(argv[2]), argv[3], argv[4]);
        } else if (listview_selection) {
            change_listview_grid_selection(uia.Get(), std::stoul(argv[2]), argv[3], argv[4]);
        } else if (observe_form) {
            form_reader_events(uia.Get(), reinterpret_cast<HWND>(std::stoull(argv[2])), argv[3]);
        } else if (form_reader) {
            form_reader_probe(uia.Get(), reinterpret_cast<HWND>(std::stoull(argv[2])), argc == 4 ? argv[3] : nullptr);
        } else {
            const auto verify_fixture = argc == 3 ? verify
                : std::wstring_view(argv[3]) == L"--disclosure" ? verify_disclosure
                : std::wstring_view(argv[3]) == L"--listview-grid-roles" ? verify_listview_grid_roles
                : std::wstring_view(argv[3]) == L"--row-provider" ? verify_selection_rows : verify_form_validation;
            verify_fixture(uia.Get(), std::stoul(argv[1]), std::wstring_view(argv[2]) == L"extended");
        }
    } catch (const std::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        status = 1;
    }
    CoUninitialize();
    return status;
}
