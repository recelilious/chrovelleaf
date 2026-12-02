use std::{
    env, fs, io,
    path::{Path, PathBuf},
    sync::mpsc,
    thread,
    time::Duration,
};

use i_slint_backend_testing::{
    mock_elapsed_time, AccessibleLiveness, AccessibleRole, ElementHandle,
};
use slint::{
    platform::{Key, PointerEventButton, WindowEvent},
    ComponentHandle, Image, LogicalPosition, SharedPixelBuffer, Timer,
};

slint::include_modules!();

const SIZE: (u32, u32) = (1480, 1100);

fn picture(rgb: [u8; 3]) -> Image {
    Image::from_rgb8(SharedPixelBuffer::clone_from_slice(
        &rgb.repeat(80 * 40),
        80,
        40,
    ))
}

fn prepare() -> IdentityMatrix {
    let ui = IdentityMatrix::new().expect("create the identity matrix");
    ui.set_red(picture([189, 65, 84]));
    ui.set_green(picture([39, 165, 135]));
    if let Ok(font) = env::var("CHROVELLEAF_IDENTITY_FONT") {
        ui.set_figure_font(font.into());
    }
    ui
}

fn flush(ms: u64) {
    mock_elapsed_time(Duration::from_millis(ms));
    slint::platform::update_timers_and_animations();
}

fn tab(ui: &IdentityMatrix) {
    ui.window().dispatch_event(WindowEvent::KeyPressed {
        text: Key::Tab.into(),
    });
    ui.window().dispatch_event(WindowEvent::KeyReleased {
        text: Key::Tab.into(),
    });
}

fn click(ui: &IdentityMatrix, position: LogicalPosition) {
    ui.window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    ui.window().dispatch_event(WindowEvent::PointerPressed {
        position,
        button: PointerEventButton::Left,
    });
    ui.window().dispatch_event(WindowEvent::PointerReleased {
        position,
        button: PointerEventButton::Left,
    });
}

fn verify_skeleton_fade(ui: &IdentityMatrix) {
    ui.set_first_skeleton(true);
    ui.set_first_request(ui.get_first_request() + 1);
    ui.set_first_state(ImageLoadState::Loading);
    flush(1);
    flush(240);
    ui.set_first_state(ImageLoadState::Loaded);
    flush(0);
    flush(525);
    assert!(!ui.get_first_visible());
    assert_eq!(ui.get_first_opacity(), 0.);

    ui.set_first_skeleton(false);
    flush(0);
    assert!(ui.get_first_visible());
    assert_eq!(ui.get_first_opacity(), 0., "clear starts the full fade");
    flush(125);
    assert!((ui.get_first_opacity() - 0.140577).abs() < 0.025);

    ui.set_first_skeleton(true);
    flush(0);
    assert!(!ui.get_first_visible());
    assert_eq!(
        ui.get_first_opacity(),
        0.,
        "skeleton immediately reverses the reveal"
    );
    flush(125);

    ui.set_first_skeleton(false);
    flush(0);
    assert_eq!(ui.get_first_opacity(), 0., "reopening starts a new fade");
    flush(250);
    assert!(
        (ui.get_first_opacity() - 0.613687).abs() < 0.025,
        "the interrupted fade's deadline must not finish the new fade"
    );
    flush(250);
    assert_eq!(ui.get_first_opacity(), 1.);

    ui.set_first_request(ui.get_first_request() + 1);
    ui.set_first_skeleton(true);
    ui.set_first_state(ImageLoadState::Loading);
    flush(1);
    ui.set_first_state(ImageLoadState::Loaded);
    flush(1);
    flush(525);
    ui.set_first_skeleton(false);
    flush(0);
    assert_eq!(
        ui.get_first_opacity(),
        1.,
        "a fast decode remains fast under a long-lived skeleton"
    );
}

fn begin_file_request(ui: &IdentityMatrix) -> i32 {
    let request = ui.get_first_request() + 1;
    ui.set_first_request(request);
    ui.set_first_state(ImageLoadState::Loading);
    ui.set_first_source(Image::default());
    flush(1);
    request
}

