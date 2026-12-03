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

void invoke_disclosure_button(IUIAutomationElement* button) {
    ComPtr<IUIAutomationInvokePattern> invoke;
    check(button->GetCurrentPatternAs(UIA_InvokePatternId, IID_PPV_ARGS(&invoke)), "get fixture Invoke pattern");
    require(invoke.Get(), "missing fixture Invoke pattern");
    check(invoke->Invoke(), "invoke fixture model action");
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
                                  const wchar_t* panel_name, bool paired = true) {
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
        disclosure_relationships(uia, trigger, panel.Get(), extended && paired);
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
    panel_after_expand(beta.Get(), L"beta contents", L"Beta panel");
    require(!disclosure_expanded(alpha_pattern.Get()), "single accordion mode must close the previous key");
    named(uia, window.Get(), UIA_NamePropertyId, L"alpha contents", 0);
    named(uia, window.Get(), UIA_NamePropertyId, L"Locked panel", 0);
    disclosure_relationships(uia, alpha.Get(), nullptr, extended);
    named(uia, window.Get(), UIA_NamePropertyId, L"Accordion commits 2");

    invoke_disclosure_button(named(uia, window.Get(), UIA_NamePropertyId, L"Reverse accordion rows").Get());
    VARIANT button_type{};
    button_type.vt = VT_I4;
    button_type.lVal = UIA_ButtonControlTypeId;
    ComPtr<IUIAutomationCondition> button_condition, advanced_button;
    const auto advanced_name = text_condition(uia, UIA_NamePropertyId, L"Advanced");
    check(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, button_type, &button_condition),
          "query native button role");
    check(uia->CreateAndCondition(advanced_name.Get(), button_condition.Get(), &advanced_button),
          "query the duplicate accordion title buttons");
    wait_for_disclosure([&] {
        ComPtr<IUIAutomationElement> first;
        check(window->FindFirst(TreeScope_Descendants, advanced_button.Get(), &first), "find reordered first title");
        return first.Get() && get_text(first.Get(), UIA_AutomationIdPropertyId) == L"beta-title";
    }, "accordion rows did not reorder");
    beta = title(L"beta-title", L"Advanced", HeadingLevel5);
    alpha = title(L"alpha-title", L"Advanced", HeadingLevel2);
    auto beta_pattern = disclosure_pattern(beta.Get());
    require(disclosure_expanded(beta_pattern.Get()), "reordering lost the expanded key");
    auto beta_panel = parent(named(uia, window.Get(), UIA_NamePropertyId, L"beta contents").Get());
    require(get_text(beta_panel.Get(), UIA_NamePropertyId) == L"Beta panel", "wrong panel after reordering");
    disclosure_relationships(uia, beta.Get(), beta_panel.Get(), extended);
    disclosure_relationships(uia, alpha.Get(), nullptr, extended);
    invoke_disclosure_button(named(uia, window.Get(), UIA_NamePropertyId, L"Remove Beta panel").Get());
    wait_for_disclosure([&] { return !find_disclosure_name(uia, window.Get(), L"beta contents"); },
                        "removed panel still published in the native tree");
    require(disclosure_expanded(beta_pattern.Get()), "removing the panel committed a title action");
    disclosure_relationships(uia, beta.Get(), nullptr, extended);
    named(uia, window.Get(), UIA_NamePropertyId, L"Accordion commits 2");
    if (extended) {
        check(beta_pattern->Collapse(), "native keyed accordion Collapse");
        wait_for_disclosure([&] { return !disclosure_expanded(beta_pattern.Get())
            && !find_disclosure_name(uia, window.Get(), L"beta contents"); }, "keyed accordion collapse");
        disclosure_relationships(uia, beta.Get(), nullptr, extended);
        named(uia, window.Get(), UIA_NamePropertyId, L"Accordion commits 3");
    }
    auto primary = title(L"ambiguous-primary", L"Ambiguous primary", HeadingLevel3);
    auto secondary = title(L"ambiguous-secondary", L"Ambiguous secondary", HeadingLevel3);
    panel_after_expand(primary.Get(), L"Ambiguous contents", L"Ambiguous panel", false);
    disclosure_relationships(uia, secondary.Get(), nullptr, extended);
    std::puts("Duplicate titles, keyed reorder, panel removal, ambiguous pair, disabled action and commits checked.");
}
