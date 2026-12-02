# Linux AT-SPI verification

The Linux probe creates a private session bus, starts the system's AT-SPI service on it, and enables accessibility for that session. The client connects to the selected graphical display. The probe reads the accessible tree for its own child PID and checks the expected role, name, count and states twice. For the enabled Button it invokes the accessible action and waits for the application to expose the updated activation count.

## Reproduce

Use a Fedora 44 graphical environment with the [native client dependencies](linux-wslg.md) and install the system accessibility bindings.

```sh
sudo dnf install dbus-daemon at-spi2-core python3-gobject
```

Run in a checkout with the WSLg display variables set. Use a Cargo target directory dedicated to this run if other worktrees are building the same example.

```bash
set -e
export CARGO_TARGET_DIR="$HOME/.cache/chrovelleaf/atspi"
for protocol in wayland x11; do
  cargo build --locked --manifest-path examples/consumer/Cargo.toml --bins \
    --example divider-matrix --no-default-features --features "$protocol"
  client="$CARGO_TARGET_DIR/debug/chrovelleaf-consumer"
  divider="$CARGO_TARGET_DIR/debug/examples/divider-matrix"
  py=/usr/bin/python3
  probe=tools/linux/atspi.py
  rules=tools/linux/atspi
  "$py" "$probe" "$protocol" "$rules/divider.json" -- "$divider" --probe-frameless
  "$py" "$probe" --activate "Reference button" --result "Activations: 1" \
    "$protocol" "$rules/button-enabled.json" -- "$client" --interactive --enabled --frameless
  for state in pending disabled; do
    "$py" "$probe" "$protocol" "$rules/button-unavailable.json" \
      -- "$client" --interactive "--$state" --frameless
  done
done
```

The session bus activates only the accessibility service. Each invocation uses temporary owner-only runtime storage and memory-backed settings. AccessKit receives the private AT-SPI bus address. The process receives either DISPLAY or WAYLAND_DISPLAY. Compare the [transport smoke checks](linux-wslg.md) for protocol socket and frame evidence. Use the system Python whose GI bindings match the installed AT-SPI library.

## Observations

On December 2, 2026 the Fedora 44 WSL2 host ran the real winit/software clients against WSLg Wayland and XWayland with AT-SPI 2.60.6. The frameless fixture avoids the observed WSLg Wayland disconnect with decorated test windows. Each protocol produced the following results.

| Fixture | AT-SPI observation |
| --- | --- |
| Divider matrix | Two named buttons surrounded the dividers. The stock tree contained 48 unknown nodes and zero separator nodes. Stock Slint 1.19.1 has an orientation property but lacks the separator role. See the [opt-in overlay's native observations](native-semantics.md). |
| Enabled Button | One node named “Reference button” had the button role, enabled, sensitive and focusable states. Its accessible action changed the application's “Activations: 0” label to “Activations: 1”. |
| Pending Button | The named button remained present without enabled or sensitive. |
| Disabled Button | The named button remained present without enabled or sensitive. The adapter still listed focusable. |

These observations record programmatic AT-SPI behavior. Screen-reader speech, braille output, physical keyboards and native Linux desktop configurations require separate observations.
