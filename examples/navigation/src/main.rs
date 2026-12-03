use serde_json::{json, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{
    ComponentHandle, LogicalPosition, Model, ModelRc, Rgba8Pixel, SharedPixelBuffer, VecModel,
};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    env,
    error::Error,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

slint::include_modules!();

fn model<T: Clone + 'static>(rows: Vec<T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from(rows))
}

fn icon() -> slint::Image {
    let mut buffer = SharedPixelBuffer::<Rgba8Pixel>::new(14, 14);
    for y in 3..11 {
        for x in 3..11 {
            if x == 3 || x == 10 || y == 3 || y == 10 {
                buffer.make_mut_slice()[y * 14 + x] = Rgba8Pixel::new(0, 0, 0, 255);
            }
        }
    }
    slint::Image::from_rgba8(buffer)
}

fn seed(window: &NavigationExample) {
    window.set_crumbs(model(
        [
            "Home",
            "Documents",
            "Shared",
            "Reports",
            "Summary",
            "Details",
        ]
        .map(|label| BreadcrumbData {
            key: label.into(),
            label: label.into(),
            target: format!("#{}", label.to_lowercase()).into(),
            ..Default::default()
        })
        .to_vec(),
    ));
    let image = icon();
    window.set_routes(model(
        [
            ("workspace", "", "Workspace", "", true, false, false),
            ("home", "", "Home", "#home", false, false, false),
            ("reports", "", "Reports", "", false, true, false),
            ("usage", "reports", "Usage", "#usage", false, false, false),
            ("blocked", "", "Blocked", "#blocked", false, false, true),
            ("settings", "", "Settings", "#settings", false, false, false),
        ]
        .map(
            |(key, parent, label, target, header, child, disabled)| SideNavData {
                key: key.into(),
                parent_key: parent.into(),
                label: label.into(),
                target: target.into(),
                header,
                has_children: child,
                disabled,
                icon: image.clone(),
                ..Default::default()
            },
        )
        .to_vec(),
    ));
    set_test_tags(window);
}

fn set_test_tags(window: &NavigationExample) {
    window.set_tags(model(
        ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"]
            .map(|label| TagData {
                key: label.into(),
                label: label.into(),
                disabled: label == "Gamma",
                ..Default::default()
            })
            .to_vec(),
    ));
}

fn watch(window: &NavigationExample) -> Rc<RefCell<Vec<Value>>> {
    let events = Rc::new(RefCell::new(Vec::new()));
    let feed = events.clone();
    window.on_mark(move |kind, value| {
        feed.borrow_mut()
            .push(json!([kind.as_str(), value.as_str()]))
    });
    let feed = events.clone();
    window.on_keys(move |kind, values| {
        let keys: Vec<_> = values.iter().map(|key| key.to_string()).collect();
        feed.borrow_mut().push(json!([kind.as_str(), keys]));
    });
    let feed = events.clone();
    let weak = window.as_weak();
    window.on_remove(move |keys| {
        let window = weak.unwrap();
        let keys: Vec<_> = keys.iter().collect();
        feed.borrow_mut().push(json!([
            "removed",
            keys.iter().map(|key| key.as_str()).collect::<Vec<_>>()
        ]));
        window.set_tags(model(
            window
                .get_tags()
                .iter()
                .filter(|tag| !keys.contains(&tag.key))
                .collect(),
        ));
        window.set_selection(model(
            window
                .get_selection()
                .iter()
                .filter(|item| !keys.contains(item))
                .collect(),
        ));
    });
    let widths = Rc::new(RefCell::new(BTreeMap::new()));
    let weak = window.as_weak();
    window.on_measure(move |key, width| {
        let mut widths = widths.borrow_mut();
        if widths.get(key.as_str()) == Some(&width) {
            return;
        }
        widths.insert(key.to_string(), width);
        let measurements = widths
            .iter()
            .map(|(key, &width)| TagMeasure {
                key: key.as_str().into(),
                width,
            })
            .collect();
        if let Some(window) = weak.upgrade() {
            window.set_tag_widths(model(measurements));
        }
    });
    events
}

