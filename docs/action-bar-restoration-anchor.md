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
archive. Use the Actions fixture from `94f41c34` for the baseline and
`6523d36b` for the anchor. The archived crate and overlay are identical
across both builds. See [consumer verification](distribution.md) for
staging the extracted package and preparing the extended workspace.

Run the native UIA driver through `tools/with-desktop.ps1`. It checks the
fixture process and its foreground HWND before submitting each key chord.
The WSLg driver runs under `tools/with-linux.ps1 -Desktop` on each protocol.
It checks the fixture's AT-SPI frame and actual projected WSLg socket,
targets the newly projected RAIL window, and records Orca locus separately.
After the projected title and foreground state settle, it activates the
uniquely matched window before establishing Copy focus. It checks that
Copy stays focused for a second before starting the dismissal sequence.
The title can have WSLg's exact distribution suffix. Pass
`--rail-distro <name>` when the launcher does not set `WSL_DISTRO_NAME`.
Both drivers sample the first active exit near 150 ms, wait until Copy
returns to its open position, and sample the next exit before either
test key. The drivers use Slint's 36× slowdown by default to allow for
provider queries. WSLg keyboard retries can use `--slowdown 5` to shorten
the continuous foreground interval. The comparator checks both sampled
exits against the recorded factor and checks that the first exit reversed
before restoring focus.

Regenerate the Chromium focus matrix with the locked reference packages.
Set `ACTIONBAR_REFERENCE_DIR` if those packages were installed in a
separate checkout.

```sh
node reference/action-bar-lifecycle.mjs "$output" --restoration-keys
```

Use the resulting `focus.json` for the native comparison.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
  '-NoProfile', '-File', './tools/action-bar-reader/check-restoration-keys.ps1',
  '-Client', $archivedActions, '-Output', $freshDirectory
)
```

```sh
python3 -B tools/action-bar-reader/capture-restoration-keys.py wayland "$archived_actions" "$output" early Shift+Tab
node tools/action-bar-reader/compare-restoration-keys.mjs --candidate --manifest "$candidate_archive_manifest" "$chromium_focus_json" "$@"
```

Repeat for `wayland` and `x11`, each origin lifetime (`live`, `early`,
`late`), and each key (`Tab`, `Shift+Tab`, `ArrowDown`). Pass all 27
fresh native case directories in place of `"$@"`. The manifest records
`archiveRevision`, `archiveSha256`, `bundleSha256` and the SHA-256 of
each prepared executable under `executables.windows`,
`executables.wayland` and `executables.x11`. Compute the digests from
the archive and binaries before replay. The comparator checks each
runtime receipt against the corresponding binary digest. Omit
`--candidate` when reporting the previous host behavior.

The comparator requires the expected destination at a native window wrap.
The second forward Tab lands on Before and the second backward Tab lands
on After in the cases where Chromium's focus moves to the document. A
missing native target fails the comparison. Each ArrowDown case also
enters Items with focus and sends a further ArrowDown through the same
window. A change in both the Slint row index and the focused provider row
confirms that the sender can deliver ArrowDown in that session. Report the
first two inputs separately from the positive control.

Keep the full provider, keyboard and reader receipts private. The reader
trace reports the observed Orca locus and uses a muted synthesizer.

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
After. The three same-window ArrowDown controls advanced Item 1 to Item 2.
Removing the second UIA focus sample from the captured early-Tab case
changed its result from a native wrap at Before to a failed comparison.
A separate replay with a stale executable digest failed the manifest
check. Two foreground losses and an initial provider-focus failure were
rejected before the corresponding cases were replayed.

## WSLg AT-SPI and Orca

Wayland and XWayland each reproduced the removed-origin fallback to
Item 1 in all six removed-origin cases in the previous consumer. The
candidate restored the window frame in AT-SPI and Orca at both removal
points. The first backward Tab reached Item 1 and the next reached
Before. Forward Tab reached After and wrapped to Before. Two ArrowDown
presses left the window frame focused in AT-SPI and Orca. A subsequent
traversal into Items and an ArrowDown advanced Item 1 to Item 2 through
the same projected input sender. With a surviving origin, both providers
and Orca returned to Select one.

Orca's fresh observations are tied to the fixture process and frame
and stored separately from the provider focus. Removing the first-key
Orca phase from a captured Wayland trace fails the comparison.
The synthesizer ran muted during the WSLg replay.

Five missing XWayland cases were successfully replayed at 5× after
foreground losses invalidated prior attempts. Their ten clip samples
were taken at 750–808 ms of wall time (150–161.6 ms normalized). The
initial Copy focus checks spanned 1,039–1,102 ms. Earlier valid captures
were reused.

The three native transports completed 27 baseline and 27 candidate
cases. The candidate had nine expected native window wraps and zero
target differences. These checks cover Win32 and both WSLg transports.
macOS, native Linux outside WSLg, NVDA for this sequence, and audible
speech playback remain untested.
