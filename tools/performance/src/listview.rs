use std::cell::{Cell, RefCell};
use std::error::Error;
use std::rc::Rc;
use std::time::{Duration, Instant};

use chrovelleaf::collection::{
    Collection as Controller, Direction, Input, Mode, Model, Modifiers, Options, Row,
};
use serde::Serialize;
use serde_json::{json, Value};
use slint::winit_030::winit::event::WindowEvent;
use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use slint::winit_030::winit::window::WindowLevel;
use slint::winit_030::{EventResult, WinitWindowAccessor};
use slint::{ComponentHandle, Model as SlintModel, Timer};

use crate::{
    metrics::summary, Collection, CollectionIntent, ListViewProbeWindow, ListViewRow, WARMUP,
};

#[cfg(windows)]
use crate::windows::ProcessSnapshot;
#[cfg(target_os = "linux")]
mod linux_process;
#[cfg(target_os = "linux")]
use linux_process::ProcessSnapshot;
#[cfg(windows)]
mod win_input;

const MATERIALIZED_LIMIT: usize = 1024;
const MAX_MARKER_ID: usize = 4095;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Workload {
    Idle,
    Scroll,
    End,
}

#[derive(Clone, Copy)]
struct Config {
    workload: Workload,
    rows: usize,
    samples: u8,
    interval: Duration,
    idle_duration: Duration,
}

impl Config {
    fn parse(mut args: impl Iterator<Item = String>) -> Result<Self, Box<dyn Error>> {
        let workload = match args.next().as_deref() {
            Some("scroll") => Workload::Scroll,
            Some("end") => Workload::End,
            Some("idle") => Workload::Idle,
            _ => return Err("usage: listview {scroll|end} ROWS [EVENTS] [INTERVAL_MS], or listview idle ROWS [SECONDS]".into()),
        };
        let rows = args.next().ok_or("missing row count")?.parse()?;
        let mut config = Self {
            workload,
            rows,
            samples: 0,
            interval: Duration::ZERO,
            idle_duration: Duration::ZERO,
        };
        if workload == Workload::Idle {
            let seconds = args.next().map_or(Ok(10), |value| value.parse())?;
            if !(1..=60).contains(&seconds) {
                return Err("idle duration must be 1 to 60 seconds".into());
            }
            config.idle_duration = Duration::from_secs(seconds);
        } else {
            let (default_samples, default_gap) = match workload {
                Workload::Scroll => (180, 6),
                _ => (60, 40),
            };
            config.samples = args
                .next()
                .map_or(Ok(default_samples), |value| value.parse())?;
            let interval = args.next().map_or(Ok(default_gap), |value| value.parse())?;
            if !(2..=240).contains(&config.samples) || !(3..=80).contains(&interval) {
                return Err(
                    "active cases require 2 to 240 events and a 3 to 80 ms interval".into(),
                );
            }
            config.interval = Duration::from_millis(interval);
        }
        if args.next().is_some() || !(64..=1_000_000).contains(&rows) {
            return Err("expected 64 to 1000000 rows and no extra arguments".into());
        }
        Ok(config)
    }
}

struct Rows {
    count: usize,
    records: Option<Vec<ListViewRow>>,
    reads: Cell<usize>,
}

impl Rows {
    fn new(count: usize) -> Self {
        Self {
            count,
            records: (count <= MATERIALIZED_LIMIT).then(|| (0..count).map(make_row).collect()),
            reads: Cell::new(0),
        }
    }
}

fn make_row(index: usize) -> ListViewRow {
    ListViewRow {
        key: format!("row-{index}").into(),
        label: format!("File {:07}", index + 1).into(),
        ..Default::default()
    }
}

impl SlintModel for Rows {
    type Data = ListViewRow;

    fn row_count(&self) -> usize {
        self.count
    }

    fn row_data(&self, index: usize) -> Option<Self::Data> {
        self.reads.set(self.reads.get() + 1);
        (index < self.count).then(|| {
            self.records
                .as_ref()
                .map_or_else(|| make_row(index), |rows| rows[index].clone())
        })
    }

    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}

impl Model for Rows {
    fn len(&self) -> usize {
        self.count
    }

    fn row(&self, index: usize) -> Option<Row> {
        self.row_data(index).map(|row| Row {
            key: row.key.to_string(),
            search_text: row.label.to_string(),
            disabled: row.disabled,
            has_action: row.has_action,
        })
    }

    fn index_of(&self, key: &str) -> Option<usize> {
        let number = key.strip_prefix("row-")?;
        let index: usize = number.parse().ok()?;
        (index < self.count && number == index.to_string()).then_some(index)
    }
}

