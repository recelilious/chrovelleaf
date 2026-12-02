// SPDX-License-Identifier: Apache-2.0

use std::time::Duration;

use i_slint_backend_testing::{AccessibleRole, ElementHandle};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Timer};

// Track the macro's debug-info setting in Cargo's fingerprints.
const _: Option<&str> = option_env!("SLINT_EMIT_DEBUG_INFO");

slint::slint! {
    #[edition = "1.19"]
    import { Pressable } from "../../ui/internal/pressable.slint";

    export component PressTrace inherits Window {
        title: "Chrovelleaf Pressable trace";
        width: 320px;
        height: 200px;
        in property <bool> enabled: true;
        in property <bool> pending;
        out property <bool> pressed: subject.pressed;
        out property <bool> hovered: subject.hovered;
        out property <bool> focus-visible: subject.focus-visible;
        out property <bool> before-focused: before.has-focus;
        out property <bool> after-focused: after.has-focus;
        out property <int> activations;
        out property <bool> released-at-activation: true;
        public function focus-before() { before.focus(); }
        public function focus-subject() { subject.focus(); }
        public function focus-after() { after.focus(); }
        public function reset-activations() { root.activations = 0; }

        before := FocusScope { x: 36px; y: 12px; width: 160px; height: 24px; }
        Text { x: 36px; y: 12px; text: "Before"; }

        Rectangle {
            x: 36px;
            y: 56px;
            width: 160px;
            height: 32px;
            background: subject.pressed ? #b6c7fc : subject.hovered ? #e6ecff : #f0f2fa;
            border-color: subject.focus-visible ? #2538a7 : transparent;
            border-width: 2px;
            Text {
                x: 12px;
                vertical-alignment: center;
                text: "Reference button (" + root.activations + ")";
                accessible-role: none;
            }
            subject := Pressable {
                width: 100%;
                height: 100%;
                enabled: root.enabled;
                pending: root.pending;
                accessible-name: "Reference button";
                activated => {
                    root.released-at-activation = !self.pressed;
                    root.activations += 1;
                }
            }
        }

        after := FocusScope { x: 36px; y: 110px; width: 160px; height: 24px; }
        Text { x: 36px; y: 110px; text: "After"; }
        Text { x: 36px; y: 144px; text: "Activations: " + root.activations; }
    }
}

const INSIDE: LogicalPosition = LogicalPosition::new(120., 72.);
const OUTSIDE: LogicalPosition = LogicalPosition::new(245., 125.);

fn expect(
    app: &PressTrace,
    step: &str,
    pressed: bool,
    hovered: bool,
    ring: bool,
    activations: i32,
) {
    let actual = (
        app.get_pressed(),
        app.get_hovered(),
        app.get_focus_visible(),
        app.get_activations(),
    );
    assert_eq!(actual, (pressed, hovered, ring, activations), "{step}");
    assert!(app.get_released_at_activation(), "{step}");
    println!("{step}\t{pressed}\t{hovered}\t{ring}\t{activations}");
}

