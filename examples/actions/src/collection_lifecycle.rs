use super::{expect, CollectionActionBarWindow, Events, FixtureClock, ListViewRow};
use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, LogicalSize, Rgba8Pixel, SharedPixelBuffer, Timer, TimerMode,
    VecModel,
};
use std::error::Error;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant};

const VIEWPORT_BOTTOM: u32 = 282;
const REST_TOP: u32 = 218;
const COPY_X: f32 = 365.;

type Step = fn(&mut Probe) -> Result<(), Box<dyn Error>>;
const STEPS: &[(u64, Step)] = &[
    (240, Probe::start),
    (80, Probe::entry),
    (155, Probe::open),
    (78, Probe::exit),
    (150, Probe::reopen),
    (133, Probe::late_exit),
    (124, Probe::dismissed),
    (235, Probe::move_focus_outside),
    (167, Probe::click_below_viewport),
    (90, Probe::outside),
    (235, Probe::remove_origin),
    (240, Probe::fallback),
    (0, Probe::standalone),
];

struct Frame {
    top: Option<u32>,
    pixels: SharedPixelBuffer<Rgba8Pixel>,
    scale: f32,
}

impl Frame {
    fn pixel(&self, x: u32, y: u32) -> Rgba8Pixel {
        let width = self.pixels.width() as usize;
        let x = (x as f32 * self.scale).round() as usize;
        let y = (y as f32 * self.scale).round() as usize;
        self.pixels.as_slice()[y * width + x]
    }

    fn label_ink(&self) -> Vec<bool> {
        let top = self.top.expect("label has a rendered surface");
        (top + 20..top + 36)
            .flat_map(|y| (62..150).map(move |x| y < VIEWPORT_BOTTOM && self.pixel(x, y).r > 150))
            .collect()
    }
}

struct Probe {
    ui: CollectionActionBarWindow,
    events: Events,
    directory: Option<PathBuf>,
    captured: Vec<(&'static str, SharedPixelBuffer<Rgba8Pixel>, f32)>,
    all_label_ink: Vec<bool>,
    scroll_without_bar: f32,
    clock: FixtureClock,
    dismissal_started: Option<Duration>,
}

impl Probe {
    fn dispatch(&self, event: WindowEvent) {
        self.ui.window().dispatch_event(event);
    }

    fn key(&self, key: Key) {
        let text = slint::SharedString::from(char::from(key));
        self.dispatch(WindowEvent::KeyPressed { text: text.clone() });
        self.dispatch(WindowEvent::KeyReleased { text });
        update_timers_and_animations();
    }

    fn click(&self, x: f32, y: f32) {
        let position = LogicalPosition::new(x, y);
        self.dispatch(WindowEvent::PointerMoved { position });
        let button = PointerEventButton::Left;
        self.dispatch(WindowEvent::PointerPressed { position, button });
        self.dispatch(WindowEvent::PointerReleased { position, button });
        update_timers_and_animations();
    }

    fn frame(&mut self, name: &'static str) -> Result<Frame, Box<dyn Error>> {
        let window = self.ui.window();
        let mut frame = Frame {
            top: None,
            pixels: window.take_snapshot()?,
            scale: window.scale_factor(),
        };
        let surface = |y| frame.pixel(200, y).r == 41 && frame.pixel(200, y).g == 41;
        assert!(
            !(VIEWPORT_BOTTOM..VIEWPORT_BOTTOM + 48).any(&surface),
            "bar draws past its clipping viewport"
        );
        frame.top = (REST_TOP - 1..VIEWPORT_BOTTOM).find(|&y| surface(y));
        println!(
            "{name} top={:?} shown={} presented={} inset={} scroll={} label={:?} origin={} list={} after={}",
            frame.top, self.ui.get_shown(), self.ui.get_presented(), self.ui.get_inset(),
            self.ui.get_scroll_offset(), self.ui.get_label(), self.ui.get_origin_focused(),
            self.ui.get_collection_focused(), self.ui.get_after_focused()
        );
        if self.directory.is_some() {
            self.captured
                .push((name, frame.pixels.clone(), frame.scale));
        }
        Ok(frame)
    }

