use std::cell::{Cell, RefCell};
use std::error::Error;
use std::io;
use std::rc::Rc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use slint::{ComponentHandle, Timer, TimerMode};

#[cfg(target_os = "linux")]
use i_slint_backend_winit as native_winit;
use native_winit::{winit, EventResult, WinitWindowAccessor};
#[cfg(not(target_os = "linux"))]
use slint::winit_030 as native_winit;

#[cfg(any(windows, target_os = "linux"))]
mod card_view;
mod divider_placement;
#[cfg(all(windows, feature = "hot-path"))]
mod hot_path;
#[cfg(windows)]
mod input_probe;
mod interactive;
#[cfg(target_os = "linux")]
mod linux_process;
mod listview;
mod menu_filter;
mod metrics;
#[cfg(windows)]
mod mixed;
mod paint;
#[cfg(windows)]
mod popover;
mod table_tree;
#[cfg(windows)]
mod windows;

slint::include_modules!();

fn select_winit(
    attributes: impl Fn(winit::window::WindowAttributes) -> winit::window::WindowAttributes + 'static,
) -> Result<(), Box<dyn Error>> {
    select_winit_renderer("software", attributes)
}

fn select_winit_renderer(
    renderer: &str,
    attributes: impl Fn(winit::window::WindowAttributes) -> winit::window::WindowAttributes + 'static,
) -> Result<(), Box<dyn Error>> {
    #[cfg(target_os = "linux")]
    slint::platform::set_platform(Box::new(
        native_winit::Backend::builder()
            .with_renderer_name(renderer)
            .with_window_attributes_hook(attributes)
            .build()?,
    ))?;
    #[cfg(not(target_os = "linux"))]
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name(renderer.into())
        .with_winit_window_attributes_hook(attributes)
        .select()?;
    Ok(())
}

const ROW_HEIGHT: u64 = 16;
const VIEWPORT_HEIGHT: u64 = 640;
const ROW_POOL: u64 = VIEWPORT_HEIGHT / ROW_HEIGHT + 2;
const SCROLL_PIXELS_PER_SECOND: u64 = 1920;
const WARMUP: Duration = Duration::from_secs(2);

#[derive(Clone, Copy)]
enum Workload {
    Population,
    DividerPlacement,
    Scroll,
    Idle,
}

impl Workload {
    fn name(self) -> &'static str {
        match self {
            Self::Population => "population",
            Self::DividerPlacement => "divider-placement",
            Self::Scroll => "scroll",
            Self::Idle => "idle",
        }
    }
}

struct Config {
    workload: Workload,
    skia: bool,
    redraw_driven: bool,
    count: u64,
    duration: Duration,
    tick: Duration,
}

