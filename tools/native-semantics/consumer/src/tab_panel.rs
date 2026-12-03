// SPDX-License-Identifier: Apache-2.0

use crate::StatefulTabs;
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, SharedString, Timer, TimerMode};
use std::path::PathBuf;
use std::time::Duration;

fn seed(window: &StatefulTabs) {
    window.invoke_focus_draft();
    let left: SharedString = Key::LeftArrow.into();
    for text in ["a".into(), "b".into(), "c".into(), left] {
        window
            .window()
            .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
        window
            .window()
            .dispatch_event(WindowEvent::KeyReleased { text });
    }
}

pub fn run(mode: &str, commands: Option<PathBuf>) -> Result<(), slint::PlatformError> {
    assert!(["live", "single", "dual"].contains(&mode));
    let live = mode == "live";
    let dual = mode == "dual";
    let window = StatefulTabs::new()?;
    window.set_duplicated(dual);
    window.show()?;
    let timer = Timer::default();
    if live {
        let commands = commands.expect("supply the probe command file in live mode");
        let weak = window.as_weak();
        timer.start(TimerMode::Repeated, Duration::from_millis(40), move || {
            let Ok(command) = std::fs::read_to_string(&commands) else {
                return;
            };
            std::fs::remove_file(&commands).unwrap();
            let window = weak.unwrap();
            match command.trim() {
                "narrow" => window.set_tab_width(110.),
                "wide" => window.set_tab_width(320.),
                "quit" => slint::quit_event_loop().unwrap(),
                command => panic!("unexpected probe command {command}"),
            }
        });
    }
    let weak = window.as_weak();
    Timer::single_shot(Duration::from_millis(1000), move || {
        let window = weak.unwrap();
        seed(&window);
        if live {
            return;
        }
        assert!(!window.get_collapsed());
        println!("wide\t{}", window.get_snapshot());
        window.set_tab_width(110.);
        Timer::single_shot(Duration::from_millis(200), move || {
            assert!(window.get_collapsed());
            println!("narrow\t{}", window.get_snapshot());
            window.set_tab_width(320.);
            Timer::single_shot(Duration::from_millis(200), move || {
                assert!(!window.get_collapsed());
                println!("restored\t{}", window.get_snapshot());
                slint::quit_event_loop().unwrap();
            });
        });
    });
    slint::run_event_loop()
}
