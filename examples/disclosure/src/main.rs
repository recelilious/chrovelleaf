use slint::{ComponentHandle, Timer};
use std::path::PathBuf;
use std::time::Duration;

slint::include_modules!();
mod accordion_parts;
mod disclosure_focus;
mod disclosure_transition;
mod tabs_overflow;
mod trace;

fn main() -> Result<(), slint::PlatformError> {
    let mut args = std::env::args_os().skip(1);
    let Some(mode) = args.next() else {
        return Example::new()?.run();
    };
    if mode == "--headless" {
        i_slint_backend_testing::init_no_event_loop();
        trace::run(true, None);
        tabs_overflow::check_standalone_tab()?;
        return Ok(());
    }
    if mode == "--accordion-parts" {
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return accordion_parts::run(output);
    }
    if mode == "--interruption-profile" {
        let control = args
            .next()
            .and_then(|value| value.into_string().ok())
            .expect("supply a control");
        let profile = args
            .next()
            .and_then(|value| value.into_string().ok())
            .expect("supply a profile");
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return accordion_parts::run_profile(&control, &profile, output);
    }
    if mode == "--focus-interruption" {
        let control = args
            .next()
            .and_then(|value| value.into_string().ok())
            .expect("supply a control");
        let policy = args
            .next()
            .and_then(|value| value.into_string().ok())
            .expect("supply stock or policy");
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return disclosure_focus::run(&control, &policy, output);
    }
    if mode == "--transition-clock" || mode == "--transition-live" {
        let control = args
            .next()
            .and_then(|s| s.into_string().ok())
            .expect("supply a control");
        let profile = args
            .next()
            .and_then(|s| s.into_string().ok())
            .expect("supply a profile");
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return disclosure_transition::run(
            &control,
            &profile,
            output,
            mode == "--transition-clock",
        );
    }
    if mode == "--tabs-demo" {
        let app = TabsOverflowExample::new()?;
        app.set_demo(true);
        app.set_selected_key("a".into());
        return app.run();
    }
    if mode == "--tabs-dynamic-titles" {
        return tabs_overflow::run_dynamic_titles();
    }
    if mode == "--standalone-tab" {
        return StandaloneTabExample::new()?.run();
    }
    if mode == "--tab-panel-reader" {
        return tabs_overflow::run_reader(
            args.next()
                .map(PathBuf::from)
                .expect("supply a session directory"),
        );
    }
    if mode == "--tabs-overflow" {
        let profile = args
            .next()
            .and_then(|value| value.into_string().ok())
            .expect("supply an overflow profile");
        let output = args
            .next()
            .map(PathBuf::from)
            .expect("supply an output directory");
        return tabs_overflow::run(profile, output);
    }
    if mode == "--tabs-accessibility" {
        let commands = args
            .next()
            .map(PathBuf::from)
            .expect("supply the native probe command path");
        return tabs_overflow::run_accessibility(commands);
    }
    let profile = if mode == "--trace-profile" {
        let theme = args.next().expect("supply a trace profile");
        Some(
            *trace::PROFILES
                .iter()
                .find(|&&name| theme == name)
                .expect("unknown trace profile"),
        )
    } else {
        assert_eq!(
            mode, "--trace",
            "use --headless, --trace, --trace-profile, --accordion-parts, --interruption-profile, --tabs-demo, --tabs-dynamic-titles, --tabs-overflow, or --tabs-accessibility"
        );
        None
    };
    let output = args.next().map(PathBuf::from);
    let app = Example::new()?;
    if let Some(theme) = profile {
        trace::configure(&app, theme);
    }
    app.show()?;
    let weak = app.as_weak();
    let startup = if profile.is_some() { 1100 } else { 550 };
    Timer::single_shot(Duration::from_millis(startup), move || {
        slint::invoke_from_event_loop(move || {
            let app = weak.unwrap();
            if let Some(theme) = profile {
                trace::run_profile(app.clone_strong(), false, output.as_deref(), theme);
                // Let the real compositor present the final state after the synchronous trace.
                app.window().request_redraw();
                Timer::single_shot(Duration::from_millis(500), move || {
                    app.hide().unwrap();
                    slint::quit_event_loop().unwrap();
                });
            } else {
                trace::run(false, output.as_deref());
                app.hide().unwrap();
                slint::quit_event_loop().unwrap();
            }
        })
        .unwrap();
    });
    slint::run_event_loop()
}
