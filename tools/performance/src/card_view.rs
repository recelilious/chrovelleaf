use super::*;
use chrovelleaf::cards::{CardGeometry, Layout, MeasuredLayout, Rect, Reflow, Size};
use native_winit::winit::event::WindowEvent;
use native_winit::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use serde::Serialize;
use slint::{Color, Image, Model, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel};
use std::collections::HashMap;

#[cfg(target_os = "linux")]
use crate::linux_process::ProcessSnapshot;
#[cfg(windows)]
use crate::windows::ProcessSnapshot;

const VIEW_HEIGHT: f32 = 360.;
const PACE: Duration = Duration::from_millis(65);
const LEAD: Duration = Duration::from_millis(400);
const TAIL: Duration = Duration::from_millis(450);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Arm {
    Stock,
    Sparse,
}

#[derive(Clone, Copy)]
enum Step {
    Jump,
    Grow,
    Shrink,
    Above,
    ShrinkAbove,
    Remove,
    Resize(f32),
    Reorder,
    Scroll,
}

impl Step {
    fn phase(self) -> &'static str {
        match self {
            Self::Jump => "jump",
            Self::Grow => "grow",
            Self::Shrink => "shrink",
            Self::Above => "grow-above",
            Self::ShrinkAbove => "shrink-above",
            Self::Remove => "remove-above",
            Self::Resize(_) => "resize",
            Self::Reorder => "reorder",
            Self::Scroll => "scroll",
        }
    }
}

fn steps(cycles: usize) -> Vec<Step> {
    (0..cycles)
        .flat_map(|i| {
            [
                Step::Jump,
                Step::Grow,
                Step::Shrink,
                Step::Above,
                Step::ShrinkAbove,
                Step::Remove,
                Step::Resize(if i % 2 == 0 { 508. } else { 688. }),
                Step::Reorder,
                Step::Scroll,
                Step::Scroll,
                Step::Scroll,
                Step::Scroll,
                Step::Scroll,
                Step::Scroll,
                Step::Resize(620.),
            ]
        })
        .collect()
}

#[derive(Clone, Copy, Default, Serialize)]
struct Reads {
    indexed_keys: usize,
    previous_indices: usize,
    samples: usize,
    presented_rows: usize,
}

struct Host {
    arm: Arm,
    kind: MeasuredLayout,
    geometry: CardGeometry,
    keys: Vec<usize>,
    image_state: HashMap<usize, u8>,
    layout: Option<Layout>,
    focus: usize,
    scroll: f32,
    reads: Cell<Reads>,
}

impl Host {
    fn new(arm: Arm, kind: MeasuredLayout, count: usize) -> Self {
        let mut host = Self {
            arm,
            kind,
            geometry: CardGeometry {
                count,
                viewport_width: 620.,
                ..Default::default()
            },
            keys: (0..count).collect(),
            image_state: HashMap::new(),
            layout: None,
            focus: 0,
            scroll: 0.,
            reads: Cell::default(),
        };
        host.rebuild(None);
        host
    }

    fn read(&self, record: impl FnOnce(&mut Reads)) {
        let mut reads = self.reads.get();
        record(&mut reads);
        self.reads.set(reads);
    }

    fn sample(&self, index: usize, width: f32) -> Option<f32> {
        self.read(|r| {
            r.indexed_keys += 1;
            r.samples += 1;
        });
        let key = self.keys[index];
        let base = 68. + (key % 9) as f32 * 9. + width / 2.75;
        match self.image_state.get(&key).copied() {
            Some(1) => Some(base + 160.),
            Some(2) => Some(base - 44.),
            Some(3) => None,
            _ => (key % 12 != 0).then_some(base),
        }
    }

    fn layout(&self) -> &Layout {
        self.layout.as_ref().unwrap()
    }

    fn rebuild(&mut self, swap: Option<(usize, usize)>) {
        let old = |i| {
            self.read(|r| r.previous_indices += 1);
            Some(match swap {
                Some((a, b)) if i == a => b,
                Some((a, b)) if i == b => a,
                _ => i,
            })
        };
        let previous = self.layout.as_ref().map(|layout| Reflow {
            layout,
            viewport_bottom: self.scroll + VIEW_HEIGHT,
            previous_index: &old,
        });
        let measure = |i, width, _| self.sample(i, width);
        self.layout = Some(match self.arm {
            Arm::Stock => Layout::measured(self.geometry, self.kind, previous, measure),
            Arm::Sparse => Layout::measured_cached(self.geometry, self.kind, previous, measure),
        });
    }

