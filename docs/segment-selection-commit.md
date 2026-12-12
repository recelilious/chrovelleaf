# SegmentedControl selection commits

## Contract

`selection-changed(key)` reports one committed activation of an enabled segment, even when that key is already selected. Space, Enter and a primary pointer release inside the segment follow this rule. The press arms the action. The release emits the callback. Repeating the same down event while the press is armed emits no additional commit. Disabled targets and a release outside emit no selection callback.

The first nonempty model with an empty selected key registers its first key and reports it once. An explicit initial key suppresses the registration notification. A programmatic selected-key write, Tab and arrow focus movement emit no selection notification. The selected marker remains tied to the current selected key. The group keeps an already selected key without rewriting it for a repeated commit.

On a different key, the native control assigns the proposal to `selected-key` before calling the host. A native host can reject it by restoring its authoritative key in the callback. Each enabled commit still delivers the proposed key once, and the group retains the focus of the activated item. A host that presents a read-only selection can restore its authoritative value without forwarding the proposal. The browser reference with a controlled key and an omitted handler retains the authoritative value without exposing a callback. Programmatic host updates in both fixtures are silent.

ActionButtonGroup emits its existing activation event. ToggleButtonGroup emits its existing selection changes and activations. In particular, when disallow-empty-selection keeps the last selected toggle, the action still activates without sending a selection change. The SegmentedControl rule does not alter its standalone SegmentedControlItem.

## Pinned source

Spectrum 2 SegmentedControl uses React Aria Components' ToggleButtonGroup with single selection and disallow-empty-selection. DefaultSelectionTracker registers the first key only when there is no initial key. The component forwards the first member of each selection proposal. React Aria's toggle press calls React Stately's toggleKey. The single-selection path allocates a fresh one-key Set for a retained selection, and useControlledState compares the Set by identity before calling onChange.

[S2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts) · [React Stately toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-stately/src/toggle/useToggleGroupState.ts) · [React Stately controlled state](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-stately/src/utils/useControlledState.ts)

## Reproduction

Run `node reference/action-group-tab-entry.mjs <output-directory>` with the locked Playwright and Spectrum packages. Set `ACTIONS_REFERENCE_DIR` to an existing installation of the reference lock. The runner records the segment commit matrix alongside its directional keyboard results. The browser fixture presses the actual focused radio and sends trusted pointer events.

Audit each stock crate with `node tools/check-consumer-package.mjs --audit --archive <archive>` and stage `examples/actions` from the extract with the shared distribution helper. [Fixture staging instructions](action-group-tab-entry.md#reproduction) Build the staged `--example segment-selection-commit` with stock Slint 1.19.1. Use the default winit build on Win32 and separate `--no-default-features --features wayland` and `--no-default-features --features x11` builds under Fedora. Build before acquiring the desktop lock. Run the fixture with the software renderer in a displayed window. The native matrix directs Slint key and pointer events to that window.

Compare each focused group and callback at every down and release with `node tools/compare-segment-selection-commit.mjs <browser.json> <native.log>`. Pass `--baseline` for the pre-fix archive. The comparator requires the selected value, proposed key and callback order, and rejects duplicate commits. It also exercises repeat keydown, cancellation outside, disabled pointer targets, silent programmatic writes, unchanged ActionButtonGroup and both ToggleButtonGroup selection modes.

On Windows, run `tools/check-segment-selection-uia.ps1 -Fixture <binary> -OutputDirectory <new-directory>` through the desktop guard. On Fedora, use `/usr/bin/python3 -B tools/linux/segment-selection-atspi.py <wayland|x11> <binary>` under `tools/with-linux.ps1 -Desktop`. Pass `--baseline` for the stock AT-SPI comparison.

## Results

The locked Chromium 141.0.7390.37 runner exercised five initial or controlled selection policies with Space, Enter and primary pointer input, for 90 enabled commits. The released key sequence was a, a, b, b, a, a for each input and policy. The controlled read-only fixture omitted the host callback while its selected value remained authoritative.

Win32, frameless WSLg Wayland and frameless WSLg XWayland produced the same 250 ordered native trace rows per archive. The pre-fix archive offered 33 callbacks and suppressed 57, including the internal read-only adapter proposals. The candidate offered all 90 and forwarded 72 through the policies with host callbacks. Down, repeat-down, disabled pointer input, cancelled pointer input and programmatic writes remained silent. The 16 unrelated group observations kept their existing callback order. The archived Win32 candidate also passed all 1,368 directional focus stages without its former repeated-selection exceptions.

| Provider | Observed selection route |
| --- | --- |
| Windows 11 UIA | AccessKit exposed SelectionItem.Select. It forwarded the two state-changing selections and treated four requests for an already selected radio as no-ops. The disabled attempt raised ElementNotEnabledException. |
| WSLg Wayland AT-SPI | The radio click action forwarded two selections in the baseline and all six in the candidate. The disabled radio call returned success at the provider interface without delivering a selection callback. |
| WSLg XWayland AT-SPI | The radio click action forwarded two selections in the baseline and all six in the candidate. The disabled radio call returned success at the provider interface without delivering a selection callback. |

The native comparison uses directed window input and the three provider calls above. Physical input, macOS and physical Linux desktops were outside this run. [Source, archive digests and executable receipts](../research/actions-platforms.json)
