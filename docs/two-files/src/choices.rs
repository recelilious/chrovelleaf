use crate::{ChoicesWindow, ChrovelleafTheme, Result};
use slint::{
    platform::{Key, WindowEvent},
    ComponentHandle, Timer, TimerMode,
};
use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

const SAMPLE_NOTE: &str = "Sample note added by the local handler.";

struct ChoiceFile {
    key: &'static str,
    name: &'static str,
    heading: &'static str,
    common_lines: &'static str,
    saved_line: &'static str,
    current_line: &'static str,
    has_sample_note: bool,
}

impl ChoiceFile {
    fn preview(&self, view: &str) -> String {
        let mut text = match view {
            "saved" => format!(
                "{}\n{}\n{}",
                self.heading, self.common_lines, self.saved_line
            ),
            "changes" => format!("- {}\n+ {}", self.saved_line, self.current_line),
            _ => format!(
                "{}\n{}\n{}",
                self.heading, self.common_lines, self.current_line
            ),
        };
        if self.has_sample_note && view != "saved" {
            if view == "changes" {
                text.push_str("\n+ ");
            } else {
                text.push('\n');
            }
            text.push_str(SAMPLE_NOTE);
        }
        text
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Permission {
    Chat,
    Read,
    Edit,
}

impl Permission {
    fn from_key(key: &str) -> Option<Self> {
        match key {
            "chat" => Some(Self::Chat),
            "read" => Some(Self::Read),
            "edit" => Some(Self::Edit),
            _ => None,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Chat => "Chat",
            Self::Read => "Read",
            Self::Edit => "Edit",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Receipt {
    file: &'static str,
    permission: Permission,
    inspected: Option<&'static str>,
    appended_note: bool,
}

impl Receipt {
    fn detail(&self) -> String {
        match (self.permission, self.inspected, self.appended_note) {
            (Permission::Edit, Some(heading), true) => {
                format!("Inspected “{heading}”. Added a sample note.")
            }
            (Permission::Edit, Some(heading), false) => {
                format!("Inspected “{heading}”. Sample note already present.")
            }
            (Permission::Read, Some(heading), _) => format!("Inspected “{heading}”. Edit denied."),
            _ => "Replied without opening the file. Read and edit denied.".into(),
        }
    }
}

struct RequestHost {
    files: [ChoiceFile; 2],
    sent: usize,
    last_receipt: Option<Receipt>,
}

impl RequestHost {
    fn new() -> Self {
        Self {
            files: [
                ChoiceFile {
                    key: "notes",
                    name: "notes.txt",
                    heading: "Notes for the observatory",
                    common_lines: "Check the weather at dusk.",
                    saved_line: "Bring a flashlight.",
                    current_line: "Bring a red flashlight and a spare notebook.",
                    has_sample_note: false,
                },
                ChoiceFile {
                    key: "theme",
                    name: "theme.txt",
                    heading: "Colors for the sky map",
                    common_lines: "Night sky: indigo\nGuide stars: warm white",
                    saved_line: "Horizon: pale blue",
                    current_line: "Horizon: muted lavender",
                    has_sample_note: false,
                },
            ],
            sent: 0,
            last_receipt: None,
        }
    }

    fn publish_preview(&self, ui: &ChoicesWindow) {
        let key = ui.get_file_key();
        if let Some(file) = self.files.iter().find(|file| key == file.key) {
            let preview = file.preview(&ui.get_view_key());
            let numbers = (1..=preview.lines().count())
                .map(|number| number.to_string())
                .collect::<Vec<_>>()
                .join("\n");
            ui.set_preview_text(preview.into());
            ui.set_preview_numbers(numbers.into());
        }
    }

    fn send(&mut self, ui: &ChoicesWindow) {
        let Some(permission) = Permission::from_key(&ui.get_permission()) else {
            return;
        };
        let key = ui.get_file_key();
        let Some(file) = self.files.iter_mut().find(|file| key == file.key) else {
            return;
        };

        // The host enforces each operation on its in-memory files. View selection
        // and line numbers are presentation state and never authorize an operation.
        let inspected = if permission == Permission::Chat {
            None
        } else {
            Some(file.heading)
        };
        let append = permission == Permission::Edit && !file.has_sample_note;
        let receipt = Receipt {
            file: file.name,
            permission,
            inspected,
            appended_note: append,
        };
        ui.set_receipt_title(format!("{} request · {}", permission.label(), receipt.file).into());
        ui.set_receipt_detail(receipt.detail().into());
        self.sent += 1;
        self.last_receipt = Some(receipt);
        if append {
            file.has_sample_note = true;
            self.publish_preview(ui);
        }
    }
}

pub fn run(destination: Option<PathBuf>) -> Result<()> {
    let ui = ChoicesWindow::new()?;
    let host = Rc::new(RefCell::new(RequestHost::new()));
    host.borrow().publish_preview(&ui);

    let (state, weak) = (host.clone(), ui.as_weak());
    ui.on_preview_requested(move || state.borrow().publish_preview(&weak.unwrap()));

    let (state, weak) = (host.clone(), ui.as_weak());
    ui.on_request_sent(move || state.borrow_mut().send(&weak.unwrap()));

    if let Some(destination) = destination {
        ui.global::<ChrovelleafTheme>().set_reduced_motion(true);
        verify(&ui, host, destination)
    } else {
        ui.run()?;
        Ok(())
    }
}

fn verify(ui: &ChoicesWindow, host: Rc<RefCell<RequestHost>>, destination: PathBuf) -> Result<()> {
    ui.show()?;
    let result = Rc::new(RefCell::new(None));
    let (complete, weak) = (result.clone(), ui.as_weak());
    let mut phase = 0;
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
        let step = check_step(&weak.unwrap(), &host, &destination, phase);
        if phase == 8 || step.is_err() {
            complete.replace(Some(step));
            slint::quit_event_loop().expect("stop the control choices verification");
        }
        phase += 1;
    });
    slint::run_event_loop()?;
    timer.stop();
    ui.hide()?;
    result
        .replace(None)
        .ok_or("control choices verification closed early")??;
    println!("PASS keyboard choices, one Read receipt with edits denied, Chat isolation and idempotent Edit.");
    Ok(())
}

fn check_step(
    ui: &ChoicesWindow,
    host: &RefCell<RequestHost>,
    destination: &Path,
    phase: usize,
) -> Result<()> {
    match phase {
        0 => {
            ui.window()
                .dispatch_event(WindowEvent::WindowActiveChanged(true));
            ui.invoke_focus_before_files();
        }
        1 => {
            check(
                ui.get_file_key() == "notes" && ui.get_view_key() == "current",
                "start with the current notes",
            )?;
            key(ui, Key::Tab);
            check(ui.get_file_focused() == "notes", "Tab reaches notes.txt")?;
            key(ui, Key::RightArrow);
        }
        2 => {
            check(
                ui.get_file_key() == "theme" && ui.get_file_focused() == "theme",
                "Right opens theme.txt",
            )?;
            check(
                ui.get_preview_text().contains("muted lavender"),
                "the tab shows the current theme",
            )?;
            key(ui, Key::Tab);
            check(ui.get_view_focused() == "current", "Tab reaches Current")?;
            key(ui, Key::RightArrow);
            check(
                ui.get_view_key() == "current" && ui.get_view_focused() == "saved",
                "Right focuses Last saved",
            )?;
            key(ui, Key::Space);
        }
        3 => {
            check(
                ui.get_view_key() == "saved" && ui.get_preview_text().contains("pale blue"),
                "Space shows the saved theme",
            )?;
            key(ui, Key::RightArrow);
            check(
                ui.get_view_key() == "saved" && ui.get_view_focused() == "changes",
                "Right focuses Changes",
            )?;
            key(ui, Key::Space);
            key(ui, Key::Tab);
        }
        4 => {
            check(
                ui.get_preview_text() == "- Horizon: pale blue\n+ Horizon: muted lavender",
                "Changes shows the theme diff",
            )?;
            check(
                ui.get_permission_focused() == "chat" && ui.get_permission() == "chat",
                "Tab reaches Chat",
            )?;
            key(ui, Key::RightArrow);
        }
        5 => {
            check(
                ui.get_permission_focused() == "read" && ui.get_permission() == "read",
                "Right selects Read",
            )?;
            key(ui, Key::Tab);
            check(
                ui.get_toggle_focused() && !ui.get_show_line_numbers(),
                "Tab reaches the independent toggle",
            )?;
            key(ui, Key::Space);
        }
        6 => {
            check(ui.get_show_line_numbers(), "Space shows line numbers")?;
            check(
                ui.get_file_key() == "theme"
                    && ui.get_view_key() == "changes"
                    && ui.get_permission() == "read",
                "toggling line numbers leaves the file, view and permission intact",
            )?;
            key(ui, Key::Tab);
        }
        7 => {
            check(ui.get_send_focused(), "Tab reaches Send sample request")?;
            check(
                host.borrow().sent == 0,
                "choosing and toggling send no requests",
            )?;
            key(ui, Key::Return);
        }
        8 => {
            let after_read = host.borrow();
            check(
                after_read.sent == 1
                    && after_read.last_receipt
                        == Some(Receipt {
                            file: "theme.txt",
                            permission: Permission::Read,
                            inspected: Some("Colors for the sky map"),
                            appended_note: false,
                        }),
                "the host inspects theme.txt once with Read and denies the edit",
            )?;
            check(
                after_read.files.iter().all(|file| !file.has_sample_note),
                "Read leaves both files unchanged",
            )?;
            drop(after_read);
            crate::snapshot(ui.window(), destination, "choices.png")?;

            // Exercise the other policies directly at the same request boundary.
            ui.set_permission("chat".into());
            ui.invoke_request_sent();
            check(
                host.borrow().last_receipt
                    == Some(Receipt {
                        file: "theme.txt",
                        permission: Permission::Chat,
                        inspected: None,
                        appended_note: false,
                    }),
                "Chat skips inspection and editing",
            )?;
            ui.set_permission("edit".into());
            ui.invoke_request_sent();
            check(
                host.borrow()
                    .last_receipt
                    .as_ref()
                    .is_some_and(|r| r.appended_note)
                    && ui.get_preview_text().contains(SAMPLE_NOTE),
                "Edit appends a note to the comparison",
            )?;
            ui.invoke_request_sent();
            let after_edit = host.borrow();
            check(
                after_edit.sent == 4
                    && after_edit
                        .last_receipt
                        .as_ref()
                        .is_some_and(|r| !r.appended_note)
                    && !after_edit.files[0].has_sample_note
                    && after_edit.files[1]
                        .preview("current")
                        .matches(SAMPLE_NOTE)
                        .count()
                        == 1
                    && !after_edit.files[1].preview("saved").contains(SAMPLE_NOTE),
                "repeating Edit preserves the saved copy and the other file",
            )?;
        }
        _ => unreachable!(),
    }
    Ok(())
}

fn key(ui: &ChoicesWindow, key: Key) {
    let text: slint::SharedString = char::from(key).into();
    ui.window()
        .dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    ui.window()
        .dispatch_event(WindowEvent::KeyReleased { text });
}

fn check(expectation: bool, label: &str) -> Result<()> {
    if expectation {
        Ok(())
    } else {
        Err(format!("Control choices verification failed. Expected {label}.").into())
    }
}
