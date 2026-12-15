// SPDX-License-Identifier: Apache-2.0
#[cfg(all(windows, feature = "windows-touch-observer"))]
use super::windows_touch;
use super::{
    bounds, center, directed, focus, items, name, rect, row, wait, window_protocol, Point, Trace,
};
use crate::{
    install_menu_logic,
    trigger_modes::{key, pointer},
    ControlSize, IntrinsicMenuWindow, MenuLogic, MenuRow, MenuRowKind,
};
use i_slint_core::{
    item_tree::{visit_items, ItemRc, ItemVisitorResult, TraversalOrder},
    items::{AccessibleRole, ComplexText},
    window::WindowInner,
};
use serde_json::{json, Value};
use slint::{
    platform::{Key, PointerEventButton},
    ComponentHandle, Model, ModelRc, PlatformError, VecModel, Window,
};
use std::{fs, path::PathBuf, rc::Rc};

const FONT: &str = "Arial";
const HEIGHT: u32 = 844;

fn node(window: &Window, role: AccessibleRole, label: &str) -> super::OverlayAnchor {
    rect(
        &items(window, role)
            .into_iter()
            .find(|item| name(item) == label)
            .unwrap_or_else(|| panic!("missing visible {role:?} named {label}")),
    )
}

fn trigger_name(ui: &IntrinsicMenuWindow) -> String {
    if ui.get_action_menu() || ui.get_field() {
        "Actions".into()
    } else {
        ui.get_trigger_label().to_string()
    }
}

fn sample(ui: &IntrinsicMenuWindow, events: &Trace) -> Value {
    let window = ui.window();
    let popup = ui.get_popup();
    let child = ui.get_submenu();
    let rows: Vec<_> = items(window, AccessibleRole::ListItem)
        .into_iter()
        .map(|item| json!({"name":name(&item), "bounds":bounds(&rect(&item))}))
        .collect();
    let panels: Vec<_> = [popup, child]
        .iter()
        .filter(|panel| panel.width > 0.)
        .map(bounds)
        .collect();
    let mut text = Vec::new();
    visit_items(
        &WindowInner::from_pub(window).component(),
        TraversalOrder::BackToFront,
        |tree, _, index, _| {
            let item = ItemRc::new(tree.clone(), index);
            if let Some(rendered) = item.downcast::<ComplexText>() {
                if item.is_visible() {
                    let pin = rendered.as_pin_ref();
                    text.push(json!({"text":ComplexText::FIELD_OFFSETS.text().apply_pin(pin).get().as_str(),"bounds":bounds(&rect(&item)),
                        "font":ComplexText::FIELD_OFFSETS.font_family().apply_pin(pin).get().as_str(),
                        "lineHeightFactor":ComplexText::FIELD_OFFSETS.line_height_factor().apply_pin(pin).get()}));
                }
            }
            ItemVisitorResult::Continue(())
        },
        (),
    );
    json!({"trigger":bounds(&node(window, AccessibleRole::Button, &trigger_name(ui))), "paintedText":text,
        "panels":panels, "rows":rows, "open":ui.get_open(),
        "focus":focus(WindowInner::from_pub(window), &trigger_name(ui)), "activeKey":ui.get_active_key().as_str(),
        "events":&*events.borrow()})
}

async fn settled(ui: &IntrinsicMenuWindow, events: &Trace) -> Value {
    let mut previous = Value::Null;
    let mut streak = 0;
    for _ in 0..40 {
        wait(16).await;
        let next = sample(ui, events);
        streak = if next == previous { streak + 1 } else { 0 };
        if streak == 5 {
            return next;
        }
        previous = next;
    }
    panic!("native menu bounds did not settle {previous}");
}