fn finish_file_request(
    ui: &IdentityMatrix,
    request: i32,
    path: &Path,
    contents: io::Result<Vec<u8>>,
) -> bool {
    if request != ui.get_first_request() {
        return false;
    }
    let format = path.extension().and_then(|extension| extension.to_str());
    match contents
        .ok()
        .and_then(|bytes| Image::load_from_data(&bytes, format).ok())
    {
        Some(image) => {
            ui.set_first_source(image);
            ui.set_first_state(ImageLoadState::Loaded);
        }
        None => {
            ui.set_first_source(Image::default());
            ui.set_first_state(ImageLoadState::Failed);
        }
    }
    flush(0);
    true
}

fn read_file(path: &Path) -> thread::JoinHandle<io::Result<Vec<u8>>> {
    let path = path.to_owned();
    thread::spawn(move || fs::read(path))
}

fn assert_image(ui: &IdentityMatrix, width: u32, height: u32, rgb: [u8; 3], tolerance: u8) {
    assert!(ui.get_first_visible());
    assert!(!ui.get_first_failed());
    let image = ui.get_first_source();
    let pixels = image.to_rgba8().expect("decode image into pixels");
    assert_eq!((pixels.width(), pixels.height()), (width, height));
    for (actual, expected) in pixels.as_bytes()[..3].iter().zip(rgb) {
        assert!(actual.abs_diff(expected) <= tolerance);
    }
    assert_eq!(pixels.as_bytes()[3], 255);
}

