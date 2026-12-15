#[cfg(all(
    feature = "clipboard-paste",
    any(windows, target_os = "linux", target_os = "macos")
))]
mod clipboard_paste;
mod pointer;
mod preview_geometry;
mod verify;
#[cfg(all(target_os = "linux", feature = "wayland-drag-source"))]
mod wayland_drag;
#[cfg(all(target_os = "linux", feature = "wayland-file-drop"))]
mod wayland_drop;
#[cfg(all(windows, feature = "windows-drag-source"))]
mod windows_drag;
#[cfg(all(windows, feature = "windows-drop-target"))]
mod windows_drop;
mod winit_drop;
#[cfg(all(target_os = "linux", feature = "x11-drag-source"))]
mod x11_drag;
#[cfg(all(target_os = "linux", feature = "x11-drop-target"))]
mod x11_drop;

use chrovelleaf::transfer::{Data, DragSession, DropPolicy, Item, Offer, Operation};
use i_slint_backend_winit::WinitWindowAccessor;
use slint::{ComponentHandle, Model, ModelRc, SharedString};
use std::{cell::RefCell, error::Error, fs, path::PathBuf, rc::Rc};

slint::include_modules!();

type Trace = Rc<RefCell<Vec<String>>>;

fn log(trace: &Trace, event: impl Into<String>) {
    let event = event.into();
    println!("{event}");
    trace.borrow_mut().push(event);
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    if args
        .first()
        .is_some_and(|arg| arg == "--clipboard-paste-isolated")
    {
        #[cfg(all(
            feature = "clipboard-fixture",
            any(windows, target_os = "linux", target_os = "macos")
        ))]
        return clipboard_paste::isolated();
        #[cfg(not(all(
            feature = "clipboard-fixture",
            any(windows, target_os = "linux", target_os = "macos")
        )))]
        return Err("The isolated clipboard check requires --features clipboard-fixture".into());
    }
    if args
        .first()
        .is_some_and(|arg| arg == "--windows-drop-target")
    {
        #[cfg(all(windows, feature = "windows-drop-target"))]
        return windows_drop::run(
            args.iter().any(|arg| arg == "--disable-right"),
            args.iter().any(|arg| arg == "--accept-text"),
        );
        #[cfg(not(all(windows, feature = "windows-drop-target")))]
        return Err(
            "Windows drop targets require Windows and --features windows-drop-target".into(),
        );
    }
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    if let [mode, geometry, font, output] = args.as_slice() {
        if matches!(
            mode.to_str(),
            Some(
                "--preview-geometry"
                    | "--preview-allocation"
                    | "--preview-stack-flow"
                    | "--preview-multiline"
            )
        ) {
            return preview_geometry::run(
                &geometry.to_string_lossy(),
                &font.to_string_lossy(),
                output.into(),
                mode,
            );
        }
    }
    if args
        .first()
        .is_some_and(|arg| arg == "--clipboard-paste" || arg == "--clipboard-paste-probe")
    {
        #[cfg(all(
            feature = "clipboard-paste",
            any(windows, target_os = "linux", target_os = "macos")
        ))]
        return if args[0] == "--clipboard-paste-probe" {
            clipboard_paste::directed(args.iter().any(|arg| arg == "--native-clipboard"))
        } else {
            clipboard_paste::run(args.iter().any(|arg| arg == "--verify-fixture"))
        };
        #[cfg(not(all(
            feature = "clipboard-paste",
            any(windows, target_os = "linux", target_os = "macos")
        )))]
        return Err(
            "Clipboard paste requires --features clipboard-paste on a desktop platform".into(),
        );
    }
    if let [mode, theme, font, directory] = args.as_slice() {
        if mode == "--visuals" {
            return verify::visuals(theme == "dark", &font.to_string_lossy(), directory.into());
        }
    }

    if args
        .first()
        .is_some_and(|arg| arg == "--wayland-drag-source")
    {
        #[cfg(all(target_os = "linux", feature = "wayland-drag-source"))]
        return wayland_drag::run(&FixtureFiles::new()?);
        #[cfg(not(all(target_os = "linux", feature = "wayland-drag-source")))]
        return Err("Wayland dragging requires Linux and --features wayland-drag-source".into());
    }
    if args
        .first()
        .is_some_and(|arg| arg == "--wayland-file-drop" || arg == "--wayland-drop-target")
    {
        #[cfg(all(target_os = "linux", feature = "wayland-file-drop"))]
        return if args[0] == "--wayland-drop-target" {
            wayland_drop::run_typed(
                args.iter().any(|arg| arg == "--disable-right"),
                args.iter().any(|arg| arg == "--reject-sample"),
            )
        } else {
            wayland_drop::run()
        };
        #[cfg(not(all(target_os = "linux", feature = "wayland-file-drop")))]
        return Err("Wayland file drops require Linux and --features wayland-file-drop".into());
    }
    if args.first().is_some_and(|arg| arg == "--x11-drop-target") {
        #[cfg(all(target_os = "linux", feature = "x11-drop-target"))]
        return x11_drop::run(
            args.iter().any(|arg| arg == "--disable-right"),
            args.iter().any(|arg| arg == "--disable-right-after-enter"),
        );
        #[cfg(not(all(target_os = "linux", feature = "x11-drop-target")))]
        return Err("X11 drops require Linux and --features x11-drop-target".into());
    }
    if args.first().is_some_and(|arg| arg == "--x11-drag-source") {
        #[cfg(all(target_os = "linux", feature = "x11-drag-source"))]
        return x11_drag::run(
            &FixtureFiles::new()?,
            if args.iter().any(|arg| arg == "--prefer-copy") {
                chrovelleaf::transfer::Operation::Copy
            } else if args.iter().any(|arg| arg == "--prefer-link") {
                chrovelleaf::transfer::Operation::Link
            } else {
                chrovelleaf::transfer::Operation::Move
            },
            args.iter().any(|arg| arg == "--move-fixtures"),
        );
        #[cfg(not(all(target_os = "linux", feature = "x11-drag-source")))]
        return Err("X11 dragging requires Linux and --features x11-drag-source".into());
    }
    let source = TransferSource::new()?;
    let target = TransferDestination::new()?;
    let trace = Trace::default();
    let fixtures = FixtureFiles::new()?;
    if args
        .first()
        .is_some_and(|arg| arg == "--native-drag-source")
    {
        #[cfg(all(windows, feature = "windows-drag-source"))]
        return windows_drag::run(&fixtures);
        #[cfg(not(all(windows, feature = "windows-drag-source")))]
        return Err(
            "Native drag source requires Windows and --features windows-drag-source".into(),
        );
    }
    if args
        .first()
        .is_some_and(|arg| arg == "--pointer" || arg == "--pointer-verify")
    {
        return pointer::run(&fixtures, args[0] == "--pointer-verify");
    }
    if args.iter().any(|arg| arg == "--chooser-directory") {
        source.set_directory(true);
    }
    if args.iter().any(|arg| arg == "--chooser-multiple") {
        source.set_multiple(true);
    }
    connect_managed_drag(&source, &target, &fixtures, &trace);
    let repeat_chooser = args.first().is_some_and(|arg| arg == "--chooser-probe")
        && args.iter().any(|arg| arg == "--chooser-repeat");
    connect_chooser(&source, fixtures.directory.clone(), &trace, repeat_chooser);

    let automatic_probe = args.first().is_some_and(|arg| arg == "--chooser-probe");
    if automatic_probe || args.first().is_some_and(|arg| arg == "--chooser-focus") {
        if automatic_probe || cfg!(target_os = "linux") {
            source.set_undecorated(true);
        }
        source.show()?;
        source.on_chooser_focus_changed(|focused| println!("trigger-focus:{focused}"));
        source.window().on_winit_window_event(|_, event| {
            use i_slint_backend_winit::{winit::event::WindowEvent, EventResult};
            if let WindowEvent::Focused(focused) = event {
                println!("window-focus:{focused}");
            }
            EventResult::Propagate
        });
        if automatic_probe {
            let weak = source.as_weak();
            slint::Timer::single_shot(std::time::Duration::from_millis(400), move || {
                if let Some(source) = weak.upgrade() {
                    source.invoke_focus_chooser();
                    source.invoke_request_chooser();
                }
            });
        }
        slint::run_event_loop()?;
        return Ok(());
    }
    if args.first().is_some_and(|arg| arg == "--verify") {
        verify::run(&source, &target, trace)?;
        return Ok(());
    }

    let weak = target.as_weak();
    target.on_entered({
        let trace = trace.clone();
        move |zone| log(&trace, format!("enter:{zone}"))
    });
    target.on_exited({
        let trace = trace.clone();
        move |zone| log(&trace, format!("exit:{zone}"))
    });
    target.on_dropped(move |zone, items, operation| {
        log_drop(&trace, zone, &items, operation);
        if let Some(target) = weak.upgrade() {
            target.set_filled(true);
            target.set_status(
                format!(
                    "Received {} representation(s) by {operation:?}.",
                    items.row_count()
                )
                .into(),
            );
        }
    });
    source.show()?;
    target.show()?;
    winit_drop::connect(&target);
    slint::run_event_loop()?;
    Ok(())
}

