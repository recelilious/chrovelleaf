use std::cell::RefCell;
use std::error::Error;
use std::rc::Rc;
use std::time::{Duration, Instant};

use crate::native_winit::winit::event::WindowEvent;
use crate::native_winit::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use crate::native_winit::winit::window::WindowLevel;
use crate::native_winit::{EventResult, WinitWindowAccessor};
use serde::Serialize;
use serde_json::{json, Map, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent as Directed};
use slint::{ComponentHandle, LogicalPosition, Model, SharedString, Timer, TimerMode};

#[cfg(target_os = "linux")]
use crate::linux_process::ProcessSnapshot;
#[cfg(windows)]
use crate::windows::ProcessSnapshot;
use crate::{metrics::summary, TableTreeProbeWindow, WARMUP};

#[cfg(windows)]
mod cpu;
mod model;
#[cfg(windows)]
mod presentation;
use model::{Event, Host, Reads, Target, COLUMNS, ROWS, SMALL_ROWS};

const VIEW_WIDTH: f32 = 760.;
const VIEW_HEIGHT: f32 = 536.;
const CAPTURE_LEAD: Duration = Duration::from_millis(350);
const CAPTURE_TAIL: Duration = Duration::from_millis(500);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Case {
    Edit,
    Width,
    Expand,
    TableJump,
    TreeJump,
    TableIdle,
    TreeIdle,
}

impl Case {
    fn name(self) -> &'static str {
        match self {
            Self::Edit => "edit",
            Self::Width => "width",
            Self::Expand => "expand",
            Self::TableJump => "table-jump",
            Self::TreeJump => "tree-jump",
            Self::TableIdle => "table-idle",
            Self::TreeIdle => "tree-idle",
        }
    }
    fn table(self) -> bool {
        matches!(
            self,
            Self::Edit | Self::Width | Self::TableJump | Self::TableIdle
        )
    }
    fn large(self) -> bool {
        matches!(
            self,
            Self::TableJump | Self::TreeJump | Self::TableIdle | Self::TreeIdle
        )
    }
    fn idle(self) -> bool {
        matches!(self, Self::TableIdle | Self::TreeIdle)
    }
    fn phases(self) -> &'static [&'static str] {
        match self {
            Self::Edit => &["open", "submit"],
            Self::Width => &["width"],
            Self::Expand => &["expand", "collapse"],
            Self::TableJump | Self::TreeJump => &["jump"],
            _ => &[],
        }
    }
}

struct Config {
    case: Case,
    #[cfg(windows)]
    capture: bool,
    steps: u16,
    interval: Duration,
    idle_duration: Duration,
}

impl Config {
    fn parse(mut args: impl Iterator<Item = String>) -> Result<Self, Box<dyn Error>> {
        let input = args.next().ok_or("pass table-tree CASE [--no-capture on Windows] [STEPS=40] [INTERVAL_MS=24], or table-tree {table-idle|tree-idle} [SECONDS=10]")?;
        let case = [
            Case::Edit,
            Case::Width,
            Case::Expand,
            Case::TableJump,
            Case::TreeJump,
            Case::TableIdle,
            Case::TreeIdle,
        ]
        .into_iter()
        .find(|case| case.name() == input)
        .ok_or("unknown table-tree case")?;
        #[cfg(windows)]
        let mut args = args.peekable();
        #[cfg(windows)]
        let capture = !case.idle() && args.next_if(|arg| arg == "--no-capture").is_none();
        let (steps, interval, idle_duration) = if case.idle() {
            let seconds = args.next().map_or(Ok(10), |value| value.parse())?;
            if !(1..=60).contains(&seconds) {
                return Err("idle seconds must be 1 to 60".into());
            }
            (0, Duration::ZERO, Duration::from_secs(seconds))
        } else {
            let steps = args.next().map_or(Ok(40), |value| value.parse())?;
            let ms = args.next().map_or(Ok(24), |value| value.parse())?;
            if !(2..=200).contains(&steps) || !matches!(steps % 2, 0) || !(8..=100).contains(&ms) {
                return Err("active cases require an even step count from 2 to 200 and an interval of 8 to 100 ms".into());
            }
            (steps, Duration::from_millis(ms), Duration::ZERO)
        };
        if args.next().is_some() {
            return Err("unexpected extra arguments".into());
        }
        Ok(Self {
            case,
            #[cfg(windows)]
            capture,
            steps,
            interval,
            idle_duration,
        })
    }
}