fn case_window(case: &Value, rows: Rc<VecModel<MenuRow>>) -> (IntrinsicMenuWindow, Trace) {
    let ui = IntrinsicMenuWindow::new().expect("create archive consumer window");
    ui.set_viewport_width(case["width"].as_u64().unwrap() as f32);
    ui.set_viewport_height(HEIGHT as f32);
    ui.set_coarse(case["density"] == "coarse");
    ui.set_action_menu(case["control"] == "action-menu");
    ui.set_fixed(case["fixed"] == true);
    ui.set_field(case["control"] == "picker");
    ui.set_far_edge(case["edge"] == "right");
    ui.set_rtl(case["rtl"] == true);
    ui.set_fixture_font(FONT.into());
    ui.set_density_size(match case["size"].as_str() {
        Some("S") => ControlSize::S,
        Some("L") => ControlSize::L,
        Some("XL") => ControlSize::Xl,
        _ => ControlSize::M,
    });
    install_menu_logic(ui.global::<MenuLogic>());
    ui.set_rows(ModelRc::from(rows));
    let trace = Trace::default();
    let events = trace.clone();
    ui.on_action(move |key| events.borrow_mut().push(json!(["action", key.as_str()])));
    let events = trace.clone();
    ui.on_opening(move |open| events.borrow_mut().push(json!(["open", open])));
    ui.show().expect("map archive consumer window");
    (ui, trace)
}

async fn environment(ui: &IntrinsicMenuWindow) -> Value {
    let window = ui.window();
    let mut protocol = window_protocol(window);
    if cfg!(feature = "coarse-popover-observer") {
        for _ in 0..60 {
            if protocol.is_some() {
                break;
            }
            wait(16).await;
            protocol = window_protocol(window);
        }
        assert!(
            protocol.is_some(),
            "mapped native window did not expose its handle"
        );
    }
    let scale = window.scale_factor();
    let actual = window.size().to_logical(scale);
    assert_eq!(
        [actual.width, actual.height],
        [ui.get_viewport_width(), ui.get_viewport_height()]
    );
    json!({"viewport":[actual.width,actual.height], "dpr":scale,
        "requestedFontFamily":FONT, "protocol":protocol})
}

struct Gesture<'a> {
    input: Trace,
    window: &'a Window,
    coarse: bool,
    #[cfg(all(windows, feature = "windows-touch-observer"))]
    observer: Option<windows_touch::Observer>,
}

impl<'a> Gesture<'a> {
    fn new(window: &'a Window, coarse: bool, system_touch: bool) -> Self {
        let input = Trace::default();
        #[cfg(not(all(windows, feature = "windows-touch-observer")))]
        assert!(!system_touch);
        Self {
            #[cfg(all(windows, feature = "windows-touch-observer"))]
            observer: (coarse && system_touch)
                .then(|| windows_touch::Observer::install(window, input.clone())),
            input,
            window,
            coarse,
        }
    }

    fn send(&self, point: Point, down: bool) {
        #[cfg(all(windows, feature = "windows-touch-observer"))]
        if let Some(observer) = &self.observer {
            observer.send(point, self.window.scale_factor(), down);
            return;
        }
        if self.coarse {
            directed(self.window, point, down, &self.input);
        } else {
            self.input
                .borrow_mut()
                .push(json!({"layer":"slint", "source":"directed-mouse",
                "type": if down {"down"} else {"up"}}));
            pointer(
                self.window,
                down,
                PointerEventButton::Left,
                point.0,
                point.1,
            );
        }
    }

    async fn tap(&self, mut point: Point) {
        // A minimum-width submenu can extend beyond the window. Click its visible portion.
        let dimensions = self.window.size().to_logical(self.window.scale_factor());
        point.0 = point.0.clamp(1., dimensions.width - 2.);
        point.1 = point.1.clamp(1., dimensions.height - 2.);
        self.send(point, true);
        wait(35).await;
        self.send(point, false);
    }
}

