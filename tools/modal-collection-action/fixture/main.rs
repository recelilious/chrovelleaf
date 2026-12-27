// SPDX-License-Identifier: Apache-2.0
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, ModelRc, Timer, TimerMode, VecModel};
use std::{
    error::Error,
    fs,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

slint::include_modules!();

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let directory = PathBuf::from(args.next().ok_or("supply an existing receipt directory")?);
    let flags: Vec<_> = args.collect();
    let frameless = flags.iter().any(|arg| arg == "--frameless");
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let host = MainWindow::new()?;
    let sibling = SiblingWindow::new()?;
    host.set_frameless(frameless);
    host.set_instant_dialog(flags.iter().any(|arg| arg == "--instant-dialog"));
    host.set_guard_actions(flags.iter().any(|arg| arg == "--guard-actions"));
    sibling.set_frameless(frameless);
    let rows: Vec<_> = (0..16)
        .map(|i| ListViewRow {
            key: i.to_string().into(),
            label: format!("Item {}", i + 1).into(),
            ..Default::default()
        })
        .collect();
    host.set_rows(ModelRc::from(Rc::new(VecModel::from(rows))));
    host.show()?;

    let main = host.as_weak();
    let side = sibling.as_weak();
    let delayed_sibling = side.clone();
    Timer::single_shot(Duration::from_millis(300), move || {
        if let Some(window) = delayed_sibling.upgrade() {
            window.show().expect("show the fixture sibling");
        }
    });
    let receipt = directory.join("state.json");
    let command = directory.join("quit");
    let fixture_request = directory.join("fixture-request");
    let mut exit_started: Option<Instant> = None;
    let started = Instant::now();
    let timer = Timer::default();
    Timer::single_shot(Duration::from_secs(180), || {
        slint::quit_event_loop().expect("timed fixture shutdown");
    });
    timer.start(TimerMode::Repeated, Duration::from_millis(23), move || {
        let (Some(main), Some(side)) = (main.upgrade(), side.upgrade()) else { return };
        if command.is_file() {
            slint::quit_event_loop().expect("requested fixture shutdown");
            return;
        }
        if let Ok(request) = fs::read_to_string(&fixture_request) {
            fs::remove_file(&fixture_request).expect("consume fixture request");
            match request.as_str() {
                "select" => main.invoke_set_fixture_selection(true),
                "clear" => main.invoke_set_fixture_selection(false),
                "focus-copy" => {
                    // Press within Copy and release outside to focus it without invoking.
                    let button = PointerEventButton::Left;
                    let position = slint::LogicalPosition::new(350., 246.);
                    main.window().dispatch_event(WindowEvent::PointerMoved { position });
                    main.window().dispatch_event(WindowEvent::PointerPressed {
                        position,
                        button,
                    });
                    let outside = slint::LogicalPosition::new(1., 1.);
                    main.window().dispatch_event(WindowEvent::PointerMoved { position: outside });
                    main.window().dispatch_event(WindowEvent::PointerReleased {
                        position: outside,
                        button,
                    });
                }
                "activate-focused" => {
                    let enter = slint::SharedString::from(char::from(Key::Return));
                    main.window().dispatch_event(WindowEvent::KeyPressed { text: enter.clone() });
                    main.window().dispatch_event(WindowEvent::KeyReleased { text: enter });
                }
                _ => panic!("unknown fixture request"),
            }
        }
        let shown = main.get_shown();
        let presented = main.get_presented();
        let exit_ms = if presented && !shown {
            exit_started.get_or_insert_with(Instant::now).elapsed().as_millis()
        } else {
            exit_started = None;
            0
        };
        let payload = format!(
            concat!("{{\"shown\":{},\"presented\":{},\"modalOpen\":{},\"modalFocus\":{},\"originFocus\":{},",
                "\"copies\":{},\"clears\":{},\"exitingCopies\":{},\"modalActions\":{},\"siblingActions\":{},\"exitMs\":{},",
                "\"modalPresented\":{},\"modalOpacity\":{},\"modalY\":{},\"modalCloses\":{},",
                "\"toolbarExitingAtClose\":{},\"restoreRequests\":{},",
                "\"openerEligible\":{},\"restoreAccepted\":{},\"openerActivations\":{},\"elapsedMs\":{}}}"),
            shown, presented, main.get_modal_open(), main.get_modal_focus(), main.get_origin_focus(),
            main.get_copies(), main.get_clears(), main.get_exiting_copies(), main.get_modal_actions(), side.get_actions(), exit_ms,
            main.get_modal_presented(), main.get_modal_opacity(), main.get_modal_y(), main.get_modal_closes(),
            main.get_toolbar_exiting_at_close(),
            main.get_restore_requests(), main.get_opener_eligible(), main.get_restore_accepted(),
            main.get_opener_activations(), started.elapsed().as_millis(),
        );
        fs::write(&receipt, payload).expect("write fixture state");
    });
    slint::run_event_loop()?;
    Ok(())
}