    fn save_frames(&self) -> Result<(), Box<dyn Error>> {
        if let Some(dir) = &self.directory {
            fs::create_dir_all(dir)?;
            for (name, pixels, scale) in &self.captured {
                let mut output = File::create(dir.join(format!("{name}.rgba")))?;
                writeln!(output, "{} {} {scale}", pixels.width(), pixels.height())?;
                output.write_all(pixels.as_bytes())?;
            }
        }
        Ok(())
    }

    fn displayed(&self, label: &str) {
        assert!(self.ui.get_presented());
        assert_eq!(self.ui.get_label(), label);
        assert_eq!(self.ui.get_inset(), 72.);
    }

    fn empty(&self) {
        assert!(!self.ui.get_shown());
        assert!(!self.ui.get_presented());
        assert!(self.ui.get_label().is_empty());
        assert_eq!(self.ui.get_inset(), 0.);
    }

    fn focus_copy(&self) {
        self.ui.invoke_focus_origin();
        self.key(Key::Tab);
        assert!(self.ui.get_collection_focused());
        self.key(Key::Tab);
        self.key(Key::Return);
        expect(&self.events, &["copy"]);
    }

    fn start(&mut self) -> Result<(), Box<dyn Error>> {
        self.empty();
        assert!(
            self.ui.get_provider_reduced_motion(),
            "the provider received reduced motion"
        );
        self.ui.invoke_scroll_last();
        self.scroll_without_bar = self.ui.get_scroll_offset();
        assert!(self.scroll_without_bar > 0.);
        assert_eq!(self.frame("absent")?.top, None);
        self.ui.invoke_focus_origin();
        self.key(Key::Space);
        assert!(self.ui.get_origin_focused());
        self.displayed("1 selected");
        expect(&self.events, &[]);
        self.frame("entry-start")?;
        Ok(())
    }

    fn entry(&mut self) -> Result<(), Box<dyn Error>> {
        let top = self.frame("entry-mid")?.top.expect("partly visible entry");
        assert!((REST_TOP + 4..VIEWPORT_BOTTOM - 4).contains(&top));
        assert!(self.ui.get_origin_focused());
        Ok(())
    }

    fn open(&mut self) -> Result<(), Box<dyn Error>> {
        assert_eq!(self.frame("one")?.top, Some(REST_TOP));
        self.ui.set_selected_count(2);
        self.displayed("2 selected");
        let two = self.frame("two")?;
        assert!(two.label_ink().iter().filter(|bit| **bit).count() > 25);
        self.ui.set_select_all(true);
        self.displayed("All selected");
        let all = self.frame("all")?;
        self.all_label_ink = all.label_ink();
        assert_ne!(two.label_ink(), self.all_label_ink);
        self.ui.invoke_scroll_first();
        self.click(200., 250.);
        expect(&self.events, &[]);
        self.focus_copy();
        self.key(Key::Escape);
        expect(&self.events, &["clear"]);
        self.displayed("All selected");
        assert!(!self.ui.get_shown());
        Ok(())
    }

    fn exit(&mut self) -> Result<(), Box<dyn Error>> {
        self.displayed("All selected");
        let frame = self.frame("exit-mid")?;
        let top = frame.top.expect("visible retained bar");
        assert!((REST_TOP + 8..VIEWPORT_BOTTOM - 30).contains(&top));
        let ink = frame.label_ink();
        let overlap = ink
            .iter()
            .zip(&self.all_label_ink)
            .filter(|(a, b)| **a && **b)
            .count();
        let original = self.all_label_ink.iter().filter(|bit| **bit).count();
        assert!(
            overlap > original * 2 / 3,
            "retained label paints the same text"
        );
        self.click(COPY_X, (top + 28) as f32);
        self.key(Key::Return);
        self.key(Key::Escape);
        self.dispatch(WindowEvent::KeyPressRepeated {
            text: slint::SharedString::from(char::from(Key::Escape)),
        });
        expect(&self.events, &["copy", "copy", "clear"]);
        let from = self.frame("reverse-from")?.top.unwrap();
        self.ui.set_selected_count(1);
        update_timers_and_animations();
        self.displayed("1 selected");
        let reversed = self.frame("reverse-start")?.top.unwrap();
        assert!(
            (REST_TOP + 12..VIEWPORT_BOTTOM - 3).contains(&reversed)
                && reversed.abs_diff(from) <= 20,
            "reversal stays between the endpoints across consecutive rendered frames"
        );
        self.key(Key::Return);
        expect(&self.events, &["copy"]);
        Ok(())
    }

