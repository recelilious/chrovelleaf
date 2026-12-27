// SPDX-License-Identifier: Apache-2.0
use slint::{ComponentHandle, Timer, TimerMode};
use std::{error::Error, fs, path::PathBuf, time::Duration};

slint::include_modules!();

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let directory = PathBuf::from(args.next().ok_or("supply an existing receipt directory")?);
    let flags = args.collect::<Vec<_>>();
    let frameless = flags.iter().any(|argument| argument == "--frameless");
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let host = MainWindow::new()?;
    let sibling = SiblingWindow::new()?;
    host.set_frameless(frameless);
    host.set_guard_actions(flags.iter().any(|argument| argument == "--guard-actions"));
    sibling.set_frameless(frameless);
    sibling.show()?;
    host.show()?;
    let main = host.as_weak();
    let side = sibling.as_weak();
    let receipt = directory.join("state.json");
    let command = directory.join("command.txt");
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(23), move || {
        let (Some(main), Some(side)) = (main.upgrade(), side.upgrade()) else { return };
        if let Ok(step) = fs::read_to_string(&command) {
            let _ = fs::remove_file(&command);
            match step.trim() {
                "reverse-outer" => main.set_outer_open(true),
                "disable-origin" => main.set_origin_disabled(true),
                "dismiss-popover" => main.set_popover_open(false),
                "quit" => { slint::quit_event_loop().unwrap(); }
                _ => panic!("unrecognized fixture step: {step}"),
            }
        }
        fs::write(&receipt, format!(
            concat!(
                "{{\"background\":{},\"outer\":{},\"inner\":{},\"sibling\":{},\"popover\":{},",
                "\"outerOpen\":{},\"innerOpen\":{},\"popoverOpen\":{},\"originFocus\":{},\"nestedFocus\":{},",
                "\"backgroundFocus\":{},\"outerOpacity\":{},\"outerRestores\":{},\"originDisabled\":{}}}"
            ),
            main.get_background_count(), main.get_outer_count(), main.get_inner_count(), side.get_sibling_count(),
            main.get_popover_count(), main.get_outer_open(), main.get_inner_open(), main.get_popover_open(),
            main.get_origin_focused(), main.get_nested_origin_focused(),
            main.get_background_focused(), main.get_outer_opacity(), main.get_outer_restores(),
            main.get_origin_disabled(),
        )).expect("write fixture state");
    });
    slint::run_event_loop()?;
    Ok(())
}
