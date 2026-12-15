// SPDX-License-Identifier: Apache-2.0

use std::{
    collections::VecDeque,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use slint::{ComponentHandle, Weak};

slint::include_modules!();

fn mark(event: &str, interval: &str, focused: bool) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis();
    println!(
        "{{\"event\":\"{event}\",\"interval\":\"{interval}\",\"ms\":{now},\"focused\":{focused}}}"
    );
}

fn rename_after(
    window: &Weak<PendingReaderWindow>,
    delay: u64,
    interval: &'static str,
    label: String,
) {
    let window = window.clone();
    slint::Timer::single_shot(Duration::from_millis(delay), move || {
        if let Some(app) = window.upgrade() {
            app.set_button_label(label.into());
            mark("rename", interval, app.get_button_focused());
        }
    });
}

fn run_interval(
    window: Weak<PendingReaderWindow>,
    mut intervals: VecDeque<(String, Duration)>,
    gap: Duration,
    naming: Option<&'static str>,
) {
    let Some(app) = window.upgrade() else {
        return;
    };
    let Some((name, hold)) = intervals.pop_front() else {
        mark("done", "", app.get_button_focused());
        slint::quit_event_loop().expect("stop the pending reader fixture");
        return;
    };
    app.set_busy(true);
    mark("pending-on", &name, app.get_button_focused());
    if name == "sustain" {
        if let Some(noun) = naming {
            rename_after(&window, 1250, "during-progress", format!("Updated {noun}"));
            rename_after(&window, 1800, "restore-progress", format!("Archive {noun}"));
        }
    }
    slint::Timer::single_shot(hold, move || {
        if let Some(app) = window.upgrade() {
            app.set_busy(false);
            mark("pending-off", &name, app.get_button_focused());
            if intervals.is_empty() {
                let noun = naming.unwrap_or("samples");
                rename_after(&window, 80, "near-completion", format!("Review {noun}"));
                rename_after(&window, 650, "idle", format!("Save {noun}"));
            }
            slint::Timer::single_shot(gap, move || run_interval(window, intervals, gap, naming));
        }
    });
}

fn main() -> Result<(), slint::PlatformError> {
    if std::env::args().nth(1).as_deref() == Some("--retain-executable") {
        let path = std::env::args_os()
            .nth(2)
            .expect("fixture executable destination");
        let mut output = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .expect("create the retained staged executable");
        let mut source = std::fs::File::open(std::env::current_exe().expect("fixture executable"))
            .expect("open the staged executable");
        std::io::copy(&mut source, &mut output).expect("retain the staged executable");
        return Ok(());
    }
    let spec = std::env::var("CHROVELLEAF_READER_INTERVALS").expect("fixture intervals");
    let mut intervals = Some(
        spec.split(',')
            .map(|entry| {
                let (name, hold) = entry
                    .split_once(':')
                    .expect("interval must have a name and delay");
                assert!(name.bytes().all(|c| c.is_ascii_lowercase() || c == b'-'));
                (
                    name.to_owned(),
                    Duration::from_millis(hold.parse().expect("interval hold in milliseconds")),
                )
            })
            .collect(),
    );
    let gap = Duration::from_millis(
        std::env::var("CHROVELLEAF_READER_GAP_MS")
            .expect("fixture gap")
            .parse()
            .expect("gap in milliseconds"),
    );
    let app = PendingReaderWindow::new()?;
    let naming = match std::env::var("CHROVELLEAF_READER_NAMING").as_deref() {
        Ok("contents") => Some("samples"),
        Ok("explicit") => Some("command"),
        Err(_) => None,
        _ => panic!("use contents or explicit reader naming"),
    };
    if naming == Some("command") {
        app.set_explicit_name(true);
        app.set_button_label("Archive command".into());
    }
    let window = app.as_weak();
    app.on_start(move || {
        if let Some(intervals) = intervals.take() {
            run_interval(window.clone(), intervals, gap, naming);
        }
    });
    slint::Timer::single_shot(Duration::from_secs(35), || {
        slint::quit_event_loop().expect("stop an idle pending reader fixture");
    });
    app.run()
}