    fn reopen(&mut self) -> Result<(), Box<dyn Error>> {
        self.displayed("1 selected");
        assert_eq!(self.frame("reopened")?.top, Some(REST_TOP));
        self.key(Key::Return);
        expect(&self.events, &["copy"]);
        self.ui.invoke_scroll_last();
        assert_eq!(self.ui.get_scroll_offset(), self.scroll_without_bar + 72.);
        self.dismissal_started = Some(self.clock.now());
        self.key(Key::Escape);
        expect(&self.events, &["clear"]);
        self.displayed("1 selected");
        Ok(())
    }

    fn late_exit(&mut self) -> Result<(), Box<dyn Error>> {
        self.displayed("1 selected");
        let elapsed = (self.clock.now() - self.dismissal_started.unwrap()).as_millis();
        if self.clock.sample.get().is_some() {
            assert_eq!(elapsed, 133);
        }
        assert!(
            (110..200).contains(&elapsed),
            "nominal exit sample at {elapsed} ms"
        );
        self.key(Key::Return);
        expect(&self.events, &["copy"]);
        assert!(self.frame("exit-tail")?.top.unwrap() >= VIEWPORT_BOTTOM - 28);
        println!("Copy retained keyboard focus and activated at {elapsed} ms into the exit");
        Ok(())
    }

    fn click_below_viewport(&mut self) -> Result<(), Box<dyn Error>> {
        self.displayed("1 selected");
        self.click(COPY_X, 294.);
        expect(&self.events, &[]);
        self.click(200., 230.);
        expect(&self.events, &["row-hit"]);
        self.ui.invoke_focus_after();
        Ok(())
    }

    fn dismissed(&mut self) -> Result<(), Box<dyn Error>> {
        self.empty();
        expect(&self.events, &["restore:origin"]);
        assert!(self.ui.get_origin_focused());
        assert_eq!(self.ui.get_scroll_offset(), self.scroll_without_bar);
        assert_eq!(self.frame("closed")?.top, None);
        self.key(Key::Space);
        assert!(self.ui.get_shown());
        Ok(())
    }

    fn move_focus_outside(&mut self) -> Result<(), Box<dyn Error>> {
        self.focus_copy();
        self.key(Key::Escape);
        self.key(Key::Tab);
        self.key(Key::Return);
        self.ui.invoke_focus_after();
        expect(&self.events, &["clear", "clear"]);
        self.frame("exit-outside")?;
        Ok(())
    }

    fn outside(&mut self) -> Result<(), Box<dyn Error>> {
        self.empty();
        assert!(self.ui.get_after_focused());
        expect(&self.events, &[]);
        self.ui.set_selected_count(1);
        update_timers_and_animations();
        Ok(())
    }

    fn remove_origin(&mut self) -> Result<(), Box<dyn Error>> {
        self.focus_copy();
        self.ui.set_remove_origin(true);
        self.key(Key::Escape);
        expect(&self.events, &["clear"]);
        Ok(())
    }

    fn fallback(&mut self) -> Result<(), Box<dyn Error>> {
        self.empty();
        assert!(self.ui.get_restoration_anchor_focused());
        assert!(!self.ui.get_collection_focused());
        expect(&self.events, &["restore:anchor"]);
        self.key(Key::DownArrow);
        assert!(self.ui.get_restoration_anchor_focused());
        self.key(Key::Tab);
        assert!(self.ui.get_after_focused());
        self.ui.set_remove_origin(false);
        self.ui.set_reduced_motion(true);
        assert!(self.ui.get_provider_reduced_motion());
        self.ui.invoke_focus_origin();
        self.key(Key::Space);
        self.displayed("1 selected");
        assert_eq!(self.frame("opt-out-open")?.top, Some(REST_TOP));
        self.focus_copy();
        self.key(Key::Escape);
        self.empty();
        assert!(self.ui.get_origin_focused());
        expect(&self.events, &["clear", "restore:origin"]);
        assert_eq!(self.frame("opt-out-closed")?.top, None);
        Ok(())
    }

