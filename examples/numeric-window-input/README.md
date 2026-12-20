# NumberField window input in a downstream application

This example defines its own Slint `AppWindow` and imports `NumberField` from `@chrovelleaf`. Two windows independently display input modality and repeat behavior. Click either field or Tab to it and use Up or Down. F6 increments the current window's host shortcut counter. The host handles F6 in the same callback that observes input for NumberField.

Run from the Chrovelleaf checkout.

```sh
cargo run --locked --manifest-path examples/numeric-window-input/Cargo.toml --features window-input
```

On Linux select one backend with `--no-default-features --features wayland,window-input` or `--no-default-features --features x11,window-input`. Omit `window-input` for the local-only field behavior. Add `-- --smoke` to exit automatically after six seconds. The Windows integration probe uses `--trace <file>` to observe each window's state and host or value callbacks.

## Add the observer to your window

Enable `numeric-window-input` on your runtime Chrovelleaf dependency. Keep one `WindowInput` per window. In your existing `on_winit_window_event` callback, update the bindings before Slint handles the event.

1. Call `input.observe(window, event)`. When it returns a snapshot, apply its three fields and set `pointer-restore-generation` from `input.pointer_restore_generation()`. The [Rust example](src/main.rs) shows both steps. On Linux this lets the editor distinguish a parked pointer returning with the window from a later hover.
2. Set the window's `stepper-key-replayed` input to `input.stepper_key_replayed()` **on every event**, even when the state did not change. Pass it to each [NumberField](ui/main.slint). This keeps a held Space or Enter from restarting on X11 window restoration.
3. For retained outlines after editor blur, call `input.observe_retained_outline(window, event, allowed)` on every event. Pass `false` for your shortcuts and inline overlays. This example excludes both edges of F6. Forward each `Some(visible)` synchronously to `field.set-retained-focus-outline(visible)`.
4. To resume Tab after disabling the focused editor, keep one `NumberFieldTabOrigin` per window. Forward each field's `remember-tab-origin` callback before the editor clears focus. In the window handler, call `input.resume_numberfield_tab(window, event, allowed, &origin, || app.get_focus_generation())`. Return `EventResult::PreventDefault` on a handled press. [Host wiring and measured results](../../docs/numberfield-stock-tab.md)
5. Handle your shortcuts and propagate other events. The stepper itself handles confirmed replays, so other controls can use those keys normally.

The surrounding buttons publish accepted focus automatically. If you use a custom sibling, call `origin.clear()` and `field.clear-retained-focus-paint()` from its [accepted focus callback](../../docs/numbers-contract.md#stock-host-input-after-implicit-blur) before redirecting or clearing focus. A blank mouse press should hide only the outline and leave the border alone.

See the [contract and stock focus reset](../../docs/numbers-contract.md#winit-integration-in-a-downstream-application).
