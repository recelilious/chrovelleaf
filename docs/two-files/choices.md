# Choose a control by what it changes

Which line of code decides whether a request may edit a file? In this exercise you can change the file, its preview, line numbers and a permission. Only the permission allows a write. A local Rust handler shows exactly what happened.

[Prepare the Fieldnotes project](README.md#run-it) from the 0.1.2 development sources, then run this in `target/two-files`.

```sh
cargo run --locked --features editor-lab --bin editor-lab -- choices
```

## Inspect a change without editing the file

Start with `notes.txt`, **Current**, **Chat** and line numbers off. Follow the focus ring. Tab moves between groups. Arrow keys behave differently inside each group.

1. Tab to **notes.txt**. Press Right. The active tab and preview both switch to `theme.txt`.
2. Tab to **Current**. Press Right. Focus moves to **Last saved** while the preview still says *muted lavender*. Press Space to see *pale blue*.
3. Press Right, then Space. **Changes** compares the two versions of the same file.
4. Tab to **Chat**. Press Right. **Read** is already selected. The request has yet to run.
5. Tab to **Show line numbers** and press Space. The preview gains numbers. The file, comparison and permission stay put.
6. Tab to **Send sample request** and press Enter. The receipt should say **Read request · theme.txt** and **Edit denied**. Neither working copy has changed.

![The Changes view shows two numbered lines in theme.txt. Read is selected, Send has focus and the receipt denies the edit.](choices.png)

Try **Edit** next. Send twice. The first request appends a sample note to the working copy. The second reports that the note is already present. **Last saved** still shows the original text. **Chat** denies both file operations. All data lives in this window's memory. No files, API keys or network connection are needed.

## Pick the right state

| Intent | Control and state | Mistake to avoid |
| --- | --- | --- |
| Switch documents | [Tabs and TabPanel](../disclosure-contract.md) share the active file key. | A highlighted tree row can have focus before a file opens. Resolve the document by its committed key. |
| Compare versions | [SegmentedControl](../actions.md) selects a view of the active document. | Granting edit access when someone looks at changes would turn a display choice into an authorization. |
| Choose one permission | [RadioGroup](../selection-contract.md) supplies one labelled value for the next request. | Independent toggles for Chat, Read and Edit could allow contradictory values. |
| Show line numbers | [ToggleButton](../actions.md) stores one reversible Boolean. | Changing the line-number setting should preserve every other selection. |
| Send once | [Button](../components.md) activates the handler. | A preview or selection callback can fire during navigation. Sending from it would start work before confirmation. |

The [Slint window](ui/choices.slint) uses the regular horizontal tab strip (48 logical pixels at fine density) and M controls. A compact strip uses 32 pixels. A 46-pixel clip around a regular strip can hide its 2-pixel indicator. Allow space for the panel and focus ring. The radio group defaults to vertical. This example explicitly chooses horizontal for three short labels.

Follow `request-sent` into [RequestHost::send](src/choices.rs). Only a recognized file key and permission reach the in-memory operation. The view and line numbers never enter the authorization decision. In a real application, the trusted host must also enforce the user's grants and target scope before each operation.

For Quick Open, use the host's ranking function through `MenuLogic.visible-rows` and preserve stable file keys. Drop [outdated query results](../menus.md#asynchronous-results) before publishing them. Moving through matches should leave the active file intact until activation.

## Check the keyboard path

Run with a fresh output directory name. The check opens a native window, dispatches Slint key events, validates the transitions above and inspects the receipt at the Rust boundary. It captures the window after the Read request, then invokes the same callback to check Chat and two Edit requests.

```sh
cargo run --locked --offline --features editor-lab --bin editor-lab -- choices --verify choices-check
```

The included capture uses Windows x64, Slint 1.19.1, winit software rendering, 880×600 at 1× and reduced motion. The check covers application key handling. System keyboard routing and screen-reader speech need separate desktop checks.

Adobe React Spectrum 2 v1.8.2 references for [Tabs](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tabs.tsx#L403), [SegmentedControl](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/SegmentedControl.tsx#L165), [RadioGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx#L104), [ToggleButton](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/ToggleButton.tsx) and [Button](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Button.tsx) open online. The document data and request policy belong to this example.

[Back to Fieldnotes](README.md) · [Try live updates](updates.md)