fn trace(app: &PressTrace) {
    let flush = slint::platform::update_timers_and_animations;
    let send = |event| {
        flush();
        app.window().dispatch_event(event);
    };
    let move_to = |position| send(WindowEvent::PointerMoved { position });
    let down = |position, button| send(WindowEvent::PointerPressed { position, button });
    let up = |position, button| send(WindowEvent::PointerReleased { position, button });
    let key_down = |key: Key| send(WindowEvent::KeyPressed { text: key.into() });
    let key_up = |key: Key| send(WindowEvent::KeyReleased { text: key.into() });
    let repeat = |key: Key| send(WindowEvent::KeyPressRepeated { text: key.into() });
    let tab = || {
        key_down(Key::Tab);
        key_up(Key::Tab);
    };
    let shift_tab = || {
        key_down(Key::Shift);
        tab();
        key_up(Key::Shift);
    };
    let left = PointerEventButton::Left;
    let right = PointerEventButton::Right;
    let mut buttons = ElementHandle::find_by_accessible_label(app, "Reference button");
    let subject = buttons.next().expect("one accessible button");
    assert!(buttons.next().is_none());
    assert_eq!(subject.accessible_role(), Some(AccessibleRole::Button));

    app.invoke_focus_before();
    expect(app, "idle", false, false, false, 0);
    move_to(INSIDE);
    expect(app, "hover", false, true, false, 0);
    down(INSIDE, left);
    expect(app, "mouse-down", true, true, false, 0);
    up(INSIDE, left);
    expect(app, "mouse-up-inside", false, true, false, 1);

    down(INSIDE, left);
    move_to(OUTSIDE);
    expect(app, "drag-exit", false, false, false, 1);
    up(OUTSIDE, left);
    expect(app, "drag-up-outside", false, false, false, 1);

    move_to(INSIDE);
    down(INSIDE, left);
    move_to(OUTSIDE);
    move_to(INSIDE);
    expect(app, "drag-reentry", true, true, false, 1);
    up(INSIDE, left);
    expect(app, "drag-reentry-up", false, true, false, 2);

    down(INSIDE, right);
    up(INSIDE, right);
    expect(app, "secondary-click", false, true, false, 2);
    down(INSIDE, left);
    down(INSIDE, right);
    up(INSIDE, right);
    expect(app, "secondary-during-primary", true, true, false, 2);
    up(INSIDE, left);
    expect(app, "primary-after-secondary", false, true, false, 3);

    down(INSIDE, left);
    send(WindowEvent::PointerExited);
    expect(app, "pointer-cancel", false, false, false, 3);
    move_to(INSIDE);
    up(INSIDE, left);
    expect(app, "pointer-cancel-up", false, true, false, 3);
    move_to(OUTSIDE);

    shift_tab();
    assert!(app.get_before_focused());
    expect(app, "shift-tab-before", false, false, false, 3);
    tab();
    expect(app, "tab-focus", false, false, true, 3);
    key_down(Key::Space);
    expect(app, "space-down", true, false, true, 3);
    repeat(Key::Space);
    expect(app, "space-repeat", true, false, true, 3);
    key_up(Key::Space);
    expect(app, "space-up", false, false, true, 4);
    key_down(Key::Return);
    expect(app, "enter-down", true, false, true, 4);
    key_up(Key::Space);
    expect(app, "other-key-up", true, false, true, 4);
    repeat(Key::Return);
    key_up(Key::Return);
    expect(app, "enter-up", false, false, true, 5);

    key_down(Key::Space);
    tab();
    assert!(app.get_after_focused());
    expect(app, "tab-after", false, false, false, 5);
    app.invoke_focus_subject();
    repeat(Key::Space);
    key_up(Key::Space);
    expect(app, "blur-repeat-up", false, false, true, 5);
    key_down(Key::Space);
    send(WindowEvent::WindowActiveChanged(false));
    expect(app, "window-deactivated", false, false, false, 5);
    send(WindowEvent::WindowActiveChanged(true));
    key_up(Key::Space);
    expect(app, "window-reactivated-up", false, false, true, 5);

    app.set_pending(true);
    expect(app, "pending-start", false, false, true, 5);
    key_down(Key::Space);
    key_up(Key::Space);
    key_down(Key::Return);
    key_up(Key::Return);
    subject.invoke_accessible_default_action();
    expect(app, "pending-use", false, false, true, 5);
    tab();
    assert!(app.get_after_focused());
    shift_tab();
    expect(app, "pending-tab-focus", false, false, true, 5);
    move_to(INSIDE);
    down(INSIDE, left);
    up(INSIDE, left);
    expect(app, "pending-pointer", false, false, false, 5);
    app.set_pending(false);
    expect(app, "hover-after-pending-clears", false, false, false, 5);
    move_to(OUTSIDE);
    move_to(INSIDE);
    subject.invoke_accessible_default_action();
    expect(app, "accessibility-activate", false, true, false, 6);

    down(INSIDE, left);
    expect(app, "disable-down", true, true, false, 6);
    app.set_enabled(false);
    expect(app, "disable-while-pressed", false, false, false, 6);
    up(INSIDE, left);
    subject.invoke_accessible_default_action();
    expect(app, "disable-up", false, false, false, 6);
    app.invoke_focus_before();
    tab();
    assert!(app.get_after_focused());
    app.set_enabled(true);
    up(INSIDE, left);
    assert_eq!(app.get_activations(), 6);

    down(INSIDE, left);
    app.set_enabled(false);
    flush();
    app.set_enabled(true);
    up(INSIDE, left);
    expect(app, "disable-cleared-before-up", false, false, false, 6);

    down(INSIDE, left);
    down(INSIDE, right);
    up(INSIDE, right);
    move_to(OUTSIDE);
    up(OUTSIDE, left);
    move_to(INSIDE);
    expect(
        app,
        "hover-after-secondary-and-outside-release",
        false,
        true,
        false,
        6,
    );
    down(INSIDE, left);
    subject.invoke_accessible_default_action();
    up(INSIDE, left);
    expect(app, "accessibility-during-press", false, true, false, 7);

    for (input, name) in [
        (Some(Key::Space), "space"),
        (Some(Key::Return), "enter"),
        (None, "pointer"),
    ] {
        let press = || match input {
            Some(key) => key_down(key),
            None => {
                move_to(INSIDE);
                down(INSIDE, left);
            }
        };
        let release = || match input {
            Some(key) => key_up(key),
            None => up(INSIDE, left),
        };
        let extra_scenarios: &[&str] = if input.is_some() {
            &["start-pending-repeat-after-clear"]
        } else {
            &["cancel-before-release", "clear-immediately-after-release"]
        };
        for scenario in [
            "release-while-pending",
            "clear-before-release",
            "start-pending-clear-before-release",
            "blur-before-release",
            "disable-before-release",
        ]
        .into_iter()
        .chain(extra_scenarios.iter().copied())
        {
            app.set_enabled(true);
            app.set_pending(false);
            move_to(OUTSIDE);
            app.invoke_focus_before();
            app.invoke_focus_subject();
            app.invoke_reset_activations();

            let starts_pending = scenario.starts_with("start-pending-");
            let snapshot = |state: &str, pressed, hovered, ring, count| {
                expect(
                    app,
                    &format!("{name}/{scenario}/{state}"),
                    pressed,
                    hovered,
                    ring,
                    count,
                );
            };
            if !starts_pending {
                press();
                snapshot("armed", true, input.is_none(), input.is_some(), 0);
            }
            app.set_pending(true);
            flush();
            if starts_pending {
                press();
            }
            snapshot("pending", false, false, input.is_some(), 0);

            if starts_pending || scenario == "clear-before-release" {
                app.set_pending(false);
                if scenario == "start-pending-repeat-after-clear" {
                    repeat(input.expect("the repeat case uses a key"));
                }
                snapshot("cleared", !starts_pending, false, input.is_some(), 0);
            } else if scenario == "blur-before-release" {
                app.invoke_focus_after();
                assert!(app.get_after_focused());
            } else if scenario == "disable-before-release" {
                app.set_enabled(false);
            } else if scenario == "cancel-before-release" {
                send(WindowEvent::PointerExited);
            }

            release();
            if scenario == "clear-immediately-after-release" {
                app.set_pending(false);
            }
            let count = match scenario {
                "clear-before-release" => 1,
                "release-while-pending" => i32::from(input.is_some()),
                _ => i32::from(starts_pending && input == Some(Key::Space)),
            };
            let ring = input.is_some()
                && !matches!(scenario, "blur-before-release" | "disable-before-release");
            snapshot("released", false, false, ring, count);
            if scenario == "release-while-pending" {
                app.set_pending(false);
                snapshot("cleared-after-release", false, false, ring, count);
            }
        }
    }
}

fn main() -> Result<(), slint::PlatformError> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--headless") {
        i_slint_backend_testing::init_no_event_loop();
        trace(&PressTrace::new()?);
        return Ok(());
    }

    let app = PressTrace::new()?;
    if args.iter().any(|arg| arg == "--interactive") {
        app.set_pending(args.iter().any(|arg| arg == "--pending"));
        app.set_enabled(!args.iter().any(|arg| arg == "--disabled"));
        return app.run();
    }
    app.show()?;
    let weak = app.as_weak();
    Timer::single_shot(Duration::from_millis(300), move || {
        slint::invoke_from_event_loop(move || {
            let app = weak.unwrap();
            println!("window-scale\t{}", app.window().scale_factor());
            trace(&app);
            slint::quit_event_loop().expect("quit the trace event loop");
        })
        .expect("schedule the trace outside of the timer callback");
    });
    slint::run_event_loop()
}
