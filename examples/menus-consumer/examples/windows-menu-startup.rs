// SPDX-License-Identifier: Apache-2.0
//! Exercise startup failure in a fresh process with a real winit window.

#[cfg(all(target_os = "windows", feature = "windows-menu-capture-integration"))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use chrovelleaf::menus::WindowsMenuCapture;
    use slint::ComponentHandle;
    use std::{cell::Cell, io, rc::Rc, time::Duration};

    slint::slint! {
        #[edition = "1.19"]
        export component Probe inherits Window {
            title: "Menu startup check";
            width: 180px;
            height: 80px;
        }
    }
    let ui = Probe::new()?;
    let prior = Rc::new(Cell::new(None));
    let slot = prior.clone();
    let weak = ui.as_weak();
    let _first = slint::spawn_local(async move {
        let ui = weak.upgrade().expect("keep the probe alive during startup");
        slot.set(Some(WindowsMenuCapture::install(&ui).expect("first guard")));
    })?;
    let timeout = slint::Timer::default();
    timeout.start(slint::TimerMode::SingleShot, Duration::from_secs(3), || {
        panic!("startup continued after installation failed")
    });
    let error = WindowsMenuCapture::run(&ui).expect_err("duplicate registration");
    let slint::PlatformError::OtherError(cause) = error else {
        panic!("expected an installation failure, got {error}");
    };
    assert_eq!(
        cause.downcast_ref::<io::Error>().unwrap().kind(),
        io::ErrorKind::AlreadyExists
    );
    assert!(prior.take().is_some());
    assert!(!ui.window().is_visible());
    println!("duplicate capture returned to the host and closed the probe");
    Ok(())
}

#[cfg(not(all(target_os = "windows", feature = "windows-menu-capture-integration")))]
fn main() {
    eprintln!("Requires Windows and --features windows-menu-capture-integration");
}
