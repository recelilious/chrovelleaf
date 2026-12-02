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
    explicit Example(const wchar_t* executable) {
        STARTUPINFOW startup{sizeof(startup)};
        require(CreateProcessW(executable, nullptr, nullptr, nullptr, FALSE, CREATE_NO_WINDOW,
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

int verify(const wchar_t* executable) {
    Example child(executable);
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
            find(automation.Get(), root.Get(), L"default")) break;
        root.Reset();
        Sleep(100);
    }
    require(root.Get(), "indicator accessibility tree did not initialize");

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
        RangeCase{L"circle-M-50", L"Indexing", 0, 100, 50, L"50%"},
        RangeCase{L"meter-positive", L"Capacity", 0, 100, 35, L"7 of 20 GB"},
        RangeCase{L"meter-narrow", L"Capacity", 0, 100, 35, L"7 of 20 GB"},
    }) {
        auto element = check_node(automation.Get(), root.Get(), row.id, row.name);
        ComPtr<IUIAutomationRangeValuePattern> range;
        require(SUCCEEDED(element->GetCurrentPatternAs(UIA_RangeValuePatternId, IID_PPV_ARGS(&range))) &&
                range.Get(), "missing numeric range");
        double minimum{}, maximum{}, value{};
        BOOL read_only{};
        require(SUCCEEDED(range->get_CurrentMinimum(&minimum)) && minimum == row.minimum &&
                SUCCEEDED(range->get_CurrentMaximum(&maximum)) && maximum == row.maximum &&
                SUCCEEDED(range->get_CurrentValue(&value)) && value == row.value &&
                SUCCEEDED(range->get_CurrentIsReadOnly(&read_only)) && read_only, "read-only range and value");
        auto text = property(element.Get(), UIA_FullDescriptionPropertyId);
        require(text == row.text, "formatted value in FullDescription");
        std::wcout << value << L" in [" << minimum << L", " << maximum << L"], " << text << L"\n";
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
    if (argc != 2) {
        std::cerr << "Pass the absolute path to chrovelleaf-indicators-example.exe.\n";
        return 1;
    }
    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 1;
    int status = 1;
    try {
        status = verify(argv[1]);
    } catch (const std::exception& error) {
        std::cerr << "UI Automation check failed: " << error.what() << '\n';
    }
    CoUninitialize();
    return status;
}
