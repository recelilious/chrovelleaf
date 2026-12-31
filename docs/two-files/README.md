# Build a two-file editor

Fieldnotes uses one Slint text input to edit two synthetic documents. The Rust host keeps both drafts in memory. The window uses the `@chrovelleaf` library import, Slint 1.19.1, winit and software rendering.

## Run it

Start at the root of the development checkout or its extracted archive. This lesson uses features added after the frozen 0.1.1 candidate. Use a fresh `target/two-files` directory. The [manifest template](Cargo.toml.in) points two directories up to the local Chrovelleaf copy. Copying it keeps the packaged sources unchanged.

```powershell
New-Item -ItemType Directory -Path target/two-files
Copy-Item -Recurse docs/two-files/src,docs/two-files/ui,docs/two-files/build.rs target/two-files/
Copy-Item docs/two-files/Cargo.toml.in target/two-files/Cargo.toml
Copy-Item docs/two-files/Cargo.lock.in target/two-files/Cargo.lock
Set-Location target/two-files
cargo run --locked
```

On Bash, use the following commands.

```sh
mkdir -p target/two-files
cp -R docs/two-files/{src,ui,build.rs} target/two-files/
cp docs/two-files/Cargo.toml.in target/two-files/Cargo.toml
cp docs/two-files/Cargo.lock.in target/two-files/Cargo.lock
cd target/two-files
cargo run --locked
```

For offline use, run `cargo fetch --locked` in the prepared application while connected. Then use `cargo run --locked --offline` with the same Cargo cache and installed toolchain. Reading this guide, its screenshots, the [API index](../components.md) and all the code requires no network access. See the [quick start](../build.md) for toolchain setup and platform support.

## Try the editor lab

These optional exercises ship with the 0.1.2 development sources. From the same `target/two-files` directory, pick one command. Closing the window ends the exercise. Plain `cargo run --locked` still opens the two-file editor.

| What do you want to learn? | Run in the prepared project |
| --- | --- |
| [How often should progress, text and announcements change?](updates.md) | `cargo run --locked --features editor-lab --bin editor-lab -- updates` |
| [Which control should change the next request?](choices.md) | `cargo run --locked --features editor-lab --bin editor-lab -- choices` |

## Follow the next edit

### 1. Edit the active file

Start with `notes.txt` open and the editor focused. The selected tab, highlighted tree row, path and buffer all show that file. **A keystroke edits `notes.txt`.**

![The caret is in notes.txt and both navigation controls show notes.txt.](resting.png)

### 2. Move focus before opening a file

Press Shift+Tab until the file tree has focus, then press Down to focus `theme.txt`. The focus ring moves to `theme.txt`, while the selected row, tab, path and buffer stay on `notes.txt`. **Typing here goes to tree typeahead.** Press Enter to open `theme.txt`, then Tab until the editor has focus. The next edit goes to `theme.txt`.

![The focus ring surrounds theme.txt while notes.txt stays selected.](tree-focus.png)

### 3. Switch from the host

With the editor focused, press F6 to ask the Rust controller to switch files. It publishes `notes.txt` without moving focus. **The next edit reaches `notes.txt`.** Open `theme.txt` again to see its retained draft.

![The host switched back to notes.txt while the editor kept focus.](host-switch.png)

You can also select an open file in the tab strip with Left or Right. To resize the file pane with the keyboard, Tab to the divider and use Left or Right. Enter restores its original width.

## Send a permission to the handler

From the editor, press Tab to enter **Next request**, Right to select **Read**, then Tab and Enter to send. The receipt shows `Sample handler received Read`. The three choices set a single request value. A `RadioGroup` fits this choice because **Chat**, **Read** and **Edit** change what the next request is allowed to do. Use a `SegmentedControl` for a view choice such as displaying the same files as a list or a grid.

## Trace the state in code

- [`build.rs`](build.rs) registers the named Slint library and compiles the window.
- [`src/main.rs`](src/main.rs) owns the active document and maps each editor change to that document. `publish_document` sets the document, tab key and draft in one event turn. Tree and tab actions request an open and the host calls the same controller for F6. Tab selection and edit callbacks are reserved for user actions.
- [`src/tree.rs`](src/tree.rs) adapts the visible rows to `Collection` for keyboard, pointer and typeahead navigation. Its focus-only controller can activate a file without making every movement a selection. The visible tree selection comes from the committed file key. The keyed dot on `theme.txt` adds a decoration and a spoken status to the same row.
- [`ui/main.slint`](ui/main.slint) binds the `Splitter` to a host-owned pane width. `Tabs` uses its regular preferred height so the selected underline has room. The native `TextInput` displays the active draft, and `RadioGroup` provides the value delivered to the fake request handler.

The reference is Spectrum 2 1.8.2. See the pinned [TreeView slots](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TreeView.tsx#L603), [Tabs sizing](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/Tabs.tsx#L403), [table resize handle](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L904) and [RadioGroup](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/RadioGroup.tsx#L74). The example code and synthetic document contents and captures are covered by the project's [Apache-2.0 license](../../LICENSE). Captures render the library controls and system fonts with the distribution's existing [asset notices](../distribution.md).

## Reproduce the checks and captures

In the prepared application, run the [verification sequence](src/verify.rs) with a new output folder.

```sh
cargo run --locked -- --verify captures
```

The verifier opens a window, dispatches Slint `WindowEvent` key presses and checks the exact text in each document after edits. It also checks the focused tree key, selected tab and path, the open count before and after the host switch, and a single **Read** request at the in-memory handler. It writes the three snapshots at 840×540 and 1× scale with reduced motion. The Windows x64 check uses winit's software renderer and system fonts. This lesson's sequences have not been run on Linux or macOS.