struct FixtureFiles {
    directory: PathBuf,
    file: PathBuf,
}

impl FixtureFiles {
    fn new() -> std::io::Result<Self> {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let fixture_root = std::env::var_os("TRANSFER_FIXTURE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let directory = fixture_root.join(format!(
            "chrovelleaf-transfer-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir(&directory)?;
        let files = Self {
            file: directory.join("Sample 文.txt"),
            directory,
        };
        fs::write(&files.file, "Chrovelleaf fixture\n")?;
        fs::write(
            files.directory.join("Second.txt"),
            "Second Chrovelleaf fixture\n",
        )?;
        fs::create_dir(files.directory.join("Sample folder 文"))?;
        Ok(files)
    }
}

impl Drop for FixtureFiles {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.file);
        let _ = fs::remove_file(self.directory.join("Second.txt"));
        let _ = fs::remove_dir(self.directory.join("Sample folder 文"));
        let _ = fs::remove_dir(&self.directory);
    }
}

fn connect_managed_drag(
    source: &TransferSource,
    target: &TransferDestination,
    fixtures: &FixtureFiles,
    trace: &Trace,
) {
    let session = Rc::new(RefCell::new(DragSession::default()));
    let source_ref = source.as_weak();
    let target_ref = target.as_weak();
    let offer = Offer {
        items: vec![
            Item::text("caption", "Transfer text"),
            Item::path("file", fixtures.file.clone(), "application/octet-stream"),
        ],
        operations: vec![Operation::Move, Operation::Copy],
    };
    source.set_preview_items(
        vec![
            DragPreviewItem {
                key: "caption".into(),
                label: "Transfer text".into(),
            },
            DragPreviewItem {
                key: "file".into(),
                label: "Sample 文.txt".into(),
            },
        ]
        .as_slice()
        .into(),
    );
    source.on_offer({
        let (session, source, target, trace) = (
            session.clone(),
            source_ref.clone(),
            target_ref.clone(),
            trace.clone(),
        );
        move || {
            let (Some(source), Some(target)) = (source.upgrade(), target.upgrade()) else {
                return;
            };
            let started = session.borrow_mut().begin(offer.clone());
            if started {
                log(&trace, "start");
                source.set_dragging(true);
                source
                    .set_status("Drag started. Switch to the destination window if needed.".into());
                focus_next(&source, &target, &session.borrow(), 0, 1);
            } else {
                source.invoke_cancel();
            }
        }
    });
    source.on_navigate_from_source({
        let (session, source, target) = (session.clone(), source_ref.clone(), target_ref.clone());
        move |backwards| {
            if let (Some(source), Some(target)) = (source.upgrade(), target.upgrade()) {
                let start = if backwards { 1 } else { 0 };
                let direction = if backwards { -1 } else { 1 };
                focus_next(&source, &target, &session.borrow(), start, direction);
            }
        }
    });
    target.on_navigate({
        let (session, source, target) = (session.clone(), source_ref.clone(), target_ref.clone());
        move |index, backwards| {
            if let (Some(source), Some(target)) = (source.upgrade(), target.upgrade()) {
                let direction = if backwards { -1 } else { 1 };
                focus_next(
                    &source,
                    &target,
                    &session.borrow(),
                    index + direction,
                    direction,
                );
            }
        }
    });
    let cancel = {
        let (session, source, target, trace) = (
            session.clone(),
            source_ref.clone(),
            target_ref.clone(),
            trace.clone(),
        );
        move || {
            let (Some(source), Some(target)) = (source.upgrade(), target.upgrade()) else {
                return;
            };
            if session.borrow_mut().cancel() {
                target.invoke_clear();
                source.set_dragging(false);
                source.set_status("Transfer canceled.".into());
                source.invoke_focus_source();
                source
                    .window()
                    .with_winit_window(|window| window.focus_window());
                log(&trace, "cancel");
            }
        }
    };
    source.on_cancel(cancel.clone());
    target.on_cancel(cancel);
    target.on_request(move |index| {
        let (Some(source), Some(target)) = (source_ref.upgrade(), target_ref.upgrade()) else {
            return;
        };
        let result = session.borrow_mut().commit(&policy(&target, index));
        if let Some(result) = result {
            source.set_dragging(false);
            source.set_status("Transfer complete.".into());
            let model = transfer_rows(result.items);
            target.invoke_target(index, slint_operation(result.operation));
            target.invoke_deliver(index, model);
        } else {
            target.invoke_clear();
        }
    });
}

