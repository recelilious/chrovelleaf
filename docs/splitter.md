# Splitter

`Splitter` adjusts a pane boundary. Import it from `@chrovelleaf` and bind its length-valued `value` to the same host property that sizes the pane. The application supplies layout, docking direction, defaults, and persistence.

```slint
import { Splitter } from "@chrovelleaf";

component Workspace inherits Rectangle {
    in-out property <length> sidebar-width: 176px;

    Rectangle {
        x: 0px;
        width: root.sidebar-width;
        height: parent.height;
        background: #f8f8f8;
    }
    Splitter {
        x: root.sidebar-width - self.width / 2;
        width: self.preferred-width;
        height: parent.height;
        minimum: 100px;
        maximum: 320px;
        default-value: 176px;
        value <=> root.sidebar-width;
        accessible-name: "Sidebar width";
    }
}
```

| Property or callback | Behavior |
| --- | --- |
| `orientation` | The direction of the bar. Set `vertical` for a left/right split (the default) or `horizontal` for a top/bottom split. |
| `reverse` | Increase toward the left or up. The default increases toward the right or down. Use this for panes docked at the right or bottom when their size grows toward the interior. |
| `value`, `minimum`, `maximum` | Lengths in logical pixels. The range defaults to 0–100 px and collapses to the minimum when the maximum is smaller. User operations and accessibility use the bounded value. Assigning a value or changing bounds from the host is silent. |
| `step`, `default-value` | The keyboard and accessible step defaults to 10 px, including for a nonpositive step. The reset value defaults to the minimum and is clamped to the range. The initial value follows the bounded default until the application or a gesture sets it. |
| `focused`, `dragging` | Read these flags to suspend host size transitions while the handle has focus or a pointer drag is active. Cancellation clears `dragging` before restoring the size. Keyboard focus may remain on the handle. |
| `moved(length)` | Emitted after each change from user input, including restoration after a canceled drag. |
| `committed(length)` | Emitted after releasing a drag that changed the size or after a discrete action that changed the size. A canceled drag emits no commit. |
| `accessible-name`, `value-text`, `enabled` | Supply a name for the pane dimension. Optional value text is the range description alongside the numeric value. Disabled splitters skip keyboard navigation and ignore adjustment actions. |

Drag with the primary button. The size follows pointer displacement in logical window coordinates, including when the bar moves with the pane. Release commits while the backend delivers the captured release, including outside the bar or the window. Escape, loss of focus, a reported capture interruption, or disabling cancels, restoring the start constrained by current bounds. Changing the axis or direction also cancels a pending drag.

Tab focuses the splitter. Arrows on its adjustment axis step, Home and End move to the minimum and maximum, and Enter restores the default. A double click also resets. A single click, repeated reset at the default, or step past an existing bound emits no resize. An accessibility client can step the numeric value or request a size. Increment and decrement always increase or decrease the numeric value independently of `reverse`.

## Visual and accessibility references

Spectrum 2 1.8.2 has a table column resize handle. Chrovelleaf uses that handle’s 12 px fine-pointer target and 1 px idle and 2 px active stroke for its native pane control. The centered stroke uses gray-300 at rest and the informative color on hover, visible focus and drag. The generated token sources are `ui/generated/collections-tokens.slint` and `ui/generated/identity-tokens.slint`, from Spectrum Tokens 15.9.1. Forced colors use the theme’s button border, highlight and gray text for idle, emphasized and disabled states. State changes are immediate. No assets are bundled for the splitter. [Pinned S2 handle](https://github.com/adobe/react-spectrum/blob/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2/src/TableView.tsx#L904) · [Pinned tokens](https://github.com/adobe/spectrum-design-data/tree/a7c33c00c13b543ab75f71e0bd0360a1fed394a3/packages/tokens)

The adjustable node exposes the slider role, the movement axis, the label, current size, bounds, step, and range actions. Slint 1.19.1 exposes `value-text` as a description while retaining the numeric value for platform range APIs. Pane-specific reversal, reset, and rollback follow the [native editor contract](editor-p1.md#resizing-a-pane). [Pinned React Aria range behavior](https://github.com/adobe/react-spectrum/blob/740c6c5c4a717ca8c82fc4d15d199f6166cd42dc/packages/react-aria/src/table/useTableColumnResize.ts#L147)

## Reproduce

Try the [packaged editor](two-files/README.md) for a working sidebar. For the two-axis example and its regression tests, use the matching source checkout. That example places a vertical bar beside the sidebar and a reversed horizontal bar above the output pane.

```powershell
$env:CARGO_TARGET_DIR = "$PWD/target"
cargo test --locked --manifest-path examples/splitter/Cargo.toml
cargo build --locked --manifest-path examples/splitter/Cargo.toml
$demo = "$env:CARGO_TARGET_DIR/debug/chrovelleaf-splitter-example.exe"
$env:SLINT_BACKEND = 'winit-software'
& ./tools/with-desktop.ps1 -Program $demo -ArgumentList @('--trace')
```

To check actual capture and release outside the Windows client window, close the interactive example, then run the same executable through the serialized driver.

```powershell
& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-splitter-windows.ps1', '-Fixture', $demo
)
```

The Windows x64 headless Slint fixture passed with synthetic logical window input at scale factors 1, 1.25 and 1.5. It verified movement while the bar moved, bounds and re-entry, rollback by Escape, reported capture interruption, loss of focus or disablement, keyboard traversal and repeat, reversal, reset and range actions. The software fixture sampled light, dark, hover, keyboard-focus, forced-color and disabled strokes.

The native Windows x64 winit software driver passed at 125% scale. It moved each bar, crossed the window edge along the other axis and released. Each bar committed once and stayed in place when the cursor returned. UI Automation reported Sidebar width 232 px with bounds 100–320 and Output height 144 px with bounds 60–180.

### Interrupted Windows capture

An interruption that leaves the window focused can go unreported by winit 0.30.13. On Windows the example enables `windows-menu-capture` on the runtime dependency and uses `chrovelleaf::menus::WindowsMenuCapture::run(&app)`. Hosts that manage a shared event loop can instead keep the result of `WindowsMenuCapture::install(&app)` once that window has its native handle. For winit, schedule registration on the first event-loop turn. Calling `show()` alone can leave the handle unavailable. Use only one registration per window. The Windows host adapter already provides this hook. It forwards an interrupted primary press to Slint and leaves ordinary releases alone.

To check that path, add `'-Interrupt'` after `$demo` in the driver's argument list. The example releases its own Win32 capture while the mouse button is down. With foreground ownership unchanged the pane moved from 176 to 216 px and rolled back to 176 px with no commit. Both subsequent normal drags still committed once. Linux, macOS, physical touch or pen, and screen-reader speech were untested.