#[derive(Clone, Copy, Default, Serialize)]
struct View {
    table_rows: i32,
    table_columns: i32,
    tree_items: i32,
    x: f32,
    y: f32,
    editing: bool,
}

impl View {
    fn read(window: &TableTreeProbeWindow, case: Case) -> Self {
        if case.table() {
            Self {
                table_rows: window.get_table_realized_rows(),
                table_columns: window.get_table_realized_columns(),
                x: window.get_table_x(),
                y: window.get_table_y(),
                editing: window.get_editing(),
                ..Default::default()
            }
        } else {
            Self {
                tree_items: window.get_tree_realized_items(),
                y: window.get_tree_y(),
                ..Default::default()
            }
        }
    }
}

#[derive(Serialize)]
struct Action {
    id: u16,
    phase: &'static str,
    dispatch_ticks: i64,
    verified_ticks: i64,
    synchronous_ok: bool,
    target: Option<Target>,
    delegate_reads_ok: Option<bool>,
    redraw_seen: bool,
    view: View,
    callbacks: Vec<Event>,
}

impl Action {
    fn verified(&self) -> bool {
        self.synchronous_ok && self.delegate_reads_ok.unwrap_or(true) && self.redraw_seen
    }
}

struct Run {
    start: Instant,
    initial_view: View,
    reads_start: Reads,
    actions: Vec<Action>,
    redraw_ticks: Vec<i64>,
    max_delegates: [i32; 3],
    #[cfg(windows)]
    cpu: std::io::Result<cpu::Start>,
    #[cfg(any(windows, target_os = "linux"))]
    resources: std::io::Result<ProcessSnapshot>,
}

impl Run {
    fn begin(window: &TableTreeProbeWindow, case: Case, host: &Host) -> Self {
        let view = View::read(window, case);
        Self {
            start: Instant::now(),
            initial_view: view,
            reads_start: host.watch.counts.get(),
            actions: Vec::new(),
            redraw_ticks: Vec::new(),
            max_delegates: [view.table_rows, view.table_columns, view.tree_items],
            #[cfg(windows)]
            cpu: cpu::Start::read(),
            #[cfg(any(windows, target_os = "linux"))]
            resources: ProcessSnapshot::read(),
        }
    }
    fn now(&self) -> i64 {
        #[cfg(windows)]
        return crate::input_probe::qpc().expect("read QPC");
        #[cfg(not(windows))]
        return self.start.elapsed().as_nanos() as i64;
    }
    fn redraw(&mut self, window: &TableTreeProbeWindow, case: Case) {
        if !case.idle() && self.actions.is_empty() {
            return;
        }
        self.redraw_ticks.push(self.now());
        let view = View::read(window, case);
        for (max, count) in self.max_delegates.iter_mut().zip([
            view.table_rows,
            view.table_columns,
            view.tree_items,
        ]) {
            *max = (*max).max(count);
        }
        if let Some(action) = self.actions.last_mut() {
            action.redraw_seen = true;
        }
    }
    fn settle_last(&mut self, host: &Host) {
        if let Some(action) = self.actions.last_mut() {
            if let Some(target) = action.target {
                action.delegate_reads_ok = Some(
                    host.watch.row_seen.get()
                        && (target.column.is_none() || host.watch.cell_seen.get()),
                );
            }
        }
    }
}

fn key(window: &TableTreeProbeWindow, text: impl Into<SharedString>) {
    let text = text.into();
    window
        .window()
        .dispatch_event(Directed::KeyPressed { text: text.clone() });
    window
        .window()
        .dispatch_event(Directed::KeyReleased { text });
}

fn jump_target(case: Case, odd: bool) -> Target {
    match (case, odd) {
        (Case::TableJump, true) => Target {
            row: 100_002,
            column: Some(450),
        },
        (Case::TableJump, false) => Target {
            row: 900_002,
            column: Some(12),
        },
        (Case::TreeJump, true) => Target {
            row: 100_008,
            column: None,
        },
        (Case::TreeJump, false) => Target {
            row: 900_008,
            column: None,
        },
        _ => unreachable!(),
    }
}

