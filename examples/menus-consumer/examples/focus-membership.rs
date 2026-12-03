// SPDX-License-Identifier: Apache-2.0
use slint::{ComponentHandle, Timer, TimerMode};
use std::{cell::Cell, fs, path::PathBuf, time::Duration};

slint::slint! {
    #[edition = "1.19"]
    export component FocusMembershipWindow inherits Window {
        title: "Chrovelleaf focus membership";
        width: 640px;
        height: 470px;
        no-frame: true;
        in property <int> count;

        public function move-focus(endpoint: int) {
            if (endpoint == 0) { first.focus(); }
            else if (endpoint == 1) { middle.focus(); }
            else { last.focus(); }
        }

        first := FocusScope {
            x: 32px; y: 32px; width: 120px; height: 30px;
            accessible-role: button;
            accessible-label: "First endpoint";
        }
        for row[index] in floor(root.count / 2): Rectangle {
            x: 1px; y: 1px; width: 1px; height: 1px;
            accessible-role: button;
            accessible-label: "First half " + index;
        }
        middle := FocusScope {
            x: 32px; y: 72px; width: 120px; height: 30px;
            accessible-role: button;
            accessible-label: "Middle endpoint";
        }
        for row[index] in ceil(root.count / 2): Rectangle {
            x: 1px; y: 1px; width: 1px; height: 1px;
            accessible-role: button;
            accessible-label: "Second half " + index;
        }
        last := FocusScope {
            x: 32px; y: 112px; width: 120px; height: 30px;
            accessible-role: button;
            accessible-label: "Last endpoint";
        }
    }
}

fn main() -> Result<(), slint::PlatformError> {
    let mut args = std::env::args_os().skip(1);
    let directory = PathBuf::from(args.next().expect("output directory"));
    let count = args
        .next()
        .expect("row count")
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let window = FocusMembershipWindow::new()?;
    window.set_count(count);
    let steps = Cell::new(0);
    let timer = Timer::default();
    let weak = window.as_weak();
    timer.start(TimerMode::Repeated, Duration::from_millis(15), move || {
        if directory.join("request").exists() && steps.get() < 120 {
            let step = steps.get();
            weak.unwrap().invoke_move_focus(step % 3);
            steps.set(step + 1);
            if steps.get() == 120 {
                fs::write(directory.join("complete"), "120")
                    .expect("publish completed input count");
            }
        }
    });
    window.run()
}
