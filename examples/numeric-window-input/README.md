# NumberField window input in a downstream application

This example defines its own Slint `AppWindow` and imports `NumberField` from `@chrovelleaf`. Two windows independently display input modality and repeat behavior. Click either field or Tab to it and use Up or Down. F6 increments the current window's host shortcut counter. The host handles F6 in the same callback that observes input for NumberField.

Run from the Chrovelleaf checkout.

```sh
cargo run --locked --manifest-path examples/numeric-window-input/Cargo.toml --features window-input
```

On Linux select one backend with `--no-default-features --features wayland,window-input` or `--no-default-features --features x11,window-input`. Omit `window-input` for the local-only field behavior. Add `-- --smoke` to exit automatically after six seconds. The Windows integration probe uses `--trace <file>` to observe each window's state and host or value callbacks.

For an existing application, enable `numeric-window-input` on its runtime Chrovelleaf dependency and keep its Slint compiler setup. Use the `WindowInput` instance in the existing `WinitWindowAccessor::on_winit_window_event` callback. The example's `apply` function shows how to map the three Rust fields into the existing Slint inputs. [Contract and stock focus reset](../../docs/numbers-contract.md#winit-integration-in-a-downstream-application)