fn policy(target: &TransferDestination, index: i32) -> DropPolicy {
    let (types, enabled) = if index == 0 {
        (target.get_first_types(), target.get_first_enabled())
    } else {
        (target.get_second_types(), target.get_second_enabled())
    };
    DropPolicy {
        accepted_types: types.iter().map(|entry| entry.to_string()).collect(),
        accepted_operations: if enabled {
            vec![Operation::Copy]
        } else {
            vec![]
        },
    }
}

fn focus_next(
    source: &TransferSource,
    target: &TransferDestination,
    session: &DragSession,
    start: i32,
    direction: i32,
) {
    let Some(offer) = session.offer() else { return };
    let chosen = (0..2).find_map(|offset| {
        let index = start + direction * offset;
        if !(0..2).contains(&index) {
            return None;
        }
        policy(target, index)
            .negotiate(offer)
            .map(|operation| (index, operation))
    });
    let Some((index, operation)) = chosen else {
        target.invoke_clear();
        source.invoke_focus_source();
        source
            .window()
            .with_winit_window(|window| window.focus_window());
        return;
    };
    if !target.invoke_is_active(index) {
        target.invoke_clear();
        target.invoke_target(index, slint_operation(operation));
    }
    target.invoke_focus_destination(index);
    target
        .window()
        .with_winit_window(|window| window.focus_window());
}

