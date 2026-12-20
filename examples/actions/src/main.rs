use slint::platform::software_renderer::{MinimalSoftwareWindow, RepaintBufferType};
use slint::platform::{
    update_timers_and_animations, Key, Platform, PointerEventButton, WindowAdapter, WindowEvent,
};
use slint::{ComponentHandle, LogicalPosition, LogicalSize, Model, SharedString, VecModel};
use std::cell::{Cell, RefCell};
use std::error::Error;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::{Duration, Instant};

slint::include_modules!();

mod collection_lifecycle;

type Events = Rc<RefCell<Vec<String>>>;

#[derive(Clone)]
struct FixtureClock {
    origin: Instant,
    sample: Rc<Cell<Option<Duration>>>,
}

impl FixtureClock {
    fn now(&self) -> Duration {
        self.sample.get().unwrap_or_else(|| self.origin.elapsed())
    }
}

struct Offscreen(FixtureClock);

impl Platform for Offscreen {
    fn duration_since_start(&self) -> Duration {
        self.0.now()
    }

    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

fn observe(ui: &ActionsWindow) -> Events {
    let events = Events::default();
    let record = events.clone();
    ui.on_record(move |event| record.borrow_mut().push(event.to_string()));
    let routes = events.clone();
    ui.on_route(move |href, target, modifiers| {
        routes.borrow_mut().push(format!(
            "route:{href}:{target}:{}{}{}{}",
            if modifiers.control { "C" } else { "" },
            if modifiers.shift { "S" } else { "" },
            if modifiers.alt { "A" } else { "" },
            if modifiers.meta { "M" } else { "" }
        ));
    });
    events
}

#[track_caller]
fn expect(events: &Events, expected: &[&str]) {
    assert_eq!(events.take(), expected);
}

struct Fixture<'a> {
    ui: &'a ActionsWindow,
    events: &'a Events,
    dir: Option<&'a Path>,
}