fn spans(start: f32, extent: f32, position: f32, size: f32) -> bool {
    position + 0.5 >= start && position + size <= start + extent + 0.5
}

fn action(run: &mut Run, window: &TableTreeProbeWindow, host: &Host, case: Case, id: u16) {
    run.settle_last(host);
    let odd = !id.is_multiple_of(2);
    let prior = View::read(window, case);
    let event_start = host.events.borrow().len();
    let started = run.now();
    let mut target = None;
    let (phase, expected, synchronous_ok) = match case {
        Case::Edit if odd => {
            window.invoke_open_editor(0, 1);
            (
                "open",
                vec![Event::Open("r0".into(), "c1".into())],
                !prior.editing && window.get_editing(),
            )
        }
        Case::Edit => {
            let value = if (id / 2).is_multiple_of(2) { "B" } else { "A" };
            let old = host.edit_cells.row_data(1).unwrap().text;
            key(window, value);
            key(window, Key::Return);
            (
                "submit",
                vec![Event::Submit("r0".into(), "c1".into(), value.into())],
                prior.editing
                    && !window.get_editing()
                    && old != value
                    && host.edit_cells.row_data(1).unwrap().text == value,
            )
        }
        Case::Width => {
            let old = host.columns.row_data(0).unwrap().width;
            let width = if odd { 176. } else { 144. };
            let start = LogicalPosition::new(20. + old - 2., 84. + window.get_header_height() / 2.);
            let end = LogicalPosition::new(start.x + width - old, start.y);
            for event in [
                Directed::PointerMoved { position: start },
                Directed::PointerPressed {
                    position: start,
                    button: PointerEventButton::Left,
                },
                Directed::PointerMoved { position: end },
                Directed::PointerReleased {
                    position: end,
                    button: PointerEventButton::Left,
                },
            ] {
                window.window().dispatch_event(event);
            }
            (
                "width",
                vec![
                    Event::WidthStart("c0".into(), old),
                    Event::WidthChange("c0".into(), width),
                    Event::WidthEnd("c0".into(), width, false),
                ],
                width != old
                    && host.columns.row_data(0).unwrap().width == width
                    && host.columns.row_data(1).unwrap().offset == width,
            )
        }
        Case::Expand => {
            key(window, if odd { Key::RightArrow } else { Key::LeftArrow });
            let model = &host.tree;
            let projected = model.row_data(1).unwrap();
            let is_child =
                projected.key == "child" && projected.parent_key == "root" && projected.level == 2;
            (
                if odd { "expand" } else { "collapse" },
                vec![Event::Expand("root".into(), odd)],
                is_child == odd
                    && model.row_count() == SMALL_ROWS + usize::from(odd)
                    && model.row_data(0).unwrap().expanded == odd,
            )
        }
        Case::TableJump | Case::TreeJump => {
            let jump = jump_target(case, odd);
            target = Some(jump);
            host.watch.watch(jump);
            let valid = match jump.column {
                Some(column) => {
                    window.invoke_table_jump(jump.row as i32, column as i32);
                    let row_height = window.get_table_row_height();
                    let view = View::read(window, case);
                    let col = host.columns.row_data(column).unwrap();
                    view.x != prior.x
                        && view.y != prior.y
                        && spans(
                            view.y,
                            VIEW_HEIGHT - window.get_header_height(),
                            jump.row as f32 * row_height,
                            row_height,
                        )
                        && spans(view.x, VIEW_WIDTH, col.offset, col.width)
                }
                None => {
                    window.invoke_tree_jump(jump.row as i32);
                    let view = View::read(window, case);
                    let height = window.get_tree_row_height();
                    view.y != prior.y
                        && spans(view.y, VIEW_HEIGHT, jump.row as f32 * height, height)
                }
            };
            ("jump", Vec::new(), valid)
        }
        _ => unreachable!(),
    };
    let callbacks = host.events.borrow()[event_start..].to_vec();
    let view = View::read(window, case);
    let verified_ticks = run.now();
    let synchronous_ok = synchronous_ok && callbacks == expected;
    #[cfg(windows)]
    if synchronous_ok {
        presentation::paint_marker(window, id);
    }
    run.actions.push(Action {
        id,
        phase,
        dispatch_ticks: started,
        verified_ticks,
        synchronous_ok,
        target,
        delegate_reads_ok: None,
        redraw_seen: false,
        view,
        callbacks,
    });
}