    fn change(&mut self, index: usize, state: u8) {
        self.read(|r| r.indexed_keys += 1);
        self.image_state.insert(self.keys[index], state);
        if self.arm == Arm::Stock {
            self.rebuild(None);
        } else {
            let width = self.layout().rect(index).unwrap().width;
            let sample = self.sample(index, width);
            assert!(self
                .layout
                .as_mut()
                .unwrap()
                .update_measurements(self.scroll + VIEW_HEIGHT, &[(index, sample)]));
        }
    }

    fn advance(&mut self, step: Step) {
        match step {
            Step::Jump => {
                self.scroll = (self.layout().content_height() * 0.62).round();
                let visible = self.layout().visible(self.scroll, VIEW_HEIGHT, 0.);
                self.focus = visible[visible.len() / 2];
            }
            Step::Grow => self.change(self.focus, 1),
            Step::Shrink => self.change(self.focus, 2),
            Step::Above => self.change(8, 1),
            Step::ShrinkAbove => self.change(8, 2),
            Step::Remove => self.change(8, 3),
            Step::Resize(width) => {
                self.geometry.viewport_width = width;
                self.rebuild(None);
            }
            Step::Reorder => {
                let next = self.focus + 1;
                self.keys.swap(self.focus, next);
                self.rebuild(Some((self.focus, next)));
                self.focus = next;
            }
            Step::Scroll => self.scroll += 53.,
        }
        self.scroll = self
            .scroll
            .clamp(0., (self.layout().content_height() - VIEW_HEIGHT).max(0.));
    }

    fn visible(&self) -> Vec<usize> {
        self.layout().visible(self.scroll, VIEW_HEIGHT, 32.)
    }

    fn signature(&self, visible: &[usize]) -> (u32, u32, usize, Vec<(usize, Rect)>) {
        (
            self.scroll.to_bits(),
            self.layout().content_height().to_bits(),
            self.keys[self.focus],
            visible
                .iter()
                .map(|&i| (self.keys[i], self.layout().rect(i).unwrap()))
                .collect(),
        )
    }

    fn publish(&self, window: &CardViewProbeWindow, visible: &[usize], media: &[CardImage; 4]) {
        window.set_size(match self.layout().size() {
            Size::Xs => CardSize::Xs,
            Size::S => CardSize::S,
            Size::M => CardSize::M,
            Size::L => CardSize::L,
            Size::Xl => CardSize::Xl,
        });
        window.set_view_width(self.geometry.viewport_width);
        window.set_extent(self.layout().content_height());
        window.invoke_scroll_to(self.scroll);
        window.set_focused_index(self.focus as i32);
        window.set_selected_key(self.keys[self.focus].to_string().into());
        let cells: Vec<_> = visible
            .iter()
            .map(|&index| {
                self.read(|r| {
                    r.presented_rows += 1;
                    r.indexed_keys += 1;
                });
                let key = self.keys[index];
                let rect = self.layout().rect(index).unwrap();
                let image = self.image_state.get(&key).copied().unwrap_or(0) as usize;
                CardPlacement {
                    index: index as i32,
                    x: rect.x,
                    y: rect.y,
                    width: rect.width,
                    height: rect.height,
                    row: CardRow {
                        key: key.to_string().into(),
                        title: format!("Card {key}").into(),
                        description: if key % 4 == 0 {
                            "Updated media and metadata".into()
                        } else {
                            Default::default()
                        },
                        media: media[image].clone(),
                        ..Default::default()
                    },
                }
            })
            .collect();
        window.set_cells(ModelRc::from(Rc::new(VecModel::from(cells))));
    }
}

fn image(height: u32, green: u8, id: i32) -> CardImage {
    let mut buffer = SharedPixelBuffer::<Rgba8Pixel>::new(120, height);
    buffer.make_mut_slice().fill(Rgba8Pixel {
        r: 40,
        g: green,
        b: 150,
        a: 255,
    });
    CardImage {
        source: Image::from_rgba8(buffer),
        aspect_ratio: 120. / height as f32,
        load_state: ImageLoadState::Loaded,
        request_id: id,
        ..Default::default()
    }
}

