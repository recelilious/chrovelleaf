# Menus and pickers in a native consumer

## Windows host capture integration

If a pressed command loses mouse capture and the pointer returns to the row, stock winit can still deliver the release. Enable `windows-menu-capture` on your Chrovelleaf **runtime** dependency to cancel that interrupted press. Use the same revision as your build dependency. Keep your existing menu logic and application callbacks.

For a single Windows app that also uses NumberField and system preferences, the [combined Windows host](windows-host.md) installs this guard. Register the menu row model in either setup and install the guard only once.

### Single main window on the development branch

Replace the final `ui.run()` with the following startup path. This helper is new since Preview 8. It owns the event loop, installs the guard on the UI thread when winit creates the window and releases it on return. A failed installation ends startup with a `slint::PlatformError`.

```rust
use slint::ComponentHandle;
slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let ui = App::new()?;
    // Connect your menu logic and application callbacks here.
    #[cfg(target_os = "windows")]
    return chrovelleaf::menus::WindowsMenuCapture::run(&ui);
    #[cfg(not(target_os = "windows"))]
    ui.run()
}
```

### Preview 8, multiple windows or a host-managed event loop

Install one `chrovelleaf::menus::WindowsMenuCapture` for each displayed window containing command menus. Hold the returned registration on the UI thread until the window closes. The registration uses a weak component handle. A duplicate install reports `AlreadyExists`, and dropping the original registration allows a fresh install. Use only one startup path per window.

On winit, `show()` can return before the event loop creates the Win32 window. Queue the installation from `show()` using `upgrade_in_event_loop`. This runs the callback on the UI thread once the event loop starts. The example keeps a guard for one window through shutdown. For multiple windows, keep one guard per window in your UI-thread state.

`NotFound` means Slint could not supply a native handle. On winit that occurs before the native window is created. Slint can also report an unavailable handle for a backend that cannot expose one. `InvalidInput` reports a returned handle of a different type or a call from a thread other than the window's owner.

```rust
use chrovelleaf::menus::WindowsMenuCapture;
use slint::ComponentHandle;
use std::cell::RefCell;

slint::include_modules!(); // Your Slint build exports App.

thread_local! {
    static MENU_CAPTURE: RefCell<Option<WindowsMenuCapture>> = RefCell::new(None);
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let ui = App::new()?;
    ui.show()?;
    ui.as_weak().upgrade_in_event_loop(|ui| {
        match WindowsMenuCapture::install(&ui) {
            Ok(guard) => MENU_CAPTURE.with(|slot| *slot.borrow_mut() = Some(guard)),
            Err(error) => eprintln!("Could not install Windows menu capture: {error}"),
        }
    })?;

    let result = slint::run_event_loop();
    MENU_CAPTURE.with(|slot| drop(slot.borrow_mut().take()));
    result?;
    Ok(())
}
```