impl Fixture<'_> {
    fn dispatch(&self, event: WindowEvent) {
        self.ui.window().dispatch_event(event);
        update_timers_and_animations();
    }

    fn key_down(&self, key: Key) {
        self.dispatch(WindowEvent::KeyPressed {
            text: SharedString::from(char::from(key)),
        });
    }

    fn key_up(&self, key: Key) {
        self.dispatch(WindowEvent::KeyReleased {
            text: SharedString::from(char::from(key)),
        });
    }

    fn key(&self, key: Key) {
        self.key_down(key);
        self.key_up(key);
    }

    fn move_to(&self, x: f32, y: f32) {
        self.dispatch(WindowEvent::PointerMoved {
            position: LogicalPosition::new(x, y),
        });
    }

    fn pointer(&self, down: bool, x: f32, y: f32) {
        let position = LogicalPosition::new(x, y);
        let button = PointerEventButton::Left;
        self.dispatch(if down {
            WindowEvent::PointerPressed { position, button }
        } else {
            WindowEvent::PointerReleased { position, button }
        });
    }

    fn click(&self, x: f32, y: f32) {
        self.move_to(x, y);
        self.pointer(true, x, y);
        self.pointer(false, x, y);
    }

    fn snapshot(&self, name: &str) -> Result<(), Box<dyn Error>> {
        let Some(dir) = self.dir else {
            return Ok(());
        };
        let pixels = self.ui.window().take_snapshot()?;
        let mut output = File::create(dir.join(format!("{name}.rgba")))?;
        writeln!(
            output,
            "{} {} {}",
            pixels.width(),
            pixels.height(),
            self.ui.window().scale_factor()
        )?;
        output.write_all(pixels.as_bytes())?;
        Ok(())
    }

    fn verify(&self) -> Result<(), Box<dyn Error>> {
        let ui = self.ui;
        let events = self.events;
        update_timers_and_animations();
        assert_eq!(ui.get_selected_segment(), "disabled", "first registration");
        assert!(ui.get_bar_visible());
        assert!(!ui.get_stacked());
        self.dispatch(WindowEvent::PointerExited);
        self.snapshot("idle")?;

        self.move_to(55., 36.);
        assert!(ui.get_action_hovered());
        self.snapshot("hover")?;
        self.pointer(true, 55., 36.);
        assert!(ui.get_action_pressed());
        assert!(!ui.get_action_focused());
        expect(events, &[]);
        self.snapshot("down")?;
        self.move_to(90., 390.);
        assert!(!ui.get_action_pressed());
        self.pointer(false, 90., 390.);
        expect(events, &[]);

        ui.invoke_focus_action();
        self.key(Key::RightArrow);
        assert!(ui.get_action_focused());
        self.snapshot("focus")?;
        self.key_down(Key::Space);
        self.dispatch(WindowEvent::KeyPressRepeated {
            text: SharedString::from(char::from(Key::Space)),
        });
        expect(events, &[]);
        self.key_up(Key::Space);
        expect(events, &["action"]);
        self.key(Key::Return);
        expect(events, &["action"]);
        ui.set_action_enabled(false);
        self.click(55., 36.);
        expect(events, &[]);
        self.snapshot("disabled")?;
        ui.set_action_enabled(true);
        ui.set_action_pending(true);
        self.click(55., 36.);
        expect(events, &[]);
        std::thread::sleep(Duration::from_millis(1050));
        update_timers_and_animations();
        self.snapshot("pending")?;
        ui.set_action_pending(false);
        self.click(55., 36.);
        expect(events, &["action"]);
        self.click(372., 36.);
        expect(events, &["close"]);

        ui.invoke_focus_toggle();
        self.key(Key::Space);
        assert!(ui.get_pinned());
        expect(events, &["toggle:true", "toggle"]);
        ui.invoke_focus_trigger();
        self.snapshot("selected")?;
        ui.set_pinned(false);
        expect(events, &[]);

        ui.invoke_focus_link();
        self.key(Key::Space);
        expect(events, &[]);
        self.key_down(Key::Return);
        expect(events, &[]);
        self.key_up(Key::Return);
        expect(events, &["route:/route:_self:"]);
        self.key_down(Key::Control);
        self.key(Key::Return);
        self.key_up(Key::Control);
        expect(events, &["route:/route:_self:C"]);
        self.click(220., 105.);
        expect(events, &["route:/route:_self:"]);
        ui.invoke_focus_link_button();
        self.key(Key::Space);
        expect(events, &[]);
        self.key(Key::Return);
        expect(events, &["route:/button-route:_blank:"]);
        self.click(390., 105.);
        expect(events, &[]);
        self.click(490., 105.);
        expect(events, &["part"]);

        ui.invoke_focus_before_toolbar();
        self.key(Key::Tab);
        assert_eq!(ui.get_focused_tool(), "first");
        let mut toolbar_focus = vec![ui.get_focused_tool().to_string()];
        self.key(Key::RightArrow);
        assert_eq!(ui.get_focused_tool(), "last");
        toolbar_focus.push(ui.get_focused_tool().to_string());
        self.key(Key::RightArrow);
        assert_eq!(ui.get_focused_tool(), "last");
        toolbar_focus.push(ui.get_focused_tool().to_string());
        self.key(Key::Tab);
        assert!(ui.get_after_toolbar_focused());
        toolbar_focus.push("group-after".into());
        self.key_down(Key::Shift);
        self.key(Key::Tab);
        self.key_up(Key::Shift);
        assert_eq!(ui.get_focused_tool(), "last");
        toolbar_focus.push(ui.get_focused_tool().to_string());
        self.key(Key::Space);
        expect(events, &["tool:last"]);
        ui.set_rtl(true);
        update_timers_and_animations();
        self.key(Key::RightArrow);
        assert_eq!(ui.get_focused_tool(), "first");
        self.key(Key::LeftArrow);
        assert_eq!(ui.get_focused_tool(), "last");
        let toolbar_rtl = ui.get_focused_tool();
        ui.set_rtl(false);
        ui.set_vertical(true);
        update_timers_and_animations();
        self.key(Key::UpArrow);
        assert_eq!(ui.get_focused_tool(), "first");
        self.key(Key::DownArrow);
        assert_eq!(ui.get_focused_tool(), "last");
        ui.set_vertical(false);
        update_timers_and_animations();
        ui.set_tool_items(
            Rc::new(VecModel::from(vec![
                ActionItem {
                    key: "last".into(),
                    text: "Last".into(),
                    ..Default::default()
                },
                ActionItem {
                    key: "first".into(),
                    text: "First".into(),
                    ..Default::default()
                },
            ]))
            .into(),
        );
        update_timers_and_animations();
        self.key(Key::Space);
        expect(events, &["tool:last"]);
        ui.set_tool_items(
            Rc::new(VecModel::from(vec![ActionItem {
                key: "first".into(),
                text: "First".into(),
                ..Default::default()
            }]))
            .into(),
        );
        update_timers_and_animations();
        assert_ne!(ui.get_focused_tool(), "last");

        let tool_rows = |keys: &[&str], disabled: &str| {
            Rc::new(VecModel::from(
                keys.iter()
                    .map(|key| ActionItem {
                        key: (*key).into(),
                        text: (*key).into(),
                        disabled: *key == disabled,
                        ..Default::default()
                    })
                    .collect::<Vec<_>>(),
            ))
            .into()
        };
        ui.invoke_focus_before_toolbar();
        ui.set_tool_items(tool_rows(&["a", "b", "c"], ""));
        update_timers_and_animations();
        self.key(Key::Tab);
        assert_eq!(ui.get_focused_tool(), "a");
        self.key(Key::RightArrow);
        assert_eq!(ui.get_focused_tool(), "b");
        ui.set_tool_items(tool_rows(&["a", "b", "c"], "b"));
        update_timers_and_animations();
        assert_eq!(ui.get_focused_tool(), "a", "focus after disabling b");
        self.key(Key::RightArrow);
        assert_eq!(
            ui.get_focused_tool(),
            "c",
            "arrow immediately after disabling b"
        );
        self.key(Key::Space);
        expect(events, &["tool:c"]);

        ui.set_tool_items(tool_rows(&["a", "b", "c"], ""));
        update_timers_and_animations();
        self.key(Key::LeftArrow);
        assert_eq!(ui.get_focused_tool(), "b");
        ui.set_tool_items(tool_rows(&["a", "c"], ""));
        update_timers_and_animations();
        assert_eq!(ui.get_focused_tool(), "a", "focus after removing b");
        self.key(Key::RightArrow);
        assert_eq!(
            ui.get_focused_tool(),
            "c",
            "arrow immediately after removing b"
        );
        self.key(Key::Space);
        expect(events, &["tool:c"]);
        self.key(Key::Tab);
        assert!(ui.get_after_toolbar_focused());
        ui.set_tool_items(tool_rows(&["a", "b", "c"], ""));
        update_timers_and_animations();
        assert!(
            ui.get_after_toolbar_focused(),
            "a model refresh must leave outside focus alone"
        );
        let selected_filters = || {
            ui.get_filters()
                .iter()
                .map(|key| format!("filter-{key}"))
                .collect::<Vec<_>>()
                .join(",")
        };
        self.click(475., 165.);
        expect(events, &["filter:one:true"]);
        let mut filters = vec![selected_filters()];
        self.click(565., 165.);
        expect(events, &["filter:two:true"]);
        filters.push(selected_filters());
        self.click(475., 165.);
        expect(events, &["filter:one:false"]);
        filters.push(selected_filters());

        ui.invoke_focus_segments();
        self.key(Key::Tab);
        self.key(Key::RightArrow);
        assert_eq!(
            ui.get_selected_segment(),
            "disabled",
            "arrows move only focus"
        );
        self.key(Key::Space);
        assert_eq!(ui.get_selected_segment(), "many");
        let segment_events = events.take();
        assert_eq!(segment_events, ["segment:many"]);
        if let Some(dir) = self.dir {
            let mut parts = File::create(dir.join("public-parts.tsv"))?;
            writeln!(
                parts,
                "ActionButtonGroup\t{}\t{toolbar_rtl}",
                toolbar_focus.join(",")
            )?;
            writeln!(parts, "ToggleButtonGroup\t{}", filters.join("\t"))?;
            writeln!(
                parts,
                "SegmentedControlItem\t{}\t{}",
                ui.get_selected_segment(),
                segment_events.join(",")
            )?;
        }
        self.key(Key::Space);
        expect(events, &["segment:many"]);
        self.snapshot("segment")?;
        ui.set_selected_segment("few".into());
        expect(events, &[]);
        ui.set_group_width(120.);
        assert!(ui.get_stacked());
        self.snapshot("overflow")?;
        self.click(390., 275.);
        expect(events, &["route:/continue::"]);
        ui.set_group_width(240.);
        assert!(!ui.get_stacked());
        self.click(380., 230.);
        expect(events, &["button:cancel"]);

        ui.invoke_focus_trigger();
        self.key(Key::Tab);
        self.key(Key::Space);
        expect(events, &["bar:copy"]);
        self.key(Key::Escape);
        assert!(!ui.get_bar_visible());
        assert!(ui.get_trigger_focused());
        expect(events, &["clear", "restored"]);
        self.key(Key::Space);
        assert!(ui.get_bar_visible());
        ui.set_all_selected(true);
        self.snapshot("all")?;
        ui.set_trigger_present(false);
        self.click(189., 334.);
        assert!(!ui.get_bar_visible());
        assert!(
            ui.get_after_toolbar_focused(),
            "fallback after the trigger is removed"
        );
        expect(events, &["clear", "restored"]);
        println!(
            "verified action callbacks, focus, routing, selection, overflow and bar dismissal"
        );
        Ok(())
    }
}

