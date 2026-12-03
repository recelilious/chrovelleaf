// SPDX-License-Identifier: Apache-2.0

#include <wrl/implements.h>
#include <atomic>
#include <chrono>
#include <mutex>

long long form_reader_ms() {
    using namespace std::chrono;
    return duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count();
}

void print_event_value(const VARIANT& value) {
    if (value.vt == VT_BOOL) std::fputs(value.boolVal == VARIANT_FALSE ? "false" : "true", stdout);
    else if (value.vt == VT_BSTR && value.bstrVal) print_json_string(value.bstrVal);
    else std::fputs("null", stdout);
}

class FormReaderEvents final : public Microsoft::WRL::RuntimeClass<
    Microsoft::WRL::RuntimeClassFlags<Microsoft::WRL::ClassicCom>,
    IUIAutomationFocusChangedEventHandler, IUIAutomationPropertyChangedEventHandler> {
    DWORD process_;
    std::mutex output_;
    std::atomic<unsigned> sequence_{0};
    std::atomic<unsigned> callbacks_{0};

    HRESULT record(IUIAutomationElement* sender, PROPERTYID property, const VARIANT& changed) {
        const auto received = form_reader_ms();
        ++callbacks_;
        if (!sender) return S_OK;
        int process = 0;
        if (FAILED(sender->get_CachedProcessId(&process)) || !process) {
            if (FAILED(sender->get_CurrentProcessId(&process))) return S_OK;
        }
        if (static_cast<DWORD>(process) != process_) return S_OK;

        const auto sequence = ++sequence_;
        VARIANT cached_valid{}, current_valid{}, cached_description{}, current_description{};
        sender->GetCachedPropertyValueEx(UIA_IsDataValidForFormPropertyId, TRUE, &cached_valid);
        sender->GetCachedPropertyValueEx(UIA_FullDescriptionPropertyId, TRUE, &cached_description);
        sender->GetCurrentPropertyValueEx(UIA_IsDataValidForFormPropertyId, TRUE, &current_valid);
        sender->GetCurrentPropertyValueEx(UIA_FullDescriptionPropertyId, TRUE, &current_description);
        const auto sampled = form_reader_ms();
        {
            std::lock_guard lock(output_);
            try {
                const auto name = get_text(sender, UIA_NamePropertyId);
                std::printf("{\"event\":\"%s\",\"sequence\":%u,\"ms\":%lld,\"sampledMs\":%lld,\"name\":",
                    property ? "property" : "focus", sequence, received, sampled);
                print_json_string(name);
                std::fputs(",\"runtimeId\":", stdout);
                print_runtime_id(sender);
                std::printf(",\"property\":%ld,\"value\":", static_cast<long>(property));
                print_event_value(changed);
                std::fputs(",\"cachedValid\":", stdout);
                print_event_value(cached_valid);
                std::fputs(",\"cachedDescription\":", stdout);
                print_event_value(cached_description);
                std::fputs(",\"currentValid\":", stdout);
                print_event_value(current_valid);
                std::fputs(",\"currentDescription\":", stdout);
                print_event_value(current_description);
                std::puts("}");
                std::fflush(stdout);
            } catch (const std::exception&) {
                std::fputc('\n', stdout); // Finish any row interrupted by an unavailable element.
            }
        }
        for (auto* item : {&cached_valid, &cached_description, &current_valid, &current_description}) VariantClear(item);
        return S_OK;
    }

public:
    explicit FormReaderEvents(DWORD process) : process_(process) {}

    void done() {
        std::lock_guard lock(output_);
        std::printf("{\"event\":\"done\",\"callbacks\":%u,\"matching\":%u}\n", callbacks_.load(), sequence_.load());
    }

    HRESULT STDMETHODCALLTYPE HandleFocusChangedEvent(IUIAutomationElement* sender) override {
        return record(sender, 0, VARIANT{});
    }

    HRESULT STDMETHODCALLTYPE HandlePropertyChangedEvent(IUIAutomationElement* sender, PROPERTYID property, VARIANT changed) override {
        return record(sender, property, changed);
    }
};

void form_reader_events(IUIAutomation* uia, HWND window, const wchar_t* stop) {
    DWORD process = 0;
    require(window && GetForegroundWindow() == window && GetWindowThreadProcessId(window, &process),
        "the Form event target must own the foreground");
    ComPtr<IUIAutomationElement> root;
    ComPtr<IUIAutomationCacheRequest> cache;
    check(uia->ElementFromHandle(window, &root), "get Form event window");
    check(uia->CreateCacheRequest(&cache), "create Form event cache");
    for (const auto property : {UIA_ProcessIdPropertyId, UIA_IsDataValidForFormPropertyId, UIA_FullDescriptionPropertyId}) {
        check(cache->AddProperty(property), "cache Form event property");
    }
    const auto events = Microsoft::WRL::Make<FormReaderEvents>(process);
    require(events.Get() != nullptr, "allocate Form event handler");
    PROPERTYID properties[] = {UIA_IsDataValidForFormPropertyId, UIA_FullDescriptionPropertyId, UIA_HasKeyboardFocusPropertyId};
    check(uia->AddFocusChangedEventHandler(cache.Get(), events.Get()), "subscribe to Form focus");
    check(uia->AddPropertyChangedEventHandlerNativeArray(root.Get(), TreeScope_Subtree, cache.Get(),
        events.Get(), properties, 3), "subscribe to Form properties");
    std::puts("{\"event\":\"ready\"}");
    std::fflush(stdout);
    const auto deadline = GetTickCount64() + 60'000;
    while (GetTickCount64() < deadline && GetFileAttributesW(stop) == INVALID_FILE_ATTRIBUTES) Sleep(25);
    check(uia->RemovePropertyChangedEventHandler(root.Get(), events.Get()), "unsubscribe from Form properties");
    check(uia->RemoveFocusChangedEventHandler(events.Get()), "unsubscribe from Form focus");
    events->done();
}