fn window_marker(window: &CardViewProbeWindow, id: u16) {
    let [r, g, b] = [0, 4, 8].map(|shift| 12 + (((id >> shift) & 0x0f) as u8) * 16);
    window.set_marker_color(Color::from_rgb_u8(r, g, b));
}

fn ticks() -> i64 {
    #[cfg(windows)]
    return crate::input_probe::qpc().expect("read QPC");
    #[cfg(target_os = "linux")]
    {
        let mut value = libc::timespec {
            tv_sec: 0,
            tv_nsec: 0,
        };
        // Share the Linux CLOCK_MONOTONIC epoch with the X11 observation process.
        assert_eq!(
            unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut value) },
            0
        );
        value.tv_sec * 1_000_000_000 + value.tv_nsec
    }
}

fn tick_rate() -> i64 {
    #[cfg(windows)]
    {
        let mut rate = 0;
        unsafe { ::windows::Win32::System::Performance::QueryPerformanceFrequency(&mut rate) }
            .unwrap();
        rate
    }
    #[cfg(target_os = "linux")]
    return 1_000_000_000;
}

#[derive(Serialize)]
struct Action {
    id: u16,
    phase: &'static str,
    start: i64,
    geometry: i64,
    published: i64,
    redraw: Option<i64>,
    after_redraw: Option<i64>,
    reads: Reads,
    realized: usize,
    offset: f32,
    extent: f32,
    focus_key: usize,
    verified: bool,
}

#[cfg(windows)]
fn capture(
    hwnd: isize,
    center: i32,
    duration: Duration,
) -> std::thread::JoinHandle<Result<crate::input_probe::duplication::Report, String>> {
    use crate::input_probe::duplication::{decode_frame, Capture};
    std::thread::spawn(move || {
        Capture::open_with_decoder(
            ::windows::Win32::Foundation::HWND(hwnd as *mut _),
            center,
            decode_frame,
        )
        .and_then(|capture| capture.collect(Instant::now() + duration))
        .map_err(|error| error.to_string())
    })
}