pub fn run(args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let config = Rc::new(Config::parse(args)?);
    let case = config.case;
    crate::select_winit(move |attributes| {
        let attributes = attributes.with_resizable(false).with_active(false);
        if cfg!(windows) && !case.idle() {
            attributes.with_window_level(WindowLevel::AlwaysOnTop)
        } else {
            attributes
        }
    })?;
    let window = TableTreeProbeWindow::new()?;
    let host = Rc::new(Host::install(&window, case));
    #[cfg(windows)]
    presentation::paint_marker(&window, 0);
    window.show()?;
    if case == Case::Expand {
        window.invoke_focus_branch();
    }

    let state = Rc::new(RefCell::new(None::<Run>));
    let event_state = state.clone();
    let weak = window.as_weak();
    window.window().on_winit_window_event(move |_, event| {
        if matches!(event, WindowEvent::RedrawRequested) {
            if let Some(run) = event_state.borrow_mut().as_mut() {
                run.redraw(&weak.unwrap(), case);
            }
        }
        EventResult::Propagate
    });

    let timer = Rc::new(Timer::default());
    let start_timer = timer.clone();
    let start_state = state.clone();
    let start_config = config.clone();
    let start_host = host.clone();
    let weak = window.as_weak();
    #[cfg(windows)]
    let capture = Rc::new(RefCell::new(None));
    #[cfg(windows)]
    let start_capture = capture.clone();
    Timer::single_shot(WARMUP, move || {
        let window = weak.unwrap();
        *start_state.borrow_mut() = Some(Run::begin(&window, case, &start_host));
        if case.idle() {
            Timer::single_shot(start_config.idle_duration, quit);
        } else {
            #[cfg(windows)]
            {
                if start_config.capture {
                    *start_capture.borrow_mut() = Some(presentation::start(&window, &start_config));
                }
                // Keep the same paints and timers for the CPU-only comparison.
                // Give a newly opened duplication session a real desktop update
                // while the marker's center pixel still carries the zero ID.
                for (delay, on) in [(100, true), (200, false)] {
                    let pulse_window = window.as_weak();
                    Timer::single_shot(Duration::from_millis(delay), move || {
                        pulse_window.unwrap().set_capture_pulse(on);
                    });
                }
            }
            let weak = window.as_weak();
            Timer::single_shot(CAPTURE_LEAD, move || {
                let repeat_timer = Rc::downgrade(&start_timer);
                start_timer.start(TimerMode::Repeated, start_config.interval, move || {
                    let mut state = start_state.borrow_mut();
                    let run = state.as_mut().unwrap();
                    let id = run.actions.len() as u16 + 1;
                    action(run, &weak.unwrap(), &start_host, case, id);
                    if id == start_config.steps {
                        repeat_timer.upgrade().unwrap().stop();
                        Timer::single_shot(CAPTURE_TAIL, quit);
                    }
                });
            });
        }
    });
    slint::run_event_loop()?;

    let mut run = state
        .take()
        .ok_or("benchmark window closed before measurement")?;
    let elapsed = run.start.elapsed();
    run.settle_last(&host);
    #[cfg(any(windows, target_os = "linux"))]
    let resources = run
        .resources
        .and_then(|snapshot| snapshot.report(elapsed))
        .unwrap_or_else(|error| json!({"status": "unavailable", "error": error.to_string()}));
    #[cfg(not(any(windows, target_os = "linux")))]
    let resources = json!({"status": "unavailable"});
    #[cfg(windows)]
    let resources = {
        let mut resources = resources;
        resources["capture_requested"] = json!(config.capture);
        resources["thread_cpu"] = run
            .cpu
            .and_then(|start| start.report(capture.borrow().as_ref()))
            .unwrap_or_else(|error| json!({"status": "unavailable", "error": error.to_string()}));
        resources
    };
    #[cfg(windows)]
    let frequency = presentation::frequency()?;
    #[cfg(not(windows))]
    let frequency = 1_000_000_000_i64;
    let ms = |start: i64, end: i64| (end - start) as f64 * 1000.0 / frequency as f64;
    let mut phases = Map::new();
    for &phase in case.phases() {
        phases.insert(
            phase.into(),
            json!(summary(
                run.actions
                    .iter()
                    .filter(|action| action.phase == phase && action.verified())
                    .map(|action| ms(action.dispatch_ticks, action.verified_ticks))
            )),
        );
    }
    let frame_intervals = summary(run.redraw_ticks.windows(2).map(|pair| ms(pair[0], pair[1])));
    #[cfg(windows)]
    let desktop = capture
        .take()
        .map(|job| presentation::finish(job, &run.actions, case, frequency));
    #[cfg(not(windows))]
    let desktop: Option<Value> = None;
    let reads = host.watch.counts.get();
    let geometry = window.window().with_winit_window(|native| json!({
        "protocol": native.window_handle().ok().map(|handle| match handle.as_raw() {
            RawWindowHandle::Win32(_) => "Win32",
            RawWindowHandle::Wayland(_) => "Wayland",
            RawWindowHandle::Xlib(_) | RawWindowHandle::Xcb(_) => "X11",
            _ => "other",
        }),
        "physical_size": [native.inner_size().width, native.inner_size().height],
        "scale_factor": native.scale_factor(),
        "nominal_monitor_millihertz": native.current_monitor().and_then(|monitor| monitor.refresh_rate_millihertz()),
        "table_row_height": window.get_table_row_height(),
        "table_header_height": window.get_header_height(),
        "tree_row_height": window.get_tree_row_height(),
    }));
    Ok(json!({
        "case": case.name(), "backend": "winit-software",
        "model_rows": if case.large() { ROWS } else { SMALL_ROWS },
        "table_columns": if !case.table() { 0 } else if case.large() { COLUMNS } else { 4 },
        "geometry": geometry, "warmup_seconds": WARMUP.as_secs(), "elapsed_seconds": elapsed.as_secs_f64(),
        "requested_steps": config.steps, "requested_interval_ms": config.interval.as_millis(),
        "tick_frequency_hz": frequency, "attempted": run.actions.len(),
        "verified": run.actions.iter().filter(|action| action.verified()).count(),
        "actions": run.actions, "initial_view": run.initial_view, "final_view": View::read(&window, case),
        "max_delegates": { "table_rows": run.max_delegates[0], "table_columns": run.max_delegates[1], "tree_items": run.max_delegates[2] },
        "lazy_model_reads": { "table_rows": reads.table_rows - run.reads_start.table_rows,
            "table_cells": reads.table_cells - run.reads_start.table_cells, "tree_rows": reads.tree_rows - run.reads_start.tree_rows },
        "dispatch_to_verified_state_ms": phases, "winit_redraw_interval_ms": frame_intervals,
        "winit_redraw_ticks": run.redraw_ticks, "process_resources": resources, "dxgi_desktop_duplication": desktop,
    }))
}

fn quit() {
    let _ = slint::quit_event_loop();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn disabling_capture_keeps_the_jump_schedule() {
        let parse = |args: &[&str]| Config::parse(args.iter().map(|s| s.to_string()));
        let normal = parse(&["tree-jump", "120", "24"]).unwrap();
        let control = parse(&["tree-jump", "--no-capture", "120", "24"]).unwrap();
        assert!(normal.capture && !control.capture);
        assert!(control.case == normal.case);
        assert_eq!(control.steps, normal.steps);
        assert_eq!(control.interval, normal.interval);
        assert!(!parse(&["tree-idle"]).unwrap().capture);
        assert!(parse(&["tree-jump", "--unknown"]).is_err());
    }

    #[test]
    fn jumps_use_distant_indexes_inside_both_models() {
        for case in [Case::TableJump, Case::TreeJump] {
            let first = jump_target(case, true);
            let second = jump_target(case, false);
            assert!((500_000..ROWS).contains(&second.row));
            assert!(second.row - first.row > 500_000);
            if let (Some(left), Some(right)) = (first.column, second.column) {
                assert!(right + 400 < left && left < COLUMNS);
            }
        }
    }
}