impl Config {
    fn parse() -> Result<Self, Box<dyn Error>> {
        let mut args = std::env::args().skip(1);
        let name = args.next();
        let skia = name.as_deref() == Some("population-skia");
        let redraw_driven = name.as_deref() == Some("population-frames");
        if skia && !cfg!(all(windows, feature = "skia-probe")) {
            return Err("population-skia requires Windows and --features skia-probe".into());
        }
        let workload = match name.as_deref() {
            #[cfg(windows)]
            Some("population-skia") => Workload::Population,
            #[cfg(windows)]
            Some("population-frames") => Workload::Population,
            Some("population") => Workload::Population,
            Some("divider-placement") => Workload::DividerPlacement,
            Some("scroll") => Workload::Scroll,
            Some("idle") => Workload::Idle,
            _ => return Err("usage: chrovelleaf-performance {population|divider-placement|scroll|idle} COUNT [SECONDS=8] [TICK_MS=6], population-frames COUNT [SECONDS=8] (Windows), input [KEYS=180] [INTERVAL_MS=8] (Windows), listview {scroll|end|idle} ROWS ..., or table-tree CASE ...".into()),
        };
        let limit = if matches!(workload, Workload::Scroll) {
            1_000_000
        } else {
            8_192
        };
        let count: u64 = args.next().ok_or("missing COUNT")?.parse()?;
        let seconds = args.next().map_or(Ok(8), |arg| arg.parse())?;
        if redraw_driven && args.next().is_some() {
            return Err(
                "population-frames advances once per redraw and accepts no timer interval".into(),
            );
        }
        let tick_ms = args.next().map_or(Ok(6), |arg| arg.parse())?;
        if !(1..=limit).contains(&count)
            || !(1..=120).contains(&seconds)
            || !(1..=1000).contains(&tick_ms)
            || args.next().is_some()
        {
            return Err(format!("expected COUNT in 1..={limit}, SECONDS in 1..=120, TICK_MS in 1..=1000, and no extra arguments").into());
        }
        Ok(Self {
            workload,
            skia,
            redraw_driven,
            count,
            duration: Duration::from_secs(seconds),
            tick: Duration::from_millis(tick_ms),
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
struct ScrollPosition {
    first_row: u64,
    row_offset: u64,
    pool_size: u64,
}

fn scroll_position(rows: u64, distance: u64) -> ScrollPosition {
    let limit = (rows * ROW_HEIGHT).saturating_sub(VIEWPORT_HEIGHT);
    let offset = if limit == 0 {
        0
    } else {
        // Bounce at either end so narrow datasets can scroll continuously.
        let travel = (limit / 2 + distance) % (2 * limit);
        travel.min(2 * limit - travel)
    };
    let first_row = offset / ROW_HEIGHT;
    ScrollPosition {
        first_row,
        row_offset: offset % ROW_HEIGHT,
        pool_size: ROW_POOL.min(rows - first_row),
    }
}

fn set_scroll(window: &BenchmarkWindow, rows: u64, distance: u64) {
    let position = scroll_position(rows, distance);
    window.set_first_row(position.first_row as i32);
    window.set_row_offset(position.row_offset as f32);
    window.set_pool_size(position.pool_size as i32);
}

struct Measurement {
    start: Instant,
    updates: u64,
    redraws_ms: Vec<f64>,
    window: Value,
    #[cfg(windows)]
    resources: io::Result<windows::ProcessSnapshot>,
    #[cfg(windows)]
    desktop: Option<windows::DesktopSampler>,
    #[cfg(windows)]
    pixel: Option<std::thread::JoinHandle<Result<Value, String>>>,
}

impl Measurement {
    fn begin(window: &slint::Window, config: &Config) -> Self {
        let window_info = window
            .with_winit_window(|native| {
                let physical = native.inner_size();
                json!({
                    "physical_width": physical.width,
                    "physical_height": physical.height,
                    "scale_factor": native.scale_factor(),
                    "slint_scale_factor": window.scale_factor(),
                    "winit_monitor_refresh_millihertz": native.current_monitor()
                        .and_then(|monitor| monitor.refresh_rate_millihertz()),
                })
            })
            .unwrap_or(Value::Null);
        let start = Instant::now();
        Self {
            start,
            updates: 0,
            redraws_ms: Vec::with_capacity(
                (config.duration.as_millis() / config.tick.as_millis()) as usize + 256,
            ),
            window: window_info,
            #[cfg(windows)]
            resources: windows::ProcessSnapshot::read(),
            #[cfg(windows)]
            desktop: (!matches!(config.workload, Workload::Idle))
                .then(|| windows::DesktopSampler::start(start)),
            #[cfg(windows)]
            pixel: (matches!(config.workload, Workload::Population)
                && std::env::var("CHROVELLEAF_SAMPLE_DIVIDER").as_deref() == Ok("1"))
            .then(|| windows::sample_divider(window, start + config.duration)),
        }
    }

    fn finish(self) -> Value {
        let elapsed = self.start.elapsed();
        #[cfg(windows)]
        let resources = match self.resources.and_then(|start| start.report(elapsed)) {
            Ok(report) => report,
            Err(error) => json!({ "status": "error", "error": error.to_string() }),
        };
        #[cfg(windows)]
        let desktop = self.desktop.map(|sampler| sampler.finish(elapsed));
        #[cfg(windows)]
        let pixel = self.pixel.map(|worker| {
            worker
                .join()
                .unwrap_or_else(|_| Err("pixel sampler panicked".into()))
        });
        #[cfg(not(windows))]
        let pixel = Value::Null;
        #[cfg(not(windows))]
        let (resources, desktop) = (
            json!({ "status": "unavailable on this platform" }),
            Some(json!({ "status": "unavailable on this platform" })),
        );
        let intervals = self.redraws_ms.windows(2).map(|pair| pair[1] - pair[0]);
        json!({
            "redraw_intervals_over_120hz_budget": intervals.clone().filter(|&ms| ms > 1000. / 120.).count(),
            "elapsed_seconds": elapsed.as_secs_f64(),
            "window": self.window,
            "workload_updates": self.updates,
            "winit_redraw_ms_since_measurement_start": self.redraws_ms,
            "winit_redraw_interval_ms": metrics::summary(intervals),
            "process_resources": resources,
            "windows_desktop": desktop,
            "divider_pixel": pixel,
        })
    }
}

fn observe_gl(window: &slint::Window) -> Result<Rc<RefCell<Option<String>>>, Box<dyn Error>> {
    let renderer = Rc::new(RefCell::new(None));
    let observed = renderer.clone();
    window
        .set_rendering_notifier(move |state, api| {
            if !matches!(state, slint::RenderingState::AfterRendering)
                || observed.borrow().is_some()
            {
                return;
            }
            if let slint::GraphicsAPI::NativeOpenGL {
                get_proc_address, ..
            } = api
            {
                let address = get_proc_address(c"glGetString");
                if !address.is_null() {
                    // SAFETY: the notifier runs with the GL context current. Use the GL
                    // calling convention and copy the driver-owned string before returning.
                    unsafe {
                        let get_string: unsafe extern "system" fn(u32) -> *const std::ffi::c_char =
                            std::mem::transmute(address);
                        let ptr = get_string(0x1F01); // GL_RENDERER
                        if !ptr.is_null() {
                            *observed.borrow_mut() =
                                Some(std::ffi::CStr::from_ptr(ptr).to_string_lossy().into_owned());
                        }
                    }
                }
            }
        })
        .map_err(|err| format!("install rendering notifier: {err:?}"))?;
    Ok(renderer)
}

fn run(config: Rc<Config>) -> Result<Value, Box<dyn Error>> {
    let opaque = !config.skia
        && matches!(
            std::env::var("CHROVELLEAF_PRESENT").as_deref(),
            Ok("flip" | "flip-dirty" | "flip-warp")
        );
    let sample = matches!(config.workload, Workload::Population)
        && std::env::var("CHROVELLEAF_SAMPLE_DIVIDER").as_deref() == Ok("1");
    let attrs = move |a: winit::window::WindowAttributes| {
        let mut a = a.with_resizable(false).with_active(false);
        if cfg!(windows) && sample {
            a = a.with_window_level(winit::window::WindowLevel::AlwaysOnTop);
        }
        if opaque {
            a.with_transparent(false)
        } else {
            a
        }
    };
    if config.skia {
        #[cfg(windows)]
        slint::BackendSelector::new()
            .backend_name("winit".into())
            .renderer_name("skia".into())
            .require_opengl()
            .with_winit_window_attributes_hook(attrs)
            .select()?;
    } else {
        select_winit(attrs)?;
    }
    let window = BenchmarkWindow::new()?;
    let gl = config
        .skia
        .then(|| observe_gl(window.window()))
        .transpose()?;
    window.set_move_population(matches!(config.workload, Workload::DividerPlacement));
    let active = !matches!(config.workload, Workload::Idle);
    if matches!(config.workload, Workload::Scroll) {
        set_scroll(&window, config.count, 0);
    } else {
        window.set_population_count(config.count as i32);
    }

    let measurement = Rc::new(RefCell::new(None::<Measurement>));
    let redraw_measurement = measurement.clone();
    let redraw_driven = config.redraw_driven;
    let target = window.as_weak();
    let mut next_phase = true;
    window.window().on_winit_window_event(move |native, event| {
        if matches!(event, winit::event::WindowEvent::RedrawRequested) {
            // Only the explicit continuous workload requests another frame.
            // Advance once before Slint consumes this redraw, without a timer.
            if redraw_driven {
                target.unwrap().set_phase(next_phase);
                next_phase = !next_phase;
                native.with_winit_window(|w| w.request_redraw());
            }
            if let Some(current) = redraw_measurement.borrow_mut().as_mut() {
                if redraw_driven {
                    current.updates += 1;
                }
                current
                    .redraws_ms
                    .push(current.start.elapsed().as_secs_f64() * 1000.0);
            }
        }
        EventResult::Propagate
    });

    let animation = Rc::new(Timer::default());
    if active && !redraw_driven {
        let update_measurement = measurement.clone();
        let update_config = config.clone();
        let weak = window.as_weak();
        let phase = Cell::new(false);
        let animation_start = Instant::now();
        animation.start(TimerMode::Repeated, config.tick, move || {
            let window = weak.unwrap();
            if let Some(current) = update_measurement.borrow_mut().as_mut() {
                current.updates += 1;
            }
            match update_config.workload {
                Workload::Population | Workload::DividerPlacement => {
                    phase.set(!phase.get());
                    window.set_phase(phase.get());
                }
                Workload::Scroll => {
                    let distance = (animation_start.elapsed().as_millis() as u64)
                        * SCROLL_PIXELS_PER_SECOND
                        / 1000;
                    set_scroll(&window, update_config.count, distance);
                }
                Workload::Idle => unreachable!(),
            }
        });
    }

    let result = Rc::new(RefCell::new(None));
    let end_result = result.clone();
    let weak = window.as_weak();
    let start_config = config.clone();
    Timer::single_shot(WARMUP, move || {
        *measurement.borrow_mut() = Some(Measurement::begin(weak.unwrap().window(), &start_config));
        Timer::single_shot(start_config.duration, move || {
            animation.stop();
            let current = measurement.borrow_mut().take().unwrap();
            *end_result.borrow_mut() = Some(current.finish());
            slint::quit_event_loop().expect("quit the winit event loop");
        });
    });

    window.run()?;
    let device = gl
        .map(|v| v.take().ok_or("no GL renderer observed"))
        .transpose()?;
    let report = result
        .take()
        .ok_or("the window closed before the measurement completed")?;
    Ok(json!({
        "workload": config.workload.name(),
        "requested_count": config.count,
        "maximum_mounted_dividers": if matches!(config.workload, Workload::Scroll) {
            ROW_POOL.min(config.count)
        } else {
            config.count
        },
        "backend": if config.skia { "winit-skia-opengl" } else { "winit-software" },
        "gl_renderer": device,
        "warmup_seconds": WARMUP.as_secs(),
        "requested_measurement_seconds": config.duration.as_secs(),
        "redraw_driven": redraw_driven,
        "requested_flip": opaque,
        "requested_tick_ms": (active && !redraw_driven).then(|| config.tick.as_millis() as u64),
        "measurement": report,
    }))
}

fn main() -> Result<(), Box<dyn Error>> {
    if std::env::var_os("SLINT_LINE_BY_LINE").is_some() {
        return Err("unset SLINT_LINE_BY_LINE to measure the regular software renderer".into());
    }
    let mode = std::env::args().nth(1);
    #[cfg(all(windows, feature = "hot-path"))]
    if mode.as_deref() == Some("hot") {
        return hot_path::run();
    }
    if mode.as_deref() == Some("interactive") {
        return interactive::run();
    }
    if mode.as_deref() == Some("menu-filter") {
        return menu_filter::run();
    }
    if mode.as_deref() == Some("paint") {
        return paint::run();
    }
    if mode.as_deref() == Some("divider-placement-snapshot") {
        return divider_placement::render_reused();
    }
    if mode.as_deref() == Some("divider-placement-window") {
        return divider_placement::render_window();
    }
    let report = if mode.as_deref() == Some("card-view") {
        #[cfg(any(windows, target_os = "linux"))]
        {
            card_view::run(std::env::args().skip(2))?
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        return Err("the CardView probe requires Windows or Linux".into());
    } else if mode.as_deref() == Some("table-tree") {
        table_tree::run(std::env::args().skip(2))?
    } else if mode.as_deref() == Some("popover") {
        #[cfg(windows)]
        {
            popover::run(std::env::args().skip(2))?
        }
        #[cfg(not(windows))]
        return Err("the Popover presentation probe requires Windows".into());
    } else if mode.as_deref() == Some("mixed") {
        #[cfg(windows)]
        {
            mixed::run(std::env::args().skip(2))?
        }
        #[cfg(not(windows))]
        return Err("the mixed-window probe requires Windows".into());
    } else if mode.as_deref() == Some("listview") {
        listview::run(std::env::args().skip(2))?
    } else if mode.as_deref() == Some("input") {
        #[cfg(windows)]
        {
            input_probe::run(std::env::args().skip(2))?
        }
        #[cfg(not(windows))]
        return Err("the input probe requires Windows".into());
    } else if mode.as_deref() == Some("switch-crops") {
        #[cfg(windows)]
        {
            let directory = std::env::args_os()
                .nth(2)
                .ok_or("missing trace directory")?;
            let projected = std::env::args().nth(3).as_deref() == Some("--wslg");
            let seconds = if projected { 40 } else { 18 };
            input_probe::duplication::switch_crops(
                std::path::Path::new(&directory),
                seconds,
                projected,
            )?
        }
        #[cfg(not(windows))]
        return Err("the Switch DXGI probe requires Windows".into());
    } else {
        run(Rc::new(Config::parse()?))?
    };
    serde_json::to_writer_pretty(io::stdout().lock(), &report)?;
    println!();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{scroll_position, ScrollPosition};

    #[test]
    fn partial_row_reuses_a_bounded_pool_in_a_million_row_list() {
        assert_eq!(
            scroll_position(1_000_000, 19),
            ScrollPosition {
                first_row: 499_981,
                row_offset: 3,
                pool_size: 42,
            }
        );
    }

    #[test]
    fn pool_shrinks_at_the_end_and_never_references_rows_beyond_the_model() {
        assert_eq!(scroll_position(100, 480).first_row, 60);
        assert_eq!(scroll_position(100, 480).pool_size, 40);
        assert_eq!(scroll_position(100, 481).row_offset, 15);
        assert_eq!(scroll_position(1, 1_000).pool_size, 1);
    }
}