pub(super) fn run(mut args: impl Iterator<Item = String>) -> Result<Value, Box<dyn Error>> {
    let kind =
        match args.next().as_deref() {
            Some("grid") => MeasuredLayout::Grid,
            Some("waterfall") => MeasuredLayout::Waterfall,
            _ => return Err(
                "usage: card-view {grid|waterfall} {stock|sparse} [ROWS=100000] [CYCLES=4, 0=idle]"
                    .into(),
            ),
        };
    let arm = match args.next().as_deref() {
        Some("stock") => Arm::Stock,
        Some("sparse") => Arm::Sparse,
        _ => return Err("select stock or sparse".into()),
    };
    let count = args
        .next()
        .map(|arg| arg.parse::<usize>())
        .transpose()?
        .unwrap_or(100_000);
    let cycles = args
        .next()
        .map(|arg| arg.parse::<usize>())
        .transpose()?
        .unwrap_or(4);
    if !(100..=1_000_000).contains(&count) || cycles > 50 || args.next().is_some() {
        return Err("use 100 to 1,000,000 rows and at most 50 cycles".into());
    }
    let plan = Rc::new(steps(cycles));
    let oracle: Vec<_> = if plan.is_empty() {
        Vec::new()
    } else {
        let mut reference = Host::new(Arm::Stock, kind, count);
        plan.iter()
            .map(|&step| {
                reference.advance(step);
                reference.signature(&reference.visible())
            })
            .collect()
    };

    select_winit(move |attributes| {
        let attributes = attributes.with_resizable(false).with_active(false);
        #[cfg(windows)]
        if cycles != 0 {
            return attributes.with_window_level(winit::window::WindowLevel::AlwaysOnTop);
        }
        attributes
    })?;
    let window = CardViewProbeWindow::new()?;
    window.set_frameless(std::env::var_os("WAYLAND_DISPLAY").is_some());
    let host = Rc::new(RefCell::new(Host::new(arm, kind, count)));
    let initial_layout_reads = host.borrow().reads.get();
    let media = Rc::new([
        image(64, 118, 1),
        image(145, 150, 2),
        image(30, 72, 3),
        CardImage::default(),
    ]);
    window.set_count(count as i32);
    window.set_layout(if kind == MeasuredLayout::Grid {
        CardLayout::Grid
    } else {
        CardLayout::Waterfall
    });
    host.borrow()
        .publish(&window, &host.borrow().visible(), &media);
    window_marker(&window, 0);
    window.show()?;
    let native = Rc::new(Cell::new(None));
    let actions = Rc::new(RefCell::new(Vec::<Action>::new()));
    let redraws = Rc::new(Cell::new(0usize));
    let observing = Rc::new(Cell::new(false));
    let weak = window.as_weak();
    let window_info = native.clone();
    let (seen, events, live) = (redraws.clone(), actions.clone(), observing.clone());
    window.window().on_winit_window_event(move |_, event| {
        if matches!(event, WindowEvent::RedrawRequested) && live.get() {
            seen.set(seen.get() + 1);
            let mut pending = events.borrow_mut();
            if let Some(action) = pending.last_mut() {
                let window = weak.unwrap();
                if action.redraw.is_none()
                    && action.verified
                    && window.get_realized() as usize == action.realized
                {
                    let time = ticks();
                    action.redraw = Some(time);
                    let id = action.id;
                    #[cfg(target_os = "linux")]
                    eprintln!(
                        "card-redraw {id} {time} {}",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap()
                            .as_nanos()
                    );
                    let events = events.clone();
                    Timer::single_shot(Duration::ZERO, move || {
                        if let Some(action) = events.borrow_mut().get_mut(id as usize - 1) {
                            action.after_redraw = Some(ticks());
                        }
                    });
                }
            }
        }
        EventResult::Propagate
    });

    let timer = Rc::new(Timer::default());
    let start = Rc::new(RefCell::new(None));
    let (run, start_timer, began, events) =
        (host.clone(), timer.clone(), start.clone(), actions.clone());
    let weak = window.as_weak();
    #[cfg(windows)]
    let job = Rc::new(RefCell::new(None));
    #[cfg(windows)]
    let worker = job.clone();
    Timer::single_shot(WARMUP, move || {
        let Some((protocol, window_id, scale)) =
            weak.unwrap().window().with_winit_window(|native| {
                let handle = native.window_handle().unwrap();
                let (protocol, id) = match handle.as_raw() {
                    RawWindowHandle::Win32(handle) => ("Windows", handle.hwnd.get() as u64),
                    RawWindowHandle::Wayland(_) => ("Wayland", 0),
                    RawWindowHandle::Xlib(handle) => ("X11", handle.window as u64),
                    RawWindowHandle::Xcb(handle) => ("X11", u64::from(handle.window.get())),
                    _ => ("unknown", 0),
                };
                (protocol, id, native.scale_factor())
            })
        else {
            slint::quit_event_loop().unwrap();
            return;
        };
        window_info.set(Some((protocol, window_id, scale)));
        #[cfg(target_os = "linux")]
        eprintln!("card-window {protocol} {window_id} {scale}");
        *began.borrow_mut() = Some((Instant::now(), ProcessSnapshot::read()));
        observing.set(true);
        if plan.is_empty() {
            Timer::single_shot(Duration::from_secs(3), || {
                slint::quit_event_loop().unwrap();
            });
            return;
        }
        #[cfg(windows)]
        {
            *worker.borrow_mut() = Some(capture(
                window_id as isize,
                (44. * scale).round() as i32,
                LEAD + PACE * plan.len() as u32 + TAIL + Duration::from_millis(200),
            ));
            for (ms, pulse) in [(100, true), (200, false)] {
                let weak = weak.clone();
                Timer::single_shot(Duration::from_millis(ms), move || {
                    weak.unwrap().set_capture_pulse(pulse)
                });
            }
        }
        Timer::single_shot(LEAD, move || {
            let timer = Rc::downgrade(&start_timer);
            start_timer.start(TimerMode::Repeated, PACE, move || {
                let ordinal = events.borrow().len();
                let id = ordinal as u16 + 1;
                let window = weak.unwrap();
                let mut host = run.borrow_mut();
                host.reads.set(Reads::default());
                let step = plan[ordinal];
                let target = match step {
                    Step::Grow | Step::Shrink => Some(host.focus),
                    Step::Above | Step::ShrinkAbove => Some(8),
                    _ => None,
                };
                let before = target.and_then(|i| host.layout().rect(i));
                let start = ticks();
                host.advance(step);
                let geometry = ticks();
                let visible = host.visible();
                host.publish(&window, &visible, &media);
                let published = ticks();
                let actual = host.signature(&visible);
                let changed_height = target.zip(before).is_none_or(|(index, old)| {
                    let new = host.layout().rect(index).unwrap();
                    match step {
                        Step::Grow | Step::Above => new.height > old.height,
                        Step::Shrink | Step::ShrinkAbove => new.height < old.height,
                        _ => unreachable!(),
                    }
                });
                let verified = changed_height
                    && actual == oracle[ordinal]
                    && window.get_offset() == host.scroll
                    && window.get_cells().row_count() == visible.len();
                events.borrow_mut().push(Action {
                    id,
                    phase: plan[ordinal].phase(),
                    start,
                    geometry,
                    published,
                    redraw: None,
                    after_redraw: None,
                    reads: host.reads.get(),
                    realized: visible.len(),
                    offset: host.scroll,
                    extent: host.layout().content_height(),
                    focus_key: actual.2,
                    verified,
                });
                if verified {
                    window_marker(&window, id);
                }
                if ordinal + 1 == plan.len() {
                    timer.upgrade().unwrap().stop();
                    Timer::single_shot(TAIL, || {
                        slint::quit_event_loop().unwrap();
                    });
                }
            });
        });
    });
    slint::run_event_loop()?;
    let (protocol, window_id, scale) = native
        .get()
        .ok_or("winit did not expose the probe window")?;
    let (start, resources) = start.take().ok_or("measurement never started")?;
    let duration = start.elapsed();
    let resources = resources?.report(duration)?;
    let actions = actions.borrow();
    let final_steps = steps(cycles);
    let expected_actions = final_steps.len();
    let mut reference = Host::new(Arm::Stock, kind, count);
    for step in final_steps {
        reference.advance(step);
    }
    let host = host.borrow();
    let exact_final_geometry =
        (0..count).all(|i| host.layout().rect(i) == reference.layout().rect(i));
    if !exact_final_geometry
        || actions.len() != expected_actions
        || actions.iter().any(|a| !a.verified)
    {
        return Err("window state does not match the full reflow replay".into());
    }
    let rate = tick_rate();
    let duration_us = |a: i64, b: i64| (b - a) as f64 * 1_000_000. / rate as f64;
    #[cfg(windows)]
    let desktop = match job.take() {
        Some(worker) => match worker.join().map_err(|_| "DXGI worker panicked")? {
            Ok(report) => json!(report),
            Err(error) => json!({"error": error}),
        },
        None => Value::Null,
    };
    #[cfg(not(windows))]
    let desktop = Value::Null;
    let mut phases = serde_json::Map::new();
    for step in steps(2) {
        let phase = step.phase();
        let cases = || actions.iter().filter(|a| a.phase == phase);
        phases.insert(phase.into(), json!({
            "geometry_us": metrics::summary(cases().map(|a| duration_us(a.start, a.geometry))),
            "host_published_us": metrics::summary(cases().map(|a| duration_us(a.start, a.published))),
            "winit_redraw_us": metrics::summary(cases().filter_map(|a| a.redraw.map(|r| duration_us(a.start, r)))),
            "after_redraw_turn_us": metrics::summary(cases().filter_map(|a| a.after_redraw.map(|r| duration_us(a.start, r)))),
        }));
    }
    Ok(json!({
        "layout": format!("{kind:?}"), "arm": if arm == Arm::Stock { "stock" } else { "sparse" },
        "protocol": protocol, "window_id": window_id, "scale": scale, "renderer": "winit/software",
        "rows": count, "cycles": cycles, "tick_hz": rate, "paced_ms": PACE.as_millis(),
        "exact_final_geometry": exact_final_geometry, "realized": window.get_realized(),
        "initial_layout_reads": initial_layout_reads,
        "process_resources": resources, "duration_seconds": duration.as_secs_f64(),
        "redraw_count": redraws.get(), "phases": phases, "actions": *actions, "desktop": desktop,
    }))
}
