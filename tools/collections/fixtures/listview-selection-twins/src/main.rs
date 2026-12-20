// SPDX-License-Identifier: Apache-2.0
use slint::ComponentHandle;
use std::{fs, path::PathBuf, time::Duration};

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let directory = PathBuf::from(std::env::args_os().nth(1).expect("evidence directory"));
    let view = PairWindow::new()?;
    view.show()?;
    view.invoke_focus_copy();

    let weak = view.as_weak();
    let timer = slint::Timer::default();
    let mut last_command = String::new();
    timer.start(
        slint::TimerMode::Repeated,
        Duration::from_millis(30),
        move || {
            let command = fs::read_to_string(directory.join("command")).unwrap_or_default();
            if command.is_empty() || command == last_command {
                return;
            }
            let fields: Vec<_> = command.split_whitespace().collect();
            let [serial, left, right] = fields.as_slice() else {
                panic!("expected a serial and two Boolean selection values");
            };
            let view = weak.unwrap();
            view.invoke_select_pair(left.parse().unwrap(), right.parse().unwrap());
            let receipt = format!(
                "{} {} {}",
                serial,
                view.get_left_selected(),
                view.get_right_selected()
            );
            fs::write(directory.join("receipt.tmp"), receipt).unwrap();
            fs::rename(directory.join("receipt.tmp"), directory.join("receipt")).unwrap();
            last_command = command;
        },
    );
    slint::run_event_loop()
}
