use crate::{
    log, log_drop, ChrovelleafTheme, Trace, TransferDestination, TransferSource, TransferVisuals,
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
    source.show()?;
    target.show()?;
    let source_ref = source.as_weak();
    let target_ref = target.as_weak();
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
        let wrapped = target.invoke_is_active(1) && target.invoke_is_focused(1);
        key(target.window(), Key::Escape);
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
        if accepted && retained && skipped && wrapped && canceled && correct_events {
            *timer_outcome.borrow_mut() = Ok(());
        }
        slint::quit_event_loop().expect("stop managed trace");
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
