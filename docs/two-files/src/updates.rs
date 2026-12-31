use crate::{snapshot, Collection, ListViewRow, Result, UpdatesWindow};
use slint::{ComponentHandle, Model, ModelTracker, Timer, TimerMode};
use std::{
    cell::{Cell, RefCell},
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

const LINE_COUNT: usize = 14_600;
const RUN_TIME: Duration = Duration::from_secs(8);
const SAMPLE_INTERVAL: Duration = Duration::from_millis(16);

// A stable, read-only projection. The list asks for rows around its viewport.
#[derive(Default)]
struct DocumentLines {
    reads: Cell<usize>,
}

impl Model for DocumentLines {
    type Data = ListViewRow;

    fn row_count(&self) -> usize {
        LINE_COUNT
    }

    fn row_data(&self, index: usize) -> Option<ListViewRow> {
        let snippets = [
            "Check the wind from the east ridge.",
            "Record the time and direction.",
            "Mark the next point on the sky map.",
            "Leave the equipment ready for dusk.",
        ];
        (index < LINE_COUNT).then(|| {
            let line = index + 1;
            self.reads.set(self.reads.get() + 1);
            ListViewRow {
                key: format!("line-{line}").into(),
                label: format!("{line:05}    {}", snippets[index % snippets.len()]).into(),
                ..Default::default()
            }
        })
    }

    fn model_tracker(&self) -> &dyn ModelTracker {
        &()
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Writes {
    visual: u32,
    text: u32,
    status: u32,
}

struct Indexing {
    origin: Instant,
    test_time: Option<Duration>,
    start: Option<Duration>,
    elapsed: Duration,
    displayed_percent: u128,
    writes: Writes,
    timer: Timer,
}

impl Indexing {
    fn now(&self) -> Duration {
        self.test_time.unwrap_or_else(|| self.origin.elapsed())
    }

    fn publish_progress(&mut self, ui: &UpdatesWindow) {
        let progress = self.elapsed.as_secs_f32() / RUN_TIME.as_secs_f32() * 100.0;
        if progress != ui.get_progress() {
            ui.set_progress(progress);
            self.writes.visual += 1;
        }

        // Keep percentage text independent of fractional visual progress.
        let percent = self.elapsed.as_nanos() * 100 / RUN_TIME.as_nanos();
        if percent != self.displayed_percent {
            self.displayed_percent = percent;
            ui.set_percent_text(format!("{percent}%").into());
            self.writes.text += 1;
        }
    }

    fn set_status(&mut self, ui: &UpdatesWindow, status: &str) {
        if ui.get_status() != status {
            ui.set_status(status.into());
            self.writes.status += 1;
        }
        // Refresh the diagnostics only at milestones.
        ui.set_visual_writes(self.writes.visual as i32);
        ui.set_label_writes(self.writes.text as i32);
        ui.set_status_writes(self.writes.status as i32);
    }

    fn sample(&mut self, ui: &UpdatesWindow) {
        if let Some(start) = self.start {
            let previous = self.elapsed;
            self.elapsed = self.now().saturating_sub(start).min(RUN_TIME);
            self.publish_progress(ui);

            if self.elapsed == RUN_TIME {
                self.start = None;
                self.timer.stop();
                ui.set_running(false);
                ui.set_complete(true);
                self.set_status(ui, "Document indexing complete");
            } else if previous < RUN_TIME / 2 && self.elapsed >= RUN_TIME / 2 {
                self.set_status(ui, "Document indexing is halfway complete");
            }
        }
    }

    fn toggle_pause(&mut self, ui: &UpdatesWindow) {
        if self.start.is_some() {
            self.sample(ui);
            if self.start.take().is_some() {
                self.timer.stop();
                ui.set_running(false);
                self.set_status(ui, "Document indexing paused");
            }
        } else if self.elapsed < RUN_TIME {
            self.start = Some(self.now() - self.elapsed);
            ui.set_running(true);
            self.timer.restart();
            self.set_status(ui, "Document indexing resumed");
        }
    }

    fn restart(&mut self, ui: &UpdatesWindow) {
        self.elapsed = Duration::ZERO;
        self.start = Some(self.now());
        ui.set_running(true);
        ui.set_complete(false);
        self.publish_progress(ui);
        self.timer.restart();
        self.set_status(ui, "Document indexing restarted");
    }
}

fn connect(ui: &UpdatesWindow, fixed_time: bool) -> Rc<RefCell<Indexing>> {
    let state = Rc::new(RefCell::new(Indexing {
        origin: Instant::now(),
        test_time: fixed_time.then_some(Duration::ZERO),
        start: Some(Duration::ZERO),
        elapsed: Duration::ZERO,
        displayed_percent: 0,
        writes: Writes::default(),
        timer: Timer::default(),
    }));
    ui.set_running(true);
    state.borrow_mut().set_status(ui, "Indexing the document");

    let (run, weak) = (state.clone(), ui.as_weak());
    ui.on_pause_requested(move || run.borrow_mut().toggle_pause(&weak.unwrap()));
    let (run, weak) = (state.clone(), ui.as_weak());
    ui.on_restart_requested(move || run.borrow_mut().restart(&weak.unwrap()));

    if !fixed_time {
        let (run, weak) = (Rc::downgrade(&state), ui.as_weak());
        state
            .borrow()
            .timer
            .start(TimerMode::Repeated, SAMPLE_INTERVAL, move || {
                if let (Some(run), Some(ui)) = (run.upgrade(), weak.upgrade()) {
                    run.borrow_mut().sample(&ui);
                }
            });
    }
    state
}

pub fn run(destination: Option<PathBuf>) -> Result<()> {
    let ui = UpdatesWindow::new()?;
    let lines = Rc::new(DocumentLines::default());
    ui.set_document_lines(Collection {
        rows: lines.clone().into(),
    });
    let state = connect(&ui, destination.is_some());
    if let Some(destination) = destination {
        verify(&ui, state, lines, destination)
    } else {
        ui.run()?;
        Ok(())
    }
}

fn verify(
    ui: &UpdatesWindow,
    state: Rc<RefCell<Indexing>>,
    lines: Rc<DocumentLines>,
    destination: PathBuf,
) -> Result<()> {
    ui.show()?;
    let weak = ui.as_weak();
    let result = Rc::new(RefCell::new(None));
    let complete = result.clone();
    let mut stage = 0;
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        let ui = weak.unwrap();
        let outcome = if stage == 0 {
            prepare_capture(&ui, &state)
        } else {
            finish_capture(&ui, &state, &lines, &destination)
        };
        if stage == 1 || outcome.is_err() {
            complete.replace(Some(outcome));
            slint::quit_event_loop().expect("stop the updates verification event loop");
        }
        stage += 1;
    });
    slint::run_event_loop()?;
    timer.stop();
    ui.hide()?;
    result
        .replace(None)
        .ok_or("Updates verification closed early")?
}

fn at(ui: &UpdatesWindow, state: &RefCell<Indexing>, millis: u64) {
    let mut state = state.borrow_mut();
    state.test_time = Some(Duration::from_millis(millis));
    state.sample(ui);
}

fn prepare_capture(ui: &UpdatesWindow, state: &RefCell<Indexing>) -> Result<()> {
    require(
        ui.get_progress() == 0.0 && ui.get_percent_text() == "0%",
        "start at zero",
    )?;
    // Replay the first four seconds without sleeping. Let the next event loop turn lay out the list.
    for tick in 1..=250 {
        at(ui, state, tick * 16);
    }
    require(
        ui.get_progress() == 50.0
            && ui.get_percent_text() == "50%"
            && ui.get_status() == "Document indexing is halfway complete"
            && (
                ui.get_visual_writes(),
                ui.get_label_writes(),
                ui.get_status_writes(),
            ) == (250, 50, 2),
        "the midpoint publishes independent counters",
    )?;
    ui.invoke_reveal_line((LINE_COUNT / 2) as i32);
    Ok(())
}

fn finish_capture(
    ui: &UpdatesWindow,
    state: &RefCell<Indexing>,
    lines: &DocumentLines,
    destination: &std::path::Path,
) -> Result<()> {
    require(
        ui.get_first_realized() > 7_000 && (1..=16).contains(&ui.get_realized_rows()),
        "a bounded viewport in the middle of the model",
    )?;
    snapshot(ui.window(), destination, "updates.png")?;
    let reads = lines.reads.get();
    require((1..=128).contains(&reads), "bounded reads through capture")?;

    for tick in 251..=500 {
        at(ui, state, tick * 16);
    }
    require(
        lines.reads.get() == reads,
        "the progress setters leave the model alone",
    )?;
    let full = Writes {
        visual: 500,
        text: 100,
        status: 3,
    };
    require(
        state.borrow().writes == full
            && ui.get_progress() == 100.0
            && ui.get_percent_text() == "100%"
            && ui.get_complete()
            && ui.get_status() == "Document indexing complete",
        "the exact completed run",
    )?;
    at(ui, state, 8_016);
    require(state.borrow().writes == full, "completion stops updates")?;

    ui.invoke_restart_requested();
    require(
        ui.get_progress() == 0.0
            && ui.get_percent_text() == "0%"
            && ui.get_running()
            && !ui.get_complete()
            && ui.get_status() == "Document indexing restarted",
        "restart at zero",
    )?;
    for tick in 1..=4 {
        at(ui, state, 8_016 + tick * 16);
    }
    let paused_at = ui.get_progress();
    require(
        paused_at > 0.0 && paused_at < 1.0 && ui.get_percent_text() == "0%",
        "four fractional samples share a label",
    )?;
    ui.invoke_pause_requested();
    let paused = state.borrow().writes;
    at(ui, state, 11_000);
    require(
        !ui.get_running() && ui.get_progress() == paused_at && state.borrow().writes == paused,
        "paused time produces no additional writes",
    )?;
    ui.invoke_pause_requested();
    at(ui, state, 11_016);
    require(
        ui.get_running()
            && (ui.get_progress() - 1.0).abs() < 0.001
            && ui.get_percent_text() == "1%"
            && state.borrow().writes
                == (Writes {
                    visual: 506,
                    text: 102,
                    status: 6,
                }),
        "resume from the paused value",
    )?;
    println!("PASS pause, resume and restart. Fixed replay: 500 progress writes, 100 labels, 3 messages. {} realized rows and {reads} reads through capture across {LINE_COUNT} lines",ui.get_realized_rows());
    Ok(())
}

fn require(expectation: bool, condition: &str) -> Result<()> {
    if expectation {
        Ok(())
    } else {
        Err(format!("Updates verification expected {condition}").into())
    }
}
