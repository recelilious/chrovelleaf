#include <windows.h>
#include <uiautomation.h>
#include <wrl/client.h>

#include <iostream>
#include <stdexcept>
#include <string>
#include <string_view>

using Microsoft::WRL::ComPtr;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

struct Example {
    explicit Example(const wchar_t* executable, std::wstring_view arguments) {
        STARTUPINFOW startup{sizeof(startup)};
        std::wstring command = L"indicators ";
        command.append(arguments);
        require(CreateProcessW(executable, command.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW,
                               nullptr, nullptr, &startup, &process), "open the indicator example");
    }

    ~Example() {
        if (window) PostMessageW(window, WM_CLOSE, 0, 0);
        if (WaitForSingleObject(process.hProcess, 1000) == WAIT_TIMEOUT) {
            TerminateProcess(process.hProcess, 1);
        }
        CloseHandle(process.hProcess);
        CloseHandle(process.hThread);
    }

    PROCESS_INFORMATION process{};
    HWND window{};
};

ComPtr<IUIAutomationElement> find(IUIAutomation* automation, IUIAutomationElement* root,
                                  const wchar_t* id) {
    VARIANT value{};
    value.vt = VT_BSTR;
    value.bstrVal = SysAllocString(id);
    ComPtr<IUIAutomationCondition> condition;
    HRESULT status = automation->CreatePropertyCondition(UIA_AutomationIdPropertyId, value, &condition);
    VariantClear(&value);
    require(SUCCEEDED(status), "create automation id condition");
    ComPtr<IUIAutomationElement> element;
    root->FindFirst(TreeScope_Descendants, condition.Get(), &element);
    return element;
}

std::wstring property(IUIAutomationElement* element, PROPERTYID id) {
    VARIANT value{};
    require(SUCCEEDED(element->GetCurrentPropertyValue(id, &value)), "read UIA property");
    std::wstring result = value.vt == VT_BSTR && value.bstrVal ? value.bstrVal : L"";
    VariantClear(&value);
    return result;
}

ComPtr<IUIAutomationElement> check_node(IUIAutomation* automation, IUIAutomationElement* root,
                                       const wchar_t* id, std::wstring_view name) {
    std::wcout << id << L": ";
    auto element = find(automation, root, id);
    require(element.Get(), "missing accessible indicator");
    require(property(element.Get(), UIA_NamePropertyId) == name, "accessible name");
    CONTROLTYPEID type{};
    BOOL focusable = TRUE;
    require(SUCCEEDED(element->get_CurrentControlType(&type)) && type == UIA_ProgressBarControlTypeId,
            "progress-indicator control type");
    require(SUCCEEDED(element->get_CurrentIsKeyboardFocusable(&focusable)) && !focusable,
            "indicator is outside the focus chain");
    ComPtr<IUnknown> invoke;
    element->GetCurrentPattern(UIA_InvokePatternId, &invoke);
    require(!invoke.Get(), "indicator exposes no activation");
    return element;
}

void check_range(IUIAutomation* automation, IUIAutomationElement* root, const wchar_t* id,
                 std::wstring_view name, double min, double max, double current, std::wstring_view text) {
    auto element = check_node(automation, root, id, name);
    ComPtr<IUIAutomationRangeValuePattern> range;
    require(SUCCEEDED(element->GetCurrentPatternAs(UIA_RangeValuePatternId, IID_PPV_ARGS(&range))) &&
            range.Get(), "missing numeric range");
    double minimum{}, maximum{}, value{};
    BOOL read_only{};
    require(SUCCEEDED(range->get_CurrentMinimum(&minimum)) && minimum == min &&
            SUCCEEDED(range->get_CurrentMaximum(&maximum)) && maximum == max &&
            SUCCEEDED(range->get_CurrentValue(&value)) && value == current &&
            SUCCEEDED(range->get_CurrentIsReadOnly(&read_only)) && read_only, "read-only range and value");
    require(property(element.Get(), UIA_FullDescriptionPropertyId) == text, "formatted value in FullDescription");
    std::wcout << value << L" in [" << minimum << L", " << maximum << L"], " << text << L"\n";
}

