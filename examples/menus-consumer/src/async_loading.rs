// SPDX-License-Identifier: Apache-2.0
use crate::{
    install_menu_logic,
    trigger_modes::{capture, key, wait},
    AsyncLoadingWindow, MenuLoadingState, MenuLogic, MenuRow, MenuRowKind,
};
use serde_json::{json, Value};
use slint::{platform::Key, ComponentHandle, ModelRc, PlatformError, VecModel, Weak};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fs,
    future::poll_fn,
    path::{Path, PathBuf},
    rc::Rc,
    task::{Poll, Waker},
    time::{Duration, Instant},
};

struct Response {
    rows: Vec<MenuRow>,
    next: Option<&'static str>,
}

#[derive(Default)]
struct Request {
    response: Option<Response>,
    waker: Option<Waker>,
}

struct Host {
    ui: Weak<AsyncLoadingWindow>,
    rows: Rc<VecModel<MenuRow>>,
    generation: Cell<i32>,
    cursor: Cell<Option<&'static str>>,
    pending: RefCell<BTreeMap<&'static str, Rc<RefCell<Request>>>>,
    requested: RefCell<Vec<&'static str>>,
    completed: RefCell<Vec<&'static str>>,
    actions: RefCell<Vec<String>>,
}

impl Host {
    fn start(self: &Rc<Self>, id: &'static str, state: MenuLoadingState) {
        let generation = self.generation.get() + 1;
        self.generation.set(generation);
        self.requested.borrow_mut().push(id);
        let request = Rc::new(RefCell::new(Request::default()));
        assert!(self
            .pending
            .borrow_mut()
            .insert(id, request.clone())
            .is_none());
        let ui = self.ui.unwrap();
        ui.set_load_state(state);
        if state == MenuLoadingState::Loading {
            self.rows.set_vec(Vec::new());
        }
        let host = self.clone();
        slint::spawn_local(async move {
            let response = poll_fn(|cx| {
                let mut pending = request.borrow_mut();
                if let Some(response) = pending.response.take() {
                    Poll::Ready(response)
                } else {
                    pending.waker = Some(cx.waker().clone());
                    Poll::Pending
                }
            })
            .await;
            host.completed.borrow_mut().push(id);
            // Simulate a service completing even after the host supersedes the request.
            if generation != host.generation.get() {
                return;
            }
            if state == MenuLoadingState::LoadingMore {
                for row in response.rows {
                    host.rows.push(row);
                }
            } else {
                host.rows.set_vec(response.rows);
            }
            let ui = host.ui.unwrap();
            host.cursor.set(response.next);
            ui.set_load_generation(generation);
            ui.set_has_more(response.next.is_some());
            ui.set_load_state(MenuLoadingState::Idle);
        })
        .unwrap();
    }

    async fn release(&self, id: &str, options: &[(&str, &str)], next: Option<&'static str>) {
        let request = self
            .pending
            .borrow_mut()
            .remove(id)
            .expect("pending request");
        let rows = options
            .iter()
            .map(|(key, label)| MenuRow {
                key: (*key).into(),
                label: (*label).into(),
                enabled: true,
                kind: MenuRowKind::Item,
                ..Default::default()
            })
            .collect();
        let mut request = request.borrow_mut();
        request.response = Some(Response { rows, next });
        if let Some(waker) = request.waker.take() {
            waker.wake();
        }
        drop(request);
        wait_until(id, || self.completed.borrow().contains(&id)).await;
    }
}

async fn wait_until(label: &str, ready: impl Fn() -> bool) {
    let start = Instant::now();
    while !ready() {
        assert!(
            start.elapsed() < Duration::from_secs(8),
            "Timed out at {label}"
        );
        wait(10).await;
    }
}

async fn observation(ui: &AsyncLoadingWindow, directory: &Path, kind: &str, name: &str, ax: bool) {
    wait(45).await;
    capture(ui.window(), directory, kind, name);
    if ax {
        let stage = format!("{kind}-{name}");
        fs::write(directory.join("ax-stage.new"), &stage).unwrap();
        fs::rename(directory.join("ax-stage.new"), directory.join("ax-stage")).unwrap();
        wait_until(&stage, || directory.join(format!("{stage}.ack")).is_file()).await;
        fs::remove_file(directory.join("ax-stage")).unwrap();
    }
}

fn fill(ui: &AsyncLoadingWindow, text: &str) {
    key(ui.window(), "a", Some(Key::Control));
    key(ui.window(), text, None);
    assert_eq!(ui.get_query(), text);
}

