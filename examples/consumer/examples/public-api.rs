use slint::{ComponentHandle, Model, Timer, TimerMode};
use std::{cell::RefCell, collections::BTreeSet, rc::Rc, time::Duration};

include!(concat!(env!("OUT_DIR"), "/public-api.rs"));

fn main() -> Result<(), Box<dyn std::error::Error>> {
    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .select()?;

    let window = PublicApiWindow::new()?;
    let pages = window.get_pages();
    assert_eq!(pages.row_count(), 20, "all public API pages");
    let mounted = Rc::new(RefCell::new(Vec::new()));
    let events = Rc::clone(&mounted);
    window.on_mounted(move |page, name, key| {
        events.borrow_mut().push((page, name, key));
    });
    window.set_active_page(0);
    let visited = Rc::new(RefCell::new(BTreeSet::new()));
    let timer = Rc::new(Timer::default());
    let weak_window = window.as_weak();
    let weak_timer = Rc::downgrade(&timer);
    let names = Rc::clone(&visited);
    let observed = Rc::clone(&mounted);

    window.show()?;
    timer.start(TimerMode::Repeated, Duration::from_millis(75), move || {
        let window = weak_window.upgrade().expect("the window remains open");
        let index = window.get_active_page() as usize;
        let page = pages.row_data(index).expect("the current consumer page");
        let image = window
            .window()
            .take_snapshot()
            .expect("render a software frame");

        // The marker is inside the conditional page containing the component instances.
        let pixel = image.as_slice().first().expect("a non-empty frame");
        assert_eq!(
            (pixel.r, pixel.g, pixel.b, pixel.a),
            (
                page.marker.red(),
                page.marker.green(),
                page.marker.blue(),
                255
            ),
            "rendered page: {}",
            page.family
        );

        let mut actual = BTreeSet::new();
        for (owner, name, key) in observed.borrow_mut().drain(..) {
            assert_eq!(owner, index as i32, "wrong page for {name}");
            if name == "ListView" {
                assert_eq!(key, "smoke-row", "ListView must receive the Collection");
            }
            assert!(
                actual.insert(name.clone()),
                "duplicate initialization: {name}"
            );
        }
        let expected: BTreeSet<_> = page.components.iter().collect();
        assert_eq!(actual, expected, "initialized controls on {}", page.family);
        let mut seen = names.borrow_mut();
        for name in &actual {
            assert!(seen.insert(name.clone()), "duplicate instance: {name}");
        }
        println!(
            "fixture: {} page rendered with {} component instances",
            page.family,
            actual.len()
        );

        let next = index + 1;
        if next < pages.row_count() {
            window.set_active_page(next as i32);
        } else {
            weak_timer.upgrade().expect("active test timer").stop();
            // Keep a drawable top-level for the protocol smoke harness and Slint's frame report.
            Timer::single_shot(Duration::from_secs(2), || slint::quit_event_loop().unwrap());
        }
    });

    slint::run_event_loop()?;
    assert!(
        mounted.borrow().is_empty(),
        "unexpected late initialization"
    );
    assert_eq!(
        visited.borrow().len(),
        136,
        "all scoped component instances"
    );
    println!("fixture: all 136 component instances mounted and Collection data verified");
    Ok(())
}