The integration forwards a real mid-press Win32 capture loss as a Slint pointer exit. Ordinary button-up continues to commit through winit. The stock default leaves host-driven capture interruptions outside the public winit window event stream. With that default, a release returned to a command after explicit capture loss can still activate it. [Capture contract](menus-contract.md#windows-capture-and-cancellation)

Run the example from a checkout containing the menu and overlay exports.

```powershell
cargo run --locked --manifest-path examples/menus-consumer/Cargo.toml
```

## Set up a new consumer

Add Chrovelleaf as both a runtime and a build dependency. This example uses a local copy of the source or an extracted crate.

```toml
[dependencies]
chrovelleaf = { path = "../chrovelleaf" }
slint = "=1.19.1"

[build-dependencies]
chrovelleaf = { path = "../chrovelleaf" }
slint-build = "=1.19.1"
```

Compile your root UI in `build.rs`.

```rust
fn main() {
    let config = slint_build::CompilerConfiguration::new()
        .with_library_paths(chrovelleaf::library_paths());
    slint_build::compile_with_config("ui/main.slint", config).expect("compile the UI");
}
```

Re-export the generated Rust types from `ui/main.slint`.

```slint
import { ComboBox, MenuLogic, MenuMovement, MenuRow, MenuRowKind } from "@chrovelleaf";
export { MenuLogic, MenuMovement, MenuRow, MenuRowKind }

export component AppWindow inherits Window {
    width: 320px;
    height: 280px;
    ComboBox {
        trigger-x: 16px;
        trigger-y: 16px;
        label: "Material";
        rows: [{ key: "oak", label: "Oak", enabled: true }];
    }
}
```

Install the defaults once per window in `src/main.rs`, where the generated row and enum types are in scope.

```rust
use slint::ComponentHandle;

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let window = AppWindow::new()?;
    chrovelleaf::install_menu_logic!(window.global::<MenuLogic>());
    window.run()
}
```

If your Slint file renames the exports, pass the generated Rust type names or paths in row, kind and movement order.

```slint
export { MenuLogic, MenuRow as MaterialRow, MenuRowKind as MaterialKind, MenuMovement as MaterialMovement }
```

```rust
chrovelleaf::install_menu_logic!(
    window.global::<MenuLogic>(),
    MaterialRow,
    MaterialKind,
    MaterialMovement,
);
```

The same installer serves `Menu`, `Picker`, `ComboBox` and `Autocomplete`. A handler attached to one of the five public `MenuLogic` callbacks takes precedence whether it is attached before or after installation. For example, use `window.global::<MenuLogic>().on_visible_rows(filter)` to customize filtering while keeping shared collection navigation. The Rust `chrovelleaf::menus::visible_rows_by` helper preserves group handling with a caller-supplied matching function. The application owns its event loop and row data.

The installed defaults observe in-place notifications from a Slint row model. When a custom Rust filter returns a snapshot, use `ModelTracker::track_row_count_changes` and `ModelExt::row_data_tracked` when reading the source so that its notifications refresh the snapshot as well.

From a clean checkout, build and run the independent installer fixture against an audited crate archive.

```powershell
node tools/check-consumer-package.mjs --audit --save-archive .project-local/menu-model
node tools/check-consumer-package.mjs --fixture menu-model-consumer --archive .project-local/menu-model/chrovelleaf-0.1.2.crate --run
```

The fixture sends keys to a ComboBox on Slint's offscreen software backend. It checks that matching groups remain, ArrowDown skips headers and disabled rows, and Enter commits the selected key and display label. It exercises host filtering overrides in both registration orders and compiles renamed exports with Rust's `deny(deprecated)` lint.

## Row models and layout

For an inline `Autocomplete`, distinguish the filtered rows, `trigger-focused` (the editor) and `focused-key` (the highlighted result). One visible match alone does not guarantee that Enter will run it. Set `presented` to the dialog's `open` state when the editor stays mounted across dismissals. Keep the same row keys when refreshing the same results. [Focus after an interruption](menus-contract.md#inline-suggestion-focus-across-interruptions)

Import `MenuTriggerMode` to opt a command `MenuTrigger` into `trigger-mode: MenuTriggerMode.context-menu;` or `trigger-mode: MenuTriggerMode.long-press;`. Context menus open at the secondary release point or at the center of the focused trigger with Shift+F10 or the Menu key. Long-press menus open after a 500 ms hold or with Alt+Down, Alt+Up, Alt+Enter or Alt+Space. Ordinary press is the default.

Opening an ordinary or context menu with the pointer starts without a highlighted row. Tab and Shift+Tab keep focus inside the command popup. If you reopen it while it is fading out, either Tab direction returns to the previous row. You can also point to a row to resume navigation. Enter cannot activate a row before recovery. Press Escape to close the current menu level. Picker and editable popups have their own Tab behavior. [Focus behavior](menus-contract.md#root-menu-focus-on-reopening) · [Test results and known differences](https://github.com/recelilious/chrovelleaf/blob/main/docs/menus-verification.md#root-menu-reopening-and-focus-ownership)

`Menu`, `MenuTrigger`, `ActionMenu`, `Picker`, `ComboBox` and `Autocomplete` can sit directly in a `VerticalLayout` or `HorizontalLayout`. Place one `MenuViewport` beside the layout as a direct child of the window to supply client bounds for popup placement and outside dismissal. `Autocomplete` reserves space for its inline suggestions.

```slint
import { MenuViewport, Picker } from "@chrovelleaf";

export component Materials inherits Window {
    width: 420px;
    height: 320px;
    MenuViewport { }
    VerticalLayout {
        padding: 16px;
        alignment: start;
        HorizontalLayout {
            alignment: start;
            z: material.open ? 1 : 0;
            material := Picker {
                label: "Material";
                rows: [{ key: "oak", label: "Oak", enabled: true }];
            }
        }
        Text { text: "Following content"; }
    }
}
```

Set `z` on a nested layout branch when it needs to rise above a sibling branch, as in the example. Slint applies stacking per parent, and clipping ancestors also clip menu descendants. Use the positioned overlay plane for controls inside a clipping container if their popups must extend past it.

Existing positioned hosts can keep their window-sized menu siblings and `trigger-x`, `trigger-y`, and `trigger-width` settings. When migrating a control into a layout, omit the trigger offsets to align its frame with the layout allocation. To preserve a separate local overlay extent in the same window as a shared `MenuViewport`, set `popup-viewport: {};` on that positioned host. A nonempty `popup-viewport` uses its explicit window-coordinate rectangle.

A `MenuTrigger` accepts decorative content in its trigger slot. An application can bind `open`, selection and query with `<=>`, handle the user callbacks, and focus another application surface from `restore-fallback` when the original trigger is removed or disabled. [Layout contract](menus-contract.md#menu-controls-in-layouts)

Each `MenuRow` uses a stable, nonempty key. Set `enabled: true` on rows that accept interaction. A section row starts a group and its `parent-key` specifies the same panel as the grouped rows. Set the `parent-key` of a submenu's entries to the branch key and repeat for each descendant. The same `MenuLogic` installer serves every depth. Use `MenuRowKind.unavailable` to open explanatory child rows while leaving the branch itself in keyboard traversal. The external example's `--nested` trace traverses five descendant panels by keyboard and pointer. `MenuItem`, `MenuSection`, `SubmenuTrigger`, `UnavailableMenuItemTrigger`, `PickerItem`, `PickerSection`, `ComboBoxItem` and `ComboBoxSection` can also be imported as visual delegates. [Reproduce the comparison](https://github.com/recelilious/chrovelleaf/blob/main/docs/menus-verification.md#deep-submenu-comparison)

Set `window.global::<MenuLogic>().set_locale("tr-TR".into())` to match the application locale. Native ComboBox and Autocomplete use NFC-normalized substring matching with ICU4X search collation through the default `menu-locale` Cargo feature. The locale defaults to `en-US`. Application overrides of `MenuLogic.visible-rows` still control filtering. Disabling default features selects the Unicode lowercase substring matcher. Command-menu prefix typeahead uses Unicode lowercase independently. The text input preserves the platform editing engine and guards list movement when preedit is nonempty. `composing` exposes the same guard to the host for backends that report composition separately. [Contract](menus-contract.md) · [Token mapping](menus-tokens.md)

The ComboBox input-method checks cover composition and option navigation as separate operations. [Native input method verification](https://github.com/recelilious/chrovelleaf/blob/main/docs/native-ime-verification.md)

### Asynchronous results

Set `loading-state` on `ComboBox` or `Autocomplete` from a host request state. Import `MenuLoadingState` from `@chrovelleaf`. Use `loading` for an initial load, `filtering` for a changed query, `loading-more` while appending a page, and `idle` after publishing its results. `sorting` and `error` keep the last published rows and use the normal empty state when those rows are empty. The existing `loading` boolean derives the default state when no explicit state is bound.

Bind `has-more` when the host has another page, and handle `load-more()` by starting it and updating the loading state. Increment `load-generation` for a new cursor or retry, including when the count is unchanged. Keep existing stable keys when appending. If you issue another query before an earlier one completes, compare the response's generation before updating the rows, cursor or loading state. The runnable example independently releases these requests and supplies a host matcher for server-filtered rows. [Loading contract](menus-contract.md#editable-menu-loading)

For a control retained within a hidden tab or panel, bind `presented` to the visibility of its containing views, for example `presented: tab.visible && panel.visible;`. The control's own `visible` and `enabled` also gate automatic requests. Revealing the same requested page keeps it deduplicated, and revealing a page generation that arrived while hidden lets it load.

The overflow glyph uses circular primitives based on `icons/More.mjs` from the pinned `@react-spectrum/s2` package. The checkmark uses the project's existing licensed glyph. The menu chevron is a native line drawing. [Pinned spectrum license](../ui/generated/licenses/react-spectrum-s2.LICENSE) · [Artwork contracts](https://github.com/recelilious/chrovelleaf/blob/main/docs/artwork-contract.md)
