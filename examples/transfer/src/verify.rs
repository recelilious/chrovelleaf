use crate::{
    log, log_drop, ChrovelleafTheme, DropOperation, Trace, TransferDestination, TransferItem,
    TransferKind, TransferSource, TransferVisuals,
};
use slint::platform::WindowEvent;
use slint::{ComponentHandle, LogicalSize};
use std::{error::Error, fs, io::Write, path::PathBuf, time::Duration};

fn key(window: &slint::Window, key: slint::platform::Key) {
    window.dispatch_event(WindowEvent::KeyPressed { text: key.into() });
    window.dispatch_event(WindowEvent::KeyReleased { text: key.into() });
}

pub fn run(
    source: &TransferSource,
    target: &TransferDestination,
    trace: Trace,
) -> Result<(), Box<dyn Error>> {
    if cfg!(target_os = "linux") {
        source.set_undecorated(true);
        target.set_undecorated(true);
    }
    source.show()?;
    target.show()?;
    let source_ref = source.as_weak();
    let target_ref = target.as_weak();
    let requests = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    source.on_choose({
        let requests = requests.clone();
        let trace = trace.clone();
        move |id| {
            requests.borrow_mut().push(id);
            log(&trace, format!("test-choose:{id}"));
        }
    });
    target.on_entered({
        let trace = trace.clone();
        move |index| log(&trace, format!("enter:{index}"))
    });
    target.on_exited({
        let trace = trace.clone();
        move |index| log(&trace, format!("exit:{index}"))
    });
    target.on_dropped({
        let trace = trace.clone();
        move |zone, items, operation| log_drop(&trace, zone, &items, operation)
    });
    target.on_moved({
        let trace = trace.clone();
        move |index| log(&trace, format!("move:{index}"))
    });
    target.on_activated({
        let trace = trace.clone();
        move |index| log(&trace, format!("activate:{index}"))
    });
    let outcome = std::rc::Rc::new(std::cell::RefCell::new(Err("managed trace did not run")));
    let timer_outcome = outcome.clone();
    slint::Timer::single_shot(Duration::from_secs(2), move || {
        use slint::platform::Key;
        let (source, target) = (source_ref.unwrap(), target_ref.unwrap());
        source
            .window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        target
            .window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        trace.borrow_mut().clear();
        source.invoke_focus_source();
        key(source.window(), Key::Return);
        let accepted = target.invoke_is_active(0) && target.invoke_is_focused(0);
        key(target.window(), Key::Return);
        let retained = target.invoke_is_focused(0) && !target.invoke_is_active(0);
        source.invoke_focus_source();
        target.set_first_types(["image/*".into()].as_slice().into());
        key(source.window(), Key::Return);
        let skipped = !target.invoke_is_active(0) && target.invoke_is_focused(1);
        key(target.window(), Key::Tab);
        let wrapped = !target.invoke_is_active(1) && source.get_dragging();
        key(source.window(), Key::Escape);
        let canceled = !source.get_dragging() && !target.invoke_is_active(1);
        key(source.window(), Key::Return);
        key(target.window(), Key::Return);
        let correct_events = trace.borrow().as_slice()
            == [
                "start",
                "enter:0",
                "drop:0:Copy:text=Transfer text,Path=Sample 文.txt",
                "exit:0",
                "start",
                "enter:1",
                "exit:1",
                "cancel",
                "start",
                "enter:1",
                "drop:1:Copy:text=Transfer text",
                "exit:1",
            ];
        println!("managed-assertions accepted={accepted} retained={retained} skipped={skipped} wrapped={wrapped} canceled={canceled} events={correct_events}");
        trace.borrow_mut().clear();
        let file = slint::SharedString::from("Sample 文.txt");
        source.invoke_focus_chooser();
        key(source.window(), Key::Return);
        source.invoke_request_chooser();
        let request = requests.borrow().first().copied();
        if let Some(id) = request {
            source.invoke_finish(id + 1, [file.clone()].as_slice().into());
            source.invoke_finish(id, [file.clone()].as_slice().into());
            key(source.window(), Key::Space);
            source.invoke_finish(id + 1, [file].as_slice().into());
            key(source.window(), Key::Return);
            source.invoke_finish(id + 2, Default::default());
        }
        let chooser = trace.borrow().as_slice()
            == [
                "test-choose:1",
                "restore-chooser",
                "selected:Sample 文.txt",
                "test-choose:2",
                "restore-chooser",
                "selected:Sample 文.txt",
                "test-choose:3",
                "restore-chooser",
                "cancel-chooser",
            ];
        println!("chooser-assertions scoped-keyboard-and-completion={chooser}");
        let disabled_chooser = verify_disabled_chooser(&source, &trace);
        trace.borrow_mut().clear();
        let suppressed = disable_active_zone(&target);
        let verified =
            accepted && retained && skipped && wrapped && canceled && correct_events && chooser;
        slint::Timer::single_shot(Duration::from_millis(20), move || {
            let disabled_drop = suppressed && trace.borrow().as_slice() == ["enter:0", "exit:0"];
            println!(
                "disabled-assertions chooser={disabled_chooser} drop={disabled_drop} events={:?}",
                *trace.borrow()
            );
            if verified && disabled_chooser && disabled_drop {
                *timer_outcome.borrow_mut() = Ok(());
            }
            slint::quit_event_loop().expect("stop managed trace");
        });
    });
    // Damage each drawable periodically so the protocol smoke helper also
    // observes the software renderer's accumulated frame report.
    let refresh = slint::Timer::default();
    let source_ref = source.as_weak();
    refresh.start(
        slint::TimerMode::Repeated,
        Duration::from_millis(60),
        move || {
            if let Some(source) = source_ref.upgrade() {
                source.window().request_redraw();
            }
        },
    );
    slint::run_event_loop()?;
    let result = *outcome.borrow();
    Ok(result?)
}

