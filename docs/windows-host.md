# Single-window Windows host

Enable `windows-host` on the Chrovelleaf runtime dependency for a Windows app
using stock Slint 1.19.1 with winit. The [Windows host example](#run-the-checkout-example)
combines command-menu capture cancellation, NumberField input and Windows
appearance and accessibility preferences. Keep `library_paths()` in the build
script for the `@chrovelleaf` import. The [quick start](build.md) covers that setup.

```toml
[dependencies]
chrovelleaf = { path = "../chrovelleaf-0.1.2", version = "=0.1.2", default-features = false, features = ["windows-host"] }
```

For a registry install, remove the path from both Chrovelleaf entries and keep their exact version. Keep `[build-dependencies]` as shown in the [quick start](build.md#use-a-registry-dependency). When both dependency
tables use the same crate name, forwarding `chrovelleaf/windows-host` from an
application feature can also enable winit for the build script without its
renderer. Set the feature directly on the runtime entry above. Select the
renderer and backend on the application's Slint dependency.

Start on the Slint UI thread after selecting winit. Expose each NumberField's
`remember-tab-origin` callback and the shared `focus-generation` from the window.
Bind the window's modality and repeat state to each field's
`focus-entry-modality` and `stepper-repeat-state`. Keep `tracked` true in the
repeat state. For the optional retained outline, forward the visible flag to
the field associated with the retained paint.

For a window with menus, export `MenuLogic`, `MenuRow`, `MenuRowKind` and
`MenuMovement` from `@chrovelleaf` in the Slint entry point. Register the
row model once before opening the window. Without this step the menu can
open with an empty list even though the trigger has rows. Capture cancellation
is handled separately by the host. Enable `menu-locale` as well if your
application needs [localized menu search](menus.md).

```rust
use chrovelleaf::windows_host::{EventResult, WindowsHost};
use slint::ComponentHandle;

chrovelleaf::install_menu_logic!(
    app.global::<ui::MenuLogic>(), ui::MenuRow, ui::MenuRowKind, ui::MenuMovement,
);
let host = WindowsHost::new(&app, |app| app.get_focus_generation())
    .with_numberfield_input_allowed(|app| !app.get_overlay_open())
    .with_retained_outline(|app, visible| app.invoke_set_outline(visible));
let origin = host.tab_origin();
app.on_remember_tab_origin(move || origin.remember());

host.run(
    |app, state| {
        app.set_pointer(state.pointer);
        app.set_active(state.active);
        app.set_repeat_generation(state.repeat_generation);
    },
    |app, preferences| {
        app.global::<ui::ChrovelleafTheme>()
            .set_system_preferences(chrovelleaf::preferences::to_slint!(ui, preferences));
    },
    |_app, _window, _event| EventResult::Propagate,
)?;
```

`ui` is the module with the generated Slint types. The example shows the Slint
properties and feedback bindings used by the Rust callbacks. For a custom
sibling, clone the origin and call `clear()` when that control accepts focus,
before redirecting or clearing focus. If the field retains paint, clear that
paint from the same accepted focus callback. To preserve a custom `FocusScope`'s
place in the Tab order, call `remember_before_clear()` on the handle immediately
before explicitly clearing that focused scope. Omit it to resume at the window
boundary. [NumberField handoff](https://github.com/recelilious/chrovelleaf/blob/main/docs/numberfield-stock-tab.md) ·
[Retained outline](https://github.com/recelilious/chrovelleaf/blob/main/docs/numberfield-stock-outline.md) ·
[Theme mapping](https://github.com/recelilious/chrovelleaf/blob/main/docs/preferences.md)

Pass the application's existing winit event filter as the last callback. Slint
has one filter slot per window. The host applies changed numeric state first and
honors the application's `PreventDefault` for any event edge. When an inline
overlay needs Slint to process an event, return `Propagate` and let
`with_numberfield_input_allowed` suspend the handoff and retained outline until
the overlay releases input. With no such overlay, omit that builder call. Omit
`with_retained_outline` when the app has no outline binding. The NumberField
handoff suppresses the native default only for a key-down it successfully handles.

The startup helper installs the capture guard on the first loop turn and returns
any installation error. Each registration is scoped to its window and the
helper releases it on exit. The preference callback receives a snapshot after
installation. Windows broadcasts for setting, system color and theme changes
queue a refresh on the same UI thread. Bursts can be combined into one refresh
and equal snapshots are delivered once. Direct settings edits that produce no
broadcast are picked up at the next refresh or startup.

For multiple windows or an application-owned event loop, use the existing
[capture registration](https://github.com/recelilious/chrovelleaf/blob/main/docs/menus.md#windows-host-capture-integration),
[NumberField observer](https://github.com/recelilious/chrovelleaf/blob/main/docs/numberfield-stock-tab.md) and
[preference subscription](https://github.com/recelilious/chrovelleaf/blob/main/docs/preferences.md#public-api) directly. For a window that
replaces its event filter after `run` returns, install the next filter explicitly.

## Run the checkout example

From the root of a source checkout with package version `0.1.2`, run the print preview with its own lockfile.

```sh
cargo run --locked --manifest-path examples/windows-host/Cargo.toml
```

In the print preview, press F6 while editing Copies, then Tab or Shift+Tab. Review opens a confirmation dialog. Cancel returns to Review. The example simulates the queue.

## When to add another adapter

- **Dialogs.** In Slint, use the [guarded dialog pattern](overlays.md). A window event filter cannot disable commands invoked by accessibility clients. Keep your own enabled conditions when binding background controls and nested layers. Stock Slint can expose disabled content. Full provider isolation requires the extended workspace.
- **Dropped files.** Add `"windows-drop-target"` alongside `"windows-host"` in the runtime feature list for multiple zones. Follow the [two-zone example](transfer.md#incoming-windows-files) before creating the window. The host's event filter alone receives file paths without pointer coordinates.
- **Injected text.** For applications that inject supplementary Unicode characters through Win32 `SendInput`, use the [prepared winit fix](https://github.com/recelilious/chrovelleaf/blob/main/docs/windows-unicode-packets.md#prepare-a-downstream-workspace). The host leaves IME, clipboard and keyboard text dispatch to winit and Slint.