void verify_value_overflow(IUIAutomation* automation, IUIAutomationElement* root) {
    for (const auto* control : {L"progress", L"meter"}) {
        for (const auto* layout : {L"top", L"side"}) {
            for (const auto* direction : {L"ltr", L"rtl"}) {
                const auto prefix = std::wstring(control) + L"-" + layout + L"-" + direction;
                for (const auto* width : {L"132", L"208"}) {
                    check_range(automation, root, (prefix + L"-long-" + width).c_str(), L"Job",
                                0, 100, 35, L"123456789012345GB");
                    check_range(automation, root, (prefix + L"-units-" + width).c_str(), L"Job",
                                0, 100, 35, L"7 of 20 GB");
                }
            }
        }
    }
}

void verify_lifecycle(IUIAutomation* automation, IUIAutomationElement* root) {
    auto next = find(automation, root, L"advance-progress");
    require(next.Get(), "missing lifecycle action");
    ComPtr<IUIAutomationInvokePattern> invoke;
    require(SUCCEEDED(next->GetCurrentPatternAs(UIA_InvokePatternId, IID_PPV_ARGS(&invoke))) &&
            invoke.Get(), "missing lifecycle Invoke pattern");
    const wchar_t* ids[] = {L"bar-moving", L"bar-moving-rtl", L"circle-moving"};
    const wchar_t* names[] = {L"Loading LTR", L"Loading RTL", L"Loading circle"};
    for (int stage = 0; stage <= 7; ++stage) {
        const auto expected = L"Progress stage " + std::to_wstring(stage);
        bool reached = false;
        for (int attempt = 0; attempt < 40; ++attempt) {
            auto status = find(automation, root, L"progress-stage");
            reached = status.Get() && property(status.Get(), UIA_NamePropertyId) == expected;
            if (reached) break;
            Sleep(50);
        }
        require(reached, "progress lifecycle stage did not update");
        for (int index = 0; index < 3; ++index) {
            if (stage == 4) {
                require(!find(automation, root, ids[index]).Get(), "hidden node remains exposed");
                continue;
            }
            auto node = check_node(automation, root, ids[index], names[index]);
            auto text = property(node.Get(), UIA_FullDescriptionPropertyId);
            ComPtr<IUIAutomationRangeValuePattern> range;
            node->GetCurrentPatternAs(UIA_RangeValuePatternId, IID_PPV_ARGS(&range));
            if (stage == 6) {
                require(range.Get(), "determinate stage lacks numeric range");
                double min{}, max{}, value{};
                require(SUCCEEDED(range->get_CurrentMinimum(&min)) && min == 0 &&
                        SUCCEEDED(range->get_CurrentMaximum(&max)) && max == 100 &&
                        SUCCEEDED(range->get_CurrentValue(&value)) && value == 42 && text == L"42%",
                        "determinate stage range or description");
            } else {
                require(!range.Get() && text.empty(), "indeterminate stage exposes a value");
            }
        }
        std::wcout << L"passed " << expected << L"\n";
        if (stage < 7) require(SUCCEEDED(invoke->Invoke()), "invoke lifecycle action");
    }
}