async fn measure_cascade(mut case: Value, plan: &Value, system_touch: bool) -> Value {
    let field = case["control"] == "picker";
    let rows = Rc::new(VecModel::from(if field {
        vec![row(
            "export",
            "",
            case["label"].as_str().unwrap(),
            MenuRowKind::Item,
            true,
        )]
    } else {
        vec![
            row(
                "export",
                "",
                case["label"].as_str().unwrap(),
                MenuRowKind::Item,
                true,
            ),
            row("more", "", "More", MenuRowKind::Submenu, true),
            row("pdf", "more", "PDF", MenuRowKind::Item, true),
            row("svg", "more", "SVG", MenuRowKind::Item, true),
        ]
    }));
    let (ui, events) = case_window(&case, rows.clone());
    wait(80).await;
    case["environment"] = environment(&ui).await;
    let gesture = Gesture::new(ui.window(), ui.get_coarse(), system_touch);
    gesture
        .tap(center(node(ui.window(), AccessibleRole::Button, "Actions")))
        .await;
    case["opened"] = settled(&ui, &events).await;
    assert!(ui.get_open(), "trigger did not open {case}");
    if field {
        gesture
            .tap(center(node(
                ui.window(),
                AccessibleRole::ListItem,
                case["label"].as_str().unwrap(),
            )))
            .await;
    } else {
        gesture
            .tap(center(node(ui.window(), AccessibleRole::ListItem, "More")))
            .await;
        case["expanded"] = settled(&ui, &events).await;
        assert!(ui.get_submenu().width > 0., "branch did not open {case}");
        let child = if case["live"] == true {
            let child = plan["updatedChild"].as_str().unwrap();
            rows.set_row_data(
                0,
                row(
                    "export",
                    "",
                    plan["updatedRoot"].as_str().unwrap(),
                    MenuRowKind::Item,
                    true,
                ),
            );
            rows.set_row_data(2, row("pdf", "more", child, MenuRowKind::Item, true));
            ui.set_trigger_label(plan["updatedTrigger"].as_str().unwrap().into());
            case["updated"] = settled(&ui, &events).await;
            child
        } else {
            "PDF"
        };
        gesture
            .tap(center(node(ui.window(), AccessibleRole::ListItem, child)))
            .await;
    }
    case["settled"] = settled(&ui, &events).await;
    case["events"] = json!(&*events.borrow());
    case["input"] = json!(&*gesture.input.borrow());
    drop(gesture);
    ui.hide().expect("unmap archive consumer window");
    let expected = if field { "export" } else { "pdf" };
    assert_eq!(
        case["events"],
        json!([["open", true], ["action", expected], ["open", false]]),
        "{case}"
    );
    case
}

async fn measure_columns(mut case: Value) -> Value {
    let rows = Rc::new(VecModel::from(vec![
        row("save", "", "Save", MenuRowKind::Item, true),
        row("export", "", "Export", MenuRowKind::Item, true),
        row("close", "", "Close", MenuRowKind::Item, true),
    ]));
    let (ui, events) = case_window(&case, rows.clone());
    wait(80).await;
    case["environment"] = environment(&ui).await;
    let window = ui.window();
    let gesture = Gesture::new(window, false, false);
    gesture
        .tap(center(node(window, AccessibleRole::Button, "Actions")))
        .await;
    wait(50).await;
    key(window, Key::Home, None);
    let mut phases = vec![settled(&ui, &events).await];
    let mut save = rows.row_data(0).unwrap();
    save.description = "Keep a local copy".into();
    rows.set_row_data(0, save.clone());
    phases.push(settled(&ui, &events).await);
    let mut export = rows.row_data(1).unwrap();
    export.shortcut = "Ctrl+Shift+E".into();
    rows.set_row_data(1, export.clone());
    phases.push(settled(&ui, &events).await);
    save.description =
        "Archive every document in the selected workspace and include all review notes".into();
    rows.set_row_data(0, save.clone());
    phases.push(settled(&ui, &events).await);
    save.description = "Keep a local copy".into();
    rows.set_row_data(0, save);
    rows.remove(1);
    phases.push(settled(&ui, &events).await);
    rows.insert(1, export);
    phases.push(settled(&ui, &events).await);
    rows.set_row_data(0, row("save", "", "Save", MenuRowKind::Item, true));
    rows.set_row_data(1, row("export", "", "Export", MenuRowKind::Item, true));
    phases.push(settled(&ui, &events).await);
    assert!(
        phases
            .iter()
            .all(|phase| phase["activeKey"] == "save" && phase["focus"] == "menu:Actions"),
        "{phases:?}"
    );
    key(window, Key::Return, None);
    case["phases"] = json!(phases);
    case["settled"] = settled(&ui, &events).await;
    case["events"] = json!(&*events.borrow());
    assert_eq!(
        case["events"],
        json!([["open", true], ["action", "save"], ["open", false]])
    );
    ui.hide().unwrap();
    case
}