fn verify_file_requests(ui: &IdentityMatrix) {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("examples/identity-assets");
    for (name, width, height, rgb, tolerance) in [
        ("red.png", 2, 3, [189, 65, 84], 0),
        ("green.jpg", 4, 2, [39, 165, 135], 3),
        ("violet.svg", 5, 3, [117, 93, 195], 0),
    ] {
        let path = directory.join(name);
        let request = begin_file_request(ui);
        let contents = read_file(&path).join().expect("image reader thread");
        assert!(finish_file_request(ui, request, &path, contents));
        assert_image(ui, width, height, rgb, tolerance);
    }

    let fallback_position = LogicalPosition::new(240., 334.);
    click(ui, fallback_position);
    assert_eq!(ui.get_fallback_activations(), 0);
    let invalid = directory.join("invalid.png");
    let request = begin_file_request(ui);
    let contents = read_file(&invalid)
        .join()
        .expect("invalid image reader thread");
    assert!(
        contents.is_ok(),
        "the file is readable and its decoder must reject it"
    );
    assert!(finish_file_request(ui, request, &invalid, contents));
    assert!(ui.get_first_failed() && !ui.get_first_visible());
    click(ui, fallback_position);
    assert_eq!(
        ui.get_fallback_activations(),
        1,
        "failure exposes the caller's fallback"
    );

    let old_path = directory.join("red.png");
    let old_request = begin_file_request(ui);
    let (deliver, wait) = mpsc::channel();
    let old_read = {
        let path = old_path.clone();
        thread::spawn(move || {
            let contents = fs::read(path);
            wait.recv().expect("release the stale completion");
            contents
        })
    };
    let current_path = directory.join("violet.svg");
    let current_request = begin_file_request(ui);
    let contents = read_file(&current_path)
        .join()
        .expect("current image reader thread");
    assert!(finish_file_request(
        ui,
        current_request,
        &current_path,
        contents
    ));

    deliver
        .send(())
        .expect("complete the old read after the new request");
    let stale_contents = old_read.join().expect("old image reader thread");
    assert!(stale_contents.is_ok());
    assert!(!finish_file_request(
        ui,
        old_request,
        &old_path,
        stale_contents
    ));
    assert_image(ui, 5, 3, [117, 93, 195], 0);
    click(ui, fallback_position);
    assert_eq!(
        ui.get_fallback_activations(),
        1,
        "success hides the old fallback"
    );
    println!("PNG, JPEG, SVG, invalid fallback and stale asynchronous completion verified");
}
fn verify() {
    i_slint_backend_testing::init_integration_test_with_mock_time();
    let ui = prepare();
    ui.show().expect("show the test window");
    flush(1);
    assert!(!ui.get_first_visible());
    assert!(!ui.get_second_visible());
    ui.set_first_state(ImageLoadState::Loaded);
    flush(60);
    assert!(!ui.get_first_visible(), "ready images wait for their group");

    ui.set_include_cancel(false);
    ui.set_third_state(ImageLoadState::Failed);
    flush(160);
    assert!(ui.get_error_visible());
    assert!(
        !ui.get_first_visible(),
        "one pending source still holds the group"
    );
    ui.set_second_state(ImageLoadState::Loaded);
    flush(0);
    assert!(ui.get_first_visible() && ui.get_second_visible());
    let mut fade = [ui.get_first_opacity(); 5];
    for sample in &mut fade[1..] {
        flush(125);
        *sample = ui.get_first_opacity();
    }
    for (actual, expected) in fade.iter().zip([0., 0.140577, 0.613687, 0.926698, 1.]) {
        assert!(
            (actual - expected).abs() <= 0.025,
            "unexpected reveal samples: {fade:?}"
        );
    }

    ui.set_first_request(1);
    ui.set_first_state(ImageLoadState::Loading);
    flush(1);
    assert!(!ui.get_first_visible());
    assert_eq!(ui.get_first_opacity(), 0.);
    flush(220);
    ui.set_first_state(ImageLoadState::Loaded);
    flush(0);
    flush(125);
    assert!((0.05..0.9).contains(&ui.get_first_opacity()));
    ui.set_first_request(2);
    ui.set_first_state(ImageLoadState::Loading);
    flush(1);
    assert!(!ui.get_first_visible());
    assert_eq!(
        ui.get_first_opacity(),
        0.,
        "replacement interrupts the outgoing fade"
    );
    ui.set_first_state(ImageLoadState::Loaded);
    flush(10);
    assert_eq!(
        ui.get_first_opacity(),
        1.,
        "a fast replacement reveals immediately"
    );

    verify_skeleton_fade(&ui);
    verify_file_requests(&ui);

    ui.set_timed_batch(true);
    flush(1);
    assert!(!ui.get_timed_first_visible() && !ui.get_late_visible());
    assert!(!ui.get_timed_out());
    flush(229);
    assert!(!ui.get_timed_out());
    flush(1);
    assert!(ui.get_timed_out() && ui.get_timed_first_visible() && !ui.get_late_visible());
    ui.set_late_state(ImageLoadState::Loaded);
    flush(1);
    assert!(ui.get_late_visible() && ui.get_timed_loaded_all());
    assert!(!ui.get_timed_out());
    ui.set_late_state(ImageLoadState::Loading);
    flush(1);
    assert!(!ui.get_timed_out() && ui.get_timed_first_visible());
    flush(230);
    assert!(ui.get_timed_out() && ui.get_timed_first_visible());

    assert!(!ui.get_zero_valid());
    assert_eq!(ui.get_zero_width(), 0.);
    assert_eq!(ui.get_notice_count(), "99+");
    ui.set_locale("ar-EG".into());
    assert_eq!(ui.get_notice_count(), "٩٩+");
    assert!(
        ui.get_wrap_height() > ui.get_truncate_height(),
        "wrap height {} must exceed truncate height {}",
        ui.get_wrap_height(),
        ui.get_truncate_height()
    );
    assert_eq!(ui.get_collection_height(), 30.);
    assert_eq!(
        ElementHandle::find_by_accessible_label(&ui, "Portrait")
            .next()
            .and_then(|item| item.accessible_role()),
        Some(AccessibleRole::Image),
    );
    assert_eq!(
        ElementHandle::find_by_accessible_label(&ui, "Team")
            .next()
            .and_then(|item| item.accessible_role()),
        Some(AccessibleRole::Groupbox),
    );
    let statuses: Vec<_> = ElementHandle::find_by_accessible_label(&ui, "Active").collect();
    assert_eq!(statuses.len(), 4);
    assert!(statuses.iter().all(|status| {
        status.accessible_role() == Some(AccessibleRole::Text)
            && status.accessible_live_region() == Some(AccessibleLiveness::Polite)
    }));
    assert_eq!(
        ElementHandle::find_by_accessible_label(&ui, "نشاط جديد")
            .next()
            .and_then(|item| item.accessible_role()),
        Some(AccessibleRole::Image),
    );
    ui.invoke_focus_before();
    tab(&ui);
    assert!(ui.get_after_focused(), "Tab must skip loading content");
    click(&ui, LogicalPosition::new(440., 470.));
    assert_eq!(ui.get_activations(), 0);
    ui.set_loading(false);
    flush(1);
    ui.invoke_focus_before();
    tab(&ui);
    assert!(
        ui.get_skeleton_focused(),
        "settled collection returns its child to tab order"
    );
    click(&ui, LogicalPosition::new(440., 470.));
    assert_eq!(ui.get_activations(), 1);
    ui.set_loading(true);
    assert_eq!(
        ui.get_collection_height(),
        30.,
        "same placeholder model on restart"
    );
    ui.set_show_message_action(true);
    flush(1);
    ui.invoke_focus_before();
    tab(&ui);
    ui.window()
        .dispatch_event(WindowEvent::KeyPressed { text: " ".into() });
    ui.window()
        .dispatch_event(WindowEvent::KeyReleased { text: " ".into() });
    assert_eq!(
        ui.get_message_activations(),
        1,
        "caller action stays keyboard operable"
    );
    println!("identity behavior verified; reveal at 0/125/250/375/500 ms: {fade:?}");
}