fn slint_operation(operation: Operation) -> DropOperation {
    match operation {
        Operation::Copy => DropOperation::Copy,
        Operation::Move => DropOperation::Move,
        Operation::Link => DropOperation::Link,
    }
}

fn transfer_rows(items: Vec<Item>) -> ModelRc<TransferItem> {
    let mut rows = Vec::new();
    for item in items {
        for representation in item.representations {
            let (kind, data) = match representation.data {
                Data::Text(data) => (TransferKind::Text, Some(data)),
                Data::Path(data) => (TransferKind::Path, data.into_os_string().into_string().ok()),
                Data::Directory(data) => (
                    TransferKind::Directory,
                    data.into_os_string().into_string().ok(),
                ),
                Data::Uri(data) => (TransferKind::Uri, Some(data)),
            };
            if let Some(data) = data {
                rows.push(TransferItem {
                    key: item.key.as_str().into(),
                    kind,
                    mime_type: representation.mime_type.into(),
                    data: data.into(),
                });
            }
        }
    }
    rows.as_slice().into()
}

fn log_drop(trace: &Trace, index: i32, items: &ModelRc<TransferItem>, operation: DropOperation) {
    let items = items
        .iter()
        .map(|item| match item.kind {
            TransferKind::Text => format!("text={}", item.data),
            kind => format!(
                "{kind:?}={}",
                std::path::Path::new(item.data.as_str())
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
            ),
        })
        .collect::<Vec<_>>()
        .join(",");
    log(trace, format!("drop:{index}:{operation:?}:{items}"));
}