    fn standalone(&mut self) -> Result<(), Box<dyn Error>> {
        self.ui.set_reduced_motion(false);
        self.ui.set_standalone(true);
        self.ui.invoke_focus_origin();
        self.key(Key::Space);
        assert!(self.ui.get_presented());
        assert!(self.ui.get_origin_focused());
        assert_eq!(self.ui.get_inset(), 0.);
        let frame = self.frame("standalone")?;
        assert_eq!(frame.top, Some(REST_TOP));
        assert_eq!(frame.pixel(20, 246).r, 41);
        assert_eq!(frame.pixel(403, 246).r, 41);
        assert_eq!(frame.pixel(200, VIEWPORT_BOTTOM - 9).r, 41);
        assert_ne!(frame.pixel(200, VIEWPORT_BOTTOM - 8).r, 41);
        self.key(Key::Tab);
        self.key(Key::Return);
        expect(&self.events, &["copy"]);
        self.key(Key::Escape);
        self.empty();
        expect(&self.events, &["clear", "restore:origin"]);
        assert!(self.ui.get_origin_focused());
        println!("standalone ActionBar painted an immediate 384 × 56 bar with an 8 px bottom gap");
        Ok(())
    }

    fn action_gate(&mut self) -> Result<(), Box<dyn Error>> {
        self.ui.set_standalone(false);
        self.ui.set_reduced_motion(true);
        self.ui.set_selected_count(1);
        update_timers_and_animations();
        self.ui.set_reduced_motion(false);
        self.focus_copy();

        let enter = slint::SharedString::from(char::from(Key::Return));
        self.dispatch(WindowEvent::KeyPressed {
            text: enter.clone(),
        });
        self.ui.set_actions_enabled(false);
        update_timers_and_animations();
        self.displayed("1 selected");
        assert!(self.ui.get_shown());
        assert_eq!(self.frame("blocked-shown")?.top, Some(REST_TOP));
        self.click(COPY_X, 246.);
        self.click(52., 246.);
        self.key(Key::Escape);
        self.ui.set_actions_enabled(true);
        self.dispatch(WindowEvent::KeyReleased { text: enter });
        expect(&self.events, &[]);

        self.focus_copy();
        self.key(Key::Escape);
        expect(&self.events, &["clear"]);
        let started = self.clock.now();
        self.clock
            .sample
            .set(Some(started + Duration::from_millis(80)));
        update_timers_and_animations();
        let top = self
            .frame("uncovered-exit")?
            .top
            .expect("visible retained bar");
        self.ui.set_actions_enabled(false);
        update_timers_and_animations();
        self.displayed("1 selected");
        assert!(!self.ui.get_shown());
        assert_eq!(self.frame("blocked-exit")?.top, Some(top));
        self.click(COPY_X, (top + 28) as f32);
        self.click(52., (top + 28) as f32);
        self.key(Key::Escape);
        expect(&self.events, &[]);
        self.clock
            .sample
            .set(Some(started + Duration::from_millis(201)));
        update_timers_and_animations();
        self.empty();
        expect(&self.events, &[]);
        Ok(())
    }
}

fn collection_window() -> Result<CollectionActionBarWindow, slint::PlatformError> {
    let ui = CollectionActionBarWindow::new()?;
    ui.set_rows(
        Rc::new(VecModel::from(
            (0..16)
                .map(|index| ListViewRow {
                    key: index.to_string().into(),
                    label: format!("Item {}", index + 1).into(),
                    ..Default::default()
                })
                .collect::<Vec<_>>(),
        ))
        .into(),
    );
    ui.window().set_size(LogicalSize::new(424., 344.));
    Ok(ui)
}

pub fn run_accessibility() -> Result<(), Box<dyn Error>> {
    let window = collection_window()?;
    window.set_accessibility_probe(true);
    Ok(window.run()?)
}

pub fn run_reader(directory: PathBuf, keyboard_probe: bool) -> Result<(), Box<dyn Error>> {
    let window = collection_window()?;
    window.set_accessibility_probe(true);
    window.set_keyboard_probe(keyboard_probe);
    // Keep the archived reader scenario's explicit collection-focus host policy.
    window.set_legacy_collection_fallback(!keyboard_probe);
    let events = Events::default();
    let history = events.clone();
    window.on_record(move |event| history.borrow_mut().push(event.to_string()));
    let weak = window.as_weak();
    let mut exit_started = None;
    let mut next = 0;
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(18), move || {
        let Some(ui) = weak.upgrade() else { return };
        let path = directory.join(format!("actionbar-command-{next}"));
        let Ok(command) = std::fs::read_to_string(path) else { return };
        match command.trim() {
            "focus-origin" => ui.invoke_focus_origin(),
            "open" | "reverse" => ui.invoke_reader_open(),
            "clip" => {
                ui.invoke_reader_clear();
                exit_started = Some(Instant::now());
            }
            "remove-origin" => ui.set_remove_origin(true),
            "snapshot" | "finish" => {}
            "quit" => {
                slint::quit_event_loop().expect("close the reader fixture");
                return;
            }
            _ => panic!("unknown ActionBar reader command"),
        }
        let events = events.borrow();
        let count = |name: &str| events.iter().filter(|value| *value == name).count();
        let exit_ms = exit_started.map_or(0, |start| start.elapsed().as_millis());
        let reply = format!(
            "{{\"presented\":{},\"shown\":{},\"copies\":{},\"origin\":{},\"collection\":{},\"restoreOrigin\":{},\"restoreCollection\":{},\"exitMs\":{},\"after\":{},\"focusedRow\":{},\"anchor\":{},\"restoreAnchor\":{}}}",
            ui.get_presented(), ui.get_shown(), count("copy"), ui.get_origin_focused(),
            ui.get_collection_focused(), count("restore:origin"), count("restore:collection"), exit_ms,
            ui.get_after_focused(), ui.get_focused_row(), ui.get_restoration_anchor_focused(),
            count("restore:anchor"),
        );
        let temporary = directory.join("actionbar-reply.tmp");
        std::fs::write(&temporary, reply).expect("write the reader state");
        std::fs::rename(temporary, directory.join(format!("actionbar-reply-{next}")))
            .expect("publish the reader state");
        next += 1;
    });
    Ok(window.run()?)
}

