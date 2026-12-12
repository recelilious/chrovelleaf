# Windows Unicode keyboard packets

## Contract and source evidence

The host continues to import Chrovelleaf controls with `@chrovelleaf` and owns the window and event loop. The stock Cargo archive uses the original Slint 1.19.1 and winit 0.30.13; its Windows Unicode keyboard packets can lose supplementary characters. An optional source preparation for the exact winit version restores that packet path without changing the widget interfaces. The same application can use the prepared source with the standard Slint adapter or in an application already using the optional native semantics sources.

The locked Spectrum 2 reference uses the native browser input in `src/TextField.tsx` and the React Aria Components NumberField in `src/NumberField.tsx` at `064154814f6de5cd96968947b982431f8e6ff605`. The Windows 11 reference used the same UTF-16 `SendInput` sequence in visible Chromium 141.0.7390.37 and the external stock application. In three locale cases, Chromium retained Mathematical Bold, Adlam and Brahmi digits in the draft. Stock NumberField and a plain Slint TextInput retained only the decimal separator. The numeric drafts in these three locales revert on commit in both clients. [Independent baseline](https://github.com/recelilious/chrovelleaf/issues/501)

Win32 translates each `KEYEVENTF_UNICODE` key-down through `VK_PACKET` into a `WM_CHAR` carrying one UTF-16 code unit. The direct winit trace recorded `D835` and `DFCF` in distinct packet key sequences for `𝟏`, with `None` in both `KeyEvent.text` values. The physical A key and the Latin, Han and Arabic BMP packet controls each delivered text. Winit's `src/platform_impl/windows/keyboard.rs` finishes each key event separately and rejects isolated UTF-16 surrogates when converting the accumulated units. Slint's `internal/backends/winit/winitwindowadapter.rs` uses `KeyEvent.text` for that unidentified key and cannot recover either discarded unit. [Microsoft KEYBDINPUT](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-keybdinput) · [Microsoft WM_CHAR](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-char) · [Pinned winit keyboard source](https://github.com/rust-windowing/winit/blob/e9809ef54b18499bb4f2cac945719ecc2a61061b/src/platform_impl/windows/keyboard.rs) · [Pinned Slint adapter](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/winitwindowadapter.rs)

- Keep at most one leading surrogate per native window while processing consecutive Unicode packet keys. A following trailing surrogate makes one scalar and uses the ordinary winit and Slint text path. Packet releases carry no text. A lone trailing surrogate has no edit. A new leading surrogate replaces an unfinished one. A BMP packet contributes its own text and interrupts any pending pair.
- Native focus changes, unrelated keyboard events, pointer presses, input-language changes and IME transitions discard an unfinished pair. Slint's existing editor focus transitions call `set_ime_allowed`, which clears the pending unit on both enable and disable. This also covers a host moving focus between editors in one native window. An uninterrupted stream may deliver its two units in separate calls. The packet path has no batch identifier or timer.
- Keep selection replacement, native text editing, NumberField's locale parsing and commit callbacks in the existing editor. A supplementary character that reaches a NumberField draft is still subject to the same locale grammar as any other source of the character. Clipboard and IME commits retain their independent routes and callback ordering.

An independent Windows UI Automation test sent the whole string through `ValuePattern.SetValue`. On the external stock archive from `173f9b3ba25078b3e4104f0398af0413d4b8b4cd` and the visible pinned Chromium field, all 16 writes matched in the provider value, draft, model, callback sequence, formatted result and focus. The three supplementary strings stayed in the draft and reverted on Enter in both clients. A whole-value provider write therefore carries the Unicode string to the editor without requiring packet assembly. [Provider write contract](numbers-verification.md#currency-accessibility-value-writes)

## Prepare a downstream workspace

For extended accessibility and the packet repair, assemble a new kit from the matching audited archive. The [existing workspace instructions](extended-workspace.md#opt-in-windows-unicode-keyboard-packets) show how to use its `fetch`, `prepare`, `resolve`, `verify` and locked build commands. The kit includes the same `winit-0.30.13.patch` used by the standalone preparer. The input archive, bundled Apache-2.0 license, prepared source and generated Cargo config are verified. The application's selected runtime edge from `i-slint-backend-winit` must resolve to the prepared winit. The standard Cargo archive and an extended kit assembled without this flag use registry winit.

To prepare only the packet fix with otherwise stock Slint, use a stock application's lock that resolves crates.io winit 0.30.13 and its cached archive. Apply the resulting path in the workspace root's `[patch.crates-io]` table and preserve the updated workspace lock. Existing Slint and Chrovelleaf dependencies and imports are sufficient.

```powershell
cargo fetch --locked --manifest-path "$app/Cargo.toml"
node tools/windows-unicode-packets/prepare.mjs "$app/Cargo.lock" "$output/packet-source"
# Set winit = { path = "../packet-source/winit-0.30.13" } in the root patch table.
cargo update --offline --manifest-path "$app/Cargo.toml" -p winit --precise 0.30.13
cargo tree --offline --locked --manifest-path "$app/Cargo.toml" --target x86_64-pc-windows-msvc -p winit
cargo build --offline --locked --manifest-path "$app/Cargo.toml" --target x86_64-pc-windows-msvc
```

## Verify the downstream client

Stage `examples/text-fields` outside the checkout from the audited Chrovelleaf archive. Build once against stock sources and once with a prepared input source. In both builds enable `unicode-packet-probe,fixture`. Use the retained desktop wrapper with the example executable and a new output directory per mode.

```powershell
& "$project/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList @(
    '-NoProfile', '-File', 'tools/windows-unicode-packets/check.ps1',
    '-Executable', $client, '-Output', $newOutput, '-Mode', 'prepared'
)
```

Use `-Mode stock` for the unchanged backend. Add `-WinitOnly` to log the incoming Win32 messages and resulting winit events in a separate run. The editable fixture checks actual draft text, model and callbacks, including before Enter, after Enter and after leaving the field. It checks same-window Tab and host focus transitions, two native windows, selection replacement, interrupted and malformed pairs, read-only state, and repeated supplementary input. The reference outputs distinguish a restored invalid NumberField draft from a missed keyboard packet.

Run `tools/windows-unicode-packets/check-paste.ps1 -Executable $client -Output $newOutput` for a real Win32 Unicode clipboard in a private window station. It sends the paste shortcut directly to the Slint window and checks one edit, a separate clipboard owner process and an unchanged interactive clipboard sequence. Use the [guarded Pinyin editor probe](windows-ime-editor-placement.md) with the same client for real Windows composition.
