# Tab entry in action groups

## Focus contract

An enabled ordinary ActionButtonGroup, ToggleButtonGroup or SegmentedControl contributes one stop during a Tab pass. When no eligible child focus is remembered, Tab from the preceding control enters at the first eligible child in model order. Shift+Tab from the following control enters at the last eligible child. RTL changes horizontal arrow meaning and visual placement. It leaves that entry order unchanged. Vertical ActionButtonGroup and ToggleButtonGroup use the same endpoint rule and Up or Down within the group. The pinned SegmentedControl is horizontal.

Item selection and focus are independent. An enabled preselected middle item leaves the first or last model endpoint as the initial keyboard entry. Toggle single and multiple selection follow the same focus rule. An individual disabled item is skipped. An empty group or a disabled group is skipped entirely. A pending ActionButton remains eligible for focus and arrow navigation while Space produces no host activation. A single eligible child receives focus from either direction.

Once a child is focused, its ordinary keyboard handler receives the very next key. Arrow motion changes focus without emitting an action or changing selection. Tab and Shift+Tab exit to the adjacent controls. Reentry restores an eligible remembered child from either direction. Pointer input continues to focus the actual child. Preserve keyed focus restoration when the model changes while the group is focused. If a remembered child is no longer eligible when focus returns from outside, use that entry direction's eligible endpoint.

## Source

The pinned S2 ActionButtonGroup invokes React Aria's toolbar. ToggleButtonGroup uses React Aria Components' ToggleButtonGroup, whose useToggleButtonGroup applies that same toolbar handler. SegmentedControl renders the latter with single selection and horizontal orientation. React Aria lets browser order determine initial entry. On toolbar exit it records the current child and temporarily focuses the appropriate endpoint so the browser's Tab traversal can leave the group. The next entry restores the recorded child when it remains present and can receive focus.

[S2 ActionButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ActionButtonGroup.tsx) · [S2 ToggleButtonGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButtonGroup.tsx) · [S2 SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx) · [React Aria toolbar](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/toolbar/useToolbar.ts) · [React Aria toggle group](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/button/useToggleButtonGroup.ts)

The Chromium fixture leaves inapplicable disabled props unspecified. In this pinned S2 version an explicitly false group disabled input can take precedence over an individual ToggleButton input. The comparison uses the ordinary API without explicitly overriding the group state in eligible-item cases.

## Reproduction

Run `node reference/action-group-tab-entry.mjs <output-directory>` with the locked packages installed. Set `ACTIONS_REFERENCE_DIR` to reuse an existing installation of the lock. Playwright 1.56.1 sends Tab, Shift+Tab, Space and arrows to the browser and reads the active DOM element, selection state and host events at each step. The fixture disables external resource loading.

Audit each stock Cargo archive with `node tools/check-consumer-package.mjs --audit --archive <archive>`. Extract the archive into a scratch directory, then stage the actions fixture using the shared distribution helper. Run the following from the checkout that contains the test fixtures.

```sh
node --input-type=module -e "import {stageFixture} from './tools/distribution/consumer.mjs'; stageFixture(process.cwd(), 'actions', process.argv[1], 'chrovelleaf-0.1.0');" "/path/to/scratch"
```

Build `--offline --locked --example action-group-tab-entry` from the staged fixture on Windows. Build WSLg clients separately using `--no-default-features --features wayland` and `--no-default-features --features x11`. Keep compilation outside the desktop lock. Run with `SLINT_BACKEND=winit-software` through the Windows desktop guard. On WSLg, run `tools/linux/smoke.py --require-exit --logs <new-directory> <protocol> -- <binary>` through `tools/with-linux.ps1 -Desktop`. The native probe sends Slint window events from real focusable neighbors in a displayed window and checks focus through the public group key and the immediately handled press or arrow.

Run `node tools/compare-action-group-tab-entry.mjs <browser.json> <native.log>` for a candidate and add `--baseline` for the frozen stock archive. The comparison requires 1,368 unique stage records covering 168 Tab cases, 32 model mutations and eight pointer cases. It compares either entry direction, the first Space and arrow, exit and reverse reentry. Empty and disabled groups are compared at entry, before subsequent navigation reaches browser chrome or a native window boundary.

## Results

The locked Chromium 141.0.7390.37 runs had the same logical endpoints across direction and orientation settings. The stock archive at `828d327815391e1073baceb932692bdf39d4cac5` produced 42 wrong first backward endpoints on each of Win32, WSLg Wayland and WSLg XWayland. The candidate at `5d622b6862b59d09ef6028419e3d18fbb01af205` passed every endpoint check on those same clients. The complete native traces matched across the three clients for each archive. The WSLg smoke checks confirmed a committed Wayland toplevel and a PID-owned mapped XWayland window, with both clients frameless and exiting successfully. [Archive digests and protocol evidence](../research/actions-platforms.json) Its first Space or arrow reached the focused child, and exit and reentry followed the native and browser contract. The same probe also passed pointer focus, programmatic group focus without a child activation, and keyed mutation recovery.

The browser fell back to the page when the active item was disabled or removed. Native keeps its established in-group fallback to the first eligible child, followed by normal arrow movement. When the change happened outside the group, the browser and native candidate both entered backward at the last eligible child. The earlier directional-entry archive also suppressed two repeat notifications on an already selected segment. The current candidate comparison expects those notifications. The original comparator at the reviewed directional-entry revision remains available to replay the archived result. [Repeated selection follow-up](segment-selection-commit.md) · [Archived comparison](https://github.com/recelilious/chrovelleaf/blob/2a244a1b8b670023dbaee50f0842c264ef5f76bc/tools/compare-action-group-tab-entry.mjs)

A supplementary Win32 run used `SendInput` and observed keyboard messages in winit. For one profile in each of the four group modes, the baseline chose the first item on Shift+Tab. The candidate chose the last, then moved inward on the arrow and restored the newly remembered middle item after exit. This check used the Windows system queue and restored the original foreground window and cursor.

The full native matrix directs Slint events to actual displayed windows. Physical keyboard delivery, macOS, and physical Linux desktops remain outside this comparison.
