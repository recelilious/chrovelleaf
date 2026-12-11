use crate::AccordionPartsExample;
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, Timer};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
enum Action {
    Sample,
    Open(bool),
    Grow(bool),
    Reduce(bool),
    FocusBefore,
    Key(Key),
}

use Action::{FocusBefore, Grow, Open, Reduce, Sample};
type Step = (u64, Action, &'static str);
const NORMAL: &[Step] = &[
    (0, Sample, "idle"),
    (0, Open(true), "open-start"),
    (35, Sample, "open-35"),
    (30, Sample, "open-65"),
    (0, Open(false), "close-start"),
    (25, Sample, "close-25"),
    (0, Open(true), "reopen-start"),
    (30, Sample, "reopen-30"),
    (0, Open(false), "second-close-start"),
    (20, Sample, "second-close-20"),
    (160, Sample, "second-closed"),
    (0, Open(true), ""),
    (45, Sample, "grow-open-45"),
    (0, Grow(true), "grow-still-45"),
    (30, Sample, "grow-open-75"),
    (105, Sample, "grow-settled"),
    (0, Grow(false), "open-shrunk"),
    (0, Open(false), ""),
    (45, Sample, "resize-close-45"),
    (0, Grow(true), "resize-close-still-45"),
    (0, Open(true), "resize-reopen-start"),
    (45, Sample, "resize-reopen-45"),
    (135, Sample, "resize-reopen-settled"),
    (0, Grow(false), ""),
    (0, Open(false), ""),
    (45, Sample, "reduce-close-45"),
    (0, Reduce(true), "reduce-during-close"),
    (135, Sample, "reduce-close-settled"),
    (0, Open(true), "reduced-open-start"),
    (45, Sample, "reduced-open-45"),
    (135, Sample, "reduced-open-settled"),
    (0, Open(false), ""),
    (180, Sample, "reduced-closed"),
    (0, Reduce(false), ""),
    (0, Open(true), ""),
    (45, Sample, "reduce-open-45"),
    (0, Reduce(true), "reduce-during-open"),
    (0, Grow(true), "reduce-grow"),
    (135, Sample, "reduce-open-settled"),
    (0, Reduce(false), "restore-motion"),
    (0, Open(false), ""),
    (180, Sample, "motion-restored-close"),
    (0, Open(true), ""),
    (45, Sample, "motion-restored-open-45"),
    (135, Sample, "motion-restored-open"),
    (0, FocusBefore, ""),
    (0, Action::Key(Key::Tab), ""),
    (0, Action::Key(Key::Tab), "body-focused"),
    (0, Open(false), ""),
    (45, Sample, "body-close-45"),
    (0, Open(true), ""),
    (35, Sample, "body-reopen-35"),
    (145, Sample, "body-reopened"),
    (0, Action::Key(Key::Space), "body-activated"),
    (0, Open(false), ""),
    (180, Sample, "body-closed"),
    (0, FocusBefore, ""),
    (0, Action::Key(Key::Tab), "closed-title-tab"),
    (0, Action::Key(Key::Tab), "closed-after-tab"),
    (0, FocusBefore, ""),
    (0, Action::Key(Key::Tab), ""),
    (0, Action::Key(Key::Return), ""),
    (180, Sample, "title-activated"),
];
const INITIAL_REDUCED: &[Step] = &[
    (0, Sample, "idle"),
    (0, Open(true), "reduced-open-start"),
    (45, Sample, "reduced-open-45"),
    (135, Sample, "reduced-open-settled"),
    (0, Open(false), ""),
    (180, Sample, "reduced-closed"),
];

struct Run {
    app: AccordionPartsExample,
    trace: BufWriter<File>,
    tick: u64,
    started: Instant,
    simulated: bool,
}
impl Run {
    fn update(&self) {
        for _ in 0..4 {
            if self.simulated {
                i_slint_backend_testing::mock_elapsed_time(Duration::ZERO);
            } else {
                slint::platform::update_timers_and_animations();
            }
            let _ = self.app.get_panel_height();
            let _ = self.app.get_chevron_angle();
        }
    }
    fn step(&mut self, (wait, action, name): Step) {
        self.tick += wait;
        match action {
            Sample => {}
            Open(value) => self.app.invoke_set_open(value),
            Grow(value) => self.app.set_growing(value),
            Reduce(value) => self.app.set_reduced_motion(value),
            FocusBefore => self.app.invoke_focus_before(),
            Action::Key(key) => {
                let text: slint::SharedString = key.into();
                self.app
                    .window()
                    .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
                self.app
                    .window()
                    .dispatch_event(WindowEvent::KeyReleased { text });
            }
        }
        self.update();
        if name.is_empty() {
            return;
        }
        let clock = if self.simulated {
            self.tick as f64
        } else {
            self.started.elapsed().as_secs_f64() * 1000.
        };
        writeln!(
            self.trace,
            "{name}\t{clock:.3}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            self.app.get_panel_height(),
            self.app.get_chevron_angle(),
            self.app.get_expanded(),
            self.app.get_reduced_motion(),
            self.app.get_active_part(),
            self.app.get_accessory_activations(),
            self.app.get_body_activations()
        )
        .unwrap();
        self.trace.flush().unwrap();
    }
}

fn next(mut run: Run, steps: &'static [Step]) {
    if let Some((&step, rest)) = steps.split_first() {
        if step.0 == 0 {
            run.step(step);
            next(run, rest);
        } else {
            Timer::single_shot(Duration::from_millis(step.0), move || {
                run.step(step);
                next(run, rest);
            });
        }
    } else {
        // The initial-reduced case is short enough to need a separate presentation interval.
        Timer::single_shot(Duration::from_millis(500), move || {
            run.app.hide().unwrap();
            slint::quit_event_loop().unwrap();
        });
    }
}

pub fn run(
    control: &str,
    profile: &str,
    directory: PathBuf,
    simulated: bool,
) -> Result<(), slint::PlatformError> {
    assert!(matches!(control, "accordion" | "disclosure"));
    assert!(matches!(profile, "ltr" | "rtl" | "initial-reduced"));
    if simulated {
        i_slint_backend_testing::init_no_event_loop();
    }
    fs::create_dir_all(&directory).unwrap();
    let mut trace = BufWriter::new(File::create(directory.join("transition.tsv")).unwrap());
    writeln!(
        trace,
        "{control}\t{profile}\t{}",
        if simulated { "clock" } else { "live" }
    )
    .unwrap();
    let app = AccordionPartsExample::new()?;
    app.set_standalone(control == "disclosure");
    app.set_accessory_disabled(true);
    app.set_dark(profile == "rtl");
    app.set_rtl(profile == "rtl");
    app.set_reduced_motion(profile == "initial-reduced");
    let steps = if profile == "initial-reduced" {
        INITIAL_REDUCED
    } else {
        NORMAL
    };
    let mut run = Run {
        app,
        trace,
        tick: 0,
        started: Instant::now(),
        simulated,
    };
    if simulated {
        // Host profile properties are set after construction. Finish any direction change
        // before recording the initial, already configured view.
        run.update();
        i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(180));
        for &step in steps {
            i_slint_backend_testing::mock_elapsed_time(Duration::from_millis(step.0));
            run.step(step);
        }
        return Ok(());
    }
    run.app.show()?;
    Timer::single_shot(Duration::from_millis(500), move || {
        run.started = Instant::now();
        next(run, steps);
    });
    slint::run_event_loop()
}