pub fn run(
    clock: FixtureClock,
    offscreen: bool,
    directory: Option<PathBuf>,
) -> Result<(), Box<dyn Error>> {
    // Freeze at the current tick so earlier action probes never observe a clock rewind.
    if offscreen {
        clock.sample.set(Some(clock.now()));
    }
    let ui = collection_window()?;
    let read_system = std::env::var_os("ACTIONBAR_SYSTEM_MOTION").is_some();
    #[cfg(not(feature = "native-preferences"))]
    if read_system {
        return Err("build the actions fixture with --features native-preferences".into());
    }
    if !read_system {
        println!("Provider test input: reduced motion snapshot");
        ui.set_system_reduced_motion(true);
    }
    #[cfg(feature = "native-preferences")]
    let _subscription = read_system.then(|| {
        let window = ui.as_weak();
        chrovelleaf::preferences::watch(move |snapshot| {
            println!("System reduced motion: {:?}", snapshot.reduced_motion);
            if let Some(window) = window.upgrade() {
                window.set_system_reduced_motion(snapshot.reduced_motion == Some(true));
            }
        })
    });
    let events = Events::default();
    let record = events.clone();
    ui.on_record(move |event| record.borrow_mut().push(event.to_string()));
    let mut probe = Probe {
        ui,
        events,
        directory,
        captured: Vec::new(),
        all_label_ink: Vec::new(),
        scroll_without_bar: 0.,
        clock,
        dismissal_started: None,
    };
    probe.ui.show()?;
    if offscreen {
        probe
            .ui
            .window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        for &(delay, step) in STEPS {
            let next = probe.clock.now() + Duration::from_millis(delay);
            probe.clock.sample.set(Some(next));
            update_timers_and_animations();
            step(&mut probe)?;
        }
        probe.save_frames()?;
        probe.action_gate()?;
        probe.ui.hide()?;
        println!("verified collection ActionBar lifecycle");
    } else {
        schedule(probe, STEPS);
        slint::run_event_loop()?;
    }
    Ok(())
}

fn schedule(mut probe: Probe, steps: &'static [(u64, Step)]) {
    if let Some((&(delay, step), rest)) = steps.split_first() {
        slint::Timer::single_shot(Duration::from_millis(delay), move || {
            step(&mut probe).expect("collection ActionBar verification step");
            schedule(probe, rest);
        });
    } else {
        probe.save_frames().expect("save the collection frames");
        println!("verified collection ActionBar lifecycle");
        slint::quit_event_loop().expect("quit the collection fixture");
    }
}
