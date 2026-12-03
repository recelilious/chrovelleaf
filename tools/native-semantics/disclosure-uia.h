// SPDX-License-Identifier: Apache-2.0

template<class Predicate>
void wait_for_disclosure(Predicate ready, const char* message) {
    const auto deadline = GetTickCount64() + 7000;
    do {
        if (ready()) return;
        Sleep(50);
    } while (GetTickCount64() < deadline);
    require(false, message);
}

ComPtr<IUIAutomationElement> find_disclosure_name(
    IUIAutomation* uia, IUIAutomationElement* root, const wchar_t* name
) {
    const auto condition = text_condition(uia, UIA_NamePropertyId, name);
    ComPtr<IUIAutomationElement> result;
    check(root->FindFirst(TreeScope_Descendants, condition.Get(), &result), "find disclosure descendant");
    return result;
}

ComPtr<IUIAutomationExpandCollapsePattern> disclosure_pattern(IUIAutomationElement* button) {
    ComPtr<IUIAutomationExpandCollapsePattern> pattern;
    check(button->GetCurrentPatternAs(UIA_ExpandCollapsePatternId, IID_PPV_ARGS(&pattern)),
          "get Disclosure ExpandCollapse pattern");
    require(pattern.Get(), "missing Disclosure ExpandCollapse pattern");
    return pattern;
}

bool disclosure_expanded(IUIAutomationExpandCollapsePattern* pattern) {
    ExpandCollapseState state{};
    check(pattern->get_CurrentExpandCollapseState(&state), "read Disclosure state");
    require(state == ExpandCollapseState_Expanded || state == ExpandCollapseState_Collapsed,
            "unexpected Disclosure state");
    return state == ExpandCollapseState_Expanded;
}

void disclosure_relationships(IUIAutomation* uia, IUIAutomationElement* button,
                              IUIAutomationElement* panel, bool extended) {
    ComPtr<IUIAutomationElementArray> controls;
    check(button->get_CurrentControllerFor(&controls), "read Disclosure ControllerFor");
    int count = 0;
    if (controls) check(controls->get_Length(&count), "count controlled panels");
    require(count == (panel && extended ? 1 : 0), "incorrect number of controlled panels");
    if (!panel) return;

    ComPtr<IUIAutomationElement> label;
    check(panel->get_CurrentLabeledBy(&label), "read panel LabeledBy");
    require((label.Get() != nullptr) == extended, "incorrect panel LabeledBy presence");
    if (extended) {
        BOOL matches = FALSE;
        check(uia->CompareElements(label.Get(), button, &matches), "compare panel label and trigger");
        require(matches, "panel label points to another trigger");
        ComPtr<IUIAutomationElement> controlled;
        check(controls->GetElement(0, &controlled), "get controlled panel");
        check(uia->CompareElements(controlled.Get(), panel, &matches), "compare controlled panel and body parent");
        require(matches, "trigger controls another panel");
    }
}