fn connect_controller(window: &ListViewProbeWindow, rows: Rc<Rows>) {
    let controller = Rc::new(RefCell::new(Controller::new(Options {
        mode: Mode::Multiple,
        ..Default::default()
    })));
    let selection = controller.clone();
    window.on_is_selected(move |key, _| selection.borrow().selection().contains(&key));
    let weak = window.as_weak();
    window.on_item_event(move |event| {
        let modifiers = Modifiers {
            extend: event.extend,
            toggle: event.toggle,
        };
        let input = match event.intent {
            CollectionIntent::EnterView => Input::EnterView,
            CollectionIntent::LeaveView => Input::LeaveView,
            CollectionIntent::First => Input::Navigate(Direction::First, modifiers),
            CollectionIntent::Last => Input::Navigate(Direction::Last, modifiers),
            _ => return false,
        };
        let (change, focus) = {
            let mut controller = controller.borrow_mut();
            let change = controller.apply(&*rows, input, Instant::now());
            (change, controller.focused_index())
        };
        let window = weak.unwrap();
        window.set_focused_index(focus.map_or(-1, |index| index as i32));
        if change.selection_changed {
            window.set_selection_revision(window.get_selection_revision().wrapping_add(1));
        }
        change.handled
    });
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Stimulus {
    WheelDown,
    WheelUp,
    End,
    Home,
}

fn stimulus(workload: Workload, sequence: u8) -> Stimulus {
    match workload {
        Workload::Scroll if ((sequence - 1) / 12).is_multiple_of(2) => Stimulus::WheelDown,
        Workload::Scroll => Stimulus::WheelUp,
        Workload::End if !sequence.is_multiple_of(2) => Stimulus::End,
        Workload::End => Stimulus::Home,
        Workload::Idle => unreachable!(),
    }
}

#[derive(Clone, Copy, Serialize, PartialEq)]
struct Viewport {
    scroll_offset: f32,
    focused_index: i32,
    first_realized: i32,
    realized_count: i32,
}

impl Viewport {
    fn read(window: &ListViewProbeWindow) -> Self {
        Self {
            scroll_offset: window.get_scroll_offset(),
            focused_index: window.get_focused_index(),
            first_realized: window.get_first_realized(),
            realized_count: window.get_realized_count(),
        }
    }
}

#[derive(Serialize)]
struct InputEvent {
    sequence: u8,
    stimulus: Stimulus,
    ticks: i64,
}

#[derive(Serialize)]
struct MarkedRedraw {
    frame_id: u16,
    latest_input: u8,
    redraw_ticks: i64,
    viewport: Viewport,
}

struct Run {
    start: Instant,
    initial: Viewport,
    last_marked: Viewport,
    read_start: usize,
    max_realized: i32,
    redraws: Vec<i64>,
    inputs: Vec<InputEvent>,
    marked: Vec<MarkedRedraw>,
    marker_limit_hit: bool,
    #[cfg(any(windows, target_os = "linux"))]
    resources: std::io::Result<ProcessSnapshot>,
}

impl Run {
    fn start(window: &ListViewProbeWindow, rows: &Rows) -> Self {
        let initial = Viewport::read(window);
        Self {
            start: Instant::now(),
            initial,
            last_marked: initial,
            read_start: rows.reads.get(),
            max_realized: initial.realized_count,
            redraws: Vec::new(),
            inputs: Vec::new(),
            marked: Vec::new(),
            marker_limit_hit: false,
            #[cfg(any(windows, target_os = "linux"))]
            resources: ProcessSnapshot::read(),
        }
    }

    fn input(&mut self, stimulus: Stimulus, config: Config) {
        if self.inputs.len() < usize::from(config.samples) {
            self.inputs.push(InputEvent {
                sequence: self.inputs.len() as u8 + 1,
                stimulus,
                ticks: self.now(),
            });
        }
    }

    fn redraw(&mut self, window: &ListViewProbeWindow, workload: Workload) {
        let now = self.now();
        self.redraws.push(now);
        let viewport = Viewport::read(window);
        self.max_realized = self.max_realized.max(viewport.realized_count);
        let Some(input) = self.inputs.last() else {
            return;
        };
        let changed = match workload {
            Workload::Scroll => viewport.scroll_offset != self.last_marked.scroll_offset,
            Workload::End => viewport.focused_index != self.last_marked.focused_index,
            Workload::Idle => false,
        };
        if !changed {
            return;
        }
        if self.marked.len() == MAX_MARKER_ID {
            self.marker_limit_hit = true;
            return;
        }
        let frame_id = self.marked.len() as u16 + 1;
        #[cfg(windows)]
        win_input::paint_marker(window, frame_id);
        self.last_marked = viewport;
        self.marked.push(MarkedRedraw {
            frame_id,
            latest_input: input.sequence,
            redraw_ticks: now,
            viewport,
        });
    }

    fn now(&self) -> i64 {
        #[cfg(windows)]
        return crate::input_probe::qpc().expect("read QPC");
        #[cfg(not(windows))]
        return self.start.elapsed().as_nanos() as i64;
    }
}

pub fn run(args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let config = Config::parse(args)?;
    let active = config.workload != Workload::Idle;
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .with_winit_window_attributes_hook(move |attributes| {
            let attributes = attributes.with_resizable(false).with_active(false);
            if active && cfg!(windows) {
                attributes.with_window_level(WindowLevel::AlwaysOnTop)
            } else {
                attributes
            }
        })
        .select()?;
    let window = ListViewProbeWindow::new()?;
    let rows = Rc::new(Rows::new(config.rows));
    window.set_collection(Collection {
        rows: rows.clone().into(),
    });
    connect_controller(&window, rows.clone());
    #[cfg(windows)]
    win_input::paint_marker(&window, 0);
    window.show()?;
    window.invoke_focus_list();
    if config.workload == Workload::Scroll {
        // Let the initial focus transition settle before moving the wheel test
        // away from either end of the list.
        let weak = window.as_weak();
        Timer::single_shot(Duration::from_millis(500), move || {
            weak.unwrap()
                .invoke_prepare_scroll((config.rows / 2) as i32);
        });
    }

    let run = Rc::new(RefCell::new(None::<Run>));
    let event_run = run.clone();
    let weak = window.as_weak();
    window.window().on_winit_window_event(move |_, event| {
        if let Some(run) = event_run.borrow_mut().as_mut() {
            if matches!(event, WindowEvent::RedrawRequested) {
                run.redraw(&weak.unwrap(), config.workload);
            }
            #[cfg(windows)]
            if let Some(stimulus) = win_input::event_stimulus(config.workload, event) {
                run.input(stimulus, config);
            }
        }
        EventResult::Propagate
    });

    let started = run.clone();
    let data = rows.clone();
    let weak = window.as_weak();
    #[cfg(windows)]
    let start_error = Rc::new(RefCell::new(None::<String>));
    #[cfg(windows)]
    let shared_error = start_error.clone();
    #[cfg(windows)]
    let capture = Rc::new(RefCell::new(None));
    #[cfg(windows)]
    let shared_capture = capture.clone();
    #[cfg(not(windows))]
    let direct_timer = Rc::new(Timer::default());
    #[cfg(not(windows))]
    let shared_timer = direct_timer.clone();
    Timer::single_shot(WARMUP, move || {
        let window = weak.unwrap();
        *started.borrow_mut() = Some(Run::start(&window, &data));
        if active {
            #[cfg(windows)]
            match win_input::start(&window, config) {
                Ok(worker) => *shared_capture.borrow_mut() = Some(worker),
                Err(error) => {
                    *shared_error.borrow_mut() = Some(error.to_string());
                    let _ = slint::quit_event_loop();
                }
            }
            #[cfg(not(windows))]
            start_direct(&window, config, started.clone(), shared_timer);
        } else {
            Timer::single_shot(config.idle_duration, || {
                let _ = slint::quit_event_loop();
            });
        }
    });
    slint::run_event_loop()?;
    #[cfg(windows)]
    if let Some(error) = start_error.take() {
        return Err(error.into());
    }
    let measured = run.take().ok_or("closed before measurement started")?;
    let elapsed = measured.start.elapsed();
    let ending = Viewport::read(&window);
    #[cfg(windows)]
    let frequency = win_input::frequency()?;
    #[cfg(not(windows))]
    let frequency = 1_000_000_000;
    let ms = |start, end| (end - start) as f64 * 1000.0 / frequency as f64;
    let redraw_interval = summary(measured.redraws.windows(2).map(|p| ms(p[0], p[1])));
    #[cfg(windows)]
    let desktop = capture
        .take()
        .map(|worker| win_input::finish(worker, &measured, config, frequency))
        .transpose()?;
    #[cfg(any(windows, target_os = "linux"))]
    let resources = match measured
        .resources
        .and_then(|metrics| metrics.report(elapsed))
    {
        Ok(report) => report,
        Err(error) => json!({ "status": "unavailable", "error": error.to_string() }),
    };
    #[cfg(not(any(windows, target_os = "linux")))]
    let resources = json!({ "status": "unavailable on this platform" });
    #[cfg(not(windows))]
    let desktop: Option<Value> = None;
    let geometry = window.window().with_winit_window(|w| {
        let protocol = w.window_handle().ok().map(|handle| match handle.as_raw() {
            RawWindowHandle::Win32(_) => "Win32",
            RawWindowHandle::Wayland(_) => "Wayland",
            RawWindowHandle::Xlib(_) | RawWindowHandle::Xcb(_) => "X11",
            RawWindowHandle::AppKit(_) => "AppKit",
            _ => "unknown",
        });
        json!({
            "physical_width": w.inner_size().width, "physical_height": w.inner_size().height,
            "scale_factor": w.scale_factor(), "window_protocol": protocol,
            "monitor_refresh_millihertz": w.current_monitor().and_then(|monitor| monitor.refresh_rate_millihertz()),
        })
    });
    let endpoint_checks = measured
        .marked
        .iter()
        .filter(|mark| {
            config.workload == Workload::End
                && stimulus(config.workload, mark.latest_input) == Stimulus::End
                && (mark.viewport.focused_index != (config.rows - 1) as i32
                    || mark.viewport.first_realized + mark.viewport.realized_count
                        != config.rows as i32)
        })
        .count();
    Ok(json!({
        "workload": config.workload,
        "rows": config.rows,
        "model": if rows.records.is_some() { "materialized" } else { "generated on demand" },
        "backend": "winit-software",
        "geometry": geometry,
        "warmup_seconds": WARMUP.as_secs(),
        "elapsed_seconds": elapsed.as_secs_f64(),
        "requested_events": config.samples,
        "requested_interval_ms": config.interval.as_millis(),
        "input_path": if !active { "none" } else if cfg!(windows) { "directed_win32_messages" } else { "directed_slint_window_events" },
        "tick_frequency_hz": frequency,
        "row_reads": rows.reads.get() - measured.read_start,
        "max_observed_realized": measured.max_realized,
        "initial_viewport": measured.initial,
        "ending_viewport": ending,
        "end_redraws_missing_last_row": endpoint_checks,
        "input_events": measured.inputs,
        "marked_redraws": measured.marked,
        "marker_limit_hit": measured.marker_limit_hit,
        "winit_redraw_interval_ms": redraw_interval,
        "winit_redraw_ticks": measured.redraws,
        "process_resources": resources,
        "dxgi_desktop_duplication": desktop,
    }))
}

#[cfg(not(windows))]
fn start_direct(
    window: &ListViewProbeWindow,
    config: Config,
    run: Rc<RefCell<Option<Run>>>,
    timer: Rc<Timer>,
) {
    use slint::platform::WindowEvent as Directed;
    let weak = window.as_weak();
    let held_timer = Rc::downgrade(&timer);
    let sequence = Cell::new(0);
    timer.start(slint::TimerMode::Repeated, config.interval, move || {
        let n = sequence.get() + 1;
        sequence.set(n);
        let input = stimulus(config.workload, n);
        if let Some(run) = run.borrow_mut().as_mut() {
            run.input(input, config);
        }
        let window = weak.unwrap();
        match input {
            Stimulus::WheelDown | Stimulus::WheelUp => {
                window.window().dispatch_event(Directed::PointerScrolled {
                    position: slint::LogicalPosition::new(200., 200.),
                    delta_x: 0.,
                    delta_y: if input == Stimulus::WheelDown {
                        -60.
                    } else {
                        60.
                    },
                })
            }
            Stimulus::End | Stimulus::Home => {
                let text: slint::SharedString = if input == Stimulus::End {
                    slint::platform::Key::End
                } else {
                    slint::platform::Key::Home
                }
                .into();
                window
                    .window()
                    .dispatch_event(Directed::KeyPressed { text: text.clone() });
                window
                    .window()
                    .dispatch_event(Directed::KeyReleased { text });
            }
        }
        if n == config.samples {
            if let Some(timer) = held_timer.upgrade() {
                timer.stop();
            }
            Timer::single_shot(Duration::from_millis(250), || {
                let _ = slint::quit_event_loop();
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn million_rows_are_lazy_and_large_end_uses_indexed_lookup() {
        let rows = Rows::new(1_000_000);
        assert!(rows.records.is_none());
        assert_eq!(rows.index_of("row-999999"), Some(999999));
        assert_eq!(rows.index_of("row-1000000"), None);
        assert_eq!(rows.index_of("row-09"), None);
        let mut controller = Controller::default();
        assert!(
            controller
                .apply(
                    &rows,
                    Input::Navigate(Direction::Last, Modifiers::default()),
                    Instant::now()
                )
                .handled
        );
        assert_eq!(controller.focused_index(), Some(999999));
        assert!(rows.reads.get() < 8);
        assert_eq!(Rows::new(128).records.unwrap().len(), 128);
    }

    #[test]
    fn stimulus_resets_after_end_and_wheel_reverses() {
        assert_eq!(stimulus(Workload::End, 1), Stimulus::End);
        assert_eq!(stimulus(Workload::End, 2), Stimulus::Home);
        assert_eq!(stimulus(Workload::Scroll, 12), Stimulus::WheelDown);
        assert_eq!(stimulus(Workload::Scroll, 13), Stimulus::WheelUp);
    }
}
