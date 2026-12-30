use chrovelleaf::text_fields;
use slint::{ComponentHandle, Model, ModelRc, VecModel};

slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;
#[cfg(all(feature = "ime-editor-trace", target_os = "windows"))]
mod ime_editors;
#[cfg(all(feature = "unicode-packet-probe", target_os = "windows"))]
mod unicode_packets;
#[cfg(all(feature = "unicode-packet-probe", target_os = "windows"))]
mod winit_packets;

fn main() -> Result<(), slint::PlatformError> {
    #[cfg(all(feature = "ime-editor-trace", target_os = "windows"))]
    {
        let mut args = std::env::args_os().skip(1);
        if let Some(mode) = args.next() {
            #[cfg(feature = "unicode-packet-probe")]
            if mode == "--unicode-packets" || mode == "--winit-packet-events" {
                let exchange = args.next().expect("Unicode packet exchange directory");
                let previous = args.next().expect("original window");
                let owner = args.next().expect("original window process");
                let previous = previous.to_str().unwrap().parse().unwrap();
                let owner = owner.to_str().unwrap().parse().unwrap();
                if mode == "--winit-packet-events" {
                    winit_packets::run(exchange.into(), previous, owner)
                        .expect("run the winit packet trace");
                    return Ok(());
                }
                return unicode_packets::run(exchange.into(), previous, owner);
            }
            #[cfg(feature = "unicode-packet-probe")]
            if mode == "--unicode-packet-paste" {
                return unicode_packets::paste();
            }
            if mode == "--ime-password" {
                return ime_editors::masked(args.next().expect("IME state file").into());
            }
            let search_only = mode == "--ime-search";
            if search_only || mode == "--ime-editors" {
                return ime_editors::run(args.next().expect("IME state file").into(), search_only);
            }
        }
    }
    #[cfg(feature = "fixture")]
    let mut args = std::env::args_os().skip(1);
    #[cfg(feature = "fixture")]
    let mode = args.next();
    #[cfg(not(feature = "fixture"))]
    let mode = std::env::args_os().nth(1);
    if mode.as_deref().is_some_and(|arg| arg == "--password") {
        return PasswordWindow::new()?.run();
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--password-isolated")
    {
        i_slint_backend_testing::init_no_event_loop();
        let app = PasswordWindow::new()?;
        app.show()?;
        fixture::verify_password(&app);
        return app.hide();
    }
    #[cfg(feature = "fixture")]
    if mode
        .as_deref()
        .is_some_and(|arg| arg == "--selection-history")
    {
        let profile = args
            .next()
            .expect("stock or extended selection history profile");
        let extended = match profile.to_str() {
            Some("stock") => false,
            Some("extended") => true,
            _ => panic!("expected stock or extended selection history profile"),
        };
        i_slint_backend_testing::init_no_event_loop();
        let app = application()?;
        app.show()?;
        fixture::verify_selection_history(&app, extended);
        app.hide()?;
        return Ok(());
    }
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--isolated") {
        i_slint_backend_testing::init_no_event_loop();
        let app = application()?;
        app.show()?;
        fixture::verify(&app, true);
        app.hide()?;
        let form_app = application()?;
        form_app.show()?;
        fixture::verify_form_revalidation(&form_app);
        return Ok(());
    }

    let app = application()?;
    #[cfg(feature = "fixture")]
    if mode.as_deref().is_some_and(|arg| arg == "--capture") {
        let output = args.next().expect("capture directory");
        app.set_frameless(
            args.next()
                .as_deref()
                .is_some_and(|arg| arg == "--frameless"),
        );
        return fixture::run_windowed_fixture(app, output.into());
    }
    #[cfg(all(feature = "fixture", target_os = "windows"))]
    if mode.as_deref().is_some_and(|arg| arg == "--ime-observe") {
        let output = args.next().expect("IME state file");
        let timer = slint::Timer::default();
        let weak = app.as_weak();
        timer.start(
            slint::TimerMode::Repeated,
            std::time::Duration::from_millis(75),
            move || {
                let Some(app) = weak.upgrade() else {
                    return;
                };
                let state = format!(
                    "{}\n{}\n{}\n",
                    app.get_search_value(),
                    app.get_events().row_count(),
                    app.get_search_focused()
                );
                std::fs::write(&output, state).expect("write the IME fixture state");
            },
        );
        return app.run();
    }
    app.run()
}

fn application() -> Result<FieldWindow, slint::PlatformError> {
    let app = FieldWindow::new()?;
    app.global::<FormSupport>().on_evaluate(evaluate_form);
    Ok(app)
}

fn evaluate_form(fields: ModelRc<FormField>, mode: FormValidation) -> FormEvaluation {
    let fields = fields.iter().map(|field| text_fields::Field {
        name: field.name,
        value: field.value,
        enabled: field.enabled,
        read_only: field.read_only,
        required: field.required,
        invalid: field.invalid,
    });
    match text_fields::evaluate(fields, mode == FormValidation::Native) {
        Ok(entries) => FormEvaluation {
            ready: true,
            invalid_index: -1,
            values: ModelRc::new(VecModel::from(
                entries
                    .into_iter()
                    .map(|(name, value)| FormValue { name, value })
                    .collect::<Vec<_>>(),
            )),
        },
        Err(index) => FormEvaluation {
            ready: true,
            invalid_index: index as i32,
            values: ModelRc::default(),
        },
    }
}