fn configure_probe(ui: &ActionsWindow, dark: bool, offscreen: bool) {
    ui.set_dark(dark);
    ui.set_probe(true);
    if offscreen {
        ui.window()
            .dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 2.0 });
        ui.window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
    }
    ui.window().set_size(LogicalSize::new(710., 395.));
}

fn main() -> Result<(), Box<dyn Error>> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    if args == ["--collection-accessibility"] {
        return collection_lifecycle::run_accessibility();
    }
    if let [flag, directory] = args.as_slice() {
        if flag == "--collection-reader" {
            return collection_lifecycle::run_reader(directory.into(), false);
        }
        if flag == "--collection-restoration-keys" {
            return collection_lifecycle::run_reader(directory.into(), true);
        }
    }
    let self_test = args == ["--self-test"];
    let collection_offscreen = args
        .first()
        .is_some_and(|arg| arg == "--collection-offscreen");
    let offscreen =
        self_test || collection_offscreen || args.first().is_some_and(|arg| arg == "--offscreen");
    let clock = FixtureClock {
        origin: Instant::now(),
        sample: Rc::default(),
    };
    if offscreen {
        slint::platform::set_platform(Box::new(Offscreen(clock.clone())))?;
    }
    if self_test {
        for dark in [false, true] {
            let ui = ActionsWindow::new()?;
            let events = observe(&ui);
            configure_probe(&ui, dark, true);
            ui.show()?;
            Fixture {
                ui: &ui,
                events: &events,
                dir: None,
            }
            .verify()?;
            ui.hide()?;
        }
        return collection_lifecycle::run(clock, true, None);
    }
    if let [flag, directory] = args.as_slice() {
        if matches!(
            flag.as_str(),
            "--collection-lifecycle" | "--collection-offscreen"
        ) {
            return collection_lifecycle::run(clock, collection_offscreen, Some(directory.into()));
        }
    }
    let ui = ActionsWindow::new()?;
    let events = observe(&ui);
    if let [flag, scheme, directory] = args.as_slice() {
        if !(offscreen || flag == "--verify") || !matches!(scheme.as_str(), "light" | "dark") {
            return Err(
                "usage: chrovelleaf-actions [--verify|--offscreen light|dark directory]".into(),
            );
        }
        let dir = PathBuf::from(directory);
        fs::create_dir_all(&dir)?;
        configure_probe(&ui, scheme == "dark", offscreen);
        if offscreen {
            ui.show()?;
            return Fixture {
                ui: &ui,
                events: &events,
                dir: Some(&dir),
            }
            .verify();
        }
        let handle = ui.as_weak();
        slint::Timer::single_shot(Duration::from_millis(240), move || {
            let ui = handle.unwrap();
            Fixture {
                ui: &ui,
                events: &events,
                dir: Some(&dir),
            }
            .verify()
            .expect("action fixture failed");
            slint::quit_event_loop().expect("quit the action fixture");
        });
    } else if args.is_empty()
        || args == ["--accessibility"]
        || matches!(args.as_slice(), [flag, scheme] if flag == "--palette-accessibility" && matches!(scheme.as_str(), "light" | "dark"))
    {
        ui.set_probe(!args.is_empty());
        if let [_, scheme] = args.as_slice() {
            let dark = scheme == "dark";
            ui.set_dark(dark);
            ui.invoke_apply_probe_palette(dark);
        }
        let timer = slint::Timer::default();
        timer.start(
            slint::TimerMode::Repeated,
            Duration::from_millis(250),
            move || {
                for event in events.take() {
                    println!("{event}");
                }
            },
        );
        return Ok(ui.run()?);
    } else {
        return Err(
            "usage: chrovelleaf-actions [--accessibility | --palette-accessibility light|dark | --self-test | --verify/--offscreen light|dark directory | --collection-lifecycle/--collection-offscreen directory]".into(),
        );
    }
    Ok(ui.run()?)
}
