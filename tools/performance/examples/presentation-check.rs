// SPDX-License-Identifier: Apache-2.0
//! Compare the same opaque window with softbuffer and the optional flip presenter.

#[cfg(not(windows))]
fn main() {
    eprintln!("The desktop presentation check requires Windows.");
}

#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use slint::winit_030::winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use slint::winit_030::WinitWindowAccessor;
    use slint::{ComponentHandle, PhysicalSize, Timer, TimerMode};
    use std::cell::Cell;
    use std::time::Duration;
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::{ClientToScreen, GetDC, GetPixel, ReleaseDC};
    use windows::Win32::UI::WindowsAndMessaging::WindowFromPoint;

    slint::slint! {
        #[edition = "1.19"]
        export component SurfaceProbe inherits Window {
            title: "Chrovelleaf presentation check";
            preferred-width: 320px;
            preferred-height: 240px;
            background: #213649;
            in property <bool> dark;
            Rectangle {
                x: root.width - self.width;
                y: root.height - self.height;
                width: 40px;
                height: 40px;
                border-radius: 1px;
                background: root.dark ? #323232 : #e1e1e1;
            }
        }
    }

    fn verify(window: &slint::Window, expected: PhysicalSize, dark: bool) {
        assert_eq!(window.size(), expected);
        assert!(!window.is_minimized());
        let hwnd = window
            .with_winit_window(|w| {
                let RawWindowHandle::Win32(handle) = w.window_handle().unwrap().as_raw() else {
                    unreachable!();
                };
                HWND(handle.hwnd.get() as *mut _)
            })
            .expect("Win32 window");
        // Only compare two known test pixels on our visible surface.
        for (mut point, color) in [
            (POINT { x: 16, y: 16 }, 0x493621),
            (
                POINT {
                    x: expected.width as i32 - 12,
                    y: expected.height as i32 - 12,
                },
                if dark { 0x323232 } else { 0xe1e1e1 },
            ),
        ] {
            // SAFETY: the window is live, the point is writable and the desktop
            // DC is released on this thread immediately after the synchronous read.
            let actual = unsafe {
                assert!(ClientToScreen(hwnd, &mut point).as_bool());
                assert_eq!(WindowFromPoint(point), hwnd, "probe is obscured");
                let dc = GetDC(None);
                assert!(!dc.is_invalid());
                let value = GetPixel(dc, point.x, point.y);
                ReleaseDC(None, dc);
                value.0
            };
            assert!(actual == color, "desktop color mismatch");
        }
    }

    slint::BackendSelector::new()
        .backend_name("winit".into())
        .renderer_name("software".into())
        .with_winit_window_attributes_hook(|attrs| {
            attrs
                .with_transparent(false)
                .with_active(false)
                .with_window_level(slint::winit_030::winit::window::WindowLevel::AlwaysOnTop)
        })
        .select()?;
    let ui = SurfaceProbe::new()?;
    ui.show()?;
    let small = PhysicalSize::new(320, 240);
    let large = PhysicalSize::new(491, 313);
    ui.window().set_size(small);
    let weak = ui.as_weak();
    let completed = std::rc::Rc::new(Cell::new(0));
    let stage = completed.clone();
    let timer = Timer::default();
    timer.start(TimerMode::Repeated, Duration::from_millis(330), move || {
        let ui = weak.unwrap();
        let win = ui.window();
        match stage.get() {
            0 => {
                verify(win, small, false);
                win.set_size(large);
                ui.set_dark(true);
            }
            1 => {
                verify(win, large, true);
                win.set_minimized(true);
            }
            2 => {
                assert!(win.is_minimized());
                win.set_minimized(false);
            }
            3 => {
                verify(win, large, true);
                win.set_size(small);
                ui.set_dark(false);
            }
            4 => {
                verify(win, small, false);
                slint::quit_event_loop().unwrap();
            }
            _ => unreachable!(),
        }
        stage.set(stage.get() + 1);
    });
    slint::run_event_loop()?;
    timer.stop();
    ui.hide()?;
    assert_eq!(completed.get(), 5, "presentation probe exited early");
    println!("Resize, minimize, restore and both colors passed.");
    Ok(())
}