int verify(const wchar_t* executable, std::wstring_view mode) {
    const bool lifecycle = mode == L"--lifecycle";
    const bool overflow = mode == L"--value-overflow";
    Example child(executable, lifecycle ? L"--lifecycle-semantics"
        : overflow ? L"--value-overflow-semantics --coarse"
        : mode == L"--forced-palette" ? L"--forced-palette-semantics" : L"");
    ComPtr<IUIAutomation> automation;
    require(SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
                                      IID_PPV_ARGS(&automation))), "create UI Automation client");
    ComPtr<IUIAutomationElement> root;
    for (int attempt = 0; attempt < 80; ++attempt) {
        EnumWindows([](HWND hwnd, LPARAM data) -> BOOL {
            auto& example = *reinterpret_cast<Example*>(data);
            DWORD pid{};
            GetWindowThreadProcessId(hwnd, &pid);
            if (pid != example.process.dwProcessId || !IsWindowVisible(hwnd)) return TRUE;
            example.window = hwnd;
            return FALSE;
        }, reinterpret_cast<LPARAM>(&child));
        if (child.window && SUCCEEDED(automation->ElementFromHandle(child.window, &root)) &&
            find(automation.Get(), root.Get(), lifecycle ? L"progress-stage"
                : overflow ? L"progress-top-ltr-long-132" : L"default")) break;
        root.Reset();
        Sleep(100);
    }
    require(root.Get(), "indicator accessibility tree did not initialize");
    if (lifecycle) {
        verify_lifecycle(automation.Get(), root.Get());
        return 0;
    }
    if (overflow) {
        verify_value_overflow(automation.Get(), root.Get());
        return 0;
    }

    struct RangeCase {
        const wchar_t* id;
        const wchar_t* name;
        double minimum, maximum, value;
        std::wstring_view text;
    };
    for (const auto& row : {
        RangeCase{L"default", L"Default progress", 0, 100, 0, L"0%"},
        RangeCase{L"bar-top", L"Transfer", 10, 30, 15, L"25%"},
        RangeCase{L"bar-below", L"Transfer", 0, 100, 0, L"0%"},
        RangeCase{L"bar-above", L"Transfer", 0, 100, 100, L"100%"},
        RangeCase{L"bar-equal", L"Transfer", 8, 8, 8, L"0%"},
        RangeCase{L"bar-reversed", L"Transfer", 8, 4, 4, L"100%"},
        RangeCase{L"bar-single-rtl", L"Ready", 0, 100, 35, L"35%"},
        RangeCase{L"bar-narrow-top", L"Downloading archive files", 0, 100, 35, L"35%"},
        RangeCase{L"bar-wrap2-rtl", L"Downloading archive files", 0, 100, 35, L"35%"},
        RangeCase{L"bar-wrap3-top", L"Archive backup Archive backup Archive backup", 0, 100, 35, L"35%"},
        RangeCase{L"bar-wrap3-rtl", L"Archive backup Archive backup Archive backup", 0, 100, 35, L"35%"},
        RangeCase{L"bar-long-token", L"SynchronizingArchiveFiles", 0, 100, 35, L"35%"},
        RangeCase{L"circle-M-50", L"Indexing", 0, 100, 50, L"50%"},
        RangeCase{L"meter-positive", L"Capacity", 0, 100, 35, L"7 of 20 GB"},
        RangeCase{L"meter-narrow", L"Capacity", 0, 100, 35, L"7 of 20 GB"},
    }) {
        check_range(automation.Get(), root.Get(), row.id, row.name, row.minimum, row.maximum, row.value, row.text);
    }
    for (const auto* id : {L"bar-moving", L"bar-moving-side", L"bar-moving-rtl", L"circle-moving"}) {
        auto element = check_node(automation.Get(), root.Get(), id,
                                  std::wstring_view(id) == L"circle-moving" ? L"Indexing" : L"Transfer");
        ComPtr<IUnknown> range;
        element->GetCurrentPattern(UIA_RangeValuePatternId, &range);
        require(!range.Get() && property(element.Get(), UIA_FullDescriptionPropertyId).empty(),
                "indeterminate node omits numeric and formatted values");
        std::wcout << L"no current value\n";
    }
    return 0;
}

int wmain(int argc, wchar_t** argv) {
    const std::wstring_view mode = argc == 3 ? argv[2] : L"";
    if (argc != 2 && mode != L"--lifecycle" && mode != L"--forced-palette" && mode != L"--value-overflow") {
        std::cerr << "Pass the absolute path to the indicator example and optionally --lifecycle, --forced-palette or --value-overflow.\n";
        return 1;
    }
    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 1;
    int status = 1;
    try {
        status = verify(argv[1], mode);
    } catch (const std::exception& error) {
        std::cerr << "UI Automation check failed: " << error.what() << '\n';
    }
    CoUninitialize();
    return status;
}