fn settle_for_matrix(ui: &IdentityMatrix) {
    ui.set_first_state(ImageLoadState::Loaded);
    ui.set_second_state(ImageLoadState::Loaded);
    ui.set_third_state(ImageLoadState::Failed);
    ui.set_include_cancel(false);
    ui.set_late_state(ImageLoadState::Loaded);
    ui.set_timed_batch(true);
}

fn capture(ui: &IdentityMatrix, path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let snapshot = ui.window().take_snapshot()?;
    let size = (snapshot.width(), snapshot.height());
    if size != SIZE {
        return Err(format!("set SLINT_SCALE_FACTOR=2; got {size:?}").into());
    }
    fs::write(path, snapshot.as_bytes())?;
    Ok(())
}

fn capture_profiles(ui: &IdentityMatrix, output: &Path) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(output)?;
    for (name, dark, locale) in [
        ("light", false, "en-US"),
        ("dark", true, "en-US"),
        ("light-ar-EG", false, "ar-EG"),
    ] {
        ui.set_dark(dark);
        ui.set_locale(locale.into());
        capture(ui, &output.join(format!("{name}.rgba")))?;
    }
    let locale = ui.get_locale();
    ui.set_locale("en-US".into());
    ui.invoke_focus_before();
    tab(ui);
    let skipped = ui.get_after_focused();
    assert!(skipped);
    click(ui, LogicalPosition::new(440., 475.));
    let pending = ui.get_activations();
    ui.set_loading(false);
    ui.invoke_focus_before();
    tab(ui);
    let ready = ui.get_skeleton_focused();
    click(ui, LogicalPosition::new(440., 475.));
    let activations = ui.get_activations();
    capture(ui, &output.join("collection-ready.rgba"))?;
    fs::write(output.join("collection-part.json"), format!(
        "{{\"skipped\":{skipped},\"pendingActivations\":{pending},\"readyFocus\":{ready},\"readyActivations\":{activations}}}\n"
    ))?;
    ui.set_loading(true);
    ui.set_locale(locale);
    println!("software snapshots and directed collection checks succeeded");
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mode = env::args_os().nth(1);
    if mode.as_deref().is_some_and(|arg| arg == "--verify") {
        verify();
        return Ok(());
    }

    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;
    let ui = prepare();
    settle_for_matrix(&ui);
    if mode.as_deref().is_some_and(|arg| arg == "--probe") {
        Timer::single_shot(Duration::from_secs(12), || {
            slint::quit_event_loop().unwrap()
        });
    } else if let Some(output) = mode {
        let output = PathBuf::from(output);
        let weak = ui.as_weak();
        Timer::single_shot(Duration::from_millis(550), move || {
            let ui = weak.unwrap();
            capture_profiles(&ui, &output).expect("capture identity profiles");
            let weak = ui.as_weak();
            ui.set_reduced_motion(false);
            capture(&ui, &output.join("motion-0.rgba")).expect("capture initial motion");
            Timer::single_shot(Duration::from_millis(375), move || {
                let ui = weak.unwrap();
                capture(&ui, &output.join("motion-1.rgba")).expect("capture advanced motion");
                slint::quit_event_loop().unwrap();
            });
        });
    } else {
        ui.set_reduced_motion(false);
    }
    ui.run()?;
    Ok(())
}