async fn check(ui: &AsyncLoadingWindow, directory: &Path, inline: bool, ax: bool) -> Value {
    let kind = if inline { "autocomplete" } else { "combo" };
    let rows = Rc::new(VecModel::default());
    let host = Rc::new(Host {
        ui: ui.as_weak(),
        rows: rows.clone(),
        generation: Cell::new(0),
        cursor: Cell::new(None),
        pending: RefCell::default(),
        requested: RefCell::default(),
        completed: RefCell::default(),
        actions: RefCell::default(),
    });
    ui.set_inline_mode(inline);
    ui.set_rows(ModelRc::from(rows));
    ui.on_edited({
        let host = host.clone();
        move |query| {
            let id = match query.as_str() {
                "a" => "a",
                "ab" => "ab",
                "none" => "none",
                "abc" => "abc",
                _ => return,
            };
            host.start(id, MenuLoadingState::Filtering);
        }
    });
    ui.on_load_more({
        let host = host.clone();
        move || {
            let id = host.cursor.get().expect("page cursor");
            host.start(id, MenuLoadingState::LoadingMore);
        }
    });
    ui.on_action({
        let host = host.clone();
        move |key| host.actions.borrow_mut().push(key.to_string())
    });

    ui.invoke_focus_input();
    wait_until("focused editor", || ui.get_input_focused()).await;
    host.start("initial", MenuLoadingState::Loading);
    let initial = Instant::now();
    assert!(!ui.get_field_loading());
    if !inline {
        key(ui.window(), Key::DownArrow, None);
        assert!(ui.get_popup_open());
        observation(ui, directory, kind, "early", false).await;
        assert!(!ui.get_field_loading());
        key(ui.window(), Key::Escape, None);
        wait_until("closed field indicator", || ui.get_field_loading()).await;
        assert!((475..1200).contains(&initial.elapsed().as_millis()));
        assert!(!ui.get_popup_open());
        observation(ui, directory, kind, "closed", ax).await;
        key(ui.window(), Key::DownArrow, None);
        assert!(ui.get_popup_open());
    }
    observation(ui, directory, kind, "initial", ax).await;
    host.release("initial", &[("seed", "Seed")], None).await;
    wait_until("initial indicator clears", || !ui.get_field_loading()).await;

    fill(ui, "a");
    wait(300).await;
    assert!(!ui.get_field_loading());
    fill(ui, "ab");
    let latest = Instant::now();
    wait(265).await;
    assert!(
        !ui.get_field_loading(),
        "{kind} at the superseded timer's deadline"
    );
    let mut result = json!({"initialPresentation": if inline { "collection-progress" } else { "empty-label-and-field-progress" }});
    if inline {
        wait(300).await;
        assert!(!ui.get_field_loading());
    } else {
        wait_until("query indicator", || ui.get_field_loading()).await;
        let elapsed = latest.elapsed().as_millis();
        assert!(
            (475..1200).contains(&elapsed),
            "query indicator after {elapsed} ms"
        );
        result["fieldTimingMs"] = json!(elapsed);
    }
    observation(ui, directory, kind, "filtering", ax).await;
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), "seed");
    host.release("ab", &[("winner", "Winner"), ("kept", "Kept")], None)
        .await;
    wait_until("query indicator clears", || !ui.get_field_loading()).await;
    wait_until("removed option loses virtual focus", || {
        ui.get_focused_key().is_empty()
    })
    .await;
    result["removedActive"] = json!("seed");
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), "winner");
    host.release("a", &[("obsolete", "Obsolete")], None).await;
    assert_eq!(ui.get_query(), "ab");
    assert!(ui.get_input_focused());
    assert_eq!(ui.get_focused_key(), "winner");
    assert!(host.actions.borrow().is_empty());
    key(ui.window(), Key::Return, None);
    assert_eq!(&*host.actions.borrow(), &["winner"]);
    assert!(ui.get_input_focused());
    if !inline {
        assert_eq!(ui.get_selection(), "winner");
    }
    result["stale"] =
        json!({"query": "ab", "active": "winner", "action": "winner", "editorFocused": true});

    fill(ui, "none");
    host.release("none", &[], None).await;
    observation(ui, directory, kind, "empty", ax).await;
    key(ui.window(), Key::DownArrow, None);
    assert!(ui.get_focused_key().is_empty());
    key(ui.window(), Key::Return, None);
    assert_eq!(&*host.actions.borrow(), &["winner"]);
    result["empty"] = json!({"label": "No results", "active": null, "actions": 0});

    fill(ui, "abc");
    host.release("abc", &[("shared", "Shared")], Some("next"))
        .await;
    wait_until("next page request", || {
        host.pending.borrow().contains_key("next")
    })
    .await;
    observation(ui, directory, kind, "append", ax).await;
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), "shared");
    host.release("next", &[("append", "Appended")], None).await;
    assert_eq!(ui.get_focused_key(), "shared");
    observation(ui, directory, kind, "complete", ax).await;
    key(ui.window(), Key::DownArrow, None);
    assert_eq!(ui.get_focused_key(), "append");
    key(ui.window(), Key::Return, None);
    assert_eq!(&*host.actions.borrow(), &["winner", "append"]);
    assert!(ui.get_input_focused());
    result["append"] = json!({"retained": "shared", "action": "append", "editorFocused": true});
    assert_eq!(
        &*host.requested.borrow(),
        &["initial", "a", "ab", "none", "abc", "next"]
    );
    result["requests"] = json!(*host.requested.borrow());
    println!("{kind}: independent completions, empty and append states passed");
    result
}

