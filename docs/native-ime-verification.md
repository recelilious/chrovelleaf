# Native input methods in ComboBox

This verification extends [the menu contract](menus-contract.md), [menu results](menus-verification.md) and [text-field results](text-fields-verification.md) for [issue #93](https://github.com/recelilious/chrovelleaf/issues/93). It uses the integrated external menu consumer and keeps the default application input backend and library API.

## Pinned reference and directed tests

S2 1.8.2 delegates the editor in `src/ComboBox.tsx` to React Aria Components. In locked React Aria 3.53.1, `dist/private/combobox/useComboBox.mjs` registers the popup shortcuts and `dist/private/interactions/useKeyboard.mjs` skips them when `nativeEvent.isComposing` is true. The 141.0.7390.37 Chromium fixture dispatched DOM Up, Down, Enter and Escape events with `isComposing: true` while Apple was active. Across four light/dark and fine/coarse profiles, the expanded popup, active option, editor focus and value `a` remained stable. No selection callback ran. These are synthetic DOM events.

The offscreen Slint fixture set the host `composing` property and dispatched the four keys to its own window. The open popup, virtual option focus, query, editor focus and callback counts remained stable. The subsequent ordinary Down and Enter committed Maple. This covers all four profiles using directed Slint events. The native desktop probe leaves the host `composing` property unset and records actual winit keyboard and IME events before allowing Slint to process them.

## Windows Microsoft Pinyin

Windows 11 build 26200, Slint 1.19.1, winit 0.30.13, software renderer, 640 × 470 logical pixels, scale 1, Arial for the Latin editor text. The probe used `WM_INPUTLANGCHANGEREQUEST` on the fixture HWND to select the loaded zh-CN layout `08040804`. It sent Win32 `SendInput` keystrokes while the fixture owned the foreground. No text or preedit was injected through Slint.

| Step | Observed result |
| --- | --- |
| Down before composing | Opened the ComboBox and highlighted Granite. Keyboard focus stayed in the editor. |
| Type `nihao` | winit reported preedit `ni'hao`. Windows displayed a Pinyin candidate strip above the ComboBox list. The committed query stayed empty. |
| Down and Up while composing | winit reported the presses as `Process` and the releases as arrows. The captured Pinyin highlight moved from `你好` to `你号`, then back to `你好`. Granite remained the active ComboBox option. No application edit, acceptance or selection occurred. |
| Press `1` | Microsoft Pinyin committed `你好` to the query, emitting one edit with zero ComboBox accepts or selections. Focus and the ComboBox popup stayed open. |
| Highlight Granite again, type `shijie` and press Escape | winit reported `shi'jie`, then empty preedit and an empty commit. The query stayed empty and the popup, Granite highlight and focus were preserved, with zero edit, acceptance or selection events for cancellation. |
| Type `nihao` and press Enter | Microsoft Pinyin committed raw `nihao` with one edit. No ComboBox option was selected or accepted. The popup and editor focus stayed in place. |
| Press Escape with no preedit, then move focus away and back | Escape closed the ComboBox, restored the empty query and retained editor focus. UI Automation moved focus to Autocomplete and back to the ComboBox. |

The empty editor's UI Automation bounds were `(779, 406)–(925, 438)` in physical screen pixels. The leading edge and vertical center put the insertion estimate at `(779, 422)`. In the captured Windows frame the visible candidate strip began at approximately `(780, 431)`, an offset of about `(1, 9)` pixels. The strip extended past the fixture's right edge, so this measures its visible upper-left corner. `ImmGetCandidateWindow` did not return an anchor and the UI Automation candidate lookup returned no rectangle in this run. The position and candidate highlight come from the screen captures. The run restored the fixture layout and prior foreground window. The original foreground thread's layout and the clipboard sequence were unchanged.

The same script also passed against a fresh build of the integrated SearchField fixture. UI Automation exposed `ni'hao` while the application query remained empty. The first candidate committed `你好` with one edit and Escape canceled a separate `shi'jie` sequence without an edit. Focus returned from Notes to Search. [Text-field reproduction](text-fields-verification.md)

### Reproduce on Windows

Run from the checkout under test in PowerShell 7 with Microsoft Pinyin already enabled. Put captures and traces under the main checkout's ignored `.project-local` directory.

```powershell
$project = 'E:/Dev/chrovelleaf'
$local = "$project/.project-local/native-ime"
$env:CARGO_TARGET_DIR = "$project/.project-local/cargo-target"
New-Item -ItemType Directory -Force $local | Out-Null
cargo build -j2 --locked --manifest-path examples/menus-consumer/Cargo.toml --features ime-winit-trace
$fixture = "$local/menus-ime-fixture.exe"
Copy-Item -LiteralPath "$env:CARGO_TARGET_DIR/debug/chrovelleaf-menus-consumer.exe" -Destination $fixture
& $fixture "$local/offscreen" --offscreen
& "$project/tools/with-desktop.ps1" -Program (Get-Command pwsh).Source -ArgumentList @(
    '-NoProfile', '-File', 'tools/check-text-fields-ime.ps1', '-Fixture', $fixture,
    '-Output', "$local/combo-pinyin.json", '-ComboBox'
)
node reference/menus.mjs "$project/reference" "$local/browser"
```

The first command using the fixture runs the window-directed checks. The desktop command runs the OS-level IME sequence. The JSON report, winit event trace and fixture-only captures are local artifacts.

## Fedora WSLg Wayland protocol

The Wayland-only consumer connected to WSLg `wayland-0` in a private D-Bus session. At scale 1 the frameless window acknowledged `xdg_surface` configuration, attached a shared-memory buffer and reported focus in the ComboBox editor. The wire trace and a separate registry query both showed `zwp_text_input_manager_v1` and `zwp_input_method_v1`. Winit 0.30.13 requires the absent `zwp_text_input_manager_v3` to receive preedit and commits and to send cursor rectangles. The client made no text-input bind. No Wayland preedit, commit or candidate position was observable on this host. The fixture uses a Wayland-only Slint build because Slint 1.19.1 prefers X11 on WSL when both backends are compiled. [Pinned winit Wayland text-input source](https://docs.rs/crate/winit/0.30.13/source/src/platform_impl/linux/wayland/seat/text_input/mod.rs) · [Pinned Slint event-loop source](https://docs.rs/crate/i-slint-backend-winit/1.19.1/source/lib.rs)

## Fedora WSLg X11 protocol

The pinned winit X11 backend opens an XIM context through `XOpenIM`, prefers the preedit-callback style, and reads commits through `Xutf8LookupString`. A generic text edit or successful XWayland launch does not establish that XIM delivered preedit or commit events. [Pinned winit X11 input-method source](https://docs.rs/crate/winit/0.30.13/source/src/platform_impl/linux/x11/ime/input_method.rs)

On Fedora 44 with WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`, the ordinary Fedora user found the `XIM_SERVERS` property absent on WSLg XWayland display `:0`. IBus and Fcitx were absent from the local package inventory. The test ran a temporary `@server=chrovelleaf-probe` XIM service through a private D-Bus session. Only the owned fixture used `XMODIFIERS=@im=chrovelleaf-probe`. The runner verified the window PID and `IsViewable` state and checked X11 focus before sending each key to its XID. The successful run used `xdotool key --window`, which directed X11 key events through the server. XTEST keys failed to reach the winit client on this XWayland host. Closing the test removed the temporary XIM registration and restored the originally absent property.

The fixture opened the native list and highlighted Granite. The test service sent preedit `ni`, canceled it on Escape, then sent another preedit and committed `你好` on Enter. The first preedit and cancellation preserved the empty query, Granite highlight and focused editor. The commit resulted in one edit, zero accepts and zero selections, with the popup and editor focus preserved. The winit trace included `Preedit("ni", Some((2, 2)))`, empty preedit for cancellation and `Commit("你好")`. The XIM server saw preedit-callback style `0x402` and caret spots `(433, 45)` before input and `(461, 45)` after the commit, in client coordinates. The same composition, cancellation and commit assertions also passed with XTEST on an isolated Xvfb 21.1.26 server in the Fedora distro. Both are protocol tests with a small test service. Linux candidate rendering with a desktop input method, macOS and physical Linux desktops remain untested.

### Reproduce on Fedora WSLg

Build before taking the desktop lock. Run from the checkout under test with `xdotool`, `xdpyinfo`, `xwininfo`, `xprop`, `dbus-run-session`, Python 3, GCC and XCB development headers available. The XIM server uses xcb-imdkit 1.0.9 and xcb-util 0.4.1. The verified host extracted these Fedora RPM libraries and headers into an ignored test-only sysroot. With installed development packages, omit `NATIVE_IME_SYSROOT` and the runner uses `pkg-config`. [Fedora xcb-imdkit package](https://packages.fedoraproject.org/pkgs/xcb-imdkit/xcb-imdkit/) · [Fedora xcb-util package](https://packages.fedoraproject.org/pkgs/xcb-util/xcb-util/)

```powershell
$linux = 'E:/Dev/chrovelleaf/tools/with-linux.ps1'
$artifacts = '/mnt/e/Dev/chrovelleaf/.project-local/native-ime'
& $linux -Worktree $PWD.Path -Command "mkdir -p '$artifacts' && bash tools/check-native-ime-wslg.sh build-wayland '$artifacts' && bash tools/check-native-ime-wslg.sh build-x11 '$artifacts'"
& $linux -Worktree $PWD.Path -Desktop -Command "bash tools/check-native-ime-wslg.sh wayland '$artifacts'"
& $linux -Worktree $PWD.Path -Desktop -Command "NATIVE_IME_SYSROOT='$artifacts/xim-rpm' bash tools/check-native-ime-wslg.sh xwayland '$artifacts'"
```

See the [private Sway text-input-v3 verification](wayland-ime-verification.md) for the controlled Wayland composition run.
