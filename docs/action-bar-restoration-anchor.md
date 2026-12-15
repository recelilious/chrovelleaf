# Keyboard traversal after the collection ActionBar exits

The pinned Spectrum 2 1.8.2 ActionBar was exercised in Chromium
141.0.7390.37 with Before, Select one, a ListView, the collection ActionBar
and After in sequential order. Start with Copy focused, sample the first
exit at 150 ms, reverse, and dismiss again. Use a fresh session for each
key and each origin lifetime. Remove Select one before the first exit,
while clipped in the second exit, or leave it in place.
[Pinned ActionBar source](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionBar.tsx) · [Observed Chromium matrix](https://github.com/recelilious/chrovelleaf/issues/220#issuecomment-7731888567)

| Origin | Focus after the final exit | First and second Tab | First and second Shift+Tab | Two ArrowDown presses |
| --- | --- | --- | --- | --- |
| Retained | Select one | Item 1, After | Before, document boundary | Select one twice |
| Removed early | Document body | After, document boundary | Item 1, Before | Document body twice |
| Removed during the last clip | Document body | After, document boundary | Item 1, Before | Document body twice |

The removed-origin case has no focused collection item. Its sequential
starting point is between Items and After. Focus inside Items can produce
the same first forward Tab while sending backward Tab and arrows down a
different route. Check the provider's focus and the reader's locus
separately from the destinations of both actual key presses. A browser
document boundary and native window wrap are reported separately.

ActionBar calls the host's `restore-focus()` at final exit when focus
remains inside the bar. A reversal cancels that request. A surviving
origin can receive focus directly. The removed-origin path belongs to the
embedding host because it knows the traversal position of its collection
and surrounding controls. Preserve dismissal timing, Copy identity and
actionability, and existing host overrides while comparing alternatives.
[Provider and reader baseline](action-bar-grid-orca.md) · [ActionBar public contract](actions.md#collection-hosted-actionbar)