fn verify_disabled_chooser(source: &TransferSource, trace: &Trace) -> bool {
    use slint::platform::Key;
    trace.borrow_mut().clear();
    source.set_chooser_enabled(false);
    source.invoke_focus_chooser();
    for pressed in [Key::Return, Key::Space] {
        key(source.window(), pressed);
    }
    source.invoke_request_chooser();
    source.invoke_finish(4, Default::default());
    let suppressed = trace.borrow().is_empty();

    source.set_chooser_enabled(true);
    source.invoke_request_chooser();
    source.set_chooser_enabled(false);
    source.invoke_finish(4, Default::default());
    source.invoke_finish(4, Default::default());
    source.invoke_request_chooser();
    suppressed && trace.borrow().as_slice() == ["test-choose:4", "cancel-chooser"]
}

fn disable_active_zone(target: &TransferDestination) -> bool {
    target.invoke_target(0, DropOperation::Copy);
    let active_before_disable = target.invoke_is_active(0);
    target.invoke_focus_destination(0);
    target.set_first_enabled(false);
    let cleared = !target.invoke_is_active(0);
    target.invoke_target(0, DropOperation::Copy);
    target.invoke_move_and_activate_first();
    let rows = [TransferItem {
        key: "disabled".into(),
        kind: TransferKind::Text,
        mime_type: "text/plain".into(),
        data: "Rejected".into(),
    }];
    target.invoke_deliver(0, rows.as_slice().into());
    key(target.window(), slint::platform::Key::Return);
    active_before_disable && cleared && !target.invoke_is_active(0)
}

pub fn visuals(dark: bool, font: &str, directory: PathBuf) -> Result<(), Box<dyn Error>> {
    let ui = TransferVisuals::new()?;
    ui.global::<ChrovelleafTheme>().set_dark(dark);
    ui.global::<ChrovelleafTheme>().set_font_family(font.into());
    ui.window().set_size(LogicalSize::new(640.0, 440.0));
    ui.show()?;
    let weak = ui.as_weak();
    let result = std::rc::Rc::new(std::cell::RefCell::new(Ok(())));
    let timer_result = result.clone();
    slint::Timer::single_shot(Duration::from_millis(350), move || {
        let ui = weak.unwrap();
        ui.window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        ui.invoke_prepare();
        slint::Timer::single_shot(Duration::from_millis(100), move || {
            *timer_result.borrow_mut() = snapshot(&ui, directory);
            slint::quit_event_loop().expect("stop matrix");
        });
    });
    slint::run_event_loop()?;
    let outcome = std::mem::replace(&mut *result.borrow_mut(), Ok(()));
    outcome
}

fn snapshot(ui: &TransferVisuals, output: PathBuf) -> Result<(), Box<dyn Error>> {
    let pixels = ui.window().take_snapshot()?;
    let mut file = fs::File::create(output)?;
    writeln!(file, "{} {}", pixels.width(), pixels.height())?;
    file.write_all(pixels.as_bytes())?;
    Ok(())
}