async fn check_pagination_visibility(ui: &AsyncLoadingWindow, inline: bool) -> Value {
    let kind = if inline { "autocomplete" } else { "combo" };
    let count = Rc::new(Cell::new(0));
    ui.on_load_more({
        let count = count.clone();
        move || count.set(count.get() + 1)
    });
    ui.set_has_more(false);
    ui.set_inline_mode(inline);
    ui.set_control_visible(false);
    ui.set_load_state(MenuLoadingState::Idle);
    ui.set_load_generation(100);
    ui.set_rows(ModelRc::new(VecModel::from(vec![MenuRow {
        key: "visible-page".into(),
        label: "Visible page".into(),
        enabled: true,
        ..Default::default()
    }])));
    ui.invoke_set_popup_open(!inline);
    ui.set_has_more(true);
    wait(85).await;
    assert_eq!(count.get(), 0, "{kind}: hidden control");
    ui.set_load_generation(101);
    wait(85).await;
    assert_eq!(
        count.get(),
        0,
        "{kind}: a new generation stays pending while hidden"
    );
    assert_eq!(ui.get_popup_open(), !inline);
    ui.set_control_visible(true);
    wait_until("visible control requests the current page", || {
        count.get() == 1
    })
    .await;

    ui.set_control_visible(false);
    wait(50).await;
    ui.set_control_visible(true);
    wait(80).await;
    assert_eq!(
        count.get(),
        1,
        "{kind}: hiding and reopening does not duplicate a page"
    );

    ui.set_panel_visible(false);
    ui.set_load_generation(102);
    wait(85).await;
    assert_eq!(count.get(), 1, "{kind}: the outer panel is hidden");
    ui.set_nested_visible(false);
    ui.set_panel_visible(true);
    wait(85).await;
    assert_eq!(count.get(), 1, "{kind}: the nested layout is still hidden");
    ui.set_nested_visible(true);
    wait_until("presented layout requests the current page", || {
        count.get() == 2
    })
    .await;

    ui.set_control_enabled(false);
    wait(50).await;
    ui.invoke_set_popup_open(!inline);
    ui.set_load_generation(103);
    wait(85).await;
    assert_eq!(count.get(), 2, "{kind}: a disabled control cannot page");
    ui.set_control_enabled(true);
    ui.invoke_set_popup_open(!inline);
    wait_until("re-enabled control requests the current page", || {
        count.get() == 3
    })
    .await;
    ui.set_has_more(false);
    ui.invoke_set_popup_open(false);
    println!("{kind}: hidden, restored, nested and disabled paging gates passed");
    json!({"hiddenControl": 0, "shownControl": 1, "reshownSamePage": 1,
        "hiddenParent": 0, "hiddenNestedLayout": 0, "shownParent": 1,
        "disabled": 0, "enabled": 1})
}

pub fn run(directory: PathBuf, frameless: bool, accessibility: bool) -> Result<(), PlatformError> {
    let ui = AsyncLoadingWindow::new()?;
    ui.set_frameless(frameless);
    install_menu_logic(ui.global::<MenuLogic>());
    // Results are already filtered by the host in this example. Local filtering is still available.
    ui.global::<MenuLogic>().on_visible_rows(|rows, _, _| rows);
    let weak = ui.as_weak();
    fs::create_dir_all(&directory).unwrap();
    slint::spawn_local(async move {
        let ui = weak.unwrap();
        let mut results = json!({"platform": std::env::consts::OS, "backend": "winit/software"});
        results["asyncLoading"]["combo"] = check(&ui, &directory, false, accessibility).await;
        results["asyncLoading"]["autocomplete"] = check(&ui, &directory, true, accessibility).await;
        results["asyncLoading"]["pageVisibility"]["combo"] =
            check_pagination_visibility(&ui, false).await;
        results["asyncLoading"]["pageVisibility"]["autocomplete"] =
            check_pagination_visibility(&ui, true).await;
        fs::write(
            directory.join("observed.json"),
            serde_json::to_vec_pretty(&results).unwrap(),
        )
        .unwrap();
        slint::quit_event_loop().unwrap();
    })
    .unwrap();
    ui.run()
}