fn save(window: &NavigationExample, out: &Path, name: &str) -> Value {
    let picture = window
        .window()
        .take_snapshot()
        .expect("winit software snapshot");
    assert_eq!((picture.width(), picture.height()), (640, 560));
    let mut file = png::Encoder::new(
        fs::File::create(out.join(format!("{name}.png"))).unwrap(),
        picture.width(),
        picture.height(),
    );
    file.set_color(png::ColorType::Rgba);
    let mut writer = file.write_header().unwrap();
    writer.write_image_data(picture.as_bytes()).unwrap();
    json!({"crumbs": window.get_visible_crumbs(), "overflow": window.get_overflow_crumbs(),
        "panelWidth": window.get_panel_width(), "navRows": window.get_visible_rows(),
        "navFocus": window.get_visible_focus().as_str(), "visibleTags": window.get_visible_tags(),
        "measuredTags": window.get_tag_widths().row_count(), "tagFocus": window.get_tag_focus().as_str()})
}

fn dispatch(window: &NavigationExample, event: WindowEvent) {
    window.window().dispatch_event(event);
    slint::platform::update_timers_and_animations();
}

fn key(window: &NavigationExample, key: Key) {
    dispatch(window, WindowEvent::KeyPressed { text: key.into() });
    dispatch(window, WindowEvent::KeyReleased { text: key.into() });
}

fn click(window: &NavigationExample, x: f32, y: f32) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    dispatch(window, WindowEvent::PointerMoved { position });
    dispatch(window, WindowEvent::PointerPressed { position, button });
    dispatch(window, WindowEvent::PointerReleased { position, button });
}

fn trace_tag_keys(window: &NavigationExample, events: &RefCell<Vec<Value>>) -> Value {
    window.set_tags(model(
        ["Alpha", "Beta"]
            .map(|label| TagData {
                key: label.into(),
                label: label.into(),
                ..Default::default()
            })
            .to_vec(),
    ));
    window.set_selection(model(Vec::new()));
    slint::platform::update_timers_and_animations();
    assert_eq!(window.get_visible_tags(), 2);
    let start = events.borrow().len();
    let state = || {
        let events = events.borrow();
        let selected: Vec<_> = events[start..]
            .iter()
            .filter(|event| event[0] == "selected")
            .map(|event| &event[1])
            .collect();
        json!({"focus": window.get_tag_focus().as_str(), "selected": selected})
    };
    window.invoke_focus_tags();
    key(window, Key::Home);
    dispatch(
        window,
        WindowEvent::KeyPressed {
            text: Key::Return.into(),
        },
    );
    let enter_down = state();
    assert_eq!(
        enter_down,
        json!({"focus": "Alpha", "selected": [["Alpha"]]})
    );
    dispatch(
        window,
        WindowEvent::KeyPressRepeated {
            text: Key::Return.into(),
        },
    );
    dispatch(
        window,
        WindowEvent::KeyReleased {
            text: Key::Return.into(),
        },
    );
    let enter_up = state();
    assert_eq!(enter_up, enter_down);

    let mut focus = Vec::new();
    for (arrow, expected) in [
        (Key::DownArrow, "Beta"),
        (Key::RightArrow, "Alpha"),
        (Key::UpArrow, "Beta"),
        (Key::DownArrow, "Alpha"),
        (Key::LeftArrow, "Beta"),
    ] {
        key(window, arrow);
        let actual = window.get_tag_focus();
        assert_eq!(actual, expected);
        focus.push(actual.to_string());
    }
    json!({"enterDown": enter_down, "enterUp": enter_up, "focus": focus})
}

