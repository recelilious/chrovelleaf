use crate::{NumericStepperProvider, NumericValue};
use i_slint_core::accessibility::AccessibleStringProperty;
use i_slint_core::window::WindowInner;
use slint::{ComponentHandle, Timer, TimerMode};
use std::cell::{Cell, RefCell};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

fn respond(
    app: &NumericStepperProvider,
    directory: &Path,
    sequence: usize,
    changes: usize,
) -> io::Result<()> {
    let window = WindowInner::from_pub(app.window());
    let focused = window.focus_item.borrow().upgrade();
    let owner = match focused.as_ref() {
        Some(item) => item
            .accessible_string_property(AccessibleStringProperty::Label)
            .unwrap_or_else(|| "<unnamed>".into()),
        None => "<none>".into(),
    };
    let response = format!(
        "{owner}\t{}\t{changes}\t{}\t{}\n",
        app.get_number().value,
        app.get_disabled(),
        app.get_editor_focused()
    );
    let temporary = directory.join(format!("{sequence}.tmp"));
    fs::write(&temporary, response)?;
    fs::rename(temporary, directory.join(format!("{sequence}.state")))
}

pub fn run(
    directory: PathBuf,
    frameless: bool,
    guard_modal_background: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(&directory)?;
    let app = NumericStepperProvider::new()?;
    app.set_number(NumericValue {
        has_value: true,
        value: 7.,
    });
    app.set_frameless(frameless);
    app.set_guard_modal_background(guard_modal_background);
    let changes = Rc::new(Cell::new(0));
    let changed = changes.clone();
    app.on_number_event(move |_| changed.set(changed.get() + 1));
    let handle = app.as_weak();
    let sequence = Cell::new(1);
    let failure = Rc::new(RefCell::new(None));
    let callback_failure = failure.clone();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(20), move || {
        let index = sequence.get();
        let request = match fs::read_to_string(directory.join(format!("{index}.command"))) {
            Ok(request) => request,
            Err(error) if error.kind() == ErrorKind::NotFound => return,
            Err(error) => {
                *callback_failure.borrow_mut() = Some(error);
                slint::quit_event_loop().unwrap();
                return;
            }
        };
        sequence.set(index + 1);
        let app = handle.unwrap();
        let command = request.trim();
        match command {
            "reset" => {
                app.set_disabled(false);
                app.set_number(NumericValue {
                    has_value: true,
                    value: 7.,
                });
                changes.set(0);
            }
            "disable" => app.set_disabled(true),
            "enable" => app.set_disabled(false),
            "open-modal" => app.set_modal_open(true),
            "sample" | "quit" => (),
            _ => {
                *callback_failure.borrow_mut() =
                    Some(io::Error::other(format!("Invalid request {command:?}")));
                slint::quit_event_loop().unwrap();
                return;
            }
        }
        let path = directory.clone();
        let count = changes.clone();
        let failure = callback_failure.clone();
        let quit = command == "quit";
        Timer::single_shot(Duration::from_millis(70), move || {
            if let Err(error) = respond(&app, &path, index, count.get()) {
                *failure.borrow_mut() = Some(error);
            }
            if quit || failure.borrow().is_some() {
                slint::quit_event_loop().unwrap();
            }
        });
    });
    app.run()?;
    if let Some(error) = failure.borrow_mut().take() {
        return Err(error.into());
    }
    Ok(())
}
