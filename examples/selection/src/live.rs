use slint::platform::{PointerEventButton, WindowEvent};
use slint::{Color, ComponentHandle, LogicalPosition, Timer, TimerMode};
use std::{
    cell::RefCell,
    fmt::Write,
    fs,
    path::Path,
    rc::Rc,
    time::{Duration, Instant},
};

use crate::SelectionLive;

struct Step {
    wait: u64,
    action: String,
    rtl: bool,
    checked: bool,
}

fn marker(index: usize) -> Color {
    let [r, g, b] = [0, 4, 8].map(|shift| 12 + (((index >> shift) & 15) as u8) * 16);
    Color::from_rgb_u8(r, g, b)
}

pub fn run(directory: &Path) -> Result<(), slint::PlatformError> {
    let steps = fs::read_to_string(directory.join("schedule.tsv")).expect("read fixture schedule");
    let steps: Vec<_> = steps
        .lines()
        .skip(1)
        .map(|line| {
            let mut fields = line.split('\t');
            Step {
                wait: fields.next().unwrap().parse().unwrap(),
                action: fields.next().unwrap().into(),
                rtl: fields.next().unwrap().parse().unwrap(),
                checked: fields.next().unwrap().parse().unwrap(),
            }
        })
        .collect();
    assert!(!steps.is_empty() && steps.len() < 4096);

    let ui = SelectionLive::new()?;
    // WSLg's Wayland decoration path can disconnect from the compositor.
    #[cfg(target_os = "linux")]
    ui.set_frameless(true);
    ui.set_marker(marker(0));
    let timer = Timer::default();
    let ready = directory.join("ready");
    let output = directory.join("native-events.tsv");
    let launched = Instant::now();
    let weak = ui.as_weak();
    let log = Rc::new(RefCell::new(String::from(
        "step\telapsed_ms\tchecked\tactivations\n",
    )));
    let state = RefCell::new((0, None::<Instant>, None::<Instant>));
    let record = log.clone();
    timer.start(TimerMode::Repeated, Duration::from_millis(2), move || {
        let now = Instant::now();
        let Some(ui) = weak.upgrade() else { return };
        let mut state = state.borrow_mut();
        let (index, previous, first) = &mut *state;
        if !ready.exists() {
            if launched.elapsed() >= Duration::from_secs(15) {
                slint::quit_event_loop().unwrap();
            }
            return;
        }
        let Some(step) = steps.get(*index) else {
            if previous.unwrap().elapsed() >= Duration::from_millis(450) {
                fs::write(&output, record.borrow().as_bytes())
                    .expect("write native dispatch trace");
                slint::quit_event_loop().unwrap();
            }
            return;
        };
        if previous.is_some_and(|time| time.elapsed() < Duration::from_millis(step.wait)) {
            return;
        }
        let first = *first.get_or_insert(now);
        let inside = LogicalPosition::new(if step.rtl { 112.0 } else { 208.0 }, 48.0);
        let outside = LogicalPosition::new(20.0, 100.0);
        let window = ui.window();
        match step.action.as_str() {
            "reset" => {
                ui.set_right_to_left(step.rtl);
                ui.set_checked(step.checked);
                ui.set_reduced_motion(false);
            }
            "enter" => window.dispatch_event(WindowEvent::PointerMoved { position: inside }),
            "exit" => window.dispatch_event(WindowEvent::PointerMoved { position: outside }),
            "down" => window.dispatch_event(WindowEvent::PointerPressed {
                position: inside,
                button: PointerEventButton::Left,
            }),
            "up-inside" | "up-outside" => window.dispatch_event(WindowEvent::PointerReleased {
                position: if step.action == "up-inside" {
                    inside
                } else {
                    outside
                },
                button: PointerEventButton::Left,
            }),
            "reduce" => ui.set_reduced_motion(true),
            "observe" => {}
            action => panic!("unknown fixture action {action}"),
        }
        *index += 1;
        ui.set_marker(marker(*index));
        writeln!(
            record.borrow_mut(),
            "{index}\t{:.3}\t{}\t{}",
            (now - first).as_secs_f64() * 1000.0,
            ui.get_checked(),
            ui.get_activations()
        )
        .unwrap();
        *previous = Some(now);
    });
    ui.run()?;
    assert!(
        directory.join("native-events.tsv").is_file(),
        "live capture did not complete"
    );
    Ok(())
}