fn trace(window: &NavigationExample, out: &Path, events: &RefCell<Vec<Value>>) -> Value {
    assert_eq!(window.get_overflow_crumbs(), 4);
    assert_eq!(window.get_visible_crumbs(), 2);
    assert_eq!(window.get_visible_rows(), 5);

    let folder = LogicalPosition::new(88., 32.);
    let outside = LogicalPosition::new(320., 32.);
    let button = PointerEventButton::Left;
    dispatch(window, WindowEvent::PointerMoved { position: folder });
    dispatch(
        window,
        WindowEvent::PointerPressed {
            position: folder,
            button,
        },
    );
    dispatch(window, WindowEvent::PointerMoved { position: outside });
    dispatch(
        window,
        WindowEvent::PointerReleased {
            position: outside,
            button,
        },
    );
    assert!(!window.get_overflow_open());

    click(window, 88., 32.);
    assert!(window.get_overflow_open(), "breadcrumb folder opens");
    key(window, Key::Escape);
    assert!(!window.get_overflow_open(), "Escape closes overflow");
    assert!(events.borrow().is_empty());
    key(window, Key::Return);
    assert!(
        window.get_overflow_open(),
        "Escape returned focus to the folder"
    );
    key(window, Key::DownArrow);
    key(window, Key::Return);
    assert_eq!(
        events.borrow().last(),
        Some(&json!(["breadcrumb", "Shared"]))
    );
    assert!(!window.get_overflow_open());

    let original = window.get_crumbs();
    window.set_crumbs(model(original.iter().take(3).collect()));
    window.set_fixture_width(120.);
    assert_eq!(window.get_overflow_crumbs(), 1);
    click(window, 88., 32.);
    assert!(window.get_overflow_open());
    window.set_fixture_width(400.);
    slint::platform::update_timers_and_animations();
    assert_eq!(window.get_overflow_crumbs(), 0);
    assert!(
        !window.get_overflow_open(),
        "resize removes the open folder"
    );
    let before_enter = events.borrow().len();
    key(window, Key::Return);
    assert_eq!(
        events.borrow().len(),
        before_enter,
        "Enter after the folder disappears has no route"
    );
    window.set_crumbs(original);
    window.set_fixture_width(200.);

    window.set_route("#usage".into());
    slint::platform::update_timers_and_animations();
    window.invoke_focus_nav();
    assert_eq!(window.get_visible_focus(), "reports");
    key(window, Key::RightArrow);
    assert_eq!(window.get_visible_rows(), 6);
    key(window, Key::DownArrow);
    assert_eq!(window.get_visible_focus(), "usage");
    let expanded = save(window, out, "narrow-expanded");
    key(window, Key::DownArrow);
    assert_eq!(
        window.get_visible_focus(),
        "settings",
        "disabled row skipped"
    );
    key(window, Key::Return);
    assert_eq!(window.get_route(), "#settings");

    click(window, 36., window.get_nav_top() + 223.);
    assert_eq!(window.get_panel_width(), 42.);
    assert!(window.get_panel_content_collapsed());
    assert_eq!(window.get_visible_rows(), 4);
    let rail = save(window, out, "narrow-rail");
    key(window, Key::Return);
    assert_eq!(window.get_panel_width(), 232.);
    assert_eq!(window.get_visible_rows(), 6);
    assert_eq!(window.get_opened().row_data(0).unwrap(), "reports");

    let tag_y = window.get_tags_top();
    assert_eq!(window.get_visible_tags(), 1);
    click(window, 145., tag_y + 37.);
    assert!(window.get_tag_expanded());
    window.invoke_focus_tags();
    key(window, Key::Home);
    key(window, Key::RightArrow);
    assert_eq!(window.get_tag_focus(), "Beta");
    key(window, Key::Space);
    assert_eq!(window.get_selection().row_data(0).unwrap(), "Beta");
    let selected = save(window, out, "narrow-selected");
    key(window, Key::Delete);
    assert_eq!(window.get_tag_focus(), "Delta");
    assert_eq!(window.get_tags().row_count(), 4);
    let removed = save(window, out, "narrow-removed");
    let shared_events = events.borrow().clone();
    key(window, Key::End);
    assert_eq!(window.get_tag_focus(), "Epsilon");
    key(window, Key::Backspace);
    assert_eq!(window.get_tag_focus(), "Delta");
    key(window, Key::Home);
    assert_eq!(window.get_tag_focus(), "Alpha");
    key(window, Key::Delete);
    assert_eq!(window.get_tag_focus(), "Delta");
    window.set_tags(model(Vec::new()));
    slint::platform::update_timers_and_animations();
    assert_eq!(window.get_visible_tags(), 0);
    assert!(window.get_tag_focus().is_empty());
    let tag_keys = trace_tag_keys(window, events);

    let before_parts = events.borrow().len();
    window.set_show_parts(true);
    let positions: Vec<_> = window.get_standalone_positions().iter().collect();
    let mut labels: Vec<_> = window
        .get_standalone_labels()
        .iter()
        .zip(positions)
        .collect();
    labels.sort_by(|first, second| first.1.total_cmp(&second.1));
    let labels: Vec<_> = labels.iter().map(|(label, _)| label.as_str()).collect();
    click(
        window,
        window.get_standalone_link_x(),
        window.get_standalone_link_y(),
    );
    assert_eq!(
        window.get_route(),
        "#activity",
        "standalone section contains a working routing link"
    );
    let side_routes: Vec<_> = events.borrow()[before_parts..]
        .iter()
        .filter(|event| event[0] == "standalone-route")
        .map(|event| event[1].clone())
        .collect();
    let side_parts = json!({"labels": labels, "height": window.get_standalone_link_height(),
        "routes": side_routes});
    save(window, out, "narrow-side-parts");
    window.set_show_parts(false);
    json!({"expanded": expanded, "rail": rail, "selected": selected, "removed": removed,
        "events": shared_events, "tagKeys": tag_keys, "sideParts": side_parts})
}