async fn measure_empty_status(density: &str) -> Value {
    let mut case = json!({"width":390,"density":density,"control":"menu-trigger"});
    let (ui, events) = case_window(&case, Rc::new(VecModel::default()));
    wait(80).await;
    case["environment"] = environment(&ui).await;
    let window = ui.window();
    let gesture = Gesture::new(window, false, false);
    gesture
        .tap(center(node(window, AccessibleRole::Button, "Actions")))
        .await;
    let initial = settled(&ui, &events).await;
    ui.set_status_label("No commands available in this workspace".into());
    let updated = settled(&ui, &events).await;
    ui.set_loading(true);
    let loading = settled(&ui, &events).await;
    ui.set_status_label("No results".into());
    ui.set_loading(false);
    let reset = settled(&ui, &events).await;
    key(window, Key::Escape, None);
    case["phases"] = json!([initial, updated, loading, reset]);
    case["settled"] = settled(&ui, &events).await;
    case["events"] = json!(&*events.borrow());
    assert_eq!(case["events"], json!([["open", true], ["open", false]]));
    ui.hide().unwrap();
    case
}

pub(crate) fn run(directory: PathBuf, system_touch: bool) -> Result<(), PlatformError> {
    assert!(!system_touch || cfg!(all(windows, feature = "windows-touch-observer")));
    slint::spawn_local(async move {
        #[cfg(all(windows, feature = "windows-touch-observer"))]
        let _desktop = system_touch.then(windows_touch::Desktop::begin);
        let plan: Value = serde_json::from_str(include_str!("menu-intrinsic-cases.json")).unwrap();
        let mut cases = Vec::new();
        for width in plan["widths"].as_array().unwrap() {
            for density in plan["densities"].as_array().unwrap() {
                for control in plan["controls"].as_array().unwrap() {
                    for label in plan["labels"].as_array().unwrap() {
                        cases.push(json!({"width":width,"density":density,"control":control,"label":label}));
                    }
                }
            }
        }
        for density in plan["densities"].as_array().unwrap() {
            for control in plan["controls"].as_array().unwrap() {
                let mut flip = plan["flip"].clone();
                flip["density"] = density.clone();
                flip["control"] = control.clone();
                cases.push(flip);
            }
            for size in ["S", "L", "XL"] {
                cases.push(json!({"width":820,"density":density,"control":"menu-trigger",
                    "label":plan["labels"].as_array().unwrap().last().unwrap(),"size":size}));
            }
            for fixed in [false,true] {
                cases.push(json!({"width":820,"density":density,"control":"menu-trigger","label":"A","fixed":fixed,"live":true}));
            }
            cases.push(json!({"width":390,"density":density,"control":"picker","label":plan["updatedRoot"]}));
        }
        let mut report = json!({"platform":std::env::consts::OS,"backend":"winit/software",
            "coarseInput": if system_touch {"windows-touch"} else {"directed-touch"},
            "fineInput":"directed-mouse","intrinsicMenuWidths":[],"sharedMenuColumns":[],"statusMenuWidths":[]});
        fs::create_dir_all(&directory).unwrap();
        for case in cases {
            println!("intrinsic {case}");
            let result = measure_cascade(case, &plan, system_touch).await;
            report["intrinsicMenuWidths"].as_array_mut().unwrap().push(result);
            fs::write(directory.join("observed.json"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
        }
        for width in [390,820] {
            for density in ["fine","coarse"] {
                for rtl in [false,true] {
                    let result = measure_columns(json!({"width":width,"density":density,"control":"menu-trigger","rtl":rtl})).await;
                    report["sharedMenuColumns"].as_array_mut().unwrap().push(result);
                    fs::write(directory.join("observed.json"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
                }
            }
        }
        for density in ["fine","coarse"] {
            let result = measure_empty_status(density).await;
            report["statusMenuWidths"].as_array_mut().unwrap().push(result);
            fs::write(directory.join("observed.json"), serde_json::to_vec_pretty(&report).unwrap()).unwrap();
        }
        slint::quit_event_loop().unwrap();
    }).expect("schedule intrinsic command menu comparison");
    slint::run_event_loop_until_quit()
}
