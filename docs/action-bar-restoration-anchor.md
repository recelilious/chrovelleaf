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

## Host implementation

The example places an empty, zero-size `FocusScope` between the collection
viewport and After in traversal order. The host calls its `focus()` when
the origin is gone. Both click and Tab entry to the scope are disabled,
and it provides no accessibility role or keyboard handlers. Slint's
ordinary traversal starts from this position and wraps at the native
window boundary. The original trigger remains the target when present.

`--collection-reader` preserves the existing archived reader fixture's
explicit collection-focus fallback. `--collection-restoration-keys`
adds Before and runs the example's new fallback for the key comparison.
The baseline uses the same key fixture with the previous collection-focus
fallback. This makes the first reverse Tab and the ArrowDown sequence
observable without changing the existing retained-action reader replay.

## Archive and replay

Both variants use the audited prepared package from `d75442c7`. The crate
SHA-256 is `e748eeeae12a77d1e8987a69c98f5670cd0556c0408f1ea67bcce5e3300697b3`.
The extended bundle SHA-256 is
`9c78d283673ed5fbe0c328e08ce73ee18397bedfc9bf00139596ecdeef11b154`.
Each executable is built as an external Actions consumer of the extracted
archive. The two builds change the host example and test fixture code.

Run the native UIA driver through `tools/with-desktop.ps1`. It checks the
fixture process and its foreground HWND before submitting each key chord.
The WSLg driver runs under `tools/with-linux.ps1 -Desktop` on each protocol.
It checks the fixture's AT-SPI frame and actual projected WSLg socket,
targets the newly projected RAIL window, and records Orca locus separately.
Both drivers sample the first active exit near 150 ms, wait until Copy
returns to its open position, and sample the next exit before either
test key. Slint's 36× animation slowdown gives room for provider queries.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
  '-NoProfile', '-File', './tools/action-bar-reader/check-restoration-keys.ps1',
  '-Client', $archivedActions, '-Output', $freshDirectory
)
```

```sh
python3 -B tools/action-bar-reader/capture-restoration-keys.py wayland "$archived_actions" "$output" early Shift+Tab
node tools/action-bar-reader/compare-restoration-keys.mjs --candidate "$chromium_focus_json" "$@"
```

Pass the complete native case directory list in place of `"$@"`. The
comparator separately reports native window wrapping at the browser's
document boundary. Omit `--candidate` when reporting the previous host
behavior. Keep the full provider, keyboard and reader receipts private.

## Windows UI Automation

With either removal point, Win32 UIA focused Item 1 at dismissal.
Shift+Tab landed on Before and then wrapped to After. ArrowDown moved to
Item 2 and Item 3. Forward Tab moved to After and then wrapped to Before.
The three live-origin key sequences kept Select one at dismissal and
matched Chromium until the native window wrap.

All nine candidate runs matched the corresponding Chromium key sequence
up to the three native window wraps. With either removal point the
fixture retained the neutral scope and UIA reported focus on the window.
Shift+Tab visited Item 1 and Before, ArrowDown twice left focus at the
window, and Tab visited After and wrapped to Before. With the origin
retained, the first Shift+Tab visited Before and the second wrapped to
After. Two foreground losses and an initial provider-focus failure were
rejected before the corresponding cases were replayed.