fn connect_chooser(source: &TransferSource, directory: PathBuf, trace: &Trace, repeat: bool) {
    log(trace, format!("fixtures:{}", directory.display()));
    let weak = source.as_weak();
    source.on_choose({
        let trace = trace.clone();
        move |id| {
            log(&trace, format!("choose:{id}"));
            let Some(source) = weak.upgrade() else { return };
            #[cfg(feature = "chooser")]
            {
                use chrovelleaf::transfer::{choose_paths, FileDialogOptions};
                let options = FileDialogOptions {
                    title: Some("Chrovelleaf Choose Transfer Files".into()),
                    start_directory: Some(directory.clone()),
                    accepted_file_types: source
                        .get_accepted_file_types()
                        .iter()
                        .map(|ty| ty.to_string())
                        .collect(),
                    allows_multiple: source.get_multiple(),
                    accept_directory: source.get_directory(),
                };
                let Some(future) = source
                    .window()
                    .with_winit_window(|parent| choose_paths(parent, options))
                else {
                    source.invoke_finish(id, Default::default());
                    return;
                };
                slint::spawn_local(async move {
                    let paths: Vec<SharedString> = future
                        .await
                        .into_iter()
                        .filter_map(|path| path.into_os_string().into_string().ok().map(Into::into))
                        .collect();
                    source.invoke_finish(id, paths.as_slice().into());
                })
                .expect("schedule native file chooser");
            }
            #[cfg(not(feature = "chooser"))]
            {
                let _ = &directory;
                source.invoke_finish(id, Default::default());
                source.set_status(
                    "Build the example with --features chooser to open the OS chooser.".into(),
                );
            }
        }
    });
    source.on_restored({
        let trace = trace.clone();
        move || log(&trace, "restore-chooser")
    });
    source.on_cancelled({
        let trace = trace.clone();
        move || log(&trace, "cancel-chooser")
    });
    source.on_selected({
        let trace = trace.clone();
        let weak = source.as_weak();
        let reopen = std::cell::Cell::new(repeat);
        move |paths: ModelRc<SharedString>| {
            let names = paths
                .iter()
                .map(|path| {
                    std::path::Path::new(path.as_str())
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned()
                })
                .collect::<Vec<_>>()
                .join(",");
            log(&trace, format!("selected:{names}"));
            if let Some(source) = weak.upgrade() {
                source.set_status(format!("Selected {names}").into());
            }
            if reopen.replace(false) {
                let weak = weak.clone();
                slint::Timer::single_shot(std::time::Duration::from_millis(100), move || {
                    if let Some(source) = weak.upgrade() {
                        source.invoke_request_chooser();
                    }
                });
            }
        }
    });
}