void verify_disclosure(IUIAutomation* uia, DWORD pid, bool extended) {
    const auto window = wait_for_tree(uia, pid);
    ComPtr<IUIAutomationTreeWalker> walker;
    check(uia->get_RawViewWalker(&walker), "get native parent walker");
    auto parent = [&](IUIAutomationElement* child) {
        ComPtr<IUIAutomationElement> result;
        check(walker->GetParentElement(child, &result), "get native parent");
        require(result.Get(), "missing native parent");
        return result;
    };
    auto title = [&](const wchar_t* id, const wchar_t* name, long level) {
        auto button = named(uia, window.Get(), UIA_AutomationIdPropertyId, id);
        require(get_int(button.Get(), UIA_ControlTypePropertyId) == UIA_ButtonControlTypeId,
                "Disclosure trigger must be a button");
        require(get_text(button.Get(), UIA_NamePropertyId) == name, "wrong Disclosure trigger name");
        const auto heading = parent(button.Get());
        require((get_text(heading.Get(), UIA_AriaRolePropertyId) == L"heading") == extended,
                "Disclosure heading role");
        if (extended) {
            require(get_int(heading.Get(), UIA_HeadingLevelPropertyId) == level, "Disclosure heading level");
            require(get_text(heading.Get(), UIA_NamePropertyId) == name, "Disclosure heading name");
            BOOL heading_focusable = TRUE;
            check(heading->get_CurrentIsKeyboardFocusable(&heading_focusable), "read heading focusability");
            require(!heading_focusable, "Disclosure heading is not a separate focus stop");
        }
        return button;
    };
    auto panel_after_expand = [&](IUIAutomationElement* trigger, const wchar_t* content_name,
                                  const wchar_t* panel_name) {
        auto pattern = disclosure_pattern(trigger);
        require(!disclosure_expanded(pattern.Get()), "trigger starts expanded");
        disclosure_relationships(uia, trigger, nullptr, extended);
        require(!find_disclosure_name(uia, window.Get(), content_name), "closed panel content found");
        check(pattern->Expand(), "native Disclosure Expand");
        ComPtr<IUIAutomationElement> content;
        wait_for_disclosure([&] {
            content = find_disclosure_name(uia, window.Get(), content_name);
            return disclosure_expanded(pattern.Get()) && content.Get();
        }, "Expand did not reveal panel content");
        auto panel = parent(content.Get());
        require(get_text(panel.Get(), UIA_NamePropertyId) == panel_name, "wrong panel name");
        disclosure_relationships(uia, trigger, panel.Get(), extended);
        return pattern;
    };
    auto network = title(L"network-title", L"Network", HeadingLevel4);
    auto net_pattern = panel_after_expand(network.Get(), L"Network contents", L"Network panel");
    named(uia, window.Get(), UIA_NamePropertyId, L"Disclosure commits 1");
    auto proxy = title(L"proxy-title", L"Proxy", HeadingLevel3);
    panel_after_expand(proxy.Get(), L"Proxy contents", L"Proxy panel");
    disclosure_relationships(uia, network.Get(), parent(named(uia, window.Get(), UIA_NamePropertyId,
                            L"Network contents").Get()).Get(), extended);
    const HRESULT collapse = net_pattern->Collapse();
    if (extended) {
        check(collapse, "native Disclosure Collapse");
        wait_for_disclosure([&] {
            return !disclosure_expanded(net_pattern.Get())
                && !find_disclosure_name(uia, window.Get(), L"Proxy contents");
        }, "Collapse did not hide the full nested subtree");
        disclosure_relationships(uia, network.Get(), nullptr, extended);
        named(uia, window.Get(), UIA_NamePropertyId, L"Disclosure commits 2");
    } else {
        Sleep(350);
        require(disclosure_expanded(net_pattern.Get()), "stock Collapse unexpectedly changed state");
        named(uia, window.Get(), UIA_NamePropertyId, L"Disclosure commits 1");
        named(uia, window.Get(), UIA_NamePropertyId, L"Proxy contents");
    }
    std::printf("Disclosure titles, panel relationships and both directions checked (Collapse HRESULT 0x%08lx).\n",
                static_cast<unsigned long>(collapse));

    auto alpha = title(L"alpha-title", L"Advanced", HeadingLevel2);
    auto beta = title(L"beta-title", L"Advanced", HeadingLevel5);
    auto locked = title(L"locked-title", L"Unavailable", HeadingLevel3);
    BOOL enabled = TRUE;
    check(locked->get_CurrentIsEnabled(&enabled), "read disabled trigger");
    require(!enabled, "locked accordion title must be disabled");
    auto locked_pattern = disclosure_pattern(locked.Get());
    require(FAILED(locked_pattern->Expand()), "disabled Expand was accepted");
    auto alpha_pattern = panel_after_expand(alpha.Get(), L"alpha contents", L"Alpha panel");
    auto beta_pattern = panel_after_expand(beta.Get(), L"beta contents", L"Beta panel");
    require(!disclosure_expanded(alpha_pattern.Get()), "single accordion mode must close the previous key");
    named(uia, window.Get(), UIA_NamePropertyId, L"alpha contents", 0);
    named(uia, window.Get(), UIA_NamePropertyId, L"Locked panel", 0);
    disclosure_relationships(uia, alpha.Get(), nullptr, extended);
    named(uia, window.Get(), UIA_NamePropertyId, L"Accordion commits 2");
    if (extended) {
        check(beta_pattern->Collapse(), "native keyed accordion Collapse");
        wait_for_disclosure([&] { return !disclosure_expanded(beta_pattern.Get())
            && !find_disclosure_name(uia, window.Get(), L"beta contents"); }, "keyed accordion collapse");
        disclosure_relationships(uia, beta.Get(), nullptr, extended);
        named(uia, window.Get(), UIA_NamePropertyId, L"Accordion commits 3");
    }
    std::puts("Accordion duplicate titles, keyed panel isolation, disabled action and exact commit count checked.");
}
