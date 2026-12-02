# Private Wayland IME verification

The fixture runs editable ComboBox and SearchField on a private Sway seat. Slint 1.19.1 uses its Wayland-only winit backend and software renderer. A controlled input-method-v2 peer drives Sway's actual relay to the client's text-input-v3 object. Fcitx and IBus were absent from the Fedora test instance. The peer supplies fixed composition strings and a small shared-memory input popup so the test can observe the rectangle that the compositor sends to an input method. [Sway 1.11 text-input relay](https://github.com/swaywm/sway/blob/1.11/sway/input/text_input.c) · [winit 0.30.13 text input](https://docs.rs/crate/winit/0.30.13/source/src/platform_impl/linux/wayland/seat/text_input/mod.rs)

## Reproduce on Fedora 44 WSL2

From PowerShell, set `$mainCheckout` to the main checkout and use the current worktree as `$PWD`. Run the first block through the Fedora build slot. The unprivileged download and extraction place Sway and its missing dependencies in an isolated cache. The command uses Fedora's `rpm2archive` and the probe also uses `bubblewrap` and `xkbcomp`. [Fedora Sway package](https://packages.fedoraproject.org/pkgs/sway/sway/)

```powershell
$build = @'
set -euo pipefail
export RUSTUP_TOOLCHAIN=1.96.0
cache="$HOME/.cache/chrovelleaf/wayland-ime"
provision="$cache/sway"
mkdir -p "$provision/rpms" "$provision/root" "$cache/bin"
dnf download --resolve --destdir "$provision/rpms" sway
for rpm in "$provision"/rpms/*.rpm; do
    rpm2archive - <"$rpm" | tar -xzf - -C "$provision/root"
done
cargo build --locked --no-default-features --features ime-wayland \
    --manifest-path examples/menus-consumer/Cargo.toml \
    --example wayland-ime-client --example wayland-ime-peer
cp -- "$CARGO_TARGET_DIR/debug/examples/wayland-ime-client" \
      "$CARGO_TARGET_DIR/debug/examples/wayland-ime-peer" "$cache/bin/"
'@
& (Join-Path $mainCheckout tools/with-linux.ps1) -Worktree $PWD -BuildOnly -Command $build
```

Set `private` in the second block to the Fedora path to the main checkout's ignored `.project-local` directory. Use the Fedora session slot. The runner starts its own headless compositor with a private runtime directory and Wayland socket inside Bubblewrap. It clears inherited display addresses and supplies a private virtual keyboard to give Sway's seat keyboard capability. The probe sends composition via the input-method protocol and moves focus only within its own fixture. Use the session launcher without `-Desktop`.

```powershell
$run = @'
set -euo pipefail
private=/mnt/e/path/to/chrovelleaf/.project-local
cache="$HOME/.cache/chrovelleaf/wayland-ime"
mkdir -p "$private/wayland-ime"
artifacts=$(mktemp -d "$private/wayland-ime/run-XXXXXX")
timeout 45s python3 -B tools/linux/check-wayland-ime.py \
    --sway "$cache/sway/root/usr/bin/sway" \
    --client "$cache/bin/wayland-ime-client" \
    --peer "$cache/bin/wayland-ime-peer" \
    --logs "$artifacts/probe"
'@
& (Join-Path $mainCheckout tools/with-linux.ps1) -Worktree $PWD -Command $run
```

The runner checks winit event delivery and the editor state on the subsequent Slint event-loop tick. It requires window focus, Wayland frame evidence, a client cursor rectangle, an input popup rectangle and an inactive input-method state after editor blur. Each client and the controlled peer must exit successfully. State, client and peer wire logs, and compositor logs are retained under the local artifact directory.

## Observed results

On 2026-12-02, an ordinary Fedora 44 x86-64 user ran the probes on WSL2 kernel `6.6.114.1-microsoft-standard-WSL2`. The private compositor used Sway 1.11 (Fedora `1.11-3.fc44`), wlroots `0.19.3-1.fc44` and a 1280 × 720 headless Pixman output. The client used Rust 1.96.0, Slint 1.19.1, winit 0.30.13, a 580 × 320 logical-pixel window at scale 1 and `C.UTF-8`. Each configured top-level committed a shared-memory buffer and received a compositor frame callback. The client bound `zwp_text_input_manager_v3` and the peer bound `zwp_input_method_manager_v2` on the private seat.

For both editors, winit reported `Enabled` after activation, `Preedit("ni", Some((2, 2)))`, empty preedit for cancellation, then `Preedit("hao", Some((3, 3)))` and `Commit("你好")`. The editors stayed focused and their public values stayed empty during preedit and cancellation, with no edit or action callback. The commit changed each editor to `你好` with one edit and no selection, acceptance, submission or clear action. The cancellation came from the peer sending an empty preedit with no commit string.

| Field | Client text-input-v3 cursor rectangle (x, y, width, height) | Input popup rectangle relative to its surface | After blur |
| --- | --- | --- | --- |
| Selection-only ComboBox | `(58, 99, 1, 17)` → `(86, 99, 1, 17)` after commit | `(0, -17, 1, 17)` | Focus moved to the non-editor, winit reported `Disabled` and Sway deactivated the input method. The query restored the empty selected label. |
| SearchField | `(320, 193, 1, 17)` → `(348, 193, 1, 17)` after commit | `(0, -17, 1, 17)` | Focus moved to the non-editor, winit reported `Disabled` and Sway deactivated the input method. The committed text remained `你好`. |

Both clients exited with status zero after blur, as did the controlled peer. An exploratory close of the focused ComboBox with an active input popup reset the peer connection. The passing sequence moves focus and waits for deactivation before closing each client.

These observations cover composition delivery and rectangle exchange on an independent Wayland compositor inside WSL2. A desktop IME's candidate UI, physical Linux input and presentation timing, and desktop accessibility remain unmeasured. Projected WSLg uses a separate protocol and evidence record. [WSLg Wayland and XIM observations](native-ime-verification.md)
