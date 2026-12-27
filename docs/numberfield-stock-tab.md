# Tab navigation after disabling a NumberField

When the focused editor becomes disabled, **keep focus off the field**. On the next Tab, move to the following eligible control. On Shift+Tab, move to the preceding one. Re-enabling the editor before the key press does not change that starting position.

The prepared workspace already handles this case. On Windows, use the [combined host](windows-host.md) with the Beta 2 sources for a single stock window. Stock Slint 1.19.1 applications can also opt in with the `numeric-window-input` feature shipped in Beta 1. Preview 7 and the frozen Preview 8 archive predate the adapter.

[Runnable host example](../examples/numeric-window-input) · [Keyboard contract and Chromium sources](numbers-contract.md#stock-tab-traversal-after-implicit-blur) · [Focus outline and border](numberfield-stock-outline.md) · [Historical comparison](numbers-verification.md#sequential-navigation-after-disabling-the-editor)

## Connect the host

Keep a separate `NumberFieldTabOrigin` for each window. Every field in the window can forward its callback to the same handle. In Slint, expose the window's shared focus generation and relay the editor's handoff.

```slint
callback remember-tab-origin();
out property <int> focus-generation: field.focus-generation;

field := NumberField {
    remember-tab-origin => { root.remember-tab-origin(); }
}
```

In Rust, register the callback before showing the window. The handle stores a weak reference. The callback runs while the disabled editor is still the actual owner.

```rust
use chrovelleaf::numeric_window_input::{EventResult, NumberFieldTabOrigin};
use slint::ComponentHandle;

let origin = NumberFieldTabOrigin::default();
let pending = origin.clone();
let owner = app.as_weak();
app.on_remember_tab_origin(move || {
    if let Some(app) = owner.upgrade() {
        pending.remember(app.window(), app.get_focus_generation());
    }
});
```

In the [existing winit event handler](../examples/numeric-window-input/src/main.rs), call `input.observe` first and update the Slint bindings. Set `allowed` to false when the host handles the key or an inline overlay owns input.

```rust
if input.resume_numberfield_tab(window, event, allowed, &origin, || app.get_focus_generation()) {
    return EventResult::PreventDefault;
}
```

Only a handled key-down suppresses normal dispatch. Forward the release as usual. A host-owned Tab can leave the position available for a later press. On a custom sibling's **accepted focus**, call `origin.clear()` before redirecting or clearing focus. Ignore window activation alone. Chrovelleaf buttons using `PressCore`, Slider, RangeSlider and NumberField publish accepted focus through the shared generation.

## When the host explicitly clears a sibling

With the RC1 sources, a host that focuses and immediately clears its own `FocusScope` can also keep that sibling's place in the Tab order. First discard the old editor position when the sibling accepts focus. Then save the sibling synchronously, just before clearing it.

```slint
callback remember-before-clear();
public function clear-after() {
    if after-amount.has-focus {
        root.remember-before-clear();
        after-amount.clear-focus();
    }
}
```

With `WindowsHost`, connect the callback before `host.run`.

```rust
let sibling = host.tab_origin();
app.on_remember_before_clear(move || sibling.remember_before_clear());
```

With the low-level adapter, call `origin.remember_before_clear(app.window(), app.get_focus_generation())` instead. Keep the existing key handler. If you omit this callback, Slint still resumes from the window boundary. The new handoff consumes one eligible press. It never refocuses the cleared sibling just to send it another blur.

On Windows x64 the [numeric fixture](../examples/numbers/ui/fixture.slint) exercised both themes on a Slint software window. After disabling and re-enabling Amount, focusing After amount and clearing it, the forward walk reached **Last** and the reverse walk reached **Amount**. The fixture saw one blur per clear, consumed the position once and rejected stale generations and subsequent owners.

### RC2 regression with a decorative image

Place a non-focusable `Image` immediately before **After amount** in tree order. Focus that scope and let the host save and clear it. On RC1, Shift+Tab landed on **Last**. Without the clear it reached **Amount**. Both paths now reach **Amount**. Tab still reaches **Last**, and inserting an eligible stop before the decoration takes precedence over Amount.

The RC2 Windows x64 software-window probe covered those four cases, one blur, single consumption and invalidation by a new owner or generation. A separate Windows desktop run checked just the changed light-theme `host-clear/reverse` route. All six samples matched the saved Chromium reference. UI Automation reported **Amount** on both key down and key up, with a 2 px ring, draft and value 3 and no change callback. The winit trace confirmed the Shift and Tab edges. The RC1 results below used the original layout.

The adapter uses Slint 1.19.1's `items/image.rs` focus handlers for both ordinary and clipped images as the basis for treating them as inert. The extra type checks run only when resuming a saved scope in reverse. The [scoped desktop check](#windows) enables the decoration in the fixture.

### Reverse traversal through paths and scroll clips

The 0.1.0 follow-up covers two additional layouts on Windows x64 in an offscreen Slint window. Without the follow-up, a `Path` immediately before the cleared `FocusScope` made the adapter fall back to window-boundary traversal. An adjacent tab stop wholly clipped by a reachable `Flickable` was skipped. With the fix, both layouts reach the same preceding stop as native Shift+Tab from the focused scope. Disabled and hidden stops are still skipped. An outer clip hiding the entire scroller also rules out the stop. Forward Tab reaches the following stop, the explicit clear emits one blur and the saved position is consumed once.

The `items/path.rs` and `items/flickable.rs` handlers ignore focus events in Slint 1.19.1. The adapter can use those items as inert cursors for the native reverse walk. For an adjacent eligible `FocusScope` or `TextInput`, the adapter follows the clipping and transform rules in `item_tree.rs` used by `window.rs` during Tab navigation. It applies those rules only when ordinary visibility excludes the adjacent stop. [Pinned Slint 1.19.1 core](https://github.com/slint-ui/slint/tree/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/core)

```powershell
cargo test --locked --offline --no-default-features --features 'numeric-window-input,slint/backend-winit,slint/renderer-software' --lib reverse_saved_scope
```

### RC1 desktop result

On Windows 11 x64, all **72 distinct observations** in the scoped comparison matched the saved Chromium 141.0.7390.37 reference. The run used winit, the software renderer, 96 DPI, scale 1 and simulated Windows input. The three routes were re-enabling the editor, moving focus to a sibling and clearing a focused sibling. Each ran forward and backward in light and dark.

| Explicit clear after focusing After amount | Tab down and up | Shift+Tab down and up |
| --- | --- | --- |
| Light | Last | Amount, 2 px ring and RGB (19, 19, 19) border |
| Dark | Last | Amount, 2 px ring and RGB (242, 242, 242) border |

In both themes the committed value and draft stayed at 3, with no change callback. We checked the foreground window, UI Automation provider and process, winit key edges at each sample, focus owner, ring, border, enabled state and value against the recorded browser behavior.

The first light session lost foreground after 34 valid samples. Its unobserved key edges were discarded. A separate process ran the complete six-phase reverse route. Its four setup states matched the earlier trace. Only the two missing samples counted toward coverage. The dark process supplied all 36 samples. We checked each process independently against its own marker, PID and log offsets. All three used the same executable (SHA-256 `caea106ea043c03170db94c2ac9e806ea25cb66b602ea34c9fdbbf37493594a8`). The [standard scoped command](#windows) reproduces both themes in one pass.

## Windows results before the explicit handoff

The pinned [Adobe S2](https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2) 1.8.2 window in Chromium 141.0.7390.37 uses five stops in order. First and Last expose a mistaken jump to a window boundary.

| Starting state | Tab | Shift+Tab |
| --- | --- | --- |
| Editor disabled, with or without retained styling | After amount | Before |
| Editor disabled and re-enabled | After amount | Before |
| Opposite navigation after the preceding row | Amount | Amount |
| After amount accepted focus and the host immediately cleared it | Chromium goes to Last, Slint goes to First | Chromium goes to Amount, Slint goes to Last |

Each row below covers one theme. Both light and dark had identical counts. The comparison checks actual ownership through UI Automation and Slint, native winit events, trusted browser events, the rendered border and outline, draft, value and callbacks. The pressed sample precedes key release. Disabling an editor with draft 6 restored the committed 3 without a change callback.

| External Windows 11 x64 client | Observations per theme | Matched | Different |
| --- | ---: | ---: | ---: |
| Stock without the handoff | 84 | 54 | 30 |
| Stock with the handoff | 84 | 80 | 4 |
| Prepared, without the stock adapter | 84 | 80 | 4 |

**The four differences without the new callback** cover the press and release in both directions after the host explicitly cleared its own sibling. Chromium remembers the sibling's position and Slint starts at the window edge. The original verifier rejects a difference in any other frame.

A separate native Win32 regression in both themes changed the tree in the pre-dispatch handler. Inserting a stop moved focus to Inserted. Removing it selected After amount. Hiding the field or opening and closing a popup invalidated the old position. A consumed shortcut left the window unfocused until a fresh Tab reached After amount. These 21 samples per theme use the workspace fixture and do not count toward the browser comparison.

## WSLg results

The opt-in stock client on Fedora 44 under WSLg Wayland matched **66 of 70** light-theme observations. The four differences were the same explicit host clear as on Windows. This sequence omits the draft case. The receipt includes the client identity, software renderer, Wayland socket, keyboard traffic and the application's key events.

Wayland dark lost foreground focus. XWayland light lacked a complete Tab sequence in winit. Neither recording establishes a result for the control. XWayland dark was not run. These three cases remain open in [#652](https://github.com/recelilious/chrovelleaf/issues/652). The older [stock and prepared results](numbers-verification.md#sequential-navigation-after-disabling-the-editor) cover different configurations.

## Reproduce the comparisons

Use a checkout with the [local desktop wrappers](desktop-tests.md), Slint 1.19.1 and the pinned reference dependencies. All captures use winit, software rendering and scale 1. Keep each run in a fresh private directory. Serialize foreground probes.

### Windows

Prepare the [external numbers client](numberfield-stock-outline.md#reproduce-on-windows). Set `$exe` to that executable. Use a complete Windows `-TabBlurOnly` capture in `$browser`. The first command below creates one if needed. Skip it when the reference is already available.

```powershell
$probe = @('-NoProfile', '-File', 'tools/check-numberfield-windows-focus.ps1',
    '-Executable', $exe, '-Profile', 'stock', '-TabBlurOnly', '-WindowInput')
$first = $probe + @('-Output', $browser, '-ReferenceDependencies', (Resolve-Path reference).Path)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $first

$run = $probe + @('-Output', $capture, '-TabOrigin', '-ReuseChromium', $browser)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $run
node reference/compare-numberfield-tab-after-blur.mjs stock-integrated $capture

# For the sibling handoff with the RC2 decoration, use a fresh output directory and the saved browser recording.
$scope = $probe + @('-Output', $scopeCapture, '-TabOrigin', '-TabScopeOnly', '-ReuseChromium', $browser)
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $scope
node reference/compare-numberfield-tab-after-blur.mjs stock-integrated $scopeCapture

$extra = $probe + @('-Output', $guards, '-TabOrigin', '-TabGuardsOnly')
& ./tools/with-desktop.ps1 -RequireQuotaGate -Program pwsh.exe -ArgumentList $extra
```

The verifier checks the original recording's SHA-256 first. For an independent recording it checks a second digest over each phase, input, state, provider identity and ordered browser event sequence. Timestamps, the pointer's incidental location, the process number and the random React Aria prefix are session-specific. The verifier separately requires one positive provider PID per run and a consistent ID prefix. Three independent recordings per theme produced identical observation digests.

### Fedora WSLg

Follow the [stock build for each protocol](numberfield-wslg-hold.md#reproduce-the-comparison). In a `tools/with-linux.ps1 -Desktop` session, set `protocol` to `wayland` or `x11`, and `theme` to `light` or `dark`. Point `browser` to the Windows reference directory above.

```sh
set -eu
mkdir -p "$out"
strace -f -e trace=connect -s 160 -o "$out/socket.connect" \
  python3 -B tools/linux/check-numberfield-wslg-input.py "$protocol" "$exe" "$out/capture" \
  --archive "$archive" --tab-blur "$theme" --tab-origin
node reference/compare-numberfield-tab-after-blur.mjs stock-integrated \
  "$out/capture" --browser "$browser"
```

Use the [socket and executable check](numberfield-stock-outline.md#reproduce-on-fedora) with the same binary and archive. The comparator requires a native opt-in marker from the fixture process, the exact RAIL and winit key edges, and the held frame before key-up. Check Wayland keyboard events or the XWayland owner separately from the software pixels.

## Implementation limits

The [adapter](../src/numeric_window_input.rs) depends on the pinned Slint tree and `i-slint-core/window.rs`. At the first eligible press it materializes the current tree, checks ownership and identifies an inert boundary in the field. The body precedes the tab entries and the help text follows the steppers. Slint immediately takes this cursor for native traversal. Both items ignore focus loss and neither receives focus. A changed tree shape, popup generation, accepted owner or hidden field cancels the saved route. Recheck these assumptions when upgrading Slint or restructuring the field.

The explicit handoff supports a visible `FocusScope`. Forward traversal begins at its next item. Reverse traversal uses Slint's previous-item walk from a known inert neighbor or selects an adjacent eligible stop, including one that can be revealed by scrolling. An unknown custom neighbor can fall back to ordinary traversal. Hiding the saved origin still cancels the handoff. The path and scroll-clip follow-up was tested offscreen on Windows. Its desktop input, Linux and macOS behavior remain unverified.

### Build identity before the explicit handoff

Development package from [`efaf36ec`](https://github.com/recelilious/chrovelleaf/commit/efaf36eccf00369e9d37607ed875f2d056575bf2). These digests apply to the earlier editor routes only.

| Artifact | SHA-256 |
| --- | --- |
| Cargo package | `cda04129573e50568c9f29325c5ff5beddd1df0035eb34198d77f878750aeebf` |
| Stock Windows | `4bc9d0fb0a36f2709401cf0eb60ada83e9734a0e9bf2e1b4c51813852df80931` |
| Prepared Windows | `de2f47863e7cea4ecbd2f99a938a20f0e5b01d280948a63efbb384cf8ac26849` |
| Stock WSLg Wayland | `d760d5e869125911f824a7fdc646bac2f57d694aa501c7c522a831d8835983bd` |
| Stock WSLg XWayland | `f7e943dd6dff52b9e46f061f7233af5597ed7de0acc42145b025ef584e673e87` |