#[derive(Clone, Copy)]
struct Profile {
    name: &'static str,
    width: f32,
    dark: bool,
    rtl: bool,
    coarse: bool,
    disabled: bool,
    size: ControlSize,
}

static PROFILES: [Profile; 5] = [
    Profile {
        name: "wide",
        width: 600.,
        dark: false,
        rtl: false,
        coarse: false,
        disabled: false,
        size: ControlSize::M,
    },
    Profile {
        name: "narrow",
        width: 200.,
        dark: false,
        rtl: false,
        coarse: false,
        disabled: false,
        size: ControlSize::M,
    },
    Profile {
        name: "dark-rtl",
        width: 200.,
        dark: true,
        rtl: true,
        coarse: false,
        disabled: false,
        size: ControlSize::L,
    },
    Profile {
        name: "coarse",
        width: 600.,
        dark: false,
        rtl: false,
        coarse: true,
        disabled: false,
        size: ControlSize::S,
    },
    Profile {
        name: "disabled",
        width: 200.,
        dark: false,
        rtl: false,
        coarse: false,
        disabled: true,
        size: ControlSize::M,
    },
];

fn capture_profiles(
    window: &NavigationExample,
    directory: Rc<PathBuf>,
    events: Rc<RefCell<Vec<Value>>>,
    results: Rc<RefCell<BTreeMap<&'static str, Value>>>,
    profiles: &'static [Profile],
    file_name: String,
    index: usize,
) {
    let Some(profile) = profiles.get(index) else {
        fs::write(
            directory.join(&file_name),
            serde_json::to_vec_pretty(&*results.borrow()).unwrap(),
        )
        .unwrap();
        println!("Passed native navigation input and geometry checks.");
        slint::quit_event_loop().unwrap();
        return;
    };
    window.set_dark(profile.dark);
    window.set_rtl(profile.rtl);
    window.set_coarse(profile.coarse);
    window.set_disabled(profile.disabled);
    window.set_fixture_size(profile.size);
    window.set_fixture_width(profile.width);
    window.set_route("#usage".into());
    window.set_opened(model(Vec::new()));
    window.set_selection(model(Vec::new()));
    window.invoke_reset_tags();
    set_test_tags(window);
    let weak = window.as_weak();
    slint::Timer::single_shot(Duration::from_millis(150), move || {
        let window = weak.unwrap();
        let metrics = save(&window, &directory, &format!("{}-idle", profile.name));
        let mut result = json!({"start": metrics});
        if profile.name == "narrow" {
            result["trace"] = trace(&window, &directory, &events);
        } else if profile.disabled {
            click(&window, 88., 32.);
            assert!(!window.get_overflow_open());
        } else if profile.rtl {
            window.invoke_focus_nav();
            key(&window, Key::LeftArrow);
            assert_eq!(
                window.get_visible_rows(),
                6,
                "RTL forward key expands the branch"
            );
        }
        results.borrow_mut().insert(profile.name, result);
        capture_profiles(
            &window,
            directory,
            events,
            results,
            profiles,
            file_name,
            index + 1,
        );
    });
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let capture = args.next().as_deref() == Some("--capture".as_ref());
    let backend = slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into());
    #[cfg(windows)]
    let backend = backend
        .with_winit_window_attributes_hook(move |attributes| attributes.with_active(!capture));
    backend.select()?;
    let window = NavigationExample::new()?;
    chrovelleaf::install_navigation_model!(window.global::<NavigationModel>());
    let events = watch(&window);
    seed(&window);
    if capture {
        window.set_show_parts(false);
        window.set_frameless(true);
        let directory = Rc::new(PathBuf::from(
            args.next().expect("--capture needs an output directory"),
        ));
        let (profiles, file_name) = if let Some(name) = args.next() {
            let index = PROFILES
                .iter()
                .position(|profile| name == profile.name)
                .unwrap_or_else(|| panic!("unknown profile {name:?}"));
            (
                &PROFILES[index..index + 1],
                format!("native-{}.json", PROFILES[index].name),
            )
        } else {
            (PROFILES.as_slice(), "native.json".to_string())
        };
        fs::create_dir_all(&*directory)?;
        window.show()?;
        dispatch(&window, WindowEvent::WindowActiveChanged(true));
        capture_profiles(
            &window,
            directory,
            events,
            Rc::new(RefCell::default()),
            profiles,
            file_name,
            0,
        );
        slint::run_event_loop()?;
    } else {
        window.run()?;
    }
    Ok(())
}
